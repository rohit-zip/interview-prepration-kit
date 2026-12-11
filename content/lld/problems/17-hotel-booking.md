# Machine coding: Hotel Booking

Hotel booking machine-coding mein BookMyShow ([lld-m05](#/topic/lld-m05)) jaisa lagta hai, par ek bada farak hai: yahan resource ek seat nahi, **date range** hai. Room 101 ek raat ke liye asha ka ho sakta hai aur agli raat ravi ka. Isliye asli sawaal ye ban jaata hai: "do date ranges overlap karti hain ya nahi?", "check-out wale din naya guest aa sakta hai ya nahi?", aur "aakhri room pe do log ek saath click karein toh?".

Is chapter mein hum [lld-04](#/topic/lld-04) wala process follow karenge: requirements → entities → patterns → ek runnable Java file → concurrency → extensions. Pricing aur cancellation policy Strategy ([lld-09](#/topic/lld-09)) se, weekend/seasonal surcharge Decorator ([lld-07](#/topic/lld-07)) se, aur "last room" wali race per-room lock ([mt-02](#/topic/mt-02), [mt-04](#/topic/mt-04)) se. Distributed version (inventory table, DB locks, overbooking) [hld-d24](#/topic/hld-d24) mein hai.

## Problem statement

> Ek hotel booking system banao (OYO / MakeMyTrip / Booking.com ka chhota in-memory version).
>
> Platform pe kai hotels hain, har hotel ek city mein. Har hotel ke rooms alag **room types** ke hain (Standard, Deluxe, Suite). User city aur dates dekar search karta hai, ek room type chunta hai, pay karta hai, aur booking confirm hoti hai. Booking cancel bhi ho sakti hai, aur refund hotel ki cancellation policy pe depend karta hai.

### Must-haves

1. Hotels, room types aur rooms register karna.
2. **Search**: city + check-in + check-out → har hotel aur room type ke liye kitne rooms free hain aur poori stay ka total price.
3. **Book**: user, hotel, room type, dates, payment → ek specific room allot karo, payment lo, booking confirm karo. Koi room free nahi toh clear error.
4. Dates: **check-in inclusive, check-out exclusive**. 8 se 10 Jan ki stay = 8 aur 9 ki raat. 10 Jan ko wahi room kisi aur ko mil sakta hai.
5. **Payment fail** ho toh room turant wapas free.
6. **Cancel**: hotel ki policy ke hisaab se refund (Flexible, Moderate, Non-refundable). Ek booking do baar cancel nahi honi chahiye.
7. **Pricing**: room type ka base rate, weekend (Friday/Saturday night) pe surcharge, aur peak season (jaise 20–31 Dec) pe alag surcharge.
8. **Concurrency**: kai users ek saath same hotel ka aakhri room same dates ke liye book karein, toh **exactly ek** jeete.

### Good-to-haves

- Ek booking mein multiple rooms (all-or-nothing).
- Booking modify karna (dates badalna).
- Room ka maintenance block (kuch din ke liye bechna band).
- Notifications (email/SMS) booking confirm aur cancel hone pe.
- Overbooking allowance (airlines jaisa thoda sa over-sell).

### Interface

Method calls hi kaafi hain, koi command parser nahi:

```text
search(city, DateRange)                              -> List<Offer>
book(userId, hotelId, RoomType, DateRange, payToken) -> Booking   (or exception)
cancel(bookingId)                                    -> refund amount
```

## Clarifying questions

Interviewer se ye sawaal poocho aur jawab `Main` ke upar comment mein likh do:

- **User room number chunta hai ya room type?** Room type. Room number system allot karta hai (pehla free room, number ke order mein). Real OTAs bhi type bechte hain, room nahi.
- **Ek booking = ek room?** Haan, must-have mein. Multiple rooms good-to-have hai (extensions mein lock ordering ke saath).
- **Date boundaries?** `[checkIn, checkOut)`. Check-out wale din agla guest check-in kar sakta hai. Check-in aaj se pehle ka nahi ho sakta. Max 30 raatein per booking.
- **Price kis cheez pe?** Per night. Total = har raat ka rate jodo. Weekend surcharge un raaton pe jinki **raat** Friday ya Saturday ki hai (check-out din nahi).
- **Money ka type?** Whole rupees `long` mein (demo simple rakhne ke liye). Paise chahiye toh `long paise` ya `BigDecimal`, `double` kabhi nahi ([BNPL](#/topic/lld-m18) mein ye detail mein hai).
- **Refund kaise calculate?** Policy hotel ki hai, booking ke waqt fix. Refund % "aaj se check-in kitne din door hai" pe depend karta hai. Aaj ki date injected clock se aati hai.
- **Payment kahan se?** Bahar ka gateway, interface ke peeche. Fake gateway "bad" se shuru hone wale token ko decline karta hai.
- **Concurrency?** Haan, multiple users parallel book karenge. Single JVM, in-memory. Multi-instance ka jawab DB level pe (Concurrency section).
- **Out of scope**: user accounts/auth, reviews, room photos, taxes/GST, currency conversion, persistence.

::: tip
"Check-out exclusive" ek line ka assumption hai, par yahi decide karta hai ki overlap check `<` hoga ya `<=`. Isko pehle 5 minute mein clear karo, warna demo mein 10 Jan ka back-to-back booking galat reject hoga.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Hotel` | Entity (record, data immutable) | id, naam, city, apni `PricingStrategy` aur `CancellationPolicy` |
| `Room` | Entity | Number, type, aur apna **calendar** (kaunsi range kis booking ke paas hai); apna lock |
| `Booking` | Entity | User, room, range, amount, status lifecycle `HELD → CONFIRMED → CANCELLED` (ya `PAYMENT_FAILED`) |
| `DateRange` | Value object (record) | `[checkIn, checkOut)`, nights, overlap check |
| `Offer` | Value object (record) | Search result: hotel, type, free rooms, total price |
| `RoomType`, `BookingStatus` | Enum | Closed sets |
| `PricingStrategy` (+ `BaseRatePricing`, `WeekendSurcharge`, `SeasonalPricing`) | Strategy + Decorator | Kisi raat ka rate |
| `CancellationPolicy` (+ `Flexible`, `Moderate`, `NonRefundable`) | Strategy | Refund % |
| `PaymentGateway` / `FakePaymentGateway` | Interface (Adapter boundary) | Charge, refund |
| `HotelRepository`, `BookingRepository` | Repository | In-memory storage |
| `BookingService` | Service | Search, book, cancel ka orchestration |
| `DateSource` / `ManualDateSource` | Strategy (clock) | "Aaj" kaunsa din hai |

```mermaid
classDiagram
    class BookingService
    class Hotel
    class Room
    class Booking
    class DateRange
    class PricingStrategy
    <<interface>> PricingStrategy
    class CancellationPolicy
    <<interface>> CancellationPolicy
    class PaymentGateway
    <<interface>> PaymentGateway
    BookingService --> HotelRepository
    BookingService --> BookingRepository
    BookingService --> PaymentGateway
    HotelRepository o-- Hotel
    HotelRepository o-- Room
    Hotel --> PricingStrategy
    Hotel --> CancellationPolicy
    Booking --> DateRange
    Room ..> DateRange : holds ranges
    PricingStrategy <|.. WeekendSurcharge
    WeekendSurcharge o-- PricingStrategy : wraps
```

Relationships ek line mein: hotel ke paas rooms hain (repository unhe hotel id se group karta hai), room apni booked ranges khud jaanta hai, booking ek room aur ek range ko point karti hai, aur hotel do strategies carry karta hai jo price aur refund decide karti hain.

::: note
`Room` ke andar calendar kyun, service mein `Map<roomId, List<Booking>>` kyun nahi? Information Expert ([lld-01](#/topic/lld-01)): "kya ye room in dates pe free hai?" ka data room ke paas hai, toh rule aur **lock** bhi wahin. Agar calendar service mein ho, toh har caller ko yaad rakhna padega ki kaunsa lock lena hai. Room ke andar ho toh koi bhi `tryHold` bina lock ke call kar hi nahi sakta.
:::

## Design decisions and patterns

### 1. Availability: per-room calendar, `TreeMap` pe O(log n) overlap check

Har room ek `TreeMap<LocalDate checkIn, Hold>` rakhta hai. Invariant: stored ranges kabhi overlap nahi karti. Ab naye range `r` ke liye sirf **ek** candidate check karna hai: wo stay jiska check-in `r.checkOut` se just pehle hai (`lowerEntry(r.checkOut())`).

Kyun kaafi hai? Stored ranges sorted aur disjoint hain. Jo bhi range `r` se overlap kare, uska check-in `r.checkOut` se pehle hoga. Unme se sabse baad wale check-in ka end bhi sabse baad hoga (disjoint hain). Agar wo bhi `r.checkIn` tak khatam ho chuki hai, toh koi aur overlap nahi kar sakti.

```text
room 101 holds:  [Jan 8, Jan 10)   [Jan 10, Jan 12)
new request:     [Jan 9, Jan 11)
lowerEntry(Jan 11) = Jan 10 hold -> [Jan 10, Jan 12) overlaps [Jan 9, Jan 11)? 10 < 11 and 9 < 12 -> yes, busy
new request:     [Jan 12, Jan 14)
lowerEntry(Jan 14) = Jan 10 hold -> overlaps? 10 < 14 and 12 < 12 -> no, free
```

Overlap formula yaad rakho: `a.start < b.end && b.start < a.end`. Strict `<` hi check-out exclusive ko implement karta hai.

Alternative jo interviewer sun ke khush hota hai: **per-night inventory** (`Map<LocalDate, count>` per room type). Hotel industry asal mein yahi karti hai, kyunki room type level pe "Deluxe, 9 Jan: 3 bache" seedha milta hai aur search fast hota hai. Hum per-room calendar le rahe hain kyunki must-have mein specific room allot karna hai aur code chhota rehta hai. HLD wala version ([hld-d24](#/topic/hld-d24)) per-type-per-night counters pe chalta hai.

### 2. Pricing: Strategy + Decorator

`PricingStrategy.nightlyRate(type, night)` ek raat ka rate deta hai. `BaseRatePricing` type se rate deta hai. `WeekendSurcharge` aur `SeasonalPricing` **dusri strategy ko wrap** karte hain aur upar se % jodte hain. Isse combinations free mein milte hain:

```text
new WeekendSurcharge(new SeasonalPricing(new BaseRatePricing(rates), Dec20, Dec31, 50), 20)
```

Naya rule (early-bird discount, long-stay discount) = ek nayi wrapper class. `BookingService` ko pata bhi nahi chalta. Ye Decorator ([lld-07](#/topic/lld-07)) hai jiska interface Strategy wala hai. Har hotel apna stack rakhta hai, kyunki Goa ka resort aur Delhi ka business hotel alag tarah price karte hain.

### 3. Cancellation: Strategy

`CancellationPolicy.refundPercent(today, checkIn)`. Teen implementations, aur policy `Hotel` pe hai. Naya policy ("48 ghante tak free") = nayi class. Refund amount service calculate karti hai (`amount * percent / 100`), taaki policy sirf ek number de aur money ka rounding ek jagah ho.

### 4. Payment: interface ke peeche, lock ke bahar

`PaymentGateway` bahar ka system hai. Do rules:

- **Interface** taaki test/demo mein fake gateway, production mein Razorpay/Stripe ka adapter ([lld-07](#/topic/lld-07) Adapter).
- **Lock ke bahar call**: payment mein seconds lag sakte hain. Isliye flow hai **hold → pay → confirm/release**. Room pehle `HELD` hota hai (calendar mein entry), lock chhoot jaata hai, phir payment. Fail hua toh `release`.

### 5. Booking lifecycle

`HELD → CONFIRMED → CANCELLED`, ya `HELD → PAYMENT_FAILED`. Transitions `Booking` ke `synchronized` methods mein, galat transition pe exception. Sirf 4 states aur har state mein behaviour almost same, toh State pattern ([lld-09](#/topic/lld-09)) overkill hota; enum + guard method kaafi hai.

### Jo deliberately nahi kiya

- **Singleton `BookingService`** nahi. `Main` ek instance banata hai aur dependencies constructor se deta hai.
- **Generic repository framework** nahi. Do chhote concrete repositories.
- **Har class ka interface** nahi. Sirf wahan jahan badlav realistic hai: pricing, cancellation, payment, clock.

### SOLID notes

- **SRP**: `Room` availability, `Booking` lifecycle, `BookingService` orchestration, strategies sirf calculation.
- **OCP**: naya pricing rule / policy / gateway = nayi class.
- **DIP**: service `PaymentGateway`, `DateSource` interfaces pe depend karti hai, concrete classes `Main` mein wire hoti hain.

## Java code

Poora solution ek file mein, taaki seedha run ho jaaye. Round mein isko [lld-04](#/topic/lld-04) wale package layout (`model/`, `pricing/`, `policy/`, `payment/`, `service/`) mein todna.

```java run
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.MonthDay;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// ========== exceptions ==========
class BookingException extends RuntimeException {
    BookingException(String message) { super(message); }
}

class NotFoundException extends BookingException {
    NotFoundException(String what, String id) { super(what + " not found: " + id); }
}

class NoAvailabilityException extends BookingException {
    NoAvailabilityException(String hotel, RoomType type, DateRange range) {
        super("no " + type + " room free at " + hotel + " for " + range);
    }
}

class PaymentFailedException extends BookingException {
    PaymentFailedException(String bookingId) { super("payment declined for " + bookingId + ", room released"); }
}

// ========== enums + value objects ==========
enum RoomType { STANDARD, DELUXE, SUITE }

enum BookingStatus { HELD, CONFIRMED, PAYMENT_FAILED, CANCELLED }

// Check-in is inclusive, check-out is exclusive: [checkIn, checkOut). Nights = checkIn .. checkOut-1.
record DateRange(LocalDate checkIn, LocalDate checkOut) {
    DateRange {
        Objects.requireNonNull(checkIn, "checkIn");
        Objects.requireNonNull(checkOut, "checkOut");
        if (!checkOut.isAfter(checkIn)) throw new IllegalArgumentException("check-out must be after check-in");
    }
    static DateRange of(String in, String out) { return new DateRange(LocalDate.parse(in), LocalDate.parse(out)); }
    long nights() { return ChronoUnit.DAYS.between(checkIn, checkOut); }
    List<LocalDate> nightDates() { return checkIn.datesUntil(checkOut).toList(); }
    boolean overlaps(DateRange o) { return checkIn.isBefore(o.checkOut) && o.checkIn.isBefore(checkOut); }
    @Override public String toString() { return checkIn + ".." + checkOut; }
}

record Offer(String hotelId, String hotelName, RoomType type, int freeRooms, long totalPrice) {}

// ========== clock ==========
interface DateSource { LocalDate today(); }

final class ManualDateSource implements DateSource {
    private LocalDate today;
    ManualDateSource(LocalDate start) { this.today = start; }
    @Override public synchronized LocalDate today() { return today; }
    synchronized void set(LocalDate date) { this.today = date; }
}

// ========== pricing strategies (Strategy + Decorator) ==========
interface PricingStrategy { long nightlyRate(RoomType type, LocalDate night); }

final class BaseRatePricing implements PricingStrategy {
    private final Map<RoomType, Long> rates;
    BaseRatePricing(Map<RoomType, Long> rates) { this.rates = new EnumMap<>(rates); }
    @Override public long nightlyRate(RoomType type, LocalDate night) {
        Long rate = rates.get(type);
        if (rate == null) throw new IllegalArgumentException("no rate for " + type);
        return rate;
    }
}

final class WeekendSurcharge implements PricingStrategy {            // Friday and Saturday nights cost more
    private final PricingStrategy inner;
    private final int percent;
    WeekendSurcharge(PricingStrategy inner, int percent) { this.inner = inner; this.percent = percent; }
    @Override public long nightlyRate(RoomType type, LocalDate night) {
        long base = inner.nightlyRate(type, night);
        DayOfWeek d = night.getDayOfWeek();
        return (d == DayOfWeek.FRIDAY || d == DayOfWeek.SATURDAY) ? base * (100 + percent) / 100 : base;
    }
}

final class SeasonalPricing implements PricingStrategy {             // e.g. Dec 20..Dec 31 peak season
    private final PricingStrategy inner;
    private final MonthDay from, to;                                 // inclusive, same calendar year
    private final int percent;
    SeasonalPricing(PricingStrategy inner, MonthDay from, MonthDay to, int percent) {
        this.inner = inner; this.from = from; this.to = to; this.percent = percent;
    }
    @Override public long nightlyRate(RoomType type, LocalDate night) {
        long base = inner.nightlyRate(type, night);
        MonthDay md = MonthDay.from(night);
        return (!md.isBefore(from) && !md.isAfter(to)) ? base * (100 + percent) / 100 : base;
    }
}

// ========== cancellation policies (Strategy) ==========
interface CancellationPolicy { int refundPercent(LocalDate today, LocalDate checkIn); }

final class FlexiblePolicy implements CancellationPolicy {           // full refund until the day before check-in
    @Override public int refundPercent(LocalDate today, LocalDate checkIn) {
        return ChronoUnit.DAYS.between(today, checkIn) >= 1 ? 100 : 0;
    }
}

final class ModeratePolicy implements CancellationPolicy {           // 7+ days: 100%, 2-6 days: 50%, else 0
    @Override public int refundPercent(LocalDate today, LocalDate checkIn) {
        long days = ChronoUnit.DAYS.between(today, checkIn);
        return days >= 7 ? 100 : days >= 2 ? 50 : 0;
    }
}

final class NonRefundablePolicy implements CancellationPolicy {
    @Override public int refundPercent(LocalDate today, LocalDate checkIn) { return 0; }
}

// ========== payment (external system behind an interface) ==========
record PaymentResult(boolean success, String paymentId) {}

interface PaymentGateway {
    PaymentResult charge(String userId, long amount, String token);
    void refund(String paymentId, long amount);
}

final class FakePaymentGateway implements PaymentGateway {
    private final AtomicLong seq = new AtomicLong();
    private final AtomicLong charged = new AtomicLong(), refunded = new AtomicLong();
    @Override public PaymentResult charge(String userId, long amount, String token) {
        if (token.startsWith("bad")) return new PaymentResult(false, null);
        charged.addAndGet(amount);
        return new PaymentResult(true, "PAY-" + seq.incrementAndGet());
    }
    @Override public void refund(String paymentId, long amount) { refunded.addAndGet(amount); }
    long totalCharged() { return charged.get(); }
    long totalRefunded() { return refunded.get(); }
}

// ========== model ==========
record Hotel(String id, String name, String city, PricingStrategy pricing, CancellationPolicy policy) {}

final class Room {
    private record Hold(String bookingId, DateRange range) {}

    private final String id, hotelId, number;
    private final RoomType type;
    // checkIn -> hold; stored ranges never overlap. Guarded by "this".
    private final NavigableMap<LocalDate, Hold> holds = new TreeMap<>();

    Room(String hotelId, String number, RoomType type) {
        this.id = hotelId + "-" + number; this.hotelId = hotelId; this.number = number; this.type = type;
    }

    // Only candidate for overlap: the stay with the latest check-in before our check-out. O(log n).
    synchronized boolean isFree(DateRange r) {
        Map.Entry<LocalDate, Hold> prev = holds.lowerEntry(r.checkOut());
        return prev == null || !prev.getValue().range().overlaps(r);
    }

    // Check-then-act as ONE atomic step on this room's monitor.
    synchronized boolean tryHold(DateRange r, String bookingId) {
        if (!isFree(r)) return false;
        holds.put(r.checkIn(), new Hold(bookingId, r));
        return true;
    }

    synchronized void release(DateRange r, String bookingId) {
        holds.computeIfPresent(r.checkIn(), (k, h) -> h.bookingId().equals(bookingId) ? null : h);
    }

    String id() { return id; }
    String hotelId() { return hotelId; }
    String number() { return number; }
    RoomType type() { return type; }
}

final class Booking {
    private final String id, userId, hotelId, roomNumber;
    private final RoomType type;
    private final DateRange range;
    private final long amount;
    private BookingStatus status = BookingStatus.HELD;               // guarded by "this"
    private String paymentId;
    private long refund;

    Booking(String id, String userId, String hotelId, String roomNumber, RoomType type, DateRange range, long amount) {
        this.id = id; this.userId = userId; this.hotelId = hotelId; this.roomNumber = roomNumber;
        this.type = type; this.range = range; this.amount = amount;
    }

    synchronized void confirm(String paymentId) {
        require(BookingStatus.HELD, "confirm");
        this.paymentId = paymentId;
        status = BookingStatus.CONFIRMED;
    }

    synchronized void markPaymentFailed() {
        require(BookingStatus.HELD, "fail");
        status = BookingStatus.PAYMENT_FAILED;
    }

    // Atomic transition: two concurrent cancels -> only one passes the status check.
    synchronized void cancel(long refund) {
        require(BookingStatus.CONFIRMED, "cancel");
        this.refund = refund;
        status = BookingStatus.CANCELLED;
    }

    private void require(BookingStatus expected, String action) {
        if (status != expected) throw new BookingException("cannot " + action + " " + id + " in state " + status);
    }

    String id() { return id; }
    String hotelId() { return hotelId; }
    String roomNumber() { return roomNumber; }
    DateRange range() { return range; }
    long amount() { return amount; }
    synchronized String paymentId() { return paymentId; }
    synchronized BookingStatus status() { return status; }

    @Override public synchronized String toString() {
        return id + " " + userId + " room " + roomNumber + " " + type + " " + range + " amount=" + amount + " " + status
                + (status == BookingStatus.CANCELLED ? " refund=" + refund : "");
    }
}

// ========== repositories ==========
final class HotelRepository {
    private final Map<String, Hotel> hotels = new ConcurrentHashMap<>();
    private final Map<String, List<Room>> roomsByHotel = new ConcurrentHashMap<>();

    void addHotel(Hotel h) {
        if (hotels.putIfAbsent(h.id(), h) != null) throw new IllegalArgumentException("duplicate hotel " + h.id());
        roomsByHotel.put(h.id(), new CopyOnWriteArrayList<>());
    }
    void addRoom(Room r) { roomsByHotel.get(r.hotelId()).add(r); }
    Optional<Hotel> find(String id) { return Optional.ofNullable(hotels.get(id)); }
    List<Hotel> inCity(String city) {
        return hotels.values().stream().filter(h -> h.city().equalsIgnoreCase(city))
                .sorted(Comparator.comparing(Hotel::id)).toList();
    }
    List<Room> rooms(String hotelId, RoomType type) {
        return roomsByHotel.getOrDefault(hotelId, List.of()).stream().filter(r -> r.type() == type)
                .sorted(Comparator.comparing(Room::number)).toList();
    }
    Room room(String hotelId, String number) {
        return roomsByHotel.get(hotelId).stream().filter(r -> r.number().equals(number)).findFirst().orElseThrow();
    }
}

final class BookingRepository {
    private final Map<String, Booking> byId = new ConcurrentHashMap<>();
    void save(Booking b) { byId.put(b.id(), b); }
    Optional<Booking> find(String id) { return Optional.ofNullable(byId.get(id)); }
    long count(BookingStatus s) { return byId.values().stream().filter(b -> b.status() == s).count(); }
}

// ========== service ==========
final class BookingService {
    private static final int MAX_NIGHTS = 30;
    private final HotelRepository hotels;
    private final BookingRepository bookings;
    private final PaymentGateway payments;
    private final DateSource clock;
    private final AtomicLong seq = new AtomicLong();

    BookingService(HotelRepository hotels, BookingRepository bookings, PaymentGateway payments, DateSource clock) {
        this.hotels = hotels; this.bookings = bookings; this.payments = payments; this.clock = clock;
    }

    List<Offer> search(String city, DateRange range) {
        validate(range);
        List<Offer> offers = new ArrayList<>();
        for (Hotel h : hotels.inCity(city)) {
            for (RoomType type : RoomType.values()) {
                int free = (int) hotels.rooms(h.id(), type).stream().filter(r -> r.isFree(range)).count();
                if (free > 0) offers.add(new Offer(h.id(), h.name(), type, free, quote(h, type, range)));
            }
        }
        offers.sort(Comparator.comparingLong(Offer::totalPrice).thenComparing(Offer::hotelName));
        return offers;
    }

    long quote(Hotel h, RoomType type, DateRange range) {
        return range.nightDates().stream().mapToLong(d -> h.pricing().nightlyRate(type, d)).sum();
    }

    Booking book(String userId, String hotelId, RoomType type, DateRange range, String paymentToken) {
        validate(range);
        Hotel hotel = hotel(hotelId);
        String bookingId = "BK-" + seq.incrementAndGet();
        Room held = null;
        for (Room room : hotels.rooms(hotelId, type)) {              // first free room wins
            if (room.tryHold(range, bookingId)) { held = room; break; }
        }
        if (held == null) throw new NoAvailabilityException(hotel.name(), type, range);

        Booking booking = new Booking(bookingId, userId, hotelId, held.number(), type, range, quote(hotel, type, range));
        bookings.save(booking);
        PaymentResult paid = payments.charge(userId, booking.amount(), paymentToken);   // no lock held here
        if (!paid.success()) {
            booking.markPaymentFailed();
            held.release(range, bookingId);
            throw new PaymentFailedException(bookingId);
        }
        booking.confirm(paid.paymentId());
        return booking;
    }

    long cancel(String bookingId) {
        Booking b = bookings.find(bookingId).orElseThrow(() -> new NotFoundException("booking", bookingId));
        Hotel hotel = hotel(b.hotelId());
        int percent = hotel.policy().refundPercent(clock.today(), b.range().checkIn());
        long refund = b.amount() * percent / 100;
        b.cancel(refund);                                            // throws if already cancelled
        hotels.room(b.hotelId(), b.roomNumber()).release(b.range(), b.id());
        if (refund > 0) payments.refund(b.paymentId(), refund);
        return refund;
    }

    private Hotel hotel(String id) { return hotels.find(id).orElseThrow(() -> new NotFoundException("hotel", id)); }

    private void validate(DateRange r) {
        if (r.checkIn().isBefore(clock.today())) throw new IllegalArgumentException("check-in " + r.checkIn() + " is in the past");
        if (r.nights() > MAX_NIGHTS) throw new IllegalArgumentException("max " + MAX_NIGHTS + " nights per booking");
    }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualDateSource clock = new ManualDateSource(LocalDate.parse("2027-01-04"));    // a Monday
        HotelRepository hotels = new HotelRepository();
        BookingRepository bookings = new BookingRepository();
        FakePaymentGateway gateway = new FakePaymentGateway();
        BookingService service = new BookingService(hotels, bookings, gateway, clock);

        PricingStrategy seaViewPricing = new WeekendSurcharge(new BaseRatePricing(
                Map.of(RoomType.STANDARD, 4000L, RoomType.DELUXE, 6000L, RoomType.SUITE, 10000L)), 20);
        PricingStrategy palmPricing = new SeasonalPricing(new BaseRatePricing(
                Map.of(RoomType.STANDARD, 3500L, RoomType.DELUXE, 5000L)), MonthDay.of(12, 20), MonthDay.of(12, 31), 50);
        hotels.addHotel(new Hotel("H1", "Sea View", "Goa", seaViewPricing, new ModeratePolicy()));
        hotels.addHotel(new Hotel("H2", "Palm Stay", "Goa", palmPricing, new FlexiblePolicy()));
        for (String n : List.of("101", "102")) hotels.addRoom(new Room("H1", n, RoomType.STANDARD));
        hotels.addRoom(new Room("H1", "201", RoomType.DELUXE));
        hotels.addRoom(new Room("H2", "11", RoomType.STANDARD));
        hotels.addRoom(new Room("H2", "12", RoomType.DELUXE));

        DateRange weekend = DateRange.of("2027-01-08", "2027-01-10");              // Fri + Sat nights
        System.out.println("-- search Goa " + weekend);
        service.search("Goa", weekend).forEach(System.out::println);

        System.out.println("-- book until Sea View STANDARD runs out");
        Booking asha = service.book("asha", "H1", RoomType.STANDARD, weekend, "card-1");
        System.out.println(asha);
        System.out.println(service.book("ravi", "H1", RoomType.STANDARD, weekend, "card-2"));
        attempt(() -> service.book("meera", "H1", RoomType.STANDARD, weekend, "card-3"));

        System.out.println("-- check-out day is free for the next guest");
        System.out.println(service.book("meera", "H1", RoomType.STANDARD, DateRange.of("2027-01-10", "2027-01-12"), "card-3"));

        System.out.println("-- payment failure releases the room");
        attempt(() -> service.book("kabir", "H1", RoomType.DELUXE, weekend, "bad-card"));
        service.search("Goa", weekend).stream().filter(o -> o.type() == RoomType.DELUXE).forEach(System.out::println);

        System.out.println("-- cancellation (moderate policy, 4 days before check-in)");
        System.out.println("refund = " + service.cancel(asha.id()));
        System.out.println(asha);
        attempt(() -> service.cancel(asha.id()));
        System.out.println("Sea View STANDARD free again: "
                + service.search("Goa", weekend).stream().filter(o -> o.hotelId().equals("H1") && o.type() == RoomType.STANDARD)
                        .mapToInt(Offer::freeRooms).sum());

        System.out.println("-- seasonal pricing at Palm Stay");
        service.search("Goa", DateRange.of("2027-12-30", "2028-01-02")).stream()
                .filter(o -> o.hotelId().equals("H2")).forEach(System.out::println);

        System.out.println("-- edge cases");
        attempt(() -> service.book("asha", "H1", RoomType.STANDARD, DateRange.of("2027-01-01", "2027-01-03"), "card-1"));
        attempt(() -> service.book("asha", "H1", RoomType.STANDARD, DateRange.of("2027-01-09", "2027-01-09"), "card-1"));
        attempt(() -> service.book("asha", "H9", RoomType.STANDARD, weekend, "card-1"));
        attempt(() -> service.cancel("BK-999"));

        System.out.println("-- concurrency: 10 guests, 1 suite, same dates");
        hotels.addHotel(new Hotel("H3", "Hill Top", "Manali",
                new BaseRatePricing(Map.of(RoomType.SUITE, 9000L)), new NonRefundablePolicy()));
        hotels.addRoom(new Room("H3", "1", RoomType.SUITE));
        DateRange feb = DateRange.of("2027-02-01", "2027-02-03");
        int[] r1 = race(10, i -> service.book("guest" + i, "H3", RoomType.SUITE, feb, "card-" + i));
        System.out.println("confirmed: " + r1[0] + ", rejected: " + r1[1]);

        System.out.println("-- concurrency: 4 want Feb 3-5, 4 want Feb 5-7 (back to back) on one suite");
        int[] r2 = race(8, i -> service.book("g" + i, "H3", RoomType.SUITE,
                i < 4 ? DateRange.of("2027-02-03", "2027-02-05") : DateRange.of("2027-02-05", "2027-02-07"), "card-" + i));
        System.out.println("confirmed: " + r2[0] + ", rejected: " + r2[1]);

        System.out.println("-- concurrency: 5 threads cancel the same booking");
        Booking target = service.book("zoya", "H2", RoomType.DELUXE, DateRange.of("2027-03-01", "2027-03-02"), "card-z");
        long refundedBefore = gateway.totalRefunded();
        int[] r3 = race(5, i -> service.cancel(target.id()));
        System.out.println("cancel succeeded: " + r3[0] + ", rejected: " + r3[1]
                + ", refunded: " + (gateway.totalRefunded() - refundedBefore));
        System.out.println("confirmed bookings overall: " + bookings.count(BookingStatus.CONFIRMED));
    }

    interface Action { void run(int i); }

    // Starts n threads together, joins them, returns {successes, BookingException failures}.
    static int[] race(int n, Action action) throws InterruptedException {
        AtomicInteger ok = new AtomicInteger(), failed = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            int id = i;
            Thread t = new Thread(() -> {
                try {
                    start.await();
                    action.run(id);
                    ok.incrementAndGet();
                } catch (BookingException e) {
                    failed.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            threads.add(t);
            t.start();
        }
        start.countDown();
        for (Thread t : threads) t.join();
        return new int[] {ok.get(), failed.get()};
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (BookingException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- search Goa 2027-01-08..2027-01-10
Offer[hotelId=H2, hotelName=Palm Stay, type=STANDARD, freeRooms=1, totalPrice=7000]
Offer[hotelId=H1, hotelName=Sea View, type=STANDARD, freeRooms=2, totalPrice=9600]
Offer[hotelId=H2, hotelName=Palm Stay, type=DELUXE, freeRooms=1, totalPrice=10000]
Offer[hotelId=H1, hotelName=Sea View, type=DELUXE, freeRooms=1, totalPrice=14400]
-- book until Sea View STANDARD runs out
BK-1 asha room 101 STANDARD 2027-01-08..2027-01-10 amount=9600 CONFIRMED
BK-2 ravi room 102 STANDARD 2027-01-08..2027-01-10 amount=9600 CONFIRMED
rejected: no STANDARD room free at Sea View for 2027-01-08..2027-01-10
-- check-out day is free for the next guest
BK-4 meera room 101 STANDARD 2027-01-10..2027-01-12 amount=8000 CONFIRMED
-- payment failure releases the room
rejected: payment declined for BK-5, room released
Offer[hotelId=H2, hotelName=Palm Stay, type=DELUXE, freeRooms=1, totalPrice=10000]
Offer[hotelId=H1, hotelName=Sea View, type=DELUXE, freeRooms=1, totalPrice=14400]
-- cancellation (moderate policy, 4 days before check-in)
refund = 4800
BK-1 asha room 101 STANDARD 2027-01-08..2027-01-10 amount=9600 CANCELLED refund=4800
rejected: cannot cancel BK-1 in state CANCELLED
Sea View STANDARD free again: 1
-- seasonal pricing at Palm Stay
Offer[hotelId=H2, hotelName=Palm Stay, type=STANDARD, freeRooms=1, totalPrice=14000]
Offer[hotelId=H2, hotelName=Palm Stay, type=DELUXE, freeRooms=1, totalPrice=20000]
-- edge cases
rejected: check-in 2027-01-01 is in the past
rejected: check-out must be after check-in
rejected: hotel not found: H9
rejected: booking not found: BK-999
-- concurrency: 10 guests, 1 suite, same dates
confirmed: 1, rejected: 9
-- concurrency: 4 want Feb 3-5, 4 want Feb 5-7 (back to back) on one suite
confirmed: 2, rejected: 6
-- concurrency: 5 threads cancel the same booking
cancel succeeded: 1, rejected: 4, refunded: 5000
confirmed bookings overall: 5
```

## Walkthrough

### Search

`search("Goa", range)` → `HotelRepository.inCity` se hotels (id order mein) → har room type ke rooms pe `room.isFree(range)` → free count > 0 ho toh `quote()` se total price → `Offer`. Sort: price, phir hotel naam. Output mein Palm Stay Standard (7000) sabse upar hai: base 3500, koi weekend surcharge nahi. Sea View Standard 9600 hai kyunki dono raatein (Fri 8, Sat 9) pe 20% lagta hai: 4800 × 2.

Search koi lock "hold" nahi karta. Ye snapshot hai: search mein "2 free" dikha, book karte waqt 0 ho sakta hai. Har booking site aise hi chalti hai, aur `book()` dobara check karta hai.

### Book

1. `validate(range)`: check-in past mein nahi, max 30 raatein. `DateRange` ka constructor pehle hi `checkOut > checkIn` guarantee karta hai.
2. Booking id `AtomicLong` se (`BK-n`).
3. Us type ke rooms number ke order mein, har room pe `tryHold(range, bookingId)`. Ye `synchronized` method check aur write dono ek saath karta hai. Pehla jo `true` de, wahi room.
4. Koi nahi mila → `NoAvailabilityException`.
5. `Booking` `HELD` status mein save, phir **bina kisi lock ke** `payments.charge(...)`.
6. Decline → `markPaymentFailed()`, `room.release(...)`, `PaymentFailedException`. Approve → `confirm(paymentId)`.

Output mein `BK-3` gayab hai: meera ki pehli koshish (no availability) ne id le li thi. Real systems mein bhi ids gapless nahi hote, aur hona bhi nahi chahiye; gapless ids ke liye global lock lagta.

Back-to-back case: meera `[Jan 10, Jan 12)` maangti hai. Room 101 ke paas `[Jan 8, Jan 10)` hai. `lowerEntry(Jan 12)` = Jan 8 wala hold, overlap? `8 < 12` haan, `10 < 10` nahi → free. Room 101 mil gaya.

### Cancel

`cancel(id)` → booking dhoondo → hotel ki policy se refund % (aaj Jan 4, check-in Jan 8, 4 din → Moderate: 50%) → `booking.cancel(refund)` jo status `CONFIRMED` na ho toh exception deta hai → room ka hold release (sirf agar hold isi booking ka ho, `computeIfPresent` mein bookingId match) → refund > 0 ho toh gateway refund.

Order important hai: **pehle status transition** (atomic, sirf ek thread jeetega), phir side effects. Agar pehle refund karte aur phir status check, toh do parallel cancel do refund bhej dete.

### Kaun si class kyun hai

- `DateRange` na hota toh `LocalDate in, LocalDate out` har method mein jaate, aur `checkOut > checkIn` ka validation 5 jagah duplicate hota.
- `Offer` record taaki service print na kare; driver jaise chahe dikhaye.
- `ManualDateSource` taaki "4 din pehle cancel" demo mein bina asli calendar ke test ho.

## Concurrency

### Race 1: aakhri room, same dates

Do threads `book()` mein. Dono `isFree` dekh ke "free" paate aur dono `put` karte, toh double booking. Fix: **check aur write ek hi critical section mein**, aur lock **room** ka:

- `Room.tryHold` `synchronized` hai. Room 1 pe 10 threads line mein lagte hain; pehla hold kar leta hai, baaki 9 ko `isFree` false milta hai.
- Lock per room hai, global nahi. Alag rooms ya alag hotels ki bookings ek doosre ka wait nahi karti.
- Demo: 10 guests, 1 suite → `confirmed: 1, rejected: 9`. Back-to-back ranges (Feb 3–5 aur Feb 5–7) pe 8 threads → `confirmed: 2`, kyunki dono ranges overlap nahi karti, toh har group se ek jeetta hai.

### Race 2: do parallel cancel

`Booking.cancel` `synchronized` hai aur `CONFIRMED` check karta hai. Pehla thread status `CANCELLED` kar deta hai, baaki ko exception. Refund sirf jeetne wale thread se jaata hai. Demo: 5 threads → `cancel succeeded: 1, refunded: 5000`.

### Race 3: payment ke dauraan

Payment lock ke bahar hai, toh jab tak payment chal raha hai, room `HELD` hai: doosra user use nahi le sakta (correct), aur search use busy dikhata hai. Payment fail → release. Agar payment hang ho jaaye? Production mein hold pe **expiry** lagti hai (jaise 10 minute), aur ek sweeper expired holds release karta hai. Ye extension hai.

### Multi-room booking: lock ordering

Agar ek booking 2 rooms maange (all-or-nothing), toh do room locks chahiye. Thread A `101` phir `102` lock kare, thread B `102` phir `101`, toh deadlock ([mt-11](#/topic/mt-11)). Fix: **hamesha ek fixed order** (room id sort karke) mein lock lo:

```java
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;

class MultiRoomHolder {
    record Range(LocalDate in, LocalDate out) {
        boolean overlaps(Range o) { return in.isBefore(o.out) && o.in.isBefore(out); }
    }

    static final class Room {
        final String id;
        final ReentrantLock lock = new ReentrantLock();
        final List<Range> booked = new ArrayList<>();             // guarded by lock
        Room(String id) { this.id = id; }
        boolean isFree(Range r) { return booked.stream().noneMatch(b -> b.overlaps(r)); }
    }

    // All-or-nothing over several rooms. Sorting by id gives every thread the same lock order: no deadlock.
    static boolean holdAll(List<Room> rooms, Range r) {
        List<Room> ordered = rooms.stream().sorted(Comparator.comparing((Room x) -> x.id)).toList();
        List<Room> locked = new ArrayList<>();
        try {
            for (Room room : ordered) {
                room.lock.lock();
                locked.add(room);
            }
            if (!ordered.stream().allMatch(room -> room.isFree(r))) return false;   // check all first
            ordered.forEach(room -> room.booked.add(r));                            // then write all
            return true;
        } finally {
            for (int i = locked.size() - 1; i >= 0; i--) locked.get(i).lock.unlock();
        }
    }
}
```

### Alternatives aur multi-instance

| Option | Kab |
|---|---|
| `synchronized` per room (humara) | Single JVM, simple, contention sirf same room pe |
| Lock per room-type-date (striping) | Inventory per type per night ho; ek booking ki saari raaton ke locks date order mein |
| Optimistic: version number, CAS-style retry | Kam contention, reads bahut zyada |
| Single-writer queue per hotel | Har hotel ki bookings ek thread process kare; lock-free logic, par latency badhti hai |
| DB: `SELECT ... FOR UPDATE` on inventory rows, ya `UPDATE inventory SET booked = booked + 1 WHERE type = ? AND night BETWEEN ? AND ? AND booked < total` aur updated rows count check | Multiple app instances. Source of truth DB ([hld-d24](#/topic/hld-d24)) |

::: interview
"Ye 5 servers pe chale toh tumhare `synchronized` ka kya?" Jawab: "JVM lock ek process tak hai. Multi-instance mein inventory table source of truth hogi: per room-type per night ek row, `booked < total` wala conditional update ek transaction mein saari raaton pe, aur affected rows = raaton ki ginti na ho toh rollback. Ya Postgres mein range type pe exclusion constraint taaki overlapping bookings DB hi reject kare." Ye boundary bolna hi senior signal hai.
:::

## Extensions the interviewer will ask for

### 1. "Hold ko 10 minute mein expire karo"

`Room.Hold` mein `expiresAt` jodo, `ManualDateSource` ki jagah minute-level clock. `isFree` expired hold ko ignore kare (lazy), aur `BookingService.releaseExpiredHolds()` sweeper chale. `Booking` mein `HELD → EXPIRED` transition. Payment late aaye aur booking `EXPIRED` ho toh refund. Classes: `Room`, `Booking`, `BookingService`.

### 2. "Early-bird discount / long-stay discount"

Nayi decorator class, kuch nahi badalta:

```java nocheck
interface StayAdjustment { long adjust(long total, RoomType type, DateRange stay); }

final class LongStayDiscount implements StayAdjustment {
    @Override public long adjust(long total, RoomType type, DateRange stay) {
        return stay.nights() >= 7 ? total * 90 / 100 : total;      // 10% off for a week or more
    }
}
// BookingService.quote(): sum the nightly rates, then apply the hotel's StayAdjustments in order.
```

Yahan ek honest baat: `nightlyRate` per raat hai, toh "7+ raat pe 10% off" jaisa rule usme fit nahi hota. Ya interface ko `quote(RoomType, DateRange)` banao, ya `quote()` ke baad ek alag `List<StayAdjustment>` chain lagao. Interviewer ko ye trade-off batana achha signal hai.

### 3. "Multiple rooms ek booking mein"

`book(..., int rooms)`: candidate rooms dhoondo, upar wale `holdAll` jaisa lock ordering ke saath all-or-nothing hold. `Booking` mein `List<String> roomNumbers`. Agar strict all-or-nothing nahi chahiye, toh ek-ek room `tryHold` karo aur fail pe pehle wale release karo (compensation), lock ordering ki zaroorat nahi.

### 4. "Room maintenance ke liye block karo"

`Room.tryHold(range, "MAINT-...")` wahi calendar use kar sakta hai: maintenance bhi ek "hold" hai jiska koi payment nahi. `BookingService.blockRoom(hotelId, number, range)`. Zero nayi availability logic.

### 5. "Confirm/cancel pe email aur SMS"

Observer ([lld-09](#/topic/lld-09)): `BookingListener { onConfirmed(Booking); onCancelled(Booking, long refund); }`, service ke paas `CopyOnWriteArrayList<BookingListener>`. Listeners ko **saare locks ke bahar** aur ideally async (executor) call karo, taaki slow SMS gateway booking ko na roke.

### 6. "Overbooking allow karo (5%)"

Per-room calendar mein overbooking ka matlab nahi banta (ek room do logon ko?). Ye per-type inventory model maangta hai: `allowed = total * 105 / 100`. Yahan design switch ki baat karo: "abhi room-level allotment hai; overbooking chahiye toh allotment check-in pe hoga aur booking type-level count pe." Classes: naya `TypeInventory`, `BookingService.book`.

## Common mistakes

- **Overlap check mein `<=`**: back-to-back stays reject ho jaati hain. Check-out exclusive hai, toh `a.start < b.end && b.start < a.end`.
- **Check-then-act do alag calls mein**: `if (room.isFree(r)) room.add(r)` service mein, bina room lock ke. `ConcurrentHashMap` bhi isko nahi bachata.
- **Global `synchronized` on `book()`**: correct par saare hotels ek line mein. Lock room ka (ya room-type-date ka) lo.
- **Payment lock ke andar**: gateway 3 second le toh us room (ya poore hotel) ki saari bookings ruk jaati hain. Hold → pay → confirm.
- **Payment fail pe room release bhool jaana**: room hamesha ke liye "busy" ho jaata hai, ghost booking.
- **Cancel pe pehle refund, phir status**: do parallel cancel = do refund. Pehle atomic status transition.
- **`LocalDate.now()` business logic mein**: refund policy test nahi hoti. Clock inject karo.
- **Price `double` mein**: 4000 × 1.2 jaise calculations mein rounding drift. `long` (rupees/paise) ya `BigDecimal`.
- **Weekend surcharge check-out din pe lagana**: raat ka din dekho, check-out ka nahi.

## Quick recap

- Resource date range hai: `[checkIn, checkOut)`, overlap = `a.start < b.end && b.start < a.end`.
- Har room ka apna `TreeMap` calendar; `lowerEntry(checkOut)` se O(log n) overlap check, kyunki stored ranges disjoint hain.
- `Room.tryHold` check + write ek `synchronized` step mein; lock per room, global nahi.
- Flow: hold → payment (lock ke bahar) → confirm, ya fail pe release.
- Pricing: `PricingStrategy` + decorators (weekend, seasonal); cancellation: `CancellationPolicy` strategy, hotel pe attach.
- Booking status transitions synchronized; cancel mein pehle transition, phir refund, taaki double refund na ho.
- Multi-room: locks fixed order (room id) mein. Multi-instance: DB inventory rows, conditional update ya `FOR UPDATE`.

::: card
@q Hotel booking mein check-in/check-out ka date model kya rakhoge aur kyun?
@a Half-open range `[checkIn, checkOut)`: check-in inclusive, check-out exclusive. Nights = check-in se check-out se ek din pehle tak. Isse back-to-back stays naturally fit hoti hain (10 Jan ko ek guest nikle, doosra aaye), aur overlap check simple rehta hai: `a.start < b.end && b.start < a.end`.
:::

::: card
@q Ek room ke liye "ye range free hai?" efficiently kaise check karoge?
@a Room ke paas `TreeMap<checkIn, range>` jisme ranges kabhi overlap nahi karti. Naye range ke liye sirf `lowerEntry(newCheckOut)` check karo: sabse baad wala stay jo new check-out se pehle shuru hota hai. Wo overlap nahi karta toh koi nahi karta, kyunki sorted disjoint ranges mein uska end sabse late hai. O(log n).
:::

::: card
@q Aakhri room pe 10 users ek saath book karein toh exactly ek kaise jeetega?
@a Check aur write ek atomic step: `Room.tryHold` `synchronized` hai, andar `isFree` check aur calendar mein entry dono. Pehla thread hold karta hai, baaki ko free nahi milta, `NoAvailabilityException`. Lock per room hai, toh alag rooms/hotels parallel chalte hain.
:::

::: card
@q Booking flow mein payment kahan call karoge, lock ke andar ya bahar?
@a Bahar. Flow: lock mein room `HELD`, lock chhodo, payment, phir `confirm` ya fail pe `release`. Payment seconds le sakta hai; lock ke andar ho toh us room ki saari bookings ruk jaayengi. Hold ki expiry rakho taaki hung payment room ko hamesha na pakde.
:::

::: card
@q Pricing rules (weekend, seasonal, discounts) ko kaise design karoge?
@a `PricingStrategy` interface (`nightlyRate(type, night)`), base rate ek implementation, aur weekend/seasonal **decorators** jo inner strategy ko wrap karke % jodte hain. Har hotel apna stack rakhta hai. Naya rule = nayi wrapper class, service untouched (OCP). Stay-level rule (long-stay discount) ke liye `quote(type, range)` level ka hook chahiye.
:::

::: card
@q Cancellation policy ko model kaise karoge?
@a Strategy: `CancellationPolicy.refundPercent(today, checkIn)`, implementations Flexible, Moderate, NonRefundable, aur policy hotel pe attach. Service refund = amount × % / 100 calculate karti hai. "Aaj" injected clock se, taaki "4 din pehle cancel = 50%" deterministic test ho.
:::

::: card
@q Do threads ek hi booking ko ek saath cancel karein toh double refund kaise rokoge?
@a `Booking.cancel` `synchronized` aur `CONFIRMED` status check karta hai. Pehla thread `CANCELLED` kar deta hai, doosre ko exception. Service mein order: pehle status transition, phir room release aur refund. Ulta order (pehle refund) mein dono threads refund bhej dete.
:::

::: card
@q Ek booking mein do rooms all-or-nothing lene hon toh deadlock kaise avoid karoge?
@a Dono room locks lo, par hamesha fixed global order mein (room id sort karke). Sabhi threads same order follow karein toh circular wait nahi banta. Locks lene ke baad pehle saare rooms check, phir saare hold; finally mein reverse order mein unlock. Alternative: ek-ek hold karo aur fail pe compensation se release.
:::

::: card
@q Room-level calendar aur room-type-per-night inventory mein kya farak hai?
@a Room-level: har room ki ranges, booking pe specific room allot; simple, LLD round ke liye achha. Type-per-night: `(hotel, type, night) → booked/total` counters; search fast, overbooking aur dynamic pricing aasaan, aur DB mein row-level update se scale hota hai. Real OTAs type-level bechte hain aur room check-in pe allot karte hain.
:::

::: card
@q App multiple instances pe chale toh double booking kaise rokoge?
@a JVM locks kaam nahi karenge. DB source of truth: inventory rows pe `SELECT ... FOR UPDATE`, ya conditional `UPDATE ... SET booked = booked + 1 WHERE booked < total` saari raaton pe ek transaction mein aur affected rows check; ya Postgres exclusion constraint jo overlapping ranges reject kare. Optimistic locking version column se bhi.
:::

::: card
@q Payment fail ya hang ho jaaye toh room ka kya?
@a Fail: booking `PAYMENT_FAILED`, room ka hold turant release. Hang: hold pe expiry (jaise 10 minute) aur sweeper jo expired holds release kare; payment baad mein success aaye aur booking expire ho chuki ho toh auto-refund. Webhook/reconciliation se final status confirm.
:::

::: quiz
@q Room ke paas `[Jan 8, Jan 10)` booked hai. Kaunsi request free honi chahiye?
@options
- `[Jan 9, Jan 10)`
- `[Jan 7, Jan 9)`
- `[Jan 10, Jan 12)`
- `[Jan 8, Jan 9)`
@answer 3
@explain Check-out exclusive hai, toh Jan 10 ki raat booked nahi hai. `[Jan 10, Jan 12)`: `8 < 12` true par `10 < 10` false, toh overlap nahi. Baaki teeno Jan 8 ya Jan 9 ki raat maangti hain.
:::

::: quiz
@q Service mein ye code hai: `if (room.isFree(r)) { room.add(r); }`, aur `isFree` aur `add` dono alag alag `synchronized` hain. Kya problem hai?
@options
- Koi problem nahi, dono methods synchronized hain
- Do threads dono check pass karke dono add kar sakte hain; check aur add ek hi synchronized method mein hone chahiye
- Deadlock hoga
- `ConcurrentModificationException` aayega
@answer 2
@explain Har method atomic hai, par dono ke beech ka gap nahi. Ye check-then-act race hai. Fix: `tryHold` jaisa ek method jo ek hi lock ke andar check aur write kare.
:::

::: quiz
@q Booking flow mein payment gateway call ki sahi jagah?
@options
- Room ke lock ke andar, taaki payment aur hold atomic hon
- Global lock ke andar
- Room hold hone ke baad, lock chhod ke; fail pe hold release
- Booking se pehle, room check kiye bina
@answer 3
@explain Hold → pay → confirm. Lock sirf calendar update tak. Payment slow ho sakta hai, lock ke andar ho toh doosre users ruk jaate. Bina hold ke pehle payment lena galat hai: paisa kat gaya aur room nahi mila toh refund ka jhanjhat.
:::

::: quiz
@q Weekend surcharge aur seasonal surcharge dono ek hotel pe lagane hain, aur kal "early-bird" bhi aa sakta hai. Best design?
@options
- `BookingService.quote` mein `if-else` chain
- `PricingStrategy` interface; base rate + decorators jo ek doosre ko wrap karein
- Har combination ki alag subclass (`WeekendSeasonalPricing`...)
- Rates ko `static` map mein rakho
@answer 2
@explain Decorators combine hote hain: `new WeekendSurcharge(new SeasonalPricing(base, ...), 20)`. Naya rule = nayi wrapper class. Subclass per combination explode karti hai, aur if-else chain har naye rule pe service kholti hai.
:::

::: quiz
@q Do threads ek saath same booking cancel karte hain. Kaunsa order double refund rokta hai?
@options
- Pehle refund bhejo, phir status `CANCELLED` karo
- Pehle `synchronized` status transition (`CONFIRMED` → `CANCELLED`), phir release aur refund
- Status check karo bina lock ke, phir refund
- Refund ko `ConcurrentHashMap` mein store karo
@answer 2
@explain Atomic transition sirf ek thread ko pass hone deta hai; side effects (refund, release) usi ke baad. Pehle refund karne mein dono threads refund bhej dete, status baad mein badle ya na badle.
:::

::: quiz
@q Ek booking ko rooms 101 aur 102 dono chahiye (all-or-nothing). Deadlock kaise avoid hoga?
@options
- Har thread jis order mein rooms aaye usi order mein lock le
- Locks hamesha room id ke sorted order mein lo
- `Thread.sleep` daal do locks ke beech
- Sirf ek room lock karo, doosra bina lock ke
@answer 2
@explain Fixed global lock order se circular wait nahi banta. Thread A 101→102 aur B 102→101 lock kare toh dono ek doosre ka wait karte reh jaate hain. Sleep sirf timing badalta hai, problem nahi.
:::

::: quiz
@q Hotel ki Moderate policy: 7+ din pehle 100%, 2–6 din 50%, warna 0. Aaj Jan 4, check-in Jan 8, amount 9600. Refund?
@options
- 9600
- 4800
- 0
- 2400
@answer 2
@explain Jan 4 se Jan 8 = 4 din, jo 2–6 wale slab mein hai, toh 50%: 9600 × 50 / 100 = 4800. "Aaj" injected clock se aata hai, isliye ye exact test ho sakta hai.
:::
