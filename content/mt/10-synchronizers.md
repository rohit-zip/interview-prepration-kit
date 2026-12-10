# Synchronizers: CountDownLatch, CyclicBarrier, Semaphore

[Chapter 2](#/topic/mt-02) mein tumne `wait`/`notify` se haath se coordination likha tha: `while` loop, `notifyAll`, lost signal, interrupt handling, sab khud. Kaam pe aisa code shayad hi likhna pade, kyunki `java.util.concurrent` mein ready-made, tested **synchronizers** hain: "N kaam khatam hone tak ruko" ke liye `CountDownLatch`, "sab ek point pe milo, phir saath aage badho" ke liye `CyclicBarrier`, "ek saath sirf N threads andar" ke liye `Semaphore`, aur inke flexible cousins `Phaser` aur `Exchanger`. Is chapter mein: har ek ka exact contract, production patterns (fan-in, start gate, readiness, bulkhead, resource pool), virtual threads ke saath concurrency limit karna, LeetCode ke concurrency problems, aur 7 traps jahan program hang hota hai ya permits chupchaap badh jaate hain.

## Synchronizer kya hota hai

Ab tak ke tools (`synchronized`, `volatile`, locks) ek sawaal ka jawab dete the: **shared data ko kaun aur kab chhu sakta hai?** Synchronizer ka sawaal alag hai: **kaun thread kab aage badh sakta hai?** Ye data protect nahi karta, threads ka **control flow** coordinate karta hai. Java Concurrency in Practice ki definition: synchronizer koi bhi object hai jo apne state ke hisaab se threads ka flow coordinate kare. Har synchronizer mein teen cheezein hoti hain:

1. Ek **state**: count, permits, parties ki ginti.
2. Methods jo state dekh ke thread ko **rokte** hain: `await()`, `acquire()`.
3. Methods jo state badal ke ruke threads ko **chhodte** hain: `countDown()`, `release()`, aakhri party ka `await()`.

Real life se yaad rakho:

- **CountDownLatch**: darwaza jo ek baar khulta hai aur hamesha khula rehta hai. "Teeno reports aa jaayein, tab meeting shuru."
- **CyclicBarrier**: trekking group. Har checkpoint pe sab ek doosre ka intezaar karte hain, phir saath aage. Agle checkpoint pe phir wahi.
- **Semaphore**: parking lot mein N slots. Slot khaali hai toh andar, warna gate pe ruko.
- **Phaser**: aisa trek jismein log beech raaste join ya leave kar sakte hain.
- **Exchanger**: do log ek point pe milte hain aur apna-apna bag badal lete hain.

`BlockingQueue` ([chapter 9](#/topic/mt-09)) bhi technically synchronizer hai: `take()` khaali queue pe rokta hai, `put()` bhari queue pe.

### Andar kya hai

| Class | Since | Andar ka mechanism (JDK 25 source) |
|---|---|---|
| `CountDownLatch` | Java 5 | AQS shared mode; AQS ka `state` = count |
| `Semaphore` | Java 5 | AQS shared mode; `state` = permits; `FairSync` / `NonfairSync` |
| `CyclicBarrier` | Java 5 | `ReentrantLock` + ek `Condition` + har round ka naya `Generation` object |
| `Phaser` | Java 7 | Apna 64-bit `state` (CAS se update) + waiting threads ki queues |
| `Exchanger` | Java 5 | CAS se ek "slot" pe partner match karna; contention pe kai slots ka "arena" |

AQS (`AbstractQueuedSynchronizer`) wahi framework hai jis pe `ReentrantLock` bhi bana hai ([chapter 4](#/topic/mt-04)): ek atomic `int state` aur ruke threads ki FIFO queue. Ruka hua thread `LockSupport.park()` mein hota hai, isliye thread dump mein `latch.await()` pe atka thread `WAITING (parking)` dikhta hai, aur `await(timeout)` wala `TIMED_WAITING`.

### Memory visibility free mein milti hai

Har synchronizer ke javadoc mein "Memory consistency effects" likha hai, yaani [chapter 3](#/topic/mt-03) wale happens-before edges:

| Synchronizer | Happens-before edge |
|---|---|
| `CountDownLatch` | `countDown()` se pehle ke actions → doosre thread mein `await()` se successful return ke baad ke actions |
| `Semaphore` | `release()` se pehle ke actions → doosre thread mein successful `acquire()` ke baad ke actions |
| `CyclicBarrier` | `await()` se pehle ke actions → barrier action → doosre threads mein `await()` return ke baad ke actions |
| `Phaser` | Kisi bhi arrive se pehle ke actions → phase advance aur `onAdvance` → advance ke baad ke actions |
| `Exchanger` | Har pair mein, `exchange()` se pehle ke actions → doosre thread mein `exchange()` return ke baad ke actions |

Practical matlab: workers results ek plain array mein likhein, phir `countDown()`; main `await()` ke baad array padhe. Koi `volatile`, koi lock nahi chahiye. Ye wahi piggybacking hai.

::: tip
Rule of thumb: jab bhi `wait`/`notify` likhne baitho, pehle poochho ki kya `CountDownLatch`, `Semaphore`, `CyclicBarrier` ya `BlockingQueue` ye kaam kar deta hai. Lagbhag hamesha jawab haan hai, aur JDK wala code lost signals, spurious wakeups aur interrupts pehle se handle karta hai.
:::

## CountDownLatch: ek baar khulne wala gate

### API

- `new CountDownLatch(n)`: count `n` se shuru. `n` negative ho toh `IllegalArgumentException: count < 0`. `n = 0` allowed hai (gate pehle se khula).
- `countDown()`: count 1 se ghatata hai; zero pe pahunchte hi **saare** waiters chhoot jaate hain. Count pehle se 0 hai toh kuch nahi hota (negative nahi jaata). Ye **block nahi karta**: count karne wala thread turant aage.
- `await()`: count 0 hone tak rukta hai; count pehle se 0 hai toh turant return. Interrupt pe `InterruptedException`.
- `await(timeout, unit)`: `true` agar count 0 hua, `false` agar time khatam. Production mein yahi use karo.
- `getCount()`: current count, debugging ke liye.

Do baatein jo interview mein poochi jaati hain:

1. **One-shot hai.** Count reset karne ka koi method nahi. Dobara chahiye toh naya latch banao (ya `CyclicBarrier`/`Phaser` lo).
2. **Ownership nahi hai.** Koi bhi thread `countDown()` kar sakta hai, aur ek hi thread teen baar bhi kar sakta hai. Latch ko farak nahi padta kisne count kiya, use sirf ginti se matlab hai.

### Pattern 1: N workers ka intezaar (fan-out / fan-in)

Product page ko teen downstream calls chahiye: pricing, inventory, reviews. Teeno parallel chalao, aur page tab banao jab teeno ho jaayein:

```java
import java.util.*;
import java.util.concurrent.*;

public class LatchFanIn {
    public static void main(String[] args) throws Exception {
        String[] services = {"pricing", "inventory", "reviews"};
        String[] results = new String[services.length];     // plain array: each worker writes only its own slot
        CountDownLatch done = new CountDownLatch(services.length);
        ExecutorService pool = Executors.newFixedThreadPool(services.length);

        for (int i = 0; i < services.length; i++) {
            int idx = i;
            pool.execute(() -> {
                try {
                    Thread.sleep(100 + 100 * idx);            // pretend this is an HTTP call
                    results[idx] = services[idx] + "=OK";
                    System.out.println(services[idx] + " finished on " + Thread.currentThread().getName());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } finally {
                    done.countDown();                          // ALWAYS count down, even if the call failed
                }
            });
        }

        System.out.println("main waiting, count = " + done.getCount());
        boolean allDone = done.await(2, TimeUnit.SECONDS);   // never wait forever in real code
        System.out.println("all done? " + allDone + " -> " + Arrays.toString(results));
        pool.shutdown();
    }
}
```

Output (mere runs mein har baar yahi; sleep alag hain isliye order fixed dikhta hai):

```text
main waiting, count = 3
pricing finished on pool-1-thread-1
inventory finished on pool-1-thread-2
reviews finished on pool-1-thread-3
all done? true -> [pricing=OK, inventory=OK, reviews=OK]
```

```mermaid
sequenceDiagram
    participant M as main
    participant L as latch
    participant W as 3 workers
    M->>L: await(2s)
    Note over M: parked, count = 3
    W->>L: countDown (count 2)
    W->>L: countDown (count 1)
    W->>L: countDown (count 0)
    L-->>M: await returns true
```

Teen cheezein dhyan se dekho. (1) `countDown()` **`finally`** mein hai: call fail ho tab bhi count ghatega, warna main hamesha ke liye atak jaata (Trap 1). Failure alag se record karo (result `null` reh gaya, ya ek `ConcurrentLinkedQueue` mein errors). (2) `await(2, SECONDS)`: downstream hang ho jaaye toh bhi request thread free ho. (3) `results` plain array hai, phir bhi main ko teeno values dikhti hain, kyunki `countDown()` → `await()` happens-before edge hai.

Modern code mein yahi fan-in aksar `CompletableFuture.allOf(...)` ([chapter 8](#/topic/mt-08)) ya `invokeAll` ([chapter 6](#/topic/mt-06)) se likha jaata hai, jo results aur exceptions dono saath laate hain. Latch tab useful hai jab kaam kisi aur ke threads pe ho raha ho (callbacks, listeners) aur tumhare paas `Future` hai hi nahi. `Thread.join()` se farak: join ke liye thread ka reference chahiye aur woh thread ke **marne** ka intezaar karta hai; pool ke threads marte hi nahi. Latch kisi **event** ka intezaar karta hai.

### Pattern 2: start gate, sab threads ek saath shuru

Concurrency bug reproduce karna ho ya load test, toh chahte ho ki saare threads **ek hi pal** mein kaam shuru karein. Threads ek-ek karke `start()` karoge toh pehla thread aadha kaam kar chuka hoga jab aakhri banega. Fix: start gate. Java Concurrency in Practice ke `TestHarness` mein do latches hain (start gate aur end gate); yahan ek `ready` latch extra hai, taaki stopwatch tabhi chale jab saare threads ban ke gate pe khade hon:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class StartGate {
    // Starts all threads at the same instant and returns the elapsed time of the whole batch
    static long runTogether(int nThreads, Runnable task) throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(nThreads);  // workers -> main: "I am up"
        CountDownLatch start = new CountDownLatch(1);         // main -> workers: "go!" (the gate)
        CountDownLatch done = new CountDownLatch(nThreads);   // workers -> main: "I am finished"
        for (int i = 0; i < nThreads; i++) {
            new Thread(() -> {
                ready.countDown();
                try {
                    start.await();                            // everyone parks here until the gate opens
                    task.run();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } finally {
                    done.countDown();
                }
            }).start();
        }
        ready.await();                                        // all threads created and waiting
        long t0 = System.nanoTime();
        start.countDown();                                    // open the gate: count 1 -> 0 releases all
        done.await();
        return System.nanoTime() - t0;
    }

    static int unsafeCount = 0;
    static final AtomicInteger safeCount = new AtomicInteger();

    public static void main(String[] args) throws Exception {
        long nanos = runTogether(8, () -> {
            for (int i = 0; i < 100_000; i++) {
                unsafeCount++;                                // racy read-modify-write
                safeCount.incrementAndGet();
            }
        });
        System.out.println("plain int     = " + unsafeCount + " (expected 800000)");
        System.out.println("AtomicInteger = " + safeCount.get());
        System.out.println("batch took ~" + TimeUnit.NANOSECONDS.toMillis(nanos) + " ms");
    }
}
```

Sample output (M3 Pro):

```text
plain int     = 207751 (expected 800000)
AtomicInteger = 800000
batch took ~51 ms
```

Chaar runs mein plain int: 207751, 243504, 360935, 209694. Gate ki wajah se aath threads ek saath takrate hain, isliye race har baar pakdi jaati hai. `new CountDownLatch(1)` sabse common shakal hai: ek on/off switch jise ek thread kholta hai aur baaki sab uska intezaar karte hain. Yahi trick concurrency unit tests mein bhi lagti hai.

### Pattern 3: service readiness

Service tab tak traffic na le jab tak cache warm, Kafka consumer connected aur DB pool ready na ho. Yahan ek important twist hai: latch ka matlab "ready" hai, toh `countDown()` **sirf success pe** hona chahiye, `finally` mein nahi. Failure ka jawab timeout hai:

```java
import java.util.concurrent.*;

public class ReadinessGate {
    public static void main(String[] args) throws Exception {
        CountDownLatch ready = new CountDownLatch(3);         // cache, kafka consumer, db pool

        startComponent("cache-warmup", 200, true, ready);
        startComponent("kafka-consumer", 300, true, ready);
        startComponent("db-pool", 100, false, ready);         // this one fails to start

        if (ready.await(1, TimeUnit.SECONDS)) {
            System.out.println("all components ready, accepting traffic");
        } else {
            System.out.println("startup timed out, still waiting for " + ready.getCount() + " component(s); failing fast");
        }
    }

    static void startComponent(String name, long millis, boolean succeeds, CountDownLatch ready) {
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(millis);
                if (!succeeds) throw new IllegalStateException(name + " could not connect");
                System.out.println(name + " ready");
                ready.countDown();                            // count down ONLY on success: this latch means "ready"
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (RuntimeException e) {
                System.out.println("FAILED: " + e.getMessage());
            }
        }, name);
        t.setDaemon(true);
        t.start();
    }
}
```

Output:

```text
FAILED: db-pool could not connect
cache-warmup ready
kafka-consumer ready
startup timed out, still waiting for 1 component(s); failing fast
```

Toh "`finally` mein countDown" har jagah ka rule nahi hai. Latch ka matlab **"kaam khatam"** hai (success ya failure) toh `finally`; matlab **"kaam safal"** hai toh sirf success pe, aur waiter pe timeout. Spring Boot mein Kubernetes readiness ke liye framework ka apna `ReadinessState` / `AvailabilityChangeEvent` hai; latch wala pattern JVM ke andar components ke beech coordination ke liye hai.

Kaam pe latch sabse zyada **integration tests** mein dikhta hai: test ek message bhejta hai, `@KafkaListener` ya `@EventListener` usse process karke `latch.countDown()` karta hai, aur test `assertTrue(latch.await(10, TimeUnit.SECONDS))` se wait karta hai. `Thread.sleep(5000)` se behtar: fast path pe turant pass, slow path pe saaf failure.

## CyclicBarrier: sab ek doosre ka intezaar karein

### Parties, generations aur barrier action

Latch mein ek group (waiters) doosre group (counters) ka intezaar karta hai. Barrier mein **wahi threads ek doosre ka** intezaar karte hain:

- `new CyclicBarrier(parties)` ya `new CyclicBarrier(parties, barrierAction)`. `parties < 1` pe `IllegalArgumentException`.
- `await()`: har party aake rukti hai. Jab **aakhri** party aati hai, barrier "trip" hota hai: pehle **barrier action chalta hai, aakhri aane wale thread pe**, phir sab ek saath chhootte hain.
- `await()` ka return value **arrival index** hai: pehle aane wale ko `parties - 1`, aakhri ko `0`.
- **Cyclic**: trip ke baad barrier khud agli "generation" ke liye reset ho jaata hai. Same object, har round.

Use case: iterative parallel kaam jahan agla round tabhi shuru ho sakta hai jab sabka pichla round khatam ho. Simulation, matrix ke rows, batch pipeline ke stages.

```java
import java.util.*;
import java.util.concurrent.*;

public class BarrierRounds {
    public static void main(String[] args) throws Exception {
        int workers = 3, rounds = 3;
        long[] partial = new long[workers];                   // each worker writes only its own slot
        int[] round = {0};                                    // touched only inside the barrier action

        CyclicBarrier barrier = new CyclicBarrier(workers, () -> {
            // runs once per generation, on the LAST thread to arrive, before anyone is released
            round[0]++;
            System.out.println("== round " + round[0] + " merged, total = " + Arrays.stream(partial).sum()
                    + " (action ran on " + Thread.currentThread().getName() + ")");
        });

        List<Thread> threads = new ArrayList<>();
        for (int w = 0; w < workers; w++) {
            int id = w;
            Thread t = new Thread(() -> {
                try {
                    for (int r = 1; r <= rounds; r++) {
                        Thread.sleep(ThreadLocalRandom.current().nextInt(50, 150));  // uneven work
                        partial[id] = (id + 1) * 10L * r;
                        int arrival = barrier.await(2, TimeUnit.SECONDS);            // same barrier, every round
                        if (arrival == 0) System.out.println(Thread.currentThread().getName() + " arrived last in round " + r);
                    }
                } catch (InterruptedException | BrokenBarrierException | TimeoutException e) {
                    System.out.println(Thread.currentThread().getName() + " gave up: " + e);
                }
            }, "worker-" + w);
            threads.add(t);
            t.start();
        }
        for (Thread t : threads) t.join();
        System.out.println("barrier broken? " + barrier.isBroken());
    }
}
```

Sample output (kaun aakhri aaya, ye har run mein badalta hai; totals hamesha 60, 120, 180):

```text
== round 1 merged, total = 60 (action ran on worker-2)
worker-2 arrived last in round 1
== round 2 merged, total = 120 (action ran on worker-2)
worker-2 arrived last in round 2
== round 3 merged, total = 180 (action ran on worker-1)
worker-1 arrived last in round 3
barrier broken? false
```

Dekho: action usi thread pe chala jiska arrival index 0 tha. Action ke andar `partial` plain array padha gaya aur teeno values sahi thi: har worker ka `await()` se pehle ka write action se happens-before hai, aur action agle round ke kaam se. Ek hi barrier object teen rounds chala, koi reset nahi.

::: note
Barrier action chhota rakho. Jab tak woh chal raha hai, baaki saari parties ruki hain. Action mein exception aaya toh woh aakhri thread mein propagate hota hai aur barrier **broken** ho jaata hai.
:::

### Broken barrier: sab ya koi nahi

Barrier "all-or-none" model pe chalta hai. Agar ek party gadbad kare, toh baaki parties ko bhi pata chalna chahiye, warna woh hamesha ke liye ruki rahengi. Barrier **broken** hota hai jab:

- koi waiting party **interrupt** ho jaaye (woh `InterruptedException` paati hai);
- koi party **`await(timeout)`** mein time out ho jaaye (woh `TimeoutException` paati hai);
- **barrier action** exception phenke;
- koi `reset()` call kare jab parties wait kar rahi hon.

Baaki waiting parties ko `BrokenBarrierException` milta hai, aur broken barrier pe aane wala **har naya** `await()` bhi turant `BrokenBarrierException` phenkta hai, jab tak `reset()` na ho.

```java
import java.util.concurrent.*;

public class BrokenBarrier {
    public static void main(String[] args) throws Exception {
        CyclicBarrier barrier = new CyclicBarrier(3);

        Thread impatient = new Thread(() -> arrive(barrier, true), "impatient");  // waits at most 300 ms
        Thread patient = new Thread(() -> arrive(barrier, false), "patient");     // waits without a timeout
        Thread late = new Thread(() -> {
            sleep(1000);                                          // shows up long after the others
            arrive(barrier, false);
        }, "late");
        impatient.start(); patient.start(); late.start();
        impatient.join(); patient.join(); late.join();

        System.out.println("isBroken = " + barrier.isBroken());
        barrier.reset();                                          // start a fresh generation
        System.out.println("after reset, isBroken = " + barrier.isBroken());
    }

    static void arrive(CyclicBarrier barrier, boolean timed) {
        String me = Thread.currentThread().getName();
        try {
            if (timed) barrier.await(300, TimeUnit.MILLISECONDS);
            else barrier.await();
            System.out.println(me + " passed the barrier");
        } catch (TimeoutException e) {
            System.out.println(me + " -> TimeoutException (and the barrier is now broken)");
        } catch (BrokenBarrierException e) {
            System.out.println(me + " -> BrokenBarrierException");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

Sample output (pehli do lines ka order badal sakta hai):

```text
impatient -> TimeoutException (and the barrier is now broken)
patient -> BrokenBarrierException
late -> BrokenBarrierException
isBroken = true
after reset, isBroken = false
```

`patient` bina timeout ke wait kar raha tha, phir bhi atka nahi: `impatient` ke timeout ne barrier tod diya aur use jaga diya. `late` ko turant exception mila. Javadoc khud kehta hai ki breakage ke baad `reset()` se recover karna tricky hai (threads ko kisi aur tareeke se line up karna padta hai); aksar naya barrier banana simple hai.

## Latch vs barrier

| | `CountDownLatch` | `CyclicBarrier` |
|---|---|---|
| Kaun kiska intezaar karta hai | Ek ya zyada waiters, **doosre** threads ke events ka | Parties **ek doosre** ka |
| Count kaun ghatata hai | `countDown()`, koi bhi thread, kitni bhi baar; block nahi karta | Har party ka `await()`, jo khud bhi rukta hai |
| Reuse | ✗ one-shot | ✓ har trip ke baad nayi generation |
| Trip pe action | ✗ | ✓ barrier action, aakhri thread pe |
| Ek party fail ho toh | Baaki ko pata nahi chalta; count atka, waiters timeout pe hi nikalte hain | Barrier broken, sabko `BrokenBarrierException` |
| Typical use | Fan-in, start gate, readiness, tests | Multi-round parallel algorithms, simulations |

Ek line mein: **latch events ka intezaar hai, barrier threads ka.**

## Semaphore: permits ka counter

### API

Semaphore ke paas permits ki ek ginti hai (asli permit objects nahi hote, bas number):

- `new Semaphore(permits)`: **non-fair** by default. `new Semaphore(permits, true)`: fair. Initial permits **negative** bhi ho sakte hain: `new Semaphore(-2)` pe pehla `acquire()` tab hi chalega jab teen `release()` ho chuke hon.
- `acquire()`: permit lo; nahi hai toh ruko (interruptible). `acquire(n)`: ek saath n permits.
- `acquireUninterruptibly()`: interrupt ignore karke rukta hai.
- `tryAcquire()`: abhi mila toh `true`, warna turant `false`. `tryAcquire(timeout, unit)`: utni der tak koshish.
- `release()` / `release(n)`: permits wapas. **Koi check nahi** ki tumne pehle acquire kiya tha.
- `availablePermits()`, `drainPermits()` (saare bache permits le lo, ginti return karo).

### Pattern: concurrency limit (bulkhead)

Payment gateway ek saath 3 se zyada calls jhel nahi sakta. Tumhare 200 Tomcat threads ek saath call karein toh gateway gir jaayega, aur saath mein tumhare threads bhi atkenge. Semaphore se **in-flight calls** limit karo, aur thodi der wait karke load shed karo:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class GatewayLimiter {
    static final Semaphore permits = new Semaphore(3, true);  // at most 3 calls in flight to the gateway
    static final AtomicInteger inFlight = new AtomicInteger();
    static final AtomicInteger peak = new AtomicInteger();

    static String charge(int orderId) throws InterruptedException {
        if (!permits.tryAcquire(300, TimeUnit.MILLISECONDS)) { // wait a little, then shed load
            return "order " + orderId + ": REJECTED (gateway busy)";
        }
        try {                                                  // try starts only AFTER a successful acquire
            peak.accumulateAndGet(inFlight.incrementAndGet(), Math::max);
            Thread.sleep(200);                                 // the slow downstream call
            return "order " + orderId + ": charged";
        } finally {
            inFlight.decrementAndGet();
            permits.release();                                 // always give the permit back
        }
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(8);   // 8 request threads hit the gateway together
        List<Future<String>> results = new ArrayList<>();
        for (int i = 1; i <= 8; i++) {
            int id = i;
            results.add(pool.submit(() -> charge(id)));
        }
        for (Future<String> f : results) System.out.println(f.get());
        pool.shutdown();
        System.out.println("peak concurrent calls = " + peak.get() + ", permits left = " + permits.availablePermits());
    }
}
```

Sample output (kaunse orders reject hue, ye timing pe depend karta hai):

```text
order 1: charged
order 2: charged
order 3: charged
order 4: charged
order 5: charged
order 6: charged
order 7: REJECTED (gateway busy)
order 8: REJECTED (gateway busy)
peak concurrent calls = 3, permits left = 3
```

Pehle 3 ko turant permit mila, agle 3 ko 200 ms pe (300 ms ke andar), aakhri 2 ka wait 400 ms tak jaata, toh reject. Ye **bulkhead** pattern hai: ek slow dependency poore service ke threads na kha jaaye. Resilience4j ka semaphore-based `Bulkhead` yahi karta hai, aur Spring Framework 7 ka `@ConcurrencyLimit(10)` annotation method level pe yahi limit declaratively lagata hai ([Spring track](#/track/spring)).

Sabse important idiom, jise interviewer dhoondhta hai:

```java nocheck
if (!permits.tryAcquire(300, TimeUnit.MILLISECONDS)) return fallback();   // or: permits.acquire();
try {
    return callService();
} finally {
    permits.release();      // only reached if the acquire above succeeded
}
```

`acquire` **`try` ke bahar**, `release` **`finally` mein**. Ulta karoge toh do alag bugs (Trap 3 aur Trap 4).

::: warn
Semaphore **concurrency** limit karta hai, **rate** nahi. `Semaphore(5)` ka matlab "ek waqt pe 5 calls andar", "5 calls per second" nahi. Calls 10 ms ki hon toh 5 permits se 500 calls/second nikal jaayengi. Per-second limit ke liye token bucket jaisa rate limiter chahiye (Resilience4j `RateLimiter`, ya distributed ho toh Redis). Thread pool se bhi farak hai: fixed pool kaam ko apne threads pe chalata hai, semaphore caller ke **apne** thread pe limit lagata hai.
:::

### Pattern: resource pool (connection pool jaisa)

N reusable cheezein (connections, browser sessions, GPU slots) jo threads borrow aur return karein. Semaphore ginti sambhalta hai, ek thread-safe queue items:

```java
import java.util.*;
import java.util.concurrent.*;

public class BoundedPool<T> {
    private final Semaphore available;
    private final Queue<T> idle = new ConcurrentLinkedQueue<>();

    BoundedPool(List<T> items) {
        idle.addAll(items);
        available = new Semaphore(items.size(), true);        // one permit per idle item
    }

    T borrow(long timeout, TimeUnit unit) throws InterruptedException, TimeoutException {
        if (!available.tryAcquire(timeout, unit)) throw new TimeoutException("pool exhausted");
        return idle.poll();                                    // a permit guarantees an idle item exists
    }

    void giveBack(T item) {
        idle.offer(item);                                      // put it back first ...
        available.release();                                   // ... then announce it
    }

    public static void main(String[] args) throws Exception {
        BoundedPool<String> pool = new BoundedPool<>(List.of("conn-1", "conn-2"));
        ExecutorService workers = Executors.newFixedThreadPool(4);
        for (int i = 1; i <= 4; i++) {
            int id = i;
            workers.execute(() -> {
                try {
                    String conn = pool.borrow(1, TimeUnit.SECONDS);
                    try {
                        System.out.println("query " + id + " uses " + conn);
                        Thread.sleep(200);
                    } finally {
                        pool.giveBack(conn);
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } catch (TimeoutException e) {
                    System.out.println("query " + id + ": " + e.getMessage());
                }
            });
        }
        workers.shutdown();
        workers.awaitTermination(5, TimeUnit.SECONDS);
    }
}
```

Sample output (pehle do queries turant, baaki do 200 ms baad, wapas aaye connections pe):

```text
query 1 uses conn-1
query 2 uses conn-2
query 3 uses conn-2
query 4 uses conn-1
```

Invariant: idle items ki ginti hamesha available permits se zyada ya barabar hai, kyunki `borrow` pehle permit leta hai phir item, aur `giveBack` pehle item rakhta hai phir permit. Isliye `poll()` kabhi `null` nahi deta. Par ye sirf **convention** pe tika hai: koi ek connection do baar `giveBack` kar de toh permits badh jaayenge aur do threads ek connection share karenge. Semaphore ise rok nahi sakta, kyunki usme ownership hai hi nahi. Real connection pools (HikariCP) apni andar ki data structure use karte hain, par idea yahi hai.

### Binary semaphore vs lock

`new Semaphore(1)` ek "binary semaphore" hai: ek permit, ek waqt pe ek thread. Mutex jaisa dikhta hai, par lock nahi hai:

| | `ReentrantLock` / `synchronized` | Binary `Semaphore` |
|---|---|---|
| Ownership | ✓ sirf owner unlock kar sakta hai | ✗ koi bhi thread `release()` kar sakta hai |
| Reentrant | ✓ owner dobara le sakta hai | ✗ same thread doosri baar `acquire()` pe khud se atak jaata hai |
| Galat release | `IllegalMonitorStateException` | Koi error nahi; permits chupchaap badh jaate hain |
| Condition variables | ✓ `newCondition()` / `wait` | ✗ |
| Kis liye | Data protect karna (critical section) | Signaling, ya "N tak" limit |

Ownership ka farak apni aankhon se:

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class NoOwnership {
    public static void main(String[] args) throws Exception {
        Semaphore binary = new Semaphore(1);
        binary.acquire();                                     // main takes the only permit
        Thread other = new Thread(binary::release);           // a DIFFERENT thread gives it back
        other.start();
        other.join();
        System.out.println("semaphore released by another thread, permits = " + binary.availablePermits());

        ReentrantLock lock = new ReentrantLock();
        lock.lock();                                          // main owns the lock
        Thread intruder = new Thread(() -> {
            try {
                lock.unlock();                                // not the owner
            } catch (IllegalMonitorStateException e) {
                System.out.println("lock.unlock() from another thread -> " + e);
            }
        });
        intruder.start();
        intruder.join();
        lock.unlock();
    }
}
```

Output:

```text
semaphore released by another thread, permits = 1
lock.unlock() from another thread -> java.lang.IllegalMonitorStateException
```

Ownership na hona bug bhi hai aur feature bhi. Bug: galti se zyada `release()` hua toh `Semaphore(1)` chupchaap `Semaphore(2)` ban jaata hai aur "mutex" mein do threads ghus jaate hain. Feature: ek thread doosre ko **signal** de sakta hai. `new Semaphore(0)` = "abhi koi permit nahi"; waiter `acquire()` pe rukta hai aur doosra thread `release()` karke use chhodta hai. Aur `notify()` ke ulat, semaphore signal **yaad rakhta hai**: `release()` pehle ho gaya toh baad mein aaya `acquire()` turant nikal jaata hai (Trap 7). LeetCode ke concurrency problems isi pe tike hain.

### Fairness

- **Non-fair (default)**: "barging" allowed. Naya aaya thread queue mein pehle se ruke thread se aage permit le sakta hai. Throughput behtar (jaagte thread ka intezaar nahi), par theory mein koi thread bahut der bhooka reh sakta hai (starvation, [chapter 11](#/topic/mt-11)).
- **Fair (`true`)**: permits FIFO order mein milte hain, us order mein jisme acquire calls process hui. Thoda slow.
- Trap: **untimed `tryAcquire()` fairness ignore karta hai**, fair semaphore pe bhi. Permit available hai toh le lega, chahe doosre wait kar rahe hon. Fairness chahiye toh `tryAcquire(0, TimeUnit.SECONDS)` lo. Maine fair semaphore pe ek waiter queue mein rakh ke `release()` ke turant baad dono try kiye: `tryAcquire()` ne 200 mein se 132 baar permit chheen liya, `tryAcquire(0, SECONDS)` ne ek baar bhi nahi.

Javadoc ki salaah: resource access control karne wale semaphores (pool, bulkhead) **fair** rakho taaki koi thread starve na ho; pure signaling wale cases mein non-fair ka throughput aksar behtar hai.

## Phaser: flexible barrier

`Phaser` (Java 7) latch aur barrier dono ka kaam karta hai, ek bade farak ke saath: **parties ki ginti fixed nahi hai.**

- **Registration**: `new Phaser(n)`, `register()`, `bulkRegister(n)` se parties judti hain, kabhi bhi. `arriveAndDeregister()` se nikalti hain.
- **Phases**: phase number 0 se shuru hota hai, har baar sab registered parties pahunchne pe +1 (`Integer.MAX_VALUE` ke baad wapas 0).
- **Arrive aur wait alag**: `arrive()` sirf haazri lagata hai, **block nahi karta**, aur phase number return karta hai. `awaitAdvance(phase)` us phase ke khatam hone ka intezaar karta hai. `arriveAndAwaitAdvance()` = dono ek saath, yaani `CyclicBarrier.await()` jaisa.
- **`onAdvance(phase, registeredParties)`** override karo: barrier action jaisa (aakhri party pe chalta hai), aur `true` return karne pe phaser **terminate** ho jaata hai. Default implementation `registeredParties == 0` pe terminate karta hai. Terminate ke baad sab waiting methods turant negative value return karte hain.
- `awaitAdvance` interrupt pe nahi rukta; interruptible/timeout ke liye `awaitAdvanceInterruptibly(phase[, timeout, unit])` hai.
- Ek phaser max 65535 parties; usse zyada ya bahut contention ho toh phasers ka tree (tiering: `new Phaser(parent)`).

Demo: teen workers aur main, phase 0 ke baad ek naya worker judta hai, phase 2 mein ek worker nikal jaata hai, aur phase 2 ke baad phaser terminate:

```java
import java.util.concurrent.*;

public class PhaserDemo {
    public static void main(String[] args) throws Exception {
        Phaser phaser = new Phaser(1) {                       // 1 = main registers itself as a party
            @Override
            protected boolean onAdvance(int phase, int registeredParties) {
                // like a barrier action: runs once per phase, on the last party to arrive
                System.out.println("== phase " + phase + " done, registered parties = " + registeredParties);
                return phase >= 2 || registeredParties == 0;     // true = terminate the phaser
            }
        };

        for (int i = 1; i <= 3; i++) startWorker(phaser, "worker-" + i);

        phaser.arriveAndAwaitAdvance();                       // main takes part in phase 0
        startWorker(phaser, "worker-4");                      // a new party joins in phase 1
        while (!phaser.isTerminated()) {
            phaser.arriveAndAwaitAdvance();                   // main keeps arriving until termination
        }
        System.out.println("terminated, getPhase() = " + phaser.getPhase());
    }

    static void startWorker(Phaser phaser, String name) {
        phaser.register();                                    // register BEFORE the thread starts
        new Thread(() -> {
            while (!phaser.isTerminated()) {
                int phase = phaser.getPhase();
                System.out.println(name + " works in phase " + phase);
                if (name.equals("worker-3") && phase == 2) {
                    phaser.arriveAndDeregister();             // done for good: leave, do not wait
                    System.out.println(name + " deregistered");
                    return;
                }
                phaser.arriveAndAwaitAdvance();
            }
        }, name).start();
    }
}
```

Sample output (ek phase ke andar lines ka order badalta hai; phase lines aur party counts har run mein same):

```text
worker-2 works in phase 0
worker-1 works in phase 0
worker-3 works in phase 0
== phase 0 done, registered parties = 4
worker-1 works in phase 1
worker-2 works in phase 1
worker-3 works in phase 1
worker-4 works in phase 1
== phase 1 done, registered parties = 5
worker-1 works in phase 2
worker-4 works in phase 2
worker-2 works in phase 2
worker-3 works in phase 2
== phase 2 done, registered parties = 4
terminated, getPhase() = -2147483645
worker-3 deregistered
```

Parties 4 → 5 → 4 hui, aur kisi ko koi naya object nahi banana pada. Terminate ke baad `getPhase()` negative hai. `worker-3 deregistered` wali line phase 2 mein uski line ke baad kahin bhi aa sakti hai, kyunki `arriveAndDeregister()` rukta nahi. Ek detail: `register()` thread start hone se **pehle** kiya, warna phase bina us party ke aage badh sakta tha.

Phaser kab latch/barrier se behtar hai:

1. Parties ki ginti pehle se pata nahi, ya beech mein badalti hai (recursive tasks jo naye sub-tasks register karein, workers jo jaldi khatam ho jaayein).
2. Multi-phase kaam jismein termination condition ho (`onAdvance` mein).
3. Arrive karke wait kiye bina kuch aur kaam karna ho (`arrive()` phir baad mein `awaitAdvance()`).
4. Hazaaron parties (tiering).

Fixed N threads, ek round: latch. Fixed N, kai rounds: barrier. Kuch bhi dynamic: Phaser. Interview mein Phaser ka naam aur "dynamic parties, phases, `onAdvance`" bolna kaafi hai; code rare hai.

## Exchanger: do threads ki adla-badli

`Exchanger<V>` ek rendezvous point hai jahan **do** threads milte hain aur objects swap karte hain: `exchange(x)` tab tak rukta hai jab tak partner na aaye, phir partner ka object return karta hai (`exchange(x, timeout, unit)` time khatam hone pe `TimeoutException`). Classic use double buffering hai: filler thread bhara buffer deta hai aur khaali leta hai, drainer ulta, aur koi buffer allocate nahi hota:

```java
import java.util.*;
import java.util.concurrent.*;

public class ExchangerDemo {
    public static void main(String[] args) throws Exception {
        Exchanger<List<Integer>> exchanger = new Exchanger<>();

        Thread filler = new Thread(() -> {
            List<Integer> buffer = new ArrayList<>();
            try {
                for (int batch = 1; batch <= 3; batch++) {
                    for (int i = 0; i < 3; i++) buffer.add(batch * 10 + i);
                    buffer = exchanger.exchange(buffer, 1, TimeUnit.SECONDS);  // full one out, empty one in
                }
            } catch (InterruptedException | TimeoutException e) {
                System.out.println("filler stopped: " + e);
            }
        }, "filler");

        Thread drainer = new Thread(() -> {
            List<Integer> buffer = new ArrayList<>();
            try {
                for (int batch = 1; batch <= 3; batch++) {
                    buffer = exchanger.exchange(buffer, 1, TimeUnit.SECONDS);  // empty one out, full one in
                    System.out.println("drainer got " + buffer);
                    buffer.clear();
                }
            } catch (InterruptedException | TimeoutException e) {
                System.out.println("drainer stopped: " + e);
            }
        }, "drainer");

        filler.start(); drainer.start();
        filler.join(); drainer.join();
    }
}
```

Output: `drainer got [10, 11, 12]`, `[20, 21, 22]`, `[30, 31, 32]`, har run mein. Plain `ArrayList` safe hai kyunki har exchange happens-before edge deta hai aur kisi waqt ek buffer sirf ek thread ke paas hota hai. Interview mein bas itna yaad rakho; production mein ye kam dikhta hai.

## Virtual threads ke saath

Ye saare synchronizers virtual threads ke saath bina badlav chalte hain. Andar `LockSupport.park()` (ya `ReentrantLock`/`Condition`) hai, aur virtual thread park hote hi apne carrier thread se unmount ho jaata hai. Toh 10,000 virtual threads ka `latch.await()` ya `semaphore.acquire()` pe rukna sasta hai: sirf heap pe thoda stack, koi OS thread block nahi.

Sabse bada design change: platform threads ke zamane mein concurrency limit **thread pool ke size** se aati thi ("DB 20 connections leta hai, toh pool 20 ka rakho"). Virtual threads sasti hain, unhe **pool nahi karte**: har task ka apna virtual thread. Oracle ki virtual threads guide seedha kehti hai: concurrency limit karni hai toh `Semaphore` lo, kyunki pool ka asli kaam scarce threads share karna tha, limit uska side-effect tha:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class VirtualThrottle {
    static final Semaphore dbPermits = new Semaphore(10);     // the downstream can take only 10 concurrent queries
    static final AtomicInteger inFlight = new AtomicInteger();
    static final AtomicInteger peak = new AtomicInteger();

    static int query(int id) throws InterruptedException {
        dbPermits.acquire();                                   // a virtual thread parks here cheaply
        try {
            peak.accumulateAndGet(inFlight.incrementAndGet(), Math::max);
            Thread.sleep(20);                                  // the slow call
            return id;
        } finally {
            inFlight.decrementAndGet();
            dbPermits.release();
        }
    }

    public static void main(String[] args) throws Exception {
        long t0 = System.nanoTime();
        List<Future<Integer>> results = new ArrayList<>();
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {   // one new virtual thread per task, no pool
            for (int i = 0; i < 1_000; i++) {
                int id = i;
                results.add(executor.submit(() -> query(id)));
            }
        }                                                      // close() waits for all tasks
        long sum = 0;
        for (Future<Integer> f : results) sum += f.get();
        System.out.println("tasks = " + results.size() + ", checksum = " + sum);
        System.out.println("peak concurrent queries = " + peak.get());
        System.out.println("took ~" + TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0) + " ms");
    }
}
```

Sample output:

```text
tasks = 1000, checksum = 499500
peak concurrent queries = 10
took ~2756 ms
```

1000 virtual threads bane, par downstream pe kabhi 10 se zyada nahi gaye (1000 × 20 ms / 10 = 2 second ka theoretical minimum). `ExecutorService` Java 19 se `AutoCloseable` hai, toh try-with-resources ka `close()` saare tasks ka intezaar karta hai. Do baatein: (1) agar resource khud hi blocking pool hai (jaise HikariCP ke 10 connections), toh woh khud semaphore ka kaam karta hai, upar se ek aur semaphore lagane ki zaroorat nahi; (2) `Semaphore` permits ka intezaar karte virtual threads carrier ko block nahi karte. Pinning, `synchronized` aur JEP 491 ki poori kahani [chapter 13](#/topic/mt-13) mein.

## Comparison table

| | `CountDownLatch` | `CyclicBarrier` | `Semaphore` | `Phaser` | `Exchanger` |
|---|---|---|---|---|---|
| Reusable? | ✗ one-shot | ✓ auto, har trip pe | ✓ permits aate-jaate rehte hain | ✓ phases | ✓ har pair ke liye |
| Parties fixed? | Count fixed (constructor) | ✓ fixed | Parties ka concept nahi, permits fixed (release se badh sakte hain) | ✗ dynamic register/deregister | Hamesha 2 |
| Kaun wait karta hai | Waiters, jab tak count 0 na ho | Har party, jab tak sab na aa jaayein | Acquirer, jab tak permit na mile | Parties (ya koi bhi `awaitAdvance` se) | Dono threads, ek doosre ke liye |
| Signal dene wala rukta hai? | ✗ `countDown()` turant | ✓ `await()` khud bhi rukta hai | ✗ `release()` turant | `arrive()` ✗, `arriveAndAwaitAdvance()` ✓ | ✓ |
| Failure model | Kuch nahi; timeout use karo | Broken barrier, sabko exception | Kuch nahi; permits leak/inflate ho sakte hain | `forceTermination()` | Timeout |
| Typical use | Fan-in, start gate, readiness, tests | Multi-round parallel compute | Bulkhead, resource pool, signaling | Dynamic/multi-phase tasks | Double buffering |

## LeetCode concurrency problems

LeetCode ki "Concurrency" category ke problems interview mein seedhe aate hain, aur zyaadatar latch ya semaphore se do-teen line mein solve hote hain. Har problem mein LeetCode khud threads banata hai aur tumhari class ke methods ko alag threads se, kisi bhi order mein, call karta hai. Tumhe sirf order enforce karna hai.

### Print in Order (1114)

[Print in Order](https://leetcode.com/problems/print-in-order/): ek hi `Foo` object pe teen threads `first()`, `second()`, `third()` call karte hain, kisi bhi order mein start hokar. Output hamesha "firstsecondthird" hona chahiye. Har step ek one-shot event hai, toh do latches:

```java
import java.util.concurrent.*;

class Foo {
    private final CountDownLatch firstDone = new CountDownLatch(1);
    private final CountDownLatch secondDone = new CountDownLatch(1);

    public void first(Runnable printFirst) throws InterruptedException {
        printFirst.run();
        firstDone.countDown();                                 // open the gate for second()
    }

    public void second(Runnable printSecond) throws InterruptedException {
        firstDone.await();                                     // returns at once if first() already ran
        printSecond.run();
        secondDone.countDown();
    }

    public void third(Runnable printThird) throws InterruptedException {
        secondDone.await();
        printThird.run();
    }
}

public class PrintInOrder {
    public static void main(String[] args) throws Exception {
        for (int run = 1; run <= 3; run++) {
            Foo foo = new Foo();
            StringBuffer out = new StringBuffer();             // thread-safe appends
            Thread c = new Thread(() -> call(() -> foo.third(() -> out.append("third"))));
            Thread b = new Thread(() -> call(() -> foo.second(() -> out.append("second"))));
            Thread a = new Thread(() -> call(() -> foo.first(() -> out.append("first"))));
            c.start(); b.start(); a.start();                   // started in reverse order on purpose
            a.join(); b.join(); c.join();
            System.out.println("run " + run + ": " + out);
        }
    }

    interface Step { void run() throws InterruptedException; }

    static void call(Step step) {
        try { step.run(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

Output: `run 1: firstsecondthird` teeno runs mein. `Semaphore(0)` se bhi same solution banta hai (`release()` = signal, `acquire()` = wait). Dono "yaad rakhte" hain, isliye `third()` pehle aaye ya baad mein, koi signal khota nahi; `wait`/`notify` mein yahi lost-signal bug tha ([chapter 2](#/topic/mt-02) Trap 5).

### Print FooBar Alternately (1115)

[Print FooBar Alternately](https://leetcode.com/problems/print-foobar-alternately/): ek thread `foo()` n baar chalata hai, doosra `bar()` n baar; output "foobar" n baar, baari-baari. Yahan signal **baar-baar** chahiye, toh latch nahi chalega (one-shot). Do semaphores, ping-pong:

```java
import java.util.concurrent.*;

class FooBar {
    private final int n;
    private final Semaphore fooTurn = new Semaphore(1);       // foo may go first
    private final Semaphore barTurn = new Semaphore(0);       // bar must wait for a signal

    public FooBar(int n) { this.n = n; }

    public void foo(Runnable printFoo) throws InterruptedException {
        for (int i = 0; i < n; i++) {
            fooTurn.acquire();
            printFoo.run();
            barTurn.release();                                 // hand the turn to bar
        }
    }

    public void bar(Runnable printBar) throws InterruptedException {
        for (int i = 0; i < n; i++) {
            barTurn.acquire();
            printBar.run();
            fooTurn.release();                                 // hand the turn back to foo
        }
    }
}

public class FooBarDemo {
    public static void main(String[] args) throws Exception {
        FooBar fb = new FooBar(4);
        StringBuffer out = new StringBuffer();
        Thread b = new Thread(() -> call(() -> fb.bar(() -> out.append("bar"))));
        Thread a = new Thread(() -> call(() -> fb.foo(() -> out.append("foo"))));
        b.start(); a.start();                                  // bar starts first, still waits for foo
        a.join(); b.join();
        System.out.println(out);
    }

    interface Step { void run() throws InterruptedException; }

    static void call(Step step) {
        try { step.run(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

Output: `foobarfoobarfoobarfoobar`, har run mein. Dono semaphores ke permits ka total hamesha 1 rehta hai: ek baton jo do threads ke beech ghoomta hai. Yahi pattern baaki problems mein scale hota hai:

- [Print Zero Even Odd](https://leetcode.com/problems/print-zero-even-odd/): teen semaphores (`zero` = 1, `odd` = 0, `even` = 0); zero thread har number ke baad sahi wale ko baton deta hai.
- [Building H2O](https://leetcode.com/problems/building-h2o/): `Semaphore(2)` hydrogen ke liye, `Semaphore(1)` oxygen ke liye, aur `CyclicBarrier(3)` taaki ek molecule ke teeno atoms saath nikalein. Semaphore aur barrier ka combo.
- [Fizz Buzz Multithreaded](https://leetcode.com/problems/fizz-buzz-multithreaded/): chaar threads, har number pe sahi thread ko baton.

In sabke poore solutions, aur odd/even printer, bounded blocking queue, dining philosophers [chapter 14](#/topic/mt-14) mein.

::: interview
"Latch vs semaphore, signaling ke liye kab kya?": "Signal ek hi baar dena hai (event hua, ab sab aage badho) toh `CountDownLatch(1)`: ek `countDown()` saare waiters chhod deta hai aur baad mein aane wale bhi seedha nikal jaate hain. Baar-baar baton pass karni hai (ping-pong) toh `Semaphore(0)`: har `release()` ek waiter ko ek baar chhodta hai. Dono signal yaad rakhte hain, isliye `notify()` wala lost-signal problem nahi aata."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Concurrent output ka order badal sakta hai; neeche jo outputs hain woh mere runs ke samples hain.

### Trap 1: worker ne exception phenka, countDown reh gaya

```java
import java.util.concurrent.*;

public class LTrap1 {
    public static void main(String[] args) throws Exception {
        CountDownLatch done = new CountDownLatch(3);
        ExecutorService pool = Executors.newFixedThreadPool(3);
        for (int i = 0; i < 3; i++) {
            int id = i;
            pool.execute(() -> {
                if (id == 1) throw new IllegalStateException("bad row in file " + id);
                System.out.println("file " + id + " processed");
                done.countDown();                             // BUG: skipped when the task throws
            });
        }
        boolean finished = done.await(1, TimeUnit.SECONDS);   // plain await() would hang here forever
        System.out.println("finished = " + finished + ", count = " + done.getCount());
        pool.shutdown();
    }
}
```

**Answer:** stderr pe `Exception in thread "pool-1-thread-2" java.lang.IllegalStateException: bad row in file 1` ka stack trace, aur 1 second baad:

```text
file 0 processed
file 2 processed
finished = false, count = 1
```

Count kabhi 0 nahi hoga. Timeout ki jagah plain `await()` hota toh main **hamesha** ke liye atak jaata, thread dump mein `WAITING (parking)` at `CountDownLatch.await`. Fix: `countDown()` ko `finally` mein daalo, failure alag record karo, aur `await` pe timeout lagao.

### Trap 2: barrier ke parties zyada, pool ke threads kam

```java
import java.util.concurrent.*;

public class BTrap2 {
    public static void main(String[] args) throws Exception {
        CyclicBarrier barrier = new CyclicBarrier(3);
        ExecutorService pool = Executors.newFixedThreadPool(2);   // only 2 threads for 3 parties
        for (int i = 1; i <= 3; i++) {
            int id = i;
            pool.execute(() -> {
                try {
                    System.out.println("task " + id + " waiting at the barrier");
                    barrier.await(1, TimeUnit.SECONDS);           // plain await() would hang both threads
                    System.out.println("task " + id + " passed");
                } catch (Exception e) {
                    System.out.println("task " + id + " -> " + e.getClass().getSimpleName());
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
    }
}
```

**Answer:** koi task barrier paar nahi karta. Sample output:

```text
task 1 waiting at the barrier
task 2 waiting at the barrier
task 1 -> TimeoutException
task 2 -> BrokenBarrierException
task 3 waiting at the barrier
task 3 -> BrokenBarrierException
```

Task 3 queue mein hai, par dono pool threads barrier pe ruke hain, toh woh kabhi chalega hi nahi jab tak koi thread free na ho. Ye **thread starvation deadlock** hai. Timeout ki wajah se task 1 ya 2 (jo bhi pehle time out ho) `TimeoutException` paata hai aur barrier toot jaata hai; jab task 3 ko thread milta hai, barrier pehle se broken hai. Bina timeout ke program hamesha ke liye atka rehta. Fix: pool size ≥ parties, ya har party ko apna thread (virtual threads perfect fit hain).

### Trap 3: `acquire()` `try` ke andar

```java
import java.util.concurrent.*;

public class STrap3 {
    static final Semaphore permits = new Semaphore(2);

    static void callService() {
        try {
            permits.acquire();                       // BUG: acquire() is inside the try
            Thread.sleep(500);                       // the protected call
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            permits.release();                       // runs even when acquire() never succeeded
        }
    }

    public static void main(String[] args) throws Exception {
        Thread a = new Thread(STrap3::callService);
        Thread b = new Thread(STrap3::callService);
        a.start(); b.start();
        Thread.sleep(100);                            // both permits are taken now
        Thread c = new Thread(STrap3::callService);
        c.start();
        Thread.sleep(100);                            // c is parked inside acquire()
        c.interrupt();                                // e.g. the request was cancelled
        a.join(); b.join(); c.join();
        System.out.println("available permits = " + permits.availablePermits() + " (started with 2)");
    }
}
```

**Answer:** `available permits = 3 (started with 2)` (har run mein). `c` ka `acquire()` interrupt se fail hua, par `finally` ne phir bhi `release()` kar diya: bina liye permit wapas. Semaphore ownership check nahi karta, toh limit chupchaap 2 se 3 ho gayi. Har cancelled request limit badhati jaayegi aur bulkhead bekaar. Fix: `acquire()` `try` ke **bahar**, ya `tryAcquire` ke `if` ke baad `try`.

### Trap 4: exception path pe `release()` bhool gaye

```java
import java.util.concurrent.*;

public class STrap4 {
    static final Semaphore permits = new Semaphore(2);

    static String fetch(int id) throws InterruptedException {
        if (!permits.tryAcquire(200, TimeUnit.MILLISECONDS)) return "request " + id + ": rejected";
        if (id % 2 == 0) throw new IllegalStateException("downstream 500");   // BUG: leaves without release()
        permits.release();
        return "request " + id + ": ok";
    }

    public static void main(String[] args) throws Exception {
        for (int id = 1; id <= 6; id++) {
            try {
                System.out.println(fetch(id));
            } catch (IllegalStateException e) {
                System.out.println("request " + id + ": failed (" + e.getMessage() + ")");
            }
        }
        System.out.println("available permits = " + permits.availablePermits());
    }
}
```

**Answer:**

```text
request 1: ok
request 2: failed (downstream 500)
request 3: ok
request 4: failed (downstream 500)
request 5: rejected
request 6: rejected
available permits = 0
```

Har failure ek permit **leak** karta hai. Do errors ke baad service permanently "busy" hai, jabki downstream theek ho chuka. `acquire()` hota toh request 5 hamesha ke liye atak jaati. Production mein ye "kuch ghante baad saare requests timeout hone lage, restart se theek ho gaya" jaisa dikhta hai. Fix: `try { ... } finally { permits.release(); }`.

### Trap 5: binary semaphore ko reentrant lock samjha

```java
import java.util.concurrent.*;

public class STrap5 {
    static final Semaphore mutex = new Semaphore(1);          // "binary semaphore used as a lock"

    static void outer() throws InterruptedException {
        mutex.acquire();
        try {
            System.out.println("outer: got the permit");
            inner();                                          // same thread asks again
        } finally {
            mutex.release();
        }
    }

    static void inner() throws InterruptedException {
        if (mutex.tryAcquire(1, TimeUnit.SECONDS)) {          // with acquire() this thread would wait forever
            try {
                System.out.println("inner: got the permit");
            } finally {
                mutex.release();
            }
        } else {
            System.out.println("inner: timed out, the permit is held by my own thread");
        }
    }

    public static void main(String[] args) throws Exception {
        outer();
    }
}
```

**Answer:**

```text
outer: got the permit
inner: timed out, the permit is held by my own thread
```

Semaphore ko pata hi nahi ki permit kis thread ke paas hai, toh woh "tum toh already owner ho" nahi soch sakta. `inner()` mein `acquire()` hota toh thread **khud se deadlock** ho jaata. `synchronized` aur `ReentrantLock` reentrant hain ([chapter 2](#/topic/mt-02)), semaphore nahi. Data protect karna ho toh lock lo.

### Trap 6: latch ko har batch ke liye reuse kiya

```java
import java.util.concurrent.*;

public class LTrap6 {
    public static void main(String[] args) throws Exception {
        CountDownLatch batchDone = new CountDownLatch(2);     // created once, reused for every batch
        for (int batch = 1; batch <= 2; batch++) {
            for (int w = 1; w <= 2; w++) {
                int b = batch, id = w;
                new Thread(() -> {
                    try {
                        Thread.sleep(100L * id * b);
                    } catch (InterruptedException e) {
                        return;
                    }
                    System.out.println("batch " + b + " worker " + id + " done");
                    batchDone.countDown();
                }).start();
            }
            batchDone.await();
            System.out.println(">> batch " + batch + " complete");
        }
    }
}
```

**Answer:**

```text
batch 1 worker 1 done
batch 1 worker 2 done
>> batch 1 complete
>> batch 2 complete
batch 2 worker 1 done
batch 2 worker 2 done
```

Batch 1 ke baad count 0 hai aur 0 pe hi rehta hai. Batch 2 ka `await()` turant return hua, workers ka intezaar kiye bina; unke `countDown()` 0 pe no-op the. Ye "complete" galat hai, aur koi exception nahi aata. Fix: har batch ke liye naya `CountDownLatch`, ya reusable chahiye toh `CyclicBarrier`/`Phaser`.

### Trap 7: signal pehle, wait baad mein

```java
import java.util.concurrent.*;

public class STrap7 {
    public static void main(String[] args) throws Exception {
        Semaphore signal = new Semaphore(0);                  // zero permits: used as a signal
        signal.release();                                     // signal sent BEFORE anyone waits
        Thread waiter = new Thread(() -> {
            try {
                boolean got = signal.tryAcquire(1, TimeUnit.SECONDS);
                System.out.println("waiter got the signal? " + got);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        waiter.start();
        waiter.join();
    }
}
```

**Answer:** `waiter got the signal? true`, turant. [Chapter 2](#/topic/mt-02) ke Trap 5 mein `notify()` pehle hua tha aur baad wala `wait()` hamesha ke liye so gaya, kyunki notify koi state nahi chhodta. Semaphore ka signal ek **permit** hai, jo waiter aane tak pada rehta hai. Latch ke saath bhi same: count 0 hone ke baad aaya `await()` seedha nikal jaata hai. Isiliye ordering puzzles mein ye tools `wait`/`notify` se zyada safe hain.

::: card
@q Synchronizer kya hota hai, aur lock se kaise alag hai?
@a Lock shared **data** ko protect karta hai (ek waqt ek thread critical section mein). Synchronizer threads ka **control flow** coordinate karta hai: apne state (count, permits, parties) ke hisaab se thread ko rokta ya aage jaane deta hai. Examples: `CountDownLatch`, `CyclicBarrier`, `Semaphore`, `Phaser`, `Exchanger`, aur `BlockingQueue` bhi.
:::

::: card
@q `CountDownLatch` kaise kaam karta hai?
@a Count N se shuru. `countDown()` count ek ghatata hai aur block nahi karta; `await()` count 0 hone tak rukta hai, 0 hote hi saare waiters chhootte hain aur baad ke `await()` turant return karte hain. `await(timeout, unit)` boolean deta hai. One-shot hai, reset nahi hota; koi bhi thread kitni bhi baar `countDown()` kar sakta hai.
:::

::: card
@q `CountDownLatch` ke common patterns kaunse hain?
@a (1) Fan-in: main N parallel tasks ka intezaar kare, har task `finally` mein `countDown()`. (2) Start gate: `CountDownLatch(1)` pe saare threads `await()`, ek `countDown()` sabko ek saath chhodta hai (load tests, race reproduce karna). (3) Readiness: components ready hone pe `countDown()`, main `await(timeout)` se fail fast. (4) Tests: async listener `countDown()` kare, test `await(10, SECONDS)` kare.
:::

::: card
@q `countDown()` `finally` mein kyun, aur kab nahi?
@a Latch ka matlab "kaam khatam" hai toh `finally` mein, warna exception pe count kabhi 0 nahi hoga aur `await()` hamesha ke liye atak jaayega. Latch ka matlab "kaam safal" (readiness) hai toh sirf success pe `countDown()` karo, aur waiting side pe `await(timeout)` se failure detect karo. Dono cases mein `await` pe timeout lagao.
:::

::: card
@q `CyclicBarrier` kaise kaam karta hai? Barrier action kaun chalata hai?
@a N parties `await()` karti hain; aakhri party aate hi barrier trip hota hai. Optional barrier action **aakhri aane wale thread** pe chalta hai, baaki sab ke release hone se pehle. Phir barrier khud agli generation ke liye reset ho jaata hai (cyclic). `await()` arrival index return karta hai: pehle wale ko `parties - 1`, aakhri ko 0.
:::

::: card
@q `BrokenBarrierException` kab aata hai?
@a Jab barrier broken ho: koi waiting party interrupt hui, kisi ka `await(timeout)` time out hua (use `TimeoutException`), barrier action ne exception phenka, ya waiting ke dauraan `reset()` hua. Baaki waiting parties ko `BrokenBarrierException`, aur broken barrier pe har naya `await()` bhi turant yahi phenkta hai jab tak `reset()` na ho. All-or-none model, taaki koi party hamesha ke liye na ruke.
:::

::: card
@q `CountDownLatch` vs `CyclicBarrier`?
@a Latch: waiters doosre threads ke **events** ka intezaar karte hain; count karne wale rukte nahi; one-shot; koi action nahi. Barrier: fixed parties **ek doosre** ka intezaar karti hain; har party khud rukti hai; reusable; trip pe barrier action; ek party fail ho toh sabko `BrokenBarrierException`. Latch fan-in/start gate ke liye, barrier multi-round parallel algorithms ke liye.
:::

::: card
@q `Semaphore` kya hai? Main methods?
@a Permits ki ginti. `acquire()` permit leta hai ya milne tak rukta hai; `release()` permit wapas deta hai; `tryAcquire()` turant true/false; `tryAcquire(timeout, unit)` thodi der koshish. Use: concurrency limit (bulkhead), resource pool, threads ke beech signaling (`Semaphore(0)`). Default non-fair; `new Semaphore(n, true)` fair.
:::

::: card
@q Binary semaphore aur mutex (`ReentrantLock`) mein kya farak hai?
@a Semaphore mein ownership nahi: koi bhi thread `release()` kar sakta hai, galat release pe koi error nahi, permits badh jaate hain. Reentrant nahi: same thread doosri baar `acquire()` pe khud se atak jaata hai. Conditions nahi. Lock: sirf owner unlock kare (warna `IllegalMonitorStateException`), reentrant, `newCondition()`. Data protect karne ke liye lock; signaling/limits ke liye semaphore.
:::

::: card
@q Semaphore pe bina `acquire()` ke `release()` karo toh kya hoga?
@a Koi error nahi, permits ek badh jaate hain: `Semaphore(2)` effectively `Semaphore(3)` ban jaata hai. Javadoc kehta hai release karne wale thread ne acquire kiya ho, ye zaroori nahi; correctness programming convention pe hai. Classic bug: `acquire()` ko `try` ke andar rakhna, interrupt pe `finally` bina liye permit wapas kar deta hai. Sahi idiom: `acquire()` try ke bahar, `release()` finally mein.
:::

::: card
@q Fair aur non-fair semaphore mein kya farak hai?
@a Non-fair (default) barging allow karta hai: naya thread queue mein ruke threads se pehle permit le sakta hai; throughput zyada, starvation possible. Fair: FIFO order mein permits. Trap: untimed `tryAcquire()` fair semaphore pe bhi fairness ignore karke barge karta hai; fairness chahiye toh `tryAcquire(0, TimeUnit.SECONDS)`. Resource access wale semaphores fair rakhna javadoc ki salaah hai.
:::

::: card
@q Semaphore, rate limiter aur fixed thread pool mein kya farak hai?
@a Semaphore **concurrent** in-flight calls limit karta hai (ek waqt pe N), caller ke apne thread pe. Rate limiter **per time** limit karta hai (N calls per second, token bucket). Fixed thread pool kaam ko apne N threads pe chalata hai; limit uska side-effect hai. `Semaphore(5)` aur 10 ms ki calls = ~500 calls/second, toh woh rate limiter nahi hai.
:::

::: card
@q `Phaser` kya hai aur kab latch/barrier se behtar hai?
@a Java 7 ka reusable barrier jismein parties dynamic hain: `register()`/`bulkRegister()` se judo, `arriveAndDeregister()` se niklo. Phase number har advance pe badhta hai; `arrive()` non-blocking hai, `awaitAdvance(phase)` wait karta hai, `arriveAndAwaitAdvance()` barrier jaisa. `onAdvance()` override karke har phase pe action aur termination. Behtar jab parties ki ginti badalti ho, multi-phase kaam mein termination chahiye, ya bahut parties hon (tiering).
:::

::: card
@q `Exchanger` kya hai?
@a Do threads ka rendezvous point: dono `exchange(x)` call karte hain, partner aane tak rukte hain, aur ek doosre ka object le ke lautte hain (timeout version `TimeoutException` deta hai). Use: double buffering, jahan filler bhara buffer de ke khaali leta hai. Har exchange happens-before deta hai.
:::

::: card
@q Virtual threads ke saath DB ya external API pe concurrency kaise limit karoge?
@a Virtual threads pool nahi karte, har task ka apna virtual thread. Limit ke liye `Semaphore(n)`: `acquire()` try ke bahar, call, `release()` finally mein. Virtual thread `acquire()` pe park hote hi carrier se unmount ho jaata hai, toh hazaaron waiters sasta hai. Agar resource khud blocking pool hai (HikariCP), toh woh hi semaphore ka kaam karta hai. Spring Framework 7 mein `@ConcurrencyLimit` same idea declaratively deta hai.
:::

::: card
@q Synchronizers memory visibility ke baare mein kya guarantee dete hain?
@a Sab happens-before dete hain: `countDown()` se pehle ke actions → `await()` return ke baad; `release()` se pehle → successful `acquire()` ke baad; barrier pe `await()` se pehle → barrier action → baaki ke `await()` return ke baad; Phaser mein arrive se pehle → advance ke baad. Toh workers results plain fields/arrays mein likh sakte hain aur waiter unhe bina `volatile` ke sahi padhta hai.
:::

::: card
@q LeetCode "Print in Order" aur "Print FooBar Alternately" kaise solve karoge?
@a Print in Order: do `CountDownLatch(1)`; `first()` print karke `firstDone.countDown()`, `second()` pehle `firstDone.await()`, phir print, phir `secondDone.countDown()`; `third()` `secondDone.await()`. FooBar: baar-baar signal chahiye toh latch nahi, do semaphores `fooTurn = 1`, `barTurn = 0`; foo: acquire fooTurn, print, release barTurn; bar ulta. Dono signal yaad rakhte hain, lost-notify nahi hota.
:::

::: card
@q `CountDownLatch` vs `Thread.join()` vs `CompletableFuture.allOf()`?
@a `join()` ek specific thread ke **khatam** hone ka intezaar hai; reference chahiye aur pool threads kabhi khatam nahi hote. Latch kisi bhi thread ke **event** ka intezaar hai, pool ke saath chalta hai, timeout deta hai. `CompletableFuture.allOf()` modern fan-in hai jo results aur exceptions bhi compose karta hai. Callback/listener-based kaam ya tests mein latch; apne async tasks ke liye `CompletableFuture`.
:::

::: quiz
@q `CountDownLatch latch = new CountDownLatch(3);` Ek hi thread 5 baar `latch.countDown()` call karta hai. `latch.getCount()` kya hoga?
@options
- -2
- 0
- 3, kyunki ek thread sirf ek baar count kar sakta hai
- `IllegalStateException`
@answer 2
@explain Count 0 pe ruk jaata hai; 0 pe `countDown()` no-op hai. Latch ownership track nahi karta, toh ek thread teeno count ghata sakta hai.
:::

::: quiz
@q `CyclicBarrier(3)` aur `Executors.newFixedThreadPool(2)`. Teen tasks submit kiye, har ek `barrier.await()` (bina timeout) call karta hai. Kya hoga?
@options
- Teeno barrier paar kar lenge
- Pehle do tasks barrier pe hamesha ke liye ruke rahenge, teesra kabhi chalega hi nahi
- Teesra task `BrokenBarrierException` paayega aur baaki do paar ho jaayenge
- `IllegalArgumentException`, kyunki parties pool size se zyada hain
@answer 2
@explain Dono pool threads barrier pe atke hain, teesra task queue mein thread ka intezaar kar raha hai jo kabhi free nahi hoga: thread starvation deadlock. Pool size ≥ parties rakho, ya `await` pe timeout lagao.
:::

::: quiz
@q `Semaphore s = new Semaphore(2);` Kisi ne kabhi `acquire()` nahi kiya, par ek `release()` call hua. `s.availablePermits()`?
@options
- 2, extra release ignore hota hai
- 3
- `IllegalMonitorStateException`
- 1
@answer 2
@explain Semaphore mein ownership nahi hai aur release pe koi check nahi. Har `release()` ek permit badhata hai, chahe pehle acquire hua ho ya nahi. Isiliye galat jagah ka release limit ko chupchaap badha deta hai.
:::

::: quiz
@q `CyclicBarrier` ka barrier action kis thread pe chalta hai?
@options
- Ek alag internal thread pe
- Jis thread ne barrier banaya tha
- Us party pe jo barrier pe **aakhri** pahunchi
- Us party pe jo **pehle** pahunchi
@answer 3
@explain Aakhri party ka `await()` barrier trip karta hai, wahi thread action chalata hai, aur uske baad sab release hote hain. Uska arrival index 0 hota hai.
:::

::: quiz
@q Teen parties ka `CyclicBarrier`. Party A `await(300, MILLISECONDS)`, party B `await()` (bina timeout), party C kabhi nahi aati. Kya hoga?
@options
- A ko `TimeoutException`, B hamesha ke liye ruka rahega
- A ko `TimeoutException`, B ko `BrokenBarrierException`
- Dono ko `TimeoutException`
- Dono hamesha ke liye ruke rahenge
@answer 2
@explain A ka timeout barrier ko broken kar deta hai aur saare waiters ko jaga deta hai. B ko `BrokenBarrierException` milta hai, chahe uska `await` bina timeout ka tha.
:::

::: quiz
@q Inme se kaunsa synchronizer **reset/reuse nahi** ho sakta?
@options
- `CyclicBarrier`
- `Phaser`
- `CountDownLatch`
- `Semaphore`
@answer 3
@explain `CountDownLatch` one-shot hai: count 0 hone ke baad wapas set karne ka koi method nahi. Barrier har trip pe nayi generation shuru karta hai, Phaser phases mein chalta hai, Semaphore ke permits aate-jaate rehte hain.
:::

::: quiz
@q `new Semaphore(1, true)` (fair). Ek thread `acquire()` mein queue mein ruka hai. Permit release hote hi doosra thread `tryAcquire()` (bina timeout) call karta hai. Kya ho sakta hai?
@options
- `tryAcquire()` hamesha false dega, kyunki semaphore fair hai
- `tryAcquire()` permit le sakta hai, kyunki untimed `tryAcquire()` fairness ignore karta hai
- `IllegalStateException`
- Dono threads ko permit mil jaayega
@answer 2
@explain Javadoc: untimed `tryAcquire()` fair semaphore pe bhi barge karta hai. Fairness respect karni hai toh `tryAcquire(0, TimeUnit.SECONDS)` use karo.
:::

::: quiz
@q Virtual threads use kar rahe ho aur ek payment API ek saath 20 se zyada calls nahi jhel sakti. Sabse sahi tareeka?
@options
- 20 virtual threads ka fixed pool banao
- Har call ke liye virtual thread, aur call ke around `Semaphore(20)` ka acquire/release
- `Thread.sleep()` se calls ke beech gap daalo
- `synchronized` method, taaki ek waqt pe ek hi call jaaye
@answer 2
@explain Virtual threads pool nahi kiye jaate; concurrency limit ke liye `Semaphore` bana hai. `acquire()` pe ruke virtual threads carrier se unmount ho jaate hain, toh hazaaron waiters bhi sasta hai.
:::

::: quiz
@q Ek batch job har batch ke liye **wahi** `CountDownLatch(2)` reuse karti hai (batch 1 ke baad naya nahi banati). Batch 2 mein kya hoga?
@options
- `await()` batch 2 ke dono workers ka intezaar karega
- `await()` turant return karega, kyunki count pehle se 0 hai
- `countDown()` `IllegalStateException` phenkega
- Count apne aap 2 pe reset ho jaayega
@answer 2
@explain Latch one-shot hai: count 0 pe hi rehta hai, `await()` turant nikal jaata hai aur workers ke `countDown()` no-op hain. Har batch ke liye naya latch, ya `CyclicBarrier`/`Phaser`.
:::
