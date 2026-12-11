# Design: Web Crawler

Google search kaam karta hai kyunki kahin ek program din-raat poore internet ke pages download kar raha hai, unke links follow kar raha hai, aur naya ya badla hua content dhoondh raha hai. Isi program ko **web crawler** (spider, bot) kehte hain. Search engine ke alawa bhi crawler har jagah hai: price comparison sites, SEO tools, web archives, aur aajkal LLM training data collect karne wale bots.

Algorithm ke level pe crawler bas ek BFS hai: seed URLs se shuru karo, page laao, links nikaalo, naye links queue mein daalo. Interview mein mushkil yeh hai ki yeh BFS **arbon pages** pe, **hazaaron machines** pe chalta hai, aur saath mein **polite** bhi rehna hai (kisi chhoti website ko apne requests se gira mat do). Is chapter mein URL frontier (priority + politeness), robots.txt, DNS caching, URL aur content dedup, host-based partitioning, crawler traps, recrawl freshness aur storage dekhenge.

## Problem and scope

Ek distributed crawler banana hai jo seed URLs se shuru karke public web ke HTML pages download kare, unhe store kare (indexing pipeline ke liye), unse links nikaal ke aage crawl kare, aur pages ko time-time pe recrawl karke fresh rakhe.

Clarifying questions:

- **Purpose?** Assume: search engine indexing. Isliye HTML text chahiye, freshness important hai.
- **Content types?** Assume: sirf HTML (text/html). Images, PDFs, videos out of scope (baad mein add ho sakte hain).
- **Scale?** Assume: 1 billion pages per month crawl karne hain (new + recrawl).
- **JavaScript-rendered pages?** Assume: mostly static HTML; headless rendering ek optional, mehenga stage hai.
- **Kitne time tak store?** Raw pages ~1 year, latest version hamesha.
- **Politeness rules?** robots.txt follow karna hai, per-host rate limits, apna User-Agent identify karna hai.

## Requirements

### Functional

- Seed URLs lo, BFS jaisa crawl karo, links extract karke frontier mein daalo.
- **robots.txt** ke rules (Disallow, Crawl-delay jahan diya ho) follow karo.
- Same URL dobara mat crawl karo (jab tak recrawl ka time na ho); duplicate ya near-duplicate content pehchano.
- Pages store karo aur downstream (indexer) ko event bhejo.
- Pages ko unke change rate ke hisaab se recrawl karo.

### Non-functional

| Property | Target |
|---|---|
| Throughput | ~1B pages/month → ~400 pages/s avg, ~1,000/s peak |
| Politeness | Ek host pe ek time pe ek connection, requests ke beech delay (default ~1 s ya robots ka crawl-delay) |
| Robustness | Malformed HTML, slow servers, infinite traps, crash: kuch bhi pura crawler na roke |
| Scalability | Machines add karke throughput linearly badhe |
| Extensibility | Naya content type ya naya processing step plug ho sake |
| Freshness | Popular / fast-changing pages hours-days mein, baaki weeks mein recrawl |

### Out of scope

- Indexing aur ranking (ek alag system, [hld-25](#/topic/hld-25)).
- Images/video crawling, deep-web forms submit karna, login wale pages.
- Full JavaScript rendering at scale (mention only).

## Back-of-the-envelope estimates

| Quantity | Math | Result |
|---|---|---|
| Pages/month | given | 1B |
| Pages/s avg | 1B / (30 × 10^5 s) | **~400/s** (peak ~1,000/s) |
| Avg HTML page size | ~100 KB raw (compressed ~20 KB) | |
| Download bandwidth | 400 × 100 KB | ~40 MB/s ≈ **~320 Mbps** avg (peak ~1 Gbps) |
| Raw storage/month | 1B × 100 KB | 100 TB/month raw, ~20 TB compressed |
| Storage/year | 20 TB × 12, × 3 replicas | **~700 TB** (object store, sasta tier) |
| URLs known (frontier + seen) | har page ~ 50 links, bahut duplicate; maan lo | ~10–20B distinct URLs |
| Seen-URL set exact | 15B × 8 B hash | ~120 GB (sharded KV) |
| Seen-URL Bloom filter | ~10 bits/URL at ~1% false positive | 15B × 10 bits ≈ **~19 GB** |
| Hosts | distinct hostnames | ~100M+ |

Isse kya pata chala:

- 400 pages/s CPU ke liye chhota number hai; asli bottleneck **network latency** aur **politeness** hai. Ek fetch 0.5–2 s le sakta hai, toh 400/s ke liye ~1,000+ concurrent in-flight fetches chahiye. Async I/O (non-blocking HTTP client) ya virtual threads ([mt-13](#/topic/mt-13)) yahan bahut kaam aate hain.
- Seen-URL set ek machine ki RAM mein exact form mein nahi aayega comfortably; isliye **Bloom filter** ([hld-23](#/topic/hld-23)) + sharded KV.
- Storage ~700 TB/year = object store (S3/GCS/HDFS), bade append-only files mein.

## API design

Crawler mostly internal batch system hai, par control plane aur output contract define karna zaroori hai.

```http
POST /v1/crawl/seeds
{ "urls": ["https://example.com/", "https://news.example/"], "priority": "high" }
202 Accepted   { "accepted": 2, "duplicates": 0 }

GET /v1/crawl/hosts/news.example
200 OK
{ "host": "news.example", "crawlDelayMs": 3000, "robotsFetchedAt": "2026-12-11T06:00:00Z",
  "queuedUrls": 1842, "lastFetchAt": "2026-12-11T09:14:00Z", "errorRate5m": 0.02 }

PUT /v1/crawl/hosts/news.example/policy   { "maxQps": 0.5, "paused": false }   # ops override
```

Output event (Kafka topic `pages.fetched`), jise indexer, link-graph builder, etc. consume karte hain:

```json
{ "url": "https://news.example/a", "urlHash": "9f1c...", "fetchedAt": "2026-12-11T09:14:03Z",
  "status": 200, "contentType": "text/html", "contentHash": "sha256:ab12...", "simhash": "0x8f3a...",
  "storageRef": "s3://crawl/2026/12/11/part-00042.warc.gz#offset=1834201",
  "outLinks": 57, "changed": true }
```

Content blob khud event mein nahi, sirf uska pointer (`storageRef`).

## Data model

| Data | Store | Key / shape | Kyun |
|---|---|---|---|
| **URL metadata** | Wide-column / KV (Bigtable, Cassandra) | key `urlHash` → `url, host, lastCrawledAt, nextCrawlAt, httpStatus, etag, lastModified, contentHash, changeCount, priority` | Billions of rows, point reads/writes, sharded |
| **Seen-URL filter** | Bloom filter in memory per crawler shard + KV above as truth | `urlHash` | Fast "pehle dekha?" check |
| **Frontier queues** | Disk-backed queues per crawler node (RocksDB / local files), ya Kafka partitions | per host FIFO | Crores URLs RAM mein nahi aate |
| **Host table** | KV | `host → robotsRules, robotsFetchedAt, crawlDelay, ip, ipFetchedAt, errorStats` | Politeness aur DNS state |
| **Raw pages** | Object store, WARC-style append files | `crawl/yyyy/mm/dd/part-N.warc.gz` + offset | Bade sequential writes, sasta, compressed |
| **Content fingerprints** | KV | `contentHash → canonical urlHash`; simhash index for near-dups | Dedup |

URL metadata ko **host** ke hisaab se partition karna (key prefix mein reversed host, jaise `com.example.news/...`) ek achha trick hai: ek site ke saare URLs paas paas, aur host-wise scans sasta. Bigtable ke original paper mein web table aise hi reversed-domain keys use karta tha.

## High-level design

```mermaid
flowchart LR
    SEED["Seed URLs"] --> FR["URL frontier (priority + per-host queues)"]
    FR --> FE["Fetchers (async HTTP)"]
    FE --> DNS["DNS resolver cache"]
    FE --> ROB["robots.txt cache"]
    FE --> P["Parser + content dedup"]
    P --> ST[("Raw page store: object store")]
    P --> EV["Kafka: pages.fetched"]
    P --> LX["Link extractor + URL normalizer"]
    LX --> SEEN{"Seen before? (Bloom + KV)"}
    SEEN -->|"new"| FR
    SCH["Recrawl scheduler"] --> FR
```

**Main loop (ek URL ka safar):**

1. Frontier ek URL deta hai jiska host abhi "allowed" hai (politeness delay poora ho chuka).
2. Fetcher host ka IP DNS cache se leta hai, robots.txt rules check karta hai (cache se). Disallowed hai toh skip.
3. HTTP GET (timeouts, max size cap, conditional headers `If-None-Match` / `If-Modified-Since` agar pehle crawl hua). `304 Not Modified` = kuch download nahi, sirf `nextCrawlAt` update.
4. Parser HTML parse karta hai, content hash + simhash nikaalta hai. Exact duplicate ya near-duplicate hai toh store nahi karte (sirf metadata update).
5. Naya content object store mein append, event Kafka pe.
6. Links extract → normalize (lowercase host, default port hatao, fragment `#...` hatao, relative to absolute, tracking params strip) → filter (sirf http/https, blocked TLDs/extensions) → seen check → naye URLs frontier mein priority ke saath.
7. Recrawl scheduler `nextCrawlAt` aa chuke URLs ko dobara frontier mein daalta hai.

## Deep dives

### 1. URL frontier: priority aur politeness

Frontier sirf ek queue nahi hai. Use do kaam ek saath karne hain:

- **Priority**: important pages pehle (high PageRank-jaisa score, news homepages, frequently changing pages).
- **Politeness**: ek host pe ek time pe ek hi request, aur requests ke beech delay. 1,000 fetchers ek saath kisi chhoti site pe toot pade toh woh DDoS hai.

Classic design (Mercator-style) do layer queues ka hai:

```mermaid
flowchart LR
    IN["New URLs"] --> PR["Prioritizer"]
    PR --> F1["Front queue: high"]
    PR --> F2["Front queue: medium"]
    PR --> F3["Front queue: low"]
    F1 --> RT["Router (biased pick, by host)"]
    F2 --> RT
    F3 --> RT
    RT --> B1["Back queue: host A"]
    RT --> B2["Back queue: host B"]
    RT --> B3["Back queue: host C"]
    B1 --> H["Min-heap: next allowed time per host"]
    B2 --> H
    B3 --> H
    H --> W["Fetcher workers"]
```

- **Front queues** priority ke hisaab se. Router zyada baar high queue se uthata hai (weighted), par low ko bhi starve nahi karta.
- **Back queues**: har back queue mein sirf **ek host** ke URLs. Ek host → ek queue → ek time pe ek fetch.
- **Min-heap** `(nextAllowedTime, host)`. Worker heap ka top uthata hai; agar time aa gaya toh us host ka next URL fetch karta hai aur `nextAllowedTime = now + delay` set karke host wapas heap mein daalta hai.

Neeche ek chhota simulation: ek fetcher, har tick ek fetch, news host ka delay 3 ticks, shop ka 2. Dekho kaise fetcher hosts ke beech ghoomta hai aur jab sab hosts wait pe hain tab idle rehta hai.

```java run
import java.util.*;

class Main {
    // Back queues: one FIFO per host. A min-heap says which host may be fetched next and when.
    static class PoliteFrontier {
        private final Map<String, Deque<String>> perHost = new HashMap<>();
        private final PriorityQueue<long[]> ready = new PriorityQueue<>(
                Comparator.<long[]>comparingLong(e -> e[0]).thenComparingLong(e -> e[1]));
        private final List<String> hostIds = new ArrayList<>(); // index -> host
        private final Map<String, Long> delayTicks;

        PoliteFrontier(Map<String, Long> delayTicks) { this.delayTicks = delayTicks; }

        void add(String url) {
            String host = url.split("/")[2];
            Deque<String> q = perHost.get(host);
            if (q == null) {
                q = new ArrayDeque<>();
                perHost.put(host, q);
                hostIds.add(host);
                ready.add(new long[]{0, hostIds.size() - 1}); // new host: allowed right away
            }
            q.addLast(url);
        }

        // Returns the next URL that may be fetched at time `now`, or null if every host must wait.
        String poll(long now) {
            long[] top = ready.peek();
            if (top == null || top[0] > now) return null;
            ready.poll();
            String host = hostIds.get((int) top[1]);
            Deque<String> q = perHost.get(host);
            String url = q.pollFirst();
            if (!q.isEmpty()) ready.add(new long[]{now + delayTicks.getOrDefault(host, 1L), top[1]});
            return url;
        }

        boolean isEmpty() { return ready.isEmpty(); }
    }

    public static void main(String[] args) {
        // crawl delay per host, in ticks (from robots.txt or our own default)
        Map<String, Long> delay = Map.of("news.example", 3L, "shop.example", 2L);
        PoliteFrontier f = new PoliteFrontier(delay);
        for (String u : List.of(
                "https://news.example/a", "https://news.example/b", "https://news.example/c",
                "https://shop.example/x", "https://shop.example/y", "https://blog.example/1")) {
            f.add(u);
        }
        for (long tick = 0; !f.isEmpty(); tick++) {
            String url = f.poll(tick);
            System.out.println("t=" + tick + " " + (url == null ? "(wait)" : url));
        }
    }
}
```

```output
t=0 https://news.example/a
t=1 https://shop.example/x
t=2 https://blog.example/1
t=3 https://news.example/b
t=4 https://shop.example/y
t=5 (wait)
t=6 https://news.example/c
```

Real crawler mein hazaaron workers aur crores hosts hote hain, isliye heap bhi hazaaron hosts se bhara rehta hai aur idle time practically nahi hota. Delay ko **adaptive** bhi rakh sakte ho: server slow respond kare (ya 429/503 de) toh delay badhao, jaise "last response time × 10".

Frontier ka size crores URLs ka hai, toh queues **disk-backed** hoti hain: memory mein sirf har queue ka head aur tail ka buffer, baaki local disk pe.

### 2. robots.txt aur DNS caching

**robots.txt**: har host ke root pe ek file jo batati hai kaunse paths crawl kar sakte ho (`Disallow: /admin`), kaunsa user-agent, aur kabhi `Crawl-delay` (yeh non-standard hai; kuch crawlers maante hain, kuch nahi). Robots Exclusion Protocol ab ek IETF RFC (RFC 9309) ke roop mein standardized hai.

- Host ke pehle fetch se pehle robots.txt laao, parse karke host table mein cache karo (~24 hours TTL).
- robots.txt `404` = sab allowed. `5xx` / timeout = safe side pe us host ko kuch der crawl mat karo.
- Har URL fetch se pehle cached rules se match (longest matching rule jeetta hai).
- Sitemaps (`Sitemap:` line) bhi yahin se milte hain: naye URLs ka achha source.

**DNS**: har fetch pe DNS lookup 10–200 ms add karta hai, aur public resolvers rate limit karte hain. Lakhon lookups/s pe DNS khud bottleneck ban jaata hai.

- Har crawler node pe local **DNS cache** (host → IP, TTL respect karte hue, min TTL clamp jaise kuch minutes).
- Apna recursive resolver cluster (shared cache).
- Prefetch: jab URL frontier ke back queue mein aata hai, tab hi uske host ka DNS resolve karna shuru kar do, taaki fetch ke waqt ready ho.
- Politeness ko IP-level pe bhi socho: ek shared-hosting IP pe hazaaron chhote hosts ho sakte hain; per-IP limit bhi rakho.

### 3. Dedup: URLs aur content

**URL dedup** (same URL dobara frontier mein na jaaye):

1. **Normalize** pehle: `HTTP://Example.com:80/a/../b#top` aur `http://example.com/b` same hain. Lowercase scheme/host, default port hatao, `..` resolve, fragment hatao, query params sort karo, known tracking params (`utm_*`) strip.
2. Normalized URL ka 64-bit hash.
3. **Bloom filter** check: "definitely new" (bahut common case) ya "maybe seen". Bloom ke false positives ka matlab hai kuch naye URLs galti se skip honge (~1%); crawler ke liye yeh acceptable hai, kyunki important pages baar baar link hote hain aur kisi aur raaste se aa jaate hain. Exact chahiye toh "maybe seen" pe KV se confirm karo.
4. Bloom filter time ke saath bharta jaata hai; periodic rebuild ya scalable Bloom filter.

**Content dedup** (alag URLs, same content: mirrors, `?sessionid=`, print versions). Web ka ek bada hissa duplicate ya near-duplicate hota hai.

- **Exact duplicate**: content ka SHA-256 (ya sasta 64-bit hash). Same hash pehle dekha = store skip, sirf "URL X ka canonical URL Y hai" record.
- **Near-duplicate**: do pages jinme sirf ad, date ya footer alag ho. Inke liye **simhash**: page ke words/shingles ke hashes se ek 64-bit fingerprint banta hai jiska property hai ki **similar content → fingerprints mein kam bits ka farak** (Hamming distance chhota). Rule jaisa "64 mein se ≤ 3 bits alag = near-duplicate". Fast lookup ke liye fingerprint ko blocks mein tod ke multiple tables mein index karte hain.
- `<link rel="canonical">` tag bhi hint deta hai.

### 4. Distributed crawling: partition by host

Hazaaron crawler nodes mein kaam kaise baantoge? **Host ke hash se** ([hld-12](#/topic/hld-12) consistent hashing):

- `node = hash(host) on ring`. Ek host ke saare URLs **hamesha ek hi node** pe jaate hain.
- Fayda: us host ki politeness state (last fetch time, delay, robots rules, DNS) **ek hi jagah local** hai. Distributed lock ya coordination ki zaroorat hi nahi.
- Jab node A ek page parse karta hai aur link host B ka nikla jo node C ka hai, toh URL C ko bhejo. Yeh **URL exchange** batch mein karo (per destination node buffer, har kuch second flush), ya Kafka topic partitioned by host-hash.
- Node fail → ring pe uske hosts padosi nodes pe chale jaate hain; frontier state disk/Kafka se recover. Kuch URLs dobara fetch ho sakte hain: chalega (idempotent fetch).
- Bahut bade hosts (ek huge site, crores pages) ek node ke liye bhaari ho sakte hain, par politeness ki wajah se unka rate waise bhi limited hai, toh usually problem nahi.

Geographically distributed crawlers (Asia ke sites Asia region se crawl) latency aur bandwidth bachate hain; host → region mapping bhi isi partition logic mein.

### 5. Traps, recrawl freshness aur storage

**Crawler traps**: aise URL spaces jo kabhi khatam nahi hote.

- Infinite calendars (`/calendar?month=2026-13`, `...=2027-01`, ...), session IDs har link mein, `/a/b/a/b/a/b/...` jaise symlink loops, auto-generated faceted search pages.
- Bachav: max URL length (~2,000 chars), max path depth, repeating path segments detect karo, per-host max pages budget, per-host low-quality signal (bahut pages, sab near-duplicate) pe budget kam karo, aur manually maintained blocklist.

**Recrawl freshness**: web badalta rehta hai. Har page ko same frequency pe recrawl karna bandwidth ki barbaadi hai.

- Har URL ka `changeCount / crawlCount` track karo. Har baar content badla mila → interval chhota (jaise half), nahi badla → interval bada (jaise 1.5–2×), min/max bounds ke saath. Adaptive scheduling.
- Important pages (high-traffic, news homepages) ki min frequency zyada.
- **Conditional GET**: `If-None-Match: <etag>` / `If-Modified-Since` bhejo. Server `304` de toh body download hi nahi hoti.
- Sitemaps ke `lastmod` aur RSS feeds bhi change ke signals hain.
- Recrawl scheduler `nextCrawlAt` pe index rakhta hai aur due URLs ko frontier mein daalta hai.

**Storage**: lakhon chhote files object store ke liye bure hain (per-object overhead). Isliye pages ko bade **append-only files** (WARC format, jo web archives use karte hain) mein compress karke likho, aur metadata mein `file + offset` rakho. Sequential writes, achha compression, aur batch processing (Spark) ke liye perfect.

## Trade-offs and alternatives

| Decision | Option A | Option B | Hum kya chunte hain aur kyun |
|---|---|---|---|
| Traversal | BFS | DFS | BFS (priority ke saath): important pages jaldi, DFS ek site mein phans jaata hai |
| Frontier | Single priority queue | Front (priority) + back (per-host) queues + heap | Two-level: priority aur politeness dono |
| Work split | Random / URL hash | Host hash (consistent hashing) | Host hash: politeness state local, no coordination |
| URL seen | Exact set in KV | Bloom filter (+ KV confirm) | Bloom first: memory sasta, fast; ~1% miss acceptable |
| Near-dup | Exact hash only | Simhash | Dono: exact hash sasta, simhash near-dups pakadta hai |
| Recrawl | Fixed interval | Adaptive by change rate | Adaptive: bandwidth bachata hai, fresh pages jaldi |
| Page storage | One object per page | Bade WARC append files | Append files: object-count overhead kam, compression achha |
| Fetch I/O | Thread per request (platform) | Async / virtual threads | Async ya virtual threads: hazaaron concurrent slow fetches |

## Failures, bottlenecks and scaling

- **10x pages**: nodes add karo; host-hash ring rebalance. Bandwidth (egress se zyada ingress) aur DNS pehle bottleneck banenge; resolver cluster aur bandwidth plan karo.
- **Slow / hostile servers**: connect timeout (~5 s), read timeout, max page size (~10 MB), aur per-host concurrency 1. Ek slow server sirf apni back queue rokta hai.
- **Node crash**: frontier disk-backed + checkpoint; restart pe resume. In-flight URLs dobara fetch (at-least-once). Downstream consumers `urlHash + fetchedAt` se dedupe.
- **Bloom filter full**: false positive rate badhta hai, crawl coverage girti hai. Monitor karo aur rebuild/scale karo.
- **Hot host**: ek domain ke crores URLs. Politeness rate cap hai, toh woh queue lambi rehti hai; priority se important pages pehle, budget se baaki trim.
- **Being a bad citizen**: kisi site se complaint aaye, toh per-host policy override (pause / slower), clear User-Agent with contact URL.
- **Spider traps**: per-host page budget aur URL heuristics; alert jab koi host budget hit kare.

Monitoring: pages fetched/s, fetch error rate by type (DNS, timeout, 4xx, 5xx), per-host queue age, frontier size, robots.txt fetch failures, duplicate rate (content), bandwidth, `304` ratio (recrawl efficiency), Bloom filter fill ratio.

## How to run this in a 45-minute interview

| Minutes | Kya karna hai |
|---|---|
| 0–5 | Scope: purpose, content types, scale, politeness, freshness |
| 5–9 | Estimates: pages/s, bandwidth, storage, seen-URL set size → Bloom filter |
| 9–12 | Control-plane API + `pages.fetched` event contract |
| 12–16 | Data model: URL metadata, host table, frontier, WARC storage |
| 16–23 | HLD loop: frontier → fetch → parse → store → extract → dedup → frontier |
| 23–38 | Deep dives: two-level frontier with politeness heap, host partitioning, URL + content dedup |
| 38–45 | Traps, recrawl, failures, monitoring |

**L4 answer must cover**: BFS loop, frontier, politeness per host, robots.txt, URL dedup (hash set ya Bloom), content dedup with hash, storage, multiple workers.

**L5 extras**: front/back queues + heap, partition by host and URL exchange, DNS caching and per-IP politeness, simhash for near-dups, adaptive recrawl with conditional GET, trap heuristics, WARC-style storage, at-least-once with idempotent downstream.

Common follow-ups:

- **"Crawler kisi website ko gira na de, guarantee kaise?"** Per-host single queue + min delay heap, robots crawl-delay, adaptive slowdown on 429/503, per-IP limits.
- **"Same page do baar crawl ho gaya, problem?"** Thoda bandwidth waste, correctness issue nahi; downstream idempotent. Isliye at-least-once theek hai.
- **"JavaScript-heavy sites?"** Ek alag rendering queue with headless browsers, sirf un hosts ke liye jahan static HTML khaali milta hai. Bahut mehenga, isliye selective.
- **"Bloom filter ka false positive kya bigaadta hai?"** Kuch naye URLs galti se "seen" lagenge aur skip honge. Importance high ho toh KV se confirm karo.

## Quick recap

- Crawler = distributed, polite BFS: frontier → fetch → parse → store → extract links → dedup → frontier.
- ~1B pages/month ≈ 400 pages/s; bottleneck network aur politeness hai, CPU nahi. Async I/O ya virtual threads.
- Frontier do layer: **front queues** (priority) + **back queues** (ek host ek queue) + **min-heap of next allowed time**.
- robots.txt (RFC 9309) aur DNS dono cache karo; per-IP politeness bhi.
- URL dedup: normalize → hash → Bloom filter (+ KV). Content dedup: exact hash + **simhash** for near-dups.
- Partition **by host** (consistent hashing): politeness state local, URLs batch mein exchange.
- Traps: URL length/depth caps, repeating segments, per-host budgets.
- Recrawl adaptive by change rate + conditional GET (`304`); pages bade WARC files mein store.

::: card
@q Web crawler ka core loop kya hai?
@a Frontier se URL lo, DNS resolve karo, robots.txt check karo, page fetch karo, parse karke content dedup karo, store karo, links extract karke normalize karo, seen check karo, naye URLs priority ke saath frontier mein daalo. Basically ek distributed, polite BFS.
:::

::: card
@q URL frontier mein front queues aur back queues kya hain?
@a Front queues priority ke hisaab se (high/medium/low), jisse important pages pehle aayein. Back queues mein har queue sirf ek host ke URLs rakhti hai, aur ek min-heap har host ka next allowed fetch time rakhta hai. Isse priority aur politeness dono milte hain.
:::

::: card
@q Politeness kaise ensure karte ho?
@a Ek host pe ek time pe ek hi connection, requests ke beech delay (default ~1 s ya robots ka crawl-delay), server slow ho ya 429/503 de toh delay badhao, aur shared hosting ke liye per-IP limit bhi. Saath mein clear User-Agent with contact info.
:::

::: card
@q Crawler ko machines mein kaise partition karoge?
@a Host ke hash se consistent hashing ring pe. Ek host ke saare URLs ek hi node pe, toh politeness state, robots rules aur DNS cache local rehte hain, koi distributed lock nahi. Doosre node ke host ke links batch mein us node ko bheje jaate hain.
:::

::: card
@q Seen URLs check ke liye Bloom filter kyun, aur risk kya hai?
@a 10–20 billion URLs ka exact set ~100+ GB hai; Bloom filter ~10 bits/URL pe ~1% false positive deta hai, bahut kam memory mein. Risk: false positive ki wajah se kuch naye URLs skip ho jaate hain. Crawler ke liye acceptable, ya "maybe seen" pe KV se confirm karo.
:::

::: card
@q URL normalization mein kya kya karte ho?
@a Scheme aur host lowercase, default port (80/443) hatao, fragment (#...) hatao, relative ko absolute, ../ resolve, query params sort, tracking params (utm_*) strip. Bina iske same page alag URLs se baar baar crawl hoga.
:::

::: card
@q Near-duplicate pages kaise detect karte ho?
@a Simhash: page ke words/shingles ke hashes se 64-bit fingerprint, jisme similar content ka matlab kam bits ka farak (Hamming distance chhota, jaise ≤ 3). Exact duplicates ke liye simple content hash (SHA-256) kaafi hai.
:::

::: card
@q robots.txt ko kaise handle karte ho?
@a Host ke pehle fetch se pehle laao, parse karke ~24 h cache karo. 404 = sab allowed, 5xx/timeout = kuch der us host ko crawl mat karo. Har URL pe longest-matching rule check, crawl-delay respect, aur Sitemap lines se naye URLs.
:::

::: card
@q Crawler traps kya hain aur bachav?
@a Infinite URL spaces: calendar pages jo hamesha next month dete hain, session IDs, repeating path loops, faceted search. Bachav: max URL length aur depth, repeating segments detect, per-host page budget, near-duplicate rate high ho toh budget kam, aur blocklist.
:::

::: card
@q Recrawl kab karte ho?
@a Adaptive: har page ka change rate track karo; badla mila toh interval chhota, nahi badla toh bada (bounds ke saath). Important pages ki min frequency zyada. Conditional GET (ETag / If-Modified-Since) se 304 mile toh body download hi nahi hoti.
:::

::: card
@q Crawled pages store kaise karte ho?
@a Har page ek alag object nahi (billions of tiny objects mehenge aur slow). Pages ko compress karke bade append-only WARC-style files mein likho, metadata mein file + offset rakho. Sequential writes aur batch processing ke liye best.
:::

::: quiz
@q Crawler mein ek host ke saare URLs ek hi node pe kyun bhejte hain?
@options
- Taaki storage kam lage
- Taaki us host ki politeness state (last fetch, delay, robots) local rahe aur koordination na chahiye
- Taaki DNS lookup na karna pade
- Taaki BFS ki jagah DFS ho sake
@answer 2
@explain Host-based partitioning ka main fayda politeness hai: ek host ka rate limit ek hi jagah enforce hota hai, bina distributed locks ke.
:::

::: quiz
@q Seen-URL check ke liye Bloom filter ka false positive crawler pe kya asar daalta hai?
@options
- Ek URL do baar crawl ho jaata hai
- Kuch naye URLs galti se "already seen" maan ke skip ho jaate hain
- Crawler crash ho jaata hai
- robots.txt ignore ho jaata hai
@answer 2
@explain Bloom filter "maybe present" galat bol sakta hai, "definitely absent" kabhi galat nahi. Toh error ek hi direction mein hai: kuch naye URLs miss.
:::

::: quiz
@q Politeness ke liye URL frontier ka sabse sahi structure?
@options
- Ek global FIFO queue
- Ek priority queue by PageRank
- Per-host back queues + min-heap of next allowed fetch time (+ priority front queues)
- Har fetcher ka random URL
@answer 3
@explain Global FIFO mein ek site ke hazaaron URLs consecutive aa sakte hain = site pe hammering. Per-host queues aur heap ek host ko ek time pe ek fetch aur delay dete hain.
:::

::: quiz
@q Do pages ka content sirf date aur ad banner mein alag hai. Inhe duplicate pakadne ke liye kya use karoge?
@options
- SHA-256 of content
- URL hash
- Simhash with small Hamming distance threshold
- robots.txt
@answer 3
@explain SHA-256 ek byte ke farak pe bhi poora alag hota hai. Simhash similar content ke liye similar fingerprint deta hai, isliye near-duplicates pakadta hai.
:::

::: quiz
@q 400 pages/s ke liye crawler ka asli bottleneck kya hota hai?
@options
- CPU for HTML parsing
- Network latency, politeness delays aur DNS; isliye bahut saare concurrent in-flight fetches chahiye
- RAM for storing pages
- Disk seek time
@answer 2
@explain Ek fetch 0.5–2 s le sakta hai aur host pe delay bhi hai. 400/s ke liye ~1,000 concurrent fetches chahiye: async I/O ya virtual threads, aur DNS caching.
:::

::: quiz
@q Recrawl ke waqt bandwidth bachane ka sabse direct tareeka?
@options
- Har page roz recrawl karo
- Conditional GET (ETag / If-Modified-Since) taaki unchanged page pe 304 mile
- robots.txt ignore karo
- Bloom filter bada karo
@answer 2
@explain 304 Not Modified pe body download nahi hoti. Adaptive interval ke saath milke yeh recrawl ko sasta banata hai.
:::

::: quiz
@q Kaunsa crawler trap ka example hai?
@options
- Ek site jo robots.txt mein /admin disallow karti hai
- Ek calendar page jo har baar "next month" ka naya link deta hai, infinite
- Ek page jo 304 return karta hai
- Ek site jiska DNS TTL 60 s hai
@answer 2
@explain Infinite URL space crawler ka budget kha jaata hai. Per-host budgets, depth/length caps aur pattern detection se bachte hain.
:::
