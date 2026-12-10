# Back-of-the-envelope estimation

"Design WhatsApp" sunte hi pehla sawaal hona chahiye: **kitna bada?** 10 hazaar users ka chat app ek Spring Boot service aur ek Postgres pe chal jaayega. 50 crore users ka chat app ek alag hi jaanwar hai: sharded storage, gateway tier, Kafka, multi-region. Dono ka "design" same box-diagram se shuru hota hai, par sahi boxes chunne ke liye tumhe numbers chahiye. Isi ko **back-of-the-envelope estimation** kehte hain: lifafe ke peeche, 3–5 minute mein, rough calculation jo batati hai ki system kitna bada hai aur kahan tootega.

Ye chapter tumhe ek toolkit deta hai: units aur conversions (lakh/crore ke saath), latency aur capacity ke ballpark numbers, ek step-by-step method, aur 5 poore worked examples. [hld-04](#/topic/hld-04) mein Little's Law, percentiles aur availability ka math ho chuka hai; yahan unhe use karenge, dobara nahi padhayenge. Saare reference numbers **System design numbers** cheat sheet (Cheat sheets section) mein bhi hain.

## Estimation interview mein kyun?

Interviewer ko tumhara 1,157.4 QPS wala answer nahi chahiye. Use ye dekhna hai ki **numbers tumhare design decisions ko drive karte hain ya nahi**. Har estimate ke baad ek "isliye" aana chahiye:

| Number | Jo decision badalta hai |
|---|---|
| Write QPS | Ek DB primary kaafi hai, ya sharding / LSM store / queue buffering chahiye |
| Read QPS aur read:write ratio | Cache aur read replicas ki zaroorat, kitne app servers |
| Storage (per year, replication ke saath) | Ek machine, sharded cluster, ya object storage |
| Bandwidth (egress) | CDN chahiye ya nahi, network cost |
| Hot data ka size | Cache memory kitni, Redis cluster kitna bada |
| Concurrent connections | Gateway tier kitne servers ka |
| Peak vs average | Autoscaling kaafi hai ya pre-scaling chahiye |

::: interview
Estimation ka time budget **3–5 minute** hai (45 minute ke round mein). Sirf wahi numbers nikaalo jo design pe asar daalte hain. Kuch interviewers seedha bolte hain "numbers skip karo, design pe aao": tab assumptions ek line mein bolo aur aage badho. Aur kabhi kabhi estimate deep dive ke beech mein karna better hai ("is cache mein kitna data aayega? chalo nikaalte hain"), shuru mein nahi.
:::

### Mindset: precision nahi, order of magnitude

- **Aggressively round karo.** 86,400 seconds/day → 10^5. 1,157 QPS → "~1K". 3.65 TB → "~4 TB". Tumhe ye jaanna hai ki answer 1K hai ya 100K, 1,157 ya 1,200 nahi.
- **Assumptions bolo aur likho.** "Main 50 crore DAU maan raha hoon, har user 40 messages/day." Interviewer number badalna chahe toh badal dega; tumhara method same rahega.
- **Units har step pe likho.** Galtiyan wahi hoti hain jahan unit gayab hoti hai (bits ya bytes? per day ya per second?).
- **Result ko decision mein badlo.** "4 PB per year, toh ek machine ka sawaal hi nahi: sharded store." Bina conclusion ke estimate bekaar hai.

Ek ballpark 2–3× galat ho toh bhi chalega; 100× galat ho toh design galat banega. Isliye ganit ke saath **sanity check** bhi (neeche).

## Toolkit 1: data units aur powers of two

| Power of 2 | Approx | Power of 10 | Unit |
|---|---|---|---|
| 2^10 | ~1 thousand | 10^3 | KB |
| 2^20 | ~1 million | 10^6 | MB |
| 2^30 | ~1 billion | 10^9 | GB |
| 2^40 | ~1 trillion | 10^12 | TB |
| 2^50 | ~1 quadrillion | 10^15 | PB |
| 2^60 | ~1 quintillion | 10^18 | EB |

Trick: **2^10 ≈ 10^3**, toh har "10 power of 2" = "3 zeros". 2^32 = 2^2 × 2^30 ≈ 4 billion (IPv4 addresses, Java `int` ka range).

Do cheezein jo confusion karti hain:

- **KB vs KiB**: strictly 1 KB = 1,000 bytes aur 1 KiB = 1,024 bytes. Estimation mein fark ignore karo (TB level pe bhi ~10%). Hum sab kuch base 10 mein karenge.
- **Bits vs bytes**: network **bits** mein bolta hai (Mbps, Gbps), storage **bytes** mein (MB, GB). 1 byte = 8 bits. **1 Gbps ≈ 125 MB/s**, 10 Gbps ≈ 1.25 GB/s. Ye ek factor of 8 ki galti estimation ki sabse common galti hai.

## Toolkit 2: time conversions

| Quantity | Exact | Estimation mein |
|---|---|---|
| Seconds per day | 86,400 | **10^5** (1 lakh) |
| Seconds per month | ~2.6 million | 2.5 × 10^6 |
| Seconds per year | ~31.5 million | 3 × 10^7 |
| Minutes per day | 1,440 | ~1,500 |

Isse QPS ke shortcuts nikalte hain:

| Per day | Per second (avg) |
|---|---|
| 10 lakh (1 million) | ~12, bolo "~10" |
| 1 crore (10 million) | ~100 |
| 10 crore (100 million) | ~1,000 |
| 100 crore (1 billion) | ~10,000 |
| 1,000 crore (10 billion) | ~100,000 |

**Formula: per-second = per-day / 10^5.** 10^5 thoda zyada hai (86,400 se ~15%), toh tumhara QPS thoda kam aayega. Peak factor (neeche) us gap ko waise bhi dhak leta hai.

## Toolkit 3: lakh aur crore ko million aur billion mein

Tum shayad "crore" mein sochte ho aur interviewer "million" mein. Conversion pakka karo, kyunki yahan 10× ki galti bahut aasaan hai:

| Indian | Digits | International | Power |
|---|---|---|---|
| 1 hazaar | 1,000 | 1 thousand | 10^3 |
| 1 lakh | 1,00,000 | 100 thousand | 10^5 |
| 10 lakh | 10,00,000 | **1 million** | 10^6 |
| 1 crore | 1,00,00,000 | **10 million** | 10^7 |
| 10 crore | | 100 million | 10^8 |
| 100 crore (1 arab) | | **1 billion** | 10^9 |
| 1 lakh crore | | 1 trillion | 10^12 |

Do mnemonics:

- **1 din ≈ 1 lakh seconds.** Toh "per day" ko "per second" banana = lakh se divide karna. 1 crore requests/day = 1 crore / 1 lakh = **100 QPS**. Dimag mein turant ho jaata hai.
- **1 million = 10 lakh, 1 billion = 100 crore.** "India mein 50 crore smartphone users" = 500 million.

Real-life anchor, Indian scale: 2025 ke beech tak UPI har mahine ~2,000 crore (20 billion) transactions cross kar chuka tha. 20 billion / 2.5 × 10^6 seconds ≈ **8,000 transactions per second average**, aur peak (salary day, festive sale ki raat) usse kai guna. Ek sentence mein tumne ek national payment system ka scale samajh liya; yahi is skill ka power hai.

## Toolkit 4: typical sizes

| Cheez | Size (rough) |
|---|---|
| `int` / `long` / `double` | 4 / 8 / 8 bytes |
| Timestamp (epoch millis) | 8 bytes |
| UUID | 16 bytes binary, 36 bytes as text |
| IPv4 / IPv6 | 4 / 16 bytes |
| Lat/long pair (two doubles) | 16 bytes |
| Chat message row (text + ids + timestamps) | ~100–300 bytes |
| Tweet-like post with metadata | ~0.5–1 KB |
| User profile row | ~1 KB |
| Compressed phone photo | ~200 KB – 2 MB |
| Thumbnail | ~10–50 KB |
| 1 minute audio (voice note, compressed) | ~0.1–0.5 MB |
| 1080p video stream (~5 Mbps) | ~40 MB per minute |
| 4K video stream (~15–25 Mbps) | ~150 MB per minute |

Video ka math khud nikaalna seekho, kyunki bitrate badalta rehta hai: **MB per minute = Mbps × 60 / 8**. 5 Mbps × 60 / 8 = 37.5 ≈ 40 MB per minute. Ye numbers codec (H.264, VP9, AV1) aur content ke hisaab se 2× tak upar neeche hote hain; interview mein "~5 Mbps for 1080p" bolna kaafi hai.

::: tip
Row size estimate karte waqt sirf columns mat jodo. Indexes, row headers, padding aur metadata milake actual disk usage aksar **1.5–2×** ho jaata hai. Ek line bolo: "200 bytes ka row, overhead ke saath ~300–400 bytes maan lete hain."
:::

## Latency numbers jo har engineer ko pata hone chahiye

Jeff Dean ki famous list ka modern version, **orders of magnitude** mein. Exact number hardware pe depend karta hai; ratio yaad rakho.

| Operation | Approx | Lesson |
|---|---|---|
| L1 cache reference | ~1 ns | CPU ke andar sab kuch nanoseconds mein |
| L2 cache reference | ~4 ns | |
| Main memory (RAM) reference | ~100 ns | RAM ≈ 100× L1. Cache-friendly data structures (arrays) isliye fast |
| Read 1 MB sequentially from RAM | ~10–50 µs | Sequential reads bahut tez |
| NVMe SSD random read (4 KB) | ~20–100 µs | SSD ≈ 1000× RAM. Isliye hot data RAM (Redis) mein |
| Read 1 MB sequentially from NVMe SSD | ~0.2–1 ms | |
| Round trip within same datacenter / AZ | ~0.1–0.5 ms | Ek network hop sasta hai, par 50 sequential hops nahi |
| Round trip across AZs (same region) | ~1–2 ms | Multi-AZ sync replication affordable hai |
| Indexed DB point lookup (hot data, incl. network) | ~1–5 ms | Ek request mein 10 sequential DB calls = 10–50 ms |
| HDD seek | ~5–10 ms | HDD pe random IO se bacho |
| Send 1 MB over 1 Gbps link | ~10 ms | Badi payloads network pe mehengi |
| Mumbai ↔ Singapore RTT | ~50–70 ms | |
| Mumbai ↔ Europe RTT | ~100–150 ms | |
| Mumbai ↔ US East RTT | ~180–250 ms | Cross-region call request path mein mat daalo |

Is table ke teen practical lessons:

1. **Memory ≫ SSD ≫ network ≫ cross-region.** Har level pe ~10–1000× ka jump. Isliye caching, CDN, aur "data user ke paas" wale saare patterns.
2. **Sequential calls jodte hain.** Ek API jo 8 services ko ek ke baad ek call kare, har ek 5 ms, toh 40 ms sirf waiting. Parallel calls ya fewer hops.
3. **Speed of light negotiable nahi.** Fibre mein light ~5 µs per km (one way). Mumbai se US East ka minimum RTT physics se hi ~150 ms+ hai. Global users ke liye multi-region ya CDN hi raasta hai.

## Capacity ballparks

Ye **planning ke rough numbers** hain, benchmark nahi. Interview mein hamesha bolo "assume karte hain ki...".

| Component | Rough capacity per node | Kab yaad aata hai |
|---|---|---|
| Stateless app server (8–16 vCPU, Spring Boot / Go) | ~1K–10K req/s typical API (DB/cache calls ke saath) | Kitne app servers |
| Concurrent WebSocket connections per server | ~10K–100K+ tuning ke saath ([hld-03](#/topic/hld-03)) | Gateway tier size |
| PostgreSQL / MySQL single primary | ~10K–50K simple reads/s (hot data), ~1K–10K writes/s | Sharding kab |
| Redis single instance | ~100K ops/s (pipelining se zyada) | Cache cluster size |
| Kafka broker | ~100 MB/s – 1 GB/s | Event pipeline |
| Object store (S3-like) | Storage practically unlimited; S3 per prefix ~3,500 writes/s, ~5,500 reads/s | Media, backups |
| Network interface (cloud VM) | 10–25 Gbps typical, bade instances pe 100+ Gbps | Bandwidth-heavy services |
| Single machine storage (comfortable) | Few TB (NVMe) | Data ek node pe fit hoga? |

::: warn
In numbers ko "guarantee" ki tarah mat bolo. "Postgres 50K QPS karta hai" galat statement hai; "simple indexed reads, hot data, achhe hardware pe ~10K–50K QPS tak ja sakta hai, main 10K maan ke chalta hoon" sahi hai. Conservative number lo: design mein headroom apne aap aa jaata hai.
:::

## Method: step by step

```mermaid
flowchart LR
    A[DAU] --> B[Daily requests]
    B --> C[Avg QPS]
    C --> D[Peak QPS]
    D --> E[Servers]
    B --> F[Storage per day]
    F --> G["Storage per year x RF"]
    C --> H[Bandwidth]
    B --> I[Cache memory]
```

**Step 1: Users.** DAU (daily active users) se shuru karo. MAU diya ho toh DAU usually MAU ka 20–50% (social apps zyada, utility apps kam). Concurrent users DAU se bahut kam hote hain (neeche).

**Step 2: Daily requests.** DAU × actions per user per day. Reads aur writes **alag alag** nikaalo: "har user din mein 2 post karta hai aur 100 posts dekhta hai."

**Step 3: Average QPS.** Daily requests / 10^5.

**Step 4: Peak QPS.** Traffic din bhar barabar nahi aata.

| Situation | Peak / average |
|---|---|
| Normal daily cycle (raat ko kam, shaam ko zyada) | ~2–3× |
| Single-country app (saare users ek timezone mein) | ~3–5× |
| Events: IPL final, Big Billion Days ki aadhi raat, New Year ke 12 baje | ~5–10× ya usse bhi zyada, kuch minutes ke liye |

Events ke liye autoscaling kaafi nahi hota, pre-scaling chahiye ([hld-04](#/topic/hld-04)). Example: 2023 IPL final ke time JioCinema ne ~3 crore (30 million) concurrent viewers report kiye the. Agar average bitrate ~2 Mbps maano toh 3 crore × 2 Mbps = 6 crore Mbps = **~60 Tbps** egress, ek hi match ke kuch ghanton ke liye. Ye number "CDN chahiye ya nahi" ka sawaal hi khatam kar deta hai.

**Step 5: Read:write ratio.** Social feeds 100:1 se 1000:1 tak read-heavy. Chat roughly 1:1 (har message ek baar likha, ek-do baar padha). Location tracking, logging, metrics write-heavy. Ratio batata hai ki optimisation reads (cache, replicas, CDN) pe karni hai ya writes (LSM store, batching, queue) pe.

**Step 6: Storage.**

**Storage = writes per day × size per write × retention days × replication factor (× overhead)**

- Replication factor usually 3 (DB replicas, Cassandra RF=3). Object stores (S3) durability khud sambhalte hain; wahan logical size pe plan karo, redundancy unke bill mein hai.
- Retention poochho ya assume karo: "5 saal", "hamesha", "30 din".
- Media aur metadata **alag** gino. Metadata DB mein, media object storage mein. Dono ke numbers mein 1000× ka fark aksar hota hai.

**Step 7: Bandwidth.** Ingress = write QPS × request size. Egress = read QPS × response size. Phir bytes ko bits mein (× 8) jab network capacity se compare karo.

**Step 8: Cache memory.** **80/20 rule**: ~20% data se ~80% traffic aata hai. Ek simple formula: daily read requests × 20% × object size. Ye usually over-estimate hai (ek hi hot item baar baar padha jaata hai), jo cache sizing ke liye theek hai. Ya hot set seedha gino: "top 1 crore URLs × 500 bytes = 5 GB".

**Step 9: Servers.** Peak QPS / per-server capacity, phir **30–50% headroom** (ek AZ gira, deploy chal raha hai, spike aaya). Concurrency chahiye toh Little's Law: in-flight requests = QPS × latency ([hld-04](#/topic/hld-04)).

### Concurrent users: DAU nahi

Connections, video streams aur gateways ke liye **concurrent** number chahiye, DAU nahi. Do tareeke:

1. **Fraction assume karo**: peak pe DAU ka ~10–20% online.
2. **Little's Law**: concurrent = (total session-minutes per day) / (minutes per day). 10 crore users × 40 minute = 400 crore minutes/day. 400 crore / 1,440 ≈ **~28 lakh average concurrent**, peak ~3× ≈ 80 lakh. Ye method zyada defensible hai kyunki usage (minutes) se nikla.

## Worked examples

Har example ka format same hai: assumptions, calculation table, aur sabse important, **design pe asar**. Numbers jaan-boojh ke round hain.

### Example 1: URL shortener

**Assumptions**: 10 crore (100M) naye short URLs per month, read:write = 100:1, data 5 saal tak rakhna, har record ~500 bytes (long URL ~100–200 bytes + short code + owner id + timestamps + index overhead).

| Step | Calculation | Result |
|---|---|---|
| Write QPS (avg) | 100M / 2.5 × 10^6 s | ~40/s |
| Write QPS (peak, 3×) | 40 × 3 | ~120/s |
| Read QPS (avg) | 40 × 100 | ~4,000/s |
| Read QPS (peak) | 4,000 × 3 | ~12,000/s |
| Total URLs in 5 years | 100M × 12 × 5 | ~6 billion (600 crore) |
| Storage | 6B × 500 B | ~3 TB, RF 3 ke saath ~9 TB |
| Reads per day | 4,000 × 10^5 | ~400M |
| Cache (80/20) | 400M × 20% × 500 B | ~40 GB |
| Egress (peak) | 12,000 × ~500 B (redirect response) | ~6 MB/s ≈ 50 Mbps |
| Short code length | 62^6 ≈ 57 billion, 62^7 ≈ 3.5 trillion | 7 characters base62 aaram se |

**Design pe asar**: writes chhote hain, ek DB primary kaafi hai. Reads 100× zyada, toh Redis cache (40 GB ek-do nodes mein fit) aur shayad read replicas. 3 TB data ek bade node pe bhi fit ho jaata hai, par growth ke liye short code pe partition karna aasaan hai. Bandwidth koi issue hi nahi. Matlab is problem ka asli challenge scale nahi, **unique short code generation** aur redirect latency hai. Estimate ne interview ka focus sahi jagah daal diya.

### Example 2: WhatsApp jaisa chat

**Assumptions**: 50 crore (500M) DAU, har user 40 messages/day bhejta hai, stored message ~200 bytes, server pe 1 saal ki history, RF 3, peak pe DAU ka 20% online. Media (photos, videos) alag object storage mein, yahan nahi gine.

| Step | Calculation | Result |
|---|---|---|
| Messages per day | 500M × 40 | 20 billion (2,000 crore) |
| Write QPS (avg) | 20B / 10^5 | ~200K/s |
| Write QPS (peak, 3×) | 200K × 3 | ~600K/s |
| New Year ki aadhi raat (5–10×) | | ~1–2M/s, kuch minutes ke liye |
| Storage per day | 20B × 200 B | ~4 TB/day |
| Storage per year | 4 TB × 365 | ~1.5 PB, RF 3 ke saath ~4.5 PB |
| Concurrent connections (peak) | 500M × 20% | ~10 crore (100M) |
| Gateway servers | 100M / 100K per server, + 30% headroom | ~1,300 |
| Ingress bandwidth (peak) | 600K × 200 B | ~120 MB/s ≈ 1 Gbps |

**Sanity check**: WhatsApp ne 2020 mein ~100 billion messages/day bataya tha. Hamara 20 billion usse kam hai par same order of magnitude mein, toh assumptions reasonable hain.

**Design pe asar**:

- 600K writes/s ek relational primary (1K–10K writes/s) ki capacity se ~100× bahar. **Sharded, write-optimised store** chahiye: LSM-tree based wide-column DB (Cassandra / HBase type), `conversation_id` pe partition ([hld-08](#/topic/hld-08), [hld-09](#/topic/hld-09)).
- 4.5 PB per year: sharding definitely, aur purane messages ke liye cheaper storage tier.
- 10 crore connections: ek alag **gateway tier**, connection registry, pub/sub fan-out ([hld-03](#/topic/hld-03)).
- Bandwidth surprisingly chhota hai. Bottleneck connections aur write throughput hain, network nahi. Ye insight bolna strong signal hai.

### Example 3: Instagram jaisa photo feed

**Assumptions**: 20 crore (200M) DAU. 10% users roz ek photo post karte hain. Har post ke liye original + 3 resized versions milake ~1 MB storage. Har user din mein ~100 photos scroll karta hai, served version ~200 KB. Metadata per post ~1 KB. Feed ek page mein 10 posts.

| Step | Calculation | Result |
|---|---|---|
| Uploads per day | 200M × 0.1 | 20M (2 crore) |
| Upload QPS | 20M / 10^5 | ~200/s avg, ~600/s peak |
| Media storage per day | 20M × 1 MB | ~20 TB/day |
| Media storage per year | 20 TB × 365 | ~7 PB/year |
| Metadata per year | 20M × 1 KB × 365 | ~7 TB, RF 3 ke saath ~22 TB |
| Photo views per day | 200M × 100 | 20 billion |
| Image QPS | 20B / 10^5 | ~200K/s avg, ~600K/s peak |
| Egress (avg) | 200K × 200 KB | ~40 GB/s ≈ 320 Gbps |
| Egress (peak) | 600K × 200 KB | ~120 GB/s ≈ 1 Tbps |
| Origin egress at 95% CDN hit ratio | 5% of 40 GB/s | ~2 GB/s ≈ 16 Gbps |
| Feed API calls | 20B / 10 per page / 10^5 | ~20K/s avg, ~60K/s peak |
| Read:write (views : uploads) | 20B : 20M | ~1000:1 |

**Design pe asar**:

- 1 Tbps egress kisi bhi app server fleet ki baat nahi: images **object storage + CDN** se jaayengi ([hld-06](#/topic/hld-06)). App servers sirf metadata aur feed handle karenge.
- 7 PB/year media = object storage (S3 jaisa). Metadata 22 TB = sharded DB ya managed distributed SQL.
- 1000:1 read-heavy, toh feed **precompute** karke cache mein (fan-out on write), aur metadata ke liye cache + replicas.
- Upload sirf 600/s peak hai: upload path ka scale aasaan, par resizing ka kaam async queue + workers pe daalo.

### Example 4: YouTube jaisa video platform

**Assumptions**: 5 lakh videos upload per day, average 5 minute. Har minute ka stored size (original + saare renditions 240p se 1080p, kuch 4K) ~100 MB. 10 crore (100M) DAU, har user 40 minute/day dekhta hai, average streaming bitrate ~2.5 Mbps (zyada tar mobile pe 480p–720p).

| Step | Calculation | Result |
|---|---|---|
| Upload minutes per day | 5 lakh × 5 | 25 lakh (2.5M) minutes |
| Storage per day | 2.5M × 100 MB | ~250 TB/day |
| Storage per year | 250 TB × 365 | ~90 PB/year |
| Watch minutes per day | 100M × 40 | 400 crore (4B) minutes |
| Avg concurrent viewers | 4B / 1,440 | ~28 lakh (2.8M) |
| Peak concurrent (3×) | | ~80 lakh (8M) |
| Egress (avg) | 2.8M × 2.5 Mbps | ~7 Tbps |
| Egress (peak) | 8M × 2.5 Mbps | ~20 Tbps |
| Egress per day | 7 Tbps × 10^5 s / 8 | ~85 PB/day |
| Transcoding compute | assume ~10 CPU-minutes per video-minute (saare renditions) → 2.5M × 10 / 1,440 | ~17,000 cores, lagataar busy |

Transcoding wali line sabse "made up" hai, aur yahi point hai: assumption saaf bolo ("10 CPU-minutes per minute, rough"), method dikhao, aur conclusion nikaalo ki ye ek bada, async, horizontally scaled worker fleet hai.

**Design pe asar**:

- 20 Tbps peak koi origin nahi de sakta. Multi-CDN aur ISP ke andar baithe caches (Netflix Open Connect, Google Global Cache jaise) zaroori hain. Video segments (HLS/DASH, har segment ~2–6 seconds) pe CDN caching.
- 90 PB/year: object storage, aur purane, kam dekhe jaane wale videos ke renditions ko cold storage tier ya on-demand transcoding.
- Upload: chunked/resumable uploads, phir queue → transcoding workers → segments object storage mein. Metadata (title, views) ka scale is sab ke saamne chhota hai.

### Example 5: Ride-hailing driver location updates

**Assumptions**: peak pe 10 lakh (1M) drivers online, har driver har 4 seconds GPS bhejta hai, ek update ~100 bytes (driver id, lat/long, timestamp, heading, status). Average online drivers peak ke ~40%. Peak pe 20 lakh riders app khol ke baithe hain aur har 5 seconds "nearby drivers" refresh hota hai.

| Step | Calculation | Result |
|---|---|---|
| Location writes (peak) | 1M / 4 s | ~250K/s |
| Ingress payload (peak) | 250K × 100 B | ~25 MB/s ≈ 200 Mbps |
| Latest-location state | 1M × 100 B | ~100 MB (index ke saath few hundred MB) |
| Redis nodes for writes | 250K / ~100K per node, + headroom | ~5–10 shards (city / geohash wise) |
| Location history per day | 250K × 40% × 10^5 × 100 B | ~1 TB/day |
| Nearby-driver reads (peak) | 20 lakh / 5 s | ~400K/s geo queries |

**Design pe asar**:

- 250K writes/s ko har ping pe relational DB mein `UPDATE` karna = DB ki maut (primary ~1K–10K writes/s). Lekin **latest state sirf ~100 MB** hai: poora RAM mein fit. Toh latest location in-memory store (Redis GEO ya custom geo index, [hld-24](#/topic/hld-24)) mein, city ya geohash se sharded.
- History ka 1 TB/day Kafka → object storage / analytics mein async jaata hai, request path se bahar.
- Payload sirf 100 bytes hai, par har update agar alag HTTPS request ho toh headers (~500 bytes–1 KB) payload se bade. Isliye persistent connection (WebSocket / MQTT / gRPC stream) aur batching.
- Ye example ek classic pattern dikhata hai: **write QPS bahut zyada, par hot state chhota.** Jab ye dikhe, socho "in-memory, sharded, async persist".

## Java mein napkin math

Estimation calculator nahi maangti, par method ko code mein likhne se formula yaad ho jaata hai. Chat example ke numbers:

```java
class Napkin {
    static final double SECONDS_PER_DAY = 1e5;   // 86,400 rounded: easy mental math

    static double avgQps(double dailyActiveUsers, double actionsPerUserPerDay) {
        return dailyActiveUsers * actionsPerUserPerDay / SECONDS_PER_DAY;
    }

    static double storagePerYear(double writesPerDay, double bytesPerWrite, int replicationFactor) {
        return writesPerDay * bytesPerWrite * 365 * replicationFactor;
    }

    static double serversNeeded(double peakQps, double qpsPerServer, double headroom) {
        return Math.ceil(peakQps / qpsPerServer * (1 + headroom));
    }

    // Decimal units (1 KB = 1000 B): good enough for estimates
    static String human(double bytes) {
        String[] units = {"B", "KB", "MB", "GB", "TB", "PB", "EB"};
        int i = 0;
        while (bytes >= 1000 && i < units.length - 1) {
            bytes /= 1000;
            i++;
        }
        return String.format("%.1f %s", bytes, units[i]);
    }

    public static void main(String[] args) {
        double dau = 500e6;                       // 50 crore
        double avg = avgQps(dau, 40);             // 40 messages per user per day
        double peak = avg * 3;
        double perYear = storagePerYear(dau * 40, 200, 3);
        System.out.printf("avg %.0f/s, peak %.0f/s%n", avg, peak);   // avg 200000/s, peak 600000/s
        System.out.println("storage/year with RF 3: " + human(perYear)); // 4.4 PB
        System.out.println("gateways: " + serversNeeded(dau * 0.2, 100_000, 0.3)); // 1300.0
    }
}
```

## Sanity checks aur common mistakes

Calculation ke baad 10 second ruk ke poochho: "Ye number duniya ke kisi known number se match karta hai?" Kuch anchors: WhatsApp ~100 billion messages/day (2020), UPI ~20 billion transactions/month (2025), ek bada IPL match ~crore concurrent viewers. Tumhara chat app WhatsApp se 10× bada nikla toh kahin galti hai.

| Galti | Kya hota hai | Bachne ka tareeka |
|---|---|---|
| Bits aur bytes mix | 8× galat bandwidth | Network = bits (Gbps), storage = bytes (GB). 1 Gbps ≈ 125 MB/s |
| Per day ko per second nahi kiya | 10^5× galat QPS | Har number ke saath unit likho: "/day", "/s" |
| Peak bhool gaye | Average pe sized system peak pe girta hai | Hamesha avg aur peak dono likho |
| Replication bhool gaye | Storage 3× kam | "× RF 3" ek alag line mein |
| Index / metadata overhead ignore | Storage 1.5–2× kam | Row size pe overhead factor |
| Lakh/million mix | 10× galat | 10 lakh = 1 million, 1 crore = 10 million |
| DAU ko concurrent maan liya | Connections 5–10× zyada | Fraction ya Little's Law se concurrent nikaalo |
| Over-precision | Time waste, interviewer bore | Round numbers, 1 significant digit |
| Media aur metadata ek saath | Galat DB choice | Do alag estimates |
| Number nikaala, conclusion nahi | Estimate bekaar | Har line ke baad "isliye..." |

::: warn
Sabse khatarnak galti dikhti nahi: **average pe hot keys chhup jaati hain.** 600K writes/s ko 100 shards mein baanto toh 6K per shard lagta hai, par ek celebrity ka group ya ek viral post ek hi shard pe 50K/s bhej sakta hai. Estimate ke baad ek line bolo: "ye uniform distribution maan ke hai; hot keys deep dive mein dekhenge."
:::

### Whiteboard pe kaise likhein

Ek corner mein chhota sa block, jo poore interview mein reference bane:

```text
Assumptions: 50 cr DAU, 40 msg/user/day, 200 B/msg, 1 yr, RF 3, 20% online at peak
Writes   : 20B/day   -> ~200K/s avg, ~600K/s peak
Storage  : 4 TB/day  -> ~1.5 PB/yr -> ~4.5 PB with RF 3
Conns    : ~10 cr concurrent -> ~1,300 gateways (100K each + 30%)
Bandwidth: ~1 Gbps in at peak (not the bottleneck)
=> write-heavy: sharded LSM store by conversation_id, gateway tier, pub/sub fan-out
```

Aakhri line sabse important hai. Interviewer ko numbers se zyada wo line yaad rahegi.

## Deep dive ke andar chhote estimates

Estimation sirf shuru ke 5 minute ki cheez nahi. Deep dive mein interviewer poochta hai "kitne shards?", "Redis mein fit hoga?", "Kafka ke kitne partitions?". Wahan 30-second ka mini estimate sabse strong jawab hai.

**1. Kitne DB nodes? Do constraints, jo bada wo jeeta.** Chat example: 4.5 PB data aur 600K writes/s. Maan lo ek wide-column node comfortably ~2 TB data rakhta hai aur ~10K–20K writes/s leta hai (rough assumptions).

| Constraint | Calculation | Nodes |
|---|---|---|
| Storage | 4.5 PB / 2 TB | ~2,250 |
| Write throughput | 600K / ~15K | ~40 |

Throughput ke liye 40 nodes kaafi the, par storage ne 2,000+ maange. Lesson: **har resource ke liye alag gino aur max lo.** Aur ye bhi dikh gaya ki purane messages ko sasti cold storage mein bhejna (tiering) node count ko sabse zyada ghatayega.

**2. Kafka partitions.** Peak 600K messages/s × 200 B ≈ 120 MB/s. Agar ek consumer instance ~5–10 MB/s process kar paata hai, toh kam se kam ~12–24 consumers, yaani utne partitions (ek partition ko group mein ek hi consumer padhta hai). Growth aur rebalancing ke liye 2–4× headroom: ~50–100 partitions.

**3. Leaderboard Redis mein fit hoga?** 10 crore players ek sorted set mein. Har entry: member id + score + skiplist/hash overhead ≈ ~100 bytes (rough). 10^8 × 100 B = **~10 GB**. Ek Redis node mein aaram se; sharding ki zaroorat nahi, bas replica rakho.

**4. Rate limiter ki memory.** 1 crore active users, har user ka counter key (~30 B) + value + overhead ≈ ~100 B → **~1 GB**. Memory problem nahi; asli sawaal har request pe Redis round trip ki latency aur Redis ki ops/s capacity hai.

**5. Web crawler ka Bloom filter.** 1,000 crore (10 billion) URLs, 1% false positive chahiye. Bloom filter ko ~1% FP pe ~10 bits per element lagte hain ([hld-23](#/topic/hld-23)). 10^10 × 10 bits = 10^11 bits ≈ **12.5 GB**. Ek machine ki RAM mein fit, jabki saare URLs as strings (~100 B each) ~1 TB hote.

::: tip
Mini estimate ka format: "Ek line assumption, ek line multiplication, ek line conclusion." Jaise: "10 crore entries × ~100 bytes ≈ 10 GB, toh ek Redis node kaafi hai." Isse zyada lamba kiya toh deep dive ka time khaa jaayega.
:::

## Practice drills

Pehle khud karo (2–3 minute har ek), phir neeche answers dekho. Tumhare numbers 2–3× alag aayein toh theek hai; order of magnitude match hona chahiye.

1. **Notification system**: 20 crore users, average 5 push notifications per user per day. Marketing kabhi kabhi saare 20 crore users ko 10 minute ke andar ek campaign bhejti hai. Kis cheez ke liye size karoge?
2. **Metrics monitoring**: 10,000 servers, har server 500 metrics har 10 seconds bhejta hai. Datapoints per second aur storage per day kitna?
3. **Search autocomplete**: 10 crore searches per day, har search mein debounce ke baad ~6 suggestion requests. Top 1 crore queries ka index chahiye. QPS aur memory?
4. **Online judge contest**: 50,000 participants, 90 minute ka contest, har participant average 10 submissions, aakhri 10 minute mein bheed 3–5×. Har submission ~2 CPU-seconds leta hai. Kitne cores?

**Answers**:

| Drill | Calculation | Result | Design pe asar |
|---|---|---|---|
| 1. Notifications (daily) | 20 cr × 5 = 100 cr/day, / 10^5 | ~10K/s avg | Steady load chhota hai |
| 1. Notifications (campaign) | 20 cr / 600 s | ~3.3 lakh/s | Campaign burst dominate karta hai: queue + rate-limited workers, APNs/FCM ki limits ke hisaab se send spread karo |
| 2. Metrics ingest | 10,000 × 500 / 10 s | ~5 lakh datapoints/s | Write-heavy, append-only: TSDB / LSM |
| 2. Metrics storage | 5 × 10^5 × 16 B (timestamp + value) × 10^5 s | ~800 GB/day raw | Time-series compression (Gorilla-style, ~1–2 bytes per point) se ~10× kam, ~60–100 GB/day; purana data downsample |
| 3. Autocomplete QPS | 10 cr × 6 / 10^5 | ~6K/s avg, ~20K/s peak | Har request pe DB nahi; in-memory |
| 3. Autocomplete memory | 1 cr queries × ~50 B + top-k lists | ~few GB | Poora trie ek server ki RAM mein; shard karne ki jagah replicate karo, CDN/browser cache bhi |
| 4. Judge submissions | 50K × 10 / 5,400 s | ~100/s avg, ~300–500/s end mein | Bursty, compute-bound |
| 4. Judge CPU | 500/s × 2 CPU-s | ~1,000 cores at peak | Queue + sandboxed worker fleet, contest se pehle pre-scale |

Notice karo: chaaron mein **ek hi number** design decide kar raha hai (campaign burst, write rate, memory fit, CPU-seconds). Estimation ka asli hunar wahi number pakadna hai.

## Interview angle

Ye thresholds (rough) tumhe batate hain ki kaunsa number design badalta hai:

| Agar estimate kehta hai... | Toh design mein... |
|---|---|
| Writes < ~1K–5K/s | Ek relational primary kaafi, sharding ki baat abhi mat karo |
| Writes ~10K/s se zyada, sustained | Sharding, LSM-based store, ya queue se writes buffer/batch |
| Reads ≫ writes (100:1+) | Cache-aside, read replicas, CDN (agar static/media) |
| Data < few TB | Ek node (replicas ke saath) theek |
| Data tens of TB se PB | Sharding; media / blobs object storage mein |
| Hot set < ~100s of GB | Chhota Redis cluster |
| Egress tens of Gbps+ | CDN zaroori |
| Concurrent connections > ~1 lakh | Alag gateway / connection tier |
| Peak ≫ average (events) | Pre-scaling, queues, load shedding |
| High write QPS par chhota hot state | In-memory store + async persist |

Kuch phrases jo kaam aate hain:

- "Main round numbers le raha hoon, order of magnitude ke liye ye kaafi hai."
- "Ye assumption hai, aap kahein toh badal dete hain; method same rahega."
- "Ye number batata hai ki writes ek primary se ~100× zyada hain, isliye..."
- "Bandwidth yahan bottleneck nahi hai, connections hain."
- "Ye uniform distribution maan ke hai; hot keys alag se handle karenge."

::: interview
Junior vs senior ka fark yahan saaf dikhta hai. Junior candidate 5 minute calculation karta hai aur aage badh jaata hai. Senior candidate 3 minute mein 4 numbers nikaalta hai aur har ek ko ek decision se jodta hai: "600K writes/s, toh sharded LSM store; 10 crore connections, toh gateway tier; bandwidth 1 Gbps, toh wo concern nahi." Phir pure design mein un numbers ko refer karta rehta hai.
:::

::: interview
Interviewer aksar numbers badal ke follow-up poochta hai: "Ab agar users 10× ho jaayein?" Poora calculation dobara mat karo. Bolo: "Writes 6M/s ho jaayengi aur storage ~45 PB/year; storage tier ke shards 10× karne padenge, aur gateway tier 13,000 servers ka, isliye multi-region..." Linear scaling ka fayda uthao.
:::

## Quick recap

- Estimation ka goal design decisions hai, precision nahi. 3–5 minute, round numbers, assumptions zor se bolo, har number ke baad "isliye".
- 1 din ≈ 10^5 seconds ≈ 1 lakh. Per-second = per-day / 10^5. 1 crore/day ≈ 100 QPS, 100 crore/day ≈ 10K QPS.
- 10 lakh = 1 million, 1 crore = 10 million, 100 crore = 1 billion.
- 1 Gbps ≈ 125 MB/s. Network bits mein, storage bytes mein.
- Latency ladder: RAM (~100 ns) ≫ SSD (~100 µs) ≫ same-DC network (~0.5 ms) ≫ cross-region (~100–250 ms).
- Method: DAU → daily requests → avg QPS → peak (2–3×, events 5–10×) → read:write → storage (× retention × RF × overhead) → bandwidth → cache (80/20) → servers (+30–50% headroom).
- Concurrent ≠ DAU: fraction ya Little's Law (session-minutes / 1,440).
- Media aur metadata alag gino. High write QPS + chhota hot state = in-memory + async persist.

::: card
@q Back-of-the-envelope estimation interview mein kyun karte hain?
@a Numbers se design decisions nikalte hain: ek DB primary kaafi hai ya sharding, cache kitna bada, CDN chahiye ya nahi, kitne servers, gateway tier kitna. Goal order of magnitude hai, precision nahi. 3–5 minute mein assumptions bolo, round numbers lo, aur har number ke baad "isliye ye design choice" bolo.
:::

::: card
@q DAU se QPS kaise nikaaloge? Ek example do.
@a Daily requests = DAU × actions per user per day, phir average QPS = daily / 10^5 (86,400 ≈ 10^5), phir peak = avg × 2–3 (events pe 5–10×). Example: 50 crore DAU × 40 messages = 20 billion/day → 200K/s avg → ~600K/s peak. Reads aur writes alag nikaalo.
:::

::: card
@q Per-day number ko per-second mein jaldi kaise badloge?
@a 1 din ≈ 86,400 s ≈ 10^5 s ≈ 1 lakh seconds. Toh per-second = per-day / 1 lakh. 10 lakh/day ≈ 10/s, 1 crore/day ≈ 100/s, 10 crore/day ≈ 1K/s, 100 crore/day ≈ 10K/s. 10^5 thoda bada hai, toh result ~15% kam aata hai, jo peak factor dhak leta hai.
:::

::: card
@q Lakh aur crore ko million aur billion mein convert karo.
@a 1 lakh = 100 thousand (10^5). 10 lakh = 1 million (10^6). 1 crore = 10 million (10^7). 10 crore = 100 million. 100 crore = 1 billion (10^9). 1 lakh crore = 1 trillion. Sabse common galti "1 crore = 1 million" maan lena, jo 10× galat hai.
:::

::: card
@q Peak QPS ke liye average ko kitne se multiply karoge?
@a Normal daily cycle mein ~2–3×. Single-timezone app (jaise India-only) mein ~3–5×, kyunki saare users ek hi time active. Events (IPL final, Big Billion Days ki aadhi raat, New Year ke 12 baje) mein kuch minutes ke liye 5–10× ya usse zyada; wahan autoscaling kaafi nahi, pre-scale karo aur queues / load shedding rakho.
:::

::: card
@q Storage estimate ka formula kya hai, aur kya bhoolna aasaan hai?
@a Writes per day × size per write × retention days × replication factor. Bhoolne wali cheezein: replication (usually 3×), indexes aur metadata ka overhead (1.5–2×), retention period, aur media vs metadata alag gina. Object storage (S3) apni redundancy khud karta hai, wahan logical size pe plan karo.
:::

::: card
@q Bandwidth estimate mein sabse common galti kya hai?
@a Bits aur bytes mix karna. Network capacity bits mein hoti hai (Gbps), data bytes mein (GB). 1 Gbps ≈ 125 MB/s, toh 2.5 GB/s egress = 20 Gbps. Egress = read QPS × response size, ingress = write QPS × request size; network se compare karte waqt × 8 karo.
:::

::: card
@q Cache memory kitni chahiye, ye kaise estimate karoge?
@a 80/20 rule: ~20% data se ~80% traffic aata hai. Daily read requests × 20% × object size, ya seedha hot set gino ("top 1 crore items × 500 bytes = 5 GB"). Pehla tareeka over-estimate karta hai kyunki hot items repeat hote hain, jo sizing ke liye safe side hai. Result ko Redis node size (tens–hundreds of GB) se compare karo.
:::

::: card
@q Kitne servers chahiye, ye kaise nikaaloge?
@a Peak QPS / per-server capacity (typical API ke liye ~1K–10K req/s assume karo), phir 30–50% headroom: ek AZ girne, deploy aur spikes ke liye. Concurrency ka sawaal ho toh Little's Law: in-flight = QPS × latency. Gateway tier ke liye connections / per-server connections.
:::

::: card
@q Concurrent users DAU se kaise alag hain, aur kaise nikaaloge?
@a DAU poore din mein active log hain; concurrent ek pal mein online. Connections, video streams aur gateways concurrent pe size hote hain. Tareeke: (1) peak pe DAU ka ~10–20% assume karo, (2) Little's Law: total session-minutes per day / 1,440. 10 crore users × 40 min = 400 crore min / 1,440 ≈ 28 lakh average concurrent, peak ~3×.
:::

::: card
@q Latency numbers ke order of magnitude batao: RAM, SSD, network, cross-region.
@a L1 ~1 ns, RAM ~100 ns, NVMe SSD random read ~20–100 µs, same-DC round trip ~0.1–0.5 ms, cross-AZ ~1–2 ms, indexed DB lookup ~1–5 ms, Mumbai–US East RTT ~200 ms. Lessons: hot data RAM mein (cache), sequential hops jodte hain, aur cross-region calls request path se bahar rakho.
:::

::: card
@q Single Postgres primary, Redis node aur ek app server roughly kitna sambhalte hain?
@a Rough planning numbers: app server (8–16 vCPU) typical API ke liye ~1K–10K req/s; Postgres/MySQL primary ~10K–50K simple reads/s aur ~1K–10K writes/s; Redis ~100K ops/s per instance; Kafka broker ~100 MB/s–1 GB/s; VM network 10–25 Gbps. Hamesha "assume karte hain" bolo aur conservative number lo.
:::

::: card
@q URL shortener ke estimates ka summary aur uska design pe asar?
@a 10 crore URLs/month → ~40 writes/s, 100:1 reads → ~4K/s avg, ~12K/s peak. 5 saal mein ~6 billion URLs × 500 B ≈ 3 TB (RF 3 ke saath ~9 TB). Cache ~40 GB. 7-char base62 = 3.5 trillion codes. Asar: writes chhote, ek primary kaafi; reads ke liye Redis cache; asli challenge unique code generation hai, scale nahi.
:::

::: card
@q WhatsApp jaise chat app ke numbers kya batate hain?
@a 50 crore DAU × 40 msgs = 20 billion/day → ~200K writes/s avg, ~600K peak. 200 B/message → ~4 TB/day, ~1.5 PB/year, RF 3 ke saath ~4.5 PB. Peak pe ~10 crore connections → ~1,300 gateways. Bandwidth sirf ~1 Gbps. Asar: sharded LSM store (conversation_id pe), gateway tier + pub/sub; bottleneck writes aur connections hain, network nahi.
:::

::: card
@q Video streaming ke estimate se CDN ki zaroorat kaise saabit karoge?
@a Concurrent viewers × bitrate. 10 crore DAU × 40 min = 400 crore min/day → ~28 lakh avg concurrent, peak ~80 lakh. × 2.5 Mbps = ~7 Tbps avg, ~20 Tbps peak, ~85 PB egress per day. Koi origin fleet ye nahi de sakti, toh multi-CDN + ISP-embedded caches, aur segments (HLS/DASH) edge pe cached.
:::

::: card
@q Ride-hailing location updates ka estimate kya pattern dikhata hai?
@a 10 lakh drivers × har 4 s = ~250K writes/s, jo relational primary (~1K–10K writes/s) se bahut zyada. Par latest state sirf 1M × 100 B ≈ 100 MB, RAM mein fit. Pattern: high write QPS + chhota hot state = in-memory geo store (Redis GEO), city/geohash pe sharded, aur history Kafka se async persist. Har ping ke liye HTTPS request ki jagah persistent connection.
:::

::: card
@q Base62 short code ki length kaise decide karoge?
@a Total IDs ka estimate nikaalo aur 62^n se compare karo. 62^6 ≈ 57 billion, 62^7 ≈ 3.5 trillion. 5 saal mein 6 billion URLs ke liye 6 characters technically kaafi, par space ka ~10% bhar jaata hai (random generation mein collisions badhte hain), isliye 7 characters comfortable. Ye bhi estimation ka hi use hai.
:::

::: card
@q Estimation ke common mistakes kaunse hain?
@a Bits/bytes mix (8×), per-day ko per-second na karna (10^5×), peak bhoolna, replication aur index overhead bhoolna, lakh/million confusion (10×), DAU ko concurrent maan lena, over-precision, media aur metadata ek saath gina, aur number nikaal ke conclusion na bolna. Plus: average mein hot keys chhup jaati hain, unhe alag se mention karo.
:::

::: card
@q Kaunse estimates design ko actually badalte hain? Kuch thresholds batao.
@a Writes < ~1K–5K/s: ek primary kaafi; ~10K+/s sustained: sharding / LSM / queue. Reads ≫ writes: cache, replicas, CDN. Data few TB: ek node; tens of TB–PB: sharding + object storage. Egress tens of Gbps+: CDN. Concurrent connections > ~1 lakh: gateway tier. Peak ≫ average: pre-scaling, queues, load shedding.
:::

::: card
@q Whiteboard pe estimates kaise present karoge?
@a Ek corner mein chhota block: pehli line assumptions (DAU, actions, sizes, retention, RF), phir 3–4 lines (writes/reads QPS avg aur peak, storage per day aur per year, connections ya bandwidth), har line unit ke saath, aur aakhri line conclusion ("=> write-heavy, sharded store, gateway tier"). Poore interview mein usi block ko refer karo.
:::

::: quiz
@q Ek service ko din mein 10 crore (100 million) requests aati hain. Average QPS roughly kitna hai?
@options
- ~100
- ~1,000
- ~10,000
- ~100,000
@answer 2
@explain 100 million / 10^5 seconds ≈ 1,000 QPS (exact ~1,157). Shortcut: 1 crore/day ≈ 100 QPS, toh 10 crore/day ≈ 1,000 QPS.
:::

::: quiz
@q 10 crore users international units mein kitne hain?
@options
- 10 million
- 100 million
- 1 billion
- 1 million
@answer 2
@explain 1 crore = 10 million, toh 10 crore = 100 million. 100 crore = 1 billion, aur 10 lakh = 1 million.
:::

::: quiz
@q Ek service ka egress 2.5 GB/s hai. Network capacity ke terms mein ye kitna hai?
@options
- 2.5 Gbps
- ~0.3 Gbps
- 20 Gbps
- 250 Gbps
@answer 3
@explain Network bits mein naapte hain: 2.5 GB/s × 8 = 20 Gbps. Bits aur bytes mix karna 8× ki galti hai; 1 Gbps ≈ 125 MB/s yaad rakho.
:::

::: quiz
@q Roz 10 lakh (1 million) naye records likhe jaate hain, har ek 1 KB, aur RF 3 hai. Ek saal ka storage roughly kitna?
@options
- ~1 GB
- ~365 GB
- ~1 TB
- ~100 TB
@answer 3
@explain 1M × 1 KB = 1 GB/day, × 365 = 365 GB/year, × 3 replicas ≈ 1.1 TB. Index aur metadata overhead jodo toh ~1.5–2 TB, phir bhi ek node pe fit.
:::

::: quiz
@q Inme se sabse slow operation kaunsa hai?
@options
- NVMe SSD se 4 KB random read
- Same datacenter mein ek network round trip
- Mumbai se US East ka round trip
- RAM se 1 MB sequential read
@answer 3
@explain Cross-continent RTT ~180–250 ms hai. SSD random read ~20–100 µs, same-DC round trip ~0.1–0.5 ms, aur RAM se 1 MB sequential read ~10–50 µs. Isliye cross-region calls request path mein nahi daalte.
:::

::: quiz
@q Video app pe roz 400 crore (4 billion) minutes dekhe jaate hain. Average concurrent viewers roughly kitne?
@options
- ~28 lakh (2.8 million)
- ~4 crore (40 million)
- ~2.8 crore (28 million)
- ~4 lakh (400 thousand)
@answer 1
@explain Little's Law style: concurrent = total watch-minutes per day / minutes per day = 4 × 10^9 / 1,440 ≈ 2.8 million. Peak ~3× hoga. DAU ko concurrent maan lena common galti hai.
:::

::: quiz
@q Ride-hailing app mein 250K driver location updates per second aa rahe hain, aur sabki sirf latest location (~100 MB total) chahiye. Sabse sensible design kaunsa hai?
@options
- Har update pe ek relational DB primary mein UPDATE
- In-memory geo store (jaise Redis GEO), city/geohash pe sharded, history async Kafka se
- Har update S3 mein ek naya object
- Updates ko client pe hi rakho, server pe nahi
@answer 2
@explain 250K writes/s ek relational primary (~1K–10K writes/s) ke bas ki baat nahi, par hot state sirf ~100 MB hai jo RAM mein fit hota hai. High write QPS + chhota hot state = in-memory sharded store + async persistence.
:::

::: quiz
@q India-only food delivery app ke liye Diwali ki raat ki sale plan kar rahe ho. Peak capacity kaise plan karoge?
@options
- Average × 1.2, autoscaling baaki sambhal lega
- Average × 2–3, normal daily peak jaisa
- Pichle event ke data se 5–10× (ya zyada) pe pre-scale, plus queues aur load shedding
- Sirf average pe plan karo, peak pe errors acceptable hain
@answer 3
@explain Single-timezone events mein kuch minutes ka spike average se 5–10× ya zyada hota hai, aur autoscaling itni jaldi react nahi karta (instances boot, JVM warm-up). Pichle event ke numbers se pre-scale karo, aur jo bach jaaye usse queue ya shed karo.
:::

::: quiz
@q URL shortener ko 5 saal mein ~6 billion short codes chahiye. Base62 mein kitne characters comfortable hain?
@options
- 4
- 5
- 7
- 10
@answer 3
@explain 62^6 ≈ 57 billion (6 billion se ~10× zyada, par random generation mein collisions badhenge) aur 62^7 ≈ 3.5 trillion (bahut aaram). 5 characters sirf ~916 million dete hain, jo kaafi nahi.
:::

::: quiz
@q Chat app ke estimate mein 600K writes/s, ~4.5 PB/year storage aur peak bandwidth ~1 Gbps nikla. Interviewer ko kaunsa conclusion bolna sabse sahi hai?
@options
- Bandwidth sabse bada concern hai, isliye pehle CDN lagayenge
- Ek bada Postgres primary aur read replicas kaafi hain
- Writes aur storage bottleneck hain: sharded write-optimised (LSM) store, partition by conversation; bandwidth concern nahi
- Numbers bahut bade hain, isliye design possible nahi
@answer 3
@explain 600K writes/s ek primary se ~100× zyada hai aur PB-scale storage sharding maangta hai. Bandwidth sirf ~1 Gbps hai, wo bottleneck nahi. Estimate ka kaam yahi hai: bottleneck pehchaan ke design ko wahan focus karna.
:::
