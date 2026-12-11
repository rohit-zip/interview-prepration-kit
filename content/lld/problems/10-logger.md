# Machine coding: Logger

"Ek logging framework banao" sunke lagta hai ki `System.out.println` pe ek wrapper likhna hai. Interviewer ka plan kuch aur hota hai. Wo dekhna chahta hai ki tum ek chhote se problem mein kitne design faisle pehchaan lete ho: levels aur unka inheritance, ek logger kai jagah likhe (console, file), format badalne layak ho, noisy lines filter hon, aur sabse bada sawaal: **request thread ko disk I/O ke liye wait na karna pade, phir bhi shutdown pe ek bhi line na khoye.**

Ye problem patterns ka ek chhota museum hai: Factory + Singleton (logger lookup), Strategy (layouts), Chain of Responsibility (filters, aur hierarchy mein event ka upar jaana), Decorator (async appender jo kisi bhi appender ko wrap kare), aur producer-consumer (async queue). Hum [lld-04](#/topic/lld-04) ka process follow karenge aur end mein ek deterministic demo chalayenge jisme 8 threads 8000 lines likhte hain.

## Problem statement

> Hamari services ke liye ek in-process logging library banao. Developers `LogManager.getLogger("shop.payment")` se logger lein aur `info`, `debug`, `error` likhein. Ops team config se tay kare ki kis package ka kaunsa level dikhe aur logs kahan jaayein (console, file). Kuch logs JSON mein chahiye log pipeline ke liye. Logging se request latency nahi badhni chahiye, aur app band ho toh pending logs likhe jaane chahiye.

### Must-haves

1. **Levels**: `TRACE < DEBUG < INFO < WARN < ERROR`, plus `OFF`. Logger ka level se neeche wali call ignore ho, aur sasti ho (message format bhi na ho).
2. **Named loggers with hierarchy**: `shop.payment.upi` ka parent `shop.payment`, uska `shop`, uska root. Jis logger ka level set nahi, wo parent se inherit kare.
3. **Configuration**: package-wise levels (`ROOT=INFO`, `shop.payment=DEBUG`). Runtime pe badalna possible ho.
4. **Appenders**: console aur file (file ko in-memory simulate kar sakte ho). Ek logger ke kai appenders. Child ka event parent ke appenders tak bhi jaaye (additivity), aur ye band kiya ja sake.
5. **Layouts**: plain pattern (`timestamp level logger - message`) aur JSON.
6. **Async appender**: caller sirf queue mein daale, ek worker thread likhe. Queue full ho toh policy: block ya drop.
7. **Thread safety**: kai threads ek saath log karein. Lines aapas mein na mile, aur ek thread ki lines usi order mein likhi jaayein.
8. **Graceful shutdown**: `flush()` aur `shutdown()` ke baad saari queued lines likhi ja chuki hon.

### Good-to-haves

- Filters (jaise health-check lines drop, par errors hamesha pass).
- `{}` placeholders aur lazy messages (`Supplier`).
- Rolling files, MDC (request id har line mein), dynamic config reload.

### API shape

```text
Logger log = LogManager.getLogger("shop.cart");
log.info("added {} x {} to cart {}", 2, "SKU-42", "C-7");
log.debug(() -> "expensive dump " + cart);       // supplier runs only if DEBUG is on
log.error("payment failed", exception);
```

## Clarifying questions

- **Default level kya hai?** Root ka `INFO`. Koi logger level set nahi karta toh sabse paas wale ancestor ka level.
- **Hierarchy kaise banti hai?** Naam ke dots se, jaise Log4j/Logback. `getLogger("a.b.c")` pe `a` aur `a.b` bhi ban jaate hain agar nahi hain.
- **Timestamp kab ka?** Log call ke time ka, worker ke likhne ke time ka nahi. Async mein ye farak milliseconds ka ho sakta hai, aur incident debug karte waqt sahi time zaroori hai. Clock inject hoga (demo mein fixed time).
- **Ordering guarantee kya hai?** Ek thread ki lines usi order mein. Alag threads ki lines ka global order wo hai jisme wo queue mein gayi; isse zyada (jaise timestamp se sorted) promise nahi.
- **Queue full ho toh?** Configurable: `BLOCK` (caller wait kare, koi line na khoye) ya `DROP` (caller kabhi na ruke, dropped count badhe). Default `BLOCK`.
- **Shutdown pe?** `shutdown()` har appender ko ek baar close kare; async appender pehle queue khaali kare. Shutdown ke baad aayi lines drop (aur gini jaayein).
- **Appender fail ho toh?** (Disk full, galat format.) Log call kabhi exception na phenke; failure gina jaaye. Logging ki wajah se request fail hona sabse bura outcome hai.
- **File kaisi?** Real file nahi; `MemoryFileAppender` same contract (append, flush, close) ke saath memory mein lines rakhega. Real file ke liye `BufferedWriter` lagega, design same.
- **Scale?** Single JVM, request threads + background jobs. Log shipping (ELK, Loki) out of scope, wo [hld-22](#/topic/hld-22) ka topic hai.

::: tip
"Timestamp kab capture hota hai?" ek aisa sawaal hai jo async design ke baare mein tumhari samajh dikhata hai. Event caller thread pe banta hai (time, thread name, message sab wahin), worker sirf likhta hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Level` | Enum | Severity order; `isAtLeast()` |
| `LogEvent` | Value object (record) | Ek log line ka sab data: time, level, logger, thread, message, error |
| `Logger` | Entity | Naam, parent, apna level (ya inherit), appenders, additivity; `info/debug/...` |
| `LoggerContext` | Registry + factory | Naam → logger, hierarchy banana, config, filters, clock, shutdown |
| `LogManager` | Singleton holder | Process-wide default context, app code ke liye |
| `Layout` / `PatternLayout` / `JsonLayout` | Strategy | Event → text |
| `Appender` + `ConsoleAppender`, `MemoryFileAppender` | Strategy / sink | Text kahan jaaye |
| `AsyncAppender` | Decorator | Kisi bhi appender ko queue + worker ke peeche rakhe |
| `OverflowPolicy` | Enum | `BLOCK` ya `DROP` |
| `LogFilter`, `FilterChain`, `Decision` | Chain of Responsibility | `ACCEPT` / `DENY` / `NEUTRAL` |

```mermaid
classDiagram
    class Appender
    <<interface>> Appender
    class Layout
    <<interface>> Layout
    class LogFilter
    <<interface>> LogFilter
    LoggerContext "1" *-- "many" Logger
    Logger --> Logger : parent
    Logger o-- Appender
    LoggerContext --> FilterChain
    FilterChain o-- LogFilter
    Appender <|.. ConsoleAppender
    Appender <|.. MemoryFileAppender
    Appender <|.. AsyncAppender
    AsyncAppender --> Appender : wraps
    ConsoleAppender --> Layout
    MemoryFileAppender --> Layout
    Layout <|.. PatternLayout
    Layout <|.. JsonLayout
```

Teen alag sawaal, teen alag abstractions: **kya log karna hai** (`Logger` + level + filters), **kaise dikhna hai** (`Layout`), **kahan jaana hai** (`Appender`). Ye split hi poore design ki reedh hai. Console pe pattern aur file mein JSON chahiye? Do appenders, do layouts, logger same.

## Design decisions and patterns

### Factory + registry + singleton: `LoggerContext` aur `LogManager`

`getLogger(name)` ek factory method hai ([lld-05](#/topic/lld-05)) jo same naam pe hamesha **same instance** deta hai, kyunki level aur appenders logger pe set hote hain; do instances bane toh config ek pe lagega aur logs doosre se jaayenge.

- `LoggerContext` ek normal class hai: constructor mein clock, andar `ConcurrentHashMap<String, Logger>`. Tests aur ye demo apna context banate hain, isliye har test isolated hai.
- `LogManager` process-wide default context deta hai, **holder idiom** se (lazy, thread-safe, bina `synchronized` ke). App code ko har jagah context pass nahi karna padta, aur ye wahi trade-off hai jo SLF4J/Log4j bhi lete hain: logging ek cross-cutting concern hai jahan ek global entry point practical hai. Business services ke liye singleton se bachte hain, yahan nahi.

### Strategy: `Layout`

Format badalna (pattern, JSON, kal logfmt) ek class hai. Appender layout ko call karta hai, khud format nahi jaanta. `PatternLayout(withThread)` mein ek chhota option hai; asli frameworks `%d %-5p [%t] %c - %m%n` jaisa pattern parse karte hain, jo extension hai.

### Chain of Responsibility: filters aur hierarchy

Do jagah chain dikhti hai ([lld-10](#/topic/lld-10)):

1. **Filters**: har filter `ACCEPT`, `DENY` ya `NEUTRAL` bolta hai. Pehla non-neutral jawab final hai; sab neutral rahe toh pass. Demo ki chain: `ErrorsAlwaysPass` (error ho toh turant accept, aage ke filters skip) → `KeywordDenyFilter("healthcheck")`. Isliye `GET /healthcheck 200` gaya, par `healthcheck failed` error bach gaya. Order matter karta hai, aur yahi CoR ki taakat hai: rules alag classes mein, order config mein.
2. **Hierarchy**: event `shop.payment.upi` ke appenders ko milta hai, phir `shop.payment` ke, phir root ke, jab tak koi logger `additive = false` na bole. Har level "main bhi handle karunga, aur aage bhejun ya nahi" decide karta hai.

### Decorator: `AsyncAppender`

`AsyncAppender implements Appender` aur andar ek `Appender delegate` rakhta hai ([lld-07](#/topic/lld-07)). Logger ko pata hi nahi ki likhna turant ho raha hai ya queue ke baad. Kisi bhi appender (file, console, kal HTTP) ko async banana = ek wrap. Andar producer-consumer hai ([mt-14](#/topic/mt-14)): callers producers, ek worker consumer, beech mein `ArrayBlockingQueue` ([mt-09](#/topic/mt-09)).

Queue mein teen tarah ke items jaate hain: `LogEvent`, `FlushMarker` (ek `CountDownLatch` ke saath, [mt-10](#/topic/mt-10)), aur `POISON`. Queue FIFO hai, toh jab worker marker tak pahunchta hai, us se pehle ki saari lines likhi ja chuki hain. `flush()` bas marker daal ke latch pe wait karta hai. Ye "flush barrier" trick bahut kaam ki hai.

### Cheap disabled logs

`log()` ka pehla kaam `isEnabled(level)` hai: disabled hai toh event, timestamp, string format kuch nahi banta. Varargs array phir bhi banta hai (Java ki limitation), isliye hot path ke liye `debug(Supplier<String>)` diya: supplier tabhi chalta hai jab DEBUG on ho. Demo mein `cart.debug(supplier)` ne supplier chalaya hi nahi (count 1, sirf `upi` wala chala).

### Jo humne jaan-boojh ke nahi kiya

- **`Logger` ki subclasses per level** ya per destination: level data hai, destination appender hai. Inheritance ki zaroorat nahi.
- **Har log call pe `synchronized` logger**: lock appender pe hai (jo shared resource hai: ek stream), logger pe nahi. Alag appenders ek doosre ko nahi rokte.
- **Worker ko non-daemon banana**: non-daemon worker JVM ko band nahi hone deta agar kisi ne `shutdown()` nahi bulaya. Daemon + explicit shutdown (ya shutdown hook) behtar.
- **Pattern string parser**: 90 minute mein do layouts kaafi hain; parser extension mein bolo.

### SOLID quick notes

- **S**: Logger decide karta hai *kya*, Layout *kaisa*, Appender *kahan*, AsyncAppender *kab*.
- **O**: naya appender, layout ya filter = nayi class; `Logger` untouched.
- **L**: `AsyncAppender` kisi bhi jagah `Appender` ki tarah chal jaata hai; `close()` ka contract (sab likho, phir band) wo bhi nibhata hai.
- **I**: `Appender` mein `flush`/`close` default methods hain, toh simple appenders sirf `append` likhte hain.
- **D**: `Logger` aur `LoggerContext` interfaces (`Appender`, `Layout`, `LogFilter`, `java.time.Clock`) pe depend karte hain.

## Java code

Ek file, seedha run. Project mein packages: `api/` (Logger, LogManager, Level), `core/` (LoggerContext, LogEvent, FilterChain), `appender/`, `layout/`, `filter/`. Clock ke liye yahan `java.time.Clock` use kiya: production mein `Clock.systemUTC()`, demo mein `Clock.fixed(...)`.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.Supplier;

// ========== model ==========
enum Level {
    TRACE, DEBUG, INFO, WARN, ERROR, OFF;                                // declaration order = severity
    boolean isAtLeast(Level other) { return compareTo(other) >= 0; }
}

record LogEvent(Instant time, Level level, String logger, String thread, String message, Throwable error) {}

// ========== layouts: event -> text ==========
interface Layout { String format(LogEvent e); }

final class PatternLayout implements Layout {                            // "2026-12-11T10:15:30Z INFO [main] shop.cart - msg"
    private static final DateTimeFormatter ISO = DateTimeFormatter.ISO_INSTANT;
    private final boolean withThread;
    PatternLayout(boolean withThread) { this.withThread = withThread; }
    @Override public String format(LogEvent e) {
        StringBuilder sb = new StringBuilder()
                .append(ISO.format(e.time())).append(' ')
                .append(String.format("%-5s", e.level())).append(' ');
        if (withThread) sb.append('[').append(e.thread()).append("] ");
        sb.append(e.logger()).append(" - ").append(e.message());
        if (e.error() != null) sb.append(" | ").append(e.error().getClass().getSimpleName())
                .append(": ").append(e.error().getMessage());
        return sb.toString();
    }
}

final class JsonLayout implements Layout {
    @Override public String format(LogEvent e) {
        return "{\"ts\":\"" + e.time() + "\",\"level\":\"" + e.level() + "\",\"logger\":\"" + e.logger()
                + "\",\"msg\":\"" + escape(e.message()) + "\"}";
    }
    private static String escape(String s) { return s.replace("\\", "\\\\").replace("\"", "\\\""); }
}

// ========== filters: a chain of responsibility ==========
enum Decision { ACCEPT, DENY, NEUTRAL }                                  // NEUTRAL = "not my call, ask the next one"

interface LogFilter { Decision decide(LogEvent e); }

final class KeywordDenyFilter implements LogFilter {                     // drop noisy lines such as health checks
    private final String keyword;
    KeywordDenyFilter(String keyword) { this.keyword = keyword; }
    @Override public Decision decide(LogEvent e) { return e.message().contains(keyword) ? Decision.DENY : Decision.NEUTRAL; }
}

final class ErrorsAlwaysPass implements LogFilter {                      // short-circuits the rest of the chain
    @Override public Decision decide(LogEvent e) { return e.level().isAtLeast(Level.ERROR) ? Decision.ACCEPT : Decision.NEUTRAL; }
}

final class FilterChain {
    private final List<LogFilter> filters;
    FilterChain(List<LogFilter> filters) { this.filters = List.copyOf(filters); }
    boolean allows(LogEvent e) {
        for (LogFilter f : filters) {
            Decision d = f.decide(e);
            if (d != Decision.NEUTRAL) return d == Decision.ACCEPT;      // first non-neutral answer wins
        }
        return true;                                                     // nobody objected
    }
}

// ========== appenders: where lines go ==========
interface Appender extends AutoCloseable {
    void append(LogEvent e);
    default void flush() { }
    @Override default void close() { flush(); }
}

final class ConsoleAppender implements Appender {
    private final Layout layout;
    ConsoleAppender(Layout layout) { this.layout = layout; }
    @Override public synchronized void append(LogEvent e) { System.out.println(layout.format(e)); }  // whole line, no interleaving
}

// Stands in for a file: same contract (append lines, flush, close), but kept in memory for the demo.
final class MemoryFileAppender implements Appender {
    private final String path;
    private final Layout layout;
    private final List<String> lines = new ArrayList<>();               // guarded by this
    private boolean closed;
    MemoryFileAppender(String path, Layout layout) { this.path = path; this.layout = layout; }
    @Override public synchronized void append(LogEvent e) {
        if (closed) throw new IllegalStateException(path + " is closed");
        lines.add(layout.format(e));
    }
    @Override public synchronized void close() { closed = true; }
    synchronized List<String> lines() { return List.copyOf(lines); }
}

enum OverflowPolicy { BLOCK, DROP }

// Callers only enqueue; one worker thread does the slow I/O, in queue order.
final class AsyncAppender implements Appender {
    private static final LogEvent POISON = new LogEvent(Instant.EPOCH, Level.OFF, "", "", "<poison>", null);
    private final Appender delegate;
    private final BlockingQueue<Object> queue;                           // LogEvent, FlushMarker or POISON
    private final OverflowPolicy overflow;
    private final Thread worker;
    private final AtomicLong dropped = new AtomicLong();
    private final AtomicBoolean closed = new AtomicBoolean();

    private record FlushMarker(CountDownLatch done) {}

    AsyncAppender(Appender delegate, int capacity, OverflowPolicy overflow) {
        this.delegate = delegate;
        this.queue = new ArrayBlockingQueue<>(capacity);
        this.overflow = overflow;
        this.worker = new Thread(this::drainLoop, "async-log-writer");
        this.worker.setDaemon(true);                                     // never keeps the JVM alive on its own
        this.worker.start();
    }

    @Override public void append(LogEvent e) {
        if (closed.get()) { dropped.incrementAndGet(); return; }
        if (overflow == OverflowPolicy.DROP) {
            if (!queue.offer(e)) dropped.incrementAndGet();              // never slow down the caller
            return;
        }
        try { queue.put(e); }                                            // back-pressure: caller waits for space
        catch (InterruptedException ie) { Thread.currentThread().interrupt(); dropped.incrementAndGet(); }
    }

    @Override public void flush() {                                      // returns once everything queued so far is written
        if (closed.get()) return;
        CountDownLatch done = new CountDownLatch(1);
        try {
            queue.put(new FlushMarker(done));
            done.await();
        } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
    }

    @Override public void close() {                                      // graceful: drain, then stop the worker
        if (!closed.compareAndSet(false, true)) return;                 // only the first close() does the work
        try {
            queue.put(POISON);
            worker.join();
        } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
        for (Object late; (late = queue.poll()) != null; ) {            // raced in just before "closed" was seen
            if (late instanceof LogEvent e) delegate.append(e);
            else if (late instanceof FlushMarker(CountDownLatch done)) done.countDown();   // never strand a flusher
        }
        delegate.close();
    }

    long dropped() { return dropped.get(); }

    private void drainLoop() {
        try {
            while (true) {
                Object item = queue.take();
                if (item == POISON) break;
                if (item instanceof FlushMarker(CountDownLatch done)) { delegate.flush(); done.countDown(); continue; }
                try { delegate.append((LogEvent) item); }
                catch (RuntimeException ex) { dropped.incrementAndGet(); }    // a bad line must not kill the worker
            }
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }
}

// ========== loggers: a dot-separated hierarchy ==========
final class Logger {
    private final String name;
    private final Logger parent;                                         // null only for the root
    private final LoggerContext context;
    private volatile Level level;                                        // null = inherit from parent
    private volatile boolean additive = true;                            // also send to the parent's appenders?
    private final List<Appender> appenders = new CopyOnWriteArrayList<>();

    Logger(String name, Logger parent, LoggerContext context) {
        this.name = name; this.parent = parent; this.context = context;
    }

    String name() { return name; }
    void setLevel(Level level) { this.level = level; }
    void setAdditive(boolean additive) { this.additive = additive; }
    void addAppender(Appender a) { appenders.add(a); }
    List<Appender> appenders() { return appenders; }

    Level effectiveLevel() {
        for (Logger l = this; l != null; l = l.parent) if (l.level != null) return l.level;
        return Level.INFO;
    }

    boolean isEnabled(Level lvl) { return lvl != Level.OFF && lvl.isAtLeast(effectiveLevel()); }

    void trace(String fmt, Object... args) { log(Level.TRACE, null, fmt, args); }
    void debug(String fmt, Object... args) { log(Level.DEBUG, null, fmt, args); }
    void info(String fmt, Object... args)  { log(Level.INFO, null, fmt, args); }
    void warn(String fmt, Object... args)  { log(Level.WARN, null, fmt, args); }
    void error(String msg, Throwable t)    { log(Level.ERROR, t, msg); }
    void debug(Supplier<String> lazy) { if (isEnabled(Level.DEBUG)) log(Level.DEBUG, null, lazy.get()); }

    private void log(Level lvl, Throwable t, String fmt, Object... args) {
        if (!isEnabled(lvl)) return;                                     // cheapest check first: no formatting cost
        LogEvent e = new LogEvent(context.now(), lvl, name, Thread.currentThread().getName(), format(fmt, args), t);
        if (!context.filters().allows(e)) return;
        for (Logger l = this; l != null; l = l.parent) {
            for (Appender a : l.appenders) a.append(e);
            if (!l.additive) break;
        }
    }

    static String format(String fmt, Object... args) {                  // "{}" placeholders, like SLF4J
        if (args == null || args.length == 0) return fmt;
        StringBuilder sb = new StringBuilder();
        int from = 0, i = 0, at;
        while (i < args.length && (at = fmt.indexOf("{}", from)) >= 0) {
            sb.append(fmt, from, at).append(args[i++]);
            from = at + 2;
        }
        return sb.append(fmt.substring(from)).toString();
    }
}

final class LoggerContext {
    static final String ROOT = "ROOT";
    private final ConcurrentHashMap<String, Logger> loggers = new ConcurrentHashMap<>();
    private final Clock clock;
    private volatile FilterChain filters = new FilterChain(List.of());

    LoggerContext(Clock clock) {
        this.clock = clock;
        loggers.put(ROOT, new Logger(ROOT, null, this));
    }

    Logger root() { return loggers.get(ROOT); }

    Logger getLogger(String name) {
        if (name == null || name.isBlank() || name.equals(ROOT)) return root();
        Logger existing = loggers.get(name);
        if (existing != null) return existing;
        int dot = name.lastIndexOf('.');
        Logger parent = dot < 0 ? root() : getLogger(name.substring(0, dot));   // create parents first, outside computeIfAbsent
        return loggers.computeIfAbsent(name, n -> new Logger(n, parent, this)); // one instance per name, even under races
    }

    void configure(Map<String, Level> levels) { levels.forEach((n, l) -> getLogger(n).setLevel(l)); }
    void setFilters(List<LogFilter> chain) { filters = new FilterChain(chain); }
    FilterChain filters() { return filters; }
    Instant now() { return clock.instant(); }

    void shutdown() {                                                    // flush + close every appender exactly once
        Set<Appender> all = Collections.newSetFromMap(new IdentityHashMap<>());
        loggers.values().forEach(l -> all.addAll(l.appenders()));
        all.forEach(Appender::close);
    }
}

// Process-wide entry point for app code; tests and this demo build their own LoggerContext instead.
final class LogManager {
    private LogManager() { }
    private static final class Holder { static final LoggerContext CONTEXT = new LoggerContext(Clock.systemUTC()); }
    static Logger getLogger(String name) { return Holder.CONTEXT.getLogger(name); }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-11T10:15:30Z"), ZoneOffset.UTC);
        LoggerContext ctx = new LoggerContext(fixed);
        ctx.root().addAppender(new ConsoleAppender(new PatternLayout(false)));
        ctx.configure(Map.of(LoggerContext.ROOT, Level.INFO, "shop.payment", Level.DEBUG));

        System.out.println("-- levels and the hierarchy");
        Logger cart = ctx.getLogger("shop.cart");
        Logger upi = ctx.getLogger("shop.payment.upi");
        cart.debug("cart debug is hidden, root is INFO");
        cart.info("added {} x {} to cart {}", 2, "SKU-42", "C-7");
        upi.debug("upi inherits DEBUG from shop.payment");
        System.out.println("upi effective level: " + upi.effectiveLevel()
                + ", same instance on second lookup: " + (upi == ctx.getLogger("shop.payment.upi")));

        System.out.println("-- lazy message: the supplier only runs when DEBUG is on");
        AtomicInteger expensiveCalls = new AtomicInteger();
        cart.debug(() -> "cart dump " + expensiveCalls.incrementAndGet());
        upi.debug(() -> "upi dump " + expensiveCalls.incrementAndGet());
        System.out.println("expensive calls: " + expensiveCalls.get());

        System.out.println("-- filter chain");
        ctx.setFilters(List.of(new ErrorsAlwaysPass(), new KeywordDenyFilter("healthcheck")));
        cart.info("GET /healthcheck 200");
        cart.error("healthcheck failed", new IllegalStateException("db down"));

        System.out.println("-- extra appender, additivity off");
        Logger audit = ctx.getLogger("audit");
        MemoryFileAppender auditFile = new MemoryFileAppender("audit.log", new JsonLayout());
        audit.addAppender(auditFile);
        audit.setAdditive(false);                                        // audit lines stay out of the console
        audit.warn("user {} changed role to \"admin\"", "u-9");
        auditFile.lines().forEach(l -> System.out.println("audit.log: " + l));

        System.out.println("-- async appender, flush");
        MemoryFileAppender appFile = new MemoryFileAppender("app.log", new PatternLayout(false));
        AsyncAppender async = new AsyncAppender(appFile, 64, OverflowPolicy.BLOCK);
        Logger orders = ctx.getLogger("shop.orders");
        orders.addAppender(async);
        orders.setAdditive(false);
        for (int i = 1; i <= 3; i++) orders.info("order {} placed", "O-" + i);
        async.flush();                                                   // after this, the file has all 3 lines
        appFile.lines().forEach(l -> System.out.println("app.log: " + l));

        System.out.println("-- concurrency: 8 threads x 1000 lines through one async appender");
        MemoryFileAppender bulkFile = new MemoryFileAppender("bulk.log", new PatternLayout(true));
        AsyncAppender bulkAsync = new AsyncAppender(bulkFile, 128, OverflowPolicy.BLOCK);
        Logger bulk = ctx.getLogger("bulk");
        bulk.addAppender(bulkAsync);
        bulk.setAdditive(false);
        runThreads(8, 1000, bulk);
        ctx.shutdown();                                                  // drains bulkAsync, closes every appender once
        List<String> lines = bulkFile.lines();
        System.out.println("lines written: " + lines.size() + ", dropped: " + bulkAsync.dropped());
        System.out.println("per-thread order preserved: " + perThreadOrdered(lines, 8));

        System.out.println("-- DROP policy under the same load");
        MemoryFileAppender lossyFile = new MemoryFileAppender("lossy.log", new PatternLayout(true));
        AsyncAppender lossy = new AsyncAppender(lossyFile, 16, OverflowPolicy.DROP);
        Logger noisy = new LoggerContext(fixed).getLogger("noisy");
        noisy.addAppender(lossy);
        runThreads(8, 1000, noisy);
        lossy.close();
        System.out.println("written + dropped = " + (lossyFile.lines().size() + lossy.dropped()));
        System.out.println("log after shutdown is ignored, dropped grows: " + dropsAfterClose(lossy, noisy));
    }

    static void runThreads(int threads, int perThread, Logger log) throws InterruptedException {
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> ts = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            Thread th = new Thread(() -> {
                try { start.await(); } catch (InterruptedException e) { return; }
                for (int i = 0; i < perThread; i++) log.info("seq {}", i);
            }, "w" + t);
            ts.add(th);
            th.start();
        }
        start.countDown();
        for (Thread th : ts) th.join();
    }

    // every thread's "seq" numbers must appear as 0,1,2,... in the file
    static boolean perThreadOrdered(List<String> lines, int threads) {
        int[] next = new int[threads];
        for (String line : lines) {
            int t = Integer.parseInt(line.substring(line.indexOf("[w") + 2, line.indexOf(']')));
            int seq = Integer.parseInt(line.substring(line.lastIndexOf(' ') + 1));
            if (seq != next[t]++) return false;
        }
        return Arrays.stream(next).allMatch(n -> n == 1000);
    }

    static boolean dropsAfterClose(AsyncAppender a, Logger log) {
        long before = a.dropped();
        log.info("too late");
        return a.dropped() == before + 1;
    }
}
```

```output
-- levels and the hierarchy
2026-12-11T10:15:30Z INFO  shop.cart - added 2 x SKU-42 to cart C-7
2026-12-11T10:15:30Z DEBUG shop.payment.upi - upi inherits DEBUG from shop.payment
upi effective level: DEBUG, same instance on second lookup: true
-- lazy message: the supplier only runs when DEBUG is on
2026-12-11T10:15:30Z DEBUG shop.payment.upi - upi dump 1
expensive calls: 1
-- filter chain
2026-12-11T10:15:30Z ERROR shop.cart - healthcheck failed | IllegalStateException: db down
-- extra appender, additivity off
audit.log: {"ts":"2026-12-11T10:15:30Z","level":"WARN","logger":"audit","msg":"user u-9 changed role to \"admin\""}
-- async appender, flush
app.log: 2026-12-11T10:15:30Z INFO  shop.orders - order O-1 placed
app.log: 2026-12-11T10:15:30Z INFO  shop.orders - order O-2 placed
app.log: 2026-12-11T10:15:30Z INFO  shop.orders - order O-3 placed
-- concurrency: 8 threads x 1000 lines through one async appender
lines written: 8000, dropped: 0
per-thread order preserved: true
-- DROP policy under the same load
written + dropped = 8000
log after shutdown is ignored, dropped grows: true
```

## Walkthrough

### `cart.info("added {} x {} to cart {}", 2, "SKU-42", "C-7")`

1. `log(INFO, ...)` pehle `isEnabled(INFO)`: `shop.cart` ka apna level null hai, `shop` ka bhi null, root `INFO`. Pass.
2. `LogEvent` banta hai **caller thread pe**: `context.now()` (fixed clock), thread name, aur `{}` placeholders bhare hue message ke saath.
3. `FilterChain.allows(event)`: shuru mein chain khaali hai, toh pass.
4. Hierarchy walk: `shop.cart` ke appenders (koi nahi) → `shop` (koi nahi) → root (`ConsoleAppender`). Root ka console appender `synchronized append` mein poori line ek saath print karta hai.

### `upi.debug(...)`

`shop.payment.upi` ka level null, parent `shop.payment` ka `DEBUG` (config se). Toh effective `DEBUG`, line chhapi. Same instance check: `ctx.getLogger("shop.payment.upi") == upi` true, kyunki registry naam pe ek hi object rakhti hai.

### Audit logger aur additivity

`audit` pe `MemoryFileAppender` + `JsonLayout`, aur `setAdditive(false)`. Walk `audit` ke appender pe likh ke ruk jaata hai, root ke console tak nahi jaata. Isliye console pe audit line nahi aayi; demo ne file ki lines alag se print ki. JSON layout ne message ke andar ke quotes escape kiye.

### Async flow

`orders.info(...)` → `AsyncAppender.append` → `queue.put(event)` aur turant return. Worker thread `take()` karke `appFile.append` karta hai. `async.flush()` ne marker daala aur latch pe ruka; worker teeno events likh ke marker pe pahuncha, `delegate.flush()` chalaya, latch khola. Ab `appFile.lines()` mein teeno lines pakki hain.

### Kyun har class

- **`Level`**: enum declaration order hi severity hai; `compareTo` se comparison, alag number field nahi chahiye.
- **`LogEvent`**: immutable record, toh queue mein daal ke doosre thread ko dena safe hai (koi baad mein badal nahi sakta).
- **`LoggerContext`**: registry, config, filters, clock aur shutdown ek jagah. Tests isolated.
- **`MemoryFileAppender`**: real file ka stand-in; `closed` ke baad append pe exception, jaise band stream pe hota.
- **`Main`**: wiring + demo. Concurrency part mein racing threads kuch print nahi karte; `Main` join ke baad aggregates print karta hai.

## Concurrency

### Race conditions aur unke fixes

| Race | Kya bigadta | Code kya karta hai |
|---|---|---|
| Do threads ek hi appender pe likhein | Ek line ke beech doosri line ke tukde ("INFO shop.cWARN ...") | `append` `synchronized`: poori line ek baar mein |
| Do threads pehli baar `getLogger("x")` karein | Do `Logger` objects, config ek pe, logs doosre se | `computeIfAbsent`: ek naam ka ek instance |
| `getLogger("a.b.c")` parents ko recursively banaye | `computeIfAbsent` ke mapping function ke andar usi map pe doosra `computeIfAbsent` karna allowed nahi; `ConcurrentHashMap` "Recursive update" `IllegalStateException` de sakta hai | Parent pehle (alag call), phir apne liye `computeIfAbsent` |
| Ops runtime pe level badle | Doosre threads purana level dekhte rahein | `level` aur `additive` `volatile` ([mt-03](#/topic/mt-03)) |
| Logging ke beech appender add ho | `ConcurrentModificationException` | `CopyOnWriteArrayList` (writes rare, reads har call pe) |
| Async queue full | Caller block ho ya line khoye | `OverflowPolicy`: `BLOCK` = back-pressure, `DROP` = count karke chhodo |
| `close()` aur `append()` ek saath | Line POISON ke baad queue mein phans jaaye | `closed` flag ke baad aayi lines drop + count; close worker join ke baad queue ka bacha hissa bhi likhta hai |
| `close()` do baar (do shutdown hooks) | Do POISON, ya join pe atakna | `AtomicBoolean.compareAndSet`: sirf pehla close kaam karta hai |
| `flush()` aur `close()` ek saath | Flush karne wala latch pe hamesha atka rahe | Close ke drain loop mein bache markers bhi `countDown` |

### Ordering guarantee

Ek thread ki do calls A, B: A pehle queue mein jaata hai (same thread, sequential `put`), aur queue FIFO hai, aur ek hi worker likhta hai. Toh file mein A pehle. Demo yahi verify karta hai: 8 threads, har thread `seq 0..999` likhta hai, aur file padh ke har thread ke seq numbers 0, 1, 2... order mein mile (`per-thread order preserved: true`). Alag threads ki lines ka aapas mein order interleaving pe depend karta hai, isliye wo print nahi kiya.

Agar worker do hote toh ye guarantee toot jaati: worker 1 ne A uthaya, worker 2 ne B, aur B pehle likh diya. **Ek writer = ordering free mein.** Throughput chahiye toh batching (worker `drainTo` se 100 events ek saath uthaye aur ek I/O call mein likhe), parallel writers nahi.

### BLOCK vs DROP: asli trade-off

| | `BLOCK` | `DROP` |
|---|---|---|
| Line loss | Nahi | Haan, jab queue full |
| Caller latency | Disk slow ho toh request threads rukte hain | Kabhi nahi rukte |
| Kab sahi | Audit, payments, jahan har line chahiye | High-volume debug/access logs |
| Demo | 8000 likhe, 0 dropped | `written + dropped = 8000` (split har run alag) |

Real frameworks beech ka raasta lete hain. Jaise Logback ka `AsyncAppender` default settings mein queue lagbhag bhar jaane pe TRACE/DEBUG/INFO events chhodne lagta hai par WARN/ERROR rakhta hai. Interview mein ye bolna ki "errors kabhi drop nahi honge, debug ho sakte hain" ek senior signal hai (extension 4).

::: warn
Async appender mein ek chhupa deadlock: agar appender khud logging kare (jaise file appender error pe `logger.error(...)` bulaye) aur wo log wapas isi async queue mein jaaye, toh full queue pe worker khud `put` pe ruk jaayega aur koi consumer nahi bachega. Appender ke andar ki errors ke liye alag "status" channel rakho (frameworks isi wajah se internal status logger rakhte hain), ya sirf count karo.
:::

### Graceful shutdown

`LoggerContext.shutdown()` saare loggers ke appenders identity set mein jama karta hai (ek appender kai loggers pe laga ho toh bhi ek hi baar close), aur har ek pe `close()`. `AsyncAppender.close()`: flag set → `POISON` daalo → worker join (POISON tak sab likh diya) → bache items likho → delegate close. Production mein ise JVM shutdown hook se bulao:

```java nocheck
Runtime.getRuntime().addShutdownHook(new Thread(context::shutdown, "log-shutdown"));
```

`kill -9` pe koi hook nahi chalta, toh queue mein padi lines jaayengi. Isliye critical logs (payments audit) ke liye `BLOCK` + chhota queue, ya synchronous appender.

## Extensions the interviewer will ask for

### 1. "Rolling file chahiye: 100 MB pe nayi file"

Naya appender `RollingFileAppender` jo andar ek `RollingPolicy` strategy rakhe: "abhi roll karna hai?" (size ya date) aur "purani file ka naam kya ho". `Logger`, `Layout`, `AsyncAppender` kuch nahi badalta, aur async wrap pehle jaisa chalta hai.

```java
interface RollingPolicy {
    boolean shouldRoll(long currentBytes, int nextLineBytes);
    String archiveName(String base, int index);
}

final class SizeBasedRolling implements RollingPolicy {
    private final long maxBytes;
    SizeBasedRolling(long maxBytes) { this.maxBytes = maxBytes; }
    @Override public boolean shouldRoll(long currentBytes, int nextLineBytes) {
        return currentBytes > 0 && currentBytes + nextLineBytes > maxBytes;
    }
    @Override public String archiveName(String base, int index) { return base + "." + index; }
}
```

Appender ke `synchronized append` mein: `if (policy.shouldRoll(bytes, line.length())) { close current; rename to archiveName; open new; bytes = 0; }`. Roll aur write ek hi lock ke andar, warna do threads ek saath roll kar denge.

### 2. "Har line mein request id chahiye (MDC)"

MDC = per-thread context map. Request filter `MDC.put("requestId", ...)` kare, aur har `LogEvent` banate waqt **caller thread pe** map ki copy event mein jaaye. Ye detail important hai: async worker alag thread hai, wahan `ThreadLocal` padhoge toh worker ka (khaali) context milega.

```java
final class Mdc {
    private static final ThreadLocal<Map<String, String>> CONTEXT = ThreadLocal.withInitial(HashMap::new);
    static void put(String k, String v) { CONTEXT.get().put(k, v); }
    static Map<String, String> snapshot() { return Map.copyOf(CONTEXT.get()); }   // copied into LogEvent
    static void clear() { CONTEXT.remove(); }                                      // in a finally block
}
```

Badlav: `LogEvent` mein `Map<String, String> mdc` field, `Logger.log` mein `Mdc.snapshot()`, layouts mein print. Thread pool pe `clear()` bhoolna = agli request ko purani request id (ThreadLocal leaks, [mt-12](#/topic/mt-12)). Virtual threads aur structured concurrency ke saath `ScopedValue` cleaner option hai ([java-14](#/topic/java-14)).

### 3. "Level runtime pe badalna hai, bina restart"

Already supported: `configure(Map)` aur `setLevel` `volatile` field likhte hain. Extension sirf source ka hai: ek `ConfigSource` (properties file watcher, admin endpoint, ya config server) jo naya map de aur `ctx.configure(...)` bulaye. Spring Boot Actuator ka `loggers` endpoint yahi karta hai. Kisi logger ka level hatana ho (wapas inherit) toh `setLevel(null)`.

### 4. "Queue full ho toh bhi ERROR kabhi drop na ho"

`AsyncAppender.append` mein policy level-aware:

```java nocheck
if (overflow == OverflowPolicy.DROP && !e.level().isAtLeast(Level.WARN)) {
    if (!queue.offer(e)) dropped.incrementAndGet();      // debug/info may be dropped
    return;
}
queue.put(e);                                             // warn/error always wait for space
```

Ya threshold based: queue 80% bhar jaaye tabhi low levels drop karo. Badlav sirf `AsyncAppender` mein, ek naya enum constant ya config field.

### 5. "Logs ko central system (ELK/Loki) pe bhejo"

`HttpAppender` jo events batch kare (100 events ya 1 second, jo pehle ho), retry with backoff, aur fail hone pe local file pe fallback. Ise bhi `AsyncAppender` ke peeche rakho taaki network kabhi request thread pe na aaye. Production mein aksar app sirf stdout/file pe likhta hai aur ek sidecar agent (Fluent Bit jaisa) ship karta hai; pipeline ka design [hld-22](#/topic/hld-22) mein.

### 6. "Password/card number logs mein na jaaye"

Ek `MaskingLayout` decorator jo andar ke layout ka output le ke regex se mask kare, ya filter chain ke baad ek "rewrite" step. Decorator wala tareeka saaf hai: koi bhi layout + masking. Dhyan rahe: masking har line pe regex hai, hot path pe mehenga, toh sirf sensitive loggers pe lagao.

## Common mistakes

- **Disabled level pe bhi message format karna** (`"user " + user.toString()` call se pehle hi ban jaata hai). Pehle level check, ya supplier/placeholders.
- **Timestamp worker thread pe lena**: async mein galat time aur galat thread name.
- **Per-call naya `Logger`** (`new Logger("x")` har request pe): config lagta hi nahi, aur memory waste. Registry se same instance.
- **Recursive `computeIfAbsent`** parent loggers banane ke liye: `ConcurrentHashMap` mein ye illegal hai.
- **Appender `synchronized` na karna**: lines aapas mein mil jaati hain, file corrupt dikhti hai.
- **Async mein do+ workers** bina socha: per-thread order toot jaata hai.
- **Shutdown pe flush na karna**: last few seconds ke logs (jo crash debug karne ke liye sabse zaroori hain) gayab.
- **Log call se exception phenkna**: disk full hua toh request fail. Logging ko kabhi business flow nahi todna chahiye.
- **Global static state everywhere** (`static Map<String, Logger>` + static config): tests ek doosre ka config bigaadte hain. Context instance + ek holder singleton.
- **Appender ke andar usi logger pe log karna**: recursion ya async queue pe deadlock.

## Quick recap

- Teen sawaal, teen abstractions: *kya* (Logger + level + filters), *kaisa* (Layout), *kahan* (Appender).
- Hierarchy dots se; level inherit hota hai sabse paas ke set ancestor se; event parents ke appenders tak jaata hai jab tak additivity off na ho.
- `LoggerContext` registry/factory (ek naam, ek instance, `computeIfAbsent`), `LogManager` holder-idiom singleton for app code.
- Filters = Chain of Responsibility with `ACCEPT/DENY/NEUTRAL`; order matter karta hai.
- `AsyncAppender` = Decorator + producer-consumer; ek worker = per-thread order; flush marker + latch = flush barrier; POISON + join = graceful close.
- `BLOCK` vs `DROP` asli trade-off hai: line loss vs caller latency. Errors kabhi drop mat karo.
- Event (time, thread, MDC) caller thread pe banao, worker sirf likhe.

::: card
@q Logging framework ke core abstractions kya hain?
@a Teen: Logger decide karta hai *kya* log hoga (naam, level, filters), Layout decide karta hai *kaisa* dikhega (pattern, JSON), Appender decide karta hai *kahan* jaayega (console, file, network). Isse console pe pattern aur file mein JSON ek hi logger se ho jaata hai.
:::

::: card
@q Logger hierarchy mein level inheritance aur additivity kaise kaam karti hai?
@a Naam ke dots se parent banta hai: `shop.payment.upi` → `shop.payment` → `shop` → root. Effective level = sabse paas ka ancestor jiska level set hai. Event apne logger ke appenders ke baad parents ke appenders tak bhi jaata hai, jab tak kisi logger pe `additive = false` na ho.
:::

::: card
@q `getLogger(name)` hamesha same instance kyun de, aur thread-safe kaise banaya?
@a Level aur appenders logger object pe set hote hain; do instances bane toh config ek pe aur logs doosre se. Registry `ConcurrentHashMap.computeIfAbsent` use karti hai. Parents pehle alag call mein banate hain, kyunki CHM ke mapping function ke andar usi map pe doosra `computeIfAbsent` karna allowed nahi.
:::

::: card
@q Async appender kaise kaam karta hai?
@a Decorator: kisi bhi appender ko wrap karta hai. Caller event ko `BlockingQueue` mein daal ke turant lautta hai, ek worker thread `take()` karke delegate pe likhta hai. Ek worker hone se ek thread ki lines usi order mein likhi jaati hain. Queue bounded hai, full pe BLOCK ya DROP policy.
:::

::: card
@q Async appender ka `flush()` kaise implement karoge?
@a Queue mein ek flush marker daalo jisme `CountDownLatch` ho, aur us latch pe wait karo. Queue FIFO hai, toh jab worker marker tak pahunchta hai tab tak pehle ke saare events likhe ja chuke hain; worker delegate flush karke latch kholta hai.
:::

::: card
@q Graceful shutdown mein kya hona chahiye?
@a Har appender ek hi baar close ho. Async appender: closed flag set (naye events drop aur count), POISON pill daalo, worker ko join karo taaki pehle ke saare events likh jaayein, bache items bhi likho, phir delegate close. JVM shutdown hook se bulao; `kill -9` pe kuch nahi bachta.
:::

::: card
@q BLOCK vs DROP overflow policy mein trade-off kya hai?
@a BLOCK mein koi line nahi khoti par disk slow ho toh request threads rukte hain (back-pressure). DROP mein caller kabhi nahi rukta par lines khoti hain, count rakho. Practical beech ka raasta: queue bharne lage toh DEBUG/INFO drop, WARN/ERROR hamesha wait.
:::

::: card
@q Log event ka timestamp aur thread name kab capture hona chahiye?
@a Caller thread pe, log call ke waqt. Worker pe capture kiya toh time likhne ka hoga, event ka nahi, aur thread name hamesha worker ka. MDC bhi isi wajah se event mein copy hota hai, kyunki ThreadLocal worker thread pe khaali hai.
:::

::: card
@q Filters mein Chain of Responsibility kaise lagaya?
@a Har filter ACCEPT, DENY ya NEUTRAL deta hai. Chain mein pehla non-neutral jawab final; sab neutral toh pass. Jaise `ErrorsAlwaysPass` pehle aur `KeywordDenyFilter("healthcheck")` baad mein: health-check info lines drop, par health-check error bach jaata hai. Rules alag classes mein, order config mein.
:::

::: card
@q Disabled log level pe call sasti kaise banate ho?
@a Sabse pehle `isEnabled(level)` check, uske baad hi event aur message banta hai. `{}` placeholders se string concat call se pehle nahi hota. Mehnge messages ke liye `Supplier<String>` overload, jo sirf enabled hone pe chalta hai.
:::

::: card
@q Async appender mein ek se zyada worker thread kyun nahi lagaye?
@a Do workers ek hi thread ki do lines alag-alag utha ke ulte order mein likh sakte hain, toh per-thread ordering toot jaati hai, aur file pe phir bhi lock chahiye. Throughput ke liye ek worker + batching (`drainTo` se kai events ek I/O mein) behtar hai.
:::

::: quiz
@q Config: `ROOT=INFO`, `shop.payment=DEBUG`. Logger `shop.payment.upi` ka koi level set nahi. `upi.debug(...)` aur `shop.cart` pe `debug(...)` ka kya hoga?
@options
- Dono print honge
- upi ka print hoga, shop.cart ka nahi
- Dono ignore honge
- shop.cart ka print hoga, upi ka nahi
@answer 2
@explain Effective level sabse paas ke set ancestor se aata hai. `shop.payment.upi` ka parent `shop.payment` DEBUG hai, toh debug chalega. `shop.cart` ke ancestors mein sirf root (INFO) set hai, toh debug ignore.
:::

::: quiz
@q Async appender mein ek thread ki lines usi order mein file mein aayein, iske liye kya zaroori hai?
@options
- Har event pe timestamp aur baad mein sort
- FIFO queue aur sirf ek worker jo likhe
- Har thread ka alag queue
- Appender ko `synchronized` banana kaafi hai
@answer 2
@explain Same thread ke puts sequential hain aur FIFO queue unka order rakhti hai; ek hi consumer usi order mein likhta hai. Do workers hon toh order toot sakta hai. `synchronized` sirf line ko tootne se bachata hai, order nahi deta. Timestamps same millisecond pe barabar ho sakte hain.
:::

::: quiz
@q `LoggerContext.getLogger("a.b.c")` ko `loggers.computeIfAbsent("a.b.c", n -> new Logger(n, getLogger("a.b"), this))` se likha, jahan `getLogger` khud `computeIfAbsent` use karta hai. Kya risk hai?
@options
- Koi risk nahi
- Har call pe naya logger banega
- Mapping function ke andar usi `ConcurrentHashMap` ko modify karna allowed nahi; "Recursive update" `IllegalStateException` ya hang ho sakta hai
- Sirf performance thodi kam hogi
@answer 3
@explain CHM ka mapping function chhota hona chahiye aur usi map ko update nahi karna chahiye. Nested `computeIfAbsent` same bin pe "Recursive update" exception de sakta hai. Fix: parent pehle alag call mein banao, phir apne liye `computeIfAbsent`.
:::

::: quiz
@q Payments audit log ke liye async appender ki overflow policy kya honi chahiye?
@options
- DROP, kyunki latency sabse important hai
- BLOCK, kyunki ek bhi audit line khona manzoor nahi
- Queue unbounded kar do, policy ki zaroorat nahi
- Overflow pe exception phenko taaki payment fail ho
@answer 2
@explain Audit lines compliance ke liye zaroori hain, toh khona nahi chahiye: BLOCK (back-pressure). Unbounded queue slow disk pe memory khatam karke OOM deta hai. Logging ki wajah se payment fail karna sabse bura outcome hai.
:::

::: quiz
@q `flush()` ko "queue mein FlushMarker + CountDownLatch" se implement kiya. Ye correct kyun hai?
@options
- Kyunki latch worker ko tez chalata hai
- Kyunki queue FIFO hai: marker tak pahunchne ka matlab pehle ke saare events likhe ja chuke
- Kyunki marker queue ko clear kar deta hai
- Ye correct nahi hai, `Thread.sleep` behtar hai
@answer 2
@explain Marker unhi events ke baad queue mein jaata hai jo flush se pehle aaye the. Ek worker FIFO order mein process karta hai, toh marker process hone tak wo sab delegate tak pahunch chuke hote hain. `sleep` guess hai, guarantee nahi.
:::

::: quiz
@q Request id har log line mein chahiye, aur logging async hai. MDC value kab padhni chahiye?
@options
- Worker thread pe likhte waqt `ThreadLocal` se
- Caller thread pe event banate waqt, copy karke event mein
- Shutdown ke time
- Layout ke andar static field se
@answer 2
@explain `ThreadLocal` per thread hai. Worker alag thread hai, wahan padhoge toh khaali (ya galat) context milega. Event banate waqt caller thread pe snapshot lo aur event ke saath bhejo. Thread pool pe `finally` mein clear karna mat bhoolo.
:::

::: quiz
@q 8 threads 1000-1000 lines ek async appender (DROP policy, queue 16) se likhte hain. Join aur close ke baad kaunsa statement har run mein sach hai?
@options
- written = 8000
- dropped = 0
- written + dropped = 8000
- written = dropped
@answer 3
@explain DROP mein kitni lines bachengi ye timing pe depend karta hai, isliye split har run alag. Par har event ya toh queue mein gaya (aur close tak likha gaya) ya dropped count hua. Isliye demo sirf sum print karta hai.
:::
