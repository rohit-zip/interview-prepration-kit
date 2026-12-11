# Machine coding: Pub-Sub Queue

"In-memory Kafka banao" machine-coding ka ek favourite hai, kyunki isme har cheez ek saath test hoti hai: modelling (topic, message, consumer group, offset), patterns (Facade, Strategy, Observer jaisa push), aur sabse zyada **concurrency**: kai publishers ek saath likh rahe hain, kai consumers ek saath padh rahe hain, ek message group mein do baar nahi jaana chahiye, aur slow consumer ki wajah se memory nahi phatni chahiye.

Asli Kafka ek distributed log hai (partitions, replication, disk). Machine-coding mein wo sab nahi chahiye; chahiye ek saaf in-process model jo wahi **guarantees** de: per-topic ordering, har group ka apna offset, retry aur dead-letter, aur back-pressure. Distributed version ka design [hld-d22](#/topic/hld-d22) mein hai, aur concepts [hld-18](#/topic/hld-18) mein. Yahan hum [lld-04](#/topic/lld-04) ka process follow karke ek runnable solution banayenge jiska concurrency demo 2000 messages, 4 publishers aur 6 consumer threads ke saath har run mein same aggregates deta hai.

## Problem statement

> Hamari monolith ke modules ke beech events bhejne ke liye ek in-memory pub-sub system banao. Modules topics pe messages publish karte hain (`orders`, `payments`). Doosre modules consumer groups ke roop mein subscribe karte hain: `billing` group aur `analytics` group dono ko har order milna chahiye, par `billing` ke teen worker threads mein se ek order sirf ek worker ko jaaye. Kuch messages processing mein fail honge; unhe retry karo, aur baar-baar fail ho toh alag rakh do. Slow consumer ki wajah se memory unbounded nahi badhni chahiye.

### Must-haves

1. **Topics**: create, unique naam. Publish pe message ko topic ke andar ek offset mile (0, 1, 2, ...).
2. **Consumer groups**: har group ka apna independent offset. Har message har group ko milta hai; group ke andar exactly ek consumer ko.
3. **Pull mode**: `poll(topic, group, maxMessages)` → batch.
4. **Push mode**: `push(topic, group, handler, workers)`: broker ke worker threads handler call karein.
5. **Ordering**: ek topic ke messages har group ko publish order (offset order) mein milein. Ek worker wale group mein processing bhi isi order mein ho.
6. **Retries + dead-letter topic**: handler fail ho toh N attempts tak retry; phir message `<topic>.DLQ` pe, original offset, group, attempts aur error ke saath.
7. **Back-pressure**: topic ka bounded backlog. Slowest group bahut peeche ho toh publisher wait kare (ya timeout pe `false`).
8. **Thread safety**: kai publishers aur consumers concurrently. Koi message khoye nahi, group mein duplicate na ho.

### Good-to-haves

- Late subscriber `EARLIEST` ya `LATEST` se shuru kare.
- Lag per group (monitoring ke liye).
- Partitions with per-key ordering, ack/redelivery, retention by time, replay (seek).

### API shape

```text
broker.createTopic("orders", 32)                      // max backlog 32
broker.subscribe("orders", "ledger", EARLIEST)        // pull group
broker.publish("orders", "user-7", "order-42")        // -> Message(offset=..)
broker.poll("orders", "ledger", 10)                   // -> up to 10 messages
broker.push("orders", "billing", handler, new RetryPolicy(3), 3)   // 3 worker threads
broker.lag("orders", "ledger")                        // -> messages not yet taken
```

## Clarifying questions

- **Ek topic ke andar partitions chahiye?** Nahi, ek topic = ek ordered log. Partitions extension mein (aur wahi Kafka mein parallelism ka unit hai).
- **Group ke andar ordering?** Topic order mein messages diye jaate hain. Agar group ke 3 workers hain toh processing parallel hai, isliye processing order strict nahi. Strict order chahiye toh 1 worker (ya partitions + key, extension).
- **Delivery semantics?** Group ke andar har message ek baar claim hota hai. Process fail ho toh usi worker pe in-place retry, phir DLQ. Process crash (JVM band) in-memory system mein sab kuch le jaata hai, isliye ack/redelivery extension hai. Matlab in-process "har message exactly ek baar resolve hota hai (success ya DLQ)".
- **Retention?** Message tab tak rakhte hain jab tak saare current groups use le na lein. Sab ne le liya toh memory se hat jaata hai. Time-based retention aur replay extension. (Kafka ulta karta hai: time/size se retain, consumers ki parwaah nahi.)
- **Back-pressure kis pe?** Backlog = messages jo slowest group ne abhi tak nahi liye. Ye `maxBacklog` pe pahunche toh publisher ruke. Koi group subscribed nahi toh backlog 0 (koi sunne wala nahi, message turant drop, jaise Redis pub/sub).
- **New group kahan se shuru kare?** `EARLIEST` = jo abhi retained hai wahan se, `LATEST` = sirf naye messages. Push groups `LATEST` se.
- **Retry kab aur kitni baar?** `RetryPolicy(maxAttempts)`. Backoff real system mein exponential + jitter; demo mein turant (time-based sleep demo ko slow aur flaky banata).
- **DLQ ka kya?** Normal topic hai (`orders.DLQ`), bada backlog, koi bhi group (jaise `ops`) padh sakta hai.
- **Message format?** `key`, `payload` (String), `headers` map. Serialization out of scope.

::: tip
"Group ke andar strict order chahiye ya parallelism?" ye sawaal interviewer ko dikhata hai ki tum ordering aur throughput ka trade-off samajhte ho. Kafka ka jawab partitions hai: ek partition ek consumer ko, toh per-partition order + partitions ke across parallelism.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Message` | Value object (record) | topic, offset, key, payload, headers (immutable) |
| `Topic` | Entity / aggregate | Append-only log, har group ka next offset, backlog limit, lock + conditions, trim |
| `StartFrom` | Enum | `EARLIEST`, `LATEST` |
| `MessageHandler` | Functional interface | Consumer ka business logic |
| `RetryPolicy` | Value object (record) | `maxAttempts`, validated |
| `PushSubscription` | Entity | Ek group ke worker threads, retry + DLQ loop, stats, graceful drain |
| `Broker` | Facade | Topics ka registry, publish/poll/push/lag, DLQ naming, shutdown |
| `PubSubException` + subclasses | Exception | `TopicNotFoundException`, `UnknownGroupException` |

```mermaid
classDiagram
    class MessageHandler
    <<interface>> MessageHandler
    Broker "1" *-- "many" Topic
    Broker o-- PushSubscription
    Topic "1" *-- "many" Message
    PushSubscription --> Topic : polls
    PushSubscription --> MessageHandler
    PushSubscription --> RetryPolicy
    PushSubscription ..> Broker : publishes to DLQ
    Topic ..> StartFrom
```

Sabse important modelling decision: **consumer group ka state ek number hai** (next offset), aur wo `Topic` ke andar `Map<group, Long>` mein rehta hai. Messages har group ke liye copy nahi hote. Ek log, kai pointers. Yahi Kafka ka core idea hai, aur isi se "har group ko har message" aur "independent offsets" free mein mil jaate hain.

## Design decisions and patterns

### Log + pointers, queue per group nahi

Seedha tareeka: har group ki apni `BlockingQueue`, publish pe har queue mein copy. Chalega, par: (1) memory = messages × groups, (2) naya group purane messages nahi dekh sakta (replay impossible), (3) lag nikalna mushkil. Log + pointers mein message ek baar store hota hai, lag = `nextOffset - groupNext`, aur `EARLIEST` start ek pointer value hai. Trim: jab saare groups kisi offset se aage nikal gaye, tab tak ke messages hata do.

### Ek topic, ek lock, do conditions

`Topic` ek aggregate hai jiske invariants ek saath badalte hain: offset assign karna, log mein append, group pointer move karna, trim. Ye sab ek `ReentrantLock` ke andar ([mt-04](#/topic/mt-04)). Do `Condition`:

- `notEmpty`: consumers wait karte hain jab unke group ke liye kuch nahi; publish `signalAll` karta hai.
- `notFull`: publishers wait karte hain jab backlog full; trim `signalAll` karta hai.

Ye classic bounded buffer hai ([mt-14](#/topic/mt-14)), bas "buffer full" ki definition slowest group ke hisaab se hai. Alag topics alag locks, toh `orders` ka traffic `payments` ko nahi rokta.

### Facade: `Broker`

Modules sirf `Broker` jaante hain: `createTopic`, `publish`, `subscribe`, `poll`, `push`, `lag`. Topic lookup, DLQ topic ka naam aur creation, subscriptions ki list, shutdown sab andar ([lld-08](#/topic/lld-08)). Kal ye in-memory broker Kafka client se replace ho toh modules ka code wahi rehta hai, agar unhone `Broker` ke peeche interface rakha ho.

### Push mode = pull ke upar workers

Push aur pull do alag systems nahi hain. `PushSubscription` ke worker threads khud `topic.poll(...)` karte hain aur har message pe handler bulate hain. Consumer ke liye ye Observer jaisa dikhta hai ([lld-09](#/topic/lld-09)): "message aaye toh mujhe bulao". Fayde:

| | Pull | Push (humara) |
|---|---|---|
| Rate control | Consumer khud tay karta hai kab aur kitna | Worker count se; ek worker ek waqt mein ek batch |
| Back-pressure | Natural: nahi padha toh backlog badha, publisher ruka | Same, kyunki andar pull hi hai |
| Latency | Poll interval pe depend | Worker `notEmpty` pe wait karta hai, signal pe turant |
| Real-world | Kafka consumers | RabbitMQ push (prefetch limit ke saath), webhooks |

Real push systems mein (jaise RabbitMQ) "prefetch" limit hoti hai taaki broker slow consumer ko flood na kare; humare design mein batch size (8) wahi role nibhata hai.

### Retry + DLQ: in-place, ordered

`deliver(m)` ek loop hai: handler chalao; exception pe `failedAttempts++`; attempts khatam toh DLQ pe publish (headers mein `origin-offset`, `group`, `attempts`, `error`) aur aage badho. Retry in-place hai, isliye ek worker wale group mein order nahi tootta: message 5 retry ho raha hai toh 6 wait karta hai. Trade-off: ek poison message retries ke dauraan line rokta hai (head-of-line blocking). Isiliye attempts kam rakho aur DLQ pe bhejo. Alternative (retry topic) extensions mein.

DLQ ek normal topic hai, toh ops team uspe group bana ke padh sakti hai, fix karke original topic pe republish kar sakti hai. Interview mein bolo: "DLQ ke bina ek poison message poore consumer group ko hamesha ke liye atka deta hai."

### Jo humne jaan-boojh ke nahi kiya

- **Observer with direct callbacks on publish** (publish ke andar hi har subscriber ka handler call): publisher thread handler ki speed pe chalega, ek slow subscriber sabko rokega, aur handler exception publisher tak aayega. Decoupling hi queue ka point hai.
- **Har message ka `synchronized` ya per-message lock**: lock topic pe hai, kyunki invariants (offset, pointers, trim) topic-level hain.
- **Unbounded `LinkedBlockingQueue`**: slow consumer + fast publisher = OOM. Bounded backlog explicit hai.
- **Handler ko lock ke andar chalana**: poll batch lock ke andar copy hota hai; handler lock ke bahar chalta hai. Warna ek slow handler poore topic ko (publishers samet) rok deta.

### SOLID quick notes

- **S**: `Topic` storage + pointers + flow control; `PushSubscription` delivery + retries; `Broker` registry + facade.
- **O**: naya delivery behaviour (backoff, retry topic) `PushSubscription` mein ya naya `RetryPolicy` type; `Topic` untouched.
- **D**: business code `MessageHandler` likhta hai; broker internals se anjaan.

## Java code

Ek file, seedha run. Project mein: `model/` (Message, StartFrom, RetryPolicy), `core/` (Topic, Broker), `consumer/` (MessageHandler, PushSubscription), `exception/`.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

// ========== model ==========
record Message(String topic, long offset, String key, String payload, Map<String, String> headers) {}

enum StartFrom { EARLIEST, LATEST }

class PubSubException extends RuntimeException { PubSubException(String m) { super(m); } }

final class TopicNotFoundException extends PubSubException {
    TopicNotFoundException(String t) { super("no such topic: " + t); }
}

final class UnknownGroupException extends PubSubException {
    UnknownGroupException(String t, String g) { super("group " + g + " is not subscribed to " + t); }
}

// ========== topic: an append-only log + one read pointer per consumer group ==========
final class Topic {
    private final String name;
    private final int maxBacklog;                                       // back-pressure bound
    private final ArrayDeque<Message> log = new ArrayDeque<>();         // guarded by lock
    private long baseOffset;                                            // offset of log.peekFirst()
    private long nextOffset;                                            // offset the next publish gets
    private final Map<String, Long> groupNext = new HashMap<>();        // group -> next offset to hand out
    private long maxSeenBacklog;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notEmpty = lock.newCondition();             // consumers wait here
    private final Condition notFull = lock.newCondition();              // publishers wait here

    Topic(String name, int maxBacklog) {
        if (maxBacklog < 1) throw new IllegalArgumentException("maxBacklog must be >= 1");
        this.name = name;
        this.maxBacklog = maxBacklog;
    }

    String name() { return name; }

    void addGroup(String group, StartFrom from) {
        lock.lock();
        try { groupNext.putIfAbsent(group, from == StartFrom.EARLIEST ? baseOffset : nextOffset); }
        finally { lock.unlock(); }
    }

    // Returns the stored message, or null if the backlog stayed full for the whole timeout.
    Message publish(String key, String payload, Map<String, String> headers, long timeoutMillis) throws InterruptedException {
        lock.lock();
        try {
            long nanos = TimeUnit.MILLISECONDS.toNanos(timeoutMillis);
            while (backlog() >= maxBacklog) {                           // slowest group is too far behind
                if (nanos <= 0) return null;
                nanos = notFull.awaitNanos(nanos);
            }
            Message m = new Message(name, nextOffset++, key, payload, Map.copyOf(headers));
            log.addLast(m);
            maxSeenBacklog = Math.max(maxSeenBacklog, backlog());
            notEmpty.signalAll();
            return m;
        } finally { lock.unlock(); }
    }

    // Hands out up to max messages to ONE caller; the group's pointer moves, so no other member gets them.
    List<Message> poll(String group, int max, long timeoutMillis) throws InterruptedException {
        lock.lock();
        try {
            Long next = groupNext.get(group);
            if (next == null) throw new UnknownGroupException(name, group);
            long nanos = TimeUnit.MILLISECONDS.toNanos(timeoutMillis);
            while (groupNext.get(group) == nextOffset) {
                if (nanos <= 0) return List.of();
                nanos = notEmpty.awaitNanos(nanos);
            }
            long from = groupNext.get(group);
            int count = (int) Math.min(max, nextOffset - from);
            List<Message> batch = new ArrayList<>(count);
            Iterator<Message> it = log.iterator();
            for (long o = baseOffset; o < from; o++) it.next();         // skip what this group already has
            for (int i = 0; i < count; i++) batch.add(it.next());
            groupNext.put(group, from + count);
            trim();
            return batch;
        } finally { lock.unlock(); }
    }

    long lag(String group) {
        lock.lock();
        try {
            Long next = groupNext.get(group);
            if (next == null) throw new UnknownGroupException(name, group);
            return nextOffset - next;
        } finally { lock.unlock(); }
    }

    int retained() { lock.lock(); try { return log.size(); } finally { lock.unlock(); } }
    long maxSeenBacklog() { lock.lock(); try { return maxSeenBacklog; } finally { lock.unlock(); } }

    private long backlog() {                                             // messages the slowest group has not taken yet
        long slowest = groupNext.values().stream().mapToLong(Long::longValue).min().orElse(nextOffset);
        return nextOffset - slowest;
    }

    private void trim() {                                                // drop what every group already has
        long slowest = groupNext.values().stream().mapToLong(Long::longValue).min().orElse(nextOffset);
        boolean freed = false;
        while (baseOffset < slowest) { log.pollFirst(); baseOffset++; freed = true; }
        if (freed) notFull.signalAll();
    }
}

// ========== consumers ==========
interface MessageHandler { void handle(Message m) throws Exception; }

record RetryPolicy(int maxAttempts) {
    RetryPolicy { if (maxAttempts < 1) throw new IllegalArgumentException("maxAttempts must be >= 1"); }
}

// Push mode: the broker's worker threads pull from the topic and call the handler.
final class PushSubscription {
    private final Broker broker;
    private final Topic topic;
    private final String group;
    private final MessageHandler handler;
    private final RetryPolicy retry;
    private final List<Thread> workers = new ArrayList<>();
    private volatile boolean draining;
    private final LongAdder processed = new LongAdder(), failedAttempts = new LongAdder(), deadLettered = new LongAdder();

    PushSubscription(Broker broker, Topic topic, String group, MessageHandler handler, RetryPolicy retry, int workerCount) {
        this.broker = broker; this.topic = topic; this.group = group; this.handler = handler; this.retry = retry;
        for (int i = 0; i < workerCount; i++) workers.add(new Thread(this::run, group + "-worker-" + i));
    }

    void start() { workers.forEach(Thread::start); }

    private void run() {
        try {
            while (true) {
                List<Message> batch = topic.poll(group, 8, 20);
                if (batch.isEmpty()) { if (draining) return; else continue; }
                for (Message m : batch) deliver(m);                      // in order, one message at a time
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void deliver(Message m) throws InterruptedException {
        for (int attempt = 1; ; attempt++) {
            try {
                handler.handle(m);
                processed.increment();
                return;
            } catch (Exception e) {
                failedAttempts.increment();
                if (attempt >= retry.maxAttempts()) {                   // poison message: park it, move on
                    broker.publish(Broker.dlqName(topic.name()), m.key(), m.payload(), Map.of(
                            "origin-offset", String.valueOf(m.offset()), "group", group,
                            "attempts", String.valueOf(attempt), "error", String.valueOf(e.getMessage())));
                    deadLettered.increment();
                    return;
                }
                // real systems back off here (exponential + jitter); the demo retries at once
            }
        }
    }

    // Graceful stop: called after publishers are done; workers exit once the group has nothing left.
    void drainAndStop() throws InterruptedException {
        draining = true;
        for (Thread w : workers) w.join();
    }

    long processed() { return processed.sum(); }
    long failedAttempts() { return failedAttempts.sum(); }
    long deadLettered() { return deadLettered.sum(); }
}

// ========== broker: the facade callers use ==========
final class Broker {
    private static final int DLQ_BACKLOG = 100_000;
    private final ConcurrentHashMap<String, Topic> topics = new ConcurrentHashMap<>();
    private final List<PushSubscription> subscriptions = new CopyOnWriteArrayList<>();

    static String dlqName(String topic) { return topic + ".DLQ"; }

    void createTopic(String name, int maxBacklog) {
        if (topics.putIfAbsent(name, new Topic(name, maxBacklog)) != null) throw new PubSubException("topic exists: " + name);
        topics.putIfAbsent(dlqName(name), new Topic(dlqName(name), DLQ_BACKLOG));
    }

    Message publish(String topic, String key, String payload) throws InterruptedException {
        return publish(topic, key, payload, Map.of());
    }

    Message publish(String topic, String key, String payload, Map<String, String> headers) throws InterruptedException {
        return topic(topic).publish(key, payload, headers, Long.MAX_VALUE);   // wait as long as it takes
    }

    boolean tryPublish(String topic, String key, String payload, long timeoutMillis) throws InterruptedException {
        return topic(topic).publish(key, payload, Map.of(), timeoutMillis) != null;
    }

    void subscribe(String topic, String group, StartFrom from) { topic(topic).addGroup(group, from); }

    List<Message> poll(String topic, String group, int max) throws InterruptedException {
        return topic(topic).poll(group, max, 0);
    }

    PushSubscription push(String topic, String group, MessageHandler h, RetryPolicy retry, int workers) {
        Topic t = topic(topic);
        t.addGroup(group, StartFrom.LATEST);
        PushSubscription s = new PushSubscription(this, t, group, h, retry, workers);
        subscriptions.add(s);
        s.start();
        return s;
    }

    long lag(String topic, String group) { return topic(topic).lag(group); }
    Topic topic(String name) {
        Topic t = topics.get(name);
        if (t == null) throw new TopicNotFoundException(name);
        return t;
    }

    void shutdown() throws InterruptedException { for (PushSubscription s : subscriptions) s.drainAndStop(); }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        Broker broker = new Broker();

        System.out.println("-- pull: two groups, independent offsets");
        broker.createTopic("payments", 100);
        broker.subscribe("payments", "ledger", StartFrom.EARLIEST);
        broker.subscribe("payments", "email", StartFrom.EARLIEST);
        for (int i = 1; i <= 5; i++) broker.publish("payments", "u1", "pay-" + i);
        System.out.println("ledger poll(3): " + offsets(broker.poll("payments", "ledger", 3)));
        System.out.println("email  poll(10): " + offsets(broker.poll("payments", "email", 10)));
        System.out.println("lag ledger=" + broker.lag("payments", "ledger") + ", email=" + broker.lag("payments", "email")
                + ", retained=" + broker.topic("payments").retained());
        System.out.println("ledger poll(10): " + offsets(broker.poll("payments", "ledger", 10))
                + ", retained=" + broker.topic("payments").retained());
        broker.subscribe("payments", "fraud", StartFrom.LATEST);
        broker.publish("payments", "u2", "pay-6");
        System.out.println("late group (LATEST) sees only new messages: " + offsets(broker.poll("payments", "fraud", 10)));

        System.out.println("-- back-pressure: maxBacklog 2, nobody consuming");
        broker.createTopic("tiny", 2);
        broker.subscribe("tiny", "slow", StartFrom.EARLIEST);
        System.out.println("publish 1: " + broker.tryPublish("tiny", "k", "a", 10));
        System.out.println("publish 2: " + broker.tryPublish("tiny", "k", "b", 10));
        System.out.println("publish 3: " + broker.tryPublish("tiny", "k", "c", 10) + " (timed out, backlog full)");
        broker.poll("tiny", "slow", 1);
        System.out.println("after slow consumer took one, publish 3: " + broker.tryPublish("tiny", "k", "c", 10));

        System.out.println("-- push with retries and a dead-letter topic");
        broker.createTopic("emails", 10);
        broker.subscribe("emails.DLQ", "ops", StartFrom.EARLIEST);
        List<String> sent = Collections.synchronizedList(new ArrayList<>());
        PushSubscription mailer = broker.push("emails", "mailer", m -> {
            if (m.payload().contains("bad-address")) throw new IllegalArgumentException("SMTP 550");
            sent.add(m.payload());
        }, new RetryPolicy(3), 1);
        for (String p : List.of("hi asha", "hi bad-address", "hi ravi")) broker.publish("emails", "k", p);
        mailer.drainAndStop();
        System.out.println("sent: " + sent + ", failed attempts: " + mailer.failedAttempts());
        for (Message d : broker.poll("emails.DLQ", "ops", 10))
            System.out.println("DLQ: " + d.payload() + " " + new TreeMap<>(d.headers()));

        System.out.println("-- edge cases");
        attempt(() -> broker.publish("nope", "k", "v"));
        attempt(() -> broker.poll("payments", "ghost", 1));
        attempt(() -> broker.createTopic("payments", 5));

        System.out.println("-- concurrency: 4 publishers x 500, three groups, maxBacklog 32");
        concurrentDemo();
    }

    static void concurrentDemo() throws Exception {
        Broker broker = new Broker();
        broker.createTopic("orders", 32);
        broker.subscribe("orders.DLQ", "ops", StartFrom.EARLIEST);

        Set<Integer> billed = ConcurrentHashMap.newKeySet(), failedOnce = ConcurrentHashMap.newKeySet();
        AtomicInteger billingDuplicates = new AtomicInteger();
        PushSubscription billing = broker.push("orders", "billing", m -> {
            int id = idOf(m);
            if (id % 100 == 7) throw new IllegalStateException("bad order " + id);            // always fails
            if (id % 50 == 0 && failedOnce.add(id)) throw new IllegalStateException("blip");  // fails once
            if (!billed.add(id)) billingDuplicates.incrementAndGet();
        }, new RetryPolicy(3), 3);

        LongAdder analyticsCount = new LongAdder(), analyticsSum = new LongAdder();
        PushSubscription analytics = broker.push("orders", "analytics", m -> {
            analyticsCount.increment();
            analyticsSum.add(idOf(m));
        }, new RetryPolicy(1), 2);

        List<Long> auditOffsets = new ArrayList<>();                    // one worker only, so no lock needed
        PushSubscription audit = broker.push("orders", "audit", m -> auditOffsets.add(m.offset()), new RetryPolicy(1), 1);

        List<Thread> publishers = new ArrayList<>();
        for (int p = 0; p < 4; p++) {
            int base = p * 500;
            Thread t = new Thread(() -> {
                try {
                    for (int i = 0; i < 500; i++) {
                        int id = base + i;
                        broker.publish("orders", "user-" + (id % 10), "order-" + id);
                    }
                } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            });
            publishers.add(t);
            t.start();
        }
        for (Thread t : publishers) t.join();
        broker.shutdown();                                              // drains every push subscription

        List<Message> dead = broker.poll("orders.DLQ", "ops", 1000);
        System.out.println("billing: processed=" + billing.processed() + ", dead-lettered=" + billing.deadLettered()
                + ", failed attempts=" + billing.failedAttempts() + ", duplicates=" + billingDuplicates.get());
        System.out.println("billing covered every order once: " + (billed.size() + dead.size() == 2000));
        System.out.println("analytics: count=" + analyticsCount.sum() + ", sum of ids=" + analyticsSum.sum());
        System.out.println("audit (1 worker) saw offsets in order: " + inOrder(auditOffsets, 2000));
        System.out.println("max backlog seen: <= 32? " + (broker.topic("orders").maxSeenBacklog() <= 32)
                + ", retained after drain: " + broker.topic("orders").retained());
        System.out.println("DLQ size: " + dead.size() + ", lowest ids: "
                + dead.stream().map(Main::idOf).sorted().limit(3).toList());
    }

    static int idOf(Message m) { return Integer.parseInt(m.payload().substring("order-".length())); }

    static boolean inOrder(List<Long> offsets, int expected) {
        if (offsets.size() != expected) return false;
        for (int i = 0; i < offsets.size(); i++) if (offsets.get(i) != i) return false;
        return true;
    }

    static List<Long> offsets(List<Message> batch) { return batch.stream().map(Message::offset).toList(); }

    interface Action { void run() throws Exception; }

    static void attempt(Action a) {
        try { a.run(); System.out.println("ok"); }
        catch (Exception e) { System.out.println("rejected: " + e.getMessage()); }
    }
}
```

```output
-- pull: two groups, independent offsets
ledger poll(3): [0, 1, 2]
email  poll(10): [0, 1, 2, 3, 4]
lag ledger=2, email=0, retained=2
ledger poll(10): [3, 4], retained=0
late group (LATEST) sees only new messages: [5]
-- back-pressure: maxBacklog 2, nobody consuming
publish 1: true
publish 2: true
publish 3: false (timed out, backlog full)
after slow consumer took one, publish 3: true
-- push with retries and a dead-letter topic
sent: [hi asha, hi ravi], failed attempts: 3
DLQ: hi bad-address {attempts=3, error=SMTP 550, group=mailer, origin-offset=1}
-- edge cases
rejected: no such topic: nope
rejected: group ghost is not subscribed to payments
rejected: topic exists: payments
-- concurrency: 4 publishers x 500, three groups, maxBacklog 32
billing: processed=1980, dead-lettered=20, failed attempts=100, duplicates=0
billing covered every order once: true
analytics: count=2000, sum of ids=1999000
audit (1 worker) saw offsets in order: true
max backlog seen: <= 32? true, retained after drain: 0
DLQ size: 20, lowest ids: [7, 107, 207]
```

## Walkthrough

### Publish

`broker.publish("orders", key, payload)` → `topic("orders")` (registry lookup, nahi mila toh `TopicNotFoundException`) → `Topic.publish`. Lock ke andar: jab tak `backlog() >= maxBacklog`, `notFull.awaitNanos` (timeout ke saath, taaki `tryPublish` `false` de sake). Jagah mili toh `nextOffset++` se offset, log mein append, `maxSeenBacklog` update, aur `notEmpty.signalAll()` taaki waiting consumers jaag jaayein.

### Poll (claim)

`Topic.poll(group, max, timeout)`: group ka pointer padho; kuch nahi hai toh `notEmpty` pe wait. Phir `from = groupNext[group]`, `min(max, nextOffset - from)` messages copy karo, aur **pointer usi lock ke andar aage badhao**. Yahi "claim" hai: ab group ka koi doosra worker ye offsets nahi dekh sakta. Phir `trim()`: slowest pointer se peeche ke messages hatao aur `notFull.signalAll()`.

Pehle demo ko trace karo: `ledger` ne 3 liye, `email` ne 5. Slowest `ledger` (offset 3) hai, toh log mein offsets 3, 4 retained (`retained=2`). `ledger` ne baaki 2 liye toh `retained=0`. Naya group `fraud` `LATEST` se aaya, toh sirf naya message (offset 5) mila.

### Push, retry, DLQ

`mailer` group ka ek worker: `hi asha` ok; `hi bad-address` teen baar fail (`failed attempts: 3`), phir `emails.DLQ` pe gaya headers ke saath; `hi ravi` ok. Order bana raha: `sent: [hi asha, hi ravi]`. `drainAndStop()` ne `draining` flag set kiya; worker ka agla poll khaali aaya toh wo nikal gaya, aur `join` ne wait kiya.

### Concurrency demo ke numbers kahan se aaye

- 4 publishers × 500 = 2000 orders, ids 0..1999.
- `billing` (3 workers, 3 attempts): `id % 100 == 7` hamesha fail → 20 ids (7, 107, ..., 1907), har ek 3 failed attempts = 60. `id % 50 == 0` pehli baar fail → 40 ids, 1-1 failed attempt = 40. Total failed attempts 100, processed 2000 − 20 = 1980, DLQ 20.
- `analytics` (2 workers): count 2000, sum `0 + 1 + ... + 1999 = 1999000`. Koi message do baar aata toh sum badal jaata.
- `audit` (1 worker): offsets 0..1999 exactly isi order mein mile.
- Backlog kabhi 32 se upar nahi gaya, aur drain ke baad log khaali (`retained 0`).

Har number kisi bhi thread interleaving mein same hai; isliye ye deterministic output hai, jabki andar kaunsa worker kaunsa message le raha hai har run mein alag hai.

## Concurrency

### Race conditions aur fixes

| Race | Kya bigadta | Code kya karta hai |
|---|---|---|
| Do publishers ek saath append | Same offset do messages ko, ya ek message overwrite | Offset assign + append ek lock ke andar |
| Same group ke do workers ek saath poll | Dono same offset padh ke same message process (duplicate billing!) | Read + pointer advance ek hi critical section mein (claim) |
| Consumer "khaali hai" dekh ke wait kare, beech mein publish ho | Lost wakeup: consumer soya reh jaaye | `Condition.await` lock ke andar, `while` loop mein condition dobara check, publish `signalAll` |
| Trim jab koi group abhi peeche ho | Group ke messages gayab | Trim sirf slowest group pointer tak |
| Publisher full backlog pe | Unbounded memory | `notFull` pe wait; trim space free karke signal karta hai |
| Stats counters kai workers se | Lost updates | `LongAdder` |
| Handler slow | Topic ka lock pakde rakhe toh publishers bhi ruk jaayein | Handler lock ke bahar; batch lock ke andar copy |
| Shutdown jab worker beech mein ho | Adhoora batch, ya worker hamesha wait kare | `draining` flag + poll timeout; worker batch poora karke, khaali poll pe nikalta hai; `join` |

::: warn
`signal()` vs `signalAll()`: humare `notEmpty` pe alag-alag groups ke consumers wait kar rahe hain. `signal()` sirf ek ko jagata hai, aur agar wo `analytics` ka worker hai jabki naya message `billing` ke liye bhi hai, toh billing worker timeout tak soya rahega. Jab ek condition pe alag-alag "wajahon" se log wait kar rahe hon, `signalAll()` lo ([mt-02](#/topic/mt-02) wala notify vs notifyAll).
:::

### Duplicate ka saboot kaise diya

Billing handler `billed.add(id)` karta hai ek concurrent set mein; `add` false lauta toh duplicate. Demo mein `duplicates=0`, aur `billed.size() + DLQ size == 2000`: har order ya bill hua ya DLQ gaya, koi chhoota nahi, koi do baar nahi. Agar `poll` mein pointer advance lock ke bahar hota, toh 3 billing workers kabhi-kabhi same batch le lete aur ye check fail hota.

### DLQ publish se deadlock ka risk

Consumer worker DLQ pe publish karta hai. Agar DLQ ka backlog bhi chhota hota aur DLQ ka consumer slow hota, toh worker DLQ publish pe atak jaata, aur main topic ka bhi consumption ruk jaata (main topic ke publishers bhi). Isliye DLQ ka backlog bahut bada rakha (`100_000`). Production mein DLQ pe alert lagao: DLQ bhar raha hai matlab kuch systematically toot raha hai.

### Alternatives jo interviewer sun-na chahega

- **Lock-free single-writer log**: publishers ek ring buffer mein CAS se slot claim karein, consumers apne sequence `AtomicLong` pe CAS se claim karein (LMAX Disruptor ka idea). Throughput bahut zyada, par code mushkil aur bounded ring buffer ke rules sakht.
- **Partition-level locks**: topic ko N partitions mein todo, har partition ka apna lock. Publishers alag partitions pe parallel likhein. Ordering ab per partition (per key) hai.
- **Per-group pointer as `AtomicLong`**: poll lock-free ho sakta hai agar log ek append-only array ho jisme "published till" `volatile` ho. Trim aur back-pressure phir bhi coordination maangte hain.

Pehle simple lock + conditions, phir measure, phir partitions. Interview mein yahi order bolo.

## Extensions the interviewer will ask for

### 1. "Partitions chahiye: per-key order + parallelism"

Badlav: `Topic` ke andar `List<Partition>`, jahan `Partition` = aaj ka `Topic` jaisa log + pointers. Publish pe `Partitioner` strategy key se partition chune; same key = same partition = same order. Group ke liye ek `Assignor` partitions ko workers mein baante (ek partition ek worker ko). Worker change ho toh rebalance.

```java
interface Partitioner {
    int partitionFor(String key, int partitionCount);
}

final class HashPartitioner implements Partitioner {
    @Override public int partitionFor(String key, int partitionCount) {
        return Math.floorMod(Objects.hashCode(key), partitionCount);   // same key -> same partition
    }
}

final class RoundRobinPartitioner implements Partitioner {             // for keyless messages
    private final java.util.concurrent.atomic.AtomicInteger next = new java.util.concurrent.atomic.AtomicInteger();
    @Override public int partitionFor(String key, int partitionCount) {
        return Math.floorMod(next.getAndIncrement(), partitionCount);
    }
}
```

`Math.floorMod` isliye kyunki `hashCode()` negative ho sakta hai, aur `%` negative index deta. Partition count badalne pe keys ka mapping badal jaata hai (ordering tootti hai), isliye Kafka mein partitions badhana sochke karte hain.

### 2. "Consumer crash ho toh message na khoye (ack + redelivery)"

Abhi pointer claim pe hi aage badh jaata hai. At-least-once ke liye do pointers: `claimed` aur `committed`, plus in-flight map `offset → deadline` (visibility timeout, SQS jaisa). Worker process ke baad `ack(offset)`. Deadline nikal gayi bina ack ke toh message phir se deliverable. Ab duplicate possible hai, isliye consumers ko idempotent banao (processed ids ka set, ya DB unique key; [hld-17](#/topic/hld-17)).

```java nocheck
List<Message> poll(String group, int max, Duration visibility)   // marks messages in-flight until now + visibility
void ack(String group, long offset)                               // removes from in-flight; moves committed
void nack(String group, long offset)                              // make it visible again at once
```

Trim ab `committed` pointer se hoga, `claimed` se nahi.

### 3. "Retry turant nahi, 1 min, 5 min, 30 min baad"

In-place sleep worker ko rok deta hai. Behtar: retry topics `orders.retry.1m`, `orders.retry.5m`, ... Fail hone pe message agle retry topic pe jaata hai, header mein `not-before` time. Retry topic ka consumer tab tak wait karta hai (ya `DelayQueue` use kare). Aakhri retry ke baad DLQ. Main topic kabhi block nahi hota, par us key ka order toot sakta hai, ye trade-off bolo. Retries, backoff aur jitter ki theory [hld-21](#/topic/hld-21) mein.

### 4. "Retention by time, aur replay"

`Topic` ke trim rule mein "aur message ki age > retention" jodo, aur groups ki parwaah kiye bina purane hatao (Kafka style). Phir `seek(group, offset)` ya `seekToTimestamp` jodo: group pointer ko retained range mein kahin bhi set karo. Back-pressure tab publisher pe nahi, retention pe hota hai: slow consumer ke messages expire ho jaate hain, aur lag alert lagta hai.

### 5. "Wildcard subscriptions (`orders.*`)"

`Broker` mein subscription patterns ki list; `createTopic` pe naya topic matching patterns ke groups ko auto-subscribe kare. Change sirf `Broker` mein.

### 6. "Ise durable aur multi-node banao"

Ab ye HLD hai: log disk pe append-only segments mein, partitions ka leader/follower replication, consumer offsets ek internal topic mein, producer acks. Poora design [hld-d22](#/topic/hld-d22). DB update aur event publish ko atomic banana ho toh outbox pattern ([hld-19](#/topic/hld-19)).

## Common mistakes

- **Har group ke liye message copy karna** jab ek log + pointers kaafi hai; replay aur lag dono mushkil ho jaate hain.
- **Read aur pointer advance alag critical sections mein**: same group ke do workers same message process karte hain.
- **`if` ke saath `await`**, `while` ke bajaye: spurious wakeup ya doosre consumer ne message le liya, phir bhi aage badh gaye.
- **`signal()` jab alag groups ek condition pe wait kar rahe hain**: galat thread jaagta hai, sahi wala soya rehta hai.
- **Handler ko topic lock ke andar chalana**: ek slow handler publishers ko bhi rok deta hai.
- **Unbounded queues**: slow consumer = OOM. Backlog limit + back-pressure explicit rakho.
- **Retry ke bina DLQ, ya DLQ ke bina retry**: poison message hamesha atka rahega, ya transient error pe message DLQ chala jaayega.
- **Multiple workers ke saath strict order ka promise**: parallel processing order nahi rakhta. Order chahiye toh 1 worker per partition.
- **Shutdown pe workers ko `interrupt` karke chhod dena** beech batch mein: processed aur unprocessed ka hisaab bigadta hai. Drain flag + join.
- **Demo mein worker threads se print karna**: output har run alag. Aggregates join ke baad print karo.

## Quick recap

- Model: ek topic = ek append-only log; consumer group = ek pointer (next offset). Har group ko har message, group ke andar ek worker ko.
- Ek lock per topic, do conditions: `notEmpty` (consumers), `notFull` (publishers). Offset assign, claim aur trim sab lock ke andar; handler bahar.
- Claim = read + pointer advance ek atomic step. Yahi duplicate rokta hai.
- Back-pressure: backlog = slowest group kitna peeche; limit pe publisher wait (ya timeout).
- Push = pull ke upar worker threads. Retry in-place (order bachta hai), phir DLQ with headers.
- Ordering per topic; 1 worker = processing bhi in order. Parallelism + order = partitions.
- Concurrency demo deterministic aggregates se: count, sum, duplicates, DLQ size, offsets in order.

::: card
@q In-memory pub-sub mein consumer group ko kaise model kiya?
@a Topic ek append-only log hai aur har group ka sirf ek number: next offset. Messages copy nahi hote. Har group apna pointer aage badhata hai, toh har group ko har message milta hai; group ke andar pointer advance atomic claim hai, toh ek message ek hi worker ko jaata hai.
:::

::: card
@q Same group ke do workers ko same message na mile, iske liye kya zaroori hai?
@a Messages padhna aur group pointer aage badhana ek hi lock ke andar, ek step mein. Agar read aur advance alag hon toh dono workers same offset padh lenge. Demo mein `billed.add(id)` se duplicates gine: 0.
:::

::: card
@q Back-pressure kaise implement kiya?
@a Backlog = nextOffset minus slowest group ka pointer. Ye `maxBacklog` pe pahunche toh publisher `notFull` condition pe wait karta hai (ya timeout pe `false`). Jab consumers aage badhte hain, trim purane messages hata ke `notFull.signalAll()` karta hai. Memory bounded rehti hai.
:::

::: card
@q Push aur pull mode mein farak, aur tumne push kaise banaya?
@a Pull mein consumer khud `poll` karta hai aur rate control karta hai (Kafka). Push mein broker handler ko bulata hai (RabbitMQ, webhooks). Maine push ko pull ke upar banaya: subscription ke worker threads poll karke handler call karte hain, toh back-pressure aur claim logic ek hi jagah hai.
:::

::: card
@q Retry aur dead-letter topic kaise kaam karte hain?
@a Handler fail ho toh usi worker pe `maxAttempts` tak retry (in-place, toh order bachta hai). Phir message `<topic>.DLQ` pe publish, headers mein original offset, group, attempts aur error. DLQ ke bina ek poison message poore group ko atka deta; retry ke bina ek transient error pe message DLQ chala jaata.
:::

::: card
@q Is design mein ordering guarantee kya hai?
@a Ek topic ke messages offset order mein har group ko diye jaate hain. Group mein 1 worker ho toh processing bhi isi order mein. Kai workers hon toh processing parallel hai, order strict nahi. Per-key order + parallelism ke liye partitions: same key same partition, ek partition ek worker ko.
:::

::: card
@q Consumer `notEmpty` pe `while` loop mein kyun wait karta hai, `if` mein kyun nahi?
@a Jaagne ke baad condition sach ho, ye pakka nahi: spurious wakeup ho sakta hai, ya signal kisi aur group ke message ke liye tha, ya timeout. `while` condition dobara check karta hai. Aur `signalAll` isliye kyunki alag groups ke consumers ek hi condition pe wait kar rahe hain.
:::

::: card
@q Handler ko topic ke lock ke andar kyun nahi chalaya?
@a Handler business code hai, slow ho sakta hai (DB call, HTTP). Lock ke andar chalaya toh us topic ke saare publishers aur doosre groups ke consumers ruk jaayenge. Batch lock ke andar copy hota hai aur pointer advance hota hai; handler lock chhodne ke baad chalta hai.
:::

::: card
@q At-least-once delivery ke liye design mein kya badlega?
@a Claim aur commit alag: poll pe message in-flight jaata hai ek visibility deadline ke saath; worker process ke baad `ack` karta hai. Deadline bina ack ke nikal gayi toh message phir deliverable. Trim committed pointer se. Duplicates possible, isliye consumers idempotent hone chahiye.
:::

::: card
@q Partitions add karne ka sabse simple design kya hai?
@a Topic ke andar N partition logs, har ek ka apna lock aur group pointers. `Partitioner` strategy key ke `floorMod(hash, N)` se partition chune, toh same key ka order bana rahe. Group ke workers mein partitions assign karo (ek partition ek worker). Partition count badalna key mapping badal deta hai.
:::

::: card
@q Concurrency demo ke output ko deterministic kaise rakha?
@a Worker threads kuch print nahi karte. Join/drain ke baad sirf aggregates: billing processed 1980, DLQ 20, failed attempts 100, duplicates 0; analytics count 2000 aur sum 1999000; single-worker group ke offsets 0..1999 in order. Ye kisi bhi interleaving mein same hain.
:::

::: quiz
@q Topic pe 5 messages hain (offsets 0–4). Group A ne 3 poll kiye, group B ne 5. Retention "jab tak saare groups le na lein" hai. Log mein kitne messages retained hain?
@options
- 0
- 2
- 3
- 5
@answer 2
@explain Trim slowest group ke pointer tak hota hai. A ka pointer 3 pe hai, toh offsets 3 aur 4 abhi A ke liye chahiye. B ne sab le liya, par A ki wajah se 2 retained.
:::

::: quiz
@q Billing group ke 3 workers hain. `poll` mein pehle messages padhe jaate hain (lock ke andar), phir lock chhod ke doosre lock mein pointer aage badhta hai. Kya problem hai?
@options
- Koi problem nahi
- Do workers same offsets padh sakte hain, toh same order do baar bill ho sakta hai
- Deadlock pakka hai
- Sirf lag galat dikhega
@answer 2
@explain Read aur advance ke beech gap mein doosra worker bhi purana pointer padh leta hai. Claim ek atomic step hona chahiye: padho aur pointer badhao, ek hi critical section mein.
:::

::: quiz
@q Alag-alag consumer groups ke threads ek hi `notEmpty` condition pe wait kar rahe hain. Publish ke baad kya use karna chahiye?
@options
- `signal()`, kyunki ek message hai
- `signalAll()`, kyunki har group ko ye message chahiye aur `signal()` galat thread ko jaga sakta hai
- Koi signal nahi, consumers poll karte rahenge
- `Thread.interrupt()` sab consumers pe
@answer 2
@explain Ek message har group ke liye naya kaam hai. `signal()` sirf ek thread jagata hai; baaki groups ke workers timeout tak soye rahenge. Jab waiters alag wajahon se wait kar rahe hon, `signalAll()` safe hai.
:::

::: quiz
@q Group `audit` mein 1 worker hai, retry in-place hai (max 3 attempts). Message 5 do baar fail hoke teesri baar pass hota hai. Message 6 ka kya hua?
@options
- 6 pehle process ho gaya, 5 baad mein
- 6 tab tak wait karta hai jab tak 5 resolve na ho, isliye order bana rehta hai
- 6 DLQ mein chala gaya
- 6 do baar process hua
@answer 2
@explain Ek worker messages ek-ek karke deliver karta hai, aur retry usi call ke andar hai. Isliye 5 ke resolve (success ya DLQ) hone tak 6 shuru nahi hota. Trade-off: poison message retries ke dauraan line rokta hai (head-of-line blocking).
:::

::: quiz
@q Slow consumer group aur fast publishers. Back-pressure na ho toh kya hoga, aur humara design kya karta hai?
@options
- Kuch nahi hoga, memory unlimited hai
- Log unbounded badhega (OOM); humara design backlog limit pe publisher ko wait karata hai
- Fast publisher ke messages drop honge
- Slow group automatically unsubscribe ho jaayega
@answer 2
@explain Retention slowest group pe tika hai, toh bina limit ke log badhta hi jaayega. `maxBacklog` pe publisher `notFull` pe rukta hai (ya timeout pe false). Kafka ulta raasta leta hai: time/size retention, aur slow consumer ke messages expire ho jaate hain.
:::

::: quiz
@q Kafka-style partitions mein same user ke events order mein chahiye. Partition kaise chunoge?
@options
- Round robin
- `Math.floorMod(key.hashCode(), partitionCount)` with key = userId
- Random partition
- Sabse khaali partition
@answer 2
@explain Same key hamesha same partition pe jaaye tabhi us key ka order bachta hai. `floorMod` isliye kyunki hashCode negative ho sakta hai. Round robin aur random keyless load balancing ke liye theek hain, ordering ke liye nahi.
:::

::: quiz
@q Consumer crash pe message na khoye, iske liye sabse sahi badlav?
@options
- Pointer claim pe hi aage badhao, jaisa abhi hai
- Claim aur ack alag karo: in-flight with visibility timeout, ack pe commit, timeout pe redelivery; consumers idempotent
- Har message do baar bhejo
- Handler ko lock ke andar chalao
@answer 2
@explain Claim pe commit = at-most-once (crash pe message gaya). Ack-based commit + redelivery = at-least-once, jisme duplicates aa sakte hain, isliye idempotency zaroori. Do baar bhejna duplicates ki guarantee hai, durability ki nahi.
:::
