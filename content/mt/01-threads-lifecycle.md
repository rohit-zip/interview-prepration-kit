# Threads & lifecycle

Kaam pe tumne `@Async` lagaya hai, thread pool mein tasks submit kiye hain, shayad `CompletableFuture` bhi chain kiya hai. Par interview mein sawaal aate hain: "`start()` aur `run()` mein kya farak hai?", "`ReentrantLock` pe atka thread kis state mein hota hai?", "`InterruptedException` pakad ke kya karte ho?". Ye chapter poore track ki neev hai: concurrency kyun, process vs thread, thread banana, lifecycle ki 6 states, `sleep`/`yield`/`join`, interruption, threads mein exceptions, pehli race condition aur thread dumps. End mein 8 traps.

## Concurrency kyun: ek barista vs do barista

### Concurrency vs parallelism

Coffee shop socho. **Ek barista** order leta hai, espresso machine chalata hai, aur machine chalne tak agle customer ka order le leta hai. Kisi ek pal mein wo ek hi kaam kar raha hai, par kai orders saath mein progress kar rahe hain: ye **concurrency** hai. **Do barista** ek hi pal mein do coffee bana rahe hain: ye **parallelism** hai, aur iske liye do haath (CPU mein: multiple cores) chahiye.

| | Concurrency | Parallelism |
|---|---|---|
| Matlab | Kai tasks ko ek saath **handle** karna (structure) | Kai tasks ko ek saath **execute** karna (hardware) |
| Single core pe possible? | ✓ (time slicing se) | ✗ |
| Example | Tomcat 200 requests sambhal raha hai | 8 cores pe ek bada array parallel sort |

Interview line: "Concurrency is about dealing with lots of things at once, parallelism is about doing lots of things at once."

### CPU-bound vs I/O-bound

- **CPU-bound**: time calculation mein jaata hai (image resize, encryption, bada JSON parse). Cores se zyada threads ka fayda nahi, bas context switching badhti hai. Rule of thumb: threads ≈ cores (`Runtime.getRuntime().availableProcessors()`, jo Docker ki CPU limit bhi respect karta hai).
- **I/O-bound**: time **intezaar** mein jaata hai (DB query, HTTP call). Tumhari typical Spring Boot service yahi hai. Waiting thread CPU nahi khaata, toh cores se kaafi zyada threads theek hain; isiliye embedded Tomcat ka default max pool 200 hai, chahe machine pe 4 cores hon.

Pool sizing formula (threads ≈ cores × (1 + wait time / compute time)) [executors chapter](#/topic/mt-06) mein.

### Process vs thread

**Process** ek chalta program hai jiska OS ka diya apna alag address space hai: apni memory, files, sockets. Ek process doosre ki memory seedha nahi chhoo sakta. Tumhara har Spring Boot app ek JVM process hai. **Thread** process ke andar execution ki ek line hai. Ek process ke saare threads memory share karte hain, par kuch cheezein har thread ki apni hain:

| Shared (saare threads ke beech) | Har thread ka apna |
|---|---|
| Heap: saare objects, arrays | **Stack**: call frames, local variables, parameters |
| Static fields, class metadata (Metaspace) | **Program counter (PC)**: abhi kaunsi instruction chal rahi hai |
| Open files, sockets, DB connection pool | CPU registers (switch pe save/restore) |

Ye table poore track ki chaabi hai: **local variables thread-safe hain** (har thread ka apna stack), **heap objects aur static fields shared hain** (races yahin hoti hain). Spring ka `@Service` bean singleton hai, saare request threads ek hi object use karte hain: usme mutable instance field (`private int counter`) rakha toh bug pakka. Trade-off: process isolation deta hai par communication mehengi; threads mein communication sasti par isolation nahi.

### Context switch: free nahi hai

Cores kam, threads zyada, toh OS scheduler har thread ko chhote time slices deta hai. Ek thread se doosre pe jaana **context switch** hai: registers, PC, stack pointer save karo, doosre ke load karo, kernel mein jaao-aao. Direct cost microseconds mein hai; asli kharcha indirect hai, kyunki naye thread ka data CPU cache mein nahi hota. (Same process ke threads ke beech switch sasta hai, address space nahi badalta.) Isliye CPU-bound kaam mein cores se zyada threads kaam ko ulta slow karte hain.

### Java thread = OS thread (platform threads)

`new Thread(...)` se jo banta hai use ab **platform thread** kehte hain. Ye **1:1 OS thread** pe map hota hai: har Java thread ke liye OS ek native thread banata hai, uska stack reserve karta hai (64-bit Linux pe default 1 MB, `-Xss` se badlo), aur scheduling OS ke haath mein hai. Isliye platform threads mehenge hain: hazaaron chal jaate hain, lakhon nahi.

Java 21 se **virtual threads** final hain: JVM ke managed lightweight threads jo thode se carrier (OS) threads pe M:N map hote hain. Blocking I/O pe virtual thread carrier se utar jaata hai, toh lakhon chal sakte hain, aur Java 24 (JEP 491) ke baad `synchronized` wali pinning bhi zyadatar khatam. Detail [virtual threads chapter](#/topic/mt-13) mein; is chapter ke rules (states, interruption, exceptions) dono pe lagte hain.

## Thread banane ke tareeke

### Extend `Thread` vs implement `Runnable`

Do classic tareeke: `Thread` extend karke `run()` override karo, ya `Runnable` (single method `void run()` wala functional interface) implement karke `Thread` ko de do. Lambda aur Java 21 ka `Thread.Builder` Runnable wale tareeke ke hi chhote roop hain.

```java
import java.util.concurrent.*;

public class CreateThreads {
    // Way 1: extend Thread and override run()
    static class DownloadThread extends Thread {
        private final String file;

        DownloadThread(String file) {
            super("downloader");                         // thread name
            this.file = file;
        }

        @Override
        public void run() {
            System.out.println(getName() + " downloading " + file);
        }
    }

    // Way 2: implement Runnable (the task) and hand it to a Thread (the worker)
    static class EmailTask implements Runnable {
        private final String to;

        EmailTask(String to) { this.to = to; }

        @Override
        public void run() {
            System.out.println(Thread.currentThread().getName() + " emailing " + to);
        }
    }

    public static void main(String[] args) throws Exception {
        Thread t1 = new DownloadThread("report.pdf");
        Thread t2 = new Thread(new EmailTask("ravi@example.com"), "mailer");
        // Way 3: Runnable as a lambda
        Thread t3 = new Thread(() -> System.out.println(Thread.currentThread().getName() + " says hi"), "lambda");
        // Way 4 (Java 21+): Thread.Builder
        Thread t4 = Thread.ofPlatform().name("builder-", 1).unstarted(
                () -> System.out.println(Thread.currentThread().getName() + " built by Thread.Builder"));

        for (Thread t : new Thread[] {t1, t2, t3, t4}) t.start();
        for (Thread t : new Thread[] {t1, t2, t3, t4}) t.join();   // wait for all four

        // Callable returns a value (and may throw); the executor gives back a Future
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Callable<Integer> priceTask = () -> {
                Thread.sleep(100);                       // pretend to call a pricing service
                return 499;
            };
            Future<Integer> price = pool.submit(priceTask);
            System.out.println("price = " + price.get());   // blocks until the result is ready
        }                                                // close() waits for tasks, then shuts the pool down
        // Sample output (the first four lines come in a different order on different runs):
        // lambda says hi
        // builder-1 built by Thread.Builder
        // downloader downloading report.pdf
        // mailer emailing ravi@example.com
        // price = 499
    }
}
```

::: warn
Concurrent programs ka output aksar **non-deterministic** hota hai. Upar wale pehle chaar lines ka order har run pe badal sakta hai, kyunki kaunsa thread pehle chalega ye OS scheduler decide karta hai, tumhara code nahi. Is chapter mein jahan output badal sakta hai wahan "Sample output" likha hai. Jo order guarantee karna hai, wo `join()` ya synchronization se karo, `start()` ke order se nahi.
:::

**Runnable kyun jeetta hai** (yahi interview answer hai):

1. **Task aur worker alag**: `Runnable` = kya karna hai, `Thread` = kaun karega (composition over inheritance). Same task kal executor, virtual thread ya `CompletableFuture.runAsync` ko de sakte ho.
2. **Single inheritance bachti hai**: `extends Thread` ke baad class kuch aur extend nahi kar sakti.
3. **Galat "is-a"**: `EmailTask` thread nahi, ek kaam hai; `extends Thread` se `setPriority`, `interrupt` jaise methods bhi uske API mein aa jaate hain.
4. **Lambda friendly**: ek line mein task.

### `Callable` + `Future`: preview

`Runnable.run()` na kuch return karta hai, na checked exception phenk sakta hai. `Callable<V>` ka `V call() throws Exception` dono kar sakta hai. Use `ExecutorService.submit()` ko dete ho aur badle mein `Future<V>` milta hai: ek "receipt" jisse baad mein `get()` karke result (ya `ExecutionException` mein lipta exception) milta hai. Java 19 se `ExecutorService` `AutoCloseable` hai; `close()` pending tasks ka intezaar karke pool band karta hai. Poori kahani [executors chapter](#/topic/mt-06) mein.

### Production mein raw threads kyun nahi

Har request pe `new Thread(...).start()` ke problems:

- **Koi upper limit nahi**: traffic spike pe hazaaron threads, aur `OutOfMemoryError: unable to create native thread`. Fixed-size pool backpressure deta hai.
- **Har baar creation ka kharcha** (OS call, stack). Pool threads reuse karta hai.
- **Lifecycle aur results ka koi structure nahi**: shutdown, monitoring, `Future`: sab executor deta hai.

Spring Boot mein tum ye already use karte ho: `@Async` ke peeche auto-configured `ThreadPoolTaskExecutor` hai (logs mein `task-1`, `task-2`), aur Tomcat ke request threads (`http-nio-8080-exec-1`) bhi ek pool se aate hain. Virtual threads ke saath bhi raw threads nahi, `Executors.newVirtualThreadPerTaskExecutor()`.

## `start()` vs `run()`, naam, daemon, priority

### `start()` vs `run()`: classic trap

```java
public class StartVsRun {
    public static void main(String[] args) throws InterruptedException {
        Runnable task = () -> System.out.println("running in: " + Thread.currentThread().getName());
        Thread t = new Thread(task, "worker");

        t.run();      // plain method call on the CURRENT thread; no new thread is created
        t.start();    // asks the JVM to create a new OS thread, which then calls run()
        t.join();
        // running in: main
        // running in: worker
    }
}
```

- `start()` JVM se naya OS thread banwata hai aur turant return ho jaata hai; naya thread apne stack pe `run()` chalata hai.
- `run()` seedha call kiya toh wo normal method call hai: **caller ke hi thread** pe, synchronously. Koi concurrency nahi, thread object NEW hi rehta hai.
- `start()` **sirf ek baar**: thread khatam hone ke baad bhi dobara start kiya toh `IllegalThreadStateException` (Trap 2). Threads restart nahi hote; naya `Thread` banao ya pool use karo.

### Naming aur `Thread.currentThread()`

`Thread.currentThread()` static method hai jo wo thread deta hai jo **abhi ye line chala raha hai**; logging frameworks thread ka naam isi se lete hain. Naam nahi diya toh `Thread-0`, `Thread-1`... milta hai, jo dump aur logs mein bekaar hai. Meaningful naam do: constructor (`new Thread(task, "order-sync")`), `setName()`, `Thread.ofPlatform().name("order-sync-", 0)`, ya executors ke liye custom `ThreadFactory`. Incident mein `payment-retry-3` turant batata hai kaunsa component atka hai; `pool-7-thread-3` nahi.

`Thread` ka `toString()`: `Thread[#3,main,5,main]` = id, naam, priority, thread group. Id ke liye Java 19 se `threadId()`; `getId()` deprecated hai.

### Daemon vs user threads

JVM ka exit rule: **saare non-daemon (user) threads khatam, toh JVM exit** (ya koi `System.exit()` kare), chahe daemon threads abhi chal rahe hon. Daemon threads ko JVM bas chhod deti hai: na `finally`, na cleanup.

```java
public class DaemonDemo {
    public static void main(String[] args) throws InterruptedException {
        Thread heartbeat = new Thread(() -> {
            try {
                while (true) {
                    System.out.println("heartbeat");
                    Thread.sleep(100);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                System.out.println("heartbeat cleanup");  // never printed: daemons are abandoned at exit
            }
        }, "heartbeat");
        heartbeat.setDaemon(true);                         // must be called BEFORE start()
        heartbeat.start();

        Thread.sleep(250);
        System.out.println("main done");
        // Sample output (usually 3 heartbeats, depends on timing):
        // heartbeat
        // heartbeat
        // heartbeat
        // main done
        // ...and the JVM exits. Remove setDaemon(true) and the program never ends.
    }
}
```

Rules:

- Daemon status (aur priority) **banane wale thread se inherit** hota hai. `main` user thread hai, toh uske banaye threads bhi by default user threads.
- Zinda thread pe `setDaemon()` = `IllegalThreadStateException`. Start se pehle hi set karo.
- JVM ke apne threads (`Reference Handler`, `Finalizer`, `Signal Dispatcher`, `Common-Cleaner`) daemon hain, isliye JVM ko zinda nahi rakhte.
- Daemon sirf un kaamon ke liye jinka beech mein katna chale (heartbeat, metrics, cache cleanup). File write, DB transaction, message publish: kabhi nahi.

::: warn
Do ulte traps: (1) `Executors.newFixedThreadPool()` ke threads **non-daemon** hain: `shutdown()`/`close()` bhool gaye toh `main` ke baad bhi program exit nahi karega. (2) `ForkJoinPool.commonPool()` ke threads **daemon** hain, aur `CompletableFuture.supplyAsync()` bina executor ke wahi common pool use karta hai (JDK 25 mein `ForkJoinPool.asyncCommonPool()`, jo kam se kam thodi parallelism ensure karta hai): `main` ne `join()` kiye bina return kiya toh async kaam beech mein gayab.
:::

### Priorities aur thread groups (legacy)

`setPriority(1..10)` (`MIN_PRIORITY` = 1, `NORM_PRIORITY` = 5, `MAX_PRIORITY` = 10) scheduler ko sirf **hint** hai. Mapping OS pe depend karti hai; Linux pe HotSpot default settings mein Java priorities practically ignore hoti hain, aur virtual threads pe `setPriority` ka asar hi nahi. Correctness kabhi priority pe mat tikao.

`ThreadGroup` Java 1.0 ka legacy design hai. Aaj iska kaam bas uncaught exception ki delegation chain (neeche) aur debugging mein grouping tak bacha hai; kai purane methods degrade ya remove ho chuke hain. Threads manage karne ke liye executors (aur Java 25 mein preview wala structured concurrency) use karo.

## Thread lifecycle: 6 states

`Thread.getState()` ek `Thread.State` enum deta hai, jisme exactly 6 values hain:

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> RUNNABLE: start()
    RUNNABLE --> BLOCKED: synchronized lock busy
    BLOCKED --> RUNNABLE: lock mil gaya
    RUNNABLE --> WAITING: wait() / join() / park()
    WAITING --> RUNNABLE: notify / thread khatam / unpark
    RUNNABLE --> TIMED_WAITING: sleep(ms) / wait(ms) / join(ms)
    TIMED_WAITING --> RUNNABLE: time over / notify / interrupt
    RUNNABLE --> TERMINATED: run() khatam
    TERMINATED --> [*]
```

| State | Matlab | Kaise pahunchta hai |
|---|---|---|
| `NEW` | Object bana, `start()` nahi hua | `new Thread(...)` |
| `RUNNABLE` | JVM ki nazar mein chalne layak | `start()`; ya wait/lock khatam hone pe wapas |
| `BLOCKED` | **Monitor lock** ke liye ruka hai | `synchronized` block/method jiska lock kisi aur ke paas hai |
| `WAITING` | Bina time limit ke kisi aur ke signal ka intezaar | `Object.wait()`, `t.join()`, `LockSupport.park()` |
| `TIMED_WAITING` | Time limit ke saath intezaar | `Thread.sleep(ms)`, `wait(ms)`, `join(ms)`, `LockSupport.parkNanos()` |
| `TERMINATED` | `run()` khatam (normally ya uncaught exception se) | Kabhi wapas nahi aata |

Interrupt bhi `sleep`/`wait`/`join` mein ruke thread ko `InterruptedException` ke saath jaga deta hai (`park()` bas chupchaap return ho jaata hai); detail neeche.

### RUNNABLE = "running" + "ready"

Java mein alag RUNNING state **nahi** hai. RUNNABLE ka matlab "JVM ki taraf se koi rok nahi": thread ya toh kisi core pe chal raha hai, ya ready queue mein baari ka wait kar raha hai. Ye OS scheduler ka mamla hai, JVM ko pata bhi nahi.

Surprise: **native I/O** mein atka thread (socket read, `ServerSocket.accept()`) bhi RUNNABLE dikhta hai, kyunki JVM ke liye wo native code chala raha hai. Dump mein RUNNABLE dekh ke "CPU khaa raha hai" mat maan lo; stack mein `socketRead`/`Net.poll` hai toh wo network ka wait hai.

### BLOCKED vs WAITING: interview favourite

- **BLOCKED** sirf **`synchronized`** (intrinsic monitor) ke liye: lock chahiye, koi aur pakde baitha hai. **WAITING/TIMED_WAITING** mein thread ne khud signal ya time ka wait chuna hai.
- `ReentrantLock.lock()`, `BlockingQueue.take()`, `CountDownLatch.await()` andar se `LockSupport.park()` use karte hain. Isliye `ReentrantLock` pe atka thread **BLOCKED nahi, WAITING (parking)** dikhta hai, chahe wait lock ka hi ho.
- `wait()` se jaga thread pehle monitor dobara leta hai; lock busy ho toh WAITING ke baad thodi der BLOCKED bhi hota hai ([chapter 2](#/topic/mt-02)).

### Demo: har state apni aankhon se

Neeche `worker` saari states se guzarta hai. `main` tab tak poll karta hai jab tak expected state na aaye, isliye output har run pe same hai:

```java
import java.util.concurrent.locks.LockSupport;

public class LifecycleDemo {
    static final Object LOCK = new Object();
    static volatile boolean spinning = true;
    static volatile boolean released = false;

    // Poll until the thread reaches the expected state, then print it
    static void waitUntil(Thread t, Thread.State expected) throws InterruptedException {
        while (t.getState() != expected) {
            Thread.sleep(1);
        }
        System.out.println(t.getName() + " is " + t.getState());
    }

    public static void main(String[] args) throws InterruptedException {
        Thread worker = new Thread(() -> {
            while (spinning) { }                         // busy CPU work -> RUNNABLE
            try {
                Thread.sleep(300);                       // sleep with timeout -> TIMED_WAITING
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
            while (!released) {
                LockSupport.park();                      // no timeout -> WAITING
            }
            synchronized (LOCK) {                        // main holds LOCK -> BLOCKED
                System.out.println("worker got the lock");
            }
        }, "worker");

        waitUntil(worker, Thread.State.NEW);
        worker.start();
        waitUntil(worker, Thread.State.RUNNABLE);
        spinning = false;
        waitUntil(worker, Thread.State.TIMED_WAITING);
        waitUntil(worker, Thread.State.WAITING);
        synchronized (LOCK) {
            released = true;
            LockSupport.unpark(worker);
            waitUntil(worker, Thread.State.BLOCKED);
        }                                                // main releases LOCK here
        worker.join();
        waitUntil(worker, Thread.State.TERMINATED);
        // worker is NEW
        // worker is RUNNABLE
        // worker is TIMED_WAITING
        // worker is WAITING
        // worker is BLOCKED
        // worker got the lock
        // worker is TERMINATED
    }
}
```

Flags `volatile` hain taaki ek thread ka likha doosre ko dikhe ([chapter 3](#/topic/mt-03)), aur `park()` loop mein hai kyunki wo bina wajah bhi return kar sakta hai (spurious wakeup). `getState()` sirf monitoring/debugging ke liye hai; is pe synchronization logic mat banao, value padhte hi purani ho sakti hai.

## `sleep` vs `yield` vs `join`

| | `Thread.sleep(ms)` | `Thread.yield()` | `t.join()` / `t.join(ms)` |
|---|---|---|---|
| Static ya instance | Static: **current** thread sota hai | Static: current thread | Instance: current thread `t` ka wait karta hai |
| Kya karta hai | Kam se kam itni der ke liye ruko | Scheduler ko hint: "chaho toh kisi aur ko chala lo" | `t` ke TERMINATED hone tak ruko (ya timeout tak) |
| State | TIMED_WAITING | RUNNABLE hi rehta hai | WAITING / TIMED_WAITING |
| Pakde hue locks chhodta hai? | **Nahi** | Nahi | Nahi |
| Interrupt pe | `InterruptedException` | Koi asar nahi | `InterruptedException` |

- `sleep` ka time **minimum** hai, exact nahi. Java 19 se `Thread.sleep(Duration)` bhi hai.
- `yield` practically kabhi kaam ka nahi (behaviour OS pe depend). Spin-wait loop ke liye Java 9 ka `Thread.onSpinWait()` hai.
- `join` **happens-before** bhi deta hai: joined thread ka likha sab `join()` ke baad caller ko pakka dikhega. Isliye race demo mein `join()` ke baad `count` padhna safe hai ([chapter 3](#/topic/mt-03)).

### `join` with timeout

`join(ms)` timeout pe chupchaap return hota hai, ye nahi batata ki thread khatam hua ya nahi. Baad mein `isAlive()` check karo, ya Java 19 ka `join(Duration)` lo jo `boolean` deta hai:

```java
import java.time.Duration;

public class JoinTimeout {
    public static void main(String[] args) throws InterruptedException {
        Thread report = new Thread(() -> {
            try {
                Thread.sleep(2000);                      // a slow job
                System.out.println("report ready");
            } catch (InterruptedException e) {
                System.out.println("report cancelled");
            }
        }, "report");
        report.start();

        report.join(500);                                // wait at most 500 ms; returns void
        System.out.println("after join(500): alive = " + report.isAlive());

        boolean finished = report.join(Duration.ofMillis(300));   // Java 19+: tells you if it finished
        System.out.println("join(Duration) finished = " + finished);

        report.interrupt();                              // give up: ask it to stop
        report.join();                                   // now wait for it to actually end
        System.out.println("alive = " + report.isAlive());
        // after join(500): alive = true
        // join(Duration) finished = false
        // report cancelled
        // alive = false
    }
}
```

### `sleep` lock nahi chhodta

`synchronized` ke andar `sleep` kiya toh lock poori neend pakda rehta hai, aur us lock ke saare intezaar karne wale BLOCKED:

```java
public class SleepHoldsLock {
    static final Object LOCK = new Object();

    public static void main(String[] args) throws InterruptedException {
        Thread sleeper = new Thread(() -> {
            synchronized (LOCK) {
                try {
                    Thread.sleep(1000);                  // sleeps WHILE holding LOCK
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
        }, "sleeper");
        sleeper.start();
        Thread.sleep(100);                               // let sleeper grab the lock first

        long start = System.nanoTime();
        Thread other = new Thread(() -> {
            synchronized (LOCK) {
                long waited = (System.nanoTime() - start) / 1_000_000;
                System.out.println("other got the lock after ~" + waited + " ms");
            }
        }, "other");
        other.start();
        Thread.sleep(200);
        System.out.println("other is " + other.getState());   // stuck at the synchronized block
        other.join();
        // other is BLOCKED
        // other got the lock after ~900 ms   (exact number varies)
    }
}
```

`Object.wait()` iska ulta hai: monitor **chhod deta hai** aur `notify` ka wait karta hai. Poori comparison [chapter 2](#/topic/mt-02) mein.

## Interruption: thread ko rokne ka sahi tareeka

Java mein kisi thread ko bahar se zabardasti marne ka safe tareeka **nahi** hai. Mechanism **cooperative** hai: tum `t.interrupt()` se request bhejte ho, aur `t` khud decide karta hai kab aur kaise rukna hai.

### `interrupt()` sirf ek flag set karta hai

- Har thread ka ek boolean **interrupted flag** hai. `t.interrupt()` ise `true` karta hai. Bas.
- `t` us waqt `sleep`, `wait`, `join` (ya `BlockingQueue.take()`, `lockInterruptibly()` jaisi interruptible call) mein hai toh jaag ke `InterruptedException` phenkta hai, aur **flag clear** ho jaata hai. Flag pehle se set ho toh `sleep` turant phenk deta hai.
- `t` CPU pe kaam kar raha hai toh kuch nahi hota, jab tak wo khud flag check na kare.
- `synchronized` ke liye BLOCKED thread, aur purane `java.io` streams pe atka platform thread, interrupt se nahi jaagte.
- `t.isInterrupted()` flag sirf **padhta** hai; static `Thread.interrupted()` current thread ka flag padh ke **clear bhi** karta hai.

```java
public class InterruptFlag {
    public static void main(String[] args) throws InterruptedException {
        // 1. A busy thread: interrupt() only sets a flag; nothing is "thrown" at it
        Thread busy = new Thread(() -> {
            long n = 0;
            while (!Thread.currentThread().isInterrupted()) {   // the thread must CHECK the flag
                n++;
            }
            System.out.println("busy saw the flag, stopping. flag = " + Thread.currentThread().isInterrupted());
        }, "busy");
        busy.start();
        Thread.sleep(50);
        busy.interrupt();
        busy.join();

        // 2. A sleeping thread: sleep() wakes up with InterruptedException and CLEARS the flag
        Thread sleeper = new Thread(() -> {
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException e) {
                System.out.println("sleeper caught: " + e.getMessage());
                System.out.println("flag inside catch = " + Thread.currentThread().isInterrupted());
                Thread.currentThread().interrupt();              // restore it for the code above us
                System.out.println("flag after restore = " + Thread.currentThread().isInterrupted());
            }
        }, "sleeper");
        sleeper.start();
        Thread.sleep(50);
        sleeper.interrupt();
        sleeper.join();

        // 3. Thread.interrupted() (static) reads AND clears; isInterrupted() only reads
        Thread.currentThread().interrupt();
        System.out.println("isInterrupted() = " + Thread.currentThread().isInterrupted());
        System.out.println("interrupted()   = " + Thread.interrupted());
        System.out.println("interrupted()   = " + Thread.interrupted());
        // busy saw the flag, stopping. flag = true
        // sleeper caught: sleep interrupted
        // flag inside catch = false
        // flag after restore = true
        // isInterrupted() = true
        // interrupted()   = true
        // interrupted()   = false
    }
}
```

### Cooperative cancellation loop

Long-running worker (queue poller, batch job) ka standard shape: loop condition mein flag check karo, aur `InterruptedException` ko "ruk jao" signal maano:

```java
public class CancellableWorker {
    // Correct: check the flag in the loop AND turn InterruptedException into "stop"
    static void pollQueue() {
        int batch = 0;
        while (!Thread.currentThread().isInterrupted()) {
            batch++;
            System.out.println("processing batch " + batch);
            try {
                Thread.sleep(100);                       // blocking call: wakes up on interrupt
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();      // restore the flag -> loop condition sees it
            }
        }
        System.out.println("poller stopped cleanly after " + batch + " batches");
    }

    // BUG: swallows the interrupt, so the loop never learns it was cancelled
    static void swallowingPoller() {
        for (int batch = 1; batch <= 5; batch++) {      // bounded only so that the demo ends
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                System.out.println("swallowed an interrupt at batch " + batch);   // flag is now false
            }
        }
        System.out.println("swallowing poller ran all 5 batches anyway");
    }

    public static void main(String[] args) throws InterruptedException {
        Thread good = new Thread(CancellableWorker::pollQueue, "good");
        good.start();
        Thread.sleep(250);
        good.interrupt();
        good.join();

        Thread bad = new Thread(CancellableWorker::swallowingPoller, "bad");
        bad.start();
        Thread.sleep(150);
        bad.interrupt();
        bad.join();
        // Sample output (batch numbers depend on timing):
        // processing batch 1
        // processing batch 2
        // processing batch 3
        // poller stopped cleanly after 3 batches
        // swallowed an interrupt at batch 2
        // swallowing poller ran all 5 batches anyway
    }
}
```

Apna `volatile boolean running` flag bhi chalta hai, par wo `sleep`/`take()` mein soye thread ko jaga nahi sakta. Interrupt dono kaam karta hai, aur executors (`shutdownNow()`, `Future.cancel(true)`) bhi interrupt hi bhejte hain.

### `InterruptedException` pakdo toh kya karo

1. **Propagate**: `throws InterruptedException` likho. Library/helper code ke liye best.
2. **Flag restore**: jahan `throws` nahi likh sakte (`Runnable.run()`), wahan `Thread.currentThread().interrupt()` karo aur cleanly bahar niklo, taaki upar ka code (loop condition, executor) jaan sake.
3. **Wrap karke rethrow**, flag restore karne ke baad.
4. **Galat: nigal jaana** (`catch (InterruptedException e) {}` ya sirf log). Flag `false` ho chuka hai, toh cancellation ki khabar gayi; `shutdownNow()` ke baad bhi thread chalta rehta hai aur app ka shutdown atak jaata hai. Broad `catch (Exception e)` bhi ise chupke se nigal leta hai.

[Exceptions chapter](#/topic/java-05) ke `unchecked()` adapter mein yahi restore line isi wajah se thi.

### `stop()` aur `suspend()` kyun gaye

- `Thread.stop()` target thread mein kisi bhi random point pe `ThreadDeath` phenkta tha aur uske saare locks chhudwa deta tha. Bank transfer mein debit ho gaya, credit se pehle thread mara: object aadhi-adhoori state mein, aur baaki threads use valid samajh ke use karenge. Java 1.2 se deprecated; Java 20 se `stop()` sirf `UnsupportedOperationException` phenkta hai.
- `suspend()`/`resume()`: suspended thread locks pakde pakde so jaata tha, toh resume karne wala wahi lock maange toh deadlock. Ye ab `Thread` class se remove ho chuke hain.

::: interview
"Thread ko kaise rokoge?" pe bolo: "Forcefully rokne ka safe tareeka nahi hai; `stop()` objects ko inconsistent state mein chhodta tha, isliye ab `UnsupportedOperationException` deta hai. Main cooperative cancellation karta hoon: `interrupt()` bhejo, task loop mein `isInterrupted()` check kare aur blocking calls ka `InterruptedException` stop signal maane. `throws` possible nahi toh catch mein `Thread.currentThread().interrupt()` se flag restore, kabhi swallow nahi. Executors ke `shutdownNow()` aur `cancel(true)` isi pe chalte hain."
:::

## Threads mein exceptions

`run()` se uncaught exception nikla toh **sirf wahi thread marta hai** (TERMINATED); `main` samet baaki threads chalte rehte hain. Exception `start()` karne wale tak **nahi** pahunchta, kyunki `start()` kab ka return ho chuka. Uska raasta:

1. Thread ka apna `UncaughtExceptionHandler` (`t.setUncaughtExceptionHandler(...)`).
2. Nahi toh thread ka `ThreadGroup`, jo parent ko delegate karta hai, aur aakhir mein...
3. ...JVM-wide default handler (`Thread.setDefaultUncaughtExceptionHandler(...)`), agar set hai.
4. Kuch nahi toh `System.err` pe `Exception in thread "name"` + stack trace.

```java
public class UncaughtDemo {
    public static void main(String[] args) throws InterruptedException {
        // 1. No handler: the JVM prints the stack trace to System.err and only THIS thread dies
        Thread plain = new Thread(() -> {
            throw new IllegalStateException("inventory sync failed");
        }, "sync-job");
        plain.start();
        plain.join();
        System.out.println("main is still alive, sync-job is " + plain.getState());

        // 2. A per-thread handler (e.g. log + metrics instead of a raw stderr dump)
        Thread withHandler = new Thread(() -> {
            throw new IllegalArgumentException("bad SKU");
        }, "import-job");
        withHandler.setUncaughtExceptionHandler((t, e) ->
                System.out.println("handler: " + t.getName() + " died with " + e));
        withHandler.start();
        withHandler.join();

        // 3. A JVM-wide fallback for every thread that has no handler of its own
        Thread.setDefaultUncaughtExceptionHandler((t, e) ->
                System.out.println("default handler: " + t.getName() + " -> " + e.getMessage()));
        Thread another = new Thread(() -> { throw new RuntimeException("disk full"); }, "export-job");
        another.start();
        another.join();
        // Exception in thread "sync-job" java.lang.IllegalStateException: inventory sync failed
        //     at UncaughtDemo.lambda$main$0(UncaughtDemo.java:5)
        //     at java.base/java.lang.Thread.run(Thread.java:1474)
        // main is still alive, sync-job is TERMINATED
        // handler: import-job died with java.lang.IllegalArgumentException: bad SKU
        // default handler: export-job -> disk full
    }
}
```

(Stack trace ki line numbers JDK build ke hisaab se badal sakti hain.)

Production lesson: background thread chupchaap mar jaaye toh alert nahi aata, bas "sync band ho gaya" ki shikayat. Isliye `run()` ki top-level loop mein `catch (Exception e)` + log (broad catch yahan theek hai), aur ek default handler jo log/metric bheje. Executors ka twist: `execute()` wala exception handler tak jaata hai, par `submit()` wala `Future` mein band rehta hai aur `get()` na kiya toh gayab ([executors chapter](#/topic/mt-06)).

## Pehli race condition

Do threads, ek shared `int`, dono 10 lakh baar `count++`. Answer 20 lakh hona chahiye:

```java
public class RaceDemo {
    static int count = 0;                       // shared, unprotected

    public static void main(String[] args) throws InterruptedException {
        Runnable task = () -> {
            for (int i = 0; i < 1_000_000; i++) {
                count++;                        // read, add 1, write back: NOT atomic
            }
        };
        Thread a = new Thread(task, "A");
        Thread b = new Thread(task, "B");
        a.start();
        b.start();
        a.join();
        b.join();
        System.out.println("expected 2000000, got " + count);
        // Sample output from four runs (different every time):
        // expected 2000000, got 1713303
        // expected 2000000, got 1040538
        // expected 2000000, got 1761079
        // expected 2000000, got 1014312
    }
}
```

Lakhon updates gayab, har run pe alag number. Local pe kabhi kabhi dikhta hai, production load pe zaroor: isiliye khatarnak.

### Read-modify-write

`count++` ek line hai, ek operation nahi. Bytecode (`javap -c`) mein: `getstatic count` (padho), `iconst_1` + `iadd` (1 jodo), `putstatic count` (likho). Do threads in steps ke beech interleave ho sakte hain:

| Step | Thread A | Thread B | `count` memory mein |
|---|---|---|---|
| 1 | padha: 5 | | 5 |
| 2 | | padha: 5 | 5 |
| 3 | 5 + 1 = 6, likha | | 6 |
| 4 | | 5 + 1 = 6, likha | 6 |

Do increments, value sirf ek badhi: **lost update**, aur pattern ka naam **read-modify-write** race. Doosra common pattern **check-then-act**: `if (!map.containsKey(k)) map.put(k, v);` (check aur act ke beech doosra thread ghus sakta hai). Teesri problem **visibility** ki hai (ek thread ka likha doosre ko dikhe hi nahi): [chapter 3](#/topic/mt-03). Do fixes jo aage aayenge:

```java
import java.util.concurrent.atomic.AtomicInteger;

public class RaceFixed {
    static final Object LOCK = new Object();
    static int lockedCount = 0;
    static final AtomicInteger atomicCount = new AtomicInteger();

    public static void main(String[] args) throws InterruptedException {
        Runnable task = () -> {
            for (int i = 0; i < 1_000_000; i++) {
                synchronized (LOCK) {                // fix 1: one thread at a time (mt-02)
                    lockedCount++;
                }
                atomicCount.incrementAndGet();       // fix 2: atomic CAS-based increment (mt-05)
            }
        };
        Thread a = new Thread(task);
        Thread b = new Thread(task);
        a.start();
        b.start();
        a.join();
        b.join();
        System.out.println(lockedCount + " " + atomicCount.get());
        // 2000000 2000000   (every run)
    }
}
```

`synchronized` [chapter 2](#/topic/mt-02) mein, `AtomicInteger` aur CAS [chapter 5](#/topic/mt-05) mein. `volatile` yahan **kaam nahi karega**: wo visibility deta hai, atomicity nahi.

### "Thread-safe" ka matlab

Class **thread-safe** hai agar wo kai threads ke ek saath use pe bhi sahi behave kare, scheduling/interleaving kaisi bhi ho, aur caller ko extra synchronization na karni pade. Race ke liye teeno chahiye: data **shared**, **mutable**, aur access **unsynchronized**. Fix = inme se ek todo:

- **Share mat karo**: local variables, har request ka naya object, `ThreadLocal` ([chapter 12](#/topic/mt-12)).
- **Mutate mat karo**: immutable objects (`final` fields, records, `List.of`).
- **Synchronize karo**: `synchronized`, locks, atomics, concurrent collections.

Stateless Spring singletons (sirf `final` injected dependencies) isi wajah se safe hain. Thread-safe ka matlab "fast" ya "deadlock-free" nahi; wo alag properties hain ([chapter 11](#/topic/mt-11)).

::: interview
"Race condition kya hai?" pe bolo: "Jab result threads ki timing/interleaving pe depend kare. Classic: `count++` read-modify-write hai; do threads same value padh ke dono `+1` likhein toh ek update lost. Ye shared, mutable, unsynchronized state pe hota hai. Fix: confinement, immutability, ya synchronization: `synchronized`, `AtomicInteger`, high contention pe `LongAdder`. `volatile` sirf visibility deta hai, `++` ko atomic nahi banata."
:::

## Thread dumps: production mein threads ko dekhna

App hang hai, CPU 100% hai, ya requests time out ho rahi hain: pehla tool **thread dump** hai. Ye us pal har thread ka naam, state aur poora stack deta hai.

### Dump kaise lo

- PID: `jcmd` (bina argument) ya `jps -l`.
- `jcmd <pid> Thread.print` (recommended) ya `jstack <pid>`: same format.
- `kill -3 <pid>` (SIGQUIT): dump process ke **apne stdout** pe chhapta hai. Docker mein `docker kill --signal=QUIT <container>`, phir `docker logs`. JRE-only image mein `jcmd` hota hi nahi, tab yahi raasta hai.
- Java 21+: `jcmd <pid> Thread.dump_to_file -format=json <file>` virtual threads bhi dikhata hai, jo `Thread.print` mein nahi aate.
- Ek dump ek photo hai. Hang ke liye 5-10 second ke gap pe **3 dumps** lo: jo thread teeno mein same frame pe atka hai, wahi culprit.

### Dump kaise padho

Ek chhote program ka asli dump (JDK 25, trimmed): `order-holder` lock pakad ke so raha hai, `payment-worker` usi lock ka wait kar raha hai, `rl-worker` ek `ReentrantLock` ka:

```text
"main" #3 [4099] prio=5 os_prio=31 cpu=14.02ms elapsed=1.21s tid=0x0000000100a6b020 nid=4099 in Object.wait()  [0x000000016ff12000]
   java.lang.Thread.State: WAITING (on object monitor)
	at java.lang.Object.wait0(java.base@25.0.5.1/Native Method)
	- waiting on <0x0000007012417b00> (a java.lang.Thread)
	at java.lang.Object.wait(java.base@25.0.5.1/Object.java:389)
	at java.lang.Thread.join(java.base@25.0.5.1/Thread.java:1887)
	- locked <0x0000007012417b00> (a java.lang.Thread)
	at java.lang.Thread.join(java.base@25.0.5.1/Thread.java:1963)
	at DumpMe.main(DumpMe.java:24)

"order-holder" #25 [26627] prio=5 os_prio=31 cpu=0.04ms elapsed=1.20s tid=0x00000078c4d7e800 nid=26627 waiting on condition  [0x00000001722f6000]
   java.lang.Thread.State: TIMED_WAITING (sleeping)
	at java.lang.Thread.sleepNanos0(java.base@25.0.5.1/Native Method)
	at java.lang.Thread.sleepNanos(java.base@25.0.5.1/Thread.java:509)
	at java.lang.Thread.sleep(java.base@25.0.5.1/Thread.java:540)
	at DumpMe.lambda$main$0(DumpMe.java:9)
	- locked <0x0000007012417a50> (a java.lang.Object)

"payment-worker" #26 [32771] prio=5 os_prio=31 cpu=0.04ms elapsed=1.09s tid=0x00000078c4d7f000 nid=32771 waiting for monitor entry  [0x0000000172502000]
   java.lang.Thread.State: BLOCKED (on object monitor)
	at DumpMe.lambda$main$1(DumpMe.java:15)
	- waiting to lock <0x0000007012417a50> (a java.lang.Object)

"rl-worker" #28 [42499] prio=5 os_prio=31 cpu=0.10ms elapsed=1.09s tid=0x00000078c4d98000 nid=42499 waiting on condition  [0x000000017291a000]
   java.lang.Thread.State: WAITING (parking)
	at jdk.internal.misc.Unsafe.park(java.base@25.0.5.1/Native Method)
	- parking to wait for  <0x000000701243b868> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)
	at java.util.concurrent.locks.LockSupport.park(java.base@25.0.5.1/LockSupport.java:223)
	at java.util.concurrent.locks.ReentrantLock.lock(java.base@25.0.5.1/ReentrantLock.java:323)
	at DumpMe.lambda$main$3(DumpMe.java:22)
```

Kaise padho:

- **Header**: naam (isliye naming zaroori), `#25` thread id, `daemon` (agar ho), `prio`, `cpu=` ab tak ka CPU time, `nid` = OS thread id. High CPU pe Linux mein `top -H -p <pid>` se sabse garam thread ki id lo aur `nid` se match karo (purane JDKs mein `nid` hex `0x...` hota tha).
- **State line**: wahi 6 states, bracket mein detail: `(sleeping)`, `(on object monitor)`, `(parking)`.
- **Lock lines**: `- locked <addr>` = ye monitor is thread ke paas hai; `- waiting to lock <addr>` = BLOCKED, ise chahiye; `- parking to wait for <addr>` = `java.util.concurrent` lock/condition ka wait. `payment-worker` jis `<0x...7a50>` ka wait kar raha hai, wo `order-holder` ne `locked` kiya hai aur so raha hai: wahi culprit ("sleep lock nahi chhodta" wala bug).
- `main` WAITING hai kyunki `join()` andar se `Object.wait()` use karta hai.
- Deadlock ho toh dump ke end mein JVM khud `Found one Java-level deadlock:` print karta hai ([chapter 11](#/topic/mt-11)).

Spring Boot service mein dekhne layak patterns:

| Dump mein kya dikha | Matlab kya hai |
|---|---|
| Bahut saare `http-nio-8080-exec-*` BLOCKED, same `<addr>` pe | Ek `synchronized` hotspot sabko serial kar raha hai |
| Request threads TIMED_WAITING (parking), stack mein `HikariPool.getConnection` | DB connection pool khatam: slow queries ya leaked connections |
| Request threads RUNNABLE, stack mein `socketRead` / `Net.poll` | CPU nahi, downstream/DB ke jawab ka intezaar: timeouts check karo |
| Ek thread RUNNABLE, `cpu=` har dump mein tezi se badh raha | Infinite loop ya heavy computation |

### IntelliJ mein

- **Debug mode** mein Debug tool window ka threads view saare threads aur unka status dikhata hai; kisi thread pe click karke uske frames aur variables dekho.
- Debugger ka **Get Thread Dump** (camera icon), aur normal Run ka **Dump Threads** button, dump IDE ke andar ek tab mein khol dete hain.
- Production se copy kiya dump: **Analyze Stack Trace or Thread Dump** action (Find Action: Cmd+Shift+A / Ctrl+Shift+A) mein paste karo; frames tumhare source code se link ho jaate hain.
- Breakpoint pe right-click → **Suspend: Thread** (default "All"): sirf wahi thread rukega jo breakpoint pe pahuncha, baaki chalte rahenge. Multithreaded bugs reproduce karne mein kaam aata hai.

::: tip
Debugger khud timing badal deta hai: breakpoint pe rukte hi race window band aur bug gayab ("Heisenbug"). Races ke liye zyada bharosemand: stress test (1000 baar chalao), thread dumps, aur logs mein thread ka naam (Logback ka `%thread`).
:::

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `run()` seedha call kiya

```java
public class MtTrap1 {
    public static void main(String[] args) {
        Thread t = new Thread(() -> System.out.println("A: " + Thread.currentThread().getName()), "worker");
        t.run();
        System.out.println("B: " + t.getState());
    }
}
```

**Answer: `A: main`, phir `B: NEW`.** `run()` normal method call hai, `main` pe chala. Naya thread bana hi nahi, toh `t` abhi bhi NEW.

### Trap 2: ek thread, do `start()`

```java
public class MtTrap2 {
    public static void main(String[] args) throws InterruptedException {
        Thread t = new Thread(() -> System.out.println("job ran"));
        t.start();
        t.join();
        t.start();
        System.out.println("restarted");
    }
}
```

**Answer: `job ran`, phir `Exception in thread "main" java.lang.IllegalThreadStateException`** (bina message, `Thread.start` ke stack trace ke saath). `restarted` kabhi print nahi hota. `start()` sirf NEW thread pe chalta hai; TERMINATED thread bhi dobara start nahi hota.

### Trap 3: daemon ka `finally`

```java
public class MtTrap3 {
    public static void main(String[] args) {
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(1000);
                System.out.println("work done");
            } catch (InterruptedException e) {
                System.out.println("interrupted");
            } finally {
                System.out.println("finally");
            }
        });
        t.setDaemon(true);
        t.start();
        System.out.println("main exits");
    }
}
```

**Answer: sirf `main exits`.** `main` khatam, koi user thread nahi bacha, JVM exit. Daemon thread ko na interrupt milta hai, na `finally` chalta hai.

### Trap 4: `join` ka order

```java
public class MtTrap4 {
    static Thread worker(String name, int ms) {
        return new Thread(() -> {
            try {
                Thread.sleep(ms);
            } catch (InterruptedException e) {
                return;
            }
            System.out.println(name + " done");
        });
    }

    public static void main(String[] args) throws InterruptedException {
        Thread slow = worker("slow", 300);
        Thread fast = worker("fast", 100);
        slow.start();
        fast.start();
        slow.join();
        System.out.println("joined slow");
        fast.join();
        System.out.println("joined fast");
    }
}
```

**Answer: `fast done`, `slow done`, `joined slow`, `joined fast`.** `join` threads ka execution order control **nahi** karta; dono `start()` ke baad saath chal rahe hain. `join` sirf caller (`main`) ko rokta hai, aur `fast.join()` turant return hota hai kyunki `fast` pehle hi khatam. (Timing based hai, par 100 vs 300 ms ke gap pe practically hamesha yahi.)

### Trap 5: `sleep` ke beech interrupt

```java
public class MtTrap5 {
    public static void main(String[] args) throws InterruptedException {
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(5000);
                System.out.println("woke up normally");
            } catch (InterruptedException e) {
                System.out.println("caught, flag = " + Thread.currentThread().isInterrupted());
            }
            System.out.println("still running, flag = " + Thread.currentThread().isInterrupted());
        });
        t.start();
        t.interrupt();
        t.join();
    }
}
```

**Answer: `caught, flag = false`, phir `still running, flag = false`.** (1) Interrupt thread ko marta nahi; catch ke baad code chalta rehta hai. (2) `InterruptedException` ke saath flag clear ho jaata hai. `interrupt()` `sleep` shuru hone se pehle pahunche tab bhi output same: `sleep` set flag dekh ke turant phenkta hai.

### Trap 6: `main` pehle khatam

```java
public class MtTrap6 {
    public static void main(String[] args) {
        new Thread(() -> {
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                return;
            }
            System.out.println("worker finished");
        }).start();
        System.out.println("main finished");
    }
}
```

**Answer: `main finished`, phir aadhe second baad `worker finished`.** `main` thread ka khatam hona JVM ka khatam hona nahi. Worker user thread hai, toh JVM uska intezaar karti hai (is waqt dump mein `DestroyJavaVM` naam ka thread yahi wait karta dikhta hai).

### Trap 7: kaun soya?

```java
public class MtTrap7 {
    public static void main(String[] args) throws InterruptedException {
        Thread t = new Thread(() -> System.out.println("worker printed"));
        long start = System.currentTimeMillis();
        t.start();
        t.sleep(2000);                     // which thread sleeps?
        System.out.println("main printed after " + (System.currentTimeMillis() - start) / 1000 + " s");
    }
}
```

**Answer: `worker printed` turant, phir `main printed after 2 s`.** `sleep` **static** hai: instance pe call karo tab bhi current thread (`main`) sota hai, `t` nahi. Compiler allow karta hai, IntelliJ warning deta hai. Kisi doosre thread ko sulane ka koi API nahi.

### Trap 8: worker ka exception `main` pakdega?

```java
public class MtTrap8 {
    public static void main(String[] args) {
        int divisor = 0;
        Thread t = new Thread(() -> {
            System.out.println("worker start");
            System.out.println("worker result " + (10 / divisor));
        }, "worker");
        try {
            t.start();
            t.join();
        } catch (RuntimeException | InterruptedException e) {
            System.out.println("main caught " + e);
        }
        System.out.println("main end");
    }
}
```

**Answer: `worker start`, phir stderr pe `Exception in thread "worker" java.lang.ArithmeticException: / by zero` + stack trace, phir `main end`.** `main caught` kabhi print nahi hota: exception sirf `worker` ke stack pe upar jaata hai, `start()` ke aas paas ka `try` use nahi dekhta. Pakadna hai toh `UncaughtExceptionHandler`, ya `Callable` + `Future.get()` (`ExecutionException`).

::: card
@q Process aur thread mein kya farak hai?
@a Process ek chalta program hai jiska apna alag address space hai (memory, files, sockets); processes ek doosre ki memory seedha nahi dekh sakte. Thread process ke andar execution ki line hai: ek process ke saare threads heap, static fields aur open resources share karte hain, par har thread ka apna stack (local variables, call frames), program counter aur registers hote hain. Threads mein communication sasti hai par isolation nahi; isiliye shared heap pe race conditions hoti hain.
:::

::: card
@q Concurrency aur parallelism mein kya farak hai?
@a Concurrency = kai tasks ko ek saath handle karna, unke execution ko overlap/interleave karke (ek barista kai orders juggle kar raha hai); single core pe bhi possible. Parallelism = kai tasks ka sach mein ek hi instant pe execute hona (do barista); multiple cores chahiye. Concurrency structure hai, parallelism execution.
:::

::: card
@q CPU-bound aur I/O-bound kaam mein threads kitne rakhne chahiye?
@a CPU-bound (encryption, image processing) mein threads ≈ cores; zyada threads sirf context switching badhate hain. I/O-bound (DB/HTTP calls, typical Spring service) mein thread zyada time wait karta hai aur waiting thread CPU nahi khaata, toh cores se kaafi zyada threads theek hain (Tomcat default 200). Formula: threads ≈ cores × (1 + wait/compute). I/O-heavy kaam ke liye ab virtual threads bhi option hain.
:::

::: card
@q Java mein thread banane ke tareeke kya hain, aur Runnable kyun better hai?
@a `Thread` extend karke `run()` override, `Runnable` implement karke `Thread` ko dena (lambda bhi yahi hai), Java 21 ka `Thread.Builder` (`Thread.ofPlatform()`/`ofVirtual()`), aur value chahiye toh `Callable` + `ExecutorService.submit()`. Runnable better: task aur execution mechanism alag (composition over inheritance), same task executor/virtual thread ko de sakte ho, single inheritance bachti hai, aur Thread ke saare methods tumhari class ke API mein nahi aate. Production mein raw threads ki jagah executors.
:::

::: card
@q start() aur run() mein kya farak hai?
@a `start()` JVM se naya OS thread banwata hai, thread ko RUNNABLE karta hai aur turant return hota hai; naya thread apne stack pe `run()` chalata hai. `run()` seedha call karna normal method call hai jo caller ke hi thread pe synchronously chalta hai, koi naya thread nahi banta aur thread object NEW hi rehta hai.
:::

::: card
@q Kya ek thread ko do baar start kar sakte hain?
@a Nahi. `start()` sirf NEW state wale thread pe chalta hai. Doosri baar call kiya (chahe thread khatam ho chuka ho) toh `IllegalThreadStateException`. Thread restart nahi hota; naya `Thread` object banao, ya thread pool use karo jo threads ko tasks ke beech reuse karta hai.
:::

::: card
@q Daemon aur user thread mein kya farak hai?
@a JVM tab exit karti hai jab saare user (non-daemon) threads khatam ho jaayein; daemon threads us waqt bina cleanup ke chhod diye jaate hain, unka `finally` bhi nahi chalta. Daemon status creating thread se inherit hota hai, aur `setDaemon()` start se pehle hi call karna padta hai (zinda thread pe `IllegalThreadStateException`). Daemon sirf heartbeat/cleanup jaise kaam ke liye, jinka beech mein katna chale. Common pool (`CompletableFuture.supplyAsync` default) ke threads daemon hain, fixed thread pool ke non-daemon.
:::

::: card
@q Java thread ki kaunsi states hoti hain?
@a `Thread.State` mein 6: NEW (bana, start nahi), RUNNABLE (chal raha ya CPU ka wait; native I/O mein atka bhi yahi dikhta hai), BLOCKED (`synchronized` monitor ka wait), WAITING (bina timeout: `wait()`, `join()`, `park()`), TIMED_WAITING (`sleep`, `wait(ms)`, `join(ms)`, `parkNanos`), TERMINATED (`run()` khatam). Alag RUNNING state nahi hoti.
:::

::: card
@q BLOCKED aur WAITING mein kya farak hai? ReentrantLock pe atka thread kis state mein hota hai?
@a BLOCKED sirf intrinsic monitor (`synchronized`) ke liye hai: lock chahiye, kisi aur ke paas hai. WAITING mein thread ne khud signal ka wait chuna hai (`wait`, `join`, `park`). `java.util.concurrent` ke locks andar se `LockSupport.park()` use karte hain, isliye `ReentrantLock.lock()` pe atka thread dump mein WAITING (parking) dikhta hai, BLOCKED nahi.
:::

::: card
@q sleep(), yield() aur join() mein kya farak hai?
@a `sleep(ms)` static hai, current thread ko kam se kam itni der TIMED_WAITING mein daalta hai, aur pakde hue locks nahi chhodta. `yield()` static hint hai ki scheduler kisi aur ko chala le; thread RUNNABLE hi rehta hai aur behaviour guaranteed nahi. `t.join()` current thread ko `t` ke khatam hone tak rokta hai (timeout ke saath bhi), aur happens-before deta hai: `t` ka likha sab join ke baad dikhega. `sleep` aur `join` interrupt pe `InterruptedException` phenkte hain.
:::

::: card
@q sleep() aur wait() mein main farak kya hai?
@a `sleep` `Thread` ka static method hai, locks pakde rakhta hai, kahin se bhi call ho sakta hai aur time ke baad khud uthta hai. `wait` `Object` ka method hai, sirf us object ke `synchronized` block ke andar call ho sakta hai (warna `IllegalMonitorStateException`), monitor chhod deta hai aur `notify`/`notifyAll`/timeout/interrupt pe uthta hai. Poori detail chapter 2 mein.
:::

::: card
@q interrupt() kaise kaam karta hai?
@a Ye cooperative hai: `t.interrupt()` bas `t` ka interrupted flag set karta hai. Agar `t` `sleep`/`wait`/`join` ya kisi interruptible blocking call mein hai toh wo `InterruptedException` ke saath jaagta hai aur flag clear ho jaata hai. CPU pe kaam kar raha hai toh kuch nahi hota jab tak wo `isInterrupted()` check na kare. `synchronized` pe BLOCKED thread interrupt se nahi jaagta. `isInterrupted()` sirf padhta hai, static `Thread.interrupted()` padh ke clear bhi karta hai.
:::

::: card
@q InterruptedException pakadne ke baad kya karna chahiye?
@a Ya toh `throws InterruptedException` se propagate karo, ya (jab `throws` possible nahi, jaise `run()` mein) `Thread.currentThread().interrupt()` se flag restore karo aur cleanly bahar niklo. Kabhi swallow mat karo: exception phenkte waqt flag clear ho chuka hota hai, toh cancellation ki khabar gayab ho jaati hai aur `shutdownNow()`/`cancel(true)` ke baad bhi thread chalta rehta hai.
:::

::: card
@q Thread.stop() aur suspend() deprecated kyun hain?
@a `stop()` thread ke andar kisi bhi random point pe `ThreadDeath` phenkta tha aur saare locks chhudwa deta tha, toh shared objects aadhi-adhoori (inconsistent) state mein reh jaate the. Java 20 se ye sirf `UnsupportedOperationException` deta hai. `suspend()` thread ko locks pakde pakde rok deta tha, jisse deadlock hota; `suspend`/`resume` ab `Thread` se remove ho chuke hain. Sahi tareeka: `interrupt()` + cooperative cancellation.
:::

::: card
@q Thread mein uncaught exception aaye toh kya hota hai?
@a Sirf wahi thread TERMINATED hota hai; `main` aur baaki threads chalte rehte hain, aur `start()` karne wale ko exception kabhi nahi milta. Lookup order: thread ka apna `UncaughtExceptionHandler`, phir uska `ThreadGroup` (jo parent ko delegate karta hai), phir `Thread.setDefaultUncaughtExceptionHandler` wala, warna stderr pe `Exception in thread "name"` + stack trace. Executor mein `submit()` ka exception `Future` mein band rehta hai, `get()` na karo toh gayab.
:::

::: card
@q Race condition kya hai? count++ thread-safe kyun nahi hai?
@a Jab result threads ke interleaving/timing pe depend kare. `count++` ek operation nahi, read-modify-write hai (bytecode: getstatic, iadd, putstatic); do threads same value padh ke dono +1 likhein toh ek update lost. Doosra pattern check-then-act (`if (!map.containsKey(k)) map.put(k, v)`). Fix: `synchronized`, `AtomicInteger`/`LongAdder`, ya state share hi mat karo. `volatile` sirf visibility deta hai, atomicity nahi.
:::

::: card
@q Thread-safe class ka kya matlab hai, aur thread safety kaise laate ho?
@a Class jo multiple threads ke concurrent use pe bhi sahi behave kare, scheduling/interleaving jo bhi ho, bina caller ki extra synchronization ke. Race ke liye state shared + mutable + unsynchronized honi chahiye; fix inme se ek todna: confinement (local variables, `ThreadLocal`), immutability (`final` fields, records), ya synchronization (locks, atomics, concurrent collections). Stateless Spring singletons isi wajah se safe hain.
:::

::: card
@q Production mein thread dump kaise loge aur usme kya dekhoge?
@a `jcmd <pid> Thread.print` ya `jstack <pid>`; JRE-only container mein `kill -3` / `docker kill --signal=QUIT` (dump stdout/logs mein). Virtual threads ke liye `jcmd <pid> Thread.dump_to_file -format=json`. 5-10 sec ke gap pe 3 dumps lo. Dekho: thread names, states, `waiting to lock <addr>` ko `locked <addr>` se match karo, bahut threads ek hi jagah atke (jaise `HikariPool.getConnection` = pool khatam), RUNNABLE in `socketRead` = network wait, aur end mein "Found one Java-level deadlock".
:::

::: quiz
@q Ye kya print karega?
```java
public class Q1 {
    public static void main(String[] args) {
        Thread t = new Thread(() -> System.out.println(Thread.currentThread().getName()), "worker");
        t.run();
    }
}
```
@options
- worker
- main
- Thread-0
- Kuch nahi, `IllegalThreadStateException`
@answer 2
@explain `run()` seedha call karna normal method call hai jo current (`main`) thread pe chalta hai. Naya thread sirf `start()` se banta hai.
:::

::: quiz
@q Thread A ne `ReentrantLock` pakda hua hai. Thread B `lock.lock()` pe atka hai. Thread dump mein B ki state kya hogi?
@options
- BLOCKED (on object monitor)
- RUNNABLE
- WAITING (parking)
- TIMED_WAITING (sleeping)
@answer 3
@explain BLOCKED sirf `synchronized` monitors ke liye hai. `java.util.concurrent` locks andar se `LockSupport.park()` use karte hain, toh B WAITING (parking) dikhta hai, saath mein `parking to wait for <...ReentrantLock$NonfairSync>`.
:::

::: quiz
@q Ek thread `Thread.sleep(10_000)` mein tha, kisi ne use interrupt kiya. `catch (InterruptedException e)` ke andar `Thread.currentThread().isInterrupted()` kya return karega?
@options
- true
- false
- Depend karta hai OS pe
- `IllegalStateException` phenkega
@answer 2
@explain `InterruptedException` phenkte waqt interrupted flag clear ho jaata hai. Isiliye catch mein `Thread.currentThread().interrupt()` se flag restore karna chahiye, warna upar ka code cancellation ke baare mein kabhi nahi jaanega.
:::

::: quiz
@q Bina `System.exit()` ke JVM kab exit hoti hai?
@options
- Jab `main` method return kare
- Jab saare threads (daemon samet) khatam hon
- Jab saare non-daemon (user) threads khatam ho jaayein
- Jab koi bhi thread uncaught exception se mare
@answer 3
@explain JVM sirf user threads ka intezaar karti hai. `main` khatam ho jaaye par koi user thread chal raha ho toh JVM zinda rehti hai; sirf daemon threads bache hon toh JVM unhe bina cleanup ke chhod ke exit kar jaati hai.
:::

::: quiz
@q Do threads ek shared `static int count = 0` pe 1000-1000 baar `count++` karte hain (koi synchronization nahi), aur `main` dono ko `join` karke `count` print karta hai. Kya print hoga?
@options
- Hamesha 2000
- Hamesha 1000
- 2000 ya usse kam; har run pe alag ho sakta hai
- Compile error: shared variable lambda mein modify nahi ho sakta
@answer 3
@explain `count++` read-modify-write hai, atomic nahi. Interleaving se updates lost ho sakte hain, toh result 2000 ya kam aata hai aur run to run badalta hai. Static field lambda se modify karna allowed hai (effectively-final rule sirf local variables pe lagta hai).
:::

::: quiz
@q `synchronized` block ke andar `Thread.sleep(1000)` call kiya. Us dauraan lock ka kya hota hai?
@options
- Lock chhoot jaata hai aur sleep ke baad wapas mil jaata hai
- Lock pakda rehta hai; doosre threads BLOCKED rehte hain
- Lock chhoot jaata hai aur kabhi wapas nahi milta
- `IllegalMonitorStateException`
@answer 2
@explain `sleep` koi lock nahi chhodta, toh us monitor ka wait karne wale threads poori neend BLOCKED rehte hain. Monitor chhod ke wait karna ho toh `Object.wait()` hai (chapter 2).
:::

::: quiz
@q Ek thread `ServerSocket.accept()` pe naye connection ka wait kar raha hai. `getState()` kya dega?
@options
- BLOCKED
- WAITING
- TIMED_WAITING
- RUNNABLE
@answer 4
@explain Native I/O mein atka thread JVM ki nazar mein native code chala raha hai, isliye RUNNABLE dikhta hai. Dump mein RUNNABLE ka matlab hamesha "CPU use ho raha hai" nahi hota; stack frames dekho.
:::

::: quiz
@q `Thread.interrupted()` aur `t.isInterrupted()` ke baare mein kya sahi hai?
@options
- Dono same hain, bas ek static hai
- `Thread.interrupted()` current thread ka flag padh ke clear karta hai; `isInterrupted()` sirf padhta hai
- `isInterrupted()` flag clear karta hai; `Thread.interrupted()` sirf padhta hai
- Dono thread ko interrupt karte hain
@answer 2
@explain Static `Thread.interrupted()` hamesha current thread pe kaam karta hai aur flag reset kar deta hai, isliye do baar lagataar call karo toh doosri baar `false`. Instance method `isInterrupted()` flag ko chhoota nahi.
:::

::: quiz
@q Ek worker thread ke `run()` mein `ArithmeticException` aaya. `main` ne `t.start(); t.join();` ko `try { } catch (RuntimeException e) { }` mein lapeta tha. Kya hoga?
@options
- `main` ka catch exception pakad lega
- `main` bhi crash ho jaayega
- Worker mar jaayega, stack trace stderr pe aayega, `main` ka catch nahi chalega aur `main` aage badhega
- JVM turant exit ho jaayegi
@answer 3
@explain Uncaught exception sirf us thread ko maarta hai jisme aaya. Wo `start()` ke caller tak nahi pahunchta; default handler stderr pe `Exception in thread "worker"` print karta hai. Pakadna ho toh `UncaughtExceptionHandler` ya `Callable` + `Future.get()`.
:::
