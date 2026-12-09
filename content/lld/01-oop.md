# OOP fundamentals: the 4 pillars in Java

Tum roz Spring Boot mein kaam karte ho: `OrderController` → `OrderService` → `OrderRepository`, aur beech mein ek `Order` entity jisme 15 fields, 30 getters/setters aur logic zero. Saara dimaag `OrderService` ke 200 line ke methods mein. Production mein ye chal jaata hai. Par Flipkart, PhonePe, Uber, Atlassian ya Swiggy ka **LLD / machine-coding round** exactly isi aadat ko pakadta hai. Wahan 60–90 minute mein ek problem (parking lot, Splitwise, elevator) ko classes mein todna hota hai, aur interviewer dekhta hai ki tumhari classes kuch *kaam* karti hain ya sirf *data dhoti* hain.

Is chapter mein OOP ke chaar pillars ko **design tool** ki tarah dekhenge, definition ki tarah nahi. Language ke rules (overriding, overloading, abstract class vs interface, sealed types, dynamic dispatch) [Java Core chapter 4](#/topic/java-04) mein ho chuke hain. Yahan sawaal ye hai: un tools se **achha model** kaise banta hai?

## LLD round mein interviewer kya dekhta hai

Machine-coding round mein "sahi output" sirf ek hissa hai. Rubric roughly aisa hota hai:

| Kya evaluate hota hai | Achha signal | Red flag |
|---|---|---|
| **Modelling** | Problem ke nouns sahi classes bane; entities, value objects, enums alag alag | Sab kuch `String` aur `int`, ek `Manager` class mein |
| **Responsibility assignment** | Har rule us class mein jiske paas uska data hai | Saara logic service mein, objects sirf getters/setters |
| **Extensibility** | Naya vehicle type ya payment method = ek nayi class, purana code untouched | Naya type = 6 jagah `switch` badlo |
| **Correctness** | Invariants enforced (ek copy do logon ko issue nahi hoti), edge cases handled | Validation zero, `null` har jagah |
| **Code quality** | Chhote methods, achhe naam, runnable `main` demo, poocha jaaye toh thread-safety | 300 line ka method, ya code compile hi nahi hota |

Ye track isi order mein build hota hai: OOP ke chaar pillars (ye chapter) → [SOLID](#/topic/lld-02) → [composition over inheritance aur UML](#/topic/lld-03) → [machine-coding round ka approach](#/topic/lld-04) → lld-05 se lld-11 tak design patterns → 20 machine-coding problems, [Parking Lot](#/topic/lld-m01) se Inventory System tak. Har problem isi chapter ki vocabulary pe chalegi.

## Object = state + behaviour

Object ka simple funda: **state** (fields) aur us state pe chalne wala **behaviour** (methods), ek saath. Class mein sirf fields hain aur logic kahin aur, toh wo object nahi, C-style `struct` hai. Sirf methods hain aur state nahi, toh wo functions ka dabba hai (utility class). Achhe domain object mein dono hote hain, aur behaviour ka asli kaam hai state ko **valid** rakhna.

### Problem statement se classes kaise nikalein

Interview mein requirement bol ke di jaati hai. Ek chhota running example lete hain:

> Library mein books hain, har book ki ek ya zyada copies. Member ek baar mein max 3 copies issue kar sakta hai. Copy 14 din ke liye issue hoti hai; late return pe Rs 10 per din fine. Librarian nayi books add karta hai.

Step 1: **nouns underline karo** → candidate classes. Step 2: **verbs** → candidate methods. Step 3: **filter karo**:

| Noun / verb | Decision | Kyun |
|---|---|---|
| Library | Class (entry point) | Catalogue rakhti hai, use cases expose karti hai |
| Book | Class | ISBN, title; apni copies ki owner |
| Copy | Class (`BookCopy`) | Physical item jo issue hota hai. Ek book ki 5 copies alag alag state mein ho sakti hain |
| Member | Class | Apne active loans aur limit jaanta hai |
| "issue" (ek event ki tarah) | Class (`Loan`) | Iska apna data hai: issue date, due date, return date |
| 14 din, Rs 10, max 3 | Attributes / policy values, class nahi | Kisi class ki property hain |
| Fine | Value object (`Money`) ya computed value | Iski koi identity nahi, sirf amount |
| Librarian | Actor, abhi class nahi | System ka user hai; roles/permissions maange jaayein tabhi model karo |
| issue, return, add | Methods | Kis class mein jaayenge? Neeche dekho |

Rule of thumb: noun class tab banta hai jab uska **apna state ya behaviour** ho. Sirf ek number ya naam hai toh wo field hai. Do nouns ek hi cheez hain (user/member, book/title), toh ek rakho.

Verb ka ghar kaise decide karein? Poocho: **"is kaam ke liye data kiske paas hai?"** (Craig Larman ke GRASP mein isko *Information Expert* kehte hain). "3 se zyada issue nahi" ke liye member ke active loans chahiye, toh check `Member` mein. "Fine kitna?" ke liye due date chahiye, toh `Loan` mein. "Copy free hai?" `BookCopy` khud jaanta hai.

::: tip
Interview mein code se pehle 2–3 minute ye noun/verb list zor se bolo aur rough class list likho. Interviewer ko turant dikh jaata hai ki tum modelling se shuru kar rahe ho, `main` se nahi. Poora flow [lld-04](#/topic/lld-04) mein.
:::

## Encapsulation: invariants ki hifazat

Encapsulation ka matlab "fields private, phir har field ka getter/setter" nahi hai. Wo toh public field ko do method calls mein lapet dena hai. Asli matlab: **object apne invariants khud protect kare**. Invariant = wo rule jo hamesha true rehna chahiye: "ek copy ek waqt pe ek hi member ke paas", "member ke paas max 3 books", "amount kabhi negative nahi".

### Pehle: anemic model

Spring projects ka typical style. Classes data bags hain, saare rules `LibraryService` mein:

```java
import java.util.*;

public class AnemicLibrary {
    static class BookCopy {                                       // just a bag of data
        private String id;
        private boolean available = true;
        public String getId() { return id; }
        public void setId(String id) { this.id = id; }
        public boolean isAvailable() { return available; }
        public void setAvailable(boolean available) { this.available = available; }
    }

    static class Member {
        private String name;
        private List<BookCopy> borrowed = new ArrayList<>();
        public String getName() { return name; }
        public void setName(String name) { this.name = name; }
        public List<BookCopy> getBorrowed() { return borrowed; }  // hands out the real list
        public void setBorrowed(List<BookCopy> borrowed) { this.borrowed = borrowed; }
    }

    static class LibraryService {                                 // every rule lives here
        static final int MAX_BOOKS = 3;

        void issue(Member m, BookCopy c) {
            if (!c.isAvailable()) throw new IllegalStateException(c.getId() + " already issued");
            if (m.getBorrowed().size() >= MAX_BOOKS) throw new IllegalStateException("limit reached");
            c.setAvailable(false);
            m.getBorrowed().add(c);
        }
    }

    public static void main(String[] args) {
        LibraryService service = new LibraryService();
        BookCopy c1 = new BookCopy();
        c1.setId("C1");
        Member asha = new Member();
        asha.setName("Asha");
        service.issue(asha, c1);

        // Another class needed a "quick fix" and skipped the service:
        c1.setAvailable(true);                                    // the copy looks free while Asha holds it
        Member ravi = new Member();
        ravi.setName("Ravi");
        service.issue(ravi, c1);                                  // the same copy is now issued twice
        for (int i = 0; i < 5; i++) asha.getBorrowed().add(new BookCopy());   // limit check bypassed

        System.out.println("Asha: " + asha.getBorrowed().size() + ", Ravi: " + ravi.getBorrowed().size());
        // Asha: 6, Ravi: 1  (and C1 sits in both lists)
    }
}
```

Service ka `issue()` bilkul sahi likha hai. Problem ye hai ki **rules optional hain**. Jo bhi code service ko bypass kare (doosri service, batch job, test helper, team ka naya banda), wo `setAvailable(true)` ya `getBorrowed().add(...)` se koi bhi invariant tod sakta hai. Martin Fowler isko **Anemic Domain Model** kehte hain: objects ke naam domain wale hain, par behaviour gayab.

### Baad mein: rich domain object

Ab rules unhi objects mein daalo jinke paas data hai:

```java
import java.util.*;

public class RichLibrary {
    static final class BookCopy {
        private final String id;
        private boolean issued;                                   // no setter: only this class flips it

        BookCopy(String id) {
            if (id == null || id.isBlank()) throw new IllegalArgumentException("copy id is required");
            this.id = id;
        }

        void markIssued() {
            if (issued) throw new IllegalStateException(id + " is already issued");
            issued = true;
        }

        void markReturned() {
            if (!issued) throw new IllegalStateException(id + " is not issued");
            issued = false;
        }

        boolean isAvailable() { return !issued; }
        String id() { return id; }
    }

    static final class Member {
        static final int MAX_BOOKS = 3;
        private final String name;
        private final List<BookCopy> borrowed = new ArrayList<>();

        Member(String name) { this.name = Objects.requireNonNull(name, "name"); }

        void borrow(BookCopy copy) {                              // tell, don't ask
            if (borrowed.size() >= MAX_BOOKS) {
                throw new IllegalStateException(name + " already has " + MAX_BOOKS + " books");
            }
            copy.markIssued();                                    // throws if someone else has it
            borrowed.add(copy);                                   // reached only if every check passed
        }

        void giveBack(BookCopy copy) {
            if (!borrowed.remove(copy)) throw new IllegalArgumentException(name + " does not have " + copy.id());
            copy.markReturned();
        }

        List<BookCopy> borrowed() { return Collections.unmodifiableList(borrowed); }   // read-only view
    }

    public static void main(String[] args) {
        BookCopy c1 = new BookCopy("C1");
        Member asha = new Member("Asha");
        Member ravi = new Member("Ravi");
        asha.borrow(c1);

        try {
            ravi.borrow(c1);
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());                   // C1 is already issued
        }

        try {
            asha.borrowed().add(new BookCopy("C2"));
        } catch (UnsupportedOperationException e) {
            System.out.println("outsiders cannot touch the list");
        }

        asha.giveBack(c1);
        ravi.borrow(c1);
        System.out.println(ravi.borrowed().size() + " " + c1.isAvailable());   // 1 false
    }
}
```

Kya badla, point by point:

- **Setters gaye.** `issued` sirf `markIssued()`/`markReturned()` se badalta hai, aur dono state transition check karte hain. Setter bolta hai "koi bhi, kabhi bhi, kuch bhi set kare"; domain method bolta hai "ye business action hai, iske rules hain".
- **Validated constructor.** Blank id wala `BookCopy` ban hi nahi sakta. Object bana hai toh valid hai. Creation complex ho toh static factory method (`Money.ofRupees(10)`) lo, naam se intent saaf hota hai.
- **Tell, don't ask.** Caller poochh ke khud decide nahi karta (`if (member.getBorrowed().size() < 3) ...`), seedha bolta hai `member.borrow(copy)`. Decision us object ka jiske paas data hai.
- **Collection leak band.** `borrowed()` read-only view deta hai; bahar se `add` kiya toh `UnsupportedOperationException`.
- **Checks pehle, mutation baad mein.** `borrow` saare checks karke hi state badalta hai. Beech mein exception aaye toh object half-updated nahi rehta.

### Defensive copies aur immutability

Internal state do raaston se leak hoti hai: **jab bahar se mutable cheez andar aati hai** (caller baad mein usko badal sakta hai) aur **jab tum andar ki cheez bahar dete ho**. Fixes:

| Situation | Tool | Dhyan rakho |
|---|---|---|
| Bahar dena, read-only | `Collections.unmodifiableList(list)` | Ye **view** hai: andar ki list badli toh view mein bhi dikhega |
| Bahar dena, snapshot | `List.copyOf(list)` | Unmodifiable copy; `null` elements pe NPE |
| Andar lena | Constructor mein `List.copyOf(arg)` ya `new ArrayList<>(arg)` | Caller ki list se rishta khatam |
| Value jo kabhi na badle | `record`, ya `final` class + `private final` fields | Badlav chahiye toh naya object return karo |

Value objects ke liye record best hai: fields `private final`, `equals`/`hashCode`/`toString` free, aur **compact constructor** mein validation ek hi jagah:

```java
import java.util.*;

public class ValueObjects {
    record Money(long paise) {
        Money {                                                   // compact constructor: validate once, here
            if (paise < 0) throw new IllegalArgumentException("negative amount: " + paise);
        }

        static Money ofRupees(long rupees) { return new Money(Math.multiplyExact(rupees, 100)); }

        Money plus(Money other) { return new Money(Math.addExact(paise, other.paise)); }   // a new object
        Money times(long n)     { return new Money(Math.multiplyExact(paise, n)); }

        @Override public String toString() { return String.format("Rs %d.%02d", paise / 100, paise % 100); }
    }

    record ReadingList(String owner, List<String> isbns) {
        ReadingList {
            Objects.requireNonNull(owner, "owner");
            isbns = List.copyOf(isbns);                           // defensive copy, and unmodifiable too
        }
    }

    public static void main(String[] args) {
        Money fine = Money.ofRupees(10).times(3);
        System.out.println(fine + " / " + fine.plus(new Money(50)));   // Rs 30.00 / Rs 30.50
        System.out.println(fine);                                  // Rs 30.00 : plus() did not change it

        List<String> src = new ArrayList<>(List.of("isbn-1"));
        ReadingList list = new ReadingList("Asha", src);
        src.add("isbn-2");                                         // the caller changes its own list later
        System.out.println(list.isbns());                          // [isbn-1]

        try {
            new Money(-1);
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());                    // negative amount: -1
        }
    }
}
```

`Money` ke paas setter nahi; `plus()` naya `Money` deta hai. Plain `long amount` ki jagah `Money` lene se validation ek jagah aa jaati hai, aur signature khud bolta hai ki ye paisa hai (paise vs rupees ka confusion khatam). Har cheez `String`/`long` mein rakhne ki aadat ko **primitive obsession** kehte hain. Yaad rakho: record sirf **shallow** immutable hai, isliye `List` component ko compact constructor mein `List.copyOf` karo.

::: warn
`final` field ka matlab hai "reference nahi badlega", object nahi. `private final List<Loan> loans = new ArrayList<>()` mein `add` ho sakta hai. Isliye getter se raw list kabhi mat do, chahe field `final` ho.
:::

### Anemic kab theek hai?

Har class rich nahi honi chahiye. Plain data classes/records in jagah bilkul theek hain:

- **DTOs**: request/response bodies, Kafka events, API contracts. Inka kaam data ek boundary se doosri tak le jaana hai, rules lagana nahi.
- **Pure CRUD**: jahan sach mein koi rule nahi, jaise admin screen pe master data edit.
- **Config/properties classes**, projections, read models.

Jahan rules hain (booking, payment, inventory), wahan domain model rich hona chahiye. Spring mein bhi: JPA entity mein `order.cancel()` likh sakte ho, aur service sirf **orchestration** kare (transaction, load/save, doosri services ko call).

## Abstraction: jo zaroori hai wahi model karo

Abstraction ke do matlab hain, aur LLD mein dono kaam aate hain.

**1. Model mein sirf wahi jo is problem ke liye matter kare.** Library system ko book ka ISBN aur title chahiye, uska weight aur font nahi. Ride-hailing app ko driver ki location aur rating chahiye; HR system ko usi insaan ki salary aur manager. Interview mein har socha hua attribute mat likho, sirf wo jo requirements mein use hoga.

**2. "Kya karta hai" dikhao, "kaise" chhupao.** Interface ek **contract** hai. Caller sirf contract pe depend karta hai; implementation ki details (HTTP calls, retries, vendor SDK) andar band rehti hain:

```java
import java.util.*;

public class CheckoutDemo {
    interface PaymentMethod {                                     // the contract: what, not how
        String pay(String orderId, long paise);                   // returns a payment reference
    }

    static final class UpiPayment implements PaymentMethod {
        private final String vpa;
        UpiPayment(String vpa) { this.vpa = Objects.requireNonNull(vpa); }

        @Override public String pay(String orderId, long paise) {
            // real code: call the PSP, poll the status, retry on timeout... all hidden from callers
            return "UPI-" + orderId + "-" + vpa;
        }
    }

    static final class CardPayment implements PaymentMethod {
        private final String last4;
        CardPayment(String last4) { this.last4 = Objects.requireNonNull(last4); }

        @Override public String pay(String orderId, long paise) {
            // real code: tokenise, 3-D Secure, gateway call...
            return "CARD-" + orderId + "-*" + last4;
        }
    }

    record CartItem(String sku, long unitPaise, int qty) {}

    static final class Checkout {
        private final Map<String, Integer> stock;
        Checkout(Map<String, Integer> stock) { this.stock = new HashMap<>(stock); }

        // High level: reads like the business steps, one level of detail
        String placeOrder(String orderId, List<CartItem> cart, PaymentMethod method) {
            reserveStock(cart);
            long total = totalOf(cart);
            String ref = method.pay(orderId, total);
            return orderId + " paid " + total + " via " + ref;
        }

        // Low level: the details live in private helpers
        private void reserveStock(List<CartItem> cart) {
            for (CartItem item : cart) {
                if (stock.getOrDefault(item.sku(), 0) < item.qty()) {
                    throw new IllegalStateException("out of stock: " + item.sku());
                }
            }
            for (CartItem item : cart) stock.merge(item.sku(), -item.qty(), Integer::sum);
        }

        private long totalOf(List<CartItem> cart) {
            return cart.stream().mapToLong(i -> i.unitPaise() * i.qty()).sum();
        }
    }

    public static void main(String[] args) {
        Checkout checkout = new Checkout(Map.of("pen", 10, "book", 2));
        List<CartItem> cart = List.of(new CartItem("pen", 1_000, 2), new CartItem("book", 25_000, 1));
        System.out.println(checkout.placeOrder("o1", cart, new UpiPayment("asha@upi")));
        System.out.println(checkout.placeOrder("o2", cart, new CardPayment("4242")));
        // o1 paid 27000 via UPI-o1-asha@upi
        // o2 paid 27000 via CARD-o2-*4242
    }
}
```

`Checkout` ko nahi pata UPI kaise kaam karta hai. Kal `WalletPayment` aaye toh `Checkout` ki ek bhi line nahi badlegi. `NotificationSender` (email, SMS, push) jaise interfaces almost har machine-coding problem mein aate hain. Contract design karte waqt:

- Naam **role** pe rakho (`NotificationSender`), technology pe nahi (`TwilioHelper`).
- Signature mein implementation ke types leak mat karo. `pay(...)` ne `HttpResponse` lautaya toh har caller HTTP se bandh gaya.
- Interface chhota rakho, utna hi jitna caller ko chahiye (Interface Segregation, [SOLID](#/topic/lld-02) mein).

### Ek class ke andar abstraction levels

`placeOrder()` dekho: teen lines, har line ek business step (stock reserve, total, payment). Loop, `merge`, stream sab private helpers mein. Isko **single level of abstraction** kehte hain: ek method ki saari lines ek hi level ki hon. Public method kahani sunaye, private methods details sambhalein, taaki interviewer top-level method padh ke hi design samajh le.

::: interview
"Abstraction aur encapsulation mein farak?" Achha jawab: "Abstraction **design** level pe decide karta hai ki bahar kya dikhega: contract, zaroori operations. Encapsulation **implementation** level pe ensure karta hai ki andar ki state sirf unhi operations se badle aur invariants na tootein. Interface abstraction deta hai; `private` fields + validated methods encapsulation." Saath mein ek example do: `PaymentMethod.pay()` abstraction hai, `BookCopy.markIssued()` ka state check encapsulation.
:::

## Inheritance: is-a vs has-a

Inheritance do cheezein ek saath deta hai: **type** (child ko parent ki jagah use kar sakte ho) aur **implementation** (parent ka code free mein). Zyada problems doosri wali se aati hain.

Pehla test: **is-a ya has-a?** `Car` *is a* `Vehicle`, toh inheritance candidate. `Car` *has an* `Engine`, toh field (composition). Par English sentence kaafi nahi. Asli test hai **behaves-like**: kya child, parent ki har jagah, bina surprise ke chal sakta hai? Ye Liskov Substitution Principle hai ([SOLID chapter](#/topic/lld-02) mein poori kahani). Preview: `ReadOnlyList extends ArrayList` banake `add()` mein exception phenko, toh har wo caller toot-ta hai jo `ArrayList` samajh ke `add` kar raha tha. Type ne vaada kiya, child ne toda.

Inheritance **sahi** hai jab:

- Sach mein subtype hai, aur parent ke saare invariants child pe bhi lagte hain.
- Parent **extension ke liye design** kiya gaya hai: abstract class, documented hooks, template method (jaise [java-04](#/topic/java-04) ka `ReportExporter`).
- Hierarchy tumhare control mein hai, aur zaroorat ho toh `sealed` se band bhi kar sakte ho.

Inheritance **galat** hai jab sirf code reuse ke liye ho. JDK ki apni galtiyaan: `Stack extends Vector`, toh stack pe `add(0, x)` bhi chal jaata hai aur LIFO ka vaada gaya. `Properties extends Hashtable`, toh `put(1, 2)` jaisi non-String entry daal sakte ho, jise `getProperty` dekhta hi nahi aur `store()` `ClassCastException` phenkta hai. Effective Java (Joshua Bloch) dono ko isi galti ke example ke roop mein deta hai.

### Fragile base class problem

Parent ki internal implementation tumhari samajh se alag nikli (ya baad mein badal gayi), aur child bina chhue toot gaya. Effective Java ka classic example:

```java
import java.util.*;

public class FragileBase {
    // Reuse by inheritance: looks harmless
    static class CountingSet<E> extends HashSet<E> {
        private int addCount = 0;

        @Override public boolean add(E e) {
            addCount++;
            return super.add(e);
        }

        @Override public boolean addAll(Collection<? extends E> c) {
            addCount += c.size();
            return super.addAll(c);                               // HashSet's addAll calls add() for each element
        }

        int addCount() { return addCount; }
    }

    // Reuse by composition: we own a Set, we do not become one
    static final class CountingSet2<E> {
        private final Set<E> inner = new HashSet<>();
        private int addCount = 0;

        boolean add(E e) {
            addCount++;
            return inner.add(e);
        }

        boolean addAll(Collection<? extends E> c) {
            addCount += c.size();
            return inner.addAll(c);                               // inner calls its own add(), not ours
        }

        int addCount() { return addCount; }
    }

    public static void main(String[] args) {
        CountingSet<String> s1 = new CountingSet<>();
        s1.addAll(List.of("a", "b", "c"));
        System.out.println(s1.addCount());                        // 6, not 3

        CountingSet2<String> s2 = new CountingSet2<>();
        s2.addAll(List.of("a", "b", "c"));
        System.out.println(s2.addCount());                        // 3
    }
}
```

3 elements, count 6. Kyun? `HashSet` ka `addAll` (jo `AbstractCollection` se inherit hota hai) andar har element ke liye `add()` call karta hai, aur dynamic dispatch se wo **hamara** overridden `add` hai, toh har element do baar gina gaya. Ye parent ka **implementation detail** tha, documented contract nahi; kal badal jaaye toh child phir alag behave karega. Composition wala `CountingSet2` sirf `Set` ka public API use karta hai, toh andar kuch bhi ho, count sahi.

Isi ka general naam hai **composition over inheritance**: extend karne ki jagah object field mein rakho aur zaroori calls forward karo. Forwarding classes, decorator aur "inheritance kab phir bhi theek hai" [lld-03](#/topic/lld-03) mein.

::: warn
LLD round mein `PremiumUser extends User`, `AdminUser extends User` jaisi hierarchy bina soche mat banao. User ka plan ya role badal sakta hai, par Java object ki class runtime pe nahi badalti. Upgrade ke liye naya object banana padega aur saare references update karne padenge. Jo cheez badalti hai use **field** banao: `User` *has a* `MembershipPlan`. Mini design mein exactly yahi karenge.
:::

## Polymorphism: type-code switch ki jagah objects

LLD round ka sabse common smell: ek `type` field (String ya enum) aur har jagah uspe `switch`:

```java
public class TypeCodeBefore {
    static long fee(String vehicleType, int hours) {
        switch (vehicleType) {
            case "BIKE":  return 20L * hours;
            case "CAR":   return 50L * hours;
            case "TRUCK": return 100L * hours + 200;              // loading charge
            default: throw new IllegalArgumentException("unknown type " + vehicleType);
        }
    }

    static String slotSize(String vehicleType) {                  // the same switch, copy #2
        switch (vehicleType) {
            case "BIKE":  return "SMALL";
            case "CAR":   return "MEDIUM";
            case "TRUCK": return "LARGE";
            default: throw new IllegalArgumentException("unknown type " + vehicleType);
        }
    }

    public static void main(String[] args) {
        System.out.println(fee("CAR", 3) + " " + slotSize("CAR"));   // 150 MEDIUM
        // fee("Car", 3) compiles fine and blows up only at runtime
    }
}
```

Teen problems: (1) naya type `BUS` aaya toh har `switch` dhoondh ke badlo, aur ek bhi chhoota toh runtime exception; (2) `"Car"` jaisa typo compile ho jaata hai; (3) ek type ka logic 5 files mein bikhra hai.

Polymorphic version mein har type apna behaviour khud jaanta hai, aur caller sirf interface se baat karta hai:

```java
import java.util.*;

public class PolymorphicPricing {
    enum SlotSize { SMALL, MEDIUM, LARGE }

    interface Vehicle {
        SlotSize slotSize();
        long hourlyRate();
        default long fee(int hours) { return hourlyRate() * hours; }
    }

    record Bike(String plate) implements Vehicle {
        public SlotSize slotSize() { return SlotSize.SMALL; }
        public long hourlyRate()   { return 20; }
    }

    record Car(String plate) implements Vehicle {
        public SlotSize slotSize() { return SlotSize.MEDIUM; }
        public long hourlyRate()   { return 50; }
    }

    record Truck(String plate) implements Vehicle {
        public SlotSize slotSize() { return SlotSize.LARGE; }
        public long hourlyRate()   { return 100; }
        @Override public long fee(int hours) { return Vehicle.super.fee(hours) + 200; }   // loading charge
    }

    public static void main(String[] args) {
        List<Vehicle> today = List.of(new Bike("KA01"), new Car("KA02"), new Truck("KA03"));
        for (Vehicle v : today) {
            System.out.println(v + " -> " + v.slotSize() + ", Rs " + v.fee(3));   // no switch anywhere
        }
        // Bike[plate=KA01] -> SMALL, Rs 60
        // Car[plate=KA02] -> MEDIUM, Rs 150
        // Truck[plate=KA03] -> LARGE, Rs 500
    }
}
```

Loop mein koi `switch` nahi. `v.fee(3)` runtime pe object ki actual class ka method chalata hai: yahi **dynamic dispatch** hai (JVM ise kaise karta hai, wo [java-04](#/topic/java-04) mein). Naya `Bus` = ek nayi class, baaki code untouched. Yahi Open/Closed principle hai: extension ke liye khula, modification ke liye band.

::: note
Real parking lot mein pricing vehicle se alag bhi badalti hai (weekend rate, hourly vs flat), toh wahan fee ek alag `PricingStrategy` object mein jaati hai. Ye Strategy pattern hai ([lld-09](#/topic/lld-09)) aur [Parking Lot](#/topic/lld-m01) mein use hoga. Idea wahi hai: `switch` ki jagah object.
:::

### Modern Java: sealed interface + pattern-matching switch

Har `switch` bura nahi hai. Java 17 ke `sealed` types aur Java 21 ka pattern-matching `switch` milke ek doosra raasta dete hain, jab **types ka set closed** ho:

```java
public class SealedPricing {
    sealed interface Vehicle permits Bike, Car, Truck {}
    record Bike(String plate) implements Vehicle {}
    record Car(String plate, boolean electric) implements Vehicle {}
    record Truck(String plate, int axles) implements Vehicle {}

    // Operations live outside the types: a new operation is just one more method
    static long fee(Vehicle v, int hours) {
        return switch (v) {
            case Bike _ -> 20L * hours;                           // '_' = unnamed pattern (Java 22+)
            case Car c when c.electric() -> 40L * hours;          // guard: EV discount
            case Car _ -> 50L * hours;
            case Truck t -> 100L * hours + 50L * t.axles();
        };                                                        // no default: the compiler checks coverage
    }

    static String slotSize(Vehicle v) {
        return switch (v) {
            case Bike _ -> "SMALL";
            case Car _ -> "MEDIUM";
            case Truck _ -> "LARGE";
        };
    }

    public static void main(String[] args) {
        Vehicle[] all = { new Bike("KA01"), new Car("KA02", true), new Car("KA03", false), new Truck("KA04", 3) };
        for (Vehicle v : all) System.out.println(v + " " + slotSize(v) + " Rs " + fee(v, 2));
        // Bike[plate=KA01] SMALL Rs 40
        // Car[plate=KA02, electric=true] MEDIUM Rs 80
        // Car[plate=KA03, electric=false] MEDIUM Rs 100
        // Truck[plate=KA04, axles=3] LARGE Rs 350
    }
}
```

Ye `switch` type-code wale se alag hai. Compiler ko `permits` se pata hai ki sirf teen types hain, toh `default` nahi chahiye. Kal `Bus` jodo toh har aisa `switch` **compile error** dega ("the switch expression does not cover all possible input values") jab tak case add na karo. Bhoola hua case runtime tak pahunchta hi nahi.

Toh kaunsa kab? Ye classic **expression problem** hai:

| | Polymorphism (method har class mein) | Sealed + pattern switch |
|---|---|---|
| Naya **type** jodna | Aasaan: ek nayi class | Mehenga: har `switch` mein case (compiler dhoondh ke deta hai) |
| Naya **operation** jodna | Mehenga: har class mein method | Aasaan: ek naya function |
| Behaviour kahan | Type ke andar (data + logic saath) | Type ke bahar (data alag, logic alag) |
| Kab lein | Types open-ended, naye aate rahenge (payment methods, notification channels) | Types closed aur stable, operations badhte rahenge (result types, events, commands) |

Interview mein "aage naye types aayenge" suna, toh polymorphism. Hierarchy chhoti, band aur data-jaisi ho, toh sealed + `switch`. Par **String/enum type-code pe bikhre hue `switch` kabhi nahi**. Records aur patterns ka poora syntax [java-13](#/topic/java-13) mein.

## Class relationships

Classes aapas mein kaise judi hain, ye UML ke chaar main relations se bola jaata hai. Interview mein naam ratne se zyada ye matter karta hai ki tum **ownership aur lifecycle** sahi samjho:

| Relation | Matlab | Java mein kaisa dikhta hai | Lifecycle |
|---|---|---|---|
| **Dependency** | Thodi der ke liye "uses" | Method parameter ya local variable, field nahi | Call ke baad koi rishta nahi |
| **Association** | Long-term "knows" | Field mein doosre object ka reference | Dono independent |
| **Aggregation** | Whole-part, part shared ho sakta hai | Field mein collection; part bahar se aata hai | Whole khatam, part zinda |
| **Composition** | Whole-part, strong ownership | Whole hi part banata hai aur bahar nahi deta | Whole ke saath part bhi khatam |

Aggregation aur composition dono association ke hi special cases hain. Library se example:

```java
import java.util.*;

public class Relationships {
    // Composition: a Book creates and owns its copies; a copy never exists without its book
    static final class Book {
        private final String isbn;
        private final String title;
        private final List<Copy> copies = new ArrayList<>();

        Book(String isbn, String title) {
            this.isbn = isbn;
            this.title = title;
        }

        Copy addCopy() {                                          // the whole creates the part
            Copy c = new Copy(isbn + "#" + (copies.size() + 1));
            copies.add(c);
            return c;
        }

        String title() { return title; }
        int copyCount() { return copies.size(); }
    }

    record Copy(String id) {}

    // Aggregation: a reading list groups books it did not create; the books live on without it
    static final class ReadingList {
        private final List<Book> books = new ArrayList<>();
        void add(Book b) { books.add(b); }                        // the part comes from outside
        int size() { return books.size(); }
    }

    static final class Member {
        private final String name;
        Member(String name) { this.name = name; }
        String name() { return name; }
    }

    // Association: a Loan keeps long-lived references to a Member and a Copy; all three live independently
    record Loan(Member member, Copy copy) {}

    // Dependency: SlipPrinter only uses a Loan during one call and keeps no field of it
    static final class SlipPrinter {
        String print(Loan loan) { return loan.member().name() + " has " + loan.copy().id(); }
    }

    public static void main(String[] args) {
        Book book = new Book("978-0134685991", "Effective Java");
        Copy first = book.addCopy();
        book.addCopy();

        ReadingList javaBooks = new ReadingList();
        javaBooks.add(book);
        System.out.println(javaBooks.size() + " " + book.title() + " copies=" + book.copyCount());
        // 1 Effective Java copies=2

        Loan loan = new Loan(new Member("Asha"), first);
        System.out.println(new SlipPrinter().print(loan));       // Asha has 978-0134685991#1
    }
}
```

```mermaid
classDiagram
    Book "1" *-- "1..*" Copy : owns
    ReadingList o-- Book : groups
    Loan --> Member
    Loan --> Copy
    SlipPrinter ..> Loan : uses
```

UML arrows: `*--` (bhara hua diamond) composition, `o--` (khaali diamond) aggregation, `-->` association, `..>` (dashed) dependency. Class aur sequence diagrams ki poori notation [lld-03](#/topic/lld-03) mein.

Composition ka practical test: part kaun banata hai? `Book.addCopy()` copy khud banata hai, isliye composition. `ReadingList.add(book)` bahar se bani book leta hai, isliye aggregation. Java mein GC hai, toh "part mar jaata hai" ka matlab hai ki domain mein whole ke bina part ka koi independent meaning nahi bachta.

## Cohesion, coupling aur Law of Demeter

**Cohesion**: class ke andar ki cheezein ek hi kaam ke around kitni judi hain. `BookCopy` ke saare methods uske issue status ke baare mein hain: high cohesion. `LibraryUtils` jisme fine calculation, email formatting aur date parsing sab ho: low cohesion. **Coupling**: ek class doosri class ki kitni details pe depend karti hai. Lakshya hamesha **high cohesion, low coupling**.

Quick test: class ko ek line mein describe karo. "LibraryManager books add karta hai aur fine nikaalta hai aur SMS bhejta hai aur report banata hai" mein teen "aur" = god class. Iska formal roop **Single Responsibility Principle** hai ("ek class, badalne ki ek wajah"), [lld-02](#/topic/lld-02) mein.

**Law of Demeter** ("sirf apne dosto se baat karo"): method sirf apne fields, apne parameters aur jo objects usne khud banaye, unke methods call kare. Unke andar ke objects mein ghus ke nahi:

```java nocheck
// Train wreck: the caller walks the whole object graph
String city = order.getCustomer().getAddress().getCity();

// Better: ask the object you already have; it decides how to answer
String city = order.shippingCity();
```

Pehli line mein caller ko poora object graph pata hai. Kal address customer se hat ke shipment mein chala jaaye toh ye line har jagah tootegi. Ye "dots ginna" nahi hai: `stream().filter().map()` ya builder chaining theek hai, kyunki wahan tum kisi aur object ke internals mein nahi ghus rahe.

### Designing for change: kya badlega?

Achha design har jagah interface nahi lagaata. Ek sawaal poocho: **"is problem mein kya badalne ki sabse zyada sambhavna hai?"** Wahi cheez interface ke peeche chhupao, baaki concrete rakho.

- Library: membership plans (limits, fine rate), notification channels, fine rules.
- Parking lot: vehicle types, pricing, slot allocation strategy.
- Payments: payment methods, gateways, retry policy.

Interview mein ye zor se bolo: "Pricing aur notification badal sakte hain, isliye interface. `Book` concrete, kyunki uske variants expected nahi." Har class ke saath aadatan interface (`BookService` + `BookServiceImpl`) overengineering hai aur time bhi khaata hai.

## equals, hashCode, toString: value objects vs entities

Domain objects do tarah ke hote hain, aur dono ki equality alag hai:

- **Value object**: apni values se pehchana jaata hai, identity se nahi. Do `Money(500)` interchangeable hain. Immutable hona chahiye. Examples: `Money`, `DateRange`, `Address`, `Isbn`. Java mein seedha **record**.
- **Entity**: apni **identity** se pehchana jaata hai, aur uski state badalti rehti hai. Naam badalne ke baad bhi member wahi member hai; same naam ke do members do alag log hain. Examples: `Member`, `Loan`, `Order`. `equals`/`hashCode` sirf stable id pe (ya override hi mat karo, default identity rehne do).

```java
import java.util.*;

public class ValueVsEntity {
    record Money(long paise) {}                                   // value object: same values = equal

    static final class Member {                                   // entity: same identity = equal
        private final String memberId;
        private String name;                                      // state may change, identity never

        Member(String memberId, String name) {
            this.memberId = Objects.requireNonNull(memberId);
            this.name = Objects.requireNonNull(name);
        }

        void rename(String newName) { this.name = Objects.requireNonNull(newName); }

        @Override public boolean equals(Object o) {
            return o instanceof Member other && memberId.equals(other.memberId);
        }

        @Override public int hashCode() { return memberId.hashCode(); }

        @Override public String toString() { return "Member[" + memberId + ", " + name + "]"; }
    }

    public static void main(String[] args) {
        System.out.println(new Money(500).equals(new Money(500)));      // true

        Member asha = new Member("M1", "Asha");
        Set<Member> members = new HashSet<>(Set.of(asha));
        asha.rename("Asha Rao");                                        // safe: hashCode uses only the id
        System.out.println(members.contains(asha));                     // true
        System.out.println(new Member("M2", "Asha Rao").equals(asha));  // false: same name, other person
        System.out.println(asha);                                       // Member[M1, Asha Rao]
    }
}
```

`hashCode` mein sirf immutable id li, isliye rename ke baad bhi `HashSet` member ko dhoondh leta hai; `name` bhi hash mein hota toh object galat bucket mein phans jaata. `toString` demo output readable rakhta hai, par bidirectional association (`Member` → `Loan` → `Member`) mein dono taraf ka `toString` ek doosre ko call kare toh `StackOverflowError`. Lombok ka `@Data`/`@ToString` bina soche lagao toh yahi hota hai. Poora `equals`/`hashCode` contract aur JPA entities ka tricky case [java-03](#/topic/java-03) mein.

## Worked mini design: library lending

Ab sab ek saath. Requirements (interview style, jaan-boojh ke chhote):

1. Library mein books (ISBN, title), har book ki ek ya zyada copies.
2. Member ka ek plan hota hai. Regular: max 2 books, 14 din, late fine Rs 10/din. Premium: max 5 books, 21 din, Rs 5/din. Aage aur plans aa sakte hain.
3. Borrow tabhi jab koi copy free ho aur member limit ke andar ho.
4. Return pe fine calculate ho, aur member ko notification jaaye (abhi console, baad mein SMS/email).

**Classes aur zimmedari** (noun/verb exercise ke baad):

| Class | Kya hai | Zimmedari |
|---|---|---|
| `Money` | Value object (record) | Non-negative amount, `times()` |
| `MembershipPlan` | Interface (`RegularPlan`, `PremiumPlan`) | Limit, loan days, fine rate |
| `NotificationSender` | Interface (`ConsoleSender`) | Message bhejna, channel chhupana |
| `Book` | Entity | Apni copies banana, free copy dhoondhna |
| `BookCopy` | Entity | Apna issued/returned state, galat transition reject karna |
| `Member` | Entity | Limit enforce karna, active loans rakhna |
| `Loan` | Entity | Due date, loan close karna, fine nikaalna |
| `Library` | Entry point | Catalogue, use cases orchestrate karna, notify karna |

```mermaid
classDiagram
    class MembershipPlan
    <<interface>> MembershipPlan
    class NotificationSender
    <<interface>> NotificationSender
    Library o-- Book : catalogue
    Library --> NotificationSender
    Library ..> Member : uses
    Book "1" *-- "1..*" BookCopy
    Member --> MembershipPlan
    Member "1" -- "0..*" Loan : active loans
    Loan --> BookCopy
    MembershipPlan <|.. RegularPlan
    MembershipPlan <|.. PremiumPlan
    NotificationSender <|.. ConsoleSender
```

```java
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

public class LibraryDemo {
    // ---------- value object ----------
    record Money(long rupees) {
        Money {
            if (rupees < 0) throw new IllegalArgumentException("money cannot be negative");
        }
        Money times(long n) { return new Money(Math.multiplyExact(rupees, n)); }
        @Override public String toString() { return "Rs " + rupees; }
    }

    // ---------- abstractions: the parts that are likely to change ----------
    interface MembershipPlan {
        int maxLoans();
        int loanDays();
        Money finePerDay();
    }

    static final class RegularPlan implements MembershipPlan {
        @Override public int maxLoans()      { return 2; }
        @Override public int loanDays()      { return 14; }
        @Override public Money finePerDay()  { return new Money(10); }
    }

    static final class PremiumPlan implements MembershipPlan {
        @Override public int maxLoans()      { return 5; }
        @Override public int loanDays()      { return 21; }
        @Override public Money finePerDay()  { return new Money(5); }
    }

    interface NotificationSender {
        void send(Member to, String message);
    }

    static final class ConsoleSender implements NotificationSender {
        @Override public void send(Member to, String message) {
            System.out.println("[to " + to.name() + "] " + message);
        }
    }

    // ---------- entities ----------
    static final class Book {
        private final String isbn;
        private final String title;
        private final List<BookCopy> copies = new ArrayList<>();       // composition: Book owns its copies

        Book(String isbn, String title, int copyCount) {
            if (copyCount < 1) throw new IllegalArgumentException("a book needs at least one copy");
            this.isbn = Objects.requireNonNull(isbn);
            this.title = Objects.requireNonNull(title);
            for (int i = 1; i <= copyCount; i++) copies.add(new BookCopy(isbn + "#" + i, this));
        }

        Optional<BookCopy> availableCopy() {
            return copies.stream().filter(BookCopy::isAvailable).findFirst();
        }

        String isbn()  { return isbn; }
        String title() { return title; }
    }

    static final class BookCopy {
        private final String id;
        private final Book book;
        private boolean issued;

        BookCopy(String id, Book book) {                               // in a real package: package-private
            this.id = id;
            this.book = book;
        }

        void markIssued() {
            if (issued) throw new IllegalStateException(id + " is already issued");
            issued = true;
        }

        void markReturned() {
            if (!issued) throw new IllegalStateException(id + " is not issued");
            issued = false;
        }

        boolean isAvailable() { return !issued; }
        String id()  { return id; }
        Book book()  { return book; }
    }

    static final class Member {
        private final String id;
        private final String name;
        private final MembershipPlan plan;
        private final List<Loan> activeLoans = new ArrayList<>();

        Member(String id, String name, MembershipPlan plan) {
            this.id = Objects.requireNonNull(id);
            this.name = Objects.requireNonNull(name);
            this.plan = Objects.requireNonNull(plan);
        }

        Loan borrow(BookCopy copy, LocalDate today) {
            if (activeLoans.size() >= plan.maxLoans()) {                 // polymorphism: no "if premium"
                throw new IllegalStateException(name + " already has " + plan.maxLoans() + " books");
            }
            copy.markIssued();
            Loan loan = new Loan(this, copy, today, today.plusDays(plan.loanDays()));
            activeLoans.add(loan);
            return loan;
        }

        Money giveBack(Loan loan, LocalDate today) {
            if (!activeLoans.remove(loan)) throw new IllegalArgumentException("not an active loan of " + name);
            return loan.close(today);
        }

        List<Loan> activeLoans() { return List.copyOf(activeLoans); } // snapshot, our list stays ours
        String name()            { return name; }
        MembershipPlan plan()    { return plan; }

        @Override public boolean equals(Object o) { return o instanceof Member m && id.equals(m.id); }
        @Override public int hashCode()           { return id.hashCode(); }
    }

    static final class Loan {
        private final Member member;
        private final BookCopy copy;
        private final LocalDate dueOn;
        private LocalDate returnedOn;                                  // null while the book is out

        Loan(Member member, BookCopy copy, LocalDate issuedOn, LocalDate dueOn) {
            if (dueOn.isBefore(issuedOn)) throw new IllegalArgumentException("due date before issue date");
            this.member = member;
            this.copy = copy;
            this.dueOn = dueOn;
        }

        Money close(LocalDate today) {
            if (returnedOn != null) throw new IllegalStateException("loan already closed");
            returnedOn = today;
            copy.markReturned();
            long lateDays = Math.max(0, ChronoUnit.DAYS.between(dueOn, today));
            return member.plan().finePerDay().times(lateDays);
        }

        LocalDate dueOn() { return dueOn; }
        BookCopy copy()   { return copy; }

        @Override public String toString() { return copy.id() + " due " + dueOn; }
    }

    // ---------- entry point: orchestrates, keeps no business rule of its own ----------
    static final class Library {
        private final Map<String, Book> catalogue = new HashMap<>();
        private final NotificationSender notifier;                     // depends on the contract only

        Library(NotificationSender notifier) { this.notifier = Objects.requireNonNull(notifier); }

        void addBook(Book book) {
            if (catalogue.putIfAbsent(book.isbn(), book) != null) {
                throw new IllegalArgumentException("duplicate isbn " + book.isbn());
            }
        }

        Loan borrow(Member member, String isbn, LocalDate today) {
            Book book = Optional.ofNullable(catalogue.get(isbn))
                    .orElseThrow(() -> new NoSuchElementException("no book with isbn " + isbn));
            BookCopy copy = book.availableCopy()
                    .orElseThrow(() -> new IllegalStateException("no free copy of " + book.title()));
            Loan loan = member.borrow(copy, today);
            notifier.send(member, "borrowed " + book.title() + ", due " + loan.dueOn());
            return loan;
        }

        Money giveBack(Member member, Loan loan, LocalDate today) {
            Money fine = member.giveBack(loan, today);
            notifier.send(member, "returned " + loan.copy().book().title() + ", fine " + fine);
            return fine;
        }
    }

    public static void main(String[] args) {
        Library library = new Library(new ConsoleSender());
        library.addBook(new Book("111", "Clean Code", 1));
        library.addBook(new Book("222", "Effective Java", 2));
        library.addBook(new Book("333", "Head First Design Patterns", 1));

        Member asha = new Member("M1", "Asha", new RegularPlan());
        Member ravi = new Member("M2", "Ravi", new PremiumPlan());
        LocalDate dec1 = LocalDate.of(2026, 12, 1);

        Loan cleanCode = library.borrow(asha, "111", dec1);
        library.borrow(asha, "222", dec1);
        try {
            library.borrow(asha, "333", dec1);
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }
        try {
            library.borrow(ravi, "111", dec1);
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        library.giveBack(asha, cleanCode, dec1.plusDays(17));        // due Dec 15, back Dec 18
        library.borrow(ravi, "111", dec1.plusDays(17));
        System.out.println(asha.activeLoans() + " " + ravi.activeLoans());
    }
}
```

Output:

```text
[to Asha] borrowed Clean Code, due 2026-12-15
[to Asha] borrowed Effective Java, due 2026-12-15
rejected: Asha already has 2 books
rejected: no free copy of Clean Code
[to Asha] returned Clean Code, fine Rs 30
[to Ravi] borrowed Clean Code, due 2027-01-08
[222#1 due 2026-12-15] [111#1 due 2027-01-08]
```

Chaaron pillars kahan dikhe:

- **Encapsulation**: `BookCopy` ka `issued` sirf `markIssued`/`markReturned` se badalta hai; `Member` limit khud check karta hai; `activeLoans()` copy deta hai; `Money`, `Book` aur `Loan` ke constructors validate karte hain.
- **Abstraction**: `Library` sirf `NotificationSender` aur `MembershipPlan` contracts jaanta hai. SMS lagana = ek nayi class, `Library` untouched.
- **Inheritance**: sirf interface implementation (type inheritance). Kahin `extends` ki zaroorat nahi padi, aur ye bhi lesson hai: plan field hai, toh upgrade bas ek field change, naya object nahi.
- **Polymorphism**: `plan.maxLoans()` aur `plan.finePerDay()` pe koi `if (premium)` nahi. Naya `StudentPlan` = ek class.

Ye design single-threaded hai. "Do log ek saath last copy borrow karein toh?" poocha jaaye, toh copy pick karna aur `markIssued` ek atomic step banana padega (lock ya compare-and-set). Full library system (reservations, search, concurrency) [lld-m16](#/topic/lld-m16) mein.

## LLD rounds ki common galtiyaan

1. **God class**: `LibraryManager` mein saara logic. Fix: har rule us class mein jiske paas data hai; entry point sirf orchestrate kare.
2. **Getters/setters everywhere**: IntelliJ ka "Generate → Getter and Setter" sab fields pe. Fix: setter sirf sach ke business action ke liye, aur business wala naam (`rename`, `markIssued`).
3. **Type-code switches**: `if (type.equals("CAR"))` chaar jagah. Fix: polymorphism; set closed ho toh sealed + exhaustive `switch`.
4. **Inheritance for code reuse**: `Car extends ParkingSpot` jaisa ajeeb rishta. Fix: is-a test, warna composition.
5. **Internal collections leak**: `getLoans()` raw `ArrayList` deta hai. Fix: unmodifiable view ya `List.copyOf`, badlav domain methods se.
6. **Validation zero**: negative amount, `null` names. Fix: constructor/factory mein validate, invalid object bane hi nahi.
7. **Primitive obsession**: `long amount`, `String status`. Fix: `Money`, enums, value records.
8. **Overengineering**: har class ka interface, patterns zabardasti. Fix: "kya badlega?" ka jawab do, sirf wahi abstract karo.
9. **Demo nahi**: 90 minute baad bhi code run nahi hota. Fix: jaldi ek end-to-end scenario `main` mein chalao, phir features badhao.

::: interview
Round ke end mein aksar aata hai: "Naya requirement, X add karo." Yahi asli test hai. Jawab "ek nayi class jo `MembershipPlan` implement karegi" hai, toh design achha hai. Jawab "`LibraryService` ke 4 methods mein `if` jodunga" hai, toh design wahin fail ho gaya.
:::

::: card
@q LLD / machine-coding round mein interviewer kya evaluate karta hai?
@a Paanch cheezein: modelling (sahi classes, entities vs value objects vs enums), responsibility assignment (har rule us class mein jiske paas data hai), extensibility (naya type = nayi class, purana code untouched), correctness (invariants aur edge cases), aur code quality (chhote methods, achhe naam, runnable demo, poocha jaaye toh thread-safety). Sirf output sahi hona kaafi nahi.
:::

::: card
@q Problem statement se classes kaise nikalte ho?
@a Nouns underline karo (candidate classes), verbs (candidate methods). Phir filter: jis noun ka apna state/behaviour hai wo class; sirf number ya naam hai toh attribute; duplicates merge; bahar ke actors (librarian) tabhi class jab roles maange jaayein. Event-jaise nouns (issue, booking, payment) aksar apni class bante hain kyunki unka apna data hota hai. Method ka ghar: "is kaam ka data kiske paas hai?" (Information Expert).
:::

::: card
@q Encapsulation sirf private fields + getters/setters hai?
@a Nahi. Har field ka getter/setter dena public field jaisa hi hai. Encapsulation ka matlab hai object apne invariants khud protect kare: validated constructor, setters ki jagah business methods (`markIssued()`, `withdraw()`) jo state transition check karein, aur internal collections ko bahar leak na karna. Object bana hai toh valid hai, aur bahar se koi usko invalid nahi bana sakta.
:::

::: card
@q Anemic domain model kya hai? Kab theek hai?
@a Jab domain classes sirf data bags hon (getters/setters) aur saara business logic service classes mein ho. Martin Fowler ne isko anti-pattern kaha, kyunki rules optional ho jaate hain: koi bhi service ko bypass karke setter se invariant tod sakta hai. Theek hai DTOs (request/response, events), pure CRUD, config classes aur read models ke liye, jahan koi business rule hai hi nahi.
:::

::: card
@q "Tell, don't ask" kya hai?
@a Object se data poochh ke bahar decision mat lo; object ko batao kya karna hai aur decision usko lene do. `if (acc.getBalance() >= amt) acc.setBalance(acc.getBalance() - amt)` ki jagah `acc.withdraw(amt)`. Fayda: rule ek jagah, invariant object ke andar, aur caller ko internals nahi pata.
:::

::: card
@q Getter se internal List return karne mein kya dikkat hai? Fix?
@a Caller list mein add/remove karke object ke invariants bypass kar sakta hai (limit check, consistency). `final` field se bhi ye nahi rukta, kyunki `final` sirf reference fix karta hai. Fix: `Collections.unmodifiableList(list)` (read-only view, andar ke changes dikhte hain) ya `List.copyOf(list)` (unmodifiable snapshot). Constructor mein aane wali list ki bhi defensive copy lo.
:::

::: card
@q Immutable class kaise banate ho?
@a Class `final` (ya record), saare fields `private final`, koi setter nahi, constructor mein validation, mutable inputs ki defensive copy andar lete waqt aur mutable state bahar dete waqt bhi copy/unmodifiable. Badlav chahiye toh naya object return karo (`money.plus(x)`). Record shallow immutable hai, toh `List` component ke liye compact constructor mein `List.copyOf` karo.
:::

::: card
@q Abstraction aur encapsulation mein farak?
@a Abstraction design ka sawaal hai: bahar kya dikhega, kaunsa contract (interface, public methods), aur kaunsi details irrelevant hain. Encapsulation implementation ka: andar ki state chhupi rahe aur sirf validated operations se badle. Interface abstraction deta hai, `private` fields + checks wale methods encapsulation. Dono saath chalte hain.
:::

::: card
@q Interface ko "contract" kyun kehte hain, aur "program to an interface" ka fayda?
@a Interface batata hai ki implementation kya karegi, kaise nahi. Caller sirf contract pe depend karta hai, toh implementation badalna (UPI se card, SMS se email) caller ko chhuta nahi, testing mein fake/mock dena aasaan, aur naye variants ek nayi class se aate hain. Naam role pe rakho (`NotificationSender`), aur signature mein implementation types (jaise `HttpResponse`) leak mat karo.
:::

::: card
@q Is-a vs has-a: inheritance kab sahi hai?
@a Inheritance tab jab child sach mein parent ka subtype ho aur parent ki har jagah bina surprise ke chal sake (Liskov), parent extension ke liye design kiya gaya ho (abstract class, documented hooks), aur hierarchy tumhare control mein ho. Sirf code reuse ke liye nahi. Has-a (Car has an Engine) ho, ya cheez runtime pe badal sakti ho (user ka plan), toh field/composition.
:::

::: card
@q Fragile base class problem kya hai?
@a Subclass parent ki internal implementation pe chupchaap depend kar leti hai, toh parent ka change (ya galat samjha gaya detail) child ko bina chhue tod deta hai. Classic: `HashSet` extend karke `add` aur `addAll` dono mein count badhao; `addAll` andar `add` call karta hai, toh 3 elements pe count 6. Fix: composition, yaani `Set` ko field mein rakho aur sirf public API forward karo.
:::

::: card
@q JDK mein inheritance ke galat use ke examples?
@a `Stack extends Vector`: stack pe `add(0, x)` aur `insertElementAt` bhi chal jaate hain, LIFO ka vaada toot-ta hai. `Properties extends Hashtable`: non-String key/value `put` kar sakte ho, jinhe `getProperty` ignore karta hai aur `store()` `ClassCastException` deta hai. Dono mein is-a relation tha hi nahi, sirf code reuse ke liye extend kiya gaya.
:::

::: card
@q Type-code switch ko polymorphism se kaise replace karte ho, aur kyun?
@a `switch (type)` jo kai jagah repeat ho, uski jagah ek interface (`Vehicle`) aur har type ki class jo apna behaviour (`fee()`, `slotSize()`) khud implement kare. Caller sirf interface method call karta hai, dynamic dispatch sahi version chalata hai. Fayda: naya type = nayi class (Open/Closed), typo compile time pe pakda jaata hai, ek type ka logic ek jagah.
:::

::: card
@q Sealed interface + pattern-matching switch kab, aur polymorphism kab?
@a Expression problem ka trade-off. Polymorphism mein naya type jodna sasta (ek class), naya operation mehenga (har class mein method). Sealed + exhaustive `switch` mein naya operation sasta (ek function), naya type mehenga, par compiler har incomplete `switch` pe error deta hai. Types open-ended hon (payment methods, channels) toh polymorphism; closed aur stable hon, operations badhte rahein (results, events, commands) toh sealed.
:::

::: card
@q Association, aggregation, composition aur dependency mein farak?
@a Dependency: thodi der use karna (method parameter/local), koi field nahi. Association: field mein long-term reference, dono independent. Aggregation: whole-part jahan part bahar se aata hai aur whole ke baad bhi zinda (ReadingList aur Book). Composition: whole part ko khud banata aur own karta hai, part ka whole ke bina matlab nahi (Book aur uski copies, Order aur OrderLines). UML: `..>`, `-->`, khaali diamond, bhara diamond.
:::

::: card
@q Cohesion aur coupling kya hain?
@a Cohesion: class ke methods aur fields ek hi kaam ke around kitne jude hain; high achha hai. Coupling: ek class doosri ki kitni internals pe depend karti hai; low achha hai. Test: class ko ek line mein bina "aur" ke describe karo. Low cohesion wali class (`LibraryUtils`, god class) ko responsibilities ke hisaab se todo.
:::

::: card
@q Law of Demeter kya hai?
@a "Sirf apne dosto se baat karo": method sirf apne fields, parameters aur khud banaye objects ke methods call kare, unke andar ke objects ke nahi. `order.getCustomer().getAddress().getCity()` violation hai kyunki caller poora object graph jaanta hai; `order.shippingCity()` behtar. Ye dots ginna nahi hai: stream ya builder chaining theek hai, kyunki wahan ek hi object ya nayi values hain.
:::

::: card
@q Value object aur entity mein farak? equals/hashCode kaise likhoge?
@a Value object values se pehchana jaata hai, immutable hota hai, aur interchangeable hai (`Money`, `DateRange`, `Address`); Java mein record, jo equals/hashCode values pe khud deta hai. Entity identity se pehchani jaati hai aur uski state badalti hai (`Member`, `Order`); equals/hashCode sirf stable id pe, mutable fields pe kabhi nahi, warna HashSet mein object kho jaata hai.
:::

::: card
@q Kya har class ke liye interface banana chahiye?
@a Nahi. Interface wahan jahan variation expected hai ya boundary hai: payment methods, notification channels, pricing, storage. Poocho "kya badlega?" aur wahi abstract karo. `BookServiceImpl` jaisi ek-implementation wali aadat machine-coding mein time khaati hai aur kuch nahi deti. Interviewer ko bolo kaunse axes extensible rakhe aur kyun.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class Q1 {
    public static void main(String[] args) {
        List<String> internal = new ArrayList<>(List.of("a"));
        List<String> view = Collections.unmodifiableList(internal);
        List<String> snapshot = List.copyOf(internal);
        internal.add("b");
        System.out.println(view.size() + " " + snapshot.size());
    }
}
```
@options
- 1 1
- 2 1
- 2 2
- `UnsupportedOperationException`
@answer 2
@explain `Collections.unmodifiableList` ek **view** hai: bahar se modify nahi kar sakte, par andar ki list badle toh view mein dikhta hai (2). `List.copyOf` us waqt ka snapshot leta hai (1). `internal` khud normal `ArrayList` hai, toh uspe `add` allowed hai.
:::

::: quiz
@q `Order` apni `OrderLine` objects khud banata hai, unhe bahar share nahi karta, aur order delete hone pe lines ka koi matlab nahi bachta. Ye kaunsa relation hai?
@options
- Dependency
- Association
- Aggregation
- Composition
@answer 4
@explain Whole (Order) part (OrderLine) ko banata aur own karta hai, aur part ka whole ke bina koi independent meaning nahi: ye composition hai (UML mein bhara hua diamond). Aggregation mein part bahar se aata hai aur whole ke baad bhi zinda rehta hai.
:::

::: quiz
@q Inme se kaunsa code "tell, don't ask" follow karta hai?
@options
- `if (acc.getBalance() >= amt) acc.setBalance(acc.getBalance() - amt);`
- `acc.withdraw(amt);` jahan `Account` khud balance check karke exception deta hai
- `AccountUtils.debit(acc.getBalance(), amt);`
- `accountService.validate(acc); acc.setBalance(0);`
@answer 2
@explain Decision us object ke andar jiske paas data hai. Baaki options data bahar nikaal ke bahar decide karte hain, toh rule optional ban jaata hai aur koi bhi setter se balance negative kar sakta hai.
:::

::: quiz
@q `CountingSet extends HashSet` mein `add` aur `addAll` dono override karke count badhaya. `addAll(List.of("a", "b", "c"))` ke baad count 6 aata hai. Asli wajah?
@options
- `HashSet` duplicates allow karta hai
- Inherited `addAll` andar har element ke liye `add()` call karta hai, jo dynamic dispatch se overridden `add` hai
- `List.of` har element do baar deta hai
- `addCount` field `volatile` nahi hai
@answer 2
@explain Ye fragile base class problem hai: subclass parent ke implementation detail (self-use: `addAll` → `add`) pe chupchaap depend kar gayi. Composition (Set ko field mein rakhna) se ye coupling khatam hoti hai.
:::

::: quiz
@q `sealed interface Vehicle permits Bike, Car` hai, aur kai jagah bina `default` ke pattern-matching `switch (vehicle)` likhe hain. Tum `record Bus(...) implements Vehicle` jodte ho aur `permits` mein daal ke project recompile karte ho. Kya hoga?
@options
- Sab compile hoga, `Bus` pe switch `null` return karega
- Jin `switch` mein `Bus` ka case nahi, wo compile error denge: switch does not cover all possible input values
- Compiler khud ek `default` branch add kar dega
- Sirf runtime pe `ClassCastException` aayega
@answer 2
@explain Sealed hierarchy pe `switch` exhaustive hona chahiye, aur compiler ye `permits` list se check karta hai. Naya type jodte hi har incomplete `switch` compile error deta hai, jo tumhe har us jagah le jaata hai jahan naya case sochna hai. Isliye aise `switch` mein `default` mat lagao.
:::

::: quiz
@q Inme se kaunsa sabse achha value object (record) candidate hai?
@options
- `Money` (amount)
- `Member` (id, naam, active loans)
- `Loan` (issue date, due date, return date jo baad mein set hoti hai)
- `Library` (catalogue)
@answer 1
@explain `Money` sirf apni value se pehchana jaata hai, immutable rakh sakte ho, aur do same amounts interchangeable hain. `Member`, `Loan`, `Library` ki identity hai aur state time ke saath badalti hai, toh wo entities hain.
:::

::: quiz
@q Kaunsi line Law of Demeter todti hai?
@options
- `order.total()`
- `order.getCustomer().getWallet().debit(amount)`
- `items.stream().filter(i -> i.qty() > 0).count()`
- `this.repository.save(order)`
@answer 2
@explain Caller customer ke andar ke wallet tak pahunch ke usko badal raha hai, yaani poora object graph jaanta hai. Behtar: `order.chargeCustomer(amount)` ya customer ko khud batao. Stream chaining violation nahi, wahan ek hi pipeline aur nayi values hain.
:::

::: quiz
@q Machine-coding round mein user ke Regular/Premium plan model karne ka sabse achha tareeka?
@options
- `class PremiumUser extends User`, `class RegularUser extends User`
- `User` mein `String planType` aur har jagah `if (planType.equals("PREMIUM"))`
- `User` has a `MembershipPlan` (interface), `RegularPlan`/`PremiumPlan` implementations
- Har plan ke liye alag `UserService`
@answer 3
@explain Plan runtime pe badal sakta hai (upgrade), par object ki class nahi badalti, toh inheritance galat hai. String type-code har jagah `if` failata hai. Composition + polymorphism: plan field hai, upgrade ek field change, aur naya plan ek nayi class.
:::

::: quiz
@q Inheritance ka sabse sahi reason kaunsa hai?
@options
- Parent ke do helper methods reuse karne hain
- Child sach mein parent ka subtype hai, har jagah substitute ho sakta hai, aur parent extension ke liye design kiya gaya hai
- Parent ke `protected` fields directly access karne hain
- Constructor likhne se bachna hai
@answer 2
@explain Inheritance type relation hai, code-sharing shortcut nahi. Sirf reuse ke liye extend karoge toh parent ke internals se coupling (fragile base class) aur galat type relation (`Stack extends Vector`) milega. Reuse ke liye composition.
:::
