# Design: Twitter Search

Cricket World Cup final ka last over chal raha hai. Lakhon log ek saath tweet kar rahe hain, aur lakhon log search kar rahe hain "final over", "#INDvAUS", "Bumrah". Unhe woh tweets chahiye jo **abhi abhi**, pichle 10 second mein likhe gaye. Normal search engine (Google jaisa) ka index ghanton ya dinon mein update hota hai; Twitter (ab X) search ka index **seconds** mein. "Design Twitter search" ka asli challenge yahi hai: har second hazaron naye documents index karna, aur same time pe hazaron queries ko 100–200 ms mein, relevance + recency ke saath, jawab dena.

Inverted index ka base (tokenization, postings list, intersection, BM25, segments) [hld-25](#/topic/hld-25) mein hai; yahan hum use **real-time aur distributed** banayenge: indexing pipeline, sharding by time aur by document, scatter-gather, ranking, early termination, hot query caching, aur deletes. Kafka [hld-18](#/topic/hld-18), sharding [hld-11](#/topic/hld-11) aur caching [hld-13](#/topic/hld-13) ke links bhi kaam aayenge.

## Problem and scope

Users keywords, hashtags, phrases aur filters (from:user, since/until, has:media, language) se tweets search karte hain. Do result modes: **Latest** (reverse chronological) aur **Top** (relevance + engagement + recency). Naya tweet ~10 second ke andar searchable hona chahiye. Deleted ya legally taken-down tweet jaldi se search se gayab hona chahiye.

Clarifying sawaal:

- **Scale?** ~50 crore (500M) new tweets/day, ~20 crore DAU, searches ~20 crore/day.
- **Freshness?** Tweet → searchable p99 < 10–15 s.
- **Kitna purana data?** Recent (last ~7 days) sabse zyada search hota hai; full archive (saalon ka) bhi searchable, thoda slow chalega.
- **Personalization?** Top mode mein light personalization (jinhe follow karte ho unke tweets boost). Deep ML ranking ka detail out of scope.
- **User search, autocomplete?** Out of scope (autocomplete [hld-d12](#/topic/hld-d12) mein hai).

## Requirements

### Functional

1. Keyword / phrase / hashtag / mention search with boolean AND (default), OR, NOT.
2. Filters: author, time range, language, has media/links, min engagement.
3. **Latest** mode (time order) aur **Top** mode (ranked), cursor pagination.
4. New tweets ~10 s mein searchable; engagement counts (likes, retweets) ranking mein update hon.
5. Deletes, account suspensions aur country-specific legal takedowns search se jaldi hatein.

### Non-functional

| Property | Target |
|---|---|
| Query latency | p50 < 50 ms, p99 < 200 ms (recent tier); archive queries < 1 s |
| Indexing freshness | p99 < 10–15 s from tweet creation |
| Ingest | ~6K tweets/s avg, ~30K/s peak (big events) |
| Query load | ~2–3K/s avg, **~20K+/s peak**, with very skewed hot queries |
| Availability | 99.99%; ek shard down ho toh partial results theek hain |
| Consistency | Eventual; deletes ke liye tight bound (seconds) |

### Out of scope

- User/account search, autocomplete, spelling correction ka detail.
- Ads in search results, trending topics computation (alag streaming system).
- Embedding/semantic search ka detail (end mein ek line).

## Back-of-the-envelope estimates

| Quantity | Calculation | Result (approx) |
|---|---|---|
| New tweets/day | given | 500M |
| Ingest QPS | 5 × 10^8 / 10^5 | **~5–6K/s avg, ~30K/s peak** |
| Searches/day | given | 200M |
| Search QPS | 2 × 10^8 / 10^5 | **~2K/s avg, ~20K/s peak** (events) |
| Terms per tweet | ~280 chars → | ~15–20 unique terms |
| Index bytes per tweet | postings (compressed, ~4–6 B per entry × 20) + doc fields (id, time, author, counts) | **~200 B** in memory |
| Real-time tier (7 days) | 3.5B tweets × 200 B | **~700 GB** → RAM, spread over many nodes |
| With replicas (×3) | | ~2 TB RAM total |
| Archive (10 years) | 500M × 365 × 10 ≈ 1.8T tweets × ~200 B | **~350 TB+** → SSD tier |
| Fan-out per query | real-time tier ~100 partitions | 20K QPS × 100 = **2M leaf requests/s** at peak |

Decisions:

- 700 GB recent index **RAM** mein rakh sakte hain (bahut nodes pe), isliye recent search milliseconds mein. Archive SSD pe, alag tier.
- Scatter-gather fan-out 2M leaf requests/s pe pahunchta hai: isliye **caching, early termination aur time tiering** (purane tier ko chhoona hi nahi) zaroori.
- 30K tweets/s ingest ek machine nahi kar sakti; indexing bhi partitioned hona chahiye.

## API design

```http
GET /v1/search/tweets?q=cricket%20final%20-spoiler&mode=top&lang=en&since=2026-12-10&limit=20&cursor=<opaque>
Authorization: Bearer <token>
```

```json
{
  "results": [
    { "tweetId": "1869099011122233344", "authorId": "u_77", "createdAt": "2026-12-11T18:42:05Z",
      "text": "What a cricket final!", "likes": 2510, "retweets": 410, "score": 0.913 }
  ],
  "nextCursor": "eyJtYXhJZCI6MTg2OTA5OTAxMTEyMjIzMzM0NCwicGFnZSI6Mn0",
  "partial": false,
  "searchMetadata": { "tookMs": 38, "tiersQueried": ["realtime"] }
}
```

- **Latest** mode ka cursor = `maxTweetId` (agle page mein `tweet_id < maxTweetId`). Tweet IDs Snowflake-style time-ordered hain ([hld-17](#/topic/hld-17)), toh ID order = time order. Naye tweets aane se pages khiskte nahi.
- **Top** mode ka cursor = snapshot/session token (ranked list kuch der cache rehti hai), kyunki ranking har second badal sakti hai.
- `partial: true` jab koi shard timeout hua aur results thode adhoore hain (graceful degradation).

Internal indexing API (Kafka events, HTTP nahi): `TweetCreated`, `TweetDeleted`, `EngagementUpdated`, `UserSuspended`, `LegalTakedown(tweetId, countries)`.

## Data model

**Source of truth** tweets store hai (Tweet service ka DB, Manhattan/Cassandra jaisa). Search index ek **derived, rebuildable** copy hai.

**Index document (per tweet):**

| Field | Type | Use |
|---|---|---|
| tweet_id | long (Snowflake) | doc identity, time order |
| created_at | derived from ID | time filters, recency |
| author_id | long | `from:` filter, author quality, personalization |
| text terms | inverted (postings) | matching |
| hashtags, mentions, urls | inverted (separate fields) | `#tag`, `@user` queries |
| lang, has_media, has_link, is_reply | filter fields (bitsets) | filters |
| like_count, retweet_count, reply_count | **updatable doc values** | ranking |
| author_reputation | doc value | spam demotion |
| deleted / restricted_countries | bitset / small map | filtering |

**Inverted index** (per segment): `term → postings list of local doc IDs`, doc IDs time ke order mein assign (naya tweet = bada doc ID). Positions optional (phrase queries ke liye). Details [hld-25](#/topic/hld-25) mein.

**Physical layout:**

```text
Real-time tier:  partition p = hash(tweet_id) % 128
                 each partition: replicas × 3, in-memory segments of ~10M tweets each, newest segment being written
Archive tier:    time slice (e.g. per week) → within slice, partition by hash(tweet_id)
                 segments on SSD, immutable, merged/optimised offline
```

## High-level design

```mermaid
flowchart LR
    TS["Tweet service"] --> K[["Kafka: tweet events"]]
    K --> IP["Indexing pipeline"]
    IP --> RT["Real-time index partitions"]
    ENG["Engagement stream"] --> RT
    K --> AB["Archive builder (batch)"]
    AB --> AR["Archive index, SSD"]
    U["Client"] --> GW["API gateway"]
    GW --> B["Search broker"]
    B --> QC[("Query cache")]
    B -->|"scatter"| RT
    B -->|"only if needed"| AR
    B --> RK["Ranker"]
```

**Write path (tweet → searchable):**

1. User tweet post karta hai; Tweet service DB mein likhta hai aur `TweetCreated` Kafka pe (partitioned by tweet_id).
2. **Indexing pipeline** (stateless workers): language detection, tokenization, normalization, entity extraction (hashtags, mentions, URL expansion), spam/quality signals, author reputation lookup. Output: index document.
3. Document apne real-time partition (`hash(tweet_id) % 128`) ke saare replicas pe jaata hai (har replica Kafka se khud consume kare, ya ek per-partition topic). Replica use **current in-memory segment** mein append karta hai: postings ke end mein naya doc ID.
4. Segment searchable turant (single writer, readers lock-free snapshot dekhte hain). End-to-end ~ few seconds.
5. Engagement events (likes/retweets) alag stream se aate hain aur sirf doc values update karte hain, re-index nahi.
6. Har din/hafte archive builder (batch) purane tweets ko optimised SSD segments mein likhta hai; real-time tier se 7 din purane segments drop.

**Read path (query):**

1. Client → gateway → **search broker**. Broker query parse karta hai (terms, operators, filters), normalize karta hai, aur **query cache** check (hot queries).
2. Miss → broker query ko real-time tier ke **har partition** ke ek replica pe bhejta hai (scatter).
3. Har partition apne segments newest-first scan karta hai, matching docs pe cheap score, aur **early termination** ke saath top K (e.g. 100) candidates return karta hai.
4. Broker results merge (gather), zaroorat pade toh archive tier query karta hai, phir top ~few hundred candidates ko **ranker** (ML) re-rank karta hai, deleted/restricted filter dobara lagata hai, aur top 20 return.

## Deep dives

### 1. Real-time indexing pipeline

**Tokenization** tweets pe tricky hai:

- Hashtags (`#INDvAUS`) aur mentions (`@bcci`) alag fields mein bhi index karo, aur hashtag ko plain term (`indvaus`) ke roop mein bhi, taaki "INDvAUS" search bhi mile.
- Multilingual: Hindi, Hinglish, Japanese, Arabic... Language detect karke language-specific analyzer (CJK ke liye n-grams/segmentation). Hinglish jaise code-mixed text pe stemming risky hai, toh recall ke liye light normalization (lowercase, unicode folding) aur stemming sirf jahan reliable ho.
- URLs: shortened link expand karke domain index karo (`url:youtube.com`).
- Emojis bhi searchable ho sakte hain (terms ki tarah).

**Freshness kaise milti hai**: classic Lucene-style system mein naya document batch mein segment flush aur "refresh" ke baad visible hota hai (Elasticsearch ka default refresh ~1 s). Twitter ne apne real-time engine (Earlybird, Lucene pe based) ke baare mein publicly bataya hai ki usme in-memory segments hain jahan ek single writer thread postings append karta hai aur readers bina lock ke padhte hain, isliye tweet seconds mein searchable hota hai. Concept yaad rakho:

- **Append-only, in-memory segment**: naya doc ID hamesha bada, toh postings list mein sirf end pe append. Koi sorting/rewrite nahi.
- **Single writer per segment, many readers**: writer ek "max published doc ID" atomically aage badhata hai (volatile/memory barrier), readers sirf usse chhote IDs padhte hain. Lock-free reads.
- Segment full (~10M docs) hua toh freeze (read-only, compact representation), naya segment shuru.

**Ordering aur durability**: Kafka partition by tweet_id; index node crash ho toh replica serve karta hai, aur naya node Kafka offset (last checkpoint/snapshot) se replay karke catch up. Index source of truth nahi, toh full rebuild bhi possible (tweets DB / Kafka se).

**Engagement updates**: likes har second lakhon. Har like pe document re-index karna bahut mehenga. Isliye `like_count` jaise fields **in-place updatable doc values** (ek array indexed by doc ID) mein, aur batched updates (har kuch second mein per tweet aggregate). Ranking unhe query time pe padhti hai.

### 2. Sharding: by document aur by time

Do classic tareeke:

| | Document partitioning | Term partitioning |
|---|---|---|
| Kaise | Har shard ke paas tweets ka ek subset, aur un tweets ke **saare** terms | Har shard ke paas kuch terms ki **poori** postings lists |
| Write | Ek tweet = ek shard (sasta) | Ek tweet ke 20 terms = ~20 shards pe writes |
| Query | Har shard pe (scatter-gather), local AND/OR | Sirf query terms wale shards, par multi-term AND ke liye postings network pe move karni padti hain |
| Hot terms | Load spread (har shard pe thoda "cricket") | "cricket" wala shard event ke time pighal jaayega |
| Choice | ✓ industry standard | Rare at scale |

**Hamara choice: document partitioning** (`hash(tweet_id) % 128`). Har query sab partitions pe jaati hai, par har partition ka kaam chhota aur parallel hai, aur hot terms naturally spread ho jaate hain.

**Time tiering** upar se: queries ka bada hissa recent data pe hai, aur Latest mode toh newest-first hi chahta hai.

- **Real-time tier**: last ~7 days, RAM, 128 partitions × 3 replicas. Har partition ke andar segments bhi time ke order mein.
- **Archive tier**: saalon ka data, SSD, time slices (e.g. weekly) × hash partitions. Sirf tab query hota hai jab real-time tier se kaafi results na milein ya query explicitly purani range maange (`until:2019`).
- Isse broker ka ek bada optimisation: "kya archive chhoona zaroori hai?" Mostly nahi.

Replicas query throughput ke liye hain: 20K QPS × 128 partitions ka load replicas mein baant'te hain, aur ek replica slow ho toh doosre ko **hedged request** ([hld-21](#/topic/hld-21)).

### 3. Scatter-gather query aur tail latency

Broker ka flow:

```mermaid
sequenceDiagram
    participant B as Broker
    participant P1 as Partition 1
    participant P2 as Partition 2
    participant PN as Partition N
    B->>P1: query + top K + deadline 80 ms
    B->>P2: query + top K + deadline 80 ms
    B->>PN: query + top K + deadline 80 ms
    P1-->>B: top K (score, tweetId)
    P2-->>B: top K
    Note over B,PN: PN slow, hedge to another replica at p95
    PN-->>B: top K (from replica)
    B->>B: merge with a heap, re-rank top few hundred, filter deletes
```

**Tail latency ka math**: agar ek partition ka p99 = 50 ms aur query 128 partitions pe jaati hai, toh **kam se kam ek** partition ke slow hone ka chance `1 − 0.99^128 ≈ 72%`. Matlab broker ka p50 bhi leaf ke p99 jaisa ho jaata hai! Fixes:

- **Hedged requests**: p95 time tak jawab na aaye toh same partition ke doosre replica ko bhejo, jo pehle aaye use lo.
- **Deadline + partial results**: 80 ms tak jo aaya usse jawab do, `partial: true`. Search ke liye 127/128 partitions ka result bilkul theek hai.
- **Leaf pe chhota kaam**: early termination (next), aur sirf (score, tweetId) return karo, poora document nahi. Hydration (text, author, media) broker baad mein top 20 ke liye karta hai.
- **Two-level fan-out**: 1000+ partitions ho jaayein toh broker → mid-level aggregators → leaves (fan-out tree), taaki ek broker pe 1000 connections na hon.

### 4. Ranking aur early termination

**Latest mode**: simple: matching tweets newest first. Postings list ko **end se** padho (bade doc IDs = naye), pehle 20 matches pe ruk jao. Kaam ~O(results), poori list nahi.

**Top mode** ka score in signals ka mix hai:

- **Text relevance**: BM25-jaisa (term frequency chhoti tweets mein kam matter karti hai; hashtag/exact phrase match boost).
- **Recency**: exponential decay, e.g. score × e^(−age/τ) with τ ~ kuch ghante (event search ke liye aur chhota).
- **Engagement**: likes, retweets, replies (log scale, kyunki 10 → 100 likes ka fark 10K → 10.1K se zyada matter karta hai) aur engagement velocity.
- **Author quality**: verified/reputation, spam score demotion.
- **Personalization**: author ko tum follow karte ho, ya tumhare network mein engaged hai.

**Two-stage ranking**: leaf pe cheap formula (relevance + recency + engagement) se top K candidates; broker pe merged top ~500 pe heavier ML model (personalization ke saath). Mehenga model sirf sau-do-sau tweets pe chalta hai, crore pe nahi.

**Early termination**: "cricket" ki postings list event ke din 1 crore entries ki ho sakti hai. Poori padhna aur score karna bekaar hai jab sirf top 20 chahiye. Tricks:

1. **Time-ordered postings + scan budget**: newest se padho, pehle N (e.g. 1000) matches pe score karke ruk jao. Recency pehle se ranking ka bada signal hai, toh purane tweets ka top 20 mein aana mushkil.
2. **Tier/segment skip**: real-time tier ke naye segments se kaafi candidates mil gaye toh purane segments aur archive skip.
3. **Score upper bounds (WAND / block-max)**: postings blocks ke liye max possible score precompute; agar block ka max score current top-K ke minimum se kam hai, toh poora block skip ([hld-25](#/topic/hld-25)).

Trade-off: purana par bahut viral tweet (pichle hafte ka, 1 lakh likes) skip ho sakta hai. Fix: Top mode ke liye ek chhota **high-engagement index** (sirf popular tweets) alag se query karo aur merge.

Neeche demo: time-sliced segments, newest-first AND intersection, tombstoned delete, scoring (engagement decayed by age), aur segment-level early termination.

```java run
import java.util.*;

record Tweet(long id, long minute, String text, int likes) {}

record Hit(Tweet tweet, long score) {}

// One time-sliced index segment (e.g. "last 1 hour"). Doc ids grow with time,
// so walking a posting list from the end = newest first.
class Segment {
    final String name;
    private final List<Tweet> docs = new ArrayList<>();
    private final Map<String, List<Integer>> postings = new HashMap<>();
    private final Set<Long> deleted = new HashSet<>();

    Segment(String name) { this.name = name; }

    static Set<String> tokenize(String text) {
        Set<String> terms = new LinkedHashSet<>();
        for (String t : text.toLowerCase().split("[^a-z0-9]+")) if (!t.isEmpty()) terms.add(t);
        return terms;
    }

    void index(Tweet t) {
        int docId = docs.size();
        docs.add(t);
        for (String term : tokenize(t.text())) postings.computeIfAbsent(term, k -> new ArrayList<>()).add(docId);
    }

    void delete(long tweetId) { deleted.add(tweetId); } // tombstone, filtered at query time

    // AND query, newest first, stops after `budget` matches (early termination).
    List<Tweet> search(List<String> terms, int budget) {
        List<List<Integer>> lists = new ArrayList<>();
        for (String term : terms) {
            List<Integer> p = postings.get(term);
            if (p == null) return List.of();
            lists.add(p);
        }
        int[] pos = new int[lists.size()];
        for (int i = 0; i < pos.length; i++) pos[i] = lists.get(i).size() - 1;
        List<Tweet> out = new ArrayList<>();
        while (out.size() < budget) {
            // Walking newest -> oldest, a common doc can be at most the smallest current head.
            int candidate = Integer.MAX_VALUE;
            for (int i = 0; i < pos.length; i++) {
                if (pos[i] < 0) return out;
                candidate = Math.min(candidate, lists.get(i).get(pos[i]));
            }
            boolean inAll = true;
            for (int i = 0; i < pos.length; i++) {
                while (pos[i] >= 0 && lists.get(i).get(pos[i]) > candidate) pos[i]--;
                if (pos[i] < 0 || lists.get(i).get(pos[i]) != candidate) inAll = false;
            }
            if (inAll) {
                Tweet t = docs.get(candidate);
                if (!deleted.contains(t.id())) out.add(t);
                for (int i = 0; i < pos.length; i++) pos[i]--;
            }
        }
        return out;
    }
}

class SearchBroker {
    private final List<Segment> newestFirst;
    SearchBroker(List<Segment> newestFirst) { this.newestFirst = newestFirst; }

    static long score(Tweet t, long nowMinute) {
        long age = nowMinute - t.minute();
        return (t.likes() + 1) * 1000L / (age + 10); // engagement, decayed by age
    }

    List<Hit> search(String query, int k, long nowMinute) {
        List<String> terms = new ArrayList<>(Segment.tokenize(query));
        List<Hit> hits = new ArrayList<>();
        for (Segment seg : newestFirst) {
            if (hits.size() >= k * 2) { // enough fresh candidates: skip older segments
                System.out.println("  " + seg.name + ": skipped (early termination)");
                continue;
            }
            List<Tweet> found = seg.search(terms, k * 2);
            System.out.println("  " + seg.name + ": " + found.size() + " match(es)");
            for (Tweet t : found) hits.add(new Hit(t, score(t, nowMinute)));
        }
        hits.sort(Comparator.comparingLong(Hit::score).reversed().thenComparing(h -> -h.tweet().id()));
        return hits.subList(0, Math.min(k, hits.size()));
    }
}

public class Main {
    public static void main(String[] args) {
        Segment lastHour = new Segment("segment[last-hour]");
        Segment today = new Segment("segment[today]");
        Segment older = new Segment("segment[older]");
        older.index(new Tweet(1, 10, "India vs Australia final #cricket", 900));
        today.index(new Tweet(2, 600, "Cricket final tickets sold out", 40));
        today.index(new Tweet(3, 700, "Watching the cricket final tonight", 300));
        lastHour.index(new Tweet(4, 1430, "What a cricket final!", 25));
        lastHour.index(new Tweet(5, 1435, "Final over drama #cricket", 120));
        lastHour.index(new Tweet(6, 1438, "Cricket FINAL: spam link here", 0));
        lastHour.delete(6); // takedown: tombstoned

        SearchBroker broker = new SearchBroker(List.of(lastHour, today, older));
        System.out.println("query: cricket final (k=2)");
        for (Hit h : broker.search("cricket final", 2, 1440))
            System.out.println("  tweet " + h.tweet().id() + " score " + h.score() + " -> " + h.tweet().text());
    }
}
```

```output
query: cricket final (k=2)
  segment[last-hour]: 2 match(es)
  segment[today]: 2 match(es)
  segment[older]: skipped (early termination)
  tweet 5 score 8066 -> Final over drama #cricket
  tweet 4 score 1300 -> What a cricket final!
```

Dhyan do: tweet 6 match karta tha par tombstone ki wajah se filter hua. Aur `older` segment ka tweet 1 (900 likes) skip ho gaya, kyunki fresh candidates kaafi the. Latest-heavy search ke liye ye sahi trade-off hai; Top mode ke liye high-engagement index wala fix upar likha hai.

### 5. Hot queries caching aur deletes/takedowns

**Hot queries**: search traffic bahut skewed hai: event ke time top 1,000 queries total ka bada hissa hoti hain, aur ek hi query ("final over") pe hazaron QPS.

- **Broker-level result cache**: key = normalized query + filters + mode + language (user-specific personalization ke bina). Value = top ~200 candidate IDs with base scores. **TTL bahut chhota (5–15 s)** kyunki real-time freshness chahiye. 10 s ka TTL bhi 5,000 QPS wali query ko leaf pe 0.1 QPS bana deta hai.
- **Request coalescing**: cache miss pe same query ki 500 concurrent requests → sirf ek scatter-gather, baaki uska wait karein ([hld-13](#/topic/hld-13) stampede protection).
- **Personalization cache ke baad**: cached candidate list pe har user ke liye light re-rank (followed authors boost) broker mein.
- **Incremental refresh** (advanced): cached result ke saath "max tweet ID seen" rakho; refresh pe sirf usse naye tweets query karo aur merge.

**Deletes aur takedowns** (correctness + legal, bahut important):

- Inverted index mein postings se entry nikaalna mehenga hai (immutable segments). Isliye **tombstones**: har segment ka ek **deleted bitset** (doc ID → deleted). `TweetDeleted` event aate hi bit set; query time pe filter. Background segment merge physically purge karta hai.
- **Latency target**: delete → search se gayab ~seconds mein. Deletes ko indexing pipeline mein **priority** do (alag Kafka topic / partition, jaldi consume).
- **Caches**: cached results mein deleted tweet reh sakta hai. Broker response bhejne se pehle final list ko ek **fast deleted-IDs set** (Redis / in-memory Bloom filter + exact check, recent deletes ka) se filter kare, aur hydration ke time tweet service se status check (deleted tweet hydrate hi nahi hoga).
- **Account suspension**: ek user ke saare tweets. Har tweet ka bit set karna slow hai; isliye **author-level filter**: suspended author IDs ka set, query time pe filter.
- **Country-specific legal takedown**: tweet sirf kuch countries mein hidden. Doc pe `restricted_countries` field; query ke saath viewer country jaata hai, aur filter wahin. 
- Archive tier pe bhi same events apply hone chahiye (archive builder bhi deletes consume kare), warna purana data wapas aa jaayega.

::: warn
Delete ka sabse common bug: "index se hata diya, par cache aur archive se nahi". Interview mein teeno jagah bolna: real-time segments (tombstone bitset), result caches (post-filter), archive (same event stream). Plus rebuild ke time deleted tweets dobara index na hon (source DB mein bhi deleted flag).
:::

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Index partitioning | Term-partitioned | Document-partitioned | Document: cheap writes, hot terms spread, local AND. Cost: scatter-gather to all shards. |
| Data tiers | One big index | Real-time RAM tier + archive SSD tier | Tiers: most queries recent; RAM for speed, SSD for cost; archive rarely touched. |
| Freshness | Batch refresh (minutes) | Append-only in-memory segments | Append-only: seconds-level freshness, lock-free reads. |
| Engagement in ranking | Re-index on every like | Updatable doc values, batched | Doc values: no re-index churn. |
| Ranking | One heavy model on all matches | Two-stage: cheap at leaf, ML at broker | Two-stage: ML only on top few hundred. |
| Completeness vs speed | Scan everything | Early termination + deadlines + partial results | Speed: top 20 chahiye, 127/128 shards kaafi. Top mode ke liye high-engagement index. |
| Deletes | Rewrite segments | Tombstone bitsets + post-filter + merges | Tombstones: instant, cheap; merges purge later. |
| Build vs buy | Elasticsearch/OpenSearch cluster | Custom engine (Lucene-based) | Is scale pe custom tuned engine (Twitter ne yahi kiya); chhote scale pe Elasticsearch bilkul theek. |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Fan-out**: 200K QPS × 128 partitions = 25M leaf requests/s. Fix: zyada replicas, caching (hot queries), two-level fan-out, aur time tiering se partitions chhote.
- **Ingest spike** (30K → 300K tweets/s): Kafka buffer karta hai; indexing workers stateless scale; index writer per partition bottleneck ho toh partitions badhao (re-partition naye segments se shuru karna easiest, kyunki purane segments time ke saath khud expire hote hain).
- **Hot query storm**: cache + coalescing + leaf-level rate limiting; worst case pe degraded mode (sirf Latest, chhota budget).
- **Memory**: real-time tier RAM se bahar jaaye toh window 7 → 4 din, ya compressed postings, ya kuch purane segments SSD pe.

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| Ek partition ke saare replicas down | Us 1/128 data ke results missing | Partial results flag; naya replica Kafka replay / snapshot se rebuild |
| Indexing pipeline lag | Search stale (freshness SLO breach) | Kafka buffer; workers scale; alert on lag |
| Bad analyzer deploy (tokenization bug) | Galat matches | Fix, phir affected window ko Kafka se re-index (index rebuildable) |
| Broker overload | High latency | Autoscale brokers, shed load, cache TTL thoda badhao |
| Delete event lost | Deleted tweet dikh raha hai (legal risk) | Hydration time pe source DB check final guard; reconciliation job |

**Monitoring jo matter karta hai:** indexing freshness (tweet created → searchable, p99), Kafka lag per partition, broker p50/p99 aur partial-result rate, per-partition latency (slow replica detection), cache hit ratio for top queries, delete propagation latency, zero-result rate (analyzer bugs pakadne ke liye), QPS per tier.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: freshness (seconds), Latest vs Top, history depth, filters, deletes |
| 5–9 | Estimates: ~6K tweets/s, ~20K searches/s peak, ~200 B/tweet, 7-day tier ~700 GB in RAM, archive ~350 TB |
| 9–12 | API: search with mode, filters, cursor (max ID for Latest), partial flag |
| 12–16 | Data model: index doc fields, inverted index basics (link hld-25), updatable doc values |
| 16–23 | HLD: Kafka → indexing pipeline → real-time partitions; broker → scatter-gather → ranker; archive tier |
| 23–38 | Deep dives: doc vs term partitioning + time tiers, tail latency (hedging, partial), ranking + early termination, hot query cache, deletes |
| 38–45 | Failures, 10x, monitoring, wrap-up |

**L4 (SDE-2) answer must cover:** inverted index with tokenization, Kafka-based indexing pipeline, document-partitioned shards with scatter-gather, merge top-K at broker, recency + engagement ranking, caching popular queries, deletes via tombstones.

**L5 extras:** time tiers (RAM real-time vs SSD archive), append-only in-memory segments for seconds-level freshness, tail-latency math with hedging and partial results, two-stage ranking, early termination (time-ordered postings, block-max/WAND) and its trade-off, coalescing, delete propagation across caches and archive, country-specific takedowns.

**Common follow-ups:**

- *"Phrase search ('final over')?"* Postings mein positions store karo; AND intersection ke baad positions check (adjacent). Thoda zyada memory.
- *"Typos aur synonyms?"* Query rewriting at broker: spelling correction (query logs se), synonyms expansion ("IND" → "India") OR terms ke roop mein.
- *"Semantic search (meaning se)?"* Tweets ke embeddings, vector index (ANN, e.g. HNSW) as another candidate source; broker keyword + vector candidates merge karke rank kare (hybrid retrieval).
- *"Elasticsearch use kar lein?"* Chhote/medium scale pe haan (sharding, replicas, refresh ~1 s built-in). Twitter scale aur seconds freshness pe custom tuned engine; interview mein dono bolo with reason.
- *"Ek naye partition count pe reshard?"* Real-time tier: naye segments naye scheme se likho, purane 7 din mein khud expire. Archive: offline rebuild.

## Quick recap

- Twitter search = **real-time inverted index**: tweet → Kafka → indexing pipeline (tokenize, hashtags/mentions, language, spam signals) → partition → in-memory append-only segment → searchable in seconds.
- **Document partitioning** (`hash(tweet_id)`) + **time tiers** (7-day RAM real-time tier, SSD archive). Term partitioning hot terms aur multi-term AND pe toot'ta hai.
- Query = broker **scatter-gather**: har partition top K, broker heap merge, ML re-rank top few hundred, filter, hydrate top 20.
- Tail latency: 128 shards × p99 → hedged requests, deadlines, partial results, leaf pe sirf IDs + scores.
- Ranking: BM25-ish relevance + recency decay + log(engagement) + author quality + personalization; two-stage.
- **Early termination**: newest-first postings with scan budget, skip older tiers/segments, block-max/WAND; trade-off handled with a high-engagement index.
- Hot queries: short TTL cache (5–15 s), request coalescing, personalize after cache.
- Deletes/takedowns: tombstone bitsets, author suspension filter, country restrictions, post-filter caches, archive bhi same events, hydration pe final check.

::: card
@q Real-time search mein tweet seconds mein searchable kaise hota hai?
@a Tweet event Kafka se indexing pipeline mein (tokenize, entities, language, spam signals), phir uske partition ke in-memory current segment mein append. Doc IDs time ke saath badhte hain, toh postings mein sirf end pe append; single writer ek "max visible doc ID" aage badhata hai aur readers lock-free padhte hain. Batch refresh ka wait nahi.
:::

::: card
@q Document partitioning vs term partitioning, Twitter search ke liye kaunsa?
@a Document: har shard ke paas tweets ka subset aur unke saare terms; write ek shard pe, AND local, hot terms spread; cost: har query sab shards pe (scatter-gather). Term: har shard kuch terms ki poori postings; ek tweet ka write ~20 shards pe, multi-term AND mein postings network pe, aur hot term ka shard pighal jaata hai. Isliye document partitioning.
:::

::: card
@q Time tiering kya hai aur kyun?
@a Recent data (e.g. last 7 days) ek real-time tier mein RAM mein, purana data archive tier mein SSD pe (time slices × hash partitions). Zyada tar queries recent data pe hoti hain, toh fast tier chhota aur tez; archive sirf tab query hota hai jab recent se kaafi results na milein ya query purani range maange.
:::

::: card
@q Scatter-gather mein tail latency problem kya hai aur fix?
@a Query 128 shards pe gayi aur har shard ka p99 50 ms hai, toh kisi ek ke slow hone ka chance ~1 − 0.99^128 ≈ 72%, yaani broker ka typical latency leaf ke p99 jaisa. Fix: hedged requests (p95 pe doosre replica ko), per-request deadline + partial results, leaf se sirf IDs + scores, aur zyada shards pe two-level fan-out.
:::

::: card
@q Top mode ranking ke signals kya hain?
@a Text relevance (BM25-ish, hashtag/phrase boost), recency decay (e^(−age/τ)), engagement (log of likes/retweets/replies aur velocity), author quality/spam score, aur personalization (followed authors). Two-stage: leaf pe cheap formula se top K, broker pe ML model sirf merged top few hundred pe.
:::

::: card
@q Early termination kaise karte hain aur iska risk kya hai?
@a Postings time order mein hain, toh newest se padho aur scan budget (e.g. 1000 matches) pe ruk jao; naye segments/tier se kaafi candidates mil gaye toh purane skip; block-max/WAND se low-score blocks skip. Risk: purana par bahut viral tweet miss ho sakta hai, toh Top mode ke liye chhota high-engagement index alag se query karke merge.
:::

::: card
@q Likes/retweets ka count ranking mein kaise update karte ho bina re-index kiye?
@a Counts ko updatable doc values mein rakho (doc ID se indexed arrays), inverted postings mein nahi. Engagement stream se batched updates (per tweet har kuch second aggregate). Query time pe ranker unhe padhta hai. Har like pe re-index karna crore writes/s ka waste hoga.
:::

::: card
@q Hot queries ("final over") ke liye caching kaise karoge?
@a Broker pe result cache: key = normalized query + filters + mode + language, value = top ~200 candidate IDs with base scores, TTL 5–15 s (freshness ke liye chhota). Miss pe request coalescing (ek hi scatter-gather). Personalization cache ke baad per user light re-rank. 10 s TTL bhi hazaron QPS ko leaf pe ~0.1 QPS bana deta hai.
:::

::: card
@q Deleted tweet search se kaise hatate ho?
@a Segments immutable-ish hain, toh deleted bitset (tombstone) set karo, query time pe filter, background merges physically purge. Delete events priority path pe. Caches ke results ko broker ek recent-deletes set se post-filter kare, aur hydration pe source DB check. Archive bhi same events consume kare. Suspension ke liye author-level filter, legal takedown ke liye per-country restriction field.
:::

::: card
@q Latest mode ka cursor kaise design karoge?
@a Tweet IDs Snowflake-style time-ordered hain, toh cursor = last page ka min tweet ID (`max_id`); next page `tweet_id < max_id`. Naye tweets aane se pages shift nahi hote (offset ki tarah duplicates/skips nahi). Top mode ke liye ranked snapshot ka token, kyunki ranking badalti rehti hai.
:::

::: card
@q Elasticsearch se kaam chal jaayega?
@a Chhote/medium scale pe haan: sharding, replicas, ~1 s refresh, BM25, aggregations sab built-in. Twitter scale (crore tweets/day, 20K+ QPS, seconds freshness, custom ranking aur early termination) pe custom Lucene-based tuned engine banaya gaya. Interview mein dono bolo, reason ke saath.
:::

::: quiz
@q Twitter search ke liye document partitioning term partitioning se behtar kyun hai?
@options
- Document partitioning mein query sirf ek shard pe jaati hai
- Ek tweet ka write ek shard pe hota hai, AND intersection local rehta hai, aur hot terms ka load saare shards mein bant jaata hai
- Term partitioning mein inverted index nahi hota
- Document partitioning ko replicas ki zaroorat nahi
@answer 2
@explain Document partitioning ka cost scatter-gather hai (har query sab shards pe), par writes sasti, AND local aur hot term ka load spread. Term partitioning mein "cricket" wala shard event ke time overload hota hai.
:::

::: quiz
@q Query 100 shards pe jaati hai, har shard ka p99 = 50 ms. Kitne percent queries mein kam se kam ek shard 50 ms se slow hoga (approx)?
@options
- 1%
- 10%
- ~63%
- 100%
@answer 3
@explain 1 − 0.99^100 ≈ 0.63. Isliye fan-out systems mein hedged requests, deadlines aur partial results zaroori hain.
:::

::: quiz
@q Naya tweet seconds mein searchable banane ka key idea?
@options
- Har tweet ke baad poora index rebuild
- In-memory segment mein append-only postings (doc IDs time ke saath badhte hain), single writer aur lock-free readers
- Tweets ko pehle archive tier mein likhna
- Har query pe tweets DB pe LIKE '%term%' chalana
@answer 2
@explain Naye doc ID hamesha bade hain, toh postings ke end pe append; writer visible max doc ID aage badhata hai, readers bina lock ke padhte hain. Rebuild ya LIKE scan is scale pe impossible.
:::

::: quiz
@q Early termination ka risk Top mode mein kya hai, aur common fix?
@options
- Koi risk nahi
- Purana par bahut viral tweet miss ho sakta hai; fix: chhota high-engagement index alag se query karke merge
- Results kabhi sort nahi honge
- Deleted tweets dikhne lagenge
@answer 2
@explain Newest-first scan budget recent tweets ko favour karta hai. Top mode mein engagement bhi matter karta hai, isliye popular tweets ka alag chhota index candidates add karta hai.
:::

::: quiz
@q Hot query ke result cache ka TTL kitna rakhna sensible hai real-time search mein?
@options
- 24 hours
- 1 hour
- 5–15 seconds, saath mein request coalescing
- Cache karna hi nahi chahiye
@answer 3
@explain Real-time freshness ke liye TTL chhota, par hazaron QPS wali query ke liye 10 s ka TTL bhi leaf load ko bahut kam kar deta hai. Coalescing miss pe stampede rokta hai.
:::

::: quiz
@q Tweet delete hua. Kaunsi jagah filter karna bhool jaana sabse common bug hai?
@options
- Sirf real-time index
- Result cache aur archive tier, jahan purani copy reh jaati hai
- Kafka topic
- Client app ka UI
@answer 2
@explain Real-time index mein tombstone set ho jaata hai, par cached result lists aur archive segments mein tweet reh sakta hai. Broker post-filter, archive delete events, aur hydration pe source DB check teeno chahiye.
:::

::: quiz
@q Likes count ko ranking ke liye kahan rakhna chahiye?
@options
- Inverted index ki postings mein, har like pe re-index
- Updatable doc values (doc ID se indexed arrays) mein, batched updates ke saath
- Sirf tweets DB mein, query time pe har result ke liye DB call
- Client se bhejwa lo
@answer 2
@explain Doc values in-place update ho jaate hain bina postings chhede. Har like pe re-index ya har result pe DB call dono is scale pe bahut mehenge hain.
:::
