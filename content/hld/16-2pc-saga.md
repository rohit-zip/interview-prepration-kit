# Distributed transactions: 2PC vs Saga

Monolith mein life simple thi. Order place karna hai: `orders` mein row daalo, `inventory` se stock ghatao, `payments` mein entry karo. Sab ek hi database mein, ek `@Transactional` method ke andar. Beech mein kuch bhi fail ho, poora rollback. ACID ne sab sambhal liya ([sql-14](#/topic/sql-14), [spring-09](#/topic/spring-09)).

Ab wahi app microservices mein toot gaya: **Order Service** (apna Postgres), **Inventory Service** (apna MySQL), **Payment Service** (apna DB + bank / payment gateway), **Shipping Service** (courier partner ki API). Ab ek "order place karo" chaar alag databases aur ek bahar ki API ko chhoota hai. Koi ek shared transaction nahi hai. Payment ho gaya aur shipping fail hua toh? Stock ghat gaya aur Order Service crash ho gayi toh?

Yeh chapter is problem ke do bade jawab sikhata hai: **Two-phase commit (2PC)**, jo saare participants ko ek atomic transaction mein baandhta hai, aur **Saga**, jo atomicity ko chhote local transactions + **compensations** se "eventually" achieve karta hai. Saath mein: kab kaunsa, kya toot-ta hai, aur interview mein e-commerce checkout ka saga kaise design karte hain.

## Problem: ek local transaction kaafi kyun nahi

Order flow ko dhyan se dekho:

```mermaid
flowchart LR
    C[Client] --> O["Order Service (Postgres)"]
    O --> I["Inventory Service (MySQL)"]
    O --> P["Payment Service (DB + gateway)"]
    O --> S["Shipping Service (courier API)"]
```

Naive code kuch aisa hoga:

```java nocheck
@Transactional                      // only covers the Order DB!
public void placeOrder(OrderRequest req) {
    orderRepo.save(new Order(req, PENDING));
    inventoryClient.reserve(req.items());        // HTTP call, its own DB
    paymentClient.charge(req.userId(), req.total()); // HTTP call, its own DB + bank
    shippingClient.book(req.address());          // HTTP call to a third party
    orderRepo.markConfirmed(req.orderId());
}
```

`@Transactional` sirf Order DB ki local transaction hai. Doosri services ke DB mein jo hua, woh is rollback se wapas nahi aata. Failure ke kuch scenarios:

| Kahan fail hua | Result |
|---|---|
| `charge()` ne exception di | Order DB rollback. Par stock **reserve ho chuka**, wapas nahi aaya |
| `book()` fail | Order rollback, par stock gaya **aur paisa kat gaya**. User ka paisa gaya, order nahi |
| `charge()` ka **timeout** | Pata hi nahi paisa kata ya nahi. Retry karo toh double charge ka risk ([hld-17](#/topic/hld-17)) |
| Saare calls success, phir Order Service ka commit fail (DB down) | Teen services mein kaam ho gaya, order exist hi nahi karta |

Yeh **dual write problem** ka bada roop hai: do (ya zyada) alag systems mein likhna, bina kisi common transaction ke. Koi bhi order chuno, beech ka crash ek ko updated aur doosre ko purana chhod dega.

Distributed transaction ka goal wahi hai jo local ka: **ya toh saare steps ho jaayein, ya koi bhi effect na bache** (atomicity). Sawaal hai: kaise, aur kitni keemat pe?

| Approach | Atomicity | Isolation | Availability / latency | Kahan |
|---|---|---|---|---|
| **2PC / XA** | Strong (sab ya kuch nahi, ek saath) | Haan (locks commit tak) | Kam: blocking, slowest participant pe wait | Ek org ke andar DBs / queues, distributed DBs ke andar |
| **Saga** | Eventual (forward ya compensate) | **Nahi** (intermediate states dikhte hain) | High: har step local, async ho sakta hai | Microservices, long-running business flows |
| **Avoid karo** (boundary redesign) | Local ACID | Local | Best | Jab data ek hi service mein rakh sako |

::: tip
Pehla sawaal hamesha: "Kya sach mein distributed transaction chahiye?" Agar do tables hamesha saath badalti hain, toh shayad woh ek hi service / ek hi DB mein honi chahiye. Microservice boundary galat kheenchi toh har jagah saga likhna padega. Distributed transaction ek symptom bhi ho sakta hai.
:::

## Two-phase commit (2PC)

2PC ka idea shaadi jaisa hai. Pandit (coordinator) pehle dono se poochhta hai "Kya tum taiyaar ho?" Jab **dono** "haan" bolein, tabhi "shaadi ho gayi" announce karta hai. Ek ne bhi "nahi" bola, toh shaadi cancel. Aur "haan" bolne ke baad koi bhaag nahi sakta.

### Do phases

**Phase 1: Prepare (voting)**

1. Coordinator har participant ko `PREPARE` bhejta hai.
2. Har participant apna kaam karta hai (rows likhta hai, constraints check, locks leta hai), sab kuch **durable log mein likhta hai** taaki crash ke baad bhi commit kar sake, aur vote deta hai: `YES` (main commit kar sakta hoon, aur ab yeh promise hai) ya `NO`.
3. `YES` ke baad participant **khud se abort nahi kar sakta**. Woh "prepared" / **in-doubt** state mein hai, locks pakde hue, coordinator ke faisle ka wait.

**Phase 2: Commit / Abort (decision)**

4. Saare `YES` → coordinator apne log mein **`COMMIT` decision durable likhta hai** (yahi "point of no return" hai), phir sabko `COMMIT` bhejta hai.
5. Ek bhi `NO` ya timeout → `ABORT` sabko.
6. Participants commit / abort karke locks chhodte hain aur ACK bhejte hain. Coordinator saare ACKs ke baad transaction bhool sakta hai.

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant O as Orders DB
    participant I as Inventory DB
    C->>O: PREPARE
    C->>I: PREPARE
    O-->>C: YES (locks held)
    I-->>C: YES (locks held)
    Note over C: write COMMIT to log
    C->>O: COMMIT
    C->>I: COMMIT
    O-->>C: ACK
    I-->>C: ACK
```

Do promises isko kaam karwaate hain: participant ka "YES = ab main zaroor commit kar paaunga" (crash ke baad bhi, kyunki log mein hai), aur coordinator ka "decision ek baar log mein gaya toh kabhi nahi badlega". Retries tab tak jab tak har participant ko decision na mil jaaye.

### Coordinator fail hua toh: blocking problem

2PC ki sabse badi kamzori. Socho coordinator ne PREPARE bheje, sabne `YES` bola, aur decision bhejne se **pehle** coordinator crash ho gaya.

- Participants prepared state mein hain. Woh khud commit nahi kar sakte (shayad kisi aur ne `NO` bola ho). Khud abort bhi nahi kar sakte (shayad coordinator ne `COMMIT` log kar diya ho aur kuch participants ko bhej bhi diya ho).
- Toh woh **wait karte hain**, locks pakde hue. Jab tak coordinator wapas na aaye. Minutes, ghante.
- Un rows pe doosri transactions bhi block. Ek crash ne poore system ko jam kar diya.

Isliye 2PC ko **blocking protocol** kehte hain. Participants aapas mein pooch sakte hain ("kya tumhe decision mila?"), par agar kisi ko nahi mila aur sabne YES bola tha, toh coordinator ke bina koi raasta nahi.

Doosri failures:

| Failure | Kya hota hai |
|---|---|
| Participant PREPARE se pehle crash / `NO` | Coordinator abort karta hai. Safe |
| Participant `YES` ke baad crash | Restart pe log se "prepared" state recover, coordinator se decision poochhta hai |
| Coordinator decision log karne se **pehle** crash | Recovery pe log mein decision nahi: **abort** safe hai ("presumed abort") |
| Coordinator decision log karne ke **baad** crash | Recovery pe log padho, decision dobara bhejo |
| Network partition coordinator aur participant ke beech | Participant in-doubt, locks ke saath wait |

### Java demo: 2PC aur in-doubt participants

Neeche ek chhota simulation: teen participants, teen transactions. tx1 sab YES, tx2 mein payments NO, aur tx3 mein coordinator voting ke baad crash.

```java run
import java.util.*;

// Two-phase commit in miniature. Each participant votes in phase 1 and, if it votes YES,
// must keep its locks until the coordinator tells it the outcome in phase 2.
class Participant {
    enum State { IDLE, PREPARED, COMMITTED, ABORTED }

    final String name;
    final boolean canCommit;
    State state = State.IDLE;

    Participant(String name, boolean canCommit) {
        this.name = name;
        this.canCommit = canCommit;
    }

    boolean prepare() {                      // phase 1: do the work, write a prepare record, hold locks
        if (!canCommit) {
            state = State.ABORTED;
            return false;
        }
        state = State.PREPARED;
        return true;
    }

    void commit() { state = State.COMMITTED; }

    void abort() { if (state != State.COMMITTED) state = State.ABORTED; }

    @Override public String toString() { return name + "=" + state; }
}

class Coordinator {
    final List<String> decisionLog = new ArrayList<>();   // stands in for a durable log

    void run(String txId, List<Participant> ps, boolean crashAfterPrepare) {
        boolean allYes = true;
        for (Participant p : ps) {
            if (!p.prepare()) { allYes = false; break; }
        }
        if (crashAfterPrepare) {
            System.out.println(txId + " coordinator crashed after voting: " + ps);
            return;                                      // participants are now "in doubt"
        }
        decide(txId, ps, allYes);
    }

    void decide(String txId, List<Participant> ps, boolean commit) {
        decisionLog.add(txId + ":" + (commit ? "COMMIT" : "ABORT"));  // log the decision first
        for (Participant p : ps) {
            if (commit) p.commit(); else p.abort();
        }
        System.out.println(txId + " " + (commit ? "COMMIT" : "ABORT") + ": " + ps);
    }
}

class Main {
    public static void main(String[] args) {
        Coordinator c = new Coordinator();

        c.run("tx1", List.of(new Participant("orders", true),
                new Participant("inventory", true), new Participant("payments", true)), false);

        c.run("tx2", List.of(new Participant("orders", true),
                new Participant("inventory", true), new Participant("payments", false)), false);

        List<Participant> tx3 = List.of(new Participant("orders", true),
                new Participant("inventory", true), new Participant("payments", true));
        c.run("tx3", tx3, true);
        long blocked = tx3.stream().filter(p -> p.state == Participant.State.PREPARED).count();
        System.out.println("tx3 participants holding locks, cannot decide alone: " + blocked);

        // The recovered coordinator finds no decision for tx3 in its log. Presumed abort:
        // no logged COMMIT means it never told anyone to commit, so aborting is safe.
        boolean logged = c.decisionLog.stream().anyMatch(s -> s.startsWith("tx3:"));
        System.out.println("recovery: tx3 decision in log? " + logged);
        c.decide("tx3", tx3, false);
        System.out.println("decision log: " + c.decisionLog);
    }
}
```

```output
tx1 COMMIT: [orders=COMMITTED, inventory=COMMITTED, payments=COMMITTED]
tx2 ABORT: [orders=ABORTED, inventory=ABORTED, payments=ABORTED]
tx3 coordinator crashed after voting: [orders=PREPARED, inventory=PREPARED, payments=PREPARED]
tx3 participants holding locks, cannot decide alone: 3
recovery: tx3 decision in log? false
tx3 ABORT: [orders=ABORTED, inventory=ABORTED, payments=ABORTED]
decision log: [tx1:COMMIT, tx2:ABORT, tx3:ABORT]
```

tx3 dekho: teeno participants PREPARED mein atke hain, locks ke saath. Real system mein yeh woh waqt hai jab DBA ko alerts aate hain "prepared transactions lingering". Coordinator wapas aaya, log mein tx3 ka koi decision nahi tha, toh abort safe tha (kyunki commit kabhi kisi ko bheja hi nahi gaya). Agar log mein `COMMIT` hota, toh recovery commit bhejti.

### XA aur real duniya mein 2PC

- **XA** (X/Open standard, 1991): 2PC ka standard interface jo databases aur message brokers implement karte hain. Java mein **JTA** (Jakarta Transactions) ke through: ek transaction manager (Narayana, Atomikos jaise) coordinator banta hai, aur `XAResource` participants.
- **Postgres**: `PREPARE TRANSACTION 'tx-42'` aur baad mein `COMMIT PREPARED 'tx-42'`. Default mein band hai (`max_prepared_transactions = 0`), aur docs khud warn karti hain ki bhoole hue prepared transactions locks pakde rakhte hain aur vacuum rokte hain.
- **MySQL**: `XA START`, `XA END`, `XA PREPARE`, `XA COMMIT`.
- **Distributed databases ke andar** 2PC bahut zinda hai: Spanner, CockroachDB, YugabyteDB, TiDB multi-shard transactions ke liye 2PC jaisa protocol chalate hain. Fark: unke coordinator aur participants khud **Raft / Paxos groups** hain ([hld-15](#/topic/hld-15)), toh coordinator "crash" ka matlab hai ek replica gaya, group ka naya leader decision ke saath aage badhta hai. Blocking problem practically gayab.
- **Kafka transactions** bhi andar ek transaction coordinator aur two-phase style commit markers use karte hain (read-process-write exactly-once ke liye, [hld-18](#/topic/hld-18)).

### Microservices mein 2PC kyun avoid karte hain

1. **Blocking aur locks**: participants ke locks network round trips + slowest participant tak pakde rehte hain. Throughput girta hai, coordinator crash pe sab atakta hai.
2. **Availability multiply hoti hai**: transaction tabhi chalega jab saare participants up hon. Chaar services, har ek 99.9% available: saath mein ~99.6%.
3. **Support nahi hai**: Stripe / Razorpay ki API, courier partner, email provider, ya NoSQL stores (MongoDB, DynamoDB, Cassandra, Redis) XA participant nahi bante. HTTP REST pe "prepare" ka koi standard nahi.
4. **Coupling**: saari services ek transaction manager se bandh gayi; service autonomy (alag deploy, alag tech) ka point khatam.
5. **Long-running flows**: "hotel 2 din ke liye hold karo jab tak visa approve ho" mein locks din bhar nahi pakad sakte.

Rule of thumb: **2PC ek trusted boundary ke andar** (ek DB cluster, ek team ke kuch resources, distributed SQL ka engine) theek hai. **Services ke beech, especially bahar ki APIs ke saath, saga.**

## Three-phase commit (3PC), briefly

3PC (Dale Skeen, 1981) 2PC ki blocking problem solve karne ki koshish hai. Prepare aur commit ke beech ek extra **pre-commit** phase: coordinator pehle sabko batata hai "sabne YES bola, commit hone wala hai", phir commit. Idea: agar koi participant pre-commit state mein hai, toh baaki participants coordinator ke bina bhi jaan sakte hain ki faisla commit tha, aur timeout pe aage badh sakte hain.

Problem: yeh tabhi safe hai jab network **bounded delays** de aur **partitions na hon**. Partition mein ek side commit aur doosri abort kar sakti hai, jo 2PC se bhi bura hai (inconsistency). Real systems 3PC almost use nahi karte. Blocking ka asli practical fix wahi hai jo upar dekha: **coordinator ko consensus se replicate karo** (Spanner style). Interview mein itna bolna kaafi hai.

## Saga

**Saga** ka idea 1987 ke ek paper (Hector Garcia-Molina aur Kenneth Salem) se aaya, originally ek hi database ke andar lambi transactions ke liye. Microservices ne ise dobara famous kiya.

> Ek lambi business transaction ko **local transactions ki sequence** `T1, T2, ..., Tn` mein todo. Har `Ti` apni service ke DB mein normal ACID transaction hai aur turant commit hota hai. Agar `Tk` fail ho, toh pehle ho chuke steps ke **compensating transactions** `C(k-1), ..., C2, C1` **ulte order** mein chalao.

```mermaid
flowchart LR
    T1["T1: create order"] --> T2["T2: reserve stock"]
    T2 --> T3["T3: charge payment"]
    T3 -->|fails| C2["C2: release stock"]
    C2 --> C1["C1: cancel order"]
```

Har step ka effect turant commit hota hai aur **doosron ko dikhta hai**. Koi global lock nahi, koi coordinator ka wait nahi. Isliye saga highly available aur scalable hai. Keemat: **isolation nahi hai** (neeche), aur compensations likhni padti hain.

### Compensation ≠ rollback

Yeh sabse important concept hai. Database rollback "jaise kuch hua hi nahi". Compensation ek **naya business action** hai jo pichhle action ke effect ko **semantically** cancel karta hai. History mein dono rehte hain.

| Action | Compensation | Note |
|---|---|---|
| Order create (PENDING) | Order status = CANCELLED | Row delete nahi; audit ke liye record rehta hai |
| Stock reserve | Reservation release | Stock "wapas" jud jaata hai |
| Payment charge | **Refund** | Refund naya transaction hai; bank statement pe dono dikhte hain; kuch din lag sakte hain |
| Card pe authorization hold | Void the hold | Capture se pehle void sasta aur clean hai: isliye checkout mein pehle authorize, last mein capture |
| Loyalty points add | Points deduct | User ne tab tak points kharch kar diye toh? Business rule chahiye |
| Confirmation email bheja | "Sorry, order cancel hua" email | Bheja hua email wapas nahi aata. Isliye aise actions saga ke **end** mein rakho |

Compensation ke rules:

- **Idempotent** honi chahiye ([hld-17](#/topic/hld-17)): orchestrator crash ke baad dobara chala sakta hai. "Refund order o3" do baar chale toh ek hi refund.
- **Fail nahi honi chahiye (eventually)**: retry karte raho. Agar business-wise impossible ho gaya (refund ka account band), toh human / ops queue mein daalo. Compensation ka fail hona = data permanently inconsistent.
- **Commutative-ish**: compensation kabhi original action se **pehle** pahunch sakta hai (message reorder / timeout ke baad). "Release reservation r9" aaya aur reservation abhi bana nahi, toh ek tombstone record karo taaki baad mein aaya reserve ignore ho.

### Step types: compensatable, pivot, retriable

Chris Richardson (microservices.io, "Microservices Patterns" book) saga steps ko teen type mein baantte hain. Yeh design ko bahut clean banata hai:

1. **Compensatable transactions**: jinhe undo kar sakte hain (create order, reserve stock, authorize payment). Yeh pehle aate hain.
2. **Pivot transaction**: "point of no return". Yeh succeed hua toh saga **aage hi badhega**, compensation nahi hoga. Fail hua toh peeche compensate. Jaise payment capture, ya "seat confirm with airline".
3. **Retriable transactions**: pivot ke baad wale steps jo **fail nahi hone chahiye**, bas retry karte raho jab tak ho na jaayein (send confirmation email, update search index, award loyalty points). Inki compensation ki zaroorat nahi.

```text
[compensatable] → [compensatable] → [PIVOT] → [retriable] → [retriable]
   create order      reserve stock    capture     notify user   update analytics
```

Design tip: jo steps fail ho sakte hain aur jinka undo mehenga hai (bahar ka paisa), unhe pivot ke paas rakho; jo "kabhi bhi ho jaayega" type hain, pivot ke baad.

## Choreography vs orchestration

Saga ke steps ko chalaata kaun hai? Do styles.

### Choreography: koi boss nahi, events se naach

Har service apna local kaam karke ek **event publish** karti hai (Kafka / RabbitMQ, [hld-18](#/topic/hld-18)). Agli service us event ko sunke apna kaam karti hai. Failure pe failure event, aur pichhli services compensate karti hain.

```mermaid
sequenceDiagram
    participant O as Order
    participant I as Inventory
    participant P as Payment
    O->>I: OrderCreated
    I->>P: StockReserved
    P-->>I: PaymentFailed
    P-->>O: PaymentFailed
    Note over I: release stock
    Note over O: cancel order
```

- Fayde: simple shuruaat, loose coupling, koi central single point, naye listeners aasaani se judte hain.
- Nuksaan: **poora flow kisi ek jagah likha nahi hai**. "Order ka saga kahan atka hai?" debug karna mushkil. Cyclic dependencies (Order Inventory ke events sunta hai, Inventory Order ke). Steps badhein toh event spaghetti. Business flow change karna = kai services mein change.
- Achha kab: 2–4 steps, simple linear flow, alag teams jo apne reactions khud own karti hain.

### Orchestration: ek conductor

Ek **orchestrator** (alag service ya Order Service ke andar ek component) saga ka state machine chalaata hai: "ab Inventory ko reserve command bhejo, reply aaya, ab Payment ko charge command..." Failure pe wahi compensations ulte order mein chalaata hai. Saga state (kaunsa step hua) apne DB mein persist karta hai, taaki crash ke baad resume kar sake.

```mermaid
sequenceDiagram
    participant S as Saga orchestrator
    participant I as Inventory
    participant P as Payment
    S->>I: ReserveStock
    I-->>S: Reserved
    S->>P: ChargePayment
    P-->>S: Failed
    S->>I: ReleaseStock
    I-->>S: Released
    Note over S: mark order CANCELLED
```

- Fayde: poora flow **ek jagah** code mein; status, timeouts, retries, monitoring centralized; services simple (sirf commands ka jawab dena); complex branching aasaan.
- Nuksaan: orchestrator mein business logic jama hone ka risk ("god service"), ek aur component chalana.
- Achha kab: 4+ steps, branching, timeouts, human steps, ya jab business ko "order kis step pe hai" dashboard chahiye. **Interview mein default yahi bolo.**

### Orchestration engines

Orchestrator khud likhna (state table + retries + timers + crash recovery) asaan nahi. Isliye workflow engines:

| Engine | Style | Note |
|---|---|---|
| **Temporal** | "Durable execution": workflow normal code (Java, Go, TypeScript, Python...) mein likho; engine har step ki history persist karke crash ke baad replay se resume karta hai | Uber ke **Cadence** ka fork (2019). Java SDK mein saga compensations ke liye helper bhi hai |
| **Camunda** | BPMN diagrams se workflows; Camunda 8 ka engine Zeebe | Business-readable diagrams, human tasks |
| **AWS Step Functions** | JSON / visual state machine, AWS services ke saath | Managed, serverless |
| **Netflix Conductor** (ab open-source community / Orkes) | JSON workflow definitions | Microservice orchestration |
| Eventuate Tram Sagas, Axon | Java libraries | Spring ke saath |

Temporal-style workflow kuch aisa dikhta hai (library classpath pe nahi, isliye `nocheck`):

```java nocheck
public class OrderWorkflowImpl implements OrderWorkflow {
    private final Activities acts = Workflow.newActivityStub(Activities.class, options);

    @Override
    public void placeOrder(Order order) {
        Saga saga = new Saga(new Saga.Options.Builder().build());
        try {
            acts.reserveStock(order);                         // retried by the engine on failure
            saga.addCompensation(acts::releaseStock, order);
            acts.authorizePayment(order);
            saga.addCompensation(acts::voidAuthorization, order);
            acts.capturePayment(order);                       // pivot
            acts.sendConfirmation(order);                     // retriable
        } catch (ActivityFailure e) {
            saga.compensate();                                // runs compensations in reverse order
            throw e;
        }
    }
}
```

Engine ka asli fayda: process crash ho, ghante baad resume ho, toh bhi workflow wahi se continue, timers durable, retries configurable. Yeh sab hand-rolled orchestrator mein bugs ka khazana hai.

| | Choreography | Orchestration |
|---|---|---|
| Flow kahan defined | Services ke event handlers mein bikhra | Ek orchestrator / workflow definition |
| Coupling | Services events pe coupled | Services orchestrator ke commands pe |
| Visibility / debugging | Mushkil (distributed tracing chahiye) | Aasaan (saga state table) |
| Naya step jodna | Kai services change | Orchestrator change |
| Cyclic dependencies risk | Haan | Kam |
| Single point | Nahi | Orchestrator (HA chahiye) |
| Best for | Chhote, simple flows | Complex, long-running, business-critical flows |

## Worked example: e-commerce order saga

Ab poora design. Flipkart / Amazon jaisa checkout ([hld-d23](#/topic/hld-d23)):

| # | Step | Service | Type | Compensation |
|---|---|---|---|---|
| 1 | Order create, status `PENDING` | Order | Compensatable | Status `CANCELLED` |
| 2 | Stock reserve (15 min hold) | Inventory | Compensatable | Release reservation |
| 3 | Payment **authorize** (hold on card / UPI mandate) | Payment | Compensatable | Void authorization |
| 4 | Courier slot book | Shipping | Compensatable | Cancel booking |
| 5 | Payment **capture** | Payment | **Pivot** | (none; ab sirf aage) |
| 6 | Order `CONFIRMED`, stock reservation → committed sale | Order, Inventory | Retriable | — |
| 7 | Email / SMS / push, analytics, loyalty points | Notification etc. | Retriable | — |

Failure kahan hua, toh kya:

| Fail at | Compensate (reverse order) | User ko kya dikhega |
|---|---|---|
| 2 (out of stock) | 1: cancel order | "Item out of stock" |
| 3 (card declined) | 2: release stock, 1: cancel | "Payment failed, try another method" |
| 4 (no courier) | 3: void auth, 2: release, 1: cancel | "Delivery not available for your pincode" |
| 5 (capture fails / timeout) | Pehle **retry / status check** (timeout ka matlab "pata nahi"); pakka fail toh 4, 3, 2, 1 | "Payment failed" ya "processing" |
| 6, 7 | Kuch nahi, retry until success | Order confirmed (email thodi der se) |

Kuch design decisions jo interview mein point dilaate hain:

- **Authorize phir capture**: paise ka actual movement pivot pe, sabse last mein. Void sasta hai, refund mehenga aur slow.
- **Reservation with TTL**: stock hold 15 minute. Orchestrator mar bhi jaaye toh stock hamesha ke liye atka nahi rahega.
- **Order status user ko dikhao**: `PENDING` → `CONFIRMED` / `CANCELLED`. Saga ke beech ka state chhupana nahi, accept karna hai (semantic lock, neeche).
- **Timeouts per step**: payment ka reply 30 s mein nahi aaya toh "unknown" state; status API se poochho, blind retry nahi (idempotency key ke saath hi retry).

### Java demo: orchestrated saga with reverse compensation

Neeche ek chhota orchestrator hai jo steps chalaata hai aur failure pe **ho chuke steps ko stack se pop karke** (yaani ulte order mein) compensate karta hai. Compensation fail ho toh retry (isliye idempotent honi chahiye). Teen orders: o1 success, o2 payment decline, o3 courier fail jisme refund pehle do baar timeout hota hai.

```java run
import java.util.*;

// One saga step = a local transaction in some service + the compensation that semantically undoes it.
record Step(String name, Runnable action, Runnable compensation) {}

class StepFailed extends RuntimeException {
    StepFailed(String msg) { super(msg); }
}

// Orchestrator: runs steps in order; on failure runs the compensations of the
// completed steps in REVERSE order. Compensations are retried until they succeed,
// so they must be idempotent. The log stands in for the saga state table.
class SagaOrchestrator {
    final List<String> log = new ArrayList<>();
    private static final int MAX_COMPENSATION_ATTEMPTS = 5;

    boolean execute(String sagaId, List<Step> steps) {
        Deque<Step> done = new ArrayDeque<>();
        for (Step s : steps) {
            try {
                s.action().run();
                done.push(s);                          // stack: last done = first undone
                log.add(sagaId + " done " + s.name());
            } catch (StepFailed e) {
                log.add(sagaId + " FAILED " + s.name() + " (" + e.getMessage() + ")");
                compensate(sagaId, done);
                return false;
            }
        }
        log.add(sagaId + " COMPLETED");
        return true;
    }

    private void compensate(String sagaId, Deque<Step> done) {
        while (!done.isEmpty()) {
            Step s = done.pop();
            for (int attempt = 1; ; attempt++) {
                try {
                    s.compensation().run();
                    log.add(sagaId + " compensated " + s.name() + (attempt > 1 ? " (attempt " + attempt + ")" : ""));
                    break;
                } catch (StepFailed e) {
                    if (attempt == MAX_COMPENSATION_ATTEMPTS) {
                        log.add(sagaId + " STUCK on " + s.name() + ", needs a human");
                        return;
                    }
                }
            }
        }
        log.add(sagaId + " ROLLED BACK");
    }
}

// Fake services with just enough state to see the effects.
class Shop {
    final Map<String, String> orders = new TreeMap<>();
    int stock = 5;
    int walletRupees = 1_000;
    boolean paymentDown = false;
    boolean courierDown = false;
    int refundFailuresLeft = 0;

    List<Step> placeOrder(String orderId, int qty, int amount) {
        return List.of(
            new Step("createOrder",
                () -> orders.put(orderId, "PENDING"),
                () -> orders.put(orderId, "CANCELLED")),
            new Step("reserveStock",
                () -> { if (stock < qty) throw new StepFailed("out of stock"); stock -= qty; },
                () -> stock += qty),
            new Step("chargePayment",
                () -> { if (paymentDown) throw new StepFailed("card declined"); walletRupees -= amount; },
                () -> {
                    if (refundFailuresLeft > 0) { refundFailuresLeft--; throw new StepFailed("bank timeout"); }
                    walletRupees += amount;
                }),
            new Step("bookCourier",
                () -> { if (courierDown) throw new StepFailed("no courier slot"); orders.put(orderId, "CONFIRMED"); },
                () -> {})
        );
    }

    String state() {
        return "orders=" + orders + " stock=" + stock + " wallet=" + walletRupees;
    }
}

class Main {
    public static void main(String[] args) {
        Shop shop = new Shop();
        SagaOrchestrator saga = new SagaOrchestrator();

        saga.execute("o1", shop.placeOrder("o1", 2, 400));

        shop.paymentDown = true;
        saga.execute("o2", shop.placeOrder("o2", 1, 200));
        shop.paymentDown = false;

        shop.courierDown = true;
        shop.refundFailuresLeft = 2;                   // the refund call times out twice
        saga.execute("o3", shop.placeOrder("o3", 1, 300));

        saga.log.forEach(System.out::println);
        System.out.println(shop.state());
    }
}
```

```output
o1 done createOrder
o1 done reserveStock
o1 done chargePayment
o1 done bookCourier
o1 COMPLETED
o2 done createOrder
o2 done reserveStock
o2 FAILED chargePayment (card declined)
o2 compensated reserveStock
o2 compensated createOrder
o2 ROLLED BACK
o3 done createOrder
o3 done reserveStock
o3 done chargePayment
o3 FAILED bookCourier (no courier slot)
o3 compensated chargePayment (attempt 3)
o3 compensated reserveStock
o3 compensated createOrder
o3 ROLLED BACK
orders={o1=CONFIRMED, o2=CANCELLED, o3=CANCELLED} stock=3 wallet=600
```

Final state check karo: sirf o1 ka asar bacha (stock 5 − 2 = 3, wallet 1000 − 400 = 600). o2 aur o3 ke beech ke effects compensate ho gaye, aur o3 mein refund do baar fail hone ke baad bhi retry se ho gaya. Demo simple rakhne ke liye charge ek hi step hai; real design mein upar wali table ki tarah authorize → courier → capture rakhte, taaki courier fail pe refund ki jagah sasta void ho. Production orchestrator mein saga ka state (`o3: step 3 done, compensating`) DB mein hota, taaki orchestrator crash ke baad resume kar sake.

## Saga ki sabse badi kamzori: isolation nahi hai

Saga **ACD** deta hai, **I** nahi. Har local transaction turant commit hota hai, toh doosri transactions saga ke **beech ke states** dekh sakti hain aur un pe action le sakti hain. Anomalies:

- **Lost update**: saga A ne order create kiya, saga B (cancel request) ne use cancel kiya, phir saga A ne use `CONFIRMED` kar diya. Cancel kho gaya.
- **Dirty read**: saga ne user ka credit limit ₹10,000 se ₹2,000 kar diya (step 2), doosri request ne ₹2,000 dekh ke naya order reject kiya, phir saga fail hui aur limit wapas ₹10,000. Doosri request ne aise data pe faisla liya jo "kabhi tha hi nahi".
- **Non-repeatable / fuzzy read**: saga ke do steps ek hi data padhte hain aur beech mein kisi aur ne badal diya.

### Countermeasures

Richardson ki book (aur usse pehle ke multidatabase research) yeh tareeke list karti hai. Interview mein 2–3 naam aur example kaafi:

| Countermeasure | Idea | Example |
|---|---|---|
| **Semantic lock** | Compensatable step record pe ek "pending" flag lagata hai jo batata hai "yeh abhi saga ke beech mein hai". Doosre us flag ko dekh ke wait / reject / alag behave karte hain. Saga khatam pe flag hatta hai | Order `PENDING` / `APPROVAL_PENDING`: cancel request aaye toh "abhi process ho raha hai, thodi der baad" ya cancel ko queue karo |
| **Commutative updates** | Operations aise banao ki kisi bhi order mein apply hon, result same | Account pe `debit(100)` / `credit(100)` (absolute `balance = 400` set nahi) |
| **Pessimistic view** | Steps ka order aisa rakho ki dirty read ka nuksaan kam ho | Credit limit **badhane** wala step (jo risky hai) retriable / last mein; ghatane wala pehle |
| **Reread value** | Update se pehle record dobara padho, badla hai toh saga abort / restart (optimistic locking) | `UPDATE ... WHERE version = 7` ([spring-10](#/topic/spring-10)) |
| **Version file** | Record pe aaye operations ka log rakho taaki out-of-order aaye operations sahi order mein lage | Cancel pehle aaya, create baad mein: log dekh ke create ko "already cancelled" maano |
| **By value** | Risk ke hisaab se mechanism chuno: high-value / risky requests distributed transaction ya manual review se, baaki saga se | ₹5 lakh ka order extra checks ke saath |

::: warn
Saga ka matlab "eventual consistency ke saath jeena" hai, aur yeh **UI aur business** ko bhi pata hona chahiye. User ko "Order placed" ki jagah "Order received, confirming..." dikhao jab tak pivot na ho jaaye. Product managers ke saath tay karo ki beech ke states (`PENDING`, `PAYMENT_PROCESSING`) mein user kya kar sakta hai: cancel? edit? Yeh technical se zyada product decision hai.
:::

## Saga ko reliable banana

Saga ka har hissa fail ho sakta hai. Production-grade saga ke liye yeh checklist:

1. **Local write + message atomic hona chahiye.** Inventory ne stock reserve kiya (DB commit) aur `StockReserved` event publish karne se pehle crash. Saga atak gaya. Ya ulta: event chala gaya, DB commit fail. Yeh fir se dual write hai. Fix: **transactional outbox**: event ko usi DB transaction mein `outbox` table mein likho, aur ek relay (poller ya CDC jaise Debezium) use Kafka mein bheje. Deep dive [hld-19](#/topic/hld-19) mein.
2. **Har handler idempotent**: messages at-least-once aate hain (Kafka, SQS), toh "ReserveStock(order o3)" do baar aa sakta hai. Processed message ids ya business key (order id) pe dedup ([hld-17](#/topic/hld-17)).
3. **Saga state persist karo**: orchestrator ka state (`saga_id, current_step, status, payload`) DB mein, har transition pe update. Crash ke baad recovery job pending sagas uthata hai.
4. **Timeouts aur retries with backoff**: har step pe timeout; retry exponential backoff + jitter ke saath ([hld-21](#/topic/hld-21)). Timeout ka matlab "fail" nahi, "pata nahi" hai: status check API se confirm karo.
5. **Compensation bhi fail ho sakti hai**: retry karte raho; N attempts ke baad dead-letter / ops dashboard pe, alert ke saath. "Stuck sagas" ka metric rakho.
6. **Ordering per entity**: same order ke events ek hi Kafka partition (key = order id), taaki `OrderCancelled` `OrderCreated` se pehle process na ho ([spring-15](#/topic/spring-15)).
7. **Observability**: har message mein saga id / correlation id, distributed tracing ([hld-22](#/topic/hld-22)), aur saga status dashboard.

## Kab kya chunein

| Situation | Choice |
|---|---|
| Saara data ek service / ek DB mein aa sakta hai | **Local ACID transaction.** Distributed transaction se bacho |
| Ek distributed SQL DB (Spanner, CockroachDB, YugabyteDB) ke andar multi-shard write | DB ka built-in transaction (andar 2PC + consensus). Tumhe kuch nahi karna |
| Ek team ke andar do resources (DB + JMS queue) jo XA support karte hain, low throughput | 2PC / XA chal sakta hai, par outbox aksar simple hai |
| Microservices, alag DBs, bahar ki APIs (payment gateway, courier) | **Saga** |
| 2–3 steps, simple linear flow | Saga with **choreography** |
| Complex flow, branching, timeouts, human steps, visibility chahiye | Saga with **orchestration** (Temporal / Camunda / Step Functions / own state machine) |
| Ek service ka DB update + event publish | **Outbox** (yeh saga ka building block hai) |

## Interview angle

"Order place karte waqt payment ho gaya aur inventory fail ho gayi toh?" Yeh sawaal har e-commerce, booking, payment, food delivery design mein aata hai ([hld-d10](#/topic/hld-d10), [hld-d14](#/topic/hld-d14), [hld-d23](#/topic/hld-d23), [hld-d25](#/topic/hld-d25)). Structured jawab:

1. **Problem naam se**: "Yeh distributed transaction hai across Order, Inventory, Payment. Har service ka apna DB hai, toh local transaction kaam nahi karega."
2. **2PC kyun nahi**: "2PC blocking hai, coordinator crash pe locks atakte hain, availability saare participants ki multiply hoti hai, aur payment gateway XA participant nahi hai."
3. **Saga, orchestrated**: steps + compensations ki table banao. "Order PENDING → reserve stock (TTL) → authorize payment → capture (pivot) → confirm + notify (retriable)."
4. **Reliability**: outbox for events, idempotent handlers, persisted saga state, timeouts with status check, compensation retries + DLQ.
5. **Isolation**: "Saga mein isolation nahi hai, toh order `PENDING` semantic lock hai; UI 'confirming' dikhayega; inventory commutative reserve / release."

Common follow-ups:

- **"Compensation fail ho jaaye toh?"** → "Compensations idempotent aur retriable hain, exponential backoff ke saath. N attempts ke baad stuck-saga queue mein jaata hai, alert aur ops runbook. Business-level reconciliation job roz chalti hai jo payment gateway ke records aur orders match karti hai."
- **"Payment ka timeout aaya, paisa kata ya nahi pata nahi?"** → "Idempotency key ke saath hi payment call; timeout pe gateway ka status API poochhenge ya same key se retry, toh double charge nahi. Webhook bhi aata hai, woh bhi idempotent process."
- **"Choreography ya orchestration?"** → "Is flow mein 5+ steps aur timeouts hain, toh orchestration (Temporal ya apna state machine); notifications jaise side effects choreography se events pe."
- **"Saga aur 2PC ka main fark ek line mein?"** → "2PC atomic aur isolated hai par blocking; saga available aur scalable hai par isolation nahi deta aur compensations likhni padti hain."

::: interview
Senior signal: compensations ko "rollback" mat bolo, aur unke **business meaning** pe baat karo. "Refund rollback nahi hai: bank statement pe dono entries dikhengi aur refund mein 5–7 din lag sakte hain. Isliye main authorize-then-capture use karunga, taaki zyada tar failures sirf void se compensate hon, aur paisa sirf pivot pe move ho." Yeh dikhata hai ki tum system ke saath business ka asar bhi soch rahe ho.
:::

## Quick recap

- Microservices mein har service ka apna DB: `@Transactional` sirf local hai. Multiple services mein likhna = **dual write problem**, beech ka crash inconsistent state chhodta hai.
- Pehle poochho: kya boundary redesign karke local transaction se kaam chal sakta hai?
- **2PC**: phase 1 PREPARE (participants kaam karke durable "YES" vote, locks hold, ab abort nahi kar sakte), phase 2 coordinator decision log karke COMMIT / ABORT bhejta hai.
- 2PC **blocking** hai: YES ke baad coordinator crash = participants in-doubt, locks ke saath atke. Presumed abort: log mein decision nahi toh abort safe.
- XA / JTA standard; Postgres `PREPARE TRANSACTION`, MySQL XA. Distributed SQL (Spanner, CockroachDB) andar 2PC + consensus-replicated coordinator. Microservices + bahar ki APIs mein 2PC avoid.
- **3PC**: extra pre-commit phase; partitions mein unsafe, practically use nahi hota.
- **Saga** (1987): local transactions ki sequence; failure pe **compensations ulte order** mein. Compensation = semantic undo (refund, cancel), rollback nahi; idempotent aur eventually succeed honi chahiye.
- Step types: **compensatable** → **pivot** (point of no return) → **retriable**. Authorize pehle, capture pivot pe.
- **Choreography** (events, no boss; chhote flows) vs **orchestration** (central state machine; complex flows, interview default). Engines: Temporal (Cadence fork), Camunda, Step Functions.
- Saga = ACD, **no isolation**: lost updates, dirty reads. Countermeasures: **semantic lock** (`PENDING`), commutative updates, pessimistic view, reread value, version file, by value.
- Reliability: **outbox** ([hld-19](#/topic/hld-19)), idempotent handlers, persisted saga state, timeouts + status check, compensation retries + DLQ, per-entity ordering, tracing.

::: card
@q Microservices mein ek local @Transactional kaafi kyun nahi hai?
@a @Transactional sirf us service ke apne DB ki transaction hai. Doosri services ke DB (HTTP / message se) ya bahar ki APIs (payment gateway) us rollback mein shamil nahi. Toh stock reserve ho gaya, payment fail hua aur order rollback, par stock atka reh gaya. Yeh dual write problem hai: bina common transaction ke kai systems mein likhna.
:::

::: card
@q 2PC ke dono phases explain karo.
@a Phase 1 (prepare): coordinator sabko PREPARE bhejta hai; har participant kaam karke, locks le ke, sab durable log mein likh ke YES ya NO vote deta hai. YES ke baad woh khud abort nahi kar sakta. Phase 2 (commit): saare YES toh coordinator COMMIT decision apne log mein durable likhta hai, phir sabko bhejta hai; ek bhi NO / timeout toh ABORT. Participants apply karke locks chhodte aur ACK karte hain.
:::

::: card
@q 2PC ko blocking protocol kyun kehte hain?
@a Agar sab participants ne YES vote diya aur coordinator decision bhejne se pehle crash ho gaya, toh participants in-doubt hain: khud commit nahi kar sakte (shayad kisi ne NO bola), khud abort nahi kar sakte (shayad COMMIT log ho chuka). Woh locks pakde coordinator ke wapas aane tak wait karte hain, aur un rows pe doosri transactions bhi atak jaati hain.
:::

::: card
@q Coordinator recovery pe "presumed abort" kya hai?
@a Coordinator decision bhejne se pehle use durable log mein likhta hai. Recovery pe agar kisi transaction ka decision log mein nahi hai, toh matlab COMMIT kabhi kisi ko bheja nahi gaya, isliye abort karna safe hai. Agar COMMIT logged hai toh decision dobara sab participants ko bhejo, jab tak sab ACK na karein.
:::

::: card
@q Microservices mein 2PC / XA kyun avoid karte hain?
@a Blocking aur lambe locks (throughput girta hai), availability saare participants ki multiply hoti hai, coordinator crash pe sab atakta hai, payment gateways / REST APIs / zyada tar NoSQL stores XA participant nahi bante, services ek transaction manager se coupled ho jaati hain, aur long-running flows mein locks ghanton nahi pakad sakte. 2PC ek trusted boundary (DB engine, distributed SQL) ke andar theek hai.
:::

::: card
@q Spanner / CockroachDB 2PC use karte hue bhi blocking problem se kaise bachte hain?
@a Unke coordinator aur participants single machines nahi, Raft / Paxos groups hain. Coordinator ka ek replica crash hua toh group naya leader chunta hai jiske paas replicated log mein decision hai, aur woh aage badhta hai. Toh 2PC ki atomicity milti hai bina "ek machine gayi toh sab atka" wali blocking ke.
:::

::: card
@q 3PC kya hai aur use kyun nahi karte?
@a 2PC mein prepare aur commit ke beech ek pre-commit phase jodta hai, taaki participants coordinator ke bina bhi timeout pe faisla le sakein. Lekin yeh tabhi safe hai jab network delays bounded hon aur partitions na hon; partition mein ek side commit aur doosri abort kar sakti hai. Isliye practically nahi chalta; blocking ka real fix coordinator ko consensus se replicate karna hai.
:::

::: card
@q Saga pattern kya hai?
@a Lambi distributed business transaction ko local ACID transactions ki sequence T1..Tn mein todo, har ek apni service mein turant commit. Agar Tk fail ho toh pehle ho chuke steps ke compensating transactions ulte order mein chalao (C(k-1)..C1). Global locks nahi, isliye available aur scalable; par isolation nahi hai aur compensations likhni padti hain.
:::

::: card
@q Compensation aur rollback mein kya fark hai?
@a Rollback DB level pe "jaise kuch hua hi nahi". Compensation ek naya business action hai jo pichhle ka effect semantically cancel karta hai, aur history mein dono rehte hain: payment ka refund (statement pe dono entries, din lag sakte hain), order ko CANCELLED karna (delete nahi), sorry email (bheja email wapas nahi aata). Compensations idempotent aur eventually-succeed honi chahiye.
:::

::: card
@q Saga mein compensatable, pivot aur retriable steps kya hain?
@a Compensatable: undo ho sakte hain (create order, reserve stock, authorize payment); pehle aate hain. Pivot: point of no return; succeed hua toh saga sirf aage badhega (payment capture). Retriable: pivot ke baad wale steps jo fail nahi hone chahiye, bas retry until success (confirmation email, analytics, loyalty points), inki compensation nahi.
:::

::: card
@q Choreography aur orchestration saga mein kya fark hai?
@a Choreography: koi central controller nahi; har service local kaam karke event publish karti hai aur agli service sunke react karti hai. Simple flows ke liye achha, par flow bikhra hua, debugging mushkil, cyclic dependencies. Orchestration: ek orchestrator saga ka state machine chalaata hai, commands bhejta hai, state persist karta hai aur failure pe compensations chalaata hai. Complex flows ke liye better visibility aur control.
:::

::: card
@q Temporal jaisa workflow engine saga mein kya help karta hai?
@a Durable execution: workflow normal code mein likhte ho, engine har step ki history persist karta hai, aur process crash ke baad replay se wahi se resume karta hai. Retries, timeouts, durable timers aur compensation helpers built-in. Hand-rolled orchestrator mein yeh sab (state table, recovery job, timers) khud banana padta, jo bugs ka source hai. Camunda (BPMN) aur AWS Step Functions alternatives hain.
:::

::: card
@q Saga mein isolation kyun nahi hoti aur kya anomalies aati hain?
@a Har local transaction turant commit hota hai, toh doosri requests saga ke beech ke states dekh sakti hain. Anomalies: lost update (cancel ke baad saga ne order CONFIRMED kar diya), dirty read (temporary ghataya hua credit limit dekh ke order reject, phir saga ne limit wapas badha di), fuzzy read (saga ke do steps ke beech data badal gaya). Saga ACD deta hai, I nahi.
:::

::: card
@q Semantic lock countermeasure kya hai?
@a Saga ka compensatable step record pe ek application-level flag lagata hai, jaise order status PENDING ya APPROVAL_PENDING, jo batata hai ki record abhi saga ke beech mein hai. Doosri requests is flag ko dekh ke wait, reject ya alag behave karti hain (cancel ko queue karo), aur saga complete / compensate hone pe flag hatta hai. Yeh DB lock nahi, business-level lock hai.
:::

::: card
@q Saga ke countermeasures ke naam aur ek-ek line mein matlab?
@a Semantic lock (PENDING flag), commutative updates (debit / credit, absolute set nahi), pessimistic view (risky steps ka order aisa ki dirty read ka nuksaan kam), reread value (update se pehle version check, optimistic locking), version file (out-of-order operations ka log rakh ke sahi order mein lagao), by value (risk ke hisaab se mechanism chuno, high-value cases pe strong mechanism).
:::

::: card
@q Saga steps ko reliable kaise banaoge?
@a Local DB update aur event publish atomic: transactional outbox. Har handler idempotent (messages at-least-once aate hain). Orchestrator ka saga state DB mein persist, recovery job pending sagas resume kare. Har step pe timeout, backoff + jitter ke saath retry, timeout pe status check. Compensation retries, N attempts ke baad DLQ + alert. Per-order ordering (Kafka key = order id) aur correlation id ke saath tracing.
:::

::: card
@q E-commerce checkout saga ke steps aur compensations design karo.
@a 1. Order PENDING (comp: CANCELLED). 2. Stock reserve with TTL (comp: release). 3. Payment authorize (comp: void). 4. Courier slot (comp: cancel booking). 5. Payment capture = pivot. 6. Order CONFIRMED, stock committed (retriable). 7. Notifications, analytics, points (retriable). Paisa sirf pivot pe move hota hai, toh zyada failures sasta void se compensate hote hain, refund se nahi.
:::

::: card
@q Payment call timeout ho gaya, saga mein kya karoge?
@a Timeout ka matlab "fail" nahi, "pata nahi" hai. Blind retry nahi: payment call idempotency key ke saath hota hai, toh same key se retry safe hai, ya gateway ke status API se poochho. Webhook bhi idempotently process karo. Pakka fail confirm ho tabhi compensations chalao; tab tak order "payment processing" state mein.
:::

::: card
@q Kab 2PC, kab saga, kab dono nahi?
@a Dono nahi: agar data ek service / ek DB mein laaya ja sakta hai, local ACID (best). 2PC: ek trusted boundary ke andar, jaise distributed SQL ka engine ya same team ke XA-capable resources, low throughput. Saga: microservices with alag DBs aur bahar ki APIs, long-running flows; chhote flows choreography se, complex flows orchestration se. DB update + event ke liye outbox.
:::

::: quiz
@q Order Service ne `@Transactional` method mein Inventory aur Payment ko HTTP se call kiya. Payment fail hua aur exception aaya. Kya hoga?
@options
- Teeno services ka kaam automatically rollback
- Sirf Order DB rollback hoga; Inventory mein reserve hua stock waise hi rahega
- Spring XA se sab rollback kar dega
- Payment Service Inventory ko rollback kar degi
@answer 2
@explain @Transactional sirf local DB ki transaction hai. Doosri services ke DB mein jo commit ho gaya woh wapas nahi aata; isi ke liye saga (compensation) ya 2PC chahiye.
:::

::: quiz
@q 2PC mein sab participants ne YES vote diya, aur coordinator decision bhejne se pehle crash ho gaya. Participants kya karenge?
@options
- Turant commit kar denge kyunki sab ne YES bola
- Turant abort kar denge
- In-doubt state mein locks pakde wait karenge jab tak coordinator ka decision na mile
- Aapas mein majority vote se decide karenge
@answer 3
@explain Ek participant nahi jaanta ki baaki sab ne YES bola ya coordinator ne COMMIT log kiya, isliye khud decide karna unsafe hai. Yahi 2PC ki blocking problem hai.
:::

::: quiz
@q Coordinator recovery pe dekhta hai ki tx ka koi decision log mein nahi hai. Kya karna safe hai?
@options
- Commit, kyunki participants prepared hain
- Abort (presumed abort), kyunki commit decision kabhi kisi ko bheja hi nahi gaya
- Participants se dobara vote lo aur majority se decide karo
- Kuch mat karo, participants khud handle karenge
@answer 2
@explain Decision bhejne se pehle log hota hai. Log mein nahi hai toh COMMIT kisi participant tak nahi gaya, aur abort karna consistent hai.
:::

::: quiz
@q Saga mein compensation ke baare mein kaunsa statement sahi hai?
@options
- Compensation DB rollback hai, history se action mit jaata hai
- Compensation ek naya business action hai jo semantically undo karta hai; idempotent aur eventually-succeed hona chahiye
- Compensation sirf pehle step ke liye likhte hain
- Compensations original order mein chalti hain
@answer 2
@explain Refund, cancel status, sorry email: yeh naye actions hain jo history mein rehte hain. Compensations ulte order mein chalti hain aur retry ki wajah se idempotent honi chahiye.
:::

::: quiz
@q Saga ke steps: create order, reserve stock, charge payment. Payment fail hua. Compensations ka sahi order?
@options
- Cancel order, phir release stock
- Release stock, phir cancel order
- Sirf cancel order
- Payment refund, release stock, cancel order
@answer 2
@explain Sirf completed steps compensate hote hain, aur ulte order mein: pehle reserve stock ka undo, phir create order ka. Payment complete hi nahi hua, toh refund nahi.
:::

::: quiz
@q Checkout saga mein payment ko "authorize → (baaki steps) → capture" mein kyun todte hain?
@options
- Kyunki gateway ek baar mein capture support nahi karta
- Taaki paisa sirf pivot (capture) pe move ho; usse pehle ke failures sasta void se compensate hon, refund se nahi
- Taaki isolation mil jaaye
- Taaki 2PC use kar sakein
@answer 2
@explain Authorization hold ka void sasta aur turant hai; refund naya transaction hai, slow aur statement pe dikhta hai. Capture ko pivot banane se zyada tar failures sasta compensate hote hain.
:::

::: quiz
@q 6–8 steps, timeouts, branching aur ek "order kis step pe hai" dashboard chahiye. Kaunsa saga style best hai?
@options
- Choreography, kyunki koi central component nahi
- Orchestration (workflow engine ya own state machine)
- 2PC
- Koi saga nahi, sirf retries
@answer 2
@explain Complex flows mein orchestration ek jagah flow, state, timeouts aur visibility deta hai. Choreography itne steps pe event spaghetti aur debugging ki problem banti hai.
:::

::: quiz
@q Order saga chal raha hai (status PENDING) aur user cancel button dabata hai. Kaunsa countermeasure is situation ko handle karta hai?
@options
- Semantic lock: PENDING flag dekh ke cancel ko queue / reject karo ya saga ko signal do
- Last-write-wins
- 3PC
- Cache invalidation
@answer 1
@explain PENDING ek application-level lock hai jo batata hai ki record saga ke beech mein hai. Iske bina cancel aur saga ka CONFIRMED ek doosre ko overwrite karke lost update bana sakte hain.
:::

::: quiz
@q Inventory Service ne stock reserve karke DB commit kiya, aur `StockReserved` event publish karne se pehle crash ho gayi. Saga atak gaya. Sahi fix?
@options
- Event pehle publish karo, phir DB commit
- Transactional outbox: event ko usi DB transaction mein outbox table mein likho, relay baad mein publish kare
- 2PC between DB and Kafka har baar
- Retry ki zaroorat nahi, saga timeout pe khud theek hoga
@answer 2
@explain Yeh dual write problem hai. Outbox se state change aur event ek hi local transaction mein atomic ho jaate hain; relay at-least-once publish karta hai, aur consumers idempotent hote hain.
:::

::: quiz
@q Saga aur 2PC ka sabse sahi comparison kaunsa hai?
@options
- Dono isolation dete hain, saga fast hai
- 2PC atomic aur isolated par blocking aur kam available; saga available aur scalable par isolation nahi deta aur compensations chahiye
- Saga blocking hai, 2PC nahi
- 2PC sirf NoSQL mein kaam karta hai
@answer 2
@explain 2PC locks ke saath atomic commit deta hai, keemat blocking aur availability. Saga local commits se chalta hai, keemat isolation anomalies aur compensation logic.
:::
