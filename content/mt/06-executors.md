# Executors & ThreadPoolExecutor

[Chapter 1](#/topic/mt-01) mein `Callable` + `Future` ka preview dekha tha. Ab poori kahani. Kaam pe tum `Executors.newFixedThreadPool(10)` likhte ho ya `@Async` laga dete ho, par interview poochta hai: "`submit` aur `execute` mein exception ka kya farak hai?", "core 10, max 50, `LinkedBlockingQueue`: load pe kitne threads?", "`Executors.newFixedThreadPool` production mein kyun mana hai?". Aage: `Executor` family, `Future`, `ThreadPoolExecutor` ka task admission algorithm, queues, rejection policies, factories ke risks, sizing, shutdown, scheduling, Spring ka `@Async`, monitoring, aur 8 traps.

## Har task ke liye naya thread kyun nahi

Har request pe `new Thread(task).start()` ke teen problem:

1. **Creation ka kharcha.** Platform thread = OS thread: kernel call, ek stack (64-bit Linux pe default 1 MB reserve, `-Xss` se badalta hai), JVM ki bookkeeping. Mere M3 Pro pe ek rough loop mein khaali thread ka create + start + join ~50–70 µs laga; pehle se chal rahe pool thread ko khaali task dena aur `get()` karna ~5–13 µs.
2. **Koi upper limit nahi.** Spike pe 10,000 requests = 10,000 threads, phir `OutOfMemoryError: unable to create native thread`. Overload pe system ko *slow* hona chahiye, *crash* nahi.
3. **Koi structure nahi.** Result, exception, shutdown, monitoring: sab khud likhna padega.

**Thread pool** teeno solve karta hai: kuch worker threads bane rehte hain, tasks ek **queue** mein aate hain, aur workers loop mein queue se task uthate hain. Ye [chapter 2](#/topic/mt-02) wala producer-consumer hi hai. Threads reuse hote hain, ginti bounded hai, queue burst absorb karti hai.

```mermaid
flowchart LR
    C1["Request thread 1"] -->|submit| Q[("Work queue")]
    C2["Request thread 2"] -->|submit| Q
    C3["Scheduler"] -->|submit| Q
    Q --> W1["worker-1"]
    Q --> W2["worker-2"]
    Q --> W3["worker-3"]
```

## Framework ki seedhi: `Executor` → `ExecutorService` → `ScheduledExecutorService`

`java.util.concurrent` (Java 5) ka core idea: **task submit karna** ek cheez hai, aur **task kab, kis thread pe, kaise chalega** (execution policy) doosri. Business code sirf `executor.submit(task)` bolta hai; pool size, queue, thread type configuration ka sawaal hai.

```mermaid
classDiagram
    class Executor {
        <<interface>>
        +execute(Runnable)
    }
    class ExecutorService {
        <<interface>>
        +submit(Callable) Future
        +invokeAll(tasks) List
        +invokeAny(tasks) T
        +shutdown()
        +shutdownNow() List
        +awaitTermination(timeout, unit) boolean
        +close()
    }
    class ScheduledExecutorService {
        <<interface>>
        +schedule(task, delay, unit)
        +scheduleAtFixedRate(task, initialDelay, period, unit)
        +scheduleWithFixedDelay(task, initialDelay, delay, unit)
    }
    Executor <|-- ExecutorService
    ExecutorService <|-- ScheduledExecutorService
    ExecutorService <|.. ThreadPoolExecutor
    ThreadPoolExecutor <|-- ScheduledThreadPoolExecutor
    ScheduledExecutorService <|.. ScheduledThreadPoolExecutor
    ExecutorService <|.. ForkJoinPool
```

`Executor` sirf fire-and-forget `execute(Runnable)` hai. `ExecutorService` usme `submit` (result/exception ke liye `Future`), `invokeAll`/`invokeAny` aur lifecycle (`shutdown`, `shutdownNow`, `awaitTermination`, Java 19 se `close()`) jodta hai. `ScheduledExecutorService` delay aur periodic execution. Implementations: `ThreadPoolExecutor` (is chapter ka hero), `ScheduledThreadPoolExecutor`, `ForkJoinPool` ([chapter 7](#/topic/mt-07)), aur Java 21 ka thread-per-task executor. Kal pool ko virtual threads se badlo, business code ki ek line nahi badalti.

## `Callable`, `Future`, aur `submit` vs `execute`

### `Future`: result ki receipt

`Callable<V>` ka `V call() throws Exception` value return kar sakta hai aur checked exception phenk sakta hai. `submit(callable)` turant ek `Future<V>` deta hai: result baad mein lene ki receipt.

| Method | Kya karta hai |
|---|---|
| `get()` | Result aane tak block. Task ne exception phenka toh `ExecutionException` (asli exception `getCause()` mein); cancel hua toh `CancellationException` |
| `get(timeout, unit)` | Utna hi wait, phir `TimeoutException`. Task chalta rehta hai; timeout sirf **tumhara** intezaar rokta hai |
| `isDone()` | Khatam hua? Normal result, exception ya cancel: teeno mein `true` |
| `cancel(mayInterruptIfRunning)` | Task rokne ki koshish (neeche detail) |
| `isCancelled()` | Complete hone se pehle cancel hua? |
| `state()`, `resultNow()`, `exceptionNow()` | Java 19+: `RUNNING` / `SUCCESS` / `FAILED` / `CANCELLED`, aur bina checked exceptions ke result ya exception (galat state mein `IllegalStateException`) |

Ek product page: price service tez hai, stock service slow. Price ka intezaar karo, stock pe 300 ms ke baad haar maan lo:

```java
import java.util.concurrent.*;

public class FutureBasics {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> priceCall = () -> {          // fast dependency
                Thread.sleep(100);
                return 499;
            };
            Callable<Integer> stockCall = () -> {          // slow dependency
                try {
                    Thread.sleep(5_000);
                    return 12;
                } catch (InterruptedException e) {
                    System.out.println("stock task: interrupted, stopping early");
                    throw e;
                }
            };

            Future<Integer> price = pool.submit(priceCall);
            Future<Integer> stock = pool.submit(stockCall);
            System.out.println("submitted, price done yet? " + price.isDone());

            System.out.println("price = " + price.get(1, TimeUnit.SECONDS));   // waits at most 1s
            try {
                stock.get(300, TimeUnit.MILLISECONDS);                         // too slow: give up
            } catch (TimeoutException e) {
                boolean cancelled = stock.cancel(true);                        // true = interrupt the running task
                System.out.println("stock timed out, cancel() returned " + cancelled);
            }
            Thread.sleep(50);                                                  // let the stock task print its line
            System.out.println("stock: isDone=" + stock.isDone() + ", isCancelled=" + stock.isCancelled()
                    + ", state=" + stock.state());
            System.out.println("price: state=" + price.state() + ", resultNow=" + price.resultNow());
            try {
                stock.get();
            } catch (CancellationException e) {
                System.out.println("stock.get() -> CancellationException");
            }
        } finally {
            pool.shutdown();
        }
    }
}
```

Sample output (beech ki do lines kabhi-kabhi aage-peeche aati hain):

```text
submitted, price done yet? false
price = 499
stock task: interrupted, stopping early
stock timed out, cancel() returned true
stock: isDone=true, isCancelled=true, state=CANCELLED
price: state=SUCCESS, resultNow=499
stock.get() -> CancellationException
```

`submit` turant return karta hai; blocking `get` pe hoti hai. Bina timeout ka `get()` production mein khatarnak hai: downstream atka toh tumhara thread bhi hamesha ke liye atka (Trap 5). Har `get` pe timeout do, aur timeout pe `cancel(true)`. Bonus: task ke saare writes `get()` ke baad dikhte hain (happens-before, [chapter 3](#/topic/mt-03)).

### `cancel(mayInterruptIfRunning)`

- Task abhi queue mein hai (shuru nahi hua): dono variants use kabhi chalne nahi dete.
- Task chal raha hai: `cancel(false)` use chalne deta hai, bas `Future` cancelled mark hota hai aur result fenk diya jaata hai. `cancel(true)` us worker thread ko `interrupt()` bhejta hai.
- Task pehle hi complete: `cancel` `false` return karta hai, kuch nahi badalta.

Successful cancel ke baad `isCancelled()` aur `isDone()` dono `true`, aur `get()` `CancellationException` deta hai. Par interrupt sirf ek **request** hai ([chapter 1](#/topic/mt-01)): `sleep`, `wait`, `BlockingQueue.take` jaise calls `InterruptedException` phenkte hain, ya task khud `isInterrupted()` check kare. Jo task interrupt ko nigal le, woh `cancel(true)` ke baad bhi chalta rahega, jabki `Future` "cancelled" bolega (Trap 6).

### `execute` vs `submit`: exception kahan jaata hai

Executors ka sabse popular interview sawaal. Ek worker wala pool, pehle `execute` se failing task, phir `submit` se:

```java
import java.util.concurrent.*;

public class ExecuteVsSubmit {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(1);     // one worker, to watch it get replaced

        // 1. execute(): the exception escapes the worker -> uncaught handler -> stack trace on stderr
        pool.execute(() -> {
            System.out.println("execute task on " + Thread.currentThread().getName());
            throw new IllegalStateException("payment sync failed");
        });
        Thread.sleep(200);

        // 2. submit(): the exception is captured inside the Future; nothing is printed anywhere
        Future<?> f = pool.submit(() -> {
            System.out.println("submit task on " + Thread.currentThread().getName());
            throw new IllegalStateException("invoice sync failed");
        });
        Thread.sleep(200);
        System.out.println("after submit: isDone=" + f.isDone() + ", state=" + f.state());

        // 3. Only get() reveals it, wrapped in ExecutionException
        try {
            f.get();
        } catch (ExecutionException e) {
            System.out.println("get() threw ExecutionException, cause = " + e.getCause());
        }
        pool.shutdown();
    }
}
```

Output (JDK 25; stack trace ki line numbers build ke hisaab se badal sakti hain):

```text
execute task on pool-1-thread-1
Exception in thread "pool-1-thread-1" java.lang.IllegalStateException: payment sync failed
	at ExecuteVsSubmit.lambda$main$0(ExecuteVsSubmit.java:10)
	at java.base/java.util.concurrent.ThreadPoolExecutor.runWorker(ThreadPoolExecutor.java:1090)
	at java.base/java.util.concurrent.ThreadPoolExecutor$Worker.run(ThreadPoolExecutor.java:614)
	at java.base/java.lang.Thread.run(Thread.java:1474)
submit task on pool-1-thread-2
after submit: isDone=true, state=FAILED
get() threw ExecutionException, cause = java.lang.IllegalStateException: invoice sync failed
```

- **`execute`**: exception `runWorker` se bahar nikla, worker thread **mar gaya**, aur uncaught exception handler (default: stderr) ne stack trace chhaapa. Pool ne naya worker banaya, isliye doosra task `pool-1-thread-2` pe chala. Har failure = ek naya thread.
- **`submit`**: task `FutureTask` mein lipta, jiska `run()` har exception pakad ke `Future` mein rakh leta hai. Worker zinda, log khaali. Exception sirf `get()` pe `ExecutionException` ban ke dikhta hai; kisi ne `get()` nahi kiya toh **chupchaap gayab** (Trap 1).

| | `execute(Runnable)` | `submit(Runnable / Callable)` |
|---|---|---|
| Kahan declared | `Executor` | `ExecutorService` |
| Return | `void` | `Future<?>` / `Future<T>` |
| Exception | Thread ke uncaught handler tak (default: stderr) | `Future` mein qaid; `get()` pe `ExecutionException` |
| Worker thread | Marta hai, pool naya banata hai | Zinda rehta hai |
| `afterExecute(r, t)` mein `t` | Woh exception | `null` (exception `Future` ke andar hai) |

`submit` ke exceptions na khoyein, iske teen tareeke:

1. Har `Future` pe `get()` (timeout ke saath), ya `CompletableFuture` chain mein `exceptionally`/`handle` ([chapter 8](#/topic/mt-08)).
2. Task ke andar top-level `try/catch` + log.
3. Pool level pe `ThreadPoolExecutor.afterExecute` override karo. Ye pattern JDK ke `afterExecute` javadoc mein hi diya hai:

```java
import java.util.concurrent.*;

public class LoggingPool {
    // Surfaces failures from BOTH paths: execute() (t != null) and submit() (hidden inside the Future)
    static class LoggingThreadPoolExecutor extends ThreadPoolExecutor {
        LoggingThreadPoolExecutor(int threads) {
            super(threads, threads, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(1_000));
        }

        @Override
        protected void afterExecute(Runnable r, Throwable t) {
            super.afterExecute(r, t);
            if (t == null && r instanceof Future<?> f && f.isDone()) {
                try {
                    f.get();                                   // already done: does not block
                } catch (ExecutionException e) {
                    t = e.getCause();
                } catch (CancellationException e) {
                    // cancelled on purpose: not an error
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            if (t != null) {
                System.out.println("[task failed] " + t);    // real code: log.error(...) + a metric
            }
        }
    }

    public static void main(String[] args) throws Exception {
        try (ExecutorService pool = new LoggingThreadPoolExecutor(2)) {
            pool.submit(() -> { throw new IllegalArgumentException("bad coupon code"); });   // nobody calls get()
            pool.submit(() -> System.out.println("other task ok"));
        }
    }
}
```

Sample output (do lines ka order badal sakta hai):

```text
[task failed] java.lang.IllegalArgumentException: bad coupon code
other task ok
```

`afterExecute` usi worker thread pe task ke turant baad chalta hai; jodidar hook `beforeExecute(thread, task)` MDC set karne ya queue wait time naapne ke kaam aata hai.

### `invokeAll` aur `invokeAny`

- **`invokeAll(tasks)`**: **sab** khatam hone tak block; futures input order mein, har ek `isDone()`. Use: ek page ke liye profile, orders, coupons parallel mein.
- **`invokeAny(tasks)`**: pehla **successful** result, baaki cancel. Failures ignore; sab fail hon toh `ExecutionException`. Use: same data teen replicas se, jo pehle aaye.

```java
import java.util.*;
import java.util.concurrent.*;

public class InvokeAllAny {
    static Callable<String> call(String name, long millis, boolean fail) {
        return () -> {
            try {
                Thread.sleep(millis);
            } catch (InterruptedException e) {
                System.out.println("  " + name + " cancelled (interrupted)");
                throw e;
            }
            if (fail) throw new IllegalStateException(name + " is down");
            return name + " in " + millis + "ms";
        };
    }

    public static void main(String[] args) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            // invokeAll: waits for ALL, futures come back in the same order as the tasks
            List<Future<String>> all = pool.invokeAll(List.of(
                    call("profile", 300, false),
                    call("orders", 100, false),
                    call("coupons", 200, true)));
            for (Future<String> f : all) {
                System.out.println("invokeAll -> " + f.state()
                        + (f.state() == Future.State.SUCCESS ? " " + f.resultNow() : " " + f.exceptionNow().getMessage()));
            }

            // invokeAny: first SUCCESSFUL result wins, the rest are cancelled
            String fastest = pool.invokeAny(List.of(
                    call("replica-a", 400, false),
                    call("replica-b", 50, true),        // fastest, but fails: ignored
                    call("replica-c", 150, false)));
            System.out.println("invokeAny -> " + fastest);
        }
    }
}
```

Sample output (aakhri do lines ka order badal sakta hai):

```text
invokeAll -> SUCCESS profile in 300ms
invokeAll -> SUCCESS orders in 100ms
invokeAll -> FAILED coupons is down
invokeAny -> replica-c in 150ms
  replica-a cancelled (interrupted)
```

`coupons` fail hua par `invokeAll` ne exception nahi phenka; failure us future ke andar hai. `invokeAny` mein sabse tez `replica-b` fail hua, toh `replica-c` jeeta aur `replica-a` interrupt karke cancel hua. Production mein dono ke timeout wale overloads lo.

## `ThreadPoolExecutor` andar se

`Executors` ke fixed, single aur cached pools asal mein `ThreadPoolExecutor` (TPE) ke presets hain, aur `ScheduledThreadPoolExecutor` usi ka subclass. Interview mein yahi class kholi jaati hai.

### Constructor ke parameters

Sabse bada constructor 7 arguments leta hai:

| Parameter | Matlab |
|---|---|
| `corePoolSize` | "Permanent staff". Pool mein isse kam threads hon toh har naye task pe **naya thread** banta hai, chahe purane idle baithe hon |
| `maximumPoolSize` | Threads ki upper limit. Core se upar ke threads **sirf tab** bante hain jab queue full ho |
| `keepAliveTime` + `unit` | Core se upar wale threads itni der idle rahein toh band. `allowCoreThreadTimeOut(true)` ho toh core threads pe bhi lagu |
| `workQueue` | Core threads busy hon toh tasks yahan wait karte hain. Iska type poora behaviour badal deta hai |
| `threadFactory` | Threads kaise bante hain: naam, daemon flag, uncaught handler. Default: `pool-N-thread-M`, non-daemon |
| `handler` | Pool saturated (max threads busy + queue full) ya shut down ho toh naye task ka kya. Default `AbortPolicy` |

Galat combination pe constructor hi `IllegalArgumentException` deta hai: `corePoolSize < 0`, `maximumPoolSize <= 0`, `maximumPoolSize < corePoolSize`, ya `keepAliveTime < 0`.

### Task admission order: core → queue → extra threads → reject

JDK source mein `execute()` ke comments isse "3 steps" kehte hain:

1. Pool mein threads `corePoolSize` se kam? **Naya thread** banao, task uska pehla task. Done.
2. Warna task ko **queue mein daalo** (`workQueue.offer`). Jagah mili toh done.
3. Queue full? Threads `maximumPoolSize` se kam hon toh **extra thread** banao jo isi task se shuru kare.
4. Woh bhi nahi ho sakta? **Reject**: task `RejectedExecutionHandler` ko.

```mermaid
flowchart TD
    S["execute(task)"] --> A{"threads, corePoolSize se kam?"}
    A -->|haan| N1["naya core thread: task turant chalega"]
    A -->|nahi| B{"queue.offer(task) mein jagah mili?"}
    B -->|haan| Q["task queue mein wait karega"]
    B -->|"nahi: queue full"| C{"threads, maximumPoolSize se kam?"}
    C -->|haan| N2["naya extra thread: task turant chalega"]
    C -->|nahi| R["reject: RejectedExecutionHandler"]
```

Ye order intuition ke ulta hai. Zyaatar log sochte hain "pehle max tak threads, phir queue". TPE pehle queue bharta hai; extra threads aakhri option hain. (Step 2 ke baad ek re-check bhi hota hai: is beech pool shut down ho gaya toh task nikaal ke reject, aur pool mein zero threads hon toh ek thread start. Ye detail Trap 3 mein kaam aayegi.)

Chala ke dekho: core 2, max 4, queue mein 2 ki jagah, aur 7 lambe tasks:

```java
import java.util.concurrent.*;

public class AdmissionOrder {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 4,                                   // core = 2, max = 4
                30, TimeUnit.SECONDS,                   // extra (non-core) threads die after 30s idle
                new ArrayBlockingQueue<>(2));           // bounded queue: room for 2 tasks

        for (int i = 1; i <= 7; i++) {
            int id = i;
            try {
                pool.execute(() -> {
                    System.out.println("  task-" + id + " started on " + Thread.currentThread().getName());
                    try { Thread.sleep(500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                });
                Thread.sleep(20);                       // let the log line above print in order
                System.out.println("after task-" + id + ": threads=" + pool.getPoolSize()
                        + ", queued=" + pool.getQueue().size());
            } catch (RejectedExecutionException e) {
                System.out.println("task-" + id + " REJECTED (AbortPolicy threw RejectedExecutionException)");
            }
        }
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("largest pool size = " + pool.getLargestPoolSize()
                + ", completed = " + pool.getCompletedTaskCount());
    }
}
```

Sample output (task-3/4 kaunsa thread uthata hai, ye badal sakta hai):

```text
  task-1 started on pool-1-thread-1
after task-1: threads=1, queued=0
  task-2 started on pool-1-thread-2
after task-2: threads=2, queued=0
after task-3: threads=2, queued=1
after task-4: threads=2, queued=2
  task-5 started on pool-1-thread-3
after task-5: threads=3, queued=2
  task-6 started on pool-1-thread-4
after task-6: threads=4, queued=2
task-7 REJECTED (AbortPolicy threw RejectedExecutionException)
  task-3 started on pool-1-thread-1
  task-4 started on pool-1-thread-2
largest pool size = 4, completed = 6
```

- **task-1, 2**: core threads bane. **task-3, 4**: queue mein; threads 2 hi rahe, jabki max 4 hai.
- **task-5, 6**: queue full thi, toh extra threads bane aur ye **turant** chal gaye, jabki task-3/4 pehle aaye the. **Baad wale task ne line tod di**: TPE se strict FIFO ki ummeed mat rakhna.
- **task-7**: 4 threads busy + queue full = reject. `RejectedExecutionException` `execute()` ke caller (yahan `main`) ko mila.

### Unbounded queue: `maximumPoolSize` kabhi kaam nahi aata

Step 3 tabhi aata hai jab queue **full** ho. Bina capacity ka `LinkedBlockingQueue` asal mein `Integer.MAX_VALUE` capacity ka hai, yaani practically kabhi full nahi hota:

```java
import java.util.concurrent.*;

public class UnboundedQueue {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 50,                                  // "up to 50 threads under load"... or so we think
                60, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());           // no capacity given = Integer.MAX_VALUE

        for (int i = 0; i < 1_000; i++) {
            pool.execute(() -> {
                try { Thread.sleep(100); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            });
        }
        System.out.println("threads = " + pool.getPoolSize() + ", queued = " + pool.getQueue().size()
                + ", maxPoolSize = " + pool.getMaximumPoolSize());
        pool.shutdownNow();                             // demo only: drop the backlog
        pool.awaitTermination(1, TimeUnit.SECONDS);
        System.out.println("largest pool size ever = " + pool.getLargestPoolSize());
    }
}
```

Output:

```text
threads = 2, queued = 998, maxPoolSize = 50
largest pool size ever = 2
```

1000 tasks, max 50, phir bhi sirf **2 threads** aur 998 tasks queue mein. `max=50` dead config hai. Load badhta hai toh threads nahi, **queue** badhti hai: latency badhti hai, heap bharta hai, aakhir mein `OutOfMemoryError`. Bilkul yahi `Executors.newFixedThreadPool` aur Spring Boot ke default `@Async` executor ke saath hota hai.

"Pehle threads badhao, phir queue" chahiye toh standard trick: `corePoolSize = maximumPoolSize`, `allowCoreThreadTimeOut(true)` (idle threads phir bhi shrink honge), aur bounded queue.

### Core threads ki zindagi

- Core threads lazily bante hain; warm-up ke liye `prestartAllCoreThreads()`. Core size tak har naya task **naya thread** banata hai, chahe pehle wale idle hon.
- Core se upar wale threads `keepAliveTime` idle rahein toh khatam. Core threads sirf tab marte hain jab `allowCoreThreadTimeOut(true)` ho (iske liye keepAlive > 0 chahiye).
- `setCorePoolSize` / `setMaximumPoolSize` runtime pe bhi chalte hain. Core ko max se bada karoge toh `IllegalArgumentException`, toh pehle max badhao.
- Idle worker `workQueue.take()` pe soya rehta hai. Thread dump mein `WAITING (parking)` ke neeche `LinkedBlockingQueue.take` aur `ThreadPoolExecutor.getTask` dikhe toh woh **idle worker** hai, atka hua nahi.

## Queue ka chunaav

| Queue | Capacity | Behaviour | Kab |
|---|---|---|---|
| `LinkedBlockingQueue()` | Unbounded (`Integer.MAX_VALUE`) | Extra threads kabhi nahi; backlog OOM tak | Sirf jab tasks khud bounded hon (fixed batch) |
| `LinkedBlockingQueue(n)` | Bounded | Linked nodes, put/take ke alag locks | General-purpose bounded queue |
| `ArrayBlockingQueue(n)` | Bounded | Fixed array, ek lock, optional fairness | Bounded, memory pehle se fixed |
| `SynchronousQueue` | Zero | `offer` tabhi successful jab koi idle worker usi waqt le; warna seedha step 3 | Direct hand-off (`newCachedThreadPool`) |
| `PriorityBlockingQueue` | Unbounded | Priority order; elements `Comparable` | Priority tasks, sirf `execute` ke saath |

`PriorityBlockingQueue` ka gotcha: `submit()` task ko `FutureTask` mein lapetta hai, jo `Comparable` nahi. Pehla task seedha core thread pe chala gaya, par queue mein jaane wale doosre task pe JDK 25 mein `ClassCastException: class java.util.concurrent.FutureTask cannot be cast to class java.lang.Comparable` mila. Priority pool mein apne `Comparable` Runnables `execute()` se do.

Rule of thumb: production mein **bounded queue**, capacity latency budget se. 8 threads, task 50 ms, queue mein 400: aakhri task ~400 / 8 × 50 ms = 2.5 s wait karega. Caller ka timeout 1 s hai toh woh task bekaar baitha hai; queue chhoti rakho, jaldi reject karo.

## Rejection policies

Task do haalat mein reject hota hai: pool **saturated** hai (max threads busy + bounded queue full), ya pool **shut down** ho chuka hai. Tab `RejectedExecutionHandler.rejectedExecution(task, pool)` chalta hai. JDK ki chaar built-in policies, sab `ThreadPoolExecutor` ki nested classes:

| Policy | Kya karti hai | Kab |
|---|---|---|
| `AbortPolicy` (default) | Caller ko `RejectedExecutionException` | Jab caller ko pata chalna chahiye (HTTP 503/429 lauta do) |
| `CallerRunsPolicy` | Task ko **submit karne wala thread khud** chalata hai. Pool shut down ho toh chupchaap discard | Back-pressure: producer apne aap slow |
| `DiscardPolicy` | Chupchaap fenk deti hai | Sirf jab task ka khona sach mein chalta ho (jaise sampled metrics) |
| `DiscardOldestPolicy` | Queue ka sabse purana task fenk ke naye ko dobara `execute` | "Sirf latest matter karta hai" (live price push). Priority queue ke saath kabhi nahi: woh head yaani sabse **important** task fenkegi |

### `CallerRunsPolicy` = back-pressure

```java
import java.util.concurrent.*;

public class CallerRunsDemo {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                1, 1, 0, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(1),                   // 1 worker + 1 queue slot
                new ThreadPoolExecutor.CallerRunsPolicy());   // saturated? the submitting thread runs the task

        long start = System.nanoTime();
        for (int i = 1; i <= 5; i++) {
            int id = i;
            pool.execute(() -> {
                System.out.printf("task-%d on %-15s at %3d ms%n", id, Thread.currentThread().getName(),
                        (System.nanoTime() - start) / 1_000_000);
                try { Thread.sleep(300); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            });
        }
        System.out.printf("main finished submitting 5 tasks after %d ms%n", (System.nanoTime() - start) / 1_000_000);
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
    }
}
```

Sample output (kaunsa task `main` pe chalega aur lines ka order, run-to-run badalta hai):

```text
task-3 on main            at   0 ms
task-1 on pool-1-thread-1 at   0 ms
task-4 on main            at 313 ms
task-2 on pool-1-thread-1 at 314 ms
main finished submitting 5 tasks after 615 ms
task-5 on pool-1-thread-1 at 622 ms
```

Pool bhara toh task-3 `main` pe chala. Jitni der `main` task chala raha hai, woh naya submit nahi kar sakta: **producer apne aap slow ho gaya** aur pool ko queue khaali karne ka time mila. Koi task nahi khoya, koi exception nahi; bas 5 submits mein ~600 ms lage. Overload ka dard upstream tak pahuncha: isi ko **back-pressure** kehte hain.

Caveats: caller kaun hai, ye dekho. Kafka consumer thread pe CallerRuns achha hai (lag badhega, data safe; bas poll ke beech ka gap `max.poll.interval.ms` se lamba na ho); Netty/WebFlux event loop pe **kabhi nahi** (blocking kaam uske saare connections rok deta hai). Task caller ke thread pe chalta hai, toh `ThreadLocal`/MDC alag ho sakta hai. Aur shut down pool pe CallerRuns task **chupchaap fenk deti hai** (Trap 8).

### Custom handler

Aksar sabse achha: reject ko **dikhao**. Count karo (metric), context ke saath exception phenko:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

class CountingAbortPolicy implements RejectedExecutionHandler {
    private final String poolName;
    private final AtomicLong rejected = new AtomicLong();

    CountingAbortPolicy(String poolName) { this.poolName = poolName; }

    @Override
    public void rejectedExecution(Runnable task, ThreadPoolExecutor pool) {
        long n = rejected.incrementAndGet();               // export as a metric, alert when it grows
        throw new RejectedExecutionException(poolName + " saturated: active=" + pool.getActiveCount()
                + ", queued=" + pool.getQueue().size() + ", rejectedSoFar=" + n);
    }

    long rejectedCount() { return rejected.get(); }
}
```

"Handler mein `pool.getQueue().put(task)` karke caller ko block kar do" wala hack mat lo: handler shutdown ke baad bhi chalta hai (tab daala task shayad kabhi na chale) aur caller bina timeout atakta hai. Submissions limit karni hain toh CallerRuns, ya submit se pehle `Semaphore.tryAcquire(timeout)` ([chapter 10](#/topic/mt-10)).

## `Executors` factory methods: convenient, par chhupe risks

JDK 25 ke source mein ye factories asal mein ye banati hain:

| Factory | Asal config | Chhupa risk |
|---|---|---|
| `newFixedThreadPool(n)` | `TPE(n, n, 0 ms, new LinkedBlockingQueue())` | **Unbounded queue**: backlog OOM tak, latency ki koi limit nahi |
| `newSingleThreadExecutor()` | `TPE(1, 1, 0 ms, new LinkedBlockingQueue())`, ek wrapper mein | Wahi unbounded queue. Tasks ek-ek karke, submit order mein; wrapper ki wajah se reconfigure nahi hota |
| `newCachedThreadPool()` | `TPE(0, Integer.MAX_VALUE, 60 s, new SynchronousQueue())` | **Unbounded threads**: spike pe hazaaron threads, `unable to create native thread` |
| `newScheduledThreadPool(n)` | `ScheduledThreadPoolExecutor(n)` | n fixed threads + unbounded delay queue; max size ka koi asar nahi |
| `newWorkStealingPool()` | `ForkJoinPool(availableProcessors)` | Daemon threads; blocking I/O ke liye nahi bana ([chapter 7](#/topic/mt-07)) |
| `newVirtualThreadPerTaskExecutor()` | Har task ka naya virtual thread, koi pool nahi | Concurrency ki koi limit nahi; downstream ko khud bachao |

Isliye kai teams (mashhoor example: Alibaba ki Java coding guidelines) `Executors` factories mana karti hain aur `new ThreadPoolExecutor(...)` explicitly likhwaati hain, taaki review mein har decision dikhe: threads, queue size, saturation policy, thread naam. Tests, scripts ya CLI tools mein, jahan tasks pehle se bounded hain, `newFixedThreadPool` theek hai.

Production-style pool kuch aisa dikhta hai:

```java
import java.util.concurrent.*;

public class NotificationPools {
    static ThreadPoolExecutor newNotificationPool() {
        int threads = 16;                                          // from measurement, not a guess
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                threads, threads,                                  // core = max: grow to 16 before queueing
                60, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(500),                     // bounded backlog (latency budget)
                Thread.ofPlatform().name("notify-", 1).factory(),  // readable names in dumps and logs
                new ThreadPoolExecutor.CallerRunsPolicy());        // saturated -> producers slow down
        pool.allowCoreThreadTimeOut(true);                         // idle threads still go away
        return pool;
    }

    public static void main(String[] args) {
        try (ExecutorService pool = newNotificationPool()) {
            pool.execute(() -> System.out.println("sms sent by " + Thread.currentThread().getName()));
        }
        // sms sent by notify-1
    }
}
```

## Pool kitna bada ho: sizing

Pehle task ka nature dekho ([chapter 1](#/topic/mt-01)):

- **CPU-bound** (JSON parsing, image resize, hashing, compression): threads ≈ cores, ya cores + 1. Zyada threads se kaam tez nahi hota, bas context switches badhte hain. "+1" Java Concurrency in Practice ka suggestion hai: koi thread kabhi page fault jaisi wajah se ruke toh CPU khaali na baithe.
- **I/O-bound** (DB, HTTP, Redis): thread zyaatar time wait karta hai, toh cores se kaafi zyada threads chahiye:

  **threads ≈ cores × (1 + wait time / compute time)**

  Example: 8 cores, ek task mein 90 ms DB/HTTP wait aur 10 ms CPU → 8 × (1 + 90/10) = 80 threads.

Doosra nazariya, **Little's law**: ek saath chal rahe tasks = throughput × latency. 400 tasks/s aate hain aur har ek 50 ms leta hai → 400 × 0.05 = 20 tasks ek saath, toh ~20 threads plus thoda headroom.

Formula sirf starting point hai:

- **Measure karo.** Wait/compute ratio profiler/tracing se, phir load test mein pool size badal ke throughput aur p99 dekho. Jahan throughput rukta hai aur latency badhne lagti hai, wahi ceiling hai.
- **Downstream limit.** 80 threads aur HikariCP ka default `maximumPoolSize` 10? 70 threads connection ki line mein khade rahenge.
- **Asli cores.** `Runtime.getRuntime().availableProcessors()` use karo, hardcode nahi; container mein ye CPU limit ke hisaab se number deta hai. Aur ek JVM ke kai pools ne "8 cores mere" maan liya toh sab milke oversubscribe karenge.
- **Bulkhead.** Har slow dependency ka apna chhota pool: payment gateway slow hua toh sirf payment pool bhara, search chalta raha.

::: interview
"Pool ka size kaise decide karoge?": "CPU-bound ho toh cores (ya +1). I/O-bound ho toh cores × (1 + wait/compute) ya Little's law se starting number. Phir downstream limits (DB connection pool), bounded queue latency budget ke hisaab se, explicit saturation policy, aur har slow dependency ka alag pool. Aakhir mein load test aur metrics (active threads, queue size, rejections, p99) se tune."
:::

## Threads ko naam do: `ThreadFactory`

Default naam `pool-7-thread-3` incident ke waqt kuch nahi batata. `ThreadFactory` ek method ka interface hai: `Thread newThread(Runnable r)`. Pool har naya worker isi se banata hai, toh naam, daemon flag aur uncaught handler sab yahin set hote hain:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class NamedPool {
    // A small reusable factory: readable names, non-daemon, and a handler for execute()-path failures
    static ThreadFactory named(String prefix) {
        AtomicInteger seq = new AtomicInteger(1);
        return task -> {
            Thread t = new Thread(task, prefix + "-" + seq.getAndIncrement());
            t.setDaemon(false);
            t.setUncaughtExceptionHandler((th, e) ->
                    System.out.println("[alert] " + th.getName() + " died: " + e));
            return t;
        };
    }

    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 2, 0, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(100),
                named("invoice-mailer"));
        pool.execute(() -> System.out.println("sending on " + Thread.currentThread().getName()));
        pool.execute(() -> { throw new IllegalStateException("SMTP timeout"); });

        // Java 21+: the Thread.Builder API gives the same naming in one line
        ThreadFactory viaBuilder = Thread.ofPlatform().name("report-", 1).factory();
        try (ExecutorService reports = Executors.newFixedThreadPool(2, viaBuilder)) {
            reports.submit(() -> System.out.println("rendering on " + Thread.currentThread().getName()));
        }
        pool.shutdown();
        pool.awaitTermination(1, TimeUnit.SECONDS);
    }
}
```

Sample output:

```text
sending on invoice-mailer-1
[alert] invoice-mailer-2 died: java.lang.IllegalStateException: SMTP timeout
rendering on report-1
```

`Thread.ofPlatform().name(...).factory()` (Java 21+) ki factory javadoc ke hisaab se concurrent use ke liye safe hai; Spring ka `CustomizableThreadFactory` aur Guava ka `ThreadFactoryBuilder` bhi yahi karte hain. Uncaught handler sirf `execute()` path pe kaam aata hai. Pool threads daemon tabhi banao jab unka beech mein katna chalta ho ([chapter 1](#/topic/mt-01)).

## Shutdown: pool ko band karna

Pool ke threads (default factory se) **non-daemon** hain. `main` khatam ho jaaye, phir bhi idle workers `queue.take()` pe zinda baithe rehte hain aur JVM exit nahi karti (Trap 7). Isliye har pool ka ek owner hona chahiye jo use band kare.

| Method | Naye tasks | Queue wale tasks | Chal rahe tasks | Wait karta hai? |
|---|---|---|---|---|
| `shutdown()` | Reject | Chalenge | Poore honge | Nahi, turant return |
| `shutdownNow()` | Reject | Queue se nikaal ke `List<Runnable>` mein wapas; chalenge nahi | `interrupt()` (best effort) | Nahi |
| `awaitTermination(t, unit)` | - | - | - | Haan: terminate hua toh `true`, timeout pe `false` |
| `close()` (Java 19+) | Reject | Chalenge | Poore honge | Haan, sab khatam hone tak |

`isShutdown()` = shutdown shuru ho chuka; `isTerminated()` = shutdown ke baad saare tasks khatam aur threads band.

### Standard graceful shutdown idiom

`ExecutorService` ke javadoc mein hi recipe hai: pehle `shutdown`, thoda wait, phir `shutdownNow`, phir thoda aur wait. Wahi, ek demo ke saath:

```java
import java.util.*;
import java.util.concurrent.*;

public class GracefulShutdown {
    static void shutdownAndAwaitTermination(ExecutorService pool, long timeoutMs) {
        pool.shutdown();                                           // 1. stop taking new tasks
        try {
            if (!pool.awaitTermination(timeoutMs, TimeUnit.MILLISECONDS)) {       // 2. let queued work drain
                List<Runnable> neverStarted = pool.shutdownNow();                 // 3. interrupt the stragglers
                System.out.println("timeout: interrupted running tasks, dropped "
                        + neverStarted.size() + " queued tasks");
                if (!pool.awaitTermination(timeoutMs, TimeUnit.MILLISECONDS)) {   // 4. give them a moment
                    System.out.println("pool did not terminate");
                }
            }
        } catch (InterruptedException e) {                         // we were interrupted while waiting
            pool.shutdownNow();
            Thread.currentThread().interrupt();                    // preserve the interrupt status
        }
    }

    public static void main(String[] args) {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        for (int i = 1; i <= 6; i++) {
            int id = i;
            pool.submit(() -> {
                try {
                    Thread.sleep(1_000);                           // each export takes 1 s
                    System.out.println("export-" + id + " done");
                } catch (InterruptedException e) {
                    System.out.println("export-" + id + " interrupted, cleaning up");
                }
            });
        }
        shutdownAndAwaitTermination(pool, 1_500);
        try {
            pool.submit(() -> System.out.println("too late"));
        } catch (RejectedExecutionException e) {
            System.out.println("submit after shutdown -> RejectedExecutionException");
        }
        System.out.println("isShutdown=" + pool.isShutdown() + ", isTerminated=" + pool.isTerminated());
    }
}
```

Sample output (beech ki teen lines ka order badalta hai):

```text
export-2 done
export-1 done
timeout: interrupted running tasks, dropped 2 queued tasks
export-3 interrupted, cleaning up
export-4 interrupted, cleaning up
submit after shutdown -> RejectedExecutionException
isShutdown=true, isTerminated=true
```

1.5 s mein sirf export-1/2 khatam hue. `shutdownNow()` ne chal rahe export-3/4 ko interrupt kiya aur queue ke export-5/6 wapas kiye, jo kabhi nahi chalenge (real code mein unhe log ya persist karo). Shutdown ke baad `submit` = `RejectedExecutionException`.

### `close()`: try-with-resources (Java 19+)

Java 19 se `ExecutorService` `AutoCloseable` hai. JDK 25 ka default `close()` (source mein dekha): pool terminated nahi hai toh `shutdown()`, phir loop mein `awaitTermination(1, DAYS)` jab tak terminate na ho. Is beech calling thread interrupt hua toh ek baar `shutdownNow()` karke wait jaari rakhta hai, aur end mein interrupt flag wapas set kar deta hai.

```java
import java.util.concurrent.*;

public class CloseDemo {
    public static void main(String[] args) {
        long t0 = System.nanoTime();
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {   // ExecutorService is AutoCloseable (Java 19+)
            for (int i = 1; i <= 4; i++) {
                int id = i;
                pool.submit(() -> {
                    try { Thread.sleep(300); } catch (InterruptedException e) { return; }
                    System.out.println("job-" + id + " done");
                });
            }
        }   // close() = shutdown() + wait until every submitted task (queued ones too) has finished
        System.out.println("after close: ~" + (System.nanoTime() - t0) / 1_000_000 + " ms");
    }
}
```

Sample output:

```text
job-2 done
job-1 done
job-3 done
job-4 done
after close: ~622 ms
```

`close()` mein **koi timeout nahi**: ek task hamesha ke liye atka (deadlock, bina timeout ka HTTP call) toh `close()` bhi atka. Time limit chahiye toh upar wala idiom likho. (`ForkJoinPool.commonPool().close()` kuch nahi karta.) Spring bean executors ka shutdown Spring khud karta hai.

## `ScheduledExecutorService`

Teen methods:

- `schedule(task, delay, unit)`: ek baar, delay ke baad. `Callable` bhi de sakte ho; `ScheduledFuture<V>` milta hai.
- `scheduleAtFixedRate(task, initialDelay, period, unit)`: start times ek fixed grid pe: initialDelay, +period, +2 × period... Task period se lamba chala toh agla run late shuru hoga, par **kabhi overlap nahi** karega.
- `scheduleWithFixedDelay(task, initialDelay, delay, unit)`: ek run **khatam** hone ke baad `delay` ka gap, phir agla.

```java
import java.util.*;
import java.util.concurrent.*;

public class RateVsDelay {
    public static void main(String[] args) throws Exception {
        List<Long> rateStarts = new CopyOnWriteArrayList<>();
        List<Long> delayStarts = new CopyOnWriteArrayList<>();
        long t0 = System.nanoTime();

        try (ScheduledExecutorService ses = Executors.newScheduledThreadPool(2)) {
            ScheduledFuture<?> rate = ses.scheduleAtFixedRate(() -> {
                rateStarts.add((System.nanoTime() - t0) / 1_000_000);
                sleep(100);                                   // the job itself takes 100 ms
            }, 0, 300, TimeUnit.MILLISECONDS);
            ScheduledFuture<?> delay = ses.scheduleWithFixedDelay(() -> {
                delayStarts.add((System.nanoTime() - t0) / 1_000_000);
                sleep(100);
            }, 0, 300, TimeUnit.MILLISECONDS);

            Thread.sleep(1_000);
            rate.cancel(false);                               // periodic tasks run until cancelled
            delay.cancel(false);
        }                                                     // close(): shutdown + wait
        System.out.println("fixed rate  starts (ms): " + rateStarts);
        System.out.println("fixed delay starts (ms): " + delayStarts);
    }

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

Sample output (milliseconds mein thoda jitter rahega):

```text
fixed rate  starts (ms): [1, 303, 611, 911]
fixed delay starts (ms): [1, 413, 826]
```

Fixed rate ~0, 300, 600, 900 pe (grid); fixed delay ~0, 400, 800 pe (100 ms kaam + 300 ms gap). Heartbeat/metrics flush ke liye fixed rate; polling ya cleanup, jahan runs ke beech saans chahiye, fixed delay.

### Ek exception, aur schedule chupchaap band

```java
import java.util.concurrent.*;

public class ScheduledDies {
    public static void main(String[] args) throws Exception {
        ScheduledExecutorService ses = Executors.newSingleThreadScheduledExecutor();
        int[] run = {0};
        ScheduledFuture<?> cleanup = ses.scheduleAtFixedRate(() -> {
            run[0]++;
            System.out.println("cleanup run " + run[0]);
            if (run[0] == 3) throw new IllegalStateException("bad row in temp table");
        }, 0, 100, TimeUnit.MILLISECONDS);

        Thread.sleep(800);                                    // ~8 periods
        System.out.println("runs so far = " + run[0] + ", isDone = " + cleanup.isDone());
        try {
            cleanup.get();                                    // the only place the exception surfaces
        } catch (ExecutionException e) {
            System.out.println("get() -> " + e.getCause());
        }
        ses.shutdown();
    }
}
```

Output:

```text
cleanup run 1
cleanup run 2
cleanup run 3
runs so far = 3, isDone = true
get() -> java.lang.IllegalStateException: bad row in temp table
```

Teesre run ke exception ke baad **koi run nahi hua**, aur koi stack trace ya log bhi nahi: exception `ScheduledFuture` mein band hai, jis pe koi `get()` nahi karta. Javadoc: execution exception phenke toh "subsequent executions are suppressed". Yahi "cache refresh teen din se nahi hua aur kisi ko pata nahi" wala incident hai. Fix: periodic task ki poori body `try { ... } catch (Exception e) { log + metric }` mein.

Chhoti baatein: `shutdown()` ke baad by default periodic tasks cancel ho jaate hain, par pehle se scheduled one-shot tasks phir bhi chalte hain (`ScheduledThreadPoolExecutor` ki shutdown policies se badalta hai). Cancelled tasks by default delay khatam hone tak queue mein rehte hain; bahut saare cancel karte ho toh `setRemoveOnCancelPolicy(true)`. Aur `java.util.Timer` legacy hai: ek thread, aur ek `TimerTask` ka uncaught exception Timer ka thread hi khatam kar deta hai (uske baad `schedule` pe `IllegalStateException`).

## Virtual threads: pool ki zaroorat hi nahi? (preview)

Sizing ki saari mehnat isliye hai ki platform threads mehenge hain. Java 21 ke **virtual threads** saste hain (JVM unhe manage karta hai, aur blocking call pe woh apna carrier OS thread chhod dete hain), toh unhe pool karne ki zaroorat nahi:

```java
import java.util.*;
import java.util.concurrent.*;

public class VirtualPreview {
    public static void main(String[] args) throws Exception {
        long t0 = System.nanoTime();
        List<Future<String>> results = new ArrayList<>();
        try (ExecutorService vexec = Executors.newVirtualThreadPerTaskExecutor()) {   // one new virtual thread per task
            for (int i = 0; i < 10_000; i++) {
                int id = i;
                results.add(vexec.submit(() -> {
                    Thread.sleep(100);                     // a "100 ms remote call": blocking is cheap here
                    return "call-" + id;
                }));
            }
        }                                                  // close() waits for all 10,000
        System.out.println(results.size() + " calls done, last = " + results.getLast().resultNow()
                + ", took ~" + (System.nanoTime() - t0) / 1_000_000 + " ms");
    }
}
```

Sample output (M3 Pro):

```text
10000 calls done, last = call-9999, took ~140 ms
```

10,000 blocking "calls" ~140 ms mein; platform threads ke pool mein ya toh 10,000 OS threads lagte, ya lambi queue. Rules: virtual threads ko **pool mat karo** (har task ka naya thread hi design hai); concurrency limit chahiye (DB ke 10 connections) toh `Semaphore`, pool size nahi; CPU-bound kaam ko koi fayda nahi. Pinning, JEP 491 aur baaki gotchas [chapter 13](#/topic/mt-13) mein.

## Spring connection: `@Async` aur `ThreadPoolTaskExecutor`

Spring Boot mein `@EnableAsync` lagao aur method pe `@Async`: call proxy ke through executor pe chali jaati hai. Kaunsa executor? Boot `applicationTaskExecutor` naam ka `ThreadPoolTaskExecutor` (andar ek `ThreadPoolExecutor`) auto-configure karta hai, `spring.task.execution.*` properties ke saath. Defaults (Spring Boot 4.2 ke source se):

| Property | Default |
|---|---|
| `spring.task.execution.pool.core-size` | 8 |
| `spring.task.execution.pool.max-size` | `Integer.MAX_VALUE` |
| `spring.task.execution.pool.queue-capacity` | `Integer.MAX_VALUE` (unbounded) |
| `spring.task.execution.pool.keep-alive` | 60s |
| `spring.task.execution.pool.allow-core-thread-timeout` | `true` |
| `spring.task.execution.thread-name-prefix` | `task-` |

Pehchana? **Core 8 + unbounded queue = `max-size` kabhi kaam nahi aata**: wahi `newFixedThreadPool` wala trap (Boot ki property description bhi yahi kehti hai). Load pe 8 hi threads, baaki sab queue mein. Production mein bounded karo:

```properties
spring.task.execution.pool.core-size=16
spring.task.execution.pool.max-size=32
spring.task.execution.pool.queue-capacity=200
spring.task.execution.thread-name-prefix=async-
spring.task.execution.shutdown.await-termination=true
spring.task.execution.shutdown.await-termination-period=30s
```

Ya alag kaam ke liye alag executor bean (bulkhead):

```java nocheck
@Configuration
@EnableAsync
class AsyncConfig {
    @Bean
    ThreadPoolTaskExecutor emailExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(4);
        ex.setMaxPoolSize(8);
        ex.setQueueCapacity(100);                    // > 0 -> LinkedBlockingQueue(100); 0 -> SynchronousQueue
        ex.setThreadNamePrefix("email-");
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        ex.setWaitForTasksToCompleteOnShutdown(true);
        ex.setAwaitTerminationSeconds(30);
        return ex;                                   // Spring initializes it and shuts it down with the context
    }
}

@Service
class EmailService {
    @Async("emailExecutor")                          // pick the pool explicitly by bean name
    public CompletableFuture<Void> sendInvoice(long orderId) {
        // ... call the mail provider
        return CompletableFuture.completedFuture(null);
    }
}
```

Interview wali Spring baatein:

- Koi bhi `Executor` bean define kiya toh Boot ka `applicationTaskExecutor` back off karta hai (Boot 3.5+ mein `spring.task.execution.mode=force` se phir bhi banta hai). `@EnableAsync` ke javadoc ke hisaab se default = **unique** `TaskExecutor` bean, warna `taskExecutor` naam ka `Executor` bean, warna `SimpleAsyncTaskExecutor` (har task ka naya thread). Isliye `@Async("beanName")` se explicit raho.
- Saturated pool pe `ThreadPoolTaskExecutor` JDK ka `RejectedExecutionException` lapet ke `TaskRejectedException` phenkta hai.
- `void` `@Async` method ka exception caller tak nahi aata, `AsyncUncaughtExceptionHandler` (default: sirf log) ko jaata hai. `CompletableFuture` return karo toh exception future mein milta hai, `submit` jaisa.
- Usi class se `this.sendInvoice(...)` call = proxy bypass = synchronous ([AOP proxies](#/topic/spring-05)).
- `spring.threads.virtual.enabled=true` pe `applicationTaskExecutor` virtual threads wala `SimpleAsyncTaskExecutor` ban jaata hai.
- `@Scheduled` ka default scheduler **1 thread** (`spring.task.scheduling.pool.size`) ka hai: ek slow job baaki sabko late karta hai.
- Default (`await-termination=false`) mein executor destroy hote waqt `shutdownNow()` chalta hai, yaani queue mein bache tasks cancel. Graceful chahiye toh upar wali `shutdown` properties.

Poora Spring side [Spring Boot track](#/track/spring) mein, khaas kar [Caching & @Async](#/topic/spring-16).

## Monitoring: pool ki sehat

`ThreadPoolExecutor` ke getters:

| Getter | Kya batata hai |
|---|---|
| `getPoolSize()` | Abhi kitne threads hain |
| `getActiveCount()` | Kitne abhi task chala rahe hain (approximate) |
| `getQueue().size()` | Backlog |
| `getLargestPoolSize()` | Ab tak ka peak thread count |
| `getCompletedTaskCount()`, `getTaskCount()` | Throughput (approximate) |

Javadoc khud active count aur task counts ko "approximate" kehta hai: trend aur alerts ke liye theek, exact logic ke liye nahi.

Spring Boot (Actuator + Micrometer) `ThreadPoolTaskExecutor`/`ThreadPoolTaskScheduler` beans ke liye ye metrics apne aap export karta hai: `executor.active`, `executor.queued`, `executor.queue.remaining`, `executor.pool.size`, `executor.pool.core`, `executor.pool.max`, `executor.completed`. Apne `ThreadPoolExecutor` ko Micrometer ke `ExecutorServiceMetrics` se bind karo.

Alerts: `executor.queued` lagataar badhna (workers slow ya pool chhota), `active == max` lambe time tak (saturated), rejections > 0, aur queue wait time (submit se start tak, `beforeExecute` mein naapo). Thread dump mein saare `notify-*` threads ek hi HTTP call pe atke hain toh dependency slow hai, pool nahi.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Concurrent output ka order runs ke beech badal sakta hai; neeche ke outputs mere JDK 25 runs ke samples hain.

### Trap 1: nightly job "successful", data gayab

```java
import java.util.*;
import java.util.concurrent.*;

public class ETrap1 {
    static void syncAll(ExecutorService pool, List<String> sellerIds) {
        for (String id : sellerIds) {
            pool.submit(() -> {
                if (id.isBlank()) throw new IllegalArgumentException("blank seller id");
                System.out.println("synced " + id);
            });
        }
    }

    public static void main(String[] args) {
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            syncAll(pool, List.of("S1", " ", "S3"));
        }
        System.out.println("nightly sync finished");
    }
}
```

**Answer:**

```text
synced S1
synced S3
nightly sync finished
```

Blank id wale task ka `IllegalArgumentException` **kahin print nahi hua**. `submit` ne use `Future` mein band kar diya, aur `Future` kisi ne rakha hi nahi. Fix: futures collect karke `get()` karo, ya task ke andar `try/catch` + log, ya `afterExecute` hook, ya fire-and-forget ke liye `execute` (taaki kam se kam uncaught handler tak pahunche).

### Trap 2: pool hai, phir bhi sequential

```java
import java.util.*;
import java.util.concurrent.*;

public class SubmitGetLoop {
    static String fetch(String sku) throws InterruptedException {
        Thread.sleep(200);                                     // pretend: a 200 ms HTTP call
        return sku + ":ok";
    }

    public static void main(String[] args) throws Exception {
        List<String> skus = List.of("A1", "B2", "C3", "D4", "E5");
        try (ExecutorService pool = Executors.newFixedThreadPool(5)) {
            long t0 = System.nanoTime();
            List<String> results = new ArrayList<>();
            for (String sku : skus) {
                Future<String> f = pool.submit(() -> fetch(sku));
                results.add(f.get());                          // waits right here, before the next submit
            }
            System.out.println("version 1: " + results + " in ~" + (System.nanoTime() - t0) / 1_000_000 + " ms");

            t0 = System.nanoTime();
            List<Future<String>> futures = new ArrayList<>();
            for (String sku : skus) futures.add(pool.submit(() -> fetch(sku)));   // submit everything first
            results = new ArrayList<>();
            for (Future<String> f : futures) results.add(f.get());                // then collect
            System.out.println("version 2: " + results + " in ~" + (System.nanoTime() - t0) / 1_000_000 + " ms");
        }
    }
}
```

**Answer: version 1 ~1 s, version 2 ~200 ms.** Mere run mein:

```text
version 1: [A1:ok, B2:ok, C3:ok, D4:ok, E5:ok] in ~1038 ms
version 2: [A1:ok, B2:ok, C3:ok, D4:ok, E5:ok] in ~210 ms
```

Version 1 mein `submit` ke turant baad `get()`: agla task tabhi submit hota hai jab pichhla khatam ho. 5 threads hain, par kaam sequential hai. Pehle sab submit karo, phir collect karo (ya `invokeAll`, ya `CompletableFuture.allOf`).

### Trap 3: core 0, max 10

```java
import java.util.concurrent.*;

public class CoreZero {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                0, 10, 60, TimeUnit.SECONDS, new LinkedBlockingQueue<>());
        long start = System.nanoTime();
        for (int i = 1; i <= 5; i++) {
            int id = i;
            pool.execute(() -> {
                System.out.println("task-" + id + " on " + Thread.currentThread().getName());
                try { Thread.sleep(200); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            });
        }
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("largest pool size = " + pool.getLargestPoolSize()
                + ", took ~" + (System.nanoTime() - start) / 1_000_000 + " ms");
    }
}
```

**Answer: sirf ek thread, sab tasks ek ke baad ek (~1 s).**

```text
task-1 on pool-1-thread-1
task-2 on pool-1-thread-1
task-3 on pool-1-thread-1
task-4 on pool-1-thread-1
task-5 on pool-1-thread-1
largest pool size = 1, took ~1043 ms
```

Core 0 hai toh step 1 kabhi nahi chalta; har task queue mein jaata hai (unbounded, kabhi full nahi), toh step 3 bhi kabhi nahi. Bas step 2 ka re-check "pool mein zero threads hain" dekh ke **ek** thread start karta hai. "Max 10" ka koi matlab nahi raha. Fix: core = max + `allowCoreThreadTimeOut(true)`, ya bounded queue.

### Trap 4: task apne hi pool ka intezaar kare

```java
import java.util.concurrent.*;

public class PoolDeadlock {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(1);

        Future<String> order = pool.submit(() -> {
            // the outer task needs a sub-result and submits it to the SAME pool...
            Future<String> price = pool.submit(() -> "price=499");
            return "order with " + price.get();               // ...then blocks, holding the only thread
        });

        try {
            System.out.println(order.get(2, TimeUnit.SECONDS));
        } catch (TimeoutException e) {
            System.out.println("stuck: outer waits for inner, inner waits for a free thread");
        }
        pool.shutdownNow();                                    // interrupts the outer task's price.get()
    }
}
```

**Answer: `stuck: outer waits for inner, inner waits for a free thread`.** Ye **thread starvation deadlock** hai: outer task pool ka ek-matra thread pakad ke inner ka `get()` kar raha hai, aur inner queue mein free thread ka intezaar kar raha hai. Koi lock nahi, phir bhi deadlock. Bade pool mein bhi hota hai: 10 threads, 10 outer tasks ek saath, sab apne inner tasks ka wait. Fix: dependent tasks alag pool mein, outer ke andar blocking `get()` ki jagah `CompletableFuture` composition ([chapter 8](#/topic/mt-08)), aur har `get()` pe timeout. Isi wajah se demo mein bhi `get(2, SECONDS)` hai; bina timeout ke program kabhi khatam na hota.

### Trap 5: `DiscardPolicy` + `get()`

```java
import java.util.concurrent.*;

public class DiscardTrap {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                1, 1, 0, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(1),
                new ThreadPoolExecutor.DiscardPolicy());      // "just drop it if we're busy"

        Future<String> a = pool.submit(() -> { Thread.sleep(300); return "report-A"; });
        Future<String> b = pool.submit(() -> "report-B");    // waits in the queue
        Future<String> c = pool.submit(() -> "report-C");    // pool + queue full: silently discarded

        System.out.println(a.get() + ", " + b.get());
        try {
            System.out.println(c.get(2, TimeUnit.SECONDS));  // without the timeout this line waits forever
        } catch (TimeoutException e) {
            System.out.println("report-C: TimeoutException, state = " + c.state());
        }
        pool.shutdown();
    }
}
```

**Answer:**

```text
report-A, report-B
report-C: TimeoutException, state = RUNNING
```

`submit` ne `c` ke liye `Future` toh lauta diya, par task fenk diya gaya. Woh future kabhi complete nahi hoga (`state()` hamesha `RUNNING`, yaani "abhi complete nahi hua"), toh bina timeout ka `c.get()` thread ko **hamesha ke liye** latka deta. `DiscardOldestPolicy` ke saath bhi yahi: fenke gaye purane task ka future latak jaata hai. Fix: `submit` ke saath discard policies mat lo; ya fenkne se pehle future ko cancel karo (javadoc wala custom handler pattern); aur `get()` hamesha timeout ke saath.

### Trap 6: `cancel(true)`, phir bhi kaam jaari

```java
import java.util.concurrent.*;

public class CancelIgnored {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        Future<?> job = pool.submit(() -> {
            for (int batch = 1; batch <= 5; batch++) {
                try {
                    Thread.sleep(200);                          // pretend: export one batch
                } catch (InterruptedException e) {
                    System.out.println("  interrupted... ignoring it");   // BUG: swallows the interrupt
                }
                System.out.println("  exported batch " + batch);
            }
        });

        Thread.sleep(300);
        System.out.println("cancel(true) -> " + job.cancel(true));
        System.out.println("isCancelled=" + job.isCancelled() + ", isDone=" + job.isDone());
        pool.shutdown();
        System.out.println("terminated within 2s? " + pool.awaitTermination(2, TimeUnit.SECONDS));
    }
}
```

**Answer (sample; lines ka order thoda badalta hai):**

```text
  exported batch 1
  interrupted... ignoring it
cancel(true) -> true
  exported batch 2
isCancelled=true, isDone=true
  exported batch 3
  exported batch 4
  exported batch 5
terminated within 2s? true
```

`Future` kehta hai "cancelled, done", par task ne interrupt nigal liya aur saare batches export kar diye. `cancel(true)` sirf interrupt bhejta hai; rokna task ki zimmedari hai. Fix: `catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }`, aur lambe loops mein `Thread.currentThread().isInterrupted()` check ([chapter 1](#/topic/mt-01)).

### Trap 7: `shutdown` bhool gaye

```java
import java.util.concurrent.*;

public class ETrap7 {
    // main() calls this once, prints the result, and returns
    static int buildReport() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        Future<Integer> total = pool.submit(() -> 42);
        return total.get();
    }
}
```

**Answer: `42` print hota hai, `main` return karta hai, par JVM exit nahi karti.** Pool ka thread non-daemon hai aur `LinkedBlockingQueue.take()` pe idle baitha hai (maine `jcmd <pid> Thread.print` mein `pool-1-thread-1` ko `WAITING (parking)` mein `ThreadPoolExecutor.getTask` ke neeche dekha). Agar `buildReport()` har request pe chalta hai, toh ye **thread leak** hai: har call ek naya pool aur zinda threads chhod jaata hai. Fix: pool ko long-lived component banao (ek baar banao, app shutdown pe band karo); short-lived pool ho toh try-with-resources (`close()`).

### Trap 8: `CallerRunsPolicy` kabhi task nahi khoti?

```java
import java.util.concurrent.*;

public class CallerRunsAfterShutdown {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 2, 0, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(10),
                new ThreadPoolExecutor.CallerRunsPolicy());
        pool.shutdown();                                       // e.g. the app is stopping
        pool.execute(() -> System.out.println("audit log written"));
        System.out.println("execute() returned normally");
        pool.awaitTermination(1, TimeUnit.SECONDS);
    }
}
```

**Answer:**

```text
execute() returned normally
```

`audit log written` kabhi print nahi hota. Shut down pool pe bhi rejection handler chalta hai, aur JDK ka `CallerRunsPolicy` tab task ko **chupchaap fenk deta hai** (source: `if (!e.isShutdown()) r.run();`). Koi exception nahi. Shutdown ke dauraan aane wale "zaroori" tasks (audit, outbox) ke liye shutdown ordering sahi rakho: pehle producers band karo, phir pool.

::: card
@q Thread pool kyun use karte hain? Har task pe naya thread kyun nahi?
@a Platform thread ek OS thread hai: banane mein kernel call aur stack memory lagti hai. Har task pe naya thread = har baar ye cost, aur koi upper limit nahi: spike pe hazaaron threads, context switching aur `OutOfMemoryError: unable to create native thread`. Pool threads reuse karta hai, unki ginti bound karta hai, queue se burst absorb karta hai, aur results (`Future`), shutdown aur monitoring ka structure deta hai.
:::

::: card
@q `Executor`, `ExecutorService` aur `ScheduledExecutorService` mein kya farak hai?
@a `Executor` mein sirf `execute(Runnable)` hai: fire-and-forget. `ExecutorService` usko extend karke `submit` (Future ke saath), `invokeAll`/`invokeAny` aur lifecycle (`shutdown`, `shutdownNow`, `awaitTermination`, Java 19 se `close()`) deta hai. `ScheduledExecutorService` delay aur periodic execution add karta hai (`schedule`, `scheduleAtFixedRate`, `scheduleWithFixedDelay`). Idea: task submission ko execution policy se alag karna.
:::

::: card
@q `execute()` aur `submit()` mein kya farak hai?
@a `execute` `Executor` ka method hai, `void` return karta hai; task ka exception worker thread se bahar nikalta hai, thread marta hai (pool naya banata hai) aur uncaught exception handler stack trace print karta hai. `submit` `ExecutorService` ka hai, `Future` deta hai; task `FutureTask` mein lipat jaata hai jo exception pakad ke `Future` mein rakhta hai. Woh sirf `get()` pe `ExecutionException` ban ke dikhta hai, `get()` na karo toh chupchaap gayab.
:::

::: card
@q `Runnable` vs `Callable`, aur `Future` kya deta hai?
@a `Runnable.run()` kuch return nahi karta aur checked exception nahi phenk sakta; `Callable.call()` value return karta hai aur `throws Exception`. `Future` async result ki receipt hai: `get()` / `get(timeout)` (exception `ExecutionException` mein, cancel pe `CancellationException`), `isDone()`, `cancel()`, `isCancelled()`, aur Java 19 se `state()`, `resultNow()`, `exceptionNow()`. Task ke writes `get()` ke baad visible hote hain (happens-before).
:::

::: card
@q `Future.cancel(true)` aur `cancel(false)` mein kya farak hai?
@a Task shuru nahi hua toh dono use kabhi chalne nahi dete. Chal raha ho toh `cancel(false)` use chalne deta hai, bas future cancelled mark hota hai; `cancel(true)` worker thread ko interrupt bhejta hai. Interrupt sirf request hai: task `sleep`/`wait`/`take` pe `InterruptedException` paaye ya flag check kare tabhi rukega. Jo task interrupt nigal le woh chalta rahega, jabki `isCancelled()` `true` bolega.
:::

::: card
@q `invokeAll` aur `invokeAny` mein kya farak hai?
@a `invokeAll` saare tasks chalata hai aur sab complete hone tak block karta hai; futures input order mein lautata hai, har ek done (success ya failure ya timeout version mein cancel). `invokeAny` pehla successful result lautata hai aur baaki ko cancel karta hai; failures ignore, sab fail hon toh `ExecutionException`. Dono ke timeout overloads production mein prefer karo.
:::

::: card
@q `ThreadPoolExecutor` ke constructor parameters samjhao.
@a `corePoolSize` (itne threads tak har task naya thread banata hai), `maximumPoolSize` (upper limit; core se upar ke threads sirf queue full hone pe), `keepAliveTime` + `unit` (core se upar ke idle threads kab marein; `allowCoreThreadTimeOut` se core pe bhi), `workQueue` (waiting tasks), `threadFactory` (naam, daemon, handler), aur `RejectedExecutionHandler` (saturation ya shutdown pe; default `AbortPolicy`).
:::

::: card
@q `ThreadPoolExecutor` mein naya task aane pe exactly kya hota hai?
@a (1) Threads `corePoolSize` se kam hon toh naya thread, chahe baaki idle hon. (2) Warna queue mein `offer`. (3) Queue full ho aur threads `maximumPoolSize` se kam hon toh extra thread, jo isi task se shuru karta hai. (4) Warna reject handler. Consequence: pool pehle queue bharta hai, extra threads aakhri option hain, aur extra thread wala naya task queue mein pehle se baithe tasks se aage nikal jaata hai.
:::

::: card
@q Core 10, max 50, `new LinkedBlockingQueue<>()`. Heavy load pe kitne threads banenge?
@a Sirf 10. Bina capacity ka `LinkedBlockingQueue` `Integer.MAX_VALUE` capacity ka hai, kabhi full nahi hota, aur extra threads sirf queue full hone pe bante hain. Max 50 dead config hai; load pe queue badhti hai, latency badhti hai, aakhir mein OOM. Spring Boot ka default `@Async` executor (core 8, unbounded queue) bhi yahi karta hai. Fix: bounded queue, ya core = max + `allowCoreThreadTimeOut(true)`.
:::

::: card
@q `LinkedBlockingQueue`, `ArrayBlockingQueue` aur `SynchronousQueue` mein kab kya?
@a `LinkedBlockingQueue()` unbounded hai (fixed/single pools ka default; OOM risk), capacity do toh bounded, put/take ke alag locks. `ArrayBlockingQueue(n)` bounded fixed array, ek lock. `SynchronousQueue` mein capacity zero: direct hand-off; idle worker na ho toh seedha naya thread ya reject (cached pool yahi use karta hai). Production default: bounded queue, capacity latency budget se.
:::

::: card
@q Rejection policies kaunsi hain? `CallerRunsPolicy` back-pressure kaise deti hai?
@a `AbortPolicy` (default, `RejectedExecutionException`), `CallerRunsPolicy` (submit karne wala thread khud task chalata hai), `DiscardPolicy` (chupchaap fenko), `DiscardOldestPolicy` (queue head fenk ke retry). CallerRuns mein jab tak producer task chala raha hai woh naya submit nahi kar sakta, toh producer apne aap slow hota hai aur pool ko saans milti hai. Caveats: caller event loop ho toh nahi, aur shut down pool pe ye bhi task chupchaap fenk deti hai.
:::

::: card
@q `Executors.newFixedThreadPool` / `newCachedThreadPool` production mein kyun avoid karte hain?
@a Fixed aur single-thread executors unbounded `LinkedBlockingQueue` use karte hain: overload pe backlog heap bhar deta hai (OOM) aur latency ki koi limit nahi. Cached pool `maximumPoolSize = Integer.MAX_VALUE` aur `SynchronousQueue` use karta hai: spike pe unlimited threads aur `unable to create native thread`. Isliye kai teams (jaise Alibaba ki guidelines) explicit `new ThreadPoolExecutor(...)` maangti hain: bounded queue, sahi size, naam wali `ThreadFactory`, explicit rejection policy.
:::

::: card
@q Thread pool ka size kaise decide karoge?
@a CPU-bound: cores (ya cores + 1). I/O-bound: cores × (1 + wait/compute), jaise 8 cores, 90 ms wait, 10 ms compute → 80. Ya Little's law: throughput × latency. Phir constraints: downstream limits (HikariCP default 10 connections), container ke cores (`availableProcessors()`), ek JVM ke kai pools, aur bulkhead (har slow dependency ka alag pool). Aakhir mein load test aur metrics se tune.
:::

::: card
@q `shutdown()`, `shutdownNow()` aur `awaitTermination()` mein kya farak hai? Graceful shutdown kaise karoge?
@a `shutdown()` naye tasks reject karta hai par queue aur running tasks poore hone deta hai, aur turant return karta hai. `shutdownNow()` running threads ko interrupt karta hai aur queue ke tasks `List<Runnable>` mein lautata hai (woh chalenge nahi). `awaitTermination(t)` termination tak (ya timeout tak) block karta hai. Idiom: `shutdown()` → `awaitTermination` → timeout pe `shutdownNow()` → phir `awaitTermination`; khud interrupt ho toh `shutdownNow()` aur interrupt flag restore.
:::

::: card
@q Java 19 ka `ExecutorService.close()` kya karta hai?
@a `ExecutorService` ab `AutoCloseable` hai, toh try-with-resources chalta hai. Default `close()`: `shutdown()`, phir terminate hone tak `awaitTermination` (1 din ke loop mein) karta rehta hai; waiting ke dauraan interrupt aaye toh `shutdownNow()` karke wait jaari rakhta hai aur end mein interrupt flag wapas set karta hai. Isme koi timeout nahi: ek atka task `close()` ko bhi atka dega. Common pool pe `close()` ka koi asar nahi.
:::

::: card
@q `scheduleAtFixedRate` vs `scheduleWithFixedDelay`? Task exception phenke toh kya hota hai?
@a Fixed rate: start times fixed grid pe (0, p, 2p...); lamba run agle ko late karta hai par overlap kabhi nahi. Fixed delay: ek run khatam hone ke baad delay ka gap. Kisi bhi run ne exception phenka toh aage ke saare runs chupchaap band; exception sirf `ScheduledFuture.get()` mein milta hai, jo periodic task pe koi nahi karta. Isliye periodic task ki body `try/catch` + log mein.
:::

::: card
@q Thread starvation deadlock kya hai?
@a Jab pool ke tasks usi pool mein submit kiye sub-tasks ka blocking wait (`future.get()`) karte hain aur saare threads aise outer tasks ne pakad liye hon: inner tasks queue mein free thread ka intezaar, outer tasks inner ka. Koi lock nahi, phir bhi hamesha ka wait. Single-thread pool mein ek nested `submit` + `get` hi kaafi hai. Fix: dependent tasks ke liye alag pool, `CompletableFuture` composition, aur `get` pe timeout.
:::

::: card
@q Spring Boot mein `@Async` kaunsa executor use karta hai, aur default config mein kya trap hai?
@a Boot `applicationTaskExecutor` naam ka `ThreadPoolTaskExecutor` banata hai: core 8, queue capacity aur max dono `Integer.MAX_VALUE`, prefix `task-`. Unbounded queue ki wajah se max kabhi kaam nahi aata: load pe 8 threads aur badhti queue. `spring.task.execution.pool.*` se bounded karo ya apna executor bean banao aur `@Async("name")` se chuno. Koi bhi `Executor` bean define karte hi Boot wala back off karta hai. Saturation pe `TaskRejectedException`; void methods ke exceptions `AsyncUncaughtExceptionHandler` ko jaate hain.
:::

::: card
@q Thread pool ko production mein monitor kaise karoge?
@a `ThreadPoolExecutor` ke getters: `getActiveCount()`, `getPoolSize()`, `getQueue().size()`, `getLargestPoolSize()`, `getCompletedTaskCount()` (kai approximate hain). Micrometer ka `ExecutorServiceMetrics` (Boot Spring ke task executors ke liye apne aap) `executor.active`, `executor.queued`, `executor.pool.size` jaise metrics deta hai. Alerts: queue lagataar badhna, `active == max` lambe time tak, rejections > 0, aur queue wait time. Threads ke meaningful naam dumps padhna aasaan banate hain.
:::

::: card
@q Virtual threads ke saath thread pool chahiye?
@a Nahi. Virtual threads saste hain aur blocking pe carrier thread chhod dete hain, toh `Executors.newVirtualThreadPerTaskExecutor()` har task ka naya virtual thread banata hai; unhe pool karna anti-pattern hai. Concurrency limit (DB connections, rate limits) chahiye toh `Semaphore` lagao. CPU-bound kaam ke liye platform threads ka cores-sized pool hi sahi hai.
:::

::: quiz
@q `ThreadPoolExecutor(core=2, max=4, queue=new ArrayBlockingQueue<>(2))` ko 7 lambe tasks turant diye gaye (default handler). 7th task ka kya hoga?
@options
- Queue mein wait karega
- Naya 5th thread banega
- `RejectedExecutionException`, kyunki 4 threads busy hain aur queue full hai
- Pehla task cancel karke uski jagah chalega
@answer 3
@explain Task 1-2 core threads, 3-4 queue, 5-6 extra threads (max 4 tak). 7th ke liye na queue mein jagah hai na thread ki limit bachi, toh default `AbortPolicy` `RejectedExecutionException` phenkti hai.
:::

::: quiz
@q `new ThreadPoolExecutor(4, 20, 60, SECONDS, new LinkedBlockingQueue<>())` ko 1000 slow tasks diye. Peak pe kitne threads honge?
@options
- 20
- 4
- 1000
- 24
@answer 2
@explain Extra threads (core se upar) sirf tab bante hain jab queue full ho. Bina capacity ka `LinkedBlockingQueue` `Integer.MAX_VALUE` capacity ka hai, toh kabhi full nahi hota: 4 threads, 996 tasks queue mein. Max 20 ka koi asar nahi.
:::

::: quiz
@q Task `pool.submit(() -> { throw new RuntimeException("boom"); })` se diya gaya aur kisi ne `Future` pe `get()` nahi kiya. Kya hoga?
@options
- Worker thread ka stack trace stderr pe print hoga
- Exception `Future` mein store ho jaayega aur kahin print nahi hoga
- `submit` call khud exception phenkega
- JVM crash ho jaayegi
@answer 2
@explain `submit` task ko `FutureTask` mein lapetta hai jo exception pakad ke future mein rakhta hai. Woh sirf `get()` pe `ExecutionException` ke roop mein dikhta hai. Stack trace wala behaviour `execute()` ka hai.
:::

::: quiz
@q Kaunsi `Executors` factory traffic spike pe practically unlimited threads bana sakti hai?
@options
- `newFixedThreadPool(10)`
- `newSingleThreadExecutor()`
- `newCachedThreadPool()`
- `newScheduledThreadPool(4)`
@answer 3
@explain `newCachedThreadPool()` = `ThreadPoolExecutor(0, Integer.MAX_VALUE, 60s, SynchronousQueue)`. SynchronousQueue kuch store nahi karti, toh idle thread na ho toh har task naya thread banata hai. Fixed/single pools ka risk ulta hai: unbounded queue.
:::

::: quiz
@q Pool saturated hai aur handler `CallerRunsPolicy` hai. Naya task submit karne pe kya hota hai?
@options
- Task chupchaap fenk diya jaata hai
- Submit karne wala thread khud task chalata hai, jisse producer slow ho jaata hai
- Queue ka sabse purana task fenka jaata hai
- `RejectedExecutionException`
@answer 2
@explain CallerRuns back-pressure deta hai: jab tak caller task chala raha hai, woh naya submit nahi kar sakta. Exception: pool shut down ho toh CallerRuns bhi task ko chupchaap discard karti hai.
:::

::: quiz
@q `shutdownNow()` ke baare mein kaunsa statement sahi hai?
@options
- Ye saare tasks poore hone tak block karta hai
- Ye running tasks ko forcefully kill karta hai, chahe woh interrupt ignore karein
- Ye running threads ko interrupt bhejta hai aur queue ke kabhi-na-shuru-hue tasks ki list lautata hai
- Ye queue ke tasks bhi chala deta hai, bas naye tasks reject karta hai
@answer 3
@explain `shutdownNow()` wait nahi karta (uske liye `awaitTermination`), aur interrupt best effort hai: interrupt ignore karne wala task chalta rahega. Queue ke tasks drain hoke `List<Runnable>` mein milte hain. Option 4 `shutdown()` ka behaviour hai.
:::

::: quiz
@q `scheduleAtFixedRate` wala task teesre run mein `IllegalStateException` phenkta hai, aur code mein koi `try/catch` nahi. Aage kya hoga?
@options
- Exception log hoga aur agle period pe task phir chalega
- Executor ke saare tasks band ho jaayenge
- Is task ke aage ke saare runs chupchaap ruk jaayenge; exception sirf `ScheduledFuture.get()` se milega
- JVM exit kar jaayegi
@answer 3
@explain Javadoc: execution exception phenke toh subsequent executions suppressed hote hain aur future exceptionally complete hota hai. Na log, na retry. Isliye periodic task ki body hamesha `try/catch` mein.
:::

::: quiz
@q Ek I/O-bound service: 8 cores, har task mein ~80 ms wait (DB/HTTP) aur ~20 ms CPU. Formula `cores × (1 + wait/compute)` se starting pool size?
@options
- 8
- 9
- 40
- 160
@answer 3
@explain 8 × (1 + 80/20) = 8 × 5 = 40. Ye sirf starting point hai; downstream limits (jaise DB connection pool) aur load test se final number tay karo.
:::

::: quiz
@q Single-thread pool ka task usi pool mein ek naya task submit karta hai aur uska `future.get()` (bina timeout) karta hai. Kya hoga?
```java nocheck
ExecutorService pool = Executors.newSingleThreadExecutor();
Future<String> outer = pool.submit(() -> {
    Future<String> inner = pool.submit(() -> "x");
    return inner.get();
});
outer.get();
```
@options
- "x" turant milega
- `RejectedExecutionException`
- Deadlock: outer ek-matra thread pakad ke inner ka wait karta hai, inner queue mein thread ka
- Inner task caller thread pe chal jaayega
@answer 3
@explain Thread starvation deadlock: koi lock nahi, par inner task ko chalne ke liye thread chahiye aur woh thread outer ke `get()` mein atka hai. Fix: alag pool, `CompletableFuture` composition, ya `get` pe timeout.
:::
