# CQRS, event sourcing & the outbox pattern

Pichhle chapter ([hld-18](#/topic/hld-18)) mein Kafka aur events ka power dekha: order service "OrderPlaced" publish kare aur email, analytics, loyalty sab apne aap kaam karein. Par ek sawaal chhod diya tha jo har event-driven design mein interviewer zaroor poochta hai: **"Order DB mein save hua aur Kafka pe event gaya, dono atomic kaise? DB commit ke baad service crash ho gayi toh?"** Is chapter mein teen related patterns hain jo is duniya ko sambhalte hain: **transactional outbox** (DB write aur event publish ko reliable banana), **CQRS** (write model aur read model alag karna), aur **event sourcing** (state ki jagah events hi store karna). Teeno powerful hain aur teeno galat jagah lagao toh system ko bewajah complex bana dete hain, isliye "kab nahi" bhi utna hi important hai.

## Dual-write problem: do systems, ek atomic kaam nahi

Order service ka naive code:

```java nocheck
@Transactional
public void placeOrder(Order order) {
    orderRepository.save(order);                         // write 1: Postgres
    kafkaTemplate.send("order-events", order.id(), new OrderPlaced(order));   // write 2: Kafka
}
```

Do alag systems (Postgres aur Kafka) mein likhna = **dual write**. In dono ke beech koi shared transaction nahi hai. Ab failures socho:

| Kya hua | Result |
|---|---|
| DB commit hua, phir Kafka send fail (broker down, network, pod crash) | Order hai, event **nahi**. Email nahi gayi, inventory reserve nahi hui. Silent data loss. |
| Kafka send pehle, phir DB commit fail (constraint violation, deadlock) | Event gaya ek aise order ka jo **exist hi nahi karta**. Downstream ne ghost order ki email bhej di. |
| Upar wala code: `send()` transaction ke **andar** hai, commit baad mein | Event Kafka mein chala gaya, phir transaction rollback hua → wahi ghost event. Aur consumer ne event padha, DB mein order dhoondha, commit abhi hua nahi tha → "not found". |
| `send()` async hai aur service us waqt restart hui | Producer buffer mein pada event kho gaya. |

```mermaid
sequenceDiagram
    participant S as Order service
    participant D as Postgres
    participant K as Kafka
    S->>D: INSERT order (commit OK)
    S-xK: publish OrderPlaced (crash / timeout)
    Note over D,K: DB says order exists, Kafka never heard of it
```

"Retry kar lenge" se kaam nahi chalta: retry karne wala process hi crash ho gaya toh retry kaun karega? Aur "dono ko 2PC / XA transaction mein daal do" bhi practical nahi: Kafka XA support nahi karta, 2PC slow hai aur coordinator ke girne pe locks atak jaate hain ([hld-16](#/topic/hld-16)).

Asli insight: **ek hi system mein atomic write karo, aur doosre system tak baad mein reliably pahunchao.** Yahi outbox hai.

::: interview
Interviewer jab bhi design mein "service DB update karti hai aur event publish karti hai" sune, woh dual-write pakdega. Khud pehle bolo: "Yahan dual-write problem hai, DB aur Kafka atomic nahi. Main transactional outbox use karunga: event usi DB transaction mein outbox table mein, aur ek relay (Debezium CDC) usse Kafka tak le jaayega. Delivery at-least-once hogi, consumers event id se dedup karenge."
:::

## Transactional outbox pattern

Idea simple hai: event ko seedha Kafka mein bhejne ke bajaye, **usi database mein ek `outbox` table mein row ki tarah likho, usi local transaction mein** jisme business data likh rahe ho. Ab dono ya toh saath commit honge ya saath rollback. Phir ek alag process (**relay** / message relay) outbox se rows padh ke Kafka pe publish karta hai.

```mermaid
flowchart LR
    S[Order service] -->|"one local transaction"| DB[("Postgres: orders + outbox")]
    DB --> R["Relay (poller or CDC)"]
    R --> K[(Kafka)]
    K --> C1[Email service]
    K --> C2[Inventory service]
```

Outbox table ka typical shape:

```sql
CREATE TABLE outbox (
    id             BIGSERIAL PRIMARY KEY,         -- order of insertion
    event_id       UUID         NOT NULL UNIQUE,  -- consumers dedup on this
    aggregate_type VARCHAR(64)  NOT NULL,         -- e.g. 'Order' -> topic name
    aggregate_id   VARCHAR(64)  NOT NULL,         -- e.g. order id -> Kafka key
    event_type     VARCHAR(64)  NOT NULL,         -- e.g. 'OrderPlaced'
    payload        JSONB        NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    published_at   TIMESTAMPTZ                    -- NULL = not yet published (polling style)
);

-- Inside the SAME transaction as the business write:
BEGIN;
INSERT INTO orders (id, user_id, amount, status) VALUES ('o-42', 'u-7', 1299, 'PLACED');
INSERT INTO outbox (event_id, aggregate_type, aggregate_id, event_type, payload)
VALUES ('6f1c...', 'Order', 'o-42', 'OrderPlaced', '{"orderId":"o-42","amount":1299}');
COMMIT;
```

Ab guarantee: **agar order commit hua, toh event bhi commit hua.** Event kabhi kho nahi sakta (outbox row DB mein durable hai), aur ghost event bhi nahi ban sakta (rollback pe outbox row bhi gayi).

Spring mein yeh aisa dikhta hai:

```java nocheck
@Service
class OrderService {
    private final OrderRepository orders;
    private final OutboxRepository outbox;
    private final ObjectMapper json;

    @Transactional                       // ONE local DB transaction for both inserts
    public Order placeOrder(PlaceOrderCommand cmd) {
        Order order = orders.save(Order.place(cmd));
        outbox.save(new OutboxEvent(
                UUID.randomUUID(), "Order", order.id(), "OrderPlaced",
                json.writeValueAsString(new OrderPlaced(order.id(), order.amount()))));
        return order;                    // no Kafka call here at all
    }
}
```

Ab sawaal: outbox se Kafka tak kaun le jaaye? Do tareeke.

### Relay option 1: polling publisher

Ek background job har kuch sau milliseconds mein outbox poll karta hai:

```sql
-- Grab a batch; SKIP LOCKED lets several relay instances work without blocking each other
SELECT id, event_id, aggregate_id, event_type, payload
FROM outbox
WHERE published_at IS NULL
ORDER BY id
LIMIT 100
FOR UPDATE SKIP LOCKED;

-- after Kafka acks the batch:
UPDATE outbox SET published_at = now() WHERE id IN (...);   -- or DELETE
```

- **Fayde**: simple, sirf SQL aur ek scheduled job. Koi naya infra nahi.
- **Nuksaan**: polling interval jitni latency (100 ms – 1 s); khaali polls bhi DB pe load; outbox table ko clean karna padta hai (published rows delete / partition drop), warna table phoolti rehti hai.
- **Ordering**: `SKIP LOCKED` ke saath kai relay instances parallel chalein toh ek hi aggregate ke events alag instances mein jaake **reorder** ho sakte hain. Per-aggregate ordering chahiye toh ek hi active relay (leader election / single instance), ya aggregate id ke hash se relays ko kaam baanto.

### Relay option 2: CDC (log tailing) with Debezium

Har serious database ek **transaction log** likhta hai: Postgres ka WAL, MySQL ka binlog. **Change Data Capture (CDC)** tool is log ko padh ke har committed row change ko event bana deta hai. **Debezium** (Kafka Connect pe chalne wala open-source CDC connector) iska standard hai.

- Debezium outbox table pe naye INSERTs ko WAL se padhta hai aur Kafka pe publish karta hai. Debezium ka **outbox event router** (ek SMT, single message transform) row ke `aggregate_type` se topic, `aggregate_id` se Kafka key aur `payload` se message value banata hai.
- Outbox rows publish ke turant baad delete kar sakte ho (Debezium ne INSERT log se padh liya; DELETE event ignore hota hai). Kuch log toh insert karke same transaction mein delete bhi kar dete hain, table hamesha khaali.
- **Fayde**: near real-time (milliseconds), DB pe polling load nahi, commit order mein events (log order = commit order).
- **Nuksaan**: Kafka Connect + Debezium chalana aur monitor karna (naya infra), DB pe logical replication config, aur ek khatarnaak failure mode: **Postgres mein connector down hai toh replication slot WAL ko hold karke rakhta hai**, aur disk bhar sakti hai. Slot lag pe alert zaroori hai.

| | Polling publisher | CDC (Debezium) |
|---|---|---|
| Latency | Poll interval (100 ms – seconds) | Milliseconds |
| DB load | Har poll ek query | Log padhna, query nahi |
| Infra | Sirf app code | Kafka Connect, Debezium, replication config |
| Ordering | Single relay ya hash-partitioned relays chahiye | Commit order naturally |
| Failure gotcha | Table bloat, double publish | Replication slot WAL bhar de, connector ops |
| Kab | Chhota/medium scale, simple start | High volume, low latency, platform team ho |

### CDC bina outbox ke? (direct table CDC)

Debezium seedha `orders` table ke changes bhi stream kar sakta hai, outbox ke bina. Yeh cache invalidation ya search index sync ke liye badhiya hai ([hld-13](#/topic/hld-13)). Par domain events ke liye outbox better hai: direct CDC tumhari **internal table schema** ko public contract bana deta hai (column rename kiya toh downstream toota), aur row change "status column badla" batata hai, business intent ("OrderCancelled because payment failed") nahi. Outbox mein tum ek clean, versioned event design karte ho.

### Relay demo: crash ke baad duplicate, inbox se dedup

Neeche toy version: ek "DB" jisme orders aur outbox ek hi transaction (synchronized method) mein badalte hain, ek polling relay jo publish ke baad aur mark karne se pehle crash hota hai, aur ek consumer jo inbox (processed event ids) se duplicates hatata hai.

```java run
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

record OutboxRow(long id, String eventId, String payload) {}

// Stand-in for one relational DB: the orders table and the outbox table change in ONE transaction.
final class OrderDb {
    final Map<String, String> orders = new TreeMap<>();
    final List<OutboxRow> outbox = new ArrayList<>();
    private long nextId = 1;

    synchronized void placeOrder(String orderId, long amount) {   // synchronized = our "transaction"
        orders.put(orderId, "PLACED");
        outbox.add(new OutboxRow(nextId++, "evt-" + orderId, "OrderPlaced{" + orderId + "," + amount + "}"));
    }

    synchronized List<OutboxRow> unpublished(int limit) {           // SELECT ... ORDER BY id LIMIT n
        return List.copyOf(outbox.subList(0, Math.min(limit, outbox.size())));
    }

    synchronized void markPublished(long rowId) {                   // or DELETE the row
        outbox.removeIf(r -> r.id() == rowId);
    }
}

// Stand-in for Kafka: an append-only list.
final class Broker {
    final List<OutboxRow> log = new ArrayList<>();
    synchronized void publish(OutboxRow row) { log.add(row); }
}

// Polling relay: read outbox rows in order, publish, then mark them done.
final class OutboxRelay {
    private final OrderDb db;
    private final Broker broker;
    OutboxRelay(OrderDb db, Broker broker) { this.db = db; this.broker = broker; }

    int pollOnce(boolean crashAfterPublish) {
        List<OutboxRow> batch = db.unpublished(10);
        for (OutboxRow row : batch) broker.publish(row);
        if (crashAfterPublish) return batch.size();          // published, but never marked
        for (OutboxRow row : batch) db.markPublished(row.id());
        return batch.size();
    }
}

// Idempotent consumer: an "inbox" of processed event ids. In a real service the inbox insert
// and the business update happen in the same local transaction.
final class EmailService {
    private final Set<String> inbox = new LinkedHashSet<>();
    int emailsSent;

    void handle(OutboxRow event) {
        if (!inbox.add(event.eventId())) return;             // already processed -> skip
        emailsSent++;
    }
}

class Main {
    public static void main(String[] args) {
        OrderDb db = new OrderDb();
        Broker broker = new Broker();
        OutboxRelay relay = new OutboxRelay(db, broker);

        db.placeOrder("o-1", 499);
        db.placeOrder("o-2", 1299);
        System.out.println("orders " + db.orders + ", outbox rows " + db.outbox.size());

        System.out.println("relay run 1 published " + relay.pollOnce(true) + " then crashed");
        db.placeOrder("o-3", 99);
        System.out.println("relay run 2 published " + relay.pollOnce(false));
        System.out.println("outbox rows left " + db.outbox.size() + ", broker log size " + broker.log.size());

        EmailService email = new EmailService();
        broker.log.forEach(email::handle);
        System.out.println("events delivered " + broker.log.size() + ", emails sent " + email.emailsSent);
    }
}
```

```output
orders {o-1=PLACED, o-2=PLACED}, outbox rows 2
relay run 1 published 2 then crashed
relay run 2 published 3
outbox rows left 0, broker log size 5
events delivered 5, emails sent 3
```

Sabak: outbox **koi event khota nahi**, par relay crash ke baad **duplicate publish** ho sakta hai (o-1 aur o-2 do baar gaye). Yani outbox ki guarantee **at-least-once** hai. Isliye har outbox design ke saath doosra aadha hissa hamesha aata hai: **idempotent consumer**.

## Inbox pattern / idempotent consumer

Consumer side pe duplicates teen jagah se aate hain: relay double publish, Kafka producer retries (idempotent producer se kaafi had tak band), aur consumer ka commit-se-pehle crash ya rebalance ([hld-18](#/topic/hld-18)). Fix ek hi hai: **consumer ko aisa banao ki ek event do baar aaye toh effect ek hi baar ho.**

**Inbox table** (processed messages table):

```sql
CREATE TABLE inbox (
    consumer     VARCHAR(64) NOT NULL,     -- which handler processed it
    event_id     UUID        NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (consumer, event_id)
);
```

```java nocheck
@KafkaListener(topics = "order-events", groupId = "loyalty")
@Transactional
public void onOrderPlaced(OrderPlaced event) {
    // 1. Try to record the event id; the primary key rejects a second insert.
    int inserted = jdbc.update("""
            INSERT INTO inbox (consumer, event_id) VALUES ('loyalty', ?)
            ON CONFLICT DO NOTHING""", event.eventId());
    if (inserted == 0) return;                            // duplicate -> already handled

    // 2. Business effect in the SAME local transaction as the inbox insert.
    loyaltyRepository.addPoints(event.userId(), event.amount() / 100);
}
// Offset is committed after this method returns, i.e. after the DB commit.
```

Kyun kaam karta hai: inbox row aur loyalty points **ek hi transaction** mein. Crash commit se pehle hua → dono rollback, event dobara aayega aur process hoga. Crash commit ke baad (offset commit se pehle) → event dobara aayega, inbox insert conflict karega, skip. Dono cases mein points **exactly ek baar**.

Kuch practical points:

- **Inbox ki safai**: rows hamesha ke liye mat rakho. Retention dedup window jitni (jaise 7–30 din, Kafka retention se zyada), phir delete ya partition drop.
- **Natural idempotency** jahan ho sake: `UPDATE orders SET status = 'SHIPPED' WHERE id = ?` do baar chalao, same result. `balance = balance + 100` idempotent nahi; isko event id ke saath record karo.
- **Version / sequence check**: event mein aggregate ka version bhejo; consumer apne read model mein last applied version rakhe aur purane ya duplicate version ko ignore kare. Isse out-of-order events bhi sambhal jaate hain.
- **Outbox + inbox saath**: service A outbox se publish karti hai, service B inbox se consume karke apna kaam aur apna outbox event ek transaction mein. Isse poori chain mein "effectively-once" milta hai. Saga steps aise hi bante hain ([hld-16](#/topic/hld-16)).

::: tip
Interview mein yaad rakhne ka formula: **outbox = "kuch khoyega nahi" (producer side), inbox = "kuch do baar nahi hoga" (consumer side).** Dono milke at-least-once delivery ko effectively-once processing bana dete hain. Idempotency keys aur dedup ki detail [hld-17](#/topic/hld-17) mein.
:::

## CQRS: write model aur read model alag

**CQRS = Command Query Responsibility Segregation.** Naam bhaari hai, idea simple: **jo model data badalta hai (commands) aur jo model data dikhata hai (queries), woh alag alag ho sakte hain.**

Kyun? Kyunki likhne aur padhne ki zarooratein aksar bilkul alag hoti hain:

- **Write side** ko chahiye: business rules, validation, invariants ("stock negative nahi hoga"), transactions, normalized data. Write rate kam ho sakta hai.
- **Read side** ko chahiye: tez queries, alag alag shapes (order list screen, admin dashboard, search, analytics), denormalized data, aur read rate aksar 10–100x zyada.

Ek hi model dono kaam kare toh ya toh queries mein 7 table joins, ya entity classes mein UI ke liye ajeeb fields. CQRS kehta hai: dono ko apna apna model do.

### CQRS ke levels

CQRS ek switch nahi hai, ek spectrum hai:

1. **Code level**: same DB, par code mein commands aur queries alag. Commands domain entities + repositories se jaate hain; queries seedha SQL / projections (DTO) se, entities load kiye bina. Spring Data mein `@Query` se DTO projection ya jOOQ for reads. Yeh almost free hai aur aksar kaafi hota hai.
2. **Separate read tables, same DB**: write tables normalized; ek denormalized `order_summary_view` table (ya materialized view) jo write ke saath ya trigger / event se update hota hai.
3. **Separate read stores**: write DB (Postgres) se events nikalte hain (outbox / CDC → Kafka), aur **projectors** alag read stores banate hain: Elasticsearch (search), Redis (counters, leaderboard), Cassandra / DynamoDB (user timeline), ClickHouse (analytics). Yahi "full CQRS" hai.

```mermaid
flowchart LR
    U[Client] -->|"command: PlaceOrder"| W[Write model]
    W --> WDB[("Postgres (normalized)")]
    WDB -->|"outbox / CDC"| K[(Kafka)]
    K --> P1[Projector]
    K --> P2[Projector]
    P1 --> R1[("Elasticsearch: order search")]
    P2 --> R2[("Redis: seller dashboard counts")]
    U -->|"query"| Q[Read API]
    Q --> R1
    Q --> R2
```

Real example: e-commerce mein seller dashboard ko "aaj ke orders, revenue, pending shipments, top products" ek click mein chahiye. Write DB pe yeh har baar aggregation query hai. CQRS mein ek projector har OrderPlaced/OrderShipped event pe Redis/ek summary table update karta hai, aur dashboard ek simple key lookup ban jaata hai.

### Eventual consistency: CQRS ka asli kharcha

Level 3 mein read model write se **thoda peeche** chalta hai (milliseconds se seconds, lag pe depend). Classic bug: user ne profile update kiya, page refresh hua, purana naam dikha, kyunki projector ne event abhi process nahi kiya. User ko lagta hai save hi nahi hua.

Fixes (read-your-writes ke liye, [hld-10](#/topic/hld-10) mein replication lag ke saath bhi yahi dekha tha):

- **Command ka response hi naya state lauta de**: UI usi se render kare, read model se dobara mat padho.
- **Optimistic UI**: client apne local state mein turant change dikhaye.
- **Version token**: command response mein version (jaise `v=17`) do; query pe client bheje "mujhe kam se kam v17 chahiye"; read API tab tak wait/poll kare ya write model se padhe.
- **Critical reads write model se**: "kya meri payment successful hui?" jaisa sawaal projection se nahi, source of truth se.

### Projections rebuild karna

Read model **derived data** hai, source of truth nahi. Isliye: read model ka schema badalna hai, ya projector mein bug tha → read store drop karo, events shuru se **replay** karke rebuild karo (Kafka retention / compacted topics / event store se). Naya read model chahiye (jaise "returns by reason" report)? Naya projector likho aur history se bhar do. Yeh CQRS + events ki sabse badi superpower hai. Rebuild ke dauraan purana read model serve karte raho, naya ready hone pe switch (blue-green projection).

## Event sourcing: state nahi, events store karo

Normal (CRUD) system **current state** store karta hai: `accounts` table mein `balance = 1250`. Kaise 1250 hua? Pata nahi (jab tak alag audit log na banaya ho).

**Event sourcing** mein source of truth **events ki list** hai:

```text
AccountOpened(owner=asha)
MoneyDeposited(1000)
MoneyWithdrawn(200)
MoneyDeposited(500)
MoneyWithdrawn(100)
MoneyDeposited(50)
--------------------------
current balance = fold(events) = 1250
```

Current state kahin store nahi hai; woh events ko order mein **apply (replay / fold)** karke nikalti hai. Yeh idea naya nahi: bank ka ledger, accountant ka journal, aur **Git** (commits = events, working tree = current state) sab event sourcing hi hain.

### Building blocks

- **Event**: ek immutable fact jo **ho chuka** hai, past tense mein: `MoneyWithdrawn`, `OrderShipped`. Kabhi update ya delete nahi hota. Galti sudharni hai toh naya compensating event (`WithdrawalReversed`), jaise accounting mein.
- **Aggregate / stream**: ek entity ke events ki ordered list, jaise `account-42` stream. Har event ka stream ke andar version number (0, 1, 2, ...).
- **Command handling**: (1) stream load karo aur replay karke current state banao, (2) business rule check karo ("balance ≥ amount?"), (3) naye events banao, (4) unhe append karo **expected version** ke saath.
- **Optimistic concurrency**: append tabhi successful jab stream abhi bhi expected version pe ho. Do requests ne same version (v6) pe state load ki aur dono ne withdraw kiya: pehli append v7 banayegi, doosri ko "expected v6, stream is at v7" error milega. Woh reload karke rule dobara check karegi. Isse lost updates nahi hote, bina locks ke.
- **Event store**: append-only storage jo per-stream ordered reads, expected-version appends, aur subscriptions (naye events ki notification) de. Options: EventStoreDB (ab KurrentDB naam se), Axon Server, ya simple Postgres table `(stream_id, version, type, payload)` jisme `UNIQUE (stream_id, version)` constraint optimistic concurrency deta hai.

### Snapshots

Ek account ke 5 saal mein 50,000 events ho gaye. Har command pe 50,000 events replay karna slow hai. **Snapshot**: har N events (jaise 100 ya 1000) pe current state save kar lo `(stream, version, state)`. Load = latest snapshot + uske **baad** ke events. Snapshot sirf optimization hai, source of truth events hi hain: snapshot delete karo, replay se phir ban jaayega. Snapshot ka format badla? Purane snapshots phenko aur regenerate karo.

### Demo: event-sourced account with snapshot, concurrency aur projection

Neeche ek in-memory event store: sealed interface events (Java 21+ pattern matching switch ke saath), expected-version append, har 4 events pe snapshot, time travel, aur ek chhota projection.

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

// Events are immutable facts, named in the past tense.
sealed interface AccountEvent permits Opened, Deposited, Withdrawn {}
record Opened(String owner) implements AccountEvent {}
record Deposited(long amount) implements AccountEvent {}
record Withdrawn(long amount) implements AccountEvent {}

// The aggregate: state is never stored directly, it is rebuilt by applying events in order.
final class Account {
    String owner;
    long balance;
    int version;                       // number of events applied so far

    void apply(AccountEvent e) {
        switch (e) {
            case Opened o -> owner = o.owner();
            case Deposited d -> balance += d.amount();
            case Withdrawn w -> balance -= w.amount();
        }
        version++;
    }

    // Command handler: validates against current state, returns new events (does not mutate).
    List<AccountEvent> withdraw(long amount) {
        if (amount > balance) throw new IllegalStateException("insufficient funds: balance " + balance);
        return List.of(new Withdrawn(amount));
    }
}

record Snapshot(String owner, long balance, int version) {}

class ConcurrencyException extends RuntimeException {
    ConcurrencyException(String msg) { super(msg); }
}

// Append-only event store with optimistic concurrency per stream, plus snapshots.
final class EventStore {
    private final Map<String, List<AccountEvent>> streams = new TreeMap<>();
    private final Map<String, Snapshot> snapshots = new TreeMap<>();
    private final int snapshotEvery;
    int eventsReplayedOnLastLoad;

    EventStore(int snapshotEvery) { this.snapshotEvery = snapshotEvery; }

    synchronized void append(String id, int expectedVersion, List<AccountEvent> events) {
        List<AccountEvent> stream = streams.computeIfAbsent(id, k -> new ArrayList<>());
        if (stream.size() != expectedVersion) {
            throw new ConcurrencyException("expected v" + expectedVersion + " but stream is at v" + stream.size());
        }
        stream.addAll(events);
        if (stream.size() / snapshotEvery > expectedVersion / snapshotEvery) {   // crossed a boundary
            Account a = load(id);
            snapshots.put(id, new Snapshot(a.owner, a.balance, a.version));
        }
    }

    synchronized Account load(String id) {
        Account a = new Account();
        Snapshot s = snapshots.get(id);
        if (s != null) { a.owner = s.owner(); a.balance = s.balance(); a.version = s.version(); }
        List<AccountEvent> stream = streams.getOrDefault(id, List.of());
        List<AccountEvent> tail = stream.subList(a.version, stream.size());
        tail.forEach(a::apply);                         // replay only what came after the snapshot
        eventsReplayedOnLastLoad = tail.size();
        return a;
    }

    synchronized List<AccountEvent> history(String id) { return List.copyOf(streams.get(id)); }
    synchronized Map<String, List<AccountEvent>> all() { return new TreeMap<>(streams); }
}

class Main {
    public static void main(String[] args) {
        EventStore store = new EventStore(4);
        store.append("acc-1", 0, List.of(new Opened("asha"), new Deposited(1000)));
        store.append("acc-1", 2, List.of(new Withdrawn(200), new Deposited(500)));   // reaches v4 -> snapshot
        store.append("acc-1", 4, List.of(new Withdrawn(100), new Deposited(50)));   // no snapshot: still below v8
        store.append("acc-2", 0, List.of(new Opened("ravi"), new Deposited(300)));

        Account a = store.load("acc-1");
        System.out.println("acc-1 balance " + a.balance + " at v" + a.version
                + ", replayed " + store.eventsReplayedOnLastLoad + " event(s) after snapshot");

        // Two requests load the same version and both try to withdraw.
        Account r1 = store.load("acc-1");
        Account r2 = store.load("acc-1");
        store.append("acc-1", r1.version, r1.withdraw(1000));
        try {
            store.append("acc-1", r2.version, r2.withdraw(1000));
        } catch (ConcurrencyException e) {
            System.out.println("second withdraw rejected: " + e.getMessage());
            Account fresh = store.load("acc-1");       // reload and re-check the business rule
            try {
                fresh.withdraw(1000);
            } catch (IllegalStateException ex) {
                System.out.println("retry after reload: " + ex.getMessage());
            }
        }

        // Time travel: state as of version 3, from the full history.
        Account past = new Account();
        store.history("acc-1").subList(0, 3).forEach(past::apply);
        System.out.println("acc-1 as of v3: balance " + past.balance);

        // A read model (projection) built by replaying every stream: total balance per owner.
        Map<String, Long> balanceByOwner = new TreeMap<>();
        store.all().forEach((id, events) -> {
            Account acc = new Account();
            events.forEach(acc::apply);
            balanceByOwner.merge(acc.owner, acc.balance, Long::sum);
        });
        System.out.println("projection: " + balanceByOwner);
        System.out.println("audit log acc-1: " + store.history("acc-1"));
    }
}
```

```output
acc-1 balance 1250 at v6, replayed 2 event(s) after snapshot
second withdraw rejected: expected v6 but stream is at v7
retry after reload: insufficient funds: balance 250
acc-1 as of v3: balance 800
projection: {asha=250, ravi=300}
audit log acc-1: [Opened[owner=asha], Deposited[amount=1000], Withdrawn[amount=200], Deposited[amount=500], Withdrawn[amount=100], Deposited[amount=50], Withdrawn[amount=1000]]
```

Is chhote program mein event sourcing ki saari khoobiyan dikhti hain: snapshot ke baad sirf 2 events replay hue; doosra concurrent withdraw **optimistic concurrency** se pakda gaya aur reload ke baad business rule ne roka (double spend nahi hua); "v3 pe balance kya tha" ek line mein (time travel); projection events se bana; aur poora audit log free mein.

### Event sourcing ke fayde

- **Perfect audit trail**: har change ka record, kisne kab kya kiya. Finance, healthcare, compliance mein bahut keemti.
- **Time travel aur debugging**: "kal 3 baje is cart ki state kya thi?" Replay karke dekho. Production bug ko exact events se reproduce karo.
- **Naye read models history se**: business ne kal naya report maanga? Naya projection likho aur saal bhar ke events replay. CRUD mein woh history thi hi nahi.
- **Events already ready**: state change hi event hai, toh doosri services ko publish karna natural (dual-write wala sawaal bhi aasaan, kyunki event store hi source of truth hai aur subscription se publish hota hai).
- **Write performance**: sirf appends, koi in-place update / row contention nahi.

### Event sourcing ke dard (yeh interview mein zaroor bolo)

- **Querying**: "saare accounts jinka balance 10,000 se zyada hai" event store se nahi nikal sakta. Har query ke liye projection chahiye, yaani event sourcing ke saath **CQRS lagbhag hamesha** aata hai, aur uski eventual consistency bhi.
- **Schema evolution forever**: events immutable hain aur saalon rehte hain. `MoneyDeposited v1` mein currency field nahi tha, v2 mein hai. Replay ko dono samajhne honge. Technique: **upcasting** (load karte waqt purane event version ko naye shape mein convert karna, jaise missing currency = "INR" default), ya event ko naya type dena. Events ko public API ki tarah design aur version karo.
- **Event design mushkil**: `AccountUpdated {all fields}` jaisa CRUD-style event bekaar hai, intent kho jaata hai. Achha event business language mein hota hai: `AddressChanged`, `CreditLimitRaised`.
- **Delete karna mushkil (GDPR)**: immutable log se personal data kaise hatao? Common trick: **crypto-shredding**: har user ka data uski apni encryption key se encrypt karo, delete request pe key phenk do. Ya personal data events ke bahar alag store mein rakho, events mein sirf reference.
- **Learning curve aur tooling**: team ko naye concepts, debugging tools, replay infrastructure chahiye. Galat tareeke se kiya event sourcing ko baad mein hatana bahut mehenga hai.
- **Kafka as event store?** Kafka events ke liye badhiya transport hai, par classic event store nahi: "stream `account-42` ke events do" efficiently nahi deta (ek partition mein lakhon accounts mixed hain), aur per-stream expected-version append (optimistic concurrency) support nahi karta. Aam pattern: event store (ya DB table) source of truth, Kafka distribution ke liye.

## Event sourcing vs event-driven vs CQRS: confusion clear karo

Yeh teen terms aksar mix ho jaate hain. Alag cheezein hain:

| Term | Kya hai | Ek doosre ke bina? |
|---|---|---|
| **Event-driven architecture** | Services events publish/subscribe karke baat karti hain | Haan: CRUD DB + outbox se events, koi ES nahi |
| **CQRS** | Write aur read models alag | Haan: CRUD write DB + CDC se read model, koi ES nahi |
| **Event sourcing** | State ka source of truth = events ki list | Technically haan, par practically CQRS chahiye hi (queries ke liye) |
| **Outbox** | DB write + event publish ko reliable banana | Kisi bhi CRUD service mein jo events publish karti hai |

Matlab: **har event-driven system ko event sourcing nahi chahiye.** 95% services ke liye "CRUD + outbox + idempotent consumers" sahi jawab hai. Event sourcing ek specific tool hai specific domains ke liye.

## Kab use karo, kab bilkul nahi

| Pattern | Use karo jab | Mat karo jab |
|---|---|---|
| **Outbox** | Service DB update ke saath event publish karti hai aur event khona ya ghost event chalega nahi | Event loss chal jaata hai (best-effort analytics), ya koi event hi nahi |
| **Inbox / idempotent consumer** | Koi bhi at-least-once consumer jiska side effect matter karta hai | Kabhi skip mat karo; bas natural idempotency ho toh table ki zaroorat nahi |
| **CQRS (code level)** | Lagbhag hamesha theek: queries DTO projections se | (Free hai, avoid karne ki wajah kam) |
| **CQRS (separate read stores)** | Reads aur writes ka shape/scale bahut alag; search, dashboards, feeds; read 100x write | Simple CRUD admin app; read-after-write strong chahiye har jagah; chhoti team |
| **Event sourcing** | Audit/history core requirement hai (ledger, payments, trading, insurance claims, order lifecycle); temporal queries; complex domain with many state transitions | CRUD-heavy domains (user settings, CMS), team naya hai, reporting ad-hoc SQL pe chalti hai, deadline tight hai |

Martin Fowler ka warning yaad rakho (paraphrase): CQRS kuch systems ke liye bahut useful hai, par zyada tar systems mein lagane pe yeh **risky complexity** jodta hai. Event sourcing usse bhi bhaari commitment hai. Poore system pe mat lagao; sirf us **bounded context** pe jahan fayda saaf hai (jaise payments ledger), baaki services normal CRUD.

::: warn
Interview mein "main poore system ko event-sourced banaunga" bolna red flag hai jab tak requirement mein audit / history / temporal queries na hon. Better: "Order service CRUD + outbox. Wallet / ledger service event-sourced (append-only entries), kyunki wahan har paise ka audit trail aur balance as-of-date chahiye. Read side ke liye projections."
:::

## Real-world mein kahan dikhta hai

- **Payments aur ledgers**: double-entry ledger essentially append-only entries hai; balance = entries ka sum, aksar snapshot (daily balance) ke saath ([hld-d14](#/topic/hld-d14)).
- **Order lifecycle**: Created → Paid → Packed → Shipped → Delivered events; tracking page ek projection.
- **Search indexes**: write DB → CDC/outbox → Kafka → Elasticsearch (CQRS level 3 ka sabse common roop).
- **Cache invalidation via CDC**: [hld-13](#/topic/hld-13) mein dekha.
- **Collaborative editors, version history**: operations ka log ([hld-d11](#/topic/hld-d11)).
- **Microservice sagas**: har step outbox se event publish karta hai, agla step inbox se consume ([hld-16](#/topic/hld-16)).

## Interview angle

Jab design mein ek service DB update kare aur doosri services ko batana ho, yeh checklist bolo:

1. **Dual-write pehchano**: "DB aur Kafka ek transaction mein nahi."
2. **Outbox**: same transaction mein outbox row; relay = Debezium CDC (ya shuru mein polling with `SKIP LOCKED`).
3. **Key aur ordering**: outbox `aggregate_id` = Kafka key, taaki per-entity order.
4. **At-least-once maan lo**: consumers mein inbox table / natural idempotency / version checks.
5. **Read side**: agar query shapes alag hain toh CQRS projections (Elasticsearch, Redis, denormalized tables); eventual consistency aur read-your-writes ka fix batao.
6. **Event sourcing sirf jahan justify ho**: audit, history, temporal queries; saath mein snapshots, upcasting, GDPR plan.

Common follow-ups:

- **"Relay down ho gaya toh?"** → Events outbox mein safe; relay wapas aake wahin se continue. Outbox lag pe alert. CDC mein replication slot / WAL growth pe alert.
- **"Outbox table bahut badi ho gayi?"** → Published rows delete karo (ya time-partitioned table aur purane partitions drop), CDC mein insert ke turant baad delete bhi chalta hai.
- **"Projection aur write model mismatch ho gaya (bug)?"** → Projection derived hai: fix deploy karo, read store rebuild karo events replay karke.
- **"Event ka schema badalna hai?"** → Backward-compatible changes (naye optional fields), schema registry, version field; event sourcing mein upcasters.
- **"User ko apna update turant kyun nahi dikha?"** → Read model lag; command response se render, version token, ya critical reads write model se.

::: interview
Ek mazboot closing line: "Main dual-write ko outbox se solve karunga, delivery at-least-once hogi aur consumers inbox se idempotent honge. Read-heavy screens ke liye CQRS projections, eventual consistency ke saath jo UI pe optimistic update se chhupegi. Event sourcing sirf ledger service mein, kyunki wahan audit aur as-of-date balance asli requirement hai; baaki services plain CRUD rahengi taaki complexity wahi ho jahan fayda hai."
:::

## Quick recap

- **Dual-write problem**: DB aur broker mein alag alag likhna atomic nahi; crash pe lost events ya ghost events. 2PC/XA practical nahi.
- **Transactional outbox**: event ko business data ke saath **same local transaction** mein outbox table mein likho; relay baad mein broker tak le jaaye. Guarantee: at-least-once, koi loss nahi, koi ghost nahi.
- **Relay**: polling publisher (simple, `FOR UPDATE SKIP LOCKED`, latency = poll interval, ordering ke liye single relay) vs **CDC with Debezium** (WAL/binlog se, ms latency, commit order, par Kafka Connect ops aur replication slot ka risk).
- Domain events ke liye outbox, direct table CDC se better (internal schema leak nahi hota, intent clear).
- **Inbox / idempotent consumer**: processed event ids ka table, business update ke **same transaction** mein; ya natural idempotency, ya version checks. Outbox = kuch khoyega nahi, inbox = kuch do baar nahi.
- **CQRS**: write model (commands, rules, normalized) aur read model (queries, denormalized, alag stores) alag. Levels: code-level → read tables → separate read stores via events.
- CQRS ka kharcha: **eventual consistency**; read-your-writes ke liye command response, optimistic UI, version tokens, critical reads write side se. Projections rebuild via replay.
- **Event sourcing**: source of truth = immutable past-tense events; state = replay. Expected-version append se optimistic concurrency. Snapshots for speed. Upcasting for schema evolution. Crypto-shredding for GDPR.
- ES ke saath CQRS lagbhag zaroori (queries ke liye). Kafka transport hai, classic event store nahi.
- Sirf wahan lagao jahan fayda saaf ho (ledger, audit, complex lifecycle); baaki CRUD + outbox + idempotent consumers.

::: card
@q Dual-write problem kya hai?
@a Jab ek service do alag systems (jaise Postgres aur Kafka) mein ek logical operation ke liye likhti hai, toh dono ke beech koi shared transaction nahi hota. DB commit ke baad publish fail hua toh event lost; publish pehle aur DB rollback hua toh ghost event. Retry se nahi sudharta kyunki retry karne wala process hi crash ho sakta hai, aur 2PC/XA Kafka ke saath practical nahi.
:::

::: card
@q Transactional outbox pattern kaise kaam karta hai?
@a Event ko broker pe seedha bhejne ke bajaye usi DB mein outbox table mein row ki tarah likho, usi local transaction mein jisme business data likha. Dono saath commit ya saath rollback. Phir ek relay (polling publisher ya CDC/Debezium) outbox rows padh ke Kafka pe publish karta hai aur unhe published mark ya delete karta hai. Guarantee at-least-once: koi event khota nahi, koi ghost nahi, par duplicates possible.
:::

::: card
@q Outbox relay: polling publisher vs CDC (Debezium) trade-offs?
@a Polling: simple, sirf SQL job (`SELECT ... FOR UPDATE SKIP LOCKED`), par latency poll interval jitni, khaali polls ka DB load, table cleanup, aur kai relays mein per-aggregate ordering ke liye care. CDC: DB ka WAL/binlog padhta hai, milliseconds latency, commit order mein events, polling load nahi; par Kafka Connect + Debezium chalana padta hai aur Postgres replication slot connector down hone pe WAL hold karke disk bhar sakta hai.
:::

::: card
@q Outbox ke saath bhi duplicates kyun aate hain?
@a Relay ne event Kafka pe publish kiya aur row ko published mark karne se pehle crash ho gaya; restart pe wahi row dobara publish hogi. Saath mein producer retries aur consumer rebalances bhi duplicates laate hain. Isliye outbox ki guarantee at-least-once hai aur consumer ko idempotent hona hi chahiye.
:::

::: card
@q Inbox pattern (idempotent consumer) kaise implement karoge?
@a Ek inbox table jisme (consumer, event_id) primary key ho. Event aaye toh usi local transaction mein pehle inbox insert (`ON CONFLICT DO NOTHING`), insert nahi hua toh duplicate hai, skip; hua toh business update karo, phir commit, phir offset commit. Crash commit se pehle = dono rollback, event dobara process hoga; commit ke baad = duplicate skip. Inbox rows ko dedup window ke baad saaf karo.
:::

::: card
@q Outbox ke bajaye seedha business table pe CDC kyun nahi?
@a Direct table CDC cache invalidation ya search sync ke liye theek hai, par domain events ke liye kamzor: internal table schema public contract ban jaata hai (column rename = consumers toote), aur row change business intent nahi batata ("status badla" vs "OrderCancelled due to payment failure"). Outbox mein tum clean, versioned event khud design karte ho.
:::

::: card
@q CQRS kya hai? Ek line mein aur example ke saath.
@a Command Query Responsibility Segregation: data badalne wala model (commands, business rules, normalized) aur data padhne wala model (queries, denormalized, query-shaped) alag. Example: orders Postgres mein likhe jaate hain; events se projector Elasticsearch mein order search index aur Redis mein seller dashboard counts banata hai; read API unse serve karti hai.
:::

::: card
@q CQRS ke levels kya hain? Kya hamesha separate DB chahiye?
@a Nahi. (1) Code level: same DB, commands domain model se, queries seedha DTO projections/SQL se; almost free. (2) Same DB mein alag denormalized read tables ya materialized views. (3) Alag read stores (Elasticsearch, Redis, Cassandra) jo events (outbox/CDC → Kafka) se projectors bharte hain. Level 3 hi eventual consistency aur ops ka kharcha laata hai, toh tabhi jab zaroorat ho.
:::

::: card
@q CQRS mein eventual consistency ki wajah se user ko apna update nahi dikhta. Kaise fix karoge?
@a Read model write se thoda peeche hai. Fixes: command ka response hi naya state lautaaye aur UI usse render kare; optimistic UI; version token (command response mein version, query "kam se kam v17" maange, read API wait kare ya write side se padhe); aur critical reads (payment status) seedha write model / source of truth se.
:::

::: card
@q Event sourcing kya hai?
@a State ki jagah events ki immutable, ordered list source of truth hoti hai: AccountOpened, MoneyDeposited, MoneyWithdrawn. Current state events ko order mein apply (replay/fold) karke nikalti hai. Galti sudharne ke liye naya compensating event, update/delete kabhi nahi. Ledger aur Git iske natural examples hain.
:::

::: card
@q Event sourcing mein concurrent updates (lost update) kaise rokte hain?
@a Optimistic concurrency: command handler stream load karta hai (version N), rule check karta hai, aur naye events "expected version N" ke saath append karta hai. Agar beech mein kisi aur ne append kiya (stream ab N+1), toh append reject; handler reload karke rule dobara check karta hai. Postgres mein `UNIQUE (stream_id, version)` se yahi milta hai. Locks ki zaroorat nahi.
:::

::: card
@q Snapshots kyun aur kaise?
@a Lambi streams (hazaron events) ko har command pe replay karna slow hai. Har N events pe current state ka snapshot (stream, version, state) save karo; load = latest snapshot + uske baad ke events. Snapshot sirf cache/optimization hai, source of truth events hi hain; snapshot format badla toh purane phenk ke replay se dobara bana lo.
:::

::: card
@q Event schema evolution / upcasting kya hai?
@a Events immutable hain aur saalon rehte hain, toh purane versions (MoneyDeposited v1 bina currency) aur naye (v2 with currency) dono replay mein aate hain. Upcasting = load karte waqt purane event ko naye shape mein convert karna (missing currency = default). Saath mein: events mein version field, sirf backward-compatible changes, bade change ke liye naya event type, aur schema registry.
:::

::: card
@q Event sourcing mein GDPR "right to be forgotten" kaise handle karoge?
@a Immutable log se data delete karna mushkil hai. Common approach: crypto-shredding, yaani har user ka personal data uski alag encryption key se encrypt karke events mein rakho; delete request pe key destroy kar do, data unreadable ho jaata hai. Ya personal data events ke bahar alag mutable store mein rakho aur events mein sirf reference id.
:::

::: card
@q Event sourcing ke fayde aur nuksaan ek saath batao.
@a Fayde: complete audit trail, time travel/debugging (kisi bhi waqt ki state), history se naye read models, events natural publish ke liye ready, append-only writes. Nuksaan: direct queries nahi (CQRS projections chahiye, eventual consistency), events ka schema evolution hamesha ke liye, achha event design mushkil, GDPR deletion, tooling aur team learning curve. Isliye sirf ledger/audit-heavy bounded contexts mein.
:::

::: card
@q Kafka ko event store ki tarah use kar sakte hain?
@a Transport ke liye badhiya hai, classic event store ke liye nahi. Event store ko chahiye: ek aggregate ki stream efficiently padhna (account-42 ke events) aur expected-version ke saath append (optimistic concurrency). Kafka partition mein lakhon aggregates mixed hote hain aur per-key expected-version append support nahi. Common setup: event store ya DB table source of truth, Kafka distribution aur projections ke liye.
:::

::: card
@q Event-driven architecture, CQRS aur event sourcing mein kya fark hai?
@a Event-driven: services events ke through baat karti hain; CRUD DB + outbox se ho sakta hai. CQRS: write aur read models alag; CRUD write DB + CDC read model se bhi ho sakta hai. Event sourcing: state ka source of truth events hain; practically iske saath CQRS lagta hi hai. Teeno independent hain; har event-driven system ko event sourcing nahi chahiye.
:::

::: card
@q CQRS / event sourcing kab nahi lagaoge?
@a Simple CRUD domains (user settings, CMS, admin panels), jahan har jagah strong read-after-write chahiye, chhoti ya nayi team, tight deadline, ya reporting ad-hoc SQL pe depend karti hai. Ye patterns complexity jodte hain (eventual consistency, projections, schema evolution, replay infra). Poore system pe nahi, sirf us bounded context mein jahan audit/history ya read-write asymmetry saaf fayda de.
:::

::: card
@q Projection mein bug tha aur read model galat data dikha raha hai. Kya karoge?
@a Read model derived data hai, source of truth nahi. Projector ka bug fix karo, naya read store (ya naya index version) banao, aur events ko shuru se (event store, Kafka retention ya compacted topic se) replay karke rebuild karo. Rebuild ke dauraan purana read model serve karte raho, ready hone pe switch (blue-green). Isliye events ko lamba retain karna aur replay tooling rakhna zaroori hai.
:::

::: quiz
@q Order service pehle DB mein order commit karti hai, phir Kafka pe OrderPlaced publish karti hai. Commit ke turant baad pod crash ho gaya. Kya hoga?
@options
- Kafka automatically event bana lega
- Order DB mein hai par event kabhi publish nahi hoga
- DB commit bhi rollback ho jaayega
- Event duplicate publish hoga
@answer 2
@explain Yahi dual-write problem hai: DB aur Kafka ke beech shared transaction nahi, toh commit ke baad crash = event lost. Outbox isi ko solve karta hai.
:::

::: quiz
@q Transactional outbox mein event aur business data ka relation kya hota hai?
@options
- Event pehle Kafka mein, phir DB mein
- Event aur business data ek hi local DB transaction mein likhe jaate hain
- Event ek alag database mein 2PC ke saath likha jaata hai
- Event sirf memory mein rakha jaata hai jab tak relay na le
@answer 2
@explain Outbox row aur business rows same transaction mein commit ya rollback hote hain. Relay baad mein outbox se broker tak le jaata hai.
:::

::: quiz
@q Outbox pattern ki delivery guarantee kya hai?
@options
- At-most-once
- At-least-once (duplicates possible)
- Exactly-once bina kisi consumer change ke
- Koi guarantee nahi
@answer 2
@explain Relay publish ke baad, mark se pehle crash kare toh row dobara publish hoti hai. Isliye consumers ko idempotent (inbox / dedup) hona chahiye.
:::

::: quiz
@q Postgres ke saath CDC (Debezium) based outbox mein ek khaas operational risk kya hai?
@options
- Events kabhi order mein nahi aate
- Connector down ho toh replication slot WAL hold karta hai aur disk bhar sakti hai
- Har event ke liye full table scan hota hai
- CDC sirf MySQL ke saath kaam karta hai
@answer 2
@explain Logical replication slot tab tak WAL segments rakhta hai jab tak consumer (Debezium) unhe confirm na kare. Connector lamba down raha toh WAL badhta jaata hai. Slot lag pe alert zaroori hai.
:::

::: quiz
@q Inbox pattern mein inbox insert aur business update ka relation kya hona chahiye?
@options
- Inbox insert Kafka offset commit ke baad
- Dono ek hi local DB transaction mein
- Inbox Redis mein, business update DB mein, alag alag
- Inbox ki zaroorat sirf producer side pe hai
@answer 2
@explain Same transaction mein hone se ya toh dono hote hain ya koi nahi. Duplicate event aane pe inbox insert conflict karta hai aur business effect dobara nahi hota.
:::

::: quiz
@q CQRS (separate read store) ka sabse bada trade-off kya hai?
@options
- Writes slow ho jaate hain kyunki 2PC lagta hai
- Read model eventually consistent hota hai, user ko apna update turant na dikhe
- Read queries hamesha slow ho jaati hain
- Sirf NoSQL databases ke saath kaam karta hai
@answer 2
@explain Read model events/CDC se async update hota hai, toh thoda lag. Read-your-writes ke liye command response, version tokens ya critical reads write side se.
:::

::: quiz
@q Event sourcing mein do concurrent requests ek hi account se withdraw karti hain. Double-spend kaise rukta hai?
@options
- Event store events ko automatically merge karta hai
- Expected-version append: doosri request ka append version mismatch pe reject, reload karke rule dobara check
- Snapshot dono requests ko block karta hai
- Kafka partition ordering se
@answer 2
@explain Dono ne version N pe state load ki; pehla append N+1 banata hai, doosre ka "expected N" fail hota hai. Reload ke baad naye balance pe business rule check hota hai.
:::

::: quiz
@q Event sourcing mein snapshot ke baare mein kya sahi hai?
@options
- Snapshot source of truth hai, events baad mein delete kar sakte hain
- Snapshot sirf optimization hai; load = latest snapshot + uske baad ke events
- Har event ke baad snapshot lena zaroori hai
- Snapshot ke baad events immutable nahi rehte
@answer 2
@explain Events hi source of truth hain. Snapshot replay time bachata hai aur kabhi bhi events se dobara banaya ja sakta hai.
:::

::: quiz
@q Kaunsa domain event sourcing ke liye sabse achha fit hai?
@options
- User ki notification settings page
- Wallet / ledger jahan har transaction ka audit aur as-of-date balance chahiye
- Static CMS blog posts
- Feature flag config
@answer 2
@explain Ledger naturally append-only entries hai, audit aur temporal queries core requirements hain. Settings, CMS, flags simple CRUD hain jahan event sourcing sirf complexity jodega.
:::

::: quiz
@q Purane events mein `currency` field nahi tha, naye mein hai. Replay ke waqt purane events ko naye shape mein convert karna kya kehlata hai?
@options
- Compaction
- Upcasting
- Snapshotting
- Sharding
@answer 2
@explain Upcasting load/replay ke waqt purane event version ko current shape mein badalta hai (jaise missing currency = default), taaki aggregate code sirf latest version samjhe.
:::
