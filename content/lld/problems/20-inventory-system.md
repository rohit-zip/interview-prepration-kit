# Machine coding: Inventory System

Big Billion Days ki raat 12 baje ek phone ke 50 units hain aur 2 lakh log "Buy Now" daba rahe hain. Agar 51vaan order bhi confirm ho gaya, toh customer ko "sorry, cancel" mail jaayega, aur ye har e-commerce company ka sabse mehenga bug hai: **overselling**. Inventory system ka machine-coding round isi ke around ghoomta hai: stock kaise model karoge, order ke liye stock kaise "pakad" ke rakhoge jab tak payment ho, payment na aaye toh stock wapas kaise aayega, aur hazaaron parallel orders mein ginti kaise sahi rahegi.

Is chapter mein [lld-04](#/topic/lld-04) wala process: requirements → entities → patterns → ek runnable Java file → concurrency → extensions. Warehouse selection Strategy ([lld-09](#/topic/lld-09)), low-stock alerts Observer ([lld-09](#/topic/lld-09)), aur oversell protection per-SKU lock ([mt-02](#/topic/mt-02)) ya CAS ([mt-05](#/topic/mt-05)) se. Checkout ka distributed side (order service, payment, saga) [hld-d23](#/topic/hld-d23) mein hai.

## Problem statement

> Ek e-commerce company ke liye inventory service banao.
>
> Company ke kai warehouses hain (Bengaluru, Hyderabad...). Har product ek SKU hai, aur har warehouse mein har SKU ka apna stock hai. Checkout pe order ke liye stock **reserve** hota hai; payment aaye toh **commit** (maal warehouse se nikla), payment fail ya user chala jaaye toh **release**. Reservation ek time ke baad apne aap expire ho jaata hai.

### Must-haves

1. Products (SKU), warehouses (location ke saath), restock.
2. **Reserve**: order (ek ya zyada lines: SKU + qty) ke liye stock hold karo. Har line ek warehouse se poori aaye (split nahi). Order ki saari lines milein ya koi nahi (**all-or-nothing**).
3. **Warehouse selection** strategy: nearest warehouse jisme stock ho; ya jisme sabse zyada stock ho.
4. **Commit**: reservation confirm, stock permanently ghate.
5. **Release**: reservation cancel, stock wapas available.
6. **Expiry**: reservation 15 minute mein commit na ho toh auto-release (manual clock).
7. **Low-stock alert**: kisi warehouse mein SKU ka available threshold se neeche jaaye toh listeners ko event (Observer).
8. **Audit log**: har stock movement (restock, reserve, commit, release, expire) ka record.
9. **Concurrency**: ek SKU pe hazaaron parallel orders, **kabhi oversell nahi**, aur final counts har run mein same.

### Good-to-haves

- Order line ko multiple warehouses mein split karna.
- Warehouses ke beech stock transfer.
- Backorders / pre-orders (stock aane pe pehle aao pehle pao).
- Per-customer purchase limit ("max 2 per user" flash sale mein).
- Stock snapshot / reconciliation with the physical count.

### Interface

```text
restock(warehouseId, sku, qty)
reserve(orderId, List<OrderLine>, customerLocation [, selector]) -> Reservation
commit(reservationId) / release(reservationId)
expireReservations()                                             -> count
subscribe(StockListener)
```

## Clarifying questions

- **Stock ka model?** Har `(warehouse, sku)` pe do numbers: `onHand` (physically pada hai) aur `reserved` (orders ke liye pakda hua). `available = onHand - reserved`. Reserve sirf `reserved` badhata hai; commit dono ghatata hai; release sirf `reserved` ghatata hai.
- **Split shipments?** Must-have mein nahi: ek line ek warehouse se. Koi warehouse poori qty na de sake toh out of stock (good-to-have mein split).
- **Multi-line order?** All-or-nothing. Ek line fail → pehle reserve ki hui lines release.
- **Reservation TTL?** 15 minute (payment window). Manual clock minutes mein. Sweeper periodic chalta hai; demo mein explicitly call.
- **Location?** 2D grid pe km coordinates; distance comparison ke liye squared distance (integer, `sqrt` ki zaroorat nahi). Real mein pincode → serviceability + delivery time matrix.
- **Low-stock alert kab?** Jab available threshold se **neeche cross** kare (upar se neeche), har movement pe nahi. Wapas upar gaya aur phir neeche aaya toh dobara alert.
- **Audit?** Append-only, in-memory, sequence number ke saath. Rollback hui lines audit mein nahi aati (wo kabhi "hui" hi nahi).
- **Concurrency?** Haan, ye problem ka dil hai. Single JVM; multi-instance ka jawab DB level pe.
- **Out of scope**: pricing, payments, shipping, persistence, returns.

::: tip
`onHand` aur `reserved` alag rakhna ye dikhata hai ki tumne real warehouse dekha hai. Ek hi `quantity` field rakhoge toh "payment fail hone pe stock wapas" aur "kitna physically pada hai" dono sawaalon ka jawab mushkil ho jaata hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Product` | Value object (record) | SKU, naam, low-stock threshold |
| `Warehouse` | Value object (record) | id, city, `Location` |
| `StockItem` | Entity | Ek `(warehouse, sku)` ka `onHand`, `reserved`; apna lock; atomic reserve/commit/release |
| `StockStore` | Repository | `StockKey → StockItem` (`ConcurrentHashMap`) |
| `Reservation` | Entity | Order ki allocations, `expiresAt`, status `ACTIVE → COMMITTED / RELEASED / EXPIRED` |
| `OrderLine`, `Allocation`, `StockKey`, `Location` | Value objects (records) | Input line, kis warehouse se kitna, map key, coordinates |
| `LowStockEvent`, `AuditEntry` | Value objects (records) | Observer event, audit row |
| `ReservationStatus` | Enum | |
| `WarehouseSelector` (+ `NearestFirst`, `MostStockFirst`) | Strategy | Warehouses ka preference order |
| `StockListener` | Observer | Low-stock reaction (email, reorder) |
| `AuditLog` | Append-only log | Stock movements |
| `InventoryService` | Service | Reserve/commit/release/expire orchestration, events, audit |

```mermaid
classDiagram
    class InventoryService
    class StockStore
    class StockItem
    class Reservation
    class Warehouse
    class Product
    class WarehouseSelector
    <<interface>> WarehouseSelector
    class StockListener
    <<interface>> StockListener
    class AuditLog
    InventoryService --> StockStore
    InventoryService --> WarehouseSelector
    InventoryService --> AuditLog
    InventoryService o-- StockListener
    InventoryService o-- Reservation
    InventoryService o-- Warehouse
    InventoryService o-- Product
    StockStore "1" *-- "0..*" StockItem
    Reservation ..> StockItem : allocations
    WarehouseSelector <|.. NearestFirst
    WarehouseSelector <|.. MostStockFirst
```

## Design decisions and patterns

### 1. Stock ka lock: per `(warehouse, sku)`

Invariant `0 ≤ reserved ≤ onHand` do fields pe hai, aur "available check + reserved badhana" ek step hona chahiye. Isliye `StockItem` ke saare methods `synchronized`. Lock ki granularity sabse chhoti meaningful unit: ek warehouse ka ek SKU. Phone ki flash sale T-shirt ke orders ko slow nahi karti, aur Pune ka phone stock Mumbai ke phone stock ko block nahi karta.

`tryReserve(qty)` `-1` deta hai agar kam hai, warna **pehle ka available**. Service isse "threshold cross hua?" atomically jaan leti hai (`before ≥ threshold && after < threshold`), bina doosra read kiye. Doosra read alag lock acquisition hota, aur tab tak koi aur thread value badal chuka hota.

### 2. Multi-line order: compensation, lock ordering nahi

Order mein MUG aur TSHIRT hain. Do options:

| Option | Kaise | Trade-off |
|---|---|---|
| Saare `StockItem` locks ek saath, fixed order mein (key sort) | Sab check, phir sab reserve | Strict atomic; par warehouse selection lock ke andar karni padti hai, aur locks zyada der pakde rehte hain |
| **Line by line reserve, fail pe pehle wali release** (humara) | Har `tryReserve` apne aap atomic | Simple, deadlock-free (kabhi do lock ek saath nahi); beech mein dusre order ko thodi der stock kam dikh sakta hai |

Humne compensation liya: ek waqt mein ek hi lock pakda jaata hai, toh deadlock possible hi nahi. Rollback ke baad stock bilkul pehle jaisa. Distributed world mein bhi yahi Saga pattern hai ([hld-16](#/topic/hld-16)).

### 3. Warehouse selection: Strategy

`WarehouseSelector.rank(candidates, sku, customer, stock)` ek **ordered list** deta hai, ek warehouse nahi. Kyun? Ranking ke baad `tryReserve` race haar sakta hai (kisi aur ne aakhri unit le li). Tab hum agle warehouse pe girte hain. Agar strategy ek hi warehouse deti, toh race haarte hi order fail ho jaata jabki doosre warehouse mein stock tha.

- `NearestFirst`: squared distance, tie pe id.
- `MostStockFirst`: available desc (ek hint hai, lock ke bina padha gaya; asli faisla `tryReserve` karta hai).

Naya rule (sabse sasta shipping, same-day delivery wale warehouses pehle) = nayi class.

### 4. Reservation lifecycle

`ACTIVE → COMMITTED | RELEASED | EXPIRED`. `Reservation.transition` aur `expireIfDue` `synchronized` hain aur sirf `ACTIVE` se aage jaane dete hain. Commit aur expiry ek saath chalein toh **exactly ek** jeetega: ya stock commit hua, ya wapas aaya. Kabhi dono nahi (double release ke baad `reserved` negative) aur kabhi koi nahi (stock hamesha ke liye pakda).

Order: **pehle status transition, phir stock movement**. Ulta karte toh do threads dono stock release kar dete.

### 5. Low-stock alerts: Observer, locks ke bahar

`StockListener.onLowStock(event)`. Service events ek local list mein collect karti hai aur reservation poora hone ke baad, **saare locks chhodne ke baad** listeners call karti hai. Slow listener (email, reorder API) stock lock pakad ke baithe toh poori flash sale ruk jaaye. Listeners `CopyOnWriteArrayList` mein: subscribe kam, iterate zyada.

### 6. Audit log: append-only

`AuditLog` mein `AtomicLong` sequence + `ConcurrentLinkedQueue`. Har stock movement ek `AuditEntry`. Production mein yahi ek **stock ledger** table hota hai, aur current stock ko ledger se recompute karke reconciliation hoti hai.

### Jo deliberately nahi kiya

- **Global lock** on `reserve()`: correct, par ek SKU ki sale saare SKUs ko rok deti.
- **State pattern** reservation ke liye: 4 states, sirf "ACTIVE se aage" wala guard. Enum + ek method kaafi.
- **Singleton service**: `Main` mein do alag instances (normal demo aur flash sale) bane hain, jo testability ka chhota sa saboot hai.

## Java code

Ek file, seedha run hone wali. Round mein `model/`, `stock/`, `selection/`, `events/`, `audit/`, `service/` packages.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// ========== exceptions ==========
class InventoryException extends RuntimeException {
    InventoryException(String message) { super(message); }
}

class OutOfStockException extends InventoryException {
    OutOfStockException(String sku, int qty) { super("no single warehouse has " + qty + " x " + sku); }
}

class ReservationStateException extends InventoryException {
    ReservationStateException(String id, ReservationStatus s, String action) { super("cannot " + action + " " + id + ": it is " + s); }
}

// ========== value objects + enums ==========
record Location(int xKm, int yKm) {
    long distanceSq(Location o) { long dx = xKm - o.xKm, dy = yKm - o.yKm; return dx * dx + dy * dy; }
}

record Product(String sku, String name, int lowStockThreshold) {}

record Warehouse(String id, String city, Location location) {}

record StockKey(String warehouseId, String sku) {}

record OrderLine(String sku, int qty) {
    OrderLine { if (qty <= 0) throw new IllegalArgumentException("qty must be positive for " + sku); }
}

record Allocation(String warehouseId, String sku, int qty) {
    @Override public String toString() { return warehouseId + "/" + sku + " x" + qty; }
}

record LowStockEvent(String warehouseId, String sku, int available, int threshold) {}

record AuditEntry(long seq, long atMinute, String action, String ref, String warehouseId, String sku, int qty) {
    @Override public String toString() { return "#" + seq + " t=" + atMinute + " " + action + " " + ref + " " + warehouseId + "/" + sku + " x" + qty; }
}

enum ReservationStatus { ACTIVE, COMMITTED, RELEASED, EXPIRED }

// ========== clock ==========
final class ManualClock {
    private long minute;
    synchronized long now() { return minute; }
    synchronized void advance(long minutes) { minute += minutes; }
}

// ========== stock: one lock per (warehouse, sku) ==========
final class StockItem {
    private int onHand, reserved;                                      // guarded by "this"; invariant 0 <= reserved <= onHand

    StockItem(int onHand) { this.onHand = onHand; }

    synchronized int available() { return onHand - reserved; }

    // Returns availability before the change, or -1 if there is not enough. Check + reserve is one atomic step.
    synchronized int tryReserve(int qty) {
        int before = onHand - reserved;
        if (qty > before) return -1;
        reserved += qty;
        return before;
    }

    synchronized void release(int qty) {
        if (qty > reserved) throw new IllegalStateException("releasing more than reserved");
        reserved -= qty;
    }

    synchronized void commit(int qty) {                               // goods leave the warehouse
        if (qty > reserved) throw new IllegalStateException("committing more than reserved");
        reserved -= qty;
        onHand -= qty;
    }

    synchronized void restock(int qty) { onHand += qty; }

    synchronized int[] snapshot() { return new int[] {onHand, reserved}; }
}

final class StockStore {
    private final Map<StockKey, StockItem> items = new ConcurrentHashMap<>();
    StockItem item(String warehouseId, String sku) {
        return items.computeIfAbsent(new StockKey(warehouseId, sku), k -> new StockItem(0));
    }
    Optional<StockItem> find(String warehouseId, String sku) { return Optional.ofNullable(items.get(new StockKey(warehouseId, sku))); }
    SortedMap<String, int[]> report() {
        SortedMap<String, int[]> out = new TreeMap<>();
        items.forEach((k, v) -> out.put(k.warehouseId() + "/" + k.sku(), v.snapshot()));
        return out;
    }
}

// ========== reservation entity: its status machine is the single point of truth ==========
final class Reservation {
    private final String id, orderId;
    private final List<Allocation> allocations;
    private final long expiresAt;
    private ReservationStatus status = ReservationStatus.ACTIVE;   // guarded by "this"

    Reservation(String id, String orderId, List<Allocation> allocations, long expiresAt) {
        this.id = id; this.orderId = orderId; this.allocations = List.copyOf(allocations); this.expiresAt = expiresAt;
    }

    // Exactly one of commit / release / expire can win, even when they race.
    synchronized void transition(ReservationStatus to, String action) {
        if (status != ReservationStatus.ACTIVE) throw new ReservationStateException(id, status, action);
        status = to;
    }

    synchronized boolean expireIfDue(long now) {
        if (status != ReservationStatus.ACTIVE || now < expiresAt) return false;
        status = ReservationStatus.EXPIRED;
        return true;
    }

    String id() { return id; }
    String orderId() { return orderId; }
    List<Allocation> allocations() { return allocations; }
    synchronized ReservationStatus status() { return status; }
}

// ========== strategies + observer ==========
interface WarehouseSelector {                                       // ranks warehouses that can serve the whole line
    List<Warehouse> rank(List<Warehouse> candidates, String sku, Location customer, StockStore stock);
}

final class NearestFirst implements WarehouseSelector {
    @Override public List<Warehouse> rank(List<Warehouse> c, String sku, Location customer, StockStore stock) {
        return c.stream().sorted(Comparator.comparingLong((Warehouse w) -> w.location().distanceSq(customer))
                .thenComparing(Warehouse::id)).toList();
    }
}

final class MostStockFirst implements WarehouseSelector {
    @Override public List<Warehouse> rank(List<Warehouse> c, String sku, Location customer, StockStore stock) {
        return c.stream().sorted(Comparator.comparingInt((Warehouse w) -> -stock.find(w.id(), sku).map(StockItem::available).orElse(0))
                .thenComparing(Warehouse::id)).toList();
    }
}

interface StockListener { void onLowStock(LowStockEvent event); }

final class AuditLog {
    private final AtomicLong seq = new AtomicLong();
    private final Queue<AuditEntry> entries = new ConcurrentLinkedQueue<>();     // append-only
    void record(long at, String action, String ref, Allocation a) {
        entries.add(new AuditEntry(seq.incrementAndGet(), at, action, ref, a.warehouseId(), a.sku(), a.qty()));
    }
    List<AuditEntry> entries() { return entries.stream().sorted(Comparator.comparingLong(AuditEntry::seq)).toList(); }
    long count(String action) { return entries.stream().filter(e -> e.action().equals(action)).count(); }
}

// ========== service ==========
final class InventoryService {
    private final Map<String, Product> products = new ConcurrentHashMap<>();
    private final Map<String, Warehouse> warehouses = new ConcurrentHashMap<>();
    private final Map<String, Reservation> reservations = new ConcurrentHashMap<>();
    private final StockStore stock = new StockStore();
    private final List<StockListener> listeners = new CopyOnWriteArrayList<>();
    private final AuditLog audit = new AuditLog();
    private final AtomicLong ids = new AtomicLong();
    private final ManualClock clock;
    private final long holdMinutes;
    private final WarehouseSelector defaultSelector;

    InventoryService(ManualClock clock, long holdMinutes, WarehouseSelector defaultSelector) {
        this.clock = clock; this.holdMinutes = holdMinutes; this.defaultSelector = defaultSelector;
    }

    void addProduct(Product p) { products.put(p.sku(), p); }
    void addWarehouse(Warehouse w) { warehouses.put(w.id(), w); }
    void subscribe(StockListener l) { listeners.add(l); }
    AuditLog audit() { return audit; }
    SortedMap<String, int[]> report() { return stock.report(); }

    void restock(String warehouseId, String sku, int qty) {
        requireProduct(sku);
        if (!warehouses.containsKey(warehouseId)) throw new InventoryException("unknown warehouse " + warehouseId);
        if (qty <= 0) throw new IllegalArgumentException("restock qty must be positive");
        stock.item(warehouseId, sku).restock(qty);
        audit.record(clock.now(), "RESTOCK", "-", new Allocation(warehouseId, sku, qty));
    }

    Reservation reserve(String orderId, List<OrderLine> lines, Location customer) {
        return reserve(orderId, lines, customer, defaultSelector);
    }

    // All-or-nothing across lines: if a later line fails, earlier lines are released again (compensation).
    Reservation reserve(String orderId, List<OrderLine> lines, Location customer, WarehouseSelector selector) {
        List<Allocation> done = new ArrayList<>();
        List<LowStockEvent> alerts = new ArrayList<>();
        try {
            for (OrderLine line : lines) {
                Product p = requireProduct(line.sku());
                done.add(reserveLine(p, line.qty(), customer, selector, alerts));
            }
        } catch (InventoryException e) {
            for (Allocation a : done) stock.item(a.warehouseId(), a.sku()).release(a.qty());
            throw e;
        }
        Reservation r = new Reservation("R" + ids.incrementAndGet(), orderId, done, clock.now() + holdMinutes);
        reservations.put(r.id(), r);
        done.forEach(a -> audit.record(clock.now(), "RESERVE", r.id(), a));
        alerts.forEach(e -> listeners.forEach(l -> l.onLowStock(e)));   // observers run outside every lock
        return r;
    }

    private Allocation reserveLine(Product p, int qty, Location customer, WarehouseSelector selector, List<LowStockEvent> alerts) {
        List<Warehouse> all = warehouses.values().stream().sorted(Comparator.comparing(Warehouse::id)).toList();
        for (Warehouse w : selector.rank(all, p.sku(), customer, stock)) {
            Optional<StockItem> item = stock.find(w.id(), p.sku());
            if (item.isEmpty()) continue;
            int before = item.get().tryReserve(qty);                       // atomic per (warehouse, sku)
            if (before < 0) continue;                                      // lost the race or too little: try next
            int after = before - qty;
            if (before >= p.lowStockThreshold() && after < p.lowStockThreshold()) {
                alerts.add(new LowStockEvent(w.id(), p.sku(), after, p.lowStockThreshold()));
            }
            return new Allocation(w.id(), p.sku(), qty);
        }
        throw new OutOfStockException(p.sku(), qty);
    }

    void commit(String reservationId) {
        Reservation r = find(reservationId);
        r.transition(ReservationStatus.COMMITTED, "commit");
        for (Allocation a : r.allocations()) {
            stock.item(a.warehouseId(), a.sku()).commit(a.qty());
            audit.record(clock.now(), "COMMIT", r.id(), a);
        }
    }

    void release(String reservationId) {
        Reservation r = find(reservationId);
        r.transition(ReservationStatus.RELEASED, "release");
        giveBack(r, "RELEASE");
    }

    int expireReservations() {                                         // a periodic sweeper in production
        long now = clock.now();
        int expired = 0;
        for (Reservation r : reservations.values()) {
            if (r.expireIfDue(now)) {
                giveBack(r, "EXPIRE");
                expired++;
            }
        }
        return expired;
    }

    private void giveBack(Reservation r, String action) {
        for (Allocation a : r.allocations()) {
            stock.item(a.warehouseId(), a.sku()).release(a.qty());
            audit.record(clock.now(), action, r.id(), a);
        }
    }

    int available(String warehouseId, String sku) { return stock.find(warehouseId, sku).map(StockItem::available).orElse(0); }

    private Reservation find(String id) {
        Reservation r = reservations.get(id);
        if (r == null) throw new InventoryException("unknown reservation " + id);
        return r;
    }

    private Product requireProduct(String sku) {
        Product p = products.get(sku);
        if (p == null) throw new InventoryException("unknown sku " + sku);
        return p;
    }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock();
        InventoryService inv = new InventoryService(clock, 15, new NearestFirst());
        List<String> alerts = Collections.synchronizedList(new ArrayList<>());
        inv.subscribe(e -> alerts.add("LOW STOCK " + e.warehouseId() + "/" + e.sku() + " available=" + e.available()));
        inv.addProduct(new Product("TSHIRT", "Cotton T-shirt", 5));
        inv.addProduct(new Product("MUG", "Coffee mug", 1));
        inv.addWarehouse(new Warehouse("W-BLR", "Bengaluru", new Location(0, 0)));
        inv.addWarehouse(new Warehouse("W-HYD", "Hyderabad", new Location(400, 450)));
        inv.restock("W-BLR", "TSHIRT", 10);
        inv.restock("W-BLR", "MUG", 3);
        inv.restock("W-HYD", "TSHIRT", 4);
        inv.restock("W-HYD", "MUG", 20);
        Location nearBlr = new Location(10, 5), nearHyd = new Location(390, 440);

        System.out.println("-- reserve + commit, nearest warehouse");
        Reservation r1 = inv.reserve("O1", List.of(new OrderLine("TSHIRT", 7)), nearBlr);
        System.out.println(r1.id() + " " + r1.allocations());
        inv.commit(r1.id());
        System.out.println(r1.id() + " " + r1.status() + ", alerts: " + alerts);

        System.out.println("-- all-or-nothing: MUG fits, TSHIRT x5 fits nowhere");
        attempt(() -> inv.reserve("O2", List.of(new OrderLine("MUG", 2), new OrderLine("TSHIRT", 5)), nearBlr));
        System.out.println("W-BLR MUG available after rollback: " + inv.available("W-BLR", "MUG"));

        System.out.println("-- reservation expiry after 15 minutes");
        Reservation r3 = inv.reserve("O3", List.of(new OrderLine("TSHIRT", 3)), nearHyd);
        System.out.println(r3.id() + " " + r3.allocations() + ", W-HYD TSHIRT available: " + inv.available("W-HYD", "TSHIRT"));
        clock.advance(16);
        System.out.println("expired: " + inv.expireReservations() + ", W-HYD TSHIRT available: " + inv.available("W-HYD", "TSHIRT"));
        attempt(() -> inv.commit(r3.id()));

        System.out.println("-- most-stock strategy + explicit release");
        Reservation r4 = inv.reserve("O4", List.of(new OrderLine("MUG", 5)), nearBlr, new MostStockFirst());
        System.out.println(r4.id() + " " + r4.allocations());
        inv.release(r4.id());
        attempt(() -> inv.release(r4.id()));

        System.out.println("-- edge cases");
        attempt(() -> inv.reserve("O5", List.of(new OrderLine("LAPTOP", 1)), nearBlr));
        attempt(() -> inv.reserve("O5", List.of(new OrderLine("MUG", 0)), nearBlr));
        attempt(() -> inv.commit("R99"));
        attempt(() -> inv.restock("W-DEL", "MUG", 5));

        System.out.println("-- stock report (onHand / reserved / available)");
        inv.report().forEach((k, v) -> System.out.println(k + " " + v[0] + " / " + v[1] + " / " + (v[0] - v[1])));
        System.out.println("-- audit log");
        inv.audit().entries().forEach(System.out::println);

        System.out.println("-- concurrency: 200 buyers, 1 unit each, PHONE stock 30 + 20");
        ManualClock clock2 = new ManualClock();
        InventoryService shop = new InventoryService(clock2, 15, new NearestFirst());
        AtomicInteger lowAlerts = new AtomicInteger();
        shop.subscribe(e -> lowAlerts.incrementAndGet());
        shop.addProduct(new Product("PHONE", "Phone", 5));
        shop.addWarehouse(new Warehouse("W1", "Pune", new Location(0, 0)));
        shop.addWarehouse(new Warehouse("W2", "Mumbai", new Location(150, 0)));
        shop.restock("W1", "PHONE", 30);
        shop.restock("W2", "PHONE", 20);
        AtomicInteger sold = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> buyers = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            String order = "B" + i;
            buyers.add(new Thread(() -> {
                try {
                    go.await();
                    Reservation r = shop.reserve(order, List.of(new OrderLine("PHONE", 1)), new Location(10, 0));
                    shop.commit(r.id());
                    sold.incrementAndGet();
                } catch (OutOfStockException e) {
                    rejected.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
        }
        buyers.forEach(Thread::start);
        go.countDown();
        for (Thread t : buyers) t.join();
        System.out.println("sold: " + sold.get() + ", rejected: " + rejected.get() + ", low-stock alerts: " + lowAlerts.get());
        shop.report().forEach((k, v) -> System.out.println(k + " onHand=" + v[0] + " reserved=" + v[1]));
        System.out.println("audit COMMIT entries: " + shop.audit().count("COMMIT"));
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (InventoryException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- reserve + commit, nearest warehouse
R1 [W-BLR/TSHIRT x7]
R1 COMMITTED, alerts: [LOW STOCK W-BLR/TSHIRT available=3]
-- all-or-nothing: MUG fits, TSHIRT x5 fits nowhere
rejected: no single warehouse has 5 x TSHIRT
W-BLR MUG available after rollback: 3
-- reservation expiry after 15 minutes
R2 [W-HYD/TSHIRT x3], W-HYD TSHIRT available: 1
expired: 1, W-HYD TSHIRT available: 4
rejected: cannot commit R2: it is EXPIRED
-- most-stock strategy + explicit release
R3 [W-HYD/MUG x5]
rejected: cannot release R3: it is RELEASED
-- edge cases
rejected: unknown sku LAPTOP
rejected: qty must be positive for MUG
rejected: unknown reservation R99
rejected: unknown warehouse W-DEL
-- stock report (onHand / reserved / available)
W-BLR/MUG 3 / 0 / 3
W-BLR/TSHIRT 3 / 0 / 3
W-HYD/MUG 20 / 0 / 20
W-HYD/TSHIRT 4 / 0 / 4
-- audit log
#1 t=0 RESTOCK - W-BLR/TSHIRT x10
#2 t=0 RESTOCK - W-BLR/MUG x3
#3 t=0 RESTOCK - W-HYD/TSHIRT x4
#4 t=0 RESTOCK - W-HYD/MUG x20
#5 t=0 RESERVE R1 W-BLR/TSHIRT x7
#6 t=0 COMMIT R1 W-BLR/TSHIRT x7
#7 t=0 RESERVE R2 W-HYD/TSHIRT x3
#8 t=16 EXPIRE R2 W-HYD/TSHIRT x3
#9 t=16 RESERVE R3 W-HYD/MUG x5
#10 t=16 RELEASE R3 W-HYD/MUG x5
-- concurrency: 200 buyers, 1 unit each, PHONE stock 30 + 20
sold: 50, rejected: 150, low-stock alerts: 2
W1/PHONE onHand=0 reserved=0
W2/PHONE onHand=0 reserved=0
audit COMMIT entries: 50
```

## Walkthrough

### Reserve ka flow

`reserve("O1", [TSHIRT x7], nearBlr)`:

1. Har line ke liye `requireProduct` (unknown SKU → exception).
2. `reserveLine`: saare warehouses id order mein → selector se rank (`NearestFirst`: BLR distance² = 125, HYD ≈ 3.5 lakh) → BLR ka `StockItem.tryReserve(7)` → before 10, after 3.
3. Threshold 5: `10 ≥ 5 && 3 < 5` → `LowStockEvent` list mein.
4. Saari lines ho gayi → `Reservation("R1", expiresAt = now + 15)` → audit `RESERVE` → **ab** listeners ko event.
5. `commit("R1")` → status `ACTIVE → COMMITTED` → `StockItem.commit(7)`: onHand 10 → 3, reserved 7 → 0 → audit `COMMIT`.

### All-or-nothing

O2: MUG x2 BLR se reserve ho gaya (3 → 1). TSHIRT x5: BLR mein 3, HYD mein 4, koi akela 5 nahi de sakta → `OutOfStockException` → catch block mein MUG ki allocation release → BLR MUG wapas 3. Reservation id bhi consume nahi hui (id success ke baad milti hai), isliye agla reservation `R2` hai. Audit mein O2 ka koi entry nahi.

MUG ka threshold 1 hai aur 3 → 1 pe `1 < 1` false, isliye alert nahi aaya. Agar aata, toh rollback ke baad bhi wo jaa chuka hota. Production mein ye acceptable hai (alert "hint" hai), par interviewer pooche toh bolo: "alert ko reservation success ke baad hi bhejta hoon, isliye rollback wali lines ke alerts nahi jaate". Humara code yahi karta hai: `alerts` list sirf success path pe publish hoti hai.

### Expiry

O3 (near Hyderabad) HYD se TSHIRT x3 (4 → 1; before 4 already threshold se neeche tha, toh koi naya crossing nahi, alert nahi). Clock 16 minute aage → `expireReservations` → `expireIfDue(16)` true (`16 ≥ 15`) → stock wapas (available 4) → audit `EXPIRE`. Ab payment aaye aur `commit("R2")` ho → `cannot commit R2: it is EXPIRED`. Real system isko "payment aaya par stock gaya" case maan ke refund ya re-reserve try karta hai.

### Strategy swap

O4 `MostStockFirst` ke saath: MUG BLR 3, HYD 20 → HYD, jabki customer BLR ke paas hai. Release ke baad doosra release `RELEASED` state ki wajah se reject.

### Stock report aur audit

Report `TreeMap` se sorted hai (deterministic). Audit `seq` order mein: 4 restock, R1 reserve + commit, R2 reserve + expire, R3 reserve + release.

## Concurrency

### Race 1: oversell (ek SKU, bahut orders)

Bina lock: 200 threads `available()` padhte hain (50), sab "haan" bolte hain, sab `reserved++` karte hain. Result: 200 "confirmed", -150 stock. Ya lost update se `reserved` galat. Fix: `StockItem.tryReserve` mein check + increment ek `synchronized` step.

Demo: 200 buyers, W1 mein 30 + W2 mein 20. Har buyer nearest (W1) try karta hai; W1 khatam hone ke baad `tryReserve` `-1` deta hai aur buyer W2 pe girta hai. Result har run mein: `sold: 50, rejected: 150`, dono warehouses `onHand=0 reserved=0`, `COMMIT` audit entries 50. Low-stock alerts exactly 2, kyunki har warehouse mein `before ≥ 5 && after < 5` sirf ek reservation ke liye sach hota hai (5 → 4 wala).

### Race 2: commit vs expiry vs release

Payment callback commit kare aur usi waqt sweeper expire kare. `Reservation` ka `synchronized` transition sirf ek ko `ACTIVE` se aage jaane deta hai; haarne wala exception (commit) ya `false` (expire) paata hai. Stock movement transition ke baad hi, toh double release ya commit-after-release impossible.

### Race 3: `StockStore.item` creation

Do threads pehli baar ek naye `(warehouse, sku)` ko restock karein. `computeIfAbsent` atomic hai, toh dono ko same `StockItem` milta hai. `get` + `put` likhte toh ek thread ka `StockItem` (aur uska restock) kho jaata.

### Alternative: lock-free CAS on available

Agar `StockItem` mein sirf ek number hota (sirf `available`, bina `onHand`/`reserved` split ke), toh CAS loop kaafi hai:

```java
import java.util.concurrent.atomic.AtomicInteger;

class CasStock {
    private final AtomicInteger available;

    CasStock(int initial) { this.available = new AtomicInteger(initial); }

    // Never goes below zero: retry until our compare-and-set wins or stock runs out.
    boolean tryReserve(int qty) {
        while (true) {
            int cur = available.get();
            if (cur < qty) return false;
            if (available.compareAndSet(cur, cur - qty)) return true;
        }
    }

    void release(int qty) { available.addAndGet(qty); }

    int available() { return available.get(); }
}
```

Bahut high contention pe CAS retries badhte hain, par lock-free hai aur short critical section ke liye fast. Humare do-field invariant ke liye lock zyada saaf hai. Ek aur option: `onHand` aur `reserved` ko ek `AtomicLong` mein pack karo (upper 32 bits / lower 32 bits) aur ek CAS mein dono badlo. Clever hai, par interview mein readability ke liye lock behtar.

### Hot SKU: lock contention

Flash sale mein ek hi SKU pe lakhon requests. Options:

| Technique | Idea |
|---|---|
| Stock sharding (buckets) | 50 units ko 10 buckets mein (5-5) baanto, request random bucket try kare; contention 10x kam. Khaali bucket pe doosra try |
| Single-writer queue | Ek SKU ke saare reserve requests ek queue mein, ek thread process kare; locks nahi, ordering fair |
| Redis `DECRBY` / Lua script | Atomic decrement in-memory store mein, DB baad mein async sync |
| DB conditional update | `UPDATE stock SET reserved = reserved + ? WHERE wh = ? AND sku = ? AND on_hand - reserved >= ?` aur affected rows = 1 check |

::: interview
"Ye inventory service 10 pods pe chalegi toh?" Jawab: "Source of truth DB hogi, aur reserve ek conditional `UPDATE ... WHERE on_hand - reserved >= :qty` hoga; affected rows 0 matlab stock nahi. Ye row-level atomic hai, saare pods pe kaam karta hai. Reservation TTL ke liye `expires_at` column aur ek sweeper job jo `SKIP LOCKED` se expired rows uthaye. Flash sale ke liye pehle Redis pe atomic decrement se gate, phir DB." ([hld-d23](#/topic/hld-d23))
:::

## Extensions the interviewer will ask for

### 1. "Ek line ko multiple warehouses se split karo"

`reserveLine` ko loop banao: ranked warehouses pe jao, har ek se `min(need, available)` reserve karo (ek naya `tryReserveUpTo(qty)` method jo jitna mile utna le), jab tak `need = 0`. Kam pade toh is line ki saari partial allocations release. `Reservation` already `List<Allocation>` rakhta hai, toh model nahi badalta. Classes: `StockItem` (naya method), `InventoryService.reserveLine`.

### 2. "Warehouses ke beech transfer"

`transfer(from, to, sku, qty)`: do `StockItem` locks. Deadlock se bachne ke liye **fixed order** (`StockKey` sort karke) mein lock ([mt-11](#/topic/mt-11)), ya do-step: source se reserve + commit (in-transit), destination pe restock jab truck pahunche. Real world mein doosra hi hota hai, kyunki maal raaste mein din bitata hai. Audit mein `TRANSFER_OUT` / `TRANSFER_IN`.

### 3. "Per-customer limit: max 2 per user"

Naya `PurchaseLimitPolicy` check reserve se pehle, `ConcurrentHashMap<(userId, sku), AtomicInteger>` pe `compute` se atomic "current + qty ≤ 2" check aur increment. Release/expire pe ghatao. Ye stock lock se alag lock hai, toh order: pehle limit, phir stock; stock fail ho toh limit wapas.

### 4. "Restock pe waitlist ko notify karo"

Observer ka doosra event: `onBackInStock(warehouse, sku, available)` jab available 0 se upar jaaye (restock, release, expiry). Waitlist service listener hai. Classes: `StockListener` (default method add, taaki purane listeners na tootein), `InventoryService.restock/giveBack`.

### 5. "Physical count se reconcile karo"

`adjust(warehouse, sku, countedOnHand, reason)`: `StockItem` lock ke andar `onHand` set, par `reserved` se kam nahi (warna existing reservations fulfil nahi hongi: alert + manual review). Audit mein `ADJUST` with delta. Ledger se expected vs counted ka report.

### 6. "Persist karo"

`StockStore` aur reservations ko interfaces ke peeche (`StockRepository`, `ReservationRepository`) rakho; JDBC version mein upar wala conditional `UPDATE`. Service ka flow same, bas atomicity JVM lock ki jagah DB row se.

## Common mistakes

- **Ek hi `quantity` field**: reserve aur commit mein farak nahi reh jaata; payment fail pe "kitna wapas daalna hai" bhool jaate ho.
- **`if (available() >= qty) reserve(qty)`** do alag calls mein: classic oversell. Check + act ek lock/CAS mein.
- **`ConcurrentHashMap` ko hi thread safety maan lena**: map safe hai, `StockItem` ke andar ka read-modify-write nahi.
- **Global lock**: ek SKU ki sale poora catalog rok deti hai.
- **Multi-line order mein ek line fail pe baaki reserved chhod dena**: stock leak, jo sirf expiry pe wapas aata hai.
- **Status transition ke bina release/expire**: commit aur expiry dono chal gaye, `reserved` negative.
- **Listener ko lock ke andar call karna**: slow email ne stock lock pakad liya.
- **Har movement pe low-stock alert**: 4, 3, 2, 1 pe chaar emails. Sirf threshold crossing pe.
- **Expiry ke liye `Thread.sleep` ya `System.currentTimeMillis`** business logic mein: test flaky. Clock inject karo.
- **Concurrency demo mein threads ke andar print**: har run alag output. Join ke baad aggregates.

## Quick recap

- Stock = `(warehouse, sku)` pe `onHand` + `reserved`; `available = onHand - reserved`.
- Flow: reserve (reserved++) → commit (dono--) ya release/expire (reserved--).
- `StockItem.tryReserve` check + increment ek `synchronized` step; lock per `(warehouse, sku)`; CAS alternative jab ek hi number ho.
- Multi-line order: line by line reserve, fail pe compensation (release); ek waqt ek lock, deadlock nahi.
- Selector ordered list deta hai, taaki race haarne pe agla warehouse try ho.
- Reservation status atomic (`ACTIVE` se ek hi exit); pehle transition, phir stock movement.
- Low-stock Observer sirf threshold crossing pe aur locks ke bahar; audit log append-only.
- Multi-instance: conditional `UPDATE ... WHERE on_hand - reserved >= qty`, TTL sweeper, hot SKU ke liye sharding/Redis.

::: card
@q Inventory mein stock ko kaise model karoge?
@a Har `(warehouse, sku)` pe `onHand` (physically pada) aur `reserved` (orders ke liye pakda). `available = onHand - reserved`. Reserve sirf `reserved` badhata hai, commit dono ghatata hai, release/expire sirf `reserved` ghatata hai. Invariant `0 ≤ reserved ≤ onHand`.
:::

::: card
@q Overselling kaise rokoge jab hazaaron parallel orders ek SKU pe aayein?
@a Available check aur reserve ek atomic step: `StockItem.tryReserve` `synchronized` (ya CAS loop). Lock per `(warehouse, sku)`, global nahi. Multi-instance pe DB conditional update `WHERE on_hand - reserved >= qty` aur affected rows check. Hot SKU ke liye stock buckets ya Redis atomic decrement.
:::

::: card
@q Reserve-commit-release flow kyun, seedha stock kyun nahi ghatate?
@a Checkout aur payment ke beech time lagta hai. Reserve stock ko pakadta hai taaki payment ke baad "stock khatam" na ho, par physically ghatata nahi. Payment success → commit; fail/abandon → release ya TTL expiry. Isse oversell bhi nahi aur abandoned carts stock hamesha nahi khaate.
:::

::: card
@q Reservation expiry ko kaise implement karoge?
@a Reservation pe `expiresAt` (injected clock se). Sweeper periodically `expireIfDue(now)` chalaye: atomic `ACTIVE → EXPIRED` transition, phir stock release + audit. Commit aur expiry race karein toh status transition ek ko hi jeetne deta hai; expired pe commit reject (refund ya re-reserve).
:::

::: card
@q Multi-line order all-or-nothing kaise banaoge?
@a Line by line `tryReserve`; koi line fail ho toh pehle reserve ki hui lines release (compensation), phir exception. Ek waqt mein ek hi lock pakda jaata hai, toh deadlock nahi. Strict alternative: saare stock locks fixed (sorted key) order mein lo, sab check, phir sab reserve.
:::

::: card
@q Warehouse selection strategy ek warehouse ki jagah ordered list kyun deti hai?
@a Ranking lock ke bina hoti hai; uske baad `tryReserve` race haar sakta hai (kisi aur ne aakhri unit le li). List se hum agle warehouse pe gir jaate hain. Ek warehouse deti toh order fail ho jaata jabki doosre warehouse mein stock tha. Strategy: nearest, most stock, cheapest shipping.
:::

::: card
@q Low-stock alert kab aur kaise bhejoge?
@a Sirf threshold crossing pe: reserve ke andar atomically `before` mila, `before ≥ threshold && after < threshold`. Events local list mein collect, reservation success ke baad aur saare locks chhodne ke baad Observer listeners ko. Har movement pe alert spam hai; lock ke andar listener slow ho toh sale ruk jaati.
:::

::: card
@q Per-SKU lock vs CAS: kab kya?
@a CAS (`AtomicInteger.compareAndSet` loop) jab state ek hi number ho (sirf available): lock-free, short. Lock jab invariant kai fields pe ho (`onHand` + `reserved`), ya check ke saath aur kaam karna ho. Bahut high contention pe CAS retries badhte hain; tab sharding ya single-writer queue.
:::

::: card
@q Flash sale mein ek SKU ka lock bottleneck ban gaya. Kya karoge?
@a Stock ko buckets mein shard karo (50 units = 10 × 5), request ek bucket try kare, khaali ho toh agla; contention 10x kam. Ya single-writer queue per SKU. Ya Redis Lua script se atomic decrement gate, DB async. Aur per-user limit taaki bots saara stock na le jaayein.
:::

::: card
@q Audit log kyun aur kaise?
@a Har stock movement (restock, reserve, commit, release, expire, adjust) ka append-only record: sequence, time, action, reference, warehouse, sku, qty. Debugging ("stock kahan gaya?"), reconciliation (ledger se recompute vs physical count) aur compliance ke liye. In-memory mein `AtomicLong` seq + concurrent queue; DB mein insert-only table.
:::

::: card
@q Commit aur expiry ek hi reservation pe race karein toh kya hoga tumhare design mein?
@a `Reservation` ka status transition `synchronized` hai aur sirf `ACTIVE` se aage jaane deta hai. Jo pehle aaya wo jeeta: commit jeeta toh stock permanently ghata, expiry `false` deti hai; expiry jeeti toh stock wapas, commit exception. Stock movement hamesha transition ke baad, isliye double release kabhi nahi.
:::

::: quiz
@q Warehouse mein `onHand = 10, reserved = 7`. Ek reservation (qty 7) commit hota hai. Naya state?
@options
- onHand 10, reserved 0
- onHand 3, reserved 0
- onHand 3, reserved 7
- onHand 17, reserved 0
@answer 2
@explain Commit matlab maal warehouse se nikla: `reserved` aur `onHand` dono 7 se ghatte hain. Available (3) commit se pehle aur baad same rehta hai, kyunki reserve ke waqt hi wo ghat chuka tha.
:::

::: quiz
@q `StockItem` ke methods synchronized hain. Service mein ye code hai: `if (item.available() >= qty) item.reserve(qty);`. Kya problem hai?
@options
- Koi problem nahi
- Do threads dono check pass karke dono reserve kar sakte hain; check aur reserve ek method (`tryReserve`) mein hone chahiye
- Deadlock
- `available()` hamesha 0 dega
@answer 2
@explain Dono calls alag alag atomic hain, beech ka gap nahi. Ye check-then-act race hai jo oversell karta hai. `tryReserve` ek lock ke andar check aur increment dono karta hai.
:::

::: quiz
@q Order mein MUG x2 aur TSHIRT x5. MUG reserve ho gaya, TSHIRT kahin nahi mila. Sahi behaviour?
@options
- MUG reserved chhod do, expiry pe wapas aa jaayega
- MUG ki allocation turant release karo aur poora reservation fail karo
- TSHIRT ko backorder bana ke MUG commit kar do
- Retry loop jab tak TSHIRT na mile
@answer 2
@explain All-or-nothing: compensation se pehle wali lines turant release. Expiry pe chhodna 15 minute tak stock leak hai, jisme dusre customers ko galat "out of stock" milega.
:::

::: quiz
@q Selector ne W1 ko rank 1 diya, par `tryReserve` W1 pe fail hua (kisi aur ne aakhri unit le li). Ab?
@options
- Order fail
- Ranked list mein agla warehouse (W2) try karo
- W1 pe busy-wait jab tak stock aaye
- W1 ka stock negative kar do
@answer 2
@explain Ranking lock ke bina hint hai; asli faisla `tryReserve` karta hai. Race haarne pe list ka agla warehouse. Isi wajah se demo mein 50 sold hote hain: W1 ke 30 khatam hone par buyers W2 pe girte hain.
:::

::: quiz
@q Low-stock threshold 5 hai. 200 parallel buyers, warehouse mein 30 units, har order 1 unit. Kitne alerts aane chahiye (correct design mein)?
@options
- 0
- 1
- 5
- 150
@answer 2
@explain Alert sirf crossing pe: `before ≥ 5 && after < 5` sirf us reservation ke liye sach hai jo 5 → 4 karti hai. `before` atomic `tryReserve` se aata hai, toh do threads same crossing nahi dekh sakte.
:::

::: quiz
@q Payment callback `commit` aur expiry sweeper ek saath same reservation pe. Kya guarantee chahiye aur kaise milegi?
@options
- Dono chalein, koi dikkat nahi
- Exactly ek jeete; reservation ka atomic status transition `ACTIVE` se, aur stock movement transition ke baad
- Sweeper ko band kar do
- Commit ko `Thread.sleep` ke baad chalao
@answer 2
@explain Dono chal gaye toh stock commit bhi hua aur release bhi, `reserved` negative. Synchronized/CAS transition ek ko hi pass karta hai; haarne wala kuch nahi badalta.
:::

::: quiz
@q Inventory service 10 pods pe hai. Oversell rokne ka sahi tareeka?
@options
- Har pod mein `synchronized`
- DB conditional update: `UPDATE stock SET reserved = reserved + :q WHERE wh = :w AND sku = :s AND on_hand - reserved >= :q`, affected rows check
- Har pod ko stock ka 1/10 hissa de do aur kabhi sync mat karo
- Client side cart mein check
@answer 2
@explain JVM lock pod ke bahar kaam nahi karta. Conditional update row-level atomic check-and-act hai jo saare pods pe valid hai. Static partitioning se ek pod khaali aur doosre mein stock pada reh sakta hai (rebalancing chahiye), aur client check bypass ho jaata hai.
:::
