# Design: Ride Hailing (Uber)

Tum app kholte ho, pickup daalte ho, "Book" dabate ho, aur 5 second mein screen pe aata hai "Ramesh, white Dzire, 3 min away". Us 5 second mein system ne: shehar ke hazaaron drivers mein se paas wale dhoondhe (jinki location har kuch second mein badal rahi hai), unka road pe ETA nikala, ek driver ko offer bheja, usne accept kiya, aur pakka kiya ki wahi driver kisi aur rider ko bhi assign nahi ho gaya. Ride hailing design interview mein isliye favourite hai kyunki isme **write-heavy real-time location data**, **geo indexing**, **matching**, **state machine** aur **concurrency** (one driver, one trip) sab ek saath aate hain.

Geo indexing (geohash, quadtree) [hld-24](#/topic/hld-24) mein, real-time connections [hld-03](#/topic/hld-03) mein, sharding [hld-11](#/topic/hld-11) mein, Kafka [hld-18](#/topic/hld-18) mein, aur Saga/outbox [hld-16](#/topic/hld-16), [hld-19](#/topic/hld-19) mein hain. Static "nearby places" search ka design [hld-d29](#/topic/hld-d29) (Proximity Service) mein hai; yahan objects (drivers) **khud move** karte hain, jo game badal deta hai.

## Problem and scope

Rider app se ride request kare, system paas ka sahi driver match kare, driver pickup pe aaye, trip ho, fare lage aur payment ho. Dono apps pe live location dikhti rahe. Hum core flow design karenge: driver location ingestion, nearby search, matching/dispatch, trip lifecycle, pricing (surge sirf high level), ETA, aur payment ka hand-off.

Clarifying questions:

- **Scale aur geography?** *Assume: multi-city, multi-country; ~2 crore (20M) trips/day; peak pe ~30 lakh (3M) drivers online.*
- **Products?** *Assume: ek ya do ride types (Go, Premier). Pool/shared rides, food delivery out of scope.*
- **Location update frequency?** *Assume: driver app har ~4 s location bhejta hai.*
- **Matching kitna smart?** *Assume: ETA-based, ek driver ko ek time pe ek offer, 15 s accept window.*
- **Pricing?** *Assume: upfront fare (book karne se pehle price dikhe), surge high level.*
- **Payment?** *Assume: card/UPI/wallet ka charge ek alag payment service karegi ([hld-d14](#/topic/hld-d14)); hume hand-off design karna hai.*

::: tip
Is problem mein jaldi bolo: "Sabse bada load ride requests nahi, **driver location updates** hain: lakhon writes per second, jo har kuch second mein overwrite hote hain. Isliye location ko DB mein nahi, in-memory geo index mein rakhenge." Ye ek line design ki direction set kar deti hai.
:::

## Requirements

### Functional

1. Driver **online/offline** ho sake aur har ~4 s location bheje.
2. Rider pickup/drop daale toh **fare estimate** aur paas ke cars map pe dikhein.
3. Rider **ride request** kare; system ek driver **match** kare; driver accept/decline kare.
4. Dono ko **live tracking**: driver ka location aur ETA rider ko, rider ka pickup driver ko.
5. Trip lifecycle: arrived, started, completed, cancelled (dono side se).
6. Trip complete hone pe **fare** final ho aur **payment** trigger ho; rating.
7. Trip history dono ke liye.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Location ingest | ~750K updates/s peak, p99 < 100–200 ms to index | Matching stale location pe galat driver bhejega |
| Match latency | Request se pehle offer tak < 2–3 s, overall match < 10–30 s | Rider wait nahi karega |
| Consistency (assignment) | **Strong**: ek driver ek time pe ek hi trip | Double assignment = do riders ka nuksaan |
| Consistency (location) | Eventual, few seconds stale ok | Map pe car 4 s purani dikhe toh chalega |
| Availability | 99.99% for request + trip flows | Log raste mein khade hain |
| Durability | Trip aur payment records kabhi lose nahi | Money aur disputes |
| Latency for nearby cars | < 200 ms | Map smooth chale |

### Out of scope

- Shared/pool rides ka routing optimization, scheduled rides, food delivery ([hld-d25](#/topic/hld-d25)).
- Maps ka road graph building, turn-by-turn navigation ka andar ka design.
- Driver onboarding, KYC, fraud models (bas mention).
- Payment processing internals ([hld-d14](#/topic/hld-d14)).

## Back-of-the-envelope estimates

| Assumption | Value |
|---|---|
| Trips per day | 20M |
| Peak factor | ~3× average |
| Drivers online at peak | 3M |
| Driver location interval | 4 s |
| Riders with app open at peak | ~5M, map refresh every ~5 s |
| Avg trip duration | 20 min |

Steps:

1. **Ride requests**: 20M / 10^5 s ≈ **200 trips/s avg**, peak ~**600–1,000/s** (unmatched retries aur cancellations milake). Chhota number; Trip DB pe load kam.
2. **Location writes**: 3M / 4 s = **750K updates/s** at peak. Har update ~100 bytes → ~75 MB/s ingest. **Ye system ka asli load hai.** Kisi bhi disk-based DB pe 750K overwrite/s mehenga aur bekaar, kyunki 4 s baad data purana.
3. **Nearby-cars reads**: 5M riders / 5 s ≈ **1M geo queries/s** peak. Read bhi in-memory hona chahiye, city-wise sharded.
4. **Geo index memory**: 3M drivers × ~200 bytes (id, lat, lng, heading, status, ts) ≈ **600 MB**. Poora index ek machine ki RAM mein aa jaata, par **write rate** ek machine pe nahi chalega, isliye shard (city / region wise).
5. **Trip location history** (route, fare, disputes ke liye): 20M trips × 20 min × 15 points/min = 6 × 10^9 points/day × ~50 bytes ≈ **300 GB/day** ≈ ~110 TB/year → time-series / wide-column store.
6. **Trip records**: 20M × ~2 KB = 40 GB/day ≈ **~15 TB/year**. Sharded SQL easily.

Conclusion: (1) location = in-memory, sharded by geography, update-in-place, (2) trips = transactional store with conditional updates, chhota load, (3) history = append-only time series, (4) matching ke liye geo query bahut tez honi chahiye.

## API design

**Driver side** (persistent connection: WebSocket / gRPC bidirectional stream over a connection gateway, [hld-03](#/topic/hld-03)):

```http
PUT /v1/drivers/me/status   { "status": "ONLINE", "product": "GO" }
```

```jsonc
// driver -> server every ~4 s (on the open stream; batched if the network was down)
{ "type": "LOCATION", "lat": 12.97164, "lng": 77.59461, "heading": 84, "speedKmh": 22,
  "accuracyM": 8, "ts": 1765440123000, "seq": 98123 }

// server -> driver: a ride offer
{ "type": "OFFER", "offerId": "of_77", "tripId": "tr_501", "pickup": { "lat": 12.9720, "lng": 77.5950 },
  "pickupEtaSec": 180, "fareEstimate": 212, "expiresInSec": 15 }
```

```http
POST /v1/offers/of_77/accept          -> 200 { "tripId": "tr_501", "status": "DRIVER_ASSIGNED" }  or 409 { "reason": "OFFER_EXPIRED" }
POST /v1/trips/tr_501/arrived | /start | /complete   (driver)
```

**Rider side**:

```http
POST /v1/fare-estimates
{ "pickup": { "lat": 12.9720, "lng": 77.5950 }, "dropoff": { "lat": 12.9352, "lng": 77.6245 }, "product": "GO" }

200 OK
{ "fareEstimateId": "fe_9Kp", "amount": 212, "currency": "INR", "surgeMultiplier": 1.2,
  "pickupEtaSec": 240, "expiresAt": "2026-12-11T09:05:00Z" }
```

```http
POST /v1/trips
Idempotency-Key: 4b1d0a6e-...      (double tap ya retry pe do trips na banein)
{ "fareEstimateId": "fe_9Kp", "paymentMethodId": "pm_upi_1" }

202 Accepted
{ "tripId": "tr_501", "status": "MATCHING" }
```

```http
GET  /v1/trips/tr_501                -> status, driver, vehicle, ETA (plus live updates over the rider's stream)
POST /v1/trips/tr_501/cancel         -> { "status": "CANCELLED_BY_RIDER", "cancellationFee": 0 }
GET  /v1/nearby-drivers?lat=..&lng=..&product=GO   -> up to 10 car positions (approximate, for the map)
```

`fareEstimateId` price ko **lock** karta hai (kuch minutes ke liye): rider ne jo dekha wahi lagega, chahe surge beech mein badal jaaye.

## Data model

```text
drivers                     (SQL, sharded by driver_id)  -- profile, vehicle, product eligibility, rating

driver_live  (in-memory geo index per region shard + Redis copy for recovery)
  driver_id -> lat, lng, heading, cell_id, status (OFFLINE / AVAILABLE / OFFERED / ON_TRIP),
               current_trip_id, last_seen_ts, version
  cell_id -> set of driver_ids          (geohash-6 / H3 cell index)

trips                       (SQL with transactions, sharded by trip_id; city as a secondary dimension)
  trip_id, rider_id, driver_id, product, status, version,
  pickup, dropoff, fare_estimate_id, surge_multiplier, final_fare,
  requested_at, assigned_at, started_at, completed_at, cancelled_by
  index: (rider_id, requested_at DESC), (driver_id, requested_at DESC)

trip_events                 (append-only: trip_id, seq, event, payload, ts)   -- audit + outbox
trip_locations              (Cassandra / time series, partition: trip_id, clustering: ts)
fare_estimates              (Redis, TTL ~5 min)  fe_id -> amount, surge, route summary, rider_id
surge                       (Redis)  surge:{product}:{cellId} -> multiplier, updated every ~1 min
```

Kyun aise:

- **Live location** ko durable DB ki zaroorat nahi: har 4 s naya aata hai. Node crash ho toh drivers ke agle pings se 4–8 s mein index wapas bhar jaata hai. Redis copy sirf faster warm-up ke liye.
- **Trips** mein state transitions, conditional updates aur money se juda data hai → ACID SQL (Postgres / MySQL sharded; Uber ne MySQL ke upar apne stores banaye the). Load sirf ~1K writes/s.
- **Trip locations** append-only aur bade → wide-column / time-series, trip_id pe partition taaki ek trip ka route ek read mein.
- **Shard by geography** for live data: Bengaluru ke drivers aur riders ek hi shard pe, taaki nearby query ek shard mein ho. Trips ka shard key `trip_id`, kyunki trips query-by-id hote hain aur city-level hot spots se bachna hai.

## High-level design

```mermaid
flowchart LR
    DA["Driver app"] <--> GW["Connection gateway (WebSocket)"]
    RA["Rider app"] <--> GW
    RA --> API["API gateway"]
    GW --> LOC["Location service"]
    LOC --> GEO[("Geo index: in-memory, sharded by region")]
    LOC --> K[["Kafka: driver-locations"]]
    API --> TRIP["Trip service"]
    TRIP --> TDB[("Trips DB")]
    TRIP --> DISP["Dispatch / matching"]
    DISP --> GEO
    DISP --> ETA["ETA / routing service"]
    DISP --> GW
    API --> PR["Pricing + surge"]
    K --> PR
    K --> TH[("Trip location history")]
    TRIP --> K2[["Kafka: trip-events"]]
    K2 --> PAY["Payment service"]
```

**Location path (har 4 s, har driver)**:

1. Driver app open stream pe location bhejta hai. Connection gateway use location service ko forward karta hai.
2. Location service driver ka cell nikalta hai (geohash-6 / H3), aur us **region shard** ke in-memory index mein driver ki entry update karta hai (cell badla toh purane cell se hata ke naye mein).
3. Same update Kafka `driver-locations` mein (async): surge calculation, trip route history, ETA models, aur on-trip riders ko live position bhejne ke liye.

**Ride request path**:

1. Rider `POST /fare-estimates` (pricing service route + surge se fare, quote Redis mein TTL ke saath).
2. Rider `POST /trips` (idempotency key). Trip service trip row `MATCHING` status mein banata hai aur dispatch ko bolta hai.
3. Dispatch geo index se pickup ke aas-paas ke **AVAILABLE** drivers laata hai (apna cell + neighbours, zaroorat ho toh ring badhao), ETA service se road ETA nikalta hai, best driver chunta hai.
4. Driver ko atomically `OFFERED` mark karta hai (CAS, deep dive 4) aur gateway se offer bhejta hai, 15 s timeout.
5. Accept → trip service conditional update se trip `DRIVER_ASSIGNED`, driver `ON_TRIP`. Decline/timeout → driver wapas `AVAILABLE`, agla candidate.
6. Rider ko push: driver details, aur ab se driver ki location usi stream pe.
7. Trip complete → final fare (actual route se) → `TripCompleted` event (outbox) → payment service charge karta hai.

## Deep dives

### 1. Driver location updates at scale: in-memory geo index

750K writes/s, har write pichhli ko overwrite karta hai, aur query "is point ke paas kaun hai?" Teen sawaal: data kahan rakhein, index kaisa ho, shard kaise karein.

**Kahan**: RAM mein. DB (even Cassandra) mein har ping likhna = disk, compaction, replication ka kharcha ek aise data ke liye jo 4 s mein bekaar. Index per region shard ek service (ya Redis with geo commands, jo internally geohash-encoded sorted set use karta hai) ke andar.

**Index ka type** ([hld-24](#/topic/hld-24)):

| Index | Idea | Moving objects ke liye |
|---|---|---|
| Geohash | Lat/lng ko string prefix mein encode; same prefix = paas paas | Simple, cell = hash bucket; update = ek set se hata, doosre mein daal. Cell edges pe neighbours bhi dekhne padte hain |
| Quadtree | Dense areas mein cells recursively split | Static points ke liye achha; lagataar move hone wale lakhon objects ke liye tree rebalance mehenga |
| H3 (hexagons) | Uber ka open-source hierarchical hexagon grid | Har hexagon ke 6 neighbours same distance pe; rings (k-ring) se "radius badhao" natural; surge aur demand analytics bhi isi grid pe |

Moving objects ke liye **fixed grid (geohash ya H3) + hash map** sabse practical hai: update O(1), query = "apna cell + neighbours ke sets padho, distance se sort karo". Quadtree ka rebalancing har 4 s lakhon updates pe nahi chahiye.

**Sharding**: city/region ke hisaab se (geo-sharding). Mumbai ka load Pune se alag nodes pe. Badi city ko bhi cells ke ranges mein tod sakte ho (consistent hashing on coarse cell id, [hld-12](#/topic/hld-12)). Query jo shard boundary ke paas ho, do shards ko poochhe (scatter-gather, rare).

**Optimizations**:

- **Adaptive frequency**: idle driver har 4–8 s, on-trip driver har 2–4 s, stationary driver kam.
- **Staleness TTL**: `last_seen` 20–30 s se purana = driver ko matching se bahar (app crash, network gaya).
- **Batching over the stream**: phone offline tha toh points batch mein aate hain; index mein sirf latest, history mein sab.
- **Dead reckoning on the rider's map**: car ko heading + speed se smoothly animate karo, har ping ka wait mat karo.

Neeche ek chhota demo: ~1.1 km ke grid cells (geohash-6 / H3 res 8 ka stand-in), driver update pe cell move, aur nearest search 3×3 block mein. Saath mein dispatch ka "one driver, one trip" CAS (deep dive 4), jahan 8 riders ek hi jagah se ek saath book karte hain:

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

record Cell(long x, long y) {}
record Loc(double lat, double lng) {}

class DriverIndex {
    static final double CELL_DEG = 0.01;   // ~1.1 km cells, a stand-in for geohash-6 / H3 res 8
    private final Map<Cell, Set<String>> cells = new ConcurrentHashMap<>();
    private final Map<String, Loc> lastLoc = new ConcurrentHashMap<>();

    static Cell cellOf(Loc l) {
        return new Cell((long) Math.floor(l.lat() / CELL_DEG), (long) Math.floor(l.lng() / CELL_DEG));
    }

    // Called on every location ping (every few seconds per online driver).
    void update(String driverId, Loc loc) {
        Loc old = lastLoc.put(driverId, loc);
        Cell newCell = cellOf(loc);
        if (old != null && !cellOf(old).equals(newCell)) {
            Set<String> s = cells.get(cellOf(old));
            if (s != null) s.remove(driverId);
        }
        cells.computeIfAbsent(newCell, c -> ConcurrentHashMap.newKeySet()).add(driverId);
    }

    // Look at the rider's cell plus the 8 neighbours, then rank by distance.
    List<String> nearest(Loc rider, int k) {
        Cell c = cellOf(rider);
        List<String> found = new ArrayList<>();
        for (long dx = -1; dx <= 1; dx++)
            for (long dy = -1; dy <= 1; dy++)
                found.addAll(cells.getOrDefault(new Cell(c.x() + dx, c.y() + dy), Set.of()));
        found.sort(Comparator.comparingDouble((String d) -> km(rider, lastLoc.get(d))).thenComparing(d -> d));
        return found.subList(0, Math.min(k, found.size()));
    }

    double km(Loc a, Loc b) {   // equirectangular approximation, fine for a few km
        double x = Math.toRadians(b.lng() - a.lng()) * Math.cos(Math.toRadians((a.lat() + b.lat()) / 2));
        double y = Math.toRadians(b.lat() - a.lat());
        return Math.sqrt(x * x + y * y) * 6371;
    }

    Loc locOf(String driverId) { return lastLoc.get(driverId); }
}

class Dispatcher {
    private final DriverIndex index;
    private final ConcurrentHashMap<String, String> driverToTrip = new ConcurrentHashMap<>();

    Dispatcher(DriverIndex index) { this.index = index; }

    // Try candidates in order; putIfAbsent is the "one driver, one trip" compare-and-set.
    String request(String tripId, Loc pickup) {
        for (String driver : index.nearest(pickup, 10)) {
            if (driverToTrip.putIfAbsent(driver, tripId) == null) return driver;
        }
        return null;
    }

    Map<String, String> assignments() { return driverToTrip; }
}

class Main {
    public static void main(String[] args) throws Exception {
        DriverIndex index = new DriverIndex();
        index.update("d1", new Loc(12.9716, 77.5946));
        index.update("d2", new Loc(12.9760, 77.5990));
        index.update("d3", new Loc(12.9650, 77.5900));
        index.update("d4", new Loc(12.9800, 77.6100));
        index.update("d5", new Loc(13.0500, 77.7000));   // far away, not in the 3x3 block
        index.update("d3", new Loc(12.9705, 77.5935));   // d3 moved closer (maybe a new cell)

        Loc rider = new Loc(12.9720, 77.5950);
        System.out.println("rider cell: " + DriverIndex.cellOf(rider));
        for (String d : index.nearest(rider, 3))
            System.out.printf("  %s  %.2f km%n", d, index.km(rider, index.locOf(d)));

        // 8 riders at the same spot press "Book" at the same moment; only 3 drivers are in the 3x3 block.
        Dispatcher dispatcher = new Dispatcher(index);
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        AtomicInteger matched = new AtomicInteger(), noDriver = new AtomicInteger();
        List<Future<?>> futures = new ArrayList<>();
        for (int i = 1; i <= 8; i++) {
            String tripId = "t" + i;
            futures.add(pool.submit(() -> {
                go.await();
                if (dispatcher.request(tripId, rider) != null) matched.incrementAndGet();
                else noDriver.incrementAndGet();
                return null;
            }));
        }
        go.countDown();
        for (Future<?> f : futures) f.get();
        pool.shutdown();

        Set<String> trips = new HashSet<>(dispatcher.assignments().values());
        System.out.println("matched: " + matched.get() + ", no driver: " + noDriver.get());
        System.out.println("drivers busy: " + new TreeSet<>(dispatcher.assignments().keySet()));
        System.out.println("no trip got two drivers: " + (trips.size() == dispatcher.assignments().size()));
    }
}
```

```output
rider cell: Cell[x=1297, y=7759]
  d1  0.06 km
  d3  0.23 km
  d2  0.62 km
matched: 3, no driver: 5
drivers busy: [d1, d2, d3]
no trip got two drivers: true
```

`d4` sirf ~1.8 km door tha par 3×3 block ke bahar wale cell mein, isliye candidate list mein nahi aaya; real system mein agar block mein kam drivers milein toh ring badhate hain (k-ring 2, 3...). 8 concurrent requests, 3 drivers: exactly 3 matches, aur koi driver do baar assign nahi hua, kyunki `putIfAbsent` ek atomic compare-and-set hai. Production mein yahi check Redis `SET NX` / Lua script ya DB conditional update se hota hai.

### 2. Matching aur dispatch

**Simplest**: request aate hi sabse **paas** (straight-line) available driver ko offer. Dikkat: straight-line distance jhooth bolta hai. Nadi ke us paar 500 m wala driver 15 min door ho sakta hai, flyover ke upar wala U-turn ke baad aayega. Isliye:

- **ETA-based ranking**: geo index se top ~10–20 candidates (cheap filter), phir ETA service se road ETA (routing graph + live traffic), phir sort. Score mein ETA ke alawa driver rating, acceptance rate, vehicle type, driver ka trip end point (going home filter) bhi aa sakte hain.
- **One offer at a time vs broadcast**: broadcast (5 drivers ko ek saath, jo pehle accept kare) fast hai par 4 drivers ka time aur attention waste aur race heavy. Common: **sequential offers** with short timeout (10–15 s), ya chhota parallel batch (2–3).
- **Batch matching**: requests ko 1–2 s window mein jodo aur saare riders × saare drivers ke beech **global assignment** solve karo (total ETA minimize). Greedy "har request ko apna best" do riders ko ek hi best driver ki taraf bhejta hai; batch optimization overall wait kam karta hai. Busy cities mein ye real fayda deta hai.
- **Supply side tricks**: trip khatam hone wale driver ko (1–2 min left) bhi candidate maano ("trip chaining").

```mermaid
sequenceDiagram
    participant R as Rider app
    participant T as Trip service
    participant D as Dispatch
    participant G as Geo index
    participant V as Driver app
    R->>T: POST /trips (idempotency key)
    T->>D: match(tripId, pickup)
    D->>G: candidates near pickup (cell + k-ring)
    G-->>D: 15 drivers
    D->>D: ETA rank, pick best
    D->>G: CAS driver AVAILABLE -> OFFERED(tripId)
    D->>V: OFFER (expires in 15 s)
    V->>T: accept(offerId)
    T->>T: UPDATE trip SET status=ASSIGNED WHERE status=MATCHING
    T-->>R: driver assigned + live location
```

Agar koi driver nahi mila: ring badhao (2 km, 4 km), thodi der retry, phir `NO_DRIVERS_AVAILABLE` aur rider ko batao. Matching ka timeout (jaise 60–90 s) trip state machine ka part hai.

### 3. Trip state machine

Trip ek **explicit state machine** hai; har transition ka ek owner aur ek rule hai. Isse bugs (completed trip cancel ho gaya, cancelled trip start ho gaya) design se hi ruk jaate hain.

```mermaid
stateDiagram-v2
    [*] --> MATCHING: rider requests
    MATCHING --> DRIVER_ASSIGNED: driver accepts
    MATCHING --> NO_DRIVER: timeout
    MATCHING --> CANCELLED: rider cancels
    DRIVER_ASSIGNED --> DRIVER_ARRIVED: driver at pickup
    DRIVER_ASSIGNED --> MATCHING: driver cancels
    DRIVER_ASSIGNED --> CANCELLED: rider cancels
    DRIVER_ARRIVED --> IN_PROGRESS: trip starts
    DRIVER_ARRIVED --> CANCELLED: no-show or cancel
    IN_PROGRESS --> COMPLETED: driver ends trip
    COMPLETED --> [*]
    NO_DRIVER --> [*]
    CANCELLED --> [*]
```

Implementation rules:

- Har transition ek **conditional update**: `UPDATE trips SET status='IN_PROGRESS', version=version+1, started_at=now() WHERE trip_id=? AND status='DRIVER_ARRIVED' AND version=?`. Rows updated = 0 → invalid ya concurrent transition, caller ko 409.
- Har transition ke saath `trip_events` mein ek row (same transaction) → outbox ([hld-19](#/topic/hld-19)) → Kafka `trip-events`. Payment, notifications, analytics, driver earnings sab isi stream se.
- Driver cancel kare `DRIVER_ASSIGNED` mein → trip wapas `MATCHING` (rider ko naya driver), driver ka cancellation count badhe.
- Cancellation fee rules (kitni der baad cancel, kaun cancel) state + timestamps se nikalte hain.
- Client retries idempotent: "start" dobara aaya aur trip already `IN_PROGRESS` hai toh same success response.

### 4. "One driver, one trip": locking aur CAS

Race conditions kahan hain:

1. Do dispatch workers (do alag riders ke liye) same nearest driver chunte hain.
2. Driver ke paas ek offer hai, usi waqt doosra offer bhi chala gaya.
3. Driver accept dabata hai, usi waqt rider cancel karta hai.
4. Network retry se accept do baar aata hai.

Fix: **driver ki availability ek atomic state hai**, aur har change compare-and-set se:

| Approach | Kaise | Pros | Cons |
|---|---|---|---|
| Distributed lock (Redis `SET lock:driver:{id} NX PX 15000`) | Lock lo, kaam karo, chhodo | Simple | Lock holder pause/crash ho aur TTL expire ho toh do owners; fencing token chahiye |
| CAS on driver state | `AVAILABLE → OFFERED(tripId)` sirf agar abhi `AVAILABLE` ho (Redis Lua / `WATCH`, ya in-memory index shard pe single-threaded per driver) | Lock ki zaroorat nahi, state hi lock hai | State ek jagah (driver ka shard) pe honi chahiye |
| DB conditional update | `UPDATE driver_state SET trip_id=? WHERE driver_id=? AND trip_id IS NULL` | Durable, transactional with trip row | DB pe hot path; ~1K/s pe theek hai |

Hum **CAS on driver state** chunte hain: dispatch offer bhejne se pehle driver ko `OFFERED(tripId, offerExpiry)` karta hai; doosra dispatcher ab use `AVAILABLE` nahi paayega. Accept pe trip service ek transaction mein: trip `MATCHING → DRIVER_ASSIGNED` (conditional) aur driver state `OFFERED(tripId) → ON_TRIP(tripId)` (conditional). Rider ne beech mein cancel kar diya tha → trip update 0 rows → accept ko 409, driver wapas `AVAILABLE`. Offer expire hua → sweeper (ya lazy check) `OFFERED → AVAILABLE` agar `tripId` match kare.

Ye exactly wahi pattern hai jo optimistic concurrency mein hota hai: **"jo state maine padhi thi, abhi bhi wahi hai, tabhi badlo."** Version numbers ya expected-state checks ke saath ([hld-17](#/topic/hld-17) idempotency bhi: accept ka `offerId` dobara aaye toh same result).

::: interview
"Do riders ko same driver mil gaya toh?" ka jawab "distributed lock lagaunga" se zyada strong hai: "driver ki state (AVAILABLE/OFFERED/ON_TRIP) single source of truth hai aur har transition compare-and-set hai; trip aur driver dono ke transitions conditional updates hain, toh race mein ek hi jeetega, doosra 409 paake agla candidate try karega."
:::

### 5. ETA aur surge pricing (high level)

**ETA** do jagah use hota hai: matching (kaunsa driver) aur display (rider ko "3 min"). Banta kaise hai:

- **Road graph** (intersections = nodes, roads = edges with travel time). Shortest path ke liye plain Dijkstra city-scale pe slow hai; production routing engines precomputation-heavy algorithms (jaise contraction hierarchies) use karte hain jo milliseconds mein route dete hain.
- **Traffic**: edge weights = historical speed (din, time) + live speeds (on-trip drivers ke GPS pings se, Kafka stream).
- **ML correction**: routing ETA pe ek model jo pickup ki asli mushkil (bade campus, one-way galiyaan) seekhta hai.
- Matching ke liye bahut saare (driver, pickup) pairs ka ETA chahiye: batch API, aur nearby cells ke liye cached approximations.

**Surge pricing**: har chhote area (H3 cell) ke liye har ~minute: demand (requests, app opens) vs supply (available drivers). Ratio zyada → multiplier > 1. Do kaam karta hai: demand thoda kam karta hai aur drivers ko us area mein khinchta hai.

- Calculation stream job pe (Kafka se requests aur driver locations), result `surge:{product}:{cell}` Redis mein.
- Smoothing (ek minute mein 1.0 se 3.0 nahi), neighbouring cells ke saath blend, caps (kai jagah regulations bhi caps lagate hain).
- **Price lock**: fare estimate pe jo multiplier dikha, wahi `fareEstimateId` ke saath lock (TTL), taaki book karte waqt surprise na ho.

### 6. Payment hand-off

Trip service payment khud nahi karta. Payment ek alag domain hai ([hld-d14](#/topic/hld-d14)) apne ledger aur provider integrations ke saath. Hand-off:

1. **Request time**: payment method validate; card ho toh chhota **pre-authorization** (amount hold), taaki trip ke baad charge fail hone ka risk kam ho. UPI/wallet ke liye method-specific flow.
2. **Trip complete**: final fare (actual distance/time, tolls, surge lock) trip row mein, `TripCompleted` event outbox se Kafka.
3. **Payment service** event consume karta hai, **idempotency key = tripId** ke saath charge/capture karta hai (event do baar aaye toh do charge nahi), result `PaymentSucceeded/Failed` event.
4. Fail hua → retries, phir rider ke account pe outstanding balance, agla ride pehle settle. Refund/adjustment (route dispute) = compensating transaction (Saga, [hld-16](#/topic/hld-16)).
5. Driver earnings ledger alag, payouts batch mein (daily/weekly).

Trip flow kabhi payment ke liye block nahi hota: rider gaadi se utar chuka hai, receipt "processing" dikha sakti hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Live location store | Durable DB per ping | In-memory geo index (sharded) + Kafka stream | **In-memory**: 750K overwrites/s, data stale in seconds; rebuilds itself from the next pings |
| Geo index | Quadtree | Fixed grid (geohash / H3) + hash sets | **Grid**: O(1) updates for moving objects, easy neighbour rings; H3 for uniform neighbours |
| Driver selection | Nearest straight-line | ETA-based on top-K candidates | **ETA-based**: roads, rivers, one-ways make distance misleading |
| Offers | Broadcast to many drivers | Sequential (or small batch) with timeout | **Sequential/small batch**: fewer races, less driver spam; batch matching in dense cities |
| Double assignment | Distributed lock with TTL | CAS on driver state + conditional trip update | **CAS**: state is the lock, no lock-expiry edge cases |
| Trip store | NoSQL | Sharded SQL with conditional updates | **SQL**: low write volume, needs transactions across trip + driver state |
| Payment | Synchronous inside trip completion | Async event with idempotency key | **Async**: trip flow never blocks on providers; retries safe with tripId key |

## Failures, bottlenecks and scaling

**What breaks at 10×** (30M drivers online, ~7.5M location updates/s): more region shards, split big cities into sub-regions, reduce update frequency for idle drivers, edge processing at the connection gateway (drop pings that moved < 10 m).

**Hot spots**: airport, stadium after a match, railway station. Thousands of riders aur drivers ek cell mein. Fix: hot cell ko finer resolution pe split karo, airport ke liye **queue-based dispatch** (FIFO driver queue, jaise real airports pe hota hai), batch matching.

**Failure scenarios**:

| Failure | Impact | Recovery |
|---|---|---|
| Geo index shard crash | Us region mein matching ruk gaya | Standby replica / Redis snapshot se warm start; drivers ke agle pings 4–8 s mein index bhar dete hain |
| Connection gateway node down | Uske drivers disconnected | App reconnects to another node (LB), resumes stream; offers in flight time out and go to the next driver |
| Driver app offline mid-trip | Location gap | Trip continues; app buffers points and uploads later; fare from buffered route or estimate |
| ETA service slow | Matching slow | Timeout + fallback to straight-line distance ranking |
| Trips DB primary failover | Requests fail for seconds | Client retries with idempotency keys; in-flight trips continue in apps |
| Kafka lag | Surge / history late | Surge uses last good value; matching does not depend on Kafka |
| Payment provider down | Charges delayed | Trip completes anyway; payment retries async; outstanding balance |

**Monitoring**: location ingest lag (ping ts vs index update), match rate aur time-to-match p50/p99 per city, offer acceptance rate, cancellation rates, ETA error (predicted vs actual pickup time), double-assignment counter (should be zero, alert on any), trip state transition errors (409 spikes), surge per city.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: scale, products, update interval, upfront pricing, payment in/out of scope |
| 5–9 | Estimates: 750K location writes/s (the key number), ~1K trip requests/s, 1M nearby reads/s, index fits in RAM |
| 9–13 | APIs: driver stream (location, offers), fare estimate, create trip with idempotency key, accept |
| 13–17 | Data model: live state in memory, trips SQL, trip events, location history, fare quotes |
| 17–24 | High-level: gateway, location service, geo index, trip service, dispatch, ETA, pricing, payment via events |
| 24–38 | Deep dives: geo index for moving objects, ETA-based dispatch with offers, trip state machine, one driver one trip (CAS) |
| 38–43 | Hot spots, failures, monitoring |
| 43–45 | Recap |

**L4 answer must cover**: in-memory location store with a grid/geohash index, nearby search via cell + neighbours, trip service with statuses, offer/accept flow with timeout, preventing double assignment, payment as a separate service.

**L5 signals**: estimates driving the in-memory decision, geo-sharding and H3 vs quadtree reasoning for moving objects, ETA-based and batch matching, explicit state machine with conditional updates and outbox events, CAS on driver state vs lock-with-TTL pitfalls, price lock via fare quote, hot-cell handling (airport queues), fallbacks for ETA.

**Common follow-ups**:

- *"Driver accept dabata hai aur rider usi waqt cancel karta hai?"* Dono conditional updates hain trip row pe; jo pehle commit hua woh jeeta. Accept haara toh driver ko "trip cancelled" aur state `AVAILABLE`.
- *"Rider ko driver ki live location kaise milti hai?"* Driver ke pings Kafka/location service se trip ke rider ki connection pe push (WebSocket), ~2–4 s interval, client-side smoothing.
- *"Location data se privacy?"* Nearby cars map pe approximate positions; precise location sirf assigned trip ke liye; history retention limits.
- *"Multi-region failure?"* Live data region-local hai (city ek region mein); trips DB cross-region replicated; region down ho toh city ko doosre region pe shift karo, drivers ke pings index rebuild kar denge.
- *"Shared rides?"* Matching ek routing optimization ban jaata hai (detour limits, capacity); trip ke andar multiple riders ke legs. Batch matching ka extension.

## Quick recap

- Asli load **driver location updates** hain (~750K/s); unhe in-memory geo index mein rakho, DB mein nahi. Kafka stream surge, history, tracking ke liye.
- Moving objects ke liye **fixed grid** (geohash / H3) + hash sets: O(1) update, cell + neighbours query; geo-sharding by city/region.
- Dispatch: geo filter → ETA rank (road + traffic) → offer with timeout; batch matching for dense areas.
- Trip = **state machine**; har transition conditional update + event (outbox).
- **One driver, one trip**: driver state CAS (`AVAILABLE → OFFERED → ON_TRIP`) aur trip conditional update; locks-with-TTL ke edge cases se bacho.
- Surge: per cell supply/demand, smoothed, price locked on fare estimate.
- Payment: async `TripCompleted` event, idempotency key = tripId, pre-auth at request time.

::: card
@q Uber design mein sabse bada load kya hai aur use kaise handle karte ho?
@a Driver location updates: ~30 lakh online drivers har 4 s = ~750K writes/s, aur har write pichhla overwrite karta hai. Isliye DB nahi, in-memory geo index (geohash/H3 cells → driver sets), region-wise sharded. Updates Kafka pe bhi jaate hain surge, route history aur live tracking ke liye. Node crash pe agle pings se index 4–8 s mein wapas bhar jaata hai.
:::

::: card
@q Moving drivers ke liye quadtree ke bajaye fixed grid kyun?
@a Quadtree static points ke liye achha hai; lakhon objects har 4 s move karein toh node splits/merges aur rebalancing mehenge. Fixed grid (geohash, H3) mein update O(1): purane cell ke set se hatao, naye mein daalo. Query = apna cell + neighbours (k-ring), phir distance/ETA se sort.
:::

::: card
@q H3 hexagons ka fayda kya hai?
@a Har hexagon ke 6 neighbours same distance pe hote hain (square grid mein diagonal neighbours door hote hain), toh "radius badhao" k-rings se uniform hota hai. Hierarchical hai (resolutions), aur surge, demand forecasting jaise analytics bhi same cells pe ho jaate hain. Uber ne ise open-source kiya.
:::

::: card
@q Matching ke liye straight-line distance kyun kaafi nahi?
@a Roads, nadi, flyovers, one-ways: 500 m door driver 15 min door ho sakta hai. Geo index se top 10–20 candidates sasta filter hai, phir ETA service (road graph + live traffic) se rank karo. Score mein rating, acceptance rate, vehicle type bhi.
:::

::: card
@q Ek driver do trips pe assign na ho, ye kaise ensure karte ho?
@a Driver state (AVAILABLE/OFFERED/ON_TRIP) single source of truth, aur har change compare-and-set: offer se pehle AVAILABLE → OFFERED(tripId) sirf agar abhi AVAILABLE ho. Accept pe trip MATCHING → ASSIGNED aur driver OFFERED → ON_TRIP dono conditional. Race haarne wala 409 paake agla candidate try karta hai.
:::

::: card
@q Distributed lock with TTL ka kya risk hai driver assignment mein?
@a Lock holder GC pause ya network delay mein atka aur TTL expire ho gaya, toh doosra process lock le leta hai: do owners. Bina fencing token ke purana holder bhi likh dega. Isliye state-based CAS / conditional updates better hain: state khud lock hai, expiry ka edge case nahi.
:::

::: card
@q Trip state machine kaise implement karte ho?
@a Explicit states (MATCHING, DRIVER_ASSIGNED, DRIVER_ARRIVED, IN_PROGRESS, COMPLETED, CANCELLED, NO_DRIVER) aur allowed transitions. Har transition conditional update: WHERE status = expected (aur version). Same transaction mein trip_events row (outbox) jo Kafka pe jaata hai. Invalid transition = 0 rows = 409; retries idempotent.
:::

::: card
@q Surge pricing high level pe kaise kaam karta hai?
@a Har chhote area (H3 cell) ke liye har minute demand (requests, app opens) vs supply (available drivers) ka ratio; zyada demand pe multiplier > 1. Stream job compute karke Redis mein rakhta hai; smoothing, neighbour blending aur caps. Fare estimate pe multiplier lock hota hai (quote id + TTL) taaki rider ko surprise na ho.
:::

::: card
@q Trip complete hone ke baad payment kaise hota hai?
@a Trip service final fare likh ke TripCompleted event outbox se Kafka pe bhejta hai. Payment service idempotency key = tripId ke saath charge/capture karta hai, taaki duplicate event pe double charge na ho. Request time pe pre-auth risk kam karta hai. Failure pe retries aur outstanding balance; refunds compensating transactions.
:::

::: card
@q Airport jaise hot spot ko kaise handle karte ho?
@a Ek cell mein hazaaron drivers aur riders: cell ko finer resolution pe split, airport ke liye FIFO driver queue (jo pehle aaya pehle trip), aur batch matching. Geo shard pe load spread karne ke liye hot region ko apna shard bhi de sakte ho.
:::

::: card
@q Driver ka phone offline ho jaaye toh?
@a Last_seen TTL (20–30 s) ke baad driver matching se bahar. Trip ke beech offline hua toh trip chalta rehta hai, app points buffer karke baad mein upload karta hai, fare buffered route ya estimate se. Reconnect pe stream resume aur state sync.
:::

::: quiz
@q 30 lakh online drivers har 4 second location bhejte hain. Peak write rate kitna hai?
@options
- ~7,500/s
- ~75,000/s
- ~750,000/s
- ~7.5 crore/s
@answer 3
@explain 3 × 10^6 / 4 s = 7.5 × 10^5 ≈ 750K updates/s. Ye number in-memory index aur geo-sharding ki wajah hai.
:::

::: quiz
@q Live driver locations ke liye sabse suitable storage kya hai?
@options
- Har ping ek naya row relational DB mein
- In-memory geo index sharded by region, plus a Kafka stream for consumers
- Object storage
- Sirf driver app ke andar
@answer 2
@explain Location har kuch second mein overwrite hoti hai aur sirf latest chahiye. RAM mein grid index fast update aur query deta hai; stream baaki consumers (surge, history) ke liye.
:::

::: quiz
@q Grid-based nearby search mein sirf rider ka apna cell dekhna kyun galat hai?
@options
- Cell bahut bada hota hai
- Rider cell ke edge pe ho toh sabse paas ka driver neighbour cell mein ho sakta hai
- Cells sorted nahi hote
- Neighbour cells hamesha khaali hote hain
@answer 2
@explain Cell boundary ke paas closest driver bagal wale cell mein ho sakta hai. Isliye apna cell + neighbours (k-ring) dekho, phir distance/ETA se sort.
:::

::: quiz
@q Do dispatch workers ek saath same driver ko alag riders ke liye chunte hain. Best protection?
@options
- Driver app khud decide kare
- Driver state pe compare-and-set: AVAILABLE se OFFERED tabhi jab abhi AVAILABLE ho
- Har request ke beech 1 second sleep
- Ek hi dispatch worker poori duniya ke liye
@answer 2
@explain CAS se sirf ek transition succeed hota hai; doosra worker fail dekh ke agla candidate le leta hai. Global single worker scale nahi karta.
:::

::: quiz
@q Trip DRIVER_ARRIVED state mein hai aur driver "complete" bhejta hai (start skip karke). Conditional update kya karega?
@options
- Trip complete kar dega
- 0 rows update honge kyunki expected status IN_PROGRESS nahi hai; 409 return
- Trip ko MATCHING mein bhej dega
- Rider ko refund de dega
@answer 2
@explain Har transition expected current state check karta hai. Invalid transition apply hi nahi hota, isse state machine ke bugs design se rukte hain.
:::

::: quiz
@q Rider ne fare estimate pe 1.2x surge dekha, booking tak surge 1.8x ho gaya. Kya charge hona chahiye?
@options
- 1.8x, latest surge
- 1.2x, kyunki fareEstimateId price ko TTL ke andar lock karta hai
- 1.0x, surge hamesha ignore
- Random
@answer 2
@explain Upfront pricing mein quote id us waqt ka price lock karta hai (kuch minute ke liye). Expire hone pe naya estimate lena padta hai.
:::

::: quiz
@q TripCompleted event Kafka se do baar deliver hua. Double charge kaise rukega?
@options
- Kafka exactly-once hai, aisa hoga hi nahi
- Payment service tripId ko idempotency key ki tarah use karta hai
- Rider khud refund maange
- Trip service event bhejna band kare
@answer 2
@explain At-least-once delivery mein duplicates normal hain. Charge ka idempotency key tripId hai, toh doosri baar same result milta hai, naya charge nahi.
:::
