# Design: Metrics & Monitoring System

Raat ke 2 baje checkout service ka error rate 0.1% se 8% ho gaya. Kisko pata chalega, kitni der mein, aur on-call engineer ke phone pe sahi alert jaayega ya 400 alerts ka toofan? Yeh sab ek **metrics & monitoring system** ka kaam hai: Prometheus, Datadog, Grafana Mimir, Thanos, VictoriaMetrics, M3 jaise systems. Is design mein hum ek internal, company-wide metrics platform banayenge: lakhon services/pods se numbers collect karna, unhe sasti storage mein rakhna, dashboards ke liye fast queries, aur ek alerting pipeline jo sahi insaan ko sahi waqt pe jagaaye.

Yeh problem interviewers ko isliye pasand hai kyunki ek simple dikhne wale "numbers store karo" ke peeche write-heavy storage, compression, cardinality, query fan-out aur alert dedup jaise asli distributed systems problems chhupe hain. Observability ke basics (logs vs metrics vs traces, RED/USE, SLOs) [hld-22](#/topic/hld-22) mein hain; yahan hum us system ko **banayenge** jo metrics sambhalta hai.

## Problem and scope

Hum ek multi-team, single-company metrics platform design kar rahe hain. Har service apne metrics (request count, latency histogram, CPU, queue depth) expose karti hai; platform unhe har 10–15 second mein collect karta hai, store karta hai, PromQL-jaisi query language se query karne deta hai, dashboards render karta hai, aur rules ke basis pe alerts bhejta hai.

Interviewer se poochhne wale clarifying questions, aur jo answers hum assume karenge:

- **Sirf metrics, ya logs aur traces bhi?** Sirf metrics (numeric time series). Logs/traces alag systems hain.
- **Internal platform ya Datadog jaisa multi-tenant SaaS?** Internal, par bahut saari teams ke saath, toh per-team (tenant) limits chahiye.
- **Scale kitna?** ~1 lakh scrape targets (pods/VMs), har target ~500 active series. Lagbhag 5 crore (50M) active series.
- **Resolution aur retention?** 10 second resolution, raw data 15 din, rollups 1–2 saal tak.
- **Alert kitni jaldi?** Problem shuru hone ke ~1–2 minute ke andar on-call tak notification.
- **Push ya pull?** Dono support karenge; default pull (neeche deep dive).

## Requirements

### Functional

- **Ingest**: counters, gauges aur histograms, har sample ke saath labels (`service`, `pod`, `region`, `status`...).
- **Query**: time range + aggregation (`sum by (service)`, `rate()`, percentiles from histograms, `topk`), PromQL-style.
- **Dashboards**: saved panels jo har 30 s–1 min refresh hote hain.
- **Alerting**: rules (`error rate > 5% for 5m`), notifications ko route karna (PagerDuty, Slack, email), dedup, grouping, silences (maintenance window).
- **Retention tiers**: raw → 5-minute rollups → 1-hour rollups, purana data automatically delete.

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Ingest throughput | ~5M samples/s average, ~10M peak | 50M series / 10 s |
| Write availability | 99.9%+, ingest kabhi block nahi hona chahiye | Outage ke time hi metrics sabse zaroori hain |
| Query latency | Last 1 h dashboards p99 < 1 s; 30-day queries < 5 s | Dashboards interactive lagne chahiye |
| Alert delay | Event se notification tak < 2 min | On-call SLA |
| Consistency | Eventual; thoda late ya ek missing sample chalega | Metrics approximate hote hain, AP choose karo ([hld-14](#/topic/hld-14)) |
| Storage efficiency | ~1.5–2 bytes/sample compressed | Raw 16 bytes/sample bahut mehenga |
| Reliability | Monitoring system jo monitor karta hai usse **zyada** reliable | Warna outage mein andhe ho jaoge |

### Out of scope

- Logs search aur distributed tracing (sirf exemplars ka zikr karenge).
- Anomaly detection / ML-based alerting.
- Billing aur multi-company SaaS isolation.
- Agent ka auto-install aur service discovery ka poora design (assume Kubernetes API ya Consul se targets milte hain).

## Back-of-the-envelope estimates

Assumptions bol do, phir numbers ([hld-07](#/topic/hld-07) style, aggressive rounding):

| Quantity | Math | Result (approx) |
|---|---|---|
| Active series | 1 lakh targets × 500 series | **50M series** |
| Samples/s (avg) | 50M / 10 s | **5M samples/s** |
| Samples/s (peak) | deploy waves, extra pods, 2× | ~10M samples/s |
| Raw size, uncompressed | 8 B timestamp + 8 B value = 16 B | 5M × 16 B = 80 MB/s ≈ **7 TB/day** |
| Compressed (Gorilla-style) | ~1.5 B/sample | 5M × 1.5 B = 7.5 MB/s ≈ **650 GB/day** |
| Raw tier, 15 days | 650 GB × 15 | ~10 TB (×3 replicas in ingesters only for recent hours; object storage pe ek copy + S3 ki apni durability) |
| 5-min rollups, 90 days | 50M × 288 points/day × 4 aggregates × ~1.5 B × 90 | ~8 TB |
| 1-hour rollups, 2 years | 5-min tier ka 1/12, 8× lamba | ~5 TB |
| Ingest bandwidth | ~15 B/sample on the wire (labels + snappy) × 5M | ~75 MB/s ≈ 600 Mbps |
| Head (in-memory) index | ~3 KB per active series × 50M × RF 3 | ~450 GB RAM total → ~150 ingesters × 3 GB |

Query side:

| Source | Math | Queries/s (approx) |
|---|---|---|
| Dashboards | 2,000 open dashboards × 20 panels / 30 s refresh | ~1,300 |
| Alert rules | 2 lakh rules / evaluated every 60 s | ~3,300 |
| Ad-hoc (engineers debugging) | spiky | ~100 |

::: tip
Do insights yahan se nikalte hain. Pehla: compression ke bina storage 10× mehenga hai, toh **storage format** design ka dil hai. Doosra: **alert rules dashboards se zyada queries** generate karte hain. Isliye rules ko sasta banana (recording rules, sirf recent data) utna hi zaroori hai jitna dashboards ko fast banana.
:::

## API design

### Collection (pull): har target ek endpoint expose karta hai

```http
GET /metrics HTTP/1.1
Host: checkout-7f9c:8080
```

```text
# TYPE http_requests_total counter
http_requests_total{method="POST",route="/orders",status="200"} 1027345
http_requests_total{method="POST",route="/orders",status="500"} 412
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{route="/orders",le="0.1"} 980211
http_request_duration_seconds_bucket{route="/orders",le="0.5"} 1025002
http_request_duration_seconds_bucket{route="/orders",le="+Inf"} 1027757
http_request_duration_seconds_sum{route="/orders"} 61022.4
http_request_duration_seconds_count{route="/orders"} 1027757
```

Spring Boot mein yeh Micrometer + Actuator (`/actuator/prometheus`) se free mil jaata hai. Collector targets ke labels (`pod`, `namespace`, `region`) khud jodta hai.

### Ingest (push / agent → platform): remote write

```http
POST /api/v1/push HTTP/1.1
Content-Type: application/x-protobuf
Content-Encoding: snappy
X-Scope-OrgID: team-payments
```

```json
{
  "timeseries": [
    {
      "labels": {"__name__": "http_requests_total", "service": "checkout", "status": "500", "pod": "checkout-7f9c"},
      "samples": [{"ts": 1765432800000, "value": 412}, {"ts": 1765432810000, "value": 415}]
    }
  ]
}
```

Response `200` (accepted), `429` (tenant ka ingestion rate ya series limit cross), `400` (bad labels, out-of-order sample). Batching zaroori hai: ek request mein hazaaron samples. `X-Scope-OrgID` tenant identify karta hai.

### Query

```http
GET /api/v1/query_range?query=sum by (status) (rate(http_requests_total{service="checkout"}[5m]))&start=1765429200&end=1765432800&step=30
Authorization: Bearer <token>
```

```json
{
  "status": "success",
  "data": {
    "resultType": "matrix",
    "result": [
      {"metric": {"status": "200"}, "values": [[1765429200, "1520.4"], [1765429230, "1533.9"]]},
      {"metric": {"status": "500"}, "values": [[1765429200, "0.6"], [1765429230, "44.1"]]}
    ]
  }
}
```

`step` decide karta hai kitne points wapas aayenge: 1 h / 30 s = 120 points per series. Query response ka size limit (max series, max points) zaroori hai warna ek galat query pura querier kha jaayegi.

### Alerting and silences

```http
PUT /api/v1/rules/team-payments/checkout
```

```json
{
  "alert": "CheckoutHighErrorRate",
  "expr": "sum(rate(http_requests_total{service=\"checkout\",status=~\"5..\"}[5m])) / sum(rate(http_requests_total{service=\"checkout\"}[5m])) > 0.05",
  "for": "5m",
  "labels": {"severity": "page", "team": "payments"},
  "annotations": {"summary": "Checkout 5xx above 5%", "runbook": "https://wiki/runbooks/checkout-5xx"}
}
```

```http
POST /api/v1/silences
```

```json
{"matchers": [{"name": "service", "value": "checkout"}], "startsAt": "2026-12-11T22:00:00Z", "endsAt": "2026-12-11T23:00:00Z", "createdBy": "oncall-aman", "comment": "DB migration"}
```

## Data model

Metrics ka data model bahut simple hai, par uske upar ka storage bahut clever hai.

**Series identity**: metric name + **sorted** label set. `http_requests_total{service="checkout",status="500",pod="p1"}` ek series hai; `pod="p2"` wali doosri series. Sorted labels ka hash (64-bit) = `series_id`.

| Store | Kya rakhta hai | Tech choice |
|---|---|---|
| Inverted index | `label=value` → sorted posting list of series IDs (`service="checkout"` → [17, 42, 99...]) | Per-block index file + in-memory index for the head ([hld-25](#/topic/hld-25) jaisa) |
| Series table | `series_id` → label set | Index ke saath, per block |
| Chunks | `series_id`, `min_t`, `max_t`, compressed bytes (~120 samples ya ~2 h) | Block files |
| Blocks | 2-hour immutable directories: index + chunks + metadata (min/max time, tenant) | Object storage (S3/GCS), compaction ke baad 24 h / multi-day blocks |
| Rollups | Same block format, 5 min / 1 h resolution, har point pe min, max, sum, count | Object storage |
| Metadata | Rule groups, silences, dashboards, tenant limits | Postgres (chhota, relational, consistent) |
| Alert state | Kaunsa alert pending/firing, kab se | Ruler memory + periodic snapshot; Alertmanager cluster ke andar gossip-replicated |

**Kyun normal SQL DB nahi?** 5M inserts/s with one row per sample = B-tree pe mar jaayega ([hld-09](#/topic/hld-09)). Time series data **append-only, time-ordered, rarely updated** hai; query hamesha "ek label set ki series, ek time range" hoti hai. Isliye custom columnar, compressed, time-partitioned format, jo LSM idea jaisa hai: memory mein head, disk pe immutable blocks, background compaction.

**Partitioning**: write side pe series ko `hash(tenant + series labels)` se ingesters pe baanto (consistent hashing ring, [hld-12](#/topic/hld-12)), RF = 3. Storage side pe data **time** se partitioned hai (2 h blocks), toh purana data delete karna = poora block delete karna: koi row-by-row DELETE nahi.

## High-level design

```mermaid
flowchart LR
    T["Targets (apps, /metrics)"] --> C["Collectors (scrape agents)"]
    P["Push clients (batch jobs)"] --> D
    C -->|remote write| D["Distributors"]
    D -->|"hash ring, RF 3"| I["Ingesters (head + WAL)"]
    I -->|"2h blocks"| S[("Object storage")]
    K["Compactor (merge, downsample, retention)"] --> S
    G["Dashboards"] --> F["Query frontend (split + cache)"]
    F --> Q["Queriers"]
    Q --> I
    Q --> SG["Store gateways"]
    SG --> S
    R["Ruler"] --> Q
    R --> A["Alertmanager cluster"]
    A --> N["PagerDuty, Slack, email"]
```

### Write path

1. **Collectors** (har cluster/zone mein, ya Prometheus agent mode / OpenTelemetry collector) service discovery se targets ki list lete hain aur har 10 s `GET /metrics` karte hain. Har sample pe target labels jod dete hain.
2. Collector samples ko batch karke **distributor** ko remote write karta hai (protobuf + snappy).
3. **Distributor** stateless hai: auth, tenant limits (samples/s, max series, max labels per series), label validation. Phir har series ka hash nikaal ke ring pe 3 ingesters chunta hai aur parallel bhejta hai. 3 mein se 2 ne ack kiya toh success (write quorum, [hld-15](#/topic/hld-15)).
4. **Ingester** sample ko pehle **WAL** (write-ahead log) mein append karta hai (crash recovery), phir in-memory **head block** mein us series ke open chunk mein compress karke daalta hai.
5. Har 2 h ingester head ko ek immutable **block** (index + chunks) banake object storage mein upload karta hai, aur WAL truncate karta hai.
6. **Compactor** background mein 2 h blocks ko 24 h blocks mein merge karta hai, 3 replicas ke duplicate samples hata ke ek copy banata hai (vertical compaction / dedup), 5 m aur 1 h rollups banata hai, aur retention ke bahar wale blocks delete karta hai.

### Read path

1. Dashboard `query_range` bhejta hai **query frontend** ko. Frontend query ko time ke hisaab se (din-din ke) tukdon mein todta hai, results cache check karta hai, aur sirf missing tukde queriers ko deta hai.
2. **Querier** PromQL parse karta hai. Recent data (last ~2–12 h) ke liye ingesters se poochta hai, purane data ke liye **store gateways** se (jo S3 ke blocks ka index cache karke rakhte hain).
3. Dono sources ke results merge + dedup hote hain (3 ingester replicas ke same samples), phir functions (`rate`, `sum by`) apply hote hain.
4. Frontend results cache mein daalta hai aur dashboard ko return karta hai.

### Alert path

1. **Ruler** har rule group ko har 30–60 s querier ke through evaluate karta hai.
2. Result non-empty hai toh alert `pending`; `for: 5m` tak true raha toh `firing`. Firing alerts **Alertmanager** ko bheje jaate hain (har eval pe dobara, jab tak firing hain).
3. Alertmanager dedup, grouping, silences aur routing karke notification bhejta hai.

## Deep dives

### 1. Push vs pull collection

Do models hain, aur interviewer zaroor poochhega "Prometheus pull kyun karta hai jab Datadog/StatsD push karte hain?"

| | Pull (scrape) | Push |
|---|---|---|
| Kaun initiate karta hai | Collector har 10 s target ko call karta hai | App/agent khud server ko bhejta hai |
| "Target zinda hai?" | Free mein: scrape fail = `up == 0` | Data nahi aaya toh: app mara, ya network, ya bas idle? Pata nahi |
| Rate control | Server ke haath mein (interval wahi decide karta hai) | Clients flood kar sakte hain; server ko rate limit karna padta hai |
| Short-lived jobs (cron, Lambda) | Mushkil: job scrape se pehle khatam | Natural fit |
| Firewalls / NAT, edge devices | Collector ko target tak pahunchna padta hai | Outbound connection kaafi hai |
| Debugging | `curl pod:8080/metrics` se dekh lo kya expose ho raha hai | Agent ke andar dekhna padta hai |
| Service discovery | Zaroori (Kubernetes API, Consul) | Zaroori nahi |

**Hamara choice: hybrid.** Cluster ke andar pull (collector har cluster mein, discovery Kubernetes API se), kyunki health detection free hai aur rate server control karta hai. Collector se central platform tak **push (remote write)**, kyunki central platform ko har pod tak network access nahi chahiye aur collectors batch kar sakte hain. Short-lived batch jobs aur serverless functions seedha push karte hain (Pushgateway-style ya OTLP). Yeh basically wahi pattern hai jo Prometheus agent mode, Grafana Alloy / OpenTelemetry collector aur Mimir/Thanos milke follow karte hain.

::: note
Push ka ek chhupa khatra: agar har client fixed time pe push kare (jaise har minute ke :00 second pe), toh server pe har minute ek spike aata hai (thundering herd). Fix: client side jitter. Pull mein collector khud scrapes ko interval ke andar phaila deta hai.
:::

**Collector HA**: ek cluster mein do collectors same targets scrape karte hain (HA pair). Dono ka data distributor tak jaata hai; distributor ek "elected" replica ka data accept karta hai aur doosre ka drop karta hai (HA dedup by `cluster` + `replica` labels), aur leader 30 s tak silent rahe toh doosre pe switch. Isse ek collector restart pe gap nahi aata aur data double bhi nahi hota.

### 2. Time-series storage: compression, blocks, downsampling, retention

Yahan interview jeeta jaata hai. Goal: 5M samples/s likhna, ~1.5 bytes/sample mein rakhna, aur "ek series, ek time range" ko jaldi padhna.

**Head block aur WAL.** Har active series ka ek open chunk memory mein. Naya sample aaya toh WAL mein append (sequential write, sasta), phir chunk mein compress karke daalo. Crash hua toh WAL replay karke head wapas. ~120 samples (10 s interval pe ~20 min) ya 2 h baad chunk "cut" hota hai. Har 2 h head se ek immutable block banta hai. Ye bilkul LSM tree ka pattern hai: memtable + WAL → immutable sorted files → compaction ([hld-09](#/topic/hld-09)).

**Gorilla compression (Facebook ka 2015 paper, Prometheus aur kai TSDBs ka base).** Do observations:

1. **Timestamps lagbhag regular hain.** 10 s interval pe timestamps hain 0, 10, 20, 30... Deltas 10, 10, 10. **Delta of delta** 0, 0, 0. Zero ko ek bit mein likh sakte ho. Thoda jitter (10, 11, 9) ho toh chhote numbers, kuch bits mein.
2. **Values dheere badalti hain.** Consecutive doubles ko XOR karo: same value ka XOR 0 (ek bit), close values ka XOR sirf beech ke kuch bits mein non-zero hota hai (sign, exponent aur upar ke mantissa bits same). Sirf woh "meaningful bits" likho aur leading/trailing zeros ka count.

Result: 16 bytes/sample se ~1.3–2 bytes/sample. 10× sasta storage aur 10× kam disk read. Chhota sa demo:

```java run
import java.util.*;

class Main {
    // Delta-of-delta for timestamps: regular scrapes give mostly zeros.
    static long[] deltaOfDelta(long[] ts) {
        long[] out = new long[ts.length];
        out[0] = ts[0];                       // first timestamp stored raw
        long prevDelta = 0;
        for (int i = 1; i < ts.length; i++) {
            long delta = ts[i] - ts[i - 1];
            out[i] = (i == 1) ? delta : delta - prevDelta;
            prevDelta = delta;
        }
        return out;
    }

    // XOR of consecutive doubles: similar values share sign, exponent and top mantissa bits.
    static int meaningfulBits(double prev, double cur) {
        long x = Double.doubleToLongBits(prev) ^ Double.doubleToLongBits(cur);
        if (x == 0) return 0;                 // identical value: Gorilla writes a single 0 bit
        return 64 - Long.numberOfLeadingZeros(x) - Long.numberOfTrailingZeros(x);
    }

    public static void main(String[] args) {
        long[] ts = {1700000000L, 1700000015L, 1700000030L, 1700000045L, 1700000061L, 1700000075L};
        System.out.println("timestamps     : " + Arrays.toString(ts));
        System.out.println("delta-of-delta : " + Arrays.toString(deltaOfDelta(ts)));

        double[] cpu = {42.0, 42.0, 42.5, 43.0, 43.0, 41.5};
        StringBuilder sb = new StringBuilder();
        for (int i = 1; i < cpu.length; i++) {
            if (i > 1) sb.append(", ");
            sb.append(meaningfulBits(cpu[i - 1], cpu[i]));
        }
        System.out.println("xor meaningful bits (of 64): [" + sb + "]");
    }
}
```

```output
timestamps     : [1700000000, 1700000015, 1700000030, 1700000045, 1700000061, 1700000075]
delta-of-delta : [1700000000, 15, 0, 0, 1, -2]
xor meaningful bits (of 64): [0, 1, 2, 0, 3]
```

Timestamps mein 15 s ka regular interval tha, toh delta-of-delta zyada tar 0 hai (ek scrape 1 s late hua toh 1 aur -2). CPU values ke XOR mein 64 mein se sirf 0–3 bits "meaningful" hain. Real encoder inhe variable-length bit codes mein pack karta hai.

::: warn
Counters ko kabhi raw value se graph mat karo. `http_requests_total` sirf badhta hai (aur pod restart pe 0 pe reset hota hai). Query hamesha `rate()` ya `increase()` se karo, jo resets detect karke handle karte hain. Interview mein yeh bolna batata hai ki tumne real monitoring use ki hai.
:::

**Blocks aur compaction.** 2 h blocks object storage mein jaate hain. Compactor:

- 2 h → 24 h → multi-day blocks merge karta hai (kam files = kam index lookups per query).
- 3 replicas ke duplicate samples hatata hai (same series + same timestamp = ek sample).
- Har block ka apna inverted index hota hai, toh query sirf un blocks ko kholti hai jinki time range overlap karti hai.

**Downsampling (rollups).** 1 saal ka graph 10 s resolution pe = 31 lakh points per series; browser 1,000 pixels dikha sakta hai. Toh compactor 5 m aur 1 h rollups banata hai. Har rollup point pe **sirf average mat rakho**: `min`, `max`, `sum`, `count` rakho. Kyun? Average se spike chhup jaata hai (1 h mein 10 s ka 100% CPU spike average mein 1% lagega), aur `sum`/`count` se baad mein sahi average aur rate dobara nikal sakte ho. Counters ke liye rollup mein counter ki value (reset-adjusted) rakho, taaki `rate()` rollup pe bhi chale.

**Retention tiers.**

| Tier | Resolution | Retention | Kahan | Use |
|---|---|---|---|---|
| Hot | raw 10 s | last ~12 h | Ingester memory + local SSD | Alerts, live dashboards |
| Warm | raw 10 s | 15 days | Object storage + store gateway cache | Incident debugging |
| Cold | 5 min | 90 days | Object storage | Weekly/monthly trends |
| Archive | 1 h | 2 years | Object storage (infrequent access class) | Capacity planning, YoY |

Querier `step` dekh ke tier chunta hai: 30-day graph with 1 h step → 1 h rollups padho, raw ko haath bhi mat lagao. Retention = compactor puraane blocks delete karta hai. Per-tenant retention bhi possible (payments team 1 saal raw maange toh unka bill).

### 3. Cardinality: monitoring systems ka silent killer

**Cardinality** = kitni unique series hain. Har unique label combination ek nayi series hai, aur har series memory (head index), index size aur query cost leti hai.

Ek developer ne label daal diya `user_id`:

```text
http_requests_total{route="/orders", status="200", user_id="u_81726354"}
```

Ab series count = routes × statuses × **users**. 20 routes × 5 statuses × 1 crore users = 100 crore series. Ingesters ka RAM khatam, poore platform ka outage, sab teams ke liye. Yeh asli incidents ka #1 reason hai.

**Defense in layers:**

1. **Guidelines**: labels sirf bounded values ke liye (status code, route template, region). Unbounded values (user ID, order ID, full URL with IDs, email, trace ID) **kabhi label nahi**. Woh logs ya traces mein jaate hain. Route mein bhi `/orders/{id}` template use karo, `/orders/98213` nahi.
2. **Per-tenant limits at the distributor**: max active series per tenant (jaise 50 lakh), max series per metric name, max label value length, max labels per series. Limit cross hui toh naye series `429` ke saath reject, purane chalte rahein. Ek team ki galti se doosri teams ka data nahi marta.
3. **Detection**: har tenant aur har metric ka active series count khud ek metric hai. "Series count 1 h mein 3× badha" pe alert, aur top-10 highest-cardinality metrics/labels ka dashboard (HyperLogLog se cheaply count, [hld-23](#/topic/hld-23)).
4. **Relabeling / drop rules** collector pe: koi known-bad label (`user_id`) aate hi strip kar do, ya poora metric drop.
5. **Churn**: Kubernetes mein har deploy naye pod names laata hai, toh `pod` label wali series har deploy pe nayi ho jaati hain. Active series kam rehti hain par **total series in a block** badhti hai. Isliye index design aur limits dono "active" aur "per-day" series dono dekhte hain.

::: interview
"Cardinality problem kaise handle karoge?" pe teen cheezein bolo: unbounded labels ban karo (education + relabel), per-tenant series limits distributor pe enforce karo, aur cardinality ko khud monitor karo. Bonus: high-cardinality debugging ke liye exemplars (sample ke saath ek trace ID attach) use karo, label nahi.
:::

### 4. Query engine, aggregation and dashboard caching

Query `sum by (status) (rate(http_requests_total{service="checkout"}[5m]))` over last 6 h, step 30 s. Andar kya hota hai:

1. **Index lookup**: `__name__="http_requests_total"` ki posting list ∩ `service="checkout"` ki posting list. Dono sorted hain, toh intersection merge-join se O(n). Result: maan lo 2,000 series (har pod × route × status).
2. **Chunk fetch**: in 2,000 series ke chunks jo 6 h + 5 m window overlap karte hain. Recent 2 h ingesters se, baaki store gateways se (S3 se, beech mein chunk cache).
3. **Per-series function**: har series pe har step pe `rate()` (5 m window, counter resets handle).
4. **Aggregation**: `sum by (status)`: 2,000 series → 5 series. Yeh step parallel ho sakta hai.

**Scale tricks:**

- **Time splitting**: query frontend 7-day query ko 7 one-day queries mein todta hai aur alag queriers pe parallel chalata hai.
- **Shard splitting**: `sum` jaise associative aggregations ko series shards mein todo (shard 1..16 pe partial sums, phir sum of sums). Map-reduce jaisa.
- **Pushdown**: aggregation jitna data ke paas ho sake utna (ingesters/store gateways pe partial aggregation) taaki network pe kam series aayein.
- **Recording rules**: jo expensive query baar baar chalti hai (har dashboard aur alert mein "checkout error ratio"), use har minute ek baar compute karke nayi chhoti series ki tarah store karo: `job:checkout_error_ratio:rate5m`. Dashboard aur alert dono us ek series ko padhte hain. Yeh alerts ki 3,300 QPS ko bahut sasta bana deta hai.
- **Limits**: per query max series touched, max chunks, max bytes, timeout. Galat query fail ho, platform nahi.

**Percentiles ka trap.** p99 latency kaise aggregate karoge across 200 pods? **Percentiles ka average galat hai.** Har pod ka p99 average karne se overall p99 nahi milta. Isliye apps histograms expose karte hain (bucket counters); query pehle sab pods ke buckets `sum` karti hai, phir `histogram_quantile(0.99, ...)` lagati hai. Native/exponential histograms (Prometheus aur OpenTelemetry mein) yeh kam storage mein aur better accuracy ke saath karte hain.

**Dashboard caching.** Dashboards ka pattern bahut cache-friendly hai: same query, har 30 s, time window thoda aage khiska.

- Query frontend `step` ke multiple pe start/end **align** karta hai (taaki 10:00:07 aur 10:00:21 ke requests same cache key banayein).
- Result ko per-day tukdon mein cache karo (key = tenant + query + step + day). Kal ka data badalta nahi, toh cache hit; sirf aaj ka last tukda (ya sirf last few minutes) recompute hota hai. 24 h dashboard refresh mein sirf last 30 s ka naya kaam.
- Bahut recent data (last ~10 min) cache mat karo ya chhota TTL do, kyunki late samples aa sakte hain.
- Cache Memcached/Redis cluster mein ([hld-13](#/topic/hld-13)). Chunk cache aur index cache store gateways ke paas alag.

Effect: 1,300 dashboard queries/s mein se zyada tar 90%+ data cache se aata hai.

### 5. Alerting pipeline: rules, dedup, routing, silencing

```mermaid
sequenceDiagram
    participant R as Ruler
    participant Q as Querier
    participant A as Alertmanager
    participant P as PagerDuty
    R->>Q: eval error_ratio > 0.05 (every 60s)
    Q-->>R: 3 series above threshold
    Note over R: state = pending, start "for 5m" timer
    R->>Q: eval again (5 min later)
    Q-->>R: still true
    R->>A: firing alerts (re-sent every eval)
    Note over A: dedup, group by alertname+service, wait 30s
    A->>P: one notification "3 pods: CheckoutHighErrorRate"
    R->>A: resolved
    A->>P: resolve incident
```

**Rule evaluation (Ruler).** Rule groups ko ruler instances mein shard karo (tenant/group hash ring pe), taaki 2 lakh rules ek machine pe na hon. Har group ek interval pe evaluate hota hai. `for: 5m` flapping se bachata hai: 1 eval pe spike = koi page nahi. Rules sirf recent data padhte hain (ingesters), toh fast. Ruler ka state (kaunsa alert kab se pending) restart pe kho na jaaye, isliye ek internal series (`ALERTS_FOR_STATE` jaisi) mein store karke restore karo.

**Alertmanager ke kaam:**

| Step | Kya karta hai | Example |
|---|---|---|
| Dedup | Same labels wala alert baar baar aaye toh ek hi | Ruler har 60 s firing bhejta hai; notification ek |
| Grouping | Related alerts ko ek notification mein | 40 pods ka same alert → ek page "40 pods" |
| Group timing | `group_wait` (pehli notification se pehle ruko taaki baaki alerts jud jaayein), `group_interval`, `repeat_interval` | 30 s wait, 5 m interval, 4 h repeat |
| Inhibition | Bada alert chhote ko dabaata hai | "Region down" firing hai toh us region ke 300 service alerts mat bhejo |
| Silences | Matchers + time window, manually banaye | Planned DB migration mein checkout alerts chup |
| Routing | Labels ke basis pe tree: `severity=page` → PagerDuty, `team=payments` → unka Slack | |

**HA without double pages.** Alertmanager 3 replicas mein chalta hai; ruler har alert **sabhi** replicas ko bhejta hai (ek mara toh bhi alert na khoye). Replicas gossip protocol se notification log aur silences share karte hain, aur har replica apni position ke hisaab se thoda ruk ke bhejta hai: pehla replica bhej deta hai, doosra log mein dekhta hai "already sent" aur skip karta hai. Network partition mein kabhi double notification ho sakti hai: yeh jaan boojh ke liya gaya trade-off hai. **Duplicate page chalega, missed page nahi** (AP choice).

**Meta-monitoring.** Monitoring system khud gir gaya toh alert kaun bhejega? Do cheezein:

- **Watchdog / dead man's switch**: ek alert jo hamesha firing rehta hai (`vector(1)`), ek external service (doosre cloud/region mein) ko har minute ping karta hai. Ping ruk gaya = pipeline toot gayi → external service page karti hai.
- Platform ko ek chhota, independent second Prometheus monitor kare (alag failure domain mein).

**Alert quality.** Interviewer L5 signal ke liye yeh sunna chahta hai: symptom pe alert karo (user-facing error rate, latency SLO burn rate), cause pe nahi (CPU 80%). SLO burn-rate alerts (fast burn 1 h window + slow burn 6 h window) noise kam karte hain. Details [hld-22](#/topic/hld-22) mein.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Collection | Pull (scrape) | Push | Hybrid: cluster ke andar pull (health + rate control), central tak remote-write push, batch jobs push |
| Storage engine | General DB (Cassandra/Postgres rows) | Custom TSDB (head + WAL + compressed blocks) | Custom TSDB: 10× compression, time-partitioned delete, sequential writes. Cassandra-based TSDBs (purane designs) kaam karte the par compression aur query mein kamzor |
| Long-term storage | Local disks on ingesters | Object storage (S3) + store gateways | Object storage: sasta, durable, compute aur storage alag scale. Cost: thodi zyada query latency, caching se fix |
| Consistency | Strong (quorum read + write) | Eventual, write to 3 / ack 2, dedup at read | Eventual: metrics ke liye availability > precision ([hld-14](#/topic/hld-14)) |
| Rollup content | Sirf average | min/max/sum/count | min/max/sum/count: spikes na chhupe, averages dobara nikal sakein |
| Expensive queries | Har baar raw se compute | Recording rules | Recording rules for hot queries (alerts + dashboards); ad-hoc raw se |
| Alert HA | Single Alertmanager | Clustered with gossip | Clustered: missed page se duplicate page better |
| Multi-tenancy | Har team ka alag cluster | Shared cluster + per-tenant limits | Shared + limits: sasta, ek platform team; noisy neighbour limits se control |

## Failures, bottlenecks and scaling

**10× scale pe kya tootega:**

- **Ingester memory** (head index). 500M series × 3 KB × 3 = petabyte nahi par ~4.5 TB RAM. Fix: zyada ingesters (ring pe add karo, consistent hashing se kam movement), shorter head window, aur sabse zaroori: cardinality limits.
- **Store gateway index lookups** on big blocks. Fix: blocks ko series ke hisaab se bhi shard karo (split compaction), index-header cache.
- **Alert rules evaluation**: 20 lakh rules. Fix: ruler sharding + recording rules.
- **Query fan-out**: ek query sab ingesters ko touch karti hai. Fix: shuffle sharding (har tenant ke series ingesters ke ek chhote subset pe), taaki ek tenant ki heavy query sab ko slow na kare.

**Hot spots:**

- Ek bahut bada tenant ya ek metric jiske crore series hain. Per-tenant shuffle sharding + series limits.
- Deploy storms: 5,000 pods ek saath restart → series churn spike. Limits "new series per second" pe bhi.

**Failure scenarios:**

| Failure | Effect | Recovery |
|---|---|---|
| Ek ingester crash | 1/3 replicas gaye, writes 2/3 quorum se chalte rahe | Restart pe WAL replay; ring pe tokens wapas |
| Do ingesters ek saath (same zone) | Kuch series ke liye quorum fail | Zone-aware replication: 3 replicas 3 AZ mein |
| Object storage slow | Purani queries slow, ingest nahi rukta | Ingesters local disk pe blocks rakh ke upload retry |
| Collector down | Us cluster ka data gap, `up` metric missing | HA pair; "absent(up{cluster=...})" alert |
| Distributor overloaded | 429s, collectors retry with backoff | Autoscale (stateless); collectors buffer locally (WAL in agent) |
| Alertmanager partition | Possible duplicate notifications | Accepted; dedup by incident key in PagerDuty |
| Poora platform down | Koi alert nahi | Watchdog alert + external dead man's switch |

**Monitor the monitor:** ingest samples/s per tenant, rejected samples (by reason), active series per tenant, ingester memory, WAL replay time, query p99 by tenant, rule evaluation duration and missed evaluations, Alertmanager notification failures, end-to-end "sample ingested to queryable" lag.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope: metrics only, internal, scale (series count, interval), retention, alert latency. Push vs pull ka zikr |
| 5–9 | Estimates: 50M series, 5M samples/s, 16 B vs 1.5 B per sample, alert queries > dashboard queries |
| 9–13 | APIs: /metrics exposition, remote write, query_range, rules, silences |
| 13–22 | High-level diagram: collectors → distributors → ingesters (WAL + head) → object storage → compactor; query frontend → queriers; ruler → Alertmanager |
| 22–38 | Deep dives: storage + compression + downsampling (must), cardinality (must), alerting pipeline; then query caching if time |
| 38–43 | Failures and scaling: ingester loss, zone-aware RF 3, tenant limits, meta-monitoring |
| 43–45 | Recap trade-offs, answer follow-ups |

**L4 (SDE-2) answer must cover:** labels/series model, pull vs push with reasons, write path with replication, time-partitioned storage with retention, downsampling, rule evaluation with `for` and Alertmanager-style dedup/routing, basic numbers.

**What makes it L5:** Gorilla-style compression with real reasoning, cardinality as the core operational risk with concrete limits, recording rules because alerts dominate query load, results caching aligned to step, percentile aggregation via histograms, AP choices made explicitly (duplicate page better than missed page), shuffle sharding for noisy tenants, and meta-monitoring.

**Common follow-ups:**

- *"Late ya out-of-order samples aaye toh?"* Head block ek chhoti out-of-order window accept kar sakta hai (configurable, jaise 10–30 min); usse purane samples reject karke counter metric mein count karo.
- *"Ek series kitni der mein queryable hoti hai?"* Ingester head mein likhte hi, seconds mein. Isliye alerts recent data ke liye ingesters padhte hain.
- *"Exactly-once chahiye?"* Nahi. Retry pe same series + same timestamp dobara aaya toh dedup ho jaata hai (idempotent by design).
- *"Logs se metrics kyun nahi bana lete?"* Bana sakte ho (log-based metrics), par har request ka log store karna 100× mehenga; metrics pre-aggregated hote hain.
- *"Multi-region?"* Har region ka apna stack (ingest local, latency kam, blast radius kam), global view ke liye federated querier jo region stacks ko fan-out kare.

## Quick recap

- Series = metric name + sorted labels; har unique combination ek series; 50M active series × 10 s = 5M samples/s.
- Write path: collectors (pull) → distributors (limits, hash ring) → ingesters (WAL + in-memory head, RF 3, ack 2) → 2 h immutable blocks in object storage → compactor (merge, dedup, downsample, retention).
- Gorilla compression: timestamps ka delta-of-delta (mostly 0), values ka XOR (few meaningful bits): ~16 B se ~1.5 B per sample.
- Rollups mein min/max/sum/count rakho, sirf average nahi; retention tiers step ke hisaab se padhe jaate hain.
- Cardinality #1 operational risk: unbounded labels (user_id, order_id) ban, per-tenant series limits, cardinality ko khud monitor karo.
- Query: inverted index se series, chunks fetch, per-series functions, aggregate; time + shard splitting; recording rules hot queries ke liye.
- Percentiles average mat karo; histogram buckets sum karke `histogram_quantile`.
- Dashboards: step-aligned, per-day results cache; sirf recent tukda recompute.
- Alerting: ruler (pending → firing with `for`), Alertmanager (dedup, group, inhibit, silence, route), clustered with gossip; duplicate page chalega, missed nahi.
- Meta-monitoring: watchdog alert + external dead man's switch.

::: card
@q Metrics system mein "series" kya hoti hai aur cardinality kyun matter karti hai?
@a Series = metric name + sorted label set; har unique label combination alag series hai. Har series memory (head index), index aur query cost leti hai. Cardinality = unique series ki count. Ek unbounded label (user_id) series ko crore mein le jaata hai aur ingesters ka RAM khatam karke poora platform gira sakta hai.
:::

::: card
@q Pull vs push metrics collection: fayde aur nuksaan?
@a Pull: target health free mein milta hai (scrape fail = up 0), rate server control karta hai, curl se debug easy; par short-lived jobs aur NAT ke peeche targets mushkil. Push: batch jobs/serverless/edge ke liye natural, par "data nahi aaya" ka matlab ambiguous aur clients flood kar sakte hain. Practical answer: cluster ke andar pull, central tak remote-write push, batch jobs push.
:::

::: card
@q Gorilla-style compression kaise kaam karta hai?
@a Timestamps regular interval pe hote hain, toh delta-of-delta mostly 0 hota hai aur ek bit mein store hota hai. Values dheere badalti hain, toh consecutive doubles ka XOR mostly zero bits hota hai; sirf meaningful bits aur leading/trailing zero count store karo. Result ~16 bytes/sample se ~1.3–2 bytes/sample.
:::

::: card
@q TSDB ka write path LSM tree se kaise milta hai?
@a Naya sample pehle WAL mein append (crash recovery), phir in-memory head block ke open chunk mein. Har ~2 h head ek immutable block (index + chunks) ban ke object storage jaata hai, WAL truncate hota hai. Compactor background mein blocks merge karta hai, replicas dedup karta hai, rollups banata hai. Memtable + WAL + immutable files + compaction, same LSM idea.
:::

::: card
@q Downsampling mein sirf average kyun nahi rakhte?
@a Average spikes ko chhupa deta hai: 1 h mein 10 s ka 100% CPU spike average mein ~1% lagega. Isliye har rollup point pe min, max, sum aur count rakho. Max se spike dikhta hai, sum/count se sahi average dobara nikalta hai, aur counters ke liye reset-adjusted value se rate chalta rahe.
:::

::: card
@q Cardinality explosion se platform ko kaise bachaoge?
@a Layers mein: (1) unbounded values (user ID, order ID, full URL) label nahi banenge, woh logs/traces mein jaayenge; (2) distributor pe per-tenant max active series, max series per metric, max labels enforce, limit pe naye series 429; (3) collector pe relabel/drop rules; (4) cardinality ko khud metric bana ke alert karo (series count 3× badha).
:::

::: card
@q 200 pods ka overall p99 latency kaise nikaaloge?
@a Pods ke p99 ka average galat hai, percentiles average nahi hote. Apps histogram buckets (counters) expose karte hain; query pehle sab pods ke bucket rates sum karti hai, phir histogram_quantile(0.99, ...) lagati hai. Native/exponential histograms yeh kam storage aur better accuracy mein karte hain.
:::

::: card
@q Recording rules kya hain aur kyun zaroori hain?
@a Expensive query jo baar baar chalti hai (error ratio across 2,000 series) use har minute ek baar compute karke ek nayi chhoti series ke roop mein store karna. Dashboards aur alerts us ek series ko padhte hain. Large platforms mein alert evaluation dashboards se zyada query load banata hai, toh yeh bada saving hai.
:::

::: card
@q Dashboard queries ko cache kaise karte ho?
@a Query frontend start/end ko step ke multiple pe align karta hai taaki same cache key bane, query ko per-day tukdon mein todta hai aur har tukda cache karta hai. Purane din badalte nahi toh hit; sirf aaj ka recent tukda recompute hota hai. Last ~10 min cache nahi ya chhota TTL, kyunki late samples aa sakte hain.
:::

::: card
@q Alertmanager kya kya karta hai?
@a Dedup (ruler har eval pe firing bhejta hai, notification ek), grouping (40 pods ka alert ek page), group_wait/interval/repeat timing, inhibition (region down hai toh uski services ke alerts dabao), silences (maintenance window), aur labels ke basis pe routing (severity=page → PagerDuty, team → Slack).
:::

::: card
@q Alerting HA mein duplicate vs missed notification ka trade-off kya hai?
@a Alertmanager 3 replicas mein chalta hai, ruler sabko alerts bhejta hai, replicas gossip se notification log share karte hain aur staggered delay se bhejte hain. Partition mein double notification ho sakti hai. Yeh jaan boojh ke AP choice hai: duplicate page chalega, missed page nahi.
:::

::: card
@q Monitoring system khud down ho gaya toh kaise pata chalega?
@a Watchdog alert jo hamesha firing rehta hai aur ek external service (alag region/provider) ko har minute ping karta hai. Ping ruk gaya toh external service page karti hai (dead man's switch). Saath mein ek chhota independent monitoring instance alag failure domain mein platform ko monitor kare.
:::

::: quiz
@q 50M active series, har 10 second pe ek sample. Average ingest rate kya hai?
@options
- 50,000 samples/s
- 500,000 samples/s
- 5M samples/s
- 50M samples/s
@answer 3
@explain 50M series / 10 s = 5M samples/s. Uncompressed 16 B/sample pe yeh ~7 TB/day hai, compressed ~1.5 B pe ~650 GB/day.
:::

::: quiz
@q Gorilla-style timestamp compression mostly 0 kyun store karti hai?
@options
- Kyunki timestamps hamesha 0 se shuru hote hain
- Kyunki regular scrape interval pe consecutive deltas same hote hain, toh delta-of-delta 0 hota hai
- Kyunki timestamps ko store hi nahi kiya jaata
- Kyunki XOR of timestamps hamesha 0 hota hai
@answer 2
@explain 10 s interval pe deltas 10, 10, 10 hain, unka difference 0. Zero ek bit mein likha jaata hai. XOR values ke liye use hota hai, timestamps ke liye delta-of-delta.
:::

::: quiz
@q Ek developer ne `user_id` ko metric label bana diya. Sabse bada risk kya hai?
@options
- Query thodi slow hogi
- Series count users ke saath multiply hoga, ingester memory khatam, platform-wide outage
- Dashboard mein colors kam pad jaayenge
- Kuch nahi, labels free hain
@answer 2
@explain Har unique label combination ek nayi series hai. Unbounded label cardinality explode karta hai. Fix: per-tenant series limits, relabel/drop, aur aise IDs ko logs/traces mein rakho.
:::

::: quiz
@q 200 pods ka overall p99 latency nikalne ka sahi tarika?
@options
- Har pod ka p99 lo aur average karo
- Har pod ka p99 lo aur max lo
- Sab pods ke histogram buckets sum karo, phir histogram_quantile lagao
- Sirf sabse busy pod ka p99 dekho
@answer 3
@explain Percentiles average ya combine nahi hote. Buckets counters hain, unhe sum karna valid hai, aur combined distribution se quantile nikalta hai.
:::

::: quiz
@q Alert rule mein `for: 5m` ka kya fayda hai?
@options
- Alert 5 minute baad automatically resolve ho jaata hai
- Rule har 5 minute mein evaluate hota hai
- Condition lagataar 5 minute true rahe tabhi alert firing hota hai, isse ek-baar ke spike pe page nahi jaata
- Notification 5 minute ke liye silence ho jaati hai
@answer 3
@explain Pehle eval pe alert pending hota hai, condition 5 minute tak true rahi toh firing. Flapping aur false pages kam hote hain.
:::

::: quiz
@q Region-level outage pe 300 service alerts ki jagah ek hi page bhejne ka feature kaunsa hai?
@options
- Silence
- Inhibition (ek bada alert related chhote alerts ko dabaata hai)
- Recording rule
- Downsampling
@answer 2
@explain Inhibition rule: "region down" firing hai toh usi region ke matching alerts suppress. Silence manual aur time-bound hota hai; recording rule query precompute karta hai.
:::

::: quiz
@q 30-day dashboard with 1-hour step ke liye querier ko kya padhna chahiye?
@options
- Raw 10 s data, taaki precision maximum ho
- 1-hour rollups (min/max/sum/count), raw ko touch kiye bina
- Sirf ingesters ka head block
- WAL files
@answer 2
@explain Step 1 h hai toh har point ek ghante ka hai; raw padhna 360× zyada data hai. Querier step dekh ke sahi retention tier chunta hai.
:::
