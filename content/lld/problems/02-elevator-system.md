# Machine coding: Elevator System

Elevator problem sunne mein simple lagta hai ("lift upar neeche jaati hai, isme kya design?"), par ye machine-coding ke sabse tricky problems mein se hai. Teen cheezein ek saath aati hain: **state** (car upar ja rahi hai, neeche, ruki hai, darwaza khula hai), **scheduling** (kaunsi car kis button ko serve kare), aur **time** (lift ek-ek floor chalti hai, sab kuch ek pal mein nahi hota). Upar se buttons kai jagah se ek saath dabte hain, toh concurrency bhi.

Interviewer yahan teen signals dhoondhta hai: kya tumne State pattern se `if (direction == UP && doorsOpen && ...)` ka jungle hataya, kya scheduling ek plug-in strategy hai, aur kya tumhara simulation **deterministic** hai taaki demo aur test ek jaisa output dein. Is chapter mein [lld-04](#/topic/lld-04) wale process se poora solution banayenge.

## Problem statement

> Ek building mein N elevators (cars) hain aur floors `minFloor..maxFloor`. Har floor pe UP/DOWN buttons hain (hall call), aur har car ke andar floor buttons hain (cab call). Ek controller software banao jo requests le, unhe cars ko assign kare, aur cars ko chalaye. Elevators ko ek simulation ki tarah model karo: har `tick()` pe har car ek floor chal sakti hai, ya darwaza khol sakti hai.

### Must-haves

1. **N cars**, har car ka current floor, direction aur pending stops.
2. **External (hall) request**: floor + direction (UP/DOWN). Controller decide kare kaunsi car jaayegi.
3. **Internal (cab) request**: car id + destination floor. Sirf wahi car serve karegi.
4. **Direction handling**: car ek direction mein chalte hue raaste ke stops serve kare, aur tabhi palte jab us direction mein kuch na bacha ho (LOOK-style).
5. **Scheduling**: hall call ke liye sabse "sasti" car chuno: idle aur paas wali, ya jo already usi direction mein us floor ki taraf aa rahi ho.
6. **Step-based simulation**: `tick()` ek time step chalata hai aur events return karta hai (jaise "t7 car-1 doors open at 6"). Output deterministic.
7. **Concurrency**: buttons kai threads se dab sakte hain. Controller thread-safe ho. Same button do baar dabe toh ek hi request bane.

### Good-to-haves

- Car ko maintenance mode mein daalna (scheduler use skip kare).
- Capacity / overload, door hold button, fire emergency mode.
- Alag scheduling strategies (nearest car, zoning: car-1 floors 0–9, car-2 10–19).
- Destination dispatch (lobby mein hi floor daalo, system car batata hai).

### Input format

Method calls: `pressHallButton(floor, direction)`, `pressCabButton(carId, floor)`, `tick()`, `status()`. Text commands bhi ho sakte hain (`HALL 3 UP`, `CAB 1 7`, `TICK 5`), unke liye ek alag parser class jo inhi methods ko call kare.

## Clarifying questions

- **Time ka model?** Discrete ticks. Ek tick mein car ek floor chalti hai. Darwaza khulna ek tick, aur khula darwaza agle tick tak rehta hai. Real seconds nahi, isliye demo aur tests deterministic.
- **Floors?** `minFloor..maxFloor` (demo mein 0..9). Top floor pe UP button nahi, ground pe DOWN nahi: un buttons ka press reject.
- **Hall call ka assignment kab final hota hai?** Assign karte hi car ko de diya, dobara re-assign nahi (simple). Re-assignment extension hai.
- **Kaunsa algorithm?** LOOK: current direction mein sabse door wale target tak jao (building ke end tak nahi, jo SCAN karta), raaste mein stop karo, phir palto.
- **Car UP ja rahi hai, beech mein kisi ne DOWN dabaya, wo ruke?** Nahi. UP jaati car UP walon aur cab riders ke liye rukti hai. DOWN call tabhi serve hoti hai jab wo sweep ka sabse upar wala target ho (car wahin se palategi), ya wapas aate waqt.
- **Same button baar baar dabaya?** Button ki light jal chuki hai, toh naya request nahi banta. `pressHallButton` `false` return kare.
- **Cab call kisi bhi floor ka?** Haan, range ke andar. Car ke current floor ka cab call (darwaza band hai) → darwaza khol do.
- **Capacity, weight, door sensors?** Out of scope, extension mein.
- **Concurrency model?** Buttons kisi bhi thread se. Simulation (`tick`) ek thread chalata hai. Cars ka state sirf tick thread chhoota hai.
- **Tie-breaking?** Do cars ka cost barabar ho toh chhoti id wali. Deterministic output ke liye zaroori hai.

::: tip
"Time ko tick mein model karo" sabse important clarifying decision hai. Isse `Thread.sleep(1000)` wala simulation, jiska output har run alag hota hai, ek pure function jaisa ban jaata hai: same inputs, same ticks, same events. Interviewer ke saamne demo bhi ek second mein chalta hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Direction` | Enum | `UP`, `DOWN`, `IDLE` |
| `Request` (sealed), `HallCall`, `CabCall` | Value objects (records) | Ek button press. Hall = floor + direction, cab = car id + floor |
| `Elevator` | Entity | Ek car: floor, current state, cab stops, assigned up/down calls, events |
| `ElevatorState` + `IdleState`, `MovingUpState`, `MovingDownState`, `DoorsOpenState` | State | Har tick pe car kya kare, aur agla state kya ho |
| `SchedulingStrategy` / `LookCostStrategy` | Strategy | Hall call kis car ko mile |
| `ElevatorController` | Service / Mediator | Buttons se requests leta hai (thread-safe), tick pe assign karta hai aur cars chalata hai |
| `ElevatorException` | Exception | Invalid floor, missing button, unknown car |

Relationships: controller cars own karta hai (composition), strategy use karta hai (dependency via interface). Har car ka ek current state hai (association, state objects shared singletons hain kyunki unme apna data nahi). Floor panels aur cab panels seedhe cars se baat nahi karte, sirf controller se: ye [Mediator](#/topic/lld-11) jaisa role hai.

```mermaid
classDiagram
    class ElevatorState
    <<interface>> ElevatorState
    class SchedulingStrategy
    <<interface>> SchedulingStrategy
    class Request
    <<interface>> Request
    ElevatorController "1" *-- "1..*" Elevator
    ElevatorController --> SchedulingStrategy
    ElevatorController ..> Request : queues
    Request <|.. HallCall
    Request <|.. CabCall
    Elevator --> ElevatorState : current
    ElevatorState <|.. IdleState
    ElevatorState <|.. MovingUpState
    ElevatorState <|.. MovingDownState
    ElevatorState <|.. DoorsOpenState
    SchedulingStrategy <|.. LookCostStrategy
```

Car ki state machine:

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> MovingUp : target above
    Idle --> MovingDown : target below
    Idle --> DoorsOpen : target at this floor
    MovingUp --> DoorsOpen : should stop here
    MovingDown --> DoorsOpen : should stop here
    MovingUp --> MovingDown : nothing above, something below
    MovingDown --> MovingUp : nothing below, something above
    DoorsOpen --> MovingUp : continue sweep
    DoorsOpen --> MovingDown : continue sweep
    DoorsOpen --> Idle : no targets
    MovingUp --> Idle : no targets
    MovingDown --> Idle : no targets
```

## Design decisions and patterns

### State pattern: car ka behaviour uski halat se

Bina State ke, `Elevator.tick()` aisa dikhta hai:

```java nocheck
void tick() {
    if (doorsOpen) { doorsOpen = false; if (direction == UP && hasAbove()) ... else if ... }
    else if (direction == IDLE) { if (hasStopAt(floor)) ... else if (nearest > floor) ... }
    else if (direction == UP) { if (!hasAbove()) { if (hasBelow()) { direction = DOWN; ... } } ... }
    else if (direction == DOWN) { ... mirror of UP ... }
}
```

Har naya mode (maintenance, fire emergency, door hold) is method mein ek aur `if` jodta hai, aur flags (`doorsOpen`, `direction`, `inMaintenance`) ke galat combinations possible hain (darwaza khula aur MOVING_UP?). [State pattern](#/topic/lld-09) mein har halat ek class hai jiska `tick(car)` sirf apna kaam karta hai aur **agla state return karta hai**. `Elevator.tick()` bas ek line: `state = state.tick(this)`.

Design ke chhote faisle:

- **States stateless singletons hain** (`IdleState.INSTANCE`), kyunki saara data car mein hai. Sirf `DoorsOpenState` ek record hai jisme `heading` hai: darwaza band hone ke baad kis direction mein chalna hai, ye yaad rakhna padta hai (LOOK ki direction memory).
- **Transitions state ke andar**: "kuch upar nahi bacha toh neeche mudo" `MovingUpState` jaanta hai. Car sirf helpers deti hai (`hasTargetsAbove`, `shouldStop`, `openDoors`).
- Ek state doosre state ka `tick` delegate kar sakta hai (Idle → "target upar hai" → `MovingUpState.INSTANCE.tick(car)`), taaki direction badalne wala tick bhi ek floor chale aur ek tick barbaad na ho.

### Strategy: scheduling

"Kaunsi car jaaye" business ke saath badalta hai: nearest car, LOOK cost, zoning, energy saving, peak-hour (subah lobby se upar zyada). Isliye `SchedulingStrategy.choose(cars, call)` interface ([lld-09](#/topic/lld-09)). Humari `LookCostStrategy` ka cost = "car ko kitne floors chalna padega is call tak pahunchne mein":

| Car ki halat | Cost |
|---|---|
| Idle | `abs(carFloor - callFloor)` |
| Darwaza khula, usi floor pe | 0 |
| Usi direction mein ja rahi hai aur call aage hai (on the way) | `abs(callFloor - carFloor)` |
| Baaki sab (ulti direction, ya call peeche chhoot gaya) | current sweep ka end tak + wahan se call tak |

Ye sirf hall calls ke liye hai. Cab call ka car fixed hai.

### Requests as objects, single-writer simulation

Button press ek `Request` record ban ke `ConcurrentLinkedQueue` (inbox) mein jaata hai. Cars ko button threads kabhi nahi chhoote; sirf `tick()` (ek thread, `synchronized`) inbox drain karta hai, assign karta hai, aur cars chalata hai. Ye "single-writer" design hai: cars ka saara mutable state (`TreeSet`s, floor, state) bina locks ke ek hi thread se badalta hai. Request ko object banana [Command](#/topic/lld-10) jaisa idea hai: action ko data bana ke queue karo, baad mein execute.

`Request` ek **sealed interface** hai (`permits HallCall, CabCall`), toh `tick` ka `switch` exhaustive hai: naya request type jodo aur compiler batayega kahan handle karna hai ([java-14](#/topic/java-14) aas-paas modern Java features).

### Jo humne jaan-boojh ke nahi kiya

- **Har car ka apna thread** jo `sleep(1000)` karke chale: realistic lagta hai, par output non-deterministic, test karna mushkil, aur cars aur controller ke beech locking ka jhanjhat. Tick model se same behaviour, zero threads.
- **`Elevator` ki subclasses** (`ExpressElevator`, `ServiceElevator`): jab tak behaviour sach mein alag nahi, config (floors served, capacity) kaafi hai.
- **Singleton controller**: building mein ek controller hota hai, par wo wiring ka faisla hai. Tests mein hum do controllers banate hain (demo mein bhi).
- **Observer for every floor display**: display boards good-to-have hain. `tick()` events return karta hai; display usi list ko sun sakta hai.

### SOLID notes

- **SRP**: car apna movement jaanti hai, strategy assignment, controller request intake + orchestration, driver printing.
- **OCP**: nayi scheduling = nayi `SchedulingStrategy`; naya mode (maintenance) = nayi `ElevatorState` + ek transition.
- **DIP**: controller `SchedulingStrategy` interface pe depend karta hai, `Main` concrete inject karta hai.

## Java code

Poora solution ek file mein. Floors 0..9 (concurrency demo mein 0..19). `Main` ka har section ek scenario hai.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== enums, value objects, exceptions ==========
enum Direction { UP, DOWN, IDLE }

sealed interface Request permits HallCall, CabCall {}             // a button press, queued for the tick thread

record HallCall(int floor, Direction direction) implements Request {   // button outside the lift
    HallCall {
        if (direction == Direction.IDLE) throw new IllegalArgumentException("hall call needs UP or DOWN");
    }
}

record CabCall(int carId, int floor) implements Request {}         // button inside a car

class ElevatorException extends RuntimeException {
    ElevatorException(String message) { super(message); }
}

// ========== State pattern: what a car does on each tick ==========
interface ElevatorState {
    Direction direction();
    ElevatorState tick(Elevator car);                              // returns the state for the next tick
}

final class IdleState implements ElevatorState {
    static final IdleState INSTANCE = new IdleState();
    public Direction direction() { return Direction.IDLE; }

    public ElevatorState tick(Elevator car) {
        if (car.hasStopAt(car.floor())) return car.openDoors(Direction.IDLE);
        if (!car.hasTargets()) return this;
        // LOOK: start towards the nearest target
        int nearest = car.nearestTarget();
        return nearest > car.floor() ? MovingUpState.INSTANCE.tick(car) : MovingDownState.INSTANCE.tick(car);
    }
}

final class MovingUpState implements ElevatorState {
    static final MovingUpState INSTANCE = new MovingUpState();
    public Direction direction() { return Direction.UP; }

    public ElevatorState tick(Elevator car) {
        if (!car.hasTargetsAbove()) {                               // nothing ahead: reverse or rest
            return car.hasTargetsBelow() ? MovingDownState.INSTANCE.tick(car) : IdleState.INSTANCE;
        }
        car.moveBy(+1);
        return car.shouldStop(Direction.UP) ? car.openDoors(Direction.UP) : this;
    }
}

final class MovingDownState implements ElevatorState {
    static final MovingDownState INSTANCE = new MovingDownState();
    public Direction direction() { return Direction.DOWN; }

    public ElevatorState tick(Elevator car) {
        if (!car.hasTargetsBelow()) {
            return car.hasTargetsAbove() ? MovingUpState.INSTANCE.tick(car) : IdleState.INSTANCE;
        }
        car.moveBy(-1);
        return car.shouldStop(Direction.DOWN) ? car.openDoors(Direction.DOWN) : this;
    }
}

// Doors stay open for one tick, then the car continues its sweep (LOOK keeps the direction if it can).
record DoorsOpenState(Direction heading) implements ElevatorState {
    public Direction direction() { return heading; }

    public ElevatorState tick(Elevator car) {
        if (car.hasStopAt(car.floor())) return car.openDoors(heading);   // someone pressed this floor meanwhile
        if (heading != Direction.DOWN && car.hasTargetsAbove()) return MovingUpState.INSTANCE;
        if (heading != Direction.UP && car.hasTargetsBelow()) return MovingDownState.INSTANCE;
        if (car.hasTargetsAbove()) return MovingUpState.INSTANCE;
        if (car.hasTargetsBelow()) return MovingDownState.INSTANCE;
        return IdleState.INSTANCE;
    }
}

// ========== entity: one car. Only the controller's tick thread touches it. ==========
final class Elevator {
    private final int id;
    private int floor;
    private ElevatorState state = IdleState.INSTANCE;
    private final TreeSet<Integer> cabStops = new TreeSet<>();
    private final TreeSet<Integer> upCalls = new TreeSet<>();
    private final TreeSet<Integer> downCalls = new TreeSet<>();
    private final List<String> events = new ArrayList<>();
    private final List<HallCall> served = new ArrayList<>();

    Elevator(int id, int startFloor) { this.id = id; this.floor = startFloor; }

    int id() { return id; }
    int floor() { return floor; }
    Direction direction() { return state.direction(); }
    boolean isIdle() { return state == IdleState.INSTANCE && !hasTargets(); }
    boolean doorsOpen() { return state instanceof DoorsOpenState; }

    void addCabStop(int f) { cabStops.add(f); }
    void assignHallCall(HallCall c) { (c.direction() == Direction.UP ? upCalls : downCalls).add(c.floor()); }

    void tick() { state = state.tick(this); }

    // ----- helpers used by the states -----
    void moveBy(int delta) { floor += delta; }

    boolean hasTargets() { return !cabStops.isEmpty() || !upCalls.isEmpty() || !downCalls.isEmpty(); }
    boolean hasStopAt(int f) { return cabStops.contains(f) || upCalls.contains(f) || downCalls.contains(f); }
    boolean hasTargetsAbove() { return above(cabStops) || above(upCalls) || above(downCalls); }
    boolean hasTargetsBelow() { return below(cabStops) || below(upCalls) || below(downCalls); }
    private boolean above(TreeSet<Integer> s) { return s.higher(floor) != null; }
    private boolean below(TreeSet<Integer> s) { return s.lower(floor) != null; }

    int nearestTarget() {
        int best = -1;
        for (TreeSet<Integer> s : List.of(cabStops, upCalls, downCalls))
            for (int f : s) if (best < 0 || Math.abs(f - floor) < Math.abs(best - floor)
                    || (Math.abs(f - floor) == Math.abs(best - floor) && f < best)) best = f;
        return best;
    }

    // Farthest target in the current sweep direction (used by the scheduler's cost function).
    int sweepEnd(Direction d) {
        int end = floor;
        for (TreeSet<Integer> s : List.of(cabStops, upCalls, downCalls)) {
            if (s.isEmpty()) continue;
            end = d == Direction.UP ? Math.max(end, s.last()) : Math.min(end, s.first());
        }
        return end;
    }

    // Moving UP: stop for riders (cab), for people going up, or for a DOWN call at the top of the sweep.
    boolean shouldStop(Direction d) {
        if (cabStops.contains(floor)) return true;
        if (d == Direction.UP) return upCalls.contains(floor) || (downCalls.contains(floor) && !hasTargetsAbove());
        return downCalls.contains(floor) || (upCalls.contains(floor) && !hasTargetsBelow());
    }

    ElevatorState openDoors(Direction heading) {
        boolean wasCab = cabStops.remove(floor);
        Direction servedDir = heading;
        if (heading == Direction.IDLE) servedDir = upCalls.contains(floor) ? Direction.UP : Direction.DOWN;
        else if (heading == Direction.UP && !upCalls.contains(floor) && downCalls.contains(floor)) servedDir = Direction.DOWN;
        else if (heading == Direction.DOWN && !downCalls.contains(floor) && upCalls.contains(floor)) servedDir = Direction.UP;
        boolean wasHall = (servedDir == Direction.UP ? upCalls : downCalls).remove(floor);
        if (wasHall) served.add(new HallCall(floor, servedDir));
        events.add("car-" + id + " doors open at " + floor + (wasHall ? " (hall " + servedDir + ")" : "") + (wasCab ? " (cab)" : ""));
        return new DoorsOpenState(servedDir);
    }

    List<String> drainEvents() { List<String> e = List.copyOf(events); events.clear(); return e; }
    List<HallCall> drainServed() { List<HallCall> s = List.copyOf(served); served.clear(); return s; }

    @Override public String toString() {
        String name = state instanceof DoorsOpenState ? "DOORS_OPEN" : state.direction().name();
        return "car-" + id + "@" + floor + " " + name + " stops" + cabStops + " up" + upCalls + " down" + downCalls;
    }
}

// ========== Strategy: which car gets a hall call ==========
interface SchedulingStrategy {
    Elevator choose(List<Elevator> cars, HallCall call);
}

final class LookCostStrategy implements SchedulingStrategy {
    public Elevator choose(List<Elevator> cars, HallCall call) {
        Elevator best = null;
        int bestCost = Integer.MAX_VALUE;
        for (Elevator car : cars) {                                 // ties go to the lower car id
            int c = cost(car, call);
            if (c < bestCost) { best = car; bestCost = c; }
        }
        return best;
    }

    // Floors the car must travel before it can serve the call.
    static int cost(Elevator car, HallCall call) {
        int here = car.floor(), f = call.floor();
        Direction d = car.direction();
        if (d == Direction.IDLE) return Math.abs(here - f);
        if (f == here && car.doorsOpen()) return 0;                 // doors are open right here
        boolean onTheWay = d == call.direction() && (d == Direction.UP ? f > here : f < here);
        if (onTheWay) return Math.abs(f - here);
        int end = car.sweepEnd(d);                                  // finish this sweep, then come back
        return Math.abs(end - here) + Math.abs(end - f);
    }
}

// ========== controller: thread-safe entry point, single simulation thread ==========
final class ElevatorController {
    private final int minFloor, maxFloor;
    private final List<Elevator> cars;
    private final SchedulingStrategy strategy;
    private final Queue<Request> inbox = new ConcurrentLinkedQueue<>();     // any thread may add
    private final Set<HallCall> pendingHallCalls = ConcurrentHashMap.newKeySet();
    private final AtomicLong servedHallCalls = new AtomicLong();
    private long now;                                                        // guarded by this

    ElevatorController(int minFloor, int maxFloor, List<Elevator> cars, SchedulingStrategy strategy) {
        this.minFloor = minFloor; this.maxFloor = maxFloor;
        this.cars = List.copyOf(cars); this.strategy = strategy;
    }

    // Called from many threads (floor panels). Returns false if the same call is already pending.
    boolean pressHallButton(int floor, Direction dir) {
        checkFloor(floor);
        if (floor == maxFloor && dir == Direction.UP || floor == minFloor && dir == Direction.DOWN)
            throw new ElevatorException("no " + dir + " button on floor " + floor);
        HallCall call = new HallCall(floor, dir);
        if (!pendingHallCalls.add(call)) return false;                     // atomic de-duplication
        inbox.add(call);
        return true;
    }

    // Called from many threads (cab panels).
    void pressCabButton(int carId, int floor) {
        checkFloor(floor);
        if (carId < 1 || carId > cars.size()) throw new ElevatorException("no car " + carId);
        inbox.add(new CabCall(carId, floor));
    }

    // One simulation step. Only one thread runs it at a time; cars are never touched outside it.
    synchronized List<String> tick() {
        now++;
        for (Request req; (req = inbox.poll()) != null; ) {
            switch (req) {
                case CabCall c -> cars.get(c.carId() - 1).addCabStop(c.floor());
                case HallCall h -> strategy.choose(cars, h).assignHallCall(h);
            }
        }
        List<String> log = new ArrayList<>();
        for (Elevator car : cars) {
            car.tick();
            for (String e : car.drainEvents()) log.add("t" + now + " " + e);
            for (HallCall h : car.drainServed()) {
                pendingHallCalls.remove(h);                                  // the button light goes off
                servedHallCalls.incrementAndGet();
            }
        }
        return log;
    }

    synchronized List<String> status() { return cars.stream().map(Elevator::toString).toList(); }

    synchronized boolean allIdle() { return inbox.isEmpty() && cars.stream().allMatch(Elevator::isIdle); }

    int pendingHallCalls() { return pendingHallCalls.size(); }
    long servedHallCalls() { return servedHallCalls.get(); }

    private void checkFloor(int f) {
        if (f < minFloor || f > maxFloor) throw new ElevatorException("floor " + f + " out of range " + minFloor + ".." + maxFloor);
    }
}

// ========== driver ==========
class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("-- one car, LOOK order: finish the up-sweep, serve the DOWN call on the way back");
        ElevatorController solo = new ElevatorController(0, 9, List.of(new Elevator(1, 0)), new LookCostStrategy());
        solo.pressCabButton(1, 8);
        solo.pressHallButton(4, Direction.DOWN);
        solo.pressHallButton(6, Direction.UP);
        solo.pressHallButton(2, Direction.UP);
        run(solo, 16);

        System.out.println("-- two cars: each hall call goes to the car with the lowest cost");
        ElevatorController ctl = new ElevatorController(0, 9,
                List.of(new Elevator(1, 0), new Elevator(2, 9)), new LookCostStrategy());
        ctl.pressHallButton(3, Direction.UP);       // car-1 at 0 is 3 away, car-2 at 9 is 6 away
        ctl.pressHallButton(8, Direction.DOWN);     // car-2 is 1 away
        run(ctl, 4);
        ctl.pressCabButton(1, 7);                   // rider in car-1 wants 7
        ctl.pressCabButton(2, 1);                   // rider in car-2 wants 1
        run(ctl, 1);
        ctl.pressHallButton(5, Direction.DOWN);     // car-2 is already heading down past 5
        ctl.pressHallButton(6, Direction.UP);       // car-1 is already heading up past 6
        run(ctl, 14);
        ctl.status().forEach(s -> System.out.println("  " + s));

        System.out.println("-- edge cases");
        System.out.println("same button twice: " + ctl.pressHallButton(4, Direction.UP) + ", " + ctl.pressHallButton(4, Direction.UP));
        attempt(() -> ctl.pressHallButton(12, Direction.UP));
        attempt(() -> ctl.pressHallButton(9, Direction.UP));
        attempt(() -> ctl.pressCabButton(3, 2));
        attempt(() -> new HallCall(2, Direction.IDLE));
        run(ctl, 6);

        System.out.println("-- concurrency: 8 panels press 400 buttons at once");
        concurrencyDemo();
    }

    static void concurrencyDemo() throws Exception {
        ElevatorController ctl = new ElevatorController(0, 19,
                List.of(new Elevator(1, 0), new Elevator(2, 10), new Elevator(3, 19)), new LookCostStrategy());
        AtomicInteger accepted = new AtomicInteger(), ignored = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                Random rnd = new Random(42 + t);                          // fixed seeds: same presses every run
                pool.submit(() -> {
                    start.await();
                    for (int i = 0; i < 50; i++) {
                        int floor = 1 + rnd.nextInt(18);                  // floors 1..18 have both buttons
                        Direction dir = rnd.nextBoolean() ? Direction.UP : Direction.DOWN;
                        if (ctl.pressHallButton(floor, dir)) accepted.incrementAndGet();
                        else ignored.incrementAndGet();
                    }
                    return null;
                });
            }
            start.countDown();
        }
        System.out.println("presses: " + (accepted.get() + ignored.get()) + ", new hall calls: " + accepted.get()
                + ", duplicates ignored: " + ignored.get() + ", pending: " + ctl.pendingHallCalls());
        int ticks = 0;
        while (!ctl.allIdle() && ticks < 1_000) { ctl.tick(); ticks++; }
        System.out.println("after the simulation: served " + ctl.servedHallCalls() + ", pending " + ctl.pendingHallCalls()
                + ", all cars idle: " + ctl.allIdle());
    }

    static void run(ElevatorController ctl, int ticks) {
        for (int i = 0; i < ticks; i++) ctl.tick().forEach(e -> System.out.println("  " + e));
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (ElevatorException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- one car, LOOK order: finish the up-sweep, serve the DOWN call on the way back
  t2 car-1 doors open at 2 (hall UP)
  t7 car-1 doors open at 6 (hall UP)
  t10 car-1 doors open at 8 (cab)
  t15 car-1 doors open at 4 (hall DOWN)
-- two cars: each hall call goes to the car with the lowest cost
  t1 car-2 doors open at 8 (hall DOWN)
  t3 car-1 doors open at 3 (hall UP)
  t7 car-1 doors open at 6 (hall UP)
  t7 car-2 doors open at 5 (hall DOWN)
  t9 car-1 doors open at 7 (cab)
  t12 car-2 doors open at 1 (cab)
  car-1@7 IDLE stops[] up[] down[]
  car-2@1 IDLE stops[] up[] down[]
-- edge cases
same button twice: true, false
rejected: floor 12 out of range 0..9
rejected: no UP button on floor 9
rejected: no car 3
rejected: hall call needs UP or DOWN
  t22 car-1 doors open at 4 (hall UP)
-- concurrency: 8 panels press 400 buttons at once
presses: 400, new hall calls: 36, duplicates ignored: 364, pending: 36
after the simulation: served 36, pending 0, all cars idle: true
```

Output check karo:

- **One car, LOOK**: car 0 pe hai, cab stop 8, hall calls 2 UP, 6 UP, 4 DOWN. Order: 2 (UP), 6 (UP), 8 (cab), aur phir wapas aate hue 4 (DOWN). t5 pe car floor 4 se guzri par ruki nahi, kyunki wo UP ja rahi thi aur 4 ka call DOWN tha. Har stop ke baad ek tick darwaza khula rehta hai (2 pe t2, chal ke t4 pe 3, t5 pe 4...).
- **Two cars**: 3 UP car-1 ko (3 floors door vs 6), 8 DOWN car-2 ko (1 floor). Jab car-1 upar 7 ki taraf aur car-2 neeche 1 ki taraf ja rahi thi, toh 5 DOWN car-2 ko mila (cost 2, wo already neeche aa rahi thi) aur 6 UP car-1 ko (cost 2). Dono t7 pe ek saath serve hue.
- **Edge cases**: same button do baar → doosra `false`. Range ke bahar floor, top floor ka UP button, unknown car, `IDLE` direction ka hall call: sab reject. Phir 4 UP ke liye dono cars ka cost 3 tha (car-1 at 7, car-2 at 1), tie → car-1.
- **Concurrency**: 8 threads ne 400 presses kiye, sirf 36 alag (floor, direction) combinations bane, baaki 364 duplicates "light already on" ki tarah ignore hue. Simulation ke baad saare 36 serve, kuch pending nahi.

## Walkthrough

### Ek hall call ki zindagi

```mermaid
sequenceDiagram
    participant P as Floor panel thread
    participant C as ElevatorController
    participant S as LookCostStrategy
    participant E as Elevator car-2
    P->>C: pressHallButton(5, DOWN)
    C->>C: pending.add(5 DOWN) returns true, inbox.add
    Note over C: later, on the tick thread
    C->>C: tick(): inbox.poll()
    C->>S: choose(cars, 5 DOWN)
    S-->>C: car-2 (cost 2)
    C->>E: assignHallCall(5 DOWN)
    C->>E: tick() until it reaches 5
    E-->>C: served 5 DOWN, event doors open at 5
    C->>C: pending.remove(5 DOWN)
```

1. **Press (kisi bhi thread se)**: `pressHallButton` floor aur button validate karta hai, phir `pendingHallCalls.add(call)`. Concurrent set ka `add` atomic hai: agar call pehle se pending hai (light jal rahi hai) toh `false`, koi naya request nahi. Naya hai toh inbox mein.
2. **Tick: drain**: `tick()` inbox se saare requests nikalta hai. Cab call seedha car ke `cabStops` mein. Hall call strategy ko jaata hai, aur chuni hui car ke `upCalls` ya `downCalls` mein.
3. **Tick: move**: har car ka `state.tick(car)`. Moving state ek floor chalta hai, phir `shouldStop` poochta hai. Rukna hai toh `openDoors` us floor ke matching stops hatata hai, served hall call record karta hai, event likhta hai, aur `DoorsOpenState(heading)` return karta hai.
4. **Tick: bookkeeping**: controller har car ke events aur served calls collect karta hai, served calls `pendingHallCalls` se hatata hai (button ki light bujh gayi), aur events list return karta hai.
5. **Driver** events print karta hai. Controller khud kuch print nahi karta.

### `shouldStop` ka logic (LOOK ka dil)

UP ja rahi car floor `f` pe rukegi agar:

- kisi rider ne `f` dabaya hai (cab stop), ya
- `f` pe kisi ne UP dabaya hai (wo saath chalega), ya
- `f` pe DOWN dabaya hai **aur** upar koi target nahi bacha (car yahin se palategi, toh DOWN wale ko utha lo).

DOWN ke liye mirror. Isi teesre rule ki wajah se LOOK building ke top tak nahi jaata (SCAN jaata hai): sweep sabse door wale target pe khatam hota hai.

### `openDoors` mein kaunsa hall call serve hua

Car UP heading ke saath rukti hai toh woh UP call serve karti hai. Par agar `f` pe sirf DOWN call hai (sweep ka end), toh served direction DOWN ho jaati hai, aur `DoorsOpenState(DOWN)` banta hai: darwaza band hone ke baad car neeche chalegi. Idle car rukti hai toh jo call wahan hai (UP pehle). Isse ek floor pe UP aur DOWN dono pending hon toh car sirf apni direction wala utha ti hai; doosra baad mein.

### Har class kyun hai

- `Elevator` ke paas saara per-car data hai (Information Expert, [lld-01](#/topic/lld-01)). Teen `TreeSet` isliye ki "is floor se upar koi target?" = `higher(floor) != null`, O(log n), aur iteration sorted (deterministic).
- States alag classes hain taaki har halat ka logic 5–10 lines mein padha ja sake.
- `ElevatorController` buttons (many threads) aur cars (one thread) ke beech ka boundary hai. Concurrency ka saara jhanjhat yahin hai, cars aur states simple single-threaded code hain.
- `LookCostStrategy.cost` static aur pure hai: unit test likhna aasaan (car banao, state set karo, cost assert karo).

## Concurrency

### Shared state kahan hai

| State | Kaun likhta hai | Kaise safe hai |
|---|---|---|
| `inbox` | Button threads (add), tick thread (poll) | `ConcurrentLinkedQueue`, lock-free |
| `pendingHallCalls` | Button threads (add), tick thread (remove) | `ConcurrentHashMap.newKeySet()`, atomic add/remove |
| Cars (floor, stops, state) | Sirf tick thread | Single writer; `tick`, `status`, `allIdle` `synchronized` taaki reads consistent hon |
| `servedHallCalls` counter | Tick thread, padhta koi bhi | `AtomicLong` |

### Race 1: same button, do log ek saath

Naive: `if (!pending.contains(call)) { pending.add(call); queue.add(call); }`. Do threads dono `contains` pe `false` dekhte hain, do requests bante hain, do cars ek hi floor pe pahunchti hain. Fix: `Set.add` ki return value hi check hai: concurrent set mein `add` atomic, sirf ek thread ko `true`. Demo mein 400 presses se exactly 36 requests bane, har run mein.

### Race 2: button press aur car ka movement ek saath

Agar button thread seedha `car.upCalls.add(5)` karta (car ka `TreeSet` thread-safe nahi), aur usi waqt tick thread `upCalls.higher(floor)` padh raha hota, toh `TreeSet` corrupt ho sakta hai ya stale data. Fix: button threads cars ko chhoote hi nahi. Request inbox mein jaati hai, aur tick thread usse apne time pe apply karta hai. Ye **single-writer principle** hai: jo state ek hi thread badalta hai, use lock ki zaroorat nahi.

### Race 3: tick thread ke saath status padhna

Admin dashboard thread `status()` padhe jab tick chal raha ho, toh adha-update hua car (floor badal gaya, stop abhi hata nahi) dikh sakta hai, aur `TreeSet` ka iteration `ConcurrentModificationException` de sakta hai. Fix: `status()` aur `tick()` dono `synchronized` (same monitor). Status ek consistent snapshot dikhata hai.

### Kyun nahi "har car ek thread"?

| Model | Pros | Cons |
|---|---|---|
| Har car ka thread + `sleep` | Real lift jaisa lagta hai | Non-deterministic, har car aur controller ke beech locks, test ke liye real time wait |
| Ek tick thread, cars plain objects (humara) | Deterministic, locks sirf boundary pe, test fast | Ek tick mein saari cars sequentially (yahan bilkul theek, kaam chhota hai) |
| Actor per car (har car ka apna inbox) | Cars independent scale | Overkill for interview; assignment ke liye cars ka state padhna message passing se |

Real system mein bhi controller ek loop mein sensors padh ke commands deta hai, isliye tick model real-world se door nahi hai.

### Lock ke andar kya nahi hona chahiye

`tick()` `synchronized` hai, toh uske andar sirf in-memory kaam. Agar events ko display boards pe bhejna ho (network call), toh tick events **return** karta hai aur caller lock ke bahar bheje. Isliye `tick()` `List<String>` lautata hai, print/publish nahi karta.

::: interview
"Tick kaun chalata hai production mein?" Ek `ScheduledExecutorService` jo har 500 ms (ya hardware ke sensor event pe) `controller.tick()` call kare. Button presses web/hardware threads se aate hain. Ye structure wahi hai jo game loops aur trading matching engines use karte hain: inputs queue mein, ek loop state badalta hai, outputs events ke roop mein ([mt-06](#/topic/mt-06), [mt-09](#/topic/mt-09)).
:::

## Extensions the interviewer will ask for

### 1. "Car ko maintenance mode mein daalo"

- Nayi `MaintenanceState`: `tick` kuch nahi karta, `direction()` IDLE.
- `Elevator.setOutOfService()` jo pending hall calls nikal ke wapas controller ko de (re-assign) aur state badle.
- Strategy maintenance cars skip kare: `cars.stream().filter(Elevator::isInService)`.
- Request bhi ek nayi `Request` type ho sakti hai (`MaintenanceCommand(carId, on)`), taaki tick thread hi state badle (single-writer bana rahe).

```java nocheck
record MaintenanceCommand(int carId, boolean on) implements Request {}   // add to the sealed permits list

final class MaintenanceState implements ElevatorState {
    static final MaintenanceState INSTANCE = new MaintenanceState();
    public Direction direction() { return Direction.IDLE; }
    public ElevatorState tick(Elevator car) { return this; }            // parked until an admin turns it back on
}

// in ElevatorController.tick(): the compiler forces this new case because Request is sealed
case MaintenanceCommand m -> {
    Elevator car = cars.get(m.carId() - 1);
    List<HallCall> orphaned = car.enterMaintenance();                  // clears its hall calls
    orphaned.forEach(h -> strategy.choose(inServiceCars(), h).assignHallCall(h));
}
```

### 2. "Zoning: car-1 sirf 0–9, car-2 sirf 10–19"

Nayi `ZonedStrategy` jo pehle call ke floor ke zone ki cars filter kare, phir unke andar `LookCostStrategy` ko delegate kare (strategy ko wrap karna, Decorator-jaisa). Cab calls ke liye bhi validation: zone ke bahar ka cab button reject. Controller aur cars untouched.

```java
import java.util.*;

public class ZoningSketch {
    record Car(int id, int floor, int zoneLow, int zoneHigh) {
        boolean serves(int f) { return f >= zoneLow && f <= zoneHigh; }
    }

    interface Strategy { Optional<Car> choose(List<Car> cars, int floor); }

    static final class Nearest implements Strategy {
        public Optional<Car> choose(List<Car> cars, int floor) {
            return cars.stream().min(Comparator.comparingInt((Car c) -> Math.abs(c.floor() - floor)).thenComparingInt(Car::id));
        }
    }

    // Filters by zone, then lets the wrapped strategy pick among the eligible cars.
    record Zoned(Strategy inner) implements Strategy {
        public Optional<Car> choose(List<Car> cars, int floor) {
            return inner.choose(cars.stream().filter(c -> c.serves(floor)).toList(), floor);
        }
    }

    public static void main(String[] args) {
        List<Car> cars = List.of(new Car(1, 9, 0, 9), new Car(2, 10, 10, 19));
        Strategy s = new Zoned(new Nearest());
        System.out.println(s.choose(cars, 11).map(Car::id).orElse(-1));   // 2
        System.out.println(s.choose(cars, 8).map(Car::id).orElse(-1));    // 1
    }
}
```

### 3. "Capacity: car full ho toh hall calls pe na ruke"

- `Elevator` mein `load` aur `capacity` (load sensor se aata, simulation mein cab calls ke saath +1, stop pe −k).
- `shouldStop`: full car hall calls pe nahi rukti, sirf cab stops pe. Us call ko controller re-assign kare.
- Strategy cost mein full cars ko skip karo ya penalty do.

### 4. "Request re-assignment: assign ke baad koi aur car zyada paas aa gayi"

Har tick pe pending hall calls ka cost dobara nikal ke, agar koi car kaafi sasti ho (threshold ke saath, warna calls ping-pong karengi) toh move karo. Iske liye hall calls car ke andar nahi, controller ke `Map<HallCall, Integer carId>` mein rakhne padenge. Ye bada refactor hai, interviewer ko trade-off batao: zyada optimal, par complex aur "jo car aa rahi thi wo ab nahi aa rahi" wala user experience.

### 5. "Real hardware se jodo / persistence"

`Elevator` ke movement ko ek `Motor`/`DoorActuator` interface ke peeche rakho (Adapter, [lld-07](#/topic/lld-07)): simulation mein fake, production mein hardware driver. Tick ka logic same. Persistence yahan kam important hai (state sensors se dobara padh lo), par audit ke liye events ek log mein append karo.

### 6. "Fire emergency mode"

Nayi `EmergencyState`: saari cars ground floor pe jaayein, darwaza khol ke ruk jaayein, hall calls ignore. Controller ek `EmergencyCommand` request se saari cars ka state badle. State pattern ki wajah se ye ek class + ek transition hai, existing states untouched.

## Common mistakes

- **Direction aur door ke flags se `if-else` jungle**: `if (dir == UP && !doorsOpen && ...)`. State pattern lo, illegal combinations khatam.
- **Har car ka thread + `Thread.sleep`**: demo har run alag, output verify nahi ho sakta, aur locks ka jhanjhat. Tick-based simulation.
- **FCFS scheduling**: requests ko order mein serve karna (3 pe jao, phir 9, phir 4, phir 8). Car ping-pong karti hai. LOOK: ek direction ke saare stops pehle.
- **UP jaati car DOWN call pe ruk jaana**: rider ulti direction mein jaana chahta tha, woh andar aake bhi neeche nahi jaayega. Direction-aware `shouldStop`.
- **Button threads seedha car ka `TreeSet` badal rahe hain**: data race, `ConcurrentModificationException`. Inbox + single writer.
- **Duplicate hall calls**: same floor ka button 10 baar = 10 requests. Concurrent set se dedupe, light bujhne pe hi hatao.
- **Invalid input chupchaap**: floor 12 pe call ko ignore karna ya `ArrayIndexOutOfBounds`. Clear `ElevatorException`.
- **Tie-break random/`HashMap` order se**: demo non-deterministic. Sorted structures aur id-based tie-break.
- **Controller mein `println`**: events return karo, driver print kare.

## Quick recap

- Time ko ticks mein model karo: har `tick()` pe car ek floor chalti hai ya darwaza kholti hai. Deterministic demo + tests.
- State pattern: `Idle`, `MovingUp`, `MovingDown`, `DoorsOpen(heading)`. `state = state.tick(car)`; transitions states ke andar.
- LOOK: current direction mein sabse door target tak, raaste mein same-direction hall calls + cab stops; ulti direction ka call sirf sweep ke end pe.
- Strategy: `SchedulingStrategy.choose` hall call ke liye; cost = car ko kitna chalna padega (idle: distance, on the way: distance, warna sweep end tak + wapas).
- Requests sealed `Request` records, ek `ConcurrentLinkedQueue` inbox mein; sirf tick thread cars badalta hai (single writer).
- Duplicate button presses `ConcurrentHashMap.newKeySet().add()` se dedupe; serve hone pe remove.
- Extensions: maintenance/emergency = nayi state; zoning = wrapping strategy; capacity = `shouldStop` + cost change.

::: card
@q Elevator system mein State pattern kahan aur kyun lagaya?
@a Har car ki halat (Idle, MovingUp, MovingDown, DoorsOpen) ek class hai jiska `tick(car)` sirf us halat ka kaam karta hai aur agla state return karta hai. Isse direction aur door flags ka `if-else` jungle aur illegal combinations (darwaza khula + moving) khatam. Naya mode (maintenance, emergency) = nayi state class, baaki untouched.
:::

::: card
@q LOOK aur SCAN mein kya farak hai?
@a Dono ek direction mein chalte hue raaste ke saare stops serve karte hain, phir palatte hain. SCAN building ke end (top/bottom floor) tak jaata hai chahe wahan koi request na ho. LOOK sirf sabse door wale target tak jaata hai aur wahin palat jaata hai, toh bekaar travel kam. Elevators mein practically LOOK-style hi use hota hai.
:::

::: card
@q UP ja rahi car floor 5 se guzar rahi hai, wahan kisi ne DOWN dabaya hai. Rukegi?
@a Nahi, jab tak 5 sweep ka sabse upar wala target na ho. UP car UP walon aur cab riders ke liye rukti hai. DOWN wala andar aa bhi jaaye toh car pehle upar jaayegi, jo use nahi chahiye. Car upar ke targets khatam karke neeche aate waqt 5 pe rukegi. Agar upar kuch nahi bacha toh 5 pe hi palat ke use utha legi.
:::

::: card
@q Hall call kis car ko milega, ye kaise decide kiya?
@a `SchedulingStrategy` (Strategy pattern). `LookCostStrategy` ka cost = car ko call tak pahunchne ke liye kitne floors chalna padega: idle car ke liye seedha distance, usi direction mein aati car ke liye distance, warna current sweep ke end tak jaake wapas. Sabse kam cost wali car, tie pe chhoti id (deterministic).
:::

::: card
@q Simulation ko deterministic kaise banaya?
@a Real time aur `sleep` ki jagah discrete `tick()`: har tick pe har car ek step. Cars ek fixed order mein tick hoti hain, stops `TreeSet` mein (sorted iteration), tie-break id se, aur koi random ya `HashMap` order nahi. Same inputs → same events, toh demo, unit tests aur debugging teeno aasaan.
:::

::: card
@q Kai threads se buttons dab rahe hain. Controller thread-safe kaise hai?
@a Button threads cars ko chhoote hi nahi. Press ek `Request` record ban ke `ConcurrentLinkedQueue` inbox mein jaata hai. Sirf tick thread (`synchronized tick()`) inbox drain karta hai, assign karta hai aur cars badalta hai. Single-writer: cars ke `TreeSet` bina locks ke safe. `status()` bhi same monitor pe taaki consistent snapshot mile.
:::

::: card
@q Same button 10 log ek saath dabayein toh 10 requests kyun nahi banti?
@a `pendingHallCalls` ek `ConcurrentHashMap.newKeySet()` hai aur `add` atomic hai: sirf pehle thread ko `true` milta hai, wahi inbox mein request daalta hai. Baaki ko `false` (light already on). Jab car us floor pe us direction mein darwaza kholti hai, call set se remove hoti hai, tab naya press naya request banata hai.
:::

::: card
@q `DoorsOpenState` record kyun hai jabki baaki states singletons hain?
@a Baaki states ka saara data car mein hai, toh unka ek shared instance kaafi hai. DoorsOpen ko yaad rakhna hai ki darwaza band hone ke baad kis direction mein chalna hai (`heading`), taaki LOOK ki sweep direction bani rahe. Ye per-stop data hai, isliye ek chhota immutable record.
:::

::: card
@q Request ko sealed interface kyun banaya?
@a `HallCall` aur `CabCall` dono `Request` hain aur ek hi inbox mein jaate hain. Sealed hone se tick ka `switch` pattern matching exhaustive hai: naya request type (`MaintenanceCommand`) jodo toh compiler batata hai kahan handle karna baaki hai. Ye Command jaisa idea hai: action ko data bana ke queue karo, baad mein ek thread execute kare.
:::

::: card
@q Ek car ko maintenance mein daalna ho toh kya badlega?
@a Nayi `MaintenanceState` (tick kuch nahi karta), ek `MaintenanceCommand` request taaki state tick thread hi badle, us car ke pending hall calls nikal ke baaki cars ko re-assign, aur strategy out-of-service cars skip kare. Existing states aur LOOK logic untouched.
:::

::: card
@q Har car ko apna thread kyun nahi diya?
@a Thread + `sleep` model non-deterministic hai, cars aur controller ke beech shared state ke liye locks chahiye, aur test ke liye real time wait. Tick model mein ek loop saari cars ko step karta hai: deterministic, fast, aur locks sirf button-intake boundary pe. Production mein bhi ek scheduled loop yahi karta hai.
:::

::: quiz
@q Ek car floor 0 pe idle hai. Pending: cab stop 8, hall calls 2 UP, 6 UP, 4 DOWN. LOOK ke hisaab se serve order?
@options
- 2, 4, 6, 8
- 2, 6, 8, 4
- 8, 6, 4, 2
- 4, 2, 6, 8
@answer 2
@explain Car UP sweep mein 2 (UP) aur 6 (UP) pe rukti hai, 4 DOWN ko skip karti hai kyunki upar abhi targets hain, 8 pe cab stop. Phir neeche aate hue 4 (DOWN).
:::

::: quiz
@q `Elevator.tick()` mein `if (direction == UP && !doorsOpen) ... else if (doorsOpen && direction == DOWN) ...` jaisi 60 line ki chain hai. Naya "fire emergency" mode jodna hai. Sabse saaf refactor?
@options
- Ek aur `boolean emergency` flag aur har branch mein check
- State pattern: har halat ek `ElevatorState` class, `state = state.tick(this)`, aur `EmergencyState` nayi class
- `tick()` ko `synchronized` bana do
- Har car ki subclass: `EmergencyElevator`
@answer 2
@explain Behaviour halat pe depend karta hai aur naye modes aate rehte hain: State pattern ka classic case. Flags badhane se illegal combinations aur jungle badhta hai; subclass se runtime pe mode nahi badal sakte.
:::

::: quiz
@q Car-1 floor 4 pe UP ja rahi hai, uska sweep 7 pe khatam hoga. Car-2 floor 7 pe DOWN ja rahi hai, sweep end 1. Naya hall call: 5 DOWN. `LookCostStrategy` ke hisaab se cost?
@options
- Car-1: 1, car-2: 2
- Car-1: 5, car-2: 2
- Car-1: 3, car-2: 6
- Dono ka 0
@answer 2
@explain Car-1 ulti direction mein hai: 4 → 7 (3) phir 7 → 5 (2) = 5. Car-2 usi direction mein aur 5 uske aage hai: 7 → 5 = 2. Call car-2 ko milega.
:::

::: quiz
@q Button threads seedha `car.upCalls.add(floor)` karte hain jabki tick thread `upCalls.higher(floor)` padh raha hai (`upCalls` ek `TreeSet` hai). Kya risk hai?
@options
- Koi risk nahi, `TreeSet` sorted hai
- Data race: `TreeSet` thread-safe nahi, corrupt structure ya `ConcurrentModificationException` ho sakta hai. Requests ko queue karo aur sirf tick thread cars badle
- Sirf performance kam hogi
- Compile error aayega
@answer 2
@explain `TreeSet` (red-black tree) concurrent writes ke liye nahi bana. Single-writer design: button threads thread-safe inbox mein daalein, tick thread apply kare.
:::

::: quiz
@q `pressHallButton` mein `if (!pending.contains(call)) { pending.add(call); inbox.add(call); }` likha hai (`pending` concurrent set hai). Problem?
@options
- Koi problem nahi, set concurrent hai
- `contains` aur `add` alag steps hain; do threads dono `false` dekh ke duplicate requests bana sakte hain. `if (pending.add(call)) inbox.add(call)` likho
- `inbox.add` block ho jaayega
- Set mein `HallCall` record ka `equals` kaam nahi karta
@answer 2
@explain Check-then-act. Concurrent set ka `add` khud atomic check-and-insert hai aur return value batati hai ki naya tha ya nahi. Record ka `equals`/`hashCode` value-based hai, toh dedupe sahi chalta hai.
:::

::: quiz
@q Elevator simulation ko `Thread.sleep(1000)` wale har-car-thread model ki jagah tick-based kyun banaya?
@options
- Kyunki Java mein `sleep` deprecated hai
- Deterministic output, fast tests, aur shared state sirf ek thread badalta hai, toh locks kam
- Kyunki tick model zyada realistic hai aur real lifts mein threads nahi hote
- Kyunki interview mein threads allowed nahi
@answer 2
@explain Tick model se same inputs pe same events milte hain, demo ek second mein chalta hai, aur cars plain single-threaded objects rehte hain. Concurrency sirf input boundary pe handle hoti hai.
:::

::: quiz
@q Do cars ka cost barabar (3) hai. Code `cars` ko ek `HashSet` mein rakh ke pehli min-cost car chunta hai. Kya dikkat?
@options
- Koi dikkat nahi
- Tie pe kaunsi car chunegi ye `HashSet` ke iteration order pe depend karega, jo id/hash ke saath badal sakta hai; demo/test unpredictable. List + id se tie-break lo
- `HashSet` mein duplicates aa jayenge
- Cost function galat ho jaayega
@answer 2
@explain Determinism ke liye ordered collection aur explicit tie-break chahiye. Humara code `List` pe loop karta hai aur strict `<` se pehli (chhoti id) car rakhta hai.
:::
