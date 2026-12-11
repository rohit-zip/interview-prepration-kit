# Design: Proximity Service (Yelp)

"Mere aas paas 2 km mein achhe cafe dikhao." Ye ek line Yelp, Google Maps ka "nearby", Zomato/Swiggy ka restaurant list, aur har "store locator" ka core hai. Problem sunne mein simple hai, par normal database index yahan kaam nahi karta: `lat` pe index aur `lon` pe index alag alag ek **2D circle** wali query ko efficiently answer nahi kar sakte. Isliye is design ka dil **geo indexing** hai: duniya ko cells mein baanto, user ke cell aur uske padosiyon mein dhoondo, phir exact distance se filter aur rank karo.

Achhi khabar: ye system bahut **read-heavy** hai aur businesses ki location shayad hi badalti hai. Is wajah se design surprisingly simple ho sakta hai: poora geo index ek machine ki memory mein fit hota hai. Is chapter mein: geohash vs quadtree vs S2/H3 (concepts [hld-24](#/topic/hld-24) mein), neighbour cells aur radius expansion, business DB aur geo index ka separation, cell-based caching, updates ka propagation, aur distance + rating se ranking. Ek chhota runnable geohash demo bhi hai.

## Problem and scope

Hum Yelp jaisa "nearby search" service bana rahe hain: user apni location (lat, lon) aur radius deta hai, optional category (cafe, gym), aur humein us radius ke businesses dikhane hain, distance aur rating ke hisaab se ranked. Business page (details, reviews) dekhna, aur business owners ka apni listing add/update karna bhi.

Clarifying questions:

- **Radius kitna?** 0.5 km se 20 km tak, user choose karta hai. Default 2 km.
- **Kitne businesses?** ~20 crore (200M) duniya bhar mein.
- **Kitne users?** ~10 crore DAU (100M).
- **Updates kitni jaldi dikhne chahiye?** Naya business ya address change: minutes (ya next day bhi chalega). Real-time zaroori nahi. (Ye Uber se bada farak hai, jahan drivers har few seconds move karte hain.)
- **Ranking?** Distance + rating; personalization out of scope.
- **Filters?** Category, open now, price level.

## Requirements

### Functional

1. **Nearby search**: (lat, lon, radius, optional category/filters) → paginated list of businesses with distance.
2. **Business details**: name, address, hours, photos (links), rating, reviews.
3. **Business owner**: add, update, delete listing.
4. **Reviews**: users rating + review likhein; average rating update ho.

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Search latency | p99 < ~200 ms | Map pan karte hi results |
| Availability | 99.99% for search | Core product |
| Read:write | Bahut read-heavy (~1,000:1 ya zyada) | Businesses rarely move |
| Freshness | Business updates minutes mein (eventual) | Strong consistency nahi chahiye |
| Accuracy | Radius ke andar ke businesses miss na hon (cell boundaries pe bhi) | Neeche deep dive |
| Scale | ~30K searches/s peak | Estimates |

### Out of scope

- Turn-by-turn navigation, maps rendering.
- Moving entities (drivers, friends' live location): woh Uber/"nearby friends" ka alag problem hai.
- Review spam detection, photo storage ki details.
- Personalized ranking / ML models (ek line).

## Back-of-the-envelope estimates

Saare numbers **approximate**.

| Quantity | Math | Result |
|---|---|---|
| Search QPS avg | 100M DAU × 5 searches / 10^5 s | **~5,000/s** |
| Search QPS peak | ~5–6x (lunch/dinner, weekends) | **~30,000/s** |
| Business records | 200M × ~1–2 KB (details, hours, address) | **~200–400 GB** |
| Geo index entry | business_id (8 B) + lat/lon (16 B) + geohash (8 B) + overhead | ~50–60 B |
| Geo index size | 200M × ~60 B | **~12 GB** (fits in RAM of one server) |
| Business writes | ~1 lakh new/updated businesses per day | ~1/s, negligible |
| Reviews | ~10 lakh/day | ~12/s avg |

Ye numbers poora design decide karte hain:

- Geo index **~12 GB** = ek beefy machine ki memory mein. Toh index ko **shard karne ki zaroorat nahi**; har search node pe **poori copy** rakh do aur nodes horizontally badhao (read replicas). Sharding se "hot region" ki problem aati (Mumbai/NYC ka shard jalega, Sahara ka khaali).
- 30K QPS / (say ~3–5K QPS per node) = ~10 search nodes + headroom.
- Writes itne kam hain ki ek primary DB kaafi hai; read replicas + cache details ke liye.

## API design

```http
GET /api/v1/search/nearby?lat=12.9300&lon=77.6300&radius=2000&category=cafe&openNow=true&limit=20&pageToken=...
```

```json
{
  "results": [
    { "businessId": "b_8812", "name": "Cafe Koramangala", "distanceM": 830,
      "rating": 4.5, "reviewCount": 1204, "category": "cafe", "lat": 12.9352, "lon": 77.6245,
      "openNow": true }
  ],
  "nextPageToken": "eyJyIjoiZHIxdyIsIm8iOjIwfQ",
  "searchRadiusM": 2000
}
```

- `radius` meters mein, server pe max cap (e.g. 20 km), warna ek query poora shehar scan karegi.
- `pageToken` mein pichli page ka last (score, businessId) ya ek result snapshot id, taaki pagination stable rahe.
- Response mein `searchRadiusM`: agar humne results kam hone pe radius badhaya (neeche), client ko pata chale.

```http
GET    /api/v1/businesses/{id}
POST   /api/v1/businesses              (owner auth)  { "name": "...", "lat": ..., "lon": ..., "category": "cafe", "hours": {...} }
PUT    /api/v1/businesses/{id}         (owner auth)
DELETE /api/v1/businesses/{id}         (owner auth)
POST   /api/v1/businesses/{id}/reviews { "rating": 4, "text": "..." }   Idempotency-Key header
```

Search anonymous bhi ho sakta hai; owner aur review APIs pe auth. Search API pe per-IP/per-client rate limit ([hld-20](#/topic/hld-20)), kyunki scrapers poora database nikaalne ki koshish karte hain.

## Data model

**Business DB (relational, e.g. Postgres/MySQL; primary + read replicas):**

```sql
CREATE TABLE businesses (
  id            BIGINT PRIMARY KEY,
  owner_id      BIGINT NOT NULL,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,
  lat           DOUBLE PRECISION NOT NULL,
  lon           DOUBLE PRECISION NOT NULL,
  geohash       CHAR(12) NOT NULL,          -- full precision, prefixes used for cells
  address       TEXT,
  hours         JSONB,
  price_level   SMALLINT,
  rating_avg    NUMERIC(2,1),               -- denormalized, updated asynchronously
  review_count  INT NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_biz_geohash ON businesses (geohash);   -- prefix range scans if we query the DB directly
```

**Reviews** alag table/store mein, `business_id` pe shard ([hld-11](#/topic/hld-11)): `(business_id, review_id) → user_id, rating, text, created_at`. Rating average ek async job / stream se `businesses.rating_avg` mein.

**Geo index (in-memory, har search node pe):**

```text
cell (geohash prefix, e.g. 6 chars) -> sorted list of { businessId, lat, lon, category, rating, reviewCount }
```

Index mein sirf woh fields jo **filter aur rank** ke liye chahiye (category, rating), taaki search ke beech DB tak na jaana pade. Naam, address, hours details cache/DB se sirf final top-20 ke liye.

Kyun relational DB? Data structured hai, writes bahut kam, owner ke CRUD mein transactions, aur 400 GB ek primary + replicas pe aaram se. Geo query DB pe nahi chalate; DB source of truth hai, index derived.

## High-level design

```mermaid
flowchart LR
    C["Mobile and web clients"] --> LB["Load balancer"]
    LB --> LBS["Location search service (stateless)"]
    LBS --> GI[("In-memory geo index (full copy per node)")]
    LBS --> BC[("Business details cache (Redis)")]
    BC --> RR[("Business DB read replicas")]
    LB --> BS["Business service (owner CRUD, reviews)"]
    BS --> PDB[("Business DB primary")]
    PDB --> CDC["CDC stream (Kafka)"]
    CDC --> IU["Index updater"]
    IU --> GI
    CDC --> INV["Cache invalidator"]
    INV --> BC
```

**Read path (nearby search):**

1. Client `GET /search/nearby` bhejta hai; LB kisi bhi search node pe (stateless, har node pe poora index).
2. Radius se **precision** chuno (e.g. 2 km → geohash 5 ya 6), user ka cell + 8 neighbour cells nikalo.
3. In 9 cells ke businesses index se lo, category/open-now se filter, **exact distance** (haversine) nikal ke radius se bahar wale hatao.
4. Results kam hon (e.g. < 20)? Precision ek level kam karo (bade cells) aur dobara: **radius expansion**.
5. Distance + rating se rank, top-N lo, details cache se batch fetch (miss → read replica), response.

**Write path (owner update):**

1. Owner `PUT /businesses/{id}` → business service → primary DB update (geohash bhi recompute).
2. CDC (Debezium-style change stream, [hld-19](#/topic/hld-19)) change ko Kafka pe daalta hai.
3. Index updater har search node ke in-memory index mein entry update karta hai (purane cell se hatao, naye cell mein daalo agar location badli).
4. Cache invalidator details cache key aur affected cell cache keys delete karta hai.
5. Kuch seconds/minutes mein change search mein dikhta hai (eventual consistency, requirement ke hisaab se theek).

## Deep dives

### 1. Geo index: geohash vs quadtree vs S2/H3

Basic problem: 2D range query. `WHERE lat BETWEEN a AND b AND lon BETWEEN c AND d` pe B-tree index sirf ek dimension use karta hai (lat range ke saare businesses, poori duniya ki longitude pe), phir baaki filter. Bahut rows. Humein aisa structure chahiye jo **paas ke points ko paas rakhe**. Concepts [hld-24](#/topic/hld-24) mein detail se hain; yahan design choice:

| Option | Idea | Fayda | Nuksaan |
|---|---|---|---|
| **Geohash** | Lat/lon bits interleave karke base32 string; common prefix = paas paas | String prefix → kisi bhi DB/KV/Redis mein index; simple; cells fixed | Cell boundary pe paas ke points ke prefix alag; har precision level pe cell size ~4–8x jump; poles ke paas cells distorted |
| **Quadtree** | Region ko 4 mein baanto jab tak ek node mein ≤ K businesses na hon | Density ke hisaab se adapt (shehar mein chhote cells, jungle mein bade) | In-memory tree, startup pe build (minutes), updates aur concurrency tricky, DB mein store karna awkward |
| **S2 (Google)** | Sphere ko cube pe project, Hilbert curve se 64-bit cell ids, 30 levels | Region covering (circle → cells ka set), sphere pe accurate, 64-bit ints | Library zaroori, concepts zyada |
| **H3 (Uber)** | Hexagonal hierarchical grid | Har neighbour ka center distance lagbhag barabar; aggregation/analytics ke liye great | Hexagons perfectly nest nahi karte; library chahiye |
| DB built-in | PostGIS (GiST / R-tree), Elasticsearch `geo_distance` | Ready-made, correct | Ek aur system ka load; hamare 30K QPS pe ek extra hop |

Hum **geohash** chunenge (in-memory map: cell → businesses), reasons: interview mein samjhana aasaan, koi bhi KV store use kar sakta hai, aur hamare data (static businesses) ke liye fixed cells kaafi hain. Bolo zaroor: "S2/H3 production mein better coverings dete hain; quadtree density adapt karta hai. Agar ek chhote cell mein lakhs businesses hon (Manhattan), toh adaptive structure better."

Geohash precision ka rough size (equator pe, approx):

| Precision | Cell size | Kis radius ke liye |
|---|---|---|
| 4 | ~39 km × 19.5 km | 20 km |
| 5 | ~4.9 km × 4.9 km | 2–5 km |
| 6 | ~1.2 km × 0.6 km | 0.5–1 km |
| 7 | ~153 m × 153 m | ~100 m |

Rule: **cell ka chhota side ≥ radius** ho, tabhi user ke cell + 8 neighbours wala 3×3 block poore circle ko cover karega.

### 2. Neighbour cells aur radius expansion

**Boundary problem:** user cell ke bilkul kinare pe khada hai. Saamne wali dukaan 50 meter door hai par doosre cell mein, jiska geohash prefix bilkul alag ho sakta hai (khaaskar badi boundaries pe, jaise equator ya prime meridian ke paas). Sirf user ke cell mein dhoondha toh miss.

**Fix:** user ka cell + **8 neighbours** (3×3 block) scan karo, phir exact distance se filter. Neighbours nikalne ke do tarike: geohash ke neighbour lookup tables, ya simple trick: user ke point se ek cell width upar/neeche/left/right ke points ka geohash nikaal lo (demo yahi karta hai).

**Radius expansion:** sparse area (gaon) mein 2 km ke andar sirf 3 results? Do options:

1. Jo mila woh dikhao ("is area mein bas itne").
2. Precision ek kam karo (bade cells, 4–8x area), 3×3 dobara, jab tak `limit` results na mil jaayein ya max radius na aa jaaye. Response mein batao ki effective radius kya tha.

Product decision hai; Yelp jaisi apps aksar results dikhane ke liye expand karti hain.

Neeche demo: Bengaluru ke kuch businesses ko precision 5 (~4.9 km cells) pe index karta hai, user ka 3×3 block scan karta hai, exact distance (haversine) se 4 km ke bahar wale hatata hai, aur distance se rank karta hai (tie pe rating).

```java run
import java.util.*;

record Business(String name, double lat, double lon, double rating) {}

class Geohash {
    private static final String BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

    // Interleave longitude and latitude bits (longitude first), 5 bits per base32 char.
    static String encode(double lat, double lon, int precision) {
        double minLat = -90, maxLat = 90, minLon = -180, maxLon = 180;
        StringBuilder sb = new StringBuilder();
        boolean even = true;
        int bit = 0, ch = 0;
        while (sb.length() < precision) {
            if (even) {
                double mid = (minLon + maxLon) / 2;
                if (lon >= mid) { ch = (ch << 1) | 1; minLon = mid; } else { ch <<= 1; maxLon = mid; }
            } else {
                double mid = (minLat + maxLat) / 2;
                if (lat >= mid) { ch = (ch << 1) | 1; minLat = mid; } else { ch <<= 1; maxLat = mid; }
            }
            even = !even;
            if (++bit == 5) { sb.append(BASE32.charAt(ch)); bit = 0; ch = 0; }
        }
        return sb.toString();
    }

    // Cell size in degrees at a given precision: total bits split between lon (ceil) and lat (floor).
    static double[] cellSize(int precision) {
        int bits = precision * 5;
        int lonBits = (bits + 1) / 2, latBits = bits / 2;
        return new double[]{180.0 / (1L << latBits), 360.0 / (1L << lonBits)};
    }

    // The 3x3 block: own cell + 8 neighbours, found by encoding points one cell away.
    static Set<String> cellAndNeighbours(double lat, double lon, int precision) {
        double[] size = cellSize(precision);
        Set<String> cells = new TreeSet<>();
        for (int dy = -1; dy <= 1; dy++)
            for (int dx = -1; dx <= 1; dx++)
                cells.add(encode(lat + dy * size[0], lon + dx * size[1], precision));
        return cells;
    }
}

public class Main {
    static double distanceKm(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1), dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * r * Math.asin(Math.sqrt(a));
    }

    public static void main(String[] args) {
        int precision = 5; // ~4.9 km x 4.9 km cells
        List<Business> all = List.of(
                new Business("Cafe Koramangala", 12.9352, 77.6245, 4.5),
                new Business("HSR Dosa Corner", 12.9116, 77.6474, 4.2),
                new Business("Indiranagar Brew", 12.9784, 77.6408, 4.7),
                new Business("BTM Biryani", 12.9166, 77.6101, 3.9),
                new Business("Whitefield Grill", 12.9698, 77.7500, 4.4),
                new Business("Mysore Palace Cafe", 12.3052, 76.6552, 4.6));

        // Geo index: geohash cell -> business names (a sorted map so the output is stable).
        Map<String, List<Business>> index = new TreeMap<>();
        for (Business b : all) {
            String cell = Geohash.encode(b.lat(), b.lon(), precision);
            index.computeIfAbsent(cell, c -> new ArrayList<>()).add(b);
            System.out.println(cell + "  " + b.name());
        }

        double userLat = 12.9300, userLon = 77.6300, radiusKm = 4.0;
        Set<String> cells = Geohash.cellAndNeighbours(userLat, userLon, precision);
        System.out.println("User cell: " + Geohash.encode(userLat, userLon, precision));
        System.out.println("Cells to scan: " + cells);

        List<Business> candidates = new ArrayList<>();
        for (String c : cells) candidates.addAll(index.getOrDefault(c, List.of()));

        // Exact filter by distance, then rank: nearer first, rating breaks ties.
        List<Business> result = new ArrayList<>();
        for (Business b : candidates)
            if (distanceKm(userLat, userLon, b.lat(), b.lon()) <= radiusKm) result.add(b);
        result.sort(Comparator.comparingDouble((Business b) -> distanceKm(userLat, userLon, b.lat(), b.lon()))
                .thenComparing(Comparator.comparingDouble(Business::rating).reversed()));

        System.out.println("Candidates from cells: " + candidates.size() + ", within " + radiusKm + " km: " + result.size());
        for (Business b : result)
            System.out.printf("  %-18s %.2f km  rating %.1f%n", b.name(), distanceKm(userLat, userLon, b.lat(), b.lon()), b.rating());
    }
}
```

```output
tdr1w  Cafe Koramangala
tdr1q  HSR Dosa Corner
tdr1y  Indiranagar Brew
tdr1q  BTM Biryani
tdr3c  Whitefield Grill
tdnw0  Mysore Palace Cafe
User cell: tdr1w
Cells to scan: [tdr1m, tdr1q, tdr1r, tdr1t, tdr1v, tdr1w, tdr1x, tdr1y, tdr1z]
Candidates from cells: 4, within 4.0 km: 3
  Cafe Koramangala   0.83 km  rating 4.5
  BTM Biryani        2.62 km  rating 3.9
  HSR Dosa Corner    2.78 km  rating 4.2
```

Dekho: Koramangala, HSR, BTM aur Indiranagar wale 4 businesses 3×3 block mein aaye (candidates). Indiranagar Brew cell mein toh tha par exact distance ~5.5 km nikla, toh filter hua. Whitefield aur Mysore ke cells scan hi nahi hue. HSR aur BTM ek hi cell (`tdr1q`) mein hain jo user ke cell (`tdr1w`) se alag hai, phir bhi neighbours scan karne ki wajah se mile. Yahi boundary fix hai.

### 3. Business DB vs geo index ka separation

Do alag cheezein hain, alag zarooratein:

| | Business DB | Geo index |
|---|---|---|
| Kya | Poori details (naam, hours, address, photos refs) | Sirf id + lat/lon + filter/rank fields |
| Size | ~200–400 GB | ~12 GB |
| Access | Point lookups by id (top-20 ke liye) | Spatial scans, har search pe |
| Writes | Owner CRUD, transactions | DB se derived, async |
| Store | Postgres primary + replicas + Redis cache | Har search node ki memory |

**Index kahan rakhein? Teen options:**

| Option | Fayda | Nuksaan |
|---|---|---|
| **In-memory full copy per search node** | Sabse tez (no network hop), shard nahi, node fail = LB doosre pe bhej deta hai | Node start pe index load (snapshot se ~minutes), har node pe 12+ GB RAM, updates har node tak pahunchane |
| Redis GEO (`GEOADD` / `GEOSEARCH`) | Ready-made geohash sorted set, radius queries built-in | Ek network hop; bade sets pe ek key hot; cluster mein ek key ek shard pe |
| PostGIS / Elasticsearch | Rich queries (polygons, text + geo) | Alag cluster, latency, ops |

Hum **in-memory copy per node** chunte hain kyunki index chhota hai aur read-heavy hai: scaling = aur nodes. Node startup: object store se latest snapshot (cell → list) load, phir Kafka se snapshot ke baad ke changes apply. Text search bhi chahiye ("biryani near me") toh Elasticsearch jaisa search engine geo filter ke saath better fit hai; interviewer ki requirement dekh ke bolo.

::: interview
Ye line zaroor bolo: "Geo index sirf ~12 GB hai, isliye main ise shard nahi karunga. Har search node pe poori copy, aur load badhe toh nodes badhao. Geography se shard kiya toh hot shards (bade shehar) aur cross-shard queries (city boundary) ki problem aayegi." Numbers se design decision nikalna yahi hota hai.
:::

### 4. Caching by cell

User locations continuous hain: (12.93001, 77.63002) aur (12.93004, 77.63001) alag keys hain, toh **exact lat/lon pe cache bekaar** hai, hit ratio zero. Trick: query ko **cell pe snap** karo.

- **Cell result cache**: key = `(cellId, category)` → us cell ke business ids (pre-filtered). 3×3 block = 9 cache gets (ek MGET). Ye index ke upar optional layer hai; agar index already in-memory hai toh iski zaroorat kam, par agar index Redis/ES mein hai toh bahut kaam ki.
- **Business details cache**: key = `business:{id}` → details JSON (Redis, TTL ~hours, invalidate on update). Har search ke top-20 ke liye MGET.
- **Popular query cache**: "cafe near (cell X), radius 2 km, page 1" ka final ranked result, TTL 1–5 min. Hot areas (malls, tourist spots) ke liye bahut hit hota hai.

Hot cells (Times Square, Connaught Place) pe ek hi cache key pe load: local in-process cache with short TTL ([hld-13](#/topic/hld-13) hot key fix). Reviews/rating change hone pe ranked caches thode stale rahenge; TTL se bounded, requirement ke hisaab se theek.

### 5. Updates ka propagation

Businesses rarely change, aur freshness requirement minutes ki hai. Isliye simple **async pipeline**:

```mermaid
sequenceDiagram
    participant O as Owner app
    participant BS as Business service
    participant DB as Business DB
    participant K as CDC to Kafka
    participant IU as Index updater
    participant N as Search nodes
    O->>BS: PUT business (new address)
    BS->>DB: UPDATE lat, lon, geohash
    BS-->>O: 200 OK (visible in search within minutes)
    DB->>K: change event (old and new geohash)
    K->>IU: consume
    IU->>N: remove from old cell, add to new cell
    IU->>N: invalidate cached cells
```

Points:

- **Location change** = purane cell se remove + naye cell mein add. Event mein purana aur naya geohash dono, taaki updater ko DB dobara na padhna pade.
- Har search node khud bhi Kafka consumer ho sakta hai (har node ka apna consumer group, taaki sabko har event mile), ya ek updater sabko push kare. Pehla simpler aur zyada robust hai.
- **Periodic full rebuild** (e.g. nightly) DB se fresh snapshot: incremental updates mein koi drift aaya toh theek ho jaata hai. Naye nodes isi snapshot se start.
- Delete/close: soft delete (`is_active = false`) → index se remove.
- Agar requirement "next day" hai, toh sirf nightly rebuild bhi chal jaata. Interview mein dono bolo: "Minutes chahiye toh CDC, next day chalega toh batch."

### 6. Ranking: distance + rating

Sirf distance se sort karoge toh 50 m door ka 2.1 rating wala dhaba 400 m door ke 4.7 wale cafe se upar aayega. Sirf rating se sort karoge toh 1 review wala "5.0" business top pe. Isliye combined score:

```text
score = w_d * distanceScore + w_r * ratingScore
distanceScore = 1 - (distance / radius)                       (1 at the user, 0 at the edge)
ratingScore   = bayesian(rating, reviewCount) / 5
bayesian      = (C * m + rating * reviewCount) / (C + reviewCount)    m = global mean, C = prior weight
```

**Bayesian average** kam reviews wale businesses ko global average ki taraf kheenchta hai: 2 reviews ka 5.0 → ~4.0 ke aas paas, 2,000 reviews ka 4.6 → ~4.6. Weights (`w_d`, `w_r`) A/B testing se tune hote hain; baad mein ML ranking model (CTR, personalization) aa sakta hai (out of scope).

**Pagination:** ranked list ko har page pe dobara compute karo toh beech mein data badalne se duplicates/skips ho sakte hain. Simple fix: pehli query pe top ~100–200 ids rank karke short-TTL snapshot (Redis) mein rakho, `pageToken` = snapshot id + offset. User 5 page se zyada shayad hi scroll karta hai.

**Filters** (open now, price) index mein stored fields pe candidates pe hi lagao; "open now" ke liye business ka timezone + hours chahiye, toh hours compact form mein index mein rakho.

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Spatial structure | Geohash (fixed cells) | Quadtree / S2 / H3 | **Geohash**: simple, prefix-based, KV-friendly; static data ke liye kaafi. Dense areas ya precise coverings ke liye S2/quadtree |
| Index placement | Sharded by geography | Full copy on every node | **Full copy**: ~12 GB fits RAM; no hot shards, no cross-shard queries; scale = add replicas |
| Geo query engine | PostGIS / Elasticsearch | Custom in-memory index | **In-memory** for pure nearby search; ES agar text + geo combined search chahiye |
| Neighbour handling | Sirf user ka cell | 3×3 block + exact distance filter | **3×3 + filter**: boundary pe miss nahi, cell size ≥ radius |
| Sparse areas | Kam results dikhao | Radius expansion (lower precision) | **Expand** up to a cap, effective radius response mein |
| Update propagation | Sync update of index | CDC → Kafka → index updater (+ nightly rebuild) | **Async**: freshness minutes chalega, DB write fast |
| Caching | Exact lat/lon key | Cell-snapped keys | **Cell keys**: continuous coordinates pe hi hit ratio aata hai |
| Ranking | Distance only | Distance + Bayesian rating | **Combined**: kam reviews wale outliers control, weights tunable |
| Business DB | NoSQL | Relational + replicas + cache | **Relational**: low writes, structured, owner transactions |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Search QPS 3 lakh/s**: stateless nodes + full index copies, bas aur nodes; per-region deployments (users ko paas ka region serve kare, index global ya regional subset).
- **Index size 10x (2B entries, ~120 GB)**: ek machine ki RAM pe pressure. Tab **shard karo**, par geography se nahi, consistent hashing on cell id ya S2 cell ranges ([hld-12](#/topic/hld-12)), aur query 9 cells ke shards pe scatter-gather. Ya region-wise index (India nodes pe India ka index).
- **Dense cells**: ek precision-6 cell mein hazaaron businesses (mall, food street). Category-wise sub-lists, ya adaptive (quadtree / finer precision for dense cells).
- **Business details reads**: Redis cache + replicas; top-20 batch MGET.

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| Search node crash | Kuch requests fail | LB health check se node hatao; stateless, baaki serve karein |
| Node restart | Index load hone tak not ready | Snapshot from object store + Kafka replay; readiness probe tab tak traffic nahi |
| Kafka/CDC lag | Updates search mein late | Lag alert; requirement minutes ki hai, hours nahi; nightly rebuild backstop |
| Redis down | Details ke liye DB replicas pe load | Circuit breaker, replicas headroom, local L1 cache |
| DB primary down | Owner updates fail | Failover to replica ([hld-10](#/topic/hld-10)); search unaffected (index + replicas) |
| Bad data (lat/lon swapped) | Business galat jagah | Validation on write (country bounds vs address), geocoding check |
| Scrapers | Poora DB dump karne ki koshish | Rate limits, auth for heavy usage, result caps per query |

**Monitoring:** search p50/p99 latency, candidates per query (achanak badhe = precision mapping ya dense cell issue), empty-result rate (expansion kaam kar raha hai?), CDC lag, index entry count per node (sab nodes same hone chahiye), cache hit ratio for details.

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: radius, categories, static businesses (not moving), freshness minutes |
| 5–9 | Estimates: ~30K QPS peak, **geo index ~12 GB fits in memory** → no sharding |
| 9–12 | APIs: nearby search with radius/category/pagination, business CRUD |
| 12–16 | Data model: business DB + reviews + in-memory geo index (cell → entries) |
| 16–22 | HLD: LB → stateless search nodes (index + cache) ; owner writes → DB → CDC → index updater |
| 22–36 | Deep dives: geohash vs quadtree vs S2/H3, 3×3 neighbours + exact filter + expansion, cell caching, ranking |
| 36–42 | Updates propagation, failures, 10x (shard by cell id) |
| 42–45 | Recap |

**L4 (SDE-2) answer mein zaroor ho:** geohash (ya quadtree) ka idea, neighbour cells for boundary, exact distance filter, read replicas + cache, DB vs index separation, eventual updates.

**L5 signal:** index size estimate se "replicate, don't shard" decision, precision ↔ radius rule, radius expansion, cell-snapped cache keys, quadtree/S2/H3 ka reasoned comparison, Bayesian rating in ranking, stable pagination, 10x pe kaise shard karoge.

**Common follow-ups:**

- *"Agar businesses bhi move karte (food trucks, drivers)?"* Location updates har few seconds, toh in-memory index with frequent updates (Redis GEO ya cell → set in memory, TTL wale entries); ye Uber/nearby-friends ka design hai.
- *"Quadtree kab better hai?"* Jab density bahut uneven ho aur K-nearest chahiye; ek cell mein max K entries rakhna density ke saath automatically adapt karta hai.
- *"Search ke saath text query ('biryani') bhi?"* Elasticsearch jaisa engine jo text + geo filter dono kare, ya index entries mein category/tags aur small inverted index ([hld-25](#/topic/hld-25)).
- *"Kitne cells scan karoge 20 km pe?"* Precision 4 ke 9 cells; candidates zyada honge, isliye category filter pehle aur strict cap.
- *"Equator ya poles ke paas?"* Geohash cells distort hote hain aur boundaries pe prefixes bilkul alag; neighbour computation sahi ho (wrap-around longitude bhi). S2 sphere pe zyada uniform hai.

## Quick recap

- Proximity search = 2D range query; normal B-tree index kaafi nahi. **Geo index** (geohash / quadtree / S2 / H3) chahiye.
- Bahut **read-heavy**, businesses static: geo index ~12 GB → **har search node pe full copy**, shard mat karo; scale = add nodes.
- Search: radius → precision (cell side ≥ radius), **user cell + 8 neighbours**, exact haversine filter, rank, top-N details cache se.
- Sparse area → **radius expansion** (lower precision), effective radius response mein.
- **Business DB** (relational, source of truth, replicas + Redis details cache) alag; **geo index** derived, sirf filter/rank fields.
- Cache **cell-snapped keys** pe, exact lat/lon pe nahi; hot cells ke liye local cache.
- Updates: DB → CDC → Kafka → index updater (old cell remove, new add) + cache invalidation; nightly rebuild backstop.
- Ranking: distance score + **Bayesian rating**; stable pagination via short-lived result snapshot.

::: card
@q Nearby search ke liye lat aur lon pe normal B-tree index kyun kaafi nahi?
@a B-tree ek dimension ko efficiently filter karta hai. lat BETWEEN range poori duniya ki ek patti ke saare businesses de deta hai, phir lon ka filter un sab pe chalana padta hai. Humein aisa index chahiye jo 2D mein paas ke points ko paas rakhe: geohash, quadtree, S2/H3 ya R-tree (PostGIS).
:::

::: card
@q Geohash kaise kaam karta hai aur iska sabse bada fayda kya hai?
@a Longitude aur latitude ko baar baar aadha karke bits banate hain, dono ke bits interleave karke base32 string. Lambi string = chhota cell. Common prefix = usually paas paas. Fayda: ek plain string prefix hai, toh kisi bhi DB, KV store ya Redis mein index aur prefix/range scan ho jaata hai.
:::

::: card
@q Geohash ka boundary problem kya hai aur fix?
@a Do points 50 meter door hon par cell boundary ke do taraf, toh unke prefixes bilkul alag ho sakte hain. Sirf user ka cell scan kiya toh paas ka business miss. Fix: user cell + 8 neighbours (3×3 block) scan karo, phir exact haversine distance se radius ke bahar wale hatao. Cell ka chhota side radius se bada ya barabar ho.
:::

::: card
@q Geohash vs quadtree: kab kaunsa?
@a Geohash fixed grid hai: simple, string prefix, kisi bhi store mein; par dense area ke cell mein bahut entries aur sparse mein khaali cells. Quadtree density ke hisaab se split hota hai (har node mein max K), uneven density aur k-nearest ke liye better, par in-memory tree build aur updates tricky. Static businesses ke liye geohash kaafi; production mein S2/H3 bhi common.
:::

::: card
@q Geo index ko shard kyun nahi kiya?
@a Estimate: 200M businesses × ~60 B = ~12 GB, jo ek machine ki RAM mein fit hai. Toh har search node pe full copy, aur load badhe toh nodes badhao. Geography se shard karte toh bade shehar ke shards hot hote aur boundary queries cross-shard. 10x data pe shard karna pade toh cell id pe consistent hashing ya region-wise index.
:::

::: card
@q Business DB aur geo index alag kyun?
@a Alag kaam: DB source of truth hai (poori details, owner CRUD, transactions, ~400 GB), index sirf id + lat/lon + filter/rank fields (~12 GB) jo har search pe spatial scan ke liye memory mein. Index DB se derived hai, async update hota hai. Search sirf final top-N ki details cache/replicas se laata hai.
:::

::: card
@q Nearby search results kaise cache karoge?
@a Exact lat/lon pe nahi (coordinates continuous hain, hit ratio zero). Query ko cell pe snap karo: key = (cellId, category) → business ids, ya popular (cell, category, radius, page 1) ka ranked result short TTL ke saath. Details alag business:{id} keys pe. Hot cells ke liye local in-process cache.
:::

::: card
@q Sparse area mein results kam aaye toh?
@a Radius expansion: geohash precision ek level kam karo (bade cells), 3×3 dobara scan, jab tak limit results na milein ya max radius cap na aa jaaye. Response mein effective radius batao. Ya product decision ho toh jo mila wahi dikhao.
:::

::: card
@q Owner ne business ka address badla. Search tak change kaise pahunchega?
@a Business service primary DB update karti hai (naya geohash). CDC change ko Kafka pe daalta hai, event mein old aur new geohash. Index updater (ya har search node ka apna consumer) purane cell se entry hatata hai aur naye cell mein daalta hai, caches invalidate. Minutes mein visible; nightly full rebuild drift ka backstop.
:::

::: card
@q Ranking mein rating kaise use karoge taaki 1 review wala 5.0 top pe na aaye?
@a Bayesian average: (C × m + rating × n) / (C + n), jahan m global mean, n review count, C prior weight. Kam reviews wala score global mean ki taraf kheencha jaata hai. Final score = w_d × distance score + w_r × Bayesian rating score; weights A/B test se tune.
:::

::: card
@q Radius ke hisaab se geohash precision kaise chunoge?
@a Rule: cell ka chhota side radius se bada ya barabar, taaki 3×3 block poora circle cover kare. Approx: precision 4 ~39×19.5 km (20 km radius), 5 ~4.9×4.9 km (2–5 km), 6 ~1.2×0.6 km (~500 m), 7 ~153 m. Bahut chhote cells = bahut cells scan, bahut bade = bahut candidates.
:::

::: quiz
@q 200M businesses, har geo index entry ~60 bytes. Is estimate se sabse sahi design decision?
@options
- Index ko geography se 100 shards mein baanto
- Index ~12 GB hai, har search node pe full copy rakho aur nodes add karke scale karo
- Index ko disk pe rakho, memory mein nahi
- Har search pe DB full scan
@answer 2
@explain ~12 GB ek machine ki RAM mein fit hai. Read-heavy workload ke liye replicate karna sharding se simple aur hot shards se free hai.
:::

::: quiz
@q User ek geohash cell ke kinare pe hai aur 50 m door ka cafe padosi cell mein hai. Ise miss hone se kaun bachata hai?
@options
- Precision badha dena
- User cell + 8 neighbour cells scan karke exact distance filter lagana
- Sirf rating se sort karna
- Cache TTL kam karna
@answer 2
@explain Boundary ke paas points ke prefixes alag ho sakte hain. 3×3 block scan karne se paas ke saare cells cover hote hain, aur exact distance filter radius ke bahar wale hatata hai.
:::

::: quiz
@q 5 km radius ke search ke liye 3×3 block kab poora circle cover karega?
@options
- Jab cell ka chhota side ≥ 5 km ho
- Jab cell ka size 100 m ho
- Hamesha, precision se farak nahi padta
- Jab sirf user ka cell scan ho
@answer 1
@explain User apne cell mein kahin bhi ho sakta hai; 3×3 block har direction mein kam se kam ek cell width cover karta hai. Woh width radius se kam hui toh circle ka kuch hissa block ke bahar reh jaayega.
:::

::: quiz
@q Nearby search results ke caching ke liye sabse sahi key kaunsi hai?
@options
- Exact (lat, lon, radius)
- User id
- Geohash cell (+ category / radius bucket)
- Request timestamp
@answer 3
@explain Coordinates continuous hote hain, exact keys pe hit nahi milega. Cell pe snap karne se same area ke saare users same key share karte hain.
:::

::: quiz
@q Uneven density (shehar mein lakhs, gaon mein kuch) wale data ke liye kaunsa structure khud adapt karta hai?
@options
- Fixed-precision geohash
- Quadtree jo node ko tab split karta hai jab usmein K se zyada entries hon
- Hash map by business id
- B-tree on latitude
@answer 2
@explain Quadtree dense areas mein gehra split hota hai aur sparse mein bade nodes rakhta hai. Fixed geohash mein har cell ka size same hai, chahe usme kitne bhi businesses hon.
:::

::: quiz
@q Business updates search tak pahunchane ke liye kaunsa approach is design ke requirements ke saath best fit hai?
@options
- Owner ke har update pe saare search nodes ko synchronous 2PC
- CDC → Kafka → index updater (old cell remove, new cell add) + nightly rebuild
- Search nodes har request pe DB padhein
- Index kabhi update na karo
@answer 2
@explain Freshness minutes chalega aur writes bahut kam hain. Async CDC pipeline DB write ko fast rakhta hai, aur nightly rebuild kisi bhi drift ko theek karta hai.
:::

::: quiz
@q 2 reviews wala 5.0 business aur 2,000 reviews wala 4.6 business. Bayesian average ranking mein kya karega?
@options
- 5.0 wale ko hamesha upar rakhega
- 5.0 ko global mean ki taraf kheenchega, toh 4.6 (2,000 reviews) wala aage aa sakta hai
- Dono ko same score dega
- Review count ignore karega
@answer 2
@explain Kam reviews ka rating unreliable hai; prior weight C usse global mean ki taraf le jaata hai. Bahut reviews wala business apne actual average ke paas rehta hai.
:::
