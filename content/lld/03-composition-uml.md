# Composition over inheritance + UML class & sequence diagrams

[lld-01](#/topic/lld-01) mein do jhalak dekhi thi: `CountingSet` ka count 3 ki jagah 6 aaya, aur `PremiumUser extends User` se plan upgrade atak gaya. Dono ka ilaaj ek hi tha: **extend mat karo, object ko field mein rakho**. Is chapter mein wahi idea poori depth mein: composition design kaise karte hain, inheritance kab phir bhi sahi hai, aur interface ke default methods kahan fit hote hain.

Doosra half: apna design **draw** kaise karo. LLD round mein interviewer aksar bolta hai "code se pehle classes ka rough diagram bana lo". 5–10 minute ke us diagram se hi dikh jaata hai ki tum ownership, lifecycle aur flow samajhte ho ya nahi. Yahan UML class diagram (har arrow ka exact matlab aur matching Java), sequence diagram (ek real order-placing flow), aur interview mein kitna detail draw karna hai, sab cover hoga.

## Composition over inheritance: has-a + delegation

Composition ka simple funda: ek object doosre object ko **field mein rakhta hai** (has-a) aur apna kuch kaam usko **forward** karta hai (delegation). Bahar se lagta hai `AuditedInventory` stock sambhal raha hai; asal mein wo andar ke `Inventory` ko kaam de raha hai aur upar se apna ek rule (audit) jod raha hai.

Gang of Four ki *Design Patterns* (1994) ka pehla chapter isko ek line mein bolta hai: *"Favor object composition over class inheritance."* Wahi book reuse ke do naam deti hai:

- **White-box reuse** (inheritance): child parent ke andar dekh sakta hai: `protected` fields, kaunsa method kisko call karta hai. Aur dheere dheere unhi details pe depend karne lagta hai.
- **Black-box reuse** (composition): sirf public interface dikhta hai. Andar ka code badle, tum safe ho.

Practical fayde teen hain:

1. **Coupling sirf contract se.** Wrapper ko andar wale object ki implementation nahi pata, sirf uska interface.
2. **Runtime pe badal sakte ho.** Field reassign karo aur behaviour badal gaya. `new SmsNotifier()` ki class zindagi bhar `SmsNotifier` hi rahegi; inheritance compile time pe fix ho jaata hai.
3. **Combine kar sakte ho.** Teen channels aur do formats ke liye inheritance 3 × 2 classes maangta hai, composition 3 + 2.

"Over" ka matlab "kabhi nahi" nahi hai. Default choice composition rakho, aur inheritance tab lo jab is-a sach mein ho aur parent extension ke liye bana ho (neeche poori list hai).

## Fragile base class: parent ne optimise kiya, child chupchaap toota

lld-01 mein self-use ki wajah se double count hua tha: `HashSet.addAll` andar `add` call karta tha. Ab ulta case dekho, jahan parent ne self-use **hata** diya.

Kahani: company ke shared `common-lib` mein ek `Inventory` class hai. Tumhari team ne audit trail ke liye usko extend kiya aur sirf `receive()` override kiya, kyunki v1 mein `receiveAll()` har item ke liye `receive()` hi call karta tha. Kuch mahine baad library team ne `receiveAll()` ko fast kar diya:

```java
import java.util.*;

public class FragileInventory {
    // ---------- shared "common-lib", version 1 ----------
    static class InventoryV1 {
        private final Map<String, Integer> stock = new HashMap<>();

        public void receive(String sku, int qty) {
            stock.merge(sku, qty, Integer::sum);
        }

        public void receiveAll(Map<String, Integer> shipment) {
            shipment.forEach(this::receive);                  // self-use: calls the overridable receive()
        }

        public int stockOf(String sku) { return stock.getOrDefault(sku, 0); }
    }

    // ---------- same library, version 2: receiveAll "optimised", no self-use any more ----------
    static class InventoryV2 {
        private final Map<String, Integer> stock = new HashMap<>();

        public void receive(String sku, int qty) {
            stock.merge(sku, qty, Integer::sum);
        }

        public void receiveAll(Map<String, Integer> shipment) {
            shipment.forEach((sku, qty) -> stock.merge(sku, qty, Integer::sum));   // receive() is skipped
        }

        public int stockOf(String sku) { return stock.getOrDefault(sku, 0); }
    }

    // ---------- our subclass: audit every receipt (same body against v1 and v2) ----------
    static class AuditedInventoryV1 extends InventoryV1 {
        final List<String> audit = new ArrayList<>();

        @Override public void receive(String sku, int qty) {
            audit.add("+" + qty + " " + sku);
            super.receive(sku, qty);
        }
    }

    static class AuditedInventoryV2 extends InventoryV2 {
        final List<String> audit = new ArrayList<>();

        @Override public void receive(String sku, int qty) {
            audit.add("+" + qty + " " + sku);
            super.receive(sku, qty);
        }
    }

    public static void main(String[] args) {
        Map<String, Integer> shipment = new LinkedHashMap<>();
        shipment.put("rice", 10);
        shipment.put("dal", 5);

        AuditedInventoryV1 onV1 = new AuditedInventoryV1();
        onV1.receiveAll(shipment);
        System.out.println("v1 audit: " + onV1.audit);

        AuditedInventoryV2 onV2 = new AuditedInventoryV2();
        onV2.receiveAll(shipment);
        System.out.println("v2 audit: " + onV2.audit + ", rice in stock: " + onV2.stockOf("rice"));
    }
}
```

Output:

```text
v1 audit: [+10 rice, +5 dal]
v2 audit: [], rice in stock: 10
```

Stock sahi hai, audit khaali. Kisi ne tumhari class chhui tak nahi, library ke tests bhi green hain, kyunki public behaviour (stock 10) wahi hai. Toota sirf wo contract jo kabhi likha hi nahi gaya tha: "`receiveAll` andar `receive` call karega".

Subclass dono taraf se phansi hai. `receiveAll` bhi override karke audit karo, toh v1 pe har item do baar audit hoga (lld-01 wala bug). Na karo, toh v2 pe zero audit. Sahi override likhne ke liye tumhe parent ka **implementation** pata hona chahiye, jo encapsulation ka bilkul ulta hai.

Fragile base class teen raaston se aata hai:

1. **Self-use badla**: parent ka ek method doosre ko call karta tha, ab nahi karta (ya ulta). Upar wala case.
2. **Parent mein naya method aaya** jo tumhara rule bypass karta hai. Tumne `add` mein limit lagayi, library ne v2.3 mein `addAll` jod diya jo seedha list mein daalta hai (neeche Trap 1).
3. **`protected` state pe depend kiya**: subclass ne parent ka `protected` field padha/likha, aur parent ne uska meaning badal diya.

### Composition se fix

```java
import java.util.*;

public class AuditByComposition {
    interface Inventory {
        void receive(String sku, int qty);
        void receiveAll(Map<String, Integer> shipment);
        int stockOf(String sku);
    }

    static final class SimpleInventory implements Inventory {       // v1 or v2 inside: we do not care
        private final Map<String, Integer> stock = new HashMap<>();

        @Override public void receive(String sku, int qty) { stock.merge(sku, qty, Integer::sum); }

        @Override public void receiveAll(Map<String, Integer> shipment) {
            shipment.forEach((sku, qty) -> stock.merge(sku, qty, Integer::sum));
        }

        @Override public int stockOf(String sku) { return stock.getOrDefault(sku, 0); }
    }

    static final class AuditedInventory implements Inventory {
        private final Inventory inner;                                // has-a
        private final List<String> audit = new ArrayList<>();

        AuditedInventory(Inventory inner) { this.inner = Objects.requireNonNull(inner); }

        @Override public void receive(String sku, int qty) {
            audit.add("+" + qty + " " + sku);
            inner.receive(sku, qty);                                  // delegate
        }

        @Override public void receiveAll(Map<String, Integer> shipment) {
            shipment.forEach((sku, qty) -> audit.add("+" + qty + " " + sku));   // our rule, in our code
            inner.receiveAll(shipment);                               // how inner does it is its own business
        }

        @Override public int stockOf(String sku) { return inner.stockOf(sku); }   // plain forwarding

        List<String> audit() { return List.copyOf(audit); }
    }

    public static void main(String[] args) {
        Map<String, Integer> shipment = new LinkedHashMap<>();
        shipment.put("rice", 10);
        shipment.put("dal", 5);

        AuditedInventory inv = new AuditedInventory(new SimpleInventory());
        inv.receiveAll(shipment);
        inv.receive("salt", 2);
        System.out.println(inv.audit() + ", rice in stock: " + inv.stockOf("rice"));
        // [+10 rice, +5 dal, +2 salt], rice in stock: 10
    }
}
```

`AuditedInventory` ka har rule uske apne code mein hai. Andar v1 ho, v2 ho, ya kal ka DB-backed `JdbcInventory`, audit sahi rahega, kyunki wrapper sirf `Inventory` ke public methods pe tika hai. Bonus: ye **kisi bhi** `Inventory` ko wrap kar sakta hai, jabki subclass sirf ek fixed parent ke saath chalti hai.

Ek aur bada farak. `Inventory` interface mein kal naya abstract method (`transfer(...)`) aaya, toh `AuditedInventory` **compile nahi hoga** jab tak tum decide na karo ki transfer ka audit kaise hoga. Failure loud hai. Inheritance mein naya method chupchaap inherit ho jaata aur tumhara rule bypass kar deta. (Default methods ke saath ye safety net phir se chala jaata hai; neeche `removeIf` ki kahani.)

## Feature combinations: subclass explosion

Doosri badi problem tab aati hai jab behaviour ke **kai independent axes** hon. Notification system lo:

- Channel: Email, SMS, WhatsApp
- Format: plain (ops team ke liye), friendly (customer ke liye)
- Optional features: retry, audit log

Sirf inheritance se banaoge toh har combination ek class: `FriendlyEmailNotifier`, `RetryingFriendlySmsNotifier`, `AuditedRetryingPlainWhatsAppNotifier`... Ginti dekho:

| | Inheritance (har combination ek class) | Composition (har axis ek interface) |
|---|---|---|
| Classes abhi | 3 × 2 × 4 = 24 (retry on/off × audit on/off = 4) | 3 + 2 + 2 + 1 (`Notifier`) = 8 |
| Naya channel (Push) | +8 classes | +1 class |
| Naya feature (rate limit) | Sab double: 48 | +1 class |
| Runtime pe channel badalna | Naya object, purane references update karo | Ek field assign |
| Ek bug fix (retry logic) | Retry wali 12 classes mein | Ek class mein |

Composition mein har axis ko apna interface do, aur `Notifier` unko jodta hai:

```java
import java.util.*;

public class NotifierDemo {
    record Event(String user, String kind, String detail) {}

    // Axis 1: how the text is built
    interface Formatter { String format(Event e); }

    static final class PlainFormatter implements Formatter {
        @Override public String format(Event e) { return e.kind() + ": " + e.detail(); }
    }

    static final class FriendlyFormatter implements Formatter {
        @Override public String format(Event e) { return "Hi " + e.user() + ", " + e.detail(); }
    }

    // Axis 2: where the text goes
    interface Channel { void send(String to, String text); }

    static final class EmailChannel implements Channel {
        @Override public void send(String to, String text) { System.out.println("[email " + to + "] " + text); }
    }

    static final class SmsChannel implements Channel {
        private int calls;

        @Override public void send(String to, String text) {
            if (++calls == 1) throw new IllegalStateException("gateway timeout");   // the first call fails
            System.out.println("[sms " + to + "] " + text);
        }
    }

    // Axis 3, an optional feature: a Channel that wraps any other Channel
    static final class RetryingChannel implements Channel {
        private final Channel inner;
        private final int maxAttempts;

        RetryingChannel(Channel inner, int maxAttempts) {
            this.inner = Objects.requireNonNull(inner);
            this.maxAttempts = maxAttempts;
        }

        @Override public void send(String to, String text) {
            for (int attempt = 1; ; attempt++) {
                try {
                    inner.send(to, text);
                    return;
                } catch (RuntimeException ex) {
                    System.out.println("  attempt " + attempt + " failed: " + ex.getMessage());
                    if (attempt == maxAttempts) throw ex;
                }
            }
        }
    }

    // Varies by composition, not by subclass
    static final class Notifier {
        private final Formatter formatter;
        private Channel channel;                                     // swappable at runtime

        Notifier(Formatter formatter, Channel channel) {
            this.formatter = Objects.requireNonNull(formatter);
            this.channel = Objects.requireNonNull(channel);
        }

        void switchChannel(Channel newChannel) { this.channel = Objects.requireNonNull(newChannel); }

        void send(String to, Event e) { channel.send(to, formatter.format(e)); }
    }

    public static void main(String[] args) {
        Event shipped = new Event("Asha", "ORDER_SHIPPED", "order #42 is on the way");

        Notifier toAsha = new Notifier(new FriendlyFormatter(), new EmailChannel());
        toAsha.send("asha@example.com", shipped);

        toAsha.switchChannel(new RetryingChannel(new SmsChannel(), 3));   // Asha now prefers SMS
        toAsha.send("+91-90000-00001", shipped);

        new Notifier(new PlainFormatter(), new EmailChannel()).send("ops@example.com", shipped);
    }
}
```

Output:

```text
[email asha@example.com] Hi Asha, order #42 is on the way
  attempt 1 failed: gateway timeout
[sms +91-90000-00001] Hi Asha, order #42 is on the way
[email ops@example.com] ORDER_SHIPPED: order #42 is on the way
```

```mermaid
classDiagram
    class Notifier {
        -formatter: Formatter
        -channel: Channel
        +send(to: String, e: Event) void
        +switchChannel(c: Channel) void
    }
    class Formatter {
        <<interface>>
        +format(e: Event) String
    }
    class Channel {
        <<interface>>
        +send(to: String, text: String) void
    }
    Notifier --> Formatter
    Notifier --> Channel
    Formatter <|.. PlainFormatter
    Formatter <|.. FriendlyFormatter
    Channel <|.. EmailChannel
    Channel <|.. SmsChannel
    Channel <|.. RetryingChannel
    RetryingChannel --> Channel : wraps
```

Is chhote design mein teen patterns chhupe hain, aur teeno composition hi hain:

- **Strategy**: `Formatter` ek algorithm hai jo bahar se plug hota hai ([lld-09](#/topic/lld-09)).
- **Bridge** (ek kadam aage): kal `Notifier` ke bhi variants aayein (`UrgentNotifier`, `DigestNotifier`) aur har ek kisi bhi `Channel` ke saath chale, toh do hierarchies ek field se judi hongi, inheritance se nahi. GoF ise Bridge kehte hain: abstraction aur implementation ko alag rakho taaki dono independently badlein.
- **Decorator**: `RetryingChannel` khud bhi `Channel` hai aur ek `Channel` wrap karta hai, toh layers stack ho sakti hain: `new RetryingChannel(new AuditedChannel(new SmsChannel()), 3)` ([lld-07](#/topic/lld-07)).

Head First Design Patterns ka coffee × add-ons example (espresso + milk + mocha + whip) bhi yahi kahani hai: har add-on ek decorator, subclass nahi. Interview mein rule yaad rakho: **"aur" wale naam** (`RetryingFriendlySmsNotifier`) dikhe, toh samjho axes mix ho gaye hain, unhe alag interfaces mein todo.

::: interview
"Composition over inheritance kyun?" Ek crisp jawab: "Inheritance parent ke implementation se coupling deta hai (fragile base class), compile time pe fix hota hai, aur combinations mein N × M classes bana deta hai. Composition mein main sirf interface pe depend karta hoon, runtime pe implementation badal sakta hoon, aur features ko wrappers se stack kar sakta hoon. Inheritance tab leta hoon jab sach mein is-a ho aur parent extension ke liye design hua ho, jaise template-method base class." Saath mein 20 second ka example do: notification channel × format.
:::

## Delegation vs inheritance: trade-offs

Composition free lunch nahi hai. Interview mein dono side bolo:

| Point | Inheritance (`extends`) | Composition + delegation |
|---|---|---|
| Coupling | Parent ke internals se (self-use, `protected` fields) | Sirf public interface se |
| Kab decide hota hai | Compile time, fixed | Runtime pe swap ya stack |
| Feature combinations | N × M subclasses | N + M objects |
| Boilerplate | Kam: sab methods free mein | Har method forward karna padta hai |
| Parent mein naya method | Chupchaap inherit, rule bypass ho sakta hai | Interface mein naya abstract method = wrapper compile error (loud) |
| Self-calls | Override pe jaate hain (lld-01 ka double count) | Wrapper ko bypass karte hain (SELF problem) |
| Type / identity | Child is-a parent, `instanceof Parent` true | Wrapper alag object: `instanceof SmsChannel` false, `equals` tumhe decide karna |
| `protected` access | Milta hai | Nahi, sirf public API |
| Testing | Parent ke saath hi test hota hai | Collaborator ko fake/mock karo |

Teen points pe thoda ruko:

**SELF problem.** Wrapped object jab apna hi doosra method call karta hai, ya khud ko (`this`) kisi callback registry mein register karta hai, toh wo call wrapper se nahi guzarti. Effective Java (Item 18) ise SELF problem kehta hai: wrapper classes callback frameworks ke liye theek nahi. Inheritance mein self-call override tak pahunchta hai; composition mein nahi pahunchta. Dono ka asar ulta hai, aur dono mein tumhe andar ka behaviour pata hona chahiye (neeche Trap 2).

**Forwarding ka boilerplate.** Interface mein 15 methods hain toh wrapper mein 15 forwarding methods. IntelliJ isko seconds mein likhta hai: Code → Generate (macOS pe ⌘N, Windows/Linux pe Alt+Insert) → *Delegate Methods*, field chuno, methods chuno. Effective Java ka trick: ek reusable `ForwardingInventory` class banao jo sab kuch forward kare, phir har wrapper usko extend karke sirf apne do methods override kare. Ye inheritance safe hai, kyunki `ForwardingInventory` ka koi hidden self-use nahi, wo extension ke liye hi bani hai. (Kotlin mein `class Audited(inner: Inventory) : Inventory by inner` language-level delegation hai; Java mein ye nahi.)

**Identity.** Decorator lagate hi `instanceof ConcreteClass` checks toot jaate hain (neeche Trap 3). Type checks hamesha interface pe ya behaviour pe karo (`channel.maxLength()`), concrete class pe kabhi nahi.

### Inheritance kab phir bhi sahi hai

- **Sach mein is-a, stable parent.** Exceptions iska best example hain: `InsufficientBalanceException extends RuntimeException`. Yahan inheritance hi natural raasta hai, aur `RuntimeException` ka contract saalon se nahi badla.
- **Template-method framework classes**, jo extension ke liye design aur document hui hain. Spring ka `OncePerRequestFilter` (tum sirf `doFilterInternal` likhte ho; "ek request pe ek baar" ka logic base class sambhalti hai), `AbstractRoutingDataSource` (sirf `determineCurrentLookupKey()` do, routing base class karti hai), JDK ka `AbstractList` (unmodifiable list ke liye sirf `get(int)` aur `size()` likho, baaki `List` free). Neeche UML section ka `Coupon` bhi isi type ka hai.
- **Sealed hierarchy of closed variants**: `sealed interface PaymentResult permits Success, Failure`. Ye sirf type inheritance hai, implementation reuse nahi.
- **Ek hi module, ek hi team, documented hooks**: tumhari apni abstract base class jiske subclasses tumhare control mein hain.

### Extend karne doge toh design bhi karo

Effective Java ka Item 19: *design and document for inheritance, or else prohibit it*. Practically:

- Default mein class `final` rakho (records already `final` hain). Extension chahiye toh `sealed` + `permits` se list band karo.
- Self-use document karo. JDK yahi karta hai: `AbstractList.add(E)` ke javadoc mein `@implSpec` tag ke neeche likha hai "This implementation calls `add(size(), e)`". Subclass likhne wale ko pata rehta hai ki kya override karne se kya badlega.
- Hooks kam aur saaf: ek `protected abstract` step, ek `public final` template method.
- Constructor se overridable method kabhi call mat karo: subclass ke fields tab tak set nahi hote ([java-04 Trap 1](#/topic/java-04)). Java 25 ke *flexible constructor bodies* (JEP 513) se subclass `super()` se pehle apne fields assign kar sakti hai, par wo subclass ki zimmedari ban jaati hai; parent ko safe banana parent ka kaam hai.

## Interfaces + default methods: mixin-style reuse

**Mixin** = ek chhoti capability jo kisi bhi class mein "mix" ki ja sake, bina usko kisi hierarchy mein daale. Java mein class sirf ek class extend kar sakti hai, par kai interfaces implement kar sakti hai, aur Java 8 se interface **default methods** ke through behaviour bhi de sakta hai. Rules (class wins, more specific interface wins, warna conflict aur `X.super.m()`) [java-04](#/topic/java-04) mein hain; yahan design ka angle:

```java
import java.time.*;
import java.util.*;

public class MixinDemo {
    interface Identified {
        String id();                                                 // the one thing the class must give
        default String tag() { return getClass().getSimpleName() + "#" + id(); }
    }

    interface Expiring {
        Instant expiresAt();

        default boolean isExpired(Clock clock) { return !clock.instant().isBefore(expiresAt()); }

        default Duration timeLeft(Clock clock) {
            Duration left = Duration.between(clock.instant(), expiresAt());
            return left.isNegative() ? Duration.ZERO : left;
        }
    }

    // Each type picks only the mixins it needs; record accessors satisfy the abstract methods
    record Coupon(String id, int percentOff, Instant expiresAt) implements Identified, Expiring {}
    record OtpSession(String id, String phone, Instant expiresAt) implements Identified, Expiring {}
    record Seat(String id, char row) implements Identified {}

    // Needs both mixins: an intersection-type bound says exactly that
    static <T extends Identified & Expiring> String status(T item, Clock clock) {
        return item.tag() + " expired=" + item.isExpired(clock) + " left=" + item.timeLeft(clock);
    }

    public static void main(String[] args) {
        Instant t0 = Instant.parse("2026-12-10T10:00:00Z");
        Clock now = Clock.fixed(t0, ZoneOffset.UTC);                 // a fixed clock keeps the demo repeatable

        Coupon coupon = new Coupon("DIWALI50", 50, t0.plus(Duration.ofHours(36)));
        OtpSession otp = new OtpSession("otp-7", "+91-90000-00001", t0.minusSeconds(30));

        System.out.println(status(coupon, now));
        System.out.println(status(otp, now));
        System.out.println(new Seat("A12", 'A').tag());              // status(seat, now) would not compile
    }
}
```

Output:

```text
Coupon#DIWALI50 expired=false left=PT36H
OtpSession#otp-7 expired=true left=PT0S
Seat#A12
```

`Coupon`, `OtpSession` aur `Seat` ka koi common parent nahi, phir bhi expiry ka logic ek jagah likha gaya. Record ka accessor (`expiresAt()`) hi interface ka abstract method implement kar deta hai. `<T extends Identified & Expiring>` bolta hai "mujhe aisa object do jisme dono capabilities hon", bina kisi `IdentifiedExpiringThing` class ke.

Mixin ki limits, jo interview mein poochi jaati hain:

- **State nahi.** Interface ke fields `public static final` hote hain, yaani **saare objects mein ek hi shared copy**. Instance state class mein rehti hai; mixin sirf us state pe behaviour deta hai (abstract accessor ke through). Static `Map` mein "per-object state" chhupane ki koshish = global mutable state + memory leak (neeche Trap 4).
- **Conflicts explicit hain.** Do interfaces same default dein toh class ko override karna padta hai.
- **`equals`/`hashCode`/`toString` ka default nahi bana sakte** (compile error, wajah java-04 mein).
- **Default method bhi fragile ho sakta hai.** Java 8 mein `Collection` mein default `removeIf` aaya. Effective Java (Item 21) ka example: Apache Commons ki `SynchronizedCollection` jaisi classes, jo har method ko lock ke andar chalane ka vaada karti hain, `removeIf` override na karein toh default version bina lock ke chalega. JDK ko khud `Collections.synchronizedCollection` ke andar `removeIf` override karke `synchronized (mutex)` mein lapetna pada. Yaani interface mein naya **default** method, inheritance jaisa hi chupchaap aata hai.

Rule of thumb: interface pe default methods **convenience** ke liye rakho (doosre abstract methods se banne wale helpers), core behaviour ke liye nahi.

## Machine coding: chhote composable objects

Machine-coding round mein composition ka matlab hai: **ek bada `Manager` nahi, kai chhote objects jo constructor se jude hain**. Practical checklist:

- **Har "kya badlega?" axis ek interface** ([lld-01](#/topic/lld-01) ka sawaal): parking lot mein `SlotAllocator` aur `PricingStrategy`, elevator mein dispatch strategy, Splitwise mein `SplitStrategy` (equal/exact/percent), rate limiter mein algorithm (token bucket/sliding window), snake & ladder mein `Dice`.
- **Constructor injection, `final` fields.** Spring jaisa hi, bas bina Spring. Saari wiring `main` mein: yahi ek jagah concrete classes jaanti hai (isko *composition root* kehte hain).
- **`Clock`, `Dice`/`Random`, `IdGenerator` bhi inject karo.** Demo repeatable rehta hai aur test mein time/randomness control mein. Upar `MixinDemo` mein `Clock.fixed` isi liye tha.
- **Cross-cutting kaam wrappers mein**: logging, retry, metrics, thread-safety. `Collections.synchronizedList` khud ek wrapper hai.
- **Hierarchy shallow**: interface + ek level implementations. Leaf classes `final`, values ke liye records.

```java nocheck
// main() is the composition root: the only place that knows the concrete classes
ParkingLot lot = new ParkingLot(
        floors,
        new NearestSlotAllocator(),
        new HourlyPricing(Map.of(SlotSize.SMALL, 20L, SlotSize.MEDIUM, 50L)),
        new UpiProcessor(),
        Clock.systemDefaultZone());
```

Interviewer jab bole "ab weekend pricing add karo", tumhara jawab ek nayi `PricingStrategy` class aur `main` ki ek line hona chahiye. Poora flow [lld-04](#/topic/lld-04) aur [Parking Lot](#/topic/lld-m01) mein.

## UML class diagrams

Class diagram structure dikhata hai: kaunsi classes hain, unme kya hai, aur wo aapas mein kaise judi hain. Interview mein ye **sketch** hota hai, documentation nahi. Par jo notation use karo, wo sahi ho: galat diamond ya ulta arrow dekh ke interviewer turant samajh jaata hai ki concept kachcha hai.

### Class box

Teen compartments: **naam**, **attributes**, **operations**. UML ka standard format `name: Type` aur `op(param: Type): ReturnType` hai. Mermaid Java-style `Type name` bhi accept karta hai; interview mein koi bhi chalega, bas consistent raho.

| Symbol | Visibility | Java |
|---|---|---|
| `+` | public | `public` |
| `-` | private | `private` |
| `#` | protected | `protected` (Java mein package access bhi saath aata hai) |
| `~` | package | koi modifier nahi (package-private) |

Static members **underline** hote hain, abstract class ka naam aur abstract operations *italic*. Mermaid mein member ke end pe `$` lagao toh static (underline), `*` lagao toh abstract (italic).

```mermaid
classDiagram
    class Wallet {
        +MAX_BALANCE_PAISE: long$
        -id: String
        -balancePaise: long
        #history: List~String~
        ~version: int
        +of(id: String)$ Wallet
        +credit(paise: long) void
        +debit(paise: long) boolean
    }
```

```java
import java.util.*;

public class WalletBox {
    static class Wallet {
        public static final long MAX_BALANCE_PAISE = 10_000_000;     // + static: underlined
        private final String id;                                     // -
        private long balancePaise;                                   // -
        protected final List<String> history = new ArrayList<>();    // #
        int version;                                                 // ~ (package-private)

        private Wallet(String id) { this.id = Objects.requireNonNull(id); }

        public static Wallet of(String id) { return new Wallet(id); }   // + static: underlined

        public void credit(long paise) {
            if (paise <= 0 || balancePaise + paise > MAX_BALANCE_PAISE) throw new IllegalArgumentException("bad credit");
            balancePaise += paise;
            history.add("+" + paise);
            version++;
        }

        public boolean debit(long paise) {
            if (paise <= 0 || paise > balancePaise) return false;
            balancePaise -= paise;
            history.add("-" + paise);
            version++;
            return true;
        }
    }

    public static void main(String[] args) {
        Wallet w = Wallet.of("W1");
        w.credit(50_000);
        System.out.println(w.debit(20_000) + " " + w.debit(40_000) + " " + w.history);   // true false [+50000, -20000]
    }
}
```

Interview sketch mein private constructor, getters, setters aur har field ka type likhna zaroori nahi. Wahi attributes aur operations likho jo design samjhaate hain.

### Relationships: ek cheat table

Har relation ka line style, arrow head, Mermaid syntax aur Java mein kaisa dikhta hai:

| Relation | UML drawing | Mermaid | Java mein | Example |
|---|---|---|---|---|
| Association | Solid line, open arrow navigable end pe | `A --> B` | A mein B ka field | `Trip --> Rider` |
| Aggregation | Solid line, **khaali diamond whole ki taraf** | `Whole o-- Part` | Parts bahar se aate hain, whole ke baad bhi zinda | `Zone o-- DeliveryPartner` |
| Composition | Solid line, **bhara diamond whole ki taraf** | `Whole *-- Part` | Whole parts banata aur own karta hai, bahar nahi deta | `Order *-- OrderLine` |
| Generalisation | Solid line, khaali triangle **parent ki taraf** | `Parent <\|-- Child` | `extends` | `Coupon <\|-- FlatCoupon` |
| Realisation | **Dashed** line, khaali triangle interface ki taraf | `Iface <\|.. Impl` | `implements` | `DeliveryFeePolicy <\|.. FlatFee` |
| Dependency | **Dashed** line, open arrow use hone wale ki taraf | `A ..> B` | Parameter, local variable, `new`, static call | `InvoiceService ..> PdfWriter` |

Direction yaad rakhne ka ek tareeka: arrow ya triangle hamesha us class pe jisko **jaana ja raha hai** (navigable end, parent, interface, jis pe depend kiya); diamond hamesha **whole** pe. Mermaid mein `A <|-- B` ka matlab "B extends A" hai; `B --|> A` bhi likh sakte ho, same diagram.

### Association: multiplicity aur navigability

Association = long-term "jaanta hai" rishta, Java mein ek field. Multiplicity batati hai **kitne**, aur line ke **door wale end** pe likhi jaati hai: "har Trip ka 1 Rider" toh `1` Rider ke paas likhoge.

```mermaid
classDiagram
    direction LR
    class Trip {
        -stops: List~String~
        +assign(d: Driver) void
    }
    Trip "0..*" --> "1" Rider : requestedBy
    Trip "0..*" --> "0..1" Driver : assignedTo
```

```java
import java.util.*;

public class AssociationDemo {
    record Rider(String name) {}
    record Driver(String name) {}

    static final class Trip {
        private final Rider rider;                       // "1": required, set once, never null
        private Driver driver;                           // "0..1": empty until a driver accepts
        private final List<String> stops;                // "1..*" style rule, checked below

        Trip(Rider rider, List<String> stops) {
            this.rider = Objects.requireNonNull(rider);
            if (stops.isEmpty()) throw new IllegalArgumentException("a trip needs at least one stop");
            this.stops = List.copyOf(stops);
        }

        void assign(Driver d) {
            if (driver != null) throw new IllegalStateException("driver already assigned");
            driver = Objects.requireNonNull(d);
        }

        Optional<Driver> driver() { return Optional.ofNullable(driver); }
        Rider rider() { return rider; }
    }

    public static void main(String[] args) {
        Trip trip = new Trip(new Rider("Asha"), List.of("HSR Layout", "MG Road"));
        System.out.println(trip.driver().isPresent());                    // false
        trip.assign(new Driver("Ravi"));
        System.out.println(trip.rider().name() + " with " + trip.driver().map(Driver::name).orElse("-"));
        // Asha with Ravi
    }
}
```

Multiplicity seedha Java ke rules mein badalti hai:

| Multiplicity | Matlab | Java mein |
|---|---|---|
| `1` | Exactly ek | `final` field, constructor mein `requireNonNull` |
| `0..1` | Ho bhi sakta hai, nahi bhi | Nullable field, accessor `Optional` lautaye |
| `*` (= `0..*`) | Koi bhi ginti, khaali bhi | `List`/`Set`, shuru mein empty |
| `1..*` | Kam se kam ek | Collection + constructor mein "empty nahi" check |
| `2..4` jaisa range | Limits | Add karte waqt bounds check |

**Navigability**: arrow head ka matlab "A, B tak pahunch sakta hai" (A mein B ka field). `Trip --> Rider`: trip ko rider pata hai, rider ke andar trips ki list nahi. Dono taraf arrow = bidirectional: dono mein field, aur dono ko sync rakhna tumhari zimmedari, jaise JPA mein `mappedBy` wali dono sides. Bina arrow ki line (`--`) ko log aksar bidirectional ya "abhi decide nahi kiya" padhte hain, isliye jahan direction pata ho, arrow lagao. Interview mein default **one-way** rakho; rider ki trip history chahiye toh repository se query karo, back-reference mat jodo.

Ek aur rule: association line bana di toh wahi field class box mein attribute ki tarah **dobara mat likho**. Isliye upar `Trip` box mein `rider` aur `driver` nahi hain, sirf `stops`.

### Aggregation vs composition

Dono whole-part associations hain. Farak **ownership aur lifetime** ka hai:

```mermaid
classDiagram
    direction LR
    Order "1" *-- "1..*" OrderLine : lines
    OrderLine "0..*" --> "1" MenuItem
    Zone "0..1" o-- "0..*" DeliveryPartner : partners
```

```java
import java.util.*;

public class WholePartDemo {
    record MenuItem(String name, long pricePaise) {}

    // Composition: the Order creates its lines and never hands them out
    static final class Order {
        private final List<OrderLine> lines = new ArrayList<>();

        void add(MenuItem item, int qty) { lines.add(new OrderLine(item, qty)); }   // the whole creates the part

        long totalPaise() { return lines.stream().mapToLong(OrderLine::subtotalPaise).sum(); }

        private record OrderLine(MenuItem item, int qty) {                          // private: nobody else holds one
            long subtotalPaise() { return item.pricePaise() * qty; }
        }
    }

    // Aggregation: a Zone groups partners who exist on their own
    record DeliveryPartner(String name) {}

    static final class Zone {
        private final Set<DeliveryPartner> partners = new LinkedHashSet<>();

        void attach(DeliveryPartner p) { partners.add(p); }                         // the part comes from outside
        void detach(DeliveryPartner p) { partners.remove(p); }
        Set<DeliveryPartner> partners() { return Collections.unmodifiableSet(partners); }
    }

    public static void main(String[] args) {
        Order order = new Order();
        order.add(new MenuItem("biryani", 25_000), 2);
        order.add(new MenuItem("lassi", 6_000), 1);
        System.out.println(order.totalPaise());                     // 56000

        DeliveryPartner ravi = new DeliveryPartner("Ravi");
        Zone koramangala = new Zone();
        Zone hsr = new Zone();
        koramangala.attach(ravi);
        koramangala.detach(ravi);                                   // zone is being closed
        hsr.attach(ravi);                                           // Ravi lives on, in another zone
        System.out.println(hsr.partners());                         // [DeliveryPartner[name=Ravi]]
    }
}
```

Code dekh ke decide karne ke chaar sawaal:

1. **Part kaun banata hai?** Whole khud (`new OrderLine(...)` andar) → composition. Bahar se aata hai (`attach(p)`) → aggregation.
2. **Whole khatam, part ka kya?** Order cancel/delete hua toh uski lines ka koi matlab nahi. Zone band hua toh partner doosre zone mein chala gaya.
3. **Part kisi aur whole mein ho sakta hai?** Composition mein ek part ek waqt pe ek hi whole ka. Isliye UML mein composition ke whole wale end pe multiplicity hamesha `1` ya `0..1` hoti hai.
4. **Part bahar leak hota hai?** Composition mein nahi. `OrderLine` yahan `private` hai; real code mein kam se kam getter se raw list mat do.

`MenuItem` ka rishta association hai, composition nahi: order line usko refer karti hai, banati nahi, aur menu item order ke baad bhi zinda hai.

::: note
UML spec khud aggregation ko kaafi loosely define karta hai, aur Martin Fowler ne *UML Distilled* mein isko lagbhag bematlab bata ke skip karne ki salah di. Interview mein practical raasta: composition tab draw karo jab ownership saaf ho; shak ho toh plain association (`-->`) banao aur zubaani bolo "Zone partners ko group karta hai, own nahi karta".
:::

### Generalisation aur realisation

Generalisation = class inheritance (`extends`), solid line + khaali triangle parent pe. Realisation = interface implement karna (`implements`), **dashed** line + khaali triangle interface pe.

```mermaid
classDiagram
    class Coupon {
        <<abstract>>
        -code: String
        -minOrderPaise: long
        +apply(amountPaise: long) long
        #discountPaise(amountPaise: long)* long
    }
    Coupon <|-- FlatCoupon
    Coupon <|-- PercentCoupon
    class DeliveryFeePolicy {
        <<interface>>
        +feePaise(km: double) long
    }
    DeliveryFeePolicy <|.. FlatFee
    DeliveryFeePolicy <|.. DistanceFee
```

```java
public class GenRealiseDemo {
    // Generalisation: a stable abstract base, designed for extension (template method)
    static abstract class Coupon {
        private final String code;
        private final long minOrderPaise;

        Coupon(String code, long minOrderPaise) {
            this.code = code;
            this.minOrderPaise = minOrderPaise;
        }

        public final long apply(long amountPaise) {                  // final: the algorithm is fixed
            if (amountPaise < minOrderPaise) return amountPaise;
            return Math.max(0, amountPaise - discountPaise(amountPaise));
        }

        protected abstract long discountPaise(long amountPaise);     // the one hook subclasses fill

        public String code() { return code; }
    }

    static final class FlatCoupon extends Coupon {
        private final long offPaise;
        FlatCoupon(String code, long minOrderPaise, long offPaise) { super(code, minOrderPaise); this.offPaise = offPaise; }
        @Override protected long discountPaise(long amountPaise) { return offPaise; }
    }

    static final class PercentCoupon extends Coupon {
        private final int percent;
        private final long capPaise;
        PercentCoupon(String code, long minOrderPaise, int percent, long capPaise) {
            super(code, minOrderPaise);
            this.percent = percent;
            this.capPaise = capPaise;
        }
        @Override protected long discountPaise(long amountPaise) { return Math.min(capPaise, amountPaise * percent / 100); }
    }

    // Realisation: an interface and the classes that implement it
    interface DeliveryFeePolicy { long feePaise(double km); }

    record FlatFee(long paise) implements DeliveryFeePolicy {
        public long feePaise(double km) { return paise; }
    }

    record DistanceFee(long basePaise, long perKmPaise) implements DeliveryFeePolicy {
        public long feePaise(double km) { return basePaise + Math.round(Math.ceil(km) * perKmPaise); }
    }

    public static void main(String[] args) {
        Coupon flat = new FlatCoupon("FLAT100", 30_000, 10_000);
        Coupon pct = new PercentCoupon("SAVE20", 0, 20, 8_000);
        System.out.println(flat.apply(50_000) + " " + flat.apply(20_000) + " " + pct.apply(50_000));
        // 40000 20000 42000

        DeliveryFeePolicy fee = new DistanceFee(2_000, 700);
        System.out.println(fee.feePaise(3.2) + " " + new FlatFee(3_000).feePaise(9));   // 4800 3000
    }
}
```

`Coupon` inheritance ka sahi use hai: base class extension ke liye bani hai, algorithm (`apply`) `final` hai, aur subclasses sirf ek documented hook bharti hain. Min-order aur "negative nahi" wale rules koi subclass tod nahi sakti. `DeliveryFeePolicy` ke paas koi shared state ya algorithm nahi, sirf contract, isliye interface.

### Dependency

Dependency = thodi der ka "use karta hai": parameter, local variable, `new` karke phenk dena, static call. Field nahi.

```mermaid
classDiagram
    direction LR
    InvoiceService --> TaxPolicy : tax
    InvoiceService ..> Order : render(order)
    InvoiceService ..> PdfWriter : creates
```

```java
import java.util.*;

public class DependencyDemo {
    record Order(String id, long amountPaise) {}

    interface TaxPolicy { long taxPaise(long amountPaise); }

    static final class PdfWriter {                                   // pretend PDF library
        private final StringBuilder out = new StringBuilder();
        void line(String text) { out.append(text).append('\n'); }
        String bytes() { return out.toString(); }
    }

    static final class InvoiceService {
        private final TaxPolicy tax;                                 // association: a field it keeps

        InvoiceService(TaxPolicy tax) { this.tax = Objects.requireNonNull(tax); }

        String render(Order order) {                                 // dependency: Order is only a parameter
            PdfWriter pdf = new PdfWriter();                         // dependency: a local it creates and drops
            pdf.line("Invoice " + order.id());
            pdf.line("Amount " + order.amountPaise() + ", GST " + tax.taxPaise(order.amountPaise()));
            return pdf.bytes();
        }
    }

    public static void main(String[] args) {
        InvoiceService invoices = new InvoiceService(amount -> amount * 5 / 100);
        System.out.print(invoices.render(new Order("ord-9", 40_000)));
        // Invoice ord-9
        // Amount 40000, GST 2000
    }
}
```

`InvoiceService` aur `TaxPolicy` ka rishta association hai (field, har call mein wahi object). `Order` aur `PdfWriter` sirf ek call ke liye aate hain: dependency. Interview mein farak simple: **field hai toh solid line, sirf parameter/local hai toh dashed**.

### Stereotypes: interface, abstract, enum

Naam ke upar `<<...>>` likha label stereotype hai. Common ones: `<<interface>>`, `<<abstract>>` (ya naam italic), `<<enumeration>>` (enum ke constants attributes ki jagah). Apne bhi bana sakte ho, jaise `<<record>>` ya `<<service>>`, jab tak team ko samajh aaye.

```mermaid
classDiagram
    class TripStatus {
        <<enumeration>>
        REQUESTED
        ONGOING
        COMPLETED
        CANCELLED
    }
    class PricingStrategy {
        <<interface>>
        +fare(t: Trip) Money
    }
    class Money {
        <<record>>
        +paise: long
    }
    Trip --> TripStatus
    Trip ..> PricingStrategy
```

Enum ko alag box mein dikhana interview mein achha signal hai: batata hai ki tumne states ko `String` ki jagah type banaya. Agar enum ke constants ka apna behaviour hai (har status ke allowed transitions), toh operations compartment mein ek line daal do.

## UML sequence diagrams

Class diagram structure dikhata hai; sequence diagram ek **use case ka flow**: kaun kisko, kis order mein, kya message bhejta hai. Isse hi pata chalta hai ki responsibilities sahi jagah hain ya saara kaam ek service kar rahi hai.

### Notation

- **Lifeline**: upar participant ka box, neeche dashed vertical line. Participant ek **object ya role** hai (`:OrderService`), class nahi.
- **Activation bar**: lifeline pe patla rectangle, jab tak us object ka method chal raha hai (Java stack pe uska frame hai).
- **Synchronous message**: solid line, **bhara** arrow head. Caller jawab ka wait karta hai. Normal method call.
- **Asynchronous message**: solid line, **open** arrow head. Caller wait nahi karta: queue mein daala, event publish kiya, executor ko submit kiya.
- **Return**: dashed line, wapas caller ki taraf (arrow head aksar open). Trivial returns aksar skip karte hain.
- **Self-message**: arrow apni hi lifeline pe wapas: private helper call.
- **Create**: naya object beech mein banta hai, uski lifeline wahin se shuru (`<<create>>` message). Destroy = lifeline ke end pe X.
- **Combined fragments**: box jisme upar operator likha ho. `alt` (if/else, har branch pe guard `[condition]`), `opt` (sirf if), `loop` (for/while), `par` (parallel).

```mermaid
sequenceDiagram
    participant A as Caller
    participant B as Service
    participant Q as Queue
    A->>+B: process(x)
    B->>B: validate(x)
    B-)Q: publish(event)
    B-->>-A: result
```

Mermaid cheat sheet: `->>` sync call, `-->>` return, `-)` async, `A->>+B` aur `B-->>-A` activation shuru/khatam, `create participant X` naya object, aur `alt`/`else`/`end`, `opt`/`end`, `loop`/`end` fragments.

### Realistic flow: order place karna

Food app pe "Place order" dabaya. Controller service ko bulata hai; coupon diya ho toh discount lagta hai; har cart line ka stock reserve hota hai; payment hota hai; success pe `Order` banta hai aur notification **async** jaata hai; failure pe stock release hota hai.

```mermaid
sequenceDiagram
    actor U as User
    participant C as OrderController
    participant S as OrderService
    participant I as InventoryService
    participant P as PaymentService
    participant N as NotificationService
    U->>+C: POST /orders
    C->>+S: placeOrder(cmd)
    opt coupon code present
        S->>S: applyCoupon(code, amount)
    end
    loop each cart line
        S->>+I: reserve(sku, qty)
        I-->>-S: ok
    end
    S->>+P: charge(userId, amount)
    P-->>-S: PaymentResult
    alt payment ok
        create participant O as Order
        S->>O: new Order(...)
        S-)N: orderPlaced(order)
        S-->>C: order
        C-->>U: 201 Created
    else payment failed
        S->>I: release(sku, qty)
        S-->>C: PaymentFailedException
        C-->>U: 402 Payment Required
    end
    deactivate S
    deactivate C
```

Ab wahi flow Java mein. Har arrow ek line hai:

```java
import java.util.*;

public class PlaceOrderFlow {
    record Line(String sku, int qty, long pricePaise) {}
    record PlaceOrderCommand(String userId, List<Line> lines, String couponCode) {}
    record PaymentResult(boolean ok, String paymentId) {}
    record Order(String id, String userId, long amountPaise, String paymentId) {}

    static final class PaymentFailedException extends RuntimeException {
        PaymentFailedException(String msg) { super(msg); }
    }

    static final class InventoryService {
        private final Map<String, Integer> stock = new HashMap<>(Map.of("biryani", 5, "lassi", 10));

        void reserve(String sku, int qty) {
            int left = stock.getOrDefault(sku, 0);
            if (left < qty) throw new IllegalStateException("out of stock: " + sku);
            stock.put(sku, left - qty);
        }

        void release(String sku, int qty) { stock.merge(sku, qty, Integer::sum); }

        int left(String sku) { return stock.getOrDefault(sku, 0); }
    }

    static final class PaymentService {
        private final long walletPaise;
        private int seq;

        PaymentService(long walletPaise) { this.walletPaise = walletPaise; }

        PaymentResult charge(String userId, long amountPaise) {
            if (amountPaise > walletPaise) return new PaymentResult(false, null);
            return new PaymentResult(true, "pay-" + (++seq));
        }
    }

    static final class NotificationService {
        private final Queue<Order> outbox = new ArrayDeque<>();      // a worker would drain this later

        void orderPlaced(Order order) { outbox.add(order); }        // async message: enqueue and return

        void drain() {
            for (Order o; (o = outbox.poll()) != null; ) System.out.println("[notify] " + o.id() + " confirmed for " + o.userId());
        }
    }

    static final class OrderService {
        private final InventoryService inventory;                    // every arrow out of OrderService
        private final PaymentService payments;                       // in the diagram is one of
        private final NotificationService notifications;             // these three fields
        private int seq;

        OrderService(InventoryService inventory, PaymentService payments, NotificationService notifications) {
            this.inventory = inventory;
            this.payments = payments;
            this.notifications = notifications;
        }

        Order placeOrder(PlaceOrderCommand cmd) {
            long amount = cmd.lines().stream().mapToLong(l -> l.pricePaise() * l.qty()).sum();
            if (cmd.couponCode() != null) {                          // opt
                amount = applyCoupon(cmd.couponCode(), amount);      // self-call
            }
            List<Line> reserved = new ArrayList<>();
            try {
                for (Line l : cmd.lines()) {                         // loop
                    inventory.reserve(l.sku(), l.qty());
                    reserved.add(l);
                }
            } catch (IllegalStateException e) {                      // not drawn in the diagram
                releaseAll(reserved);
                throw e;
            }
            PaymentResult result = payments.charge(cmd.userId(), amount);
            if (result.ok()) {                                       // alt
                Order order = new Order("ord-" + (++seq), cmd.userId(), amount, result.paymentId());   // create
                notifications.orderPlaced(order);                    // async
                return order;                                        // return arrow
            } else {                                                 // else
                releaseAll(reserved);
                throw new PaymentFailedException("insufficient balance for " + amount);
            }
        }

        private long applyCoupon(String code, long amount) {
            return code.equals("FLAT50") ? Math.max(0, amount - 5_000) : amount;
        }

        private void releaseAll(List<Line> lines) {
            lines.forEach(l -> inventory.release(l.sku(), l.qty()));
        }
    }

    static final class OrderController {
        private final OrderService service;

        OrderController(OrderService service) { this.service = service; }

        String post(PlaceOrderCommand cmd) {
            try {
                Order o = service.placeOrder(cmd);
                return "201 Created " + o.id() + " (" + o.amountPaise() + " paise, " + o.paymentId() + ")";
            } catch (PaymentFailedException e) {
                return "402 Payment Required: " + e.getMessage();
            }
        }
    }

    public static void main(String[] args) {
        InventoryService inventory = new InventoryService();
        NotificationService notifications = new NotificationService();
        OrderController api = new OrderController(
                new OrderService(inventory, new PaymentService(60_000), notifications));

        List<Line> cart1 = List.of(new Line("biryani", 2, 25_000), new Line("lassi", 1, 6_000));
        System.out.println(api.post(new PlaceOrderCommand("asha", cart1, "FLAT50")));

        List<Line> cart2 = List.of(new Line("biryani", 3, 25_000));
        System.out.println(api.post(new PlaceOrderCommand("ravi", cart2, null)));
        System.out.println("biryani left: " + inventory.left("biryani"));

        notifications.drain();
    }
}
```

Output:

```text
201 Created ord-1 (51000 paise, pay-1)
402 Payment Required: insufficient balance for 75000
biryani left: 3
[notify] ord-1 confirmed for asha
```

Notification `placeOrder` ke return hone ke baad print hua, kyunki async message sirf queue mein gaya tha. Real system mein ek alag worker (ya Kafka consumer) usko uthata. Out-of-stock wala failure path diagram mein nahi hai, aur ye theek hai: sequence diagram ek flow ka main raasta aur ek-do important branches dikhata hai, har exception nahi.

### Diagram se code, code se diagram

| Diagram mein | Java mein |
|---|---|
| `S ->> I: reserve(sku, qty)` | `inventory.reserve(sku, qty)`; `inventory` S ka field ya parameter hai |
| `I -->> S: ok` | Return value (ya `void` ka normal return) |
| `S ->> S: applyCoupon(...)` | Private helper method |
| `opt [condition]` | `if` bina `else` |
| `alt [a] / else [b]` | `if / else`, `switch`, ya `try / catch` |
| `loop [each line]` | `for` / `while` |
| `S -) N: orderPlaced(order)` | Queue mein `add`, event publish, `executor.submit(...)`: caller wait nahi karta |
| `create participant O` | `new Order(...)` |
| Activation bar | Method ka frame stack pe |

**Diagram se code**: har participant ek class; uski taraf aane wala har message us class ka ek public method; kisi participant se **nikalne wala** har arrow batata hai ki usko kaunse collaborators chahiye (constructor ke fields). Upar `OrderService` ke teen outgoing targets the, isliye teen `final` fields. Yaani sequence diagram se class diagram ki associations bhi nikal aati hain.

**Code se diagram**: entry method se shuru karo (controller), har collaborator call ko arrow banao, getters aur logging skip karo, `if`/`for` ko `alt`/`opt`/`loop` mein lapeto. Sirf ek use case per diagram.

## Diagrams in interviews

### 5–10 minute mein kitna detail

Do tarah ke rounds hote hain. **Design discussion** (classes ka design baat-cheet mein, 45 minute) mein diagram hi main output hai. **Machine coding** (60–120 minute mein chalta hua code) mein diagram ek 5 minute ka sketch hai, phir seedha code. Dono mein order yahi rakho:

1. **Core entities aur enums** (2 min): `Order`, `OrderLine`, `MenuItem`, `Customer`, `OrderStatus`. Sirf naam aur 2–3 key fields.
2. **Relationships** (2 min): main lines pe multiplicity, composition sirf jahan ownership saaf ho.
3. **Extension points** (2 min): jo cheezein badlengi unke interfaces, 1–2 implementations ke saath.
4. **Key operations** (2 min): central classes pe 2–3 methods (`placeOrder`, `cancel`, `total`).
5. **Ek sequence diagram, agar poocha jaaye**, sabse tricky flow ka (seat lock, payment failure). Warna zubaani walk-through kaafi hai.

Skip karo: getters/setters, constructors, private helpers, har field ka type, DB tables aur foreign keys.

Ye level kaafi hai:

```mermaid
classDiagram
    class OrderService {
        +placeOrder(cmd: PlaceOrderCommand) Order
    }
    class Order {
        -id: String
        -status: OrderStatus
        +total() Money
    }
    class OrderStatus {
        <<enumeration>>
        CREATED
        PAID
        CANCELLED
    }
    class PaymentService {
        <<interface>>
        +charge(userId: String, amount: Money) PaymentResult
    }
    OrderService --> InventoryService
    OrderService --> PaymentService
    OrderService --> NotificationService
    OrderService ..> Order : creates
    Order "1" *-- "1..*" OrderLine
    OrderLine --> MenuItem
    Order --> OrderStatus
    PaymentService <|.. UpiPayment
    PaymentService <|.. CardPayment
```

### Whiteboard aur Excalidraw

- **Layout**: upar entry point/services, beech mein domain entities, side mein interfaces aur unki implementations. Lines kam katengi.
- **Pehle boxes, phir lines.** Saare boxes bana ke hi relationships kheencho, warna jagah khatam.
- **Bolte raho**: "Order apni lines own karta hai, isliye filled diamond; payment interface hai kyunki UPI ke baad card aur wallet aayenge."
- **Tool kamzor ho toh label likho.** Excalidraw ya kisi doc tool mein diamond/triangle head na mile, toh line pe "owns", "implements", "uses" likh do. Shared Google Doc ya CoderPad mein text UML bhi theek hai: `Order 1 *-- 1..* OrderLine`, ya seedha Mermaid text.
- **Sketch ko zinda rakho.** Code likhte waqt design badla toh diagram bhi update karo; end mein interviewer dono milata hai.

### Common notation mistakes

1. **Aggregation vs composition ulta.** Test: part kaun banata hai, whole ke baad part zinda rehta hai ya nahi, part shared hai ya nahi. Shak ho toh plain association.
2. **Arrows ulte.** Inheritance ka triangle **parent** pe (child se parent ki taraf). Dependency ka arrow use karne wale se use hone wale ki taraf. Diamond **whole** pe, part pe nahi.
3. **Multiplicity galat end pe.** "Order ki 1..* lines" toh `1..*` OrderLine ke paas.
4. **Field do baar**: attribute bhi likha aur association line bhi.
5. **Association vs dependency mix**: method parameter ko solid line, ya field ko dashed.
6. **Sab bidirectional**: har line pe dono taraf arrow. Default one-way.
7. **ER diagram bana diya**: `customer_id: long` fields aur foreign keys. Class diagram object references dikhata hai, tables nahi.
8. **Over-detail**: getters, setters, `toString`. Interviewer ka time aur tumhara bhi.
9. **Sequence diagram mein**: classes ko participant banana (objects/roles hone chahiye), async arrow jabki code wait karta hai (Trap 7), ek diagram mein teen use cases.
10. **Role/state ke liye inheritance**: `PremiumUser extends User`, `CancelledOrder extends Order`. Badalne wali cheez field ya State pattern ([lld-09](#/topic/lld-09)), subclass nahi.

## Interview traps

Pehle khud socho, phir answer padho. Saare runnable snippets ka output mere JDK 25 pe chala ke liya gaya hai.

### Trap 1: library ne naya method joda

```java
import java.util.*;

public class CartTrap {
    static class Cart {                                          // shared library class
        protected final List<String> items = new ArrayList<>();

        public void add(String item) { items.add(item); }

        public void addAll(Collection<String> more) { items.addAll(more); }   // added in v2.3

        public int size() { return items.size(); }
    }

    static class LimitedCart extends Cart {                      // our rule: at most 3 items
        @Override public void add(String item) {
            if (items.size() >= 3) throw new IllegalStateException("cart full");
            super.add(item);
        }
    }

    public static void main(String[] args) {
        LimitedCart cart = new LimitedCart();
        cart.add("pen");
        cart.addAll(List.of("ink", "pad", "clip", "tape"));
        System.out.println(cart.size());
    }
}
```

**Answer: `5`.** `LimitedCart` v2.2 ke time likhi gayi thi, jab `addAll` tha hi nahi. v2.3 ka naya `addAll` seedha `items` mein daalta hai, `add()` ko call nahi karta, toh 3 ki limit bypass. Kisi ne `LimitedCart` chhua bhi nahi. Agar `Cart` ek interface hota aur `LimitedCart` usko implement karke andar ek `Cart` wrap karti, toh interface mein naya abstract `addAll` aate hi `LimitedCart` compile error deti, aur tumhe limit ke baare mein sochna padta (bas library usko default method na banaye).

### Trap 2: wrapper ka counter

```java
import java.util.*;

public class SelfTrap {
    interface Channel {
        void send(String to, String text);
        void broadcast(List<String> to, String text);
    }

    static final class EmailChannel implements Channel {
        @Override public void send(String to, String text) { /* SMTP call */ }

        @Override public void broadcast(List<String> to, String text) {
            for (String t : to) send(t, text);                   // self-call: 'this' is the EmailChannel
        }
    }

    static final class CountingChannel implements Channel {      // wrapper
        private final Channel inner;
        int sent;

        CountingChannel(Channel inner) { this.inner = inner; }

        @Override public void send(String to, String text) {
            sent++;
            inner.send(to, text);
        }

        @Override public void broadcast(List<String> to, String text) {
            inner.broadcast(to, text);                           // plain forwarding
        }
    }

    public static void main(String[] args) {
        CountingChannel ch = new CountingChannel(new EmailChannel());
        ch.broadcast(List.of("a@x.in", "b@x.in", "c@x.in"), "sale is live");
        System.out.println(ch.sent);
    }
}
```

**Answer: `0`.** `EmailChannel.broadcast` andar `send` call karta hai, par wahan `this` `EmailChannel` hai, wrapper nahi. Teen emails gaye, counter ko pata hi nahi chala. Ye SELF problem hai, inheritance ke double count ka ulta. Fix: wrapper `broadcast` ko khud apne `send` se implement kare (`for (String t : to) send(t, text);`), ya forward karke `sent += to.size()` kare. Wrapper ko decide karna hai ki kaunse methods "pure forward" hain aur kahan uska rule lagta hai.

### Trap 3: decorator ke baad `instanceof`

```java
public class WrapTrap {
    interface Channel { void send(String to, String text); }

    static final class SmsChannel implements Channel {
        @Override public void send(String to, String text) { System.out.println("sms(" + text.length() + " chars)"); }
    }

    static final class LoggingChannel implements Channel {
        private final Channel inner;
        LoggingChannel(Channel inner) { this.inner = inner; }
        @Override public void send(String to, String text) { inner.send(to, text); }
    }

    static void notify(Channel ch, String to, String text) {
        if (ch instanceof SmsChannel && text.length() > 160) {   // SMS limit
            text = text.substring(0, 157) + "...";
        }
        ch.send(to, text);
    }

    public static void main(String[] args) {
        String longText = "x".repeat(200);
        notify(new SmsChannel(), "9000000001", longText);
        notify(new LoggingChannel(new SmsChannel()), "9000000001", longText);
    }
}
```

**Answer: `sms(160 chars)` phir `sms(200 chars)`.** Wrap hote hi `ch instanceof SmsChannel` false ho gaya, toh limit lagi hi nahi. Concrete class pe type check composition ke saath tootne ke liye hi bana hai. Fix: behaviour interface mein daalo (`int maxLength()`, wrapper forward kare) ya truncation `SmsChannel` ke andar hi karo, jiske paas ye rule hai.

### Trap 4: mixin mein state

```java
import java.util.*;

public class MixinStateTrap {
    interface Taggable {
        Map<Object, Set<String>> TAGS = new HashMap<>();          // "state" for the mixin

        default void tag(String t) { TAGS.computeIfAbsent(this, k -> new TreeSet<>()).add(t); }
        default Set<String> tags() { return TAGS.getOrDefault(this, Set.of()); }
    }

    record Product(String sku) implements Taggable {}

    public static void main(String[] args) {
        Product a = new Product("paneer-tikka");
        a.tag("veg");
        Product b = new Product("paneer-tikka");                  // a different object
        b.tag("spicy");
        System.out.println(a.tags() + " " + (a == b));
    }
}
```

**Answer: `[spicy, veg] false`.** Interface ka field implicitly `public static final` hai: poore JVM mein ek hi `Map`. Records value se equal hain, toh do alag objects ek hi key ban gaye aur ek doosre ke tags dekh rahe hain. Upar se map har object ko hamesha ke liye pakde rakhta hai (memory leak), aur `HashMap` thread-safe bhi nahi. Fix: state class mein rakho (`private final Set<String> tags` field), interface sirf behaviour de.

### Trap 5: ye diagram kya keh raha hai?

```mermaid
classDiagram
    Car <|-- Vehicle
    Engine *-- Car
```

**Answer: dono relations ulte hain.** Pehli line kehti hai "`Vehicle extends Car`" (triangle `Car` pe hai, toh `Car` parent). Doosri kehti hai "`Engine` whole hai aur `Car` uska part". Sahi: `Vehicle <|-- Car` aur `Car *-- Engine`. Yaad rakho: triangle parent pe, diamond whole pe.

### Trap 6: diagram mein composition, code mein kuch aur

```java
import java.util.*;

public class LeakyOrder {
    record OrderLine(String sku, int qty) {}

    static class Order {                                          // drawn as: Order *-- OrderLine
        private final List<OrderLine> lines;

        Order(List<OrderLine> lines) { this.lines = lines; }

        public List<OrderLine> getLines() { return lines; }
    }
}
```

**Kya galat hai?** Lines bahar se aati hain aur caller ki list hi andar rakh li gayi; getter wahi list bahar de deta hai. Caller baad mein us list mein add/remove kar sakta hai, ek hi list do orders ko de sakta hai. Code ke hisaab se ye composition nahi, ek leaky aggregation hai. Composition banane ke liye: `Order` khud lines banaye (`addLine(item, qty)`), list `private` rahe, bahar sirf `List.copyOf(lines)` ya unmodifiable view jaaye, aur ho sake toh `OrderLine` ka constructor package-private/nested ho.

### Trap 7: async arrow, sync code

Diagram mein `S-)N: orderPlaced(order)` hai (async). Code:

```java nocheck
Order order = new Order(...);
CompletableFuture.runAsync(() -> sms.send(order)).join();   // "async"
return order;
```

**Kya galat hai?** `join()` result ka wait karta hai, toh ye sync hi hai: SMS gateway ki latency order API ki latency mein judti hai, aur SMS fail hua toh `join()` `CompletionException` phenkega, payment ho chuke order ki request fail ho jaayegi. Ya toh diagram sync karo, ya code ko sach mein async banao: `join()` hatao, errors task ke andar handle karo (`exceptionally`, logging), aur IO ke liye apna `Executor` do, kyunki bina executor ke `runAsync` aam taur pe common `ForkJoinPool` use karta hai. Aur bhi behtar: outbox/queue, jaise `PlaceOrderFlow` mein.

::: card
@q Composition over inheritance ka matlab kya hai?
@a Reuse ke liye `extends` karne ki jagah object ko field mein rakho (has-a) aur kaam usko forward karo (delegation). Tumhara code sirf andar wale object ke public interface pe depend karta hai (black-box reuse), runtime pe implementation badal sakte ho, aur features wrappers se stack kar sakte ho. Inheritance tab, jab sach mein is-a ho aur parent extension ke liye design hua ho.
:::

::: card
@q White-box reuse aur black-box reuse mein farak?
@a GoF ke terms. White-box = inheritance: child parent ke internals dekhta hai (`protected` fields, self-calls) aur unpe depend karne lagta hai, toh parent ka change child tod sakta hai. Black-box = composition: sirf public interface dikhta hai, andar ka code badle toh bhi tum safe. Isliye composition ka coupling kam hota hai.
:::

::: card
@q Fragile base class problem ka koi aisa example do jisme parent ne kuch "galat" nahi kiya?
@a Library v1 mein `receiveAll()` har item pe `receive()` call karta tha; humne audit ke liye sirf `receive()` override kiya. v2 mein library ne `receiveAll()` optimise karke seedha map update kar diya. Public behaviour same, library ke tests green, par hamari subclass ka batch audit khaali ho gaya. Subclass ek undocumented implementation detail (self-use) pe tiki thi. Fix: wrapper jo `Inventory` interface implement kare aur dono methods mein apna rule khud lagaye.
:::

::: card
@q Subclass explosion kya hai aur composition isko kaise solve karta hai?
@a Jab behaviour ke kai independent axes hon (channel × format × optional features), inheritance har combination ki class maangta hai: 3 × 2 × 4 = 24, aur naya feature sab double kar deta hai. Composition mein har axis ek interface (`Channel`, `Formatter`), optional features wrappers (`RetryingChannel`), aur ek object unhe jodta hai: 3 + 2 + 2 + 1 = 8, aur combination runtime pe banta hai. Strategy, Bridge aur Decorator isi idea pe hain.
:::

::: card
@q Composition ke nuksaan kya hain?
@a (1) Forwarding boilerplate: har interface method forward karna padta hai (IntelliJ: Generate → Delegate Methods). (2) SELF problem: wrapped object ke self-calls aur `this` callbacks wrapper ko bypass karte hain. (3) Identity: wrapper alag object hai, `instanceof ConcreteClass` false aur `equals` tumhe socha samajh ke likhna padta hai. (4) Indirection: code padhne mein ek layer aur. Phir bhi coupling aur flexibility ke liye ye trade-off aksar worth hai.
:::

::: card
@q SELF problem kya hai?
@a Composition mein jab andar wala object apna hi doosra method call kare, ya khud ko (`this`) kisi listener/callback mein register kare, toh wo call wrapper se nahi guzarti, kyunki `this` andar wala object hai. Example: `CountingChannel` ne `broadcast` forward kiya, andar `EmailChannel` ne teen baar apna `send` call kiya, counter 0 raha. Inheritance mein ulta hota hai: self-call override tak pahunchta hai.
:::

::: card
@q Inheritance kab sahi choice hai?
@a (1) Sach mein is-a aur stable parent, jaise custom exceptions `extends RuntimeException`. (2) Framework ki template-method classes jo extension ke liye bani aur documented hain: Spring `OncePerRequestFilter` (`doFilterInternal`), `AbstractRoutingDataSource` (`determineCurrentLookupKey`), JDK `AbstractList` (`get` + `size`). (3) Sealed hierarchy of closed variants (type inheritance). (4) Apni module ki abstract base jiske subclasses tumhare control mein hain.
:::

::: card
@q "Design and document for inheritance or else prohibit it" ka practical matlab?
@a Effective Java Item 19. Class default `final` rakho (ya `sealed` + `permits`). Extension allow karo toh self-use document karo (javadoc `@implSpec`, jaise `AbstractList.add` "calls add(size(), e)"), hooks kam rakho (`protected abstract` step + `public final` template method), aur constructor se overridable method kabhi call mat karo kyunki subclass ke fields tab tak set nahi hote.
:::

::: card
@q Interfaces ke default methods ko mixin ki tarah kaise use karte ho? Limits?
@a Chhoti capability interface mein: ek abstract accessor (`expiresAt()`) aur uspe default behaviour (`isExpired(clock)`, `timeLeft(clock)`). Koi bhi class kai aise interfaces implement kar sakti hai, bina common parent ke. Limits: instance state nahi (fields `public static final` shared hote hain), same default do interfaces se aaye toh override karna padta hai, `equals/hashCode/toString` ka default nahi bana sakte, aur naya default method purane implementors mein chupchaap aa jaata hai.
:::

::: card
@q `Collection.removeIf` default method se kya seekh milti hai?
@a Interface mein naya default method bhi fragile base class jaisa hai: har implementor mein bina pooche aa jaata hai. Jo wrapper har method ko lock mein chalane ka vaada karta hai (synchronized collection), wo `removeIf` override na kare toh default bina lock ke chalega. JDK ko `Collections.synchronizedCollection` mein `removeIf` override karke `synchronized (mutex)` lagana pada. Effective Java Item 21: interfaces design for posterity.
:::

::: card
@q UML mein visibility, static aur abstract kaise dikhate hain?
@a `+` public, `-` private, `#` protected, `~` package-private. Static member underline, abstract class ka naam aur abstract operations italic (ya `<<abstract>>` stereotype). Format: `- balance: long`, `+ debit(paise: long): boolean`. Mermaid mein member ke end pe `$` static aur `*` abstract.
:::

::: card
@q UML ke chhe relationships aur unke symbols batao.
@a Association: solid line, navigable end pe open arrow (field). Aggregation: solid line, khaali diamond whole pe. Composition: solid line, bhara diamond whole pe. Generalisation: solid line, khaali triangle parent pe (`extends`). Realisation: dashed line, khaali triangle interface pe (`implements`). Dependency: dashed line, open arrow use hone wale pe (parameter, local, `new`). Mermaid: `-->`, `o--`, `*--`, `<|--`, `<|..`, `..>`.
:::

::: card
@q Association aur dependency mein farak, Java code se kaise pehchanoge?
@a Association long-term hai: A ke paas B ka field, har call mein wahi object. Dependency temporary hai: B sirf method parameter, local variable, `new` karke phenka hua object ya static call. Rule: field = solid line (`-->`), sirf parameter/local = dashed (`..>`). `InvoiceService` ka `TaxPolicy` field association, `render(Order)` ka `Order` dependency.
:::

::: card
@q Aggregation aur composition mein farak? Code mein kaise dikhega?
@a Dono whole-part hain. Composition: whole part ko khud banata hai, part ek hi whole ka hai, whole ke bina part ka matlab nahi, aur part bahar leak nahi hota (`Order` aur `OrderLine`). Aggregation: part bahar se aata hai (`attach(p)`), whole ke baad bhi zinda, doosre whole mein ja sakta hai (`Zone` aur `DeliveryPartner`). Composition ke whole wale end pe multiplicity hamesha `1` ya `0..1`.
:::

::: card
@q Multiplicity `1`, `0..1`, `*`, `1..*` Java mein kaise implement karoge?
@a `1`: `final` field + constructor mein `requireNonNull`. `0..1`: nullable field, accessor `Optional` lautaye. `*`: collection, empty allowed. `1..*`: collection + constructor/remove mein "khaali nahi" check. Multiplicity line ke door wale end pe likhi jaati hai: "order ki 1..* lines" toh `1..*` OrderLine ke paas.
:::

::: card
@q Sequence diagram mein sync, async aur return messages kaise alag dikhte hain?
@a Sync: solid line, bhara arrow head, caller wait karta hai (normal method call; Mermaid `->>`). Async: solid line, open arrow head, caller aage badh jaata hai (queue, event, executor; Mermaid `-)`). Return: dashed line, open arrow (Mermaid `-->>`). Activation bar dikhata hai ki method kab tak chal raha hai.
:::

::: card
@q Sequence diagram ke `alt`, `opt`, `loop` fragments code mein kya hain?
@a `alt` = if/else (ya switch, try/catch), har branch pe guard `[condition]`. `opt` = sirf if, else nahi. `loop` = for/while. `par` = parallel branches. Self-message = private helper call, `create` = `new`. Aur kisi participant se nikalne wala har arrow batata hai ki uske kaunse collaborators (fields) hone chahiye.
:::

::: card
@q LLD interview mein 5–10 minute ke diagram mein kya draw karoge, kya skip?
@a Draw: core entities aur enums (2–3 key fields), main relationships multiplicity ke saath, extension points ke interfaces 1–2 implementations ke saath, central classes pe 2–3 key operations, aur poocha jaaye toh sabse tricky flow ka ek sequence diagram. Skip: getters/setters, constructors, private helpers, har field ka type, DB tables/foreign keys. Draw karte waqt reasoning bolte raho.
:::

::: card
@q UML diagrams mein sabse common galtiyaan?
@a Aggregation/composition ulta; inheritance triangle child pe ya diamond part pe; multiplicity galat end pe; field ko attribute aur line dono mein likhna; parameter ko solid line; sab kuch bidirectional; class diagram ki jagah ER diagram (foreign keys); getters/setters se bhara diagram; sequence diagram mein classes ko participant banana ya async dikhana jabki code wait karta hai.
:::

::: quiz
@q Mermaid mein `Account <|-- SavingsAccount` ka matlab?
@options
- `Account extends SavingsAccount`
- `SavingsAccount extends Account`
- `Account` ke paas `SavingsAccount` ka field hai
- `SavingsAccount` interface `Account` ko implement karta hai
@answer 2
@explain `<|--` mein triangle `Account` ki taraf hai, aur triangle hamesha parent pe hota hai. Solid line = class inheritance (generalisation). Interface implement hota toh dashed line: `Account <|.. SavingsAccount`.
:::

::: quiz
@q `InvoiceService` ka method `render(Order order)` hai, `Order` koi field nahi. Class diagram mein `InvoiceService` aur `Order` ke beech kaunsi line?
@options
- Composition (`*--`)
- Association (`-->`)
- Dependency (`..>`)
- Realisation (`..|>`)
@answer 3
@explain Order sirf ek call ke liye parameter ki tarah aata hai, `InvoiceService` usko yaad nahi rakhta. Temporary use = dependency, dashed arrow. Field hota toh association.
:::

::: quiz
@q Ye code kya print karega?
```java
import java.util.*;

public class Q3 {
    static class Base {
        protected final List<String> log = new ArrayList<>();
        public void put(String k) { log.add(k); }
        public void putAll(List<String> ks) { for (String k : ks) put(k); }
    }

    static class Audited extends Base {
        int audits;
        @Override public void put(String k) { audits++; super.put(k); }
        @Override public void putAll(List<String> ks) { audits += ks.size(); super.putAll(ks); }
    }

    public static void main(String[] args) {
        Audited a = new Audited();
        a.putAll(List.of("x", "y"));
        System.out.println(a.audits);
    }
}
```
@options
- 0
- 2
- 4
- Compile error
@answer 3
@explain `putAll` override ne 2 jode, phir `super.putAll` andar har key pe `put()` call karta hai, jo dynamic dispatch se `Audited.put` hai: 2 aur. Total 4. Parent v2 mein self-use hata de toh `put` override se kuch nahi judega aur answer 2 ho jaayega: subclass parent ke implementation pe tiki hai.
:::

::: quiz
@q 3 channels (Email, SMS, WhatsApp), 2 formats, aur 2 optional on/off features (retry, audit). Sirf inheritance se har combination ki class banani ho toh kitni concrete classes?
@options
- 7
- 12
- 24
- 48
@answer 3
@explain 3 × 2 × (2 × 2) = 24. Composition mein 3 channels + 2 formatters + 2 wrappers + 1 Notifier = 8 classes, aur naya feature +1 class hai, sab double nahi.
:::

::: quiz
@q `Order` apni `OrderLine` khud banata hai, list private rakhta hai, aur bahar sirf read-only copy deta hai. Sahi Mermaid line?
@options
- `Order "1" o-- "1..*" OrderLine`
- `OrderLine "1" *-- "1..*" Order`
- `Order "1" *-- "1..*" OrderLine`
- `Order ..> OrderLine`
@answer 3
@explain Strong ownership aur shared lifetime = composition, bhara diamond whole (`Order`) ki taraf. Option 2 mein diamond part pe hai, option 1 aggregation hai.
:::

::: quiz
@q Mermaid sequence diagram mein `S-)N: orderPlaced(order)` ka matlab?
@options
- Sync call, S jawab ka wait karta hai
- Async message, S wait kiye bina aage badhta hai
- N se S ko return value
- N ka naya object create hona
@answer 2
@explain `-)` open arrow head wala async message hai: queue mein daalna, event publish karna, executor submit. Sync call `->>` hota hai aur return `-->>`.
:::

::: quiz
@q `CountingChannel` (wrapper) `broadcast(list)` ko seedha `inner.broadcast(list)` pe forward karta hai. Andar `EmailChannel.broadcast` har address pe apna `send()` call karta hai. Wrapper ka `send()` counter badhata hai. 3 addresses ke baad counter?
@options
- 0
- 3
- 6
- `StackOverflowError`
@answer 1
@explain Andar wala object `this.send()` call karta hai, aur `this` `EmailChannel` hai, wrapper nahi. Ye SELF problem hai: composition mein self-calls wrapper ko bypass karte hain.
:::

::: quiz
@q Interface ke default methods ko mixin ki tarah use karne ki sabse badi limitation?
@options
- Ek class sirf ek interface implement kar sakti hai
- Default methods private fields padh nahi sakte, kyunki interface mein instance state hota hi nahi; fields `public static final` shared hote hain
- Default methods ko override nahi kar sakte
- Records interfaces implement nahi kar sakte
@answer 2
@explain Mixin behaviour de sakta hai, state nahi. State class mein rehti hai aur interface usko abstract accessor (`expiresAt()`) se padhta hai. Class kai interfaces implement kar sakti hai, default override bhi ho sakta hai, aur records interfaces implement karte hain.
:::

::: quiz
@q Inme se kaun sa inheritance ka sabse justified use hai?
@options
- `PremiumUser extends User`, kyunki premium user bhi user hai
- `LimitedCart extends Cart` (library class), taaki `add` mein limit laga sakein
- Spring ka `OncePerRequestFilter` extend karke `doFilterInternal` likhna
- `OrderService extends BaseService` taaki common logger mil jaaye
@answer 3
@explain `OncePerRequestFilter` template-method base class hai jo extension ke liye design aur document hui hai: tum ek hook bharte ho, flow base class sambhalti hai. Plan badal sakta hai (field banao), library class ka internals tumhe nahi pata (fragile base class), aur logger jaise kaam ke liye inheritance ki zaroorat nahi.
:::
