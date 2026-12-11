# Design: Photo Sharing (Instagram)

"Design Instagram" interview ka sabse famous "bada" sawaal hai, aur isi wajah se khatarnaak bhi: isme itni features hain (photos, feed, stories, reels, DMs, explore, search, ads) ki 45 minute mein sab cover karne ki koshish karoge toh kuch bhi deep nahi hoga. Trick hai **scope ko kaatna** aur un 4–5 cheezon pe gehraai dikhana jo is problem ko alag banaati hain: bade media files ka upload aur processing, unhe duniya bhar mein tez serve karna (object storage + CDN), follow graph, feed, aur viral posts ke likes/comments counters.

News feed ka poora design (fan-out on write vs read, celebrity problem, ranking) [hld-d06](#/topic/hld-d06) mein ho chuka hai; yahan sirf short mein link karenge. CDN [hld-06](#/topic/hld-06), sharding [hld-11](#/topic/hld-11), caching [hld-13](#/topic/hld-13), Kafka [hld-18](#/topic/hld-18) aur IDs [hld-17](#/topic/hld-17) ke concepts use honge.

## Problem and scope

Ek photo-sharing app: users photos (aur short videos) post karte hain caption ke saath, doosre users ko follow karte hain, home feed mein followed accounts ki posts dekhte hain, like aur comment karte hain, aur 24 ghante wali **stories** daalte hain. Explore tab naye content dikhata hai.

Clarifying sawaal aur hamare assumptions:

- **Scale?** ~50 crore (500M) DAU, 2 arab (2B) total users.
- **Content?** Mostly photos (avg original ~2 MB), carousel mein 10 tak. Video/reels ka transcoding [hld-d08](#/topic/hld-d08) wala problem hai, yahan sirf mention.
- **Feed?** Followed accounts ki posts, ranked. Detail hld-d06 se.
- **Consistency?** Apni post turant apne profile pe dikhe (read-your-writes). Doosron ke feed mein kuch seconds delay chalega. Like count approximate chalega.
- **Private accounts?** Haan: sirf approved followers dekh sakein (media URLs bhi protected).
- **Out of scope?** DMs ([hld-d05](#/topic/hld-d05)), reels recommendations ki ML detail, ads, search ([hld-d20](#/topic/hld-d20) jaisa).

## Requirements

### Functional

1. Photo upload (single ya carousel) with caption, location, tags; post publish.
2. Follow / unfollow; followers aur following lists; private accounts with follow requests.
3. Home feed: followed accounts ki posts, ranked, paginated.
4. Like / unlike, comment, counts dikhana; "kya maine like kiya hai" state.
5. Stories: 24 ghante ke liye visible, phir gayab; viewers list author ke liye.
6. Profile grid (user ki posts) aur Explore (high level).

### Non-functional

| Property | Target |
|---|---|
| Feed load | p99 < 300 ms (metadata); images CDN se progressive load |
| Image load | p99 < 200 ms first byte from CDN edge |
| Upload | Reliable on flaky mobile networks (resumable/retry), post visible within ~5–10 s |
| Availability | 99.99% for reads (feed, images); writes thode degraded chal sakte hain |
| Consistency | Eventual for feeds and counts; strong for "my own post", follow state, privacy |
| Durability | Uploaded photo kabhi na khoye (11 nines class object storage) |
| Scale | Read-heavy: feed reads ~100× post writes; images ~1000× |

### Out of scope

- DMs, live video, reels ranking ML, ads, shopping.
- Search ka inverted index (hld-25 / hld-d20).
- Content moderation models (sirf pipeline mein ek step bolenge).

## Back-of-the-envelope estimates

| Quantity | Calculation | Result (approx) |
|---|---|---|
| DAU | given | 500M |
| New posts/day | ~20% DAU post 1 photo | **100M/day** |
| Upload QPS | 10^8 / 10^5 | ~1K/s avg, **~5K/s peak** |
| Storage per post | 2 MB original + ~1 MB variants (thumbnails, 320/640/1080 px, WebP/AVIF) | ~3 MB |
| New media/day | 100M × 3 MB | **~300 TB/day** |
| Media/year | 300 TB × 365 | **~100 PB/year** (object storage, erasure coded, older data to cheaper tiers) |
| Feed opens/day | 500M × 10 | 5B/day → **~50K/s avg, ~150K/s peak** |
| Image fetches | ~10 images per feed load + profiles, stories | ~50–100B/day → **~1M/s** |
| Image egress | 1M/s × ~150 KB (mobile-size variant) | **~150 GB/s ≈ 1.2 Tbps** → only a CDN can do this |
| Likes | 500M × 20/day | 10B/day → **~100K/s avg** |
| Comments | | ~1B/day → ~10K/s |
| Post metadata | 100M × ~1 KB | ~100 GB/day, ~35 TB/year |
| Follow edges | 2B users × ~200 avg | ~400B edges × ~30 B ≈ **~12 TB** (×2 for both directions) |

Is table ke decisions:

- **1+ Tbps egress** → images seedha app servers se kabhi nahi; **object storage + CDN** with aggressive caching, aur client ke size ke hisaab se variants.
- **300 TB/day** → media DB mein nahi, object storage mein; DB mein sirf metadata aur keys.
- **100K likes/s**, viral posts pe ek row pe lakhon/minute → counter design alag se chahiye.
- Follow graph ~25 TB → sharded store, 2 directions.

## API design

Auth: OAuth2 bearer token; mutation APIs pe `Idempotency-Key` (mobile retries common hain).

**1. Upload URL lo** (media seedha object storage mein jaata hai, app server se nahi):

```http
POST /v1/media/uploads
Idempotency-Key: 7c1e...-photo-1
{ "contentType": "image/jpeg", "sizeBytes": 2483011, "sha256": "9f2c..." }
```

```json
{
  "mediaId": "med_01JF4Q7Z",
  "uploadUrl": "https://media-upload.s3.amazonaws.com/raw/med_01JF4Q7Z?X-Amz-Signature=...&X-Amz-Expires=900",
  "method": "PUT",
  "expiresInSec": 900
}
```

**2. Client seedha `PUT uploadUrl`** (bytes object storage pe). Bade files ke liye multipart / resumable upload.

**3. Post banao:**

```http
POST /v1/posts
Idempotency-Key: 7c1e...-post
{ "mediaIds": ["med_01JF4Q7Z"], "caption": "Chai aur baarish", "location": "Pune" }
```

```json
{ "postId": "1869041175338450944", "status": "PROCESSING" }
```

Media ready hote hi status `PUBLISHED`; client poll kare ya push notification/WebSocket se pata chale.

**4. Feed aur interactions:**

```http
GET  /v1/feed?cursor=<opaque>&limit=20
GET  /v1/users/{userId}/posts?cursor=<opaque>&limit=24
POST /v1/posts/{postId}/likes            (idempotent: like twice = one like)
DELETE /v1/posts/{postId}/likes
GET  /v1/posts/{postId}/comments?cursor=<opaque>&limit=20
POST /v1/posts/{postId}/comments  { "text": "..." }
POST /v1/users/{userId}/follow
GET  /v1/stories/tray
```

Feed response mein har post ke saath **image variant URLs** (CDN), counts, aur `likedByMe`:

```json
{
  "items": [
    { "postId": "1869041175338450944", "author": { "id": "u_51", "name": "rohan" },
      "media": [{ "w320": "https://cdn.example.com/m/med_01JF4Q7Z/320.avif",
                  "w1080": "https://cdn.example.com/m/med_01JF4Q7Z/1080.avif",
                  "blurhash": "LEHV6nWB2yk8pyo0adR*.7kCMdnj" }],
      "caption": "Chai aur baarish", "likeCount": 1284, "commentCount": 37, "likedByMe": false }
  ],
  "nextCursor": "eyJ0cyI6..."
}
```

Cursor-based pagination har jagah (offset feed jaise badalte data pe duplicates/skips deta hai).

## Data model

| Entity | Store | Key / partitioning | Main fields |
|---|---|---|---|
| users | Sharded SQL (MySQL/Postgres) | user_id | username (unique), name, bio, is_private, avatar_media_id |
| posts | Cassandra-style wide column ya sharded SQL | partition by author user_id, cluster by post_id DESC | caption, media_ids, location, created_at, status |
| media | Same as posts / KV | media_id | owner, status (PENDING, PROCESSING, READY, FAILED), variant keys, width/height, blurhash |
| follows_out | Wide column / sharded SQL | partition by follower_id | followee_id, created_at |
| follows_in | Wide column / sharded SQL | partition by followee_id | follower_id, created_at |
| likes | Wide column | partition by post_id, cluster by user_id | created_at |
| comments | Wide column | partition by post_id, cluster by comment_id DESC | user_id, text, created_at |
| counters | Redis + durable KV | post_id / user_id | like_count, comment_count, follower_count, following_count |
| feed cache | Redis | user_id | list of recent post IDs (hld-d06) |
| stories | Wide column with TTL | partition by user_id | story_id, media_id, created_at, expires_at |
| Media bytes | Object storage (S3/GCS) | key = `m/{mediaId}/{variant}` | immutable |

Kuch reasons:

- **Post IDs** Snowflake-style (time-ordered, 64-bit) ([hld-17](#/topic/hld-17)): `post_id DESC` sort = time order, aur feed merge easy.
- **posts by author**: profile grid = ek partition ka range scan, newest first.
- **Follow edges do baar** (out aur in): "main kise follow karta hoon" (feed build) aur "mujhe kaun follow karta hai" (fan-out, followers list) dono ek partition read ban jaate hain. Write pe dono likhne padte hain (async, idempotent).
- **Likes by post_id**: "kya user X ne like kiya" = point lookup `(post_id, user_id)`; like/unlike idempotent kyunki primary key same.
- Wide-column (Cassandra/ScyllaDB) kyunki write-heavy, simple access patterns, aur linear scale ([hld-08](#/topic/hld-08)). Users table SQL kyunki username uniqueness aur account transactions.

## High-level design

```mermaid
flowchart LR
    C["Mobile app"] --> CDN["CDN"]
    CDN --> OS[("Object storage")]
    C --> GW["API gateway"]
    GW --> PS["Post service"]
    GW --> FS["Feed service"]
    GW --> SS["Social service: follow, like, comment"]
    C -->|"PUT via pre-signed URL"| OS
    OS -->|"upload event"| MQ[["Kafka"]]
    MQ --> MP["Media processor"]
    MP --> OS
    PS --> PDB[("Posts and media DB")]
    PS --> MQ
    MQ --> FO["Feed fan-out workers"]
    FO --> FC[("Feed cache, Redis")]
    FS --> FC
    SS --> GDB[("Graph, likes, comments")]
```

**Write path (post a photo):**

1. App `POST /v1/media/uploads` → media row `PENDING`, pre-signed PUT URL (15 min).
2. App bytes seedha object storage pe upload karta hai (`raw/` bucket). App servers pe zero bandwidth.
3. Object storage ka "object created" event → Kafka → **media processor**: validate, EXIF strip, resize variants, encode WebP/AVIF, blurhash, moderation scan → variants `m/{mediaId}/...` mein → media `READY`.
4. App `POST /v1/posts` (step 2 ke turant baad bhi bhej sakta hai). Post service post row `PROCESSING` banata hai; saari media READY hote hi `PUBLISHED` aur `post-published` event Kafka pe.
5. Feed fan-out workers followers ki feed caches mein post ID push karte hain (celebrity ho toh nahi; hld-d06 hybrid).

**Read path (open the app):**

1. `GET /v1/feed`: Feed service user ka feed cache (post IDs) padhta hai, celebrities ki recent posts pull karke merge, rank karta hai.
2. Post IDs ko hydrate: post metadata (cache → DB), counts (Redis), `likedByMe` (batch point lookups), author profile (cache).
3. Response mein CDN URLs. App images CDN se laata hai; edge pe cache hit ~95%+; miss pe CDN origin shield → object storage.

## Deep dives

### 1. Upload: pre-signed URL aur async processing

Naive design: app photo ko `POST /v1/posts` ke body mein bhejta hai, app server use S3 mein daalta hai. Problems: har 2 MB upload app server ki thread/bandwidth pakad ke rakhta hai (slow mobile networks pe 10–30 s), app tier ko bandwidth ke liye scale karna padta hai, aur retry pe poora file dobara.

**Pre-signed URL**: server ek short-lived, signed URL deta hai jo sirf **ek specific key pe, ek method (PUT), ek content type aur size limit** ke saath, 15 minute ke liye valid hai. App seedha object storage pe upload karta hai. Server sirf metadata dekhta hai.

- Security: signature server ke secret se bani hai; URL leak bhi ho toh sirf woh ek key, kuch minute ke liye. Size/content-type conditions (S3 ki POST policy ya signed headers) se 5 GB ka junk upload nahi ho sakta.
- Bade files / flaky network: **multipart upload** (parts parallel aur retryable) ya resumable upload protocol. Fail hua toh sirf missing part dobara.
- Dedup: client `sha256` bhejta hai; same user ka same photo retry ho toh existing media reuse.

**Async processing pipeline** (media processor workers, Kafka se):

1. Validate: sach mein image hai? (magic bytes, decode), dimension aur size limits.
2. **EXIF strip** (GPS location privacy leak hai), orientation fix.
3. Variants: thumbnails (150 px grid), 320/640/1080 px widths, modern formats (AVIF/WebP) + JPEG fallback. Client screen ke hisaab se sahi size maangta hai, toh mobile pe 1080 px ki jagah 640 px = ~60% kam bytes.
4. **Blurhash / tiny placeholder**: ~30 byte string jo feed mein image load hone se pehle blurry preview dikhati hai.
5. Moderation scan (nudity/violence classifiers) → flagged toh `HELD` status.
6. Variants likho, media `READY`, `media-ready` event.

Processing idempotent rakho (same mediaId dobara process = same output keys overwrite), kyunki Kafka at-least-once hai. Fail ho toh retry with backoff, phir DLQ; post `FAILED` aur user ko "upload failed, retry" dikhao.

```mermaid
sequenceDiagram
    participant A as App
    participant P as Post service
    participant S as Object storage
    participant K as Kafka
    participant M as Media processor
    A->>P: POST /media/uploads
    P-->>A: mediaId + pre-signed PUT URL
    A->>S: PUT bytes (direct, multipart)
    S->>K: object-created event
    K->>M: process mediaId
    M->>S: write variants (320, 640, 1080, thumb)
    M->>P: media READY
    A->>P: POST /posts (mediaIds, caption)
    P->>K: post-published (after media READY)
```

::: tip
User ko "post ho gaya" feel turant do: app local image se optimistic UI dikhaye (apne profile pe), aur background mein processing. Read-your-writes: author ke liye post service `PROCESSING` post bhi dikhaye, baaki duniya ko sirf `PUBLISHED`.
:::

### 2. Object storage aur CDN

**Object storage** (S3, GCS, ya in-house blob store jaise Meta ka Haystack/f4 lineage): flat key → bytes, practically unlimited, high durability (multi-AZ replication / erasure coding), sasta per GB. Photos **immutable** hain: edit = naya media ID. Isse caching bahut simple ho jaati hai.

**Key design**: `m/{mediaId}/{variant}.{ext}`. Media ID random-ish/time-based hai, toh keys spread hain (koi hot prefix nahi).

**CDN** ([hld-06](#/topic/hld-06)):

- URL immutable → `Cache-Control: public, max-age=31536000, immutable`. Kabhi invalidate nahi karna; naya content = naya URL.
- **Origin shield**: CDN edges aur origin ke beech ek regional cache layer, taaki 300 edges ka miss origin pe 300 requests na bane.
- Hit ratio: naye viral posts edge pe jaldi cache ho jaate hain; purane long-tail photos (5 saal purane) kam hit hote hain aur origin tak jaate hain. Isliye storage tiers: recent media hot tier, purana media infrequent-access tier (sasta storage, thoda mehenga read).
- **On-the-fly resizing** (alternative): sirf original store karo, CDN/edge function request pe resize kare aur cache kare. Storage kam, par first request slow aur compute cost. Popular sizes precompute karna common.

**Private accounts**: CDN URL guess karna mushkil (random media ID) hai, par "security by obscurity" kaafi nahi. **Signed CDN URLs / cookies** with short expiry (e.g. kuch ghante): feed service sirf authorized viewers ko signed URLs deta hai. Account private hone ke baad purane signed URLs expiry tak chalenge; ye accepted trade-off hai (bolna zaroor).

### 3. Follow graph aur feed (short)

**Follow graph storage**: do tables (`follows_out` by follower, `follows_in` by followee), wide-column ya sharded SQL. Graph DB (Neo4j) ki zaroorat nahi, kyunki humein multi-hop traversals nahi chahiye, sirf "ek user ke edges". Social graph specialised stores bhi isi tarah "edge lists by node" hi hain (Meta ka TAO, Twitter ka FlockDB isi model ke examples hain).

- Follow: `follows_out(A, B)` + `follows_in(B, A)` + counters, async via event, idempotent (same edge dobara = no-op).
- Celebrity ke 50 crore followers: `follows_in` ki ek partition bahut badi. Wide-column mein partition ko bucket karo: `(followee_id, bucket)` jahan bucket = `hash(follower_id) % 64`, toh partition size limited.
- Private account: follow request → `pending_follows` table → approve pe edges.
- Counts (`follower_count`) alag counter, list pe `COUNT(*)` kabhi nahi.

**Feed generation** ka poora design [hld-d06](#/topic/hld-d06) mein hai. Short version:

- **Hybrid fan-out**: normal user post kare → fan-out on write: har follower ki Redis feed list mein post ID push (followers few hundred). **Celebrity** (lakhon followers) → fan-out nahi; follower ke feed read pe celebrities ki recent posts pull karke merge.
- Feed cache mein sirf **IDs** (8 bytes each), objects nahi; hydration alag (post cache, counts, author).
- Ranking: candidate posts (~500) pe ML model (engagement prediction, recency, relationship), top 20 return.
- Inactive users ka feed precompute mat karo (unke liye fan-out skip; login pe pull se build).

### 4. Likes aur comments counters at scale

100K likes/s average, aur ek viral post pe ek minute mein lakhon. Agar har like `UPDATE posts SET like_count = like_count + 1 WHERE id = ?` ho, toh woh ek row **hot row** ban jaati hai: lock contention, replication lag, poora shard slow.

Design ke teen hisse:

1. **Source of truth = like edges** (`likes(post_id, user_id)`). Primary key ki wajah se like **idempotent** (double tap = ek like), unlike = delete. "likedByMe" = point lookup.
2. **Count = derived, async**: like service edge likh ke `like-events` Kafka pe daalta hai. Counter workers per post **aggregate** karte hain (e.g. har 1–5 s): 3,000 likes ek increment `+3000` ban jaate hain. Display counter Redis mein (`HINCRBY post:42 likes 3000`), durable copy KV/DB mein periodically.
3. **Sharded counters for hot posts**: ek key pe bhi zyada writes ho toh N sub-counters (`likes:42:0 ... likes:42:15`), write random/user-hash sub-counter pe, read = sum (cache 1–2 s). Neeche ka demo yahi dikhata hai: idempotent edge set + striped counter, 8 threads, har user do baar tap karta hai.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// Likes: the (postId, userId) edge set is the source of truth and makes "like" idempotent.
// The count is a striped (sharded) counter, so a viral post does not funnel every write into one cell.
class LikeService {
    private static final int STRIPES = 8;
    private final Set<String> likeEdges = ConcurrentHashMap.newKeySet();
    private final Map<Long, AtomicLongArray> counters = new ConcurrentHashMap<>();

    private AtomicLongArray counterOf(long postId) {
        return counters.computeIfAbsent(postId, id -> new AtomicLongArray(STRIPES));
    }

    // Returns true only for the first like by this user on this post.
    boolean like(long postId, long userId) {
        if (!likeEdges.add(postId + ":" + userId)) return false;  // duplicate tap or retry
        int stripe = (int) Math.floorMod(userId, (long) STRIPES); // spread writes across sub-counters
        counterOf(postId).incrementAndGet(stripe);
        return true;
    }

    boolean unlike(long postId, long userId) {
        if (!likeEdges.remove(postId + ":" + userId)) return false;
        counterOf(postId).decrementAndGet((int) Math.floorMod(userId, (long) STRIPES));
        return true;
    }

    // Read = sum of the sub-counters.
    long likeCount(long postId) {
        AtomicLongArray c = counterOf(postId);
        long sum = 0;
        for (int i = 0; i < STRIPES; i++) sum += c.get(i);
        return sum;
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        LikeService likes = new LikeService();
        long viralPost = 42L;
        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<?>> tasks = new ArrayList<>();
        // 10,000 users like the post; every user taps twice (double tap + client retry).
        for (int t = 0; t < 8; t++) {
            final int offset = t;
            tasks.add(pool.submit(() -> {
                for (long user = offset; user < 10_000; user += 8) {
                    likes.like(viralPost, user);
                    likes.like(viralPost, user);
                }
            }));
        }
        for (Future<?> f : tasks) f.get();
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);

        System.out.println("likes after 20000 taps: " + likes.likeCount(viralPost));
        System.out.println("unlike by user 7: " + likes.unlike(viralPost, 7));
        System.out.println("unlike again by user 7: " + likes.unlike(viralPost, 7));
        System.out.println("likes now: " + likes.likeCount(viralPost));
    }
}
```

```output
likes after 20000 taps: 10000
unlike by user 7: true
unlike again by user 7: false
likes now: 9999
```

20,000 taps, par count exactly 10,000: edge set ne duplicates roke, aur 8 stripes ne writes baante. Real system mein edges Cassandra mein, stripes Redis keys, aur aggregation Kafka consumers mein, par idea same.

**Display**: "1.2M likes" ke liye exact count zaroori nahi; 1–5 s purana count theek hai. Reconciliation job kabhi kabhi edge table se exact count nikaal ke counter fix karta hai (drift).

**Comments**: `comments(post_id, comment_id DESC)` partition; pagination cursor = last comment_id. Viral post pe lakhs comments: partition ko time bucket karo `(post_id, day)`. "Top comments" ek alag ranked list (likes on comment, author reply, friend ka comment). Comment count bhi likes jaisa async counter. Spam/abuse filter write path pe (async hide).

### 5. Stories (24 ghante expiry) aur Explore

**Stories** feed se alag behave karti hain: 24 ghante ki life, "tray" (upar ki circles) mein dikhna, aur author ko viewers list.

- **Storage with TTL**: `stories(user_id, story_id)` wide-column table with **TTL 24h** (Cassandra row TTL) ya `expires_at` column + query filter + cleanup job. Media bhi alag prefix pe (`s/{storyId}/...`) jiske upar lifecycle rule; agar "archive" feature on hai toh media archive mein move, warna delete.
- **Tray build**: fan-out on read zyada fit hai: user ke followees (ya "close" followees jinse interact karta hai) mein se jinki active story hai unhe nikaalo. Optimisation: Redis mein `active_stories` set of user IDs (TTL ke saath) aur per user latest story time; tray = following ∩ active set, rank by unseen + closeness. Bahut follow karne wale users ke liye top ~100 close accounts tak limit.
- **Seen state**: `story_views(story_id, viewer_id)` (author ke viewers list ke liye) aur viewer side pe "kaunsi stories dekh li" (tray ko "seen" grey dikhane ke liye) per-user small set in cache with 24h TTL.
- Expiry exact second pe zaroori nahi: read pe `expires_at > now` filter karo, cleanup lazy.

**Explore** (high level): ye recommendation problem hai, design interview mein box level pe:

1. **Candidate generation**: user jinke content se interact karta hai unke jaise accounts (embeddings / collaborative filtering), trending posts in region, topic clusters. Hazaron candidates.
2. **Filtering**: already seen, private/blocked, policy violations, low quality.
3. **Ranking**: ML model predicting engagement (like, save, share, dwell time), diversity rules (ek account ke 5 posts lagatar nahi).
4. **Serving**: offline batch har user ke candidates precompute (feature store), online ranking request time pe fresh signals ke saath. Results cache per user kuch minute.

::: interview
Instagram mein interviewer ko sab features nahi chahiye. Shuru mein bolo: "Main upload pipeline, media delivery, follow graph, feed aur counters pe focus karunga; stories aur explore high level pe; DMs aur reels out of scope." Ye scope-cutting khud ek senior signal hai.
:::

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Upload path | Through app servers | Pre-signed URL direct to object storage | Pre-signed: app tier bandwidth-free, multipart/resumable, secure short-lived URL. |
| Image processing | Synchronous in upload request | Async pipeline via queue | Async: upload fast, retries, scale workers independently. Optimistic UI for author. |
| Variants | Precompute fixed sizes | On-the-fly resize at edge | Precompute popular sizes (cheap reads), edge resize for rare ones. |
| Media storage | DB BLOBs | Object storage + CDN | Object storage: 100 PB/year, cheap, durable; CDN for 1+ Tbps egress. |
| Follow graph | Graph DB | Edge lists in wide-column, two directions | Edge lists: sirf 1-hop queries, linear scale, simple sharding. |
| Feed | Fan-out on write | Fan-out on read | Hybrid (hld-d06): push for normal users, pull for celebrities. |
| Like count | Synchronous `UPDATE count+1` | Edge table + async aggregated counters (+ sharding for hot posts) | Async: hot row contention avoid; count thoda stale chalega. |
| Story expiry | Cron job deletes | TTL rows + read-time filter | TTL: no big delete jobs; read filter handles edge timing. |
| Private media | Obscure URLs only | Signed CDN URLs with expiry | Signed URLs; obscurity alone is not access control. |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Celebrity post**: 50 crore followers. Fan-out on write impossible → pull model (hld-d06). Uske likes/comments counters hot → sharded counters + aggregation. Post metadata hot key → L1 in-process cache + Redis replicas ([hld-13](#/topic/hld-13) hot keys).
- **Upload spike** (New Year midnight): media processor queue lag badhega. Kafka buffer karta hai; workers autoscale; priority: thumbnails pehle (feed ke liye), bade variants baad mein.
- **CDN miss storm**: naya viral post sab edges pe ek saath miss → origin shield + request collapsing (ek miss pe ek origin fetch).
- **Follow graph partitions** for celebrities → bucketed partitions.
- **Storage cost**: 100 PB/year. Lifecycle tiers, better codecs (AVIF), duplicate media dedup (same hash), purane originals ko cold tier.

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| Media processor down | Posts `PROCESSING` mein phanse | Kafka retains events; workers wapas aane pe process; author ko "still processing" |
| Client upload beech mein toota | Partial multipart | Resumable upload; incomplete multipart uploads lifecycle rule se cleanup |
| Pre-signed URL expire hua | Upload fail | Naya URL maango (same mediaId, idempotent) |
| Redis feed cache node down | Feeds khaali | Replica failover; miss pe pull-based rebuild from follows + posts |
| Counter drift | Galat like counts | Periodic reconciliation from likes edge table |
| Region outage | Users of that region | Multi-region active-active reads; media replicated cross-region; writes to home region |

**Monitoring:** upload success rate aur upload → published latency (p99), media processing queue lag, CDN hit ratio aur origin egress, feed p99 latency, counter lag (events → Redis), moderation queue backlog, 4xx/5xx on pre-signed uploads.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope cut: upload, media delivery, follow, feed, likes/comments; stories + explore light; DMs/reels out |
| 5–10 | Estimates: 100M posts/day, ~300 TB/day media, ~1 Tbps egress, 50K feed reads/s, 100K likes/s |
| 10–14 | APIs: upload URL, post create, feed, like (idempotent), follow |
| 14–19 | Data model: posts by author, follows in/out, likes by post, counters, object storage keys |
| 19–25 | HLD diagram, upload write path, feed read path |
| 25–40 | Deep dives: pre-signed + async processing, CDN + immutable URLs, counters for viral posts, feed hybrid (brief), stories TTL |
| 40–45 | Celebrity/hot paths, failures, monitoring |

**L4 (SDE-2) answer must cover:** media in object storage (not DB) served via CDN, pre-signed direct upload, async thumbnail generation, follow table in both directions, feed with fan-out discussion, idempotent likes, cursor pagination.

**L5 extras:** immutable URLs + cache headers + origin shield, signed URLs for private media, variant/format strategy with numbers, hot-row avoidance via aggregated + sharded counters, celebrity handling across feed/graph/counters, stories tray as fan-out-on-read, multi-region and storage tiering.

**Common follow-ups:**

- *"User ne post delete ki?"* Post `DELETED` (soft), feeds hydration pe filter, CDN URL ka object delete + CDN purge (rare event, purge chalega), counters cleanup async.
- *"Video bhi?"* Same pre-signed upload; processing mein transcoding to multiple bitrates + HLS/DASH segments ([hld-d08](#/topic/hld-d08)); bahut zyada compute, alag worker pool.
- *"Hashtags aur search?"* Post-published event se search indexer (inverted index, [hld-25](#/topic/hld-25)); hashtag pages = hashtag → post IDs index.
- *"Notifications on like/comment?"* Like events se notification service ([hld-d07](#/topic/hld-d07)), aggregated ("rohan and 52 others liked your post").
- *"Duplicate photo uploads?"* Content hash (sha256 / perceptual hash) se same file ka storage reuse; perceptual hash moderation ke liye bhi.

## Quick recap

- Scope cut pehle: upload, media delivery, graph, feed, counters deep; stories/explore light.
- **Upload**: pre-signed PUT URL (short-lived, scoped) → direct to object storage (multipart) → event → async media processor (validate, EXIF strip, variants, AVIF/WebP, blurhash, moderation) → READY → post PUBLISHED.
- **Delivery**: immutable keys `m/{mediaId}/{variant}`, CDN with 1-year cache, origin shield, storage tiers; signed URLs for private accounts.
- **Graph**: follows_out + follows_in edge lists, bucketed partitions for celebrities, counts as separate counters.
- **Feed**: hybrid fan-out from hld-d06, IDs in Redis, hydrate + rank.
- **Likes**: edge table = truth + idempotency; counts async aggregated, sharded for viral posts, reconciled.
- **Stories**: TTL rows + read filter, tray via fan-out on read with active-stories set.
- **Explore**: candidates → filter → rank → serve.

::: card
@q Photo upload ke liye pre-signed URL kyun use karte hain?
@a App server ko bytes se door rakhne ke liye. Server ek short-lived (e.g. 15 min), signed URL deta hai jo sirf ek key, PUT method aur size/content-type limits ke saath valid hai. Client seedha object storage pe (multipart/resumable) upload karta hai. App tier ki bandwidth aur threads bachte hain, aur URL leak hone pe bhi damage limited.
:::

::: card
@q Upload ke baad image processing pipeline mein kya kya hota hai?
@a Object-created event → queue → media processor: validate (asli image, limits), EXIF strip (GPS privacy), orientation fix, multiple sizes (thumb, 320/640/1080) aur formats (AVIF/WebP + JPEG fallback), blurhash placeholder, moderation scan, variants store, media READY. Idempotent processing aur retries + DLQ.
:::

::: card
@q Images CDN pe kaise serve karoge ki invalidation ka jhanjhat na ho?
@a Media immutable rakho: edit = naya media ID. URL `m/{mediaId}/{variant}` pe `Cache-Control: public, max-age=1 year, immutable`. Kabhi invalidate nahi karna; origin shield se origin load kam; delete jaise rare cases pe hi purge.
:::

::: card
@q Private account ki photos ko CDN pe kaise protect karoge?
@a Random media ID (unguessable) kaafi nahi. Feed/profile service sirf authorized viewers ko short-expiry signed CDN URLs (ya signed cookies) deta hai; CDN signature verify karta hai. Trade-off: already issued URL expiry tak kaam karega, toh expiry chhoti rakho.
:::

::: card
@q Follow graph kaise store karoge?
@a Do edge tables: follows_out (partition by follower) "main kise follow karta hoon" ke liye aur follows_in (partition by followee) "mere followers" aur fan-out ke liye. Wide-column ya sharded SQL; graph DB ki zaroorat nahi kyunki sirf 1-hop queries. Celebrity ke liye partition ko (followee_id, bucket) mein todo. Counts alag counters mein.
:::

::: card
@q Instagram feed generation short mein?
@a Hybrid fan-out (hld-d06): normal user ki post followers ki Redis feed lists mein ID push (fan-out on write); celebrities ki posts read time pe pull karke merge. Cache mein sirf IDs, phir hydrate (post, counts, likedByMe, author) aur ML ranking. Inactive users ke liye precompute skip.
:::

::: card
@q Viral post ke like counter ko hot row banne se kaise bachaoge?
@a Source of truth like edges `(post_id, user_id)` (idempotent like/unlike). Count async: like events Kafka pe, counter workers per post 1–5 s aggregate karke ek increment likhte hain. Bahut hot post ke liye N sharded sub-counters, read = sum (cached). Display thoda stale chalega, reconciliation edge table se.
:::

::: card
@q Like API idempotent kaise hai?
@a Likes table ka primary key `(post_id, user_id)` hai, toh same user ka doosra like same row likhta hai, naya nahi. Counter sirf tab badhta hai jab edge sach mein naya insert hua. Unlike = delete, dobara unlike no-op. Mobile retries aur double taps safe.
:::

::: card
@q Stories ki 24 ghante expiry kaise implement karoge?
@a Stories rows pe TTL 24h (Cassandra TTL) ya `expires_at` + read-time filter `expires_at > now`, aur lazy cleanup. Media pe lifecycle rule (ya archive mein move). Tray fan-out on read: following ∩ Redis active-stories set, rank by unseen + closeness. Seen state per user 24h TTL set mein.
:::

::: card
@q Explore page high level pe kaise kaam karta hai?
@a Recommendation pipeline: (1) candidate generation (similar accounts/embeddings, trending, topics), (2) filtering (seen, blocked, policy), (3) ML ranking (predicted like/save/share/dwell) + diversity rules, (4) serving: offline precomputed candidates + online ranking with fresh signals, short cache per user.
:::

::: card
@q Images ke liye ~1 Tbps egress ka estimate kaise nikla aur iska design pe asar?
@a ~1M image fetches/s × ~150 KB mobile variant ≈ 150 GB/s ≈ 1.2 Tbps. Itna traffic app servers ya ek origin se possible nahi: CDN with high hit ratio, size-appropriate variants (640 px mobile pe), efficient formats (AVIF/WebP) aur origin shield zaroori.
:::

::: quiz
@q Photo upload ke liye best flow kaunsa hai?
@options
- App photo ko API server pe POST kare, server DB BLOB mein save kare
- App pre-signed URL le, seedha object storage pe PUT kare, phir async processing variants banaye
- App photo base64 mein JSON ke andar feed API ko bheje
- App photo ko seedha CDN edge pe upload kare jo origin ban jaaye
@answer 2
@explain Pre-signed URL app tier ko bandwidth se bachata hai, multipart/resumable upload deta hai, aur processing async hoti hai. DB BLOBs 100 PB/year pe absurd hain.
:::

::: quiz
@q Image URLs ko immutable (naya content = naya URL) rakhne ka sabse bada fayda?
@options
- Storage kam lagta hai
- CDN pe bahut lamba cache TTL rakh sakte ho aur invalidation ki zaroorat hi nahi padti
- Images automatically compress ho jaati hain
- Private accounts automatically secure ho jaate hain
@answer 2
@explain Content kabhi nahi badalta toh stale cache ka risk zero. `max-age=1 year, immutable` se hit ratio max, aur purge sirf rare deletes ke liye.
:::

::: quiz
@q Follow edges do tables (follows_out aur follows_in) mein kyun?
@options
- Backup ke liye
- Taaki "main kise follow karta hoon" aur "mujhe kaun follow karta hai" dono ek partition read hon
- Graph DB ki requirement hai
- Ek table mein unique constraint nahi lagta
@answer 2
@explain Feed build ke liye follower ki side chahiye, fan-out aur followers list ke liye followee ki side. Har direction apni partition key ke saath ek range read ban jaati hai; cost: write pe do inserts.
:::

::: quiz
@q Ek viral post pe 1 lakh likes/minute. `UPDATE posts SET like_count = like_count + 1` ka problem?
@options
- SQL mein increment possible nahi
- Ek hi row pe lock contention aur shard pe load: hot row
- Likes ka data lost ho jaayega
- Ye eventual consistency deta hai
@answer 2
@explain Har like same row ko lock karta hai, writes serialize ho jaati hain aur poora shard slow. Edge table + async aggregated (aur sharded) counters se bachte hain.
:::

::: quiz
@q Stories tray ke liye fan-out on read kyun fit hai?
@options
- Stories permanent hoti hain
- Stories 24h mein expire hoti hain aur tray ko sirf followees ∩ active-stories chahiye; har story ko crore followers tak push karna waste hai
- Fan-out on read hamesha fan-out on write se fast hota hai
- Stories ka koi ranking nahi hota
@answer 2
@explain Short-lived content ke liye push karna bahut writes banata hai jo jaldi bekaar ho jaate hain. Active-stories set se intersection read time pe sasta hai.
:::

::: quiz
@q Private account ke media ko protect karne ka sahi tareeka?
@options
- Sirf URL mein random media ID rakhna kaafi hai
- Authorized viewers ko short-expiry signed CDN URLs ya cookies dena
- Images ko CDN pe kabhi nahi rakhna
- HTTP referrer check karna
@answer 2
@explain Obscurity access control nahi hai: URL share ho sakta hai. Signed URLs ka expiry aur signature CDN pe verify hota hai; referrer spoof ho sakta hai.
:::

::: quiz
@q Media processor Kafka se at-least-once events padhta hai. Duplicate processing safe kaise banaoge?
@options
- Duplicate events ko ignore karna possible nahi, toh har baar naye variant keys banao
- Processing idempotent rakho: same mediaId ke variants same deterministic keys pe overwrite hon aur status update conditional ho
- Kafka ko at-most-once pe chalao
- Har event ke saath sleep karo
@answer 2
@explain Deterministic output keys (`m/{mediaId}/{variant}`) ka matlab dobara processing same result overwrite karti hai. At-most-once se uploads stuck reh sakte hain.
:::
