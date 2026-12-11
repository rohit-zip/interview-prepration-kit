# Live feature: Order Lifecycle

E-commerce, food delivery, quick commerce, B2B ordering: har jagah ek "order" hota hai jo kai haalaton se guzarta hai, aur har haalat mein alag cheezein allowed hoti hain. Isliye ye problem live rounds mein baar-baar aata hai. Pehli nazar mein sirf ek enum lagta hai, par har level pe ek naya trap hai: illegal transitions, "kaun cancel kar sakta hai aur kab", cancellation fee, discount ke saath partial refund jahan ek paisa idhar-udhar ho jaata hai, aur audit history jo baad mein state se match honi chahiye. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; `BigDecimal`, enum state machine aur injected `Clock` ki basics [mc-02](#/topic/mc-02) mein. State pattern ka theory wala version [lld-09](#/topic/lld-09) mein hai. Yahan hum ek hi design ko Level 1 se Level 4 tak badhte dekhenge.

## Problem

::: interview
"Ek order service banao. Order mein line items hote hain: sku, quantity, unit price. Order CREATED se shuru hota hai, phir PAID, PACKED, SHIPPED, DELIVERED. Galat transition aaye toh reject karo. Order ka total bhi chahiye."
:::

Bas itna. Jaan-boojh ke vague hai: kya PAID se seedha SHIPPED ja sakte hain, kya ek hi sku do lines mein aa sakta hai, total kab compute hoga, paisa kis type mein hoga, kya `pay` do baar call hona galti hai ya retry, ye sab tumhe poochna hai. Interviewer chahta hai ki Level 1 15 minute mein chal jaaye, kyunki asli maza Level 2 se shuru hota hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–17 | Level 1: `LineItem`, `Order`, `OrderStatus` enum with transitions, demo `main` |
| 17–30 | Level 2: CANCELLED, `CancellationPolicy`, fee, refund |
| 30–47 | Level 3: discount pro-rating, returns, return window, shipping rule |
| 47–57 | Level 4: event history, replay check, per-order lock |
| 57–60 | Kya bacha, events as source of truth, scale pe kya badlega |

45 minute ho toh Level 3 tak pahunchna achha result hai; Level 4 ka design (events + replay) baat-cheet mein bata do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Kya koi step skip ho sakta hai (PAID se seedha SHIPPED)? | Nahi. Har step explicit; allowed moves ek table mein, enum ke andar. |
| Ek sku do lines mein aa sakta hai? | Nahi, place pe reject: "quantities merge karo". Returns sku se hote hain, toh sku line ki pehchaan hai. |
| Paisa kis type mein? Kitne decimals? | `BigDecimal`, INR, scale 2. 3 decimal wala price input pe hi reject, chupke se round nahi. |
| Total kab compute hoga? | Order banate waqt, ek baar. Line item unit price ka snapshot hai: catalogue ka price baad mein badle toh order nahi badalta. |
| `pay` do baar aaye toh? | Level 1 mein `PAID -> PAID` illegal transition, exception. Network retry wala case idempotency key se (scale section). |
| Payment asli mein kaun karta hai? | Bahar ka payment system. Hamare liye `pay(id)` matlab "poora total capture ho gaya". |
| Concurrency? | In-memory, `ConcurrentHashMap` repo, aur har order pe uska apna lock. Ek order pe do commands ek saath nahi chalenge. |
| Time? | Injected `Clock`, `Instant` store, display IST mein. Abhi time sirf record hota hai; Level 3 mein return window isi pe chalega. |

::: tip
"`pay` do baar aaye toh?" wala sawaal chhota lagta hai par interviewer ko dikhata hai ki tum retries aur idempotency ke baare mein sochte ho. Level 1 mein loud failure theek hai; bas bol do ki production mein yahi call idempotency key ke saath safe banegi.
:::

## Level 1: line items, total, state machine

::: interview
"Order ke states CREATED, PAID, PACKED, SHIPPED, DELIVERED. Sirf aage ka ek step allowed hai. Total sahi aana chahiye, paisa hai toh dhyan se."
:::

### Design

- `LineItem` ek `record` hai: sku, qty, unitPrice. Compact constructor validation karta hai (qty > 0, price >= 0, max 2 decimals) aur price ko scale 2 pe le aata hai. `19.9` aaye toh `19.90` store hota hai, `10.005` aaye toh exception.
- `OrderStatus` enum ke andar hi allowed moves ki table hai: `next()` ek `EnumSet` deta hai, `canMoveTo(target)` usse poochta hai. [mc-02](#/topic/mc-02) mein yahi table `EnumMap` + `static` block se bani thi; `switch` wala version bhi utna hi saaf hai, aur naya state jodna bhoolo toh compiler bata deta hai (exhaustive switch).
- `Order.moveTo(target, at)` status badalne ka **ek hi raasta** hai. Enum decide karta hai, order sirf poochta hai. Har state kab aaya, wo `EnumMap<OrderStatus, Instant>` mein; Level 3 ka return window isi se `DELIVERED` ka time lega.
- `total` constructor mein ek baar compute hota hai, `final` hai. Har `getTotal()` pe recompute karne se do problem: kaam bekaar, aur baad mein discount/price rules badle toh purane orders ka total badal jaata hai.
- Exceptions ka ek base type `OrderException` hai (`ValidationException`, `IllegalTransitionException` uske subtypes). Level 4 mein ye bahut kaam aayega: "har business-rule failure" ek type se pakda jaa sakta hai.
- `OrderService` ko `Clock` inject hota hai, ids `AtomicLong` se (`O-1`, `O-2`), repo `ConcurrentHashMap`. `Order` ke methods `synchronized` hain: order khud apna lock hai.

Ye pattern ka "lite" version hai. Poora State pattern ([lld-09](#/topic/lld-09)) tab chahiye jab har state ka **behaviour** alag ho (har state class apna `pay()`, `ship()` implement kare). Yahan har state mein behaviour same hai, sirf allowed moves alag hain, toh enum + table kaafi hai. Interview mein ye farak bolna achha signal hai.

### Code

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    /** Order states and the moves allowed from each one. The table lives with the enum, nowhere else. */
    enum OrderStatus {
        CREATED, PAID, PACKED, SHIPPED, DELIVERED;

        Set<OrderStatus> next() {
            return switch (this) {
                case CREATED -> EnumSet.of(PAID);
                case PAID -> EnumSet.of(PACKED);
                case PACKED -> EnumSet.of(SHIPPED);
                case SHIPPED -> EnumSet.of(DELIVERED);
                case DELIVERED -> EnumSet.noneOf(OrderStatus.class);
            };
        }

        boolean canMoveTo(OrderStatus target) { return next().contains(target); }
    }

    /** Base type for every business-rule failure, so callers can catch one type. */
    static class OrderException extends RuntimeException {
        OrderException(String message) { super(message); }
    }
    static final class ValidationException extends OrderException {
        ValidationException(String message) { super(message); }
    }
    static final class IllegalTransitionException extends OrderException {
        IllegalTransitionException(String message) { super(message); }
    }

    /** A snapshot of what the customer agreed to pay: later catalogue price changes do not touch it. */
    record LineItem(String sku, int qty, BigDecimal unitPrice) {
        LineItem {
            if (sku == null || sku.isBlank()) throw new ValidationException("sku is required");
            if (qty <= 0) throw new ValidationException(sku + ": quantity must be positive, got " + qty);
            Objects.requireNonNull(unitPrice, "unitPrice");
            if (unitPrice.signum() < 0) throw new ValidationException(sku + ": price cannot be negative");
            if (unitPrice.stripTrailingZeros().scale() > 2)
                throw new ValidationException(sku + ": price " + unitPrice.toPlainString() + " has more than 2 decimals");
            unitPrice = unitPrice.setScale(2, RoundingMode.UNNECESSARY);
        }

        BigDecimal lineTotal() { return unitPrice.multiply(BigDecimal.valueOf(qty)); }
    }

    static final class Order {
        private final String id;
        private final String customerId;
        private final List<LineItem> items;
        private final BigDecimal total;   // computed once, at creation
        private final Map<OrderStatus, Instant> reachedAt = new EnumMap<>(OrderStatus.class);
        private OrderStatus status = OrderStatus.CREATED;

        Order(String id, String customerId, List<LineItem> items, Instant placedAt) {
            this.id = id;
            this.customerId = customerId;
            this.items = List.copyOf(items);
            this.total = this.items.stream().map(LineItem::lineTotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, RoundingMode.UNNECESSARY);
            reachedAt.put(OrderStatus.CREATED, placedAt);
        }

        String id() { return id; }
        String customerId() { return customerId; }
        List<LineItem> items() { return items; }
        BigDecimal total() { return total; }
        synchronized OrderStatus status() { return status; }
        synchronized Instant reachedAt(OrderStatus s) { return reachedAt.get(s); }

        /** The only way the status changes. The enum decides; the order just asks. */
        synchronized void moveTo(OrderStatus target, Instant at) {
            if (!status.canMoveTo(target))
                throw new IllegalTransitionException(id + ": " + status + " -> " + target + " is not allowed");
            status = target;
            reachedAt.put(target, at);
        }
    }

    static final class OrderService {
        private final Clock clock;
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        OrderService(Clock clock) { this.clock = Objects.requireNonNull(clock, "clock"); }

        Order place(String customerId, List<LineItem> items) {
            if (customerId == null || customerId.isBlank()) throw new ValidationException("customerId is required");
            if (items == null || items.isEmpty()) throw new ValidationException("an order needs at least one line item");
            Set<String> skus = new HashSet<>();
            for (LineItem li : items)
                if (!skus.add(li.sku())) throw new ValidationException(li.sku() + " appears twice, merge the quantities");
            Order o = new Order("O-" + seq.incrementAndGet(), customerId, items, clock.instant());
            orders.put(o.id(), o);
            return o;
        }

        void pay(String id) { get(id).moveTo(OrderStatus.PAID, clock.instant()); }
        void pack(String id) { get(id).moveTo(OrderStatus.PACKED, clock.instant()); }
        void ship(String id) { get(id).moveTo(OrderStatus.SHIPPED, clock.instant()); }
        void deliver(String id) { get(id).moveTo(OrderStatus.DELIVERED, clock.instant()); }

        Order get(String id) {
            Order o = orders.get(id);
            if (o == null) throw new NoSuchElementException("No order " + id);
            return o;
        }
    }

    /** A clock the demo can move. Production code would get Clock.system(zone). */
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }
    static LineItem line(String sku, int qty, String price) { return new LineItem(sku, qty, new BigDecimal(price)); }

    static void print(Order o) {
        System.out.println(o.id() + " " + o.customerId() + "  total " + o.total() + "  " + o.status());
        for (LineItem li : o.items())
            System.out.printf("  %-8s x%d @ %7s = %8s%n", li.sku(), li.qty(), li.unitPrice(), li.lineTotal());
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        OrderService service = new OrderService(clock);

        System.out.println("== Place ==");
        Order o1 = service.place("cust-1", List.of(line("sku-PEN", 3, "12.50"), line("sku-BAG", 1, "899")));
        print(o1);
        Order o2 = service.place("cust-2", List.of(line("sku-TAPE", 3, "10.1")));
        print(o2);
        System.out.println("same total with double: " + (3 * 10.1));

        System.out.println("== Happy path ==");
        clock.set(at("2026-12-11T10:05"));
        service.pay("O-1");
        clock.set(at("2026-12-11T16:00"));
        service.pack("O-1");
        clock.set(at("2026-12-12T09:30"));
        service.ship("O-1");
        clock.set(at("2026-12-14T13:00"));
        service.deliver("O-1");
        for (OrderStatus s : OrderStatus.values()) System.out.println("  " + s + " at " + show(o1.reachedAt(s)));

        System.out.println("== Illegal transitions ==");
        expectError("skip packing", () -> service.ship("O-2"));
        service.pay("O-2");
        expectError("pay twice", () -> service.pay("O-2"));
        expectError("pay after delivery", () -> service.pay("O-1"));
        System.out.println("O-2 still " + o2.status() + ", O-1 still " + o1.status());

        System.out.println("== Validation ==");
        expectError("no items", () -> service.place("cust-1", List.of()));
        expectError("zero qty", () -> line("sku-PEN", 0, "12.50"));
        expectError("negative price", () -> line("sku-PEN", 1, "-5"));
        expectError("3 decimals", () -> line("sku-PEN", 1, "10.005"));
        expectError("duplicate sku", () -> service.place("cust-1", List.of(line("sku-PEN", 1, "12.50"), line("sku-PEN", 2, "12.50"))));
        expectError("unknown order", () -> service.pay("O-99"));
    }
}
```

```output
== Place ==
O-1 cust-1  total 936.50  CREATED
  sku-PEN  x3 @   12.50 =    37.50
  sku-BAG  x1 @  899.00 =   899.00
O-2 cust-2  total 30.30  CREATED
  sku-TAPE x3 @   10.10 =    30.30
same total with double: 30.299999999999997
== Happy path ==
  CREATED at Fri 11 Dec 10:00
  PAID at Fri 11 Dec 10:05
  PACKED at Fri 11 Dec 16:00
  SHIPPED at Sat 12 Dec 09:30
  DELIVERED at Mon 14 Dec 13:00
== Illegal transitions ==
skip packing: IllegalTransitionException - O-2: CREATED -> SHIPPED is not allowed
pay twice: IllegalTransitionException - O-2: PAID -> PAID is not allowed
pay after delivery: IllegalTransitionException - O-1: DELIVERED -> PAID is not allowed
O-2 still PAID, O-1 still DELIVERED
== Validation ==
no items: ValidationException - an order needs at least one line item
zero qty: ValidationException - sku-PEN: quantity must be positive, got 0
negative price: ValidationException - sku-PEN: price cannot be negative
3 decimals: ValidationException - sku-PEN: price 10.005 has more than 2 decimals
duplicate sku: ValidationException - sku-PEN appears twice, merge the quantities
unknown order: NoSuchElementException - No order O-99
```

### Walkthrough

- O-1: 3 × 12.50 = 37.50, plus 899.00 = 936.50. `899` input tha, `899.00` store hua: scale 2 constructor mein fix hua.
- O-2: 3 × 10.10 = 30.30 exactly. Wahi hisaab `double` mein `30.299999999999997` deta hai. Isliye paisa kabhi `double` nahi.
- Happy path ke har step ka time `reachedAt` mein hai. Sab `Instant` hain, print IST mein.
- "skip packing": CREATED se SHIPPED table mein nahi hai. "pay twice": PAID se PAID bhi nahi hai, toh doosra `pay` loud fail hota hai. Exception ke baad status wahi rehta hai (O-2 PAID, O-1 DELIVERED), kyunki check pehle hai, change baad mein.
- Validation: zero qty, negative price, 3 decimals aur duplicate sku sab boundary pe ruk gaye; koi aadha bana order repo mein nahi gaya.

::: warn
Do classic galtiyan: (1) status ko `String` rakhna aur `if (status.equals("PAID") && next.equals("PACKED"))` jaisi checks poore service mein bikher dena. Naya state aate hi har jagah dhoondhna padta hai. (2) Status field pe seedha setter (`order.setStatus(SHIPPED)`), jisse koi bhi code table ko bypass kar de. Transition ka ek hi darwaza rakho: `moveTo`.
:::

## Level 2: cancellation rules, fee, refund

::: interview
"Customer order cancel kar sakta hai, par sirf jab tak ship nahi hua. PAID ya PACKED order cancel ho toh refund banana hai. Packing ke baad cancel karne pe 50 rupaye fee lagegi. Seller bhi cancel kar sakta hai, us case mein hamesha poora refund. Aur reason dena zaroori hai."
:::

### Kya badla aur kyun

1. **Enum mein CANCELLED aaya.** CREATED, PAID, PACKED se CANCELLED allowed. SHIPPED se bhi allowed hai, par sirf seller ke liye (parcel transit mein kho gaya). DELIVERED ke baad cancel nahi hota: wo return hai (Level 3).

2. **Do alag sawaal, do alag jagah.** "Kya ye move exist karta hai?" enum ka kaam hai. "Kya **ye actor** abhi ye move kar sakta hai, aur kitna lagega?" ek naye `CancellationPolicy` ka kaam hai. Isliye SHIPPED → CANCELLED enum mein hai, par customer ke liye policy mana karti hai. Ye split interviewer ko bahut pasand aata hai, kyunki agla rule ("gold members PACKED pe bhi free cancel") sirf policy mein jaayega, enum mein nahi.

3. **`Actor(role, id)`** record aaya: CUSTOMER, SELLER, SYSTEM. Customer sirf apna order cancel kar sakta hai.

4. **Fee ka rule data hai**: `CancellationPolicy(new BigDecimal("50"))`. Fee sirf customer cancel pe, sirf PACKED se, aur `packedFee.min(paid)`: kabhi paid amount se zyada nahi. 30.30 ke order pe fee 30.30, refund zero.

5. **`Order` mein `amountPaid` aur `refunds` aaye.** `pay()` ab status ke saath `amountPaid` bhi set karta hai, dono ek lock ke andar. `addRefund` ek invariant check karta hai: refunds ka total kabhi paid se zyada nahi. Ye last line of defence hai; Level 3 mein iski asli zaroorat dikhegi.

6. **Refund tabhi bane jab kuch dena ho.** CREATED order pe kuch paid hi nahi, aur fee poora amount kha jaaye toh bhi zero. Zero ka refund record banana payment gateway ko faltu call hai, isliye `Optional.empty()`.

`LineItem`, `Order.moveTo`, `place`, `pack`, `ship`, `deliver` aur `MutableClock` Level 1 jaise hi hain.

| Kaun | Kis state se | Allowed? | Fee | Refund |
|---|---|---|---|---|
| Customer (apna order) | CREATED | haan | 0 | kuch nahi (kuch paid nahi) |
| Customer | PAID | haan | 0 | poora paid |
| Customer | PACKED | haan | min(50, paid) | paid - fee |
| Customer | SHIPPED | nahi, `NotAllowedException` | - | - |
| Seller | CREATED / PAID / PACKED / SHIPPED | haan | 0 | poora paid |
| Koi bhi | DELIVERED / CANCELLED | nahi, `IllegalTransitionException` | - | - |

Check ka order bhi socha hua hai: pehle enum ("ye move hai bhi?"), phir policy ("tum kar sakte ho?"), phir paisa. Cancelled order ko dobara cancel karo toh "CANCELLED -> CANCELLED is not allowed" milta hai, policy wala confusing message nahi.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    /** Level 2 adds CANCELLED. The enum says a move exists; CancellationPolicy says who may make it. */
    enum OrderStatus {
        CREATED, PAID, PACKED, SHIPPED, DELIVERED, CANCELLED;

        Set<OrderStatus> next() {
            return switch (this) {
                case CREATED -> EnumSet.of(PAID, CANCELLED);
                case PAID -> EnumSet.of(PACKED, CANCELLED);
                case PACKED -> EnumSet.of(SHIPPED, CANCELLED);
                case SHIPPED -> EnumSet.of(DELIVERED, CANCELLED);   // seller only, e.g. parcel lost in transit
                case DELIVERED, CANCELLED -> EnumSet.noneOf(OrderStatus.class);
            };
        }

        boolean canMoveTo(OrderStatus target) { return next().contains(target); }
    }

    static class OrderException extends RuntimeException {
        OrderException(String message) { super(message); }
    }
    static final class ValidationException extends OrderException {
        ValidationException(String message) { super(message); }
    }
    static final class IllegalTransitionException extends OrderException {
        IllegalTransitionException(String message) { super(message); }
    }
    /** The move exists in the state machine, but this actor may not make it now. */
    static final class NotAllowedException extends OrderException {
        NotAllowedException(String message) { super(message); }
    }

    enum Role { CUSTOMER, SELLER, SYSTEM }

    record Actor(Role role, String id) {
        @Override public String toString() { return role.name().toLowerCase(Locale.ROOT) + ":" + id; }
    }

    record Refund(String id, String orderId, BigDecimal amount, String reason, Instant at) {}

    record LineItem(String sku, int qty, BigDecimal unitPrice) {
        LineItem {
            if (sku == null || sku.isBlank()) throw new ValidationException("sku is required");
            if (qty <= 0) throw new ValidationException(sku + ": quantity must be positive, got " + qty);
            Objects.requireNonNull(unitPrice, "unitPrice");
            if (unitPrice.signum() < 0) throw new ValidationException(sku + ": price cannot be negative");
            if (unitPrice.stripTrailingZeros().scale() > 2)
                throw new ValidationException(sku + ": price " + unitPrice.toPlainString() + " has more than 2 decimals");
            unitPrice = unitPrice.setScale(2, RoundingMode.UNNECESSARY);
        }

        BigDecimal lineTotal() { return unitPrice.multiply(BigDecimal.valueOf(qty)); }
    }

    static final BigDecimal ZERO = new BigDecimal("0.00");

    static final class Order {
        private final String id;
        private final String customerId;
        private final List<LineItem> items;
        private final BigDecimal total;
        private final Map<OrderStatus, Instant> reachedAt = new EnumMap<>(OrderStatus.class);
        private final List<Refund> refunds = new ArrayList<>();
        private OrderStatus status = OrderStatus.CREATED;
        private BigDecimal amountPaid = ZERO;
        private BigDecimal cancellationFee = ZERO;
        private String cancelReason;

        Order(String id, String customerId, List<LineItem> items, Instant placedAt) {
            this.id = id;
            this.customerId = customerId;
            this.items = List.copyOf(items);
            this.total = this.items.stream().map(LineItem::lineTotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, RoundingMode.UNNECESSARY);
            reachedAt.put(OrderStatus.CREATED, placedAt);
        }

        String id() { return id; }
        String customerId() { return customerId; }
        List<LineItem> items() { return items; }
        BigDecimal total() { return total; }
        synchronized OrderStatus status() { return status; }
        synchronized Instant reachedAt(OrderStatus s) { return reachedAt.get(s); }
        synchronized BigDecimal amountPaid() { return amountPaid; }
        synchronized BigDecimal cancellationFee() { return cancellationFee; }
        synchronized String cancelReason() { return cancelReason; }
        synchronized List<Refund> refunds() { return List.copyOf(refunds); }

        synchronized BigDecimal refundedTotal() {
            return refunds.stream().map(Refund::amount).reduce(ZERO, BigDecimal::add);
        }

        synchronized void requireCanMoveTo(OrderStatus target) {
            if (!status.canMoveTo(target))
                throw new IllegalTransitionException(id + ": " + status + " -> " + target + " is not allowed");
        }

        synchronized void moveTo(OrderStatus target, Instant at) {
            requireCanMoveTo(target);
            status = target;
            reachedAt.put(target, at);
        }

        synchronized void recordPayment(BigDecimal amount) { amountPaid = amount; }

        synchronized void recordCancellation(String reason, BigDecimal fee) {
            cancelReason = reason;
            cancellationFee = fee;
        }

        /** Invariant: we never give back more than we took. */
        synchronized void addRefund(Refund r) {
            if (refundedTotal().add(r.amount()).compareTo(amountPaid) > 0)
                throw new IllegalStateException(id + ": refunds would exceed amount paid " + amountPaid);
            refunds.add(r);
        }
    }

    /** Who may cancel when, and what it costs. Rules are data in one place, not if-else spread over the service. */
    static final class CancellationPolicy {
        private static final Set<OrderStatus> CUSTOMER_MAY_CANCEL =
                EnumSet.of(OrderStatus.CREATED, OrderStatus.PAID, OrderStatus.PACKED);
        private final BigDecimal packedFee;

        CancellationPolicy(BigDecimal packedFee) {
            if (packedFee.signum() < 0) throw new ValidationException("fee cannot be negative");
            this.packedFee = packedFee.setScale(2, RoundingMode.UNNECESSARY);
        }

        void check(Order o, Actor by) {
            if (by.role() != Role.CUSTOMER) return;   // seller and system may cancel any time the enum allows
            if (!by.id().equals(o.customerId()))
                throw new NotAllowedException(by + " cannot cancel " + o.id() + " (belongs to " + o.customerId() + ")");
            if (!CUSTOMER_MAY_CANCEL.contains(o.status()))
                throw new NotAllowedException(o.id() + ": customer cannot cancel once " + o.status() + ", raise a return after delivery");
        }

        /** Flat fee once the order is packed, only for customer cancels, never more than what was paid. */
        BigDecimal feeFor(OrderStatus from, Actor by, BigDecimal paid) {
            if (by.role() != Role.CUSTOMER || from != OrderStatus.PACKED) return ZERO;
            return packedFee.min(paid);
        }
    }

    static final class OrderService {
        private final Clock clock;
        private final CancellationPolicy cancellation;
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();
        private final AtomicLong refundSeq = new AtomicLong();

        OrderService(Clock clock, CancellationPolicy cancellation) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.cancellation = Objects.requireNonNull(cancellation, "cancellation");
        }

        Order place(String customerId, List<LineItem> items) {
            if (customerId == null || customerId.isBlank()) throw new ValidationException("customerId is required");
            if (items == null || items.isEmpty()) throw new ValidationException("an order needs at least one line item");
            Set<String> skus = new HashSet<>();
            for (LineItem li : items)
                if (!skus.add(li.sku())) throw new ValidationException(li.sku() + " appears twice, merge the quantities");
            Order o = new Order("O-" + seq.incrementAndGet(), customerId, items, clock.instant());
            orders.put(o.id(), o);
            return o;
        }

        void pay(String id) {
            Order o = get(id);
            synchronized (o) {   // status and amountPaid change together
                o.moveTo(OrderStatus.PAID, clock.instant());
                o.recordPayment(o.total());
            }
        }

        void pack(String id) { get(id).moveTo(OrderStatus.PACKED, clock.instant()); }
        void ship(String id) { get(id).moveTo(OrderStatus.SHIPPED, clock.instant()); }
        void deliver(String id) { get(id).moveTo(OrderStatus.DELIVERED, clock.instant()); }

        /** Returns the refund, or empty when nothing is owed (unpaid order, or fee ate the whole amount). */
        Optional<Refund> cancel(String id, Actor by, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("a cancellation reason is required");
            Order o = get(id);
            synchronized (o) {   // check, compute and change under one lock: a racing ship() waits
                o.requireCanMoveTo(OrderStatus.CANCELLED);
                cancellation.check(o, by);
                OrderStatus from = o.status();
                BigDecimal fee = cancellation.feeFor(from, by, o.amountPaid());
                BigDecimal owed = o.amountPaid().subtract(fee);
                Instant now = clock.instant();
                o.moveTo(OrderStatus.CANCELLED, now);
                o.recordCancellation(reason, fee);
                if (owed.signum() == 0) return Optional.empty();
                Refund r = new Refund("R-" + refundSeq.incrementAndGet(), id, owed, reason, now);
                o.addRefund(r);
                return Optional.of(r);
            }
        }

        Order get(String id) {
            Order o = orders.get(id);
            if (o == null) throw new NoSuchElementException("No order " + id);
            return o;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static LineItem line(String sku, int qty, String price) { return new LineItem(sku, qty, new BigDecimal(price)); }

    static void cancelAndPrint(OrderService s, String id, Actor by, String reason) {
        OrderStatus from = s.get(id).status();
        Optional<Refund> r = s.cancel(id, by, reason);
        Order o = s.get(id);
        System.out.printf("%s %-7s -> %s by %-13s paid %7s  fee %5s  refund %s%n", id, from, o.status(), by,
                o.amountPaid(), o.cancellationFee(), r.map(x -> x.id() + " " + x.amount()).orElse("none"));
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        OrderService service = new OrderService(clock, new CancellationPolicy(new BigDecimal("50")));
        Actor cust1 = new Actor(Role.CUSTOMER, "cust-1");
        Actor cust2 = new Actor(Role.CUSTOMER, "cust-2");
        Actor seller = new Actor(Role.SELLER, "seller-9");
        List<LineItem> basket = List.of(line("sku-PEN", 3, "12.50"), line("sku-BAG", 1, "899"));

        for (int i = 0; i < 6; i++) service.place("cust-1", basket);       // O-1 .. O-6, 936.50 each
        service.place("cust-1", List.of(line("sku-TAPE", 3, "10.10")));   // O-7, 30.30
        service.place("cust-1", basket);                                  // O-8, stays CREATED
        for (String id : List.of("O-2", "O-3", "O-4", "O-5", "O-6", "O-7")) service.pay(id);
        for (String id : List.of("O-3", "O-4", "O-5", "O-6", "O-7")) service.pack(id);
        service.ship("O-5");
        service.ship("O-6");
        service.deliver("O-6");

        System.out.println("== Cancellation rules ==");
        cancelAndPrint(service, "O-1", cust1, "ordered by mistake");
        cancelAndPrint(service, "O-2", cust1, "found it cheaper");
        cancelAndPrint(service, "O-3", cust1, "changed my mind");
        cancelAndPrint(service, "O-7", cust1, "changed my mind");
        cancelAndPrint(service, "O-4", seller, "out of stock");
        expectError("customer after ship", () -> service.cancel("O-5", cust1, "too slow"));
        cancelAndPrint(service, "O-5", seller, "parcel lost in transit");

        System.out.println("== Rejected ==");
        expectError("blank reason", () -> service.cancel("O-6", seller, " "));
        expectError("someone else's order", () -> service.cancel("O-8", cust2, "not mine"));
        expectError("cancel twice", () -> service.cancel("O-2", cust1, "again"));
        expectError("seller after delivery", () -> service.cancel("O-6", seller, "late"));
        expectError("ship after cancel", () -> service.ship("O-3"));
        expectError("negative fee", () -> new CancellationPolicy(new BigDecimal("-1")));

        System.out.println("== Money check ==");
        for (String id : List.of("O-1", "O-2", "O-3", "O-4", "O-5", "O-7")) {
            Order o = service.get(id);
            System.out.println(id + " paid " + o.amountPaid() + " = refunded " + o.refundedTotal() + " + fee " + o.cancellationFee()
                    + "  " + (o.amountPaid().compareTo(o.refundedTotal().add(o.cancellationFee())) == 0));
        }
    }
}
```

```output
== Cancellation rules ==
O-1 CREATED -> CANCELLED by customer:cust-1 paid    0.00  fee  0.00  refund none
O-2 PAID    -> CANCELLED by customer:cust-1 paid  936.50  fee  0.00  refund R-1 936.50
O-3 PACKED  -> CANCELLED by customer:cust-1 paid  936.50  fee 50.00  refund R-2 886.50
O-7 PACKED  -> CANCELLED by customer:cust-1 paid   30.30  fee 30.30  refund none
O-4 PACKED  -> CANCELLED by seller:seller-9 paid  936.50  fee  0.00  refund R-3 936.50
customer after ship: NotAllowedException - O-5: customer cannot cancel once SHIPPED, raise a return after delivery
O-5 SHIPPED -> CANCELLED by seller:seller-9 paid  936.50  fee  0.00  refund R-4 936.50
== Rejected ==
blank reason: ValidationException - a cancellation reason is required
someone else's order: NotAllowedException - customer:cust-2 cannot cancel O-8 (belongs to cust-1)
cancel twice: IllegalTransitionException - O-2: CANCELLED -> CANCELLED is not allowed
seller after delivery: IllegalTransitionException - O-6: DELIVERED -> CANCELLED is not allowed
ship after cancel: IllegalTransitionException - O-3: CANCELLED -> SHIPPED is not allowed
negative fee: ValidationException - fee cannot be negative
== Money check ==
O-1 paid 0.00 = refunded 0.00 + fee 0.00  true
O-2 paid 936.50 = refunded 936.50 + fee 0.00  true
O-3 paid 936.50 = refunded 886.50 + fee 50.00  true
O-4 paid 936.50 = refunded 936.50 + fee 0.00  true
O-5 paid 936.50 = refunded 936.50 + fee 0.00  true
O-7 paid 30.30 = refunded 0.00 + fee 30.30  true
```

### Walkthrough

- O-1 CREATED tha, kuch paid nahi: cancel hua, refund "none".
- O-2 PAID: poora 936.50 wapas. O-3 PACKED: fee 50.00, refund 886.50.
- O-7 sirf 30.30 ka tha aur PACKED: fee `min(50.00, 30.30)` = 30.30, refund none. Bina `min` ke refund -19.70 banta, yaani customer se paise maangna.
- O-4 PACKED tha par seller ne cancel kiya ("out of stock"): fee 0, poora refund.
- O-5 SHIPPED: customer ko `NotAllowedException`, seller ka cancel ("parcel lost") chala aur poora refund.
- "someone else's order": cust-2 ne cust-1 ka order cancel karna chaha, policy ne roka.
- "Money check": har cancelled order pe `paid = refunded + fee`. Ye ek line ka invariant demo mein print karna achha habit hai.

::: tip
Interviewer aksar poochta hai "fee 50 ki jagah 5% ho toh?". Jawab: `feeFor` hi badlega. Agar fee ke kai type aane lagein (flat, percent, slab), tab `FeePolicy` interface nikaalo (Strategy, [lld-09](#/topic/lld-09)). Abhi ek type ke liye interface banana Level 1 pe 6 interfaces wali galti hai ([mc-03](#/topic/mc-03)).
:::

## Level 3: returns, pro-rated discount, partial refunds

::: interview
"Ab coupon discount bhi hota hai, poore order pe, aur shipping fee bhi. Delivery ke 7 din ke andar customer kuch items return kar sakta hai, kisi line ki kuch quantity bhi. Refund sahi hona chahiye: discount ka hissa kaat ke. Aur paid se zyada refund kabhi nahi."
:::

### Kya badla aur kyun

1. **Do naye states**: PARTIALLY_RETURNED aur RETURNED. DELIVERED se dono allowed; PARTIALLY_RETURNED se PARTIALLY_RETURNED (ek aur partial return) aur RETURNED. Self-transition bhi table mein explicit hai, chupa hua `if` nahi.

2. **Pricing order banate waqt ek baar.** `Order` constructor ab discount aur shipping leta hai: `total = items - discount + shipping`. Saath hi har line ka **discount share** aur **net** (line total - share) bhi tab hi compute hokar store hota hai. Return ke waqt dobara pro-rate nahi karte, warna baad ke returns pehle walon se alag hisaab de sakte hain.

3. **Discount pro-rating, paise mein, largest remainder ke saath.** Share = discount × line total / items total. Ye exact paise mein nahi aata, toh har share ko neeche round karo, aur jitne paise bache (yahan 2) wo un lines ko ek-ek do jinka remainder sabse bada tha. Result: shares ka sum **exactly** discount. `HALF_UP` se har share alag round karoge toh sum discount se ek-do paise upar ya neeche ja sakta hai.

4. **Per-unit refund: cumulative trick.** Line ka net 20.00 hai aur 3 units: ek unit 6.666... ka hai. Har return pe "per unit 6.67" doge toh teen returns = 20.01, paid se zyada. Isliye hum "pehli n units ka net" nikalte hain: `floor(net × n / qty)` paise mein, aur n = qty pe exactly net. Return ka refund = `netOfFirst(after) - netOfFirst(before)`. Teen alag returns: 6.66, 6.67, 6.67 = 20.00. Kitne bhi tukdon mein return karo, sum kabhi line ke net se upar nahi jaata.

5. **Shipping ka rule**: shipping fee sirf tab wapas jab is return ke baad **poora order** return ho chuka ho. Ek item return karne pe shipping nahi, kyunki baaki items ki delivery toh hui. Ye rule clarifying mein bolo; kuch businesses shipping kabhi refund nahi karte, wo bhi ek line ka change hai.

6. **Return window injected `Clock` se**: `deliveredAt + 7 days`, aur exact boundary pe allowed (`now.isAfter(closes)` pe hi reject). DELIVERED ka time Level 1 ke `reachedAt` map se aaya, naya field nahi chahiye tha. IST mein DST nahi hai, toh `Instant.plus(Duration.ofDays(7))` theek hai; "7 calendar days, raat 23:59 tak" chahiye ho toh `ZonedDateTime` mein date maths karo.

7. **`returnItems` ke checks ka order**: actor (sirf order ka customer) → har line (sku hai? duplicate? kitna bacha?) → target state nikaalo → enum se `requireCanMoveTo(target)` → window → refund. SHIPPED order pe return "SHIPPED -> PARTIALLY_RETURNED is not allowed" deta hai: delivery se pehle return ka koi alag `if` nahi likha, table ne hi rok diya.

`LineItem`, `CancellationPolicy`, `cancel()`, `addRefund` ka invariant aur Level 1 ka `place(customer, items)` call sab wahi hain. Purana `place` ab naye wale ko `ZERO, ZERO` ke saath call karta hai, toh Level 1–2 ka code bina badle chalta hai. Cancellation refund `amountPaid` se aata tha, toh shipping wahan apne aap shamil hai.

### Paisa wala edge case, number ke saath

O-1: PEN 3 × 10.00 = 30.00, BAG 899.00, MUG 2 × 250.00 = 500.00. Items 1429.00, discount 100.00 (10000 paise).

| Line | 10000 × line / 142900 | Floor | Remainder | Extra paisa | Share | Net |
|---|---|---|---|---|---|---|
| PEN 3000 | 209.937 | 209 | 133900 | +1 | 2.10 | 27.90 |
| BAG 89900 | 6291.113 | 6291 | 16100 | 0 | 62.91 | 836.09 |
| MUG 50000 | 3498.950 | 3498 | 135800 | +1 | 34.99 | 465.01 |
| Total | | 9998 | | 2 | 100.00 | 1329.00 |

Floors ka sum 9998 hai, 2 paise bache; sabse bade remainders MUG aur PEN ke hain, unhe ek-ek mila. MUG ka net 465.01 do units mein: pehli unit `floor(46501 / 2)` = 232.50, doosri 465.01 - 232.50 = 232.51.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    /** Level 3 adds the two return states. PARTIALLY_RETURNED may repeat: one more partial return. */
    enum OrderStatus {
        CREATED, PAID, PACKED, SHIPPED, DELIVERED, PARTIALLY_RETURNED, RETURNED, CANCELLED;

        Set<OrderStatus> next() {
            return switch (this) {
                case CREATED -> EnumSet.of(PAID, CANCELLED);
                case PAID -> EnumSet.of(PACKED, CANCELLED);
                case PACKED -> EnumSet.of(SHIPPED, CANCELLED);
                case SHIPPED -> EnumSet.of(DELIVERED, CANCELLED);   // seller only, e.g. parcel lost in transit
                case DELIVERED, PARTIALLY_RETURNED -> EnumSet.of(PARTIALLY_RETURNED, RETURNED);
                case RETURNED, CANCELLED -> EnumSet.noneOf(OrderStatus.class);
            };
        }

        boolean canMoveTo(OrderStatus target) { return next().contains(target); }
    }

    static class OrderException extends RuntimeException {
        OrderException(String message) { super(message); }
    }
    static final class ValidationException extends OrderException {
        ValidationException(String message) { super(message); }
    }
    static final class IllegalTransitionException extends OrderException {
        IllegalTransitionException(String message) { super(message); }
    }
    /** The move exists in the state machine, but this actor may not make it now. */
    static final class NotAllowedException extends OrderException {
        NotAllowedException(String message) { super(message); }
    }

    enum Role { CUSTOMER, SELLER, SYSTEM }

    record Actor(Role role, String id) {
        @Override public String toString() { return role.name().toLowerCase(Locale.ROOT) + ":" + id; }
    }

    record Refund(String id, String orderId, BigDecimal amount, String reason, Instant at) {}

    record ReturnLine(String sku, int qty) {}

    record LineItem(String sku, int qty, BigDecimal unitPrice) {
        LineItem {
            if (sku == null || sku.isBlank()) throw new ValidationException("sku is required");
            if (qty <= 0) throw new ValidationException(sku + ": quantity must be positive, got " + qty);
            Objects.requireNonNull(unitPrice, "unitPrice");
            if (unitPrice.signum() < 0) throw new ValidationException(sku + ": price cannot be negative");
            if (unitPrice.stripTrailingZeros().scale() > 2)
                throw new ValidationException(sku + ": price " + unitPrice.toPlainString() + " has more than 2 decimals");
            unitPrice = unitPrice.setScale(2, RoundingMode.UNNECESSARY);
        }

        BigDecimal lineTotal() { return unitPrice.multiply(BigDecimal.valueOf(qty)); }
    }

    static final BigDecimal ZERO = new BigDecimal("0.00");

    static long paise(BigDecimal amount) { return amount.movePointRight(2).longValueExact(); }
    static BigDecimal rupees(long paise) { return BigDecimal.valueOf(paise, 2); }

    static BigDecimal validMoney(BigDecimal amount, String name) {
        Objects.requireNonNull(amount, name);
        if (amount.signum() < 0) throw new ValidationException(name + " cannot be negative");
        if (amount.stripTrailingZeros().scale() > 2) throw new ValidationException(name + " has more than 2 decimals");
        return amount.setScale(2, RoundingMode.UNNECESSARY);
    }

    /**
     * Splits amount across weights in proportion, in whole paise. Every part is rounded down, then the
     * leftover paise go one each to the parts with the largest remainders, so the parts always add up exactly.
     */
    static long[] prorate(long amount, long[] weights) {
        long totalWeight = Arrays.stream(weights).sum();
        long[] parts = new long[weights.length];
        long[] remainders = new long[weights.length];
        long given = 0;
        for (int i = 0; i < weights.length; i++) {
            long scaled = Math.multiplyExact(amount, weights[i]);
            parts[i] = scaled / totalWeight;
            remainders[i] = scaled % totalWeight;
            given += parts[i];
        }
        Integer[] order = new Integer[weights.length];
        for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> remainders[a] != remainders[b] ? Long.compare(remainders[b], remainders[a]) : a - b);
        for (int k = 0; k < amount - given; k++) parts[order[k]]++;
        return parts;
    }

    static final class Order {
        private final String id;
        private final String customerId;
        private final List<LineItem> items;
        private final BigDecimal itemsTotal;
        private final BigDecimal discount;
        private final BigDecimal shippingFee;
        private final BigDecimal total;              // items - discount + shipping, computed once
        private final long[] discountShare;          // paise per line, adds up to the discount exactly
        private final long[] netPaise;               // what the customer really paid per line
        private final Map<String, Integer> returned = new HashMap<>();
        private final Map<OrderStatus, Instant> reachedAt = new EnumMap<>(OrderStatus.class);
        private final List<Refund> refunds = new ArrayList<>();
        private OrderStatus status = OrderStatus.CREATED;
        private BigDecimal amountPaid = ZERO;
        private BigDecimal cancellationFee = ZERO;
        private String cancelReason;

        Order(String id, String customerId, List<LineItem> items, BigDecimal discount, BigDecimal shippingFee, Instant placedAt) {
            this.id = id;
            this.customerId = customerId;
            this.items = List.copyOf(items);
            this.itemsTotal = this.items.stream().map(LineItem::lineTotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, RoundingMode.UNNECESSARY);
            this.discount = discount;
            this.shippingFee = shippingFee;
            this.total = itemsTotal.subtract(discount).add(shippingFee);
            long[] lineTotals = this.items.stream().mapToLong(li -> paise(li.lineTotal())).toArray();
            this.discountShare = itemsTotal.signum() == 0 ? new long[lineTotals.length] : prorate(paise(discount), lineTotals);
            this.netPaise = new long[lineTotals.length];
            for (int i = 0; i < lineTotals.length; i++) netPaise[i] = lineTotals[i] - discountShare[i];
            reachedAt.put(OrderStatus.CREATED, placedAt);
        }

        BigDecimal itemsTotal() { return itemsTotal; }
        BigDecimal discount() { return discount; }
        BigDecimal shippingFee() { return shippingFee; }
        BigDecimal discountShare(int line) { return rupees(discountShare[line]); }
        BigDecimal net(int line) { return rupees(netPaise[line]); }
        synchronized int returnedQty(String sku) { return returned.getOrDefault(sku, 0); }

        int lineOf(String sku) {
            for (int i = 0; i < items.size(); i++) if (items.get(i).sku().equals(sku)) return i;
            throw new ValidationException(id + ": no line with " + sku);
        }

        /**
         * Net amount of the first n units of a line, rounded down to the paisa, and exactly the line's net when
         * n == qty. Refund for a return = netOfFirst(after) - netOfFirst(before): the sum over all returns of a
         * line is the line's net, never a paisa more.
         */
        long netOfFirst(int line, int units) {
            return netPaise[line] * units / items.get(line).qty();
        }

        synchronized void recordReturn(List<ReturnLine> lines) {
            for (ReturnLine r : lines) returned.merge(r.sku(), r.qty(), Integer::sum);
        }

        String id() { return id; }
        String customerId() { return customerId; }
        List<LineItem> items() { return items; }
        BigDecimal total() { return total; }
        synchronized OrderStatus status() { return status; }
        synchronized Instant reachedAt(OrderStatus s) { return reachedAt.get(s); }
        synchronized BigDecimal amountPaid() { return amountPaid; }
        synchronized BigDecimal cancellationFee() { return cancellationFee; }
        synchronized String cancelReason() { return cancelReason; }
        synchronized List<Refund> refunds() { return List.copyOf(refunds); }

        synchronized BigDecimal refundedTotal() {
            return refunds.stream().map(Refund::amount).reduce(ZERO, BigDecimal::add);
        }

        synchronized void requireCanMoveTo(OrderStatus target) {
            if (!status.canMoveTo(target))
                throw new IllegalTransitionException(id + ": " + status + " -> " + target + " is not allowed");
        }

        synchronized void moveTo(OrderStatus target, Instant at) {
            requireCanMoveTo(target);
            status = target;
            reachedAt.put(target, at);
        }

        synchronized void recordPayment(BigDecimal amount) { amountPaid = amount; }

        synchronized void recordCancellation(String reason, BigDecimal fee) {
            cancelReason = reason;
            cancellationFee = fee;
        }

        /** Invariant: we never give back more than we took. */
        synchronized void addRefund(Refund r) {
            if (refundedTotal().add(r.amount()).compareTo(amountPaid) > 0)
                throw new IllegalStateException(id + ": refunds would exceed amount paid " + amountPaid);
            refunds.add(r);
        }
    }

    /** Who may cancel when, and what it costs. Rules are data in one place, not if-else spread over the service. */
    static final class CancellationPolicy {
        private static final Set<OrderStatus> CUSTOMER_MAY_CANCEL =
                EnumSet.of(OrderStatus.CREATED, OrderStatus.PAID, OrderStatus.PACKED);
        private final BigDecimal packedFee;

        CancellationPolicy(BigDecimal packedFee) {
            if (packedFee.signum() < 0) throw new ValidationException("fee cannot be negative");
            this.packedFee = packedFee.setScale(2, RoundingMode.UNNECESSARY);
        }

        void check(Order o, Actor by) {
            if (by.role() != Role.CUSTOMER) return;   // seller and system may cancel any time the enum allows
            if (!by.id().equals(o.customerId()))
                throw new NotAllowedException(by + " cannot cancel " + o.id() + " (belongs to " + o.customerId() + ")");
            if (!CUSTOMER_MAY_CANCEL.contains(o.status()))
                throw new NotAllowedException(o.id() + ": customer cannot cancel once " + o.status() + ", raise a return after delivery");
        }

        /** Flat fee once the order is packed, only for customer cancels, never more than what was paid. */
        BigDecimal feeFor(OrderStatus from, Actor by, BigDecimal paid) {
            if (by.role() != Role.CUSTOMER || from != OrderStatus.PACKED) return ZERO;
            return packedFee.min(paid);
        }
    }

    static final class OrderService {
        private final Clock clock;
        private final CancellationPolicy cancellation;
        private final Duration returnWindow;
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();
        private final AtomicLong refundSeq = new AtomicLong();

        OrderService(Clock clock, CancellationPolicy cancellation, Duration returnWindow) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.cancellation = Objects.requireNonNull(cancellation, "cancellation");
            this.returnWindow = Objects.requireNonNull(returnWindow, "returnWindow");
        }

        /** The Level 1 call still works: no discount, free shipping. */
        Order place(String customerId, List<LineItem> items) { return place(customerId, items, ZERO, ZERO); }

        Order place(String customerId, List<LineItem> items, BigDecimal discount, BigDecimal shippingFee) {
            if (customerId == null || customerId.isBlank()) throw new ValidationException("customerId is required");
            if (items == null || items.isEmpty()) throw new ValidationException("an order needs at least one line item");
            Set<String> skus = new HashSet<>();
            for (LineItem li : items)
                if (!skus.add(li.sku())) throw new ValidationException(li.sku() + " appears twice, merge the quantities");
            BigDecimal d = validMoney(discount, "discount");
            BigDecimal ship = validMoney(shippingFee, "shipping fee");
            BigDecimal itemsTotal = items.stream().map(LineItem::lineTotal).reduce(ZERO, BigDecimal::add);
            if (d.compareTo(itemsTotal) > 0) throw new ValidationException("discount " + d + " is more than items total " + itemsTotal);
            Order o = new Order("O-" + seq.incrementAndGet(), customerId, items, d, ship, clock.instant());
            orders.put(o.id(), o);
            return o;
        }

        void pay(String id) {
            Order o = get(id);
            synchronized (o) {   // status and amountPaid change together
                o.moveTo(OrderStatus.PAID, clock.instant());
                o.recordPayment(o.total());
            }
        }

        void pack(String id) { get(id).moveTo(OrderStatus.PACKED, clock.instant()); }
        void ship(String id) { get(id).moveTo(OrderStatus.SHIPPED, clock.instant()); }
        void deliver(String id) { get(id).moveTo(OrderStatus.DELIVERED, clock.instant()); }

        /** Returns the refund, or empty when nothing is owed (unpaid order, or fee ate the whole amount). */
        Optional<Refund> cancel(String id, Actor by, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("a cancellation reason is required");
            Order o = get(id);
            synchronized (o) {   // check, compute and change under one lock: a racing ship() waits
                o.requireCanMoveTo(OrderStatus.CANCELLED);
                cancellation.check(o, by);
                OrderStatus from = o.status();
                BigDecimal fee = cancellation.feeFor(from, by, o.amountPaid());
                BigDecimal owed = o.amountPaid().subtract(fee);
                Instant now = clock.instant();
                o.moveTo(OrderStatus.CANCELLED, now);
                o.recordCancellation(reason, fee);
                if (owed.signum() == 0) return Optional.empty();
                Refund r = new Refund("R-" + refundSeq.incrementAndGet(), id, owed, reason, now);
                o.addRefund(r);
                return Optional.of(r);
            }
        }

        /**
         * Customer returns some units after delivery, within the window. Refund = pro-rated net of the returned
         * units; the shipping fee comes back only with the return that makes the order fully returned.
         */
        Refund returnItems(String id, Actor by, List<ReturnLine> lines, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("a return reason is required");
            if (lines == null || lines.isEmpty()) throw new ValidationException("nothing to return");
            Order o = get(id);
            synchronized (o) {
                if (by.role() != Role.CUSTOMER || !by.id().equals(o.customerId()))
                    throw new NotAllowedException(by + " cannot return items of " + id);
                long refundPaise = 0;
                Map<String, Integer> asked = new HashMap<>();
                for (ReturnLine r : lines) {
                    int line = o.lineOf(r.sku());
                    if (asked.containsKey(r.sku())) throw new ValidationException(r.sku() + " appears twice, merge the quantities");
                    int before = o.returnedQty(r.sku());
                    int left = o.items().get(line).qty() - before;
                    if (r.qty() <= 0 || r.qty() > left)
                        throw new ValidationException(id + ": " + r.sku() + " has " + left + " left to return, asked " + r.qty());
                    asked.merge(r.sku(), r.qty(), Integer::sum);
                    refundPaise += o.netOfFirst(line, before + r.qty()) - o.netOfFirst(line, before);
                }
                boolean everything = o.items().stream()
                        .allMatch(li -> o.returnedQty(li.sku()) + asked.getOrDefault(li.sku(), 0) == li.qty());
                OrderStatus target = everything ? OrderStatus.RETURNED : OrderStatus.PARTIALLY_RETURNED;
                o.requireCanMoveTo(target);
                Instant now = clock.instant();
                Instant closes = o.reachedAt(OrderStatus.DELIVERED).plus(returnWindow);
                if (now.isAfter(closes)) throw new NotAllowedException(id + ": return window closed at " + show(closes));
                if (everything) refundPaise += paise(o.shippingFee());
                Refund refund = new Refund("R-" + refundSeq.incrementAndGet(), id, rupees(refundPaise), reason, now);
                o.addRefund(refund);   // throws if it would exceed amount paid: the last line of defence
                o.recordReturn(lines);
                o.moveTo(target, now);
                return refund;
            }
        }

        Order get(String id) {
            Order o = orders.get(id);
            if (o == null) throw new NoSuchElementException("No order " + id);
            return o;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }
    static LineItem line(String sku, int qty, String price) { return new LineItem(sku, qty, new BigDecimal(price)); }

    static void printPricing(Order o) {
        System.out.println(o.id() + " items " + o.itemsTotal() + " - discount " + o.discount() + " + shipping "
                + o.shippingFee() + " = paid " + o.amountPaid());
        for (int i = 0; i < o.items().size(); i++) {
            LineItem li = o.items().get(i);
            System.out.printf("  %-8s x%d  line %7s  discount share %5s  net %7s%n",
                    li.sku(), li.qty(), li.lineTotal(), o.discountShare(i), o.net(i));
        }
    }

    static void returnAndPrint(OrderService s, String id, List<ReturnLine> lines, String reason) {
        Order o = s.get(id);
        Refund r = s.returnItems(id, new Actor(Role.CUSTOMER, o.customerId()), lines, reason);
        StringBuilder what = new StringBuilder();
        for (ReturnLine l : lines) what.append(l.sku()).append(" x").append(l.qty()).append(' ');
        System.out.printf("%s %s return %s-> %s %s, %s, refunded so far %s of %s%n", show(r.at()), id, what,
                r.id(), r.amount(), o.status(), o.refundedTotal(), o.amountPaid());
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        OrderService service = new OrderService(clock, new CancellationPolicy(new BigDecimal("50")), Duration.ofDays(7));
        Actor cust1 = new Actor(Role.CUSTOMER, "cust-1");
        Actor seller = new Actor(Role.SELLER, "seller-9");

        service.place("cust-1", List.of(line("sku-PEN", 3, "10"), line("sku-BAG", 1, "899"), line("sku-MUG", 2, "250")),
                new BigDecimal("100"), new BigDecimal("49"));                                      // O-1
        service.place("cust-1", List.of(line("sku-SOCK", 3, "10")), new BigDecimal("10"), new BigDecimal("40"));   // O-2
        service.place("cust-2", List.of(line("sku-TAPE", 1, "10.10")));                          // O-3, Level 1 call
        service.place("cust-1", List.of(line("sku-PEN", 2, "10")), ZERO, new BigDecimal("40"));     // O-4
        for (String id : List.of("O-1", "O-2", "O-3", "O-4")) { service.pay(id); service.pack(id); service.ship(id); }
        clock.set(at("2026-12-11T18:00"));
        service.deliver("O-3");
        clock.set(at("2026-12-12T14:00"));
        service.deliver("O-1");
        service.deliver("O-2");

        System.out.println("== Pricing, computed once at placement ==");
        printPricing(service.get("O-1"));
        printPricing(service.get("O-2"));

        System.out.println("== Partial returns ==");
        clock.set(at("2026-12-14T11:00"));
        returnAndPrint(service, "O-1", List.of(new ReturnLine("sku-PEN", 1), new ReturnLine("sku-MUG", 1)), "too small");

        System.out.println("== The paisa edge case: 3 socks, net 20.00 ==");
        BigDecimal perUnit = new BigDecimal("20.00").divide(BigDecimal.valueOf(3), 2, RoundingMode.HALF_UP);
        System.out.println("naive: 20.00 / 3 = " + perUnit + " per unit, 3 returns = "
                + perUnit.multiply(BigDecimal.valueOf(3)) + " (one paisa more than paid)");
        returnAndPrint(service, "O-2", List.of(new ReturnLine("sku-SOCK", 1)), "wrong colour");
        clock.set(at("2026-12-15T11:00"));
        returnAndPrint(service, "O-2", List.of(new ReturnLine("sku-SOCK", 1)), "wrong colour");
        clock.set(at("2026-12-16T11:00"));
        returnAndPrint(service, "O-2", List.of(new ReturnLine("sku-SOCK", 1)), "wrong colour");

        System.out.println("== Rejected returns ==");
        expectError("too many", () -> service.returnItems("O-1", cust1, List.of(new ReturnLine("sku-PEN", 5)), "x"));
        expectError("same sku twice", () -> service.returnItems("O-1", cust1,
                List.of(new ReturnLine("sku-PEN", 2), new ReturnLine("sku-PEN", 1)), "x"));
        expectError("unknown sku", () -> service.returnItems("O-1", cust1, List.of(new ReturnLine("sku-HAT", 1)), "x"));
        expectError("not the buyer", () -> service.returnItems("O-1", seller, List.of(new ReturnLine("sku-BAG", 1)), "x"));
        expectError("before delivery", () -> service.returnItems("O-4", cust1, List.of(new ReturnLine("sku-PEN", 1)), "x"));
        expectError("discount > items", () -> service.place("cust-1", List.of(line("sku-PEN", 1, "10")), new BigDecimal("11"), ZERO));

        System.out.println("== Window boundary: delivered Sat 12 Dec 14:00, 7 days ==");
        clock.set(at("2026-12-19T14:00"));
        returnAndPrint(service, "O-1", List.of(new ReturnLine("sku-PEN", 2), new ReturnLine("sku-BAG", 1),
                new ReturnLine("sku-MUG", 1)), "do not need it");
        expectError("late (O-3 delivered Fri 18:00)", () -> service.returnItems("O-3",
                new Actor(Role.CUSTOMER, "cust-2"), List.of(new ReturnLine("sku-TAPE", 1)), "x"));
        expectError("after full return", () -> service.returnItems("O-1", cust1, List.of(new ReturnLine("sku-BAG", 1)), "x"));

        System.out.println("== Level 2 still holds ==");
        Optional<Refund> lost = service.cancel("O-4", seller, "parcel lost in transit");
        System.out.println("O-4 " + service.get("O-4").status() + ", refund " + lost.map(Refund::amount).orElse(ZERO)
                + " (shipping included)");
    }
}
```

```output
== Pricing, computed once at placement ==
O-1 items 1429.00 - discount 100.00 + shipping 49.00 = paid 1378.00
  sku-PEN  x3  line   30.00  discount share  2.10  net   27.90
  sku-BAG  x1  line  899.00  discount share 62.91  net  836.09
  sku-MUG  x2  line  500.00  discount share 34.99  net  465.01
O-2 items 30.00 - discount 10.00 + shipping 40.00 = paid 60.00
  sku-SOCK x3  line   30.00  discount share 10.00  net   20.00
== Partial returns ==
Mon 14 Dec 11:00 O-1 return sku-PEN x1 sku-MUG x1 -> R-1 241.80, PARTIALLY_RETURNED, refunded so far 241.80 of 1378.00
== The paisa edge case: 3 socks, net 20.00 ==
naive: 20.00 / 3 = 6.67 per unit, 3 returns = 20.01 (one paisa more than paid)
Mon 14 Dec 11:00 O-2 return sku-SOCK x1 -> R-2 6.66, PARTIALLY_RETURNED, refunded so far 6.66 of 60.00
Tue 15 Dec 11:00 O-2 return sku-SOCK x1 -> R-3 6.67, PARTIALLY_RETURNED, refunded so far 13.33 of 60.00
Wed 16 Dec 11:00 O-2 return sku-SOCK x1 -> R-4 46.67, RETURNED, refunded so far 60.00 of 60.00
== Rejected returns ==
too many: ValidationException - O-1: sku-PEN has 2 left to return, asked 5
same sku twice: ValidationException - sku-PEN appears twice, merge the quantities
unknown sku: ValidationException - O-1: no line with sku-HAT
not the buyer: NotAllowedException - seller:seller-9 cannot return items of O-1
before delivery: IllegalTransitionException - O-4: SHIPPED -> PARTIALLY_RETURNED is not allowed
discount > items: ValidationException - discount 11.00 is more than items total 10.00
== Window boundary: delivered Sat 12 Dec 14:00, 7 days ==
Sat 19 Dec 14:00 O-1 return sku-PEN x2 sku-BAG x1 sku-MUG x1 -> R-5 1136.20, RETURNED, refunded so far 1378.00 of 1378.00
late (O-3 delivered Fri 18:00): NotAllowedException - O-3: return window closed at Fri 18 Dec 18:00
after full return: ValidationException - O-1: sku-BAG has 0 left to return, asked 1
== Level 2 still holds ==
O-4 CANCELLED, refund 60.00 (shipping included)
```

### Walkthrough

- Pricing table upar wale hand calculation se match karti hai: shares 2.10 + 62.91 + 34.99 = 100.00.
- Mon 14 Dec: 1 PEN (27.90 ka 1/3 = 9.30) + 1 MUG (232.50) = 241.80, state PARTIALLY_RETURNED, shipping nahi.
- Socks: net 20.00, teen alag returns 6.66, 6.67, 6.67. Teesra return order ko RETURNED banata hai, isliye shipping 40.00 bhi jud ke 46.67. Total 60.00 = paid, ek paisa bhi zyada nahi. Naive line 20.01 dikhati hai.
- Agar naive rounding hoti toh kya hota? Teesre return pe total 60.01 banta aur `addRefund` ka invariant `IllegalStateException` phenkta: customer ka jaayaz return atak jaata. Invariant bachata hai, par sahi hisaab maths se aana chahiye, guard se nahi.
- "too many": PEN ki 3 mein se 1 return ho chuki, 2 bachi. "same sku twice" ek request mein ek sku do baar, merge karne ko bola.
- Sat 19 Dec 14:00 exactly window ka aakhri moment hai (Sat 12 Dec 14:00 + 7 din): return allowed. PEN 2 units = 27.90 - 9.30 = 18.60, BAG 836.09, MUG 232.51, shipping 49.00: 1136.20. Total refunds 241.80 + 1136.20 = 1378.00 = paid.
- O-3 Fri 11 Dec 18:00 deliver hua tha, window Fri 18 Dec 18:00 pe band, Sat ko reject.
- O-4 (SHIPPED) ka seller cancel: refund 60.00, jisme shipping 40.00 shamil hai. Level 2 ka rule bina chhue chala.

::: warn
Sabse common bug: return ke waqt `unitPrice × qty` refund kar dena. Discount wale order pe customer ko jitna diya usse zyada wapas mil jaata hai (coupon "free" ho jaata hai). Doosra bug: har return pe per-unit amount ko alag round karna. Ek return pe ek paisa, lakhon returns pe hazaaron rupaye, aur finance reconciliation kabhi match nahi karta.
:::

## Level 4: audit history and replay

::: interview
"Support team ko har order ki poori history chahiye: kab kya hua, kisne kiya, kitna paisa gaya. Aur koi customer kahe 'maine cancel kiya tha', toh dikhna chahiye ki attempt hua tha ya nahi. History se current state dobara ban sake, aisa kuch?"
:::

### Kya badla aur kyun

1. **`OrderEvent` record**: version, time, actor, action, outcome, from → to, amount, note, returned lines. Record hai, toh immutable; `lines` `List.copyOf` se. `Order.history()` bhi `List.copyOf` deta hai, toh bahar koi event jod ya badal nahi sakta. Version order ki history mein position hai (1, 2, 3, ...): Level 4 se aage optimistic locking ka base bhi yahi banega.

2. **Kya record karna hai: decision.** Har successful change APPLIED event hai (place, pay, pack, ship, deliver, cancel, return), aur amount us event ka paisa (pay pe total, cancel/return pe refund). Business rule se reject hue attempts bhi REJECTED event ke roop mein same history mein, kyunki support ka sawaal "customer ne cancel try kiya tha?" ka jawab yahi hai. Do cheezein record nahi karte: (a) bina reason ya khaali request jaisi malformed input, jo order tak pahunchne se pehle boundary pe reject hoti hai (wo API layer ka log hai), aur (b) unknown order id (kis order ki history mein likhein?).

3. **Ek darwaza: `command(id, actor, action, body)`.** Order ka lock lo, body chalao; `OrderException` aaye toh REJECTED event likho aur rethrow. Successful body apna APPLIED event khud likhti hai, kyunki sirf use pata hai ki target state aur amount kya tha. Level 1 ka `OrderException` base type yahin kaam aaya: ek `catch` mein saare business-rule failures.

4. **API ka ek honest badlav**: `pay`, `pack`, `ship`, `deliver` ab `Actor` lete hain. Audit ko "kisne kiya" chahiye aur wo code guess nahi kar sakta. Logic ke andar kuch nahi badla, sirf parameter juda.

5. **Replay (event-sourcing-lite)**: `replay(events)` APPLIED events ko fold karke `Snapshot(status, paid, refunded, returned)` banata hai, REJECTED ko skip. Har event ka `from` pichhle event ke `to` se match hona chahiye, warna history toot gayi hai aur replay exception deta hai. Live order ka `snapshot()` aur replay ka result `equals` se compare. Yahan state abhi bhi source of truth hai; events uske saath likhe jaate hain aur replay ek consistency check hai. Events ko hi source of truth banana neeche wale section mein discuss kiya hai.

6. **Thread safety: ek lock per order.** `command` order object pe `synchronized` hai, toh ek order pe check, paisa aur event ek saath atomic hote hain. Ek ship aur ek cancel race karein toh jo pehle lock le wo jeetega, doosra naye state ko dekh ke reject hoga. Alag orders ke commands parallel chalte hain; ek global lock poore system ko ek queue bana deta.

Race ka demo: ek PACKED order, 8 threads (4 ship, 4 customer cancel), ek `CountDownLatch` se ek saath shuru. Kaun jeetega ye fix nahi hai, isliye print sirf wo hota hai jo har run mein guaranteed hai: 1 applied, 7 rejected, 7 REJECTED events, aur winner ke hisaab se state aur refund consistent.

`LineItem`, `CancellationPolicy`, `prorate`, `netOfFirst`, return window, shipping rule aur `MutableClock` Level 3 jaise hi hain.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;

public class Main {

    /** Level 3 adds the two return states. PARTIALLY_RETURNED may repeat: one more partial return. */
    enum OrderStatus {
        CREATED, PAID, PACKED, SHIPPED, DELIVERED, PARTIALLY_RETURNED, RETURNED, CANCELLED;

        Set<OrderStatus> next() {
            return switch (this) {
                case CREATED -> EnumSet.of(PAID, CANCELLED);
                case PAID -> EnumSet.of(PACKED, CANCELLED);
                case PACKED -> EnumSet.of(SHIPPED, CANCELLED);
                case SHIPPED -> EnumSet.of(DELIVERED, CANCELLED);   // seller only, e.g. parcel lost in transit
                case DELIVERED, PARTIALLY_RETURNED -> EnumSet.of(PARTIALLY_RETURNED, RETURNED);
                case RETURNED, CANCELLED -> EnumSet.noneOf(OrderStatus.class);
            };
        }

        boolean canMoveTo(OrderStatus target) { return next().contains(target); }
    }

    static class OrderException extends RuntimeException {
        OrderException(String message) { super(message); }
    }
    static final class ValidationException extends OrderException {
        ValidationException(String message) { super(message); }
    }
    static final class IllegalTransitionException extends OrderException {
        IllegalTransitionException(String message) { super(message); }
    }
    /** The move exists in the state machine, but this actor may not make it now. */
    static final class NotAllowedException extends OrderException {
        NotAllowedException(String message) { super(message); }
    }

    enum Role { CUSTOMER, SELLER, SYSTEM }

    record Actor(Role role, String id) {
        @Override public String toString() { return role.name().toLowerCase(Locale.ROOT) + ":" + id; }
    }

    record Refund(String id, String orderId, BigDecimal amount, String reason, Instant at) {}

    record ReturnLine(String sku, int qty) {}

    enum Action { PLACE, PAY, PACK, SHIP, DELIVER, CANCEL, RETURN }
    enum Outcome { APPLIED, REJECTED }

    /** One immutable fact about an order. version = position in the order's history, starting at 1. */
    record OrderEvent(int version, Instant at, Actor actor, Action action, Outcome outcome, OrderStatus from,
                      OrderStatus to, BigDecimal amount, String note, List<ReturnLine> lines) {
        OrderEvent {
            Objects.requireNonNull(at, "at");
            Objects.requireNonNull(actor, "actor");
            lines = List.copyOf(lines);
        }
    }

    /** What we compare: live order versus the state rebuilt from events. */
    record Snapshot(OrderStatus status, BigDecimal paid, BigDecimal refunded, Map<String, Integer> returned) {}

    /** Folds APPLIED events into a Snapshot. REJECTED events are audit only: they changed nothing. */
    static Snapshot replay(List<OrderEvent> events) {
        OrderStatus status = null;
        BigDecimal paid = ZERO, refunded = ZERO;
        Map<String, Integer> returned = new TreeMap<>();
        for (OrderEvent e : events) {
            if (e.outcome() == Outcome.REJECTED) continue;
            if (e.from() != status)
                throw new IllegalStateException("v" + e.version() + " starts from " + e.from() + " but replay is at " + status);
            status = e.to();
            switch (e.action()) {
                case PAY -> paid = e.amount();
                case CANCEL, RETURN -> refunded = refunded.add(e.amount());
                default -> { }
            }
            for (ReturnLine r : e.lines()) returned.merge(r.sku(), r.qty(), Integer::sum);
        }
        return new Snapshot(status, paid, refunded, returned);
    }

    record LineItem(String sku, int qty, BigDecimal unitPrice) {
        LineItem {
            if (sku == null || sku.isBlank()) throw new ValidationException("sku is required");
            if (qty <= 0) throw new ValidationException(sku + ": quantity must be positive, got " + qty);
            Objects.requireNonNull(unitPrice, "unitPrice");
            if (unitPrice.signum() < 0) throw new ValidationException(sku + ": price cannot be negative");
            if (unitPrice.stripTrailingZeros().scale() > 2)
                throw new ValidationException(sku + ": price " + unitPrice.toPlainString() + " has more than 2 decimals");
            unitPrice = unitPrice.setScale(2, RoundingMode.UNNECESSARY);
        }

        BigDecimal lineTotal() { return unitPrice.multiply(BigDecimal.valueOf(qty)); }
    }

    static final BigDecimal ZERO = new BigDecimal("0.00");

    static long paise(BigDecimal amount) { return amount.movePointRight(2).longValueExact(); }
    static BigDecimal rupees(long paise) { return BigDecimal.valueOf(paise, 2); }

    static BigDecimal validMoney(BigDecimal amount, String name) {
        Objects.requireNonNull(amount, name);
        if (amount.signum() < 0) throw new ValidationException(name + " cannot be negative");
        if (amount.stripTrailingZeros().scale() > 2) throw new ValidationException(name + " has more than 2 decimals");
        return amount.setScale(2, RoundingMode.UNNECESSARY);
    }

    /**
     * Splits amount across weights in proportion, in whole paise. Every part is rounded down, then the
     * leftover paise go one each to the parts with the largest remainders, so the parts always add up exactly.
     */
    static long[] prorate(long amount, long[] weights) {
        long totalWeight = Arrays.stream(weights).sum();
        long[] parts = new long[weights.length];
        long[] remainders = new long[weights.length];
        long given = 0;
        for (int i = 0; i < weights.length; i++) {
            long scaled = Math.multiplyExact(amount, weights[i]);
            parts[i] = scaled / totalWeight;
            remainders[i] = scaled % totalWeight;
            given += parts[i];
        }
        Integer[] order = new Integer[weights.length];
        for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> remainders[a] != remainders[b] ? Long.compare(remainders[b], remainders[a]) : a - b);
        for (int k = 0; k < amount - given; k++) parts[order[k]]++;
        return parts;
    }

    static final class Order {
        private final String id;
        private final String customerId;
        private final List<LineItem> items;
        private final BigDecimal itemsTotal;
        private final BigDecimal discount;
        private final BigDecimal shippingFee;
        private final BigDecimal total;              // items - discount + shipping, computed once
        private final long[] discountShare;          // paise per line, adds up to the discount exactly
        private final long[] netPaise;               // what the customer really paid per line
        private final Map<String, Integer> returned = new HashMap<>();
        private final Map<OrderStatus, Instant> reachedAt = new EnumMap<>(OrderStatus.class);
        private final List<Refund> refunds = new ArrayList<>();
        private final List<OrderEvent> history = new ArrayList<>();   // append-only
        private OrderStatus status = OrderStatus.CREATED;
        private BigDecimal amountPaid = ZERO;
        private BigDecimal cancellationFee = ZERO;
        private String cancelReason;

        Order(String id, String customerId, List<LineItem> items, BigDecimal discount, BigDecimal shippingFee, Instant placedAt) {
            this.id = id;
            this.customerId = customerId;
            this.items = List.copyOf(items);
            this.itemsTotal = this.items.stream().map(LineItem::lineTotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2, RoundingMode.UNNECESSARY);
            this.discount = discount;
            this.shippingFee = shippingFee;
            this.total = itemsTotal.subtract(discount).add(shippingFee);
            long[] lineTotals = this.items.stream().mapToLong(li -> paise(li.lineTotal())).toArray();
            this.discountShare = itemsTotal.signum() == 0 ? new long[lineTotals.length] : prorate(paise(discount), lineTotals);
            this.netPaise = new long[lineTotals.length];
            for (int i = 0; i < lineTotals.length; i++) netPaise[i] = lineTotals[i] - discountShare[i];
            reachedAt.put(OrderStatus.CREATED, placedAt);
        }

        BigDecimal itemsTotal() { return itemsTotal; }
        BigDecimal discount() { return discount; }
        BigDecimal shippingFee() { return shippingFee; }
        BigDecimal discountShare(int line) { return rupees(discountShare[line]); }
        BigDecimal net(int line) { return rupees(netPaise[line]); }
        synchronized int returnedQty(String sku) { return returned.getOrDefault(sku, 0); }
        synchronized List<OrderEvent> history() { return List.copyOf(history); }

        synchronized void log(Instant at, Actor by, Action action, Outcome outcome, OrderStatus from, OrderStatus to,
                              BigDecimal amount, String note, List<ReturnLine> lines) {
            history.add(new OrderEvent(history.size() + 1, at, by, action, outcome, from, to, amount, note, lines));
        }

        synchronized Snapshot snapshot() {
            return new Snapshot(status, amountPaid, refundedTotal(), new TreeMap<>(returned));
        }

        int lineOf(String sku) {
            for (int i = 0; i < items.size(); i++) if (items.get(i).sku().equals(sku)) return i;
            throw new ValidationException(id + ": no line with " + sku);
        }

        /**
         * Net amount of the first n units of a line, rounded down to the paisa, and exactly the line's net when
         * n == qty. Refund for a return = netOfFirst(after) - netOfFirst(before): the sum over all returns of a
         * line is the line's net, never a paisa more.
         */
        long netOfFirst(int line, int units) {
            return netPaise[line] * units / items.get(line).qty();
        }

        synchronized void recordReturn(List<ReturnLine> lines) {
            for (ReturnLine r : lines) returned.merge(r.sku(), r.qty(), Integer::sum);
        }

        String id() { return id; }
        String customerId() { return customerId; }
        List<LineItem> items() { return items; }
        BigDecimal total() { return total; }
        synchronized OrderStatus status() { return status; }
        synchronized Instant reachedAt(OrderStatus s) { return reachedAt.get(s); }
        synchronized BigDecimal amountPaid() { return amountPaid; }
        synchronized BigDecimal cancellationFee() { return cancellationFee; }
        synchronized String cancelReason() { return cancelReason; }
        synchronized List<Refund> refunds() { return List.copyOf(refunds); }

        synchronized BigDecimal refundedTotal() {
            return refunds.stream().map(Refund::amount).reduce(ZERO, BigDecimal::add);
        }

        synchronized void requireCanMoveTo(OrderStatus target) {
            if (!status.canMoveTo(target))
                throw new IllegalTransitionException(id + ": " + status + " -> " + target + " is not allowed");
        }

        synchronized void moveTo(OrderStatus target, Instant at) {
            requireCanMoveTo(target);
            status = target;
            reachedAt.put(target, at);
        }

        synchronized void recordPayment(BigDecimal amount) { amountPaid = amount; }

        synchronized void recordCancellation(String reason, BigDecimal fee) {
            cancelReason = reason;
            cancellationFee = fee;
        }

        /** Invariant: we never give back more than we took. */
        synchronized void addRefund(Refund r) {
            if (refundedTotal().add(r.amount()).compareTo(amountPaid) > 0)
                throw new IllegalStateException(id + ": refunds would exceed amount paid " + amountPaid);
            refunds.add(r);
        }
    }

    /** Who may cancel when, and what it costs. Rules are data in one place, not if-else spread over the service. */
    static final class CancellationPolicy {
        private static final Set<OrderStatus> CUSTOMER_MAY_CANCEL =
                EnumSet.of(OrderStatus.CREATED, OrderStatus.PAID, OrderStatus.PACKED);
        private final BigDecimal packedFee;

        CancellationPolicy(BigDecimal packedFee) {
            if (packedFee.signum() < 0) throw new ValidationException("fee cannot be negative");
            this.packedFee = packedFee.setScale(2, RoundingMode.UNNECESSARY);
        }

        void check(Order o, Actor by) {
            if (by.role() != Role.CUSTOMER) return;   // seller and system may cancel any time the enum allows
            if (!by.id().equals(o.customerId()))
                throw new NotAllowedException(by + " cannot cancel " + o.id() + " (belongs to " + o.customerId() + ")");
            if (!CUSTOMER_MAY_CANCEL.contains(o.status()))
                throw new NotAllowedException(o.id() + ": customer cannot cancel once " + o.status() + ", raise a return after delivery");
        }

        /** Flat fee once the order is packed, only for customer cancels, never more than what was paid. */
        BigDecimal feeFor(OrderStatus from, Actor by, BigDecimal paid) {
            if (by.role() != Role.CUSTOMER || from != OrderStatus.PACKED) return ZERO;
            return packedFee.min(paid);
        }
    }

    static final class OrderService {
        private final Clock clock;
        private final CancellationPolicy cancellation;
        private final Duration returnWindow;
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();
        private final AtomicLong refundSeq = new AtomicLong();

        OrderService(Clock clock, CancellationPolicy cancellation, Duration returnWindow) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.cancellation = Objects.requireNonNull(cancellation, "cancellation");
            this.returnWindow = Objects.requireNonNull(returnWindow, "returnWindow");
        }

        /** The Level 1 call still works: no discount, free shipping. */
        Order place(String customerId, List<LineItem> items) { return place(customerId, items, ZERO, ZERO); }

        Order place(String customerId, List<LineItem> items, BigDecimal discount, BigDecimal shippingFee) {
            if (customerId == null || customerId.isBlank()) throw new ValidationException("customerId is required");
            if (items == null || items.isEmpty()) throw new ValidationException("an order needs at least one line item");
            Set<String> skus = new HashSet<>();
            for (LineItem li : items)
                if (!skus.add(li.sku())) throw new ValidationException(li.sku() + " appears twice, merge the quantities");
            BigDecimal d = validMoney(discount, "discount");
            BigDecimal ship = validMoney(shippingFee, "shipping fee");
            BigDecimal itemsTotal = items.stream().map(LineItem::lineTotal).reduce(ZERO, BigDecimal::add);
            if (d.compareTo(itemsTotal) > 0) throw new ValidationException("discount " + d + " is more than items total " + itemsTotal);
            Instant now = clock.instant();
            Order o = new Order("O-" + seq.incrementAndGet(), customerId, items, d, ship, now);
            o.log(now, new Actor(Role.CUSTOMER, customerId), Action.PLACE, Outcome.APPLIED, null, OrderStatus.CREATED,
                    o.total(), "", List.of());
            orders.put(o.id(), o);
            return o;
        }

        /**
         * Every command on an existing order runs here: one lock per order, and a rule failure is written to the
         * history as REJECTED before it is rethrown. Successful commands log their own APPLIED event.
         */
        private <T> T command(String id, Actor by, Action action, Function<Order, T> body) {
            Order o = get(id);
            synchronized (o) {
                OrderStatus from = o.status();
                try {
                    return body.apply(o);
                } catch (OrderException e) {
                    o.log(clock.instant(), by, action, Outcome.REJECTED, from, null, ZERO, e.getMessage(), List.of());
                    throw e;
                }
            }
        }

        private Void advance(Order o, Actor by, Action action, OrderStatus target, BigDecimal amount) {
            OrderStatus from = o.status();
            Instant now = clock.instant();
            o.moveTo(target, now);
            o.log(now, by, action, Outcome.APPLIED, from, target, amount, "", List.of());
            return null;
        }

        void pay(String id, Actor by) {
            command(id, by, Action.PAY, o -> {
                advance(o, by, Action.PAY, OrderStatus.PAID, o.total());
                o.recordPayment(o.total());
                return null;
            });
        }

        void pack(String id, Actor by) { command(id, by, Action.PACK, o -> advance(o, by, Action.PACK, OrderStatus.PACKED, ZERO)); }
        void ship(String id, Actor by) { command(id, by, Action.SHIP, o -> advance(o, by, Action.SHIP, OrderStatus.SHIPPED, ZERO)); }
        void deliver(String id, Actor by) { command(id, by, Action.DELIVER, o -> advance(o, by, Action.DELIVER, OrderStatus.DELIVERED, ZERO)); }

        /** Returns the refund, or empty when nothing is owed (unpaid order, or fee ate the whole amount). */
        Optional<Refund> cancel(String id, Actor by, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("a cancellation reason is required");
            return command(id, by, Action.CANCEL, o -> {
                o.requireCanMoveTo(OrderStatus.CANCELLED);
                cancellation.check(o, by);
                OrderStatus from = o.status();
                BigDecimal fee = cancellation.feeFor(from, by, o.amountPaid());
                BigDecimal owed = o.amountPaid().subtract(fee);
                Instant now = clock.instant();
                o.moveTo(OrderStatus.CANCELLED, now);
                o.recordCancellation(reason, fee);
                Refund r = null;
                if (owed.signum() > 0) {
                    r = new Refund("R-" + refundSeq.incrementAndGet(), id, owed, reason, now);
                    o.addRefund(r);
                }
                o.log(now, by, Action.CANCEL, Outcome.APPLIED, from, OrderStatus.CANCELLED, owed,
                        fee.signum() > 0 ? reason + ", fee " + fee : reason, List.of());
                return Optional.ofNullable(r);
            });
        }

        /**
         * Customer returns some units after delivery, within the window. Refund = pro-rated net of the returned
         * units; the shipping fee comes back only with the return that makes the order fully returned.
         */
        Refund returnItems(String id, Actor by, List<ReturnLine> lines, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("a return reason is required");
            if (lines == null || lines.isEmpty()) throw new ValidationException("nothing to return");
            return command(id, by, Action.RETURN, o -> {
                if (by.role() != Role.CUSTOMER || !by.id().equals(o.customerId()))
                    throw new NotAllowedException(by + " cannot return items of " + id);
                long refundPaise = 0;
                Map<String, Integer> asked = new HashMap<>();
                for (ReturnLine r : lines) {
                    int line = o.lineOf(r.sku());
                    if (asked.containsKey(r.sku())) throw new ValidationException(r.sku() + " appears twice, merge the quantities");
                    int before = o.returnedQty(r.sku());
                    int left = o.items().get(line).qty() - before;
                    if (r.qty() <= 0 || r.qty() > left)
                        throw new ValidationException(id + ": " + r.sku() + " has " + left + " left to return, asked " + r.qty());
                    asked.merge(r.sku(), r.qty(), Integer::sum);
                    refundPaise += o.netOfFirst(line, before + r.qty()) - o.netOfFirst(line, before);
                }
                boolean everything = o.items().stream()
                        .allMatch(li -> o.returnedQty(li.sku()) + asked.getOrDefault(li.sku(), 0) == li.qty());
                OrderStatus target = everything ? OrderStatus.RETURNED : OrderStatus.PARTIALLY_RETURNED;
                o.requireCanMoveTo(target);
                Instant now = clock.instant();
                Instant closes = o.reachedAt(OrderStatus.DELIVERED).plus(returnWindow);
                if (now.isAfter(closes)) throw new NotAllowedException(id + ": return window closed at " + show(closes));
                if (everything) refundPaise += paise(o.shippingFee());
                Refund refund = new Refund("R-" + refundSeq.incrementAndGet(), id, rupees(refundPaise), reason, now);
                o.addRefund(refund);   // throws if it would exceed amount paid: the last line of defence
                OrderStatus from = o.status();
                o.recordReturn(lines);
                o.moveTo(target, now);
                o.log(now, by, Action.RETURN, Outcome.APPLIED, from, target, refund.amount(), reason, lines);
                return refund;
            });
        }

        Order get(String id) {
            Order o = orders.get(id);
            if (o == null) throw new NoSuchElementException("No order " + id);
            return o;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }
    static LineItem line(String sku, int qty, String price) { return new LineItem(sku, qty, new BigDecimal(price)); }

    static void printHistory(Order o) {
        for (OrderEvent e : o.history()) {
            String move = (e.from() == null ? "-" : e.from()) + " -> " + (e.to() == null ? "-" : e.to());
            String lines = e.lines().isEmpty() ? "" : " " + e.lines().stream().map(l -> l.sku() + " x" + l.qty()).toList();
            String row = String.format("  v%-2d %s %-15s %-7s %-8s %-32s %7s  %s%s", e.version(), show(e.at()), e.actor(),
                    e.action(), e.outcome(), move, e.amount(), e.note(), lines);
            System.out.println(row.stripTrailing());
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + (e.getMessage() == null ? "" : " - " + e.getMessage()));
        }
    }

    static List<ReturnLine> ret(String sku, int qty) { return List.of(new ReturnLine(sku, qty)); }

    public static void main(String[] args) throws InterruptedException {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        OrderService service = new OrderService(clock, new CancellationPolicy(new BigDecimal("50")), Duration.ofDays(7));
        Actor cust1 = new Actor(Role.CUSTOMER, "cust-1");
        Actor cust2 = new Actor(Role.CUSTOMER, "cust-2");
        Actor seller = new Actor(Role.SELLER, "seller-9");
        Actor payments = new Actor(Role.SYSTEM, "payments");
        Actor courier = new Actor(Role.SYSTEM, "courier");

        service.place("cust-1", List.of(line("sku-PEN", 3, "10"), line("sku-BAG", 1, "899"), line("sku-MUG", 2, "250")),
                new BigDecimal("100"), new BigDecimal("49"));                                          // O-1
        clock.set(at("2026-12-11T10:05"));
        service.pay("O-1", payments);
        clock.set(at("2026-12-11T16:00"));
        service.pack("O-1", seller);
        clock.set(at("2026-12-12T09:30"));
        service.ship("O-1", seller);
        clock.set(at("2026-12-12T11:00"));
        expectError("cancel after ship", () -> service.cancel("O-1", cust1, "too slow"));
        clock.set(at("2026-12-12T14:00"));
        service.deliver("O-1", courier);
        clock.set(at("2026-12-14T11:00"));
        service.returnItems("O-1", cust1, List.of(new ReturnLine("sku-PEN", 1), new ReturnLine("sku-MUG", 1)), "too small");
        clock.set(at("2026-12-14T11:05"));
        expectError("too many", () -> service.returnItems("O-1", cust1, ret("sku-PEN", 5), "changed my mind"));

        clock.set(at("2026-12-15T10:00"));
        service.place("cust-2", List.of(line("sku-TAPE", 3, "10.10")), ZERO, new BigDecimal("40"));   // O-2
        service.pay("O-2", payments);
        clock.set(at("2026-12-15T13:00"));
        service.pack("O-2", seller);
        clock.set(at("2026-12-15T13:30"));
        service.cancel("O-2", cust2, "changed my mind");

        clock.set(at("2026-12-19T14:00"));
        service.returnItems("O-1", cust1, List.of(new ReturnLine("sku-PEN", 2), new ReturnLine("sku-BAG", 1),
                new ReturnLine("sku-MUG", 1)), "do not need it");

        System.out.println("== History of O-1 ==");
        printHistory(service.get("O-1"));
        System.out.println("== History of O-2 ==");
        printHistory(service.get("O-2"));

        System.out.println("== Replay ==");
        for (String id : List.of("O-1", "O-2")) {
            Order o = service.get(id);
            Snapshot rebuilt = replay(o.history());
            System.out.println(id + " live    " + o.snapshot());
            System.out.println(id + " replay  " + rebuilt + "  matches: " + rebuilt.equals(o.snapshot()));
        }

        System.out.println("== History is read-only ==");
        expectError("add to history", () -> service.get("O-1").history().add(null));
        expectError("edit event lines", () -> service.get("O-1").history().get(6).lines().add(new ReturnLine("sku-BAG", 9)));

        System.out.println("== Race: 4 ships and 4 customer cancels on one PACKED order ==");
        service.place("cust-1", List.of(line("sku-INK", 1, "500")));                                  // O-3
        service.pay("O-3", payments);
        service.pack("O-3", seller);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger applied = new AtomicInteger(), rejected = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            boolean ship = i % 2 == 0;
            threads.add(new Thread(() -> {
                try {
                    start.await();
                    if (ship) service.ship("O-3", seller);
                    else service.cancel("O-3", cust1, "found it cheaper");
                    applied.incrementAndGet();
                } catch (OrderException e) {
                    rejected.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
        }
        threads.forEach(Thread::start);
        start.countDown();
        for (Thread t : threads) t.join();
        Order o3 = service.get("O-3");
        long rejectedEvents = o3.history().stream().filter(e -> e.outcome() == Outcome.REJECTED).count();
        boolean oneWinner = o3.status() == OrderStatus.SHIPPED ? o3.refunds().isEmpty()
                : o3.status() == OrderStatus.CANCELLED && o3.refunds().size() == 1;
        System.out.println("attempts 8, applied " + applied.get() + ", rejected " + rejected.get());
        System.out.println("REJECTED events in history: " + rejectedEvents + ", total events: " + o3.history().size());
        System.out.println("one consistent winner (shipped with no refund, or cancelled with one refund): " + oneWinner);
        System.out.println("replay matches: " + replay(o3.history()).equals(o3.snapshot()));
    }
}
```

```output
cancel after ship: NotAllowedException - O-1: customer cannot cancel once SHIPPED, raise a return after delivery
too many: ValidationException - O-1: sku-PEN has 2 left to return, asked 5
== History of O-1 ==
  v1  Fri 11 Dec 10:00 customer:cust-1 PLACE   APPLIED  - -> CREATED                     1378.00
  v2  Fri 11 Dec 10:05 system:payments PAY     APPLIED  CREATED -> PAID                  1378.00
  v3  Fri 11 Dec 16:00 seller:seller-9 PACK    APPLIED  PAID -> PACKED                      0.00
  v4  Sat 12 Dec 09:30 seller:seller-9 SHIP    APPLIED  PACKED -> SHIPPED                   0.00
  v5  Sat 12 Dec 11:00 customer:cust-1 CANCEL  REJECTED SHIPPED -> -                        0.00  O-1: customer cannot cancel once SHIPPED, raise a return after delivery
  v6  Sat 12 Dec 14:00 system:courier  DELIVER APPLIED  SHIPPED -> DELIVERED                0.00
  v7  Mon 14 Dec 11:00 customer:cust-1 RETURN  APPLIED  DELIVERED -> PARTIALLY_RETURNED   241.80  too small [sku-PEN x1, sku-MUG x1]
  v8  Mon 14 Dec 11:05 customer:cust-1 RETURN  REJECTED PARTIALLY_RETURNED -> -             0.00  O-1: sku-PEN has 2 left to return, asked 5
  v9  Sat 19 Dec 14:00 customer:cust-1 RETURN  APPLIED  PARTIALLY_RETURNED -> RETURNED   1136.20  do not need it [sku-PEN x2, sku-BAG x1, sku-MUG x1]
== History of O-2 ==
  v1  Tue 15 Dec 10:00 customer:cust-2 PLACE   APPLIED  - -> CREATED                       70.30
  v2  Tue 15 Dec 10:00 system:payments PAY     APPLIED  CREATED -> PAID                    70.30
  v3  Tue 15 Dec 13:00 seller:seller-9 PACK    APPLIED  PAID -> PACKED                      0.00
  v4  Tue 15 Dec 13:30 customer:cust-2 CANCEL  APPLIED  PACKED -> CANCELLED                20.30  changed my mind, fee 50.00
== Replay ==
O-1 live    Snapshot[status=RETURNED, paid=1378.00, refunded=1378.00, returned={sku-BAG=1, sku-MUG=2, sku-PEN=3}]
O-1 replay  Snapshot[status=RETURNED, paid=1378.00, refunded=1378.00, returned={sku-BAG=1, sku-MUG=2, sku-PEN=3}]  matches: true
O-2 live    Snapshot[status=CANCELLED, paid=70.30, refunded=20.30, returned={}]
O-2 replay  Snapshot[status=CANCELLED, paid=70.30, refunded=20.30, returned={}]  matches: true
== History is read-only ==
add to history: UnsupportedOperationException
edit event lines: UnsupportedOperationException
== Race: 4 ships and 4 customer cancels on one PACKED order ==
attempts 8, applied 1, rejected 7
REJECTED events in history: 7, total events: 11
one consistent winner (shipped with no refund, or cancelled with one refund): true
replay matches: true
```

### Walkthrough

- O-1 ki history: v5 pe customer ka cancel REJECTED (SHIPPED ke baad), v8 pe 5 PEN ka return REJECTED. Dono ne state nahi badla, isliye v6 ka `from` SHIPPED aur v9 ka `from` PARTIALLY_RETURNED hai.
- Amounts: v2 pe 1378.00 aaya, v7 + v9 pe 241.80 + 1136.20 = 1378.00 gaya.
- O-2: TAPE 30.30 + shipping 40.00 = 70.30. PACKED pe customer cancel: fee 50.00, refund 20.30. Fee note mein dikh raha hai.
- Replay: dono orders ka rebuilt snapshot live snapshot ke barabar hai. Returned map `TreeMap` hai, isliye print sorted aur deterministic.
- History read-only: list mein `add` aur event ki `lines` mein `add` dono `UnsupportedOperationException`.
- Race: 8 attempts, exactly 1 applied. Ship jeeta toh baaki ship "SHIPPED -> SHIPPED" aur cancels customer policy pe reject; cancel jeeta toh baaki sab "CANCELLED -> ..." pe reject. Total events 3 (place, pay, pack) + 1 + 7 = 11, aur replay phir bhi match karta hai.

::: warn
Lock ke bina ye race asli bug hai: thread A check karta hai "PACKED hai, cancel allowed", thread B check karta hai "PACKED hai, ship allowed", dono change karte hain. Result: order SHIPPED dikhta hai aur refund bhi chala gaya. Check-then-act hamesha ek hi lock ke andar, aur event bhi usi lock mein likho, warna history ka order state ke order se alag ho sakta hai.
:::

## Events as the source of truth?

::: interview
"Tumhare paas events hain hi. Toh state store hi kyun karna? Sirf events rakho aur state replay se banao."
:::

Abhi hamara design "state + audit log" hai: order ka current state source of truth hai, events saath mein likhe jaate hain. Event sourcing mein ulta hota hai: **sirf events** store hote hain, aur state hamesha unhe replay (fold) karke banti hai. Dono ke trade-offs:

| Pehlu | State + audit log (hamara) | Event sourcing |
|---|---|---|
| Read current state | Ek row read, seedha | Events replay, ya snapshot + baad ke events |
| Audit, "kab kya hua" | Log se, par log aur state alag ho sakte hain agar koi ek likhna bhool jaaye | Free aur guaranteed: state events se hi bani hai |
| Bug fix ke baad purana data | State galat hi reh jaata hai | Fixed logic se events dobara replay karke sahi state |
| Naye read models (reports, search) | Naya code, backfill script | Purane events replay karke naya projection |
| Schema badalna | Table migrate karo | Purane event versions hamesha padhne padte hain (upcasting) |
| Complexity | Kam, sab samajhte hain | Zyada: snapshots, versioning, eventual consistency of projections |
| Queries ("saare SHIPPED orders") | SQL `WHERE status` | Alag read model (CQRS) chahiye |

Hamare code mein ek kamzori hai jo event sourcing hata deta: state ko `moveTo`/`addRefund` badalte hain aur event `log` alag se likhta hai. Do code paths hain, toh drift ho sakta hai, isliye replay check banaya. Asli event sourcing mein ek hi `apply(event)` function hota hai jo live command aur replay dono use karte hain: command pehle event banata hai, phir `apply` se state badalti hai.

Interview ke liye ek balanced jawab: orders ke liye "state as truth + har change ke saath ek event, ek hi transaction mein" (outbox, scale section) zyada tar teams ke liye sahi hai. Full event sourcing tab socho jab audit legal requirement ho, history pe naye read models baar-baar banne hon, ya domain naturally events ka ho (ledger, payments). Details [hld-19](#/topic/hld-19) mein.

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Skip allowed?, duplicate sku, paisa ka type, `pay` retry, kaun cancel kar sakta hai pooche | Seedha enum likhna shuru |
| State machine | Allowed moves enum mein, ek `moveTo` darwaza, illegal move pe clear message | `String` status, `setStatus`, if-else poore service mein |
| Money | `BigDecimal` scale 2, total ek baar, pro-rating ka sum exact, refund <= paid invariant | `double`, har return pe naya rounding, paisa gayab ya extra |
| Policy vs mechanism | "Move exist karta hai" enum mein, "kaun aur kitna" policy mein | Fee aur actor rules enum ya `moveTo` ke andar ghuse hue |
| Absorbing change | Level 3 mein purana `place` call chala, cancel ne shipping apne aap refund ki | Har level pe `Order` ka rewrite |
| Edge cases | Fee > paid, exact window boundary, return before delivery, duplicate sku, fully returned order | Sirf happy path |
| Concurrency | Per-order lock, check + change + event ek lock mein, race ka deterministic demo | Koi lock nahi, ya ek global lock |
| Audit | Immutable events, rejected attempts ka decision bola, replay se state match | `System.out` logging ko audit bolna |

## Common mistakes

- Paisa `double` mein, ya `new BigDecimal(0.1)`: 3 × 10.10 = 30.299999999999997.
- Status `String` mein aur transitions ka check har method mein copy-paste. Naya state aate hi kuch jagah bhool jaate ho.
- Total ko har baar line items se recompute karna, ya line item mein catalogue ke current price ka reference rakhna. Order ek agreed snapshot hai.
- Cancellation fee ko `min(fee, paid)` se cap na karna: sasta order cancel karne pe negative refund.
- "Kaun cancel kar sakta hai" ko enum mein daal dena: phir seller ke liye alag enum ya flags ka jungle.
- Return pe `unitPrice × qty` refund karna, discount ka hissa kaate bina.
- Per-unit refund ko har return pe alag round karna: teen returns mein 20.01 jabki 20.00 paid tha.
- Discount shares ko `HALF_UP` se alag-alag round karna: shares ka sum discount se match nahi karta.
- Return window `LocalDateTime.now()` se, ya delivered time store hi na karna.
- Check aur change alag-alag locks mein (ya bina lock): cancel aur ship dono "jeet" jaate hain.
- Audit events mutable rakhna, ya history ki internal list seedha return karna.

## Scale follow-up: millions of orders

::: interview
"Ab roz 50 lakh orders hain, payment ek alag service hai, aur order events doosri teams (warehouse, notifications, analytics) ko chahiye. Kya badlega?"
:::

1. **Outbox pattern se events bhejo.** Order row update aur `order_events` / `outbox` table mein insert **ek hi DB transaction** mein. Ek relay process outbox padh ke Kafka pe publish karta hai. Isse "DB mein CANCELLED likha par event nahi gaya" (ya ulta) nahi hota. Consumers at-least-once paate hain, toh unhe event id/version se dedupe karna hai. Details: [CQRS, event sourcing & the outbox pattern](#/topic/hld-19), [Message queues, Kafka & pub-sub](#/topic/hld-18).
2. **Refunds idempotent, idempotency key ke saath.** Cancel/return API client se ek `Idempotency-Key` leta hai; refund request payment service ko usi key (ya `refundId`) ke saath jaati hai. Network timeout pe retry ho toh doosra refund nahi banta, pehle wala result wapas milta hai. Unique constraint `(order_id, idempotency_key)` pe. Dekho [Idempotency & unique ID generation](#/topic/hld-17).
3. **Payment alag system hai: saga, 2PC nahi.** Cancel ek saga ban jaata hai: order CANCELLATION_REQUESTED → payment service ko refund command → success pe CANCELLED + refund COMPLETED, failure pe retry ya manual queue. Har step ka compensation socho (refund fail hua toh order wapas cancel na ho, par "refund pending" dikhe). [Distributed transactions: 2PC vs Saga](#/topic/hld-16), aur poora flow [Design: Payment System](#/topic/hld-d14) aur [Design: E-commerce Checkout](#/topic/hld-d23) mein.
4. **Concurrency in-memory lock se DB pe.** Kai app servers hain, `synchronized` kaam nahi karega. Order row pe `version` column ke saath optimistic locking: `UPDATE orders SET status = 'CANCELLED', version = 8 WHERE id = ? AND version = 7`. 0 rows update hue toh kisi aur ne pehle change kiya: reload karke rules dobara check karo. Hamara event `version` yahi number hai. [Transactions, ACID & isolation levels](#/topic/sql-14), [Locks & deadlocks](#/topic/sql-15).
5. **Sharding by order id (ya customer id).** Order, uske line items, refunds aur events ek hi shard pe rahein, taaki ek order ka transaction single-shard ho. Customer id pe shard karo toh "meri orders" query ek shard pe; order id pe karo toh load zyada barabar. Seller ki "mere orders" listing ke liye alag read model (CQRS). [Sharding & partitioning](#/topic/hld-11).
6. **History aur reporting ke liye indexes.** `order_events (order_id, version)` pe primary key, history query ek range scan. "Return window aaj band ho rahi hai" jaisi jobs ke liye `(status, delivered_at)` index. [Indexes](#/topic/sql-12).

## Quick recap

- Pehle poocho: skip allowed?, duplicate sku, paisa ka type, total kab, `pay` retry, kaun cancel kar sakta hai.
- Allowed moves enum mein (`next()` / `canMoveTo`), status badalne ka ek darwaza `moveTo`. Behaviour har state mein alag ho tabhi poora State pattern.
- Paisa `BigDecimal` scale 2; total, discount shares aur line nets order banate waqt ek baar.
- Enum batata hai move exist karta hai; `CancellationPolicy` batati hai kaun kar sakta hai aur fee kitni (`min(fee, paid)`).
- Discount pro-rating: paise mein floor, bache paise largest remainder ko. Per-unit refund: `netOfFirst(after) - netOfFirst(before)`, sum kabhi net se upar nahi.
- Shipping sirf poore return pe wapas; return window injected `Clock` se, boundary bol ke.
- Audit: immutable `OrderEvent`, APPLIED + REJECTED, replay se snapshot match. Ek lock per order, check + change + event ek saath.
- Scale: outbox se events, idempotency key se refunds, payment ke saath saga, version column se optimistic locking, order id pe sharding.

::: card
@q Order ki allowed transitions kahan rakhni chahiye?
@a Enum ke andar: `next()` ek `EnumSet` deta hai aur `canMoveTo(target)` usse check karta hai. Order mein status badalne ka ek hi method `moveTo` hai jo enum se poochta hai aur illegal move pe exception deta hai. Isse rules ek jagah hain, aur naya state jodne pe exhaustive `switch` compiler se yaad dilata hai.
:::

::: card
@q Enum state machine aur poora State pattern mein kab kya?
@a Jab har state mein sirf allowed moves alag hain aur behaviour same hai, toh enum + transition table kaafi hai. Jab har state ka behaviour alag ho (PAID mein `cancel()` refund banata hai, SHIPPED mein courier ko call karta hai), tab har state ki class wala State pattern. Pehle simple, zaroorat pe upgrade.
:::

::: card
@q Order ka total har baar recompute kyun nahi karte?
@a Order ek agreed snapshot hai. Line item mein unit price copy hota hai aur total create pe ek baar compute hokar `final` field mein. Recompute karoge toh baad mein price, discount ya rounding rule badalne pe purane orders ka total badal jaayega, aur refunds galat honge.
:::

::: card
@q SHIPPED → CANCELLED enum mein allowed hai, par customer cancel nahi kar sakta. Ye kaise?
@a Do alag sawaal: "ye move exist karta hai?" enum ka kaam, "ye actor abhi kar sakta hai?" policy ka. Seller parcel kho jaane pe SHIPPED order cancel kar sakta hai, isliye move table mein hai; `CancellationPolicy` customer ko sirf CREATED, PAID, PACKED mein allow karti hai.
:::

::: card
@q Cancellation fee ka edge case kya hai?
@a Fee paid amount se zyada nahi ho sakti: `fee = packedFee.min(paid)`. 30.30 ke packed order pe fee 30.30 aur refund zero. Bina cap ke refund negative ban jaata. Zero refund pe refund record banate hi nahi.
:::

::: card
@q Order-level discount ko lines mein pro-rate kaise karte ho bina paisa khoye?
@a Paise mein `discount × line / itemsTotal` nikaalo, har share ko floor karo, phir jitne paise bache wo un lines ko ek-ek do jinka remainder sabse bada hai (largest remainder). Shares ka sum exactly discount. Ye shares order banate waqt ek baar compute karke store karo.
:::

::: card
@q Net 20.00, 3 units, teen alag returns. Refunds kitne aur kaise?
@a 6.66, 6.67, 6.67. Refund = `netOfFirst(after) - netOfFirst(before)` jahan `netOfFirst(n) = floor(net × n / qty)` paise mein: 666, 1333, 2000. Naive per-unit 6.67 × 3 = 20.01 deta, jo paid se zyada hai.
:::

::: card
@q Partial return pe shipping fee wapas karte ho?
@a Hamara rule: sirf tab jab is return ke baad poora order return ho chuka ho, kyunki baaki items ki delivery toh hui. Last return ke refund mein shipping judti hai. Ye business rule hai, clarifying mein bol ke tay karo.
:::

::: card
@q Audit mein rejected attempts record karte ho?
@a Haan, jo attempt order ke business rules tak pahunch ke reject hua (customer ka SHIPPED ke baad cancel, zyada quantity ka return) wo REJECTED event hai, kyunki support ko "attempt hua tha?" ka jawab chahiye. Replay unhe skip karta hai. Malformed input (blank reason) boundary pe reject hota hai aur API log mein jaata hai.
:::

::: card
@q Replay se state match karne ka matlab kya hai?
@a APPLIED events ko order mein fold karo: har event ka `from` pichhle `to` se match ho, PAY se paid, CANCEL/RETURN se refunded, return lines se returned quantities. Ye rebuilt snapshot live order ke snapshot ke `equals` hona chahiye. Match na kare toh kahin state badla par event nahi likha.
:::

::: card
@q Cancel aur ship ek saath aayein toh kya hona chahiye aur kaise ensure karoge?
@a Exactly ek jeete. Har order pe ek lock (`synchronized (order)`), aur check, paisa aur event usi lock mein. Jo pehle lock le wo jeetta hai, doosra naye state pe reject hota hai. Multiple servers pe yahi kaam `version` column ke saath optimistic locking karta hai.
:::

::: quiz
@q Order PAID state mein hai. Kaunsa call `IllegalTransitionException` dega (Level 1 rules)?
@options
- `pack`
- `ship`
- Koi nahi, sab allowed
- `pack` aur `ship` dono
@answer 2
@explain PAID se sirf PACKED allowed hai. `ship` ek step skip karta hai, isliye "PAID -> SHIPPED is not allowed". `pay` dobara bhi illegal hai (PAID -> PAID), idempotent nahi.
:::

::: quiz
@q Customer ne 30.30 ka PACKED order cancel kiya, packed fee 50.00 hai. Refund kitna?
@options
- 0.00, koi refund record nahi
- -19.70
- 30.30
- 50.00
@answer 1
@explain Fee `min(50.00, 30.30)` = 30.30, refund 30.30 - 30.30 = 0. Zero refund pe record nahi banta. Bina cap ke -19.70 aata, yaani customer se paisa maangna.
:::

::: quiz
@q Discount 100.00, lines 30.00, 899.00, 500.00 (items 1429.00). Largest remainder ke baad shares?
@options
- 2.09, 62.91, 34.99
- 2.10, 62.91, 34.99
- 2.10, 62.92, 34.99
- 2.10, 62.91, 35.00
@answer 2
@explain Floors 209 + 6291 + 3498 = 9998 paise, 2 paise bache. Sabse bade remainders MUG (500.00) aur PEN (30.00) ke, toh 2.10, 62.91, 34.99, sum exactly 100.00.
:::

::: quiz
@q Line ka net 465.01 hai, 2 units. Pehle ek unit return hui, phir doosri. Refunds?
@options
- 232.51, 232.50
- 232.51, 232.51
- 232.50, 232.50
- 232.50, 232.51
@answer 4
@explain `netOfFirst(1) = floor(46501 / 2)` = 23250 paise = 232.50. Doosri = 465.01 - 232.50 = 232.51. Sum exactly 465.01.
:::

::: quiz
@q Order Sat 12 Dec 14:00 deliver hua, window 7 din, boundary inclusive. Kaunsa return reject hoga?
@options
- Mon 14 Dec 11:00
- Sat 19 Dec 14:00
- Sat 19 Dec 14:01
- Fri 18 Dec 23:59
@answer 3
@explain Window Sat 19 Dec 14:00 pe band hoti hai, aur exact moment allowed hai (`now.isAfter(closes)` pe hi reject). 14:01 us ke baad hai.
:::

::: quiz
@q Ek PACKED order pe 4 ship aur 4 customer cancel threads ek saath, per-order lock ke saath. Guaranteed kya hai?
@options
- Ship hamesha jeetega
- Exactly 1 applied, 7 rejected, aur state + refund consistent
- 4 applied, 4 rejected
- Output har run mein alag, kuch guaranteed nahi
@answer 2
@explain Kaun jeetega ye scheduling pe depend karta hai, par lock ke saath exactly ek jeetta hai aur baaki naye state pe reject. Demo isliye sirf guaranteed aggregates print karta hai.
:::

::: quiz
@q Cancel ke baad DB mein status CANCELLED likha gaya par Kafka pe event publish karte waqt service crash ho gayi. Sahi fix?
@options
- Publish pehle karo, DB baad mein
- Crash pe manual script
- Outbox: status update aur event row ek hi DB transaction mein, relay baad mein publish kare
- Dono ko 2PC se Kafka aur DB pe commit karo
@answer 3
@explain Outbox se state aur event atomic hote hain; relay at-least-once publish karta hai aur consumers version/event id se dedupe karte hain. Publish pehle karne se ulta problem (event gaya, DB fail), aur Kafka ke saath 2PC practical nahi.
:::
