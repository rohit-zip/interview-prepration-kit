# Design: Ad Click Aggregator

Online ads ka paisa clicks se aata hai: advertiser har click ke liye pay karta hai (CPC), toh har click **ginna** sirf analytics nahi, **billing** hai. Ek click do baar gina = advertiser se zyada paisa liya (complaint, refund, trust gaya). Ek click miss hua = apna paisa gaya. Upar se advertiser dashboard pe "last 5 minute mein mere ad pe kitne clicks" near real-time dekhna chahta hai, taaki budget aur bids adjust kar sake.

"Design an ad click aggregator" isliye ek favourite **streaming** interview problem hai: 1 arab clicks/day ko ingest karo, per ad per minute count karo, duplicates hatao, late aane wale events sambhalo, aur results ko fast query ke liye store karo. Is chapter ke naye shabd: **tumbling window, event time vs processing time, watermark, late events, exactly-once, lambda vs kappa**. Kafka ka base [hld-18](#/topic/hld-18) mein hai, idempotency [hld-17](#/topic/hld-17) mein, aur HyperLogLog [hld-23](#/topic/hld-23) mein.

## Problem and scope

User kisi website ya app pe ad dekhta hai aur click karta hai. Humara system us click ko record karta hai, user ko advertiser ke landing page pe bhejta hai, aur clicks ko **per ad, per minute** aggregate karta hai. Advertisers dashboard/API se query karte hain: "ad X ke clicks pichle 1 ghante, per minute", "mere campaign ke top 10 ads aaj", country/device ke filters ke saath. Billing system daily final counts leta hai.

Clarifying sawaal:

- **Scale?** ~1 arab (1B) clicks/day, ~1 crore (10M) active ads.
- **Query granularity?** Minute-level last 90 days tak, uske baad hourly/daily rollups.
- **Freshness?** Dashboard pe data ~1–2 minute purana chalega. Billing ke liye accuracy > freshness.
- **Accuracy?** Billing ke liye counts exact hone chahiye (no double count, no loss); dashboard pe minute-level thoda corrections ke saath chalega.
- **Fraud / bot filtering?** Simple rules (same user ka same ad pe repeated click) hum karenge; ML-based fraud detection out of scope.
- **Impressions bhi?** Out of scope (woh clicks se 100× zyada hote hain, design same rahega, bas bada).

## Requirements

### Functional

1. **Click record + redirect**: click pe event log karo aur user ko advertiser URL pe redirect karo.
2. **Aggregate**: per `ad_id` per minute click count, dimensions: country, device, placement.
3. **Query API**: ad / campaign / advertiser ke liye time range + granularity (minute/hour/day) + filters; top-N ads by clicks.
4. **Dedup**: same click (retry, double-tap, replay) ek hi baar gina jaaye.
5. **Billing feed**: daily final, reconciled counts per ad.

### Non-functional

| Property | Target |
|---|---|
| Redirect latency | p99 < 50 ms (user wait kar raha hai) |
| Ingest | ~12K clicks/s avg, ~60K/s peak, no click lost |
| Aggregation freshness | Minute window result ~1–2 min mein queryable |
| Query latency | p99 < 500 ms for dashboard queries |
| Correctness | Billing counts exact (dedup + reconciliation); dashboard eventually exact |
| Availability | Click redirect 99.99% (redirect toota = advertiser ka traffic gaya) |

### Out of scope

- Ad serving, auctions aur bidding (kaunsa ad dikhana hai).
- ML fraud detection, impressions pipeline, conversion tracking.
- Advertiser billing/invoicing itself (hum sirf counts dete hain).

## Back-of-the-envelope estimates

| Quantity | Calculation | Result (approx) |
|---|---|---|
| Clicks/day | given | 1B |
| Avg ingest QPS | 10^9 / 10^5 s | **~10K/s** (say 12K) |
| Peak ingest QPS | ~5× avg (festive sale, prime time) | **~60K/s** |
| Raw event size | clickId, adId, userId, ip, ua, ts, country, device... | ~500 B |
| Raw data/day | 10^9 × 500 B | **~500 GB/day** |
| Kafka (7-day retention, RF 3) | 500 GB × 7 × 3 | **~10 TB** |
| Raw archive (data lake) | 500 GB × 365, compressed ~5× | ~40 TB/year |
| Clicks per minute | 10^9 / 1440 | ~700K/min |
| Aggregate rows per minute | ~300K distinct ads with clicks × ~3 dim combos | **~1M rows/min** |
| Aggregate storage (minute-level) | 1M × 50 B × 1440 | ~70 GB/day, 90 days ≈ **~6 TB** (columnar compression shrinks it a lot) |
| Dedup state (1 hour of click IDs) | 12K/s × 3600 × ~50 B | **~2–5 GB** across the stream job (rough) |

Decisions:

- 60K/s writes aur 500 GB/day raw → seedha SQL DB mein har click insert karna aur `GROUP BY` chalana nahi chalega. **Kafka + stream processor** chahiye.
- Aggregates se query karo, raw se nahi: 1B raw rows/day ke upar dashboard query har baar slow hogi. Pre-aggregated minute rows ~1000× chhote hain.
- Raw events phir bhi **data lake mein rakho**: billing disputes, reprocessing, aur batch reconciliation unke bina possible nahi.

## API design

**Click endpoint** (user ka browser/app hit karta hai):

```http
GET /c?ad=ad_9f3&imp=imp_7Hk2Qx&ctx=web-home-top&sig=4b1f0c...
→ 302 Found
  Location: https://advertiser.example/landing?utm_source=ourads&click_id=clk_01JF3M
```

- `imp` = impression ID, ad serve karte waqt server ne banaya tha. `clickId` isi se derive hota hai, toh same impression ka double-click same `clickId` dega (dedup key).
- `sig` = HMAC(ad, imp, ctx, secret): koi URL se `ad` badal ke fake clicks kisi aur ad pe na daal sake.

**Query API** (advertiser dashboard, auth: advertiser token, sirf apne ads):

```http
GET /v1/ads/ad_9f3/clicks?from=2026-12-11T10:00Z&to=2026-12-11T11:00Z&granularity=MINUTE&groupBy=country
```

```json
{
  "adId": "ad_9f3",
  "granularity": "MINUTE",
  "series": [
    { "windowStart": "2026-12-11T10:00:00Z", "country": "IN", "clicks": 412 },
    { "windowStart": "2026-12-11T10:01:00Z", "country": "IN", "clicks": 398 }
  ],
  "dataCompleteUntil": "2026-12-11T10:58:00Z"
}
```

```http
GET /v1/advertisers/adv_12/top-ads?from=2026-12-11T00:00Z&to=2026-12-11T12:00Z&limit=10
```

`dataCompleteUntil` important hai: watermark ke peeche ka data "final-ish" hai, uske aage ka partial. Dashboard ye line dikha sakta hai. Bade ranges ke liye granularity automatically hour/day (max points ~1500 per series).

## Data model

**1. Raw click event** (Kafka topic `raw-clicks`, phir data lake mein Parquet, partitioned by `date/hour`):

```json
{
  "clickId": "clk_01JF3M", "impressionId": "imp_7Hk2Qx", "adId": "ad_9f3",
  "campaignId": "cmp_44", "advertiserId": "adv_12",
  "userId": "u_8812", "ipHash": "a91c...", "device": "ANDROID", "country": "IN",
  "placement": "web-home-top", "eventTime": "2026-12-11T10:00:42.120Z",
  "receivedAt": "2026-12-11T10:00:42.180Z"
}
```

**2. Aggregated table** (OLAP store: Apache Pinot / Druid / ClickHouse):

| Column | Note |
|---|---|
| window_start | minute, time column (partition/segment by day) |
| ad_id, campaign_id, advertiser_id | dimensions (denormalized, taaki joins na lagein) |
| country, device, placement | dimensions |
| clicks | metric (sum) |
| unique_users_hll | optional HyperLogLog sketch for approximate unique clickers |
| version / is_final | stream vs batch-corrected row |

Primary/upsert key: `(window_start, ad_id, country, device, placement)`. Sink isi key pe **upsert** karta hai, toh same window dobara likhna idempotent hai.

Rollups: `ad_clicks_hour`, `ad_clicks_day` (OLAP stores ye background mein bana dete hain, ya stream job alag window sizes emit kare). Minute data 90 days, hour 2 saal, day forever.

**3. Billing table** (SQL, source for invoicing): `(date, ad_id, final_clicks, source=BATCH, reconciled_at)`.

DB choice: aggregates ke liye **columnar OLAP** kyunki queries hain "sum over time range, group by dimension, filter by advertiser": columnar scan + compression + pre-aggregation isme best ([hld-08](#/topic/hld-08)). Billing ke liye chhota relational DB.

## High-level design

```mermaid
flowchart LR
    U["User click"] --> CS["Click service"]
    CS -->|"302 redirect"| U
    CS --> K[["Kafka: raw-clicks"]]
    K --> F["Stream job (Flink)"]
    F --> O[("OLAP store")]
    F -->|"late events"| L[["Kafka: late-clicks"]]
    K --> S3[("Data lake, raw")]
    S3 --> B["Daily batch (Spark)"]
    B --> O
    B --> BL[("Billing DB")]
    O --> QS["Query service"]
    QS --> D["Advertiser dashboard"]
```

**Write path (click → aggregate):**

1. User click karta hai; browser `GET /c?...` pe aata hai. Click service signature verify karta hai, `clickId` banata hai, event Kafka producer ko deta hai (async, batched) aur turant `302` return karta hai.
2. Kafka `raw-clicks` (partitioned by `clickId` hash taaki load even ho). Replication factor 3, `acks=all`.
3. Flink job: event-time watermark assign → `clickId` se dedup (keyed state, TTL 1 hour) → basic fraud rules → `keyBy(adId)` → 1-minute **tumbling window** → count per (ad, country, device, placement).
4. Watermark window end cross kare toh window result OLAP mein upsert. Window close hone ke baad aaye events side output (`late-clicks`) mein.
5. Parallel: Kafka connector raw events ko data lake (S3/GCS, Parquet) mein likhta hai.
6. Raat ko batch job poora din raw se recompute karta hai (dedup + fraud rules ke saath), OLAP ke minute rows correct karta hai, aur billing table mein final counts likhta hai.

**Read path:**

1. Dashboard `GET /v1/ads/{id}/clicks?...`. Query service auth check karta hai (advertiser sirf apne ads), granularity choose karta hai (range bada toh hour/day table).
2. OLAP pe SQL: `SELECT window_start, country, SUM(clicks) ... WHERE ad_id = ? AND window_start BETWEEN ? AND ? GROUP BY 1, 2`.
3. Popular queries ("today so far" for big advertisers) 30–60 s cache ([hld-13](#/topic/hld-13)).

## Deep dives

### 1. Click ingestion: redirect vs beacon

Click ko record karne ke do tareeke:

| | Redirect (server-side) | Beacon / client-side event |
|---|---|---|
| Flow | Ad ka link humare server pe; hum log karke 302 se advertiser pe bhejte hain | Link seedha advertiser pe; JS/SDK click pe async event bhejta hai (`navigator.sendBeacon`, app SDK) |
| Reliability | Har click humare server se guzarta hai: count reliable | Page unload, ad blockers, network fail: kuch events khote hain |
| Latency | +1 round trip (~20–50 ms) user ke liye | User ke liye zero extra latency |
| Tamper resistance | Server-side, signed URL | Client bhej raha hai, fake karna aasaan |
| Use | Billing-grade CPC clicks | Analytics, impressions, viewability |

**Billing ke liye redirect.** Isliye click service ka kaam hai: bahut tez aur hamesha up. Kuch rules:

- **Redirect pehle, durability parallel**: Kafka producer async batching karta hai. Par agar process crash ho jaaye batch bhejne se pehle toh clicks khoyenge. Options: producer `acks=all` ka wait karke hi 302 (zyada latency, ~5–10 ms Kafka mein, theek hai), ya local disk pe append-only spool aur background shipper. Common choice: Kafka ka wait with short `linger.ms`, aur Kafka down ho toh local disk spool fallback.
- **Kafka down ho toh bhi redirect mat roko**: user ko advertiser pe bhejna zaroori hai, warna advertiser ka traffic gaya. Event local spool mein, baad mein replay.
- **Click ID**: impression ID se deterministic (`clickId = hash(impressionId)` ya impression + click ordinal). Double-click aur browser retry same ID denge.
- **Signed URLs + basic fraud rules**: HMAC signature, same impression pe 1 billable click, same user/IP pe same ad bahut zyada clicks → flag (billable = false, par raw mein rakho).

### 2. Tumbling windows, event time aur watermarks

**Window types** (stream processing ki bhasha):

- **Tumbling**: fixed size, non-overlapping: [10:00, 10:01), [10:01, 10:02)... Har event exactly ek window mein. "Per minute clicks" ke liye yahi.
- **Sliding/hopping**: size 5 min, har 1 min pe: overlap karti hain ("last 5 minutes, updated every minute").
- **Session**: user activity ke gaps se bante hain (30 min inactivity = session khatam).

**Event time vs processing time**: event time = click **kab hua** (device/server ne stamp kiya). Processing time = Flink ne **kab dekha**. Network delay, mobile offline (flight mode mein click, 10 min baad sync), Kafka lag, ya job restart ke baad replay: inme processing time event time se kaafi peeche ho sakta hai. Agar processing time se window banaoge toh:

- Job 10 minute down raha → restart pe 10 minute ke clicks ek hi "current" minute mein gin jaayenge. Graph mein ek bada spike, aur pichle 10 minute zero. Galat.
- Replay (reprocessing) ka result alag aayega har baar. Galat.

Toh **event time se window** banao. Par ab sawaal: window [10:00, 10:01) ko **kab band karein**? Kaise pata chale ki 10:00:59 ka koi click ab nahi aayega? Yahi **watermark** hai.

**Watermark** = stream ka ek claim: "event time T tak ke saare events (lagbhag) aa chuke hain." Simple strategy: `watermark = max event time seen − allowed out-of-orderness` (e.g. 10 s). Jab watermark ≥ window end, window fire karo (result emit). Trade-off:

- Chhota delay (2 s): fast results, par zyada events "late" ho jaayenge.
- Bada delay (5 min): almost sab events time pe, par dashboard 5 min peeche.

**Late events** (watermark ke baad aaye, window already emitted) ke options:

1. **Drop** (simple, par billing ke liye galat).
2. **Allowed lateness**: window state kuch der (e.g. 10 min) aur rakho; late event aaye toh **updated result** dobara emit karo. Sink upsert hai, toh bas row update.
3. **Side output**: bahut late events alag topic mein; batch reconciliation unhe pakad lega.

Hum teeno combine karte hain: watermark delay ~10–30 s (fast dashboard), allowed lateness ~10 min (corrections upsert), uske baad side output + nightly batch.

Neeche ka demo yahi sab karta hai: event-time tumbling windows (60 s), watermark = max event time − 10 s, click ID dedup, aur late event ka side count.

```java run
import java.util.*;

record Click(String clickId, String adId, long eventTime) {}

class TumblingWindowCounter {
    private final long windowSec;
    private final long allowedLatenessSec;
    // windowStart -> (adId -> count). TreeMaps keep the output deterministic and ordered.
    private final TreeMap<Long, TreeMap<String, Integer>> open = new TreeMap<>();
    private final Set<String> seenClickIds = new HashSet<>(); // real system: keyed state with a TTL
    private long maxEventTime = Long.MIN_VALUE / 2; // "no events yet"
    private int duplicates = 0, late = 0;

    TumblingWindowCounter(long windowSec, long allowedLatenessSec) {
        this.windowSec = windowSec;
        this.allowedLatenessSec = allowedLatenessSec;
    }

    long watermark() { return maxEventTime - allowedLatenessSec; }

    void onClick(Click c) {
        if (!seenClickIds.add(c.clickId())) { duplicates++; return; }    // dedup by click id
        long start = c.eventTime() - (c.eventTime() % windowSec);       // tumbling window by EVENT time
        if (start + windowSec <= watermark()) { late++; return; }         // window already closed: side output
        open.computeIfAbsent(start, k -> new TreeMap<>()).merge(c.adId(), 1, Integer::sum);
        maxEventTime = Math.max(maxEventTime, c.eventTime());
        fireClosedWindows();
    }

    // A window [start, start + size) is final once the watermark passes its end.
    private void fireClosedWindows() {
        while (!open.isEmpty() && open.firstKey() + windowSec <= watermark()) {
            Map.Entry<Long, TreeMap<String, Integer>> w = open.pollFirstEntry();
            System.out.println("window [" + w.getKey() + "," + (w.getKey() + windowSec) + ") -> " + w.getValue());
        }
    }

    void flushAll() {
        maxEventTime = Long.MAX_VALUE / 2; // end of stream: watermark jumps to "infinity"
        fireClosedWindows();
        System.out.println("duplicates dropped: " + duplicates + ", late events: " + late);
    }
}

public class Main {
    public static void main(String[] args) {
        TumblingWindowCounter agg = new TumblingWindowCounter(60, 10);
        List<Click> arrivals = List.of(
                new Click("c1", "ad-7", 5),
                new Click("c2", "ad-9", 20),
                new Click("c3", "ad-7", 58),
                new Click("c2", "ad-9", 20),   // retry from the client: duplicate
                new Click("c4", "ad-7", 65),
                new Click("c5", "ad-9", 55),   // out of order but within lateness: still counted
                new Click("c6", "ad-9", 75),   // watermark 65 -> window [0,60) fires
                new Click("c7", "ad-7", 40),   // too late: window [0,60) already emitted
                new Click("c8", "ad-7", 130),
                new Click("c9", "ad-9", 125));
        arrivals.forEach(agg::onClick);
        agg.flushAll();
    }
}
```

```output
window [0,60) -> {ad-7=2, ad-9=2}
window [60,120) -> {ad-7=1, ad-9=1}
window [120,180) -> {ad-7=1, ad-9=1}
duplicates dropped: 1, late events: 1
```

Trace karo: `c5` (time 55) `c4` (time 65) ke baad aaya, par watermark tab 55 tha (65 − 10), toh window [0, 60) abhi khuli thi: gina gaya. `c6` (time 75) aaya, watermark 65 hua, window [0, 60) fire. Phir `c7` (time 40) aaya: uski window band ho chuki, toh late. Real system mein ye late event side output mein jaata aur batch ise pakad leta.

### 3. Exactly-once aur dedup

Duplicates teen jagah se aate hain, aur har ek ka alag ilaaj:

| Source | Example | Fix |
|---|---|---|
| User/client | Double click, browser retry | Deterministic `clickId` from impression; 1 billable click per impression |
| Ingestion | Producer retry ke baad Kafka mein same event do baar | Kafka idempotent producer (`enable.idempotence=true`) + downstream clickId dedup |
| Processing | Flink crash, checkpoint se restart, kuch events dobara process | Flink checkpoints (state + Kafka offsets ek saath) + idempotent/transactional sink |

**Flink ka exactly-once** (internal state ke liye): job periodically **checkpoint** leta hai: Kafka offsets + saara state (window counts, dedup set) ek consistent snapshot mein. Crash hua toh last checkpoint se state aur offsets dono restore; beech ke events dobara process honge par state bhi peeche gaya hai, toh count double nahi hota. Ye "exactly-once **state**" hai.

**Sink tak exactly-once**: output external system mein jaata hai, toh do raaste:

1. **Idempotent upsert sink** (hamara choice): har window result ka key `(window_start, ad_id, dims)`. Replay pe same key pe same value overwrite. Simple, aur OLAP stores (Pinot upsert tables, ClickHouse ReplacingMergeTree, Druid re-ingestion) ise support karte hain.
2. **Transactional (two-phase commit) sink**: Flink checkpoint ke saath Kafka transaction commit (Flink ka Kafka sink exactly-once mode). Output topic ke consumers `read_committed` padhein. Zyada latency (results checkpoint interval pe visible).

**Dedup state ka size**: saare click IDs forever yaad nahi rakh sakte. Duplicates mostly seconds-minutes mein aate hain, toh **TTL 1 hour** keyed state (RocksDB state backend, disk pe spill). ~2–5 GB. 1 ghante baad wala duplicate batch reconciliation pakad lega (woh poore din pe exact dedup karta hai). Alternative: Bloom filter per hour ([hld-23](#/topic/hld-23)) memory bachata hai par false positives ka matlab hai **asli click drop** (billing ke liye bura), isliye exact state better.

::: interview
"Exactly-once kaise?" pe sirf "Kafka exactly-once" bolna adhoora hai. Poora jawab: end-to-end teen hisse: (1) deterministic click ID + dedup state, (2) stream processor checkpoints jo offsets aur state saath restore karte hain, (3) idempotent upsert ya transactional sink. Aur batch reconciliation as the final safety net.
:::

### 4. OLAP store aur queries

Advertiser queries ka shape: "time range + filter by ad/campaign/advertiser + group by time/dimension + sum". Ye **OLAP** workload hai:

| Store | Kyun fit | Dhyan |
|---|---|---|
| Apache Pinot | Real-time ingestion from Kafka, upserts, low-latency user-facing analytics (LinkedIn/Uber style) | Schema aur indexes (star-tree) tune karne padte hain |
| Apache Druid | Time-series rollups, Kafka ingestion | Upserts/corrections ke liye re-ingest |
| ClickHouse | Bahut fast columnar SQL, simple ops | Upsert semantics eventual (merges ke time) |
| Cassandra / DynamoDB | Key lookups `(ad_id, minute)` super fast | Ad-hoc group by / top-N ke liye kamzor |

Hum **Pinot/ClickHouse** jaisa columnar store lenge. Kyun columnar: query sirf `clicks`, `window_start`, `country` columns padhti hai, baaki 20 columns nahi; same column ki values saath compress hoti hain (10× tak); aur vectorized scan crore rows/second.

Query patterns aur unka support:

- **Ad timeline**: `WHERE ad_id = ? AND window_start BETWEEN` → `ad_id` pe index/sort key, time partitioned segments. Milliseconds.
- **Top N ads for an advertiser today**: `WHERE advertiser_id = ? AND date = today GROUP BY ad_id ORDER BY SUM(clicks) DESC LIMIT 10`. Day rollup table se sasta.
- **Long ranges**: query service granularity khud badhata hai (90 din → day table).

**Unique users**: "kitne alag users ne click kiya" ko sum nahi kar sakte (minute uniques jodne se double count). Har row mein **HyperLogLog sketch** rakho; sketches mergeable hain, toh hour/day uniques ~1–2% error ke saath ([hld-23](#/topic/hld-23)).

### 5. Reconciliation: lambda vs kappa

Stream results fast hain par 100% bharosa nahi: bahut late events, 1-hour dedup window ke baad ke duplicates, fraud rules jo baad mein update hue, ya job bug. Billing ke liye **ek aur, slow par exact raasta** chahiye.

**Lambda architecture**: do pipelines.

- **Speed layer**: Flink, real-time, approximately correct.
- **Batch layer**: raat ko Spark poore din ka raw data (data lake) padhta hai, full-day dedup, updated fraud rules, aur exact counts nikaalta hai. Ye OLAP ke minute rows **overwrite** karta hai (`is_final = true`) aur billing table bharta hai.
- **Reconciliation report**: stream count vs batch count per ad. Difference > 0.1% → alert (stream job mein bug ka signal).

Problem: same logic do jagah (Flink + Spark) likhna aur sync rakhna.

**Kappa architecture**: sirf ek stream pipeline. Correction chahiye? Kafka (ya data lake se Kafka mein) se **replay** karo same Flink job ke naye version ke saath, naye output table mein, phir switch. Ek codebase. Par long replay (din bhar ka data) ke liye Kafka retention/tiered storage aur bahut compute chahiye, aur "bahut late" events ka problem replay bhi poora nahi suljhata jab tak replay unke aane ke baad na ho.

| | Lambda | Kappa |
|---|---|---|
| Pipelines | Stream + batch | Sirf stream (replay for fixes) |
| Code | Do implementations | Ek |
| Billing accuracy | Batch final, bahut strong | Replay pe depend |
| Ops cost | Zyada | Kam, par replay heavy |

**Hamara choice**: billing paisa hai, toh **lambda-style daily batch for billing** rakho, aur jitna ho sake logic share karo (same dedup/fraud rules library dono jobs use karein; Flink ka batch mode ya Spark Structured Streaming jaisa unified engine ek codebase de sakta hai). Dashboard stream se, billing batch se.

```mermaid
sequenceDiagram
    participant F as Flink (stream)
    participant O as OLAP store
    participant B as Spark (nightly)
    participant R as Reconciler
    F->>O: upsert minute rows (fast, is_final=false)
    B->>B: full-day dedup + fraud rules on raw lake data
    B->>O: overwrite yesterday's rows (is_final=true)
    B->>R: batch totals per ad
    F->>R: stream totals per ad
    R-->>R: diff > 0.1% then alert
```

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Click capture | Beacon (client) | Server redirect | Redirect: billing-grade reliability, signed, +20–50 ms acceptable. |
| Aggregation | Batch every hour on raw | Streaming windows | Streaming for freshness, batch for final billing (lambda). |
| Window time | Processing time | Event time + watermarks | Event time: replay/restart pe correct, delayed events sahi minute mein. |
| Late events | Drop | Allowed lateness + side output + batch | Billing ke liye drop nahi; upsert corrections, baaki batch. |
| Dedup | Bloom filter | Exact keyed state with TTL | Exact: Bloom false positive = asli click lost. Memory manageable (GBs). |
| Sink semantics | Transactional 2PC | Idempotent upsert by window key | Upsert: simple, low latency, replay-safe. |
| Query store | Raw events + GROUP BY | Pre-aggregated columnar OLAP | OLAP: ~1000× kam data scan, sub-second dashboards. |
| Kafka partition key | adId | clickId | clickId: even load; per-ad grouping Flink `keyBy` mein (hot ads ka issue wahan handle). |

## Failures, bottlenecks and scaling

### Hot ad IDs

Super Bowl / IPL final ka ek ad: 20% clicks ek hi `ad_id` pe. `keyBy(adId)` ka matlab woh saare events **ek hi Flink task** pe, jo bottleneck ban jaata hai (backpressure, poora job slow).

Fixes:

1. **Key salting (two-stage aggregation)**: `keyBy(adId + "#" + (hash(clickId) % 16))` → 16 tasks mein partial counts per minute → doosre stage mein `keyBy(adId)` aur 16 partials ka sum. Doosra stage sirf 16 numbers per minute dekhta hai, cheap.
2. **Local pre-aggregation**: har upstream task window ke andar pehle local count kare (combiner jaisa), phir sirf per-ad partial counts shuffle ho. Shuffle traffic bhi kam.
3. Hot ads ki list dynamic ho sakti hai (top-K by rate); sirf unhe salt karo, baaki normal.

Dedup ke liye `keyBy(clickId)` hota hai jo naturally evenly spread hai, toh hot ad dedup stage ko nahi chhuta.

### Baaki 10x issues

- **Ingest 600K/s**: click service stateless, horizontally scale; Kafka partitions badhao (e.g. 64 → 512); producer batching.
- **Flink state growth**: dedup state 10× = 50 GB; RocksDB state backend + incremental checkpoints; TTL chhota ya parallelism badhao.
- **OLAP ingestion lag**: real-time segments ka size/flush tune karo, replicas badhao; dashboards ke liye "dataCompleteUntil" dikhao.
- **Query hot spots**: bade advertisers ke "today" queries cache (30–60 s), rate limit per advertiser ([hld-20](#/topic/hld-20)).

### Failure scenarios

| Failure | Impact | Recovery |
|---|---|---|
| Kafka cluster down | Clicks record nahi ho rahe | Click service local disk spool; redirect chalu; baad mein replay |
| Flink job crash | Dashboard stale | Last checkpoint se restart; exactly-once state; catch-up |
| Bug ne galat counts likhe | Wrong dashboard | Fix deploy, Kafka/lake se replay naye table mein (kappa-style), switch |
| OLAP node down | Kuch queries fail | Segment replicas; Kafka se re-ingest |
| Clock skew on devices | Galat event time | Server `receivedAt` use karo; client time sirf tab jab skew bound mein ho |
| Bahut late events (offline phones) | Window band | Side output → batch reconciliation |

### Monitoring jo matter karta hai

- **End-to-end freshness**: now − watermark (minutes peeche). Main SLO.
- Kafka consumer lag, Flink backpressure aur checkpoint duration/failures.
- Late event rate, duplicate rate (spike = client bug ya fraud), fraud-flag rate.
- **Stream vs batch diff** per day (correctness alarm).
- Click redirect p99 aur error rate (revenue-critical).

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: scale, granularity, freshness vs accuracy, billing use, fraud scope |
| 5–9 | Estimates: ~12K/s avg, ~60K/s peak, 500 GB/day raw, ~1M aggregate rows/min |
| 9–13 | APIs: click redirect (signed, click ID), query API with granularity + `dataCompleteUntil` |
| 13–17 | Data model: raw event, aggregate table with upsert key, rollups, OLAP choice |
| 17–25 | HLD: click service → Kafka → Flink → OLAP, raw → lake → batch → billing |
| 25–40 | Deep dives: event time + watermarks + late events, exactly-once/dedup, hot ads, lambda vs kappa |
| 40–45 | Failures (Kafka down, job crash), monitoring, wrap-up |

**L4 (SDE-2) answer must cover:** redirect-based click logging, Kafka buffer, stream aggregation into per-minute counts, dedup by click ID, an OLAP/time-series store with rollups, raw events kept for reprocessing, basic exactly-once story.

**L5 extras:** event time vs processing time with watermarks and allowed lateness, end-to-end exactly-once (checkpoints + idempotent sink), hot-key salting with two-stage aggregation, lambda vs kappa with reconciliation alerts, HLL for uniques, `dataCompleteUntil` in API.

**Common follow-ups:**

- *"Dashboard pe 'last 5 minutes' real-time chahiye?"* Sliding window (5 min, 10 s slide) ya query time pe last 5 minute rows ka sum + current partial window.
- *"Bot clicks?"* Rules in stream (rate per user/IP/ad, known bad IPs), billable flag; ML model offline, batch billing mein final decision.
- *"Impressions bhi aggregate karne hain?"* Same pipeline, 100× volume: zyada partitions, sampling for some metrics, aur beacon-based capture.
- *"Advertiser real-time budget cap?"* Stream job per campaign spend aggregate kare aur ad server ko "budget exhausted" event bheje (seconds latency, small overspend acceptable).
- *"Flink nahi, Kafka Streams?"* Chalega: Kafka Streams bhi windows, state stores aur exactly-once (Kafka-to-Kafka) deta hai; Flink zyada flexible sinks, bada state aur event-time tooling ke liye popular.

## Quick recap

- Clicks = billing, toh **no double count, no loss**. Redirect-based capture, signed URLs, deterministic click ID.
- Pipeline: click service → Kafka → Flink (dedup → keyBy ad → 1-min tumbling event-time windows) → OLAP upsert. Raw → data lake → nightly batch → billing.
- **Event time** se window, **watermark** = max event time − delay; window fire jab watermark window end cross kare. Late events: allowed lateness (upsert correction) → side output → batch.
- Exactly-once end-to-end = click ID dedup (TTL state) + checkpoints (state + offsets) + idempotent upsert sink.
- OLAP columnar store (Pinot/ClickHouse/Druid) with minute/hour/day rollups; HLL for unique users.
- Lambda: stream for dashboards, batch for billing + reconciliation alert. Kappa: one pipeline + replay.
- Hot ad: salt the key, two-stage aggregation, local pre-aggregation.

::: card
@q Ad clicks ke liye redirect vs beacon, billing ke liye kaunsa?
@a Redirect: click humare server se guzarta hai, log karke 302 se advertiser pe; reliable, server-side, signed URL se tamper-proof, cost +20–50 ms. Beacon: client async event bhejta hai, zero latency par ad blockers, page unload aur fakes se events khote/badalte hain. Billing-grade CPC ke liye redirect, analytics/impressions ke liye beacon.
:::

::: card
@q Event time aur processing time mein farak, aur window kis pe banaoge?
@a Event time = click kab hua; processing time = stream job ne kab dekha. Delays, offline devices, job restart ya replay mein dono alag hote hain. Processing time windows restart pe ek minute mein spike aur replay pe alag result dete hain. Isliye event time windows + watermarks.
:::

::: card
@q Watermark kya hai aur uska trade-off?
@a Stream ka claim ki "event time T tak ke events aa chuke". Common formula: max event time seen − allowed out-of-orderness. Watermark window end cross kare toh window fire. Chhota delay = fast results par zyada late events; bada delay = accurate par dashboard peeche.
:::

::: card
@q Late events ke saath kya karoge?
@a Teen layers: (1) allowed lateness: window state kuch der rakho, late event pe updated result emit karo aur sink upsert kare; (2) usse bhi late: side output topic; (3) nightly batch reconciliation raw data se exact count. Billing data mein drop karna option nahi.
:::

::: card
@q Ad click aggregator mein end-to-end exactly-once kaise?
@a (1) Deterministic click ID (impression se) + keyed dedup state with TTL; (2) Flink checkpoints jo Kafka offsets aur state ek saath snapshot karte hain, crash pe dono restore; (3) idempotent upsert sink keyed by (window_start, ad_id, dims), ya 2PC transactional sink. Final safety net: batch reconciliation.
:::

::: card
@q Dedup ke liye Bloom filter kyun nahi?
@a Bloom filter false positive deta hai: kabhi naya click "already seen" lagega aur drop ho jaayega, yaani asli billable click lost. Billing mein ye galat hai. Exact keyed state (RocksDB, TTL ~1 hour) kuch GB hi hai; usse purane duplicates batch pakad leta hai.
:::

::: card
@q Hot ad ID stream job ko slow kare toh?
@a keyBy(adId) se saare events ek task pe. Fix: key salting: keyBy(adId + "#" + hash(clickId) % N) se N tasks pe partial counts, phir doosre stage mein keyBy(adId) se N partials ka sum. Saath mein local pre-aggregation (combiner) se shuffle kam. Sirf detected hot ads ko salt karna bhi option.
:::

::: card
@q Aggregates ke liye kaunsa store aur kyun?
@a Columnar OLAP: Pinot/Druid/ClickHouse. Queries time range + filter + group by + sum hain; columnar sirf zaroori columns padhta hai, compress achha hota hai, vectorized scan tez. Pinot/Druid Kafka se real-time ingest karte hain. Minute/hour/day rollups taaki lambe ranges sasti hon.
:::

::: card
@q Lambda vs kappa architecture?
@a Lambda: stream (fast, approximate) + batch (slow, exact) do pipelines; batch stream ko correct karta hai; cost: do codebases. Kappa: sirf stream; fix ke liye Kafka/lake se replay naye output mein; ek codebase par replay heavy. Billing ke liye daily batch (lambda-style) + reconciliation alert safe choice hai.
:::

::: card
@q Unique users per ad per day kaise nikaaloge jab data per minute aggregated hai?
@a Minute uniques ko jod nahi sakte (same user kai minutes mein = double count). Har aggregate row mein HyperLogLog sketch rakho; sketches merge ho jaate hain, toh hour/day uniques ~1–2% error ke saath, few KB per row.
:::

::: card
@q Kafka down ho jaaye toh click service kya kare?
@a Redirect kabhi mat roko, warna advertiser ka traffic gaya. Event local disk pe append-only spool mein likho, background shipper Kafka wapas aane pe replay kare. Click ID deterministic hai, toh replay mein duplicate bhi aaye toh dedup sambhal lega.
:::

::: quiz
@q Flink job 10 minute down raha. Restart ke baad processing-time windows se kya hoga?
@options
- Kuch nahi, results same rahenge
- 10 minute ke clicks ek current window mein gir jaayenge: ek bada spike aur pichle minutes zero
- Clicks automatically drop ho jaayenge
- Watermark unhe sahi minute mein daal dega
@answer 2
@explain Processing time = jab job ne dekha. Backlog ek saath process hoga, toh sab current window mein. Event-time windows har click ko uske asli minute mein rakhti hain, restart ya replay ke baad bhi.
:::

::: quiz
@q Watermark = max event time − 10 s. Max event time 75 s ho chuka hai. Kaunsi 60 s tumbling window fire ho sakti hai?
@options
- Koi nahi
- [0, 60), kyunki watermark 65 hai jo 60 se aage hai
- [60, 120)
- Dono [0, 60) aur [60, 120)
@answer 2
@explain Watermark 75 − 10 = 65. Window [0, 60) ka end 60 ≤ 65, toh fire. [60, 120) ka end 120 abhi door hai.
:::

::: quiz
@q Dedup state ke liye exact keyed state (TTL 1 hour) Bloom filter se behtar kyun hai is problem mein?
@options
- Bloom filter memory zyada leta hai
- Bloom filter ke false positives asli clicks ko duplicate maan ke drop kar denge, jo billing mein loss hai
- Bloom filter duplicates detect hi nahi kar sakta
- Exact state ko checkpoint nahi karna padta
@answer 2
@explain Bloom filter "shayad dekha hai" bolta hai kabhi kabhi galat. Billing mein galti se drop hua click = paisa gaya. Exact state kuch GB hai, affordable.
:::

::: quiz
@q Sink ko idempotent upsert banane ke liye key kya honi chahiye?
@options
- Random UUID per write
- (window_start, ad_id, dimension values)
- Kafka offset
- Processing timestamp
@answer 2
@explain Same window ka result replay pe same key pe overwrite hoga, double nahi. Random UUID ya timestamp har write ko naya row bana denge.
:::

::: quiz
@q Ek ad pe 20% traffic aa raha hai aur keyBy(adId) wala task bottleneck hai. Best fix?
@options
- Kafka partitions badha do, bas
- Key salting (adId + bucket) se partial counts, phir doosre stage mein merge
- Us ad ke clicks sample karke gino
- Window size 1 hour kar do
@answer 2
@explain Kafka partitions badhane se keyBy ka skew nahi jaata, kyunki same key same task pe hi jaayega. Salting load ko N tasks mein baant'ta hai, doosra stage sirf N partial numbers merge karta hai. Sampling billing ke liye galat hai.
:::

::: quiz
@q Billing ke liye final click counts kahan se aane chahiye?
@options
- Sirf real-time stream ke results se
- Daily batch job jo raw data pe full-day dedup aur fraud rules chalata hai, stream ke saath reconciliation
- Dashboard cache se
- Click service ke local logs se
@answer 2
@explain Stream fast hai par bahut late events, TTL ke baad ke duplicates aur rule updates miss kar sakta hai. Batch raw lake se exact count deta hai, aur stream vs batch diff bugs pakadta hai.
:::

::: quiz
@q Minute-level rows se "aaj ke unique users" kaise nikaaloge?
@options
- Saari minutes ke unique counts jod do
- Har row mein HyperLogLog sketch rakho aur din bhar ke sketches merge karo
- Max minute unique count lo
- Raw data pe har query mein COUNT(DISTINCT) chalao, hamesha
@answer 2
@explain Uniques additive nahi hote. HLL sketches mergeable hain, toh chhote error ke saath din ka unique count sasta milta hai. Raw COUNT DISTINCT exact hai par dashboard ke liye bahut mehenga.
:::
