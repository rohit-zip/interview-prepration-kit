# Memory leaks, OOM & reference types

"Java mein GC hai, toh memory leak ho hi nahi sakta" — ye line interview mein bologe toh agla sawaal aayega: "Toh production mein `OutOfMemoryError` kyun aata hai?" GC sirf **unreachable** objects saaf karta hai. Jo object kisi static map, listener list ya pool thread se abhi bhi juda hai, GC ke liye wo zinda hai, chahe tumhara code use dobara kabhi na chhuye. Is chapter mein teen cheezein hain: (1) leaks kahan se aate hain, har source ka chhota runnable demo; (2) leak **diagnose** kaise karte hain: heap dump, dominator tree, histograms, JFR, aur production OOM ka playbook; (3) `java.lang.ref` ke reference types aur `Cleaner`. Memory areas aur OOM ke types [chapter 15](#/topic/java-15) mein hain, GC [chapter 16](#/topic/java-16) mein; yahan unhe dobara explain nahi karenge. Ye Java Core track ka aakhri chapter hai, toh end mein poore track ka recap hai.

Saare demos JDK 25 pe chala ke verify kiye gaye hain. Jahan chhota heap chahiye, wahan `-Xmx` flag text mein likha hai; baaki demos bounded loops hain jo `Runtime` ke numbers se growth dikhate hain.

## Java mein "memory leak" ka matlab

C mein leak ka matlab hai `malloc` kiya aur `free` bhool gaye. Java mein `free` hai hi nahi; GC decide karta hai. GC ka rule simple hai: **GC roots** (thread stacks ke locals, static fields, zinda threads...) se shuru karke references follow karo; jo object kisi bhi raaste se pahunch mein aaye (reachable), wo zinda hai, baaki sab garbage. Roots ki poori list aur marking [chapter 16](#/topic/java-16) mein hai.

Toh Java mein leak ki definition ye hai: **object reachable hai, par program ko uski zaroorat nahi.** GC "kaam ka hai ya nahi" nahi samajhta, sirf "pahunch mein hai ya nahi" samajhta hai. Ise *unintentional object retention* bhi kehte hain.

```mermaid
flowchart LR
    R1["GC root: class OrderCache (loaded)"] --> S["static Map CACHE"]
    S --> E1["Entry req-1 → 100 KB"]
    S --> E2["Entry req-2 → 100 KB"]
    S --> E3["... req-50000"]
    R2["GC root: main thread stack"] --> L["local: currentOrder"]
    X["Purana response (koi reference nahi)"]
```

`X` tak koi raasta nahi, toh agla GC use saaf kar dega. `E1`, `E2`, `E3` static map ke through root se jude hain; agar unhe dobara kabhi padha nahi jaayega, toh ye leak hai, aur har request ke saath badhta jaayega.

Har "memory badh rahi hai" leak nahi hota. Farak aise pehchano:

| Kya dikhta hai | Asli wajah | Leak? |
|---|---|---|
| Heap usage sawtooth (upar-neeche), par har GC ke baad ka "floor" flat | Normal allocation + GC | Nahi |
| Ek bade request (10 lakh rows ki report) pe achanak OOM | Allocation spike, heap chhota | Nahi, design/limit ki problem |
| Har GC ke baad bhi floor dheere dheere upar, ghanton/dinon mein | Objects retain ho rahe hain | **Haan** |
| Heap theek, par process ki RSS badh rahi hai | Native/off-heap memory | Ho sakta hai, par heap dump mein nahi dikhega |

## Leak ke classic sources

### 1. Static collections aur caches jo sirf badhte hain

Number one source. Koi `static Map` "cache" ke naam pe banaya, har request pe `put` hua, par eviction ya `remove` kabhi nahi. Key bhi har request mein unique (request id, timestamp, session id), toh cache kabhi hit bhi nahi hota: sirf memory khaata hai. Static field ka object tab tak zinda hai jab tak class loaded hai, aur app classes practically kabhi unload nahi hoti ([chapter 1](#/topic/java-01) ka "static aur memory" section).

```java
import java.util.*;

public class StaticCacheLeak {
    // "Cache" keyed by request id: every request adds an entry, nothing ever removes one
    static final Map<String, byte[]> LEAKY = new HashMap<>();

    // Same idea with a size bound: an access-order LinkedHashMap evicts the eldest entry
    static final Map<String, byte[]> BOUNDED = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
            return size() > 100;
        }
    };

    static int nextId = 0;

    static void handle(Map<String, byte[]> cache) {
        byte[] response = new byte[100 * 1024];          // ~100 KB response body
        cache.put("req-" + nextId++, response);          // unique key per request: never read again
    }

    static long usedAfterGcMb() {
        System.gc();                                     // only a hint; HotSpot runs a full GC by default
        Runtime rt = Runtime.getRuntime();
        return (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024);
    }

    static void simulate(String label, Map<String, byte[]> cache) {
        for (int batch = 1; batch <= 4; batch++) {
            for (int i = 0; i < 250; i++) handle(cache);
            System.out.printf("%-7s after %4d requests: %4d entries, %3d MB used after GC%n",
                    label, batch * 250, cache.size(), usedAfterGcMb());
        }
    }

    public static void main(String[] args) {
        System.out.println("baseline: " + usedAfterGcMb() + " MB used after GC");
        simulate("leaky", LEAKY);
        LEAKY.clear();                                   // drop the leaked entries before the second run
        simulate("bounded", BOUNDED);
    }
}
```

Output (JDK 25, default heap; har run mein same):

```text
baseline: 4 MB used after GC
leaky   after  250 requests:  250 entries,  28 MB used after GC
leaky   after  500 requests:  500 entries,  53 MB used after GC
leaky   after  750 requests:  750 entries,  78 MB used after GC
leaky   after 1000 requests: 1000 entries, 103 MB used after GC
bounded after  250 requests:  100 entries,  13 MB used after GC
bounded after  500 requests:  100 entries,  13 MB used after GC
bounded after  750 requests:  100 entries,  13 MB used after GC
bounded after 1000 requests:  100 entries,  13 MB used after GC
```

"Used **after GC**" hi asli signal hai: full GC ke baad bhi jo bacha, wo live set hai. Leaky version mein har 250 requests pe ~25 MB live set badhta hai; bounded version 100 entries pe ruk jaata hai. Production mein yahi pattern GC logs mein dikhta hai: har GC ke baad ka floor upar khisakta rehta hai.

Fix hamesha **bound** hai: max size, TTL, ya dono. Haath se `LinkedHashMap` LRU chhote cases mein theek hai, par real service mein Caffeine lo: thread-safe, size/weight bound, expiry, aur hit-ratio stats.

```java nocheck
// Caffeine (com.github.ben-manes.caffeine:caffeine); not on the checker's classpath
Cache<String, Product> products = Caffeine.newBuilder()
        .maximumSize(10_000)                          // hard bound on entries
        .expireAfterWrite(Duration.ofMinutes(10))     // stale data goes away on its own
        .recordStats()                                // hit ratio, evictions: you can alert on these
        .build();

Product p = products.get(productId, id -> repository.load(id));   // load on miss
```

Spring Boot mein yahi `spring.cache.type=caffeine` aur `spring.cache.caffeine.spec=maximumSize=500,expireAfterAccess=600s` se milta hai. Singleton beans pe khaas nazar rakho: wo app ke saath jeete hain, toh unke andar ka har growing map practically static hai ([LLD Singleton](#/topic/lld-05) mein yahi warning hai).

### 2. Listeners aur callbacks jo kabhi remove nahi hue

Long-lived subject (event bus, singleton price feed) apne listeners ko strong reference se pakadta hai. Short-lived object (screen, WebSocket session) subscribe karke unsubscribe bhool gaya, toh wo kabhi collect nahi hoga. Isse **lapsed listener problem** kehte hain. Poora demo (1000 band screens jo feed se chipki rahti hain) aur fixes [Observer pattern](#/topic/lld-09) mein hain: `subscribe` ek handle lautaaye (`AutoCloseable`/`Runnable`), owner apne lifecycle ke end pe use call kare (`@PreDestroy`, `onClose`). Weak listeners aakhri option hain, kyunki lambda listener ka koi aur strong reference nahi hota aur wo turant GC ho sakta hai.

### 3. ThreadLocal aur thread pools

Pool threads kabhi nahi marte, aur `ThreadLocal` ki value thread ke andar ke map mein strong reference se rehti hai. `remove()` bhoole toh value thread ki poori life tak zinda; app server mein wo webapp ke classloader ko bhi pakad leti hai. Weak keys kyun nahi bachate, stale entries, aur `try/finally` wala fix: sab [ThreadLocal chapter](#/topic/mt-12) mein detail mein hai, yahan repeat nahi karenge.

### 4. Inner class aur lambda: outer object ko chupke se pakadna

Non-static inner class aur anonymous class ke object mein outer instance ka hidden reference (`this$0`) ho sakta hai ([chapter 1](#/topic/java-01)). Lambda bhi `this` capture karta hai **agar** body mein koi instance field ya method use hua (`title` likhna asal mein `this.title` hai). Ab callback kisi long-lived registry mein gaya, toh poora outer object uske saath atka:

```java
import java.lang.ref.WeakReference;
import java.util.*;
import java.util.function.Function;

public class CaptureLeak {
    static final List<Runnable> CALLBACKS = new ArrayList<>();      // long-lived registry (think: event bus)

    static class ReportPage {
        private final byte[] pdf = new byte[30 * 1024 * 1024];      // 30 MB the page holds
        private final String title;
        ReportPage(String title) { this.title = title; }

        Runnable anonymous() {
            return new Runnable() {                                 // uses 'title': keeps ReportPage.this
                public void run() { System.out.println("open " + title); }
            };
        }

        Runnable lambdaReadingField() {
            return () -> System.out.println("open " + title);       // 'title' means this.title: captures this
        }

        Runnable lambdaWithCopy() {
            String t = title;                                       // copy only what the callback needs
            return () -> System.out.println("open " + t);           // captures one String, not the page
        }
    }

    static String check(String label, Function<ReportPage, Runnable> make) {
        ReportPage page = new ReportPage("Q3");
        WeakReference<ReportPage> ref = new WeakReference<>(page);
        CALLBACKS.add(make.apply(page));                            // only the callback is kept
        page = null;
        System.gc();
        return label + " -> page (30 MB) still alive? " + !ref.refersTo(null);
    }

    public static void main(String[] args) {
        System.out.println(check("anonymous class     ", ReportPage::anonymous));
        System.out.println(check("lambda using field  ", ReportPage::lambdaReadingField));
        System.out.println(check("lambda with a copy  ", ReportPage::lambdaWithCopy));
    }
}
```

Output:

```text
anonymous class      -> page (30 MB) still alive? true
lambda using field   -> page (30 MB) still alive? true
lambda with a copy   -> page (30 MB) still alive? false
```

(`WeakReference` aur `refersTo` neeche reference types wale section mein aate hain; abhi itna samjho ki ye object ko zinda rakhe bina batata hai ki GC ne use collect kiya ya nahi.)

Rules: callback ko jo chahiye wahi local variable mein copy karke capture karo; nested class ko outer instance nahi chahiye toh `static` banao. Ek baarik detail: JDK 25 ka javac us inner/anonymous class mein `this$0` field banata hi nahi jo outer instance use nahi karti (humne `javap -p` se check kiya), **par Serializable classes ke liye ye optimisation nahi hota**. `HashMap`, `ArrayList` Serializable hain, isliye "double brace initialization" aaj bhi outer object pakadta hai (Trap 6).

### 5. HashMap keys: `equals`/`hashCode` nahi, ya key badal di

Do variants. Pehla: key class mein `equals`/`hashCode` override nahi kiya, toh har `new PriceKey("sku-1", "BLR")` ek nayi key hai, aur "cache" har call pe ek entry jodta hai. Doosra: key insert karne ke baad mutate kar di, toh entry purane hash ke bucket mein "zinda par gum" ho jaati hai; na `get` se milegi, na `remove` se hategi. Mechanics [equals/hashCode chapter](#/topic/java-03) aur [HashMap internals](#/topic/java-07) mein hain; yahan leak wala angle:

```java
import java.util.*;

public class KeyLeak {
    static final class PriceKey {                       // no equals/hashCode: identity semantics
        final String sku; final String city;
        PriceKey(String sku, String city) { this.sku = sku; this.city = city; }
    }

    record PriceKeyRecord(String sku, String city) {}   // equals/hashCode generated from both fields

    static final Map<PriceKey, Integer> CACHE = new HashMap<>();
    static final Map<PriceKeyRecord, Integer> CACHE2 = new HashMap<>();

    static int price(String sku, String city) {
        return CACHE.computeIfAbsent(new PriceKey(sku, city), k -> 499);   // a "cache" that never hits
    }

    static int price2(String sku, String city) {
        return CACHE2.computeIfAbsent(new PriceKeyRecord(sku, city), k -> 499);
    }

    public static void main(String[] args) {
        for (int i = 0; i < 100_000; i++) {             // the same 10 SKUs asked again and again
            price("sku-" + (i % 10), "BLR");
            price2("sku-" + (i % 10), "BLR");
        }
        System.out.println("class key:  " + CACHE.size() + " entries");
        System.out.println("record key: " + CACHE2.size() + " entries");

        List<String> tags = new ArrayList<>(List.of("sale"));
        Map<List<String>, String> byTags = new HashMap<>();
        byTags.put(tags, "banner-1");
        tags.add("diwali");                             // key mutated after insert: hashCode changed
        byTags.remove(tags);                            // looks in the wrong bucket, removes nothing
        System.out.println("mutated key: size " + byTags.size() + ", get = " + byTags.get(tags));
    }
}
```

Output:

```text
class key:  100000 entries
record key: 10 entries
mutated key: size 1, get = null
```

Map keys ke liye `record` (immutable components ke saath), `String`, enums: ye dono bugs ek saath khatam.

### 6. Unclosed resources: streams, connections, sockets

File handles, sockets aur DB connections heap objects nahi, OS/pool ke resources hain. GC unhe tab tak nahi chhoota jab tak wrapper object unreachable hoke collect na ho, aur GC **heap ke pressure** pe chalta hai, file descriptors ke pressure pe nahi. Chhote `FileInputStream` objects heap mein kuch bytes lete hain; GC ghanton na chale, aur tab tak OS ki limit ("Too many open files") ya connection pool khatam.

```java
import java.io.*;
import java.lang.management.ManagementFactory;
import java.nio.file.*;

public class FdLeak {
    static long openFds() {
        if (ManagementFactory.getOperatingSystemMXBean()
                instanceof com.sun.management.UnixOperatingSystemMXBean os) {
            return os.getOpenFileDescriptorCount();
        }
        return -1;                                          // not available on Windows
    }

    static int firstByteLeaky(Path file) throws IOException {
        InputStream in = new FileInputStream(file.toFile());   // opened, never closed
        return in.read();
    }

    static int firstByte(Path file) throws IOException {
        try (InputStream in = new FileInputStream(file.toFile())) {   // closed on every path
            return in.read();
        }
    }

    public static void main(String[] args) throws Exception {
        Path file = Files.createTempFile("fd-demo", ".txt");
        Files.writeString(file, "hello");
        System.out.println("start:             open fds = " + openFds());

        for (int i = 0; i < 500; i++) firstByte(file);
        System.out.println("500 safe reads:    open fds = " + openFds());

        for (int i = 0; i < 500; i++) firstByteLeaky(file);
        System.out.println("500 leaky reads:   open fds = " + openFds());

        System.gc();                                        // unreachable streams become phantom reachable
        Thread.sleep(500);                                  // give the JDK's cleaner thread a moment
        System.out.println("after GC + wait:   open fds = " + openFds());
        Files.delete(file);
    }
}
```

Output (macOS, JDK 25):

```text
start:             open fds = 6
500 safe reads:    open fds = 6
500 leaky reads:   open fds = 506
after GC + wait:   open fds = 6
```

Aakhri line dilchasp hai: JDK ke file streams ek `Cleaner` ke saath registered hain (JDK source mein `FileCleanable`), toh GC ke baad descriptors band ho gaye. Ye **safety net** hai, design nahi: production mein wo GC kab aayega, koi nahi jaanta. Rule wahi: jo `AutoCloseable` hai, use try-with-resources mein kholo ([exceptions chapter](#/topic/java-05)). `Files.lines()`, `Files.list()`, JDBC `Connection`/`Statement`/`ResultSet`, HTTP response bodies: sab isi category mein.

DB connection leak ka symptom alag dikhta hai: HikariCP pool khaali, aur requests "Connection is not available, request timed out after 30000ms" pe fail. Hikari ka `leakDetectionThreshold` (Spring Boot: `spring.datasource.hikari.leak-detection-threshold`) set karo toh jo connection itni der se bahar hai, uske borrow karne wale code ka stack trace log hota hai.

### 7. `String.substring` ka myth, aur aaj ke "views"

Purana interview sawaal: "substring se memory leak kaise hota hai?" Java 6 aur 7u6 se pehle `substring` naya array nahi banata tha, parent ka `char[]` offset/count ke saath share karta tha. 20 MB ki file se 10 characters ka header rakha, toh poora 20 MB array atka rehta tha. **7u6 se substring copy banata hai**: O(k) time, par leak khatam ([Strings chapter](#/topic/java-02)). Toh aaj "substring leak" bolna outdated hai.

Par wahi idea aaj **views** mein zinda hai: `subList`, `ByteBuffer.slice()`/`duplicate()`, `Arrays.asList`, map ke `keySet()`/`values()`: ye sab parent ke data pe "khidki" hain, copy nahi. Chhota view kahin cache mein rakha, toh poora parent atka.

```java
import java.lang.ref.WeakReference;
import java.util.*;

public class SubstringMyth {
    public static void main(String[] args) {
        String big = "x".repeat(20_000_000);                 // a 20 MB "file" (Latin-1: 1 byte per char)
        WeakReference<String> bigRef = new WeakReference<>(big);
        String header = big.substring(0, 10);                // Java 7u6+: copies 10 chars
        big = null;
        System.gc();
        System.out.println("substring kept the 20 MB string? " + (bigRef.get() != null));

        List<Integer> rows = new ArrayList<>(Collections.nCopies(5_000_000, 7));
        WeakReference<List<Integer>> rowsRef = new WeakReference<>(rows);
        List<Integer> firstTen = rows.subList(0, 10);        // a VIEW: points to the whole parent list
        rows = null;
        System.gc();
        System.out.println("subList kept the parent list?    " + (rowsRef.get() != null));

        List<Integer> copy = List.copyOf(firstTen);          // independent 10-element copy
        firstTen = null;
        System.gc();
        System.out.println("after copy, parent still alive?  " + (rowsRef.get() != null));
        System.out.println(header.length() + " " + copy.size());
    }
}
```

Output:

```text
substring kept the 20 MB string? false
subList kept the parent list?    true
after copy, parent still alive?  false
10 10
```

### 8. Classloader leaks: redeploy ke baad Metaspace

Har class apne `ClassLoader` ko pakadti hai, aur classloader apni saari classes ko; classes apne static fields ko. Toh **ek bhi** object jo kisi app class ka instance hai, agar kisi long-lived cheez (server ka thread, JDK ki static registry) se reachable reh gaya, toh poori purani app (classes + statics + Metaspace mein class metadata) atki rehti hai. Har redeploy pe ek copy aur, aur kuch redeploys ke baad `OutOfMemoryError: Metaspace`. Classloaders ka hierarchy aur Metaspace [chapter 15](#/topic/java-15) mein hai, aur ThreadLocal wala classic raasta diagram ke saath [mt-12](#/topic/mt-12) mein.

Aam culprits:

| Kya pakda | Kaise |
|---|---|
| Server ke pool threads | `ThreadLocal` value jo app class ka object hai, `remove()` nahi hua |
| App ke apne threads | App ne thread/`Timer`/executor start kiya aur undeploy pe band nahi kiya; thread ka context classloader purani app ka |
| JDK/server-level registries | `DriverManager` mein registered JDBC driver, shutdown hooks, JMX MBeans |
| Parent-loaded library ka static cache | Shared library (server ke `lib/` mein) ka cache jisme app ki classes ya objects pade hain |

Tomcat undeploy pe aise kai cases detect karke warnings log karta hai. Spring Boot fat jar mein ek JVM = ek app aur redeploy = process restart, toh ye leak kam dikhta hai; par runtime pe bahut saari generated classes (proxies, scripting) Metaspace wahi tarah bhar sakti hain.

### 9. Off-heap: direct buffers aur native memory

Heap ke bahar bhi JVM memory leta hai: Metaspace, har platform thread ka stack (`-Xss`), JIT ka code cache, GC ke apne data structures, aur **direct buffers**. `ByteBuffer.allocateDirect` memory heap ke bahar leta hai; heap pe sirf ek chhota sa `DirectByteBuffer` object hota hai, aur asli memory tab free hoti hai jab wo chhota object GC ho jaaye (andar ek phantom-reference based cleaner hai). Problem wahi: heap pe pressure nahi, toh GC nahi, toh native memory badhti rehti hai. Netty, gRPC, Kafka clients aur NIO-heavy code ye buffers khoob use karte hain.

```java
import java.nio.ByteBuffer;
import java.util.*;

public class DirectMemoryDemo {
    public static void main(String[] args) {
        List<ByteBuffer> held = new ArrayList<>();
        Runtime rt = Runtime.getRuntime();
        try {
            for (int i = 1; i <= 64; i++) {                       // bounded: at most 64 MB off-heap
                held.add(ByteBuffer.allocateDirect(1024 * 1024)); // 1 MB outside the Java heap
                if (i % 16 == 0) {
                    long heapMb = (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024);
                    System.out.println(i + " MB direct held, heap used ~" + heapMb + " MB");
                }
            }
        } catch (OutOfMemoryError e) {
            int count = held.size();
            held.clear();                                         // let go before printing
            System.out.println("after " + count + " buffers: " + e.getMessage());
        }
    }
}
```

Bina flag ke chaaro lines aati hain aur heap ka number hilta bhi nahi (~34 MB, jo source-launcher ka apna kharcha hai): 64 MB heap ke bahar gaya. Limit `-XX:MaxDirectMemorySize` hai; na do toh default lagbhag max heap (`-Xmx`) jitna. `java -XX:MaxDirectMemorySize=20m DirectMemoryDemo.java` se chalao:

```text
16 MB direct held, heap used ~34 MB
after 20 buffers: Cannot reserve 1048576 bytes of direct buffer memory (allocated: 20971520, limit: 20971520)
```

Limit pe pahunch ke JDK (`java.nio.Bits.reserveMemory`) pehle pending cleaners ka wait karta hai, phir khud `System.gc()` call karta hai aur ~0.5 s tak retry karta hai; tab bhi jagah na mile toh ye OOM. Isliye `-XX:+DisableExplicitGC` aur heavy direct-buffer use ka combination khatarnak hai.

Native memory dekhne ka tool **Native Memory Tracking** hai: `java -XX:NativeMemoryTracking=summary ...` se start karo (thoda overhead hai), phir `jcmd <pid> VM.native_memory summary`. Upar wale jaise 64 direct buffers wale process mein output ki ek line thi `Other (reserved=65536KB, committed=65536KB)`: direct buffers NMT mein "Other" category mein aate hain. Baaki categories (Java Heap, Class, Thread, Code, GC) batati hain ki heap ke alawa memory kahan gayi.

Java 22 se final hua FFM API (JEP 454) off-heap memory ka deterministic tareeka deta hai: `Arena` band hote hi memory free, GC ka intezaar nahi.

```java
import java.lang.foreign.*;

public class ArenaDemo {
    public static void main(String[] args) {
        MemorySegment escaped;
        try (Arena arena = Arena.ofConfined()) {                  // Java 22+: FFM API (JEP 454)
            MemorySegment buf = arena.allocate(ValueLayout.JAVA_LONG, 1_000_000);   // 8 MB off-heap
            buf.setAtIndex(ValueLayout.JAVA_LONG, 0, 42L);
            System.out.println("read back: " + buf.getAtIndex(ValueLayout.JAVA_LONG, 0));
            escaped = buf;
        }                                                         // freed HERE, deterministically
        try {
            escaped.getAtIndex(ValueLayout.JAVA_LONG, 0);
        } catch (IllegalStateException e) {
            System.out.println("after close: " + e.getMessage());
        }
    }
}
```

Output: `read back: 42`, phir `after close: Already closed`. Band arena ki memory chhoone pe crash nahi, saaf exception.

::: warn
Native leak ka sabse bura roop containers mein dikhta hai: heap theek, par process ki total memory container limit cross kar gayi, toh kernel `SIGKILL` maarta hai (`OOMKilled`, exit 137). Na Java ka `OutOfMemoryError`, na heap dump. Heap ko limit ka sirf hissa kyun rakhte hain aur NMT se non-heap kaise naapte hain, ye [chapter 15](#/topic/java-15) ke containers section mein hai.
:::

## Leak diagnose kaise karein

### Symptoms

- **GC ke baad ka floor** (old gen occupancy after full/mixed GC) ghanton/dinon mein badhta hai. Ye sabse reliable signal hai; peak usage nahi.
- GC zyada baar chalne lagta hai, pauses lambe, CPU ka bada hissa GC mein, throughput gir raha, latency (p99) upar.
- Aakhir mein `OutOfMemoryError: Java heap space` (ya Metaspace / direct buffer wale variants), ya container `OOMKilled`.
- Restart ke baad sab theek, phir wahi dheere dheere. "Har 3 din mein restart karna padta hai" = almost pakka leak.

Pehla data source GC log hai: `-Xlog:gc*:file=gc.log:time,uptime,level,tags:filecount=5,filesize=20m`. Har `Pause Full`/`Pause Young` line mein `before->after(total)` hota hai; `after` ka trend dekho (log padhna [chapter 16](#/topic/java-16) mein). Spring Boot app mein Micrometer ke `jvm.memory.used` (area=heap) aur `jvm.gc.pause` metrics dashboard pe yahi dikhate hain.

### Heap dump lena

Heap dump (`.hprof`) heap ki poori photo hai: har object, uske fields, aur kaun kise refer karta hai. Leak ka "kaun pakad raha hai" sirf isi se pata chalta hai. Teen tareeke:

1. **OOM pe automatic**: `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps`. Ye flag *manageable* hai, toh chalte process pe bhi on ho sakta hai: `jcmd <pid> VM.set_flag HeapDumpOnOutOfMemoryError true`.
2. **Jab chaaho**: `jcmd <pid> GC.heap_dump /dumps/app.hprof`. Default mein pehle full GC karta hai aur sirf **live** objects dump karta hai (`-all` se unreachable bhi). Purana `jmap -dump:live,format=b,file=app.hprof <pid>` bhi chalta hai; dhyaan do, `jmap -dump` bina `live` ke default mein **saare** objects dump karta hai.
3. **Spring Boot Actuator**: `/actuator/heapdump` endpoint `.hprof` file deta hai (default mein web pe exposed nahi, aur expose karo toh secure rakho).

Upar wala `StaticCacheLeak` 64 MB heap mein chalao:

```text
$ java -Xmx64m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/tmp/dumps -XX:+ExitOnOutOfMemoryError StaticCacheLeak.java
baseline: 3 MB used after GC
leaky   after  250 requests:  250 entries,  28 MB used after GC
leaky   after  500 requests:  500 entries,  53 MB used after GC
java.lang.OutOfMemoryError: Java heap space
Dumping heap to /tmp/dumps/java_pid34744.hprof ...
Heap dump file created [69997474 bytes in 0.024 secs]
Terminating due to java.lang.OutOfMemoryError: Java heap space
```

Process exit code 3 ke saath mara, jo containers mein chahiye: orchestrator naya instance laayega. `-XX:+ExitOnOutOfMemoryError` ke bina isi run ne aakhir mein sirf `Exception: java.lang.OutOfMemoryError thrown from the UncaughtExceptionHandler in thread "main"` print kiya: stack trace print karne ke liye bhi memory nahi bachi thi. Ye [exceptions chapter](#/topic/java-05) ki baat ka live saboot hai ki OOM pakad ke "recover" karna bekaar hai.

::: warn
Heap dump ke baare mein teen practical baatein. (1) Dump lete waqt app **ruk jaati hai** (stop-the-world); 8 GB heap pe ye seconds le sakta hai, toh instance ko pehle load balancer se hatao. (2) File ka size lagbhag live heap jitna hota hai; `HeapDumpPath` aisi jagah do jahan itni disk ho aur jo container restart ke baad bhi bache (persistent volume). (3) Dump mein **saara data** hai: passwords, tokens, customer PII. Ise production secret ki tarah treat karo, Slack pe mat chipkao.
:::

### Dump padhna: shallow vs retained, dominator tree, GC roots

Tools: **Eclipse MAT** (Memory Analyzer, free, bade dumps ke liye best), **VisualVM** (alag download; JDK 9 se JDK ke saath nahi aata), aur **IntelliJ IDEA Ultimate** ka profiler, jo `.hprof` khol leta hai aur chalte app ka memory snapshot bhi le sakta hai. Teeno ki bhaasha same hai, toh pehle concepts:

- **Shallow size**: object ki apni memory: header + fields (array ho toh uske elements). Ek `HashMap` object ka shallow size kuch dozen bytes hai, chahe usme 10 lakh entries hon.
- **Retained size**: agar ye object aaj gayab ho jaaye, toh GC **kitni memory** free kar paayega. Yaani is object ki shallow size + un sab objects ki shallow size jo **sirf isi ke through** reachable hain. Upar wale `HashMap` ka retained size sau MB ho sakta hai. Leak dhoondhne mein retained size hi kaam ka number hai.
- **Dominator**: object X, object Y ko *dominate* karta hai agar GC roots se Y tak ka **har** raasta X se guzarta hai. **Dominator tree** isi relation ka tree hai, aur X ka retained set = X + uske neeche ka poora subtree. Tree ko retained size se sort karo, toh upar wale 2–3 objects aksar khud chillaate hain "leak main hoon".
- **Path to GC roots**: ye object zinda **kyun** hai: kaunse static field ya thread se chain shuru hoti hai. Weak/soft references wale raaste exclude karo (MAT mein option hai "exclude all phantom/weak/soft etc. references"), kyunki wo object ko zinda nahi rakhte.

MAT ka typical workflow:

1. Dump kholo. MAT **Leak Suspects** report khud bana deta hai, jo kuch is tarah ki baat kehta hai: ek `java.util.HashMap` instance, jo `StaticCacheLeak` class se reachable hai, heap ka bada hissa retain kar raha hai.
2. **Dominator Tree** kholo, Retained Heap se sort karo. Top entry expand karo: `HashMap` → `table` → entries → `byte[]`.
3. Us object pe **Path To GC Roots** (weak/soft excluded): chain kis static field ya kis thread pe khatam hoti hai? Wahi tumhare code ka pata hai.
4. Andar ka data dekho: keys kya hain? `req-1`, `req-2`... unique ids, toh cache kabhi hit hi nahi hota. Ye root cause tak le jaata hai.
5. **Histogram** mein class-wise count dekho; kisi class pe "Merge Shortest Paths to GC Roots" chalao, ye batata hai ki uske hazaaron instances kaun se common raaste se atke hain.
6. Fix ke baad do dumps (ya do histograms) compare karo: wo class ab badh rahi hai ya nahi.

### Histograms over time: sasta pehla kadam

Poora dump bhaari hai. Usse pehle `jcmd <pid> GC.class_histogram` (ya purana tool: `jmap -histo:live <pid>`) lo: har class ke instances aur bytes. Ye bhi pehle full GC karta hai (live objects only). 10–20 minute ke gap pe do-teen baar lo aur compare karo: jo class load stable hone ke baad bhi sirf badhti hai, wahi suspect.

Is chhote "service" pe try karo. Logout path session hatana bhool gaya:

```java
import java.util.*;
import java.util.concurrent.*;

public class LeakyService {
    record Session(String userId, byte[] state) {}

    // Sessions are added on login; the logout path forgot to remove them
    static final Map<String, Session> ACTIVE = new ConcurrentHashMap<>();

    public static void main(String[] args) throws InterruptedException {
        System.out.println("pid " + ProcessHandle.current().pid() + ", running for ~60 s");
        for (int tick = 1; tick <= 600; tick++) {             // 600 ticks of 100 ms
            for (int i = 0; i < 50; i++) {
                String user = "user-" + tick + "-" + i;
                ACTIVE.put(user, new Session(user, new byte[10 * 1024]));   // ~10 KB per login
            }
            Thread.sleep(100);
        }
        System.out.println("done, sessions held: " + ACTIVE.size());
    }
}
```

`javac LeakyService.java && java LeakyService` chalao aur doosre terminal se 10 second ke gap pe do histograms lo (sirf kaam ki lines):

```text
$ jcmd <pid> GC.class_histogram
 num     #instances         #bytes  class name (module)
-------------------------------------------------------
   1:         18069       49252616  [B (java.base@25.0.5.1)
   5:          5819         186208  java.util.concurrent.ConcurrentHashMap$Node (java.base@25.0.5.1)
   7:          4750         114000  LeakyService$Session

... 10 seconds later ...
   1:         27670       98635048  [B (java.base@25.0.5.1)
   4:         10619         339808  java.util.concurrent.ConcurrentHashMap$Node (java.base@25.0.5.1)
   5:          9550         229200  LeakyService$Session
```

`[B` matlab `byte[]`. `Session` ke instances 10 second mein dugne, aur `Session` ka shallow size sirf 24 bytes hai (`114000 / 4750`), jabki har session ~10 KB ka `byte[]` retain karta hai. Histogram bata deta hai **kya** badh raha hai; **kaun** pakad raha hai, ye dump ka dominator tree / GC root path batata hai, ya JFR.

### JFR aur Old Object Sample event

JDK Flight Recorder JVM ke andar ka low-overhead recorder hai; `default` settings continuously production mein chalane ke liye bani hain. Leak ke liye uska khaas event hai **`jdk.OldObjectSample`**: JFR allocations ka ek chhota, bounded sample rakhta hai, aur recording dump/stop karte waqt batata hai ki unme se kaunse objects **abhi bhi zinda** hain, kitne purane hain, kahan allocate hue the (`profile` settings mein stack trace), aur `path-to-gc-roots=true` do toh **reference chain** bhi. Poora heap dump nahi, isliye halka; aur production mein chal sakta hai.

```text
$ jcmd <pid> JFR.start name=leak settings=profile
$ # ... let the leak grow for a while ...
$ jcmd <pid> JFR.dump name=leak filename=leak.jfr path-to-gc-roots=true
$ jfr print --events OldObjectSample leak.jfr
```

`LeakyService` pe ~25 second baad dump ka ek event (JDK 25):

```text
jdk.OldObjectSample {
  startTime = 17:47:57.903 (2026-12-10)
  duration = 5.75 ms
  allocationTime = 17:47:32.723 (2026-12-10)
  objectSize = 10.0 kB
  objectAge = 25.2 s
  lastKnownHeapUsage = 2.1 MB
  object =  [
    byte[10240]
    state : LeakyService$Session
    val : java.util.concurrent.ConcurrentHashMap$Node
    [20069] : java.util.concurrent.ConcurrentHashMap$Node[32768]
    table : java.util.concurrent.ConcurrentHashMap
    ACTIVE : java.lang.Class Class Name: LeakyService
  ]
  arrayElements = 10240
  root = {
    description = "Thread Name: main"
    system = "Threads"
    type = "Stack Variable"
  }
  eventThread = "main" (javaThreadId = 3)
  stackTrace = [
    LeakyService.main(String[]) line: 15
  ]
}
```

`object` block ko upar se neeche padho: `byte[10240]` ko `Session.state` pakad raha hai, use `ConcurrentHashMap$Node.val`, node ko map ka `table`, aur map ko class `LeakyService` ka static field `ACTIVE`. Poora jawab bina heap dump ke. JDK 25 mein `jfr view memory-leaks-by-class leak.jfr` aur `jfr view memory-leaks-by-site leak.jfr` isi data ki chhoti tables dikhate hain; JDK Mission Control (alag download) isko GUI mein. jcmd ka apna help kehta hai ki path-to-gc-roots nikaalte waqt application thodi der ruk sakti hai, toh ye option tabhi do jab leak ka shak ho. Practical note: ye demo humne compile karke chalaya; `java LeakyService.java` wale source-file mode mein `jcmd` se shuru ki gayi recording mein Old Object samples nahi aaye.

## Production OOM playbook

Raat 2 baje pager baja: "order-service OOM". Step by step:

1. **Pehle se taiyaari** (incident se pehle hi JVM flags mein): `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=<persistent volume>`, `-XX:+ExitOnOutOfMemoryError`, GC logging (`-Xlog:gc*` file rotation ke saath), aur containers mein `-XX:MaxRAMPercentage` se heap ka hissa. Heap/GC metrics pe alert: "old gen after GC > 80% for 30 min".
2. **Service bachao**: instance restart/replace karo, zaroorat ho toh scale out. `-Xmx` badhana sirf time khareedta hai; leak ho toh bas der se marega.
3. **OOM ka message padho**: `Java heap space`, `Metaspace`, direct buffer, `unable to create native thread`, ya bina Java error ke `OOMKilled`. Har message alag limit aur alag pehla kadam batata hai; poori table [chapter 15](#/topic/java-15) mein hai. Neeche ke steps heap wale case ke hain, jo sabse common hai.
4. **Leak ya load?** GC log mein after-GC floor dekho. Floor flat tha aur ek spike pe OOM aaya → koi bada request/batch (pagination, streaming, limits lagao). Floor dheere dheere badh raha tha → leak, aage badho.
5. **Heap dump analyse karo** (MAT): Leak Suspects → Dominator Tree → Path to GC Roots → andar ka data. Dump na ho toh chalte instance pe `GC.class_histogram` diffs aur JFR Old Object Sample.
6. **Code tak pahuncho**: chain ka top (static field, thread, listener list) code mein kahan bharta hai aur kahan khaali hona chahiye tha? Kis release se pattern shuru hua (deploy timeline vs memory graph)?
7. **Reproduce + fix + verify**: staging mein chhote heap aur load ke saath leak dobara dikhao, fix karo (bound, evict, `remove()`, unsubscribe, close), phir ghanton ka soak test: after-GC floor flat rehna chahiye.
8. **Postmortem**: alert, load test mein soak, aur code review checklist mein "har cache bounded hai? har subscribe ka unsubscribe? har ThreadLocal ka remove?".

```mermaid
flowchart TD
    A["OOM / OOMKilled"] --> B{"Message kya hai?"}
    B -->|Java heap space| C{"After-GC floor badh raha tha?"}
    B -->|Metaspace| M["Classloader leak / generated classes"]
    B -->|direct buffer / no Java error| N["Native memory: NMT, RSS vs heap"]
    C -->|Nahi, ek spike| S["Bada request: pagination, streaming, limits"]
    C -->|Haan, dheere dheere| D["Heap dump: dominator tree"]
    D --> E["Path to GC roots: static field / thread / listener"]
    E --> F["Fix: bound, evict, remove, close"]
    F --> G["Soak test: floor flat?"]
```

::: interview
"Production mein OOM aaya, kya karoge?" pe sirf "heap badha denge" mat bolo. Bolo: "Pehle service stable karunga (restart/scale). Phir message dekhunga ki heap, Metaspace ya native hai. GC log se check karunga ki after-GC floor dheere badh raha tha (leak) ya ek spike tha (load). Leak hai toh `HeapDumpOnOutOfMemoryError` wala dump MAT mein kholunga: dominator tree mein top retainer, uska path to GC roots, aur wahan se code. Fix ke baad soak test mein floor flat hai ye verify karunga. Aur aage ke liye heap dump flags, `ExitOnOutOfMemoryError` aur old-gen-after-GC alert pehle se on rakhta hoon." Ye answer process, tools aur prevention teeno dikhata hai.
:::

## Reference types: GC se baat karne ka tareeka

`java.lang.ref` package tumhe aise references deta hai jo object ko **utni mazbooti se nahi** pakadte jitna normal reference. Har ek `Reference` object hai jiske andar ek *referent* hai. GC kisi object ki **reachability** ka level dekhta hai: sabse mazboot raasta kaunsa hai.

```mermaid
flowchart LR
    S["Strongly reachable: kabhi collect nahi"] --> SO["Softly: memory tight ho tab clear"]
    SO --> W["Weakly: agle GC pe clear"]
    W --> P["Phantom: collect hone wala hai, cleanup ka signal"]
    P --> U["Unreachable: memory wapas"]
```

### Strong references

Normal `Object o = new Object()`. Jab tak root se ek bhi strong raasta hai, object zinda. `o = null` tabhi madad karta hai jab wo **aakhri** raasta ho. Local variables ke liye ye aam taur pe zaroori nahi: method khatam, frame gaya. (Ulta bhi hota hai: JIT kisi local ko uske aakhri use ke baad "dead" maan sakta hai, toh object method ke beech mein hi unreachable ho sakta hai. Cleaner/native handles mein isse bachne ke liye Java 9 ka `Reference.reachabilityFence(obj)` hai.)

### SoftReference: memory tight ho tab clear

Javadoc ki guarantee: JVM `OutOfMemoryError` phenkne se **pehle** saare softly-reachable objects ke soft references clear kar dega. Baaki "kab" GC ki marzi. HotSpot ki policy LRU jaisi hai: soft-ref object tab tak bachta hai jab tak uska last `get()` itna purana na ho: (max heap − used) MB × `-XX:SoftRefLRUPolicyMSPerMB` (default 1000 ms). 4 GB free heap ho toh ~4000 second, yaani ek ghante se zyada bina use ke bhi soft object pada rahega.

```java
import java.lang.ref.SoftReference;
import java.util.*;

public class SoftRefDemo {
    public static void main(String[] args) {
        SoftReference<byte[]> cached = new SoftReference<>(new byte[20 * 1024 * 1024]);   // 20 MB, only softly reachable
        System.gc();
        System.out.println("after System.gc(): cached alive? " + (cached.get() != null));

        List<byte[]> work = new ArrayList<>();
        for (int mb = 1; mb <= 100; mb++) {                   // bounded: at most 100 MB of strong data
            work.add(new byte[1024 * 1024]);
            if (cached.refersTo(null)) {                      // Java 16+: checks without creating a strong ref
                System.out.println("soft ref cleared when strong data reached " + mb + " MB");
                return;
            }
        }
        System.out.println("100 MB allocated, soft ref still alive: heap was never tight");
    }
}
```

Default heap (yahan ~4.5 GB) pe output: `after System.gc(): cached alive? true` aur `100 MB allocated, soft ref still alive: heap was never tight`. `java -Xmx64m -Xlog:gc SoftRefDemo.java` se chalao (kuch lines):

```text
[0.214s][info][gc] GC(0) Pause Full (System.gc()) 53M->24M(64M) 4.321ms
after System.gc(): cached alive? true
...
[0.218s][info][gc] GC(5) Pause Full (G1 Compaction Pause) 62M->62M(64M) 2.538ms
[0.222s][info][gc] GC(6) Pause Full (G1 Compaction Pause) 62M->41M(64M) 4.695ms
soft ref cleared when strong data reached 20 MB
```

Pehle full GC ne soft refs ko haath nahi lagaya aur kuch free nahi hua (`62M->62M`); OOM phenkne se pehle G1 ne "last attempt" full GC mein soft refs clear kiye (`62M->41M`). 20 MB pe hi heap kyun bhar gaya? G1 ke 64 MB heap mein regions 1 MB ke hain, aur 1 MB ka array "humongous" ban ke do regions leta hai. Exact number GC ke layout pe depend karta hai; pattern nahi.

**Soft-reference cache kyun nahi banana chahiye** (classic "memory-sensitive cache" textbook idea, real life mein bura):

- **GC pressure**: soft objects kai GCs tak bachte hain, old gen mein promote hote hain, heap hamesha bhara rehta hai, aur har GC ko unhe process karna padta hai. App "theek" chalta hai par GC zyada kaam karta hai.
- **Sab ek saath clear**: pressure aate hi bahut saari entries ek jhatke mein gayab, phir saari requests ek saath DB pe (miss storm), theek us waqt jab system pehle se tight hai.
- **Control nahi**: kitna rakhna hai, kya pehle nikalna hai, ye GC decide karta hai, tum nahi. Koi hit-ratio metric nahi.
- Map ke andar soft values rakhoge toh referent clear hone ke baad bhi key + khaali `SoftReference` map mein pade rahenge (Trap 3).

Real caches **size/weight bound + expiry** se bante hain (Caffeine `maximumSize`, `maximumWeight`, `expireAfterWrite`). Caffeine aur Guava mein `softValues()` option hai, par dono ki docs khud predictable `maximumSize` ko prefer karne ki salah deti hain.

### WeakReference: agle GC pe clear

Jab object **sirf** weakly reachable bachta hai (koi strong ya soft raasta nahi), toh jo bhi agla GC use dekhe, weak reference clear kar deta hai. Memory pressure ka intezaar nahi.

```java
import java.lang.ref.WeakReference;

public class WeakRefDemo {
    record Image(String name, byte[] pixels) {}

    static String describe(WeakReference<Image> ref) {
        Image img = ref.get();                                // read ONCE into a local, then null-check
        return img == null ? "cleared" : "alive (" + img.name() + ")";
    }

    public static void main(String[] args) {
        Image img = new Image("logo", new byte[10 * 1024 * 1024]);
        WeakReference<Image> weak = new WeakReference<>(img);

        System.gc();                                          // img is still strongly reachable
        System.out.println("strong ref held: " + describe(weak));

        img = null;                                           // now only weakly reachable
        System.gc();                                          // a request, not a command
        System.out.println("after drop + GC: " + describe(weak));
    }
}
```

Output: `strong ref held: alive (logo)`, phir `after drop + GC: cleared`. `System.gc()` sirf ek **request** hai; HotSpot default mein full GC chala deta hai, isliye ye demos chalte hain. `java -XX:+DisableExplicitGC WeakRefDemo.java` se chalao toh JVM request ignore karta hai, aur doosri line bhi `alive (logo)` aati hai. Production code kabhi `System.gc()` pe depend na kare.

Pattern yaad rakho: `get()` **ek baar** padho, local mein rakho, phir null-check. `if (ref.get() != null) use(ref.get())` mein dono calls ke beech GC aa sakta hai. Java 16 ka `refersTo(obj)` bina strong reference banaye check karta hai.

Use cases: kisi aise object ke saath extra metadata jodna jiski life tum control nahi karte (canonicalizing maps), `ThreadLocalMap` ki keys ([mt-12](#/topic/mt-12)), aur listener registries (caveat ke saath, [lld-09](#/topic/lld-09)).

### WeakHashMap: weak keys, strong values

`WeakHashMap` keys ko `WeakReference` mein rakhta hai (andar ek `ReferenceQueue` ke saath). Key ka bahar koi strong reference na bache, toh GC key clear karta hai, reference queue mein daalta hai, aur map agli baar `get`/`put`/`size` jaisa koi operation hone pe stale entries nikaal deta hai (JDK source mein `expungeStaleEntries()`). Values strong hain. Do baatein jo sab bhool jaate hain: map keys ko `equals()` se compare karta hai, `==` se nahi (Javadoc kehta hai ye mainly identity-equality wali keys ke liye bana hai); aur ye thread-safe nahi.

```java
import java.util.*;

public class WeakHashMapDemo {
    record Meta(Object owner, String info) {}

    static void gcAndSettle() throws InterruptedException {
        System.gc();                                     // a hint; HotSpot runs a full GC here
        Thread.sleep(200);                               // cleared refs are enqueued by a JDK thread, async
    }

    public static void main(String[] args) throws InterruptedException {
        Map<Object, String> map = new WeakHashMap<>();
        map.put("literal", "A");                         // literal: interned, the class keeps it alive
        map.put(new String("dynamic"), "B");             // fresh object: only the map refers to it
        map.put(1000, "C");                              // autoboxed: Integer.valueOf(1000) is a new object
        map.put(42, "D");                                // -128..127 come from Integer's static cache
        System.out.println("before GC: " + map);
        gcAndSettle();
        System.out.println("after GC:  " + map);

        Map<Object, Meta> meta = new WeakHashMap<>();
        Object plain = new Object();
        Object selfRef = new Object();
        meta.put(plain, new Meta(null, "no back-reference"));
        meta.put(selfRef, new Meta(selfRef, "value points back to its key"));
        plain = null;
        selfRef = null;                                  // we hold neither key any more
        gcAndSettle();
        for (Meta m : meta.values()) System.out.println("still there: " + m.info());
    }
}
```

Output:

```text
before GC: {literal=A, 42=D, 1000=C, dynamic=B}
after GC:  {literal=A, 42=D}
still there: value points back to its key
```

- `"literal"`: string literal ek baar resolve hone ke baad class ke constant pool se strongly reachable hai; jab tak class loaded hai (app classes ke liye: hamesha), key kabhi collect nahi hogi. Compile-time constants (`"user-" + "2"`) bhi literal hi hain (Trap 1).
- `42`: autoboxing `Integer.valueOf` use karta hai, jo −128 se 127 tak `Integer` ke static cache se object deta hai. Wo cache hamesha zinda.
- `selfRef` wali entry: value (`Meta`) strong hai aur wo key ko pakadti hai, toh key kabhi weakly reachable hoti hi nahi. Ye WeakHashMap ka sabse common leak hai: cache ki value mein key ka reference.

Aur `gcAndSettle` mein `sleep` kyun? Clear hona aur queue mein aana do alag steps hain; enqueue JDK ka ek thread karta hai. Bina sleep ke ek run mein `size()` ne purana number diya aur thodi der baad `values()` ne naya. Matlab: `WeakHashMap` ka size kabhi bhi, apne aap ghat sakta hai.

### PhantomReference aur ReferenceQueue

Phantom reference ka `get()` **hamesha** `null` deta hai, chahe object zinda ho. Iska kaam object tak pahunchna nahi, sirf ye **notification** hai ki object collect hone wala hai, taaki tum us object se jude **bahar ke** resources (native memory, file handle) saaf kar sako. Isliye phantom reference hamesha `ReferenceQueue` ke saath banta hai. Java 9 se GC phantom references ko bhi soft/weak ki tarah enqueue karte waqt khud clear karta hai.

```java
import java.lang.ref.*;
import java.util.*;

public class PhantomDemo {
    // Cleanup data lives in the reference subclass, NOT in the tracked object
    static final class NativeHandleRef extends PhantomReference<Object> {
        final long handle;
        NativeHandleRef(Object owner, long handle, ReferenceQueue<Object> q) {
            super(owner, q);
            this.handle = handle;
        }
    }

    public static void main(String[] args) throws InterruptedException {
        ReferenceQueue<Object> queue = new ReferenceQueue<>();
        Set<NativeHandleRef> pending = new HashSet<>();      // keeps the Reference objects themselves alive

        Object connection = new Object();
        NativeHandleRef ref = new NativeHandleRef(connection, 0xCAFE, queue);
        pending.add(ref);
        System.out.println("get() while alive: " + ref.get());           // always null for phantom refs
        System.out.println("refersTo(connection): " + ref.refersTo(connection));

        connection = null;                                   // owner becomes unreachable
        System.gc();
        Reference<?> polled = queue.remove(2000);            // blocks up to 2 s for the GC's notification
        if (polled instanceof NativeHandleRef r) {
            pending.remove(r);
            System.out.printf("enqueued: freeing native handle 0x%X%n", r.handle);
        } else {
            System.out.println("not enqueued yet");
        }
    }
}
```

Output:

```text
get() while alive: null
refersTo(connection): true
enqueued: freeing native handle 0xCAFE
```

Do rules jo is design ki jaan hain: (1) cleanup ka data reference object mein rakho, tracked object mein nahi (wo toh ja chuka); (2) **Reference object ko khud strongly reachable rakho** (yahan `pending` set). Reference object hi garbage ho gaya toh wo kabhi enqueue nahi hoga (Trap 5). Ye sab haath se likhna fiddly hai, isliye Java 9 ne `Cleaner` diya.

### Cleaner: `finalize()` ki jagah

`finalize()` ka status (Java 9 mein deprecated, Java 18 mein JEP 421 se for removal, `--finalization=disabled` flag) [chapter 16](#/topic/java-16) mein hai. Leak ke angle se do baatein yaad rakho. (1) Finalizable object ko reclaim hone mein kam se kam do GC cycles lagte hain, aur saare `finalize()` ek akele "Finalizer" thread pe chalte hain. Ek slow finalizer (network call, lock) poori queue rok deta hai, objects jama hote jaate hain, aur finalizer khud OOM ki wajah ban jaata hai (`jmap -finalizerinfo <pid>` pending objects dikhata hai). (2) `finalize` mein `this` kahin save kiya toh object **resurrect** ho jaata hai (Trap 4).

`Cleaner` (Java 9) wahi hai jo upar humne haath se banaya, bas packaged: andar `PhantomReference` + `ReferenceQueue` + ek daemon thread, jo queue se references nikaal ke tumhara `Runnable` action chalata hai. `cleaner.register(obj, action)` ek `Cleanable` deta hai. `cleanable.clean()` action ko turant chalata hai (zyada se zyada ek baar overall); na bulao toh Cleaner use tab chalata hai jab `obj` phantom reachable ho jaaye. Teen rules:

- Primary raasta `AutoCloseable` + try-with-resources hai, aur `close()` mein `cleanable.clean()`. Cleaner sirf **safety net** hai, uska timing GC ke haath mein hai.
- Action **cleaned object ko refer na kare**: static nested class ya record jisme sirf cleanup ka state ho. Inner class, ya `this.field` padhne wala lambda, object ko pakad leta hai; object kabhi phantom reachable nahi hota aur safety net kabhi fire nahi hota. `PhantomDemo` ka "cleanup data reference mein, object mein nahi" wala rule yahi hai.
- Har `Cleaner.create()` ek naya thread banata hai, toh library mein ek shared `static final` cleaner rakho, aur actions chhote, non-blocking rakho.

Runnable pattern (`NativeBuffer` + `State` record) aur "lambda jo `this` capture karke kabhi nahi chalta" wala trap [chapter 16](#/topic/java-16) mein hai. JDK khud yahi pattern use karta hai: file streams ek shared `java.lang.ref.Cleaner` se (upar FdLeak mein dekha), aur direct buffers ek internal phantom-reference cleaner se.

### Reference types: ek table mein

| Type | `get()` | Kab clear hota hai | Queue | Typical use |
|---|---|---|---|---|
| Strong (normal) | object | Kabhi nahi, jab tak reachable | n/a | Roz ka code |
| `SoftReference` | object ya `null` | Memory pressure pe; OOM se pehle guaranteed | optional | Memory-sensitive cache (practically: mat karo, bounded cache lo) |
| `WeakReference` | object ya `null` | Agla GC jo use sirf weakly reachable paaye | optional | `WeakHashMap`, metadata attach karna, canonicalizing maps |
| `PhantomReference` | hamesha `null` | Jab object phantom reachable ho (Java 9 se auto-clear) | zaroori | Post-mortem cleanup; aaj kal `Cleaner` ke through |
| `finalize()` (legacy) | n/a | GC ke baad kabhi der se, kabhi bilkul nahi | n/a | Mat use karo; deprecated for removal |

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: WeakHashMap aur string keys

```java
import java.util.*;

public class LTrap1 {
    public static void main(String[] args) throws InterruptedException {
        int n = Integer.parseInt("4");
        final String prefix = "user-";
        Map<String, String> sessions = new WeakHashMap<>();
        sessions.put("user-1", "a");                 // string literal
        sessions.put("user-" + "2", "b");            // constant expression
        sessions.put(prefix + "3", "c");             // final String constant + literal
        sessions.put(prefix + n, "d");               // computed at runtime
        sessions.put(new String("user-5"), "e");     // explicit new object
        System.gc();
        Thread.sleep(200);
        System.out.println(new TreeMap<>(sessions).keySet());
    }
}
```

**Answer: `[user-1, user-2, user-3]`.** Pehli teen keys **compile-time constants** hain: `"user-" + "2"` aur `final String` constant + literal ko compiler khud jod ke ek interned literal bana deta hai, jise class ka constant pool zinda rakhta hai. Sirf runtime pe bani `prefix + n` aur `new String(...)` collect hui. Session ids ko literal keys bana ke WeakHashMap mein daala toh wo kabhi nahi jaayengi. WeakHashMap tabhi kaam ka hai jab key object ki life kisi aur cheez se bandhi ho (jaise ek `Thread` ya `Class` object, ya koi request object).

### Trap 2: "GC hai, toh leak kaise?"

```java
import java.lang.ref.WeakReference;
import java.util.*;

public class LTrap2 {
    static class Stack {
        private Object[] elements = new Object[16];
        private int size;

        void push(Object o) { elements[size++] = o; }

        Object pop() {
            return elements[--size];                 // size shrinks... and the slot?
        }
    }

    public static void main(String[] args) {
        Stack stack = new Stack();
        byte[] big = new byte[20 * 1024 * 1024];
        WeakReference<byte[]> ref = new WeakReference<>(big);
        stack.push(big);
        big = null;
        stack.pop();                                 // popped and dropped by the caller
        System.gc();
        System.out.println("20 MB still alive? " + !ref.refersTo(null));
    }
}
```

**Answer: `20 MB still alive? true`.** `pop` ne `size` ghataya, par `elements[size]` slot mein reference abhi bhi pada hai. Logically wo stack ka hissa nahi (obsolete reference), par GC ke liye reachable hai. Effective Java ka classic example. Fix: `Object o = elements[--size]; elements[size] = null; return o;`. Jo bhi class apni memory khud manage kare (array-backed stack, pool, cache), use khaali slots null karne padte hain. `ArrayList.remove` bhi andar yahi karta hai.

### Trap 3: SoftReference cache mein kya galat hai?

```java
import java.lang.ref.SoftReference;
import java.util.*;

public class LTrap3 {
    static final Map<String, SoftReference<byte[]>> CACHE = new HashMap<>();

    static byte[] thumbnail(String id) {
        SoftReference<byte[]> ref = CACHE.get(id);
        if (ref != null && ref.get() != null) {
            return ref.get();
        }
        byte[] img = new byte[1024 * 1024];          // pretend: an expensive 1 MB render
        CACHE.put(id, new SoftReference<>(img));
        return img;
    }

    public static void main(String[] args) {
        for (int i = 0; i < 300; i++) thumbnail("img-" + i);
        long alive = CACHE.values().stream().filter(r -> !r.refersTo(null)).count();
        System.out.println("entries: " + CACHE.size() + ", values still cached: " + alive);
    }
}
```

**Answer:** default heap pe `entries: 300, values still cached: 300`; `java -Xmx64m LTrap3.java` pe `entries: 300, values still cached: 10`. Teen bugs: (1) `ref.get()` do baar: dono calls ke beech GC referent clear kar de toh method `null` lautayega. (2) Map entries **kabhi nahi hatti**: 290 keys aur khaali `SoftReference` objects pade hain, aur unique ids ke saath ye map khud leak hai. (3) Clearing GC ke haath mein hai: pressure aaya toh ek jhatke mein 290 values gayab, sab ek saath re-render. Fix: `Caffeine.newBuilder().maximumSize(...)`.

### Trap 4: finalize se resurrection

```java
public class LTrap4 {
    static LTrap4 saved;

    @SuppressWarnings("removal")
    @Override
    protected void finalize() {
        System.out.println("finalize() called");
        saved = this;                                // resurrection: 'this' is reachable again
    }

    public static void main(String[] args) throws InterruptedException {
        new LTrap4();                                // unreachable right away
        System.gc();
        Thread.sleep(500);                           // finalizers run on the "Finalizer" thread
        System.out.println("resurrected? " + (saved != null));

        saved = null;                                // unreachable for the second time
        System.gc();
        Thread.sleep(500);
        System.out.println("resurrected again? " + (saved != null));
    }
}
```

**Answer: `finalize() called`, `resurrected? true`, `resurrected again? false`.** `finalize` ne `this` ko static field mein daal ke object ko phir se reachable bana diya. Har object pe `finalize` **zyada se zyada ek baar** chalta hai, toh doosri baar wo bina finalize ke chupchaap collect ho gaya. `java --finalization=disabled LTrap4.java` se chalao toh `finalize` chalta hi nahi: `resurrected? false` dono baar. Isi unpredictability ki wajah se finalize removal ki raah pe hai.

### Trap 5: phantom reference jo kabhi nahi aaya

```java
import java.lang.ref.*;
import java.util.*;

public class LTrap5 {
    static final Set<Reference<?>> PENDING = new HashSet<>();

    static void trackProperly(Object resource, ReferenceQueue<Object> queue) {
        PENDING.add(new PhantomReference<>(resource, queue));
    }

    static void trackSloppily(Object resource, ReferenceQueue<Object> queue) {
        new PhantomReference<>(resource, queue);     // created... and not stored anywhere
    }

    public static void main(String[] args) throws InterruptedException {
        ReferenceQueue<Object> queue = new ReferenceQueue<>();
        Object resource = new Object();
        System.out.println("get(): " + new PhantomReference<>(resource, null).get());

        trackProperly(resource, queue);
        trackSloppily(resource, queue);
        resource = null;
        System.gc();
        int count = 0;
        while (queue.remove(1000) != null) count++;  // drain whatever the GC enqueued
        System.out.println("references enqueued: " + count);
    }
}
```

**Answer: `get(): null`, `references enqueued: 1`.** Phantom ka `get()` zinda object pe bhi `null` deta hai. Aur `trackSloppily` wala `PhantomReference` object khud garbage tha: reference object hi collect ho gaya toh enqueue kaun karega? Sirf `PENDING` mein rakha hua aaya. Yahi galti `WeakReference` + queue ke saath bhi hoti hai.

### Trap 6: double brace initialization

```java
import java.lang.ref.WeakReference;
import java.util.*;

public class LTrap6 {
    static class Report {
        private final byte[] data = new byte[30 * 1024 * 1024];   // 30 MB

        Map<String, String> headers() {
            return new HashMap<>() {{                             // "double brace initialization"
                put("type", "csv");
                put("encoding", "utf-8");
            }};
        }
    }

    public static void main(String[] args) {
        Report report = new Report();
        WeakReference<Report> ref = new WeakReference<>(report);
        Map<String, String> headers = report.headers();           // only the map is kept
        report = null;
        System.gc();
        System.out.println(headers.size() + " headers, Report alive? " + !ref.refersTo(null));
        System.out.println(headers.getClass().getName());
    }
}
```

**Answer: `2 headers, Report alive? true`, phir `LTrap6$Report$1`.** `new HashMap<>() {{ ... }}` ek **anonymous subclass** hai (class ka naam dekho), aur initializer block uska instance initializer. Initializer `Report` ka kuch use nahi karta, phir bhi `javap -p` mein `final LTrap6$Report this$0;` field hai: javac unused outer reference hata deta hai, par Serializable classes ke liye nahi, aur `HashMap` Serializable hai. Toh 2 entries ka map 30 MB ki report pakad ke baitha hai; cache mein gaya toh leak. Fix: `Map.of("type", "csv", "encoding", "utf-8")`.

### Trap 7: har call pe naya thread pool

```java
import java.lang.ref.WeakReference;
import java.util.concurrent.*;

public class LTrap7 {
    static WeakReference<ExecutorService> lastPool;

    static int priceOf(String sku) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);   // a new pool on every call...
        lastPool = new WeakReference<>(pool);
        return pool.submit(() -> sku.length() * 100).get();       // ...used once, never shut down
    }

    public static void main(String[] args) throws Exception {
        int before = Thread.activeCount();
        for (int i = 0; i < 50; i++) priceOf("sku-" + i);
        System.gc();
        System.out.println("extra threads: " + (Thread.activeCount() - before));
        System.out.println("last pool collected? " + lastPool.refersTo(null));
        System.exit(0);                                           // see the answer: without this the JVM never exits
    }
}
```

**Answer: `extra threads: 50`, `last pool collected? false`.** `pool` local variable method ke saath khatam ho gaya, phir bhi pool GC nahi hua. Wajah: har pool ne ek worker thread banaya (fixed pool threads lazily banata hai, ek task = ek thread), aur zinda thread khud GC root hai. Worker `ThreadPoolExecutor` ki inner class hai, toh thread → worker → pool → queue sab reachable. Idle worker queue pe hamesha wait karta hai, toh ye threads kabhi nahi marte: har request pe ek thread aur uska stack leak, aakhir mein `unable to create native thread`. Aur ye non-daemon threads hain, isliye `System.exit` hata do toh JVM kabhi exit nahi hota (humne check kiya: 6 second baad bhi chal raha tha). Fix: ek shared pool (Spring mein ek bean), ya per-call chahiye hi toh `try (ExecutorService pool = ...) { ... }` (Java 19+ mein `close()` tasks ka wait karke shutdown karta hai).

## Java Core track recap

17 chapters ka safar yahan khatam. Interview se pehle jaldi revision karna ho toh ye order lo; sabse zyada pooche jaane wale upar hain:

| Chapter | Interview mein kya poochha jaata hai |
|---|---|
| [HashMap internals](#/topic/java-07) | hashing, buckets, resize, treeify, `equals`/`hashCode` ka role: SDE-2 ka sabse common Java sawaal |
| [equals/hashCode contract](#/topic/java-03) | contract, mutable keys, records |
| [LinkedHashMap, TreeMap, ConcurrentHashMap](#/topic/java-08) | LRU, CHM ka locking aur `null` rules |
| [Strings](#/topic/java-02) | string pool, immutability, `==` vs `equals`, `StringBuilder` |
| [Fundamentals](#/topic/java-01) | pass-by-value, `static`/`final`, stack vs heap |
| [Exceptions](#/topic/java-05) | checked vs unchecked, try-with-resources, `finally` ke traps |
| [Collections overview](#/topic/java-06) aur [fail-fast/Comparator](#/topic/java-09) | kaunsa collection kab, CME, Comparable vs Comparator |
| [Generics](#/topic/java-10) | erasure, wildcards, PECS |
| [Lambdas](#/topic/java-11) aur [Streams/Optional](#/topic/java-12) | functional interfaces, collectors, lazy evaluation |
| [Modern Java](#/topic/java-13) aur [modern concurrency](#/topic/java-14) | records, sealed, pattern matching, virtual threads |
| [JVM memory](#/topic/java-15), [GC](#/topic/java-16), aur ye chapter | memory areas, GC choice, leaks, OOM debugging, reference types |

Quick lookup ke liye [Java Collections cheat sheet](#/cheatsheet/java-collections) hai. Aage ka raasta: [Multithreading & Concurrency](#/track/mt) (JMM, locks, executors: Java interviews ka doosra bada hissa) aur [Spring Boot](#/track/spring), jahan ye saari Java samajh production code mein kaam aati hai. Ek baat yaad rakho: Java Core mein interviewer "definition" se zyada "kyun" aur "kya galat ho sakta hai" sunna chahta hai; har chapter ke traps isi liye the.

::: card
@q Java mein GC hai, phir bhi memory leak kaise hota hai?
@a GC sirf unreachable objects saaf karta hai. Leak tab hai jab object GC roots se reachable hai (static map, listener list, pool thread ka ThreadLocal) par program ko uski zaroorat nahi. GC "kaam ka hai ya nahi" nahi jaanta, sirf "pahunch mein hai ya nahi". Isliye Java mein leak = unintentional object retention, aur symptom hai har GC ke baad ka floor dheere dheere badhna.
:::

::: card
@q Java mein memory leaks ke common sources kaunse hain?
@a Unbounded static collections/caches; listeners jo unsubscribe nahi hue; pool threads mein ThreadLocal bina `remove()`; inner class/lambda jo outer object capture kare; HashMap keys bina `equals`/`hashCode` ya mutate ki gayi keys; unclosed streams/connections; views (`subList`) jo bade parent ko pakdein; classloader leaks (redeploy pe Metaspace); aur off-heap direct buffers/native memory.
:::

::: card
@q Leak hai ya heap bas chhota hai, kaise pata karoge?
@a GC log mein har GC ke **baad** ka heap (live set) dekho. Floor flat hai aur ek bade request/batch pe OOM aaya toh allocation spike hai: pagination, streaming ya limits lagao. Floor ghanton/dinon mein dheere badh raha hai aur restart se theek ho jaata hai toh leak hai. Heap badhane se leak sirf der se marta hai.
:::

::: card
@q Shallow size aur retained size mein kya farak hai?
@a Shallow size object ki apni memory hai: header + fields (array ke elements bhi). Retained size wo memory hai jo ye object gayab hone pe free ho jaayegi: object + wo sab objects jo sirf isi ke through reachable hain. 10 lakh entries wale HashMap ka shallow size kuch bytes hai par retained sau MB. Leak dhoondhne mein retained size dekhte hain.
:::

::: card
@q Dominator tree kya hai aur leak dhoondhne mein kaise madad karta hai?
@a X, Y ko dominate karta hai agar GC roots se Y tak ka har raasta X se guzre. Dominator tree mein X ka subtree hi uska retained set hai. MAT mein tree ko retained size se sort karo, toh top par wahi object aata hai jo sabse zyada memory roke hai (aksar ek static map ya cache). Phir "Path to GC roots" (weak/soft excluded) batata hai ki wo kis static field ya thread se zinda hai.
:::

::: card
@q Heap dump kaise lete ho, aur kya dhyaan rakhna chahiye?
@a OOM pe automatic: `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=...` (manageable flag, `jcmd VM.set_flag` se runtime pe bhi). Manually: `jcmd <pid> GC.heap_dump file.hprof` (default live objects, full GC ke baad) ya `jmap -dump:live,format=b,file=... <pid>`. Spring Boot mein `/actuator/heapdump`. Dhyaan: dump lete waqt app rukti hai, file heap jitni badi hoti hai (persistent disk chahiye), aur usme passwords/PII hote hain, toh secret ki tarah rakho.
:::

::: card
@q Production mein OOM aaye toh tumhara approach kya hoga?
@a Pehle service stable (restart/scale). Phir message: heap space, Metaspace, direct buffer, native thread, ya bina Java error ke OOMKilled. GC log se leak vs spike decide. Leak hai toh heap dump MAT mein: Leak Suspects, dominator tree, path to GC roots, andar ka data, phir code. Fix, staging mein soak test se floor flat verify. Aage ke liye heap dump flags, `ExitOnOutOfMemoryError` aur after-GC alerts pehle se on.
:::

::: card
@q `jcmd GC.class_histogram` / `jmap -histo` leak dhoondhne mein kaise kaam aata hai?
@a Ye har class ke live instances aur bytes deta hai (pehle full GC karke). Poore heap dump se bahut sasta hai. Steady load pe 10–20 minute ke gap pe do-teen histograms lo aur compare karo: jo class sirf badhti jaa rahi hai wahi suspect. Ye "kya" badh raha hai batata hai; "kaun" pakad raha hai iske liye heap dump ka GC root path ya JFR chahiye.
:::

::: card
@q JFR ka Old Object Sample event kya hai?
@a `jdk.OldObjectSample` JFR mein allocations ka ek chhota sample rakhta hai aur recording dump/stop pe batata hai ki unme se kaunse objects abhi bhi zinda hain, unki age, allocation stack trace (`profile` settings mein) aur `path-to-gc-roots=true` do toh poori reference chain. `jcmd <pid> JFR.dump filename=x.jfr path-to-gc-roots=true` aur `jfr print --events OldObjectSample` ya `jfr view memory-leaks-by-class`. Poore heap dump ke bina production mein leak ka anchor mil jaata hai.
:::

::: card
@q Inner class ya lambda se memory leak kaise hota hai?
@a Non-static inner aur anonymous class outer instance ka hidden reference (`this$0`) rakh sakti hain, aur lambda `this` capture karta hai jab body mein instance field/method use ho. Callback long-lived registry mein gaya toh poora outer object (aur uska data) atka. Fix: jo chahiye use local variable mein copy karke capture karo, nested class ko `static` banao. Double brace init (`new HashMap<>() {{ }}`) anonymous Serializable subclass hai, isliye outer pakadta hai.
:::

::: card
@q Unclosed streams ya connections leak kyun karte hain jab GC hai?
@a File descriptors, sockets, DB connections OS/pool ke resources hain. GC heap pressure pe chalta hai, fd pressure pe nahi; chhote stream objects heap mein kuch bytes lete hain, toh GC aane se pehle "Too many open files" ya Hikari pool exhausted ho jaata hai. JDK ke file streams pe Cleaner safety net hai, par wo GC pe depend karta hai. Har `AutoCloseable` try-with-resources mein, aur Hikari ka `leakDetectionThreshold` on.
:::

::: card
@q Direct buffer / native memory leak kaise pehchanoge?
@a Heap theek dikhta hai par process RSS badhti hai, ya `OutOfMemoryError: Cannot reserve ... bytes of direct buffer memory`, ya container OOMKilled bina Java error ke. `ByteBuffer.allocateDirect` ki memory heap ke bahar hai aur tab free hoti hai jab chhota `DirectByteBuffer` object GC ho. Limit `-XX:MaxDirectMemorySize` (default ≈ max heap). Diagnose: `-XX:NativeMemoryTracking=summary` + `jcmd <pid> VM.native_memory summary` (direct buffers "Other" mein dikhte hain).
:::

::: card
@q Strong, soft, weak aur phantom references mein kya farak hai?
@a Strong: normal reference, jab tak reachable kabhi collect nahi. Soft: memory pressure pe clear, OOM se pehle guaranteed clear; cache ke liye socha gaya. Weak: agla GC jo object ko sirf weakly reachable paaye, clear kar deta hai; WeakHashMap isi pe hai. Phantom: `get()` hamesha null, sirf notification ki object collect hone wala hai, ReferenceQueue ke saath post-mortem cleanup ke liye; aaj kal Cleaner isi pe bana hai.
:::

::: card
@q SoftReference se cache kyun nahi banana chahiye?
@a Soft objects kai GCs tak bachte hain, old gen mein jama hote hain, heap hamesha bhara rehta hai aur GC ka kaam badhta hai. Pressure aate hi entries ek jhatke mein clear hoti hain aur miss storm aata hai, theek tab jab system tight hai. Kya kab nikalna hai ye GC decide karta hai, koi bound ya metric nahi, aur map ke andar khaali SoftReference entries pade rehte hain. Isliye real caches size/weight bound + expiry (Caffeine `maximumSize`, `expireAfterWrite`) use karte hain.
:::

::: card
@q WeakHashMap kaise kaam karta hai, aur uske common traps kya hain?
@a Keys WeakReference mein (ReferenceQueue ke saath), values strong. Key ka bahar strong reference na bache toh GC ke baad entry agle map operation pe hat jaati hai. Traps: (1) String literal/compile-time constant keys aur −128..127 ke Integer keys kabhi collect nahi hote; (2) value agar key ko refer kare toh key kabhi weakly reachable nahi hoti; (3) keys `equals` se compare hoti hain; (4) thread-safe nahi; (5) size apne aap ghat sakta hai.
:::

::: card
@q PhantomReference aur ReferenceQueue kis kaam aate hain?
@a Jab object collect hone wala ho tab uske bahar ke resources (native memory, handles) saaf karne ke liye. Phantom ka `get()` hamesha null deta hai, toh object resurrect nahi ho sakta. GC phantom reachable object ke reference ko queue mein daalta hai; ek thread queue se `remove()` karke cleanup karta hai. Cleanup data reference object mein rakho, aur reference object ko khud strongly reachable rakho, warna wo kabhi enqueue nahi hoga.
:::

::: card
@q finalize() khud memory problem ya leak kaise bana sakta hai?
@a Finalizable object ko reclaim hone mein kam se kam do GC cycles lagte hain, aur saare `finalize()` ek akele Finalizer thread pe chalte hain. Ek slow finalizer (I/O, lock) queue rok deta hai, objects jama hote jaate hain aur OOM aa sakta hai (`jmap -finalizerinfo <pid>` pending count dikhata hai). Upar se `finalize` mein `this` save karke object resurrect ho sakta hai, aur finalize har object pe zyada se zyada ek baar chalta hai. Isiliye ye deprecated for removal hai; jagah try-with-resources, aur safety net ke liye `Cleaner`.
:::

::: card
@q Cleaner andar se kaise kaam karta hai?
@a Cleaner `PhantomReference` + `ReferenceQueue` + ek daemon thread ka packaged version hai. `register(obj, action)` obj ke liye phantom reference banata hai; obj phantom reachable hua toh GC reference ko queue mein daalta hai aur Cleaner ka thread `action.run()` karta hai. `Cleanable.clean()` se action pehle hi (at most once) chala sakte ho, jo `close()` ka normal raasta hai. Action obj ko refer na kare (static nested class/record), warna obj kabhi phantom reachable nahi hoga.
:::

::: card
@q Classloader leak kya hai?
@a Har object apni class ko, class apne classloader ko, aur classloader apni saari classes aur unke statics ko pakadta hai. Redeploy ke baad purani app ka ek bhi object kisi long-lived cheez se reachable reh gaya (server thread ka ThreadLocal, app ka band na kiya gaya thread, DriverManager mein JDBC driver, shutdown hook) toh poori purani app Metaspace mein atki. Kuch redeploys ke baad `OutOfMemoryError: Metaspace`. Spring Boot fat jar mein restart = naya process, toh kam dikhta hai.
:::

::: card
@q Kya String.substring aaj bhi memory leak karta hai?
@a Nahi. Java 7u6 se pehle substring parent ka `char[]` share karta tha, toh chhota substring bada array pakad leta tha. 7u6 se substring naya array copy karta hai (O(k) time). Aaj wahi problem views mein hai: `subList`, `ByteBuffer.slice()`, `Arrays.asList`, `keySet()` parent ko pakadte hain. Chhota hissa lamba rakhna ho toh copy lo: `List.copyOf(list.subList(...))`.
:::

::: quiz
@q Kaunsa reference type JVM `OutOfMemoryError` phenkne se pehle clear karna guaranteed karta hai?
@options
- `WeakReference`
- `SoftReference`
- `PhantomReference`
- Strong reference
@answer 2
@explain SoftReference ka Javadoc guarantee deta hai ki softly-reachable objects ke saare soft references OOM se pehle clear honge. Weak references toh agle hi GC pe clear ho jaate hain (pressure ka intezaar nahi), aur strong references kabhi clear nahi hote.
:::

::: quiz
@q Ye kya print karega (`System.gc()` normal HotSpot pe full GC chalata hai)?
```java
import java.util.*;

public class QWeak {
    public static void main(String[] args) throws InterruptedException {
        Map<String, Integer> m = new WeakHashMap<>();
        m.put("a", 1);
        m.put(new String("b"), 2);
        System.gc();
        Thread.sleep(200);
        System.out.println(m.keySet());
    }
}
```
@options
- [a, b]
- [a]
- [b]
- []
@answer 2
@explain `"a"` literal hai: interned, aur class ka constant pool use strongly pakadta hai, toh entry kabhi nahi hatti. `new String("b")` ka koi strong reference nahi bacha, toh GC ke baad wo entry nikal gayi.
:::

::: quiz
@q Zinda object pe `PhantomReference.get()` kya lautata hai?
@options
- Wahi object
- `null`, hamesha
- Object ki copy
- `IllegalStateException`
@answer 2
@explain Phantom reference ka `get()` hamesha `null` deta hai, taaki object kabhi resurrect na ho sake. Ye sirf notification ke liye hai (ReferenceQueue ke through). Check karna ho ki reference kis object ka hai, toh `refersTo(obj)` (Java 16+).
:::

::: quiz
@q Heap dump analysis mein kisi object ka "retained size" kya hota hai?
@options
- Object ke header aur fields ka size
- Object se reachable saare objects ka total size
- Wo memory jo is object ke gayab hone pe GC free kar paayega
- Object ke class metadata ka size
@answer 3
@explain Retained size = object + wo saare objects jo sirf isi ke through reachable hain (dominator tree mein iska subtree). "Saare reachable objects" galat hai, kyunki jo objects kisi aur raaste se bhi reachable hain wo free nahi honge. Option 1 shallow size hai.
:::

::: quiz
@q Inme se kaunsa pattern memory leak ka sabse strong signal hai?
@options
- Heap usage tezi se upar-neeche (sawtooth) ho raha hai
- Har full GC ke baad bacha hua heap ghanton mein dheere dheere badh raha hai
- Ek bade report request pe ek baar OOM aaya
- Young GC har second chal raha hai
@answer 2
@explain After-GC floor yaani live set ka badhna leak ka signal hai. Sawtooth normal allocation hai, ek request pe OOM allocation spike hai (limits/pagination chahiye), aur frequent young GC zyada allocation rate batata hai, retention nahi.
:::

::: quiz
@q `allProducts` 5 lakh items ki list hai. `TOP.put(category, allProducts.subList(0, 10))` ek static map cache mein daala aur `allProducts` ka reference chhod diya. Kya hoga?
@options
- Sirf 10 items memory mein rahenge
- Poori 5 lakh ki list zinda rahegi, kyunki `subList` parent ka view hai
- `subList` ek copy hai, toh parent GC ho jaayegi
- `ConcurrentModificationException`
@answer 2
@explain `subList` copy nahi, parent ka view hai aur andar parent ko pakadta hai. Chhota view cache mein gaya toh poora parent atka: purane `substring` leak ka modern roop. Fix: `List.copyOf(allProducts.subList(0, 10))`.
:::

::: quiz
@q `-XX:MaxDirectMemorySize` na diya ho, toh `ByteBuffer.allocateDirect` ki default limit kitni hai?
@options
- 64 MB fixed
- Koi limit nahi
- Lagbhag max heap size (`Runtime.maxMemory()`) jitni
- Physical RAM ka 25%
@answer 3
@explain JDK flag na milne pe direct memory limit `Runtime.getRuntime().maxMemory()` set karta hai, yaani `-Xmx` ke aaspaas. Limit pe pahunch ke wo `System.gc()` karke thodi der retry karta hai, phir `OutOfMemoryError: Cannot reserve ... bytes of direct buffer memory`.
:::

::: quiz
@q `jcmd <pid> GC.heap_dump app.hprof` (bina options ke) kya karta hai?
@options
- Saare objects dump karta hai, unreachable bhi, bina GC ke
- Pehle full GC karta hai aur sirf live objects dump karta hai
- Sirf class histogram likhta hai
- Process ko kill karke core dump banata hai
@answer 2
@explain jcmd ka help kehta hai: "Request a full GC unless the '-all' option is specified." Default mein live objects. Ulta `jmap -dump` bina `live` ke default mein saare objects dump karta hai. Dono mein app dump ke dauraan rukti hai.
:::

::: quiz
@q `WeakHashMap<User, Profile>` cache mein `Profile` record ka ek field `User owner` hai, jo wahi key object hai. App ne `User` ke saare bahar ke references chhod diye. Entry ka kya hoga?
@options
- Agle GC ke baad entry hat jaayegi
- Entry kabhi nahi hategi, kyunki value key ko strongly pakadti hai
- Value hategi, key rahegi
- `WeakHashMap` aisi value allow nahi karta
@answer 2
@explain WeakHashMap values ko strongly rakhta hai. Value (`Profile`) key (`User`) ko refer karti hai, toh key map ke through hi strongly reachable rehti hai aur kabhi weakly reachable nahi hoti. Ye WeakHashMap ka sabse common leak hai. Fix: value mein key ka reference mat rakho (sirf id rakho), ya bounded cache lo.
:::
