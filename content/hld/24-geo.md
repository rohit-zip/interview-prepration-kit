# Geo indexing: geohash & quadtree

Swiggy kholte hi "aapke paas 214 restaurants". Uber pe "3 min door 6 cabs". Google Maps pe "nearby petrol pump". Teeno ke peeche ek hi sawaal hai: **is point (lat, long) ke X km ke andar kaun kaun hai, aur sabse paas kaun?** Sunne mein simple, par 20 crore businesses ya har 4 second mein location bhejne wale 10 lakh drivers ke saath ye ek seriously interesting indexing problem hai.

Is chapter mein: normal database indexes geo queries pe kyun haarte hain, **geohash** (world ko string prefixes mein kaatna), **quadtree** (density ke hisaab se tree), Google ka **S2** aur Uber ka **H3** short mein, Redis GEO aur PostGIS jaise ready-made tools, aur Yelp / Uber jaise "nearby" systems ka poora flow. Ye seedha [hld-d29](#/topic/hld-d29) (Proximity Service / Yelp), [hld-d09](#/topic/hld-d09) (Uber) aur [hld-d25](#/topic/hld-d25) (food delivery) mein kaam aayega.

## Problem: lat/long range query mushkil kyun hai

Pehle basics. Earth pe har point do numbers hai:

- **Latitude**: −90 (south pole) se +90 (north pole). 1 degree latitude ≈ **111 km**, har jagah.
- **Longitude**: −180 se +180, Greenwich (London) pe 0. 1 degree longitude ≈ **111 km × cos(latitude)**: equator pe 111 km, Bengaluru (~13° N) pe ~108 km, Delhi (~28.6° N) pe ~97 km, aur poles pe 0.

Do points ka asli distance (sphere pe) **haversine formula** se nikalta hai. Chhote distances (kuch km) ke liye flat approximation bhi theek hai, par sorting ke liye haversine hi use karo.

### Naive approach: table + bounding box

```sql
-- "Restaurants within ~2 km of (12.9716, 77.5946)" as a box
SELECT id, name, lat, lon FROM restaurants
WHERE lat BETWEEN 12.9536 AND 12.9896
  AND lon BETWEEN 77.5762 AND 77.6130;
```

Phir app mein haversine se exact 2 km circle ke bahar wale hata do. Logic sahi hai. Problem **index** mein hai.

- **Index sirf `lat` pe**: `lat BETWEEN ...` ek patli **horizontal strip** deta hai jo **poori duniya** ke around ghoomti hai (Bengaluru ke saath same latitude pe Chennai, Thailand, Central America sab). Lakhs rows, phir unme se lon filter.
- **Index sirf `lon` pe**: ek vertical strip, north pole se south pole tak. Wahi problem.
- **Do alag indexes**: DB dono strips nikaale aur intersect kare (index merge). Dono strips bade hain, intersection chhota. Bahut faltu kaam.
- **Composite index `(lat, lon)`**: B-tree pehle column pe range scan karta hai; pehla column range hai toh doosra column ka index lagbhag use nahi hota. Wahi strip scan.

```text
           lon range
              |  |
   -----------+--+----------- 
   ===========#==#===========   <- lat strip (index on lat): whole world at this latitude
   -----------+--+-----------
              |  |
              |  |   <- lon strip (index on lon): pole to pole
   We only want the tiny # box where both overlap.
```

Root cause: **B-tree ek 1-dimensional structure hai** (values ek line mein sorted). Location 2-dimensional hai. "Paas paas" ka matlab dono dimensions mein paas, aur ek line pe dono ko saath sort karna seedha possible nahi.

Solution ke do families:

1. **2D ko 1D mein badlo** taaki paas wale points line pe bhi (zyada tar) paas aayein, phir normal B-tree / sorted set use karo. Ye **space-filling curves** hain: geohash (Z-order curve), S2 (Hilbert curve), H3 (hexagons).
2. **Asli 2D tree structures**: quadtree, R-tree, k-d tree. Space ko recursively baanto aur sirf relevant hisse dekho.

## Pehla idea: fixed grid

Duniya ko barabar cells mein baant do, jaise 1 km × 1 km. Har business ke saath uska `cell_id` store karo (index ke saath). Query: user ka cell + aas paas ke 8 cells ke businesses laao, phir distance se filter.

Kaam karta hai, par **density barabar nahi hai**. Connaught Place ke 1 km² cell mein 2,000 restaurants, Thar desert ke cell mein 0. Dense cells mein ek query hazaron candidates laati hai, khaali cells memory/rows waste karte hain. Cell size choose karna mushkil: chhota toh rural areas mein bahut saare cells check karne padenge, bada toh cities mein candidates ka dher.

Dono solutions isi ka jawab hain: **geohash** grid ko **hierarchical** banata hai (zoom in/out by prefix length), aur **quadtree** grid ko **density-aware** banata hai (jahan zyada data wahan chhote cells).

## Geohash: duniya ko strings mein kaatna

Geohash (Gustavo Niemeyer, 2008) ek (lat, lon) ko ek chhoti string mein badalta hai, jaise Cubbon Park, Bengaluru = `tdr1vdm`. Do magic properties:

1. **Prefix = area.** `tdr1vdm` ek chhota cell (~150 m) hai, jo `tdr1vd` (~1.2 km) ke andar hai, jo `tdr1v` (~5 km) ke andar hai, jo `tdr1` ke andar... String chhoti karo toh zoom out.
2. **Same prefix = paas paas.** Do points jinka geohash `tdr1v` se shuru hota hai, dono ek ~5 km cell mein hain. Toh "is cell ke saare restaurants" = `WHERE geohash LIKE 'tdr1v%'`, jo ek normal B-tree index pe **prefix range scan** hai. 2D problem 1D string problem ban gaya.

### Encoding step by step

Algorithm binary search jaisa hai:

1. Longitude range [−180, 180] lo. Point mid (0) ke right hai toh bit **1** aur range ka right half rakho, warna **0** aur left half.
2. Latitude range [−90, 90] ke saath yahi.
3. **Bits ko interleave karo**: lon, lat, lon, lat, ... (even positions longitude, odd latitude).
4. Har **5 bits** ko ek **base32** character mein badlo. Alphabet: `0123456789bcdefghjkmnpqrstuvwxyz` (a, i, l, o nahi hain, taaki 1/l aur 0/o mein confusion na ho).

India Gate (28.6129, 77.2295) ka pehla character haath se:

| Step | Dimension | Range | Mid | Point vs mid | Bit | New range |
|---|---|---|---|---|---|---|
| 1 | lon | [−180, 180] | 0 | 77.23 ≥ 0 | 1 | [0, 180] |
| 2 | lat | [−90, 90] | 0 | 28.61 ≥ 0 | 1 | [0, 90] |
| 3 | lon | [0, 180] | 90 | 77.23 < 90 | 0 | [0, 90] |
| 4 | lat | [0, 90] | 45 | 28.61 < 45 | 0 | [0, 45] |
| 5 | lon | [0, 90] | 45 | 77.23 ≥ 45 | 1 | [45, 90] |

Bits `11001` = 25 → alphabet ka index 25 = **`t`**. Agle 5 bits se doosra character (yahan bhi `t`), aur aise hi. Har character 5 bits jodta hai: lon aur lat dono ki range har character pe roughly 4–8 guna chhoti.

Ye bit interleaving asal mein **Z-order (Morton) curve** hai: 2D grid ko ek "Z" pattern mein ghoomte hue 1D order dena. Zyada tar paas wale cells order mein bhi paas aate hain, par hamesha nahi (neeche edge problem).

### Precision table

Cell size (approx, equator ke paas; north/south jaate hue width kam hoti hai):

| Length | Cell width × height | Socho |
|---|---|---|
| 1 | 5,000 km × 5,000 km | Continent ka hissa |
| 2 | 1,250 km × 625 km | Bada desh ka hissa |
| 3 | 156 km × 156 km | Bada region |
| 4 | 39 km × 19.5 km | Shehar |
| 5 | 4.9 km × 4.9 km | Shehar ka area |
| 6 | 1.2 km × 0.61 km | Mohalla |
| 7 | 153 m × 153 m | Kuch blocks |
| 8 | 38 m × 19 m | Ek building |
| 9 | 4.8 m × 4.8 m | Ek kamra |
| 12 | ~3.7 cm × 1.9 cm | Bahut zyada |

Odd lengths square cells dete hain, even lengths 2:1 rectangles (kyunki bits ki ginti lon aur lat mein barabar nahi batti). Yaad rakhne layak: **5 → ~5 km, 6 → ~1 km, 7 → ~150 m**.

### Java geohash encoder

Neeche encoder, decoder (cell ka bounding box), 8 neighbours, aur haversine distance. Pehli line Wikipedia ka well-known reference point hai (57.64911, 10.40744 → `u4pruydqqvj`), taaki confirm ho ki encoder sahi hai.

```java run
import java.util.*;

final class GeoHash {
    private static final String BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"; // no a, i, l, o

    // Interleave bits: even bit positions refine longitude, odd positions refine latitude.
    static String encode(double lat, double lon, int precision) {
        double latLo = -90, latHi = 90, lonLo = -180, lonHi = 180;
        StringBuilder out = new StringBuilder();
        boolean lonTurn = true;
        int bit = 0, ch = 0;
        while (out.length() < precision) {
            if (lonTurn) {
                double mid = (lonLo + lonHi) / 2;
                if (lon >= mid) { ch = (ch << 1) | 1; lonLo = mid; } else { ch <<= 1; lonHi = mid; }
            } else {
                double mid = (latLo + latHi) / 2;
                if (lat >= mid) { ch = (ch << 1) | 1; latLo = mid; } else { ch <<= 1; latHi = mid; }
            }
            lonTurn = !lonTurn;
            if (++bit == 5) {                       // every 5 bits become one base32 character
                out.append(BASE32.charAt(ch));
                bit = 0;
                ch = 0;
            }
        }
        return out.toString();
    }

    // Returns {latLo, latHi, lonLo, lonHi}: the cell this geohash names.
    static double[] decodeBox(String hash) {
        double latLo = -90, latHi = 90, lonLo = -180, lonHi = 180;
        boolean lonTurn = true;
        for (char c : hash.toCharArray()) {
            int v = BASE32.indexOf(c);
            for (int b = 4; b >= 0; b--) {
                int bitVal = (v >> b) & 1;
                if (lonTurn) {
                    double mid = (lonLo + lonHi) / 2;
                    if (bitVal == 1) lonLo = mid; else lonHi = mid;
                } else {
                    double mid = (latLo + latHi) / 2;
                    if (bitVal == 1) latLo = mid; else latHi = mid;
                }
                lonTurn = !lonTurn;
            }
        }
        return new double[]{latLo, latHi, lonLo, lonHi};
    }

    // The 8 neighbours, found by stepping one cell size from the centre and re-encoding.
    // (Fine away from the poles and the 180th meridian; libraries use lookup tables.)
    static List<String> neighbours(String hash) {
        double[] box = decodeBox(hash);
        double dLat = box[1] - box[0], dLon = box[3] - box[2];
        double cLat = (box[0] + box[1]) / 2, cLon = (box[2] + box[3]) / 2;
        List<String> out = new ArrayList<>();
        for (int dy = 1; dy >= -1; dy--) {
            for (int dx = -1; dx <= 1; dx++) {
                if (dx == 0 && dy == 0) continue;
                out.add(encode(cLat + dy * dLat, cLon + dx * dLon, hash.length()));
            }
        }
        return out;
    }
}

class Main {
    static double haversineKm(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1), dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * r * Math.asin(Math.sqrt(a));
    }

    public static void main(String[] args) {
        System.out.println("Reference point (57.64911, 10.40744): " + GeoHash.encode(57.64911, 10.40744, 11));

        Map<String, double[]> places = new LinkedHashMap<>();
        places.put("India Gate, Delhi", new double[]{28.6129, 77.2295});
        places.put("Gateway of India, Mumbai", new double[]{18.9220, 72.8347});
        places.put("Cubbon Park, Bengaluru", new double[]{12.9763, 77.5929});
        places.put("Vidhana Soudha, Bengaluru", new double[]{12.9791, 77.5913});
        for (Map.Entry<String, double[]> e : places.entrySet()) {
            double[] p = e.getValue();
            System.out.printf("%-26s %s%n", e.getKey(), GeoHash.encode(p[0], p[1], 7));
        }
        double d = haversineKm(12.9763, 77.5929, 12.9791, 77.5913);
        System.out.printf("Cubbon Park to Vidhana Soudha: %.2f km%n", d);

        double[] box = GeoHash.decodeBox("tdr1v");
        System.out.printf("Cell tdr1v: lat %.4f..%.4f, lon %.4f..%.4f%n", box[0], box[1], box[2], box[3]);
        System.out.println("Neighbours of tdr1v: " + GeoHash.neighbours("tdr1v"));

        // Edge problem: two points ~14 m apart on either side of the prime meridian.
        String west = GeoHash.encode(51.4779, -0.0001, 7);
        String east = GeoHash.encode(51.4779, 0.0001, 7);
        System.out.printf("Greenwich west %s, east %s, distance %.0f m%n",
                west, east, 1000 * haversineKm(51.4779, -0.0001, 51.4779, 0.0001));
    }
}
```

```output
Reference point (57.64911, 10.40744): u4pruydqqvj
India Gate, Delhi          ttnfv2u
Gateway of India, Mumbai   te7g9ks
Cubbon Park, Bengaluru     tdr1vdm
Vidhana Soudha, Bengaluru  tdr1vdu
Cubbon Park to Vidhana Soudha: 0.36 km
Cell tdr1v: lat 12.9639..13.0078, lon 77.5635..77.6074
Neighbours of tdr1v: [tdr4h, tdr4j, tdr4n, tdr1u, tdr1y, tdr1s, tdr1t, tdr1w]
Greenwich west gcpuzgr, east u10hb52, distance 14 m
```

Output se lessons:

- Reference point ka hash exactly `u4pruydqqvj` aaya, encoder sahi hai.
- **Cubbon Park (`tdr1vdm`) aur Vidhana Soudha (`tdr1vdu`)**, 360 m door, 6 characters share karte hain. Same prefix = paas.
- Cell `tdr1v` ka box lat aur lon dono mein 0.0439° (~4.9 km) ka hai, aur uske 8 neighbours mein se teen (`tdr4h`, `tdr4j`, `tdr4n`) ka prefix `tdr4` hai, `tdr1` nahi. Matlab: **padosi cell ka prefix bilkul alag ho sakta hai.**
- **Greenwich pe do points sirf 14 m door, par geohash `gcpuzgr` aur `u10hb52`**: ek bhi common character nahi! Prime meridian (longitude 0) pehle hi bit pe duniya ko do hisson mein baant-ta hai.

### Edge problem aur neighbours ka fix

Ye geohash ki sabse important gotcha hai: **same prefix ⇒ paas, par paas ⇏ same prefix.** User ek cell ke kinare pe khada hai, toh uske 50 m door wala restaurant agle cell mein hai, jiska prefix alag hai. Sirf `LIKE 'tdr1v%'` karoge toh woh miss.

Fix standard hai: **user ka cell + uske 8 neighbours = 9 cells** query karo, phir har candidate ka haversine distance nikaal ke radius ke bahar wale hata do aur sort karo.

```mermaid
flowchart LR
    U["User at (lat, lon), radius r"] --> P["Pick precision: cell size >= r"]
    P --> G["geohash of user + 8 neighbours = 9 prefixes"]
    G --> Q["9 prefix range scans (B-tree / sorted set)"]
    Q --> F["Exact haversine filter + sort by distance"]
    F --> R["Top N results"]
```

**Precision kaise chuno?** User cell ke andar kahin bhi ho sakta hai, toh 3×3 block us user se kam se kam **ek cell ki width/height** tak cover karta hai. Isliye precision aisi chuno jahan **cell ka chhota side ≥ radius**:

- Radius 500 m → precision 6 (1.2 km × 0.61 km). 
- Radius 2 km → precision 5 (4.9 km).
- Radius 20 km → precision 4 (39 × 19.5 km).

Agar chuni gayi precision pe candidates bahut kam mile (rural area), toh precision ek kam karo (zoom out) aur dobara query: ye "expanding search" common pattern hai.

Doosri edge cases: **180° meridian** (Fiji ke paas) pe east aur west wrap karte hain, aur **poles ke paas** cells bahut patle ho jaate hain. Achhi libraries neighbours lookup tables se nikaalti hain aur in cases ko handle karti hain; interview mein bas naam lena kaafi hai.

### Geohash DB mein

```sql
CREATE TABLE places (
  id       BIGINT PRIMARY KEY,
  name     VARCHAR(200),
  lat      DOUBLE,
  lon      DOUBLE,
  geohash  CHAR(9)              -- store max precision once
);
CREATE INDEX idx_places_geohash ON places (geohash);

-- one of the 9 prefix scans
SELECT id, lat, lon FROM places WHERE geohash LIKE 'tdr1v%';
```

Max precision (jaise 9) ek baar store karo; kisi bhi coarser level pe query sirf chhota prefix hai. NoSQL mein (DynamoDB, Cassandra) partition key mein geohash prefix (jaise 5 chars) aur sort key mein poora geohash, ya "cell → list of place ids" jaise inverted mapping.

::: tip
Geohash ka sabse bada fayda: **koi special geo database nahi chahiye.** Ek string column, ek normal index, aur `LIKE 'prefix%'`. Postgres, MySQL, DynamoDB, Cassandra, Redis sorted set, sab pe chal jaata hai. Isliye interview mein geohash simplest correct answer hai, aur quadtree / S2 / H3 "kab better hain" wali discussion ke liye.
:::

## Quadtree: density ke hisaab se tree

Geohash ka grid fixed hai: har level pe har cell same size ka, chahe usme 0 restaurants hon ya 5,000. **Quadtree** cells ko data ke hisaab se kaat-ta hai.

- Root node = poora area (duniya, ya ek shehar).
- Har node mein max **capacity** points (jaise 100). Capacity cross hui toh node **4 children** mein split: NW, NE, SW, SE (har ek parent ka ek quarter).
- Points leaves mein rehte hain. Dense area (Connaught Place) mein tree gehra jaata hai aur cells chhote; khaali area (desert) mein ek bada leaf.

```mermaid
flowchart TB
    R["Root: whole city (5000 places)"] --> NW["NW"]
    R --> NE["NE"]
    R --> SW["SW: leaf, 60 places"]
    R --> SE["SE"]
    NE --> A["NE-NW: leaf 80"]
    NE --> B["NE-NE: dense, split again"]
    NE --> C["NE-SW: leaf 95"]
    NE --> D["NE-SE: leaf 12"]
```

**Range query** (is box ke andar kaun?): root se shuru karo; jo child box query box se intersect nahi karta, uska **poora subtree skip**. Sirf intersecting leaves ke points check karo.

**K nearest** (sabse paas 10 restaurants): user wala leaf dhoondho; agar usme 10 nahi hain ya distance ke hisaab se bahar wale leaves mein paas ke points ho sakte hain, toh neighbouring leaves tak expand karo (priority queue by box distance). Quadtree ka bada plus: dense area mein chhota radius, sparse area mein bada, apne aap.

### Java quadtree demo

5,000 deterministic (seeded) cafes Bengaluru ke ek ~44 km × 43 km box mein, leaf capacity 4. Phir MG Road ke paas (12.9716, 77.5946) 1 km ke andar ke cafes: pehle bounding box query tree pe, phir exact haversine filter.

```java run
import java.util.*;

record Place(String name, double lat, double lon) {}

// Point quadtree: a node holds up to CAPACITY places, then splits into 4 children (NW, NE, SW, SE).
class QuadTree {
    private static final int CAPACITY = 4;
    private final double minLat, maxLat, minLon, maxLon;
    private final List<Place> places = new ArrayList<>();
    private QuadTree[] children;                     // null while this node is a leaf

    QuadTree(double minLat, double maxLat, double minLon, double maxLon) {
        this.minLat = minLat; this.maxLat = maxLat; this.minLon = minLon; this.maxLon = maxLon;
    }

    private boolean contains(double lat, double lon) {
        return lat >= minLat && lat < maxLat && lon >= minLon && lon < maxLon;
    }

    private boolean intersects(double aMinLat, double aMaxLat, double aMinLon, double aMaxLon) {
        return aMinLat < maxLat && aMaxLat >= minLat && aMinLon < maxLon && aMaxLon >= minLon;
    }

    boolean insert(Place p) {
        if (!contains(p.lat(), p.lon())) return false;
        if (children == null) {
            if (places.size() < CAPACITY) { places.add(p); return true; }
            split();
        }
        for (QuadTree c : children) if (c.insert(p)) return true;
        return false;
    }

    private void split() {
        double midLat = (minLat + maxLat) / 2, midLon = (minLon + maxLon) / 2;
        children = new QuadTree[]{
            new QuadTree(midLat, maxLat, minLon, midLon), new QuadTree(midLat, maxLat, midLon, maxLon),
            new QuadTree(minLat, midLat, minLon, midLon), new QuadTree(minLat, midLat, midLon, maxLon)
        };
        for (Place old : places) for (QuadTree c : children) if (c.insert(old)) break;
        places.clear();                                // points now live in the leaves
    }

    // Collect places inside a lat/lon box; whole subtrees outside the box are skipped.
    void query(double qMinLat, double qMaxLat, double qMinLon, double qMaxLon, List<Place> out, int[] visited) {
        if (!intersects(qMinLat, qMaxLat, qMinLon, qMaxLon)) return;
        visited[0]++;
        for (Place p : places) {
            if (p.lat() >= qMinLat && p.lat() <= qMaxLat && p.lon() >= qMinLon && p.lon() <= qMaxLon) out.add(p);
        }
        if (children != null) for (QuadTree c : children) c.query(qMinLat, qMaxLat, qMinLon, qMaxLon, out, visited);
    }

    int countNodes() {
        int n = 1;
        if (children != null) for (QuadTree c : children) n += c.countNodes();
        return n;
    }
}

class Main {
    static double distKm(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1), dLon = Math.toRadians(lon2 - lon1);
        double a = Math.pow(Math.sin(dLat / 2), 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dLon / 2), 2);
        return 2 * 6371.0 * Math.asin(Math.sqrt(a));
    }

    public static void main(String[] args) {
        QuadTree tree = new QuadTree(12.80, 13.20, 77.40, 77.80);   // roughly Bengaluru
        Random rnd = new Random(2026);                                // fixed seed: same city every run
        for (int i = 1; i <= 5000; i++) {
            tree.insert(new Place("cafe-" + i, 12.80 + rnd.nextDouble() * 0.40, 77.40 + rnd.nextDouble() * 0.40));
        }
        System.out.println("places: 5000, quadtree nodes: " + tree.countNodes());

        double userLat = 12.9716, userLon = 77.5946, radiusKm = 1.0;
        double dLat = radiusKm / 111.0;                               // ~111 km per degree of latitude
        double dLon = radiusKm / (111.0 * Math.cos(Math.toRadians(userLat)));
        List<Place> candidates = new ArrayList<>();
        int[] visited = {0};
        tree.query(userLat - dLat, userLat + dLat, userLon - dLon, userLon + dLon, candidates, visited);
        System.out.println("nodes visited: " + visited[0] + ", candidates in box: " + candidates.size());

        List<Place> nearby = candidates.stream()
                .filter(p -> distKm(userLat, userLon, p.lat(), p.lon()) <= radiusKm)   // drop box corners beyond the radius
                .sorted(Comparator.comparingDouble(p -> distKm(userLat, userLon, p.lat(), p.lon())))
                .toList();
        System.out.println("within " + radiusKm + " km: " + nearby.size() + ", nearest 3:");
        nearby.stream().limit(3).forEach(p -> System.out.printf("  %-8s %.2f km%n", p.name(), distKm(userLat, userLon, p.lat(), p.lon())));
    }
}
```

```output
places: 5000, quadtree nodes: 3733
nodes visited: 29, candidates in box: 8
within 1.0 km: 8, nearest 3:
  cafe-1192 0.33 km
  cafe-4116 0.41 km
  cafe-1793 0.51 km
```

Tree mein 3,733 nodes hain, par query ne sirf **29 nodes** visit kiye aur sirf 8 candidates check kiye. 5,000 points ka linear scan nahi hua. Yahi tree indexes ka point hai: irrelevant subtrees ek comparison mein skip. (Real system mein capacity 100–500 hoti hai, 4 yahan sirf tree ko gehra dikhane ke liye.)

### Static vs dynamic quadtree

| | Static (Yelp-style places) | Dynamic (moving drivers) |
|---|---|---|
| Data change | Kam: naye restaurants din mein kuch hazaar | Bahut: lakhs drivers har ~4 s location bhejte hain |
| Build | Startup pe ya raat ko poora tree bana lo, memory mein | Har update pe delete + insert, splits aur merges |
| Concurrency | Read-only tree, lock-free reads, naya tree bana ke swap | Har update pe locking, bahut mushkil at scale |
| Verdict | Quadtree bahut achha fit | Aksar simple grid / geohash / H3 cells + in-memory maps better |

**Memory estimate** (Yelp jaisa, [hld-07](#/topic/hld-07) style): 20 crore places, leaf capacity 100 → ~20 lakh leaves. Har place ke liye leaf mein (id 8 bytes + lat/lon 16 bytes) ≈ 24 bytes → 20 crore × 24 B ≈ **4.8 GB**. Internal nodes ~ leaves/3 × kuch dozen bytes: chhota. Total ~5–6 GB: **ek server ki RAM mein fit**. Toh har "nearby" server apni memory mein poora quadtree rakhta hai, startup pe DB se build karta hai (kuch minute), aur read traffic ke liye replicas badhao. Sharding ki zaroorat sirf data ya QPS bahut badhe tab (region-wise shard).

## Geohash vs quadtree

| | Geohash | Quadtree |
|---|---|---|
| Structure | Fixed hierarchical grid, cell = string | Tree jo density ke hisaab se split hota hai |
| Storage | Kisi bhi DB mein ek indexed string column | Usually in-memory custom structure |
| Dense vs sparse areas | Same cell size everywhere (precision choose karni padti hai) | Automatically adapt |
| Updates | Sasta: ek row ka geohash badlo | Tree restructure; moving objects ke liye mehenga |
| Distribution / sharding | Aasaan: prefix se shard | Tree ko shard karna mushkil |
| kNN | 9 cells, phir zoom out agar kam mile | Natural: neighbouring leaves expand |
| Kab | Simple, DB-friendly, moving objects, Redis GEO | Static, uneven density, in-memory service |

Dono ka ek hi core idea hai: **space ko hierarchical cells mein baanto taaki query sirf thode cells dekhe.** Asal mein ek quadtree ka har node ek geohash-jaisa path (NW/NE/SW/SE = 2 bits) hai.

## Google S2 aur Uber H3 (short mein)

Bade companies apne geo libraries use karti hain. Interview mein naam aur ek-line fark kaafi hai.

**Google S2**: Earth ko ek **cube** ke 6 faces pe project karta hai, har face ko quadtree ki tarah recursively 4 mein baant-ta hai (levels 0–30), aur cells ko **Hilbert curve** order mein number karta hai. Har cell ek **64-bit cell id**. Hilbert curve Z-order (geohash) se behtar locality deta hai: curve mein paas = space mein paas, aur kam "jumps". Leaf cells ~1 cm² tak. Kisi bhi shape (circle, polygon) ko kuch cells ke **covering** se approximate kar sakte ho. Google Maps, MongoDB ka `2dsphere` index aur kai location products S2 use karte hain.

**Uber H3**: Earth ko **hexagons** mein baant-ta hai, 16 resolutions (0 se 15; res 15 pe hexagon ~1 m² ke aas paas). Uber ne 2018 mein open source kiya. Hexagon kyun?

- **Har neighbour same distance pe**: square ke 8 neighbours mein se 4 edge pe aur 4 corner pe (corner wale ~1.4x door). Hexagon ke 6 neighbours sab barabar door. Surge pricing, demand heatmaps, "ring of k cells" jaisi analysis smooth hoti hai.
- **Kamzori**: hexagons perfectly chhote hexagons mein nahi tootte (children approximately contain hote hain), aur har resolution pe 12 pentagons hote hain (sphere ko pure hexagons se tile nahi kar sakte).

Uber H3 ko surge pricing, supply-demand analysis aur dispatch ke aggregation ke liye use karta hai.

| | Geohash | S2 | H3 |
|---|---|---|---|
| Cell shape | Rectangle (lat/lon grid) | Quadrilateral on cube faces | Hexagon |
| Curve / order | Z-order (Morton) | Hilbert | Hierarchical hex index |
| ID | Base32 string | 64-bit integer | 64-bit integer |
| Distortion | Poles ke paas cells patle | Kam (cube projection) | Kam |
| Neighbours | 8, alag distance | 8, alag distance | 6, same distance |
| Strength | Simple, kisi bhi DB mein | Accurate coverings, Google ecosystem | Analytics, surge, smooth rings |

## Ready-made tools

Production mein khud geohash ya quadtree likhna rare hai. Ye tools ready hain:

### Redis GEO

Redis ka GEO internally ek **sorted set** hai: har member ka score ek 52-bit interleaved geohash. Isliye ye sorted set ki tarah fast aur simple hai.

```text
GEOADD restaurants 77.5946 12.9716 "rest:101"        # note: longitude first, then latitude
GEOADD restaurants 77.5929 12.9763 "rest:102"
GEOSEARCH restaurants FROMLONLAT 77.5946 12.9716 BYRADIUS 2 km ASC COUNT 20 WITHDIST
GEODIST restaurants rest:101 rest:102 km
GEOHASH restaurants rest:101                          # standard 11-char geohash string
```

`GEOSEARCH` (Redis 6.2+, purane `GEORADIUS` ki jagah) andar se wahi karta hai jo humne seekha: radius ke hisaab se geohash level chuno, center + 8 neighbour cells ke score ranges scan karo, phir exact distance filter. Uber jaise use case ke liye bahut popular: driver ki location har few seconds pe `GEOADD` (same member, naya position overwrite), aur rider ke liye `GEOSEARCH`. Ek sorted set ek hi Redis node pe rehta hai, toh scale ke liye **city / region ke hisaab se alag keys** (jaise `drivers:blr`, `drivers:del`) aur alag shards. Ek gotcha: stale drivers (jo app band karke chale gaye) ke liye GEO members pe per-member TTL nahi hota; last-seen timestamp alag rakho aur periodically saaf karo.

### PostGIS aur doosre databases

- **PostGIS** (Postgres extension): `geography` / `geometry` types, `ST_DWithin(location, ST_MakePoint(lon, lat)::geography, 2000)` (meters mein), aur **GiST index** jo andar se **R-tree** jaisa kaam karta hai (har node ek bounding rectangle, overlapping allowed). Polygons, delivery zones ("ye address delivery area ke andar hai?"), routing sab. Agar tum Postgres pe ho, toh yahi default answer.
- **MySQL**: spatial data types aur InnoDB pe R-tree spatial indexes, `ST_Distance_Sphere`.
- **MongoDB**: `2dsphere` index (S2 based), `$near`, `$geoWithin`.
- **Elasticsearch / OpenSearch**: `geo_point` field (BKD trees), `geo_distance` query, plus full-text ([hld-25](#/topic/hld-25)): "pizza near me" = text + geo ek query mein.
- **DynamoDB / Cassandra**: native geo index nahi; geohash prefix ko partition key bana ke khud implement karo.

::: interview
Tool choice ek line mein justify karo: "Restaurants ka data mostly static aur Postgres mein hai, toh PostGIS `ST_DWithin` with GiST index. Read QPS bahut zyada ho toh nearby service apne memory mein quadtree / geohash index rakhega, raat ko rebuild. Drivers ki live location Redis GEO mein, city-wise keys, kyunki updates bahut frequent hain aur sorted set update O(log n) hai."
:::

## Nearby search: Yelp aur Uber ka flow

### Yelp / Swiggy restaurants (read-heavy, mostly static)

Requirements ka feel: 20 crore places, search QPS bahut zyada (lakhs/s peak), places din mein bahut kam badalte hain. Read:write ratio extreme.

```mermaid
flowchart LR
    C["Client: lat, lon, radius, filters"] --> LB["Load balancer"]
    LB --> LS["Location service (in-memory geo index)"]
    LS --> BS["Business service + cache: details, ratings"]
    DB[("Places DB (source of truth)")] -->|"nightly build / CDC updates"| LS
    O["Owner app: add / update place"] --> BS
    BS --> DB
```

1. Client bhejta hai `GET /nearby?lat=12.97&lon=77.59&radius=2km&cuisine=south-indian`.
2. **Location service** (stateless replicas, har ek mein poora geo index: geohash map ya quadtree, ~5 GB) 9 cells / tree query se candidate ids nikaalta hai, distance filter + sort.
3. **Business service** un ids ki details (naam, rating, photo) cache se laata hai ([hld-13](#/topic/hld-13)), filters lagata hai, ranking (distance + rating + popularity).
4. Naye / updated places DB mein jaate hain; geo index raat ko rebuild ya CDC se incremental update. "Naya restaurant 1 ghante baad search mein dikhe" acceptable hai, toh consistency relax.

Scale: location index read-only hai, toh **replicas** se read QPS badhao. Ek machine mein na aaye toh **region-wise sharding** (geohash prefix se, ya country/city se). Popular grid cells ka result bhi cache ho sakta hai (geohash + filters = cache key).

### Uber / Ola drivers (write-heavy, moving)

Ek alag jaanwar. ~10 lakh active drivers har ~4 second pe location bhejte hain = **~2.5 lakh writes/second**. Rider request pe "paas ke available drivers" milliseconds mein chahiye.

1. Driver app har ~4 s `PUT /location` bhejta hai (ya ek persistent connection pe stream, [hld-03](#/topic/hld-03)).
2. **Location service** latest location **in-memory** rakhta hai: Redis GEO (city-wise keys) ya custom grid: `cell id (geohash-6 / H3) → set of driver ids` + `driver id → (lat, lon, cell, last_seen, status)`. Driver cell badle toh ek set se hata ke doosre mein daalo. Ye O(1)-ish updates hain, quadtree restructure nahi.
3. History ke liye location stream Kafka mein jaata hai ([hld-18](#/topic/hld-18)): trip tracking, ETA models, analytics. Har update DB mein likhna zaroori nahi; **latest location ephemeral hai**, kho gayi toh 4 second mein nayi aa jaayegi.
4. Rider request: rider ka cell + ring of neighbours (H3 `k-ring` ya geohash 9 cells), available drivers nikaalo, distance/ETA se sort, matching service ko do ([hld-d09](#/topic/hld-d09)).
5. Sharding: city / region se (ek city ke drivers ek shard pe), kyunki queries kabhi city ke bahar nahi jaati. Hot city (Bengaluru peak) ko aur chhote zones mein kaato.

| | Yelp-style | Uber-style |
|---|---|---|
| Data | 20 crore static places | 10 lakh moving drivers |
| Writes | Kam | ~2.5 lakh/s |
| Index | Quadtree / geohash in memory, rebuild periodically | Grid cells / Redis GEO, update in place |
| Durability | DB source of truth | Latest location ephemeral; history Kafka mein |
| Shard by | Region (agar zaroori) | City / zone |

## Interview angle

Geo sawaal pe ye flow bolo:

1. **Clarify**: radius fixed ya variable? Static places ya moving objects? Read aur write QPS? Results ka order (distance, rating)? Density (city vs rural)?
2. **Problem bolo**: "Lat aur lon pe normal B-tree index range queries ko strips mein badal deta hai; 2D ko 1D mein laana padega ya 2D tree chahiye."
3. **Index chuno**: static + DB-friendly → geohash (ya PostGIS); uneven density, in-memory → quadtree; moving objects → grid cells / Redis GEO / H3.
4. **Edge problem khud bolo**: "Geohash prefix boundary pe toot-ta hai, isliye 8 neighbours bhi query karunga, phir haversine filter."
5. **Precision / radius**: cell size ≥ radius; kam results pe zoom out.
6. **Scale**: index memory estimate, replicas for reads, region sharding, caching popular cells.

::: interview
Ek line jo strong lagti hai: "Same geohash prefix ka matlab paas hai, par paas hone ka matlab same prefix nahi. Greenwich pe 14 m door ke do points ka geohash pehle character se alag hai. Isliye main hamesha user ka cell + 8 neighbours query karta hoon aur exact distance se filter karta hoon."
:::

## Quick recap

- Lat/lon pe B-tree index (alag ya composite) range query ko poori duniya ki strips mein badal deta hai: **B-tree 1D hai, location 2D**. Fix: 2D → 1D (space-filling curves) ya 2D trees.
- 1° lat ≈ 111 km; 1° lon ≈ 111 km × cos(lat). Exact distance haversine se.
- Fixed grid simple hai par density uneven hai: dense cells mein candidate dher, sparse mein khaali cells.
- **Geohash**: lon/lat binary search bits ko interleave (lon pehle), 5 bits = 1 base32 char. Prefix = bada area; same prefix = paas. **5 → ~5 km, 6 → ~1.2 × 0.6 km, 7 → ~150 m**. Z-order curve.
- **Edge problem**: paas hone ka matlab same prefix nahi (Greenwich ke 14 m door points: `gcpuzgr` vs `u10hb52`). Fix: user cell + 8 neighbours, phir haversine filter. Precision: cell ka chhota side ≥ radius; kam results pe zoom out.
- DB mein: geohash column + normal index + `LIKE 'prefix%'`; kisi bhi DB pe chalta hai.
- **Quadtree**: capacity cross pe node 4 mein split; dense area gehra. Range query intersecting subtrees hi dekhti hai. Static data ke liye best (in-memory, rebuild + swap; 20 crore places ~5 GB); moving objects ke liye grids better.
- **S2**: cube faces + Hilbert curve, 64-bit cell ids, accurate coverings (MongoDB 2dsphere). **H3**: hexagons, 16 resolutions, 6 equidistant neighbours, Uber surge/analytics.
- Tools: Redis GEO (sorted set + 52-bit geohash score, `GEOADD` lon-lat order, `GEOSEARCH`), PostGIS (`ST_DWithin`, GiST/R-tree), MySQL spatial, MongoDB 2dsphere, Elasticsearch geo_point.
- Yelp: read-heavy, static → in-memory index replicas + business cache. Uber: ~2.5 lakh writes/s → in-memory cell → drivers maps / Redis GEO, city sharding, history Kafka mein.

::: card
@q Latitude aur longitude pe normal B-tree index nearby queries ke liye kyun kaam nahi karta?
@a B-tree 1-dimensional hai. Index lat pe ho toh `lat BETWEEN` poori duniya ki ek horizontal strip deta hai, lon pe ho toh pole se pole vertical strip; dono bade hain aur hume sirf unka chhota intersection chahiye. Composite (lat, lon) mein pehla column range hai toh doosra column range ke liye kaam nahi aata. Isliye 2D ko 1D mein laana padta hai (geohash, S2) ya 2D tree (quadtree, R-tree) chahiye.
:::

::: card
@q Geohash kaise encode hota hai?
@a Longitude [−180, 180] aur latitude [−90, 90] pe baar baar binary search: point mid ke upar toh bit 1, warna 0, aur range aadhi. Bits interleave hote hain (lon, lat, lon, lat...), aur har 5 bits ek base32 character (`0123456789bcdefghjkmnpqrstuvwxyz`, a/i/l/o ke bina). Har character ke saath cell chhota hota hai. Ye Z-order (Morton) curve hai.
:::

::: card
@q Geohash ki prefix property kya hai aur iska fayda?
@a Lambi geohash ka har prefix ek bada cell hai jo usse contain karta hai: `tdr1vdm` ⊂ `tdr1vd` ⊂ `tdr1v`. Toh ek cell ke saare points = `WHERE geohash LIKE 'tdr1v%'`, jo normal B-tree index pe prefix range scan hai. Koi special geo DB nahi chahiye; max precision ek baar store karo aur kisi bhi zoom level pe prefix se query.
:::

::: card
@q Geohash precision 5, 6 aur 7 pe cell size kitna hota hai?
@a Approx equator pe: 5 → ~4.9 km × 4.9 km, 6 → ~1.2 km × 0.61 km, 7 → ~153 m × 153 m. Odd lengths square, even lengths 2:1 rectangle. Har extra character cell ko lagbhag 32 guna chhota karta hai (area mein). North/south jaate hue cell ki width cos(lat) se kam hoti hai.
:::

::: card
@q Geohash ka edge (boundary) problem kya hai aur fix kya hai?
@a Same prefix ka matlab paas hai, par paas hone ka matlab same prefix nahi. User cell ke kinare pe ho toh 50 m door wala point agle cell mein hai jiska prefix alag hai; prime meridian pe 14 m door ke points ka pehla character hi alag hai. Fix: user ka cell + 8 neighbours (9 prefixes) query karo, phir haversine se exact distance filter aur sort.
:::

::: card
@q Radius ke hisaab se geohash precision kaise chunoge?
@a 3×3 block user ko kam se kam ek cell ki width/height tak cover karta hai, toh aisi precision chuno jahan cell ka chhota side ≥ radius. 500 m → precision 6, 2 km → precision 5, 20 km → precision 4. Agar candidates kam milein (sparse area) toh precision ek ghata ke zoom out karo aur dobara query.
:::

::: card
@q Quadtree kaise kaam karta hai?
@a Root poora area hai. Har node mein max capacity (jaise 100) points; cross hone pe node 4 children (NW, NE, SW, SE) mein split hota hai aur points neeche chale jaate hain. Dense areas mein tree gehra aur cells chhote, sparse areas mein bade leaves. Range query un subtrees ko skip karti hai jinka box query box se intersect nahi karta; kNN user ke leaf se shuru karke neighbouring leaves tak expand karta hai.
:::

::: card
@q Geohash vs quadtree: kab kaunsa?
@a Geohash: fixed hierarchical grid, kisi bhi DB mein indexed string column, updates saste (ek row badlo), prefix se shard karna aasaan; par density adapt nahi hoti. Quadtree: density ke hisaab se cells, kNN natural; par usually in-memory custom structure aur updates pe restructure. Static, uneven density data (Yelp) → quadtree ya geohash; moving objects (drivers) → geohash/H3 cells ya Redis GEO.
:::

::: card
@q Static aur dynamic quadtree mein kya fark hai? Uber ke drivers ke liye quadtree kyun mushkil hai?
@a Static quadtree places jaise kam badalne wale data ke liye: startup ya raat ko build, read-only, lock-free reads, naya tree bana ke swap. Dynamic quadtree har update pe delete + insert aur splits/merges karta hai. Lakhs drivers har 4 s update bhejein toh ~2.5 lakh tree updates/s aur locking ka nightmare. Isliye moving objects ke liye flat grid cells (cell → driver set) ya Redis GEO behtar.
:::

::: card
@q Yelp jaise system ka in-memory quadtree kitni memory lega? Estimate karo.
@a 20 crore places, leaf capacity 100 → ~20 lakh leaves. Har place ke liye ~24 bytes (8-byte id + 16-byte lat/lon) → ~4.8 GB; internal nodes chhote. Total ~5–6 GB, ek server ki RAM mein fit. Isliye har location server poora tree rakhta hai, startup pe DB se build karta hai, aur read QPS ke liye replicas badhate hain; region sharding tab jab ek machine kam pade.
:::

::: card
@q Google S2 kya hai?
@a S2 Earth ko cube ke 6 faces pe project karta hai, har face ko quadtree ki tarah 30 levels tak baant-ta hai, aur cells ko Hilbert curve order mein 64-bit cell ids deta hai. Hilbert curve Z-order (geohash) se behtar locality deta hai, aur kisi bhi shape ko cells ke covering se approximate kar sakte ho. Google Maps aur MongoDB ka 2dsphere index S2 use karte hain.
:::

::: card
@q Uber H3 kya hai aur hexagons kyun?
@a H3 Uber ka open-source (2018) hierarchical hexagonal grid hai, 16 resolutions (0–15). Hexagon ke 6 neighbours sab same distance pe hote hain (square ke corner neighbours ~1.4x door), toh demand heatmaps, surge pricing aur k-ring analysis smooth hoti hai. Kamzori: hexagons perfectly chhote hexagons mein nahi tootte aur har resolution pe 12 pentagons hote hain.
:::

::: card
@q Redis GEO andar se kaise kaam karta hai?
@a Redis GEO ek sorted set hai jisme har member ka score 52-bit interleaved geohash hota hai. `GEOADD key lon lat member` (longitude pehle!), `GEOSEARCH key FROMLONLAT lon lat BYRADIUS r km ASC COUNT n WITHDIST` radius ke hisaab se geohash level chun ke center + 8 neighbour cells ke score ranges scan karta hai, phir exact distance filter. Ek key ek node pe hoti hai, isliye city-wise keys se shard karo; members pe TTL nahi, stale drivers khud saaf karne padte hain.
:::

::: card
@q PostGIS mein nearby query kaise karte ho?
@a Location ko `geography` column mein rakho, GiST index banao (R-tree jaisa: nodes bounding rectangles hain), aur `ST_DWithin(location, ST_MakePoint(lon, lat)::geography, 2000)` se 2 km ke andar ke rows, `ORDER BY location <-> point` ya `ST_Distance` se sort. Polygons (delivery zones), containment aur routing bhi milte hain. Postgres pe ho toh yahi simplest production answer hai.
:::

::: card
@q Uber jaise system mein driver location updates ka design kya hoga?
@a ~10 lakh drivers × har 4 s = ~2.5 lakh writes/s. Latest location in-memory: Redis GEO (city-wise keys) ya custom map cell id (geohash/H3) → driver set plus driver → (location, status, last_seen). Cell badalne pe ek set se doosre mein move. Latest location ephemeral hai, DB mein har update nahi; history Kafka mein trip tracking aur analytics ke liye. Shard by city/zone; rider query = rider cell + neighbouring ring, available drivers ko distance/ETA se sort.
:::

::: card
@q Space-filling curve kya hai aur geo indexing mein kyun use hota hai?
@a Ek curve jo 2D grid ke har cell se ek baar guzarti hai, aur cells ko 1D order deti hai, taaki paas wale cells zyada tar order mein bhi paas aayein. Phir normal 1D indexes (B-tree, sorted set) use kar sakte ho. Geohash Z-order (Morton) curve hai: simple par kabhi kabhi bade jumps; S2 Hilbert curve use karta hai jo better locality deta hai.
:::

::: card
@q Haversine formula kyun, aur bounding box ke baad bhi exact filter kyun zaroori hai?
@a Earth sphere hai; do lat/lon points ka asli great-circle distance haversine deta hai (flat formula bade distances ya high latitudes pe galat). Geohash cells ya bounding box sirf candidates dete hain: box ke corners circle ke bahar hote hain aur 9 cells radius se bada area cover karte hain. Isliye har candidate ka haversine distance nikaal ke radius ke bahar wale hatao aur distance se sort karo.
:::

::: card
@q Fixed grid (barabar size ke cells) mein kya problem hai?
@a Density barabar nahi hoti: Connaught Place ke 1 km² cell mein hazaron restaurants, desert ke cell mein zero. Dense cells mein ek query hazaron candidates laati hai aur sparse areas mein bahut saare khaali cells check karne padte hain. Cell size koi bhi chuno, ek jagah galat hoga. Geohash grid ko hierarchical banata hai (prefix length se zoom), aur quadtree density ke hisaab se cells kaat-ta hai.
:::

::: card
@q Nearby search ka standard query flow kya hai, end to end?
@a User ka (lat, lon) aur radius → radius ke hisaab se geohash precision (cell ka chhota side ≥ radius) → user ka cell + 8 neighbours = 9 prefix range scans (ya quadtree range query) → candidates ka haversine distance → radius ke bahar wale hatao → distance (aur rating/popularity) se sort → top N. Candidates kam milein toh precision ghata ke zoom out.
:::

::: quiz
@q Do points ka geohash `tdr1vdm` aur `tdr1vdu` hai. Inke baare mein kya pakka keh sakte ho?
@options
- Dono same building mein hain
- Dono ek hi precision-6 cell (~1.2 km × 0.6 km) ke andar hain, toh paas hain
- Dono ke beech exactly 150 m distance hai
- Kuch nahi keh sakte
@answer 2
@explain 6 characters common hain, toh dono `tdr1vd` cell ke andar hain. Same prefix ⇒ paas. Exact distance ke liye haversine chahiye.
:::

::: quiz
@q Do points sirf 20 m door hain par unke geohash ka pehla character hi alag hai. Ye kaise possible hai?
@options
- Geohash encoder mein bug hai
- Points ek cell boundary (jaise prime meridian) ke dono taraf hain; paas hone ka matlab same prefix nahi
- Geohash sirf India mein kaam karta hai
- Precision bahut zyada hai
@answer 2
@explain Z-order curve pe boundary ke dono taraf ke cells ka prefix bahut alag ho sakta hai. Isliye query hamesha user cell + 8 neighbours pe.
:::

::: quiz
@q Lat aur lon pe alag-alag B-tree indexes nearby queries ke liye inefficient kyun hain?
@options
- B-tree floating point values index nahi kar sakta
- Har index ek bahut badi strip (poori duniya ki latitude band ya pole-to-pole band) deta hai, aur intersection chhota hota hai
- Indexes sirf equality queries ke liye hote hain
- Lat aur lon dono negative ho sakte hain
@answer 2
@explain B-tree 1D hai; har dimension ki range ek giant strip deti hai. Hume 2D locality chahiye, isliye geohash / quadtree / R-tree.
:::

::: quiz
@q 2 km radius ki nearby search ke liye geohash ki kaunsi precision sabse suitable hai (9-cell query ke saath)?
@options
- 3 (~156 km)
- 5 (~4.9 km)
- 7 (~153 m)
- 9 (~5 m)
@answer 2
@explain Cell ka chhota side radius se bada ya barabar hona chahiye taaki 3×3 block poora circle cover kare. Precision 6 ka height 0.61 km hai (kam), 5 ka 4.9 km (sahi).
:::

::: quiz
@q Quadtree mein ek node kab split hota hai?
@options
- Har insert pe
- Jab node mein points uski capacity (jaise 100) se zyada ho jaayein
- Jab tree ki depth 4 ho jaaye
- Kabhi nahi, quadtree fixed hota hai
@answer 2
@explain Capacity cross hone pe node 4 children mein split hota hai. Isliye dense areas mein tree gehra aur cells chhote, sparse areas mein bade leaves.
:::

::: quiz
@q 10 lakh drivers har 4 second pe location bhejte hain. Inke "nearby drivers" index ke liye sabse practical choice?
@options
- Disk-based quadtree jo har update pe rebuild ho
- In-memory grid cells (geohash/H3 → driver set) ya Redis GEO, city-wise sharded
- Har update ko Postgres mein UPDATE aur lat/lon pe index
- Nightly batch job
@answer 2
@explain ~2.5 lakh writes/s ke saath update O(1)-ish chahiye. Cell maps ya Redis GEO sorted set (O(log n)) yahi dete hain; latest location ephemeral hai, history Kafka mein.
:::

::: quiz
@q Redis `GEOADD` mein coordinates ka order kya hai?
@options
- latitude, longitude
- longitude, latitude
- geohash string
- Koi bhi order, Redis khud detect karta hai
@answer 2
@explain `GEOADD key longitude latitude member`. Ye common bug hai; lat/lon ulta diya toh Bengaluru Somalia ke paas pahunch jaayega (ya range error).
:::

::: quiz
@q Uber H3 hexagons ka main fayda squares (geohash cells) ke comparison mein kya hai?
@options
- Hexagons perfectly 7 chhote hexagons mein tootte hain
- Har hexagon ke 6 neighbours same distance pe hote hain, toh rings aur heatmaps smooth hote hain
- Hexagon IDs strings hote hain
- Hexagons poles pe distortion-free hain kyunki pentagons nahi hote
@answer 2
@explain Square ke corner neighbours edge neighbours se ~1.4x door hain; hexagon ke saare neighbours equidistant. Hexagons approximately hi contain hote hain aur har resolution pe 12 pentagons hote hain.
:::

::: quiz
@q Yelp jaise static 20 crore places ke liye nearby service ka common design kya hai?
@options
- Har request pe poori table scan
- Har location server memory mein poora geo index (quadtree/geohash, ~5 GB), replicas for reads, periodic rebuild; details business service + cache se
- Har place ke liye alag Redis key aur KEYS command
- Sirf client side filtering
@answer 2
@explain Data mostly static aur read-heavy hai, aur index ek machine ki RAM mein fit hota hai. Replicas read QPS sambhalte hain; naye places periodic rebuild ya CDC se aate hain.
:::

::: quiz
@q Geohash ke peeche kaunsa space-filling curve hai, aur S2 kaunsa use karta hai?
@options
- Geohash: Hilbert; S2: Z-order
- Geohash: Z-order (Morton); S2: Hilbert
- Dono Hilbert
- Dono koi curve use nahi karte
@answer 2
@explain Geohash bits interleave karta hai, jo Z-order / Morton curve hai. S2 Hilbert curve use karta hai jiski locality better hai (kam jumps).
:::
