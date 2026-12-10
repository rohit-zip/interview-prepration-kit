# Virtual threads & pinning

[Chapter 1](#/topic/mt-01) mein dekha ki `new Thread()` ek **platform thread** banata hai jo 1:1 OS thread pe map hota hai, aur [chapter 2](#/topic/mt-02) ke end mein JEP 491 ka naam aaya. Ab poori kahani: thread-per-request model kahan tootta hai, virtual threads andar se kaise kaam karte hain (carrier, mount, unmount), unhe kaise banate hain, 1 lakh sleepy tasks ka demo, kahan madad karte hain aur kahan bilkul nahi, teen rules (pool mat karo, Semaphore se limit karo, ThreadLocal caches se bacho), **pinning** aur Java 24 ka fix, Java 25 pe kya ab bhi pin karta hai aur use JFR se kaise pakdo, thread dumps, structured concurrency aur scoped values ki jhalak, Spring Boot ka ek property wala switch, aur aakhir mein 7 interview traps. Saare outputs JDK 25 (Apple M3 Pro, 11 cores) pe chala ke liye gaye hain; jahan JDK 21 se compare kiya hai, wahan saaf likha hai.

## Problem: thread-per-request ki deewar

Typical Spring MVC service ka model **thread-per-request** hai: Tomcat har request ko ek thread deta hai, aur wahi thread controller, service, DB call, HTTP call sab karta hai. Code seedha-saadha blocking hai: `repo.findById()` likha, result aaya, aage badhe. Padhna, debug karna, stack trace samajhna, sab aasaan.

Dikkat ye hai ki request ka zyada time thread **intezaar** mein bitata hai. Maan lo ek request 100 ms leti hai, jisme 5 ms CPU ka kaam hai aur 95 ms DB/HTTP ka wait. Wait karta hua thread CPU nahi khaata, par **thread pakde rakhta hai**. Little's law se: throughput ≤ concurrency / latency. Tomcat ke default 200 threads aur 100 ms latency pe max ~2000 requests/second, chahe CPU 10% hi busy ho. Request 2001 ko thread chahiye, sab 200 wait kar rahe hain, toh woh queue mein lag jaati hai.

"Threads badha do" kyun nahi? Platform thread mehenga hai: OS native thread banata hai, uska stack reserve karta hai (64-bit Linux pe default 1 MB), scheduling OS karta hai aur har context switch kernel se hoke jaata hai. Hazaaron chal jaate hain, lakhon nahi.

### Purana workaround: async aur reactive

Industry ka jawab tha: **thread ko block hi mat hone do**. `CompletableFuture` chains ([chapter 8](#/topic/mt-08)) ya reactive frameworks (Spring WebFlux, Project Reactor) mein I/O start karke thread turant chhod do, aur result aane pe callback chalao. Thode se threads lakhon requests sambhal lete hain. Keemat:

- Code `thenCompose`/`flatMap` operators ki chain ban jaata hai; loops, `try/catch` aur early return jaise normal constructs awkward ho jaate hain.
- Stack traces tootay hue: exception pe dikhta hai ki event loop ka koi operator fail hua, ye nahi ki kis business flow se aaya.
- Poora stack non-blocking hona chahiye (JDBC ki jagah R2DBC jaisa driver). Ek bhi galti se blocking call event loop ko rok deti hai.
- `ThreadLocal` pe tika context (MDC logging, security context, transactions) har hop pe manually propagate karna padta hai.

Virtual threads ulta approach lete hain: code blocking hi rehne do, **thread ko itna sasta bana do** ki har task ko apna thread mil sake.

## Virtual threads: andar kya hota hai

Virtual threads Java 19 aur 20 mein preview the, aur **Java 21 mein final** hue (JEP 444). Virtual thread bhi `java.lang.Thread` ka hi instance hai, toh `Thread` ke saare rules (states, interrupt, `join`, exceptions) us pe lagte hain. Farak ye hai ki woh kisi OS thread se permanently bandha nahi hai.

### Carrier threads aur M:N scheduling

JDK ka ek built-in scheduler hai: ek dedicated **`ForkJoinPool`** (FIFO mode), jiske worker platform threads ko **carrier threads** kehte hain. Default mein carriers ki parallelism = `Runtime.availableProcessors()` (cores), aur pool zaroorat pe temporarily badh ke default max 256 tak ja sakta hai (JDK 25 source: `VirtualThread.createDefaultScheduler()`, properties `jdk.virtualThreadScheduler.parallelism` aur `jdk.virtualThreadScheduler.maxPoolSize`). Ise normally chhedne ki zaroorat nahi.

Jab virtual thread ka code chalna hota hai, scheduler use kisi free carrier pe **mount** karta hai. Lakhon virtual threads, thode se carriers: ye **M:N** mapping hai.

```mermaid
flowchart LR
    subgraph V["Virtual threads: lakhon, stacks heap pe"]
        V1["VT-1: CPU pe chal raha"]
        V2["VT-2: CPU pe chal raha"]
        V3["VT-3: sleep, unmounted"]
        V4["VT-4: socket read, unmounted"]
    end
    subgraph C["Carriers: ForkJoinPool, cores jitne"]
        C1["carrier-1"]
        C2["carrier-2"]
    end
    V1 -->|mounted| C1
    V2 -->|mounted| C2
    C1 --> OS1["OS thread"]
    C2 --> OS2["OS thread"]
```

### Mount aur unmount

Asli jaadu yahan hai. Virtual thread jab kisi blocking operation pe pahunchta hai (`Thread.sleep`, socket read/write, `BlockingQueue.take`, `ReentrantLock.lock` ka wait, `Semaphore.acquire`, `Future.get`, aur Java 24 se `synchronized` bhi), toh JDK uske stack frames ko heap pe copy kar deta hai (internally ek continuation + "stack chunk" objects) aur virtual thread carrier se **unmount** ho jaata hai. Carrier free hai, woh kisi doosre ready virtual thread ko chala leta hai. Jab I/O ka data aa jaata hai ya sleep khatam hota hai, virtual thread phir se runnable banta hai aur **kisi bhi** free carrier pe mount hoke usi line se aage chalta hai.

```mermaid
sequenceDiagram
    participant VT as Virtual thread
    participant C as Carrier
    participant H as Heap
    VT->>C: mount, code chalta hai
    VT->>VT: socket read, data abhi nahi aaya
    VT->>H: stack frames save, unmount
    Note over C: carrier free, doosra virtual thread chalao
    H-->>VT: data aaya, phir runnable
    VT->>C: kisi bhi free carrier pe mount, wahi line se aage
```

Tumhare code ko kuch pata nahi chalta: `socket.read()` waise hi block karta dikhta hai. Block sirf virtual thread hota hai, OS thread nahi.

### Virtual thread itna sasta kyun

- Koi OS thread nahi banta; virtual thread banana ek chhota Java object allocate karne jaisa hai.
- Stack heap pe hai aur utna hi bada jitni gehri call chain; fixed 1 MB reserve nahi.
- Switching JVM ke andar hoti hai (continuation yield/resume), kernel context switch nahi.

Kuch properties jo interview mein poochhi jaati hain (neeche demo mein verified): virtual thread **hamesha daemon** hai (`setDaemon(false)` exception deta hai), priority hamesha `NORM_PRIORITY` (5) rehti hai aur `setPriority` ka asar nahi, aur default mein uska **naam khaali string** hai. Aur ek important baat: JDK 25 ka scheduler virtual threads ko **time-slice nahi karta**. Jo virtual thread CPU pe lagatar ghoom raha hai aur kabhi block nahi hota, woh apna carrier tab tak nahi chhodta (Trap 2 mein demo).

## Virtual threads banana

Teen common tareeke, ek program mein:

```java
import java.util.concurrent.*;

public class CreateVirtual {
    public static void main(String[] args) throws Exception {
        // 1. Builder API: name + start
        Thread t1 = Thread.ofVirtual().name("vt-builder").start(() ->
                System.out.println("1: " + Thread.currentThread()));

        // 2. Shortcut: unnamed virtual thread
        Thread t2 = Thread.startVirtualThread(() ->
                System.out.println("2: " + Thread.currentThread()));

        // 3. Executor: one new virtual thread per submitted task
        try (ExecutorService exec = Executors.newVirtualThreadPerTaskExecutor()) {
            Future<String> f = exec.submit(() -> "3: " + Thread.currentThread());
            System.out.println(f.get());
        }                                    // close() waits for all submitted tasks

        t1.join();
        t2.join();
        System.out.println("isVirtual=" + t1.isVirtual() + ", daemon=" + t1.isDaemon()
                + ", priority=" + t1.getPriority() + ", unnamed name='" + t2.getName() + "'");
        System.out.println("main: " + Thread.currentThread() + " isVirtual=" + Thread.currentThread().isVirtual());
    }
}
```

Sample output (pehli teen lines ka order aur carrier numbers har run mein badal sakte hain):

```text
2: VirtualThread[#28]/runnable@ForkJoinPool-1-worker-2
1: VirtualThread[#26,vt-builder]/runnable@ForkJoinPool-1-worker-1
3: VirtualThread[#30]/runnable@ForkJoinPool-1-worker-2
isVirtual=true, daemon=true, priority=5, unnamed name=''
main: Thread[#3,main,5,main] isVirtual=false
```

`toString()` mein `@ForkJoinPool-1-worker-2` us pal ka **carrier** hai. Thread 2 aur 3 dono `worker-2` pe chale: carrier ek baar ka saathi nahi, scheduler jise chahe use deta hai.

Baaki API:

- `Thread.ofVirtual().unstarted(r)`: thread banao, `start()` baad mein.
- `Thread.ofVirtual().name("order-", 0).factory()`: `ThreadFactory` jo `order-0`, `order-1`, ... naam deta hai. Isse `Executors.newThreadPerTaskExecutor(factory)` banao, toh executor ke threads ke naam bhi aa jaate hain (debugging section mein use kiya hai).
- `new Thread(...)` aur `Thread.ofPlatform()` hamesha **platform** thread banate hain. `Thread.isVirtual()` se check karo.
- `ExecutorService` Java 19 se `AutoCloseable` hai: `close()` naye tasks band karta hai aur submitted tasks ke khatam hone ka **intezaar** karta hai. Isliye try-with-resources block ke baad saare tasks done hote hain.

## Demo: 1 lakh tasks, har ek 10 ms ka "I/O"

Har task 10 ms sleep karta hai (DB/HTTP call ka stand-in). Pehle virtual thread per task, phir 200 platform threads ka fixed pool (Tomcat ka default max):

```java
import java.lang.management.*;
import java.time.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class SleepyTasks {
    static final int TASKS = 100_000;

    // Each task "waits for I/O" for 10 ms (sleep stands in for a DB or HTTP call)
    static long run(ExecutorService executor) {
        AtomicInteger done = new AtomicInteger();
        long start = System.nanoTime();
        try (executor) {                                // close() waits until every task has finished
            for (int i = 0; i < TASKS; i++) {
                executor.submit(() -> {
                    Thread.sleep(Duration.ofMillis(10));
                    return done.incrementAndGet();
                });
            }
        }
        long ms = (System.nanoTime() - start) / 1_000_000;
        System.out.println("  tasks done = " + done.get() + ", time = " + ms + " ms");
        return ms;
    }

    public static void main(String[] args) {
        ThreadMXBean mx = ManagementFactory.getThreadMXBean();   // counts platform threads only

        System.out.println("Virtual thread per task:");
        run(Executors.newVirtualThreadPerTaskExecutor());
        System.out.println("  peak platform threads so far = " + mx.getPeakThreadCount());

        System.out.println("Fixed pool of 200 platform threads (Tomcat's default max):");
        run(Executors.newFixedThreadPool(200));
        System.out.println("  peak platform threads so far = " + mx.getPeakThreadCount());
    }
}
```

Sample output (M3 Pro, 11 cores; timings machine pe depend karti hain):

```text
Virtual thread per task:
  tasks done = 100000, time = 425 ms
  peak platform threads so far = 19
Fixed pool of 200 platform threads (Tomcat's default max):
  tasks done = 100000, time = 6555 ms
  peak platform threads so far = 219
```

Mere chaar runs mein virtual: 142 se 497 ms; fixed pool: 5.9 se 6.6 second. Hisaab seedha hai. Pool mein ek waqt pe sirf 200 tasks so sakte hain, toh 1,00,000 × 10 ms / 200 = kam se kam 5 second. Virtual threads mein saare 1 lakh ek saath so jaate hain, toh time zyadatar threads banane aur schedule karne ka hai. Aur ye sab sirf **19 platform threads** pe hua: JVM ke apne internal threads plus 11 carriers (ek alag run mein maine carriers gine, exactly 11, cores jitne).

::: warn
Ye demo virtual threads ka **best case** hai: kaam 100% wait hai aur wait ka koi bahari limit nahi. Real app mein 1 lakh requests ek saath DB tak pahunchengi toh DB ka connection pool aur DB khud bottleneck banenge (Spring section). Virtual threads waiting ko sasta banate hain, downstream ko tez nahi.
:::

## Kahan madad karte hain, kahan nahi

**Madad karte hain:**

- **High-concurrency, I/O-bound** kaam: bahut saari requests ek saath, har ek zyada time DB, HTTP, queue ya file ke intezaar mein. Thread-per-request servers, ek request mein kai services ko fan-out calls, message consumers.
- **Simple blocking code** rakhte hue scalability: normal loops, `try/catch`, readable stack traces, debugger mein step-by-step. Reactive ki complexity ke bina.

**Madad nahi karte:**

- **CPU-bound** kaam (encryption, image resize, JSON ka bada parsing): cores utne hi hain. Carriers cores jitne hain, toh virtual threads se zyada parallelism nahi milta. Mere quick test mein 64 CPU-heavy tasks fixed pool (11 threads) aur virtual threads dono pe lagbhag same time mein khatam hue. Aur time-slicing na hone se lambe CPU tasks baaki virtual threads ko carriers ke liye wait karwa sakte hain. CPU kaam ke liye cores-sized platform pool ya `ForkJoinPool` ([chapter 7](#/topic/mt-07)).
- **Ek request ki latency:** virtual thread "fast thread" nahi hai. Code wahi instructions chalata hai; 100 ms ki request 100 ms hi legi. Faayda **throughput** mein hai: ek saath zyada requests.
- **Kam concurrency** wale apps: agar kabhi 50 se zyada requests ek saath aati hi nahi, toh 200 platform threads already kaafi hain.

::: interview
"Virtual threads se meri app fast ho jaayegi?" ka crisp jawab: "Latency nahi, throughput. Virtual threads blocking wait ko sasta banate hain, toh I/O-bound workload mein zyada concurrent requests sambhal sakte hain bina reactive code ke. CPU-bound kaam mein koi faayda nahi, aur bottleneck DB pool ya downstream service pe shift ho jaata hai."
:::

## Teen rules

### Rule 1: virtual threads ko pool mat karo

Pool isliye banaye jaate hain kyunki platform threads mehenge aur kam hain. Virtual threads na mehenge hain na kam, toh har **task** ko naya virtual thread do aur kaam khatam hone pe use jaane do. `Executors.newFixedThreadPool(200, Thread.ofVirtual().factory())` compile hoga aur chalega bhi, par tumne virtual threads ka poora faayda 200 ki limit mein band kar diya (Trap 1 mein numbers), aur reuse ki wajah se ek task ka `ThreadLocal` doosre task tak leak bhi ho sakta hai.

### Rule 2: concurrency limit chahiye? `Semaphore` lo

Pool ka ek side-effect useful tha: payment gateway ko 20 se zyada parallel calls nahi jaati thi. Virtual threads ke saath ye limit **resource pe** lagao, threads pe nahi. Seedha tool `Semaphore` hai ([chapter 10](#/topic/mt-10)):

```java
import java.util.concurrent.*;

class PaymentGateway {
    private final Semaphore permits = new Semaphore(20);   // at most 20 parallel calls to the gateway

    String charge(int orderId) throws InterruptedException {
        permits.acquire();                                  // a waiting virtual thread unmounts: cheap
        try {
            return callRemote(orderId);                     // the slow remote call
        } finally {
            permits.release();
        }
    }

    private String callRemote(int orderId) throws InterruptedException {
        Thread.sleep(20);
        return "charged-" + orderId;
    }
}
```

Threads unlimited rehte hain (har call ka apna virtual thread), limit sirf us resource pe hai jise zaroorat hai, aur `acquire()` pe ruke virtual threads unmounted pade rehte hain. Chapter 10 ke `VirtualThrottle` demo mein 1000 virtual threads aur 10 permits ke saath peak concurrency 10 hi rahi; maine yahi pattern 20 permits aur 1000 virtual threads ke saath chalaya (counters laga ke), toh peak 20 aaya. DB aur doosri services ko alag limits mil sakti hain. Spring Framework 7 mein yahi kaam `@ConcurrencyLimit` annotation se bhi hota hai (Spring section).

### Rule 3: `ThreadLocal`-heavy designs se bacho

`ThreadLocal` virtual threads pe **kaam karta hai** (har virtual thread ki apni copy, carrier ki nahi), isliye MDC jaisa purana code chal jaata hai. Par do patterns toot jaate hain ([chapter 12](#/topic/mt-12) mein demo aur detail):

1. **Expensive object cache per thread**: platform pool mein 8 threads = 8 cached objects, saare tasks reuse karte. Virtual threads mein har task naya thread hai, toh har task naya object banata hai. Chapter 12 ke demo mein 10,000 tasks pe fixed pool of 8 ne 8 buffers banaye aur virtual threads ne 10,000 (64 KB each, ~625 MB allocation); maine apne version mein bhi exactly 8 vs 10,000 dekha.
2. **Memory**: lakhon virtual threads ek saath zinda × har ek ki `ThreadLocal` copy = bahut heap.

Fix: thread-safe immutable object share karo (`SimpleDateFormat` per thread ki jagah ek `DateTimeFormatter`), ya sach mein mehengi cheez ho toh ek explicit object pool. Request context (request id, user) ke liye `ThreadLocal` ki jagah **`ScopedValue`** (neeche). Kaun-se ThreadLocals virtual threads pe set ho rahe hain, ye dhoondhne ke liye JDK 25 mein `-Djdk.traceVirtualThreadLocals` system property hai.

## Pinning

### Pinning kya hai

Unmount hamesha possible nahi hota. Agar virtual thread aisi jagah block hota hai jahan JDK uska stack carrier se utaar nahi sakta, toh woh **pinned** hai: virtual thread block, aur saath mein uska **carrier bhi block**. Carrier sirf cores jitne hain; agar saare pinned ho gaye, toh baaki hazaaron runnable virtual threads ko chalne ki jagah hi nahi milti.

Pinning se program **galat** nahi hota, bas scalability chali jaati hai. Worst case mein hang bhi: saare carriers pinned hain aur kisi lock ka wait kar rahe hain, aur jis virtual thread ko woh lock chhodna hai use chalne ke liye carrier hi nahi mil raha. Java 21 pe production mein aise hangs report hue the. Kuch blocking operations mein JDK temporarily extra carrier jod ke compensate karta hai (isi liye max pool size 256 hai), par ye har pinning case pe nahi hota.

### Java 21-23: `synchronized` pin karta tha

Java 21 mein monitor (`synchronized` ka lock) **carrier thread** ke naam pe hota tha. Isliye virtual thread `synchronized` block/method ke andar block hota (I/O, `sleep`, `Object.wait()`, kisi lock ka wait), toh unmount nahi ho sakta tha. Doosra cause: stack pe **native method** ya foreign function ka frame. Us waqt ki advice thi: blocking calls ke around `synchronized` ki jagah `ReentrantLock` ([chapter 4](#/topic/mt-04)), aur kai libraries aur JDBC drivers ne andar yahi badlaav kiya.

### JEP 491 (Java 24): `synchronized` bina pinning ke

JEP 491 ne monitors ko virtual thread ka bana diya, carrier se independent. Ab virtual thread teeno jagah unmount ho sakta hai: `synchronized` block ke andar block hote hue, `synchronized` entry pe monitor ka wait karte hue, aur `Object.wait()` mein. Java 25 LTS pe ye sab milta hai.

Demo: sirf **ek carrier** rakha, taaki pinning seedha time mein dikhe. Do virtual threads, har ek apna alag lock (koi contention nahi) pakad ke 500 ms "I/O" karta hai:

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class PinningDemo {
    // Two virtual threads, each holding its OWN lock (no contention) while "doing I/O" for 500 ms
    static long timeTwoTasks(Runnable task) throws InterruptedException {
        long start = System.nanoTime();
        Thread a = Thread.ofVirtual().start(task);
        Thread b = Thread.ofVirtual().start(task);
        a.join();
        b.join();
        return (System.nanoTime() - start) / 1_000_000;
    }

    static void sleep500() {
        try { Thread.sleep(500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    public static void main(String[] args) throws Exception {
        // Only ONE carrier thread, so any pinning shows up as lost time.
        // Must be set before the first virtual thread is created.
        System.setProperty("jdk.virtualThreadScheduler.parallelism", "1");

        long syncMs = timeTwoTasks(() -> {
            Object lock = new Object();
            synchronized (lock) { sleep500(); }       // blocking while holding a monitor
        });
        long lockMs = timeTwoTasks(() -> {
            ReentrantLock lock = new ReentrantLock();
            lock.lock();
            try { sleep500(); } finally { lock.unlock(); }
        });
        System.out.println("Java " + Runtime.version().feature()
                + " | synchronized + sleep: " + syncMs + " ms | ReentrantLock + sleep: " + lockMs + " ms");
    }
}
```

Same file dono JDKs pe (JDK 21.0.5 aur 25.0.5; har ek pe teen runs, numbers ±10 ms):

```text
Java 25 | synchronized + sleep: 514 ms | ReentrantLock + sleep: 508 ms
Java 21 | synchronized + sleep: 1025 ms | ReentrantLock + sleep: 510 ms
```

Java 21 pe pehla thread `synchronized` ke andar sote hue akele carrier ko pin karke baitha raha, toh doosra uske baad chala: 2 × 500 ms. `ReentrantLock` ke saath dono ne ek saath sleep kiya. Java 25 pe dono cases 500 ms. Ek aur run mein maine contended entry bhi check ki (A monitor pakad ke soya, B usi monitor ka wait, C sirf 100 ms sleep): Java 25 pe C 159 ms pe chal gaya, Java 21 pe 624 ms pe, kyunki wahan carrier A ne pin kar rakha tha.

`jdk.virtualThreadScheduler.parallelism` yahan sirf demo ke liye hai: scheduler pehle virtual thread ke saath banta hai, isliye property usse pehle set honi chahiye. Production mein ise mat chhedo.

::: tip
Java 25 pe "virtual threads ke liye `synchronized` hatao, `ReentrantLock` lagao" wali blanket advice ab zaroori nahi. `ReentrantLock` tab lo jab uske features chahiye (`tryLock`, timeout, fairness, multiple `Condition`s). Agar team abhi Java 21 pe hai, toh advice abhi bhi valid hai: blocking I/O ke around `synchronized` mat rakho.
:::

### Java 25 pe ab bhi kya pin karta hai

Oracle ke JDK 25 virtual threads guide ke hisaab se: virtual thread jab **native method ya foreign function** (FFM API) chala raha hai, tab pinned hai. Maine do cases JFR se verify kiye:

1. **Native frame stack pe**: FFM se libc ka `qsort` call kiya jiska comparator ek Java upcall tha aur andar `sleep` karta tha. Har comparison pe `jdk.VirtualThreadPinned` event aaya, reason `Native or VM frame on stack`.
2. **Class initializer ke andar block karna**: `static { ... }` block (class ka `<clinit>`) mein blocking call. Neeche demo hai.

Ek related baat jo pinning event nahi dikhata: kuch file I/O aur DNS lookup (`InetAddress`) OS ki blocking calls hain, aur us dauraan carrier busy rehta hai. JDK in jagahon pe carrier pool ko temporarily badha ke compensate karta hai (source mein `jdk.internal.misc.Blocker`).

### JFR se pakdo: `jdk.VirtualThreadPinned`

JDK Flight Recorder ka `jdk.VirtualThreadPinned` event tab record hota hai jab virtual thread pinned rehte hue block hua aur ye **threshold** se lamba chala. JDK ki `default.jfc` settings mein ye event enabled hai, threshold **20 ms**. JDK 25 pe event ke fields mein `blockingOperation`, `pinnedReason` aur `carrierThread` hain. (JDK 21 ke event mein `pinnedReason` field nahi tha; wahan pinned stacks print karne ke liye `-Djdk.tracePinnedThreads=full` system property bhi thi. JDK 25 ke source mein ye property hai hi nahi; set karo toh chupchap ignore hoti hai.)

App ke andar hi JFR stream chala ke dekho:

```java
import java.time.*;
import jdk.jfr.consumer.*;

public class PinDetector {
    static void ioCall(long ms) {                         // stands in for a blocking DB/HTTP call
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    static class ExchangeRates {
        static final double USD_INR;
        static {                                          // class initializer doing blocking work
            ioCall(100);
            USD_INR = 88.5;
        }
    }

    public static void main(String[] args) throws Exception {
        try (RecordingStream rs = new RecordingStream()) {        // in-process JFR, no files needed
            rs.enable("jdk.VirtualThreadPinned").withThreshold(Duration.ofMillis(20));
            rs.onEvent("jdk.VirtualThreadPinned", e -> System.out.println(
                    "PINNED for " + e.getDuration().toMillis() + " ms, reason: " + e.getString("pinnedReason")));
            rs.startAsync();

            Thread.ofVirtual().start(() -> {
                synchronized (PinDetector.class) { ioCall(100); }    // blocking inside synchronized
            }).join();
            System.out.println("case 1 done: synchronized + blocking call");

            Thread.ofVirtual().start(() -> System.out.println("rate = " + ExchangeRates.USD_INR)).join();
            System.out.println("case 2 done: blocking inside a static initializer");

            rs.stop();                                    // flushes, so pending events are printed
        }
    }
}
```

Output (JDK 25, teeno runs mein same; sirf ms 101-107 ke beech; event asynchronously aata hai isliye aakhir mein dikhta hai):

```text
case 1 done: synchronized + blocking call
rate = 88.5
case 2 done: blocking inside a static initializer
PINNED for 107 ms, reason: VM call to PinDetector$ExchangeRates.<clinit> on stack
```

Case 1 (`synchronized` + sleep) ka koi event nahi: JEP 491 ka asar. Case 2 pin hua. Yahi file JDK 21 pe chalao toh `synchronized` wala event bhi aata hai, aur `getString("pinnedReason")` pe `IllegalArgumentException: Attempt to get unknown field "pinnedReason"` milta hai, kyunki tab ye field tha hi nahi.

Production mein file recording lo:

```text
java -XX:StartFlightRecording=filename=pin.jfr -jar app.jar
jcmd <pid> JFR.start duration=60s filename=pin.jfr      # already running app
jfr print --events jdk.VirtualThreadPinned pin.jfr
```

`jfr print` ka asli output (ye default mein stack ke top 5 frames dikhata hai):

```text
jdk.VirtualThreadPinned {
  startTime = 11:24:33.275 (2026-12-10)
  duration = 105 ms
  blockingOperation = "LockSupport.park"
  pinnedReason = "VM call to PinDetector$ExchangeRates.<clinit> on stack"
  carrierThread = "ForkJoinPool-1-worker-1" (javaThreadId = 32)
  eventThread = "" (javaThreadId = 34, virtual)
  stackTrace = [
    java.lang.VirtualThread.parkOnCarrierThread(boolean, long) line: 833
    java.lang.VirtualThread.parkNanos(long) line: 801
    java.lang.VirtualThread.sleepNanos(long) line: 983
    java.lang.Thread.sleepNanos(long) line: 507
    java.lang.Thread.sleep(long) line: 540
  ]
}
```

`eventThread = ""` dhyan do: unnamed virtual thread. Isliye naam dena kaam ki cheez hai.

## Debugging: thread dumps aur naming

[Chapter 1](#/topic/mt-01) ka `jcmd <pid> Thread.print` (aur `jstack`) sirf **platform threads** dikhata hai. Maine 3 sleeping virtual threads wale program pe `Thread.print` chalaya: unka naam ek baar bhi nahi aaya. Virtual threads ke liye naya dump command:

```text
jcmd <pid> Thread.dump_to_file -format=json /tmp/threads.json
```

`jcmd <pid> help Thread.dump_to_file` ke hisaab se `-format` ke values `plain` (default) aur `json` hain, aur existing file overwrite karne ke liye `-overwrite` chahiye. Ye dump platform aur virtual dono threads dikhata hai, aur unhe **thread containers** mein group karta hai (jaise har executor ek container). Neeche program ne `Thread.ofVirtual().name("order-worker-", 0).factory()` se executor banaya tha; JSON ka ek hissa (kuch fields aur frames hata ke):

```text
{
  "container": "java.util.concurrent.ThreadPerTaskExecutor@1fb267a0",
  "parent": "<root>",
  "threads": [
    {
      "tid": "26",
      "virtual": true,
      "name": "order-worker-0",
      "state": "TIMED_WAITING",
      "stack": [
        "java.base/java.lang.VirtualThread.parkNanos(VirtualThread.java:787)",
        "java.base/java.lang.VirtualThread.sleepNanos(VirtualThread.java:983)",
        "java.base/java.lang.Thread.sleepNanos(Thread.java:507)",
        "java.base/java.lang.Thread.sleep(Thread.java:540)",
        "DumpMe.lambda$main$0(DumpMe.java:7)",
        ...
```

Tips:

- Virtual threads ko **naam do** (`Thread.ofVirtual().name("order-worker-", 0)`): dumps, JFR aur logs mein `""` se kuch pata nahi chalta.
- Lakhon virtual threads ka dump bada hota hai; JSON lo aur script/`jq` se filter karo (state, naam, stack ka top frame).
- `ThreadMXBean` aur `Thread.getAllStackTraces()` bhi sirf platform threads gintey hain (`SleepyTasks` mein peak 19 isi wajah se tha).
- Stack traces normal hain: exception pe poori call chain dikhti hai, reactive jaisa toota hua nahi.

## Structured concurrency (preview) aur scoped values

Dono features virtual threads ke saathi hain. Runnable demos [CompletableFuture chapter](#/topic/mt-08) (structured concurrency) aur [ThreadLocal chapter](#/topic/mt-12) (scoped values) mein hain, aur poori detail [Modern concurrency chapter](#/topic/java-14) mein; yahan interview level ki samajh.

### `StructuredTaskScope`: Java 25 mein abhi bhi preview

Executor se fan-out karo (user service + orders service ek saath), aur ek fail ho jaaye, toh doosra chalta rehta hai jab tak tum manually cancel na karo; method return ho gaya, task leak. **Structured concurrency** kehti hai: subtasks ki lifetime ek code block mein bandhi ho. Block khatam, saare subtasks khatam; ek fail, baaki cancel (interrupt).

Java 25 mein ye **fifth preview** hai (JEP 505): compile aur run dono pe `--enable-preview` chahiye, aur API aage badal sakti hai. Java 21-24 ke previews mein `new StructuredTaskScope.ShutdownOnFailure()` wala API tha; Java 25 mein `StructuredTaskScope.open()` + `Joiner` hai, isliye online purane examples compile nahi honge.

```java
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.Subtask;

class OrderPage {                            // PREVIEW API in Java 25: needs --enable-preview
    record Page(String user, int orders) {}

    static String fetchUser(int id) throws InterruptedException { Thread.sleep(1000); return "user-" + id; }

    static int fetchOrders(int id) throws InterruptedException {
        Thread.sleep(100);
        if (id < 0) throw new IllegalStateException("order-service down");
        return 3;
    }

    static Page load(int id) throws InterruptedException {
        try (var scope = StructuredTaskScope.open()) {            // default: all must succeed, first failure cancels the rest
            Subtask<String> user = scope.fork(() -> fetchUser(id));     // each fork runs in its own virtual thread
            Subtask<Integer> orders = scope.fork(() -> fetchOrders(id));
            scope.join();                                         // waits; throws FailedException if a subtask failed
            return new Page(user.get(), orders.get());
        }                                                         // close(): no subtask can outlive this block
    }
}
```

Maine ise `main` ke saath `java --enable-preview --source 25` se chalaya: `load(7)` ~1010 ms mein `Page[user=user-7, orders=3]` laya, aur `load(-1)` ~110 ms mein `StructuredTaskScope.FailedException` (cause: `IllegalStateException: order-service down`) se fail hua, kyunki orders fail hote hi scope ne 1 second wali `fetchUser` ko interrupt kar diya. Doosri policies ke liye `Joiner.anySuccessfulResultOrThrow()` (pehla successful result, baaki cancel) aur `Joiner.allSuccessfulOrThrow()` hain, aur timeout `StructuredTaskScope.open(joiner, cf -> cf.withTimeout(...))` se.

### `ScopedValue`: Java 25 mein final

`ScopedValue` (JEP 506, Java 25 mein final, koi flag nahi) request-scoped data ke liye `ThreadLocal` ka modern option hai. Value ek block ke liye bind hoti hai, block ke andar har method use padh sakta hai, aur block khatam hote hi binding gayab. Koi `set()` nahi, koi `remove()` bhoolne wala leak nahi.

```java
class RequestContext {
    static final ScopedValue<String> REQUEST_ID = ScopedValue.newInstance();

    static void log(String msg) {
        System.out.println("[" + REQUEST_ID.orElse("none") + "] " + msg);   // no parameter passing needed
    }

    static void handle(String requestId) {
        ScopedValue.where(REQUEST_ID, requestId).run(() -> {
            log("validating cart");                  // prints [req-42] validating cart
            log("saving order");
        });
        log("done");                                 // binding is gone here: prints [none] done
    }
}
```

Unbound value pe `get()` karo toh `NoSuchElementException: ScopedValue not bound` aata hai, isliye yahan `orElse`. `StructuredTaskScope` ke forks parent ki bindings **inherit** karte hain (maine check kiya: fork ko parent ki value dikhi), par khud `Thread.ofVirtual().start()` se banaye thread ko nahi (`isBound()` = false).

## Spring Boot mein virtual threads

Spring Boot 3.2 se (Java 21+) ek property:

```properties
spring.threads.virtual.enabled=true
# virtual threads are daemon threads: keep the JVM alive even if nothing else is
spring.main.keep-alive=true
# the real limit now (HikariCP default is 10)
spring.datasource.hikari.maximum-pool-size=10
```

Ye kya switch karta hai (Boot 3.2 release notes aur current Boot 4 docs ke hisaab se):

- **Tomcat aur Jetty** har request virtual thread pe handle karte hain, toh tumhare controllers virtual threads pe chalte hain.
- `applicationTaskExecutor` ab `ThreadPoolTaskExecutor` ki jagah virtual threads wala **`SimpleAsyncTaskExecutor`** hai. Ye `@Async`, Spring MVC async request processing aur WebFlux ka blocking execution chalata hai.
- `@Scheduled` ke liye task scheduler **`SimpleAsyncTaskScheduler`** ban jaata hai.
- Kafka aur RabbitMQ listener containers, Spring Data Redis ka `ClusterCommandExecutor` aur Pulsar integration bhi virtual threads use karte hain.
- Thread **pool** configure karne wali properties ka ab asar nahi, kyunki virtual threads JVM-wide carrier pool pe schedule hote hain.
- Virtual threads daemon hain. Sirf `@Scheduled` jobs wali app mein koi non-daemon thread nahi bachta aur JVM exit kar sakta hai; isliye docs `spring.main.keep-alive=true` recommend karte hain.

Boot 4 docs kehte hain ki virtual threads ke liye Java 21 minimum hai aur **Java 24+ strongly recommended**, yaani JEP 491 wala pinning fix.

### Asli bottleneck: connection pool

Virtual threads on kiye, aur 5,000 concurrent requests aayi. Ab 5,000 virtual threads hain, par HikariCP ke paas default **10 connections**. 10 queries chalengi, baaki 4,990 `getConnection()` mein wait karengi. Wait sasta hai, par latency badhti hai, aur Hikari ke default `connectionTimeout` (30 s) ke baad exceptions aane lagte hain.

```mermaid
flowchart LR
    R["5000 concurrent requests"] --> VT["5000 virtual threads: sasti"]
    VT --> H["HikariCP: 10 connections"]
    H --> DB[("Database")]
```

Little's law yahan bhi: agar ek request connection ko 50 ms pakadti hai, toh 10 connections se max 10 / 0.05 = 200 DB-requests/second, threads kitne bhi hon. Pehle Tomcat ke 200 threads ek natural limit the; ab woh limit hat gayi aur pressure seedha DB pe aata hai. Kya karo:

- Pool size DB ki capacity ke hisaab se rakho, request count ke hisaab se nahi. Pool 1000 karne se DB ke CPU, locks aur `max_connections` pe load aata hai ([HikariCP chapter](#/topic/spring-10)).
- Connection kam der pakdo: `@Transactional` method ke andar remote HTTP call mat karo, warna wait ke dauraan connection pakda rehta hai.
- Downstream services ke liye limit lagao: `Semaphore`, ya Spring Framework 7 ka `@ConcurrencyLimit` (enable karne ke liye `@EnableResilientMethods`). Spring docs khud kehte hain ki ye virtual threads ke saath khaas useful hai, kyunki wahan koi thread pool limit nahi hoti.

```java nocheck
@Service
class SmsClient {
    @ConcurrencyLimit(20)                       // Spring Framework 7+: at most 20 concurrent calls
    public void send(String phone, String text) {
        restClient.post().uri("/sms").body(new Sms(phone, text)).retrieve().toBodilessEntity();
    }
}
```

::: warn
Virtual threads on karne se pehle check karo: (1) Java 24+ pe ho, ya Java 21 pe ho toh hot paths mein blocking I/O ke around `synchronized` nahi hai; (2) koi `ThreadLocal` cache bade objects nahi rakh raha; (3) DB aur downstream services ke liye explicit limits hain; (4) load test mein JFR `jdk.VirtualThreadPinned` events dekhe.
:::

## Decision table: kab kya

| | Platform thread pool | Virtual threads | `CompletableFuture` chains | Reactive (WebFlux/Reactor) |
|---|---|---|---|---|
| Code style | Blocking, simple | Blocking, simple | `thenApply`/`thenCompose` callbacks | `map`/`flatMap` operators |
| Sabse achha kab | CPU-bound kaam, ya moderate concurrency | Bahut saari concurrent I/O-bound requests | Kuch async steps compose karna, timeouts, existing async APIs | Streaming, backpressure, already non-blocking stack |
| Concurrency limit | Pool size (sau-do sau) | Downstream resources (DB pool, APIs) | Executor ka size (default `commonPool`) | Event-loop threads; ek blocking call sab rokti hai |
| Stack traces / debugging | Normal | Normal | Toote hue | Toote hue |
| `ThreadLocal` context | Chalta hai | Chalta hai, par caches mat banao | Har hop pe propagate karo | Reactor Context, manual propagation |
| Learning cost | Kam | Kam | Medium | Zyada; poora stack non-blocking chahiye |

Ye exclusive nahi hain: `CompletableFuture.supplyAsync(task, virtualExecutor)` ([chapter 8](#/topic/mt-08)) se async composition aur virtual threads saath chal sakte hain, aur CPU-heavy hissa alag platform pool ko de sakte ho.

## Interview traps

Pehle khud socho, phir answer padho. Timings mere M3 Pro (11 cores) ke runs ki hain.

### Trap 1: virtual threads ka pool

```java
import java.util.concurrent.*;

public class PooledVirtual {
    public static void main(String[] args) {
        long start = System.nanoTime();
        try (ExecutorService pool = Executors.newFixedThreadPool(200, Thread.ofVirtual().factory())) {
            for (int i = 0; i < 100_000; i++) pool.submit(() -> { Thread.sleep(10); return null; });
        }
        System.out.println("time = " + (System.nanoTime() - start) / 1_000_000 + " ms");
    }
}
```

Kya ye `SleepyTasks` ke virtual version jitna fast hoga?

**Answer: nahi. Mere teen runs: 7080, 7122 aur 6177 ms, platform pool jaisa hi.** Threads virtual hain, par pool ek waqt pe sirf 200 tasks chalata hai, toh wahi 1,00,000 × 10 ms / 200 wala hisaab. Saath mein reuse ki wajah se `ThreadLocal` values ek task se doosre mein leak ho sakti hain. Fix: `newVirtualThreadPerTaskExecutor()`, aur limit chahiye toh `Semaphore`.

### Trap 2: CPU-bound virtual thread aur time slicing

```java
public class NoTimeSlice {
    public static void main(String[] args) throws Exception {
        System.setProperty("jdk.virtualThreadScheduler.parallelism", "1");    // one carrier
        long start = System.nanoTime();
        Thread hog = Thread.ofVirtual().start(() -> {
            while (System.nanoTime() - start < 1_000_000_000L) { }            // 1 s of pure CPU, never blocks
        });
        Thread.sleep(10);                                                      // let the hog get the carrier
        Thread ping = Thread.ofVirtual().start(() ->
                System.out.println("ping ran after " + (System.nanoTime() - start) / 1_000_000 + " ms"));
        ping.join();
        hog.join();
    }
}
```

`ping` kab chalega?

**Answer: `ping ran after 1000 ms` (teeno runs mein).** OS platform threads ko time-slice karta hai, par JDK 25 ka virtual thread scheduler nahi karta: jo virtual thread block nahi hota, woh carrier nahi chhodta. Real app mein carriers = cores, toh cores jitne lambe CPU tasks baaki saare virtual threads ko rok sakte hain. CPU-bound kaam platform pool ko do.

### Trap 3: `synchronized` ke andar blocking I/O, Java 21 vs 25

```java nocheck
public synchronized Rate fetchRate(String currency) {
    return httpClient.send(request(currency), handler).body();     // blocking HTTP call inside synchronized
}
```

Virtual threads ke saath ye Java 21 pe aur Java 25 pe kaisa behave karega?

**Answer: Java 21-23 pe har call ke dauraan virtual thread apna carrier pin karta hai; cores jitni calls ek saath aate hi saare carriers atak jaate hain aur baaki virtual threads ruk jaate hain. Java 24+ (JEP 491) pe virtual thread `synchronized` ke andar bhi unmount hota hai, toh pinning nahi.** `PinningDemo` mein ek carrier ke saath yahi dikha: Java 21 pe 1025 ms, Java 25 pe 514 ms. Par ek baat dono versions pe sach hai: ye method poori object pe ek lock hai, toh ek waqt pe ek hi HTTP call chalegi. Ye design ki problem hai, pinning ki nahi; lock ko sirf shared state ke update tak chhota karo.

### Trap 4: `ThreadLocal` cache per virtual thread

```java nocheck
private static final ThreadLocal<ObjectMapper> MAPPER = ThreadLocal.withInitial(ObjectMapper::new);
```

Virtual threads per request ke saath ye "optimization" kya karega?

**Answer: har request ek naya `ObjectMapper` banayegi, kyunki har request ka virtual thread naya hai aur kabhi reuse nahi hota.** Chapter 12 ke demo (aur mere run) mein 10,000 tasks = 10,000 instances, fixed pool of 8 mein sirf 8. Caching ka faayda zero, allocation aur memory ulta zyada. `ObjectMapper` configure hone ke baad thread-safe hai, toh ek shared instance (Spring bean) use karo.

### Trap 5: `main` ne `join` nahi kiya

```java
public class NoJoin {
    public static void main(String[] args) {
        Thread.ofVirtual().start(() -> System.out.println("hello from virtual thread"));
        System.out.println("main done");
    }
}
```

**Answer: `main done` pakka; `hello from virtual thread` kabhi aata hai, kabhi nahi.** Virtual threads hamesha daemon hain, aur `main` khatam hote hi koi non-daemon thread nahi bacha, toh JVM exit kar sakta hai. Compiled version ke 8 runs mein 2 baar sirf `main done` aaya. Fix: `join()`, ya executor ko try-with-resources mein band karo. Spring mein yahi wajah `spring.main.keep-alive` ki hai.

### Trap 6: virtual thread ko non-daemon banana

```java nocheck
Thread t = Thread.ofVirtual().unstarted(task);
t.setDaemon(false);
t.setPriority(Thread.MAX_PRIORITY);
```

**Answer: `setDaemon(false)` pe `java.lang.IllegalArgumentException: 'false' not legal for virtual threads`.** Agar woh line hata do, toh `setPriority(10)` exception nahi deta par chupchap ignore hota hai: `getPriority()` 5 hi rehta hai. Dono maine JDK 25 pe check kiye.

### Trap 7: Java 25 pe pinning khatam?

```java nocheck
class FeatureFlags {
    static final Map<String, Boolean> FLAGS = loadFromConfigServer();   // blocking HTTP call in <clinit>
}
```

Hazaaron virtual threads ek saath pehli baar `FeatureFlags.FLAGS` padhte hain. Java 25 pe koi pinning?

**Answer: haan. Class initializer ke andar blocking call pe virtual thread Java 25 pe bhi pin hota hai.** `PinDetector` mein JFR ne `VM call to PinDetector$ExchangeRates.<clinit> on stack` reason ke saath event diya. Native methods aur FFM foreign functions bhi pin karte hain. JEP 491 ne sirf `synchronized`/`Object.wait()` wali pinning hatai hai. Fix: static initializer mein I/O mat karo; startup pe ek baar explicit load karo (Spring bean init) aur result field mein rakho.

::: card
@q Virtual thread kya hai, aur platform thread se kaise alag hai?
@a Virtual thread JVM-managed lightweight `java.lang.Thread` hai (Java 21 mein final, JEP 444). Platform thread 1:1 OS thread hai: mehenga, fixed stack, OS scheduling, hazaaron tak. Virtual threads thode se carrier platform threads pe M:N schedule hote hain, stack heap pe, aur blocking pe carrier se unmount ho jaate hain, toh lakhon chal sakte hain. API same hai: `Thread`, `Runnable`, `ExecutorService`.
:::

::: card
@q Carrier thread kya hota hai?
@a Woh platform thread jis pe virtual thread us waqt chal raha hai (mounted). Default scheduler ek dedicated `ForkJoinPool` (FIFO mode) hai: parallelism = cores, zaroorat pe max 256 tak temporarily badh sakta hai (`jdk.virtualThreadScheduler.parallelism` / `maxPoolSize`). Virtual thread har baar alag carrier pe mount ho sakta hai; `toString()` mein `@ForkJoinPool-1-worker-N` carrier dikhata hai.
:::

::: card
@q Mount aur unmount kab hota hai?
@a Chalne ke liye virtual thread carrier pe mount hota hai. Blocking operation pe (sleep, socket I/O, `BlockingQueue.take`, lock/`Semaphore` ka wait, `Future.get`, aur Java 24 se `synchronized`/`Object.wait()`) JDK stack frames heap pe save karke use unmount kar deta hai, carrier doosre virtual thread ko chalata hai. Ready hone pe woh kisi bhi free carrier pe usi line se resume hota hai.
:::

::: card
@q Virtual threads kab use karein aur kab nahi?
@a Use: high-concurrency I/O-bound kaam (thread-per-request servers, fan-out HTTP/DB calls, consumers) jahan simple blocking code rakhna hai. Mat: CPU-bound kaam (carriers = cores, aur time-slicing nahi hoti), kam concurrency wale apps, ya jab bottleneck DB/downstream hai. Ye "faster threads" nahi hain: latency same, throughput zyada.
:::

::: card
@q Virtual threads ko pool kyun nahi karte?
@a Pool scarce, mehenge resource share karne ke liye hota hai; virtual threads saste aur unlimited hain, toh har task ko naya virtual thread do (`newVirtualThreadPerTaskExecutor`). Pool karne se concurrency pool size pe cap ho jaati hai (1 lakh sleepy tasks 200-pool pe ~6-7 s, per-task executor pe 0.5 s se kam) aur reuse se `ThreadLocal` leaks aate hain. Limit chahiye toh `Semaphore` resource pe lagao.
:::

::: card
@q Virtual threads ke saath downstream service ko 20 parallel calls tak kaise limit karoge?
@a `Semaphore(20)`: call se pehle `acquire()`, `finally` mein `release()`. Wait karta virtual thread unmount hota hai, toh sasta hai. Threads unlimited rehte hain, limit sirf us resource pe jahan chahiye. Spring Framework 7 mein `@ConcurrencyLimit(20)` (with `@EnableResilientMethods`) same kaam karta hai. Fixed pool of 20 virtual threads galat tareeka hai.
:::

::: card
@q `ThreadLocal` aur virtual threads mein kya problem hai?
@a `ThreadLocal` kaam karta hai, par virtual thread per task hai aur kabhi reuse nahi hota, toh per-thread caches (`SimpleDateFormat`, buffers, `ObjectMapper`) har task pe naya object banate hain: faayda zero, memory zyada; lakhon threads × copies = memory pressure. Fix: immutable shared objects (`DateTimeFormatter`), explicit pool, aur request context ke liye `ScopedValue`.
:::

::: card
@q Pinning kya hai?
@a Jab virtual thread aisi jagah block ho jahan wo carrier se unmount nahi ho sakta, toh carrier bhi block ho jaata hai: virtual thread carrier pe "pinned" hai. Correctness bug nahi, scalability bug hai: carriers cores jitne hain, saare pinned toh baaki virtual threads ruk jaate hain, worst case hang. Java 21-23 mein main causes: `synchronized` ke andar blocking aur native frames.
:::

::: card
@q JEP 491 ne kya badla?
@a Java 24 mein JEP 491 ne monitors ko carrier ki jagah virtual thread ka bana diya. Ab virtual thread `synchronized` ke andar block hote hue, `synchronized` entry pe monitor ka wait karte hue, aur `Object.wait()` mein bhi unmount ho jaata hai. Isliye Java 25 pe "virtual threads ke liye synchronized ko ReentrantLock se badlo" wali advice zaroori nahi; Java 21 pe abhi bhi valid hai.
:::

::: card
@q Java 25 pe virtual thread ab bhi kab pin hota hai?
@a Jab stack pe native method ya FFM foreign function ka frame ho (jaise native code se Java upcall jo block kare), aur jab virtual thread class initializer (`static {}` / `<clinit>`) ke andar block kare. JFR reasons: `Native or VM frame on stack`, `VM call to X.<clinit> on stack`. Kuch file I/O/DNS calls carrier ko OS call ke dauraan pakadti hain; JDK wahan carrier pool temporarily badha ke compensate karta hai.
:::

::: card
@q Pinning detect kaise karoge?
@a JFR event `jdk.VirtualThreadPinned`: default settings mein enabled, threshold 20 ms. JDK 25 pe fields `pinnedReason`, `blockingOperation`, `carrierThread` aur stack trace. `-XX:StartFlightRecording=filename=x.jfr` ya `jcmd <pid> JFR.start`, phir `jfr print --events jdk.VirtualThreadPinned x.jfr`. In-process `RecordingStream` se bhi. JDK 21 ka `-Djdk.tracePinnedThreads` JDK 25 mein nahi hai.
:::

::: card
@q Virtual threads ka thread dump kaise loge?
@a `jcmd <pid> Thread.dump_to_file -format=json <file>` (formats: `plain` default, `json`; `-overwrite` existing file ke liye). Ye platform aur virtual dono threads dikhata hai, executors jaise containers mein grouped. Purana `jcmd Thread.print`/`jstack` sirf platform threads dikhata hai. Virtual threads ko naam do (`Thread.ofVirtual().name("worker-", 0)`), warna naam khaali string hota hai.
:::

::: card
@q Virtual threads daemon hain ya non-daemon? Iska asar?
@a Hamesha daemon; `setDaemon(false)` `IllegalArgumentException` deta hai, aur `setPriority` ignore hota hai (hamesha 5). Asar: `main` khatam aur sirf virtual threads bache, toh JVM exit kar sakta hai. Isliye `join()`/executor `close()` karo, aur Spring Boot mein `spring.main.keep-alive=true` (jaise sirf `@Scheduled` jobs wali app).
:::

::: card
@q Spring Boot mein virtual threads kaise enable karte ho, aur kya badalta hai?
@a Boot 3.2+ aur Java 21+ pe `spring.threads.virtual.enabled=true`. Tomcat/Jetty requests virtual threads pe; `applicationTaskExecutor` virtual threads wala `SimpleAsyncTaskExecutor` (`@Async`, MVC async); `@Scheduled` ke liye `SimpleAsyncTaskScheduler`; Kafka/RabbitMQ listeners bhi. Pool size properties ka asar khatam. Daemon threads ki wajah se `spring.main.keep-alive=true`. Boot 4 docs Java 24+ recommend karte hain.
:::

::: card
@q Virtual threads on kiye, ab DB pe kya bottleneck aayega?
@a Connection pool. HikariCP default 10 connections; 5,000 virtual threads hon toh baaki `getConnection()` mein wait karte hain, latency badhti hai aur `connectionTimeout` (default 30 s) ke baad errors. Pehle Tomcat ke 200 threads natural limit the, ab pressure seedha DB pe. Fix: pool DB capacity ke hisaab se, transaction ke andar remote calls nahi, downstream pe `Semaphore`/`@ConcurrencyLimit`.
:::

::: card
@q Structured concurrency kya hai aur Java 25 mein status kya hai?
@a Subtasks ki lifetime ek block se bandhi: `try (var scope = StructuredTaskScope.open())`, `fork()` (har fork virtual thread), `join()`. Ek fail toh baaki cancel (interrupt), block ke bahar koi subtask leak nahi. Java 25 mein abhi bhi preview (fifth preview, JEP 505), `--enable-preview` chahiye. Java 21-24 ka `ShutdownOnFailure` API badal ke `open()` + `Joiner` ho gaya.
:::

::: card
@q `ScopedValue` aur `ThreadLocal` mein kya farak hai?
@a `ScopedValue` (Java 25 mein final, JEP 506) immutable hai aur ek block ke liye bind hota hai: `ScopedValue.where(KEY, v).run(...)`/`call(...)`. Block khatam, binding khatam: koi `set()`/`remove()` nahi, leak ka sawaal nahi. `StructuredTaskScope` forks bindings inherit karte hain. `ThreadLocal` mutable hai, thread ki poori life tak rehta hai, aur pools mein `remove()` bhoolne pe leak karta hai.
:::

::: card
@q Virtual threads vs reactive (WebFlux): kab kya?
@a Dono I/O-bound concurrency ke liye hain. Virtual threads: normal blocking code, normal stack traces, existing JDBC/Spring MVC stack. Reactive: streaming aur backpressure chahiye, ya stack already non-blocking hai. Naye typical CRUD/microservice ke liye Java 21+ pe virtual threads simple choice hai; dono ka bottleneck aakhir mein DB aur downstream hi hai.
:::

::: card
@q CPU-bound kaam virtual threads pe kyun nahi?
@a Carriers cores jitne hain, toh parallelism utna hi; virtual threads se extra CPU nahi milta. Upar se JDK 25 ka scheduler virtual threads ko time-slice nahi karta: jo thread block nahi hota woh carrier nahi chhodta, toh lambe CPU tasks I/O wale virtual threads ko latka dete hain. CPU kaam ke liye cores-sized platform pool ya `ForkJoinPool`.
:::

::: card
@q Virtual threads kitne tareekon se bana sakte ho?
@a `Thread.ofVirtual().start(r)` / `.unstarted(r)` / `.name("x-", 0).factory()`; `Thread.startVirtualThread(r)`; `Executors.newVirtualThreadPerTaskExecutor()` (har task naya virtual thread) ya `Executors.newThreadPerTaskExecutor(factory)` naam ke saath. `new Thread()` hamesha platform thread banata hai. Executor ko try-with-resources mein rakho: `close()` saare tasks ka intezaar karta hai.
:::

::: quiz
@q JDK 25 pe ek virtual thread `Thread.sleep(100)` call karta hai. Us 100 ms mein uske carrier ka kya hota hai?
@options
- Carrier bhi 100 ms soya rehta hai
- Virtual thread unmount ho jaata hai aur carrier doosre virtual threads chalata hai
- JVM us sleep ke liye naya OS thread banata hai
- `sleep` virtual threads pe allowed nahi, exception aata hai
@answer 2
@explain Sleep, socket I/O, lock/queue waits jaise blocking operations pe JDK stack frames heap pe save karke virtual thread ko unmount karta hai. Carrier free hai; sleep khatam hone pe virtual thread kisi bhi carrier pe resume hota hai.
:::

::: quiz
@q Inme se kis workload ko virtual threads se sabse kam faayda hoga?
@options
- 10,000 concurrent HTTP requests jo zyada time DB ka wait karti hain
- Ek request mein 5 microservices ko parallel calls
- 8-core machine pe 10,000 images ka CPU-heavy resize
- Kafka consumer jo har message pe ek REST call karta hai
@answer 3
@explain CPU-bound kaam cores se limited hai; carriers bhi cores jitne hain, toh virtual threads se extra parallelism nahi milta. Baaki teeno I/O-bound hain jahan threads wait karte hain.
:::

::: quiz
@q Virtual threads use karte hue tumhe ek payment gateway ko max 20 parallel calls tak limit karna hai. Best tareeka?
@options
- `Executors.newFixedThreadPool(20, Thread.ofVirtual().factory())`
- `new Semaphore(20)`: call ke around `acquire()`/`release()`
- `jdk.virtualThreadScheduler.parallelism=20` set karo
- Har call ko `synchronized` mein daalo
@answer 2
@explain Virtual threads pool nahi karte; limit resource pe `Semaphore` se lagao. Wait karte virtual threads unmount hote hain. Parallelism carriers badalta hai, calls nahi; `synchronized` sab ko ek-ek karke chalayega.
:::

::: quiz
@q Java 25 pe kaunsa case virtual thread ko ab bhi carrier pe pin karta hai?
@options
- `synchronized` block ke andar `Thread.sleep()`
- `synchronized` ke andar `Object.wait()`
- `ReentrantLock` pakad ke socket read
- Class ke `static {}` initializer ke andar blocking call
@answer 4
@explain JEP 491 (Java 24) ke baad `synchronized` aur `Object.wait()` unmount kar sakte hain, aur `ReentrantLock` pehle se karta tha. Class initializer aur native/foreign frames ab bhi pin karte hain; JFR reason `VM call to X.<clinit> on stack`.
:::

::: quiz
@q Pinned virtual threads production mein pakadne ka sahi tool kaunsa hai?
@options
- JFR event `jdk.VirtualThreadPinned` (default threshold 20 ms)
- `jstack <pid>`
- JDK 25 pe `-Djdk.tracePinnedThreads=full`
- `Thread.getAllStackTraces()`
@answer 1
@explain JFR ka `jdk.VirtualThreadPinned` event default settings mein enabled hai aur JDK 25 pe `pinnedReason` bhi deta hai. `jstack` aur `getAllStackTraces` virtual threads nahi dikhate, aur `jdk.tracePinnedThreads` JDK 25 mein hai hi nahi.
:::

::: quiz
@q Running app ke virtual threads ka thread dump chahiye. Kaunsa command?
@options
- `jcmd <pid> Thread.print`
- `jcmd <pid> Thread.dump_to_file -format=json /tmp/threads.json`
- `kill -9 <pid>`
- `jstack -v <pid>`
@answer 2
@explain `Thread.dump_to_file` platform aur virtual dono threads dikhata hai (`plain` ya `json`). `Thread.print`/`jstack` sirf platform threads. `kill -9` process ko maar deta hai.
:::

::: quiz
@q Spring Boot app mein `spring.threads.virtual.enabled=true` hai, HikariCP default (10 connections) hai, aur 3,000 concurrent requests DB query karti hain. Kya hoga?
@options
- 3,000 queries ek saath DB pe chalengi
- Ek saath 10 queries chalengi; baaki connection ka wait karengi, latency badhegi, aur bahut der hone pe connection timeout
- App start hi nahi hogi
- Virtual threads Hikari pool ko automatically 3,000 kar dete hain
@answer 2
@explain Virtual threads threads ki limit hatate hain, connections ki nahi. Bottleneck pool aur DB pe shift ho jaata hai. Pool DB ki capacity ke hisaab se size karo aur connection kam der pakdo.
:::

::: quiz
@q Ye program kya print karega?
```java
public class Q {
    public static void main(String[] args) {
        Thread.ofVirtual().start(() -> System.out.println("A"));
        System.out.println("B");
    }
}
```
@options
- Hamesha `B` phir `A`
- Hamesha `A` phir `B`
- `B` pakka; `A` kabhi aata hai kabhi nahi, kyunki virtual threads daemon hain
- Compile error: virtual thread ko naam dena zaroori hai
@answer 3
@explain `main` khatam hote hi koi non-daemon thread nahi bachta aur JVM exit kar sakta hai, virtual thread print se pehle. `join()` lagao.
:::

::: quiz
@q Java 25 mein `StructuredTaskScope` aur `ScopedValue` ka status kya hai?
@options
- Dono final
- Dono preview
- `StructuredTaskScope` preview (`--enable-preview` chahiye), `ScopedValue` final
- `ScopedValue` preview, `StructuredTaskScope` final
@answer 3
@explain Java 25 mein structured concurrency fifth preview hai (JEP 505), aur scoped values final hue (JEP 506). `ScopedValue` wala code bina kisi flag ke compile hota hai.
:::
