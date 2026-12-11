# Machine coding: Parking Lot

Parking Lot machine-coding ka "hello world" hai. Lagbhag har company ke LLD round mein ye kisi na kisi roop mein aata hai, aur isi wajah se interviewer ki expectation bhi oonchi hoti hai: sirf `Vehicle`, `Spot`, `Ticket` classes bana dena kaafi nahi. Wo dekhta hai ki fee aur allocation rules plug-in hain ya `if-else` mein dabe hain, aur sabse zyada ye ki **do gates ek saath ek hi spot to nahi de dete**.

Is chapter mein hum poora round chalayenge, bilkul [lld-04](#/topic/lld-04) ke process se: problem, clarifying questions, entities, patterns, ek complete runnable Java solution, phir concurrency aur extensions jo review mein pakka poochhe jaate hain.

## Problem statement

> Ek multi-storey parking lot ka software banao. Lot mein kai floors hain, har floor pe alag size ke spots hain (bike, car, truck ke liye). Gaadiyan entry gates se aati hain, unhe ek ticket milta hai, aur exit gate pe ticket dikha ke fee bhar ke nikalti hain. Lot ke bahar aur har floor pe ek display board hai jo batata hai kitne spots khaali hain.

### Must-haves

1. **Floors aur spots**: har floor pe `SMALL`, `MEDIUM`, `LARGE` spots. Bike, car, truck teen vehicle types.
2. **Park**: entry gate pe vehicle aaye toh sahi size ka spot allocate karo, ticket do (ticket id, spot, entry time). Lot full ho toh clear error.
3. **Unpark**: exit gate pe ticket do, fee calculate karo, spot free karo, receipt do.
4. **Fee**: hourly rate, vehicle type ke hisaab se alag (bike sasti, truck mehngi). Har shuru hua ghanta poora charge.
5. **Allocation**: nearest-first: sabse neeche wala floor, aur us floor pe entry ke sabse paas wala spot.
6. **Availability display**: har floor pe har spot type ke kitne spots free hain.
7. **Multiple gates concurrently**: kai entry gates ek saath kaam karti hain. Ek spot kabhi do gaadiyon ko nahi milna chahiye.

### Good-to-haves

- Fee aur allocation rules badalne layak ho (weekend pricing, "fill top floor first", EV charging spots).
- Same gaadi do baar andar na aa sake (ticket ke bina tailgating, ya do gates pe double scan).
- Galat gate ka use (exit gate se entry) reject ho.
- Payment modes (cash, UPI, card), monthly passes, reservations.

### Input format

Interviewer method calls se chalega (`park(gateId, vehicle)`, `unpark(gateId, ticketId)`, `availability()`). Kuch companies isi problem ko text commands ke roop mein deti hain:

```text
create_parking_lot 2 floors, layout per floor: SMALL=1 MEDIUM=2 LARGE=1
park IN-1 KA-01-1111 CAR        -> T-1 at F1-M1
unpark OUT-1 T-1                -> fee 150
display                         -> floor 1 free: {SMALL=1, MEDIUM=2, LARGE=1}
```

Command parser ek alag class mein rakho jo line ko service call mein badle; business logic parser mein nahi. Is chapter mein hum method calls wala version banayenge.

## Clarifying questions

Code kholne se pehle ye sawaal poocho, aur jo jawab mile wo `Main` ke upar ek comment mein likh lo:

- **Kaunsi gaadi kis spot mein jaa sakti hai?** Hum lock karte hain: bike → `SMALL`, aur wo khatam toh `MEDIUM`. Car → `MEDIUM`, phir `LARGE`. Truck → sirf `LARGE`. Chhoti gaadi bade spot mein jaa sakti hai, ulta nahi.
- **Nearest-first ka matlab?** Pehle apne size ka spot, sabse neeche wale floor pe, us floor pe entry se sabse kam distance wala. Apne size ka koi spot kahin nahi bacha, tabhi bada size. (Alternative: "neeche wala floor pehle, size baad mein". Dono valid hain; interviewer se pooch ke ek chuno, aur strategy ki wajah se baad mein badalna sasta hai.)
- **Fee kis pe depend karti hai, spot type pe ya vehicle type pe?** Vehicle type pe. Bike agar `MEDIUM` spot mein khadi hai toh bhi bike ka rate. (Ye ek business decision hai; poocho.)
- **Billing granularity?** Har shuru hua ghanta charge, minimum 1 ghanta. 130 minute = 3 ghante.
- **Lot full ho toh?** Reject with `NoSpotAvailableException`. Queue mein wait nahi karwana.
- **Same plate dobara entry kare jab wo andar hai?** Reject (`AlreadyParkedException`).
- **Ticket kho gaya?** Out of scope; lost-ticket penalty extension mein discuss karenge.
- **Payment?** Fee calculate karna in scope hai, actual payment gateway nahi. Receipt mein amount aa jaaye bas.
- **Time?** Minute resolution kaafi hai. Clock inject karenge taaki demo mein "2 ghante aage" ek line mein ho.
- **Concurrency?** Haan: kai entry gates alag threads pe. Single JVM, in-memory. Multi-instance (do servers) pe baat sirf discussion mein.
- **Display board?** On-demand snapshot kaafi hai (`availability()`), real-time push good-to-have.

::: tip
"Chhoti gaadi bade spot mein jaa sakti hai" wala rule `VehicleType` ke andar ek list ke roop mein rakho (`fitsIn`). Isse allocation strategy ko `switch` nahi likhna padta, aur naya vehicle type sirf enum mein ek line hai.
:::

## Entities and relationships

Teen buckets mein baanto ([lld-04](#/topic/lld-04) wala exercise):

| Class | Bucket | Zimmedari |
|---|---|---|
| `VehicleType`, `SpotType`, `GateType` | Enum | Closed sets. `VehicleType` jaanta hai wo kin spot types mein fit hota hai |
| `Vehicle` | Value object (record) | Plate + type, constructor mein validation |
| `Gate` | Value object (record) | Gate id + ENTRY/EXIT |
| `ParkingSpot` | Entity | Id, floor, type, distance; occupancy ek `AtomicReference` mein |
| `ParkingFloor` | Entity | Apne spots, free counts per type |
| `Ticket` | Value object (record) | Ticket id, vehicle, spot, entry gate, entry minute |
| `Receipt` | Value object (record) | Exit pe ka result: minutes, fee |
| `SpotAllocationStrategy` / `NearestFirstStrategy` | Strategy | Kaunsa spot dena hai |
| `FeeStrategy` / `HourlyFeeStrategy` | Strategy | Kitna paisa lena hai |
| `TimeSource` / `ManualClock` | Strategy | "Abhi kitne minute" bahar se inject |
| `ParkingLotService` | Service (facade) | Gates isi se baat karti hain: park, unpark, availability |
| `ParkingException` + subclasses | Exception | Domain errors with context |

Relationships: lot (service) ke paas floors hain (composition), floor ke paas spots (composition). Ticket ek spot aur ek vehicle ko **refer** karta hai (association), own nahi karta. Service do strategies aur ek clock pe depend karti hai, interfaces ke through.

```mermaid
classDiagram
    class SpotAllocationStrategy
    <<interface>> SpotAllocationStrategy
    class FeeStrategy
    <<interface>> FeeStrategy
    class TimeSource
    <<interface>> TimeSource
    ParkingLotService "1" *-- "1..*" ParkingFloor
    ParkingFloor "1" *-- "1..*" ParkingSpot
    ParkingLotService --> SpotAllocationStrategy
    ParkingLotService --> FeeStrategy
    ParkingLotService --> TimeSource
    SpotAllocationStrategy <|.. NearestFirstStrategy
    FeeStrategy <|.. HourlyFeeStrategy
    ParkingLotService ..> Ticket : issues
    Ticket --> ParkingSpot
    Ticket --> Vehicle
```

::: note
`ParkingLot` naam ki alag class humne nahi banayi. Is size ke problem mein "lot" ka data (floors, gates) aur "lot" ke use cases (park, unpark) ek hi jagah rakhna saaf hai, aur service ka naam `ParkingLotService` intent bata deta hai. Bade version mein (multiple lots, admin APIs) `ParkingLot` entity alag karo aur service usko repository se laaye.
:::

## Design decisions and patterns

### Strategy: allocation aur fee

Problem statement mein do cheezein chillaa ke bol rahi hain "main badlungi": **kaunsa spot** aur **kitni fee**. Dono [Strategy](#/topic/lld-09) ke peeche hain:

- `SpotAllocationStrategy.allocate(floors, vehicle)` → `Optional<ParkingSpot>`. Aaj `NearestFirstStrategy`; kal "top floor pehle" (neeche ke floors VIP ke liye), "EV pehle charging spot", ya "spread load across floors".
- `FeeStrategy.fee(vehicleType, minutes)` → amount. Aaj `HourlyFeeStrategy`; kal weekend rates, first-30-minutes-free, ya flat day pass. Inhe stack karna ho (base + surge) toh Decorator ([lld-07](#/topic/lld-07)), extensions mein dikhaya hai.

Service ko pata hi nahi ki andar kaunsa rule chal raha hai. Ye Open/Closed ([lld-02](#/topic/lld-02)) ka seedha use hai: naya rule = nayi class + `Main` mein wiring badlo.

### Facade: `ParkingLotService`

Gates (ya kal REST controller, ya command parser) sirf teen methods jaanti hain: `park`, `unpark`, `availability`. Andar floors, strategies, ticket maps, clock sab chhupa hai. Ye [Facade](#/topic/lld-08) hai, bina naam ka bhaari-pan liye.

### Rule us class mein jiske paas data hai

- "Kaunsi gaadi kis spot mein fit hoti hai" → `VehicleType.fitsIn()`.
- "Spot free hai, mujhe de do" → `ParkingSpot.tryOccupy()`. Spot ka occupancy state spot ke andar hai, kisi bahar ke `Map<spotId, Boolean>` mein nahi. Isse har spot apna lock khud hai (agla point).
- "Free counts" → `ParkingFloor.freeCounts()`.
- Service orchestrate karti hai: gate check, duplicate plate check, strategy call, ticket banana.

### Concurrency ka faisla design mein hi

Spot ka state `AtomicReference<Vehicle>` hai: `null` = free. Spot lene ka **ek hi** raasta hai: `compareAndSet(null, vehicle)`. Do gates ek hi spot pe CAS karein toh hardware guarantee karta hai ki sirf ek jeetega. Haarne wala agla spot try karta hai. Koi global lock nahi, alag spots pe kaam karti gates ek doosre ka wait nahi karti. Iska poora analysis neeche Concurrency section mein hai.

### Jo humne jaan-boojh ke nahi kiya

- **Singleton `ParkingLot`**: "lot ek hi hai toh singleton" ek common reflex hai. Par singleton se tests mein do lots nahi bana sakte (demo mein humne do banaye), aur hidden global state aata hai ([lld-05](#/topic/lld-05) mein trade-offs). Ek instance `Main` mein banao aur inject karo.
- **Vehicle class hierarchy** (`Car extends Vehicle`, `Bike extends Vehicle`): jab tak types ka behaviour alag nahi, sirf data alag hai, tab tak enum kaafi hai. Hierarchy tab jab har type ka sach mein alag logic ho (jaise EV charging).
- **Spot subclasses** (`CompactSpot`, `LargeSpot`): same reason. `SpotType` enum.
- **Har cheez ka interface**: `Ticket`, `Vehicle`, `ParkingFloor` concrete hain. Interface sirf wahan jahan badlav expected hai.

### SOLID quick notes

| Principle | Kahan dikhta hai |
|---|---|
| SRP | Fee calculation, allocation, clock, storage alag classes mein |
| OCP | Naya fee/allocation rule = nayi class, service untouched |
| LSP | Koi bhi `FeeStrategy` kisi bhi doosri ki jagah chal sakti hai; `fee` hamesha non-negative amount deti hai |
| ISP | Strategy interfaces ek-ek method ke |
| DIP | Service interfaces pe depend karti hai; concrete classes `Main` mein inject |

## Java code

Ek file, sab kuch andar: enums, exceptions, clock, models, strategies, service, aur scenario-wise demo. IntelliJ mein `Main.java` naam se paste karo aur Run dabao. Round mein isi code ko packages mein todo (`model`, `strategy`, `service`, `exception`), [lld-04](#/topic/lld-04) wala layout.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== enums ==========
enum SpotType { SMALL, MEDIUM, LARGE }

enum VehicleType {
    BIKE(List.of(SpotType.SMALL, SpotType.MEDIUM)),      // a bike may take a car spot if bike spots are gone
    CAR(List.of(SpotType.MEDIUM, SpotType.LARGE)),
    TRUCK(List.of(SpotType.LARGE));

    private final List<SpotType> fitsIn;                 // in order of preference
    VehicleType(List<SpotType> fitsIn) { this.fitsIn = fitsIn; }
    List<SpotType> fitsIn() { return fitsIn; }
}

enum GateType { ENTRY, EXIT }

// ========== exceptions ==========
class ParkingException extends RuntimeException {
    ParkingException(String message) { super(message); }
}

class NoSpotAvailableException extends ParkingException {
    NoSpotAvailableException(VehicleType type) { super("no spot available for " + type); }
}

class AlreadyParkedException extends ParkingException {
    AlreadyParkedException(String plate) { super("vehicle " + plate + " is already parked"); }
}

class InvalidTicketException extends ParkingException {
    InvalidTicketException(String ticketId) { super("invalid or already closed ticket: " + ticketId); }
}

class WrongGateException extends ParkingException {
    WrongGateException(String gateId, GateType expected) { super("gate " + gateId + " is not an " + expected + " gate"); }
}

// ========== time ==========
interface TimeSource { long nowMinutes(); }                // prod: minutes from a java.time.Clock

final class ManualClock implements TimeSource {
    private final AtomicLong now = new AtomicLong();
    @Override public long nowMinutes() { return now.get(); }
    void advanceMinutes(long m) { now.addAndGet(m); }
}

// ========== model ==========
record Vehicle(String plate, VehicleType type) {
    Vehicle {
        if (plate == null || plate.isBlank()) throw new IllegalArgumentException("plate is required");
        Objects.requireNonNull(type, "type");
    }
}

record Gate(String id, GateType type) {}

final class ParkingSpot {
    private final String id;
    private final int floor;
    private final SpotType type;
    private final int distance;                              // walking distance from the entry, for "nearest first"
    private final AtomicReference<Vehicle> parked = new AtomicReference<>();

    ParkingSpot(String id, int floor, SpotType type, int distance) {
        this.id = id; this.floor = floor; this.type = type; this.distance = distance;
    }

    // The only way to take a spot: one CAS, so two gates can never both win the same spot.
    boolean tryOccupy(Vehicle v) { return parked.compareAndSet(null, v); }

    void release(Vehicle v) {
        if (!parked.compareAndSet(v, null)) throw new IllegalStateException("spot " + id + " is not held by " + v.plate());
    }

    boolean isFree() { return parked.get() == null; }
    String id() { return id; }
    int floor() { return floor; }
    SpotType type() { return type; }
    int distance() { return distance; }
}

final class ParkingFloor {
    private final int number;
    private final List<ParkingSpot> spots;

    ParkingFloor(int number, List<ParkingSpot> spots) { this.number = number; this.spots = List.copyOf(spots); }
    int number() { return number; }
    List<ParkingSpot> spots() { return spots; }

    Map<SpotType, Integer> freeCounts() {
        Map<SpotType, Integer> counts = new EnumMap<>(SpotType.class);
        for (SpotType t : SpotType.values()) counts.put(t, 0);
        for (ParkingSpot s : spots) if (s.isFree()) counts.merge(s.type(), 1, Integer::sum);
        return counts;
    }
}

record Ticket(String id, Vehicle vehicle, ParkingSpot spot, String entryGate, long entryMinute) {}

record Receipt(String ticketId, String plate, String spotId, long minutes, long fee) {}

// ========== strategies ==========
interface SpotAllocationStrategy {
    Optional<ParkingSpot> allocate(List<ParkingFloor> floors, Vehicle vehicle);
}

final class NearestFirstStrategy implements SpotAllocationStrategy {
    @Override public Optional<ParkingSpot> allocate(List<ParkingFloor> floors, Vehicle vehicle) {
        for (SpotType preferred : vehicle.type().fitsIn()) {           // own size first, then bigger
            for (ParkingFloor floor : floors) {                         // lower floor first
                List<ParkingSpot> byDistance = floor.spots().stream()
                        .filter(s -> s.type() == preferred)
                        .sorted(Comparator.comparingInt(ParkingSpot::distance))
                        .toList();
                for (ParkingSpot spot : byDistance) {
                    if (spot.isFree() && spot.tryOccupy(vehicle)) return Optional.of(spot);   // lost the CAS? try next
                }
            }
        }
        return Optional.empty();
    }
}

interface FeeStrategy { long fee(VehicleType type, long minutes); }

final class HourlyFeeStrategy implements FeeStrategy {
    private final Map<VehicleType, Long> ratePerHour;

    HourlyFeeStrategy(Map<VehicleType, Long> ratePerHour) {
        for (VehicleType t : VehicleType.values())
            if (!ratePerHour.containsKey(t)) throw new IllegalArgumentException("no rate for " + t);
        this.ratePerHour = new EnumMap<>(ratePerHour);
    }

    @Override public long fee(VehicleType type, long minutes) {
        long hours = Math.max(1, (minutes + 59) / 60);                  // every started hour is charged, min 1
        return hours * ratePerHour.get(type);
    }
}

// ========== service (facade used by every gate) ==========
final class ParkingLotService {
    private final List<ParkingFloor> floors;
    private final Map<String, Gate> gates = new ConcurrentHashMap<>();
    private final Map<String, Ticket> activeByTicket = new ConcurrentHashMap<>();
    private final Map<String, Ticket> activeByPlate = new ConcurrentHashMap<>();
    private final SpotAllocationStrategy allocation;
    private final FeeStrategy pricing;
    private final TimeSource clock;
    private final AtomicLong ticketSeq = new AtomicLong();

    ParkingLotService(List<ParkingFloor> floors, List<Gate> gates, SpotAllocationStrategy allocation,
                      FeeStrategy pricing, TimeSource clock) {
        this.floors = floors.stream().sorted(Comparator.comparingInt(ParkingFloor::number)).toList();
        for (Gate g : gates) this.gates.put(g.id(), g);
        this.allocation = allocation; this.pricing = pricing; this.clock = clock;
    }

    Ticket park(String gateId, Vehicle vehicle) {
        requireGate(gateId, GateType.ENTRY);
        if (activeByPlate.containsKey(vehicle.plate())) throw new AlreadyParkedException(vehicle.plate());  // fast path
        ParkingSpot spot = allocation.allocate(floors, vehicle)
                .orElseThrow(() -> new NoSpotAvailableException(vehicle.type()));
        Ticket ticket = new Ticket("T-" + ticketSeq.incrementAndGet(), vehicle, spot, gateId, clock.nowMinutes());
        if (activeByPlate.putIfAbsent(vehicle.plate(), ticket) != null) {    // same plate at two gates: one wins
            spot.release(vehicle);                                            // give the spot back
            throw new AlreadyParkedException(vehicle.plate());
        }
        activeByTicket.put(ticket.id(), ticket);
        return ticket;
    }

    Receipt unpark(String gateId, String ticketId) {
        requireGate(gateId, GateType.EXIT);
        Ticket ticket = activeByTicket.remove(ticketId);                     // atomic: a ticket closes only once
        if (ticket == null) throw new InvalidTicketException(ticketId);
        long minutes = clock.nowMinutes() - ticket.entryMinute();
        long fee = pricing.fee(ticket.vehicle().type(), minutes);
        ticket.spot().release(ticket.vehicle());
        activeByPlate.remove(ticket.vehicle().plate(), ticket);
        return new Receipt(ticket.id(), ticket.vehicle().plate(), ticket.spot().id(), minutes, fee);
    }

    // floor -> free spots per type; a snapshot, numbers can change right after it is taken
    Map<Integer, Map<SpotType, Integer>> availability() {
        Map<Integer, Map<SpotType, Integer>> board = new TreeMap<>();
        for (ParkingFloor f : floors) board.put(f.number(), f.freeCounts());
        return board;
    }

    int parkedCount() { return activeByTicket.size(); }

    private void requireGate(String gateId, GateType expected) {
        Gate gate = gates.get(gateId);
        if (gate == null) throw new ParkingException("unknown gate: " + gateId);
        if (gate.type() != expected) throw new WrongGateException(gateId, expected);
    }
}

// ========== builder for the demo layout ==========
final class LotLayout {
    // spec per floor: number of SMALL, MEDIUM, LARGE spots; distance grows with the spot index
    static List<ParkingFloor> build(int[][] spec) {
        List<ParkingFloor> floors = new ArrayList<>();
        for (int f = 0; f < spec.length; f++) {
            List<ParkingSpot> spots = new ArrayList<>();
            int distance = 0;
            for (SpotType t : SpotType.values()) {
                for (int i = 1; i <= spec[f][t.ordinal()]; i++) {
                    spots.add(new ParkingSpot("F" + (f + 1) + "-" + t.name().charAt(0) + i, f + 1, t, distance++));
                }
            }
            floors.add(new ParkingFloor(f + 1, spots));
        }
        return floors;
    }
}

// ========== driver ==========
class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock();
        FeeStrategy pricing = new HourlyFeeStrategy(Map.of(VehicleType.BIKE, 20L, VehicleType.CAR, 50L, VehicleType.TRUCK, 100L));
        List<Gate> gates = List.of(new Gate("IN-1", GateType.ENTRY), new Gate("IN-2", GateType.ENTRY),
                new Gate("OUT-1", GateType.EXIT));
        ParkingLotService lot = new ParkingLotService(LotLayout.build(new int[][]{{1, 2, 1}, {2, 2, 1}}),
                gates, new NearestFirstStrategy(), pricing, clock);

        System.out.println("-- availability at opening");
        print(lot.availability());

        System.out.println("-- park (nearest first: own size on the lowest floor, then a bigger size)");
        Ticket car1 = lot.park("IN-1", new Vehicle("KA-01-1111", VehicleType.CAR));
        Ticket bike1 = lot.park("IN-2", new Vehicle("KA-02-2222", VehicleType.BIKE));
        Ticket bike2 = lot.park("IN-1", new Vehicle("KA-03-3333", VehicleType.BIKE));
        Ticket truck = lot.park("IN-2", new Vehicle("KA-04-4444", VehicleType.TRUCK));
        for (Ticket t : List.of(car1, bike1, bike2, truck))
            System.out.println(t.id() + " " + t.vehicle().plate() + " " + t.vehicle().type() + " -> " + t.spot().id());
        print(lot.availability());

        System.out.println("-- unpark and fees (hourly, per vehicle type)");
        clock.advanceMinutes(130);                                      // 2h10m -> 3 started hours
        System.out.println(lot.unpark("OUT-1", car1.id()));
        System.out.println(lot.unpark("OUT-1", bike1.id()));
        clock.advanceMinutes(20);
        System.out.println(lot.unpark("OUT-1", truck.id()));

        System.out.println("-- edge cases");
        attempt(() -> lot.park("IN-1", new Vehicle("KA-03-3333", VehicleType.BIKE)));   // still inside
        attempt(() -> lot.unpark("OUT-1", car1.id()));                                 // ticket reused
        attempt(() -> lot.park("OUT-1", new Vehicle("KA-09-9999", VehicleType.CAR)));  // exit gate used for entry
        attempt(() -> lot.park("IN-1", new Vehicle("KA-05-5555", VehicleType.TRUCK)));
        attempt(() -> lot.park("IN-2", new Vehicle("KA-06-6666", VehicleType.TRUCK)));
        attempt(() -> lot.park("IN-1", new Vehicle("KA-07-7777", VehicleType.TRUCK)));  // both LARGE spots taken
        attempt(() -> lot.park("IN-1", new Vehicle(" ", VehicleType.CAR)));

        System.out.println("-- concurrency: many gates, one lot");
        concurrencyDemo(pricing);
    }

    static void concurrencyDemo(FeeStrategy pricing) throws Exception {
        List<Gate> gates = List.of(new Gate("IN-1", GateType.ENTRY), new Gate("IN-2", GateType.ENTRY));
        ParkingLotService lot = new ParkingLotService(LotLayout.build(new int[][]{{0, 4, 1}, {0, 3, 0}}),
                gates, new NearestFirstStrategy(), pricing, new ManualClock());   // 8 spots fit a car

        // Scenario A: 20 different cars rush 8 spots through 2 gates
        Map<String, Integer> a = race(20, i -> lot.park(i % 2 == 0 ? "IN-1" : "IN-2", new Vehicle("CAR-" + i, VehicleType.CAR)));
        System.out.println("A) 20 cars, 8 spots: " + a);
        int free = lot.availability().values().stream().mapToInt(m -> m.values().stream().mapToInt(Integer::intValue).sum()).sum();
        System.out.println("   active tickets: " + lot.parkedCount() + ", free spots left: " + free);

        // Scenario B: the same plate shows up at both gates 10 times at once (tailgating / double scan)
        ParkingLotService lot2 = new ParkingLotService(LotLayout.build(new int[][]{{0, 10, 0}}),
                gates, new NearestFirstStrategy(), pricing, new ManualClock());
        Map<String, Integer> b = race(10, i -> lot2.park(i % 2 == 0 ? "IN-1" : "IN-2", new Vehicle("KA-77-7777", VehicleType.CAR)));
        System.out.println("B) 1 plate x 10 entries: " + b);
        System.out.println("   active tickets: " + lot2.parkedCount() + ", free MEDIUM spots: " + lot2.availability().get(1).get(SpotType.MEDIUM));
    }

    // Runs n park attempts together; returns outcome -> count, plus a check that no spot went to two cars.
    static Map<String, Integer> race(int n, java.util.function.IntFunction<Ticket> attempt) throws Exception {
        Map<String, Integer> outcome = new ConcurrentSkipListMap<>();
        Set<String> spotsGiven = ConcurrentHashMap.newKeySet();
        AtomicInteger handedTwice = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < n; i++) {
                int id = i;
                pool.submit(() -> {
                    start.await();
                    String result;
                    try {
                        Ticket t = attempt.apply(id);
                        if (!spotsGiven.add(t.spot().id())) handedTwice.incrementAndGet();
                        result = "parked";
                    } catch (ParkingException e) {
                        result = e.getClass().getSimpleName();
                    }
                    outcome.merge(result, 1, Integer::sum);
                    return null;
                });
            }
            start.countDown();
        }                                                               // close() waits for every task
        outcome.put("spotHandedTwice", handedTwice.get());
        return outcome;
    }

    static void print(Map<Integer, Map<SpotType, Integer>> board) {
        board.forEach((floor, counts) -> System.out.println("  floor " + floor + " free: " + counts));
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (ParkingException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- availability at opening
  floor 1 free: {SMALL=1, MEDIUM=2, LARGE=1}
  floor 2 free: {SMALL=2, MEDIUM=2, LARGE=1}
-- park (nearest first: own size on the lowest floor, then a bigger size)
T-1 KA-01-1111 CAR -> F1-M1
T-2 KA-02-2222 BIKE -> F1-S1
T-3 KA-03-3333 BIKE -> F2-S1
T-4 KA-04-4444 TRUCK -> F1-L1
  floor 1 free: {SMALL=0, MEDIUM=1, LARGE=0}
  floor 2 free: {SMALL=1, MEDIUM=2, LARGE=1}
-- unpark and fees (hourly, per vehicle type)
Receipt[ticketId=T-1, plate=KA-01-1111, spotId=F1-M1, minutes=130, fee=150]
Receipt[ticketId=T-2, plate=KA-02-2222, spotId=F1-S1, minutes=130, fee=60]
Receipt[ticketId=T-4, plate=KA-04-4444, spotId=F1-L1, minutes=150, fee=300]
-- edge cases
rejected: vehicle KA-03-3333 is already parked
rejected: invalid or already closed ticket: T-1
rejected: gate OUT-1 is not an ENTRY gate
ok
ok
rejected: no spot available for TRUCK
rejected: plate is required
-- concurrency: many gates, one lot
A) 20 cars, 8 spots: {NoSpotAvailableException=12, parked=8, spotHandedTwice=0}
   active tickets: 8, free spots left: 0
B) 1 plate x 10 entries: {AlreadyParkedException=9, parked=1, spotHandedTwice=0}
   active tickets: 1, free MEDIUM spots: 9
```

Output padh ke check karo:

- **Nearest-first**: car `F1-M1` gayi (floor 1 ka pehla `MEDIUM`). Pehli bike `F1-S1`. Doosri bike ke liye floor 1 pe `SMALL` khatam tha, toh strategy ne apne size ko floor 2 pe dhoondha (`F2-S1`) bajaye floor 1 ka `MEDIUM` lene ke. Ye humari clarified rule hai: pehle apna size, kisi bhi floor pe.
- **Fee**: car 130 minute = 3 ghante × 50 = 150. Bike 3 × 20 = 60. Truck 150 minute = 3 × 100 = 300.
- **Edge cases**: duplicate plate, reused ticket, galat gate, full lot, blank plate: sab specific message ke saath reject.
- **Concurrency A**: 20 cars, 8 car-capable spots (`MEDIUM` 7 + `LARGE` 1): exactly 8 parked, 12 ko "full", koi spot do baar nahi gaya.
- **Concurrency B**: ek hi plate 10 baar ek saath: 1 parked, 9 reject, aur jinhone spot pakad liya tha unhone wapas kar diya (9 `MEDIUM` free).

## Walkthrough

### `park(gateId, vehicle)` ka flow

```mermaid
sequenceDiagram
    participant G as Entry gate
    participant S as ParkingLotService
    participant A as NearestFirstStrategy
    participant P as ParkingSpot
    G->>S: park(IN-1, vehicle)
    S->>S: requireGate(ENTRY), check plate not inside
    S->>A: allocate(floors, vehicle)
    A->>P: isFree() then tryOccupy(vehicle)
    P-->>A: true (CAS won)
    A-->>S: Optional(spot)
    S->>S: putIfAbsent(plate, ticket)
    S-->>G: Ticket T-1 at F1-M1
```

1. **Gate validation**: `requireGate` gate dhoondhta hai aur type check karta hai. Exit gate se entry = `WrongGateException`. Ye chhota check review mein achha lagta hai kyunki ye real-world bug hai (galat config wali gate).
2. **Fast duplicate check**: `activeByPlate.containsKey(plate)`. Ye sirf ek optimisation hai taaki already-inside gaadi ke liye spot allocate karke wapas na karna pade. Asli guarantee aage `putIfAbsent` deta hai.
3. **Allocation**: strategy `vehicle.type().fitsIn()` ke order mein spot types chalati hai, har type ke liye floors neeche se upar, har floor pe distance ke order mein. Har candidate pe pehle sasta `isFree()` (sirf read), phir `tryOccupy()` (CAS). CAS haara matlab kisi aur gate ne abhi abhi le liya: agla spot.
4. **Ticket**: `AtomicLong` se id (`T-1`, `T-2`...), entry minute clock se.
5. **Plate registration**: `activeByPlate.putIfAbsent(plate, ticket)`. Agar koi aur thread isi plate ke saath pehle register kar chuka hai, toh hum apna spot `release` karke `AlreadyParkedException` dete hain. Ye compensation step hai: pehle resource liya, conflict mila, toh wapas kiya.
6. **Ticket index**: `activeByTicket.put(id, ticket)`, taaki exit pe ticket id se dhoondh sakein.

### `unpark(gateId, ticketId)` ka flow

1. Exit gate check.
2. `activeByTicket.remove(ticketId)`: ye **atomic** hai. Do exit gates pe same ticket ek saath scan ho (ya ek hi gate pe double click), toh sirf ek ko ticket milega, doosre ko `null` → `InvalidTicketException`. Isse spot do baar free nahi hota aur fee do baar nahi banti.
3. Minutes = now − entry. `FeeStrategy` se fee.
4. `spot.release(vehicle)`: CAS `vehicle → null`. Agar spot us vehicle ke paas nahi hai toh `IllegalStateException`: ye invariant toota hai, bug hai, chupchaap ignore nahi karte.
5. `activeByPlate.remove(plate, ticket)`: two-argument `remove` sirf tab hatata hai jab value wahi ticket ho. Isse kisi doosre ticket ki entry galti se nahi hat sakti.
6. `Receipt` return. Service print nahi karti, driver karta hai.

### `availability()`

Har floor apne spots pe loop karke `EnumMap<SpotType, Integer>` banata hai, aur service floors ko `TreeMap` mein daalti hai (floor order deterministic). Ye **snapshot** hai: count lene ke turant baad koi park ho sakta hai. Display board ke liye ye bilkul theek hai, board ek-do second purana ho toh koi dikkat nahi. Allocation ka faisla kabhi is count pe mat lo ("count > 0 hai toh park karo" phir se check-then-act ban jaata hai); allocation hamesha CAS pe.

### Har class kyun hai

- `ParkingSpot` apna occupancy state aur CAS rakhta hai, kyunki "free hai toh le lo" ek atomic step hona chahiye aur wo state ke saath rehna chahiye.
- `ParkingFloor` floor-level grouping aur counts deta hai; display board aur "neeche se upar" order dono ko chahiye.
- `Ticket` aur `Receipt` records hain: immutable, `equals`/`toString` free, threads ke beech safely share.
- `LotLayout` sirf demo ke liye ek chhota builder hai (layout spec se floors banata hai). Real system mein layout config/DB se aata.
- `ManualClock` ki wajah se fee ka demo `Thread.sleep` ke bina deterministic hai.

## Concurrency

Parking lot mein shared mutable state teen jagah hai: **spots ka occupancy**, **active tickets ka index**, aur **ID counter**. Har ek ki race aur uska fix:

### Race 1: do gates, ek spot

Naive code:

```java nocheck
// BROKEN under concurrency
for (ParkingSpot s : spots) {
    if (s.isFree()) {          // gate IN-1 and IN-2 both see F1-M1 free
        s.setVehicle(v);       // both write; one car's ticket points to a spot held by another car
        return s;
    }
}
```

Classic check-then-act. Dono gates ko ticket `F1-M1` ka milta hai, ek gaadi wahan pahunch ke kisi aur ki gaadi dekhti hai.

**Humara fix**: occupancy `AtomicReference<Vehicle>` aur `compareAndSet(null, v)`. CAS ek hardware instruction pe chalta hai ([mt-05](#/topic/mt-05)): "agar value abhi bhi `null` hai tabhi `v` likho, aur batao likha ya nahi". Do gates mein se ek hi `true` paayegi. `isFree()` sirf ek sasta pre-check hai (taaki bhare spots pe CAS ka cache traffic na ho); correctness CAS se aati hai.

Demo ka scenario A yahi prove karta hai: 20 threads, 8 spots, har run mein `parked=8`, `spotHandedTwice=0`. Aur kyunki spots sirf free → occupied hi jaate hain (is scenario mein koi unpark nahi), jis gaadi ko "full" mila usne har spot ko occupied dekha, matlab tab tak saare 8 bhar chuke the. Isliye `parked` hamesha exactly 8 hai, 7 nahi.

### Race 2: same plate, do gates

Ek gaadi ka number plate camera do lanes mein ek saath padh le, ya koi tailgate kare. Naive `if (!activeByPlate.containsKey(plate)) { ...; activeByPlate.put(plate, t); }` mein dono pass ho jaate hain.

**Fix**: `putIfAbsent(plate, ticket)` ek atomic step. Jo haara wo apna spot release karta hai. Demo ka scenario B: 10 attempts, 1 parked, 9 reject, aur 9 `MEDIUM` spots free (rollback sahi hua).

::: note
Order pe dhyan do: hum **pehle spot lete hain, phir plate register karte hain**. Ulta karte (pehle plate, phir spot) toh lot full hone pe plate ka entry hataana padta. Dono tareeke chalte hain; important ye hai ki failure pe jo liya wo wapas karo (compensation). Ye wahi soch hai jo distributed systems mein Saga ki hoti hai ([hld-16](#/topic/hld-16)), bas chhote scale pe.
:::

### Race 3: ek ticket, do exits

`activeByTicket.get(id)` phir `remove(id)` do steps hain. Fix: seedha `remove(id)` jo atomically purani value lautata hai. Jisko `null` mila uske liye ticket already closed.

### Race 4: ticket IDs

`static int counter; counter++` race mein duplicate IDs deta hai. `AtomicLong.incrementAndGet()` lo.

### Locking ki granularity

| Approach | Correct? | Throughput | Kab |
|---|---|---|---|
| `synchronized park()` / ek global lock | ✓ | Saari gates ek line mein | Chhota lot, simplicity sabse upar |
| Lock per floor | ✓ | Alag floors parallel | Agar allocation floor-level counters bhi update kare |
| CAS per spot (humara) | ✓ | Alag spots parallel, lock-free | Default; spot hi natural unit hai |
| Single-writer queue (ek allocator thread, gates requests bhejti hain) | ✓ | Ek thread jitna, par koi contention nahi | Jab allocation logic complex ho (reservations, fairness) |

Global lock galat nahi hai. Interview mein bol sakte ho: "Pehle ek `ReentrantLock` se correct banata, phir contention dikhe toh per-spot CAS pe jaata." Par saath mein ye bhi samjhao ki lock ke andar sirf in-memory kaam ho, payment ya camera call nahi ([mt-04](#/topic/mt-04)).

Ek subtle point: CAS approach mein **fairness** nahi hai. Do gates ek saath aaye toh "pehle aaya pehle paaya" guarantee nahi, jo bhi CAS pehle kare. Parking ke liye ye theek hai. Agar "pehle aane wale ko nearest spot" chahiye, toh single-writer queue.

### Availability counters kyun nahi rakhe

Ek option tha: floor pe `AtomicInteger freeMedium` jaise counters jo park/unpark pe update hon. Problem: spot ka CAS aur counter ka decrement do alag atomic steps hain, beech mein reader inconsistent count dekh sakta hai, aur rollback path mein counter bhoolna aasaan hai. Humne counts spots se derive kiye (`freeCounts()`), jo hamesha spot state se consistent hain. Floor pe 500 spots ho tab bhi ek loop sasta hai. Bahut bade lot pe counters lo, aur maan lo ki board ka number "eventually correct" hai.

::: interview
"Ye do servers pe chale toh?" JVM ka CAS ek process ke andar kaam karta hai. Do instances ho toh source of truth DB banega: `UPDATE spots SET vehicle = ? WHERE id = ? AND vehicle IS NULL` aur affected rows check karo (1 = jeete, 0 = haare). Ya `version` column se optimistic locking. Plate uniqueness ke liye active tickets table pe `UNIQUE(plate) WHERE active` jaisa constraint ([sql-14](#/topic/sql-14) transactions, [sql-15](#/topic/sql-15) locks).
:::

## Extensions the interviewer will ask for

### 1. "Naya vehicle type add karo: electric car, sirf charging spot pe"

- `SpotType` mein `EV_CHARGING`, `VehicleType` mein `ELECTRIC_CAR(List.of(SpotType.EV_CHARGING, SpotType.MEDIUM, SpotType.LARGE))`.
- `HourlyFeeStrategy` ke constructor mein naya rate (constructor already check karta hai ki har type ka rate ho, toh bhoolne pe startup pe hi error aayega, production mein nahi).
- `NearestFirstStrategy`, `ParkingLotService`: **zero change**. Ye `fitsIn` list ka faayda hai.
- Charging ka extra charge chahiye (per kWh) toh `Ticket` mein spot type hai hi; ek `FeeStrategy` decorator jo `EV_CHARGING` pe extra jode. Iske liye `fee()` ko spot type bhi chahiye hoga, toh signature `fee(Ticket, minutes)` pe le jaana behtar hai. Ye ek interface change hai, interviewer ko bolo.

### 2. "Weekend pe 1.5x, aur pehle 15 minute free"

Decorator ([lld-07](#/topic/lld-07)): base strategy ko wrap karo, rules stack karo.

```java
import java.util.*;

public class FeeDecorators {
    enum VehicleType { BIKE, CAR, TRUCK }

    interface FeeStrategy { long fee(VehicleType type, long minutes); }

    record Hourly(Map<VehicleType, Long> rate) implements FeeStrategy {
        public long fee(VehicleType type, long minutes) { return Math.max(1, (minutes + 59) / 60) * rate.get(type); }
    }

    // First N minutes are free; after that the wrapped strategy decides.
    record GracePeriod(FeeStrategy inner, long freeMinutes) implements FeeStrategy {
        public long fee(VehicleType type, long minutes) { return minutes <= freeMinutes ? 0 : inner.fee(type, minutes); }
    }

    // Multiplies the wrapped fee, rounding up to the next rupee. Percent avoids double arithmetic.
    record Surcharge(FeeStrategy inner, int percent) implements FeeStrategy {
        public long fee(VehicleType type, long minutes) { return (inner.fee(type, minutes) * percent + 99) / 100; }
    }

    public static void main(String[] args) {
        FeeStrategy weekday = new GracePeriod(new Hourly(Map.of(VehicleType.BIKE, 20L, VehicleType.CAR, 50L, VehicleType.TRUCK, 100L)), 15);
        FeeStrategy weekend = new Surcharge(weekday, 150);
        System.out.println(weekday.fee(VehicleType.CAR, 10) + " " + weekday.fee(VehicleType.CAR, 70));   // 0 100
        System.out.println(weekend.fee(VehicleType.CAR, 10) + " " + weekend.fee(VehicleType.CAR, 70));   // 0 150
    }
}
```

Weekend/weekday ka choice kaun karega? Ek `CalendarAwareFee` jo clock se din dekhe aur do strategies mein se ek chune. Service phir bhi untouched.

### 3. "Display board real-time update ho"

Observer ([lld-09](#/topic/lld-09)): `AvailabilityListener` interface, service park/unpark ke **baad** (aur kisi lock ke bahar) `onChange(floor)` fire kare. Har floor ka board ek listener. Listener slow ho (LED board ka network call) toh usse ek executor pe chalao, taaki gate ka thread na ruke.

```java nocheck
interface AvailabilityListener { void onChange(int floor, Map<SpotType, Integer> freeNow); }

// in ParkingLotService
private final List<AvailabilityListener> listeners = new CopyOnWriteArrayList<>();

Ticket park(String gateId, Vehicle vehicle) {
    Ticket t = /* ... as before ... */;
    int floor = t.spot().floor();
    notifier.execute(() -> listeners.forEach(l -> l.onChange(floor, floorOf(floor).freeCounts())));
    return t;
}
```

`CopyOnWriteArrayList` isliye ki listeners kam badalte hain aur iteration bahut hoti hai ([mt-09](#/topic/mt-09)).

### 4. "Data DB mein persist karo / restart pe tickets na khoyein"

- `activeByTicket` aur `activeByPlate` ko `TicketRepository` interface ke peeche le jao (`save`, `findActive(id)`, `close(id)` jo atomic ho).
- Spot occupancy bhi DB mein: conditional update (upar interview box). In-memory CAS ki jagah `SpotRepository.tryOccupy(spotId, plate)` jo affected rows return kare.
- `ParkingLotService` ka logic same rehta hai, sirf calls repository pe jaati hain. Isliye pehle se `tryOccupy` jaisa intent-wala method rakha tha, `setVehicle` nahi.

### 5. "Allocation rule badlo: VIP ke liye floor 1 reserve, baaki upar se bharo"

Nayi `SpotAllocationStrategy`: `TopFloorFirstStrategy` (floors reverse order), aur ek `VipAwareStrategy` jo vehicle/pass dekh ke do strategies mein delegate kare. `Main` mein wiring badlo. Service aur models untouched.

### 6. "Lost ticket / monthly pass / payment modes"

- **Lost ticket**: exit pe plate se `activeByPlate` mein ticket dhoondho, aur `FeeStrategy` ke upar ek flat penalty (decorator ya alag method `lostTicketFee`).
- **Monthly pass**: `PassRepository` (plate → validity). `FeeStrategy` decorator jo valid pass pe 0 de. Pass expiry ke liye wahi injected clock.
- **Payment modes**: `PaymentProcessor` interface (`CashPayment`, `UpiPayment`, `CardPayment`), unpark ke baad call. Payment fail ho toh spot release mat karo jab tak paid na ho: unpark ko do steps mein todo (`calculateFee` → pay → `exit`). Gateway call kisi lock ke andar nahi.

## Common mistakes

- **Check-then-act on spots**: `if (spot.isFree()) spot.park(v)` bina atomicity ke. Multiple gates bole aur ye nahi pakda toh concurrency criterion zero.
- **`synchronized` service method, par har gate ka apna service object**: lock alag objects pe, koi mutual exclusion nahi ([lld-04](#/topic/lld-04) ka Trap 2). Service ek hi instance, sab gates share karein.
- **Singleton `ParkingLot` with static state**: dusra lot (ya test) banate hi state mix ([lld-04](#/topic/lld-04) Trap 7).
- **Fee logic `if (type == CAR) ... else if (type == BIKE)` service mein**: weekend rule aate hi service ka method phoolta hai. Strategy lo.
- **`Car extends Vehicle`, `Bike extends Vehicle` bina alag behaviour ke**: 3 khaali classes. Enum kaafi hai.
- **Fee ke liye `double`**: 1.5x surge pe 74.99999. Rupees/paise `long` mein, percent integer mein.
- **Hour rounding galat**: `minutes / 60` → 59 minute free ho gaye. Ceil karo, aur minimum 1 ghanta (agar wahi rule hai).
- **Ticket close double**: `get` phir `remove`, toh do exits pe double release. `remove` ki return value use karo.
- **Display count se allocation**: "board pe 1 free dikha, toh park karo" race hai. Count sirf display ke liye.
- **`System.currentTimeMillis()` fee mein seedha**: fee test karne ke liye 2 ghante wait. Clock inject karo.
- **Service mein `System.out.println`**: printing driver ka kaam.

## Quick recap

- Entities: `ParkingFloor` → `ParkingSpot`; value objects `Vehicle`, `Ticket`, `Receipt`, `Gate`; enums `VehicleType` (with `fitsIn`), `SpotType`, `GateType`.
- Do Strategy: `SpotAllocationStrategy` (nearest-first) aur `FeeStrategy` (hourly per vehicle type); stacking rules ke liye Decorator.
- `ParkingLotService` facade hai: `park`, `unpark`, `availability`. Print nahi karti.
- Spot lene ka ek hi raasta: `AtomicReference.compareAndSet(null, vehicle)`. Do gates, ek spot: ek hi jeetega.
- Same plate do baar: `putIfAbsent`, haarne wala spot wapas karta hai (compensation).
- Ticket close: `ConcurrentHashMap.remove(id)` ki return value; double exit safe.
- IDs `AtomicLong` se, time injected clock se, money `long` mein, har shuru ghanta charge.
- Availability = snapshot, sirf display ke liye. Multi-instance pe DB conditional update / unique constraint.

::: card
@q Parking lot mein kaun se do Strategy interfaces banaoge, aur kyun?
@a `SpotAllocationStrategy` (kaunsa spot: nearest-first, top-floor-first, EV-first) aur `FeeStrategy` (kitni fee: hourly per vehicle type, weekend, grace period). Ye dono cheezein business ke saath badalti hain, toh service ko inke implementation se alag rakha. Naya rule = nayi class, service untouched (OCP).
:::

::: card
@q Do entry gates ek saath ek hi spot allocate na karein, ye kaise ensure kiya?
@a Spot ka occupancy `AtomicReference<Vehicle>` mein hai aur spot lene ka ek hi raasta `compareAndSet(null, vehicle)` hai. Do gates CAS karein toh sirf ek ko `true` milta hai, haarne wala agla spot try karta hai. Global lock nahi, alag spots pe gates parallel chalti hain. `isFree()` sirf sasta pre-check hai, correctness CAS se.
:::

::: card
@q Vehicle aur spot types ke liye class hierarchy (`Car extends Vehicle`) kyun nahi banayi?
@a Types ka behaviour alag nahi, sirf data (kaunse spots mein fit hote hain, rate kya hai) alag hai. Isliye enum: `VehicleType` ke andar `fitsIn` list. Naya type enum mein ek line. Hierarchy tab lunga jab kisi type ka sach mein alag logic ho, jaise EV charging session.
:::

::: card
@q Same gaadi do gates pe ek saath scan ho jaaye toh?
@a `activeByPlate.putIfAbsent(plate, ticket)` atomic hai, toh sirf ek register hoti hai. Haarne wala thread pehle hi spot le chuka hota hai, toh wo `spot.release` karke `AlreadyParkedException` deta hai. Ye compensation hai: conflict mile toh jo resource liya wo wapas. Ek `containsKey` fast path bhi hai par guarantee `putIfAbsent` se aati hai.
:::

::: card
@q Ek ticket do exit gates pe ek saath scan ho toh double fee / double release kaise roka?
@a `activeByTicket.remove(ticketId)` ki return value use ki. `remove` atomic hai: ek thread ko ticket milta hai, doosre ko `null`, jise `InvalidTicketException`. `get` phir `remove` do steps hote toh dono threads ticket paa lete aur spot do baar free hota.
:::

::: card
@q Fee kaise calculate karte ho, aur money ka type kya rakha?
@a `HourlyFeeStrategy`: har shuru hua ghanta charge, minimum 1: `max(1, (minutes + 59) / 60) * rate(vehicleType)`. Money `long` (rupees ya paise) mein, `double` kabhi nahi, kyunki surge jaise multipliers pe floating point errors aate hain. Percent integer rakha aur round-up explicit.
:::

::: card
@q Fee ke time-based logic ko test kaise karoge?
@a Time ko dependency banaya: `TimeSource` interface, production mein system clock, demo/test mein `ManualClock` jise `advanceMinutes(130)` se aage badhate hain. Isse 59/60/61 minute jaise boundaries ek line mein test hoti hain, `Thread.sleep` nahi.
:::

::: card
@q Availability display ke counts kahan se aate hain? Separate counters kyun nahi?
@a Har floor apne spots ki state se `freeCounts()` derive karta hai, toh count hamesha spot state se consistent hai. Separate `AtomicInteger` counters mein spot CAS aur counter update do alag steps ban jaate, rollback path mein counter bhoolna aasaan. Count sirf snapshot hai, display ke liye; allocation hamesha CAS se, count dekh ke nahi.
:::

::: card
@q `ParkingLot` ko Singleton kyun nahi banaya?
@a Singleton hidden global state laata hai: test mein do lots nahi bana sakte, state tests ke beech leak hoti hai, aur dependencies inject nahi hoti. Ek instance `Main` mein bana ke constructor se inject kiya, jaise Spring singleton bean. "Ek hi chahiye" wiring ka decision hai, class ka nahi.
:::

::: card
@q Ye system do servers pe chale toh in-memory CAS kaafi hai?
@a Nahi, JVM ka CAS ek process ke andar hi kaam karta hai. Tab DB source of truth: `UPDATE spots SET vehicle = ? WHERE id = ? AND vehicle IS NULL` aur affected rows dekho (1 = mila), ya version column se optimistic locking. Plate uniqueness active tickets pe unique constraint se. Isliye code mein intent-wala `tryOccupy` method rakha, jo repository pe shift ho sakta hai.
:::

::: card
@q Weekend pricing aur "pehle 15 minute free" dono ek saath kaise lagaoge?
@a Decorator: `GracePeriod(inner, 15)` aur `Surcharge(inner, 150%)`, dono `FeeStrategy` implement karte hain aur ek doosre ko wrap karte hain: `new Surcharge(new GracePeriod(hourly, 15), 150)`. Service ko ek hi `FeeStrategy` dikhti hai. Kaunsa din hai ye decide karne ke liye ek calendar-aware strategy jo clock se din dekhe.
:::

::: card
@q Global lock, per-spot CAS aur single-writer queue mein trade-off kya hai?
@a Global lock: simplest, correct, par saari gates serialize. Per-spot CAS: lock-free, alag spots parallel, par fairness nahi (pehle aaya pehle paaya guaranteed nahi). Single-writer queue: ek allocator thread, gates requests bhejti hain; zero contention aur fair, complex rules (reservations) aasaan, par throughput ek thread jitna. Default per-spot CAS, rules complex hon toh queue.
:::

::: quiz
@q Do entry gates ek saath `if (spot.isFree()) spot.setVehicle(v)` chalati hain (spot pe koi lock nahi). Kya ho sakta hai?
@options
- Kuch nahi, `isFree()` ek read hai toh safe hai
- Dono gates ko same spot ka ticket mil sakta hai, kyunki check aur write ke beech doosri gate bhi check pass kar leti hai
- Deadlock ho jaayega
- JVM ek gate ko `ConcurrentModificationException` dega
@answer 2
@explain Ye check-then-act race hai. Dono threads `isFree()` pe `true` dekhte hain, dono likhte hain. Fix: check aur write ek atomic step, jaise `AtomicReference.compareAndSet(null, v)` ya spot pe lock.
:::

::: quiz
@q `HourlyFeeStrategy` har shuru hua ghanta charge karti hai, minimum 1 ghanta, car ka rate 50. Car 121 minute khadi rahi. Fee?
@options
- 100
- 101
- 150
- 200
@answer 3
@explain `(121 + 59) / 60 = 3` ghante, `3 × 50 = 150`. `121 / 60 = 2` (integer division) likhna common bug hai jo 1 minute free kar deta hai.
:::

::: quiz
@q Naya `ELECTRIC_CAR` type add karna hai jo pehle `EV_CHARGING` spot, phir `MEDIUM` le. Humare design mein kya badlega?
@options
- `NearestFirstStrategy` mein naya `if` branch
- `ParkingLotService.park` mein naya `switch` case
- `SpotType` aur `VehicleType` enums mein ek-ek entry (fitsIn list ke saath) aur fee strategy mein naya rate; service aur allocation strategy untouched
- Naya `ElectricCarParkingLotService` subclass
@answer 3
@explain Kaunsi gaadi kahan fit hoti hai ye data `VehicleType.fitsIn()` mein hai, strategy usi list pe loop karti hai. Isliye naya type = enum mein entry + rate. Yahi OCP ka faayda hai.
:::

::: quiz
@q Exit pe ticket band karne ke liye kaunsa code double-exit (do gates pe same ticket ek saath) ke against safe hai? (`active` ek `ConcurrentHashMap` hai)
@options
- `Ticket t = active.get(id); if (t != null) { active.remove(id); release(t); }`
- `Ticket t = active.remove(id); if (t == null) throw ...; release(t);`
- `if (active.containsKey(id)) { release(active.get(id)); active.remove(id); }`
- Teeno safe hain kyunki `ConcurrentHashMap` thread-safe hai
@answer 2
@explain `remove(id)` atomically value lautata hai, toh sirf ek thread ko ticket milega. Baaki dono options do-teen alag calls hain; dono threads `get` mein ticket paa sakte hain aur spot do baar release hota hai. CHM ke individual calls atomic hain, unka sequence nahi.
:::

::: quiz
@q Same plate do gates pe ek saath aayi. Humare code mein dono threads ne alag spots CAS se le liye, phir `activeByPlate.putIfAbsent` mein ek haar gaya. Haarne wale thread ko kya karna chahiye?
@options
- Kuch nahi, spot bhara rehne do, cleanup job baad mein dekhega
- Apna spot `release` kare aur `AlreadyParkedException` de
- `activeByPlate.put` se jeetne wale ko overwrite kare
- Retry loop mein `putIfAbsent` tab tak chalaye jab tak jeet na jaaye
@answer 2
@explain Conflict mila toh jo resource liya wo wapas karo (compensation), warna wo spot hamesha ke liye "occupied" dikhega bina kisi ticket ke. Overwrite karne se pehle wale ka ticket orphan ho jaata hai.
:::

::: quiz
@q Display board pe floor 1 ka `MEDIUM` count 1 dikh raha hai. Gate code `if (availability().get(1).get(MEDIUM) > 0) parkOnFloor1()` likhta hai. Problem?
@options
- Koi problem nahi, count fresh hai
- Count ek snapshot hai; padhne aur park karne ke beech koi aur wo spot le sakta hai. Allocation spot ke CAS pe honi chahiye, count pe nahi
- `EnumMap` thread-safe nahi hai isliye crash hoga
- Count hamesha 0 return karega
@answer 2
@explain Count dekh ke faisla lena phir se check-then-act hai. Count display ke liye theek hai (thoda purana ho toh chalega), par spot dena hamesha atomic step (CAS) se.
:::

::: quiz
@q Lot ko do application servers pe chalana hai, same DB. Spot double-allocation rokne ka sahi tareeka?
@options
- `ParkingSpot` ka `AtomicReference` hi kaafi hai
- Har server pe `synchronized` park method
- DB mein conditional update `UPDATE spots SET vehicle = ? WHERE id = ? AND vehicle IS NULL`, affected rows 1 ho tabhi spot mila
- Dono servers ke clocks sync kar do
@answer 3
@explain JVM ke CAS aur locks sirf ek process ke andar kaam karte hain. Multiple instances pe shared source of truth (DB) pe atomic conditional update ya optimistic locking chahiye.
:::
