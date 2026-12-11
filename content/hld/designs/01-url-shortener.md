# Design: URL Shortener

URL shortener (bit.ly, tinyurl jaisa) system design ka "hello world" hai. Pehli nazar mein lagta hai bas ek HashMap chahiye: short code → long URL. Par interviewer isi simple problem mein tumhari soch check karta hai: unique short code kaise banaoge bina collision aur bina single point of failure ke, 100:1 read-heavy traffic ko kaise sambhaloge, 301 aur 302 mein kya farak hai aur analytics pe uska kya asar hai, aur spammers tumhari service ko phishing ke liye kaise use karenge. Ye chapter poora design end-to-end banata hai, interview ke format mein. Concepts ke liye pichhle chapters ke links hain, unhe yahan dobara nahi padhayenge.

## Problem and scope

Hum ek service bana rahe hain jo lambe URL ko chhote, unique link mein badalti hai (jaise `https://sho.rt/aB3xK9q`). Koi us short link pe click kare toh service use original URL pe **redirect** kar de. Saath mein basic click analytics, custom alias aur expiry bhi.

Interviewer se pehle ye sawaal poochho (aur jo answer hum assume kar rahe hain):

- **Scale kitna hai?** Roz ~1 crore (10 million) naye short URLs, aur ~100 guna zyada redirects.
- **Short code kitna chhota?** Jitna ho sake, par 10 saal tak khatam na ho. Hum 7 characters lenge (math neeche).
- **Same long URL dobara aaye toh same short code?** Default nahi: har request naya code (har user ke alag analytics). Optional per-user dedup.
- **Custom alias chahiye?** Haan (`sho.rt/diwali-sale`), logged-in users ke liye.
- **Expiry?** Haan, optional `expiresAt`. Default: kabhi expire nahi.
- **Analytics?** Click count, country, referrer, device. Real-time nahi chahiye, kuch minute delay chalega.
- **Edit / delete?** Owner link delete ya disable kar sakta hai. Long URL change karna out of scope.

## Requirements

### Functional

1. `POST` long URL → short URL milta hai (optional custom alias, optional expiry).
2. `GET /{code}` → original URL pe HTTP redirect. Code exist nahi karta ya expire ho gaya toh 404 / 410.
3. User apne links ki list dekh sake, link delete/disable kar sake.
4. Har link ke click stats: total clicks, per day, country, referrer, device.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Redirect latency | p99 < 50 ms (server side), cache hit pe < 10 ms | Har click pe user wait karta hai |
| Availability | 99.99% for redirects | Link toota toh har jagah chhapa hua link (posters, SMS, emails) bekaar |
| Create latency | p99 < 300 ms | User form submit karke wait karta hai, thoda slow chalega |
| Durability | Ek baar bana link kabhi lost nahi | Link duniya bhar mein chhap chuka hai |
| Consistency | Create ke baad turant redirect kaam kare (read-your-writes) | User link banake turant test karta hai |
| Short codes | Unique, unpredictable (guess na ho sake) | Privacy: koi `aaaaaa1`, `aaaaaa2` try karke private links na dhoondhe |

Redirect path **availability-first** hai, create path ko thoda consistency chahiye (uniqueness). Ye split pure design mein dikhega.

### Out of scope

- Link preview pages, QR code generation (trivial add-ons, mention kar sakte ho).
- Long URL edit karna (cache invalidation ka alag sawaal, follow-up mein aa sakta hai).
- Billing, teams/workspaces, A/B routing rules.

## Back-of-the-envelope estimates

[hld-07](#/topic/hld-07) wala method: assumptions bolo, round karo, har number ke baad decision.

| Quantity | Math | Result (approx) |
|---|---|---|
| New URLs/day | assumption | 1 crore (10^7) |
| Write QPS (avg) | 10^7 / 10^5 sec | ~100/s |
| Write QPS (peak, 3–5x) | 100 × 5 | ~500/s |
| Read:write ratio | assumption | 100:1 |
| Redirects/day | 10^7 × 100 | 10^9 (100 crore) |
| Read QPS (avg) | 10^9 / 10^5 | ~10K/s |
| Read QPS (peak) | 10K × 5 | ~50K/s |
| Record size | code 7 B + long URL ~200 B + metadata ~100 B, indexes ke saath round up | ~500 B |
| Storage/year | 10^7 × 365 × 500 B | ~1.8 TB/year |
| Storage, 10 years, 3 replicas | 1.8 × 10 × 3 | ~55 TB |
| Total URLs in 10 years | 10^7 × 365 × 10 | ~3.65 × 10^10 (3,650 crore) |
| Redirect bandwidth (peak) | 50K × ~500 B response | ~25 MB/s, negligible |
| Click events/day | 10^9 × ~200 B | ~200 GB/day raw analytics |

**Short code length**: base62 (0-9, a-z, A-Z) mein:

- 62^6 ≈ 5.7 × 10^10 (5,700 crore): 10 saal ke 3,650 crore ke liye tight, koi margin nahi.
- 62^7 ≈ 3.5 × 10^12 (3.5 lakh crore): 100x margin. **7 characters final.**

**Cache size**: redirects mein heavy skew hota hai (naya viral link, campaign links). Maan lo roz ~10 crore unique codes click hote hain aur unka top 20% hi 80% traffic laata hai: 2 crore × 500 B = **~10 GB**. Ek chhota Redis cluster (2–3 shards with replicas) kaafi hai.

**Decisions jo numbers se nikle**: write QPS chhota hai (500/s), toh create path ko fancy banane ki zaroorat nahi. Read QPS 50K/s peak aur 99.99% availability chahiye, toh redirect path ko cache-first, stateless aur horizontally scaled banana hai. Storage ~55 TB over 10 years: single Postgres box nahi, par ek sharded KV store ke liye mamooli. Analytics ka volume (200 GB/day) main DB se bilkul alag pipeline mein jaana chahiye.

## API design

REST rakhenge ([hld-02](#/topic/hld-02)). Create aur management APIs authenticated hain (API key ya OAuth token); redirect public hai.

**Create short URL**

```http
POST /api/v1/urls
Authorization: Bearer <token>
Idempotency-Key: 7f9c2e1a-5b3d-4c8e-9a1f-2d6e8b4c0a71
Content-Type: application/json

{
  "longUrl": "https://example.com/products/summer-sale?utm_source=sms",
  "customAlias": "summer-sale",
  "expiresAt": "2027-03-31T23:59:59Z"
}
```

```json
{
  "code": "summer-sale",
  "shortUrl": "https://sho.rt/summer-sale",
  "longUrl": "https://example.com/products/summer-sale?utm_source=sms",
  "createdAt": "2026-12-11T10:15:00Z",
  "expiresAt": "2027-03-31T23:59:59Z"
}
```

- `201 Created` success pe; `409 Conflict` agar alias pehle se liya hua hai; `400` invalid URL ya reserved alias; `429` rate limit.
- **Idempotency-Key** ([hld-17](#/topic/hld-17)): mobile app ne request bheji, network timeout hua, retry kiya. Key ke bina do alag short codes ban jaate. Server key → response 24 ghante store karta hai aur retry pe wahi response lautata hai.

**Redirect**

```http
GET /aB3xK9q
```

```http
HTTP/1.1 302 Found
Location: https://example.com/products/summer-sale?utm_source=sms
Cache-Control: private, max-age=0
```

Code nahi mila toh `404`, expire ho gaya ya owner ne disable kiya toh `410 Gone`.

**Manage and stats**

```http
GET    /api/v1/urls?cursor=eyJjIjoiMjAyNi0xMi0xMCJ9&limit=20   # my links, cursor pagination
DELETE /api/v1/urls/{code}                                      # soft delete (disable)
GET    /api/v1/urls/{code}/stats?from=2026-12-01&to=2026-12-11&groupBy=day
```

Listing ke liye **cursor pagination** (offset nahi): user ke paas lakhs links ho sakte hain aur offset bade page numbers pe slow hota hai ([hld-02](#/topic/hld-02)).

## Data model

Access pattern ekdum simple hai: **code se point lookup** (99% traffic), aur kabhi kabhi "is user ke links" list.

**Table `urls`** (source of truth)

| Column | Type | Note |
|---|---|---|
| `code` | string (PK, partition key) | 7-char generated ya custom alias |
| `long_url` | string (up to ~2 KB) | Validated, normalized |
| `owner_id` | string | Anonymous links ke liye null |
| `created_at` | timestamp | |
| `expires_at` | timestamp, nullable | |
| `status` | enum: ACTIVE, DISABLED, BLOCKED | Abuse/takedown ke liye BLOCKED |
| `is_custom` | boolean | |

**Index `urls_by_owner`**: partition key `owner_id`, sort key `created_at desc` → "my links" page. DynamoDB mein ye Global Secondary Index hoga, Cassandra mein ek alag table (query-first modelling, [hld-08](#/topic/hld-08)).

**Table `id_ranges`** (counter approach ke liye, neeche deep dive): ek row: `next_start` (bigint). Ise SQL DB (Postgres) mein rakho kyunki yahan transaction chahiye.

**Analytics**: click events Kafka se ek columnar OLAP store (ClickHouse / Druid / BigQuery jaisa) mein: `code, ts, country, referrer_domain, device, ip_hash`. Pre-aggregated rollups `clicks_daily(code, day, count)` stats API ke liye.

**DB choice**: `urls` ke liye ek **distributed key-value / wide-column store** (DynamoDB, Cassandra, ya sharded MySQL). Wajah:

- Point lookup by key, koi join nahi, koi multi-row transaction nahi.
- ~55 TB tak horizontally grow karna hai; `code` pe hash partitioning se load khud barabar bant jaata hai ([hld-11](#/topic/hld-11)).
- Uniqueness ke liye **conditional insert** (put-if-absent) chahiye: DynamoDB mein `attribute_not_exists(code)`, Cassandra mein `INSERT ... IF NOT EXISTS` (lightweight transaction, mehenga par writes kam hain), SQL mein primary key constraint.

Agar team Postgres jaanti hai aur shuruaat chhoti hai, toh Postgres + read replicas + cache se bhi pehle 1–2 saal aaram se chalega. Interview mein ye bolna achha signal hai: "Day 1 pe Postgres, 10 TB ke aas paas hash-sharded store pe migrate."

## High-level design

```mermaid
flowchart LR
    U["Browser / app"] --> LB["LB + API gateway"]
    LB --> W["Create service"]
    LB --> R["Redirect service"]
    W --> IDA["ID range allocator"]
    W --> DB[("URL store (KV, sharded)")]
    R --> C[("Redis cache")]
    R --> DB
    R --> K["Kafka: click events"]
    K --> AN["Analytics consumers"]
    AN --> OL[("OLAP store")]
    W --> SB["URL safety check"]
```

**Write path (create)**

1. Request gateway pe aati hai: auth, rate limit per user/IP ([hld-20](#/topic/hld-20)), idempotency key check.
2. Create service URL validate karta hai (scheme `http/https`, length, domain blocklist) aur safety check ko bhejta hai (neeche abuse wala deep dive).
3. Custom alias hai toh wahi code; nahi toh service apne **in-memory ID range** se agla number leta hai, use scramble karke base62 mein encode karta hai.
4. `urls` table mein **conditional insert**. Alias pehle se hai toh `409`.
5. Optional: cache warm karo (naye link pe aksar turant click aata hai, user khud test karta hai).
6. `201` with short URL.

**Read path (redirect)**

1. `GET /aB3xK9q` gateway se redirect service pe (yahan auth nahi, sirf IP-level abuse protection).
2. Redis mein `url:aB3xK9q` dekho. Hit → status/expiry check → `302` with `Location`.
3. Miss → DB se point read → cache mein set (TTL ~24 h) → redirect.
4. DB mein bhi nahi → **negative cache** (`url:xyz → NOT_FOUND`, TTL 5 min) aur `404`.
5. Redirect bhejne ke **baad / parallel** mein click event Kafka mein async publish (fire-and-forget, local buffer ke saath). Redirect kabhi analytics ka wait nahi karta.

## Deep dives

### 1. Short code generation: teen raaste

Ye is problem ka dil hai. Teen standard approaches, teeno ke trade-offs:

**(a) Hash + collision handling**

Long URL (plus user id ya salt) ka hash lo (MD5 / SHA-256 / MurmurHash), pehle ~42 bits lo (62^7 ≈ 2^41.7), base62 mein 7 characters banao.

- Fayda: stateless, koi coordinator nahi. Same input → same code (agar dedup chahiye toh free mein).
- Nuksaan: **collision**. Birthday paradox ke hisaab se 3.5 lakh crore slots mein jab arbo codes bhar jaayenge, collisions regular hongi. Har insert ko conditional (`IF NOT EXISTS`) banana padega, aur collision pe salt badal ke re-hash. Jaise jaise table bharega, retries badhengi.
- Har create pe ek extra existence check, ya kam se kam ek failed conditional write. Ek **Bloom filter** ([hld-23](#/topic/hld-23)) "pakka nahi hai" jaldi bata sakta hai, par Bloom filter khud distributed state hai.

**(b) Counter + base62**

Ek global counter (1, 2, 3, ...) aur har number ko base62 mein encode karo. Do alag numbers ka base62 kabhi same nahi hota, toh **collision zero by construction**.

Problems aur unke fixes:

- **Single counter = bottleneck aur SPOF.** Fix: **range allocation**. Ek chhota coordinator (Postgres row `UPDATE id_ranges SET next_start = next_start + 100000 RETURNING next_start`, ya ZooKeeper/etcd) har create-server ko 1 lakh IDs ka block deta hai. Server us block ko memory mein `AtomicLong` se baantta hai. Coordinator pe load: 500 writes/s ÷ 1 lakh = har ~3 minute mein ek call. Coordinator down hua toh servers apne bache block se chalte rahenge.
- **Server crash pe block ke bache IDs waste.** Chalega: 3.5 lakh crore mein se kuch lakh ka waste kuch nahi.
- **Predictable codes.** `...0004c92` ke baad `...0004c93`: koi bhi enumerate karke doosron ke private links dhoondh lega. Fix: encode karne se pehle number ko ek **bijective scramble** se guzaro (jaise ek chhota Feistel cipher ya `id × P mod 62^7` jahan P co-prime ho). Bijection hai toh uniqueness bani rehti hai, aur output random dikhta hai.

**(c) Pre-generated Key Generation Service (KGS)**

Ek alag service offline random 7-char keys banake ek `keys_unused` table mein rakhti hai. Create servers KGS se 1,000 keys ka batch lete hain. KGS batch dene se pehle unhe `keys_used` mein move karta hai (ya ek `taken` flag set karta hai) taaki do servers ko same key na mile.

- Fayda: create path pe zero collision check, keys random hain.
- Nuksaan: ek aur stateful service, uski HA, key table ka storage (arbo keys pehle se banana), aur "used" marking ki concurrency.

**Hamara choice**: **(b) counter ranges + scramble + base62**. Collision-free, coordinator rarely touched, keys unpredictable. (c) bhi bilkul valid answer hai; interview mein ek choose karo aur doosre ka trade-off bolo. (a) tab theek hai jab dedup chahiye ya scale chhota hai.

Base62 encode/decode khud likhna aana chahiye (interviewer kabhi kabhi poochh leta hai):

```java run
class Base62 {
    private static final String ALPHABET =
        "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private static final int BASE = ALPHABET.length(); // 62

    // Encodes a non-negative id into a base62 string, left-padded to minLength.
    static String encode(long id, int minLength) {
        if (id < 0) throw new IllegalArgumentException("id must be >= 0");
        StringBuilder sb = new StringBuilder();
        do {
            sb.append(ALPHABET.charAt((int) (id % BASE)));
            id /= BASE;
        } while (id > 0);
        while (sb.length() < minLength) sb.append('0');
        return sb.reverse().toString();
    }

    static long decode(String code) {
        long id = 0;
        for (char c : code.toCharArray()) {
            int digit = ALPHABET.indexOf(c);
            if (digit < 0) throw new IllegalArgumentException("bad char: " + c);
            id = id * BASE + digit;
        }
        return id;
    }
}

class Main {
    public static void main(String[] args) {
        long[] ids = {0L, 61L, 62L, 125L, 1_000_000L, 3_521_614_606_207L};
        for (long id : ids) {
            String code = Base62.encode(id, 7);
            System.out.println(id + " -> " + code + " -> " + Base62.decode(code));
        }
        // How many ids fit in 7 characters?
        long capacity = 1;
        for (int i = 0; i < 7; i++) capacity *= 62;
        System.out.println("7-char capacity: " + capacity);
        System.out.println("max 7-char code: " + Base62.encode(capacity - 1, 7));
    }
}
```

```output
0 -> 0000000 -> 0
61 -> 000000Z -> 61
62 -> 0000010 -> 62
125 -> 0000021 -> 125
1000000 -> 0004c92 -> 1000000
3521614606207 -> ZZZZZZZ -> 3521614606207
7-char capacity: 3521614606208
max 7-char code: ZZZZZZZ
```

Dekho, `1000000` aur agla `1000001` ke codes sirf aakhri character mein alag honge. Isi liye production mein encode se pehle scramble karte hain.

::: interview
"Hash ka pehla 7 character le lo" bolke ruk mat jaana. Interviewer turant poochhega "collision ho gaya toh?" Taiyaar jawab: conditional insert + salt ke saath retry, ya collision-free counter approach. Aur counter bologe toh agla sawaal hoga "global counter SPOF nahi hai?": range allocation bolo.
:::

### 2. Redirect: 301 vs 302 aur analytics

| | 301 Moved Permanently | 302 Found / 307 Temporary Redirect |
|---|---|---|
| Browser cache | Browser (aur proxies) cache kar lete hain, agli baar seedha target pe | Har baar humare server se poochhta hai |
| Server load | Kam (repeat clicks humare paas aate hi nahi) | Zyada |
| Analytics | Repeat clicks dikhte hi nahi | Har click count hota hai |
| Link disable / expire | Cached browsers mein kaam nahi karega | Turant effect |
| SEO | Link equity target ko pass hoti hai | Search engines aksar short URL ko hi index karte hain |

**Choice**: **302** (ya 307, jo HTTP method preserve karta hai; GET ke liye dono same behave karte hain) with `Cache-Control: private, max-age=0`. Humare product ki value analytics aur control (disable, expiry, abuse takedown) mein hai, aur 50K QPS humare liye mehenga nahi. Agar koi customer pure performance chahta hai aur analytics nahi, toh per-link 301 ka option de sakte ho.

**Analytics ko redirect se alag rakho:**

1. Redirect service response bhejta hai, aur ek click event (`code, ts, ip, user-agent, referrer`) **async** ek local buffer mein daal deta hai, jo batch mein Kafka ko jaata hai ([hld-18](#/topic/hld-18)).
2. Kafka down ho toh buffer bhar ke purane events drop: analytics thoda kam dikhega, par **redirect kabhi fail nahi hoga**. Ye conscious trade-off hai: clicks "at-most-once-ish", redirect "always".
3. Consumers enrich karte hain (IP → country via GeoIP, user-agent → device, bots filter) aur OLAP store mein likhte hain. Raw IP privacy ke liye hash ya drop karo.
4. Stats API pre-aggregated rollups se padhta hai; "unique visitors" ke liye HyperLogLog ([hld-23](#/topic/hld-23)) sasta hai.

### 3. Read-heavy path: caching layers

Redirect path pe har millisecond aur har DB read ginti mein hai.

- **Redis cache-aside** ([hld-13](#/topic/hld-13)): key `url:{code}`, value `{longUrl, status, expiresAt}`. TTL 24 h. Data almost immutable hai (long URL badalta hi nahi), toh invalidation sirf delete/disable/block pe chahiye: DB update ke baad cache key delete.
- **Hit ratio**: skew ki wajah se 95%+ realistic. 50K peak × 5% miss = ~2.5K DB reads/s: kisi bhi sharded KV store ke liye aasaan.
- **In-process L1 (Caffeine)** sabse viral links ke liye, 30–60 s TTL. Ek link jo Super Bowl ad mein chala, use Redis ke ek shard pe bhi nahi daalna chahte (hot key, [hld-13](#/topic/hld-13)).
- **Negative caching**: bots random codes try karte hain. Har miss DB tak gaya toh attack DB pe. `NOT_FOUND` ko 5 min cache karo. Saath mein ek Bloom filter of all codes bhi rakh sakte ho (false positives sirf DB lookup karwate hain, false negatives nahi hote).
- **CDN at the edge?** 302 response ko CDN pe chhoti `max-age` ke saath cache kar sakte ho; latency duniya bhar mein kam, par click analytics origin pe nahi dikhega (CDN logs se nikaalna padega) aur disable mein delay aayega. Default: CDN sirf TLS termination + DDoS protection, caching origin pe.

Read path stateless hai, toh redirect service ko CPU ke hisaab se autoscale karo. Multi-region: har region mein redirect service + Redis + DB ka read replica; create sirf ek home region mein (writes kam hain), ya globally replicated store (DynamoDB global tables, Cassandra multi-DC).

::: tip
Create ke turant baad redirect: agar redirect doosre region ke replica se padh raha hai jahan replication lag hai, toh user ko 404 mil sakta hai. Fix: create ke time hi local cache warm karo, aur cache miss + DB miss pe ek baar primary/home region se padho ("read-your-writes" fallback, [hld-10](#/topic/hld-10)).
:::

### 4. Custom aliases aur expiry

**Custom alias** ke rules:

- Allowed characters aur length: `[a-zA-Z0-9-_]`, 4–30 chars.
- **Reserved words** block: `api`, `login`, `admin`, `static`, `help`, brand names jo tumhare product ke routes se takrayein.
- **Generated codes se takraav**: agar alias bhi 7-char alphanumeric ho sakta hai, toh kal counter wahi code generate kar sakta hai. Do fixes: (1) generator har code ko conditional insert karta hai aur conflict pe agla ID le leta hai (rare, sasta), ya (2) namespaces alag karo: generated codes hamesha exactly 7 chars aur alias mein ya toh `-` zaroori ho ya length ≠ 7. Hum (1) + (2) dono karte hain.
- Uniqueness ka faisla **DB ka conditional insert** karta hai, "pehle check phir insert" nahi (do users ek saath `diwali-sale` maangein toh check-then-insert race mein dono jeet jaayenge).

**Expiry**:

- Redirect pe har baar `expires_at` check (cache value mein bhi hai), expire hua toh `410 Gone`.
- Cache TTL ko `min(24h, expires_at - now)` rakho taaki expired link cache se serve na ho.
- Physical delete lazy: DynamoDB/Cassandra ka native TTL, ya ek daily batch job. Analytics data alag retention policy pe.
- **Code reuse mat karo** (kam se kam saalon tak). Purana link kisi PDF mein chhapa hai; naya owner ka content wahan pahunch gaya toh confusion aur security issue dono.

### 5. Abuse: spam, phishing, enumeration

Shortener phishing walon ka favourite tool hai, kyunki short link asli domain chhupa deta hai. Isko seriously na lo toh tumhara domain email providers aur browsers mein blocklist ho jaayega, aur saare achhe users ke links bhi toot jaayenge.

- **Create pe checks**: domain blocklist, Google Safe Browsing jaisi threat-intel API se lookup (sync for anonymous users, async for trusted ones), URL ko khud apne domain pe point karna block (redirect loops).
- **Async re-scanning**: aaj safe URL kal malware ho sakta hai. Background job naye aur popular links ko periodically re-check kare; bura nikle toh `status = BLOCKED` + cache key delete.
- **Rate limits**: anonymous creates per IP strict (jaise 10/hour), logged-in users per plan; redirect pe per-IP limit taaki enumeration slow ho ([hld-20](#/topic/hld-20)).
- **Interstitial page**: suspicious links pe seedha redirect nahi, ek warning page ("ye link example-bank-login.xyz pe le ja raha hai, continue?").
- **Unpredictable codes** (scramble / random), taaki private documents ke links guess na hon.
- **Report abuse** endpoint aur takedown workflow; takedown = DB status update + cache delete + CDN purge.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Code generation | Hash + collision retry | Counter ranges + base62 (or KGS) | Counter ranges + scramble: collision-free, coordinator rarely hit, codes unpredictable |
| Code length | 6 chars (5.7 × 10^10) | 7 chars (3.5 × 10^12) | 7: 10-year volume ka ~100x headroom, 1 extra char ka cost negligible |
| Redirect status | 301 (browser caches) | 302/307 (every click hits us) | 302: analytics aur disable/expiry control product ki core value hai |
| Primary store | Postgres + replicas | Sharded KV (DynamoDB / Cassandra) | KV at scale (point lookups, 55 TB); Postgres for an MVP is fine |
| Analytics write | Sync DB increment per click | Async events via Kafka to OLAP | Async: redirect latency aur availability analytics se decouple |
| Duplicate long URLs | Always same code | New code per request | New code (per-user analytics); optional per-user dedup via index on hash(longUrl) |
| Edge caching | Cache redirects at CDN | Cache only at origin (Redis + L1) | Origin: analytics accurate, takedown instant; CDN for TLS/DDoS only |

## Failures, bottlenecks and scaling

**10x scale pe kya tootega?** (10 crore URLs/day, 5 lakh redirects/s peak)

- Redirect service: stateless, bas aur instances. Redis: zyada shards, aur L1 cache ka role bada.
- Hot keys: ek viral link → ek Redis shard pe lakhs QPS. L1 in-process cache + hot key ko multiple replicas se padhna ([hld-13](#/topic/hld-13)).
- ID allocator: block size badhao (10 lakh), call rate wahi rehta hai.
- Analytics: Kafka partitions aur consumers badhao; click events ka 200 GB/day 2 TB/day ho jaayega, OLAP mein aggressive rollups aur raw data ka short retention.

**Failure scenarios**

| Failure | Impact | Mitigation |
|---|---|---|
| Redis shard down | Us shard ki keys DB pe | Replica failover; DB ke paas ~5x headroom; request coalescing (single-flight) taaki stampede na ho |
| DB partition unavailable | Us partition ke cache misses fail | Cache hits chalte rahenge; 3 replicas with quorum reads; stale cache serve karo |
| ID allocator down | Naye ranges nahi milte | Servers ke paas 1 lakh ka buffer; allocator ko Postgres + standby pe HA |
| Kafka down | Analytics events drop/buffer | Redirect unaffected (fire-and-forget), local buffer bounded |
| Region down | Us region ke users | DNS/anycast failover doosre region pe; data multi-region replicated |
| Bot enumeration | DB pe misses ki baarish | Negative cache, Bloom filter, per-IP rate limit, WAF |

**Monitoring jo maayne rakhti hai** ([hld-22](#/topic/hld-22)): redirect p50/p99 latency, 5xx rate, cache hit ratio (achanak gire toh alert), 404 rate (spike = enumeration attack ya bug), create error rate aur 409 rate, Kafka producer drop count, ID allocator remaining range, blocked-link count per day.

## How to run this in a 45-minute interview

| Minutes | What you do |
|---|---|
| 0–5 | Clarify: scale, custom alias, expiry, analytics, dedup. Functional + non-functional likho (read-heavy, 99.99% redirects) |
| 5–9 | Estimates: QPS (100 / 500 writes, 10K / 50K reads), storage (~2 TB/yr), 7-char base62 ka math, cache ~10 GB |
| 9–13 | APIs: create (idempotency key), redirect (302), stats |
| 13–17 | Data model: `urls` keyed by code, owner index, KV store choice |
| 17–25 | HLD diagram: create path aur redirect path alag, cache, Kafka analytics |
| 25–40 | Deep dives: code generation (teen options, pick one), 301 vs 302, caching + hot keys, abuse |
| 40–45 | Failures, scaling at 10x, monitoring; interviewer ke follow-ups |

**L4 (SDE-2) answer mein zaroor ho**: sahi estimates aur 7 chars ka reason, collision-free code generation with a clear choice, cache-aside on the redirect path, 301 vs 302 ka trade-off, sharded KV store with code as key.

**L5 banne ke liye**: range allocation + scrambling (predictability ka problem khud uthana), analytics ko redirect ke critical path se bahar rakhna aur loss ko consciously accept karna, negative caching aur enumeration defence, alias vs generated code ka namespace collision, multi-region read-your-writes, abuse ka poora lifecycle (scan, re-scan, takedown, cache purge).

**Common follow-ups**

- *"Same long URL ko do log shorten karein toh?"* Default alag codes (alag analytics). Per-user dedup chahiye toh `(owner_id, sha256(long_url))` pe ek index, insert se pehle lookup.
- *"Code 6 characters mein kar sakte ho?"* Haan, agar volume ka 10-saal estimate 5,700 crore se kaafi kam hai; warna nahi. Length dynamic bhi ho sakti hai: jab 6-char space 70% bhar jaaye, 7 pe shift.
- *"Analytics real-time chahiye toh?"* Kafka se ek streaming job (Flink jaisa) per-minute counts Redis mein update kare; dashboard wahan se padhe.
- *"Long URL edit allow karna ho toh?"* DB update + cache delete + 302 (301 diya hota toh browsers purana target yaad rakhte). Isiliye 302 future-proof hai.
- *"Kitne servers?"* 50K QPS peak, ek redirect instance ~5–10K QPS (cache hit path) → ~10 instances + headroom, multiple AZs.

## Quick recap

- Read-heavy (100:1) system: redirect path cache-first, stateless, availability-first; create path chhota aur uniqueness pe focused.
- 1 crore URLs/day → ~100 writes/s, ~10K reads/s avg (50K peak), ~1.8 TB/year. 62^7 ≈ 3.5 × 10^12 codes, isliye 7 chars.
- Code generation: hash + collision retry, counter + base62 (with range allocation and scrambling), ya pre-generated KGS. Counter ranges collision-free aur scalable hain.
- Uniqueness hamesha DB ke conditional insert se, check-then-insert se nahi.
- 302 analytics aur control deta hai, 301 load bachata hai par repeat clicks aur disable ka control kho deta hai.
- Click analytics async (Kafka → OLAP); redirect kabhi analytics ka wait nahi karta.
- Redis cache-aside + L1 for viral links + negative caching for bots.
- Custom alias: reserved words, namespace collision with generated codes, conditional insert. Expiry: check on read, cache TTL capped, codes reuse nahi.
- Abuse: safe-browsing checks, re-scans, rate limits, interstitials, takedown with cache purge.

::: card
@q URL shortener mein short code ki length kaise decide karoge?
@a 10 saal ka total volume nikaalo: 1 crore/day × 365 × 10 ≈ 3,650 crore. Base62 mein 62^6 ≈ 5,700 crore (koi margin nahi) aur 62^7 ≈ 3.5 lakh crore (~100x headroom). Isliye 7 characters. Ek extra character ka cost negligible hai, khatam hone ka risk bada.
:::

::: card
@q Hash-based short code generation mein kya problem hai?
@a Hash ka chhota prefix (7 chars ≈ 42 bits) lene se collisions hoti hain, aur table jitna bharega utni zyada (birthday paradox). Har insert conditional banana padta hai aur collision pe salt ke saath re-hash. Fayda ye ki stateless hai aur same URL ka same code (dedup) free mein milta hai.
:::

::: card
@q Counter + base62 approach ko scalable aur safe kaise banate ho?
@a Global counter ki jagah range allocation: coordinator (Postgres row ya etcd) har server ko 1 lakh IDs ka block deta hai, server memory mein AtomicLong se baantta hai. Coordinator har kuch minute mein ek baar touch hota hai aur down ho toh bhi buffer se kaam chalta hai. Predictability hatane ke liye encode se pehle ek bijective scramble (Feistel ya multiply-by-coprime mod 62^7).
:::

::: card
@q Key Generation Service (KGS) kya hai?
@a Ek service jo random 7-char keys pehle se generate karke DB mein rakhti hai. Create servers batch mein keys lete hain; KGS dene se pehle unhe used mark karta hai taaki duplicate na mile. Create path pe zero collision check. Cost: ek aur stateful service, uski HA, aur keys ka storage. Server crash pe batch ki bachi keys waste, jo chalta hai.
:::

::: card
@q 301 vs 302 redirect, URL shortener ke liye kaunsa?
@a 301 permanent hai: browser cache kar leta hai, server load kam, par repeat clicks analytics mein nahi aate aur link disable/expire/edit ka effect cached browsers tak nahi pahunchta. 302/307 har click humare paas laata hai: accurate analytics aur full control. Analytics product ki value hai toh 302.
:::

::: card
@q Click analytics ko redirect path se kaise decouple karte ho?
@a Redirect response turant bhejo, click event async local buffer se batch mein Kafka mein. Consumers enrich (GeoIP, device, bot filter) karke OLAP store mein likhte hain, stats API rollups se padhta hai. Kafka down ho toh events drop ho sakte hain par redirect kabhi fail nahi hota: conscious trade-off.
:::

::: card
@q Custom alias aur generated code takra sakte hain kya? Kaise bachoge?
@a Haan, agar alias bhi 7-char alphanumeric hai toh kal generator wahi code bana sakta hai. Fix: har insert conditional (put-if-absent) aur conflict pe generator agla ID le; aur namespaces alag rakho (generated exactly 7 chars, alias mein '-' ya alag length). Do users ek hi alias maangein toh bhi conditional insert hi faisla kare, check-then-insert nahi.
:::

::: card
@q Bots random short codes try kar rahe hain. DB ko kaise bachaoge?
@a Negative caching (NOT_FOUND ko 5 min cache), saare codes ka Bloom filter (no false negatives, toh "nahi hai" pakka), per-IP rate limit aur WAF, aur unpredictable codes taaki enumeration se kuch mile hi nahi. 404 rate pe alert bhi lagao.
:::

::: card
@q URL shortener ke liye database kaunsa aur kyun?
@a Access pattern code se point lookup hai, joins nahi, aur ~55 TB tak badhna hai. Isliye hash-partitioned KV / wide-column store (DynamoDB, Cassandra) with code as partition key, aur owner ke links ke liye secondary index. MVP pe Postgres + replicas + cache bhi kaafi hai. Uniqueness conditional insert se.
:::

::: card
@q Shortener ko phishing aur spam se kaise bachaoge?
@a Create pe domain blocklist aur safe-browsing lookup, popular links ka periodic re-scan, anonymous creates pe strict rate limit, suspicious links pe interstitial warning, report-abuse flow. Takedown = status BLOCKED + cache delete + CDN purge. Na karo toh tumhara pura domain blocklist hoga aur saare users ke links tootenge.
:::

::: card
@q Expired links ko kaise handle karoge?
@a Redirect pe expires_at check karke 410 Gone. Cache TTL ko min(24h, expiry tak ka time) rakho taaki expired link cache se na nikle. Physical delete lazily (store ka native TTL ya batch job). Expired codes ko saalon tak reuse mat karo, purane printed links galat jagah le jaayenge.
:::

::: quiz
@q 1 crore naye URLs/day aur 10 saal retention. Base62 mein minimum safe code length kya hai?
@options
- 5 characters
- 6 characters
- 7 characters
- 10 characters
@answer 3
@explain 10 saal mein ~3,650 crore URLs. 62^6 ≈ 5,700 crore lagbhag bhar jaayega, koi margin nahi. 62^7 ≈ 3.5 lakh crore mein ~100x headroom hai.
:::

::: quiz
@q Counter-based code generation mein global counter ko bottleneck banne se kaise rokte hain?
@options
- Har request pe counter DB mein increment karke
- Har server ko IDs ki ek range (block) allocate karke, jise wo memory mein baante
- Har server apna counter 1 se shuru kare
- Counter ki jagah current timestamp use kare
@answer 2
@explain Range allocation se coordinator har kuch minute mein ek baar touch hota hai aur ranges overlap nahi karti, toh uniqueness bani rehti hai. Har server ka apna 1 se counter duplicates banayega; timestamp same millisecond mein takrayega.
:::

::: quiz
@q Analytics product ki core value hai. Redirect ke liye kaunsa status code?
@options
- 301, kyunki load kam hota hai
- 302 (ya 307), kyunki har click server tak aata hai
- 200 with HTML meta refresh
- 404, phir client khud redirect kare
@answer 2
@explain 301 browser cache kar leta hai, repeat clicks dikhte nahi aur disable/expiry ka control khatam. 302 har click count karta hai aur link turant disable ho sakta hai.
:::

::: quiz
@q Do users ek hi waqt pe custom alias "diwali-sale" maangte hain. Duplicate se kaise bachoge?
@options
- Pehle SELECT se check karo, phir INSERT
- Application mein synchronized block lagao
- DB ka conditional insert (put-if-absent / primary key constraint) faisla kare
- Cache mein check karo
@answer 3
@explain Check-then-insert race mein dono jeet sakte hain, aur synchronized sirf ek JVM tak kaam karta hai. Store ka atomic conditional insert hi multi-server setup mein uniqueness guarantee karta hai.
:::

::: quiz
@q Redirect path pe click event Kafka mein bhejne ka sahi tareeka kya hai?
@options
- Synchronously bhejo, ack ke baad redirect karo
- Async, bounded local buffer se batch mein; Kafka down ho toh events drop, redirect chalta rahe
- Click count seedha urls table mein increment karo
- Analytics ke liye 301 use karo
@answer 2
@explain Redirect ki availability aur latency analytics pe depend nahi karni chahiye. Sync publish Kafka ki slowness ko har click pe daal dega; DB increment hot rows aur write amplification laata hai.
:::

::: quiz
@q Bots random codes try kar rahe hain aur har miss DB tak jaa rahi hai. Sabse seedha fix?
@options
- Cache TTL badhao
- NOT_FOUND results ko negative-cache karo (Bloom filter ke saath), aur per-IP rate limit
- 301 redirect use karo
- Codes ki length 10 kar do
@answer 2
@explain Positive cache misses ko nahi rokta. Negative caching aur Bloom filter "ye code exist hi nahi karta" ko DB tak jaane se pehle jawab dete hain, aur rate limit attack ko slow karta hai.
:::

::: quiz
@q Sequential IDs ko base62 karne se kya security problem aati hai?
@options
- Codes lambe ho jaate hain
- Codes predictable hote hain, koi enumerate karke doosron ke links dhoondh sakta hai
- Collisions badh jaati hain
- Decode nahi ho sakte
@answer 2
@explain Lagaatar IDs ke codes sirf aakhri character mein badalte hain. Encode se pehle bijective scramble (Feistel ya multiply-by-coprime) uniqueness rakhte hue codes ko random bana deta hai.
:::
