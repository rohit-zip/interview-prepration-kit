# Structural II: Facade & Composite

Structural patterns ka ek hi sawaal hai: **objects ko jod ke badi structure kaise banayein, bina coupling ka jaal bune?** [Pichle chapter](#/topic/lld-07) ke teen patterns (Adapter, Decorator, Proxy) ek hi object ko wrap karte the: interface badalna, behaviour jodna, ya access control karna. Is chapter ke do patterns ka scale alag hai:

- **Facade** bahut saare objects ke aage **ek darwaza** khada karta hai. Client ko paanch services aur unka sahi order nahi jaanna padta, sirf ek method.
- **Composite** objects ka **tree** banata hai jise client **ek object ki tarah** treat karta hai. Ek file ho ya poora folder, `size()` dono pe chalta hai.

Dono machine-coding round mein lagbhag har problem mein dikhte hain: har problem ka top-level class (`ParkingLot`, `Atm`, `BookMyShow`) asal mein facade hai, aur jahan bhi "nested" shabd aaye (folders, menu categories, product bundles, org chart, AND/OR rules), wahan Composite. End mein do aur structural patterns, **Bridge** aur **Flyweight**, naam aur ek example ke level tak, aur saare saat structural patterns ki ek table.

## Facade: complex subsystem ke aage ek simple darwaza

### Intent

> **Facade**: ek subsystem ke bahut saare interfaces ke aage ek unified, higher-level interface do, taaki subsystem use karna aasaan ho jaaye.

### Problem

E-commerce checkout socho. Order place karne ke liye paanch services chahiye, aur **order matter karta hai**: pehle stock hold karo, phir price nikaalo, phir payment, phir courier book karo, phir customer ko SMS. Payment fail hua toh hold kiya hua stock wapas karna hai. Bina facade ke ye sequence har caller ko khud likhna padta hai:

```java nocheck
// Without a facade: the web controller, the mobile API, the admin "reorder" button
// and the nightly retry job ALL repeat this, and must get the order right every time
String holdId = inventory.reserve(items);
Quote quote = pricing.quote(items, coupon);
PaymentResult payment = gateway.charge(customerId, quote.total(), instrument);
if (!payment.success()) {
    inventory.release(holdId);               // forget this in one caller and stock leaks
    throw new CheckoutFailedException(payment.reason());
}
String awb = shipping.createShipment(orderId, pincode);
notifications.sms(customerId, "confirmed, tracking " + awb);
```

Dikkatein:

- **Duplication**: chaar callers, chaar copies. Kal "fraud check" step aaya toh chaaron jagah jodo.
- **Knowledge bikhra hua**: "fail pe release" jaise rules har caller ko yaad rakhne hain.
- **Coupling aur testing**: har caller paanch classes pe depend karta hai; `ShippingService` badla toh chaaron toote, aur har test mein paanch mocks.

### Structure

```mermaid
classDiagram
    class CheckoutFacade {
        +placeOrder(CheckoutRequest) OrderConfirmation
    }
    Client ..> CheckoutFacade : uses
    CheckoutFacade --> InventoryService
    CheckoutFacade --> PricingService
    CheckoutFacade --> PaymentGateway
    CheckoutFacade --> ShippingService
    CheckoutFacade --> NotificationService
```

Teen roles:

- **Facade** (`CheckoutFacade`): jaanta hai kaunsi subsystem class kis kaam ki hai aur kis order mein call karni hai. Kaam **delegate** karta hai, khud business rules nahi rakhta.
- **Subsystem classes**: asli kaam karti hain. Inhe facade ke baare mein **kuch nahi pata**. Facade ho ya na ho, ye waise hi chalti hain.
- **Client**: sirf facade se baat karta hai. Par GoF ka ek zaroori point: facade subsystem ko **lock nahi karta**. Kisi advanced client ko seedha `PricingService` chahiye toh wo use kar sakta hai.

### Implementation: checkout facade

```java
import java.util.*;

public class CheckoutFacadeDemo {
    // ---------- subsystem: five classes, each with its own API and rules ----------
    static final class InventoryService {
        private final Map<String, Integer> stock = new HashMap<>();
        private final Map<String, Map<String, Integer>> holds = new HashMap<>();
        private int nextHold = 1;

        InventoryService(Map<String, Integer> initial) { stock.putAll(initial); }

        String reserve(Map<String, Integer> items) {
            for (var e : items.entrySet()) {
                if (stock.getOrDefault(e.getKey(), 0) < e.getValue()) {
                    throw new IllegalStateException("out of stock: " + e.getKey());
                }
            }
            items.forEach((sku, qty) -> stock.merge(sku, -qty, Integer::sum));
            String holdId = "H" + nextHold++;
            holds.put(holdId, Map.copyOf(items));
            return holdId;
        }

        void release(String holdId) {
            Map<String, Integer> items = holds.remove(holdId);
            if (items != null) items.forEach((sku, qty) -> stock.merge(sku, qty, Integer::sum));
        }

        int available(String sku) { return stock.getOrDefault(sku, 0); }
    }

    record Quote(long subtotal, long discount, long tax, long total) {}

    static final class PricingService {
        private final Map<String, Long> priceList;                       // rupees

        PricingService(Map<String, Long> priceList) { this.priceList = Map.copyOf(priceList); }

        Quote quote(Map<String, Integer> items, String coupon) {
            long subtotal = 0;
            for (var e : items.entrySet()) subtotal += priceList.get(e.getKey()) * e.getValue();
            long discount = "FLAT100".equals(coupon) ? Math.min(100, subtotal) : 0;
            long tax = (subtotal - discount) * 5 / 100;                  // 5% tax, rounded down
            return new Quote(subtotal, discount, tax, subtotal - discount + tax);
        }
    }

    record PaymentResult(boolean success, String txnId, String reason) {}

    static final class PaymentGateway {
        PaymentResult charge(String customerId, long amount, String instrument) {
            if (instrument.endsWith("0000")) return new PaymentResult(false, null, "card declined");
            return new PaymentResult(true, "TXN-" + customerId + "-" + amount, null);
        }
    }

    static final class ShippingService {
        private int nextAwb = 1001;
        String createShipment(String orderId, String pincode) { return "AWB" + nextAwb++ + "-" + pincode; }
    }

    static final class NotificationService {
        void sms(String customerId, String text) { System.out.println("  [sms to " + customerId + "] " + text); }
    }

    // ---------- the facade: one simple entry point for one use case ----------
    record CheckoutRequest(String customerId, Map<String, Integer> items, String coupon,
                           String instrument, String pincode) {}

    record OrderConfirmation(String orderId, long amountPaid, String trackingId) {}  // facade's own type

    static final class CheckoutFailedException extends RuntimeException {
        CheckoutFailedException(String message) { super(message); }
    }

    static final class CheckoutFacade {
        private final InventoryService inventory;
        private final PricingService pricing;
        private final PaymentGateway payments;
        private final ShippingService shipping;
        private final NotificationService notifications;
        private int nextOrder = 1;

        CheckoutFacade(InventoryService inventory, PricingService pricing, PaymentGateway payments,
                       ShippingService shipping, NotificationService notifications) {
            this.inventory = inventory;
            this.pricing = pricing;
            this.payments = payments;
            this.shipping = shipping;
            this.notifications = notifications;
        }

        OrderConfirmation placeOrder(CheckoutRequest req) {
            String orderId = "ORD-" + nextOrder++;
            String holdId = inventory.reserve(req.items());                       // 1. hold stock (throws if short)
            Quote quote = pricing.quote(req.items(), req.coupon());               // 2. price the cart
            PaymentResult payment = payments.charge(req.customerId(), quote.total(), req.instrument());  // 3. pay
            if (!payment.success()) {
                inventory.release(holdId);                                        // undo step 1: nobody else will
                notifications.sms(req.customerId(), orderId + " failed: " + payment.reason());
                throw new CheckoutFailedException(orderId + " not placed: " + payment.reason());
            }
            String awb = shipping.createShipment(orderId, req.pincode());         // 4. book the courier
            notifications.sms(req.customerId(),                                   // 5. tell the customer
                    orderId + " confirmed, paid Rs " + quote.total() + ", tracking " + awb);
            return new OrderConfirmation(orderId, quote.total(), awb);
        }
    }

    public static void main(String[] args) {
        InventoryService inventory = new InventoryService(Map.of("phone", 2, "cover", 5));
        CheckoutFacade checkout = new CheckoutFacade(inventory,
                new PricingService(Map.of("phone", 15_000L, "cover", 300L)),
                new PaymentGateway(), new ShippingService(), new NotificationService());

        // The client knows one class and one method, not five services and their order
        OrderConfirmation ok = checkout.placeOrder(new CheckoutRequest(
                "asha", Map.of("phone", 1, "cover", 2), "FLAT100", "upi:asha@okbank", "560001"));
        System.out.println(ok);

        try {
            checkout.placeOrder(new CheckoutRequest(
                    "ravi", Map.of("phone", 1), null, "card:4111110000", "110001"));
        } catch (CheckoutFailedException e) {
            System.out.println("failed -> " + e.getMessage());
        }
        System.out.println("phones left: " + inventory.available("phone"));     // Ravi's hold went back
    }
}
```

Output:

```text
  [sms to asha] ORD-1 confirmed, paid Rs 16275, tracking AWB1001-560001
OrderConfirmation[orderId=ORD-1, amountPaid=16275, trackingId=AWB1001-560001]
  [sms to ravi] ORD-2 failed: card declined
failed -> ORD-2 not placed: card declined
phones left: 1
```

Dhyan dene wali cheezein:

- **Facade ke apne types**: `CheckoutRequest`, `OrderConfirmation`, `CheckoutFailedException`. Client ko `Quote`, `PaymentResult` ya hold id kabhi nahi dikhte, toh gateway badlne pe client ki ek line nahi badlegi.
- **Order aur compensation ek jagah**: "fail pe release" ek hi jagah likha hai. Chaar callers ho ya chaalis, sab sahi.
- **Facade thin hai**: discount ka rule `PricingService` mein, stock ka `InventoryService` mein; facade sirf sequence jaanta hai. Wahi idea jo [lld-01](#/topic/lld-01) ke `Library` mein tha: entry point orchestrate karta hai, business rule nahi rakhta.
- **Constructor injection**: test mein fakes dena aasaan, aur Spring mein ye ek normal `@Service` bean hai.

::: note
Real system mein ye paanch services alag microservices hon toh `placeOrder` ek database transaction nahi reh sakta. Payment ho gaya aur courier booking fail hui toh refund bhi chahiye. Is "har step ka undo step" wale design ko **Saga** kehte hain; HLD track ka [2PC vs Saga chapter](#/topic/hld-16) dekho. Facade wahi jagah hai jahan ye orchestration rehta hai.
:::

### Real-world examples

**SLF4J (Simple Logging Facade for Java).** Naam mein hi facade hai. Tumhara code sirf `org.slf4j.Logger` API pe likha jaata hai:

```java nocheck
private static final Logger log = LoggerFactory.getLogger(OrderService.class);
log.info("placing order {}", orderId);       // who writes this line? decided by the classpath, not by this code
```

Actual likhne ka kaam ek **provider** karta hai: Logback, Log4j 2 (`log4j-slf4j2-impl`), `slf4j-simple`, ya JUL (`slf4j-jdk14`). SLF4J 2.x providers `ServiceLoader` se dhoondhta hai; koi na mile toh warning ("No SLF4J providers were found.") deke **NOP logger** pe chala jaata hai, yaani logs chupchaap gayab. Spring Boot ka default logging starter Logback laata hai; Log4j 2 chahiye toh starter swap karo, app code untouched. Isiliye libraries SLF4J pe likhti hain. Precisely: SLF4J API facade hai, aur har provider us backend ka adapter.

**Spring `JdbcTemplate`.** Plain JDBC mein har step tumhara: connection, `PreparedStatement`, params, `ResultSet` loop, sab reverse order mein close, aur checked `SQLException` ke vendor codes decode karna. `JdbcTemplate` ke peeche ye sab chhup jaata hai:

```java nocheck
// JdbcTemplate: you give SQL + row mapping, it owns the JDBC workflow
List<String> names = jdbcTemplate.query(
        "SELECT name FROM customer WHERE city = ?",
        (rs, rowNum) -> rs.getString("name"),
        "Pune");

// JdbcClient (Spring Framework 6.1+): a fluent facade on top of JdbcTemplate itself
List<String> sameNames = jdbcClient.sql("SELECT name FROM customer WHERE city = :city")
        .param("city", "Pune")
        .query(String.class)
        .list();
```

Andar `JdbcTemplate` connection `DataSourceUtils` se leta hai (toh chal rahe Spring transaction mein shaamil ho jaata hai), statement close aur connection release karta hai, aur `SQLException` ko unchecked `DataAccessException` hierarchy (jaise `DuplicateKeyException`) mein translate karta hai. Uska apna Javadoc `JdbcClient` ko "a more focused and convenient facade on top of this" kehta hai. Aur achhe facade ki tarah ye subsystem lock nahi karta: raw `Connection` chahiye toh `execute(ConnectionCallback)` hai. (Callbacks wala structure Template Method hai, [lld-10](#/topic/lld-10).)

**Spring `RestClient`** (Framework 6.1+). Javadoc ke shabdon mein: "a fluent, synchronous API over underlying HTTP client libraries such as the JDK HttpClient, Apache HttpComponents, and others". `client.get().uri("/customers/{id}", 42).retrieve().body(Customer.class)` ke peeche URI template expansion, message converters se JSON ↔ object, aur status handling (by default 4xx pe `HttpClientErrorException`, 5xx pe `HttpServerErrorException`) chhupa hai. Underlying library badlo, calling code same. Spring Framework 7.1 mein `RestTemplate` deprecated (for removal in 8.0) hai, `RestClient` uski jagah.

### Facade vs service layer vs API gateway

Teeno "ek entry point jo peeche ki complexity chhupaye" lagte hain, par level alag hai:

| | Facade (GoF) | Service layer (Spring `@Service`) | API gateway |
|---|---|---|---|
| Level | Object level, ek process ke andar | Application architecture ki layer, process ke andar | Network/infra level, alag deployable |
| Kya chhupata hai | Ek subsystem ki classes | Domain model + repositories; use cases expose karta hai | Poore backend ki microservices |
| Kya karta hai | Calls ka sequence, simple API | Use-case orchestration, **transaction boundary**, security | Routing, auth/token check, rate limiting, TLS termination, kabhi request aggregation |
| Business logic | Nahi, sirf orchestration | Use-case level logic | Nahi, sirf cross-cutting concerns |
| Example | `CheckoutFacade`, `JdbcTemplate` | `OrderService.placeOrder()` with `@Transactional` | Spring Cloud Gateway, Kong, AWS API Gateway |

Practically ek service-layer method aksar facade **hi hota hai** (Fowler ki PoEAA mein service layer ke ek style ka naam hi "domain facade" hai). API gateway network pe wahi idea hai: mobile app 6 microservices ki jagah ek endpoint call kare. **BFF (Backend for Frontend)** uska variant hai: har client type ke liye alag aggregating facade. Gateway ki poori kahani HLD track ke [load balancers & API gateway chapter](#/topic/hld-05) mein; poora track [yahan](#/track/hld).

### Facade vs Adapter (aur Mediator)

| | Facade | Adapter | Mediator |
|---|---|---|---|
| Problem | Subsystem complex hai | Interface mismatch: jo hai wo expected shape mein fit nahi | Kai objects aapas mein ulajh ke baat kar rahe hain |
| Interface | **Naya**, simpler interface banata hai | **Pehle se tay** (target) interface implement karta hai | Colleagues ke beech communication ka hub |
| Kitne objects | Aksar kai classes | Aksar ek object (adaptee) | Kai colleagues |
| Direction | One-way: subsystem facade ko nahi jaanta | One-way | Two-way: colleagues mediator ko jaante hain aur usi se baat karte hain |
| Example | `CheckoutFacade`, SLF4J API | Legacy SMS client → `NotificationSender`, `InputStreamReader` | Chat room, air-traffic control |

Ek line yaad rakho: **Adapter purane interface ko reuse karta hai, Facade naya interface define karta hai.** Adapter ki poori details [lld-07](#/topic/lld-07) mein, Mediator [lld-11](#/topic/lld-11) mein.

### Kab use karein, kab nahi

Use karo jab:

- Ek use case ke liye kai classes sahi order mein call karni padti hain, aur ye sequence kai callers mein repeat ho raha hai.
- Subsystem ko layers mein baantna hai: har layer ka ek entry point.
- Bade third-party/legacy API ka sirf thoda hissa chahiye: apna chhota facade banao, baaki code library se decoupled.

Mat use karo jab:

- Peeche sirf ek class hai aur facade har method as-is forward karega: wo facade nahi, extra layer hai.
- Har caller ko alag combination chahiye, koi common sequence hai hi nahi.

### Pitfalls

1. **God object.** Sabse bada risk. `EcommerceFacade` jisme checkout, returns, refunds, reviews ke 60 methods aur 15 dependencies: har feature isi file ko chhoota hai, test mein 15 mocks. Signs: lamba constructor, unrelated methods, class ek line mein bina "aur" ke describe nahi hoti. Fix: **use case ya bounded context ke hisaab se alag facades** (`CheckoutFacade`, `ReturnsFacade`), aur rules wapas domain objects mein.
2. **Leaky facade.** Facade subsystem ke types return kare (vendor response, JPA entities, vendor exceptions) toh client phir se subsystem se bandh gaya (trap 6).
3. **Facade mein business rules.** "5000 se upar free shipping" facade mein likha toh doosre facade mein duplicate hoga. Facade sequence jaane, rules domain jaane.
4. **Partial failure bhoolna.** Step 1 ne state badli, step 3 fail hua, undo kisi ne nahi kiya: stock leak (trap 5). Spring mein ek aur galti: poore facade method pe `@Transactional` lagake andar payment gateway ki HTTP call. DB connection network call jitni der pakda rehta hai, aur rollback remote charge ko undo nahi karta ([spring-09](#/topic/spring-09)).
5. **Har cheez ke aage facade.** Facade ke upar facade, har layer sirf forward kare: indirection badhi, value zero.
6. **Static singleton facade.** `CheckoutFacade.getInstance()` jo andar `new PaymentGateway()` kare, test mein fake inject hi nahi ho sakta. Ek instance theek hai, par DI container ka singleton bean, hard-coded static nahi ([lld-05](#/topic/lld-05)).

### Machine-coding mein Facade

Har machine-coding problem ka **top-level class** facade hota hai, chahe tum use ye naam do ya na do:

| Problem | Facade | Peeche ka subsystem |
|---|---|---|
| [Parking Lot](#/topic/lld-m01) | `ParkingLot.park(vehicle)` → `Ticket` | Slot allocation strategy, floors, pricing, payment, display boards |
| [BookMyShow](#/topic/lld-m05) | `BookingService.book(showId, seats, user)` | Seat locking, pricing, payment, notification |
| [ATM](#/topic/lld-m13) | `Atm.withdraw(card, pin, amount)` | Card reader, bank/auth service, cash dispenser (denominations), receipt printer |
| [Library](#/topic/lld-m16) | `Library.borrow(member, isbn)` | Catalogue, member limits, loans, notifications |

Isse demo aasaan ho jaata hai: `main` ya command parser sirf facade ke methods call karta hai, aur interviewer top-level class padh ke poora flow samajh leta hai.

::: tip
Interview mein facade ko bolke introduce karo: "`ParkingLot` mera facade hai: client sirf `park` aur `unpark` jaanta hai. Andar slot allocation `SlotAllocationStrategy` ke paas hai aur fee `PricingStrategy` ke paas, toh rules facade mein nahi hain." Is ek line se interviewer ko layering, Strategy pattern aur thin facade, teeno dikh jaate hain.
:::

## Composite: part-whole tree ko ek jaisa treat karo

### Intent

> **Composite**: objects ko tree structure mein compose karo taaki part-whole hierarchy represent ho, aur client akele object aur objects ke group ko **ek hi tarah** treat kar sake.

### Problem

File explorer socho. Folder mein files bhi hain aur folders bhi, aur folders ke andar phir wahi. Bina Composite ke har operation ko tree ki shape pata honi chahiye:

```java nocheck
// Without Composite: every operation re-learns the tree's shape
long sizeOf(Object node) {
    if (node instanceof MyFile f) return f.bytes();
    if (node instanceof MyFolder d) {
        long total = 0;
        for (Object child : d.items()) total += sizeOf(child);
        return total;
    }
    throw new IllegalArgumentException("unknown node: " + node);
}
// ...and the same instanceof walk again in count(), print(), search(), delete()
```

Naya node type (shortcut, zip archive) aaya toh har aisa method badlo.

Composite ka funda: **file aur folder dono ek common interface implement karein.** Folder us interface ke children rakhta hai aur har operation unhe delegate karke result combine karta hai. Client ko farq hi nahi padta ki haath mein leaf hai ya poora tree.

### Structure

```mermaid
classDiagram
    class FsNode {
        <<interface>>
        +name() String
        +size() long
        +fileCount() int
    }
    class File {
        -bytes long
        +size() long
    }
    class Folder {
        -children List~FsNode~
        +add(FsNode) Folder
        +size() long
    }
    FsNode <|.. File
    FsNode <|.. Folder
    Folder o-- "0..*" FsNode : children
```

| Role | Is example mein | Zimmedari |
|---|---|---|
| **Component** | `FsNode` | Common interface: jo operations leaf aur group dono pe meaningful hain |
| **Leaf** | `File` | Koi children nahi; asli kaam (apna size) khud karta hai |
| **Composite** | `Folder` | Children (Component type ke) rakhta hai, operation unhe delegate karta hai, results combine karta hai |
| **Client** | `main`, UI, report | Sirf Component se baat karta hai |

Key trick diagram mein hai: `Folder` ke children ka type `FsNode` hai, `File` nahi. Isi se folder ke andar folder aata hai, aur recursion free mein milta hai.

### Implementation: in-memory file system

```java
import java.util.*;

public class FileSystemDemo {
    // Component: the one type every client talks to
    interface FsNode {
        String name();
        long size();                                         // bytes, for a file or a whole subtree
        int fileCount();
        void print(String indent);
    }

    // Leaf: no children, does the real work
    static final class File implements FsNode {
        private final String name;
        private final long bytes;

        File(String name, long bytes) {
            if (bytes < 0) throw new IllegalArgumentException("negative size for " + name);
            this.name = Objects.requireNonNull(name);
            this.bytes = bytes;
        }

        @Override public String name()     { return name; }
        @Override public long size()       { return bytes; }
        @Override public int fileCount()   { return 1; }
        @Override public void print(String indent) { System.out.println(indent + name + " (" + bytes + " B)"); }
    }

    // Composite: holds children of the Component type and delegates to them
    static final class Folder implements FsNode {
        private final String name;
        private final List<FsNode> children = new ArrayList<>();

        Folder(String name) { this.name = Objects.requireNonNull(name); }

        // Child management lives only here ("safe" composite): a File has no add()
        Folder add(FsNode child) {
            if (child == this || (child instanceof Folder f && f.contains(this))) {
                throw new IllegalArgumentException("cycle: " + child.name() + " would contain itself");
            }
            children.add(child);
            return this;                                     // allows chaining
        }

        boolean contains(FsNode node) {
            for (FsNode c : children) {
                if (c == node || (c instanceof Folder f && f.contains(node))) return true;
            }
            return false;
        }

        @Override public String name() { return name; }

        @Override public long size() {                       // post-order: children first, then combine
            long total = 0;
            for (FsNode c : children) total += c.size();     // file or folder? we do not care
            return total;
        }

        @Override public int fileCount() {
            return children.stream().mapToInt(FsNode::fileCount).sum();
        }

        @Override public void print(String indent) {
            System.out.println(indent + name + "/ (" + size() + " B)");
            for (FsNode c : children) c.print(indent + "  ");
        }

        List<FsNode> children() { return Collections.unmodifiableList(children); }
    }

    public static void main(String[] args) {
        Folder src = new Folder("src")
                .add(new File("App.java", 1_200))
                .add(new File("Order.java", 800));
        Folder logs = new Folder("logs")
                .add(new File("app.log", 50_000))
                .add(new File("gc.log", 20_000));
        Folder project = new Folder("project")
                .add(src)
                .add(logs)
                .add(new File("README.md", 300));

        project.print("");
        System.out.println("total = " + project.size() + " B in " + project.fileCount() + " files");

        // Clients treat one file and a whole tree the same way
        List<FsNode> selection = List.of(new File("notes.txt", 100), logs);
        System.out.println("selection = " + selection.stream().mapToLong(FsNode::size).sum() + " B");

        try {
            src.add(project);                                // project already contains src
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());
        }
    }
}
```

Output:

```text
project/ (72300 B)
  src/ (2000 B)
    App.java (1200 B)
    Order.java (800 B)
  logs/ (70000 B)
    app.log (50000 B)
    gc.log (20000 B)
  README.md (300 B)
total = 72300 B in 5 files
selection = 70100 B
cycle: project would contain itself
```

`selection` wali line Composite ka asli fayda dikhati hai: list mein ek file aur ek poora folder hai, aur `mapToLong(FsNode::size)` dono pe bina kisi `instanceof` ke chala. `Folder.size()` mein bhi koi type check nahi; child file hai toh apna size deta hai, folder hai toh apne andar recursion karta hai. Ye wahi **polymorphism** hai jo [lld-01](#/topic/lld-01) mein type-code switch ki jagah aaya tha, bas ab recursive structure ke saath.

`File` ko record nahi banaya, jaan-boojh ke. File ek **entity** hai: same naam aur same size ki do files alag files hain. Record value-equality deta, toh `children.remove(file)` galat file hata sakta tha.

### Transparent vs safe composite: `add()` kahan rahe?

Composite ka sabse common design sawaal: child management (`add`, `remove`, `children`) **Component** interface mein ho ya sirf **Composite** class mein?

```java nocheck
// Transparent: every node "can" have children
interface Node {
    long size();
    void add(Node child);          // a leaf must throw UnsupportedOperationException here
    List<Node> children();         // a leaf returns an empty list
}

// Safe: only the composite manages children
interface Node {
    long size();
}
final class Folder implements Node {
    Folder add(Node child) { /* ... */ return this; }
}
```

| | Transparent | Safe |
|---|---|---|
| `add()` kahan | Component interface mein | Sirf Composite class mein |
| Client ka fayda | Har node ek jaisa; tree build/walk karne wala code type nahi dekhta | Leaf pe `add` likho toh **compile error** |
| Keemat | Leaf pe `add` runtime pe fail; leaf `add` ka vaada todta hai (Liskov ka violation jaisa) | Child add karne ke liye pata hona chahiye ki node Composite hai (`instanceof` ya Composite type ka reference) |
| Real example | DOM: `org.w3c.dom.Node.appendChild` har node pe hai; `Text` node pe call karo toh `DOMException` (`HIERARCHY_REQUEST_ERR`) | AWT: `java.awt.Container extends Component`, aur `add(Component)` sirf `Container` mein |

GoF ne khud transparency ko prefer kiya tha, par aaj ki Java mein **safe composite** default choice hai: invalid operation ko type system hi rok de. Transparent tab lo jab tree generic ho (parsers, UI frameworks) aur client ko sach mein har node pe ek jaisa API chahiye.

Mazedaar fact: Swing mein `javax.swing.JComponent extends java.awt.Container`, toh `JButton` bhi technically Container hai aur `button.add(new JLabel("x"))` compile hota hai aur chalta bhi hai. AWT ka safe design Swing mein inheritance ke raaste transparent ban gaya.

### Recursion over the tree

Composite asal mein ek **n-ary tree** hai, aur uske operations tree recursion hain. [Binary Trees chapter](#/topic/dsa-12) ki saari intuition yahan lagti hai:

- `size()` **post-order** hai: pehle saare children ka answer, phir combine. Time O(n), space O(height) (call stack).
- `print()` **pre-order** hai: pehle khud print, phir children.
- Search/find early-exit wala DFS hai: mil gaya toh baaki tree mat chalo.

Interview mein jo cheezein poochi jaati hain:

- **Hidden O(n · depth)**: upar ke `print()` mein har folder `size()` call karta hai, jo poora subtree dobara chalta hai. Gehri chain pe ye O(n²) hai. Fix: ek hi pass mein size compute karke return karo, ya cache karo (invalidation ka trap 4 dekho).
- **Bahut gehra tree**: recursion depth = height. Skewed ya auto-generated gehre trees pe `StackOverflowError`. Fix: explicit `Deque` stack se iterative DFS (neeche iterator mein yahi hai).
- **Cycle**: folder apne hi descendant mein add hua toh tree graph ban gaya aur `size()` kabhi khatam nahi hota (trap 2). `add()` mein guard, jaise `FileSystemDemo` ka `contains` check.
- **Shared child**: ek hi `File` do folders mein add hua toh total mein do baar gini jaayegi (trap 3). Entity nodes ke liye **ek hi parent** enforce karo: parent pointer, aur naye parent mein add se pehle purane se detach (`mv` jaisa).

### Tree ko bahar se walk karna: iterator aur visitor

Har naya operation Component interface mein method jodke likhna zaroori nahi. Do aur raaste:

1. **External iterator**: tree ko flat sequence (DFS ya BFS order) ki tarah do, taaki client sirf `for` loop likhe. Iterator pattern ka poora treatment [lld-11](#/topic/lld-11) mein.
2. **Operation bahar likho**: classic GoF Visitor, ya modern Java mein **sealed interface + pattern-matching `switch`**. Wahi expression-problem trade-off jo [lld-01](#/topic/lld-01) mein tha: naye operations zyada aayenge toh bahar likho, naye node types zyada aayenge toh method interface mein.

Food-delivery menu ke **product bundles** se dono dekhte hain. Bundle mein products bhi ho sakte hain aur doosre bundles bhi, aur har bundle apna discount lagata hai:

```java
import java.util.*;

public class BundleDemo {
    sealed interface Item permits Product, Bundle {         // Component
        String name();
        long price();                                        // rupees
    }

    record Product(String sku, String name, long price) implements Item {   // Leaf
        Product {
            if (price < 0) throw new IllegalArgumentException("negative price for " + sku);
        }
    }

    record Bundle(String name, int discountPercent, List<Item> items) implements Item {   // Composite
        Bundle {
            if (discountPercent < 0 || discountPercent > 100) throw new IllegalArgumentException("bad discount");
            if (items.isEmpty()) throw new IllegalArgumentException("empty bundle " + name);
            items = List.copyOf(items);                      // immutable children: no cycles possible
        }

        @Override public long price() {                     // recursive: a bundle inside a bundle discounts again
            long sum = items.stream().mapToLong(Item::price).sum();
            return sum * (100 - discountPercent) / 100;      // rounded down
        }
    }

    // External iterator: depth-first with an explicit stack, so the caller writes no recursion
    static Iterator<Item> depthFirst(Item root) {
        Deque<Item> stack = new ArrayDeque<>();
        stack.push(root);
        return new Iterator<>() {
            @Override public boolean hasNext() { return !stack.isEmpty(); }

            @Override public Item next() {
                if (stack.isEmpty()) throw new NoSuchElementException();
                Item current = stack.pop();
                if (current instanceof Bundle b) {
                    for (int i = b.items().size() - 1; i >= 0; i--) stack.push(b.items().get(i));   // keep order
                }
                return current;
            }
        };
    }

    // A new operation written outside the hierarchy: exhaustive switch, nothing added to Item
    static String describe(Item item, int depth) {
        String pad = "  ".repeat(depth);
        return switch (item) {
            case Product p -> pad + p.name() + " Rs " + p.price() + "\n";
            case Bundle b -> {
                StringBuilder sb = new StringBuilder(
                        pad + b.name() + " (-" + b.discountPercent() + "%) Rs " + b.price() + "\n");
                for (Item child : b.items()) sb.append(describe(child, depth + 1));
                yield sb.toString();
            }
        };
    }

    public static void main(String[] args) {
        Product burger = new Product("B1", "Burger", 180);
        Product fries = new Product("F1", "Fries", 90);
        Product coke = new Product("C1", "Coke", 60);
        Product brownie = new Product("D1", "Brownie", 120);

        Bundle combo = new Bundle("Burger combo", 10, List.of(burger, fries, coke));
        Bundle party = new Bundle("Party box", 5, List.of(combo, combo, brownie));   // a bundle of bundles

        System.out.print(describe(party, 0));

        Map<String, Integer> toDeduct = new TreeMap<>();     // what the kitchen must pick
        for (Iterator<Item> it = depthFirst(party); it.hasNext(); ) {
            if (it.next() instanceof Product p) toDeduct.merge(p.sku(), 1, Integer::sum);
        }
        System.out.println(toDeduct);
    }
}
```

Output:

```text
Party box (-5%) Rs 678
  Burger combo (-10%) Rs 297
    Burger Rs 180
    Fries Rs 90
    Coke Rs 60
  Burger combo (-10%) Rs 297
    Burger Rs 180
    Fries Rs 90
    Coke Rs 60
  Brownie Rs 120
{B1=2, C1=2, D1=1, F1=2}
```

Teen baatein jo file system wale example se alag hain:

- **Immutable composite mein cycle ban hi nahi sakti.** Bundle banane se pehle uske children bane hone chahiye, aur baad mein `items` badal nahi sakte. Guard code ki zaroorat hi khatam.
- **Shared child yahan sahi hai.** `combo` do baar `party` mein hai aur do baar ginna sahi hai, kyunki party box mein sach mein do combos hain. Value-type nodes share karna theek; entity nodes (file) ke liye ek parent ka rule.
- **`describe` bahar likha gaya.** `Item` mein koi method nahi joda, phir bhi naya operation aa gaya, aur `sealed` ki wajah se compiler check karta hai ki har node type handle hua. Naya type `permits` mein aaya toh ye `switch` compile error dega.

### Real-world examples

- **AWT/Swing**: `Container` ek `Component` hai jisme `Component`s hote hain: window → panel → button, aur layout/paint poore tree pe chalta hai.
- **DOM**: HTML/XML document `Node`s ka tree; `Element` ke children, `Text` leaf.
- **JUnit**: JUnit 3 ka `TestSuite` (tests aur doosre suites) textbook example tha; JUnit Platform mein `TestDescriptor` ka tree (containers aur tests).
- **Spring**: `CompositePropertySource`, `CompositeCacheManager`, aur Actuator ka `CompositeHealthContributor`, jahan overall health children (`db`, `diskSpace`...) se aggregate hoti hai. Ye zyada tar ek level ke **flat composites** hain, par idea wahi: kai objects, ek interface.
- **Compilers**: AST mein `Number` leaf, `BinaryOp` composite; `evaluate()` recursive.
- **Business**: org chart ("team ka total salary cost"), category trees, menu → sub-menu → item, permission groups ke andar roles aur groups.

### Kab use karein, kab nahi

Use karo jab:

- Data sach mein **part-whole hierarchy** hai aur nesting ki depth pehle se fixed nahi.
- Client ko leaf aur group pe **same operations** chahiye (size, price, render, evaluate).
- Aggregate operations (total, count, search) poore tree pe chalane hain.

Mat use karo jab:

- Hierarchy fixed aur shallow hai (country → state → city, har level ka behaviour alag): teen concrete classes zyada saaf hain.
- Leaf aur group ke operations mein overlap kam hai: zabardasti ka common interface aadhe methods leaf pe meaningless bana dega.
- Structure graph hai, tree nahi (cycles, multiple parents): tab graph model karo.

### Pitfalls

Cycles, shared children aur deep recursion upar dekh liye. Baaki chaar:

1. **Stale cached aggregates**: size/price cache kiya, par nested change pe ancestors invalidate nahi hue (trap 4).
2. **Leaky children list**: `children()` raw `ArrayList` de toh bahar se koi bina cycle check ke add kar dega. Unmodifiable view do ([lld-01](#/topic/lld-01) wala encapsulation rule).
3. **Fat Component interface**: transparent design mein har folder-only operation Component mein ghus jaata hai, aur leaf mein dheron `throw new UnsupportedOperationException()`.
4. **Concurrency**: ek thread add kare aur doosra `size()` se iterate kare toh `ArrayList` pe `ConcurrentModificationException` ya galat total. Read-heavy trees (menus) ke liye immutable tree jo poora replace ho; warna poore tree pe ek `ReadWriteLock`.

### Machine-coding mein Composite

- **In-memory file system** (`mkdir`, `ls`, `addFile`, `size`, `find`): directly yahi pattern. Tip: folder ke children `TreeMap<String, FsNode>` mein rakho, toh naam se lookup O(log n), duplicate naam reject, aur `ls` sorted milta hai.
- **[Food Delivery](#/topic/lld-m15)** menu: category → sub-category → dish, combos.
- **[Inventory System](#/topic/lld-m20)**: product kits/bundles; kit becho toh har component SKU ka stock ghatao (upar ka `toDeduct`).
- **Org chart / employee hierarchy**: "manager X ki poori team ka headcount ya cost".
- **Offer/coupon eligibility rules**: AND/OR rules ka tree. Ye Composite + Specification ka combo hai aur BNPL, food delivery, e-commerce problems mein khoob aata hai:

```java
import java.util.*;

public class CouponRules {
    record Order(long amount, String city, boolean firstOrder) {}

    interface Rule { boolean test(Order o); }                          // Component

    record MinAmount(long rupees) implements Rule {                    // Leaves
        @Override public boolean test(Order o) { return o.amount() >= rupees; }
    }

    record InCity(String city) implements Rule {
        @Override public boolean test(Order o) { return o.city().equals(city); }
    }

    record FirstOrder() implements Rule {
        @Override public boolean test(Order o) { return o.firstOrder(); }
    }

    record AllOf(List<Rule> rules) implements Rule {                   // Composites
        AllOf { rules = List.copyOf(rules); }
        @Override public boolean test(Order o) { return rules.stream().allMatch(r -> r.test(o)); }
    }

    record AnyOf(List<Rule> rules) implements Rule {
        AnyOf { rules = List.copyOf(rules); }
        @Override public boolean test(Order o) { return rules.stream().anyMatch(r -> r.test(o)); }
    }

    public static void main(String[] args) {
        // WELCOME50: order of Rs 199+ AND (first order OR delivery in Pune)
        Rule welcome = new AllOf(List.of(
                new MinAmount(199),
                new AnyOf(List.of(new FirstOrder(), new InCity("Pune")))));

        System.out.println(welcome.test(new Order(250, "Delhi", true)));    // true
        System.out.println(welcome.test(new Order(250, "Delhi", false)));   // false
        System.out.println(welcome.test(new Order(150, "Pune", true)));     // false
        System.out.println(welcome);
        // AllOf[rules=[MinAmount[rupees=199], AnyOf[rules=[FirstOrder[], InCity[city=Pune]]]]]
    }
}
```

`Predicate.and()`/`or()` bhi chhota composite hi banate hain, par lambdas ka tree na print hota hai, na save. Records wala rule tree printable hai aur config se DB mein store ho sakta hai. Naya rule type = ek naya record, baaki code untouched.

::: interview
"Composite aur Decorator ka structure toh same dikhta hai, farak kya hai?" Dono recursive composition use karte hain: object apne hi interface ka reference rakhta hai. **Decorator** ke paas **ek** wrapped object hota hai aur wo **behaviour jodta** hai (logging, caching, compression). **Composite** ke paas **kai** children hote hain aur wo unke results **aggregate** karta hai (sum, all-match). Intent alag hai: Decorator ek object ko enrich karta hai, Composite ek group ko ek object jaisa dikhata hai. Decorator details [lld-07](#/topic/lld-07) mein.
:::

## Other structural patterns you should be able to name

GoF ke saat structural patterns mein se paanch tum dekh chuke ho. Baaki do interview mein kam aate hain, par naam aur ek example pata hona chahiye.

### Bridge

> **Bridge**: abstraction ko uske implementation se alag karo taaki dono independently vary kar sakein.

Problem: do independent dimensions. Shapes (Circle, Square) aur renderers (SVG, plain text). Inheritance se har combination ki class banegi: `SvgCircle`, `TextCircle`, `SvgSquare`, `TextSquare`. m shapes × n renderers = **m × n classes**, aur ek naya renderer = m nayi classes. Bridge kehta hai: ek dimension ko doosre ke **andar field** bana do (composition). Ab **m + n** classes.

```mermaid
classDiagram
    class Shape {
        <<abstract>>
        +draw() String
    }
    class Renderer {
        <<interface>>
        +circle(int) String
        +square(int) String
    }
    Shape o-- Renderer : bridge
    Shape <|-- Circle
    Shape <|-- Square
    Renderer <|.. SvgRenderer
    Renderer <|.. TextRenderer
```

```java
public class BridgeDemo {
    // Implementation side: HOW to draw. Can grow on its own (PDF, Canvas...)
    interface Renderer {
        String circle(int radius);
        String square(int side);
    }

    static final class SvgRenderer implements Renderer {
        @Override public String circle(int r) { return "<circle r=\"" + r + "\"/>"; }
        @Override public String square(int s) { return "<rect width=\"" + s + "\" height=\"" + s + "\"/>"; }
    }

    static final class TextRenderer implements Renderer {
        @Override public String circle(int r) { return "circle of radius " + r; }
        @Override public String square(int s) { return "square of side " + s; }
    }

    // Abstraction side: WHAT to draw. Holds the bridge (a Renderer), can also grow on its own
    static abstract class Shape {
        protected final Renderer renderer;
        Shape(Renderer renderer) { this.renderer = renderer; }
        abstract String draw();
    }

    static final class Circle extends Shape {
        private final int radius;
        Circle(Renderer renderer, int radius) { super(renderer); this.radius = radius; }
        @Override String draw() { return renderer.circle(radius); }
    }

    static final class Square extends Shape {
        private final int side;
        Square(Renderer renderer, int side) { super(renderer); this.side = side; }
        @Override String draw() { return renderer.square(side); }
    }

    public static void main(String[] args) {
        Renderer[] renderers = { new SvgRenderer(), new TextRenderer() };
        for (Renderer r : renderers) {
            System.out.println(new Circle(r, 5).draw() + " | " + new Square(r, 3).draw());
        }
        // <circle r="5"/> | <rect width="3" height="3"/>
        // circle of radius 5 | square of side 3
    }
}
```

Naya `Triangle` = ek class, naya `PdfRenderer` = ek class. Dono hierarchies ek doosre ko chhooye bina badhti hain.

**Interview mein kahan dikhta hai**: jab bhi "X types × Y channels" suno. Classic: notification **types** (OTP, order update, promo) × **channels** (SMS, email, push): `PromoNotification` ke andar `Channel` field, `SmsPromoNotification` nahi. JDBC ko bhi aksar Bridge ka example kaha jaata hai: tumhara code `java.sql` API pe, har database ka driver alag implementation.

Bridge vs Adapter: **Adapter design ke baad lagta hai** (do maujooda cheezein fit nahi ho rahi), **Bridge design ke waqt socha jaata hai** (pata hai ki do dimensions alag badhenge). Bridge vs Strategy: structure lagbhag same (field mein interface); Strategy ek algorithm swap karne ki baat hai ([lld-09](#/topic/lld-09)), Bridge do poori hierarchies ko alag rakhne ki.

### Flyweight

> **Flyweight**: bahut saare chhote objects ko efficiently support karne ke liye unka common state **share** karo.

Funda: object ki state do hisson mein todo.

- **Intrinsic** state: jo kai objects mein same hai aur context pe depend nahi karti (chess piece ka type aur colour, uska icon). Ye **shared, immutable** flyweight object mein jaati hai.
- **Extrinsic** state: jo har instance ki apni hai (piece kis square pe hai). Ye bahar rehti hai, ya method mein pass hoti hai.

```java
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class FlyweightDemo {
    enum Side { WHITE, BLACK }
    enum Kind { KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN }

    // Flyweight: intrinsic state only. Immutable, so it is safe to share everywhere.
    record PieceType(Kind kind, Side side, String icon) {}

    static final class PieceTypes {                          // flyweight factory
        private static final Map<String, PieceType> CACHE = new ConcurrentHashMap<>();

        static PieceType of(Kind kind, Side side) {
            return CACHE.computeIfAbsent(kind + "/" + side,
                    k -> new PieceType(kind, side, "icons/" + side + "_" + kind + ".png"));   // imagine a big image here
        }

        static int created() { return CACHE.size(); }
    }

    // Context: extrinsic state (the square) plus a reference to the shared flyweight
    record Piece(PieceType type, String square) {}

    public static void main(String[] args) {
        Kind[] backRank = { Kind.ROOK, Kind.KNIGHT, Kind.BISHOP, Kind.QUEEN,
                            Kind.KING, Kind.BISHOP, Kind.KNIGHT, Kind.ROOK };
        List<Piece> board = new ArrayList<>();
        for (int file = 0; file < 8; file++) {
            char f = (char) ('a' + file);
            board.add(new Piece(PieceTypes.of(backRank[file], Side.WHITE), f + "1"));
            board.add(new Piece(PieceTypes.of(Kind.PAWN, Side.WHITE), f + "2"));
            board.add(new Piece(PieceTypes.of(Kind.PAWN, Side.BLACK), f + "7"));
            board.add(new Piece(PieceTypes.of(backRank[file], Side.BLACK), f + "8"));
        }
        System.out.println(board.size() + " pieces, " + PieceTypes.created() + " PieceType objects");
        System.out.println(board.get(1).type() == board.get(5).type());     // pawns on a2 and b2 share one object

        // The JDK does the same for small boxed values
        System.out.println((Integer.valueOf(127) == Integer.valueOf(127)) + " " + (Integer.valueOf(128) == Integer.valueOf(128)));
    }
}
```

Output:

```text
32 pieces, 12 PieceType objects
true
true false
```

32 pieces, par heavy objects sirf 12. Ek board pe bachat chhoti hai; 10,000 games chalane wale server pe, ya lakhon markers wale map pe, fark asli hai.

**JDK mein Flyweight**:

- `Integer.valueOf(int)` -128 se 127 tak ke `Integer` objects cache karta hai (upper limit `-XX:AutoBoxCacheMax` se badha sakte ho). Autoboxing (`Integer x = 127`) andar `valueOf` hi use karta hai. `Long`, `Short`, `Byte` bhi -128..127 cache karte hain, `Character` 0..127, aur `Boolean` sirf do objects (`TRUE`, `FALSE`).
- **String pool**: string literals aur `intern()` same content ke liye ek hi `String` object share karte hain ([java-02](#/topic/java-02)).

Do shartein: flyweight **immutable** ho (warna ek jagah ka change sab jagah dikhega), aur factory **thread-safe** ho (`ConcurrentHashMap.computeIfAbsent`). Side effect: `==` pe bharosa mat karo; cache range ke bahar same value ke alag objects bante hain (trap 7).

**Interview mein kahan dikhta hai**: "lakhon similar objects, memory kam karo" wale sawaal: text editor ke characters (font/style shared), map markers, [Chess](#/topic/lld-m08) ke piece types, BookMyShow ke seat types (category aur price band shared; seat number aur status per seat). Aur theory mein: "`Integer` ko `==` se compare karna kyun galat hai?"

## Saare structural patterns ek table mein

| Pattern | Intent | Key idea | Typical example |
|---|---|---|---|
| **Adapter** | Incompatible interface ko expected interface mein badlo | Ek object wrap karke calls translate karo | Legacy SMS client → `NotificationSender`; `InputStreamReader` (bytes → chars) |
| **Bridge** | Abstraction aur implementation alag-alag badh sakein | Ek hierarchy doosri ko field mein rakhe: m × n ki jagah m + n classes | Shapes × renderers; notification types × channels; JDBC API × drivers |
| **Composite** | Part-whole tree ko ek object jaisa treat karo | Composite bhi Component hai aur Components ko hold karta hai; recursion se aggregate | File system, menus, bundles, org chart, AWT `Container`, AND/OR rules |
| **Decorator** | Object pe runtime pe responsibilities jodo | Same interface, ek wrapped object, stackable layers | `BufferedInputStream`, logging/caching wrappers, pizza toppings |
| **Facade** | Complex subsystem ke liye simple entry point | Naya high-level interface, kai classes ko orchestrate karta hai | `CheckoutFacade`, SLF4J, `JdbcTemplate`/`JdbcClient`, `RestClient` |
| **Flyweight** | Bahut saare chhote objects ki memory bachao | Intrinsic state shared aur immutable, extrinsic bahar | `Integer.valueOf` cache, string pool, chess piece types |
| **Proxy** | Kisi object ka stand-in jo access control kare | Same interface; lazy load, remote call, security, transactions | Spring AOP proxies (`@Transactional`), Hibernate lazy proxies, `java.lang.reflect.Proxy` |

Pehchaan ka shortcut: **wrap kitne objects ko karta hai aur kyun?** Ek object, interface badalne ke liye: Adapter. Ek object, behaviour jodne ke liye: Decorator. Ek object, access control ke liye: Proxy. Kai objects, simple API ke liye: Facade. Kai objects, tree jaisa: Composite. Do hierarchies alag rakhne ke liye: Bridge. Memory share karne ke liye: Flyweight.

## Interview traps

Pehle khud socho, phir answer padho. Saare outputs JDK 25 pe chala ke dekhe gaye hain.

### Trap 1: transparent composite, leaf pe `add`

```java
import java.util.*;

public class CTrap1 {
    interface MenuComponent {                                    // transparent: add() is on the Component
        String name();
        default void add(MenuComponent c) { throw new UnsupportedOperationException(name() + " is a leaf"); }
        default List<MenuComponent> children() { return List.of(); }
    }

    record MenuItem(String name, long price) implements MenuComponent {}

    static final class Menu implements MenuComponent {
        private final String name;
        private final List<MenuComponent> children = new ArrayList<>();
        Menu(String name) { this.name = name; }
        @Override public String name() { return name; }
        @Override public void add(MenuComponent c) { children.add(c); }
        @Override public List<MenuComponent> children() { return List.copyOf(children); }
    }

    static void addDessertTo(MenuComponent target) {             // compiles for every component
        target.add(new MenuItem("Gulab jamun", 80));
    }

    public static void main(String[] args) {
        MenuComponent mains = new Menu("Mains");
        MenuComponent paneer = new MenuItem("Paneer tikka", 260);
        addDessertTo(mains);
        System.out.println(mains.children().size());
        addDessertTo(paneer);
        System.out.println("done");
    }
}
```

**Answer**: pehle `1`, phir `java.lang.UnsupportedOperationException: Paneer tikka is a leaf`, aur `done` kabhi print nahi hota. Compiler ne kuch nahi roka, kyunki transparent design mein `add` har component pe "valid" hai. Yahi transparency ki keemat hai: error compile time se runtime pe chala gaya. Safe composite mein `add` sirf `Menu` pe hota, aur `addDessertTo(paneer)` likhna hi `Menu` type maangta.

### Trap 2: folder ke andar uska apna root

```java
import java.util.*;

public class CTrap2 {
    interface Node { long size(); }

    record FileNode(String name, long size) implements Node {}

    static final class Dir implements Node {
        private final List<Node> children = new ArrayList<>();
        Dir add(Node n) { children.add(n); return this; }        // no checks at all
        @Override public long size() { return children.stream().mapToLong(Node::size).sum(); }
    }

    public static void main(String[] args) {
        Dir root = new Dir();
        Dir docs = new Dir();
        root.add(docs).add(new FileNode("a.txt", 10));
        docs.add(root);                                          // a "shortcut" back to the root
        try {
            System.out.println(root.size());
        } catch (StackOverflowError e) {
            System.out.println("StackOverflowError");
        }
    }
}
```

**Answer**: `StackOverflowError`. `root → docs → root → docs ...` ka loop hai, toh tree ab tree nahi raha aur recursion kabhi base case tak nahi pahunchta. Fix: `add()` mein check karo ki naya child current node ka ancestor (ya khud) to nahi, jaise `FileSystemDemo` mein; ya immutable composite banao, jahan cycle ban hi nahi sakti.

### Trap 3: ek file, do folders

```java
import java.util.*;

public class CTrap3 {
    interface Node { long size(); }

    static final class File implements Node {
        private final long bytes;
        File(long bytes) { this.bytes = bytes; }
        @Override public long size() { return bytes; }
    }

    static final class Folder implements Node {
        private final List<Node> children = new ArrayList<>();
        Folder add(Node n) { children.add(n); return this; }
        @Override public long size() { return children.stream().mapToLong(Node::size).sum(); }
    }

    public static void main(String[] args) {
        File video = new File(700);
        Folder work = new Folder().add(video);
        Folder backup = new Folder().add(video);                 // the same object, added again
        Folder home = new Folder().add(work).add(backup);
        System.out.println(home.size());
    }
}
```

**Answer**: `1400`, jabki disk pe 700 bytes ki ek hi file hai. Structure ab tree nahi, DAG hai, aur aggregate ne shared node do baar gina. Entity nodes ke liye single parent enforce karo (parent pointer; naye folder mein add se pehle purane se hatao), ya sach mein sharing chahiye toh aggregate mein visited set rakho. Bundle wale example mein sharing sahi thi, kyunki wahan do combos sach mein bik rahe the.

### Trap 4: cached size jo update nahi hua

```java
import java.util.*;

public class CTrap4 {
    interface Node { long size(); }

    record FileNode(long size) implements Node {}

    static final class Folder implements Node {
        private final List<Node> children = new ArrayList<>();
        private Long cachedSize;                                 // "optimisation"

        Folder add(Node n) {
            children.add(n);
            cachedSize = null;                                   // invalidate... only this folder
            return this;
        }

        @Override public long size() {
            if (cachedSize == null) cachedSize = children.stream().mapToLong(Node::size).sum();
            return cachedSize;
        }
    }

    public static void main(String[] args) {
        Folder logs = new Folder().add(new FileNode(100));
        Folder root = new Folder().add(logs);
        System.out.println(root.size());
        logs.add(new FileNode(50));
        System.out.println(logs.size() + " " + root.size());
    }
}
```

**Answer**: `100`, phir `150 100`. `logs` ne apna cache clear kiya, par `root` ko pata hi nahi chala ki neeche kuch badla, toh wo purana 100 deta raha. Nested change ka asar saare **ancestors** pe padta hai. Fix: har node ke paas `parent` ho aur `add()` ke baad `for (Folder f = this; f != null; f = f.parent) f.cachedSize = null;`, ya cache hatao aur on-demand compute karo jab tak profiler na bole.

### Trap 5: facade jo aadha kaam karke bhaag gaya

```java
public class FTrap5 {
    static final class Inventory {
        int stock = 1;
        void reserve() {
            if (stock == 0) throw new IllegalStateException("sold out");
            stock--;
        }
        void release() { stock++; }
    }

    static final class Payments {
        void charge(long amount) { throw new IllegalStateException("gateway timeout"); }
    }

    static final class CheckoutFacade {
        private final Inventory inventory = new Inventory();
        private final Payments payments = new Payments();

        void placeOrder(long amount) {
            inventory.reserve();
            payments.charge(amount);
            System.out.println("order placed");
        }
    }

    public static void main(String[] args) {
        CheckoutFacade checkout = new CheckoutFacade();
        for (String customer : new String[] { "asha", "ravi" }) {
            try {
                checkout.placeOrder(15_000);
            } catch (IllegalStateException e) {
                System.out.println(customer + ": " + e.getMessage());
            }
        }
        System.out.println("stock = " + checkout.inventory.stock);
    }
}
```

**Answer**:

```text
asha: gateway timeout
ravi: sold out
stock = 0
```

Asha ka payment fail hua par uska reserve kiya hua phone kabhi wapas nahi aaya, toh Ravi ko "sold out" mila jabki phone kisi ne khareeda hi nahi. Facade ne sequence own kiya, toh **compensation bhi uski zimmedari hai**: `try { charge } catch (RuntimeException e) { inventory.release(); throw e; }`. Distributed system mein iske saath reservation pe expiry (TTL) bhi rakho, taaki facade beech mein crash ho jaaye tab bhi stock laut aaye.

### Trap 6: ye facade kya galat return kar raha hai?

```java
import java.util.*;

public class FTrap6 {
    // Types from one payment vendor's SDK
    record GatewayChargeResponse(int httpStatus, String gatewayTxnId, Map<String, String> rawFields) {}

    interface CheckoutFacade {
        GatewayChargeResponse placeOrder(String customerId, Map<String, Integer> items, String coupon);
    }
}
```

**Answer**: facade **leaky** hai. Return type payment vendor ka hai, toh har client `httpStatus` aur `rawFields` parse karke samjhega ki order hua ya nahi. Vendor badla ya wallet aaya toh saare clients badlenge, aur order id ya tracking id, jo client ko sach mein chahiye, is type mein hai hi nahi. Fix: facade ka apna `OrderConfirmation(orderId, amountPaid, trackingId)` aur apna `CheckoutFailedException`; vendor response ka mapping facade ke andar.

### Trap 7: flyweight aur `==`

```java
public class FTrap7 {
    public static void main(String[] args) {
        Integer a = 127, b = 127;
        Integer c = 128, d = 128;
        System.out.println((a == b) + " " + (c == d) + " " + c.equals(d));
    }
}
```

**Answer**: `true false true`. Autoboxing `Integer.valueOf` use karta hai, jo -128..127 ke liye cached (shared) objects deta hai, toh `a` aur `b` same object hain. 128 cache ke bahar hai, toh do alag objects aur `==` false. `equals` value compare karta hai, toh true. Same program `-XX:AutoBoxCacheMax=1000` ke saath chalao toh `true true true` aata hai, jo prove karta hai ki `==` ka result JVM flag pe depend kar raha tha. Rule: wrapper types ko hamesha `equals` se compare karo.

::: card
@q Facade pattern kya hai? Ek real example do.
@a Ek complex subsystem (kai classes) ke aage ek simple, higher-level interface jo sahi order mein subsystem ko call karta hai. Client ko sirf facade pata hota hai, subsystem ko facade ka pata nahi hota, aur advanced client chahe toh subsystem seedha bhi use kar sakta hai. Example: `CheckoutFacade.placeOrder()` jo inventory, pricing, payment, shipping, notification orchestrate karta hai; library level pe SLF4J, `JdbcTemplate`, `RestClient`.
:::

::: card
@q Facade aur Adapter mein farak?
@a Adapter ek maujooda object ko ek **pehle se tay** (target) interface mein fit karta hai: interface mismatch ka solution, aksar ek object wrap. Facade ek **naya, simpler** interface define karta hai kai classes ke upar: complexity ka solution. Adapter purana interface reuse karta hai, Facade naya banata hai. SLF4J mein dono hain: API facade hai, har provider backend ka adapter.
:::

::: card
@q Facade aur Mediator mein farak?
@a Facade one-way hai: client facade ko call karta hai, subsystem classes facade ke baare mein kuch nahi jaanti aur aapas mein waise hi kaam karti hain. Mediator two-way hai: colleagues ek doosre ko directly call karne ki jagah mediator ko batate hain, aur mediator unhe coordinate karta hai. Facade simplify karta hai, Mediator objects ke beech ki coupling todta hai.
:::

::: card
@q Facade, service layer aur API gateway mein kya farak hai?
@a Teeno entry point hain par level alag. Facade object-level GoF pattern hai, ek process mein ek subsystem chhupata hai. Service layer application ki layer hai: use cases expose karti hai, transaction boundary aur security wahin; practically ek service method aksar facade hi hota hai. API gateway network level pe alag deployable hai jo microservices ke aage routing, auth, rate limiting, TLS termination aur kabhi aggregation karta hai; BFF uska per-client variant hai.
:::

::: card
@q SLF4J ko facade kyun kehte hain? Classpath pe provider na ho toh kya hota hai?
@a App code sirf SLF4J API (`Logger`, `LoggerFactory`) pe likha jaata hai; actual logging Logback, Log4j 2, `slf4j-simple` ya JUL karta hai, jo classpath pe provider ke roop mein ho. Backend badlo, app code same. SLF4J 2.x providers `ServiceLoader` se dhoondhta hai; koi na mile toh "No SLF4J providers were found" warning deke NOP logger pe chala jaata hai, yaani logs chupchaap gayab. Kai mile toh warning deke ek choose karta hai.
:::

::: card
@q `JdbcTemplate` kis tarah facade hai?
@a JDBC ka poora workflow chhupata hai: `DataSourceUtils` se connection (taaki Spring transaction mein shaamil ho), statement banana, params set karna, `ResultSet` iterate karna, resources close/release karna, aur checked `SQLException` ko unchecked `DataAccessException` hierarchy mein translate karna. Tum sirf SQL aur `RowMapper` dete ho. Spring 6.1 ka `JdbcClient` iske upar aur fluent facade hai. Raw access chahiye toh `execute(ConnectionCallback)` bhi hai, toh subsystem locked nahi.
:::

::: card
@q Facade god object kaise ban jaata hai aur kaise bachoge?
@a Jab ek hi facade mein saare use cases (checkout, returns, refunds, reviews) aur business rules ghus jaayein: 15 dependencies, 60 methods, har feature isi file ko chhoota hai, test mein dheron mocks. Bachaav: use case ya bounded context ke hisaab se alag facades, facade sirf orchestration kare aur rules domain objects/services mein rahein, aur facade ke apne chhote request/response types hon.
:::

::: card
@q Facade mein business logic rakhna chahiye?
@a Nahi. Facade ka kaam sequence aur coordination hai: kaunsi service kab, failure pe kya undo. Business rules (discount, free shipping threshold, stock limits) domain objects ya dedicated services mein. Warna do facades mein same rule duplicate hoga aur facade god object banega. Haan, compensation (fail pe release/refund) facade ki zimmedari hai, kyunki sequence wahi own karta hai.
:::

::: card
@q Composite pattern kya hai? Roles batao.
@a Objects ko tree mein compose karo taaki client akele object aur group ko ek jaisa treat kare. Component: common interface (`FsNode.size()`). Leaf: bina children ke, asli kaam karta hai (`File`). Composite: Component type ke children rakhta hai, operation unhe delegate karke result combine karta hai (`Folder.size()` = children ka sum). Client sirf Component se baat karta hai, `instanceof` nahi likhta.
:::

::: card
@q Transparent aur safe composite mein farak? Tum kaunsa loge?
@a Transparent mein `add/remove/children` Component interface mein hote hain, toh har node ek jaisa dikhta hai par leaf pe `add` runtime pe `UnsupportedOperationException` deta hai (DOM ka `Text.appendChild` `HIERARCHY_REQUEST_ERR` deta hai). Safe mein ye sirf Composite class mein hote hain (AWT `Container.add`), toh leaf pe `add` compile hi nahi hota, par child add karne ke liye Composite type chahiye. Aaj ki Java mein default safe, kyunki invalid operation type system rok de aur Liskov na toote.
:::

::: card
@q Composite mein cycles aur shared children ka kya risk hai?
@a Mutable composite mein folder apne hi descendant mein add ho gaya toh recursion kabhi khatam nahi hota: `StackOverflowError`. Fix: `add()` mein ancestor check, ya immutable composite (children pehle bante hain, toh cycle ban hi nahi sakti). Ek entity do parents mein add hui toh aggregates double count karte hain; single parent enforce karo (parent pointer, move pe detach). Value-type nodes (bundle mein do same combos) share karna theek hai.
:::

::: card
@q Composite tree pe operations kaise chalte hain, aur bahut gehre tree pe kya dikkat?
@a Operations tree recursion hain: size/price post-order (children pehle, phir combine), print pre-order, search early-exit DFS. Time O(n), space O(height). Bahut gehre ya skewed tree pe recursion `StackOverflowError` de sakta hai, toh explicit `Deque` stack se iterative DFS ya external iterator. Hidden cost bhi dekho: har level pe `size()` dobara call karna O(n · depth) ban jaata hai.
:::

::: card
@q Naya operation Composite pe kaise add karoge bina har class badle?
@a Do raaste. External iterator se tree ko flat sequence banao aur client loop mein kaam kare. Ya operation bahar likho: classic Visitor, ya modern Java mein sealed Component + pattern-matching `switch`, jahan compiler check karta hai ki har node type handle hua. Trade-off expression problem wala: naye operations zyada aate hain toh bahar likho, naye node types zyada aate hain toh method interface mein.
:::

::: card
@q Composite aur Decorator mein farak, jab structure same dikhta hai?
@a Dono recursive composition use karte hain (object apne hi interface ka reference rakhta hai). Decorator ek wrapped object rakhta hai aur uspe behaviour jodta hai (logging, caching, buffering); layers stack hoti hain. Composite kai children rakhta hai aur unke results aggregate karta hai (sum, all-match), taaki group ek object jaisa dikhe. Intent: enrich vs aggregate.
:::

::: card
@q JDK aur Spring mein Composite ke examples?
@a AWT `Container extends Component` jisme `add(Component)`; Swing ka `JComponent` khud `Container` extend karta hai. DOM ka `Node` tree. JUnit 3 ka `TestSuite`, JUnit Platform ka `TestDescriptor` tree. Spring mein `CompositePropertySource`, `CompositeCacheManager`, aur Actuator ka `CompositeHealthContributor` jahan overall health children se aggregate hoti hai. Compilers ka AST bhi Composite hai.
:::

::: card
@q Bridge pattern kya hai? Adapter se kaise alag?
@a Abstraction aur implementation ko alag hierarchies mein rakho aur abstraction implementation ko field mein hold kare, taaki dono independently badhein: shapes × renderers mein m × n ki jagah m + n classes. Interview example: notification types × channels. Adapter design ke baad lagta hai jab do maujooda cheezein fit nahi hotin; Bridge design ke waqt socha jaata hai jab pata hai ki do dimensions alag badhenge.
:::

::: card
@q Flyweight pattern kya hai? Intrinsic aur extrinsic state samjhao.
@a Bahut saare similar objects ki memory bachane ke liye common state share karo. Intrinsic state context-independent hai aur shared, immutable flyweight mein rehti hai (chess piece ka type aur colour, icon). Extrinsic state har instance ki apni hai aur bahar rehti hai ya pass hoti hai (piece ki position). Ek factory (thread-safe cache) same key pe same flyweight lautati hai. JDK: `Integer.valueOf` ka -128..127 cache, string pool.
:::

::: card
@q Machine-coding round mein Facade aur Composite kahan use karte ho?
@a Facade: har problem ka top-level class (`ParkingLot.park`, `Atm.withdraw`, `BookingService.book`) jo andar strategies, repositories aur services orchestrate kare; `main` sirf facade call kare. Composite: jahan bhi nesting ho: in-memory file system (`TreeMap` children ke saath), menu categories aur combos, product kits/bundles, org chart, aur coupon eligibility ke AND/OR rules (records ka rule tree).
:::

::: quiz
@q Tumhari team ek purani `LegacySmsClient` class ko `NotificationSender` interface ke peeche wrap karti hai, taaki baaki code `send(user, message)` hi call kare. Ye kaunsa pattern hai?
@options
- Facade
- Adapter
- Composite
- Bridge
@answer 2
@explain Interface pehle se tay hai (`NotificationSender`) aur ek maujooda class ko usme fit kiya ja raha hai: ye Adapter hai. Facade tab hota jab kai classes ke upar ek naya, simpler interface banaya jaata.
:::

::: quiz
@q Safe composite design mein `add(child)` kahan declare hota hai?
@options
- Component interface mein, aur Leaf usme exception phenkta hai
- Sirf Composite class mein
- Leaf class mein
- Client mein, ek static helper ki tarah
@answer 2
@explain Safe composite mein child management sirf Composite ke paas hai, toh leaf pe `add` likhna compile hi nahi hota. Component mein `add` rakhna aur leaf se exception phenkna transparent design hai.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q3 {
    public static void main(String[] args) {
        Integer a = 100, b = 100;
        Integer c = 1000, d = 1000;
        System.out.println((a == b) + " " + (c == d));
    }
}
```
@options
- true true
- true false
- false false
- false true
@answer 2
@explain Autoboxing `Integer.valueOf` use karta hai, jo default JVM settings pe -128..127 ke `Integer` objects cache (Flyweight) karta hai. 100 cache mein hai, toh same object; 1000 nahi, toh do alag objects. Values compare karni hon toh `equals`.
:::

::: quiz
@q Ek notification system mein 3 types (OTP, order update, promo) aur 4 channels (SMS, email, push, WhatsApp) hain. Har combination ki alag class banane ki jagah type ke andar `Channel` field rakhte ho. Ye kaunsa pattern hai, aur kitni concrete classes chahiye?
@options
- Composite, 12 classes
- Decorator, 7 classes
- Bridge, 7 classes
- Facade, 12 classes
@answer 3
@explain Do independent dimensions ko alag hierarchies mein rakhna aur ek ko doosre ke field mein daalna Bridge hai. Inheritance se 3 × 4 = 12 classes banti; Bridge se 3 + 4 = 7.
:::

::: quiz
@q `Folder.size()` children ka size jod ke return karta hai, aur ek folder doosre folder ke andar ho sakta hai. Ye traversal kaunsa order hai?
@options
- Pre-order: pehle khud, phir children
- Post-order: pehle children ka result, phir combine
- Level-order (BFS)
- In-order
@answer 2
@explain Folder ka size tab tak pata nahi jab tak saare children ka size na aa jaaye, toh children pehle aur combine baad mein: post-order. Tree ko print karna (pehle folder ka naam, phir children) pre-order hota hai.
:::

::: quiz
@q Chess game mein `PieceType` flyweight hai. Inme se kaunsi state **extrinsic** hai jo flyweight ke andar nahi honi chahiye?
@options
- Piece ka kind (KNIGHT)
- Piece ka colour
- Piece ka icon image
- Piece abhi kis square pe hai
@answer 4
@explain Kind, colour aur icon har white knight ke liye same hain (intrinsic), toh shared object mein jaate hain. Position har piece ki apni hai aur badalti rehti hai (extrinsic); wo bahar `Piece` context mein rehti hai. Flyweight mein mutable, per-instance state daali toh sharing toot jaayegi.
:::

::: quiz
@q Inme se kaunsa sign batata hai ki tumhara facade god object ban raha hai?
@options
- Wo apne request/response types define karta hai
- Uske constructor mein 15 dependencies hain aur methods checkout, returns, reviews jaise unrelated use cases cover karte hain
- Wo payment fail hone pe stock release karta hai
- Client usse ek hi method call karta hai
@answer 2
@explain Bahut saari dependencies aur unrelated use cases ka ek class mein hona god object ka sign hai. Fix: use case ya bounded context ke hisaab se alag facades, aur rules domain mein. Apne types define karna aur compensation karna achhe facade ki nishaani hai.
:::

::: quiz
@q Ek mutable file-system composite mein `logs.add(file)` hua, aur `logs` ne apna cached size clear kiya. `root` (jisme `logs` hai) ka cached size bhi hai. `root.size()` kya dega?
@options
- Naya, sahi size, kyunki `size()` hamesha recursive hai
- Purana (stale) size, kyunki `root` ka cache kisi ne invalidate nahi kiya
- `ConcurrentModificationException`
- 0
@answer 2
@explain Cache sirf usi folder ka clear hua jisme add hua. Ancestors ko change ka pata nahi, toh wo purana value dete rahenge. Parent pointer se root tak invalidate karo, ya cache hatao.
:::

::: quiz
@q App mein SLF4J 2.x API pe logging likhi hai, par classpath pe koi provider (Logback, Log4j 2, slf4j-simple...) nahi hai. Kya hoga?
@options
- Compile error
- Startup pe `ClassNotFoundException` aur app crash
- Warning print hoti hai aur SLF4J NOP logger use karta hai, toh log lines kahin nahi jaatin
- SLF4J khud console pe sab print karta hai
@answer 3
@explain SLF4J 2.x providers `ServiceLoader` se dhoondhta hai. Koi na mile toh "No SLF4J providers were found" aur "Defaulting to no-operation (NOP) logger implementation" warnings aati hain, aur app chalti rehti hai par logs gayab. Production mein ye silent failure pakadna mushkil hai.
:::
