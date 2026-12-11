# Idempotency & unique ID generation

Ek scene socho. User ne ₹499 ka order "Pay" kiya. App ne Payment Service ko request bheji. Payment Service ne bank se paisa kaata, DB mein likha, aur response bheja... par response raaste mein **timeout** ho gaya (mobile network gaya, load balancer ka idle timeout, kuch bhi). App ko kya pata? Kuch nahi. Paisa kata ya nahi? Pata nahi. Toh app (ya user, "Pay" dobara daba ke) **retry** karta hai. Agar server ne is retry ko naya request maana, toh **₹499 do baar kat gaye**.

Distributed systems mein yeh roz ka kissa hai. Network kabhi nahi batata ki request **pahunchi aur process hui par jawab kho gaya**, ya **pahunchi hi nahi**. Dono case client ko ek jaise dikhte hain: timeout. Iska ek hi practical ilaaj hai: operations ko **idempotent** banao, taaki retry safe ho.

Is chapter ke do hisse hain, aur dono ek doosre se jude hain:

1. **Idempotency**: idempotent vs safe methods, Stripe-style idempotency keys, same key pe concurrent requests, consumers mein dedup, aur kyun "exactly-once" asal mein "effectively-once" hai.
2. **Unique ID generation**: idempotency keys, order ids, message ids, sab ko unique IDs chahiye. Auto-increment, UUID v4 vs v7, ticket servers, range allocation, **Snowflake** (Java implementation ke saath), ULID, aur kyun sortable IDs database index ke liye behtar hain.

## Problem: retries duplicates paida karte hain

Retry karna zaroori hai. [hld-21](#/topic/hld-21) mein dekhenge ki timeouts aur retries ke bina distributed system ek bhi glitch nahi jhel paata. Lekin har retry ek sawaal khada karta hai:

```mermaid
sequenceDiagram
    participant A as App
    participant P as Payment Service
    participant B as Bank
    A->>P: POST /payments (499)
    P->>B: debit 499
    B-->>P: ok
    P--xA: response lost (timeout)
    A->>P: POST /payments (499) retry
    P->>B: debit 499 again?
```

Teen jagah duplicates aate hain:

| Source | Example |
|---|---|
| **Client retries** | Timeout pe app / SDK retry, user ka double-click, browser ka "resubmit form" |
| **Infrastructure retries** | Load balancer / service mesh / API gateway automatic retry, HTTP client libraries ke retry policies |
| **At-least-once messaging** | Kafka / SQS / RabbitMQ consumer ne message process kiya, offset commit / ack se pehle crash, message dobara aaya ([hld-18](#/topic/hld-18)) |

Teen options hain: retry hi mat karo (at-most-once: data loss), retry karo aur duplicate jhelo (galat), ya **retry karo aur server duplicate pehchaane** (idempotency). Teesra hi sahi jawab hai.

## Idempotent vs safe methods

**Idempotent operation**: ek baar karo ya das baar, system ki **final state** same rahe.

- `SET balance = 500` idempotent hai. `balance = balance - 100` nahi.
- `DELETE /orders/42` idempotent hai: pehli baar delete, baad mein "already gone", state same.
- Light switch "ON karo" idempotent hai. "Toggle karo" nahi.

**Safe operation**: server ki state badalta hi nahi (sirf padhta hai). Har safe operation idempotent bhi hai, ulta zaroori nahi.

HTTP spec (RFC 9110) ke hisaab se:

| Method | Safe? | Idempotent? | Note |
|---|---|---|---|
| GET, HEAD, OPTIONS, TRACE | ✓ | ✓ | Sirf padhna. Retry bilkul safe |
| PUT | ✗ | ✓ | "Is resource ko poora yeh bana do": dobara karo, same result |
| DELETE | ✗ | ✓ | Dobara karo, resource phir bhi gayab (response 404 ho sakta hai, state same) |
| POST | ✗ | ✗ | "Naya kuch banao / action karo": dobara = doosra order / payment |
| PATCH | ✗ | ✗ (depends) | `{"name": "X"}` idempotent; `{"op": "increment"}` nahi |

Do baatein jo log galat samajhte hain:

1. **Idempotent ka matlab same response nahi, same effect hai.** Pehla DELETE 204 de, doosra 404: phir bhi idempotent, kyunki state same hai. (Achhi API dono baar 204 / same response deti hai taaki client confuse na ho, aur idempotency keys yahi karti hain.)
2. **Method ka label guarantee nahi hai.** Spec kehta hai PUT idempotent hona chahiye; agar tumhara PUT handler andar counter badhata hai, toh woh idempotent nahi hai. Implementation zimmedar hai.

### Operations ko naturally idempotent design karo

Har cheez ke liye key ki zaroorat nahi. Pehle koshish karo ki operation hi idempotent ho:

| Non-idempotent | Idempotent version |
|---|---|
| `balance = balance - 100` | Ledger mein `INSERT (txn_id, -100)` with `txn_id` unique; balance = sum |
| `POST /orders` (server naya id banaye) | `PUT /orders/{client-generated-id}`: client id deta hai, dobara aaya toh same resource |
| `INCR likes` | `SADD likes:post42 user7` (set mein user; count = set size) |
| "Send email" | `INSERT INTO sent_emails (email_key) ...` unique, phir hi bhejo |
| `UPDATE seat SET user = 7` | `UPDATE seat SET user = 7 WHERE id = 12 AND user IS NULL` (conditional) |

Pattern dekho: ya toh **absolute value set karo** (delta nahi), ya ek **unique business key** se duplicate pehchano, ya **condition** lagao jo doosri baar false ho jaaye.

## Idempotency keys (Stripe-style)

Jab operation naturally idempotent nahi ban sakta (payment charge, order create, SMS bhejna), tab **idempotency key** pattern. Stripe ne ise popular kiya, aur aaj Razorpay, PayPal, Adyen, AWS (EC2 ka `ClientToken`) sab koi na koi version dete hain. IETF mein `Idempotency-Key` HTTP header standardize karne ka ek draft bhi chal raha hai.

### Flow

1. **Client** har **logical operation** ke liye ek unique key banata hai (UUID v4 jaisa), **pehli attempt se pehle**, aur us operation ke saare retries mein **wahi key** bhejta hai. Naya operation (naya order) = nayi key.
2. Request ke saath header: `Idempotency-Key: 6f1c2a9e-...`.
3. **Server** key dekhta hai:
   - **Nayi key**: atomically "claim" karo (record banao, status `IN_PROGRESS`), operation chalao, result (status code + body) key ke saath store karo, response bhejo.
   - **Key pehle se hai aur complete**: operation **dobara mat chalao**, stored response wapas bhejo. Client ko lagega pehli baar hi jawab mila.
   - **Key hai par `IN_PROGRESS`** (pehli request abhi chal rahi hai): `409 Conflict` ("retry later") do, ya pehli request ke result ka wait karo.
   - **Key hai par request body alag hai**: error (key misuse). Client bug hai, chupchaap purana response mat do.
4. Keys ek **TTL** ke baad delete (Stripe kehta hai keys kam se kam 24 ghante ke baad prune ho sakti hain). Retries itne window mein hi hote hain.

```mermaid
flowchart TD
    R["Request + Idempotency-Key"] --> Q{"Key exists?"}
    Q -->|No| C["Claim key (IN_PROGRESS), run operation, store response"]
    Q -->|"Yes, same body, done"| S[Return stored response]
    Q -->|"Yes, in progress"| W["409 Conflict or wait"]
    Q -->|"Yes, different body"| E["422: key reused"]
```

### Storage: key ke saath kya rakhein

```sql
CREATE TABLE idempotency_keys (
    user_id        BIGINT       NOT NULL,        -- keys are scoped per client / merchant
    idem_key       VARCHAR(255) NOT NULL,
    request_hash   CHAR(64)     NOT NULL,        -- SHA-256 of method + path + body
    status         VARCHAR(16)  NOT NULL,        -- IN_PROGRESS / COMPLETED
    response_code  INT,
    response_body  TEXT,
    locked_at      TIMESTAMP,                    -- to detect a crashed worker
    created_at     TIMESTAMP    NOT NULL,
    PRIMARY KEY (user_id, idem_key)
);
```

- **Scope per client**: do alag merchants galti se same key bhej dein toh clash na ho. Primary key `(user_id, idem_key)`.
- **Request fingerprint**: same key + alag body = misuse detect.
- **Response store karo, sirf "done" flag nahi**: retry ko **same response** chahiye (same payment id), warna client ko naya id dikhega aur woh confuse hoga.
- **Errors bhi store karo?** Deterministic errors (card declined, validation fail) haan: retry ka jawab wahi hona chahiye. Transient errors jinme **kuch commit hi nahi hua** (DB connection fail operation se pehle) pe key release karo taaki retry dobara chal sake.

### Sabse important: key aur business write ek hi transaction mein

Galat tareeka: pehle payment row likho (transaction 1), phir key ko COMPLETED mark karo (transaction 2). Beech mein crash = paisa kata, key abhi bhi IN_PROGRESS ya missing; retry dobara charge karega.

Sahi: **ek hi DB transaction** mein: key claim / complete + business rows (payment, ledger entry) + outbox event ([hld-19](#/topic/hld-19)). Ya toh sab commit, ya kuch nahi.

```java nocheck
@Transactional
public PaymentResponse charge(long userId, String idemKey, ChargeRequest req) {
    String hash = sha256(req);
    // INSERT ... ON CONFLICT DO NOTHING: only one request can claim the key
    boolean claimed = keys.tryInsert(userId, idemKey, hash, "IN_PROGRESS");
    if (!claimed) {
        IdemRecord rec = keys.findForUpdate(userId, idemKey);   // row lock: wait for the first one
        if (!rec.hash().equals(hash)) throw new KeyReusedException();
        if (rec.isCompleted()) return rec.storedResponse();     // replay, do not charge again
        throw new ConflictException("request in progress");     // 409, client retries later
    }
    Payment p = payments.create(userId, req);                   // business write, same transaction
    ledger.debit(userId, req.amount(), p.id());
    outbox.add(new PaymentCreated(p.id()));
    PaymentResponse resp = PaymentResponse.of(p);
    keys.complete(userId, idemKey, 201, resp);                  // commits together with the payment
    return resp;
}
```

### Bahar ki API ho toh? (recovery points)

Upar ka trick tabhi kaam karta hai jab saara kaam **tumhare DB** mein ho. Par asli charge bank / card network pe hota hai, jo tumhari transaction mein nahi aata. Iske liye flow ko **atomic phases** mein todo, har phase ke baad key record mein **recovery point** save karo (Stripe engineer Brandur Leach ka famous blog "Implementing Stripe-like Idempotency Keys in Postgres" isi pe hai):

1. Phase 1 (local tx): key claim + payment row `CREATED`. Recovery point: `started`.
2. Phase 2 (bahar call): bank / gateway ko charge, **apni idempotency key ke saath** (gateway bhi dedup kare). Result aaya.
3. Phase 3 (local tx): payment `SUCCEEDED`, ledger, outbox, key `COMPLETED` + response. Recovery point: `finished`.

Crash phase 2 ke beech hua? Retry aata hai, key `started` pe hai, toh wahi se continue: gateway ko **same key** se call karo; gateway pehle wala result de dega. Har layer apni idempotency rakhti hai, aur key neeche tak propagate hoti hai.

### Same key pe concurrency

Double-click pe do requests **ek hi millisecond** mein, alag app instances pe pahunch sakti hain. Dono "key exist karti hai?" check karein, dono ko "nahi" mile, dono charge karein: classic check-then-act race. Fix: claim **atomic** hona chahiye:

- DB mein **unique constraint / primary key** pe `INSERT ... ON CONFLICT DO NOTHING` (Postgres) / `INSERT IGNORE` (MySQL). Sirf ek insert jeetega.
- Redis mein `SET idem:{key} IN_PROGRESS NX EX 86400`. Sirf ek ko `OK` milega. (Par response aur business data DB mein hai toh DB wala tareeka better: ek hi transaction.)
- Haarne wali request: `409` / "retry after" do, ya first request ke khatam hone ka wait (row lock / future).
- **Stuck IN_PROGRESS**: worker claim ke baad crash ho gaya (aur business data alag system mein tha). `locked_at` purana ho gaya (jaise 60 s) toh doosra worker recovery point se resume kare.

### Java demo: idempotency store with concurrent duplicates

Neeche ek in-memory version: `putIfAbsent` se atomic claim, concurrent duplicates pehli request ke `CompletableFuture` ka wait karte hain (ek hi response sabko), alag body pe 422, aur operation ke **kuch bhi karne se pehle** fail hone pe key release.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// Stripe-style idempotency: the first request with a key runs; concurrent duplicates wait
// for its result; later retries get the stored response; reusing a key with a different
// body is an error. A transient failure frees the key so the client can retry.
record Response(int status, String body) {}

class IdempotencyStore {
    private record Entry(String requestHash, CompletableFuture<Response> result) {}

    private final ConcurrentHashMap<String, Entry> entries = new ConcurrentHashMap<>();

    Response handle(String key, String requestBody, Callable<Response> operation) {
        String hash = Integer.toHexString(requestBody.hashCode());   // use SHA-256 in real code
        Entry mine = new Entry(hash, new CompletableFuture<>());
        Entry existing = entries.putIfAbsent(key, mine);             // atomic "claim the key"
        if (existing != null) {
            if (!existing.requestHash().equals(hash)) {
                return new Response(422, "key reused with a different request");
            }
            return existing.result().join();                         // in flight: wait; done: replay
        }
        try {
            Response r = operation.call();
            mine.result().complete(r);                               // stored with the key (and a TTL)
            return r;
        } catch (Exception e) {
            entries.remove(key, mine);                               // nothing committed: allow a retry
            Response r = new Response(503, "try again");
            mine.result().complete(r);
            return r;
        }
    }
}

class Main {
    static final AtomicInteger charges = new AtomicInteger();

    static Callable<Response> charge(int amount) {
        return () -> {
            int n = charges.incrementAndGet();
            Thread.sleep(20);                                        // a slow payment gateway
            return new Response(201, "payment pay_" + n + " for " + amount);
        };
    }

    public static void main(String[] args) throws Exception {
        IdempotencyStore store = new IdempotencyStore();
        Callable<Response> charge = charge(499);

        // A double-click plus client retries: 20 copies of the same request at once.
        List<Future<Response>> futures = new ArrayList<>();
        try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 20; i++) {
                futures.add(pool.submit(() -> store.handle("key-abc", "{amount:499}", charge)));
            }
        }
        Set<Response> distinct = new HashSet<>();
        for (Future<Response> f : futures) distinct.add(f.get());
        System.out.println("charges executed: " + charges.get());
        System.out.println("distinct responses: " + distinct.size() + " -> " + distinct.iterator().next());

        System.out.println("retry next day: " + store.handle("key-abc", "{amount:499}", charge));
        System.out.println("same key, new body: " + store.handle("key-abc", "{amount:999}", charge));

        AtomicBoolean gatewayDown = new AtomicBoolean(true);
        Callable<Response> flaky = () -> {
            if (gatewayDown.get()) throw new TimeoutException("gateway timeout before charging");
            return charge(100).call();
        };
        System.out.println("first try: " + store.handle("key-xyz", "{amount:100}", flaky));
        gatewayDown.set(false);
        System.out.println("retry: " + store.handle("key-xyz", "{amount:100}", flaky));
        System.out.println("total charges: " + charges.get());
    }
}
```

```output
charges executed: 1
distinct responses: 1 -> Response[status=201, body=payment pay_1 for 499]
retry next day: Response[status=201, body=payment pay_1 for 499]
same key, new body: Response[status=422, body=key reused with a different request]
first try: Response[status=503, body=try again]
retry: Response[status=201, body=payment pay_2 for 100]
total charges: 2
```

20 concurrent copies, **1 charge**, sabko same `pay_1`. Agle din ka retry bhi same response. Key-xyz ka pehla try gateway timeout pe fail hua (charge hua hi nahi), toh key free hui aur retry ne asli charge kiya. Total 2 charges, 2 logical payments: bilkul sahi. Real system mein yeh map DB table hogi (TTL ke saath), aur `putIfAbsent` ki jagah unique constraint.

::: warn
Key **client** banata hai, aur retry pe **wahi** key bhejni hai. Common bug: har HTTP attempt pe nayi UUID bana di (retry interceptor ke andar). Tab idempotency ka koi matlab nahi. Key ko "logical operation" (user ka ek checkout) ke saath bandho, aur use local storage / DB mein rakho taaki app restart ke baad ka retry bhi same key bheje.
:::

## Consumers mein dedup

Messaging systems (Kafka, SQS standard, RabbitMQ) by default **at-least-once** deliver karte hain: consumer ne message process kiya, offset commit / ack se pehle crash hua, toh message dobara aayega. Har consumer ko duplicates jhelne hain.

Tareeke, simple se robust:

1. **Naturally idempotent handler**: event "order 42 ka status SHIPPED karo" (absolute), "delta +1" nahi. Upsert by primary key. Sabse saste.
2. **Processed-messages table, same transaction mein**: har message ka unique id (event id). Handler ki DB transaction mein `INSERT INTO processed_messages (consumer, message_id)` with unique constraint + business update. Duplicate aaya → unique violation → skip. Business write aur dedup record ek saath commit, toh crash ke beech gap nahi.
3. **Business key se dedup**: `payments` table pe `UNIQUE (order_id)`. Duplicate "charge order 42" event ka insert fail hoga.
4. **Version / sequence check**: entity pe `last_applied_version`. Event ka version purana ya barabar ho toh ignore. Out-of-order events bhi sambhal leta hai.

```java nocheck
@Transactional
public void onOrderPaid(OrderPaidEvent e) {
    // unique (consumer_name, event_id): a duplicate delivery fails here and is skipped
    if (!processed.tryInsert("shipping-service", e.eventId())) {
        return;
    }
    shipments.createFor(e.orderId());       // same transaction as the dedup record
}
```

Dedup records hamesha nahi rakh sakte: retention window rakho (jaise 7 din), jo broker ke max redelivery window se zyada ho.

**Producer side** bhi duplicates bante hain: producer ne Kafka ko bheja, ACK kho gaya, producer ne retry kiya, Kafka mein do copies. Kafka ka **idempotent producer** (Kafka 3.0 se default on) har producer ko ek producer id aur har partition pe sequence numbers deta hai; broker duplicate sequence ko pehchaan ke drop karta hai. Yeh sirf producer → broker hop ke duplicates hatata hai, consumer side ke nahi.

## Exactly-once asal mein effectively-once hai

Interview mein koi bole "humara system exactly-once delivery deta hai", toh precise ho jao:

- **Exactly-once delivery** network pe possible nahi. Sender ko ACK nahi mila toh woh nahi jaanta ki message pahuncha ya nahi; ya toh dobara bhejega (duplicate possible: at-least-once) ya nahi bhejega (loss possible: at-most-once). Two Generals problem ka hi roop hai.
- Jo milta hai woh hai **exactly-once processing / effect**: message chahe 3 baar aaye, uska **asar ek hi baar** ho. Formula:

> **at-least-once delivery + idempotent processing (dedup) = effectively-once**

Kafka ke "exactly-once semantics" (idempotent producer + transactions + `read_committed` consumers) bhi yahi hai: Kafka ke **andar** read-process-write ek atomic unit ban jaata hai. Jaise hi side effect Kafka ke **bahar** jaata hai (DB write, email, payment API), wahan dedup tumhe khud karna padega (upar wale tareeke, ya offsets ko DB mein business data ke saath ek transaction mein store karna).

::: interview
"Exactly-once kaise doge?" ka jawab: "Network pe exactly-once delivery nahi hoti. Main at-least-once delivery lunga (retries, ack after processing), aur har consumer ko idempotent banaunga: event id ka dedup record business write ke saath ek transaction mein, ya business key pe unique constraint. Producer side Kafka idempotent producer. Result effectively-once processing hai."
:::

## Unique IDs: requirements pehle

Idempotency keys, orders, payments, messages, tweets, sab ko IDs chahiye. Single DB mein `AUTO_INCREMENT` kaafi tha. Distributed system mein sawaal badal jaate hain. Requirements ki checklist:

| Requirement | Kyun matter karta hai |
|---|---|
| **Globally unique** | Do shards / do services same id na dein |
| **Size**: 64-bit vs 128-bit | 64-bit `BIGINT` index mein chhota, Java `long` mein fit. 128-bit (UUID) double size, har index aur foreign key mein |
| **Roughly time-sortable** | "Latest pehle" sort bina alag `created_at` index ke; B-tree index mein locality (neeche) |
| **No coordination** | Har id ke liye central server se poochhna = latency + single point of failure |
| **High throughput** | Lakhs ids / second |
| **Not guessable?** | Sequential public ids se competitors order volume nikaal lete hain, attackers `/orders/1001`, `/orders/1002` enumerate karte hain |

Koi ek scheme sab nahi deti. Options dekhte hain.

## Option 1: Database auto-increment

`BIGINT AUTO_INCREMENT` / Postgres `IDENTITY` / sequence. Chhota, sortable, simple.

Distributed mein problems:

- **Sharding**: har shard 1 se shuru karega, duplicates. Trick: shard k ko offset k aur step N do (MySQL `auto_increment_increment = N`, `auto_increment_offset = k`). Shards badhane pe step badalna mushkil.
- **Single point + bottleneck**: ek DB sab ids de toh woh bottleneck aur failure point.
- **Failover pe reuse**: async replica promote hua, purane leader ke last ids (1001–1005) naya leader dobara de sakta hai ([hld-10](#/topic/hld-10)).
- **Guessable**: ids public URLs mein mat daalo, ya alag public id rakho.
- **Insert ke baad hi id milti hai**: id pehle chahiye (idempotency key, event mein reference) toh mushkil.

Single DB / single shard wale internal tables ke liye abhi bhi best default hai.

## Option 2: UUID v4 (random)

128-bit, jisme 122 bits random. Koi bhi machine bina kisi se poochhe bana le (`UUID.randomUUID()`). Collision ka chance practically zero: 50% collision probability ke liye lagbhag 2.7 × 10^18 UUIDs banane padenge.

Fayde: zero coordination, client side bhi bana sakte ho (idempotency keys ke liye perfect), guessable nahi.

Nuksaan:

- **16 bytes** (aur string form mein 36 chars). Har index, har foreign key, har join mein bada.
- **Koi order nahi**: time se sort nahi kar sakte.
- **Index locality kharab** (yeh bada hai, neeche detail): random keys B+tree mein random jagah insert hoti hain.

## Option 3: Time-ordered UUIDs: UUID v7 aur ULID

Idea: shuruaat ke bits mein **timestamp**, baaki random. Toh uniqueness UUID jaisi, par **time ke saath badhte** hain.

**UUID v7** (RFC 9562, May 2024, jisne purana RFC 4122 replace kiya):

```text
| 48 bits: Unix ms timestamp | 4 bits: version (7) | 12 bits: random |
| 2 bits: variant (10)       | 62 bits: random                       |
```

- Standard UUID format, toh har DB ka `uuid` column type aur har library use samajhti hai.
- PostgreSQL 18 (2025) mein built-in `uuidv7()` function hai. JDK 25 ka `UUID.randomUUID()` sirf v4 deta hai; v7 ke liye library (jaise `uuid-creator`) ya neeche jaisa chhota code.

```java run
import java.time.Instant;
import java.util.*;

// UUIDv7 (RFC 9562): 48-bit Unix ms timestamp | 4-bit version (7) | 12 random bits
// | 2-bit variant (10) | 62 random bits. Built by hand to show the layout.
class UuidV7 {
    static UUID of(long unixMillis, Random random) {
        long msb = (unixMillis << 16)                       // timestamp in the top 48 bits
                | (0x7L << 12)                              // version 7
                | (random.nextLong() & 0xFFFL);             // rand_a: 12 bits
        long lsb = (random.nextLong() & 0x3FFFFFFFFFFFFFFFL) // rand_b: 62 bits
                | 0x8000000000000000L;                      // variant bits "10"
        return new UUID(msb, lsb);
    }

    static long timestampOf(UUID u) {
        return u.getMostSignificantBits() >>> 16;
    }
}

class Main {
    public static void main(String[] args) {
        Random seeded = new Random(42);                     // fixed seed only for a stable demo
        long t = Instant.parse("2026-12-11T10:00:00Z").toEpochMilli();

        UUID a = UuidV7.of(t, seeded);
        UUID b = UuidV7.of(t + 1, seeded);
        UUID v4 = new UUID(0x3b241101e2bb4255L, 0x8caf4136c566a962L); // a typical v4 value

        System.out.println("v7 a: " + a + " version=" + a.version() + " variant=" + a.variant());
        System.out.println("v7 b: " + b);
        System.out.println("time inside a: " + Instant.ofEpochMilli(UuidV7.timestampOf(a)));
        System.out.println("a < b as strings: " + (a.toString().compareTo(b.toString()) < 0));
        System.out.println("v4 version=" + v4.version() + ", no time inside, random order");
    }
}
```

```output
v7 a: 01a2648b-9900-7af7-aee7-bbe10c45c028 version=7 variant=2
v7 b: 01a2648b-9901-7b4b-86ee-9d82b52c856d
time inside a: 2026-12-11T10:00:00Z
a < b as strings: true
v4 version=4, no time inside, random order
```

Dekho: dono v7 ka shuru `01a2648b-990` same hai (same time), aur 1 ms baad wala string mein bhi bada. Version digit (teesre group ka pehla char) `7`. Production mein `SecureRandom` use karo; seed sirf demo ko stable rakhne ke liye hai.

**ULID** (Universally Unique Lexicographically Sortable Identifier): 48-bit ms timestamp + 80 bits random = 128 bits, par **26 characters Crockford Base32** mein likha jaata hai (`01JF0Y8Z3Q...`): URL-friendly, case-insensitive, lexicographically sortable. Monotonic mode mein same ms ke andar random hissa increment hota hai taaki order bana rahe. UUID column type mein bhi store ho sakta hai (same 128 bits).

Aur cousins: **KSUID** (Segment): 32-bit seconds timestamp + 128-bit random, 27 chars base62. **MongoDB ObjectId**: 12 bytes = 4-byte seconds timestamp + 5-byte per-process random + 3-byte counter; isliye `_id` roughly insertion order mein sort hota hai.

## Option 4: Ticket server (Flickr)

Flickr ne 2010 mein ek simple trick blog kiya: ids ke liye **dedicated MySQL servers** jinka sirf ek kaam hai: auto-increment number dena.

```sql
-- table Tickets64 (id BIGINT AUTO_INCREMENT PRIMARY KEY, stub CHAR(1) UNIQUE)
REPLACE INTO Tickets64 (stub) VALUES ('a');
SELECT LAST_INSERT_ID();
```

`REPLACE` same row ko baar baar replace karta hai, toh table mein ek hi row rehti hai, par auto-increment har baar badhta hai. Single point of failure se bachne ke liye **do ticket servers**: ek odd numbers deta hai (`auto_increment_increment = 2, offset = 1`), doosra even (`offset = 2`). Load balancer dono mein baant deta hai.

- Fayde: 64-bit, chhote, numeric, simple, battle-tested.
- Nuksaan: har id ke liye network call (latency), ticket DB ka scaling limit, aur do servers ke beech ids strictly time-ordered nahi (ek aage nikal sakta hai).

## Option 5: Range / segment allocation

Har id ke liye central server ko call karna mehenga hai. Toh **ek baar mein range** le lo:

1. App server central store (DB / etcd) se atomically range maangta hai: `UPDATE id_alloc SET max_id = max_id + 1000 WHERE biz = 'order' RETURNING max_id`. Mila: 5001–6000.
2. In 1000 ids ko **memory mein** ek-ek karke deta hai (`AtomicLong`). Zero network calls.
3. Range khatam hone se **pehle** (jaise 10% bachi) background mein agli range le lo (double buffering), taaki khatam hone pe wait na ho.

- Fayde: 64-bit, lagbhag sequential, bahut fast, central store pe load 1000x kam.
- Nuksaan: server crash = uski bachi range **waste** (gaps; usually theek). Alag servers alag ranges se dete hain, toh ids globally time-ordered nahi, sirf roughly.
- Real world: Hibernate ka **hi/lo** optimizer (sequence se block), aur Meituan ka open-source **Leaf** ka "segment" mode isi idea pe hai.

## Option 6: Snowflake

Twitter ne 2010 mein **Snowflake** open-source kiya, jab woh MySQL se Cassandra ki taraf ja rahe the aur unhe bina coordination ke, roughly sorted, 64-bit ids chahiye the. Idea: id ke **bits mein hi** time, machine aur counter pack kar do.

```text
| 1 bit  | 41 bits                          | 10 bits      | 12 bits     |
| unused | ms since custom epoch            | worker id    | sequence    |
| (0)    | ~69 years                        | 1024 workers | 4096 / ms   |
```

- **Sign bit 0**: Java `long` positive rahe.
- **41 bits timestamp**: custom epoch se milliseconds. 2^41 ms ≈ **69.7 saal**. Custom epoch (jaise service launch ki date) isliye ki 1970 se ginoge toh saal pehle hi kharch ho jaayenge. Twitter ka epoch 2010 ka hai.
- **10 bits worker id**: 1024 generators. Kabhi 5 bits datacenter + 5 bits worker mein baante hain.
- **12 bits sequence**: ek worker ek ms mein 4096 ids. Yaani per worker ~**41 lakh ids / second**.

Kyun achha: **koi network call nahi** (har node local generate karta hai), 64-bit, aur **roughly time-sorted** (high bits time hain). Discord, Instagram, Sony, Baidu, bahut saari companies ke apne variants hain (neeche).

### Teen cheezein jo Snowflake ko production mein tod sakti hain

**1. Worker id unique hona chahiye.** Do nodes same worker id ke saath = same ms mein same sequence = **duplicate ids**. Worker id assign kaise?

- Static config (chhote fleet ke liye).
- Kubernetes StatefulSet ka ordinal (`pod-0`, `pod-1`...).
- ZooKeeper / etcd se lease ke saath lo ([hld-15](#/topic/hld-15)): node start pe ek free worker id claim kare, lease renew kare; lease gaya toh **generate karna band** kare (warna naya node same id le chuka hoga).

**2. Clock peeche chali gayi.** NTP ne clock ko step karke peeche kiya, ya VM migrate hua. Ab `now < lastMs`, aur agar generate karte rahe toh purane ms ke ids dobara ban sakte hain: **duplicates**. Options:

- Thoda peeche (kuch ms): wait karo jab tak clock `lastMs` tak na pahunch jaaye.
- Zyada peeche: **refuse karo** (error / alert), node ko rotation se nikaalo. Duplicate ids se error better hai.
- NTP ko **slew** mode mein chalao (dheere adjust, step nahi), taaki clock achanak peeche na jaaye.

**3. Sequence overflow.** Ek ms mein 4096 se zyada requests. Sequence wapas 0 pe aayega aur same ms mein dobara 0 = duplicate. Fix: sequence khatam toh **agle ms tak wait** (spin). Practically yeh sirf burst mein hota hai aur wait ~1 ms ka hai.

Ek aur subtle point: har naye ms pe sequence 0 se shuru hota hai, toh kam traffic pe zyada tar ids ka last bits `0` hoga. Agar id ko `id % N` se shard karte ho toh skew aa sakta hai. Shard karne se pehle id ko hash karo, ya naye ms pe sequence random se shuru karo.

### Java: thread-safe Snowflake generator (clock injected)

Clock ko `LongSupplier` ke roop mein inject kiya hai (production mein `System::currentTimeMillis`), aur "wait" ko bhi `Runnable` (production mein `Thread::onSpinWait`). Isse demo deterministic hai: test clock tabhi aage badhta hai jab hum badhayein, ya jab generator wait kare.

```java run
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.LongSupplier;

// Snowflake-style 64-bit IDs: 1 unused sign bit | 41 bits ms since a custom epoch
// | 10 bits worker id | 12 bits per-ms sequence. Thread-safe via synchronized next().
final class SnowflakeGenerator {
    static final long EPOCH = Instant.parse("2025-01-01T00:00:00Z").toEpochMilli();
    static final int WORKER_BITS = 10, SEQUENCE_BITS = 12;
    static final long MAX_WORKER = (1L << WORKER_BITS) - 1;        // 1023
    static final long MAX_SEQUENCE = (1L << SEQUENCE_BITS) - 1;    // 4095
    static final long MAX_BACKWARD_MS = 5;                         // tolerate tiny NTP corrections

    private final long workerId;
    private final LongSupplier clock;     // injected: System::currentTimeMillis in production
    private final Runnable waitStrategy;  // what to do while waiting for the clock to move
    private long lastMs = -1;
    private long sequence = 0;

    SnowflakeGenerator(long workerId, LongSupplier clock, Runnable waitStrategy) {
        if (workerId < 0 || workerId > MAX_WORKER) throw new IllegalArgumentException("worker id 0..1023");
        this.workerId = workerId;
        this.clock = clock;
        this.waitStrategy = waitStrategy;
    }

    synchronized long next() {
        long now = clock.getAsLong();
        if (now < lastMs) {                                        // clock moved backwards
            long behind = lastMs - now;
            if (behind > MAX_BACKWARD_MS) {
                throw new IllegalStateException("clock moved backwards by " + behind + " ms");
            }
            now = waitUntilAfter(lastMs - 1);                      // small skew: wait it out
        }
        if (now == lastMs) {
            sequence = (sequence + 1) & MAX_SEQUENCE;
            if (sequence == 0) {                                   // 4096 IDs used up in this ms
                now = waitUntilAfter(lastMs);
            }
        } else {
            sequence = 0;
        }
        lastMs = now;
        return ((now - EPOCH) << (WORKER_BITS + SEQUENCE_BITS)) | (workerId << SEQUENCE_BITS) | sequence;
    }

    private long waitUntilAfter(long ms) {
        long now = clock.getAsLong();
        while (now <= ms) {
            waitStrategy.run();
            now = clock.getAsLong();
        }
        return now;
    }

    static String decode(long id) {
        long seq = id & MAX_SEQUENCE;
        long worker = (id >>> SEQUENCE_BITS) & MAX_WORKER;
        long ms = (id >>> (WORKER_BITS + SEQUENCE_BITS)) + EPOCH;
        return Instant.ofEpochMilli(ms) + " worker=" + worker + " seq=" + seq;
    }
}

class Main {
    public static void main(String[] args) throws Exception {
        AtomicLong time = new AtomicLong(Instant.parse("2026-12-11T10:00:00Z").toEpochMilli());
        // Test clock: time stands still unless we move it; waiting advances it by 1 ms.
        SnowflakeGenerator gen = new SnowflakeGenerator(5, time::get, time::incrementAndGet);

        for (int i = 0; i < 3; i++) {
            long id = gen.next();
            System.out.println(id + " -> " + SnowflakeGenerator.decode(id));
        }
        time.addAndGet(1);
        long id = gen.next();
        System.out.println(id + " -> " + SnowflakeGenerator.decode(id));

        // Sequence overflow: 4096 IDs fit in one ms, the 4097th waits for the next ms.
        time.addAndGet(1);
        long first = gen.next(), last = first;
        for (int i = 1; i < 4097; i++) last = gen.next();
        System.out.println("first of burst: " + SnowflakeGenerator.decode(first));
        System.out.println("4097th of burst: " + SnowflakeGenerator.decode(last));

        // Clock jumps back 10 ms (bad NTP step): refuse rather than risk duplicates.
        time.addAndGet(-10);
        try {
            gen.next();
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }
        time.addAndGet(10);

        // 8 threads x 5,000 IDs on the same generator: all unique.
        Set<Long> ids = ConcurrentHashMap.newKeySet();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                pool.submit(() -> { for (int i = 0; i < 5_000; i++) ids.add(gen.next()); });
            }
        }
        System.out.println("unique ids from 8 threads: " + ids.size() + " of 40000");
    }
}
```

```output
257083991654420480 -> 2026-12-11T10:00:00Z worker=5 seq=0
257083991654420481 -> 2026-12-11T10:00:00Z worker=5 seq=1
257083991654420482 -> 2026-12-11T10:00:00Z worker=5 seq=2
257083991658614784 -> 2026-12-11T10:00:00.001Z worker=5 seq=0
first of burst: 2026-12-11T10:00:00.002Z worker=5 seq=0
4097th of burst: 2026-12-11T10:00:00.003Z worker=5 seq=0
rejected: clock moved backwards by 10 ms
unique ids from 8 threads: 40000 of 40000
```

Padho:

- Same ms mein ids sirf 1 se badhte hain (sequence). Agle ms pe id ~4.19 million (2^22) aage jump karti hai, kyunki timestamp 22 bits upar baitha hai.
- Burst mein 4097th id ne agle ms ka wait kiya aur seq 0 se shuru hui. Duplicate nahi.
- Clock 10 ms peeche gaya (tolerance 5 ms): generator ne mana kar diya.
- 8 threads ek hi generator pe: `synchronized next()` ki wajah se 40,000 mein 40,000 unique. Ek generator pe lock contention kabhi bottleneck bane toh har thread / har core ko alag worker id do.

### Snowflake ke variants

| Scheme | Layout (approx) | Note |
|---|---|---|
| Twitter Snowflake | 41 ms + 10 worker + 12 seq | Original (2010) |
| Discord | 42 bits ms (epoch 2015) + 5 worker + 5 process + 12 increment | Message ids; timestamp id se nikaal lete hain |
| Instagram | 41 ms + 13 logical shard id + 10 seq | Postgres ke andar PL/pgSQL function se generate; shard id id mein hi, toh routing aasaan |
| Sonyflake | 39 bits time (10 ms units, ~174 saal) + 8 seq + 16 machine | Lambi life, kam per-ms throughput |
| MongoDB ObjectId | 32-bit seconds + 40-bit random + 24-bit counter | 96 bits, driver side generate |

## Sortable IDs aur index locality

Yeh woh hissa hai jo senior candidates ko alag karta hai. Primary key ka **order** database performance pe bada asar daalta hai.

Zyada tar databases (InnoDB, Postgres indexes) **B+tree** use karte hain ([hld-09](#/topic/hld-09), [sql-12](#/topic/sql-12)). InnoDB mein to table khud primary key ke order mein stored hai (clustered index).

**Sequential / time-ordered keys** (auto-increment, Snowflake, UUID v7, ULID):

- Har naya insert tree ke **sabse right** wale leaf page pe jaata hai.
- Woh page memory mein garam (hot) rehta hai, pages poore bharte hain, split sirf right edge pe.
- Recent data (jo sabse zyada padha jaata hai) chand pages mein saath saath. Buffer pool / cache efficient.

**Random keys** (UUID v4):

- Har insert tree mein **random leaf** pe. Har insert ek alag page chhoota hai, jo shayad memory mein nahi (disk read).
- Pages beech se split hote hain aur adhoore bhare rehte hain: index bada, fragmented.
- Write amplification aur buffer pool churn: data size memory se bada hote hi insert throughput kaafi gir sakta hai.

```mermaid
flowchart LR
    subgraph SEQ ["Time-ordered keys"]
        S1[page 1 full] --> S2[page 2 full] --> S3["page 3: all new inserts here"]
    end
    subgraph RND ["Random UUID v4 keys"]
        R1["page 1: insert"] --- R2["page 2: insert"] --- R3["page 3: insert"]
    end
```

Isliye naye systems mein **UUID v4 ki jagah UUID v7 / ULID** recommend hote hain jab UUID chahiye: same uniqueness aur no-coordination, plus index locality.

### Par distributed DBs mein ulta twist: hotspot

Range-sharded distributed databases (Spanner, Bigtable, HBase, CockroachDB, TiDB) data ko **key ranges** mein baant ke alag nodes pe rakhte hain ([hld-11](#/topic/hld-11)). Agar key monotonically badh rahi hai, toh **saare naye writes aakhri range pe** jaate hain, yaani **ek hi node** pe. Baaki cluster khaali baitha hai. Yeh **write hotspot** hai.

- Google Spanner ki docs explicitly kehti hain ki monotonically increasing primary keys avoid karo; UUID v4 ya bit-reversed sequences suggest karti hain.
- CockroachDB UUIDs ya hash-sharded indexes suggest karta hai.
- Hash-sharded systems (Cassandra, DynamoDB) mein partition key hash hoti hai, toh yeh problem partition key pe nahi aati; wahan time-ordered ids clustering / sort key mein achhe hain.

Toh rule:

| Storage | Best key |
|---|---|
| Single-node B+tree DB (Postgres, MySQL), ya hash-sharded app-level shards | Time-ordered (BIGINT sequence, Snowflake, UUID v7) |
| Range-sharded distributed SQL (Spanner, CockroachDB, TiDB) | Random / hashed prefix (UUID v4, hash-sharded index, bit-reversed) |
| Cassandra / DynamoDB | Partition key: high-cardinality, evenly spread; sort key: time-ordered id |

## Kaunsa chunein: comparison

| Scheme | Size | Sortable | Coordination | Throughput | Guessable | Best for |
|---|---|---|---|---|---|---|
| DB auto-increment | 64 | ✓ strict | DB per insert | DB bound | ✓ (bura) | Single DB, internal tables |
| UUID v4 | 128 | ✗ | None | Unlimited | ✗ | Idempotency keys, client-generated ids, range-sharded DBs |
| UUID v7 / ULID | 128 | ✓ (ms) | None | Unlimited | Partly (time visible) | Default for new tables that need UUIDs |
| Ticket server (Flickr) | 64 | Roughly | Network call per id | Ticket DB bound | ✓ | Simple numeric ids, medium scale |
| Range / segment | 64 | Roughly | One call per range | Very high | ✓ | High-volume numeric ids (orders) |
| Snowflake | 64 | ✓ (ms, roughly across nodes) | Worker id assignment only | ~4M/s per worker | Partly | Tweets, messages, orders at scale |

Interview mein ek line ka default: "64-bit chahiye aur scale bada hai toh **Snowflake**; UUID chal jaata hai toh **UUID v7**; client-generated idempotency key ke liye **UUID v4**."

## Interview angle

IDs aur idempotency lagbhag har design mein aate hain. Kahan:

- **URL shortener** ([hld-d01](#/topic/hld-d01)): short code kaise? Counter (range allocation / Snowflake) + Base62 encode, ya hash + collision check. Counter predictable hai, toh random-ish chahiye ho toh shuffle / encrypt.
- **Chat** ([hld-d05](#/topic/hld-d05)): message ids time-sortable (Snowflake / per-conversation sequence), taaki ordering aur pagination ho. Client-generated message id dedup ke liye (retry pe duplicate message nahi).
- **Payment** ([hld-d14](#/topic/hld-d14)) aur **checkout** ([hld-d23](#/topic/hld-d23)): idempotency key client se, ledger with unique txn ids, gateway ko apni key propagate.
- **Notification system** ([hld-d07](#/topic/hld-d07)): at-least-once queue + dedup key, taaki user ko same push 3 baar na jaaye.

"Payment API design karo" pe idempotency ka checklist:

1. Client har payment attempt (logical) ke liye UUID key banata hai, retries mein same.
2. Server `(merchant_id, key)` unique, request hash, status, stored response, TTL 24 h+.
3. Claim atomic (unique constraint), same key concurrent → 409 / wait, alag body → 422.
4. Business write + key completion ek transaction mein; bahar ke calls ke liye recovery points aur downstream ko apni key.
5. Events outbox se, consumers dedup with event id.

::: interview
Senior signal: "retry" sunte hi idempotency khud bolo, aur ID choice ko storage se jodo. "Clients retry karenge, toh POST /payments idempotency key leta hai; key aur payment row ek hi Postgres transaction mein. Payment ids Snowflake se, kyunki 64-bit aur time-ordered hain, toh B-tree index right-append rehta hai aur 'recent payments' query sasti hai. Agar hum Spanner pe hote toh monotonic keys hotspot banati, wahan UUID v4 leta."
:::

## Quick recap

- Timeout pe client nahi jaanta ki request process hui ya nahi; retry zaroori hai, toh operations **idempotent** hone chahiye. Duplicates: client retries, infra retries, at-least-once messaging.
- **Idempotent** = same effect (response alag ho sakta hai). **Safe** = state badalta hi nahi. GET/HEAD/OPTIONS safe; PUT/DELETE idempotent; POST nahi, PATCH depends.
- Naturally idempotent design: absolute set (delta nahi), unique business key, conditional update, client-generated id ke saath PUT.
- **Idempotency key**: client per logical operation UUID, retries mein same. Server: `(client, key)` unique, request hash, status, stored response, TTL (Stripe: 24 h+). Same key + alag body = error; in-progress = 409 / wait.
- Claim **atomic** (unique constraint / `SET NX`); key completion aur business write **ek transaction** mein; bahar ki APIs ke liye recovery points aur downstream ko key propagate.
- Consumers: dedup table same transaction mein, business key unique constraint, version check. Kafka idempotent producer (3.0 se default) sirf producer → broker duplicates.
- **Exactly-once delivery nahi hoti**; at-least-once + idempotent processing = **effectively-once**.
- IDs: auto-increment (simple, sharding / guessable problems), **UUID v4** (random, 128-bit, bad index locality), **UUID v7 / ULID** (time + random, sortable), **ticket server** (Flickr, odd/even), **range allocation** (hi/lo, Leaf segment), **Snowflake** (41 ms + 10 worker + 12 seq, 64-bit, no coordination).
- Snowflake risks: duplicate worker id (lease se assign), clock backwards (wait ya refuse, NTP slew), sequence overflow (next ms tak wait).
- Time-ordered keys B+tree mein right-append (fast); random keys page splits aur cache misses. Par range-sharded distributed DBs (Spanner, CockroachDB) mein monotonic keys **hotspot** banati hain.

::: card
@q Idempotent aur safe operation mein kya fark hai?
@a Idempotent: ek baar karo ya kai baar, system ki final state same (response alag ho sakta hai, jaise doosra DELETE 404). Safe: state badalta hi nahi, sirf padhta hai. Har safe operation idempotent hai, ulta nahi. HTTP: GET/HEAD/OPTIONS safe; PUT aur DELETE idempotent par safe nahi; POST na safe na idempotent; PATCH implementation pe depend.
:::

::: card
@q Retry karna zaroori kyun hai aur yeh duplicates kaise banata hai?
@a Timeout pe client nahi jaanta ki request pahunchi hi nahi ya process hui aur sirf response kho gaya. Retry na karo toh data loss / failed operations; retry karo toh server pe operation dobara chal sakta hai (double charge). Duplicates client retries, double-click, LB / gateway / HTTP client retries aur at-least-once messaging se aate hain. Isliye retries ke saath idempotency chahiye.
:::

::: card
@q Ek non-idempotent operation ko naturally idempotent kaise banaoge? Examples do.
@a Delta ki jagah absolute value set karo (`status = SHIPPED`, `count + 1` nahi); unique business key se duplicate pehchano (ledger entry with unique txn_id, payment with unique order_id); conditional update (`WHERE seat.user IS NULL`); server-generated POST ki jagah client-generated id ke saath PUT; counter ki jagah set (`SADD likes user7`).
:::

::: card
@q Stripe-style idempotency key ka poora flow batao.
@a Client har logical operation ke liye UUID banata hai aur saare retries mein same key header mein bhejta hai. Server key atomically claim karta hai (IN_PROGRESS), operation chalata hai, status code + body key ke saath store karta hai. Same key dobara aaye: complete hai toh stored response replay, in-progress hai toh 409 / wait, body alag hai toh error. Keys TTL ke baad (Stripe: 24 ghante+) prune.
:::

::: card
@q Idempotency key ke saath server ko kya kya store karna chahiye?
@a Client / merchant scope (primary key `(client_id, key)`), request fingerprint (method + path + body ka hash, misuse detect karne ke liye), status (IN_PROGRESS / COMPLETED), poora response (status code + body, taaki retry ko same payment id mile), locked_at (crashed worker detect karne ke liye), created_at (TTL). Sirf "done" flag kaafi nahi.
:::

::: card
@q Same idempotency key pe do requests ek saath aayein toh race kaise rokoge?
@a Check-then-insert race hai: dono "key nahi hai" dekh ke dono charge kar denge. Claim atomic hona chahiye: unique constraint pe `INSERT ... ON CONFLICT DO NOTHING` ya Redis `SET key NX EX`. Sirf ek jeetega; doosri ko 409 "retry later" do ya pehli request ke result ka wait karao (row lock / future). Stuck IN_PROGRESS ke liye locked_at timeout ke baad recovery.
:::

::: card
@q Key completion aur business write ek hi transaction mein kyun hone chahiye?
@a Agar payment row ek transaction mein aur key COMPLETED doosri mein likhi, toh beech ka crash paisa kaat dega par key missing / IN_PROGRESS chhod dega, aur retry dobara charge karega. Ek hi DB transaction mein key + payment + ledger + outbox event: ya sab commit ya kuch nahi. Bahar ki API (bank) ke liye atomic phases aur recovery points, aur downstream ko bhi apni idempotency key.
:::

::: card
@q Idempotency key mein errors cache karne chahiye?
@a Deterministic errors haan (card declined, validation fail): retry ka jawab bhi wahi hona chahiye, warna retry pe alag result confuse karega. Transient failures jinme kuch commit nahi hua (DB connection gaya operation se pehle) pe key release karo, taaki client ka retry operation ko sach mein dobara chala sake. Stripe-jaisi APIs endpoint execution shuru hone ke baad ka result save karti hain.
:::

::: card
@q Idempotency key client kab banaye aur common bug kya hai?
@a Logical operation (ek checkout / ek payment attempt) shuru hone pe, pehli HTTP attempt se pehle, aur use persist karo taaki app restart ke baad ka retry bhi same key bheje. Common bug: retry interceptor har HTTP attempt pe nayi UUID bana deta hai, jisse har retry naya operation ban jaata hai aur idempotency bekaar.
:::

::: card
@q Message consumers mein duplicates kaise handle karoge?
@a Messaging at-least-once hai, toh consumer idempotent hona chahiye. Tareeke: naturally idempotent handler (absolute updates, upsert); processed_messages table mein (consumer, event_id) unique insert, business update ke saath ek transaction mein; business key pe unique constraint; entity pe version / sequence check jo purane ya duplicate events ignore kare. Dedup records ki retention redelivery window se lambi.
:::

::: card
@q "Exactly-once delivery" kyun possible nahi hai? Phir Kafka exactly-once kya deta hai?
@a ACK na mile toh sender nahi jaanta message pahuncha ya nahi: dobara bheje toh duplicate (at-least-once), na bheje toh loss (at-most-once). Jo milta hai woh effectively-once processing hai: at-least-once + idempotent processing. Kafka EOS (idempotent producer + transactions + read_committed) Kafka ke andar read-process-write ko atomic banata hai; Kafka ke bahar ke side effects (DB, email, payments) ke liye dedup khud karna padta hai.
:::

::: card
@q Kafka idempotent producer kya karta hai?
@a Har producer ko producer id aur har partition pe badhte sequence numbers milte hain. ACK khone pe producer retry kare toh broker duplicate sequence pehchaan ke drop karta hai aur order bhi bana rehta hai. Kafka 3.0 se default enabled. Yeh sirf producer → broker hop ke duplicates hatata hai; consumer ke reprocessing ke duplicates nahi.
:::

::: card
@q Distributed system mein ID scheme chunne ke requirements kya hain?
@a Global uniqueness, size (64-bit BIGINT index aur Java long ke liye achha, 128-bit UUID double), roughly time-sortable (pagination, index locality), no / minimal coordination (latency aur SPOF se bacho), high throughput, aur public ids guessable na hon (enumeration, business volume leak). Koi ek scheme sab nahi deti, trade-off batao.
:::

::: card
@q UUID v4 aur UUID v7 mein kya fark hai?
@a v4: 122 random bits, koi order nahi; zero coordination aur unguessable, par B+tree mein random inserts (page splits, cache misses). v7 (RFC 9562, 2024): top 48 bits Unix ms timestamp, phir version, phir random; time ke saath badhta hai, toh index right-append aur time sort free, phir bhi bina coordination ke unique. Naye tables mein UUID chahiye toh v7; client idempotency keys ke liye v4 theek.
:::

::: card
@q Snowflake ID ka bit layout aur capacity batao.
@a 64-bit: 1 sign bit (0), 41 bits milliseconds since custom epoch (~69.7 saal), 10 bits worker id (1024 generators), 12 bits sequence (4096 ids per ms per worker, ~41 lakh/s). Local generate hota hai, koi network call nahi, aur high bits time hain toh roughly time-sorted. Custom epoch taaki 41 bits 1970 se waste na hon.
:::

::: card
@q Snowflake mein clock backwards aur sequence overflow kaise handle karte hain?
@a Clock peeche gaya (NTP step, VM migration) toh generate karte rehna purane ms ke duplicate ids bana sakta hai: chhota skew ho toh clock ke last ms tak pahunchne ka wait, zyada ho toh refuse + alert; NTP slew mode use karo. Sequence overflow (ek ms mein 4096 se zyada) pe agle ms tak spin-wait karo aur sequence 0 se shuru. Generator thread-safe ho (synchronized / CAS).
:::

::: card
@q Snowflake mein worker id kaise assign karoge aur galat hone pe kya hoga?
@a Do generators same worker id ke saath = same ms mein same sequence = duplicate ids. Assign: static config, Kubernetes StatefulSet ordinal, ya ZooKeeper / etcd se lease ke saath claim. Lease renew na ho paaye toh generator ko ids dena band karna chahiye, kyunki koi naya node wahi id le chuka ho sakta hai.
:::

::: card
@q Ticket server aur range allocation kya hain?
@a Ticket server (Flickr): dedicated MySQL jo sirf auto-increment deta hai (`REPLACE INTO Tickets64 ...; SELECT LAST_INSERT_ID()`), do servers odd / even ke saath for HA; simple 64-bit par har id pe network call. Range allocation: app server central store se ek baar mein 1000 ids ki range le, memory se de, khatam hone se pehle agli range prefetch (hi/lo, Meituan Leaf segment); bahut fast, crash pe gaps, ids sirf roughly ordered.
:::

::: card
@q Sortable IDs database index ke liye kyun achhe hain, aur kab problem bante hain?
@a B+tree (InnoDB clustered PK, Postgres index) mein time-ordered keys sabse right wale page pe append hoti hain: hot page memory mein, pages poore bhare, recent data saath. Random UUID v4 random pages chhoota hai: page splits, adhoore pages, cache misses, write amplification. Par range-sharded distributed DBs (Spanner, CockroachDB) mein monotonic keys saare writes ek last range / node pe bhejti hain: hotspot; wahan random / hashed keys better.
:::

::: quiz
@q Kaunsa HTTP method idempotent hai par safe nahi?
@options
- GET
- POST
- PUT
- HEAD
@answer 3
@explain PUT state badalta hai (isliye safe nahi) par same request dobara karne se final state same rehti hai. GET aur HEAD safe bhi hain aur idempotent bhi; POST dono nahi.
:::

::: quiz
@q Client ne POST /payments bheja, timeout aaya, aur same Idempotency-Key se retry kiya. Pehli request server pe successfully complete ho chuki thi. Server ko kya karna chahiye?
@options
- Naya payment create karna
- Stored response (same payment id) return karna, operation dobara nahi chalana
- 409 Conflict dena
- 404 dena kyunki request duplicate hai
@answer 2
@explain Key complete hai toh operation dobara nahi chalta; pehli request ka stored response replay hota hai, taaki client ko lage ki use pehli baar hi jawab mila.
:::

::: quiz
@q Same Idempotency-Key ke saath alag amount wali request aayi. Sahi behaviour?
@options
- Purana stored response chupchaap return karo
- Naya payment bana do
- Error do (key reuse with a different request), kyunki yeh client bug hai
- Purana payment update kar do
@answer 3
@explain Request fingerprint match nahi karta. Purana response dena galat info deta, naya chalana idempotency todta. Explicit error client ka bug pakadta hai.
:::

::: quiz
@q Do app instances pe same key ki do requests ek hi millisecond mein aayi. Kaunsa implementation dono ko charge karne se rokta hai?
@options
- Pehle SELECT karke dekho key hai ya nahi, phir INSERT
- Key column pe unique constraint ke saath INSERT ... ON CONFLICT DO NOTHING (ya Redis SET NX)
- Key ko cache mein 5 second ke liye rakho
- Client ko double-click disable karne ko bolo
@answer 2
@explain SELECT-then-INSERT check-then-act race hai: dono ko "nahi hai" mil sakta hai. Atomic claim (unique constraint / SET NX) mein sirf ek jeet-ta hai.
:::

::: quiz
@q Kafka consumer ne DB update kiya aur offset commit se pehle crash ho gaya. Restart pe kya hoga aur sahi design kya hai?
@options
- Message kho jaayega; kuch nahi kar sakte
- Message dobara aayega; handler ko idempotent banao (event id ka dedup record business write ke saath ek transaction mein)
- Kafka idempotent producer isse rok dega
- Offset pehle commit karo, phir process, taaki duplicate na ho
@answer 2
@explain At-least-once delivery mein redelivery hogi. Idempotent producer sirf producer side duplicates hatata hai. Offset pehle commit karna at-most-once hai (crash pe message loss). Dedup + transaction se effectively-once milta hai.
:::

::: quiz
@q "Exactly-once" ke baare mein sabse sahi statement?
@options
- Kafka network pe exactly-once delivery guarantee karta hai, har system ke liye
- Exactly-once delivery possible nahi; at-least-once delivery + idempotent processing se effectively-once effect milta hai
- At-most-once hi exactly-once hai
- TCP exactly-once deta hai, isliye application ko kuch nahi karna
@answer 2
@explain ACK khone pe sender retry kare toh duplicate, na kare toh loss. Isliye practical guarantee effect ki hai, delivery ki nahi. Kafka EOS bhi Kafka ke andar ke read-process-write tak hi atomic hai.
:::

::: quiz
@q Snowflake (41 bits ms, 10 bits worker, 12 bits sequence) mein ek worker ek millisecond mein kitni ids bana sakta hai?
@options
- 1024
- 4096
- 41
- Unlimited
@answer 2
@explain 12 bits sequence = 2^12 = 4096 ids per ms per worker. Isse zyada hon toh generator agle ms tak wait karta hai. 10 bits worker = 1024 workers.
:::

::: quiz
@q Snowflake generator pe NTP ne clock 50 ms peeche kar di. Sabse safe behaviour?
@options
- Normal generate karte raho
- Sequence reset karke generate karo
- Generate karna refuse karo (error + alert), ya bahut chhote skew pe wait; NTP slew mode use karo
- Worker id badal do randomly
@answer 3
@explain Purane milliseconds pe dobara generate karne se duplicate ids ban sakti hain. Chhota skew wait se, bada skew refuse karke handle karo; duplicate id se error behtar hai.
:::

::: quiz
@q MySQL InnoDB table, primary key UUID v4 se UUID v7 pe shift kiya. Inserts ke liye kya expect karoge?
@options
- Koi farak nahi
- Inserts B+tree ke right edge pe jaayengi: kam page splits, better cache locality, usually tez inserts
- Inserts slow ho jaayengi kyunki v7 bada hai
- Duplicate keys aane lagengi
@answer 2
@explain Dono 128-bit hain, par v7 time-ordered hai, toh clustered index mein naye rows aakhri page pe append hote hain. v4 random pages chhoota hai, jisse splits aur cache misses badhte hain.
:::

::: quiz
@q Range-sharded distributed SQL database (jaise Spanner) mein monotonically increasing primary key (auto-increment / Snowflake) kya problem deti hai?
@options
- Koi problem nahi, sorted keys hamesha best hain
- Saare naye writes aakhri key range, yaani ek node pe jaate hain: write hotspot
- Ids duplicate ho jaati hain
- Reads impossible ho jaate hain
@answer 2
@explain Range sharding mein adjacent keys same range mein hoti hain. Badhti keys ka matlab har insert last range pe, baaki nodes idle. Wahan UUID v4, hashed prefix ya bit-reversed sequence better hai.
:::
