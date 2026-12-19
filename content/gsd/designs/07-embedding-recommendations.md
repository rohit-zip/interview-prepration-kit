# Design: Recommendations with Embeddings

"Bazaarly ke home page pe 'Recommended for you' aur product page pe 'Similar items' design karo." Ye sawaal GenAI round mein isliye aata hai kyunki iska dil **embeddings** hain: users aur products ko ek hi vector space mein rakhna, aur crore products mein se kuch sau ko milliseconds mein dhoondhna. Saath mein interviewer do sawaal zaroor poochhta hai: "LLM kahan lagaoge?" aur "LLM se seedha recommend kyun nahi karwate?". Dono ka jawab numbers se aata hai.

Ye [gsd-d06](#/topic/gsd-d06) (Semantic Product Search) wala hi marketplace hai, wahi catalog, wahi LLM enrichment pipeline. Farak: search mein user query deta hai, yahan **query user khud hai** (uski history, session, context). Feed ka funnel shape [hld-d06](#/topic/hld-d06) mein dekha tha (candidates → light ranker → heavy ranker → re-rank); yahan wahi funnel embeddings ke saath, aur woh hisse jo yahan naye hain: **two-tower model ki training**, **feature store** (training aur serving mein same features), **cold start**, diversity ke liye re-ranking, aur evaluation jisme model apne hi data se seekhta hai (feedback loops). Embeddings ka basic [aie-04](#/topic/aie-04) mein aur ANN [aie-08](#/topic/aie-08) mein hai: link karenge, dobara nahi padhayenge.

Framework [gsd-01](#/topic/gsd-01) wala: HLD ke steps plus paanch sawaal (Quality, Cost, Latency, Safety, Fallbacks).

## Problem and scope

**Bazaarly:** ~5 crore (50 million) listings, ~10 crore registered users, ~2 crore DAU. Do surfaces:

1. **Home: "Recommended for you"**: personalised, pehli screen pe 20 items, scroll pe aur.
2. **Product page: "Similar items"**: is product jaise (substitutes). "Frequently bought together" (complements) isi machinery ka cousin hai; ek line mein cover karenge.

Clarifying questions (aur jo jawab hum maan rahe hain):

- **Goal metric?** Purchases (aur GMV) from recommendations, sirf clicks nahi. Clicks pe optimise kiya toh clickbait thumbnails aur "sasta dikhne wale" items jeetenge, returns badhenge.
- **Personalisation kitni fresh?** User ne abhi running shoes dekhe toh home page **usi session** mein badle (seconds se minute).
- **Naye users aur naye items?** Roz ~10 lakh nayi/badli listings, aur naye users bhi: dono ka cold start chahiye.
- **Constraints?** Stock mein, pin code pe deliverable, already khareeda hua nahi (consumables chhod ke), prohibited kabhi nahi, "not interested" ka respect.
- **Explanations?** Haan, chhota chip: "Because you viewed Running Shoes".
- **Latency?** Server p95 ≤ 150 ms (home page ka ek hissa hai, page iska intezaar karta hai).
- **Out of scope:** sponsored recs ka ad auction, email/push recommendations ka scheduling (link [hld-d07](#/topic/hld-d07)), chat-based shopping assistant.

**Kya LLM sahi tool hai?** Per request LLM ko user ki history aur 200 candidates dekar "best 20 chuno" bolna: ~8,000 input tokens, seconds ki latency, aur crore requests pe crore dollars (estimates mein). Recommendations ka kaam **classic two-stage system** karta hai: embeddings se candidates, trained ranker se order. LLM ka sahi kaam offline hai: naye items ke attributes (cold start), explanation text, aur audits ke liye judge. Frontier pe "generative recommenders" hain jo user actions ke sequence pe transformer train karte hain; woh chat LLM nahi hain, aur deep dive 6 mein unki jagah dekhenge.

**Risk tier:** ek galat rec ka nuksaan chhota (ek item ignore hua). Bhaari failures: **sensitive inferences** (health, pregnancy, intimate products ko home page pe ya explanation mein dikhana, shared family phone pe), sellers ka fake engagement se system game karna, popularity bias jo naye/chhote sellers ko kabhi aage nahi aane deta, aur filter bubble. **Human in the loop:** policy team sensitive categories ki list rakhti hai, merchandisers business rules.

gsd-01 ke paanch sawaal, is design ke liye:

| Sawaal | Is design mein |
|---|---|
| **Quality** | Candidates ka recall@k (time-split holdout), ranker ka nDCG/AUC, coverage aur diversity; online purchases/GMV per home session |
| **Cost** | Per-request LLM ~$49M/month (mid model); two-stage system CPU pe milliseconds; offline LLM kaam kuch sau dollars per run |
| **Latency** | p95 ≤ 150 ms: ANN + lookups + chhote rankers; har source pe timeout |
| **Safety** | Sensitive categories, DPDP consent aur erasure, fake engagement, prohibited items, explanation mein hallucinated claims |
| **Fallbacks** | Personalised → session-based → city/category trending → global bestsellers (hamesha precomputed) |

## Requirements

### Functional

1. Home recs: personalised list, cursor pagination, session events turant asar karein.
2. Similar items per product (precomputed + live filters).
3. Har item ke saath optional explanation (source se bana).
4. Exclusions: out of stock, non-deliverable, already bought, "not interested", prohibited, sensitive categories (policy ke hisaab se).
5. Feedback: impressions, clicks, carts, purchases, "not interested" with `recId` aur position.
6. Cold start: naye users (onboarding, context) aur naye items (content se).

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Quality | Offline: candidate recall@1000 aur ranker nDCG@20 regress na ho; online: purchases/GMV per home session upar, guardrails flat | Home page ka sabse bada real estate |
| Latency | Server p95 ≤ 150 ms; hot path pe koi LLM call nahi | Home page render iska intezaar karta hai |
| Cost | Serving CPU-first (GPU sirf heavy ranker agar zaroori); LLM sirf offline, per-run budget cap | 6 crore requests/day pe per-request cost multiply hoti hai |
| Safety / privacy | Sensitive categories policy se; personalisation consent ke saath (DPDP); erasure request pe events, features aur user vectors hatao | Trust, legal |
| Availability | 99.95%; koi bhi source/ranker down ho tab bhi kuch dikhe | Khaali home page sabse bura result |
| Freshness | Session events < 1 min mein; naya item ~1 h mein recommendable (content embedding); item embeddings daily retrain | Session intent tezi se badalta hai |
| Scale | ~1,800 home requests/s peak, sale day ~6,000/s; similar items ~6,000/s peak (mostly cache) | Sale days |

## Back-of-the-envelope estimates

Method [hld-07](#/topic/hld-07) / [gsd-02](#/topic/gsd-02): per second = per day / 10^5, peak = 3x. Prices illustrative: mid **$3 / $15**, small **$0.20 / $1.00** per million tokens, batch 0.5x.

| Quantity | Math | Result |
|---|---|---|
| Home recs requests | 2 crore DAU × 3 home opens = 6 crore/day | **~600/s avg, ~1,800/s peak**, sale day ~6,000/s |
| Similar items | 20 crore product views/day | ~2,000/s avg, ~6,000/s peak → precomputed lists, cache |
| In flight (Little's law) | 1,800/s × 0.15 s | ~270 |
| Events | 2 crore × ~200 events (impressions included) = 400 crore/day | **~40,000/s avg, ~1.2 lakh/s peak**; × 200 B ≈ 800 GB/day |
| Item embeddings | 5 crore × 128 dims × 4 B | ~26 GB float32, ~6.4 GB int8, + HNSW graph (M = 16) ~6.4 GB |
| User long-term vectors | 10 crore × 128 × 4 B | ~51 GB float32 (~13 GB int8) |
| Co-visitation lists | ~1 crore active items × 50 neighbours × 12 B | ~6 GB |
| Online feature store | items 5 crore × ~1 KB + users 10 crore × ~2 KB | ~50 GB + ~200 GB (KV cluster) |
| Heavy ranker work | 1,800 req/s × 200 candidates | ~3.6 lakh item scores/s at peak |

**Thought experiment: LLM per request.** History (~50 events) + 200 candidates (title + attributes, ~30 tokens each) + instructions ≈ **8,000 input tokens**; output: 20 ids + short reasons ≈ **200 tokens**.

```text
mid model:   8,000 x $3 + 200 x $15    = $27,000 per million requests -> $0.027 per request
             x 6 crore/day             = ~$1.6M/day  = ~$49M/month
small model: 8,000 x $0.20 + 200 x $1  = $1,800 per million requests  -> $0.0018 per request
             x 6 crore/day             = ~$108k/day  = ~$3.2M/month
latency:     prefill of 8,000 tokens + 200 output tokens at ~100 tokens/s   -> 2+ s vs a 150 ms budget
```

Aur quality ka sawaal alag: LLM ne Bazaarly ke purchase data se seekha hi nahi ki "running shoes dekhne wale earbuds bhi lete hain". Woh pattern **behaviour data** mein hai, jo two-tower aur co-visitation seedha seekhte hain.

**Offline LLM kaam** (sab batch, LLM gateway [gsd-d05](#/topic/gsd-d05) ke through):

| Job | Math | Cost (illustrative) |
|---|---|---|
| Naye items ke attributes (cold start) | gsd-d06 wali enrichment pipeline, same output | 0 extra (shared) |
| Explanations for top item pairs (small) | 1 crore pairs × (150 in + 30 out) = $300 + $300, batch 0.5x | ~$300 per full refresh |
| Rec-list audits with an LLM judge (mid) | 50,000 samples × (1,500 in + 100 out) = $225 + $75, batch 0.5x | ~$150 per run |

**Latency budget (server p95, illustrative):**

| Stage | p95 |
|---|---|
| Gateway, auth | 10 ms |
| User state: recent events + profile (KV) | 8 ms |
| User tower inference (CPU) | 5 ms |
| Candidate sources, parallel (ANN ~15, co-visitation ~5, trending/geo ~3, recently viewed ~3) | 20 ms |
| Merge, dedupe, filters | 5 ms |
| Light ranker (~1,000 → ~200) | 10 ms |
| Feature fetch (~200 candidates, batch multi-get) | 15 ms |
| Heavy ranker (~200, multi-task DNN) | 35 ms |
| Re-rank (diversity, rules, fatigue) | 5 ms |
| Hydration (title, image, live price) | 15 ms |
| **Total** | **~130 ms** (~20 ms headroom) |

Conclusions: (1) Cost ka bada hissa **events pipeline aur feature store** hai (40k events/s, ~250 GB online features), model nahi. (2) Embeddings chhote hain (item vectors ~6–26 GB): ek-do machines pe ANN, replicas QPS ke liye. (3) LLM ka per-request use dono mein bahut door hai: latency mein 13x se zyada (2+ s vs 150 ms), cost mein crore dollars per month; offline jobs kuch sau dollars ke.

## API design

```http
GET /api/v1/recs/home?limit=20&cursor=...
Authorization: Bearer <user token>       (logged-out: device id; personalisation only with consent)
X-Session-Id: s_44f0
X-Pincode: 411001
```

```json
{
  "recId": "r_9d21",
  "modelVersion": {"twoTower": "tt-2026-12-18", "ranker": "rk-2026-12-15"},
  "items": [
    {"productId": "p_2201", "title": "Sports Socks, pack of 3", "price": 299, "position": 1,
     "reason": {"type": "covisit", "anchorProductId": "p_1001", "anchorTitle": "Running Shoes"}},
    {"productId": "p_3307", "title": "Track Pants", "price": 799, "position": 2,
     "reason": {"type": "similar_to_history"}}
  ],
  "nextCursor": "eyJyIjoicl85ZDIxIiwibyI6MjB9",
  "fallbackLevel": 0
}
```

- `reason` structured hai, text nahi: client template se "Because you viewed Running Shoes" banata hai. Explanation **source se** aata hai (kis anchor item ki co-visitation ne ye candidate diya), isliye sach hai (deep dive 6).
- `fallbackLevel` (0 = full personalised) dashboards aur debugging ke liye: degradation ladder ka kaunsa step chala.
- `nextCursor` mein `recId` hai: page 2 usi candidate set se aata hai (cache), dobara poora funnel nahi.

```http
GET /api/v1/recs/similar/{productId}?limit=12          -> precomputed list + live stock/deliverability filter

POST /api/v1/recs/events                                -> 202 (batched, async)
{ "recId": "r_9d21", "events": [
    {"type": "impression", "productId": "p_2201", "position": 1, "ts": "2026-12-19T10:02:11Z"},
    {"type": "not_interested", "productId": "p_3307", "reasonCode": "already_have"} ] }
```

"Not interested" ek strong negative label bhi hai aur ek hard filter bhi (us item ko 30–90 din mat dikhao).

## Data model

| Store | Kya | Key |
|---|---|---|
| Event log (Kafka → lake) | Impressions, clicks, carts, purchases, not-interested, with `recId`, position, surface | `user_id`, time-partitioned |
| Online feature store (KV) | Latest user features (recent items, category affinity), item features (CTR 1h/7d, price, stock, rating) | `user_id`, `item_id` |
| Offline feature store (lake) | Feature **history** with timestamps, for point-in-time training joins | `(entity, ts)` |
| ANN index | Item vectors from the item tower | `item_id`, versioned by `embed_model` |
| Co-visitation store | Item → top 50 neighbours with scores | `item_id` |
| Precomputed lists | Similar items per product; trending per city/category; global bestsellers | `item_id`, `(city, category)` |
| Served-features log | Exact features the ranker saw per impression ("log at serve time") | `recId` |
| Model registry | Two-tower + ranker versions, metrics, status | `model_version` |

Event (Kafka message):

```json
{"eventId": "e_7b1c", "userId": "u_5521", "sessionId": "s_44f0", "type": "add_to_cart",
 "productId": "p_2201", "surface": "home_recs", "recId": "r_9d21", "position": 1,
 "ts": "2026-12-19T10:02:40Z", "consentPersonalisation": true}
```

```sql
CREATE TABLE feature_definitions (
  name          TEXT PRIMARY KEY,        -- e.g. item_ctr_7d
  entity        TEXT NOT NULL,           -- USER | ITEM | USER_ITEM
  source        TEXT NOT NULL,           -- STREAM | DAILY_BATCH
  transform_ref TEXT NOT NULL,           -- one code path used for both training and serving
  ttl_seconds   INT  NOT NULL,
  default_value TEXT NOT NULL            -- what serving uses when the value is missing
);

CREATE TABLE rec_impressions (
  rec_id          TEXT        NOT NULL,
  position        INT         NOT NULL,
  user_id         BIGINT      NOT NULL,
  item_id         BIGINT      NOT NULL,
  candidate_source TEXT       NOT NULL,  -- ann | covisit | trending | recent | explore
  two_tower_model TEXT        NOT NULL,
  ranker_model    TEXT        NOT NULL,
  served_features JSONB       NOT NULL,  -- exactly what the ranker saw
  shown_prob      REAL,                  -- for explore slots: probability this item was shown
  served_at       TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (rec_id, position)
);
```

`candidate_source` har impression pe isliye: offline pata chale kaunsa source sach mein bikta hai (recall per source), aur explanation usi se. `shown_prob` exploration slots ke liye: baad mein unbiased evaluation ke kaam aata hai (deep dive 7). Vectors pe hamesha `embed_model`: user tower aur item tower ek pair hain, alag versions mix nahi hote.

## High-level design

Online (har home request, ~130 ms):

```mermaid
flowchart LR
    U["App"] --> API["Recs API"]
    API --> US[("User state: recent events")]
    API --> UT["User tower"]
    UT --> ANN[("Item ANN index")]
    API --> CV[("Co-visitation lists")]
    API --> TR[("Trending by city and category")]
    API --> MG["Merge, dedupe, filter"]
    MG --> LR["Light ranker"]
    LR --> FS[("Online feature store")]
    LR --> HR["Heavy ranker"]
    HR --> RR["Re-rank: diversity and rules"]
    RR --> HY["Hydrate: catalog and live price"]
    API --> EV[["Events to Kafka"]]
```

Offline (stream: seconds; batch: daily):

```mermaid
flowchart LR
    EV[["Events in Kafka"]] --> SP["Stream jobs"]
    SP --> OFS[("Online feature store")]
    SP --> US[("User recent events")]
    EV --> LAKE[("Event lake + feature history")]
    LAKE --> TT["Train two-tower"]
    LAKE --> RK["Train rankers"]
    TT --> EMB["Item embeddings"]
    ENR["LLM enrichment, shared with gsd-d06"] --> EMB
    EMB --> IDX["Build ANN index, blue-green"]
    LAKE --> CVJ["Co-visitation job"]
    RK --> GATE["Offline eval gate"]
    TT --> GATE
    GATE --> REG[("Model registry")]
```

**Request path:**

1. API: auth, consent check, session, pin code.
2. User state: last ~50 events (stream job inhe seconds mein KV mein daalta hai) + profile. User tower inhe ek 128-dim vector mein badalta hai (CPU, ~5 ms).
3. Candidate sources **parallel**, har ek ka apna timeout: ANN (user vector ke paas ~500 items), co-visitation (recent items ke neighbours ~300), trending in city/category (~100), recently viewed / re-engage (~50), explore slots for new items (~50).
4. Merge, dedupe (same product, alag sellers ki listings bhi), filters: stock, deliverable, bought, not-interested, prohibited, sensitive policy.
5. Light ranker ~1,000 → ~200; features fetch; heavy ranker ~200 → order.
6. Re-rank: diversity (MMR), freshness, seller diversity, fatigue (same item baar baar nahi), business rules.
7. Hydrate (title, image, live price), response with `recId`; impressions with served features log mein.

## Deep dives

### 1. The funnel: sources, rankers, re-rank

Har stage pe items ka number aur model ka "mehngapan" ulta chalta hai:

| Stage | Items | Model | Per item cost |
|---|---|---|---|
| Catalog | ~5 crore | - | - |
| Candidate generation (sources) | ~1,000 | ANN dot product, lookups | microseconds |
| Light ranker | ~1,000 → ~200 | Chhota GBDT ya dot product + few features | ~10 µs |
| Heavy ranker | ~200 → ordered | Multi-task DNN: P(click), P(cart), P(purchase) | ~100 µs |
| Re-rank | top ~60 → 20 shown | MMR + rules | negligible |

**Ek source kaafi kyun nahi?** Har source ek alag tarah ka "kyun" pakadta hai. Two-tower ANN: "tumhe jo pasand hai uske jaisa". Co-visitation (ek hi session mein saath dekhe/khareede items, offline counts): "jo log ye lete hain woh ye bhi lete hain", yaani complements, jo vector space mein door ho sakte hain. Trending/geo: "abhi tumhare shehar mein kya chal raha hai". Recently viewed: "jo adhoora chhoda". Neeche ek chhota demo: teen users, do sources (two-tower ANN, co-visitation), merge aur dedupe, ek filter, phir ek simple linear ranker. User tower yahan ek stand-in hai (recent item vectors ka recency-weighted average, cart = 3x view); asli user tower ek trained network hai, par output wahi: ek vector. Aakhir mein har user ka **held-out next item** (jo usne asal mein agla khareeda) dekh ke source-wise recall:

```java run
import java.util.*;

record Item(String id, String name, double[] vec, boolean inStock, double ctr) {}

record Event(String type, String itemId) {                       // a user's recent events, oldest first
    @Override public String toString() { return type + " " + itemId; }
}

record User(String name, List<Event> recent, String heldOutNext) {}

record Candidate(String itemId, Set<String> sources, double cosine, double covis) {}

public class Main {
    static final Map<String, Item> ITEMS = new LinkedHashMap<>();
    // Item-to-item co-visitation counts (same-session views and carts), computed offline by a batch job.
    static final Map<String, Map<String, Integer>> COVIS = Map.of(
            "i01", Map.of("i02", 120, "i10", 70, "i12", 60, "i05", 30),
            "i06", Map.of("i05", 50, "i03", 40),
            "i07", Map.of("i08", 150, "i11", 10),
            "i09", Map.of("i10", 90, "i04", 30),
            "i04", Map.of("i10", 60, "i05", 25));

    static void add(String id, String name, boolean inStock, double ctr, double... vec) {
        ITEMS.put(id, new Item(id, name, vec, inStock, ctr));
    }

    // Stand-in for the user tower: a recency-weighted average of recent item vectors (cart counts 3x a view).
    static double[] userVector(List<Event> recent) {
        double[] u = new double[4];
        for (int i = 0; i < recent.size(); i++) {
            Event e = recent.get(i);
            double w = (e.type().equals("cart") ? 3 : 1) * Math.pow(0.8, recent.size() - 1 - i);
            double[] v = ITEMS.get(e.itemId()).vec();
            for (int d = 0; d < 4; d++) u[d] += w * v[d];
        }
        return u;
    }

    static double cosine(double[] a, double[] b) {
        double dot = 0, na = 0, nb = 0;
        for (int i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
        return dot / Math.sqrt(na * nb);
    }

    static List<String> top(Map<String, Double> scores, int k) {
        return scores.entrySet().stream()
                .sorted(Map.Entry.<String, Double>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                .limit(k).map(Map.Entry::getKey).toList();
    }

    static Map<String, Candidate> candidates(User user, boolean print) {
        Set<String> seen = new HashSet<>();
        for (Event e : user.recent()) seen.add(e.itemId());
        double[] u = userVector(user.recent());

        Map<String, Double> ann = new HashMap<>();                    // source 1: two-tower ANN (exact here)
        for (Item it : ITEMS.values()) if (!seen.contains(it.id())) ann.put(it.id(), cosine(u, it.vec()));
        Map<String, Double> covis = new HashMap<>();                  // source 2: co-visitation of recent items
        for (String recentItem : new TreeSet<>(seen))                 // each recent item once
            COVIS.getOrDefault(recentItem, Map.of()).forEach((j, c) -> { if (!seen.contains(j)) covis.merge(j, (double) c, Double::sum); });

        List<String> annTop = top(ann, 5), covisTop = top(covis, 5);
        double maxCovis = covisTop.isEmpty() ? 1 : covis.get(covisTop.get(0));
        Map<String, Candidate> merged = new TreeMap<>();
        for (String id : annTop) merged.put(id, new Candidate(id, new TreeSet<>(Set.of("ann")), ann.get(id), covis.getOrDefault(id, 0.0) / maxCovis));
        for (String id : covisTop) {
            Candidate old = merged.get(id);
            Set<String> src = old == null ? new TreeSet<>() : old.sources();
            src.add("covis");
            merged.put(id, new Candidate(id, src, ann.get(id), covis.get(id) / maxCovis));
        }
        if (print) {
            System.out.println("  ann top-5   " + annTop);
            System.out.println("  covis top-5 " + covisTop);
            System.out.println("  merged      " + merged.size() + " unique (" + (annTop.size() + covisTop.size()) + " before dedupe)");
        }
        return merged;
    }

    // Toy ranker: a fixed linear model over a few features (a real ranker is a trained GBDT or DNN).
    static double rankScore(Candidate c) {
        return 0.6 * c.cosine() + 0.3 * c.covis() + 2.0 * ITEMS.get(c.itemId()).ctr();
    }

    public static void main(String[] args) {
        // Toy item vectors: [sport, ethnic wear, electronics, home]
        add("i01", "Running Shoes", true, 0.050, 0.9, 0.1, 0, 0);
        add("i02", "Sports Socks", true, 0.060, 0.8, 0.1, 0, 0.1);
        add("i03", "Dry-fit T-shirt", true, 0.040, 0.85, 0.3, 0, 0);
        add("i04", "Fitness Band", true, 0.030, 0.6, 0, 0.7, 0);
        add("i05", "Steel Water Bottle", true, 0.045, 0.5, 0, 0, 0.7);
        add("i06", "Yoga Mat", true, 0.035, 0.8, 0.2, 0, 0.3);
        add("i07", "Cotton Kurta", true, 0.055, 0, 0.95, 0, 0.1);
        add("i08", "Silk Dupatta", true, 0.040, 0, 0.9, 0, 0.2);
        add("i09", "Phone Cover", true, 0.050, 0, 0.1, 0.95, 0);
        add("i10", "Wireless Earbuds", true, 0.045, 0.3, 0, 0.9, 0);
        add("i11", "Pressure Cooker", true, 0.030, 0, 0, 0, 1.0);
        add("i12", "Trail Running Shoes", false, 0.050, 0.92, 0.05, 0, 0.05);
        add("i13", "Smart Watch", true, 0.0, 0.45, 0, 0.85, 0);           // listed yesterday: no co-visits yet
        add("i14", "Track Pants", true, 0.040, 0.85, 0.25, 0, 0);

        List<User> users = List.of(
                new User("A", List.of(new Event("view", "i06"), new Event("view", "i01"), new Event("cart", "i01")), "i10"),
                new User("B", List.of(new Event("view", "i11"), new Event("view", "i07")), "i08"),
                new User("C", List.of(new Event("view", "i09"), new Event("view", "i04")), "i13"));

        User a = users.get(0);
        System.out.println("user A recent: " + a.recent());
        Map<String, Candidate> cands = candidates(a, true);
        List<Candidate> ranked = new ArrayList<>();
        for (Candidate c : cands.values()) {
            if (!ITEMS.get(c.itemId()).inStock()) { System.out.println("  filtered    " + c.itemId() + " (out of stock)"); continue; }
            ranked.add(c);
        }
        ranked.sort(Comparator.comparingDouble((Candidate c) -> -rankScore(c)).thenComparing(Candidate::itemId));
        for (int i = 0; i < ranked.size(); i++) {
            Candidate c = ranked.get(i);
            Item it = ITEMS.get(c.itemId());
            System.out.printf(Locale.ROOT, "  %d. %s %-19s %-10s cos %.2f covis %.2f ctr %.3f -> %.3f%n", i + 1, it.id(), it.name(),
                    String.join("+", c.sources()), c.cosine(), c.covis(), it.ctr(), rankScore(c));
        }

        System.out.println("recall of the held-out next item (3 users):");
        int annHits = 0, covisHits = 0, mergedHits = 0;
        for (User u : users) {
            Candidate c = candidates(u, false).get(u.heldOutNext());
            boolean inAnn = c != null && c.sources().contains("ann"), inCovis = c != null && c.sources().contains("covis");
            annHits += inAnn ? 1 : 0; covisHits += inCovis ? 1 : 0; mergedHits += c != null ? 1 : 0;
            System.out.printf("  user %s next=%s  ann %s  covis %s%n", u.name(), u.heldOutNext(), inAnn ? "hit" : "miss", inCovis ? "hit" : "miss");
        }
        System.out.printf("  ann top-5 %d/3, covis top-5 %d/3, merged %d/3%n", annHits, covisHits, mergedHits);
    }
}
```

```output
user A recent: [view i06, view i01, cart i01]
  ann top-5   [i12, i02, i14, i03, i04]
  covis top-5 [i02, i05, i10, i12, i03]
  merged      7 unique (10 before dedupe)
  filtered    i12 (out of stock)
  1. i02 Sports Socks        ann+covis  cos 1.00 covis 1.00 ctr 0.060 -> 1.018
  2. i03 Dry-fit T-shirt     ann+covis  cos 0.98 covis 0.33 ctr 0.040 -> 0.766
  3. i14 Track Pants         ann        cos 0.99 covis 0.00 ctr 0.040 -> 0.672
  4. i05 Steel Water Bottle  covis      cos 0.62 covis 0.67 ctr 0.045 -> 0.659
  5. i10 Wireless Earbuds    covis      cos 0.31 covis 0.58 ctr 0.045 -> 0.453
  6. i04 Fitness Band        ann        cos 0.64 covis 0.00 ctr 0.030 -> 0.447
recall of the held-out next item (3 users):
  user A next=i10  ann miss  covis hit
  user B next=i08  ann hit  covis hit
  user C next=i13  ann hit  covis miss
  ann top-5 2/3, covis top-5 2/3, merged 3/3
```

- User A ne yoga mat dekha aur running shoes cart mein daale. ANN ne "sporty" items diye (trail shoes, socks, track pants, T-shirt, fitness band); co-visitation ne socks, water bottle, **earbuds**, trail shoes, T-shirt. 10 mein se 7 unique: overlap (socks, T-shirt, trail shoes) wahi items hain jinhe dono sources "haan" bolte hain, aur ranker unhe upar rakhta hai (`ann+covis`).
- `i12` trail shoes dono sources mein the, par **out of stock**: merge ke baad filter. Filters candidate stage ke baad, ranker se pehle: out-of-stock ko score karna CPU ki barbaadi hai.
- Earbuds (`i10`) ka cosine sirf 0.31: vector space mein door (electronics). Sirf co-visitation ne pakda, kyunki runners earbuds bhi khareedte hain. Aur held-out data mein user A ka agla purchase wahi earbuds tha: ANN **miss**, co-visitation **hit**.
- User C ka agla item `i13` Smart Watch kal hi list hua: koi co-visit nahi, toh co-visitation **miss**; ANN ne item tower ke content vector se pakda. Yahi cold start ka sabse saaf jawab hai (deep dive 4).
- Source-wise recall 2/3 aur 2/3, merged **3/3**. Candidate generation ko recall se naapte hain (sahi item ~1,000 mein aaya ya nahi), precision se nahi: order ranker ka kaam hai.
- Ranker ke weights (`0.6 cos + 0.3 covis + 2.0 ctr`) yahan haath se rakhe hain. Asli ranker GBDT ya DNN hai jo inhi jaise features (aur sau aur) pe purchases se train hota hai.

**Heavy ranker** multi-task hota hai: ek model P(click), P(add-to-cart), P(purchase) saath predict karta hai, aur final score unka weighted sum (weights business tay karta hai, jaise purchase ka weight sabse zyada). Categorical features (user id, item id, category, brand, city) **embedding tables** se aate hain, jo recommendation models ki memory ka sabse bada hissa hote hain; numeric features (price, CTR, recency) seedhe. Objective clicks nahi, purchases ki taraf jhuka ho: sirf clicks pe train kiya toh clickbait jeetta hai. L5 answer ke liye chaar cheezein aur:

**Labels aur attribution window.** Har `rec_impressions` row ek training example hai, teen labels ke saath, aur unki definition likhit aur versioned: **click** = isi session mein click; **cart** = click ke 24 ghante ke andar add-to-cart; **purchase** = 72 ghante ke andar order, last clicked rec impression ko attribute (last-touch). Sirf **viewable** impressions (item screen pe sach mein render hua) ginte hain; fold ke neeche wale "impressions" fake negatives hain. 72 ghante ka window matlab din D ka purchase label D+3 pe pakka hota hai: ya toh training data 3 din peeche khatam karo, ya click/cart heads taaze data pe aur purchase head lag ke saath. 7 din mein return ya cancel hua order chaho toh negative mein badlo.

**Position bias.** Slot #1 ka item zyada click hota hai kyunki woh #1 pe hai, achha hone ki wajah se nahi; `rec_impressions.position` isi liye log hota hai. Teen auzaar: (1) position ko training mein **feature** rakho aur serving pe sab candidates ke liye **constant** (jaise 1) set karo, taaki model sabko "same slot pe hota toh" ke hisaab se score kare; (2) **inverse propensity weighting**: har position ki examination probability P(seen | position) estimate karo aur clicked examples ko 1 / P se weight do; (3) ye P aata kahan se? Traffic ke chhote slice pe **randomised slots** (top items ka order halka shuffle, jaise adjacent pairs swap): wahan item aur position independent hain, toh position ka asli asar naap sakte ho.

**Heads ko calibrate karo, phir jodo.** Final score ek weighted sum hai, aur weights tabhi matlab rakhte hain jab har head sach mein probability de:

```text
score(u, i) = w_click * pClick + w_cart * pCart + w_buy * pBuy     (each head must be a calibrated probability)
negatives downsampled at keep rate w:   p = q / (q + (1 - q) / w)
  e.g. w = 0.1, raw head output q = 0.50   ->   p = 0.50 / (0.50 + 5.0) = 0.091
```

Training mein negatives aksar downsample hote hain (purchase bahut rare hai), toh raw pBuy kai guna bada nikalta hai; upar ke example mein head 0.50 bolta hai, asal 0.09. Uncalibrated heads weights ko chupchaap tod dete hain: ek head ka scale fool gaya toh woh sum pe haavi ho jaata hai, aur har retrain ke baad weights dobara tune karne padte hain. Ilaaj: downsampling correction, phir har head ke liye recent held-out data pe **Platt scaling** (logit pe chhota logistic fit) ya **isotonic regression**, daily refresh; monitoring mein predicted vs observed rate per bucket (reliability), surface aur category ke hisaab se.

**Light ranker heavy se distilled.** Light ranker (~1,000 → ~200) ka kaam hai woh items na kaate jinhe heavy ranker top pe rakhta. Isliye use raw labels pe alag se nahi, **heavy ranker ke scores pe** train karo (distillation: logged candidate sets pe student GBDT ya chhota MLP sirf saste features se teacher ka order seekhta hai). Metric: heavy ranker ke top 20 mein se kitne light ke top 200 mein bache (target ~99%). Alag-alag train hue rankers aapas mein "disagree" karte hain, aur first cut chupchaap achhe items gira deta hai.

::: interview
"Recommendations ke liye architecture batao." Strong answer: "Two-stage funnel. Pehle candidate generation: kai sources parallel, har ek ka timeout: two-tower ANN se ~500 (user vector ke paas items), co-visitation se ~300 (complements jo vector space mein door ho sakte hain), trending in city/category ~100, recently viewed, aur naye items ke liye explore slots. Merge, dedupe, filters (stock, deliverable, bought, not-interested, prohibited). Phir light ranker 1,000 se 200, heavy multi-task ranker (click, cart, purchase), phir MMR diversity aur business rules, 20 dikhte hain. Candidates ko recall se naapta hoon, ranker ko nDCG aur online purchases se. Latency ~130 ms, aur har stage ka fallback."
:::

### 2. Training the two-tower model

Two-tower = do networks: **user tower** (user features + recent events → vector) aur **item tower** (item id + content: title, category, price band, attributes → vector). Score = dono vectors ka dot product. Item vectors offline compute hote hain aur ANN index mein jaate hain; user vector request pe banta hai. Isi "alag-alag encode, dot product se match" ki wajah se 5 crore items pe retrieval milliseconds mein hota hai ([aie-04](#/topic/aie-04): bi-encoder).

**Training data:** positives = (user state at time t, item jo usne t ke baad click/cart/purchase kiya), purchase ka weight zyada. Negatives kahan se? Har positive ke liye poore 5 crore items pe softmax namumkin hai, toh:

- **In-batch negatives:** ek batch mein (maan lo 4,096 pairs) har user ke liye baaki 4,095 users ke positive items hi negatives. Muft hain (vectors already compute ho chuke), aur bahut saare.
- **Dikkat: sampling bias.** Batch ke items engagement ke hisaab se aate hain, toh popular items negatives mein **bahut zyada baar** aate hain. Model seekhta hai "popular item = aksar galat jawab", aur unhe zarurat se zyada neeche karta hai. **Correction (logQ):** training mein har item ke logit se uski sampling probability ka log ghatao:

```text
score(u, i)           = dot(userVec(u), itemVec(i))
corrected logit(u, i) = score(u, i) - log(p_i)          p_i = estimated share of batches containing item i
loss                  = softmax cross-entropy over the batch, using corrected logits
```

  `p_i` streaming data se estimate hota hai (item kitni baar aata hai). Serving pe correction nahi lagta: wahan raw dot product.
- **Random negatives** bhi milao (poore catalog se uniform): in-batch akele long-tail items ko kabhi negative nahi banata. **Hard negatives** (dikhe par click nahi hue) dhyan se: woh aksar relevant hi the, bas user ne us waqt nahi chuna.

**Refresh:** two-tower daily retrain (last ~30 din ka data), naye item vectors, ANN index blue-green rebuild (naya index bana ke switch), aur naye items ke vectors din bhar **incremental upsert** (item tower content features se chal jaata hai, id embedding ke bina). User tower aur item tower **ek pair** hain: naye item vectors ke saath purana user tower = galat space. Version pin `embed_model` se, aur index switch aur user tower deploy ek saath.

**Real-time user vector:** user tower request pe last ~50 events padhta hai, toh session ke andar intent badalte hi vector badalta hai (running shoes dekhe → agle refresh pe sporty items). Fallback ke liye nightly long-term user vector bhi rakho (~13 GB int8): user tower slow ho toh wahi.

Item tower ka ek bonus: wahi item vectors **"Similar items"** chalate hain. Har product ke liye ANN top-50 + co-view neighbours ka blend (saath **dekhe** gaye items aksar substitutes hote hain; saath **khareede** gaye complements, jo "frequently bought together" ka source hain), nightly precompute, cache mein; request pe sirf stock/deliverability filter.

::: note
**Current as of Dec 2026** (docs/ai-facts.md T26, T27, T31): YouTube ka DNN recommender (Covington et al., RecSys 2016) isi "classic two-stage information retrieval dichotomy" ka standard reference hai: candidate generation "millions" se "hundreds", ranking ke baad "dozens" dikhte hain; candidate model sampled softmax se train hua (kuch hazaar sampled negatives, full softmax se 100x se zyada tez) aur ANN se serve; ranking clicks ki jagah expected watch time pe train hui kyunki clicks "clickbait" ko reward karte hain. Sampling-bias correction: Yi et al., RecSys 2019 (Google): in-batch loss "is subject to sampling bias", khaas kar power-law data pe; unhone streaming data se item frequency estimate karke correction lagaya aur YouTube pe "tens of millions" videos ke upar deploy kiya. ANN library ka ek example: Google Research ka ScaNN (Maximum Inner Product Search ke liye pruning + anisotropic quantization; "released for research purposes").
:::

### 3. Feature store: same features in training and serving

Heavy ranker ~100–300 features pe chalta hai: item CTR (1 ghanta, 7 din), user ki category affinity, price vs user ka usual price band, "is user ne is brand se pehle kharida?". Do jagah chahiye: **training** (crore purane examples, har ek apne waqt ke features ke saath) aur **serving** (abhi ke features, milliseconds mein). Feature store yahi do-muha store hai:

| | Offline store | Online store |
|---|---|---|
| Kya | Har feature ki **history** (value + timestamp) | Har entity ki **latest** value |
| Kahan | Lake / warehouse | KV (Redis-type), memory |
| Kaun padhta | Training jobs (point-in-time joins) | Ranker, har request pe batch multi-get |
| Kaise bharta | Batch + stream jobs, same definitions | Same jobs, same definitions |

Teen bugs jo interview mein poochhe jaate hain:

1. **Point-in-time correctness (leakage).** 1 Dec ka training example (user ne item dekha, phir khareeda) agar aaj ka `item_ctr_7d` use kare, toh usme wahi purchase aur uske baad ki saari activity shaamil hai: model "future" se seekhta hai. Offline AUC shaandaar, online flop. Rule: example ke timestamp tak ki hi feature values (as-of join).
2. **Training/serving skew.** Training mein CTR Spark job ne ek formula se nikala, serving mein Java service ne thoda alag (smoothing, time zone, missing value = 0 vs null). Model jo dekhta tha woh serving pe nahi milta. Ilaaj: **ek feature definition, ek transform code**, dono jagah; aur sabse pakka: **serve time pe features log karo** (`served_features`) aur unhi se train karo ("log and wait").
3. **Stale ya missing features.** Stream job ruk gaya, `item_ctr_1h` 3 ghante purana. Har feature pe TTL aur default value; serving pe "missing rate" aur distribution drift (training vs serving histogram) monitor.

Freshness tiers: stream features (user ke last 30 minute ke views, item ka last-hour CTR) Kafka → stream job → online store seconds mein; batch features (30-day affinity, seller quality) daily.

### 4. Cold start: naye items aur naye users

**Naya item** (roz ~10 lakh nayi/badli listings): co-visitation zero, CTR zero, item-id embedding trained nahi. Teen cheezein bachati hain:

- **Content-based item vector:** item tower ko sirf id pe mat chalao; title, category, attributes, price band, image bhi input hon. Naye item ka vector content se turant banta hai, aur ANN use pehle din se candidate bana deta hai (demo mein `i13` Smart Watch). Attributes saaf hon iske liye wahi **LLM enrichment** jo [gsd-d06](#/topic/gsd-d06) mein bani: colour, fabric, use-case, compatible models. Ek hi pipeline, do consumers.
- **Explore slots:** 20 mein se 1–2 slots naye items ke liye (sirf quality bar paar karne wale: image, seller rating, enrichment confidence), bandit-style: jo items engagement dikhayein unhe zyada impressions. `shown_prob` log karo.
- **Promotion:** ~kuch hazaar impressions ke baad item ke apne CTR aur co-visits ban jaate hain, aur normal sources mein aa jaata hai.

**Naya user:** history nahi. Context se shuru: city, device, app install ka source (campaign), time; onboarding mein 3–4 categories chunwao (optional, skip allowed). Phir **session hi history hai**: user tower recent events padhta hai, toh 2–3 product views ke baad recs personal ho jaate hain. Tab tak city/category trending + bestsellers. Logged-out user pe device-level session, aur personalisation sirf consent ke saath.

::: note
**Current as of Dec 2026** (docs/ai-facts.md E2, E5, E6, T28): content vectors ke liye ready-made multimodal embedding models bhi hain: Google ka `gemini-embedding-2` text, image, video, audio aur docs embed karta hai (Matryoshka-trained, 768/1536/3072 dims), aur open-weight Qwen3-Embedding (Apache-2.0, MRL 32 dims tak) jaise models self-host ho sakte hain. Matryoshka ki wajah se vector ka prefix kaat ke chhota (sasta) vector use ho sakta hai. Graph-based item embeddings ka bada production example Pinterest ka PinSage (KDD 2018) hai: random walks se neighbourhood chun ke graph convolution, "3 billion nodes" aur "18 billion edges" wale graph pe train. Pehle apne data pe recall@k se compare karo, phir chuno.
:::

### 5. Re-ranking: diversity, freshness aur rules

Ranker har item ko **akele** score karta hai: "is user ke liye ye item kitna achha". Par user list dekhta hai. Agar top 6 mein 5 lagbhag same running shoes hain, toh 6 slots ka kaam 2 slots kar rahe hain. **MMR (Maximal Marginal Relevance)** greedy chunta hai: har step pe woh item jiska `λ × relevance − (1 − λ) × (pehle chune items se max similarity)` sabse zyada. λ = 1 matlab sirf relevance (ranker ka order), λ kam karo toh diversity zyada.

```java run
import java.util.*;

record Rec(String id, String name, String category, double score, double[] vec) {}

public class Main {
    static double cosine(double[] a, double[] b) {
        double dot = 0, na = 0, nb = 0;
        for (int i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
        return dot / Math.sqrt(na * nb);
    }

    // Maximal Marginal Relevance: repeatedly pick the item with the best
    // lambda * relevance - (1 - lambda) * (max similarity to anything already picked).
    static List<Rec> mmr(List<Rec> pool, int k, double lambda) {
        List<Rec> picked = new ArrayList<>(), left = new ArrayList<>(pool);
        while (picked.size() < k && !left.isEmpty()) {
            Rec best = null;
            double bestValue = Double.NEGATIVE_INFINITY;
            for (Rec r : left) {
                double maxSim = 0;
                for (Rec p : picked) maxSim = Math.max(maxSim, cosine(r.vec(), p.vec()));
                double value = lambda * r.score() - (1 - lambda) * maxSim;
                if (value > bestValue) { best = r; bestValue = value; }   // ties keep the higher-ranked item
            }
            picked.add(best);
            left.remove(best);
        }
        return picked;
    }

    static void report(String label, List<Rec> list) {
        Map<String, Integer> mix = new TreeMap<>();
        double relevance = 0, sim = 0;
        int pairs = 0;
        for (Rec r : list) { mix.merge(r.category(), 1, Integer::sum); relevance += r.score(); }
        for (int i = 0; i < list.size(); i++)
            for (int j = i + 1; j < list.size(); j++) { sim += cosine(list.get(i).vec(), list.get(j).vec()); pairs++; }
        StringBuilder ids = new StringBuilder();
        for (Rec r : list) ids.append(r.id()).append(' ');
        System.out.printf(Locale.ROOT, "%-14s %s%n", label, ids.toString().trim());
        System.out.printf(Locale.ROOT, "%-14s relevance sum %.2f, avg pair similarity %.2f, %d categories %s%n",
                "", relevance, sim / pairs, mix.size(), mix);
    }

    public static void main(String[] args) {
        // Ranker output for one user, best first. Toy vectors: [shoe, sock, apparel, electronics, home, gear]
        List<Rec> ranked = List.of(
                new Rec("s01", "Running Shoes, mesh", "shoes", 0.95, new double[]{1, 0.1, 0, 0, 0, 0.1}),
                new Rec("s02", "Running Shoes, knit", "shoes", 0.93, new double[]{1, 0.1, 0, 0, 0, 0.15}),
                new Rec("s03", "Running Shoes, wide fit", "shoes", 0.91, new double[]{0.95, 0.1, 0, 0, 0, 0.1}),
                new Rec("s04", "Trail Shoes", "shoes", 0.90, new double[]{0.95, 0.05, 0, 0, 0, 0.25}),
                new Rec("s05", "Walking Shoes", "shoes", 0.86, new double[]{0.9, 0.1, 0.05, 0, 0, 0.05}),
                new Rec("s06", "Sports Socks", "socks", 0.84, new double[]{0.4, 0.9, 0.1, 0, 0, 0.1}),
                new Rec("s07", "Dry-fit T-shirt", "apparel", 0.80, new double[]{0.05, 0.05, 1, 0, 0, 0.2}),
                new Rec("s08", "Steel Water Bottle", "home", 0.72, new double[]{0, 0, 0, 0, 0.9, 0.4}),
                new Rec("s09", "Fitness Band", "electronics", 0.70, new double[]{0, 0, 0, 0.95, 0, 0.3}),
                new Rec("s10", "Yoga Mat", "gear", 0.66, new double[]{0, 0, 0, 0, 0.2, 1}));

        report("top-6 by score", ranked.subList(0, 6));
        for (double lambda : new double[]{0.7, 0.5}) report("MMR lambda=" + lambda, mmr(ranked, 6, lambda));
    }
}
```

```output
top-6 by score s01 s02 s03 s04 s05 s06
               relevance sum 5.39, avg pair similarity 0.83, 2 categories {shoes=5, socks=1}
MMR lambda=0.7 s01 s07 s08 s09 s06 s02
               relevance sum 4.94, avg pair similarity 0.19, 5 categories {apparel=1, electronics=1, home=1, shoes=2, socks=1}
MMR lambda=0.5 s01 s07 s09 s08 s06 s10
               relevance sum 4.67, avg pair similarity 0.16, 6 categories {apparel=1, electronics=1, gear=1, home=1, shoes=1, socks=1}
```

- **Score order:** 5 running/walking shoes + socks. Relevance sum sabse zyada (5.39), par avg pair similarity 0.83: list ek hi cheez 5 baar keh rahi hai.
- **λ = 0.7:** pehle s01 (best shoe), phir T-shirt (similarity ~0.07, relevance 0.80), bottle, fitness band, socks, aur tab doosra shoe s02. Relevance sum 4.94 (~8% kam), similarity 0.19, categories 2 → 5.
- **λ = 0.5:** sirf ek shoe, yoga mat bhi aa gaya; relevance 4.67 (~13% kam), 6 categories. 
- Kaunsa λ sahi? Offline relevance sum hamesha diversity ke khilaaf bolega, kyunki woh har item ko alag judge karta hai. Faisla **A/B test** karega (purchases per session, scroll depth); aksar thoda diversity jeetta hai, kyunki ek user ke paas 5 running shoes ki zaroorat nahi, aur pehla shoe pasand na aaya toh baaki 4 bhi nahi aayenge.

MMR ke alawa re-rank stage pe: **freshness** (naye items ko halka boost), **seller diversity** (ek seller ke 4 items lagatar nahi), **fatigue** (jo item 10 baar dikha aur click nahi hua, use kuch din aaram), **near-duplicate dedupe** (same product, alag sellers: ek dikhao, best offer ke saath), aur **business rules** (sale ke din campaign items, prohibited/sensitive filters dobara, defense in depth).

### 6. Where LLMs fit, and where they don't

| Jagah | LLM? | Kyun |
|---|---|---|
| Per request ranking | ✗ | ~$49M/month (mid), 2+ s latency, aur purchase patterns behaviour data mein hain, LLM ke paas nahi |
| Item attributes for cold start | ✓ offline | gsd-d06 wali enrichment; content vectors ki quality yahi tay karti hai |
| Explanations | Template ✓, LLM text offline ✓ | Neeche |
| Quality audits | ✓ offline judge | "Kya ye list is history ke liye samajhdaar hai?", humans se calibrated ([aie-15](#/topic/aie-15)) |
| Conversational shopping ("gift for dad under 2k") | ✓ alag surface | Chat assistant jo search/recs ko tools ki tarah bulaata hai; home feed nahi |
| Generative recommenders | Frontier | Neeche |

**Explanations:** sabse safe "Because you viewed Running Shoes" **template** hai jo candidate ke **source** se banta hai: co-visitation ne `i10` ko `i01` ki wajah se diya, toh anchor `i01`. Ye sach hai by construction. LLM-written explanation ("Lightweight earbuds that stay put on a run") offline, **item pairs** ke liye (~1 crore top pairs, ~$300 per refresh), sirf catalog attributes se grounded: output check karo ki har claim (waterproof, cotton) attributes mein hai, warna consumer protection ka issue (product ke baare mein jhooth). Sensitive categories ke anchors kabhi explanation mein nahi ("Because you viewed pregnancy test" shared phone pe).

**Generative recommenders aur semantic IDs (frontier):** ek naya raasta recommendation ko "sequence prediction" banata hai: user ke actions ka sequence (dekha, cart, khareeda) ek transformer jaisa model padhta hai aur agla action predict karta hai. Items ko **semantic IDs** diye ja sakte hain: content embedding ko quantise karke chhote token sequences, taaki model naye item ka bhi "id" generate kar sake. Ye models chat LLM nahi hain: inka training data user actions hai, text nahi, aur inki training compute bahut badi hai. SDE-2 interview mein: "classic two-stage design karta hoon; frontier pe generative recommenders hain jo retrieval aur ranking dono ko user actions ke sequence pe sequence modelling ki tarah formulate karte hain, bade scale pe A/B gains report hue hain" kaafi hai. Inke around design mat banao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md T29, T30, D1, D2): DLRM (Naumov et al., Facebook, 2019): recommendation networks ki khaas baat categorical features ke liye embedding tables hain; DLRM embedding tables pe model parallelism aur fully-connected layers pe data parallelism use karta hai. HSTU (Zhai et al., Meta, ICML 2024): recommendation ko "sequential transduction" ki tarah; 8,192-length sequences pe FlashAttention2-based Transformers se "5.3x to 15.2x faster", aur "1.5 trillion parameters" wale HSTU-based models ne online A/B tests mein metrics "12.4%" improve kiye. Asli prices pe per-request LLM ranking (8,000 in + 200 out): `claude-haiku-5-5` ($0.10 / $0.50) ≈ $0.0009 per request ≈ $54k/day ≈ $1.6M/month; `claude-sonnet-5-5` ($2 / $10) ≈ $0.018 per request ≈ $1.08M/day ≈ $32M/month. Sabse sasta model bhi ek CPU ranker ke saamne bahut mehenga hai, aur latency phir bhi seconds mein.
:::

### 7. Evaluation, feedback loops aur explore/exploit

**Offline** ([aie-15](#/topic/aie-15) metrics, platform [gsd-d08](#/topic/gsd-d08) mein):

- **Time-based split**, random nahi: din 1–28 pe train, din 29–30 pe evaluate. Random split mein model ek user ka "kal" dekh ke "aaj" predict karta hai: leakage, metrics jhoothe.
- **Candidate generation:** recall@k (held-out next purchase ~1,000 candidates mein aaya?), **source-wise bhi** (demo jaisa): ek source ka recall gira aur merged same raha, toh woh source bekaar ho raha hai.
- **Ranker:** nDCG@20 / AUC on logged impressions. Dhyan: logged data mein sirf woh items hain jo **purane model ne dikhaye**; naye model ke "achhe" items jo kabhi dikhe hi nahi, unka label hi nahi (selection bias). Isliye offline sirf gate hai, faisla online.
- **Beyond accuracy:** catalog coverage (kitne % items kabhi recommend hue), diversity (avg pair similarity, demo jaisa), novelty, chhote sellers ka share.

**Online:** user-level A/B. Primary: purchases ya GMV per home session. Guardrails: p95 latency, return rate, "not interested" rate, coverage, seller share. Novelty effect ke liye 2+ hafte. LLM wali koi cheez (explanation text) bhi A/B mein hi ship hoti hai.

**Feedback loop:** model woh dikhata hai jo use pasand hai → users wahi click karte hain (aur kya karein?) → model ko wahi data milta hai → popular aur popular. Naye items, long tail aur chhote sellers kabhi data hi nahi kamaate. Ilaaj: training mein sampling-bias correction (deep dive 2), diversity re-rank, aur **exploration**: traffic ke chhote hisse (~1–5%) pe ya kuch slots pe randomised/bandit choices (epsilon-greedy ya Thompson sampling), `shown_prob` ke saath log. Ye logged probabilities baad mein naye policies ka **off-policy evaluation** (inverse propensity weighting) karne dete hain bina A/B ke, aur exploration data training ko popularity ke chakkar se nikalta hai.

::: interview
"Recommendation model offline bahut achha tha, online flop. Kya hua hoga?" Strong answer: "Chaar suspects. Ek, leakage: random split ya point-in-time galat feature join, jisme future data training mein aa gaya. Do, training/serving skew: offline features ek code se bane, serving pe doosre se; isliye main serve-time features log karke unhi se train karta hoon. Teen, selection bias: offline eval sirf purane model ke dikhaye items pe hua, naye model ke picks ka label hi nahi tha. Chaar, objective mismatch: offline metric clicks pe, online primary purchases. Fix: time split, as-of joins, feature logging, exploration traffic with propensities, aur primary metric pehle se tay."
:::

### 8. Safety and privacy

Recommendations user ke baare mein **inferences** hain, aur inferences sensitive ho sakte hain:

- **Sensitive categories:** health (diabetes strips), pregnancy, intimate products, religious items. Policy list in categories ko home recs ke cross-category inference aur explanations se bahar rakhti hai: inka product page pe "similar items" theek hai (user khud wahan hai), home page pe "kyunki tumne X dekha" nahi. Shared family phones India mein common hain: ek galat chip = ghar mein embarrassment.
- **DPDP Act:** personalisation consent ke saath, purpose limitation (recs ke liye collect kiya data ad targeting ke liye chupke se nahi), erasure: user delete kare toh events, online features, user vector, aur training windows ke saath model se bhi dheere dheere bahar (retrain windows age out). Children ke account pe age-restricted items nahi.
- **Fake engagement:** seller click farms se views/carts banata hai taaki co-visitation mein uska item "frequently bought together" ban jaaye. Training aur co-visitation jobs se pehle fraud filtering (bot patterns, ek device se hazaaron views), co-visit counts **distinct users** pe (ek user 1,000 baar = 1), per-item anomaly alerts.
- **Prohibited aur counterfeit** items: wahi `prohibited` flag jo search mein ([gsd-d06](#/topic/gsd-d06)), har candidate source ke baad filter, re-rank pe dobara.
- **LLM explanation text:** seller ke description se generate hua toh injection ya hallucination ka raasta: attributes se grounded, enum/claim check, sensitive anchors banned, aur pehle template.
- **Fairness aur filter bubble:** exploration, diversity, aur seller-share guardrail. Moderation ke tools [gsd-d09](#/topic/gsd-d09) mein, guardrails ka bada picture [aie-18](#/topic/aie-18) mein.

### 9. Latency budget aur caching

Budget table estimates mein hai (~130 ms). Use pakad ke rakhne ke tareeke:

- **Similar items** poora precomputed (nightly ANN + co-view blend per item), cache mein; request pe sirf stock/deliverability filter. ~6,000/s peak bas cache reads.
- **Home candidates per session cache:** pehli request pe poora funnel, candidate set ~10 minute cache; scroll (page 2) usi set se; naya strong event (cart) aaye toh sirf **re-rank** dobara, sources nahi.
- **Har source ka timeout** (ANN 30 ms, co-visitation 15 ms): slow source chhod do, baaki se list bana lo. Ek source ke liye poora page mat roko.
- **Pre-warm** sale se pehle: active users ke candidates aur bestsellers.
- **Fallback chain**, hamesha kuch dikhe: neeche ladder.

::: interview
"Sale ke din traffic 10x, aur ranker service latency badh gayi. Kya karoge?" Strong answer: "Pehle se plan: heavy ranker ka candidate count 200 se 100, light ranker ka order use karo agar heavy timeout ho, session-level candidate cache ka TTL badhao, similar items toh cache se hi hain. Agar phir bhi dikkat, degradation ladder: personalised → session-based (sirf recent events ke co-visits) → city/category trending → global bestsellers jo hamesha precomputed hain. Response mein fallbackLevel log hota hai, toh dashboard pe dikhta hai kitna traffic kis level pe hai. Home page kabhi khaali nahi."
:::

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Ranking engine | LLM per request | Two-stage: embeddings + trained rankers | **Two-stage**: ~$49M/month aur 2+ s vs CPU milliseconds; behaviour patterns rankers seekhte hain |
| Candidate sources | Sirf two-tower ANN | ANN + co-visitation + trending + recent + explore | **Multiple**: demo mein merged recall 3/3 vs 2/3; complements aur cold start alag sources se |
| Negatives | In-batch only | In-batch + logQ correction + random | **Corrected + mixed**: popular items ka over-penalty hatao, long tail bhi seekho |
| User vector | Nightly batch | Request-time user tower on recent events | **Request-time** (nightly fallback): session intent seconds mein |
| Features | Har team apna code | Feature store, one definition, serve-time logging | **Feature store**: leakage aur skew band |
| Item vectors | ID-only embeddings | ID + content (text, image, LLM attributes) | **ID + content**: naye items pehle din se recommendable |
| Re-rank | Ranker order as is | MMR + rules + fatigue | **MMR**: thodi relevance ke badle bahut diversity; λ A/B se |
| Explanations | LLM per request | Source template + offline LLM text for pairs | **Template first**: sach by construction, sasta; LLM text sirf grounded aur offline |
| Similar items | Online ANN per view | Nightly precompute + live filter | **Precompute**: 6,000/s cache reads |
| Generative recommender | Abhi adopt | Classic now, frontier ko track karo | **Classic**: proven, debuggable; generative ko A/B se evaluate karo jab scale aur team ho |
| Build vs buy | Managed recs service | In-house funnel | **In-house** jab recs core revenue hai; chhote marketplace ke liye managed service + apne rules theek |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Events pipeline** (4 lakh+ events/s): Kafka partitions, stream jobs ka backpressure, aur feature freshness. Sampling impressions (sab clicks/purchases, impressions ka hissa) ek option.
- **Heavy ranker compute**: candidates kam, model distillation (chhota student model), GPU batching.
- **Embedding tables aur ANN**: 50 crore items pe item vectors ~64 GB int8 + graph: sharded ANN, PQ ([aie-08](#/topic/aie-08)).
- **Training time**: daily full retrain se incremental (warm-start) retrain.

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| ANN index down / slow | ANN candidates nahi | Source timeout; co-visitation + trending se list; replicas |
| Naya item index, purana user tower (version mismatch) | Chupchaap ajeeb recs | `embed_model` pin, index switch aur tower deploy ek saath, shadow check before switch |
| Stream job ruka, features stale | Session-awareness gayab, CTRs purane | Feature TTLs + defaults, staleness alerts, nightly vectors fallback |
| Leakage ya skew in a new model | Offline great, online drop | Eval gate pe as-of joins, serve-time features se training, A/B guardrails, fast rollback |
| Fake engagement campaign | Spam items co-visitation mein | Distinct-user counts, fraud filters before jobs, anomaly alerts |
| Feedback loop / popularity collapse | Coverage girti hai, chhote sellers gayab | Exploration traffic, logQ, diversity, coverage guardrail |
| LLM explanation batch mein galat claims | Misleading product claims | Attribute grounding check, sample audit, batch rollback via prompt version; template fallback |
| LLM provider down (offline jobs) | Naye items ke attributes aur explanations late | Kuch online nahi tootta; content vector seller attributes se, template explanations |

**Degradation ladder** (`fallbackLevel`):

0. Full: all sources + light + heavy ranker + re-rank.
1. Heavy ranker timeout: light ranker order + re-rank.
2. User tower/ANN down: co-visitation of recent items + trending.
3. User state down: city/category trending.
4. Sab down: global bestsellers (precomputed, CDN/edge cache pe bhi). Home page kabhi khaali nahi.

**Monitoring:** p95/p99 per stage aur per source, `fallbackLevel` distribution, source-wise candidate share aur recall (weekly offline), feature staleness aur missing rates, serving vs training feature drift, purchases per session, coverage, diversity, not-interested rate, new-item impressions share.

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: surfaces (home, similar), goal metric (purchases, not clicks), freshness, cold start, constraints, latency. "LLM per request?" ek line + number |
| 5–10 | Estimates: QPS, events/s, item/user vector memory, feature store size, **per-request LLM cost vs two-stage**, latency budget |
| 10–13 | API: home recs with `recId`, structured `reason`, `fallbackLevel`; similar items; events |
| 13–17 | Data model: events, online/offline feature store, ANN with `embed_model`, co-visitation, served-features log |
| 17–23 | HLD: online funnel (sources → filters → light → heavy → re-rank → hydrate) + offline (stream features, training, index build) |
| 23–35 | Deep dives: two-tower training (in-batch + logQ), feature store (point-in-time, skew), cold start, MMR |
| 35–41 | **Quality** (time split, recall@k per source, selection bias, A/B, feedback loops, exploration) aur **Safety** (sensitive inferences, DPDP, fake engagement); LLMs kahan fit |
| 41–45 | Failures + degradation ladder, recap |

**L4 (SDE-2) answer mein zaroor ho:** two-stage funnel with numbers, two-tower + ANN, co-visitation ya item-to-item source, ranking features, filters (stock, bought), caching of similar items, A/B test, fallback to popular items.

**L5 signal:** multiple sources justified by recall per source; heavy ranker with defined label windows, position-bias handling aur calibrated multi-task heads, light ranker distilled from it; in-batch negatives with sampling-bias (logQ) correction; real-time user tower; feature store with point-in-time joins aur serve-time logging; content-based item tower for cold start aur explore slots with propensities; MMR with λ decided by A/B; feedback loops aur off-policy evaluation; LLMs offline (enrichment, grounded explanations, audits) with numbers for why not per request; generative recommenders as the frontier, not the baseline; sensitive-inference policy aur DPDP erasure.

**Common follow-ups:**

- *"Similar items vs frequently bought together mein farak?"* Similar = substitutes (item tower vectors ke paas: doosre running shoes). FBT = complements (co-purchase counts: shoes ke saath socks). Alag sources, alag surfaces.
- *"User ne 'not interested' dabaya toh?"* Turant hard filter (30–90 din), strong negative label training mein, aur us category ka weight session mein kam.
- *"Naye user ko pehli screen pe kya dikhaoge?"* City/category trending + bestsellers, onboarding picks agar diye; 2–3 views ke baad user tower session se personalise karta hai.
- *"Embeddings har din retrain, beech mein naye items?"* Item tower content features pe chalta hai, toh naye items ke vectors din bhar incremental upsert; full rebuild nightly blue-green.
- *"LLM se recommendation ke saath 'why' likhwa dein?"* Template pehle (source se, sach), LLM text sirf offline item pairs ke liye, attributes se grounded aur claim-checked, sensitive anchors banned.

## Quick recap

- **Two-stage funnel:** 5 crore → ~1,000 candidates (ANN, co-visitation, trending, recent, explore) → light ranker ~200 (heavy se distilled) → heavy multi-task ranker (labels with attribution windows, position-bias handling, calibrated heads) → MMR + rules → 20. ~130 ms p95.
- **Multiple sources** kyunki har ek alag "kyun" pakadta hai: demo mein ANN aur co-visitation dono 2/3, merged 3/3 (complements co-visitation se, naye items ANN se).
- **Two-tower:** user tower request pe recent events se, item tower content + id se; in-batch negatives + **logQ sampling-bias correction** + random negatives; daily retrain, blue-green index, towers ek pair (`embed_model`).
- **Feature store:** offline history + online latest, ek definition; **point-in-time joins**, serve-time feature logging, TTLs aur defaults.
- **Cold start:** content-based item vectors (gsd-d06 ki LLM enrichment), explore slots with propensities; naye user ke liye context, trending, aur session.
- **Re-rank:** MMR (demo: relevance −8%, categories 2 → 5 at λ = 0.7), freshness, seller diversity, fatigue, rules; λ A/B se.
- **LLMs:** per request nahi (~$49M/month mid, 2+ s); offline enrichment, grounded explanations (template first), judge audits; generative recommenders frontier hain.
- **Quality:** time split, recall@k per source, nDCG with selection-bias caveat, coverage/diversity, A/B with guardrails, exploration against feedback loops. **Safety:** sensitive inferences, DPDP consent/erasure, fake engagement, prohibited items. Ladder ends at precomputed bestsellers.

::: card
@q Recommendations ka two-stage funnel kya hai, aur kyun?
@a Crore items pe heavy model har request pe nahi chal sakta. Isliye pehle sasta candidate generation (ANN, co-visitation, trending, recent) se ~1,000, phir light ranker ~200, heavy multi-task ranker (click, cart, purchase) order deta hai, phir MMR aur business rules se 20. Har stage pe items kam, model mehenga. Candidates recall se naape jaate hain, ranker nDCG aur online purchases se.
:::

::: card
@q Candidate generation mein ek se zyada sources kyun?
@a Har source alag "kyun" pakadta hai. Two-tower ANN: jo pasand hai uske jaisa. Co-visitation: complements (runners earbuds bhi lete hain) jo vector space mein door hain. Trending/geo: abhi shehar mein kya chal raha. Recent: adhoora chhoda. Explore: naye items. Demo mein ANN aur co-visitation dono akele 2/3, merged 3/3. Har source ka timeout, aur source-wise recall track karo.
:::

::: card
@q Heavy ranker ke multi-task heads (pClick, pCart, pBuy) ko weighted sum se pehle calibrate kyun karte ho?
@a Weighted sum tabhi sahi hai jab har head asli probability de. Training mein negatives downsample hote hain aur label rates alag hain, toh raw outputs ka scale galat hota hai (keep rate 0.1 pe raw 0.50 asal mein ~0.09). Uncalibrated head sum pe haavi ho jaata hai aur har retrain pe weights dobara tune karne padte hain. Downsampling correction, phir per-head Platt ya isotonic calibration on fresh held-out data, aur reliability monitoring.
:::

::: card
@q Two-tower model kaise train hota hai, aur logQ correction kya hai?
@a User tower aur item tower, score = dot product. Positives: user state at t + item jo baad mein click/cart/purchase hua. In-batch negatives: batch ke baaki positives, sasta aur zyada. Par popular items negatives mein zyada aate hain, model unhe zarurat se zyada neeche karta hai. logQ: training logit se log(item ki sampling probability) ghatao. Random negatives bhi milao; serving pe raw dot product.
:::

::: card
@q User embedding real-time kaise rakhoge?
@a User tower request pe chalta hai: last ~50 events (stream job seconds mein KV mein daalta hai) + profile → 128-dim vector, CPU pe ~5 ms. Session mein intent badla toh agle request pe vector badal gaya. Nightly long-term vector fallback ke liye. Item vectors offline, ANN mein; dono towers ek version pair, embed_model se pinned.
:::

::: card
@q Feature store kya hai, aur point-in-time correctness aur training/serving skew kya hain?
@a Offline store har feature ki history rakhta hai (training ke as-of joins ke liye), online store latest value (serving ke liye), dono same definitions se bharte hain. Point-in-time: 1 Dec ke example ko 1 Dec tak ki hi values, warna future leak hota hai aur offline metrics jhoothe. Skew: training aur serving pe feature alag code se bana. Ilaaj: ek transform code aur serve-time features log karke unhi se train.
:::

::: card
@q Naye item aur naye user ka cold start kaise solve karoge?
@a Naya item: item tower content features (title, category, attributes, image) pe bhi chalta hai, toh vector pehle din se aur ANN use candidate banata hai; attributes gsd-d06 ki LLM enrichment se saaf. Plus 1–2 explore slots with propensities. Naya user: context (city, device, campaign), onboarding picks, trending/bestsellers, aur 2–3 views ke baad session hi history: user tower personalise kar deta hai.
:::

::: card
@q MMR re-ranking kya karta hai aur λ kaise chunoge?
@a Ranker har item ko akele score karta hai, toh top list mein near-duplicates aa jaate hain. MMR greedy chunta hai: λ × relevance − (1 − λ) × pehle chune items se max similarity. Demo mein λ = 0.7 pe relevance sum ~8% gira par categories 2 se 5. Offline relevance hamesha diversity ke khilaaf bolega, isliye λ A/B test se tay hota hai (purchases per session).
:::

::: card
@q Recommendations mein LLM kahan lagaoge aur per request kyun nahi?
@a Per request: ~8,000 input tokens (history + 200 candidates), mid model pe ~$0.027 per request, 6 crore/day pe ~$49M/month, aur 2+ s latency vs 150 ms budget; aur purchase patterns behaviour data mein hain. LLM offline: cold-start attributes (enrichment), grounded explanation text for item pairs, aur judge audits calibrated with humans. Explanations pehle template se jo candidate source se bane, sach by construction.
:::

::: card
@q Recommender ko offline kaise evaluate karoge, aur kya galat ho sakta hai?
@a Time-based split (random split future leak karta hai). Candidate generation: recall@k of held-out next purchase, source-wise bhi. Ranker: nDCG/AUC on logged impressions, par selection bias: sirf purane model ke dikhaye items ke labels hain. Saath mein coverage, diversity, novelty, seller share. Offline sirf gate; faisla user-level A/B (purchases per session + guardrails).
:::

::: card
@q Feedback loop aur popularity bias kya hai, aur explore/exploit kaise madad karta hai?
@a Model jo dikhata hai wahi clicks paata hai aur wahi training data banta hai: popular aur popular, naye items aur chhote sellers data hi nahi kamaate. Ilaaj: logQ correction, diversity, aur exploration: chhota traffic ya kuch slots bandit/random choices pe, shown probability ke saath log. Woh propensities off-policy evaluation (inverse propensity weighting) bhi enable karti hain.
:::

::: card
@q Recommendations ke safety aur privacy risks kya hain?
@a Sensitive inferences (health, pregnancy, intimate items) ko home recs aur explanations se bahar rakhna, khaas kar shared phones. DPDP: consent ke saath personalisation, purpose limitation, erasure pe events, features, user vectors hatana. Fake engagement se co-visitation gaming: fraud filters aur distinct-user counts. Prohibited items har stage pe filter. LLM explanation text attributes se grounded aur claim-checked.
:::

::: card
@q Recs ka degradation ladder kya hai?
@a Full funnel → heavy ranker timeout pe light ranker order → user tower/ANN down pe recent items ke co-visits + trending → user state down pe city/category trending → sab down pe global bestsellers jo hamesha precomputed (edge cache pe bhi). Har source ka timeout, response mein fallbackLevel. Home page kabhi khaali nahi.
:::

::: quiz
@q Home recs: 6 crore requests/day, har request pe mid model ko ~8,000 input aur ~200 output tokens ($3 / $15 per million). Monthly cost lagbhag?
@options
- ~$4.9 million
- ~$49 million
- ~$490,000
- ~$490 million
@answer 2
@explain Per request: 8,000 × $3 + 200 × $15 = $27,000 per million = $0.027. × 6 crore = ~$1.6M/day, × 30 = ~$49M/month. Small model pe bhi ~$3.2M/month, aur latency 2+ s. $4.9M ek zero kam hai; isliye per-request LLM ranking ki jagah two-stage embeddings + rankers.
:::

::: quiz
@q Demo mein co-visitation ne user A ke earbuds pakde aur ANN ne user C ki nayi smart watch. Isse candidate generation ke baare mein kya seekh milti hai?
@options
- ANN hamesha co-visitation se better hai
- Co-visitation akela kaafi hai kyunki complements wahi deta hai
- Sources ko precision se naapna chahiye
- Har source alag tarah ke items pakadta hai (complements vs naye items), isliye merge karne pe recall badhta hai: 2/3 se 3/3
@answer 4
@explain Earbuds vector space mein door the (cosine 0.31) par runners unhe khareedte hain: co-visitation ka kaam. Smart watch kal list hui, co-visits zero, par content vector se ANN ne pakda. Candidate stage ka metric recall hai, precision nahi: order ranker deta hai.
:::

::: quiz
@q Two-tower training mein sirf in-batch negatives use kiye. Popular items ka kya hota hai, aur ilaaj?
@options
- Popular items negatives mein zyada baar aate hain, model unhe zarurat se zyada neeche karta hai; training logit se log(sampling probability) ghatao
- Popular items ko model zyada upar rakhta hai; unhe training se hata do
- Kuch nahi hota, in-batch negatives unbiased hain
- Popular items ke vectors zero ho jaate hain; learning rate badhao
@answer 1
@explain In-batch negatives engagement ke hisaab se sample hote hain, toh popular items ko "galat jawab" ke roop mein bahut dekha jaata hai. logQ correction har item ke logit se uski sampling probability ka log ghata ke ye over-penalty hatata hai. Popular items ko hatana long tail ke saath ulta nuksaan karega.
:::

::: quiz
@q 1 Dec ke ek training example mein item ka `ctr_7d` 15 Dec ko compute hua value use kiya gaya. Iska asar?
@options
- Koi asar nahi, CTR slowly badalta hai
- Training slow ho jaayegi
- Future ka data (us purchase samet) feature mein leak hua; offline metrics achhe dikhenge aur online model kamzor niklega
- Sirf serving latency badhegi
@answer 3
@explain Point-in-time correctness: example ko sirf uske timestamp tak ki feature values milni chahiye. 15 Dec ka CTR usi purchase aur baad ki activity ko include karta hai, toh model ek aisa signal seekhta hai jo serving pe kabhi milega hi nahi. As-of joins aur serve-time feature logging iska ilaaj hai.
:::

::: quiz
@q Kal list hua item jise abhi tak kisi ne dekha ya click nahi kiya (koi co-visits bhi nahi). Kaunsa source use recommend kar sakta hai?
@options
- Co-visitation lists
- Two-tower ANN, agar item tower content features (title, category, attributes, image) pe bhi chalta hai
- Heavy ranker ka CTR feature
- Recently viewed source
@answer 2
@explain Co-visitation aur CTR dono behaviour pe tike hain, jo naye item ke paas hai hi nahi; recently viewed sirf user ke dekhe items deta hai. Content-based item tower naye item ka vector turant bana deta hai, toh ANN use candidate bana sakta hai; explore slots use impressions dilate hain.
:::

::: quiz
@q MMR demo mein λ ko 0.7 se 0.5 kiya. Kya hua aur iska matlab?
@options
- Relevance sum badha aur categories ghati
- Kuch nahi badla, λ sirf tie-break hai
- List mein sirf shoes reh gaye
- Relevance sum 4.94 se 4.67 gira aur categories 5 se 6 hui: λ kam = diversity zyada; sahi λ A/B se tay hoga
@answer 4
@explain λ relevance ka weight hai; (1 − λ) similarity penalty ka. λ ghatane se penalty bhaari hoti hai, toh near-duplicate shoes ki jagah alag categories aati hain. Offline relevance sum hamesha diversity ko "nuksaan" dikhayega kyunki woh har item ko alag judge karta hai; user ke liye kya behtar hai woh online purchases batayenge.
:::

::: quiz
@q Recommender ke offline eval ke liye random train/test split kyun galat hai?
@options
- Random split mein model ek user ka future dekh ke past predict karta hai, toh leakage se metrics jhoothe achhe aate hain; time-based split chahiye
- Random split slow hai
- Random split mein test set chhota hota hai
- Random split sirf classification ke liye hai
@answer 1
@explain Production mein model hamesha past se future predict karta hai. Random split din 20 ki purchase training mein aur din 10 ki test mein daal deta hai, toh model ke paas aisi jaankari hoti hai jo asal mein kabhi nahi milegi. Din 1–28 pe train, 29–30 pe test.
:::

::: quiz
@q Home recs pe "Because you viewed X" explanation dikhana hai. Sabse safe approach kaunsa hai?
@options
- Har request pe LLM se user history padh ke reason likhwao
- Explanations mat dikhao, kabhi bhi
- Candidate ke source se template (co-visitation ka anchor item), aur sensitive categories ke anchors kabhi nahi
- Ranker ke top feature ka naam dikha do
@answer 3
@explain Source-based template sach hai by construction: isi anchor ki wajah se item aaya. Per-request LLM mehenga, slow, aur hallucinate kar sakta hai; feature names user ke liye bekaar aur kabhi sensitive. Sensitive anchors ("pregnancy test") shared phones pe nuksaan karte hain, isliye policy se banned.
:::
