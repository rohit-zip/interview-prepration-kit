# Design: Ticket Booking (BookMyShow / Ticketmaster)

Friday shaam, naya blockbuster release hua, ya kisi bade band ke India concert ki sale subah 12 baje khulti hai. Lakhs log ek saath app kholte hain, seat map dekhte hain, apni pasand ki seat pe click karte hain, aur sabko ek hi cheez chahiye: **jo seat maine chuni, woh mujhe hi mile, aur kisi aur ko na mile**. Ticket booking ka design isliye interesting hai kyunki **data chhota hai par contention bahut zyada**: ek show mein 200 seats, ek concert mein 50,000, par unke liye laakhon log lad rahe hain. Yahan scale ka sawaal kam aur **correctness under concurrency** ka sawaal zyada hai.

Interviewer ye dekhega: double booking kaise rokoge (locking ke options), seat ko kuch minute ke liye "hold" kaise karoge aur payment fail hone pe kaise chhodoge, aur jab ek crore log ek saath aayein toh system aur fairness dono kaise bachaoge. Transactions aur isolation [sql-14](#/topic/sql-14) mein, locks [sql-15](#/topic/sql-15) mein, idempotency [hld-17](#/topic/hld-17) mein, Saga [hld-16](#/topic/hld-16) mein aur caching [hld-13](#/topic/hld-13) mein hain. Hotel booking ([hld-d24](#/topic/hld-d24)) isi family ka problem hai, bas wahan seat ki jagah room-nights hain.

## Problem and scope

Ek platform jahan users shehar ke movies, concerts aur events browse karein, ek show chunein, **seat map** pe seats select karein, un seats ko kuch minute ke liye **hold** karein, payment karein aur confirmed ticket (QR) paayein. Normal din pe load moderate hai; **hot events** (bade concerts, first-day-first-show) pe extreme spikes aate hain.

Clarifying questions:

- **Reserved seating ya general admission?** *Assume: dono, par focus reserved seating (specific seat ids) pe; GA = count-based inventory (simpler case).*
- **Scale?** *Assume: ~1 crore (10M) DAU browse; ~10 lakh (1M) bookings/day; hot event pe ~10 lakh+ users sale ke pehle minute mein.*
- **Hold kitni der?** *Assume: 10 minute (payment complete karne ka time).*
- **Max seats per booking?** *Assume: 10.*
- **Payment?** *Assume: external payment gateway (cards, UPI, wallets); hum flow aur failure handling design karenge, payment internals nahi ([hld-d14](#/topic/hld-d14)).*
- **Cancellations, resale, dynamic pricing?** *Assume: out of scope (mention only).*

::: tip
Requirements ke turant baad bol do: "Is system ka data chhota hai, ek show ki saari seats ek DB partition mein aa jaati hain. Asli challenge contention hai: double booking zero, aur hot events pe surge control." Isse interviewer ko pata chalta hai ki tum sharding ke peeche nahi bhagoge.
:::

## Requirements

### Functional

1. City ke hisaab se movies/events **browse aur search** (name, genre, language, date).
2. Event ke **shows** (venue, time, price categories) dekhna.
3. Show ka **seat map** with availability (available / held / booked).
4. Seats select karke **hold** karna (all-or-nothing, max 10), hold timer ke saath.
5. **Payment** within hold window; success pe booking **CONFIRMED** + e-ticket/QR; fail ya timeout pe seats **release**.
6. Booking history, ticket view.
7. **Hot events**: virtual waiting room / queue before the booking flow.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Double booking | **Zero**. Ek seat, ek confirmed booking | Do log ek seat pe = refund, gussa, trust khatam |
| Inventory consistency | Strong on hold/confirm; seat map display few seconds stale ok | Final check hold ke waqt DB pe hota hai |
| Browse latency | p99 < 200 ms (cached) | Browse sabse zyada traffic hai |
| Hold latency | p99 < 500 ms | Click ke baad turant "seats held" |
| Availability | Browse 99.99%; booking 99.95% | Booking chhoti der down = bura; double booking = bahut bura |
| Durability | Confirmed bookings aur payments kabhi lose nahi | Paisa |
| Fairness (hot events) | Roughly first-come-first-served, bots limited | Public trust aur legal/PR |
| Hot event surge | ~10 lakh+ concurrent users, system survive kare | Spike normal se 100× |

### Out of scope

- Cancellation/refund policies ka detail, ticket resale marketplace, dynamic pricing.
- Seat map editor (venue onboarding), food & beverage add-ons.
- Payment gateway internals, invoicing/GST.
- Recommendations.

## Back-of-the-envelope estimates

| Assumption | Value |
|---|---|
| DAU (browse) | 10M |
| Page views per user per day | ~20 |
| Bookings per day | 1M (avg ~2.5 seats) |
| Screens / venues | ~10K screens, ~5 shows/day each |
| Seats per show | ~200 (cinema); big concerts 30K–60K |
| Hot event | 50K seats, ~1M users in the first minutes |

Steps:

1. **Browse QPS**: 10M × 20 = 2 × 10^8 / 10^5 ≈ **2K QPS avg**, weekend evening peak ~**10–20K QPS**. Read-only, cacheable.
2. **Bookings**: 1M / 10^5 ≈ **~10 bookings/s avg**, peak ~**100–200/s** on normal days. Holds ~2–3× bookings (bahut log hold karke payment nahi karte). Ye numbers chhote hain: ek achha Postgres/MySQL primary aaram se.
3. **Inventory size**: 10K screens × 5 shows × 365 days ≈ 1.8 × 10^7 shows/year × 200 seats ≈ **3.6 × 10^9 show-seat rows/year** × ~50 bytes ≈ **~180 GB/year**. Purane shows archive ho jaate hain; active (agle 2–4 hafte ke) shows ka data sirf kuch GB. **Data chhota hai.**
4. **Hot event**: 1M users / 60 s ≈ **~17K requests/s** sirf pehle page load pe; refresh storms aur seat map polling ke saath **100K+ RPS** ek event pe. 50K seats ke liye 1M log = 20 log per seat. Agar sab seedha DB pe gaye toh inventory rows pe lock contention aur DB down.
5. **Seat map reads**: hot show ka seat map har user har kuch second refresh kare toh 1M / 5 s = 200K reads/s ek show pe. DB se nahi, cached snapshot se.

Conclusion: normal load pe ek sharded SQL kaafi hai; design ka asli kaam (1) double booking rokna, (2) holds aur payment ka lifecycle, (3) hot events pe **admission control** (waiting room) aur cached seat maps.

## API design

**Browse** (public, CDN/cache-friendly):

```http
GET /v1/cities/bengaluru/events?date=2026-12-12&category=MOVIE&lang=hi&cursor=...
GET /v1/events/ev_771/shows?date=2026-12-12
GET /v1/shows/sh_9001/seats
```

```json
{
  "showId": "sh_9001",
  "version": 18342,
  "categories": [{ "code": "PRIME", "price": 350 }, { "code": "RECLINER", "price": 650 }],
  "rows": [
    { "row": "A", "seats": [{ "id": "A1", "cat": "RECLINER", "status": "AVAILABLE" },
                            { "id": "A2", "cat": "RECLINER", "status": "HELD" }] }
  ]
}
```

**Hold seats** (auth required, idempotency key because users double-click and apps retry):

```http
POST /v1/shows/sh_9001/holds
Authorization: Bearer <token>
Idempotency-Key: 0c7e6a7e-2f1b-4b8e-9d0a-6a1f0a3b55d2
{ "seatIds": ["F11", "F12", "F13"] }

201 Created
{ "holdId": "hd_5521", "seatIds": ["F11", "F12", "F13"], "amount": 1050,
  "expiresAt": "2026-12-12T18:10:00Z" }

409 Conflict
{ "error": "SEATS_UNAVAILABLE", "unavailable": ["F12"] }
```

**Release / pay / status**:

```http
DELETE /v1/holds/hd_5521                         -> 204 (user ne seats chhod di)
POST   /v1/holds/hd_5521/checkout                -> { "bookingId": "bk_8812", "paymentSessionId": "ps_31", "redirectUrl": "https://pay.example.com/..." }
POST   /v1/payments/webhook                      <- gateway calls us (signed, retried by the gateway)
GET    /v1/bookings/bk_8812                      -> { "status": "CONFIRMED", "seats": [...], "qr": "..." }
```

**Waiting room** (hot events):

```http
POST /v1/queue/ev_771/join        -> { "queueToken": "qt_...", "position": 48211, "etaSec": 540 }
GET  /v1/queue/ev_771/status      -> { "position": 1203, "state": "WAITING" }  or
                                     { "state": "ADMITTED", "accessToken": "<signed, expires in 15 min>" }
```

Booking APIs hot event ke liye tabhi chalein jab request mein valid `accessToken` ho (gateway pe check).

## Data model

```text
venues(venue_id, city, name, address)
screens(screen_id, venue_id, layout_id)
seat_layouts(layout_id, seat_id, row, col, category)          -- static, cached forever per layout version
events(event_id, title, type, language, genre, duration)
shows(show_id, event_id, screen_id, starts_at, price_by_category, status, sale_opens_at)

show_seats                       -- THE inventory table; shard key: show_id
  show_id, seat_id, status (AVAILABLE / HELD / BOOKED),
  hold_id, hold_until, booking_id, version
  PRIMARY KEY (show_id, seat_id)

holds(hold_id, show_id, user_id, seat_ids, amount, expires_at, idempotency_key UNIQUE, status)

bookings                         -- shard key: show_id (same shard as its seats)
  booking_id, user_id, show_id, hold_id, seat_ids, amount,
  status (PENDING_PAYMENT / CONFIRMED / EXPIRED / FAILED / REFUND_PENDING),
  payment_id, created_at, confirmed_at
  index: (user_id, created_at DESC) via a separate user_bookings table / global index

booked_seats(show_id, seat_id, booking_id)  PRIMARY KEY (show_id, seat_id)   -- last line of defence
```

Kyun aise:

- **Relational DB** (Postgres / MySQL): inventory ke liye transactions, row-level locks, conditional updates aur unique constraints chahiye. Load chhota hai, toh SQL ki strong guarantees free mein milti hain ([hld-08](#/topic/hld-08)).
- **Shard key = show_id**: ek show ki saari seats, holds aur bookings ek shard pe → multi-seat hold ek **single-shard transaction**, distributed transaction ki zaroorat nahi ([hld-11](#/topic/hld-11)). Bada concert bhi (60K rows) ek shard pe theek hai.
- **`booked_seats` ka primary key** `(show_id, seat_id)`: agar kabhi app logic mein bug ho toh bhi DB do bookings ek seat pe insert nahi hone dega. Belt and braces.
- **Catalog** (events, shows) read-heavy aur search-heavy → Elasticsearch/OpenSearch index for search ([hld-25](#/topic/hld-25)) + Redis cache; source of truth SQL.
- **User's bookings** user_id se chahiye par bookings show_id pe sharded hain → alag `user_bookings(user_id, booking_id, show_id)` table (user_id pe sharded), ya async index.

## High-level design

```mermaid
flowchart LR
    U["User app / web"] --> CDN["CDN (static, images, queue page)"]
    U --> GW["API gateway + WAF / bot checks"]
    GW --> WR["Waiting room (hot events)"]
    GW --> CAT["Catalog + search service"]
    CAT --> ES[("Search index")]
    CAT --> RC[("Redis: listings, seat-map snapshots")]
    GW --> BK["Booking service"]
    BK --> DB[("Inventory DB: shows, show_seats, bookings")]
    BK --> PAY["Payment service"]
    PAY --> PG["Payment gateway"]
    PG -.webhook.-> PAY
    BK --> K[["Kafka: booking-events"]]
    K --> TK["Ticket / QR + notifications"]
    K --> RC
    EX["Hold expiry sweeper"] --> DB
```

**Browse path**: app → CDN (images, static) → catalog service → Redis (event lists per city/date, show lists) → miss pe SQL/search index. Seat map → Redis snapshot (seat status bitmap per show, few-second freshness) → miss pe DB.

**Booking path**:

1. User seats chunta hai → `POST /holds` (idempotency key). Booking service ek DB transaction mein un seats ko **conditionally** `HELD` karta hai (deep dive 2). Sab mil gayi → hold row + `201`; ek bhi nahi mili → poora rollback, `409` with unavailable seats.
2. Seat-map snapshot update ke liye event (Kafka → Redis), taaki doosre users ko seats "held" dikhein.
3. User `checkout` → booking `PENDING_PAYMENT`, payment service gateway ke saath session banata hai (idempotency key = bookingId), user gateway pe pay karta hai.
4. Gateway webhook → payment service verify → booking service **confirm**: hold abhi bhi valid aur isi user ka hai → seats `BOOKED`, `booked_seats` insert, booking `CONFIRMED`, sab ek transaction mein. Outbox se `BookingConfirmed` event → QR ticket + SMS/email/push ([hld-d07](#/topic/hld-d07)).
5. Payment fail / user ne chhod diya / 10 min khatam → hold expire. Seats lazily free maani jaati hain (`hold_until < now`), sweeper unhe tidy karta hai.

## Deep dives

### 1. Seat holds with expiry: Redis TTL vs DB row with `hold_until`

User ne seats chuni, ab payment ke liye 10 minute chahiye. Is beech seat kisi aur ko nahi milni chahiye, aur agar user gayab ho gaya toh seat **apne aap** wapas aani chahiye. Do popular designs:

**Option A: Redis key with TTL**

```text
SET hold:sh_9001:F12 hd_5521 NX EX 600      -- per seat; multi-seat via a Lua script (all or nothing)
```

**Option B: DB row with `hold_until`** (`show_seats.status = HELD, hold_until = now + 10 min`); seat ko free maano jab `status = AVAILABLE` **ya** `status = HELD AND hold_until < now()`.

| | Redis TTL | DB `hold_until` |
|---|---|---|
| Speed | Sub-ms, hot events ke liye great | Few ms, ek row lock per seat |
| Expiry | Automatic (TTL) | Lazy (query condition) + background sweeper |
| Source of truth | Do jagah (Redis holds + DB bookings) → sync ki dikkat | Ek jagah, holds aur bookings same transaction mein |
| Failure | Redis primary failover pe async replication se recent holds lose ho sakte hain → do users ko same seat "held" | DB durability + transactions |
| Multi-seat atomicity | Lua script | Normal transaction |
| Final confirm | Fir bhi DB pe conditional check chahiye | Same table pe conditional update |

**Hum chunte hain: DB row with `hold_until` as the source of truth.** Load chhota hai (~hundreds of holds/s), toh DB comfortably sambhal leta hai, aur ek hi jagah truth hone se bugs kam. **Lazy expiry** ki wajah se sweeper slow ho ya ruk jaaye tab bhi correctness pe asar nahi: expired hold ko `hold()` khud free maanta hai. Sweeper sirf seat map ko saaf dikhane ke liye hai.

Redis ka role: **hot events pe front filter** (jaise seat-map snapshot, ya "is seat pe abhi koi try kar raha hai" ka quick NX check jo DB tak jaane wali requests kam kare). Par final decision DB ka conditional update hi karta hai.

Neeche demo yahi logic dikhata hai: conditional "free ho toh hold karo" (`ConcurrentHashMap.computeIfPresent` = DB ka `UPDATE ... WHERE status='AVAILABLE' OR hold_until <= now`), all-or-nothing multi-seat hold with rollback, ek **manual clock** (real time nahi), idempotent confirm, aur lazy expiry + sweeper:

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

enum Status { AVAILABLE, HELD, BOOKED }

record SeatState(Status status, String holdId, long holdUntil) {
    static final SeatState FREE = new SeatState(Status.AVAILABLE, null, 0);
}

class SeatInventory {
    static final long HOLD_MILLIS = 10 * 60 * 1000;          // 10-minute hold
    private final ConcurrentHashMap<String, SeatState> seats = new ConcurrentHashMap<>();
    private final AtomicLong clock;                          // manual clock, injected for tests
    private final AtomicLong holdSeq = new AtomicLong();

    SeatInventory(List<String> seatIds, AtomicLong clock) {
        this.clock = clock;
        for (String s : seatIds) seats.put(s, SeatState.FREE);
    }

    private boolean isFree(SeatState st, long now) {
        return st.status() == Status.AVAILABLE || (st.status() == Status.HELD && st.holdUntil() <= now);
    }

    // All-or-nothing hold. Same idea as:
    // UPDATE seats SET status='HELD', hold_id=?, hold_until=? WHERE id=? AND (status='AVAILABLE'
    //   OR (status='HELD' AND hold_until <= now()))  -- and check the updated row count
    String hold(List<String> seatIds) {
        long now = clock.get();
        String holdId = "h" + holdSeq.incrementAndGet();
        List<String> sorted = new ArrayList<>(seatIds);
        Collections.sort(sorted);                            // fixed order, like row locks in id order
        List<String> taken = new ArrayList<>();
        for (String id : sorted) {
            SeatState after = seats.computeIfPresent(id, (k, st) ->
                    isFree(st, now) ? new SeatState(Status.HELD, holdId, now + HOLD_MILLIS) : st);
            if (after == null || !holdId.equals(after.holdId())) {   // lost the race or seat not free
                for (String t : taken) seats.computeIfPresent(t, (k, st) -> holdId.equals(st.holdId()) ? SeatState.FREE : st);
                return null;
            }
            taken.add(id);
        }
        return holdId;
    }

    // Called after the payment succeeds. Idempotent: confirming twice is fine.
    // In a real DB all seats of one hold are confirmed in one transaction.
    boolean confirm(String holdId, List<String> seatIds) {
        long now = clock.get();
        boolean allBooked = true;
        for (String id : seatIds) {
            SeatState after = seats.computeIfPresent(id, (k, st) ->
                    holdId.equals(st.holdId()) && (st.status() == Status.BOOKED || st.holdUntil() > now)
                            ? new SeatState(Status.BOOKED, holdId, 0) : st);
            allBooked &= after != null && after.status() == Status.BOOKED && holdId.equals(after.holdId());
        }
        return allBooked;
    }

    // Background sweeper: expired holds are already "free" for hold(), this just tidies the state.
    int sweepExpired() {
        long now = clock.get();
        int released = 0;
        for (String id : seats.keySet()) {
            SeatState before = seats.get(id);
            if (before.status() == Status.HELD && before.holdUntil() <= now
                    && seats.replace(id, before, SeatState.FREE)) released++;   // CAS on the whole state
        }
        return released;
    }

    long count(Status s) { return seats.values().stream().filter(st -> st.status() == s).count(); }
}

class Main {
    static int[] race(int users, java.util.function.IntFunction<Boolean> attempt) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Future<?>> fs = new ArrayList<>();
        for (int i = 0; i < users; i++) {
            int user = i;
            fs.add(pool.submit(() -> {
                go.await();
                if (attempt.apply(user)) ok.incrementAndGet(); else fail.incrementAndGet();
                return null;
            }));
        }
        go.countDown();
        for (Future<?> f : fs) f.get();
        pool.shutdown();
        return new int[]{ok.get(), fail.get()};
    }

    public static void main(String[] args) throws Exception {
        AtomicLong clock = new AtomicLong(0);
        SeatInventory inv = new SeatInventory(List.of("A1", "A2", "A3", "B1", "B2", "B3", "B4", "B5"), clock);

        // 1) 10 users want the same pair A1+A2 at the same instant.
        List<String> pair = List.of("A2", "A1");
        Map<Integer, String> holdOf = new ConcurrentHashMap<>();
        int[] r = race(10, u -> {
            String h = inv.hold(pair);
            if (h != null) holdOf.put(u, h);
            return h != null;
        });
        System.out.println("pair A1+A2 -> holds granted: " + r[0] + ", rejected: " + r[1]);

        // 2) 20 users, each wants one seat out of B1..B5 (4 users per seat).
        r = race(20, u -> inv.hold(List.of("B" + (u % 5 + 1))) != null);
        System.out.println("single B seats -> holds granted: " + r[0] + ", rejected: " + r[1]);

        // 3) The A1+A2 winner never pays; 11 minutes pass and the hold expires.
        String staleHold = holdOf.values().iterator().next();
        clock.addAndGet(11 * 60 * 1000);
        String newHold = inv.hold(List.of("A1", "A2"));
        System.out.println("after expiry, new hold on A1+A2: " + (newHold != null));
        System.out.println("old holder confirms late: " + inv.confirm(staleHold, pair));

        // 4) Payment webhook for the new hold arrives twice, concurrently.
        r = race(2, u -> inv.confirm(newHold, pair));
        System.out.println("duplicate confirm calls succeeded: " + r[0] + " (idempotent)");
        System.out.println("sweeper released expired holds: " + inv.sweepExpired());
        System.out.println("booked: " + inv.count(Status.BOOKED) + ", held: " + inv.count(Status.HELD)
                + ", available: " + inv.count(Status.AVAILABLE));
    }
}
```

```output
pair A1+A2 -> holds granted: 1, rejected: 9
single B seats -> holds granted: 5, rejected: 15
after expiry, new hold on A1+A2: true
old holder confirms late: false
duplicate confirm calls succeeded: 2 (idempotent)
sweeper released expired holds: 5
booked: 2, held: 0, available: 6
```

Kya hua, step by step:

- **10 users, same pair A1+A2**: exactly 1 jeeta. Seats **sorted order** mein lock hoti hain (A1 pehle), toh jo A1 haara woh A2 tak pahuncha hi nahi; partial holds aur deadlock-jaisi situations nahi bani. DB mein bhi rows hamesha same order mein lock karo.
- **20 users, 5 single seats**: har seat ka ek winner, 5 granted, 15 rejected.
- **11 minute baad**: pehle winner ne pay nahi kiya, hold expire. Naya user wahi seats hold kar paaya, bina kisi sweeper ke chale (lazy expiry). Purana holder late confirm kare → `false` (uska hold ab kisi aur ka hai).
- **Webhook do baar**: dono confirm calls `true` (idempotent), booking ek hi.
- Sweeper ne 5 expired B-seat holds tidy kiye; final state 2 booked, 6 available.

### 2. Double booking se bachna: pessimistic vs optimistic vs conditional update

Teen tareeke, sab sahi ho sakte hain agar theek se lagaye ([sql-14](#/topic/sql-14), [sql-15](#/topic/sql-15)):

**Pessimistic locking**: pehle rows lock karo, phir check, phir update.

```sql
BEGIN;
SELECT seat_id, status, hold_until FROM show_seats
 WHERE show_id = 'sh_9001' AND seat_id IN ('F11','F12','F13')
 ORDER BY seat_id
 FOR UPDATE;                         -- row locks, in a fixed order to avoid deadlocks
-- app checks every row is free (AVAILABLE, or HELD with hold_until < now)
UPDATE show_seats SET status = 'HELD', hold_id = 'hd_5521', hold_until = now() + interval '10 minutes'
 WHERE show_id = 'sh_9001' AND seat_id IN ('F11','F12','F13');
COMMIT;
```

Simple aur correct, par hot seats pe log locks ke peeche **queue** mein khade ho jaate hain, connection pool bhar jaata hai. `FOR UPDATE NOWAIT` / `SKIP LOCKED` se wait ki jagah turant fail kar sakte ho.

**Optimistic locking**: `version` column padho, update karte waqt check karo.

```sql
UPDATE show_seats SET status = 'HELD', hold_id = ?, hold_until = ?, version = version + 1
 WHERE show_id = ? AND seat_id = ? AND version = ?;      -- 0 rows = someone changed it, retry or fail
```

Locks nahi, par high contention pe bahut saare retries/failures. Ticketing mein "retry" ka matlab bhi nahi, kyunki seat chali gayi toh chali gayi.

**Conditional (atomic) update**: check aur update ek hi statement mein; DB row lock statement ke andar hi leta hai.

```sql
UPDATE show_seats
   SET status = 'HELD', hold_id = 'hd_5521', hold_until = now() + interval '10 minutes'
 WHERE show_id = 'sh_9001'
   AND seat_id IN ('F11','F12','F13')
   AND (status = 'AVAILABLE' OR (status = 'HELD' AND hold_until < now()));
-- if updated row count != 3: ROLLBACK and return 409 with the seats that were not free
```

| Approach | Contention pe behaviour | Complexity | Kab |
|---|---|---|---|
| Pessimistic (`FOR UPDATE`) | Waiters queue, pool exhaustion risk | Low | Moderate contention, complex checks between read and write |
| Optimistic (version) | Many failed attempts | Medium | Low contention, long user think-time |
| Conditional update | Ek statement, losers turant 0 rows | Low | **Seat inventory**: check simple hai, losers ko bas "taken" bolna hai |

**Hum chunte hain conditional update** (multi-seat ke liye ek transaction mein, rows id order mein), plus `booked_seats` ka primary key as last line of defence. Isolation level default (Read Committed) kaafi hai kyunki condition **same row** pe hai jise hum update kar rahe hain; DB row lock lekar condition dobara evaluate karta hai.

::: warn
Galti jo log karte hain: pehle `SELECT status` (bina lock), app mein `if (available)`, phir `UPDATE ... SET status='HELD'` bina condition ke. Do requests dono ko "available" padh sakti hain aur dono update kar dengi: classic check-then-act race. Check aur act ko ek atomic step banao: `FOR UPDATE` ke saath, ya condition `WHERE` mein daal ke.
:::

### 3. Payment flow aur hold release

Payment external hai, slow hai (UPI approval, 3-D Secure OTP), aur fail ya ambiguous ho sakta hai. Flow ko Saga ki tarah socho ([hld-16](#/topic/hld-16)): hold → payment → confirm, aur har step ka compensation.

```mermaid
sequenceDiagram
    participant U as User
    participant B as Booking service
    participant D as Inventory DB
    participant P as Payment service
    participant G as Payment gateway
    U->>B: POST /holds (F11-F13)
    B->>D: conditional UPDATE -> HELD until T+10m
    B-->>U: holdId, expiresAt
    U->>B: checkout(holdId)
    B->>D: booking PENDING_PAYMENT
    B->>P: create payment (key = bookingId)
    P->>G: payment session
    U->>G: pays (UPI / card)
    G-->>P: webhook: SUCCESS (may repeat)
    P->>B: paymentSucceeded(bookingId)
    B->>D: confirm if hold still ours -> BOOKED, CONFIRMED
    B-->>U: ticket + QR
```

Edge cases jo interviewer poochhega:

- **Payment success, par hold expire ho chuka** (user ne 9:58 pe pay kiya, webhook 10:03 pe aaya): confirm ka conditional update dekhe: seats abhi bhi free ya abhi bhi isi hold ke hain? Haan → book kar do (grace). Kisi aur ne le li → booking `REFUND_PENDING`, automatic refund trigger, user ko clear message. Isse bachne ke liye: **hold window gateway ke payment timeout se thoda bada** rakho, aur checkout shuru hone pe hold ko ek baar extend (jaise +5 min) kar do.
- **Webhook duplicate / out of order**: payment service `payment_id` / `bookingId` pe idempotent; confirm bhi idempotent (already CONFIRMED → same success).
- **Webhook kabhi aaya hi nahi**: reconciliation job `PENDING_PAYMENT` bookings ke liye gateway ka status API poll karta hai (har kuch minute), aur final state set karta hai. Kabhi sirf webhook pe bharosa mat karo.
- **Payment fail / user ne back dabaya**: hold release karo turant (`DELETE /holds` ya fail webhook pe), taaki seats doosron ko jaldi milein.
- **Booking confirm hua par QR/SMS fail**: confirm transaction mein outbox event; ticket generation async aur retryable. Booking ka truth DB hai, notification nahi.

### 4. Virtual waiting room for hot events

Bade concert ki sale 12:00 pe khulti hai. 11:59:59 pe 10 lakh browsers refresh dabaate hain. Agar sab seedha booking service pe aaye: seat maps ke reads, holds ki lock contention, payment gateway pe surge, aur poora site (normal movies ke users bhi) gir jaata hai. **Waiting room** = booking flow ke aage ek admission control layer.

```mermaid
flowchart LR
    U["1M users"] --> Q["Waiting room page (static, CDN)"]
    Q --> QS["Queue service: position per user"]
    QS -->|"admit N per minute"| T["Signed access token (15 min)"]
    T --> BK["Booking flow (seat map, holds, payment)"]
    BK -.->|"sold out"| Q
```

Kaise kaam karta hai:

1. **Pre-queue**: sale se pehle aaye users ek waiting page pe (static HTML, CDN se, origin pe load nahi). Sale khulte hi in sab ko **random positions** (sab ek saath aaye the, toh fair yahi hai); baad mein aane wale FIFO piche lagte hain.
2. Queue service har user ka position Redis mein rakhta hai (sorted set by join order/random rank). Client har 10–30 s (jitter ke saath) status poll karta hai.
3. **Admission rate** = jitne users booking flow sambhal sake aur jitni inventory bachi ho (jaise 2,000 users/min). Admitted user ko **signed access token** (event id, user id, expiry 15 min); gateway booking APIs pe token verify karta hai.
4. Inventory khatam → queue ko "sold out" bata do, log bekaar wait na karein. Holds expire hoke seats wapas aayi → aur admit karo.
5. **Bots aur abuse**: login required, per-account aur per-payment-method ticket limits, CAPTCHA / device signals, per-IP rate limits ([hld-20](#/topic/hld-20)), token ek user/device se bound.

Fayde: booking service ko predictable load, DB contention bounded, users ko position aur ETA dikhta hai (refresh storm kam), aur fairness. Bade ticketing platforms aur cloud providers (managed waiting-room products) yahi pattern use karte hain.

::: interview
"10 lakh log ek saath 50,000 seats ke liye aaye toh?" ka jawab sirf "autoscale" nahi hai. Bolo: "Contention inventory rows pe hai, jo autoscale se nahi badhti. Isliye waiting room se admission control: booking flow mein utne hi users jitne system aur inventory handle kar sake, signed tokens ke saath; baaki ko CDN-served queue page aur position."
:::

### 5. Search, browse aur seat map caching

Browse traffic booking se 100× zyada hai, aur thoda stale chalega:

- **Event/show listings**: `city:date:category` keys pe Redis cache (TTL kuch minute), catalog change pe invalidate. Images aur static assets CDN pe ([hld-06](#/topic/hld-06)).
- **Search**: Elasticsearch/OpenSearch index (title, cast, language, genre, city), catalog changes ka CDC/Kafka se index update ([hld-25](#/topic/hld-25)).
- **Seat layout** (static: rows, seat ids, categories): layout version ke saath CDN pe, hamesha cached.
- **Seat availability**: per show ek compact **bitmap / status array** Redis mein (200 seats = kuch sau bytes; 60K seats = ~15 KB at 2 bits per seat). Booking events (held/booked/released) Kafka se ise update karte hain. Client ko layout (cached) + availability (few seconds stale) alag milte hain.
- Hot show pe availability ko short TTL (1–2 s) ke saath CDN/edge pe bhi cache kar sakte ho; 200K reads/s edge pe absorb ho jaayengi.
- **Stale seat map theek hai** kyunki final truth hold ke waqt DB ka conditional update hai. Worst case: user ne "available" seat pe click kiya, `409` aaya, UI us seat ko grey karke baaki suggest kare ("F12 just got taken, F14 available").

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Hold storage | Redis key with TTL | DB row with `hold_until` (lazy expiry + sweeper) | **DB row**: one source of truth, transactional with bookings; load is small. Redis only as a front filter on hot events |
| Concurrency control | Pessimistic `FOR UPDATE` | Optimistic version / conditional update | **Conditional update** in one transaction, rows in id order; `booked_seats` PK as a backstop |
| Shard key | event_id / user_id | show_id | **show_id**: all seats of a show on one shard → single-shard transactions |
| Payment | Synchronous inside the hold call | Async with webhooks + reconciliation | **Async**: gateway is slow and flaky; idempotent confirm, reconciliation job |
| Late payment after expiry | Always refund | Book if seats are still free, else refund | **Book if possible**, else automatic refund; hold extended at checkout to make this rare |
| Hot events | Autoscale everything | Virtual waiting room + admission tokens | **Waiting room**: contention is on rows, not servers; fairness and bot control |
| Seat map freshness | Read from DB every time | Cached bitmap, few seconds stale | **Cached**: final check happens at hold time anyway |

## Failures, bottlenecks and scaling

**What breaks at 10×**: browse is cache/CDN, scales easily. Booking DB: more shards by show_id (shows are independent). The hottest single show is the real limit: a 60K-seat concert ki saari rows ek shard pe. Fix: waiting-room admission rate, sections ko sub-partitions mein todna (section-level rows/locks), aur holds ko short rakhna.

**Hot partition**: ek mega event ka shard baaki shows ke bookings ko slow na kare → mega events ko **dedicated shard / DB** pe pehle se place karo (sale_opens_at pata hota hai), pre-warm caches, extra read replicas for its seat map.

**Failure scenarios**:

| Failure | Impact | Recovery |
|---|---|---|
| Inventory DB primary down | Holds/confirm fail | Failover to sync replica (no lost commits); clients retry with idempotency keys |
| Payment gateway slow/down | Payments pending | Holds extended at checkout; reconciliation; route to backup gateway; stop admitting new users from the waiting room |
| Webhook lost | Booking stuck in PENDING_PAYMENT | Reconciliation job polls gateway status |
| Sweeper down | Expired holds look HELD on the map | Correctness unaffected (lazy expiry); seat map slightly wrong until it recovers |
| Redis (seat map) down | Seat map reads hit DB | Serve layout + "availability loading", rate-limit DB fallback, rebuild bitmap from DB |
| Bot attack on a hot sale | Real users lose | Waiting room, CAPTCHA, per-account limits, token binding, anomaly detection |
| Double-booking bug in code | Two bookings for one seat | `booked_seats` PK rejects the second insert; alert |

**Monitoring**: hold success vs 409 rate per show, hold → payment conversion, payment pending age (p99), reconciliation corrections count, expired holds per minute, DB lock wait time and connection pool usage, waiting-room queue length and admission rate, and a hard alert on any `booked_seats` constraint violation.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: reserved vs GA, scale, hold time, payment, hot events |
| 5–9 | Estimates: browse ~2K–20K QPS, bookings ~10–200/s, inventory small, hot event 1M users → contention is the problem |
| 9–13 | APIs: browse, seat map, hold (idempotency key, 409), checkout, webhook, queue |
| 13–18 | Data model: show_seats (status, hold_until, version), bookings, booked_seats PK, shard by show_id |
| 18–24 | High-level: catalog + cache, booking service, payment, sweeper, waiting room |
| 24–38 | Deep dives: holds with expiry (Redis vs DB), double booking (pessimistic vs optimistic vs conditional), payment edge cases |
| 38–43 | Waiting room, seat map caching, failures |
| 43–45 | Recap |

**L4 answer must cover**: seat holds with an expiry, an atomic check-and-update (or `FOR UPDATE`) to prevent double booking, all-or-nothing multi-seat holds in one transaction, payment via gateway with webhook and hold release on failure/timeout, cached browse.

**L5 signals**: lazy expiry vs sweeper reasoning, Redis-vs-DB hold trade-off with the failover risk, lock ordering for deadlock avoidance, unique constraint as a backstop, late-payment and lost-webhook handling with reconciliation, waiting room with admission control, signed tokens and fairness, shard by show_id with mega-event placement, seat-map bitmaps.

**Common follow-ups**:

- *"General admission (no seat numbers) hai toh?"* Count-based inventory: `UPDATE ga_inventory SET available = available - :n WHERE show_id = ? AND available >= :n`; holds ek alag table mein count ke saath. Hot events pe counter ko kuch buckets mein shard kar sakte ho.
- *"User seats hold karke chhod deta hai, scalpers saari seats block kar dein?"* Per-user max seats, max active holds, hold time chhota, bot checks, waiting room token per user.
- *"Show cancel ho gaya?"* Show status CANCELLED, saare CONFIRMED bookings ke liye refund Saga (Kafka se batch), notifications.
- *"Do users ko seat map pe ek seat available dikhi, dono ne click kiya?"* Conditional update mein ek jeetega, doosre ko 409 aur UI turant us seat ko taken dikhaye.
- *"Seat map real-time chahiye?"* SSE/WebSocket se seat status deltas (hot shows pe), warna short polling; dono mein final check hold pe.

## Quick recap

- Ticket booking = **chhota data, bahut zyada contention**. Correctness (zero double booking) sabse upar.
- Inventory `show_seats(show_id, seat_id, status, hold_id, hold_until, version)`, **shard by show_id** → single-shard transactions.
- **Holds**: DB row with `hold_until`, lazy expiry (expired = free) + sweeper for tidiness; Redis TTL sirf hot-event front filter.
- **Double booking**: conditional `UPDATE ... WHERE status='AVAILABLE' OR hold_until < now()`, row count check, multi-seat in one transaction, rows in fixed order; `booked_seats` PK as backstop.
- Pessimistic `FOR UPDATE` = waiters queue; optimistic version = many failures under contention; conditional update = best fit here.
- **Payment**: async webhook + reconciliation, idempotent confirm, hold extended at checkout, late payment → book if free else auto-refund.
- **Hot events**: virtual waiting room (CDN page, positions, admission rate, signed tokens, bot limits).
- Browse/search cached (Redis, CDN, search index); seat map = static layout + cached availability bitmap, few seconds stale is fine.

::: card
@q Ticket booking system ka asli challenge kya hai?
@a Data chhota hai (ek show ki seats ek partition mein aa jaati hain), par contention bahut zyada: ek seat ke liye kai log. Isliye focus zero double booking, holds with expiry, payment ke failure cases, aur hot events pe admission control (waiting room) pe hai, sharding pe kam.
:::

::: card
@q Seat hold ke liye Redis TTL vs DB row with hold_until mein kya choose karoge?
@a Load chhota hai toh DB row with hold_until: ek source of truth, holds aur bookings same transaction mein, durability. Expiry lazy: query hold_until < now wali seat ko free maanti hai, sweeper sirf tidy karta hai. Redis TTL fast aur auto-expire hai par do sources of truth, aur async replication failover pe holds lose ho sakte hain. Redis sirf hot-event front filter ke liye.
:::

::: card
@q Double booking rokne ke teen tareeke kaunse hain aur tum kaunsa chunoge?
@a Pessimistic (SELECT FOR UPDATE, rows fixed order mein), optimistic (version column, 0 rows = conflict), aur conditional update (UPDATE ... WHERE status = AVAILABLE OR hold_until < now, row count check). Seat inventory ke liye conditional update: ek statement, losers turant fail, waiters ki queue nahi. Backstop: booked_seats ka (show_id, seat_id) primary key.
:::

::: card
@q Multi-seat hold all-or-nothing kaise banate ho?
@a Saari seats ka conditional update ek transaction mein; updated rows ka count requested seats ke barabar nahi toh rollback aur 409 with unavailable seats. Rows hamesha same order (seat id) mein lock karo taaki do transactions ek doosre ka wait karke deadlock na banayein.
:::

::: card
@q Lazy expiry kya hai aur kyun achhi hai?
@a Expired hold ko alag job se free karne ka wait nahi; hold ki condition hi "AVAILABLE ya HELD with hold_until < now" ko free maanti hai. Sweeper down ya slow ho tab bhi correctness pe asar nahi, bas seat map thoda purana dikhega. Sweeper sirf state saaf aur map accurate rakhta hai.
:::

::: card
@q Payment success ka webhook hold expire hone ke baad aaya toh?
@a Confirm conditional hai: seats abhi bhi free ya isi hold ki hain toh book kar do. Kisi aur ne le li toh booking REFUND_PENDING aur automatic refund. Isse kam karne ke liye hold ko checkout pe extend karo aur hold window gateway timeout se bada rakho.
:::

::: card
@q Webhook kabhi na aaye toh booking ka kya hoga?
@a Sirf webhook pe bharosa nahi. Reconciliation job PENDING_PAYMENT bookings ke liye gateway ka status API poll karta hai aur final state (confirm ya fail + release) set karta hai. Webhook aur reconciliation dono idempotent confirm call karte hain.
:::

::: card
@q Virtual waiting room kaise kaam karta hai?
@a Hot event ke users pehle CDN-served queue page pe; queue service har user ko position deta hai (sale ke pehle aaye users ko random, baad walon ko FIFO). Booking flow mein utne hi users admit hote hain jitne system aur bachi inventory sambhal sake, signed short-lived access token ke saath jo gateway verify karta hai. Bots ke liye login, per-account limits, CAPTCHA.
:::

::: card
@q Hot event pe sirf autoscaling kyun kaafi nahi?
@a Bottleneck app servers nahi, inventory rows hain: 50K seats ke liye 10 lakh log same rows pe lock contention banayenge. Servers badhane se rows nahi badhti. Admission control (waiting room) contention ko bound karta hai aur fairness bhi deta hai.
:::

::: card
@q Seat map ko DB se har baar kyun nahi padhte?
@a Hot show pe lakhon users har kuch second refresh karte hain: 100K+ reads/s ek show pe. Static layout CDN pe, availability ek compact bitmap Redis (ya edge pe 1–2 s TTL) mein, booking events se update. Thoda stale theek hai kyunki final check hold ke waqt DB conditional update karta hai; loser ko 409 milta hai.
:::

::: card
@q Inventory ka shard key show_id kyun?
@a Ek show ki saari seats, holds aur bookings ek shard pe hon toh multi-seat hold ek single-shard ACID transaction hai, distributed transaction ki zaroorat nahi. Shows ek doosre se independent hain, toh load naturally spread hota hai; mega events ko pehle se dedicated shard pe rakh sakte ho.
:::

::: quiz
@q Ek show ke liye 10 log ek saath seats A1+A2 hold karne ki koshish karte hain. Kaunsa approach exactly ek winner guarantee karta hai bina waiters ki lambi queue ke?
@options
- Pehle SELECT status, phir app mein check, phir UPDATE bina condition
- Conditional UPDATE ... WHERE status = 'AVAILABLE' (ya expired hold) ek transaction mein, row count check
- Har request se pehle 100 ms sleep
- Client side pe seat ko disable karna
@answer 2
@explain Check aur update ek atomic statement mein hain; jo pehle commit kare woh jeetega, baaki ko 0 rows milenge. Pehla option classic check-then-act race hai.
:::

::: quiz
@q Hold expire ho gaya par sweeper job 5 minute se band hai. Kya naya user un seats ko hold kar paayega?
@options
- Nahi, sweeper ke bina seats kabhi free nahi hongi
- Haan, kyunki hold condition hold_until < now wali seat ko free maanti hai (lazy expiry)
- Sirf admin manually free karega
- Sirf agar Redis TTL ho
@answer 2
@explain Lazy expiry correctness ko sweeper se independent bana deta hai; sweeper sirf state tidy karta hai aur seat map accurate rakhta hai.
:::

::: quiz
@q Multi-seat hold mein deadlock se bachne ke liye kya karna chahiye?
@options
- Isolation level SERIALIZABLE karo
- Seats hamesha ek fixed order (jaise seat id) mein lock/update karo
- Har seat alag transaction mein
- Locks hata do
@answer 2
@explain Do transactions agar seats ulte order mein lock karein toh ek doosre ka wait karke deadlock. Same order mein locking se cycle ban hi nahi sakti.
:::

::: quiz
@q Redis TTL holds ka sabse bada correctness risk kya hai?
@options
- Redis bahut slow hai
- Primary failover pe async replication se recent holds lose ho sakte hain, aur holds/bookings do jagah rehte hain
- TTL kaam nahi karta
- Redis mein multi-key operations nahi hote
@answer 2
@explain Lost holds ka matlab do users ko same seat "held" dikh sakti hai. Isliye final confirm hamesha DB pe conditional check ke saath, aur ek source of truth prefer karo.
:::

::: quiz
@q Payment gateway ka success webhook kabhi nahi aaya. System kaise recover kare?
@options
- Booking hamesha PENDING mein chhod do
- User ko dobara pay karne bolo
- Reconciliation job gateway ka status API poll karke booking confirm ya fail kare
- Seats turant kisi aur ko de do bina check
@answer 3
@explain Webhooks lose ho sakte hain. Periodic reconciliation pending payments ka final state gateway se laata hai, idempotent confirm ke saath.
:::

::: quiz
@q 10 lakh users ek concert ki 50,000 seats ke liye ek saath aaye. Sabse effective protection?
@options
- Booking service ko 100× autoscale
- Virtual waiting room se controlled admission with signed access tokens
- Seat map hata do
- Sirf pehle 50,000 requests accept, baaki 500 error
@answer 2
@explain Contention inventory rows pe hai jo autoscale se nahi badhti. Waiting room load ko bound karta hai, fairness deta hai aur bots ko limit karta hai.
:::

::: quiz
@q booked_seats table pe PRIMARY KEY (show_id, seat_id) kyun rakhte hain jab app logic already conditional updates karta hai?
@options
- Query fast karne ke liye sirf
- Last line of defence: app bug ho tab bhi DB ek seat pe do bookings insert nahi hone dega
- Payment ke liye zaroori hai
- Sharding ke liye
@answer 2
@explain Defence in depth. Constraint violation pe insert fail hoga aur alert jaayega, double booking customer tak nahi pahunchegi.
:::
