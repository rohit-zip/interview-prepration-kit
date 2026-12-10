# SOLID principles

[OOP chapter](#/topic/lld-01) mein objects ko sahi banana seekha: invariants object ke andar, behaviour data ke paas, aur type-code `switch` ki jagah polymorphism. Ab agla sawaal: **jab requirement badle, tab code kitna hilta hai?** SOLID paanch principles ka set hai jo isi sawaal ka jawab deta hai. Robert C. Martin ("Uncle Bob") ne inhe 2000 ke paper *Design Principles and Design Patterns* mein ek saath rakha. Kuch principles usse purane hain (Open/Closed Bertrand Meyer ka 1988 ka, Liskov ka 1987 ka), aur "SOLID" acronym baad mein Michael Feathers ne diya.

Ek baat pehle saaf kar lo: SOLID **rules nahi, heuristics** hain. Paanchon ek hi cheez naapte hain: change aane pe kitni files khulengi, aur purana chalta hua code kitne risk mein aayega. Is chapter mein har principle ke liye: seedhi definition, ek realistic violation (payments, notifications, reports, discounts, storage), kya toot-ta hai jab requirement badalti hai, refactor, aur Spring/JDK mein ye kahan dikhta hai.

## SOLID kya hai, aur machine-coding round mein kyun

| Letter | Principle | Ek line mein | Toota toh kya dikhta hai |
|---|---|---|---|
| **S** | Single Responsibility | Module ki badalne ki ek hi wajah ho, yaani ek hi **actor** | God class; har team ka change ek hi file mein |
| **O** | Open/Closed | Naya behaviour = naya code; purana tested code untouched | Har naye type pe `if/else`/`switch` lamba hota jaata hai |
| **L** | Liskov Substitution | Subtype base type ki jagah bina surprise ke chale | `instanceof` checks, `UnsupportedOperationException`, khali overrides |
| **I** | Interface Segregation | Client ko un methods pe depend mat karao jo wo use nahi karta | Fat interface, implementations mein dummy methods |
| **D** | Dependency Inversion | Business policy abstraction pe depend kare; DB/vendor wala detail us abstraction ko implement kare | Service ke andar `new MySqlDao()`, test bina DB ke nahi chalta |

Machine-coding round mein **extensibility grade hoti hai**. 60–90 minute ke end mein interviewer aksar ek twist deta hai: "ab BNPL payment bhi add karo", "notification WhatsApp pe bhi jaaye", "weekend pricing alag ho". Jo design ye twist ek nayi class aur ek wiring line se le leta hai, wo pass. Jo design 4 methods mein `if` jodta hai, wo wahin fail. SOLID is skill ki vocabulary hai, aur interview mein isi vocabulary se tum apne decisions explain karte ho.

Par ulta bhi utna hi sach hai. Har class ke peeche interface, har `if` ki jagah strategy, aur 40 minute baad bhi `main` nahi chala: ye bhi fail hai. **YAGNI** (You Aren't Gonna Need It, Extreme Programming ka principle) yaad rakho. SOLID wahan lagao jahan change ki sambhavna hai: requirement mein bola gaya ho, ya domain mein obvious ho (payment methods, notification channels, pricing rules, storage). Baaki code concrete aur seedha. Over-application ki galtiyaan is chapter ke end mein alag se hain.

::: tip
Interview ke pehle 5 minute mein poocho: "Kya aage naye vehicle types / payment methods / channels aayenge?" Jawab tumhe batata hai ki kaunse axes pe abstraction chahiye. Yahi [lld-01](#/topic/lld-01) wala "kya badlega?" sawaal hai, aur SOLID uska implementation.
:::

## S: Single Responsibility Principle

Sabse popular galat definition: "class ek hi kaam kare" ya "class mein ek hi method ho". Isse 40 chhoti classes banti hain aur design behtar nahi hota. Martin ki definition hai: *"A module should have one, and only one, reason to change."* Aur *Clean Architecture* (2017) mein unhone isse aur saaf kiya: **"A module should be responsible to one, and only one, actor."**

**Actor** = wo log ya team jinke kehne pe code badalta hai: finance, marketing, ops, DBA/platform team, CRM team. "Reason to change" ka matlab "koi bhi badlav" nahi, balki "kiske kehne pe badlav". Ek class do actors ki service kare, toh ek actor ka change doosre ko tod sakta hai.

### Reason to change = actor: ek chhota sa haadsa

Martin ka classic example, thoda chhota karke:

```java
public class SharedHelper {
    static final class Employee {
        private final int hoursThisWeek;

        Employee(int hoursThisWeek) { this.hoursThisWeek = hoursThisWeek; }

        // Actor: finance (CFO). Overtime is paid at 1.5x.
        long calculatePay(long hourlyRate) {
            int overtime = hoursThisWeek - regularHours();
            return regularHours() * hourlyRate + overtime * hourlyRate * 3 / 2;
        }

        // Actor: HR / operations (COO). Feeds the labour-law compliance report.
        String reportHours() {
            return "regular=" + regularHours() + " overtime=" + (hoursThisWeek - regularHours());
        }

        // Shared because "don't repeat yourself". Finance now asks: count up to 45 hours as regular.
        private int regularHours() { return Math.min(hoursThisWeek, 40); }
    }

    public static void main(String[] args) {
        Employee e = new Employee(48);
        System.out.println(e.calculatePay(500) + " | " + e.reportHours());   // 26000 | regular=40 overtime=8
    }
}
```

Finance bolta hai: "pay ke liye 45 ghante tak regular gino." Developer `regularHours()` mein 40 ko 45 kar deta hai. Pay `24750` ho gayi, finance khush. Par `reportHours()` bhi wahi helper use karta tha, toh HR ki compliance report ab `regular=45 overtime=3` dikhane lagi. HR ne kuch maanga hi nahi tha, aur unhe pata bhi nahi chala.

Lesson: do methods jo **alag actors** ke liye hain, unka code dikhne mein same ho tab bhi wo duplication *accidental* hai. DRY ke chakkar mein unhe ek helper mein jod do, toh do actors ek doosre ke changes se tootne lagte hain. Fix: `PayCalculator` (finance ke rules) aur `HoursReporter` (HR ke rules) alag classes, har ek ka apna `regularHours` logic.

### Violation: god `OrderService`

Spring projects ki sabse common class:

```java
import java.util.*;

public class GodOrderService {
    record Item(String sku, long unitPaise, int qty) {}

    static class OrderService {
        private final Map<String, List<Item>> table = new HashMap<>();
        private int nextId = 1;

        String placeOrder(String email, List<Item> items, String coupon) {
            // 1. pricing and coupons (business team)
            long total = 0;
            for (Item i : items) total += i.unitPaise() * i.qty();
            if ("NEW50".equals(coupon)) total -= Math.min(total / 2, 10_000);
            else if ("FLAT100".equals(coupon) && total >= 50_000) total -= 10_000;

            // 2. persistence (platform team)
            String orderId = "ORD-" + nextId++;
            table.put(orderId, List.copyOf(items));

            // 3. customer communication (CRM team)
            String name = email.substring(0, email.indexOf('@'));
            System.out.println("mail to " + email + ": Hi " + name + ", " + orderId + " confirmed, Rs " + total / 100);

            // 4. invoice export (finance team)
            System.out.println("INVOICE;" + orderId + ";" + total);
            return orderId;
        }
    }

    public static void main(String[] args) {
        new OrderService().placeOrder("asha@example.com",
                List.of(new Item("pen", 1_000, 2), new Item("book", 50_000, 1)), "FLAT100");
        // mail to asha@example.com: Hi asha, ORD-1 confirmed, Rs 420
        // INVOICE;ORD-1;42000
    }
}
```

Aaj chalta hai. Requirements badalne pe kya hota hai:

- **Chaar actors, ek file.** Marketing naya coupon laaye, CRM email template badle, finance CSV ka format, platform team DB. Har sprint mein usi file pe merge conflicts.
- **Test karna mehenga.** Sirf coupon rule test karna hai? Pehle storage aur mail ka jugaad karo, kyunki teeno ek method mein hain.
- **Blast radius bada.** Email ki ek line badli, par release mein pricing bhi retest karni padti hai, kyunki "wahi class touch hui thi".
- **Method badhta rehta hai.** Har naya banda kahin bhi ek `if` jod deta hai; 6 mahine mein `placeOrder` 300 lines ka.

### Refactor: har actor ka apna ghar

```java
import java.util.*;

public class SrpOrders {
    record Item(String sku, long unitPaise, int qty) {}
    record Order(String id, String email, List<Item> items, long totalPaise) {}

    // Changes when pricing or coupon rules change (business team)
    static final class PriceCalculator {
        long total(List<Item> items, String coupon) {
            long total = items.stream().mapToLong(i -> i.unitPaise() * i.qty()).sum();
            if ("NEW50".equals(coupon)) return total - Math.min(total / 2, 10_000);
            if ("FLAT100".equals(coupon) && total >= 50_000) return total - 10_000;
            return total;
        }
    }

    // Changes when the storage technology changes (platform team)
    static final class OrderRepository {
        private final Map<String, Order> rows = new HashMap<>();
        private int nextId = 1;

        String nextId() { return "ORD-" + nextId++; }
        void save(Order order) { rows.put(order.id(), order); }
        Optional<Order> find(String id) { return Optional.ofNullable(rows.get(id)); }
    }

    // Changes when the wording or the channel changes (CRM team)
    static final class OrderNotifier {
        void confirmed(Order o) {
            String name = o.email().substring(0, o.email().indexOf('@'));
            System.out.println("mail to " + o.email() + ": Hi " + name + ", " + o.id()
                    + " confirmed, Rs " + o.totalPaise() / 100);
        }
    }

    // Changes when finance wants a different export format (finance team)
    static final class InvoiceExporter {
        String csvLine(Order o) { return "INVOICE;" + o.id() + ";" + o.totalPaise(); }
    }

    // The use case: orchestrates the steps, owns no rule of its own
    static final class OrderService {
        private final PriceCalculator pricing;
        private final OrderRepository repository;
        private final OrderNotifier notifier;
        private final InvoiceExporter exporter;

        OrderService(PriceCalculator pricing, OrderRepository repository,
                     OrderNotifier notifier, InvoiceExporter exporter) {
            this.pricing = pricing;
            this.repository = repository;
            this.notifier = notifier;
            this.exporter = exporter;
        }

        Order placeOrder(String email, List<Item> items, String coupon) {
            Order order = new Order(repository.nextId(), email, List.copyOf(items), pricing.total(items, coupon));
            repository.save(order);
            notifier.confirmed(order);
            System.out.println(exporter.csvLine(order));
            return order;
        }
    }

    public static void main(String[] args) {
        PriceCalculator pricing = new PriceCalculator();
        // Pricing can now be tested alone: no SMTP, no database, no invoice file
        System.out.println(pricing.total(List.of(new Item("book", 60_000, 1)), "NEW50"));   // 50000

        OrderService service = new OrderService(pricing, new OrderRepository(),
                new OrderNotifier(), new InvoiceExporter());
        service.placeOrder("asha@example.com",
                List.of(new Item("pen", 1_000, 2), new Item("book", 50_000, 1)), "FLAT100");
        // mail to asha@example.com: Hi asha, ORD-1 confirmed, Rs 420
        // INVOICE;ORD-1;42000
    }
}
```

Kya badla:

- Har class ek actor ki hai. Coupon rule badle toh sirf `PriceCalculator` khulega, aur uska test bina DB/mail ke chalega.
- `OrderService` ab sirf **orchestration** karta hai: `placeOrder` business steps ki kahani sunata hai, details helpers mein ([lld-01](#/topic/lld-01) ka "single level of abstraction").
- **Abhi tak ek bhi interface nahi.** SRP split ke liye interface zaroori nahi; concrete classes bilkul theek hain. Interface tab aata hai jab variation chahiye (OCP) ya dependency ki direction palatni ho (DIP).

SRP asal mein [cohesion](#/topic/lld-01) ka formal roop hai: jo cheezein ek hi wajah se badalti hain, unhe saath rakho; jo alag wajah se badalti hain, unhe alag. Martin ke shabdon mein: *"Gather together the things that change for the same reasons. Separate those things that change for different reasons."*

Doosra extreme bhi galat hai. `CouponValidator`, `CouponApplier`, `TotalAdder`, `OrderIdGenerator`... ab ek naya coupon type laane ke liye 5 classes chhuni padti hain. Isko **shotgun surgery** kehte hain, aur ye SRP ka ulta use hai: ek hi reason to change 5 jagah bikhar gaya.

### Spring mein SRP

- Controller → service → repository layering SRP hai, par **layer level** pe. Asli god class aksar `OrderService` hi hoti hai: 2000 lines, 15 dependencies.
- **Constructor ki lambai ek smell detector hai.** Constructor injection mein 8–10 parameters chubhte hain, aur yahi achha hai: class bahut kuch kar rahi hai. Field injection (`@Autowired` fields pe) yahi smell chhupa deta hai.
- **Use case ke hisaab se todo**: `OrderPlacementService`, `OrderCancellationService`, `InvoiceExportJob`.
- **Side effects events se alag**: order save hone ke baad email/analytics ke liye `ApplicationEventPublisher.publishEvent(new OrderPlaced(...))` aur listener mein `@TransactionalEventListener` (default phase: commit ke baad). Ab CRM ka code order service mein nahi rehta.
- Transactions, logging, metrics jaise cross-cutting concerns business code mein nahi, AOP/`@Transactional` se ([Spring AOP](#/topic/spring-05)).

## O: Open/Closed Principle

Bertrand Meyer (1988): *"Software entities should be open for extension, but closed for modification."* Seedhe shabdon mein: **naya behaviour jodne ke liye naya code likho; jo code tested hai aur production mein chal raha hai, use mat kholo.** Meyer ka original idea inheritance se tha. Aaj jo reading chalti hai (Martin wali) wo abstraction + polymorphism hai: caller ek interface se baat kare, aur naye variants naye implementations ban ke aayein.

### Violation: har naye payment method pe `switch` kholo

```java
public class PaymentSwitch {
    static class PaymentService {
        String pay(String method, String orderId, long paise) {
            return switch (method) {
                case "UPI"    -> "UPI collect request sent for " + orderId;
                case "CARD"   -> "card charged for " + orderId;
                case "WALLET" -> "wallet debited for " + orderId;
                default -> throw new IllegalArgumentException("unsupported method " + method);
            };
        }

        boolean supportsPartialRefund(String method) {      // the same switch, copy #2
            return switch (method) {
                case "UPI", "CARD" -> true;
                case "WALLET" -> false;
                default -> throw new IllegalArgumentException("unsupported method " + method);
            };
        }
    }

    public static void main(String[] args) {
        PaymentService service = new PaymentService();
        System.out.println(service.pay("UPI", "o1", 49_900));          // UPI collect request sent for o1
        System.out.println(service.supportsPartialRefund("WALLET"));   // false
    }
}
```

Symptoms jab product bole "BNPL, EMI aur net banking add karo":

- Har naya method = `PaymentService` kholo aur **har** `switch` dhoondho. Ek chhoota toh production mein `IllegalArgumentException`.
- UPI team ka change card wale flow ke saath ek file mein; har release mein poora payment regression.
- Ek method ka logic (UPI: collect request, status polling, timeout handling) `switch` ke arms mein bikhra hai, ek jagah nahi.

### Refactor: strategy + registry

```java
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

public class PaymentRegistry {
    interface PaymentProcessor {
        String method();                                  // the key this processor handles
        String pay(String orderId, long paise);
        default boolean supportsPartialRefund() { return true; }
    }

    static final class UpiProcessor implements PaymentProcessor {
        @Override public String method() { return "UPI"; }
        @Override public String pay(String orderId, long paise) { return "UPI collect request sent for " + orderId; }
    }

    static final class CardProcessor implements PaymentProcessor {
        @Override public String method() { return "CARD"; }
        @Override public String pay(String orderId, long paise) { return "card charged for " + orderId; }
    }

    static final class WalletProcessor implements PaymentProcessor {
        @Override public String method() { return "WALLET"; }
        @Override public String pay(String orderId, long paise) { return "wallet debited for " + orderId; }
        @Override public boolean supportsPartialRefund() { return false; }
    }

    // Closed for modification: nothing here changes when a payment method is added
    static final class PaymentService {
        private final Map<String, PaymentProcessor> byMethod;

        PaymentService(List<PaymentProcessor> processors) {          // Spring would inject this list
            this.byMethod = processors.stream()
                    .collect(Collectors.toUnmodifiableMap(PaymentProcessor::method, Function.identity()));
        }

        String pay(String method, String orderId, long paise) {
            PaymentProcessor p = byMethod.get(method);
            if (p == null) {
                throw new IllegalArgumentException("unsupported method " + method + ", known: " + new TreeSet<>(byMethod.keySet()));
            }
            return p.pay(orderId, paise);
        }
    }

    // Open for extension: Buy Now Pay Later arrives as one new class...
    static final class BnplProcessor implements PaymentProcessor {
        @Override public String method() { return "BNPL"; }
        @Override public String pay(String orderId, long paise) { return "BNPL credit line used for " + orderId; }
    }

    public static void main(String[] args) {
        // ...plus one line of wiring in the composition root
        List<PaymentProcessor> plugins = List.of(new UpiProcessor(), new CardProcessor(),
                new WalletProcessor(), new BnplProcessor());
        PaymentService service = new PaymentService(plugins);

        System.out.println(service.pay("UPI", "o1", 49_900));
        System.out.println(service.pay("BNPL", "o2", 1_20_000));
        try {
            service.pay("CRYPTO", "o3", 100);
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());
        }
    }
}
```

Output:

```text
UPI collect request sent for o1
BNPL credit line used for o2
unsupported method CRYPTO, known: [BNPL, CARD, UPI, WALLET]
```

- `PaymentProcessor` ek **strategy** hai. Har method ka poora logic (pay, refund capability) uski apni class mein; doosra `switch` bhi `supportsPartialRefund()` ban ke class mein chala gaya.
- `PaymentService` ek **registry** (`Map<String, PaymentProcessor>`) rakhta hai. BNPL aaya toh is class ki ek bhi line nahi badli: closed. Nayi class aayi: open.
- Modification hua kahan? Sirf wiring line mein (`List.of(...)`), jise **composition root** kehte hain. OCP ka matlab "kahin kuch nahi badlega" nahi hai. Matlab hai ki badlav ek predictable, low-risk jagah ho. Spring mein wo line bhi nahi likhni padti.
- `toUnmodifiableMap` duplicate key pe turant fail karta hai. Do processors galti se same key bolein toh startup pe pata chalega, production mein nahi (Trap 4).

### Spring mein OCP: `List` aur `Map` injection

```java nocheck
public interface PaymentProcessor {
    String method();
    String pay(String orderId, long paise);
}

@Component
class UpiProcessor implements PaymentProcessor { /* ... */ }

@Component
class BnplProcessor implements PaymentProcessor { /* ... */ }   // new feature = new bean, nothing else

@Service
class PaymentService {
    private final Map<String, PaymentProcessor> byMethod;

    PaymentService(List<PaymentProcessor> processors) {          // every PaymentProcessor bean in the context
        this.byMethod = processors.stream()
                .collect(Collectors.toUnmodifiableMap(PaymentProcessor::method, Function.identity()));
    }
}
```

- `List<PaymentProcessor>` mein container saare matching beans daal deta hai. Order matter karta ho (filter/validation chain), toh `@Order` ya `Ordered` lagao.
- `Map<String, PaymentProcessor>` bhi seedha inject ho sakta hai, par uski key **bean name** hoti hai (`upiProcessor`), tumhara business key (`"UPI"`) nahi. Isliye upar wala explicit `method()` key zyada safe hai (Trap 2).
- Plugin ko config se on/off karna ho toh Spring Boot ka `@ConditionalOnProperty`.
- Spring khud OCP pe bana hai: `HandlerInterceptor`, servlet `Filter`, `HttpMessageConverter`, `BeanPostProcessor`, auto-configuration. Framework ka code badle bina tum behaviour jodte ho. JDK mein `Collections.sort(list, comparator)`: sorting algorithm closed, ordering open. Aur `ServiceLoader` plugins ko `META-INF/services` (ya `module-info` ke `provides ... with`) se dhoondhta hai.

### OCP ki seemayein

- **Har axis pe closed hona impossible hai.** Tum sirf un changes ke against close karte ho jo expected hain. Payment methods ke against closed `PaymentService` "split payment" (ek order, do methods) ke liye phir bhi badlega, aur wo theek hai.
- **Closed set pe `switch` theek hai.** [lld-01](#/topic/lld-01) wala sealed interface + pattern-matching `switch`: types fixed hon aur naye *operations* zyada aayein, toh compiler exhaustiveness check karta hai. OCP ka dushman bikhra hua String/enum type-code `switch` hai, har `switch` nahi.
- **Bug fix modification hai, aur allowed hai.** OCP naye features ke baare mein hai, galat code ko sahi karne ke baare mein nahi.
- **Sabse sasta extension data hai.** Naya subscription plan = config ki ek row (naam, price), nayi class nahi. Billing example mein yahi karenge.

## L: Liskov Substitution Principle

Barbara Liskov ne 1987 ke keynote *Data Abstraction and Hierarchy* mein ye idea diya, aur 1994 mein Jeannette Wing ke saath *A Behavioral Notion of Subtyping* paper mein formal banaya. Seedhe shabdon mein: **jo code base type ke saath sahi chalta hai, wo kisi bhi subtype ke saath bhi sahi chale, bina subtype ka naam jaane.**

Key word hai **behavioural** subtyping. Compiler sirf signatures check karta hai: [java-04](#/topic/java-04) ke override rules (access wider ho sakta hai, checked exceptions narrower, return type covariant). Wo rules LSP ka signature wala hissa hain. Behaviour ka vaada, yaani **contract**, compiler nahi dekhta. Wo tumhari zimmedari hai.

### Contract ke rules

| Rule | Matlab | Violation ka example |
|---|---|---|
| Precondition **strengthen** nahi | Subtype input pe base se zyada sharten nahi laga sakta | Base har cart total accept kare, child Rs 500 se kam pe exception phenke |
| Postcondition **weaken** nahi | Subtype output ki guarantee base se kam nahi kar sakta | Base "price kabhi negative nahi" promise kare, child negative de |
| Invariants preserve | Base ke hamesha-true rules child mein bhi true | Rectangle mein width aur height independent hain |
| History constraint | Child aisa state change na kare jo base allow nahi karta | Immutable `Money` ka mutable subclass |
| Naye exceptions nahi | Caller jo handle nahi karta, wo exception subtype nahi laata | `add()` pe `UnsupportedOperationException` |

Meyer ke *Design by Contract* ka short form yaad rakho: subtype **zyada maang nahi sakta, kam de nahi sakta**. Precondition weaken karna (zyada inputs accept karna) aur postcondition strengthen karna (zyada guarantee dena) dono allowed hain.

### Classic: Rectangle aur Square

```java
public class RectangleSquare {
    static class Rectangle {
        protected int width, height;

        void setWidth(int w)  { this.width = w; }       // contract: changes ONLY the width
        void setHeight(int h) { this.height = h; }      // contract: changes ONLY the height
        int area() { return width * height; }
    }

    static class Square extends Rectangle {             // "a square IS-A rectangle", says maths
        @Override void setWidth(int w)  { this.width = w; this.height = w; }   // keeps the sides equal
        @Override void setHeight(int h) { this.width = h; this.height = h; }
    }

    // Written against Rectangle's contract, by someone who never heard of Square
    static void resizeBanner(Rectangle r) {
        r.setWidth(5);
        r.setHeight(4);
        if (r.area() != 20) throw new IllegalStateException("expected area 20 but got " + r.area());
        System.out.println("banner ok, area " + r.area());
    }

    public static void main(String[] args) {
        resizeBanner(new Rectangle());                   // banner ok, area 20
        try {
            resizeBanner(new Square());
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());          // expected area 20 but got 16
        }
    }
}
```

Maths mein square ek rectangle hai. Par **mutable** `Rectangle` ka contract hai "`setHeight` sirf height badalta hai", aur `Square` ye vaada nibha hi nahi sakta. English ka is-a test pass, behaves-like test fail ([lld-01](#/topic/lld-01) mein isi ka preview tha). `resizeBanner` likhne wale ne kuch galat nahi kiya; galti hierarchy ki hai.

Fix: problem ki jad mutability hai. Immutable shapes mein koi setter hi nahi, toh tootne wala vaada bhi nahi:

```java
public class ShapesFixed {
    sealed interface Shape permits Rect, Square {
        int area();
    }

    // Immutable: there is no setter whose promise a square could break
    record Rect(int width, int height) implements Shape {
        public int area() { return width * height; }
        Rect withHeight(int h) { return new Rect(width, h); }      // a new value, not a mutation
    }

    record Square(int side) implements Shape {
        public int area() { return side * side; }
        Rect asRect() { return new Rect(side, side); }             // conversion is explicit
    }

    public static void main(String[] args) {
        Shape[] shapes = { new Rect(5, 4), new Square(4) };
        for (Shape s : shapes) System.out.println(s + " area " + s.area());
        System.out.println(new Square(4).asRect().withHeight(5));  // Rect[width=4, height=5]
    }
}
```

`Rect` aur `Square` ab siblings hain, parent-child nahi; dono `Shape` ka chhota contract (`area()`) poora nibhaate hain. Bonus: records implicitly `final` hain aur `extends` clause le hi nahi sakte, toh `record Square extends Rect` likhna compile hi nahi hota. Galat hierarchy banane ka raasta hi band.

### Realistic violation: discount ka contract

```java
import java.util.*;

public class DiscountContracts {
    /**
     * Contract: accepts ANY total >= 0 and returns a price p where 0 <= p <= total.
     */
    interface Discount {
        long apply(long totalPaise);
    }

    static final class PercentOff implements Discount {
        private final int pct;
        PercentOff(int pct) { this.pct = pct; }
        @Override public long apply(long total) { return total - total * pct / 100; }
    }

    // Violation 1: strengthens the precondition (rejects totals the contract allowed)
    static final class FestiveOffer implements Discount {
        @Override public long apply(long total) {
            if (total < 50_000) throw new IllegalArgumentException("festive offer needs Rs 500+");
            return total - 10_000;
        }
    }

    // Violation 2: weakens the postcondition (the price can go below zero)
    static final class FlatCashback implements Discount {
        @Override public long apply(long total) { return total - 20_000; }
    }

    // Written against the interface: picks the best price, trusts the contract
    static long bestPrice(long total, List<Discount> offers) {
        long best = total;
        for (Discount d : offers) best = Math.min(best, d.apply(total));
        return best;
    }

    public static void main(String[] args) {
        System.out.println(bestPrice(80_000, List.of(new PercentOff(10), new FestiveOffer())));   // 70000
        System.out.println(bestPrice(15_000, List.of(new PercentOff(10), new FlatCashback())));   // -5000
        try {
            bestPrice(30_000, List.of(new PercentOff(10), new FestiveOffer()));
        } catch (IllegalArgumentException e) {
            System.out.println("checkout crashed: " + e.getMessage());
        }
    }
}
```

`bestPrice` ne sirf interface ka vaada maana. `FestiveOffer` ne precondition strengthen ki, toh Rs 300 ke cart pe poora checkout crash. `FlatCashback` ne postcondition weaken ki, toh price `-5000` paise: company ulta customer ko Rs 50 de rahi hai. Dono classes compile hoti hain, dono "unit tests" mein theek lagti hain; bug sirf tab dikhta hai jab koi teesra code base contract pe bharosa karta hai.

Ab asli khatra dekho. Team "quick fix" karti hai: `if (d instanceof FestiveOffer && total < 50_000) continue;`. Ab `bestPrice` ko har subtype ka naam pata hai, aur har naye offer pe ye method badlega. **LSP toota, toh OCP bhi saath gaya.** Apni hi hierarchy pe `instanceof` checks LSP violation ka sabse bada signal hain.

Fix: subtypes contract nibhaayein. `FestiveOffer` eligible na ho toh `total` wapas kare (discount nahi lagna bhi valid answer hai), `FlatCashback` `Math.max(0, total - 20_000)` de. Aur agar eligibility sach mein business concept hai, toh use **base contract mein lao** (`boolean appliesTo(long total)`), taaki saari implementations aur saare callers ek hi rule maanein.

### JDK ka apna tension: `List.of` aur optional operations

```java
import java.util.*;

public class OptionalOps {
    // Looks innocent: the parameter type is List, and List has add()
    static List<String> withDefaultTag(List<String> tags) {
        tags.add("new-arrival");
        return tags;
    }

    public static void main(String[] args) {
        System.out.println(withDefaultTag(new ArrayList<>(List.of("sale"))));   // [sale, new-arrival]

        List<List<String>> inputs = List.of(
                List.of("sale"),                                             // immutable
                Arrays.asList("sale"),                                       // fixed-size view of an array
                Collections.unmodifiableList(new ArrayList<>(List.of("sale"))));
        for (List<String> in : inputs) {
            try {
                withDefaultTag(in);
            } catch (UnsupportedOperationException e) {
                System.out.println(in.getClass().getName() + " -> " + e);
            }
        }
    }
}
```

Output (JDK 25):

```text
[sale, new-arrival]
java.util.ImmutableCollections$List12 -> java.lang.UnsupportedOperationException
java.util.Arrays$ArrayList -> java.lang.UnsupportedOperationException
java.util.Collections$UnmodifiableRandomAccessList -> java.lang.UnsupportedOperationException
```

Teeno `List` hain, teeno `add` pe fail. Kya JDK LSP tod raha hai? **Technically nahi.** `Collection` aur `List` ke Javadoc mein `add` ko *optional operation* likha hai: "@throws UnsupportedOperationException if the add operation is not supported by this list". Base contract hi itna dheela hai ki "add ho bhi sakta hai, exception bhi aa sakta hai", toh ye implementations contract ke andar hain.

Par design tension real hai. Type se pata nahi chalta ki list mutable hai ya nahi; bug sirf runtime pe dikhta hai, aksar tab jab kisi ne doosri file mein `new ArrayList<>(...)` ko `List.of(...)` se badal diya. Farak samjho: [lld-01](#/topic/lld-01) ke `ReadOnlyList extends ArrayList` mein base `ArrayList` ka contract "add hamesha kaam karega" hai, toh wahan child ka `add` throw karna **sach mein** LSP violation hai. Violation hai ya nahi, ye base type ke contract pe depend karta hai.

Practical rules:

- Parameters ko mutate mat karo. Copy banao aur naya result do: `List<String> out = new ArrayList<>(tags); out.add("new-arrival"); return out;`
- Mutable collection chahiye toh khud banao, caller ke bharose mat raho.
- Return karte waqt unmodifiable dena achha hai (encapsulation), bas callers ko ye pata ho.

### Behtar hierarchy se fix

- **Capability ko type mein lao.** Kotlin ne yahi kiya: read-only `List` aur `MutableList` alag types hain. Jo function sirf padhta hai wo `List` leta hai, aur compiler `add` call hi nahi karne deta.
- **"Kuch subtypes ye nahi kar sakte" = alag interface.** Har `PaymentMethod` pe `refund()` hai aur `CashOnDelivery.refund()` exception phenkta hai? `Refundable` ko alag interface banao (agle section mein code). Ye ISP ka raasta hai.
- **Mutability kam karo.** Immutable value types mein history constraint aur invariant wale violations apne aap kam ho jaate hain.
- **Code reuse ke liye `extends` mat karo.** Composition lo ([lld-03](#/topic/lld-03)).

## I: Interface Segregation Principle

Martin: *"Clients should not be forced to depend upon interfaces that they do not use."* Seedhe shabdon mein: **interface ko client ki zaroorat ke hisaab se kaato, implementation ki shape ke hisaab se nahi.** Fat interface wo hai jo saare clients ki saari zarooraton ka union ban jaaye.

### Fat interface ka dard

Textbook example, kyunki ye interview mein seedha poocha jaata hai:

```java
public class FatWorker {
    interface Worker {                       // one interface for every kind of worker
        void work();
        void eat();
        void attendStandup();
    }

    static final class Developer implements Worker {
        @Override public void work() { System.out.println("writing code"); }
        @Override public void eat() { System.out.println("lunch break"); }
        @Override public void attendStandup() { System.out.println("yesterday I..."); }
    }

    static final class AssemblyRobot implements Worker {
        @Override public void work() { System.out.println("welding"); }
        @Override public void eat() { throw new UnsupportedOperationException("robots don't eat"); }
        @Override public void attendStandup() { }                // silently does nothing
    }

    public static void main(String[] args) {
        Worker[] shift = { new Developer(), new AssemblyRobot() };
        for (Worker w : shift) w.work();
        try {
            for (Worker w : shift) w.eat();                     // the canteen scheduler
        } catch (UnsupportedOperationException e) {
            System.out.println("lunch scheduler crashed: " + e.getMessage());
        }
    }
}
```

Output: `writing code`, `welding`, `lunch break`, `lunch scheduler crashed: robots don't eat`.

`AssemblyRobot` ko `eat()` likhna pada. Usne exception phenka (canteen scheduler crash, yaani LSP toota) aur `attendStandup()` khali chhod diya (silent no-op, jo aur khatarnaak hai kyunki koi error hi nahi aata). **Root cause ISP hai**: interface mein un clients ke methods hain jinka robot se koi lena-dena nahi. ISP aur LSP aksar saath tootte hain: fat interface → dummy implementations → toote hue contracts.

Fix: role interfaces. `Workable { work() }`, `Eater { eat() }`, `StandupAttendee { attendStandup() }`. `Developer` teeno implement kare, robot sirf `Workable`. Canteen scheduler `List<Eater>` leta hai, toh robot wahan pahunch hi nahi sakta.

Fat interface ke aur symptoms:

- Har implementation, fake aur decorator ko **saare** methods likhne padte hain, chahe use do hi chahiye.
- Ek method ka signature badla, toh saare clients recompile aur retest, chahe wo method kabhi use na karein.
- Clients ke paas zaroorat se zyada power: report banane wali service `delete()` bhi call kar sakti hai.

### Role interfaces: `Reader`/`Writer` split

Martin Fowler isko **header interface vs role interface** kehte hain. Header interface class ke saare public methods ki copy hota hai (`OrderStore` ke 15 methods). Role interface ek client ka nazariya hota hai: "mujhe sirf padhna hai".

```java
import java.util.*;

public class SegregatedRepos {
    record Order(String id, String customer, long totalPaise) {}

    // Role interfaces: each client sees only the operations it uses
    interface OrderReader {
        Optional<Order> findById(String id);
        List<Order> findByCustomer(String customer);
    }

    interface OrderWriter {
        void save(Order order);
        void delete(String id);
    }

    // The primary store plays both roles
    static final class InMemoryOrderStore implements OrderReader, OrderWriter {
        private final Map<String, Order> rows = new LinkedHashMap<>();

        @Override public Optional<Order> findById(String id) { return Optional.ofNullable(rows.get(id)); }
        @Override public List<Order> findByCustomer(String c) {
            return rows.values().stream().filter(o -> o.customer().equals(c)).toList();
        }
        @Override public void save(Order order) { rows.put(order.id(), order); }
        @Override public void delete(String id) { rows.remove(id); }
    }

    // A cache in front of the reads: implements 2 methods, not 4, and never has to fake a save()
    static final class CachingOrderReader implements OrderReader {
        private final OrderReader source;
        private final Map<String, Optional<Order>> byId = new HashMap<>();
        int misses;

        CachingOrderReader(OrderReader source) { this.source = source; }

        @Override public Optional<Order> findById(String id) {
            return byId.computeIfAbsent(id, k -> { misses++; return source.findById(k); });
        }
        @Override public List<Order> findByCustomer(String c) { return source.findByCustomer(c); }
    }

    // Reporting depends on the read role only: it cannot delete an order, even by mistake
    static final class SpendReport {
        private final OrderReader orders;
        SpendReport(OrderReader orders) { this.orders = orders; }

        long totalSpent(String customer) {
            return orders.findByCustomer(customer).stream().mapToLong(Order::totalPaise).sum();
        }
    }

    // Checkout depends on the write role only
    static final class Checkout {
        private final OrderWriter orders;
        Checkout(OrderWriter orders) { this.orders = orders; }

        void place(String id, String customer, long paise) { orders.save(new Order(id, customer, paise)); }
    }

    public static void main(String[] args) {
        InMemoryOrderStore store = new InMemoryOrderStore();
        Checkout checkout = new Checkout(store);
        checkout.place("o1", "asha", 42_000);
        checkout.place("o2", "asha", 8_000);
        checkout.place("o3", "ravi", 15_000);

        CachingOrderReader cached = new CachingOrderReader(store);
        System.out.println(new SpendReport(cached).totalSpent("asha"));   // 50000
        cached.findById("o1");
        cached.findById("o1");
        System.out.println("cache misses: " + cached.misses);              // cache misses: 1
    }
}
```

- `SpendReport` ke paas sirf `OrderReader` hai; `delete` call karna compile hi nahi hoga. Least privilege, compile time pe.
- `CachingOrderReader` ko 2 methods likhne pade, 4 nahi, aur `save` ka koi dummy nahi.
- Ek hi object (`InMemoryOrderStore`) dono roles khel sakta hai. **ISP interfaces ko kaatta hai, objects ko nahi.**
- Kal read side ko read replica ya cache pe shift karna ho, toh sirf `OrderReader` ki nayi implementation chahiye. CQRS (command/query alag) isi idea ka bada roop hai.

LSP section ka refund wala case bhi isi tarah sulajhta hai. Capability ko alag role interface banao:

```java
public class RefundSplit {
    interface PaymentMethod {
        String pay(String orderId, long paise);
    }

    interface Refundable {                                        // a capability, not every method has it
        String refund(String txnId, long paise);
    }

    record Upi(String vpa) implements PaymentMethod, Refundable {
        public String pay(String orderId, long paise) { return "UPI " + vpa + " paid for " + orderId; }
        public String refund(String txnId, long paise) { return "UPI refund of " + paise + " for " + txnId; }
    }

    record CashOnDelivery() implements PaymentMethod {            // simply does not claim to refund
        public String pay(String orderId, long paise) { return "collect cash for " + orderId; }
    }

    // Asks for exactly the role it needs: a CashOnDelivery cannot even be passed in
    static String refundOrder(Refundable method, String txnId, long paise) {
        return method.refund(txnId, paise);
    }

    public static void main(String[] args) {
        System.out.println(refundOrder(new Upi("asha@upi"), "T1", 49_900));   // UPI refund of 49900 for T1
        // refundOrder(new CashOnDelivery(), "T2", 100);   // compile error: CashOnDelivery is not Refundable
        PaymentMethod cod = new CashOnDelivery();
        System.out.println(cod.pay("o2", 100) + ", refundable? " + (cod instanceof Refundable));
    }
}
```

Commented line uncomment karo toh compiler bolta hai: `incompatible types: CashOnDelivery cannot be converted to Refundable`. Jo bug pehle runtime exception tha, wo ab compile error hai.

### Spring aur JDK mein ISP

- **Spring Data**: `Repository<T, ID>` ek khaali marker interface hai, aur capabilities alag interfaces mein hain: `CrudRepository`, `ListCrudRepository`, `PagingAndSortingRepository`. Spring Data 3 se `PagingAndSortingRepository` `CrudRepository` ko extend nahi karta, yaani sorting chahiye toh poora CRUD saath aana zaroori nahi. Sirf read methods expose karne hon toh apna interface banao:

```java nocheck
@NoRepositoryBean
interface ReadOnlyRepository<T, ID> extends Repository<T, ID> {
    Optional<T> findById(ID id);
    List<T> findAll();
}

interface OrderReadRepository extends ReadOnlyRepository<OrderEntity, Long> {
    List<OrderEntity> findByCustomerId(Long customerId);    // derived query
}
```

- **`ApplicationContext`** khud chhote interfaces ka jod hai: `ApplicationEventPublisher`, `MessageSource`, `EnvironmentCapable`, `ListableBeanFactory`, `ResourcePatternResolver`. Service ko sirf event publish karna hai toh `ApplicationEventPublisher` inject karo, poora `ApplicationContext` nahi. Dependency chhoti, intent saaf, test mein fake ek lambda.
- **JDK functional interfaces** (`Supplier`, `Predicate`, `Comparator`, `Runnable`) ek method wale role interfaces hain. Isi wajah se inke fakes ek lambda mein ban jaate hain.

### Java `Collection` ki optional operations: ISP ka trade-off

Java Collections ke designers ne yahan jaan-boojh ke ISP follow nahi kiya. JDK ke *Collections API Design FAQ* mein seedha sawaal hai: immutability ke liye alag interfaces kyun nahi banaye, taaki optional operations ki zaroorat na pade? Jawab: modifiable/unmodifiable, fixed-size/variable-size, append-only jaise har combination ka interface banao toh interfaces ki sankhya phat jaati, aur phir bhi kuch cases ke liye runtime exception chahiye hota. Toh unhone chhota API chuna aur `UnsupportedOperationException` ki keemat maan li.

Interview point: **ISP ek trade-off hai, type safety vs interfaces ki ginti.** Kotlin ne read-only/mutable split chuna, Java ne optional operations. Dono reasonable hain. Tumhare domain mein agar ek capability (refund, delete, write) kuch implementations ke paas nahi hai aur uska galat call costly hai, toh alag interface. Agar bas ek rare edge case hai, toh documented contract bhi chal jaata hai.

## D: Dependency Inversion Principle

Martin ki definition ke do hisse:

1. High-level modules low-level modules pe depend na karein. **Dono abstractions pe depend karein.**
2. Abstractions details pe depend na karein. **Details abstractions pe depend karein.**

**High-level = policy**: business rule, jaise "har mahine sales report banao aur publish karo". **Low-level = detail**: MySQL, S3, SMTP, Kafka, vendor SDK. Policy zyada stable aur zyada valuable hai; details zyada badalti hain (vendor switch, version upgrade, cloud migration). Toh stable cheez badalne wali cheez pe nahi tikni chahiye.

### Violation: policy detail se bandhi hui

```java
import java.time.YearMonth;
import java.util.*;

public class ReportBefore {
    static class MySqlSalesDao {                                    // low-level detail
        List<Long> amountsFor(YearMonth month) {
            // real code: JDBC connection, SQL, ResultSet...
            return List.of(120_000L, 80_000L);
        }
    }

    static class S3Uploader {                                       // low-level detail
        void put(String bucket, String key, String body) {
            // real code: AWS SDK client, credentials, retries...
            System.out.println("PUT s3://" + bucket + "/" + key);
        }
    }

    static class MonthlyReportService {                             // high-level policy
        private final MySqlSalesDao dao = new MySqlSalesDao();      // hard-wired to MySQL
        private final S3Uploader s3 = new S3Uploader();             // hard-wired to S3

        void publish(YearMonth month) {
            long total = dao.amountsFor(month).stream().mapToLong(Long::longValue).sum();
            s3.put("prod-reports", "sales-" + month + ".csv", "month,total_paise\n" + month + "," + total);
        }
    }

    public static void main(String[] args) {
        new MonthlyReportService().publish(YearMonth.of(2026, 11));   // PUT s3://prod-reports/sales-2026-11.csv
    }
}
```

Symptoms:

- **Unit test?** MySQL aur AWS credentials chahiye. Test slow, flaky, aur CI mein secrets ka jhanjhat.
- **S3 se GCS ya local disk** pe jaana = business class kholo. "Report kaise banti hai" aur "kahan upload hoti hai" ek saath badalte hain.
- **Compile-time arrow** policy → detail: AWS SDK ka major upgrade aaya toh reporting module bhi recompile aur retest.

### Refactor: interface policy ke paas, detail us interface ko implement kare

```java
import java.time.YearMonth;
import java.util.*;

public class ReportAfter {
    // ---------- reporting module: the policy AND the interfaces it needs ----------
    interface SalesSource {                                           // named in the policy's language
        List<Long> amountsFor(YearMonth month);
    }

    interface ReportPublisher {
        void publish(String name, String csv);
    }

    static final class MonthlyReportService {
        private final SalesSource sales;
        private final ReportPublisher publisher;

        MonthlyReportService(SalesSource sales, ReportPublisher publisher) {   // constructor injection
            this.sales = Objects.requireNonNull(sales);
            this.publisher = Objects.requireNonNull(publisher);
        }

        void publish(YearMonth month) {
            long total = sales.amountsFor(month).stream().mapToLong(Long::longValue).sum();
            publisher.publish("sales-" + month + ".csv", "month,total_paise\n" + month + "," + total);
        }
    }

    // ---------- infrastructure module: details depend on the policy's interfaces ----------
    static final class JdbcSalesSource implements SalesSource {
        @Override public List<Long> amountsFor(YearMonth month) {
            return List.of(120_000L, 80_000L);                        // real code: JDBC / JPA
        }
    }

    static final class S3ReportPublisher implements ReportPublisher {
        private final String bucket;
        S3ReportPublisher(String bucket) { this.bucket = bucket; }

        @Override public void publish(String name, String csv) {
            System.out.println("PUT s3://" + bucket + "/" + name);    // real code: AWS SDK
        }
    }

    // ---------- test double: a fake that records instead of uploading ----------
    static final class RecordingPublisher implements ReportPublisher {
        final Map<String, String> published = new LinkedHashMap<>();
        @Override public void publish(String name, String csv) { published.put(name, csv); }
    }

    public static void main(String[] args) {
        // "Unit test": no database, no AWS account, runs in milliseconds
        RecordingPublisher fake = new RecordingPublisher();
        new MonthlyReportService(month -> List.of(100L, 250L), fake).publish(YearMonth.of(2026, 11));
        System.out.println(fake.published.get("sales-2026-11.csv").lines().toList());
        // [month,total_paise, 2026-11,350]

        // Production wiring: the only place that names concrete classes (Spring does this for you)
        new MonthlyReportService(new JdbcSalesSource(), new S3ReportPublisher("prod-reports"))
                .publish(YearMonth.of(2026, 11));   // PUT s3://prod-reports/sales-2026-11.csv
    }
}
```

**"Inversion" kis cheez ka hua?** Runtime pe call ab bhi policy se S3 tak hi jaati hai. Jo palta hai wo hai **source-code dependency aur interface ki ownership**. `ReportPublisher` reporting module ka hai, uski language mein ("report publish karo"), aur S3 wala code us interface ko implement karta hai. Ab arrow detail se policy ki taraf hai:

```mermaid
flowchart LR
    subgraph Before
        R1[MonthlyReportService] --> D1[MySqlSalesDao]
        R1 --> S1[S3Uploader]
    end
    subgraph After
        R2[MonthlyReportService] --> I1[SalesSource]
        R2 --> I2[ReportPublisher]
        D2[JdbcSalesSource] -. implements .-> I1
        S2[S3ReportPublisher] -. implements .-> I2
    end
```

Agar interface ka naam aur shape detail jaisi hoti (`S3Client` with `putObject(bucket, key, bytes)`), toh policy ab bhi S3 ke concepts (bucket, key) mein soch rahi hoti. Inversion adhoora reh jaata. Interface **client ki zaroorat** se design karo, implementation ki shape se nahi (yahi ISP bhi kehta hai).

JDK mein sabse bada example JDBC hai: tumhara code `javax.sql.DataSource` aur `java.sql.Connection` interfaces pe depend karta hai, aur MySQL/PostgreSQL drivers unhe implement karte hain. Logging mein SLF4J API (abstraction) aur Logback (detail) bhi yahi pattern hai.

### DI vs DIP vs IoC

Ye teen terms interview mein mix ho jaate hain. Farak saaf rakho:

| | Kya hai | Kis level ka | Example |
|---|---|---|---|
| **DIP** (Dependency Inversion Principle) | Design principle: source-code dependencies abstractions/policy ki taraf hon | Design | `ReportPublisher` interface reporting module mein |
| **DI** (Dependency Injection) | Technique: object apni dependencies khud `new` nahi karta, bahar se leta hai (constructor, setter, field) | Code | `new MonthlyReportService(source, publisher)` |
| **IoC** (Inversion of Control) | Broad idea: control flow framework ke paas, wo tumhara code call karta hai ("don't call us, we'll call you") | Framework/architecture | Spring container beans banata aur wire karta hai; servlet container tumhara controller call karta hai; template method |

- **DI bina DIP ke**: `OrderService(MySqlOrderRepository repo)` mein injection hai, par dependency concrete detail pe hai (Trap 3).
- **DIP bina DI framework ke**: upar wala `main` manual wiring karta hai. Spring zaroori nahi; DIP design ka faisla hai, framework ka nahi.
- **IoC container DI karta hai**: DI, IoC ka ek roop hai. "Dependency Injection" naam Martin Fowler ke 2004 ke article se popular hua. Spring ke container ki poori kahani [spring-01](#/topic/spring-01) mein.

### Spring mein DIP: constructor injection

```java nocheck
@Service
class MonthlyReportService {
    private final SalesSource sales;
    private final ReportPublisher publisher;

    MonthlyReportService(SalesSource sales, ReportPublisher publisher) {   // single constructor: no @Autowired needed
        this.sales = sales;
        this.publisher = publisher;
    }
}

@Component
class JdbcSalesSource implements SalesSource { /* uses JdbcTemplate */ }

@Component
class S3ReportPublisher implements ReportPublisher { /* uses the AWS SDK client */ }
```

- Class ka ek hi constructor ho toh Spring 4.3 se `@Autowired` likhna zaroori nahi.
- Fields `final`: object hamesha poora bana hua, aur required dependencies constructor signature mein saaf dikhti hain.
- Test mein Spring context ki zaroorat nahi: `new MonthlyReportService(fakeSource, fakePublisher)`.
- **Field injection** ke nuksaan: dependencies chhupi rehti hain, fields `final` nahi ho sakte, test ke liye reflection ya Spring chahiye, aur 12 dependencies wali god class chupchaap badhti rehti hai.
- Ek interface ki kai implementations hon toh `@Primary`, `@Qualifier`, ya OCP wala `List` injection.

### Testability: fakes, stubs, mocks

DIP ka sabse turant fayda testing mein dikhta hai:

- **Stub**: fixed jawab deta hai. Upar `month -> List.of(100L, 250L)` ek lambda stub hai, aur ye isliye possible hua kyunki `SalesSource` single-method interface hai (ISP ka bonus).
- **Fake**: chhota sa *working* implementation: `RecordingPublisher`, in-memory repository. Behaviour real jaisa, infrastructure zero.
- **Mock**: interactions verify karta hai ("`publish` ek baar is naam se call hua?"), jaise Mockito.

Fakes ko bhi interface ka contract nibhana chahiye (LSP). In-memory fake duplicate key pe chupchaap overwrite kare aur real DB unique constraint pe fail kare, toh test pass aur production fail. Fake jitna contract-faithful, test utna bharosemand.

## SOLID ek saath: billing module ka refactor

Ek chhota machine-coding style problem:

1. Monthly subscription billing: plan ka price, late ho toh late fee, upar se GST 18%.
2. Invoice store karo aur customer ko notify karo (abhi sirf email).
3. Round ke end ka twist: **"student discount aur WhatsApp notification add karo."**

### Version 0: sab ek method mein

```java
public class BillingBefore {
    static class BillingService {
        void billMonthly(String customer, String plan, int daysLate, String channel) {
            long amount = switch (plan) {                           // pricing
                case "BASIC" -> 49_900;
                case "PRO" -> 99_900;
                default -> throw new IllegalArgumentException("unknown plan " + plan);
            };
            if (daysLate > 0) amount += 10_000;                     // late fee
            amount += amount * 18 / 100;                            // GST
            String invoice = "INV-" + customer + "-" + amount;
            System.out.println("INSERT INTO invoices VALUES ('" + invoice + "')");   // storage
            if (channel.equals("EMAIL")) System.out.println("email " + customer + ": " + invoice);   // delivery
            else if (channel.equals("SMS")) System.out.println("sms " + customer + ": " + invoice);
            else throw new IllegalArgumentException("unknown channel " + channel);
        }
    }

    public static void main(String[] args) {
        new BillingService().billMonthly("asha", "PRO", 3, "EMAIL");
        // INSERT INTO invoices VALUES ('INV-asha-129682')
        // email asha: INV-asha-129682
    }
}
```

Chalta hai. Ab twist aaya: student discount ke liye `boolean student` parameter aur ek `if`, WhatsApp ke liye ek aur `else if`, naya plan aaye toh `switch` mein case. Har change usi method mein, har baar poora billing retest.

### Refactor, step by step

1. **S**: reasons to change pehchano. Charges ka hisaab (finance), invoice storage (platform), customer tak delivery (CRM), aur in sabko jodne wala use case. Har ek ki apni class.
2. **O**: charges ko `ChargeRule` plug-ins banao. Plan ka price `switch` se nikaal ke **data** (`Plan` record) mein daalo: naya plan = nayi row, koi code nahi.
3. **L**: `ChargeRule` aur `Notifier` ke contracts likho, aur har implementation unhe nibhaaye. Eligible nahi toh `Optional.empty()`; customer us channel pe reachable nahi toh `false`. Koi `UnsupportedOperationException` nahi.
4. **I**: store ko `InvoiceWriter` aur `InvoiceReader` mein kaato. Billing sirf likhta hai, dashboard sirf padhta hai.
5. **D**: `BillingService` sirf abstractions jaanta hai aur sab constructor se leta hai. Concrete classes sirf `main` (composition root) mein chuni jaati hain.

```mermaid
classDiagram
    class ChargeRule
    <<interface>> ChargeRule
    class Notifier
    <<interface>> Notifier
    class InvoiceWriter
    <<interface>> InvoiceWriter
    class InvoiceReader
    <<interface>> InvoiceReader
    BillingService --> InvoiceCalculator
    BillingService --> InvoiceWriter
    BillingService --> Notifier
    InvoiceCalculator --> ChargeRule
    ChargeRule <|.. LateFee
    ChargeRule <|.. Gst
    ChargeRule <|.. StudentDiscount
    Notifier <|.. EmailNotifier
    Notifier <|.. WhatsAppNotifier
    InvoiceWriter <|.. InMemoryInvoices
    InvoiceReader <|.. InMemoryInvoices
```

```java
import java.util.*;

public class BillingModule {
    // ---------- values ----------
    record Customer(String id, String name, String email, String phone, boolean student) {}   // phone may be null
    record Plan(String name, long monthlyPaise) {}               // a new plan is data, not code
    record BillingRequest(Customer customer, Plan plan, int daysLate) {}
    record Line(String label, long paise) {}

    record Invoice(String id, Customer customer, List<Line> lines) {
        Invoice { lines = List.copyOf(lines); }
        long total() { return lines.stream().mapToLong(Line::paise).sum(); }
    }

    static String rs(long paise) { return String.format("Rs %d.%02d", paise / 100, paise % 100); }

    // ---------- O: every charge is a plug-in ----------
    interface ChargeRule {
        /** Contract: a line to add, or empty when the rule does not apply. Never throws for "not eligible". */
        Optional<Line> charge(BillingRequest request, long subtotal);
    }

    static final class LateFee implements ChargeRule {
        @Override public Optional<Line> charge(BillingRequest r, long subtotal) {
            return r.daysLate() > 0 ? Optional.of(new Line("late fee", 10_000)) : Optional.empty();
        }
    }

    static final class Gst implements ChargeRule {
        @Override public Optional<Line> charge(BillingRequest r, long subtotal) {
            return Optional.of(new Line("GST 18%", subtotal * 18 / 100));
        }
    }

    // ---------- S: only turns a request into invoice lines ----------
    static final class InvoiceCalculator {
        private final List<ChargeRule> rules;                    // list order = application order

        InvoiceCalculator(List<ChargeRule> rules) { this.rules = List.copyOf(rules); }

        List<Line> linesFor(BillingRequest r) {
            List<Line> lines = new ArrayList<>();
            lines.add(new Line(r.plan().name() + " plan", r.plan().monthlyPaise()));
            long subtotal = r.plan().monthlyPaise();
            for (ChargeRule rule : rules) {
                Optional<Line> line = rule.charge(r, subtotal);
                if (line.isPresent()) {
                    lines.add(line.get());
                    subtotal += line.get().paise();
                }
            }
            return lines;
        }
    }

    // ---------- I: billing only writes, a dashboard only reads ----------
    interface InvoiceWriter {
        String nextId();
        void save(Invoice invoice);
    }

    interface InvoiceReader {
        List<Invoice> byCustomer(String customerId);
    }

    static final class InMemoryInvoices implements InvoiceWriter, InvoiceReader {
        private final Map<String, Invoice> rows = new LinkedHashMap<>();

        @Override public String nextId() { return "INV-" + (rows.size() + 1); }
        @Override public void save(Invoice invoice) { rows.put(invoice.id(), invoice); }
        @Override public List<Invoice> byCustomer(String customerId) {
            return rows.values().stream().filter(i -> i.customer().id().equals(customerId)).toList();
        }
    }

    // ---------- L: every channel keeps the same promise ----------
    interface Notifier {
        /** Contract: true if delivered, false if this customer is not reachable on this channel. */
        boolean send(Customer to, String text);
    }

    static final class EmailNotifier implements Notifier {
        @Override public boolean send(Customer to, String text) {
            System.out.println("  email " + to.email() + ": " + text);
            return true;
        }
    }

    // ---------- D: the use case sees only abstractions, given through the constructor ----------
    static final class BillingService {
        private final InvoiceCalculator calculator;
        private final InvoiceWriter invoices;
        private final List<Notifier> notifiers;

        BillingService(InvoiceCalculator calculator, InvoiceWriter invoices, List<Notifier> notifiers) {
            this.calculator = Objects.requireNonNull(calculator);
            this.invoices = Objects.requireNonNull(invoices);
            this.notifiers = List.copyOf(notifiers);
        }

        Invoice bill(BillingRequest request) {
            Invoice invoice = new Invoice(invoices.nextId(), request.customer(), calculator.linesFor(request));
            invoices.save(invoice);
            String text = invoice.id() + " for " + request.plan().name() + ": " + rs(invoice.total());
            boolean delivered = false;
            for (Notifier n : notifiers) delivered |= n.send(request.customer(), text);
            if (!delivered) System.out.println("  WARN: could not reach " + request.customer().name());
            return invoice;
        }
    }

    // ---------- the change request: two new classes, zero edits above ----------
    static final class StudentDiscount implements ChargeRule {
        @Override public Optional<Line> charge(BillingRequest r, long subtotal) {
            return r.customer().student() ? Optional.of(new Line("student 50%", -subtotal / 2)) : Optional.empty();
        }
    }

    static final class WhatsAppNotifier implements Notifier {
        @Override public boolean send(Customer to, String text) {
            if (to.phone() == null) return false;                 // not reachable: report it, don't throw
            System.out.println("  whatsapp " + to.phone() + ": " + text);
            return true;
        }
    }

    public static void main(String[] args) {
        InMemoryInvoices store = new InMemoryInvoices();
        Plan pro = new Plan("PRO", 99_900);
        Customer asha = new Customer("c1", "Asha", "asha@example.com", null, false);
        Customer ravi = new Customer("c2", "Ravi", "ravi@example.com", "+91-90000-00000", true);

        System.out.println("v1:");
        BillingService v1 = new BillingService(
                new InvoiceCalculator(List.of(new LateFee(), new Gst())), store, List.of(new EmailNotifier()));
        v1.bill(new BillingRequest(asha, pro, 3));

        System.out.println("v2 (student discount + WhatsApp):");
        BillingService v2 = new BillingService(
                new InvoiceCalculator(List.of(new StudentDiscount(), new LateFee(), new Gst())),
                store, List.of(new EmailNotifier(), new WhatsAppNotifier()));
        Invoice r = v2.bill(new BillingRequest(ravi, pro, 0));
        v2.bill(new BillingRequest(asha, pro, 0));
        System.out.println("  " + r.lines());

        InvoiceReader dashboard = store;                           // a read-only client sees the read role only
        System.out.println(dashboard.byCustomer("c1").size() + " invoices for Asha");
    }
}
```

Output:

```text
v1:
  email asha@example.com: INV-1 for PRO: Rs 1296.82
v2 (student discount + WhatsApp):
  email ravi@example.com: INV-2 for PRO: Rs 589.41
  whatsapp +91-90000-00000: INV-2 for PRO: Rs 589.41
  email asha@example.com: INV-3 for PRO: Rs 1178.82
  [Line[label=PRO plan, paise=99900], Line[label=student 50%, paise=-49950], Line[label=GST 18%, paise=8991]]
2 invoices for Asha
```

v1 ka total (Rs 1296.82) version 0 jaisa hi hai, yaani refactor ne behaviour nahi badla. Twist ke liye `StudentDiscount` aur `WhatsAppNotifier` do nayi classes aayi; `BillingService`, `InvoiceCalculator` aur purane rules ki ek bhi line nahi badli, sirf `main` ki wiring. Asha ka phone nahi hai, toh WhatsApp ne `false` diya aur flow chalta raha. Ye contract ki wajah se hua, kisi `try/catch` ki wajah se nahi.

Jo jaan-boojh ke **nahi** kiya, wo bhi utna hi important hai:

- `InvoiceCalculator` ka interface nahi banaya: ek hi implementation hai aur variation expected nahi.
- `Plan` class hierarchy nahi, data hai. `BasicPlan extends Plan` ka koi fayda nahi jab farak sirf price ka ho.
- Rules ka order list ka order hai (discount → late fee → GST). Order business rule hai, toh wiring mein explicit rakha, kisi magic sorting mein nahi.
- Ye single-threaded hai: `nextId()` ka `rows.size() + 1` do threads mein same id de sakta hai. Concurrent version mein `AtomicLong` counter ya DB sequence ([mt track](#/track/mt)).

## Principle → smell → fix

| Principle | Code mein smell | Fix |
|---|---|---|
| **S** | God class; constructor mein 8+ dependencies; kai teams ek hi file badalti hain; class ki description mein teen "aur" | Actor ke hisaab se classes; service sirf orchestrate kare; side effects events se alag |
| **S** (ulta) | Ek chhote change ke liye 6 classes chhuni padein (shotgun surgery) | Jo ek hi wajah se badalta hai, use saath rakho |
| **O** | Type pe `switch`/`if-else` jo har feature ke saath badhe; same `switch` kai jagah copy | Strategy + registry (`Map<key, Handler>`), polymorphism, ya config/data |
| **L** | Apni hierarchy pe `instanceof` checks; `UnsupportedOperationException`; khali overrides; "is subclass pe X mat call karna" wale comments | Contract likho aur nibhao; capability interfaces; immutability; `extends` ki jagah composition |
| **I** | Implementations mein dummy ya throwing methods; client ke paas zaroorat se zyada power; har fake mein 15 methods | Role interfaces (`Reader`/`Writer`, `Refundable`), client ki zaroorat ke hisaab se kaato |
| **D** | Business class mein `new MySqlDao()` / `new S3Client()`; infra ke static calls; test bina DB ke nahi chalta | Policy ke module mein interface, constructor injection, wiring sirf composition root (ya Spring) mein |

## Interview mein SOLID kaise bolein

**Buzzword dumping mat karo.** "Maine SOLID follow kiya hai: SRP, OCP, LSP..." interviewer ke liye shor hai; ye toh har koi bolta hai. Jo cheez signal deti hai wo hai **decision + reason + kaunsa change aasaan hua**:

- "Pricing ko `PricingStrategy` ke peeche rakha kyunki aapne weekend rates ka zikr kiya tha. Naya rate = nayi class, `ParkingLot` untouched. Ye open/closed hai."
- "`Notifier` ka contract hai ki unreachable customer pe `false` return kare. Isliye koi bhi naya channel `BillingService` ko crash nahi kar sakta."
- "`InvoiceCalculator` ka interface nahi banaya. Ek hi implementation hai; zaroorat aayi toh extract karna do minute ka kaam hai."

Aakhri wala line sabse strong signal hai: tum abstraction ki **keemat** bhi samajhte ho (ek extra file, ek extra hop, padhne mein mehnat). Principle ka naam bolo ya na bolo, reasoning zaroor bolo.

Change request aaye ("ab X add karo") toh code se pehle bolo kahan change hoga: "ek nayi `ChargeRule` class aur wiring mein ek entry". Agar design mein bada edit lagta hai, toh imaandari se bolo kyun, aur kaunsa refactor karoge. Ye bhi achha signal hai.

::: interview
"SOLID explain karo" seedha poocha jaaye toh har principle pe ek line aur **apne kaam se** ek example, 2 minute mein. Jaise: "S: hamari `OrderService` mein pricing, notification aur export ek saath the; finance ke change se CRM ka email toot gaya, tab humne actors ke hisaab se toda. O: payment methods `List<PaymentProcessor>` se inject hote hain, BNPL ek naya bean tha. L: ek gateway partial refund pe exception phenkta tha, toh humne `supportsPartialRefund()` contract mein daala. I: reporting service ko sirf read repository milti hai. D: services interfaces pe depend karti hain jo unhi ke package mein hain; tests in-memory fakes pe chalte hain." Definitions ratne se zyada ye stories yaad rakhne layak hain.
:::

## Over-application: jab SOLID khud problem ban jaaye

1. **Har class ka interface.** `OrderService` + `OrderServiceImpl`, jab ek hi implementation ho aur variation expected na ho. Purani wajahen ab kamzor hain: Spring Boot by default CGLIB class proxies banata hai ([java-04](#/topic/java-04)), aur Mockito concrete classes bhi mock kar leta hai. Interface **boundaries** pe lagao (infra, plugins, external systems), har class pe nahi.
2. **Premature abstraction / speculative generality.** Ek payment method ke liye `PaymentProcessorFactoryProvider`. Fowler ki *Refactoring* mein ye ek code smell hai. **Rule of three**: teesri baar milti-julti cheez aaye tab abstract karo, ya jab requirement khud bole.
3. **Class explosion.** SRP ko "ek method per class" samajhna. Ek flow samajhne ke liye 12 files kholni padein, toh cohesion gayi.
4. **Ek `if` ke liye strategy hierarchy.** `if (express) fee += 5_000` ke liye `DeliveryFeeStrategy` aur teen classes, jab tak doosra variant aaya hi nahi.
5. **Galat side ke interfaces (naqli DIP).** `IS3Client` jo S3 SDK ke methods mirror kare. Policy ab bhi detail ki shape pe tiki hai. Interface policy ki language mein: `ReportPublisher.publish(...)`.
6. **DRY ko SRP se upar rakhna.** Alag actors ka milta-julta code jabardasti ek helper mein (`Employee.regularHours()` wala haadsa).
7. **Gehri hierarchies.** 4 level ki abstract base classes "reuse" ke liye. Chhote interfaces + composition behtar ([lld-03](#/topic/lld-03)).

::: warn
Machine-coding round mein time sabse badi constraint hai. 90 minute mein **chalta hua code > perfect abstractions**. Practical order: pehle seedha concrete code jo ek end-to-end scenario chalaye; phir sirf un 1–2 axes pe interface jo requirement mein "badlega" bole gaye; aakhir mein twist ke liye nayi class. Poora time plan [lld-04](#/topic/lld-04) mein.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `Arrays.asList` pe `set` aur `add`

```java
import java.util.*;

public class Trap1 {
    public static void main(String[] args) {
        String[] arr = {"a", "b", "c"};
        List<String> list = Arrays.asList(arr);
        list.set(0, "z");
        System.out.println(arr[0]);
        list.add("d");
        System.out.println(list);
    }
}
```

**Answer: pehle `z` print hota hai, phir `java.lang.UnsupportedOperationException`** (stack trace `AbstractList.add` se). `Arrays.asList` array ka fixed-size **view** hai: `set` seedha array mein likhta hai, par size nahi badal sakta. Ek hi `List` type ke teen capability levels hain: `ArrayList` (sab kuch), `Arrays.asList` (`set` haan, `add`/`remove` nahi), `List.of` (kuch nahi). Ye sab sirf runtime pe pata chalta hai, isliye inputs ko mutate mat karo.

### Trap 2: `Map` injection ki keys

```java nocheck
@Component class UpiProcessor implements PaymentProcessor { /* method() returns "UPI" */ }
@Component class CardProcessor implements PaymentProcessor { /* method() returns "CARD" */ }

@Service
class PaymentService {
    private final Map<String, PaymentProcessor> processors;

    PaymentService(Map<String, PaymentProcessor> processors) { this.processors = processors; }

    String pay(String method, String orderId, long paise) {
        return processors.get(method).pay(orderId, paise);        // called with method = "UPI"
    }
}
```

**Answer: `NullPointerException`.** Spring jo `Map<String, PaymentProcessor>` inject karta hai uski keys **bean names** hain: `upiProcessor`, `cardProcessor`. `get("UPI")` null deta hai. Fix: `List<PaymentProcessor>` inject karke `method()` se apna map banao (OCP section wala code), jo duplicate key pe startup pe hi fail ho. `@Component("UPI")` se bean ka naam business key bana dena bhi chalta hai, par wo naming pe tika hua nazuk hack hai.

### Trap 3: "Constructor injection hai, toh DIP ho gaya"

```java nocheck
@Repository
class MySqlOrderRepository { /* JDBC code */ }

@Service
class OrderService {
    private final MySqlOrderRepository repository;                // injected by Spring

    OrderService(MySqlOrderRepository repository) { this.repository = repository; }
}
```

**Answer: DI haan, DIP nahi.** High-level `OrderService` ab bhi concrete MySQL class pe compile-time depend karta hai. Postgres pe shift ya in-memory fake ke liye `OrderService` badalni padegi. Fix: `OrderRepository` interface (order module ka, uski language mein), aur `MySqlOrderRepository implements OrderRepository`. Injection *mechanism* hai; inversion *direction* hai.

### Trap 4: registry mein duplicate key

```java
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

public class Trap4 {
    interface PaymentProcessor { String method(); }
    record UpiProcessor() implements PaymentProcessor { public String method() { return "UPI"; } }
    record UpiLiteProcessor() implements PaymentProcessor { public String method() { return "UPI"; } }   // copy-pasted

    public static void main(String[] args) {
        List<PaymentProcessor> beans = List.of(new UpiProcessor(), new UpiLiteProcessor());
        Map<String, PaymentProcessor> byMethod = beans.stream()
                .collect(Collectors.toMap(PaymentProcessor::method, Function.identity()));
        System.out.println(byMethod.keySet());
    }
}
```

**Answer: kuch print nahi hota; `java.lang.IllegalStateException: Duplicate key UPI (attempted merging values UpiProcessor[] and UpiLiteProcessor[])`.** Aur ye achhi baat hai. Spring mein ye constructor mein hota, toh application start hi nahi hoti: bug deploy pe pakda gaya. `for` loop mein `HashMap.put` se map banate toh last wala chupchaap jeet jaata, aur saari UPI payments bina kisi error ke UPI Lite pe chali jaatin. Registry banate waqt duplicate pe fail karna feature hai.

### Trap 5: compiler khush, Liskov naraz

```java
public class Trap5 {
    static class Account {
        protected long balance;
        Account(long balance) { this.balance = balance; }

        /** Contract: any amount up to the balance can be withdrawn. */
        void withdraw(long amount) {
            if (amount > balance) throw new IllegalArgumentException("insufficient funds");
            balance -= amount;
        }
    }

    static class SalaryAccount extends Account {
        SalaryAccount(long balance) { super(balance); }

        @Override void withdraw(long amount) {
            if (balance - amount < 1_000) throw new IllegalStateException("minimum balance is 1000");
            super.withdraw(amount);
        }
    }

    // Written against Account: "close" the account by taking everything out
    static void closeAccount(Account a) {
        a.withdraw(a.balance);
        System.out.println("closed, balance " + a.balance);
    }

    public static void main(String[] args) {
        closeAccount(new Account(5_000));
        closeAccount(new SalaryAccount(5_000));
    }
}
```

**Answer: `closed, balance 0`, phir `IllegalStateException: minimum balance is 1000`.** Compiler ko koi problem nahi: signature same hai, aur unchecked exception pe override rules koi rok nahi lagate. Par base ka contract "balance tak kuch bhi withdraw ho sakta hai" tha, aur child ne precondition strengthen kar di. Minimum balance business rule galat nahi hai; galti ye hai ki wo base contract mein nahi hai. Fix: base mein `long withdrawable()` (Account: `balance`, SalaryAccount: `balance - 1000`) aur `withdraw` ka contract "amount <= withdrawable()". Ab `closeAccount` `withdrawable()` pe chale toh dono types sahi.

### Trap 6: "Exception se toh no-op behtar hai na?"

```java
public class Trap6 {
    interface FileStorage {
        void save(String key, byte[] data);
        void delete(String key);                                  // contract: after this returns, the file is gone
    }

    static final class ArchiveStorage implements FileStorage {   // write-once compliance archive
        @Override public void save(String key, byte[] data) { /* write to a write-once bucket */ }
        @Override public void delete(String key) { }             // "can't delete here, so do nothing"
    }
}
```

**Answer: nahi, ye aur bura hai.** Postcondition ("file gone") chupchaap toota. User ka "mera data delete karo" request success dikhayega aur data pada rahega: privacy aur compliance ka issue, aur koi log/alert bhi nahi. Exception kam se kam shor toh machata. Asli fix ISP hai: `Deletable` capability alag interface ho, archive use implement hi na kare, aur delete karne wala flow sirf `Deletable` storage maange.

### Trap 7: kitne SOLID points mile?

```java
import java.util.*;

public class Trap7 {
    record Cart(List<String> skus) {}
    record Order(String id, List<String> skus) {}

    interface OrderService { Order place(Cart cart); }

    static class OrderServiceImpl implements OrderService {             // the only implementation, ever
        @Override public Order place(Cart cart) { return new Order("o1", cart.skus()); }
    }

    interface OrderServiceFactory { OrderService create(); }

    static class DefaultOrderServiceFactory implements OrderServiceFactory {
        @Override public OrderService create() { return new OrderServiceImpl(); }
    }

    public static void main(String[] args) {
        OrderService service = new DefaultOrderServiceFactory().create();
        System.out.println(service.place(new Cart(List.of("pen"))));   // Order[id=o1, skus=[pen]]
    }
}
```

**Answer: zero, aur time ka nuksaan.** Ek implementation, koi expected variation nahi, aur factory sirf `new` ko lapet rahi hai. Na OCP ka fayda (koi extension axis nahi), na DIP ka (interface kisi boundary pe nahi). Machine-coding round mein ye 10 minute khaata hai aur interviewer ko "pattern-dumping" dikhta hai. Concrete `OrderService` likho; interfaces payment, notification, storage jaisi boundaries pe.

::: card
@q SOLID ke paanch principles ek ek line mein?
@a S: module ki badalne ki ek hi wajah ho, yaani ek actor. O: naya behaviour naye code se aaye, purana tested code na khule. L: subtype base ki jagah bina surprise ke chale (contract nibhaaye). I: client ko un methods pe depend mat karao jo wo use nahi karta. D: policy aur detail dono abstraction pe depend karein, aur abstraction policy ki ho. Sab ek hi cheez naapte hain: change aane pe kitna code hilega.
:::

::: card
@q SRP mein "reason to change" ka matlab kya hai? "Class ek hi kaam kare" sahi definition hai?
@a Nahi. Clean Architecture mein Martin ki definition: "A module should be responsible to one, and only one, actor." Actor = team ya log jinke kehne pe code badalta hai (finance, CRM, platform). Ek class do actors ki service kare toh ek ka change doosre ko tod sakta hai. Ek method per class wala reading class explosion aur shotgun surgery deta hai.
:::

::: card
@q Accidental duplication kya hai? DRY aur SRP takraayein toh?
@a Do alag actors ka code dikhne mein same ho, par alag wajah se badalta ho, toh wo asli duplication nahi. Classic: `calculatePay()` (finance) aur `reportHours()` (HR) dono ek `regularHours()` helper use karein; finance ke kehne pe helper badla aur HR ki report chupchaap galat ho gayi. Alag actors ke code ko DRY ke naam pe mat jodo.
:::

::: card
@q God `OrderService` ko kaise todoge? Spring mein SRP ke smells kya hain?
@a Reasons to change pehchano: pricing (business), persistence (platform), notification (CRM), export (finance). Har ek ki class, aur service sirf orchestrate kare. Smells: constructor mein 8+ dependencies, 2000-line service, kai teams ki changes ek file mein. Tools: use case ke hisaab se services, side effects ke liye `ApplicationEventPublisher` + `@TransactionalEventListener`, cross-cutting ke liye AOP.
:::

::: card
@q OCP kya hai, aur Java/Spring mein practically kaise achieve karte ho?
@a Open for extension, closed for modification: naya variant nayi class se aaye, purana code na khule. Tareeke: strategy interface + registry (`Map<key, Handler>`), polymorphism, ya config/data. Spring mein `List<PaymentProcessor>` inject karke key se map bana lo; naya payment method = naya `@Component`. Framework khud bhi aisa hi hai: `HandlerInterceptor`, `Filter`, `BeanPostProcessor`.
:::

::: card
@q Kya OCP ka matlab hai code kabhi modify nahi hoga?
@a Nahi. Tum sirf expected axes ke against close karte ho; naya *kism* ka feature (split payment) class badlega. Wiring/composition root mein ek entry badalti hai. Bug fixes modification hain aur allowed hain. Closed set pe (sealed + exhaustive `switch`) `switch` bhi theek hai. Matlab hai: badlav predictable, chhoti, low-risk jagah ho.
:::

::: card
@q Spring mein `List<Handler>` aur `Map<String, Handler>` injection kaise kaam karta hai?
@a `List<Handler>` mein context ke saare `Handler` beans aate hain, `@Order`/`Ordered` ke hisaab se sorted. `Map<String, Handler>` mein key **bean name** hoti hai (`upiProcessor`), business key nahi. Isliye `map.get("UPI")` null deta hai. Safe pattern: list inject karo aur `handler.method()` jaise explicit key se apna map banao, jo duplicate pe startup pe fail ho.
:::

::: card
@q LSP kya hai? Behavioural subtyping ke rules batao.
@a Jo code base type ke saath sahi chalta hai, wo kisi bhi subtype ke saath bhi sahi chale. Compiler sirf signatures check karta hai (override rules); behaviour ka contract tumhe nibhana hai. Rules: precondition strengthen nahi, postcondition weaken nahi, base ke invariants preserve, history constraint (base jo state change allow nahi karta wo child bhi na kare), aur naye unexpected exceptions nahi. Short form: zyada maang nahi sakta, kam de nahi sakta.
:::

::: card
@q Rectangle-Square problem kya hai? Fix kya hai?
@a `Square extends Rectangle` aur `setWidth` dono sides badal de, toh `setWidth(5); setHeight(4)` ke baad area 20 ki jagah 16. Mutable Rectangle ka contract "setHeight sirf height badalta hai" Square nahi nibha sakta. Fix: inheritance hatao. Immutable `Rect` aur `Square` records ek `Shape` interface ke siblings, ya `Rectangle.square(side)` factory. Jad mutability hai.
:::

::: card
@q `List.of(...).add(x)` `UnsupportedOperationException` deta hai. Kya ye LSP violation hai?
@a Technically nahi: `Collection`/`List` ke Javadoc mein `add` optional operation hai aur UOE documented hai, toh implementations contract ke andar hain. Par ye real design tension hai: type se mutability pata nahi chalti, bug runtime pe aata hai. Lekin `ReadOnlyList extends ArrayList` mein `add` throw karna sach mein violation hai, kyunki `ArrayList` ka contract mutable hai. Practical rule: inputs mutate mat karo, copy banao.
:::

::: card
@q Code mein LSP violation kaise pehchanoge?
@a Apni hierarchy pe `instanceof` checks, overrides jo `UnsupportedOperationException` phenkte hain ya khali hain, "is subclass pe ye method mat call karna" wale comments, subclass jo zyada strict validation lagaye, aur caller ke fixes jo subtype ka naam lete hain. LSP tootne ke baad OCP bhi jaata hai, kyunki har naye subtype pe caller badalta hai.
:::

::: card
@q ISP kya hai? Ek realistic example do.
@a Clients ko un methods pe depend mat karao jo wo use nahi karte; interface client ki zaroorat se kaato. Example: `OrderRepository` ke saare methods reporting service ko dene ki jagah `OrderReader` aur `OrderWriter` alag. Report `delete` call hi nahi kar sakti, cache decorator ko sirf read methods likhne padte hain, aur ek hi store dono interfaces implement kar sakta hai. Doosra: `Refundable` alag, taaki Cash on Delivery ko `refund()` fake na karna pade.
:::

::: card
@q Header interface aur role interface mein farak?
@a Header interface class ke saare public methods ki copy hota hai (`UserService` ke 20 methods ka `IUserService`). Role interface ek client ka nazariya hai: sirf wo methods jo us client ko chahiye (`UserLookup`, `PasswordResetter`). Role interfaces chhote, stable aur fake karne mein aasaan hote hain. Spring mein example: poore `ApplicationContext` ki jagah sirf `ApplicationEventPublisher` inject karna.
:::

::: card
@q Java Collections ne ISP kyun follow nahi kiya (optional operations)?
@a Collections API Design FAQ ke hisaab se: modifiable/unmodifiable, fixed-size, append-only jaise har combination ke liye alag interface banate toh interfaces ki sankhya phat jaati, aur phir bhi kuch cases ke liye runtime exception chahiye hota. Toh chhota API chuna aur `UnsupportedOperationException` ki keemat maani. Ye trade-off hai; Kotlin ne read-only `List` aur `MutableList` alag rakhe.
:::

::: card
@q DIP kya hai, aur "inversion" kis cheez ka hota hai?
@a High-level policy aur low-level detail dono abstraction pe depend karein, aur abstraction details pe nahi. Runtime call ab bhi policy se DB/S3 tak jaati hai; palat-ti hai **source-code dependency aur ownership**. Interface (`ReportPublisher`) policy ke module mein, policy ki language mein, aur S3 wala code use implement karta hai. Interface detail ki shape ka ho (`S3Client.putObject`) toh inversion adhoora hai.
:::

::: card
@q DI, DIP aur IoC mein farak?
@a DIP design principle hai: dependencies abstractions/policy ki taraf. DI technique hai: object dependencies khud `new` nahi karta, constructor/setter se leta hai. IoC broad idea hai: control flow framework ke paas, wo tumhara code call karta hai; DI container IoC ka ek roop hai. DI bina DIP ke possible hai (concrete `MySqlRepo` inject karna), aur DIP bina framework ke bhi (manual wiring in `main`).
:::

::: card
@q Constructor injection kyun prefer karte hain?
@a Dependencies `final` ho sakti hain, object hamesha poora bana hota hai, required dependencies signature mein dikhti hain, aur test mein bina Spring ke `new` kar sakte ho. Lambi parameter list SRP smell ko saamne laati hai. Ek constructor ho toh Spring 4.3 se `@Autowired` bhi nahi chahiye. Field injection dependencies chhupata hai, `final` nahi hone deta, aur test ke liye reflection ya container maangta hai.
:::

::: card
@q DIP testing mein kaise madad karta hai? Fake, stub aur mock mein farak?
@a Service interfaces pe depend karti hai, toh test mein real DB/S3 ki jagah test doubles de sakte ho. Stub fixed jawab deta hai (single-method interface ho toh ek lambda). Fake chhota working implementation hai (in-memory repo, recording publisher). Mock interactions verify karta hai (Mockito). Fakes ko bhi contract nibhana chahiye, warna test pass aur production fail.
:::

::: card
@q SOLID ka over-application kaisa dikhta hai? Interface kab nahi banana?
@a Har class ka `XxxImpl`, ek variant ke liye factory/strategy, ek method per class, interfaces jo vendor SDK mirror karein, aur alag actors ka code DRY ke naam pe jodna. Interface tab jab variation expected ho ya boundary ho (payment, notification, storage, external system). Rule of three aur YAGNI: zaroorat aane pe extract karna sasta hai, galat abstraction hatana mehenga.
:::

::: card
@q Interview mein SOLID ka zikr kaise karoge bina buzzword dumping ke?
@a Har design decision ke saath reason aur kaunsa change aasaan hua: "Pricing interface ke peeche hai kyunki weekend rates aayenge; naya rate nayi class hai." Trade-off bhi bolo: "Calculator ka interface nahi banaya, ek hi implementation hai." Change request aaye toh code se pehle batao kahan change hoga. "SOLID explain karo" pe har principle ki ek line + apne project ka ek example.
:::

::: quiz
@q Upar wali `Rectangle`/`Square` classes ke saath ye kya print karega?
```java nocheck
Rectangle r = new Square();
r.setWidth(2);
r.setHeight(3);
System.out.println(r.area());
```
@options
- 6
- 9
- 4
- Compile error
@answer 2
@explain `Square.setHeight(3)` dono sides 3 kar deta hai, toh area 9. `Rectangle` ka contract "setHeight sirf height badalta hai" toot gaya; isi wajah se mutable `Square extends Rectangle` LSP violation hai.
:::

::: quiz
@q `PaymentService` mein `switch (method)` hai jo har naye payment method ke saath badhta hai, aur wahi `switch` teen methods mein copy hai. Sabse seedha kaunsa principle toot raha hai?
@options
- Single Responsibility
- Open/Closed
- Liskov Substitution
- Interface Segregation
@answer 2
@explain Naya variant jodne ke liye purana tested code kholna pad raha hai. Fix: `PaymentProcessor` strategy + registry; naya method = nayi class, `PaymentService` untouched.
:::

::: quiz
@q Override karte waqt LSP ke hisaab se kya **allowed** hai?
@options
- Precondition strengthen karna (zyada strict input validation)
- Postcondition weaken karna (kam guarantee dena)
- Precondition weaken karna (base se zyada inputs accept karna)
- Valid inputs pe naya unchecked exception phenkna
@answer 3
@explain Subtype zyada maang nahi sakta aur kam de nahi sakta. Zyada inputs accept karna (precondition weaken) aur zyada guarantee dena (postcondition strengthen) safe hai, kyunki base ke callers ki koi assumption nahi tootti.
:::

::: quiz
@q `@Service class OrderService { OrderService(MySqlOrderRepository repo) {...} }`. Kaunsa statement sahi hai?
@options
- DIP aur DI dono follow ho rahe hain
- DI ho raha hai, DIP nahi
- DIP ho raha hai, DI nahi
- Na DI, na DIP
@answer 2
@explain Dependency bahar se constructor mein aa rahi hai, toh DI hai. Par high-level service concrete MySQL class pe depend karti hai, abstraction pe nahi, toh DIP nahi. Fix: `OrderRepository` interface order module mein.
:::

::: quiz
@q Spring mein `PaymentService(Map<String, PaymentProcessor> processors)` inject kiya. `@Component class UpiProcessor` ke liye map ki key kya hogi?
@options
- `UpiProcessor` ke `method()` ki value, jaise `"UPI"`
- Bean name, yaani `"upiProcessor"`
- Fully qualified class name
- Insertion index, jaise `"0"`
@answer 2
@explain Map injection mein key bean name hoti hai; default bean name class ka simple naam pehla letter lowercase karke. Business key chahiye toh `List` inject karke apna map banao.
:::

::: quiz
@q *Clean Architecture* ke hisaab se SRP ka sabse accurate roop kaunsa hai?
@options
- Har class mein sirf ek public method ho
- Ek module sirf ek actor ke prati responsible ho
- Class 200 lines se chhoti ho
- Har class ka ek interface ho
@answer 2
@explain "Reason to change" ka matlab hai kiske kehne pe code badalta hai. Ek class do actors (finance, HR) ki service kare toh ek ka change doosre ko tod sakta hai. Method ya line count SRP ka paimana nahi.
:::

::: quiz
@q `AssemblyRobot implements Worker` mein `eat()` `UnsupportedOperationException` phenkta hai aur `attendStandup()` khali hai. Root cause kaunsa principle hai?
@options
- Single Responsibility
- Open/Closed
- Interface Segregation
- Dependency Inversion
@answer 3
@explain Fat `Worker` interface ne robot ko un methods pe depend karwaya jo uske liye hain hi nahi. Throwing/khali methods LSP ka symptom hain, par jad ISP hai. Fix: `Workable`, `Eater`, `StandupAttendee` jaise role interfaces.
:::

::: quiz
@q DIP follow karte hue `ReportPublisher` interface kahan aur kaisa hona chahiye?
@options
- Infra module mein, S3 SDK ke methods (`putObject(bucket, key, bytes)`) mirror karte hue
- Reporting (policy) module mein, policy ki language mein (`publish(name, csv)`)
- Har implementation ke package mein apni copy
- Interface ki zaroorat nahi, `S3ReportPublisher` seedha inject karo
@answer 2
@explain Inversion ka matlab hai ki abstraction policy ki ho aur detail use implement kare. Interface SDK ki shape ka ho toh policy ab bhi S3 ke concepts mein sochti hai, aur inversion adhoora reh jaata hai.
:::

::: quiz
@q `static List<String> withDefaultTag(List<String> tags) { tags.add("new"); return tags; }`. Kaunsa input bina exception ke chalega?
@options
- `List.of("sale")`
- `Arrays.asList("sale")`
- `new ArrayList<>(List.of("sale"))`
- `Collections.unmodifiableList(new ArrayList<>(List.of("sale")))`
@answer 3
@explain `List.of` immutable hai, `Arrays.asList` fixed-size hai, aur unmodifiable view `add` reject karta hai; teeno `UnsupportedOperationException` dete hain. Sirf `ArrayList` add support karta hai. Behtar design: input mutate mat karo, copy bana ke naya list return karo.
:::
