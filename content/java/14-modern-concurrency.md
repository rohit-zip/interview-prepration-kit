# Modern concurrency: virtual threads, scoped values, structured concurrency

Multithreading track mein ye teeno features andar tak khole gaye hain: carriers, pinning, JFR aur Spring Boot [chapter 13](#/topic/mt-13) mein, `ScopedValue` vs `ThreadLocal` [chapter 12](#/topic/mt-12) mein, aur `StructuredTaskScope` ka fan-out demo [CompletableFuture chapter](#/topic/mt-08) mein. Ye chapter unka **language aur platform view** hai, jo "modern Java" round mein expect hota hai: concurrency 1.0 se 25 tak kyun badli, Loom kya chahta tha, teeno features ka API aur rules (kya final, kya preview), `CompletableFuture` vs blocking code ka naya decision, Spring Boot migration checklist, aur interview ke sawaal aur traps. Har example JDK 25 (Temurin 25.0.5) pe chalaya gaya hai; preview API wale `--enable-preview` ke saath.

## Java concurrency ka safar: 1.0 se 25 tak

| Version | Kya aaya | Kya solve hua | Kya kami reh gayi |
|---|---|---|---|
| 1.0 | `Thread`, `Runnable`, `synchronized`, `wait`/`notify` | Threads aur monitors seedha language mein | Har task ek OS thread; low-level, galti karna aasaan |
| 5 | `java.util.concurrent` (JSR 166): `ExecutorService`, `Future`, `Callable`, locks, atomics, concurrent collections; naya memory model (JSR 133) | Thread pools: threads reuse, task aur thread alag | `Future.get()` block karta hai, results compose nahi hote |
| 7 | `ForkJoinPool` (work-stealing), `Phaser` | Divide-and-conquer CPU kaam saare cores pe | Sirf CPU-bound recursive kaam ke liye |
| 8 | `CompletableFuture`, parallel streams, `StampedLock`, `LongAdder` | Non-blocking composition: `thenCompose`, `allOf`, `exceptionally` | Callback style, toote stack traces, `ThreadLocal` context har hop pe kho jaata hai |
| 9 | `Flow` (Reactive Streams interfaces), CF ke `orTimeout`/`completeOnTimeout`, `VarHandle` | Reactive Streams spec (jis pe Reactor, RxJava bane hain) ke standard JDK interfaces, backpressure ke saath | Reactive poora stack non-blocking maangta hai, seekhna mushkil |
| 21 | Virtual threads final (JEP 444), `Thread.Builder`, `newVirtualThreadPerTaskExecutor()` | Blocking code sasta: lakhon threads | `synchronized` ke andar blocking pe pinning |
| 24 | JEP 491: `synchronized` bina pinning ke | Purana `synchronized` code virtual threads pe theek | Native frames aur class initializer ab bhi pin karte hain |
| 25 (LTS) | `ScopedValue` final (JEP 506) | Immutable, bounded context sharing | Cross-thread inheritance sirf structured forks mein |
| 25 (LTS) | `StructuredTaskScope` fifth preview (JEP 505) | Subtasks ki lifetime, cancellation aur errors ek block mein | Preview hai: `--enable-preview` chahiye, API badal sakti hai |

Beech ka ek step bhi yaad rakho: Java 19 mein virtual threads ka pehla preview aaya, aur `ExecutorService` `AutoCloseable` bana (`close()` submitted tasks ka intezaar karta hai). Isi wajah se is chapter ke saare examples executor ko try-with-resources mein rakhte hain.

Pattern dekho. Java 5 se 9 tak har feature ek hi fact ke around kaam kar raha tha: **platform thread mehenga hai** (OS thread, MBs ka stack, kernel scheduling). Pools ne threads ki ginti limit ki, aur CF aur reactive ne thread ko wait karne hi nahi diya. Loom ne root cause hi badal diya: thread ko sasta bana do, toh workarounds ki zaroorat kam ho jaati hai.

## Project Loom: goal kya tha

Project Loom OpenJDK ka project hai. Uska goal ek line mein: **thread-per-request style ka seedha blocking code likho, aur async code jaisi scalability pao.** Isse teen cheezein nikli:

1. **Virtual threads**: thread itna sasta ki har task ko apna thread mile (Java 21 mein final).
2. **Structured concurrency**: concurrent subtasks ki lifetime ek code block se bandhi ho (Java 25 mein abhi preview).
3. **Scoped values**: context ko threads ke beech safely aur saste mein share karna (Java 25 mein final).

Design ka sabse important decision: **koi naya keyword nahi.** C# aur JavaScript mein async code ke liye `async`/`await` hai, Kotlin mein `suspend`. Aisa function aam taur pe sirf doosre async function se hi call hota hai, toh codebase do "rangon" mein bant jaata hai (ise *function coloring* kehte hain). Loom ne ye kaam JDK ke andar kiya: `Thread.sleep`, socket read/write, `BlockingQueue.take`, `ReentrantLock.lock` jaise blocking points virtual thread pe chalte waqt OS thread ko block nahi karte, balki virtual thread ko park karke carrier free kar dete hain. Tumhara code aur tumhari purani libraries waise hi chalti hain jaise pehle chalti thi.

::: interview
"Loom kya hai?" pe teen line bolo: "Loom ka goal hai simple blocking code ko async jaisi scalability dena. Virtual threads Java 21 mein final hue aur Java 24 mein `synchronized` wala pinning fix aaya. Java 25 LTS mein `ScopedValue` final hai aur `StructuredTaskScope` abhi preview mein hai. Koi naya keyword nahi hai, `java.lang.Thread` hi hai, isliye existing code aur libraries bina rewrite ke faayda uthati hain."
:::

## Virtual threads: language aur API ki nazar se

Virtual thread ke liye na naya keyword hai na nayi class: wo `java.lang.Thread` ka hi instance hai. Naye sirf banane ke tareeke hain:

| API | Kya karta hai |
|---|---|
| `Thread.ofVirtual()` | `Thread.Builder.OfVirtual` deta hai: `name(n)`, `name(prefix, start)`, `uncaughtExceptionHandler(h)`, `inheritInheritableThreadLocals(b)`, phir `start(r)`, `unstarted(r)` ya `factory()` |
| `Thread.ofPlatform()` | Wahi builder platform threads ke liye; isme `daemon()`, `priority()`, `group()`, `stackSize()` bhi hain |
| `Thread.startVirtualThread(r)` | Shortcut: unnamed virtual thread turant start |
| `Executors.newVirtualThreadPerTaskExecutor()` | Har `submit` pe naya virtual thread; ye pool nahi hai |
| `Executors.newThreadPerTaskExecutor(factory)` | Wahi, par tumhari `ThreadFactory` se (jaise naam wale threads) |
| `thread.isVirtual()` | Virtual hai ya platform |

Builder ke do chhote rules Javadoc mein likhe hain: `Thread.Builder` **thread-safe nahi** hai (ek builder ko kai threads se mat chalao), par uska `factory()` thread-safe hai. Aur `OfVirtual` mein `daemon()`, `priority()` jaise methods hain hi nahi, kyunki virtual threads pe ye cheezein fixed hain.

### Kya same rehta hai, kya badalta hai

| Same (platform thread jaisa) | Badla hua |
|---|---|
| `Thread.currentThread()` virtual thread hi lautata hai, carrier nahi | Hamesha daemon; `setDaemon(false)` pe `IllegalArgumentException` |
| `interrupt()`, `join()`, `sleep()`, `InterruptedException` | Priority fixed `NORM_PRIORITY` (5); `setPriority` ka asar nahi |
| `ThreadLocal`, `InheritableThreadLocal`, uncaught exception handler | Default naam khaali string `""` |
| `synchronized`, `ReentrantLock`, `java.util.concurrent` ke saare tools | Time slicing ki guarantee nahi: jo thread CPU pe ghoomta rahe aur block na ho, wo carrier nahi chhodta |
| Normal stack traces, debugger mein step-by-step | `Thread.getAllStackTraces()`, `ThreadMXBean` aur `jstack` sirf platform threads dikhate hain; virtual threads ke liye `jcmd <pid> Thread.dump_to_file` |
| | Pool nahi kiye jaate: ek task = ek thread |

Ek compact example jo "same API" wali baat dikhata hai:

```java
import java.util.concurrent.*;

public class SameThreadApi {
    static final ThreadLocal<String> TENANT = new ThreadLocal<>();

    public static void main(String[] args) throws Exception {
        Thread.Builder builder = Thread.ofVirtual()
                .name("sync-", 1)                                     // sync-1, sync-2, ...
                .uncaughtExceptionHandler((t, e) -> System.out.println(t.getName() + " died: " + e.getMessage()));

        Thread sleeper = builder.start(() -> {                        // interrupt + join: same as platform
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException e) {
                System.out.println(Thread.currentThread().getName() + " interrupted");
            }
        });
        sleeper.interrupt();
        sleeper.join();

        Thread failing = builder.start(() -> {                        // ThreadLocal + uncaught handler: same
            TENANT.set("acme");
            Thread me = Thread.currentThread();                       // the virtual thread, never the carrier
            System.out.printf("%s virtual=%b daemon=%b priority=%d%n",
                    me.getName(), me.isVirtual(), me.isDaemon(), me.getPriority());
            throw new IllegalStateException("tenant " + TENANT.get() + " not found");
        });
        failing.join();

        ThreadFactory factory = Thread.ofVirtual().name("report-", 0).factory();   // thread-safe factory
        try (ExecutorService exec = Executors.newThreadPerTaskExecutor(factory)) {  // one new thread per task
            Future<String> a = exec.submit(() -> Thread.currentThread().getName());
            Future<String> b = exec.submit(() -> Thread.currentThread().getName());
            System.out.println(a.get() + " " + b.get());
        }
    }
}
```

Output (teeno runs mein same, kyunki har print ke baad `join` ya `get` hai):

```text
sync-1 interrupted
sync-2 virtual=true daemon=true priority=5
sync-2 died: tenant acme not found
report-0 report-1
```

`sync-1`, `sync-2` builder ke counter se aaye (har thread ke baad counter badhta hai), aur `factory()` ne apni copy ka counter `report-0` se chalaya. Interrupt, join, `ThreadLocal` aur uncaught handler bilkul platform thread jaise chale. Carriers, mount/unmount, 1 lakh threads ka demo, pinning, JFR aur Spring Boot [chapter 13](#/topic/mt-13) mein hain; pools vs `newVirtualThreadPerTaskExecutor` [chapter 6](#/topic/mt-06) mein.

## Scoped values: `ThreadLocal` ki teen kamiyon ka jawab

`ThreadLocal` Java 1.2 se hai aur request context (user, tenant, request id) ka standard tareeka raha hai. Scoped values wala JEP uski teen design kamiyan ginata hai:

| Kami | `ThreadLocal` | `ScopedValue` (Java 25 mein final, JEP 506) |
|---|---|---|
| **Mutability** | Koi bhi code kabhi bhi `set()` kar sakta hai; data kahan badla, trace karna mushkil | `set()` hai hi nahi; callee sirf nested scope mein rebind kar sakta hai |
| **Lifetime** | `remove()` ya thread ki maut tak; pool mein `remove()` bhoole toh agli request tak leak | `run`/`call` ka block khatam, binding khatam, exception aaye tab bhi |
| **Inheritance** | `InheritableThreadLocal` har child thread pe values copy karta hai; lakhon virtual threads pe mehenga | `StructuredTaskScope` ke forks parent ki bindings bina copy ke dekhte hain |

API chhota hai. `ScopedValue.newInstance()` se key banao (aam taur pe `private static final`). `ScopedValue.where(KEY, value)` ek `Carrier` deta hai; `.where(...)` se aur bindings jod sakte ho, phir `.run(Runnable)` ya `.call(op)` (`call` result lautata hai aur checked exception bhi phenk sakta hai). Padhne ke liye `get()` (unbound pe `NoSuchElementException`), `isBound()`, `orElse(other)` (yahan `other` null nahi ho sakta) aur `orElseThrow(supplier)` hain. Bind ki hui value khud `null` ho sakti hai. JDK docs ki salah: kai values bhejni hon toh unhe ek `record` mein daalo aur ek hi `ScopedValue` bind karo.

```java
public class RequestScope {
    record Ctx(String requestId, String tenant) {}                 // one immutable record, one ScopedValue

    static final ScopedValue<Ctx> CTX = ScopedValue.newInstance();

    static String repository(String sql) {                         // deep in the stack, no ctx parameter
        Ctx c = CTX.orElseThrow(() -> new IllegalStateException("no request context"));
        return sql + " /* " + c.requestId() + ", tenant=" + c.tenant() + " */";
    }

    static String handle(String requestId, boolean fail) throws Exception {
        return ScopedValue.where(CTX, new Ctx(requestId, "acme")).call(() -> {   // call() can throw checked
            String q = repository("SELECT * FROM orders");
            if (fail) throw new java.io.IOException("payment gateway timeout");
            return q;
        });
    }

    public static void main(String[] args) {
        try {
            System.out.println(handle("req-1", false));
            handle("req-2", true);
        } catch (Exception e) {
            System.out.println("failed: " + e.getMessage());
        }
        System.out.println("after both requests: bound = " + CTX.isBound());   // unbound even after the exception
        try {
            repository("SELECT 1");
        } catch (IllegalStateException e) {
            System.out.println("outside a scope: " + e.getMessage());
        }
    }
}
```

Output (`java RequestScope.java`, koi flag nahi):

```text
SELECT * FROM orders /* req-1, tenant=acme */
failed: payment gateway timeout
after both requests: bound = false
outside a scope: no request context
```

`repository` ko parameter ke bina context mila. `req-2` ke checked exception ke baad bhi binding apne aap hat gayi, bina kisi `finally { remove(); }` ke. Aur scope ke bahar galat jagah se padhna turant pakda gaya.

`ThreadLocal` khatam nahi hua: per-thread mutable cache, callee se caller ko value lautana, aur Spring ka transaction/security context ya MDC aaj bhi uspe hain. `ScopedValue` caller se callee tak **one-way, immutable** context ke liye hai. Leaks, executor tasks mein re-bind aur nested rebinding ka demo [chapter 12](#/topic/mt-12) mein hai.

## Structured concurrency (Java 25 mein preview)

### Idea: subtasks ek tree, lexical scope se bandhe

`ExecutorService.submit()` ke baad task ki lifetime kisi code block se bandhi nahi hoti. Method ne do tasks submit kiye, ek ka `get()` throw hua aur method nikal gaya, toh doosra task chalta rehta hai (leak). Sibling ko cancel karna tumhari zimmedari hai, aur thread dump se pata nahi chalta kaunsa thread kis request ka hai.

Sequential code mein method call ki lifetime caller ke andar hoti hai. Structured concurrency yahi rule concurrent subtasks pe lagati hai: subtasks ek **lexical scope** (try-with-resources block) ke andar fork hote hain, aur block se nikalne se pehle saare khatam hote hain. Kisi subtask ke andar naya scope khule toh ek **tree** banta hai:

```mermaid
flowchart TD
    R["request thread: scope checkout"] --> A["subtask: fetchCart"]
    R --> B["subtask: price"]
    B --> P["nested scope pricing, owner = price subtask"]
    P --> C["subtask: coupons"]
    P --> D["subtask: tax"]
```

Is structure se chaar guarantees milti hain:

1. **Koi leak nahi**: `close()` tab tak return nahi karta jab tak scope ke saare threads khatam na ho jaayein.
2. **Cancellation**: policy ke hisaab se ek failure (ya pehli success, ya timeout) pe baaki subtasks interrupt ho jaate hain.
3. **Error propagation**: `join()` `FailedException` phenkta hai, aur uska cause subtask ka asli exception hota hai.
4. **Observability**: thread dump mein scopes parent-child containers ki tarah dikhte hain (neeche dekhoge).

### Status aur API shape (Java 25)

Java 19-20 mein ye incubator tha, 21 se preview hai, aur Java 25 mein **fifth preview** (JEP 505) hai: `javac --release 25 --enable-preview` aur `java --enable-preview` dono pe flag chahiye, aur agle release mein API badal sakti hai. Java 25 mein shape bhi badla: ab `StructuredTaskScope.open()` + `Joiner` hai, aur Java 21-24 wala `new StructuredTaskScope.ShutdownOnFailure()` compile nahi hota. Online ke purane examples pe bharosa mat karo.

- `open()`: default policy hai "sab succeed karein, pehla failure baaki sab cancel kare". Isme `join()` `null` lautata hai.
- `open(joiner)` aur `open(joiner, cfg -> cfg.withTimeout(d).withName(n).withThreadFactory(f))`: policy aur configuration badalne ke liye. Thread factory na do toh har fork ek naya unnamed **virtual thread** hota hai.
- `fork(Callable)` / `fork(Runnable)` ek `Subtask` lautata hai: `state()` (`UNAVAILABLE`, `SUCCESS`, `FAILED`), `get()`, `exception()`.
- Rules: `fork`, `join` aur `close` sirf **owner thread** (jisne scope open kiya) call kar sakta hai, warna `WrongThreadException`. `join` ke baad `fork` nahi hota, `join` sirf ek baar hota hai, aur `Subtask.get()` sirf `join` ke baad chalta hai.

| Joiner | `join()` kya lautata hai | Scope kab cancel hota hai |
|---|---|---|
| `awaitAllSuccessfulOrThrow()` (yahi `open()` ka default) | `null` | Pehle failure pe |
| `allSuccessfulOrThrow()` | `Stream<Subtask<T>>`, fork ke order mein | Pehle failure pe |
| `anySuccessfulResultOrThrow()` | Pehle successful subtask ka result | Pehli success pe |
| `awaitAll()` | `null` | Kabhi nahi; har subtask ka `state()` khud dekho |
| `allUntil(predicate)` | `Stream<Subtask<T>>` | Jab predicate `true` lautaye |

Default joiner wala fan-out aur failure demo [chapter 8](#/topic/mt-08) mein hai. Yahan do doosri policies dekhte hain. Pehli hai "hedged request": same call do replicas ko bhejo aur jo pehle jawab de wo jeete. Doosri hai "sab chahiye, par deadline ke andar":

```java
import java.time.Duration;
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.Joiner;
import java.util.concurrent.StructuredTaskScope.Subtask;

public class HedgedLookup {                    // PREVIEW API in Java 25: compile and run with --enable-preview
    static final long START = System.nanoTime();

    static long ms() { return (System.nanoTime() - START) / 1_000_000; }

    static String call(String name, long latencyMs) throws InterruptedException {
        try {
            Thread.sleep(latencyMs);                                    // stands in for a remote call
            return name;
        } catch (InterruptedException e) {
            System.out.println(ms() + " ms: " + name + " cancelled");
            throw e;
        }
    }

    public static void main(String[] args) throws Exception {
        // Policy 1: same request to two replicas, first success wins, the loser is interrupted
        String winner;
        try (var scope = StructuredTaskScope.open(Joiner.<String>anySuccessfulResultOrThrow())) {
            scope.fork(() -> call("mumbai", 300));
            scope.fork(() -> call("singapore", 80));
            winner = scope.join();                                      // join() returns the winning result
        }                                                               // close() waits for the loser to finish
        System.out.println(ms() + " ms: winner = " + winner);

        // Policy 2: everything must succeed within 150 ms, or the whole thing fails
        try (var scope = StructuredTaskScope.open(Joiner.<String>allSuccessfulOrThrow(),
                cfg -> cfg.withTimeout(Duration.ofMillis(150)))) {
            scope.fork(() -> call("profile", 50));
            scope.fork(() -> call("orders", 1000));
            System.out.println(scope.join().map(Subtask::get).toList());
        } catch (StructuredTaskScope.TimeoutException e) {
            System.out.println(ms() + " ms: timed out, no subtask left running");
        }
    }
}
```

Sample output (`java --enable-preview --source 25 HedgedLookup.java`; lines ka order har run mein same tha, sirf ms thode badalte hain):

```text
97 ms: mumbai cancelled
99 ms: winner = singapore
253 ms: orders cancelled
253 ms: timed out, no subtask left running
```

`singapore` ~80 ms pe jeeta (baaki time JVM startup ka hai) aur 300 ms wali `mumbai` usi waqt interrupt hui. "cancelled" line `winner` se pehle aayi, kyunki `close()` loser ke khatam hone ka intezaar karta hai. Doosre scope mein 150 ms pe timeout laga, `orders` interrupt hui, aur `join()` ne `TimeoutException` phenka; catch block tak koi subtask zinda nahi bacha. CF mein yahi `anyOf` + `orTimeout` + manual cancel se karna padta, aur CF ka `cancel` chalta kaam rokta bhi nahi.

::: warn
Cancellation ka matlab **interrupt** hai. Jo subtask interrupt pe dhyan nahi deta (CPU loop, ya aisi blocking call jo interruptible nahi hai), wo cancel hone ke baad bhi chalta rahega, aur `close()` uska intezaar karega. Subtasks ko interrupt-friendly likho.
:::

### Thread dump mein tree

`jcmd <pid> Thread.dump_to_file -format=json <file>` mein har scope ek thread container banta hai (`withName` se diya naam dikhta hai), aur nested scope ka `parent` bahar wala scope hota hai. Diagram jaisa do-level program (`checkout`, aur uske ek subtask ke andar `pricing`) chala ke liye gaye dump ka hissa, kuch fields hata ke:

```text
"container": "checkout/jdk.internal.misc.ThreadFlock$ThreadContainerImpl@18aab142",
"parent": "<root>",
"owner": "3",
"threads": [ {"tid": "26", "virtual": true, ...}, {"tid": "28", "virtual": true, ...} ]

"container": "pricing/jdk.internal.misc.ThreadFlock$ThreadContainerImpl@6609698e",
"parent": "checkout/jdk.internal.misc.ThreadFlock$ThreadContainerImpl@18aab142",
"owner": "28",
"threads": [ {"tid": "31", "virtual": true, ...} ]
```

`checkout` ka owner `3` (main) hai, aur `pricing` ka owner `28` khud `checkout` ka subtask hai: request ka poora tree dump mein dikhta hai, jo shared executor pool kabhi nahi dikhata.

## CompletableFuture ya blocking code: decision ab kaise badla

Java 8-17 mein rule tha "server code mein blocking bura hai", kyunki blocked platform thread mehenga tha. Java 21+ pe virtual thread ka block hona sasta hai, toh ab sawaal "blocking ya non-blocking" ka nahi, **"kaam kaisa hai"** ka hai:

| Workload | Java 8-17 mein default | Java 21/25 pe default | Kyun |
|---|---|---|---|
| CPU-bound (hashing, image resize, bada JSON) | Cores-sized fixed pool, `ForkJoinPool`, parallel streams | Wahi; virtual threads se faayda nahi | Cores utne hi hain, aur time slicing nahi hai |
| Ek request ke andar I/O fan-out (3-4 services) | CF chain (`supplyAsync` + `thenCombine`/`allOf`) bounded pool pe | Virtual threads + blocking calls; preview chala sakte ho toh `StructuredTaskScope` | Seedha code, normal `try/catch` aur stack traces; scope se cancellation free |
| Bahut saari concurrent blocking requests (web server) | Bada Tomcat pool, ya WebFlux rewrite | `spring.threads.virtual.enabled=true` | Thread-per-request phir se scalable |
| Streaming aur backpressure (SSE, event streams) | Reactor/WebFlux (`Flow` interfaces) | Abhi bhi Reactor | Virtual threads backpressure operators nahi dete |
| API khud CF deti hai, ya result kisi event se aata hai (Kafka reply, WebSocket ack) | CF | CF (chaho toh virtual-thread executor ke saath) | `complete()` aur callbacks hi natural fit hain |
| Legacy Java 8-17 codebase | CF + bounded pools | Upgrade tak wahi | 21 se pehle virtual threads hain hi nahi |

Ek line mein: naye request/response code mein **pehle blocking code virtual threads pe socho**. CF tab lo jab API khud async ho ya composition hi requirement ho, aur CPU kaam alag platform pool pe bhejo. Ek gotcha yaad rakho: `CompletableFuture.supplyAsync(task)` bina executor ke Java 25 pe bhi common `ForkJoinPool` ke **platform** threads pe chalta hai, chahe caller virtual thread ho (Trap 2). Teeno styles ka side-by-side comparison (errors, stack traces, cancellation) [chapter 8](#/topic/mt-08) mein hai.

## Spring Boot service migrate karna: kya check karein

Switch ek property ka hai (Boot 3.2+, Java 21+):

```properties
spring.threads.virtual.enabled=true
# virtual threads are daemon: keep the JVM alive in apps with only scheduled jobs
spring.main.keep-alive=true
```

Property on karna aasaan hai; asli kaam pehle ki checking hai, is order mein:

1. **JDK version.** Java 21-23 pe `synchronized` ke andar blocking (I/O, `wait()`) carrier pin karta hai: hot paths aur purani libraries (JDBC drivers, HTTP clients) check karo, ya seedha 24+/25 pe jao (Boot 4 docs bhi 24+ recommend karte hain). Java 25 pe bhi native frames aur `static {}` initializer ke andar blocking pin karte hain.
2. **`ThreadLocal` audit.** Per-thread caches (`SimpleDateFormat`, buffers, `ObjectMapper`) ab per-request ban jaate hain, aur bade values lakhon threads se multiply hote hain. `-Djdk.traceVirtualThreadLocals` se dhoondho; naye request context ke liye `ScopedValue`.
3. **Asli limit ab connection pool hai.** Pehle Tomcat ke 200 threads natural back-pressure the; ab line seedha HikariCP (default 10 connections) pe lagti hai. Pool DB capacity ke hisaab se rakho, `@Transactional` ke andar remote calls mat karo, aur downstream pe `Semaphore` ya Spring Framework 7 ka `@ConcurrencyLimit` lagao ([HikariCP chapter](#/topic/spring-10)).
4. **Pools hatao, limits nahi.** `newFixedThreadPool(n, Thread.ofVirtual().factory())` concurrency ko n pe atka deta hai; limit resource pe lagao.
5. **CPU-heavy `@Async` kaam.** Property on hone pe `applicationTaskExecutor` virtual threads wala `SimpleAsyncTaskExecutor` ban jaata hai; CPU kaam ke liye alag platform `ThreadPoolTaskExecutor` bean rakho.
6. **Observability.** Threads ko naam do, JFR ka `jdk.VirtualThreadPinned` event dekho, dumps ke liye `Thread.dump_to_file` lo.
7. **Load test pehle aur baad mein**: p99 latency, DB pool wait time, heap.

Har point ka detail aur demo [chapter 13](#/topic/mt-13) ke pinning aur Spring sections mein hai.

## Interviewers Loom ke baare mein kya poochte hain

**"Virtual threads purane green threads jaise hi toh nahi?"** Shuruaati JVMs ke green threads M:1 the: saare Java threads ek OS thread pe, toh multi-core ka faayda nahi aur ek blocking syscall sabko rok deti thi. Virtual threads M:N hain: carriers cores jitne, aur blocking JDK calls carrier free kar deti hain.

**"Kotlin coroutines ya async/await se kya farak hai?"** Wahan `suspend`/`async` ka rang poori call chain mein phailta hai. Virtual threads mein naya keyword ya API nahi, purani blocking libraries bina badle chalti hain. Trade-off: suspension points code mein dikhte nahi.

**"Virtual threads se response time kam hoga?"** Nahi. Latency wahi rahegi, throughput badhta hai. CPU-bound kaam mein koi faayda nahi.

**"Toh reactive (WebFlux) ab bekaar hai?"** Request/response services ke liye zyada tar teams ko ab reactive ki complexity nahi chahiye. Streaming, backpressure aur already non-blocking stacks ke liye wo ab bhi sahi tool hai.

**"Virtual threads hain hi, toh structured concurrency kyun?"** Virtual threads threads ko sasta banate hain, organise nahi karte. Scope guarantee deta hai: block ke bahar koi subtask zinda nahi, failure pe siblings cancel, dump mein tree.

**"ScopedValue ThreadLocal ko replace kar dega?"** One-way, immutable request context ke liye haan; per-thread mutable state aur existing frameworks ke liye `ThreadLocal` rahega.

**"CompletableFuture deprecated ho gaya?"** Nahi. Async APIs aur event-driven completion ke liye wo sahi tool hai, bas har fan-out ka default nahi raha.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Har snippet JDK 25 pe chalaya gaya hai.

### Trap 1: virtual thread ke andar `new Thread()`

```java
public class JTrap1 {
    public static void main(String[] args) throws Exception {
        Thread.ofVirtual().start(() -> {
            Thread flusher = new Thread(() -> {
                try { Thread.sleep(200); } catch (InterruptedException e) { return; }
                System.out.println("buffer flushed");
            });
            flusher.start();
            System.out.println("virtual=" + flusher.isVirtual() + " daemon=" + flusher.isDaemon());
        }).join();
        System.out.println("main done");
    }
}
```

**Answer: `virtual=false daemon=true`, phir `main done`; `buffer flushed` kabhi nahi (paanch runs mein ek baar bhi nahi).** `new Thread()` hamesha **platform** thread banata hai, par daemon status parent se inherit karta hai, aur virtual parent hamesha daemon hai. `main` khatam hote hi JVM exit hua aur flush gayab. Ye bug tab aata hai jab request code (ab virtual thread pe) background thread start kare. Fix: `Thread.ofPlatform().daemon(false).start(...)` (bina `daemon(...)` ke builder bhi parent se inherit karta hai), ya better, managed executor.

### Trap 2: `supplyAsync` aur virtual threads

```java
import java.util.concurrent.*;

public class JTrap2 {
    static String where() {
        Thread t = Thread.currentThread();
        return (t.isVirtual() ? "virtual" : "platform") + " (" + t.getName() + ")";
    }

    public static void main(String[] args) throws Exception {
        Thread.ofVirtual().start(() -> {
            System.out.println("caller:      " + where());
            System.out.println("supplyAsync: " + CompletableFuture.supplyAsync(JTrap2::where).join());
            try (ExecutorService vexec = Executors.newVirtualThreadPerTaskExecutor()) {
                System.out.println("with vexec:  " + CompletableFuture.supplyAsync(JTrap2::where, vexec).join());
            }
        }).join();
    }
}
```

**Answer:**

```text
caller:      virtual ()
supplyAsync: platform (ForkJoinPool.commonPool-worker-1)
with vexec:  virtual ()
```

Executor na do toh CF ka default common `ForkJoinPool` hai, aur Java 25 pe bhi ye nahi badla. Usme blocking I/O daaloge toh thode se platform threads block honge, aur common pool parallel streams ke saath shared bhi hai. Blocking kaam ke liye executor explicitly do. (Worker ka number run ke hisaab se badal sakta hai.)

### Trap 3: `join()` se pehle `get()`

```java
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.Subtask;

public class JTrap3 {
    static int price() throws InterruptedException { Thread.sleep(100); return 499; }

    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open()) {
            Subtask<Integer> price = scope.fork(JTrap3::price);
            System.out.println("price = " + price.get());
            scope.join();
        }
    }
}
```

**Answer: `IllegalStateException: join not called`, saath mein suppressed `IllegalStateException: Owner did not join after forking`.** `Subtask` `Future` nahi hai: `get()` wait nahi karta, sirf `join()` ke baad chalta hai. Exception ki wajah se `join()` tak pahunche hi nahi, toh `close()` ne bhi shikayat ki. Sahi order: fork, fork, `join()`, phir `get()`.

### Trap 4: scope ke baad `ScopedValue` bind karna

```java
import java.util.concurrent.*;

public class JTrap4 {
    static final ScopedValue<String> TENANT = ScopedValue.newInstance();

    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open()) {
            ScopedValue.where(TENANT, "acme").run(() ->
                    scope.fork(() -> "report for " + TENANT.get()));
            scope.join();
        } catch (StructureViolationException e) {
            System.out.println("StructureViolationException: " + e.getMessage());
        }
    }
}
```

**Answer: `StructureViolationException: Scoped value bindings have changed`.** Scope open hote waqt current bindings capture karta hai, aur har `fork` pe bindings wahi honi chahiye. Yahan binding scope ke **andar** bani, jiski lifetime scope se chhoti hai, toh structure toot gaya. Fix: pehle bind karo, phir scope kholo: `ScopedValue.where(TENANT, "acme").call(() -> { try (var scope = StructuredTaskScope.open()) { ... } })`. Is order mein fork ne `report for acme` diya.

### Trap 5: `awaitAll()` aur failed subtask

```java
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.Joiner;
import java.util.concurrent.StructuredTaskScope.Subtask;

public class JTrap5 {
    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open(Joiner.<String>awaitAll())) {
            Subtask<String> sms = scope.fork(() -> { throw new IllegalStateException("SMS gateway down"); });
            Subtask<String> mail = scope.fork(() -> "mail sent");
            scope.join();
            System.out.println(mail.state() + " " + sms.state());
            System.out.println(sms.get());
        }
    }
}
```

**Answer: `SUCCESS FAILED`, phir `IllegalStateException: Result is unavailable or subtask did not complete successfully`.** `awaitAll()` failure pe na scope cancel karta hai na `join()` se throw karta hai; ye best-effort fan-out (jaise notifications) ki policy hai. `get()` se pehle `state()` check karna tumhari zimmedari hai; failed subtask ka exception `sms.exception()` deta hai.

### Trap 6: subtask ke andar se fork

```java
import java.util.concurrent.*;

public class JTrap6 {
    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open()) {
            scope.fork(() -> {
                scope.fork(() -> "inner");                  // forking from a subtask's thread
                return "outer";
            });
            scope.join();
        } catch (StructuredTaskScope.FailedException e) {
            System.out.println("FailedException, cause: " + e.getCause());
        }
    }
}
```

**Answer: `FailedException, cause: java.lang.WrongThreadException: Current thread not owner`.** Sirf owner thread fork kar sakta hai. Subtask ka `fork` fail hua, outer subtask fail hua, aur default policy ne `join()` se `FailedException` phenka. Subtask ko apne children chahiye toh wo **apna nested scope** khole; isi se diagram wala tree banta hai.

::: card
@q Java concurrency 1.0 se 25 tak kaise evolve hui, ek minute mein?
@a 1.0: `Thread`, `Runnable`, `synchronized`, `wait/notify`. 5: `java.util.concurrent` (executors, `Future`, locks, atomics, concurrent collections) aur naya JMM. 7: `ForkJoinPool`. 8: `CompletableFuture`, parallel streams. 9: `Flow` (reactive interfaces). 21: virtual threads final. 24: JEP 491, `synchronized` bina pinning. 25 LTS: `ScopedValue` final, `StructuredTaskScope` abhi preview. 5 se 9 tak sab "thread mehenga hai" ke workarounds the; Loom ne thread ko hi sasta kar diya.
:::

::: card
@q Project Loom ka goal kya tha aur usne kya deliver kiya?
@a Goal: thread-per-request style ka simple blocking code, async jaisi scalability ke saath. Teen deliverables hain: virtual threads (Java 21 final), scoped values (Java 25 final) aur structured concurrency (Java 25 mein preview). Koi naya keyword nahi hai; JDK ke blocking points (sleep, sockets, locks, queues) andar se badle gaye taaki virtual thread park ho aur carrier free ho jaaye.
:::

::: card
@q Virtual threads aur async/await (ya Kotlin coroutines) mein design ka farak kya hai?
@a async/await aur `suspend` functions code ko do "rangon" mein baant dete hain (function coloring): async function aam taur pe async se hi call hota hai, aur ye rang poori chain mein phailta hai. Virtual threads mein na naya keyword hai na nayi API, wahi `Thread` aur wahi blocking calls hain, toh purani libraries bina badle chalti hain. Keemat ye hai ki suspension points code mein dikhte nahi, aur pinning jaise runtime cases samajhne padte hain.
:::

::: card
@q Virtual threads green threads se kaise alag hain?
@a Purane green threads M:1 the: saare Java threads ek OS thread pe chalte the, toh multi-core ka faayda nahi milta tha aur ek blocking syscall sabko rok deti thi. Virtual threads M:N hain: carriers ka `ForkJoinPool` cores jitna bada hota hai, aur blocking JDK calls virtual thread ko unmount karke carrier doosre thread ko de dete hain.
:::

::: card
@q Virtual thread banane ke API kaun se hain?
@a `Thread.ofVirtual()` builder (`name`, `name(prefix, start)`, `uncaughtExceptionHandler`, `inheritInheritableThreadLocals`, phir `start`/`unstarted`/`factory`), `Thread.startVirtualThread(r)`, `Executors.newVirtualThreadPerTaskExecutor()` aur `Executors.newThreadPerTaskExecutor(factory)`. Check ke liye `isVirtual()` hai. Builder thread-safe nahi hai, par uski `factory()` thread-safe hai. `OfVirtual` mein `daemon()`/`priority()` methods nahi hain.
:::

::: card
@q Virtual thread pe kya platform thread jaisa hai aur kya alag?
@a Same: `currentThread()` (virtual thread hi lautata hai, carrier nahi), interrupt, join, sleep, `ThreadLocal`, uncaught handler, locks, stack traces. Alag: hamesha daemon (`setDaemon(false)` pe IAE), priority fixed 5, default naam `""`, time slicing ki guarantee nahi, `getAllStackTraces`/`jstack`/`ThreadMXBean` mein nahi dikhte (dump ke liye `jcmd Thread.dump_to_file`), aur pool nahi kiye jaate.
:::

::: card
@q Virtual thread ke andar `new Thread(r)` banaya. Wo kaisa thread hoga?
@a Platform thread, kyunki `new Thread()` aur `Thread.ofPlatform()` hamesha platform banate hain. Par wo **daemon** hoga, kyunki constructor daemon status parent se inherit karta hai aur virtual parent hamesha daemon hai. Toh JVM uska intezaar nahi karega. Non-daemon chahiye toh `Thread.ofPlatform().daemon(false)`, ya managed executor use karo.
:::

::: card
@q `ThreadLocal` ki kaun si teen kamiyan `ScopedValue` theek karta hai?
@a (1) Mutability: koi bhi kabhi bhi `set()` kar sakta hai; `ScopedValue` mein `set` hai hi nahi, sirf nested rebind. (2) Lifetime: `remove()` bhoole toh pool mein leak; `ScopedValue` binding `run`/`call` ke end pe apne aap hat jaati hai, exception pe bhi. (3) Inheritance: `InheritableThreadLocal` har child thread pe copy hota hai; `ScopedValue` `StructuredTaskScope` forks ko bina copy ke milta hai.
:::

::: card
@q `ScopedValue` ka API kya hai, aur status?
@a Java 25 mein final (JEP 506), koi flag nahi chahiye. `static final ScopedValue<T> K = ScopedValue.newInstance()`, phir `ScopedValue.where(K, v).run(...)` ya `.call(...)` (`call` result lautata hai aur checked exception phenk sakta hai). `.where()` chain karke kai bindings de sakte ho. Padhne ke liye `get()` (unbound pe `NoSuchElementException`), `isBound()`, `orElse(x)` (x null nahi ho sakta) aur `orElseThrow(...)` hain. Kai values hon toh ek record bind karo.
:::

::: card
@q Structured concurrency kya hai aur kya guarantees deti hai?
@a Concurrent subtasks ki lifetime ek lexical scope (try-with-resources) se bandhi hoti hai, jaise method call ki caller ke andar. Nested scopes milke tree banate hain. Guarantees: `close()` saare subtasks ke khatam hone ka intezaar karta hai (koi leak nahi), policy ke hisaab se failure/success/timeout pe siblings interrupt hote hain, `join()` `FailedException` mein asli cause deta hai, aur thread dump mein scopes parent-child containers dikhte hain.
:::

::: card
@q Java 25 mein `StructuredTaskScope` ka status aur API shape kya hai?
@a Fifth preview (JEP 505) hai: javac aur java dono pe `--enable-preview` chahiye, aur API aage badal sakti hai. Shape: `StructuredTaskScope.open()` (default: sab succeed karein, pehla failure cancel kare) ya `open(joiner, cfg -> cfg.withTimeout(...))`, phir `fork` → `Subtask`, phir `join()`, `get()`. Har fork default mein naya virtual thread hai. Java 21-24 wale `new ShutdownOnFailure()` examples Java 25 pe compile nahi hote.
:::

::: card
@q `StructuredTaskScope` ke Joiners kaun se hain?
@a `awaitAllSuccessfulOrThrow()` (default; `join` `null` deta hai, pehle failure pe cancel), `allSuccessfulOrThrow()` (fork order mein `Stream<Subtask>`), `anySuccessfulResultOrThrow()` (pehli success ka result, baaki cancel: hedged requests), `awaitAll()` (kabhi cancel nahi, har `state()` khud dekho) aur `allUntil(predicate)` (predicate true hone pe cancel).
:::

::: card
@q `StructuredTaskScope` ke usage rules kya hain, aur todne pe kya milta hai?
@a `fork`/`join`/`close` sirf owner thread karta hai, warna `WrongThreadException` (subtask ke andar se fork bhi isme aata hai; wahan nested scope kholo). `join` ek hi baar hota hai, aur `join` ke baad `fork` pe `IllegalStateException` milta hai. `Subtask.get()` `join` se pehle ho toh `IllegalStateException: join not called`, aur fork ke baad join na karo toh `close()` bhi ISE deta hai. Scope ke andar `ScopedValue` rebind karke fork karo toh `StructureViolationException`.
:::

::: card
@q Java 21+ pe CompletableFuture vs blocking code ka decision kaise loge?
@a Pehle kaam ka type dekho. CPU-bound: cores-sized platform pool ya ForkJoin. I/O fan-out aur thread-per-request: virtual threads pe blocking code, aur preview chal sake toh structured concurrency. Streaming/backpressure: Reactor. API khud CF deti ho ya result event se aata ho: CF. CF deprecated nahi hai, bas fan-out ka default nahi raha. Dhyan: `supplyAsync` bina executor ke common pool ke platform threads pe chalta hai.
:::

::: card
@q Spring Boot service ko virtual threads pe le jaane se pehle kya check karoge?
@a (1) JDK: 21-23 pe `synchronized` + blocking pin karta hai, toh 24+/25 better hai. (2) `ThreadLocal` caches aur bade values (`-Djdk.traceVirtualThreadLocals`). (3) HikariCP aur downstream limits, kyunki Tomcat ke 200 threads wala back-pressure ab nahi raha; `Semaphore`/`@ConcurrencyLimit` lagao. (4) Virtual threads ke custom pools hatao. (5) CPU-heavy `@Async` ke liye alag platform executor rakho. (6) JFR pinning events, thread names aur `keep-alive`. (7) Pehle aur baad mein load test.
:::

::: quiz
@q Java 25 mein kaun sa feature **bina** `--enable-preview` ke use ho sakta hai?
@options
- `StructuredTaskScope`
- `ScopedValue`
- Dono
- Dono mein se koi nahi
@answer 2
@explain `ScopedValue` Java 25 mein final hua (JEP 506). `StructuredTaskScope` abhi fifth preview (JEP 505) hai, toh compile aur run dono pe `--enable-preview` chahiye.
:::

::: quiz
@q Ye kya print karega?
```java
public class QChild {
    public static void main(String[] args) throws Exception {
        Thread.ofVirtual().start(() -> {
            Thread t = new Thread(() -> {});
            System.out.println(t.isVirtual() + " " + t.isDaemon());
        }).join();
    }
}
```
@options
- true true
- false false
- false true
- true false
@answer 3
@explain `new Thread()` hamesha platform thread banata hai, toh `isVirtual()` false hai. Par constructor daemon status parent se inherit karta hai, aur parent virtual thread hamesha daemon hota hai, toh `isDaemon()` true hai.
:::

::: quiz
@q `Thread.ofVirtual()` builder pe inme se kaun sa call compile hi nahi hoga?
@options
- `.name("worker-", 0)`
- `.uncaughtExceptionHandler(h)`
- `.daemon(false)`
- `.inheritInheritableThreadLocals(false)`
@answer 3
@explain `daemon()`, `priority()`, `group()` aur `stackSize()` sirf `Thread.Builder.OfPlatform` mein hain. Virtual threads hamesha daemon hote hain aur unki priority fixed hai, isliye `OfVirtual` mein ye methods diye hi nahi gaye.
:::

::: quiz
@q Ek hi request do replicas ko bhejni hai: jo pehle successful jawab de wo jeete, aur doosra cancel ho jaaye. Kaun sa Joiner?
@options
- `Joiner.awaitAll()`
- `Joiner.allSuccessfulOrThrow()`
- `Joiner.anySuccessfulResultOrThrow()`
- `Joiner.awaitAllSuccessfulOrThrow()`
@answer 3
@explain `anySuccessfulResultOrThrow()` pehli success pe scope cancel karta hai (baaki subtasks interrupt) aur `join()` seedha winner ka result lautata hai. Saare fail hon tabhi throw hota hai. `awaitAll()` kabhi cancel nahi karta, aur baaki dono sab subtasks ki success maangte hain.
:::

::: quiz
@q `ScopedValue.where(CTX, ctx).call(() -> { ...; throw new IOException(); })` ke baad, usi thread pe `CTX.isBound()` kya hoga?
@options
- `true`, kyunki exception ki wajah se cleanup nahi hua
- `false`, kyunki binding `call` ke end pe hat jaati hai, exception aaye tab bhi
- `NoSuchElementException`
- Depend karta hai ki thread virtual hai ya platform
@answer 2
@explain Scoped value ki binding ki lifetime `run`/`call` ka block hai. Block normally khatam ho ya exception se, binding hat jaati hai. `isBound()` kabhi throw nahi karta; `get()` unbound pe `NoSuchElementException` deta hai.
:::

::: quiz
@q Image thumbnails banane ka CPU-heavy batch job hai (koi I/O wait nahi). Java 25 pe best choice?
@options
- `Executors.newVirtualThreadPerTaskExecutor()`
- Cores ke barabar size ka platform thread pool (ya `ForkJoinPool`)
- `StructuredTaskScope` with `awaitAll()`
- `CompletableFuture.supplyAsync` with a 1000-thread pool
@answer 2
@explain CPU-bound kaam mein parallelism cores tak hi limited hai. Virtual threads ke carriers bhi cores jitne hote hain aur time slicing nahi hoti, toh koi faayda nahi milta, aur lambe CPU tasks baaki virtual threads ko rok bhi sakte hain. 1000 platform threads sirf context switching badhayenge.
:::

::: quiz
@q Ye program (`--enable-preview` ke saath) kya karega?
```java
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.Subtask;

public class QJoin {
    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open()) {
            Subtask<String> s = scope.fork(() -> "ok");
            System.out.println(s.get());
            scope.join();
        }
    }
}
```
@options
- `ok` print karega
- `get()` subtask ke khatam hone tak block karega, phir `ok`
- `IllegalStateException`, kyunki `join()` se pehle `get()` call hua
- Compile error
@answer 3
@explain `Subtask` `Future` nahi hai; `get()` wait nahi karta aur sirf owner ke `join()` ke baad valid hai. Yahan `IllegalStateException: join not called` aata hai, aur `close()` bhi suppressed ISE jodta hai ("Owner did not join after forking").
:::
