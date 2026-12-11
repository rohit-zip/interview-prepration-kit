# Machine coding: Car Rental

Car rental sunne mein CRUD lagta hai: branches, gaadiyan, bookings. Par interviewer is problem mein teen cheezein dhoondh raha hota hai, aur teeno mein log fisalte hain:

1. **Time ranges**: "Fri 10:00 se Sun 10:00" aur "Sun 10:00 se Sun 14:00" overlap karte hain ya nahi? Half-open `[start, end)` na bolo toh back-to-back bookings reject ho jaati hain, ya ulta double booking ho jaati hai. Aur overlap check har booking pe poori list scan kare toh wo O(n) hai, jabki `TreeMap` se O(log n).
2. **Paisa aur calendar ek saath**: per started hour billing, weekend surcharge (kaunsa ghanta weekend ka hai, ye team ke time zone mein decide hota hai), long-rental discount, late fee, cancellation fee. `double` aur `LocalDateTime.now()` dono yahan seedha galat output dete hain.
3. **Search-then-book race**: do users ne ek saath search kiya, dono ko last SEDAN "available" dikha, dono ne book dabaya. Sirf ek jeetna chahiye. Search ka result sirf **advisory** hai; asli faisla booking ke waqt vehicle ke lock ke andar dobara check karke hota hai.

Ye chapter [lld-04](#/topic/lld-04) ke 90-minute process se poora solution banata hai. `Clock`, `BigDecimal`, enums aur custom exceptions ki basics [mc-02](#/topic/mc-02) mein hain; yahan sirf unka use dikhega. Interval overlap wala `TreeMap` trick live round [mc-f02](#/topic/mc-f02) (meeting room booking) mein bhi aata hai.

## Problem statement

> Ek self-drive car rental company ka backend banao. Company ki kai branches hain (har shehar mein ek). Har branch pe gaadiyan hain, har gaadi ka ek type hai (HATCHBACK, SEDAN, SUV, BIKE). Customer ek branch, ek type aur ek time range chunta hai; system available gaadiyan dikhata hai, price batata hai aur booking karta hai. Gaadi pickup hoti hai, wapas aati hai, late aaye toh fee lagti hai, aur booking cancel bhi ho sakti hai.

### Must-haves

1. **Setup**: branch add karo, vehicle add karo (id, branch, type), aur **price per type per branch** set karo (BLR mein SEDAN 250/hour, PNQ mein 220/hour).
2. **Search**: branch + type + time range `[start, end)` → available vehicles, **price ke hisaab se sorted, phir vehicle id**. Har result ke saath poora price breakdown.
3. **Book**: ek specific vehicle book karo. Ek vehicle ki do active bookings kabhi overlap na karein. Overlap check O(log n).
4. **Book any**: "koi bhi SEDAN de do": vehicle selection strategy (cheapest pehle, tie pe lowest id).
5. **Pricing**: per started hour × hourly rate, plus pricing rules as a Strategy: weekend surcharge, long-rental discount. Money `BigDecimal` mein.
6. **Lifecycle**: `BOOKED → PICKED_UP → RETURNED`, ya `BOOKED → CANCELLED`. Galat transition reject.
7. **Late return fee**: injected `Clock` se. Grace period ke baad har started late hour ka fee.
8. **Cancellation policy**: start se X ghante pehle tak free, uske baad fee.
9. **Concurrency**: do users ek hi instant pe last SEDAN ke liye overlapping time book karein toh exactly ek jeete.

### Good-to-haves

- Vehicle maintenance blocks (us time koi booking nahi). *(built)*
- Booking history per user. *(built)*
- Revenue report per branch. *(built)*
- One-way rental: ek branch se uthao, doosri pe chhodo. *(Extensions mein)*
- Buffer time between bookings (safai, fuel), no-show handling, dynamic pricing. *(Extensions mein)*

### Interface

```text
addBranch(id, city, zone)
setPrice(branchId, type, hourlyRate)
addVehicle(vehicleId, branchId, type [, premiumRate])
search(branchId, type, start, end)          -> List<Quote>   sorted by total, then vehicle id
book(userId, vehicleId, start, end)         -> Booking
bookAny(userId, branchId, type, start, end) -> Booking       uses VehicleSelectionStrategy
blockForMaintenance(vehicleId, start, end)  -> blockId
pickUp(bookingId) / returnVehicle(bookingId) / cancel(bookingId)
history(userId)                             -> List<Booking>
revenueByBranch()                           -> Map<branchId, amount>
```

## Clarifying questions

| Question | Humara assumption |
|---|---|
| Time range inclusive hai ya exclusive? | **Half-open `[start, end)`**. Ek booking Sun 10:00 pe khatam, agli Sun 10:00 se shuru: allowed. Overlap tabhi jab `a.start < b.end && b.start < a.end`. |
| Billing per hour ya per day? | **Per started hour**. 2h10m = 3 hours. Day-wise pricing (24h block) extension hai; design wahi rehta hai, sirf `billableHours` aur rate badlenge. |
| Price kahan set hota hai? | Per type per branch (hourly rate). Ek vehicle pe optional **premium rate override** (naya model, sunroof). Isse "cheapest SEDAN" ka matlab banta hai. |
| Weekend kaun decide karega, aur kis time zone mein? | Branch ka `ZoneId` (sab branches `Asia/Kolkata`). Har billed hour ka **start** jis din pe pade, wahi uska din. Sat/Sun ke hours pe 20% surcharge. |
| Discount aur surcharge kaise mix hote hain? | Long-rental discount (≥ 72 billed hours pe 10%) **base** pe lagta hai, surcharge pe nahi. Rules ek list mein, har rule ek line item deta hai; total = base + line items. |
| Price kab freeze hota hai? | Booking ke waqt. Baad mein branch ka rate badle toh purani booking ka price nahi badalta. |
| Late fee? | 30 min grace. Usse zyada late toh **har started late hour × hourly rate × 1.5**, `end` se gin ke. Early return pe refund nahi. |
| Cancellation? | Sirf `BOOKED` state se. Start se ≥ 24h pehle free, warna price ka 25%. Picked-up booking cancel nahi hoti. |
| Pickup kab allowed? | `[start, end)` ke andar. Start se pehle "too early", end ke baad no-show (extension). |
| Booking kab tak ki? | `start` past mein nahi, `end > start`, max 30 din. |
| Multiple currencies? | Nahi, sab INR. Scale 2, `HALF_EVEN`. |
| Persistence / payments? | Out of scope. In-memory, payment pehle se ho gaya maan lo. |

::: tip
Pehle 5 minute mein ye bol do: "Ranges half-open hain, billing per started hour, time ek injected `Clock` se, money `BigDecimal` mein." Interviewer ke chaar sabse common follow-ups (boundary, rounding, time zone, test kaise karoge) wahin khatam.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Branch` | Value object (record) | Id, city, `ZoneId` (weekend kis zone mein ginna hai) |
| `Vehicle` | Value object (record) | Id, branch, `VehicleType`, optional premium rate |
| `VehicleCalendar` | Entity (per vehicle) | `TreeMap<start, Slot>` of bookings + maintenance blocks, aur vehicle ka **lock** |
| `Slot` | Value object (record) | `[start, end)` + ref (booking id ya maintenance id) |
| `Booking` | Entity | Immutable facts (user, vehicle, range, frozen `Quote`) + ek `volatile` `BookingState` snapshot |
| `BookingState`, `BookingStatus` | Value object + enum | Status, late fee, cancel fee; enum allowed transitions jaanta hai |
| `PricingEngine` + `PricingRule` (`WeekendSurcharge`, `LongRentalDiscount`) | Strategy | Started hours × rate, phir rules se line items |
| `Quote`, `LineItem` | Value objects | Price breakdown jo search aur booking dono dikhate hain |
| `VehicleSelectionStrategy` (`CheapestFirst`) | Strategy | "Any SEDAN" ke candidates ka order |
| `CancellationPolicy` (`FreeUntilCutoff`), `LateFeePolicy` | Policy | Fee kitna, clock ke hisaab se |
| `RentalService` | Service | Registry, validation, search, book, lifecycle, reports |
| `RentalException` (+ `NotAvailableException`, `InvalidTransitionException`) | Exceptions | Domain errors with context |

```mermaid
classDiagram
    class RentalService
    class PricingRule
    <<interface>> PricingRule
    class VehicleSelectionStrategy
    <<interface>> VehicleSelectionStrategy
    class CancellationPolicy
    <<interface>> CancellationPolicy
    RentalService "1" *-- "0..*" Branch
    RentalService "1" *-- "0..*" Vehicle
    RentalService "1" *-- "0..*" Booking
    Vehicle "1" -- "1" VehicleCalendar
    VehicleCalendar "1" *-- "0..*" Slot
    Booking --> Quote : frozen price
    RentalService --> PricingEngine
    PricingEngine o-- PricingRule
    PricingRule <|.. WeekendSurcharge
    PricingRule <|.. LongRentalDiscount
    RentalService --> VehicleSelectionStrategy
    VehicleSelectionStrategy <|.. CheapestFirst
    RentalService --> CancellationPolicy
    CancellationPolicy <|.. FreeUntilCutoff
```

`VehicleCalendar` is design ka dil hai: ek vehicle ki saari reservations (bookings aur maintenance) ek `TreeMap` mein, aur usi vehicle ka ek lock jo calendar **aur** us vehicle ki bookings ke state changes dono ko guard karta hai. Alag vehicles alag locks, toh BLR-S1 aur BLR-S2 ki bookings parallel chalti hain.

## Design decisions and patterns

### 1. Half-open ranges aur `TreeMap` overlap check

Har vehicle ka calendar `TreeMap<Instant, Slot>` hai, key = slot ka start. Slots aapas mein kabhi overlap nahi karte (ye invariant hum khud maintain karte hain), isliye naye `[start, end)` ke liye sirf **do padosi** dekhne hain:

- `floorEntry(start)`: jo slot hamare start pe ya usse pehle shuru hua. Agar uska `end > start`, toh wo hamare andar ghus raha hai.
- `ceilingEntry(start)`: jo slot hamare start pe ya baad mein shuru hua. Agar uska `start < end`, toh hum uske andar ghus rahe hain.

Dono `O(log n)`. Baaki slots check karne ki zaroorat nahi: jo floor se pehle shuru hue wo floor se pehle khatam bhi ho gaye (non-overlap invariant), aur jo ceiling ke baad shuru hote hain wo ceiling ke start se bhi aage hain.

| Existing slot | Naya request | `floor`/`ceiling` check | Result |
|---|---|---|---|
| `[Fri 10:00, Sun 10:00)` | `[Sat 09:00, Sat 12:00)` | floor = Fri 10:00, end Sun 10:00 > Sat 09:00 | conflict |
| `[Fri 10:00, Sun 10:00)` | `[Sun 10:00, Sun 14:00)` | floor = Fri 10:00, end Sun 10:00 > Sun 10:00? nahi | free (back-to-back) |
| `[Sun 10:00, Sun 14:00)` | `[Sat 20:00, Sun 11:00)` | ceiling = Sun 10:00 < Sun 11:00 | conflict |

Maintenance block bhi wahi `Slot` hai (ref `M1`), toh search aur booking ko alag se maintenance check nahi karna padta.

::: warn
Closed ranges (`<=`) ka bug sabse common hai: `[Fri 10, Sun 10]` aur `[Sun 10, Sun 14]` "overlap" ho jaate hain aur back-to-back booking reject. Ulta galti (`<` ki jagah `<=` doosri side) double booking deti hai. Ek baar formula bolo, `a.start < b.end && b.start < a.end`, aur `floor`/`ceiling` usi se derive karo.
:::

### 2. Pricing: per started hour + rules as Strategy

`PricingEngine.quote()` do kaam karta hai:

1. `billableHours = ceil(seconds / 3600)` aur `base = rate × hours`.
2. Har `PricingRule` ko ek `PricingContext` (start, hours, rate, base, zone) deta hai. Rule ya toh ek `LineItem` lautata hai (label + signed amount) ya kuch nahi.

`WeekendSurcharge` har billed hour ka start branch ke zone mein convert karke din dekhta hai. `LongRentalDiscount` base pe percent. Rules ka **order aur base explicit** hai: dono rules base/rate pe kaam karte hain, ek doosre ke output pe nahi, toh order se total nahi badalta. Agar business "discount surcharge ke baad lagao" bole, toh ye ek line ka change hai aur clarify karna chahiye.

Kyun list of rules, Decorator nahi? Decorator (`new Weekend(new Discount(new Base()))`) bhi chalega, par line items (customer ko breakdown dikhana) aur rules ko config se on/off karna list mein aasaan hai. Pattern details: [lld-09](#/topic/lld-09).

`Quote` booking ke saath **freeze** hota hai. Late fee bhi quote ka `hourlyRate` use karta hai, current price nahi. Rate badalna purani bookings ko kabhi nahi chhoota.

### 3. Selection strategy aur "any SEDAN"

`VehicleSelectionStrategy.rank(candidates)` ek **ordered list** lautata hai, ek vehicle nahi. Wajah: search ke baad, book se pehle, koi aur wahi gaadi le sakta hai. `bookAny` list mein ek-ek karke `book()` try karta hai; `NotAvailableException` aaye toh agla candidate. Single pick lautaate toh race haarne pe user ko "not available" mil jaata, jabki doosri SEDAN khaali padi hai.

`CheapestFirst`: total price, phir vehicle id. Kal "least used first" (gaadiyon ka wear barabar) ya "jo gaadi pehle se us branch pe khadi hai" chahiye toh nayi class, service untouched.

### 4. Lifecycle: enum transitions + immutable state snapshot

`BookingStatus.canMoveTo(next)` allowed transitions ek jagah rakhta hai:

```mermaid
stateDiagram-v2
    [*] --> BOOKED
    BOOKED --> PICKED_UP : pickUp in start-end window
    BOOKED --> CANCELLED : cancel, fee by policy
    PICKED_UP --> RETURNED : return, late fee by clock
    RETURNED --> [*]
    CANCELLED --> [*]
```

`Booking` ke immutable fields (user, vehicle, range, quote) `final` hain. Badalne wali cheezein (status, late fee, cancel fee, returnedAt) ek **immutable record `BookingState`** mein, jo `volatile` field mein poora replace hota hai. Writer hamesha vehicle ke lock ke andar likhta hai; reader (revenue report, history) bina lock ke padhta hai aur hamesha ek consistent snapshot dekhta hai, kabhi "status RETURNED par late fee abhi set nahi hua" jaisa adha state nahi.

### 5. Policies injected, time injected

`CancellationPolicy`, `LateFeePolicy`, `PricingEngine`, `VehicleSelectionStrategy` aur `Clock` sab constructor se aate hain. Demo mein `MutableClock` ([mc-02](#/topic/mc-02) wala) jise hum `set()` karke Fri 10:05 se Sun 12:40 tak le jaate hain. Kisi bhi method mein `Instant.now()` nahi, toh output har run same.

### 6. Lock per vehicle, search bina lock ke

Booking ka invariant "is vehicle ke slots overlap nahi karte" ek vehicle tak seemit hai, toh lock bhi us scope ka: `VehicleCalendar.lock`. `book`, `cancel`, `pickUp`, `returnVehicle`, `blockForMaintenance` sab usi lock mein. `search` har vehicle ka `isFree` call karta hai jo thodi der ke liye wahi lock leta hai (TreeMap thread-safe nahi), par search kuch reserve **nahi** karta. Iska natija neeche Concurrency mein.

### Jo humne jaan-boojh ke nahi kiya

- **Global `synchronized` service**: correct, par BLR ki ek booking PNQ ki booking ko bhi rok degi.
- **Search pe "hold"**: search ko lock ya reserve karne do toh har browse karne wala user gaadi block karega. Hold chahiye toh alag `hold(…, ttl)` API (BookMyShow wala, [lld-m05](#/topic/lld-m05)).
- **`Vehicle` ki subclasses** (`Sedan`, `Suv`): behaviour type pe nahi badalta, sirf price. Enum + price table kaafi hai.
- **Per-day status array (`boolean[365]`)**: hourly bookings ke saath kaam nahi karta, aur saal badalte hi toot-ta hai.
- **Singleton service**: `main` mein ek instance banake inject.

### SOLID notes

- **SRP**: price `PricingEngine` mein, overlap `VehicleCalendar` mein, fees policies mein, orchestration service mein.
- **OCP**: naya pricing rule, selection strategy ya cancellation policy = nayi class.
- **LSP**: har `PricingRule` ka contract same: context lo, signed line item do ya empty. Koi rule total ko seedha nahi chhoota.
- **DIP**: service interfaces jaanti hai; concrete policies `main` (composition root) chunta hai.

## Java code

Poora solution ek file mein. Round mein ise `model/` (Branch, Vehicle, Booking, Slot), `pricing/`, `policy/`, `service/` packages mein todna; yahan ek `Main` taaki seedha run ho.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;

public class Main {
    // ========== time: an injected clock we can move by hand ==========
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void set(Instant t) {
            if (t.isBefore(now)) throw new IllegalArgumentException("time only moves forward");
            now = t;
        }

        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
    }

    // ========== exceptions ==========
    static class RentalException extends RuntimeException {
        RentalException(String message) { super(message); }
    }

    static class NotAvailableException extends RentalException {
        NotAvailableException(String message) { super(message); }
    }

    static class InvalidTransitionException extends RentalException {
        InvalidTransitionException(String message) { super(message); }
    }

    // ========== value objects ==========
    enum VehicleType { HATCHBACK, SEDAN, SUV, BIKE }

    record Branch(String id, String city, ZoneId zone) {}

    // rateOverride != null means a premium vehicle that ignores the branch's price for its type.
    record Vehicle(String id, String branchId, VehicleType type, BigDecimal rateOverride) {}

    record LineItem(String label, BigDecimal amount) {}

    record Quote(String vehicleId, long hours, BigDecimal hourlyRate, BigDecimal base, List<LineItem> adjustments,
                 BigDecimal total) {
        String breakdown() {
            StringBuilder sb = new StringBuilder(hours + "h x " + hourlyRate + " = " + base);
            for (LineItem li : adjustments)
                sb.append(", ").append(li.label()).append(' ').append(li.amount().signum() >= 0 ? "+" : "").append(li.amount());
            return sb.append(" => ").append(total).toString();
        }
    }

    // ========== pricing: per started hour, plus pluggable rules (Strategy) ==========
    record PricingContext(Instant start, long hours, BigDecimal hourlyRate, BigDecimal base, ZoneId zone) {}

    interface PricingRule { Optional<LineItem> apply(PricingContext ctx); }

    // Every billed hour whose START falls on a weekend day costs `percent` more.
    record WeekendSurcharge(Set<DayOfWeek> days, BigDecimal percent) implements PricingRule {
        public Optional<LineItem> apply(PricingContext ctx) {
            long weekendHours = 0;
            for (long i = 0; i < ctx.hours(); i++) {
                DayOfWeek d = ctx.start().plus(Duration.ofHours(i)).atZone(ctx.zone()).getDayOfWeek();
                if (days.contains(d)) weekendHours++;
            }
            if (weekendHours == 0) return Optional.empty();
            BigDecimal amt = ctx.hourlyRate().multiply(BigDecimal.valueOf(weekendHours)).multiply(percent)
                    .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_EVEN);
            return Optional.of(new LineItem("weekend " + percent + "% (" + weekendHours + "h)", amt));
        }
    }

    // Rentals of at least `minHours` billed hours get `percent` off the base price.
    record LongRentalDiscount(long minHours, BigDecimal percent) implements PricingRule {
        public Optional<LineItem> apply(PricingContext ctx) {
            if (ctx.hours() < minHours) return Optional.empty();
            BigDecimal amt = ctx.base().multiply(percent).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_EVEN);
            return Optional.of(new LineItem("long rental -" + percent + "%", amt.negate()));
        }
    }

    static final class PricingEngine {
        private final List<PricingRule> rules;

        PricingEngine(List<PricingRule> rules) { this.rules = List.copyOf(rules); }

        static long billableHours(Instant start, Instant end) {          // every started hour is billed
            long seconds = Duration.between(start, end).getSeconds();
            return (seconds + 3599) / 3600;
        }

        Quote quote(String vehicleId, BigDecimal rate, Instant start, Instant end, ZoneId zone) {
            long hours = billableHours(start, end);
            BigDecimal base = rate.multiply(BigDecimal.valueOf(hours)).setScale(2, RoundingMode.HALF_EVEN);
            PricingContext ctx = new PricingContext(start, hours, rate, base, zone);
            List<LineItem> items = new ArrayList<>();
            BigDecimal total = base;
            for (PricingRule r : rules) {
                Optional<LineItem> li = r.apply(ctx);
                if (li.isPresent()) { items.add(li.get()); total = total.add(li.get().amount()); }
            }
            return new Quote(vehicleId, hours, rate, base, List.copyOf(items), total);
        }
    }

    // ========== policies ==========
    interface VehicleSelectionStrategy { List<Quote> rank(List<Quote> candidates); }

    static final class CheapestFirst implements VehicleSelectionStrategy {
        public List<Quote> rank(List<Quote> candidates) {
            List<Quote> out = new ArrayList<>(candidates);
            out.sort(Comparator.comparing(Quote::total).thenComparing(Quote::vehicleId));
            return out;
        }
    }

    interface CancellationPolicy { BigDecimal fee(Booking b, Instant now); }

    // Free if cancelled at least `freeBefore` ahead of the start, otherwise `percent` of the price.
    record FreeUntilCutoff(Duration freeBefore, BigDecimal percent) implements CancellationPolicy {
        public BigDecimal fee(Booking b, Instant now) {
            if (!now.isAfter(b.start.minus(freeBefore))) return BigDecimal.ZERO.setScale(2);
            return b.quote.total().multiply(percent).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_EVEN);
        }
    }

    // Late by more than `grace`: every started late hour costs hourlyRate x multiplier.
    record LateFeePolicy(Duration grace, BigDecimal multiplier) {
        BigDecimal fee(Booking b, Instant returnedAt) {
            Duration late = Duration.between(b.end, returnedAt);
            if (late.compareTo(grace) <= 0) return BigDecimal.ZERO.setScale(2);
            long lateHours = PricingEngine.billableHours(b.end, returnedAt);
            return b.quote.hourlyRate().multiply(multiplier).multiply(BigDecimal.valueOf(lateHours))
                    .setScale(2, RoundingMode.HALF_EVEN);
        }
    }

    // ========== booking: immutable facts + one volatile, immutable state snapshot ==========
    enum BookingStatus {
        BOOKED, PICKED_UP, RETURNED, CANCELLED;

        boolean canMoveTo(BookingStatus next) {
            return switch (this) {
                case BOOKED -> next == PICKED_UP || next == CANCELLED;
                case PICKED_UP -> next == RETURNED;
                case RETURNED, CANCELLED -> false;
            };
        }
    }

    record BookingState(BookingStatus status, BigDecimal lateFee, BigDecimal cancelFee, Instant returnedAt) {
        static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2);
        static BookingState booked() { return new BookingState(BookingStatus.BOOKED, ZERO, ZERO, null); }
    }

    static final class Booking {
        final String id, userId, vehicleId, branchId;
        final Instant start, end;
        final Quote quote;                                  // price is frozen at booking time
        private volatile BookingState state = BookingState.booked();   // written only under the vehicle lock

        Booking(String id, String userId, Vehicle v, Instant start, Instant end, Quote quote) {
            this.id = id; this.userId = userId; this.vehicleId = v.id(); this.branchId = v.branchId();
            this.start = start; this.end = end; this.quote = quote;
        }

        BookingState state() { return state; }

        void moveTo(BookingState next) {
            if (!state.status().canMoveTo(next.status()))
                throw new InvalidTransitionException(id + " cannot go " + state.status() + " -> " + next.status());
            state = next;
        }

        BigDecimal revenue() {                              // what the business actually earns from this booking
            BookingState s = state;
            return switch (s.status()) {
                case RETURNED -> quote.total().add(s.lateFee());
                case CANCELLED -> s.cancelFee();
                case BOOKED, PICKED_UP -> BookingState.ZERO;
            };
        }
    }

    // ========== per-vehicle calendar: TreeMap of half-open slots, guarded by the vehicle's lock ==========
    record Slot(Instant start, Instant end, String ref) {}  // ref = booking id or maintenance block id

    static final class VehicleCalendar {
        final ReentrantLock lock = new ReentrantLock();
        private final TreeMap<Instant, Slot> slots = new TreeMap<>();      // key = slot start

        // O(log n): only the slot starting just before `start` and the one starting at/after it can overlap.
        boolean isFree(Instant start, Instant end) {
            lock.lock();
            try {
                Map.Entry<Instant, Slot> before = slots.floorEntry(start);
                if (before != null && before.getValue().end().isAfter(start)) return false;
                Map.Entry<Instant, Slot> after = slots.ceilingEntry(start);
                return after == null || !after.getKey().isBefore(end);
            } finally {
                lock.unlock();
            }
        }

        void add(Slot s) { slots.put(s.start(), s); }       // caller holds the lock and has checked isFree
        void remove(Instant start) { slots.remove(start); }

        List<Slot> snapshot() {
            lock.lock();
            try { return List.copyOf(slots.values()); } finally { lock.unlock(); }
        }
    }

    // ========== service ==========
    static final class RentalService {
        private static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);
        private static final Duration MAX_RENTAL = Duration.ofDays(30);

        private final Clock clock;
        private final PricingEngine pricing;
        private final VehicleSelectionStrategy selection;
        private final CancellationPolicy cancellation;
        private final LateFeePolicy lateFee;
        private final Map<String, Branch> branches = new ConcurrentHashMap<>();
        private final Map<String, Map<VehicleType, BigDecimal>> prices = new ConcurrentHashMap<>();
        private final Map<String, Vehicle> vehicles = new ConcurrentHashMap<>();
        private final Map<String, VehicleCalendar> calendars = new ConcurrentHashMap<>();
        private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
        private final AtomicLong bookingSeq = new AtomicLong(), blockSeq = new AtomicLong();

        RentalService(Clock clock, PricingEngine pricing, VehicleSelectionStrategy selection,
                      CancellationPolicy cancellation, LateFeePolicy lateFee) {
            this.clock = clock; this.pricing = pricing; this.selection = selection;
            this.cancellation = cancellation; this.lateFee = lateFee;
        }

        void addBranch(String id, String city, ZoneId zone) {
            if (branches.putIfAbsent(id, new Branch(id, city, zone)) != null) throw new RentalException("branch exists: " + id);
            prices.put(id, new ConcurrentHashMap<>());
        }

        void setPrice(String branchId, VehicleType type, String hourlyRate) {
            branch(branchId);
            prices.get(branchId).put(type, money(hourlyRate));
        }

        void addVehicle(String id, String branchId, VehicleType type) { addVehicle(id, branchId, type, null); }

        void addVehicle(String id, String branchId, VehicleType type, String premiumRate) {
            branch(branchId);
            Vehicle v = new Vehicle(id, branchId, type, premiumRate == null ? null : money(premiumRate));
            if (vehicles.putIfAbsent(id, v) != null) throw new RentalException("vehicle exists: " + id);
            calendars.put(id, new VehicleCalendar());
        }

        // Advisory: the answer can be stale a millisecond later. book() re-checks under the vehicle lock.
        List<Quote> search(String branchId, VehicleType type, Instant start, Instant end) {
            Branch b = branch(branchId);
            validateRange(start, end);
            List<Quote> out = new ArrayList<>();
            for (Vehicle v : vehicles.values()) {
                if (!v.branchId().equals(branchId) || v.type() != type) continue;
                if (calendars.get(v.id()).isFree(start, end)) out.add(pricing.quote(v.id(), rateOf(v), start, end, b.zone()));
            }
            out.sort(Comparator.comparing(Quote::total).thenComparing(Quote::vehicleId));
            return out;
        }

        Booking book(String userId, String vehicleId, Instant start, Instant end) {
            Vehicle v = vehicle(vehicleId);
            validateRange(start, end);
            Quote q = pricing.quote(v.id(), rateOf(v), start, end, branch(v.branchId()).zone());
            VehicleCalendar cal = calendars.get(vehicleId);
            cal.lock.lock();
            try {
                if (!cal.isFree(start, end))                 // the re-check that makes search-then-book safe
                    throw new NotAvailableException(vehicleId + " is taken for " + span(start, end, v.branchId()));
                Booking bk = new Booking("B" + bookingSeq.incrementAndGet(), userId, v, start, end, q);
                cal.add(new Slot(start, end, bk.id));
                bookings.put(bk.id, bk);
                return bk;
            } finally {
                cal.lock.unlock();
            }
        }

        // "Any SEDAN": rank the advisory search result, then try each vehicle until one booking sticks.
        Booking bookAny(String userId, String branchId, VehicleType type, Instant start, Instant end) {
            for (Quote q : selection.rank(search(branchId, type, start, end))) {
                try {
                    return book(userId, q.vehicleId(), start, end);
                } catch (NotAvailableException lostRace) {
                    // someone booked it after our search: try the next candidate
                }
            }
            throw new NotAvailableException("no " + type + " free at " + branchId + " for " + span(start, end, branchId));
        }

        String blockForMaintenance(String vehicleId, Instant start, Instant end) {
            Vehicle v = vehicle(vehicleId);
            if (!end.isAfter(start)) throw new RentalException("end must be after start");
            VehicleCalendar cal = calendars.get(vehicleId);
            cal.lock.lock();
            try {
                if (!cal.isFree(start, end))
                    throw new NotAvailableException(vehicleId + " has a booking in " + span(start, end, v.branchId()));
                String id = "M" + blockSeq.incrementAndGet();
                cal.add(new Slot(start, end, id));
                return id;
            } finally {
                cal.lock.unlock();
            }
        }

        void pickUp(String bookingId) {
            Booking b = booking(bookingId);
            withVehicleLock(b, () -> {
                Instant now = clock.instant();
                if (b.state().status() == BookingStatus.BOOKED && (now.isBefore(b.start) || !now.isBefore(b.end)))
                    throw new RentalException("pickup for " + b.id + " is only allowed in " + span(b.start, b.end, b.branchId));
                b.moveTo(new BookingState(BookingStatus.PICKED_UP, BookingState.ZERO, BookingState.ZERO, null));
            });
        }

        void returnVehicle(String bookingId) {
            Booking b = booking(bookingId);
            withVehicleLock(b, () -> {
                Instant now = clock.instant();
                BigDecimal late = b.state().status() == BookingStatus.PICKED_UP ? lateFee.fee(b, now) : BookingState.ZERO;
                b.moveTo(new BookingState(BookingStatus.RETURNED, late, BookingState.ZERO, now));
                calendars.get(b.vehicleId).remove(b.start);  // the car is free again from now
            });
        }

        void cancel(String bookingId) {
            Booking b = booking(bookingId);
            withVehicleLock(b, () -> {
                BigDecimal fee = cancellation.fee(b, clock.instant());
                b.moveTo(new BookingState(BookingStatus.CANCELLED, BookingState.ZERO, fee, null));
                calendars.get(b.vehicleId).remove(b.start);
            });
        }

        List<Booking> history(String userId) {
            return bookings.values().stream().filter(b -> b.userId.equals(userId))
                    .sorted(Comparator.comparingLong(b -> Long.parseLong(b.id.substring(1)))).toList();
        }

        Map<String, BigDecimal> revenueByBranch() {
            Map<String, BigDecimal> out = new TreeMap<>();
            for (String id : branches.keySet()) out.put(id, BookingState.ZERO);
            for (Booking b : bookings.values()) out.merge(b.branchId, b.revenue(), BigDecimal::add);
            return out;
        }

        List<Slot> calendar(String vehicleId) { return calendars.get(vehicle(vehicleId).id()).snapshot(); }

        String fmt(Instant t, String branchId) { return FMT.format(t.atZone(branch(branchId).zone())); }

        // ----- helpers -----
        private void withVehicleLock(Booking b, Runnable action) {
            VehicleCalendar cal = calendars.get(b.vehicleId);
            cal.lock.lock();
            try { action.run(); } finally { cal.lock.unlock(); }
        }

        private BigDecimal rateOf(Vehicle v) {
            if (v.rateOverride() != null) return v.rateOverride();
            BigDecimal rate = prices.get(v.branchId()).get(v.type());
            if (rate == null) throw new RentalException("no " + v.type() + " price set at " + v.branchId());
            return rate;
        }

        private void validateRange(Instant start, Instant end) {
            if (start == null || end == null) throw new RentalException("start and end are required");
            if (!end.isAfter(start)) throw new RentalException("end must be after start");
            if (start.isBefore(clock.instant())) throw new RentalException("start is in the past");
            if (Duration.between(start, end).compareTo(MAX_RENTAL) > 0) throw new RentalException("max rental is 30 days");
        }

        private static BigDecimal money(String s) {
            BigDecimal m = new BigDecimal(s);
            if (m.signum() <= 0) throw new RentalException("price must be positive: " + s);
            return m.setScale(2, RoundingMode.UNNECESSARY);
        }

        private String span(Instant s, Instant e, String branchId) { return "[" + fmt(s, branchId) + ", " + fmt(e, branchId) + ")"; }

        private Branch branch(String id) {
            Branch b = branches.get(id);
            if (b == null) throw new RentalException("unknown branch: " + id);
            return b;
        }

        private Vehicle vehicle(String id) {
            Vehicle v = vehicles.get(id);
            if (v == null) throw new RentalException("unknown vehicle: " + id);
            return v;
        }

        private Booking booking(String id) {
            Booking b = bookings.get(id);
            if (b == null) throw new RentalException("unknown booking: " + id);
            return b;
        }
    }

    // ========== driver ==========
    static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    static Instant at(String local) { return LocalDateTime.parse(local).atZone(IST).toInstant(); }

    static RentalService newService(MutableClock clock) {
        PricingEngine pricing = new PricingEngine(List.of(
                new WeekendSurcharge(EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY), new BigDecimal("20")),
                new LongRentalDiscount(72, new BigDecimal("10"))));
        return new RentalService(clock, pricing, new CheapestFirst(),
                new FreeUntilCutoff(Duration.ofHours(24), new BigDecimal("25")),
                new LateFeePolicy(Duration.ofMinutes(30), new BigDecimal("1.5")));
    }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("2026-12-09T10:00"), IST);   // Wednesday morning
        RentalService rs = newService(clock);

        System.out.println("-- setup: branches, prices per type per branch, vehicles");
        rs.addBranch("BLR", "Bengaluru", IST);
        rs.addBranch("PNQ", "Pune", IST);
        rs.setPrice("BLR", VehicleType.HATCHBACK, "150");
        rs.setPrice("BLR", VehicleType.SEDAN, "250");
        rs.setPrice("BLR", VehicleType.SUV, "400");
        rs.setPrice("BLR", VehicleType.BIKE, "60");
        rs.setPrice("PNQ", VehicleType.SEDAN, "220");
        rs.addVehicle("BLR-S1", "BLR", VehicleType.SEDAN);
        rs.addVehicle("BLR-S2", "BLR", VehicleType.SEDAN, "300");            // premium sedan
        rs.addVehicle("BLR-S3", "BLR", VehicleType.SEDAN);
        rs.addVehicle("BLR-H1", "BLR", VehicleType.HATCHBACK);
        rs.addVehicle("BLR-U1", "BLR", VehicleType.SUV);
        rs.addVehicle("PNQ-S1", "PNQ", VehicleType.SEDAN);
        rs.addVehicle("PNQ-U1", "PNQ", VehicleType.SUV);                      // no SUV price at PNQ yet
        System.out.println("now = " + rs.fmt(clock.instant(), "BLR"));
        System.out.println("maintenance " + rs.blockForMaintenance("BLR-S3", at("2026-12-11T08:00"), at("2026-12-11T20:00"))
                + " on BLR-S3 Fri 08:00-20:00");

        System.out.println("-- search SEDAN at BLR, Fri 10:00 -> Sun 10:00 (sorted by price, then id)");
        Instant fri10 = at("2026-12-11T10:00"), sun10 = at("2026-12-13T10:00");
        rs.search("BLR", VehicleType.SEDAN, fri10, sun10).forEach(q -> System.out.println("  " + q.vehicleId() + " " + q.breakdown()));

        System.out.println("-- book: any SEDAN (cheapest first), a specific car, half-open boundary");
        Booking b1 = rs.bookAny("u1", "BLR", VehicleType.SEDAN, fri10, sun10);
        print(rs, b1);
        attempt(() -> rs.book("u2", "BLR-S1", at("2026-12-12T09:00"), at("2026-12-12T12:00")));
        Booking b2 = rs.book("u2", "BLR-S1", sun10, at("2026-12-13T14:00"));   // starts exactly when b1 ends
        print(rs, b2);
        Booking b3 = rs.book("u3", "BLR-U1", at("2026-12-14T09:00"), at("2026-12-17T13:30"));
        print(rs, b3);
        Booking b4 = rs.book("u2", "BLR-H1", at("2026-12-12T08:00"), at("2026-12-12T18:00"));
        print(rs, b4);
        System.out.println("  search SEDAN Sat 09:00-12:00:");
        rs.search("BLR", VehicleType.SEDAN, at("2026-12-12T09:00"), at("2026-12-12T12:00"))
                .forEach(q -> System.out.println("    " + q.vehicleId() + " " + q.breakdown()));
        System.out.println("  calendar BLR-S1: " + slots(rs, "BLR-S1"));

        System.out.println("-- lifecycle, cancellation and late fees driven by the clock");
        clock.set(at("2026-12-11T10:05"));
        rs.pickUp(b1.id);
        rs.cancel(b2.id);                                                     // ~48h ahead: free
        System.out.println("Fri 10:05  pickup B1, cancel B2 -> " + status(b1) + ", " + status(b2));
        attempt(() -> rs.cancel(b1.id));
        attempt(() -> rs.pickUp(b3.id));
        clock.set(at("2026-12-11T20:00"));
        rs.cancel(b4.id);                                                     // 12h ahead: 25% fee
        System.out.println("Fri 20:00  cancel B4 -> " + status(b4));
        clock.set(at("2026-12-13T12:40"));
        rs.returnVehicle(b1.id);                                              // 2h40m late
        System.out.println("Sun 12:40  return B1 -> " + status(b1) + ", pays " + b1.revenue());
        clock.set(at("2026-12-14T09:10"));
        rs.pickUp(b3.id);
        clock.set(at("2026-12-17T13:45"));
        rs.returnVehicle(b3.id);                                              // 15 min late: inside grace
        System.out.println("Thu 13:45  return B3 -> " + status(b3) + ", pays " + b3.revenue());
        System.out.println("  calendar BLR-S1: " + slots(rs, "BLR-S1"));

        System.out.println("-- booking history and revenue per branch");
        rs.history("u2").forEach(b -> System.out.println("  u2 " + b.id + " " + b.vehicleId + " " + status(b)));
        System.out.println("  revenue " + rs.revenueByBranch());

        System.out.println("-- edge cases");
        attempt(() -> rs.search("BLR", VehicleType.SEDAN, at("2026-12-20T10:00"), at("2026-12-20T10:00")));
        attempt(() -> rs.book("u5", "BLR-S1", at("2026-12-16T10:00"), at("2026-12-16T12:00")));
        attempt(() -> rs.bookAny("u5", "BLR", VehicleType.BIKE, at("2026-12-20T10:00"), at("2026-12-20T12:00")));
        attempt(() -> rs.search("PNQ", VehicleType.SUV, at("2026-12-20T10:00"), at("2026-12-20T12:00")));
        attempt(() -> rs.search("HYD", VehicleType.SEDAN, at("2026-12-20T10:00"), at("2026-12-20T12:00")));
        attempt(() -> rs.book("u5", "BLR-S1", at("2026-12-20T10:00"), at("2027-01-25T10:00")));
        attempt(() -> rs.setPrice("BLR", VehicleType.SUV, "-5"));
        attempt(() -> rs.addVehicle("BLR-S1", "BLR", VehicleType.SEDAN));
        attempt(() -> rs.returnVehicle(b2.id));
        Booking b5 = rs.book("u5", "BLR-S3", at("2026-12-21T10:00"), at("2026-12-21T12:00"));
        attempt(() -> rs.blockForMaintenance("BLR-S3", at("2026-12-21T11:00"), at("2026-12-21T15:00")));
        attempt(() -> rs.returnVehicle(b5.id));

        System.out.println("-- concurrency: 8 users grab the last SEDAN at PNQ for overlapping times");
        lastSedanRace(rs);
        System.out.println("-- concurrency: 8 threads x 30 any-HATCHBACK requests over 40 hourly slots, 3 cars");
        slotStress(clock);
    }

    static void lastSedanRace(RentalService rs) throws Exception {
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Instant s = at("2026-12-22T09:00").plus(Duration.ofMinutes(30L * i));   // all ranges overlap
            String user = "r" + (i + 1);
            threads.add(new Thread(() -> {
                await(go);
                try {
                    rs.bookAny(user, "PNQ", VehicleType.SEDAN, s, s.plus(Duration.ofHours(6)));
                    ok.incrementAndGet();
                } catch (NotAvailableException e) {
                    rejected.incrementAndGet();
                }
            }));
        }
        threads.forEach(Thread::start);
        go.countDown();
        for (Thread t : threads) t.join();
        System.out.println(ok.get() + " ok, " + rejected.get() + " rejected; PNQ-S1 slots: " + rs.calendar("PNQ-S1").size());
    }

    static void slotStress(MutableClock clock) throws Exception {
        RentalService rs = newService(clock);
        rs.addBranch("HYD", "Hyderabad", IST);
        rs.setPrice("HYD", VehicleType.HATCHBACK, "120");
        for (String id : List.of("HYD-H1", "HYD-H2", "HYD-H3")) rs.addVehicle(id, "HYD", VehicleType.HATCHBACK);
        Instant day = at("2026-12-23T00:00");
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int base = t * 30;
                pool.submit(() -> {
                    await(go);
                    for (int j = 0; j < 30; j++) {
                        Instant s = day.plus(Duration.ofHours((base + j) % 40));        // each slot asked 6 times
                        try {
                            rs.bookAny("s" + (base + j), "HYD", VehicleType.HATCHBACK, s, s.plus(Duration.ofHours(1)));
                            ok.incrementAndGet();
                        } catch (NotAvailableException e) {
                            rejected.incrementAndGet();
                        }
                    }
                });
            }
            go.countDown();
        }
        Map<String, Integer> perCar = new TreeMap<>();
        boolean noOverlap = true;
        for (String id : List.of("HYD-H1", "HYD-H2", "HYD-H3")) {
            List<Slot> s = rs.calendar(id);                                  // already sorted by start
            perCar.put(id, s.size());
            for (int i = 1; i < s.size(); i++) if (s.get(i).start().isBefore(s.get(i - 1).end())) noOverlap = false;
        }
        System.out.println(ok.get() + " ok, " + rejected.get() + " rejected; per car " + perCar + "; no overlaps: " + noOverlap);
    }

    // ----- printing helpers -----
    static void print(RentalService rs, Booking b) {
        System.out.println("  " + b.id + " " + b.userId + " " + b.vehicleId + " [" + rs.fmt(b.start, b.branchId) + ", "
                + rs.fmt(b.end, b.branchId) + ") " + b.quote.breakdown());
    }

    static String status(Booking b) {
        BookingState s = b.state();
        return switch (s.status()) {
            case CANCELLED -> "CANCELLED fee " + s.cancelFee();
            case RETURNED -> "RETURNED late fee " + s.lateFee();
            default -> s.status().name();
        };
    }

    static String slots(RentalService rs, String vehicleId) {
        StringJoiner j = new StringJoiner(", ");
        for (Slot s : rs.calendar(vehicleId)) j.add(s.ref() + " " + rs.fmt(s.start(), "BLR") + " - " + rs.fmt(s.end(), "BLR"));
        return j.length() == 0 ? "(empty)" : j.toString();
    }

    static void await(CountDownLatch latch) {
        try { latch.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("  ok");
        } catch (RentalException e) {
            System.out.println("  " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }
}
```

```output
-- setup: branches, prices per type per branch, vehicles
now = Wed 09 Dec 10:00
maintenance M1 on BLR-S3 Fri 08:00-20:00
-- search SEDAN at BLR, Fri 10:00 -> Sun 10:00 (sorted by price, then id)
  BLR-S1 48h x 250.00 = 12000.00, weekend 20% (34h) +1700.00 => 13700.00
  BLR-S2 48h x 300.00 = 14400.00, weekend 20% (34h) +2040.00 => 16440.00
-- book: any SEDAN (cheapest first), a specific car, half-open boundary
  B1 u1 BLR-S1 [Fri 11 Dec 10:00, Sun 13 Dec 10:00) 48h x 250.00 = 12000.00, weekend 20% (34h) +1700.00 => 13700.00
  NotAvailableException - BLR-S1 is taken for [Sat 12 Dec 09:00, Sat 12 Dec 12:00)
  B2 u2 BLR-S1 [Sun 13 Dec 10:00, Sun 13 Dec 14:00) 4h x 250.00 = 1000.00, weekend 20% (4h) +200.00 => 1200.00
  B3 u3 BLR-U1 [Mon 14 Dec 09:00, Thu 17 Dec 13:30) 77h x 400.00 = 30800.00, long rental -10% -3080.00 => 27720.00
  B4 u2 BLR-H1 [Sat 12 Dec 08:00, Sat 12 Dec 18:00) 10h x 150.00 = 1500.00, weekend 20% (10h) +300.00 => 1800.00
  search SEDAN Sat 09:00-12:00:
    BLR-S3 3h x 250.00 = 750.00, weekend 20% (3h) +150.00 => 900.00
    BLR-S2 3h x 300.00 = 900.00, weekend 20% (3h) +180.00 => 1080.00
  calendar BLR-S1: B1 Fri 11 Dec 10:00 - Sun 13 Dec 10:00, B2 Sun 13 Dec 10:00 - Sun 13 Dec 14:00
-- lifecycle, cancellation and late fees driven by the clock
Fri 10:05  pickup B1, cancel B2 -> PICKED_UP, CANCELLED fee 0.00
  InvalidTransitionException - B1 cannot go PICKED_UP -> CANCELLED
  RentalException - pickup for B3 is only allowed in [Mon 14 Dec 09:00, Thu 17 Dec 13:30)
Fri 20:00  cancel B4 -> CANCELLED fee 450.00
Sun 12:40  return B1 -> RETURNED late fee 1125.00, pays 14825.00
Thu 13:45  return B3 -> RETURNED late fee 0.00, pays 27720.00
  calendar BLR-S1: (empty)
-- booking history and revenue per branch
  u2 B2 BLR-S1 CANCELLED fee 0.00
  u2 B4 BLR-H1 CANCELLED fee 450.00
  revenue {BLR=42995.00, PNQ=0.00}
-- edge cases
  RentalException - end must be after start
  RentalException - start is in the past
  NotAvailableException - no BIKE free at BLR for [Sun 20 Dec 10:00, Sun 20 Dec 12:00)
  RentalException - no SUV price set at PNQ
  RentalException - unknown branch: HYD
  RentalException - max rental is 30 days
  RentalException - price must be positive: -5
  RentalException - vehicle exists: BLR-S1
  InvalidTransitionException - B2 cannot go CANCELLED -> RETURNED
  NotAvailableException - BLR-S3 has a booking in [Mon 21 Dec 11:00, Mon 21 Dec 15:00)
  InvalidTransitionException - B5 cannot go BOOKED -> RETURNED
-- concurrency: 8 users grab the last SEDAN at PNQ for overlapping times
1 ok, 7 rejected; PNQ-S1 slots: 1
-- concurrency: 8 threads x 30 any-HATCHBACK requests over 40 hourly slots, 3 cars
120 ok, 120 rejected; per car {HYD-H1=40, HYD-H2=40, HYD-H3=40}; no overlaps: true
```

Output check karo (dates: 2026-12-09 Wednesday, 11 Friday, 12 Saturday, 13 Sunday, 14 Monday, 17 Thursday):

- **Search Fri 10:00 → Sun 10:00**: 48 hours. Weekend hours: Sat poora 24 + Sun 00:00–10:00 ke 10 = 34. BLR-S1: 48 × 250 = 12000, surcharge 34 × 250 × 20% = 1700, total 13700.00. BLR-S2 (premium 300): 14400 + 34 × 300 × 20% = 2040 → 16440.00. BLR-S3 list mein nahi, kyunki maintenance `M1` (Fri 08:00–20:00) overlap karta hai.
- **B1**: `bookAny` ne cheapest (BLR-S1) chuna. Sat 09:00–12:00 pe BLR-S1 `NotAvailableException`. **B2** Sun 10:00 se shuru, B1 ke end pe: half-open, allowed. 4 weekend hours: 1000 + 200 = 1200.00.
- **B3**: Mon 09:00 → Thu 13:30 = 76.5 hours → 77 billed. Koi weekend hour nahi. 77 × 400 = 30800, long rental (≥ 72h) 10% = 3080 off → 27720.00.
- **B4**: Sat 08:00–18:00 hatchback, 10 weekend hours: 1500 + 300 = 1800.00.
- **Search Sat 09:00–12:00**: ab BLR-S3 khaali hai (maintenance Fri 20:00 pe khatam). BLR-S3 750 + 150 = 900.00, BLR-S2 900 + 180 = 1080.00. Price se sorted, isliye S3 pehle, chahe id mein S2 chhota ho.
- **Fri 10:05**: B1 pickup. B2 cancel: start Sun 10:00 hai, ~48h aage, cutoff 24h → fee 0.00. B1 (picked up) cancel → `InvalidTransitionException`. B3 pickup Fri ko → window se bahar.
- **Fri 20:00**: B4 cancel, start sirf 12h door → 25% of 1800 = 450.00.
- **Sun 12:40**: B1 return, 2h40m late, grace 30 min se zyada. Started late hours = 3 → 3 × 250 × 1.5 = 1125.00. Total 13700 + 1125 = 14825.00.
- **Thu 13:45**: B3 return, 15 min late, grace ke andar → late fee 0.00, pays 27720.00. BLR-S1 ka calendar khaali (B2 cancel aur B1 return dono ne slot hataya).
- **Revenue BLR**: 14825 + 450 (B4 fee) + 27720 + 0 (B2 free cancel) = 42995.00. PNQ abhi 0.00.
- **Edge cases**: empty range, past start (clock ab Thu 17 Dec pe hai), BLR pe koi BIKE nahi (price set hai par gaadi nahi), PNQ pe SUV ka price hi nahi, unknown branch, 30 din se lambi rental, negative price, duplicate vehicle id, cancelled booking return, maintenance jo booking B5 se takraaye, aur bina pickup ke return.
- **Last SEDAN race**: 8 users, sab ranges ek doosre se overlap (starts 09:00…12:30, har ek 6 ghante), PNQ pe ek hi SEDAN → `1 ok, 7 rejected`, calendar mein 1 slot.
- **Slot stress**: 240 requests, 40 slots, har slot 6 baar maanga gaya, 3 gaadiyan → har slot pe exactly 3 jeete: 120 ok, 120 rejected, har gaadi 40 slots, koi overlap nahi. Kaun sa user kaunsi gaadi paata hai ye har run alag hai, par ye counts nahi badalte (neeche proof).

## Walkthrough

### `search` → `bookAny` → `book`

```mermaid
sequenceDiagram
    participant U as User
    participant S as RentalService
    participant C as VehicleCalendar
    participant P as PricingEngine
    U->>S: bookAny(u1, BLR, SEDAN, Fri 10, Sun 10)
    S->>S: validateRange (end after start, not past, max 30 days)
    S->>C: isFree for each BLR SEDAN
    S->>P: quote free ones
    S->>S: CheapestFirst.rank
    S->>C: book BLR-S1, lock, isFree again, add Slot
    C-->>S: ok
    S-->>U: Booking B1 with frozen Quote
```

1. **Validation** lock ke bahar: range sahi, start past mein nahi (`clock.instant()` se), 30 din max.
2. **Search**: branch ki us type ki har gaadi ka `isFree` (O(log n) each), free waalon ka quote, phir sort. Ye result advisory hai.
3. **Rank**: selection strategy order deti hai.
4. **Book**: vehicle lock lo, `isFree` **dobara**, `Slot` add, `Booking` banao, map mein daalo. Lock chhodo. Agar dobara check fail hua toh `NotAvailableException`, aur `bookAny` agla candidate try karta hai.

`ReentrantLock` reentrant hai, isliye `book` lock pakad ke `isFree` call kar sakta hai jo khud bhi wahi lock leta hai.

### Price ka calculation (B1)

| Step | Value |
|---|---|
| Duration | Fri 10:00 → Sun 10:00 = 172800 s → 48 billed hours |
| Base | 48 × 250.00 = 12000.00 |
| Weekend hours | slots 0–13 Friday, 14–37 Saturday, 38–47 Sunday → 24 + 10 = 34 |
| Surcharge | 250 × 34 × 20 / 100 = 1700.00 |
| Long rental | 48 < 72 → nahi |
| Total | 13700.00 |

Rule "billed hour ka start jis din pe ho" isliye ki Fri 23:30 se shuru hone wala ghanta poora Friday ka maana jaaye; customer ko ye saaf bataya ja sake. Alternative (minute-wise split) bhi valid hai, bas clarify karo.

### `pickUp`, `returnVehicle`, `cancel`

Teeno same pattern: vehicle lock → rule check → naya `BookingState` banao → `moveTo` (enum transition check) → zaroorat ho toh calendar se slot hatao.

- **pickUp**: `now` `[start, end)` mein ho. Galat window pe `RentalException`, galat status pe `InvalidTransitionException`.
- **returnVehicle**: `LateFeePolicy.fee(booking, now)`: `now − end` grace (30 min) se zyada ho toh `ceil(late / 1h) × rate × 1.5`. Slot hatta hai, toh gaadi abhi se free (early return pe baaki time doosre ko mil sakta hai).
- **cancel**: `FreeUntilCutoff`: `now <= start − 24h` toh 0, warna 25%. Slot hatta hai.

Fee pehle compute hota hai, `moveTo` baad mein. Agar transition illegal hai (B1 picked up hai) toh exception, state aur calendar dono untouched.

### Reports

- `history(userId)`: bookings filter + id order. Production mein `userId → bookingIds` index.
- `revenueByBranch()`: har booking ka `revenue()`: RETURNED → price + late fee, CANCELLED → cancel fee, BOOKED/PICKED_UP → 0 (paisa abhi earn nahi hua). `TreeMap` taaki output order fixed ho, aur har branch dikhe chahe 0 ho.

### Har class kyun hai

- `Quote` alag record taaki search aur booking same breakdown dikhayein, aur booking pe price freeze ho.
- `Slot` mein `ref` taaki calendar ko booking aur maintenance ka farak na pata ho; dono "time occupied" hain.
- `BookingState` record taaki state ek atomic unit ho (volatile reference swap).
- `PricingContext` taaki naye rule ko naya parameter chahiye (customer tier, coupon) toh interface ka signature na badle, sirf context mein field jude.

## Concurrency

### Kya bigad sakta hai

1. **Check-then-act (double booking)**: thread A `isFree` → true, thread B `isFree` → true, dono `add`. Ek gaadi do logon ko. Ye "last SEDAN" race hai.
2. **Search-then-book**: user ne 2 second pehle search kiya, list mein BLR-S1 tha. Beech mein kisi aur ne le liya. Agar `book` search ke result pe bharosa kare (dobara check na kare), toh wahi double booking.
3. **Corrupt `TreeMap`**: concurrent `put`/`remove` red-black tree tod sakte hain; reads bhi galat ho sakte hain.
4. **Cancel vs pickup vs return**: ek thread cancel kar raha, doosra pickup. Dono status padh ke likhein toh "CANCELLED par gaadi customer ke paas".
5. **Torn reads**: report padh raha hai jab status RETURNED ho gaya par late fee abhi set nahi hua.

### Humara fix

| Concern | Mechanism |
|---|---|
| Overlap check + insert atomic | `VehicleCalendar.lock` ke andar `isFree` + `add` |
| Search result stale | Search advisory; `book` lock ke andar re-check, `bookAny` haarne pe agla candidate |
| TreeMap safety | Har access (search ka `isFree` bhi, `snapshot` bhi) lock ke andar |
| Lifecycle races | `pickUp`/`returnVehicle`/`cancel` same vehicle lock mein; `canMoveTo` illegal transitions rokta hai |
| Consistent reads | `BookingState` immutable record, `volatile` reference |
| Registry, ids | `ConcurrentHashMap.putIfAbsent`, `AtomicLong` |
| Parallelism | Lock per vehicle: alag gaadiyon ki bookings ek doosre ko nahi rokti |

### Demo ke numbers deterministic kyun hain

**Last SEDAN**: saare 8 ranges pairwise overlap karte hain aur PNQ pe ek SEDAN hai. Jo thread lock pehle le, wo jeetta hai; baaki saat ko lock ke andar `isFree` false milta hai. Kaun jeeta ye random, par "1 ok, 7 rejected" hamesha.

**Slot stress**: har 1-hour slot ke liye 6 requests, 3 gaadiyan, aur demo mein koi cancel nahi, toh gaadi ek baar busy hui toh busy hi rahegi (monotonic). Maan lo kisi slot pe 3 se kam jeete; tab koi gaadi us slot pe free bachi. Har haarne wale request ne search ke waqt wo gaadi free dekhi hogi (baad mein bhi free hai, toh pehle bhi thi), use try kiya hoga, aur lock ke andar free payi hogi: matlab wo haara hi nahi. Contradiction. Toh har slot pe exactly 3 jeette hain → 120 ok, 120 rejected, har gaadi 40. Isliye `bookAny` ka "haaro toh agla try karo" loop zaroori hai; single pick hota toh ye guarantee nahi milti.

::: interview
"Search ke waqt hi gaadi lock kyun nahi kar lete?" Jawab: "Search read-heavy hai aur zyadatar log book nahi karte. Search pe lock/hold matlab browse karne wale gaadiyan block karenge aur contention badhega. Isliye search optimistic aur advisory hai, aur booking ek chhota critical section hai jo lock ke andar re-check karta hai. Agar product ko 'checkout ke 10 minute tak gaadi hold' chahiye, toh woh explicit `hold` with TTL hai, search nahi."
:::

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Lock per vehicle (humara) | Simple, invariant pakka, vehicles parallel | Ek bahut popular gaadi pe contention (realistic nahi) |
| `synchronized` on service | Sabse simple | Saari branches ek line mein |
| Optimistic: calendar version + CAS / retry | Lock-free reads | Retry loop, code complex |
| Single-writer queue per branch | Ordering clear, koi lock nahi | Async API, extra threads |
| DB: exclusion constraint / row lock | Multi-instance safe | DB pe depend |

::: interview
"Ye 5 servers pe chale toh?" JVM lock process ke bahar kaam nahi karta. Postgres mein `EXCLUDE USING gist (vehicle_id WITH =, tstzrange(start_at, end_at) WITH &&)` constraint (`btree_gist` extension ke saath) double booking ko DB level pe hi reject kar deta hai ([sql-15](#/topic/sql-15)), ya vehicle row pe `SELECT ... FOR UPDATE` + overlap query ek transaction mein ([sql-14](#/topic/sql-14)). Client retry ke liye idempotency key ([hld-17](#/topic/hld-17)). Inventory-style booking ka poora HLD: [hld-d24](#/topic/hld-d24).
:::

## Extensions the interviewer will ask for

### 1. "One-way rental: BLR se uthao, MYS pe chhodo"

Gaadi ki location ab time ke saath badalti hai. Booking mein `dropBranchId`, aur vehicle ki "branch" ek timeline ban jaati hai: calendar ka har slot `(start, end, fromBranch, toBranch)`. Vehicle kisi branch pe time `t` pe available tabhi hai jab `t` se pehle wala aakhri slot us branch pe khatam hua ho. Simple rule jo interview mein chalta hai: one-way booking tabhi allow karo jab us gaadi ki koi aur future booking us ke baad na ho, aur return pe `vehicle.branchId` update karo. Plus ek `OneWayFee` pricing rule (distance ya flat). `book`, lock, overlap check: same.

### 2. "Do bookings ke beech 1 ghante ka buffer (safai, fuel)"

`isFree` mein range ko buffer se badhao: `[start − buffer, end + buffer)` check karo, slot asli range ka hi store karo. Ek jagah ka change. Buffer type-wise ho sakta hai (BIKE 15 min, SUV 1h) toh `Map<VehicleType, Duration>` inject karo.

### 3. "Gaadi late aa rahi hai aur agli booking 1 ghante mein hai"

Abhi hamara calendar sirf booked range rakhta hai, toh overdue gaadi ke baad wali booking valid dikhti hai. Fix: ek scheduled job (clock-driven) jo `PICKED_UP` aur `end + grace < now` bookings dhoondhe, unke slot ko extend kare, aur takraane wali agli booking ko us branch ki doosri same-type gaadi pe **reassign** kare (`bookAny` logic reuse), warna customer ko notify + upgrade. Notification fan-out: [hld-d07](#/topic/hld-d07).

### 4. "Day-wise pricing chahiye, per hour nahi"

`PricingEngine` mein billing unit strategy: `BillingUnit { long units(start, end); }` (`Hourly`, `Daily` = started 24h blocks). Rate table `rate per unit`. Weekend rule unit ke start ka din dekhta hai, same idea. Agar dono chahiye ("pehle 24h daily rate, baaki hourly"), toh ek `TieredBilling` rule.

```java nocheck
interface BillingUnit {
    long units(Instant start, Instant end);
    Duration unitLength();
}

record Daily() implements BillingUnit {
    public long units(Instant s, Instant e) { return (Duration.between(s, e).getSeconds() + 86_399) / 86_400; }
    public Duration unitLength() { return Duration.ofDays(1); }
}
```

### 5. "Vehicle selection: wear barabar karo"

`LeastUsedFirst implements VehicleSelectionStrategy`: har vehicle ke total booked hours (ya odometer) se sort, tie pe id. Usage counter `ConcurrentHashMap<String, LongAdder>` return pe update. Service mein zero change, sirf `main` mein strategy badli.

### 6. "Search fast karo: ek branch pe 5000 gaadiyan"

Abhi search har vehicle scan karta hai (`O(V log n)`). Pehle index: `Map<(branch, type), List<vehicleId>>` taaki sirf relevant gaadiyan dekhein. Phir agar ek type ki hazaaron gaadiyan hon toh per-day availability bitmap ya interval tree on free windows. Production mein search ek read replica / cache se, aur booking primary pe re-check ke saath (yahi advisory search ka idea, bas scale pe).

## Common mistakes

- **Closed intervals**: `<=` se back-to-back bookings reject, ya ulta overlap miss. Half-open `[start, end)` bolo aur likho.
- **O(n) overlap scan** har booking pe jab interviewer ne O(log n) maanga: `TreeMap.floorEntry` + `ceilingEntry`.
- **Search ke result pe bharosa**: `book` lock ke andar re-check nahi karta, toh last-SEDAN race mein double booking.
- **`bookAny` jo ek hi vehicle pick kare**: race haarne pe "not available" jabki doosri SEDAN free hai.
- **`double` money ya rounding bhool jaana**: `250 × 34 × 0.2` ko `BigDecimal` + explicit `setScale(2, HALF_EVEN)`.
- **`LocalDateTime.now()` / `Instant.now()` service ke andar**: late fee aur cancellation untestable. `Clock` inject karo.
- **Weekend UTC mein ginna**: IST Sat 00:00 = UTC Fri 18:30. Din hamesha branch ke `ZoneId` mein.
- **Booking ka price current rate se recompute**: rate badla toh purani booking ka bill badal gaya. Quote freeze karo.
- **Status ko string ya boolean flags** (`isCancelled`, `isReturned`): illegal combos possible. Enum + `canMoveTo`.
- **Cancel/return pe calendar se slot na hatana**: gaadi hamesha ke liye busy dikhegi.
- **Service mein `println`**: return values do, printing driver mein.

## Quick recap

- Ranges half-open `[start, end)`; overlap = `a.start < b.end && b.start < a.end`.
- Har vehicle ka `VehicleCalendar`: `TreeMap<start, Slot>`, `floorEntry` + `ceilingEntry` se O(log n) check; maintenance block bhi ek slot.
- Pricing per started hour × rate, phir `PricingRule` list (weekend surcharge, long-rental discount) se line items; `BigDecimal`, `HALF_EVEN`; quote booking pe freeze.
- `VehicleSelectionStrategy` ordered list deta hai; `bookAny` haarne pe agla candidate try karta hai.
- Lifecycle enum `canMoveTo`; state immutable `BookingState` record, `volatile` swap, writes vehicle lock ke andar.
- Late fee aur cancellation fee injected `Clock` se; policies constructor se inject.
- Concurrency: lock per vehicle; search advisory, booking lock ke andar re-check. Multi-instance pe DB exclusion constraint ya row lock.

::: card
@q Car rental mein time ranges ko kaise model karoge aur overlap condition kya hai?
@a Half-open `[start, end)`. Do ranges overlap karti hain jab `a.start < b.end && b.start < a.end`. Isse back-to-back bookings (ek Sun 10:00 pe khatam, agli Sun 10:00 se shuru) allowed rehti hain. Closed ranges lene se ya toh valid booking reject hoti hai ya double booking.
:::

::: card
@q Ek vehicle ki booking ka overlap check O(log n) mein kaise?
@a Vehicle ka calendar `TreeMap<startInstant, Slot>`, jisme slots kabhi overlap nahi karte. Naye `[s, e)` ke liye `floorEntry(s)` (uska end > s toh conflict) aur `ceilingEntry(s)` (uska start < e toh conflict). Sirf ye do padosi; baaki slots non-overlap invariant ki wajah se door hain. Dono O(log n).
:::

::: card
@q Search-then-book race kya hai aur kaise handle karte ho?
@a Search ne gaadi free dikhayi, user ne book dabaya, beech mein kisi aur ne le li. Search ko advisory maano: wo kuch reserve nahi karta. `book` vehicle ke lock ke andar `isFree` dobara check karta hai aur tabhi slot add karta hai. `bookAny` haarne pe ranked list ka agla candidate try karta hai.
:::

::: card
@q Do users last SEDAN ke liye ek hi instant pe overlapping book karein toh exactly ek kaise jeetega?
@a Check (`isFree`) aur act (`add slot`) vehicle ke `ReentrantLock` ke andar ek critical section mein. Jo thread pehle lock le wo slot add karta hai; baaki lock milne pe `isFree` false paate hain aur `NotAvailableException`. Lock per vehicle, toh doosri gaadiyon ki bookings parallel.
:::

::: card
@q Pricing ko Strategy se kaise design kiya?
@a `PricingEngine` base nikaalta hai (started hours × rate), phir har `PricingRule` ko ek `PricingContext` deta hai. Rule ek signed `LineItem` lautata hai ya empty: `WeekendSurcharge` (weekend ke billed hours × rate × 20%), `LongRentalDiscount` (≥ 72h pe base ka 10% off). Naya rule = nayi class; breakdown customer ko dikhta hai.
:::

::: card
@q Weekend surcharge mein time zone kyun matter karta hai?
@a Weekend branch ke local time mein hota hai. IST Saturday 00:00 = UTC Friday 18:30. `Instant` ko branch ke `ZoneId` mein convert karke din dekho (`atZone(zone).getDayOfWeek()`). UTC mein ginoge toh Friday raat ke 5.5 ghante surcharge mein aa jaayenge.
:::

::: card
@q Late fee aur cancellation fee testable kaise banaye?
@a `Clock` constructor se inject, service ke andar kabhi `now()` nahi. Demo mein `MutableClock` ko Fri 20:00, Sun 12:40 pe set karke exact fees check. Policies (`LateFeePolicy`, `CancellationPolicy`) bhi inject, toh "grace 30 min", "24h free" config hai, code nahi.
:::

::: card
@q "Any SEDAN" wali selection strategy ek vehicle ki jagah list kyun lautati hai?
@a Kyunki search aur booking ke beech race ho sakta hai. Strategy candidates ka order deti hai (cheapest, phir id), aur `bookAny` ek-ek try karta hai; haare toh agla. Single pick hota toh race haarne pe user ko "not available" milta jabki doosri SEDAN khaali hai.
:::

::: card
@q Booking ka mutable state readers ko consistent kaise dikhta hai bina lock ke?
@a Status, late fee, cancel fee, returnedAt ek immutable `BookingState` record mein. Writer vehicle lock ke andar naya record banake `volatile` field replace karta hai. Reader ek baar reference padhta hai aur poora consistent snapshot paata hai; aadha update kabhi nahi dikhta.
:::

::: card
@q Price booking ke waqt freeze kyun karte ho?
@a Booking ek contract hai. Agar bill current rate se recompute hua toh rate badalne pe purani bookings ka amount badal jaayega. `Quote` (rate, hours, line items, total) booking ke saath store hota hai; late fee bhi quote ka hourly rate use karta hai.
:::

::: card
@q Multiple app servers pe double booking kaise rokoge?
@a JVM lock kaam nahi karega. DB level pe: Postgres exclusion constraint (`vehicle_id WITH =, tstzrange WITH &&`), ya vehicle row pe `SELECT ... FOR UPDATE` + overlap query ek transaction mein. Client retries ke liye idempotency key. Search read replica/cache se, booking primary pe re-check ke saath.
:::

::: quiz
@q Vehicle ka existing slot `[Fri 10:00, Sun 10:00)` hai. Kaunsa naya request allowed hai?
@options
- `[Sat 22:00, Sun 02:00)`
- `[Sun 10:00, Sun 14:00)`
- `[Thu 18:00, Fri 10:30)`
- `[Fri 09:00, Sun 11:00)`
@answer 2
@explain Half-open ranges: existing ka end Sun 10:00 exclusive hai, aur naya Sun 10:00 se shuru. `a.start < b.end && b.start < a.end` mein `Sun 10:00 < Sun 10:00` false, toh overlap nahi. Baaki teeno existing range ke andar ghuste hain.
:::

::: quiz
@q Hourly rate 250, weekend surcharge 20% (billed hour ka start Sat/Sun ho), long-rental discount ≥ 72h. Booking Fri 10:00 → Sun 10:00 (IST). Total?
@options
- 12000.00
- 14400.00
- 13700.00
- 12330.00
@answer 3
@explain 48 billed hours → base 12000. Weekend hours: Saturday ke 24 + Sunday 00:00–10:00 ke 10 = 34. Surcharge 34 × 250 × 0.20 = 1700. 48 < 72 toh discount nahi. Total 13700.00.
:::

::: quiz
@q Booking ka end Sun 10:00, rate 250, grace 30 min, late fee = har started late hour × rate × 1.5. Gaadi Sun 12:40 pe aayi. Late fee?
@options
- 0.00
- 1000.00
- 1125.00
- 750.00
@answer 3
@explain Late 2h40m, grace se zyada. Started late hours = ceil(160 / 60) = 3. 3 × 250 × 1.5 = 1125.00. Grace sirf ye decide karta hai ki fee lage ya nahi; fee `end` se ginta hai.
:::

::: quiz
@q `TreeMap<Instant, Slot>` calendar mein naye `[s, e)` ka overlap check karne ke liye kaunse do lookups kaafi hain?
@options
- `firstEntry()` aur `lastEntry()`
- `floorEntry(s)` aur `ceilingEntry(s)`
- `headMap(e)` ka poora scan
- `get(s)` aur `get(e)`
@answer 2
@explain Slots non-overlapping hain. Jo `s` pe ya pehle shuru hua (floor) wahi `s` ke baad tak chal sakta hai; jo `s` pe ya baad shuru hua (ceiling) wahi `e` se pehle shuru ho sakta hai. Baaki sab in dono se door hain.
:::

::: quiz
@q Do threads ne search kiya, dono ko BLR-S1 free dikha. Dono `book(BLR-S1, same range)` call karte hain. Humare design mein kya hota hai?
@options
- Dono book ho jaate hain kyunki search ne free bola tha
- Jo vehicle lock pehle le wo jeetta hai; doosra lock ke andar re-check mein `NotAvailableException` paata hai
- Deadlock
- Dono reject, kyunki race detect hua
@answer 2
@explain Search advisory hai. `book` lock ke andar `isFree` dobara check karta hai aur phir slot add karta hai, toh check aur act atomic hain. `bookAny` hota toh haarne wala agla candidate try karta.
:::

::: quiz
@q Cancellation policy: start se ≥ 24h pehle free, warna price ka 25%. Booking Sat 08:00 ki hai, price 1800.00. Cancel Fri 20:00 pe. Fee?
@options
- 0.00
- 450.00
- 1800.00
- 360.00
@answer 2
@explain Start sirf 12 ghante door hai, cutoff 24h, toh fee lagegi: 1800 × 25% = 450.00. Fri 08:00 ya usse pehle cancel hota toh free.
:::

::: quiz
@q Weekend surcharge ka din kis zone mein dekhna chahiye, aur kyun?
@options
- UTC mein, kyunki `Instant` UTC hai
- Server ke default zone mein
- Branch ke `ZoneId` mein, kyunki weekend local calendar ka concept hai; IST Sat 00:00 = UTC Fri 18:30
- Customer ke phone ke zone mein, hamesha
@answer 3
@explain `Instant` zone-free moment hai; din/weekday sirf kisi zone mein define hota hai. Branch ka zone lo, server ka default kabhi nahi (deploy region badla toh bill badal jaayega).
:::
