# Machine coding: BookMyShow

Movie ticket booking machine-coding ka sabse popular problem hai, aur iski wajah simple hai: ek hi problem mein modelling (city → cinema → screen → show → seat), pricing ka Strategy, payment ka interface, time-based hold expiry, aur sabse important **"do log ek hi seat pe click karein toh?"** wala concurrency sawaal, sab aa jaata hai. Is chapter mein hum ise [lld-04](#/topic/lld-04) ke process se solve karenge: requirements → entities → patterns → ek poora runnable Java solution → concurrency → extensions.

Distributed version (multiple servers, DB, Redis locks, waiting room) [hld-d10](#/topic/hld-d10) ka topic hai. Yahan focus ek JVM ke andar saaf, thread-safe, extensible design pe hai.

## Problem statement

> Ek movie ticket booking system banao (BookMyShow jaisa). Users city chunte hain, movie ke shows dekhte hain, seats chunte hain, payment karte hain aur ticket confirm hota hai.
>
> Data in-memory rakho. Plain Java, koi framework nahi. `main` mein demo dikhao.

### Must-haves

1. **Catalog**: cities, har city mein cinemas, har cinema mein screens, har screen ka seat layout. Ek movie ke kai shows (screen + start time).
2. **Search**: city + movie ke naam se shows ki list, time ke order mein.
3. **Seat types aur pricing**: REGULAR, PREMIUM, RECLINER, har type ka alag price. Pricing rule badal sakta hai (weekend surge, offers).
4. **Seat hold**: user seats chunta hai toh wo seats **10 minute ke liye hold** ho jaati hain. Hold ke dauraan koi aur unhe nahi le sakta. Hold expire ho gaya toh seats wapas available.
5. **Confirmation**: payment success hone pe hi booking CONFIRMED. Payment fail toh seats turant release.
6. **Cancellation**: confirmed booking cancel ho sakti hai, refund policy ke saath (show se 4 ghante pehle full refund, uske baad 50%).
7. **Concurrency**: kai users ek saath same seats book karein toh **exactly ek** jeete. Do alag shows ki bookings ek doosre ko block na karein.

### Good-to-haves

- Multiple payment methods (UPI, card, wallet) bina service badle.
- Notifications (booking confirmed, hold expiring).
- Coupons / offers, convenience fee.
- Waitlist jab show full ho.

Input method calls se aayega: `holdSeats(user, showId, seatIds)`, `confirm(bookingId, paymentMethod)`, `cancel(bookingId)`, `findShows(city, movie)`.

## Clarifying questions

Interviewer se ye poochho aur jawab assumptions mein likh lo:

- **Ek booking mein kitni seats?** Max 6 (real apps mein bhi ek limit hoti hai). 0 ya 7 seats reject.
- **Partial booking allowed hai?** Nahi. User ne A1, A2 maangi aur A2 gayi hui hai, toh **poora request fail**, A1 bhi hold nahi hogi (all-or-nothing).
- **Hold TTL kitna?** 10 minute, configurable. Expiry ke liye background thread zaroori nahi: hum **lazy expiry** karenge (jab koi seat dekhe, expired hold ko free maano). Time ek injectable clock se aayega taaki demo deterministic ho.
- **Payment kaun karta hai?** Ek external gateway, jo hamare liye ek interface hai. Payment slow ho sakta hai, isliye uske dauraan koi lock nahi pakdenge.
- **Hold expire ho gaya aur payment phir bhi aa gaya?** Booking EXPIRED, aur paisa refund hona chahiye (real system mein reconciliation job). Hum ise detect karte hain.
- **Cancellation kab tak?** Show start hone tak. Refund: 4 ghante ya zyada pehle = 100%, kam = 50%.
- **Seat map kaise dikhe?** Har seat ka state: free, held, booked.
- **Scale?** Single JVM, in-memory. Multi-instance ki baat review mein HLD ke reference se.

::: tip
"All-or-nothing" aur "payment ke dauraan lock nahi" ye do assumptions sabse zyada design shape karte hain. Inhe pehle 5 minute mein bol do: interviewer ko dikhta hai ki tum race conditions pehle se soch rahe ho.
:::

## Entities and relationships

| Class | Bucket | Kya hai |
|---|---|---|
| `City`, `Movie`, `Seat`, `Screen`, `Cinema` | Value object (record) | Catalog data; banne ke baad badalta nahi |
| `SeatType`, `SeatState`, `BookingStatus` | Enum | Closed sets |
| `Show` | Entity / aggregate root | Ek movie, ek screen, ek start time; **apni seats ka state aur apna lock** |
| `ShowSeat` | Entity (Show ke andar) | Ek show ke liye ek seat ka state: AVAILABLE / HELD / BOOKED, kis booking ka, hold kab tak |
| `Booking` | Entity | User, show, seats, amount, status lifecycle |
| `PricingStrategy` | Strategy interface | Seat + show → price |
| `PaymentMethod` | Strategy interface | Amount → `PaymentResult` |
| `TimeSource` / `ManualClock` | Strategy | "Abhi kya time hai" |
| `ShowRepository`, `BookingRepository` | Repository | In-memory storage |
| `CatalogService`, `BookingService` | Service | Use cases |

Ek important modelling point: **`Seat` aur `ShowSeat` alag hain.** Seat A1 screen ka physical hissa hai (row, type), jo har show mein same hai. Lekin "A1 booked hai" sirf 9 PM wale show ke liye sach hai. Agar `Seat` mein hi `booked` boolean daal diya, toh ek show ki booking saare shows mein dikhegi. Ye galti bahut common hai.

```mermaid
classDiagram
    class Cinema
    class Screen
    class Seat
    class Show
    class ShowSeat
    class Booking
    class PricingStrategy
    <<interface>> PricingStrategy
    class PaymentMethod
    <<interface>> PaymentMethod
    class BookingService
    Cinema "1" *-- "1..*" Screen
    Screen "1" *-- "1..*" Seat
    Show --> Screen
    Show "1" *-- "1..*" ShowSeat
    ShowSeat --> Seat
    Booking --> Show : showId
    BookingService --> PricingStrategy
    BookingService ..> PaymentMethod : uses per call
    PricingStrategy <|.. SeatTypePricing
    PricingStrategy <|.. WeekendSurgePricing
    PaymentMethod <|.. UpiPayment
    PaymentMethod <|.. CardPayment
```

## Design decisions and patterns

**1. `Show` aggregate root hai, aur lock bhi wahi rakhta hai.** Ek show ki saari seats ka invariant ek saath check hota hai ("A1 aur A2 dono free hain"), isliye unka guard bhi ek hi lock hai: `Show.lock` (ek `ReentrantLock`). Alag shows ke alag locks, toh 6 PM aur 9 PM ke users ek doosre ka wait nahi karte. Ye [lld-04](#/topic/lld-04) wala "lock per show" idea hai.

**2. Pricing = Strategy + Decorator.** `PricingStrategy` interface ([lld-09](#/topic/lld-09)). `SeatTypePricing` base price deta hai, `WeekendSurgePricing` kisi bhi strategy ko wrap karke weekend pe 20% jodta hai. Ye Decorator hai ([lld-07](#/topic/lld-07)): kal "first-day-first-show +50" ya "Tuesday offer -30%" aaye toh ek nayi wrapper class, `BookingService` untouched. Rules stack ho jaate hain: `new TuesdayOffer(new WeekendSurge(new SeatTypePricing(...)))`.

**3. Payment = Strategy, call ke time pe chuna jaata hai.** `confirm(bookingId, PaymentMethod)`: user har booking pe alag method chun sakta hai, isliye payment constructor mein inject nahi hota, call mein aata hai. `UpiPayment`, `CardPayment` ek interface ke peeche. Real gateway (Razorpay jaisa SDK) aaye toh ek Adapter ([lld-07](#/topic/lld-07)) us SDK ko `PaymentMethod` mein badal dega.

**4. Booking ek chhota state machine hai.** `PENDING → CONFIRMED → CANCELLED`, aur `PENDING → PAYMENT_FAILED / EXPIRED / CANCELLED`. Allowed transitions `Booking.moveTo()` mein ek `switch` se check hote hain; galat move pe `IllegalStateException`. Paanch states mein behaviour bahut alag nahi hai, isliye full State pattern ([lld-09](#/topic/lld-09)) overkill hota. Ek enum + transition check kaafi hai.

**5. Time inject kiya.** `TimeSource` interface, demo mein `ManualClock`. Hold expiry ka demo `clock.advance(10 min)` se ek line mein ho jaata hai, `Thread.sleep(600_000)` se nahi.

**6. Lazy expiry.** Koi scheduler nahi. `ShowSeat.isFree(now)` bolta hai: AVAILABLE hai, ya HELD hai par hold ka time nikal gaya. Matlab expired hold apne aap "free" dikhti hai jab agla user us seat ko maange. Background cleanup ek extension hai (neeche).

**Jo deliberately nahi kiya**: generic `Repository<T, ID>` framework, har class ka interface, Singleton services. Wiring `Main` mein haath se hai: `new BookingService(showRepo, bookingRepo, pricing, clock, ttl)`.

**SOLID check**: `BookingService` sirf booking use cases jaanta hai (SRP); naya pricing ya payment = nayi class (OCP); service `PricingStrategy` aur `PaymentMethod` interfaces pe depend karti hai, concrete classes pe nahi (DIP). [lld-02](#/topic/lld-02) dekho.

## Java code

Poora solution ek file mein hai taaki `java Main.java` se chal jaaye. Round mein ise [lld-04](#/topic/lld-04) wale package layout (`model/`, `repository/`, `service/`, `pricing/`, `payment/`, `exception/`) mein todo.

```java run
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.*;

// ===================== enums =====================
enum SeatType { REGULAR, PREMIUM, RECLINER }
enum SeatState { AVAILABLE, HELD, BOOKED }
enum BookingStatus { PENDING, CONFIRMED, PAYMENT_FAILED, EXPIRED, CANCELLED }

// ===================== exceptions =====================
class BookingException extends RuntimeException {
    BookingException(String message) { super(message); }
}
class NotFoundException extends BookingException {
    NotFoundException(String what, String id) { super(what + " not found: " + id); }
}
class SeatUnavailableException extends BookingException {
    SeatUnavailableException(String seatId) { super("seat " + seatId + " is not available"); }
}
class HoldExpiredException extends BookingException {
    HoldExpiredException(String bookingId) { super("hold expired for " + bookingId); }
}
class PaymentFailedException extends BookingException {
    PaymentFailedException(String bookingId, String reason) { super("payment failed for " + bookingId + ": " + reason); }
}

// ===================== value objects =====================
record City(String name) {}
record Movie(String id, String title, int durationMinutes) {}
record Seat(String id, SeatType type) {}                      // id like "A1": row letter + number
record Screen(String id, String name, List<Seat> seats) {
    Screen { seats = List.copyOf(seats); }
}
record Cinema(String id, String name, City city, List<Screen> screens) {
    Cinema { screens = List.copyOf(screens); }
}
record PaymentResult(boolean success, String txnId, String reason) {}

// ===================== time (injectable) =====================
interface TimeSource { LocalDateTime now(); }

class ManualClock implements TimeSource {
    private LocalDateTime now;
    ManualClock(LocalDateTime start) { this.now = start; }
    @Override public synchronized LocalDateTime now() { return now; }
    synchronized void advance(Duration d) { now = now.plus(d); }
}

// ===================== pricing (Strategy + Decorator) =====================
interface PricingStrategy { int priceOf(Seat seat, Show show); }

class SeatTypePricing implements PricingStrategy {
    private final Map<SeatType, Integer> base;
    SeatTypePricing(Map<SeatType, Integer> base) { this.base = new EnumMap<>(base); }
    @Override public int priceOf(Seat seat, Show show) { return base.get(seat.type()); }
}

class WeekendSurgePricing implements PricingStrategy {          // wraps another strategy
    private final PricingStrategy inner;
    private final int surgePercent;
    WeekendSurgePricing(PricingStrategy inner, int surgePercent) { this.inner = inner; this.surgePercent = surgePercent; }
    @Override public int priceOf(Seat seat, Show show) {
        int price = inner.priceOf(seat, show);
        DayOfWeek day = show.startsAt().getDayOfWeek();
        boolean weekend = day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY;
        return weekend ? price + price * surgePercent / 100 : price;
    }
}

// ===================== payment (Strategy) =====================
interface PaymentMethod { PaymentResult pay(String bookingId, int amount); }

class UpiPayment implements PaymentMethod {
    private static final AtomicLong SEQ = new AtomicLong();
    private final String vpa;
    UpiPayment(String vpa) { this.vpa = vpa; }
    @Override public PaymentResult pay(String bookingId, int amount) {
        return new PaymentResult(true, "UPI-" + SEQ.incrementAndGet(), "paid by " + vpa);
    }
}

class CardPayment implements PaymentMethod {
    private final String last4;
    CardPayment(String last4) { this.last4 = last4; }
    @Override public PaymentResult pay(String bookingId, int amount) {
        if (last4.equals("0000")) return new PaymentResult(false, null, "card declined");   // test card
        return new PaymentResult(true, "CARD-" + last4 + "-" + bookingId, "paid by card");
    }
}

// ===================== show aggregate =====================
class ShowSeat {
    final Seat seat;
    SeatState state = SeatState.AVAILABLE;
    String bookingId;                 // who holds / owns it
    LocalDateTime holdUntil;

    ShowSeat(Seat seat) { this.seat = seat; }

    boolean isFree(LocalDateTime now) {
        return state == SeatState.AVAILABLE || (state == SeatState.HELD && !now.isBefore(holdUntil));
    }
    boolean isHeldBy(String id, LocalDateTime now) {
        return state == SeatState.HELD && id.equals(bookingId) && now.isBefore(holdUntil);
    }
    void reset() { state = SeatState.AVAILABLE; bookingId = null; holdUntil = null; }
}

class Show {
    private final String id;
    private final Movie movie;
    private final Cinema cinema;
    private final Screen screen;
    private final LocalDateTime startsAt;
    private final Map<String, ShowSeat> seats = new LinkedHashMap<>();   // guarded by lock
    final ReentrantLock lock = new ReentrantLock();                       // one lock per show

    Show(String id, Movie movie, Cinema cinema, Screen screen, LocalDateTime startsAt) {
        this.id = id; this.movie = movie; this.cinema = cinema; this.screen = screen; this.startsAt = startsAt;
        for (Seat s : screen.seats()) seats.put(s.id(), new ShowSeat(s));
    }

    String id() { return id; }
    Movie movie() { return movie; }
    Cinema cinema() { return cinema; }
    LocalDateTime startsAt() { return startsAt; }

    // --- all methods below must be called with lock held ---
    Seat seat(String seatId) {
        ShowSeat s = seats.get(seatId);
        if (s == null) throw new NotFoundException("seat", seatId + " in " + id);
        return s.seat;
    }

    void ensureFree(List<String> seatIds, LocalDateTime now) {     // phase 1: check every seat
        for (String sid : seatIds) {
            seat(sid);
            if (!seats.get(sid).isFree(now)) throw new SeatUnavailableException(sid);
        }
    }

    void hold(List<String> seatIds, String bookingId, LocalDateTime until) {   // phase 2: take every seat
        for (String sid : seatIds) {
            ShowSeat s = seats.get(sid);
            s.state = SeatState.HELD; s.bookingId = bookingId; s.holdUntil = until;
        }
    }

    boolean isHeldBy(List<String> seatIds, String bookingId, LocalDateTime now) {
        return seatIds.stream().allMatch(sid -> seats.get(sid).isHeldBy(bookingId, now));
    }

    void markBooked(List<String> seatIds, String bookingId) {
        for (String sid : seatIds) {
            ShowSeat s = seats.get(sid);
            s.state = SeatState.BOOKED; s.bookingId = bookingId; s.holdUntil = null;
        }
    }

    void release(List<String> seatIds, String bookingId) {
        for (String sid : seatIds) {
            ShowSeat s = seats.get(sid);
            if (bookingId.equals(s.bookingId)) s.reset();  // never free a seat someone else took over
        }
    }

    String seatMap(LocalDateTime now) {                   // "." free, "h" held, "X" booked
        Map<Character, StringBuilder> rows = new TreeMap<>();
        for (ShowSeat s : seats.values()) {
            char mark = s.isFree(now) ? '.' : (s.state == SeatState.HELD ? 'h' : 'X');
            rows.computeIfAbsent(s.seat.id().charAt(0), r -> new StringBuilder(r + " " + s.seat.type() + ":"))
                .append(' ').append(s.seat.id()).append(mark);
        }
        return rows.values().stream().map(StringBuilder::toString).collect(Collectors.joining("\n"));
    }
}

// ===================== booking entity =====================
class Booking {
    final String id, userId, showId;
    final List<String> seatIds;
    final int amount;
    final LocalDateTime holdUntil;
    private BookingStatus status = BookingStatus.PENDING;   // changed only under the show's lock
    private String txnId;
    private int refund;

    Booking(String id, String userId, String showId, List<String> seatIds, int amount, LocalDateTime holdUntil) {
        this.id = id; this.userId = userId; this.showId = showId;
        this.seatIds = List.copyOf(seatIds); this.amount = amount; this.holdUntil = holdUntil;
    }

    BookingStatus status() { return status; }
    void moveTo(BookingStatus next) {
        boolean ok = switch (status) {
            case PENDING -> next != BookingStatus.PENDING;
            case CONFIRMED -> next == BookingStatus.CANCELLED;
            default -> false;                               // terminal states
        };
        if (!ok) throw new IllegalStateException(id + " cannot go from " + status + " to " + next);
        status = next;
    }
    void paid(String txnId) { this.txnId = txnId; }
    void refunded(int amount) { this.refund = amount; }

    @Override public String toString() {
        return id + " " + userId + " " + seatIds + " Rs " + amount + " " + status
                + (txnId != null ? " txn=" + txnId : "") + (refund > 0 ? " refund=Rs " + refund : "");
    }
}

// ===================== repositories =====================
class ShowRepository {
    private final Map<String, Show> shows = new ConcurrentHashMap<>();
    void save(Show s) { shows.put(s.id(), s); }
    Show get(String id) {
        Show s = shows.get(id);
        if (s == null) throw new NotFoundException("show", id);
        return s;
    }
    Collection<Show> all() { return shows.values(); }
}

class BookingRepository {
    private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
    void save(Booking b) { bookings.put(b.id, b); }
    Booking get(String id) {
        Booking b = bookings.get(id);
        if (b == null) throw new NotFoundException("booking", id);
        return b;
    }
    long count(BookingStatus status) { return bookings.values().stream().filter(b -> b.status() == status).count(); }
}

// ===================== services =====================
class CatalogService {
    private final ShowRepository shows;
    CatalogService(ShowRepository shows) { this.shows = shows; }

    List<Show> findShows(String city, String movieTitle) {
        return shows.all().stream()
                .filter(s -> s.cinema().city().name().equalsIgnoreCase(city))
                .filter(s -> s.movie().title().equalsIgnoreCase(movieTitle))
                .sorted(Comparator.comparing(Show::startsAt).thenComparing(Show::id))
                .toList();
    }
}

class BookingService {
    static final int MAX_SEATS = 6;
    private final ShowRepository shows;
    private final BookingRepository bookings;
    private final PricingStrategy pricing;
    private final TimeSource clock;
    private final Duration holdTtl;
    private final AtomicLong seq = new AtomicLong();

    BookingService(ShowRepository shows, BookingRepository bookings, PricingStrategy pricing,
                   TimeSource clock, Duration holdTtl) {
        this.shows = shows; this.bookings = bookings; this.pricing = pricing; this.clock = clock; this.holdTtl = holdTtl;
    }

    Booking holdSeats(String userId, String showId, List<String> seatIds) {
        if (seatIds.isEmpty() || seatIds.size() > MAX_SEATS)
            throw new IllegalArgumentException("pick 1 to " + MAX_SEATS + " seats");
        if (new HashSet<>(seatIds).size() != seatIds.size()) throw new IllegalArgumentException("duplicate seats");
        Show show = shows.get(showId);
        show.lock.lock();
        try {
            LocalDateTime now = clock.now();
            if (!now.isBefore(show.startsAt())) throw new BookingException("show " + showId + " already started");
            show.ensureFree(seatIds, now);                // throws if any seat is taken: nothing changes
            String id = "BK-" + seq.incrementAndGet();
            LocalDateTime until = now.plus(holdTtl);
            show.hold(seatIds, id, until);
            int amount = seatIds.stream().mapToInt(sid -> pricing.priceOf(show.seat(sid), show)).sum();
            Booking b = new Booking(id, userId, showId, seatIds, amount, until);
            bookings.save(b);
            return b;
        } finally {
            show.lock.unlock();
        }
    }

    Booking confirm(String bookingId, PaymentMethod payment) {
        Booking b = bookings.get(bookingId);
        Show show = shows.get(b.showId);
        show.lock.lock();
        try {                                             // step 1: is the hold still ours?
            ensureStillHeld(b, show);
        } finally {
            show.lock.unlock();
        }
        PaymentResult result = payment.pay(b.id, b.amount);   // step 2: slow call, no lock held
        show.lock.lock();
        try {                                             // step 3: re-check, then commit
            if (!result.success()) {
                show.release(b.seatIds, b.id);
                b.moveTo(BookingStatus.PAYMENT_FAILED);
                throw new PaymentFailedException(b.id, result.reason());
            }
            ensureStillHeld(b, show);                     // hold may have expired during payment (refund needed)
            show.markBooked(b.seatIds, b.id);
            b.paid(result.txnId());
            b.moveTo(BookingStatus.CONFIRMED);
            return b;
        } finally {
            show.lock.unlock();
        }
    }

    // caller holds show.lock
    private void ensureStillHeld(Booking b, Show show) {
        if (b.status() != BookingStatus.PENDING) throw new IllegalStateException(b.id + " is " + b.status());
        if (!show.isHeldBy(b.seatIds, b.id, clock.now())) {
            show.release(b.seatIds, b.id);
            b.moveTo(BookingStatus.EXPIRED);
            throw new HoldExpiredException(b.id);
        }
    }

    Booking cancel(String bookingId) {
        Booking b = bookings.get(bookingId);
        Show show = shows.get(b.showId);
        show.lock.lock();
        try {
            LocalDateTime now = clock.now();
            if (b.status() == BookingStatus.CONFIRMED) {
                if (!now.isBefore(show.startsAt())) throw new BookingException("cannot cancel after show start");
                boolean early = !now.plusHours(4).isAfter(show.startsAt());   // 4h or more before start
                b.refunded(early ? b.amount : b.amount / 2);
            }
            b.moveTo(BookingStatus.CANCELLED);            // PENDING -> CANCELLED is also allowed
            show.release(b.seatIds, b.id);
            return b;
        } finally {
            show.lock.unlock();
        }
    }

    String seatMap(String showId) {
        Show show = shows.get(showId);
        show.lock.lock();
        try { return show.seatMap(clock.now()); } finally { show.lock.unlock(); }
    }
}

// ===================== driver =====================
public class Main {
    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (BookingException | IllegalArgumentException | IllegalStateException e) {
            System.out.println(label + " -> rejected: " + e.getMessage());
        }
    }

    static List<Seat> layout() {
        List<Seat> seats = new ArrayList<>();
        for (int i = 1; i <= 4; i++) seats.add(new Seat("A" + i, SeatType.REGULAR));
        for (int i = 1; i <= 4; i++) seats.add(new Seat("B" + i, SeatType.PREMIUM));
        for (int i = 1; i <= 2; i++) seats.add(new Seat("C" + i, SeatType.RECLINER));
        return seats;
    }

    public static void main(String[] args) throws Exception {
        // ---- wiring ----
        ManualClock clock = new ManualClock(LocalDateTime.of(2026, 12, 11, 10, 0));   // a Friday
        City blr = new City("Bengaluru"), mum = new City("Mumbai");
        Screen s1 = new Screen("SCR-1", "Audi 1", layout());
        Cinema galaxy = new Cinema("CIN-1", "Galaxy Koramangala", blr, List.of(s1));
        Cinema star = new Cinema("CIN-2", "Star Andheri", mum, List.of(new Screen("SCR-9", "Audi 1", layout())));
        Movie heist = new Movie("MV-1", "Monsoon Heist", 140);

        ShowRepository showRepo = new ShowRepository();
        showRepo.save(new Show("SH-2", heist, galaxy, s1, LocalDateTime.of(2026, 12, 12, 18, 0)));   // Saturday
        showRepo.save(new Show("SH-1", heist, galaxy, s1, LocalDateTime.of(2026, 12, 11, 21, 0)));   // Friday
        showRepo.save(new Show("SH-3", heist, star, star.screens().get(0), LocalDateTime.of(2026, 12, 11, 20, 0)));

        PricingStrategy pricing = new WeekendSurgePricing(
                new SeatTypePricing(Map.of(SeatType.REGULAR, 200, SeatType.PREMIUM, 350, SeatType.RECLINER, 600)), 20);
        BookingRepository bookingRepo = new BookingRepository();
        BookingService booking = new BookingService(showRepo, bookingRepo, pricing, clock, Duration.ofMinutes(10));
        CatalogService catalog = new CatalogService(showRepo);

        System.out.println("-- 1. search: Monsoon Heist in Bengaluru");
        for (Show s : catalog.findShows("bengaluru", "Monsoon Heist"))
            System.out.println(s.id() + " " + s.cinema().name() + " " + s.startsAt() + " " + s.startsAt().getDayOfWeek());

        System.out.println("-- 2. hold + pay (UPI)");
        Booking asha = booking.holdSeats("asha", "SH-1", List.of("B1", "B2"));
        System.out.println("held:      " + asha);
        System.out.println("confirmed: " + booking.confirm(asha.id, new UpiPayment("asha@okbank")));
        Booking weekend = booking.holdSeats("kabir", "SH-2", List.of("B1", "B2"));
        System.out.println("weekend price for the same seats: Rs " + weekend.amount);

        System.out.println("-- 3. hold expiry (TTL 10 min)");
        Booking ravi = booking.holdSeats("ravi", "SH-1", List.of("C1", "C2"));
        attempt("meera holds C1 while ravi's hold is live", () -> booking.holdSeats("meera", "SH-1", List.of("C1")));
        clock.advance(Duration.ofMinutes(10));
        Booking meera = booking.holdSeats("meera", "SH-1", List.of("C1"));
        System.out.println("after 10 min meera got C1: " + meera.id);
        attempt("ravi pays late", () -> booking.confirm(ravi.id, new UpiPayment("ravi@okbank")));
        System.out.println("ravi's booking: " + ravi.status());

        System.out.println("-- 4. payment failure releases seats");
        Booking dev = booking.holdSeats("dev", "SH-1", List.of("A1"));
        attempt("dev pays with a declined card", () -> booking.confirm(dev.id, new CardPayment("0000")));
        System.out.println("dev's booking: " + dev.status());
        System.out.println(booking.seatMap("SH-1"));

        System.out.println("-- 5. cancellation and refund");
        clock.advance(Duration.ofHours(2));                       // 12:10, show at 21:00
        System.out.println("cancel early: " + booking.cancel(asha.id));
        Booking late = booking.holdSeats("nina", "SH-1", List.of("B3"));
        booking.confirm(late.id, new CardPayment("4242"));
        clock.advance(Duration.ofHours(6));                       // 18:10, less than 4h before 21:00
        System.out.println("cancel late:  " + booking.cancel(late.id));

        System.out.println("-- 6. edge cases");
        attempt("unknown seat", () -> booking.holdSeats("x", "SH-1", List.of("Z9")));
        attempt("seven seats", () -> booking.holdSeats("x", "SH-1", List.of("A1", "A2", "A3", "A4", "B1", "B2", "B3")));
        attempt("cancel twice", () -> booking.cancel(asha.id));
        attempt("unknown show", () -> booking.holdSeats("x", "SH-404", List.of("A1")));
        booking.holdSeats("zoya", "SH-1", List.of("C2"));
        attempt("A2+C2 while zoya holds C2", () -> booking.holdSeats("x", "SH-1", List.of("A2", "C2")));
        System.out.println("A2 still free after the failed hold: " + booking.seatMap("SH-1").contains("A2."));

        System.out.println("-- 7. race: 10 users want A3+A4 of SH-3 at the same instant");
        int users = 10;
        AtomicInteger won = new AtomicInteger(), lost = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(users)) {
            for (int i = 1; i <= users; i++) {
                String user = "user" + i;
                pool.submit(() -> {
                    try {
                        start.await();
                        booking.holdSeats(user, "SH-3", List.of("A3", "A4"));
                        won.incrementAndGet();
                    } catch (SeatUnavailableException e) {
                        lost.incrementAndGet();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            }
            start.countDown();
        }                                                          // close() waits for all tasks
        System.out.println("holds granted: " + won.get() + ", rejected: " + lost.get());
        System.out.println(booking.seatMap("SH-3").lines().findFirst().orElse(""));
        System.out.println("bookings by status: confirmed=" + bookingRepo.count(BookingStatus.CONFIRMED)
                + " pending=" + bookingRepo.count(BookingStatus.PENDING)
                + " cancelled=" + bookingRepo.count(BookingStatus.CANCELLED)
                + " expired=" + bookingRepo.count(BookingStatus.EXPIRED)
                + " failed=" + bookingRepo.count(BookingStatus.PAYMENT_FAILED));
    }
}
```

```output
-- 1. search: Monsoon Heist in Bengaluru
SH-1 Galaxy Koramangala 2026-12-11T21:00 FRIDAY
SH-2 Galaxy Koramangala 2026-12-12T18:00 SATURDAY
-- 2. hold + pay (UPI)
held:      BK-1 asha [B1, B2] Rs 700 PENDING
confirmed: BK-1 asha [B1, B2] Rs 700 CONFIRMED txn=UPI-1
weekend price for the same seats: Rs 840
-- 3. hold expiry (TTL 10 min)
meera holds C1 while ravi's hold is live -> rejected: seat C1 is not available
after 10 min meera got C1: BK-4
ravi pays late -> rejected: hold expired for BK-3
ravi's booking: EXPIRED
-- 4. payment failure releases seats
dev pays with a declined card -> rejected: payment failed for BK-5: card declined
dev's booking: PAYMENT_FAILED
A REGULAR: A1. A2. A3. A4.
B PREMIUM: B1X B2X B3. B4.
C RECLINER: C1h C2.
-- 5. cancellation and refund
cancel early: BK-1 asha [B1, B2] Rs 700 CANCELLED txn=UPI-1 refund=Rs 700
cancel late:  BK-6 nina [B3] Rs 350 CANCELLED txn=CARD-4242-BK-6 refund=Rs 175
-- 6. edge cases
unknown seat -> rejected: seat not found: Z9 in SH-1
seven seats -> rejected: pick 1 to 6 seats
cancel twice -> rejected: BK-1 cannot go from CANCELLED to CANCELLED
unknown show -> rejected: show not found: SH-404
A2+C2 while zoya holds C2 -> rejected: seat C2 is not available
A2 still free after the failed hold: true
-- 7. race: 10 users want A3+A4 of SH-3 at the same instant
holds granted: 1, rejected: 9
A REGULAR: A1. A2. A3h A4h
bookings by status: confirmed=0 pending=4 cancelled=2 expired=1 failed=1
```

Output padh ke har must-have dikhta hai: search time order mein, weekend price 700 ki jagah 840 (20% surge), ravi ka hold expire hote hi meera ko seat mili aur ravi ka late payment reject hua, declined card ne seat A1 turant free ki, early cancel pe full refund aur late cancel pe 50%, aur race mein 10 mein se **exactly 1** user ko A3+A4 mila.

## Walkthrough

### `holdSeats(user, showId, seatIds)`

1. **Input validation** (lock ke bahar, sasta kaam): 1–6 seats, duplicates nahi.
2. `ShowRepository` se show lao (nahi mila toh `NotFoundException`).
3. `show.lock.lock()`: ab is show pe sirf hum.
4. `show.ensureFree(seatIds, now)`: **phase 1**, har seat exist karti hai aur free hai? Ek bhi nahi toh `SeatUnavailableException`, aur kuch bhi nahi badla.
5. Booking id banao (`AtomicLong`), `show.hold(...)`: **phase 2**, saari seats HELD, `bookingId` aur `holdUntil` set.
6. Price `PricingStrategy` se, `Booking` (PENDING) save, unlock (`finally` mein).

Check aur act dono ek hi lock ke andar hain, isliye koi doosra thread beech mein ghus hi nahi sakta. Id bhi check pass hone ke baad banti hai, toh failed attempts id waste nahi karte (output mein meera ki booking `BK-4` hai, gap nahi).

### `confirm(bookingId, payment)`: teen steps

| Step | Lock? | Kya hota hai |
|---|---|---|
| 1. Pre-check | Haan | Booking PENDING hai aur seats abhi bhi isi booking ke naam pe held hain? Nahi toh EXPIRED |
| 2. Payment | **Nahi** | `payment.pay(id, amount)`: network call, seconds lag sakte hain |
| 3. Commit | Haan | Payment fail → seats release, PAYMENT_FAILED. Pass → **dobara** hold check, seats BOOKED, CONFIRMED |

Step 3 mein dobara check kyun? Kyunki step 2 ke dauraan lock chhoda tha. Agar payment 11 minute atka raha, toh hold expire ho chuka hoga aur shayad kisi aur ne seat le li hogi. Tab booking EXPIRED hoti hai aur paisa refund karna padta hai (real system mein refund call + reconciliation). Ye "lock chhodo, slow kaam karo, wapas lo aur re-validate karo" pattern optimistic concurrency jaisa hi hai.

### `cancel(bookingId)`

Show lock ke andar: CONFIRMED ho toh refund calculate (`now + 4h <= startsAt` → full, warna half), status CANCELLED, seats release. PENDING booking bhi cancel ho sakti hai (user ne checkout chhod diya), us pe refund zero. `show.release()` sirf wahi seats free karta hai jo **isi booking** ki hain: agar seat expire hoke kisi aur ke paas chali gayi, purani booking ka cancel use free nahi karega. Ye chhota check ek real bug rokta hai.

### Har class kyun hai

- `ShowSeat`: per-show seat state. Iske bina `Seat` pe boolean lagta, jo galat hai.
- `Show`: invariant ("ek seat ek waqt pe ek hi booking ki") ka maalik, isliye lock bhi iske paas.
- `Booking`: user ko dikhne wala record aur status lifecycle. Seats ka "truth" `ShowSeat` mein hai; booking unka reference rakhti hai.
- `BookingService`: orchestration aur lock boundaries. Rules model mein, flow service mein.
- `CatalogService`: read-only search, booking se alag (kal search ko cache ya Elasticsearch pe le jaana ho toh booking code untouched).

## Concurrency

### Race 1: do users, same seat (check-then-act)

Bina lock: thread T1 dekhta hai "A3 free", T2 bhi dekhta hai "A3 free", dono HELD likh dete hain, dono ko "seat mil gayi" bola. Hamara fix: check aur hold ek hi `Show.lock` ke andar. Demo ka scenario 7 yahi hai: `CountDownLatch` se 10 threads ek saath chhode, result `holds granted: 1, rejected: 9`. Print sirf `join` (yahan `ExecutorService.close()`) ke baad hota hai, isliye output deterministic hai.

### Race 2: overlapping multi-seat requests

User X maangta hai [A1, A2], user Y [A2, A3]. Per-seat atomic operation (jaise `putIfAbsent` har seat pe) se X ko A1 mil sakti hai, Y ko A2, aur dono adhoore. Phir rollback ka jhanjhat. Show-level lock + two-phase (pehle saari check, phir saari hold) is problem ko jad se hata deta hai: ek request poori jeetegi, doosri poori haaregi.

### Race 3: confirm vs expiry vs cancel

Ek hi booking pe "confirm" (payment se lauta) aur "cancel" (user ne back dabaya) ek saath aa sakte hain. Dono show lock lete hain, aur `Booking.moveTo()` transition check karta hai. Jo pehle lock lega wo jeetega; doosre ko `IllegalStateException` milega (CANCELLED → CONFIRMED allowed nahi). Expiry lazy hai, toh wo bhi lock ke andar `isHeldBy(now)` se hi decide hoti hai: koi alag thread state nahi badalta.

### Race 4: ids aur counters

`"BK-" + count++` do threads ko same id de sakta hai. `AtomicLong.incrementAndGet()` ([mt-05](#/topic/mt-05)). Repositories `ConcurrentHashMap` hain ([mt-09](#/topic/mt-09)).

### Alternatives

| Approach | Kaise | Kab achha | Trade-off |
|---|---|---|---|
| **Lock per show** (hamara) | `ReentrantLock` ya `synchronized` per `Show` | Multi-seat all-or-nothing | Ek popular show ke saare users ek lock pe; par critical section microseconds ka hai |
| **Per-seat CAS** | Har `ShowSeat` mein `AtomicReference<SeatHold>` + `compareAndSet` | Single-seat bookings, bahut high contention | Multi-seat pe partial success ka rollback khud likhna padega |
| **Lock striping** | Show ke seats ko N stripes mein baanto, sorted order mein lock lo | Stadium-size shows (50k seats) | Lock ordering galat toh deadlock ([mt-11](#/topic/mt-11)) |
| **Single-writer queue** | Har show ka ek actor / single thread jo requests queue se process kare | Flash sales, fairness chahiye | Latency badhti hai, async response |
| **DB level** | `UPDATE show_seat SET status='HELD' WHERE id IN (...) AND status='FREE'`, affected rows check; ya unique constraint; ya `version` column | Multi-instance production | JVM lock kaam nahi karta jab app 5 servers pe ho |

Per-seat CAS kaisa dikhta hai, ek chhota compile hone wala sketch:

```java
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;

class CasSeat {
    record Hold(String bookingId, long untilMillis) {}

    private final AtomicReference<Hold> hold = new AtomicReference<>();   // null = free

    boolean tryHold(String bookingId, long now, long ttl) {
        while (true) {
            Hold current = hold.get();
            boolean free = current == null || now >= current.untilMillis();
            if (!free) return false;
            if (hold.compareAndSet(current, new Hold(bookingId, now + ttl))) return true;
            // someone changed it between get() and CAS: loop and look again
        }
    }

    void release(String bookingId) {
        Hold current = hold.get();
        if (current != null && current.bookingId().equals(bookingId)) hold.compareAndSet(current, null);
    }
}
```

Lock-free hai aur ek seat ke liye badhiya. Par jaise hi do seats all-or-nothing chahiye, tumhe "pehli mili, doosri nahi mili, toh pehli release karo" likhna padega, aur beech ke us pal mein teesra user pehli seat ko "taken" dekh ke wapas ja chuka hoga (false rejection). Isliye interview mein show-level lock default rakho aur CAS ko "single-seat ya hot path optimisation" ke roop mein bolo.

::: interview
"Aapka app 5 servers pe chal raha hai, ab?" JVM ka `ReentrantLock` ek process tak hi hai. Source of truth DB ko banao: seat row pe conditional update (`... WHERE status = 'FREE'` aur affected rows == seats count, ek transaction mein), ya Redis mein `SET seat:SH1:A3 BK-9 NX PX 600000` jaisa hold with TTL. Distributed design, waiting room aur hot shows ki baat [hld-d10](#/topic/hld-d10) mein hai.
:::

::: warn
Payment ke dauraan show lock pakad ke rakhna sabse mehenga galti hai. Gateway 5 second le, toh us show ke saare users 5 second rukenge. Hamare code mein lock teen chhote hisson mein liya jaata hai aur payment unke beech, bina lock ke.
:::

## Extensions the interviewer will ask for

### 1. "Tuesday ko 30% off"

Nayi class, kuch nahi badla:

```java nocheck
class TuesdayOffer implements PricingStrategy {
    private final PricingStrategy inner;
    TuesdayOffer(PricingStrategy inner) { this.inner = inner; }
    @Override public int priceOf(Seat seat, Show show) {
        int p = inner.priceOf(seat, show);
        return show.startsAt().getDayOfWeek() == DayOfWeek.TUESDAY ? p * 70 / 100 : p;
    }
}
// wiring in Main: new TuesdayOffer(new WeekendSurgePricing(new SeatTypePricing(base), 20))
```

Coupons user-specific hote hain (code, usage limit), wo pricing strategy se alag ek `DiscountService` ke peeche rakho jo checkout pe apply ho, warna seat price aur coupon ka logic mix ho jaata hai.

### 2. "Wallet payment add karo"

`class WalletPayment implements PaymentMethod` jo wallet balance check kare. Wallet ka balance shared state hai, toh uska debit atomic hona chahiye (`synchronized` per wallet ya `AtomicLong` CAS loop). `BookingService` mein zero change.

### 3. "Booking confirm hone pe SMS/email bhejo"

Observer ([lld-09](#/topic/lld-09)): `interface BookingListener { void onConfirmed(Booking b); }`, `BookingService` mein `List<BookingListener>` (`CopyOnWriteArrayList`). Notify **lock chhodne ke baad** karo, aur async (executor) rakho, taaki slow SMS gateway booking flow na roke.

### 4. "Expired holds background mein saaf karo"

`ScheduledExecutorService` har minute saare shows pe `releaseExpired(now)` chalaye (har show apna lock leke). Lazy expiry correctness ke liye already kaafi hai; ye sirf seat map ko saaf aur `Booking` status ko time pe EXPIRED karne ke liye hai (taaki "your hold expired" notification bhej sako).

### 5. "Show full hai toh waitlist"

`Show` ke paas ek `Deque<WaitlistEntry>`. Jab `release()` seats free kare (cancel/expiry/payment fail), lock ke andar waitlist ke pehle user ke liye auto-hold bana do aur listener se notify karo. Fairness ka sawaal: FIFO, aur ek user ek hi baar.

### 6. "Seat layout mein gaps, wheelchair seats, couple seats"

`Seat` record mein `SeatType` ke saath flags (`accessible`), aur couple seat ke liye "ye do seats sirf saath mein bikengi" rule `Show.ensureFree` mein. Layout ko `Screen` ke andar rows/columns grid ke roop mein rakho taaki UI gaps dikha sake.

## Common mistakes

- **`Seat` pe `isBooked`**: physical seat aur show ki seat ko ek maan lena. Ek show ki booking saare shows pe lag jaati hai.
- **Global lock**: `BookingService` ke har method pe `synchronized`. Correct hai par poora shahar ek queue mein. Lock per show lo.
- **Payment lock ke andar**: slow I/O lock pakad ke. Lock teen hisson mein todo aur commit se pehle re-validate karo.
- **Partial hold**: seats ek-ek karke hold karna, beech mein fail hone pe pehli seats atki reh jaana. Pehle saari check, phir saari hold.
- **Hold expiry ke liye `Thread.sleep` ya `System.currentTimeMillis()` seedha andar**: demo flaky, test impossible. Clock inject karo.
- **Release mein owner check nahi**: purani (expired) booking ka cancel kisi naye user ki seat free kar deta hai.
- **Status `String` mein**: `"confirmed"`, `"Confirmed"`, `"CONFIRMED"`. Enum + transition check.
- **Racing threads ke andar print karna**: output har run alag. Join ke baad aggregates print karo.
- **Price `double` mein**: paisa floating point mein nahi. `int`/`long` paise ya `BigDecimal`.

## Quick recap

- Hierarchy: City → Cinema → Screen → Seat (static), aur Show → ShowSeat (per-show state). `Seat` aur `ShowSeat` alag rakhna sabse important modelling decision hai.
- `Show` aggregate root hai: seat invariants aur lock dono uske paas. Lock per show, global nahi.
- Hold: all-or-nothing, two-phase (pehle check, phir hold), TTL ke saath; expiry lazy, clock injectable.
- Confirm: lock → validate → **unlock** → payment → lock → re-validate → commit. Payment fail = seats turant free.
- Pricing Strategy + Decorator (surge, offers stack hote hain); payment Strategy jo call pe chuni jaati hai.
- Booking status ek enum state machine hai, galat transition pe exception.
- Alternatives: per-seat CAS (single seat), lock striping (bahut badi venues), single-writer queue (flash sale), aur multi-instance pe DB conditional update / Redis `SET NX PX`.

::: card
@q BookMyShow LLD mein `Seat` aur `ShowSeat` alag kyun?
@a `Seat` screen ka physical hissa hai (id, type) jo har show mein same hai. Booked/held state sirf ek show ke liye hota hai, isliye wo `ShowSeat` mein jaata hai. `Seat` pe `booked` flag lagaya toh ek show ki booking baaki saare shows mein bhi dikhegi.
:::

::: card
@q Seat booking mein lock kis level pe rakhoge aur kyun?
@a Per show. Invariant ("ek seat ek hi booking ki, multi-seat all-or-nothing") ek show ke andar hai, toh lock bhi wahi. Alag shows parallel chalte hain. Global lock correct hai par poora system ek queue mein; per-seat lock multi-seat atomicity nahi deta.
:::

::: card
@q Multi-seat hold ko all-or-nothing kaise banate ho?
@a Show lock ke andar do phase: pehle saari seats check karo (exist + free), ek bhi fail toh exception aur kuch nahi badla. Sab theek ho tabhi saari seats HELD karo. Isse rollback likhna hi nahi padta.
:::

::: card
@q Payment gateway call lock ke andar kyun nahi?
@a Payment seconds le sakta hai; lock pakda raha toh us show ke saare users atak jaayenge. Isliye lock lo → hold validate → unlock → pay → lock dobara → re-validate → BOOKED. Re-validate zaroori hai kyunki payment ke dauraan hold expire ho sakta hai.
:::

::: card
@q Hold expiry bina background thread ke kaise?
@a Lazy expiry: `ShowSeat` mein `holdUntil` store karo, aur "free hai?" check `now >= holdUntil` ko bhi free maane. Jab agla user seat maange, expired hold apne aap free dikhti hai. Background sweeper sirf cleanup aur notifications ke liye optional hai.
:::

::: card
@q Payment success aaya par hold expire ho chuka tha. Kya karoge?
@a Booking ko CONFIRMED nahi karenge kyunki seat shayad kisi aur ko mil chuki. Status EXPIRED, aur payment ka refund trigger karo (real system mein refund API + reconciliation job). User ko clear message: "hold expire ho gaya, paisa wapas aa jaayega".
:::

::: card
@q Pricing mein Strategy aur Decorator dono kaise use hue?
@a `PricingStrategy` interface hai (Strategy). `SeatTypePricing` base price deta hai, `WeekendSurgePricing` kisi bhi strategy ko wrap karke surge jodta hai (Decorator). Naye rules (offer, first-day show) nayi wrapper class se stack hote hain, service nahi badalti.
:::

::: card
@q Payment method constructor mein inject karoge ya method argument mein?
@a Method argument mein: `confirm(bookingId, paymentMethod)`. User har checkout pe alag method chunta hai (UPI, card, wallet), toh ye per-call choice hai. Pricing jaisi system-wide policy constructor se inject hoti hai.
:::

::: card
@q Per-seat CAS kab better hai aur kab nahi?
@a Single-seat booking aur bahut high contention pe: `AtomicReference.compareAndSet` lock-free hai. Multi-seat all-or-nothing mein CAS partial success deta hai, rollback khud likhna padta hai aur beech mein doosre users false rejection dekhte hain. Tab show-level lock simpler hai.
:::

::: card
@q App 5 servers pe chale toh JVM lock ka kya?
@a JVM lock ek process tak hai, kaam nahi karega. Source of truth DB: `UPDATE show_seat SET status='HELD' WHERE ... AND status='FREE'` aur affected rows check, ya `version` column se optimistic locking, ya Redis `SET key NX PX ttl` wala hold. Ye HLD design (hld-d10) ka hissa hai.
:::

::: card
@q Cancellation mein `release()` owner check kyun karta hai?
@a Ho sakta hai purani booking ka hold expire hua aur seat kisi naye user ke paas chali gayi. Agar release bina check ke seat free kare, toh naye user ki seat chhin jaayegi. Isliye sirf wahi seat free hoti hai jiska `bookingId` is booking ka hai.
:::

::: card
@q Booking status ke liye State pattern kyun nahi lagaya?
@a Paanch states hain par har state mein behaviour lagbhag same hai, farak sirf allowed transitions ka hai. Ek enum + `moveTo()` mein transition check kaafi hai. State pattern tab jab har state mein methods ka behaviour alag ho (jaise vending machine).
:::

::: quiz
@q User ne A1, A2, A3 maangi; A2 kisi aur ne hold kar rakhi hai. Hamara system kya karega?
@options
- A1 aur A3 hold karke A2 ke liye waitlist
- Poora request reject, A1 aur A3 bhi free rehti hain
- A1 hold, phir A2 pe exception, A1 hold reh jaati hai
- A2 ka hold tod ke teeno is user ko de dega
@answer 2
@explain Hold all-or-nothing hai: show lock ke andar pehle saari seats check hoti hain, ek bhi taken ho toh `SeatUnavailableException` aur koi state nahi badla. Option 3 wahi bug hai jo per-seat locking + bina rollback ke aata hai.
:::

::: quiz
@q `confirm()` mein payment ke baad hold dobara kyun check karte hain?
@options
- Kyunki payment gateway galat amount bhej sakta hai
- Kyunki payment ke dauraan lock chhoda tha, aur us beech hold expire hoke seat kisi aur ko mil sakti hai
- Kyunki `ReentrantLock` reentrant nahi hai
- Ye sirf logging ke liye hai
@answer 2
@explain Lock teen hisson mein liya: validate, (bina lock) pay, commit. Beech mein state badal sakti hai, isliye commit se pehle re-validate. Expire mila toh booking EXPIRED aur refund.
:::

::: quiz
@q Do alag shows (6 PM aur 9 PM) ki bookings ke beech kya relation hai hamare design mein?
@options
- Dono ek global lock share karte hain
- Dono ke alag `Show.lock`, toh ek doosre ko block nahi karti
- 9 PM wali booking 6 PM wali ke khatam hone ka wait karti hai
- Repository ka `ConcurrentHashMap` dono ko serialise karta hai
@answer 2
@explain Lock per show hai. `ConcurrentHashMap` sirf map access ko safe banata hai, booking logic ko serialise nahi karta.
:::

::: quiz
@q Weekend surge aur "Tuesday offer" dono pricing rules chahiye. Sabse saaf design?
@options
- `BookingService` mein `if (weekend) ... else if (tuesday) ...`
- Har rule ek `PricingStrategy` decorator jo andar wali strategy ko wrap kare
- `Seat` record mein price field aur har din update karo
- `SeatType` enum mein har din ka price
@answer 2
@explain Decorators stack hote hain: `new TuesdayOffer(new WeekendSurgePricing(new SeatTypePricing(base), 20))`. Naya rule = nayi class (OCP). Option 1 har rule pe service badalta hai.
:::

::: quiz
@q 10 threads `CountDownLatch` ke baad ek saath A3+A4 hold karte hain. Correct output kya hona chahiye?
@options
- 10 granted, 0 rejected
- 1 granted, 9 rejected
- 0 granted, 10 rejected (deadlock)
- Har run mein alag
@answer 2
@explain Check aur hold ek hi show lock ke andar hain, toh pehla thread jo lock le, wahi jeetega; baaki ko seats HELD dikhengi. Kaun jeeta ye har run alag ho sakta hai, par count hamesha 1/9, isliye hum sirf count print karte hain.
:::

::: quiz
@q Hold TTL test karne ka sabse achha tareeka?
@options
- `Thread.sleep(600_000)` aur phir check
- TTL ko 1 ms kar do
- `TimeSource` inject karo, test/demo mein `ManualClock.advance(10 min)`
- `System.currentTimeMillis()` ko mock nahi kar sakte, isliye test skip
@answer 3
@explain Injectable clock se time tumhare control mein hai: test fast, deterministic aur boundary (exactly 10 min) pe bhi check ho sakta hai.
:::

::: quiz
@q App ko 3 instances pe deploy kiya. Double booking rokne ke liye kya kaafi hai?
@options
- `Show.lock` ko `static` bana do
- `synchronized` ko `ReentrantLock` se badal do
- DB mein conditional update (`WHERE status='FREE'`) / unique constraint / optimistic version, ya Redis `SET NX` hold
- `ConcurrentHashMap` ko `Collections.synchronizedMap` se badal do
@answer 3
@explain JVM ke saare locks ek process tak seemit hain, `static` bhi. Multiple instances mein shared source of truth (DB/Redis) pe atomic operation chahiye.
:::
