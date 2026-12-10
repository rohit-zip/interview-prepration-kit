# JIT & garbage collection (G1, ZGC)

JVM do kaam chupchaap karta hai jinpe tumhari app ki speed aur latency tikti hai. **JIT compiler** bytecode ko runtime pe machine code banata hai; isi wajah se Java app pehle minute mein slow aur baad mein tez hoti hai. **Garbage collector (GC)** memory waapas leta hai; isi wajah se p99 latency kabhi kabhi achanak uchhal jaati hai. Interview ke sawaal: "JIT kya optimise karta hai?", "benchmark mein warm-up kyun?", "G1 kaise kaam karta hai?", "ZGC ke pauses itne chhote kaise?", "`System.gc()` GC force karta hai?". Heap ka layout (young/old, Metaspace, stacks) [chapter 15](#/topic/java-15) mein hai, aur leaks, OOM aur reference types [chapter 17](#/topic/java-17) mein.

Is chapter ka har flag, default aur log line local **JDK 25 (Temurin 25.0.5.1, macOS arm64, 11 CPUs, 18 GB RAM)** pe chala ke dekhi gayi hai. Tumhari machine pe numbers alag aayenge, format wahi rahega.

## JIT: bytecode se machine code tak

JVM shuru mein bytecode ko **interpreter** se chalata hai: turant start, par slow. Saath saath wo **profile** banata hai: kaunsa method kitni baar call hua, loop kitna ghooma, kaunsi branch li gayi, virtual call pe asal mein kaunsi class aayi. Jo code "hot" nikla, sirf use compile karta hai. Sab kuch pehle se compile kyun nahi? Zyada tar code kabhi hot hota hi nahi, aur profile ke bina compiler "ye interface call hamesha `Circle` pe jaata hai" jaisi **speculation** nahi kar sakta. Java ka JIT optimistic hai: speculate karo, galat nikle toh peeche hato (deoptimization, neeche).

### Tiered compilation: 5 levels

HotSpot mein do JIT compilers hain: **C1** (client compiler: jaldi compile, halke optimisations) aur **C2** (server compiler: dheere compile, aggressive optimisations). Tiered compilation (default on, `TieredCompilation = true`) dono ko milata hai:

| Level | Kaun chalata hai | Kya hota hai |
|---|---|---|
| 0 | Interpreter | Bytecode interpret hota hai, counters aur profile jama hote hain |
| 1 | C1, bina profiling | Trivial methods (jaise getters) jinka aur profile karna bekaar hai |
| 2 | C1, sirf invocation/loop counters | Jab C2 ki queue lambi ho, tab ka beech ka raasta |
| 3 | C1, full profiling | Normal raasta: tez code + type/branch profile collect karna |
| 4 | C2 | Profile ke basis pe full optimisation: inlining, escape analysis, speculation |

Typical method `0 → 3 → 4` jaata hai. JDK 25 pe `Tier3InvocationThreshold = 200` aur `Tier4InvocationThreshold = 5000` (`-XX:+PrintFlagsFinal`), par policy loop counts aur compile queue ki length bhi dekhti hai. Toh "kuch sau calls pe C1, kuch hazaar pe C2" sahi intuition hai, "exactly 5000" nahi. Compilation background threads pe hota hai (yahan `CICompilerCount = 4`), app rukti nahi.

```mermaid
flowchart LR
    I[Level 0: interpreter + profiling] -->|warm| C1[Level 3: C1 + full profiling]
    C1 -->|hot| C2[Level 4: C2 optimised code]
    C2 -->|speculation fails| I
```

### Hot methods aur hot loops (OSR)

```java
public class HotLoop {
    static int square(int x) {
        return x * x;
    }

    public static void main(String[] args) {
        long sum = 0;
        for (int i = 0; i < 1_000_000; i++) {
            sum += square(i % 1000);       // square() gets hot; this loop itself gets hot too
        }
        System.out.println(sum);
    }
}
```

`java -XX:+PrintCompilation HotLoop` ka poora output (mere run se):

```text
12    1       3       java.lang.Object::<init> (1 bytes)
13    2       3       java.lang.Byte::toUnsignedInt (6 bytes)
13    3       3       java.lang.String::hashCode (60 bytes)
13    4     n 0       jdk.internal.misc.Unsafe::getReferenceVolatile (native)   
13    5     n 0       jdk.internal.vm.Continuation::enterSpecial (native)   (static)
14    6     n 0       jdk.internal.vm.Continuation::doYield (native)   (static)
14    7       3       java.lang.String::coder (15 bytes)
15    8       3       HotLoop::square (4 bytes)
15    9       4       HotLoop::square (4 bytes)
15    8       3       HotLoop::square (4 bytes)   made not entrant: not used
16   10 %     3       HotLoop::main @ 4 (36 bytes)
16   11       3       HotLoop::main (36 bytes)
16   12 %     4       HotLoop::main @ 4 (36 bytes)
17   10 %     3       HotLoop::main @ 4 (36 bytes)   made not entrant: OSR invalidation of lower level
17   12 %     4       HotLoop::main @ 4 (36 bytes)   made not entrant: uncommon trap
332833500000
```

Columns: JVM start se ms, compile id, attributes (`%` = OSR, `n` = native wrapper), tier level, method aur bytecode size.

- `square`: level 3 (id 8), phir level 4 (id 9); C2 version aate hi C1 wala "made not entrant: not used".
- `main` sirf **ek baar** call hota hai, par uska loop lakhon baar ghoomta hai. Isliye **OSR (On-Stack Replacement)**: chalte hue frame ko loop ke beech compiled code pe shift karna. `%` aur `@ 4` (loop ka bytecode index) yahi batate hain.
- Aakhri line deoptimization hai. `-Xlog:deoptimization=debug` ne reason `unstable_if` bataya: profiling mein loop ki exit branch kabhi li hi nahi gayi, toh C2 ne wahan code ki jagah "uncommon trap" rakha. Loop khatam, trap hit, baaki kaam interpreter ne kiya. Bug nahi, design hai.

### Inlining: sabse bada optimisation

**Inlining** matlab call ki jagah callee ki body seedhe caller mein. Call overhead hatna chhota fayda hai; bada fayda ye ki compiler ab dono ko ek saath dekhta hai, toh constant folding, dead code elimination aur escape analysis kaam karne lagte hain. Isiliye ise "mother of all optimisations" kehte hain. JDK 25 defaults: `MaxInlineSize = 35` bytes (thande call sites), `FreqInlineSize = 325` bytes (hot call sites), `MaxInlineLevel = 15`. Matlab chhote getters, helpers aur record accessors ka cost lagbhag zero hai; readability ke liye methods todne se mat daro. `-XX:+UnlockDiagnosticVMOptions -XX:+PrintInlining` pe `HotLoop` ke liye:

```text
@ 16   HotLoop::square (4 bytes)   inline (hot)
```

**Virtual calls** bhi inline hote hain: profile batata hai ki call site pe asal mein kaunsi classes aayi. Ek class (monomorphic) toh C2 sasta type check lagake usi ka method inline karta hai, do (bimorphic) toh dono, bahut saari (megamorphic) toh normal virtual dispatch. Isiliye [chapter 1](#/topic/java-01) wala myth "`final` methods fast hote hain" aaj sach nahi.

### Escape analysis

C2 dekhta hai ki object method (ya inlined code) ke **bahar escape** karta hai ya nahi: field mein store hua, return hua, ya non-inlined method ko diya? Nahi, toh heap allocation ki zaroorat hi nahi. HotSpot **scalar replacement** karta hai: fields locals/registers ban jaate hain aur allocation gayab. (Textbooks ise "stack allocation" bolti hain. Non-escaping object ka `synchronized` bhi hat sakta hai, `EliminateLocks = true`.)

```java
import java.lang.management.ManagementFactory;

public class EscapeDemo {
    record Point(int x, int y) {}

    static long work(int n) {
        long sum = 0;
        for (int i = 0; i < n; i++) {
            Point p = new Point(i, i + 1);   // p never leaves this method: it does not "escape"
            sum += p.x() + p.y();
        }
        return sum;
    }

    public static void main(String[] args) {
        var bean = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        for (int round = 1; round <= 5; round++) {
            long before = bean.getCurrentThreadAllocatedBytes();
            long result = work(10_000_000);
            long mb = (bean.getCurrentThreadAllocatedBytes() - before) / (1024 * 1024);
            System.out.println("round " + round + ": allocated ~" + mb + " MB (result " + result + ")");
        }
    }
}
```

`java EscapeDemo` (sample run):

```text
round 1: allocated ~7 MB (result 100000000000000)
round 2: allocated ~5 MB (result 100000000000000)
round 3: allocated ~0 MB (result 100000000000000)
round 4: allocated ~0 MB (result 100000000000000)
round 5: allocated ~0 MB (result 100000000000000)
```

`-XX:-DoEscapeAnalysis` pe paanchon rounds `allocated ~228 MB`; `-Xint` aur `-XX:TieredStopAtLevel=1` (sirf C1) pe bhi. 10 million `Point` × 24 bytes (12-byte header + do `int`, padding) = ~228 MB, jo C2 aane ke baad gayab. Round 1 ka thoda allocation C2 ke OSR code se pehle ka hai. Sabak: chhote short-lived objects (records, iterators, `Optional`) aksar utne mehenge nahi jitna lagta hai, par ye guarantee nahi; object field mein gaya ya call inline nahi hua toh allocation wapas.

### Deoptimization

Speculation galat nikle toh JIT compiled code ko "not entrant" mark karta hai, chalte frames interpreter pe waapas jaate hain, aur naye profile ke saath recompile hota hai. Triggers: naya class load jo hierarchy ki assumption tode, type profile badle, ya "kabhi nahi li gayi" branch li jaaye.

```java
public class DeoptDemo {
    interface Shape { double area(); }
    record Circle(double r) implements Shape { public double area() { return 3.14159 * r * r; } }
    record Square(double s) implements Shape { public double area() { return s * s; } }

    static double total(Shape[] shapes) {
        double sum = 0;
        for (Shape s : shapes) sum += s.area();   // call site: which area() is it?
        return sum;
    }

    public static void main(String[] args) {
        Shape[] circles = new Shape[1000];
        for (int i = 0; i < circles.length; i++) circles[i] = new Circle(i);
        double x = 0;
        for (int i = 0; i < 20_000; i++) x += total(circles);   // only Circle seen: JIT speculates
        System.out.println("phase 1 done");

        Shape[] mixed = { new Circle(1), new Square(2) };
        for (int i = 0; i < 20_000; i++) x += total(mixed);     // Square breaks the speculation
        System.out.println("phase 2 done " + (x > 0));
    }
}
```

`-XX:+PrintCompilation` ka output, `grep` se `total` aur `area` wali lines (sample):

```text
14   20 %     4       DeoptDemo::total @ 11 (42 bytes)
17   21       4       DeoptDemo::total (42 bytes)
phase 1 done
32   21       4       DeoptDemo::total (42 bytes)   made not entrant: uncommon trap
32   23       4       DeoptDemo::total (42 bytes)
32   24       3       DeoptDemo$Square::area (10 bytes)
```

Phase 1 mein `PrintInlining` ne `DeoptDemo$Circle::area (14 bytes) inline (hot)` ke saath `TypeProfile (45411/45411 counts) = DeoptDemo$Circle` dikhaya: 100% Circle, toh C2 ne Circle ka `area` inline karke type check laga diya. Phase 2 mein `Square` aaya, check fail hua (`-Xlog:deoptimization=debug` mein reason `class_check`), version 21 not entrant, aur version 23 dono types ke saath bana. Deploy ya traffic pattern badalne ke baad latency thodi der isi wajah se hilti hai.

### Warm-up, aur benchmarks kyun jhooth bolte hain

Nateeja: Java code ki speed **time ke saath badalti hai**. Ek naive benchmark:

```java
public class WarmupDemo {
    static long sumOfSquares(int[] data) {
        long s = 0;
        for (int x : data) s += (long) x * x;
        return s;
    }

    public static void main(String[] args) {
        int[] data = new int[100_000];
        for (int i = 0; i < data.length; i++) data[i] = i % 1000;
        for (int round = 1; round <= 6; round++) {
            long t0 = System.nanoTime();
            long r = 0;
            for (int k = 0; k < 200; k++) r += sumOfSquares(data);
            long micros = (System.nanoTime() - t0) / 1000;
            System.out.println("round " + round + ": " + micros + " us (result " + r + ")");
        }
    }
}
```

Ek sample run: round 1 ~9500 µs, rounds 2–6 ~5600 µs. `-Xint` (sirf interpreter) pe har round ~150000 µs, ~27 guna slow. Ek baar naapte toh interpreter + C1 + compilation ka mixture naapte.

Microbenchmark ke jaal: warm-up nahi; result use nahi kiya toh JIT ne kaam **dead code** samajh ke hata diya; constant inputs pe constant folding; ek JVM mein kai benchmarks se profile pollution. Isiliye **JMH** (Java Microbenchmark Harness, OpenJDK project): warm-up aur measurement iterations alag, har benchmark fresh JVM fork mein, `Blackhole` se results consume (dead code elimination band), aur statistics. Interview line: "`System.nanoTime()` loop pe bharosa nahi; JMH lo, warm-up do, results consume karo."

```java nocheck
@BenchmarkMode(Mode.AverageTime)
@Warmup(iterations = 5)
@Measurement(iterations = 5)
@Fork(2)
public class SumBench {
    int[] data = new int[100_000];

    @Benchmark
    public void sum(Blackhole bh) {
        bh.consume(WarmupDemo.sumOfSquares(data));   // consume the result: no dead-code elimination
    }
}
```

### Code cache

Compiled code heap mein nahi, alag native area **code cache** mein rehta hai. Yahan `ReservedCodeCacheSize` ~240 MB tha aur `SegmentedCodeCache` on. `-XX:+PrintCodeCache` (JVM exit pe):

```text
CodeHeap 'non-profiled nmethods': size=120032Kb used=3Kb max_used=3Kb free=120028Kb
CodeHeap 'profiled nmethods': size=120032Kb used=5Kb max_used=5Kb free=120026Kb
CodeHeap 'non-nmethods': size=5712Kb used=1121Kb max_used=1135Kb free=4590Kb
CodeCache: size=245776Kb, used=1129Kb, max_used=1143Kb, free=244644Kb
```

Non-profiled = C2 code, profiled = C1 level 2/3 code, non-nmethods = interpreter, stubs, adapters. Cache bhare toh JVM thande methods flush karta hai (`UseCodeCacheFlushing`, default on); phir bhi jagah na bane toh (chhote cache aur flushing band karke reproduce kiya):

```text
[0.442s][warning][codecache] CodeCache is full. Compiler has been disabled.
[0.442s][warning][codecache] Try increasing the code cache size using -XX:ReservedCodeCacheSize=
```

Compiler band = naya hot code interpreter mein hi chalega, app chupchaap kai guna slow. Bade apps mein logs mein ye warning dhoondhna real debugging step hai. Live process pe `jcmd <pid> Compiler.codecache` same report deta hai.

### Startup: CDS aur AOT cache

JIT ka ulta pehlu startup hai: classes load, verify, link karo, aur warm-up tak slow code chalao. Sirf wahi likh raha hoon jo is JDK 25 pe chala ke dekha:

- **CDS (Class Data Sharing)**: JDK ek default archive (`lib/server/classes.jsa`) ship karta hai jisme core classes pehle se parsed form mein hain; JVM use memory-map karta hai. `java -version` mein "sharing" yahi hai. `-Xlog:class+load` mein `java.lang.Object source: shared objects file` dikhta hai; mere chhote app mein ~895 JDK classes archive se aayi.
- **AOT cache (Project Leyden)**: JDK 24 (JEP 483) ne cache diya jisme app ki classes bhi **loaded aur linked** state mein save hoti hain. JDK 25 (JEP 514) se ek step: `java -XX:AOTCacheOutput=app.aot -cp app.jar App` (training run) aur phir `java -XX:AOTCache=app.aot -cp app.jar App`. JDK 25 (JEP 515) mein cache training run ke **method profiles** bhi rakhta hai, taaki JIT jaldi kaam shuru kar sake.

Chhote app (streams, regex, `java.time`) ka startup, 21 runs ka median: `-Xshare:off` ~82 ms, default CDS ~38 ms, AOT cache ~27 ms. Practical baatein jo dikhi: classpath mein directory nahi, JAR chahiye (`Cannot have non-empty directory in paths`); classpath ya GC badla (cache G1 pe bana, run `-XX:+UseZGC` pe) toh JVM error log karke **bina cache ke** chalta hai; aur ye GraalVM Native Image jaisa native binary nahi, JVM aur JIT wahi rehte hain.

## GC fundamentals

### Reachability aur GC roots

GC ka sawaal hai "kaunsa object zinda hai?" Java ka jawab: jo **GC roots** se references ke raaste pahuncha ja sake, wo zinda; baaki sab garbage, chahe wo aapas mein ek doosre ko point karein. Roots hain:

- har thread ke stack frames ke local variables aur parameters (jo abhi bhi zaroori hain),
- loaded classes ke **static fields** (class loader zinda hai toh),
- JNI references (native code ke pakde objects),
- jin objects pe `synchronized` lock pakda hua hai, aur JVM ke internal references.

Ye **tracing** hai, reference counting nahi. Isliye **cycles** koi problem nahi: `a ↔ b` agar roots se kat gaye toh dono jaayenge.

```java
import java.lang.ref.WeakReference;
import java.util.*;

public class Reachability {
    static class Node {
        Node other;
        final byte[] payload = new byte[1_000_000];          // 1 MB so the objects are not trivial
    }

    static final List<Node> REGISTRY = new ArrayList<>();      // a static field is a GC root

    public static void main(String[] args) {
        Node a = new Node(), b = new Node();
        a.other = b;
        b.other = a;                                           // a <-> b: a reference cycle
        WeakReference<Node> probeCycle = new WeakReference<>(a);   // a weak ref does not keep anything alive

        Node kept = new Node();
        REGISTRY.add(kept);
        WeakReference<Node> probeStatic = new WeakReference<>(kept);

        a = null;
        b = null;                                              // the cycle is now unreachable from every root
        kept = null;                                           // but REGISTRY still points to this one

        System.gc();                                           // only a request; HotSpot's default collectors honour it
        System.out.println("cycle collected:  " + (probeCycle.get() == null));   // true
        System.out.println("static collected: " + (probeStatic.get() == null));  // false
    }
}
```

G1, ZGC, Serial, Parallel aur Shenandoah, paanchon pe output same aaya: cycle gaya, static wala bacha. `WeakReference` yahan sirf jhaankne ke liye hai; reference types [chapter 17](#/topic/java-17) mein.

Subtle point: stack local root tab tak hai jab tak code ko uski **zaroorat** hai, scope ke end tak nahi; JLS (12.6.1) optimisations ko objects ko "naive" soch se pehle unreachable maanne deta hai. Maine method mein 10 MB array banaya, aage use nahi kiya, aur scope ke andar `System.gc()` chalaya: default run mein (method C2 tak pahuncha hi nahi) 200 mein se 0 baar collect hua, `-Xcomp -XX:-TieredCompilation` (har method seedha C2) pe 200 mein se 199 baar. Isiliye `Reference.reachabilityFence` exist karta hai.

### Generational hypothesis

Real apps mein **zyada tar objects bahut jaldi mar jaate hain** (request DTOs, `StringBuilder`, iterators, stream ke intermediate objects), aur jo bachte hain (caches, connection pools, Spring beans) wo aksar lambe jeete hain. Ye **weak generational hypothesis** hai, aur isi pe heap generations mein bata hai ([chapter 15](#/topic/java-15)):

- **Young generation**: naye objects **eden** mein. Har thread ko eden ka chhota tukda, **TLAB** (thread-local allocation buffer, `UseTLAB = true`) milta hai, toh `new` aksar sirf ek pointer aage badhana hai, bina lock ke. Allocation bahut sasta hai.
- **Minor (young) GC**: eden bhara toh sirf young gen collect. Zinda objects **survivor** mein copy, har survive pe "age" +1. Age `MaxTenuringThreshold` (default 15; header mein age ke 4 bits) tak pahunchi ya survivor bhar gaya toh **old generation** mein promote.
- **Major/old collection**: old gen ka kaam; kam hota hai par mehenga.

```mermaid
flowchart LR
    N[new Object] --> E[Eden]
    E -->|survives minor GC| S[Survivor, age++]
    S -->|survives again| S
    S -->|age threshold or survivor full| O[Old generation]
    E -->|dies young| X[Reclaimed]
    S -->|dies| X
```

**Minor GC tez kyun hai?** Uska kaam **zinda** objects ke proportional hai, garbage ke nahi. 100 MB eden mein 95 MB garbage hai toh GC sirf 5 MB copy karta hai; baaki eden ek jhatke mein khaali, garbage ko chhua bhi nahi. Neeche ke G1 log mein `115M->36M` wala young pause ~4 ms ka hai.

Old object young object ko point kare toh minor GC ko poora old gen scan kiye bina kaise pata chale? **Card table**: heap chhote cards mein bata hai (G1 log: `CardTable entry size: 512`), aur old object mein reference likhte hi ek **write barrier** us card ko dirty mark karta hai. Minor GC sirf dirty cards scan karta hai.

### Mark, sweep, compact, copy

| Technique | Kya karta hai | Fayda | Nuksaan |
|---|---|---|---|
| **Mark** | Roots se graph traverse karke zinda objects mark karo | Har algorithm ka pehla step | Live set jitna bada, utna kaam |
| **Sweep** | Unmarked objects ki memory free list mein daalo | Objects move nahi hote | Fragmentation: total free bahut, par ek bada array fit nahi |
| **Compact** | Zinda objects ko ek taraf khiskao, references update karo | Fragmentation khatam, allocation pointer bump | Objects move + references fix = mehenga |
| **Copy (evacuate)** | Zinda objects doosri jagah copy, purani jagah poori khaali | Kaam sirf live objects ka, fragmentation nahi | Copy ke liye extra space chahiye |

Young generation copying ke liye perfect hai (zinda kam). Old gen ke liye mark-compact ya region-wise evacuation (G1, ZGC). Objects move hote hain, isiliye `hashCode` memory address nahi ho sakta ([chapter 3](#/topic/java-03)).

### Stop-the-world vs concurrent

**Stop-the-world (STW)** pause mein saare app threads ek **safepoint** pe rok diye jaate hain, GC kaam karta hai, phir sab chalu: simple aur efficient, par us dauran API jawab nahi deti. **Concurrent** phases app ke saath chalte hain, par app tab objects badal rahi hai, toh GC ko **barriers** chahiye (reference read/write pe chhota extra code). Nateeja: chhote pauses, par thoda kam throughput aur zyada CPU.

### Throughput vs latency vs footprint

- **Throughput**: total time ka kitna hissa app ka kaam (GC nahi). Batch jobs ko yahi chahiye.
- **Latency**: sabse lambe pauses (p99, p999). User-facing APIs ko yahi chahiye.
- **Footprint**: kitni memory aur CPU.

Teeno ek saath best nahi milte. Parallel throughput deta hai par lambe pauses; ZGC chhote pauses par zyada headroom aur CPU; Serial sabse halka par sab STW. "Best GC kaunsa?" ka sahi jawab: "kis cheez ke liye optimise karna hai?"

## JDK 25 ke collectors

### Default kaun chunta hai?

```text
$ java -XX:+PrintCommandLineFlags -version
... -XX:MaxHeapSize=4831838208 ... -XX:+UseCompressedOops -XX:+UseG1GC

$ java -XX:ActiveProcessorCount=1 -XX:+PrintCommandLineFlags -version
... -XX:+UseSerialGC
```

11 CPUs pe **G1** (Java 9 se default). JVM ko 1 CPU dikhaya toh **Serial**; 2 CPUs pe phir G1. HotSpot ka rule: machine "server-class" ho (2+ CPUs aur lagbhag 2 GB+ memory) toh G1, warna Serial. Containers mein ye matter karta hai: 1 CPU limit wala pod chupchaap Serial pe chalega. Default max heap = RAM ka 25% (`MaxRAMPercentage = 25`): 18 GB ka 25% = 4.5 GB, upar wala `MaxHeapSize`.

### Serial

Ek thread, sab STW: young mein copying, old mein mark-compact. Sabse kam overhead. Chhote heaps (~100 MB tak), single-CPU containers, CLI tools. Log: `Pause Young (Allocation Failure) 35M->4M(123M) 0.642ms`.

### Parallel

Serial jaisa design, par young aur old dono collections **multi-threaded**. Goal **throughput**: kam total GC time, chahe ek pause lamba ho. Badi heap pe old gen collection seconds le sakta hai; batch, ETL, offline jobs ke liye achha, latency-sensitive APIs ke liye nahi.

### G1 (Garbage-First)

Default, general purpose. Heap ko **regions** mein baant ke ek **pause-time goal** (`MaxGCPauseMillis`, default 200 ms) ke andar rehne ki koshish karta hai. Marking concurrent, par objects ka move (evacuation) STW pauses mein. Details agle section mein.

### ZGC

Low-latency collector: goal hai pauses **sub-millisecond** aur heap size se independent. Marking aur **relocation (compaction)** dono concurrent; STW pauses sirf chhote sync points hain.

Timeline: generational ZGC JDK 21 mein aaya (JEP 439), JDK 23 mein default mode bana (JEP 474), aur JDK 24 mein non-generational mode **hata diya gaya** (JEP 490). JDK 25 pe purana flag sirf warning deta hai:

```text
$ java -XX:+UseZGC -XX:-ZGenerational -version
OpenJDK 64-Bit Server VM warning: Ignoring option ZGenerational; support was removed in 24.0
```

Toh JDK 25 mein `-XX:+UseZGC` matlab generational ZGC; doosra koi ZGC hai hi nahi. Concurrent relocation high level pe:

- **Colored pointers**: ZGC har 64-bit reference ke andar kuch metadata bits rakhta hai (pointer kis GC phase ke hisaab se "theek" hai). Isi wajah se ZGC compressed oops use nahi karta: `PrintCommandLineFlags` mein `-XX:-UseCompressedOops`, jabki G1 pe `+UseCompressedOops`.
- **Load barriers**: app jab heap se reference **padhti** hai, JIT ka daala chhota check pointer ka color dekhta hai. Pointer "bad" hai (object move ho chuka ya mark baaki) toh barrier sahi address laake field theek kar deta hai (self-healing). Isliye GC objects ko app ke chalte hue move kar sakta hai. Generational mode mein store barriers bhi hain, old-to-young references ke liye.

Neeche wala `CacheChurn` demo ZGC pe, `-Xlog:gc*` se ek minor collection ke pauses:

```text
[0.046s][info][gc,phases   ] GC(3) y: Pause Mark Start 0.003ms
[0.047s][info][gc,phases   ] GC(3) y: Concurrent Mark 0.930ms
[0.047s][info][gc,phases   ] GC(3) y: Pause Mark End 0.003ms
[0.047s][info][gc,phases   ] GC(3) y: Pause Relocate Start 0.002ms
[0.049s][info][gc,phases   ] GC(3) y: Concurrent Relocate 2.322ms
```

Pauses microseconds mein, asli kaam concurrent. Keemat: **headroom** chahiye, kyunki GC ke dauran bhi app allocate kar rahi hai; heap tight ho toh app threads rukte hain. `-Xmx64m` pe:

```text
[0.041s][info][gc] Allocation Stall (main) 0.260ms
```

ZGC mein "allocation stall" wahi signal hai jo G1 mein Full GC: heap chhota hai ya allocation rate GC ki speed se zyada.

### Shenandoah

Red Hat ka low-latency collector, ZGC jaisa goal (concurrent marking + concurrent compaction). Availability **vendor build pe depend** karti hai. Is Temurin 25 pe `java -XX:+UseShenandoahGC -version` chal gaya, aur `-XX:ShenandoahGCMode=generational` bhi bina experimental unlock ke (generational Shenandoah JDK 25 mein JEP 521 se product hai). Usi machine pe Oracle ka JDK 21 build:

```text
$ /Library/Java/JavaVirtualMachines/jdk-21.jdk/Contents/Home/bin/java -XX:+UseShenandoahGC -version
Error occurred during initialization of VM
Option -XX:+UseShenandoahGC not supported
```

Toh Shenandoah chunne se pehle apni production JDK distribution pe check karo.

### Epsilon

"No-op" collector: allocate karta hai, **kabhi collect nahi karta**; heap bhara toh JVM khatam. Experimental hai: unlock ke bina error `VM option 'UseEpsilonGC' is experimental and must be enabled via -XX:+UnlockExperimentalVMOptions`. Neeche wale `CacheChurn` pe aakhri line thi `Terminating due to java.lang.OutOfMemoryError: Java heap space`. Use: GC overhead naapne ka baseline, bahut short-lived jobs.

### Comparison table

| Collector | Kaise kaam karta hai | Pauses | Heap ka sweet spot | Kab chuno |
|---|---|---|---|---|
| Serial | Ek thread, sab STW | Heap ke saath badhte hain | Chhota (~100 MB tak) | 1 CPU, chhote tools, tight memory |
| Parallel | Multi-threaded, sab STW | Young chhote, full GC lambe | Medium–bada | Batch/ETL, throughput sabse important |
| G1 (default) | Regions, concurrent mark, STW evacuation | Goal 200 ms (soft), aksar kam | Kuch GB se dasiyon GB | General purpose services; jab tak data kuch aur na bole |
| ZGC | Concurrent mark + relocate, load barriers | Sub-ms ka goal | Bade heaps, headroom ke saath | Latency-critical APIs, bade heaps |
| Shenandoah | Concurrent mark + compaction | Chhote, heap se independent | Medium–bada | ZGC jaisa need, agar vendor build mein ho |
| Epsilon | Kuch collect nahi | Koi nahi | Jitna program ko chahiye | Testing, benchmarks, short-lived jobs |

CMS ka kya? Wo JDK mein hai hi nahi: JDK 25 pe `-XX:+UseConcMarkSweepGC` deta hai `Unrecognized VM option 'UseConcMarkSweepGC'`. Interview mein CMS ka zikr aaye toh bolo "Java 14 mein remove ho gaya, aaj G1/ZGC hain."

## G1 andar se

### Regions

G1 heap ko barabar size ke **regions** (power of 2) mein baantta hai, lagbhag 2048 regions ka target: `-Xmx2g` → 1 MB, `-Xmx8g` → 4 MB, `-Xmx16g` → 8 MB, `-Xmx32g` → 16 MB, 64 GB aur upar → 32 MB (`-XX:G1HeapRegionSize` se 1 MB se 512 MB tak explicit). Har region ka role badal sakta hai: **eden**, **survivor**, **old**, ya **humongous**. Young gen fixed jagah nahi, bas regions ka set hai jiska size G1 adjust karta hai.

### Young collection, concurrent marking, mixed collection

```mermaid
stateDiagram-v2
    [*] --> YoungOnly
    YoungOnly --> ConcurrentStart: old occupancy crosses IHOP
    ConcurrentStart --> ConcurrentMark: app keeps running
    ConcurrentMark --> Remark: short STW
    Remark --> Cleanup: short STW
    Cleanup --> Mixed: Prepare Mixed
    Mixed --> Mixed: more old candidates left
    Mixed --> YoungOnly: enough reclaimed
```

1. **Young collection** (STW, parallel): eden + survivor regions ka **collection set**; zinda objects naye survivor/old regions mein **evacuate** (copy), purane regions poore khaali. Log: `Pause Young (Normal) (G1 Evacuation Pause)`.
2. **Concurrent marking**: old occupancy **IHOP** (Initiating Heap Occupancy Percent; shuru mein 45%, `G1UseAdaptiveIHOP = true` se baad mein adaptive) cross kare toh agle young pause ke saath marking shuru (`Pause Young (Concurrent Start)`), phir app ke saath old gen mark hota hai. **Remark** (chhota STW) marking poori karta hai, poore khaali old regions turant free. **Cleanup** (chhota STW) agle kadam ki taiyari.
3. **Mixed collections**: young pauses mein ab kuch **old regions** bhi, wo jinme **sabse zyada garbage** hai. Yahi naam hai: **Garbage-First**. Candidates lagbhag `G1MixedGCCountTarget = 8` mixed GCs mein baante jaate hain; reclaimable garbage `G1HeapWastePercent = 5` se kam bache toh mixed band.
4. **Full GC** fallback: allocation concurrent cycle se tez ho ya evacuation ko jagah na mile (log: `(Evacuation Failure: Allocation)`), toh poore heap ka STW compaction: `Pause Full (G1 Compaction Pause)`. Multi-threaded hai, phir bhi production mein Full GC = "kuch galat hai".

**Remembered sets** ek line mein: har region rakhta hai ki doosre kin regions ke kin cards se uske andar references aate hain, taaki use evacuate karte waqt poora heap scan na karna pade.

### `MaxGCPauseMillis` aur humongous objects

`-XX:MaxGCPauseMillis=200` (default) **soft goal** hai, guarantee nahi. G1 past pauses dekh ke young gen ka size aur mixed GC mein old regions ki ginti tune karta hai. Goal chhota (jaise 20 ms) = young gen chhoti, GCs zyada baar, throughput kam. Live data zyada hai toh copy mein time lagega hi; chhota goal magic nahi.

**Humongous object**: region ke **aadhe ya usse bade** size ka object (check kiya: 1 MB regions pe 511 KB array normal, 513 KB humongous). Ye eden mein nahi, seedhe contiguous regions mein bante hain aur poore regions lete hain, toh region size se thoda bada object agla region lagbhag poora waste karta hai. Neeche ke demo mein 4 MB array ne 1 MB regions pe 5 regions liye (`Humongous regions: 5->0`), kyunki 16-byte array header ke saath 4 regions mein fit nahi hota. Humongous allocations concurrent cycle bhi shuru karwa dete hain: `(G1 Humongous Allocation)`. Bade buffers reuse karo, ya region size badhao.

## GC logs padhna

Production mein GC log **hamesha on** rakho; overhead kam hai aur bina log ke latency debugging andhere mein teer hai. Java 9+ mein sab **unified logging** (`-Xlog`) se. JDK 25 pe `-XX:+PrintGCDetails` sirf warning deta hai (`-XX:+PrintGCDetails is deprecated. Will use -Xlog:gc* instead.`) aur `-XX:+PrintGCTimeStamps` pe JVM start hi nahi hota (`Unrecognized VM option 'PrintGCTimeStamps'`), toh Java 8 wale blog posts ke flags copy mat karo.

Ye demo service jaisa pattern banata hai: bahut saara request-scoped garbage, ek bounded cache jiske purane entries old gen mein marte hain, aur kabhi kabhi ek bada buffer:

```java
import java.util.*;

public class CacheChurn {
    static Object sink;                                        // escaping here keeps the JIT from removing allocations

    public static void main(String[] args) {
        Deque<byte[]> cache = new ArrayDeque<>();            // bounded "cache": only the newest 3000 entries stay alive
        for (int i = 0; i < 10_000_000; i++) {
            sink = new byte[256];                              // request-scoped garbage: dead almost at once
            if (i % 100 == 0) {
                cache.addLast(new byte[10 * 1024]);            // lives for a while, then becomes old garbage
                if (cache.size() > 3000) cache.removeFirst();
            }
            if (i % 2_500_000 == 0) sink = new byte[4 * 1024 * 1024];   // 4 MB: humongous for G1
        }
        System.out.println("cache entries: " + cache.size());
    }
}
```

`sink` static field zaroori tha: pehle version mein garbage ek local mein tha aur escape analysis ne wo allocation hi hata diya. `java -Xmx256m -Xlog:gc CacheChurn` ka hissa:

```text
[0.005s][info][gc] Using G1
[0.031s][info][gc] GC(0) Pause Young (Normal) (G1 Evacuation Pause) 53M->13M(256M) 3.117ms
[0.046s][info][gc] GC(1) Pause Young (Normal) (G1 Evacuation Pause) 115M->36M(256M) 4.046ms
[0.130s][info][gc] GC(9) Pause Young (Concurrent Start) (G1 Humongous Allocation) 175M->146M(256M) 1.303ms
[0.130s][info][gc] GC(10) Concurrent Mark Cycle
[0.132s][info][gc] GC(10) Pause Remark 155M->48M(150M) 0.304ms
[0.133s][info][gc] GC(10) Pause Cleanup 53M->53M(150M) 0.017ms
[0.133s][info][gc] GC(10) Concurrent Mark Cycle 3.114ms
[0.141s][info][gc] GC(11) Pause Young (Prepare Mixed) (G1 Evacuation Pause) 111M->57M(150M) 2.098ms
[0.149s][info][gc] GC(12) Pause Young (Mixed) (G1 Evacuation Pause) 113M->67M(150M) 1.674ms
```

Format: `[uptime][level][tags] GC(id) <type> (<cause>) before->after(capacity) pause`. GC(9) young pause hai jisne humongous allocation ki wajah se marking shuru ki. GC(10) concurrent cycle hai; uske Remark aur Cleanup ke beech app chalti rahi. Remark pe heap 155M se 48M: marking ne jo old regions poore khaali paaye wo turant free. Phir `Prepare Mixed` aur `Mixed` pauses ne old regions bhi saaf kiye. `Concurrent Mark Cycle 3.114ms` **pause nahi**, concurrent kaam ka total time hai. Capacity `(256M)` se `(150M)`: G1 heap shrink bhi karta hai.

Zyada detail `-Xlog:gc*` se. GC(0) ka hissa (alag run):

```text
[0.005s][info][gc,init] Heap Region Size: 1M
[0.027s][info][gc,heap     ] GC(0) Eden regions: 47->0(102)
[0.027s][info][gc,heap     ] GC(0) Survivor regions: 0->6(6)
[0.027s][info][gc,heap     ] GC(0) Old regions: 2->9
[0.027s][info][gc,heap     ] GC(0) Humongous regions: 5->0
[0.027s][info][gc          ] GC(0) Pause Young (Normal) (G1 Evacuation Pause) 53M->13M(256M) 2.628ms
```

47 eden regions khaali, zinda objects 6 survivor aur kuch old regions mein, aur pehla 4 MB array (5 regions) young pause mein hi reclaim, kyunki usse koi point nahi kar raha tha. Production ke liye file + rotation: `-Xlog:gc*:file=gc.log:time,uptime,level,tags:filecount=5,filesize=10m` (syntax chala ke check kiya).

### `jstat` aur `jcmd`: chalte process ko dekhna

```text
$ jstat -gc <pid> 1000 3
    S0C         S1C         S0U         S1U          EC           EU           OC           OU          MC         MU       CCSC      CCSU     YGC     YGCT     FGC    FGCT     CGC    CGCT       GCT   
        0.0      7168.0         0.0      7168.0      66560.0      21504.0      92160.0      49827.3      320.0       94.0     128.0       6.0    243     0.263     0     0.000   152     0.009     0.272
        0.0      7168.0         0.0      7168.0      60416.0      52224.0      88064.0      49116.2      320.0       94.0     128.0       6.0    351     0.371     0     0.000   224     0.013     0.384
```

`C` = capacity, `U` = used (KB): S0/S1 survivors, E eden, O old, M metaspace, CCS compressed class space. `YGC`/`YGCT` young GCs ki ginti aur total seconds, `FGC`/`FGCT` full GCs, `CGC`/`CGCT` concurrent cycle ke events, `GCT` total. Do lines ke farak se GC rate nikalta hai; `FGC` badh raha hai toh alarm. `jstat -gcutil` yahi percentages mein deta hai.

```text
$ jcmd <pid> GC.heap_info
garbage-first heap   total reserved 262144K, committed 140288K, used 89937K [0x0000000120800000, 0x0000000130800000)
 region size 1024K, 56 young (57344K), 7 survivors (7168K)
```

Aur kaam ke commands: `jcmd <pid> GC.class_histogram` (kaunsi class kitni memory le rahi), `jcmd <pid> GC.heap_dump file.hprof`, `jcmd <pid> VM.flags` (asal mein kaunse flags lage), `jcmd <pid> GC.run` (`System.gc()` jaisa). Crash ke waqt ke liye `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=...`; maine chalaya toh OOM pe `Dumping heap to ... Heap dump file created [19495042 bytes in 0.007 secs]` aaya. Heap dump ko Eclipse MAT ya IntelliJ ke profiler mein kholna [chapter 17](#/topic/java-17) mein hai.

## Tuning ka approach

Sabse common galti: internet se 15 flags copy karna. Sahi order:

1. **Pehle naapo**: GC logs, p99 latency, JFR. Problem GC hai bhi? Slow DB query ko GC tuning theek nahi karegi.
2. **Heap size set karo**: `-Xmx` live set se kaafi bada (Full GC ke baad bacha heap ≈ live set). Servers pe `-Xms` = `-Xmx` common hai.
3. **Collector latency ki zaroorat se chuno**: G1 se shuru; p99 pauses SLA se bade aur heap bada toh ZGC; pure batch toh Parallel; 1 CPU + chhota heap toh Serial.
4. **Ek-do high-level knobs**: G1 pe `-XX:MaxGCPauseMillis`, ZGC pe `-Xmx` (headroom ke saath). Har change ke baad dobara naapo.
5. **Low-level flags aakhri option**: `NewRatio`, `SurvivorRatio`, region size, IHOP tabhi jab logs saaf wahi problem dikhayein.

Aksar sabse bada fix code mein hota hai, flags mein nahi: kam allocation, bade objects reuse, unbounded caches hatao.

### Containers

Linux pe JVM container ki cgroup memory aur CPU limits padhta hai aur heap usi hisaab se banata hai. Docker yahan available nahi tha, toh same math `-XX:MaxRAM` (JVM kitni memory maan ke chale) se check kiya: `MaxRAM=1g` pe max heap 256 MB (25%), `MaxRAM=1g -XX:MaxRAMPercentage=75` pe 768 MB, `MaxRAM=200m` pe ~104 MB (chhoti memory pe `MinRAMPercentage = 50` lagta hai). Teen baatein:

- 25% default containers mein aksar bahut kam hai: 2 GB ke pod mein 512 MB heap. `-XX:MaxRAMPercentage=75` (ya seedha `-Xmx`) common choice hai.
- 100% kabhi mat do. Heap ke bahar bhi memory lagti hai: Metaspace, code cache (yahan 240 MB tak badh sakta hai), thread stacks, direct buffers (Netty), GC ke data structures. Total limit cross hua toh kernel process maar deta hai (OOMKilled), Java ka `OutOfMemoryError` bhi nahi aata.
- CPU limit 1 hai toh JVM Serial chunega aur GC/JIT threads kam rakhega. Ye jaan-boojh ke ho; chaho toh collector explicitly set karo.

## `System.gc()` sirf ek hint hai

Javadoc ke shabd: "Calling the `gc` method **suggests** that the Java Virtual Machine expend effort toward recycling unused objects", aur aage "There is no guarantee that this effort will recycle any particular number of unused objects". Trap 1 wala `GcHint` (~20 MB garbage) compile karke `-Xlog:gc` ke saath chalaya. (`java GcHint.java` source mode mein in-memory `javac` ka garbage bhi gina jaata hai, toh numbers bade aate hain.)

| Run | Log | Heap after |
|---|---|---|
| G1 default | `Pause Full (System.gc()) 21M->1M(28M) 2.105ms` | ~1 MB |
| G1 + `-XX:+ExplicitGCInvokesConcurrent` | `Pause Young (Concurrent Start) (System.gc())`, phir concurrent cycle | ~1 MB |
| `-XX:+DisableExplicitGC` | kuch nahi | ~22 MB, call ignore |
| ZGC | `Major Collection (System.gc())` | ~2 MB |

Do nateeje: (1) HotSpot by default ise honour karta hai, aur G1 pe ye **Full GC** hai: bade heap pe lamba STW pause. Code mein chhupa `System.gc()` latency spikes ki jaani-maani wajah hai. (2) Ek flag se ye gayab ho sakta hai, toh correctness kabhi is pe depend nahi kar sakti. (Shenandoah ne apne log mein khud likha: `Heuristics ergonomically sets -XX:+ExplicitGCInvokesConcurrent`.)

## Finalization ka khatma aur `Cleaner`

`finalize()` Java 9 mein deprecated hua aur Java 18 (JEP 421) mein **deprecated for removal**. JDK 25 ke source mein `Object.finalize` abhi bhi `@Deprecated(since="9", forRemoval=true)` ke saath hai, `Runtime.runFinalization()` `@Deprecated(since="18", forRemoval=true)`, aur `java --finalization=disabled` se aaj hi check kar sakte ho ki app aur libraries bina finalization ke chalti hain. Problems [chapter 3](#/topic/java-03) mein hain.

Replacement: **pehla** `AutoCloseable` + try-with-resources ([chapter 5](#/topic/java-05)); **doosra, sirf safety net**, `java.lang.ref.Cleaner`: object phantom reachable hone ke baad Cleaner ka thread cleanup action chalata hai.

```java
import java.lang.ref.Cleaner;

public class CleanerDemo {
    private static final Cleaner CLEANER = Cleaner.create();   // one shared Cleaner (it owns a daemon thread)

    static class NativeBuffer implements AutoCloseable {
        // The state must NOT refer back to NativeBuffer, otherwise the buffer never becomes unreachable.
        private record State(String name) implements Runnable {
            public void run() { System.out.println("released " + name); }   // free the native resource here
        }

        private final Cleaner.Cleanable cleanable;

        NativeBuffer(String name) {
            this.cleanable = CLEANER.register(this, new State(name));
        }

        @Override
        public void close() {
            cleanable.clean();                                  // runs the action at most once
        }
    }

    public static void main(String[] args) throws InterruptedException {
        try (NativeBuffer buf = new NativeBuffer("buf-1")) {    // normal path: close() releases it
            System.out.println("using buf-1");
        }

        new NativeBuffer("buf-2");                              // bug: never closed
        System.gc();                                            // the Cleaner is only a safety net after GC
        Thread.sleep(200);
        System.out.println("main done");
    }
}
```

Default run: `using buf-1`, `released buf-1`, `released buf-2`, `main done`. `-XX:+DisableExplicitGC` ke saath `released buf-2` **chhapa hi nahi**, kyunki GC hua hi nahi: timing GC ke haath mein hai. Rules: cleanup state alag static nested class/record mein rakho jo object ko point na kare, `close()` mein `clean()` bulao, aur Cleaner ko primary mechanism mat banao. `PhantomReference` aur reference queues [chapter 17](#/topic/java-17) mein.

::: interview
"G1 vs ZGC?" ka achha jawab: "Dono region-based aur generational hain. G1 marking concurrent karta hai par objects ko STW pauses mein evacuate karta hai, aur ek soft pause goal (default 200 ms) ke hisaab se young gen size karta hai; general purpose default hai. ZGC relocation bhi concurrent karta hai, colored pointers aur load barriers ke saath, isliye pauses sub-millisecond aur heap size se independent; keemat thoda zyada CPU, headroom ki zaroorat, aur compressed oops nahi. JDK 25 mein ZGC sirf generational hai. Main default G1 se shuru karta, GC logs se p99 pauses naapta, aur latency SLA miss ho toh ZGC try karta."
:::

## Interview traps: "ye kya karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `System.gc()` ke baad memory

```java
public class GcHint {
    public static void main(String[] args) {
        Runtime rt = Runtime.getRuntime();
        byte[][] junk = new byte[200][];
        for (int i = 0; i < junk.length; i++) junk[i] = new byte[100_000];   // ~20 MB
        junk = null;                                                         // now all of it is garbage
        long before = rt.totalMemory() - rt.freeMemory();
        System.gc();                                                         // a request, not a command
        long after = rt.totalMemory() - rt.freeMemory();
        System.out.println("used before ~" + before / 1_000_000 + " MB, after ~" + after / 1_000_000 + " MB");
    }
}
```

`javac GcHint.java`, phir `java GcHint` aur `java -XX:+DisableExplicitGC GcHint` mein kya farak?

**Answer:** pehle run mein `used before ~22 MB, after ~1 MB` (G1 ne Full GC kiya), doosre mein `used before ~22 MB, after ~22 MB`. `System.gc()` ek request hai; HotSpot by default maanta hai, par ek flag use ignore kar deta hai, aur spec kuch guarantee nahi karta. Jab honour hota hai toh G1 pe Full GC hai, jo bade heap pe mehenga pause hai.

### Trap 2: reference cycle

```java
public class CycleTrap {
    static class Person {
        Person friend;
    }

    public static void main(String[] args) {
        Person a = new Person();
        Person b = new Person();
        a.friend = b;
        b.friend = a;
        a = null;
        b = null;
        // Are the two Person objects eligible for GC, even though each still references the other?
        System.out.println("done");
    }
}
```

**Answer: haan, dono eligible hain.** Java tracing GC hai: sawaal "kya GC root se pahuncha ja sakta hai?" hai, "kya koi reference hai?" nahi. Dono variables null hone ke baad roots se koi raasta nahi, toh cycle ke andar ke references bekaar hain. Reference counting wali languages se yahi farak hai. Upar `Reachability` demo ne paanch collectors pe yahi dikhaya.

### Trap 3: naive benchmark

`WarmupDemo` (upar) ke round 1 aur round 6 ke times mein farak kyun, aur agar `r` print na karte toh kya ho sakta tha?

**Answer:** round 1 mein code interpreter aur C1 se guzra aur compile hone ka wait hua (sample run: ~9500 µs vs ~5600 µs). `r` use na hota toh C2 poore loop ko dead code maan ke hata sakta tha aur time lagbhag zero aata, jo "Java bahut tez" ka jhootha result hai. Isiliye JMH: warm-up, forks, aur `Blackhole.consume`.

### Trap 4: 64 bytes ka farak, aadhi memory

```java
import java.util.*;

public class HumongousTrap {
    static int fill(int arrayBytes) {
        List<byte[]> keep = new ArrayList<>();
        try {
            while (true) keep.add(new byte[arrayBytes]);
        } catch (OutOfMemoryError e) {
            int n = keep.size();
            keep.clear();                                      // drop everything before returning
            return n;
        }
    }

    public static void main(String[] args) {
        // run with: java -Xmx64m HumongousTrap.java   (G1 picks 1 MB regions for a 64 MB heap)
        System.out.println("1 MB arrays:         " + fill(1024 * 1024));
        System.out.println("1 MB - 64 B arrays:  " + fill(1024 * 1024 - 64));
    }
}
```

**Answer:** mere teeno runs mein `30` aur `60`. 64 MB heap pe G1 1 MB regions banata hai, aur dono arrays humongous hain (aadhe region se bade). `byte[1048576]` + 16-byte header 1 MB se thoda bada hai, toh har array **do** regions leta hai aur doosra lagbhag poora waste; `1 MB - 64 B` wala ek region mein fit. `-XX:+UseParallelGC` pe numbers bilkul alag aaye (`55` aur `46`), kyunki wahan regions hi nahi. Sabak: G1 pe region size ke aas-paas ke buffers mehenge hain.

### Trap 5: "Java mein memory leak nahi hota"

```java
import java.util.*;

public class LeakTrap {
    static final Map<Integer, byte[]> CACHE = new HashMap<>();   // static field = GC root; nothing ever removes entries

    public static void main(String[] args) {
        int i = 0;
        try {
            while (true) CACHE.put(i++, new byte[100 * 1024]);   // "cache" 100 KB per request, forever
        } catch (OutOfMemoryError e) {
            int entries = CACHE.size();
            CACHE.clear();                                       // release the memory so printing works
            System.out.println(e.getMessage() + " after " + entries + " entries");
        }
    }
}
```

**Answer:** `-Xmx64m` pe `Java heap space after 604 entries` (bina flag ke is machine pe ~46000 entries ke baad wahi error). GC sirf **unreachable** objects leta hai. Static map GC root se pahunchta hai, toh har entry "zinda" hai, chahe app use kabhi dobara na padhe. Java mein leak ka matlab hai "reachable par bekaar": unbounded caches, static collections, listeners jo kabhi unregister nahi hote, `ThreadLocal` jo thread pool mein saaf nahi hote. Poori list, heap dump analysis aur `WeakHashMap`/`SoftReference` ke jawab [chapter 17](#/topic/java-17) mein.

### Trap 6: Cleaner jo kabhi nahi chalta

```java
import java.lang.ref.Cleaner;

public class CleanerTrap {
    static final Cleaner CLEANER = Cleaner.create();

    static class Resource {
        final String name;

        Resource(String name) {
            this.name = name;
            CLEANER.register(this, () -> System.out.println("cleaned " + this.name));   // what's wrong?
        }
    }

    public static void main(String[] args) throws InterruptedException {
        new Resource("r1");
        System.gc();
        Thread.sleep(300);
        System.out.println("main done");
    }
}
```

**Answer:** sirf `main done` (teen runs, teeno mein). Lambda `this.name` padhta hai, toh wo `this` capture karta hai. Cleaner action ko strongly pakad ke rakhta hai, aur action `Resource` ko, toh `Resource` kabhi phantom reachable nahi hota aur action kabhi nahi chalta. `Cleaner` ka Javadoc khud warn karta hai: "the cleaning action must not refer to the object being registered", aur lambdas "all too easily" capture kar lete hain. Fix: `String n = name;` pehle local mein lo aur lambda mein `n` use karo (is fix ke saath `cleaned r1` chhapa), ya upar wala static nested `State` pattern.

### Trap 7: container mein `-Xmx` = limit

```text
# Kubernetes pod: memory limit 2Gi
java -Xmx2g -jar orders-service.jar
```

Kya galat hai?

**Answer:** heap hi poori 2 GiB le gaya, jabki JVM ko heap ke bahar bhi memory chahiye: Metaspace, code cache, thread stacks, direct/NIO buffers, GC structures. Total limit cross hote hi kernel container ko OOMKilled karta hai, bina Java exception ya heap dump ke. Heap ko limit ka ~70–75% rakho (`-XX:MaxRAMPercentage=75` ya `-Xmx1500m`), aur Native Memory Tracking (`-XX:NativeMemoryTracking=summary` + `jcmd <pid> VM.native_memory`) se non-heap usage naapo.

::: card
@q JIT compiler kya hai, aur Java interpreter aur JIT dono kyun use karta hai?
@a JVM shuru mein bytecode interpret karta hai (turant start, par slow) aur saath mein profile banata hai: kaunse methods/loops hot hain, kaunsi branches aur types aate hain. Hot code ko JIT runtime pe machine code mein compile karta hai, aur profile ke basis pe speculative optimisations karta hai (inlining of virtual calls, branch pruning) jo ahead-of-time compiler nahi kar sakta. Sab kuch pehle compile karna startup ka waste hota, kyunki zyada tar code kabhi hot nahi hota.
:::

::: card
@q Tiered compilation ke levels kya hain?
@a Level 0 interpreter (profiling ke saath), 1 C1 bina profiling (trivial methods), 2 C1 sirf counters ke saath (jab C2 queue busy ho), 3 C1 full profiling, 4 C2 full optimisation. Normal raasta 0 → 3 → 4. JDK 25 defaults: `Tier3InvocationThreshold = 200`, `Tier4InvocationThreshold = 5000`, par policy loop counts aur compile queue bhi dekhti hai. Compilation background threads pe hota hai.
:::

::: card
@q OSR (On-Stack Replacement) kya hai?
@a Jab ek method ek hi baar call ho par uska loop lakhon baar ghoome (jaise `main`), toh method-level counter kabhi hot nahi hoga. JVM loop ke backedge counter se loop ko compile karta hai aur chalte hue frame ko beech loop mein interpreted code se compiled code pe shift kar deta hai. `-XX:+PrintCompilation` mein `%` aur `@ <bci>` OSR compile dikhate hain.
:::

::: card
@q Inlining ko sabse important JIT optimisation kyun kehte hain?
@a Call ki jagah callee ki body caller mein aa jaati hai. Call overhead hatna chhota fayda hai; asli fayda ye ki ab compiler bada code ek saath dekhta hai, toh constant folding, dead code elimination aur escape analysis kaam karte hain. Virtual calls bhi profile ke basis pe inline hote hain (monomorphic/bimorphic call sites), isliye chhote getters aur helper methods ka cost lagbhag zero hai aur `final` performance ke liye nahi lagana padta.
:::

::: card
@q Escape analysis kya karta hai? Kya Java objects stack pe allocate karta hai?
@a C2 dekhta hai ki object method (ya inlined code) ke bahar jaata hai ya nahi. Nahi jaata toh HotSpot scalar replacement karta hai: object ke fields locals/registers ban jaate hain aur heap allocation hi nahi hota; non-escaping objects ke locks bhi hat sakte hain. Textbook "stack allocation" bolti hain, HotSpot asal mein scalar replacement karta hai. Mere demo mein 10M records ka ~228 MB allocation C2 ke baad ~0 ho gaya, `-XX:-DoEscapeAnalysis` pe wapas 228 MB. Guarantee nahi: object field mein store hua ya call inline nahi hua toh allocation hoga.
:::

::: card
@q Deoptimization kab aur kyun hota hai?
@a JIT optimistic assumptions pe compile karta hai: "is call site pe sirf `Circle` aata hai", "ye branch kabhi nahi li jaati", "is interface ka ek hi implementation loaded hai". Assumption toot jaaye (naya type aaya, naya class load hua, rare branch li gayi) toh compiled code "made not entrant" hota hai, frames interpreter pe waapas jaate hain, aur naye profile ke saath recompile hota hai. Isliye traffic pattern badalne ya deploy ke baad kuch der performance hilti hai.
:::

::: card
@q Java microbenchmarks mein warm-up kyun chahiye aur JMH kya karta hai?
@a Code pehle interpreter, phir C1, phir C2 pe chalta hai, toh pehli iterations ka time asli steady-state nahi hai. Naive loops mein JIT unused result wala kaam dead code samajh ke hata bhi sakta hai. JMH warm-up aur measurement iterations alag rakhta hai, har benchmark fresh JVM mein fork karta hai, `Blackhole` se results consume karke dead code elimination rokta hai, aur statistics deta hai.
:::

::: card
@q Code cache kya hai aur bhar jaane pe kya hota hai?
@a JIT ka banaya machine code heap mein nahi, native code cache mein rehta hai (JDK 25 pe is machine pe ~240 MB reserved, teen segments: C2 code, C1 profiled code, aur stubs/adapters). Bhar jaane pe JVM thande methods flush karta hai; phir bhi jagah na bane toh "CodeCache is full. Compiler has been disabled." warning aati hai aur naya hot code interpreter mein hi chalta hai, toh app chupchaap bahut slow ho jaati hai. `-XX:ReservedCodeCacheSize` aur `jcmd <pid> Compiler.codecache` kaam aate hain.
:::

::: card
@q CDS aur AOT cache startup kaise improve karte hain?
@a CDS mein JDK ki classes pehle se parsed form mein ek archive (`classes.jsa`) mein hain jo JVM memory-map karta hai; ye default on hai (`java -version` mein "sharing"). AOT cache (Project Leyden; JDK 24 ka JEP 483, JDK 25 mein JEP 514 se one-step `-XX:AOTCacheOutput`) app ki classes bhi loaded+linked state mein save karta hai, aur JDK 25 (JEP 515) mein training run ke method profiles bhi. Mere chhote app pe startup ~38 ms se ~27 ms hua. Native image nahi hai: JVM aur JIT wahi rehte hain, aur classpath/flags match hone chahiye.
:::

::: card
@q GC roots kya hain? Kya reference cycles leak karti hain?
@a Roots: thread stacks ke live locals/parameters, loaded classes ke static fields, JNI references, locked monitors aur JVM internals. Jo object roots se references ke raaste pahunch sake wo zinda, baaki garbage. Java tracing GC hai, reference counting nahi, toh cycle (a ↔ b) roots se kata hai toh dono collect hote hain. Leak tab hota hai jab bekaar object kisi root se reachable rehta hai, jaise static map mein.
:::

::: card
@q Generational hypothesis kya hai aur minor GC tez kyun hota hai?
@a Zyada tar objects jaldi mar jaate hain, jo bachte hain wo aksar lambe jeete hain. Isliye heap young (eden + survivors) aur old mein bata hai. Minor GC sirf young gen collect karta hai aur kaam sirf zinda objects ka hai: unhe copy karo, poora eden ek saath khaali. Garbage ko chhuna hi nahi padta, toh 100 MB eden mein 5 MB zinda ho toh sirf 5 MB ka kaam. Old-to-young references card table aur write barrier se track hote hain, toh old gen scan nahi karna padta.
:::

::: card
@q Mark-sweep, mark-compact aur copying collection mein kya farak hai?
@a Teeno pehle roots se zinda objects mark karte hain. Sweep dead objects ki memory free list mein daalta hai: objects move nahi hote par fragmentation hota hai. Compact zinda objects ko ek taraf khiskata hai aur references update karta hai: fragmentation khatam par mehenga. Copying (evacuation) zinda objects ko naye area mein copy karta hai aur purana area poora khaali: kaam sirf live objects ka, par extra space chahiye. Young gen copying use karta hai; G1 aur ZGC regions evacuate karte hain.
:::

::: card
@q Stop-the-world aur concurrent GC mein kya trade-off hai?
@a STW mein saare app threads safepoint pe rukte hain aur GC akela kaam karta hai: simple aur efficient, par pause ke dauran app jawab nahi deti. Concurrent phases app ke saath chalte hain, par app objects badal rahi hoti hai, toh read/write barriers chahiye aur GC threads CPU lete hain. Nateeja: chhote pauses ke badle thoda kam throughput aur zyada CPU/memory. Ye throughput vs latency vs footprint triangle ka hissa hai.
:::

::: card
@q JDK 25 default GC kaise chunta hai?
@a Machine "server-class" ho (2+ CPUs aur lagbhag 2 GB+ memory) toh G1, warna Serial. Maine check kiya: 11 CPU machine pe `-XX:+PrintCommandLineFlags` ne `-XX:+UseG1GC` dikhaya, aur `-XX:ActiveProcessorCount=1` pe `-XX:+UseSerialGC`. Containers mein 1 CPU limit wala pod isliye Serial pe chal sakta hai. Default max heap physical/container memory ka 25% hai (`MaxRAMPercentage`).
:::

::: card
@q G1 kaise kaam karta hai?
@a Heap barabar size ke regions mein bata hai (~2048 regions ka target, 1–32 MB ergonomically), har region eden/survivor/old/humongous. Young collections STW aur parallel hain: eden + survivor regions ke zinda objects evacuate. Old occupancy IHOP (shuru mein 45%, adaptive) cross kare toh concurrent marking; Remark aur Cleanup chhote STW pauses. Phir mixed collections young ke saath sabse zyada garbage wale old regions bhi saaf karte hain (isliye "Garbage-First"). `MaxGCPauseMillis` (default 200 ms) soft goal hai jiske hisaab se G1 young size aur mixed ka kaam chunta hai. Fail hone pe Full GC fallback.
:::

::: card
@q G1 mein humongous objects kya hain aur kyun problem hain?
@a Region ke aadhe ya usse bade objects (1 MB regions pe 513 KB array humongous tha, 511 KB nahi). Ye eden mein nahi, seedhe contiguous regions mein bante hain aur har ek poore regions leta hai; region size se thoda bada object agla region lagbhag poora waste karta hai (4 MB array ne 1 MB regions pe 5 regions liye). Bahut saare humongous allocations concurrent cycles trigger karte hain aur fragmentation laate hain. Fix: bade buffers reuse karo, chunks mein todo, ya region size badhao.
:::

::: card
@q ZGC itne chhote pauses kaise deta hai? JDK 25 mein uska status?
@a ZGC marking ke saath relocation (compaction) bhi concurrent karta hai. References mein colored pointer metadata bits hoti hain, aur har heap reference load pe ek load barrier check karta hai; pointer stale ho toh barrier sahi address laake field theek kar deta hai (self-healing). STW pauses sirf chhote sync points hain (mere log mein 0.002–0.003 ms). JDK 21 mein generational ZGC aaya (JEP 439), 23 mein default (JEP 474), 24 mein non-generational mode hata (JEP 490); JDK 25 pe `-XX:-ZGenerational` sirf warning deta hai. Keemat: headroom chahiye (warna allocation stalls), thoda zyada CPU, compressed oops nahi.
:::

::: card
@q Kaunsa collector kab chunoge?
@a Default G1: zyada tar services ke liye. ZGC: latency-critical APIs, bade heaps, jab G1 ke p99 pauses SLA se bade hon aur headroom ho. Parallel: batch/ETL jahan total throughput important hai aur pauses chalte hain. Serial: 1 CPU, chhota heap, CLI tools. Shenandoah: ZGC jaisi zaroorat, agar tumhari JDK build mein ho (Temurin 25 mein hai, Oracle JDK 21 mein "not supported"). Epsilon: sirf testing/benchmarks. Hamesha GC logs se naap ke decide karo.
:::

::: card
@q Kya `System.gc()` GC force karta hai?
@a Nahi, Javadoc ke mutabik ye sirf suggest karta hai aur kuch guarantee nahi karta. HotSpot by default honour karta hai, aur G1 pe ye Full GC hai (mere demo mein `Pause Full (System.gc())`), jo bade heap pe lamba STW pause hai. `-XX:+DisableExplicitGC` se ye poora ignore hota hai, `-XX:+ExplicitGCInvokesConcurrent` se G1 concurrent cycle chalata hai. Production code mein mat lagao; tests mein bhi correctness is pe depend nahi kar sakti.
:::

::: card
@q `finalize()` ka status kya hai aur `Cleaner` kaise use karte hain?
@a `finalize()` Java 9 mein deprecated, Java 18 (JEP 421) mein for removal; JDK 25 pe `--finalization=disabled` se test kar sakte ho. Primary replacement try-with-resources + `close()` hai. `Cleaner` safety net hai: object phantom reachable hone ke baad cleaner thread action chalata hai. Action ko object ka reference nahi pakadna chahiye (lambda mein `this` capture hua toh action kabhi nahi chalega); static nested class/record mein state rakho aur `close()` mein `cleanable.clean()` bulao. Timing GC pe depend hai.
:::

::: quiz
@q `-XX:+PrintCompilation` ki is line mein `%` ka kya matlab hai? `16   12 %     4       HotLoop::main @ 4 (36 bytes)`
@options
- Method synchronized hai
- Ye OSR compilation hai: loop ko beech mein compiled code pe shift kiya gaya
- Method native hai
- Compilation fail ho gaya
@answer 2
@explain `%` On-Stack Replacement compile batata hai, aur `@ 4` us loop ka bytecode index hai jahan se compiled code mein entry hoti hai. `main` ek hi baar call hota hai, toh uska loop OSR se hi compile ho sakta hai. Native methods ke liye `n` aata hai.
:::

::: quiz
@q Tiered compilation mein C2 (fully optimised) code kaunsa level hai?
@options
- Level 0
- Level 1
- Level 3
- Level 4
@answer 4
@explain Level 0 interpreter, 1–3 C1 ke variants (3 = full profiling), aur 4 C2. Typical raasta 0 → 3 → 4.
:::

::: quiz
@q `EscapeDemo` (10M `Point` records ek loop mein, koi escape nahi) ko `-XX:-DoEscapeAnalysis` ke saath chalane pe warm-up ke baad har round mein kitna allocation dikha?
@options
- ~0 MB, JIT allocation hata deta hai
- ~228 MB, har `Point` heap pe banta hai
- ~7 MB
- Program compile nahi hota
@answer 2
@explain Escape analysis band hai toh scalar replacement nahi hota: 10M × 24 bytes ≈ 228 MB har round. Default mein C2 aane ke baad ~0 MB tha.
:::

::: quiz
@q JDK 25 ko `-XX:ActiveProcessorCount=1` ke saath chalaya (aur koi GC flag nahi). Kaunsa GC chunega?
@options
- G1
- ZGC
- Serial
- Parallel
@answer 3
@explain Default selection "server-class" machine pe G1 deta hai, warna Serial. 1 CPU server-class nahi hai, toh `-XX:+PrintCommandLineFlags` ne `-XX:+UseSerialGC` dikhaya. Containers mein 1 CPU limit pe yahi hota hai.
:::

::: quiz
@q JDK 25 pe `java -XX:+UseZGC -XX:-ZGenerational ...` chalane pe kya hota hai?
@options
- Non-generational (single-generation) ZGC chalta hai
- JVM start hi nahi hota
- Warning aati hai ki option ignore hua, aur generational ZGC chalta hai
- G1 pe fallback hota hai
@answer 3
@explain JDK 24 (JEP 490) ne non-generational mode hata diya. JDK 25 kehta hai "Ignoring option ZGenerational; support was removed in 24.0" aur normal (generational) ZGC chalata hai.
:::

::: quiz
@q G1 mein kaunsa object "humongous" maana jaata hai?
@options
- Jo 1 MB se bada ho
- Jo region size ke aadhe ya usse bada ho
- Jo old generation mein promote ho chuka ho
- Jo 15 GCs survive kar chuka ho
@answer 2
@explain Threshold region size ka aadha hai. 1 MB regions pe 511 KB array normal tha aur 513 KB humongous. Humongous objects seedhe contiguous regions mein bante hain aur poore regions lete hain.
:::

::: quiz
@q G1 ka `-XX:MaxGCPauseMillis` ka default aur nature kya hai?
@options
- 200 ms, soft goal jiske hisaab se G1 young gen aur mixed ka kaam adjust karta hai
- 200 ms, hard guarantee
- 10 ms, hard guarantee
- Koi default nahi, set karna zaroori hai
@answer 1
@explain JDK 25 pe `MaxGCPauseMillis = 200`. Ye target hai: G1 past pauses dekh ke young gen size aur mixed collection mein old regions ki ginti chunta hai. Live data bahut zyada ho ya Full GC ho toh pause isse lamba ho sakta hai.
:::

::: quiz
@q Ek object graph `a ↔ b` (dono ek doosre ko point karte hain) ke saare bahar ke references null kar diye. Kya hoga?
@options
- Dono kabhi collect nahi honge kyunki dono ke paas ek reference hai
- Sirf ek collect hoga
- Dono collect ho sakte hain, kyunki GC roots se reachability dekhta hai
- `StackOverflowError` aayega
@answer 3
@explain Java ka GC tracing hai: jo roots (stack locals, static fields, JNI refs...) se pahuncha na ja sake wo garbage, cycles ke andar ke references count nahi hote. Demo mein G1, ZGC, Serial, Parallel, Shenandoah sab pe cycle collect hua.
:::

::: quiz
@q Ye Cleaner registration kyun kabhi cleanup nahi chalayega?
```java
import java.lang.ref.Cleaner;

public class QClean {
    static final Cleaner CLEANER = Cleaner.create();
    final String id = "conn-1";

    QClean() {
        CLEANER.register(this, () -> System.out.println("closing " + this.id));
    }

    public static void main(String[] args) {
        new QClean();
    }
}
```
@options
- `Cleaner.create()` sirf daemon threads pe kaam karta hai
- Lambda `this` capture karta hai, toh object kabhi phantom reachable nahi hota
- `register` ko constructor mein call nahi kar sakte
- `id` final hai isliye
@answer 2
@explain Cleaner action ko strongly hold karta hai, aur action (`this.id` padhne ki wajah se) object ko. Object kabhi unreachable nahi hota, toh action kabhi nahi chalta. Cleaner ka Javadoc yahi warn karta hai; state ek alag static class/record mein rakho.
:::
