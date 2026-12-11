# Design: Search Autocomplete

Search box mein "ip" type karo aur neeche turant "ipl live score", "iphone 16", "ip address" aa jaate hain. Har keystroke pe ek naya result, aur woh bhi itna tez ki tumhari typing se pehle dikhe. Is feature ko **typeahead** ya **autocomplete** kehte hain. Pehli nazar mein yeh "LIKE 'ip%' query" lagta hai, par lakhon QPS pe, 50 ms ke andar, top results popularity ke hisaab se, trending queries ke saath aur gande suggestions filter karke: yeh ek proper system design problem hai.

Is design ka asli funda ek line mein: **heavy kaam offline karo, online sirf lookup karo.** Kaunsi queries popular hain, yeh query logs se batch mein nikalta hai; serving layer ke paas har prefix ke liye top-K pehle se tayyar hota hai. Is chapter mein trie (top-K cached per node) vs prefix hash table, aggregation pipeline (batch + trending), serving aur sharding, caching layers, filtering aur personalization dekhenge.

## Problem and scope

User search box mein type karta hai; har prefix ke liye hum **top 5–10 suggestions** return karte hain, jo popularity (aur thoda freshness) ke hisaab se ranked hon. Suggestions past search queries se aate hain, documents se nahi.

Clarifying questions:

- **Suggestions ka source?** Assume: dusre users ki past search queries (query logs). Product catalog based suggestions out of scope.
- **Ranking kis pe?** Assume: frequency, recent queries ko zyada weight (time decay), plus trending boost.
- **Sirf prefix match ya beech ka match bhi (fuzzy, typo)?** Assume: prefix match; spell correction out of scope (deep dive mein mention).
- **Kitne suggestions?** 10 max, UI 5–8 dikhata hai.
- **Freshness?** Normal ranking daily update; trending (koi breaking news) ~5–15 minute mein dikhna chahiye.
- **Languages, personalization?** English + Hinglish romanized text; personalization high level pe.
- **Scale?** Assume 100M DAU, har user ~10 searches/day.

## Requirements

### Functional

- Prefix do, top K (default 10) suggestions do, ranked by score.
- Suggestions daily refreshed from query logs; trending queries minutes mein.
- Offensive, illegal, PII wale suggestions kabhi na dikhein (blocklist / filters).
- Locale aware (country/language ke hisaab se alag popularity).
- Optional: user ki apni recent searches upar (personalization).

### Non-functional

| Property | Target |
|---|---|
| Latency | p99 < 50 ms server side, end-to-end < 100–150 ms (har keystroke pe) |
| Availability | 99.99%; autocomplete down = search box "dumb" ho jaata hai, search phir bhi chalta hai (graceful) |
| Consistency | Eventual chalega; do users ko thode alag suggestions dikhein toh koi problem nahi |
| Freshness | Base ranking: daily; trending: ~10 minutes |
| Scale | ~100–200K QPS peak suggestion requests |

### Out of scope

- Spell correction, fuzzy match, semantic suggestions (deep dive mein bas mention).
- Search results page khud (ranking of documents), [hld-25](#/topic/hld-25) inverted index ka kaam.
- Ads in suggestions.

## Back-of-the-envelope estimates

| Quantity | Math | Result |
|---|---|---|
| Searches/day | 100M DAU × 10 | 1B searches/day |
| Suggest requests per search | ~20 char query, debounce ke baad ~5–6 requests | ~6 |
| Suggest requests/day | 1B × 6 | 6B/day |
| Avg QPS | 6B / 10^5 s | **~60K QPS** |
| Peak QPS | ~2–3× avg | **~150K QPS** |
| Query log volume | 1B × ~100 B (query, ts, locale, userId hash) | ~100 GB/day raw |
| Distinct queries/day | long tail, maan lo ~10% unique | ~100M/day |
| Queries kept for suggestions | sirf woh jo min threshold paar karein | ~50M |
| Index size | ~200M distinct prefixes × ~60 B (prefix + 10 query IDs) + 50M queries × 25 B | **~15 GB** |

Isse decisions:

- **~15 GB** index ek badi machine ki RAM mein aa jaata hai. Matlab sharding ki zaroorat sirf tab jab size bahut badhe (multi-locale × multiple languages); shuru mein **har serving node pe full copy + replicas**. 150K QPS / ~20K QPS per node (in-memory lookup, mostly network cost) → ~10 nodes + headroom, per region.
- Read:write ratio extreme hai: online path pe **koi write nahi**. Writes offline pipeline mein, batch mein. Isliye serving index **immutable snapshot** ho sakta hai.
- 100 GB/day logs = Kafka + object store + Spark jaisa batch job comfortably handle karta hai.

## API design

```http
GET /v1/suggest?q=ipl%20s&limit=10&locale=en-IN
Authorization: optional (personalization ke liye)

200 OK
Cache-Control: public, max-age=300
{
  "prefix": "ipl s",
  "suggestions": [
    { "text": "ipl schedule", "type": "query" },
    { "text": "ipl score", "type": "trending" }
  ],
  "indexVersion": "2026-12-11T02"
}
```

Notes:

- `q` ko normalize karo: lowercase, extra spaces trim, Unicode normalize. Cache key bhi normalized prefix pe.
- **Logged-out / non-personalized** responses public aur cacheable (CDN, browser). Personalized part (user ki recent searches) alag endpoint ya client-side merge, taaki shared cache poison na ho.
- Koi pagination nahi; K fixed aur chhota.
- Query log ingestion internal hai: search service jab bhi actual search hota hai (Enter / click), ek event Kafka pe daalta hai:

```json
{ "query": "ipl schedule", "locale": "en-IN", "ts": "2026-12-11T09:14:03Z",
  "userIdHash": "h_9a1c", "source": "search_submit" }
```

Sirf **submitted** searches count karo, har keystroke nahi; warna aadhi-adhoori prefixes ("ipl sc") khud popular ban jayengi.

## Data model

| Data | Store | Shape |
|---|---|---|
| Raw query events | Kafka → object store (Parquet, partitioned by date/hour) | `query, locale, ts, userIdHash` |
| Aggregated counts | Data warehouse / object store table | `(locale, query) → count_by_day[], score` |
| Blocklist | Small SQL table + in-memory set | `pattern, type (exact/prefix/regex), reason` |
| Serving index | Immutable snapshot file in object store, loaded into RAM | trie or prefix → top-K list |
| Trending overlay | Redis / in-memory | `(locale, prefix) → [query, trendScore]`, TTL ~1 hr |
| Personal history | KV (per user) | `userId → last 50 queries` |

Serving index ka logical shape (prefix hash table version):

```text
key:   "en-IN|ip"
value: [q_812 "ipl live score" 1200, q_77 "iphone" 900, q_91 "iphone 16" 700, ...]   (top K, pre-sorted)
```

Index **versioned** hai (`indexVersion = 2026-12-11T02`). Naya build object store mein aata hai, nodes use background mein load karte hain, phir atomically swap. Rollback = purana version load karo.

## High-level design

```mermaid
flowchart LR
    U["Browser / app"] --> CDN["CDN edge cache"]
    CDN --> SS["Suggest service (in-memory index)"]
    SS --> TR[("Trending overlay: Redis")]
    SRCH["Search service"] -->|"query events"| K["Kafka"]
    K --> STR["Stream job: trending (Flink)"]
    STR --> TR
    K --> RAW[("Raw logs: object store")]
    RAW --> BATCH["Batch aggregation (Spark, hourly/daily)"]
    BATCH --> BUILD["Index builder + filters"]
    BUILD --> IDX[("Versioned index snapshots")]
    IDX -->|"load + swap"| SS
```

**Read path (user type karta hai):**

1. Client ~100–150 ms **debounce** karta hai (har keystroke pe request nahi), aur apne local cache mein prefix dekhta hai.
2. Miss → `GET /v1/suggest?q=ip` → CDN. Popular prefixes ("a", "ip", "wea") ka response CDN pe cached milta hai.
3. CDN miss → suggest service. Woh in-memory index se prefix ka precomputed top-K nikalta hai (microseconds), trending overlay merge karta hai, blocklist recheck karta hai, return.

**Write path (offline):**

1. Search service submitted queries Kafka pe daalta hai.
2. Kafka se do consumers: (a) raw logs object store mein, (b) stream job jo last few minutes ki counts dekh ke trending nikalta hai.
3. Batch job (har ghante / din) counts aggregate karta hai, time decay lagata hai, filters lagata hai, aur naya index build karke object store mein likhta hai.
4. Serving nodes naya version pull karke swap karte hain.

## Deep dives

### 1. Index structure: trie with top-K per node vs prefix hash table

**Naive trie**: har character ek node, query ke end pe count. Prefix "ip" ke liye: "ip" node tak jao (O(p)), phir poora subtree traverse karo saari queries nikaalne ke liye, sort karo, top K lo. Problem: "i" ka subtree crores queries ka hai. Har keystroke pe subtree walk = bahut slow.

**Fix: har node pe top-K precompute karo.** Build ke waqt post-order traversal: ek node ka top-K = uski apni query (agar terminal hai) + saare children ke top-K lists ka merge, phir best K. Query time pe sirf prefix tak walk aur cached list return: **O(prefix length)**, subtree ko chhoona hi nahi.

```java run
class Main {
    static final int K = 3;

    static class Node {
        final TreeMap<Character, Node> children = new TreeMap<>();
        List<String> topK = new ArrayList<>(); // precomputed suggestions for this prefix
    }

    static class AutocompleteTrie {
        private final Node root = new Node();
        private final Map<String, Long> counts;

        AutocompleteTrie(Map<String, Long> counts) {
            this.counts = counts;
            for (String q : counts.keySet()) insert(q);
            build(root);
        }

        private void insert(String q) {
            Node cur = root;
            for (char ch : q.toCharArray()) cur = cur.children.computeIfAbsent(ch, c -> new Node());
            cur.topK = new ArrayList<>(List.of(q)); // terminal node: the query itself is a candidate
        }

        // Post-order: a node's top-K = best K among its own query and its children's top-K lists.
        private List<String> build(Node node) {
            List<String> candidates = new ArrayList<>(node.topK);
            for (Node child : node.children.values()) candidates.addAll(build(child));
            candidates.sort(Comparator.comparingLong((String s) -> -counts.get(s))
                    .thenComparing(Comparator.naturalOrder()));
            node.topK = new ArrayList<>(candidates.subList(0, Math.min(K, candidates.size())));
            return node.topK;
        }

        List<String> suggest(String prefix) {
            Node cur = root;
            for (char ch : prefix.toCharArray()) {
                cur = cur.children.get(ch);
                if (cur == null) return List.of();
            }
            return cur.topK; // O(prefix length), no subtree walk at query time
        }
    }

    public static void main(String[] args) {
        Map<String, Long> counts = new TreeMap<>();
        counts.put("iphone", 900L);
        counts.put("iphone 16", 700L);
        counts.put("ipl live score", 1200L);
        counts.put("ipl schedule", 650L);
        counts.put("india vs australia", 800L);
        counts.put("instagram", 1500L);
        counts.put("indigo flight status", 300L);
        counts.put("ip address", 650L);

        AutocompleteTrie trie = new AutocompleteTrie(counts);
        for (String p : List.of("i", "ip", "iph", "ipl", "ind", "java")) {
            System.out.println(p + " -> " + trie.suggest(p));
        }
    }
}
```

```output
i -> [instagram, ipl live score, iphone]
ip -> [ipl live score, iphone, iphone 16]
iph -> [iphone, iphone 16]
ipl -> [ipl live score, ipl schedule]
ind -> [india vs australia, indigo flight status]
java -> []
```

Dekho: "ip" ke liye "ip address" (650) aur "ipl schedule" (650) top 3 mein nahi aaye kyunki 1200, 900, 700 upar hain. Build ek baar offline hota hai, isliye merge-and-sort ka cost serving pe nahi lagta. (Real build mein har child ke list pe K-way merge ya ek size-K heap use karo; demo mein simple sort.)

**Prefix hash table** (alternative): trie ko "flatten" kar do. Har prefix (max length ~20–30 chars tak) ek key, value = top-K list. `map.get("ip")` = O(1). Isse Redis / KV store mein bhi rakh sakte ho, ya ek sorted file mein.

| | Trie with top-K | Prefix hash table |
|---|---|---|
| Lookup | O(prefix length) pointer walk | O(1) hash lookup |
| Memory | Prefixes share nodes; par pointer-heavy (Java objects mein bahut overhead) | Har prefix alag key, prefix strings repeat hote hain |
| Build | Post-order merge | Har query ke har prefix pe emit, phir group-by prefix → top-K (MapReduce friendly) |
| Distributed KV mein rakhna | Mushkil | Aasaan (key-value) |
| Updates | In-place mushkil | Key-level replace possible |

**Humara choice**: build pipeline **MapReduce-style prefix table** banata hai (har query → uske saare prefixes emit → group by prefix → top-K). Serving node use memory mein compact form mein load karta hai: ya toh flat hash map, ya compact array-based trie (FST jaisa, jo Lucene use karta hai). Interview mein dono samjhao, phir bolo "online path pe O(prefix) lookup + precomputed top-K, yahi asli insight hai."

Memory tip: lists mein poori strings mat rakho; **query IDs** rakho (4 bytes) aur ek alag `id → string` array.

### 2. Offline aggregation pipeline: batch + trending

**Batch (base ranking)**:

1. Raw logs (object store, hourly partitions) → Spark job.
2. Normalize: lowercase, whitespace, Unicode; bots aur spam filter (ek IP se 10,000 same queries ko ek hi count karo, ya distinct users count karo).
3. Count per `(locale, query)` per day.
4. **Score with time decay**: `score = Σ count_day × 0.9^(age_in_days)` (maan lo). Kal ka popular, 6 mahine purane popular se upar. Window ~30–90 din.
5. Threshold: score < min ho toh drop (long tail aur PII leak dono kam).
6. Filters (neeche) → emit prefixes → top-K per prefix → index file + manifest (`version`, checksum).

**Trending (fast path)**:

Daily build breaking news miss karega ("earthquake delhi" abhi 10 minute pehle shuru hua). Isliye stream job (Flink / Kafka Streams) sliding window (last 10–15 min) mein counts nikalta hai aur **baseline se compare** karta hai: "is query ka current rate uske normal rate se 10x zyada hai" = trending. Sirf absolute count nahi, warna "facebook" hamesha trending hoga.

Trending queries ke prefixes `(locale, prefix) → trending list` Redis mein TTL ke saath likhe jaate hain. Serving time pe: base top-K + trending list merge (trending ko thoda boost), phir top K.

Count-Min Sketch ([hld-23](#/topic/hld-23)) stream job mein memory bachane ke kaam aata hai: crores distinct queries ka exact count rakhne ki jagah approx counts fixed memory mein.

### 3. Serving layer aur sharding

**Shuru: full replication.** ~15 GB index ek node pe RAM mein, har node identical. LB round-robin. Koi cross-node call nahi. Naya version: har node background mein load kare, health check pass kare, phir pointer swap (blue/green per node). Isse p99 bahut predictable rehta hai.

**Jab index ek machine mein na aaye** (bahut saare locales, bade K, personalization features): shard karo.

- **Shard by locale** pehle: `en-IN`, `hi-IN`, `en-US` alag clusters. Natural boundary, cross-shard query nahi.
- **Shard by prefix range** agar ek locale bhi bada ho: first 1–2 characters ke ranges. Par naive "a–c, d–f..." skewed hai: "s" aur "a" se shuru hone wali queries "x", "z" se kahin zyada. Fix: ranges **traffic aur size ke hisaab se** split karo (jaise "s" ko "sa–sh", "si–sz" mein), ek shard map rakho jo builder publish kare.
- Hash sharding by prefix bhi chalega (koi bhi prefix ek hi shard pe deterministic), kyunki har request ek hi prefix ke liye hai, scatter-gather nahi chahiye.

Hot prefixes ("a", "i", single letters) sabse zyada traffic laate hain, par yeh hi CDN pe sabse achhe cache hote hain. Isliye serving layer pe hot shard ka problem kam hota hai.

### 4. Browser aur CDN caching

Har keystroke pe server tak jaana zaroori nahi. Layers ([hld-06](#/topic/hld-06), [hld-13](#/topic/hld-13)):

1. **Debounce** (~100–150 ms): fast typists ke intermediate prefixes skip. Requests ~40–60% kam.
2. **Browser cache**: response pe `Cache-Control: max-age=300`. User ne backspace kiya ("ipl s" → "ipl") toh "ipl" ka result local cache se.
3. **CDN cache**: non-personalized responses public hain. Top kuch lakh prefixes saare traffic ka bada hissa hain (power law), toh CDN hit ratio high. TTL ~5–60 min; trending ke liye chhota TTL.
4. **Server in-memory index**: CDN miss bhi microseconds mein.

Prefetch trick: jab user "ip" pe hai, response mein "ipl", "iph" ke top results bhi bhej do (thoda bada payload), taaki agla keystroke network pe jaaye hi nahi. Yeh trade-off hai: payload size vs round trips.

::: warn
Personalized suggestions (user ki recent searches) ko kabhi public CDN cache mein mat jaane do. Ya toh alag endpoint (`private, no-store`), ya client-side apni local history se merge. Warna ek user ki search history doosre ko dikh sakti hai, jo privacy incident hai.
:::

### 5. Filtering aur personalization

**Filtering** do jagah:

- **Build time**: blocklist (gaali, hate, adult, illegal, violent), PII patterns (phone numbers, emails, card-number jaisi strings), legal takedowns. Low-count queries drop (kisi ek user ki private query jaise "ramesh sharma ka phone number xxx" suggestion na bane). Classifier model bhi lag sakta hai.
- **Serve time**: blocklist ka chhota in-memory set dobara check, kyunki naya block urgent ho sakta hai aur next build ka wait nahi kar sakte. Hot-reload karne wala blocklist (config push) zaroori.

**Personalization** (high level): global index ko personal mat banao (har user ka trie impossible). Serve time pe merge karo:

```text
final = mergeRanked(
    userRecentQueries matching prefix  (boosted, max 2-3),
    trending for (locale, prefix),
    global top-K for (locale, prefix))
dedupe, filter, take K
```

User history ek per-user KV mein (last ~50 searches) ya sirf device pe. Location (city) aur language bhi signals hain: "pizza" Delhi mein aur Bangalore mein alag top-K.

**Spell correction / fuzzy** (agar poochha): edit-distance-1 variants pe lookup, ya keyboard-aware typo model; mostly ek alag "did you mean" system. Interview mein mention kaafi hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | Hum kya chunte hain aur kyun |
|---|---|---|---|
| Index structure | Trie with top-K per node | Prefix → top-K hash table | Build: prefix table (MapReduce friendly). Serve: memory mein compact map/trie. Asli cheez precomputed top-K hai |
| Top-K compute | Query time (subtree walk) | Build time (precompute) | Build time: online path O(prefix) aur predictable |
| Freshness | Sirf daily batch | Batch + streaming trending | Dono: batch stable ranking, stream breaking news |
| Serving data | Full replica per node | Sharded by locale / prefix range | Full replica jab tak RAM mein aaye; phir locale, phir weighted prefix ranges |
| Index update | In-place mutation | Immutable versioned snapshot + swap | Snapshot: no locks, easy rollback, cache-friendly |
| Counting | Exact counts | Count-Min Sketch in stream | Batch exact; stream mein CMS for memory |
| Personalization | Per-user index | Serve-time merge with user history | Merge: sasta, global index shared aur cacheable |
| Store for prefix table | In-process memory | Redis / KV | In-process: 0 network hop. KV tab jab size bahut bada ho |

## Failures, bottlenecks and scaling

- **10x traffic**: serving nodes stateless + read-only, horizontally add karo; CDN hit ratio badhao (TTL, prefetch). Index size same rehta hai.
- **Bad index build** (bug ne sab suggestions khaali kar diye, ya blocklist skip ho gaya): builder mein validation gates (size within ±20% of last, golden prefixes ke expected results, blocklist test set), canary nodes pe pehle load, auto-rollback. Yeh real-world mein sabse common incident hai.
- **Offensive suggestion live chala gaya**: serve-time blocklist hot reload + CDN purge for that prefix. Minutes mein fix hona chahiye.
- **Kafka lag / stream job down**: trending stale ho jaata hai, base suggestions chalte rehte hain. Graceful degradation.
- **Node restart**: 15 GB load mein time lagta hai; nodes ko local disk pe last index rakhne do (fast warm start), aur readiness tabhi green jab index loaded.
- **Hot prefix**: CDN + in-memory; agar CDN bypass (personalized), toh per-node local LRU on prefix.
- **Manipulation**: bots ek query ko artificially trending banayein. Distinct users count karo, rate limit ([hld-20](#/topic/hld-20)), anomaly detection.

Monitoring: suggest p99 latency, CDN hit ratio, empty-result rate per prefix length, suggestion click-through rate (quality signal), index version per node (sab same?), build pipeline freshness (last successful build age), trending lag.

## How to run this in a 45-minute interview

| Minutes | Kya karna hai |
|---|---|
| 0–5 | Scope: source of suggestions, K, freshness, personalization, scale |
| 5–9 | Estimates: QPS from keystrokes, index size → "RAM mein aa jaata hai" |
| 9–12 | API (`GET /suggest?q=`), caching headers, query log event |
| 12–16 | Data model: raw logs, aggregated counts, versioned index |
| 16–24 | HLD: offline pipeline vs online serving; read path with debounce + CDN |
| 24–40 | Deep dives: trie with top-K (draw it), aggregation + time decay + trending, sharding by prefix |
| 40–45 | Filtering, personalization merge, failure: bad build rollback |

**L4 answer must cover**: trie aur uski problem, top-K per node precompute, offline aggregation from logs, in-memory serving, basic caching (CDN/browser), debounce.

**L5 extras**: versioned immutable index + canary + rollback, trending via stream with baseline comparison, skew-aware prefix sharding, public vs personalized cache separation, build-time + serve-time filtering, Count-Min Sketch, quality metrics (CTR).

Common follow-ups:

- **"Ek naya query abhi bahut search ho raha hai, kitni der mein dikhega?"** Stream job ke window jitna (~5–15 min) via trending overlay; base index mein next batch pe.
- **"Trie update real-time kyun nahi karte?"** Har search pe har prefix node ka top-K update = hazaaron writes per search, locks, aur ranking noisy. Batch + overlay sasta aur stable hai.
- **"Memory kam karni ho toh?"** Query IDs instead of strings, K chhota, max prefix length cap (~20 chars ke baad suggestions useless), compact trie/FST, low-score queries drop.
- **"Multi-language?"** Locale-wise separate indexes; transliteration (Hinglish "kaise" vs Devanagari) ke liye normalization layer.

## Quick recap

- Golden rule: **offline mein heavy compute, online mein sirf lookup**.
- Trie ka naive subtree walk slow hai; har node pe **top-K precompute** karo → query O(prefix length).
- Prefix hash table = flattened trie; MapReduce se banana aasaan, KV mein rakhna aasaan.
- Pipeline: search events → Kafka → batch aggregation with time decay → filters → versioned index → nodes swap.
- Trending: stream job sliding window, baseline se compare, Redis overlay with TTL, serve time pe merge.
- Index ~15 GB → full replica per node; zaroorat pade toh locale, phir traffic-weighted prefix ranges se shard.
- Caching: debounce + browser + CDN (sirf non-personalized) + in-memory.
- Filtering build time + serve time (hot-reload blocklist); personalization serve-time merge.

::: card
@q Autocomplete design ka core principle kya hai?
@a Heavy kaam offline, online sirf lookup. Query logs se popularity batch mein nikalti hai aur har prefix ka top-K pehle se compute hota hai. Serving pe koi write nahi, sirf in-memory lookup: isliye 50 ms p99 aur lakhon QPS possible.
:::

::: card
@q Naive trie autocomplete ke liye slow kyun hai, aur fix kya hai?
@a Naive trie mein prefix node tak jaake poora subtree traverse karna padta hai saari matching queries nikaalne ke liye, phir sort. "a" ya "i" ka subtree crores queries ka hai. Fix: build time pe har node pe top-K list cache karo (post-order merge of children), query time pe sirf O(prefix length) walk.
:::

::: card
@q Trie vs prefix hash table: kya farak hai?
@a Prefix hash table trie ko flatten karta hai: har prefix ek key, value top-K list. Lookup O(1), KV store mein rakhna aur MapReduce se banana aasaan. Trie prefixes ke nodes share karta hai par pointer-heavy hai. Dono mein asli trick precomputed top-K hai.
:::

::: card
@q Query counts mein time decay kyun aur kaise?
@a Purani popularity hamesha upar na rahe, isliye. Score = sum of daily counts × decay^(age in days), jaise 0.9^age. Kal ki popular query 6 mahine purani se upar aati hai. Window 30–90 din, aur min threshold se long tail drop.
:::

::: card
@q Trending queries minutes mein kaise dikhaoge?
@a Kafka pe query events ka stream job (Flink/Kafka Streams) sliding window (10–15 min) mein counts nikaalta hai aur har query ke normal baseline se compare karta hai (10x spike = trending). Trending prefixes Redis overlay mein TTL ke saath; serve time pe base top-K ke saath merge.
:::

::: card
@q Sirf submitted searches hi count kyun karte ho, har keystroke kyun nahi?
@a Keystroke prefixes count kiye toh "ipl sc" jaise adhoore strings khud popular ban jayenge aur suggestions mein aayenge. Sirf Enter/click wali final queries hi user intent batati hain.
:::

::: card
@q Serving index ko kaise update karte ho bina downtime ke?
@a Index immutable, versioned snapshot hai. Builder naya version object store mein likhta hai with validation; nodes background mein load karte hain, health check, phir atomic pointer swap. Canary nodes pe pehle, problem ho toh purana version load karke rollback.
:::

::: card
@q Autocomplete ko shard kaise karoge?
@a Pehle zaroorat dekho: ~15 GB index RAM mein aa jaata hai toh full replica per node, no sharding. Bade pe pehle locale se shard, phir prefix ranges se, par ranges traffic-weighted ("s" aur "a" ko chhote ranges mein split) kyunki first-letter distribution skewed hai.
:::

::: card
@q Autocomplete mein caching layers kaunsi hain?
@a Client debounce (100–150 ms), browser cache (backspace pe kaam aata hai), CDN pe non-personalized prefixes (power law ki wajah se high hit ratio), aur server ka in-memory index. Personalized responses kabhi public cache mein nahi.
:::

::: card
@q Offensive ya PII suggestions kaise rokoge?
@a Build time: blocklist, PII regex (phone, email), classifier, aur low-count threshold taaki kisi ek user ki private query suggestion na bane. Serve time: hot-reloadable blocklist dobara check, taaki urgent block next build ka wait na kare, saath mein CDN purge.
:::

::: card
@q Personalization kaise add karoge bina har user ka index banaye?
@a Serve time merge: user ki recent matching searches (per-user KV ya device pe) ko 2–3 slots, phir trending, phir global top-K, dedupe aur filter karke K return. Global index shared aur cacheable rehta hai.
:::

::: quiz
@q Trie mein har node pe top-K precompute karne se query time complexity kya ho jaati hai?
@options
- O(total queries)
- O(prefix length)
- O(subtree size × log K)
- O(K × total nodes)
@answer 2
@explain Sirf prefix ke characters pe walk karna hai, phir us node ki cached list return. Subtree ko query time pe chhoona hi nahi padta.
:::

::: quiz
@q Autocomplete ka serving index ~15 GB hai. Shuruaati design mein kya best hai?
@options
- Har prefix ko consistent hashing se 100 shards mein baanto
- Har serving node pe full copy in RAM, replicas ke saath
- SQL table mein LIKE 'prefix%' queries
- Har request pe Spark job
@answer 2
@explain 15 GB ek machine ki RAM mein aaraam se aata hai. Full replica ka matlab koi cross-node call nahi, simple LB, predictable latency. Shard tab karo jab size machine se bada ho.
:::

::: quiz
@q Trending detect karne ka sabse sahi signal kya hai?
@options
- Kisi query ka all-time total count
- Last window ka count uske normal baseline rate se bahut zyada hona
- Query ki length
- Alphabetical order
@answer 2
@explain Absolute count se "facebook", "youtube" hamesha trending dikhenge. Trending ka matlab hai normal se achanak spike, isliye baseline se ratio dekho.
:::

::: quiz
@q Personalized suggestions ke saath CDN caching ka sahi approach kya hai?
@options
- Personalized responses bhi public CDN pe cache karo, TTL chhota rakho
- Non-personalized responses CDN pe; personal part alag private endpoint ya client-side merge
- CDN band kar do
- User ID ko URL path mein daal ke cache karo
@answer 2
@explain Public cache mein personal data = privacy leak ka risk aur hit ratio bhi zero. Shared global part cache karo, personal part alag se merge.
:::

::: quiz
@q Prefix ranges se shard karte waqt "a–c, d–f, ..." equal ranges kyun problem hain?
@options
- Kyunki hash function nahi lagta
- Kyunki first-letter distribution skewed hai; kuch shards bahut hot honge
- Kyunki prefixes sorted nahi hote
- Koi problem nahi hai
@answer 2
@explain "s", "a", "m" se shuru hone wali queries "x", "z" se bahut zyada hain. Ranges ko traffic aur size ke hisaab se weight karke split karo.
:::

::: quiz
@q Real-time mein har search pe trie update kyun nahi karte?
@options
- Java mein trie update possible nahi
- Har search pe saare prefix nodes ke top-K update = bahut writes aur locks; batch + trending overlay sasta aur stable hai
- Kyunki CDN invalidate nahi hota
- Kyunki query logs store nahi hote
@answer 2
@explain Ek 20-char query 20 nodes ke top-K lists ko chhooti hai. Lakhon searches/s pe yeh contention aur noisy ranking deta hai. Immutable index + stream overlay better hai.
:::

::: quiz
@q Ek naye index build ne galti se sab suggestions khaali kar diye. Sabse achha bachav kya hota?
@options
- Kabhi index rebuild mat karo
- Build validation gates (size delta, golden prefixes), canary nodes, aur versioned rollback
- CDN TTL ko 1 saal kar do
- Serving nodes ko DB se direct query karne do
@answer 2
@explain Versioned immutable snapshots ka fayda hi yeh hai: validate karo, canary pe dekho, galat ho toh purana version wapas load.
:::
