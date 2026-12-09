# System design numbers cheat sheet

Saare numbers **approximate ballparks** hain, exact benchmarks nahi. Interview mein inka kaam hai order of magnitude sahi rakhna ("microseconds ya milliseconds?"), decimal tak nahi. Hardware aur workload ke hisaab se 2–5× ka fark normal hai.

## Latency numbers (approximate, 2020s hardware)

| Operation | Approx latency | Yaad rakhne ka tareeka |
|---|---|---|
| L1 cache reference | ~1 ns | |
| Branch mispredict | ~3–5 ns | |
| L2 cache reference | ~4 ns | |
| L3 cache reference | ~10–20 ns | |
| Uncontended mutex lock/unlock | ~20 ns | |
| Main memory (RAM) reference | ~100 ns | RAM ≈ 100× L1 |
| Read 1 MB sequentially from RAM | ~10–50 µs | |
| NVMe SSD random read (4 KB) | ~20–100 µs | SSD ≈ 1000× RAM |
| Read 1 MB sequentially from NVMe SSD | ~0.2–1 ms | |
| Round trip within same datacenter / AZ | ~0.1–0.5 ms | |
| Redis GET over the network (same DC) | ~0.2–1 ms | Mostly network time |
| Round trip across AZs (same region) | ~1–2 ms | |
| Indexed DB point lookup (hot data, incl. network) | ~1–5 ms | |
| HDD seek | ~5–10 ms | Avoid random IO on HDD |
| Send 1 MB over 1 Gbps link | ~10 ms | 1 Gbps ≈ 125 MB/s |
| Read 1 MB sequentially from HDD | ~5–10 ms | |
| Mumbai ↔ Singapore RTT | ~50–70 ms | |
| Mumbai ↔ Europe RTT | ~100–150 ms | |
| Mumbai ↔ US East RTT | ~180–250 ms | Har request cross-region mat bhejo |
| Light in fibre | ~5 µs per km (one way) | 1,000 km ≈ 10 ms RTT minimum |

**Rules of thumb:** memory ≫ SSD ≫ network across regions. Cache karo, batch karo, user ke paas serve karo (CDN), aur cross-region calls request path se bahar rakho. New HTTPS connection = TCP (1 RTT) + TLS 1.3 (1 RTT), HTTP/3 mein combined 1 RTT.

## Powers of two aur data sizes

| Power | Exact | Approx | Unit |
|---|---|---|---|
| 2^10 | 1,024 | 1 thousand | KB |
| 2^16 | 65,536 | 65 thousand | Ports, `char` range |
| 2^20 | 1,048,576 | 1 million | MB |
| 2^30 | | 1 billion | GB |
| 2^32 | | 4.3 billion | IPv4 addresses, `int` range |
| 2^40 | | 1 trillion | TB |
| 2^50 | | 1 quadrillion | PB |
| 2^63 | | 9.2 × 10^18 | `long` max |

| Item | Typical size |
|---|---|
| ASCII char / UTF-8 char | 1 byte / 1–4 bytes |
| `int` / `long` / `double` | 4 / 8 / 8 bytes |
| Timestamp (epoch millis) | 8 bytes |
| UUID | 16 bytes binary, 36 chars as text |
| IPv4 / IPv6 address | 4 / 16 bytes |
| Short text post / tweet with metadata | ~0.5–1 KB |
| User profile row | ~1 KB |
| Compressed photo (phone) | ~200 KB – 2 MB |
| 1080p video stream | ~5 Mbps ≈ ~40 MB per minute |
| 4K video stream | ~15–25 Mbps ≈ ~150 MB per minute |
| Base62 ID of 7 chars | 62^7 ≈ 3.5 trillion combinations |

## Time conversions (QPS shortcuts)

| Quantity | Value | Estimation shortcut |
|---|---|---|
| Seconds per day | 86,400 | **≈ 10^5** |
| Seconds per month | ~2.6 million | ≈ 2.5 × 10^6 |
| Seconds per year | ~31.5 million | ≈ 3 × 10^7 |
| 1 million requests/day | ~12 QPS | ≈ 10 QPS |
| 100 million requests/day | ~1,160 QPS | ≈ 1K QPS |
| 1 billion requests/day | ~11,600 QPS | ≈ 10K QPS |

- **Average QPS = daily requests / 10^5**
- **Peak QPS ≈ 2–3 × average** (flash sales, IPL final, New Year: 10× tak plan karo)

## Estimation formulas

| Kya nikalna hai | Formula |
|---|---|
| Daily requests | DAU × actions per user per day |
| Average QPS | Daily requests / 10^5 |
| Peak QPS | Average × 2–3 |
| Read vs write QPS | Total × read:write ratio (social apps often 100:1 tak read-heavy) |
| Storage per day | Writes per day × size per write |
| Storage total | Per day × 365 × years × replication factor (usually 3) |
| Bandwidth (ingress / egress) | Write QPS × request size / read QPS × response size |
| Cache memory | ~20% of daily read data (80/20 rule: 20% data se 80% traffic) |
| Servers needed | Peak QPS / QPS per server, phir ~30–50% headroom add karo |

### Worked mini example: photo sharing app

Assume: 10 million DAU, har user 0.2 photos/day upload karta hai aur 50 photos/day dekhta hai, average photo 500 KB.

| Step | Calculation | Result |
|---|---|---|
| Uploads per day | 10M × 0.2 | 2M photos/day |
| Write QPS | 2M / 10^5 | ~20 avg, ~60 peak |
| Views per day | 10M × 50 | 500M/day |
| Read QPS | 500M / 10^5 | ~5,000 avg, ~15,000 peak |
| Storage per day | 2M × 500 KB | ~1 TB/day |
| Storage per year | 1 TB × 365 | ~365 TB/year (object store durability ka cost alag) |
| Read bandwidth | 5,000 × 500 KB | ~2.5 GB/s avg = ~20 Gbps |

**Conclusion jo interviewer sunna chahta hai:** read-heavy (250:1), egress bahut bada, toh photos object storage + **CDN** se serve honge, app servers sirf metadata handle karenge. Metadata 5K–15K QPS ke liye cache + read replicas.

## Availability nines

| Availability | Downtime / year | Downtime / month | Downtime / day |
|---|---|---|---|
| 99% (two nines) | 3.65 days | 7.3 hours | 14.4 min |
| 99.9% (three nines) | 8.77 hours | 43.8 min | 1.44 min |
| 99.95% | 4.38 hours | 21.9 min | 43.2 s |
| 99.99% (four nines) | 52.6 min | 4.38 min | 8.64 s |
| 99.999% (five nines) | 5.26 min | 26.3 s | 0.86 s |

- **Series** (request ko A aur B dono chahiye): A × B. Do 99.9% services → ~99.8%.
- **Parallel** (A ya B koi bhi chalega): 1 − (1 − A)(1 − B). Do 99% replicas → 99.99%.
- Har naya synchronous dependency availability ghatata hai. Redundancy aur async decoupling usse badhate hain.

## Capacity ballparks (order-of-magnitude rules of thumb)

Ye **planning ke rough numbers** hain, guarantees nahi. Real number hardware, payload size, query shape aur tuning pe depend karta hai. Interview mein assumption bolke use karo.

| Component | Rough capacity per node | Notes |
|---|---|---|
| App server (8–16 vCPU, Spring Boot / Go) | ~1K–10K req/s for typical API with DB/cache calls | Pure in-memory responses aur zyada; CPU-heavy kaam bahut kam |
| Concurrent connections per server (WebSocket) | ~10K–100K+ with tuning | Virtual threads / event loop / epoll se possible |
| PostgreSQL / MySQL single primary | ~10K–50K simple reads/s (hot data), ~1K–10K writes/s | Few TB per node comfortable; connections ko pool karo (hundreds, not thousands) |
| Redis (single instance) | ~100K ops/s, pipelining se aur zyada | Sub-ms latency; data RAM mein fit hona chahiye (tens–hundreds of GB) |
| Kafka broker | ~100 MB/s – 1 GB/s throughput | Partitions se parallelism; disk aur network limit karte hain |
| S3-like object store | Practically unlimited storage | S3: ~3,500 writes/s aur ~5,500 reads/s **per prefix**; first-byte latency tens of ms; 11 nines durability |
| CDN | Edge pe Tbps aggregate | Static content ka 90%+ cache hit ratio target; edge se user tak ~10–50 ms |
| Elasticsearch / OpenSearch node | ~Hundreds to few thousand queries/s | Shards se scale; indexing heavy hai |
| Network interface (cloud VM) | 10–25 Gbps typical, bade instances pe 100+ Gbps | 10 Gbps ≈ 1.25 GB/s |

## Need → reach for

| Agar requirement hai... | Reach for | Examples |
|---|---|---|
| Same data baar baar padha jaata hai, low latency chahiye | Cache (cache-aside, TTL) | Redis, Memcached |
| Static assets / media globally fast | CDN | CloudFront, Cloudflare, Akamai |
| Badi files (images, videos, backups) | Blob / object storage + metadata DB | S3, GCS, Azure Blob |
| Slow kaam background mein, spikes absorb, retries | Message queue | SQS, RabbitMQ |
| Event stream, kai consumers, replay, ordering per key | Log-based broker | Kafka, Kinesis, Pulsar |
| Full-text search, fuzzy match, ranking | Search engine (inverted index) | Elasticsearch, OpenSearch |
| Abuse / overload se bachna | Rate limiter (token bucket / sliding window) | API gateway, Redis + Lua |
| Unique IDs at scale, time-sortable | Snowflake-style IDs, UUIDv7 | Twitter Snowflake, RFC 9562 |
| "Mere paas kya hai?" geo search | Geohash / quadtree / S2 / H3 | Redis GEO, PostGIS |
| Money, inventory: strong consistency + transactions | Relational DB (ACID) | PostgreSQL, MySQL |
| Huge write throughput, simple key access | Wide-column / key-value store | Cassandra, DynamoDB |
| Time-series metrics | TSDB | Prometheus, InfluxDB, ClickHouse |
| Analytics on huge data | OLAP / data warehouse | ClickHouse, BigQuery, Redshift |
| Server se client ko real-time push | WebSockets / SSE | Chat, live scores |
| Leaderboard / top-K ranking | Sorted set | Redis ZSET |
| "Ye pehle dekha hai?" kam memory mein | Bloom filter | Crawler URL dedupe |
| Approx unique count (DAU, unique visitors) | HyperLogLog | Redis PFCOUNT |
| Leader election, distributed lock, config | Consensus store | etcd, ZooKeeper |
| Multi-service transaction | Saga + outbox pattern | Order → payment → inventory |
| Traffic distribute, health checks, TLS termination | Load balancer | ALB/NLB, Nginx, Envoy |
| Auth, routing, rate limit ek entry point pe | API gateway | Kong, AWS API Gateway, Spring Cloud Gateway |
| Downstream failure se cascade rokna | Timeouts, retries with backoff + jitter, circuit breaker | Resilience4j |
| Delayed / scheduled jobs | Job scheduler / delay queue | Quartz, SQS delay, Redis ZSET |

## HLD interview checklist (45 minute)

| # | Step | Time | Kya karna hai |
|---|---|---|---|
| 1 | Requirements | ~5 min | Functional (3–5 core features), non-functional (scale, latency, availability vs consistency), kya out of scope hai |
| 2 | Estimates | ~3–5 min | DAU → QPS (avg/peak), read:write ratio, storage/year, bandwidth. Sirf utna jitna design decisions badle |
| 3 | API | ~5 min | Core endpoints: method, path, request/response, status codes, pagination, idempotency key |
| 4 | Data model | ~5 min | Entities, keys, access patterns, SQL vs NoSQL ka reason, partition key |
| 5 | High-level design | ~10 min | Client → LB/gateway → services → cache/DB/queue/blob. Ek request ka path end-to-end walk karo |
| 6 | Deep dives | ~10–15 min | 1–3 hardest parts: hot keys, fan-out, consistency, sharding, failure handling. Interviewer ke hints follow karo |
| 7 | Trade-offs & wrap-up | ~3–5 min | Bottlenecks, single points of failure, monitoring, "agar 10× scale ho jaaye toh?" |

60 minute ka round ho toh extra time deep dives ko do. Har step pe bolte raho: "**Main X choose kar raha hoon kyunki Y; trade-off Z hai.**"
