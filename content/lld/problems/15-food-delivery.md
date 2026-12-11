# Machine coding: Food Delivery

Swiggy/Zomato ka LLD sunne mein bada lagta hai: restaurants, menus, cart, coupons, taxes, order tracking, delivery partners, notifications. 90 minute mein ye sab "chalna" chahiye, toh asli skill hai **scope ko kaatna aur sahi jagah interfaces rakhna**. Interviewer khaas taur pe chaar cheezein dekhta hai: cart ka **single-restaurant rule** kahan rehta hai, **pricing** (coupon, tax, delivery fee) kitna pluggable hai, **order ka state machine** kitna saaf hai, aur jab "last 3 biryani" pe 12 log ek saath order karein ya partners kam hon, tab kya hota hai.

Ye chapter [lld-04](#/topic/lld-04) ke process pe chalega. Patterns: **Strategy** (coupons, delivery fee, partner assignment), **Observer** (notifications), aur order lifecycle ke liye enum + transition table ([lld-09](#/topic/lld-09)). Concurrency ke liye per-restaurant lock aur partner ka CAS claim ([mt-05](#/topic/mt-05)). Scale wala version (lakhs orders, location streaming, ETA prediction, dispatch) [hld-d25](#/topic/hld-d25) mein hai.

## Problem statement

> Ek food delivery app ka order flow design aur implement karo. Restaurants ke menus hain. Customer cart banata hai, coupon lagata hai, order place karta hai. Restaurant order accept karta hai aur banata hai, ek delivery partner assign hota hai jo pick up karke deliver karta hai. Har step pe customer (aur zaroorat ho toh restaurant/partner) ko notification jaaye. In-memory, `main` se demo.

### Must-haves

1. **Restaurants aur menus**: har item ka naam, price aur **limited stock** (aaj ki 5 biryani).
2. **Cart**: items add karo; **ek cart mein sirf ek restaurant** ke items.
3. **Pricing**: items total, **coupon** (flat off with min order, percent off with cap), **tax** (5% on food), **delivery fee** (chhote order pe Rs 40, Rs 500 se upar free). Pura breakup dikhe.
4. **Order placement**: stock reserve ho (all-or-nothing), cart khaali ho.
5. **Order state machine**: PLACED → ACCEPTED → PREPARING → PICKED_UP → DELIVERED; CANCELLED sirf PLACED/ACCEPTED se. Cancel pe stock wapas.
6. **Delivery partner assignment**: restaurant accept kare tab sabse paas wala free partner. Koi free na ho toh order wait kare, aur partner free hote hi mil jaaye.
7. **Notifications** har status change pe (Observer).
8. **Concurrency**: limited stock kabhi oversell na ho; ek partner do orders pe kabhi assign na ho.

### Good-to-haves

- Ratings, ETA, live tracking.
- Restaurant open/close timings.
- Partner batching (ek partner do nearby orders).
- Payments aur refunds.

## Clarifying questions

- **Cart ka "dusre restaurant" wala case: reject ya replace?** Reject with a clear message ("clear it to order from X"). Swiggy jaisi apps UI pe poochti hain "replace cart?", jo client ka kaam hai; backend ka rule bas itna ki ek cart = ek restaurant.
- **Stock kab ghate: cart mein add pe ya order place pe?** Order place pe. Cart mein add karne pe stock lock karna (bina order ke) logon ko "ghost holds" dene jaisa hai. Isliye do customers ke cart mein aakhri biryani ho sakti hai; jo pehle place kare, usko milegi.
- **Coupon validation kab?** Quote pe bhi aur place pe bhi (dobara), kyunki beech mein cart badal sakta hai. Invalid coupon pe order fail, chupke se ignore nahi.
- **Tax kis amount pe?** Discount ke baad wale food amount pe, 5% (assumption; real GST rules category aur restaurant type pe depend karte hain, aur delivery fee pe alag tax hota hai, jo hum scope se bahar rakh rahe hain).
- **Delivery fee kis pe based?** Items total (discount se pehle) pe: Rs 500 ya zyada pe free, warna Rs 40. Policy interface ke peeche, distance based bhi ho sakti hai.
- **Partner kab assign ho?** Restaurant ke accept karne pe. PLACED pe assign karna partner ka time barbaad karta hai agar restaurant reject kar de.
- **Koi partner free nahi?** Order ACCEPTED rehta hai, ek waiting queue mein jaata hai (FIFO), aur jaise hi koi partner deliver karke free ho, queue ka pehla order usko milta hai.
- **Cancel kaun kar sakta hai aur kab tak?** Customer, PREPARING shuru hone se pehle. Refund ka message jaata hai (payment out of scope).
- **Money?** `long` paise ka `Money` record. Percent calculations `Math.round` se ek jagah.
- **Time-based kuch?** Must-haves mein nahi (restaurant timings good-to-have hai; usme clock inject karenge).

```text
ASSUMPTIONS
1. Single JVM, in-memory. Location is (x, y) in km.
2. One cart per customer, items from one restaurant only (reject otherwise).
3. Stock is reserved at order placement (all-or-nothing) and returned on cancel.
4. Price = items - coupon + 5% tax on (items - coupon) + delivery fee (Rs 40 below Rs 500 of items, else free).
5. Order: PLACED -> ACCEPTED -> PREPARING -> PICKED_UP -> DELIVERED; cancel only from PLACED or ACCEPTED.
6. Partner assigned on ACCEPTED: nearest free partner to the restaurant; else FIFO waiting queue.
OUT OF SCOPE: payments, ETA, live tracking, ratings, restaurant timings.
```

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Money`, `Location` | Value objects | Paise arithmetic; distance |
| `OrderLine` | Value object | Item id, naam, qty, unit price **order ke waqt ka** (snapshot) |
| `PriceBreakup` | Value object | Items, discount, tax, delivery fee, total |
| `OrderStatus` | Enum with rules | Lifecycle + `canMoveTo` |
| `PartnerStatus` | Enum | AVAILABLE / BUSY |
| `MenuItem` | Entity | Id, naam, price |
| `Restaurant` | Entity (aggregate) | Menu + stock; `reserve`/`release` atomically |
| `Customer`, `Cart` | Entities | Cart mein single-restaurant rule |
| `Order` | Entity | Lines, price, status, partner; transitions validate karta hai |
| `Partner` | Entity | Location, CAS status |
| `Coupon` (`FlatCoupon`, `PercentCoupon`) | Strategy | Discount ka rule |
| `DeliveryFeePolicy` (`FreeAboveThreshold`) | Strategy | Delivery fee ka rule |
| `PricingService` | Service | Breakup banana |
| `AssignmentStrategy` (`NearestPartnerStrategy`) | Strategy | Partners rank karna |
| `OrderListener` + 3 notifiers, `Outbox` | Observer | Customer/restaurant/partner ko messages |
| `OrderService` | Service | Orchestration, partner claim, waiting queue, events |

```mermaid
classDiagram
    class Coupon
    <<interface>> Coupon
    class AssignmentStrategy
    <<interface>> AssignmentStrategy
    class OrderListener
    <<interface>> OrderListener
    OrderService --> PricingService
    OrderService --> AssignmentStrategy
    OrderService --> OrderListener : notifies
    PricingService --> Coupon
    PricingService --> DeliveryFeePolicy
    Customer *-- Cart
    Cart --> Restaurant
    Restaurant *-- MenuItem
    Order --> Restaurant
    Order --> Customer
    Order *-- OrderLine
    Order --> Partner
    OrderListener <|.. CustomerNotifier
    OrderListener <|.. PartnerNotifier
```

Ek modelling point jo interviewer pakadta hai: **`OrderLine` price ka snapshot rakhta hai**, `MenuItem` ka reference nahi. Kal restaurant ne biryani 280 se 300 kar di, toh kal ke order ki bill nahi badalni chahiye. Order history immutable data pe chalti hai.

## Design decisions and patterns

### Single-restaurant rule `Cart` mein

Rule ka data (cart ka current restaurant) `Cart` ke paas hai, toh rule bhi `Cart.add` mein (Information Expert, [lld-01](#/topic/lld-01)). Service mein `if (cart.restaurant != r)` likhte toh koi aur caller (jaise "reorder" feature) cart ko seedha bhar ke rule tod sakta tha. Cart khaali hote hi (`clear`) restaurant bhi null, toh agla order kahin se bhi.

### Pricing: do Strategies aur ek orchestrator

- **`Coupon`** interface: `discount(itemsTotal)`, jo applicable na ho toh `CouponException` phenkta hai. `FlatCoupon` (Rs 100 off, min order Rs 499) aur `PercentCoupon` (20% off, max Rs 120). Dono records hain kyunki immutable config hain. Naya coupon type ("buy 1 get 1", "first order") = nayi class.
- **`DeliveryFeePolicy`**: aaj threshold wala. Kal distance-based, rain surge, ya subscription member ke liye zero.
- **`PricingService`** dono ko jodta hai aur order fix rakhta hai: items → discount → taxable → tax → fee → total. Ye order business decision hai (tax discount ke baad), isliye ek jagah.

Strategy kyun, `switch (couponType)` kyun nahi? Coupons marketing team har hafte naye banati hai. Har naye type pe `PricingService` kholna Open/Closed todta hai ([lld-02](#/topic/lld-02)), aur galti se purane coupon ka logic toot sakta hai.

::: tip
Coupon ko `PricingService` ke andar validate karo, order place ke waqt **dobara**. Quote ke baad customer ne cart se item hata ke total Rs 499 se neeche kar diya, toh FLAT100 ab valid nahi. Demo mein Ravi ka Rs 160 ka order FLAT100 pe reject hota hai.
:::

### Order lifecycle: enum + transition table

Order ke 6 states hain, par har state mein operations ka behaviour alag nahi, sirf "agla kaunsa state legal hai". Isliye `OrderStatus.canMoveTo` mein ek `switch` aur `Order.moveTo` mein check. Ek extra guard: PICKED_UP tabhi jab partner assigned ho.

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED : restaurant accepts
    PLACED --> CANCELLED : customer cancels
    ACCEPTED --> PREPARING
    ACCEPTED --> CANCELLED : customer cancels
    PREPARING --> PICKED_UP : partner picks up
    PICKED_UP --> DELIVERED
    DELIVERED --> [*]
    CANCELLED --> [*]
```

Restaurant reject karna chahe toh? `PLACED → CANCELLED` already legal hai; sirf ek `reason` field chahiye. State classes ([lld-09](#/topic/lld-09)) tab lo jab states ka behaviour diverge ho, jaise PREPARING mein cancel allowed ho par fee ke saath, aur har state ka apna timeout ho ("restaurant ne 5 minute mein accept nahi kiya toh auto-cancel").

### Observer: notifications service se bahar

`OrderService` ko nahi pata SMS, push ya restaurant tablet kya hai. Wo bas har transition ke baad `listener.onStatusChange(order, status)` call karta hai. Teen listeners: `CustomerNotifier` (har status), `RestaurantNotifier` (naya order, cancel), `PartnerNotifier` (assignment). Naya channel (WhatsApp, analytics) = naya listener, `subscribe` ki ek line.

`OrderListener` ke dono methods `default` (khaali) hain, toh har listener sirf wahi implement karta hai jo use chahiye. Listeners `CopyOnWriteArrayList` mein hain: subscribe kabhi kabhi, notify har event pe, aur iteration ke beech koi subscribe kare toh `ConcurrentModificationException` nahi.

Demo mein notifiers ek `Outbox` mein likhte hain (asli SMS gateway ki jagah), aur `main` ek order ke messages print karta hai. Service khud kuch print nahi karta.

### Partner assignment: Strategy rank kare, service claim kare

Cab booking ([lld-m14](#/topic/lld-m14)) jaisa split: `AssignmentStrategy` free partners ko rank karti hai (restaurant se distance), aur `OrderService.tryAssign` order mein `partner.tryClaim()` (CAS) karta hai. Strategy pure rehti hai; claim ka concurrency logic ek jagah. Kal "least deliveries today" (fairness) ya "already is restaurant ke paas, batching" strategy aayi, toh service nahi badlega.

### Jo jaan-boojh ke nahi kiya

- **Restaurant ka alag `Menu` class + `Inventory` service**: chhote problem mein `Restaurant` hi menu aur stock rakhta hai, kyunki stock ka lock restaurant pe hai. Bade system mein inventory alag service hogi.
- **Builder for Order**: constructor mein 5 fields hain, sab required. Builder ka faayda nahi ([lld-06](#/topic/lld-06)).
- **Async notifications**: demo deterministic rakhne ke liye sync. Extension mein executor.

## Java code

Ek file mein sab kuch. Round mein `cart/`, `pricing/`, `order/`, `delivery/`, `notify/` packages.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== exceptions ==========
class FoodException extends RuntimeException {
    FoodException(String message) { super(message); }
}

class OutOfStockException extends FoodException {
    OutOfStockException(String item, int left, int asked) { super(item + " out of stock (left " + left + ", asked " + asked + ")"); }
}

class CouponException extends FoodException {
    CouponException(String message) { super(message); }
}

// ========== value objects and enums ==========
record Location(double x, double y) {
    double distanceTo(Location o) { return Math.hypot(x - o.x, y - o.y); }
}

record Money(long paise) {
    static final Money ZERO = new Money(0);
    static Money rupees(long r) { return new Money(r * 100); }
    Money plus(Money o) { return new Money(paise + o.paise); }
    Money minus(Money o) { return new Money(paise - o.paise); }
    Money times(long n) { return new Money(paise * n); }
    Money percent(int p) { return new Money(Math.round(paise * p / 100.0)); }
    Money min(Money o) { return paise <= o.paise ? this : o; }
    boolean lessThan(Money o) { return paise < o.paise; }
    @Override public String toString() { return String.format("Rs %d.%02d", paise / 100, paise % 100); }
}

record OrderLine(String itemId, String name, int qty, Money unitPrice) {
    Money total() { return unitPrice.times(qty); }
}

record PriceBreakup(Money items, Money discount, Money tax, Money deliveryFee, Money total) {
    @Override public String toString() {
        return "items " + items + ", discount -" + discount + ", tax " + tax + ", delivery " + deliveryFee + " = " + total;
    }
}

enum PartnerStatus { AVAILABLE, BUSY }

enum OrderStatus {
    PLACED, ACCEPTED, PREPARING, PICKED_UP, DELIVERED, CANCELLED;

    boolean canMoveTo(OrderStatus next) {
        return switch (this) {
            case PLACED -> next == ACCEPTED || next == CANCELLED;
            case ACCEPTED -> next == PREPARING || next == CANCELLED;
            case PREPARING -> next == PICKED_UP;
            case PICKED_UP -> next == DELIVERED;
            case DELIVERED, CANCELLED -> false;
        };
    }
}

// ========== restaurant side ==========
final class MenuItem {
    private final String id;
    private final String name;
    private final Money price;

    MenuItem(String id, String name, Money price) { this.id = id; this.name = name; this.price = price; }
    String id() { return id; }
    String name() { return name; }
    Money price() { return price; }
}

final class Restaurant {
    private final String id;
    private final String name;
    private final Location location;
    private final Map<String, MenuItem> menu = new LinkedHashMap<>();
    private final Map<String, Integer> stock = new HashMap<>();        // guarded by this

    Restaurant(String id, String name, Location location) { this.id = id; this.name = name; this.location = location; }

    synchronized void addItem(MenuItem item, int qty) {
        menu.put(item.id(), item);
        stock.put(item.id(), qty);
    }

    synchronized MenuItem item(String itemId) {
        MenuItem m = menu.get(itemId);
        if (m == null) throw new FoodException(name + " has no item " + itemId);
        return m;
    }

    // All-or-nothing under one lock per restaurant: check every line, then deduct every line.
    synchronized void reserve(List<OrderLine> lines) {
        for (OrderLine l : lines) {
            int left = stock.getOrDefault(l.itemId(), 0);
            if (left < l.qty()) throw new OutOfStockException(l.name(), left, l.qty());
        }
        for (OrderLine l : lines) stock.merge(l.itemId(), -l.qty(), Integer::sum);
    }

    synchronized void release(List<OrderLine> lines) {
        for (OrderLine l : lines) stock.merge(l.itemId(), l.qty(), Integer::sum);
    }

    synchronized int stockOf(String itemId) { return stock.getOrDefault(itemId, 0); }
    String id() { return id; }
    String name() { return name; }
    Location location() { return location; }
}

// ========== customer side ==========
final class Customer {
    private final String id;
    private final String name;
    private final Cart cart = new Cart();

    Customer(String id, String name) { this.id = id; this.name = name; }
    String id() { return id; }
    String name() { return name; }
    Cart cart() { return cart; }
}

final class Cart {                                                      // single-restaurant rule lives here
    private Restaurant restaurant;                                      // guarded by this
    private final Map<String, Integer> qtyByItem = new LinkedHashMap<>();

    synchronized void add(Restaurant r, String itemId, int qty) {
        if (qty <= 0) throw new IllegalArgumentException("qty must be positive");
        r.item(itemId);                                                 // validates the item exists
        if (restaurant != null && !restaurant.id().equals(r.id()))
            throw new FoodException("cart has items from " + restaurant.name() + "; clear it to order from " + r.name());
        restaurant = r;
        qtyByItem.merge(itemId, qty, Integer::sum);
    }

    synchronized List<OrderLine> lines() {
        List<OrderLine> out = new ArrayList<>();
        qtyByItem.forEach((id, q) -> {
            MenuItem m = restaurant.item(id);
            out.add(new OrderLine(id, m.name(), q, m.price()));
        });
        return out;
    }

    synchronized Restaurant restaurant() { return restaurant; }
    synchronized boolean isEmpty() { return qtyByItem.isEmpty(); }

    synchronized void clear() {
        qtyByItem.clear();
        restaurant = null;
    }
}

// ========== pricing: coupon strategy + delivery fee policy ==========
interface Coupon {
    String code();
    Money discount(Money itemsTotal);                                   // throws CouponException if not applicable
}

record FlatCoupon(String code, Money off, Money minOrder) implements Coupon {
    public Money discount(Money items) {
        if (items.lessThan(minOrder)) throw new CouponException("coupon " + code + " needs a minimum order of " + minOrder);
        return off.min(items);
    }
}

record PercentCoupon(String code, int percent, Money cap) implements Coupon {
    public Money discount(Money items) { return items.percent(percent).min(cap); }
}

interface DeliveryFeePolicy { Money fee(Money itemsTotal, double km); }

record FreeAboveThreshold(Money threshold, Money fee) implements DeliveryFeePolicy {
    public Money fee(Money items, double km) { return items.lessThan(threshold) ? fee : Money.ZERO; }
}

final class PricingService {
    private final Map<String, Coupon> coupons = new ConcurrentHashMap<>();
    private final DeliveryFeePolicy deliveryFee;
    private final int taxPercent;

    PricingService(DeliveryFeePolicy deliveryFee, int taxPercent) { this.deliveryFee = deliveryFee; this.taxPercent = taxPercent; }

    void addCoupon(Coupon c) { coupons.put(c.code(), c); }

    PriceBreakup price(List<OrderLine> lines, String couponCode, double km) {
        Money items = lines.stream().map(OrderLine::total).reduce(Money.ZERO, Money::plus);
        Money discount = Money.ZERO;
        if (couponCode != null) {
            Coupon c = coupons.get(couponCode);
            if (c == null) throw new CouponException("unknown coupon " + couponCode);
            discount = c.discount(items);
        }
        Money taxable = items.minus(discount);
        Money tax = taxable.percent(taxPercent);
        Money fee = deliveryFee.fee(items, km);
        return new PriceBreakup(items, discount, tax, fee, taxable.plus(tax).plus(fee));
    }
}

// ========== delivery partners ==========
final class Partner {
    private final String id;
    private final String name;
    private volatile Location location;
    private final AtomicReference<PartnerStatus> status = new AtomicReference<>(PartnerStatus.AVAILABLE);

    Partner(String id, String name, Location location) { this.id = id; this.name = name; this.location = location; }

    boolean tryClaim() { return status.compareAndSet(PartnerStatus.AVAILABLE, PartnerStatus.BUSY); }
    void release() { status.set(PartnerStatus.AVAILABLE); }
    String id() { return id; }
    String name() { return name; }
    Location location() { return location; }
    PartnerStatus status() { return status.get(); }
}

interface AssignmentStrategy { List<Partner> rank(Collection<Partner> partners, Restaurant pickup); }

final class NearestPartnerStrategy implements AssignmentStrategy {
    public List<Partner> rank(Collection<Partner> partners, Restaurant pickup) {
        return partners.stream()
                .filter(p -> p.status() == PartnerStatus.AVAILABLE)
                .sorted(Comparator.comparingDouble((Partner p) -> p.location().distanceTo(pickup.location()))
                        .thenComparing(Partner::id))
                .toList();
    }
}

// ========== order ==========
final class Order {
    private final String id;
    private final Customer customer;
    private final Restaurant restaurant;
    private final List<OrderLine> lines;
    private final PriceBreakup price;
    private OrderStatus status = OrderStatus.PLACED;                    // guarded by this
    private Partner partner;                                            // guarded by this

    Order(String id, Customer customer, Restaurant restaurant, List<OrderLine> lines, PriceBreakup price) {
        this.id = id;
        this.customer = customer;
        this.restaurant = restaurant;
        this.lines = List.copyOf(lines);
        this.price = price;
    }

    synchronized OrderStatus moveTo(OrderStatus next) {
        if (!status.canMoveTo(next)) throw new IllegalStateException("order " + id + " cannot go from " + status + " to " + next);
        if (next == OrderStatus.PICKED_UP && partner == null) throw new IllegalStateException("order " + id + " has no partner yet");
        OrderStatus prev = status;
        status = next;
        return prev;
    }

    synchronized boolean assign(Partner p) {                            // false if the order was cancelled meanwhile
        if (status != OrderStatus.ACCEPTED && status != OrderStatus.PREPARING) return false;
        partner = p;
        return true;
    }

    synchronized OrderStatus status() { return status; }
    synchronized Partner partner() { return partner; }
    String id() { return id; }
    Customer customer() { return customer; }
    Restaurant restaurant() { return restaurant; }
    List<OrderLine> lines() { return lines; }
    PriceBreakup price() { return price; }
}

// ========== notifications: Observer ==========
interface OrderListener {
    default void onStatusChange(Order order, OrderStatus status) { }
    default void onPartnerAssigned(Order order, Partner partner) { }
}

final class Outbox {                                                    // stands in for SMS / push gateways
    private final List<String> sent = Collections.synchronizedList(new ArrayList<>());
    void send(String to, String text) { sent.add(to + ": " + text); }
    List<String> about(String orderId) {
        synchronized (sent) { return sent.stream().filter(s -> s.contains(orderId + " ") || s.endsWith(orderId)).toList(); }
    }
}

record CustomerNotifier(Outbox outbox) implements OrderListener {
    public void onStatusChange(Order o, OrderStatus s) {
        String who = o.customer().name();
        switch (s) {
            case PLACED -> outbox.send(who, "order " + o.id() + " placed, total " + o.price().total());
            case ACCEPTED -> outbox.send(who, o.id() + " accepted by " + o.restaurant().name());
            case PREPARING -> outbox.send(who, o.id() + " is being prepared");
            case PICKED_UP -> outbox.send(who, o.id() + " picked up by " + o.partner().name());
            case DELIVERED -> outbox.send(who, o.id() + " delivered");
            case CANCELLED -> outbox.send(who, o.id() + " cancelled, refund " + o.price().total());
        }
    }
}

record RestaurantNotifier(Outbox outbox) implements OrderListener {
    public void onStatusChange(Order o, OrderStatus s) {
        if (s == OrderStatus.PLACED) outbox.send(o.restaurant().name(), "new order " + o.id() + " " + summary(o));
        if (s == OrderStatus.CANCELLED) outbox.send(o.restaurant().name(), "order " + o.id() + " cancelled");
    }

    private static String summary(Order o) {
        return o.lines().stream().map(l -> l.qty() + " x " + l.name()).toList().toString();
    }
}

record PartnerNotifier(Outbox outbox) implements OrderListener {
    public void onPartnerAssigned(Order o, Partner p) { outbox.send(p.name(), "pick up " + o.id() + " from " + o.restaurant().name()); }
}

// ========== service ==========
final class OrderService {
    private final Map<String, Customer> customers = new ConcurrentHashMap<>();
    private final Map<String, Restaurant> restaurants = new ConcurrentHashMap<>();
    private final Map<String, Partner> partners = new ConcurrentHashMap<>();
    private final Map<String, Order> orders = new ConcurrentHashMap<>();
    private final Deque<Order> waitingForPartner = new ConcurrentLinkedDeque<>();
    private final List<OrderListener> listeners = new CopyOnWriteArrayList<>();
    private final AtomicLong orderSeq = new AtomicLong();
    private final PricingService pricing;
    private final AssignmentStrategy assignment;

    OrderService(PricingService pricing, AssignmentStrategy assignment) { this.pricing = pricing; this.assignment = assignment; }

    void subscribe(OrderListener l) { listeners.add(l); }
    void addCustomer(Customer c) { customers.put(c.id(), c); }
    void addRestaurant(Restaurant r) { restaurants.put(r.id(), r); }
    void addPartner(Partner p) { partners.put(p.id(), p); }

    void addToCart(String customerId, String restaurantId, String itemId, int qty) {
        customer(customerId).cart().add(restaurant(restaurantId), itemId, qty);
    }

    PriceBreakup quote(String customerId, String coupon) {
        Cart cart = customer(customerId).cart();
        if (cart.isEmpty()) throw new FoodException("cart is empty");
        return pricing.price(cart.lines(), coupon, 0);
    }

    Order placeOrder(String customerId, String coupon) {
        Customer c = customer(customerId);
        Cart cart = c.cart();
        if (cart.isEmpty()) throw new FoodException("cart is empty");
        List<OrderLine> lines = cart.lines();
        Restaurant r = cart.restaurant();
        PriceBreakup price = pricing.price(lines, coupon, 0);           // validate the coupon before touching stock
        r.reserve(lines);                                               // all-or-nothing stock reservation
        Order o = new Order("O" + orderSeq.incrementAndGet(), c, r, lines, price);
        orders.put(o.id(), o);
        cart.clear();
        publishStatus(o, OrderStatus.PLACED);
        return o;
    }

    void accept(String orderId) {
        Order o = transition(orderId, OrderStatus.ACCEPTED);
        if (!tryAssign(o)) {
            waitingForPartner.addLast(o);
            drainWaiting();                                             // a partner may have freed up meanwhile
        }
    }

    void startPreparing(String orderId) { transition(orderId, OrderStatus.PREPARING); }
    void pickUp(String orderId) { transition(orderId, OrderStatus.PICKED_UP); }

    void deliver(String orderId) {
        Order o = transition(orderId, OrderStatus.DELIVERED);
        o.partner().release();
        drainWaiting();
    }

    void cancel(String orderId) {
        Order o = transition(orderId, OrderStatus.CANCELLED);
        o.restaurant().release(o.lines());
        Partner p = o.partner();
        if (p != null) {
            p.release();
            drainWaiting();
        }
    }

    private Order transition(String orderId, OrderStatus next) {
        Order o = order(orderId);
        o.moveTo(next);                                                 // validated under the order's lock
        publishStatus(o, next);                                         // listeners run outside any lock
        return o;
    }

    private boolean tryAssign(Order o) {
        for (Partner p : assignment.rank(partners.values(), o.restaurant())) {
            if (!p.tryClaim()) continue;                                // lost the race, try the next partner
            if (!o.assign(p)) {                                         // order got cancelled: give the partner back
                p.release();
                return true;
            }
            for (OrderListener l : listeners) l.onPartnerAssigned(o, p);
            return true;
        }
        return false;
    }

    private void drainWaiting() {
        Order o;
        while ((o = waitingForPartner.pollFirst()) != null) {
            if (!tryAssign(o)) {
                waitingForPartner.addFirst(o);                          // still nobody free; keep its place
                return;
            }
        }
    }

    private void publishStatus(Order o, OrderStatus s) { for (OrderListener l : listeners) l.onStatusChange(o, s); }

    int waitingCount() { return waitingForPartner.size(); }
    Order order(String id) { return Optional.ofNullable(orders.get(id)).orElseThrow(() -> new FoodException("no order " + id)); }
    Customer customer(String id) { return Optional.ofNullable(customers.get(id)).orElseThrow(() -> new FoodException("no customer " + id)); }
    Restaurant restaurant(String id) { return Optional.ofNullable(restaurants.get(id)).orElseThrow(() -> new FoodException("no restaurant " + id)); }
}

// ========== driver ==========
public class Main {
    static PricingService pricing() {
        PricingService p = new PricingService(new FreeAboveThreshold(Money.rupees(500), Money.rupees(40)), 5);
        p.addCoupon(new FlatCoupon("FLAT100", Money.rupees(100), Money.rupees(499)));
        p.addCoupon(new PercentCoupon("SAVE20", 20, Money.rupees(120)));
        return p;
    }

    public static void main(String[] args) throws Exception {
        Outbox outbox = new Outbox();
        OrderService app = new OrderService(pricing(), new NearestPartnerStrategy());
        app.subscribe(new CustomerNotifier(outbox));
        app.subscribe(new RestaurantNotifier(outbox));
        app.subscribe(new PartnerNotifier(outbox));

        Restaurant biryani = new Restaurant("R1", "Biryani House", new Location(0, 0));
        biryani.addItem(new MenuItem("B1", "Chicken Biryani", Money.rupees(280)), 5);
        biryani.addItem(new MenuItem("B2", "Paneer Tikka", Money.rupees(220)), 10);
        biryani.addItem(new MenuItem("B3", "Gulab Jamun", Money.rupees(60)), 20);
        Restaurant dosa = new Restaurant("R2", "Dosa Point", new Location(3, 0));
        dosa.addItem(new MenuItem("D1", "Masala Dosa", Money.rupees(120)), 10);
        dosa.addItem(new MenuItem("D2", "Filter Coffee", Money.rupees(40)), 30);
        app.addRestaurant(biryani);
        app.addRestaurant(dosa);
        for (String[] c : new String[][]{{"C1", "Asha"}, {"C2", "Ravi"}, {"C3", "Meera"}, {"C4", "Karan"}})
            app.addCustomer(new Customer(c[0], c[1]));
        app.addPartner(new Partner("P1", "Raju", new Location(1, 0)));
        app.addPartner(new Partner("P2", "Sunil", new Location(5, 5)));

        System.out.println("-- cart: single-restaurant rule");
        app.addToCart("C1", "R1", "B1", 2);
        app.addToCart("C1", "R1", "B3", 1);
        attempt(() -> app.addToCart("C1", "R2", "D1", 1));

        System.out.println("-- pricing with coupons");
        System.out.println("SAVE20 : " + app.quote("C1", "SAVE20"));
        System.out.println("FLAT100: " + app.quote("C1", "FLAT100"));
        attempt(() -> app.quote("C1", "FREEFOOD"));

        System.out.println("-- asha places and tracks O1");
        Order o1 = app.placeOrder("C1", "SAVE20");
        System.out.println(o1.id() + " " + o1.status() + ", biryani stock now " + biryani.stockOf("B1"));
        app.accept(o1.id());
        System.out.println(o1.id() + " partner: " + o1.partner().name());

        System.out.println("-- ravi: small order pays delivery, FLAT100 not allowed");
        app.addToCart("C2", "R2", "D1", 1);
        app.addToCart("C2", "R2", "D2", 1);
        attempt(() -> app.placeOrder("C2", "FLAT100"));
        Order o2 = app.placeOrder("C2", null);
        System.out.println(o2.id() + ": " + o2.price());
        app.accept(o2.id());
        System.out.println(o2.id() + " partner: " + o2.partner().name());

        System.out.println("-- meera: no partner free, order waits");
        app.addToCart("C3", "R1", "B2", 1);
        Order o3 = app.placeOrder("C3", null);
        app.accept(o3.id());
        System.out.println(o3.id() + " partner: " + (o3.partner() == null ? "none" : o3.partner().name())
                + ", waiting orders: " + app.waitingCount());

        System.out.println("-- O1 delivered, Raju is free and picks up O3");
        app.startPreparing(o1.id());
        attempt(() -> app.deliver(o1.id()));
        app.pickUp(o1.id());
        app.deliver(o1.id());
        System.out.println(o3.id() + " partner: " + o3.partner().name() + ", waiting orders: " + app.waitingCount());

        System.out.println("-- cancel returns stock; late cancel is rejected");
        app.addToCart("C4", "R1", "B1", 2);
        Order o4 = app.placeOrder("C4", null);
        System.out.println("biryani stock after O4: " + biryani.stockOf("B1"));
        app.cancel(o4.id());
        System.out.println("biryani stock after cancel: " + biryani.stockOf("B1"));
        app.startPreparing(o2.id());
        app.pickUp(o2.id());
        attempt(() -> app.cancel(o2.id()));

        System.out.println("-- notifications for O1");
        outbox.about("O1").forEach(System.out::println);

        System.out.println("-- concurrency: 12 customers, 5 biryanis, 3 partners");
        OrderService rush = new OrderService(pricing(), new NearestPartnerStrategy());
        Restaurant hot = new Restaurant("R9", "Midnight Biryani", new Location(0, 0));
        hot.addItem(new MenuItem("X1", "Mutton Biryani", Money.rupees(350)), 5);
        rush.addRestaurant(hot);
        for (int i = 1; i <= 3; i++) rush.addPartner(new Partner("Q" + i, "Rider" + i, new Location(i, 0)));
        for (int i = 1; i <= 12; i++) {
            rush.addCustomer(new Customer("U" + i, "User" + i));
            rush.addToCart("U" + i, "R9", "X1", 1);
        }
        Queue<Order> placed = new ConcurrentLinkedQueue<>();
        AtomicInteger soldOut = new AtomicInteger();
        runTogether(12, i -> {
            try {
                placed.add(rush.placeOrder("U" + (i + 1), null));
            } catch (OutOfStockException e) {
                soldOut.incrementAndGet();
            }
        });
        System.out.println("orders placed: " + placed.size() + ", sold out: " + soldOut.get() + ", stock left: " + hot.stockOf("X1"));
        List<Order> toAccept = List.copyOf(placed);
        runTogether(toAccept.size(), i -> rush.accept(toAccept.get(i).id()));
        long assigned = toAccept.stream().filter(o -> o.partner() != null).count();
        long distinct = toAccept.stream().filter(o -> o.partner() != null).map(o -> o.partner().id()).distinct().count();
        System.out.println("assigned: " + assigned + ", distinct partners: " + distinct + ", waiting: " + rush.waitingCount());
    }

    interface Task { void run(int i) throws Exception; }

    static void runTogether(int n, Task task) throws Exception {
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
            for (int i = 0; i < n; i++) {
                int idx = i;
                pool.submit(() -> {
                    go.await();
                    task.run(idx);
                    return null;
                });
            }
            go.countDown();
        }
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (FoodException | IllegalStateException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- cart: single-restaurant rule
rejected: cart has items from Biryani House; clear it to order from Dosa Point
-- pricing with coupons
SAVE20 : items Rs 620.00, discount -Rs 120.00, tax Rs 25.00, delivery Rs 0.00 = Rs 525.00
FLAT100: items Rs 620.00, discount -Rs 100.00, tax Rs 26.00, delivery Rs 0.00 = Rs 546.00
rejected: unknown coupon FREEFOOD
-- asha places and tracks O1
O1 PLACED, biryani stock now 3
O1 partner: Raju
-- ravi: small order pays delivery, FLAT100 not allowed
rejected: coupon FLAT100 needs a minimum order of Rs 499.00
O2: items Rs 160.00, discount -Rs 0.00, tax Rs 8.00, delivery Rs 40.00 = Rs 208.00
O2 partner: Sunil
-- meera: no partner free, order waits
O3 partner: none, waiting orders: 1
-- O1 delivered, Raju is free and picks up O3
rejected: order O1 cannot go from PREPARING to DELIVERED
O3 partner: Raju, waiting orders: 0
-- cancel returns stock; late cancel is rejected
biryani stock after O4: 1
biryani stock after cancel: 3
rejected: order O2 cannot go from PICKED_UP to CANCELLED
-- notifications for O1
Asha: order O1 placed, total Rs 525.00
Biryani House: new order O1 [2 x Chicken Biryani, 1 x Gulab Jamun]
Asha: O1 accepted by Biryani House
Raju: pick up O1 from Biryani House
Asha: O1 is being prepared
Asha: O1 picked up by Raju
Asha: O1 delivered
-- concurrency: 12 customers, 5 biryanis, 3 partners
orders placed: 5, sold out: 7, stock left: 0
assigned: 3, distinct partners: 3, waiting: 2
```

## Walkthrough

### Cart se order tak

Asha ki journey:

1. `addToCart(C1, R1, B1, 2)` → `Cart.add`: item exist karta hai, cart khaali hai, restaurant R1 set. Phir Gulab Jamun, same restaurant. Phir Dosa Point ka item → reject: "cart has items from Biryani House".
2. `quote(C1, "SAVE20")`: items 2 × 280 + 60 = 620. SAVE20 = 20% of 620 = 124, cap 120 → discount 120. Taxable 500, tax 5% = 25. Items 620 ≥ 500 → delivery free. Total **525**. FLAT100 pe: discount 100, taxable 520, tax 26, total 546. Customer dono compare kar sakta hai.
3. `placeOrder(C1, "SAVE20")`:
   - Cart ki lines (`OrderLine` snapshot with current price).
   - Pricing dobara (coupon re-validate) **stock touch karne se pehle**. Coupon fail ho toh stock pe koi asar nahi.
   - `restaurant.reserve(lines)`: restaurant ke lock mein pehle saari lines check, phir saari deduct. Biryani 5 → 3.
   - `Order` bana (PLACED), map mein, cart clear, `PLACED` event: customer ko "placed", restaurant ko "new order".
4. `accept(O1)`: transition ACCEPTED, event, phir `tryAssign`: partners rank (Raju 1 km, Sunil ~7 km), Raju pe `tryClaim` pass, `order.assign(Raju)`, `PartnerNotifier` ko event.

### Waiting queue

Ravi ka O2 accept hua toh Raju busy hai, Sunil mila. Meera ka O3 accept hua toh dono busy: `tryAssign` false, O3 `waitingForPartner` queue ke end mein, partner "none". Jab O1 deliver hua: `deliver` → transition DELIVERED → `Raju.release()` → `drainWaiting()`: queue se O3 nikla, Raju claim hua, O3 ko mil gaya. Demo: "O3 partner: Raju, waiting orders: 0".

Beech mein ek galat call bhi hai: O1 PREPARING mein tha aur `deliver` call hua → "cannot go from PREPARING to DELIVERED". Partner ko pehle pick up karna hoga.

### Cancel

Karan ne 2 biryani order ki (stock 3 → 1), phir cancel: transition CANCELLED (PLACED se legal), `restaurant.release(lines)` → stock wapas 3. Partner assign nahi tha toh kuch release nahi. Agar ACCEPTED pe cancel hota toh partner bhi release hota aur waiting queue drain hoti. O2 PICKED_UP ke baad cancel → reject.

### Classes kyun hain

- `Restaurant` stock ka maalik aur uska lock bhi, kyunki multi-item order ka all-or-nothing check ek restaurant ke items pe hai.
- `Order` apni transitions khud validate karta hai; service sirf "kya karna hai" bolta hai.
- `OrderService` orchestration aur cross-object kaam: claim partner, queue, events. Business rules (stock, transitions, cart rule, pricing) apni-apni classes mein.
- `PricingService` alag kyunki pricing ka quote order ke bina bhi chahiye (cart page pe).

## Concurrency

### Race 1: aakhri biryani pe 12 log

Midnight Biryani mein 5 plates, 12 customers ek saath order karte hain. Naive:

```java nocheck
if (stock.get(item) >= qty) {         // all 12 threads may see 5
    stock.put(item, stock.get(item) - qty);
}
```

Oversell. Aur multi-item order mein do steps aur: biryani mili, gulab jamun nahi, ab biryani wapas karo, beech mein kisi aur ne dekha ki biryani khatam hai.

**Hamara fix: per-restaurant lock** mein "pehle saari lines check, phir saari deduct" (`Restaurant.reserve`, `synchronized`). Do customers alag restaurants se order karein toh ek doosre ka wait nahi. Demo: **5 orders, 7 sold out, stock 0**, har run.

Alternatives:

| Approach | Kab |
|---|---|
| Per-restaurant lock (hamara) | Multi-item all-or-nothing, ek restaurant ke items |
| `AtomicInteger` per item + CAS decrement | Single-item orders; multi-item ke liye reserve-then-rollback chahiye |
| Per-item locks, sorted order mein lena | Bahut hot restaurant jahan items pe alag-alag contention ho; order sort na kiya toh deadlock ([mt-11](#/topic/mt-11)) |
| DB: `UPDATE stock SET qty = qty - ? WHERE item_id = ? AND qty >= ?` (transaction mein sab lines) | Multiple instances; rows affected se pata chalta hai mila ya nahi |
| Redis `DECRBY` + negative pe `INCRBY` wapas | Flash sales, bahut high QPS |

### Race 2: ek partner, do orders

Do restaurants ek saath accept karte hain, Raju dono ke liye nearest hai. `Partner.tryClaim()` = `compareAndSet(AVAILABLE, BUSY)`: sirf ek jeetta, doosra agla partner try karta hai, koi na mile toh queue. Demo: 5 orders ek saath accept, 3 partners → **3 assigned, 3 distinct partners, 2 waiting**.

### Race 3: "lost wakeup" waiting queue mein

Ye subtle hai aur interviewer impress hota hai agar tum khud bolo. Sequence:

1. Thread A (accept O7): koi partner free nahi, `tryAssign` false.
2. Thread B (deliver O3): Raju release, `drainWaiting()` → queue khaali, kuch nahi kiya.
3. Thread A: O7 ko queue mein daala.

Ab Raju free hai aur O7 wait kar raha hai, aur koi use jagayega nahi jab tak koi aur delivery na ho. Fix ek line ka hai: **queue mein daalne ke baad A khud ek baar `drainWaiting()` chalata hai**. Ab ya toh B ko O7 queue mein dikhega, ya A ko Raju free dikhega; dono miss nahi ho sakte, kyunki B ne release queue check se pehle kiya aur A ne enqueue drain se pehle. `accept` mein `waitingForPartner.addLast(o); drainWaiting();` yahi hai. (Ye wahi pattern hai jo `wait/notify` mein condition ko loop mein check karne ke peeche hai, [mt-02](#/topic/mt-02).)

`drainWaiting` mein jo order assign na ho, wo `addFirst` se wapas aage jaata hai, taaki FIFO fairness bani rahe.

### Race 4: cancel vs assignment

Order queue mein wait kar raha tha, customer ne cancel kiya, aur usi waqt ek partner free hua. `tryAssign` partner claim karta hai, phir `order.assign(p)`, jo order ke lock mein status check karta hai: CANCELLED hai toh `false`, aur service partner ko turant release kar deti hai. Partner kisi cancelled order pe atka nahi rehta.

### Race 5: listeners aur locks

Events **lock ke bahar** publish hote hain: `Order.moveTo` (synchronized) return hone ke baad `publishStatus`. Agar listener lock ke andar chalta aur SMS gateway 2 second leta, toh us order ka har operation 2 second rukta. Aur agar listener wapas service call kare (jaise auto-accept bot), toh lock ke andar se re-entry deadlock ya inconsistent state de sakti hai.

## Extensions the interviewer will ask for

### 1. "Naya coupon: first order pe 50% off, max Rs 150"

Coupon ko customer ka context chahiye. `Coupon.discount` ka signature `discount(Money items, CouponContext ctx)` banao, jahan `ctx` mein customer id aur past orders ki ginti ho. `FirstOrderCoupon` nayi class. `PricingService` ko context pass karna hai. Ek baat: "first order" check aur order place **atomically** hona chahiye, warna do parallel first orders dono discount le lenge; per-customer flag ko `putIfAbsent` se mark karo.

```java nocheck
record CouponContext(String customerId, int pastOrders) {}

record FirstOrderCoupon(String code, int percent, Money cap) implements Coupon {
    public Money discount(Money items, CouponContext ctx) {
        if (ctx.pastOrders() > 0) throw new CouponException(code + " is only for the first order");
        return items.percent(percent).min(cap);
    }
}
```

### 2. "Restaurant timings: band restaurant ka order nahi"

`Restaurant` mein `OpeningHours` value object (list of time ranges) aur service mein injected `Clock` ([lld-04](#/topic/lld-04)). `placeOrder` mein `if (!r.isOpenAt(clock.now())) throw ...`. Cart mein add pe bhi check, taaki customer ko pehle hi pata chale. Test: clock 23:59 pe open, 00:01 pe closed.

### 3. "Async notifications"

`OrderService` mein ek `ExecutorService`, aur `publishStatus` har listener call ko `executor.submit` kare. Ordering ka dhyan: ek order ke events order mein pahunchne chahiye ("delivered" "picked up" se pehle na aaye). Iske liye per-order single-threaded queue (orderId hash se ek fixed thread chuno), ya events pe sequence number aur client side ordering. Production mein ye Kafka topic, key = orderId, jo per-key ordering deta hai.

### 4. "Partner batching: ek partner ek restaurant se do orders"

`AssignmentStrategy` ko BUSY partners bhi dekhne padenge jo **usi restaurant** pe pick up ke liye ja rahe hain aur jinke paas capacity hai. Partner ka status binary se badal ke `capacity` (`AtomicInteger` slots, ya partner pe lock) ho jaata hai: claim = slot lena. `Order.partner` same rehta hai. Ye bada change hai, par entities wahi hain.

### 5. "Ratings aur ETA"

Ratings: DELIVERED ke baad `rateRestaurant`, `ratePartner`, ek baar per order (cab booking jaisa `markRated` flag). ETA: `EtaEstimator` interface (prep time + partner ka restaurant tak distance + restaurant se customer). Ye pura ML ka kaam hai production mein; LLD mein interface aur ek simple formula kaafi.

### 6. "Multiple instances pe chalana hai"

Stock: DB conditional update ya Redis. Partner claim: DB `UPDATE partner SET status='BUSY' WHERE id=? AND status='AVAILABLE'`, ya partners ko zone ke hisaab se shard karke har zone ka ek dispatcher (single writer). Waiting queue: in-memory deque ki jagah durable queue (Kafka/SQS) ya DB table `orders WHERE status='ACCEPTED' AND partner IS NULL` jisko dispatcher poll kare. Notifications: transactional outbox ([hld-d25](#/topic/hld-d25)). Service ki public API same rehti hai.

## Common mistakes

- **Single-restaurant rule service mein.** Rule `Cart` mein ho, jahan data hai; warna doosra caller bypass kar dega.
- **Cart mein add pe stock ghatana.** Abandoned carts stock kha jaate hain. Stock order place pe.
- **Multi-item order mein item-by-item check-and-deduct.** Teesre item pe fail hua toh pehle do ka rollback, aur beech mein doosre customers ne galat stock dekha. Ek lock mein saari check, phir saari deduct.
- **Order mein `MenuItem` ka reference.** Price badla toh purane orders ka bill badal gaya. `OrderLine` mein price snapshot.
- **Coupon sirf quote pe validate.** Cart badalne ke baad invalid coupon lag jaata hai. Place pe dobara.
- **Partner PLACED pe assign.** Restaurant reject kare toh partner ka trip bekaar. ACCEPTED pe assign.
- **Waiting queue ka lost wakeup.** Enqueue ke baad ek drain nahi, toh free partner aur waiting order dono baithe rehte hain.
- **Listeners lock ke andar.** Slow SMS gateway order operations ko rok deta hai. Lock chhod ke notify.
- **`double` for money, aur tax ki rounding har jagah alag.** `Money` record, rounding ek method mein.

## Quick recap

- Cart = single-restaurant rule (`Cart.add`); stock order place pe reserve, cancel pe release.
- Pricing: `Coupon` + `DeliveryFeePolicy` strategies, `PricingService` order fix karta hai: items → discount → tax (5% of discounted) → fee → total. Coupon place pe dobara validate.
- Order: enum + `canMoveTo`, cancel sirf PLACED/ACCEPTED se, PICKED_UP sirf partner ke saath.
- Notifications: Observer, `CopyOnWriteArrayList` listeners, lock ke bahar publish; har channel ek listener.
- Partner: strategy rank, service CAS claim; koi free nahi toh FIFO waiting queue; release pe drain, aur enqueue ke baad bhi drain (lost wakeup fix).
- Stock: per-restaurant lock mein all-or-nothing. Demo: 12 customers, 5 biryani → 5 orders, 7 sold out; 5 accepts, 3 partners → 3 assigned, 2 waiting.
- `OrderLine` price snapshot rakhta hai; order history menu ke badlav se nahi badalti.
- Scale pe: DB conditional updates, zone-wise dispatcher, durable queue, outbox ([hld-d25](#/topic/hld-d25)).

::: card
@q Cart ka single-restaurant rule kahan implement karoge aur kyun?
@a `Cart.add` mein, kyunki cart ka current restaurant uske paas hai (Information Expert). Service mein rakhte toh koi aur caller (reorder, API) cart seedha bhar ke rule tod sakta. Dusre restaurant ka item aaye toh clear message ke saath reject; "replace cart?" UI ka sawaal hai.
:::

::: card
@q Stock kab reserve karoge: cart mein add pe ya order place pe?
@a Order place pe. Cart mein add pe reserve karne se abandoned carts stock "kha" jaate hain aur asli customers ko sold out dikhta hai. Isliye do carts mein aakhri plate ho sakti hai; jo pehle place kare, usko milegi, doosre ko clear "out of stock".
:::

::: card
@q Multi-item order ka stock all-or-nothing kaise reserve kiya?
@a Restaurant ke lock (`synchronized reserve`) mein pehle saari lines check, koi kam ho toh exception aur kuch nahi badla; sab theek ho toh saari deduct. Lock per restaurant hai, toh alag restaurants ke orders parallel. Cancel pe `release` usi lock mein wapas jodta hai.
:::

::: card
@q Pricing ko kaise design kiya taaki naye coupons aasaani se aayein?
@a `Coupon` interface (`FlatCoupon` with min order, `PercentCoupon` with cap) aur `DeliveryFeePolicy` interface. `PricingService` sequence fix rakhta hai: items → discount → taxable → tax → delivery fee → total. Naya coupon type = nayi class, `PricingService` nahi khulta (Open/Closed).
:::

::: card
@q `OrderLine` mein `MenuItem` ka reference kyun nahi, price kyun copy kiya?
@a Order ek historical record hai. Restaurant ne kal price badla toh purane order ka bill nahi badalna chahiye. `OrderLine` order ke waqt ka naam, qty aur unit price snapshot karta hai; immutable record.
:::

::: card
@q Food delivery mein Observer kahan aur kaise lagaya?
@a `OrderService` har status change ke baad `OrderListener` ko call karta hai. `CustomerNotifier`, `RestaurantNotifier`, `PartnerNotifier` alag listeners; interface ke default khaali methods, toh har listener sirf zaroori event implement karta hai. Listeners `CopyOnWriteArrayList` mein, aur publish lock ke bahar, taaki slow gateway order ko na roke.
:::

::: card
@q Ek partner do orders pe assign na ho, ye kaise ensure kiya?
@a Partner ka status `AtomicReference`, claim `compareAndSet(AVAILABLE, BUSY)`. Strategy sirf rank karti hai; service order se claim try karta hai, fail pe agla. Claim ke baad order cancelled mila toh partner turant release.
:::

::: card
@q Koi partner free nahi hai toh order ka kya hota hai?
@a Order ACCEPTED rehta hai aur FIFO waiting queue mein jaata hai. Deliver ya cancel pe partner release hote hi `drainWaiting()` queue ka pehla order assign karta hai. Assign na ho sake toh order `addFirst` se wapas aage, taaki fairness bani rahe.
:::

::: card
@q Waiting queue mein "lost wakeup" kya hai aur fix kya hai?
@a Thread A ko koi partner nahi mila; enqueue karne se pehle thread B ne partner release karke khaali queue drain kar di; phir A ne order daala. Ab partner free aur order waiting, koi jagaane wala nahi. Fix: enqueue ke baad A khud ek baar drain chalaye. Ab ya B ko order dikhega ya A ko free partner.
:::

::: card
@q Order lifecycle ke liye State classes kyun nahi banayi?
@a Har state mein behaviour same hai, sirf legal next states alag: enum + `canMoveTo` ek jagah poori lifecycle dikhata hai. State classes tab jab behaviour diverge ho, jaise PREPARING mein fee ke saath cancel, ya "5 minute mein accept nahi hua toh auto-cancel" jaise per-state timeouts.
:::

::: card
@q Coupon ko place order pe dobara validate kyun karte ho?
@a Quote aur place ke beech cart badal sakta hai. Rs 620 pe FLAT100 valid tha, item hata ke Rs 450 ho gaya toh ab min order Rs 499 fail. Place pe dobara price banta hai, aur ye stock touch karne se pehle hota hai, taaki invalid coupon pe stock pe koi asar na ho.
:::

::: quiz
@q Items Rs 620, coupon SAVE20 (20% off, max Rs 120), tax 5% discount ke baad, delivery Rs 40 agar items Rs 500 se kam warna free. Total?
@options
- Rs 520
- Rs 525
- Rs 546
- Rs 565
@answer 2
@explain 20% of 620 = 124, cap 120. Taxable 500, tax 25. Items 620 ≥ 500 toh delivery free. 500 + 25 = 525.
:::

::: quiz
@q 12 customers ek saath ek-ek Mutton Biryani order karte hain, stock 5 hai, aur `Restaurant.reserve` synchronized hai (check all, then deduct all). Result?
@options
- 12 orders, stock -7
- Exactly 5 orders, 7 out of stock, stock 0
- Kabhi 5, kabhi 6 orders
- Sirf 1 order, baaki sab fail
@answer 2
@explain Restaurant ka lock check aur deduct ko ek atomic step banata hai. Pehle 5 lock holders stock ghataate hain, baaki 7 ko 0 dikhta hai. Ye har run same hai.
:::

::: quiz
@q Order lines ke liye `MenuItem` ka reference rakhne mein kya problem hai?
@options
- Memory zyada lagti hai
- Restaurant price badle toh purane orders ka bill bhi badal jaata hai
- `MenuItem` serialize nahi hota
- Koi problem nahi
@answer 2
@explain Order historical record hai. `OrderLine` order ke waqt ka price snapshot karta hai, taaki menu ke badlav purane bills pe asar na karein.
:::

::: quiz
@q Partner kis status pe assign karna sabse sahi hai?
@options
- Cart banne pe
- PLACED pe, turant
- Restaurant ke ACCEPT karne pe
- DELIVERED pe
@answer 3
@explain PLACED pe assign kiya aur restaurant ne reject kar diya toh partner ka trip aur time bekaar. Accept ke baad order pakka hai; tab partner ko bhejo (real apps prep time dekh ke thoda aur der se bhi bhejte hain).
:::

::: quiz
@q Thread A ko koi partner nahi mila. Usne order queue mein daala, par usi beech thread B ne partner release karke khaali queue drain kar di. Agar A enqueue ke baad drain na kare toh?
@options
- Order turant assign ho jaata hai
- Partner free hai aur order wait kar raha hai, jab tak koi aur delivery na ho: lost wakeup
- Deadlock
- `ConcurrentModificationException`
@answer 2
@explain B ne queue tab dekhi jab order usme tha hi nahi, aur A ne partner tab dekha jab wo busy tha. Enqueue ke baad ek drain dono mein se ek ko zaroor sahi state dikhata hai.
:::

::: quiz
@q Listeners (SMS, push) ko `Order` ke lock ke andar call karne mein kya dikkat hai?
@options
- Koi dikkat nahi, zyada safe hai
- Slow gateway us order ke saare operations rok deta hai, aur listener service ko wapas call kare toh deadlock ya inconsistent state ka risk
- Listeners ko order ka data nahi milega
- Compile error
@answer 2
@explain Lock mein sirf state change, phir lock chhodo aur notify karo. Listeners ka kaam (network calls) lock ke bahar, ya async executor pe.
:::

::: quiz
@q Ravi ka cart Rs 160 ka hai aur wo FLAT100 (min order Rs 499) lagata hai. Hamare design mein kya hoga?
@options
- Coupon chupke se ignore, order Rs 208 pe place
- `CouponException`, order place nahi hota, stock pe koi asar nahi
- Discount 100, total negative
- Order place hota hai, discount baad mein refund
@answer 2
@explain Coupon validation pricing mein hoti hai, jo stock reserve se pehle chalti hai. Invalid coupon pe clear error, aur kuch bhi badla nahi. Chupke se ignore karna customer ko surprise deta hai.
:::
