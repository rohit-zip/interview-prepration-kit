# volatile, JMM & happens-before

[Chapter 2](#/topic/mt-02) ke end mein ek stop flag tha: `synchronized` getter ke saath loop ruk gaya, par plain `boolean` pe thread 1 second baad bhi chal raha tha. Woh bug na race hai na deadlock, woh **visibility** ka bug hai. Aage: CPU aur JIT kya karte hain, Java Memory Model (JMM) ka contract, **happens-before** rules, `volatile` asal mein kya deta hai (aur kya nahi), safe publication, double-checked locking singleton, aur 7 "kya ho sakta hai?" traps. Is topic pe myths bahut hain, isliye interview mein yahin SDE-2 aur senior ka farak dikhta hai.

## Visibility kyun tootti hai

Single thread mein lagta hai code line-by-line chalta hai. Ye illusion hai. Compiler, JIT aur CPU sab code ko reorder aur optimize karte hain, aur bas itna promise karte hain ki **usi thread ko** result waisa dikhe jaisa program order mein hota (as-if-serial). Doosra thread kya dekhega, is pe koi promise nahi, jab tak tum synchronization na lagao.

### Hardware: caches aur store buffers

Har core ke apne L1/L2 cache hote hain. Modern CPUs mein ye caches ek coherence protocol (MESI jaisa) se aapas mein sync rehte hain, toh "har core ke paas hamesha ke liye apni purani copy" wali kahani adhoori hai. Asli khel **store buffer** ka hai: core jab kuch likhta hai, value pehle uske private store buffer mein jaati hai aur core aage badh jaata hai. Doosre cores ko woh write thodi der baad dikhta hai, aur is beech pehla core apne agle reads cache se kar leta hai. Natija: "pehle write, phir read" doosre core ko "pehle read, phir write" jaisa dikh sakta hai.

x86 sirf yahi ek reordering (store ke baad wala load aage nikal jaaye) bahar dikhne deta hai. ARM (Apple M-series, AWS Graviton) ka memory model aur weak hai: wahan loads aur stores aur tareeqon se bhi reorder ho sakte hain. Isliye "mere laptop pe chal gaya" ka matlab "Graviton server pe bhi chalega" nahi hota.

### Compiler aur JIT: hoisting aur reordering

Aksar badi problem compiler hai. JIT (HotSpot ka C2) ke liye ek plain field bas ek memory location hai jise sirf **current thread** badal sakta hai. Loop ke andar woh field likha hi nahi ja raha, toh JIT use ek baar padh ke register mein rakh leta hai (**hoisting**): `while (!stop) { ... }` ban jaata hai `if (!stop) { while (true) { ... } }`. JIT independent statements ka order bhi badal sakta hai aur redundant reads hata sakta hai. Single-thread semantics ke hisaab se ye sab legal hai.

### Demo: stop flag jo rukta hi nahi

Do workers, ek plain flag pe, ek `volatile` flag pe. Dono daemon hain aur `main` `join(2000)` karta hai, taaki atka hua thread program ko zinda na rakhe:

```java
public class StopFlagDemo {
    static boolean plainStop;                 // plain field: the JIT may read it once and keep it in a register
    static volatile boolean volatileStop;     // volatile field: every iteration must really read it

    public static void main(String[] args) throws Exception {
        Thread plain = new Thread(() -> {
            long spins = 0;
            while (!plainStop) spins++;
            System.out.println("plain worker stopped after " + spins + " spins");
        }, "plain-worker");
        Thread vol = new Thread(() -> {
            long spins = 0;
            while (!volatileStop) spins++;
            System.out.println("volatile worker stopped after " + spins + " spins");
        }, "volatile-worker");
        plain.setDaemon(true);                // if it never stops, it must not keep the JVM alive
        vol.setDaemon(true);
        plain.start();
        vol.start();

        Thread.sleep(500);                    // give the JIT time to compile the hot loops
        plainStop = true;
        volatileStop = true;
        System.out.println("main: both flags set to true");

        plain.join(2000);                     // never wait forever in a demo
        vol.join(2000);
        System.out.println("after 2s -> plain-worker alive: " + plain.isAlive()
                + ", volatile-worker alive: " + vol.isAlive());
    }
}
```

Sample output (JDK 25, Apple M3 Pro; spins ki ginti har run mein alag):

```text
main: both flags set to true
volatile worker stopped after 1838076767 spins
after 2s -> plain-worker alive: true, volatile-worker alive: false
```

Mere paanch mein se paanch runs mein plain worker 2 second baad bhi zinda tha. Phir yahi program `java -Xint StopFlagDemo.java` (sirf interpreter, koi JIT nahi) se chalaya toh plain worker bhi ruk gaya, aur `-XX:TieredStopAtLevel=1` (sirf C1 compiler) pe bhi. Matlab is hang ki wajah cache nahi thi, C2 ka hoisting tha.

::: warn
Sahi wording: loop ke rukne ki **koi guarantee nahi**; "kabhi nahi rukega" bhi guaranteed nahi. JMM plain read ko **allow** karta hai ki woh doosre thread ka write kabhi na dekhe, par zaroori nahi. Doosra JVM, JIT level, loop mein ek extra method call ya debugger, aur bug gayab ho sakta hai. Isiliye visibility bugs tests mein pass hote hain aur production load pe aate hain.
:::

### Demo: (0,0) jo program order mein ho hi nahi sakta

Do threads, do shared variables, shuru mein `x = y = 0`:

| Thread A | Thread B |
|---|---|
| `x = 1;` | `y = 1;` |
| `r1 = y;` | `r2 = x;` |

Koi bhi interleaving lo: `(r1, r2)` ya `(0,1)` hoga, ya `(1,0)`, ya `(1,1)`. `(0,0)` ke liye dono reads dono writes se pehle hone chahiye, jo program order mein impossible hai. Chala ke dekho:

```java
import java.util.*;

public class ReorderDemo {
    static int x, y, r1, r2;                       // plain fields: the race we want to observe
    static volatile int start, doneA, doneB;       // volatile round signals (only to line the threads up)

    public static void main(String[] args) throws Exception {
        int rounds = 1_000_000;
        Thread a = new Thread(() -> {
            for (int i = 1; i <= rounds; i++) {
                while (start != i) Thread.onSpinWait();
                x = 1;                             // A: write x ...
                r1 = y;                            // ... then read y
                doneA = i;
            }
        });
        Thread b = new Thread(() -> {
            for (int i = 1; i <= rounds; i++) {
                while (start != i) Thread.onSpinWait();
                y = 1;                             // B: write y ...
                r2 = x;                            // ... then read x
                doneB = i;
            }
        });
        a.start();
        b.start();

        Map<String, Integer> seen = new TreeMap<>();
        for (int i = 1; i <= rounds; i++) {
            x = 0; y = 0;                          // reset, then release both threads for round i
            start = i;
            while (doneA != i || doneB != i) Thread.onSpinWait();
            seen.merge("(r1=" + r1 + ", r2=" + r2 + ")", 1, Integer::sum);
        }
        a.join();
        b.join();
        seen.forEach((k, v) -> System.out.println(k + " -> " + v));
    }
}
```

Sample output (M3 Pro, 10 lakh rounds):

```text
(r1=0, r2=0) -> 999153
(r1=0, r2=1) -> 190
(r1=1, r2=0) -> 656
(r1=1, r2=1) -> 1
```

"Impossible" result lagbhag har round mein aaya! Sabse likely wajah: har core ka `x = 1` / `y = 1` abhi store buffer mein hi tha jab usne doosra variable padha, toh dono ko 0 mila (JIT bhi in do independent statements ko swap kar sakta hai). Ginti CPU, JIT aur timing pe depend karti hai; doosri machine pe (0,0) kaafi kam aa sakta hai, par JMM ise allow karta hai. Yahi program `static volatile int x, y;` ke saath teen baar chalaya: (0,0) **ek baar bhi** nahi aaya. Kyun, ye `volatile` wale section mein.

`start`, `doneA`, `doneB` volatile sirf rounds ko line up karne ke liye hain; race sirf `x`/`y` pe hai. `Thread.onSpinWait()` CPU ko bas "main spin kar raha hoon" ka hint deta hai, iski koi memory guarantee nahi hai.

## Teen problems: atomicity, visibility, ordering

Shared state ke bugs teen tarah ke hote hain, aur har tool inka alag combination fix karta hai:

- **Atomicity**: compound action (read-modify-write, check-then-act) beech mein na toote. [Chapter 1](#/topic/mt-01) ka `count++` race.
- **Visibility**: ek thread ka write doosre ko dikhe. Upar ka stop flag.
- **Ordering**: writes doosre thread ko usi order mein dikhein jis order mein likhe gaye. Upar ka (0,0).

| Tool | Atomicity | Visibility | Ordering |
|---|---|---|---|
| `synchronized` / `Lock` | ✓ poora block, kitne bhi variables | ✓ unlock → agla lock | ✓ (same lock lene wale threads ke beech) |
| `volatile` | Sirf ek read ya ek write (`long`/`double` bhi); `++` ✗ | ✓ | ✓ |
| `AtomicInteger` etc. | ✓ ek variable pe (`incrementAndGet`, `compareAndSet`) | ✓ (`get`/`set` volatile jaise) | ✓ |
| `final` field | Value badalti hi nahi | ✓ constructor ke baad, agar `this` escape na ho | ✓ constructor ke writes reference se pehle |

Shortcut yaad rakho: **lock teeno deta hai, `volatile` do (visibility + ordering), atomics ek variable ke liye teeno.**

## Java Memory Model: practical version

### Ek contract

JMM (JLS chapter 17; Java 5 mein JSR-133 ne ise naye sire se likha) programmer aur JVM ke beech contract hai. JVM, JIT aur CPU ko optimize karne ki poori azaadi hai, bas ek shart pe: agar tumhara program **correctly synchronized** hai (koi data race nahi), toh uska har execution **sequentially consistent** dikhega, yaani aisa jaise saare threads ke statements kisi ek order mein, har thread ka program order maante hue, interleave hue hon. Tumhara kaam data races hatana hai, baaki JVM ki zimmedari hai.

### Data race kya hai

JLS ki definition: same variable (instance field, static field ya array element) pe do accesses **conflicting** hain agar kam se kam ek write ho. **Data race** = do conflicting accesses jo **happens-before** se ordered nahi hain. Local variables aur method parameters kabhi threads ke beech share nahi hote, toh un pe data race ho hi nahi sakti.

Data race aur race condition alag cheezein hain:

- **Race condition** logic ka bug hai: result timing pe depend karta hai. Sab kuch `AtomicInteger` ho tab bhi `if (a.get() > 0) a.decrementAndGet();` check-then-act race hai, par isme data race nahi hai.
- **Data race** memory model ka concept hai. Har data race bug nahi hoti (JDK ka `String.hashCode()` cache jaan-bujh ke racy hai), par woh experts ka khel hai; tum maan ke chalo ki data race = bug.

### Happens-before: guarantee ka rishta

**A happens-before B** ka matlab: A tak ke saare writes B ko **dikhne ki guarantee** hai, aur koi reordering ye guarantee nahi tod sakti. Ye **time ka statement nahi** hai: A wall-clock mein pehle hua, sirf isse koi guarantee nahi milti agar dono ke beech happens-before edge nahi hai.

Rules jo yaad rakhne hain:

| Rule | Edge (left happens-before right) |
|---|---|
| Program order | Ek thread ka koi action → usi thread ka program order mein baad wala action |
| Monitor lock | Monitor ka unlock → usi monitor ka har baad wala lock ([chapter 2](#/topic/mt-02)) |
| Volatile | Volatile field ka write → usi field ka har baad wala read |
| Thread start | `t.start()` call → `t` ke andar ka har action |
| Thread join | `t` ke saare actions → kisi aur thread ka `t.join()` se return (ya `t.isAlive()` ka `false` dena) |
| Interrupt | `t.interrupt()` → `t` ka interrupt detect karna (`InterruptedException`, `isInterrupted()`, `Thread.interrupted()`) |
| Final fields | Constructor ka end → jo bhi thread baad mein reference dekhe, use `final` fields initialized dikhenge (technically ye alag "freeze" rule hai, safe publication mein detail) |
| Transitivity | A hb B aur B hb C → A hb C |

`java.util.concurrent` ka package doc bhi apni guarantees likhta hai, jo tum roz bina soche use karte ho:

- Concurrent collection ya `BlockingQueue` mein element daalne se pehle ke actions → doosre thread mein us element ko padhne/nikalne (`get`, `take`) ke baad ke actions.
- `executor.submit(task)` se pehle ke actions → task ka execution shuru hona. Task ke actions → `future.get()` ke return ke baad ke actions.
- `unlock()`, `Semaphore.release()`, `CountDownLatch.countDown()` se pehle ke actions → doosre thread mein usi object pe successful `lock()`, `acquire()`, `await()` ke baad ke actions.

[Chapter 1](#/topic/mt-01) ke race demo mein `join()` ke baad `count` padhna isi join rule ki wajah se safe tha; value galat increments ki race se thi.

### Transitivity aur piggybacking

Sabse kaam ka rule transitivity hai. Writer thread mein plain writes (1), phir volatile write (2): program order se (1) hb (2). Reader ka volatile read (3) woh value dekhta hai: volatile rule se (2) hb (3). Reader ke plain reads (4): program order se (3) hb (4). Jod do: **(1) hb (4)**. Yaani ek volatile write apne se pehle ke saare plain writes ko "saath le jaata hai". Isko **piggybacking** kehte hain.

```java
import java.util.*;

public class Piggyback {
    static int port;                       // plain fields: no volatile, no lock
    static String host;
    static List<String> features;
    static volatile boolean ready;         // the only volatile field

    public static void main(String[] args) throws Exception {
        Thread reader = new Thread(() -> {
            while (!ready) Thread.onSpinWait();             // (3) volatile read sees true ...
            // (4) ... so every plain write made before (2) is visible here too
            System.out.println("reader sees " + host + ":" + port + " " + features);
        });
        reader.start();

        Thread.sleep(100);
        host = "db.internal";                               // (1) plain writes
        port = 5432;
        features = new ArrayList<>(List.of("ssl", "pool"));
        ready = true;                                       // (2) volatile write publishes (1)
        reader.join();
    }
}
```

Output har run mein same:

```text
reader sees db.internal:5432 [ssl, pool]
```

```mermaid
flowchart LR
    subgraph W["Writer thread"]
        W1["(1) host, port, features likhe: plain"] -->|program order| W2["(2) ready = true: volatile write"]
    end
    subgraph R["Reader thread"]
        R1["(3) ready padha = true: volatile read"] -->|program order| R2["(4) host, port, features padhe"]
    end
    W2 -->|volatile rule| R1
```

`ArrayList` ke andar ka state bhi publish hua, kyunki woh bhi (2) se pehle likha gaya. Teen shartein: (a) plain writes volatile write se **pehle** hon (Trap 3 mein ulta hai); (b) reader **pehle** volatile padhe, `true` dekhe, phir plain fields; (c) publish ke baad plain fields koi na badle, warna naye writes kisi edge se covered nahi. Executor submit, `BlockingQueue`, latch `countDown()`: sab isi tarah ki edges pe tike hain.

## `volatile` precisely

### Kya deta hai

1. **Visibility**: volatile read us variable ka latest write dekhta hai (JMM ke synchronization order mein), cache kiya hua purana value nahi. JIT ise loop ke bahar hoist nahi kar sakta.
2. **Ordering**:
   - Volatile **write** "release" hai: usse pehle ke reads/writes uske **baad** nahi khisak sakte.
   - Volatile **read** "acquire" hai: usse baad ke reads/writes uske **pehle** nahi khisak sakte.
   - Saare volatile reads/writes aapas mein ek **total order** mein hote hain jo sab threads ko ek jaisa dikhta hai. Isi wajah se volatile `x, y` ke saath (0,0) impossible hua: `x = 1` ke baad wala `r1 = y` aage nahi nikal sakta.
3. **Atomic single read/write**, `long` aur `double` ke liye bhi.

Ulti direction allowed hai: volatile write ke **baad** wala plain access upar aa sakta hai, aur volatile read se **pehle** wala neeche ja sakta hai. Isiliye piggybacking mein order matter karta hai.

::: tip
Myth: "volatile matlab CPU cache bypass karke main memory se padho." Intuition ke liye theek hai, par technically galat hai: modern CPUs ke caches coherent hain aur volatile cache bypass nahi karta. Asal mein JIT volatile access ko register mein cache ya reorder nahi karta, aur zaroorat ke hisaab se memory barrier instructions lagata hai. Interview mein precise line bolo: "volatile write, usi variable ke baad wale read se happens-before hai, toh writer ke pehle ke saare writes reader ko dikhte hain."
:::

### Kya nahi deta: atomicity

```java
import java.util.concurrent.atomic.*;

public class VolatileCounter {
    static volatile int volatileCount;                  // visible everywhere, but ++ is still read-modify-write
    static final AtomicInteger atomicCount = new AtomicInteger();

    public static void main(String[] args) throws Exception {
        Runnable work = () -> {
            for (int i = 0; i < 1_000_000; i++) {
                volatileCount++;                        // read, add, write: another thread can sneak in between
                atomicCount.incrementAndGet();          // one atomic CAS-based step
            }
        };
        Thread t1 = new Thread(work);
        Thread t2 = new Thread(work);
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println("volatile int  = " + volatileCount + " (expected 2000000)");
        System.out.println("AtomicInteger = " + atomicCount.get());
    }
}
```

Sample output:

```text
volatile int  = 1622463 (expected 2000000)
AtomicInteger = 2000000
```

Paanch runs mein volatile: 1622463, 1944462, 1914885, 1549545, 1815806. `volatileCount++` ab bhi teen steps hai: read latest value dekhta hai, par read aur write ke beech doosra thread ghus sakta hai. Fix: `AtomicInteger`/`LongAdder` ([chapter 5](#/topic/mt-05)) ya `synchronized`. Yahi baat `flag = !flag`, `total += amount` aur `if (x == null) x = ...` pe bhi lagu hai.

### Kab use karein

1. **Status flag**: `volatile boolean running` / `shutdownRequested` / `configLoaded`. Ek thread set kare, baaki padhein. (Jo thread `sleep()` ya `take()` mein soya hai woh flag padhega hi nahi; use jagane ke liye interrupt chahiye, [chapter 1](#/topic/mt-01).)
2. **Ek writer, kai readers**: sirf ek thread value likhta hai (heartbeat timestamp, latest price, progress), baaki sirf padhte hain. Writer akela hai toh uska `+=` bhi safe hai (Trap 1).
3. **Immutable object publish karna**: poora naya snapshot banao aur volatile reference ek hi write mein swap karo. Readers ko ya toh poora purana dikhta hai ya poora naya, beech ka kuch nahi:

```java
import java.util.*;

final class AppConfig {                                  // immutable: final class, final fields, defensive copy
    private final Map<String, String> values;

    AppConfig(Map<String, String> values) { this.values = Map.copyOf(values); }

    String get(String key) { return values.get(key); }
}

class ConfigHolder {
    private volatile AppConfig current = new AppConfig(Map.of("timeout", "30"));

    AppConfig get() { return current; }                  // readers: one volatile read, no lock

    void reload(Map<String, String> fresh) {             // single writer (a scheduled reload thread)
        current = new AppConfig(fresh);                  // build fully, then publish with one volatile write
    }
}
```

Agar kai writers ek doosre ke update pe build karein (`current = current.with(k, v)`), toh woh read-modify-write hai; wahan `AtomicReference.updateAndGet` lo.

Kab **nahi**: compound actions, kai variables ka invariant (`low <= high` jaisa rule, dono fields volatile hon tab bhi check-then-set race hai), aur kisi condition ka intezaar (volatile pe busy loop CPU jalata hai; `BlockingQueue` ya `wait`/`notify` lo).

Cost: x86 pe volatile read lagbhag plain read jitna sasta hai (bas JIT use register mein nahi rakh sakta); volatile write ke saath fence lagta hai, woh mehenga hai. Block kabhi nahi karta.

### 64-bit `long`/`double` aur tearing

JLS 17.7 ke hisaab se non-volatile `long`/`double` ka ek write do alag 32-bit writes maana ja sakta hai. Toh racy reader ko aadha purana, aadha naya ("torn") value dikhna **allowed** hai. `volatile long`/`volatile double` ke reads aur writes hamesha atomic hain, aur object references ke reads/writes bhi hamesha atomic hain. 64-bit HotSpot pe practically tearing nahi dikhti (maine 2 second mein 20 crore racy reads kiye, ek bhi torn nahi), par spec guarantee nahi deta, aur visibility problem toh rehti hi hai. Shared `long` ko `volatile`, `AtomicLong` ya lock se guard karo.

## Safe publication

**Publish** karna = object ka reference aisi jagah rakhna jahan doosra thread pahunch sake: static field, shared object ka field, collection, queue. **Unsafe publication** tab hai jab reference plain field mein bina kisi happens-before edge ke rakha jaaye:

```java
class Settings {
    int timeoutMs;                                         // non-final fields
    String region;

    Settings() {
        timeoutMs = 3000;
        region = "ap-south-1";
    }
}

class Registry {
    static Settings settings;                              // plain static field: no happens-before for readers

    static void init() { settings = new Settings(); }      // thread A

    static void use() {                                    // thread B
        Settings s = settings;
        if (s != null) {
            System.out.println(s.timeoutMs + " " + s.region);   // allowed to print "0 null"
        }
    }
}
```

`new Settings()` ke teen hisse hain: memory allocate karna (fields 0/null), constructor chalana, aur reference field mein likhna. A aur B ke beech koi edge nahi hai, toh B ko reference dikh sakta hai jabki constructor ke writes abhi nahi dikhe: **partially constructed object**. Ye bug reproduce karna mushkil hai, par JMM ise allow karta hai, aur ARM jaisa hardware stores ko reorder bhi kar sakta hai.

### Chaar safe idioms

Properly constructed object ko safely publish karne ke chaar tareeke (Java Concurrency in Practice ki list):

1. **Static initializer**: `static final Settings SETTINGS = new Settings();`. Class initialization JVM ek lock ke andar karta hai (JLS 12.4.2), toh class use karne wale har thread ko poora bana object dikhta hai.
2. **`volatile` field ya `AtomicReference`** mein rakhna (volatile write → read edge).
3. Kisi doosre **properly constructed object ke `final` field** mein rakhna.
4. **Lock se guarded field** mein rakhna, jahan writer aur reader dono same lock lete hain. Thread-safe collection (`ConcurrentHashMap`, `BlockingQueue`, `Collections.synchronizedList`) mein daalna bhi isi category mein hai, kyunki woh andar se yahi guarantee dete hain.

Publish ke baad kya karna hai, ye object ke type pe depend karta hai:

| Object | Publish kaise | Publish ke baad access |
|---|---|---|
| Immutable (saare fields `final`, `this` escape nahi hua) | Kaise bhi; data race se mila reference bhi fields sahi dikhayega | Free, koi sync nahi |
| Effectively immutable (technically mutable, par publish ke baad koi nahi badalta) | Safe publication zaroori | Free |
| Mutable | Safe publication zaroori | Har access pe lock, ya khud thread-safe class |

### Immutable objects aur `final` fields

JLS 17.5 `final` fields ko special guarantee deta hai: constructor khatam hone ke baad jo bhi thread object ka reference dekhe, use `final` fields ki initialized values dikhengi, **chahe reference data race se mila ho**. Ye guarantee `final` field se reachable objects pe bhi hai (jaise constructor mein bhara gaya `final int[]` ya `final Map`), utni jitni woh constructor ke end pe thi. Non-final fields pe aisi koi guarantee nahi (Trap 7).

Do caveats:

- Guarantee object ke **contents** ki hai, reference ki nahi. Plain field mein rakha reference reader ko kabhi dikhe hi na, ye bhi possible hai. Reference ko bhi safely publish karo.
- Guarantee tabhi milti hai jab constructor ke dauraan `this` escape na ho.

Immutable class ki recipe: class `final`, saare fields `private final`, mutable inputs ki defensive copy (`List.copyOf`, `Map.copyOf`), koi setter nahi. `record` sirf shallow immutable hai: `record Order(List<String> items)` ki list bahar se badal sakti hai, toh compact constructor mein `items = List.copyOf(items);` karo.

### `this` escape: constructor se reference bahar jaana

Constructor khatam hone se pehle `this` kisi aur thread tak pahunch gaya, toh woh thread aadha bana object dekh sakta hai, aur `final` fields ki guarantee bhi chali jaati hai:

```java
import java.util.concurrent.*;

public class ThisEscape {
    static final BlockingQueue<Listener> REGISTRY = new LinkedBlockingQueue<>();

    static class Listener {
        private final int port;

        Listener(int port) throws InterruptedException {
            REGISTRY.put(this);           // BUG: 'this' escapes before the constructor has finished
            Thread.sleep(200);            // simulate slow setup (reading config, opening a socket...)
            this.port = port;             // the final field is assigned only now
        }

        int port() { return port; }
    }

    public static void main(String[] args) throws Exception {
        Thread dispatcher = new Thread(() -> {
            try {
                Listener l = REGISTRY.take();            // gets the object while it is still being built
                System.out.println("dispatcher sees port = " + l.port());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        dispatcher.start();

        Listener listener = new Listener(8080);
        System.out.println("constructor done, port = " + listener.port());
        dispatcher.join();
    }
}
```

Output (teeno runs mein same):

```text
dispatcher sees port = 0
constructor done, port = 8080
```

`port` `final` hai, phir bhi doosre thread ne `0` dekha. Yahan `sleep` ne window bada kiya; real code mein window chhoti hoti hai, isliye bug kabhi-kabhi aata hai. Common raaste: constructor mein listener/callback register karna (anonymous class ya lambda jo `this` capture kare), constructor mein thread start karna, `this` ko static field ya shared collection mein daalna.

Fix: constructor sirf fields set kare; registration ya thread start construction ke **baad**, ek static factory mein:

```java
import java.util.concurrent.*;

class SafeListener {
    static final BlockingQueue<SafeListener> REGISTRY = new LinkedBlockingQueue<>();
    private final int port;

    private SafeListener(int port) { this.port = port; }   // only initializes fields

    static SafeListener create(int port) throws InterruptedException {
        SafeListener l = new SafeListener(port);           // fully constructed first
        REGISTRY.put(l);                                   // then published (put -> take is a happens-before edge)
        return l;
    }

    int port() { return port; }
}
```

## Double-checked locking singleton

Lazy singleton chahiye: object pehli `getInstance()` call pe bane, aur baad ki calls pe lock ka kharcha na ho. `static synchronized getInstance()` correct hai, par har call lock leta hai. Double-checked locking (DCL) ki koshish: lock sirf tab lo jab instance null ho.

### Broken version

```java
public class BrokenSingleton {
    private static BrokenSingleton instance;              // BUG: not volatile
    private int timeoutMs;                                // non-final state set in the constructor
    private String region;

    private BrokenSingleton() {
        timeoutMs = 3000;
        region = "ap-south-1";
    }

    public static BrokenSingleton getInstance() {
        if (instance == null) {                           // 1st check: no lock, races with the write below
            synchronized (BrokenSingleton.class) {
                if (instance == null) {                   // 2nd check: under the lock
                    instance = new BrokenSingleton();     // allocate, construct, publish: may be reordered
                }
            }
        }
        return instance;                                  // may hand out a half-built object
    }

    int timeoutMs() { return timeoutMs; }
}
```

### Kyun toota hai

`instance = new BrokenSingleton()` ke teen steps hain: allocate (fields 0/null), constructor, reference ko `instance` mein likhna. Thread B **pehla check bina lock ke** karta hai, toh A ke writes aur B ke read ke beech koi happens-before edge nahi. JIT (constructor inline karke stores reorder karna) ya CPU (ARM pe stores ka reorder) ki wajah se B ko `instance != null` dikh sakta hai jab `timeoutMs` abhi 0 aur `region` null hai. B lock leta hi nahi, toh `synchronized` ki visibility guarantee uske kaam ki nahi. Test mein ye lagbhag kabhi reproduce nahi hota, isliye aisa bug saalon production mein reh sakta hai.

### Fix: `volatile`, aur behtar options

`instance` ko `volatile` karo. Volatile write release hai, toh constructor ke saare writes usse pehle hain. B ka volatile read acquire hai: agar woh non-null dekhta hai, toh constructor ke writes bhi use dikhenge. Ye fix Java 5 (JSR-133) se kaam karta hai; purane memory model mein `volatile` bhi kaafi nahi tha, isliye bahut purane articles "DCL is broken, period" kehte hain.

Neeche fixed DCL aur **holder class idiom** dono hain:

```java
import java.util.*;
import java.util.concurrent.*;

public class SingletonDemo {
    // Double-checked locking, fixed: volatile + local variable
    static class DclConfig {
        private static volatile DclConfig instance;
        private final Map<String, String> props;

        private DclConfig() {
            props = Map.of("env", "prod");
            System.out.println("DclConfig created by " + Thread.currentThread().getName());
        }

        static DclConfig getInstance() {
            DclConfig local = instance;              // fast path: a single volatile read
            if (local == null) {
                synchronized (DclConfig.class) {
                    local = instance;                // re-check under the lock
                    if (local == null) {
                        instance = local = new DclConfig();
                    }
                }
            }
            return local;
        }
    }

    // Holder class idiom: lazy and thread-safe, thanks to class initialization rules
    static class HolderConfig {
        private HolderConfig() { System.out.println("HolderConfig created"); }

        private static class Holder {
            static final HolderConfig INSTANCE = new HolderConfig();   // runs on first access to Holder
        }

        static HolderConfig getInstance() { return Holder.INSTANCE; }
        static void ping() { System.out.println("HolderConfig.ping() called, no instance yet"); }
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<DclConfig>> results = new ArrayList<>();
        for (int i = 0; i < 8; i++) results.add(pool.submit(DclConfig::getInstance));
        Set<DclConfig> distinct = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Future<DclConfig> f : results) distinct.add(f.get());
        pool.shutdown();
        System.out.println("distinct DclConfig instances: " + distinct.size());

        HolderConfig.ping();
        System.out.println("same holder instance? " + (HolderConfig.getInstance() == HolderConfig.getInstance()));
    }
}
```

Sample output (kaunsa pool thread banata hai, ye badal sakta hai):

```text
DclConfig created by pool-1-thread-1
distinct DclConfig instances: 1
HolderConfig.ping() called, no instance yet
HolderConfig created
same holder instance? true
```

`local` variable wala trick (Effective Java ka idiom) fast path pe volatile field sirf ek baar padhta hai; correctness ke liye zaroori nahi, bas thoda sasta.

**Holder idiom** kyun kaam karta hai: nested `Holder` class tab initialize hoti hai jab pehli baar `Holder.INSTANCE` access ho (JLS 12.4.1), aur class initialization JVM ek lock ke andar exactly once karta hai, phir sab threads ko result dikhata hai. Output mein `ping()` ke baad bhi instance nahi bana, `getInstance()` pe bana. Lazy, thread-safe, aur koi `volatile`/`synchronized` nahi.

**Enum singleton**:

```java
import java.util.*;
import java.util.concurrent.*;

enum MetricsRegistry {
    INSTANCE;

    private final Map<String, Long> counters = new ConcurrentHashMap<>();

    void increment(String name) { counters.merge(name, 1L, Long::sum); }
    long get(String name) { return counters.getOrDefault(name, 0L); }
}
```

Enum constant ek hi baar banta hai (enum class ke initialization mein), serialization se naya instance nahi banta, aur reflection se enum ka constructor call karna mana hai (`IllegalArgumentException`). Effective Java ise singleton ka sabse achha tareeka kehti hai; limitation: enum kisi class ko extend nahi kar sakta. Interview default: holder ya enum; DCL tab, jab specifically pucha jaaye, aur `volatile` ke saath. Coding round ke saare singleton variants [chapter 14](#/topic/mt-14) mein.

::: interview
"DCL mein `volatile` kyun?" ka crisp jawab: "`instance = new X()` mein allocate, constructor aur reference publish teen kaam hain. Bina volatile ke doosra thread pehla check bina lock ke karta hai, uske aur writer ke beech koi happens-before nahi, toh use non-null reference ke saath default-valued fields dikh sakte hain. Volatile write release hai aur read acquire, toh non-null dekhne wale ko poora constructed object dikhta hai. Behtar option holder class idiom hai: JVM ka class initialization lock laziness aur thread-safety dono deta hai."
:::

## `volatile` vs `synchronized` vs `AtomicInteger`

Situation dekh ke tool chuno:

| Situation | Tool | Kyun |
|---|---|---|
| Shutdown/feature flag: ek thread set kare, baaki padhein | `volatile boolean` | Sirf visibility chahiye |
| Ek writer, kai readers (heartbeat, progress, latest price) | `volatile` | Single writer = koi lost update nahi |
| Kai threads ek counter badhayein | `AtomicInteger`/`AtomicLong`; bahut contention pe `LongAdder` | Atomic read-modify-write, lock-free |
| "Sirf tab badlo jab value abhi bhi X ho" (ek variable) | `compareAndSet` / `updateAndGet` | CAS |
| Immutable snapshot swap (config reload) | `volatile` reference; kai writers hon toh `AtomicReference` | Safe publication |
| Kai fields ek saath consistent (`balance` + `history`, `low <= high`) | `synchronized` / `ReentrantLock` | Invariant kai variables pe hai |
| Kisi condition ka intezaar | `BlockingQueue`, `wait`/`notify`, `Condition`, `CountDownLatch` | Volatile spin CPU jalata hai |
| Lazy singleton | Holder idiom / enum | JVM ka class init lock |

Properties side by side:

| | `volatile` | `synchronized` | `AtomicInteger` |
|---|---|---|---|
| Visibility + ordering | ✓ | ✓ | ✓ |
| `count++` jaisa compound action | ✗ | ✓ | ✓ (`incrementAndGet`) |
| Kai variables ek saath | ✗ | ✓ | ✗ (ek variable) |
| Thread block hota hai? | Kabhi nahi | Haan, contention pe | Nahi (lock-free) |
| Condition ka intezaar | ✗ | ✓ (`wait`/`notify`) | ✗ |
| Cost | Sabse sasta | Uncontended sasta, contention pe mehenga | Sasta; heavy contention pe CAS retries |

Atomics aur CAS ka andar ka kaam [chapter 5](#/topic/mt-05) mein.

### VarHandle: acquire/release (advanced, optional)

Java 9 ka `java.lang.invoke.VarHandle` kisi field ya array element pe alag-alag strength ke access modes deta hai: **plain** (normal field jaisa), **opaque** (sirf us ek variable ke liye ordering, baaki memory ke liye kuch nahi), **release/acquire** (`setRelease`/`getAcquire`: piggybacking wali one-way guarantee, release se pehle ke writes us acquire reader ko dikhte hain jo released value dekhe), aur **volatile** (`setVolatile`/`getVolatile`, saath mein volatiles ka total order). Release/acquire volatile se halka hai: upar wala (0,0) Dekker-style result isme allowed hai, kyunki store ke baad wala load aage nikal sakta hai. Atomic classes mein bhi yahi methods hain (`setRelease`, `getAcquire`, `getPlain`; purana `lazySet` ab `setRelease` jaisa documented hai). App code ke liye `volatile` aur atomics kaafi hain; ye modes library aur high-performance code ke liye hain, aur galat use pe bugs aur bhi subtle ho jaate hain.

```java
import java.lang.invoke.*;

public class ReleaseAcquire {
    private int payload;                                   // plain field
    private boolean ready;                                 // accessed only through READY
    private static final VarHandle READY;

    static {
        try {
            READY = MethodHandles.lookup().findVarHandle(ReleaseAcquire.class, "ready", boolean.class);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    void publish(int value) {
        payload = value;
        READY.setRelease(this, true);                      // release: earlier writes stay above it
    }

    int awaitPayload() {
        while (!(boolean) READY.getAcquire(this)) {        // acquire: later reads stay below it
            Thread.onSpinWait();
        }
        return payload;
    }

    public static void main(String[] args) throws Exception {
        ReleaseAcquire box = new ReleaseAcquire();
        Thread reader = new Thread(() -> System.out.println("payload = " + box.awaitPayload()));
        reader.start();
        Thread.sleep(50);
        box.publish(42);
        reader.join();
        // payload = 42
    }
}
```

## Interview traps: "kya ho sakta hai?"

Pehle khud socho, phir answer padho. Visibility aur reordering bugs JIT, CPU aur timing pe depend karte hain; neeche jo outputs hain woh mere runs ke samples hain, guarantee nahi.

### Trap 1: single writer, volatile counter

```java
public class VTrap1 {
    private volatile long processed;            // written ONLY by the single worker thread

    void onBatchDone(int n) {                   // called only from the worker thread
        processed += n;
    }

    long processed() {                          // called from many dashboard threads
        return processed;
    }
}
```

**Answer: is design mein safe hai.** Sirf ek thread likhta hai, toh `processed += n` ka read-modify-write kisi doosre writer se nahi takrata, aur readers ko volatile read se recent poora `long` dikhta hai (tearing bhi nahi). Jis din doosra thread bhi `onBatchDone` call karega, `VolatileCounter` jaise updates khone lagenge; ye assumption comment mein likho, ya seedha `AtomicLong`/`LongAdder` lo.

### Trap 2: loop mein `sleep` daal diya, ab toh rukega?

```java
public class VTrap2 {
    static boolean done;                         // not volatile

    public static void main(String[] args) throws Exception {
        Thread worker = new Thread(() -> {
            int polls = 0;
            while (!done) {
                polls++;
                try { Thread.sleep(1); } catch (InterruptedException e) { return; }
            }
            System.out.println("worker stopped after " + polls + " polls");
        });
        worker.setDaemon(true);
        worker.start();
        Thread.sleep(1000);
        done = true;
        worker.join(2000);
        System.out.println("worker alive after 2s: " + worker.isAlive());
    }
}
```

**Answer: JMM ke hisaab se loop ka kabhi na rukna bhi allowed hai.** JLS 17.3 mein lagbhag yahi example hai: `Thread.sleep` aur `Thread.yield` ka koi synchronization semantics nahi, aur compiler `done` ko ek baar padh ke reuse kar sakta hai. Mere chaaron runs mein HotSpot ne 1 second ke andar loop rok diya (663 se 797 polls, `worker alive after 2s: false`), kyunki is JIT ne yahan har iteration mein field dobara padha. Ye implementation ki marzi hai, spec ka promise nahi. Fix: `volatile boolean done`, ya behtar, interrupt.

### Trap 3: volatile write pehle, data baad mein

```java
public class VTrap3 {
    static int data;                                 // plain
    static volatile boolean ready;

    static int loadFromDb() throws InterruptedException {
        Thread.sleep(50);                            // pretend this is a slow query
        return 42;
    }

    public static void main(String[] args) throws Exception {
        Thread reader = new Thread(() -> {
            while (!ready) Thread.onSpinWait();
            System.out.println("reader sees data = " + data);
        });
        reader.start();
        Thread.sleep(100);
        ready = true;                                // volatile write FIRST
        data = loadFromDb();                         // plain write AFTER it: not published by 'ready'
        reader.join();
    }
}
```

**Answer: `reader sees data = 0` (mere chaaron runs mein).** Volatile write sirf apne **pehle** ke writes publish karta hai. Slow `loadFromDb()` ne window bada kiya; bina delay ke mere runs mein 42 aaya, par JMM tab bhi 0 allow karta hai, woh sirf timing ka luck tha. Fix: pehle data, aakhir mein flag.

### Trap 4: DCL bina `volatile`

Upar wala `BrokenSingleton`. Do threads pehli baar ek saath `getInstance().timeoutMs()` call karte hain. Kya ho sakta hai?

**Answer: dono ko same instance milega, par jo thread lock ke bina fast path se nikla, use `timeoutMs = 0` (aur `region = null`) dikhna allowed hai.** Reference publish aur constructor ke writes ke beech uske liye koi happens-before nahi. Do instances nahi bante (doosra check lock ke andar hai); problem half-built object ki hai. Fix: `private static volatile`, ya holder idiom/enum.

### Trap 5: volatile array

```java
public class VTrap5 {
    static volatile int[] scores = new int[3];

    static void writer() { scores[0] = 100; }     // thread A
    static int reader() { return scores[0]; }     // thread B, later
}
```

**Answer: B ko 100 dikhne ki koi guarantee nahi.** `volatile` sirf reference variable `scores` pe hai, elements pe nahi. `scores[0] = 100` = `scores` ka volatile **read** + element ka plain write; koi volatile **write** hua hi nahi, toh koi happens-before edge nahi. Fix: `AtomicIntegerArray` (har element ka `get`/`set` volatile jaisa, plus `incrementAndGet(i)`), ya `MethodHandles.arrayElementVarHandle(int[].class)`. Yahi baat volatile reference wale object ke fields pe bhi lagu hai.

### Trap 6: volatile `ArrayList`

```java
import java.util.*;

public class VTrap6 {
    static volatile List<Integer> list = new ArrayList<>();   // volatile reference, plain ArrayList

    public static void main(String[] args) throws Exception {
        Runnable adder = () -> {
            try {
                for (int i = 0; i < 100_000; i++) list.add(i);
            } catch (RuntimeException e) {
                System.out.println(Thread.currentThread().getName() + " crashed: " + e);
            }
        };
        Thread t1 = new Thread(adder, "t1"), t2 = new Thread(adder, "t2");
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println("size = " + list.size() + " (expected 200000)");
    }
}
```

**Answer: size 200000 se kam, aur kabhi `ArrayIndexOutOfBoundsException`.** Mere chhe runs mein size 124203, 100118, 120398, 124859, 121639, 100808; do runs mein ek thread `ArrayIndexOutOfBoundsException: Index 447 out of bounds for length 366` jaisi exception se crash hua. `volatile` reference ko cover karta hai; `ArrayList.add` ke andar ka `size` update aur array resize plain hain aur race karte hain. Fix: `Collections.synchronizedList`, read-heavy ho toh `CopyOnWriteArrayList`, ya `ConcurrentLinkedQueue` ([chapter 9](#/topic/mt-09)).

### Trap 7: `final` vs non-final field, racy publication

```java
public class VTrap7 {
    static VTrap7 shared;                 // plain static field: racy publication
    final int x;
    int y;

    VTrap7() {
        x = 3;
        y = 4;
    }

    static void writer() { shared = new VTrap7(); }     // thread A

    static void reader() {                              // thread B
        VTrap7 s = shared;
        if (s != null) {
            int i = s.x;                  // ?
            int j = s.y;                  // ?
            System.out.println(i + " " + j);
        }
    }
}
```

**Answer: `s.x` hamesha 3 hai; `s.y` 4 ya 0 kuch bhi ho sakta hai.** Ye lagbhag JLS 17.5 ka apna example hai. `final` field ka freeze rule reference racy tareeqe se milne pe bhi kaam karta hai; non-final `y` ke liye koi edge nahi. Ye bhi yaad rakho ki B ko `shared` khud `null` hi dikhta rahe, ye bhi allowed hai. Fix: `y` bhi `final`, ya `shared` ko `volatile` karo.

::: card
@q Java Memory Model (JMM) kya hai?
@a JLS chapter 17 mein defined contract (Java 5 mein JSR-133 se), jo batata hai ki ek thread ke writes doosre threads ko kab dikhne chahiye. JVM, JIT aur CPU reorder/cache kar sakte hain, par agar program correctly synchronized hai (koi data race nahi), toh har execution sequentially consistent dikhega. Programmer ka kaam: happens-before edges se data races hatana.
:::

::: card
@q Happens-before ka matlab kya hai? Kya ye time order hai?
@a A happens-before B = A tak ke saare writes B ko dikhne ki guarantee, aur koi reordering ise nahi tod sakti. Ye wall-clock order nahi hai: A pehle hua par beech mein edge nahi, toh B ko A ka write dikhne ki koi guarantee nahi. Edges aate hain program order, unlock → lock, volatile write → read, `start()`, `join()`, interrupt, aur j.u.c classes se; aur transitive hote hain.
:::

::: card
@q Happens-before ke main rules batao.
@a Program order (same thread); monitor unlock → usi monitor ka agla lock; volatile write → usi field ka baad wala read; `t.start()` → `t` ke actions; `t` ke actions → `t.join()` ka return; `interrupt()` → interrupt detect hona; constructor end → `final` fields ki visibility; j.u.c: queue put → take, `submit` → task run, task → `future.get()`, `countDown` → `await`. Aur transitivity: A hb B, B hb C → A hb C.
:::

::: card
@q Data race aur race condition mein kya farak hai?
@a Data race: same variable pe do accesses, kam se kam ek write, aur beech mein happens-before nahi (memory model ka concept). Race condition: result timing pe depend kare (logic bug). Atomics ke saath bhi check-then-act race condition ho sakti hai bina data race ke; aur kuch data races benign hoti hain, jaise `String.hashCode()` ka racy cache. Practically: data race ko bug maano.
:::

::: card
@q Visibility problem hoti kyun hai?
@a Do wajah: (1) hardware: core ka write pehle store buffer mein jaata hai aur doosre cores ko der se dikhta hai, aur weak CPUs (ARM) loads/stores reorder karte hain; (2) compiler/JIT: plain field ko register mein rakhna, loop se bahar hoist karna, independent statements reorder karna. Sab single-thread ke hisaab se legal hai. Stop-flag hang aksar JIT hoisting hota hai: `-Xint` pe woh loop ruk jaata hai.
:::

::: card
@q `volatile` kya guarantee karta hai, aur kya nahi?
@a Deta hai: visibility (read latest write dekhta hai), ordering (write = release: pehle ke accesses neeche nahi jaate; read = acquire: baad ke upar nahi aate; volatiles ka ek total order), aur `long`/`double` ke single read/write ki atomicity. Nahi deta: compound actions ki atomicity (`count++`, `flag = !flag`), kai variables ka invariant, ya intezaar/blocking.
:::

::: card
@q `volatile int count; count++` thread-safe kyun nahi hai?
@a `count++` teen steps hai: read, add, write. Volatile har read ko latest value dikhata hai, par read aur write ke beech doosra thread bhi same value padh ke likh sakta hai, toh update kho jaata hai. Fix: `AtomicInteger.incrementAndGet()`, high contention pe `LongAdder`, ya `synchronized`. Exception: agar sirf ek hi thread likhta hai (single writer), toh safe hai.
:::

::: card
@q `volatile` kab use karna chahiye?
@a Teen classic cases: (1) status flag jo ek thread set kare aur baaki padhein (`running`, `shutdownRequested`); (2) single writer, many readers value (heartbeat, progress); (3) immutable object ka reference publish/swap karna (config reload). Compound updates, multi-variable invariants ya waiting ke liye nahi.
:::

::: card
@q "volatile main memory se padhta hai, cache se nahi": sahi hai?
@a Intuition ke liye chalta hai, technically galat. Modern CPU caches coherent hain aur volatile cache bypass nahi karta. Asal mein JIT volatile access ko register mein cache/hoist/reorder nahi karta aur zaroorat pe memory barriers lagata hai. Precise answer: volatile write usi variable ke baad wale read se happens-before hai.
:::

::: card
@q Piggybacking kya hai?
@a Transitivity ka use: writer pehle plain fields likhe, phir volatile write kare; reader pehle wahi volatile padhe aur naya value dekhe, phir plain fields padhe. Plain writes → volatile write → volatile read → plain reads ki chain se plain fields bhi dikhne lagte hain. Shart: plain writes volatile write se pehle hon aur baad mein badlein nahi. Executor submit, `BlockingQueue`, `CountDownLatch` sab isi tarah data publish karte hain.
:::

::: card
@q Safe publication ke tareeke kaunse hain?
@a Properly constructed object ka reference: (1) static initializer se set karo (class init lock); (2) `volatile` field ya `AtomicReference` mein rakho; (3) kisi properly constructed object ke `final` field mein rakho; (4) lock se guarded field mein rakho, ya thread-safe collection/queue mein daalo. Immutable objects data race se bhi fields sahi dikhate hain; mutable objects ko safe publication ke baad bhi har access pe sync chahiye.
:::

::: card
@q `final` fields ki JMM guarantee kya hai?
@a Constructor khatam hone ke baad jo bhi thread object ka reference dekhe, use `final` fields (aur unse reachable objects, constructor end ke state tak) initialized dikhenge, chahe reference data race se mila ho. Non-final fields pe ye guarantee nahi. Do shartein: constructor mein `this` escape na ho, aur reference ki khud ki visibility alag se pakki karni padegi.
:::

::: card
@q `this` escape kya hai aur kaise bachoge?
@a Constructor khatam hone se pehle `this` doosre thread tak pahunch jaana: constructor mein listener register karna, lambda/inner class jo `this` capture kare, thread start karna, ya `this` ko shared field/collection mein daalna. Doosra thread adha bana object dekh sakta hai, `final` fields ki guarantee bhi gayi. Fix: private constructor sirf fields set kare; registration ya `start()` static factory mein, construction ke baad.
:::

::: card
@q Double-checked locking mein `volatile` kyun zaroori hai?
@a `instance = new X()` = allocate + constructor + reference publish. Pehla check bina lock ke hota hai, toh reader aur writer ke beech happens-before nahi; reorder ki wajah se reader ko non-null reference ke saath default-valued fields dikh sakte hain. `volatile` write release hai aur read acquire, toh non-null dekhne wale ko poora constructed object dikhta hai. Ye fix Java 5 ke JMM se valid hai.
:::

::: card
@q Holder class idiom aur enum singleton kyun behtar hain?
@a Holder: nested static class ka `static final INSTANCE` tab banta hai jab pehli baar access ho (lazy), aur JVM class initialization ek lock ke andar exactly once karta hai, toh bina `volatile`/`synchronized` ke thread-safe. Enum: JVM ek hi instance guarantee karta hai, serialization naya instance nahi banata, reflection se enum constructor call nahi hota. Limitation: enum class extend nahi kar sakta.
:::

::: card
@q 64-bit `long`/`double` tearing kya hai?
@a JLS 17.7 ke hisaab se non-volatile `long`/`double` ka write do 32-bit writes maana ja sakta hai, toh racy reader ko aadha purana aadha naya value dikh sakta hai. `volatile long/double` ke reads/writes hamesha atomic hain; references hamesha atomic. 64-bit HotSpot pe practically tearing nahi dikhti, par spec guarantee nahi deta, toh shared `long` ko `volatile`/`AtomicLong`/lock se guard karo.
:::

::: card
@q `volatile int[]` ya `volatile List` se elements thread-safe ho jaate hain?
@a Nahi. Volatile sirf reference variable pe hai. `arr[0] = 1` = reference ka volatile read + element ka plain write, koi volatile write nahi, toh koi happens-before nahi. `volatile ArrayList` pe do threads `add` karein toh size galat aur `ArrayIndexOutOfBoundsException` tak aata hai. Fix: `AtomicIntegerArray`, `ConcurrentHashMap`/`CopyOnWriteArrayList`/synchronized collection, ya lock.
:::

::: card
@q Loop mein `Thread.sleep()` daalne se non-volatile flag ki visibility aa jaati hai?
@a Nahi. JLS 17.3 saaf kehta hai ki `Thread.sleep` aur `Thread.yield` ka koi synchronization semantics nahi; compiler field ko ek baar padh ke reuse kar sakta hai. HotSpot pe aksar chal jaata hai, par woh implementation detail hai. Flag `volatile` karo, ya interrupt use karo.
:::

::: card
@q `volatile`, `synchronized` aur `AtomicInteger` mein kab kya chunoge?
@a Sirf visibility (flag, single writer value, immutable snapshot swap): `volatile`. Ek variable pe atomic update (counter, CAS): `AtomicInteger`/`AtomicReference`, heavy counting pe `LongAdder`. Kai variables ka invariant, check-then-act across fields, ya condition ka intezaar: `synchronized`/`ReentrantLock`. Volatile kabhi block nahi karta, atomics lock-free hain, lock contention pe threads block karta hai.
:::

::: card
@q VarHandle ke acquire/release modes kya hain?
@a Java 9 ka `VarHandle` field/array element pe access modes deta hai: plain, opaque, acquire/release (`getAcquire`/`setRelease`) aur volatile. Release write se pehle ke writes us acquire read ko dikhte hain jo woh value dekhe (piggybacking jaisa), par volatiles wala total order nahi milta, toh Dekker-style (0,0) allowed hai. Atomic classes mein bhi `setRelease`/`getAcquire` hain. App code mein volatile/atomics kaafi hain.
:::

::: quiz
@q Do threads ek `volatile int count` pe 10 lakh baar `count++` karte hain. Final value?
@options
- Hamesha 2000000, kyunki volatile har write sabko dikhata hai
- Aksar 2000000 se kam, kyunki `count++` atomic nahi hai
- Hamesha 1000000
- Compile error: volatile pe `++` allowed nahi
@answer 2
@explain Volatile visibility aur ordering deta hai, atomicity nahi. `count++` read-add-write hai; do threads same value padh ke likhein toh update kho jaata hai. Fix: `AtomicInteger` ya `synchronized`.
:::

::: quiz
@q Writer: `data = 42; ready = true;` (sirf `ready` volatile hai). Reader: `if (ready) System.out.println(data);`. Reader ne `ready == true` dekha. Kya print hoga?
@options
- 42 ya 0, koi guarantee nahi kyunki `data` volatile nahi
- Hamesha 42
- Hamesha 0
- `IllegalMonitorStateException`
@answer 2
@explain Piggybacking: `data` ka write program order mein volatile write se pehle hai, volatile write us read se happens-before hai jisne `true` dekha, aur transitivity se `data = 42` reader ko dikhega.
:::

::: quiz
@q Inme se kaun happens-before edge **nahi** banata?
@options
- `t.start()` call aur `t` ke andar ka code
- Thread `t` ke actions aur `t.join()` ka return
- `Thread.sleep()` se pehle ke writes aur kisi doosre thread ke reads
- Volatile write aur usi field ka baad wala read
@answer 3
@explain JLS 17.3: `Thread.sleep` aur `Thread.yield` ka koi synchronization semantics nahi. Start, join aur volatile write → read sab happens-before rules hain.
:::

::: quiz
@q Double-checked locking bina `volatile` ke. Sabse realistic problem kya hai?
```java nocheck
if (instance == null) {
    synchronized (Single.class) {
        if (instance == null) instance = new Single();
    }
}
return instance;
```
@options
- Do alag instances ban jaayenge
- Deadlock
- Lock ke bina padhne wale thread ko non-null reference mil sakta hai jiske fields abhi default values pe hain
- Compile error
@answer 3
@explain Doosra check lock ke andar hai, toh do instances nahi bante. Par fast path pe reader aur writer ke beech happens-before nahi, toh reference ka publish constructor ke writes se pehle dikh sakta hai: half-built object. Fix: `volatile`, ya holder idiom.
:::

::: quiz
@q `static volatile int[] arr = new int[10];` Thread A `arr[3] = 7;` karta hai. Thread B baad mein `arr[3]` padhta hai. Sahi statement?
@options
- B ko 7 dikhna guaranteed hai, kyunki array volatile hai
- B ko 7 dikhne ki koi guarantee nahi; volatile sirf reference pe hai, elements pe nahi
- Ye compile nahi hoga
- `arr[3] = 7` ek volatile write hai
@answer 2
@explain `arr[3] = 7` = `arr` ka volatile read + element ka plain write. Koi volatile write nahi, toh happens-before nahi. Element-level guarantee ke liye `AtomicIntegerArray` ya VarHandle use karo.
:::

::: quiz
@q Holder class idiom (`private static class Holder { static final X INSTANCE = new X(); }`) thread-safe kyun hai?
@options
- Kyunki `INSTANCE` `final` hai, aur `final` sab kuch synchronize karta hai
- Kyunki JVM class initialization ek lock ke andar exactly once karta hai, aur `Holder` pehli baar access pe hi initialize hoti hai
- Kyunki nested classes hamesha `volatile` hoti hain
- Ye thread-safe nahi hai, `synchronized` lagana padega
@answer 2
@explain JLS 12.4: class pehle active use pe initialize hoti hai, aur initialization procedure ek lock use karta hai, toh instance ek hi baar banta hai aur sab threads ko poora bana dikhta hai. Lazy bhi, thread-safe bhi.
:::

::: quiz
@q Object ke fields: `final int x` aur `int y`, dono constructor mein set. Reference ek plain static field se (data race ke saath) doosre thread tak pahuncha, aur us thread ne non-null reference dekha. Kya guaranteed hai?
@options
- `x` aur `y` dono initialized dikhenge
- Sirf `x` initialized dikhna guaranteed hai; `y` 0 ho sakta hai
- Sirf `y` guaranteed hai
- Dono 0 ho sakte hain
@answer 2
@explain JLS 17.5: final fields ki initialized values har us thread ko dikhti hain jo constructor ke baad reference dekhe, chahe reference racy tareeqe se mila ho (agar `this` escape na hua ho). Non-final `y` ke liye koi guarantee nahi.
:::

::: quiz
@q `boolean stop` (non-volatile) pe `while (!stop) { }` loop chal raha hai, aur doosra thread `stop = true` set karta hai. JMM kya kehta hai?
@options
- Loop turant rukega
- Loop kabhi nahi rukega, ye guaranteed hai
- Loop ke rukne ki koi guarantee nahi; JIT read ko loop ke bahar hoist kar sakta hai
- Compile error
@answer 3
@explain Plain read ko doosre thread ka write kabhi na dikhna allowed hai, par zaroori nahi. HotSpot C2 aksar read hoist kar deta hai aur loop atak jaata hai, par ye guarantee nahi. Fix: `volatile boolean stop`.
:::
