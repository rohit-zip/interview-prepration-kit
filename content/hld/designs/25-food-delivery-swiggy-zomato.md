# Design: Food Delivery (Swiggy / Zomato)

Shukravaar raat 8:30, IPL match chal raha hai, aur aadha shehar biryani order kar raha hai. App ko teen alag logon ko ek saath khush rakhna hai: **customer** (jo 30 minute mein garam khana chahta hai aur rider ko map pe chalta dekhna chahta hai), **restaurant** (jiska kitchen already full hai) aur **rider** (jo do orders ek saath utha ke zyada kamana chahta hai). Food delivery ek **three-sided marketplace** hai jisme real-time location, state machines aur peak-hour traffic sab ek saath aate hain.

Uber design ([hld-d09](#/topic/hld-d09)) mein driver aur rider ka matching tha. Yahan ek extra party (restaurant) aur ek extra variable (khana kab ready hoga) hai, toh dispatch thoda alag problem hai. Geo indexing [hld-24](#/topic/hld-24) mein, real-time push [hld-03](#/topic/hld-03) mein padh chuke ho.

## Problem and scope

Customer apni location ke paas ke restaurants dekhta hai (jo usko deliver kar sakte hain), menu se items chunta hai, pay karta hai. Restaurant order accept karke banata hai, system ek rider assign karta hai, rider pickup karke deliver karta hai, aur customer poore time live status aur map dekhta hai. Cancel/refund bhi handle karne hain.

Clarifying questions aur assumptions:

- **Sirf restaurant delivery, ya grocery/quick commerce bhi?** Sirf restaurant food delivery.
- **Riders apne (fleet) ya third-party?** Apne gig riders, ek rider app ke saath.
- **Scheduled orders, group orders?** Out of scope; sirf "abhi deliver karo".
- **Payment?** Online (UPI, cards, wallets) aur COD.
- **Scale?** India-scale: ~30 lakh orders/day, ~3 lakh restaurants, peak pe ~3 lakh active riders.
- **ETA kitna accurate?** Customer ko ek promised ETA dikhana hai, ±5 min accuracy target.

## Requirements

### Functional

- **Discovery**: location ke hisaab se serviceable restaurants, search (dish/restaurant), filters (veg, rating, delivery time, offers), ranking.
- **Menu**: categories, items, variants/add-ons, item availability (out of stock), prices.
- **Cart and order**: place order with delivery address, payment, coupon; promised ETA.
- **Restaurant app**: naya order notification, accept/reject, prep time set, "food ready".
- **Rider app**: online/offline, location updates, order offers (accept/reject), pickup, deliver, earnings.
- **Tracking**: customer ko order status aur rider ki live location.
- **Cancellations and refunds**; ratings after delivery.

### Non-functional

| Property | Target | Note |
|---|---|---|
| Discovery latency | p99 < 300–500 ms | Home page, har app open pe |
| Order placement | p99 < 1–2 s (payment excluded) | |
| Order correctness | Har order ka ek hi valid state; koi order "lost" nahi | State machine + durable store |
| Rider assignment | Most orders ka rider ~1–3 min mein assigned | Food ready hone se pehle rider pahunche |
| Location freshness | Rider location customer ko ~5–10 s ke andar | |
| Availability | 99.95%+ on ordering; tracking degraded chal jaayega | |
| Peak handling | Dinner peak ~5× average, IPL/festival nights aur zyada | Pre-scaling + graceful degradation |

### Out of scope

- Restaurant onboarding, menu authoring tools, rider payouts/settlement internals.
- ML model training (ETA, ranking); hum sirf unhe use karenge.
- Grocery / quick-commerce dark stores, scheduled and group orders.

## Back-of-the-envelope estimates

| Quantity | Math | Result (approx) |
|---|---|---|
| Orders/day | assume | 30 lakh |
| Orders/s | 30 lakh / 10^5 s | **~35/s avg**; dinner peak ~5× → **~200/s**; big-event nights ~500/s |
| App opens (discovery) | 1.5 crore DAU × ~3 opens | 4.5 crore/day → ~500 QPS avg, ~3–5K peak (plus search, menu views ~3×) |
| Active riders at peak | assume | ~3 lakh |
| Rider location updates | 3 lakh riders / every 4 s | **~75K writes/s** |
| In-flight orders at peak | 200 orders/s × ~35 min avg lifetime (Little's Law, [hld-04](#/topic/hld-04)) | ~4 lakh in-flight |
| Tracking pushes | ~4 lakh watched orders × 1 update / 4 s (only when app open, say 30%) | ~30K pushes/s |
| Order storage | 30 lakh × ~3 KB (items, addresses, status history) | ~9 GB/day → **~3.3 TB/year** |
| Location history | 75K/s × ~50 B × 86,400 (peak-heavy, average ~1/3 of peak) | ~100 GB/day raw → cold storage after a few days |
| Menus | 3 lakh restaurants × ~50 KB | **~15 GB**: cache/CDN mein poora fit |

::: tip
Do conclusions: (1) **rider location writes (~75K/s) order writes (~200/s) se ~400× zyada** hain: location ko order DB mein mat daalo, alag in-memory/geo store chahiye. (2) Menus chhote hain (~15 GB), toh aggressively cache; sirf "item out of stock" jaise dynamic bits fresh rakhne hain.
:::

## API design

Customer:

```http
GET /v1/feed?lat=12.9352&lng=77.6245&cursor=...
GET /v1/restaurants/{restaurantId}/menu
POST /v1/orders
Idempotency-Key: 3c1f8e5a-7b2d-4f0e-9a6c-1d2e3f4a5b6c
```

```json
{"restaurantId": "r_5521", "addressId": "addr_7", "items": [{"itemId": "i_biryani_full", "qty": 1, "addons": ["a_raita"]}],
 "couponCode": "IPL60", "paymentMethod": "UPI", "cartVersion": 4}
```

Response:

```json
{"orderId": "o_9KX2M7", "status": "PAYMENT_PENDING", "promisedEta": "2026-12-11T21:08:00+05:30",
 "total": 38900, "payment": {"redirectUrl": "https://pg.example/pay/t_88"}}
```

```http
GET /v1/orders/{orderId}                 -> status, ETA, rider info
WS  /v1/orders/{orderId}/track           -> stream: {"type":"status","status":"PICKED_UP"} / {"type":"location","lat":..,"lng":..,"heading":..,"ts":..}
POST /v1/orders/{orderId}/cancel
```

Restaurant:

```http
POST /v1/partner/orders/{orderId}/accept      {"prepMinutes": 15, "eventId": "evt_r_118"}
POST /v1/partner/orders/{orderId}/reject      {"reason": "ITEM_UNAVAILABLE", "eventId": "evt_r_119"}
POST /v1/partner/orders/{orderId}/ready       {"eventId": "evt_r_120"}
PATCH /v1/partner/items/{itemId}              {"inStock": false}
```

Rider:

```http
POST /v1/rider/location        {"lat": 12.9361, "lng": 77.6250, "speed": 6.2, "heading": 80, "ts": 1765467000123}   (batched every ~4 s)
POST /v1/rider/offers/{offerId}/accept
POST /v1/rider/orders/{orderId}/pickup     {"eventId": "evt_d_77", "otp": "4821"}
POST /v1/rider/orders/{orderId}/deliver    {"eventId": "evt_d_78", "otp": "1093"}
```

Har state-changing call mein `eventId` (client-generated), taaki retry idempotent ho. Rider location ek lightweight endpoint (ya persistent connection/MQTT-style) hai: batching aur compression ke saath.

## Data model

| Store | Data | Tech | Key / index |
|---|---|---|---|
| Restaurants | id, name, lat/lng, geohash/H3 cell, cuisines, rating, hours, serviceability radius or polygon, avg prep time | Postgres (source) + Elasticsearch (search) | ES `geo_point`, cell id |
| Menus | restaurant_id → categories, items, variants, add-ons, prices (one document) | Document store / Postgres JSONB, cached in Redis + CDN | key = restaurant_id + menu_version |
| Item availability | (restaurant_id, item_id) → inStock | Redis hash, write-through from partner app | overlay on cached menu |
| Orders | order_id, customer_id, restaurant_id, rider_id, status, items, amounts, promised_eta, version | MySQL/Postgres sharded by order_id (or city + order_id) | idx (customer_id, created_at), (restaurant_id, status), (rider_id, status) |
| Order events | order_id, event_id (UNIQUE), from, to, actor, ts | Same DB (append-only) + Kafka | audit, idempotency |
| Rider live state | rider_id → lat, lng, status (IDLE/ON_ORDER), current orders, updated_at | Redis (GEO sets per city) | GEOSEARCH by radius |
| Location history | rider_id, ts, lat, lng | Kafka → time-series / Cassandra / S3 | (rider_id, day) partition |
| Payments, refunds | payment_id, order_id, amount, status, refund_id | Payment service DB | unique (order_id, attempt) |

**Kyun yeh split?** Orders ko transactions aur strong consistency chahiye (state transitions), volume moderate: SQL. Rider location high-churn, sirf latest value matter karti hai: in-memory (Redis GEO). History analytics/disputes ke liye stream se cold storage. Menus read-heavy aur chhote: cache + CDN.

**Sharding**: orders `order_id` (ya city) se. Bahut se queries city-scoped hain (dispatch, ops dashboards), isliye city ko partition key ka hissa banana common hai: ek city ka load ek shard group pe, aur ek city ka outage doosri city ko nahi chhuta.

## High-level design

```mermaid
flowchart LR
    CA["Customer app"] --> GW["API gateway"]
    RA["Restaurant app"] --> GW
    DA["Rider app"] --> GW
    GW --> DS["Discovery and search"]
    GW --> MS["Menu service"]
    GW --> OS["Order service (state machine)"]
    GW --> LS["Location service"]
    DS --> ES[("Elasticsearch + cell cache")]
    MS --> MC[("Menu cache, CDN")]
    OS --> ODB[("Orders DB + outbox")]
    OS --> PAY["Payment service"]
    ODB -->|events| K["Kafka"]
    K --> DIS["Dispatch (rider assignment)"]
    LS --> RG[("Redis GEO: rider state")]
    LS --> K
    DIS --> RG
    DIS --> OS
    K --> TR["Tracking gateway (WebSocket)"]
    TR --> CA
    K --> NT["Notifications"]
```

### Write path (place order to delivery)

1. Customer feed: discovery service location se serviceable restaurants laata hai (deep dive 1). Menu cache se menu.
2. `POST /orders`: order service price/coupon re-validate karti hai (items in stock? restaurant still open and serviceable?), order `CREATED` + outbox event ek transaction mein, payment intent banati hai.
3. Payment success webhook → order `PLACED`. Event Kafka pe → restaurant app ko push (aur ek fallback: restaurant ke tablet pe polling/IVR call agar accept nahi hua).
4. Restaurant accept + prep time → `ACCEPTED`. Dispatch service ko event: is order ke liye rider dhundho, aim ki rider food ready hone ke aas paas pahunche (deep dive 3).
5. Rider assigned → rider restaurant jaata hai; restaurant `READY_FOR_PICKUP`; rider OTP/scan se `PICKED_UP`; customer ko OTP de ke `DELIVERED`.
6. Har transition order events table + outbox → Kafka → tracking gateway (customer ko push), notifications, analytics, payouts.

### Read path (tracking)

1. Customer tracking screen kholta hai → WebSocket `track` connection tracking gateway se.
2. Gateway Kafka/pub-sub pe us order ke channel ko subscribe karta hai (order status events + us order ke rider ki location updates).
3. Rider har ~4 s location bhejta hai → location service Redis update + Kafka event → gateway → customer. Connection toota toh client reconnect karke `GET /orders/{id}` se current state le leta hai.

## Deep dives

### 1. Restaurant discovery and menu caching

**Serviceability** ka matlab: kya yeh restaurant **is address** pe **abhi** deliver kar sakta hai? Factors:

- **Distance/area**: restaurant ke around ek radius (jaise 7 km) ya ek drawn polygon (river, highway, traffic ke hisaab se zone). Polygon better hai kyunki road distance aur straight-line distance alag hote hain.
- **Open hai?** Hours + restaurant ne manually "pause" toh nahi kiya.
- **Rider supply**: us area mein riders hain? Raat 2 baje 7 km ki jagah sirf 3 km serve karo.
- **Kitchen load / rain mode**: restaurant overloaded hai ya baarish mein ops ne radius chhota kar diya.
- **Expected delivery time** < threshold (jaise 60 min), warna dikhao hi mat ya "far" tag.

**Geo index.** Shehar ko cells mein baanto (geohash ya H3 hexagons, [hld-24](#/topic/hld-24)). Har cell ke liye precompute karo: "kaunse restaurants is cell ko serve karte hain" (polygon ∩ cell). Customer ki location → cell id → list. Yeh list har few minutes background job se refresh hoti hai (radius changes, restaurants open/close), Redis mein cache: `svc:cell:8a2a1072b59ffff → [r_5521, r_771, ...]`. Request time pe sirf dynamic filters (open now, paused, rider supply) apply.

**Ranking.** Candidates (~200–1,000) ko score karo: relevance to user (past orders, cuisine preference), rating, ETA, price, offers, restaurant conversion rate, sponsored slots. ML model offline train, online sirf features fetch (feature store) aur score. Top-N return with cursor pagination.

**Search** ("biryani"): Elasticsearch mein restaurants aur dishes indexed, geo filter + text match + same ranking signals ([hld-25](#/topic/hld-25)).

**Menu caching.** Menu ~50 KB document, badalta kam hai (din mein kuch baar), padha bahut jaata hai (har restaurant page view). Strategy:

- Full menu document versioned (`menu_version`), Redis + CDN pe cache, key mein version. Restaurant menu update kare → naya version → naya key, purana TTL se mar jaata hai (invalidation ka jhanjhat nahi, [hld-13](#/topic/hld-13)).
- **Item availability overlay**: "Butter Chicken out of stock" har minute badal sakta hai. Isse menu version mat badlo; ek alag chhota Redis hash `stock:r_5521` (item → inStock) jo app menu ke upar merge karti hai, ya API response mein server-side merge. Overlay fresh, menu document cached.
- **Price at order time**: cached menu ka price sirf display; order placement pe menu service ke source of truth se price + availability re-validate. Mismatch → `409` with updated cart.

### 2. Order lifecycle: one state machine, three actors

Order ka status hi customer, restaurant aur rider teeno ko coordinate karta hai. Isse ek **explicit state machine** banao, jisme har transition ke liye: allowed `from → to`, kaun actor kar sakta hai, aur kya side effects (events) hain.

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> PAYMENT_PENDING
    PAYMENT_PENDING --> PLACED: payment OK
    PAYMENT_PENDING --> CANCELLED: payment failed or timeout
    PLACED --> ACCEPTED: restaurant accepts
    PLACED --> REJECTED: restaurant rejects or no response
    PLACED --> CANCELLED: customer cancels (free)
    ACCEPTED --> PREPARING
    ACCEPTED --> CANCELLED: support or system
    PREPARING --> READY_FOR_PICKUP
    READY_FOR_PICKUP --> PICKED_UP: rider OTP
    PICKED_UP --> DELIVERED: customer OTP
    DELIVERED --> [*]
```

Rider assignment ek **parallel sub-state** hai (UNASSIGNED → OFFERED → ASSIGNED → AT_RESTAURANT), jo order ke main status se alag track hota hai, kyunki rider ACCEPTED ya PREPARING ke dauraan kabhi bhi assign ho sakta hai aur reassign bhi.

**Rules jo code mein enforce hon:**

- **Allowed transitions table**: `PLACED → PICKED_UP` nahi ho sakta (rider kitchen skip nahi kar sakta). DELIVERED, CANCELLED, REJECTED terminal hain.
- **Actor permissions**: sirf restaurant `READY_FOR_PICKUP` mark kare; sirf rider `PICKED_UP`/`DELIVERED` (OTP ke saath); customer free cancel sirf `PLACED` tak, uske baad support flow.
- **Idempotency**: har event ka `eventId`; same event dobara aaya (mobile retry, Kafka redelivery) toh ack karo par re-apply mat karo.
- **Optimistic concurrency in DB**: `UPDATE orders SET status = :to, version = version + 1 WHERE order_id = :id AND status = :from`. Do actors ek saath (customer cancel vs restaurant accept) → sirf ek jeetega; haarne wale ko current state ke saath error.
- **Timeouts as transitions**: restaurant ne 3 min mein accept nahi kiya → system `REJECTED` (auto-refund, customer ko alternatives). Rider assign nahi hua 10 min → ops alert, incentive surge. Yeh timers ek durable scheduler/delay queue se ([hld-d17](#/topic/hld-d17)).

Chhota Java model: transitions + actor permissions + duplicate events:

```java run
import java.util.*;

enum OrderState {
    CREATED, PAYMENT_PENDING, PLACED, ACCEPTED, PREPARING, READY_FOR_PICKUP,
    PICKED_UP, DELIVERED, CANCELLED, REJECTED
}

enum Actor { CUSTOMER, RESTAURANT, RIDER, SYSTEM }

record Transition(OrderState from, OrderState to, Actor by) {}

class OrderStateMachine {
    private static final Map<OrderState, Map<OrderState, Set<Actor>>> RULES = new EnumMap<>(OrderState.class);

    private static void allow(OrderState from, OrderState to, Actor... actors) {
        RULES.computeIfAbsent(from, k -> new EnumMap<>(OrderState.class))
             .put(to, EnumSet.copyOf(Arrays.asList(actors)));
    }

    static {
        allow(OrderState.CREATED, OrderState.PAYMENT_PENDING, Actor.SYSTEM);
        allow(OrderState.PAYMENT_PENDING, OrderState.PLACED, Actor.SYSTEM);
        allow(OrderState.PAYMENT_PENDING, OrderState.CANCELLED, Actor.SYSTEM, Actor.CUSTOMER);
        allow(OrderState.PLACED, OrderState.ACCEPTED, Actor.RESTAURANT);
        allow(OrderState.PLACED, OrderState.REJECTED, Actor.RESTAURANT, Actor.SYSTEM);
        allow(OrderState.PLACED, OrderState.CANCELLED, Actor.CUSTOMER);
        allow(OrderState.ACCEPTED, OrderState.PREPARING, Actor.RESTAURANT);
        allow(OrderState.ACCEPTED, OrderState.CANCELLED, Actor.SYSTEM);
        allow(OrderState.PREPARING, OrderState.READY_FOR_PICKUP, Actor.RESTAURANT);
        allow(OrderState.READY_FOR_PICKUP, OrderState.PICKED_UP, Actor.RIDER);
        allow(OrderState.PICKED_UP, OrderState.DELIVERED, Actor.RIDER);
    }

    private OrderState state = OrderState.CREATED;
    private final List<Transition> history = new ArrayList<>();
    private final Set<String> seenEvents = new HashSet<>();

    // eventId makes the handler idempotent: a retried event is acknowledged but not re-applied.
    synchronized String apply(String eventId, OrderState to, Actor by) {
        if (!seenEvents.add(eventId)) return "DUPLICATE (ignored)";
        Set<Actor> allowed = RULES.getOrDefault(state, Map.of()).get(to);
        if (allowed == null) return "REJECTED: " + state + " -> " + to + " not allowed";
        if (!allowed.contains(by)) return "REJECTED: " + by + " cannot move " + state + " -> " + to;
        history.add(new Transition(state, to, by));
        state = to;
        return "OK: now " + state;
    }

    synchronized OrderState state() { return state; }
    synchronized boolean isTerminal() { return !RULES.containsKey(state); }
    synchronized int historySize() { return history.size(); }
}

class Main {
    public static void main(String[] args) {
        OrderStateMachine o = new OrderStateMachine();
        String[][] events = {
            {"e1", "PAYMENT_PENDING", "SYSTEM"},
            {"e2", "PLACED", "SYSTEM"},
            {"e3", "PICKED_UP", "RIDER"},          // rider cannot skip the kitchen
            {"e4", "ACCEPTED", "RESTAURANT"},
            {"e4", "ACCEPTED", "RESTAURANT"},      // same event retried by the queue
            {"e5", "CANCELLED", "CUSTOMER"},       // customer cancel after acceptance goes via support
            {"e6", "PREPARING", "RESTAURANT"},
            {"e7", "READY_FOR_PICKUP", "RIDER"},   // only the restaurant marks food ready
            {"e8", "READY_FOR_PICKUP", "RESTAURANT"},
            {"e9", "PICKED_UP", "RIDER"},
            {"e10", "DELIVERED", "RIDER"},
            {"e11", "CANCELLED", "SYSTEM"},        // terminal state: nothing moves
        };
        for (String[] e : events) {
            String result = o.apply(e[0], OrderState.valueOf(e[1]), Actor.valueOf(e[2]));
            System.out.printf("%-4s %-10s -> %-16s : %s%n", e[0], e[2], e[1], result);
        }
        System.out.println("final=" + o.state() + " terminal=" + o.isTerminal() + " transitions=" + o.historySize());
    }
}
```

```output
e1   SYSTEM     -> PAYMENT_PENDING  : OK: now PAYMENT_PENDING
e2   SYSTEM     -> PLACED           : OK: now PLACED
e3   RIDER      -> PICKED_UP        : REJECTED: PLACED -> PICKED_UP not allowed
e4   RESTAURANT -> ACCEPTED         : OK: now ACCEPTED
e4   RESTAURANT -> ACCEPTED         : DUPLICATE (ignored)
e5   CUSTOMER   -> CANCELLED        : REJECTED: CUSTOMER cannot move ACCEPTED -> CANCELLED
e6   RESTAURANT -> PREPARING        : OK: now PREPARING
e7   RIDER      -> READY_FOR_PICKUP : REJECTED: RIDER cannot move PREPARING -> READY_FOR_PICKUP
e8   RESTAURANT -> READY_FOR_PICKUP : OK: now READY_FOR_PICKUP
e9   RIDER      -> PICKED_UP        : OK: now PICKED_UP
e10  RIDER      -> DELIVERED        : OK: now DELIVERED
e11  SYSTEM     -> CANCELLED        : REJECTED: DELIVERED -> CANCELLED not allowed
final=DELIVERED terminal=true transitions=7
```

Har galat move (rider ka kitchen skip karna, customer ka accepted order khud cancel karna, rider ka "food ready" mark karna, delivered order cancel) reject hua, aur `e4` ka retry dobara apply nahi hua. Real system mein yahi check DB ke `WHERE status = :from` aur `event_id UNIQUE` se bhi enforce hota hai.

### 3. Rider assignment: dispatch, batching and ETA

Naive: "order aaya, sabse paas wala free rider de do". Problems: rider 2 min mein pahunch gaya par khana 20 min mein banega (rider ka time waste, wo doosra order le sakta tha); paas wala rider shayad kisi aur order ke liye zyada sahi tha; ek hi restaurant ke do orders do riders le gaye jab ek le sakta tha.

**Better: batched matching every few seconds.**

1. **Collect** pending orders (jo ACCEPTED hain ya jinka food jaldi ready hoga) aur available riders (idle, ya delivery khatam karne wale jinka drop restaurant ke paas hai), ek city zone ke andar, har ~10–30 s ki window mein.
2. **Candidates**: har order ke liye Redis `GEOSEARCH` se restaurant ke X km ke riders.
3. **Score** har (order, rider) pair: rider ka restaurant tak ETA vs food ready time (ideal: rider ready time pe pahunche, na pehle na baad), customer tak total ETA vs promised ETA, rider ki fairness (kitne orders mile aaj), rider ka acceptance history, vehicle type.
4. **Assign**: yeh ek assignment problem hai (bipartite matching, min total cost). Greedy (best pairs pehle) ya Hungarian/min-cost-flow chhote zones pe. Global optimum per window, har order ka local best nahi.
5. **Offer**: rider ko offer push, 20–30 s mein accept nahi kiya → agle best rider ko. Accept → order ka rider set (conditional update `WHERE rider_id IS NULL`, taaki do dispatchers ek order do riders ko na dein).

**Batching (stacking).** Ek rider ek trip mein 2 orders: same restaurant ke do orders, ya paas paas ke restaurants se ek direction ke customers. Rule: doosre order ki wajah se pehle customer ka ETA ek limit (jaise +5–8 min) se zyada nahi badhna chahiye, aur khana thanda na ho. Peak hours mein batching rider supply ko effectively 20–40% badha deti hai (approximate; city aur time pe depend).

**ETA** teen tukdon ka sum, har ek ka apna model:

| Part | Kaise estimate | Signals |
|---|---|---|
| Food prep time | Restaurant ka bataya prep time × restaurant ki history | Kitchen load (open orders), dish type, time of day |
| Rider to restaurant | Road network routing + live traffic | Rider location, map data |
| Restaurant to customer | Routing + last-mile (apartment gate, lift, parking) | Address history ("is society mein 5 min extra") |

Promised ETA order place hote waqt dikhta hai, aur har event pe recompute hota hai (restaurant ne prep time badhaya, rider traffic mein phasa). Customer ko jhatke se mat badlo: smoothing aur conservative buffer.

::: interview
"Nearest rider kyun nahi?" ka achha jawab: dispatch ka goal total system efficiency hai: rider idle time kam, food ready time ke saath rider arrival align, batching se zyada orders per rider, aur promised ETA breach kam. Isliye short windows mein batch matching with a cost function, aur nearest sirf ek signal.
:::

### 4. Live tracking: location updates and WebSocket push

**Ingest.** 3 lakh riders × har 4 s = ~75K updates/s. Rider app updates batch karta hai (kharab network pe 2–3 points ek saath), aur sirf significant movement pe ya fixed interval pe bhejta hai (battery bachao). Location service:

- Redis GEO set per city: `GEOADD riders:blr lng lat rider_id` + rider hash (status, order, ts). Sirf latest value, overwrite. Redis cluster, city se sharded; ek node pe ~1 lakh+ ops/s.
- Kafka topic `rider-locations` (key = rider_id) for history, analytics, ETA model, fraud (GPS spoofing) checks, aur tracking fan-out.
- **Map matching**: GPS jitter (building ke andar 200 m jump) ko road network pe snap karo aur smooth karo, warna customer map pe rider udta hua dikhega.

**Fan-out to customers.** Har in-flight order ko ek customer (kabhi kabhi family ke 2–3 phones) dekh raha hai: 1:1 se thoda zyada, toh yeh "chat" jaisa fan-out hai, "celebrity feed" jaisa nahi.

```mermaid
sequenceDiagram
    participant R as Rider app
    participant L as Location service
    participant K as Kafka / pub-sub
    participant T as Tracking gateway
    participant C as Customer app
    C->>T: WebSocket open (orderId, auth)
    T->>K: subscribe order o_9KX2M7 (rider d_42)
    R->>L: location batch (every ~4 s)
    L->>L: Redis GEOADD + rider state
    L->>K: publish location (key rider d_42)
    K-->>T: location for d_42
    T-->>C: location update (lat, lng, heading)
    Note over T,C: on reconnect, client fetches current state via GET /orders/{id}
```

- **Tracking gateways** stateful hain (lakhs of WebSocket connections, [hld-03](#/topic/hld-03)). Ek gateway ko kaise pata ki rider d_42 ka update chahiye? Gateway local map rakhta hai `rider → [connections]` aur sirf un riders ke updates subscribe karta hai (Redis pub/sub channel per rider, ya Kafka consumer jo apne subscribed riders filter kare). Alternative: customer connection ko consistent hashing se `order_id` ke gateway pe route karo.
- **WebSocket vs SSE vs polling**: tracking mostly server → client hai, toh SSE bhi chalega; mobile apps mein WebSocket common hai. Fallback: har 10 s `GET /orders/{id}/track` polling. App background mein ho toh push notifications sirf status changes ke liye (picked up, arriving).
- **Throttle**: customer ko har update dena zaroori nahi; gateway per order 3–5 s mein ek update bheje; status events turant.
- Location data ka **privacy**: delivery ke baad customer ko rider location dikhna band; rider ko customer ka exact address sirf assignment ke baad.

### 5. Payments, refunds and peak-hour scaling

**Payments.** Flow e-commerce jaisa hai ([hld-d23](#/topic/hld-d23)): order `PAYMENT_PENDING` → gateway → webhook → `PLACED`. Food specific points:

- **Restaurant ko order tabhi bhejo jab payment confirm ho** (COD ke alawa), warna kitchen bina paise ka khana bana dega.
- Payment unknown state (timeout) → poll + reconciliation; customer ko "payment processing" screen, order restaurant ko tab tak nahi.
- **Authorize vs capture**: kuch methods pe pehle authorize, delivery ke baad final amount capture (item unavailable hua toh kam). UPI mein generally direct debit hota hai, toh adjust refunds se.

**Refunds** (event-driven, idempotent):

| Scenario | Refund | Kaun bharta hai |
|---|---|---|
| Restaurant rejected / no response | Full, automatic | Platform/restaurant (penalty) |
| Customer cancels before accept | Full | Nobody |
| Customer cancels after food prepared | Partial/none (policy) | Customer |
| Item missing / spilled (after delivery complaint) | Item-level partial | Restaurant or platform, after support review |
| Rider couldn't deliver (customer unreachable) | None ya partial, policy | |

- Refund request outbox event se payment service ko; `refund_id = orderId + reason + attempt` se idempotent, taaki double refund kabhi na ho. Gateway refund async hai (UPI turant, cards kuch din): status track karke customer ko update. Wallet/credits mein instant refund ek fast option.
- Ledger entries (customer, restaurant payout, rider earnings, platform commission) double-entry style, reconciliation ke saath ([hld-d14](#/topic/hld-d14)).

**Peak-hour scaling (dinner, IPL, New Year's Eve).**

- **Predictable peaks**: lunch aur dinner roz same time. **Pre-scale** 30–60 min pehle (scheduled autoscaling), reactive autoscaling pe bharosa mat karo. Big events (match final) ke liye ops capacity planning.
- **City isolation (cells)**: har city/region ek alag deployment cell ya shard group, taaki Bengaluru ka spike Delhi ko slow na kare aur ek bug ka blast radius ek city tak.
- **Demand shaping** (supply ka asli bottleneck riders hain, servers nahi): surge delivery fee, serviceability radius chhota, long-distance restaurants hide, "high demand" banner, batching aggressive, rider incentives.
- **Graceful degradation**: personalization/ranking fail → popular-in-your-area fallback list (precomputed); reviews/photos widgets off; tracking update interval badhao (4 s → 10 s) taaki location pipeline aur gateways saans lein. Ordering path ko priority (bulkheads, [hld-21](#/topic/hld-21)).
- **Kitchen throttling**: restaurant ke open orders zyada → uski ranking neeche ya temporary pause, taaki 60-min delays na banein.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Serviceability | Radius from restaurant | Polygons + dynamic rules (supply, rain, load) | Polygons + dynamic: road reality aur live supply; precomputed per geo cell |
| Menu freshness | No cache, always DB | Versioned menu cache + availability overlay | Cache + overlay: menus read-heavy, stock bits fresh |
| Order status | Free-form status updates | Explicit state machine with actor rules, conditional updates, eventIds | State machine: three actors, retries, races; invalid moves impossible |
| Rider assignment | Nearest idle rider, instantly | Batched matching every 10–30 s with cost function and stacking | Batched: better global efficiency and ETA; few seconds wait acceptable |
| Location store | Orders DB | Redis GEO (latest) + Kafka (history) | Redis: 75K writes/s, only latest matters; history to cold storage |
| Tracking transport | Polling | WebSocket/SSE with polling fallback | Push: fresh, fewer requests; fallback for flaky networks |
| Refund execution | Synchronous in cancel API | Event-driven, idempotent refund via outbox | Async + idempotent: gateway slow/flaky, never double refund |
| Scaling peaks | Reactive autoscaling | Scheduled pre-scaling + city cells + demand shaping | Peaks predictable; riders are the real bottleneck |

## Failures, bottlenecks and scaling

**10× scale pe:**

- **Location pipeline** sabse pehle: 750K updates/s. Fix: Redis cluster per city, update interval adaptive (idle rider kam bheje), Kafka partitions badhao, gateway throttling.
- **Dispatch** per zone compute heavy (matching). Fix: city → zones partition, har zone ka matcher alag; zones ke border pe overlap.
- **Discovery**: cell-level precomputed lists aur ranking feature cache; ES replicas.
- **Orders DB**: order_id/city sharding, hot restaurant (ek famous biryani place pe 2,000 orders/hour) ka load fine hai, writes per order kuch hi hain.

**Failure scenarios:**

| Failure | Effect | Recovery |
|---|---|---|
| Restaurant tablet offline | Orders accept nahi ho rahe | Fallback: IVR call/SMS; 3 min timeout → auto-reject + refund; restaurant auto-pause |
| Rider app loses network | Location stale, status events delayed | App queues events with eventIds, retries; stale location > 60 s → ops alert; customer sees "last updated" |
| Rider cancels after accepting | Order without rider | Reassign via dispatch with priority; rider penalty/fairness rules |
| Dispatch service down | No new assignments | Stateless restart; pending orders re-read from DB/Kafka; fallback simple nearest-rider mode |
| Tracking gateway crash | Customers' sockets drop | Clients reconnect (another gateway), GET current state; no data loss (state in DB) |
| Payment webhook lost | Order stuck in PAYMENT_PENDING | Poll gateway + reconciliation; restaurant notified only after confirm |
| Redis GEO node down | Rider positions missing for a shard | Replica failover; riders re-send location in ~4 s, state self-heals |

**Monitoring:** orders/min per city vs forecast, restaurant accept time and auto-reject rate, time-to-assign rider (p50/p95), % orders with rider waiting at restaurant > 10 min, promised vs actual ETA error, location update lag, WebSocket connections and drop rate, payment success rate, refund backlog, stuck orders (no transition for N min per state).

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope: three actors, restaurant delivery only, own riders, online + COD, scale |
| 5–9 | Estimates: orders/s small, rider location ~75K/s large, menus small, in-flight orders via Little's Law |
| 9–13 | APIs: feed, menu, place order (idempotency), partner accept/ready, rider location and pickup/deliver, track WebSocket |
| 13–18 | Data model: orders + events (SQL), menus (cache), rider state (Redis GEO), location history (Kafka → cold) |
| 18–22 | HLD diagram + order walkthrough |
| 22–38 | Deep dives: order state machine; rider assignment with batching and ETA; live tracking pipeline; discovery/serviceability; payments/refunds |
| 38–43 | Peak hour plan and failures (restaurant offline, rider drop, webhook lost) |
| 43–45 | Trade-offs recap |

**L4 (SDE-2) answer must cover:** serviceable restaurant discovery via geo index, menu caching, explicit order state machine with idempotent events, rider assignment using geo search of nearby riders, location in Redis not the orders DB, WebSocket tracking, payment before sending order to restaurant, refunds on cancel/reject.

**What makes it L5:** batched matching with a cost function (ready time alignment, batching limits, fairness), three-part ETA, precomputed per-cell serviceability with dynamic rules, menu version + availability overlay, conditional updates for actor races, timeouts as durable transitions, map matching, gateway subscription design, city cells and demand shaping since riders are the real bottleneck.

**Common follow-ups:**

- *"Customer ne cancel kiya aur same time restaurant ne accept kiya?"* Dono conditional update `WHERE status = 'PLACED'` karte hain; jo pehle commit hua wahi jeeta, doosre ko current state ke saath error.
- *"Rider GPS spoof kar raha hai?"* Speed/jump plausibility checks, device integrity signals, OTP at pickup and drop, location history audit.
- *"Kaise pata ki restaurant overloaded hai?"* Open orders, actual vs stated prep time history, ready-time delays; ranking mein penalty ya auto-pause.
- *"Multiple restaurants se ek order?"* Out of scope generally; ho toh parent order + child orders per restaurant, ek rider ya multiple, ETA max of parts.
- *"Ratings kab aur kaise?"* DELIVERED event ke baad async prompt; restaurant aur rider ke alag ratings, fraud/outlier filtering.

## Quick recap

- Three-sided marketplace: customer, restaurant, rider; order state machine sabko coordinate karta hai.
- Discovery: serviceability (polygon, open, rider supply, load) precomputed per geo cell; rank with ML signals; ES for search.
- Menus: versioned cached document + fast item-availability overlay; price re-validated at order time.
- State machine: allowed transitions + actor permissions + eventId idempotency + `WHERE status = :from` conditional updates + timeouts as transitions.
- Restaurant ko order sirf payment confirm hone ke baad (COD ke alawa).
- Dispatch: batched matching every 10–30 s, cost = ready-time alignment + ETA + fairness; stacking with ETA limits; offer with timeout, conditional assign.
- ETA = prep + rider to restaurant + restaurant to customer, recomputed on events.
- Location: ~75K writes/s → Redis GEO (latest) + Kafka (history); map matching; tracking gateways push via WebSocket with throttling and reconnect.
- Refunds: event-driven, idempotent refund ids, ledger + reconciliation.
- Peaks predictable: pre-scale, city cells, demand shaping (riders bottleneck), graceful degradation.

::: card
@q Food delivery mein "serviceability" kaise decide karte ho?
@a Restaurant is address pe abhi deliver kar sakta hai ya nahi: delivery polygon/radius (road reality ke hisaab se), open hours aur manual pause, area mein rider supply, kitchen load, weather. Static part (polygon ∩ geo cell) har cell ke liye precompute karke cache; request time pe sirf dynamic filters (open, paused, supply) lagte hain.
:::

::: card
@q Menu ko cache kaise karte ho jab items out of stock hote rehte hain?
@a Poora menu ek versioned document, Redis + CDN pe, key mein version; menu edit = naya version, purana TTL se khatam. Item availability ek alag chhota overlay (Redis hash per restaurant) jo response mein merge hota hai, toh stock changes menu cache invalidate nahi karte. Order placement pe price aur stock source of truth se re-validate.
:::

::: card
@q Order lifecycle ko state machine ki tarah kyun model karte ho?
@a Teen actors (customer, restaurant, rider) aur system timers ek order ko badalte hain, retries aur races ke saath. Explicit allowed transitions + actor permissions se invalid moves (rider kitchen skip kare) impossible; eventId se duplicate events ignore; DB mein UPDATE ... WHERE status = :from se concurrent transitions mein sirf ek jeetta hai.
:::

::: card
@q Customer cancel aur restaurant accept ek saath aaye. Kya hoga?
@a Dono conditional update karte hain: UPDATE orders SET status = X WHERE id = ? AND status = 'PLACED'. Jo pehle commit hua (rows affected 1) wahi jeeta; doosre ko 0 rows milte hain aur current state ke saath error. Agar accept jeeta toh customer ko support/paid-cancel flow dikhao.
:::

::: card
@q Rider assignment mein nearest rider kyun nahi?
@a Nearest rider jaldi pahunch ke 15 min idle wait kar sakta hai, kisi aur order ke liye zyada sahi ho sakta hai, aur batching miss hoti hai. Better: har 10–30 s zone ke pending orders aur available riders ka batch matching with cost function (rider arrival vs food ready time, total ETA vs promise, fairness), offer with timeout, conditional assign.
:::

::: card
@q Order batching (stacking) kab allow karte ho?
@a Ek rider ek trip mein do orders tab le jab same ya paas ke restaurants hon aur drops ek direction mein hon, aur pehle customer ka ETA ek limit (jaise +5–8 min) se zyada na badhe. Peak pe yeh effective rider supply badhata hai; non-peak pe kam use karo kyunki ETA thoda badhta hai.
:::

::: card
@q Delivery ETA kaise nikalte ho?
@a Teen parts: food prep time (restaurant ka stated time × history, kitchen load), rider to restaurant (routing + live traffic), restaurant to customer (routing + last-mile jaise society gate, lift). Har part ka model; order place pe promise, har event pe recompute, customer ko smoothing ke saath dikhao.
:::

::: card
@q Rider location updates ko kahan store karte ho aur kyun?
@a ~75K updates/s aur sirf latest value matter karti hai, toh Redis GEO set per city (GEOADD, GEOSEARCH for dispatch) + rider state hash. History Kafka se cold storage (analytics, disputes, ETA training). Orders DB mein daaloge toh write load 400× badhega bina fayde ke.
:::

::: card
@q Live tracking customer tak kaise pahunchti hai?
@a Rider app ~4 s mein location bhejta hai → location service Redis update + Kafka/pub-sub publish. Customer app tracking gateway se WebSocket (ya SSE) kholta hai; gateway us order ke rider ka channel subscribe karta hai aur throttled updates push karta hai. Reconnect pe GET se current state; polling fallback. GPS jitter ke liye map matching.
:::

::: card
@q Restaurant ko order kab bhejna chahiye online payment mein?
@a Sirf payment confirm (webhook/verified) hone ke baad, warna kitchen bina paise ka khana bana sakta hai. Payment unknown state mein order PAYMENT_PENDING rahe, poll + reconciliation. COD orders seedha PLACED, saath mein fraud/RTO risk checks.
:::

::: card
@q Food delivery ke dinner peak ke liye kya plan karoge?
@a Peaks predictable hain: 30–60 min pehle scheduled pre-scaling; city-wise cells taaki ek city ka spike doosri ko na chhuye; demand shaping kyunki asli bottleneck riders hain (surge fee, chhota radius, batching, incentives); graceful degradation (fallback ranking, widgets off, tracking interval badhao) aur ordering path ko bulkhead priority.
:::

::: card
@q Refunds ko safe kaise banate ho?
@a Cancel/reject event outbox se payment service ko jaata hai, refund ek deterministic idempotency key (orderId + reason + attempt) ke saath, taaki retry pe double refund na ho. Gateway refund async hai, status track karo; instant option wallet credit. Ledger entries aur reconciliation se paisa match.
:::

::: quiz
@q 3 lakh active riders har 4 second mein location bhejte hain. Approx write rate?
@options
- 7,500/s
- 75,000/s
- 7.5 lakh/s
- 1,200/s
@answer 2
@explain 3,00,000 / 4 = 75,000 updates/s. Order writes (~200/s peak) se ~400× zyada, isliye location alag in-memory geo store mein.
:::

::: quiz
@q Order status PLACED hai. Rider app se PICKED_UP event aata hai. Sahi behaviour?
@options
- Accept karo, rider ne khana utha liya hoga
- Reject karo: PLACED → PICKED_UP allowed transition nahi hai (restaurant ne accept/ready nahi kiya)
- Order cancel kar do
- Status ko seedha DELIVERED kar do
@answer 2
@explain State machine sirf allowed transitions accept karti hai. Kitchen steps skip nahi ho sakte; aisa event bug, fraud ya out-of-order delivery ka sign hai.
:::

::: quiz
@q Restaurant app ka same "accept" event network retry se do baar aaya. Kya hona chahiye?
@options
- Dono apply ho, status do baar ACCEPTED
- Doosra event eventId se duplicate pehchana jaaye aur ignore ho (ack ke saath)
- Order cancel ho jaaye
- Error return karke restaurant ko dobara accept karne bolo
@answer 2
@explain Har state-changing event ka unique eventId hota hai. Handler idempotent hai: duplicate ko acknowledge karo par side effects dobara mat chalao.
:::

::: quiz
@q Rider dispatch mein "batched matching every 10–30 s" ka main fayda?
@options
- Kam servers lagte hain
- Window ke saare orders aur riders ko saath dekh ke globally better assignment (ready-time alignment, batching, fairness), sirf har order ka local nearest nahi
- Riders ko kam orders milte hain
- Customer ko ETA nahi dikhana padta
@answer 2
@explain Greedy nearest-first ek order ke liye achha, system ke liye bura ho sakta hai. Chhoti window mein matching total cost minimize karti hai; few seconds ka wait acceptable hai kyunki khana waise bhi ban raha hai.
:::

::: quiz
@q Menu cache mein "Butter Chicken out of stock" ko efficiently kaise reflect karoge?
@options
- Har stock change pe poora menu cache invalidate
- Menu cache hata do
- Versioned menu cached rakho aur alag item-availability overlay (Redis hash) merge karo
- Customer ko order place karne do, restaurant reject karega
@answer 3
@explain Stock bits bahut baar badalte hain, menu document kam. Overlay se cache hit ratio high rehta hai aur stock fresh. Order pe final re-validation phir bhi hoti hai.
:::

::: quiz
@q Dinner peak pe sabse bada bottleneck aksar kya hota hai, aur uska fix?
@options
- CPU; bas autoscaling
- Riders ki supply; demand shaping (surge fee, chhota radius, batching, incentives) ke saath pre-scaling aur degradation
- DNS; CDN lagao
- Payment gateway; COD band karo
@answer 2
@explain Servers pre-scale ho sakte hain, riders turant nahi badhte. Isliye demand aur supply dono ko shape karna padta hai; systems side pe scheduled pre-scaling aur graceful degradation.
:::

::: quiz
@q Customer ka tracking WebSocket gateway crash se toot gaya. Kya hona chahiye?
@options
- Order cancel ho jaata hai
- Client doosre gateway se reconnect kare aur GET /orders/{id} se current state le; data DB mein safe hai
- Customer ko app reinstall karna padega
- Rider ko order dobara pick up karna padega
@answer 2
@explain Gateway sirf ek push layer hai, source of truth orders DB aur location store hain. Reconnect + state fetch se tracking resume; polling fallback bhi.
:::
