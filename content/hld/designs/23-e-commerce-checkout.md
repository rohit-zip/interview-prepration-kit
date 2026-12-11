# Design: E-commerce Checkout

Big Billion Days, raat ke 12 baje. 10,000 phones ki sale shuru hui aur 20 lakh log ek saath "Place Order" daba rahe hain. Teen cheezein kabhi nahi honi chahiye: 10,001wa phone bik jaana (overselling), ek customer ke do orders ban jaana kyunki usne button do baar dabaya, aur paisa kat jaana par order na banna. Checkout e-commerce ka sabse **paise wala** path hai: browsing slow ho toh user thoda naraz hota hai, checkout galat ho toh paisa aur trust dono jaate hain.

Is design mein hum Flipkart/Amazon-style checkout banayenge: cart se lekar order confirm tak. Saga aur 2PC [hld-16](#/topic/hld-16) mein, idempotency [hld-17](#/topic/hld-17) mein, outbox [hld-19](#/topic/hld-19) mein padh chuke ho; yahan unhe ek real flow mein jodenge.

## Problem and scope

User cart mein items daalta hai, address aur payment choose karta hai, aur "Place order" karta hai. System ko price aur coupon final karna hai, stock reserve karna hai, payment lena hai, order banana hai aur warehouse/shipping ko batana hai. Yeh sab alag services (cart, pricing, inventory, payment, order, shipping) mein hai, toh ek distributed transaction ka sawaal hai.

Clarifying questions aur assumptions:

- **Marketplace (bahut saare sellers) ya single seller?** Marketplace, par inventory per (SKU, warehouse) hum maintain karte hain.
- **Payment kaise?** External payment gateway (UPI, cards, netbanking) + COD. Payment system ka andar ka design alag problem hai ([hld-d14](#/topic/hld-d14)).
- **Stock kab reserve?** Checkout/place-order pe, add-to-cart pe nahi.
- **Flash sales?** Haan, limited-quantity deals jahan traffic 100× ho jaata hai.
- **Multi-item, multi-seller cart?** Haan; ek checkout se ek order, jo andar shipments mein split hota hai.
- **Consistency?** Inventory aur payment pe strong correctness; catalog/cart pe eventual chalega.

## Requirements

### Functional

- Cart: add/remove/update quantity, guest cart, login pe merge, saved for later.
- Checkout: address, delivery slot/ETA, price breakup (MRP, discount, coupon, delivery fee, taxes).
- Coupons/offers apply aur validate.
- Place order: inventory reserve → payment → order confirmed → shipping/warehouse notified.
- Payment fail ya timeout pe reservation release, order cancelled ya retry allowed.
- Order status aur notifications (email/SMS/push).

### Non-functional

| Property | Target | Note |
|---|---|---|
| Overselling | **Zero** for reserved stock | Correctness, not "mostly" |
| Duplicate orders | Zero from retries/double clicks | Idempotency |
| Money correctness | Paisa kata toh order bane ya refund ho; kabhi "lost" nahi | Reconciliation |
| Place-order latency | p99 < 1–2 s (payment redirect excluded) | |
| Availability | Checkout 99.95%+; sale ke time graceful degradation | Revenue path |
| Peak | Normal ~100 orders/s; flash sale ~10–20K order attempts/s | Pre-scaling |
| Consistency | Strong on inventory decrement, coupon usage, order creation; eventual on cart, catalog, notifications | |

### Out of scope

- Product catalog, search, recommendations.
- Payment gateway internals, refunds ledger internals (sirf flow).
- Warehouse management, last-mile delivery, returns.
- Seller onboarding and settlements.

## Back-of-the-envelope estimates

| Quantity | Math | Result (approx) |
|---|---|---|
| DAU (normal) | assume | 5 crore |
| Orders/day (normal) | assume | 30 lakh → **~35 orders/s avg, ~100/s peak** |
| Orders on a big sale day | 10× | 3 crore/day |
| Flash-sale spike | 20 lakh users, first ~2 min | **~10–20K place-order attempts/s** on a few SKUs |
| Cart writes | ~10 cart ops per order | ~350/s normal, ~1 lakh/s sale peak |
| Checkout page views | ~5 per order | ~175/s normal |
| Order row size | order + items + addresses + price breakup | ~2–5 KB |
| Order storage/year | 30 lakh × 365 × 5 KB | **~5–6 TB/year** (normal days only; sale days add more) |
| Active carts | 2 crore carts × ~2 KB | ~40 GB → Redis cluster me easily fits |
| Hold (reservation) records | at most ~active checkouts × items | lakhs at a time, small |

::: tip
Conclusion: normal order volume chhota hai (ek sharded SQL cluster aaram se). Asli engineering problem **flash sale ka contention** hai: 20K requests/s ek hi SKU row pe. Ek DB row pe itne concurrent updates lock contention se mar jaayenge. Isliye flash sale ka path alag design karna padega (deep dive 2).
:::

## API design

Saare endpoints authenticated (JWT/session), user ID token se aata hai, body se nahi.

```http
POST /v1/cart/items
```

```json
{"skuId": "SKU-PHONE-X-128-BLK", "quantity": 1}
```

```http
POST /v1/checkout/sessions
```

```json
{"cartId": "c_81723", "addressId": "addr_12", "couponCode": "BBD500"}
```

Response: ek **checkout session** with a server-side price quote.

```json
{
  "checkoutId": "chk_9f2a71",
  "expiresAt": "2026-12-11T18:45:00Z",
  "items": [{"skuId": "SKU-PHONE-X-128-BLK", "qty": 1, "unitPrice": 2999900, "fulfillment": "WH-BLR-2"}],
  "priceBreakup": {"subtotal": 2999900, "discount": 300000, "coupon": 50000, "delivery": 0, "tax": 0, "total": 2649900},
  "currency": "INR",
  "quoteVersion": 3
}
```

Money hamesha **paise mein integer** (2649900 = Rs 26,499), floating point kabhi nahi.

```http
POST /v1/orders
Idempotency-Key: chk_9f2a71
```

```json
{"checkoutId": "chk_9f2a71", "quoteVersion": 3, "paymentMethod": "UPI"}
```

Response `202 Accepted`:

```json
{"orderId": "ord_7Q2K9X", "status": "PAYMENT_PENDING", "payment": {"redirectUrl": "https://pg.example/pay/tx_19ab"}, "holdExpiresAt": "2026-12-11T18:55:00Z"}
```

- Same `Idempotency-Key` dobara aaya → **same response** wapas, naya order nahi.
- `409 PRICE_CHANGED` agar quote expire/badal gaya (naya quote dikhao), `409 OUT_OF_STOCK` with the SKUs.

```http
POST /v1/payments/webhook        (from payment gateway, signed)
GET  /v1/orders/{orderId}         (status polling)
POST /v1/orders/{orderId}/cancel
```

## Data model

| Table / store | Key columns | DB | Partition / index |
|---|---|---|---|
| `carts` | cart_id, user_id, items JSON (sku, qty, added_price), updated_at | Redis (hot) + DynamoDB/MySQL backup | key = user_id |
| `checkout_sessions` | checkout_id, user_id, items, price breakup, coupon, quote_version, expires_at | Redis with TTL + DB copy at order time | key = checkout_id |
| `inventory` | sku_id, warehouse_id, total, available, reserved, version | MySQL/Postgres (strongly consistent) | PK (sku_id, warehouse_id) |
| `inventory_holds` | hold_id, order_id, sku_id, warehouse_id, qty, status (HELD/CONFIRMED/RELEASED), expires_at | Same DB as inventory | idx (status, expires_at) for the sweeper; unique (order_id, sku_id) |
| `orders` | order_id, user_id, status, total_paise, checkout_id (UNIQUE), idempotency_key (UNIQUE), created_at, version | MySQL sharded by user_id | idx (user_id, created_at) |
| `order_items` | order_id, sku_id, seller_id, qty, unit_price, discount | Same shard as order | PK (order_id, sku_id) |
| `payments` | payment_id, order_id, pg_txn_id, amount, status | Payment service DB | unique (pg_txn_id) |
| `coupon_redemptions` | coupon_id, user_id, order_id, status | Promo service DB | unique (coupon_id, user_id) for "once per user" |
| `outbox` | id, aggregate_id, event_type, payload, created_at, published | Same DB as orders | idx (published, id) |

**Kyun SQL?** Inventory decrement, order creation aur coupon redemption mein transactions, unique constraints aur conditional updates chahiye. Volume moderate hai (normal din ~100 writes/s). Orders `user_id` se shard karo kyunki "my orders" sabse common read hai; `order_id` mein shard bits embed karo (Snowflake-style, [hld-17](#/topic/hld-17)) taaki order_id se bhi shard mil jaaye. Inventory `sku_id` se shard.

**Order status** ek state machine hai: `CREATED → PAYMENT_PENDING → CONFIRMED → PACKED → SHIPPED → DELIVERED`, side exits `PAYMENT_FAILED`, `CANCELLED`. Har update `WHERE status = :expected` ke saath, taaki out-of-order events state ko peeche na le jaayein.

## High-level design

```mermaid
flowchart LR
    U["User app"] --> GW["API gateway"]
    GW --> CART["Cart service"]
    GW --> CO["Checkout service"]
    CART --> RC[("Redis carts")]
    CO --> PR["Pricing and promo"]
    CO --> OS["Order service (saga orchestrator)"]
    OS --> INV["Inventory service"]
    OS --> PAY["Payment service"]
    PAY --> PG["Payment gateway"]
    INV --> IDB[("Inventory DB")]
    OS --> ODB[("Orders DB + outbox")]
    ODB -->|"outbox relay / CDC"| K["Kafka"]
    K --> SHIP["Fulfillment and shipping"]
    K --> NOTIF["Notifications"]
    K --> ANA["Analytics"]
```

### Write path (place order)

1. User checkout page kholta hai → checkout service cart padhti hai, pricing service se **quote** banwati hai (price + offers + coupon + delivery fee), session Redis mein 15–30 min TTL ke saath.
2. "Place order" → `POST /orders` with `Idempotency-Key = checkoutId`. Order service pehle idempotency check karti hai (same key ka order hai toh wahi response).
3. Order service quote re-validate karti hai (expired? coupon still valid?), phir ek transaction mein `orders` row (status `CREATED`) + outbox event likhti hai.
4. Saga step 1: inventory service ko **reserve** (har item ke liye conditional decrement + hold with 10-min expiry). Fail → order `CANCELLED (OUT_OF_STOCK)`.
5. Saga step 2: payment service payment intent banata hai, user gateway pe redirect hota hai. Order `PAYMENT_PENDING`.
6. Gateway webhook (ya client callback + server verify) → payment `SUCCESS` → saga: inventory hold **confirm**, coupon redemption confirm, order `CONFIRMED`, outbox event `OrderConfirmed`.
7. Outbox relay Kafka pe event publish karta hai → fulfillment shipment banata hai, notifications jaati hain.
8. Payment fail/timeout → compensations: hold release, coupon release, order `PAYMENT_FAILED`/`CANCELLED`.

### Read path

- Cart reads Redis se (sub-ms). Product price/stock display catalog cache se ("only 3 left" approximate chalega).
- Order status: `GET /orders/{id}` orders DB (user shard) se; order history list `(user_id, created_at)` index se, ya read replica.
- Checkout page pe final price hamesha pricing service se fresh, cache ke bharose nahi.

## Deep dives

### 1. Cart service

Cart sabse zyada likha jaane wala, aur sabse kam critical, data hai. Design:

- **Store**: Redis hash per user (`cart:{userId}` → sku → qty + added-at price), RDB/AOF persistence on, plus async write to a durable store (DynamoDB/MySQL) taaki Redis cluster gaye toh carts wapas aa jaayein. Cart kho jaana bura UX hai, par money loss nahi.
- **Guest cart**: device cookie ID se key; login pe **merge** (same SKU pe quantities add ya max, per-SKU max qty limit ke saath).
- **Price in cart**: cart mein "added at" price sirf display ke liye ("price dropped by Rs 500" banner). **Final price checkout pe pricing service se**, kabhi cart ke stored price se order nahi banta. Client ka bheja hua price kabhi trust nahi.
- **Stock in cart**: add-to-cart pe stock reserve **nahi** karte. Log hazaaron items carts mein chhod dete hain; agar har add-to-cart stock block kare toh asli kharidaar ko "out of stock" dikhega. Add pe sirf soft check ("in stock?" from cache).
- **Limits**: per-SKU max quantity (flash deal pe "max 1 per user"), cart size limit.

### 2. Inventory reservation and overselling prevention

**Kab reserve?** Teen options:

| Option | Fayda | Nuksaan |
|---|---|---|
| Add-to-cart pe reserve | Checkout pe surprise nahi | Abandoned carts stock block karte hain, bahut bura |
| Payment success ke baad decrement | Koi hold management nahi | Payment ke baad "sorry, stock khatam": refund, bura UX |
| **Place-order pe reserve with TTL hold, payment pe confirm** | Stock sirf serious buyers ke liye blocked, overselling zero | Hold expiry aur release logic chahiye |

Hum teesra chunte hain. Hold ~10 min (payment flow ka time), expiry pe automatic release.

**Overselling ko DB se rokna.** Kabhi "read available, app mein check, phir write" mat karo: do threads dono `available = 1` padhenge aur dono bechenge. Atomic **conditional update** karo:

```sql
UPDATE inventory
SET available = available - :qty, reserved = reserved + :qty, version = version + 1
WHERE sku_id = :sku AND warehouse_id = :wh AND available >= :qty;
-- rows affected = 1 → reserved; 0 → out of stock
```

Isi transaction mein `inventory_holds` row insert (status HELD, expires_at = now + 10 min). Multi-item order: items ko **sorted SKU order** mein lock/update karo (deadlock avoid, [mt-11](#/topic/mt-11) wala lock ordering idea); koi ek fail ho toh poora transaction rollback. Different shards pe SKUs hain toh har shard pe alag reserve aur fail pe compensate (saga ke andar ek mini saga).

**Hold lifecycle:**

- Payment success → `confirm`: `reserved -= qty`, hold `CONFIRMED` (stock ab "sold").
- Payment fail/cancel → `release`: `reserved -= qty`, `available += qty`, hold `RELEASED`.
- Timeout → **sweeper job** har ~30 s `WHERE status='HELD' AND expires_at < now` uthata hai aur release karta hai. Transition hamesha `WHERE status='HELD'` ke saath, taaki confirm aur expiry ka race ek hi jeete.
- Race: payment success webhook hold expire hone ke **baad** aaya? Stock already release ho chuka aur shayad bik bhi gaya. Do options: dobara reserve try karo; stock nahi hai toh auto-refund aur "order cancelled" notification. Isliye hold TTL payment gateway ke max payment window se thoda zyada rakho.

Neeche ek thread-safe model: 200 concurrent buyers, 10 units, idempotent reserve, payment pe confirm, expiry pe release. Final counts har run mein same:

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

enum ResStatus { HELD, CONFIRMED, RELEASED }

class Reservation {
    final String id; final String sku; final int qty; final long expiresAt;
    ResStatus status = ResStatus.HELD;
    Reservation(String id, String sku, int qty, long expiresAt) {
        this.id = id; this.sku = sku; this.qty = qty; this.expiresAt = expiresAt;
    }
}

class Stock {
    int available; int reserved; int sold;
    Stock(int available) { this.available = available; }
}

class InventoryService {
    private final Map<String, Stock> stock = new ConcurrentHashMap<>();
    private final Map<String, Reservation> byKey = new ConcurrentHashMap<>();
    private final long holdMillis;

    InventoryService(long holdMillis) { this.holdMillis = holdMillis; }

    void addSku(String sku, int qty) { stock.put(sku, new Stock(qty)); }

    // Idempotent: the same checkout key always maps to the same reservation.
    Optional<Reservation> reserve(String idemKey, String sku, int qty, long now) {
        Reservation existing = byKey.get(idemKey);
        if (existing != null) return Optional.of(existing);
        Stock s = stock.get(sku);
        synchronized (s) {                                   // one lock per SKU row
            existing = byKey.get(idemKey);                   // re-check under the lock
            if (existing != null) return Optional.of(existing);
            if (s.available < qty) return Optional.empty();  // never oversell
            s.available -= qty;
            s.reserved += qty;
            Reservation r = new Reservation(idemKey, sku, qty, now + holdMillis);
            byKey.put(idemKey, r);
            return Optional.of(r);
        }
    }

    // Payment succeeded: HELD -> CONFIRMED. A second call is a no-op.
    boolean confirm(String idemKey) {
        Reservation r = byKey.get(idemKey);
        Stock s = stock.get(r.sku);
        synchronized (s) {
            if (r.status != ResStatus.HELD) return r.status == ResStatus.CONFIRMED;
            r.status = ResStatus.CONFIRMED;
            s.reserved -= r.qty;
            s.sold += r.qty;
            return true;
        }
    }

    // Sweeper: release holds whose timer ran out (payment never finished).
    int releaseExpired(long now) {
        int released = 0;
        for (Reservation r : byKey.values()) {
            Stock s = stock.get(r.sku);
            synchronized (s) {
                if (r.status == ResStatus.HELD && r.expiresAt <= now) {
                    r.status = ResStatus.RELEASED;
                    s.reserved -= r.qty;
                    s.available += r.qty;
                    released++;
                }
            }
        }
        return released;
    }

    String report(String sku) {
        Stock s = stock.get(sku);
        synchronized (s) {
            return sku + " available=" + s.available + " reserved=" + s.reserved + " sold=" + s.sold;
        }
    }
}

class Main {
    public static void main(String[] args) throws Exception {
        InventoryService inv = new InventoryService(10 * 60 * 1000); // 10-minute hold
        inv.addSku("phone-x", 10);

        // Flash sale: 200 buyers hit "Place order" at the same moment.
        ExecutorService pool = Executors.newFixedThreadPool(16);
        List<String> winners = Collections.synchronizedList(new ArrayList<>());
        AtomicInteger soldOut = new AtomicInteger();
        List<Future<?>> fs = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            String key = String.format("buyer-%03d", i);
            fs.add(pool.submit(() -> {
                if (inv.reserve(key, "phone-x", 1, 0).isPresent()) winners.add(key);
                else soldOut.incrementAndGet();
            }));
        }
        for (Future<?> f : fs) f.get();

        // One buyer double-clicks: 8 concurrent retries with the same idempotency key.
        inv.addSku("charger", 5);
        List<Future<?>> retries = new ArrayList<>();
        for (int i = 0; i < 8; i++) retries.add(pool.submit(() -> inv.reserve("cart-77", "charger", 2, 0)));
        for (Future<?> f : retries) f.get();
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);

        System.out.println("held: " + winners.size() + ", sold out: " + soldOut.get());
        System.out.println(inv.report("phone-x"));
        System.out.println(inv.report("charger"));

        inv.confirm("cart-77");                              // the charger order is paid

        // 6 of the 10 holders pay; the other 4 abandon the payment page.
        Collections.sort(winners);
        for (int i = 0; i < 6; i++) inv.confirm(winners.get(i));
        inv.confirm(winners.get(0));                         // duplicate payment webhook: no-op
        System.out.println("after payments: " + inv.report("phone-x"));

        System.out.println("released at 5 min: " + inv.releaseExpired(5 * 60 * 1000));
        System.out.println("released at 11 min: " + inv.releaseExpired(11 * 60 * 1000));
        System.out.println("final: " + inv.report("phone-x"));
    }
}
```

```output
held: 10, sold out: 190
phone-x available=0 reserved=10 sold=0
charger available=3 reserved=2 sold=0
after payments: phone-x available=0 reserved=4 sold=6
released at 5 min: 0
released at 11 min: 4
final: phone-x available=4 reserved=0 sold=6
```

`available + reserved + sold` hamesha 10 rehta hai (invariant). 8 concurrent retries same `cart-77` key ke saath sirf ek baar 2 units reserve karte hain. Duplicate payment webhook (`confirm` dobara) kuch nahi badalta. 5 min pe kuch release nahi hua, 11 min pe 4 abandoned holds release.

**Flash sales: jab ek row pe 20K req/s aaye.** Ek DB row pe row lock ki wajah se updates serialize hote hain: ~1–5 ms per update = sirf ~200–1,000 updates/s. Baaki timeouts. Techniques (milake use hoti hain):

1. **Redis gate in front**: sale stock Redis mein (`stock:deal42 = 10000`). Ek Lua script atomically `if stock >= qty then decr and record user else reject`. Redis single-threaded hai, ek key pe lakhs ops/s. Sirf jo Redis gate pass karein woh DB reservation tak jaate hain (10K, 20 lakh nahi). DB conditional update ab bhi final truth hai, toh Redis aur DB mismatch pe bhi oversell nahi hota (Redis sirf filter hai).
2. **Inventory bucketing**: 10,000 units ko 20 rows (buckets) mein baanto, har bucket 500. Request random bucket pe; empty ho toh agla try. Contention 20× kam. End mein buckets ka sum = total.
3. **Queue + async**: place-order request ko queue mein daalo, user ko "processing" dikhao, workers controlled rate pe reserve karein. Fair (FIFO) aur DB bachta hai; UX mein thoda wait.
4. **Edge pe filtering**: per-user limit ("1 per user") Redis set se, bots ke liye CAPTCHA/rate limit ([hld-20](#/topic/hld-20)), sale shuru hone se pehle "waiting room" token.
5. **Fail fast**: stock khatam hote hi Redis flag `soldout:deal42` set; gateway/CDN level pe hi "sold out" return, backend tak request nahi.

::: warn
Redis ko inventory ka **source of truth** mat banao jab tak tum uske persistence aur failover ka data-loss window accept nahi karte. Async replication mein failover pe last few decrements kho sakte hain, matlab Redis kahega 5 bache hain jab asal mein 0 hain. Isliye pattern hai: Redis = fast filter, DB conditional update = final authority.
:::

### 3. Order saga across inventory, payment and shipping

Order ek transaction mein nahi ho sakta: inventory, payment aur shipping alag services/DBs hain, aur payment gateway external hai jo 2PC mein participate nahi karta. Isliye **saga**: local transactions ki chain, har step ka ek **compensation** ([hld-16](#/topic/hld-16)).

**Orchestration vs choreography**: checkout ke liye **orchestration** (order service orchestrator). Flow explicit hai, ek jagah state dikhti hai, timeouts aur compensations ek jagah se handle hote hain. Choreography (har service events sun ke react kare) yahan debug karna mushkil hota.

| Step | Action | Compensation |
|---|---|---|
| 1 | Order create (`CREATED`) | Order `CANCELLED` |
| 2 | Inventory reserve (holds) | Release holds |
| 3 | Coupon redeem (reserve usage) | Release redemption |
| 4 | Payment capture | Refund (async, gateway) |
| 5 | Confirm holds, order `CONFIRMED` | (pivot: iske baad compensations ki jagah cancellation/return flow) |
| 6 | Create shipment (async via event) | Retry until success (forward recovery) |

```mermaid
sequenceDiagram
    participant O as Order service
    participant I as Inventory
    participant P as Payment
    participant G as Gateway
    participant K as Kafka (via outbox)
    O->>O: insert order CREATED + outbox (one txn)
    O->>I: reserve(orderId, items)
    I-->>O: holds OK (expire 10 min)
    O->>P: createIntent(orderId, amount)
    P->>G: create payment
    G-->>P: webhook SUCCESS (signed)
    P-->>O: PaymentSucceeded
    O->>I: confirm(orderId)
    O->>O: order CONFIRMED + outbox OrderConfirmed
    O-->>K: relay publishes OrderConfirmed
    Note over O,I: on failure or timeout: release holds, release coupon, order CANCELLED
```

**Orchestrator ka state durable.** Saga state (`current_step`, `status`, retries) orders DB mein. Orchestrator crash hua toh restart pe incomplete sagas uthao aur aage badhao. Har step idempotent (`orderId` as key): reserve dobara call hua toh same holds return.

**Payment ka "unknown" state.** Gateway call timeout hua: paisa kata ya nahi? Pata nahi. Kabhi assume mat karo. Order `PAYMENT_PENDING` rakho, gateway ka status API poll karo (backoff ke saath), aur webhook ka wait. Ek **reconciliation job** gateway ki settlement report se har payment match karta hai: paisa kata par order nahi bana → order confirm karo ya auto-refund. Yahi "money never lost" guarantee ka asli mechanism hai.

**Outbox events.** Order service ko DB update aur Kafka publish dono karne hain. Dono alag systems: DB commit hua, Kafka publish se pehle crash = shipping ko kabhi pata nahi chalega. Fix: **transactional outbox**: same DB transaction mein `orders` update + `outbox` row insert. Ek relay (polling ya CDC/Debezium) outbox rows Kafka pe publish karta hai, at-least-once. Consumers (shipping, notifications) `eventId` se dedup karte hain. Details [hld-19](#/topic/hld-19) mein.

```java nocheck
@Transactional
public void confirmOrder(String orderId, String paymentId) {
    int updated = orderRepo.updateStatus(orderId, "PAYMENT_PENDING", "CONFIRMED"); // WHERE status = expected
    if (updated == 0) return;                       // already confirmed or cancelled: idempotent no-op
    outboxRepo.save(new OutboxEvent(UUID.randomUUID().toString(), orderId,
            "OrderConfirmed", toJson(orderId, paymentId)));
    // the relay publishes outbox rows to Kafka after commit
}
```

### 4. Idempotent order placement

Duplicate order ke source: user ka double click, mobile network retry, gateway ka retry, client timeout ke baad "try again". Defense in layers:

1. **Idempotency key = checkoutId**, client har retry pe same key bhejta hai. Checkout session ek hi baar order ban sakti hai.
2. **DB unique constraint** `orders.checkout_id UNIQUE`. Do concurrent requests aayi: ek insert jeetega, doosra `DuplicateKeyException` → existing order padh ke **same response** return karo. Constraint hi final guard hai, app-level "pehle check karo" race-prone hai.
3. **Idempotency store** (Redis/DB) key → `{status: IN_PROGRESS | DONE, response}`. Request aate hi `SETNX key IN_PROGRESS` (TTL ke saath); DONE hai toh stored response; IN_PROGRESS hai toh `409 retry later` ya wait. Response ke saath request body ka hash bhi store karo: same key, alag body = `422` (client bug).
4. **Downstream idempotency**: reserve(orderId), payment intent (orderId as merchant reference / gateway idempotency key), confirm(orderId). Har step ko `orderId` se dedup.
5. **UI**: button disable after click. Achha hai, par kabhi akela guard nahi.

::: interview
Interviewer poochhega: "Client ne POST /orders bheja, response se pehle network gaya, client ne retry kiya. Kya hoga?" Jawab: same Idempotency-Key, server ko pehle se order mila (unique constraint ya idempotency store), toh wahi orderId aur status return. Naya order nahi, naya reserve nahi, naya payment nahi.
:::

### 5. Pricing and coupon consistency

Problem: user ne checkout page pe Rs 26,499 dekha, place order tak price badal gaya (seller ne update kiya, deal khatam hui), ya coupon ka global limit khatam. Kaunsa price charge karein?

**Price quote / lock.** Checkout session banate waqt pricing service ek **quote** banati hai: items, unit prices, offers, coupon discount, total, `quoteVersion`, `expiresAt` (jaise 15 min). Quote server-side store hota hai (ya HMAC-signed token, taaki client tamper na kar sake). Place order pe:

- Quote valid aur unexpired → **wahi price** charge karo, chahe beech mein catalog price badla ho (user ne jo dekha woh mila; business rule).
- Quote expired → recompute. Same total → chalo. Alag → `409 PRICE_CHANGED`, user ko naya price dikhao aur confirm karwao.
- Kabhi client ka bheja hua amount trust mat karo; sirf `checkoutId` + `quoteVersion` aata hai.

**Coupons.**

- Validation rules: min cart value, category, new-user only, payment method (bank offer), expiry.
- **Usage limits** concurrency ka problem hai. "Once per user" → `coupon_redemptions` pe unique `(coupon_id, user_id)`. "Pehle 10,000 users" → atomic counter: `UPDATE coupons SET used = used + 1 WHERE id = ? AND used < max_uses` (ya Redis DECR as gate for hot coupons).
- Redemption saga ka step hai: place order pe **reserve** (status HELD), payment success pe **confirm**, fail pe **release**. Warna payment fail hone wale users coupon "kha" jaayenge.
- Discount allocation per item store karo (`order_items.discount`), taaki partial cancel/return pe sahi refund nikle.

**Rounding.** Sab paise mein integers; percentage discounts ko line items mein distribute karte waqt rounding ka remainder last item pe. Total hamesha items ka exact sum.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Reserve timing | Add-to-cart | Place-order with TTL hold | Place-order: stock sirf serious buyers ke liye blocked; TTL se abandoned payments khud release |
| Overselling guard | Read-check-write in app | Atomic conditional UPDATE (`available >= qty`) | Conditional update: DB hi race resolve karta hai; app locks multi-instance mein kaam nahi karte |
| Flash sale | Sab DB pe | Redis atomic gate + buckets + queue in front of DB | Redis gate: lakhs ops/s, DB sirf winners dekhta hai; DB still final authority |
| Distributed txn | 2PC | Orchestrated saga with compensations | Saga: payment gateway 2PC support nahi karta, services decoupled, failures explicit |
| Saga style | Choreography | Orchestration | Orchestration: checkout flow critical hai, ek jagah state + timeouts |
| Events | Dual write (DB + Kafka) | Transactional outbox | Outbox: no lost or phantom events |
| Duplicate orders | UI disable only | Idempotency key + unique constraint + idempotent steps | Layered; DB constraint final guard |
| Price | Recompute at place-order | Signed/stored quote with expiry | Quote: user ko wahi price jo dikha; expiry pe recompute |
| Cart store | SQL only | Redis + async durable copy | Redis: high write rate, low latency; durable copy for recovery |

## Failures, bottlenecks and scaling

**10× / sale day:**

- **Hot SKU rows**: Redis gate, bucketing, queue (upar). Sale se pehle stock Redis mein preload, capacity pre-scale (autoscaling itni tez nahi hoti, [hld-04](#/topic/hld-04)).
- **Pricing service** har checkout pe hit hoti hai: offers/rules cache in-process, sale ke deals pre-computed.
- **Payment gateway** rate limits aur slowdown: multiple gateways with routing, circuit breaker ([hld-21](#/topic/hld-21)), "payment pending, we'll update you" UX.
- **Orders DB** user_id se sharded, write volume sale day pe bhi ~1–2K/s, manageable.
- **Graceful degradation**: recommendations, "people also bought", reviews widget sale mein band; checkout path ko CPU/threads ka reserved pool (bulkhead).

**Failure scenarios:**

| Failure | Effect | Recovery |
|---|---|---|
| Orchestrator crash mid-saga | Order stuck in intermediate state | Durable saga state; on restart resume; stuck-saga alert after N min |
| Payment success webhook lost | Paisa kata, order pending | Status polling + reconciliation with gateway reports → confirm or auto-refund |
| Payment success after hold expiry | Stock shayad bik gaya | Re-reserve; fail → auto-refund + apology notification |
| Inventory DB primary down | Reserve fail, checkout fail | Failover to sync replica (semi-sync) taaki decrements na khoyein; checkout shows retry |
| Kafka down | Events delayed | Outbox rows DB mein safe; relay catch up karega |
| Sweeper job down | Holds release nahi, stock "stuck" | Alert on oldest HELD hold age; multiple sweeper instances with `FOR UPDATE SKIP LOCKED` |
| Redis flash gate lost | Gate counts wrong | DB conditional update still prevents oversell; gate rebuild from DB |

**Monitoring:** place-order success rate and p99, out-of-stock rate per SKU, oversell invariant check (`available + reserved + sold = total`, alert if violated), payment success rate per gateway/method, orders stuck in PAYMENT_PENDING > 30 min, reconciliation mismatches, hold expiry count, coupon redemption failures, outbox lag.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope: cart → order; reserve timing; payment external; flash sales yes; correctness goals (no oversell, no duplicate order, no lost money) |
| 5–9 | Estimates: normal orders small, flash-sale contention is the real problem |
| 9–13 | APIs: checkout session with quote, POST /orders with Idempotency-Key, webhook |
| 13–18 | Data model: inventory (available/reserved), holds with expiry, orders with unique checkout_id, outbox |
| 18–22 | HLD diagram + place-order walkthrough |
| 22–38 | Deep dives: inventory reservation + conditional update + flash sale; saga with compensations + payment unknown state + outbox; idempotency; pricing/coupons if time |
| 38–43 | Failures: lost webhook, hold expiry race, orchestrator crash, reconciliation |
| 43–45 | Trade-offs recap |

**L4 (SDE-2) answer must cover:** reserve-with-expiry, atomic conditional decrement (no read-check-write), saga with compensations, idempotency key + unique constraint, payment webhook, outbox or at least the dual-write problem, order state machine.

**What makes it L5:** flash-sale design (Redis gate as filter not source of truth, bucketing, queue/waiting room), payment unknown-state handling with reconciliation, hold-expiry vs late-payment race, coupon redemption as a saga step, quote/price lock semantics, invariants as alerts, degradation plan for sale day.

**Common follow-ups:**

- *"Do warehouses mein stock hai, kaunse se reserve?"* Address ke paas wala (delivery promise/ETA) pehle; wahan nahi toh next. Sourcing logic inventory service mein, reserve per (sku, warehouse).
- *"COD order mein payment step nahi, toh?"* Saga mein payment step skip; reserve → confirm directly; COD ke liye fraud/RTO risk check alag.
- *"Partial stock (3 maange, 2 hain)?"* Business choice: poora order fail, ya user ko quantity reduce karne ka option. Default: atomic fail with clear message.
- *"User ne payment ke beech tab band kar diya?"* Hold 10 min mein expire, order cancelled; agar baad mein payment aaya toh re-reserve ya refund.
- *"Exactly-once kaise?"* Network mein exactly-once delivery nahi hoti; at-least-once + idempotent handlers = effectively once.

## Quick recap

- Checkout ke teen dushman: overselling, duplicate orders, lost money. Har ek ka explicit mechanism chahiye.
- Cart: Redis + durable copy; add-to-cart pe reserve nahi; final price hamesha server-side quote se.
- Reserve on place-order with TTL hold; payment success pe confirm, fail/timeout pe release; sweeper `WHERE status='HELD'`.
- Overselling guard: `UPDATE ... SET available = available - q WHERE available >= q`, rows affected check; multi-item sorted order mein.
- Flash sale: Redis atomic gate (filter), inventory buckets, queue/waiting room, per-user limits, sold-out flag at edge; DB still final authority.
- Orchestrated saga: order → reserve → coupon → payment → confirm; compensations: release, release, refund.
- Payment unknown state: poll + webhook + reconciliation job; never assume.
- Idempotency: key = checkoutId, unique constraint, idempotency store with response replay, every saga step keyed by orderId.
- Transactional outbox for OrderConfirmed etc.; consumers dedup by eventId.
- Money in integer paise; quote with expiry; coupon usage via atomic conditional update and reserve/confirm/release.

::: card
@q E-commerce mein stock kab reserve karna chahiye aur kyun?
@a Place-order pe, TTL hold ke saath (jaise 10 min), payment success pe confirm, fail/timeout pe release. Add-to-cart pe reserve karoge toh abandoned carts stock block kar denge; payment ke baad decrement karoge toh paise kaatne ke baad "out of stock" bolna padega. TTL hold dono problems se bachata hai.
:::

::: card
@q Overselling DB level pe kaise rokte ho?
@a Read-check-write kabhi nahi. Ek atomic conditional update: UPDATE inventory SET available = available - q, reserved = reserved + q WHERE sku = ? AND available >= q. Rows affected 1 = reserved, 0 = out of stock. Multi-item orders mein SKUs sorted order mein update karo taaki deadlock na ho, aur ek fail ho toh rollback.
:::

::: card
@q Flash sale mein ek SKU pe 20K requests/s kaise handle karoge?
@a Ek DB row lock ki wajah se sirf ~hazaar updates/s le sakti hai. Front mein Redis atomic gate (Lua: check + decr + per-user limit), jo sirf winners ko DB tak jaane deta hai; inventory ko buckets mein baanto taaki contention kam ho; zaroorat ho toh queue/waiting room; sold-out flag edge pe. Redis sirf filter hai, DB conditional update final authority.
:::

::: card
@q Checkout saga ke steps aur compensations batao.
@a Order CREATED → inventory reserve → coupon reserve → payment → holds confirm + order CONFIRMED → shipment via event. Compensations ulte order mein: refund, coupon release, holds release, order CANCELLED. Confirm ke baad pivot hai; uske baad cancel/return flow chalta hai, aur shipment creation retry se forward recover hota hai.
:::

::: card
@q Checkout mein orchestration kyun, choreography kyun nahi?
@a Checkout critical aur multi-step hai; orchestrator (order service) mein flow explicit hai, saga state ek jagah durable hai, timeouts aur compensations ek jagah se handle hote hain, debugging easy. Choreography mein events ka jaal ban jaata hai aur "order kahan atka hai" dekhna mushkil.
:::

::: card
@q Payment gateway call timeout ho gaya. Kya karoge?
@a Assume mat karo ki fail hua ya success. Order PAYMENT_PENDING rakho, gateway status API backoff ke saath poll karo, webhook ka wait karo, aur reconciliation job gateway ki settlement report se match kare. Paisa kata par order nahi bana toh confirm karo ya auto-refund.
:::

::: card
@q Duplicate orders kaise rokte ho?
@a Layers: client har retry pe same Idempotency-Key (checkoutId) bheje; orders.checkout_id pe UNIQUE constraint (final guard); idempotency store jo IN_PROGRESS/DONE aur stored response rakhe taaki retry ko same response mile; aur saga ke har downstream step ko orderId se idempotent banao. UI button disable sirf extra.
:::

::: card
@q Transactional outbox checkout mein kya problem solve karta hai?
@a Order status update aur Kafka event dono chahiye; dual write mein ek ho ke doosra fail ho sakta hai. Outbox: same DB transaction mein order update + outbox row; relay (polling ya CDC) baad mein Kafka pe publish karta hai at-least-once. Consumers eventId se dedup. Event kabhi lost nahi, phantom bhi nahi.
:::

::: card
@q Checkout pe price consistency kaise rakhte ho?
@a Checkout session pe server-side quote banao (prices, offers, coupon, total, quoteVersion, expiry), stored ya signed. Place order pe valid quote ka price hi charge hota hai; expire ho toh recompute, alag ho toh 409 PRICE_CHANGED aur user confirm kare. Client ka bheja amount kabhi trust nahi. Money integer paise mein.
:::

::: card
@q Coupon usage limits concurrency mein kaise enforce karte ho?
@a Once-per-user: (coupon_id, user_id) pe unique constraint. Global limit: UPDATE coupons SET used = used + 1 WHERE id = ? AND used < max (hot coupon ke liye Redis gate). Redemption saga step hai: place order pe reserve, payment success pe confirm, fail pe release, taaki failed payments coupon na kha jaayein.
:::

::: card
@q Payment success webhook hold expire hone ke baad aaya. Kya karoge?
@a Stock release ho chuka aur shayad bik gaya. Order service dobara reserve try kare; mil gaya toh confirm, nahi mila toh auto-refund aur notification. Isliye hold TTL gateway ke payment window se thoda lamba rakho aur expiry/confirm dono transitions WHERE status = 'HELD' ke saath karo taaki sirf ek jeete.
:::

::: quiz
@q Inventory decrement ka sabse safe tarika kaunsa hai?
@options
- SELECT available, app mein check, phir UPDATE available = new value
- UPDATE ... SET available = available - q WHERE sku = ? AND available >= q, rows affected check karo
- Redis mein decrement, DB baad mein async
- Har request pe poori inventory table lock karo
@answer 2
@explain Conditional update atomic hai: DB khud race resolve karta hai. Read-check-write mein do requests same value padh ke dono bech sakti hain. Redis-only mein failover pe decrements kho sakte hain. Table lock throughput maar deta hai.
:::

::: quiz
@q Add-to-cart pe stock reserve karne ka main nuksaan?
@options
- Cart service slow ho jaati hai
- Abandoned carts stock block karke asli buyers ko out-of-stock dikhate hain
- Payment fail ho jaata hai
- Coupons kaam nahi karte
@answer 2
@explain Bahut log carts chhod dete hain. Reserve place-order pe TTL ke saath karo taaki stock sirf serious buyers ke liye aur sirf kuch minute block ho.
:::

::: quiz
@q Flash sale mein Redis gate ka sahi role kya hai?
@options
- Inventory ka permanent source of truth
- Fast filter jo sirf winners ko DB tak jaane de; DB conditional update final authority rahe
- Sirf product images cache karna
- Payment status store karna
@answer 2
@explain Redis lakhs atomic ops/s le leta hai aur DB ko 20 lakh requests se bachata hai. Par async replication failover mein decrements kho sakte hain, toh oversell rokne ki final guarantee DB ka conditional update deta hai.
:::

::: quiz
@q Client ne POST /orders bheja, response nahi mila, same Idempotency-Key ke saath retry kiya. Sahi behaviour?
@options
- Naya order banao, purana cancel karo
- 500 error do
- Pehle wale order ka same response (orderId, status) return karo, koi naya reserve/payment nahi
- Client ko dobara checkout session banane bolo
@answer 3
@explain Idempotency ka matlab: same request, same result, side effects ek baar. Unique constraint ya idempotency store existing order dhoondh ke wahi response deta hai.
:::

::: quiz
@q Payment gateway ko call kiya aur timeout aa gaya. Order ka status kya rakhna chahiye?
@options
- PAYMENT_FAILED, aur stock turant release
- CONFIRMED, kyunki shayad paisa kat gaya
- PAYMENT_PENDING; status poll karo, webhook ka wait karo, reconciliation se final karo
- Order delete kar do
@answer 3
@explain Timeout ka matlab unknown hai. Fail maan ke release karoge toh paisa kat chuka ho sakta hai; success maanoge toh bina paise order. Pending + poll + reconciliation sahi tarika hai.
:::

::: quiz
@q Order service DB update ke baad Kafka publish karne se pehle crash ho gayi. Outbox pattern ke saath kya hoga?
@options
- Event hamesha ke liye lost
- Event outbox table mein same transaction mein commit hua tha; relay restart ke baad publish kar dega
- Order rollback ho jaayega
- Kafka khud DB se event padh lega bina relay ke
@answer 2
@explain Outbox row order update ke saath atomically commit hoti hai. Relay (polling ya CDC) at-least-once publish karta hai, consumers dedup karte hain.
:::

::: quiz
@q Multi-item order (SKU B, SKU A) ke inventory updates kis order mein karne chahiye ek transaction mein?
@options
- Jis order mein user ne cart mein daale
- Random order
- Sorted SKU order, taaki concurrent transactions mein deadlock na ho
- Sabse mehenga item pehle
@answer 3
@explain Do transactions ulte order mein rows lock karein toh deadlock. Sab ek fixed order (sorted SKU id) follow karein toh circular wait nahi banta.
:::
