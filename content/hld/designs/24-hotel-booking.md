# Design: Hotel Booking

Goa, New Year's Eve. Ek hotel mein 3 Deluxe rooms bache hain aur 12 log ek saath 30 Dec se 1 Jan ka room book kar rahe hain. Kisi ko 31 Dec ka room mil jaaye par 30 ka nahi, ya 4 logon ko 3 rooms bech diye jaayein, toh check-in desk pe jhagda pakka. Hotel booking (Booking.com, MakeMyTrip, Airbnb, Agoda) ek classic HLD problem hai jahan **search bahut zyada aur booking bahut kam** hoti hai, par booking ka har write bilkul sahi hona chahiye.

BookMyShow wale design ([hld-d10](#/topic/hld-d10)) mein ek show ki ek seat book hoti thi. Yahan twist hai **date ranges**: ek booking kai nights ki hoti hai, aur saari nights ek saath milni chahiye ya ek bhi nahi. Iske saath search (location + dates + filters), payment holds aur overbooking policy.

## Problem and scope

Users ek city/area aur dates daal ke hotels search karte hain, filters lagaate hain (price, stars, amenities), ek hotel ka room type aur rate plan chunte hain, aur book karte hain. Hotels (ya unke channel managers) rooms, prices aur availability update karte hain.

Clarifying questions aur assumptions:

- **Hotels (room types) ya Airbnb jaise unique listings?** Hotels with room types (Deluxe, Suite). Airbnb ek listing = ek "room type with 1 room" ka special case hai.
- **Room-level ya room-type-level booking?** Room type level; physical room number check-in pe assign hota hai.
- **Payment?** Dono: "pay now" (prepaid, refundable/non-refundable) aur "pay at hotel" (card guarantee).
- **Inventory ka owner?** Hotels apna inventory kai OTAs pe bechte hain; channel manager se sync. Hum ek OTA hain jiske paas allotted inventory aata hai.
- **Overbooking?** Hotel ki policy pe, configurable per room type.
- **Scale?** ~5 lakh properties, ~1 crore DAU searches, ~5 lakh bookings/day.

## Requirements

### Functional

- Search by location (city, area, map bounds, "near me") + check-in/check-out + guests + filters (price, rating, amenities, free cancellation), sorted by relevance/price.
- Hotel detail page: room types, rate plans, live availability and total price for the stay.
- Book: hold inventory → payment/guarantee → confirm; cancellation per policy.
- Hotel/extranet: update room counts, prices, close-outs (stop sell), min-stay rules.
- My bookings, confirmation email/voucher.

### Non-functional

| Property | Target | Note |
|---|---|---|
| Search latency | p99 < 500 ms–1 s | Bahut zyada traffic, mostly anonymous |
| Booking correctness | Zero double-sell beyond the configured overbooking limit | Strong consistency on inventory |
| Booking latency | p99 < 2 s (payment excluded) | |
| Availability | Search 99.99%, booking 99.95% | Search degraded (stale) chal sakta hai, booking galat nahi |
| Consistency | Search pe eventual (stale availability chalega), booking pe strong | Final check hamesha source of truth pe |
| Scale | ~600 search QPS avg, ~3–5K peak; ~6 bookings/s avg, ~50 peak | Look-to-book ratio ~1000:1 |

### Out of scope

- Reviews system, recommendations/ranking ML internals.
- Flights, packages, loyalty points.
- Hotel-side PMS (property management) integration details; channel manager protocol details.
- Dynamic pricing algorithms (sirf price store aur serve karenge).

## Back-of-the-envelope estimates

| Quantity | Math | Result (approx) |
|---|---|---|
| Properties | assume | 5 lakh |
| Room types | 5 lakh × ~5 | 25 lakh |
| Inventory rows | 25 lakh room types × 365 days | **~9 crore rows** |
| Inventory row size | ids + date + total + booked + held + version + price ≈ 60 B (+ index overhead) | ~9 crore × ~100 B ≈ **~10 GB** (fits in one DB, shard for write isolation and growth) |
| Searches/day | 1 crore users × 5 searches | 5 crore/day → **~600 QPS avg**, peak ~5× → **~3K QPS** |
| Hotel detail views | ~3 per search session | ~1,500 QPS avg |
| Bookings/day | assume | 5 lakh → **~6/s avg**, peak (sale/holiday) ~50/s |
| Booking storage | 5 lakh × 365 × ~2 KB | ~365 GB/year |
| Availability updates from hotels | 25 lakh room types × ~10 updates/day | ~300/s, bursty (channel managers push in batches) |
| Search index | 5 lakh hotels × ~5 KB doc | ~2.5 GB, Elasticsearch me easily fits, replicas for QPS |

::: tip
Do key observations: (1) **read:write bahut skewed** hai (search 1000× bookings), toh search ko cache aur denormalized index se serve karo aur booking path ko ek strongly consistent DB pe. (2) Inventory data chhota hai (~10 GB). Problem size nahi, **concurrency on hot dates** hai (New Year, long weekends, events).
:::

## API design

```http
GET /v1/search?lat=15.55&lng=73.75&radiusKm=10&checkIn=2026-12-30&checkOut=2027-01-01&guests=2&rooms=1&minPrice=3000&maxPrice=12000&amenities=pool,wifi&sort=recommended&cursor=eyJvZmYiOjIwfQ
```

```json
{
  "results": [
    {"hotelId": "h_8812", "name": "Sea Breeze Resort", "stars": 4, "rating": 8.6,
     "location": {"lat": 15.552, "lng": 73.751}, "fromPricePerNight": 780000, "currency": "INR",
     "freeCancellation": true, "lowAvailability": true}
  ],
  "nextCursor": "eyJvZmYiOjQwfQ"
}
```

Prices paise mein integer. Search results mein availability/price "indicative" hai (cached).

```http
GET /v1/hotels/h_8812/availability?checkIn=2026-12-30&checkOut=2027-01-01&guests=2
```

```json
{
  "roomTypes": [
    {"roomTypeId": "rt_deluxe", "available": 3,
     "ratePlans": [
       {"ratePlanId": "rp_flex", "cancellation": "free until 2026-12-28", "totalPrice": 1690000, "nightly": [820000, 870000]},
       {"ratePlanId": "rp_nonref", "cancellation": "non-refundable", "totalPrice": 1520000, "nightly": [740000, 780000]}
     ]}
  ]
}
```

Yeh live inventory DB (ya bahut fresh cache) se aata hai.

```http
POST /v1/bookings
Idempotency-Key: 6f1c2e0a-91b7-4c55-a1f4-2b7e8d1c9a10
```

```json
{"hotelId": "h_8812", "roomTypeId": "rt_deluxe", "ratePlanId": "rp_flex",
 "checkIn": "2026-12-30", "checkOut": "2027-01-01", "rooms": 1,
 "guest": {"name": "R. Sharma", "email": "r@example.com"}, "quotedTotal": 1690000}
```

Response `201`:

```json
{"bookingId": "bk_5T9W2Q", "status": "HELD", "holdExpiresAt": "2026-12-11T19:10:00Z",
 "payment": {"redirectUrl": "https://pg.example/pay/tx_77aa"}}
```

Errors: `409 SOLD_OUT` (kisi ek night pe jagah nahi), `409 PRICE_CHANGED` (quotedTotal match nahi), `422 MIN_STAY_NOT_MET`.

```http
POST /v1/bookings/{bookingId}/cancel
PUT  /v1/extranet/hotels/{hotelId}/inventory      (hotel/channel manager: counts, prices, stop-sell per date range)
```

## Data model

```sql
CREATE TABLE room_inventory (
  hotel_id      BIGINT  NOT NULL,
  room_type_id  BIGINT  NOT NULL,
  stay_date     DATE    NOT NULL,
  total_rooms   INT     NOT NULL,           -- sellable rooms for this night
  booked        INT     NOT NULL DEFAULT 0, -- confirmed + held
  overbook_pct  INT     NOT NULL DEFAULT 0, -- e.g. 5 means sell up to 105%
  stop_sell     BOOLEAN NOT NULL DEFAULT FALSE,
  price_paise   BIGINT  NOT NULL,           -- base price for the night (rate plans adjust it)
  version       BIGINT  NOT NULL DEFAULT 0,
  PRIMARY KEY (hotel_id, room_type_id, stay_date),
  CHECK (booked >= 0)
);
```

| Table | Key columns | Notes |
|---|---|---|
| `hotels` | hotel_id, name, lat, lng, geohash, city_id, stars, amenities, policies | Source for the search index |
| `room_types` | room_type_id, hotel_id, name, max_occupancy, bed type, photos | |
| `rate_plans` | rate_plan_id, room_type_id, meal plan, cancellation policy, price rule (e.g. -10% non-ref) | |
| `room_inventory` | (hotel_id, room_type_id, stay_date) → total, booked, version, price | **Source of truth** for availability |
| `bookings` | booking_id, user_id, hotel_id, room_type_id, rate_plan_id, check_in, check_out, rooms, status, total_paise, hold_expires_at, idempotency_key UNIQUE | Status: HELD → CONFIRMED → CHECKED_IN → COMPLETED / CANCELLED / EXPIRED |
| `booking_nights` | booking_id, stay_date, price_paise | Per-night price breakup (refunds, invoices) |
| `payments` | payment_id, booking_id, amount, status, pg_ref | |

**DB choice**: Postgres/MySQL. Booking ek multi-row transaction hai (har night ek row) jisme conditional checks chahiye: ACID transactions yahan natural hain. **Shard key = hotel_id**: ek booking ki saari nights aur us hotel ke saare room types ek shard pe, toh booking transaction kabhi cross-shard nahi hoti. Bookings table user ke "my trips" ke liye `user_id` index (ya alag user-sharded copy via events).

**Kyun per room-type per date, per physical room nahi?** Agar har physical room (Room 101, 102...) ka calendar rakho toh booking time pe "kaunsa room free hai poori stay ke liye" dhoondhna padega aur fragmentation hoga (101 pe 30 Dec free, 102 pe 31 Dec free, par koi ek room dono nights nahi). Room-type counts ke saath booking simple counter ka kaam hai, aur hotel check-in pe actual room assign karta hai (unke PMS mein). Airbnb jaisi unique listing = `total_rooms = 1`.

## High-level design

```mermaid
flowchart LR
    U["Users (web, app)"] --> GW["API gateway"]
    GW --> S["Search service"]
    GW --> A["Availability service"]
    GW --> B["Booking service"]
    S --> ES[("Elasticsearch (hotels, geo, filters)")]
    S --> AC[("Availability cache (Redis)")]
    A --> INV[("Inventory DB (sharded by hotel_id)")]
    B --> INV
    B --> PAY["Payment service"]
    H["Hotels / channel managers"] --> EX["Extranet / inventory API"]
    EX --> INV
    INV -->|"CDC events"| K["Kafka"]
    K --> AC
    K --> ESI["Index updater"]
    ESI --> ES
    K --> N["Notifications, vouchers"]
```

### Read path (search)

1. User search bhejta hai. Search service Elasticsearch se **candidates** laata hai: geo filter (radius/bounding box), static filters (stars, amenities), text (area name). Sirf "hotel ki properties" yahan, live availability nahi.
2. Top ~200–500 candidates ke liye **availability cache** (Redis) se batch lookup: har hotel ke liye un dates pe "min available rooms" aur "lowest total price". Jo sold out hain unhe hata do.
3. Rank (relevance, price, conversion signals) aur paginate karke return.
4. Hotel detail page pe availability service **live** inventory DB (ya read replica with tiny lag) se exact counts aur prices dikhati hai.

### Write path (booking)

1. `POST /bookings` with Idempotency-Key. Booking service idempotency check karta hai.
2. Price recompute; `quotedTotal` se match nahi toh `409 PRICE_CHANGED`.
3. Ek DB transaction (hotel shard pe): saari nights ke inventory rows conditionally update (`booked + rooms <= limit`), booking row `HELD` with `hold_expires_at = now + 15 min`, outbox event. Koi ek night fail → rollback → `409 SOLD_OUT`.
4. Payment (prepaid) ya card guarantee (pay at hotel). Success → booking `CONFIRMED`, voucher email.
5. Hold expire (payment nahi hua) → sweeper booking `EXPIRED` aur nights release karta hai.
6. CDC/outbox se inventory change Kafka pe → availability cache aur search index update.

## Deep dives

### 1. Availability model: room type per date

Har (hotel, room type, date) ek row: `total_rooms`, `booked`, `stop_sell`, price. Availability for a night = `limit - booked` jahan `limit = floor(total_rooms × (1 + overbook_pct/100))`. Stay `[checkIn, checkOut)` half-open interval hai: check-out ki date ki night count nahi hoti (30 Dec → 1 Jan = 2 nights: 30 aur 31).

**Stay available hai** = har night ka availability ≥ requested rooms, aur koi night `stop_sell` nahi, aur rate plan ke rules (min stay, closed to arrival) pass. Stay ka availability = **minimum** over nights.

**Kitne aage tak rows?** Typically 365–500 din. Ek daily job naye din ki rows banata hai (hotel ki default room count se). Hotel "Deluxe ke 2 rooms renovation mein hain 5–10 Jan" bole toh un dates ka `total_rooms` kam: agar `booked > total` ho jaaye (pehle se zyada bik chuke), toh woh overbooked state hai jise hotel/ops handle karte hain (walk/upgrade), system nayi bookings band kar deta hai.

**Rate plans aur price**: price per night base row pe; rate plan uspe rule lagata hai (non-refundable -10%, breakfast +Rs 800). Total = sum of nightly prices, booking ke waqt `booking_nights` mein snapshot, taaki baad mein price badle toh invoice na badle.

### 2. Reservation with date ranges and concurrency

Problem: 3 rooms, 12 concurrent requests 30 Dec–1 Jan. Har request ko 2 rows (30, 31) update karni hain, **atomically**: dono nights ya kuch nahi.

**Option A: conditional UPDATE per night (pessimistic via row locks).**

```sql
BEGIN;
UPDATE room_inventory
SET booked = booked + :rooms, version = version + 1
WHERE hotel_id = :h AND room_type_id = :rt
  AND stay_date >= :checkIn AND stay_date < :checkOut
  AND stop_sell = FALSE
  AND booked + :rooms <= FLOOR(total_rooms * (100 + overbook_pct) / 100);
-- app checks: rows affected == number of nights, else ROLLBACK (some night is full)
INSERT INTO bookings (...) VALUES (... 'HELD' ...);
COMMIT;
```

Ek statement saari nights pe chalta hai aur rows **date order** mein lock hoti hain (index order), toh concurrent bookings deadlock nahi karti. Rows affected 2 se kam = kisi night pe jagah nahi → rollback. Yeh simple aur correct hai; DB ke row locks race resolve karte hain.

**Option B: optimistic locking with version.**

```sql
SELECT stay_date, total_rooms, booked, version FROM room_inventory
WHERE hotel_id = :h AND room_type_id = :rt AND stay_date >= :checkIn AND stay_date < :checkOut;
-- app checks availability, then for each night:
UPDATE room_inventory SET booked = booked + :rooms, version = version + 1
WHERE hotel_id = :h AND room_type_id = :rt AND stay_date = :d AND version = :readVersion;
-- any update affects 0 rows -> someone changed it -> ROLLBACK and retry (with backoff, max N times)
```

Low contention (zyada tar dates, zyada tar hotels) pe optimistic badhiya hai: read pe koi lock nahi, conflict rare. High contention (New Year, 3 rooms, 12 log) pe retries ka toofan. JPA mein yeh `@Version` field se free milta hai (details [spring-10](#/topic/spring-10) mein).

**Option C: `SELECT ... FOR UPDATE`** saari nights pe (date order mein), app mein check, phir update. Pessimistic, explicit, par lock zyada der pakda rehta hai.

**Hamara choice**: Option A (single conditional update + rows-affected check) as default. Yeh optimistic ki tarah ek round trip hai par retries nahi chahiye, aur pessimistic ki tarah correct hai. Saath mein **`CHECK (booked >= 0)`** jaisa constraint safety net. Optimistic `version` column phir bhi rakho: extranet updates (hotel ne count badla) aur bookings ke beech lost-update se bachne ke liye.

Neeche in-memory model: per room type ek lock, saari nights pe pehle check, phir apply (all-or-nothing), concurrent racers, aur overbooking limit:

```java run
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// One row of the inventory table: (hotel, room type, date).
class NightRow {
    final int total;
    int booked;
    long version;                       // bumped on every change, like an optimistic-lock column
    NightRow(int total) { this.total = total; }
}

class RoomTypeInventory {
    private final TreeMap<LocalDate, NightRow> nights = new TreeMap<>();
    private final double overbookPct;   // e.g. 0.10 = sell up to 110% of rooms

    RoomTypeInventory(LocalDate from, LocalDate to, int rooms, double overbookPct) {
        for (LocalDate d = from; d.isBefore(to); d = d.plusDays(1)) nights.put(d, new NightRow(rooms));
        this.overbookPct = overbookPct;
    }

    private int limit(NightRow r) { return (int) Math.floor(r.total * (1 + overbookPct)); }

    // All-or-nothing: every night in [checkIn, checkOut) must have room, else nothing changes.
    synchronized boolean reserve(LocalDate checkIn, LocalDate checkOut, int rooms) {
        if (!checkIn.isBefore(checkOut)) throw new IllegalArgumentException("empty stay");
        SortedMap<LocalDate, NightRow> stay = nights.subMap(checkIn, checkOut);
        long expectedNights = checkIn.datesUntil(checkOut).count();
        if (stay.size() != expectedNights) return false;        // dates outside the sellable window
        for (NightRow r : stay.values()) {
            if (r.booked + rooms > limit(r)) return false;      // check phase
        }
        for (NightRow r : stay.values()) {                      // apply phase
            r.booked += rooms;
            r.version++;
        }
        return true;
    }

    synchronized void cancel(LocalDate checkIn, LocalDate checkOut, int rooms) {
        for (NightRow r : nights.subMap(checkIn, checkOut).values()) {
            r.booked -= rooms;
            r.version++;
        }
    }

    synchronized String snapshot() {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<LocalDate, NightRow> e : nights.entrySet()) {
            NightRow r = e.getValue();
            sb.append(String.format("  %s booked %d/%d (v%d)%n", e.getKey(), r.booked, r.total, r.version));
        }
        return sb.toString();
    }
}

class Main {
    public static void main(String[] args) throws Exception {
        LocalDate d20 = LocalDate.of(2026, 12, 20);
        RoomTypeInventory deluxe = new RoomTypeInventory(d20, d20.plusDays(4), 3, 0.0);

        // 12 guests race for the same 2-night stay (Dec 20 -> Dec 22). Only 3 rooms exist.
        ExecutorService pool = Executors.newFixedThreadPool(8);
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        List<Future<?>> fs = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            fs.add(pool.submit(() -> {
                if (deluxe.reserve(d20, d20.plusDays(2), 1)) ok.incrementAndGet();
                else rejected.incrementAndGet();
            }));
        }
        for (Future<?> f : fs) f.get();
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("confirmed: " + ok.get() + ", rejected: " + rejected.get());

        // Dec 21 -> Dec 23 fails because Dec 21 is full; Dec 22 must stay untouched.
        System.out.println("Dec 21-23 x1: " + deluxe.reserve(d20.plusDays(1), d20.plusDays(3), 1));
        System.out.println("Dec 22-24 x2: " + deluxe.reserve(d20.plusDays(2), d20.plusDays(4), 2));
        System.out.println("Dec 23-26 x1: " + deluxe.reserve(d20.plusDays(3), d20.plusDays(6), 1));
        System.out.print(deluxe.snapshot());

        deluxe.cancel(d20, d20.plusDays(2), 1);
        System.out.println("after one cancel, Dec 20-22 x1: " + deluxe.reserve(d20, d20.plusDays(2), 1));

        // With a 10% overbooking policy, 10 rooms can be sold 11 times.
        RoomTypeInventory standard = new RoomTypeInventory(d20, d20.plusDays(1), 10, 0.10);
        int sold = 0;
        while (standard.reserve(d20, d20.plusDays(1), 1)) sold++;
        System.out.println("standard rooms sold with 10% overbooking: " + sold);
    }
}
```

```output
confirmed: 3, rejected: 9
Dec 21-23 x1: false
Dec 22-24 x2: true
Dec 23-26 x1: false
  2026-12-20 booked 3/3 (v3)
  2026-12-21 booked 3/3 (v3)
  2026-12-22 booked 2/3 (v1)
  2026-12-23 booked 2/3 (v1)
after one cancel, Dec 20-22 x1: true
standard rooms sold with 10% overbooking: 11
```

12 racers mein se exactly 3 jeete. `Dec 21–23` fail hua kyunki 21 full tha, aur dhyaan do 22 ka count `0` se `2` sirf agli successful booking ne kiya: failed booking ne koi partial change nahi chhoda. `Dec 23–26` fail hua kyunki 24, 25 ki rows exist hi nahi (sellable window ke bahar). Overbooking 10% pe 10 rooms 11 baar bikte hain.

::: warn
Ek common galti: har night ko alag transaction mein book karna ("pehle 30 book karo, phir 31"). 31 fail hua toh 30 ka room bik chuka aur ab compensation chahiye, aur beech mein koi aur 30 ka last room miss kar gaya. Nights hamesha **ek transaction** mein, aur isliye shard key `hotel_id` taaki woh transaction single-shard rahe.
:::

### 3. Overbooking policy

Hotels jaan boojh ke overbook karte hain: historically ~5–10% bookings no-show ya last-minute cancel hoti hain. Khaali room = permanently lost revenue (aaj ki night kal nahi bik sakti). Isliye:

- `overbook_pct` per room type per date (hotel ya revenue manager set kare), ya OTA ka allotment hi limited ho.
- Limit = `floor(total × (1 + pct))`. Code mein yeh check same conditional update mein hai, toh policy bhi atomic enforce hoti hai.
- Free-cancellation rate plans pe overbook zyada safe (cancel zyada hote hain), non-refundable pe kam.
- Agar sab aa gaye: hotel "walks" the guest (paas ke equal/better hotel mein free stay + transport) ya upgrade. Yeh business process hai, system ka kaam sirf limit enforce karna aur ops ko alert karna (`booked > total` for tomorrow).
- **Airbnb-style single listing pe overbooking 0**: ek hi ghar hai.

::: interview
Interviewer jaan boojh ke poochh sakta hai "overbooking allow karna chahiye?" Achha jawab: yeh business decision hai, system ko configurable hona chahiye. Design mein limit ko inventory row pe rakho aur wahi atomic check use karo, taaki "kitna overbook" policy badalne pe code na badle.
:::

### 4. Search: geo + dates + filters with cached availability

Search ko teen tarah ka data chahiye: **static** (location, stars, amenities, photos: kabhi kabhi badalta hai), **semi-dynamic** (rating, popularity), aur **dynamic** (availability aur price per date: har booking pe badalta hai). Inko ek hi store mein rakhna galat hoga.

**Elasticsearch for static + geo.** Har hotel ek document: `geo_point` location (geo-distance/bounding box queries), stars, amenities (keyword), city, area name (text), rating, popularity. ES geo queries internally geohash/BKD trees jaise structures use karti hain ([hld-24](#/topic/hld-24), [hld-25](#/topic/hld-25)). Map view ke liye bounding-box query.

**Availability cache for dates.** Har (hotel, date) ke liye ek compact entry: `minAvailableAcrossRoomTypes`, `lowestPrice`. Redis mein hash per hotel: `avail:h_8812` → `{2026-12-30: "3|780000", 2026-12-31: "1|820000", ...}`. Search ke liye stay ka availability = nights ka min, price = sum. CDC/outbox events se update (seconds ki staleness).

**Do-phase query:**

1. ES: "10 km ke andar, 4+ stars, pool" → top ~500 candidates by static relevance.
2. Redis pipeline: 500 hotels × 2 nights availability → sold out hatao, price filter lagao (`minPrice`–`maxPrice` total price pe).
3. Ranking aur pagination.

**Kyun availability ES mein nahi daalte?** Kar sakte ho (nested docs per date), par har booking pe ES document reindex: ES write-heavy updates ke liye slow aur mehenga hai, aur refresh interval se staleness waise bhi hai. Large OTAs aksar availability ko alag fast store mein rakhte hain aur search time pe join karte hain. Chhote scale pe "available dates" ES mein bhi chal jaata hai: trade-off bolna kaafi hai.

**Caching search results**: popular queries (Goa, this weekend, 2 guests) ka result 1–5 min cache. Users ko stale availability dikh sakti hai, isliye **detail page pe live check** aur **booking pe final atomic check**. Search pe "sold out" ka galat dikhna rare aur sasta hai; booking pe galat confirmation bahut mehenga hai. Isi wajah se strong consistency sirf booking path pe.

### 5. Payment, hold expiry and idempotency

**Booking states:**

```mermaid
stateDiagram-v2
    [*] --> HELD: inventory reserved
    HELD --> CONFIRMED: payment or card guarantee OK
    HELD --> EXPIRED: hold timer (15 min)
    HELD --> FAILED: payment failed
    CONFIRMED --> CANCELLED: guest cancels (refund per policy)
    CONFIRMED --> CHECKED_IN
    CHECKED_IN --> COMPLETED
```

- **HELD** pe inventory already decrement ho chuka (warna payment page pe hote hue room bik jaata). `hold_expires_at` = now + 15 min.
- **Sweeper**: `SELECT ... WHERE status = 'HELD' AND hold_expires_at < now() FOR UPDATE SKIP LOCKED LIMIT 100`, har booking ke liye ek transaction mein status `EXPIRED` + nights ka `booked -= rooms`. Transition `WHERE status = 'HELD'` ke saath, taaki late payment confirm aur expiry mein se ek hi jeete.
- **Late payment** (expiry ke baad success): dobara reserve try; mila toh confirm, nahi mila toh auto-refund. Isliye hold TTL payment gateway ke window se thoda lamba.
- **Pay at hotel**: card tokenize + small auth (ya sirf validation); booking turant CONFIRMED. No-show pe policy ke hisaab se charge.
- **Cancellation**: CONFIRMED → CANCELLED ek transaction mein nights release + refund request (outbox event → payment service). Refund amount `booking_nights` aur rate plan ki cancellation policy se.

**Idempotency** ([hld-17](#/topic/hld-17)):

- Client har booking attempt ke liye ek UUID `Idempotency-Key` generate karta hai aur retries pe same bhejta hai. `bookings.idempotency_key UNIQUE`. Duplicate insert → existing booking ka same response.
- Payment intent mein `bookingId` as idempotency reference; webhook handler `pg_ref` unique + status-guarded update se duplicate webhooks ignore.
- Cancel bhi idempotent: already CANCELLED hai toh same response, double refund nahi.

**Channel manager sync (bonus).** Ek hotel same rooms Booking.com, MakeMyTrip, Agoda aur apni website pe bechta hai. Channel manager har booking ke baad saare OTAs pe counts update karta hai, par yeh async hai: do OTAs pe ek saath last room bik sakta hai. Isliye real duniya mein thoda overbooking/walk process waise bhi exist karta hai, aur OTAs ko hotel ki taraf se "booking rejected" handle karna aata hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Inventory granularity | Per physical room calendar | Per room type per date counts | Room type counts: simple counters, no fragmentation; room assigned at check-in |
| Concurrency control | Optimistic (version, retry) | Conditional UPDATE with rows-affected check | Conditional update default (hot dates pe retries nahi); version column for extranet lost updates |
| Multi-night atomicity | Night-by-night with compensation | One transaction over all nights | One transaction; shard by hotel_id to keep it single-shard |
| Shard key | user_id | hotel_id | hotel_id: booking txn local; user's trips via secondary index/read model |
| Search availability | Live DB per search | Cached availability (Redis) via CDC + live check on detail/booking | Cache: 1000:1 look-to-book; DB sirf bookings ke liye |
| Search engine | SQL with geo extension | Elasticsearch | ES: geo + filters + text + ranking at 3K QPS; PostGIS chhote scale pe theek |
| Overbooking | Never | Configurable % per room type/date | Configurable, enforced in the same atomic check |
| Hold | No hold, reserve after payment | HELD with 15-min expiry | Hold: user payment page pe ho tab room na bike |

## Failures, bottlenecks and scaling

**10× scale:**

- **Search** pehle tootega: ES replicas aur shards badhao, query result cache, availability cache cluster. Search stateless hai, horizontally scale.
- **Hot hotels/dates** (New Year Goa, IPL final city): inventory rows pe contention. Single conditional update fast hai (~ms), toh ek row pe ~hazaar bookings/s tak theek; hotel ke rooms waise bhi itne kam hote hain ki booking jaldi sold out ho jaati hai. Agar zarurat ho toh ek short queue per hot hotel.
- **Inventory DB**: hotel_id sharding; extranet bulk updates (channel managers 1 saal ke prices push karte hain) ko rate limit aur batch karo taaki booking path slow na ho.
- **Availability cache rebuild**: CDC lag badha toh search stale; booking path pe impact nahi.

**Failure scenarios:**

| Failure | Effect | Recovery |
|---|---|---|
| Inventory shard primary down | Us shard ke hotels ki bookings fail | Failover to synchronous/semi-sync replica (committed bookings na khoyein); search chalta rahe |
| Redis availability cache down | Search ko availability nahi pata | Degrade: ES results bina availability filter ke, detail page pe live check; ya rebuild from DB |
| CDC/Kafka lag | Search mein stale "available" | Booking pe final check; lag alert |
| Payment gateway down | Prepaid bookings fail | Pay-at-hotel option promote, hold extend, multiple gateways |
| Sweeper stuck | Holds release nahi, fake sold-out | Alert on oldest HELD age; multiple workers with SKIP LOCKED |
| Duplicate booking request | | Idempotency key unique constraint |

**Monitoring:** search p99 and zero-result rate, look-to-book ratio, booking success rate and `SOLD_OUT` rate (high rate = stale search cache), hold expiry rate, oldest HELD booking age, invariant `booked <= floor(total × (1+pct))` (violations only from manual total reductions, alert ops), CDC lag, payment success rate, cancellations/refund failures.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope: hotels with room types, date ranges, pay now vs pay at hotel, overbooking, scale |
| 5–9 | Estimates: look-to-book 1000:1, inventory ~10 GB, search 3K QPS vs bookings 50/s |
| 9–13 | APIs: search, availability, POST /bookings with Idempotency-Key |
| 13–19 | Data model: room_inventory (hotel, room type, date) rows; bookings; shard by hotel_id |
| 19–23 | HLD: search path (ES + availability cache) vs booking path (inventory DB), CDC to sync |
| 23–38 | Deep dives: multi-night atomic reservation + concurrency options; search with cached availability; hold expiry + payment + idempotency; overbooking |
| 38–43 | Failures and hot dates |
| 43–45 | Trade-offs recap |

**L4 (SDE-2) answer must cover:** per room-type per-date inventory, all nights in one transaction with a conditional check, idempotency key, HELD with expiry and sweeper, search via ES with geo, cache for availability with final check at booking.

**What makes it L5:** comparing optimistic vs conditional update vs FOR UPDATE with contention reasoning, shard by hotel_id so booking stays single-shard, overbooking as configurable policy in the same atomic check, two-phase search (ES candidates + availability join) and why availability does not live in ES at scale, late-payment vs expiry race, channel manager async sync causing real-world overbooking.

**Common follow-ups:**

- *"User ne 3 rooms maange, 2 alag room types mein chalega?"* Multi-room-type booking = ek transaction mein dono room types ki rows (same hotel, same shard), ya do linked bookings with all-or-nothing.
- *"Price search aur booking ke beech badal gaya?"* Booking request mein `quotedTotal`; recompute alag hai toh `409 PRICE_CHANGED`, user confirm kare.
- *"Airbnb jaise unique homes?"* `total_rooms = 1`, overbook 0, host-defined blocked dates = `stop_sell`. Baaki same.
- *"Last-minute deals / dynamic pricing?"* Price inventory row pe per date; pricing engine async update karta hai; booking pe snapshot.
- *"Multi-region?"* Hotel ka "home region" jahan uska inventory shard hai; search globally replicated read-only index se.

## Quick recap

- Inventory = rows per (hotel, room type, date) with total, booked, version, price; room number check-in pe assign.
- Stay `[checkIn, checkOut)` half-open; stay availability = min over nights.
- Booking = ek transaction, ek conditional UPDATE over all nights, rows affected == nights, warna rollback; shard by hotel_id taaki single-shard.
- Optimistic (version) low contention pe achha; hot dates pe conditional update better; version column extranet lost updates ke liye.
- Overbooking configurable per room type/date, limit same atomic check mein; walk/upgrade ops ka kaam.
- Search: ES (geo + static filters) → availability cache (Redis, CDC se updated) → rank; detail page live; booking pe final check.
- HELD with 15-min expiry; sweeper `WHERE status='HELD'`; late payment → re-reserve ya refund.
- Idempotency key unique constraint; payment webhooks aur cancel bhi idempotent.
- Look-to-book ~1000:1: search ko cache/scale karo, booking path ko strongly consistent rakho.

::: card
@q Hotel inventory ko kis granularity pe model karte ho aur kyun?
@a Har (hotel, room type, date) ki ek row: total_rooms, booked, version, price. Physical room calendars se fragmentation hota hai (alag rooms alag nights free) aur search mehenga; room-type counts ke saath booking ek counter check hai. Actual room number hotel check-in pe assign karta hai. Airbnb listing = total_rooms 1.
:::

::: card
@q Multi-night booking ko atomic kaise banate ho?
@a Saari nights ek hi DB transaction mein: ek conditional UPDATE ... WHERE stay_date in [checkIn, checkOut) AND booked + rooms <= limit, phir check rows affected == number of nights; kam hai toh rollback. Night-by-night alag transactions galat hain: beech mein fail hua toh partial booking aur compensation. Shard by hotel_id taaki yeh transaction single-shard rahe.
:::

::: card
@q Optimistic locking vs conditional update: hotel booking mein kab kya?
@a Optimistic (version column): read without lock, update WHERE version = read, 0 rows = conflict, retry. Low contention pe badhiya. Hot dates pe bahut log same rows pe = retries ka toofan. Conditional update (booked + n <= limit) ek round trip mein DB row locks se race resolve karta hai, retries nahi. Default conditional update; version column extranet edits ke lost update ke liye.
:::

::: card
@q Check-in 30 Dec, check-out 1 Jan: kitni nights aur kaunsi rows?
@a 2 nights: 30 aur 31 Dec. Stay half-open interval [checkIn, checkOut) hai, check-out date ki night count nahi hoti. Inventory rows 30 aur 31 ki update hoti hain, 1 Jan ki nahi.
:::

::: card
@q Overbooking ko system mein kaise handle karte ho?
@a Business policy hai (no-shows ~5–10%), toh configurable: overbook_pct per room type per date. Limit = floor(total × (1 + pct)) aur yahi limit booking ke atomic conditional update mein check hoti hai. Sab guests aa gaye toh hotel walk/upgrade karta hai; system sirf limit enforce aur ops alert karta hai. Single-unit listings pe 0.
:::

::: card
@q Hotel search ko scale kaise karte ho jab look-to-book 1000:1 hai?
@a Do-phase: Elasticsearch se geo + static filters se candidates (static data), phir Redis availability cache (per hotel per date min rooms aur price, CDC se updated) se sold-out filter aur price. Popular queries ka result thodi der cache. Detail page pe live availability aur booking pe final atomic check, isliye search ki staleness safe hai.
:::

::: card
@q Availability ko Elasticsearch mein hi kyun nahi daal dete?
@a Har booking pe ES document reindex karna padega; ES frequent updates ke liye mehenga aur refresh interval ki wajah se waise bhi stale. Bade scale pe availability ko alag fast store (Redis/KV) mein rakh ke search time pe join karte hain. Chhote scale pe ES mein available dates chal sakti hain, trade-off bolna kaafi.
:::

::: card
@q HELD booking ka expiry aur late payment race kaise handle karte ho?
@a HELD pe inventory already decrement, hold_expires_at = now + 15 min. Sweeper expired HELD bookings ko EXPIRED karke nights release karta hai, transition WHERE status = 'HELD' ke saath. Payment confirm bhi WHERE status = 'HELD', toh ek hi jeetega. Payment expiry ke baad aaya toh re-reserve try, warna auto-refund.
:::

::: card
@q Hotel booking DB ko kis key pe shard karoge?
@a hotel_id. Ek booking ki saari nights aur us hotel ke room types ek shard pe, toh booking transaction single-shard aur ACID rehti hai. User ki "my trips" query ke liye bookings ka user_id index ya events se bana user-sharded read model.
:::

::: card
@q Hotel booking mein idempotency kahan kahan chahiye?
@a POST /bookings pe client UUID Idempotency-Key with unique constraint (retry pe same booking). Payment intent mein bookingId as reference, webhook handler pg_ref unique + status-guarded update. Cancel pe bhi: already CANCELLED hai toh same response, double refund nahi.
:::

::: card
@q Channel managers ki wajah se real world mein overbooking kyun hoti hai?
@a Hotel same rooms kai OTAs pe bechta hai aur channel manager har booking ke baad baaki OTAs ko async update karta hai. Us chhote window mein do OTAs pe last room bik sakta hai. Isliye hotels ke paas walk/relocate process hota hai aur OTAs ko hotel-side rejection handle karna padta hai.
:::

::: quiz
@q 3 Deluxe rooms, 12 users ek saath same 2-night stay book karte hain. Sahi implementation ke baad kya hona chahiye?
@options
- 12 confirmed, hotel baad mein dekh lega
- Exactly 3 confirmed (overbooking 0), 9 SOLD_OUT, koi partial night booking nahi
- 6 confirmed kyunki 2 nights hain
- Random number, concurrency mein guarantee nahi
@answer 2
@explain Har booking dono nights ek transaction mein conditional check ke saath leti hai. 3 rooms = 3 winners. Fail hone wali booking koi night decrement nahi chhodti.
:::

::: quiz
@q Check-in 10 Jan, check-out 13 Jan. Kaunsi inventory rows update hongi?
@options
- 10, 11, 12, 13 Jan
- 10, 11, 12 Jan
- 11, 12, 13 Jan
- Sirf 10 Jan
@answer 2
@explain Stay half-open [checkIn, checkOut) hai: nights 10, 11, 12. Check-out ke din room raat ke liye nahi chahiye.
:::

::: quiz
@q Conditional UPDATE over all nights chalaya, 3-night stay ke liye rows affected = 2 aaya. Kya karna chahiye?
@options
- Commit karo, 2 nights bhi theek hai
- Rollback karo aur SOLD_OUT return karo, kyunki ek night pe jagah nahi thi
- Teesri night ke liye alag transaction chalao
- Retry same statement until 3
@answer 2
@explain Rows affected kam hai matlab kisi night pe condition fail hui. All-or-nothing ke liye rollback; partial commit se user ke paas aadhi stay bachegi.
:::

::: quiz
@q Hotel booking DB ke liye sabse achha shard key?
@options
- user_id, kyunki "my trips" common hai
- booking_id
- hotel_id, taaki booking ki saari inventory rows ek shard pe ho aur transaction local rahe
- stay_date
@answer 3
@explain Booking transaction ek hotel ke room type ki kai dates touch karti hai. hotel_id sharding se woh single-shard ACID transaction hai. User queries secondary index/read model se.
:::

::: quiz
@q Search results mein hotel available dikha, booking pe SOLD_OUT aaya. Yeh design bug hai?
@options
- Haan, search hamesha strongly consistent hona chahiye
- Nahi, search cached availability dikhata hai (eventual); booking pe final atomic check source of truth hai. SOLD_OUT rate monitor karo
- Haan, booking service ko search cache padhna chahiye
- Nahi, kyunki hotels hamesha overbook karte hain
@answer 2
@explain Look-to-book 1000:1 pe har search pe DB hit mehenga hai. Stale search acceptable hai, galat booking nahi. High SOLD_OUT rate = cache lag, alert.
:::

::: quiz
@q Optimistic locking (version column) hotel booking mein kab problem banti hai?
@options
- Jab contention kam ho
- Jab bahut saare users same hotel ki same hot dates ek saath book karein: conflicts aur retries bahut ho jaate hain
- Jab DB SQL ho
- Jab ek hi night ki booking ho
@answer 2
@explain Optimistic locking conflicts rare hone pe sasta hai. Hot dates pe har conflict retry hai, retry pe phir conflict: wasted work aur latency. Wahan conditional update ya pessimistic lock better.
:::

::: quiz
@q Hotel ne 10% overbooking allow kiya hai, total_rooms = 20. Kitni bookings accept ho sakti hain ek night ke liye?
@options
- 20
- 21
- 22
- Unlimited
@answer 3
@explain Limit = floor(20 × 1.10) = 22. Yeh limit booking ke conditional update mein hi check hoti hai.
:::
