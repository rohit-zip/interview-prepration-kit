# Atomics & CAS

[Chapter 3](#/topic/mt-03) mein `volatile int count` pe do threads ne `count++` kiya aur updates kho gaye: `volatile` visibility aur ordering deta hai, atomicity nahi. Wahan fix ek line mein tha: `AtomicInteger`. Is chapter mein uske andar jhaankte hain: **compare-and-swap (CAS)**, haath se likha CAS loop, `Atomic*` API, **ABA problem**, `LongAdder`, do lock-free structures, `VarHandle`, `ConcurrentHashMap` ka CAS, decision table aur 7 traps. "AtomicInteger bina lock ke thread-safe kaise?" ka one-word jawab "CAS" sab dete hain; retry loop, ABA aur contention tak baat le jaoge toh interviewer ko farak dikhega.

## `volatile` ke baad bhi `count++` kyun tootta hai

`count++` teen kaam hai: read, add, write. `volatile` har read ko latest value dikhata hai, par read aur write ke beech doosra thread wahi value padh ke apna write kar sakta hai. Dono `+1` likhte hain, ek update gaya. Ise theek karne ke do raaste hain:

- **Pessimistic (lock)**: "Conflict hoga hi, pehle darwaza band karo." `synchronized` ya `ReentrantLock`: ek thread andar, baaki BLOCKED/WAITING ([chapter 2](#/topic/mt-02)).
- **Optimistic (CAS)**: "Conflict kam hoga, kaam karo aur end mein check karo." Value padho, naya value nikaalo, aur likho **sirf tab** jab value abhi bhi wahi ho jo tumne padhi thi. Nahi hai toh dobara try.

::: tip
Optimistic wala pattern tum pehle se jaante ho: JPA ka `@Version`. Hibernate update aisa bhejta hai: `UPDATE inventory SET qty = 4, version = 8 WHERE id = 1 AND version = 7`. Agar 0 rows update hue, matlab beech mein kisi aur ne row badal di; Spring `ObjectOptimisticLockingFailureException` deta hai aur tum retry karte ho. CAS bilkul yahi hai, bas ek memory location pe, ek CPU instruction mein.
:::

## Compare-and-swap: hardware ka ek instruction

### CAS ka contract

CAS teen cheezein leta hai: memory location `V`, expected value `A`, new value `B`. Ye poora kaam **atomically** hota hai, beech mein koi aur thread nahi ghus sakta:

```text
CAS(V, A, B):
    if (V currently holds A) { V = B; return true }    // swap happened
    else                     { return false }           // somebody changed V: nothing written
```

Teen baatein jo isse lock se alag banati hain:

1. **Koi lock nahi pakda jaata.** CAS fail hua toh thread block nahi hota, bas `false` milta hai. Aage kya karna hai (retry, give up, kuch aur), tum decide karte ho.
2. **Fail hona error nahi, information hai**: "tumhari padhi hui value purani ho chuki hai."
3. **Memory effects volatile jaise.** Java ka `compareAndSet` ek volatile read + volatile write ki tarah behave karta hai (javadoc `VarHandle#compareAndSet` ka reference deta hai). Successful CAS se pehle ke writes us thread ko dikhte hain jo baad mein value padhe. Atomics ko alag se `volatile` nahi chahiye.

### CPU mein: `LOCK CMPXCHG` aur LL/SC

- **x86**: `LOCK CMPXCHG` ek instruction hai. `LOCK` prefix us cache line ko operation ke dauraan core ke paas exclusive rakhta hai, toh koi doosra core beech mein likh nahi sakta.
- **ARM (LL/SC)**: load-linked / store-conditional, ARM pe `LDXR`/`STXR`. Load-exclusive value padhta hai aur location ko "watch" karta hai; store-exclusive tabhi likhta hai jab beech mein kisi ne use chhua na ho. Ye **spuriously** bhi fail ho sakta hai (value same, par beech mein context switch hua), isiliye Java mein `weakCompareAndSet*` methods hain jo sirf loop ke andar use hote hain.
- **ARMv8.1 LSE** (Apple M-series, AWS Graviton2 aur aage): seedha `CAS` aur `LDADD` (atomic add) instructions. HotSpot available hone pe inhe use karta hai; mere M3 Pro pe `-XX:+UseLSE` default `true` hai.

Ek detail jo kam log jaante hain: `AtomicInteger.incrementAndGet()` andar `Unsafe.getAndAddInt` call karta hai, jiska Java source ek CAS loop hai (`weakCompareAndSetInt` ka loop). Par `getAndAddInt` `@IntrinsicCandidate` hai: JIT compile hone ke baad HotSpot use seedha hardware atomic add se badal deta hai (x86 pe `LOCK XADD`, LSE wale ARM pe `LDADD`). Yaani `incrementAndGet` mein software retry loop hota hi nahi; `updateAndGet(lambda)` mein hota hai.

### CAS retry loop haath se

Har CAS-based algorithm ka dhaancha ek hi hai: **read → compute → compareAndSet, fail ho toh fresh value ke saath dobara.** Ye counter failed attempts bhi ginta hai, taaki contention dikhe:

```java
import java.util.concurrent.atomic.*;

public class CasCounter {
    private final AtomicLong value = new AtomicLong();

    // Hand-written CAS loop: read -> compute -> compareAndSet, retry on failure.
    // Returns how many CAS attempts failed, so we can see contention.
    long incrementCountingFailures() {
        long failures = 0;
        while (true) {
            long current = value.get();                  // 1. read
            long next = current + 1;                     // 2. compute (no lock held)
            if (value.compareAndSet(current, next)) {    // 3. swap only if nobody changed it meanwhile
                return failures;
            }
            failures++;                                  // someone else won the race: retry with a fresh value
        }
    }

    static void run(int threads, int perThread) throws InterruptedException {
        CasCounter counter = new CasCounter();
        long[] failures = new long[threads];             // one slot per thread: no shared writes while counting
        Thread[] workers = new Thread[threads];
        for (int t = 0; t < threads; t++) {
            int id = t;
            workers[t] = new Thread(() -> {
                long f = 0;
                for (int i = 0; i < perThread; i++) f += counter.incrementCountingFailures();
                failures[id] = f;
            });
            workers[t].start();
        }
        long totalFailures = 0;
        for (int t = 0; t < threads; t++) {
            workers[t].join();                           // join makes failures[t] visible to main
            totalFailures += failures[t];
        }
        System.out.printf("threads=%d  value=%,d  failed CAS attempts=%,d%n",
                threads, counter.value.get(), totalFailures);
    }

    public static void main(String[] args) throws Exception {
        for (int threads : new int[] {1, 2, 4, 8}) {
            run(threads, 1_000_000);
        }
    }
}
```

Sample output (JDK 25, Apple M3 Pro; failures ki ginti har run mein alag):

```text
threads=1  value=1,000,000  failed CAS attempts=0
threads=2  value=2,000,000  failed CAS attempts=524,295
threads=4  value=4,000,000  failed CAS attempts=3,117,261
threads=8  value=8,000,000  failed CAS attempts=15,989,700
```

```mermaid
flowchart TD
    A["current = value.get()"] --> B["next = f(current)"]
    B --> C{"compareAndSet(current, next)?"}
    C -->|true| D["done"]
    C -->|"false: kisi aur ne badal diya"| A
```

Value har baar sahi aayi: koi update nahi khoya. Par 8 threads pe mere chaar runs mein 1.0 se 3.1 crore failed attempts aaye, yaani har successful increment ke peeche 1 se 4 bekaar koshishein. Failed CAS bhi CPU khaata hai aur cache line ko apne core pe kheenchta hai. Isi ko **contention** kehte hain; iska ilaaj `LongAdder` aage hai.

Do common galtiyan: (1) loop ke andar value **dobara padhna** bhool jaana: purane `current` se CAS hamesha fail, infinite loop; (2) compute step mein side effect, jo har retry pe dobara chalega.

### Blocking vs lock-free vs wait-free

Ye teen "progress guarantees" hain. Interview mein definitions seedhe puchhe jaate hain:

| Guarantee | Plain words mein | Example |
|---|---|---|
| Blocking | Lock pakadne wala thread ruk gaya (preempt hua, page fault, lambi I/O), toh uske peeche wale sab ruke. Deadlock possible. | `synchronized`, `ReentrantLock` |
| Lock-free | Kisi bhi waqt **kam se kam ek** thread aage badhta hai. Kisi ek thread ka CAS baar-baar haar sakta hai (theory mein starvation), par system kabhi atakta nahi. | CAS retry loop, Treiber stack, `ConcurrentLinkedQueue` |
| Wait-free | **Har** thread bounded steps mein apna kaam poora karta hai, baaki threads kuch bhi karein. Sabse strong, sabse rare. | Plain volatile read (`get()`), hardware atomic add jaise `LOCK XADD` |

Lock-free ka asli fayda speed nahi, **resilience** hai: beech mein koi thread so jaaye toh kisi ko nahi rokta, kyunki usne kuch pakda hi nahi. Aur lock-free ka matlab "contention free" nahi; upar ka output dekh lo.

::: interview
"`AtomicInteger` bina lock ke thread-safe kaise hai?" pe bolo: "Uska value ek `volatile` field hai, aur updates CAS se hote hain: current value padho, naya nikaalo, `compareAndSet(expected, new)` karo, jo hardware instruction (x86 pe `LOCK CMPXCHG`) se atomic hai. Fail hua toh kisi aur ne beech mein badla, fresh value ke saath retry. Koi thread block nahi hota, isliye ye lock-free hai. `incrementAndGet` ko JIT seedha atomic add instruction (`LOCK XADD`) bana deta hai. High contention mein retries aur cache line bouncing se slow hota hai; wahan `LongAdder`."
:::

## Atomic classes ka API

### Kaun si class kab

| Class | Kis kaam ki |
|---|---|
| `AtomicInteger`, `AtomicLong` | Counters, sequence/ID generator, gauges |
| `AtomicBoolean` | One-time flags: "init ek hi baar", "close ho chuka" |
| `AtomicReference<V>` | Immutable object ka reference atomically swap karna (config snapshot, state record) |
| `AtomicIntegerArray`, `AtomicLongArray`, `AtomicReferenceArray<E>` | Array ke har slot pe atomic operations |
| `AtomicIntegerFieldUpdater`, `AtomicLongFieldUpdater`, `AtomicReferenceFieldUpdater` | Kisi existing `volatile` field pe CAS, bina extra object |
| `AtomicStampedReference<V>`, `AtomicMarkableReference<V>` | ABA ke khilaaf: reference + stamp/mark ek saath |
| `LongAdder`, `LongAccumulator`, `DoubleAdder`, `DoubleAccumulator` | Heavy contention wale counters aur statistics |

### Methods ek nazar mein

| Method | Kya karta hai | Return |
|---|---|---|
| `get()` / `set(v)` | Volatile read / volatile write | value / void |
| `getAndIncrement()` / `incrementAndGet()` | +1 (`getAndAdd`/`addAndGet` kisi bhi delta ke liye) | purani / nayi value |
| `getAndSet(v)` | Naya value rakho | purani value |
| `compareAndSet(expected, new)` | CAS | `boolean` |
| `compareAndExchange(expected, new)` (Java 9) | CAS | "witness" value: jo asal mein mili |
| `getAndUpdate(f)` / `updateAndGet(f)` (Java 8) | `f(current)` ko CAS loop se lagao | purani / nayi |
| `getAndAccumulate(x, f)` / `accumulateAndGet(x, f)` (Java 8) | `f(current, x)` ko CAS loop se lagao | purani / nayi |
| `weakCompareAndSetPlain` / `weakCompareAndSetVolatile` (Java 9) | CAS jo spuriously fail ho sakta hai | `boolean` |

Naam ka pattern yaad rakho: **`getAndX` pehle ki value deta hai, `XAndGet` baad ki**, bilkul `i++` vs `++i` jaisa. Purana `weakCompareAndSet` Java 9 se deprecated hai; uski jagah `weakCompareAndSetPlain`. `setRelease`/`getAcquire`/`lazySet` [chapter 3](#/topic/mt-03) ke VarHandle section mein.

```java
import java.util.*;
import java.util.concurrent.atomic.*;

public class AtomicApiTour {
    record Limits(int maxUsers, int maxRps) { }               // immutable snapshot for AtomicReference

    public static void main(String[] args) {
        AtomicInteger n = new AtomicInteger(10);
        System.out.println(n.getAndIncrement());             // returns old value, then n = 11
        System.out.println(n.incrementAndGet());             // n = 12, returns new value
        System.out.println(n.addAndGet(5));                  // 17
        System.out.println(n.getAndUpdate(x -> x * 2));      // returns 17, n = 34
        System.out.println(n.updateAndGet(x -> x - 4));      // 30
        System.out.println(n.accumulateAndGet(50, Math::max)); // max(30, 50) = 50
        System.out.println(n.compareAndSet(50, 7));          // true: was 50, now 7
        System.out.println(n.compareAndSet(50, 9));          // false: it is 7, not 50; nothing changes
        System.out.println(n.compareAndExchange(7, 8));      // returns the witness value 7, n = 8
        System.out.println(n.compareAndExchange(7, 9));      // returns 8 (the actual value), no change

        AtomicBoolean started = new AtomicBoolean(false);
        for (int i = 0; i < 3; i++) {
            if (started.compareAndSet(false, true)) {        // exactly one caller wins
                System.out.println("init ran on attempt " + i);
            }
        }

        AtomicReference<Limits> limits = new AtomicReference<>(new Limits(100, 50));
        Limits updated = limits.updateAndGet(l -> new Limits(l.maxUsers(), l.maxRps() * 2)); // new object, no mutation
        System.out.println(updated);
    }
}
```

Output:

```text
10
12
17
17
30
50
true
false
7
8
init ran on attempt 0
Limits[maxUsers=100, maxRps=100]
```

`compareAndExchange` ka fayda: fail hone pe tumhe asal value bhi mil jaati hai, alag se `get()` nahi karna padta. `compareAndExchange(7, 9)` ne `8` diya, matlab "7 expect kiya tha, mila 8".

### Update function ka rule: side-effect-free

`updateAndGet` ke andar JDK 25 ka code ye hai:

```java nocheck
public final int updateAndGet(IntUnaryOperator updateFunction) {
    int prev = get(), next = 0;
    for (boolean haveNext = false;;) {
        if (!haveNext)
            next = updateFunction.applyAsInt(prev);
        if (weakCompareAndSetVolatile(prev, next))
            return next;
        haveNext = (prev == (prev = get()));
    }
}
```

Yahi hamara CAS loop hai. CAS haara aur value sach mein badal chuki thi, toh **tumhara lambda dobara chalega**, naye value ke saath. (`haveNext` ka trick: weak CAS spuriously fail hua par value wahi hai, toh lambda dobara nahi chalaate.) Javadoc saaf kehta hai: function side-effect-free hona chahiye, kyunki contention mein woh dobara apply ho sakta hai. Dekho kitni baar:

```java
import java.util.concurrent.atomic.*;

public class SideEffectRetry {
    static final AtomicLong balance = new AtomicLong();
    static final AtomicLong lambdaCalls = new AtomicLong();   // counts how often the update function ran

    public static void main(String[] args) throws Exception {
        int threads = 8, perThread = 100_000;
        Thread[] workers = new Thread[threads];
        for (int t = 0; t < threads; t++) {
            workers[t] = new Thread(() -> {
                for (int i = 0; i < perThread; i++) {
                    balance.updateAndGet(b -> {
                        lambdaCalls.incrementAndGet();        // SIDE EFFECT: imagine "send SMS" or "insert audit row"
                        return b + 1;
                    });
                }
            });
            workers[t].start();
        }
        for (Thread w : workers) w.join();
        System.out.println("successful updates = " + balance.get());
        System.out.println("lambda executions  = " + lambdaCalls.get());
    }
}
```

Sample output:

```text
successful updates = 800000
lambda executions  = 2691672
```

Paanch runs mein lambda 26.9 lakh se 38.8 lakh baar chala, jabki updates 8 lakh hi hue. Agar lambda SMS bhejta, toh har user ko teen-chaar SMS jaate.

::: warn
Update lambda (`updateAndGet`, `getAndUpdate`, `accumulateAndGet`, aur `LongAccumulator` ka function) ke rules: (1) sirf input value se naya value nikaalo: koi I/O, HTTP, DB, logging, metrics, shared collection mein `add`, kuch nahi; (2) jaldi khatam ho, kyunki lamba lambda = bada window = zyada retries; (3) exception phenkna theek hai: function CAS se **pehle** chalta hai, toh exception pe value nahi badalti aur exception caller tak jaata hai.
:::

### `AtomicBoolean` aur `AtomicReference` ke patterns

**Run once / idempotent close.** `if (!closed.compareAndSet(false, true)) return;` ke baad ka cleanup ek hi baar chalega, chahe 10 threads ek saath `close()` bulayein. `if (!closed.get()) closed.set(true);` mein do threads dono `false` padh sakte hain: check-then-act race (Trap 2).

**Immutable snapshot.** Kai fields ek saath atomically badalne hain? Unhe ek immutable record mein daalo aur `AtomicReference` se poora object swap karo, jaise upar `Limits`. Readers ko ya poora purana dikhega ya poora naya. Shart: object sach mein immutable ho; `ref.get().setMaxRps(200)` jaisa mutation `AtomicReference` ko bypass karta hai.

Ek baat yaad rakho: `AtomicReference` ka CAS references ko **`==` se** compare karta hai, `equals()` se nahi. Boxed `Integer` ke saath ye kaise kaatta hai, Trap 6 mein.

### Field updaters aur atomic arrays

Har `AtomicInteger` ek alag object hai (header + value + us tak pointer). Lakhon objects mein ek-ek counter chahiye (connection pool entries, cache nodes, buffers ke ref counts) toh ye memory bhaari padti hai. **Field updater** class ke ek `volatile` field pe hi CAS karta hai, aur updater khud `static final` hota hai, toh per-object kharcha sirf ek `int`:

```java
import java.util.*;
import java.util.concurrent.atomic.*;

public class UpdaterAndArray {
    static final class Connection {                          // imagine a pool with lakhs of these objects
        final String id;
        volatile int inFlight;                               // updater rule: volatile int, not static

        private static final AtomicIntegerFieldUpdater<Connection> IN_FLIGHT =
                AtomicIntegerFieldUpdater.newUpdater(Connection.class, "inFlight");

        Connection(String id) { this.id = id; }

        int acquire() { return IN_FLIGHT.incrementAndGet(this); }   // CAS on this object's field
        int release() { return IN_FLIGHT.decrementAndGet(this); }
    }

    public static void main(String[] args) throws Exception {
        Connection c = new Connection("db-1");
        AtomicIntegerArray latencyBuckets = new AtomicIntegerArray(4);    // <10ms, <50ms, <200ms, slower
        int[] samplesMs = {3, 47, 8, 120, 900, 15, 5};

        Thread[] ts = new Thread[4];
        for (int t = 0; t < ts.length; t++) {
            ts[t] = new Thread(() -> {
                for (int i = 0; i < 10_000; i++) {
                    c.acquire();
                    int ms = samplesMs[i % samplesMs.length];
                    int bucket = ms < 10 ? 0 : ms < 50 ? 1 : ms < 200 ? 2 : 3;
                    latencyBuckets.incrementAndGet(bucket);           // each slot is updated atomically
                    c.release();
                }
            });
            ts[t].start();
        }
        for (Thread t : ts) t.join();
        System.out.println(c.id + " inFlight = " + c.inFlight);
        System.out.println("latency buckets = " + latencyBuckets);
    }
}
```

Output (har run mein same):

```text
db-1 inFlight = 0
latency buckets = [17144, 11428, 5716, 5712]
```

Updater ke rules: field `volatile` ho (warna `newUpdater` pe `IllegalArgumentException: Must be volatile type`), `static` na ho, aur caller ko accessible ho. Caveat (javadoc): atomicity sirf **usi updater ke doosre calls** ke saath guaranteed hai; field pe seedha `inFlight++` likha toh woh bypass ho gaya.

**Atomic arrays** har slot ko `AtomicInteger` jaisa banate hain: `get(i)`/`set(i, v)` volatile semantics ke saath, plus `incrementAndGet(i)`, `compareAndSet(i, expect, update)`. [Chapter 3 ka Trap 5](#/topic/mt-03) yaad karo: `volatile int[]` mein sirf reference volatile hai, elements nahi. Per-element guarantee chahiye toh `AtomicIntegerArray`.

## ABA problem

CAS sirf ye check karta hai ki value **abhi** `A` hai ya nahi. Woh ye nahi jaanta ki beech mein value `A → B → A` ho chuki hai. Thread T1 ne `A` padha aur ruk gaya (preempt, GC pause). Doosre threads ne value `B` ki aur wapas `A`. T1 jaagta hai, CAS dekhta hai `A`, aur succeed ho jaata hai, jaise kuch hua hi nahi. Counter ke liye ye bilkul theek hai: 5 → 6 → 5 ke baad bhi "5 + 1" sahi hai. Problem tab hai jab "value same hai" ka matlab tumne "kuch nahi badla" maan liya ho.

### Lock-free stack mein ABA

Classic example: lock-free stack ka `pop()` top padhta hai (`A`), uska `next` padhta hai (`B`), aur `CAS(top, A, B)` karta hai. Agar nodes **recycle** hote hain (object pool, free list), toh ye hota hai:

| Step | Kaun | Kya kiya | Stack |
|---|---|---|---|
| 1 | T1 | `top = A`, `next = B` padha, phir ruk gaya | A → B → C |
| 2 | T2 | `pop()` → A | B → C |
| 3 | T2 | `pop()` → B, B pool mein wapas (`B.next = null`) | C |
| 4 | T2 | wahi node A dobara `push` kiya | A → C |
| 5 | T1 | `CAS(top, A, B)`: top abhi bhi A hai, toh **success** | B (C kho gaya) |

Neeche latches se yahi interleaving force kiya hai, taaki output har baar same aaye. Pehle plain `AtomicReference`, phir same interleaving `AtomicStampedReference` ke saath:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class AbaDemo {
    static final class Node {
        final String name;
        Node next;                                       // mutable on purpose: nodes get recycled
        Node(String name) { this.name = name; }
    }

    // ---------- Version 1: plain AtomicReference, compares only the reference ----------
    static final AtomicReference<Node> top = new AtomicReference<>();

    static void push(Node n) {                           // pushes an EXISTING node (object pool style)
        Node old;
        do {
            old = top.get();
            n.next = old;
        } while (!top.compareAndSet(old, n));
    }

    static Node pop() {
        Node old;
        do {
            old = top.get();
            if (old == null) return null;
        } while (!top.compareAndSet(old, old.next));
        return old;
    }

    // ---------- Version 2: AtomicStampedReference, compares reference AND stamp ----------
    static final AtomicStampedReference<Node> sTop = new AtomicStampedReference<>(null, 0);

    static void sPush(Node n) {
        int[] stamp = new int[1];
        Node old;
        do {
            old = sTop.get(stamp);                       // reads reference and stamp together
            n.next = old;
        } while (!sTop.compareAndSet(old, n, stamp[0], stamp[0] + 1));
    }

    static Node sPop() {
        int[] stamp = new int[1];
        Node old;
        do {
            old = sTop.get(stamp);
            if (old == null) return null;
        } while (!sTop.compareAndSet(old, old.next, stamp[0], stamp[0] + 1));
        return old;
    }

    static String dump(Node n) {
        List<String> names = new ArrayList<>();
        for (; n != null; n = n.next) names.add(n.name);
        return names.toString();
    }

    public static void main(String[] args) throws Exception {
        Node a = new Node("A"), b = new Node("B"), c = new Node("C");

        // ===== Broken run =====
        push(c); push(b); push(a);                       // stack: A -> B -> C
        CountDownLatch t1HasRead = new CountDownLatch(1), t1MayGo = new CountDownLatch(1);
        Thread t1 = new Thread(() -> {
            Node old = top.get();                        // sees A
            Node next = old.next;                        // sees B
            t1HasRead.countDown();
            try { t1MayGo.await(); } catch (InterruptedException e) { return; }  // "descheduled" here
            boolean ok = top.compareAndSet(old, next);   // top is A again, so this succeeds
            System.out.println("T1: CAS(A -> B) = " + ok);
        });
        t1.start();
        t1HasRead.await();
        Node x = pop();                                  // T2 pops A
        Node y = pop();                                  // T2 pops B
        y.next = null;                                   // B goes back to the pool and gets reused elsewhere
        push(x);                                         // T2 pushes the same node A back: stack A -> C
        System.out.println("T2: stack before T1 resumes = " + dump(top.get()));
        t1MayGo.countDown();
        t1.join();
        System.out.println("broken stack after T1 = " + dump(top.get()) + "   (C is lost, B was not even on the stack)");

        // ===== Same interleaving with a stamp =====
        a.next = b.next = c.next = null;
        sPush(c); sPush(b); sPush(a);
        CountDownLatch s1HasRead = new CountDownLatch(1), s1MayGo = new CountDownLatch(1);
        Thread s1 = new Thread(() -> {
            int[] stamp = new int[1];
            Node old = sTop.get(stamp);                  // sees A with stamp 3
            Node next = old.next;
            int seen = stamp[0];
            s1HasRead.countDown();
            try { s1MayGo.await(); } catch (InterruptedException e) { return; }
            boolean ok = sTop.compareAndSet(old, next, seen, seen + 1);
            System.out.println("T1: stamped CAS(A -> B, stamp " + seen + ") = " + ok
                    + ", current stamp = " + sTop.getStamp());
            if (!ok) System.out.println("T1: retried pop -> got " + sPop().name);
        });
        s1.start();
        s1HasRead.await();
        Node p = sPop(), q = sPop();
        q.next = null;
        sPush(p);
        s1MayGo.countDown();
        s1.join();
        System.out.println("stamped stack after T1 = " + dump(sTop.getReference()));
    }
}
```

Output (har run mein same, kyunki latches order fix karte hain):

```text
T2: stack before T1 resumes = [A, C]
T1: CAS(A -> B) = true
broken stack after T1 = [B]   (C is lost, B was not even on the stack)
T1: stamped CAS(A -> B, stamp 3) = false, current stamp = 6
T1: retried pop -> got A
stamped stack after T1 = [C]
```

Broken version mein T1 ne B ko top bana diya jo stack pe tha hi nahi (pool mein tha, kisi aur ke paas), aur C gaayab. Stamped version mein T1 ne stamp 3 dekha tha, beech ke teen operations ne use 6 kar diya, toh CAS fail hua aur retry ne sahi node A nikaala.

### Java ka GC kitna bachata hai

C/C++ mein ABA ka sabse khatarnak roop memory reuse hai: node A `free` hua, naya node usi address pe bana, pointer same, CAS pass. Java mein ye **nahi** ho sakta: jab tak T1 ke paas `old` ka reference hai, GC us node ko free nahi karega, aur `new Node()` kabhi purane zinda object ke `==` nahi hoga. Isliye har `push` pe naya node banane wala Treiber stack Java mein ABA-safe hai.

ABA Java mein bhi bachta hai do jagah:

1. **Object recycle karte ho** (pool, free list, node reuse), jaise upar.
2. **Value-ABA**: `AtomicInteger`/`AtomicReference` mein aisi values jahan "same value" ka matlab "kuch nahi hua" nahi hai. Balance 100 → 0 → 100, ya state `RUNNING → PAUSED → RUNNING`: "abhi bhi wahi hai toh kisi ne touch nahi kiya" galat hai. Enum constants aur cached `Integer` same object hote hain, toh reference compare bhi ise nahi pakadta.

### Fix: `AtomicStampedReference` aur `AtomicMarkableReference`

- **`AtomicStampedReference<V>`**: reference ke saath ek `int` stamp. Har successful update pe stamp badhao, toh CAS ko reference **aur** version dono match karne padte hain. JPA ka `@Version` yahi hai. Andar ek immutable `Pair(reference, stamp)` CAS hota hai, toh har update pe naya `Pair` allocate hota hai. `get(int[] stampHolder)` dono ek saath padhta hai; reference compare yahan bhi `==` se.
- **`AtomicMarkableReference<V>`**: stamp ki jagah ek `boolean` mark. Lock-free linked lists mein node ko "logically deleted" mark karne ke kaam aata hai. Version counting nahi karta, toh general ABA fix nahi.

Aksar sabse saaf fix design se aata hai: nodes recycle mat karo, ya `AtomicReference` mein immutable object rakho jisme apna `version` field ho.

## Contention: ek variable, bahut saare threads

### Slow kyun hota hai

CAS ya atomic add karne ke liye core ko us variable ki cache line **exclusive** chahiye (MESI jaise coherence protocol mein "M"/"E" state). 8 cores ek hi counter pe toot pade, toh woh cache line core se core bhaagti rehti hai (ping-pong) aur operations practically line mein lag jaate hain. Hardware atomic add (`LOCK XADD`, `LDADD`) mein retries nahi hote, phir bhi ye serialization hoti hai; CAS loop mein upar se failed attempts bhi. Threads badhao toh throughput flat nahi rehta, **gir** sakta hai.

Related bimari **false sharing**: do alag threads ke alag variables ek hi cache line (aksar 64 bytes) mein baithe hon, toh bhi line ping-pong karti hai. JDK ise apne internal `@Contended` annotation se padding daal ke rokta hai.

### `LongAdder`: counter ko cells mein baanto

`LongAdder` (Java 8) ka idea simple hai: ek hot variable ki jagah **kai variables**, har thread zyada tar apne wale ko badhaye, aur total chahiye toh sab jod lo.

- Shuru mein sirf ek `base` field. Contention nahi hai toh `add()` seedha `base` pe CAS karta hai.
- Pehli baar `base` pe CAS fail hua (contention ka signal), toh `Cell[]` table banti hai (size 2). Aur contention pe table double hoti hai, jab tak size CPUs ki ginti ke barabar ya usse badi power of two na ho jaaye.
- Har thread ka ek per-thread hash (probe) hota hai jo cell chunta hai. Us cell pe bhi CAS fail ho, toh thread ka probe re-hash hota hai, taaki threads alag cells pe phail jaayein.
- `Cell` class `@Contended` hai: har cell apni cache line pe, false sharing nahi.
- `sum()` = `base` + saare cells, ek-ek karke padhe gaye.

```mermaid
flowchart LR
    T1["Thread 1"] --> C0["Cell 0"]
    T2["Thread 2"] --> C1["Cell 1"]
    T3["Thread 3"] --> C2["Cell 2"]
    T4["Thread 4"] --> C3["Cell 3"]
    B["base"] --> S["sum() = base + saare cells"]
    C0 --> S
    C1 --> S
    C2 --> S
    C3 --> S
```

Keemat kya hai:

1. **`sum()` atomic snapshot nahi hai.** Javadoc: concurrent updates ke dauraan jo increments sum calculate hote waqt hue, woh shamil ho bhi sakte hain, nahi bhi. Updates ruk gaye hon (quiescent) tab hi exact. Aur `sum()` cells ki ginti jitna kaam karta hai, `AtomicLong.get()` jaisa ek read nahi.
2. **Koi `compareAndSet` nahi, `incrementAndGet` nahi.** `increment()` `void` return karta hai. "Meri increment ke baad value kya hai?" (ID generator, sequence number) ya "limit cross toh nahi hua?" (rate limiter) iske bas ka nahi.
3. **Memory zyada**: har cell padded hai.
4. `sum()` phir `reset()` alag-alag call kiye toh beech ke increments kho sakte hain. Javadoc `sumThenReset()` ko bhi quiescent points ke liye hi bolta hai.

Yaani `LongAdder` statistics ke liye hai (request count, bytes sent, error count), control decisions ke liye nahi. Javadoc yahi kehta hai.

::: warn
`if (adder.sum() < limit) adder.increment();` check-then-act hai aur limit overshoot karega (Trap 5). Limit, quota, ID ya "exactly N" jaisa kuch bhi chahiye toh `AtomicLong` ka CAS loop (`PermitCounter` neeche) ya `Semaphore` lo.
:::

### `LongAccumulator`

`LongAdder` sirf jodta hai. `LongAccumulator` koi bhi function chalata hai: `new LongAccumulator(Long::max, Long.MIN_VALUE)` ek running maximum hai. `new LongAdder()` asal mein `new LongAccumulator((x, y) -> x + y, 0L)` ke barabar hai. Javadoc ki shartein: accumulation ka order guaranteed nahi, toh function **associative aur commutative** ho (`max`, `min`, `+` theek; `x - y` nahi); aur side-effect-free, kyunki retry pe dobara chal sakta hai. `DoubleAdder`/`DoubleAccumulator` `double` ke liye hain.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class StatsDemo {
    public static void main(String[] args) throws Exception {
        LongAccumulator maxLatency = new LongAccumulator(Long::max, Long.MIN_VALUE);   // function + identity
        LongAdder totalRequests = new LongAdder();
        ConcurrentHashMap<String, LongAdder> hitsPerEndpoint = new ConcurrentHashMap<>();
        String[] endpoints = {"/orders", "/cart", "/orders", "/search"};

        ExecutorService pool = Executors.newFixedThreadPool(4);
        for (int t = 0; t < 4; t++) {
            int seed = t;
            pool.submit(() -> {
                for (int i = 0; i < 1000; i++) {
                    long latencyMs = (seed * 1000L + i) % 250;                        // fake latency
                    maxLatency.accumulate(latencyMs);
                    totalRequests.increment();
                    hitsPerEndpoint.computeIfAbsent(endpoints[i % 4], k -> new LongAdder()).increment();
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(10, TimeUnit.SECONDS);

        System.out.println("requests = " + totalRequests.sum() + ", max latency = " + maxLatency.get() + " ms");
        System.out.println(new TreeMap<>(hitsPerEndpoint));
    }
}
```

Output:

```text
requests = 4000, max latency = 249 ms
{/cart=1000, /orders=2000, /search=1000}
```

`ConcurrentHashMap<String, LongAdder>` + `computeIfAbsent(key, k -> new LongAdder()).increment()` scalable frequency map ka idiom hai; `LongAdder` ka javadoc khud ye example deta hai. Sum `awaitTermination` ke baad padha, jab koi update chal nahi raha tha, isliye exact hai.

### Benchmark: `AtomicLong` vs `LongAdder`

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class AdderBenchmark {
    static final int PER_THREAD = 5_000_000;

    // Starts `threads` workers that all run `work` PER_THREAD times, returns elapsed milliseconds.
    static long time(int threads, Runnable work) throws InterruptedException {
        CountDownLatch go = new CountDownLatch(1);
        Thread[] ts = new Thread[threads];
        for (int i = 0; i < threads; i++) {
            ts[i] = new Thread(() -> {
                try { go.await(); } catch (InterruptedException e) { return; }
                for (int j = 0; j < PER_THREAD; j++) work.run();
            });
            ts[i].start();
        }
        long start = System.nanoTime();
        go.countDown();                                   // release all workers at once
        for (Thread t : ts) t.join();
        return (System.nanoTime() - start) / 1_000_000;
    }

    public static void main(String[] args) throws Exception {
        int cpus = Runtime.getRuntime().availableProcessors();
        System.out.println("available processors: " + cpus);
        for (int threads : new int[] {1, 4, cpus}) {
            for (int round = 1; round <= 3; round++) {    // rounds 1-2 are warm-up for the JIT
                AtomicLong atomic = new AtomicLong();
                LongAdder adder = new LongAdder();
                long atomicMs = time(threads, atomic::incrementAndGet);
                long adderMs = time(threads, adder::increment);
                if (round == 3) {
                    System.out.printf("threads=%2d  AtomicLong=%5d ms  LongAdder=%5d ms  (both counted %,d / %,d)%n",
                            threads, atomicMs, adderMs, atomic.get(), adder.sum());
                }
            }
        }
    }
}
```

Sample output (JDK 25, M3 Pro, 11 cores):

```text
available processors: 11
threads= 1  AtomicLong=   10 ms  LongAdder=   24 ms  (both counted 5,000,000 / 5,000,000)
threads= 4  AtomicLong=  181 ms  LongAdder=   24 ms  (both counted 20,000,000 / 20,000,000)
threads=11  AtomicLong= 1384 ms  LongAdder=   31 ms  (both counted 55,000,000 / 55,000,000)
```

Teen runs mein 11 threads pe `AtomicLong` 865 se 2297 ms, `LongAdder` 31 se 34 ms. Single thread pe `AtomicLong` tez tha (9-10 ms vs 22-24 ms), kyunki `LongAdder.add()` ko cells check aur `base` pe CAS ka extra kaam karna padta hai. Timings **machine-dependent** hain, ye JMH benchmark nahi, aur real app mein increments ke beech doosra kaam bhi hota hai. Lesson phir bhi pakka: **bahut threads + ek hot counter = `LongAdder`; kam contention ya exact value chahiye = `AtomicLong`.**

## Do lock-free structures haath se

### Bounded counter: check aur CAS ek hi value pe

Lock-free counter ka simple version upar `CasCounter` tha. Interview mein aksar twist hota hai: "counter `max` se upar nahi jaana chahiye" (permits, seats, rate limit). Trick: check **usi** value pe karo jis pe CAS karoge, dono ek hi loop iteration mein:

```java
import java.util.concurrent.atomic.*;

public class PermitCounter {
    private final AtomicInteger used = new AtomicInteger();
    private final int max;

    PermitCounter(int max) { this.max = max; }

    boolean tryAcquire() {
        while (true) {
            int current = used.get();
            if (current >= max) return false;                // check uses the SAME value we CAS against
            if (used.compareAndSet(current, current + 1)) return true;
            // CAS failed: someone changed 'used' after our read, so re-read and re-check
        }
    }

    void release() {
        used.decrementAndGet();
    }

    public static void main(String[] args) throws Exception {
        PermitCounter permits = new PermitCounter(1000);
        LongAdder granted = new LongAdder();
        Thread[] ts = new Thread[8];
        for (int i = 0; i < ts.length; i++) {
            ts[i] = new Thread(() -> {
                for (int j = 0; j < 10_000; j++) if (permits.tryAcquire()) granted.increment();
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        System.out.println("max = 1000, granted = " + granted.sum() + ", used = " + permits.used.get());
    }
}
```

Output (paanchon runs mein same):

```text
max = 1000, granted = 1000, used = 1000
```

Agar check aur CAS ke beech kisi ne `used` badla, toh CAS fail hoga aur hum fresh value pe **dobara check** karenge. Yahi `getAndUpdate(u -> u < max ? u + 1 : u)` bhi karta hai; return value `< max` thi toh permit mila.

### Treiber stack

R. Kent Treiber (IBM, 1986) ka lock-free stack interview ka favourite "lock-free kuch likho" answer hai. Poora stack ek `AtomicReference<Node>` (top) hai:

- `push`: naya node banao jiska `next` current top ho, phir `CAS(top, oldTop, newNode)`.
- `pop`: top padho, `CAS(top, oldTop, oldTop.next)`; empty ho toh `null`.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class TreiberStack<T> {
    private static final class Node<T> {
        final T item;
        final Node<T> next;                              // immutable: a node never changes after creation
        Node(T item, Node<T> next) { this.item = item; this.next = next; }
    }

    private final AtomicReference<Node<T>> top = new AtomicReference<>();

    public void push(T item) {
        Node<T> oldTop, newTop;
        do {
            oldTop = top.get();
            newTop = new Node<>(item, oldTop);           // fresh node on every attempt
        } while (!top.compareAndSet(oldTop, newTop));
    }

    public T pop() {                                     // returns null when empty
        Node<T> oldTop;
        do {
            oldTop = top.get();
            if (oldTop == null) return null;
        } while (!top.compareAndSet(oldTop, oldTop.next));
        return oldTop.item;
    }

    public static void main(String[] args) throws Exception {
        TreiberStack<Integer> stack = new TreiberStack<>();
        int threads = 4, perThread = 250_000;
        Set<Integer> popped = ConcurrentHashMap.newKeySet();
        AtomicInteger duplicates = new AtomicInteger();

        ExecutorService pool = Executors.newFixedThreadPool(threads * 2);
        List<Future<?>> tasks = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            int base = t * perThread;
            tasks.add(pool.submit(() -> {                // producers
                for (int i = 0; i < perThread; i++) stack.push(base + i);
            }));
            tasks.add(pool.submit(() -> {                // consumers run at the same time
                int got = 0;
                while (got < perThread) {
                    Integer v = stack.pop();
                    if (v == null) { Thread.onSpinWait(); continue; }
                    if (!popped.add(v)) duplicates.incrementAndGet();
                    got++;
                }
            }));
        }
        for (Future<?> f : tasks) f.get(30, TimeUnit.SECONDS);
        pool.shutdown();
        System.out.println("pushed = " + threads * perThread + ", popped distinct = " + popped.size()
                + ", duplicates = " + duplicates.get() + ", left on stack = " + stack.pop());
    }
}
```

Output (teeno runs mein same):

```text
pushed = 1000000, popped distinct = 1000000, duplicates = 0, left on stack = null
```

Kyun sahi hai: (1) nodes immutable hain aur har push naya node banata hai, toh upar wala ABA Java mein nahi ho sakta (GC wala point); (2) linearization point ek successful CAS hai, yaani operation usi pal "hua" maana jaata hai; (3) node ke fields `final` hain aur CAS ka volatile write node ko safely publish karta hai, toh `pop` karne wale ko `item` aur `next` sahi dikhte hain. Kamzori: saare threads ek hi `top` pe CAS karte hain, toh ye bhi contention hotspot hai. Production mein `ConcurrentLinkedDeque` lo; Treiber stack samajhne aur interview ke liye hai.

## VarHandle: atomics ke neeche ka modern API

`java.lang.invoke.VarHandle` (Java 9, JEP 193) kisi bhi field, static field ya array element ka "typed handle" hai, jis pe tum har tarah ke atomic operations chala sakte ho. Ye `sun.misc.Unsafe` ka supported replacement hai. `Unsafe` ke memory-access methods (CAS wale `compareAndSwapInt` samet) JDK 23 se **deprecated for removal** hain; JDK 25 pe unhe call karo toh runtime pe `WARNING: A terminally deprecated method in sun.misc.Unsafe has been called` print hota hai.

Access modes paanch families mein hain:

| Family | Methods |
|---|---|
| Read | `get`, `getOpaque`, `getAcquire`, `getVolatile` |
| Write | `set`, `setOpaque`, `setRelease`, `setVolatile` |
| CAS / exchange | `compareAndSet`, `compareAndExchange` (+ `Acquire`/`Release`), `weakCompareAndSet` (+ `Plain`/`Acquire`/`Release`), `getAndSet` |
| Numeric | `getAndAdd` (+ `Acquire`/`Release`) |
| Bitwise | `getAndBitwiseOr`/`And`/`Xor` (+ `Acquire`/`Release`) |

Ordering strength ka ladder: plain < opaque < acquire/release < volatile; detail [chapter 3](#/topic/mt-03) mein. Atomic classes ka javadoc har method ke memory effects VarHandle modes mein batata hai. JDK 25 mein `AtomicBoolean`, `AtomicReference`, `AtomicStampedReference`, `FutureTask`, `CompletableFuture` aur `ConcurrentLinkedQueue` andar se VarHandle use karte hain; `AtomicInteger`/`AtomicLong` startup ki cyclic dependencies ki wajah se JDK ka internal `Unsafe` (source comment yahi kehta hai).

Field updater ki tarah VarHandle bhi per-object `AtomicLong` ka kharcha bachata hai:

```java
import java.lang.invoke.*;

public class VarHandleCounter {
    private volatile long hits;                          // a plain field: no AtomicLong object per instance
    private volatile int state;                          // 0 = NEW, 1 = RUNNING, 2 = DONE

    private static final VarHandle HITS;
    private static final VarHandle STATE;

    static {
        try {
            MethodHandles.Lookup l = MethodHandles.lookup();
            HITS = l.findVarHandle(VarHandleCounter.class, "hits", long.class);
            STATE = l.findVarHandle(VarHandleCounter.class, "state", int.class);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    long hit() { return (long) HITS.getAndAdd(this, 1L) + 1; }                 // like incrementAndGet
    boolean start() { return STATE.compareAndSet(this, 0, 1); }                   // NEW -> RUNNING, once
    int finish() { return (int) STATE.compareAndExchange(this, 1, 2); }           // returns the witness value

    public static void main(String[] args) throws Exception {
        VarHandleCounter c = new VarHandleCounter();
        Thread[] ts = new Thread[4];
        for (int i = 0; i < ts.length; i++) {
            ts[i] = new Thread(() -> { for (int j = 0; j < 100_000; j++) c.hit(); });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        System.out.println("hits = " + c.hits);
        System.out.println("start #1 = " + c.start() + ", start #2 = " + c.start());
        System.out.println("finish saw state " + c.finish() + ", finish again saw state " + c.finish());

        int[] arr = new int[4];
        VarHandle AA = MethodHandles.arrayElementVarHandle(int[].class);   // atomic ops on array slots
        AA.getAndAdd(arr, 2, 5);
        AA.compareAndSet(arr, 2, 5, 6);
        System.out.println("arr[2] = " + (int) AA.getVolatile(arr, 2));
    }
}
```

Output:

```text
hits = 400000
start #1 = true, start #2 = false
finish saw state 1, finish again saw state 2
arr[2] = 6
```

VarHandle methods signature-polymorphic hain: compiler argument aur return types check nahi karta, runtime karta hai. `long` field ke `getAndAdd` ka result `(int)` mein cast kiya toh runtime pe `WrongMethodTypeException: cannot convert MethodHandle(VarHandle,VarHandleCounter,long)long to (VarHandle,VarHandleCounter,long)int` milta hai, compile error nahi. App code mein `AtomicLong`/`LongAdder` hi lo; VarHandle library code ya measured memory problem ke liye.

## `ConcurrentHashMap` ke andar CAS

`ConcurrentHashMap` ([chapter 9](#/topic/mt-09), internals [java-08](#/topic/java-08)) CAS aur chhote locks ka hybrid hai. `putVal` ka core:

- **Bin khaali hai**: naya node `casTabAt(tab, i, null, newNode)` se array slot mein CAS karo. Source comment: "no lock when adding to empty bin". CAS haara toh loop dobara.
- **Bin mein pehle se node hai**: `synchronized (f)`, jahan `f` us bin ka pehla node hai. Lock sirf us ek bin pe, poore map pe nahi.
- **Table initialization aur resize coordination**: `sizeCtl` field pe CAS se decide hota hai kaun thread table banayega ya resize mein madad karega.
- **Size counting**: `baseCount` + `CounterCell[]`, yaani `LongAdder` wala hi idea (cells `@Contended` hain). Isliye `size()`/`mappingCount()` concurrent updates ke dauraan **estimate** hai; `mappingCount()` ka javadoc yahi kehta hai.

Ek aur cheez [chapter 3 ke Trap 5](#/topic/mt-03) se judi: CHM ka `table` ek `volatile Node[]` hai, par volatile array ke elements volatile nahi hote. Isliye slots padhne-likhne ke liye `tabAt` (acquire read), `casTabAt` (CAS) aur `setTabAt` (release write) jaise helpers hain, jo internal `Unsafe` se array elements pe sahi memory ordering dete hain.

## Kab kya: `synchronized` vs `Lock` vs `Atomic*` vs `LongAdder`

| Situation | Tool | Kyun |
|---|---|---|
| Ek counter/ID, kam-medium contention, exact value chahiye | `AtomicInteger`/`AtomicLong` | Lock-free, `incrementAndGet` exact value deta hai |
| Bahut threads, hot counter, sirf stats (requests, bytes, errors) | `LongAdder` | Cells mein contention baant deta hai |
| "Sirf tab badlo jab abhi bhi X ho" (ek variable) | `compareAndSet` / `getAndUpdate` | CAS |
| One-time init, idempotent `close()` | `AtomicBoolean.compareAndSet(false, true)` | Exactly one winner |
| Kai fields ek saath, update chhota aur pure | `AtomicReference<ImmutableRecord>` | Poora snapshot swap |
| Kai fields ka invariant + side effects / I/O / lamba critical section | `synchronized` | Simple, auto-release, JEP 491 ke baad virtual threads pe bhi theek |
| `tryLock` timeout, interruptible wait, fairness, multiple conditions | `ReentrantLock` ([chapter 4](#/topic/mt-04)) | `synchronized` ye nahi kar sakta |
| Lakhon objects mein ek-ek atomic field | Field updater / `VarHandle` | Per-object extra object nahi |

| | `synchronized` / `Lock` | `Atomic*` | `LongAdder` |
|---|---|---|---|
| Kitne variables | Kitne bhi | Ek (ya ek immutable object) | Ek sum |
| Thread block hota hai? | Haan, contention pe | Nahi (lock-free) | Nahi |
| High contention | Queueing, context switches | CAS retries + cache line ping-pong | Sabse achha |
| Exact read ek pal ka | ✓ (lock ke andar) | ✓ `get()` | ✗ `sum()` snapshot nahi |
| CAS / conditional update | Lock ke andar kuch bhi | ✓ | ✗ |
| Side effects andar | ✓ | ✗ (lambda retry hota hai) | ✗ |

Shortcut: **ek variable = atomic, hot stats counter = `LongAdder`, invariant ya side effect = lock.**

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Racy outputs mere runs ke samples hain, guarantee nahi.

### Trap 1: atomic class, phir bhi lost updates

```java
import java.util.concurrent.atomic.*;

public class ATrap1 {
    static final AtomicInteger hits = new AtomicInteger();

    public static void main(String[] args) throws Exception {
        Runnable r = () -> {
            for (int i = 0; i < 1_000_000; i++) hits.set(hits.get() + 1);   // atomic get, atomic set... safe?
        };
        Thread a = new Thread(r), b = new Thread(r);
        a.start(); b.start();
        a.join(); b.join();
        System.out.println("hits = " + hits.get());
    }
}
```

**Answer: 2000000 se kam.** Mere chaar runs: 1201816, 1095648, 1282361, 1090909. `get()` atomic hai, `set()` atomic hai, par dono ke beech ka gap nahi. Ye wahi `volatile count++` hai, bas lambe naam ke saath. Fix: `hits.incrementAndGet()`. Class atomic hone se code atomic nahi hota; **ek method call** atomic hota hai.

### Trap 2: check-then-act, do atomic calls

```java
import java.util.concurrent.atomic.*;

public class ATrap2 {
    static final AtomicInteger stock = new AtomicInteger(1_000_000);

    static boolean buy() {
        if (stock.get() > 0) {              // check: atomic on its own
            stock.decrementAndGet();        // act:   atomic on its own
            return true;
        }
        return false;
    }

    public static void main(String[] args) throws Exception {
        AtomicInteger sold = new AtomicInteger();
        Thread[] buyers = new Thread[8];
        for (int i = 0; i < buyers.length; i++) {
            buyers[i] = new Thread(() -> {
                while (buy()) sold.incrementAndGet();    // keep buying until sold out
            });
            buyers[i].start();
        }
        for (Thread b : buyers) b.join();
        System.out.println("sold = " + sold.get() + ", stock = " + stock.get());
    }
}
```

**Answer: kabhi-kabhi oversell, stock negative.** Mere 8 runs mein 5 baar: `sold = 1000002, stock = -2` jaisa. Stock 1 bacha tha, do threads ne `get()` mein 1 dekha, dono ne decrement kiya. Window sirf end mein khulta hai, isliye bug "kabhi-kabhi" aata hai, aur aise bugs hi production tak pahunchte hain. Fix: check aur act ek CAS mein:

```java
import java.util.concurrent.atomic.*;

class StockFixed {
    static final AtomicInteger stock = new AtomicInteger(1_000_000);

    static boolean buy() {
        return stock.getAndUpdate(s -> s > 0 ? s - 1 : s) > 0;   // check + act in one CAS
    }
}
```

Fix ke saath chhe runs mein `sold = 1000000, stock = 0`. Real system mein stock DB mein hota hai: `UPDATE ... SET qty = qty - 1 WHERE id = ? AND qty > 0` aur affected rows check karo; wahi idea, DB level pe.

### Trap 3: do atomics, ek invariant

```java
import java.util.concurrent.atomic.*;

public class NumberRange {
    private final AtomicInteger lower = new AtomicInteger(0);    // invariant: lower <= upper
    private final AtomicInteger upper = new AtomicInteger(10);

    public void setLower(int i) {
        if (i > upper.get()) throw new IllegalArgumentException("lower > upper");
        lower.set(i);
    }

    public void setUpper(int i) {
        if (i < lower.get()) throw new IllegalArgumentException("upper < lower");
        upper.set(i);
    }
}
```

Range (0, 10) hai. Thread A `setLower(5)`, thread B `setUpper(4)` ek saath. Kya ho sakta hai?

**Answer: range (5, 4) ban sakti hai, invariant toota.** A check karta hai `5 > 10`? nahi. B check karta hai `4 < 0`? nahi. Dono set karte hain. Har field atomic hai, par invariant **do** variables pe hai, aur do atomics ka combination atomic nahi (Java Concurrency in Practice ka example). Fix: dono ko ek immutable object mein rakho aur ek CAS se swap karo, ya lock:

```java
import java.util.concurrent.atomic.*;

public class RangeFix {
    record Range(int lower, int upper) {
        Range {
            if (lower > upper) throw new IllegalArgumentException(lower + " > " + upper);
        }
    }

    private final AtomicReference<Range> range = new AtomicReference<>(new Range(0, 10));

    void setLower(int i) { range.updateAndGet(r -> new Range(i, r.upper())); }   // validated on the snapshot we replace
    void setUpper(int i) { range.updateAndGet(r -> new Range(r.lower(), i)); }

    public static void main(String[] args) {
        RangeFix f = new RangeFix();
        f.setLower(5);
        try { f.setUpper(4); } catch (IllegalArgumentException e) { System.out.println("rejected: " + e.getMessage()); }
        System.out.println(f.range.get());
    }
}
```

Output: `rejected: 5 > 4` aur `Range[lower=5, upper=10]`. Validation usi snapshot pe hota hai jise CAS replace karega; beech mein snapshot badla toh CAS fail, lambda naye snapshot pe dobara validate karta hai. Exception CAS se pehle aata hai, toh value nahi badalti.

### Trap 4: update lambda mein HTTP call

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class ATrap4 {
    record Token(String value, long expiresAtMillis) {
        boolean expired() { return System.currentTimeMillis() >= expiresAtMillis; }
    }

    static final AtomicInteger httpCalls = new AtomicInteger();

    static Token fetchNewToken() {                       // pretend: POST /oauth/token (slow, has side effects)
        int n = httpCalls.incrementAndGet();
        try { Thread.sleep(20); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return new Token("tok-" + n, System.currentTimeMillis() + 60_000);
    }

    static final AtomicReference<Token> token = new AtomicReference<>(new Token("old", 0)); // already expired

    static Token current() {
        return token.updateAndGet(t -> t.expired() ? fetchNewToken() : t);   // side effect inside the lambda
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        for (int i = 0; i < 8; i++) {
            pool.submit(() -> { go.await(); return current(); });
        }
        go.countDown();
        pool.shutdown();
        pool.awaitTermination(10, TimeUnit.SECONDS);
        System.out.println("token = " + token.get().value() + ", HTTP calls = " + httpCalls.get());
    }
}
```

**Answer: 8 threads, 8 HTTP calls.** Mere chaaron runs mein `HTTP calls = 8` (token `tok-5`, `tok-8`, `tok-2`, `tok-6`: jiska CAS pehle jeeta). Sabne expired token dekha, sabne fetch kiya, ek jeeta, baaki saat token bekaar gaye (aur auth server pe rate limit lag sakta hai). Fix: side effect lambda ke **bahar**, single-flight refresh:

```java
import java.util.concurrent.atomic.*;

class TokenCache {
    record Token(String value, long expiresAtMillis) {
        boolean expired() { return System.currentTimeMillis() >= expiresAtMillis; }
    }

    private final AtomicReference<Token> token = new AtomicReference<>(new Token("old", 0));
    private final Object refreshLock = new Object();

    Token current() {
        Token t = token.get();
        if (!t.expired()) return t;                      // fast path: no lock, no HTTP
        synchronized (refreshLock) {                     // single-flight refresh
            t = token.get();                             // re-check: maybe another thread already refreshed
            if (t.expired()) {
                t = fetchNewToken();                     // side effect runs once per expiry
                token.set(t);
            }
            return t;
        }
    }

    private Token fetchNewToken() {
        return new Token("fresh", System.currentTimeMillis() + 60_000);   // the real HTTP call goes here
    }
}
```

Isi logic ke saath upar wala test teen baar chalaya: har baar `HTTP calls = 1`. Lock ke andar HTTP call yahan jaan-bujh ke hai: baaki threads ko naye token ka intezaar hi karna hai.

### Trap 5: `LongAdder` se rate limit

```java
import java.util.concurrent.atomic.*;

public class ATrap5 {
    static final long LIMIT = 1000;
    static final LongAdder used = new LongAdder();

    static boolean tryAcquire() {
        if (used.sum() >= LIMIT) return false;   // read the "current" total
        used.increment();                        // then add our request
        return true;
    }

    public static void main(String[] args) throws Exception {
        LongAdder granted = new LongAdder();
        Thread[] ts = new Thread[8];
        for (int i = 0; i < ts.length; i++) {
            ts[i] = new Thread(() -> {
                for (int j = 0; j < 10_000; j++) if (tryAcquire()) granted.increment();
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        System.out.println("limit = " + LIMIT + ", granted = " + granted.sum());
    }
}
```

**Answer: limit se zyada grant.** Mere chhe runs: 1001, 1001, 1004, 1004, 1002, 1000. Do problems: `sum()` atomic snapshot nahi, aur check (`sum`) + act (`increment`) alag hain. `LongAdder` ke paas CAS hai hi nahi, toh ise fix nahi kar sakte. Fix: `PermitCounter` jaisa `AtomicInteger` CAS loop, ya `Semaphore.tryAcquire()`. Distributed rate limit (kai pods) ke liye Redis jaisa shared store chahiye.

### Trap 6: `AtomicReference<Integer>` aur 1000

```java
import java.util.*;
import java.util.concurrent.atomic.*;

public class ATrap6 {
    public static void main(String[] args) {
        AtomicReference<Integer> small = new AtomicReference<>(100);
        AtomicReference<Integer> big = new AtomicReference<>(1000);
        System.out.println(small.compareAndSet(100, 101));
        System.out.println(big.compareAndSet(1000, 1001));
        System.out.println(big.get());
    }
}
```

**Answer: `true`, `false`, `1000`.** `AtomicReference.compareAndSet` references ko `==` se compare karta hai. Autoboxing `Integer.valueOf` use karta hai jo (default) sirf -128..127 cache karta hai; `100` dono jagah same cached object hai, `1000` do alag objects. Single thread mein bhi fail! Fix: numbers ke liye `AtomicInteger`/`AtomicLong`; `AtomicReference` sirf objects ke liye, aur CAS mein wahi reference pass karo jo `get()` se mila tha.

### Trap 7: `AtomicInteger` as map key

```java
import java.util.*;
import java.util.concurrent.atomic.*;

public class ATrap7 {
    public static void main(String[] args) {
        Map<AtomicInteger, String> owners = new HashMap<>();
        owners.put(new AtomicInteger(42), "order-service");
        System.out.println(owners.get(new AtomicInteger(42)));
        System.out.println(new AtomicInteger(42).equals(new AtomicInteger(42)));
        System.out.println(new AtomicInteger(42).get() == new AtomicInteger(42).get());
    }
}
```

**Answer: `null`, `false`, `true`.** `AtomicInteger`, `AtomicLong`, `LongAdder` `equals`/`hashCode` override nahi karte (Object ki identity wali chalti hai), kyunki ye mutable hain; `LongAdder` ka javadoc saaf kehta hai ki ye collection keys ke kaam ke nahi. Toh do alag `new AtomicInteger(42)` do alag keys hain ([java-03](#/topic/java-03) ka equals/hashCode contract). Values compare karni hain toh `get()` compare karo; key chahiye toh immutable `Integer`/`Long`.

::: card
@q CAS (compare-and-swap) kya hai?
@a Ek atomic CPU operation: "location V mein abhi A hai toh B likh do aur true do, warna kuch mat likho aur false do." Koi lock nahi pakda jaata; fail hone ka matlab hai beech mein kisi aur ne value badal di. x86 pe `LOCK CMPXCHG`, ARM pe LL/SC (`LDXR`/`STXR`) ya LSE ka `CAS`. Java mein `compareAndSet` ke memory effects volatile read + write jaise hain.
:::

::: card
@q CAS retry loop kaise likhte ho? Common galtiyan?
@a `while (true) { cur = x.get(); next = f(cur); if (x.compareAndSet(cur, next)) return; }`. Galtiyan: loop ke andar fresh value dobara na padhna (purane `cur` se CAS hamesha fail, infinite loop); compute step mein side effect (har retry pe dobara chalega); check loop ke bahar karna (check aur CAS alag values pe). Ye optimistic concurrency hai, JPA `@Version` jaisa.
:::

::: card
@q Blocking, lock-free aur wait-free mein farak?
@a Blocking: lock holder ruka toh sab ruke, deadlock possible. Lock-free: kisi bhi waqt kam se kam ek thread progress karta hai; ek thread ka CAS baar-baar haar sakta hai (starvation possible), par system atakta nahi. Wait-free: har thread bounded steps mein poora hota hai. CAS loops aur Treiber stack lock-free hain; `synchronized` blocking.
:::

::: card
@q `AtomicInteger.incrementAndGet()` andar se kaise kaam karta hai?
@a Value ek `volatile int` field hai. Java source mein `Unsafe.getAndAddInt` hai jo `weakCompareAndSetInt` ka loop hai, par woh `@IntrinsicCandidate` hai: JIT use ek hardware atomic add instruction se badal deta hai (x86 `LOCK XADD`, ARM LSE `LDADD`), toh software retry nahi hota. `updateAndGet(lambda)` mein asli CAS retry loop hai.
:::

::: card
@q `getAndIncrement()` vs `incrementAndGet()`?
@a Dono atomically +1 karte hain. `getAndIncrement()` purani value return karta hai (`i++` jaisa), `incrementAndGet()` nayi (`++i` jaisa). Same pattern: `getAndAdd`/`addAndGet`, `getAndUpdate`/`updateAndGet`, `getAndAccumulate`/`accumulateAndGet`. ID generator mein galat wala choose kiya toh off-by-one.
:::

::: card
@q `updateAndGet` ka lambda side-effect-free kyun hona chahiye?
@a Kyunki woh CAS loop ke andar chalta hai: CAS haara aur value badal chuki thi toh lambda naye value pe dobara chalta hai. Mere demo mein 8 lakh updates ke liye lambda 27 se 39 lakh baar chala. Lambda mein HTTP, DB, SMS, logging ya shared collection update ho toh woh kai baar hoga. Exception phenkna theek hai: CAS se pehle aata hai, value nahi badalti.
:::

::: card
@q `compareAndSet`, `compareAndExchange` aur `weakCompareAndSet*` mein kya farak hai?
@a `compareAndSet` boolean deta hai. `compareAndExchange` (Java 9) "witness value" deta hai, jo asal mein mili; expected ke barabar ho toh success, aur failure pe alag `get()` nahi chahiye. `weakCompareAndSetPlain`/`Volatile` spuriously fail ho sakte hain (LL/SC hardware), isliye sirf retry loop mein. Purana `weakCompareAndSet` Java 9 se deprecated.
:::

::: card
@q ABA problem kya hai? Example do.
@a CAS sirf current value dekhta hai, history nahi. T1 ne A padha aur ruka; doosron ne A → B → A kar diya; T1 ka CAS pass ho jaata hai jaise kuch badla hi nahi. Lock-free stack mein agar nodes recycle hote hain: T1 ne top A, next B padha; T2 ne A aur B pop kiye, A wapas push kiya; T1 ka `CAS(top, A, B)` pass, aur stack pe B aa gaya jo stack pe tha hi nahi, C kho gaya.
:::

::: card
@q Java mein GC ABA se kitna bachata hai?
@a Memory-reuse wala ABA nahi hota: jab tak kisi thread ke paas node ka reference hai, GC use free nahi karta, aur naya object purane zinda object ke `==` nahi ho sakta. Toh har push pe naya node banane wala Treiber stack safe hai. ABA tab bhi aata hai jab tum objects recycle karo (pool, free list), ya value-ABA ho (balance 100 → 0 → 100, state flip-flop, cached `Integer`, enums).
:::

::: card
@q `AtomicStampedReference` aur `AtomicMarkableReference` kya hain?
@a Stamped: reference + `int` stamp ek saath CAS hote hain; har update pe stamp badhao, toh A → B → A ke baad stamp alag hoga aur purana CAS fail. JPA `@Version` jaisa. Andar ek immutable `Pair` object CAS hota hai, toh har update pe allocation. Markable: reference + `boolean` mark, lock-free linked list mein "logically deleted" ke liye. Dono mein reference compare `==` se.
:::

::: card
@q Bahut threads ek `AtomicLong` pe ho toh slow kyun?
@a Har atomic op ko us variable ki cache line exclusive chahiye. Kai cores ek hi line ke liye ladte hain, line core se core bhaagti hai (ping-pong), aur operations practically serialize ho jaate hain. CAS loop mein upar se failed retries. Threads badhne pe throughput gir sakta hai. Mere benchmark mein 11 threads pe `AtomicLong` 0.9 se 2.3 sec, `LongAdder` 31 se 34 ms.
:::

::: card
@q `LongAdder` andar se kaise kaam karta hai?
@a Ek `base` field + lazily bani `Cell[]` table. Bina contention ke `base` pe CAS. `base` pe CAS fail hua toh table banti hai (size 2) aur contention pe double hoti hai jab tak CPUs ki ginti tak na pahunche (power of two). Har thread per-thread hash se apna cell chunta hai, collision pe re-hash. Cells `@Contended` hain (false sharing nahi). `sum()` = base + saare cells.
:::

::: card
@q `LongAdder` kab use nahi karna chahiye?
@a Jab exact point-in-time value ya conditional update chahiye. `sum()` atomic snapshot nahi; `increment()` `void` hai, `compareAndSet`/`incrementAndGet` nahi hai. Toh ID generator, sequence number, rate limit/quota check, "exactly N" logic ke liye `AtomicLong` (CAS loop) ya `Semaphore`. Kam contention pe `AtomicLong` sasta bhi hai aur kam memory leta hai. `LongAdder` statistics ke liye hai.
:::

::: card
@q `LongAccumulator` kya hai, shartein kya hain?
@a `LongAdder` ka generalization: `new LongAccumulator(fn, identity)`, jaise `new LongAccumulator(Long::max, Long.MIN_VALUE)` running max ke liye. `accumulate(x)` se update, `get()` se value. Function associative aur commutative ho (accumulation order guaranteed nahi) aur side-effect-free (retry pe dobara chal sakta hai). `LongAdder` = `LongAccumulator((x, y) -> x + y, 0)`.
:::

::: card
@q Field updaters aur atomic arrays kab use karoge?
@a Field updater (`AtomicIntegerFieldUpdater` etc.): lakhon objects mein ek-ek atomic field chahiye aur har ek ke liye alag `AtomicInteger` object ka memory kharcha nahi chahiye. Field `volatile` (warna `IllegalArgumentException: Must be volatile type`), non-static, accessible ho. Atomic arrays (`AtomicIntegerArray` etc.): har element pe volatile semantics + CAS, kyunki `volatile int[]` mein sirf reference volatile hota hai. Aaj kal low-level code VarHandle bhi use karta hai.
:::

::: card
@q VarHandle kya hai?
@a Java 9 ka API (JEP 193): kisi field, static field ya array element ka typed handle, jis pe plain, opaque, acquire/release aur volatile reads/writes, CAS (`compareAndSet`, `compareAndExchange`, weak variants), `getAndAdd` aur bitwise atomic ops chal sakte hain. `sun.misc.Unsafe` ka supported replacement (Unsafe ke memory-access methods JDK 23 se deprecated for removal). Atomic classes ke memory effects VarHandle modes mein defined hain; JDK ke `FutureTask`, `CompletableFuture`, `ConcurrentLinkedQueue` isi pe bane hain.
:::

::: card
@q `ConcurrentHashMap` CAS kahan use karta hai?
@a Khaali bin mein naya node `casTabAt` (CAS) se, bina lock; bin mein node ho toh sirf us bin ke pehle node pe `synchronized`. Table init aur resize coordination `sizeCtl` pe CAS se. Size counting `baseCount` + `CounterCell[]` se, jo `LongAdder` wala idea hai, isliye `size()`/`mappingCount()` concurrent updates mein estimate hai. Array slots `tabAt`/`casTabAt`/`setTabAt` se padhe-likhe jaate hain kyunki volatile array ke elements volatile nahi hote.
:::

::: card
@q Atomics ke saath bhi race condition kaise ho sakti hai?
@a Jab ek logical operation do atomic calls mein toot jaaye: `if (stock.get() > 0) stock.decrementAndGet()` (oversell), `x.set(x.get() + 1)` (lost update), ya invariant do atomics pe ho (`lower <= upper`). Har call atomic hai, combination nahi. Fix: ek CAS mein check + act (`getAndUpdate(s -> s > 0 ? s - 1 : s)`), immutable record ko `AtomicReference` mein swap, ya lock.
:::

::: card
@q `synchronized`, `ReentrantLock`, `Atomic*` aur `LongAdder` mein kab kya?
@a Ek variable ka atomic update ya conditional change: `Atomic*`. Hot stats counter bahut threads se: `LongAdder` (exact snapshot nahi chahiye). Kai fields ka invariant, side effects, I/O ya lamba critical section: `synchronized`. Timeout (`tryLock`), interruptible wait, fairness ya multiple conditions: `ReentrantLock`. Kai fields par chhota pure update: immutable record + `AtomicReference`.
:::

::: quiz
@q Kya print hoga?
```java nocheck
AtomicInteger n = new AtomicInteger(5);
System.out.println(n.getAndIncrement() + n.incrementAndGet());
```
@options
- 11
- 12
- 13
- 10
@answer 2
@explain `getAndIncrement()` purani value 5 deta hai (n ab 6). `incrementAndGet()` n ko 7 karke 7 deta hai. 5 + 7 = 12.
:::

::: quiz
@q `updateAndGet` ka function side-effect-free kyun hona chahiye?
@options
- Kyunki woh `synchronized` block ke andar chalta hai
- Kyunki CAS fail hone pe woh naye value ke saath dobara chal sakta hai
- Kyunki lambda ke andar exception allowed nahi
- Kyunki woh alag thread pool mein chalta hai
@answer 2
@explain `updateAndGet` ek CAS loop hai: value beech mein badli toh function dobara apply hota hai. Side effect (HTTP, DB, SMS) kai baar ho jaayega. Exception allowed hai; CAS se pehle aata hai toh value nahi badalti.
:::

::: quiz
@q 8 threads `if (stock.get() > 0) stock.decrementAndGet();` chala rahe hain, `stock` ek `AtomicInteger` hai. Sahi statement?
@options
- Safe hai, kyunki dono calls atomic hain
- Stock negative ho sakta hai, kyunki check aur act alag-alag atomic calls hain
- Deadlock ho sakta hai
- `decrementAndGet` 0 pe ruk jaata hai, toh negative nahi hoga
@answer 2
@explain Har call atomic hai, combination nahi. Do threads 1 padh ke dono decrement kar sakte hain. Fix: `getAndUpdate(s -> s > 0 ? s - 1 : s) > 0` ya CAS loop jisme check aur CAS ek hi value pe hon.
:::

::: quiz
@q Lock-free algorithm ki sahi definition?
@options
- Har thread bounded steps mein apna kaam poora karta hai
- Kisi bhi waqt kam se kam ek thread progress karta hai; kisi ek thread ka starve hona possible hai
- Algorithm mein koi shared variable nahi hota
- Algorithm kabhi retry nahi karta
@answer 2
@explain Lock-free = system-wide progress. Har thread ki guarantee wait-free deta hai, jo stronger hai. CAS loops retry karte hain; ek thread baar-baar haar sakta hai, par koi na koi jeetta hai.
:::

::: quiz
@q Lock-free stack mein nodes object pool se recycle hote hain. Thread T1 ne top A aur next B padha, phir ruka. Beech mein A aur B pop hue aur A wapas push hua. T1 ka `compareAndSet(A, B)` kya karega, aur fix kya hai?
@options
- Fail hoga, kyunki Java GC A ko naya address deta hai
- Succeed hoga aur stack corrupt hoga; fix `AtomicStampedReference` (reference + version)
- Exception phenkega
- Succeed hoga aur stack bilkul sahi rahega
@answer 2
@explain Ye ABA hai: top phir se wahi object A hai, toh reference CAS pass ho jaata hai, aur B (jo ab stack pe nahi) top ban jaata hai. Stamp har update pe badhta hai, toh stamped CAS fail hoga aur T1 fresh values ke saath retry karega.
:::

::: quiz
@q `LongAdder` ke baare mein kaunsa statement sahi hai?
@options
- `sum()` hamesha ek atomic snapshot deta hai
- `LongAdder` mein `compareAndSet` hai, isliye rate limiter ke liye perfect hai
- Concurrent updates ke dauraan `sum()` exact point-in-time value nahi; ye statistics ke liye hai, control decisions ke liye nahi
- Single thread pe `LongAdder` hamesha `AtomicLong` se tez hai
@answer 3
@explain `sum()` base + cells ko ek-ek karke padhta hai, snapshot nahi. Koi CAS/`incrementAndGet` nahi. Single thread pe `AtomicLong` aksar tez hai (mere benchmark mein 10 ms vs 24 ms); `LongAdder` contention mein jeetta hai.
:::

::: quiz
@q Kya print hoga?
```java nocheck
AtomicReference<Integer> ref = new AtomicReference<>(1000);
System.out.println(ref.compareAndSet(1000, 1001));
```
@options
- true
- false
- Compile error
- `NullPointerException`
@answer 2
@explain `AtomicReference` `==` se compare karta hai. Autoboxing `Integer.valueOf(1000)` har baar naya object banata hai (cache sirf -128..127), toh expected reference match nahi karta. Numbers ke liye `AtomicInteger` use karo.
:::

::: quiz
@q `ConcurrentHashMap.put` khaali bin mein naya entry kaise daalta hai?
@options
- Poore map pe lock leke
- Us bin ke array slot pe CAS (`casTabAt`) se, bina lock
- Segment lock leke, Java 7 jaisa
- `synchronized` method se
@answer 2
@explain Khaali bin: CAS se node daalo, CAS haara toh loop. Non-empty bin: sirf us bin ke pehle node pe `synchronized`. Size counting `LongAdder` jaise cells se hoti hai.
:::

::: quiz
@q `AtomicIntegerFieldUpdater.newUpdater(Order.class, "retries")` chalane ke liye `retries` field kaisa hona chahiye?
@options
- `private static int`
- `volatile int`, non-static, caller ko accessible
- `final int`
- Koi bhi `int`, updater khud volatile bana deta hai
@answer 2
@explain Field `volatile int` ho (warna `IllegalArgumentException: Must be volatile type`), static nahi, aur caller ke liye accessible. Updater ki atomicity sirf usi updater ke doosre calls ke saath guaranteed hai.
:::
