# Machine coding: Cab Booking

Uber/Ola ka LLD interviews mein bahut common hai, aur isme ek trap hai: log isse HLD ki tarah attempt karne lagte hain (geohash, Kafka, location service, websockets) aur 90 minute mein ek bhi trip book nahi hoti. Machine-coding round mein interviewer ko **chalta hua core** chahiye: rider ne cab maangi, sabse paas wala free driver mila, trip start hui, khatam hui, fare bana, dono ne rating di. Aur ek sawaal jo pakka aayega: **"do riders ek saath request karein aur paas mein ek hi driver ho toh?"**

Is chapter mein wahi core banayenge, [lld-04](#/topic/lld-04) ke process pe. Matching aur fare **Strategy** ([lld-09](#/topic/lld-09)) ke peeche, trip ka lifecycle ek chhote state machine mein, aur driver ka "claim" ek atomic CAS se ([mt-05](#/topic/mt-05)). Scale wala hissa (lakhon drivers ki location, geo-index, dispatch service) [hld-d09](#/topic/hld-d09) mein hai; yahan uska ek line ka hook dikhayenge.

## Problem statement

> Ek ride-hailing app ka backend core design aur implement karo. Riders cab request karte hain pickup aur drop location ke saath, aur ek vehicle type chunte hain. Drivers online/offline hote hain aur apni location update karte hain. System sabse sahi driver assign kare, trip ko start se end tak track kare, fare calculate kare aur ratings le. In-memory, `main` se demo. 90 minute.

### Must-haves

1. **Riders aur drivers** register hon. Driver ke paas vehicle type (BIKE, AUTO, SEDAN, SUV), current location aur availability (OFFLINE / AVAILABLE / ON_TRIP).
2. **Ride request → matching**: same vehicle type ka, **available**, pickup se ek radius (jaise 5 km) ke andar, **sabse paas** wala driver. Koi na mile toh clear error.
3. **Fare**: base + per km + per minute, vehicle type ke hisaab se rate card, minimum fare, aur **surge multiplier**.
4. **Trip state machine**: ASSIGNED → STARTED → COMPLETED, aur ASSIGNED → CANCELLED. Galat transition reject.
5. **Ratings**: trip complete hone ke baad rider driver ko aur driver rider ko 1–5 stars, har taraf se ek hi baar.
6. **Concurrency**: do riders ko **kabhi same driver nahi** milna chahiye. Ek rider ki ek waqt mein ek hi active trip.

### Good-to-haves

- Matching strategy badalne layak ho (highest rated nearby, ETA based, driver ka acceptance).
- Driver ka accept/reject step aur timeout.
- Cancellation fee.
- Trip history per rider/driver.
- Ride sharing (pool).

## Clarifying questions

- **Location kaise represent karein?** Demo ke liye flat grid pe `(x, y)` km mein, distance Euclidean. Real app mein lat/long aur haversine distance, aur road distance/ETA ek maps service se aata hai. Ye `Location.distanceTo` ke peeche chhupa hai, toh baad mein badalna ek method ka kaam hai.
- **Matching mein driver accept karta hai ya seedha assign?** Must-have ke liye seedha assign (auto-accept). Accept/timeout good-to-have hai, aur extension mein dikhayenge ki state machine mein ek `OFFERED` state judta hai.
- **Radius fix hai?** Haan, 5 km, strategy ke constructor mein. Koi na mile toh `NoDriverAvailableException`; radius badhana ya queue mein rakhna out of scope.
- **Surge kaise decide ho?** Simple supply-based rule: pickup ke paas us type ke available drivers 2 se kam hon toh 1.5x, warna 1.0x. Surge **request ke waqt lock** hota hai aur trip pe store hota hai, taaki trip ke beech surge badle toh rider ka fare na badle (Uber jaise apps bhi upfront dikhate hain).
- **Fare ka distance kaunsa?** Demo mein pickup se drop ki seedhi doori; minutes clock se (start → end). Real mein GPS trail ka distance.
- **Time kahan se?** Injected `Clock` (minutes), demo mein manual. `System.currentTimeMillis()` se fare test hi nahi hota.
- **Money?** `long` paise, `Money` record mein. Surge percent integer (150 = 1.5x), toh calculation deterministic.
- **Driver trip ke beech offline ho sakta hai?** Nahi. Sirf AVAILABLE → OFFLINE allowed.
- **Trip end pe driver kahan?** Drop location pe, aur AVAILABLE.
- **Ek rider do trips le sakta hai?** Nahi, ek active trip.

```text
ASSUMPTIONS
1. Single JVM, in-memory; location is (x, y) in km on a flat grid.
2. Matching = same vehicle type, AVAILABLE, within 5 km, nearest first, ties by driver id.
3. Auto-accept: the first driver we manage to claim gets the trip.
4. Fare = max(minimum, (base + perKm * km + perMinute * minutes) * surge); surge is locked at booking.
5. Trip: ASSIGNED -> STARTED -> COMPLETED, ASSIGNED -> CANCELLED. One active trip per rider.
6. Ratings 1..5, once per side per completed trip.
OUT OF SCOPE: maps/ETA, payments, driver accept/reject, pooling, persistence.
```

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Location` | Value object (record) | `(x, y)`, `distanceTo` |
| `Money` | Value object (record) | Paise; `plus`, `times(percent)`, `Rs 210.00` format |
| `RateCard` | Value object (record) | Base, per km, per minute, minimum (per vehicle type) |
| `VehicleType`, `DriverStatus` | Enums | Closed sets |
| `TripStatus` | Enum with rules | Lifecycle + `canMoveTo` transition table |
| `Rider` | Entity | Id, naam, rating |
| `Driver` | Entity | Vehicle, `volatile` location, `AtomicReference` status, rating |
| `Trip` | Entity | Rider, driver, pickup/drop, surge, status, times, fare, "rated" flags |
| `Rating` | Small entity | Running sum/count, thread-safe average |
| `MatchingStrategy` / `NearestAvailableStrategy` | Strategy | Candidates ko rank karna |
| `SurgePolicy` / `SupplySurge` | Strategy | Multiplier decide karna |
| `FareStrategy` / `RateCardFare` | Strategy | Fare ka formula |
| `Clock` / `ManualClock` | Strategy | "Abhi kitne minute" |
| `RideService` | Service | Orchestration: request, start, end, cancel, rate; driver claim |

```mermaid
classDiagram
    class MatchingStrategy
    <<interface>> MatchingStrategy
    class FareStrategy
    <<interface>> FareStrategy
    class SurgePolicy
    <<interface>> SurgePolicy
    RideService --> MatchingStrategy
    RideService --> FareStrategy
    RideService --> SurgePolicy
    RideService o-- Driver
    RideService o-- Rider
    RideService o-- Trip
    Trip --> Rider
    Trip --> Driver
    Trip --> TripStatus
    Driver --> Location
    MatchingStrategy <|.. NearestAvailableStrategy
    FareStrategy <|.. RateCardFare
    SurgePolicy <|.. SupplySurge
```

`Trip` rider aur driver ko **jaanta** hai (association), own nahi karta: driver trip khatam hone ke baad bhi rehta hai. `RideService` teeno collections ka maalik hai (in-memory repositories ki jagah; bade solution mein `DriverRepository`, `TripRepository` alag karo).

## Design decisions and patterns

### Teen Strategies: jo cheezein sach mein badalti hain

Cab booking mein product team sabse zyada teen cheezein badalti hai, isliye teeno interface ke peeche hain ([lld-09](#/topic/lld-09)):

- **`MatchingStrategy`**: aaj "nearest available within 5 km". Kal "4.5+ rating waale pehle", "ETA sabse kam", "jo driver sabse der se idle hai (fairness)". Strategy sirf **rank** karti hai, claim nahi karti. Ye important split hai, concurrency section mein wajah.
- **`FareStrategy`**: rate card wala formula. Kal flat fare for airport, ya subscription discount.
- **`SurgePolicy`**: aaj supply ke hisaab se. Kal demand/supply ratio per geo cell, ya time-of-day.

Teeno `RideService` ke constructor mein inject hote hain, aur wiring `main` mein. Naya matching rule = nayi class + `main` ki ek line. `RideService` untouched: Open/Closed ([lld-02](#/topic/lld-02)).

::: tip
Surge ko fare formula ke andar mat ghusao. `FareStrategy` ko multiplier as input milta hai; multiplier kaise bana, ye `SurgePolicy` ka kaam. Dono alag badalte hain (pricing team vs marketplace team), toh alag interfaces.
:::

### Trip lifecycle: enum + transition table, State classes nahi

Trip ke 4 states hain, aur har state mein behaviour lagbhag same hai; farak sirf ye hai ki **kaunsa transition legal hai**. Is case mein poora State pattern (4 classes) overkill hai. `TripStatus.canMoveTo(next)` ek `switch` mein poori lifecycle dikhata hai, aur `Trip.moveTo` har transition se pehle use check karta hai. [lld-09](#/topic/lld-09) ka "Halka option: enum + transition table" yahi hai.

```mermaid
stateDiagram-v2
    [*] --> ASSIGNED : driver claimed
    ASSIGNED --> STARTED : rider picked up
    ASSIGNED --> CANCELLED : rider or driver cancels
    STARTED --> COMPLETED : dropped and fare computed
    COMPLETED --> [*]
    CANCELLED --> [*]
```

State pattern kab lena? Jab har state mein operations ka behaviour alag ho jaaye. Jaise `cancel()` ASSIGNED mein free ho, driver ke arrive hone ke baad fee lage, aur STARTED mein allowed hi na ho, aur har state ka apna timeout ho. Tab `AssignedState`, `ArrivedState` classes saaf padhti hain. Interviewer ko ye trade-off bolna hi signal hai.

Driver ka status bhi chhota state machine hai (OFFLINE ⇄ AVAILABLE ⇄ ON_TRIP), par uske transitions **CAS** se hote hain kyunki wahan race hai (agla section).

### Driver claim: strategy rank kare, service claim kare

Ye is problem ka dil hai. Flow:

1. Strategy available drivers ki list leti hai aur **sorted candidates** deti hai (sabse paas pehle).
2. Service list mein order se `driver.tryClaim()` call karta hai, jo `status.compareAndSet(AVAILABLE, ON_TRIP)` hai.
3. Pehla jo claim ho jaaye, usse trip banti hai. Claim fail hua (kisi aur rider ne ek microsecond pehle le liya) toh agla candidate.

Agar strategy hi "ye driver de do" karke status badal deti, toh har nayi strategy ko concurrency sahi karni padti. Claim service mein ek jagah hai, toh strategy pure function ban jaati hai (input → sorted list), test karna aasaan.

### Rules kahan rehte hain

| Rule | Class |
|---|---|
| Driver sirf ek trip pe | `Driver.tryClaim` (CAS) |
| Trip ke legal transitions | `TripStatus.canMoveTo`, enforced in `Trip.moveTo` |
| Fare surge booking pe lock | `Trip.surgePercent` (final field) |
| Rating ek baar per side, sirf completed trip pe | `Trip.markRated` |
| Stars 1..5 | `Rating.add` |
| Ek rider ki ek active trip | `RideService.activeTripOfRider` (`putIfAbsent`) |

### Jo jaan-boojh ke nahi kiya

- **Observer for notifications** ("driver aa raha hai", "trip shuru"): useful hai, par must-have nahi. Extension mein ek interface.
- **Geo-index** (grid cells, geohash, quadtree): 5–50 drivers ke demo mein linear scan theek hai. `MatchingStrategy` ke peeche ye kal aa sakta hai; interviewer ko bata do ki "scan O(drivers) hai, scale pe geohash cells" ([hld-d09](#/topic/hld-d09)).
- **Singleton `RideService`**: nahi. Demo mein do alag instances hain (normal flow aur rush-hour test), jo singleton se possible hi na hota.

## Java code

Ek file, `java Main.java` se chalne wali. Round mein `model/`, `matching/`, `pricing/`, `service/` packages mein todo.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== exceptions ==========
class RideException extends RuntimeException {
    RideException(String message) { super(message); }
}

class NoDriverAvailableException extends RideException {
    NoDriverAvailableException(VehicleType type) {
        super("no " + type + " available near the pickup");
    }
}

class NotFoundException extends RideException {
    NotFoundException(String what, String id) { super(what + " not found: " + id); }
}

// ========== value objects and enums ==========
record Location(double x, double y) {                                 // km on a flat city grid
    double distanceTo(Location o) { return Math.hypot(x - o.x, y - o.y); }
}

record Money(long paise) {
    Money times(int percent) { return new Money(Math.round(paise * percent / 100.0)); }
    Money plus(Money o) { return new Money(paise + o.paise); }
    @Override public String toString() { return String.format("Rs %d.%02d", paise / 100, paise % 100); }
}

enum VehicleType { BIKE, AUTO, SEDAN, SUV }
enum DriverStatus { OFFLINE, AVAILABLE, ON_TRIP }

enum TripStatus {
    ASSIGNED, STARTED, COMPLETED, CANCELLED;

    boolean canMoveTo(TripStatus next) {                              // the whole trip lifecycle in one place
        return switch (this) {
            case ASSIGNED -> next == STARTED || next == CANCELLED;
            case STARTED -> next == COMPLETED;
            case COMPLETED, CANCELLED -> false;
        };
    }
}

record RateCard(Money base, Money perKm, Money perMinute, Money minimum) {}
record FareQuote(Money amount, int surgePercent) {}

// ========== small helpers ==========
interface Clock { long nowMinutes(); }

final class ManualClock implements Clock {
    private final AtomicLong minutes = new AtomicLong();
    public long nowMinutes() { return minutes.get(); }
    void advance(long m) { minutes.addAndGet(m); }
}

final class Rating {                                                  // running average, thread-safe
    private long sum;
    private long count;

    synchronized void add(int stars) {
        if (stars < 1 || stars > 5) throw new IllegalArgumentException("stars must be 1..5");
        sum += stars;
        count++;
    }

    synchronized String average() { return count == 0 ? "new" : String.format("%.2f (%d)", (double) sum / count, count); }
}

// ========== entities ==========
final class Rider {
    private final String id;
    private final String name;
    private final Rating rating = new Rating();

    Rider(String id, String name) { this.id = id; this.name = name; }
    String id() { return id; }
    String name() { return name; }
    Rating rating() { return rating; }
}

final class Driver {
    private final String id;
    private final String name;
    private final VehicleType vehicle;
    private final AtomicReference<DriverStatus> status = new AtomicReference<>(DriverStatus.OFFLINE);
    private volatile Location location;                               // immutable record, safely published
    private final Rating rating = new Rating();

    Driver(String id, String name, VehicleType vehicle, Location location) {
        this.id = id;
        this.name = name;
        this.vehicle = vehicle;
        this.location = location;
    }

    // The atomic claim: only one caller can move this driver from AVAILABLE to ON_TRIP.
    boolean tryClaim() { return status.compareAndSet(DriverStatus.AVAILABLE, DriverStatus.ON_TRIP); }
    void release() { status.set(DriverStatus.AVAILABLE); }
    boolean goOnline() { return status.compareAndSet(DriverStatus.OFFLINE, DriverStatus.AVAILABLE); }
    boolean goOffline() { return status.compareAndSet(DriverStatus.AVAILABLE, DriverStatus.OFFLINE); }

    void moveTo(Location l) { location = Objects.requireNonNull(l); }
    String id() { return id; }
    String name() { return name; }
    VehicleType vehicle() { return vehicle; }
    DriverStatus status() { return status.get(); }
    Location location() { return location; }
    Rating rating() { return rating; }
}

final class Trip {
    private final String id;
    private final Rider rider;
    private final Driver driver;
    private final Location pickup;
    private final Location drop;
    private final int surgePercent;                                    // locked at booking time
    private TripStatus status = TripStatus.ASSIGNED;                   // guarded by this
    private long startedAt, endedAt;
    private Money fare;
    private boolean riderRated, driverRated;

    Trip(String id, Rider rider, Driver driver, Location pickup, Location drop, int surgePercent) {
        this.id = id;
        this.rider = rider;
        this.driver = driver;
        this.pickup = pickup;
        this.drop = drop;
        this.surgePercent = surgePercent;
    }

    synchronized void moveTo(TripStatus next) {
        if (!status.canMoveTo(next))
            throw new IllegalStateException("trip " + id + " cannot go from " + status + " to " + next);
        status = next;
    }

    synchronized void start(long now) { moveTo(TripStatus.STARTED); startedAt = now; }

    synchronized void complete(long now, Money fare) {
        moveTo(TripStatus.COMPLETED);
        endedAt = now;
        this.fare = fare;
    }

    synchronized void markRated(boolean byRider) {
        if (status != TripStatus.COMPLETED) throw new IllegalStateException("trip " + id + " is not completed");
        if (byRider ? riderRated : driverRated) throw new IllegalStateException("trip " + id + " already rated");
        if (byRider) riderRated = true; else driverRated = true;
    }

    synchronized long minutesSinceStart(long now) {
        if (status != TripStatus.STARTED) throw new IllegalStateException("trip " + id + " is " + status + ", not STARTED");
        return now - startedAt;
    }

    synchronized TripStatus status() { return status; }
    synchronized long minutes() { return endedAt - startedAt; }
    synchronized Money fare() { return fare; }
    String id() { return id; }
    Rider rider() { return rider; }
    Driver driver() { return driver; }
    Location pickup() { return pickup; }
    Location drop() { return drop; }
    int surgePercent() { return surgePercent; }
}

// ========== strategies ==========
interface MatchingStrategy {
    // Rank candidates; the service claims them in this order.
    List<Driver> rank(Collection<Driver> drivers, Location pickup, VehicleType type);
}

final class NearestAvailableStrategy implements MatchingStrategy {
    private final double radiusKm;

    NearestAvailableStrategy(double radiusKm) { this.radiusKm = radiusKm; }

    public List<Driver> rank(Collection<Driver> drivers, Location pickup, VehicleType type) {
        return drivers.stream()
                .filter(d -> d.vehicle() == type && d.status() == DriverStatus.AVAILABLE)
                .filter(d -> d.location().distanceTo(pickup) <= radiusKm)
                .sorted(Comparator.comparingDouble((Driver d) -> d.location().distanceTo(pickup))
                        .thenComparing(Driver::id))                    // tie-break keeps it deterministic
                .toList();
    }
}

interface SurgePolicy { int surgePercent(int availableNearby); }

final class SupplySurge implements SurgePolicy {                      // fewer cars nearby -> higher multiplier
    public int surgePercent(int availableNearby) {
        if (availableNearby >= 2) return 100;
        return 150;
    }
}

interface FareStrategy { Money fare(VehicleType type, double km, long minutes, int surgePercent); }

final class RateCardFare implements FareStrategy {
    private final Map<VehicleType, RateCard> cards = new EnumMap<>(VehicleType.class);

    RateCardFare with(VehicleType type, RateCard card) { cards.put(type, card); return this; }

    public Money fare(VehicleType type, double km, long minutes, int surgePercent) {
        RateCard c = cards.get(type);
        if (c == null) throw new IllegalArgumentException("no rate card for " + type);
        Money raw = c.base()
                .plus(new Money(Math.round(c.perKm().paise() * km)))
                .plus(new Money(c.perMinute().paise() * minutes));
        Money surged = raw.times(surgePercent);
        return surged.paise() < c.minimum().paise() ? c.minimum() : surged;
    }
}

// ========== service ==========
final class RideService {
    private final Map<String, Rider> riders = new ConcurrentHashMap<>();
    private final Map<String, Driver> drivers = new ConcurrentHashMap<>();
    private final Map<String, Trip> trips = new ConcurrentHashMap<>();
    private final Map<String, String> activeTripOfRider = new ConcurrentHashMap<>();
    private final AtomicLong tripSeq = new AtomicLong();
    private final MatchingStrategy matching;
    private final SurgePolicy surge;
    private final FareStrategy fares;
    private final Clock clock;

    RideService(MatchingStrategy matching, SurgePolicy surge, FareStrategy fares, Clock clock) {
        this.matching = matching;
        this.surge = surge;
        this.fares = fares;
        this.clock = clock;
    }

    void addRider(Rider r) { riders.put(r.id(), r); }
    void addDriver(Driver d) { drivers.put(d.id(), d); }
    void goOnline(String driverId) { driver(driverId).goOnline(); }
    void updateLocation(String driverId, Location l) { driver(driverId).moveTo(l); }

    Trip requestRide(String riderId, Location pickup, Location drop, VehicleType type) {
        Rider rider = rider(riderId);
        if (activeTripOfRider.putIfAbsent(riderId, "PENDING") != null)
            throw new RideException(rider.name() + " already has an active trip");
        try {
            List<Driver> ranked = matching.rank(drivers.values(), pickup, type);
            int surgePercent = surge.surgePercent(ranked.size());
            for (Driver d : ranked) {
                if (d.tryClaim()) {                                    // lost the race? try the next one
                    Trip trip = new Trip("T" + tripSeq.incrementAndGet(), rider, d, pickup, drop, surgePercent);
                    trips.put(trip.id(), trip);
                    activeTripOfRider.put(riderId, trip.id());
                    return trip;
                }
            }
            throw new NoDriverAvailableException(type);
        } catch (RuntimeException e) {
            activeTripOfRider.remove(riderId, "PENDING");
            throw e;
        }
    }

    void startTrip(String tripId) { trip(tripId).start(clock.nowMinutes()); }

    Money endTrip(String tripId) {
        Trip t = trip(tripId);
        long now = clock.nowMinutes();
        double km = t.pickup().distanceTo(t.drop());
        Money fare = fares.fare(t.driver().vehicle(), km, t.minutesSinceStart(now), t.surgePercent());
        t.complete(now, fare);                                         // a second endTrip fails here
        t.driver().moveTo(t.drop());
        t.driver().release();
        activeTripOfRider.remove(t.rider().id());
        return fare;
    }

    void cancelTrip(String tripId) {
        Trip t = trip(tripId);
        t.moveTo(TripStatus.CANCELLED);
        t.driver().release();
        activeTripOfRider.remove(t.rider().id());
    }

    void rateDriver(String tripId, int stars) {
        Trip t = trip(tripId);
        t.markRated(true);
        t.driver().rating().add(stars);
    }

    void rateRider(String tripId, int stars) {
        Trip t = trip(tripId);
        t.markRated(false);
        t.rider().rating().add(stars);
    }

    Driver driver(String id) { return Optional.ofNullable(drivers.get(id)).orElseThrow(() -> new NotFoundException("driver", id)); }
    Rider rider(String id) { return Optional.ofNullable(riders.get(id)).orElseThrow(() -> new NotFoundException("rider", id)); }
    Trip trip(String id) { return Optional.ofNullable(trips.get(id)).orElseThrow(() -> new NotFoundException("trip", id)); }
}

// ========== driver ==========
public class Main {
    static RateCardFare rateCards() {
        return new RateCardFare()
                .with(VehicleType.BIKE, new RateCard(new Money(2000), new Money(600), new Money(100), new Money(3000)))
                .with(VehicleType.AUTO, new RateCard(new Money(3000), new Money(1000), new Money(150), new Money(4000)))
                .with(VehicleType.SEDAN, new RateCard(new Money(5000), new Money(1200), new Money(200), new Money(8000)))
                .with(VehicleType.SUV, new RateCard(new Money(8000), new Money(1800), new Money(300), new Money(12000)));
    }

    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock();
        RideService app = new RideService(new NearestAvailableStrategy(5.0), new SupplySurge(), rateCards(), clock);
        for (String[] r : new String[][]{{"R1", "Asha"}, {"R2", "Ravi"}, {"R3", "Meera"}, {"R4", "Karan"}, {"R5", "Neha"}})
            app.addRider(new Rider(r[0], r[1]));
        app.addDriver(new Driver("D1", "Ramesh", VehicleType.SEDAN, new Location(1, 1)));
        app.addDriver(new Driver("D2", "Suresh", VehicleType.SEDAN, new Location(3, 3)));
        app.addDriver(new Driver("D3", "Imran", VehicleType.BIKE, new Location(0.5, 0.5)));
        app.addDriver(new Driver("D4", "Kiran", VehicleType.SUV, new Location(2, 2)));
        app.addDriver(new Driver("D5", "Joseph", VehicleType.SEDAN, new Location(20, 20)));
        app.addDriver(new Driver("D6", "Vijay", VehicleType.SEDAN, new Location(0, 0)));   // stays offline
        app.addDriver(new Driver("D7", "Arjun", VehicleType.BIKE, new Location(1, 1)));
        for (String id : List.of("D1", "D2", "D3", "D4", "D5", "D7")) app.goOnline(id);

        System.out.println("-- matching: nearest available sedan, offline driver skipped");
        Trip t1 = app.requestRide("R1", new Location(0, 0), new Location(6, 8), VehicleType.SEDAN);
        print(t1);
        clock.advance(3);
        app.startTrip(t1.id());
        System.out.println("Ramesh goes offline mid-trip? " + app.driver("D1").goOffline());

        System.out.println("-- surge: only one sedan near Ravi");
        Trip t2 = app.requestRide("R2", new Location(4, 4), new Location(4, 10), VehicleType.SEDAN);
        print(t2);
        app.startTrip(t2.id());

        System.out.println("-- fares");
        clock.advance(15);
        System.out.println(t2.id() + " fare: " + app.endTrip(t2.id()) + " for 6.0 km, " + t2.minutes() + " min");
        clock.advance(5);
        System.out.println(t1.id() + " fare: " + app.endTrip(t1.id()) + " for 10.0 km, " + t1.minutes() + " min");
        System.out.println("Ramesh now at " + app.driver("D1").location() + ", " + app.driver("D1").status());

        System.out.println("-- ratings");
        app.rateDriver(t1.id(), 5);
        app.rateRider(t1.id(), 4);
        app.rateDriver(t2.id(), 3);
        attempt(() -> app.rateDriver(t1.id(), 1));
        System.out.println("Ramesh " + app.driver("D1").rating().average() + ", Suresh "
                + app.driver("D2").rating().average() + ", Asha " + app.rider("R1").rating().average());

        System.out.println("-- cancel and illegal transitions");
        Trip t3 = app.requestRide("R3", new Location(0, 0), new Location(0, 5), VehicleType.SUV);
        print(t3);
        app.cancelTrip(t3.id());
        System.out.println(t3.id() + " " + t3.status() + ", Kiran is " + app.driver("D4").status());
        attempt(() -> app.startTrip(t3.id()));

        System.out.println("-- no driver in radius, then a driver moves closer");
        attempt(() -> app.requestRide("R4", new Location(0, 0), new Location(3, 4), VehicleType.SEDAN));
        app.updateLocation("D5", new Location(1, 0));
        Trip t4 = app.requestRide("R4", new Location(0, 0), new Location(3, 4), VehicleType.SEDAN);
        print(t4);
        attempt(() -> app.requestRide("R4", new Location(0, 0), new Location(1, 1), VehicleType.SEDAN));
        attempt(() -> app.endTrip(t4.id()));
        attempt(() -> app.rateDriver(t4.id(), 5));

        System.out.println("-- minimum fare");
        Trip t5 = app.requestRide("R5", new Location(0, 0), new Location(0.5, 0), VehicleType.BIKE);
        print(t5);
        app.startTrip(t5.id());
        clock.advance(2);
        System.out.println(t5.id() + " fare: " + app.endTrip(t5.id()) + " (raw 25.00, minimum 30.00)");

        System.out.println("-- concurrency: 20 riders, 5 sedans, all at once");
        RideService rush = new RideService(new NearestAvailableStrategy(5.0), new SupplySurge(), rateCards(), clock);
        for (int i = 1; i <= 5; i++) {
            rush.addDriver(new Driver("S" + i, "Sedan" + i, VehicleType.SEDAN, new Location(0, i * 0.1)));
            rush.goOnline("S" + i);
        }
        for (int i = 1; i <= 20; i++) rush.addRider(new Rider("U" + i, "User" + i));
        Queue<Trip> booked = new ConcurrentLinkedQueue<>();
        AtomicInteger noDriver = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(20)) {
            for (int i = 1; i <= 20; i++) {
                String riderId = "U" + i;
                pool.submit(() -> {
                    go.await();
                    try {
                        booked.add(rush.requestRide(riderId, new Location(0, 0), new Location(5, 5), VehicleType.SEDAN));
                    } catch (NoDriverAvailableException e) {
                        noDriver.incrementAndGet();
                    }
                    return null;
                });
            }
            go.countDown();
        }
        long distinctDrivers = booked.stream().map(t -> t.driver().id()).distinct().count();
        System.out.println("trips: " + booked.size() + ", no driver: " + noDriver.get() + ", distinct drivers: " + distinctDrivers);
    }

    static void print(Trip t) {
        System.out.println(t.id() + ": " + t.rider().name() + " -> " + t.driver().name() + " (" + t.driver().vehicle()
                + "), surge " + t.surgePercent() + "%, " + t.status());
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (RideException | IllegalStateException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- matching: nearest available sedan, offline driver skipped
T1: Asha -> Ramesh (SEDAN), surge 100%, ASSIGNED
Ramesh goes offline mid-trip? false
-- surge: only one sedan near Ravi
T2: Ravi -> Suresh (SEDAN), surge 150%, ASSIGNED
-- fares
T2 fare: Rs 228.00 for 6.0 km, 15 min
T1 fare: Rs 210.00 for 10.0 km, 20 min
Ramesh now at Location[x=6.0, y=8.0], AVAILABLE
-- ratings
rejected: trip T1 already rated
Ramesh 5.00 (1), Suresh 3.00 (1), Asha 4.00 (1)
-- cancel and illegal transitions
T3: Meera -> Kiran (SUV), surge 150%, ASSIGNED
T3 CANCELLED, Kiran is AVAILABLE
rejected: trip T3 cannot go from CANCELLED to STARTED
-- no driver in radius, then a driver moves closer
rejected: no SEDAN available near the pickup
T4: Karan -> Joseph (SEDAN), surge 150%, ASSIGNED
rejected: Karan already has an active trip
rejected: trip T4 is ASSIGNED, not STARTED
rejected: trip T4 is not completed
-- minimum fare
T5: Neha -> Imran (BIKE), surge 100%, ASSIGNED
T5 fare: Rs 30.00 (raw 25.00, minimum 30.00)
-- concurrency: 20 riders, 5 sedans, all at once
trips: 5, no driver: 15, distinct drivers: 5
```

## Walkthrough

### Request se trip tak

Asha ki request follow karo: `requestRide("R1", (0,0), (6,8), SEDAN)`.

1. **Rider lookup** aur **active trip guard**: `activeTripOfRider.putIfAbsent("R1", "PENDING")`. Agar Asha ki pehle se trip hoti (ya wo do tabs se ek saath book kar rahi ho), doosra call yahin rukta. `putIfAbsent` atomic hai, toh do parallel requests mein ek hi aage jaati hai.
2. **Rank**: `NearestAvailableStrategy` sab drivers mein se SEDAN + AVAILABLE + 5 km ke andar filter karti hai. Vijay (D6) offline hai, Joseph (D5) 20,20 pe bahut door. Bache Ramesh (1.41 km) aur Suresh (4.24 km), distance se sorted, tie pe driver id.
3. **Surge**: 2 sedans paas mein → `SupplySurge` 100% deta hai.
4. **Claim**: Ramesh pe `tryClaim()`. CAS AVAILABLE → ON_TRIP pass. Trip `T1` bani, surge 100% uspe lock.
5. Map mein "PENDING" ki jagah trip id. Koi exception aata (no driver), toh `catch` "PENDING" hata deta hai taaki rider dobara try kar sake.

Ravi ke time Ramesh ON_TRIP hai, toh ranking mein sirf Suresh aata hai: **1 driver → surge 150%**. Isliye T2 ka fare 152 × 1.5 = Rs 228.

### Fare

`endTrip(T2)`: km = (4,4) se (4,10) = 6; minutes = 15 (clock 3 pe start, 18 pe end). Rate card SEDAN: 50 + 12 × 6 + 2 × 15 = 152, × 150% = 228. T1: 50 + 12 × 10 + 2 × 20 = 210, surge 100%. Neha ki bike trip: 20 + 6 × 0.5 + 1 × 2 = 25, jo minimum 30 se kam hai, toh Rs 30.

Order dhyan do: pehle fare compute, phir `trip.complete(now, fare)`. `complete` transition check karta hai (STARTED → COMPLETED). Do baar `endTrip` aaya (driver app ka double tap), toh doosra `complete` pe "cannot go from COMPLETED to COMPLETED" pe fail ho jaata hai, aur driver do baar release nahi hota. Phir driver ki location drop pe set hoti hai aur `release()` use AVAILABLE karta hai.

### Cancel, illegal transitions, ratings

- Meera ne T3 cancel kiya: ASSIGNED → CANCELLED legal, Kiran wapas AVAILABLE. Uske baad `startTrip(T3)` → "cannot go from CANCELLED to STARTED".
- Karan ki T4 ASSIGNED hai: `endTrip` → "is ASSIGNED, not STARTED" (`minutesSinceStart` check), `rateDriver` → "not completed".
- Asha ne T1 ko do baar rate karna chaha: `markRated` ka flag doosri baar reject karta hai. Ramesh ka average 5.00 (1 rating).

### Location update

Karan ki pehli request fail hui (koi sedan 5 km mein nahi). Joseph ne location update ki `(1, 0)`, aur dobara request pe wahi mila. `Driver.location` `volatile` hai aur `Location` immutable record, toh matching thread ko hamesha poori, consistent location dikhti hai (kabhi naya `x` purane `y` ke saath nahi). Driver app har 4–5 second location bhejta hai; ye lock ke bina hona chahiye, warna location updates aur matching ek doosre ko rokte.

## Concurrency

### Race 1: do riders, ek driver

Sabse important. Naive code:

```java nocheck
Driver d = strategy.findNearest(pickup);   // both riders see Ramesh as AVAILABLE
d.setStatus(ON_TRIP);                       // both set it; Ramesh now has two trips
return new Trip(rider, d);
```

Dono riders ko same driver, aur driver ke phone pe do pickups. Fix: **status change hi claim hai, aur wo atomic hai**:

```java nocheck
boolean tryClaim() { return status.compareAndSet(AVAILABLE, ON_TRIP); }
```

Sirf ek thread CAS jeetta hai. Haarne wala list ka agla driver try karta hai. Demo: 5 sedans, 20 riders, sab ek saath → **hamesha 5 trips, 15 "no driver", 5 distinct drivers**. Koi driver do trips mein nahi.

Kya ye "15 no driver" kabhi galat ho sakta hai (koi driver free tha phir bhi reject)? Nahi, is demo mein: drivers yahan sirf AVAILABLE → ON_TRIP jaate hain, toh har thread ki ranked list mein wo sab drivers hain jo uske request ke waqt free the, aur wo sabko try karta hai. Real system mein trip khatam hote hi driver free hota hai; tab ek rider ko "no driver" mil sakta hai jabki agle millisecond ek driver free hua. Ye acceptable hai (rider retry karta hai), double booking acceptable nahi.

Alternatives:

| Approach | Kab |
|---|---|
| `AtomicReference<DriverStatus>` CAS (hamara) | Single JVM, ek field ka transition |
| `synchronized` per driver | Claim ke saath aur fields bhi badalni hon (current trip id, offer expiry) |
| Global lock on matching | Correct, par saare riders ek line mein: rush hour mein bottleneck |
| Redis `SET driver:42:lock <tripId> NX PX 15000` | Multiple dispatch servers; TTL se crashed server ka lock khud chhoot jaata hai |
| DB `UPDATE driver SET status='ON_TRIP' WHERE id=? AND status='AVAILABLE'` | Source of truth DB; rows affected 1 = jeete |

::: interview
"Dispatch service teen instances pe hai toh?" JVM ka CAS sirf ek process mein kaam karta hai. Ek option: drivers ko geo-cell ke hisaab se shard karo taaki ek cell ka dispatch ek hi instance kare (single writer). Doosra: claim Redis `SET NX` ya DB conditional update se. Dono ka idea same hai: "check AVAILABLE aur set ON_TRIP" ek atomic step, jahan bhi truth rehta hai ([hld-d09](#/topic/hld-d09)).
:::

### Race 2: ek rider, do requests

Rider ne button do baar dabaya, ya do devices se. `activeTripOfRider.putIfAbsent(riderId, "PENDING")` atomic hai, toh doosri request turant "already has an active trip" pe rukti hai. "PENDING" marker isliye ki trip abhi bani nahi, par slot reserve ho gaya. Failure path pe `remove(riderId, "PENDING")` (value ke saath remove) sirf apna marker hatata hai, kisi aur ki trip id nahi.

### Race 3: trip ke transitions

Driver "start" dabata hai aur rider usi waqt "cancel". `Trip.moveTo` `synchronized` hai aur transition table check karta hai, toh ek hi jeetega: ya STARTED (phir cancel illegal), ya CANCELLED (phir start illegal). Driver ka `release()` sirf successful cancel/complete ke baad hota hai.

### Race 4: location updates vs matching

Location `volatile` field mein immutable `Location`. Updates aur reads lock-free. Matching thoda purani location dekh sakta hai (milliseconds), jo is domain mein bilkul theek hai: GPS khud 4 second purana hota hai.

### Race 5: ratings aur IDs

`Rating.add` `synchronized` (sum aur count ek saath badalte hain), trip ids `AtomicLong` se. `markRated` trip ke lock pe, toh do parallel "rate" calls mein ek hi ginti mein aati hai.

## Extensions the interviewer will ask for

### 1. "Highest rated driver within 3 km, nearest as tie-break"

Nayi `MatchingStrategy` class, `main` mein wiring badlo. `RideService` aur claim logic same:

```java nocheck
final class BestRatedNearbyStrategy implements MatchingStrategy {
    private final double radiusKm;
    BestRatedNearbyStrategy(double radiusKm) { this.radiusKm = radiusKm; }

    public List<Driver> rank(Collection<Driver> drivers, Location pickup, VehicleType type) {
        return drivers.stream()
                .filter(d -> d.vehicle() == type && d.status() == DriverStatus.AVAILABLE)
                .filter(d -> d.location().distanceTo(pickup) <= radiusKm)
                .sorted(Comparator.comparingDouble((Driver d) -> -d.rating().value())   // needs a numeric getter
                        .thenComparingDouble(d -> d.location().distanceTo(pickup)))
                .toList();
    }
}
```

`Rating` mein ek `double value()` getter chahiye hoga (abhi sirf display string hai). Baaki zero badlav.

### 2. "Driver accept/reject kare, 15 second mein jawab na de toh agla"

Trip lifecycle mein ek `OFFERED` state: claim ke baad trip OFFERED, driver accept kare toh ASSIGNED, reject ya timeout pe driver release aur agle candidate ko offer. Timeout ke liye injected clock + ek `ScheduledExecutorService` (ya demo mein `clock.advance` ke baad `expireOffers()`). `TripStatus.canMoveTo` mein do lines, `RideService` mein `acceptOffer`, `rejectOffer`, `expireOffers`. Ab har state ka behaviour alag hone laga (offer ka timeout, accept sirf OFFERED mein), toh yahi point hai jahan State classes pe shift karna sense banata hai.

### 3. "Cancellation fee: driver ke assign hone ke 5 minute baad cancel kiya toh Rs 50"

`CancellationPolicy` strategy: `Money fee(Trip trip, long now)`. `Trip` mein `assignedAt` time. `cancelTrip` fee compute karke trip pe store karta hai. Free cancel window, driver-side cancel (rider ko fee nahi), aur repeat cancels pe ban, sab policy ki nayi implementations.

### 4. "Driver ki location pe search scale nahi karega"

Linear scan O(total drivers) hai. In-memory improvement: **grid index**. City ko 1 km × 1 km cells mein baanto, `Map<CellId, Set<Driver>>`; location update pe driver purane cell se naye mein. Search sirf pickup ke cell aur aas-paas ke cells (radius / cell size) mein. Ye `GridIndexedMatching implements MatchingStrategy` ban sakta hai, plus ek `LocationIndex` jo `updateLocation` pe update ho. Production mein geohash/H3 cells aur Redis GEO commands ([hld-24](#/topic/hld-24), [hld-d09](#/topic/hld-d09)).

```java
import java.util.*;
import java.util.concurrent.*;

class GridIndex {
    record Cell(int cx, int cy) {}

    private final double cellKm;
    private final Map<Cell, Set<String>> driversByCell = new ConcurrentHashMap<>();
    private final Map<String, Cell> cellOfDriver = new ConcurrentHashMap<>();

    GridIndex(double cellKm) { this.cellKm = cellKm; }

    Cell cellOf(double x, double y) { return new Cell((int) Math.floor(x / cellKm), (int) Math.floor(y / cellKm)); }

    void update(String driverId, double x, double y) {
        Cell next = cellOf(x, y);
        Cell prev = cellOfDriver.put(driverId, next);
        if (next.equals(prev)) return;
        if (prev != null) {
            Set<String> old = driversByCell.get(prev);
            if (old != null) old.remove(driverId);
        }
        driversByCell.computeIfAbsent(next, c -> ConcurrentHashMap.newKeySet()).add(driverId);
    }

    // Drivers in the pickup cell and the ring of cells around it that can reach radiusKm
    List<String> near(double x, double y, double radiusKm) {
        Cell c = cellOf(x, y);
        int ring = (int) Math.ceil(radiusKm / cellKm);
        List<String> out = new ArrayList<>();
        for (int dx = -ring; dx <= ring; dx++)
            for (int dy = -ring; dy <= ring; dy++)
                out.addAll(driversByCell.getOrDefault(new Cell(c.cx() + dx, c.cy() + dy), Set.of()));
        return out;
    }
}
```

Ye candidates ka chhota set deta hai, phir exact distance filter strategy waise hi lagati hai.

### 5. "Rider aur driver ko notifications bhejo"

Observer ([lld-09](#/topic/lld-09)): `TripListener` interface with `onAssigned`, `onStarted`, `onCompleted(trip, fare)`. `RideService` listeners ki `CopyOnWriteArrayList` rakhe aur har transition ke **baad**, kisi lock ke bahar, notify kare. Push notification, SMS, analytics, sab alag listeners.

### 6. "Ride sharing / pool"

Bada badlav, honestly bolo. Ek trip mein kai riders, driver ki capacity (seats), route pe detour limit. Model: `Trip` ki jagah `Ride` (driver + ordered stops), aur har rider ka `Booking`. Matching ab "kaun sa chalti ride is rider ko le sakti hai" bhi dekhegi. Claim ab driver status pe nahi, ride ki **seat count** pe hoga (`AtomicInteger` seats ya ride pe lock). Ye 90 minute ka scope nahi, par entities ka sketch dena achha signal hai.

## Common mistakes

- **Find aur claim alag steps mein.** `findNearest()` ke baad `setStatus(ON_TRIP)`: do riders, ek driver. Claim CAS ho (`compareAndSet(AVAILABLE, ON_TRIP)`), aur fail pe agla candidate.
- **Strategy ke andar status badalna.** Har nayi strategy ko concurrency sahi karni padegi. Strategy rank kare, service claim kare.
- **Surge ko trip end pe calculate karna.** Rider ne 1.0x pe book kiya, end pe 1.8x laga: complaint. Surge booking pe lock aur trip pe store.
- **Trip status `String` mein aur koi transition check nahi.** COMPLETED trip ko phir STARTED karna possible ho jaata hai, driver do baar release hota hai. Enum + `canMoveTo`.
- **`double` rupees.** Fares ka hisaab paise mein `long`, multiplier integer percent.
- **`LocalDateTime.now()` fare logic ke andar.** Test mein 20 minute ki trip ke liye 20 minute wait. Clock inject karo.
- **Pehle aaye pehle paaye, distance ignore.** "Pehla available driver" list ke order pe depend karta hai (HashMap order!), sabse paas wale pe nahi. Sort by distance, tie-break by id.
- **HLD mein kho jaana.** Geohash, Kafka, websockets 90 minute ke machine-coding mein nahi. Ek line bolo ki scale pe kya badlega, aur core chalao.
- **Driver ko trip ke beech offline hone dena.** Status transitions ka bhi table socho: offline sirf AVAILABLE se.

## Quick recap

- Core: rider request → **rank** (same type, available, radius, nearest) → **atomic claim** → trip ASSIGNED → STARTED → COMPLETED → fare → ratings.
- Teen strategies: `MatchingStrategy`, `FareStrategy`, `SurgePolicy`; clock bhi inject. Naya rule = nayi class.
- Strategy sirf rank karti hai; `RideService` order se `tryClaim()` (CAS AVAILABLE → ON_TRIP) karta hai, fail pe agla driver.
- Trip lifecycle: enum + `canMoveTo` table; behaviour per state alag hone lage (offer timeout, cancel fee) tab State classes.
- Fare = max(minimum, (base + perKm × km + perMin × min) × surge), paise mein; surge booking pe lock.
- Ek rider ek active trip: `putIfAbsent(riderId, "PENDING")`, failure pe `remove(riderId, "PENDING")`.
- Location `volatile` immutable record: lock-free updates, matching ko consistent snapshot.
- Demo: 20 riders, 5 sedans, ek saath → hamesha 5 trips, 5 distinct drivers. Multi-instance pe Redis `SET NX` / DB conditional update / geo-sharded single writer ([hld-d09](#/topic/hld-d09)).

::: card
@q Cab booking mein do riders ko same driver milne se kaise rokoge?
@a Driver ka status `AtomicReference` mein, aur claim `compareAndSet(AVAILABLE, ON_TRIP)`. Sirf ek thread jeetta hai; haarne wala ranked list ka agla driver try karta hai. Find aur set alag steps hon toh dono riders same driver le lete hain. Multi-instance pe yahi DB conditional update ya Redis `SET NX` se.
:::

::: card
@q Matching strategy hi driver ko claim kyun nahi karti?
@a Strategy sirf candidates rank karti hai (pure function: drivers + pickup → sorted list). Claim `RideService` mein ek jagah hota hai. Isse har nayi strategy (best rated, ETA, fairness) ko concurrency ki fikar nahi karni padti, aur strategy unit test karna aasaan hai.
:::

::: card
@q Cab booking mein kaunse Strategy interfaces banaoge aur kyun?
@a `MatchingStrategy` (nearest, best rated, ETA), `FareStrategy` (rate card, flat airport fare), `SurgePolicy` (supply based, demand/supply ratio, time of day). Teeno alag teams aur alag reasons se badalte hain. Plus `Clock` inject, taaki fare aur timeouts test ho sakein.
:::

::: card
@q Surge kab calculate karoge: booking pe ya trip end pe?
@a Booking pe, aur trip pe final field mein lock. Rider ko upfront multiplier dikhta hai; trip ke beech surge badal jaaye toh fare nahi badalna chahiye. End pe sirf km aur minutes ke saath formula chalta hai, multiplier wahi purana.
:::

::: card
@q Trip ke liye State pattern ya enum + transition table?
@a Aaj 4 states hain aur behaviour same hai, sirf legal transitions alag: enum + `canMoveTo` kaafi hai, ek jagah poori lifecycle. Jab har state ka behaviour alag ho jaaye (offer timeout, arrive ke baad cancel fee, STARTED mein cancel nahi), tab State classes pe shift karo.
:::

::: card
@q Fare formula kya hai aur money kaise represent kiya?
@a Fare = max(minimum, (base + perKm × km + perMinute × minutes) × surge). Sab paise mein `long` (`Money` record), surge integer percent (150 = 1.5x), rounding ek jagah. `double` rupees se rounding errors aate hain.
:::

::: card
@q Ek rider ek saath do trips na le, ye kaise ensure kiya?
@a `activeTripOfRider.putIfAbsent(riderId, "PENDING")` atomic hai, toh do parallel requests mein ek hi aage jaati hai. Trip bane toh marker ki jagah trip id; fail ho toh `remove(riderId, "PENDING")`, jo sirf apna marker hatata hai. Trip end/cancel pe entry remove.
:::

::: card
@q Driver ki location ko thread-safe kaise rakha bina lock ke?
@a `Location` immutable record hai aur `Driver.location` `volatile`. Update ek reference write hai, read ek reference read. Matching ko hamesha poora consistent object dikhta hai (naya x purane y ke saath nahi). Thodi purani location chalegi, GPS khud seconds purana hota hai.
:::

::: card
@q Lakhon drivers mein nearest driver dhoondhna scale kaise karoge?
@a Linear scan O(drivers) hai. City ko cells mein baanto (grid, geohash, H3), `cell → drivers` index rakho, location update pe cell badlo, search sirf pickup cell aur aas-paas ke rings mein. Phir exact distance filter. Production mein Redis GEO ya in-memory geo index wali location service ([hld-d09](#/topic/hld-d09)).
:::

::: card
@q Driver accept/reject aur timeout add karna ho toh kya badlega?
@a Lifecycle mein `OFFERED` state: claim ke baad offer, accept pe ASSIGNED, reject/timeout pe driver release aur agla candidate. `TripStatus` table mein transitions, `RideService` mein `acceptOffer`, `rejectOffer`, `expireOffers` (injected clock). Ab states ka behaviour alag hone laga, State classes ka sahi waqt.
:::

::: card
@q Rider "cancel" aur driver "start" ek saath dabaayein toh?
@a `Trip.moveTo` `synchronized` hai aur transition table check karta hai. Jo pehle lock le, wo jeetta: STARTED hua toh cancel illegal, CANCELLED hua toh start illegal. Driver ka release sirf successful cancel/complete ke baad.
:::

::: quiz
@q 20 riders ek saath request karte hain, paas mein 5 available sedans hain, aur claim `compareAndSet(AVAILABLE, ON_TRIP)` hai jisme fail pe agla candidate try hota hai. Kya result hoga?
@options
- 20 trips, kuch drivers ke paas kai trips
- Exactly 5 trips, 5 alag drivers, 15 riders ko "no driver"
- Sirf 1 trip, baaki sab fail
- Result har run alag, kabhi 7 trips bhi
@answer 2
@explain Har driver ka CAS sirf ek baar pass hota hai. Haarne wale rider agla driver try karte hain, toh jab tak koi free hai, koi na koi use le leta hai. Total trips = drivers = 5.
:::

::: quiz
@q Matching ke liye ye code kya galat karta hai? `Driver d = strategy.findNearest(pickup); d.setStatus(ON_TRIP); return new Trip(rider, d);`
@options
- Kuch nahi, `setStatus` thread-safe hai
- Find aur set alag steps hain; do riders same driver dekh ke dono usse trip bana lete hain
- Ye deadlock karega
- `findNearest` slow hai, bas itna
@answer 2
@explain Check-then-act. Dono threads `findNearest` mein Ramesh ko AVAILABLE dekhte hain, dono set karte hain. Fix: claim atomic ho (`compareAndSet`) aur fail pe agla candidate.
:::

::: quiz
@q Rider ne 1.0x surge pe book kiya. Trip ke beech area mein surge 1.8x ho gaya. Hamare design mein fare kis multiplier se banega?
@options
- 1.8x, kyunki end pe latest surge lagta hai
- 1.0x, kyunki surge booking pe `Trip` mein lock hota hai
- Dono ka average
- Surge sirf driver ko milta hai
@answer 2
@explain `SurgePolicy` request ke waqt chalti hai aur result `Trip.surgePercent` (final) mein jaata hai. `endTrip` wahi value `FareStrategy` ko deta hai.
:::

::: quiz
@q Trip lifecycle ASSIGNED → STARTED → COMPLETED, ASSIGNED → CANCELLED ke liye 4 State classes ki jagah enum + `canMoveTo` kyun chuna?
@options
- Enum se code fast chalta hai
- Har state mein behaviour same hai, sirf legal transitions alag hain; ek table poori lifecycle ek jagah dikhata hai
- State pattern Java mein deprecated hai
- Enum thread-safe hota hai, classes nahi
@answer 2
@explain State pattern tab kaam ka hai jab har state mein operations alag behave karein. Yahan bas "ye transition allowed hai ya nahi" ka sawaal hai, jo `switch` table mein saaf dikhta hai. Behaviour alag hone lage (offer timeout, cancel fee) tab classes.
:::

::: quiz
@q Ek fare ka hisaab: SEDAN rate card base Rs 50, Rs 12/km, Rs 2/min, minimum Rs 80. Trip 6 km, 15 min, surge 150%. Fare?
@options
- Rs 152
- Rs 228
- Rs 80
- Rs 183
@answer 2
@explain 50 + 12 × 6 + 2 × 15 = 152, × 1.5 = 228, jo minimum 80 se zyada hai.
:::

::: quiz
@q Driver ki location har 4 second update hoti hai aur matching thread use padhta hai. Sabse sahi approach?
@options
- `x` aur `y` alag `volatile double` fields
- Immutable `Location` record ek `volatile` field mein
- Har read/write pe global lock
- Location ko `ArrayList` mein append karo
@answer 2
@explain Alag fields mein reader naya x aur purana y dekh sakta hai (torn read). Immutable record ka reference ek atomic write hai, aur `volatile` visibility deta hai. Lock ki zaroorat nahi.
:::

::: quiz
@q Dispatch service 3 instances pe chal rahi hai. Driver double-booking rokne ke liye kya kaam karega?
@options
- `AtomicReference` CAS har instance mein
- Har instance pe `synchronized` matching
- Claim shared store pe atomic: DB `UPDATE ... WHERE status = 'AVAILABLE'`, Redis `SET NX`, ya drivers ko geo-cell se shard karke ek cell ka single writer
- Client side pe check
@answer 3
@explain JVM atomics aur locks sirf apne process mein kaam karte hain; teen instances ke paas driver ki teen alag copies hongi. Atomic claim wahan hona chahiye jahan truth hai, ya ownership aisi baanto ki ek driver ko hamesha ek hi instance chhoota hai.
:::
