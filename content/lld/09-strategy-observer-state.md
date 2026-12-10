# Behavioral I: Strategy, Observer, State

Machine-coding round mein interviewer do cheezein dekhta hai: code chalta hai ya nahi, aur jab wo bolta hai "ab ek naya split type / naya notification channel / ek naya status add karo", tab tumhara design kitna kam hilta hai. Is "naya requirement" wale sawaal ka jawab zyada tar teen patterns se aata hai: **Strategy** (algorithm badalna hai), **Observer** (kuch hua, toh kai logon ko batana hai) aur **State** (object ka behaviour uski current halat pe depend karta hai). Parking lot, Splitwise, vending machine, elevator, cab booking: almost har problem mein inmein se kam se kam do zaroor dikhenge.

Teeno ko ek hi order mein dekhenge: intent → wo code jo dard deta hai → structure → runnable Java → JDK/Spring mein kahan milta hai → kab lena, kab nahi → pitfalls → machine-coding mein kahan. [OOP](#/topic/lld-01), [SOLID](#/topic/lld-02) aur [composition](#/topic/lld-03) wali vocabulary yahan seedhe kaam aayegi.

## Behavioral patterns: objects kaam kaise baantte hain

GoF (Gang of Four) ke 23 patterns teen groups mein hain. **Creational** batate hain objects kaise bante hain ([lld-05](#/topic/lld-05), [lld-06](#/topic/lld-06)). **Structural** batate hain objects kaise jude hain ([lld-07](#/topic/lld-07), [lld-08](#/topic/lld-08)). **Behavioral** patterns ka sawaal hai: objects **zimmedari kaise baantte hain aur aapas mein baat kaise karte hain**. Fare ka formula kaun decide karega? Order place hone ki khabar kisko jaayegi, aur kaun bhejega? "Select" dabane pe kya hoga, ye kaun tay karega?

GoF ke 11 behavioral patterns mein se 8 is track mein hain: ye chapter (Strategy, Observer, State), [lld-10](#/topic/lld-10) (Command, Chain of Responsibility, Template Method) aur [lld-11](#/topic/lld-11) (Iterator, Mediator). Teeno ka common funda: **jo cheez badalti hai, use ek alag object mein band karo, aur baaki code us object se ek interface ke through baat kare.**

| Pattern | Kya alag object mein jaata hai | Requirement mein signal |
|---|---|---|
| Strategy | Ek **algorithm** (fare formula, split rule, ranking) | "Alag alag tareeke se calculate hoga, aage aur aayenge" |
| Observer | Ek event pe hone wale **reactions** (email, SMS, analytics) | "Jab X ho, tab A, B, C ko batao" |
| State | Har **halat** ka behaviour (Idle, HasMoney, SoldOut) | "Same action ka result current status pe depend karta hai" |

Ek baat abhi se yaad rakho: Strategy aur State ka class diagram lagbhag ek jaisa dikhta hai (context ke paas ek interface ka reference, kai implementations). Farak **intent** aur **"kaun badalta hai"** ka hai. State wale section ke end mein dono side-by-side.

## Strategy: algorithm ko plug-in banao

### Intent

GoF ki definition: *algorithms ki ek family define karo, har ek ko encapsulate karo, aur unhe interchangeable banao; Strategy algorithm ko us client se independently badalne deta hai jo use use karta hai.* Simple bhasha mein: kaam **kya** hai (expense split karna) ek jagah fixed, kaam **kaise** hoga (equal, exact, percent) plug-in.

### Problem: har naye type pe wahi method khulta hai

Splitwise machine-coding ka favourite hai. Pehla draft aksar aisa banta hai:

```java
import java.util.*;

public class SplitBefore {
    // One method knows every split type, and it grows with each new one
    static Map<String, Long> split(String type, long totalPaise, List<String> users, List<Long> values) {
        Map<String, Long> shares = new LinkedHashMap<>();
        switch (type) {
            case "EQUAL" -> {
                long each = totalPaise / users.size();
                for (String u : users) shares.put(u, each);
                shares.merge(users.get(0), totalPaise % users.size(), Long::sum);   // leftover paise
            }
            case "EXACT" -> {
                long sum = values.stream().mapToLong(Long::longValue).sum();
                if (sum != totalPaise) throw new IllegalArgumentException("exact amounts do not add up");
                for (int i = 0; i < users.size(); i++) shares.put(users.get(i), values.get(i));
            }
            case "PERCENT" -> {
                // validate that they add up to 100, convert to paise, fix rounding... 12 more lines
            }
            // next sprint: "SHARES" (2:1:1), then "ADJUSTMENT", then "BY_ITEM"...
            default -> throw new IllegalArgumentException("unknown split type " + type);
        }
        return shares;
    }

    public static void main(String[] args) {
        System.out.println(split("EQUAL", 100_000, List.of("asha", "ravi", "meera"), List.of()));
        // {asha=33334, ravi=33333, meera=33333}
    }
}
```

Chal toh raha hai, par dekho kya ho raha hai: (1) har naya split type isi method ko kholta hai, aur `EXACT` wala branch galti se toot sakta hai; (2) `"Equal"` jaisa typo compile ho jaata hai; (3) sirf `PERCENT` ki validation test karni hai, phir bhi poora method test karo; (4) method type ke saath badhta hi rehta hai. Ye wahi type-code smell hai jo [lld-01](#/topic/lld-01) mein dekha tha, bas yahan har branch mein ek asli algorithm hai.

### Structure

```mermaid
classDiagram
    class SplitStrategy {
        <<interface>>
        +split(totalPaise, users, inputs) Map
    }
    ExpenseService --> SplitStrategy : picks by SplitType
    SplitStrategy <|.. EqualSplit
    SplitStrategy <|.. ExactSplit
    SplitStrategy <|.. PercentSplit
    SplitStrategy <|.. ShareSplit
```

Teen roles: **Strategy** interface (contract: `split`), **concrete strategies** (har algorithm ek class), aur **context** (`ExpenseService`) jo strategy ko sirf interface se call karta hai. Kaunsi strategy chalegi, ye context ke bahar decide hota hai: client, config ya registry.

### Implementation: Splitwise ke split types

```java
import java.util.*;

public class SplitwiseStrategy {
    enum SplitType { EQUAL, EXACT, PERCENT, SHARES }

    // The strategy: every split algorithm answers one question, "who owes how many paise?"
    interface SplitStrategy {
        Map<String, Long> split(long totalPaise, List<String> users, List<Long> inputs);
    }

    static final class EqualSplit implements SplitStrategy {
        @Override public Map<String, Long> split(long total, List<String> users, List<Long> ignored) {
            return Weights.distribute(total, users, Collections.nCopies(users.size(), 1L));
        }
    }

    static final class ExactSplit implements SplitStrategy {
        @Override public Map<String, Long> split(long total, List<String> users, List<Long> amounts) {
            Weights.requireSameSize(users, amounts);
            long sum = amounts.stream().mapToLong(Long::longValue).sum();
            if (sum != total) throw new IllegalArgumentException("exact amounts add up to " + sum + ", not " + total);
            Map<String, Long> shares = new LinkedHashMap<>();
            for (int i = 0; i < users.size(); i++) shares.put(users.get(i), amounts.get(i));
            return shares;
        }
    }

    static final class PercentSplit implements SplitStrategy {
        @Override public Map<String, Long> split(long total, List<String> users, List<Long> percents) {
            Weights.requireSameSize(users, percents);
            long sum = percents.stream().mapToLong(Long::longValue).sum();
            if (sum != 100) throw new IllegalArgumentException("percentages add up to " + sum + ", not 100");
            return Weights.distribute(total, users, percents);
        }
    }

    static final class ShareSplit implements SplitStrategy {       // added later: one new class, nothing else edited
        @Override public Map<String, Long> split(long total, List<String> users, List<Long> shares) {
            Weights.requireSameSize(users, shares);
            if (shares.stream().anyMatch(s -> s <= 0)) throw new IllegalArgumentException("shares must be positive");
            return Weights.distribute(total, users, shares);
        }
    }

    // Shared helper: split in proportion to weights; leftover paise go one each to the first users
    static final class Weights {
        static Map<String, Long> distribute(long total, List<String> users, List<Long> weights) {
            long weightSum = weights.stream().mapToLong(Long::longValue).sum();
            Map<String, Long> shares = new LinkedHashMap<>();
            long given = 0;
            for (int i = 0; i < users.size(); i++) {
                long share = Math.multiplyExact(total, weights.get(i)) / weightSum;
                shares.put(users.get(i), share);
                given += share;
            }
            for (int i = 0; given < total; i++) {
                if (weights.get(i) > 0) {
                    shares.merge(users.get(i), 1L, Long::sum);
                    given++;
                }
            }
            return shares;
        }

        static void requireSameSize(List<String> users, List<Long> inputs) {
            if (users.size() != inputs.size()) {
                throw new IllegalArgumentException(users.size() + " users but " + inputs.size() + " values");
            }
        }
    }

    // The context: knows the contract, not the algorithms
    static final class ExpenseService {
        private final Map<SplitType, SplitStrategy> strategies;

        ExpenseService(Map<SplitType, SplitStrategy> strategies) {
            this.strategies = new EnumMap<>(strategies);
            for (SplitType t : SplitType.values()) {               // fail at startup, not on the first request
                if (!this.strategies.containsKey(t)) throw new IllegalStateException("no strategy for " + t);
            }
        }

        Map<String, Long> split(SplitType type, long totalPaise, List<String> users, List<Long> inputs) {
            return strategies.get(type).split(totalPaise, users, inputs);   // the one and only "choice"
        }
    }

    public static void main(String[] args) {
        ExpenseService service = new ExpenseService(Map.of(
                SplitType.EQUAL, new EqualSplit(),
                SplitType.EXACT, new ExactSplit(),
                SplitType.PERCENT, new PercentSplit(),
                SplitType.SHARES, new ShareSplit()));
        List<String> trip = List.of("asha", "ravi", "meera");

        System.out.println(service.split(SplitType.EQUAL, 100_000, trip, List.of()));
        System.out.println(service.split(SplitType.EXACT, 100_000, trip, List.of(50_000L, 30_000L, 20_000L)));
        System.out.println(service.split(SplitType.PERCENT, 99_999, trip, List.of(50L, 25L, 25L)));
        System.out.println(service.split(SplitType.SHARES, 100_000, trip, List.of(2L, 1L, 1L)));
        try {
            service.split(SplitType.PERCENT, 100_000, trip, List.of(50L, 30L, 30L));
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

Output:

```text
{asha=33334, ravi=33333, meera=33333}
{asha=50000, ravi=30000, meera=20000}
{asha=50000, ravi=25000, meera=24999}
{asha=50000, ravi=25000, meera=25000}
rejected: percentages add up to 110, not 100
```

Interviewer ye cheezein notice karega:

- **Paise `long` mein**, `double` nahi. Rs 999.99 ko 50/25/25 mein baanto toh 2 paise bachte hain; wo kisi ko dene padenge, warna shares ka total bill se match nahi karega. `distribute` bache hue paise pehle users ko ek-ek karke deta hai.
- Har strategy apni **validation** khud karti hai (exact ka total, percent ka 100). Har rule ab ek chhoti class mein hai jiska alag unit test ban sakta hai.
- `ShareSplit` baad mein aaya: **ek nayi class + registry mein ek entry**. `ExpenseService` aur baaki teen strategies ko kisi ne nahi chhua. Yahi [Open/Closed principle](#/topic/lld-02) hai.
- Common code (`Weights.distribute`) ek helper mein hai. Agar common *flow* ho (validate → compute → round), toh abstract base class + Template Method ([lld-10](#/topic/lld-10)) bhi option hai.
- Constructor mein registry ki **completeness check**: kisi `SplitType` ki strategy missing hai toh app start hi nahi hogi. Production mein pehli request pe `NullPointerException` se ye kahin behtar hai.

### Strategy kaun chunta hai: registry, factory, config

Strategy `switch` ko khatam nahi karti, use **ek jagah** le aati hai. Chunne ke teen common tareeke:

1. **Registry (`Map<Key, Strategy>`)**: request mein type aaya (user ne "PERCENT" chuna), map se strategy nikli. Key enum ho toh `EnumMap`: tez, aur typo compile pe pakda jaata hai. Upar wala code yahi hai.
2. **Factory**: strategy banane mein parameters ya logic lagta hai (`new SurgePricing(1.8)`, "raat 11 ke baad night fare"). Ek factory method ek jagah decide karta hai ([lld-05](#/topic/lld-05)).
3. **Config**: deployment ya tenant ke hisaab se fixed. `parking.fee=mall` property padho, registry se strategy lo. Naam galat ho toh startup pe fail karo, chupchaap default mat lo.

Spring mein registry lagbhag free milti hai. Saari implementations beans hain, aur Spring unhe ek `List` mein inject kar deta hai:

```java nocheck
public interface PaymentStrategy {
    PaymentMode mode();                                     // each bean declares the key it serves
    PaymentResult pay(Order order);
}

@Component
class UpiPayment implements PaymentStrategy {
    public PaymentMode mode() { return PaymentMode.UPI; }
    public PaymentResult pay(Order order) { /* call the PSP */ }
}

@Service
class PaymentService {
    private final Map<PaymentMode, PaymentStrategy> byMode = new EnumMap<>(PaymentMode.class);

    PaymentService(List<PaymentStrategy> all) {             // Spring injects every PaymentStrategy bean
        for (PaymentStrategy s : all) {
            if (byMode.put(s.mode(), s) != null) throw new IllegalStateException("two beans for " + s.mode());
        }
    }

    PaymentResult pay(Order order) {
        PaymentStrategy s = byMode.get(order.mode());
        if (s == null) throw new IllegalArgumentException("unsupported payment mode " + order.mode());
        return s.pay(order);
    }
}
```

Spring `Map<String, PaymentStrategy>` bhi inject kar deta hai, jisme key **bean name** hoti hai (`"upiPayment"`). Chalta hai, par ab bean ka naam (jo class rename pe badal jaata hai) business key ban gaya. `mode()` jaisa explicit method zyada safe hai.

### Lambdas: halki strategies

Jis interface mein ek hi abstract method ho (functional interface), uski strategy ek lambda bhi ho sakti hai. Stateless, ek line ke algorithms ke liye har baar class banana zaroori nahi:

```java
import java.time.Duration;
import java.util.*;

public class LambdaStrategies {
    @FunctionalInterface
    interface FeeStrategy {                                       // one abstract method: a lambda can implement it
        long fee(Duration parked);                                // rupees
    }

    static long hours(Duration d) { return Math.max(1, (d.toMinutes() + 59) / 60); }   // a started hour counts

    // Stateless one-line algorithms: a lambda each, registered by name
    static final Map<String, FeeStrategy> FEES = Map.of(
            "hourly", d -> 40 * hours(d),
            "flat",   d -> 150,
            "mall",   d -> d.toMinutes() <= 120 ? 0 : 30 * (hours(d) - 2));   // first 2 hours free

    static FeeStrategy fromConfig(String name) {                  // config value -> strategy, fail loudly on typos
        FeeStrategy s = FEES.get(name);
        if (s == null) throw new IllegalArgumentException("unknown fee strategy '" + name + "', known: " + new TreeSet<>(FEES.keySet()));
        return s;
    }

    record Driver(String name, double distanceKm, double rating) {}

    public static void main(String[] args) {
        Duration parked = Duration.ofMinutes(200);
        for (String name : List.of("hourly", "flat", "mall")) {
            System.out.println(name + " -> Rs " + fromConfig(name).fee(parked));
        }
        String configured = System.getProperty("parking.fee", "mall");    // e.g. -Dparking.fee=hourly
        System.out.println("this lot uses " + configured + ": Rs " + fromConfig(configured).fee(parked));

        // Comparator is the JDK's own strategy: List.sort is the context, the ranking rule is swappable
        List<Driver> nearby = new ArrayList<>(List.of(
                new Driver("Kiran", 1.2, 4.6), new Driver("Arjun", 0.8, 4.1), new Driver("Sana", 0.8, 4.9)));
        Comparator<Driver> nearestFirst = Comparator.comparingDouble(Driver::distanceKm)
                .thenComparing(Driver::rating, Comparator.reverseOrder());      // tie: better rating first
        Comparator<Driver> bestRatedFirst = Comparator.comparingDouble(Driver::rating).reversed();

        nearby.sort(nearestFirst);
        System.out.println(nearby.stream().map(Driver::name).toList());
        nearby.sort(bestRatedFirst);
        System.out.println(nearby.stream().map(Driver::name).toList());

        try {
            fromConfig("hourlly");
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());
        }
    }
}
```

Output:

```text
hourly -> Rs 160
flat -> Rs 150
mall -> Rs 60
this lot uses mall: Rs 60
[Sana, Arjun, Kiran]
[Sana, Kiran, Arjun]
unknown fee strategy 'hourlly', known: [flat, hourly, mall]
```

`Comparator` JDK ka sabse famous strategy hai: `List.sort`, `TreeMap`, `PriorityQueue` context hain, ordering ka rule bahar se plug hota hai, aur `thenComparing`/`reversed` se strategies **compose** bhi hoti hain. Cab booking mein "nearest driver" se "best rated" pe jaana bas comparator badalna hai.

Lambda kab, class kab? Lambda jab algorithm chhota, stateless aur bina naam ke samajh aa jaaye. **Class** jab logic 5–10 line se lamba ho, apna config ho (`SurgePricing(multiplier)`), alag unit test chahiye, stack trace mein readable naam chahiye (`lambda$static$2` debugging mein kuch nahi batata), ya interface mein ek se zyada methods hon.

### Strategy vs `switch`

Har `switch` ko strategy banana overengineering hai. Seedha test:

| Situation | Kya lo |
|---|---|
| 2–3 stable cases, one-liner logic, sirf ek jagah use (enum → display label) | `switch` |
| Types ka set closed, operations badhte rahenge | sealed + pattern-matching `switch` ([lld-01](#/topic/lld-01)) |
| Algorithms badhte rahenge, har ek mein asli logic/validation, alag tests chahiye | Strategy |
| Runtime pe, config se ya user ke choice se algorithm chunna | Strategy + registry |
| Wahi `switch` kai methods mein repeat ho raha hai | Strategy (ya polymorphism) |

Interview mein aise bolo: "Abhi teen split types hain, par requirement ne kaha aur aayenge, isliye Strategy. Selection ek registry mein hai, toh naya type = nayi class + ek entry, purana code closed." Ye exactly [OCP](#/topic/lld-02) ki bhasha hai.

::: tip
Closed set ke liye enum khud bhi strategy ban sakta hai: `enum SplitType { EQUAL { ... }, EXACT { ... } }` jisme har constant apna `split` method body deta hai. Compiler har constant se abstract method implement karwata hai. Limitation: enum ek file mein band hai, bahar se plug-in ki tarah extend nahi hota.
:::

### JDK aur Spring mein Strategy

- `Comparator` → `List.sort`, `Collections.sort`, `TreeMap`, `PriorityQueue`.
- `RejectedExecutionHandler` → `ThreadPoolExecutor` ka queue full hone pe kya kare: `AbortPolicy` (default), `CallerRunsPolicy`, `DiscardPolicy`, `DiscardOldestPolicy` ([mt-06](#/topic/mt-06)). `ThreadFactory` bhi ek strategy hai.
- `FileFilter` / `FilenameFilter` → `File.listFiles(filter)`.
- Spring: `PlatformTransactionManager` (JPA, JDBC), `TaskExecutor`, `CacheManager`, `PasswordEncoder`. Spring Security ka `DelegatingPasswordEncoder` registry wala pattern hi hai: stored hash ka prefix (`{bcrypt}`, `{pbkdf2}`) dekh ke sahi encoder chunta hai.

### Kab use karein, kab nahi

**Use karo** jab ek kaam ke kai algorithms hon jo badhte rahein, runtime pe chune jaayein, ya alag se test hone chahiye. **Mat karo** jab ek hi algorithm hai aur variation expected nahi ("future mein shayad" kaafi reason nahi), ya variants sirf ek number mein alag hain: `HourlyFee(40)` aur `HourlyFee(50)` ek class ke do objects hain, `FortyRupeeHourly` aur `FiftyRupeeHourly` do classes nahi.

### Pitfalls

1. **Stateful shared strategy**: registry mein strategy ka ek hi object saari requests share karti hain. Usme mutable field (counter, "already used" flag, `SimpleDateFormat`) rakha toh ek customer ka data doosre pe lagega aur threads race karenge (Trap 5). Strategy stateless rakho; per-request data parameters se do.
2. **God parameter**: strategy ko poora `Order` ya `ExpenseService` de diya, "kya pata kya chahiye". Ab strategy context ke internals se bandh gayi. Ek chhota input record do (`FareInput(km, minutes, rideType)`).
3. **Bikhra hua choice**: `if (type == PERCENT) new PercentSplit()` teen jagah likha. Selection sirf registry/factory mein.
4. **Silent default**: unknown key pe chupchaap `EqualSplit` de diya. User ne percent maanga tha, paisa galat bata. Fail fast.

### Machine-coding mein Strategy

| Problem | Strategy interface | Implementations |
|---|---|---|
| [Parking Lot](#/topic/lld-m01) | `PricingStrategy`, `SlotAllocationStrategy` | hourly, flat, weekend; nearest slot, floor-wise |
| [Splitwise](#/topic/lld-m04) | `SplitStrategy` | equal, exact, percent, shares |
| [Cab Booking](#/topic/lld-m14) | `FareStrategy`, `DriverMatchingStrategy` | per km + per minute, surge; nearest, best rated |
| [Elevator](#/topic/lld-m02) | `SchedulingStrategy` | first come first serve, same direction first |
| [LRU Cache](#/topic/lld-m09) | `EvictionPolicy` | LRU, LFU, FIFO |
| [Rate Limiter](#/topic/lld-m12) | `RateLimitAlgorithm` | token bucket, fixed window, sliding window |
| [Snake & Ladder](#/topic/lld-m06) | `DiceStrategy` | normal dice, crooked dice |

## Observer: kuch hua, sabko batao

### Intent

GoF: *objects ke beech one-to-many dependency define karo, taaki jab ek object (subject) ki state badle, uske saare dependents (observers) ko apne aap notify kiya jaaye.* Yaani ek process ke andar ka publish–subscribe. Subject ko sirf itna pata hai ki "koi sun raha hai"; kaun, kitne, aur wo kya karenge, ye nahi.

### Problem: OrderService jo sabko jaanta hai

```java
public class OrderServiceBefore {
    static class EmailService { void sendOrderMail(String id) { System.out.println("email sent for " + id); } }
    static class SmsService   { void sendSms(String id) { throw new IllegalStateException("SMS gateway down"); } }
    static class Analytics    { void track(String id) { System.out.println("analytics for " + id); } }

    static class OrderService {
        private final EmailService email = new EmailService();
        private final SmsService sms = new SmsService();
        private final Analytics analytics = new Analytics();
        // next sprint: loyalty points, warehouse, fraud check... each one is another field and another line below

        void placeOrder(String id) {
            System.out.println("order " + id + " saved");
            email.sendOrderMail(id);
            sms.sendSms(id);                                     // a side job fails...
            analytics.track(id);                                 // ...this never runs...
        }
    }

    public static void main(String[] args) {
        try {
            new OrderService().placeOrder("o-1");
        } catch (RuntimeException e) {
            System.out.println("placeOrder failed: " + e.getMessage());   // ...and the user sees a failed order
        }
    }
}
```

Output:

```text
order o-1 saved
email sent for o-1
placeOrder failed: SMS gateway down
```

Do dard. **Coupling**: har naya side effect (loyalty points, fraud check) `OrderService` ko kholta hai, aur `OrderService` ke unit test ko SMS ka mock chahiye. **Failure coupling**: side job ka failure core flow ko gira deta hai. Analytics chali hi nahi, aur user ko "order failed" dikha jabki order save ho chuka tha.

### Structure

```mermaid
classDiagram
    class OrderListener {
        <<interface>>
        +onOrderPlaced(OrderPlaced event)
    }
    class OrderEventPublisher {
        -List~OrderListener~ listeners
        +subscribe(OrderListener) Subscription
        +publish(OrderPlaced)
    }
    OrderService --> OrderEventPublisher : publish
    OrderEventPublisher "1" o-- "0..*" OrderListener : notifies
    OrderListener <|.. EmailNotifier
    OrderListener <|.. SmsNotifier
    OrderListener <|.. AnalyticsListener
```

**Subject** (publisher) listeners ki list rakhta hai aur `subscribe`/`unsubscribe`/`publish` deta hai. **Observer** (listener) ek chhota interface hai. **Event** ek immutable record hai. `OrderService` ab sirf publisher ko jaanta hai.

### Implementation: order events

```java
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

public class OrderEvents {
    record OrderPlaced(String orderId, String email, long amountPaise) {}   // push model: an immutable event

    interface OrderListener {                                      // the observer contract
        void onOrderPlaced(OrderPlaced event);
    }

    interface Subscription extends AutoCloseable {                 // handle to unsubscribe later
        @Override void close();                                    // no checked exception
    }

    static final class OrderEventPublisher {                       // the subject
        private final List<OrderListener> listeners = new CopyOnWriteArrayList<>();

        Subscription subscribe(OrderListener listener) {
            listeners.add(Objects.requireNonNull(listener));
            return () -> listeners.remove(listener);
        }

        void publish(OrderPlaced event) {
            for (OrderListener l : listeners) {                     // iterates a snapshot: subscribe/unsubscribe is safe
                try {
                    l.onOrderPlaced(event);
                } catch (RuntimeException e) {                       // one broken listener must not stop the rest
                    System.out.println("listener failed: " + e.getMessage());   // real code: log it
                }
            }
        }

        int listenerCount() { return listeners.size(); }
    }

    static final class OrderService {
        private final OrderEventPublisher events;
        OrderService(OrderEventPublisher events) { this.events = events; }

        void placeOrder(String orderId, String email, long amountPaise) {
            System.out.println("order " + orderId + " saved");     // the core job
            events.publish(new OrderPlaced(orderId, email, amountPaise));   // knows nobody downstream
        }
    }

    static final class EmailNotifier implements OrderListener {
        @Override public void onOrderPlaced(OrderPlaced e) {
            System.out.println("email to " + e.email() + " for " + e.orderId());
        }
    }

    static final class SmsNotifier implements OrderListener {
        @Override public void onOrderPlaced(OrderPlaced e) { throw new IllegalStateException("SMS gateway down"); }
    }

    public static void main(String[] args) {
        OrderEventPublisher events = new OrderEventPublisher();
        events.subscribe(new EmailNotifier());
        events.subscribe(new SmsNotifier());
        events.subscribe(e -> System.out.println("analytics: GMV +" + e.amountPaise() / 100));   // a lambda works too

        OrderService orders = new OrderService(events);
        orders.placeOrder("o-1", "asha@example.com", 49_900);

        // A short-lived listener: try-with-resources unsubscribes it at the end of the block
        try (Subscription sale = events.subscribe(e -> System.out.println("flash-sale counter: " + e.orderId()))) {
            orders.placeOrder("o-2", "ravi@example.com", 19_900);
        }
        System.out.println("listeners now: " + events.listenerCount());
    }
}
```

Output:

```text
order o-1 saved
email to asha@example.com for o-1
listener failed: SMS gateway down
analytics: GMV +499
order o-2 saved
email to ravi@example.com for o-2
listener failed: SMS gateway down
analytics: GMV +199
flash-sale counter: o-2
listeners now: 3
```

- `OrderService` mein ab `EmailService`/`SmsService` ka koi field nahi. Naya side effect = naya listener, `OrderService` untouched.
- **Error isolation**: har listener apne `try/catch` mein. SMS down hai, phir bhi analytics chali aur order fail nahi hua.
- `subscribe` ek `Subscription` handle lautata hai. `try`-with-resources ne flash-sale listener ko block ke baad hata diya, isliye end mein 3 listeners.

### Push vs pull

| | Push | Pull |
|---|---|---|
| Listener ko kya milta hai | Data wala event: `OrderPlaced(id, email, amount)` | Sirf "kuch badla" + subject ka reference; data getters se khud padho |
| Coupling | Listener sirf event type jaanta hai | Listener subject ki class/API jaanta hai |
| Consistency | Publish ke waqt ka snapshot (immutable record) | Padhte waqt ki value; async mein tab tak badal chuki ho sakti hai |
| Risk | Event mein data zarurat se kam/zyada | N listeners × M getter calls; subject ka internal API leak |

Default choice: **immutable event record push karo**, ids ke saath, taaki kisi listener ko aur data chahiye toh wo id se fetch kar le. JDK ka `Observer.update(Observable o, Object arg)` dono deta hai (subject bhi, arg bhi), aur `PropertyChangeEvent` old/new value push karta hai.

### Sync vs async notification

Upar wala publisher **synchronous** hai: listeners publisher ke thread pe, ek ke baad ek chalte hain. Simple, order predictable, exceptions wahin pakdo. Par ek slow listener (SMTP call mein 2 second) poore `placeOrder` ko 2 second slow kar deta hai.

**Async** mein publisher har listener ko executor ([mt-06](#/topic/mt-06)) ke haath de deta hai aur turant laut aata hai:

```java
import java.util.*;
import java.util.concurrent.*;

public class AsyncEvents {
    record OrderPlaced(String orderId) {}

    interface OrderListener { void onOrderPlaced(OrderPlaced e); }

    static final class AsyncOrderEvents implements AutoCloseable {
        private final List<OrderListener> listeners = new CopyOnWriteArrayList<>();
        private final ExecutorService pool = Executors.newFixedThreadPool(2);

        void subscribe(OrderListener l) { listeners.add(l); }

        void publish(OrderPlaced e) {
            for (OrderListener l : listeners) {
                pool.execute(() -> {                                  // each listener runs on a pool thread
                    try {
                        l.onOrderPlaced(e);
                    } catch (RuntimeException ex) {                   // the publisher is gone: handle errors here
                        System.out.println("listener failed: " + ex.getMessage());
                    }
                });
            }
        }

        @Override public void close() {
            pool.close();                                             // Java 19+: shutdown + wait for queued tasks
        }
    }

    public static void main(String[] args) {
        try (AsyncOrderEvents events = new AsyncOrderEvents()) {
            events.subscribe(e -> work(300, "email for " + e.orderId()));
            events.subscribe(e -> work(100, "analytics for " + e.orderId()));
            events.subscribe(e -> { throw new IllegalStateException("SMS gateway down"); });

            long start = System.nanoTime();
            events.publish(new OrderPlaced("o-7"));
            long ms = (System.nanoTime() - start) / 1_000_000;
            System.out.println("publish() returned in " + ms + " ms on " + Thread.currentThread().getName());
        }                                                             // close() waits for the listeners
        System.out.println("all listeners done");
    }

    static void work(long ms, String msg) {
        try {
            Thread.sleep(ms);                                         // pretend: SMTP call, HTTP call...
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            return;
        }
        System.out.println(msg + " on " + Thread.currentThread().getName());
    }
}
```

Sample output (thread names aur order timing pe depend karte hain; mere chaaron runs mein yahi aaya):

```text
publish() returned in 0 ms on main
analytics for o-7 on pool-1-thread-2
listener failed: SMS gateway down
email for o-7 on pool-1-thread-1
all listeners done
```

Async ka bill:

- Listeners ka **order** guaranteed nahi. Multi-thread pool mein ek hi listener ke do events bhi ulte order mein process ho sakte hain.
- Exception publisher tak nahi aata; listener khud handle kare. `submit()` use kiya aur `Future` phenk diya, toh exception chupchaap gayab (Trap 3).
- Events memory mein hain: process crash = queued events gaye.
- Executor ka lifecycle tumhara: band nahi kiya toh JVM exit nahi karegi, ya events beech mein kat jaayenge. Java 19+ mein `ExecutorService` khud `AutoCloseable` hai.
- Listener ab doosre thread pe hai, toh jo shared state wo chhoota hai wo thread-safe hona chahiye. Immutable event record se aadha kaam ho jaata hai.

Rule of thumb: jo kaam core flow ka zaroori hissa hai (stock reserve) wo sync, jo side effect hai (email, analytics) wo async.

### Unsubscribe aur lapsed listener leak

Subject apne listeners ko **strong reference** se pakadta hai. Short-lived object (ek screen, WebSocket session, per-request object) agar long-lived subject (singleton feed/bus) ko subscribe karke kabhi unsubscribe nahi karta, toh GC use kabhi collect nahi kar sakta. Isko **lapsed listener problem** kehte hain: memory leak, plus "bhoot" listeners jo band ho chuki screens ke liye bhi events process karte rehte hain.

```java
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.LongConsumer;

public class LapsedListener {
    static final class PriceFeed {                                // long-lived: a singleton for the whole app
        private final List<LongConsumer> listeners = new CopyOnWriteArrayList<>();

        Runnable subscribe(LongConsumer l) {
            listeners.add(l);
            return () -> listeners.remove(l);                     // the unsubscribe handle
        }

        int listenerCount() { return listeners.size(); }
    }

    static final class PriceWidget {                              // short-lived: one per opened screen
        private final long[] chartPoints = new long[10_000];      // ~80 KB the widget holds on to
        void onPrice(long p) { chartPoints[0] = p; }
    }

    public static void main(String[] args) {
        PriceFeed feed = new PriceFeed();
        for (int i = 0; i < 1_000; i++) {                         // the user opens and closes the screen 1000 times
            PriceWidget widget = new PriceWidget();
            feed.subscribe(widget::onPrice);                      // handle ignored: never unsubscribed
        }
        System.out.println("leaked listeners: " + feed.listenerCount());   // each one pins a closed widget

        PriceFeed feed2 = new PriceFeed();
        for (int i = 0; i < 1_000; i++) {
            PriceWidget widget = new PriceWidget();
            Runnable unsubscribe = feed2.subscribe(widget::onPrice);
            // ... screen is open ...
            unsubscribe.run();                                    // screen closed: let go
        }
        System.out.println("after proper cleanup: " + feed2.listenerCount());
    }
}
```

Output:

```text
leaked listeners: 1000
after proper cleanup: 0
```

Pehle loop mein 1000 band screens (lagbhag 80 MB) feed se chipki hain. Fixes, preference order mein:

1. `subscribe` ek handle lautaaye (`Runnable`, `AutoCloseable`), aur owner apne lifecycle ke end pe use call kare: `close()`, `@PreDestroy`, WebSocket `onClose`.
2. Scope chhota ho toh `try`-with-resources (flash-sale wala example).
3. **Weak references** aakhri option. Jaal: lambda listener ka koi aur strong reference nahi hota, toh wo turant GC ho sakta hai aur kabhi fire hi nahi hota. Behaviour GC ki timing pe chalne lagta hai.

Ek aur chhota jaal: `subscribe(this::onPrice)` aur baad mein `unsubscribe(this::onPrice)`. Ye **do alag objects** hain, `remove` kuch nahi hatata (Trap 2). Isliye handle wala API behtar hai.

### Thread-safe listener list

Listener list pe do cheezein ek saath ho sakti hain: notification ka loop chal raha hai, aur koi subscribe/unsubscribe kar raha hai (doosre thread se, ya **khud listener** loop ke andar se). Plain `ArrayList` pe iska result `ConcurrentModificationException` ya chupchaap skip hua listener hai (Trap 1).

`CopyOnWriteArrayList` ([mt-09](#/topic/mt-09)) isi kaam ke liye bani hai: har `add`/`remove` poore array ki nayi copy banata hai, aur iterator us **snapshot** pe chalta hai jo loop shuru hote waqt tha. Iteration bina lock ke, CME kabhi nahi. Writes O(n) aur mehenge hain, par listeners kabhi kabhi badalte hain aur events baar baar aate hain, toh ye perfect fit hai. Snapshot ka side effect: jo listener notification ke beech hata, use us round ka event phir bhi mil sakta hai. Listener ko is ke liye tayyar rakho.

::: warn
Lock pakde hue listeners call mat karo. Listener tumhare liye "alien code" hai: wo doosra lock le sakta hai, block ho sakta hai, ya doosre thread se tumhare subject ko call kar sakta hai, aur deadlock tayyar. Effective Java isi ka example deta hai. Pattern: lock ke andar sirf state update karo ya listeners ka snapshot lo, aur listeners ko lock ke **bahar** call karo. JDK ka `Observable.notifyObservers` bhi andar yahi karta hai.
:::

### `java.util.Observable`: deprecated kyun?

Java 1.0 se `java.util.Observable` (class) aur `java.util.Observer` (interface) the. Java 9 mein dono `@Deprecated(since="9")` ho gaye. Javadoc khud wajah deta hai: event model bahut limited hai, notifications ka order unspecified hai, aur state changes ka notifications se one-to-one rishta nahi. Replacement ke liye wo `java.beans` package, threads ke beech messaging ke liye `java.util.concurrent`, aur reactive streams ke liye `Flow` API suggest karta hai.

Design ki galtiyaan jo interview mein bolni chahiye:

- **Class hai, interface nahi**: subject ko `extends Observable` karna padta hai, aur Java mein superclass ek hi milti hai.
- `setChanged()` **protected** hai: `Observable` ko field mein rakh ke (composition) kaam nahi chalega, subclass banana hi padega. Aur `setChanged()` bhool gaye toh `notifyObservers` chupchaap kuch nahi karta.
- `update(Observable o, Object arg)` mein **generics nahi**: har listener `arg` ko cast karta hai.
- Order: class Javadoc kehta hai default implementation registration order mein notify karegi, par JDK 25 ke source mein loop array ke aakhri element se shuru hota hai. Asal mein **ulta order** milta hai (Trap 4). Sabak: order pe kabhi depend mat karo.

Aaj ke options: apna chhota typed interface (upar jaisa), `java.beans.PropertyChangeSupport`, `java.util.concurrent.Flow` + `SubmissionPublisher` (async, backpressure ke saath), ya Spring events.

### Spring ka built-in Observer: application events

Spring ka `ApplicationContext` khud ek event bus hai. Spring 4.2 se koi bhi object event ban sakta hai (record bhi); `ApplicationEvent` extend karna zaroori nahi:

```java nocheck
public record OrderPlaced(String orderId, String email, long amountPaise) {}   // any object can be an event

@Service
class OrderService {
    private final OrderRepository orders;
    private final ApplicationEventPublisher events;

    OrderService(OrderRepository orders, ApplicationEventPublisher events) {
        this.orders = orders;
        this.events = events;
    }

    @Transactional
    public void placeOrder(Order order) {
        orders.save(order);
        events.publishEvent(new OrderPlaced(order.id(), order.email(), order.amountPaise()));
    }
}

@Component
class OrderListeners {
    @EventListener                       // sync: publisher's thread, inside its transaction, before the commit
    void reserveStock(OrderPlaced e) { /* an exception here rolls the order back */ }

    @TransactionalEventListener          // phase = AFTER_COMMIT: only if the order really got saved
    void sendEmail(OrderPlaced e) { /* ... */ }

    @Async                               // needs @EnableAsync; runs on a TaskExecutor thread
    @TransactionalEventListener
    void pushToAnalytics(OrderPlaced e) { /* ... */ }
}
```

Interview mein jo rules poochhe jaate hain:

- `@EventListener` **default synchronous** hai: publisher ke thread pe, uske transaction ke andar. Listener ne exception phenka toh wo `publishEvent` ke caller tak jaata hai, aur `@Transactional` method mein poora order rollback. Order ke liye `@Order`, filter ke liye `condition` (SpEL). Listener method kuch return kare toh Spring use naye event ki tarah publish karta hai.
- `@TransactionalEventListener` transaction ke phase pe chalta hai: default `AFTER_COMMIT` (baaki: `BEFORE_COMMIT`, `AFTER_ROLLBACK`, `AFTER_COMPLETION`). "Email tabhi bhejo jab order sach mein commit ho" ke liye yahi sahi hai. Publish ke waqt koi transaction active nahi, toh event **discard** hota hai (sirf debug log), jab tak `fallbackExecution = true` na ho (Trap 8).
- `AFTER_COMMIT` listener mein DB write karna hai toh naya transaction chahiye: `@Transactional(propagation = Propagation.REQUIRES_NEW)`. Spring 6.1 se aise listener pe plain `@Transactional` (REQUIRED) lagao toh startup pe `IllegalStateException` aata hai; sirf `REQUIRES_NEW` ya `NOT_SUPPORTED` allowed hain.
- `@Async` listener ka exception caller tak nahi jaata (wo `AsyncUncaughtExceptionHandler` ke paas jaata hai), aur return value se naya event publish nahi hota.
- Spring Boot khud bhi events publish karta hai; `ApplicationReadyEvent` pe cache warm-up chalana common hai.

### Observer vs message queue

In-process Observer aur Kafka/RabbitMQ dono "publish–subscribe" hain, par guarantees bilkul alag ([HLD track](#/track/hld)):

| | In-process Observer / Spring events | Message queue (Kafka, RabbitMQ, SQS) |
|---|---|---|
| Scope | Ek JVM ke andar | Services aur machines ke beech |
| Durability | Memory mein; crash = event gaya | Broker pe persist; Kafka mein replay bhi |
| Delivery | Ek method call; fail hua toh bas exception | At-least-once, retries, dead-letter queue |
| Coupling | Same process, same deploy | Time aur space mein decoupled; consumer down ho tab bhi publish chalta hai |
| Scaling | Utna hi jitni ek JVM | Consumer groups se horizontally |
| Cost | Zero infra, nanoseconds | Broker chalana, network hop, ops |

`AFTER_COMMIT` listener se email "mostly" chala jaata hai, par commit aur listener ke beech app crash hua toh kabhi nahi jaayega. Jahan ye loss acceptable nahi (payment ke baad ledger, doosri service ko khabar), wahan **transactional outbox**: event ko usi DB transaction mein `outbox` table mein likho, aur ek relay use broker pe publish kare. Spring Modulith ka event publication registry Spring events ke liye isi idea pe chalta hai. Machine-coding ka [Pub-Sub Queue](#/topic/lld-m11) dono ke beech ki cheez hai: in-memory, par topics, offsets aur consumer groups ke saath.

### JDK mein Observer

- `java.beans.PropertyChangeSupport` + `PropertyChangeListener`: property ka old aur new value push karta hai.
- Swing/AWT: `button.addActionListener(...)`. Saare `*Listener` interfaces `java.util.EventListener` marker ko extend karte hain.
- `java.util.concurrent.Flow` (Java 9): `Publisher`/`Subscriber` with backpressure (`request(n)`); `SubmissionPublisher` ready-made async publisher hai.
- Servlet API: `ServletContextListener`, `HttpSessionListener`.

### Kab use karein, kab nahi

**Use karo** jab ek event pe kai independent reactions hon, unki list badhti rahe, aur publisher ko unka result nahi chahiye. **Mat karo** jab reaction core flow ka zaroori step ho jiska result chahiye (payment successful hua tabhi order confirm): wahan seedha method call karo, event ke peeche chhupao mat. Steps ka order matter karta ho toh explicit orchestration. Process crash pe bhi delivery chahiye toh message queue/outbox.

### Pitfalls

Upar wale chaar (exception isolation nahi, slow sync listener, lapsed listener, lock ke andar notify) ke alawa:

1. **Event loops**: listener wahi event dobara publish karta hai jo phir usi listener ko trigger karta hai → `StackOverflowError` (Trap 7). Value sach mein badli ho tabhi publish karo.
2. **Order pe depend karna**: listener B maan ke chal raha hai ki A pehle chal chuka. Order chahiye toh ek hi listener ya explicit flow.
3. **Mutable event**: ek listener ne event badal diya, agle ko badla hua data mila. Events records rakho.
4. **Debugging**: "ye email kahan se gaya?" Event flow code padh ke seedha nahi dikhta. Listeners kam aur naam saaf rakho.

### Machine-coding mein Observer

| Problem | Subject → observers |
|---|---|
| [Food Delivery](#/topic/lld-m15), [Cab Booking](#/topic/lld-m14) | Order/ride status change → customer, restaurant/driver, notifications |
| [Elevator](#/topic/lld-m02) | Elevator ki position → har floor ka display panel |
| [Parking Lot](#/topic/lld-m01) | Slot occupied/free → entrance ka display board |
| [Inventory System](#/topic/lld-m20) | Stock change → low-stock alert, back-in-stock subscribers |
| [Logger](#/topic/lld-m10) | Log event → console, file, remote sinks |
| [Pub-Sub Queue](#/topic/lld-m11) | Topic → subscribers (plus offsets, consumer groups) |

## State: behaviour object ki halat se

### Intent

GoF: *object ko apna behaviour badalne do jab uski internal state badle; lagega jaise object ne apni class badal li.* Vending machine pe "select" dabao: paisa nahi daala toh "pehle coin daalo", daala hai toh item nikalta hai, machine khaali hai toh "sold out". Same method, teen behaviour.

### Problem: har method mein `if (state == ...)`

```java
public class VendingBefore {
    enum Status { IDLE, HAS_MONEY, SOLD_OUT }

    static class VendingMachine {
        private Status status = Status.IDLE;
        private int balance, stock = 1;
        private final int price = 20;

        void insertCoin(int amount) {
            if (status == Status.SOLD_OUT) throw new IllegalStateException("sold out, coin returned");
            balance += amount;
            status = Status.HAS_MONEY;
        }

        void select() {
            if (status == Status.IDLE) throw new IllegalStateException("insert a coin first");
            if (status == Status.SOLD_OUT) throw new IllegalStateException("sold out");
            if (balance < price) throw new IllegalStateException("need " + (price - balance) + " more");
            stock--;
            System.out.println("dispensed, change " + (balance - price));
            balance = 0;
            status = stock == 0 ? Status.SOLD_OUT : Status.IDLE;
        }

        void cancel() {
            if (status != Status.HAS_MONEY) throw new IllegalStateException("nothing to cancel");
            System.out.println("refunded " + balance);
            balance = 0;
            status = Status.IDLE;
        }
        // New state MAINTENANCE = one more 'if' in every method above. Miss one, and that's a bug.
    }

    public static void main(String[] args) {
        VendingMachine vm = new VendingMachine();
        vm.insertCoin(50);
        vm.select();                                              // dispensed, change 30
        try {
            vm.insertCoin(10);
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());                   // sold out, coin returned
        }
    }
}
```

3 states × 3 actions = 9 combinations, sab teen methods mein bikhre hue. `MAINTENANCE` aaya toh har method mein ek aur `if`; ek bhool gaye toh maintenance mein bhi coin le liya. "IDLE mein kya kya hota hai?" poochho toh teeno methods padhne padenge. Ek state ka logic ek jagah nahi hai.

### Structure

```mermaid
stateDiagram-v2
    [*] --> SoldOut
    SoldOut --> Idle : restock
    Idle --> Idle : restock
    Idle --> HasMoney : insertCoin
    HasMoney --> HasMoney : insertCoin
    HasMoney --> Idle : cancel, or select (stock left)
    HasMoney --> SoldOut : select (last item)
```

Diagram pehle banao, code baad mein: har box ek state class, har arrow ek transition. **Context** (`VendingMachine`) ke paas current `State` object ka reference hai aur har action usi ko delegate hota hai. Har **concrete state** sirf apne behaviour ki zimmedar hai. Jo action kisi state se arrow nahi rakhta (jaise SoldOut mein `insertCoin`), wo us state mein reject hoga.

### Implementation: vending machine with state objects

```java
import java.util.*;

public class VendingMachineDemo {
    // One method per user action. Every state must answer every action: the compiler checks it.
    interface State {
        void insertCoin(VendingMachine m, int amount);
        void select(VendingMachine m, String code);
        void cancel(VendingMachine m);
        void restock(VendingMachine m, String code, int qty);
    }

    static final class Idle implements State {
        public void insertCoin(VendingMachine m, int amount) { m.addBalance(amount); m.moveTo(VendingMachine.HAS_MONEY); }
        public void select(VendingMachine m, String code)     { throw new IllegalStateException("insert a coin first"); }
        public void cancel(VendingMachine m)                  { throw new IllegalStateException("nothing to cancel"); }
        public void restock(VendingMachine m, String code, int qty) { m.addStock(code, qty); }
    }

    static final class HasMoney implements State {
        public void insertCoin(VendingMachine m, int amount) { m.addBalance(amount); }      // stay here
        public void select(VendingMachine m, String code) {
            m.dispense(code);                                     // throws on unknown/empty item or too little money
            m.moveTo(m.totalStock() == 0 ? VendingMachine.SOLD_OUT : VendingMachine.IDLE);
        }
        public void cancel(VendingMachine m) { m.refund(); m.moveTo(VendingMachine.IDLE); }
        public void restock(VendingMachine m, String code, int qty) {
            throw new IllegalStateException("a customer is in the middle of a purchase");
        }
    }

    static final class SoldOut implements State {
        public void insertCoin(VendingMachine m, int amount) { throw new IllegalStateException("sold out, coin returned"); }
        public void select(VendingMachine m, String code)     { throw new IllegalStateException("sold out"); }
        public void cancel(VendingMachine m)                  { throw new IllegalStateException("nothing to cancel"); }
        public void restock(VendingMachine m, String code, int qty) { m.addStock(code, qty); m.moveTo(VendingMachine.IDLE); }
    }

    record Product(String name, int price) {}

    static final class VendingMachine {                           // the context
        // States keep no data of their own, so one shared instance of each is enough
        static final State IDLE = new Idle(), HAS_MONEY = new HasMoney(), SOLD_OUT = new SoldOut();

        private final Map<String, Product> products;
        private final Map<String, Integer> stock = new HashMap<>();
        private State state = SOLD_OUT;                           // a new machine is empty
        private int balance;

        VendingMachine(Map<String, Product> products) { this.products = Map.copyOf(products); }

        // Public API: pure delegation, not one 'if (state == ...)'
        synchronized void insertCoin(int amount)        { state.insertCoin(this, amount); }
        synchronized void select(String code)           { state.select(this, code); }
        synchronized void cancel()                      { state.cancel(this); }
        synchronized void restock(String code, int qty) { state.restock(this, code, qty); }
        synchronized String stateName()                 { return state.getClass().getSimpleName(); }

        // Helpers the states call (package-private in a real codebase)
        void moveTo(State next) { state = next; }

        void addBalance(int amount) {
            if (amount <= 0) throw new IllegalArgumentException("bad coin " + amount);
            balance += amount;
        }

        void addStock(String code, int qty) {
            if (!products.containsKey(code) || qty <= 0) throw new IllegalArgumentException("bad restock " + code);
            stock.merge(code, qty, Integer::sum);
        }

        void dispense(String code) {
            Product p = products.get(code);
            if (p == null) throw new IllegalArgumentException("unknown product " + code);
            if (stock.getOrDefault(code, 0) == 0) throw new IllegalStateException(p.name() + " is empty");
            if (balance < p.price()) throw new IllegalStateException("need " + (p.price() - balance) + " more for " + p.name());
            stock.merge(code, -1, Integer::sum);
            System.out.println("dispensed " + p.name() + ", change " + (balance - p.price()));
            balance = 0;
        }

        void refund() {
            System.out.println("refunded " + balance);
            balance = 0;
        }

        int totalStock() { return stock.values().stream().mapToInt(Integer::intValue).sum(); }
    }

    public static void main(String[] args) {
        VendingMachine vm = new VendingMachine(Map.of("A1", new Product("Chips", 20), "B1", new Product("Juice", 35)));
        vm.restock("A1", 1);
        System.out.println("state: " + vm.stateName());
        vm.insertCoin(10);
        attempt(vm, () -> vm.select("A1"));
        vm.insertCoin(20);
        vm.select("A1");
        System.out.println("state: " + vm.stateName());
        attempt(vm, () -> vm.insertCoin(10));
        vm.restock("B1", 2);
        vm.insertCoin(50);
        attempt(vm, () -> vm.restock("A1", 5));
        vm.cancel();
        System.out.println("state: " + vm.stateName());
    }

    static void attempt(VendingMachine vm, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println("rejected in " + vm.stateName() + ": " + e.getMessage());
        }
    }
}
```

Output:

```text
state: Idle
rejected in HasMoney: need 10 more for Chips
dispensed Chips, change 10
state: SoldOut
rejected in SoldOut: sold out, coin returned
rejected in HasMoney: a customer is in the middle of a purchase
refunded 50
state: Idle
```

Kya kamaya:

- Context ke public methods mein ek bhi `if (state == ...)` nahi. "SoldOut mein kya hota hai?" → ek class padho.
- `State` interface mein har action ka method hai aur koi default nahi. Naya `Maintenance` state likho toh compiler chaaron methods likhwayega; koi action bhoolna possible hi nahi.
- **Data context mein, behaviour state mein.** `balance` aur `stock` machine ke hain; state objects khaali hain, isliye har state ka ek shared instance kaafi hai. Per-machine state object tab chahiye jab state ka apna data ho (jaise `Dispensing` state mein timer).
- Invalid action = `IllegalStateException`, message mein state + kya try kiya. Chupchaap ignore karna sabse bura option hai.
- Public methods `synchronized`: do log ek saath button dabayein toh check-then-move atomic rahe.

### Halka option: enum + transition table

State classes tab kaam ki hain jab har state mein actions ka behaviour sach mein alag ho. Bahut saare workflows (order lifecycle, document approval, ride status) mein behaviour lagbhag same hai; asli sawaal bas itna hai: **"is state se ye event allowed hai, aur next state kya hogi?"** Wahan ek `enum` + transition table kaafi hai:

```java
import java.util.*;

public class OrderStateMachine {
    enum Status { CREATED, PAID, PACKED, SHIPPED, DELIVERED, CANCELLED }
    enum Event { PAY, PACK, SHIP, DELIVER, CANCEL }

    // The whole lifecycle in one table: (current status, event) -> next status
    private static final Map<Status, Map<Event, Status>> TRANSITIONS = new EnumMap<>(Status.class);

    private static void allow(Status from, Event on, Status to) {
        TRANSITIONS.computeIfAbsent(from, s -> new EnumMap<>(Event.class)).put(on, to);
    }

    static {
        allow(Status.CREATED, Event.PAY,     Status.PAID);
        allow(Status.CREATED, Event.CANCEL,  Status.CANCELLED);
        allow(Status.PAID,    Event.PACK,    Status.PACKED);
        allow(Status.PAID,    Event.CANCEL,  Status.CANCELLED);
        allow(Status.PACKED,  Event.SHIP,    Status.SHIPPED);
        allow(Status.PACKED,  Event.CANCEL,  Status.CANCELLED);
        allow(Status.SHIPPED, Event.DELIVER, Status.DELIVERED);
        // DELIVERED and CANCELLED are terminal: nothing goes out of them
    }

    interface StatusListener {                                    // State + Observer: a transition is an event
        void onChange(String orderId, Status from, Status to);
    }

    static final class Order {
        private final String id;
        private final StatusListener listener;
        private final List<Status> history = new ArrayList<>(List.of(Status.CREATED));
        private Status status = Status.CREATED;

        Order(String id, StatusListener listener) {
            this.id = id;
            this.listener = listener;
        }

        void fire(Event event) {
            Status from, next;
            synchronized (this) {                                 // check + move must be one atomic step
                from = status;
                next = TRANSITIONS.getOrDefault(from, Map.of()).get(event);
                if (next == null) {
                    throw new IllegalStateException("order " + id + ": cannot " + event + " when " + from);
                }
                status = next;
                history.add(next);
            }
            listener.onChange(id, from, next);                    // outside the lock: never run alien code under it
        }

        synchronized List<Status> history() { return List.copyOf(history); }
    }

    public static void main(String[] args) {
        Order order = new Order("o-42", (id, from, to) -> System.out.println(id + ": " + from + " -> " + to));
        order.fire(Event.PAY);
        order.fire(Event.PACK);
        order.fire(Event.SHIP);
        try {
            order.fire(Event.CANCEL);
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }
        order.fire(Event.DELIVER);
        System.out.println(order.history());
    }
}
```

Output:

```text
o-42: CREATED -> PAID
o-42: PAID -> PACKED
o-42: PACKED -> SHIPPED
rejected: order o-42: cannot CANCEL when SHIPPED
o-42: SHIPPED -> DELIVERED
[CREATED, PAID, PACKED, SHIPPED, DELIVERED]
```

Poora lifecycle saat lines ki table mein dikh raha hai, toh diagram aur code match karna aasaan. Transitions ab data hain: unit test seedha ("SHIPPED se CANCEL reject hona chahiye"), aur zaroorat pade toh table config ya DB se load ho sakti hai. Listener wala hissa dikhata hai ki State aur Observer saath kaise chalte hain: har transition apne aap ek event hai.

| | State classes | Enum + transition table |
|---|---|---|
| Kab | Har state mein actions ka behaviour alag (vending machine, ATM, elevator) | Behaviour same, sirf allowed transitions alag (order, booking, document) |
| Naya state | Nayi class; compiler saare methods maangta hai | Ek enum constant + table rows |
| Poora FSM ek jagah? | Nahi, state classes mein bikhra | Haan, table mein |
| Per-state logic | Natural | Entry/exit actions ke liye alag hooks chahiye |

Dono mix bhi hote hain: DB mein enum persist karo, aur behaviour ke liye `Map<Status, State>` se state object nikaal lo.

### Transitions kaun own kare: context ya state?

Dono designs valid hain, aur interviewer aksar poochhta hai "tumne kaunsa kyun chuna":

- **State decide kare** (vending machine): `HasMoney.select()` khud `m.moveTo(IDLE)` karta hai. Fayda: har state ka poora behaviour, next state samet, ek class mein. Nuksan: states ek doosre ko jaanti hain, aur poora transition map ek jagah nahi dikhta.
- **Context/table decide kare** (order machine): next state ek central table se aata hai. Fayda: FSM ek jagah, validate aur draw karna aasaan. Nuksan: per-state behaviour ke liye context mein `switch` wapas ghusne ka darr.

Beech ka clean raasta: state method **next state return kare** (`State select(VendingMachine m, String code)`) aur context assign kare: `state = state.select(this, code)`. States ko koi setter nahi milta, phir bhi wo apna next state khud batati hain.

### Invalid transitions aur concurrency

- Invalid transition pe `IllegalStateException`, message mein current state + attempted event. Kuch actions jaan-boojh ke **idempotent** rakh sakte ho (CANCELLED order pe dobara cancel = no-op), par ye decision explicit ho, accident nahi.
- Check aur move **ek atomic step** hone chahiye. Ek JVM mein `synchronized`, ya `AtomicReference<Status>.compareAndSet(expected, next)`. DB mein conditional update: `UPDATE orders SET status = 'SHIPPED' WHERE id = ? AND status = 'PACKED'`; 0 rows update hui matlab kisi aur ne pehle move kar diya. JPA mein `@Version` (optimistic locking) yahi karta hai.
- Side effects (refund, notification) state update **ke baad**, aur lock ke bahar.
- Persist karte waqt enum ka naam save karo (`status = 'PAID'`), class nahi. Load pe enum se behaviour wapas map karo.

### State vs Strategy

| | Strategy | State |
|---|---|---|
| Sawaal | Kaam **kaise** karna hai? | Abhi **kya** kar sakte hain? |
| Kaun badalta hai | Client/config, bahar se, aksar ek baar | Object khud, events ke response mein, baar baar |
| Implementations ek doosre ko jaanti hain? | Nahi, independent | Aksar haan (next state set karti hain) |
| Interface | Aksar ek method (`split`, `fee`) | Har user action ka ek method |
| Invalid action | Normally nahi; har strategy har valid input handle kare | Normal baat: SoldOut mein `insertCoin` reject |
| Example | `PercentSplit` vs `ExactSplit` | `Idle` vs `HasMoney` |

Litmus test: "kya ye behaviour object ki apni zindagi mein, events ki wajah se, **khud** badalta hai?" Haan → State. "Bahar se chuna jaata hai?" → Strategy. Ek hi problem mein dono aate hain: elevator ka `MovingUp`/`Idle`/`DoorsOpen` State hai, aur "kaunsi request pehle serve ho" `SchedulingStrategy`.

### JDK mein State

- `Thread.State` (NEW, RUNNABLE, BLOCKED, WAITING, TIMED_WAITING, TERMINATED). Ek thread pe dobara `start()` → `IllegalThreadStateException`: "invalid transition pe exception" ka seedha example ([mt-01](#/topic/mt-01)).
- `ThreadPoolExecutor` ka runState: source comment mein transitions likhe hain (RUNNING → SHUTDOWN on `shutdown()`, RUNNING/SHUTDOWN → STOP on `shutdownNow()`, phir TIDYING → TERMINATED). State sirf aage badhti hai, aur shutdown ke baad naye tasks reject hote hain.
- `Future.state()` (Java 19+): RUNNING, SUCCESS, FAILED, CANCELLED. `resultNow()` galat state mein `IllegalStateException` deta hai.
- `Iterator.remove()`: `next()` se pehle, ya ek `next()` ke baad do baar call kiya toh `IllegalStateException`. Chhoti si state machine.

Bade workflows ke liye Spring Statemachine jaisi libraries bhi hain, par machine-coding round mein khud ka chhota FSM likhna expected hai.

### Kab use karein, kab nahi, aur pitfalls

**Use karo** jab ek object ke actions ka behaviour uske status pe depend kare, aur states 3+ hon ya badhne wale hon. **Mat karo** do states ke liye jahan ek `boolean` kaafi hai (`isOpen`), ya jab sirf transitions validate karne hain (tab enum table).

1. **Booleans se state**: `paid`, `shipped`, `cancelled` = 8 combinations, aadhi se zyada invalid (Trap 6). Ek `Status` enum lo.
2. **State objects mein data**: phir share nahi kar sakte, aur machine ka data do jagah. Data context mein.
3. **Bikhre transitions**: koi bhi kahin se `setState(...)` kar de. `moveTo` sirf states ke liye (package-private), ya sab kuch table ke through.
4. **Silent no-op defaults**: interface mein `default void cancel(...) {}` → har naya state cancel chupchaap ignore karega. Default chahiye toh exception wala.
5. **State explosion**: `HasMoneyAndOneItemLeft` jaisi states. Jo cheez sirf counter ya data hai, use data rakho; state sirf wo jo behaviour badle.

### Machine-coding mein State

| Problem | States |
|---|---|
| [Vending Machine](#/topic/lld-m03) | Idle, HasMoney, Dispensing, SoldOut |
| [ATM](#/topic/lld-m13) | Idle, CardInserted, PinVerified, TransactionInProgress |
| [Elevator](#/topic/lld-m02) | Idle, MovingUp, MovingDown, DoorsOpen, Maintenance |
| [BookMyShow](#/topic/lld-m05) | Seat: Available → Locked (timeout pe wapas Available) → Booked |
| [Cab Booking](#/topic/lld-m14), [Food Delivery](#/topic/lld-m15) | Ride/order lifecycle (enum + table) |

## Kaunsa behavioral pattern? Quick map

| Requirement (interviewer ki zubaan mein) | Pattern | Kahan dikhega |
|---|---|---|
| "Fee / fare / discount ka formula alag hoga, aur aayenge" | Strategy | Parking fee, cab fare, coupons |
| "User split type chunega: equal, exact, percent" | Strategy + registry | Splitwise |
| "Eviction / rate limiting / matching algorithm configurable ho" | Strategy | LRU vs LFU, token bucket, nearest driver |
| "Order place ya cancel ho toh customer ko SMS/email/push jaaye" | Observer | Food delivery, e-commerce |
| "Users subscribe karein, change pe alert mile" | Observer | Price alert, back-in-stock |
| "Display boards live update hon" | Observer | Parking board, elevator floor display |
| "Same button ka result current status pe depend kare" | State | Vending machine, ATM |
| "Status flow: created → paid → shipped, galat step reject ho" | State (enum + transition table) | Order, ride, booking |
| "Actions undo hon / queue mein jaayein / baad mein chalen" | Command ([lld-10](#/topic/lld-10)) | Text editor, task scheduler |
| "Request handlers ki chain se guzre (approval levels, filters)" | Chain of Responsibility ([lld-10](#/topic/lld-10)) | Expense approval, log levels |
| "Steps ka order fixed, kuch steps har variant alag bhare" | Template Method ([lld-10](#/topic/lld-10)) | Report export, payment flow |
| "Bahut saare objects aapas mein baat karte hain, sab sabko jaanate hain" | Mediator ([lld-11](#/topic/lld-11)) | Chat room, air traffic control |

Real problems mein ye mix hote hain. Food delivery: order lifecycle **State**, status change pe customer/restaurant ko **Observer**, delivery fee aur rider assignment **Strategy**. Interview mein pattern ka naam tabhi lo jab wo kuch solve kar raha ho, aur ek line ka reason saath do: "Fare ke rules badalte rahenge, isliye `FareStrategy`."

::: interview
"Strategy aur State dono mein context ek interface ko delegate karta hai, phir farak kya hai?" Achha jawab: "Structure same hai, intent alag. Strategy mein **client** algorithm chunta hai aur strategies ek doosre ko nahi jaanti, jaise Splitwise ka `PercentSplit`. State mein **object khud** events pe apni state badalta hai, states aksar next state jaanti hain, aur kuch actions kuch states mein illegal hote hain, jaise SoldOut vending machine mein coin daalna."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Saare outputs mere JDK 25 runs ke hain.

### Trap 1: listener jo khud ko hata deta hai

```java
import java.util.*;
import java.util.function.Consumer;

public class Trap1 {
    static final List<Consumer<String>> listeners = new ArrayList<>();

    public static void main(String[] args) {
        Consumer<String> once = new Consumer<>() {
            @Override public void accept(String event) {
                System.out.println("welcome offer for " + event);
                listeners.remove(this);                           // "I only care about the first event"
            }
        };
        listeners.add(once);
        listeners.add(e -> System.out.println("audit " + e));
        listeners.add(e -> System.out.println("email " + e));

        for (Consumer<String> l : listeners) l.accept("order-1");
    }
}
```

**Answer: `welcome offer for order-1`, phir `java.util.ConcurrentModificationException`** (`ArrayList$Itr.checkForComodification` se). Audit aur email kabhi nahi chale. Aur agar sirf do listeners hon (once + audit), toh exception bhi nahi aata: remove ke baad `size` 1 aur iterator ka cursor bhi 1, toh `hasNext()` false deta hai aur audit **chupchaap skip** ho jaata hai. Fix: `CopyOnWriteArrayList`, ya notify se pehle list ki copy pe loop.

### Trap 2: lambda se unsubscribe

```java
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

public class Trap2 {
    static final List<Consumer<String>> listeners = new CopyOnWriteArrayList<>();

    static void subscribe(Consumer<String> l)   { listeners.add(l); }
    static void unsubscribe(Consumer<String> l) { listeners.remove(l); }

    static void audit(String event) { System.out.println("audit " + event); }

    public static void main(String[] args) {
        subscribe(Trap2::audit);
        subscribe(e -> System.out.println("email " + e));

        unsubscribe(Trap2::audit);                                // looks like the same listener...
        unsubscribe(e -> System.out.println("email " + e));       // ...and so does this one

        System.out.println("listeners: " + listeners.size());
    }
}
```

**Answer: `listeners: 2`.** Har lambda ya method reference expression apna alag object banata hai, aur in objects ka `equals` identity wala hai. Code same dikhne se object same nahi hota. Fix: listener ko variable mein rakho aur wahi object `unsubscribe` ko do, ya behtar, `subscribe` se handle lautao.

### Trap 3: async listener ka exception kahan gaya?

```java
import java.util.concurrent.*;

public class Trap3 {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        Runnable smsListener = () -> { throw new IllegalStateException("SMS gateway timeout"); };

        pool.submit(smsListener);                                 // fire-and-forget notification
        pool.shutdown();
        pool.awaitTermination(1, TimeUnit.SECONDS);
        System.out.println("done");
    }
}
```

**Answer: sirf `done`. Exception ka koi nishaan nahi.** `submit()` task ko `FutureTask` mein lapet deta hai, jo exception pakad ke `Future` mein rakh leta hai; `get()` kisi ne call nahi kiya, toh wo gayab. `execute()` hota toh worker thread ka uncaught exception handler stderr pe `Exception in thread "pool-1-thread-1" java.lang.IllegalStateException: SMS gateway timeout` print karta. Fix: async listener ke andar khud `try/catch` + log (jaise `AsyncEvents` mein).

### Trap 4: `java.util.Observable` kya print karega?

```java
import java.util.*;

@SuppressWarnings("deprecation")
public class Trap4 {
    static class PriceTicker extends Observable {                 // must extend: Observable is a class
        void newPrice(int price) {
            notifyObservers(price);                               // (a)
            setChanged();
            notifyObservers(price + 1);                           // (b)
        }
    }

    public static void main(String[] args) {
        PriceTicker ticker = new PriceTicker();
        ticker.addObserver((source, arg) -> System.out.println("chart: " + arg));
        ticker.addObserver((source, arg) -> System.out.println("alert: " + arg));
        ticker.newPrice(100);
    }
}
```

**Answer: `alert: 101`, phir `chart: 101`.** (a) pe kuch nahi hua, kyunki `setChanged()` call nahi hua tha aur `notifyObservers` `changed` flag false dekh ke chupchaap laut gaya. (b) pe dono notify hue, par **ulte order** mein: `notifyObservers` observers ka snapshot leke aakhri index se pehle tak loop karta hai, jabki class Javadoc registration order ki baat karta hai. Deprecation ki wajahon ka live demo.

### Trap 5: registry mein "first order" discount

```java
import java.util.*;

public class Trap5 {
    interface DiscountStrategy {
        long apply(String customer, long amount);
    }

    // "Rs 100 off on the first order"
    static final class FirstOrderDiscount implements DiscountStrategy {
        private boolean used;                                     // state inside a shared strategy object
        @Override public long apply(String customer, long amount) {
            if (used) return amount;
            used = true;
            return Math.max(0, amount - 100);
        }
    }

    static final Map<String, DiscountStrategy> REGISTRY = Map.of("FIRST_ORDER", new FirstOrderDiscount());

    public static void main(String[] args) {
        System.out.println("asha pays " + REGISTRY.get("FIRST_ORDER").apply("asha", 500));
        System.out.println("ravi pays " + REGISTRY.get("FIRST_ORDER").apply("ravi", 500));
    }
}
```

**Answer: `asha pays 400`, `ravi pays 500`.** Registry mein strategy ka ek hi object hai jo saare customers share karte hain, toh `used` flag poore system ke liye ek baar flip hua. Ravi ka bhi pehla order tha, phir bhi discount nahi mila. Upar se do threads ek saath aayein toh dono ko discount mil sakta hai (race). "First order" customer ki history hai, strategy ki nahi: strategy stateless rakho aur `customer.orderCount() == 0` jaisi info input mein do.

### Trap 6: teen booleans

```java
public class Trap6 {
    static class Order {
        boolean paid, shipped, cancelled;

        void pay()    { paid = true; }
        void ship()   { if (paid) shipped = true; }
        void cancel() { if (!cancelled) cancelled = true; }      // refund + restock would go here
    }

    public static void main(String[] args) {
        Order o = new Order();
        o.pay();
        o.ship();
        o.cancel();
        System.out.println("shipped=" + o.shipped + ", cancelled=" + o.cancelled);
    }
}
```

**Answer: `shipped=true, cancelled=true`**, ek impossible order: courier ke paas bhi hai aur refund bhi ho gaya. Teen booleans = 8 combinations, aur `ship()`/`cancel()` ko har doosre flag ka dhyan rakhna padega. Fix: ek `Status` enum + allowed transitions ki table (`OrderStateMachine` jaisa). SHIPPED se CANCEL ka koi arrow nahi, toh exception.

### Trap 7: listener jo wahi event dobara publish kare

```java
import java.util.*;
import java.util.function.IntConsumer;

public class Trap7 {
    static final List<IntConsumer> listeners = new ArrayList<>();
    static int price;

    static void setPrice(int p) {
        price = p;
        for (IntConsumer l : listeners) l.accept(p);              // publish "price changed"
    }

    public static void main(String[] args) {
        listeners.add(p -> setPrice(p / 10 * 10));                // listener: "keep prices rounded to 10"
        try {
            setPrice(1234);
            System.out.println("price = " + price);
        } catch (StackOverflowError e) {
            System.out.println("StackOverflowError, price = " + price);
        }
    }
}
```

**Answer: `StackOverflowError, price = 1230`.** Listener ne 1230 set kiya, `setPrice` ne phir event publish kiya, listener ne phir 1230 set kiya... value badal nahi rahi par event har baar jaata hai, aur recursion kabhi nahi rukta. Fix: `setPrice` mein `if (p == price) return;` (sirf asli change pe publish), aur normalisation listener ki jagah setter mein hi karo.

### Trap 8: `@TransactionalEventListener` jo kabhi nahi chala

```java nocheck
@Service
class SignupService {
    private final UserRepository users;
    private final ApplicationEventPublisher events;
    // constructor omitted

    public void signup(String email) {                      // note: no @Transactional here
        users.save(new User(email));                        // Spring Data's save() commits its own short transaction
        events.publishEvent(new UserSignedUp(email));
    }
}

@Component
class WelcomeMailer {
    @TransactionalEventListener                             // default phase: AFTER_COMMIT
    void on(UserSignedUp e) { mailer.sendWelcome(e.email()); }
}
```

**Answer: welcome mail kabhi nahi jaata, aur koi error bhi nahi aata.** `publishEvent` ke waqt koi transaction active nahi (`save()` wala transaction already commit ho chuka), aur `@TransactionalEventListener` ka rule hai ki bina active transaction ke event discard hota hai; Spring sirf debug level pe "No transaction is active - skipping" log karta hai. Fix: `signup` pe `@Transactional` lagao (save aur publish ek transaction mein), ya listener pe `fallbackExecution = true`.

::: card
@q Behavioral patterns kya solve karte hain? Strategy, Observer, State ka ek-line farak?
@a Behavioral patterns batate hain ki objects zimmedari kaise baantte hain aur aapas mein kaise baat karte hain. Strategy: ek kaam ke kai algorithms, client ya config ek chunta hai. Observer: ek event pe kai independent reactions, publisher listeners ko nahi jaanta. State: object ka behaviour uski current halat pe depend karta hai, aur halat events se khud badalti hai.
:::

::: card
@q Strategy pattern kya hai? Real example do.
@a Algorithms ki family, har ek alag class mein ek common interface ke peeche; context sirf interface se baat karta hai aur algorithm bahar se plug hota hai. Splitwise: `SplitStrategy` ke `EqualSplit`, `ExactSplit`, `PercentSplit`, aur `ExpenseService` registry se chunta hai. JDK mein `Comparator` (List.sort context hai) aur `RejectedExecutionHandler`; Spring mein `PasswordEncoder`, `PlatformTransactionManager`.
:::

::: card
@q Strategy aur `switch` mein kab kya lena chahiye?
@a `switch` jab 2–3 stable cases hon, logic one-liner ho aur sirf ek jagah use ho. Strategy jab algorithms badhte rahenge, har ek mein asli logic/validation hai, alag test chahiye, ya runtime/config pe chunna hai. Strategy `switch` ko khatam nahi karti, use ek registry/factory mein le aati hai: naya type = nayi class + ek entry, purana code untouched (OCP). Closed type set ke liye sealed + pattern switch bhi option hai.
:::

::: card
@q Runtime pe strategy kaise choose karte ho? Spring mein kaise?
@a Registry: `EnumMap<Type, Strategy>`, request ke type se lookup, aur startup pe check ki har key ki strategy hai. Factory: jab banane mein parameters ya logic ho. Config: property se naam padho, unknown naam pe fail fast, silent default nahi. Spring mein saari implementations beans hon; `List<Strategy>` inject karke har bean ke `mode()` se map banao. `Map<String, Strategy>` bhi milta hai par key bean name hoti hai, jo fragile hai.
:::

::: card
@q Lambda ko strategy kab banao, class kab?
@a Interface functional ho (ek abstract method) aur algorithm chhota, stateless aur self-explanatory ho toh lambda: `Comparator`, simple fee rules. Class jab logic bada ho, constructor config ho (`SurgePricing(multiplier)`), alag unit test aur readable naam chahiye (stack trace mein `lambda$main$0` kuch nahi batata), ya interface mein kai methods hon.
:::

::: card
@q Stateful strategy mein kya dikkat hai?
@a Registry ya Spring bean ka ek hi object saari requests aur threads share karte hain. Usme mutable field (counter, "used" flag, `SimpleDateFormat`) ho toh ek user ka data doosre pe lagta hai aur race conditions aate hain. Strategy stateless rakho; per-request data parameters ya ek input record se do; jo state user/order ki hai wo unhi ke paas rahe.
:::

::: card
@q Observer pattern ke components kya hain, aur fayda kya hai?
@a Subject (publisher) listeners ki list rakhta hai aur subscribe/unsubscribe/publish deta hai; Observer ek chhota interface hai (`onOrderPlaced(event)`); event ek immutable object. Fayda: publisher downstream ko nahi jaanta, naya reaction = naya listener (OCP), aur side effects core flow se alag. Example: order placed → email, SMS, analytics.
:::

::: card
@q Observer mein push aur pull model ka farak?
@a Push: event mein data aata hai (`OrderPlaced(id, email, amount)`); listener subject ko nahi jaanta aur snapshot consistent hai. Pull: sirf "kuch badla" + subject ka reference, listener getters se padhta hai; flexible, par listener subject ki API se bandh jaata hai aur async mein tab tak value badal chuki ho sakti hai. Default: immutable event record push karo, ids ke saath.
:::

::: card
@q Sync vs async observer: trade-offs?
@a Sync: publisher ke thread pe, order predictable, exceptions wahin pakdo, same transaction; par slow listener publisher ko slow karta hai. Async (executor): publisher turant free, par order guaranteed nahi, exception publisher tak nahi aata (listener khud handle kare), in-memory events crash pe khote hain, executor ka shutdown sambhalna padta hai, aur shared state thread-safe chahiye. Core step sync, side effects async.
:::

::: card
@q Lapsed listener problem kya hai? Kaise bachoge?
@a Subject listeners ko strong reference se rakhta hai. Short-lived object (screen, session) long-lived subject ko subscribe karke unsubscribe na kare toh kabhi GC nahi hota: memory leak, aur band ho chuke objects bhi events process karte rehte hain. Fix: `subscribe` ek handle (`AutoCloseable`) lautaaye aur owner lifecycle end pe close kare (`@PreDestroy`, `onClose`, try-with-resources). Weak references aakhri option; lambda listeners unke saath turant GC ho sakte hain.
:::

::: card
@q Listener list ke liye `CopyOnWriteArrayList` kyun?
@a Notification ke beech subscribe/unsubscribe (doosre thread se ya khud listener ke andar se) `ArrayList` pe `ConcurrentModificationException` ya chupchaap skipped listener deta hai. COW list har write pe array ki nayi copy banati hai aur iterator snapshot pe chalta hai: bina lock iteration, CME kabhi nahi. Writes mehenge, par listeners kam badalte hain aur events zyada aate hain. Side effect: abhi hata listener us round ka event phir bhi pa sakta hai.
:::

::: card
@q `java.util.Observable` deprecated kyun hua?
@a Java 9 se deprecated hai. Class hai, toh subject ko extend karna padta hai (single inheritance waste); `setChanged()` protected hai, toh composition se use nahi hota, aur bhoolne pe notify chupchaap kuch nahi karta; `update(Observable, Object)` mein generics nahi; notification order unspecified (JDK ka code asal mein ulta order deta hai). Javadoc `java.beans`, `java.util.concurrent` aur `Flow` API suggest karta hai.
:::

::: card
@q Spring mein `@EventListener` aur `@TransactionalEventListener` mein kya farak hai?
@a `@EventListener` publish hote hi publisher ke thread aur transaction mein synchronously chalta hai; exception caller tak jaata hai aur rollback kara sakta hai. `@TransactionalEventListener` transaction phase pe chalta hai, default `AFTER_COMMIT`, toh email jaise side effects sirf successful commit ke baad. Transaction active nahi toh event discard, jab tak `fallbackExecution = true` na ho. AFTER_COMMIT mein DB write ke liye `REQUIRES_NEW` chahiye; Spring 6.1 se plain `@Transactional` wahan startup error deta hai.
:::

::: card
@q In-process Observer aur Kafka jaisi message queue mein farak?
@a Observer ek JVM ke andar method calls hai: memory mein, crash pe events gaye, retries nahi, publisher aur listener same deploy mein. Queue services ke beech hai: persisted, at-least-once delivery, retries/DLQ, consumer down ho tab bhi publish chalta hai, consumer groups se scale. Cross-service ya loss-intolerant events ke liye queue + transactional outbox; ek service ke andar ke side effects ke liye Observer/Spring events kaafi.
:::

::: card
@q State pattern kya hai? Kab use karte ho?
@a Object ka behaviour uski internal state ke saath badalta hai: har state ek class jo saare actions implement karti hai, aur context current state ko delegate karta hai. Har method se `if (state == ...)` chains gayab. Use: vending machine, ATM, elevator, jahan same action (select, withdraw) ka result state pe depend kare aur states 3+ hon. Invalid action pe `IllegalStateException`.
:::

::: card
@q State classes vs enum + transition table: kab kya?
@a State classes jab har state mein actions ka behaviour sach mein alag ho. Enum + `EnumMap<Status, Map<Event, Status>>` table jab behaviour same ho aur sirf allowed transitions alag hon (order, booking, document workflow): poora FSM ek jagah, test aur draw karna aasaan, config se load bhi ho sakta hai. Mix bhi chalta hai: enum persist karo, behaviour ke liye `Map<Status, State>`.
:::

::: card
@q State machine mein transitions kaun decide kare: state ya context?
@a State-driven: har state apna next state set karti hai; behaviour ek class mein, par states ek doosre ko jaanti hain aur FSM bikhra hota hai. Context/table-driven: next state central table se; FSM ek jagah dikhta hai, par per-state logic context mein ghusne ka darr. Clean middle: state method next state return kare aur context assign kare (`state = state.select(this, code)`).
:::

::: card
@q State aur Strategy ka class diagram same hai. Farak kya hai?
@a Intent aur "kaun badalta hai". Strategy: "kaise karna hai", client/config bahar se chunta hai, aksar ek baar; strategies ek doosre ko nahi jaanti. State: "abhi kya kar sakta hoon", object events pe khud state badalta hai, states aksar next state jaanti hain, aur kuch actions kuch states mein illegal hote hain. Test: behaviour apne aap badalta hai toh State.
:::

::: card
@q Concurrent state transitions ko safe kaise banate ho?
@a Check (kya transition allowed hai) aur move ek atomic step: JVM mein `synchronized` ya `AtomicReference.compareAndSet(expected, next)`. DB mein conditional update: `UPDATE orders SET status = 'SHIPPED' WHERE id = ? AND status = 'PACKED'`, 0 rows = kisi aur ne pehle move kiya; ya JPA `@Version`. Side effects (refund, notify) update ke baad aur lock ke bahar.
:::

::: quiz
@q Splitwise mein user EQUAL, EXACT ya PERCENT split chunta hai, aur interviewer kehta hai aage SHARES aur ADJUSTMENT bhi aayenge. Sabse achha design?
@options
- `ExpenseService` mein `switch (type)`, har type ka ek case
- `SplitStrategy` interface, har type ki ek class, aur `EnumMap<SplitType, SplitStrategy>` registry
- State pattern: EQUAL → EXACT → PERCENT states
- Observer: har split type ek listener jo expense event sunta hai
@answer 2
@explain Ek hi kaam (expense baantna) ke kai interchangeable algorithms, jo user ke choice se chune jaate hain aur badhte rahenge: textbook Strategy. Registry selection ko ek jagah rakhti hai, toh naya type = nayi class + ek entry. Split type object ki "halat" nahi hai, aur event pe kai reactions bhi nahi, toh State/Observer galat fit hain.
:::

::: quiz
@q Ye code kya print karega?
```java
List<Runnable> listeners = new ArrayList<>();
Runnable once = new Runnable() {
    public void run() {
        System.out.println("once");
        listeners.remove(this);
    }
};
listeners.add(once);
listeners.add(() -> System.out.println("audit"));
for (Runnable r : listeners) r.run();
```
@options
- `once` phir `audit`
- `once` phir `ConcurrentModificationException`
- Sirf `once`, bina exception ke
- Compile error
@answer 3
@explain Remove ke baad list ka size 1 hai aur iterator ka cursor bhi 1, toh `hasNext()` false deta hai aur loop khatam: `audit` chupchaap skip, `next()` call hi nahi hua toh CME bhi nahi. Teen listeners hote toh CME aata. Dono bugs ka fix ek hai: `CopyOnWriteArrayList` ya copy pe iterate.
:::

::: quiz
@q Ek listener `@TransactionalEventListener` (default settings) hai. Publisher ne `publishEvent` aise method se kiya jisme koi transaction active nahi. Kya hoga?
@options
- Listener turant, synchronously chalega
- Listener agle transaction ke commit ke baad chalega
- Event discard ho jaayega aur listener nahi chalega, jab tak `fallbackExecution = true` na ho
- Application startup pe hi exception aayega
@answer 3
@explain Transactional listener transaction ke phase (default AFTER_COMMIT) se bandha hai. Active transaction nahi toh Spring event ko discard karta hai aur sirf debug log likhta hai. `fallbackExecution = true` se wo bina transaction ke bhi chalta hai.
:::

::: quiz
@q Elevator design mein (1) elevator ka Idle / MovingUp / DoorsOpen behaviour aur (2) "pending requests mein se pehle kaunsi serve ho" ka rule. Kaunsa pattern kahan?
@options
- Dono Strategy
- Dono State
- (1) State, (2) Strategy
- (1) Strategy, (2) State
@answer 3
@explain Elevator events (floor aaya, door band hua) pe khud apni halat badalta hai, aur har halat mein buttons ka behaviour alag hai: State. Scheduling rule bahar se chuna jaata hai aur swap ho sakta hai (FCFS, same direction first): Strategy.
:::

::: quiz
@q Listener list ke liye `CopyOnWriteArrayList` achha choice kyun hai?
@options
- Iski writes O(1) hain
- Listeners kam badalte hain aur notifications zyada hote hain; iteration snapshot pe bina lock chalta hai aur CME kabhi nahi aata
- Ye listeners ko registration order mein sorted rakhti hai
- Ye duplicate listeners ko apne aap rokti hai
@answer 2
@explain Har write poore array ki copy banata hai (O(n)), isliye ye read-heavy cases ke liye hai. Listener lists exactly aisi hain: subscribe kabhi kabhi, notify baar baar. Duplicates rokne ke liye `addIfAbsent` alag method hai; plain `add` duplicate allow karta hai.
:::

::: quiz
@q Async notification ke liye listener ko `executor.submit(task)` se chalaya aur return hua `Future` ignore kar diya. Listener `RuntimeException` phenkta hai. Kya hoga?
@options
- Exception publisher ke thread pe aayega
- Stderr pe stack trace print hoga
- Exception `Future` ke andar capture hoke chupchaap gayab ho jaayega
- JVM crash ho jaayegi
@answer 3
@explain `submit` task ko `FutureTask` mein wrap karta hai jo exception pakad ke rakh leta hai; sirf `get()` pe `ExecutionException` milta. `execute` hota toh worker thread ka uncaught exception handler stack trace print karta. Async listener ke andar khud `try/catch` + logging rakho.
:::

::: quiz
@q Vending machine ke state objects (`Idle`, `HasMoney`, `SoldOut`) ko saari machines ke beech shared singletons kab bana sakte ho?
@options
- Hamesha, State pattern mein states hamesha singleton hote hain
- Jab state objects mein koi per-machine data na ho, aur balance/stock jaisa saara data context mein ho
- Sirf jab system mein ek hi machine ho
- Kabhi nahi, har transition pe naya object banana zaroori hai
@answer 2
@explain State objects agar sirf behaviour rakhte hain aur data context (`VendingMachine`) se lete hain, toh ek instance sabke liye kaafi hai. State mein apna data ho (jaise dispensing ka timer), toh per-context instance chahiye.
:::

::: quiz
@q `Order` class mein `paid`, `shipped`, `cancelled` teen booleans hain aur kabhi kabhi order shipped aur cancelled dono dikhta hai. Sabse sahi fix?
@options
- Ek aur boolean `delivered` jod do
- Ek `Status` enum + allowed transitions ki table, invalid move pe `IllegalStateException`
- Saare setters `synchronized` kar do
- Har boolean ko `AtomicBoolean` bana do
@answer 2
@explain Teen booleans 8 combinations banate hain jinme se kai invalid hain; problem modelling ki hai, thread-safety ki nahi. Ek enum ek waqt pe ek hi status rakhta hai, aur transition table SHIPPED se CANCEL jaise moves ko reject karti hai.
:::
