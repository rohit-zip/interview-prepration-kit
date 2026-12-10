# ForkJoinPool & parallel streams

[Chapter 6](#/topic/mt-06) ka `ThreadPoolExecutor` un kaamon ke liye bana hai jo ek doosre se independent hain: har HTTP request, har email, har report ek alag task. Par kuch kaam aise hote hain jo khud chhote tukdon mein toot sakte hain: 5 crore numbers ka sum, 2 crore elements ka sort, ek badi image ka processing. Aise CPU-bound kaam ke liye Java ka alag engine hai: **ForkJoinPool**. `parallelStream()`, `Arrays.parallelSort()` aur `CompletableFuture` ke default async methods sab isi pe chalte hain. Is chapter mein: divide-and-conquer ko parallel kaise karte hain, work stealing andar se kaise kaam karta hai, `RecursiveTask`/`RecursiveAction` likhna aur threshold chunna, common pool aur uske khatre, parallel streams kab fayda dete hain aur kab chupchaap galat answer dete hain, aur last mein 7 interview traps.

## Divide and conquer: ek kaam, kai cores

[Recursion](#/topic/dsa-08) aur [merge sort](#/topic/dsa-11) mein tumne ye pattern dekha hai: problem ko do aadhe mein todo, dono aadhe solve karo, results jodo. Merge sort ke dono halves ek doosre ka data chhoote bhi nahi. Matlab dono ek saath, do alag cores pe chal sakte hain. Sequential recursion mein right half tab tak wait karta hai jab tak left half khatam na ho; parallel version mein right half kisi aur core ko de do.

```mermaid
flowchart TD
    A["sum [0,16)"] -->|fork| B["sum [0,8)"]
    A -->|compute| C["sum [8,16)"]
    B -->|fork| D["[0,4)"]
    B -->|compute| E["[4,8)"]
    C -->|fork| F["[8,12)"]
    C -->|compute| G["[12,16)"]
```

Har level pe tasks double hote hain. Ek size (threshold) ke neeche aur todna mehenga padta hai, toh wahan normal loop chala do. Phir results neeche se upar jodte jao.

### Normal thread pool se kyun nahi?

Seedha idea: har split pe `executor.submit()` karo aur `future.get()` se results jodo. Problem: parent task apne children ka intezaar karte hue ek pool thread pakad ke baitha rehta hai. Recursion mein waiting parents pool size se zyada ho gaye, toh saare threads `get()` pe atke hain, aur jin subtasks ka woh wait kar rahe hain woh queue mein pade hain, kyunki unhe chalane ke liye koi thread free nahi. Ye **thread starvation deadlock** hai:

```java
import java.util.concurrent.*;

public class RecursiveSubmitDeadlock {
    static final ExecutorService POOL = Executors.newFixedThreadPool(4);

    // Divide and conquer on a normal thread pool: each task submits its halves and BLOCKS on them
    static long sum(int lo, int hi) throws Exception {
        if (hi - lo <= 1_000) {
            long s = 0;
            for (int i = lo; i < hi; i++) s += i;
            return s;
        }
        int mid = (lo + hi) >>> 1;
        Future<Long> left = POOL.submit(() -> sum(lo, mid));
        Future<Long> right = POOL.submit(() -> sum(mid, hi));
        return left.get() + right.get();              // a pool thread sits here doing nothing
    }

    public static void main(String[] args) throws Exception {
        Future<Long> result = POOL.submit(() -> sum(0, 1_000_000));
        try {
            System.out.println("sum = " + result.get(2, TimeUnit.SECONDS));
        } catch (TimeoutException e) {
            System.out.println("stuck after 2 s: all 4 pool threads are waiting for subtasks that sit in the queue");
        }
        POOL.shutdownNow();                           // interrupts the waiting threads so the JVM can exit
    }
}
```

Output (har run mein same):

```text
stuck after 2 s: all 4 pool threads are waiting for subtasks that sit in the queue
```

ForkJoinPool do cheezein alag karta hai. Pehli: `join()` karne wala thread khaali nahi baithta. Jis task ka intezaar hai, woh abhi bhi uski apni queue mein pada hai toh khud chala leta hai, warna doosre pending tasks chala ke "help" karta hai, aur zaroorat pade toh pool spare thread bhi la sakta hai. Doosri: har thread ki apni queue hai, ek shared queue pe sab ladte nahi. Isliye yahi recursion `RecursiveTask` ke saath 4-thread `ForkJoinPool` pe aaram se poora hota hai (maine chala ke dekha: `499999500000`).

## ForkJoinPool andar se: deques aur work stealing

### Har worker ki apni deque

ForkJoinPool mein **parallelism** jitne worker threads hote hain (`new ForkJoinPool()` ka default `availableProcessors()`), aur har worker ke paas apni ek **deque** (double-ended queue) hoti hai. Rules:

- Worker `fork()` karta hai toh naya task **apni** deque ki **tail** pe push hota hai (JDK ke code mein is end ka naam `top` hai).
- Worker apna agla kaam bhi **tail se pop** karta hai: **LIFO**, sabse naya task pehle.
- Jis worker ki deque khaali hai, woh kisi random doosre worker ki deque ke **head** (`base`) se task **chura** leta hai: **FIFO**, sabse purana task pehle. Isi ko **work stealing** kehte hain.
- Bahar ke threads (jaise `main`) jo tasks `submit`/`invoke` karte hain, woh alag submission queues mein jaate hain; workers wahan se bhi uthate hain.

Picture: Worker-1 ko `sum [0,16)` mila. Usne `[0,8)` fork kiya aur khud `[8,16)` pe laga, phir `[8,12)` fork karke `[12,16)` pe, phir `[12,14)` fork karke `[14,16)` pe, phir `[14,15)` fork karke `[15,16)` khud chala raha hai. Ab uski deque aisi dikhti hai:

```text
                       Worker-1 ki deque

   head / base                                      tail / top
   (sabse purana, sabse bada)                       (sabse naya, sabse chhota)
  +-----------+-----------+-------------+-------------+
  |   [0,8)   |  [8,12)   |   [12,14)   |   [14,15)   |  <-- Worker-1 yahin push (fork) aur pop karta hai: LIFO
  +-----------+-----------+-------------+-------------+
        ^
        |  Worker-2 (khaali baitha tha) yahan se steal karta hai: FIFO
        |  Use [0,8) mila: poore kaam ka aadha, ek hi steal mein.
        |  Ab Worker-2 [0,8) ko apni deque mein aage todega.
```

### LIFO apne liye, FIFO chori ke liye: kyun?

- **Cache locality**: worker ne abhi-abhi jo task fork kiya, uska data (array ka woh hissa) abhi CPU cache mein garam hai. Use turant uthana sasta hai.
- **Bada tukda chori**: head pe sabse purane tasks hain, jo recursion tree ke root ke paas bane the, yaani sabse bade. Ek steal mein thief ko bada kaam milta hai, jise woh apni deque mein aage todta hai. Kam steals, kam coordination.
- **Kam takraav**: owner tail pe kaam karta hai, thief head pe. Owner ke push/pop pe lock nahi lagta; dono ek hi task ke liye tabhi ladte hain jab deque lagbhag khaali ho, aur tab ek CAS decide karta hai ki kaun jeeta.
- **Kam memory**: LIFO matlab depth-first. Ek worker ki deque mein ek waqt pe lagbhag recursion depth jitne tasks rehte hain (upar 4), poora tree nahi.

`ThreadPoolExecutor` mein saare threads ek shared queue se kaam lete hain. ForkJoinPool mein har thread pehle apni deque dekhta hai, phir random doosre workers se churata hai. Jab zyada-tar tasks khud subtasks banate hain, ye model bahut achha scale karta hai.

::: note
Constructor mein `asyncMode = true` do toh worker apni deque bhi FIFO chalata hai. Ye un event-style tasks ke liye hai jinhe koi `join()` nahi karta. JDK ka virtual thread scheduler bhi ek alag `ForkJoinPool` hai jo isi FIFO mode mein chalta hai ([chapter 13](#/topic/mt-13)); woh common pool nahi hai.
:::

Javadoc ke hisaab se ForkJoinPool ke saare worker threads **daemon** hote hain. `pool.getStealCount()` batata hai ki kitne tasks chori hue; demo mein dikhega.

## `RecursiveTask`, `RecursiveAction` aur fork/compute/join

### Kaunsi class extend karein

| Class | `compute()` kya return karta hai | Kab |
|---|---|---|
| `RecursiveTask<V>` | `V` | Result chahiye: sum, max, count, merged list |
| `RecursiveAction` | `void` | In-place kaam: array sort karna, har element update karna |
| `CountedCompleter<T>` | (advanced) | Completion pe aage ke actions trigger karna; JDK ke parallel streams andar se isi pe bane hain |

`ForkJoinTask` khud extend nahi karte; inme se ek lo aur `compute()` likho. Har `compute()` ka shape same hai:

```text
compute():
    agar range threshold se chhoti hai  -> seedha sequential loop, result return
    warna                               -> do subtasks banao
                                           ek ko fork(), doosre ko khud compute()
                                           fork wale ka join(), dono results jodo
```

### "Fork one, compute the other"

Do halves chalane ke paanch variants, aur unka matlab:

| Code | Kya hota hai |
|---|---|
| `left.fork(); r = right.compute(); l = left.join();` | Sahi. `left` chori ke liye available hai, current thread `right` pe kaam karta hai, phir `left` ka result leta hai (kisi ne nahi churaya toh khud chala leta hai). |
| `invokeAll(left, right);` | Same idea, library ki taraf se: JDK 25 mein ye `right` ko fork karta hai aur `left` ko current thread pe chalata hai. |
| `left.fork(); right.fork(); r = right.join(); l = left.join();` | Chalega, par current thread ka kaam sirf intezaar aur ek extra push/pop. Dono fork karo toh javadoc ka rule: joins **innermost-first** (jo baad mein fork hua, use pehle join). |
| `left.fork(); l = left.join(); r = right.compute();` | Galat: fork ke turant baad join, parallelism lagbhag khatam (Trap 4). |
| `left.compute(); r = right.compute();` | Seedha sequential recursion, koi parallelism nahi. |

Ek hi task object ko do baar `fork()` mat karo; javadoc ise usage error kehta hai (jab tak task complete hoke reinitialize na ho).

### Pool mein kaam kaise daalein

| | Bahar se (non-FJ thread, jaise `main`) | Task ke andar se |
|---|---|---|
| Async chalao | `pool.execute(task)` | `task.fork()` |
| Chalao aur result ka wait karo | `pool.invoke(task)` | `task.invoke()`, `invokeAll(...)` |
| `Future` lo | `pool.submit(task)` | `task.fork()` (`ForkJoinTask` khud ek `Future` hai) |

`task.fork()` us pool mein jaata hai jisme current task chal raha hai; current thread kisi pool ka worker nahi hai toh common pool mein. (Java 25 se `ForkJoinPool` `ScheduledExecutorService` bhi implement karta hai, `schedule(...)` aur `submitWithTimeout(...)` ke saath; roz ke code mein iski zaroorat kam padegi.)

### Exceptions

`compute()` checked exception throw nahi kar sakta; javadoc kehta hai ki ye jaan-bujh ke hai, taaki tasks ke andar blocking I/O na ho. Unchecked exception `join()`/`invoke()` pe caller ko rethrow hoti hai. Ek detail jo logs padhte waqt kaam aati hai: agar exception kisi doosre thread mein hui thi, toh JDK usi type ka **naya** exception object banata hai (taaki caller ka stack trace bhi dikhe) aur original ko `getCause()` mein rakhta hai. Isliye outer exception ka message kabhi-kabhi khaali hota hai; asli message cause mein milega. Parallel streams wale section mein iska real output hai.

### Threshold kaise chunein

Threshold woh size hai jiske neeche todna band. Do khatre hain:

- **Bahut chhota**: lakhon tiny tasks. Har task ka object, deque mein push/pop, steals ke CAS: ye overhead asli kaam se zyada ho jaata hai.
- **Bahut bada**: gine-chune tasks. Kaam uneven hua (kuch tukde mehenge), toh baaki cores khaali baithe rahenge, kyunki load balance ke liye spare tukde hi nahi.

Rules of thumb:

1. `ForkJoinTask` javadoc: ek task roughly **100 se 10,000 basic steps** kare.
2. Leaf tasks lagbhag **4 × parallelism** hon. JDK ke parallel streams yahi target karte hain (har processor pe ~4 leaf tasks, taaki uneven kaam mein doosre madad kar sakein), aur object arrays ka `Arrays.parallelSort` granularity `n / (4 × parallelism)` rakhta hai, minimum 8192.
3. Phir bhi naap ke dekho.

Neeche wale `ParallelSum` ka `THRESHOLD` badal ke maine 5 crore ints pe chalaya (warm-up ke baad, M3 Pro, parallelism 10; sequential loop ~25–35 ms):

| `THRESHOLD` | Leaf tasks | Fork/join time |
|---|---|---|
| 100 | ~5.2 lakh | 8–29 ms |
| 1,000 | ~65 hazaar | 3–4 ms |
| 10,000 | 8,192 | ~3 ms |
| 1,00,000 | 512 | 4–5 ms |
| 1 crore | 8 | 4–9 ms |
| 5 crore (koi split nahi) | 1 | 29–63 ms, sequential jaisa |

Sweet spot kaafi chauda hai; bas extremes se bacho. 8 tasks yahan isliye chal gaye kyunki har element ka kaam barabar tha. Uneven kaam mein itne kam tasks pe kuch cores khaali baithte.

## Demo: parallel sum aur parallel merge sort

### Parallel sum (`RecursiveTask`)

```java
import java.util.*;
import java.util.concurrent.*;

public class ParallelSum {
    static final int THRESHOLD = 10_000;                  // below this, just loop

    static class SumTask extends RecursiveTask<Long> {
        private final int[] arr;
        private final int lo, hi;                          // half-open range [lo, hi)

        SumTask(int[] arr, int lo, int hi) {
            this.arr = arr;
            this.lo = lo;
            this.hi = hi;
        }

        @Override
        protected Long compute() {
            if (hi - lo <= THRESHOLD) {                    // base case: small enough, do it sequentially
                long sum = 0;
                for (int i = lo; i < hi; i++) sum += arr[i];
                return sum;
            }
            int mid = (lo + hi) >>> 1;
            SumTask left = new SumTask(arr, lo, mid);
            SumTask right = new SumTask(arr, mid, hi);
            left.fork();                                   // push left onto this worker's deque (someone may steal it)
            long rightSum = right.compute();               // do the right half ourselves, right now
            long leftSum = left.join();                    // then wait for (or run) the left half
            return leftSum + rightSum;
        }
    }

    static long sequentialSum(int[] arr) {
        long sum = 0;
        for (int v : arr) sum += v;
        return sum;
    }

    public static void main(String[] args) {
        int[] arr = new int[50_000_000];
        Random rnd = new Random(42);
        for (int i = 0; i < arr.length; i++) arr[i] = rnd.nextInt(100);

        ForkJoinPool pool = ForkJoinPool.commonPool();
        for (int round = 1; round <= 5; round++) {         // the first rounds include JIT warm-up
            long t0 = System.nanoTime();
            long seq = sequentialSum(arr);
            long t1 = System.nanoTime();
            long par = pool.invoke(new SumTask(arr, 0, arr.length));
            long t2 = System.nanoTime();
            System.out.printf("round %d: sequential %d in %d ms | fork/join %d in %d ms%n",
                    round, seq, (t1 - t0) / 1_000_000, par, (t2 - t1) / 1_000_000);
        }
        System.out.println("parallelism = " + pool.getParallelism() + ", steals so far = " + pool.getStealCount());
    }
}
```

Sample output (M3 Pro, 11 cores, JDK 25; timings har machine aur har run pe alag):

```text
round 1: sequential 2475265270 in 31 ms | fork/join 2475265270 in 47 ms
round 2: sequential 2475265270 in 28 ms | fork/join 2475265270 in 6 ms
round 3: sequential 2475265270 in 30 ms | fork/join 2475265270 in 7 ms
round 4: sequential 2475265270 in 30 ms | fork/join 2475265270 in 6 ms
round 5: sequential 2475265270 in 28 ms | fork/join 2475265270 in 6 ms
parallelism = 10, steals so far = 227
```

Teen baatein. (1) Round 1 mein fork/join sequential se **slow** tha: worker threads ban rahe the aur JIT abhi code compile kar raha tha. Ek-baar ke chhote kaam mein parallel ka setup cost wasool nahi hota. (2) Warm-up ke baad ~4–5x speedup, 10 workers ke bawajood 10x nahi: plain sum memory-bound hai, cores RAM se data aane ka wait karte hain. (3) Steal count har run mein alag tha (mere teen runs mein 168, 227, 330): kaun kya churayega, ye timing pe depend karta hai.

### Parallel merge sort (`RecursiveAction`)

Sort in-place hota hai, koi result return nahi karna, toh `RecursiveAction`. Yahan `invokeAll` wala idiom:

```java
import java.util.*;
import java.util.concurrent.*;

public class ParallelMergeSort {
    static final int THRESHOLD = 1 << 13;                 // 8192 elements: below this, sort sequentially

    // ---------- plain sequential merge sort on [lo, hi) ----------
    static void mergeSort(int[] a, int[] tmp, int lo, int hi) {
        if (hi - lo <= 32) {                              // tiny range: insertion sort is faster
            for (int i = lo + 1; i < hi; i++) {
                int x = a[i], j = i - 1;
                while (j >= lo && a[j] > x) { a[j + 1] = a[j]; j--; }
                a[j + 1] = x;
            }
            return;
        }
        int mid = (lo + hi) >>> 1;
        mergeSort(a, tmp, lo, mid);
        mergeSort(a, tmp, mid, hi);
        merge(a, tmp, lo, mid, hi);
    }

    static void merge(int[] a, int[] tmp, int lo, int mid, int hi) {
        System.arraycopy(a, lo, tmp, lo, hi - lo);       // each task only touches its own [lo, hi) slice
        int i = lo, j = mid, k = lo;
        while (i < mid && j < hi) a[k++] = tmp[i] <= tmp[j] ? tmp[i++] : tmp[j++];
        while (i < mid) a[k++] = tmp[i++];
        while (j < hi) a[k++] = tmp[j++];
    }

    // ---------- fork/join version: same algorithm, halves sorted in parallel ----------
    static class SortTask extends RecursiveAction {       // RecursiveAction: no result, it sorts in place
        private final int[] a, tmp;
        private final int lo, hi;

        SortTask(int[] a, int[] tmp, int lo, int hi) {
            this.a = a; this.tmp = tmp; this.lo = lo; this.hi = hi;
        }

        @Override
        protected void compute() {
            if (hi - lo <= THRESHOLD) {
                mergeSort(a, tmp, lo, hi);
                return;
            }
            int mid = (lo + hi) >>> 1;
            invokeAll(new SortTask(a, tmp, lo, mid),      // forks one, runs the other, joins both
                      new SortTask(a, tmp, mid, hi));
            merge(a, tmp, lo, mid, hi);                   // both halves are done here
        }
    }

    public static void main(String[] args) {
        int n = 20_000_000;
        int[] original = new Random(7).ints(n).toArray();
        int[] expected = original.clone();
        Arrays.sort(expected);

        for (int round = 1; round <= 3; round++) {
            int[] a = original.clone();
            long t0 = System.nanoTime();
            mergeSort(a, new int[n], 0, n);
            long seqMs = (System.nanoTime() - t0) / 1_000_000;
            boolean seqOk = Arrays.equals(a, expected);

            int[] b = original.clone();
            t0 = System.nanoTime();
            ForkJoinPool.commonPool().invoke(new SortTask(b, new int[n], 0, n));
            long fjMs = (System.nanoTime() - t0) / 1_000_000;
            boolean fjOk = Arrays.equals(b, expected);

            int[] c = original.clone();
            t0 = System.nanoTime();
            Arrays.parallelSort(c);                       // JDK's own fork/join sort
            long psMs = (System.nanoTime() - t0) / 1_000_000;

            System.out.printf("round %d: sequential %d ms (%s) | fork/join %d ms (%s) | Arrays.parallelSort %d ms%n",
                    round, seqMs, seqOk ? "ok" : "WRONG", fjMs, fjOk ? "ok" : "WRONG", psMs);
        }
    }
}
```

Sample output (same machine):

```text
round 1: sequential 1771 ms (ok) | fork/join 349 ms (ok) | Arrays.parallelSort 207 ms
round 2: sequential 1682 ms (ok) | fork/join 367 ms (ok) | Arrays.parallelSort 156 ms
round 3: sequential 1759 ms (ok) | fork/join 392 ms (ok) | Arrays.parallelSort 193 ms
```

Lagbhag 5x. Yahan har element pe kaam zyada hai (comparisons, copying), isliye fayda saaf hai. Tasks ek doosre ki range nahi chhoote, toh koi lock nahi chahiye; aur `join` (yahan `invokeAll` ke andar) ek happens-before edge deta hai, isliye parent ko children ke writes dikhte hain ([chapter 3](#/topic/mt-03)). Hamara version `Arrays.parallelSort` se slow kyun hai? Sabse upar wala merge (2 crore elements) ek hi thread pe chalta hai, uske neeche ke do merges sirf do threads pe, aur aise hi; ye sequential hissa speedup ki limit tay karta hai (Amdahl's law). JDK ka sort leaf pe tez dual-pivot quicksort chalata hai aur merging bhi parallel karta hai. Production mein `Arrays.parallelSort` lo; ye code pattern samajhne ke liye hai.

## Common pool: poori JVM ka ek shared pool

`ForkJoinPool.commonPool()` ek static pool hai jo JVM mein sab share karte hain:

- **Parallel streams** (`parallelStream()`, `.parallel()`).
- **`CompletableFuture`** ke `supplyAsync`, `runAsync`, `thenApplyAsync` jaise async methods, jab tum executor nahi dete ([chapter 8](#/topic/mt-08)).
- `Arrays.parallelSort`, aur koi bhi `ForkJoinTask` jo pool ke bahar se `fork()`/`invoke()` hua.

Default **parallelism = `availableProcessors() - 1`** (minimum 1). Minus one kyun? Kyunki jo thread parallel kaam shuru karta hai (`main`, ya Tomcat ka request thread), woh bhi kaam mein haath bantata hai. 10 workers + caller = 11 cores. Dekho:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class CommonPoolInfo {
    public static void main(String[] args) throws Exception {
        ForkJoinPool common = ForkJoinPool.commonPool();
        System.out.println("availableProcessors     = " + Runtime.getRuntime().availableProcessors());
        System.out.println("commonPool parallelism  = " + common.getParallelism());

        // Which threads actually run a parallel stream? Record the thread name for every element.
        Map<String, Long> perThread = IntStream.range(0, 2_000)
                .parallel()
                .mapToObj(i -> {
                    busyWork();                                   // some CPU work per element
                    return Thread.currentThread().getName();
                })
                .collect(Collectors.groupingBy(name -> name, TreeMap::new, Collectors.counting()));
        System.out.println("threads used by the parallel stream = " + perThread.size());
        perThread.forEach((name, count) -> System.out.println("  " + name + " -> " + count + " elements"));

        // CompletableFuture async methods without an executor use the same pool
        String cfThread = CompletableFuture.supplyAsync(() -> Thread.currentThread().getName()).join();
        boolean daemon = CompletableFuture.supplyAsync(() -> Thread.currentThread().isDaemon()).join();
        System.out.println("supplyAsync ran on " + cfThread + ", daemon = " + daemon);
    }

    static void busyWork() {
        double x = 0;
        for (int i = 0; i < 20_000; i++) x += Math.sqrt(i);
        if (x < 0) System.out.println(x);                        // keeps the JIT from removing the loop
    }
}
```

Sample output (11-core M3 Pro; counts aur worker numbers har run mein alag):

```text
availableProcessors     = 11
commonPool parallelism  = 10
threads used by the parallel stream = 11
  ForkJoinPool.commonPool-worker-1 -> 187 elements
  ForkJoinPool.commonPool-worker-10 -> 63 elements
  ForkJoinPool.commonPool-worker-2 -> 188 elements
  ForkJoinPool.commonPool-worker-3 -> 250 elements
  ForkJoinPool.commonPool-worker-4 -> 282 elements
  ForkJoinPool.commonPool-worker-5 -> 250 elements
  ForkJoinPool.commonPool-worker-6 -> 187 elements
  ForkJoinPool.commonPool-worker-7 -> 187 elements
  ForkJoinPool.commonPool-worker-8 -> 94 elements
  ForkJoinPool.commonPool-worker-9 -> 125 elements
  main -> 187 elements
supplyAsync ran on ForkJoinPool.commonPool-worker-3, daemon = true
```

`main` ne bhi 187 elements process kiye. Yahi program `-Djava.util.concurrent.ForkJoinPool.common.parallelism=3` ke saath chalaya toh 3 workers + `main` dikhe.

Common pool ke baare mein yaad rakhne layak:

- Threads **daemon** hain: `main` khatam toh JVM khatam, aur async kaam adhoora reh jaata hai ([chapter 1](#/topic/mt-01) ka trap).
- `commonPool().shutdown()` ka koi asar nahi; ye pool band nahi hota, bas `System.exit` pe khatam hota hai.
- Size badalne ke do tareeke: system property `java.util.concurrent.ForkJoinPool.common.parallelism` (javadoc ise "discouraged" kehta hai), ya Java 19+ ka `ForkJoinPool.commonPool().setParallelism(n)`.
- Container mein `availableProcessors()` CPU limit ke hisaab se aata hai. 2-CPU pod pe parallelism `max(1, 2 - 1) = 1`: tumhara "parallel" stream bas 1 worker + caller pe chalega.
- **Sab share karte hain**: tumhara parallel stream, kisi library ka `supplyAsync`, doosri request ka `parallelSort`, sab inhi gine-chune threads pe. Ek ne pool jam kiya, toh sab atke.

## Blocking ForkJoin tasks ke andar: kyun bura hai

ForkJoinPool CPU-bound, non-blocking kaam ke liye bana hai: parallelism jitne threads, aur har thread hamesha kaam pe. Javadoc saaf kehta hai ki pool `join()` mein atke tasks ke liye toh threads adjust karta hai, par **blocked I/O ya unmanaged synchronization pe aisi koi guarantee nahi**. Worker `Thread.sleep`, JDBC call ya HTTP call mein atka hai, toh pool ke liye woh thread busy hai, aur naya thread nahi aata.

Ab socho ek report parallel stream mein REST calls kar rahi hai, aur usi waqt app mein kahin ek chhota sa `supplyAsync` chalta hai:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class CommonPoolStarvation {
    static String callRemoteService(int id) {
        try {
            Thread.sleep(500);                                   // pretend this is a 500 ms HTTP/JDBC call
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return "result-" + id;
    }

    public static void main(String[] args) throws Exception {
        long start = System.nanoTime();

        // Some "report" code does blocking I/O inside a parallel stream (the bug)
        Thread report = new Thread(() -> {
            List<String> results = IntStream.range(0, 60).parallel()
                    .mapToObj(CommonPoolStarvation::callRemoteService)
                    .toList();
            System.out.printf("report: %d calls done after %d ms%n", results.size(), ms(start));
        }, "report");
        report.start();

        Thread.sleep(100);                                       // the report is now hogging the common pool

        // Totally unrelated, tiny async task elsewhere in the app
        long submitted = System.nanoTime();
        String pong = CompletableFuture.supplyAsync(() -> "pong").join();
        System.out.printf("health check: '%s' took %d ms (the work itself takes ~0 ms)%n", pong, ms(submitted));

        report.join();
    }

    static long ms(long fromNanos) {
        return (System.nanoTime() - fromNanos) / 1_000_000;
    }
}
```

Sample output (11-core machine; chaar mein se teen runs mein ~2420 ms, ek mein 1927 ms):

```text
health check: 'pong' took 2419 ms (the work itself takes ~0 ms)
report: 60 calls done after 3039 ms
```

Health check ka kaam 0 ms ka tha, par use 2.4 second lage, kyunki common pool ke saare 10 workers (aur `report` thread) `sleep` mein the. 60 calls ÷ 11 threads ≈ 6 rounds × 500 ms ≈ 3 s. Production mein ye "kabhi-kabhi sab kuch slow ho jaata hai" wala bug hai, aur thread dump mein saare `ForkJoinPool.commonPool-worker-*` kisi socket read mein atke dikhte hain.

`ForkJoinPool.ManagedBlocker` ek line mein: `ForkJoinPool.managedBlock(blocker)` se tum pool ko pehle bata dete ho ki "ye thread block hone wala hai", taaki pool zaroorat pe ek spare thread chala de; application code mein ise shayad hi likhna pade.

Asli fix: I/O ke liye ForkJoinPool use hi mat karo. Blocking calls ek dedicated executor pe `CompletableFuture.supplyAsync(task, ioExecutor)` se ([chapter 8](#/topic/mt-08)) ya virtual threads pe (`Executors.newVirtualThreadPerTaskExecutor()`, [chapter 13](#/topic/mt-13)) chalao. Common pool ko CPU ke kaam ke liye chhod do.

## Parallel streams

Stream API ki basics [Java track](#/topic/java-12) mein hain. Yahan sirf parallel wala hissa: `list.parallelStream()` ya `stream.parallel()` likhte hi pipeline ForkJoin tasks ban ke common pool pe chalti hai. Code same dikhta hai, par execution model alag hai, aur galtiyan bhi alag.

### Kaise split hote hain: `Spliterator`

Har stream source ka ek **`Spliterator`** hota hai: ek iterator jo `trySplit()` se apna ek hissa naye spliterator ko de sakta hai. Parallel stream source ko recursively tab tak todta hai jab tak tukde lagbhag `size / (4 × parallelism)` ke na ho jaayein. Har leaf pe poori pipeline (`filter`, `map`, ...) sequentially chalti hai, phir partial results (sum, list, map) combine hote hain. Ye wahi fork/join hai, bas JDK ne tumhare liye likha hai.

Splitting kitni sasti hai, ye source pe depend karta hai:

| Source | Split kaise hota hai | Parallel ke liye |
|---|---|---|
| Array, `ArrayList`, `IntStream.range` | Size pata hai, index se exact beech se, O(1) | Badhiya |
| `HashMap`, `ConcurrentHashMap` (aur unke key/value views) | Bucket array ki ranges | Achha (buckets uneven ho sakte hain) |
| `LinkedList` | Node-by-node chal ke batches (1024, phir 2048, 3072...) array mein copy | Kharab |
| `Stream.iterate`, `BufferedReader.lines()`, `BlockingQueue` | Size unknown, ek-ek karke padhna padta hai, phir batches | Kharab |

`Stream.iterate` mein har element pichhle pe depend karta hai, toh split karne ke liye bhi elements ek-ek karke banane padte hain. JDK `LinkedList` aur `iterate` dono ke liye ek hi trick lagata hai: pehle 1024 elements walk karke array mein copy, phir 2048, phir 3072. Woh arrays aage achhe se split hote hain, par walk aur copy khud sequential hai. Naap ke dekho:

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class SourceSplitting {
    static final int N = 5_000_000;
    static final int WORK = 1;                                      // CPU work per element: try 20 too

    public static void main(String[] args) {
        List<Integer> arrayList = new ArrayList<>(IntStream.range(0, N).boxed().toList());
        List<Integer> linkedList = new LinkedList<>(arrayList);

        for (int round = 1; round <= 5; round++) {                  // last rounds = after JIT warm-up
            System.out.println("round " + round);
            time("IntStream.range", p -> (p ? IntStream.range(0, N).parallel() : IntStream.range(0, N))
                    .mapToLong(SourceSplitting::work).sum());
            time("ArrayList", p -> (p ? arrayList.parallelStream() : arrayList.stream())
                    .mapToLong(SourceSplitting::work).sum());
            time("LinkedList", p -> (p ? linkedList.parallelStream() : linkedList.stream())
                    .mapToLong(SourceSplitting::work).sum());
            time("Stream.iterate+limit", p -> {
                Stream<Integer> s = Stream.iterate(0, i -> i + 1).limit(N);
                return (p ? s.parallel() : s).mapToLong(SourceSplitting::work).sum();
            });
        }
    }

    static long work(int x) {                                       // a little CPU work per element
        long h = x;
        for (int i = 0; i < WORK; i++) h = h * 31 + (h >>> 7);
        return h & 1;
    }

    static void time(String name, Function<Boolean, Long> run) {
        long t0 = System.nanoTime();
        long a = run.apply(false);
        long t1 = System.nanoTime();
        long b = run.apply(true);
        long t2 = System.nanoTime();
        System.out.printf("  %-22s sequential %4d ms | parallel %4d ms %s%n", name,
                (t1 - t0) / 1_000_000, (t2 - t1) / 1_000_000, a == b ? "" : "MISMATCH");
    }
}
```

Sample output, sirf round 5 (warm-up ke baad). `WORK = 1`, yaani har element pe bahut halka kaam:

```text
round 5
  IntStream.range        sequential    1 ms | parallel    0 ms
  ArrayList              sequential   11 ms | parallel    2 ms
  LinkedList             sequential   11 ms | parallel    8 ms
  Stream.iterate+limit   sequential   48 ms | parallel   43 ms
```

`WORK = 20`:

```text
round 5
  IntStream.range        sequential   36 ms | parallel    5 ms
  ArrayList              sequential   40 ms | parallel    6 ms
  LinkedList             sequential   40 ms | parallel   10 ms
  Stream.iterate+limit   sequential   80 ms | parallel   32 ms
```

Isse kya seekha: (1) Halke kaam pe `LinkedList` aur `iterate` ke saath parallel lagbhag bekaar hai; ek aur run mein `LinkedList` 11 → 13 ms aur `iterate` 46 → 52 ms gaya, yaani parallel ulta slow. (2) Per-element kaam badhaya toh sab sources ko fayda hua, par `ArrayList`/range ko sabse zyada. (3) Same logic pe `IntStream.range` (1 ms) vs `ArrayList<Integer>` (11 ms): ye farak **boxing** aur pointer chasing ka hai. Primitive streams (`IntStream`, `LongStream`, `mapToInt`) parallel mein aur bhi zyada matter karte hain.

### Kab fayda, kab nuksaan

Parallel stream tab jeetta hai jab ye saari shartein ek saath sach hon:

- Data **bada** hai aur per-element kaam **CPU-heavy** hai (NQ model neeche).
- Source **achhe se split** hota hai (array, `ArrayList`, range).
- Operations **stateless** aur **non-interfering** hain: lambda bahar ka koi mutable state nahi chhoota, source ko modify nahi karta.
- Combine karna sasta aur **associative** hai: `sum`, `max`, `count`, `toList`.

Aur yahan nuksaan karta hai:

| Situation | Kyun |
|---|---|
| Chhota data, halka kaam | Split + tasks + combine ka overhead kaam se zyada |
| I/O (HTTP, DB, file) | Common pool ke threads block; JVM ka baaki async kaam bhi atakta hai |
| Shared mutable state (`ArrayList.add`, `HashMap.put`, `total += x`) | Data race: galat result ya exception |
| Order wale operations: `forEachOrdered`, ordered stream pe `limit`, `skip`, `findFirst` | Encounter order bachane ke liye buffering aur coordination; parallelism ka fayda kha jaata hai |
| Boxing (`Stream<Integer>`) | Har element ek object; memory aur cache misses |
| Stateful ya heavy combine: `sorted`, `distinct`, `groupingBy` | Har leaf ke results merge karna (jaise maps ka merge) mehenga |
| Web server ka request path | Cores pehle se doosri requests serve kar rahe hain; throughput nahi badhta, aur saari requests ek hi common pool pe ladti hain |

Order matter nahi karta toh `.unordered()` likh ke `limit`/`distinct` ko sasta kar sakte ho, aur grouping ke liye `Collectors.groupingByConcurrent` (ek shared concurrent map, maps ka merge nahi). Aur dhyan rahe, `parallel()`/`sequential()` poori pipeline pe lagta hai: jo call **last** hai, wahi jeetti hai (Trap 5).

### NQ model: rule of thumb

Doug Lea ki "When to use parallel streams" guidance (Brian Goetz aur doosron ki madad se likhi) ka simple formula: **N** = elements ki ginti, **Q** = ek element pe kitna kaam (roughly kitne operations ya lines of code). **N × Q kam se kam ~10,000** ho, tab parallel ke baare mein socho; usi guidance ke hisaab se sequential version kam se kam ~100 microseconds (factor of ten upar-neeche) lena chahiye. Q chhota ho (`x -> x + 1`, plain sum) toh N bahut bada chahiye; Q bada ho (har element pe hashing, image resize, heavy calculation) toh kuch hazaar ya sau elements bhi kaafi ho sakte hain. Ye sirf pehla filter hai: decision naap ke lo (JMH jaisa proper benchmark, ek-baar ka `nanoTime()` nahi), production jaise data aur load pe.

### Shared mutable state ka bug, aur sahi tareeka

Sabse common galti: parallel stream ke `forEach` se ek normal `ArrayList` bharna.

```java
import java.util.*;
import java.util.stream.*;

public class SharedListBug {
    public static void main(String[] args) {
        for (int run = 1; run <= 5; run++) {
            List<Integer> evens = new ArrayList<>();                 // shared, not thread-safe
            try {
                IntStream.range(0, 100_000).parallel()
                        .filter(i -> i % 2 == 0)
                        .forEach(evens::add);                        // side effect from many threads
                System.out.println("run " + run + ": size = " + evens.size() + " (expected 50000)");
            } catch (RuntimeException e) {
                System.out.println("run " + run + ": crashed with " + e + ", cause = " + e.getCause());
            }
        }

        // The right way: let the stream build the result
        List<Integer> evens = IntStream.range(0, 100_000).parallel()
                .filter(i -> i % 2 == 0)
                .boxed()
                .toList();                                           // each leaf fills its own buffer, then merged
        System.out.println("toList(): size = " + evens.size() + ", first = " + evens.get(0) + ", last = " + evens.getLast());
    }
}
```

Sample output (ek run; har run mein numbers alag):

```text
run 1: size = 13735 (expected 50000)
run 2: crashed with java.lang.ArrayIndexOutOfBoundsException, cause = java.lang.ArrayIndexOutOfBoundsException: Index 10440 out of bounds for length 6246
run 3: size = 10917 (expected 50000)
run 4: size = 6875 (expected 50000)
run 5: size = 8245 (expected 50000)
toList(): size = 50000, first = 0, last = 99998
```

Mere 45 attempts mein size 4552 se 32408 ke beech aaya, kabhi 50000 nahi, aur do baar crash hua. `ArrayList.add` andar se "jagah nahi toh array bada karo, `size` wale slot mein likho, `size` badhao" hai, bina kisi lock ke; do threads same slot pe likh dete hain (element gaya) ya resize ke beech purane, chhote array mein likhte hain (exception). Exception line dhyan se dekho: outer `ArrayIndexOutOfBoundsException` ka message khaali hai aur asli message `cause` mein hai. Ye wahi cross-thread rethrow hai jo exceptions wale section mein bataya.

Fix: stream ko hi result banane do. `toList()` ya `collect(Collectors.toList())` mein har leaf **apni alag list** bharta hai (koi sharing nahi), aur combine step un lists ko encounter order mein jodta hai. Isliye result sahi hai aur order bhi wahi jo sequential mein hota. Ise **mutable reduction** kehte hain; teen-argument `collect` mein ye saaf dikhta hai:

```java
import java.util.*;
import java.util.stream.*;

public class CollectDemo {
    public static void main(String[] args) {
        ArrayList<Integer> evens = IntStream.range(0, 100_000).parallel()
                .filter(i -> i % 2 == 0)
                .boxed()
                .collect(ArrayList::new,       // supplier: a fresh list for every leaf task
                         ArrayList::add,       // accumulator: add to this leaf's own list
                         ArrayList::addAll);   // combiner: append the right part to the left part
        System.out.println(evens.size() + " " + evens.get(0) + " " + evens.get(1) + " " + evens.getLast());
        // prints: 50000 0 2 99998
    }
}
```

`Collections.synchronizedList` se crash ruk jaayega, par har `add` ek lock pe ladega aur order random hoga. Ye fix nahi, patch hai.

### Reduction ke rules

`reduce(identity, op)` parallel mein har leaf pe **identity se shuru** hota hai, phir partial results `op` se jodte hain. Isliye do shartein:

1. **Identity sach mein identity ho**: har `x` ke liye `op(identity, x) == x`. `+` ke liye 0, `*` ke liye 1, string concat ke liye `""`, `max` ke liye `Integer.MIN_VALUE`.
2. **`op` associative ho**: `(a op b) op c == a op (b op c)`. `+`, `*`, `max`, `min`, concat associative hain; `-`, `/` aur "do numbers ka average" nahi.

Saath mein lambda stateless aur non-interfering ho, jaise har stream operation mein.

```java
import java.util.*;

public class ReduceTraps {
    public static void main(String[] args) {
        List<Integer> nums = List.of(1, 2, 3, 4);

        // "Start the total at 10" -- 10 is NOT an identity for +
        System.out.println("sequential reduce(10, +) = " + nums.stream().reduce(10, Integer::sum));
        System.out.println("parallel   reduce(10, +) = " + nums.parallelStream().reduce(10, Integer::sum));

        // Subtraction is not associative
        System.out.println("sequential reduce(0, -)  = " + nums.stream().reduce(0, (a, b) -> a - b));
        System.out.println("parallel   reduce(0, -)  = " + nums.parallelStream().reduce(0, (a, b) -> a - b));

        // Correct: identity 0 for +, add the 10 once, outside the reduction
        System.out.println("10 + parallel reduce(0, +) = " + (10 + nums.parallelStream().reduce(0, Integer::sum)));
    }
}
```

Output (mere saare runs mein same, kyunki 4 elements ka split pattern fix hai):

```text
sequential reduce(10, +) = 20
parallel   reduce(10, +) = 50
sequential reduce(0, -)  = -10
parallel   reduce(0, -)  = 0
10 + parallel reduce(0, +) = 20
```

Parallel mein chaar leaves bane, aur har ek ne 10 se shuru kiya: `(10+1) + (10+2) + (10+3) + (10+4) = 50`. Subtraction: `((0-1) - (0-2)) - ((0-3) - (0-4)) = 1 - 1 = 0`. Data ka size ya parallelism badla toh leaves badlenge, aur galat answer bhi badal jaayega. Contract todo toh result splitting pe depend karta hai, koi guarantee nahi.

Teen-argument `reduce(identity, accumulator, combiner)` tab chahiye jab result ka type element se alag ho; combiner ko accumulator ke saath compatible hona chahiye. Aksar `sum()`, `max()`, `collect(Collectors.summingLong(...))` zyada saaf hain. Floating point mein `+` strictly associative nahi, aur `DoubleStream.sum()` ka javadoc additions ka order jaan-bujh ke undefined rakhta hai; toh parallel `double` sum aakhri digits mein sequential se alag aa sakta hai. Paise ka hisaab `long` paise ya `BigDecimal` mein karo.

### Custom pool mein parallel stream (aur ye hack kyun hai)

Common pool ko bachane ke liye log ye trick lagate hain: stream ko apne `ForkJoinPool` ke andar se chalao.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class CustomPoolStream {
    public static void main(String[] args) throws Exception {
        List<Integer> ids = IntStream.rangeClosed(1, 1_000).boxed().toList();

        try (ForkJoinPool pool = new ForkJoinPool(4)) {          // ForkJoinPool is AutoCloseable since Java 19
            Set<String> threads = pool.submit(() ->
                    ids.parallelStream()
                       .map(id -> Thread.currentThread().getName())
                       .collect(Collectors.toCollection(TreeSet::new))
            ).get();                                             // the stream runs inside the pool's worker
            System.out.println("custom pool threads: " + threads);
        }

        Set<String> common = ids.parallelStream()
                .map(id -> Thread.currentThread().getName())
                .collect(Collectors.toCollection(TreeSet::new));
        System.out.println("common pool version: " + common.size() + " threads, includes main = " + common.contains("main"));
    }
}
```

Sample output (doosri line ki thread count badal sakti hai):

```text
custom pool threads: [ForkJoinPool-1-worker-1, ForkJoinPool-1-worker-2, ForkJoinPool-1-worker-3, ForkJoinPool-1-worker-4]
common pool version: 9 threads, includes main = true
```

Ye kaam kyun karta hai: `fork()` ka rule hai ki subtask usi pool mein jaata hai jisme current task chal raha hai. Stream ka pehla task tumhare pool ke worker pe chala, toh saare subtasks bhi wahin gaye. Hack kyun hai:

- Stream API ke docs ForkJoinPool ka zikr hi nahi karte. Kaunsa pool use hoga, ye **implementation detail** hai, contract nahi; kal badal sakta hai.
- Ek aur pool jise size karna, naam dena aur `close()` karna yaad rakhna hai. Har call pe naya pool banaya aur band nahi kiya, toh threads leak.
- Ye sirf **isolation** deta hai, blocking ka ilaaj nahi. I/O ke liye ab bhi galat tool hai.
- Code padhne wale ko dikhta nahi ki stream kahan chal rahi hai.

Kab chal jaata hai: server mein ek bada CPU-bound batch job jo common pool ko hog na kare. Tab bhi comment likho. I/O ke liye seedha executor + `CompletableFuture` ya virtual threads.

::: interview
"Parallel stream kab use karoge?" ka crisp jawab: "Jab data bada ho, per-element kaam CPU-heavy ho (N × Q roughly 10,000 se upar), source achhe se split ho (array, `ArrayList`, range), operations stateless aur associative hon, aur koi shared mutable state na ho. Ye common `ForkJoinPool` pe chalta hai, isliye I/O ya blocking calls ke liye kabhi nahi; web request path mein bhi soch ke, kyunki cores pehle se requests serve kar rahe hain. Aur decision benchmark se, assumption se nahi."
:::

::: warn
`parallel()` correctness nahi badalna chahiye, sirf speed. Agar sequential se parallel karte hi answer badal gaya, toh bug tumhare lambdas mein pehle se tha: shared state, non-associative `reduce`, ya galat identity. Parallel ne bas use dikha diya.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Timings aur thread names mere M3 Pro (11 cores, JDK 25) ke samples hain.

### Trap 1: array wala "effectively final" jugaad

```java
import java.util.*;
import java.util.stream.*;

public class SideEffectSum {
    public static void main(String[] args) {
        List<Integer> amounts = IntStream.rangeClosed(1, 1_000_000).boxed().toList();

        long[] total = {0};                                          // "effectively final" array hack
        amounts.parallelStream().forEach(a -> total[0] += a);
        System.out.println("forEach + long[] : " + total[0]);

        long sum = amounts.parallelStream().mapToLong(Integer::longValue).sum();
        System.out.println("mapToLong().sum(): " + sum);
    }
}
```

**Answer: pehli line galat aur har run mein alag.** Paanch runs: 169742309065, 100896432772, 112534916605, 139022078430, 69258085156; sahi answer 500000500000 hai. Lambda local variable modify nahi kar sakta, toh log `long[]` mein wrap kar dete hain; compiler chup ho jaata hai par `total[0] += a` ab bhi read-modify-write data race hai ([chapter 3](#/topic/mt-03) ka `count++`). Fix: `mapToLong(...).sum()`; har leaf apna partial sum rakhta hai.

### Trap 2: `reduce` ka "starting value"

```java
import java.util.*;

public class ConcatTrap {
    public static void main(String[] args) {
        List<String> parts = List.of("a", "b", "c", "d");
        System.out.println(parts.stream().reduce("-", String::concat));
        System.out.println(parts.parallelStream().reduce("-", String::concat));
    }
}
```

**Answer:**

```text
-abcd
-a-b-c-d
```

`"-"` concat ki identity nahi hai (`"-" + x != x`). Parallel mein har leaf `"-"` se shuru hua, toh prefix chaar baar laga. Identity hamesha neutral value ho (`""`); prefix chahiye toh reduce ke bahar ek baar lagao, ya `Collectors.joining("", "-", "")` lo.

### Trap 3: order ki ummeed

```java
import java.util.*;
import java.util.stream.*;

public class OrderTraps {
    public static void main(String[] args) {
        List<Integer> ids = List.of(1, 2, 3, 4, 5, 6, 7, 8);

        System.out.print("forEach        : ");
        ids.parallelStream().map(i -> i * 10).forEach(x -> System.out.print(x + " "));
        System.out.println();

        System.out.print("forEachOrdered : ");
        ids.parallelStream().map(i -> i * 10).forEachOrdered(x -> System.out.print(x + " "));
        System.out.println();

        System.out.println("toList         : " + ids.parallelStream().map(i -> i * 10).toList());
        System.out.println("findFirst      : " + ids.parallelStream().filter(i -> i % 2 == 0).findFirst().get());
        System.out.println("findAny        : " + ids.parallelStream().filter(i -> i % 2 == 0).findAny().get());
    }
}
```

**Answer (sample):**

```text
forEach        : 60 40 10 30 70 20 50 80
forEachOrdered : 10 20 30 40 50 60 70 80
toList         : [10, 20, 30, 40, 50, 60, 70, 80]
findFirst      : 2
findAny        : 6
```

Parallel `forEach` encounter order ki koi guarantee nahi deta; har run mein alag sequence. `forEachOrdered`, `toList()` aur `findFirst()` order maante hain, chahe stream parallel ho (bas thoda mehenga). `findAny()` koi bhi matching element de sakta hai: mere runs mein 6 aaya, par 2, 4, 8 bhi valid hain.

### Trap 4: fork ke turant baad join

```java
import java.util.*;
import java.util.concurrent.*;

public class FjTrapJoinOrder {
    static class SumTask extends RecursiveTask<Long> {
        final int[] arr; final int lo, hi;
        SumTask(int[] arr, int lo, int hi) { this.arr = arr; this.lo = lo; this.hi = hi; }

        @Override
        protected Long compute() {
            if (hi - lo <= 10_000) {
                long s = 0;
                for (int i = lo; i < hi; i++) s += arr[i];
                return s;
            }
            int mid = (lo + hi) >>> 1;
            SumTask left = new SumTask(arr, lo, mid);
            SumTask right = new SumTask(arr, mid, hi);
            left.fork();
            long leftSum = left.join();          // waits for left right away...
            long rightSum = right.compute();     // ...and only then starts on right
            return leftSum + rightSum;
        }
    }

    public static void main(String[] args) {
        int[] arr = new int[50_000_000];
        Arrays.fill(arr, 1);
        ForkJoinPool pool = ForkJoinPool.commonPool();
        for (int round = 1; round <= 5; round++) {
            long t0 = System.nanoTime();
            long sum = pool.invoke(new SumTask(arr, 0, arr.length));
            System.out.printf("round %d: sum = %d in %d ms%n", round, sum, (System.nanoTime() - t0) / 1_000_000);
        }
        System.out.println("steals = " + pool.getStealCount());
    }
}
```

**Answer: sum sahi (50000000), par speed sequential jaisi: har round ~41–44 ms**, jabki sahi order wala `ParallelSum` isi machine pe ~6 ms leta hai (aur plain loop ~30 ms). `left.fork()` ke turant baad `left.join()`: thread pehle left poora hone ka wait karta hai (aksar use khud deque se wapas nikaal ke chala leta hai), phir right shuru karta hai. Har level pe yahi hua, toh kaam lagbhag line se chala. Steals hue (mere runs mein ~2800–3800), par unse parallelism nahi mila. Fix: `fork` → doosra half `compute` → phir `join`, ya `invokeAll(left, right)`.

### Trap 5: `parallel()` phir `sequential()`

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class StreamModeTrap {
    public static void main(String[] args) {
        Set<String> threads = ConcurrentHashMap.newKeySet();          // only to observe which threads ran map()
        long sum = IntStream.range(0, 1_000_000)
                .parallel()                                           // "make the expensive map() parallel..."
                .map(i -> {
                    threads.add(Thread.currentThread().getName());
                    return i % 7;
                })
                .sequential()                                         // "...but keep the rest sequential"
                .filter(i -> i > 3)
                .sum();
        System.out.println("sum = " + sum + ", threads = " + threads);
    }
}
```

**Answer: `sum = 2142855, threads = [main]`.** Stream ek hi pipeline hai aur poori pipeline ya toh parallel chalti hai ya sequential; `parallel()`/`sequential()` bas ek flag set karte hain, aur terminal operation ke waqt jo **last** value thi wahi poori pipeline pe lagti hai. Yahan `map` bhi `main` pe chala. Alag-alag hisse alag mode mein chahiye toh do alag streams banao.

### Trap 6: web request mein parallel REST calls

```java nocheck
@GetMapping("/dashboard")
public Dashboard dashboard(@RequestParam List<String> accountIds) {
    List<Balance> balances = accountIds.parallelStream()
            .map(id -> restClient.get().uri("/balances/{id}", id)
                    .retrieve().body(Balance.class))        // ~300 ms blocking HTTP call each
            .toList();
    return new Dashboard(balances);
}
```

Local test mein 20 accounts ka dashboard tez khulta hai. Production mein 50 concurrent users aaye toh kya hoga?

**Answer: sab slow, aur app ke doosre hisse bhi.** Saari requests ke parallel streams ek hi common pool share karte hain, jisme `cores - 1` threads hain (2-CPU pod pe sirf 1), aur woh sab HTTP call mein block hain. Requests ek doosre ke peeche line lagati hain, aur jo bhi code bina executor ke `supplyAsync` use karta hai woh bhi atakta hai (upar ke demo mein ek 0 ms ka health check 2.4 s ruka). Fix: I/O fan-out ke liye virtual threads (`Executors.newVirtualThreadPerTaskExecutor()`) ya ek bounded dedicated executor + `CompletableFuture`, saath mein timeouts ([chapter 8](#/topic/mt-08), [chapter 13](#/topic/mt-13)).

### Trap 7: `ThreadLocal` kahan gaya?

```java
import java.util.*;
import java.util.stream.*;

public class ThreadLocalTrap {
    static final ThreadLocal<String> CURRENT_USER = new ThreadLocal<>();   // like MDC / SecurityContextHolder

    static String audit(int orderId) {
        busyWork();
        return orderId + " by " + CURRENT_USER.get() + " on " + Thread.currentThread().getName();
    }

    public static void main(String[] args) {
        CURRENT_USER.set("alice");                                         // set by a filter for this request
        List<String> lines = IntStream.rangeClosed(1, 6).parallel()
                .mapToObj(ThreadLocalTrap::audit)
                .toList();
        lines.forEach(System.out::println);
    }

    static void busyWork() {
        double x = 0;
        for (int i = 0; i < 2_000_000; i++) x += Math.sqrt(i);
        if (x < 0) System.out.println(x);
    }
}
```

**Answer (sample, teeno runs mein aisa hi):**

```text
1 by null on ForkJoinPool.commonPool-worker-2
2 by null on ForkJoinPool.commonPool-worker-3
3 by null on ForkJoinPool.commonPool-worker-1
4 by null on ForkJoinPool.commonPool-worker-4
5 by null on ForkJoinPool.commonPool-worker-5
6 by alice on main
```

`ThreadLocal` har thread ka apna hota hai. Sirf `main` (caller) ko `alice` dikha; worker threads ke liye value `null` thi. Spring app mein yahi hota hai MDC (log ke `traceId`), `SecurityContextHolder` aur transaction context ke saath, kyunki woh sab default mein thread-bound hain. Aur bug sirf kuch elements pe dikhta hai (jo caller pe chale), isliye pakadna mushkil. Fix: zaroori values lambda mein explicitly pass karo, ya parallel stream hatao. `ThreadLocal` ki poori kahani [chapter 12](#/topic/mt-12) mein.

::: card
@q ForkJoinPool kya hai, aur `ThreadPoolExecutor` se kaise alag hai?
@a ForkJoinPool divide-and-conquer, CPU-bound kaam ke liye `ExecutorService` hai. Har worker ki apni deque hoti hai aur khaali worker doosron se tasks churata hai (work stealing). `join()` karne wala thread khaali nahi baithta, pending tasks khud chala ke help karta hai, isliye recursive divide-and-conquer mein thread starvation deadlock nahi hota. `ThreadPoolExecutor` ek shared queue se independent tasks chalata hai; wahan task ke andar `future.get()` thread ko block karke rakhta hai.
:::

::: card
@q Work stealing kya hai? Owner LIFO aur thief FIFO kyun?
@a Har worker `fork()` kiye tasks apni deque ki tail pe push karta hai aur wahin se pop karta hai (LIFO); khaali worker doosre ki deque ke head se churata hai (FIFO). LIFO: naya task ka data cache mein garam hai, depth-first chalne se memory kam. FIFO steal: head pe sabse purane, sabse bade tasks hain, toh ek steal mein bada kaam milta hai. Dono alag ends pe kaam karte hain, toh contention sirf tab hai jab deque lagbhag khaali ho (tab ek CAS decide karta hai).
:::

::: card
@q `RecursiveTask`, `RecursiveAction` aur `CountedCompleter` mein kya farak hai?
@a `RecursiveTask<V>`: `compute()` result return karta hai (sum, max). `RecursiveAction`: `void`, in-place kaam (array sort, update). `CountedCompleter`: advanced, completion pe aage ke actions trigger karta hai; JDK ke parallel streams andar se isi pe bane hain. App code mein aksar pehle do.
:::

::: card
@q "Fork one, compute the other" idiom kya hai?
@a `left.fork(); r = right.compute(); l = left.join();`. Ek half chori ke liye deque mein daalo, doosra current thread pe turant chalao, phir pehle ka result lo. Current thread kabhi khaali nahi baithta aur ek task kam create/push hota hai. `invokeAll(left, right)` yahi karta hai. Galat: fork ke turant baad join (sequential ban jaata hai), ya dono `compute()` (seedha recursion).
:::

::: card
@q Sequential threshold kaise chunoge?
@a Bahut chhota: lakhon tasks, overhead kaam se zyada. Bahut bada: kam tasks, uneven kaam pe cores khaali. Javadoc rule: ek task ~100 se 10,000 basic steps. Practical: ~4 × parallelism leaf tasks (parallel streams yahi target karte hain). Phir naap ke tune karo; sweet spot aam taur pe chauda hota hai.
:::

::: card
@q Normal fixed thread pool mein recursive `submit()` + `get()` kyun atak jaata hai?
@a Parent task children ke `get()` pe pool thread pakad ke baitha rehta hai. Jab waiting parents pool size ke barabar ho jaate hain, koi thread free nahi bachta aur children queue mein pade rehte hain: thread starvation deadlock. ForkJoinPool mein `join()` karne wala thread pending task khud chala leta hai ya doosre tasks chala ke help karta hai, isliye ye nahi hota.
:::

::: card
@q Common pool kya hai, kaun use karta hai, aur uska size kya hota hai?
@a `ForkJoinPool.commonPool()` JVM-wide shared static pool hai. Use karte hain: parallel streams, `CompletableFuture` ke async methods bina executor, `Arrays.parallelSort`, aur pool ke bahar se `fork()`/`invoke()` kiye tasks. Default parallelism `availableProcessors() - 1` (minimum 1), kyunki caller thread bhi kaam karta hai. Threads daemon hain, `shutdown()` ka asar nahi. Size: system property ya Java 19+ ka `setParallelism()`.
:::

::: card
@q Common pool ki parallelism cores minus one kyun hai?
@a Kyunki parallel kaam shuru karne wala thread (jaise `main` ya request thread) bhi tasks chalata hai. 11 cores pe 10 workers + caller = 11 threads busy. Demo mein `main` ne bhi elements process kiye. Container mein `availableProcessors()` CPU limit dekhta hai, toh 2-CPU pod pe parallelism sirf 1.
:::

::: card
@q ForkJoin task ke andar blocking call (HTTP, JDBC, sleep) kyun bura hai?
@a Pool parallelism jitne threads rakhta hai aur maan ke chalta hai ki sab CPU pe kaam kar rahe hain. Blocked I/O pe extra thread laane ki koi guarantee nahi (javadoc). Workers block hue toh pool starve hota hai, aur common pool ho toh poori JVM ke parallel streams aur `supplyAsync` atakte hain. `ManagedBlocker` se pool ko bata sakte ho ki block hone wale ho (pool spare thread la sakta hai), par sahi fix: I/O dedicated executor ya virtual threads pe.
:::

::: card
@q Parallel stream andar se kaise kaam karta hai?
@a Source ka `Spliterator` `trySplit()` se recursively toot-ta hai jab tak tukde ~`size / (4 × parallelism)` ke na ho jaayein. Har leaf ForkJoin task (CountedCompleter) ban ke common pool pe poori pipeline sequentially chalata hai, phir partial results combine hote hain (sum jodna, lists append karna). Caller thread bhi kaam mein shamil hota hai.
:::

::: card
@q Kaunse stream sources parallel ke liye achhe hain, kaunse kharab?
@a Achhe: arrays, `ArrayList`, `IntStream.range` (size pata, index se exact half O(1) mein), `HashMap`/`ConcurrentHashMap` (bucket ranges). Kharab: `LinkedList` (node-by-node walk karke batches copy), `Stream.iterate` (har element pichhle pe depend, size unknown), I/O sources jaise `BufferedReader.lines()`, `BlockingQueue`. Boxed `Stream<Integer>` bhi primitive streams se slow.
:::

::: card
@q NQ model kya hai?
@a Rule of thumb (Doug Lea ki parallel streams guidance): N = elements, Q = per-element kaam (roughly operations/lines of code). N × Q kam se kam ~10,000 ho, aur sequential version ~100 microseconds se upar ho, tab parallel socho. Q chhota toh N bahut bada chahiye. Final decision hamesha benchmark se.
:::

::: card
@q Parallel stream kab use karoge, kab nahi?
@a Haan: bada data, CPU-heavy per-element kaam, achha splitting source, stateless/non-interfering lambdas, associative combine, order ki zaroorat nahi. Nahi: chhota data, I/O ya blocking calls, shared mutable state, order wale operations (`forEachOrdered`, `limit`, `findFirst`), heavy boxing, web request path jahan cores pehle se busy hain. Aur hamesha measure karke.
:::

::: card
@q Parallel `forEach` se `ArrayList` bharne mein kya galat hai? Sahi tareeka?
@a `ArrayList.add` thread-safe nahi: do threads same slot pe likhte hain ya resize ke beech likhte hain, toh elements gayab ya `ArrayIndexOutOfBoundsException`. Mere runs mein 50000 mein se 4.5k–32k hi bache. Sahi: `toList()`/`collect(...)`; har leaf apni list bharta hai aur combine encounter order mein jodta hai. `synchronizedList` crash rokta hai par contention aur random order deta hai.
:::

::: card
@q `reduce(identity, op)` ke rules kya hain? Ek galat example do.
@a Identity sach mein neutral ho (`op(identity, x) == x`), aur `op` associative ho; lambda stateless ho. Parallel mein har leaf identity se shuru hota hai. `List.of(1,2,3,4).parallelStream().reduce(10, Integer::sum)` sequential mein 20 aur parallel mein (4 leaves) 50 deta hai. `reduce(0, (a, b) -> a - b)` bhi galat, kyunki minus associative nahi.
:::

::: card
@q `forEach` vs `forEachOrdered`, aur `findFirst` vs `findAny` parallel stream pe?
@a `forEach` encounter order ki guarantee nahi deta, `forEachOrdered` deta hai (par parallelism ka fayda kam ho jaata hai). `toList()`/`Collectors.toList()` bhi order bachate hain. `findFirst` encounter order ka pehla element deta hai (parallel mein mehenga); `findAny` koi bhi matching element de sakta hai, parallel mein sasta. Order nahi chahiye toh `unordered()` aur `findAny`.
:::

::: card
@q Parallel stream ko custom ForkJoinPool mein kaise chalate hain, aur ye hack kyun hai?
@a `pool.submit(() -> list.parallelStream()...collect(...)).get()`: stream ka pehla task pool ke worker pe chalta hai, aur `fork()` subtasks ko current pool mein daalta hai. Hack isliye: Stream API ka contract kisi pool ka zikr nahi karta (implementation detail hai), pool ko size aur close karna padta hai, aur ye sirf isolation hai, blocking ka ilaaj nahi. I/O ke liye executor + `CompletableFuture` ya virtual threads.
:::

::: card
@q Parallel stream mein `ThreadLocal`, MDC ya `SecurityContext` kyun gayab ho jaate hain?
@a Elements common pool ke worker threads pe process hote hain, aur `ThreadLocal` har thread ka alag hota hai. Sirf caller thread wale elements ko value dikhti hai, baaki ko `null`. MDC, Spring Security context aur transaction context default mein thread-bound hain. Fix: values explicitly pass karo, ya parallel stream mat use karo.
:::

::: card
@q ForkJoin task mein exception aaye toh kya hota hai?
@a `compute()` checked exception throw nahi kar sakta (jaan-bujh ke, taaki blocking I/O andar na ho). Unchecked exception `join()`/`invoke()`/`get()` pe caller ko milti hai. Exception doosre thread mein hui thi toh JDK usi type ka naya exception bana ke original ko `getCause()` mein rakhta hai, taaki dono threads ke stack traces milein; isliye asli message cause mein dekho. `invokeAll` mein ek fail hua toh baaki cancel ho sakte hain.
:::

::: quiz
@q 8-core machine (`availableProcessors() == 8`) pe `ForkJoinPool.commonPool().getParallelism()` ki default value?
@options
- 8
- 7
- 16
- 1
@answer 2
@explain Default `availableProcessors() - 1` (minimum 1), kyunki parallel kaam shuru karne wala caller thread bhi tasks chalata hai. System property ya `setParallelism()` se badal sakte ho.
:::

::: quiz
@q Work stealing mein khaali worker doosre worker ki deque se kaunsa task churata hai?
@options
- Tail (top) se sabse naya, sabse chhota task
- Head (base) se sabse purana, aam taur pe sabse bada task
- Random position se koi bhi task
- Churata nahi, owner khud task deta hai
@answer 2
@explain Owner tail pe LIFO push/pop karta hai; thief head se FIFO churata hai. Head pe recursion ke root ke paas bane bade tasks hote hain, toh ek steal mein zyada kaam milta hai, aur dono alag ends pe hone se contention kam.
:::

::: quiz
@q `RecursiveTask` ke `compute()` mein ye likha hai. Kya hoga?
```java nocheck
left.fork();
long l = left.join();
long r = right.compute();
return l + r;
```
@options
- Sabse tez version, kyunki join pehle ho gaya
- Deadlock
- Answer sahi, par kaam lagbhag sequential chalta hai
- Compile error
@answer 3
@explain Fork ke turant baad join: thread left khatam hone tak ruk jaata hai (aksar khud hi chala leta hai), phir right shuru karta hai. Har level pe yahi, toh parallelism khatam. Sahi order: fork, doosra half compute, phir join; ya `invokeAll(left, right)`.
:::

::: quiz
@q `List.of(1, 2, 3, 4).parallelStream().reduce(10, Integer::sum)` ke baare mein sahi statement?
@options
- Hamesha 20, jaise sequential mein
- 20 se zyada aa sakta hai, kyunki har leaf 10 (jo identity nahi hai) se shuru hota hai
- Compile error: parallel stream pe `reduce` allowed nahi
- `IllegalArgumentException`
@answer 2
@explain Parallel reduce har leaf pe identity se shuru karta hai. 10 `+` ki identity nahi, toh 4 leaves pe `(10+1)+(10+2)+(10+3)+(10+4) = 50`. Identity 0 rakho aur 10 bahar ek baar jodo.
:::

::: quiz
@q In sources mein se parallel stream ke liye sabse kharab split kaun hota hai?
@options
- `int[]`
- `ArrayList`
- `IntStream.range(0, n)`
- `LinkedList`
@answer 4
@explain Arrays, `ArrayList` aur range ka size pata hai aur index se O(1) mein beech se toot-te hain. `LinkedList` ko node-by-node walk karke batches array mein copy karne padte hain, jo khud sequential kaam hai.
:::

::: quiz
@q Ek Spring service parallel stream ke andar har element ke liye 500 ms ki blocking HTTP call karti hai. Sabse sahi asar?
@options
- Koi asar nahi, ForkJoinPool blocked threads ke liye hamesha naye threads banata hai
- Common pool ke workers block ho jaate hain; doosre parallel streams aur bina executor wale `CompletableFuture` async tasks bhi atak jaate hain
- Sirf ye stream slow hogi, baaki app pe koi asar nahi
- JVM `IllegalStateException` throw karega
@answer 2
@explain Common pool JVM-wide shared hai aur blocked I/O pe compensation ki koi guarantee nahi. Workers sleep/socket read mein atke toh poora pool starve hota hai. I/O ke liye dedicated executor ya virtual threads use karo.
:::

::: quiz
@q Parallel stream ke results ko original encounter order mein print karna hai. Kya use karoge?
@options
- `forEach`
- `forEachOrdered`
- `peek`
- `findAny`
@answer 2
@explain `forEach` parallel mein order ki koi guarantee nahi deta. `forEachOrdered` encounter order maanta hai (thoda parallelism khokar). List chahiye toh `toList()` bhi order bachata hai.
:::

::: quiz
@q `IntStream.range(0, n).parallel().map(f).sequential().filter(p).sum()`. Kya chalega?
@options
- `map` parallel, `filter` sequential
- Poori pipeline sequential, kyunki last call `sequential()` hai
- Poori pipeline parallel, kyunki pehli call `parallel()` hai
- `IllegalStateException`
@answer 2
@explain Ek stream pipeline ka ek hi execution mode hota hai. `parallel()`/`sequential()` bas flag set karte hain, aur terminal operation ke waqt jo last value hai wahi poori pipeline pe lagti hai.
:::

::: quiz
@q 2 crore `int` ka array in-place sort karne ke liye fork/join task likhna hai (koi result return nahi). Kaunsi class extend karoge?
@options
- `RecursiveTask<int[]>`
- `RecursiveAction`
- `Thread`
- `CompletableFuture<Void>`
@answer 2
@explain In-place kaam jiska koi result nahi, uske liye `RecursiveAction` (`compute()` void hai). Result chahiye hota (sum, max) toh `RecursiveTask<V>`. Production mein seedha `Arrays.parallelSort` lo.
:::
