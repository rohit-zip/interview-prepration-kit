# Concurrent collections & BlockingQueue

[Chapter 3](#/topic/mt-03) ke Trap 6 mein `volatile ArrayList` pe do threads ne `add` kiya: size galat aaya, aur kabhi `ArrayIndexOutOfBoundsException` bhi. [Collections overview](#/topic/java-06) mein tumne dekha ki `HashMap`/`ArrayList` thread-safe nahi hain aur `java.util.concurrent` mein unke alternatives hain. Is chapter mein woh toolbox kholte hain: `synchronizedX` wrappers kahan fail hote hain, `ConcurrentHashMap` ke atomic methods aur unke traps, copy-on-write lists, lock-free queues, sorted concurrent maps, aur `BlockingQueue` ke saath producer-consumer, poison pill aur back-pressure. Aakhir mein executors ki queues, ek decision table aur 8 traps hain. `ConcurrentHashMap` ke internals (bins, CAS, resize) [Java Core chapter 8](#/topic/java-08) mein hain. Yahan focus sirf sahi use pe hai.

## `Collections.synchronizedX` kaafi kyun nahi

`Collections.synchronizedMap(new HashMap<>())` ek wrapper deta hai jiska har method ek hi lock (`mutex`) pe `synchronized` hai. Default mein woh lock wrapper object khud hota hai (JDK source mein `mutex = this`). Toh har **single call** atomic hai aur uska result doosre threads ko dikhta hai. Problem teen jagah aati hai.

### Problem 1: compound actions

Real code mein akela call kam hi hota hai. "Key nahi hai toh daalo", "value padho, +1 karo, wapas likho", "list mein nahi hai toh add karo": ye sab do calls hain, aur do synchronized calls ke beech lock chhoot jaata hai. Matlab [chapter 2](#/topic/mt-02) wala check-then-act race wapas aa gaya. Demo mein chaar workers har key ko "claim" karne ki koshish karte hain. Har key ka claim exactly ek baar succeed hona chahiye:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class CheckThenPutRace {
    static final int KEYS = 100_000, THREADS = 4;

    // Every thread tries to "claim" every key; a claim must succeed exactly once per key.
    static int claims(Map<Integer, String> map, boolean atomic) throws Exception {
        AtomicInteger wins = new AtomicInteger();
        try (ExecutorService pool = Executors.newFixedThreadPool(THREADS)) {
            for (int t = 0; t < THREADS; t++) {
                String me = "worker-" + t;
                pool.submit(() -> {
                    for (int k = 0; k < KEYS; k++) {
                        if (atomic) {
                            if (map.putIfAbsent(k, me) == null) wins.incrementAndGet();   // one atomic step
                        } else if (!map.containsKey(k)) {                                // step 1: check
                            map.put(k, me);                                              // step 2: act
                            wins.incrementAndGet();
                        }
                    }
                });
            }
        }                                                   // close() waits for all tasks
        return wins.get();
    }

    public static void main(String[] args) throws Exception {
        System.out.println("synchronizedMap, containsKey + put : " + claims(Collections.synchronizedMap(new HashMap<>()), false));
        System.out.println("ConcurrentHashMap, containsKey + put: " + claims(new ConcurrentHashMap<>(), false));
        System.out.println("ConcurrentHashMap, putIfAbsent      : " + claims(new ConcurrentHashMap<>(), true));
        System.out.println("expected                           : " + KEYS);
    }
}
```

Sample output (pehli do lines har run mein alag):

```text
synchronizedMap, containsKey + put : 101362
ConcurrentHashMap, containsKey + put: 174015
ConcurrentHashMap, putIfAbsent      : 100000
expected                           : 100000
```

Mere nau runs mein `synchronizedMap` ne 100542 se 106416 claims diye, CHM + `containsKey`/`put` ne 129716 se 211207, aur `putIfAbsent` ne har baar exactly 100000. Yahan se do lessons milte hain:

1. Wrapper ka har call synchronized tha, phir bhi hazaron keys do baar claim hui.
2. `ConcurrentHashMap` bhi tumhe nahi bachayega agar check-then-act tum khud likhoge. Uske **atomic methods** use karne padenge. CHM wali line mein duplicates aur zyada hain, kyunki wahan koi global lock threads ko line mein nahi lagata.

Wrapper ke saath fix hai **client-side locking**: poora compound action wrapper ke hi lock pe karo. Ye sirf isliye kaam karta hai kyunki wrapper khud pe lock leta hai, aur tabhi jab har caller yahi kare:

```java
import java.util.*;

class ClaimRegistry {
    private final Map<Integer, String> owners = Collections.synchronizedMap(new HashMap<>());

    boolean claim(int key, String who) {
        synchronized (owners) {                       // the same lock the wrapper uses internally
            if (owners.containsKey(key)) return false;
            owners.put(key, who);
            return true;
        }
    }
}
```

### Problem 2: iteration

Iteration ek call nahi hai. `hasNext()`/`next()` har step pe alag call hai aur in pe wrapper ka lock nahi hota. Ek thread events add kar raha hai, doosra bina lock ke for-each se padh raha hai:

```java
import java.util.*;

public class SyncListIteration {
    public static void main(String[] args) throws Exception {
        List<Integer> events = Collections.synchronizedList(new ArrayList<>());
        Thread writer = new Thread(() -> {
            for (int i = 0; i < 2_000_000; i++) events.add(i);    // each add() is synchronized
        });
        writer.start();

        int passes = 0;
        try {
            while (writer.isAlive()) {
                long sum = 0;
                for (int e : events) sum += e;                       // iteration is NOT synchronized
                passes++;
            }
            System.out.println("no exception this time, passes = " + passes);
        } catch (ConcurrentModificationException e) {
            System.out.println("reader crashed after " + passes + " full passes: " + e);
        }
        writer.join();
        System.out.println("final size = " + events.size());
    }
}
```

Sample output:

```text
reader crashed after 124 full passes: java.util.ConcurrentModificationException
final size = 2000000
```

Mere chhe runs mein har baar CME aaya (124 se 1231 passes ke baad). `Collections.synchronizedList` ka Javadoc saaf kehta hai: Iterator, Spliterator ya Stream se traverse karte waqt user ko **khud** list pe synchronize karna hoga. Teen options hain:

- `synchronized (events) { for (...) {...} }`. Ye correct hai, par poore loop tak lock pakde rehta hai, toh writers tab tak ruke rehte hain.
- Snapshot lo: `new ArrayList<>(events)`. Ye andar `events.toArray()` call karta hai, jo wrapper mein synchronized hai. Phir copy pe aaram se loop chalao.
- Read-mostly data hai toh `CopyOnWriteArrayList` lo (neeche).

Chhota interview fact: wrapper ka `forEach(...)`, `removeIf(...)` aur `toString()` andar se synchronized hain. `stream()` synchronized nahi hai; JDK source mein us line pe comment hai "Must be manually synched by user!".

### Problem 3: ek lock, sab line mein

Har call, `get` bhi, same lock leta hai. 16 cores pe 16 threads ho toh bhi ek waqt pe ek hi thread map ko chhoota hai. `Vector` aur `Hashtable` isi design ke legacy versions hain. Kam contention pe ye chalta hai, par hot path pe bottleneck ban jaata hai.

## Concurrent collections ka naksha

`java.util.concurrent` ke collections teeno problems alag tareeke se solve karte hain:

| Class | Andar kya technique | Iterator | Kahan |
|---|---|---|---|
| `ConcurrentHashMap` | CAS + per-bin lock; reads lock-free | Weakly consistent | Shared map, cache, counters |
| `ConcurrentHashMap.newKeySet()` | Wahi (CHM pe bana `Set`) | Weakly consistent | Concurrent `Set` |
| `CopyOnWriteArrayList` / `CopyOnWriteArraySet` | Har write pe lock + poore array ki copy; reads lock-free | Snapshot | Read-mostly, chhoti lists |
| `ConcurrentLinkedQueue` / `ConcurrentLinkedDeque` | Lock-free (CAS) linked nodes | Weakly consistent | Non-blocking FIFO / deque |
| `ConcurrentSkipListMap` / `ConcurrentSkipListSet` | Lock-free skip list | Weakly consistent | Sorted + concurrent |
| `ArrayBlockingQueue`, `LinkedBlockingQueue`, ... | `ReentrantLock` + `Condition` | Weakly consistent | Producer-consumer, intezaar ke saath |

**Weakly consistent** iterator (package doc ki definition): doosre operations ke saath parallel chal sakta hai, kabhi CME nahi deta, iterator bante waqt jo elements the unhe exactly ek baar deta hai, aur baad ke changes dikha bhi sakta hai aur nahi bhi. **Snapshot** iterator banne ke pal ki copy dekhta hai aur baad ka koi change nahi dikhata. Fail-fast vs fail-safe ka poora comparison [Java Core chapter 9](#/topic/java-09) mein hai.

Ek aur guarantee jo tum roz use karte ho ([chapter 3](#/topic/mt-03)): kisi concurrent collection mein object daalne se pehle ke actions, doosre thread mein us object ko padhne ya nikalne ke baad ke actions se **happens-before** hain. Isiliye queue se mila object poora bana hua dikhta hai.

## ConcurrentHashMap: roz ka hathiyaar

### Null keys aur values nahi: kyun

`HashMap` ek null key aur null values le leta hai. CHM dono pe `NullPointerException` deta hai: `put`, `get(null)`, `containsKey(null)`, sab pe. Wajah ambiguity hai. `map.get(k)` ne `null` diya toh iske do matlab ho sakte the: "key hai hi nahi" ya "key null pe mapped hai". Single thread mein tum `containsKey` se pata kar lete ho. Concurrent map mein `containsKey` aur `get` ke beech doosra thread entry daal ya hata sakta hai, toh ye check bekaar hai. Nulls ban karke CHM ne pakka kar diya ki `get` ka `null` hamesha "absent" hai. `ConcurrentSkipListMap` ka Javadoc bhi yahi kehta hai: kuch null return values ko "absence" se reliably alag nahi kiya ja sakta. Trap 1 dekho.

### Atomic compound methods

CHM ki asli taaqat ye methods hain. Har ek poora read-modify-write **ek atomic step** mein karta hai:

| Method | Atomically kya karta hai | Typical use |
|---|---|---|
| `putIfAbsent(k, v)` | Key absent ho tabhi daalo; purani value (ya `null`) return | Claim / register |
| `computeIfAbsent(k, fn)` | Absent ho toh `fn` chala ke value daalo; present ho toh wahi lautao | Lazy create: `map.computeIfAbsent(user, u -> new ArrayList<>())` |
| `computeIfPresent(k, fn)` | Present ho toh nayi value; `fn` ne `null` diya toh entry hatao | Update ya expire |
| `compute(k, fn)` | Purani value (ya `null`) se nayi; `null` diya toh hatao | General read-modify-write |
| `merge(k, v, fn)` | Absent: `v` daalo. Present: `fn(old, v)`; `null` mila toh hatao | Counters, aggregation |
| `replace(k, old, new)` / `remove(k, v)` | Sirf tab, jab current value abhi bhi `old`/`v` ho | CAS-style conditional update |

Do details interview mein kaam aati hain:

- **`putIfAbsent` vs `computeIfAbsent`**: `putIfAbsent(k, new Expensive())` mein object **hamesha** banta hai, chahe key pehle se ho. `computeIfAbsent` function sirf absent hone pe chalata hai. Mehenge objects ke liye `computeIfAbsent` lo.
- **`null` return = delete**: `compute`/`computeIfPresent`/`merge` ka function `null` lautaye toh entry hat jaati hai. Jaise stock ghata ke zero hone pe entry hatani ho: `map.merge(sku, -1, (a, b) -> a + b == 0 ? null : a + b)`.

### Demo: lost-update word count aur `merge` fix

Sabse common bug yahi hai: "CHM thread-safe hai" soch ke `get` ke baad `put` likh dena:

```java
import java.util.*;
import java.util.concurrent.*;

public class WordCount {
    static final List<String> WORDS = List.of("java", "spring", "kafka", "redis", "docker");
    static final int THREADS = 8, PER_THREAD = 100_000;          // 8 x 100000 = 800000 words in total

    static ConcurrentHashMap<String, Integer> count(boolean useMerge) throws Exception {
        ConcurrentHashMap<String, Integer> counts = new ConcurrentHashMap<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(THREADS)) {
            for (int t = 0; t < THREADS; t++) {
                pool.submit(() -> {
                    for (int i = 0; i < PER_THREAD; i++) {
                        String w = WORDS.get(i % WORDS.size());
                        if (useMerge) {
                            counts.merge(w, 1, Integer::sum);             // one atomic read-modify-write
                        } else {
                            Integer old = counts.get(w);                  // read ...
                            counts.put(w, old == null ? 1 : old + 1);     // ... then write: two separate calls
                        }
                    }
                });
            }
        }                                                                 // close() waits for every task
        return counts;
    }

    public static void main(String[] args) throws Exception {
        for (boolean useMerge : new boolean[] {false, true}) {
            ConcurrentHashMap<String, Integer> counts = count(useMerge);
            long total = counts.reduceValuesToLong(Long.MAX_VALUE, Integer::longValue, 0L, Long::sum);
            System.out.println((useMerge ? "merge     " : "get + put ") + new TreeMap<>(counts) + " total=" + total);
        }
    }
}
```

Sample output (`get + put` wali line har run mein alag):

```text
get + put {docker=84181, java=110223, kafka=96087, redis=77285, spring=104655} total=472431
merge     {docker=160000, java=160000, kafka=160000, redis=160000, spring=160000} total=800000
```

Teen runs mein `get + put` ka total 472431, 486885, 479419 aaya, yaani lagbhag 40% updates gayab. Exception koi nahi aaya. Do threads ne same purani value padhi, dono ne +1 karke likha, aur ek update kho gaya. `merge` read, add aur write ko ek atomic step mein karta hai, toh har baar 800000.

Bahut hot counters ke liye (saare threads ek hi key pe) CHM ka apna Javadoc ek idiom deta hai: `freqs.computeIfAbsent(key, k -> new LongAdder()).increment()`. Pehli baar ke baad ye bas ek lookup aur `LongAdder` ka increment hai, aur `LongAdder` contention ko kai cells mein baant deta hai ([chapter 5](#/topic/mt-05)).

### Weakly consistent iterators

```java
import java.util.*;
import java.util.concurrent.*;

public class ChmIteration {
    public static void main(String[] args) {
        Map<String, Integer> plain = new HashMap<>(Map.of("a", 1, "b", 2, "c", 3));
        try {
            for (String k : plain.keySet()) {
                if (k.equals("a")) plain.remove("b");          // structural change during iteration
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("HashMap: " + e);
        }

        Map<String, Integer> chm = new ConcurrentHashMap<>(Map.of("a", 1, "b", 2, "c", 3));
        for (String k : chm.keySet()) {
            if (k.equals("a")) chm.remove("b");                // fine: weakly consistent iterator
            chm.put("x", 9);                                    // may or may not be seen by this loop
            System.out.println("CHM loop sees " + k);
        }
        chm.keySet().removeIf(k -> k.equals("c"));            // removal through views/iterators is supported
        System.out.println("CHM after: " + chm);
    }
}
```

Output:

```text
HashMap: java.util.ConcurrentModificationException
CHM loop sees a
CHM loop sees b
CHM loop sees c
CHM after: {x=9, a=1}
```

Dhyan se dekho. `b` hat chuka tha, phir bhi loop ne use dikhaya, kyunki iterator ne agla node pehle se pakad rakha tha (JDK ka `next()` return karne se pehle `advance()` kar leta hai). Aur `x` loop mein dikha hi nahi: woh table ke us hisse mein gaya jise iterator paar kar chuka tha. Dono "weakly consistent" ke andar allowed hain. Matlab CHM ka iterator crash nahi karega, par tumhe "is pal ka exact state" bhi nahi dega. Javadoc ek aur baat kehta hai: ek iterator ek waqt pe ek hi thread use kare.

### `size()` ek estimate hai

Concurrent updates ke dauraan `size()`, `isEmpty()` aur `containsValue()` ka result Javadoc ke shabdon mein "transient state" hai: monitoring ya estimate ke liye theek, **program control ke liye nahi**. `size()` int mein clamp hota hai, toh bade maps ke liye `mappingCount()` (long) lo. Woh bhi estimate hi hai. `if (map.size() < LIMIT) map.put(...)` check-then-act hai aur limit cross karega (Trap 3).

### Bulk operations (briefly)

CHM ke apne `forEach`, `search` aur `reduce` (plus `reduceValuesToLong` jaise variants) hain, jo concurrent updates ke beech bhi safely chalte hain. Pehla argument `parallelismThreshold` hai: map ka estimated size isse kam ho toh sequential chalta hai. `Long.MAX_VALUE` = kabhi parallel nahi; `1` = poora parallel, `ForkJoinPool.commonPool()` pe ([chapter 7](#/topic/mt-07)).

```java
import java.util.*;
import java.util.concurrent.*;

public class BulkOps {
    public static void main(String[] args) {
        ConcurrentHashMap<String, Integer> stock = new ConcurrentHashMap<>();
        for (int i = 0; i < 10_000; i++) stock.put("sku-" + i, i % 50);

        long seq = Long.MAX_VALUE;                         // threshold: never go parallel
        long par = 1_000;                                  // go parallel once the map has ~1000+ entries

        long units = stock.reduceValuesToLong(par, Integer::longValue, 0L, Long::sum);
        String outOfStock = stock.search(par, (sku, qty) -> qty == 0 ? sku : null);   // first non-null result wins
        Map<String, Integer> low = new ConcurrentHashMap<>();
        stock.forEach(seq, (sku, qty) -> { if (qty < 2) low.put(sku, qty); });

        System.out.println("total units = " + units);
        System.out.println("some out-of-stock sku: " + (outOfStock != null));
        System.out.println("low-stock skus = " + low.size());
    }
}
```

Output: `total units = 245000`, `some out-of-stock sku: true`, `low-stock skus = 400`. Result koi snapshot nahi hai; functions order pe depend na karein, aur `forEach` ke alawa side-effect-free hon.

### `computeIfAbsent` ke andar: chhota kaam, same map ko haath mat lagao

`compute*` aur `merge` ka function **us bin ke lock ke andar** chalta hai. Javadoc: computation chhoti aur simple ho, aur function **map ko modify na kare**. Dono rules todo toh kya hota hai, dekho.

**Lambi computation** (DB ya HTTP call) us bin pe aane wale doosre writers ko rok deti hai. Reads nahi rukte:

```java
import java.util.*;
import java.util.concurrent.*;

public class SlowCompute {
    public static void main(String[] args) throws Exception {
        ConcurrentHashMap<String, String> cache = new ConcurrentHashMap<>();
        Thread loader = new Thread(() -> cache.computeIfAbsent("user:42", k -> {
            try { Thread.sleep(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return "Asha";                                // pretend this was a 1-second DB call
        }));
        loader.start();
        Thread.sleep(100);                                // let the loader grab the bin first

        long t0 = System.nanoTime();
        String seen = cache.get("user:42");               // reads never block
        long getMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0);

        t0 = System.nanoTime();
        cache.put("user:42", "other");                    // a write to the same key waits for the loader
        long putMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0);
        loader.join();
        System.out.println("get returned " + seen + " after " + getMs + " ms; put waited " + putMs + " ms");
    }
}
```

Sample output: `get returned null after 0 ms; put waited 904 ms`. Bin ek chhota bucket hai, toh us bin mein padne wali doosri keys ke writes bhi ruk sakte hain.

**Same map ko andar se badalna** aur bura hai. Recursive memoization ka classic galat code:

```java
import java.util.*;
import java.util.concurrent.*;

public class RecursiveMemo {
    static final Map<Integer, Long> memo = new ConcurrentHashMap<>();

    static long fib(int n) {
        if (n < 2) return n;
        // BUG: the mapping function calls fib(), which calls computeIfAbsent on the SAME map
        return memo.computeIfAbsent(n, k -> fib(k - 1) + fib(k - 2));
    }

    static long safeFib(int n) {
        if (n < 2) return n;
        Long cached = memo.get(n);
        if (cached != null) return cached;
        long value = safeFib(n - 1) + safeFib(n - 2);      // compute OUTSIDE any map operation
        memo.putIfAbsent(n, value);                         // then publish atomically
        return value;
    }

    public static void main(String[] args) {
        for (int n : new int[] {10, 15, 30}) {
            memo.clear();
            try {
                System.out.println("fib(" + n + ") = " + fib(n));
            } catch (IllegalStateException e) {
                System.out.println("fib(" + n + ") -> " + e);
            }
        }
        memo.clear();
        System.out.println("safeFib(30) = " + safeFib(30));
    }
}
```

Output (teeno runs mein same):

```text
fib(10) = 55
fib(15) -> java.lang.IllegalStateException: Recursive update
fib(30) -> java.lang.IllegalStateException: Recursive update
safeFib(30) = 832040
```

Sabse khatarnak baat ye hai ki `fib(10)` **chal gaya**. Andar wali keys alag bins mein gayi, toh JDK ka check trigger hi nahi hua. Bade input pe kisi andar wali key ka bin bahar wali key ke reserved bin se takraya, aur CHM ne `IllegalStateException: Recursive update` phenk diya. Javadoc sirf itna promise karta hai ki "detectable" recursive update pe exception aayega. Matlab test mein pass, production input pe crash. (`HashMap.computeIfAbsent` mein aisi recursion `ConcurrentModificationException` deti hai.) `safeFib` ka pattern yaad rakho: pehle `get`, computation map ke **bahar**, phir `putIfAbsent`. Do threads kabhi same value do baar compute kar lenge, par sirf ek publish hogi. Mehenge loads ke liye "ek hi baar compute ho" chahiye toh Caffeine jaisi caching library lo.

::: warn
`computeIfAbsent`/`compute`/`merge` ke function mein: koi I/O ya remote call nahi, koi lock nahi, aur same map (ya kisi doosri key) pe koi write nahi. Function pure aur fast rakho. Value banana mehenga hai toh bahar banao aur `putIfAbsent` karo.
:::

## CopyOnWriteArrayList aur CopyOnWriteArraySet

Naam hi design hai. Har write (`add`, `set`, `remove`) ek internal lock leta hai, **poore array ki copy** banata hai, copy mein change karta hai, aur volatile array reference ko nayi copy pe swap kar deta hai. Reads (`get`, iteration) bina lock ke current array padhte hain. Iterator banne ke pal ka array pakad leta hai: woh ek **snapshot** hai, aage ka koi write use nahi dikhta, aur CME kabhi nahi aata.

```java
import java.util.*;
import java.util.concurrent.*;

public class CowSnapshot {
    interface Listener { void onEvent(String e); }

    public static void main(String[] args) {
        List<Listener> listeners = new CopyOnWriteArrayList<>();
        listeners.add(e -> System.out.println("audit  <- " + e));
        listeners.add(new Listener() {                          // a one-shot listener that unsubscribes itself
            public void onEvent(String e) {
                System.out.println("oneshot <- " + e);
                listeners.remove(this);                         // writes a NEW array; the running loop is unaffected
                listeners.add(x -> System.out.println("late   <- " + x));
            }
        });

        for (Listener l : listeners) l.onEvent("order-1");      // iterates the snapshot taken at loop start
        System.out.println("--- second event, " + listeners.size() + " listeners");
        for (Listener l : listeners) l.onEvent("order-2");

        try {
            Iterator<Listener> it = listeners.iterator();
            it.next();
            it.remove();                                        // snapshot iterators are read-only
        } catch (UnsupportedOperationException e) {
            System.out.println("iterator.remove() -> " + e);
        }
    }
}
```

Output:

```text
audit  <- order-1
oneshot <- order-1
--- second event, 2 listeners
audit  <- order-2
late   <- order-2
iterator.remove() -> java.lang.UnsupportedOperationException
```

Listener ne loop ke beech khud ko hataya aur naya listener joda, aur loop bina CME ke apne snapshot pe chalta raha. `ArrayList` hota toh yahan CME aata. Iterator pe `remove`/`set`/`add` `UnsupportedOperationException` dete hain. Hatana ho toh `list.remove(x)` ya `list.removeIf(...)` use karo.

**Kab use karein**: read bahut zyada, write kabhi-kabhi, aur list chhoti. Event listeners, observers, rarely-changing routing ya config lists. Jaise [Observer pattern](#/topic/lld-09) mein subscribers ki list: publish har second, subscribe/unsubscribe kabhi-kabhi.

**Kab nahi**: write-heavy kaam. Har write O(n) copy hai aur purana array garbage banta hai. 50,000 `add` = lagbhag n²/2 element copies (Trap 4). `CopyOnWriteArraySet` andar `CopyOnWriteArrayList` hi hai, toh uska `add`/`contains` O(n) hai. Woh sirf chhote sets ke liye hai; bada concurrent set chahiye toh `ConcurrentHashMap.newKeySet()` lo. Ek aur baat: snapshot ka matlab hai reader ko thoda purana data dikh sakta hai. Listeners ke liye ye theek hai, "latest balance" ke liye nahi.

## ConcurrentLinkedQueue aur ConcurrentLinkedDeque

`ConcurrentLinkedQueue` unbounded FIFO queue hai jo Michael-Scott ke **non-blocking** algorithm pe bani hai (Javadoc mein paper ka naam hai). Locks nahi, sirf CAS. Koi thread beech mein ruk jaaye toh bhi doosre aage badhte rehte hain. `ConcurrentLinkedDeque` iska double-ended version hai.

Teen baatein yaad rakho:

- **Kabhi wait nahi karti.** Khaali queue pe `poll()` turant `null` deta hai. Consumer ko item ka intezaar karna hai toh `BlockingQueue` lo. `while (q.poll() == null) {}` jaisa spin CPU jalata hai.
- **`size()` O(n) hai**: poori list traverse karta hai, aur concurrent changes ke beech galat bhi ho sakta hai (Javadoc ka "NOT a constant-time operation").
- **`isEmpty()` ke baad `poll()` check-then-act hai** (Trap 6). Sahi pattern hai `poll()` ka result check karna:

```java
import java.util.*;
import java.util.concurrent.*;

class MetricsBuffer {
    private final Queue<String> pending = new ConcurrentLinkedQueue<>();

    void record(String metric) { pending.offer(metric); }        // many request threads, never blocks

    int flush() {                                                // a scheduled flusher drains periodically
        int sent = 0;
        String m;
        while ((m = pending.poll()) != null) {                   // act and check in ONE call
            sent++;                                              // send m to the metrics backend here
        }
        return sent;
    }
}
```

Ye shape (bahut producers, koi periodically drain kare, koi wait na kare) iska sweet spot hai.

## ConcurrentSkipListMap aur ConcurrentSkipListSet

Sorted bhi chahiye aur concurrent bhi? `TreeMap` thread-safe nahi hai, aur `synchronizedSortedMap` pe phir wahi ek lock aur iteration wali dikkat hai. `ConcurrentSkipListMap` ek **skip list** hai: sorted linked list ke upar "express lanes" ke index levels. Javadoc ke mutabiq `get`/`put`/`remove`/`containsKey` expected O(log n) hain. JDK mein `ConcurrentTreeMap` nahi hai. Wajah: balanced tree ka insert rotations se kai nodes ek saath badalta hai, jise lock-free banana mushkil hai. Skip list mein insert/delete bas kuch `next` pointers ka CAS hai.

Poora `NavigableMap` API milta hai (`firstEntry`, `ceilingEntry`, `headMap`, `pollFirstEntry`), sab concurrent:

```java
import java.util.*;
import java.util.concurrent.*;

public class OrderBook {
    public static void main(String[] args) throws Exception {
        // price -> quantity, kept sorted by price while many threads write
        ConcurrentSkipListMap<Integer, Integer> asks = new ConcurrentSkipListMap<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            for (int t = 0; t < 4; t++) {
                int trader = t;
                pool.submit(() -> {
                    for (int i = 0; i < 25; i++) {
                        int price = 1000 + i * 4 + trader;         // traders quote interleaved prices
                        asks.merge(price, 10, Integer::sum);       // atomic per key, like CHM
                    }
                });
            }
        }
        System.out.println("levels        = " + asks.size());
        System.out.println("best ask      = " + asks.firstEntry());
        System.out.println("ask >= 1050   = " + asks.ceilingEntry(1050));
        System.out.println("asks < 1005   = " + asks.headMap(1005));
        System.out.println("fill best     = " + asks.pollFirstEntry() + ", next best = " + asks.firstKey());
    }
}
```

Output:

```text
levels        = 100
best ask      = 1000=10
ask >= 1050   = 1050=10
asks < 1005   = {1000=10, 1001=10, 1002=10, 1003=10, 1004=10}
fill best     = 1000=10, next best = 1001
```

Use cases: leaderboard (score → players), order book, timestamp-indexed events (`headMap(now)` = jo due ho chuke), sliding-window rate limiter. Rules CHM jaise hi hain: null keys/values nahi, iterators weakly consistent, `putAll`/`clear` jaise bulk ops atomic nahi. Javadoc ek chhoti baat aur kehta hai: ascending views descending se tez hain. Trade-off: CHM ke O(1) ke against O(log n) aur zyada memory. Order nahi chahiye toh CHM hi lo.

## BlockingQueue: intezaar karne wali queue

`BlockingQueue` producer-consumer ka JDK jawab hai. Khaali queue pe `take()` so jaata hai, full queue pe `put()` so jaata hai. Yahi kaam [chapter 2](#/topic/mt-02) mein `wait`/`notifyAll` se haath se kiya tha. Null elements allowed nahi hain (NPE), kyunki `poll()` ka `null` "kuch nahi mila" ka signal hai.

### Chaar families of methods

Javadoc ki summary table, jo interview mein seedhi poochi jaati hai:

| | Exception phenkta hai | Special value deta hai | Block karta hai | Timeout ke saath |
|---|---|---|---|---|
| Insert | `add(e)` → `IllegalStateException` | `offer(e)` → `false` | `put(e)` | `offer(e, time, unit)` → `false` |
| Remove | `remove()` → `NoSuchElementException` | `poll()` → `null` | `take()` | `poll(time, unit)` → `null` |
| Examine | `element()` | `peek()` | n/a | n/a |

`put`/`take` aur timed versions `InterruptedException` phenkte hain, toh blocked thread ko interrupt se jagaya ja sakta hai ([chapter 1](#/topic/mt-01)). Production mein timed versions zyada safe hain: "2 second mein jagah nahi mili toh request reject karo" bina hamesha atke.

### Implementations

| Implementation | Bounded? | Andar | Order | Kab |
|---|---|---|---|---|
| `ArrayBlockingQueue` | Haan, fixed (constructor mein) | Array + **ek** `ReentrantLock`, `notEmpty`/`notFull` conditions; optional fairness | FIFO | Fixed buffer, predictable memory |
| `LinkedBlockingQueue` | Optional; default `Integer.MAX_VALUE` (practically unbounded) | Linked nodes + **do locks** (`putLock`, `takeLock`), toh put aur take parallel chal sakte hain | FIFO | High-throughput pipelines, par capacity hamesha do |
| `LinkedBlockingDeque` | Optional | Ek lock, dono ends pe put/take | FIFO/LIFO | Deque chahiye (dono taraf se kaam) |
| `PriorityBlockingQueue` | Nahi (`put` kabhi block nahi karta) | Heap + ek lock | Priority (comparator) | Priority wala kaam; iterator sorted nahi |
| `DelayQueue` | Nahi | `PriorityQueue` + lock; elements `Delayed` implement karte hain | Jiska delay pehle khatam | Retry after X, TTL expiry |
| `SynchronousQueue` | Capacity **zero** | Direct handoff; `size()` hamesha 0 | n/a | Producer seedha consumer ko de, buffer nahi |
| `LinkedTransferQueue` | Nahi | Koi lock nahi, CAS-based "dual queue"; `transfer(e)` tab tak ruke jab tak consumer le na le | FIFO | Kabhi buffer, kabhi "consumer ke haath mein do" |

Ek tour, sab ek program mein:

```java
import java.util.*;
import java.util.concurrent.*;

public class QueueTour {
    record Job(String name, long runAtNanos) implements Delayed {
        static Job in(String name, long millis) {
            return new Job(name, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(millis));
        }
        public long getDelay(TimeUnit unit) {
            return unit.convert(runAtNanos - System.nanoTime(), TimeUnit.NANOSECONDS);
        }
        public int compareTo(Delayed o) {
            return Long.compare(getDelay(TimeUnit.NANOSECONDS), o.getDelay(TimeUnit.NANOSECONDS));
        }
    }

    public static void main(String[] args) throws Exception {
        // ArrayBlockingQueue: bounded, so offer() can fail and offer(timeout) can give up
        BlockingQueue<String> abq = new ArrayBlockingQueue<>(2);
        System.out.println("ABQ offer x3      : " + abq.offer("a") + " " + abq.offer("b") + " " + abq.offer("c"));
        System.out.println("ABQ offer 100ms   : " + abq.offer("c", 100, TimeUnit.MILLISECONDS));
        System.out.println("ABQ poll x3       : " + abq.poll() + " " + abq.poll() + " " + abq.poll());

        // PriorityBlockingQueue: unbounded, take() returns the smallest element first
        BlockingQueue<Integer> pbq = new PriorityBlockingQueue<>(List.of(5, 1, 4, 2));
        System.out.println("PBQ take order    : " + pbq.take() + " " + pbq.take() + " " + pbq.take() + " " + pbq.take());

        // DelayQueue: an element can be taken only after its delay expires
        DelayQueue<Job> dq = new DelayQueue<>();
        long start = System.nanoTime();
        dq.put(Job.in("retry-payment", 300));
        dq.put(Job.in("send-reminder", 100));
        System.out.println("DQ poll right away: " + dq.poll());
        for (int i = 0; i < 2; i++) {
            Job j = dq.take();
            long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
            System.out.println("DQ took           : " + j.name() + " after ~" + ms / 100 * 100 + " ms");  // rounded down
        }

        // SynchronousQueue: zero capacity, offer() succeeds only if a taker is already waiting
        SynchronousQueue<String> sq = new SynchronousQueue<>();
        System.out.println("SQ offer, no taker: " + sq.offer("hello") + ", size = " + sq.size());
        Thread taker = new Thread(() -> {
            try {
                System.out.println("SQ taker got      : " + sq.take());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        taker.start();
        sq.put("hello");                                    // blocks until the taker receives it
        taker.join();

        // LinkedTransferQueue: unbounded; tryTransfer() hands off only to a waiting consumer
        LinkedTransferQueue<String> ltq = new LinkedTransferQueue<>();
        System.out.println("LTQ tryTransfer   : " + ltq.tryTransfer("event") + ", offer: " + ltq.offer("event")
                + ", size = " + ltq.size());
    }
}
```

Output (mere teeno runs mein same):

```text
ABQ offer x3      : true true false
ABQ offer 100ms   : false
ABQ poll x3       : a b null
PBQ take order    : 1 2 4 5
DQ poll right away: null
DQ took           : send-reminder after ~100 ms
DQ took           : retry-payment after ~300 ms
SQ offer, no taker: false, size = 0
SQ taker got      : hello
LTQ tryTransfer   : false, offer: true, size = 1
```

`DelayQueue` mein dono jobs the, phir bhi `poll()` ne `null` diya, kyunki kisi ka delay khatam nahi hua tha. Uska `size()` phir bhi unexpired elements ginta hai. `SynchronousQueue` pe `offer` tab tak fail hota hai jab tak koi taker pehle se wait na kar raha ho. Yahi baat executors mein kaam aayegi.

## Producer-consumer, poison pill aur back-pressure

### `BlockingQueue` ke saath producer-consumer

[Chapter 2](#/topic/mt-02) ke `BoundedBuffer` mein ek lock, do `while` loops aur do `notifyAll` the, aur har ek line galat hone ka mauka thi. `ArrayBlockingQueue` andar yahi sab karta hai (ek `ReentrantLock` aur do `Condition`, [chapter 4](#/topic/mt-04)), toh tumhara code sirf business logic reh jaata hai:

```mermaid
flowchart LR
    P0["producer-0"] -->|"put: full ho toh wait"| Q[["ArrayBlockingQueue capacity 3"]]
    P1["producer-1"] -->|put| Q
    Q -->|"take: khaali ho toh wait"| C0["consumer-0"]
    Q -->|take| C1["consumer-1"]
    Q -->|take| C2["consumer-2"]
```

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class OrderPipeline {
    record Order(int id, int amount) {}
    static final Order POISON = new Order(-1, 0);           // sentinel: "no more orders"

    public static void main(String[] args) throws Exception {
        BlockingQueue<Order> queue = new ArrayBlockingQueue<>(3);   // bounded: back-pressure on producers
        int producers = 2, consumers = 3, perProducer = 5;
        AtomicLong revenue = new AtomicLong();
        AtomicInteger processed = new AtomicInteger();

        List<Thread> producerThreads = new ArrayList<>();
        for (int p = 0; p < producers; p++) {
            int base = p * 100;
            Thread t = new Thread(() -> {
                try {
                    for (int i = 1; i <= perProducer; i++) {
                        queue.put(new Order(base + i, 10 * i));     // blocks while the queue is full
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, "producer-" + p);
            producerThreads.add(t);
            t.start();
        }

        List<Thread> consumerThreads = new ArrayList<>();
        for (int c = 0; c < consumers; c++) {
            Thread t = new Thread(() -> {
                try {
                    while (true) {
                        Order o = queue.take();                     // blocks while the queue is empty
                        if (o == POISON) break;                     // identity check on the sentinel
                        Thread.sleep(20);                           // pretend to charge the card
                        revenue.addAndGet(o.amount());
                        processed.incrementAndGet();
                    }
                    System.out.println(Thread.currentThread().getName() + " got the pill, exiting");
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, "consumer-" + c);
            consumerThreads.add(t);
            t.start();
        }

        for (Thread t : producerThreads) t.join();                  // 1. all real orders are in the queue
        for (int c = 0; c < consumers; c++) queue.put(POISON);      // 2. one pill per consumer, AFTER the data
        for (Thread t : consumerThreads) t.join();
        System.out.println("processed " + processed.get() + " orders, revenue = " + revenue.get() + " (expected 10 orders, 300)");
    }
}
```

Sample output (exit ka order har run mein alag, aakhri line hamesha same):

```text
consumer-0 got the pill, exiting
consumer-2 got the pill, exiting
consumer-1 got the pill, exiting
processed 10 orders, revenue = 300 (expected 10 orders, 300)
```

Consumer ne `Order` ke fields bina kisi lock ke padhe. Ye safe hai kyunki `put` → `take` happens-before edge hai.

### Poison pill: shutdown ka tareeka

`BlockingQueue` mein koi `close()` nahi hai. Javadoc khud suggest karta hai ki producers ek special "end-of-stream" ya **poison** object daalein. Rules:

1. **Har consumer ke liye ek pill.** Consumer pill khaa ke exit karta hai, toh N consumers = N pills. Kam pills = baaki consumers `take()` mein hamesha ke liye soye (Trap 7).
2. **Pill data ke baad.** Pehle saare producers khatam hon (`join`, ya `CountDownLatch`, [chapter 10](#/topic/mt-10)), phir pills. Koi producer pill ke baad bhi daal raha ho toh woh item kabhi process nahi hoga.
3. **Pill pehchaanne ke liye identity (`==`) lo**, ek dedicated sentinel object ke saath, taaki koi real item galti se pill na ban jaaye.
4. Bounded queue full ho toh `put(POISON)` bhi wait karega. Consumers zinda hain toh ye theek hai.

Alternatives: executor ka `shutdown()` (andar queue khatam hone tak kaam chalta hai), `shutdownNow()` (interrupt), ya consumers `poll(timeout)` ke saath ek `volatile boolean running` check karein. Executors ke saath poison pill ki zaroorat aksar padti hi nahi ([chapter 6](#/topic/mt-06)).

### Back-pressure: bounded queue kyun

Producer consumer se tez hai toh fark kahin toh jama hoga. **Unbounded** queue mein woh fark memory mein jama hota hai, chupchaap, jab tak OOM na aa jaaye. **Bounded** queue full hone pe producer ko rok deti hai. Isi slow-down signal ko **back-pressure** kehte hain:

```java
import java.util.concurrent.*;

public class BackPressure {
    static void run(String label, BlockingQueue<Integer> queue) throws Exception {
        int items = 50;
        Thread consumer = new Thread(() -> {
            try {
                for (int i = 0; i < items; i++) {
                    queue.take();
                    Thread.sleep(10);                       // slow downstream: ~100 items/second
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        consumer.start();

        long start = System.nanoTime();
        int peak = 0;
        for (int i = 0; i < items; i++) {
            queue.put(i);                                   // fast producer
            peak = Math.max(peak, queue.size());
        }
        long producerMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        consumer.join();
        System.out.printf("%-28s producer done after %3d ms, peak queue size %d%n", label, producerMs, peak);
    }

    public static void main(String[] args) throws Exception {
        run("LinkedBlockingQueue()", new LinkedBlockingQueue<>());        // unbounded
        run("ArrayBlockingQueue(5)", new ArrayBlockingQueue<>(5));        // bounded
    }
}
```

Sample output (timing machine pe depend karta hai):

```text
LinkedBlockingQueue()        producer done after   0 ms, peak queue size 50
ArrayBlockingQueue(5)        producer done after 634 ms, peak queue size 5
```

Unbounded queue mein producer turant "done" ho gaya aur saara backlog queue mein pada raha. 50 ki jagah 5 crore items hote toh heap khatam ho jaata. Bounded queue ne producer ko consumer ki speed pe chalaya aur memory 5 items pe ruki rahi. Full queue pe teen strategies hain: **block** (`put`: upstream bhi slow ho jaaye), **timeout ke baad reject** (`offer(e, 200, MILLISECONDS)` false de toh HTTP 429 ya "try later"), ya **caller khud kaam kare** (executors ka `CallerRunsPolicy`). Rule of thumb: production mein har queue ki capacity soch ke do.

## Executors andar se yahi queues chalate hain

`ThreadPoolExecutor` ek thread pool + ek `BlockingQueue<Runnable>` hai. `execute(task)` ka logic JDK source ke comment ke mutabiq teen steps ka hai:

```mermaid
flowchart TD
    S["execute(task)"] --> A{"running threads, core size se kam?"}
    A -->|haan| N1["naya core thread, task usko"]
    A -->|nahi| B{"workQueue.offer(task) chala?"}
    B -->|haan| Q["task queue mein wait karega"]
    B -->|"nahi, queue full"| C{"threads, max size se kam?"}
    C -->|haan| N2["naya extra thread"]
    C -->|nahi| R["RejectedExecutionHandler"]
```

Gaur karo: **queue pehle bharti hai, extra threads baad mein banti hain**. Bounded queue ke saath dekho:

```java
import java.util.concurrent.*;

public class PoolQueueDemo {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                1, 2,                                   // core 1, max 2
                30, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(2));           // bounded work queue: capacity 2
        CountDownLatch release = new CountDownLatch(1);
        Runnable slow = () -> {
            try { release.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        };

        for (int i = 1; i <= 5; i++) {
            try {
                pool.execute(slow);
                System.out.println("task " + i + " accepted -> threads=" + pool.getPoolSize()
                        + ", queued=" + pool.getQueue().size());
            } catch (RejectedExecutionException e) {
                System.out.println("task " + i + " REJECTED (threads and queue both full)");
            }
        }
        release.countDown();                            // let the blocked tasks finish
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
    }
}
```

Output:

```text
task 1 accepted -> threads=1, queued=0
task 2 accepted -> threads=1, queued=1
task 3 accepted -> threads=1, queued=2
task 4 accepted -> threads=2, queued=2
task 5 REJECTED (threads and queue both full)
```

`Executors` ke factory methods kaunsi queue lagate hain (JDK source se verified):

| Factory | Queue | Natija |
|---|---|---|
| `newFixedThreadPool(n)`, `newSingleThreadExecutor()` | `LinkedBlockingQueue` (unbounded) | Kabhi reject nahi; overload pe backlog memory mein badhta rahega (Trap 5); `maximumPoolSize` bekaar |
| `newCachedThreadPool()` | `SynchronousQueue` (core 0, max `Integer.MAX_VALUE`) | Koi buffer nahi: idle thread na mile toh naya thread. Overload pe hazaron threads |
| `newScheduledThreadPool(n)` | Internal `DelayedWorkQueue` (`DelayQueue` jaisa idea) | Tasks delay ke hisaab se nikalte hain |
| Apna `new ThreadPoolExecutor(...)` | Tumhari choice, jaise `ArrayBlockingQueue(500)` | Bounded queue + rejection policy = back-pressure |

Spring ka `ThreadPoolTaskExecutor` bhi default mein `queueCapacity = Integer.MAX_VALUE` rakhta hai, toh capacity set kiye bina `maxPoolSize` kabhi kaam mein nahi aata. Boot mein `spring.task.execution.pool.queue-capacity` set karo. Pool sizing aur rejection policies ki detail [chapter 6](#/topic/mt-06) mein hai.

::: interview
"Executor mein `LinkedBlockingQueue` vs `SynchronousQueue` vs `ArrayBlockingQueue`?" ka crisp jawab: "Unbounded `LinkedBlockingQueue` (fixed pool) kabhi reject nahi karti, toh `maxPoolSize` bekaar ho jaata hai aur overload memory mein jama hota hai. `SynchronousQueue` (cached pool) buffer nahi karti, har task ko turant thread chahiye, toh overload pe threads explode hote hain. Production mein bounded `ArrayBlockingQueue` + explicit rejection policy (jaise `CallerRunsPolicy`) lo, taaki back-pressure mile."
:::

## Kaunsa collection kab: decision table

| Zaroorat | Lo | Bacho |
|---|---|---|
| Shared key-value map, cache, counters | `ConcurrentHashMap` + `merge`/`compute*`; hot counters pe `LongAdder` values | `synchronizedMap`, `Hashtable`, CHM pe `get` + `put` |
| Concurrent `Set` | `ConcurrentHashMap.newKeySet()` | `synchronizedSet(new HashSet<>())` hot path pe |
| Sorted map/set, range queries, shared | `ConcurrentSkipListMap` / `ConcurrentSkipListSet` | `TreeMap` bina lock ke |
| Read-mostly chhoti list (listeners, config) | `CopyOnWriteArrayList` | COW list pe frequent writes |
| Non-blocking FIFO, koi wait nahi karta | `ConcurrentLinkedQueue` / `ConcurrentLinkedDeque` | `poll()` pe spin karna |
| Producer-consumer, intezaar ke saath | `ArrayBlockingQueue` ya bounded `LinkedBlockingQueue` | Unbounded queue bina soche |
| Priority order mein kaam | `PriorityBlockingQueue` (unbounded, toh upstream limit lagao) | Ye maan lena ki iterator sorted hai |
| "X time baad process karo" | `DelayQueue`, ya seedha `ScheduledExecutorService` | `sleep` wale loops |
| Direct handoff, buffer bilkul nahi | `SynchronousQueue` | Isse bounded buffer samajhna |
| Kai collections/fields ek saath consistent | `synchronized` / `ReentrantLock` | "Dono CHM hain toh atomic hoga" |
| Data badalta hi nahi | `List.copyOf` / `Map.copyOf` (immutable) | Bekaar ki locking |

Aakhri do lines ko halke mein mat lo. Do concurrent maps mein ek saath update (`orders` aur `ordersByUser`) atomic nahi hota. Har map alag-alag thread-safe hai, combination nahi. Invariant kai structures pe ho toh lock chahiye ([chapter 4](#/topic/mt-04)).

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Racy outputs mere runs ke samples hain.

### Trap 1: cache mein `null`

```java
import java.util.*;
import java.util.concurrent.*;

public class CTrap1 {
    static final Map<String, String> cache = new ConcurrentHashMap<>();

    static String findNickname(String userId) {           // pretend DB lookup: most users have no nickname
        return userId.equals("u1") ? "ace" : null;
    }

    public static void main(String[] args) {
        for (String id : List.of("u1", "u2")) {
            cache.put(id, findNickname(id));                 // cache every answer, even "no nickname"
            System.out.println("cached " + id);
        }
    }
}
```

**Answer: `cached u1`, phir `u2` pe `Exception in thread "main" java.lang.NullPointerException` (`ConcurrentHashMap.putVal` se).** `HashMap` hota toh chal jaata. CHM null value nahi leta, taaki `get` ka `null` hamesha "absent" ho. Fix: "nickname nahi hai" ke liye ek sentinel value (`""` ya ek constant), `Optional<String>` values, ya negative results cache hi mat karo. `computeIfAbsent` ka function `null` lautaye toh entry banti hi nahi, exception bhi nahi aata.

### Trap 2: lock ke andar iterate + remove

```java
import java.util.*;

public class CTrap2 {
    public static void main(String[] args) {
        List<String> sessions = Collections.synchronizedList(
                new ArrayList<>(List.of("s1-expired", "s2", "s3")));
        synchronized (sessions) {                              // locked properly this time
            for (String s : sessions) {
                if (s.endsWith("expired")) sessions.remove(s);
            }
        }
        System.out.println(sessions);
    }
}
```

**Answer: `ConcurrentModificationException`**, single thread mein, lock ke saath bhi. Lock doosre threads ko rokta hai. Yahan iterator ke peeche list **isi thread** ne badli, aur `ArrayList` ka fail-fast iterator agle `next()` pe pakad leta hai (lock reentrant hai, toh `remove` khud bina atke chal gaya). Fix: `sessions.removeIf(s -> s.endsWith("expired"))` (wrapper mein synchronized hai), ya lock ke andar explicit `Iterator` aur `it.remove()`.

### Trap 3: `size()` se limit

```java
import java.util.*;
import java.util.concurrent.*;

public class SizeLimit {
    static final int MAX_SESSIONS = 1_000;
    static final Map<String, Long> sessions = new ConcurrentHashMap<>();

    static boolean login(String user) {
        if (sessions.size() < MAX_SESSIONS) {           // check ...
            sessions.put(user, System.nanoTime());       // ... then act
            return true;
        }
        return false;
    }

    public static void main(String[] args) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int id = t;
                pool.submit(() -> {
                    for (int i = 0; i < 1_000; i++) login("u" + id + "-" + i);
                });
            }
        }
        System.out.println("sessions = " + sessions.size() + " (limit " + MAX_SESSIONS + ")");
    }
}
```

**Answer: limit cross ho sakti hai.** Mere chhe runs mein 1003, 1001, 1003, 1000, 1003, 1003. Kai threads ne ek saath `999 < 1000` dekha aur sab ne `put` kar diya. `size()` khud bhi concurrent updates ke beech sirf estimate hai. Fix: slot pehle atomically reserve karo: `Semaphore.tryAcquire()` ([chapter 10](#/topic/mt-10)), ya `AtomicInteger.incrementAndGet()` aur limit cross ho toh `decrementAndGet()` karke reject.

### Trap 4: COW list pe har request pe write

```java
import java.util.*;
import java.util.concurrent.*;

public class CowWrites {
    static long timeAdds(List<Integer> list, int n) {
        long start = System.nanoTime();
        for (int i = 0; i < n; i++) list.add(i);               // a write-heavy workload
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
    }

    public static void main(String[] args) {
        int n = 50_000;
        System.out.println("synchronizedList: " + timeAdds(Collections.synchronizedList(new ArrayList<>()), n) + " ms");
        System.out.println("CopyOnWriteArrayList: " + timeAdds(new CopyOnWriteArrayList<>(), n) + " ms");
    }
}
```

**Answer (sample): `synchronizedList: 1 ms`, `CopyOnWriteArrayList: 412 ms`.** Aath runs mein COW ne 208 se 412 ms liye (`synchronizedList` ne 1–2 ms), aur ye bhi sirf ek thread pe. Har `add` poore array ki copy hai, toh n adds ≈ n²/2 element copies (50,000 pe lagbhag 125 crore), upar se har write pe naya array garbage. Request log, audit trail ya kisi bhi write-heavy list ke liye COW galat choice hai: `ConcurrentLinkedQueue` ya synchronized list lo. Ek saath bahut add karne hain toh `addAll` karo, woh ek hi copy karta hai.

### Trap 5: `newFixedThreadPool` aur traffic spike

```java
import java.util.concurrent.*;

public class UnboundedPool {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = (ThreadPoolExecutor) Executors.newFixedThreadPool(2);
        int rejected = 0;
        for (int i = 0; i < 100_000; i++) {                     // a traffic spike: 100k requests
            try {
                pool.execute(() -> {
                    try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                });
            } catch (RejectedExecutionException e) {
                rejected++;
            }
        }
        System.out.println("queue type = " + pool.getQueue().getClass().getSimpleName()
                + ", queued = " + pool.getQueue().size()
                + ", remainingCapacity = " + pool.getQueue().remainingCapacity()
                + ", rejected = " + rejected);
        pool.shutdownNow();                                      // drop the backlog so the demo ends
    }
}
```

**Answer: `queue type = LinkedBlockingQueue, queued = 99998, remainingCapacity = 2147383649, rejected = 0`.** Kuch reject nahi hua, aur system "healthy" dikhta hai. Par aakhri task ~99998 / 2 × 50 ms ≈ 2500 second (lagbhag 42 minute) baad chalega. Har queued task heap mein baitha hai; spike lamba chala toh OOM. Caller ko slow-down ka koi signal hi nahi mila. Fix: `new ThreadPoolExecutor(core, max, keepAlive, unit, new ArrayBlockingQueue<>(cap), new ThreadPoolExecutor.CallerRunsPolicy())` jaisa bounded setup, aur metrics pe queue size dekho.

### Trap 6: `isEmpty()` phir `poll()`

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class IsEmptyPoll {
    public static void main(String[] args) throws Exception {
        int crashes = 0;
        for (int round = 0; round < 200; round++) {
            Queue<String> jobs = new ConcurrentLinkedQueue<>();
            for (int i = 0; i < 1_000; i++) jobs.add("job-" + i);
            AtomicInteger npe = new AtomicInteger();
            try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
                for (int t = 0; t < 4; t++) {
                    pool.submit(() -> {
                        while (!jobs.isEmpty()) {                 // check ...
                            try {
                                String job = jobs.poll();         // ... then act: someone else may have taken the last one
                                job.length();
                            } catch (NullPointerException e) {
                                npe.incrementAndGet();
                            }
                        }
                    });
                }
            }
            crashes += npe.get();
        }
        System.out.println("NPEs in 200 rounds: " + crashes);
    }
}
```

**Answer: kuch `NullPointerException`** (mere teen runs mein 62, 43, 55). Queue ke end pe kai workers ne ek saath "khaali nahi hai" dekha, ek ne aakhri job le li, baaki ko `poll()` se `null` mila. Har call thread-safe hai, combination nahi. Fix: `String job; while ((job = jobs.poll()) != null) { ... }`.

### Trap 7: ek pill, teen consumers

```java
import java.util.*;
import java.util.concurrent.*;

public class OnePill {
    static final String POISON = new String("POISON");          // unique sentinel object

    public static void main(String[] args) throws Exception {
        BlockingQueue<String> queue = new LinkedBlockingQueue<>();
        List<Thread> consumers = new ArrayList<>();
        for (int c = 0; c < 3; c++) {
            Thread t = new Thread(() -> {
                try {
                    while (queue.take() != POISON) { /* process the item */ }
                    System.out.println(Thread.currentThread().getName() + " exited");
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, "consumer-" + c);
            t.setDaemon(true);                                    // so this demo can still end
            consumers.add(t);
            t.start();
        }

        for (int i = 0; i < 10; i++) queue.put("item-" + i);
        queue.put(POISON);                                        // BUG: one pill for three consumers

        for (Thread t : consumers) t.join(500);
        for (Thread t : consumers) System.out.println(t.getName() + " " + t.getState());
    }
}
```

**Answer: sirf ek consumer exit karta hai; baaki do `WAITING` mein atke rehte hain.** Sample: `consumer-1 exited`, phir `consumer-0 WAITING`, `consumer-1 TERMINATED`, `consumer-2 WAITING` (kaun exit karta hai, ye har run mein badalta hai). Daemon na hote toh JVM kabhi exit hi na karta. Fix: har consumer ke liye ek pill. `new String("POISON")` jaan-bujh ke hai: literal `"POISON"` interned hota hai, toh koi real message bhi same reference ho sakta tha.

### Trap 8: `add` vs `offer` vs `put`

```java
import java.util.concurrent.*;

public class CTrap8 {
    public static void main(String[] args) throws Exception {
        BlockingQueue<String> q = new ArrayBlockingQueue<>(2);
        System.out.println(q.offer("a") + " " + q.offer("b") + " " + q.offer("c"));
        System.out.println(q.poll(100, TimeUnit.MILLISECONDS) + " " + q.remainingCapacity());
        q.add("d");
        q.add("e");
        System.out.println("done");
    }
}
```

**Answer:** `true true false`, phir `a 1`, phir `q.add("e")` pe `java.lang.IllegalStateException: Queue full`. `done` print nahi hota. Full queue pe `offer` `false` deta hai, `add` exception phenkta hai, aur `put` hota toh main thread hamesha ke liye block ho jaata. `poll(timeout)` ne turant `a` de diya kyunki element maujood tha; timeout sirf khaali queue pe kaam aata hai.

::: card
@q `Collections.synchronizedMap` thread-safe hai, phir bhi kaafi kyun nahi?
@a Teen wajah. (1) Sirf single calls atomic hain; `containsKey` + `put` ya `get` + `put` jaise compound actions ke beech lock chhoot jaata hai, toh race rehti hai. (2) Iteration (Iterator/Spliterator/Stream) synchronized nahi; khud `synchronized (map)` lagana padta hai, warna CME. (3) Ek hi lock pe saare reads aur writes serialize hote hain, toh scale nahi karta. Fix: CHM ke atomic methods, ya client-side locking wrapper ke hi lock pe.
:::

::: card
@q ConcurrentHashMap null keys aur values kyun allow nahi karta?
@a Ambiguity ki wajah se. `get(k)` ka `null` matlab "key absent" ya "null pe mapped", dono ho sakta tha. Single thread mein `containsKey` se pata chal jaata, par concurrent map mein `containsKey` aur `get` ke beech doosra thread map badal sakta hai. Nulls ban karke `get` ka `null` hamesha "absent" hai. `put(k, null)`, `get(null)`, `containsKey(null)` sab NPE dete hain. Hashtable aur ConcurrentSkipListMap bhi nulls nahi lete.
:::

::: card
@q CHM thread-safe hai, toh `if (!map.containsKey(k)) map.put(k, v);` safe hai?
@a Nahi. Dono calls alag-alag atomic hain, combination nahi; do threads dono `containsKey` false dekh sakte hain aur dono `put` karenge. Mere demo mein 1 lakh keys pe 1.3 se 2.1 lakh "claims" aaye. Fix: `putIfAbsent(k, v) == null` ya `computeIfAbsent`. Rule: CHM pe har read-modify-write ek hi method call mein karo.
:::

::: card
@q `putIfAbsent` aur `computeIfAbsent` mein kya farak hai?
@a Dono atomic "absent ho toh daalo" hain. `putIfAbsent(k, v)` mein value pehle hi ban chuki hoti hai (eager), key present ho tab bhi object bana. `computeIfAbsent(k, fn)` function sirf absent hone pe chalata hai (lazy) aur current value return karta hai, toh mehenge objects aur `map.computeIfAbsent(k, x -> new ArrayList<>()).add(item)` jaise multimap idioms ke liye best hai. `putIfAbsent` purani value ya `null` return karta hai.
:::

::: card
@q CHM mein `compute` aur `merge` kab use karte ho?
@a Jab update purani value pe depend kare. `merge(k, 1, Integer::sum)` counters ke liye: absent ho toh 1, warna sum, sab ek atomic step mein. `compute(k, (key, old) -> ...)` general read-modify-write ke liye. Function `null` lautaye toh entry hat jaati hai. `get` + `put` likhoge toh lost updates aayenge (demo mein ~40% counts gayab). Hot counters ke liye `computeIfAbsent(k, x -> new LongAdder()).increment()`.
:::

::: card
@q `computeIfAbsent` ke function mein kya nahi karna chahiye?
@a Function bin ke lock ke andar chalta hai. Isliye: (1) lambi computation ya I/O nahi, warna us bin pe doosre writers ruk jaate hain (reads nahi rukte); (2) same map ko modify nahi karna. Recursive memoization (`fib` jo andar se `computeIfAbsent` call kare) pe `IllegalStateException: Recursive update` aa sakta hai, aur chhote inputs pe chal bhi jaata hai, isliye test mein nahi pakda jaata. Fix: pehle `get`, computation bahar, phir `putIfAbsent`.
:::

::: card
@q Weakly consistent iterator kya hota hai?
@a Concurrent collections (CHM, CLQ, skip list, blocking queues) ke iterators: doosre threads ke modifications ke saath chal sakte hain, kabhi CME nahi dete, construction ke waqt jo elements the unhe exactly ek baar dete hain, aur baad ke changes dikha bhi sakte hain aur nahi bhi. Fail-fast (`ArrayList`, `HashMap`) CME deta hai; snapshot (`CopyOnWriteArrayList`) banne ke pal ki copy dikhata hai.
:::

::: card
@q CHM ka `size()` concurrent updates ke dauraan bharose layak hai?
@a Nahi. Javadoc ke hisaab se `size`, `isEmpty`, `containsValue` concurrent updates ke beech transient state dikhate hain: monitoring/estimate ke liye theek, program control ke liye nahi. `size()` int mein clamp hota hai, `mappingCount()` long deta hai, par woh bhi estimate hai. `if (map.size() < LIMIT) put` limit cross karta hai; Semaphore ya atomic counter se slot reserve karo.
:::

::: card
@q CopyOnWriteArrayList kaise kaam karta hai aur kab use karte ho?
@a Har write lock leta hai, poore array ki copy banata hai, change karta hai, aur volatile reference swap karta hai. Reads aur iteration bina lock ke; iterator snapshot hai, CME nahi deta, aur `it.remove()` pe `UnsupportedOperationException`. Use: read-mostly chhoti lists, jaise event listeners aur config. Write-heavy pe bura: har write O(n) copy + garbage. `CopyOnWriteArraySet` bhi COW list pe bana hai, toh `contains` O(n).
:::

::: card
@q ConcurrentLinkedQueue aur LinkedBlockingQueue mein kya farak hai?
@a `ConcurrentLinkedQueue` lock-free (CAS, Michael-Scott algorithm), unbounded aur non-blocking hai: khaali pe `poll()` turant `null`, koi wait nahi; `size()` O(n). `LinkedBlockingQueue` locks (alag put aur take lock) aur conditions use karti hai, `take()`/`put()` wait karte hain, aur capacity de sakte ho. Consumer ko wait karna hai ya back-pressure chahiye toh BlockingQueue; bas thread-safe handoff chahiye aur koi wait nahi karta toh CLQ.
:::

::: card
@q ConcurrentSkipListMap kab use karoge? ConcurrentTreeMap kyun nahi hai?
@a Jab sorted order ya range queries (`firstKey`, `ceilingEntry`, `headMap`, `pollFirstEntry`) concurrent chahiye: leaderboard, order book, time-indexed events. Operations expected O(log n), iterators weakly consistent, nulls nahi. Tree nahi kyunki balanced tree ke rotations kai nodes ek saath badalte hain, jise lock-free banana mushkil hai; skip list mein insert/delete kuch pointers ka CAS hai. Order nahi chahiye toh CHM (O(1)) behtar.
:::

::: card
@q BlockingQueue ke insert/remove methods ke chaar flavours batao.
@a Exception: `add`/`remove`/`element` (full pe `IllegalStateException: Queue full`, khaali pe `NoSuchElementException`). Special value: `offer` → `false`, `poll`/`peek` → `null`. Block: `put`/`take` (hamesha wait). Timeout: `offer(e, t, unit)`/`poll(t, unit)` (time ke baad false/null). Blocking aur timed versions `InterruptedException` dete hain. Null elements allowed nahi.
:::

::: card
@q ArrayBlockingQueue vs LinkedBlockingQueue?
@a ABQ: hamesha bounded, pre-allocated array, ek `ReentrantLock` aur do conditions (`notEmpty`, `notFull`), optional fairness; memory predictable. LBQ: linked nodes (har put pe allocation), optionally bounded (default `Integer.MAX_VALUE`), do alag locks (`putLock`, `takeLock`), toh producers aur consumers ek doosre ko kam block karte hain aur throughput aksar behtar. LBQ ka trap: capacity na do toh practically unbounded.
:::

::: card
@q SynchronousQueue kya hai aur kahan use hota hai?
@a Zero capacity queue: har `put` tab tak rukta hai jab tak koi `take` na kare, aur ulta bhi. `size()` hamesha 0, aur `offer()` tabhi true jab koi taker pehle se wait kar raha ho. Direct handoff ke liye hai. `Executors.newCachedThreadPool()` isi ko use karta hai: idle thread mila toh task use, warna naya thread (max `Integer.MAX_VALUE`). Isliye overload pe cached pool threads explode kar deta hai.
:::

::: card
@q Poison pill pattern kya hai? Rules?
@a BlockingQueue mein `close()` nahi hai, toh producers khatam hone pe ek special sentinel object daalte hain; consumer use dekh ke exit karta hai. Rules: har consumer ke liye ek pill; pills tabhi jab saare producers khatam (join ya latch); sentinel ko identity (`==`) se pehchaano; bounded queue pe `put(pill)` bhi wait kar sakta hai. Kam pills = baaki consumers `take()` mein hamesha atke. Executors ke saath aksar `shutdown()` hi kaafi hai.
:::

::: card
@q Back-pressure kya hai aur bounded queue use kaise deti hai?
@a Producer consumer se tez ho toh slow-down ka signal upstream tak pahunchana. Unbounded queue backlog ko chupchaap memory mein jama karti hai (latency badhti hai, phir OOM). Bounded queue full hone pe `put` producer ko rokta hai, `offer(timeout)` false deta hai (request reject, jaise 429), ya executor mein `CallerRunsPolicy` caller thread se kaam karwa ke submit rate dheema karta hai.
:::

::: card
@q `Executors.newFixedThreadPool` production mein risky kyun maana jaata hai?
@a Andar unbounded `LinkedBlockingQueue` hai: kabhi reject nahi karta, `maximumPoolSize` kabhi use nahi hota, aur overload pe tasks heap mein jama hote rehte hain. Latency minutes tak jaati hai, phir OOM, aur caller ko koi signal nahi milta. Fix: apna `ThreadPoolExecutor` with bounded `ArrayBlockingQueue` + rejection policy. Spring `ThreadPoolTaskExecutor` ka default `queueCapacity` bhi `Integer.MAX_VALUE` hai.
:::

::: card
@q DelayQueue aur PriorityBlockingQueue kab use karte ho?
@a `PriorityBlockingQueue`: unbounded heap; `take()` comparator ke hisaab se sabse chhota element deta hai (priority jobs); `put` kabhi block nahi karta, aur iterator sorted order guarantee nahi karta. `DelayQueue`: elements `Delayed` implement karte hain; element tabhi nikalta hai jab uska delay khatam ho (retry after X, session/TTL expiry). `poll()` unexpired pe `null` deta hai, par `size()` sab ginta hai. Scheduling ke liye aksar `ScheduledExecutorService` seedha behtar hai.
:::

::: quiz
@q `Map<String, String> m = new ConcurrentHashMap<>(); m.put("k", null);` kya hoga?
@options
- Entry `k=null` ban jaayegi
- `NullPointerException`
- Kuch nahi hoga, put ignore ho jaayega
- Compile error
@answer 2
@explain CHM null keys aur null values dono reject karta hai (NPE), taaki `get` ka `null` hamesha "absent" ka matlab de. `HashMap` yahan chal jaata.
:::

::: quiz
@q CHM pe 8 threads word count kar rahe hain. Kaunsa update lost updates se bachata hai?
@options
- `Integer c = map.get(w); map.put(w, c == null ? 1 : c + 1);`
- `if (!map.containsKey(w)) map.put(w, 1); else map.put(w, map.get(w) + 1);`
- `map.merge(w, 1, Integer::sum);`
- `map.put(w, map.getOrDefault(w, 0) + 1);`
@answer 3
@explain Baaki teeno mein read aur write alag calls hain, beech mein doosra thread ghus sakta hai. `merge` poora read-modify-write ek atomic step mein karta hai.
:::

::: quiz
@q Ek thread CHM ke `keySet()` pe loop chala raha hai aur doosra thread usi waqt entries add/remove kar raha hai. Kya hoga?
@options
- `ConcurrentModificationException`
- Loop tab tak block hoga jab tak writer khatam na ho
- Koi exception nahi; naye/hataye gaye elements loop ko dikh bhi sakte hain aur nahi bhi
- Loop hamesha bilkul latest state dikhayega
@answer 3
@explain CHM ke iterators weakly consistent hain: CME nahi, construction ke waqt wale elements ek baar milte hain, baad ke changes ki koi guarantee nahi. Isi chapter ke demo mein hata hua `b` bhi loop mein dikha.
:::

::: quiz
@q `CopyOnWriteArrayList` pe for-each loop ke andar `list.add(x)` kiya. Kya hoga?
@options
- `ConcurrentModificationException`
- `UnsupportedOperationException`
- Loop chalta rahega aur naya element is loop mein nahi dikhega
- Infinite loop, kyunki har iteration ek element jodta hai
@answer 3
@explain COW iterator banne ke pal ke array ka snapshot hai. `add` nayi copy banata hai; chalta loop purana array dekhta hai. Iterator ka apna `it.remove()` `UnsupportedOperationException` deta hai, `list.add` nahi.
:::

::: quiz
@q `new SynchronousQueue<String>().offer("x")` call kiya, koi consumer wait nahi kar raha. Result?
@options
- `true`, element queue mein rakh diya gaya
- `false`, kyunki koi taker wait nahi kar raha aur queue ki capacity zero hai
- Call block ho jaayegi
- `IllegalStateException: Queue full`
@answer 2
@explain SynchronousQueue direct handoff hai, buffer nahi. `offer` tabhi true jab koi `take`/`poll(timeout)` pe pehle se wait kar raha ho. `put` hota toh block karta.
:::

::: quiz
@q `ThreadPoolExecutor(2, 4, 60, SECONDS, new ArrayBlockingQueue<>(10))`. 2 slow tasks chal rahe hain; 3rd task submit hua. Kya hoga?
@options
- 3rd thread banega, kyunki max 4 hai
- Task queue mein jaayega; extra threads tabhi banenge jab queue full ho
- Task reject hoga
- Caller thread task chalayega
@answer 2
@explain TPE ka order: pehle core threads, phir queue, queue full ho tab max tak extra threads, phir reject. Isiliye unbounded queue ke saath `maximumPoolSize` kabhi kaam nahi aata.
:::

::: quiz
@q 4 consumer threads ek `BlockingQueue` se `take()` karte hain aur poison pill pe exit karte hain. Saare producers khatam hone ke baad kitne pills daalne chahiye?
@options
- 1, kyunki pill sabko dikhega
- 2
- 4, ek har consumer ke liye
- Pill ki zaroorat nahi, `take()` khud null dega
@answer 3
@explain Har pill ek hi consumer `take` karta hai aur exit karta hai. 4 consumers = 4 pills. Kam pills = baaki consumers hamesha `take()` mein `WAITING`. `take()` kabhi null nahi deta.
:::

::: quiz
@q `new LinkedBlockingQueue<>()` (bina capacity) ki capacity kya hai, aur `Executors.newFixedThreadPool(n)` kaunsi queue use karta hai?
@options
- 16; `ArrayBlockingQueue`
- `Integer.MAX_VALUE`; unbounded `LinkedBlockingQueue`
- 0; `SynchronousQueue`
- n; `LinkedBlockingQueue(n)`
@answer 2
@explain Default capacity `Integer.MAX_VALUE`, yaani practically unbounded. Fixed (aur single-thread) pool yahi unbounded queue lagata hai, isliye overload pe kabhi reject nahi karta aur memory badhti rehti hai. Cached pool `SynchronousQueue` use karta hai.
:::
