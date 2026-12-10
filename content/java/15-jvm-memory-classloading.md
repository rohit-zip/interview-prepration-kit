# JVM memory & class loading

Production ki teen kahaniyaan socho. Kubernetes pod baar baar `OOMKilled` ho raha hai, jabki dashboard pe heap sirf 60% bhara dikhta hai. Ek purana Tomcat server har teesre redeploy ke baad `OutOfMemoryError: Metaspace` deta hai. Aur DevTools ke saath local run pe log aata hai "class Order cannot be cast to class Order". Teeno ka jawab ek hi naksha hai: JVM memory ko kaise baantti hai, aur classes kaise load hoti hain. [Chapter 1](#/topic/java-01) mein stack vs heap ka basic model dekha tha. Ye chapter uske andar jaata hai: spec ke runtime data areas vs HotSpot ki asliyat, object ka asli size, heap flags aur containers, `StackOverflowError` aur `OutOfMemoryError` ki har kism, class loading ke phases aur class loaders. GC algorithms [chapter 16](#/topic/java-16) mein hain, aur leaks, heap dumps aur reference types [chapter 17](#/topic/java-17) mein.

Is chapter ke saare numbers aur outputs JDK 25 (Temurin 25.0.5.1, HotSpot) pe ek 18 GB, 11-core Apple Silicon Mac pe chala ke liye gaye hain. Tumhari machine pe exact numbers alag honge, par pattern wahi rahega.

## Runtime data areas: spec kya kehta hai, HotSpot kya karta hai

JVM Specification chhe runtime data areas define karti hai. Kuch har thread ke apne hain, kuch saare threads share karte hain:

| Area (spec) | Per-thread ya shared | Kya rehta hai | HotSpot mein kahan | Bhar gaya toh |
|---|---|---|---|---|
| **PC register** | per-thread | Abhi kaunsi bytecode instruction chal rahi hai (native method mein undefined) | Thread state ke andar | Kabhi nahi bharta |
| **JVM stack** | per-thread | Har method call ka ek frame | Thread stack, native memory, size `-Xss` | `StackOverflowError` |
| **Native method stack** | per-thread | JNI / native code ke frames | Java frames wala **wahi** thread stack | `StackOverflowError` |
| **Heap** | shared | Saare objects aur arrays | Generational heap (young + old), G1 mein regions | `OutOfMemoryError: Java heap space` |
| **Method area** | shared | Har class ka metadata: fields, methods, bytecode | **Metaspace** (native memory) | `OutOfMemoryError: Metaspace` |
| **Run-time constant pool** | har class ka ek | Literals aur symbolic references | Metaspace mein class ke saath | (method area ke saath) |

Spec sirf "kya" batati hai, "kaise" nahi: spec ke hisaab se method area "logically heap ka hissa" hai, par HotSpot use heap ke bahar Metaspace mein rakhta hai. Aur HotSpot ke kuch areas spec mein hain hi nahi: **code cache** (JIT ka banaya machine code), GC ke apne data structures, **direct `ByteBuffer`s**, symbol table, aur CDS archive (pehle se parse ki hui JDK classes). Process ki total memory isiliye hamesha heap se kaafi zyada hoti hai.

```mermaid
flowchart TB
    subgraph P["JVM process: OS ko ye poora dikhta hai"]
        subgraph H["Heap, limit -Xmx"]
            Y["Young: Eden + Survivor S0 / S1"]
            O["Old generation"]
        end
        subgraph N["Native memory, heap ke bahar"]
            M["Metaspace + compressed class space"]
            C["Code cache: JIT output"]
            T["Thread stacks: har thread ka -Xss"]
            D["Direct ByteBuffers"]
            G["GC structures, symbols, CDS archive"]
        end
    end
```

Ye areas program ke andar se bhi dikhte hain. `MemoryPoolMXBean` har pool ka naam, type aur usage deta hai:

```java
import java.lang.management.*;

public class MemoryAreas {
    public static void main(String[] args) {
        // run: java -Xmx256m MemoryAreas.java
        long mb = 1024 * 1024;
        for (MemoryPoolMXBean pool : ManagementFactory.getMemoryPoolMXBeans()) {
            MemoryUsage u = pool.getUsage();
            String max = u.getMax() < 0 ? "no limit" : u.getMax() / mb + " MB";   // -1 = undefined
            System.out.printf("%-8s %-32s used=%4d MB  max=%s%n",
                    pool.getType() == MemoryType.HEAP ? "HEAP" : "NON_HEAP", pool.getName(), u.getUsed() / mb, max);
        }
    }
}
```

```text
NON_HEAP CodeHeap 'non-nmethods'          used=   1 MB  max=5 MB
NON_HEAP Metaspace                        used=   9 MB  max=no limit
NON_HEAP CodeHeap 'profiled nmethods'     used=   2 MB  max=117 MB
NON_HEAP Compressed Class Space           used=   1 MB  max=1024 MB
HEAP     G1 Eden Space                    used=  30 MB  max=no limit
HEAP     G1 Old Gen                       used=   1 MB  max=256 MB
HEAP     G1 Survivor Space                used=   0 MB  max=no limit
NON_HEAP CodeHeap 'non-profiled nmethods' used=   0 MB  max=117 MB
```

Teen heap pools aur paanch non-heap: Metaspace (default mein koi limit nahi), compressed class space, aur code cache ke teen segments. Metaspace 9 MB isliye dikha kyunki `java File.java` (source launcher) javac ko **usi JVM** mein chalata hai; compile karke chalao toh ye lagbhag 0 aata hai.

### Heap: young aur old generation

Zyada tar objects jaldi mar jaate hain (request ka DTO, loop ka temp `String`), aur jo bach jaate hain wo aksar lambe jeete hain (cache, connection pool). Is **generational hypothesis** ki wajah se HotSpot heap ko do hisson mein rakhta hai. Naya object **Eden** mein banta hai, thread ke apne **TLAB** (thread-local allocation buffer) mein, jahan allocation bas ek pointer aage badhana hai, bina lock ke. Eden bhara toh **minor GC** zinda objects ko **survivor** space (S0/S1) mein copy karta hai aur unki **age** badhata hai. Kai GCs jhel chuka object (default `MaxTenuringThreshold = 15`) **old generation** mein promote hota hai. GC ki poori kahani [chapter 16](#/topic/java-16) mein hai; yahan bas memory ka naksha.

Serial aur Parallel GC mein ye hisse contiguous hain. `-Xmx256m` ke saath Serial GC ke pools Eden 68 MB, do Survivor 8 MB ke, aur Tenured (old) 170 MB aaye, yaani defaults `NewRatio=2` (old:young = 2:1) aur `SurvivorRatio=8` (eden:ek survivor = 8:1). **G1** (server machines pe default) heap ko barabar size ke **regions** mein baant deta hai, aur har region eden, survivor, old ya **humongous** (region ke aadhe se bade objects) ka role leta hai. Generations wahan logical hain, contiguous nahi. Region size heap ke hisaab se chuna jaata hai: `-Xmx256m` pe 1 MB, aur is machine ke default 4.5 GB heap pe 4 MB.

### Thread stack aur frames

Har method call pe thread ke stack pe ek **frame** push hota hai, aur return pe pop. JVM spec ke hisaab se har frame mein teen cheezein hain: **local variable array** (parameters aur locals; instance method mein slot 0 `this` hai), **operand stack** (JVM ek stack machine hai: instructions operands stack pe push/pop karti hain), aur current class ke **run-time constant pool ka reference** (method calls aur fields resolve karne ke liye). Kitne local slots aur operand stack kitna gehra, ye `javac` compile time pe hi tay kar deta hai:

```java
public class Frame {
    static int area(int w, int h) {
        int a = w * h;
        return a + 1;
    }

    int scaled(int factor) {
        return factor * 2;
    }

    public static void main(String[] args) {
        System.out.println(area(3, 4));
    }
}
```

`javac Frame.java && javap -c -v Frame` ka hissa:

```text
  static int area(int, int);
    Code:
      stack=2, locals=3, args_size=2
         0: iload_0        // push w
         1: iload_1        // push h
         2: imul           // pop both, push w*h
         3: istore_2       // pop into slot 2 (a)
         4: iload_2
         5: iconst_1
         6: iadd
         7: ireturn
  int scaled(int);
    Code:
      stack=2, locals=2, args_size=2
         0: iload_1        // slot 0 is `this`, so factor is slot 1
         1: iconst_2
         2: imul
         3: ireturn
```

(Comments maine jode hain.) `locals=3` matlab teen slots, `stack=2` matlab operand stack kabhi do se zyada gehra nahi hoga. Frame ka asli byte size JVM pe depend karta hai: interpreted frames bade, JIT-compiled chhote. Isliye recursion ki max depth fixed nahi hoti (StackOverflowError section dekho).

Do aur per-thread cheezein: **PC register** current instruction ka address rakhta hai (thread switch ke baad yahin se resume). **Native method stack** spec mein alag hai, par HotSpot Java aur native frames ek hi thread stack pe rakhta hai.

::: tip
Virtual threads ([mt-13](#/topic/mt-13)) ka stack park hone pe **heap** pe `StackChunk` objects mein copy hota hai: 10,000 parked virtual threads ke histogram mein exactly 10,000 `jdk.internal.vm.StackChunk` mile, ~1.9 KB average. Platform thread ko poora native stack reserve karna padta hai, isiliye virtual threads lakhon mein chal jaate hain.
:::

### Method area → Metaspace: PermGen ki kahani

Interview ka favourite sawaal: "PermGen aur Metaspace mein kya farak hai?"

| Version | Class metadata | Interned strings | Static field values |
|---|---|---|---|
| Java 6 tak | **PermGen** (heap ke paas ek fixed-size area, `-XX:MaxPermSize`) | PermGen | PermGen |
| Java 7 | PermGen | **heap** | **heap** (class ke `java.lang.Class` object ke saath) |
| Java 8+ | **Metaspace** (native memory). PermGen hata (JEP 122) | heap | heap |

PermGen kyun hata? Uska size startup pe fix hota tha aur sahi value guess karna mushkil tha; bahut classes (app servers, Groovy, proxies) ya baar baar redeploy pe `OutOfMemoryError: PermGen space` aam tha. Metaspace native memory se maangta hai aur default mein **unlimited** hai. Metadata class loader ke hisaab se chunks mein allocate hota hai, aur loader collect hone pe uski saari classes ka metadata ek saath free hota hai.

Metaspace ke do hisse hain: class ke main structures (`Klass`) **compressed class space** mein (default 1 GB sirf reserve, commit utna jitna use), aur baaki metadata (bytecode, constant pool, annotations) non-class Metaspace mein. Isiliye OOM message `Metaspace` ya `Compressed class space` dono ho sakta hai. Confusing flag: `-XX:MetaspaceSize` (~21 MB) **initial size nahi** hai, wo threshold hai jahan pehli baar Metaspace ki wajah se GC trigger hota hai.

::: warn
Static fields aur string pool **Metaspace mein nahi** hain. Interview mein "static variables Metaspace mein rehte hain" bolna aadha galat hai: class ka metadata Metaspace mein, static fields ki values heap pe `Class` object ke saath ([chapter 1](#/topic/java-01)). String pool bhi Java 7 se heap pe hai ([chapter 2](#/topic/java-02)).
:::

### Code cache

JIT compiler hot methods ko jo native machine code banata hai, wo **code cache** mein jaata hai (native memory, is machine pe `ReservedCodeCacheSize` 240 MB). Upar ke output ke teen `CodeHeap` pools isi ke segments hain. Ye bhar jaaye toh `OutOfMemoryError` nahi aata: JVM warning deta hai aur naye methods compile karna band kar deta hai, toh app chalti rehti hai par slow ho jaati hai. Segments aur warning ka real output [chapter 16](#/topic/java-16) mein hai.

## Object layout: ek object kitne bytes ka hai?

HotSpot mein har object ke shuru mein ek **header** hota hai:

- **Mark word** (64-bit pe 8 bytes): identity `hashCode`, GC **age** (4 bits, isiliye tenuring threshold max 15) aur lock state ke bits.
- **Klass pointer**: object ki class ke metadata (Metaspace) ka pointer. **Compressed class pointers** (default on) ke saath 4 bytes.
- Arrays mein ek extra 4-byte **length** field.

Header ke baad fields aate hain (JVM size ke hisaab se unka order khud chunta hai taaki gaps kam hon), aur poora object **8-byte alignment** pe round up hota hai (`ObjectAlignmentInBytes = 8`), bachi jagah padding hai.

**Compressed oops**: 64-bit JVM pe reference normally 8 bytes ka hota. Heap 32 GB se chhota ho toh HotSpot use 32-bit offset mein rakhta hai: objects 8-byte aligned hain, toh offset × 8 se 2³² × 8 = 32 GB tak address ho jaata hai, aur har reference field / `Object[]` slot 4 bytes ka. `-Xmx31g` pe `UseCompressedOops = true` aaya, aur `-Xmx32g` pe `false`. Yahi "32 GB cliff" hai: 32 GB heap mein 31 GB wale heap se kam objects aa sakte hain, kyunki har reference double ho gaya.

**Compact object headers**: JDK 24 mein JEP 450 se experimental feature aaya, aur JDK 25 mein JEP 519 ne ise product feature bana diya. Isme klass pointer mark word ke andar sikod diya jaata hai aur header **8 bytes** ka ho jaata hai. JDK 25 mein ye abhi bhi **default off** hai (`UseCompactObjectHeaders = false`), `-XX:+UseCompactObjectHeaders` se on hota hai. (JDK 25 mein `-XX:-UseCompressedClassPointers` chalao toh deprecation warning aata hai.)

Ye numbers maine maap ke nikaale: har type ke 1 lakh objects bana ke `jcmd <pid> GC.class_histogram` chalaya aur bytes ko instances se divide kiya.

| Object | Default (compressed oops + class pointers) | `-XX:+UseCompactObjectHeaders` | `-Xmx40g` (compressed oops off) |
|---|---|---|---|
| `new Object()` | 16 (12 header + 4 padding) | **8** | 16 |
| `class OneInt { int a; }` | 16 (int header ke gap mein fit) | 16 | 16 |
| `java.lang.Long`, `class OneLong { long a; }` | 24 | 16 | 24 |
| `Mixed` (ek-ek `boolean`, `int`, `long`, `Object` field) | 32 | 32 | 40 (reference 8 bytes ka) |
| `new char[0]` | 16 | 16 | 16 |
| `new double[10]` | 96 | 96 | 96 |

200,000 entries wale `HashMap<Integer, String>` ke histogram mein `HashMap$Node` 32 bytes, `String` 24 bytes (andar ka `byte[]` alag) aur `Integer` 16 bytes nikla: ek chhoti si map entry ~100 bytes. Isi tarah 10 lakh numbers `List<Long>` mein ~28 MB lete hain, `long[]` mein 8 MB. Ye layout HotSpot ki implementation detail hai, spec ki guarantee nahi; kisi class ka exact layout dekhna ho toh OpenJDK ka JOL (Java Object Layout) tool hai.

### Escape analysis aur scalar replacement

"Kya Java objects stack pe allocate karta hai?" HotSpot ka C2 JIT **escape analysis** karta hai: koi object method se bahar "escape" nahi karta (kisi field mein store nahi hua, return nahi hua, kisi aise method ko pass nahi hua jo inline na ho), toh C2 object banata hi nahi. Uske fields alag local values (registers ya stack slots) ban jaate hain. Ise **scalar replacement** kehte hain: HotSpot poore object ko stack pe nahi rakhta, object gayab hi ho jaata hai, aur us pe `synchronized` ho toh wo lock bhi hat jaata hai. Ek loop mein 1 crore non-escaping `Point(int, int)` records banane wale demo mein warm-up ke baad har round ka allocation **0 bytes** tha, aur `-XX:-DoEscapeAnalysis` ke saath **240,000,000 bytes** (1 crore × 24 bytes: 12-byte header + do `int` + padding). Ye sirf hot, C2-compiled code pe lagta hai aur inlining pe depend karta hai, toh design iske bharose mat karo. Poora demo [chapter 16](#/topic/java-16) mein hai.

## Heap sizing flags aur effective values

| Flag | Internal naam | Kya set karta hai | Default |
|---|---|---|---|
| `-Xms` | `InitialHeapSize` | Shuru ka committed heap | RAM ka 1/64 (`InitialRAMPercentage = 1.5625`) |
| `-Xmx` | `MaxHeapSize` | Heap ki upper limit | RAM ka 25% (`MaxRAMPercentage = 25`) |
| `-Xss` | `ThreadStackSize` (KB mein) | Har platform thread ka stack | Platform pe depend: Linux x64 pe 1 MB, is Mac (aarch64) pe 2048 KB |
| `-XX:MaxMetaspaceSize` | | Metaspace ki limit | Unlimited |
| `-XX:MaxRAMPercentage` | | `-Xmx` na diya ho toh heap = RAM ka itna % | 25 |
| `-XX:MaxDirectMemorySize` | | Direct `ByteBuffer`s ki limit | Na diya ho toh max heap jitni (JDK source: `Runtime.getRuntime().maxMemory()`) |
| `-XX:ReservedCodeCacheSize` | | Code cache | 240 MB yahan |

Andaaza mat lagao, JVM se poochho. `-XX:+PrintFlagsFinal` har flag ki final value aur uska source (`default`, `ergonomic` = JVM ne khud chuni, `command line`) dikhata hai:

```bash
java -XX:+PrintFlagsFinal -version | grep -E " (MaxHeapSize|InitialHeapSize|ThreadStackSize|MaxMetaspaceSize|MaxRAMPercentage) "
```

```text
   size_t InitialHeapSize                          = 301989888                                 {product} {ergonomic}
   size_t MaxHeapSize                              = 4831838208                                {product} {ergonomic}
   size_t MaxMetaspaceSize                         = 18446744073709551615                      {product} {default}
   double MaxRAMPercentage                         = 25.000000                                 {product} {default}
     intx ThreadStackSize                          = 2048                                   {pd product} {default}
```

18 GB RAM ka 25% = 4.5 GB max heap, aur 1/64 = 288 MB initial. Flags dene pe source `command line` ho jaata hai:

```bash
java -Xms256m -Xmx1g -Xss512k -XX:MaxMetaspaceSize=256m -XX:+PrintFlagsFinal -version | grep -E " (MaxHeapSize|InitialHeapSize|ThreadStackSize|MaxMetaspaceSize) "
```

```text
   size_t InitialHeapSize                          = 268435456                                 {product} {command line}
   size_t MaxHeapSize                              = 1073741824                                {product} {command line}
   size_t MaxMetaspaceSize                         = 268435456                                 {product} {command line}
     intx ThreadStackSize                          = 512                                    {pd product} {command line}
```

Chalte process ke liye `jcmd <pid> VM.flags`, aur ek line mein `java -XshowSettings:vm -version` (yahan `Max. Heap Size (Estimated): 4.50G`). `-Xmx` aur `MaxRAMPercentage` dono do toh `-Xmx` jeet-ta hai (`-Xmx512m -XX:MaxRAMPercentage=75` pe 512 MB hi aaya). Servers pe aksar `-Xms` = `-Xmx` rakhte hain, taaki heap runtime pe grow/shrink na kare aur memory ki kami startup pe hi pakdi jaaye.

### Containers: heap poori memory nahi hai

Linux pe JVM container-aware hai (`-XX:+UseContainerSupport`, JDK 10 se default on, 8u191 mein backport): "physical RAM" ki jagah cgroup ki memory limit aur CPU quota padhta hai. Iska matlab defaults **container limit** pe lagte hain. Mac pe cgroups nahi hote, toh maine `-XX:MaxRAM` se "machine ki RAM" simulate kiya: 1 GB pe max heap 256 MB (25%), `-XX:MaxRAMPercentage=75` ke saath 768 MB, aur bahut chhoti memory (200 MB) pe 104 MB, kyunki wahan JVM `MinRAMPercentage = 50` lagata hai. Yaani 1 GB ke pod mein default heap sirf 256 MB, isliye teams `-XX:MaxRAMPercentage` badhati hain. Par 100% kabhi nahi: ek chhote program pe Native Memory Tracking chalaya toh heap committed 67 MB tha, par poore process ka **148 MB** (GC structures ~52 MB, CDS archive ~14 MB, code cache ~8 MB, stacks, Metaspace). Real Spring app mein 200 Tomcat threads, Netty buffers aur hazaaron classes ka Metaspace bhi judta hai.

Container limit cross hui toh kernel ka OOM killer `SIGKILL` bhejta hai: exit code **137**, pod `OOMKilled`, na Java exception, na heap dump. Java ka `OutOfMemoryError` sirf tab aata hai jab **JVM ki apni** limit (heap, Metaspace, direct memory) toot-ti hai. Dono ka debugging bilkul alag hai.

::: interview
"Container mein JVM memory kaise configure karoge?" Achha jawab: "`-Xmx` hardcode karne ki jagah `-XX:MaxRAMPercentage` (typically 60-75%) do, taaki pod limit badle toh heap bhi badle. Baaki 25-40% non-heap ke liye chhodo: Metaspace, thread stacks, code cache, direct buffers, GC overhead. `-XX:MaxMetaspaceSize` aur thread pool limits lagao taaki native memory bounded rahe. `-XX:+HeapDumpOnOutOfMemoryError` aur `-XX:+ExitOnOutOfMemoryError` do, taaki OOM pe dump mile aur pod restart ho jaaye. Pod `OOMKilled` (137) ho raha ho aur heap theek dikhe toh `-XX:NativeMemoryTracking=summary` se native memory dekho." CPU limit ka GC choice pe asar [chapter 16](#/topic/java-16) mein hai.
:::

## `Runtime.getRuntime()`: andar se memory numbers

```java
import java.util.*;

public class RuntimeMemory {
    static final long MB = 1024 * 1024;

    static void print(String label) {
        Runtime rt = Runtime.getRuntime();
        long max = rt.maxMemory();      // the most the heap may ever grow to (about -Xmx)
        long total = rt.totalMemory();  // heap currently committed (reserved from the OS)
        long free = rt.freeMemory();    // unused part of the committed heap
        System.out.printf("%-14s max=%5d MB  total=%4d MB  free=%4d MB  used=%4d MB%n",
                label, max / MB, total / MB, free / MB, (total - free) / MB);
    }

    public static void main(String[] args) {
        // run: java -Xms32m -Xmx256m RuntimeMemory.java
        System.out.println("cpus=" + Runtime.getRuntime().availableProcessors());
        print("start");
        List<byte[]> hold = new ArrayList<>();
        for (int i = 0; i < 100_000; i++) hold.add(new byte[1000]);    // keep ~100 MB reachable
        print("after 100 MB");
        hold = null;                                                    // drop the only reference
        System.gc();                                                    // a hint; G1 usually honours it
        print("after gc");
    }
}
```

Sample output:

```text
cpus=11
start          max=  256 MB  total=  34 MB  free=  26 MB  used=   7 MB
after 100 MB   max=  256 MB  total= 119 MB  free=  11 MB  used= 107 MB
after gc       max=  256 MB  total=  32 MB  free=  28 MB  used=   3 MB
```

`maxMemory()` wo limit jahan tak heap ja sakta hai; `totalMemory()` abhi OS se liya hua (committed) heap, jo `-Xms` se shuru hoke zaroorat pe badhta hai; `freeMemory()` us committed hisse ka khaali part. "Used" khud nikaalo: `total - free`. GC ke baad G1 ne committed heap wapas chhota kar diya (119 → 32 MB). `availableProcessors()` container ki CPU limit respect karta hai. Ye sab sirf heap ke numbers hain; Metaspace, stacks aur direct buffers ke liye `MemoryPoolMXBean` ya NMT chahiye.

## `StackOverflowError` vs `OutOfMemoryError`

Dono `VirtualMachineError` hain ([chapter 5](#/topic/java-05)), par wajah alag hai: `StackOverflowError` ek **thread** ka stack khatam hone pe, `OutOfMemoryError` JVM ki kisi **shared** memory area ki limit pe.

### StackOverflowError: depth fixed nahi hai

```java
public class StackDepth {
    static int depth;

    static void dive() {
        depth++;
        dive();                               // no base case: each call pushes one more frame
    }

    static void measure(String label, long stackBytes) throws InterruptedException {
        Thread t = new Thread(null, () -> {
            depth = 0;
            try {
                dive();
            } catch (StackOverflowError e) {  // the stack has already unwound when we get here
                System.out.println(label + ": StackOverflowError at depth " + depth);
            }
        }, label, stackBytes);                // stackSize is a hint, HotSpot honours it
        t.start();
        t.join();
    }

    public static void main(String[] args) throws InterruptedException {
        measure("256 KB stack", 256 * 1024);
        measure("4 MB stack", 4 * 1024 * 1024);
    }
}
```

```text
256 KB stack: StackOverflowError at depth 1473
4 MB stack: StackOverflowError at depth 101842
```

Stack 16 guna bada, par depth ~70 guna. 256 KB wala thread interpreter mein hi overflow ho gaya (bade frames); 4 MB wale mein beech mein JIT ne `dive()` compile kar diya (chhote frames). `-Xint` (sirf interpreter) ke saath 4 MB pe depth sirf 42433 aayi. Toh "kitni recursion chalegi" ka fixed jawab nahi hai. Real fix recursion ko iterative banana hai (explicit `Deque`). Kisi ek gehre kaam ko bada stack chahiye toh `-Xss` (jo **har** platform thread pe lagta hai) ki jagah `Thread` constructor ka `stackSize` do, jaise upar.

### OutOfMemoryError ki kisme

`OutOfMemoryError` ka message batata hai ki kaunsi limit tooti. Pehle message padho, phir debug karo:

| Message | Kaunsi limit | Typical wajah | Pehla kadam |
|---|---|---|---|
| `Java heap space` | `-Xmx` | Leak (badhta static cache), heap chhota, ek request mein bahut bada data load | `-XX:+HeapDumpOnOutOfMemoryError`, histogram ([chapter 17](#/topic/java-17)) |
| `GC overhead limit exceeded` | heap (JDK 25 mein sirf Parallel GC) | ~98% time GC mein aur har baar 2% se kam memory free (`GCTimeLimit=98`, `GCHeapFreeLimit=2`) | Same as heap space |
| `Requested array size exceeds VM limit` | VM ki array limit | `Integer.MAX_VALUE` ke paas ka array, aksar size calculation ka bug | Code fix |
| `Metaspace` / `Compressed class space` | `MaxMetaspaceSize` / class space | Bahut classes, runtime pe generated classes, **class loader leak** | `jcmd VM.metaspace`, `-Xlog:class+load` |
| `Cannot reserve ... bytes of direct buffer memory` | `MaxDirectMemorySize` | NIO / Netty direct buffers release nahi hue | NMT, buffer pools |
| `unable to create native thread` | OS | Thread count limit (ulimit, container pids limit) ya stack ke liye native memory nahi | Thread dump, pools bounded karo |

Inme se chaar ek program mein reproduce ho jaate hain. Small limits ke saath chalao; bina flags ke chalao toh har section bas hint print karta hai, kyunki loops bounded hain:

```java
import java.lang.reflect.Proxy;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.*;
import java.util.*;

public class OomKinds {
    // run: java -Xmx64m -XX:MaxDirectMemorySize=16m -XX:MaxMetaspaceSize=32m OomKinds.java
    static final int MB = 1024 * 1024;

    public static void main(String[] args) {
        try {                                              // 1. a single array beyond the VM's array limit
            int[] huge = new int[Integer.MAX_VALUE];
            System.out.println(huge.length);
        } catch (OutOfMemoryError e) {
            System.out.println("1. " + e.getMessage());
        }

        List<byte[]> heap = new ArrayList<>();             // 2. keep everything reachable
        try {
            for (int i = 0; i < 8192; i++) heap.add(new byte[64 * 1024]);   // 64 KB chunks, up to 512 MB
            System.out.println("2. no OOM: run with -Xmx64m");
        } catch (OutOfMemoryError e) {
            int held = heap.size();
            heap = null;                                   // free the memory before printing
            System.out.println("2. " + e.getMessage() + " after " + held / 16 + " MB");
        }

        List<ByteBuffer> direct = new ArrayList<>();       // 3. off-heap NIO buffers
        try {
            for (int i = 0; i < 512; i++) direct.add(ByteBuffer.allocateDirect(MB));
            System.out.println("3. no OOM: run with -XX:MaxDirectMemorySize=16m");
        } catch (OutOfMemoryError e) {
            int held = direct.size();
            direct = null;
            System.out.println("3. " + e.getMessage().lines().findFirst().orElse("") + " after " + held + " buffers");
        }

        List<Object> classes = new ArrayList<>();          // 4. every new loader defines a new proxy class
        try {
            for (int i = 0; i < 20_000; i++) {
                ClassLoader loader = new URLClassLoader(new URL[0], OomKinds.class.getClassLoader());
                classes.add(Proxy.newProxyInstance(loader, new Class<?>[] {Runnable.class}, (p, m, a) -> null));
            }
            System.out.println("4. no OOM: run with -XX:MaxMetaspaceSize=32m");
        } catch (OutOfMemoryError e) {
            int held = classes.size();
            classes = null;
            System.out.println("4. " + e.getMessage() + " after " + held + " classes");
        }
    }
}
```

Sample output (flags ke saath):

```text
1. Requested array size exceeds VM limit
2. Java heap space after 56 MB
3. Cannot reserve 1048576 bytes of direct buffer memory (allocated: 16777216, limit: 16777216) after 16 buffers
4. Metaspace after 3616 classes
```

Section 4 class loader leak ka mini model hai: list ne saare loaders zinda rakhe, toh unki classes kabhi unload nahi hui. App server pe har redeploy ek naya loader hai; purana kisi reference (ThreadLocal, static registry, JDBC driver) se atka toh yahi hota hai ([mt-12](#/topic/mt-12)). `GC overhead limit exceeded` reliably reproduce nahi hua: "heap lagbhag bhara + bahut kachra" wala program `-XX:+UseParallelGC -Xmx32m` pe ek run mein ~5 second GC mein phans ke ye message de gaya, baaki runs mein turant `Java heap space`; G1 pe hamesha `Java heap space`.

::: tip
Production ke liye do flags: `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps` (OOM ke waqt heap ki photo, leak dhoondhne ke liye) aur `-XX:+ExitOnOutOfMemoryError`. OOM ke baad app aadhe-adhoore state mein hoti hai (kuch threads mar chuke, kuch kaam beech mein chhoota), toh process ko turant marne do taaki Kubernetes fresh pod laaye. OOM pakad ke "recover" karne ki koshish mat karo ([chapter 5](#/topic/java-05)).
:::

## Class loading: loading → linking → initialization

Class tab tak memory mein nahi aati jab tak use zaroorat na pade (**lazy loading**). Har class teen phases se guzarti hai:

```mermaid
flowchart LR
    L[Loading] --> V[Verification]
    subgraph Linking
        V --> P[Preparation] --> R[Resolution]
    end
    R --> I["Initialization: static init chalta hai"]
    I --> U[Using] --> X[Unloading]
```

1. **Loading**: class loader class ke bytes dhoondhta hai (jar, directory, network, ya runtime pe generate kiye hue), unhe parse karta hai, Metaspace mein metadata aur heap pe `java.lang.Class` object banata hai.
2. **Linking**:
   - **Verification**: bytecode safe hai ya nahi: types sahi hain, operand stack overflow/underflow nahi, koi jump method ke bahar nahi. Ye JVM ki security ki neev hai. (`-Xverify:none` JDK 13 se deprecated hai; JDK 25 pe deprecation warning aata hai.)
   - **Preparation**: static fields ke liye jagah banti hai aur unhe **default values** milti hain (`0`, `false`, `null`). Koi Java code nahi chalta.
   - **Resolution**: constant pool ke symbolic references (jaise `Helper` class ya `Helper.PREFIX` field ka naam) asli references mein badalte hain. HotSpot ye lazily karta hai, jab instruction pehli baar chalti hai. Isiliye missing class ka error aksar class load hone pe nahi, us line ke **pehli baar chalne** pe aata hai.
3. **Initialization**: class ka static initializer (javac ka banaya `<clinit>` method) chalta hai: static field initializers aur `static {}` blocks, **textual order** mein. Superclass pehle initialize hoti hai. JVM guarantee deta hai ki ye **exactly ek baar** aur thread-safe hoga: doosre threads tab tak wait karte hain. Isi guarantee pe lazy holder singleton idiom tika hai ([lld-05](#/topic/lld-05)). Initializer fail hua toh pehli baar `ExceptionInInitializerError`, aur uske baad har access pe `NoClassDefFoundError: Could not initialize class ...` ([chapter 5](#/topic/java-05) mein poora demo).

### Class kab initialize hoti hai?

JLS ke hisaab se class **pehle "active use"** pe initialize hoti hai: `new`, static method call, kisi static field ko padhna/likhna (jo constant variable na ho), reflection (`Class.forName(name)`), subclass ka initialization, ya program ki main class. Aur ye cheezein initialization **trigger nahi** karti:

```java
public class InitDemo {
    static class Parent {
        static int parentField = 1;
        static { System.out.println("  [init] Parent"); }
    }

    static class Child extends Parent {
        static int childField = 2;
        static { System.out.println("  [init] Child"); }
    }

    static class Config {
        static final String NAME = "orders";             // constant variable: inlined by javac
        static { System.out.println("  [init] Config"); }
        static void touch() {}
    }

    static class Lazy {
        static { System.out.println("  [init] Lazy"); }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("1. Child.class");
        Class<?> c = Child.class;                         // class literal: loads, does not initialize

        System.out.println("2. new Child[3]");
        Child[] arr = new Child[3];                       // array of Child: no initialization

        System.out.println("3. Child.parentField");
        int v = Child.parentField;                        // field is declared in Parent: only Parent initializes

        System.out.println("4. Config.NAME = " + Config.NAME);   // compile-time constant: no initialization

        System.out.println("5. loadClass / forName(..., false, ...)");
        ClassLoader loader = InitDemo.class.getClassLoader();
        Class<?> lazy = loader.loadClass("InitDemo$Lazy");          // loaded, not initialized
        Class.forName("InitDemo$Lazy", false, loader);              // same: initialize = false

        System.out.println("6. Class.forName(name)");
        Class.forName("InitDemo$Lazy");                   // one-arg forName initializes

        System.out.println("7. Config.touch()");
        Config.touch();                                   // static method call: first active use

        System.out.println("8. new Child()");
        new Child();                                      // Parent is done already, so only Child runs
        System.out.println(c.getSimpleName() + " " + arr.length + " " + v + " " + lazy.getSimpleName());
    }
}
```

Loading aur initialization alag events hain, isliye ise compile karke `-Xlog:class+load` ke saath chalaya (`java -Xlog:class+load -cp out InitDemo`, JDK ki apni classes wali lines hata di aur paths chhote kiye):

```text
[0.014s][info][class,load] InitDemo source: file:/.../out/
1. Child.class
[0.014s][info][class,load] InitDemo$Parent source: file:/.../out/
[0.015s][info][class,load] InitDemo$Child source: file:/.../out/
2. new Child[3]
3. Child.parentField
  [init] Parent
4. Config.NAME = orders
5. loadClass / forName(..., false, ...)
[0.015s][info][class,load] InitDemo$Lazy source: file:/.../out/
6. Class.forName(name)
  [init] Lazy
7. Config.touch()
[0.015s][info][class,load] InitDemo$Config source: file:/.../out/
  [init] Config
8. new Child()
  [init] Child
Child 3 1 Lazy
```

`Child.class` ne `Parent` aur `Child` dono **load** kiye, par initialize ek bhi nahi. `Child.parentField` ne sirf `Parent` initialize kiya, kyunki field wahan declare hai. `Lazy` step 5 pe load hui par initialize step 6 pe. Aur `Config` step 4 pe **load bhi nahi hui**: javac ne `"orders"` seedha `main` mein copy kar diya tha, toh bytecode mein `Config` ka reference bacha hi nahi ([chapter 1](#/topic/java-01) ka Trap 5 yahi tha).

Static initializer textual order mein chalta hai, aur preparation ki default values tab tak dikhti hain jab tak initializer us field tak na pahunche. Ye Trap 1 ka base hai. Parent/child aur static/instance blocks ka poora order [chapter 1](#/topic/java-01) mein hai.

## Class loaders

### Teen built-in loaders

| Loader | Kya load karta hai | Java mein kaise dikhta hai |
|---|---|---|
| **Bootstrap** | `java.base` aur kuch core modules (`java.logging`, `java.desktop`, `java.management` ...). JVM ke andar native code | `getClassLoader()` `null` deta hai |
| **Platform** (JDK 9+, purane Extension loader ki jagah) | Baaki kuch Java SE / JDK modules: `java.sql`, `java.net.http`, `java.compiler` ... | `ClassLoaders$PlatformClassLoader`, naam `platform` |
| **Application / system** | Classpath aur module path: tumhara code aur libraries (aur kuch JDK tool modules jaise `jdk.compiler`) | `ClassLoaders$AppClassLoader`, naam `app` |

(Kaunsa module kis loader ke paas hai, ye `ModuleLayer.boot().findModule(...)` se check kiya.)

```java
import java.sql.Connection;

public class Loaders {
    public static void main(String[] args) {
        System.out.println("String     -> " + String.class.getClassLoader());       // bootstrap shows up as null
        System.out.println("Connection -> " + Connection.class.getClassLoader());   // java.sql module: platform loader
        System.out.println("Loaders    -> " + Loaders.class.getClassLoader());      // your code

        ClassLoader cl = Loaders.class.getClassLoader();
        while (cl != null) {                                                      // walk up the parent chain
            System.out.println("  " + cl.getName() + " : " + cl.getClass().getName());
            cl = cl.getParent();
        }
        System.out.println("  bootstrap (null)");
        System.out.println("system loader = " + ClassLoader.getSystemClassLoader().getName());
    }
}
```

Compile karke chalane pe (hash codes har run pe alag):

```text
String     -> null
Connection -> jdk.internal.loader.ClassLoaders$PlatformClassLoader@58644d46
Loaders    -> jdk.internal.loader.ClassLoaders$AppClassLoader@7a8c5397
  app : jdk.internal.loader.ClassLoaders$AppClassLoader
  platform : jdk.internal.loader.ClassLoaders$PlatformClassLoader
  bootstrap (null)
system loader = app
```

`java Loaders.java` se chalao toh `Loaders` ka loader `com.sun.tools.javac.launcher.MemoryClassLoader` aata hai, jiska parent `app` hai. Source launcher ne memory mein compile ki hui classes ke liye apna **custom class loader** bana liya. Custom loaders tumhare aas-paas har jagah hain.

### Parent delegation model

Kisi loader se class maango toh wo pehle **parent** se poochta hai, aur parent na de paaye tabhi khud dhoondhta hai. JDK 25 ke `ClassLoader.loadClass` ka core (perf counters hata ke):

```java nocheck
protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
    synchronized (getClassLoadingLock(name)) {
        Class<?> c = findLoadedClass(name);              // 1. already loaded by me?
        if (c == null) {
            try {
                if (parent != null) {
                    c = parent.loadClass(name, false);   // 2. ask the parent first
                } else {
                    c = findBootstrapClassOrNull(name);  //    (or the bootstrap loader)
                }
            } catch (ClassNotFoundException e) {
                // parent could not find it
            }
            if (c == null) {
                c = findClass(name);                     // 3. only now look in my own places
            }
        }
        if (resolve) resolveClass(c);
        return c;
    }
}
```

Ye design kyun?

- **Security**: classpath pe apna `java.lang.String` rakh do, tab bhi app loader pehle parent se poochega aur asli `String` milega. Upar se, koi custom loader `java.*` package mein class define hi nahi kar sakta: maine `defineClass("java.lang.Backdoor", ...)` try kiya toh `java.lang.SecurityException: Prohibited package name: java.lang` mila (check `ClassLoader.preDefineClass` mein hai).
- **Uniqueness**: poori JVM mein ek hi `String` class. Har loader apna `String` load karta toh ek loader ka `String` doosre loader ke code ko pass hi nahi ho paata.
- **Caching**: `findLoadedClass` ki wajah se ek loader ek naam ki class ek hi baar load karta hai.

Delegation sirf **upar** jaati hai: parent apne child ki classes nahi dekh sakta. Toh parent loader mein baitha framework tumhari app ki class kaise load kare? **Thread context class loader** (TCCL) se: `Thread.currentThread().getContextClassLoader()`. `ServiceLoader.load(service)` bhi Javadoc ke mutabik isi TCCL ko use karta hai.

::: note
JDK 9 ke baad built-in loaders "strictly parent-first" nahi rahe, **module-aware** ho gaye. `BuiltinClassLoader.loadClassOrNull` pehle dekhta hai ki class ka package kis named module mein hai: module kisi aur built-in loader ka hai toh **seedha usi** ko delegate karta hai, aur package kisi module ka nahi (classpath wali class) toh parent phir classpath. Interview mein "parent delegation" bolna sahi hai, bas ye nuance yaad rakho.
:::

### Custom class loaders: kab aur kaise

Rule: `loadClass` override mat karo, **`findClass` override karo**. `loadClass` delegation sambhalta hai; tum sirf batao ki tumhari classes ke bytes kahan se aayenge, aur `defineClass` se unhe class banao. Real duniya mein custom loaders yahan hain:

- **App servers** (Tomcat): har web app ka apna loader. Do apps ek hi library ke alag versions use kar sakti hain, aur undeploy pe loader phenk do toh saari classes unload. Tomcat ka webapp loader apni `WEB-INF/classes` aur `WEB-INF/lib` pehle dekhta hai (**child-first**, Servlet spec ki recommendation), par `java.*` jaisi core classes hamesha parent se.
- **Plugin systems**: IDE plugins, Jenkins plugins. Har plugin alag loader mein, taaki isolation rahe aur plugin unload ho sake.
- **Spring Boot DevTools**: Spring docs ke mutabik do classloaders: na badalne wali classes (third-party jars) **base** loader mein, tumhara code **restart** loader mein. Restart pe sirf restart loader phenk ke naya banta hai, isliye ye cold start se kaafi tez hai.
- **Spring Boot fat jar**: `java -jar app.jar` ka asli `Main-Class` Spring ka launcher hai (Boot 3.2+ mein `org.springframework.boot.loader.launch.JarLauncher`; tumhari class manifest ka `Start-Class` hai). Launcher ek class loader banata hai jo `BOOT-INF/classes` aur `BOOT-INF/lib/*.jar` (jar ke andar jar) se padhta hai, phir tumhara `main()` call karta hai. Boot 2.x mein us loader ka naam `LaunchedURLClassLoader` tha; 3.2 mein ye code rewrite hua.
- **Runtime-generated classes**: JDK dynamic proxies, Spring/Hibernate proxies, aur lambdas (Java 15 se **hidden classes**, jo `Class.forName` se nahi milti aur alag se unload ho sakti hain).

```mermaid
flowchart BT
    A["Application loader: classpath, module path"] -->|parent| PL["Platform loader: java.sql, java.net.http"]
    PL -->|parent| B["Bootstrap loader: java.base, JVM ke andar"]
    W1["Custom: plugin-a / webapp-1"] -->|parent| A
    W2["Custom: plugin-b / webapp-2"] -->|parent| A
```

### Class identity = naam + loader

JVM ke liye class ki pehchaan sirf naam nahi, **(fully qualified name, defining class loader)** ka jodha hai. Same `.class` file do loaders se load karo toh do alag classes bante hain, jinke objects ek doosre mein cast nahi hote. Ye demo runtime pe ek chhota "plugin" compile karta hai aur use do loaders se load karta hai:

```java
import java.io.IOException;
import java.nio.file.*;
import java.util.function.Supplier;
import javax.tools.*;

public class LoaderLab {
    // A minimal custom loader. Parent-first delegation is inherited from ClassLoader.loadClass;
    // we only override findClass, i.e. "where do MY classes come from".
    static class DirLoader extends ClassLoader {
        private final Path dir;

        DirLoader(String name, Path dir, ClassLoader parent) {
            super(name, parent);
            this.dir = dir;
        }

        @Override
        protected Class<?> findClass(String name) throws ClassNotFoundException {
            try {
                byte[] bytes = Files.readAllBytes(dir.resolve(name.replace('.', '/') + ".class"));
                return defineClass(name, bytes, 0, bytes.length);
            } catch (IOException e) {
                throw new ClassNotFoundException(name, e);
            }
        }
    }

    @SuppressWarnings("unchecked")
    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("plugins");           // build a tiny "plugin" at runtime
        Files.writeString(dir.resolve("Greeter.java"), """
                public class Greeter implements java.util.function.Supplier<String> {
                    public String get() { return Helper.PREFIX + getClass().getClassLoader().getName(); }
                }
                """);
        Files.writeString(dir.resolve("Helper.java"), """
                public class Helper { static String PREFIX = "hello from "; }
                """);
        JavaCompiler javac = ToolProvider.getSystemJavaCompiler();
        javac.run(null, null, null, "-d", dir.toString(),
                dir.resolve("Greeter.java").toString(), dir.resolve("Helper.java").toString());

        ClassLoader parent = ClassLoader.getPlatformClassLoader();  // parent must NOT see Greeter itself
        DirLoader a = new DirLoader("plugin-a", dir, parent);
        DirLoader b = new DirLoader("plugin-b", dir, parent);
        Class<?> ga = a.loadClass("Greeter");
        Class<?> gb = b.loadClass("Greeter");
        System.out.println("same name: " + ga.getName().equals(gb.getName()) + ", same class: " + (ga == gb));
        System.out.println("cached: " + (a.loadClass("Greeter") == ga));

        Object greeterA = ga.getDeclaredConstructor().newInstance();
        Supplier<String> api = (Supplier<String>) greeterA;          // Supplier comes from the bootstrap loader,
        System.out.println(api.get());                               // so both plugins share that type
        try {
            gb.cast(greeterA);                                       // Greeter@plugin-a is not a Greeter@plugin-b
        } catch (ClassCastException e) {
            System.out.println("ClassCastException: " + e.getMessage());
        }

        Files.delete(dir.resolve("Helper.class"));                   // simulate a jar missing at runtime
        DirLoader c = new DirLoader("plugin-c", dir, parent);
        Supplier<String> broken = (Supplier<String>) c.loadClass("Greeter").getDeclaredConstructor().newInstance();
        try {
            broken.get();                                            // Greeter loads fine, Helper is resolved lazily
        } catch (NoClassDefFoundError e) {
            System.out.println(e + "  (cause: " + e.getCause().getClass().getSimpleName() + ")");
        }
        try {
            Class.forName("Helper", true, c);                        // asking by name: a checked exception
        } catch (ClassNotFoundException e) {
            System.out.println(e);
        }
    }
}
```

```text
same name: true, same class: false
cached: true
hello from plugin-a
ClassCastException: Cannot cast Greeter to Greeter
java.lang.NoClassDefFoundError: Helper  (cause: ClassNotFoundException)
java.lang.ClassNotFoundException: Helper
```

Kya seekha:

- Naam same, `Class` alag. Ek loader se doosri baar maango toh cached wahi class milti hai.
- `Supplier` bootstrap se aata hai, jo dono plugins ka common parent hai, isliye `greeterA` ko `Supplier` mein cast karna chal gaya. **Plugin architecture ka asli pattern yahi hai**: API (interfaces) parent loader mein, implementation child loader mein, aur host sirf interface se baat karta hai.
- JVM ka apna cast check (`checkcast`) message mein loaders ke naam bhi deta hai. Alag experiment mein `plugin-b` ki class ne `plugin-a` ka object `(Greeter)` cast kiya: `class Greeter cannot be cast to class Greeter (Greeter is in unnamed module of loader 'plugin-a' @4c583ecf; Greeter is in unnamed module of loader 'plugin-b' @692f203f)`. DevTools ke saath "X cannot be cast to X" ka matlab yahi hai: object ek loader ki class ka, code doosre loader ki class expect kar raha hai (Spring docs isi wajah se `ObjectInputStream` deserialization ke baare mein warn karte hain).
- Class tabhi **unload** hoti hai jab uska defining loader, uski saari classes aur unke objects unreachable hon. 2000 loaders + proxy classes bana ke references chhode aur `System.gc()` kiya: unloaded count 0 se 2000 hua, Metaspace ~19.8 MB se ~11.2 MB. Built-in loaders kabhi unreachable nahi hote, toh unki classes kabhi unload nahi hoti.

### `ClassNotFoundException` vs `NoClassDefFoundError`

Upar ke demo ki aakhri do lines ye farak dikhati hain:

| | `ClassNotFoundException` | `NoClassDefFoundError` |
|---|---|---|
| Type | Checked **exception** (`ReflectiveOperationException`) | **Error** (`LinkageError` family) |
| Kab | **Tumne** naam se class maangi: `Class.forName`, `loader.loadClass`, `findSystemClass` | **JVM** ko class chahiye thi kyunki compiled code use refer karta hai (`new`, method call, field, superclass) aur wo nahi mili; cause aksar `ClassNotFoundException` |
| Typical wajah | Galat naam, plugin/driver jar classpath pe nahi | Compile time pe jar tha, runtime pe nahi (dependency `provided` scope mein reh gayi, fat jar mein nahi aayi); ya class ka static init pehle fail hua tha (`Could not initialize class X`) |

Isi family ke do bhai aur: **`NoSuchMethodError`**/`NoSuchFieldError` (code library ke v2 ke against compile hua, runtime pe v1 mila; Maven dependency conflict ka classic lakshan) aur **`UnsupportedClassVersionError`** (naye JDK ka bytecode purane JVM pe, [chapter 1](#/topic/java-01)). Inka fix code mein nahi, dependency tree (`mvn dependency:tree`) aur deployment mein hai.

## Module system ne class loading mein kya badla

Java 9 ka module system (JPMS) class loading ke liye chhote par important badlav laaya:

- `rt.jar` aur `tools.jar` gaye. JDK classes ab `lib/modules` image mein hain (`jrt:/` filesystem se padh sakte ho).
- Extension mechanism hata: `lib/ext` aur `-Djava.ext.dirs` khatam (JDK 25 pe `-Djava.ext.dirs=/tmp is not supported.  Use -classpath instead.` aur JVM start hi nahi hoti). Extension loader ki jagah platform loader aaya.
- App loader ab `URLClassLoader` nahi hai, toh Java 8 ka "system loader ko `URLClassLoader` mein cast karke runtime pe jar add karo" hack toot gaya (Trap 4).
- Ek loader mein ek package sirf ek module ka ho sakta hai; do modules mein same package (**split package**) allowed nahi.
- **Strong encapsulation**: classpath ka code un-named module mein hai, aur JDK ke internals pe reflection mana hai. `String.class.getDeclaredField("value").setAccessible(true)` JDK 25 pe deta hai: `InaccessibleObjectException: Unable to make field private final byte[] java.lang.String.value accessible: module java.base does not "opens java.lang" to unnamed module @23bb8443`. Purani libraries ke liye `--add-opens java.base/java.lang=ALL-UNNAMED` lagta hai.
- Ek hi library ke kai versions ek saath chahiye (advanced plugin systems) toh `ModuleLayer` har layer ko apne loaders de sakta hai.

## Tools: chalti JVM ke andar jhaanko

Sab JDK ke saath aate hain. Neeche ka output ek chhote program ka hai jo 200,000 entries ka `HashMap<Integer, String>` bana ke so jaata hai, `-Xms64m -Xmx256m -XX:NativeMemoryTracking=summary` ke saath:

```bash
jcmd                                    # list running JVMs: pid + main class
jcmd <pid> GC.heap_info                 # heap layout and usage
jmap -histo:live <pid> | head           # objects per class (":live" forces a full GC first)
jcmd <pid> GC.class_histogram           # the same histogram via jcmd
jcmd <pid> VM.native_memory summary     # needs -XX:NativeMemoryTracking=summary at startup
jcmd <pid> VM.metaspace                 # metaspace usage per loader type
jcmd <pid> VM.flags                     # effective JVM flags
```

`GC.heap_info`:

```text
garbage-first heap   total reserved 262144K, committed 67584K, used 30334K [0x0000000123000000, 0x0000000133000000)
 region size 1024K, 23 young (23552K), 0 survivors (0K)
```

`jmap -histo:live` (top rows):

```text
 num     #instances         #bytes  class name (module)
-------------------------------------------------------
   1:        208552        6783712  [B (java.base@25.0.5.1)
   2:        201017        6432544  java.util.HashMap$Node (java.base@25.0.5.1)
   3:        208474        5003376  java.lang.String (java.base@25.0.5.1)
   4:        200134        3202144  java.lang.Integer (java.base@25.0.5.1)
   5:           255        2120816  [Ljava.util.HashMap$Node; (java.base@25.0.5.1)
```

`VM.native_memory summary` (trimmed). NMT ke bina ye command sirf `Native memory tracking is not enabled` bolti hai, aur NMT ka thoda overhead hai, toh ise zaroorat pe on karo:

```text
Total: reserved=1755511KB, committed=148487KB
-                 Java Heap (reserved=270336KB, committed=67584KB)
-                     Class (reserved=1048653KB, committed=205KB)
                            (classes #815)
-                    Thread (reserved=43069KB, committed=589KB)
                            (threads #21)
                            (stack: reserved=43008KB, committed=528KB, peak=528KB)
-                      Code (reserved=249757KB, committed=7741KB)
-                        GC (reserved=56773KB, committed=52997KB)
-        Shared class space (reserved=16384KB, committed=13920KB, readonly=0KB)
-                 Metaspace (reserved=65549KB, committed=461KB)
```

Thread stacks dekho: 21 threads ke liye 42 MB **reserved** par sirf ~0.5 MB **committed**. OS stack ki memory tab deta hai jab wo sach mein use ho. Kubernetes ko committed (resident) memory dikhti hai, reserved nahi.

`VM.metaspace` (pehli lines):

```text
Metaspace        used 392K, committed 576K, reserved 1114112K
 class space     used 25K, committed 128K, reserved 1048576K

Total Usage - 7 loaders, 815 classes (777 shared):
```

815 mein se 777 classes "shared" hain, yaani JDK ke **CDS archive** se aayi (pehle se parse ki hui, isiliye `java -version` mein "sharing" likha aata hai). Isse startup tez hota hai aur Metaspace kam lagta hai; CDS aur JDK 24+ ka AOT cache (jo app ki classes ko bhi pehle se loaded aur linked rakhta hai) [chapter 16](#/topic/java-16) mein hain. Heap dump (`jcmd <pid> GC.heap_dump`) aur leak analysis [chapter 17](#/topic/java-17) mein hai.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: static initializer ka order

```java
public class Trap1 {
    static class Registry {
        static final Registry INSTANCE = new Registry();
        static int count = 0;
        static final int LIMIT = 5;
        static Integer boxedLimit = 5;

        Registry() {
            count++;
            System.out.println("ctor: count=" + count + " LIMIT=" + LIMIT + " boxedLimit=" + boxedLimit);
        }
    }

    public static void main(String[] args) {
        System.out.println(Registry.INSTANCE != null);
        System.out.println(Registry.count);
    }
}
```

**Answer:**

```text
ctor: count=1 LIMIT=5 boxedLimit=null
true
0
```

Preparation ne `count = 0` aur `boxedLimit = null` (default values) diye. Initialization textual order mein chala: pehli line ne constructor chalaya, jisne `count` ko 1 kiya. `LIMIT` constant variable hai, javac ne `5` seedha inline kar diya. `boxedLimit` abhi tak assign nahi hua, toh `null`. Phir agli line `count = 0` ne count wapas 0 kar diya. Fix: `INSTANCE` ko saare static fields ke **baad** declare karo, ya holder idiom/enum lo.

### Trap 2: interface ka initialization

```java
public class Trap2 {
    interface Defaults {
        int TIMEOUT = Trap2.log("Defaults", 30);           // not a constant expression: a method call
    }

    static class Client implements Defaults {
        static { log("Client", 0); }
    }

    static int log(String who, int value) {
        System.out.println("init " + who);
        return value;
    }

    public static void main(String[] args) {
        new Client();
        System.out.println("created");
        System.out.println(Client.TIMEOUT);
    }
}
```

**Answer:** `init Client`, `created`, `init Defaults`, `30`. Class initialize hone pe superclass toh initialize hoti hai, par uske **interfaces nahi** (JVM spec ke mutabik sirf wo superinterfaces jo default methods declare karte hain). `Defaults` tab initialize hua jab uska field `TIMEOUT` pehli baar padha gaya. Agar `TIMEOUT = 30` hota (constant), toh `init Defaults` kabhi print hi nahi hota.

### Trap 3: `maxMemory()` aur `-Xmx`

```java
public class Trap3 {
    // run: java -XX:+UseParallelGC -Xmx256m Trap3.java
    public static void main(String[] args) {
        long mb = Runtime.getRuntime().maxMemory() / (1024 * 1024);
        System.out.println(mb == 256 ? "exactly -Xmx" : "maxMemory = " + mb + " MB");
    }
}
```

**Answer: `maxMemory = 245 MB`.** Parallel aur Serial GC mein young gen ke do survivor spaces mein se ek hamesha khaali rehta hai (wo copy ka target hai), isliye `maxMemory()` use gin-ta hi nahi. Serial pe 247 MB aaya, aur G1/ZGC pe poore 256 MB. Monitoring ya "heap % used" ka alert `maxMemory()` pe banao toh ye farak yaad rakho.

### Trap 4: system class loader ko `URLClassLoader` maanna

```java
import java.net.URLClassLoader;

public class Trap4 {
    public static void main(String[] args) {
        ClassLoader system = ClassLoader.getSystemClassLoader();
        System.out.println(system.getName());
        URLClassLoader urls = (URLClassLoader) system;    // old Java 8 trick to add jars at runtime
        System.out.println(urls.getURLs().length);
    }
}
```

**Answer:** `app`, phir:

```text
Exception in thread "main" java.lang.ClassCastException: class jdk.internal.loader.ClassLoaders$AppClassLoader cannot be cast to class java.net.URLClassLoader (jdk.internal.loader.ClassLoaders$AppClassLoader and java.net.URLClassLoader are in module java.base of loader 'bootstrap')
```

Java 8 tak app loader `URLClassLoader` tha, aur kai libraries/tools reflection se uska `addURL` call karke runtime pe jar jodte the. Java 9 se app loader `jdk.internal.loader` ki apni class hai. Runtime pe jars load karne hain toh apna `URLClassLoader` banao (parent = app loader) aur classes usi se lo.

### Trap 5: purane JVM flags

```bash
JAVA_OPTS="-Xmx512m -XX:MaxPermSize=256m"
java $JAVA_OPTS -jar app.jar
```

Java 8 ki legacy Dockerfile JDK 25 pe migrate ki. Kya hoga?

**Answer: app start hi nahi hoti.**

```text
Unrecognized VM option 'MaxPermSize=256m'
Error: Could not create the Java Virtual Machine.
Error: A fatal exception has occurred. Program will exit.
```

PermGen Java 8 mein hata tha. Java 8 ye flags warning ke saath ignore karta tha; JDK 25 unhe pehchanta hi nahi. `-XX:PermSize` ka bhi yahi haal hai. Migration pe `MaxPermSize` hatao aur zaroorat ho toh `-XX:MaxMetaspaceSize` lagao.

### Trap 6: bada heap, phir bhi array nahi bana

```java
public class Trap6 {
    public static void main(String[] args) {
        // run: java -Xmx16g Trap6.java
        System.out.println("max heap GB: " + Runtime.getRuntime().maxMemory() / (1L << 30));
        try {
            int[] big = new int[Integer.MAX_VALUE];        // 8 GB of ints, the heap has room
            System.out.println(big.length);
        } catch (OutOfMemoryError e) {
            System.out.println(e.getMessage());
        }
    }
}
```

**Answer:** `max heap GB: 16`, phir `Requested array size exceeds VM limit`. Array ki length `int` hai, par HotSpot ki max array length `Integer.MAX_VALUE` se thodi kam hai, toh heap kitna bhi bada ho, ye array nahi banega. JDK khud collections ke liye `Integer.MAX_VALUE - 8` ko safe max maanta hai (`ArraysSupport.SOFT_MAX_ARRAY_LENGTH`). Message alag hai, isliye log padh ke turant pata chalta hai ki ye leak nahi, size calculation ka bug hai.

### Trap 7: `ExitOnOutOfMemoryError` ke saath `catch`

```java
import java.util.*;

public class Trap7 {
    // run: java -Xmx32m -XX:+ExitOnOutOfMemoryError Trap7.java
    public static void main(String[] args) {
        List<long[]> hoard = new ArrayList<>();
        try {
            for (int i = 0; i < 100_000; i++) hoard.add(new long[1024]);     // 8 KB each, up to ~800 MB
        } catch (OutOfMemoryError e) {
            hoard = null;
            System.out.println("caught: " + e.getMessage());
        } finally {
            System.out.println("finally");
        }
    }
}
```

**Answer:** sirf `Terminating due to java.lang.OutOfMemoryError: Java heap space`, aur process exit code **3** ke saath band. Na `catch` chala, na `finally`. Flag ke bina wahi program `caught: Java heap space` aur `finally` print karke exit code 0 deta hai. `ExitOnOutOfMemoryError` OOM aate hi JVM rok deta hai, isliye containers mein ise pasand kiya jaata hai. Cleanup ke liye `finally` pe bharosa mat karo.

### Trap 8: `StackOverflowError` ke baad zindagi

```java
public class Trap8 {
    static int depth;

    static void recurse() {
        depth++;
        recurse();
    }

    public static void main(String[] args) {
        for (int round = 1; round <= 2; round++) {
            depth = 0;
            try {
                recurse();
            } catch (StackOverflowError e) {
                System.out.println("round " + round + ": caught, depth > 1000 = " + (depth > 1000));
            }
        }
        System.out.println("main still alive");
    }
}
```

JVM crash hogi, ya program aage chalega?

**Answer:**

```text
round 1: caught, depth > 1000 = true
round 2: caught, depth > 1000 = true
main still alive
```

`StackOverflowError` sirf us thread ka stack khatam hone ka signal hai, JVM ka crash nahi. Error upar propagate hote hue saare `recurse()` frames pop ho jaate hain, toh `catch` tak pahunchte hi stack phir khaali hai aur `main` aaram se aage chalta hai. Depth har run aur har round mein alag aa sakti hai (mere runs mein ~47-49 hazaar), kyunki JIT beech mein frames chhote kar deta hai. Phir bhi production mein SOE pakad ke aage badhna galat hai: overflow kisi bhi gehri call ke beech aa sakta hai (lock pakde hue, aadha update kiye hue, ya kisi class ke static init ke andar), aur wo state adhoori reh jaati hai. Fix recursion mein hai, catch mein nahi.

::: card
@q JVM ke runtime data areas kaunse hain? Kaunse per-thread hain aur kaunse shared?
@a Spec ke chhe: PC register, JVM stack aur native method stack (teeno per-thread), heap aur method area (shared), aur har class ka run-time constant pool (method area ke andar). HotSpot mein method area Metaspace (native memory) hai, aur Java aur native frames ek hi thread stack pe hain. Iske alawa HotSpot ke apne areas: code cache, GC structures, direct buffers. Per-thread areas ki wajah se local variables thread-safe hain, heap aur statics shared hain.
:::

::: card
@q HotSpot heap ke hisse kaunse hain, aur Serial/Parallel aur G1 mein layout kaise alag hai?
@a Young generation (Eden + do survivor spaces S0/S1) aur old generation. Naya object Eden ke TLAB mein banta hai, minor GC ke baad survivor mein jaata hai, aur kai GCs (default threshold 15) ke baad old mein promote hota hai. Serial/Parallel mein ye contiguous hisse hain (`NewRatio=2`, `SurvivorRatio=8`; `-Xmx256m` Serial pe Eden 68 MB, Survivor 8 MB ×2, Old 170 MB). G1 heap ko barabar regions mein baantta hai (1 MB, 4 MB ...), har region ka role eden/survivor/old/humongous hota hai, toh generations logical hain, contiguous nahi.
:::

::: card
@q PermGen aur Metaspace mein kya farak hai? PermGen kyun hataya gaya?
@a PermGen (Java 7 tak) class metadata ke liye heap ke paas ek fixed-size area tha (`-XX:MaxPermSize`); sahi size guess karna mushkil tha aur bahut classes ya redeploys pe `OutOfMemoryError: PermGen space` aata tha. Java 8 (JEP 122) mein metadata Metaspace mein gaya: native memory, default unlimited, loader ke hisaab se allocate, aur loader collect hone pe free. Interned strings aur static field values Java 7 se hi heap pe hain, Metaspace mein nahi.
:::

::: card
@q Stack frame mein kya hota hai?
@a Teen cheezein: local variable array (parameters + locals; instance method mein slot 0 `this`), operand stack (JVM stack machine hai, `iadd` jaisi instructions isi pe kaam karti hain), aur current class ke run-time constant pool ka reference. Max locals aur max stack depth javac compile time pe tay karta hai (`javap -v` mein `stack=2, locals=3`). Frame ka byte size JVM pe depend karta hai: interpreted frames bade, JIT-compiled chhote.
:::

::: card
@q `new Object()` HotSpot mein kitni memory leta hai? Object header mein kya hota hai?
@a Default 64-bit JVM pe 16 bytes: 8-byte mark word (identity hash, GC age, lock bits) + 4-byte compressed klass pointer = 12 bytes header, phir 8-byte alignment ke liye 4 bytes padding. Arrays mein 4-byte length extra. `Long` 24 bytes, `Integer` 16. JDK 25 mein `-XX:+UseCompactObjectHeaders` (JEP 519, default off) header 8 bytes kar deta hai: `new Object()` 8 bytes, `Long` 16. Ye implementation detail hai, spec ki guarantee nahi.
:::

::: card
@q Compressed oops kya hai, aur 32 GB heap pe kya hota hai?
@a 64-bit JVM pe reference 8 bytes ka hota, par heap 32 GB se chhota ho toh HotSpot use 32-bit offset mein rakhta hai: objects 8-byte aligned hain, toh offset × 8 se 32 GB address ho jaata hai. Har reference aur `Object[]` slot 4 bytes. `-Xmx32g` ya usse upar ye apne aap off ho jaata hai (`-Xmx31g` pe on, `-Xmx32g` pe off maine check kiya), references double, toh 32 GB heap mein 31 GB wale se kam data aa sakta hai. Isliye 31 GB pe ruko, ya seedha kaafi bada heap lo.
:::

::: card
@q -Xms, -Xmx, -Xss aur MaxMetaspaceSize ke defaults kya hain, aur effective values kaise dekhoge?
@a `-Xmx` default physical (ya container) RAM ka 25% (`MaxRAMPercentage`), `-Xms` 1/64 (`InitialRAMPercentage`), `-Xss` platform pe depend (Linux x64 pe 1 MB), `MaxMetaspaceSize` unlimited. Dekhne ke liye `java -XX:+PrintFlagsFinal -version | grep MaxHeapSize` (source column batata hai `default`, `ergonomic` ya `command line`), chalte process pe `jcmd <pid> VM.flags`, aur code se `Runtime.getRuntime().maxMemory()`.
:::

::: card
@q Container mein Java app OOMKilled ho rahi hai par heap theek dikh raha hai. Kya ho raha hai?
@a Container limit poore process pe hai, heap pe nahi. Heap ke upar Metaspace, thread stacks, code cache, direct buffers aur GC structures bhi memory lete hain. Total limit cross hua toh kernel `SIGKILL` bhejta hai: exit 137, koi Java exception nahi, koi heap dump nahi. Fix: `-Xmx` = limit mat rakho; `-XX:MaxRAMPercentage` ~60-75% rakho, Metaspace aur thread pools bound karo, aur `-XX:NativeMemoryTracking=summary` + `jcmd VM.native_memory` se dekho kaunsa area bada hai.
:::

::: card
@q StackOverflowError aur OutOfMemoryError mein kya farak hai?
@a SOE ek thread ka stack khatam hone pe aata hai, aksar infinite ya bahut gehri recursion se; baaki threads pe asar nahi, aur catch tak stack unwind ho chuka hota hai. OOM JVM ki kisi shared limit pe aata hai: heap, Metaspace, direct memory, ya OS se naya thread na mile. Dono `VirtualMachineError` hain. SOE ka fix recursion ko iterative banana hai; OOM ka message padho, wahi batata hai kaunsi limit tooti.
:::

::: card
@q OutOfMemoryError ke kaunse types hote hain?
@a `Java heap space` (heap full: leak ya chhota -Xmx), `GC overhead limit exceeded` (Parallel GC: 98% time GC mein, 2% se kam free), `Requested array size exceeds VM limit` (array ~Integer.MAX_VALUE ka, size bug), `Metaspace` / `Compressed class space` (bahut classes ya class loader leak), direct buffer memory (`Cannot reserve ... bytes of direct buffer memory`, NIO/Netty), aur `unable to create native thread` (OS thread limit ya native memory). Container ka OOMKilled Java error hai hi nahi.
:::

::: card
@q Class loading ke phases kaunse hain?
@a Loading (loader bytes dhoondhta hai, Metaspace mein metadata aur heap pe `Class` object banta hai), Linking: verification (bytecode type-safe hai?), preparation (static fields ko default values 0/null/false), resolution (symbolic references → direct; HotSpot mein lazy, pehli use pe), aur Initialization (`<clinit>`: static initializers aur static blocks textual order mein, superclass pehle, exactly once aur thread-safe). Fail hua toh `ExceptionInInitializerError`, phir har baar `NoClassDefFoundError: Could not initialize class`.
:::

::: card
@q Class kab initialize hoti hai, aur kab nahi?
@a Pehle active use pe: `new`, static method call, non-constant static field read/write, `Class.forName(name)`, reflection, subclass ka initialization, ya main class. Initialize NAHI karte: `Foo.class` literal, `new Foo[10]`, compile-time constant (`static final int X = 10`, javac inline kar deta hai, class load bhi nahi hoti), subclass ke through parent ka static field (sirf parent initialize), `loader.loadClass()` aur `Class.forName(name, false, loader)`. Class initialize hone pe uske interfaces bhi initialize nahi hote (sirf default methods wale superinterfaces).
:::

::: card
@q Built-in class loaders kaunse hain aur parent delegation model kya hai? Ye kyun hai?
@a Bootstrap (JVM ke andar, `java.base` waghera; Java mein `null` dikhta hai), Platform (JDK 9+, Extension loader ki jagah; `java.sql` jaise modules), Application/system (classpath + module path). Delegation: loader pehle `findLoadedClass`, phir parent se poochta hai, aur parent na de paaye tabhi khud `findClass`. Fayde: security (koi apna `java.lang.String` nahi la sakta, aur `java.*` package define karna `SecurityException` deta hai), ek class ki ek hi copy, aur caching. JDK 9 se built-in loaders module-aware hain: named module ki class seedha us module ke loader se.
:::

::: card
@q Custom class loader kab banate ho, aur kaise?
@a Isolation, dynamic loading ya unloading chahiye tab: app servers (har webapp ka loader, Tomcat child-first), plugin systems, hot reload (Spring DevTools: base loader + restart loader jo restart pe phenka jaata hai), Spring Boot fat jar launcher (jar ke andar jars), aur runtime-generated classes. Kaise: `ClassLoader` extend karo, `findClass` override karo (`loadClass` nahi, warna delegation toot-ta hai), bytes laao aur `defineClass` call karo. Shared API interfaces parent mein rakho, implementations child mein.
:::

::: card
@q Same class do loaders se load ho toh kya hota hai? "X cannot be cast to X" kab aata hai?
@a JVM mein class ki identity (fully qualified name + defining loader) hai. Do loaders se load hui same `.class` file do alag `Class` objects hain; ek ka object doosre mein cast karo toh `ClassCastException: class X cannot be cast to class X (X is in unnamed module of loader 'a' ...; X is in unnamed module of loader 'b' ...)`. DevTools restart loader, app servers aur plugins mein ye dikhta hai, aksar jab object ek loader se bana aur deserialize/cache se doosre loader wale code tak pahuncha. Static fields bhi per loader hain, isliye singleton "ek per class loader" hai.
:::

::: card
@q ClassNotFoundException aur NoClassDefFoundError mein kya farak hai?
@a `ClassNotFoundException` checked exception hai: tumne naam se class maangi (`Class.forName`, `loadClass`) aur nahi mili, jaise driver/plugin jar missing. `NoClassDefFoundError` `LinkageError` hai: compiled code ko class chahiye thi (compile time pe thi), par runtime pe resolve nahi hui, aksar cause mein `ClassNotFoundException` hota hai; ya class ka static init pehle fail hua tha ("Could not initialize class"). Pehle ka fix naam/classpath, doosre ka deployment/dependency tree.
:::

::: card
@q Java 9 ke module system ne class loading mein kya badla?
@a `rt.jar` hata, classes `lib/modules` image mein. Extension loader aur `lib/ext` hate, Platform loader aaya. App loader ab `URLClassLoader` nahi, toh usme cast karke jar add karne wala hack toota. Built-in loaders module-aware delegation karte hain, split packages allowed nahi, aur JDK internals pe reflection strong encapsulation ki wajah se `InaccessibleObjectException` deta hai jab tak `--add-opens` na do. Classpath ka code apne loader ke unnamed module mein hai.
:::

::: card
@q Chalti JVM ki memory investigate karne ke liye kaunse tools use karoge?
@a `jcmd` se pid, phir `jcmd <pid> GC.heap_info` (heap layout aur usage), `jcmd <pid> GC.class_histogram` ya `jmap -histo:live <pid>` (kis class ke kitne objects; `:live` pehle full GC karta hai), `jcmd <pid> VM.metaspace` (classes, loaders, Metaspace), `jcmd <pid> VM.native_memory summary` (har native area; `-XX:NativeMemoryTracking=summary` startup pe chahiye), `jcmd <pid> VM.flags`, aur leak ke liye `GC.heap_dump`. Class loading ke liye `-Xlog:class+load` aur `-Xlog:class+unload`.
:::

::: quiz
@q Inme se kaunsa runtime data area har thread ka apna hota hai?
@options
- Heap
- Metaspace
- PC register
- Code cache
@answer 3
@explain PC register (aur JVM stack, native method stack) per-thread hain: har thread apni current instruction aur apne frames rakhta hai. Heap, Metaspace (method area) aur code cache saare threads share karte hain.
:::

::: quiz
@q Java 8 mein PermGen hatne ke baad class metadata (methods ka bytecode, field info) kahan rehta hai?
@options
- Heap ke old generation mein
- Metaspace mein, jo native memory hai
- Code cache mein
- Har thread ke stack pe
@answer 2
@explain JEP 122 ne PermGen hata ke class metadata Metaspace mein bheja, jo heap ke bahar native memory hai aur default mein unlimited hai. Interned strings aur static field values Java 7 se hi heap pe hain. Code cache JIT ka compiled machine code rakhta hai.
:::

::: quiz
@q Ye kya print karega?
```java
public class QInit {
    static class Base {
        static int shared = 7;
        static { System.out.print("B "); }
    }

    static class Derived extends Base {
        static { System.out.print("D "); }
    }

    public static void main(String[] args) {
        Derived[] arr = new Derived[2];
        System.out.print(Derived.shared + " ");
        System.out.print(arr.length);
    }
}
```
@options
- B D 7 2
- D B 7 2
- B 7 2
- 7 2
@answer 3
@explain Array banana kisi class ko initialize nahi karta. `Derived.shared` field `Base` mein declare hai, toh sirf `Base` initialize hoti hai ("B"); `Derived` ka static block nahi chalta. Phir `7` aur `2`.
:::

::: quiz
@q Default 64-bit HotSpot (compressed oops on) pe `-Xmx31g` se `-Xmx32g` karne pe kya hota hai?
@options
- Kuch nahi, bas 1 GB zyada heap
- Compressed oops off ho jaate hain, har reference 8 bytes ka ho jaata hai
- JVM start nahi hoti
- Object header 16 bytes ka ho jaata hai
@answer 2
@explain 32-bit offset × 8-byte alignment se sirf 32 GB tak address ho sakta hai. `-Xmx32g` pe `UseCompressedOops` false ho jaata hai, references aur `Object[]` slots double ho jaate hain, aur effectively kam objects fit hote hain. Klass pointer compressed rehta hai, toh header nahi badalta.
:::

::: quiz
@q Linux container ki memory limit 4 GB hai aur koi heap flag nahi diya. JVM ka default max heap lagbhag kitna hoga?
@options
- 4 GB
- 3 GB
- 2 GB
- 1 GB
@answer 4
@explain Container support (JDK 10+) cgroup limit ko RAM maanta hai, aur default `MaxRAMPercentage` 25 hai, toh ~1 GB. Zyada heap chahiye toh `-XX:MaxRAMPercentage` badhao, par 100% nahi, kyunki non-heap memory bhi chahiye.
:::

::: quiz
@q Ek nayi Spring Boot service `Class.forName("com.mysql.cj.jdbc.Driver")` pe fail hoti hai kyunki driver jar classpath pe nahi hai. Kaunsa throwable aayega?
@options
- `NoClassDefFoundError`
- `ClassNotFoundException`
- `ClassCastException`
- `ExceptionInInitializerError`
@answer 2
@explain Naam se class maangi (`Class.forName`) aur nahi mili, toh checked `ClassNotFoundException`. `NoClassDefFoundError` tab aata hai jab compiled code jis class ko refer karta hai wo runtime pe resolve na ho, ya uska static init pehle fail ho chuka ho.
:::

::: quiz
@q Custom class loader likhte waqt parent delegation bachaye rakhne ke liye kaunsa method override karna chahiye?
@options
- `loadClass(String)`
- `findClass(String)`
- `defineClass(...)`
- `getParent()`
@answer 2
@explain `ClassLoader.loadClass` khud delegation karta hai: `findLoadedClass` → parent → aur aakhir mein `findClass`. Tum sirf `findClass` override karke batao ki tumhari classes ke bytes kahan se aayenge, aur `defineClass` call karo. `defineClass` final hai; `loadClass` override karna sirf child-first jaisi special policy ke liye hai.
:::

::: quiz
@q Ek purana Tomcat server har kuch redeploys ke baad `OutOfMemoryError: Metaspace` deta hai. Sabse likely wajah?
@options
- `-Xmx` bahut chhota hai
- Thread stacks bahut bade hain
- Purani app ka class loader kisi reference se zinda hai, toh uski classes unload nahi ho rahi
- String pool bhar gaya hai
@answer 3
@explain Har redeploy ek naya webapp class loader laata hai. Purana loader tabhi collect hota hai (aur Metaspace free) jab use koi reference na pakde; ThreadLocal values, static registries ya JDBC drivers aksar use pakde rakhte hain. Heap size aur string pool (heap pe) Metaspace OOM ki wajah nahi hain.
:::

::: quiz
@q `System.out.println(String.class.getClassLoader());` kya print karta hai?
@options
- `jdk.internal.loader.ClassLoaders$AppClassLoader@...`
- `jdk.internal.loader.ClassLoaders$PlatformClassLoader@...`
- `null`
- `bootstrap`
@answer 3
@explain `String` `java.base` mein hai, jo bootstrap loader load karta hai. Bootstrap loader JVM ke andar native code hai, uska koi Java object nahi, isliye `getClassLoader()` `null` lautata hai.
:::
