# Design: Leaderboard

"Design a real-time leaderboard" sunne mein chhota problem lagta hai: score ke hisaab se sort karo, top 10 dikhao. Par jaise hi interviewer bolta hai "10 crore players, har match ke baad score badalta hai, aur har player ko apna **exact rank** chahiye, abhi ke abhi", toh `ORDER BY score DESC` wala jawab toot jaata hai. Is problem ka dil ek hi data structure hai: **Redis sorted set**. Usse aage ke sawaal (ties, rank around me, sharding jab ek node chhota pad jaaye, weekly/seasonal boards, crash ke baad recovery) hi L4 aur L5 answer ka farak banaate hain.

Hum yahan concepts dobara nahi padhayenge: caching [hld-13](#/topic/hld-13), sharding [hld-11](#/topic/hld-11), idempotency [hld-17](#/topic/hld-17) aur Kafka [hld-18](#/topic/hld-18) ke links diye hain. Focus wahi parts pe hai jo is problem ko alag banaate hain.

## Problem and scope

Ek online multiplayer game (socho ek mobile battle game ya quiz app) ke liye leaderboard banana hai. Har match ke end mein game server player ka score update karta hai. Players ko global top list, apna rank, apne aas paas ke players, aur friends ka leaderboard dikhna chahiye. Leaderboard daily, weekly aur season ke hisaab se reset bhi hote hain.

Interviewer se ye clarifying sawaal poochho:

- **Kitne players?** Maan lete hain 10 crore (100M) total players, 2 crore (20M) DAU.
- **Score kaise badhta hai?** Har match ke baad game server ek delta bhejta hai (score sirf badhta hai ya "best score" replace hota hai?). Hum dono support karenge: `increment` aur `max`.
- **Kitna real-time?** Score update ke ~1 second ke andar rank mein dikhna chahiye.
- **Exact rank chahiye ya approximate?** Top 1000 ke liye exact; baaki ke liye exact achha hai par "Top 3%" bhi chalega agar scale bahut bada ho.
- **Ties?** Same score pe jo pehle pahuncha woh upar (common game rule).
- **Kaun se boards?** Global all-time, daily, weekly, seasonal; friends leaderboard; region-wise optional.
- **Cheating?** Score sirf trusted game server bhejega, client nahi. Anti-cheat detection out of scope.

## Requirements

### Functional

1. **Update score**: game server match ke end pe `(playerId, delta)` bhejta hai; score atomically badhe.
2. **Top K**: kisi board ke top 10 / 100 players unke score ke saath.
3. **My rank**: kisi bhi player ka exact rank aur score.
4. **Around me**: mere upar ke 5 aur neeche ke 5 players.
5. **Friends leaderboard**: mere friends (max ~500) ke beech ranking.
6. **Periodic boards**: daily, weekly, seasonal boards jo apne aap reset hon; purane season ka final result save rahe.

### Non-functional

| Property | Target |
|---|---|
| Read latency (top K, my rank) | p99 < 50 ms |
| Write-to-visible delay | < 1–2 s |
| Availability | 99.9%+ (leaderboard down = bura UX, par game khelna nahi rukna chahiye) |
| Consistency | Eventual chalega (1–2 s); par score **kabhi khona nahi** chahiye aur ek match do baar count nahi hona chahiye |
| Scale | 100M players per board, ~10K score writes/s peak, ~20K reads/s peak |
| Durability | Score ka source of truth durable ho; leaderboard index rebuild ho sake |

### Out of scope

- Anti-cheat aur fraud detection (bas "server-authoritative scores" bolna hai).
- Matchmaking, game logic, rewards payout (season end pe ek event emit kar denge).
- Friends graph ka design (maan lo ek Friends service hai jo friend IDs deti hai).

## Back-of-the-envelope estimates

Round numbers, [hld-07](#/topic/hld-07) style:

| Quantity | Calculation | Result (approx) |
|---|---|---|
| DAU | given | 20M |
| Matches per DAU per day | assume | 10 |
| Score updates/day | 20M × 10 | 200M/day |
| Write QPS avg | 200M / 10^5 s | ~2K/s |
| Write QPS peak | ~5× avg (evening peak, events) | **~10K/s** |
| Leaderboard views/day | 20M × 5 | 100M/day |
| Read QPS avg / peak | 100M / 10^5, ×5 | ~1K/s avg, **~5–10K/s peak** (say 20K with friends + my-rank calls) |
| Sorted set entry size | member (8–16 B) + skip list node + hash entry | **~100 B** per player (rough) |
| One board in memory | 100M × 100 B | **~10 GB** |
| All live boards | all-time + daily + weekly + season, + regional | ~30–40 GB (daily/weekly boards are smaller: only active players) |
| Score events storage | 200M/day × ~100 B | ~20 GB/day, ~7 TB/year (cheap, append-only) |

Is table se teen decisions nikalte hain:

- **10K writes/s** ek Redis primary aaram se le leta hai (simple commands pe ek instance ~1 lakh ops/s tak jaata hai, roughly). Toh shuru mein sharding **throughput** ke liye nahi chahiye.
- **10 GB per board** ek node ki RAM mein fit ho jaata hai, par failover, snapshot (fork + copy-on-write) aur replica sync bhaari ho jaate hain. 100M se bahut aage gaye toh sharding sochna padega (deep dive).
- Top 100 ek hi key hai jise sab padhte hain, toh woh **hot read** hai: chhota cache (1 s TTL) laga do.

## API design

Score write sirf internal game servers karte hain (mTLS / service auth). Read APIs mobile client ke liye (user token).

```http
POST /internal/v1/scores
Idempotency-Key: match-8f21c:player-4411
Content-Type: application/json

{
  "matchId": "match-8f21c",
  "playerId": "player-4411",
  "delta": 120,
  "mode": "INCREMENT",
  "eventTime": "2026-12-11T18:40:12Z"
}
```

```json
{ "playerId": "player-4411", "boards": { "global": 98120, "weekly:2026-W50": 2210 }, "accepted": true }
```

`matchId + playerId` idempotency key hai: game server retry kare toh score do baar nahi badhega ([hld-17](#/topic/hld-17)).

```http
GET /v1/leaderboards/weekly:2026-W50/top?limit=100
GET /v1/leaderboards/weekly:2026-W50/players/player-4411?around=5
GET /v1/leaderboards/weekly:2026-W50/friends?playerId=player-4411
```

```json
{
  "board": "weekly:2026-W50",
  "me": { "playerId": "player-4411", "rank": 18342, "score": 2210 },
  "around": [
    { "rank": 18337, "playerId": "player-9002", "score": 2240 },
    { "rank": 18342, "playerId": "player-4411", "score": 2210 },
    { "rank": 18347, "playerId": "player-0017", "score": 2190 }
  ],
  "asOf": "2026-12-11T18:40:13Z"
}
```

Pagination: top list ke liye `offset` + `limit` theek hai (ranks stable-ish hain aur `ZREVRANGE start stop` directly offset leta hai). Max `limit` 100 rakho. Deep pages (rank 5 lakh ke aas paas) ke liye "around me" style API do, page 5000 nahi.

## Data model

Do layers: **durable source of truth** aur **fast ranking index**.

**1. Score events (append-only log)**: Kafka topic `score-events`, partitioned by `playerId`. Retention kuch din; long-term copy object storage / warehouse mein.

**2. Player scores table (source of truth)**: ek NoSQL ya sharded SQL table.

| Column | Type | Note |
|---|---|---|
| board_id | text | `global`, `weekly:2026-W50`, `season:S14` |
| player_id | text | partition key ka hissa |
| score | bigint | current total |
| reached_at | timestamp | tie-break ke liye: is score pe kab pahuncha |
| updated_at | timestamp | |
| PRIMARY KEY | (player_id, board_id) | player ke saare boards ek partition mein |

Applied matches yaad rakhne ke liye `applied_matches(player_id, match_id)` (TTL ~7 din) dedup ke liye. Cassandra/DynamoDB jaisa store yahan fit hai: simple key access, high write rate ([hld-08](#/topic/hld-08)). Postgres sharded by player_id bhi chalega.

**3. Ranking index (Redis sorted sets)**:

```text
key:    lb:{weekly:2026-W50}        type: ZSET   member: playerId   score: encoded score
key:    lb:{global}                 type: ZSET
key:    lb:meta:{weekly:2026-W50}   type: HASH   startsAt, endsAt, status
key:    player:{player-4411}        type: HASH   name, avatarUrl, country (for rendering top lists)
```

Redis yahan **derived index** hai, source of truth nahi. Redis poora ud jaaye toh table se rebuild ho sakta hai (deep dive "Persistence and recovery").

Kyun sirf SQL nahi? Ek `scores` table pe `(board_id, score DESC)` index ho toh top 100 tez hai. Par **"mera rank kya hai"** = `SELECT COUNT(*) FROM scores WHERE board_id = ? AND score > ?`, jo index pe bhi utni rows ginta hai jitne log tumse upar hain. Rank 5 crore wale player ke liye 5 crore entries scan. 20K reads/s pe ye impossible hai. Upar se har score update index ke B-tree pages pe contention banata hai ([hld-09](#/topic/hld-09)). Sorted set yahi kaam O(log n) mein karta hai.

## High-level design

```mermaid
flowchart LR
    GS["Game servers"] -->|"match result"| SS["Score service"]
    SS --> K[["Kafka: score-events"]]
    K --> SW["Score writer"]
    SW --> DB[("Player scores DB")]
    SW --> R[("Redis sorted sets")]
    C["Mobile client"] --> GW["API gateway"]
    GW --> LS["Leaderboard service"]
    LS --> TC["Top-K cache, 1s"]
    LS --> R
    LS --> PS["Profile service"]
    SCH["Season scheduler"] --> R
    SCH --> DB
```

**Write path (score update):**

1. Match khatam; game server `POST /internal/v1/scores` bhejta hai with `matchId`.
2. Score service request validate karta hai (player exist karta hai, delta sane range mein) aur event Kafka mein daal ke turant `202 Accepted` return karta hai. Kafka spike absorb karta hai ([hld-18](#/topic/hld-18)).
3. Score writer (consumer group, partition by playerId taaki ek player ke events order mein aayein) pehle `applied_matches` check karta hai: match pehle apply ho chuka toh skip.
4. DB mein score update (`score = score + delta`, `reached_at = now`) aur dedup row, ek hi partition mein ek conditional write.
5. Har relevant board ke liye Redis update: `ZINCRBY lb:{global} 120 player-4411`, `ZINCRBY lb:{weekly:2026-W50} 120 player-4411` (pipeline mein). Encoded score (tie-break ke saath) ho toh `ZADD` with the computed value.
6. Kafka offset commit. Beech mein crash hua toh event dobara aayega, par dedup check usse skip karega. Redis update DB ke baad aur DB value se derive ho (increment nahi, absolute `ZADD`), toh replay safe hai (deep dive mein detail).

**Read path:**

1. Client `GET .../top?limit=100`: Leaderboard service pehle 1-second in-memory cache dekhta hai; miss pe `ZREVRANGE lb:{weekly:2026-W50} 0 99 WITHSCORES`, phir profile service se names/avatars (batch, cached).
2. `GET .../players/{id}?around=5`: `ZREVRANK` se rank r, phir `ZREVRANGE key r-5 r+5 WITHSCORES`. Do O(log n) calls.
3. Friends: friend IDs lo, `ZMSCORE key f1 f2 ... f500` (ek call), app mein sort karo.

## Deep dives

### 1. Redis sorted set: andar kya hai aur complexity kyun log n hai

Sorted set (ZSET) do structures ka combo hai:

- **Hash table**: member → score. `ZSCORE` O(1).
- **Skip list**: score (aur tie pe member) ke order mein sorted. Skip list ek multi-level linked list hai; upar ke levels "express lanes" hain, toh search O(log n) expected. Redis har forward pointer ke saath ek **span** (kitne nodes skip kiye) bhi store karta hai. Search karte waqt spans jodte jaao toh rank mil jaata hai, isliye **rank bhi O(log n)** hai, O(n) nahi.

Chhote sets (default config mein ~128 entries tak) memory bachane ke liye compact **listpack** encoding mein rehte hain; badhne pe Redis khud skip list mein convert kar deta hai. Tumhe kuch nahi karna.

| Command | Kaam | Complexity |
|---|---|---|
| `ZADD key score member` | Insert / set score (`GT`, `NX`, `XX` options) | O(log n) |
| `ZINCRBY key delta member` | Score atomically badhao | O(log n) |
| `ZSCORE` / `ZMSCORE` | Score lookup | O(1) per member |
| `ZREVRANK key member` | 0-based rank, highest score = 0 | O(log n) |
| `ZREVRANGE key start stop WITHSCORES` | Rank range (top K, around me) | O(log n + m) |
| `ZCOUNT key min max` | Score range mein kitne | O(log n) |
| `ZREM` | Player hatao (ban, GDPR delete) | O(log n) |
| `ZUNIONSTORE dest n k1 k2...` | Boards merge (e.g. 7 daily → weekly) | O(N) + O(M log M), heavy |

Redis 6.2 se `ZRANGE key start stop REV` naya unified form hai; `ZREVRANGE` abhi bhi kaam karta hai. Interview mein dono naam chalenge.

`ZADD ... GT` "best score" mode ke liye perfect hai: score sirf tab update hoga jab naya score bada ho, ek atomic command mein.

::: tip
Redis single-threaded command execution karta hai, toh `ZINCRBY` atomic hai: do game servers ek hi player ka score ek saath badhayein toh bhi koi update nahi khoyega. Multi-key atomic kaam (jaise DB value padh ke encoded score set karna) chahiye toh Lua script ya `MULTI`.
:::

Java mein yahi idea `TreeSet` (red-black tree) se samajh sakte ho. Fark: Java ka `TreeSet` subtree sizes nahi rakhta, toh `headSet(x).size()` O(rank) hai; Redis ka skip list spans rakhta hai, toh rank O(log n). Order-statistic tree (har node mein subtree size) banao toh Java mein bhi O(log n) ho jaata hai.

```java run
import java.util.*;

record Entry(String player, long score, long reachedAt) {}

class Leaderboard {
    // Higher score first; on a tie, whoever reached the score earlier ranks higher.
    private static final Comparator<Entry> ORDER =
            Comparator.comparingLong(Entry::score).reversed()
                    .thenComparingLong(Entry::reachedAt)
                    .thenComparing(Entry::player);

    private final TreeSet<Entry> ranking = new TreeSet<>(ORDER);
    private final Map<String, Entry> byPlayer = new HashMap<>();
    private long logicalTime = 0; // stands in for a server timestamp

    // Like ZINCRBY: remove the old entry, insert the new one. O(log n).
    long addScore(String player, long delta) {
        Entry old = byPlayer.get(player);
        long newScore = (old == null ? 0 : old.score()) + delta;
        if (old != null) ranking.remove(old);
        Entry e = new Entry(player, newScore, ++logicalTime);
        ranking.add(e);
        byPlayer.put(player, e);
        return newScore;
    }

    // Like ZREVRANGE 0 k-1 WITHSCORES.
    List<Entry> top(int k) {
        List<Entry> out = new ArrayList<>();
        for (Entry e : ranking) {
            if (out.size() == k) break;
            out.add(e);
        }
        return out;
    }

    // Like ZREVRANK + 1. Note: TreeSet.headSet(..).size() walks the view, so this is O(rank);
    // Redis keeps span counts in its skip list to make it O(log n).
    int rank(String player) {
        Entry e = byPlayer.get(player);
        return e == null ? -1 : ranking.headSet(e).size() + 1;
    }

    // "Rank around me": up to n players above and n below.
    List<Entry> around(String player, int n) {
        Entry me = byPlayer.get(player);
        Deque<Entry> out = new ArrayDeque<>();
        Iterator<Entry> up = ranking.headSet(me, false).descendingIterator();
        for (int i = 0; i < n && up.hasNext(); i++) out.addFirst(up.next());
        Iterator<Entry> down = ranking.tailSet(me, true).iterator();
        for (int i = 0; i <= n && down.hasNext(); i++) out.addLast(down.next());
        return new ArrayList<>(out);
    }
}

public class Main {
    public static void main(String[] args) {
        Leaderboard lb = new Leaderboard();
        lb.addScore("asha", 50);
        lb.addScore("bilal", 70);
        lb.addScore("chen", 40);
        lb.addScore("dev", 70);   // ties with bilal, but reached 70 later
        lb.addScore("esha", 20);
        lb.addScore("farah", 65);
        lb.addScore("chen", 35);  // chen: 40 -> 75, jumps to the top

        System.out.println("Top 3:");
        int r = 1;
        for (Entry e : lb.top(3)) System.out.println("  " + (r++) + ". " + e.player() + " " + e.score());

        System.out.println("rank(dev) = " + lb.rank("dev"));
        System.out.println("rank(esha) = " + lb.rank("esha"));

        System.out.println("Around asha:");
        for (Entry e : lb.around("asha", 1))
            System.out.println("  " + lb.rank(e.player()) + ". " + e.player() + " " + e.score());
    }
}
```

```output
Top 3:
  1. chen 75
  2. bilal 70
  3. dev 70
rank(dev) = 3
rank(esha) = 6
Around asha:
  4. farah 65
  5. asha 50
  6. esha 20
```

Dekho: bilal aur dev dono 70 pe hain, par bilal wahan pehle pahuncha, isliye rank 2. Yahi tie rule ab Redis mein lagana hai.

### 2. Ties: same score, kaun upar?

Redis mein same score wale members **lexicographic order** mein rehte hain (member string se). `ZREVRANGE` mein woh reverse lexicographic aate hain. Matlab "player-9" "player-10" se upar dikh sakta hai, jo game rule nahi hai. Teen options:

| Option | Kaise | Kab |
|---|---|---|
| Shared rank ("1, 2, 2, 4") | Rank = `ZCOUNT key (myScore +inf` + 1, yaani jitne log strictly upar hain + 1 | Jab game "dense/competition ranking" maanta hai |
| Composite score | Score aur time ko ek number mein pack karo | "Jo pehle pahuncha woh upar" chahiye |
| Secondary sort in app | Redis se range lo, app mein tie-break | Sirf chhote ranges (top 100) ke liye |

**Composite score** ka trick: Redis score ek 64-bit **double** hai, jo integers ko sirf 2^53 (~9 × 10^15) tak exactly represent karta hai. Toh bits share karne padte hain:

```text
encoded = score × 10^7 + (10^7 − 1 − secondsSinceSeasonStart)

score ≤ ~9 × 10^8 aur season ≤ 115 din (10^7 seconds) → encoded < 9 × 10^15 < 2^53  ✓
```

Jo pehle pahuncha uska `secondsSinceSeasonStart` chhota, toh second part bada, toh encoded bada, toh rank upar. Display ke time `encoded / 10^7` se asli score wapas. Season start se offset lene se time ka part chhota rehta hai; epoch millis lete toh 2^53 cross ho jaata.

::: warn
Composite score ke saath `ZINCRBY` seedha kaam nahi karta (time part bhi add ho jaayega). Isliye writer DB se naya total aur `reached_at` padh ke **absolute** `ZADD key encoded player` karta hai. Ye replay ke liye bhi achha hai: absolute value idempotent hai, increment nahi.
:::

### 3. Rank around me aur friends leaderboard

**Around me**: `r = ZREVRANK key me` (O(log n)), phir `ZREVRANGE key max(0, r−5) r+5 WITHSCORES` (O(log n + 11)). Do round trips; Lua script mein ek kar sakte ho. Ranks 0-based hain, UI mein +1.

**Friends leaderboard** ke do tareeke:

1. **On read**: friend IDs (≤ 500) lo, `ZMSCORE key f1 ... f500` ek call, app mein sort. ~500 O(1) lookups, ~1 ms. Simple, hamesha fresh. Default yahi.
2. **Per-user sorted set**: har player ki apni `lb:friends:{me}` ZSET, har score update pe uske saare friends ki ZSET mein fan-out. Read O(log n), par write amplification = friends count (500 friends × 10K writes/s = 50 lakh writes/s). Sirf tab jab friends list chhoti ho aur reads bahut zyada.

Global "rank around me" ka ek UX twist: rank 3 crore ke player ko "you are #30,214,887" bekaar lagta hai. Kai games bade ranks ko **percentile** mein dikhate hain ("Top 42%"). Ye approximate ranking ka darwaza kholta hai (next deep dive).

### 4. Huge leaderboard ki sharding

10 crore players ek ZSET mein ~10 GB. Kaam chalta hai, par ek din 100 crore ho gaye, ya ek node ka snapshot/failover bahut slow ho gaya, ya ek board pe writes 1 lakh/s cross kar gayi. Ab kya? Redis Cluster ek **key** ko split nahi karta; ek ZSET ek hi node pe rehta hai. Toh sharding humein khud karni hai.

**Option A: Hash by playerId (N sub-sets)**

`lb:{weekly}:shard-0 ... shard-15`, player `hash(playerId) % 16` wale shard mein.

- Write: ek shard, simple, load evenly spread.
- Top K: har shard se top K lo (scatter-gather), merge karo. 16 × 100 entries, sasta. Cache kar do.
- My rank: har shard pe `ZCOUNT shard (myScore +inf` aur sum + 1. 16 parallel O(log n) calls. Kaam karta hai, par har rank query pe fan-out.

**Option B: Score-range buckets**

Shards score ranges pe: `[0, 1000)`, `[1000, 5000)`, `[5000, 20000)`, `[20000, +inf)`. Har bucket ka size (`ZCARD`) ek chhoti cached table mein.

- My rank = (mujhse upar wale saare buckets ka total count) + (mere bucket mein mera rank). Ek ZREVRANK + cached counts ka sum.
- Top K: sirf highest bucket. Ek call.
- Problem: score badhne pe player bucket badalta hai (do keys pe remove + add, Lua ya idempotent retry se). Aur distribution skewed hoti hai: neeche ke buckets mein crore log, upar mein hazaar. Bucket boundaries data dekh ke tune karni padti hain, aur top bucket pe saari "top 100" reads aati hain (hot, par cache se solve).

**Option C: Approximate ranks (histogram)**

Exact rank sirf top N (e.g. 10,000) ke liye zaroori hai. Baaki ke liye:

- Ek ZSET sirf top 10,000 ka rakho (exact).
- Baaki ke liye ek **score histogram**: score ko buckets mein (e.g. 100-point wide) count karo, `HINCRBY hist:{weekly} bucket-17 1` (aur purane bucket se −1). Rank ≈ upar wale buckets ka cumulative sum + bucket ke andar linear interpolation.
- Memory: kuch hazaar counters, 10 crore entries nahi. Error ek bucket ke andar tak limited.

| Need | Choose |
|---|---|
| ≤ ~200M players, ek board | Single ZSET + replicas. Sabse simple. |
| Bahut zyada writes ya players, exact rank chahiye | Hash-sharded ZSETs + scatter-gather ZCOUNT |
| Top accurate, baaki "Top 3%" chalega | Top-N ZSET + histogram (approximate) |

::: interview
Interviewer "1 billion players" bole toh pehle poochho: "Kya rank 50 crore wale player ko exact rank chahiye?" Jawab mostly "nahi" hota hai. Phir top-N exact + histogram approximate bolo, aur hash-sharded exact ko alternative ke roop mein. Ye clarifying move hi L5 signal hai.
:::

### 5. Daily, weekly aur seasonal leaderboards

Har period ki **alag key**: `lb:{daily:2026-12-11}`, `lb:{weekly:2026-W50}`, `lb:{season:S14}`. Score update writer har active board pe likhta hai (pipeline mein 3–4 commands).

- **Reset ka matlab "naya key"**: Monday 00:00 UTC pe naya week key apne aap shuru, kyunki writer `currentWeekKey(eventTime)` pe likhta hai. Koi bada `DEL` ya "sabka score 0 karo" job nahi.
- **Event time se board chuno, processing time se nahi**: 23:59:58 ka match jo 00:00:03 pe process hua, woh purane din ka hai. Thoda "grace period" (e.g. 5 minute) rakho jisme purana board abhi bhi writes leta hai, phir freeze.
- **Freeze aur snapshot**: season scheduler grace ke baad board ko `status=FINAL` karta hai, top 10,000 (ya poora board) DB / object storage mein snapshot karta hai, aur `season-ended` event emit karta hai (rewards service suni hai). Phir key pe `EXPIRE` (e.g. 7 din) taaki "last week's winners" dikhte rahein, phir memory free.
- **Weekly from daily?** `ZUNIONSTORE weekly 7 d1 ... d7` se bana sakte ho, par 10 crore entries pe ye heavy, blocking command hai. Behtar: writer seedha weekly key pe bhi likhe. ZUNIONSTORE sirf chhote boards ya offline rebuild ke liye.
- **Timezones**: global board ke liye ek fixed reset time (UTC) rakho; regional boards ka apna local reset ho sakta hai, key mein region daalo.

### 6. Persistence and recovery

Redis memory mein hai. Node crash ho toh?

1. **Replicas + automatic failover** (Sentinel ya Redis Cluster): primary gaya toh replica promote. Async replication hai, toh last kuch milliseconds ke writes kho sakte hain ([hld-10](#/topic/hld-10)).
2. **AOF (`appendfsync everysec`) + RDB snapshots**: restart pe disk se load. Max ~1 second ka loss.
3. **Asli safety net: DB + Kafka**. Redis sirf index hai. Jo writes Redis mein khoye, woh DB mein hain. Recovery:
   - Chhota gap: Kafka consumer ka offset thoda peeche reset karo aur replay karo. Writer absolute `ZADD` karta hai (DB value se), toh replay safe.
   - Poora loss: naya Redis lo, DB se scan karke `ZADD` batches (pipeline 1000 per batch). 10 crore rows ~1M writes/s pe ~2 minute (rough). Is beech read API "leaderboard updating" dikhaye ya last snapshot serve kare.
4. **Reconciliation job**: raat ko DB aur Redis ke kuch random players ka score compare karo; drift mile toh alert + fix.

```mermaid
sequenceDiagram
    participant K as Kafka
    participant W as Score writer
    participant D as Scores DB
    participant R as Redis
    K->>W: event(match-8f21c, player-4411, +120)
    W->>D: apply if match not seen (conditional write)
    D-->>W: new total 98120, reached_at
    W->>R: ZADD lb:global encoded(98120, reached_at) player-4411
    W->>K: commit offset
    Note over W,R: Crash before commit = replay. DB dedup skips the delta, ZADD sets the same absolute value again.
```

::: note
Order matter karta hai: pehle DB (durable + dedup), phir Redis (derived), phir offset commit. Redis pehle aur DB baad mein karoge toh crash pe Redis mein aisa score dikh sakta hai jo DB mein kabhi aaya hi nahi.
:::

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Ranking store | SQL table + index | Redis sorted set | Redis ZSET: rank O(log n); SQL `COUNT(*)` rank O(n). SQL sirf source of truth. |
| Write path | Game server seedha Redis pe | Kafka → writer → DB → Redis | Kafka: spikes absorb, replay possible, dedup ek jagah. Cost ~1 s delay, jo allowed hai. |
| Score update | `ZINCRBY` (relative) | `ZADD` absolute from DB | Absolute: replay-safe aur composite tie-break ke saath kaam karta hai. Plain boards (no tie-break) pe `ZINCRBY` bhi chalega agar dedup pehle ho. |
| Ties | Lexicographic (default) | Composite score with time | Composite: game rule "pehle pahuncha upar", 2^53 limit ka dhyan. |
| Friends board | Read time pe `ZMSCORE` | Per-user ZSET fan-out | Read time: friends ≤ 500, ek call, zero write amplification. |
| Huge board | Hash-sharded exact | Top-N exact + histogram | Depends on product: exact chahiye toh hash shards; warna approximate (sasta, simple). |
| Period reset | Sab scores 0 karna | Naya key per period | Naya key: koi heavy job nahi, purana board read-only reh jaata hai. |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Single ZSET node**: 100K+ writes/s ya ~1B players pe CPU aur memory dono limit pe. Fix: hash-sharded sub-boards ya approximate ranking (deep dive 4).
- **Hot top-K key**: har client top 100 maange toh woh ek key ek node pe hai. Fix: Leaderboard service mein 1 s in-process cache; 20K reads/s → Redis pe ~N instances × 1 read/s. Read replicas bhi.
- **Big key operations**: `ZUNIONSTORE`, `DEL` of a 10 GB key, ya `ZRANGE 0 -1` Redis ko seconds tak block kar dete hain. `UNLINK` (async delete) use karo, poore board scan ke liye `ZSCAN`, aur unions offline.
- **Snapshot/fork**: 30 GB instance ka RDB fork copy-on-write se memory spike deta hai. Instances chhote (10–25 GB) rakho, ya snapshots replica pe lo.
- **Kafka lag**: writer slow hua toh leaderboard purana dikhega. Writer scale karo (partitions badhao, by playerId).

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| Redis primary down | Few seconds no writes / reads | Replica failover; lost tail Kafka replay se |
| Writer crash mid-batch | Kuch events dobara | Dedup (match_id) + absolute ZADD = safe |
| Duplicate match from game server | Double score ka risk | Idempotency key `matchId:playerId` |
| DB down | Writes Kafka mein ruk jaate hain | Kafka retention (days) buffer karta hai, DB wapas aane pe catch up |
| Bad deploy ne galat scores likhe | Wrong ranks | Kafka/DB se rebuild; isliye events raw rakhte hain |

**Monitoring jo matter karta hai:** Kafka consumer lag (seconds mein), score event → Redis visible latency (p99), Redis memory aur ops/s per node, slowlog (big key commands), DB vs Redis reconciliation drift count, top-K cache hit ratio, aur season-end job ka success.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: players, update frequency, exact vs approximate rank, ties, periods, server-authoritative scores |
| 5–9 | Estimates: writes/s, reads/s, ~100 B per entry, ~10 GB per board → "ek ZSET fit hota hai" |
| 9–13 | APIs: score update with idempotency key, top K, my rank + around, friends |
| 13–18 | Data model: scores table (truth) + Redis ZSET (index). Why not SQL COUNT(*) |
| 18–26 | HLD diagram, write path via Kafka, read path with top-K cache |
| 26–40 | Deep dives: ZSET complexity, ties (composite score), sharding / approximate rank, seasonal keys, recovery |
| 40–45 | Failures, hot key, monitoring, wrap-up |

**L4 (SDE-2) answer must cover:** Redis sorted set with correct commands and O(log n) complexity, why SQL rank is O(n), top K + my rank + around me, idempotent score updates, Redis persistence + DB as source of truth, per-period keys.

**L5 extras:** composite score with the 2^53 double limit, sharding options with exact vs approximate trade-off, event-time board selection with grace period, replay-safe absolute writes, big-key and fork pitfalls, reconciliation.

**Common follow-ups:**

- *"Score sirf badhta nahi, ghat bhi sakta hai (penalty)?"* ZINCRBY negative delta ke saath bhi kaam karta hai; composite mode mein DB se naya total le ke ZADD. Koi structural change nahi.
- *"Best score only mode?"* `ZADD key GT score member`: sirf bada score accept hota hai, atomic.
- *"Region-wise leaderboard?"* Alag key per region (`lb:{weekly:IN}`), writer dono pe likhe. Player ka region profile se.
- *"Player banned ho gaya?"* `ZREM` sab boards se + DB mein flag; top-K cache 1 s mein khud refresh.
- *"Redis ke bina?"* Order-statistic tree ya skip list khud likh ke in-memory service, sharded by board. Possible par Redis already yahi deta hai.

## Quick recap

- Leaderboard ka core: **Redis sorted set** (hash + skip list with spans). ZADD/ZINCRBY/ZREVRANK O(log n), ZREVRANGE O(log n + m), ZSCORE O(1).
- SQL mein top K aasaan hai par **rank = COUNT(*) of higher scores = O(n)**; isliye SQL sirf source of truth.
- Write path: game server → Kafka → writer → DB (dedup by matchId) → Redis (absolute ZADD) → commit offset. Replay safe.
- Ties: default lexicographic; "pehle pahuncha upar" ke liye composite score (score × 10^7 + reversed time), 2^53 ke andar.
- Around me = ZREVRANK + ZREVRANGE; friends = ZMSCORE on read.
- Huge board: hash-sharded ZSETs (scatter-gather ZCOUNT) ya score-range buckets ya top-N exact + histogram approximate.
- Periodic boards = naya key per period, event time se chuno, grace period, freeze + snapshot + EXPIRE.
- Recovery: replicas + AOF, phir Kafka replay ya DB se rebuild; nightly reconciliation.

::: card
@q Leaderboard ke liye Redis sorted set kyun, SQL table kyun nahi?
@a SQL mein top K index se tez hai, par kisi player ka rank = `COUNT(*) WHERE score > mine`, jo utni rows scan karta hai jitne log upar hain: O(n). Sorted set skip list mein spans rakhta hai, toh ZREVRANK O(log n). Upar se high write rate pe B-tree index contention. Isliye SQL/NoSQL source of truth, Redis ZSET ranking index.
:::

::: card
@q Redis sorted set andar se kaise bana hai?
@a Hash table (member → score, ZSCORE O(1)) + skip list (score order mein sorted, har pointer ke saath span count). Spans jod ke rank milta hai, isliye rank bhi O(log n). Chhote sets compact listpack encoding mein rehte hain aur bade hone pe Redis khud skip list mein convert karta hai.
:::

::: card
@q Leaderboard ke main Redis commands aur unki complexity?
@a ZADD / ZINCRBY O(log n), ZSCORE / ZMSCORE O(1) per member, ZREVRANK O(log n), ZREVRANGE start stop O(log n + m), ZCOUNT O(log n), ZREM O(log n). ZUNIONSTORE heavy hai (poore sets pe), bade boards pe online mat chalao.
:::

::: card
@q Same score pe tie kaise todoge taaki jo pehle pahuncha woh upar ho?
@a Composite score: `score × 10^7 + (10^7 − 1 − secondsSinceSeasonStart)`. Pehle pahunchne wale ka second part bada, toh upar. Redis score double hai, integers sirf 2^53 tak exact, isliye season start se offset lo aur score range limit karo. Isme ZINCRBY nahi chalta, DB se total le ke absolute ZADD karo.
:::

::: card
@q "Rank around me" kaise nikaaloge?
@a `r = ZREVRANK key me` (O(log n)), phir `ZREVRANGE key max(0, r−5) r+5 WITHSCORES` (O(log n + 11)). Ranks 0-based hain, UI mein +1. Do round trips ko Lua script mein ek kar sakte ho.
:::

::: card
@q Friends leaderboard ka design?
@a Default: friend IDs lo (≤ 500), `ZMSCORE` ek call mein sabke scores, app mein sort. Fresh, sasta, zero write amplification. Per-user friends ZSET mein fan-out tabhi jab reads bahut zyada aur friends lists chhoti hon, kyunki har score update × friends count writes banta hai.
:::

::: card
@q Ek ZSET node se bada leaderboard kaise shard karoge?
@a Redis Cluster ek key split nahi karta, toh khud: (1) hash(playerId) se N sub-sets: top K = har shard ka top K merge, rank = sab shards pe ZCOUNT(score > mine) ka sum + 1. (2) Score-range buckets: rank = upar wale buckets ka count + bucket mein rank, par skew aur bucket move. (3) Top-N exact ZSET + baaki ke liye score histogram se approximate rank / percentile.
:::

::: card
@q Daily/weekly/seasonal reset kaise karoge?
@a Har period ki alag key (`lb:{weekly:2026-W50}`); writer event time se current key chunta hai, toh reset = naya key, koi bulk job nahi. Grace period ke baad board freeze, top results DB mein snapshot, season-ended event, aur purani key pe EXPIRE. Weekly ko daily se ZUNIONSTORE karna bade boards pe heavy hai, seedha likhna better.
:::

::: card
@q Redis crash ho jaaye toh leaderboard kaise recover hoga?
@a Pehle replica failover (async, thoda tail loss). AOF everysec + RDB se restart. Asli safety: DB source of truth aur Kafka events. Gap chhota toh offset reset karke replay (dedup + absolute ZADD = safe); poora loss toh DB scan karke pipelined ZADD se rebuild. Nightly reconciliation DB vs Redis drift pakadti hai.
:::

::: card
@q Ek match ka score do baar count na ho, ye kaise ensure karoge?
@a Game server har request ke saath `matchId:playerId` idempotency key bhejta hai. Writer DB mein conditional write karta hai: match pehle applied nahi hai tabhi score update + applied_matches row. Redis pe DB ka absolute value ZADD, toh replay bhi same result deta hai. Kafka at-least-once hai, effect exactly-once.
:::

::: card
@q Top 100 key hot ho jaaye toh?
@a Woh ek ZSET ek node pe hai aur sab clients wahi padhte hain. Leaderboard service mein 1 second ka in-process cache: 20K reads/s se Redis pe sirf instances × 1 read/s. Read replicas bhi add karo. 1 s staleness leaderboard ke liye bilkul theek hai.
:::

::: quiz
@q Redis sorted set mein ZREVRANK ki complexity kya hai aur kyun?
@options
- O(1), kyunki hash table mein rank stored hai
- O(log n), kyunki skip list ke pointers span count rakhte hain
- O(n), kyunki upar ke saare members ginne padte hain
- O(log n + m), kyunki range scan hota hai
@answer 2
@explain Skip list ke har forward pointer pe span (kitne nodes skip hue) store hota hai. Search karte waqt spans jodne se rank mil jaata hai, O(log n). Hash table sirf member → score deta hai.
:::

::: quiz
@q SQL table pe `(board_id, score DESC)` index hai. "Mera rank" query slow kyun hai?
@options
- Index score DESC support nahi karta
- COUNT(*) WHERE score > mine utni index entries ginta hai jitne log upar hain, yaani O(n)
- SQL mein ORDER BY LIMIT kaam nahi karta
- Index sirf equality queries ke liye hota hai
@answer 2
@explain B-tree index sorted hai, par usme subtree counts nahi hote. Rank nikalne ke liye upar ki saari entries ginni padti hain. 5 crore rank wale player ke liye 5 crore entries.
:::

::: quiz
@q Composite score (score × 10^7 + reversed time) mein time ko season start se offset kyun lete hain, epoch millis kyun nahi?
@options
- Epoch millis negative hote hain
- Redis score ek double hai jo integers ko sirf 2^53 tak exactly represent karta hai; epoch millis ke saath number bahut bada ho jaata
- Redis timestamps support nahi karta
- Season start se lena zyada secure hai
@answer 2
@explain Double ka 53-bit mantissa ~9 × 10^15 tak ke integers exact rakhta hai. Score × 10^7 ke saath epoch millis (~1.8 × 10^12) jodne ki jagah nahi bachti; precision khoyegi aur ties galat tootenge.
:::

::: quiz
@q Score writer Kafka event replay ke liye safe kaise banta hai?
@options
- Har event pe ZINCRBY, kyunki woh atomic hai
- Pehle Redis update, phir DB
- DB mein matchId se dedup + conditional write, phir DB ke absolute total se Redis ZADD, phir offset commit
- Kafka ko exactly-once mode pe chalana kaafi hai, kuch aur nahi chahiye
@answer 3
@explain Atomic ZINCRBY replay pe dobara add karega. Dedup DB mein (durable) ho aur Redis pe absolute value set ho, toh same event dobara aane pe result same rehta hai. Offset commit last mein.
:::

::: quiz
@q 1 billion players, aur product ko bas top 10,000 ke exact rank chahiye, baaki ko "Top X%". Sabse simple design?
@options
- Ek single ZSET mein sab 1 billion
- Top 10,000 ka exact ZSET + baaki ke liye score histogram se approximate percentile
- Har player ke liye alag key
- SQL table pe COUNT(*)
@answer 2
@explain Exact rank sirf top ke liye chahiye. Histogram (kuch hazaar counters) se cumulative count nikaal ke percentile mil jaata hai, memory aur write cost bahut kam.
:::

::: quiz
@q Weekly leaderboard reset karne ka best tareeka?
@options
- Monday ko saare players ka score 0 set karne wala batch job
- Har week ki alag key; writer event time se current week ki key pe likhe; purani key freeze, snapshot, phir EXPIRE
- Poore ZSET pe DEL, phir naye scores
- Har week Redis restart
@answer 2
@explain Naya key = koi heavy job nahi, purana board read-only results ke liye bacha rehta hai, aur event time se late events sahi board mein jaate hain (grace period ke andar).
:::

::: quiz
@q 500 friends ka leaderboard dikhane ka default approach?
@options
- Har player ka friends ZSET, har score update pe sab friends ki ZSET mein likho
- ZMSCORE se ek call mein 500 friends ke scores, app mein sort
- Global ZSET pe ZREVRANGE 0 -1 aur filter
- SQL join friends table ke saath
@answer 2
@explain ZMSCORE O(1) per member hai, ek round trip. Fan-out wala approach har write ko 500 writes bana deta hai. Poora global set padhna absurd hai.
:::
