# Deadlock, livelock & starvation

[Chapter 2](#/topic/mt-02) ke end mein ek chhota deadlock dekha tha: do threads, do locks, ulta order, aur fix "chhoti id pehle". Production mein deadlock itna seedha nahi dikhta. Code review mein har method theek lagta hai, deadlock arguments ke order mein, do classes ke beech chhupe callback mein, ya thread pool aur DB connection pool ki ginti mein chhupa hota hai. Is chapter mein poori **liveness** family hai: deadlock ki chaar shartein aur unhe todne ke tareeke, deadlock ki asli shaklein, `tryLock` + back-off, thread dump aur `ThreadMXBean` se detection, DB deadlocks, **livelock**, **starvation**, dining philosophers, ek production checklist, aur 8 traps. Saare demos JDK 25 pe chalaaye hain aur khud khatam hote hain.

## Safety vs liveness

Concurrent code ke do tarah ke promise hote hain:

- **Safety**: "kuch galat kabhi nahi hoga". Lost update nahi, invariant nahi tootega, half-built object nahi dikhega. Race conditions aur visibility bugs safety ke bugs hain ([chapter 2](#/topic/mt-02), [chapter 3](#/topic/mt-03)).
- **Liveness**: "jo hona chahiye, woh aakhir mein hoga". Har request kabhi na kabhi complete hogi, koi thread hamesha ke liye nahi atkega.

Dikkat ye hai ki safety ka ilaaj (aur locks, bade locks, locks ke andar locks) aksar liveness ki bimaari laata hai. Isliye interviewer pehle race fix karwata hai, phir poochta hai "ab deadlock toh nahi hoga?".

| Failure | Kya hota hai | Thread state (dump mein) | CPU | JVM detector pakdega? |
|---|---|---|---|---|
| Deadlock | Threads ek doosre ke pakde resource ka intezaar karte hain, cycle | BLOCKED (`synchronized`) ya WAITING (parking) (`Lock`) | ~0 | Lock cycle ho toh haan |
| Resource deadlock | Pool ke saare threads/connections aise kaam ka wait karte hain jo usi pool ka slot maangta hai | WAITING / TIMED_WAITING | ~0 | Nahi |
| Livelock | Threads lagatar ek doosre ko react karte hain, kaam aage nahi badhta | RUNNABLE | High | Nahi |
| Starvation | Kuch threads chal rahe hain, ek-do ko baari hi nahi milti | Mix | Normal | Nahi |

Is table ka sabse kaam ka column aakhri wala hai: JVM sirf ek cheez khud pakadta hai (lock cycle). Baaki sab tumhe symptoms se pehchanna padega.

## Deadlock aur Coffman ki chaar shartein

1971 mein Coffman aur saathiyon ne bataya ki deadlock tabhi ho sakta hai jab chaar shartein **ek saath** sach hon. Koi ek bhi tod do, deadlock impossible:

| Shart | Matlab | Kaise todein | Java mein |
|---|---|---|---|
| **Mutual exclusion** | Resource ek waqt pe ek hi thread ke paas | Sharing hi hatao: immutable data, thread confinement, lock-free | Immutable objects, `AtomicInteger`/CAS ([chapter 5](#/topic/mt-05)), `ConcurrentHashMap` |
| **Hold and wait** | Thread ek resource pakad ke doosre ka wait karta hai | Saare resources ek saath lo, ya kuch pakda ho toh wait mat karo | Ek coarse lock; "sab mile ya kuch nahi" `tryLock` |
| **No preemption** | Resource zabardasti cheena nahi ja sakta, owner khud chhode tab | Thread khud chhode: timeout pe ya interrupt pe | `tryLock(timeout)`, `lockInterruptibly()` ([chapter 4](#/topic/mt-04)) |
| **Circular wait** | T1 → T2 → ... → T1 ka wait cycle | Saare threads locks ek hi global order mein lein | Lock ordering (id, `System.identityHashCode`) |

```mermaid
flowchart LR
    T1["Thread checkout"] -->|waits for| L2["PAYMENT lock"]
    L2 -->|held by| T2["Thread refund"]
    T2 -->|waits for| L1["INVENTORY lock"]
    L1 -->|held by| T1
```

Isko **wait-for graph** kehte hain: thread se resource tak "wait karta hai", resource se thread tak "pakda hua hai". Graph mein cycle = deadlock. JVM ka detector aur databases dono yahi cycle dhoondte hain.

Practically: mutual exclusion aksar tod nahi sakte (balance ko lock ke bina update nahi kar sakte), no preemption Java mein built-in nahi (JVM kisi thread se monitor cheen nahi sakta, aur `Thread.stop()` ab `UnsupportedOperationException` deta hai). Isliye roz ke code mein do hathiyaar bachte hain: **circular wait todo** (lock ordering) aur **hold and wait / no preemption todo** (`tryLock` + timeout + back-off). OS theory mein teen strategies padhai jaati hain: prevention (shart hi todo), avoidance (Banker's algorithm jaisa, har request pe safe state check) aur detection + recovery. Java apps mein prevention design se karte hain aur detection dumps/monitoring se; avoidance practically use nahi hota.

## Shakal 1: lock-ordering deadlock (dynamic lock order)

Chapter 2 mein `transfer(a, b)` aur `transfer(b, a)` ko latch se line up karke deadlock dikhaya tha. Asli code mein koi latch nahi hota, aur code dekhne mein bilkul consistent lagta hai:

```java nocheck
void transfer(Account from, Account to, int amount) {
    synchronized (from) {          // "always lock from first, then to": looks like a fixed order
        synchronized (to) { ... }
    }
}
```

Code mein order fixed hai ("pehle `from`, phir `to`"), par **asli lock order arguments pe depend karta hai**. Ek request A→B bhejti hai, doosri B→A, aur order ulta ho gaya. Isse **dynamic lock-order deadlock** kehte hain: static analysis ya code review se nahi dikhta. Neeche 8 threads, 5 accounts, random transfers. Pehle naive version, phir ordered version:

```java
import java.lang.management.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class TransferStress {
    static class Account {
        final long id;
        private int balance;                                   // guarded by this
        Account(long id, int balance) { this.id = id; this.balance = balance; }
    }

    // Naive: the code always says "from, then to", but the real lock order depends on the arguments
    static void transferNaive(Account from, Account to, int amount) {
        synchronized (from) {
            synchronized (to) {
                from.balance -= amount;
                to.balance += amount;
            }
        }
    }

    private static final Object TIE_LOCK = new Object();

    // Fixed: one global order (id, then identity hash), and a tie-breaker lock for a full tie
    static void transferOrdered(Account from, Account to, int amount) {
        int cmp = Long.compare(from.id, to.id);
        if (cmp == 0) cmp = Integer.compare(System.identityHashCode(from), System.identityHashCode(to));
        if (cmp < 0) {
            synchronized (from) { synchronized (to) { move(from, to, amount); } }
        } else if (cmp > 0) {
            synchronized (to) { synchronized (from) { move(from, to, amount); } }
        } else {                                               // same id AND same identity hash: rare
            synchronized (TIE_LOCK) {                          // only one thread at a time may lock a tied pair
                synchronized (from) { synchronized (to) { move(from, to, amount); } }
            }
        }
    }

    private static void move(Account from, Account to, int amount) {
        from.balance -= amount;
        to.balance += amount;
    }

    interface Transfer { void run(Account from, Account to, int amount); }

    static void stress(String label, Transfer transfer) throws InterruptedException {
        Account[] accounts = new Account[5];
        for (int i = 0; i < accounts.length; i++) accounts[i] = new Account(i + 1, 1_000);
        AtomicLong done = new AtomicLong();
        Thread[] workers = new Thread[8];
        for (int w = 0; w < workers.length; w++) {
            workers[w] = new Thread(() -> {
                ThreadLocalRandom rnd = ThreadLocalRandom.current();
                for (int i = 0; i < 200_000; i++) {
                    Account from = accounts[rnd.nextInt(accounts.length)];
                    Account to = accounts[rnd.nextInt(accounts.length)];
                    if (from == to) continue;                    // self-transfer: nothing to move
                    transfer.run(from, to, 1);
                    done.incrementAndGet();
                }
            }, label + "-worker-" + w);
            workers[w].setDaemon(true);                         // a stuck daemon thread cannot keep the JVM alive
            workers[w].start();
        }
        long deadline = System.currentTimeMillis() + 3_000;     // never wait forever in a demo
        for (Thread t : workers) t.join(Math.max(1, deadline - System.currentTimeMillis()));

        int stuck = 0;                                          // deadlocked threads of THIS run
        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] ids = mx.findDeadlockedThreads();
        if (ids != null) {
            for (ThreadInfo info : mx.getThreadInfo(ids)) {
                if (info.getThreadName().startsWith(label)) stuck++;
            }
        }
        int total = 0;
        for (Account a : accounts) total += a.balance;
        System.out.println(label + ": transfers = " + done.get()
                + (stuck == 0 ? ", total = " + total : ", DEADLOCK (" + stuck + " threads reported)"));
    }

    public static void main(String[] args) throws Exception {
        stress("naive", TransferStress::transferNaive);
        stress("ordered", TransferStress::transferOrdered);
    }
}
```

Sample output (M3 Pro, JDK 25):

```text
naive: transfers = 52, DEADLOCK (2 threads reported)
ordered: transfers = 1279988, total = 5000
```

Paanch runs mein naive version **har baar** 16 se 268 transfers ke andar atak gaya; ordered version ne har baar saare ~12.8 lakh transfers kiye aur total 5000 bacha. Ek baat note karo: naive version ke saath koi latch ya `sleep` nahi tha. 8 threads aur 5 accounts pe dynamic order apne aap milliseconds mein cycle bana deta hai. "Hamare yahan load kam hai, nahi hoga" wala argument production ke pehle bade sale pe toot jaata hai.

### Tie-breaking: jab order decide hi na ho

Global order ke liye har lock pair ka order **total** hona chahiye, yaani kisi bhi do alag locks mein pakka pata ho ki pehle kaun. Teen cases dhyan mein rakho:

- **Natural unique key ho** (account id, order id): usi se order karo. Readable hai aur restarts ke baad bhi same rehta hai.
- **Same id, alag objects**: ye realistic hai. Do alag requests ne DB se same row padhi aur dono ke paas `Account(id = 7)` ke do alag Java objects hain; ya id unique hi nahi hai. Id compare `0` dega, toh order undefined. Isliye second key `System.identityHashCode`.
- **Identity hash bhi barabar**: identity hash 32-bit hai aur unique hone ki guarantee nahi, collision rare hai par possible. Tab ek extra `TIE_LOCK` pehle lo: ek waqt pe sirf ek thread aisa "tied" pair lock kar sakta hai, toh unke beech cycle nahi banti. Ye path itna rare hai ki iski serialization ki cost se fark nahi padta.

`from == to` (self-transfer) alag case hai: `synchronized` reentrant hai, toh deadlock nahi hoga, par business logic ke hisaab se aisi request validate karke reject karo. `hashCode()` (overridden wala) se order **kabhi mat** karo: woh mutable fields pe based ho sakta hai, aur alag objects ka same aana normal hai (Trap 4).

## Shakal 2: cooperating objects (lock ke andar alien method)

Sabse khatarnak deadlock woh hai jisme kisi ek method mein do locks dikhte hi nahi. Cab-booking app socho: `Cab` apni location update karta hai aur airport pahunchte hi `Dispatcher` ko bataata hai; `Dispatcher` map screen ke liye saari cabs ki location ka snapshot banata hai:

```java
import java.lang.management.*;
import java.util.*;

public class CabDispatch {
    static class Cab {
        private final String id;
        private final Dispatcher dispatcher;
        private String location = "depot";                     // guarded by this

        Cab(String id, Dispatcher dispatcher) { this.id = id; this.dispatcher = dispatcher; }

        synchronized String location() { return location; }    // lock: cab

        synchronized void moveTo(String newLocation) {         // lock: cab ...
            location = newLocation;
            if (newLocation.equals("airport")) {
                dispatcher.markAvailable(this);                // ... then dispatcher: an alien call under our lock
            }
        }
    }

    static class Dispatcher {
        private final Set<Cab> cabs = new HashSet<>();        // guarded by this
        private final Set<Cab> available = new HashSet<>();   // guarded by this

        synchronized void register(Cab cab) { cabs.add(cab); }

        synchronized void markAvailable(Cab cab) { available.add(cab); }   // lock: dispatcher

        synchronized List<String> snapshot() {                 // lock: dispatcher ...
            List<String> out = new ArrayList<>();
            for (Cab c : cabs) out.add(c.id + "@" + c.location());   // ... then each cab
            return out;
        }
    }

    public static void main(String[] args) throws Exception {
        Dispatcher dispatcher = new Dispatcher();
        Cab cab = new Cab("KA-01", dispatcher);
        dispatcher.register(cab);

        Thread gps = new Thread(() -> {
            for (int i = 0; i < 1_000_000; i++) cab.moveTo(i % 2 == 0 ? "airport" : "mg-road");
        }, "gps-updater");
        Thread ui = new Thread(() -> {
            for (int i = 0; i < 1_000_000; i++) dispatcher.snapshot();
        }, "map-renderer");
        gps.setDaemon(true);
        ui.setDaemon(true);
        gps.start();
        ui.start();
        gps.join(2_000);
        ui.join(500);

        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] ids = mx.findDeadlockedThreads();
        if (ids == null) {
            System.out.println("no deadlock this time (gps alive: " + gps.isAlive() + ")");
            return;
        }
        for (ThreadInfo info : mx.getThreadInfo(ids)) {
            System.out.println(info.getThreadName() + " BLOCKED on " + info.getLockName()
                    + " held by " + info.getLockOwnerName());
        }
    }
}
```

Sample output (hash codes badal sakte hain; mere paanchon runs mein deadlock hua):

```text
gps-updater BLOCKED on CabDispatch$Dispatcher@7c7a06ec held by map-renderer
map-renderer BLOCKED on CabDispatch$Cab@6302bbb1 held by gps-updater
```

Har method akele mein "correct" hai: ek hi `synchronized`, apna hi state. Par `moveTo` ka lock order **cab → dispatcher** hai aur `snapshot` ka **dispatcher → cab**. Cycle do classes mein bati hui hai, toh review mein kisi ko nahi dikhti.

Root cause: lock pakde hue **alien method** call karna, yaani aisa method jiska code tumhare control mein nahi aur jo apne locks le sakta hai: doosri class ka synchronized method, listener/callback, overridable method, Spring ka `publishEvent()` (synchronous listeners isi thread mein, tumhare lock ke andar chalte hain), ya `ConcurrentHashMap.computeIfAbsent` ka lambda (woh bin lock ke andar chalta hai; Javadoc kehta hai mapping function chhota rakho aur map ki doosri mappings update mat karo).

Fix: **open call**, yaani aisi call jo koi lock pakde bina ki jaaye. Lock sirf apna state padhne/likhne ke liye lo, phir lock chhod ke bahar call karo:

```java
import java.util.*;

class OpenCallCab {
    private final String id;
    private final OpenCallDispatcher dispatcher;
    private String location = "depot";                         // guarded by this

    OpenCallCab(String id, OpenCallDispatcher dispatcher) { this.id = id; this.dispatcher = dispatcher; }

    String id() { return id; }

    synchronized String location() { return location; }

    void moveTo(String newLocation) {                          // not synchronized as a whole any more
        boolean reachedAirport;
        synchronized (this) {                                  // lock only to update our own state
            location = newLocation;
            reachedAirport = newLocation.equals("airport");
        }
        if (reachedAirport) {
            dispatcher.markAvailable(this);                    // open call: no lock held here
        }
    }
}

class OpenCallDispatcher {
    private final Set<OpenCallCab> cabs = new HashSet<>();    // guarded by this
    private final Set<OpenCallCab> available = new HashSet<>();

    synchronized void register(OpenCallCab cab) { cabs.add(cab); }
    synchronized void markAvailable(OpenCallCab cab) { available.add(cab); }

    List<String> snapshot() {
        List<OpenCallCab> copy;
        synchronized (this) {                                  // lock only to copy our own state
            copy = new ArrayList<>(cabs);
        }
        List<String> out = new ArrayList<>();
        for (OpenCallCab c : copy) out.add(c.id() + "@" + c.location());   // open calls
        return out;
    }
}
```

Isi logic ke saath same 10-10 lakh iterations wala stress test bina atke 0.4 second mein khatam hua. Trade-off: ab `moveTo` ka "location badlo + dispatcher ko batao" ek atomic unit nahi raha; kuch microseconds ke liye snapshot mein cab airport pe dikh sakti hai par `available` mein nahi. Aksar ye bilkul theek hai. Jahan atomicity sach mein chahiye, wahan dono state ek hi object/lock ke peeche rakho, callback nahi.

## Shakal 3: resource deadlocks

Deadlock sirf locks se nahi hota. Koi bhi **limited resource** jiske liye threads wait karte hain (pool ke threads, DB connections, semaphore permits) wahi chaar shartein poori kar sakta hai.

### Thread-pool starvation deadlock

Bounded pool mein ek task doosra task **usi pool** mein submit karta hai aur uske result ka blocking wait karta hai. Load pe saare workers parents se bhar jaate hain, children queue mein pade rehte hain, aur unhe chalane wala koi worker free nahi:

```java
import java.lang.management.*;
import java.util.*;
import java.util.concurrent.*;

public class PoolStarvation {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);   // bounded: only 2 workers
        CountDownLatch bothBusy = new CountDownLatch(2);          // simulates load: every worker runs a parent

        List<Future<String>> orders = new ArrayList<>();
        for (int i = 1; i <= 2; i++) {
            int orderId = i;
            orders.add(pool.submit(() -> {
                bothBusy.countDown();
                bothBusy.await();
                // The parent needs a child result and submits the child to the SAME pool
                Future<String> price = pool.submit(() -> "price-" + orderId);
                return "order-" + orderId + " " + price.get();   // blocks a worker until the child runs
            }));
        }

        for (Future<String> f : orders) {
            try {
                System.out.println(f.get(1, TimeUnit.SECONDS));
            } catch (TimeoutException e) {
                System.out.println("timed out: both workers wait for children stuck in the queue");
            }
        }
        if (args.length > 0) Thread.sleep(Long.parseLong(args[0]));   // only used to take a thread dump
        System.out.println("findDeadlockedThreads() = "
                + Arrays.toString(ManagementFactory.getThreadMXBean().findDeadlockedThreads()));
        pool.shutdownNow();                                       // interrupts the stuck parents so the JVM can exit
    }
}
```

Output (teeno runs mein same):

```text
timed out: both workers wait for children stuck in the queue
timed out: both workers wait for children stuck in the queue
findDeadlockedThreads() = null
```

Latch sirf "load ke time dono workers parents chala rahe hain" wali situation pakki karta hai; bina latch ke bhi production load pe yahi hota hai. Detector ne `null` diya, kyunki koi lock cycle nahi hai. Dump mein workers aise dikhte hain:

```text
"pool-1-thread-1" #25 ... waiting on condition
   java.lang.Thread.State: WAITING (parking)
	at jdk.internal.misc.Unsafe.park(java.base@25.0.5.1/Native Method)
	- parking to wait for  <0x00000070100fd268> (a java.util.concurrent.FutureTask)
	at java.util.concurrent.locks.LockSupport.park(java.base@25.0.5.1/LockSupport.java:223)
	at java.util.concurrent.FutureTask.awaitDone(java.base@25.0.5.1/FutureTask.java:511)
	at java.util.concurrent.FutureTask.get(java.base@25.0.5.1/FutureTask.java:192)
	at PoolStarvation.lambda$main$0(PoolStarvation.java:18)
	...
	at java.util.concurrent.ThreadPoolExecutor.runWorker(java.base@25.0.5.1/ThreadPoolExecutor.java:1090)
```

Pehchaan: pool ke **saare** workers `FutureTask.get` (ya `CompletableFuture.join`) pe parked, aur queue mein kaam pada hai. `newFixedThreadPool` ki queue unbounded `LinkedBlockingQueue` hai, toh children reject bhi nahi hote, bas chupchaap pade rehte hain.

Fix:

- Dependent kaam ke liye **alag pools** rakho (parent pool aur child pool), taaki child ko hamesha worker mile.
- Pool thread ke andar **block mat karo**: `CompletableFuture` ki `thenCompose`/`thenCombine` chain banao ([chapter 8](#/topic/mt-08)), result aane pe aage ka kaam apne aap chalega.
- Recursive divide-and-conquer ke liye `ForkJoinPool`: uska `join()` wait karte hue doosre tasks khud chala leta hai (work stealing, [chapter 7](#/topic/mt-07)).
- Virtual threads (`Executors.newVirtualThreadPerTaskExecutor()`) mein pool ka size hi nahi, toh ye particular deadlock nahi banta ([chapter 13](#/topic/mt-13)). Par DB connections jaise asli resources ab bhi limited hain, neeche dekho.

### DB connection pool exhaustion

Spring Boot service, HikariCP (default `maximumPoolSize` 10). Har order ek transaction mein save hota hai, aur audit `REQUIRES_NEW` mein:

```java nocheck
@Service
class OrderService {
    private final OrderRepository orders;
    private final AuditService audit;

    @Transactional                                   // connection #1, held until commit
    public void placeOrder(Order order) {
        orders.save(order);
        audit.record(order.getId());                 // suspends tx #1 and needs connection #2
    }
}

@Service
class AuditService {
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(long orderId) { /* insert into audit_log ... */ }
}
```

`REQUIRES_NEW` bahar wala transaction suspend karta hai, par uska connection **chhodta nahi**, aur naye transaction ke liye doosra connection maangta hai. 10 requests ek saath aayi: har ek ke paas connection #1 hai, sab connection #2 ka wait kar rahe hain, pool khaali. Ye hold-and-wait + circular wait hai, resource level pe. Hikari `connectionTimeout` (default 30 second) ke baad sabko `SQLTransientConnectionException` ("Connection is not available, request timed out after ...") milta hai, aur us beech har nayi request bhi line mein lagti hai. HikariCP ki wiki ise **pool-locking** kehti hai aur ek formula deti hai: pool size kam se kam `Tn × (Cm − 1) + 1`, jahan `Tn` = max threads aur `Cm` = ek thread ek saath kitne connections pakadta hai. Yahan `10 × (2 − 1) + 1 = 11`. Behtar fix design ka hai: hot path mein ek thread ko ek hi connection chahiye ho (audit ko same transaction mein likho, ya commit ke baad async bhejo). Transaction propagation detail [spring-09](#/topic/spring-09) mein, Hikari [spring-10](#/topic/spring-10) mein.

## `synchronized` vs `tryLock(timeout)` + back-off

`synchronized` pe atka thread hamesha ke liye atka hai: na timeout, na interrupt (BLOCKED thread interrupt pe nahi jaagta). `ReentrantLock` ke paas teen alag raaste hain ([chapter 4](#/topic/mt-04)):

| Call | Lock busy ho toh | Deadlock mein kya hota hai |
|---|---|---|
| `synchronized` / `lock()` | Wait, hamesha ke liye | Restart tak atka |
| `lockInterruptibly()` | Wait, par interrupt pe `InterruptedException` | Koi (watchdog, cancel) interrupt kare toh thread lock chhod ke nikal sakta hai |
| `tryLock(timeout, unit)` | Timeout tak wait, phir `false` | Thread khud haar maan ke pakde locks chhod deta hai |
| `tryLock()` | Turant `false` | Same, par bina wait; fair lock pe bhi queue tod ke (barge) lock le leta hai |

`tryLock` ka idea: agar doosra lock nahi mila, toh **pehla bhi chhod do** (hold and wait tootta hai), thodi der ruko, phir dobara try karo. Ab lock ordering ki zaroorat nahi:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class TryLockTransfer {
    static class Account {
        final ReentrantLock lock = new ReentrantLock();
        int balance;                                           // guarded by lock
        Account(int balance) { this.balance = balance; }
    }

    static final AtomicLong backOffs = new AtomicLong();

    // No global order: if the second lock does not come in time, release the first one too and retry later
    static boolean transfer(Account from, Account to, int amount, long timeoutMs) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        while (true) {
            if (from.lock.tryLock(1, TimeUnit.MILLISECONDS)) {
                try {
                    if (to.lock.tryLock(1, TimeUnit.MILLISECONDS)) {
                        try {
                            from.balance -= amount;
                            to.balance += amount;
                            return true;
                        } finally {
                            to.lock.unlock();
                        }
                    }
                } finally {
                    from.lock.unlock();                        // never sleep while holding a lock
                }
            }
            if (System.nanoTime() > deadline) return false;    // caller decides: error, retry later, alert
            backOffs.incrementAndGet();
            long pauseMicros = ThreadLocalRandom.current().nextLong(10, 1_000);
            TimeUnit.MICROSECONDS.sleep(pauseMicros);          // RANDOM back-off breaks the symmetry
        }
    }

    public static void main(String[] args) throws Exception {
        Account[] accounts = new Account[5];
        for (int i = 0; i < accounts.length; i++) accounts[i] = new Account(1_000);
        AtomicLong done = new AtomicLong(), gaveUp = new AtomicLong();

        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int w = 0; w < 8; w++) {
                pool.submit(() -> {
                    ThreadLocalRandom rnd = ThreadLocalRandom.current();
                    for (int i = 0; i < 50_000; i++) {
                        Account from = accounts[rnd.nextInt(accounts.length)];
                        Account to = accounts[rnd.nextInt(accounts.length)];
                        if (from == to) continue;
                        if (transfer(from, to, 1, 500)) done.incrementAndGet();
                        else gaveUp.incrementAndGet();
                    }
                    return null;
                });
            }
        }                                                      // close() waits for all tasks (Java 19+)
        int total = 0;
        for (Account a : accounts) total += a.balance;
        System.out.println("transfers = " + done + ", gave up = " + gaveUp
                + ", back-offs = " + backOffs + ", total = " + total);
    }
}
```

Sample output (back-offs ki ginti har run mein alag):

```text
transfers = 319693, gave up = 0, back-offs = 6925, total = 5000
```

Chaar runs mein back-offs 5426 se 10228 ke beech, ek bhi deadlock ya give-up nahi. Paanch rules jo code mein dikh rahe hain:

1. `unlock()` hamesha `finally` mein, aur sirf tab jab `tryLock` ne `true` diya ho.
2. Back-off **lock chhodne ke baad**: lock pakad ke sona baaki sabko rokta hai.
3. **Random** back-off. Fixed delay pe dono threads ek hi rhythm mein retry kar sakte hain (livelock, neeche).
4. Ek **overall deadline**, warna "kabhi na kabhi mil jaayega" infinite loop ban sakta hai. Timeout pe caller ko saaf failure do.
5. Ordering possible ho toh wahi pehli choice hai: simple aur sasta. `tryLock` tab, jab order decide karna mushkil ho (locks runtime pe milte hain, plugins/callbacks), ya jab "atakne se behtar fail hona" chahiye.

::: warn
`tryLock()` (bina timeout) fair lock pe bhi **barge** karta hai: lock free hai toh queue mein khade threads ko skip karke le leta hai (Javadoc mein likha hai). Fairness maanni ho toh `tryLock(0, TimeUnit.SECONDS)` use karo. Fairness ki detail [chapter 4](#/topic/mt-04) mein.
:::

## Deadlock detect karna

### Thread dump: `jstack` aur `jcmd Thread.print`

`synchronized` deadlock ka dump chapter 2 mein dekha tha: threads BLOCKED, `- waiting to lock <X>`, aur end mein `Found one Java-level deadlock`. `ReentrantLock` wala deadlock dump mein alag dikhta hai. Neeche wale `DeadlockWatchdog` demo ka dump, `jcmd <pid> Thread.print -l` se (addresses chhote kiye, kuch frames hataye):

```text
"checkout" #25 ... daemon prio=5 ... waiting on condition
   java.lang.Thread.State: WAITING (parking)
	at jdk.internal.misc.Unsafe.park(java.base@25.0.5.1/Native Method)
	- parking to wait for  <0x...ada8> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)
	...
	at java.util.concurrent.locks.ReentrantLock.lockInterruptibly(java.base@25.0.5.1/ReentrantLock.java:373)
	at DeadlockWatchdog.worker(DeadlockWatchdog.java:15)
	...

   Locked ownable synchronizers:
	- <0x...ad78> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)

Found one Java-level deadlock:
=============================
"checkout":
  waiting for ownable synchronizer 0x...ada8, (a java.util.concurrent.locks.ReentrantLock$NonfairSync),
  which is held by "refund"

"refund":
  waiting for ownable synchronizer 0x...ad78, (a java.util.concurrent.locks.ReentrantLock$NonfairSync),
  which is held by "checkout"
...
Found 1 deadlock.
```

Teen farak yaad rakho:

- State **WAITING (parking)** hai, BLOCKED nahi. "Saare threads BLOCKED dhoondo" wala shortcut `Lock` deadlocks miss karega.
- Thread kaunsa `Lock` **pakde** hue hai, woh stack mein nahi dikhta (monitors ke liye `- locked <X>` hota hai). Uske liye `-l` flag chahiye: `jcmd <pid> Thread.print -l` ya `jstack -l <pid>` har thread ke neeche `Locked ownable synchronizers` section chhaapte hain. Bina `-l` ke bhi `Found one Java-level deadlock` section aata hai, kyunki woh JVM ka apna cycle detection hai.
- Lines "waiting for ownable synchronizer" kehti hain, "waiting to lock monitor" nahi. **Ownable synchronizer** = aisa synchronizer jiska ek owner thread hota hai (`ReentrantLock`, `ReentrantReadWriteLock` ka write lock). `Semaphore` aur `CountDownLatch` ka koi owner nahi hota, isliye unki cycles JVM nahi pakad sakta.

### `ThreadMXBean` se programmatically

`java.lang.management.ThreadMXBean` do methods deta hai: `findMonitorDeadlockedThreads()` (sirf `synchronized` monitors) aur `findDeadlockedThreads()` (monitors **aur** ownable synchronizers). Dono deadlocked thread ids ka array dete hain, ya kuch na mile toh `null`. Neeche program apna hi deadlock banata hai, watchdog loop use pakadta hai, ek "victim" ko interrupt karta hai, aur program khud khatam hota hai:

```java
import java.lang.management.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class DeadlockWatchdog {
    static final ReentrantLock INVENTORY = new ReentrantLock();
    static final ReentrantLock PAYMENT = new ReentrantLock();

    static void worker(String name, Lock first, Lock second, CountDownLatch bothHoldFirst) {
        try {
            first.lockInterruptibly();                 // interruptible: a stuck thread can be told to give up
            try {
                bothHoldFirst.countDown();
                bothHoldFirst.await();                 // make sure the other thread holds its first lock too
                second.lockInterruptibly();            // lock cycle: parks here
                try {
                    System.out.println(name + ": got both locks, work done");
                } finally {
                    second.unlock();
                }
            } finally {
                first.unlock();                        // the victim releases its lock here
            }
        } catch (InterruptedException e) {
            System.out.println(name + ": interrupted, released my lock, will retry later");
        }
    }

    public static void main(String[] args) throws Exception {
        CountDownLatch latch = new CountDownLatch(2);
        Thread checkout = new Thread(() -> worker("checkout", INVENTORY, PAYMENT, latch), "checkout");
        Thread refund = new Thread(() -> worker("refund", PAYMENT, INVENTORY, latch), "refund");
        checkout.setDaemon(true);
        refund.setDaemon(true);
        checkout.start();
        refund.start();

        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            long[] ids = mx.findDeadlockedThreads();   // monitors AND ownable synchronizers (j.u.c locks)
            if (ids != null) {
                System.out.println("findMonitorDeadlockedThreads() = " + mx.findMonitorDeadlockedThreads());
                for (ThreadInfo info : mx.getThreadInfo(ids)) {
                    System.out.println("watchdog: " + info.getThreadName() + " (" + info.getThreadState()
                            + ") waits for " + info.getLockName() + " held by " + info.getLockOwnerName());
                }
                if (args.length > 0) Thread.sleep(Long.parseLong(args[0]));   // only used to take a thread dump
                Thread victim = checkout;              // a real watchdog would log + alert; here we pick a victim
                System.out.println("watchdog: interrupting " + victim.getName());
                victim.interrupt();
                break;
            }
            Thread.sleep(200);                         // poll; the check itself is not cheap
        }
        checkout.join(1_000);
        refund.join(1_000);
        System.out.println("checkout alive: " + checkout.isAlive() + ", refund alive: " + refund.isAlive());
    }
}
```

Sample output (hash codes aur beech ki do lines ka order badal sakta hai):

```text
findMonitorDeadlockedThreads() = null
watchdog: checkout (WAITING) waits for java.util.concurrent.locks.ReentrantLock$NonfairSync@4cc451f2 held by refund
watchdog: refund (WAITING) waits for java.util.concurrent.locks.ReentrantLock$NonfairSync@67d48005 held by checkout
watchdog: interrupting checkout
checkout: interrupted, released my lock, will retry later
refund: got both locks, work done
checkout alive: false, refund alive: false
```

Dhyan do:

- `findMonitorDeadlockedThreads()` ne `null` diya, kyunki is cycle mein koi `synchronized` monitor nahi. Hamesha `findDeadlockedThreads()` use karo.
- Recovery isliye possible hui kyunki workers `lockInterruptibly()` use kar rahe the. Victim ne `finally` mein apna lock chhoda aur doosra thread aage badha: databases bhi deadlock pe yahi karte hain. `synchronized` ya `lock()` hota toh interrupt bekaar jaata; tab sirf restart bachta hai.
- Javadoc ke hisaab se dono methods "troubleshooting ke liye hain, synchronization control ke liye nahi" aur "expensive" ho sakte hain. Production mein kabhi-kabhi (jaise har minute) scheduled check karo, ya ek custom health check banao jo deadlock milne pe log, metric aur alert bheje. Spring Boot Actuator ka `/actuator/threaddump` endpoint (expose karna padta hai) bina SSH ke dump deta hai.
- Javadoc ye bhi kehta hai ki ye methods sirf **platform threads** ki cycles dhoondte hain: **virtual threads** wali cycles nahi milengi. Virtual threads ke liye `jcmd <pid> Thread.dump_to_file -format=json <file>` ([chapter 13](#/topic/mt-13)).

### Detector kya nahi pakadta

"`findDeadlockedThreads()` ne `null` diya, toh deadlock nahi hai" galat conclusion hai. Ye sab hang detector se bahar hain:

- Thread-pool starvation deadlock aur DB connection pool exhaustion (upar).
- `wait`/`notify` ke lost signals: sab WAITING, koi lock cycle nahi (chapter 2 ka `notify` hang).
- Nested monitor lockout aur class initialization deadlock (Trap 7, Trap 8).
- `Semaphore`, `CountDownLatch`, `CyclicBarrier` wali cycles: inka owner thread nahi hota ([chapter 10](#/topic/mt-10)).
- Doosre process ya DB ke saath cycle, virtual threads, aur livelock/starvation (threads chal toh rahe hain).

App hang ho toh is order mein socho:

```mermaid
flowchart TD
    H["App hang: requests time out"] --> D["3 thread dumps lo, 5-10 s ke gap pe"]
    D --> Q1{"Dump mein Found one Java-level deadlock?"}
    Q1 -->|Haan| A1["Lock cycle: lock order ya open calls theek karo"]
    Q1 -->|Nahi| Q2{"Saare pool workers FutureTask.get / join pe parked?"}
    Q2 -->|Haan| A2["Pool starvation: alag pool ya non-blocking chain"]
    Q2 -->|Nahi| Q3{"Threads HikariPool.getConnection pe?"}
    Q3 -->|Haan| A3["Connection pool exhaustion ya slow queries"]
    Q3 -->|Nahi| Q4{"Threads RUNNABLE, CPU high, progress zero?"}
    Q4 -->|Haan| A4["Livelock ya infinite loop"]
    Q4 -->|Nahi| A5["WAITING on monitor: lost signal ya nested monitor"]
```

## Database deadlocks (ek paragraph)

Database mein bhi wahi kahani hai, bas locks rows pe hain. Transaction T1 `UPDATE accounts ... WHERE id = 1` phir `id = 2` karta hai, T2 ulta: dono ek doosre ki row lock ka wait karte hain. Fark ye hai ki DB khud wait-for graph mein cycle dhoondta hai aur ek **victim** transaction rollback kar deta hai: MySQL InnoDB error 1213 ("Deadlock found when trying to get lock; try restarting transaction") deta hai aur aam taur pe chhota transaction (kam rows badle hue) victim banata hai; PostgreSQL `deadlock_timeout` (default 1 second) ke baad check karta hai aur "deadlock detected" (SQLSTATE `40P01`) deta hai, aur kaunsa transaction abort hoga iska docs bharosa karne ko mana karte hain. Spring ise `PessimisticLockingFailureException` family (jaise `CannotAcquireLockException`) mein translate karta hai. App ki taraf se teen kaam: rows **ek hi order** mein lock karo (`SELECT ... WHERE id IN (...) ORDER BY id FOR UPDATE`), transactions chhote rakho (transaction ke andar HTTP call nahi), aur deadlock victim ko **poore transaction** ke saath random back-off se retry karo (retry transaction ke bahar wrap ho, andar nahi; Spring Framework 7 ka built-in `@Retryable`, [spring-18](#/topic/spring-18)). Locks aur isolation levels ki poori detail SQL track ke [Locks & deadlocks](#/topic/sql-15) theory chapter mein ([SQL track](#/track/sql)).

## Livelock: sab busy, kaam zero

Livelock mein threads blocked nahi hain, RUNNABLE hain, CPU jal raha hai, par kaam aage nahi badhta, kyunki har thread doosre ko dekh ke apna kadam wapas le leta hai. Classic misaal: corridor mein do polite log aamne-saamne. Tum left hote ho, woh bhi (tumhari taraf ka) left hota hai; dono right, phir dono left... dono chal rahe hain, koi aage nahi ja raha.

Code mein ye "polite" `tryLock` se aata hai: lock na mile toh apna lock chhodo aur **turant** dobara try karo. Do threads, opposite order, bina back-off ke:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class Livelock {
    static final ReentrantLock A = new ReentrantLock();
    static final ReentrantLock B = new ReentrantLock();
    static volatile boolean stop;

    static void spin(long micros) {                          // simulate work without giving up the CPU
        long end = System.nanoTime() + micros * 1_000;
        while (System.nanoTime() < end) Thread.onSpinWait();
    }

    static void worker(Lock first, Lock second, boolean randomBackOff, AtomicLong jobs, AtomicLong failures) {
        while (!stop) {
            first.lock();
            try {
                spin(50);                                    // prepare something under the first lock
                if (second.tryLock()) {                      // polite: never block on the second lock
                    try {
                        spin(10);
                        jobs.incrementAndGet();
                        continue;
                    } finally {
                        second.unlock();
                    }
                }
            } finally {
                first.unlock();
            }
            failures.incrementAndGet();                      // could not get both: release and retry
            if (randomBackOff) spin(ThreadLocalRandom.current().nextLong(0, 200));
        }
    }

    static void run(boolean randomBackOff) throws Exception {
        stop = false;
        AtomicLong jobs = new AtomicLong(), failures = new AtomicLong();
        Thread t1 = new Thread(() -> worker(A, B, randomBackOff, jobs, failures));
        Thread t2 = new Thread(() -> worker(B, A, randomBackOff, jobs, failures));   // opposite order
        t1.start(); t2.start();
        Thread.sleep(1_000);
        stop = true;
        t1.join(); t2.join();
        System.out.println((randomBackOff ? "random back-off" : "no back-off    ")
                + ": jobs done = " + jobs + ", failed attempts = " + failures);
    }

    public static void main(String[] args) throws Exception {
        run(false);
        run(true);
    }
}
```

Sample output (1 second per mode):

```text
no back-off    : jobs done = 13, failed attempts = 39997
random back-off: jobs done = 13663, failed attempts = 7724
```

Paanch runs mein bina back-off ke 13 se 28 jobs, lagbhag 40,000 failed attempts per second; random back-off ke saath ~13,700 jobs. Bina back-off ke dono threads lockstep mein chalte hain: dono apna pehla lock lete hain, dono ka `tryLock` fail, dono chhodte hain, dono turant phir se apna pehla lock le lete hain. Deadlock nahi hua (koi thread atka nahi, `findDeadlockedThreads()` kuch nahi dega), par throughput lagbhag zero aur CPU 100%. Thread dump mein bhi dono RUNNABLE dikhenge, isliye livelock pakadna deadlock se mushkil hai: lagatar dumps mein same retry loop aur "failed attempts" jaise metrics dekhne padte hain.

Fix: **symmetry todo**. Random back-off (jitter) sabse common hai: ek thread pehle jaagta hai aur dono locks le leta hai. Mere run mein fixed 100 µs back-off ne bhi kaam kiya, kyunki OS timing ke jitter ne rhythm tod di, par woh luck pe tika hai: same fixed delay ke saath retry karne wale bahut saare clients ek hi rhythm mein phas sakte hain. Doosre tareeke: lock ordering (tab `tryLock` ki zaroorat hi nahi), ya priority/tie-break (chhoti id wala jeetega).

Real duniya ke livelocks:

- **Retry storm**: service down hui, hazaron clients fixed interval pe retry karte hain, har wave service ko phir gira deti hai. Isliye exponential back-off **with jitter** standard practice hai (Resilience4j retry, [spring-14](#/topic/spring-14)).
- **Poison message**: consumer ek message process nahi kar pata, exception, message wapas queue mein, phir wahi message, phir exception... consumer busy, baaki messages ruke hue. Fix: max retries ke baad dead-letter queue (DLQ) ([spring-15](#/topic/spring-15)).
- Optimistic locking/CAS retry loops jo heavy contention pe baar-baar fail hote hain ([chapter 5](#/topic/mt-05)).

## Starvation: kuch threads ko baari hi nahi milti

Starvation mein system chal raha hai, kaam bhi ho raha hai, par **kisi ek** thread ko resource lagatar nahi milta. Wajahein:

- **Unfair locks**: `synchronized` koi fairness guarantee nahi deta, aur `ReentrantLock` default non-fair hai. Lock free hote hi jo thread us pal maang raha hai (aksar wahi jisne abhi chhoda) le leta hai, queue mein soya thread jaagne tak late ho chuka hota hai.
- **Greedy thread**: lock ke andar lamba kaam, ya chhodte hi loop mein turant dobara maangna.
- **Readers vs writers**: lagatar aate readers write lock ko kabhi free nahi hone dete. Haath se banaya "readers count" wala lock writers ko pakka bhookha maarta hai. JDK ka non-fair `ReentrantReadWriteLock` ek heuristic rakhta hai: agar queue ke head pe writer khada dikh raha hai toh naya reader block hoga. Source code ka comment khud kehta hai ki ye "only a probabilistic effect" hai, guarantee nahi.
- **Thread pool head-of-line blocking**: lambe reports ne saare workers pakad liye, chhote fast requests queue mein bhookhe.

Demo: 4 threads, har ek lock leta hai, 20 µs kaam karta hai, chhodta hai, aur turant dobara maangta hai. 1 second mein kisko kitni baar lock mila:

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class Starvation {
    static volatile boolean stop;

    static void spin(long micros) {
        long end = System.nanoTime() + micros * 1_000;
        while (System.nanoTime() < end) Thread.onSpinWait();
    }

    static void run(String label, Lock lock) throws Exception {
        stop = false;
        int n = 4;
        long[] counts = new long[n];
        Thread[] ts = new Thread[n];
        for (int i = 0; i < n; i++) {
            int me = i;
            ts[i] = new Thread(() -> {
                while (!stop) {
                    lock.lock();
                    try {
                        spin(20);                             // short critical section
                        counts[me]++;                         // only this thread writes counts[me]
                    } finally {
                        lock.unlock();
                    }                                         // greedy: immediately asks for the lock again
                }
            });
        }
        for (Thread t : ts) t.start();
        Thread.sleep(1_000);
        stop = true;
        for (Thread t : ts) t.join();                         // join makes counts[] visible to main
        System.out.println(label + " " + Arrays.toString(counts));
    }

    public static void main(String[] args) throws Exception {
        run("non-fair ReentrantLock:", new ReentrantLock());
        run("fair ReentrantLock:    ", new ReentrantLock(true));
    }
}
```

Sample output:

```text
non-fair ReentrantLock: [75, 62, 48089, 151]
fair ReentrantLock:     [11400, 11399, 11398, 11397]
```

Teen runs mein non-fair distribution har baar tedha tha (ek run mein `[8402, 111, 1455, 38452]`), fair hamesha lagbhag barabar. Toh fair lock lagao aur baat khatam? Nahi. Fair lock har unlock pe lock queue ke agle thread ko deta hai, jise pehle jagana padta hai (context switch). Javadoc kehta hai fair locks ka overall throughput kam hota hai, "often much slower". Yahi program critical section lagbhag khaali (`spin(0)`) karke chalaya: non-fair ne 1 second mein ~2.5 crore acquisitions kiye, fair ne ~3.2 lakh, yaani ~75 guna kam. Fair lock tab lo jab sach mein ordering/fairness chahiye; aam taur pe behtar ilaaj greedy design theek karna hai.

**Priorities starvation fix nahi karti.** `setPriority()` scheduler ko sirf hint hai: Linux pe HotSpot default settings mein Java priorities practically ignore hoti hain ([chapter 1](#/topic/mt-01)), virtual thread ki priority hamesha `NORM_PRIORITY` rehti hai, aur lock ka starvation CPU scheduling ka masla hai hi nahi: high priority wala thread bhi lock queue mein utna hi peeche khada hai. Jahan priority asar karti hai wahan ulta low-priority threads ko bhookha maar sakti hai. Effective Java ki seedhi salah: thread scheduler pe correctness mat tikao.

Starvation ke fixes: critical section chhota (kaam lock ke bahar), ek baar lock pe kaam ki limit (batch ke beech lock chhodo), jahan zaroori ho fair lock ya FIFO `BlockingQueue` ([chapter 9](#/topic/mt-09)), aur alag kaam ke liye alag pools (**bulkhead**: reports ka pool alag, checkout ka alag).

## Dining philosophers

Paanch philosophers gol table pe, har do ke beech ek fork, khaane ke liye dono taraf ke forks chahiye. Sab ek saath "pehle left fork" uthayein toh har ek ke paas ek fork, sab right wale ka wait: chaaron Coffman shartein, cycle of 5. Ye problem interview mein isliye pasand hai kyunki har solution ek shart todta hai:

| Solution | Kaunsi shart tooti | Note |
|---|---|---|
| **Resource ordering**: har philosopher pehle chhota-numbered fork uthaye | Circular wait | Aakhri philosopher (forks 4 aur 0) ulta order lega. Simple aur sabse common |
| **Waiter / arbitrator**: `Semaphore(N - 1)`, ek waqt pe max 4 log forks uthane ki koshish karein | Circular wait (cycle ke liye saare 5 chahiye) | Kam se kam ek ko dono forks milte hain |
| **`tryLock` + random back-off**: doosra fork na mile toh pehla rakh do | Hold and wait | Bina randomness ke livelock |
| Sab forks ek global lock se | Hold and wait (ek hi resource) | Deadlock-free, par sirf ek philosopher ek waqt pe khaata hai |

```java
import java.lang.management.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class Philosophers {
    static final int N = 5;

    static void dine(String label, boolean ordered) throws InterruptedException {
        ReentrantLock[] forks = new ReentrantLock[N];
        for (int i = 0; i < N; i++) forks[i] = new ReentrantLock();
        AtomicInteger meals = new AtomicInteger();
        Thread[] ps = new Thread[N];
        for (int i = 0; i < N; i++) {
            int left = i, right = (i + 1) % N;
            // naive: everyone picks the left fork first -> a possible cycle of 5
            // ordered: everyone picks the LOWER-numbered fork first -> philosopher 4 picks fork 0 first
            int first = ordered ? Math.min(left, right) : left;
            int second = ordered ? Math.max(left, right) : right;
            ps[i] = new Thread(() -> {
                for (int m = 0; m < 1_000; m++) {
                    forks[first].lock();
                    try {
                        Thread.onSpinWait();                   // a tiny gap between the two forks
                        forks[second].lock();
                        try {
                            meals.incrementAndGet();           // eating
                        } finally {
                            forks[second].unlock();
                        }
                    } finally {
                        forks[first].unlock();
                    }
                }
            }, label + "-philosopher-" + i);
            ps[i].setDaemon(true);
            ps[i].start();
        }
        long deadline = System.currentTimeMillis() + 2_000;
        for (Thread p : ps) p.join(Math.max(1, deadline - System.currentTimeMillis()));
        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] stuck = mx.findDeadlockedThreads();
        int mine = 0;
        if (stuck != null) {
            for (ThreadInfo t : mx.getThreadInfo(stuck)) {
                if (t.getThreadName().startsWith(label)) mine++;
            }
        }
        System.out.println(label + ": meals = " + meals + "/" + (N * 1_000)
                + (mine > 0 ? ", DEADLOCK (" + mine + " philosophers stuck)" : ", everyone finished"));
    }

    public static void main(String[] args) throws Exception {
        dine("naive", false);
        dine("ordered", true);
    }
}
```

Sample output (naive ki meals ginti har run mein alag):

```text
naive: meals = 146/5000, DEADLOCK (5 philosophers stuck)
ordered: meals = 5000/5000, everyone finished
```

Das runs mein naive har baar 100-200 meals ke andar paanchon ke cycle mein atka; ordered ne har baar 5000/5000 khatam kiya. Fark sirf ek philosopher ke fork uthane ke order ka hai. Semaphore waiter, `tryLock` version aur interview-style poora code [chapter 14](#/topic/mt-14) mein.

## Production checklist: liveness bugs se bachao

1. **Ek waqt pe ek lock**, jahan ho sake. Do locks chahiye hi toh ek **documented global order** (id, phir identity hash, phir tie lock), aur code mein comment.
2. **Lock pakde hue alien code mat chalao**: listeners, callbacks, overridable methods, `publishEvent`, doosri service ka synchronized method. Open calls use karo.
3. **Lock scope chhota**: lock ke andar I/O, HTTP/DB call, `Thread.sleep`, logging-heavy kaam nahi. Lock ke andar sirf state padho/likho.
4. **Timeouts har jagah**: `tryLock(timeout)`, `future.get(timeout)`, `BlockingQueue.offer/poll(timeout)`, Hikari `connectionTimeout`, HTTP client timeouts. Timeout deadlock nahi rokta, par hamesha ke hang ko ek saaf error mein badal deta hai.
5. **Back-off with jitter** har retry loop mein, aur max attempts.
6. **Pool tasks ke andar usi pool ke kaam ka blocking wait nahi**. Dependent stages: `CompletableFuture` chains, ya alag pools.
7. **Ek thread, ek connection**: `REQUIRES_NEW` aur nested transactions ka hisaab pool size mein lagao.
8. **High-level utilities** low-level locks se pehle: `ConcurrentHashMap`, `BlockingQueue`, atomics, executors. In mein locks andar hain aur ek doosre ke locks nahi pakadte. Interviewers bhi yahi sunna chahte hain ([chapter 9](#/topic/mt-09), [chapter 10](#/topic/mt-10)).
9. **Observability**: threads ke naam do, deadlock check scheduled job/health check mein, `/actuator/threaddump`, pool metrics (active, pending, Hikari waiting). Hang ke time 3 dumps.
10. **Stress test**: concurrency code ko 8-16 threads aur random inputs se minutes tak chalao; upar ka `TransferStress` jaisa test 3 second mein bug pakad leta hai.

::: interview
"Deadlock kaise prevent karoge?" ka strong jawab: "Pehle Coffman ki chaar shartein: mutual exclusion, hold and wait, no preemption, circular wait. Practically main circular wait todta hoon: saare code paths locks ek global order mein lete hain, jaise account id, aur equal ids pe identity hash plus tie lock. Jahan order possible nahi, wahan `tryLock` timeout ke saath, fail pe saare locks chhod ke random back-off se retry, aur ek overall deadline. Saath mein lock ke andar alien calls ya I/O nahi, aur bounded pools mein same-pool tasks ka blocking wait nahi. Detection ke liye thread dumps aur `ThreadMXBean.findDeadlockedThreads()`, par woh pool starvation ya livelock nahi pakadta."
:::

## Interview traps: "kya ho sakta hai?"

Pehle khud socho, phir answer padho.

### Trap 1: deadlock dhoondo

```java
class Wallet {
    private int balance = 100;

    synchronized void sendTo(Wallet other, int amount) {
        balance -= amount;
        other.receive(amount);
    }

    synchronized void receive(int amount) {
        balance += amount;
    }
}
```

Thread 1: `a.sendTo(b, 10)`. Thread 2: `b.sendTo(a, 10)`. Kya ho sakta hai?

**Answer: deadlock.** Do locks dikhte hi nahi, par hain: `synchronized` method `this` ka lock leta hai, aur `other.receive()` doosra synchronized method hai jo `other` ka lock leta hai. Thread 1: lock(a) → lock(b); thread 2: lock(b) → lock(a). Fix: `receive` ko lock ke bahar call karna ya dono balances ek ordered transfer method mein badalna (`TransferStress` ka `transferOrdered`). Interview tip: snippet mein har synchronized method call ko "is waqt main kaunse locks pakde hoon?" se trace karo.

### Trap 2: `tryLock` hai, toh safe hai na?

```java
import java.util.concurrent.locks.*;

class PoliteTransfer {
    static void transfer(Lock from, Lock to, Runnable work) {
        while (true) {
            if (from.tryLock()) {
                try {
                    if (to.tryLock()) {
                        try {
                            work.run();
                            return;
                        } finally {
                            to.unlock();
                        }
                    }
                } finally {
                    from.unlock();
                }
            }
            // retry immediately
        }
    }
}
```

**Answer: deadlock nahi hoga, par livelock ho sakta hai.** Do threads `transfer(A, B)` aur `transfer(B, A)` lockstep mein chalein toh dono pehla lock lete hain, doosra fail, dono chhodte hain, dono turant phir se: CPU 100%, progress lagbhag zero (upar ke demo mein 1 second mein 13 jobs). Teen kami: koi back-off nahi, koi randomness nahi, koi deadline nahi. Fix: random back-off + overall timeout, ya seedha lock ordering.

### Trap 3: single-thread executor, task ke andar task

```java
import java.util.concurrent.*;

class ReportService {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    String buildReport() throws Exception {
        return executor.submit(() -> {
            Future<String> header = executor.submit(() -> "header");   // same executor
            return header.get() + " + body";
        }).get();
    }
}
```

**Answer: `buildReport()` hamesha ke liye atak jaayega.** Akela worker outer task chala raha hai aur `header.get()` pe parked hai; inner task queue mein hai aur use chalane wala koi worker nahi. Ye thread-pool starvation deadlock ka sabse chhota roop hai (pool size 1). `findDeadlockedThreads()` `null` dega aur dump mein koi "Found one Java-level deadlock" nahi hoga, bas worker `FutureTask.get` pe WAITING (parking). Fix: inner kaam seedha call karo, alag executor, ya `CompletableFuture` chain.

### Trap 4: `hashCode()` se lock order

```java
class Account {
    final String id;
    int balance;                                  // guarded by this
    Account(String id) { this.id = id; }
}

class Bank {
    static void transfer(Account from, Account to, int amount) {
        Account first = from.id.hashCode() <= to.id.hashCode() ? from : to;   // "global order"
        Account second = first == from ? to : from;
        synchronized (first) {
            synchronized (second) {
                from.balance -= amount;
                to.balance += amount;
            }
        }
    }
}
```

Accounts ki ids `"Aa"` aur `"BB"` hain. Kya ho sakta hai?

**Answer: deadlock.** `"Aa".hashCode()` aur `"BB".hashCode()` dono `2112` hain (maine chala ke dekha). Tie pe `<=` hamesha `from` ko pehle rakhta hai, toh `transfer(aa, bb)` ka order aa → bb aur `transfer(bb, aa)` ka bb → aa: wahi dynamic lock order wapas. Hash ek total order nahi hai. Fix: unique key (`id.compareTo`) se order, aur full tie pe tie lock. Overridden `hashCode()` toh aur bura hai: mutable fields pe based ho toh order hi badal sakta hai.

### Trap 5: read lock se write lock "upgrade"

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class UpgradeTrap {
    static final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
    static final Map<String, String> cache = new HashMap<>();     // guarded by rw

    static String get(String key) throws InterruptedException {
        rw.readLock().lock();
        try {
            String v = cache.get(key);
            if (v == null) {
                // "upgrade" to the write lock while still holding the read lock
                if (!rw.writeLock().tryLock(1, TimeUnit.SECONDS)) {   // with lock() this would wait forever
                    return "STUCK: cannot get the write lock while holding the read lock";
                }
                try {
                    v = "value-of-" + key;
                    cache.put(key, v);
                } finally {
                    rw.writeLock().unlock();
                }
            }
            return v;
        } finally {
            rw.readLock().unlock();
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println(get("user:42"));
    }
}
```

**Answer: `STUCK: cannot get the write lock while holding the read lock`**, ek hi thread mein, bina kisi doosre thread ke. Write lock tab milta hai jab koi read lock na pakde ho, aur yahan read lock khud isi thread ke paas hai. `ReentrantReadWriteLock` ka Javadoc saaf kehta hai: write → read downgrade possible hai, read → write upgrade **nahi**. Asli code mein `writeLock().lock()` hota hai, toh thread hamesha ke liye atakta hai: ek thread ka self-deadlock. Fix: read lock chhodo, write lock lo, aur condition **dobara check** karo (beech mein kisi aur ne value daal di ho). Ya `ConcurrentHashMap.computeIfAbsent`.

### Trap 6: priority badha do, starvation khatam?

```java
class StarvedWorker {
    static void start(Runnable work) {
        Thread worker = new Thread(work, "report-writer");
        worker.setPriority(Thread.MAX_PRIORITY);     // "now it will surely get the lock"
        worker.start();
    }
}
```

**Answer: nahi.** Priority sirf OS scheduler ko hint hai, Linux pe HotSpot default settings mein practically ignore hoti hai, aur virtual threads pe `setPriority` ka asar hi nahi. Upar se lock ka starvation CPU time ka masla nahi: lock free hone pe jo thread us pal maang raha hai woh barge karta hai, priority kuch nahi badalti. Fix design mein: chhote critical sections, greedy loop ke beech lock chhodna, fair lock ya queue.

### Trap 7: `wait()` do locks ke andar

```java
import java.lang.management.*;
import java.util.*;

public class NestedMonitor {
    static final Object outer = new Object();
    static final Object inner = new Object();
    static boolean ready;                               // guarded by inner

    public static void main(String[] args) throws Exception {
        Thread waiter = new Thread(() -> {
            synchronized (outer) {
                synchronized (inner) {
                    try {
                        while (!ready) inner.wait();    // releases inner only; outer stays locked
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
            System.out.println("waiter: done");
        }, "waiter");
        Thread signaller = new Thread(() -> {
            synchronized (outer) {                      // blocks: waiter still owns outer
                synchronized (inner) {
                    ready = true;
                    inner.notifyAll();
                }
            }
        }, "signaller");
        waiter.setDaemon(true);
        signaller.setDaemon(true);
        waiter.start();
        Thread.sleep(100);
        signaller.start();
        waiter.join(1_000);
        System.out.println("waiter = " + waiter.getState() + ", signaller = " + signaller.getState()
                + ", findDeadlockedThreads() = "
                + Arrays.toString(ManagementFactory.getThreadMXBean().findDeadlockedThreads()));
    }
}
```

**Answer: `waiter = WAITING, signaller = BLOCKED, findDeadlockedThreads() = null`** (har run mein). Isse **nested monitor lockout** kehte hain: `inner.wait()` sirf `inner` chhodta hai, `outer` waiter ke paas hi rehta hai. Signaller ko jagane ke liye pehle `outer` chahiye, jo kabhi free nahi hoga. Detector ke liye ye cycle nahi hai (waiter kisi lock ke liye "wait to lock" nahi kar raha, woh wait set mein hai), toh report nahi hota. Fix: `wait()` sirf ek lock pakad ke karo, ya `BlockingQueue`/`Condition` jaisa higher-level tool.

### Trap 8: do classes ke static initializers

```java
import java.lang.management.*;
import java.util.*;

public class ClassInitDeadlock {
    static class Currency {
        static final Currency INR;
        static {
            sleepQuietly(200);                 // widen the window
            INR = new Currency();
            System.out.println("Currency ready, default fx = " + FxRates.DEFAULT);   // needs FxRates
        }
    }

    static class FxRates {
        static final double DEFAULT;
        static {
            sleepQuietly(200);
            DEFAULT = 83.0;
            System.out.println("FxRates ready, base = " + Currency.INR);            // needs Currency
        }
    }

    static void sleepQuietly(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    public static void main(String[] args) throws Exception {
        Thread t1 = new Thread(() -> System.out.println(Currency.INR), "init-currency");
        Thread t2 = new Thread(() -> System.out.println(FxRates.DEFAULT), "init-fx");
        t1.setDaemon(true);
        t2.setDaemon(true);
        t1.start();
        t2.start();
        t1.join(1_500);
        System.out.println("t1 = " + t1.getState() + ", t2 = " + t2.getState()
                + ", findDeadlockedThreads() = "
                + Arrays.toString(ManagementFactory.getThreadMXBean().findDeadlockedThreads()));
    }
}
```

**Answer: `t1 = RUNNABLE, t2 = RUNNABLE, findDeadlockedThreads() = null`, aur dono hamesha ke liye atke.** JVM har class ko ek initialization lock ke andar exactly once initialize karta hai ([chapter 3](#/topic/mt-03) ka holder idiom isi pe tika hai). t1 `Currency` initialize kar raha hai aur `FxRates` chahiye; t2 `FxRates` initialize kar raha hai aur `Currency` chahiye: class-init locks ki cycle. Dump mein dono `java.lang.Thread.State: RUNNABLE` dikhte hain, saath mein `- waiting on the Class initialization monitor for ClassInitDeadlock$FxRates` line, aur koi "Found one Java-level deadlock" nahi. Ek thread mein ye cycle nahi atakti (woh apni hi in-progress class ko dekh leta hai, bas half-initialized values milti hain). Fix: static initializers mein doosri classes ke statics pe circular dependency mat rakho, aur `static {}` mein bhaari kaam (DB, network, doosre threads ka wait) nahi.

::: card
@q Safety aur liveness mein kya farak hai?
@a Safety: "kuch galat kabhi nahi hoga" (race, lost update, invariant tootna nahi). Liveness: "jo hona chahiye woh aakhir mein hoga" (har thread progress karega). Deadlock, livelock aur starvation liveness failures hain. Safety ke liye locks badhao toh liveness ka risk badhta hai, isliye dono saath mein sochne padte hain.
:::

::: card
@q Deadlock ki chaar Coffman conditions kya hain?
@a Mutual exclusion (resource ek waqt pe ek thread ke paas), hold and wait (ek pakad ke doosre ka wait), no preemption (resource cheena nahi ja sakta), circular wait (wait ki cycle). Chaaron ek saath sach hon tabhi deadlock hota hai; koi ek bhi todo toh deadlock impossible.
:::

::: card
@q Har Coffman condition ko Java mein kaise todoge?
@a Mutual exclusion: sharing hatao (immutable objects, thread confinement, atomics/CAS). Hold and wait: saare locks ek saath lo ya ek coarse lock, ya `tryLock` fail pe pakde locks chhodo. No preemption: thread khud chhode, `tryLock(timeout)` ya `lockInterruptibly()`. Circular wait: global lock ordering. Practically sabse zyada ordering aur `tryLock` + back-off use hote hain.
:::

::: card
@q Dynamic lock-order deadlock kya hai aur kaise fix karoge?
@a Code mein order fixed dikhta hai ("pehle from, phir to"), par asli order arguments pe depend karta hai: `transfer(a, b)` aur `transfer(b, a)` ulta order banate hain. Fix: arguments se independent global order, jaise account id compare karke chhoti id pehle; id barabar ho toh `System.identityHashCode`, aur woh bhi barabar ho toh ek extra tie lock pehle lo.
:::

::: card
@q Lock ordering mein tie-breaking kyun chahiye?
@a Order total hona chahiye. Same id ke do alag objects ho sakte hain (DB ki same row do baar load hui), aur identity hash 32-bit hai, unique nahi. Tie pe order undefined hai toh do threads ulta order le sakte hain. Tie lock se ek waqt pe ek hi thread tied pair lock karta hai, toh cycle nahi banti. `hashCode()` (overridden) se order mat karo: collisions normal hain ("Aa"/"BB") aur mutable ho sakta hai.
:::

::: card
@q Alien method aur open call kya hain?
@a Alien method woh call hai jiska code tumhare control mein nahi aur jo apne locks le sakta hai: doosri class ka synchronized method, listener, callback, overridable method, `publishEvent`. Lock pakad ke alien call karna cooperating-objects deadlock ka raasta hai (cab → dispatcher aur dispatcher → cab). Open call = lock chhod ke call karna: lock sirf apna state copy/update karne ke liye lo.
:::

::: card
@q Thread-pool starvation deadlock kya hai?
@a Bounded pool mein task usi pool mein subtask submit karke uska `get()`/`join()` karta hai. Load pe saare workers parents se bhar jaate hain, children queue mein pade rehte hain, koi worker free nahi. Pool size 1 pe har baar. Detector nahi pakadta (koi lock cycle nahi); dump mein saare workers `FutureTask.get` pe parked. Fix: alag pools, non-blocking `CompletableFuture` chains, ForkJoin ka work-stealing `join`, ya virtual threads.
:::

::: card
@q DB connection pool deadlock (pool-locking) kaise hota hai?
@a Thread ek connection pakad ke doosra maangta hai, jaise `@Transactional` ke andar `REQUIRES_NEW` (bahar wala connection suspend hota hai, release nahi). Max 10 connections aur 10 aisi requests: sab ek pakde, sab doosre ka wait. Hikari `connectionTimeout` (default 30 s) ke baad exceptions. Pool size kam se kam `Tn × (Cm − 1) + 1`; behtar: ek thread ko ek hi connection chahiye ho.
:::

::: card
@q Deadlock ke against `synchronized` aur `tryLock(timeout)` mein kya farak hai?
@a `synchronized`/`lock()` pe atka thread hamesha atka rehta hai, interrupt bhi nahi sunta; sirf restart. `lockInterruptibly()` interrupt pe nikal sakta hai, toh watchdog victim chun sakta hai. `tryLock(timeout)` thread ko khud haar maanne deta hai: doosra lock na mile toh pehla chhodo, random back-off, retry, aur overall deadline. Ye hold and wait / no preemption todta hai.
:::

::: card
@q Thread dump mein deadlock kaise pehchanoge?
@a `jcmd <pid> Thread.print` ya `jstack <pid>`, 3 dumps gap pe. End mein JVM `Found one Java-level deadlock` section likhta hai: kaun kis lock ka wait kar raha hai aur woh kiske paas hai. `synchronized`: BLOCKED (on object monitor), `- locked`/`- waiting to lock`. `ReentrantLock`: WAITING (parking), "waiting for ownable synchronizer"; held locks dekhne ke liye `-l` flag (Locked ownable synchronizers).
:::

::: card
@q `findDeadlockedThreads()` aur `findMonitorDeadlockedThreads()` mein kya farak hai?
@a Dono `ThreadMXBean` ke methods hain, deadlocked thread ids ya `null` dete hain. Monitor wala sirf `synchronized` cycles pakadta hai; `findDeadlockedThreads()` monitors aur ownable synchronizers (`ReentrantLock`, RW write lock) dono. Javadoc: troubleshooting ke liye hai, expensive ho sakta hai, aur sirf platform threads; virtual threads wali cycles nahi milti.
:::

::: card
@q Kaun se hang JVM ka deadlock detector nahi pakadta?
@a Thread-pool starvation, DB connection pool exhaustion, `wait`/`notify` lost signals, nested monitor lockout, class initialization deadlock, `Semaphore`/`CountDownLatch`/`CyclicBarrier` cycles (inka owner thread nahi hota), DB ya doosre process ke saath cycles, virtual threads, aur livelock/starvation. `null` ka matlab "lock cycle nahi", "hang nahi" nahi.
:::

::: card
@q Database deadlock mein kya hota hai aur app ko kya karna chahiye?
@a DB wait-for graph mein cycle dhoondta hai aur ek victim transaction rollback karta hai (MySQL error 1213, PostgreSQL SQLSTATE 40P01). Spring ise `PessimisticLockingFailureException` family mein translate karta hai. App: rows ek hi order mein lock karo (`ORDER BY id FOR UPDATE`), transactions chhote rakho, aur victim ko poore transaction ke saath random back-off se retry karo.
:::

::: card
@q Livelock kya hai, aur deadlock se kaise alag hai?
@a Livelock mein threads blocked nahi, RUNNABLE hain aur CPU jal raha hai, par ek doosre ko react karte rehte hain aur kaam aage nahi badhta (corridor ke do polite log). Deadlock mein threads so rahe hote hain, CPU ~0. Example: `tryLock` fail pe lock chhod ke turant retry, poison message ka infinite redelivery, retry storms. Fix: random back-off (jitter), max retries, ya ordering. Detector livelock nahi pakadta.
:::

::: card
@q Starvation kya hai aur iski wajahein kya hain?
@a System chal raha hai par kisi thread ko resource lagatar nahi milta. Wajahein: unfair locks (`synchronized`, default `ReentrantLock` barging), greedy thread jo lock lamba pakde ya turant dobara le, readers jo writers ko rok dein, pool ke saare workers lambe tasks mein. Fix: chhote critical sections, fair lock ya FIFO queue jahan zaroori, bulkhead pools.
:::

::: card
@q Fair lock kab use karoge aur uski cost kya hai?
@a `new ReentrantLock(true)` lock ko lagbhag arrival order mein deta hai, toh starvation nahi. Cost: har handoff pe agla thread jagana padta hai, throughput kaafi gir jaata hai (mere test mein khaali critical section pe ~75 guna kam). Default non-fair rakho; fair tab jab ordering business requirement ho ya starvation measured problem ho. Note: `tryLock()` bina timeout fair lock pe bhi barge karta hai.
:::

::: card
@q Thread priority badhane se starvation kyun theek nahi hoti?
@a Priority OS ko sirf hint hai; Linux pe HotSpot default mein practically ignore, virtual threads ki priority hamesha `NORM_PRIORITY`. Lock starvation CPU scheduling ka nahi, lock handoff ka masla hai: high priority thread bhi lock queue mein peeche khada rehta hai. Ulta low-priority threads bhookhe mar sakte hain. Correctness kabhi scheduler pe mat tikao.
:::

::: card
@q Dining philosophers ke solutions kaunse hain?
@a (1) Resource ordering: har philosopher pehle chhota-numbered fork uthaye; aakhri wala ulta order leta hai, circular wait tootta hai. (2) Waiter: `Semaphore(N-1)`, max 4 log ek saath try karein, toh kam se kam ek ko dono forks milenge. (3) `tryLock` + random back-off: hold and wait tootta hai, bina randomness ke livelock. (4) Ek global lock: safe par parallelism zero.
:::

::: card
@q Production mein deadlock ho gaya. Ab kya karoge?
@a Pehle evidence: 3 thread dumps (`jcmd Thread.print -l` ya `/actuator/threaddump`), phir restart, kyunki JVM `synchronized` deadlock tod nahi sakta (`Thread.stop()` ab `UnsupportedOperationException` deta hai). Dump se cycle aur code paths nikaalo, lock ordering/open calls se fix, stress test likho. Aage ke liye: scheduled `findDeadlockedThreads()` check + alert, aur jahan recovery chahiye wahan `lockInterruptibly()`/`tryLock(timeout)`.
:::

::: quiz
@q Saare threads account id ke order mein locks lete hain. Ye Coffman ki kaunsi condition todta hai?
@options
- Mutual exclusion
- Hold and wait
- No preemption
- Circular wait
@answer 4
@explain Global order mein har thread "chhota pehle, bada baad mein" leta hai, toh koi thread bade lock ko pakad ke chhote ka wait nahi karta: cycle ban hi nahi sakti. Baaki teen shartein ab bhi sach hain, par ek tooti toh kaafi hai.
:::

::: quiz
@q Do threads `ReentrantLock.lock()` pe ek doosre ke saath deadlock mein hain. Thread dump mein unka state kya dikhega?
@options
- BLOCKED (on object monitor)
- WAITING (parking)
- RUNNABLE
- TERMINATED
@answer 2
@explain `java.util.concurrent` locks `LockSupport.park` se wait karte hain, toh state WAITING (parking) hai. BLOCKED sirf `synchronized` monitor ke wait ka state hai. Dump ke end mein `Found one Java-level deadlock` phir bhi aata hai, "waiting for ownable synchronizer" ke saath.
:::

::: quiz
@q `newFixedThreadPool(2)` ke dono workers aise tasks chala rahe hain jo usi pool mein subtask submit karke `future.get()` karte hain. Kya hoga?
@options
- Pool apne aap teesra thread bana lega
- Hang: subtasks queue mein pade rahenge, aur `findDeadlockedThreads()` `null` dega
- `RejectedExecutionException`
- JVM `Found one Java-level deadlock` print karega
@answer 2
@explain Fixed pool max size se aage nahi badhta aur uski queue unbounded hai, toh subtasks reject nahi hote, bas wait karte hain. Koi lock cycle nahi, isliye detector kuch nahi pakadta. Ye thread-pool starvation deadlock hai.
:::

::: quiz
@q Service hang hai. Dumps mein do threads hamesha RUNNABLE hain, CPU 100% hai, logs mein same "retrying" baar-baar, par koi order complete nahi ho raha. Sabse likely kya hai?
@options
- Deadlock
- Livelock
- Thread-pool starvation deadlock
- Nested monitor lockout
@answer 2
@explain Deadlock, pool starvation aur nested monitor lockout mein threads so rahe hote hain (BLOCKED/WAITING), CPU ~0. Busy threads + zero progress + retry loop = livelock. Fix: random back-off, max retries.
:::

::: quiz
@q Ek thread `rw.readLock().lock()` ke baad, read lock chhode bina, `rw.writeLock().lock()` call karta hai (`ReentrantReadWriteLock`, koi doosra thread nahi). Kya hoga?
@options
- Write lock mil jaayega, kyunki lock reentrant hai
- Read lock apne aap write lock mein upgrade ho jaayega
- Thread hamesha ke liye atak jaayega
- `IllegalMonitorStateException`
@answer 3
@explain Write lock tab milta hai jab koi read lock na pakde ho, aur read lock isi thread ke paas hai. Javadoc: write → read downgrade possible, read → write upgrade nahi. Ek thread ka self-deadlock. Fix: read lock chhodo, write lock lo, condition dobara check karo.
:::

::: quiz
@q `new ReentrantLock(true)` (fair) pe kaunsa call lock free hote hi queue mein khade threads ko skip kar sakta hai?
@options
- `lock()`
- `tryLock()`
- `tryLock(0, TimeUnit.SECONDS)`
- `lockInterruptibly()`
@answer 2
@explain Javadoc: fair lock pe bhi bina-timeout wala `tryLock()` lock free ho toh turant le leta hai, chahe doosre threads wait kar rahe hon (barging). Fairness maanni ho toh `tryLock(0, TimeUnit.SECONDS)`.
:::

::: quiz
@q Dining philosophers mein `Semaphore(4)` (5 philosophers ke liye) se "waiter" banaya: fork uthane se pehle permit lo. Deadlock kyun nahi hota?
@options
- Semaphore forks ko fair bana deta hai
- Ek waqt pe max 4 log forks pakad sakte hain, toh 5 forks mein se kam se kam ek ko dono forks milte hain aur cycle poori nahi hoti
- Semaphore interrupt bhejta hai
- Semaphore mutual exclusion hata deta hai
@answer 2
@explain 5 ki cycle ke liye saare 5 philosophers ka ek-ek fork pakadna zaroori hai. 4 log aur 5 forks: pigeonhole se kam se kam ek ke paas dono forks aayenge, woh khaake forks chhodega. Circular wait ban hi nahi sakta.
:::

::: quiz
@q Inme se kaunsa hang `ThreadMXBean.findDeadlockedThreads()` **pakad lega**?
@options
- Do platform threads, do `ReentrantLock`, ulta order
- Do threads jinke static initializers ek doosre ki class maangte hain
- Bounded pool ke saare workers `future.get()` pe
- Do virtual threads, do `ReentrantLock`, ulta order
@answer 1
@explain `findDeadlockedThreads()` platform threads ki monitor aur ownable synchronizer cycles dhoondta hai. Class-init deadlock, pool starvation aur virtual threads ki cycles (Javadoc ke hisaab se) is method se nahi milti.
:::
