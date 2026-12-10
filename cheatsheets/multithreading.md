# Multithreading & concurrency cheat sheet

> Concurrency bugs teen hi jagah se aate hain: **atomicity** (beech mein koi aur ghus gaya), **visibility** (doosre thread ko latest value dikhi hi nahi) aur **ordering** (compiler / CPU ne reorder kar diya). Har tool ko isi nazar se dekho: ye teen mein se kya guarantee karta hai?

Java 25 context: virtual threads final (Java 21), `synchronized` ab virtual thread ko pin nahi karta (JEP 491, Java 24), `ScopedValue` final (JEP 506, Java 25), structured concurrency abhi bhi **preview** (JEP 505).

## 1. Thread states and transitions

| State | Enter via | Leave via |
|---|---|---|
| `NEW` | `new Thread(r)`, `Thread.ofPlatform().unstarted(r)` | `start()` → RUNNABLE. Second `start()` → `IllegalThreadStateException` |
| `RUNNABLE` | `start()`; lock / signal / timeout mil gaya | Monitor busy → BLOCKED; `wait` / `join` / `park` → WAITING; `sleep` / timed calls → TIMED_WAITING; `run()` khatam → TERMINATED |
| `BLOCKED` | `synchronized` enter karna hai par monitor kisi aur ke paas; ya `wait()` se jaagke monitor dobara lena | Monitor mila → RUNNABLE |
| `WAITING` | `Object.wait()`, `t.join()`, `LockSupport.park()` (andar se: `ReentrantLock.lock()`, `take()`, `await()`) | `notify` / `notifyAll` (phir BLOCKED jab tak monitor na mile), `unpark`, joined thread khatam, `interrupt()` |
| `TIMED_WAITING` | `Thread.sleep(ms)`, `wait(ms)`, `join(ms)`, `parkNanos`, `tryLock(t, unit)`, `poll(t, unit)` | Time over, signal, `interrupt()` |
| `TERMINATED` | `run()` return ya uncaught exception | Kabhi nahi; thread restart nahi hota |

- RUNNABLE = running **ya** CPU ka wait (alag RUNNING state nahi). Blocking socket I/O mein atka thread bhi RUNNABLE dikhta hai.
- `sleep()` lock **nahi** chhodta. `wait()` sirf **usi object ka** monitor chhodta hai, aur `synchronized` ke bahar call kiya toh `IllegalMonitorStateException`.
- `ReentrantLock` pe atka thread **WAITING (parking)** dikhta hai, BLOCKED nahi. BLOCKED sirf intrinsic monitor (`synchronized`) ke liye.
- `interrupt()` sirf flag set karta hai. `sleep` / `wait` / `join` `InterruptedException` phenk ke flag clear kar dete hain → catch karke `Thread.currentThread().interrupt()` ya rethrow; kabhi nigal mat jao.

## 2. Primitives: kya guarantee karta hai

| Primitive | Mutual exclusion | Visibility | Atomicity | Ordering | Use when |
|---|---|---|---|---|---|
| `synchronized` | ✓ | ✓ (unlock → next lock) | ✓ whole block | ✓ | Default for short critical sections. Reentrant, exception pe auto-release. No timeout, lock ka wait interruptible nahi |
| `volatile` | ✗ | ✓ | Sirf single read / write (`long` / `double` bhi) | ✓ (no reordering across it) | Stop flags, single-writer status, safe publication, DCL. `count++` atomic **nahi** |
| `ReentrantLock` | ✓ | ✓ | ✓ | ✓ | `tryLock()`, timed / `lockInterruptibly()`, fairness, multiple `Condition`s chahiye. `unlock()` in `finally` |
| `ReentrantReadWriteLock` | Writer exclusive, readers shared | ✓ | ✓ | ✓ | Read-heavy, reads thode lambe. Downgrade write → read OK; upgrade read → write = self-deadlock |
| `StampedLock` | Write exclusive; optimistic read koi lock nahi leta | ✓ after `validate(stamp)` | ✓ | ✓ | Bahut read-heavy, tiny reads (point ka x, y). **Not reentrant**, no `Condition` |
| `AtomicInteger` / `Long` / `Boolean` / `Reference` | ✗ (lock-free CAS) | ✓ (volatile semantics) | ✓ single-variable read-modify-write | ✓ | Counters, sequence ids, flags, `compareAndSet` state machines. ABA problem → `AtomicStampedReference` |
| `LongAdder` / `LongAccumulator` | ✗ | ✓ at `sum()` | Har `add` atomic; `sum()` snapshot nahi | — | Hot counters / metrics: writers bahut, reads kam |
| `ThreadLocal` | n/a (no sharing) | n/a | n/a | n/a | Per-thread copy (non-thread-safe helper, request context). Pool mein `remove()` in `finally`, warna leak / doosre request ka stale data |
| `ScopedValue` (final in 25) | n/a (immutable) | ✓ inside the bound scope | n/a | n/a | One-way context (request id, user) ek bounded call ke liye. Virtual threads ke saath sasta; `run()` khatam → auto-unbind |

```java
import java.util.concurrent.locks.ReentrantLock;
import java.util.concurrent.locks.StampedLock;

class Idioms {
    private final Object mon = new Object();
    private boolean ready;                              // guarded by mon
    private final ReentrantLock lock = new ReentrantLock();
    private int count;                                  // guarded by lock
    private final StampedLock sl = new StampedLock();
    private double x, y;                                // guarded by sl

    void awaitReady() throws InterruptedException {
        synchronized (mon) { while (!ready) mon.wait(); }   // while, never if (spurious wakeup)
    }
    void markReady() {
        synchronized (mon) { ready = true; mon.notifyAll(); }
    }
    void inc() {
        lock.lock();                                    // lock() outside try, unlock() in finally
        try { count++; } finally { lock.unlock(); }
    }
    double distance() {
        long stamp = sl.tryOptimisticRead();
        double cx = x, cy = y;
        if (!sl.validate(stamp)) {                      // a write sneaked in → retry under read lock
            stamp = sl.readLock();
            try { cx = x; cy = y; } finally { sl.unlockRead(stamp); }
        }
        return Math.hypot(cx, cy);
    }
}
```

## 3. Happens-before rules (JMM)

"A happens-before B" = A ke effects B ko **guaranteed dikhenge**. Ye time order nahi, visibility guarantee hai. Do threads same variable ko touch karein (ek write) aur hb na ho → **data race**.

- **Program order**: ek thread mein har action, us thread ke baad wale actions se pehle.
- **Monitor lock**: monitor M ka `unlock` → M ke har baad wale `lock` se pehle.
- **volatile**: volatile `v` ka write → `v` ke har baad wale read se pehle. Piggyback: write se pehle ke normal writes bhi dikhte hain.
- **Thread start**: `t.start()` → t ke andar ka sab kuch.
- **Thread termination**: t ka sab kuch → doosre thread ka `t.join()` return (ya `t.isAlive()` false).
- **Interrupt**: `t.interrupt()` → t ka interrupt detect karna (`InterruptedException`, `isInterrupted()`).
- **Default values**: har field ka default (0 / null / false) → har thread ka pehla action.
- **final fields**: constructor khatam hone pe `final` fields sab threads ko sahi dikhte hain, **agar** constructor mein `this` escape nahi hua.
- **Transitivity**: A hb B aur B hb C → A hb C.
- **java.util.concurrent**: concurrent collection mein put → us element ka get / remove; `submit()` → task ka run; task ka kaam → `Future.get()` return; `unlock` / `release` / `countDown` → successful `lock` / `acquire` / `await` return; `CyclicBarrier.await()` se pehle ka kaam → barrier action → `await()` ke baad ka kaam.

## 4. ThreadPoolExecutor

| Param | Meaning |
|---|---|
| `corePoolSize` | Itne threads idle hone pe bhi rehte hain (unless `allowCoreThreadTimeOut(true)`). Lazily bante hain; `prestartAllCoreThreads()` se pehle hi |
| `maximumPoolSize` | Upper cap. Extra (non-core) threads **sirf tab bante hain jab queue full ho** |
| `keepAliveTime` + `unit` | Itni der idle rahe toh non-core thread mar jaata hai |
| `workQueue` | Waiting tasks: `SynchronousQueue` (direct hand-off), `ArrayBlockingQueue` (bounded), `LinkedBlockingQueue` (default unbounded) |
| `threadFactory` | Thread names, daemon flag, `UncaughtExceptionHandler`. Naam zaroor do, dump mein kaam aata hai |
| `handler` | `RejectedExecutionHandler`: pool saturated ya shut down hone pe |

**Task admission order in `execute(task)`:**

1. Running threads < `corePoolSize` → naya thread isi task ke saath (chahe doosre core threads idle hon).
2. Warna → `workQueue.offer(task)`.
3. Queue full aur threads < `maximumPoolSize` → naya non-core thread.
4. Warna → rejection handler.

Gotcha: unbounded queue → step 3 kabhi nahi aata → `maximumPoolSize` bekaar, pool core pe atka, queue OOM tak badhti hai.

```java
import java.util.concurrent.*;

class Pools {
    static ThreadPoolExecutor ioPool() {
        int cpus = Runtime.getRuntime().availableProcessors();     // respects container CPU limits
        return new ThreadPoolExecutor(
                cpus, cpus * 4,                                    // core, max
                60, TimeUnit.SECONDS,                              // idle non-core threads die after 60 s
                new ArrayBlockingQueue<>(1_000),                   // BOUNDED queue
                Thread.ofPlatform().name("io-", 0).factory(),      // io-0, io-1, ...
                new ThreadPoolExecutor.CallerRunsPolicy());        // back-pressure instead of OOM
    }
}
```

| Rejection policy | Behaviour | Use when |
|---|---|---|
| `AbortPolicy` (default) | Throws `RejectedExecutionException` | Fail fast, caller decides (retry / 503) |
| `CallerRunsPolicy` | Submitting thread khud task chalata hai (shut down ho toh drop) | Natural back-pressure: producer apne aap slow ho jaata hai |
| `DiscardPolicy` | Chupchaap drop | Sirf loss-tolerant kaam (sampling metrics) |
| `DiscardOldestPolicy` | Queue ka sabse purana task drop, naya retry | Sirf latest data matter karta hai (live price ticks) |

Custom handler bhi likh sakte ho: log + metric + fallback (DB / Kafka).

**Sizing rules of thumb**

- CPU-bound: threads ≈ `N_cpu` (ya +1). Zyada threads = sirf context switching.
- I/O-bound (Goetz): `threads = N_cpu × U_target × (1 + W/C)` (W = wait, C = compute). 8 cores, 90 ms wait, 10 ms compute, U = 1 → 80.
- Little's law: `busy threads = throughput × latency` → 200 req/s × 0.25 s = 50.
- Downstream limit jeet-ta hai: 10 DB connections hain toh 50 threads bas Hikari pe line lagayenge.
- Queue capacity = jitna wait acceptable (queue 1000, 500 tasks/s → ~2 s delay). Har workload ka alag pool (**bulkhead**); phir load test + metrics (active count, queue size, rejections) se tune.

**Lifecycle and errors**

- `execute()` mein exception → worker thread mar jaata hai (naya ban jaata hai), `UncaughtExceptionHandler` print karta hai. `submit()` mein exception `Future` mein band; `get()` nahi kiya toh **silently lost**.
- `shutdown()` = naye task band, queued wale poore honge. `shutdownNow()` = running threads interrupt, queued list return. Phir `awaitTermination()`. Java 19+: `ExecutorService` `AutoCloseable` hai, `close()` = shutdown + wait.
- Hooks: `beforeExecute` / `afterExecute` (MDC set / clear, timing), `terminated`.

## 5. Executors factory pitfalls

| Factory | Under the hood | Pitfall |
|---|---|---|
| `newFixedThreadPool(n)` | core = max = n, unbounded `LinkedBlockingQueue` | Overload mein queue anant tak badhti hai → latency explode, phir OOM |
| `newSingleThreadExecutor()` | 1 thread, unbounded `LinkedBlockingQueue` | Same; ek atka task baaki sab ko rok deta hai |
| `newCachedThreadPool()` | core 0, max `Integer.MAX_VALUE`, `SynchronousQueue`, 60 s keep-alive | Burst → hazaaron threads → `OutOfMemoryError: unable to create native thread` |
| `newScheduledThreadPool(n)` | `ScheduledThreadPoolExecutor`, unbounded delay queue | Kabhi n se zyada threads nahi (max ignore). `scheduleAtFixedRate` task ne throw kiya → aage ke runs chupchaap band; andar catch karo |
| `newWorkStealingPool()` | `ForkJoinPool`, parallelism = CPUs | Chhote CPU-bound tasks ke liye; blocking I/O se starve hota hai; order guarantee nahi |
| `newVirtualThreadPerTaskExecutor()` | Har task ka naya virtual thread, koi queue nahi | Unbounded concurrency → DB / downstream overload. `Semaphore` se limit karo |

- Production rule: `new ThreadPoolExecutor(...)` khud banao: bounded queue, named threads, soch samajh ke rejection policy.
- Spring ka `ThreadPoolTaskExecutor` bhi default `queueCapacity = Integer.MAX_VALUE` rakhta hai: same trap, capacity set karo.
- `ForkJoinPool.commonPool()` (parallelism = CPUs − 1) parallel streams **aur** bina executor wale `CompletableFuture` `*Async` methods share karte hain → isme blocking I/O mat karo.

## 6. CompletableFuture API cheat

| Need | Method | Note |
|---|---|---|
| Start async | `supplyAsync(sup, exec)`, `runAsync(r, exec)` | Bina `exec` → `ForkJoinPool.commonPool()` |
| Ready-made / manual | `completedFuture(v)`, `failedFuture(ex)` (9); `new CompletableFuture<>()` + `complete(v)` / `completeExceptionally(ex)` | Cache hit, tests, callback API bridge |
| Transform (map) | `thenApply(fn)`; `thenAccept(c)`, `thenRun(r)` | T → U; ya result consume |
| Compose (flatMap) | `thenCompose(fn)` | `fn` CF return karta hai; `CF<CF<U>>` se bachata hai |
| Combine | `thenCombine(other, (a, b) -> ...)`, `thenAcceptBoth`; either: `applyToEither`, `acceptEither` | Dono ke baad / jo pehle aaye |
| All / any of N | `allOf(cfs...)` → `CF<Void>`, `anyOf(cfs...)` → `CF<Object>` | `allOf` ke baad har CF ka `join()` (ab block nahi karega) |
| Recover | `exceptionally(ex -> fallback)`, `exceptionallyCompose` (12) | Sirf failure pe chalta hai |
| Both paths | `handle((v, ex) -> ...)` | Result badal sakta hai |
| Side effect | `whenComplete((v, ex) -> ...)` | Result / exception as-is aage jaata hai |
| Timeout (9) | `orTimeout(t, unit)` → `TimeoutException`; `completeOnTimeout(v, t, unit)` → default value | Peeche ka task chalta rehta hai (interrupt nahi hota) |
| Wait | `join()` → unchecked `CompletionException`; `get()` → checked `ExecutionException`; `get(t, unit)` | `cancel(true)` running task ko interrupt **nahi** karta |
| Delay | `CompletableFuture.delayedExecutor(t, unit, exec)` | Simple retry back-off |

Dependent stage mein `ex` aksar `CompletionException` hota hai → asli wajah `ex.getCause()` mein.

| Callback | Kis thread pe chalta hai |
|---|---|
| `thenApply` etc., previous stage abhi chal raha | Jo thread previous stage complete karta hai (uska pool worker) |
| `thenApply` etc., stage pehle se complete | Wahi thread jo `thenApply` call kar raha hai (e.g. request thread) |
| `thenApplyAsync(fn)` | `ForkJoinPool.commonPool()` |
| `thenApplyAsync(fn, exec)` | `exec` |
| `orTimeout` fire hone ke baad ke non-async callbacks | JDK ka internal timeout thread, tumhara executor nahi → heavy kaam ho toh `*Async(fn, exec)` |

```java
import java.util.List;
import java.util.concurrent.*;

class CfDemo {
    static String profile(ExecutorService io) {
        CompletableFuture<String> user = CompletableFuture.supplyAsync(() -> "user-42", io);
        CompletableFuture<Integer> score = CompletableFuture.supplyAsync(() -> 99, io);
        return user.thenCombine(score, (u, s) -> u + ":" + s)                  // both done → merge
                .thenCompose(x -> CompletableFuture.supplyAsync(x::toUpperCase, io)) // async flatMap
                .orTimeout(2, TimeUnit.SECONDS)                                // TimeoutException after 2 s
                .exceptionally(ex -> "fallback")                               // recover from any failure
                .join();
    }

    static CompletableFuture<List<String>> all(List<CompletableFuture<String>> cfs) {
        return CompletableFuture.allOf(cfs.toArray(new CompletableFuture<?>[0]))
                .thenApply(v -> cfs.stream().map(CompletableFuture::join).toList());
    }
}
```

## 7. Synchronizers comparison

| | `CountDownLatch` | `CyclicBarrier` | `Semaphore` | `Phaser` |
|---|---|---|---|---|
| Idea | Count 0 hone tak wait | N threads ek doosre ka wait | N permits | Reusable multi-phase barrier |
| Who waits | `await()` wale; doosre `countDown()` karte hain | Parties khud (`await()`) | `acquire()` callers | Parties (`arriveAndAwaitAdvance()`) |
| Reusable | ✗ one-shot | ✓ har trip ke baad auto-reset | ✓ | ✓ phase 0, 1, 2... |
| Parties | Fixed count | Fixed | Koi bhi thread `release()` kar sakta hai (owner nahi) | Dynamic: `register()` / `arriveAndDeregister()` |
| Extra | `await(t, unit)` | Barrier action (last arriving thread chalata hai); ek toota → sabko `BrokenBarrierException` | Fair mode, `tryAcquire(t, unit)` | `onAdvance()` override karke terminate |
| Use | Main waits for N services to start; load test ka start gate | Parallel simulation steps, chunked computation | Concurrent DB / API calls limit karna, resource pool | Rounds mein workers ka count badalta ho |

`Semaphore(1)` mutex jaisa dikhta hai par **owner nahi** hota aur reentrant nahi. `Exchanger` = do threads ek point pe objects swap karte hain (rare).

## 8. Concurrent collections

| Class | How it works | Blocking | Bounded | Iterator | Use when |
|---|---|---|---|---|---|
| `ConcurrentHashMap` | CAS for empty bin, `synchronized` on bin head; lock-free reads | ✗ | ✗ | Weakly consistent | Shared map / cache. Atomic `compute`, `merge`, `computeIfAbsent`. No null keys / values |
| `CopyOnWriteArrayList` | Har write pe poora array copy | ✗ | ✗ | Snapshot (no CME, naye changes nahi dikhte) | Read-mostly: listeners, config lists |
| `ConcurrentLinkedQueue` / `Deque` | Lock-free linked nodes (CAS) | ✗ | ✗ | Weakly consistent | Non-blocking multi-producer / consumer queue. `size()` O(n) |
| `ArrayBlockingQueue` | Array + one lock, optional fairness | ✓ | ✓ fixed | Weakly consistent | Bounded producer-consumer, back-pressure |
| `LinkedBlockingQueue` | Linked nodes, alag put / take locks | ✓ | Optional (default `Integer.MAX_VALUE`) | Weakly consistent | Higher-throughput producer-consumer. Capacity hamesha do |
| `PriorityBlockingQueue` | Heap + lock | `take` blocks, `put` never | ✗ | Not sorted | Priority job queue |
| `DelayQueue` | Heap of `Delayed` | ✓ | ✗ | — | Delayed retries, expiry |
| `SynchronousQueue` | Zero capacity, direct hand-off | ✓ | 0 | Always empty | Hand-off (cached thread pool) |
| `LinkedTransferQueue` | Linked; `transfer()` consumer milne tak rukta hai | ✓ | ✗ | Weakly consistent | Producer ko pata hona chahiye ki consumer ne le liya |
| `ConcurrentSkipListMap` / `Set` | Lock-free skip list, sorted, O(log n) | ✗ | ✗ | Weakly consistent, sorted | Concurrent sorted / navigable map: leaderboard, time-indexed events |

| BlockingQueue | Throws | Special value | Blocks | Times out |
|---|---|---|---|---|
| Insert | `add(e)` | `offer(e)` → false | `put(e)` | `offer(e, t, unit)` |
| Remove | `remove()` | `poll()` → null | `take()` | `poll(t, unit)` |

Kisi bhi `BlockingQueue` mein null allowed nahi. `Collections.synchronizedMap`, `Hashtable`, `Vector` = ek global lock, legacy.

## 9. Virtual threads: do's and don'ts

Facts: JVM-managed, stack heap pe (grow / shrink hota hai), carrier platform threads pe mount hote hain (`ForkJoinPool`, default parallelism = CPU count). Blocking call pe unmount → carrier free.

| Do | Don't |
|---|---|
| I/O-bound, high-concurrency, thread-per-request code (simple blocking style, readable stack traces) | CPU-bound kaam se speed-up expect karna: scheduler time-slice nahi karta, lamba CPU loop carrier pakde rakhta hai |
| Har task ka naya thread: `Executors.newVirtualThreadPerTaskExecutor()` (try-with-resources), `Thread.ofVirtual().name("vt-", 0).start(r)`, `Thread.startVirtualThread(r)` | **Pool karna**: virtual threads sasti hain; pool = poora fayda khatam |
| Scarce resource (DB, rate-limited API) ko `Semaphore` se limit karo | Concurrency limit ke liye thread count pe bharosa (wo ab unlimited hai) |
| Java 24+: `synchronized` theek hai (JEP 491): andar block hone pe unmount, `Object.wait()` bhi unmount | Purani advice follow karke saara `synchronized` → `ReentrantLock` blindly badalna (ab zaroori nahi) |
| Context ke liye `ScopedValue` | Bhaari objects `ThreadLocal` mein cache karna (million threads × har ek ki copy) |
| Pinning debug: JFR event `jdk.VirtualThreadPinned` | `-Djdk.tracePinnedThreads` (Java 24 mein remove ho gaya) |
| Spring Boot: `spring.threads.virtual.enabled=true` | `setDaemon(false)` / priority set karna: virtual threads hamesha daemon, priority fixed `NORM_PRIORITY` |

Java 24 / 25 mein bhi pinning bachi hai: **native code** (JNI / foreign function call ke andar block) aur **class initializer / class loading** mein block hona. Rare hai, par JFR se monitor karo.

```java
import java.util.List;
import java.util.concurrent.*;

class VtDemo {
    static final Semaphore DB_PERMITS = new Semaphore(20);      // max 20 concurrent DB calls
    static final ScopedValue<String> REQUEST_ID = ScopedValue.newInstance();

    static void fetchAll(List<Integer> ids) {
        try (ExecutorService ex = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int id : ids) {
                ex.submit(() -> {
                    DB_PERMITS.acquire();
                    try { return query(id); } finally { DB_PERMITS.release(); }
                });
            }
        }                                                       // close() waits for every task
    }

    static void handle(String reqId) {
        ScopedValue.where(REQUEST_ID, reqId).run(() -> log("start"));  // bound only inside run()
    }

    static String query(int id) { return "row-" + id; }
    static void log(String msg) { System.out.println(REQUEST_ID.get() + " " + msg); }
}
```

## 10. Deadlock / livelock / starvation checklist

| Problem | Symptom | Cause | Fix |
|---|---|---|---|
| Deadlock | Threads hamesha ke liye atke, CPU ~0, dump mein `Found one Java-level deadlock` | Chaaron Coffman conditions: mutual exclusion, hold-and-wait, no preemption, **circular wait** | Global lock order (e.g. id se), `tryLock(t, unit)` + back-off, ek coarse lock, lock pakad ke alien code / callback mat bulao |
| Thread-starvation deadlock | Pool ke saare threads apne hi subtasks ka wait kar rahe | Task usi bounded pool mein subtask submit karke `get()` karta hai | Alag pools, blocking `get()` ki jagah CF composition, ya `ForkJoinPool` |
| Livelock | CPU busy, progress zero | Threads ek doosre ko dekh ke baar baar retry / back off karte hain, same rhythm mein | Randomized back-off (jitter) |
| Starvation | Kisi thread ko lock / CPU kabhi nahi milta | Unfair locks, lambe critical sections, greedy readers | Fair lock (`new ReentrantLock(true)`), chhote critical sections, bounded queues |
| Lost / spurious wakeup | Thread hamesha wait karta hai ya galat time jaagta hai | `if` instead of `while`, `wait` se pehle `notify`, `notify()` ne galat waiter jagaya | `while (!cond) wait()`, `notifyAll()`, condition flag lock ke andar |

```java
class Account {
    final long id;
    long balance;
    Account(long id, long balance) { this.id = id; this.balance = balance; }

    static void transfer(Account from, Account to, long amount) {
        Account first = from.id < to.id ? from : to;            // global order by id → no circular wait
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

Code se detect: `ManagementFactory.getThreadMXBean().findDeadlockedThreads()` (monitors + `j.u.c` locks dono).

## 11. Thread dump commands

```bash
jps -l                                    # JVM PIDs (or plain `jcmd`)
jcmd <pid> Thread.print -l                # dump + java.util.concurrent lock info
jstack -l <pid>                           # same thing, older tool
kill -3 <pid>                             # SIGQUIT: dump goes to the JVM's own stdout
jcmd <pid> Thread.dump_to_file -format=json /tmp/threads.json   # Java 21+: includes virtual threads
jcmd <pid> JFR.start duration=60s filename=/tmp/rec.jfr          # pinning + lock contention events
top -H -p <pid>                           # Linux: hottest thread id → match with nid in the dump
```

| Dump line | Matlab |
|---|---|
| `BLOCKED (on object monitor)` + `- waiting to lock <0x..>` | `synchronized` lock chahiye |
| `- locked <0x..>` | Ye monitor is thread ke paas hai |
| `WAITING (parking)` + `- parking to wait for <0x..> (a ...ReentrantLock$NonfairSync)` | `j.u.c` lock / condition / queue ka wait |
| `WAITING (on object monitor)` | `wait()` ya `join()` ke andar |
| `TIMED_WAITING (sleeping)` | `Thread.sleep` |
| `Found one Java-level deadlock:` | JVM ne cycle pakad li (end mein print hota hai) |

`Thread.print` / `jstack` virtual threads nahi dikhate; unke liye `Thread.dump_to_file`. Hang debug: 5-10 s ke gap pe **3 dumps** lo, jo thread teeno mein same frame pe hai wahi culprit.

## 12. Rapid-fire interview Q&As

**Q1. `synchronized` vs `ReentrantLock`?**
Dono mutual exclusion, visibility aur reentrancy dete hain. `ReentrantLock` extra: `tryLock`, timeout, `lockInterruptibly`, fairness, multiple `Condition`s; par `unlock()` khud `finally` mein. Java 24+ mein pinning ka farq bhi gaya → default `synchronized`, features chahiye tab `ReentrantLock`.

**Q2. `volatile` kab kaafi hai?**
Jab variable ka simple read / write hai aur nayi value purani pe depend nahi karti (stop flag, single writer). `count++` read-modify-write hai → `AtomicInteger` ya lock. Do variables ka invariant ho → lock.

**Q3. `sleep()` vs `wait()`?**
`sleep` `Thread` ka static method, lock nahi chhodta, time pe jaagta hai. `wait` `Object` ka method, sirf `synchronized` ke andar, monitor release karta hai, `notify` / timeout / interrupt pe jaagta hai aur monitor dobara leta hai. Hamesha `while` loop mein.

**Q4. `execute()` vs `submit()`?**
`execute(Runnable)` void deta hai; exception worker thread ko maarti hai aur `UncaughtExceptionHandler` tak jaati hai. `submit()` `Future` deta hai; exception usme band rehti hai, `get()` nahi kiya toh chupchaap gayab. Classic production bug.

**Q5. Thread pool size kaise decide karoge?**
CPU-bound ≈ cores; I/O-bound ≈ cores × (1 + wait / compute); Little's law se cross-check; downstream (DB pool) ki limit; bounded queue + rejection policy; phir load test se tune.

**Q6. Double-checked locking mein `volatile` kyun?**
`instance = new X()` = allocate → construct → assign, aur ye reorder ho sakta hai. Doosra thread non-null par half-constructed object dekh sakta hai. `volatile` write-read happens-before deta hai aur reorder rokta hai. Simpler: holder-class idiom ya `enum` singleton.

**Q7. `CountDownLatch` vs `CyclicBarrier`?**
Latch one-shot hai: events count down karte hain, waiters alag log hain. Barrier reusable hai: N parties ek doosre ka wait karti hain, optional barrier action ke saath; ek party tooti toh sab `BrokenBarrierException`.

**Q8. `thenApply` vs `thenCompose`? Callback kis thread pe chalega?**
`thenApply` = map (T → U), `thenCompose` = flatMap (T → `CompletableFuture<U>`), warna `CF<CF<U>>` milta hai. Non-async callback ya toh completing thread pe ya caller thread pe chalta hai; control chahiye toh `thenApplyAsync(fn, executor)`.

**Q9. Virtual threads kab use karoge, kab nahi?**
Hazaaron concurrent I/O-bound tasks (HTTP, DB, request handling) ke liye haan. CPU-bound kaam ya DB pool bottleneck ho toh fayda nahi. Pool mat karo, `Semaphore` se limit karo; Java 24+ mein `synchronized` safe, sirf native code / class init pin karte hain.

**Q10. Production mein app hang hai, kya karoge?**
`jcmd <pid> Thread.print -l` se 3 dumps, 5-10 s ke gap pe. Dekho: `Found one Java-level deadlock`, bahut threads same `<addr>` pe BLOCKED / parking, request threads `HikariPool.getConnection` pe atke. Fix: lock ordering, har jagah timeouts (locks, HTTP, DB), bounded pools, pool metrics pe alerting.
