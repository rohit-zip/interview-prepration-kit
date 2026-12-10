# SOLID + design patterns cheat sheet

> LLD round mein patterns ke naam ratne se kaam nahi chalta. Interviewer dekhta hai ki **jahan change aane wala hai** wahan tumne interface lagaya ya nahi, aur baaki jagah code simple rakha ya nahi.

## 1. SOLID

| Principle | One line | Smell | Fix | Java / Spring example |
|---|---|---|---|---|
| **S**ingle Responsibility | Ek class, change ki ek hi wajah (ek actor) | `OrderService` validation + pricing + SQL + email sab khud karta hai; 1000-line "Manager" class | Responsibility ke hisaab se todo: `OrderValidator`, `PriceCalculator`, `OrderRepository`, `Notifier` | `@RestController` → `@Service` → `@Repository` layering |
| **O**pen/Closed | Naya behaviour = nayi class; purana, tested code untouched | `switch (type)` / if-else chain jo har naye type pe lambi hoti hai | Interface + ek class per variant (Strategy, registry map, Factory) | Naya `PaymentStrategy` / `Converter` / `HandlerInterceptor` bean add karo, existing code same |
| **L**iskov Substitution | Child parent ki har jagah bina surprise chale: preconditions kadi nahi, postconditions dheeli nahi | Override mein `UnsupportedOperationException`; caller mein `instanceof` checks; `Square extends Rectangle` (`setWidth` height bhi badle) | Hierarchy dobara socho, chhote interfaces, composition | `List.of(1).add(2)` → UOE: JDK `add` ko "optional operation" bolta hai, yahi LSP tension hai |
| **I**nterface Segregation | Client ko un methods pe depend mat karao jo wo use nahi karta | Fat interface; implementers mein empty body / UOE (`Penguin.fly()`) | Role interfaces: `Flyable`, `Swimmable`; jo chahiye wahi implement karo | `Runnable`, `Comparable`, `AutoCloseable` (1 method each); Spring Data `CrudRepository` vs `ListCrudRepository` vs `PagingAndSortingRepository` |
| **D**ependency Inversion | High-level policy abstraction pe depend kare, concrete detail pe nahi | Service ke andar `new MySqlOrderRepository()`; DB ke bina unit test impossible | Interface (high-level side ka) + constructor injection | `OrderService(OrderRepository repo)`; Spring Data runtime pe impl deta hai, test mein in-memory fake / Mockito mock |

- **DIP ≠ DI ≠ IoC.** DIP = principle (abstraction pe tiko). DI = technique (dependency bahar se do). IoC = container object banata hai. Spring IoC container DI karke DIP easy banata hai.
- Memory hook: SRP = todo, OCP = jodo (extend karo), LSP = vaada nibhao, ISP = chhota rakho, DIP = interface pe tiko.
- Over-engineering bhi smell hai: har class ke liye interface + factory mat banao. Abstraction wahan jahan variation **real** hai.

## 2. OOP relationships + UML notation

| Relationship | Meaning | Java shape | UML symbol | Mermaid | Example |
|---|---|---|---|---|---|
| Dependency | Thodi der "uses" | method param / local var / return type, field nahi | dashed line, open arrow `- - ->` | `A ..> B` | `InvoicePrinter ..> Order` |
| Association | Long-term "knows" | field mein reference, dono independent | solid line (arrow = navigation direction) `———>` | `A --> B` | `Loan --> Member` |
| Aggregation | Whole-part, part shared / whole ke baad bhi zinda | field (often a collection), part bahar se aata hai | solid line, **hollow diamond** at the whole `◇———` | `Whole o-- Part` | `Team o-- Player` |
| Composition | Whole-part, strong ownership, same lifecycle | whole part ko khud banata hai, bahar nahi deta | solid line, **filled diamond** at the whole `◆———` | `Whole *-- Part` | `Order *-- OrderLine` |
| Inheritance (generalization) | is-a | `extends` | solid line, **hollow triangle** at parent `———▷` | `Parent <\|-- Child` | `Vehicle <\|-- Car` |
| Realisation | contract implement karna | `implements` | **dashed** line, hollow triangle at interface `- - -▷` | `Iface <\|.. Impl` | `PaymentStrategy <\|.. UpiPayment` |

- Strength order: dependency < association < aggregation < composition. Aggregation aur composition dono association ke special cases hain.
- Composition vs aggregation test: **part kaun banata hai?** Whole khud `new` kare → composition; bahar se aaye → aggregation.
- Class box: `+` public, `-` private, `#` protected, `~` package; `<<interface>>`, `<<abstract>>` (ya italic name); static = underline. Multiplicity line ke siron pe: `1`, `0..1`, `*`, `1..*`.

## 3. The 23 GoF patterns

**LLD** column = LLD track ka chapter jahan pattern depth mein hai (code + machine-coding use). Bridge aur Flyweight [lld-08](#/topic/lld-08) ke "other structural patterns" section mein hain, aur Visitor, Memento, Interpreter [lld-11](#/topic/lld-11) ke "rest of the GoF catalogue" mein: interview ke liye intent + ek example kaafi hai.

### Creational (5): object kaise bane

| Pattern | LLD | Intent | Key idea / participants | JDK / Spring example | Typical machine-coding use |
|---|---|---|---|---|---|
| Singleton | [lld-05](#/topic/lld-05) | Poore app mein ek hi instance + global access | private ctor + static accessor + thread-safe init (section 5) | `Runtime.getRuntime()`; Spring beans singleton scope by default (per container) | `IdGenerator`, config, in-memory registry (prefer a DI'd bean) |
| Factory Method | [lld-05](#/topic/lld-05) | Kaunsi concrete class bane, ye ek method / subclass decide kare | Creator declares `createX()`; subclasses (or a simple factory's `switch`) return the concrete product | `Collection.iterator()` (har collection apna iterator), `NumberFormat.getInstance()`; Spring `FactoryBean#getObject()`, `@Bean` methods | `VehicleFactory.create(type)`, `NotificationSenderFactory`, chess piece creation |
| Abstract Factory | [lld-06](#/topic/lld-06) | Related objects ki poori family, concrete classes bataye bina | Factory interface with several `createX()`; one concrete factory per family, so products always match | `DocumentBuilderFactory`, `TransformerFactory`; JDBC driver's `Connection` → its own `Statement` / `PreparedStatement` | UI theme (Dark: button + checkbox), per-gateway family (client + refund + webhook verifier) |
| Builder | [lld-06](#/topic/lld-06) | Bahut saare optional fields wala object step by step banao | Fluent setters on a builder; `build()` validates and returns an (often immutable) object | `HttpRequest.newBuilder()`, `Thread.ofVirtual().name("w").start(r)`; Spring `UriComponentsBuilder`, `RestClient.builder()` | `Order`, `Pizza`, `SearchQuery` with optional filters |
| Prototype | [lld-06](#/topic/lld-06) | Naya object existing object ko copy karke | `copy()` / copy constructor; shallow vs deep copy dhyan se | `Object.clone()` + `Cloneable`, `ArrayList.clone()` (shallow); Spring `@Scope("prototype")` = new instance per lookup (sirf naam same, cloning nahi) | Game board snapshot for undo / AI search, document templates |

### Structural (7): objects kaise jude

| Pattern | LLD | Intent | Key idea / participants | JDK / Spring example | Typical machine-coding use |
|---|---|---|---|---|---|
| Adapter | [lld-07](#/topic/lld-07) | Ek interface ko client ke expected interface mein convert karo | Target (what client wants), Adaptee (existing / 3rd-party), Adapter implements Target and wraps Adaptee | `Arrays.asList(array)`, `InputStreamReader` (bytes → chars); Spring MVC `HandlerAdapter` | Razorpay / Stripe SDK ko apne `PaymentGateway` interface ke peeche, legacy API wrapper |
| Bridge | [lld-08](#/topic/lld-08) | Abstraction aur implementation alag hierarchies, dono independently badlein | Abstraction holds an Implementor interface (composition instead of M × N subclasses) | JDBC API (`java.sql`) ↔ vendor drivers | `Notification` (Alert, Reminder) × `Channel` (Email, SMS) bina 4 subclasses ke |
| Composite | [lld-08](#/topic/lld-08) | Tree mein single item aur group ko same treat karo | Component interface; Leaf and Composite (holds `List<Component>`) both implement it; operations recurse | AWT `Container extends Component`; Spring `CompositeCacheManager` | File system size (File / Directory), menu + sub-menu, org chart, expression tree |
| Decorator | [lld-07](#/topic/lld-07) | Wrap karke runtime pe behaviour add karo, interface same | Decorator implements the interface and holds one of it; layers stack | `new BufferedInputStream(new FileInputStream(f))`, `Collections.synchronizedList(list)`; Spring `ContentCachingRequestWrapper` | Pizza / coffee toppings pricing, logger + timestamp + level, caching / retry around a service |
| Facade | [lld-08](#/topic/lld-08) | Complex subsystem ke aage ek simple entry point | One class with a few high-level methods that orchestrate many classes | SLF4J ("Simple Logging Facade for Java"); Spring `JdbcTemplate` (hides Connection, Statement, ResultSet, exception mapping) | `BookingFacade.book()` = lock seats + pay + ticket + notify; `ParkingLot.park()` |
| Flyweight | [lld-08](#/topic/lld-08) | Bahut saare chhote objects ka shared state reuse karo, memory bachao | Factory caches shared immutable **intrinsic** state; **extrinsic** state (position etc.) caller pass kare | `Integer.valueOf()` cache (-128..127), String pool / `intern()` | Chess piece types, text editor glyphs, shared `CarModel` data for lakhs of cars |
| Proxy | [lld-07](#/topic/lld-07) | Asli object ke aage stand-in jo access control kare | Same interface as the real subject; adds lazy init, auth, caching, remote call, logging | `java.lang.reflect.Proxy`; Spring AOP proxies (JDK / CGLIB) for `@Transactional`, `@Cacheable`, `@Async`; Hibernate lazy proxies | Caching proxy for a slow service, access-check proxy (admin only), rate-limited client |

### Behavioral (11): objects kaise baat karein, kaam kaise baantein

| Pattern | LLD | Intent | Key idea / participants | JDK / Spring example | Typical machine-coding use |
|---|---|---|---|---|---|
| Chain of Responsibility | [lld-10](#/topic/lld-10) | Request handlers ki chain se guzre; har handler process kare ya aage bheje | Handler with a `next`; client talks only to the first handler | `ClassLoader` parent delegation; Servlet `FilterChain`; Spring Security `SecurityFilterChain` | ATM cash dispense (2000 → 500 → 100), approval levels, validation pipeline |
| Command | [lld-10](#/topic/lld-10) | Request ko object bana do, taaki queue, log, undo ho sake | Command (`execute()` / `undo()`), Receiver does the work, Invoker stores / runs commands | `Runnable` / `Callable` submitted to an `ExecutorService` | Editor undo / redo (two stacks), remote control buttons, scheduler jobs, elevator requests |
| Interpreter | [lld-11](#/topic/lld-11) | Chhoti language ka grammar classes mein, phir evaluate karo | One class per grammar rule; `interpret(context)` over an AST | `java.util.regex.Pattern`; Spring SpEL (`SpelExpressionParser`) | Rule engine (`age > 18 AND city = 'BLR'`), calculator, filter DSL |
| Iterator | [lld-11](#/topic/lld-11) | Andar ka structure dikhaye bina elements ek-ek karke do | `hasNext()` / `next()`; traversal state iterator mein, collection mein nahi | `Iterator` / `Iterable` (for-each), `Spliterator`, `Scanner` | Playlist (shuffle / repeat order), BST iterator, paginated results |
| Mediator | [lld-11](#/topic/lld-11) | Objects seedha aapas mein nahi, ek hub ke through baat karein | Colleagues know only the mediator; coordination logic ek jagah | Spring MVC `DispatcherServlet` coordinates `HandlerMapping`, `HandlerAdapter`, `ViewResolver` | Chat room, airport ATC, elevator dispatcher choosing a lift, auction house |
| Memento | [lld-11](#/topic/lld-11) | State ka snapshot lo, baad mein restore karo, encapsulation tode bina | Originator creates / restores from a Memento; Caretaker keeps history without peeking inside | No clean JDK class; an immutable `record` snapshot does the job | Editor undo by snapshot, game save / checkpoint, form draft |
| Observer | [lld-09](#/topic/lld-09) | Ek ka state badle toh saare subscribers ko khabar | Subject keeps a listener list: `subscribe` / `unsubscribe` / `notify` | `PropertyChangeSupport`, `Flow.Publisher` / `Subscriber`; Spring `ApplicationEventPublisher` + `@EventListener` (`java.util.Observable` deprecated since 9) | Order status → SMS / email / push, stock price alerts, pub-sub queue, display boards |
| State | [lld-09](#/topic/lld-09) | State badle toh behaviour badle, `if (state == ...)` ke bina | Context delegates to its current State object; states trigger transitions | Spring Statemachine (separate project) | Vending machine, ATM, order lifecycle, elevator (idle / up / down), traffic light |
| Strategy | [lld-09](#/topic/lld-09) | Algorithms ki family, runtime pe swap karo | Context holds a Strategy interface; client picks / injects the implementation | `Comparator` in `list.sort(..)`, `ThreadPoolExecutor` `RejectedExecutionHandler` policies; Spring Security `PasswordEncoder` | Payment mode, fare / pricing, spot allocation, Splitwise split type, rate-limit algorithm |
| Template Method | [lld-10](#/topic/lld-10) | Algorithm ka skeleton base class mein fix, kuch steps subclass bhare | `final` template method calls abstract / hook steps | `AbstractList` (you write `get` + `size`), `HttpServlet.service()` → `doGet` / `doPost`; Spring `AbstractApplicationContext.refresh()` hooks | Game turn loop, report export (fetch → format → write), payment flow (validate → debit → notify) |
| Visitor | [lld-11](#/topic/lld-11) | Element classes ko chhue bina naye operations add karo | `accept(visitor)` → `visitor.visit(this)` = double dispatch | `Files.walkFileTree(path, FileVisitor)`, `javax.lang.model` `ElementVisitor`; Spring `BeanDefinitionVisitor` | Tax / discount over item types, export shapes to JSON / XML, AST operations |

::: tip
Modern Java mein Visitor ki zaroorat kam hai: `sealed interface Shape permits Circle, Square` + `switch (shape) { case Circle c -> ...; case Square s -> ...; }`. Naya case bhoole toh compiler error deta hai (exhaustiveness), double dispatch ki ceremony nahi.
:::

## 4. Confusable pairs

| Pair | Common ground | Real difference | Quick test |
|---|---|---|---|
| Strategy vs State | Context delegates to an interface, one class per variant | Strategy: client chooses, strategies ek doosre ko nahi jaante. State: states next state jaante hain aur context ko khud switch karte hain | Object ko kaun badalta hai? Client / config → Strategy. Object khud, events pe → State |
| Factory Method vs Abstract Factory | Dono `new ConcreteX()` chhupate hain | FM: ek product, ek overridable method (inheritance). AF: factory object jo matching products ki poori family banata hai (composition); uske methods aksar factory methods hi hote hain | Ek product ya matching set? |
| Template Method vs Strategy | Algorithm ka kuch hissa vary karna | TM: inheritance, fixed skeleton, compile-time, kuch steps override. Strategy: composition, poora algorithm runtime pe swap | `extends` + override steps → TM. Object inject karo → Strategy |
| Observer vs Mediator | Sender aur receiver decouple | Observer: one-to-many broadcast, subject ko pata nahi observers kya karenge. Mediator: many-to-many ko ek hub mein samet do; hub colleagues ko jaanta hai aur coordination logic rakhta hai | Sirf event broadcast → Observer. Koi decide kare kaun kya karega → Mediator |
| Command vs Strategy | Dono behaviour ko object mein wrap karte hain | Command: **kya** karna hai, ek request (receiver + args) jo queue / log / undo ho sake. Strategy: **kaise** karna hai, ek hi kaam ke interchangeable algorithms | Queue ya undo karna hai? → Command. Same kaam, alag algorithm → Strategy |

**Adapter vs Decorator vs Proxy vs Facade** (sab "wrapper" dikhte hain, intent alag):

| Pattern | Interface given to client | Wraps | Why | Example |
|---|---|---|---|---|
| Adapter | **Different** one (the one client expects) | One object (adaptee) | Make incompatible things fit | `InputStreamReader` |
| Decorator | **Same** | One object of the same type; stackable | Add behaviour | `BufferedReader` |
| Proxy | **Same** | One real subject; often creates / controls it | Control access: lazy, auth, cache, remote, transactions | Spring `@Transactional` proxy |
| Facade | **New, simpler** | A whole subsystem (many objects) | Simplify usage | `JdbcTemplate` |

- Memory hook: `new BufferedReader(new InputStreamReader(System.in))` → andar adapter (bytes → chars), bahar decorator (buffering).
- Decorator vs Proxy: structure same, intent alag. Decorator layers client khud stack karta hai; proxy usually ek hota hai, framework banata hai, client ko pata bhi nahi. Isi liye Spring mein `this.method()` (self-invocation) proxy bypass karta hai aur `@Transactional` nahi lagta.

## 5. Singleton: variants and how they break

| Variant | Lazy? | Thread-safe? | Note |
|---|---|---|---|
| Eager: `static final INSTANCE = new X()` | ✗ | ✓ (class init) | Simplest; fine when creation is cheap |
| Lazy, unsynchronized `if (inst == null) inst = new X()` | ✓ | ✗ | Two threads both see null → two instances |
| `synchronized static getInstance()` | ✓ | ✓ | Lock on every call, even after init |
| Double-checked locking | ✓ | ✓ **only with `volatile`** | Bina `volatile` reordering se doosra thread half-constructed object dekh sakta hai |
| Holder idiom (Bill Pugh) | ✓ | ✓ | No locks; JVM class init guarantees safety. Class-based singleton ka default pick |
| `enum` | on first use of the enum | ✓ | Reflection, serialization, clone sab se safe (Effective Java's pick); can't extend a class |

| Attack | How it breaks | Fix |
|---|---|---|
| Reflection | `getDeclaredConstructor()` + `setAccessible(true)` + `newInstance()` → second object | Ctor mein guard: instance already hai toh throw (eager ke saath reliable). `enum` immune: `newInstance` on an enum → `IllegalArgumentException` |
| Serialization | `ObjectInputStream.readObject()` naya object bana deta hai | `private Object readResolve() { return INSTANCE; }`. `enum` naam se serialize hota hai → same constant |
| Cloning | Class `Cloneable` ho (khud ya parent se) toh `clone()` copy de deta hai | `Cloneable` mat lagao; parent Cloneable ho toh `clone()` override karke `CloneNotSupportedException` throw. `Enum.clone()` final hai aur throw karta hai |
| Multiple class loaders | Same class do loaders se load → do `Class` objects → do instances (enum bhi) | Singleton "per class loader" hai, per JVM nahi; interview mein bas mention karo |

```java
import java.util.concurrent.atomic.AtomicLong;

// Enum singleton: thread-safe, reflection-proof, serialization-proof
enum IdGenerator {
    INSTANCE;
    private final AtomicLong next = new AtomicLong(1);
    long nextId() { return next.getAndIncrement(); }
}

// Holder idiom: lazy + thread-safe without locks (Holder loads on first getInstance call)
final class AppConfig {
    private AppConfig() {}
    private static final class Holder { static final AppConfig INSTANCE = new AppConfig(); }
    static AppConfig getInstance() { return Holder.INSTANCE; }
}
```

```java
import java.io.Serial;
import java.io.Serializable;

// Double-checked locking: volatile is mandatory
final class Registry {
    private static volatile Registry instance;
    private Registry() {}
    static Registry getInstance() {
        Registry r = instance;                       // one volatile read on the fast path
        if (r == null) {
            synchronized (Registry.class) {
                r = instance;
                if (r == null) instance = r = new Registry();
            }
        }
        return r;
    }
}

// Class-based singleton hardened against reflection and deserialization (not Cloneable, so clone is blocked)
final class Settings implements Serializable {
    private static final Settings INSTANCE = new Settings();
    private Settings() {
        if (INSTANCE != null) throw new IllegalStateException("use getInstance()");
    }
    static Settings getInstance() { return INSTANCE; }
    @Serial private Object readResolve() { return INSTANCE; }
}
```

- Spring singleton = **ek instance per bean definition per `ApplicationContext`**, JVM-wide nahi. Hand-rolled singleton ke against points: global mutable state, hidden dependency, mock karna mushkil. Real projects mein singleton bean inject karo.

## 6. Machine-coding round checklist

Usually 90–120 min, laptop pe **chalta hua** code, end mein demo + code review. Working code > perfect design: jo chalta nahi, wo almost reject.

1. **Scope (5–10 min).** Requirements dohraao; must-have vs good-to-have alag karo. Poochho: in-memory chalega? CLI / driver `main` ya REST? Concurrency expected? File ke top pe comment mein likh do.
2. **Entities.** Nouns → classes, verbs → methods. Fixed sets → `enum` (`SpotType`, `BookingStatus`). Paisa `BigDecimal` ya `long` paise, `double` kabhi nahi.
3. **Class diagram (5 min, paper).** Relationships + multiplicity; kaun kisko own karta hai (composition vs aggregation).
4. **Interfaces** sirf un cheezon ke liye jo badal sakti hain: pricing, allocation, notification channel, storage.
5. **In-memory repos.** `TicketRepository` interface + `InMemoryTicketRepository` (`ConcurrentHashMap`). Kal DB aaye toh sirf naya impl.
6. **Services.** Business rules + orchestration yahan; models apne invariants khud sambhalein (tell, don't ask); driver patla.
7. **Patterns where change is likely** (table below). Requirement hint kare tabhi; pattern-stuffing bhi minus point hai.
8. **Exceptions.** Domain exceptions (`SpotNotAvailableException extends RuntimeException`), service boundary pe validation, clear messages, kabhi swallow nahi.
9. **Demo.** `Main` driver: happy path + 2–3 edge cases (lot full, invalid id, double booking). Pehle end-to-end chalao, phir polish.
10. **Thread safety.** Shared mutable state dhoondo. `ConcurrentHashMap` + `computeIfAbsent` / `merge`, `AtomicLong` ids, per-resource lock (per seat / spot) na ki ek global lock, check-then-act ko atomic banao. Bolo ki DB mein ye optimistic locking (version column) / unique constraint banega.

```text
model/       Vehicle, ParkingSpot, Ticket + enums (SpotType, TicketStatus)
repository/  TicketRepository (interface) → InMemoryTicketRepository (ConcurrentHashMap)
strategy/    SpotAllocationStrategy, PricingStrategy
service/     ParkingService (orchestrates, owns locking)
exception/   SpotNotAvailableException, InvalidTicketException
Main         demo driver: happy path + edge cases
```

| If the requirement says... | Think |
|---|---|
| "Multiple payment / pricing / allocation / split types", "easy to add a new X" | Strategy (+ registry map) |
| Behaviour depends on lifecycle status (vending machine, order, elevator, ATM) | State |
| "Notify users / displays / subscribers when X happens" | Observer |
| Object chahiye type (enum / string) ke hisaab se | Factory |
| Many optional params, immutable object | Builder |
| Undo / redo, queue or schedule requests | Command |
| Request passes through ordered checks / handlers (ATM notes, approvals, validations) | Chain of Responsibility |
| Same flow, a few steps differ per type | Template Method |
| Tree / part-whole (folder-file, menu, org chart) | Composite |
| Add-ons on top of a base (toppings, logging, caching) / 3rd-party API with a different interface | Decorator / Adapter |
| Exactly one shared manager / registry | Singleton (better: one Spring bean / one object passed in) |

Strategy registry map: if-else ki jagah, naya type = ek enum constant + ek class (OCP).

```java
import java.math.BigDecimal;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

enum PaymentMode { UPI, CARD, WALLET }

interface PaymentStrategy {
    PaymentMode mode();
    void pay(BigDecimal amount);
}

class UpiPayment implements PaymentStrategy {
    public PaymentMode mode() { return PaymentMode.UPI; }
    public void pay(BigDecimal amount) { System.out.println("Paid " + amount + " via UPI"); }
}

class PaymentService {
    private final Map<PaymentMode, PaymentStrategy> registry = new EnumMap<>(PaymentMode.class);

    PaymentService(List<PaymentStrategy> strategies) {   // Spring injects every PaymentStrategy bean here
        strategies.forEach(s -> registry.put(s.mode(), s));
    }

    void pay(PaymentMode mode, BigDecimal amount) {
        PaymentStrategy s = registry.get(mode);
        if (s == null) throw new IllegalArgumentException("Unsupported payment mode: " + mode);
        s.pay(amount);
    }
}
```

**Common mistakes:** sab kuch `Main` mein / ek god class; getters-setters se logic bahar leak; `instanceof` / type `switch` jahan polymorphism chahiye; magic strings instead of enums; har jagah pattern; concurrency ka sawaal ignore karna; demo bina edge cases ke.
