# Design: News Feed

Facebook kholo, LinkedIn kholo, Instagram kholo: sabse pehle jo screen dikhti hai woh **news feed** hai. Tum jinhe follow karte ho (ya jinse connected ho), unke posts ek list mein, naye upar, kuch ranking ke saath, infinite scroll. Dekhne mein simple, par andar ek classic dilemma chhupa hai: **post likhte waqt kaam karo ya feed padhte waqt?** Ek normal user ke 200 followers hain, ek cricketer ke 10 crore. Dono ke liye same strategy nahi chalegi. Yahi "fan-out" problem is design ka dil hai, aur interviewer 45 minute mein se 15 isi pe bitayega.

Is chapter mein hum Facebook/LinkedIn style home feed design karenge: requirements, numbers, API, data model, high-level design, aur phir deep dives (fan-out on write vs read vs hybrid, feed cache ka structure, cursor pagination, ranking pipeline, media aur freshness). Concepts dobara nahi padhayenge: caching [hld-13](#/topic/hld-13), sharding [hld-11](#/topic/hld-11), Kafka [hld-18](#/topic/hld-18) aur IDs [hld-17](#/topic/hld-17) mein hai; yahan unhe use karenge.

## Problem and scope

Hum ek social network ka **home feed** bana rahe hain: user posts (text, photo, link) banata hai; doosre users jo use follow karte hain, unke feed mein woh post aata hai. Feed reverse-chronological se shuru hota hai aur baad mein ranked ho jaata hai. Feed tez khulna chahiye (aadhe second ke andar) aur scroll karte waqt naye pages aate rehne chahiye.

Interviewer se pehle 2–3 minute ye sawaal poochho:

- **Follow model kya hai?** Twitter/Instagram jaisa one-way follow, ya Facebook/LinkedIn jaisa two-way friendship? *Assume: one-way follow (friendship = do follows), max following ~5,000, followers unlimited.*
- **Feed chronological hai ya ranked?** *Assume: ranked, par ranking ka ML detail out of scope; high-level pipeline chahiye. Chronological fallback bhi ho.*
- **Kitne users?** *Assume: 50 crore (500M) DAU, global.*
- **Post mein kya hota hai?** *Assume: text (~1 KB tak), 0–4 images, ya ek video link. Video processing [hld-d08](#/topic/hld-d08) ka kaam hai.*
- **Post kitni jaldi followers ko dikhe?** *Assume: kuch seconds (5–10 s) chalega. Apna post turant dikhna chahiye.*
- **Likes / comments?** *Assume: counts feed pe dikhte hain, par like/comment system ka design out of scope.*
- **Mobile + web dono?** *Assume: haan, same API.*

::: tip
"Feed" sunte hi seedha Redis aur Kafka mat bolna. Pehle **follower distribution** poochho ("kya kuch users ke crores followers hain?"). Yahi ek sawaal batata hai ki tumhe celebrity problem pata hai, aur poora design isi pe mudta hai.
:::

## Requirements

### Functional

1. User **post create** kar sake (text + media), edit aur delete bhi.
2. User doosre users ko **follow / unfollow** kar sake.
3. **Home feed**: jinhe follow karte ho unke posts, ranked ya newest-first, infinite scroll (pagination).
4. Feed item ke saath author ka naam/photo, media thumbnails, like/comment counts.
5. **"New posts" indicator**: feed khula hai aur naye posts aaye toh upar "5 new posts" pill.
6. User ka **profile timeline** (sirf us user ke posts) bhi dikhe.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Feed load latency | p99 < 500 ms (server side ~200 ms) | Feed app ka pehla screen hai; slow = user chala gaya |
| Post publish latency | API p99 < 300 ms (fan-out async) | User ko "posted" turant dikhe |
| Freshness | Followers ke feed mein ~5–10 s mein | Social apps mein thoda delay chalta hai |
| Availability | 99.95%+ feed read path | Feed down = app down |
| Consistency | Eventual for others' posts; **read-your-writes** for own posts | Apna post gayab dikhe toh user dobara post karega |
| Scale | 500M DAU, read-heavy (~100:1 reads vs post writes) | Design read path ke liye optimize karo |
| Durability | Post kabhi lose na ho | Posts source of truth DB mein, cache sirf copy |

### Out of scope

- Ads insertion, sponsored posts (bas "ranking ke baad blend hote hain" bolna kaafi hai).
- Like/comment service ka andar ka design, notifications ([hld-d07](#/topic/hld-d07)), search, stories, DMs.
- ML ranking model ki internals (features, training). High-level pipeline hi.
- Content moderation pipeline ka detail (bas ek async check ka box).

## Back-of-the-envelope estimates

Assumptions ([hld-07](#/topic/hld-07) style, rounded):

| Assumption | Value |
|---|---|
| DAU | 500M = 5 × 10^8 |
| Feed opens / refresh per user per day | 10 |
| Posts per day | 10% of DAU post 1 per day = 5 × 10^7 |
| Average followers per author | ~200 (median kam, tail bahut lamba) |
| Post metadata size | ~1 KB (text + ids + timestamps) |
| Posts with images | ~20%, ~500 KB per post after resizing (sab sizes milake) |

Steps:

1. **Feed read QPS**: 5 × 10^8 × 10 = 5 × 10^9 requests/day ÷ 10^5 s ≈ **50K QPS avg**, peak 3× ≈ **150K QPS**.
2. **Post write QPS**: 5 × 10^7 / 10^5 ≈ **500 posts/s avg**, peak ~**2K/s** (events, New Year).
3. **Fan-out writes** (agar har post har follower ke feed mein push karein): 5 × 10^7 × 200 = 10^10 feed inserts/day ≈ **100K inserts/s avg**, peak ~300K/s. Ek celebrity post (10 crore followers) akela 10^8 inserts hai. Ye number hi hybrid fan-out ki wajah hai.
4. **Post storage**: 5 × 10^7 × 1 KB = 50 GB/day ≈ **~18 TB/year**, 3× replication ke saath ~55 TB/year. Sharded DB chahiye, ek machine nahi.
5. **Media storage**: 10^7 image posts × 500 KB = 5 TB/day ≈ **~1.8 PB/year** (object storage + CDN, DB mein nahi).
6. **Feed cache**: har user ke feed mein last ~500 post ids rakhein, har entry ~16 bytes (post id 8 B + score 8 B), Redis overhead ke saath ~50 bytes → ~25 KB/user. 500M × 25 KB ≈ **12 TB**. Itna sab RAM mein? Sirf **active users** ka rakho (say 30% daily active hot set ka cache) aur list 200 pe cap karo → ~2–4 TB. 64 GB usable per Redis node → ~50–60 nodes + replicas. Doable.
7. **Feed response size**: 20 posts × ~1 KB metadata = ~20 KB (media CDN se alag aata hai). 150K QPS × 20 KB = **~3 GB/s peak egress** API se. Images ka egress CDN pe, bahut zyada.

Conclusion jo numbers se nikla: read path ko precomputed feed (cache) se serve karna padega (150K QPS pe har request pe 200 users ke posts DB se join karna impossible), aur write path pe fan-out async hona chahiye (queue ke peeche), aur celebrities ke liye alag rasta.

## API design

REST, JSON, auth via bearer token (gateway pe validate, [hld-05](#/topic/hld-05)). User id token se aata hai, URL mein nahi.

**Post create** (retry-safe, isliye idempotency key, [hld-17](#/topic/hld-17)):

```http
POST /v1/posts
Authorization: Bearer <token>
Idempotency-Key: 7f3c2a90-1b4e-4c1d-9a55-0e7d1f2b8c11
Content-Type: application/json

{
  "text": "Aaj Nandi Hills pe sunrise dekha",
  "mediaIds": ["m_81723", "m_81724"],
  "visibility": "FOLLOWERS"
}
```

```json
{
  "postId": "1873492019938476032",
  "createdAt": "2026-12-11T05:42:10Z",
  "status": "PUBLISHED"
}
```

**Media upload** pehle hota hai: client ko pre-signed URL milta hai, file seedha object storage mein jaati hai (app servers ke through nahi):

```http
POST /v1/media/upload-url
{ "contentType": "image/jpeg", "sizeBytes": 2483021 }

200 OK
{ "mediaId": "m_81723", "uploadUrl": "https://media-upload.example.com/...signature...", "expiresInSec": 900 }
```

**Home feed** (cursor pagination, offset nahi; deep dive 3):

```http
GET /v1/feed?limit=20&cursor=eyJzIjoxNzMzOTAwMDAwLCJpZCI6MTg3M30
```

```json
{
  "items": [
    {
      "postId": "1873492019938476032",
      "author": { "id": "u_42", "name": "Asha", "avatarUrl": "https://cdn.example.com/a/42_64.jpg" },
      "text": "Aaj Nandi Hills pe sunrise dekha",
      "media": [{ "type": "image", "thumbUrl": "https://cdn.example.com/m/81723_320.jpg" }],
      "likeCount": 128,
      "commentCount": 9,
      "createdAt": "2026-12-11T05:42:10Z"
    }
  ],
  "nextCursor": "eyJzIjoxNzMzODk5MDAwLCJpZCI6MTg1NX0",
  "hasMore": true
}
```

**Other endpoints**:

```http
GET    /v1/feed/new-count?since=<topCursor>      -> { "count": 5 }     (or pushed over SSE)
POST   /v1/users/{targetId}/follow               -> 204
DELETE /v1/users/{targetId}/follow               -> 204
GET    /v1/users/{userId}/posts?cursor=...       -> profile timeline
PATCH  /v1/posts/{postId}  /  DELETE /v1/posts/{postId}
```

::: note
Cursor **opaque** rakho (base64 of `{score, postId}`), client usse parse na kare. Kal tum cursor ka format badalna chaho (ranked session id daalna ho), toh client tootega nahi.
:::

## Data model

Teen tarah ka data hai, aur teeno ka access pattern alag hai, toh store bhi alag:

**1. Posts (source of truth)**: write-once, read-many, key-based lookup. Wide-column store (Cassandra / ScyllaDB) ya sharded MySQL, dono chalenge ([hld-08](#/topic/hld-08)).

```text
posts                                    -- partition key: post_id
  post_id        BIGINT  (Snowflake: time-sortable, hld-17)
  author_id      BIGINT
  text           TEXT
  media_keys     LIST<TEXT>
  visibility     TEXT
  created_at     TIMESTAMP
  updated_at     TIMESTAMP
  deleted        BOOLEAN    -- soft delete / tombstone

user_timeline                            -- partition key: author_id, clustering: post_id DESC
  author_id      BIGINT
  post_id        BIGINT
```

`user_timeline` ek author ke posts newest-first deta hai: profile page aur pull-based feed (celebrity posts) dono isi se padhte hain. Snowflake id time-sortable hai, toh `ORDER BY post_id DESC` hi newest-first hai, alag timestamp index ki zaroorat nahi.

**2. Social graph**: "X ke followers kaun?" (fan-out ke liye) aur "X kise follow karta hai?" (pull ke liye). Dono directions ke liye alag table, dono apne user id pe sharded:

```text
followers   PK (followee_id, follower_id)    -- shard by followee_id
following   PK (follower_id, followee_id)    -- shard by follower_id
follow_counts  user_id -> followers, following   (celebrity check yahin se)
```

Celebrity ke followers wali partition bahut badi hogi (10 crore rows). Isliye fan-out workers use **pages mein** padhte hain (`WHERE followee_id = ? AND follower_id > ? LIMIT 5000`).

**3. Feed cache (precomputed feeds)**: Redis / Valkey sorted set per user ([hld-13](#/topic/hld-13)):

```text
key:    feed:{userId}
type:   ZSET   member = postId, score = postId (time-sortable) or ranking score
cap:    ZREMRANGEBYRANK to keep only the newest ~200–500 entries
TTL:    a few days; inactive users' feeds simply expire
```

Saath mein hydration ke liye:

```text
post:{postId}        HASH  text, author_id, media, created_at      (post object cache)
user:{userId}        HASH  name, avatar                             (profile cache)
counts:{postId}      likeCount, commentCount (from the counter service, slightly stale is fine)
```

Feed cache mein **sirf ids** rakhte hain, poora post nahi. Kyun: ek post 200 feeds mein hai; poora post 200 jagah copy karna 200× memory hai, aur edit hone pe 200 jagah update. Ids rakho, padhte waqt `post:{id}` se hydrate karo (MGET / pipeline).

**4. Media**: object storage (S3 jaisa) + CDN ([hld-06](#/topic/hld-06)). Post mein sirf media key; URL CDN domain se banta hai.

| Data | Store | Partition key | Kyun |
|---|---|---|---|
| Posts | Cassandra / sharded MySQL | post_id | Huge, append-heavy, key lookups |
| User timeline | Cassandra (same cluster) | author_id | Ek author ke posts sorted, range scan |
| Follow graph | Sharded MySQL / graph store | followee_id, follower_id | Dono direction ke paged reads |
| Feed | Redis cluster | userId | Sub-ms reads, sorted, capped |
| Media | Object storage + CDN | media key | Bade blobs, edge pe serve |

## High-level design

```mermaid
flowchart LR
    C["Client (app / web)"] --> G["API gateway + LB"]
    G --> PS[Post service]
    G --> FS[Feed service]
    PS --> PDB[("Posts DB")]
    PS --> K[["Kafka: post-events"]]
    K --> FO[Fan-out workers]
    FO --> SG[Social graph service]
    FO --> FC[("Feed cache: Redis")]
    FS --> FC
    FS --> PC[("Post + user cache")]
    FS --> RK[Ranking service]
    PC --> PDB
    C --> CDN["CDN (media)"]
    CDN --> OS[("Object storage")]
```

**Write path (post create)**:

1. Client media pehle pre-signed URL se object storage mein upload karta hai, phir `POST /v1/posts` bhejta hai.
2. Post service idempotency key check karta hai, Snowflake id banata hai, post `posts` aur `user_timeline` mein likhta hai.
3. Same transaction ke saath ek `PostCreated` event Kafka mein jaata hai (outbox pattern se, taaki DB write aur event dono ho ya dono na ho, [hld-19](#/topic/hld-19)).
4. Post service turant user ko `PUBLISHED` return karta hai, aur author ke apne feed mein post synchronously daal deta hai (read-your-writes).
5. Fan-out workers event uthate hain: author ka follower count dekhte hain. Normal author hai toh followers ki list pages mein laate hain, aur har **active** follower ke `feed:{id}` ZSET mein `ZADD` + cap (Redis pipeline mein batch). Celebrity hai toh fan-out skip (deep dive 1).

**Read path (feed open)**:

1. Feed service `feed:{userId}` se top N ids laata hai (cursor ke baad).
2. User jin celebrities ko follow karta hai, unki list (cached) se unke `user_timeline` ke recent posts laata hai, aur dono lists **merge** karta hai.
3. Candidates ranking service ko jaate hain (ranked feed), ya seedha time order mein (chronological mode).
4. Post ids `post:{id}`, `user:{id}`, `counts:{id}` se hydrate hote hain (cache miss pe DB). Deleted / blocked / privacy-changed posts yahin filter.
5. Response + `nextCursor` client ko. Media URLs CDN ke hote hain, client images seedha CDN se laata hai.

## Deep dives

### 1. Fan-out on write vs fan-out on read vs hybrid

Feed banane ke do extreme tareeke hain.

**Fan-out on write (push)**: post likhte hi har follower ke precomputed feed mein daal do. Read pe bas apna feed list padho.

**Fan-out on read (pull)**: kuch precompute mat karo. Feed khulne pe user jinhe follow karta hai, un sab ke recent posts laao, merge karo, sort karo.

| | Fan-out on write (push) | Fan-out on read (pull) |
|---|---|---|
| Read latency | Bahut fast: ek ZSET read | Slow: 200–5,000 timelines padho aur merge karo |
| Write cost | Post × followers inserts (10 crore wale ka ek post = 10 crore writes) | Ek write, bas |
| Storage | Har user ka feed cache (TBs) | Kam |
| Inactive users | Unke liye bhi kaam hua, waste | Sirf jo padhta hai uska kaam |
| Celebrity post | Minutes tak fan-out, Kafka backlog, hot shards | Koi dikkat nahi |
| Freshness | Fan-out lag jitna delay | Hamesha fresh |
| Kahan achha | Normal users, read-heavy | Celebrities, inactive users |

Read:write ~100:1 hai, isliye default **push** hona chahiye: kaam write pe karo jo kam hota hai. Par push celebrity pe toot jaata hai. Isliye real systems **hybrid** chalate hain:

- **Normal authors** (followers < threshold, jaise 10K–100K; exact number tune hota hai): fan-out on write.
- **Celebrities** (threshold se upar): fan-out nahi. Unke posts sirf `user_timeline` mein. Feed padhte waqt user ki "followed celebrities" list (usually chhoti, 10–50) ke recent posts pull karke merge.
- **Inactive followers** (30 din se login nahi): unke liye bhi push skip. Jab woh wapas aaye, feed **lazily rebuild** karo (pull se ek baar banao, phir push chalu).

```mermaid
flowchart TD
    E["PostCreated event"] --> Q{"Author followers > threshold?"}
    Q -->|"no (normal)"| P["Push: ZADD into each active follower's feed"]
    Q -->|"yes (celebrity)"| S["Skip fan-out: post stays in author timeline"]
    R["Feed read"] --> M["Merge: own feed ZSET + recent posts of followed celebrities"]
```

Ek subtle point: threshold cross hone pe kya? User jaise hi celebrity bana, aage ke posts pull mode mein. Jo pehle push ho chuke, woh feeds mein pade rehte hain; koi migration nahi chahiye. Merge step duplicate ids hata deta hai.

::: interview
"Fan-out on write mein celebrity ka kya?" ye sawaal pakka aayega. Jawab ka structure: (1) push ka cost = followers count, celebrity ke liye 10^8 writes, minutes ka lag, (2) hybrid: threshold ke upar pull, (3) read pe merge ka cost chhota kyunki ek user bahut kam celebrities follow karta hai, (4) celebrity ke recent posts khud hot keys hain, unhe L1 cache mein rakho.
:::

**Fan-out ka mechanics**: worker followers ko 1,000–5,000 ke batches mein padhta hai, har batch ko Redis pipeline mein `ZADD feed:{f} <score> <postId>` + `ZREMRANGEBYRANK feed:{f} 0 -501` bhejta hai. Event ko per-batch tasks mein tod do (follower ranges), taaki ek bada author ek worker ko minutes tak block na kare aur failure pe sirf ek batch retry ho. ZADD idempotent hai (same member dobara add = no-op, score update), toh at-least-once delivery ([hld-18](#/topic/hld-18)) se duplicate nahi banta.

### 2. Feed cache structure aur cold start

Feed cache ke design decisions:

- **ZSET with score**: score = Snowflake post id (time order) ya precomputed light score. ZSET se `ZREVRANGEBYSCORE feed:{u} (cursorScore -inf LIMIT 0 20` cursor pagination ko natural banata hai.
- **Capped length**: ~200–500 entries. Koi 500 posts se neeche scroll kare toh fallback pull path (rare).
- **Sirf ids**: hydration alag cache se (upar data model).
- **TTL / eviction**: inactive users ka feed expire ho jaaye, memory sirf active users pe.
- **Sharding**: Redis cluster key `feed:{userId}` hash slot se distribute; ek user ka feed ek shard pe, ek read = ek round trip.

**Cold start / cache miss**: naya user, wapas aaya inactive user, ya Redis node gir gaya. Tab feed **pull se rebuild** karo: user jinhe follow karta hai, un sab ki `user_timeline` se recent posts lo (har author ki list already newest-first sorted hai), aur **K sorted lists ka merge** karo heap se. Yahi same merge celebrity posts ko push feed ke saath milane mein bhi lagta hai.

K lists, total N posts chahiye: heap mein har list ka top element, `poll` karo, usi list ka agla daalo. Time O(N log K), poori lists sort karne (O(total log total)) se bahut sasta. Neeche demo mein teen authors ki timelines hain, aur cursor `(ts, id)` se page by page feed nikal rahe hain:

```java run
import java.util.*;

record Post(long ts, long id, String author) {}

class FeedMerger {
    // Cursor = (ts, id) of the last post the client has already seen.
    record Cursor(long ts, long id) {}

    // Newest first: higher ts first, tie broken by higher id.
    static final Comparator<Post> NEWEST_FIRST =
            Comparator.comparingLong(Post::ts).thenComparingLong(Post::id).reversed();

    static boolean isOlderThan(Post p, Cursor c) {
        return c == null || p.ts() < c.ts() || (p.ts() == c.ts() && p.id() < c.id());
    }

    // Each timeline is already sorted newest first (as stored per author).
    static List<Post> page(List<List<Post>> timelines, Cursor cursor, int limit) {
        // heap entry = {timelineIndex, positionInTimeline}
        PriorityQueue<int[]> heap = new PriorityQueue<>(
                (a, b) -> NEWEST_FIRST.compare(timelines.get(a[0]).get(a[1]), timelines.get(b[0]).get(b[1])));
        for (int t = 0; t < timelines.size(); t++) {
            List<Post> tl = timelines.get(t);
            int pos = 0;
            while (pos < tl.size() && !isOlderThan(tl.get(pos), cursor)) pos++; // skip already seen
            if (pos < tl.size()) heap.add(new int[]{t, pos});
        }
        List<Post> out = new ArrayList<>();
        while (!heap.isEmpty() && out.size() < limit) {
            int[] top = heap.poll();
            out.add(timelines.get(top[0]).get(top[1]));
            if (top[1] + 1 < timelines.get(top[0]).size()) heap.add(new int[]{top[0], top[1] + 1});
        }
        return out;
    }
}

class Main {
    static List<Post> timeline(String author, long... tsAndIds) {
        List<Post> list = new ArrayList<>();
        for (int i = 0; i < tsAndIds.length; i += 2) list.add(new Post(tsAndIds[i], tsAndIds[i + 1], author));
        return list;
    }

    public static void main(String[] args) {
        List<List<Post>> timelines = List.of(
                timeline("asha", 950, 31, 700, 22, 400, 11),
                timeline("ravi", 900, 30, 700, 25, 300, 9),
                timeline("meera", 980, 33, 650, 20));

        FeedMerger.Cursor cursor = null;
        for (int pageNo = 1; pageNo <= 3; pageNo++) {
            List<Post> page = FeedMerger.page(timelines, cursor, 3);
            StringBuilder sb = new StringBuilder("page " + pageNo + ":");
            for (Post p : page) sb.append(' ').append(p.author()).append('#').append(p.id()).append("@").append(p.ts());
            System.out.println(sb);
            if (page.isEmpty()) break;
            Post last = page.get(page.size() - 1);
            cursor = new FeedMerger.Cursor(last.ts(), last.id());
            System.out.println("  next cursor = " + last.ts() + "_" + last.id());
        }
    }
}
```

```output
page 1: meera#33@980 asha#31@950 ravi#30@900
  next cursor = 900_30
page 2: ravi#25@700 asha#22@700 meera#20@650
  next cursor = 650_20
page 3: asha#11@400 ravi#9@300
  next cursor = 300_9
```

Dhyan do page 2 pe: `ravi#25` aur `asha#22` dono ka ts 700 hai. Tie-break `id` se hua, aur cursor mein `(ts, id)` dono hain. Sirf timestamp cursor hota toh `ts < 700` wale filter mein ek post skip ho jaata ya repeat hota. Isiliye cursor hamesha **unique, totally ordered** key pe banao.

::: warn
Rebuild ke waqt 5,000 following wale user ke liye 5,000 timeline reads bhi mehenge hain. Isliye rebuild mein sirf recent window (jaise last 3–7 din) ke posts lo, har author se top 10–20 hi, aur results feed cache mein likh do taaki agli baar push path chal jaaye.
:::

### 3. Pagination with cursors

Offset pagination (`?page=3&size=20`) feed mein **galat** hai:

- Naye posts upar aate rehte hain. Page 1 padha, beech mein 5 naye posts aaye, page 2 (offset 20) maanga toh 5 posts dobara dikhenge (sab neeche khisak gaye).
- Delete hua toh ek post skip ho jaata hai.
- Database pe `OFFSET 10000` = 10,000 rows padh ke phenko; deep scroll slow.

**Cursor pagination**: client ko last dekhe item ki position milti hai (`{score, postId}` encoded). Agla page = "is position se purane items". Naye posts upar aaye toh farak nahi padta, kyunki hum ek fixed point se neeche jaa rahe hain. Upar ke naye posts "new posts" pill (deep dive 5) se aate hain.

**Ranked feed mein cursor**: ranking score time ke saath badalta hai (likes aate rehte hain), toh score pe cursor unstable hai: page 2 pe wahi post wapas aa sakta hai. Common fix: feed khulte hi ek **ranked session** banao. Ranker top ~200–500 candidates ko rank karta hai, ordered id list Redis mein `feedsession:{sessionId}` (TTL ~30 min) mein save. Cursor = `{sessionId, offset}`. Is fixed snapshot ke andar offset safe hai, kyunki list badalti nahi. Session khatam hui ya list khatam hui, toh naya session (purane dikhaaye ids exclude karke).

| Feed type | Cursor | Kyun |
|---|---|---|
| Chronological | `(postId)` ya `(ts, postId)` | Total order, inserts upar hote hain, stable |
| Ranked | `(sessionId, position)` on a stored snapshot | Score badalte hain, snapshot stable hai |
| Profile timeline | `(postId)` | Same as chronological |

### 4. Ranking pipeline (high level)

Interviewer ML model nahi poochhega, par pipeline ka shape aana chahiye. Typical funnel:

1. **Candidate generation**: user ke feed cache se ~500 ids + followed celebrities ke recent posts + (optional) "suggested" posts. Cheap sources, ~10–20 ms.
2. **Feature fetch**: har candidate ke liye features: author se affinity (kitni baar interact kiya), post age, post ka engagement (likes velocity), media type, user ki preferences. Feature store (Redis / key-value) se batch read.
3. **Light ranker**: simple model (logistic regression / chhota GBDT) 500 → ~100 tak kaatta hai. Fast.
4. **Heavy ranker**: bada model (neural net) top ~100 ko score karta hai: P(like), P(comment), P(hide) jaise predictions ka weighted sum.
5. **Re-ranking / policy**: diversity (ek author ke 5 posts lagatar nahi), already-seen posts hatao, freshness boost, ads blend, integrity filters.

Latency budget: poora pipeline ~100–150 ms. **Fallback zaroori**: ranking service slow ya down ho toh timeout (jaise 150 ms) ke baad chronological feed bhejo. Feed ka khaali hona ranking ke kharab hone se bahut bura hai ([hld-21](#/topic/hld-21) graceful degradation).

::: note
Ranking ke liye events (impressions, likes, dwell time) Kafka se stream hote hain aur features update karte hain. Ye "logging + feature pipeline" interview mein bas ek box hai: "engagement events → Kafka → feature store, offline training".
:::

### 5. Media, edits/deletes aur freshness

**Media**:

- Upload: client → pre-signed URL → object storage (app servers bypass). Upload complete hone pe ek event se **image processing** worker thumbnails/sizes banata hai (320, 640, 1080 px, WebP/AVIF), moderation check chalata hai.
- Post tab tak `PROCESSING` state mein, ya client local preview dikhata hai; processing ke baad `PUBLISHED` aur fan-out. Isse followers ko broken image nahi dikhti.
- Serve: CDN se ([hld-06](#/topic/hld-06)), versioned / content-hash URLs, lambi cache TTL. Feed API sirf URLs deta hai.

**Edits aur deletes**: feed cache mein sirf ids hain, toh edit pe sirf `post:{id}` invalidate karo; agle read pe hydration naya text laayega. Delete pe post row mein tombstone (`deleted = true`) aur cache invalidate; hydration step deleted posts filter kar deta hai. Lakhon feeds mein se id hatane ki zaroorat nahi (lazy cleanup, cap khud purane ids hata dega). Same trick **unfollow / block / privacy change** pe: read time filter.

**Freshness ("new posts" pill)**:

| Option | Kaise | Kab |
|---|---|---|
| Pull on refresh | User swipe-down kare tab naya page | Simple, sab apps mein hota hai |
| Polling | Har 30–60 s `GET /feed/new-count?since=` | Cheap per call, par 50 crore users × poll = bahut load |
| Push (SSE / WebSocket) | Fan-out worker connected users ko "new items" signal bhejta hai | Real-time feel, connection tier chahiye ([hld-03](#/topic/hld-03)) |

Practical: app foreground mein ho tab long interval polling ya existing realtime connection (jo chat/notifications ke liye already khula hai) pe chhota signal. Pill pe tap = top cursor se naya fetch. **Feed ko khud se reorder mat karo** jab user padh raha ho; woh jo padh raha tha gayab ho jaayega.

**Read-your-writes**: user ka apna post fan-out queue ke peeche nahi rukna chahiye. Post service synchronously author ke apne `feed:{authorId}` mein daal deta hai, aur client bhi optimistic UI se turant dikhata hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Feed generation | Fan-out on write | Fan-out on read | **Hybrid**: push for normal authors (fast reads), pull for celebrities and inactive users (bounded write cost) |
| Feed cache content | Full post objects | Post ids only | **Ids**: ~50× less memory, edits/deletes don't touch millions of feeds |
| Pagination | Offset | Cursor | **Cursor** (`ts+id` for chrono, session snapshot for ranked): no duplicates or skips |
| Posts store | Sharded MySQL | Cassandra / ScyllaDB | Either works; **Cassandra** for timeline range scans by author and easy horizontal writes; MySQL if team knows it better |
| Fan-out transport | Direct calls from post service | Kafka + worker pool | **Kafka**: absorbs spikes, retries, replay after bugs, decouples post latency |
| Ranking failure | Fail the request | Fall back to chronological | **Fallback**: empty feed is worse than unranked feed |
| Freshness | Polling | Push signal | **Push signal on the existing realtime connection**, polling as fallback |

## Failures, bottlenecks and scaling

**What breaks at 10× load**:

- **Fan-out throughput**: 100K → 1M+ inserts/s. Fix: zyada Kafka partitions + workers, threshold neeche (zyada authors pull mode mein), inactive followers skip karna aggressive.
- **Feed cache memory**: cap chhota karo, ya feed cache mein sirf "recent active" users; baaki ko rebuild on demand.
- **Post cache hot keys**: viral post ka `post:{id}` ek Redis shard pe lakhon reads/s. Fix: in-process L1 cache (Caffeine, 5–10 s TTL), hot key replication (`post:{id}:r{1..8}`) ([hld-13](#/topic/hld-13)).

**Failure scenarios**:

| Failure | Impact | Recovery |
|---|---|---|
| Redis feed shard down | Us shard ke users ka feed khaali | Replica promote; meanwhile feed service pull path se rebuild (slower but works) |
| Fan-out workers lagging | Followers ko posts der se dikhte hain | Kafka buffer karta hai, kuch lose nahi; autoscale workers; active users ko priority queue |
| Kafka down | Naye posts fan-out nahi | Outbox table mein events pending rehte hain, Kafka wapas aane pe relay; posts DB mein safe |
| Ranking service down | Ranked feed nahi | Timeout + chronological fallback |
| Celebrity post (viral) | Post cache aur counters pe hot key | L1 cache, request coalescing, counter sharding |
| Graph DB slow | Fan-out slow | Workers backpressure; follower lists cache for big authors |

**Monitoring jo matter karta hai**:

- Feed API p50/p99 latency aur error rate; **empty feed rate** (silent failure ka signal).
- **Post-to-feed delay** (publish time vs follower ke feed mein aane ka time), p99.
- Kafka consumer lag on `post-events`.
- Feed cache hit ratio, rebuild rate (zyada rebuilds = cache problem).
- Ranking timeout / fallback rate.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: follow model, ranked vs chrono, scale, follower distribution (celebrities), freshness |
| 5–9 | Estimates: feed QPS ~50K/150K peak, posts ~500/s, fan-out ~100K/s, cache size; "read-heavy, precompute" conclusion |
| 9–13 | APIs: post create (idempotency key), feed with cursor, follow |
| 13–18 | Data model: posts, user_timeline, follow tables both directions, feed ZSET of ids |
| 18–25 | High-level diagram + write path + read path |
| 25–38 | Deep dives: push vs pull vs hybrid (must), cursor pagination, ranking pipeline + fallback |
| 38–43 | Failures, hot keys, monitoring |
| 43–45 | Recap trade-offs, what you would build next |

**L4 (SDE-2) answer must cover**: precomputed feed in cache, async fan-out via queue, push vs pull trade-off with the celebrity problem and a hybrid answer, ids-only cache + hydration, cursor pagination, media via CDN.

**L5 signals**: inactive-user optimization and lazy rebuild, ranked-feed pagination via session snapshot, ranking funnel with latency budget and fallback, outbox for post events, hot-key handling for viral posts, read-time filtering for deletes/blocks, concrete metrics (post-to-feed delay).

**Common follow-ups**:

- *"User ne kisi ko unfollow kiya, uske posts feed mein abhi bhi hain?"* Read time pe filter (following set check), aur background mein us author ke ids feed se hata do. Turant consistency ki zaroorat nahi.
- *"Ek user 5,000 log follow karta hai aur unme 300 celebrities hain?"* Pull merge mehenga hoga; celebrity timelines ka recent part aggressively cache karo, sirf last 24–48 hours ke posts lo, ya us user ke liye periodic precompute.
- *"Post delete hua, 10 lakh feeds mein id pada hai?"* Tombstone + hydration filter; cap ki wajah se ids khud nikal jaayenge.
- *"Feed ka first page aur fast kaise?"* Feed open hone se pehle (app launch pe) prefetch, first page ko pre-ranked cache mein rakhna, CDN pe avatars/thumbnails.
- *"Fan-out duplicate kar de toh?"* ZADD idempotent hai, same member dobara = no-op.

## Quick recap

- Feed = read-heavy (~100:1). Isliye **precompute** (fan-out on write) default, par celebrity ka ek post = crores writes.
- **Hybrid**: normal authors push, celebrities aur inactive users pull; read pe heap se merge (O(N log K)).
- Feed cache = Redis ZSET of **post ids**, capped ~500, TTL for inactive users; hydration post/user/count caches se.
- Posts DB source of truth (Snowflake ids, `user_timeline` by author); follow graph dono directions mein sharded.
- Fan-out async via Kafka, outbox se event, batch + pipeline writes, ZADD idempotent.
- **Cursor pagination**: `(ts, id)` chrono ke liye, ranked ke liye session snapshot. Offset se duplicates/skips.
- Ranking funnel: candidates → features → light ranker → heavy ranker → policy; timeout pe chronological fallback.
- Media: pre-signed upload, async processing, CDN. Edits/deletes/blocks read time pe filter.
- Freshness: "new posts" pill via push signal ya polling; apna post turant (read-your-writes).

::: card
@q News feed mein fan-out on write aur fan-out on read mein kya fark hai?
@a Fan-out on write (push): post likhte hi har follower ke precomputed feed mein id daal do; read fast (ek cache read), write cost = followers count. Fan-out on read (pull): kuch precompute nahi, feed khulne pe followed authors ke recent posts laake merge karo; write sasta, read mehenga aur slow. Feed read-heavy hai, isliye default push, par celebrity ke liye pull.
:::

::: card
@q Celebrity problem kya hai aur hybrid fan-out use kaise solve karta hai?
@a Jis author ke 10 crore followers hain uska ek post push karne mein 10 crore cache writes, minutes ka lag aur hot shards. Hybrid: followers threshold (jaise 10K–100K) se upar wale authors ke posts push nahi hote, sirf unki timeline mein rehte hain. Feed read pe user ke feed cache + followed celebrities ke recent posts merge hote hain. Ek user kam celebrities follow karta hai, toh merge sasta.
:::

::: card
@q Feed cache mein poore posts kyun nahi, sirf ids kyun?
@a Ek post sainkdon-lakhon feeds mein hota hai; poora object har feed mein copy = memory kai guna, aur edit/delete pe lakhon jagah update. Ids (8–16 bytes) rakho, padhte waqt post cache se MGET karke hydrate karo. Edit = ek key invalidate, delete = tombstone + read-time filter.
:::

::: card
@q Feed pagination mein offset kyun nahi chalta?
@a Feed ke upar naye posts aate rehte hain; offset 20 maanga toh sab items khisak gaye, duplicates dikhenge, delete pe skip. Deep offset DB pe slow bhi hai. Cursor = last dekha item ki unique position (ts + postId), agla page "isse purane". Ranked feed ke liye session snapshot (ranked ids ki list TTL ke saath) aur us snapshot mein position.
:::

::: card
@q Inactive users ke feed ka kya karte ho?
@a Unke liye fan-out skip karo aur unka feed cache TTL se expire hone do, warna jo kabhi nahi padhega uske liye writes aur memory waste. Jab woh wapas login kare, feed pull se lazily rebuild karo (followed authors ki recent timelines ka heap merge), cache mein likho, phir normal push chalu.
:::

::: card
@q User ka apna post turant uske feed mein kaise dikhe agar fan-out async hai?
@a Read-your-writes: post service publish ke waqt synchronously author ke apne feed mein id daal deta hai (fan-out queue ka wait nahi), aur client optimistic UI se turant dikhata hai. Followers ke liye eventual consistency (5–10 s) chalti hai.
:::

::: card
@q Ranking pipeline ka high-level shape kya hai?
@a Candidate generation (feed cache + celebrity posts, ~500) → feature fetch (affinity, age, engagement) → light ranker (500 se ~100) → heavy ML ranker (P(like), P(comment) ka weighted score) → re-ranking (diversity, seen filter, ads, integrity). Budget ~100–150 ms, timeout pe chronological fallback.
:::

::: card
@q Fan-out worker crash ho ke event dobara process kare toh duplicate posts aayenge?
@a Nahi, agar feed Redis ZSET hai: ZADD same member ko dobara add karna no-op (bas score update) hai, toh operation idempotent hai. Kafka at-least-once delivery ke saath yahi chahiye. Event ko follower batches mein tod do taaki retry sirf failed batch ka ho.
:::

::: card
@q Post delete ya unfollow hone pe lakhon feeds se id kaise hataoge?
@a Hatate hi nahi turant. Post pe tombstone (deleted = true) + cache invalidate; hydration step deleted posts, blocked authors aur unfollowed authors ko read time pe filter kar deta hai. Feed ka cap purane ids khud nikal deta hai. Optionally background cleanup.
:::

::: card
@q Post create aur Kafka event dono reliably kaise hon?
@a Outbox pattern: post row aur ek outbox row same DB transaction mein likho, phir relay (ya CDC) outbox se Kafka mein publish kare. Isse "post saved par event lost" ya "event gaya par post nahi" nahi hota. Consumers idempotent rakho kyunki delivery at-least-once hai.
:::

::: card
@q Viral post ka hot key problem kaise handle karte ho?
@a Viral post ka post:{id} aur counts ek Redis shard pe lakhon reads/s maarte hain. Fix: app servers mein L1 in-process cache (5–10 s TTL), key ko kai copies mein replicate (suffix lagake random replica se padho), request coalescing, aur counters ke liye sharded counters with periodic aggregation.
:::

::: quiz
@q Ek author ke 8 crore followers hain. Pure fan-out on write ke saath uska ek post publish karne pe sabse badi dikkat kya hogi?
@options
- Post DB mein save nahi hoga
- Crores feed-cache writes, fan-out lag aur hot shards
- Followers ko post turant dikh jaayega, jo galat hai
- Feed read slow ho jaayega
@answer 2
@explain Push ka write cost followers count ke barabar hai: 8 crore inserts. Isse queue mein backlog, minutes ka delay aur cache shards pe load aata hai. Isiliye celebrities ke liye pull (hybrid).
:::

::: quiz
@q Hybrid feed mein read time pe kya hota hai?
@options
- Saare followed users ki timelines DB se padhi jaati hain
- Sirf feed cache padha jaata hai, celebrities ke posts nahi dikhte
- User ka precomputed feed + followed celebrities ke recent posts merge hote hain
- Celebrity ke posts har read pe sab followers ke feed mein push hote hain
@answer 3
@explain Normal authors ke posts push se feed cache mein already hain; celebrities ke posts unki timeline se pull karke merge hote hain (heap se, O(N log K)).
:::

::: quiz
@q Feed cache (Redis ZSET) mein kya store karna best hai?
@options
- Poora post JSON with author details
- Sirf post ids (aur score), hydration alag cache se
- Sirf author ids
- Rendered HTML
@answer 2
@explain Ids chhote hain aur edits/deletes ek jagah (post cache) handle hote hain. Poora post lakhon feeds mein copy karna memory aur update dono mein mehenga hai.
:::

::: quiz
@q Chronological feed mein cursor sirf `createdAt` timestamp pe banaya. Kya bug aa sakta hai?
@options
- Koi bug nahi
- Same timestamp wale posts page boundary pe skip ya repeat ho sakte hain
- Naye posts kabhi nahi dikhenge
- Cursor bahut bada ho jaayega
@answer 2
@explain Timestamp unique nahi hai. Cursor `(ts, postId)` jaisi unique, totally ordered key pe hona chahiye, tie-break id se.
:::

::: quiz
@q Ranking service timeout ho gayi. Best behaviour kya hai?
@options
- 500 error return karo
- User ko khaali feed dikhao
- Chronological feed fallback ke roop mein bhejo
- Ranking complete hone tak request hold karo
@answer 3
@explain Graceful degradation: unranked feed khaali feed ya error se bahut behtar hai. Ranking ke liye ek strict latency budget aur fallback hona chahiye.
:::

::: quiz
@q Fan-out ke liye ZADD use karne ka ek bada fayda kya hai jab Kafka at-least-once deliver karta hai?
@options
- ZADD transactions support karta hai
- ZADD idempotent hai: same post id dobara add karne se duplicate nahi banta
- ZADD automatically followers dhoondh leta hai
- ZADD data ko disk pe likhta hai
@answer 2
@explain Sorted set mein member unique hota hai; retry pe same member dobara aaya toh sirf score set hota hai. Duplicate-safe consumers at-least-once ke saath zaroori hain.
:::

::: quiz
@q 30 din se inactive user ke liye best strategy kya hai?
@options
- Har post uske feed mein push karte raho
- Uske liye fan-out skip karo, feed expire hone do, login pe pull se rebuild karo
- Uska account delete kar do
- Uska feed DB mein permanently store karo
@answer 2
@explain Inactive users pe push = waste writes aur memory. Lazy rebuild on login unka cost sirf tab deta hai jab woh actually padhein.
:::
