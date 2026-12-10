# Caching: strategies, eviction, invalidation

Har HLD interview mein ek moment aata hai jab tum bolte ho "yahan Redis laga dete hain", aur interviewer turant poochhta hai: "Cache aur DB out of sync ho gaye toh? Hot key expire hui aur 50,000 requests seedha DB pe gayi toh? Memory full ho gayi toh kya hatega?" Cache lagana aasaan hai; **sahi** cache lagana, jo galat data na dikhaye aur DB ko bachaaye bhi, asli skill hai. [hld-06](#/topic/hld-06) mein CDN aur HTTP caching (edge pe) dekhi thi. Is chapter mein application-level caching: kahan rakhein, read/write patterns, invalidation aur consistency, failure modes (stampede, penetration, avalanche, hot keys), eviction, Redis vs Memcached, aur Java/Spring mein kaisa dikhta hai.

## Cache kyun? Numbers se shuru karo

Cache ka poora funda ek line hai: **jo data mehenga laana padta hai aur baar baar maanga jaata hai, uski copy kisi tez jagah rakh lo.** "Mehenga" ka matlab samajhne ke liye rough numbers ([hld-07](#/topic/hld-07) ke latency table se):

| Source | Typical latency | Matlab |
|---|---|---|
| In-process cache (Caffeine, JVM heap mein) | ~100 ns – 1 µs | Ek HashMap lookup |
| Redis / Memcached, same AZ | ~0.2 – 1 ms | Ek network round trip |
| DB, indexed point query | ~1 – 10 ms | Network + query planning + disk ya buffer pool |
| DB, join / aggregation query | 50 – 500 ms+ | CPU aur I/O dono |
| Doosri service ya third-party API | 50 – 500 ms+ | Aur unki rate limits bhi |

Cache sirf latency nahi bachata. Uska bada kaam hai **DB ko load se bachana**. DB scale karna mehenga aur mushkil hai ([hld-10](#/topic/hld-10), [hld-11](#/topic/hld-11)); cache ke peeche chhupa DB chhota aur sasta reh sakta hai.

### Hit ratio ka math

**Hit ratio** = kitne percent requests cache se hi serve hui. Assume karo cache lookup 0.5 ms, DB query 10 ms, aur miss pe dono lagte hain (pehle cache check, phir DB).

```text
effective latency = hit% × cache_time + miss% × (cache_time + db_time)

90% hit:  0.90 × 0.5 + 0.10 × 10.5  ≈ 1.5 ms
99% hit:  0.99 × 0.5 + 0.01 × 10.5  ≈ 0.6 ms
```

Latency 2.5x behtar hui, theek hai. Asli kahani DB load mein hai. 1 lakh requests/second aa rahi hain:

| Hit ratio | DB pe requests/second |
|---|---|
| 80% | 20,000 |
| 90% | 10,000 |
| 99% | 1,000 |
| 99.9% | 100 |

90% se 99% = DB load **10 guna kam**. Isi wajah se hit ratio ke ek-ek percent pe ladai hoti hai, aur isi wajah se cache gir jaaye toh DB pe achanak 10–100x load aa jaata hai (neeche "avalanche"). Iska ulta bhi sach hai: jo system 99% hit ratio pe chal raha hai, uska DB asal mein sirf 1% load ke liye sized hai.

### Kya cache karo, kya nahi

Achhe candidates:

- **Read-heavy, kam badalne wala data**: product catalog, user profile, config, feature flags.
- **Mehenga compute**: feed ranking result, aggregated counts, "top 10 trending", rendered HTML fragments.
- **Slow ya rate-limited dependency ka response**: currency rates, third-party lookup.
- **Thodi staleness chal jaati hai**: "likes count 2 second purana" kisi ko farak nahi padta.

Bure candidates:

- **Write-heavy data** jo padha kam jaata hai: cache baar baar invalidate hoga, hit ratio zero, sirf complexity.
- **Strong consistency wala data**: bank balance, checkout ke waqt inventory, seat booking ka final check. Yahan source of truth (DB) se padho. Display ke liye cache chalega ("approx 3 seats left"), decision ke liye nahi.
- **Har request unique**: ek-baar ke search queries ya random IDs. Cache bharega, hit nahi hoga.
- **Bahut bada aur kam use hone wala data**: memory waste.

::: tip
Cache lagane se pehle poochho: "Is data ka read:write ratio kya hai, aur kitni der purana data dikhana theek hai?" Read:write 10:1 se kam ho ya staleness zero chahiye, toh cache shayad galat tool hai. Pehle index, query fix ya read replica socho.
:::

## Cache kahan rehta hai: layers

Request ke raaste mein har layer pe cache ho sakta hai. User ke jitna paas, utna tez, par utna hi mushkil invalidate karna.

```mermaid
flowchart LR
    B["Browser / app cache"] --> C["CDN edge (hld-06)"]
    C --> G[API gateway cache]
    G --> S["App server: in-process L1"]
    S --> R["Redis / Memcached: L2"]
    R --> D[("DB buffer pool + disk")]
```

| Layer | Example | Shared? | Kab achha | Dikkat |
|---|---|---|---|---|
| Client | Browser HTTP cache, mobile app local DB | Ek user | Static assets, offline data | Invalidate karna lagbhag namumkin, versioned URLs chahiye |
| CDN | CloudFront, Cloudflare, Akamai | Sab users (ek PoP pe) | Static, media, public APIs | User-specific data kabhi nahi |
| API gateway | Response caching per route | Sab users | Public GET endpoints | Key design, auth wale responses |
| In-process | Caffeine, Guava, `ConcurrentHashMap` | Ek instance | Super hot, chhota, rarely changing data | Har instance ki alag copy, heap aur GC pressure |
| Distributed | Redis, Valkey, Memcached | Saare instances | General purpose application cache | Network hop, serialization, ek aur system chalana |
| DB internal | InnoDB buffer pool, Postgres shared buffers | DB ke andar | Automatic, hamesha on | Tumhara control kam |

### In-process cache: sabse tez, sabse local

Caffeine (Java ka standard in-memory cache, Guava Cache ka successor) JVM heap mein data rakhta hai. Na network, na serialization: nanoseconds mein jawab.

Teen dikkatein:

1. **Har instance ki alag copy.** 20 app servers hain toh 20 caches. Price update hua aur sirf ek instance ka cache clear hua, toh baaki 19 purana price dikhayenge jab tak unka TTL khatam na ho. User ek refresh pe naya price dekhta hai, agle refresh pe purana (kyunki LB ne doosre instance pe bheja).
2. **Heap aur GC.** 2 GB cache heap mein = GC ko scan karne ke liye zyada objects, lambe pauses ka risk ([java-16](#/topic/java-16)).
3. **Deploy pe khaali.** Har restart pe cache cold, aur 20 instances ek saath restart hue toh DB pe spike.

Isliye in-process cache sirf **chhote, super-hot, thodi staleness wale** data ke liye: config, feature flags, currency list, hot product ki details 5–30 second TTL ke saath.

### Distributed cache: Redis, Valkey, Memcached

Ek alag cluster jise saare app instances share karte hain. Ek baar kisi ne cache bhara, sabko fayda. Invalidate karna ek jagah. Cost: har read pe network round trip (~0.5 ms) aur object ko bytes mein convert karna (serialization).

Ek licensing note, kyunki interview aur real projects dono mein aata hai: 2024 mein Redis ka licence open-source BSD se source-available (RSAL / SSPL) mein badla gaya. Uske jawab mein Linux Foundation ke under **Valkey** fork bana, jise AWS ElastiCache aur Google Memorystore jaise managed services support karte hain. 2025 mein Redis 8 ke saath AGPLv3 ka option bhi aaya. Design ke hisaab se Valkey aur Redis abhi lagbhag same protocol aur commands bolte hain, toh is chapter mein "Redis" dono ke liye hai. Kaunsa chuna, yeh legal / platform ka faisla hai, architecture ka nahi.

### Two-level cache: L1 + L2

Bade systems dono milate hain: **L1** = Caffeine har instance mein (bahut chhota TTL, jaise 10–30 s), **L2** = Redis (lamba TTL). Read: pehle L1, miss pe L2, miss pe DB. Hot keys ke liye Redis tak bhi nahi jaana padta.

Problem wahi: L1 ki 20 copies. Fix: jab data badle, ek **invalidation message** sab instances tak bhejo.

```mermaid
flowchart LR
    W[Writer instance] -->|1 update| DB[(DB)]
    W -->|2 delete key| R[(Redis L2)]
    W -->|"3 publish: product:42 changed"| PS[Redis pub/sub]
    PS --> I1[Instance 1: evict L1]
    PS --> I2[Instance 2: evict L1]
    PS --> I3[Instance 3: evict L1]
```

Redis pub/sub at-most-once hai: koi instance us waqt disconnected tha toh message miss. Isliye L1 ka **chhota TTL backstop** zaroori hai; message miss hua toh bhi max 30 second ki staleness. Redis 6 se "client-side caching" (server-assisted tracking) bhi hai, jisme Redis khud client ko batata hai ki uski cached key badal gayi.

## Read aur write patterns

Cache aur DB ke beech data kaun, kab aur kaise move karta hai, isse patterns bante hain. Interview mein naam se bolna aata hona chahiye.

### Cache-aside (lazy loading)

Sabse common. **Application** khud cache aur DB dono se baat karta hai.

```mermaid
sequenceDiagram
    participant A as App
    participant C as Cache
    participant D as DB
    A->>C: GET product:42
    C-->>A: miss
    A->>D: SELECT ... WHERE id = 42
    D-->>A: row
    A->>C: SET product:42 (TTL 10 min)
    Note over A,C: Agli request cache se hit
```

- **Read**: cache dekho; hit toh return; miss toh DB se laao, cache mein daalo, return.
- **Write**: DB update karo, phir cache se key **delete** karo (update nahi; neeche kyun).

Fayde: sirf woh data cache hota hai jo maanga gaya; cache down ho toh app DB se chal jaata hai (slow, par chalta hai); koi special cache software nahi chahiye. Nuksaan: pehli request hamesha miss (cold start), har code path ko yaad rakhna padta hai ki cache bhi saaf karna hai, aur race conditions (neeche).

### Read-through

App sirf cache se baat karta hai. Miss pe **cache layer khud** DB se load karti hai. Caffeine ka `LoadingCache`, ya koi caching proxy / library jo loader function leti hai. Logic cache-aside jaisa, bas ek jagah centralized: har developer ko "miss pe kya karna hai" likhna nahi padta.

### Write-through

Write bhi cache layer se jaata hai: cache layer **synchronously** DB mein likhti hai aur cache update karti hai, dono ho jaane ke baad hi success. Read hamesha warm aur fresh (agar saare writes isi raaste se aayein). Cost: har write pe do systems ka latency, aur jo data kabhi padha nahi jaayega woh bhi cache mein bhar jaata hai. Aksar read-through ke saath jodi mein.

### Write-behind (write-back)

Write sirf cache mein, turant success. Cache layer baad mein **batches mein asynchronously** DB mein flush karti hai.

- Fayda: writes bahut tez, DB pe kam aur bade writes (100 likes ka ek `UPDATE count = count + 100`).
- Bada nuksaan: flush se pehle cache node gira toh **data gaya**. Aur DB thodi der purana rehta hai, toh doosre systems jo DB padhte hain unhe stale data.

Sirf woh data jahan thoda loss chal jaata hai: view counts, likes, analytics counters, "last seen". Paise, orders, bookings ke liye kabhi nahi.

### Write-around

Write seedha DB mein, cache ko chhuo hi mat (sirf purani key delete). Cache sirf read pe bharta hai. Achha jab likha hua data turant padha nahi jaata (logs, bulk imports), taaki cache kachre se na bhare.

| Pattern | Read path | Write path | Fayda | Nuksaan | Kahan |
|---|---|---|---|---|---|
| Cache-aside | App: cache, miss pe DB + fill | App: DB, phir cache delete | Simple, cache failure pe bhi chalta hai | Cold misses, race conditions, har jagah yaad rakhna | Default choice, 80% cases |
| Read-through | Cache layer loads on miss | (kisi bhi write pattern ke saath) | Loading logic ek jagah | Library / layer pe dependency | Caffeine `LoadingCache`, DAX-jaise layers |
| Write-through | Cache (warm) | Cache layer: DB + cache sync | Reads fresh aur warm | Write latency, unused data cache mein | Read-after-write zaroori, write kam |
| Write-behind | Cache | Cache now, DB async batch | Super fast writes, DB load kam | Crash pe data loss, DB stale | Counters, analytics, likes |
| Write-around | Cache-aside jaisa | Sirf DB (+ delete) | Cache mein kachra nahi | Naya data pehli read pe miss | Write-once, read-rarely data |

::: interview
Interview mein default bolo: "Cache-aside with TTL, write pe DB update phir cache delete." Phir data ke hisaab se adjust karo: "Like counts ke liye Redis `INCR` aur har few seconds mein DB mein batch flush (write-behind), kyunki 1–2 second ke likes khona chalta hai. Payments ke liye cache nahi, seedha DB."
:::

## Invalidation aur consistency

Phil Karlton ka famous mazaak hai ki computer science mein do hi mushkil kaam hain: cache invalidation aur naming things. Mazaak isliye kaam karta hai kyunki sach hai. Cache ek **copy** hai, aur copies out of sync hoti hain. Sawaal "stale data aayega ya nahi" nahi hai; sawaal hai "**kitni der** ke liye, aur kitni baar".

### TTL: sabse simple safety net

Har key ke saath expiry: `SET product:42 <json> EX 600`. Kuch bhi galat ho jaaye (delete miss, bug, race), max 10 minute mein data khud fresh ho jaayega. **Har cache key pe TTL rakho**, chahe tum explicitly invalidate bhi karte ho. Bina TTL ki key ek galti pe hamesha ke liye galat reh sakti hai.

TTL kitna? Data ke badalne ki speed aur staleness tolerance pe:

| Data | TTL example |
|---|---|
| Config, feature flags (L1) | 10–60 s |
| Product details, user profile | 5–60 min (+ write pe delete) |
| Trending list, leaderboard snapshot | 30 s – 5 min |
| Currency rates | 1–5 min |
| Session | Session timeout jitna |

**Jitter** zaroor lagao: `TTL = 600 + random(0..60)`. Warna ek saath load hui 1 lakh keys ek hi second mein expire hongi aur DB pe ek saath 1 lakh misses (avalanche, neeche).

### Write pe delete karo, update nahi

Writer ke paas do option: DB update ke baad cache mein naya value **set** kare, ya key **delete** kare taaki agla reader fresh laaye. Delete better hai, do wajah se:

1. **Concurrent writers ka race.** Writer A price 100 set karta hai, Writer B 200. DB mein order: A phir B (final 200). Cache set ka order network ki wajah se ulta ho sakta hai: B ka 200 pehle, A ka 100 baad mein. Ab cache mein 100, DB mein 200, aur yeh TTL tak aise hi rahega. Delete idempotent hai: kisi bhi order mein do deletes = key gayab, agla reader DB se sahi value laayega.
2. **Faltu kaam.** Har write pe value compute karke cache bharna, chahe woh key koi padhe hi nahi. Delete pe sirf jo padha jaayega wahi bhara jaata hai (lazy).

Aur **order**: pehle DB update, phir cache delete. Ulta karoge (pehle delete, phir DB) toh beech mein aaya reader miss karega, DB se **purana** value padhega aur cache mein daal dega. Writer ka DB update uske baad hua, toh cache phir se stale.

### Classic cache-aside race (DB pehle, phir delete ke saath bhi)

"DB update → cache delete" bhi 100% safe nahi. Ek rare par real race:

```mermaid
sequenceDiagram
    participant R as Reader
    participant C as Cache
    participant D as DB
    participant W as Writer
    R->>C: GET user:7
    C-->>R: miss
    R->>D: SELECT (reads old value v1)
    W->>D: UPDATE to v2
    W->>C: DELETE user:7
    R->>C: SET user:7 = v1 (stale!)
    Note over C: Cache has v1, DB has v2, until TTL
```

Step by step:

1. Reader ko miss mila, usne DB se **v1** padha.
2. Reader slow tha (GC pause, network). Isi beech Writer ne DB mein **v2** likha aur cache se key delete ki (key wahan thi hi nahi, delete ne kuch nahi kiya).
3. Ab Reader ne apna purana v1 cache mein set kar diya. Cache stale, aur koi delete aane wala nahi.

Iske liye reader ka "DB read → cache set" gap writer ke "DB write → delete" se lamba hona chahiye. Rare hai, par lakhon requests per second pe din mein kai baar hota hai. Fixes, sasta se mehenga:

- **TTL backstop**: staleness max TTL tak. Zyada tar systems isi pe rukte hain, aur yeh theek hai jab staleness tolerance minutes ki hai.
- **Delayed double delete**: writer delete karta hai, phir thodi der (jaise 500 ms – 1 s, typical slow read se zyada) baad **dobara delete**. Upar wale race ka stale set doosre delete se saaf ho jaata hai. Simple, async job ya delayed queue se.
- **Versioned values / compare-and-set**: DB row mein `version` column (har update pe +1). Cache mein value ke saath version bhi rakho, aur set tabhi karo jab naya version cache wale se bada ho. Redis mein ise ek chhoti Lua script se atomic banate hain ("current version padho, chhota ho toh hi set karo"). Stale v1 kabhi v2 ko overwrite nahi kar sakta.
- **Leases (Facebook memcache)**: Facebook ke "Scaling Memcache at Facebook" paper (NSDI 2013) mein miss pe cache ek **lease token** deta hai. Set tabhi accept hota hai jab token abhi bhi valid ho; beech mein delete aaya toh token invalid, aur reader ka stale set reject. Bonus: same key pe token kuch seconds mein ek hi baar milta hai, toh baaki readers wait karte hain ya thoda purana value lete hain, jo stampede bhi rokta hai (neeche).

### CDC se invalidation

Upar sab mein **application** ko yaad rakhna padta hai ki write ke baad cache delete karna hai. Aur agar koi doosri service, admin script ya bulk SQL job seedha DB badal de? Cache ko pata hi nahi chalega.

**Change Data Capture (CDC)**: Debezium jaisa tool DB ka replication log (MySQL binlog, Postgres WAL) padhta hai aur har row change ko event bana ke Kafka mein daalta hai. Ek chhota consumer us event se cache key delete karta hai.

```mermaid
flowchart LR
    App[Any writer: app, script, other service] --> DB[(DB)]
    DB -->|binlog / WAL| CDC[Debezium]
    CDC --> K[Kafka topic: row changes]
    K --> Inv[Invalidator: DEL product:id]
    Inv --> R[(Redis)]
```

- Fayda: DB jo bhi badle, cache saaf hoga. App code mein invalidation bhool jaane ki galti khatam.
- Caveats: **lag** (milliseconds se seconds; is beech stale), **ordering** (ek hi key ke events ek hi Kafka partition mein aane chahiye, isliye key = row id), aur upar wala race poori tarah nahi jaata, kyunki stale set CDC delete ke **baad** bhi aa sakta hai. Isliye CDC + TTL (+ versions jahan zaroori) ek saath. Outbox / CDC ki detail [hld-19](#/topic/hld-19) mein.

::: interview
Consistency ka jawab ek number se do: "Product page pe 1–2 second ki staleness chalegi, toh cache-aside + delete-on-write + 10 min TTL with jitter. Price aur stock checkout ke waqt DB se dobara verify honge, cache se nahi." Interviewer ko yahi chahiye: tumne staleness ko pehchaana, limit kiya, aur jahan correctness zaroori hai wahan cache bypass kiya.
:::

## Failure modes: cache kab DB ko maar deta hai

Cache ka kaam DB ko bachana hai. Par kuch situations mein cache hi DB pe hamla karwa deta hai. Interview mein in chaaron ke naam aur fixes aane chahiye.

### 1. Cache stampede (thundering herd)

Ek **hot key** (homepage ka "trending" data, flash sale product) har second 50,000 baar padhi jaati hai. Uska TTL khatam hua. Agle hi millisecond mein 50,000 requests ko miss milta hai, aur **sab ki sab** DB pe wahi mehengi query chalati hain. DB gir gaya, ya itna slow ki timeouts aur retries ne aur load bana diya.

Fixes:

- **Request coalescing / single-flight**: ek instance ke andar, same key ke liye sirf ek thread DB jaaye, baaki usi result ka wait karein. Neeche Java code yahi karta hai. 20 instances hain toh max 20 DB queries, 50,000 nahi.
- **Distributed lock**: poore cluster mein ek hi loader. Miss pe `SET lock:product:42 <token> NX PX 5000` try karo: jisko lock mila woh DB se laake cache bhare; baaki ya toh thoda ruk ke cache dobara padhein, ya purana value serve karein. Lock pe expiry (`PX`) zaroori hai warna loader crash hua toh lock hamesha ka. Release karte waqt token match karke delete (Lua script), taaki kisi aur ka lock na hate.
- **Serve stale while refreshing**: do TTL rakho. **Soft TTL** (jaise 5 min) ke baad data "stale" maana jaata hai: request ko purana data turant milta hai aur background mein ek refresh chalta hai. **Hard TTL** (jaise 1 ghanta) ke baad hi data sach mein hatta hai. User ko kabhi miss ka wait nahi. Caffeine ka `refreshAfterWrite` yahi karta hai, aur CDN ka `stale-while-revalidate` bhi yahi idea hai ([hld-06](#/topic/hld-06)).
- **Probabilistic early expiration (XFetch)**: expiry se thoda **pehle**, har request ek chhote probability se khud refresh kar deti hai, aur expiry jitni paas, probability utni zyada. Formula ka idea: refresh karo agar `now − delta × beta × ln(random()) ≥ expiry`, jahan `delta` = value recompute karne mein lagne wala time, `beta` ≈ 1 (bada = aur pehle refresh). `ln(random())` negative hai, toh har request ko ek random "advance" milta hai. Result: lagbhag ek hi request expiry se thoda pehle refresh kar deti hai, bina lock ke.
- **Hot keys ko expire hi mat hone do**: background job har few minute mein refresh kare (cache warming), TTL sirf safety ke liye.

### 2. Cache penetration

Requests aisi keys ke liye jo **DB mein bhi nahi hain**: `GET /products/99999999`. Cache miss → DB miss → cache mein kuch nahi daala (kyunki data hi nahi) → agli request phir DB tak. Bug, scraper ya jaan-boojh ke attack, random IDs se DB ko bypass karke maara ja sakta hai.

Fixes:

- **Negative caching**: "not found" ko bhi cache karo, chhote TTL ke saath (`product:99999999 = NULL_MARKER`, TTL 60 s). Chhota isliye ki agar woh ID baad mein ban gayi toh zyada der "nahi hai" na dikhe.
- **Bloom filter**: saari valid IDs ka ek compact probabilistic set memory mein. "Pakka nahi hai" bole toh DB tak jaao hi mat. False positives thode aate hain (woh DB tak jaate hain), false negatives kabhi nahi. Detail [hld-23](#/topic/hld-23) mein.
- **Input validation aur rate limiting**: ID format galat hai toh wahin reject; ek client bahut saare misses kar raha hai toh rate limit ([hld-20](#/topic/hld-20)).

### 3. Cache avalanche

Bahut saari keys **ek saath** chali gayi:

- **Mass expiry**: deploy ke baad ya raat ke batch job ne 10 lakh keys ek hi TTL ke saath load ki. Ek ghante baad sab ek saath expire.
- **Cache cluster down**: Redis node / cluster gira, ya network partition. Hit ratio 99% se 0%: DB pe **100 guna** load.

Fixes:

- **TTL jitter** (upar): expiry time mein phailaav.
- **Gradual warm-up**: naya cache node ya cold start pe pehle hot keys load karo, traffic dheere dheere bhejo.
- **DB ko bachao**: cache-miss path pe circuit breaker aur concurrency limit / rate limit ([hld-21](#/topic/hld-21)). Cache down hai toh kuch requests ko degraded response (default data, "thodi der baad try karo") dena DB ko marne dene se behtar hai.
- **Highly available cache**: replicas, multi-AZ, Redis Cluster / Sentinel automatic failover. Ek node gira toh sirf uske keys ka hissa miss ho.

### 4. Hot keys aur big keys

**Hot key**: ek single key pe itna traffic ki woh jis Redis node pe hai, woh node CPU ya network pe saturate ho jaaye. Cricket match ka live score, celebrity ka profile, Big Billion Days ka iPhone. Sharding ([hld-11](#/topic/hld-11), [hld-12](#/topic/hld-12)) madad nahi karti, kyunki ek key hamesha ek hi shard pe hai.

- **L1 local cache**: hot key ko har app instance mein 1–5 second ke liye rakho. Redis tak jaane wali requests 1000x kam.
- **Key replication**: same value N copies mein: `score:match42#0` se `score:match42#9`. Read random suffix se (alag shards pe jaayengi), write sab copies pe.
- **Read replicas** us shard ke liye, aur hot keys ka monitoring (Redis mein `redis-cli --hotkeys` LFU policy ke saath kaam karta hai, ya proxy / client side metrics).

**Big key**: ek key ki value 10–50 MB, ya ek list / hash mein lakhon elements. Redis commands single-threaded chalte hain, toh ek bade key ka `GET`, `DEL` ya `HGETALL` poore node ko milliseconds se seconds tak block karta hai, aur network pe bhi bhaari. Fixes: data ko chhote keys mein todo (paginate), compress karo, `DEL` ki jagah `UNLINK` (memory background mein free hoti hai), aur poore hash ki jagah sirf zaroori fields padho.

| Problem | Kya hota hai | Main fixes |
|---|---|---|
| Stampede | Ek hot key expire, hazaron misses ek saath DB pe | Single-flight, distributed lock, stale-while-refresh, XFetch, background refresh |
| Penetration | Non-existent keys, har baar DB tak | Negative caching (short TTL), Bloom filter, validation, rate limit |
| Avalanche | Bahut saari keys ek saath expire, ya cache down | TTL jitter, warm-up, circuit breaker on DB path, HA cache |
| Hot key | Ek key ka traffic ek node ko saturate kare | L1 local cache, key replication with suffixes, replicas |
| Big key | Ek bahut badi value node ko block kare | Split, compress, `UNLINK`, partial reads |

## Eviction: memory full hui toh kya hatega?

Cache ki memory limited hai. Bharne pe naya data daalne ke liye kuch hatana padega. Kaunsa? **Eviction policy** decide karti hai.

| Policy | Kya hatata hai | Achha kab | Kamzori |
|---|---|---|---|
| LRU (Least Recently Used) | Jo sabse der se use nahi hua | General purpose, recency matter karti hai | Ek bada scan (ek baar padhe gaye lakhon items) hot data ko bahar kar deta hai |
| LFU (Least Frequently Used) | Jo sabse kam baar use hua | Popularity stable hai (top products) | Purane popular items atak jaate hain, naye items ko jagah nahi; decay chahiye |
| FIFO | Jo sabse pehle aaya | Simple, kam overhead | Hot item bhi purana hone pe nikal jaata hai |
| Random | Koi bhi random | Bahut kam overhead, surprisingly theek | Unlucky evictions |
| TTL-based | Jiski expiry sabse paas | Jab TTL hi importance batata ho | Sirf expiry wali keys pe |

LRU ka classic implementation (HashMap + doubly linked list, O(1) get/put) aur LFU DSA track ke design-style chapter ([dsa-27](#/topic/dsa-27)) mein hai; interview mein "LRU cache implement karo" bahut common coding question hai.

**W-TinyLFU (Caffeine ka algorithm)**: LRU aur LFU dono ki kamzoriyan door karne ki koshish. Ek chhota "window" LRU naye items ko thodi jagah deta hai, aur main area mein koi naya item tabhi aata hai jab uski **frequency** (ek compact count-min sketch se estimate) jis item ko hatana hai usse zyada ho. Frequencies samay ke saath aadhi hoti rehti hain (decay), toh purane popular items hamesha ke liye nahi atakte. Result: real workloads pe hit ratio optimal ke kaafi paas. Isliye Java mein Caffeine default choice hai.

### Redis ki eviction policies

Redis mein `maxmemory` limit aur `maxmemory-policy` set karte hain. Options:

| Policy | Kin keys mein se | Kaise |
|---|---|---|
| `noeviction` | koi nahi | Memory full pe naye writes pe error. Open-source Redis ka default |
| `allkeys-lru` | saari keys | Approximate LRU. Pure cache ke liye common choice |
| `allkeys-lfu` | saari keys | Approximate LFU (frequency + decay) |
| `allkeys-random` | saari keys | Random |
| `volatile-lru` | sirf TTL wali keys | Approximate LRU |
| `volatile-lfu` | sirf TTL wali keys | Approximate LFU |
| `volatile-random` | sirf TTL wali keys | Random |
| `volatile-ttl` | sirf TTL wali keys | Jiski TTL sabse kam bachi |

Do kaam ki baatein:

- **Default `noeviction` cache ke liye galat hai.** Memory bhari toh Redis writes reject karega aur app errors dega. Pure cache ke liye `allkeys-lru` ya `allkeys-lfu` set karo. `volatile-*` tab jab ek hi Redis mein kuch keys hamesha rakhni hain (bina TTL ke) aur baaki cache hai, par aisa mix avoid karna better hai.
- **Redis ka LRU exact nahi hai.** Har key ke liye linked list maintain karna memory mehenga hai, isliye Redis kuch random keys ka **sample** leta hai (`maxmemory-samples`, default 5) aur unme se sabse purani hatata hai (ek chhote candidate pool ke saath). Sample bada = exact LRU ke paas, par CPU zyada. LFU ke liye har key pe ek chhota logarithmic counter rakha jaata hai jo time ke saath decay hota hai.

### Memory sizing aur key design

Kitni memory? **Working set** se socho, poore data se nahi. 10 crore users hain, roz ~20% active, ek profile ~1 KB serialized: 2 crore × 1 KB ≈ **20 GB**. Redis ka per-key overhead (key ka naam, pointers, expiry, metadata; roughly kuch dasiyon se 100 bytes) aur fragmentation jodo, phir headroom: ~30–40 GB plan karo, aur replicas ke saath double. Ise [hld-07](#/topic/hld-07) ke 80/20 rule se cross-check karo.

Key design:

- Readable aur namespaced: `user:42:profile`, `product:42:v3`. Debugging aur pattern-based monitoring aasaan.
- **Schema version prefix**: object ka format badla (naya field) toh `v3:` se `v4:` pe jao. Purane format ki keys TTL se khud mar jaayengi; deserialization errors nahi.
- Value chhoti rakho: sirf zaroori fields, compact serialization (JSON readable hai, Protobuf / Kryo / MessagePack chhote aur tez), bade values compress karo. 1 KB bachaana × 2 crore keys = 20 GB bachaana.
- Granularity soch ke: poora "user + 500 orders" ek key mein mat daalo; ek order badla toh poori badi key invalidate. Chhote, independent keys behtar.

## Redis vs Memcached

| | Memcached | Redis / Valkey |
|---|---|---|
| Data model | Sirf key → blob (string) | Strings, hashes, lists, sets, sorted sets, streams, bitmaps, HyperLogLog, geo |
| Persistence | Basically nahi (pure cache) | RDB snapshots, AOF log (optional) |
| Replication / failover | Built-in nahi (client side ya proxy se) | Replicas, Sentinel, Redis Cluster automatic failover |
| Threading | Multi-threaded | Commands single-threaded (atomic, simple), I/O threads 6.0 se |
| Scaling | Client-side consistent hashing over nodes | Redis Cluster: 16384 hash slots, keys slots mein, slots nodes mein |
| Max value size | Default 1 MB (configurable) | 512 MB tak (practically chhota rakho) |
| Extra features | — | Pub/sub, Lua scripts, transactions (`MULTI`), TTL per key, atomic `INCR`, distributed lock patterns |
| Kab chuno | Simple, bahut high-throughput key-value cache, multi-core ka seedha fayda | Default choice: data structures, persistence, HA, counters, leaderboards, rate limiters |

Aaj zyada tar naye systems Redis (ya Valkey) chunte hain, kyunki ek hi tool se cache, counters, leaderboard (sorted set), rate limiter aur session store sab ho jaata hai. Memcached abhi bhi bahut bade, simple caching fleets mein chalta hai (Facebook ka famous use case). Redis Cluster mein key ka slot `CRC16(key) mod 16384` se tay hota hai, aur `{user42}` jaise hash tags se related keys ek hi slot mein rakhte hain; key distribution ki theory [hld-12](#/topic/hld-12) mein. Data structures ki detail Misc track ke Redis chapter ([misc-05](#/topic/misc-05)) mein.

**Persistence ek paragraph mein**: **RDB** time time pe poore dataset ka snapshot disk pe likhta hai (background `fork` se); restart pe jaldi load hota hai, par last snapshot ke baad ke writes ja sakte hain. **AOF** har write command ko log mein append karta hai; `appendfsync everysec` (common setting) pe crash mein lagbhag 1 second ka data ja sakta hai. Dono saath bhi chal sakte hain. Cache ke liye persistence ka main fayda: restart ke baad **warm** start, cold nahi.

::: warn
**Cache database nahi hai.** Eviction kabhi bhi koi bhi key hata sakta hai, aur failover mein async replication ki wajah se kuch recent writes ja sakte hain. Design aisa ho ki poora cache wipe ho jaaye toh system **sirf slow** ho, galat nahi. Agar kisi data ka source of truth sirf Redis hai (jaise write-behind counters, sessions), toh yeh soch-samajh ke liya gaya faisla hona chahiye, aur uske loss ka business impact pata hona chahiye ([hld-08](#/topic/hld-08)).
:::

## Java aur Spring angle

### Plain Java: TTL cache with single-flight loading

Neeche ek chhota cache-aside helper hai: TTL ke saath, aur ek hi key ke liye ek saath aayi requests mein **sirf ek** loader chalata hai (single-flight). Baaki threads usi `CompletableFuture` ka wait karte hain. Production mein yeh kaam Caffeine (bounded size, W-TinyLFU eviction, `refreshAfterWrite`) better karta hai; yeh code mechanism samajhne ke liye hai.

```java
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;

// Cache-aside helper: TTL per entry + single-flight loading per key.
// Unbounded on purpose (no eviction) to keep the idea small; use Caffeine in production.
final class SingleFlightCache<K, V> {

    private record Entry<V>(CompletableFuture<V> value, long expiresAtNanos) {
        boolean isFresh(long now) {
            return expiresAtNanos - now > 0;
        }
    }

    private final ConcurrentHashMap<K, Entry<V>> map = new ConcurrentHashMap<>();
    private final Function<K, V> loader;   // e.g. a DB call
    private final long ttlNanos;

    SingleFlightCache(Function<K, V> loader, Duration ttl) {
        this.loader = loader;
        this.ttlNanos = ttl.toNanos();
    }

    V get(K key) {
        while (true) {
            long now = System.nanoTime();
            Entry<V> current = map.get(key);
            if (current != null && current.isFresh(now)) {
                try {
                    return current.value().join();          // hit, or wait for the in-flight load
                } catch (CompletionException e) {
                    map.remove(key, current);               // failed load: do not keep it
                    throw e;
                }
            }
            Entry<V> mine = new Entry<>(new CompletableFuture<>(), now + ttlNanos);
            boolean won = (current == null)
                    ? map.putIfAbsent(key, mine) == null
                    : map.replace(key, current, mine);
            if (!won) {
                continue;                                   // another thread started loading; wait on it
            }
            try {
                V value = loader.apply(key);                // only the winner hits the DB
                mine.value().complete(value);
                return value;
            } catch (RuntimeException e) {
                mine.value().completeExceptionally(e);
                map.remove(key, mine);                      // never cache failures
                throw e;
            }
        }
    }

    void invalidate(K key) {                                // call after the DB write
        map.remove(key);
    }

    public static void main(String[] args) {
        AtomicInteger dbCalls = new AtomicInteger();
        SingleFlightCache<Integer, String> cache = new SingleFlightCache<>(id -> {
            dbCalls.incrementAndGet();
            try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return "product-" + id;
        }, Duration.ofMinutes(5));

        try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 1_000; i++) {
                pool.submit(() -> cache.get(42));          // 1,000 concurrent requests, same hot key
            }
        }
        System.out.println("DB calls: " + dbCalls.get()); // prints 1, not 1000
    }
}
```

Teen cheezein dhyan se dekho: (1) jeetne wala thread hi loader chalata hai, baaki `join()` pe wait (stampede fix, ek instance ke andar); (2) failure cache nahi hota, warna ek DB timeout poore TTL tak error dikhata; (3) `invalidate` ko DB write ke **baad** call karo.

### Spring: `@Cacheable` aur `@CacheEvict`

Spring ka cache abstraction yahi pattern annotations se deta hai. Backend Caffeine, Redis ya dono (alag cache managers) ho sakte hain.

```java nocheck
@Service
class ProductService {

    private final ProductRepository repo;

    ProductService(ProductRepository repo) { this.repo = repo; }

    // Cache-aside read: on a miss Spring calls the method and stores the result.
    // sync = true: one caller loads per key per instance (supported by Caffeine and Redis caches).
    @Cacheable(cacheNames = "products", key = "#id", sync = true)
    public ProductDto getProduct(long id) {
        return repo.findById(id).map(ProductDto::from).orElseThrow();
    }

    // Write: update the DB first, then evict (afterInvocation is the default).
    @CacheEvict(cacheNames = "products", key = "#cmd.id()")
    @Transactional
    public void updatePrice(UpdatePriceCommand cmd) {
        repo.updatePrice(cmd.id(), cmd.price());
    }
}
```

```yaml
spring:
  cache:
    type: redis
    redis:
      time-to-live: 10m          # every key gets a TTL
      key-prefix: "v3:"          # bump on schema change
```

Do traps:

- **Self-invocation**: same class ke andar `this.getProduct(id)` call kiya toh cache **bypass** hota hai, kyunki annotations Spring proxy pe kaam karte hain aur andar ka call proxy se nahi guzarta. Detail Spring Boot track ke Caching & @Async chapter mein.
- **`@CacheEvict` aur transaction ka order**: evict transaction commit se **pehle** ho gaya aur beech mein koi reader aaya, toh woh purana (uncommitted se pehle ka) data cache mein daal dega. Evict commit ke baad chahiye: `TransactionAwareCacheManagerProxy` / transaction-aware cache manager, ya `@TransactionalEventListener(phase = AFTER_COMMIT)` se delete.

## Interview angle

Design mein cache ka box banaate hi yeh checklist bolo. Har point ek line ka:

1. **Kya cache kar rahe ho**: key (`product:{id}`), value (DTO, sirf zaroori fields), granularity.
2. **Kahan**: Redis (L2), aur hot keys ke liye L1 Caffeine chhote TTL ke saath.
3. **Pattern**: cache-aside, write pe DB update phir delete.
4. **TTL + jitter**: kitna aur kyun (staleness tolerance).
5. **Invalidation aur consistency**: delete-on-write, TTL backstop, zaroori ho toh versions ya CDC; jahan strong consistency chahiye (checkout) wahan DB.
6. **Failure**: cache down → DB pe circuit breaker / rate limit, degraded response; stampede ke liye single-flight / stale-while-refresh.
7. **Sizing**: working set × size, eviction `allkeys-lru` / `allkeys-lfu`.
8. **Metrics**: hit ratio, latency, evictions, memory, hot keys.

Common follow-ups aur short jawab:

- **"DB update hua par user ko purana data dikh raha hai?"** → Delete-on-write (DB ke baad), TTL backstop, race ke liye delayed double delete ya versioned set; aur batao kitni staleness acceptable hai.
- **"Redis cluster down ho gaya toh?"** → App DB se chalega, par DB 100x load nahi le sakta: circuit breaker / concurrency limit, sirf critical paths DB tak, baaki degraded; Redis multi-AZ replicas with automatic failover.
- **"Ek celebrity ka profile hot key ban gaya?"** → L1 local cache 1–5 s, key replication with random suffix, us shard ke replicas.
- **"Likes / views count?"** → Redis `INCR` (atomic), har few seconds batch flush to DB (write-behind); thoda loss acceptable bolo.
- **"Cache warm kaise karoge launch pe?"** → Top N keys (analytics se) pehle load, traffic gradually.
- **"Session store Redis mein?"** → Haan, TTL = session timeout, replicas ke saath; loss = users ko dobara login (acceptable ya nahi, business se poochho).

::: interview
Cache ke baare mein senior signal: tum khud bolo ki **cache kya break kar sakta hai**. "Cache lagaya toh teen risks aate hain: stale reads (delete-on-write + TTL se limit), stampede on hot keys (single-flight + stale-while-refresh), aur cache failure pe DB overload (circuit breaker + HA Redis). Hit ratio target 95%+, toh DB ko sirf 5% traffic ke liye size karenge, aur isi wajah se cache down hona critical incident hai." Ek paragraph, aur interviewer ke aadhe follow-ups pehle hi answer ho gaye.
:::

## Quick recap

- Cache = mehenge, baar baar maange jaane wale data ki tez copy. Bada fayda DB load: hit ratio 90% → 99% = DB load 10x kam.
- Read-heavy, compute-heavy, staleness-tolerant data cache karo. Strong consistency wala decision data (balance, final inventory) DB se.
- Layers: client, CDN, gateway, in-process (Caffeine: tez par har instance alag), distributed (Redis / Valkey / Memcached: shared, ek network hop). L1 + L2 ke saath pub/sub invalidation + chhota L1 TTL.
- Patterns: **cache-aside** default; read-through (loader cache mein); write-through (sync, fresh); write-behind (fast, loss risk: sirf counters); write-around.
- Write pe **pehle DB, phir cache delete** (update nahi). Har key pe TTL + jitter.
- Cache-aside race (slow reader stale set karta hai): TTL backstop, delayed double delete, versioned set, leases. CDC (Debezium → Kafka → delete) har writer ko cover karta hai, lag ke saath.
- Failure modes: **stampede** (single-flight, lock `SET NX PX`, stale-while-refresh, XFetch), **penetration** (negative cache, Bloom filter), **avalanche** (jitter, warm-up, circuit breaker, HA), **hot key** (L1, key replicas), **big key** (split, `UNLINK`).
- Eviction: LRU, LFU, FIFO, random, TTL; Caffeine ka W-TinyLFU. Redis default `noeviction` cache ke liye galat; `allkeys-lru` / `allkeys-lfu`. Redis LRU sampling se approximate.
- Redis vs Memcached: Redis = data structures, persistence, HA, cluster slots; Memcached = simple, multi-threaded blob cache. Cache database nahi hai.

::: card
@q Cache-aside pattern kya hai? Read aur write path batao.
@a Application khud cache aur DB dono se baat karta hai. Read: cache check; hit toh return; miss toh DB se padho, cache mein TTL ke saath set karo, return. Write: pehle DB update, phir cache key delete (update nahi). Fayde: sirf maanga gaya data cache hota hai, cache down ho toh bhi DB se chalta hai. Nuksaan: cold misses, har write path pe invalidation yaad rakhna, aur rare race conditions.
:::

::: card
@q Hit ratio ka DB load pe kya asar hota hai?
@a DB load = total requests × miss ratio. 1 lakh RPS pe 90% hit ratio = 10,000 DB queries/s, 99% = 1,000/s, yaani 10 guna kam. Latency bhi behtar hoti hai (effective latency = hit% × cache time + miss% × (cache + DB time)). Ulta matlab: 99% hit ratio wala DB sirf 1% load ke liye sized hai, toh cache girna = DB pe 100x load.
:::

::: card
@q Write ke baad cache update karna better hai ya delete?
@a Delete. (1) Do concurrent writers ke cache sets network mein ulte order mein pahunch sakte hain: DB mein final 200, cache mein 100, TTL tak galat. Delete idempotent hai, kisi bhi order mein result "key gayab". (2) Update har write pe value banata hai chahe koi padhe ya na padhe; delete lazy hai, agla reader hi bharega. Aur order: pehle DB, phir delete; ulta karoge toh beech ka reader purana value wapas bhar dega.
:::

::: card
@q "DB update phir cache delete" ke baad bhi stale data kaise aa sakta hai? Fix?
@a Race: reader ko miss mila, usne DB se v1 padha aur slow ho gaya; isi beech writer ne v2 likha aur key delete ki (jo thi hi nahi); phir reader ne v1 cache mein set kar diya. Ab TTL tak stale. Fixes: TTL backstop (staleness bounded), delayed double delete (500 ms – 1 s baad dobara delete), versioned values ke saath compare-and-set (Lua), ya leases (Facebook memcache: delete ke baad purana lease token wala set reject).
:::

::: card
@q Read-through, write-through, write-behind aur write-around mein kya fark hai?
@a Read-through: miss pe cache layer khud DB se load karti hai (loader function), app sirf cache se baat karta hai. Write-through: write cache layer se, wo synchronously DB aur cache dono update karti hai; reads fresh, write latency zyada. Write-behind: write sirf cache mein, DB mein async batch flush; super fast, par crash pe data loss, sirf counters/analytics ke liye. Write-around: write sirf DB mein, cache read pe hi bharta hai; write-once read-rarely data ke liye.
:::

::: card
@q Cache stampede kya hai aur kaise rokoge?
@a Hot key expire hui aur hazaron requests ko ek saath miss mila, sab DB pe wahi mehengi query chalati hain. Fixes: single-flight (ek instance mein ek hi loader, baaki wait), distributed lock (`SET lock:key token NX PX 5000`, sirf lock wala load kare, baaki stale ya retry), soft TTL ke baad stale data serve karke background refresh, probabilistic early expiration (XFetch), aur sabse hot keys ka background refresh taaki wo expire hi na hon.
:::

::: card
@q Cache penetration aur uske fixes?
@a Aisi keys ki requests jo DB mein bhi nahi hain: cache miss, DB miss, kuch cache nahi hota, toh har request DB tak (bug ya attack). Fixes: negative caching ("not found" marker chhote TTL ke saath), valid IDs ka Bloom filter (pakka nahi hai toh DB tak mat jao; false positive chalte hain, false negative nahi), input validation aur per-client rate limiting.
:::

::: card
@q Cache avalanche kya hai?
@a Bahut saari keys ek saath gayab: ek hi TTL ke saath load hui keys ek saath expire hui, ya poora cache node/cluster down. Hit ratio achanak gir jaata hai aur DB pe 10–100x load. Fixes: TTL jitter, gradual warm-up, DB path pe circuit breaker / concurrency limit aur degraded responses, highly available cache (replicas, multi-AZ, automatic failover).
:::

::: card
@q Hot key problem kaise solve karoge?
@a Ek key pe itna traffic ki uska Redis node saturate (live score, celebrity profile). Sharding madad nahi karti kyunki ek key ek hi shard pe hai. Fixes: app instances mein L1 local cache 1–5 s ke liye; key ko N copies mein replicate karo (`key#0..#9`) aur random suffix se padho, write sab pe; us shard ke read replicas; hot keys ko monitor karo.
:::

::: card
@q In-process cache (Caffeine) aur distributed cache (Redis) mein trade-off?
@a In-process: nanoseconds, na network na serialization, par har instance ki alag copy (inconsistent updates), heap/GC pressure, aur deploy pe khaali. Distributed: saare instances share karte hain, ek jagah invalidate, bada size; par har read pe ~0.5 ms network hop aur serialization, aur ek aur system chalana. Common combo: L1 Caffeine chhote TTL ke saath + L2 Redis, invalidation pub/sub se.
:::

::: card
@q Two-level cache (L1 + L2) mein L1 ko consistent kaise rakhoge?
@a Write ke baad DB update, Redis (L2) se key delete, aur ek invalidation message (Redis pub/sub ya Kafka) publish karo jise har instance sunta hai aur apne L1 se key hata deta hai. Pub/sub at-most-once hai, isliye L1 ka TTL chhota rakho (10–30 s) taaki message miss hone pe bhi staleness bounded rahe. Redis 6+ ka client-side caching (tracking) bhi yahi kaam server ki madad se karta hai.
:::

::: card
@q LRU aur LFU eviction mein kya fark hai? W-TinyLFU kya karta hai?
@a LRU sabse der se use na hue item ko hatata hai: recency ke liye achha, par ek bada one-time scan hot data ko bahar kar deta hai. LFU sabse kam baar use hue ko hatata hai: stable popularity ke liye achha, par purane popular items atak jaate hain (decay chahiye). W-TinyLFU (Caffeine): chhota LRU window naye items ke liye, aur main area mein admission tabhi jab naye item ki estimated frequency (count-min sketch, decay ke saath) victim se zyada ho; real workloads pe near-optimal hit ratio.
:::

::: card
@q Redis ki maxmemory-policy kaunsi rakhoge aur kyun? Redis ka LRU exact hai?
@a Open-source Redis ka default `noeviction` hai: memory full pe writes error dete hain, jo cache ke liye galat hai. Pure cache ke liye `allkeys-lru` ya `allkeys-lfu`. `volatile-*` policies sirf TTL wali keys mein se hatati hain (mixed use ke liye). Redis ka LRU approximate hai: wo `maxmemory-samples` (default 5) random keys sample karke unme se sabse purani hatata hai; LFU ke liye per-key logarithmic counter with decay.
:::

::: card
@q Redis vs Memcached: kab kaunsa?
@a Memcached: simple key → blob, multi-threaded, no persistence, no built-in replication, client-side consistent hashing; bahut high-throughput plain caching. Redis/Valkey: rich data structures (hash, list, set, sorted set, streams), persistence (RDB/AOF), replicas + automatic failover, Redis Cluster (16384 hash slots), Lua, atomic INCR, pub/sub. Default Redis, kyunki cache + counters + leaderboard + rate limiter + sessions ek hi tool se.
:::

::: card
@q TTL kyun zaroori hai aur jitter kyun lagate hain?
@a TTL har galti ka safety net hai: delete miss hua, race hua ya bug, data max TTL tak hi stale rahega. Bina TTL ki key hamesha ke liye galat reh sakti hai. Jitter (TTL + random seconds) isliye ki ek saath load hui keys ek hi pal mein expire na hon; warna ek saath lakhon misses DB pe (avalanche / stampede).
:::

::: card
@q CDC-based cache invalidation kya hai, aur uski limitations?
@a Debezium jaisa tool DB ka binlog/WAL padh ke har row change ko Kafka event banata hai; ek consumer us event se cache key delete karta hai. Fayda: koi bhi writer (doosri service, admin script, bulk job) DB badle, cache saaf hoga; app code pe depend nahi. Limitations: lag (ms se seconds), per-key ordering ke liye key-based partitioning chahiye, aur slow reader wala stale-set race poori tarah nahi jaata; isliye TTL aur zaroorat ho toh versions saath rakho.
:::

::: card
@q Cache cluster down ho jaaye toh system ka kya hoga? Design kaise karoge?
@a Cache-aside mein app DB pe fallback karega, par 95–99% hit ratio wala DB itna load nahi le sakta. Isliye: miss path pe circuit breaker aur concurrency/rate limits, non-critical features ke liye degraded responses, cache ko multi-AZ replicas aur automatic failover ke saath chalao, aur recovery pe gradual warm-up. Principle: cache wipe hone pe system slow ho, galat ya down nahi.
:::

::: card
@q Spring @Cacheable ke saath common pitfalls kya hain?
@a (1) Self-invocation: same class ke andar `this.method()` call proxy bypass karta hai, toh cache lagta hi nahi. (2) `@CacheEvict` transaction commit se pehle ho gaya toh beech ka reader purana data wapas bhar deta hai; evict after commit karo (transaction-aware cache manager ya AFTER_COMMIT event). (3) TTL set karna bhoolna (Redis cache manager pe `time-to-live`). (4) Stampede ke liye `sync = true`, jo sirf ek instance ke andar ek loader guarantee karta hai.
:::

::: card
@q Cache memory kitni chahiye, kaise estimate karoge?
@a Poore data se nahi, working set se: active entities × serialized size. Jaise 2 crore daily active users × 1 KB profile ≈ 20 GB. Phir per-key overhead (key name, metadata, expiry) aur fragmentation jodo, headroom rakho (~30–40 GB), aur replicas ke liye double. Value chhoti rakho: sirf zaroori fields, compact serialization (Protobuf/MessagePack), bade values compress, aur key mein schema version prefix.
:::

::: quiz
@q 1 lakh requests/second, cache hit ratio 90% se 99% ho gaya. DB pe requests/second kitni hui?
@options
- 10,000 se 9,000
- 10,000 se 1,000
- 90,000 se 99,000
- Koi farak nahi, sirf latency badli
@answer 2
@explain DB sirf misses dekhta hai: 10% of 1 lakh = 10,000, aur 1% = 1,000. Hit ratio ka ek-ek percent DB load mein bahut bada farak daalta hai.
:::

::: quiz
@q Cache-aside mein write ke liye sahi order kya hai?
@options
- Pehle cache delete, phir DB update
- Pehle DB update, phir cache mein naya value set
- Pehle DB update, phir cache delete
- Sirf cache update, DB baad mein
@answer 3
@explain Pehle delete karoge toh DB update se pehle aaya reader purana value wapas cache mein bhar dega. Update-on-write concurrent writers ke saath out-of-order sets ka risk laata hai. DB update phir delete sabse safe default hai (TTL backstop ke saath).
:::

::: quiz
@q Kaunsa pattern crash pe data loss ka sabse zyada risk rakhta hai?
@options
- Cache-aside
- Write-through
- Write-behind (write-back)
- Write-around
@answer 3
@explain Write-behind mein write sirf cache mein hota hai aur DB mein baad mein batch flush. Flush se pehle cache node gira toh woh writes gaye. Isliye sirf counters, likes, analytics jaisa data, jahan thoda loss chalta hai.
:::

::: quiz
@q Ek scraper random product IDs maang raha hai jo exist hi nahi karti. Har request DB tak ja rahi hai. Is problem ka naam aur sabse seedha fix?
@options
- Cache stampede; distributed lock
- Cache penetration; negative caching chhote TTL ke saath (aur Bloom filter)
- Cache avalanche; TTL jitter
- Hot key; key replication
@answer 2
@explain Non-existent keys cache mein kabhi nahi aati, toh har baar DB. "Not found" ko bhi chhote TTL ke saath cache karo, valid IDs ka Bloom filter rakho, aur us client ko rate limit karo.
:::

::: quiz
@q Raat 2 baje ek batch job ne 10 lakh keys TTL = 3600 s ke saath load ki. 3 baje DB CPU 100% ho gaya. Sabse sahi preventive fix?
@options
- TTL badha ke 7200 kar do
- TTL mein random jitter jodo, taaki expiry phail jaaye
- Cache hata do
- Eviction policy `noeviction` kar do
@answer 2
@explain Sab keys ek saath expire hui (avalanche). TTL badhane se problem sirf ek ghanta aage khisak jaati hai. Jitter se expiry time phail jaata hai aur misses DB pe dheere dheere aate hain.
:::

::: quiz
@q Open-source Redis ka default `maxmemory-policy` kya hai, aur pure cache ke liye kya rakhoge?
@options
- `allkeys-lru` default; wahi theek hai
- `noeviction` default; cache ke liye `allkeys-lru` ya `allkeys-lfu`
- `volatile-ttl` default; `noeviction` rakho
- `allkeys-random` default; `volatile-lru` rakho
@answer 2
@explain `noeviction` mein memory full hone pe writes error dete hain, jo cache ke liye galat hai. Pure cache ke liye `allkeys-lru` ya `allkeys-lfu` set karo.
:::

::: quiz
@q Cache-aside mein "DB update phir delete" ke baad bhi stale value aa gayi. Kaunsa scenario iska kaaran ho sakta hai?
@options
- Writer ne delete do baar kiya
- Ek slow reader ne write se pehle DB se purana value padha aur delete ke baad cache mein set kar diya
- TTL bahut chhota tha
- Redis single-threaded hai
@answer 2
@explain Reader ka "DB read → cache set" writer ke "DB write → delete" ke beech phail gaya. Fixes: TTL backstop, delayed double delete, versioned compare-and-set, ya leases.
:::

::: quiz
@q Live cricket score ki key pe itna traffic hai ki uska Redis shard 100% CPU pe hai. Sabse effective fix?
@options
- Aur shards jodo
- App instances mein 1–2 second ka L1 local cache, aur key ki kai copies random suffix ke saath
- TTL hata do
- Write-behind pattern
@answer 2
@explain Ek key hamesha ek hi shard pe hoti hai, toh shards badhane se kuch nahi hota. L1 local cache se zyada tar reads Redis tak jaati hi nahi, aur key replicas load ko kai shards mein baant dete hain.
:::

::: quiz
@q 1,000 threads ek saath same expired key maangte hain. Single-flight loading ke saath ek app instance DB pe kitni queries karega?
@options
- 1,000
- 500
- 1
- 0, kyunki stale value return hogi
@answer 3
@explain Single-flight mein pehla thread loader chalata hai aur baaki usi in-flight result (future) ka wait karte hain. Poore cluster mein ek hi query chahiye toh distributed lock ya stale-while-refresh.
:::

::: quiz
@q Redis vs Memcached: kaunsa statement sahi hai?
@options
- Memcached sorted sets aur persistence support karta hai
- Redis commands multi-threaded chalte hain, Memcached single-threaded hai
- Redis persistence (RDB/AOF), replicas aur cluster hash slots deta hai; Memcached simple multi-threaded blob cache hai
- Dono mein koi farak nahi
@answer 3
@explain Memcached sirf key → blob hai, multi-threaded, bina persistence aur built-in replication ke. Redis rich data structures, RDB/AOF persistence, replicas, automatic failover aur Redis Cluster ke 16384 hash slots deta hai, aur uske commands single-threaded chalte hain (I/O threads alag).
:::
