# ThreadLocal & its leaks

[Chapter 1](#/topic/mt-01) mein thread-safety ke teen raaste the: state share mat karo, immutable banao, ya synchronize karo. `ThreadLocal` pehle raaste ka sabse popular tool hai: variable ek, par har thread ki apni alag copy, toh lock ki zaroorat hi nahi. Spring ka `@Transactional`, Spring Security ka logged-in user aur tumhare logs ka correlation id, teeno isi pe chalte hain. Par thread pool ke saath galat use karo toh ek user ka data doosre user ki request mein pahunch jaata hai, aur app server mein memory leak hota hai. Is chapter mein: ThreadLocal andar se kaise kaam karta hai, real use cases, dono leaks (runnable demos ke saath), cleanup ka sahi pattern, `InheritableThreadLocal`, async code tak context le jaana, virtual threads ke saath kya badla, aur Java 25 ka `ScopedValue`. End mein 7 traps.

## ThreadLocal kya hai: ek variable, har thread ki apni copy

Office ke lockers socho. Har employee bolta hai "mera locker", naam sabke liye same hai, par andar ka saamaan har employee ka alag hai. `ThreadLocal` yahi hai: ek hi `static final` variable `USER`, par `USER.get()` har thread ko **uski apni** value deta hai. Ek thread ki value koi doosra thread na padh sakta hai na badal sakta hai, isliye na race hai na lock. Isko **thread confinement** kehte hain.

```java
import java.util.concurrent.atomic.*;

public class ThreadLocalBasics {
    static final AtomicInteger created = new AtomicInteger();

    // One StringBuilder per thread, created lazily on the first get() of each thread
    static final ThreadLocal<StringBuilder> BUFFER = ThreadLocal.withInitial(() -> {
        created.incrementAndGet();
        return new StringBuilder();
    });

    static final ThreadLocal<String> USER = new ThreadLocal<>();   // no initial value: get() returns null

    public static void main(String[] args) throws Exception {
        Runnable work = () -> {
            String me = Thread.currentThread().getName();
            USER.set(me.toUpperCase());                       // each thread writes its own copy
            for (int i = 0; i < 3; i++) BUFFER.get().append(me.charAt(0));
            System.out.println(me + " -> USER=" + USER.get() + ", BUFFER=" + BUFFER.get());
        };
        Thread a = new Thread(work, "alpha");
        Thread b = new Thread(work, "beta");
        a.start(); b.start();
        a.join(); b.join();

        System.out.println("main -> USER=" + USER.get() + ", BUFFER='" + BUFFER.get() + "'");
        System.out.println("StringBuilders created so far: " + created.get());

        BUFFER.get().append("xyz");
        BUFFER.remove();                                      // drop main's copy
        System.out.println("after remove -> BUFFER='" + BUFFER.get() + "', created=" + created.get());
    }
}
```

Sample output (alpha aur beta ki lines ka order badal sakta hai):

```text
alpha -> USER=ALPHA, BUFFER=aaa
beta -> USER=BETA, BUFFER=bbb
main -> USER=null, BUFFER=''
StringBuilders created so far: 3
after remove -> BUFFER='', created=4
```

Dono threads ne same `USER` aur same `BUFFER` variable use kiya, phir bhi `aaa` aur `bbb` mix nahi hue. `main` ne `USER` kabhi set nahi kiya, toh use `null` mila. `BUFFER` ka supplier teen baar chala (alpha, beta, main), aur `remove()` ke baad wale `get()` pe chautha builder bana.

### API ek nazar mein

| Method | Kya karta hai |
|---|---|
| `get()` | Current thread ki value. Value nahi hai toh `initialValue()` chala ke store karta hai aur wahi return karta hai |
| `set(v)` | Current thread ki value set/replace |
| `remove()` | Current thread ki entry hata deta hai. Agla `get()` phir se `initialValue()` chalayega |
| `ThreadLocal.withInitial(supplier)` | Java 8 factory: har thread ke pehle `get()` pe supplier chalta hai |
| `initialValue()` | `protected`, default `null`. Purana style: subclass karke override karo |

Do baatein yaad rakho. Pehli: koi bhi method sirf **current thread** ki value dekhta hai; doosre thread ki value padhne ka koi public API nahi. Doosri: JDK javadoc ke shabdon mein ThreadLocal instances "typically private static fields" hote hain. Instance field banaoge toh har object ek naya, alag variable bana dega (Trap 2).

## Andar se: value kahan rehti hai

Common galat jawab: "`ThreadLocal` ke andar ek `Map<Thread, T>` hai." Asal mein ulta hai. Har `Thread` object ke paas ek field hai `threadLocals` (type `ThreadLocal.ThreadLocalMap`), aur `ThreadLocal` object us map ki bas **key** hai. JDK 25 ka `get()` simplify karke:

```java nocheck
// Simplified from JDK 25 java.lang.ThreadLocal (not compilable outside java.lang)
public T get() {
    Thread t = Thread.currentThread();
    ThreadLocalMap map = t.threadLocals();             // the current thread's own map
    if (map != null) {
        ThreadLocalMap.Entry e = map.getEntry(this);   // this ThreadLocal object is the key
        if (e != null) return (T) e.value;
    }
    return setInitialValue(t);                         // runs initialValue(), stores it, returns it
}
```

Ye design do wajah se smart hai:

1. **Zero contention**: har map ko sirf uska apna thread touch karta hai, toh koi lock, CAS ya `volatile` nahi chahiye.
2. **Thread ke saath data bhi jaata hai**: thread khatam hote hi JDK `threadLocals = null` kar deta hai (`Thread.clearReferences()`), toh us thread ki saari values garbage ban jaati hain.

`ThreadLocalMap` ki details (JDK 25 source se):

- Ye `HashMap` nahi hai. Custom open-addressing table hai, **linear probing** ke saath. Initial capacity 16, aur 2/3 load factor ke aas-paas resize hota hai.
- Har `ThreadLocal` ko creation pe ek hash code milta hai: ek global counter mein har baar `0x61c88647` joda jaata hai (golden ratio wala "Fibonacci hashing"), taaki ek ke baad ek bane ThreadLocals power-of-two table mein achhe se bikhar jaayein.
- `Entry extends WeakReference<ThreadLocal<?>>`: **key weak hai, value strong**.
- Agar key wala `ThreadLocal` object GC ho gaya, toh entry **stale** ho jaati hai (key `null`), par value abhi bhi strongly held hai. Stale entries `get`/`set`/`remove` ke dauraan jab probing unpe pahunche tab saaf hoti hain. JDK ka apna comment kehta hai: reference queue use nahi hoti, isliye stale entries ka hatna sirf tab guaranteed hai jab table mein jagah kam padne lage.

```mermaid
flowchart LR
    T1["Thread pool-1-thread-1"] --> M1["threadLocals map"]
    M1 --> E1["Entry: value = 'alice' (strong)"]
    M1 --> E2["Entry: value = ConnectionHolder (strong)"]
    T2["Thread pool-1-thread-2"] --> M2["threadLocals map"]
    M2 --> E3["Entry: value = 'bob' (strong)"]
    E1 -. weak key .-> K["USER: ThreadLocal object"]
    E3 -. weak key .-> K
    S["static final USER field"] --> K
```

Ek line mein: **"ThreadLocal sirf key hai; data thread ke andar rehta hai, aur tab tak rehta hai jab tak thread zinda hai ya koi `remove()` na kare."** Is ek line se is chapter ke dono leaks samajh aa jaate hain.

## Use cases

### 1. Non-thread-safe object ki per-thread copy

`SimpleDateFormat` andar ek mutable `Calendar` rakhta hai, toh ek shared instance pe kai threads `parse()` karein toh woh ek doosre ka state kuchal dete hain:

```java
import java.text.*;
import java.time.*;
import java.time.format.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class FormatterDemo {
    static final SimpleDateFormat SHARED = new SimpleDateFormat("yyyy-MM-dd");    // NOT thread-safe
    static final ThreadLocal<SimpleDateFormat> PER_THREAD =
            ThreadLocal.withInitial(() -> new SimpleDateFormat("yyyy-MM-dd"));        // one copy per thread
    static final DateTimeFormatter MODERN = DateTimeFormatter.ISO_LOCAL_DATE;        // immutable, thread-safe

    interface Parser { LocalDate parse(String s) throws Exception; }

    static void run(String label, Parser parser) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(8);
        AtomicInteger wrong = new AtomicInteger(), crashed = new AtomicInteger();
        for (int t = 0; t < 8; t++) {
            int day = t + 1;
            String input = "2026-12-0" + day;
            LocalDate expected = LocalDate.of(2026, 12, day);
            pool.submit(() -> {
                for (int i = 0; i < 10_000; i++) {
                    try {
                        if (!parser.parse(input).equals(expected)) wrong.incrementAndGet();
                    } catch (Exception e) {
                        if (crashed.incrementAndGet() == 1 && label.startsWith("shared"))
                            System.out.println("  first exception: " + e);
                    }
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(30, TimeUnit.SECONDS);
        System.out.printf("%-30s wrong=%d, exceptions=%d (out of 80000)%n", label, wrong.get(), crashed.get());
    }

    static LocalDate toLocal(java.util.Date d) {
        return d.toInstant().atZone(ZoneId.systemDefault()).toLocalDate();
    }

    public static void main(String[] args) throws Exception {
        run("shared SimpleDateFormat", s -> toLocal(SHARED.parse(s)));
        run("ThreadLocal<SimpleDateFormat>", s -> toLocal(PER_THREAD.get().parse(s)));
        run("DateTimeFormatter", s -> LocalDate.parse(s, MODERN));
    }
}
```

Sample output (shared wali ginti har run mein alag):

```text
  first exception: java.lang.NumberFormatException: For input string: ""
shared SimpleDateFormat        wrong=56083, exceptions=3943 (out of 80000)
ThreadLocal<SimpleDateFormat>  wrong=0, exceptions=0 (out of 80000)
DateTimeFormatter              wrong=0, exceptions=0 (out of 80000)
```

Chhe runs mein shared formatter ne 47134 se 56890 tak galat dates di aur 3198 se 8402 tak exceptions phenke; exception ka input kabhi `""` tha, kabhi `".E2.12E212E12"` jaisa kachra. Galat date exception se bhi buri hai, kyunki woh chupchaap DB mein chali jaati hai. `ThreadLocal` version mein 8 threads ke liye poori life mein sirf 8 formatters bane: na lock, na har call pe naya object.

Par aaj ka sahi jawab teesri line hai: Java 8 ka `java.time.format.DateTimeFormatter` immutable aur thread-safe hai, use `static final` rakh ke seedha share karo. Naye code mein `ThreadLocal<SimpleDateFormat>` ka koi reason nahi bacha; ye pattern ab legacy code aur interview questions mein milta hai. Isi soch se `ThreadLocalRandom.current()` bana: har thread ka apna random generator (naam ke bawajood ye `ThreadLocal` object use nahi karta; seed seedha `Thread` ke field mein hai). Per-thread copy ka pattern ab bhi tab kaam ka hai jab object mehenga aur mutable ho: `MessageDigest`, `Cipher`, bada reusable buffer.

### 2. Request context: "implicit parameter"

Controller → service → repository → audit logger, sabko current `userId` ya `tenantId` chahiye. Har method signature mein parameter ghusana ugly hai, aur beech ki layers (jinhe value se matlab hi nahi) bhi badalni padti hain. Isliye request ki shuruaat mein ek filter value `ThreadLocal` mein rakhta hai aur deep code `get()` kar leta hai.

Ye trick ek assumption pe tiki hai: classic Servlet stack (Tomcat + Spring MVC) mein **ek request shuru se end tak ek hi thread** pe chalti hai (thread-per-request). Jahan request beech mein thread badalti hai (`CompletableFuture` chain, `@Async`, async servlet, WebFlux), wahan ThreadLocal context peeche chhoot jaata hai. WebFlux isi wajah se ThreadLocal ki jagah Reactor ka `Context` use karta hai.

### 3. Correlation id aur logging MDC

SLF4J ka **MDC** (Mapped Diagnostic Context) logging framework ke andar ka ek per-thread `Map<String, String>` hai; Logback ka MDC adapter ThreadLocal pe hi bana hai. Filter mein ek id daalo, aur har log line mein apne aap aa jaayegi:

```java nocheck
@Component
public class CorrelationIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String id = Optional.ofNullable(req.getHeader("X-Correlation-Id"))
                .orElseGet(() -> UUID.randomUUID().toString());
        MDC.put("correlationId", id);
        try {
            chain.doFilter(req, res);
        } finally {
            MDC.remove("correlationId");          // the pool thread must leave clean
        }
    }
}
```

Logback pattern mein `%X{correlationId}` likho, aur ek request ki saari lines grep ho jaayengi. Micrometer Tracing bhi `traceId`/`spanId` MDC mein hi daalta hai, isliye Spring Boot ke logs mein trace ids dikhte hain ([spring-14](#/topic/spring-14)).

### 4. Spring andar se ThreadLocals pe chalta hai

Ye table Spring Framework 7.1 aur Spring Security 7.2 ke source se check kiya hai:

| Class | Kya rakhta hai | Kaun set/clear karta hai |
|---|---|---|
| `RequestContextHolder` | Current `RequestAttributes` (request, session) | `DispatcherServlet` (`FrameworkServlet`) ya `RequestContextFilter`; request ke end pe reset |
| `LocaleContextHolder` | Current `Locale` | Wahi |
| `SecurityContextHolder` | `SecurityContext` → `Authentication` (logged-in user) | `SecurityContextHolderFilter` load karta hai, `finally` mein `clearContext()` |
| `TransactionSynchronizationManager` | `@Transactional` ke resources: `DataSource` → `ConnectionHolder` (JPA mein `EntityManagerHolder`), synchronizations, tx name, read-only flag, isolation | Transaction manager: begin pe bind, commit/rollback pe unbind |

`SecurityContextHolder` ki default strategy `MODE_THREADLOCAL` hai. Doosri options `MODE_INHERITABLETHREADLOCAL` aur `MODE_GLOBAL` hain, jo system property `spring.security.strategy` ya `SecurityContextHolder.setStrategyName(...)` se set hoti hain.

Iske teen seedhe consequences, jo interview mein bahut poochhe jaate hain:

- `@Transactional` method ke andar `new Thread`, `@Async` ya `CompletableFuture.supplyAsync` chalaya, toh naye thread ke map mein koi `ConnectionHolder` nahi hai. Woh code doosra connection lega aur tumhari transaction ke **bahar** chalega; outer rollback use undo nahi karega ([spring-09](#/topic/spring-09)).
- `@Async` method mein `SecurityContextHolder.getContext().getAuthentication()` `null` deta hai, jab tak context propagate na karo ([spring-11](#/topic/spring-11), [spring-16](#/topic/spring-16)).
- Background thread mein `RequestContextHolder.currentRequestAttributes()` `IllegalStateException` ("No thread-bound request found...") phenkta hai.

Poori kahani [Spring Boot track](#/track/spring) mein; yahan itna pakka karo: **Spring ka "current" kuch bhi (user, transaction, request) asal mein current thread ka ThreadLocal hai.**

## Leak #1: thread pool + bhoola hua `remove()` = data bleeding

Tomcat requests ek worker pool pe chalata hai (Spring Boot mein default max 200 threads). Request khatam hone pe thread marta nahi, pool mein wapas jaata hai, aur uska `threadLocals` map bhi saath jaata hai. Ek request ne value set ki aur saaf nahi ki, toh us thread pe aane wali **agli request woh value dekhegi**. Neeche chhota sa "Tomcat" hai, 2 threads ka pool, aur ek filter jo user sirf authenticated request pe set karta hai:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;

public class RequestBleedDemo {
    record Request(String path, String token) {}

    static final ThreadLocal<String> CURRENT_USER = new ThreadLocal<>();
    static final Map<String, String> TOKENS = Map.of("tok-alice", "alice", "tok-bob", "bob");

    // BUG: sets the user only for authenticated requests and never cleans up
    static void leakyFilter(Request req, Runnable chain) {
        if (req.token() != null) CURRENT_USER.set(TOKENS.get(req.token()));
        chain.run();
    }

    // FIX: whatever happens inside the chain, the thread goes back to the pool clean
    static void safeFilter(Request req, Runnable chain) {
        try {
            if (req.token() != null) CURRENT_USER.set(TOKENS.get(req.token()));
            chain.run();
        } finally {
            CURRENT_USER.remove();
        }
    }

    static String handle(Request req) {                       // controller/service code deep in the call stack
        String user = CURRENT_USER.get();
        return user == null ? "401 login required" : "200 " + req.path() + " of " + user;
    }

    static void serve(String label, BiConsumer<Request, Runnable> filter) throws Exception {
        System.out.println("--- " + label);
        ExecutorService workers = Executors.newFixedThreadPool(2);   // a tiny "Tomcat" worker pool
        List<Request> requests = List.of(
                new Request("/orders", "tok-alice"),
                new Request("/orders", "tok-bob"),
                new Request("/orders", null),                       // anonymous
                new Request("/orders", null));                      // anonymous
        for (Request r : requests) {
            workers.submit(() -> filter.accept(r, () ->
                    System.out.printf("%-16s token=%-9s -> %s%n",
                            Thread.currentThread().getName(), r.token(), handle(r)))).get();
        }
        workers.shutdown();
    }

    public static void main(String[] args) throws Exception {
        serve("leaky filter", RequestBleedDemo::leakyFilter);
        serve("safe filter", RequestBleedDemo::safeFilter);
    }
}
```

Sample output (kaunsa thread kaunsi request uthata hai, ye badal sakta hai; mere teeno runs mein yahi aaya):

```text
--- leaky filter
pool-1-thread-1  token=tok-alice -> 200 /orders of alice
pool-1-thread-2  token=tok-bob   -> 200 /orders of bob
pool-1-thread-1  token=null      -> 200 /orders of alice
pool-1-thread-2  token=null      -> 200 /orders of bob
--- safe filter
pool-2-thread-1  token=tok-alice -> 200 /orders of alice
pool-2-thread-2  token=tok-bob   -> 200 /orders of bob
pool-2-thread-1  token=null      -> 401 login required
pool-2-thread-2  token=null      -> 401 login required
```

Teesri aur chauthi request ke paas token tha hi nahi, phir bhi unhe alice aur bob ke orders mil gaye. Ye memory ka masla nahi, **security incident** hai: authorization bypass aur ek user ka data doosre ko. Is bug ki teen buri aadatein hain: unit test mein nahi dikhta (har test naya thread ya ek hi user), load pe aata hai, aur intermittent hota hai kyunki depend karta hai ki agli request kis thread pe giri. Tenant id ke saath yahi bug ho toh ek tenant ka data doosre tenant ke schema mein likha jaata hai.

Isi ki ek aur shakal: `remove()` likha toh hai par `finally` mein nahi. Exception aaya, `remove()` skip, thread gandi value ke saath pool mein wapas (Trap 1).

## Leak #2: memory aur classloader leaks

### Pool thread value ko zinda rakhta hai

Weak keys ke baawajood value kab tak zinda rehti hai, ye `WeakReference` se dekh sakte hain (weak ref object ko zinda nahi rakhta, bas batata hai ki GC ne use collect kiya ya nahi; details [java-17](#/topic/java-17) mein):

```java
import java.lang.ref.*;
import java.util.concurrent.*;

public class StaleEntryDemo {
    static final ThreadLocal<byte[]> STATIC_CACHE = new ThreadLocal<>();   // the usual style: static final
    static volatile WeakReference<byte[]> valueRef;      // watches the value without keeping it alive
    static WeakReference<ThreadLocal<byte[]>> keyRef;    // watches the ThreadLocal object itself

    static boolean alive(WeakReference<?> ref) {
        System.gc();                                     // only a hint, but HotSpot does run a full GC here
        return ref.get() != null;
    }

    // A ThreadLocal that is NOT static: created for one job, then dropped
    static void jobWithInstanceThreadLocal(ExecutorService pool) throws Exception {
        ThreadLocal<byte[]> cache = new ThreadLocal<>();
        keyRef = new WeakReference<>(cache);
        pool.submit(() -> {
            byte[] big = new byte[50 * 1024 * 1024];
            cache.set(big);
            valueRef = new WeakReference<>(big);
        }).get();
    }                                                    // nothing references 'cache' after this

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();

        // Case 1: static ThreadLocal, task finished, nobody called remove()
        pool.submit(() -> {
            byte[] big = new byte[50 * 1024 * 1024];       // 50 MB of "per-request" data
            STATIC_CACHE.set(big);
            valueRef = new WeakReference<>(big);
        }).get();
        System.out.println("1) task over, no remove()      -> 50 MB alive? " + alive(valueRef));
        pool.submit(STATIC_CACHE::remove).get();
        System.out.println("   remove() on that thread     -> 50 MB alive? " + alive(valueRef));

        // Case 2: the ThreadLocal object itself becomes garbage
        jobWithInstanceThreadLocal(pool);
        boolean valueAlive = alive(valueRef);
        System.out.println("2) key collected? " + !alive(keyRef) + "         -> 50 MB alive? " + valueAlive);

        // Case 3: the pool thread finally dies
        Thread worker = pool.submit(Thread::currentThread).get();
        pool.shutdown();
        worker.join(5000);
        System.out.println("3) pool thread terminated      -> 50 MB alive? " + alive(valueRef));
    }
}
```

Output (JDK 25, G1; teeno runs mein same):

```text
1) task over, no remove()      -> 50 MB alive? true
   remove() on that thread     -> 50 MB alive? false
2) key collected? true         -> 50 MB alive? true
3) pool thread terminated      -> 50 MB alive? false
```

1. Task khatam, par 50 MB zinda hai: `pool thread → threadLocals → Entry → value`. Pool thread kabhi marta nahi, toh value bhi nahi. Ab ise Tomcat ke 200 threads se guna karo.
2. **Ye asli sabak hai.** `ThreadLocal` object (key) GC ho gaya, weak key ne apna kaam kiya, par 50 MB value abhi bhi zinda hai, ek stale entry mein. Weak key ne sirf chhota sa `ThreadLocal` object bachaya, value nahi.
3. Thread mara, `threadLocals` null hua, sab collect.

### Weak keys kyun nahi bachate

1. **Production mein ThreadLocal `static final` hota hai.** Class ka static field key ko strongly pakad ke rakhta hai, toh key kabhi weakly-reachable hoti hi nahi, aur weak-key wala cleanup kabhi trigger nahi hota. Value tab tak rahegi jab tak thread zinda hai.
2. **Key chali bhi jaaye, value strong hai.** Stale entry tabhi saaf hoti hai jab usi thread pe koi `get`/`set`/`remove` probing karte hue us slot tak pahunche. Idle ya kam use hone wale thread pe ye kabhi nahi hota (Case 2).
3. **Value khud key ko pakad sakti hai.** Value object ki class → uska `ClassLoader` → us loader ki classes → unke static fields → wahi `ThreadLocal`. Ab key bhi value ke through strongly reachable hai, aur poori chain ek zinda thread se shuru hoti hai.

Toh weak keys kis liye hain? Sirf itna ki jo ThreadLocal objects sach mein unreachable ho gaye, unke slots dheere-dheere reuse ho sakein aur map hamesha badhta na rahe. Value retention ka ye fix nahi hai. Fix sirf `remove()` hai.

### Classloader leak: app servers ka purana dard

Standalone Tomcat pe WAR deploy socho. Tomcat ke worker threads server ke apne classloader se bane hain aur poore server ki life tak jeete hain. Tumhari webapp alag `WebappClassLoader` se load hoti hai. Webapp ne `static final ThreadLocal<UserContext>` mein value rakhi aur remove nahi ki. Ab undeploy ya redeploy karo:

```mermaid
flowchart LR
    W["Tomcat worker thread (GC root, server ka)"] --> M["threadLocals"]
    M --> V["Entry.value: UserContext object"]
    V --> C["UserContext.class"]
    C --> L["WebappClassLoader (purani app)"]
    L --> A["Purani app ki saari classes + unke static fields"]
```

Purana classloader collect nahi ho sakta, toh har redeploy pe ek poori app ki classes Metaspace mein atki reh jaati hain, aur kuch redeploys ke baad `java.lang.OutOfMemoryError: Metaspace`. Tomcat undeploy pe aise ThreadLocals detect karke warning log karta hai, aur `ThreadLocalLeakPreventionListener` context stop hone ke baad pool threads ko dheere-dheere naye threads se replace karta hai. Ye workaround hai, fix nahi.

Spring Boot fat jar mein ek JVM = ek app, aur redeploy = process restart, toh classloader leak kam dikhta hai. Par Leak #1 (data bleeding) aur value retention wahan bhi poore hain.

Diagnose kaise karo: heap dump lo (`jcmd <pid> GC.heap_dump /tmp/app.hprof`), Eclipse MAT ya IntelliJ profiler mein bade object ka "path to GC roots" dekho. Raasta `Thread → threadLocals → table → Entry → value` dikhe, toh ThreadLocal leak hai.

::: interview
"ThreadLocal memory leak kaise hota hai?" ka crisp jawab: "Value thread ke `ThreadLocalMap` mein rehti hai, jahan key weak hai par value strong. Pool threads kabhi nahi marte, aur ThreadLocal aam taur pe `static final` hota hai, toh key bhi kabhi collect nahi hoti; `remove()` na karo toh value thread ki poori life tak zinda rehti hai. Key collect ho bhi jaaye toh stale entry ki value tab tak rehti hai jab tak us thread pe koi expunge na ho. App servers mein value webapp ke classloader ko bhi pakad leti hai, aur redeploy pe Metaspace leak hota hai. Fix: set ke saath hi `try/finally` mein `remove()`."
:::

## Fix: jo set kare, wahi `finally` mein remove kare

```java
public class TenantContext {
    private static final ThreadLocal<String> TENANT = new ThreadLocal<>();

    static String current() {
        return TENANT.get();
    }

    // Runs 'work' with the tenant bound, and always restores the previous state
    static void runAs(String tenant, Runnable work) {
        String previous = TENANT.get();
        TENANT.set(tenant);
        try {
            work.run();
        } finally {
            if (previous == null) TENANT.remove();     // the common case: leave the thread clean
            else TENANT.set(previous);                  // nested call: give the outer scope its value back
        }
    }
}
```

Rules:

1. `set` aur cleanup **ek hi method** mein, `try/finally` ke saath. Set ek class mein aur `remove()` kisi doosri class mein = bug ka invitation.
2. `remove()` use karo, `set(null)` nahi. `set(null)` entry ko rakhta hai (key + null value); `withInitial` wale ThreadLocal pe agla `get()` initial value nahi, `null` dega (Trap 3).
3. Set conditional ho (sirf authenticated request pe), tab bhi cleanup unconditional ho. Upar ka bleed demo yahi tha.
4. **Boundary pe saaf karo**: web request ke liye filter ya interceptor, Kafka/SQS message ke liye listener wrapper, scheduled job ke liye job wrapper. Jo code thread ko "lease" pe leta hai, wahi use saaf lautaye.
5. Nesting possible ho toh `remove()` ki jagah pichhli value restore karo, jaise `runAs` mein.

Spring MVC mein filter (upar wala MDC example) sabse robust jagah hai. Interceptor bhi chal jaata hai:

```java nocheck
public class TenantInterceptor implements HandlerInterceptor {
    // TenantHolder: a small class around a private static final ThreadLocal<String>
    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        TenantHolder.set(req.getHeader("X-Tenant-Id"));
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object handler, Exception ex) {
        TenantHolder.clear();      // calls remove(); runs on every outcome of the handler...
    }                              // ...but only if this interceptor's preHandle returned true
}
```

Interceptor mein set aur cleanup do methods mein bat jaate hain, aur Spring ka javadoc kehta hai ki `afterCompletion` har outcome pe chalta hai **par sirf tab jab is interceptor ka `preHandle` `true` return kare** (async requests ke rules alag hain). Interceptor sirf `DispatcherServlet` ke andar chalta hai, toh Spring Security jaise filters ko woh context milta hi nahi. Isliye ek-method `try/finally` wala filter zyada pakka hai. Filters vs interceptors: [spring-06](#/topic/spring-06).

## `InheritableThreadLocal`: parent se child tak copy

`InheritableThreadLocal` ki values `new Thread(...)` ke **constructor** mein parent thread (jo `new Thread` call kar raha hai) se child mein copy hoti hain. Teen baatein:

- Copy **ek baar**, thread banne ke waqt. Baad mein parent value badle toh child ko nahi dikhta, aur ulta bhi.
- Copy shallow hai: `childValue(parentValue)` default mein same reference lautata hai. Mutable object ho toh parent aur child ek hi object share kar rahe hain, aur thread confinement gaya. Zaroorat ho toh `childValue` override karke copy banao.
- Har naye thread pe parent ka poora inheritable map copy hota hai, ye free nahi hai.

Problem thread pools ke saath hai. Pool threads lazily bante hain, us request ke andar jo pehli baar task submit kare, aur phir hazaron tasks chalate hain:

```java
import java.util.concurrent.*;

public class InheritableDemo {
    static final InheritableThreadLocal<String> TENANT = new InheritableThreadLocal<>();
    static final ExecutorService AUDIT_POOL = Executors.newFixedThreadPool(1);   // shared, long-lived

    static void handleRequest(String tenant) throws Exception {
        TENANT.set(tenant);
        try {
            Thread child = new Thread(() -> System.out.println("  new Thread   sees tenant = " + TENANT.get()));
            child.start();                                   // copied from the parent at construction time
            child.join();
            AUDIT_POOL.submit(() -> System.out.println("  pool thread  sees tenant = " + TENANT.get())).get();
        } finally {
            TENANT.remove();
        }
    }

    public static void main(String[] args) throws Exception {
        for (String tenant : new String[] {"acme", "globex", "initech"}) {
            System.out.println("request for " + tenant);
            handleRequest(tenant);
        }
        AUDIT_POOL.shutdown();
    }
}
```

Output (har run mein same):

```text
request for acme
  new Thread   sees tenant = acme
  pool thread  sees tenant = acme
request for globex
  new Thread   sees tenant = globex
  pool thread  sees tenant = acme
request for initech
  new Thread   sees tenant = initech
  pool thread  sees tenant = acme
```

Fresh `new Thread` har baar sahi tenant dekhta hai. Pool ka akela thread `acme` ki request ke dauraan bana, toh usne `acme` copy kar liya aur hamesha ke liye wahi dikhata hai. `globex` aur `initech` ke audit records `acme` ke naam pe likhe gaye. Aur `finally` ka `remove()` sirf **main thread** ki copy hatata hai, pool thread ki copy wahi padi rehti hai.

Spring ka `FrameworkServlet.setThreadContextInheritable(true)` (request attributes ko inheritable banana) ke javadoc mein bhi yahi warning hai: on-demand threads add karne wale pool (jaise JDK `ThreadPoolExecutor`) ke saath mat use karo. `SecurityContextHolder` ka `MODE_INHERITABLETHREADLOCAL` bhi isi wajah se pools ke saath galat user dikha sakta hai. Opt-out bhi hai: `Thread.ofPlatform()` / `Thread.ofVirtual()` builder pe `inheritInheritableThreadLocals(false)`.

::: warn
`InheritableThreadLocal` sirf tab use karo jab tum khud short-lived child threads bana rahe ho jo ek kaam karke mar jaate hain. Executor, `@Async` ya `CompletableFuture` ke saath context bhejna hai toh agla section dekho: capture karke task ke saath bhejo.
:::

## Async kaam tak context le jaana

Executor, `CompletableFuture` aur `@Async` ThreadLocals ko apne aap aage **nahi** le jaate. Task kisi aur thread pe chalta hai, jiska apna (khaali ya purana) map hai. Fix ka pattern: submit karte waqt value **capture** karo, worker pe **install** karo, aur `finally` mein **restore** karo:

```java
import java.util.concurrent.*;

public class AsyncContextDemo {
    static final ThreadLocal<String> TRACE_ID = new ThreadLocal<>();

    static void log(String msg) {
        System.out.println("[" + Thread.currentThread().getName() + "] traceId=" + TRACE_ID.get() + " " + msg);
    }

    // Capture on the submitting thread, install on the worker, then restore whatever the worker had
    static Runnable withTrace(Runnable task) {
        String captured = TRACE_ID.get();                    // runs on the caller's thread
        return () -> {                                       // runs on the worker thread
            String previous = TRACE_ID.get();
            TRACE_ID.set(captured);
            try {
                task.run();
            } finally {
                if (previous == null) TRACE_ID.remove(); else TRACE_ID.set(previous);
            }
        };
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(1);           // one worker, so reuse is visible
        Executor tracing = task -> pool.execute(withTrace(task));     // decorating executor

        TRACE_ID.set("req-42");
        log("controller");
        CompletableFuture.runAsync(() -> log("runAsync, common pool")).join();
        CompletableFuture.runAsync(() -> log("runAsync, our pool"), pool).join();
        CompletableFuture.runAsync(() -> log("runAsync, tracing executor"), tracing).join();
        pool.submit(() -> log("plain task after that, same pool")).get();

        TRACE_ID.remove();
        pool.shutdown();
    }
}
```

Output (mere runs mein har baar same):

```text
[main] traceId=req-42 controller
[ForkJoinPool.commonPool-worker-1] traceId=null runAsync, common pool
[pool-1-thread-1] traceId=null runAsync, our pool
[pool-1-thread-1] traceId=req-42 runAsync, tracing executor
[pool-1-thread-1] traceId=null plain task after that, same pool
```

`runAsync` bina executor ke common pool pe gaya aur trace id kho diya; apne pool pe bhi wahi hua. Decorating executor ne id pahunchayi, aur aakhri line dikhati hai ki usi thread pe agla task saaf mila. Captured value worker tak safely pahunchti hai, kyunki executor ka submit → task run ek happens-before edge hai ([chapter 3](#/topic/mt-03)).

`remove()` ki jagah **restore** kyun? Kai baar task caller ke hi thread pe chal jaata hai: `CallerRunsPolicy` wala saturated pool, already-complete future pe `thenApply`, ya `Runnable::run` jaisa direct executor. Wahan `remove()` caller ka apna context mita dega.

Spring mein ye kaam ready-made milta hai:

- **`TaskDecorator`**: `ThreadPoolTaskExecutor` pe har task ko wrap karta hai. Spring Boot apne auto-configured executor (jo `@Async` use karta hai) pe `TaskDecorator` beans khud laga deta hai. MDC ke liye:

```java nocheck
@Bean
TaskDecorator mdcTaskDecorator() {
    return task -> {
        Map<String, String> captured = MDC.getCopyOfContextMap();      // on the submitting thread (may be null)
        return () -> {
            Map<String, String> previous = MDC.getCopyOfContextMap();  // on the worker thread
            if (captured != null) MDC.setContextMap(captured); else MDC.clear();
            try {
                task.run();
            } finally {
                if (previous != null) MDC.setContextMap(previous); else MDC.clear();
            }
        };
    };
}
```

- **Micrometer context-propagation** library: har ThreadLocal ke liye ek `ThreadLocalAccessor` register hota hai, aur `ContextSnapshot` saari registered values ek saath capture karke doosre thread pe restore karta hai (MDC, tracing, Security sab ek jagah). Spring Framework 6.1+ ka `ContextPropagatingTaskDecorator` isi pe bana hai, aur Spring Boot 4.2 mein `spring.task.execution.propagate-context=true` set karne se ye decorator khud register ho jaata hai.
- **Spring Security**: `DelegatingSecurityContextRunnable`, `DelegatingSecurityContextExecutorService` jaise wrappers `SecurityContext` capture karke worker pe set aur baad mein clear karte hain.

Ek cheez jo propagate **nahi** honi chahiye: `@Transactional` ka connection. JDBC connection ek waqt pe ek hi thread ke liye bana hai; async kaam ko apni alag transaction chahiye.

## Virtual threads aur ThreadLocal

Virtual threads (Java 21) `ThreadLocal` aur `InheritableThreadLocal` dono support karte hain, aur har virtual thread ka **apna** map hota hai (carrier thread ka nahi). Isliye MDC aur Spring Security jaisa purana code chal jaata hai. Par do cheezein badal jaati hain:

1. **ThreadLocal as cache bekaar ho jaata hai.** Virtual threads pool nahi hote; har task ko naya thread milta hai, toh "har thread ka ek buffer reuse karo" wala fayda khatam.
2. **Memory.** Lakhs virtual threads ek saath zinda ho sakte hain, aur har ek ke paas har ThreadLocal ki apni copy hogi.

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class VirtualThreadLocalCost {
    static final AtomicInteger buffersCreated = new AtomicInteger();

    // Classic "expensive object per thread" cache: a 64 KB scratch buffer
    static final ThreadLocal<byte[]> SCRATCH = ThreadLocal.withInitial(() -> {
        buffersCreated.incrementAndGet();
        return new byte[64 * 1024];
    });

    static void runTasks(String label, ExecutorService executor) throws Exception {
        buffersCreated.set(0);
        try (executor) {                                     // close() waits for all tasks
            for (int i = 0; i < 10_000; i++) {
                executor.submit(() -> SCRATCH.get()[0]++);   // each task uses "its thread's" buffer
            }
        }
        System.out.printf("%-26s tasks=10000, buffers created=%5d, allocated=%,d KB%n",
                label, buffersCreated.get(), buffersCreated.get() * 64L);
    }

    public static void main(String[] args) throws Exception {
        runTasks("fixed pool of 8 platform", Executors.newFixedThreadPool(8));
        runTasks("virtual thread per task", Executors.newVirtualThreadPerTaskExecutor());
    }
}
```

Output:

```text
fixed pool of 8 platform   tasks=10000, buffers created=    8, allocated=512 KB
virtual thread per task    tasks=10000, buffers created=10000, allocated=640,000 KB
```

Platform pool pe 8 buffers poore 10000 tasks mein reuse hue. Virtual threads pe har task ne naya 64 KB buffer banaya: kul 625 MB allocation. Ye sab ek saath heap pe nahi tha (virtual thread khatam, buffer garbage), par cache ka point khatam, aur jitne virtual threads ek saath zinda hain utne buffers ek saath heap pe. 1 lakh concurrent virtual threads × 64 KB ≈ 6 GB.

Practical rules:

- Virtual threads ko **pool mat karo** (JEP 444 ki guidance). Pool karoge toh Leak #1 bhi wapas aa jaayega.
- Achhi khabar: Spring Boot mein `spring.threads.virtual.enabled=true` pe Tomcat har request ko naya virtual thread deta hai, toh thread reuse na hone se agli request mein bleeding nahi hoti. Par cleanup ki aadat mat chhodo: wahi code kal kisi pool pe bhi chalega.
- Mehenga object per-thread cache karna hai toh immutable/thread-safe shared object lo (`DateTimeFormatter`), ya explicit object pool.
- Kaun ThreadLocals virtual threads pe set ho rahe hain, ye dhoondhne ke liye JDK 25 mein `-Djdk.traceVirtualThreadLocals` flag hai: virtual thread jab bhi ThreadLocal value set kare, stack trace print hota hai.

Virtual threads, carriers aur pinning ki poori kahani [chapter 13](#/topic/mt-13) mein.

## `ScopedValue`: Java 25 ka modern replacement

`ScopedValue` Java 21 se preview mein tha aur **Java 25 mein final** hua (JEP 506). Idea: value ek **bounded scope** ke liye bind karo (`run`/`call` ke andar ka poora call stack), aur scope khatam hote hi value apne aap unbind ho jaaye, exception aaye tab bhi. `remove()` bhoolne ka sawaal hi nahi uthta.

```java
import java.util.concurrent.*;

public class ScopedValueDemo {
    static final ScopedValue<String> USER = ScopedValue.newInstance();

    static void repository(String step) {                     // deep in the call stack, no 'user' parameter
        System.out.println("  " + step + ": USER = " + USER.get());
    }

    static void service() {
        repository("service");
        ScopedValue.where(USER, "system").run(() -> repository("nested rebind"));   // inner scope only
        repository("back in service");
    }

    public static void main(String[] args) throws Exception {
        ScopedValue.where(USER, "alice").run(ScopedValueDemo::service);

        String report = ScopedValue.where(USER, "bob").call(() -> "report for " + USER.get());
        System.out.println(report);

        System.out.println("outside any scope: isBound = " + USER.isBound()
                + ", orElse = " + USER.orElse("anonymous"));
        try {
            USER.get();
        } catch (java.util.NoSuchElementException e) {
            System.out.println("USER.get() outside scope -> " + e);
        }

        try (ExecutorService pool = Executors.newFixedThreadPool(1)) {
            ScopedValue.where(USER, "carol").run(() -> {
                String user = USER.get();                                    // capture while bound
                pool.submit(() -> System.out.println("pool task, plain: isBound = " + USER.isBound()));
                pool.submit(() -> ScopedValue.where(USER, user)              // re-bind inside the task
                        .run(() -> System.out.println("pool task, re-bound: USER = " + USER.get())));
            });
        }
    }
}
```

Output (`java ScopedValueDemo.java`, JDK 25, koi preview flag nahi):

```text
  service: USER = alice
  nested rebind: USER = system
  back in service: USER = alice
report for bob
outside any scope: isBound = false, orElse = anonymous
USER.get() outside scope -> java.util.NoSuchElementException: ScopedValue not bound
pool task, plain: isBound = false
pool task, re-bound: USER = carol
```

Is output mein ThreadLocal se farak dikhta hai:

- **Immutable binding**: `ScopedValue` pe `set()` method hai hi nahi. Callee value badal nahi sakta; woh sirf ek nested scope mein **rebind** kar sakta hai (`system`), jo us scope ke end pe apne aap purani value (`alice`) pe revert hota hai.
- **Bounded lifetime**: `run`/`call` ke bahar value hai hi nahi. `get()` `NoSuchElementException` deta hai, isliye `isBound()`/`orElse()`/`orElseThrow()` hain. (`orElse` ko `null` dena allowed nahi.)
- **Executor threads inherit nahi karte**: plain pool task ko binding nahi mili. Scope ke andar value capture karke task mein dobara bind karo.
- `call(...)` result lautata hai (aur checked exception bhi phenk sakta hai); kai values ek saath: `ScopedValue.where(K1, v1).where(K2, v2).run(...)`.

::: tip
Purane preview-era blogs mein `ScopedValue.runWhere(...)` / `callWhere(...)` jaise static methods dikhenge. Java 25 ke final API mein woh nahi hain, sirf `where(...).run(...)` / `.call(...)` hai.
:::

### Structured concurrency mein inheritance

`ScopedValue` ka cross-thread sharing sirf structured case mein hai: `StructuredTaskScope` ke `fork()` se bane subtasks parent ki bindings inherit karte hain. Inheritance sasta hai (JDK docs ke mutabiq pointer copy jitna), map copy nahi. `StructuredTaskScope` Java 25 mein abhi bhi **preview** hai (JEP 505, fifth preview):

```java
import java.util.concurrent.*;

public class ScopedFork {
    static final ScopedValue<String> REQUEST_ID = ScopedValue.newInstance();

    static String fetch(String what) {
        return what + " loaded for " + REQUEST_ID.get() + " on virtual=" + Thread.currentThread().isVirtual();
    }

    public static void main(String[] args) throws Exception {
        ScopedValue.where(REQUEST_ID, "req-7").call(() -> {
            try (var scope = StructuredTaskScope.open()) {                 // preview API in Java 25
                var profile = scope.fork(() -> fetch("profile"));          // forked subtasks inherit REQUEST_ID
                var orders = scope.fork(() -> fetch("orders"));
                scope.join();
                System.out.println(profile.get());
                System.out.println(orders.get());
            }
            return null;
        });
    }
}
```

`java --enable-preview --source 25 ScopedFork.java` se chalao:

```text
profile loaded for req-7 on virtual=true
orders loaded for req-7 on virtual=true
```

Bina `--enable-preview` ke compiler bolta hai `StructuredTaskScope is a preview API and is disabled by default.` Forked subtasks default mein virtual threads pe chalte hain. Kyunki value kai threads ke beech share ho rahi hai, use immutable rakho (`record` best hai). JDK docs ye bhi kehte hain ki scoped values kam sankhya mein use karo; kai values bhejni hon toh ek `record` mein daal ke ek hi `ScopedValue` bind karo. Structured concurrency ki detail [java-14](#/topic/java-14) aur [chapter 13](#/topic/mt-13) mein.

### ThreadLocal vs ScopedValue

| | `ThreadLocal` | `ScopedValue` |
|---|---|---|
| Value badalna | `set()` kahin se bhi, kabhi bhi | Immutable; sirf nested scope mein rebind |
| Lifetime | Unbounded: `remove()` ya thread ki maut tak | Bounded: `run`/`call` khatam, binding khatam |
| Cleanup bhoolna | Leak + data bleeding | Possible hi nahi |
| Child threads | `InheritableThreadLocal`: har thread pe map copy, pools ke saath galat | `StructuredTaskScope.fork()` mein sasta inheritance; plain executors mein nahi |
| Virtual threads (lakhs) | Har thread ki copy, memory | Halka |
| Kab chahiye | Per-thread mutable cache, callee se caller tak value bhejna, purani libraries | Caller se callee tak one-way context: user, tenant, request id |

ThreadLocal khatam nahi hua. JDK docs khud kehte hain ki `ScopedValue` "one-way transmission" ke liye prefer karo; per-thread caching ya callee ka value set karke caller ko dena ScopedValue nahi kar sakta. Aur Spring ka transaction/security context, MDC wagairah aaj bhi ThreadLocal pe hain. Interview line: **"Naye code mein request context ke liye ScopedValue, existing frameworks ke saath ThreadLocal, par hamesha `try/finally` + `remove()` ke saath."**

## Interview traps: "kya print hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `remove()` likha toh hai

```java
import java.util.concurrent.*;

public class TLTrapNoFinally {
    static final ThreadLocal<String> USER = new ThreadLocal<>();

    static void checkout(String user, boolean gatewayDown) {
        USER.set(user);
        if (gatewayDown) throw new IllegalStateException("payment gateway timeout");
        USER.remove();                                     // "we do clean up!"
    }

    public static void main(String[] args) throws Exception {
        ExecutorService workers = Executors.newFixedThreadPool(1);
        try {
            workers.submit(() -> checkout("alice", true)).get();
        } catch (ExecutionException e) {
            System.out.println("request 1 failed: " + e.getCause().getMessage());
        }
        workers.submit(() -> System.out.println("request 2 (anonymous) sees USER = " + USER.get())).get();
        workers.shutdown();
    }
}
```

**Answer:**

```text
request 1 failed: payment gateway timeout
request 2 (anonymous) sees USER = alice
```

Exception ne `remove()` skip kar diya, aur pool thread `alice` ke saath agli request pe gaya. Happy path pe cleanup karna cleanup nahi hai. Fix: `try { ... } finally { USER.remove(); }`.

### Trap 2: instance field ThreadLocal

```java
public class TLTrapInstance {
    static class UserContext {
        private final ThreadLocal<String> user = new ThreadLocal<>();   // instance field, not static

        void set(String u) { user.set(u); }
        String get() { return user.get(); }
    }

    static void authFilter() { new UserContext().set("alice"); }

    static void orderService() {
        System.out.println("orderService sees user = " + new UserContext().get());
    }

    public static void main(String[] args) {
        authFilter();
        orderService();
    }
}
```

**Answer: `orderService sees user = null`.** Same thread hai, par har `new UserContext()` ek **naya** `ThreadLocal` object hai, yaani map mein ek nayi key. Filter ne ek key mein likha, service doosri key padh rahi hai. Upar se har request pe naya ThreadLocal + value thread ke map mein jaati hai, jo baad mein stale entries ban ke tab tak padi rehti hain jab tak expunge na ho. Fix: `private static final ThreadLocal`, ya UserContext ko singleton bean banao.

### Trap 3: `set(null)` vs `remove()`

```java
public class TLTrapSetNull {
    static int calls = 0;
    static final ThreadLocal<String> LOCALE = ThreadLocal.withInitial(() -> {
        calls++;
        return "en-IN";
    });

    public static void main(String[] args) {
        System.out.println("1: " + LOCALE.get());
        LOCALE.set("hi-IN");
        System.out.println("2: " + LOCALE.get());
        LOCALE.set(null);
        System.out.println("3: " + LOCALE.get());
        LOCALE.remove();
        System.out.println("4: " + LOCALE.get());
        System.out.println("supplier calls = " + calls);
    }
}
```

**Answer:**

```text
1: en-IN
2: hi-IN
3: null
4: en-IN
supplier calls = 2
```

`set(null)` entry ko hatata nahi, bas value `null` kar deta hai; entry maujood hai toh `get()` initial value nahi banata. `remove()` entry hata deta hai, toh agla `get()` supplier dobara chalata hai. Cleanup ke liye hamesha `remove()`.

### Trap 4: "har thread ki apni list"?

```java
import java.util.*;

public class TLTrapSharedInitial {
    static final List<String> BUFFER = new ArrayList<>();
    static final ThreadLocal<List<String>> PER_THREAD = ThreadLocal.withInitial(() -> BUFFER);

    public static void main(String[] args) throws Exception {
        Thread t1 = new Thread(() -> PER_THREAD.get().add("t1-row"));
        t1.start();
        t1.join();
        Thread t2 = new Thread(() -> {
            PER_THREAD.get().add("t2-row");
            System.out.println("t2 sees " + PER_THREAD.get());
        });
        t2.start();
        t2.join();
    }
}
```

**Answer: `t2 sees [t1-row, t2-row]`.** ThreadLocal sirf **reference** per-thread rakhta hai. Supplier har thread ko same shared `ArrayList` de raha hai, toh confinement zero hai; threads ek saath chalein toh `ArrayList` ka race bhi. Fix: supplier har baar naya object banaye: `ThreadLocal.withInitial(ArrayList::new)`. Yahi baat `InheritableThreadLocal` ki shallow copy pe bhi lagu hai.

### Trap 5: `InheritableThreadLocal` aur warm pool

```java
import java.util.concurrent.*;

public class TLTrapInheritable {
    static final InheritableThreadLocal<String> TENANT = new InheritableThreadLocal<>();
    static final ExecutorService POOL = Executors.newFixedThreadPool(2);

    static void report(String task) {
        System.out.println(task + " on " + Thread.currentThread().getName() + ": tenant = " + TENANT.get());
    }

    public static void main(String[] args) throws Exception {
        POOL.submit(() -> report("warm-up")).get();       // at startup, before any request
        TENANT.set("acme");                               // request from tenant acme
        try {
            POOL.submit(() -> report("task A")).get();
            POOL.submit(() -> report("task B")).get();
            POOL.submit(() -> report("task C")).get();
        } finally {
            TENANT.remove();
        }
        POOL.shutdown();
    }
}
```

**Answer (sample; chaaron runs mein yahi):**

```text
warm-up on pool-1-thread-1: tenant = null
task A on pool-1-thread-2: tenant = acme
task B on pool-1-thread-1: tenant = null
task C on pool-1-thread-2: tenant = acme
```

Ek hi request ke teen tasks, do alag jawab! `thread-1` startup pe bana (koi tenant nahi tha), `thread-2` `acme` ki request ke andar bana (pool size core se kam tha, toh naya thread). Inheritance thread **creation** pe hoti hai, task submit pe nahi. Kaunsa task kis thread pe giray, ye pool ki marzi hai. Fix: capture-and-install wrapper ya `TaskDecorator`, `InheritableThreadLocal` nahi.

### Trap 6: parallel stream mein ThreadLocal

```java
import java.util.*;
import java.util.stream.*;

public class TLTrapParallel {
    static final ThreadLocal<String> TENANT = new ThreadLocal<>();

    public static void main(String[] args) {
        TENANT.set("acme");
        Map<String, Long> seen = IntStream.range(0, 1_000).parallel()
                .mapToObj(i -> String.valueOf(TENANT.get()))
                .collect(Collectors.groupingBy(t -> t, TreeMap::new, Collectors.counting()));
        System.out.println(seen);
        TENANT.remove();
    }
}
```

**Answer: kuch elements ko `acme`, baaki ko `null`, aur split har run mein alag.** Mere paanch runs: `{acme=499, null=501}`, `{acme=359, null=641}`, `{acme=62, null=938}`, `{acme=173, null=827}`, `{acme=142, null=858}`. Parallel stream ka kaam calling thread (`main`) **aur** `ForkJoinPool.commonPool()` ke workers milke karte hain. `main` wale elements ko value dikhi, workers wale ko nahi. JDK 25 mein common pool ke workers idle hone ke baad naya kaam lene se pehle apne ThreadLocals clear bhi kar dete hain, toh wahan ThreadLocal cache bhi bharosemand nahi. Fix: value stream ke bahar local variable mein lo aur lambda mein capture karo ([chapter 7](#/topic/mt-07)).

### Trap 7: `ScopedValue` callback mein

```java
import java.util.*;

public class SVTrapLater {
    static final ScopedValue<String> USER = ScopedValue.newInstance();

    public static void main(String[] args) {
        List<Runnable> callbacks = new ArrayList<>();
        ScopedValue.where(USER, "alice").run(() -> {
            System.out.println("inside run: " + USER.orElse("nobody"));
            callbacks.add(() -> System.out.println("callback: " + USER.orElse("nobody")));
        });
        callbacks.forEach(Runnable::run);
    }
}
```

**Answer:**

```text
inside run: alice
callback: nobody
```

Lambda `USER` variable capture karta hai, uski **binding** nahi. Binding dynamic scope ki hai: callback `run` khatam hone ke baad chala, tab `USER` unbound tha. `orElse` ki jagah `get()` hota toh `NoSuchElementException`. Fix: value scope ke andar local variable mein nikaalo (`String u = USER.get();`) aur woh capture karo, ya callback ko khud `where(...).run(...)` ke andar chalao.

::: card
@q `ThreadLocal` kya hai aur kab use karte ho?
@a Ek variable jiski har thread ki apni independent copy hoti hai; `get`/`set` sirf current thread ki value dekhte hain, toh lock nahi chahiye (thread confinement). Use cases: non-thread-safe object ki per-thread copy, request context (user, tenant) bina parameter ke deep code tak, logging MDC/correlation id, aur frameworks ka "current" state (Spring transaction, security context). Hamesha `private static final` aur `try/finally` mein `remove()` ke saath.
:::

::: card
@q ThreadLocal ki value actually kahan store hoti hai?
@a ThreadLocal ke andar nahi. Har `Thread` object ke paas `threadLocals` field hai (type `ThreadLocal.ThreadLocalMap`), aur `ThreadLocal` object us map ki key hai. `get()` current thread ka map nikaal ke `this` se lookup karta hai. Map ko sirf owner thread touch karta hai, isliye koi contention nahi, aur thread khatam hone pe JDK map ko null kar deta hai.
:::

::: card
@q `ThreadLocalMap` ka structure kya hai?
@a Custom open-addressing hash table, linear probing ke saath (HashMap nahi). Initial capacity 16, 2/3 load factor pe resize. Har ThreadLocal ka hash ek global counter mein `0x61c88647` jod ke banta hai (Fibonacci hashing). `Entry extends WeakReference<ThreadLocal<?>>`: key weak, value strong. Stale entries (key GC ho gayi) `get`/`set`/`remove` ke dauraan opportunistically expunge hoti hain.
:::

::: card
@q ThreadLocal memory leak kaise hota hai?
@a Value thread ke map mein strong reference se rehti hai. Thread pool ke threads kabhi nahi marte, toh `remove()` na karo toh value thread ki poori life tak zinda: har pool thread pe ek copy. Key aam taur pe `static final` hai, toh weak key kabhi clear nahi hoti. Key clear ho bhi jaaye toh stale entry ki value tab tak rehti hai jab tak us thread pe expunge na ho. App servers mein value webapp classloader ko pakad ke Metaspace leak karti hai.
:::

::: card
@q Key weak reference hai, phir bhi leak kyun hota hai?
@a Teen wajah: (1) ThreadLocal usually `static final` hai, class ka static field key ko strongly hold karta hai; (2) weak sirf key hai, value strong hai, aur stale entry ka cleanup tabhi hota hai jab us thread pe koi get/set/remove us slot tak pahunche; (3) value apni class → classloader → static field ke through key ko hi strongly reachable bana sakti hai. Weak keys sirf map ko dead ThreadLocals se bharne se rokti hain; asli fix `remove()` hai.
:::

::: card
@q App server mein ThreadLocal se classloader leak kaise hota hai?
@a Tomcat ke worker threads server ke classloader ke hain aur server ki life tak jeete hain. Webapp ki class ka object ThreadLocal value mein reh gaya, toh chain banti hai: worker thread → threadLocals → value → uski class → WebappClassLoader → us app ki saari classes. Undeploy/redeploy ke baad purana classloader GC nahi hota, har redeploy pe Metaspace bharta hai, end mein `OutOfMemoryError: Metaspace`. Tomcat warning log karta hai aur `ThreadLocalLeakPreventionListener` threads renew karta hai, par fix `remove()` hai.
:::

::: card
@q Thread pool ke saath ThreadLocal ka sabse khatarnak bug kya hai?
@a Data bleeding: pool thread agli request ke liye reuse hota hai, aur pichhli request ki value (user, tenant, trace id) ab bhi map mein hai. Agar agli request value set nahi karti (anonymous request, conditional set, exception path), toh woh pichhle user ki identity dekh leti hai: authorization bypass ya cross-tenant data leak. Intermittent hota hai aur tests mein nahi pakda jaata.
:::

::: card
@q ThreadLocal cleanup ka sahi pattern kya hai?
@a Jo code set kare wahi `try { set; work } finally { remove(); }` kare, ek hi method mein. Request ki boundary pe karo: servlet filter (sabse robust), interceptor ka `afterCompletion`, message listener wrapper, job wrapper. Set conditional ho tab bhi cleanup unconditional. Nesting ho sakti hai toh pichhli value restore karo. `set(null)` nahi, `remove()`.
:::

::: card
@q `set(null)` aur `remove()` mein kya farak hai?
@a `set(null)` entry rakhta hai, bas value null kar deta hai; `withInitial`/`initialValue` wale ThreadLocal pe agla `get()` null dega, initial value nahi. `remove()` entry hi hata deta hai, toh agla `get()` `initialValue()` dobara chalata hai aur map mein stale value nahi bachti. Cleanup ke liye hamesha `remove()`.
:::

::: card
@q ThreadLocal static kyun hona chahiye? Instance field banaya toh kya hoga?
@a Har `ThreadLocal` object ek alag key hai. Instance field banaya toh har object ka apna variable ban jaata hai: ek object se set kiya value doosre object se nahi dikhega, aur har naya object thread ke map mein nayi entry daalta hai jo baad mein stale entries ban ke memory pakadti hain. Normal use `private static final ThreadLocal<T>` hai, jaisa JDK javadoc bhi kehta hai.
:::

::: card
@q `InheritableThreadLocal` kya hai aur thread pool ke saath kyun toot-ta hai?
@a Thread ke constructor mein parent thread ki inheritable values child mein copy ho jaati hain (`childValue`, default shallow, same reference). Copy sirf creation pe hoti hai. Pool threads ek baar (kisi pehli request ke andar) bante hain aur hazaron tasks chalate hain, toh woh hamesha pehli request ki value dikhate hain, ya kuch bhi nahi. Sirf short-lived, khud banaye child threads ke liye theek hai.
:::

::: card
@q `CompletableFuture` ya `@Async` mein ThreadLocal context kaise propagate karoge?
@a Executors apne aap ThreadLocal nahi le jaate. Pattern: submit ke waqt value capture, worker pe set, `finally` mein pichhli value restore (remove nahi, kyunki task caller thread pe bhi chal sakta hai, jaise `CallerRunsPolicy`). Spring mein `TaskDecorator` (MDC copy), Spring Security ke `DelegatingSecurityContextExecutorService`, ya Micrometer context-propagation (`ContextPropagatingTaskDecorator`) jo saare registered ThreadLocals ek saath capture/restore karta hai.
:::

::: card
@q Spring kahan-kahan ThreadLocal use karta hai?
@a `TransactionSynchronizationManager`: `@Transactional` ka connection/EntityManager aur synchronizations current thread se bind. `SecurityContextHolder`: logged-in `Authentication` (default `MODE_THREADLOCAL`). `RequestContextHolder` aur `LocaleContextHolder`: current request attributes aur locale. Isliye naye thread ya `@Async` mein transaction, security context aur request attributes nahi milte jab tak explicitly propagate na karo.
:::

::: card
@q `@Transactional` method ke andar `@Async` ya naya thread chalaya. Kya woh same transaction mein hai?
@a Nahi. Transaction ka connection `TransactionSynchronizationManager` ke ThreadLocal mein current thread se bound hai. Naye thread ka map khaali hai, toh woh naya connection lega aur apni alag transaction mein (ya bina transaction) chalega. Outer rollback use undo nahi karega, aur woh outer ka uncommitted data bhi nahi dekhega.
:::

::: card
@q `SimpleDateFormat` ko thread-safe kaise use karoge? Aaj kya karoge?
@a `SimpleDateFormat` mutable `Calendar` rakhta hai; shared instance pe concurrent `parse` galat dates aur `NumberFormatException` deta hai. Purana fix: `ThreadLocal.withInitial(() -> new SimpleDateFormat(...))`, har thread ki ek copy. Aaj: `java.time.format.DateTimeFormatter`, jo immutable aur thread-safe hai, `static final` share karo; ThreadLocal ki zaroorat hi nahi.
:::

::: card
@q Virtual threads ke saath ThreadLocal mein kya problem hai?
@a Virtual threads ThreadLocal support karte hain (har virtual thread ka apna map, carrier ka nahi). Par woh pool nahi hote, toh per-thread cache har task pe naya object banata hai (cache bekaar), aur lakhs concurrent virtual threads × per-thread copy = bahut memory. Virtual threads ko pool mat karo; mehenge objects ke liye shared thread-safe object ya explicit pool lo; request context ke liye `ScopedValue`. JDK 25 mein `-Djdk.traceVirtualThreadLocals` se pata chalta hai kaun set kar raha hai.
:::

::: card
@q `ScopedValue` kya hai aur ThreadLocal se behtar kaise?
@a Java 25 mein final (JEP 506). `ScopedValue.where(KEY, value).run(...)`/`.call(...)`: value sirf us call ke dynamic scope ke liye bound, khatam hote hi (exception pe bhi) unbind. Immutable: `set()` nahi, sirf nested rebind. Leak ya bleeding possible hi nahi. `StructuredTaskScope.fork()` ke subtasks sasta inherit karte hain; plain executors nahi. Bahar `get()` → `NoSuchElementException`, isliye `isBound`/`orElse`.
:::

::: card
@q ScopedValue aane ke baad ThreadLocal kab use karoge?
@a Jab value thread ke saath mutable ya long-lived rehni chahiye: per-thread cache (platform pool pe mehenga object), callee ka value set karke caller ko dena (two-way), ya existing frameworks jo ThreadLocal pe hain (Spring transactions/security, MDC). ScopedValue caller se callee tak one-way, immutable context ke liye hai: user, tenant, request id.
:::

::: card
@q MDC kya hai, aur async code mein correlation id kyun gayab ho jaata hai?
@a MDC (SLF4J Mapped Diagnostic Context) logging framework ka per-thread map hai (Logback mein ThreadLocal pe bana); filter `MDC.put("correlationId", id)` karta hai aur pattern `%X{correlationId}` har log line mein daal deta hai. Async task doosre thread pe chalta hai jiska MDC alag hai, toh id gayab. Fix: `TaskDecorator` mein `MDC.getCopyOfContextMap()` capture, worker pe `setContextMap`, `finally` mein restore/clear; ya Micrometer context-propagation. Aur filter ke `finally` mein `MDC.remove`.
:::

::: quiz
@q `ThreadLocal<String> USER` ki values physically kahan store hoti hain?
@options
- `ThreadLocal` object ke andar ek `ConcurrentHashMap<Thread, String>` mein
- Har `Thread` object ke `threadLocals` map mein, jahan `USER` key hai
- JVM ke ek global static map mein
- Thread ke stack frames mein
@answer 2
@explain Har Thread ke paas apna `ThreadLocalMap` hai; ThreadLocal object sirf key hai. Isi wajah se lock nahi chahiye aur thread marne pe values bhi garbage ban jaati hain.
:::

::: quiz
@q 1 thread ka fixed pool. Task 1: `USER.set("alice")`, phir kaam, koi `remove()` nahi. Task 2 (baad mein, same pool): `USER.get()` kya dega?
@options
- `null`, kyunki har task naya context leta hai
- `"alice"`, kyunki pool ka same thread reuse hua aur value uske map mein padi hai
- `IllegalStateException`
- Undefined, kabhi `null` kabhi `"alice"`, kyunki 1 thread pe bhi race hai
@answer 2
@explain Pool thread task ke baad marta nahi; uska `threadLocals` map bhi saath rehta hai. Yahi data bleeding hai. Fix: `try/finally` mein `remove()`.
:::

::: quiz
@q `ThreadLocal<String> TL = ThreadLocal.withInitial(() -> "en");` Ek thread `TL.set(null);` karta hai, phir `TL.get()`. Result?
@options
- `"en"`
- `null`
- `NullPointerException`
- Pehle `"en"`, phir `null`
@answer 2
@explain `set(null)` entry rakhta hai with null value; entry maujood hai toh `initialValue()` nahi chalta. `remove()` ke baad `get()` `"en"` deta.
:::

::: quiz
@q `ThreadLocalMap` mein weak reference kis cheez pe hai, aur iska practical matlab kya hai?
@options
- Value pe; value GC hote hi entry hat jaati hai, toh leak impossible hai
- Key (ThreadLocal object) pe; value strong hai, toh `remove()` ke bina value thread ki life tak reh sakti hai
- Thread pe; thread idle ho toh map clear ho jaata hai
- Kisi pe nahi; sab strong references hain
@answer 2
@explain `Entry extends WeakReference<ThreadLocal<?>>` with strong `value`. Static ThreadLocal ki key kabhi clear nahi hoti, aur clear ho bhi jaaye toh stale value expunge tak rehti hai.
:::

::: quiz
@q `InheritableThreadLocal` ki value child thread mein kab copy hoti hai?
@options
- Har baar jab child `get()` kare, parent ki latest value
- Child `Thread` object ke construction ke waqt, ek baar
- Executor mein task submit hone pe
- Kabhi nahi, sirf virtual threads mein hoti hai
@answer 2
@explain Thread constructor parent ka inheritable map copy karta hai. Isliye pool threads us request ki value pakad lete hain jiske dauraan woh bane, aur baad ke tasks ko galat value dikhti hai.
:::

::: quiz
@q Java 25 mein ye code kya karega?
```java nocheck
static final ScopedValue<String> USER = ScopedValue.newInstance();
// ...
ScopedValue.where(USER, "alice").run(() -> service());
System.out.println(USER.get());
```
@options
- `alice` print karega
- `null` print karega
- `NoSuchElementException` phenkega, kyunki `run` ke bahar `USER` bound nahi hai
- Compile nahi hoga, `ScopedValue` sirf preview mein hai
@answer 3
@explain Binding sirf `run` ke dynamic scope tak hai. Bahar `get()` `NoSuchElementException: ScopedValue not bound` deta hai. ScopedValue Java 25 mein final hai (JEP 506), preview flag nahi chahiye.
:::

::: quiz
@q `ScopedValue.where(REQ, "r1").run(...)` ke andar se task bheja. Kis case mein task ko `REQ` ki binding milegi?
@options
- `ExecutorService.submit()` se bheja task
- `CompletableFuture.supplyAsync()` se bheja task
- `StructuredTaskScope.fork()` se bana subtask
- Teeno mein
@answer 3
@explain ScopedValue sirf structured case mein inherit hota hai: `StructuredTaskScope` (Java 25 mein preview) ke forked subtasks. Plain executors mein scope ke andar value capture karke task mein dobara bind karo.
:::

::: quiz
@q `ThreadLocal.withInitial(() -> new byte[64 * 1024])` buffer cache, 10000 tasks `Executors.newVirtualThreadPerTaskExecutor()` pe. Kitne buffers banenge?
@options
- Utne jitne CPU cores (carrier threads)
- 1, kyunki ThreadLocal static hai
- Lagbhag 10000, kyunki har task ka naya virtual thread hai aur uska apna map
- 0, virtual threads ThreadLocal support nahi karte
@answer 3
@explain Virtual threads pool nahi hote aur har virtual thread ki apni ThreadLocal copy hoti hai (carrier ki nahi). Per-thread cache har task pe naya object banata hai. Mere run mein 10000 buffers bane, platform pool of 8 pe sirf 8.
:::

::: quiz
@q Request filter ke liye inme se sabse sahi cleanup kaunsa hai?
@options
- `CTX.set(u); chain.doFilter(req, res); CTX.remove();`
- `CTX.set(u); try { chain.doFilter(req, res); } finally { CTX.remove(); }`
- `CTX.set(u); chain.doFilter(req, res); CTX.set(null);`
- Kuch nahi, weak keys GC pe apne aap saaf kar dengi
@answer 2
@explain Pehle option mein exception pe `remove()` skip hota hai, teesre mein entry bachi rehti hai, aur weak keys static ThreadLocal ki value kabhi saaf nahi karti. `finally` mein `remove()` har path pe thread ko saaf lautata hai.
:::
