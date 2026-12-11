# CompletableFuture

[Executors chapter](#/topic/mt-06) mein tumne `submit()` kiya aur badle mein `Future` mila. Par `Future` se result nikalne ka ek hi tareeka hai: `get()` karke baith jao. Teen services ko parallel call karna, jo pehle aaye use transform karna, fail ho toh fallback dena, poore kaam pe 500 ms ka budget lagana: ye sab `Future` se nahi hota. Java 8 ka `CompletableFuture` (CF) yahi gap bharta hai. Aage: `Future` ki problem, CF banane ke tareeke, `thenApply` vs `thenCompose`, `thenCombine`/`allOf`/`anyOf`, **callback kaun sa thread chalata hai**, error handling aur `CompletionException`, timeouts aur cancellation ki limits, ek realistic fan-out example, pitfalls, virtual threads aur structured concurrency se comparison, Spring ka `@Async`, aur 8 traps. Saare examples JDK 25 pe chalaye gaye hain (Apple M3 Pro, 11 cores).

## `Future` ki problem

Product page ke liye user aur orders do alag services se chahiye. `Future` ke saath:

```java
import java.util.concurrent.*;

public class FutureProblem {
    static String call(String name, long ms) throws InterruptedException {
        Thread.sleep(ms);                                  // pretend this is a remote call
        return name;
    }

    public static void main(String[] args) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            long start = System.nanoTime();
            Future<String> user = pool.submit(() -> call("user", 300));
            Future<String> orders = pool.submit(() -> call("orders", 500));

            // Future has no "when both are done, combine them". The only option is to block.
            String u = user.get();                         // main thread parked here ...
            String o = orders.get();                       // ... and here
            System.out.println(u + " + " + o + " after ~" + (System.nanoTime() - start) / 1_000_000 + " ms");
        }
    }
}
```

```text
user + orders after ~507 ms
```

Calls parallel chali, par `main` thread poore 500 ms block raha. Request-per-thread server mein ye ek poora thread hai jo kuch nahi kar raha. Problems:

- **Sirf pull, push nahi**: "jab result aaye tab ye chala do" bolne ka koi tareeka nahi. Ya `get()` pe block karo ya `isDone()` poll karo.
- **Composition nahi**: "user aaye toh uske orders lao", "dono aayein toh jodo", "pehla jo aaye": har baar ek thread block karke manually jodna padta hai.
- **Manual completion nahi**: `Future` sirf executor bana sakta hai. Kisi callback API ya Kafka reply se "ab result aa gaya" bolne ka koi tareeka nahi.
- **Error handling bas `try/catch (ExecutionException)`** hai, aur woh bhi `get()` ke baad. Fallback ya recovery chain mein declare nahi hoti.

| | `Future` | `CompletableFuture` |
|---|---|---|
| Result kaise milta hai | `get()` pe block | Callbacks (`thenApply`, `thenAccept`...) ya `join()`/`get()` |
| Do results jodna | Manually, blocking | `thenCombine`, `allOf`, `anyOf` |
| Ek async call ke baad doosri | Blocking | `thenCompose` |
| Manually complete karna | ✗ | `complete`, `completeExceptionally` |
| Error recovery | `catch (ExecutionException)` | `exceptionally`, `handle`, `whenComplete` |
| Timeout | Sirf `get(timeout)` (wait chhodta hai) | `orTimeout`, `completeOnTimeout` (Java 9) |

`CompletableFuture<T>` do interfaces implement karta hai: `Future<T>` (purana `get`/`cancel`) aur `CompletionStage<T>` (saare `then...` methods). Library APIs aksar `CompletionStage` return karte hain, jaise JDK ka `HttpClient.sendAsync` CF deta hai.

## CompletableFuture banana

### `supplyAsync` aur `runAsync`

`supplyAsync(Supplier<T>)` value return karta hai, `runAsync(Runnable)` nahi (`CompletableFuture<Void>`). Dono ka ek overload executor bhi leta hai:

```java
import java.util.concurrent.*;

public class CreateDemo {
    public static void main(String[] args) {
        // 1. supplyAsync / runAsync without an executor: ForkJoinPool.commonPool()
        CompletableFuture<String> a = CompletableFuture.supplyAsync(
                () -> "supplyAsync ran on " + Thread.currentThread().getName());
        CompletableFuture<Void> b = CompletableFuture.runAsync(
                () -> System.out.println("runAsync ran on " + Thread.currentThread().getName()));

        // 2. with your own executor
        ExecutorService io = Executors.newFixedThreadPool(4);
        CompletableFuture<String> c = CompletableFuture.supplyAsync(
                () -> "supplyAsync(io) ran on " + Thread.currentThread().getName(), io);

        // 3. already-finished futures: no thread involved at all
        CompletableFuture<String> d = CompletableFuture.completedFuture("cached value");
        CompletableFuture<String> e = CompletableFuture.failedFuture(new IllegalStateException("boom"));

        System.out.println(a.join());
        b.join();
        System.out.println(c.join());
        System.out.println(d.join() + ", isDone = " + d.isDone());
        System.out.println("e completed exceptionally? " + e.isCompletedExceptionally());
        System.out.println("common pool parallelism = " + ForkJoinPool.getCommonPoolParallelism());
        io.shutdown();
    }
}
```

Sample output (worker numbers badal sakte hain):

```text
runAsync ran on ForkJoinPool.commonPool-worker-1
supplyAsync ran on ForkJoinPool.commonPool-worker-1
supplyAsync(io) ran on pool-1-thread-1
cached value, isDone = true
e completed exceptionally? true
common pool parallelism = 10
```

Bina executor wale methods **`ForkJoinPool.commonPool()`** pe chalte hain ([chapter 7](#/topic/mt-07)). Uski parallelism default `availableProcessors() - 1` hai: yahan 11 cores pe 10, aur 2-CPU container mein sirf 1. Ye pool poori JVM mein shared hai: parallel streams, tumhare CF, aur libraries sab isi ko use karte hain. Uske threads daemon hain, toh JVM unke kaam ka intezaar kiye bina exit kar sakti hai. `join()` `get()` jaisa hi hai, bas checked exception nahi phenkta (detail error handling mein).

::: note
Java 25 ke source mein CF ka default executor seedha common pool hai (parallelism 0 configure ho toh use 2 kar deta hai). Purane JDKs (jaise 17, 21) mein agar common pool ki parallelism 1 ho (2-CPU pod), toh CF bina executor wale async tasks ke liye **har task pe naya thread** banata tha. Upgrade ke baad 2-CPU pods pe behaviour badal sakta hai; behtar hai ki I/O ke liye apna executor do aur ye sawaal hi na uthe.
:::

`completedFuture(v)` aur `failedFuture(ex)` (Java 9) bina thread ke ready futures dete hain: cache hit, validation failure, ya tests mein mock async service.

### Manual completion: `complete` aur `completeExceptionally`

`new CompletableFuture<>()` ek khali "promise" hai. Jo bhi code result jaanta hai, woh `complete(value)` ya `completeExceptionally(ex)` call karta hai. Sabse common use: purani callback-style API ko CF mein badalna.

```java
import java.util.concurrent.*;
import java.util.function.*;

public class ManualComplete {
    // A legacy callback-style client (think: an old SDK or a message listener)
    static void fetchRate(String currency, Consumer<Double> onSuccess, Consumer<Throwable> onError) {
        new Thread(() -> {
            try {
                Thread.sleep(100);
                if (currency.equals("XYZ")) onError.accept(new IllegalArgumentException("unknown currency " + currency));
                else onSuccess.accept(83.2);
            } catch (InterruptedException e) {
                onError.accept(e);
            }
        }, "sdk-callback").start();
    }

    // Adapter: callback API -> CompletableFuture
    static CompletableFuture<Double> rate(String currency) {
        CompletableFuture<Double> cf = new CompletableFuture<>();
        fetchRate(currency, cf::complete, cf::completeExceptionally);
        return cf;
    }

    public static void main(String[] args) {
        System.out.println("USD -> " + rate("USD").join());
        double r = rate("XYZ").exceptionally(ex -> {
            System.out.println("failed: " + ex);
            return -1.0;
        }).join();
        System.out.println("XYZ -> " + r);

        CompletableFuture<String> f = new CompletableFuture<>();
        System.out.println("first complete(\"A\")  returned " + f.complete("A"));
        System.out.println("second complete(\"B\") returned " + f.complete("B"));
        System.out.println("value = " + f.join());
    }
}
```

```text
USD -> 83.2
failed: java.lang.IllegalArgumentException: unknown currency XYZ
XYZ -> -1.0
first complete("A")  returned true
second complete("B") returned false
value = A
```

Rule: **pehla completion jeetta hai**. Baad ke `complete`, `completeExceptionally`, `cancel` sab `false` return karte hain aur kuch nahi badalte. Isi se timeouts kaam karte hain: timeout aur asli result mein jo pehle aaye. Real use: Kafka/JMS pe request-reply (correlation id → pending CF ka map, reply listener `complete` kare), WebSocket ack ka intezaar, ya tests. `obtrudeValue`/`obtrudeException` result zabardasti overwrite karte hain; inhe app code mein mat chhuo.

## Transformations: `thenApply`, `thenCompose`, `thenAccept`, `thenRun`

Har method ek naya CF return karta hai jo pichhle stage ke complete hone pe chalta hai. Naam se pata chalta hai kaunsa functional interface lagega:

| Method | Input | Return | Naya stage |
|---|---|---|---|
| `thenApply(Function<T,U>)` | value | `U` | `CompletableFuture<U>` (map) |
| `thenCompose(Function<T, CompletionStage<U>>)` | value | ek aur future | `CompletableFuture<U>` (flatMap) |
| `thenAccept(Consumer<T>)` | value | kuch nahi | `CompletableFuture<Void>` |
| `thenRun(Runnable)` | kuch nahi | kuch nahi | `CompletableFuture<Void>` |

### `thenApply` (map) vs `thenCompose` (flatMap)

Analogy `Optional`/`Stream` wali hai. `thenApply` ka function **plain value** return karta hai. Agar function khud ek async call hai jo **future** return karti hai, toh `thenApply` future ke andar future bana dega. `thenCompose` use "flatten" karta hai:

```java
import java.util.*;
import java.util.concurrent.*;

public class ComposeDemo {
    record User(long id, String name) {}
    record Order(long id, double amount) {}

    static CompletableFuture<User> findUser(long id) {                   // async call #1
        return CompletableFuture.supplyAsync(() -> new User(id, "Asha"));
    }

    static CompletableFuture<List<Order>> findOrders(User user) {         // async call #2, needs the User
        return CompletableFuture.supplyAsync(() -> List.of(new Order(1, 499.0), new Order(2, 1299.0)));
    }

    public static void main(String[] args) {
        // thenApply + a function that itself returns a future = future inside a future
        CompletableFuture<CompletableFuture<List<Order>>> nested =
                findUser(7).thenApply(ComposeDemo::findOrders);

        // thenCompose flattens it: "when the user arrives, start the next async call and wait for THAT"
        CompletableFuture<List<Order>> orders = findUser(7).thenCompose(ComposeDemo::findOrders);

        orders.thenApply(list -> list.stream().mapToDouble(Order::amount).sum())   // map: List<Order> -> Double
              .thenAccept(total -> System.out.println("total = " + total))          // consume the value
              .thenRun(() -> System.out.println("pipeline finished"))               // no input, no output
              .join();

        System.out.println("nested.join() is a " + nested.join().getClass().getSimpleName());
        System.out.println("nested.join().join() = " + nested.join().join());
    }
}
```

```text
total = 1798.0
pipeline finished
nested.join() is a CompletableFuture
nested.join().join() = [Order[id=1, amount=499.0], Order[id=2, amount=1299.0]]
```

Agar tum `thenApply` likh ke type `CompletableFuture<List<Order>>` maango, toh compiler pakad leta hai:

```java nocheck
CompletableFuture<List<Order>> orders = findUser(7).thenApply(ComposeError::findOrders);
```

```text
ComposeError.java:11: error: incompatible types: inference variable U has incompatible bounds
        CompletableFuture<List<Order>> orders = findUser(7).thenApply(ComposeError::findOrders);
                                                                     ^
    equality constraints: List<Order>
    lower bounds: CompletableFuture<List<Order>>
```

Yaad rakhne ka tareeka: **function future return kare toh `thenCompose`, value return kare toh `thenApply`**. `var` use kiya toh compiler nahi pakdega, aur galti runtime pe dikhegi (Trap 2).

### Sequential vs parallel: compose galat jagah mat lagao

`thenCompose` tab hai jab doosri call ko pehli ka result **chahiye** (user → uske orders). Agar calls independent hain (price aur discount), toh unhe compose chain mein daalne se latency jud jaati hai. Mere run mein 300 ms + 200 ms ki do calls: `fetchPrice().thenCompose(p -> fetchDiscount()...)` ~517 ms, jabki dono pehle start karke `thenCombine` ~301 ms. Rule: **independent calls pehle start karo, phir jodo.**

## Combining: `thenCombine`, `allOf`, `anyOf`

```java
import java.util.*;
import java.util.concurrent.*;

public class CombineDemo {
    static final ExecutorService POOL = Executors.newFixedThreadPool(4);

    static CompletableFuture<Integer> fetch(int value, long delayMs) {    // a fake remote call
        return CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            return value;
        }, POOL);
    }

    static long since(long t0) { return (System.nanoTime() - t0) / 1_000_000; }

    public static void main(String[] args) {
        // thenCombine: exactly two independent futures -> one value
        long t0 = System.nanoTime();
        CompletableFuture<Integer> price = fetch(1000, 300);
        CompletableFuture<Integer> discount = fetch(150, 200);
        int payable = price.thenCombine(discount, (p, d) -> p - d).join();
        System.out.println("thenCombine -> " + payable + " in ~" + since(t0) + " ms");

        // allOf: N futures. It returns CompletableFuture<Void>, so collect the results yourself.
        t0 = System.nanoTime();
        List<CompletableFuture<Integer>> stock = List.of(fetch(5, 100), fetch(0, 250), fetch(12, 150));
        CompletableFuture<List<Integer>> all = CompletableFuture
                .allOf(stock.toArray(new CompletableFuture[0]))
                .thenApply(v -> stock.stream().map(CompletableFuture::join).toList()); // join cannot block here
        System.out.println("allOf -> " + all.join() + " in ~" + since(t0) + " ms");

        // anyOf: the first future to complete wins; the result type is Object
        t0 = System.nanoTime();
        CompletableFuture<Object> fastest = CompletableFuture.anyOf(fetch(1, 300), fetch(2, 50));
        System.out.println("anyOf -> mirror-" + fastest.join() + " in ~" + since(t0) + " ms");
        POOL.shutdown();
    }
}
```

Sample output (timings thode upar-neeche):

```text
thenCombine -> 850 in ~308 ms
allOf -> [5, 0, 12] in ~252 ms
anyOf -> mirror-2 in ~60 ms
```

- **`thenCombine(other, BiFunction)`**: do independent futures, dono complete hone pe ek value. Total time = sabse slow wali call (~300 ms), sum nahi. Side-effect wale cousins: `thenAcceptBoth`, `runAfterBoth`.
- **`allOf(cfs...)`** `CompletableFuture<Void>` return karta hai, results nahi. Pattern: `allOf(...).thenApply(v -> list.stream().map(CompletableFuture::join).toList())`. Yahan `join()` block nahi karta, kyunki `allOf` complete hone ka matlab sab complete hain. Javadoc: koi bhi future exceptionally complete hua toh `allOf` bhi `CompletionException` ke saath fail hota hai, **par saare futures ke khatam hone ke baad**; ye fail-fast nahi hai (Trap 3).
- **`anyOf(cfs...)`** `CompletableFuture<Object>` deta hai (cast karna padta hai) aur **pehle completion** se complete hota hai, chahe woh failure ho. Baaki futures cancel nahi hote, chalte rehte hain. Do stages ke liye `applyToEither`/`acceptEither` hain.

## Callback kaun sa thread chalata hai

Interview ka favourite aur production bugs ka source. Ek demo jo har step ka thread print karta hai:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class WhichThread {
    static void log(String step) {
        System.out.printf("%-38s -> %s%n", step, Thread.currentThread().getName());
    }

    public static void main(String[] args) {
        AtomicInteger n = new AtomicInteger();
        ExecutorService io = Executors.newFixedThreadPool(2, r -> new Thread(r, "io-" + n.incrementAndGet()));

        CompletableFuture<String> f = CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(200);                       // still running when the callbacks below are attached
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            log("supplyAsync(io)");
            return "data";
        }, io);

        CompletableFuture<String> a = f.thenApply(s -> { log("thenApply, attached early"); return s; });
        CompletableFuture<String> b = f.thenApplyAsync(s -> { log("thenApplyAsync"); return s; });
        CompletableFuture<String> c = f.thenApplyAsync(s -> { log("thenApplyAsync(io)"); return s; }, io);
        CompletableFuture.allOf(a, b, c).join();

        // f is already complete now: a non-async callback runs right here, on the caller
        f.thenApply(s -> { log("thenApply, attached after completion"); return s; });

        CompletableFuture<String> t = new CompletableFuture<String>()
                .orTimeout(100, TimeUnit.MILLISECONDS);   // nobody completes it, so the timeout fires
        t.exceptionally(ex -> { log("exceptionally after orTimeout"); return "x"; }).join();
        io.shutdown();
    }
}
```

Sample output (ek run):

```text
supplyAsync(io)                        -> io-1
thenApplyAsync(io)                     -> io-2
thenApply, attached early              -> io-2
thenApplyAsync                         -> ForkJoinPool.commonPool-worker-1
thenApply, attached after completion   -> main
exceptionally after orTimeout          -> ForkJoinPool.commonPool-delayScheduler
```

Paanch runs mein "attached early" wala `thenApply` 2 baar `io-1` pe chala (jisne `f` complete kiya) aur 3 baar `io-2` pe. `io-2` apna `thenApplyAsync(io)` callback khatam karke `f` ke baaki pending callbacks bhi "help" karke chala sakta hai; `io-1` aur `io-2` mein jo pehle pahunche, wahi chalata hai. Javadoc ki exact line: non-async callbacks "may be performed by the thread that completes the current CompletableFuture, or by any other caller of a completion method". Trap 1 mein `join()` karne wala `main` thread bhi callback chalata dikhega.

| Method | Future abhi pending hai | Future pehle se complete hai |
|---|---|---|
| `thenApply(fn)` | Jo thread future complete kare, ya koi aur thread jo us waqt completion process kar raha ho (`join()` karne wala bhi) | Caller thread, `thenApply` call ke andar hi |
| `thenApplyAsync(fn)` | `ForkJoinPool.commonPool()` | `ForkJoinPool.commonPool()` |
| `thenApplyAsync(fn, ex)` | `ex` | `ex` |

Yahi rule `thenAccept`/`thenRun`/`thenCompose`/`exceptionally`/`handle`/`whenComplete` aur unke `Async` versions pe hai. Practical matlab:

- Non-async callback **kisi aur ke thread** pe chalta hai. Future HTTP client ke internal thread, Netty event loop ya Kafka callback thread ne complete kiya, toh tumhara heavy `thenApply` (JSON parse, DB call) **usi thread ko** block karega.
- `orTimeout`/`completeOnTimeout` fire hone pe non-async callbacks **delay scheduler thread** pe chalte hain (Java 25 output mein `ForkJoinPool.commonPool-delayScheduler`; Java 17/21 mein ek alag daemon thread `CompletableFutureDelayScheduler`). Ye ek akela thread saare timeouts handle karta hai, use block mat karo.

::: tip
Rule of thumb: **sasta transformation → non-async; blocking ya heavy kaam → `xxxAsync(fn, executor)`**. Bina executor wala `xxxAsync` har baar common pool pe hop karta hai, jo I/O ke liye galat jagah hai.
:::

::: interview
"`thenApply` aur `thenApplyAsync` mein kya farak hai?" ka crisp jawab: "Function same hai, farak thread ka hai. `thenApplyAsync(fn)` callback ko common pool pe submit karta hai, `thenApplyAsync(fn, ex)` diye gaye executor pe. `thenApply` koi guarantee nahi deta: future pending ho toh aam taur pe complete karne wala thread chalata hai (ya koi aur thread jo completion help kare), aur already complete ho toh caller thread khud. Isliye heavy ya blocking callback hamesha apne executor ke saath `Async` variant mein."
:::

## Error handling

### Exception kaise propagate hota hai

Kisi stage ka function exception phenke, toh woh stage exceptionally complete hota hai, aur **har dependent stage apna function skip karke** fail ho jaata hai, jab tak koi `exceptionally`/`handle` use pakad na le. Ye `try` block jaisa hai: exception ke baad ki lines nahi chalti, seedha `catch` pe jaate ho.

Wrapping ka rule (`CompletionStage` ka Javadoc): stage ka computation exception phenke toh dependent stages **`CompletionException`** ke saath complete hote hain jiska cause asli exception hai. `supplyAsync` ka supplier phenke toh bhi wrap hota hai. Par jis future ko tumne khud `completeExceptionally(ex)` kiya, uspe directly laga handler **raw** `ex` dekhta hai:

```java
import java.util.concurrent.*;

public class WrapDemo {
    static Throwable unwrap(Throwable ex) {                // peel CompletionException / ExecutionException
        while ((ex instanceof CompletionException || ex instanceof ExecutionException) && ex.getCause() != null) {
            ex = ex.getCause();
        }
        return ex;
    }

    public static void main(String[] args) {
        CompletableFuture<String> source = new CompletableFuture<>();
        CompletableFuture<String> direct = source.exceptionally(ex -> "direct    : " + ex.getClass().getSimpleName());
        CompletableFuture<String> downstream = source.thenApply(String::toUpperCase)
                .exceptionally(ex -> "downstream: " + ex.getClass().getSimpleName()
                        + " -> unwrap = " + unwrap(ex).getClass().getSimpleName());

        source.completeExceptionally(new IllegalArgumentException("bad input"));
        System.out.println(direct.join());
        System.out.println(downstream.join());
    }
}
```

```text
direct    : IllegalArgumentException
downstream: CompletionException -> unwrap = IllegalArgumentException
```

Isiliye handler mein `ex instanceof TimeoutException` jaisa check seedha mat likho; pehle unwrap karo. Ye `unwrap` helper har project mein ek baar likh ke rakh lo.

### `exceptionally`, `handle`, `whenComplete`

```java
import java.util.concurrent.*;

public class ErrorDemo {
    static int loadStock() {
        throw new IllegalStateException("inventory service down");
    }

    public static void main(String[] args) throws InterruptedException {
        CompletableFuture<Integer> stock = CompletableFuture.supplyAsync(ErrorDemo::loadStock);

        // exceptionally = catch: runs only on failure, returns a replacement value
        int a = stock.exceptionally(ex -> {
            System.out.println("exceptionally got  : " + ex);
            return 0;
        }).join();
        System.out.println("after exceptionally: " + a);

        // handle = try/catch that always runs: (result, exception) -> new value
        String b = stock.handle((units, ex) -> ex == null ? units + " units" : "unknown (" + ex.getCause().getMessage() + ")")
                        .join();
        System.out.println("after handle       : " + b);

        // whenComplete = finally: observes (result, exception), does NOT change the outcome
        CompletableFuture<Integer> logged = stock.whenComplete((units, ex) ->
                System.out.println("whenComplete saw   : units=" + units + ", ex=" + ex.getClass().getSimpleName()));

        try {
            logged.join();                                  // unchecked
        } catch (CompletionException e) {
            System.out.println("join() threw       : " + e.getClass().getSimpleName() + ", cause = " + e.getCause());
        }
        try {
            logged.get();                                   // checked: ExecutionException, InterruptedException
        } catch (ExecutionException e) {
            System.out.println("get() threw        : " + e.getClass().getSimpleName() + ", cause = " + e.getCause());
        }
    }
}
```

```text
exceptionally got  : java.util.concurrent.CompletionException: java.lang.IllegalStateException: inventory service down
after exceptionally: 0
after handle       : unknown (inventory service down)
whenComplete saw   : units=null, ex=CompletionException
join() threw       : CompletionException, cause = java.lang.IllegalStateException: inventory service down
get() threw        : ExecutionException, cause = java.lang.IllegalStateException: inventory service down
```

| Method | Kab chalta hai | Signature | Result badalta hai? | Analogy |
|---|---|---|---|---|
| `exceptionally(fn)` | Sirf failure pe | `Throwable -> T` | Haan: replacement value | `catch` |
| `handle(fn)` | Hamesha | `(T, Throwable) -> U` | Haan: kuch bhi naya, type bhi badal sakta hai | `try/catch` jo value return kare |
| `whenComplete(action)` | Hamesha | `(T, Throwable) -> void` | Nahi: wahi result/exception aage jaata hai | `finally` (logging, metrics) |

Do details: `handle`/`whenComplete` mein success pe `ex == null` hota hai aur result `null` bhi ho sakta hai, toh hamesha `ex == null` check karo, result ka nahi. Aur `whenComplete` ka action khud exception phenke, toh success wala result us exception se fail ho jaata hai; source pehle se failed ho toh source ka exception hi aage jaata hai.

Java 12 ne `exceptionallyCompose` diya: fallback khud async ho, jaise primary fail hone pe replica call karo, `primary().exceptionallyCompose(ex -> replica())`. Saath mein `exceptionallyAsync` bhi aaya.

### `join` vs `get` vs `getNow`

| Method | Block karta hai? | Failure pe | Interrupt |
|---|---|---|---|
| `get()` / `get(timeout, unit)` | Haan | `ExecutionException` (checked), cause = asli exception; timeout pe `TimeoutException` | Responsive: `InterruptedException` |
| `join()` | Haan | `CompletionException` (unchecked) | **Ignore karta hai**, wait karta rehta hai (Trap 7) |
| `getNow(default)` | Nahi | `CompletionException` | – |
| `resultNow()` / `exceptionNow()` / `state()` (Java 19, `Future` pe) | Nahi | Complete na ho ya galat state ho toh `IllegalStateException` | – |

Cancelled future pe `get` aur `join` dono `CancellationException` phenkte hain. Lambdas ke andar `join()` comfortable hai (checked exception nahi), par blocking dono hain. `allOf` ke baad wale `join` ko chhod ke, callback ke andar dono se bacho.

`Supplier` checked exception nahi phenk sakta. Lambda ke andar `IOException` ya `InterruptedException` ko wrap karo (`throw new CompletionException(e)` ya `UncheckedIOException`). `CompletionException` khud phenko toh CF use dobara wrap nahi karta.

## Timeouts aur cancellation

```java
import java.util.concurrent.*;

public class TimeoutCancel {
    static final long START = System.nanoTime();

    static void log(String msg) {
        System.out.printf("%4d ms  %s%n", (System.nanoTime() - START) / 1_000_000, msg);
    }

    static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            log("  (interrupted!)");
            throw new CompletionException(e);
        }
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(3);

        // 1. orTimeout: fail with TimeoutException if not done in time
        CompletableFuture<String> slow = CompletableFuture.supplyAsync(() -> {
            sleep(600);
            log("slow task finished anyway");
            return "data";
        }, pool).orTimeout(200, TimeUnit.MILLISECONDS);
        try {
            slow.join();
        } catch (CompletionException e) {
            log("orTimeout -> " + e.getCause());
        }

        // 2. completeOnTimeout: use a default value if not done in time
        String rate = CompletableFuture.supplyAsync(() -> { sleep(600); return "live rate"; }, pool)
                .completeOnTimeout("cached rate", 200, TimeUnit.MILLISECONDS)
                .join();
        log("completeOnTimeout -> " + rate);

        // 3. cancel(true): the future is cancelled, the running task is not
        CompletableFuture<Void> job = CompletableFuture.runAsync(() -> {
            for (int i = 1; i <= 4; i++) {
                sleep(100);
                log("job step " + i + " (interrupted flag = " + Thread.currentThread().isInterrupted() + ")");
            }
        }, pool);
        Thread.sleep(150);
        log("cancel(true) returned " + job.cancel(true) + ", isCancelled = " + job.isCancelled());
        try {
            job.join();
        } catch (CancellationException e) {
            log("join() -> CancellationException");
        }
        pool.shutdown();
        pool.awaitTermination(2, TimeUnit.SECONDS);
        log("pool terminated");
    }
}
```

Sample output:

```text
 208 ms  orTimeout -> java.util.concurrent.TimeoutException
 423 ms  completeOnTimeout -> cached rate
 535 ms  job step 1 (interrupted flag = false)
 584 ms  cancel(true) returned true, isCancelled = true
 584 ms  join() -> CancellationException
 604 ms  slow task finished anyway
 645 ms  job step 2 (interrupted flag = false)
 752 ms  job step 3 (interrupted flag = false)
 862 ms  job step 4 (interrupted flag = false)
 863 ms  pool terminated
```

- **`orTimeout(t, unit)`** (Java 9): time pe complete na ho toh future `TimeoutException` se fail. Dependents ko woh `CompletionException` mein wrapped milta hai.
- **`completeOnTimeout(value, t, unit)`** (Java 9): time pe complete na ho toh default value se complete. "Cached rate dikha do" jaisi graceful degradation.
- Dono **usi future ko** modify karke `this` return karte hain, naya stage nahi banate.
- **`get(timeout, unit)` alag cheez hai**: sirf caller ka intezaar khatam karta hai. Future pending rehta hai aur uske dependents ko timeout ka pata nahi chalta. `orTimeout` future ko hi complete kar deta hai, toh poori chain ko pata chalta hai.

**Cancellation ki limit**: output dekho. `cancel(true)` ne `true` return kiya aur `join()` ne `CancellationException` phenka, par task ke chaaron steps chale aur interrupt flag `false` raha. Javadoc: `mayInterruptIfRunning` "has no effect in this implementation because interrupts are not used to control processing". CF ko pata hi nahi ki uski value kaunsa thread compute kar raha hai, toh `cancel` bas `completeExceptionally(new CancellationException())` hai. Timeout ka bhi yahi haal hai: "slow task finished anyway" 604 ms pe aaya.

::: warn
CF mein timeout aur cancel ka matlab "intezaar khatam" hai, "kaam band" nahi. Timeout ke baad bhi task ke side effects (payment, email, DB write) ho sakte hain, toh downstream calls **idempotent** rakho aur unka apna client-side timeout lagao (Trap 6).
:::

Do aur baatein:

1. Cancel **upstream propagate nahi hota**: dependent cancel karne se source cancel nahi hota. Source cancel ho toh dependents `CompletionException` (cause `CancellationException`) se fail hote hain.
2. Task sach mein rokna ho toh: task ke andar cooperative check (volatile flag ya interrupt + `ExecutorService.submit` ka `Future`, jiska `cancel(true)` thread interrupt karta hai), ya structured concurrency, jo failure/timeout pe baaki subtasks ko interrupt karta hai.

## Realistic example: product page, teen services

Product page ko price, stock aur reviews chahiye. Requirements: teeno parallel, I/O apne executor pe; price **mandatory** (300 ms timeout, koi fallback nahi); stock optional (300 ms ke baad "unknown"); reviews optional (fail ho toh empty); poore page ka budget 500 ms.

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class ProductPage {
    record Price(double amount) {}
    record Stock(int units) {}                          // units = -1 means "unknown right now"
    record Reviews(double rating, int count) {}
    record Page(String sku, Price price, Stock stock, Reviews reviews) {}

    static final long START = System.nanoTime();

    static void log(String msg) {
        System.out.printf("%4d ms [%s] %s%n", (System.nanoTime() - START) / 1_000_000,
                Thread.currentThread().getName(), msg);
    }

    static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new CompletionException(e);
        }
    }

    static Throwable unwrap(Throwable ex) {
        return (ex instanceof CompletionException && ex.getCause() != null) ? ex.getCause() : ex;
    }

    // Three fake downstream services with different behaviour
    static Price priceService(String sku, long latencyMs) { sleep(latencyMs); return new Price(1499.0); }
    static Stock stockService(String sku) { sleep(900); return new Stock(7); }              // too slow today
    static Reviews reviewService(String sku) {
        sleep(80);
        throw new IllegalStateException("reviews returned 503");                            // failing today
    }

    static CompletableFuture<Page> loadPage(String sku, long priceLatencyMs, ExecutorService io) {
        CompletableFuture<Price> price = CompletableFuture
                .supplyAsync(() -> priceService(sku, priceLatencyMs), io)
                .orTimeout(300, TimeUnit.MILLISECONDS);                          // mandatory: no fallback

        CompletableFuture<Stock> stock = CompletableFuture
                .supplyAsync(() -> stockService(sku), io)
                .completeOnTimeout(new Stock(-1), 300, TimeUnit.MILLISECONDS);   // optional: degrade

        CompletableFuture<Reviews> reviews = CompletableFuture
                .supplyAsync(() -> reviewService(sku), io)
                .exceptionally(ex -> {                                           // optional: degrade
                    log("reviews fallback, cause: " + unwrap(ex).getMessage());
                    return new Reviews(0, 0);
                });

        return CompletableFuture.allOf(price, stock, reviews)
                .thenApply(v -> new Page(sku, price.join(), stock.join(), reviews.join()))
                .orTimeout(500, TimeUnit.MILLISECONDS);                          // overall budget
    }

    public static void main(String[] args) {
        AtomicInteger n = new AtomicInteger();
        ExecutorService io = Executors.newFixedThreadPool(16, r -> {
            Thread t = new Thread(r, "io-" + n.incrementAndGet());
            t.setDaemon(true);                           // leftover slow calls must not keep the JVM alive
            return t;
        });

        try {
            log("page = " + loadPage("sku-42", 120, io).join());
        } catch (CompletionException e) {
            log("page failed: " + unwrap(e));
        }

        try {                                            // now the mandatory price call is slow too
            log("page = " + loadPage("sku-43", 1000, io).join());
        } catch (CompletionException e) {
            log("page failed: " + unwrap(e));
        }
        io.shutdownNow();
    }
}
```

Sample output (do runs mein lagbhag same):

```text
  94 ms [io-3] reviews fallback, cause: reviews returned 503
 318 ms [main] page = Page[sku=sku-42, price=Price[amount=1499.0], stock=Stock[units=-1], reviews=Reviews[rating=0.0, count=0]]
 408 ms [io-6] reviews fallback, cause: reviews returned 503
 628 ms [main] page failed: java.util.concurrent.TimeoutException
```

```mermaid
flowchart LR
    L["loadPage(sku)"] --> P["price: orTimeout 300 ms, no fallback"]
    L --> S["stock: completeOnTimeout -1 after 300 ms"]
    L --> R["reviews: exceptionally -> empty"]
    P --> A["allOf"]
    S --> A
    R --> A
    A --> T["thenApply -> Page, orTimeout 500 ms"]
```

Pehla page ~318 ms mein bana: price 120 ms pe aaya, reviews ka 503 80 ms pe fallback ban gaya, stock 300 ms pe `-1` hua. Latency = sabse slow branch ka budget, teeno ka sum nahi. Doosre page mein price slow thi: 300 ms pe uska `orTimeout` fire hua, `allOf` fail hua, aur `thenApply` skip hokar `TimeoutException` caller tak aaya. Design points:

- **Har branch ki policy alag hai**: mandatory branch pe sirf timeout; optional branches pe fallback taaki ek degraded service poora page na giraye.
- **Overall `orTimeout` safety net hai**: yahan branch timeouts pehle fire hue, par kal koi chautha call bina timeout ke jod de toh page phir bhi 500 ms pe ruk jaayega.
- `allOf` ke baad `join()` block nahi karta. `thenApply` sasta hai, toh non-async theek hai.
- Executor ke threads daemon hain aur end mein `shutdownNow()`: timeout ke baad bhi stock call 900 ms tak chalti rehti hai (CF cancel nahi karta). Production mein ye bounded pool hoga, aur downstream HTTP client ka apna connect/read timeout bhi hona chahiye, warna "timed out" calls pool ke threads ghere rakhenge.

## Pitfalls

### 1. Blocking I/O common pool pe

```java
import java.util.*;
import java.util.concurrent.*;

public class CommonPoolIo {
    static void blockingCall() {                         // e.g. a JDBC query or a REST call: 200 ms of waiting
        try {
            Thread.sleep(200);
        } catch (InterruptedException e) {
            throw new CompletionException(e);
        }
    }

    static long runAll(int tasks, Executor executor) {
        long t0 = System.nanoTime();
        List<CompletableFuture<Void>> futures = new ArrayList<>();
        for (int i = 0; i < tasks; i++) {
            futures.add(executor == null
                    ? CompletableFuture.runAsync(CommonPoolIo::blockingCall)               // common pool
                    : CompletableFuture.runAsync(CommonPoolIo::blockingCall, executor));
        }
        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
        return (System.nanoTime() - t0) / 1_000_000;
    }

    public static void main(String[] args) {
        int tasks = 40;
        System.out.println("cores = " + Runtime.getRuntime().availableProcessors()
                + ", common pool parallelism = " + ForkJoinPool.getCommonPoolParallelism());
        System.out.println(tasks + " blocking calls on the common pool : ~" + runAll(tasks, null) + " ms");
        try (ExecutorService io = Executors.newFixedThreadPool(tasks)) {
            System.out.println(tasks + " blocking calls on a 40-thread pool: ~" + runAll(tasks, io) + " ms");
        }
    }
}
```

```text
cores = 11, common pool parallelism = 10
40 blocking calls on the common pool : ~834 ms
40 blocking calls on a 40-thread pool: ~212 ms
```

10 threads, 40 calls: chaar waves, 4x latency. 2-CPU pod pe parallelism 1 hai, wahan ye aur bura hai. Aur common pool **shared** hai: tumhari slow JDBC calls parallel streams aur baaki libraries ko bhi bhookha rakhti hain. Rule: **I/O ke liye hamesha apna bounded executor pass karo** (har `xxxAsync` mein bhi), naam wale threads ke saath taaki thread dump padh sako. Java 21+ pe `Executors.newVirtualThreadPerTaskExecutor()` bhi option hai ([chapter 13](#/topic/mt-13)).

### 2. Callback ke andar `get()`/`join()`

Callback pool thread pe chalta hai. Andar kisi aur future pe block kiya toh pool ka thread atka. Bounded pool mein agar inner future ka task usi pool ki queue mein outer ke peeche hai, toh **thread starvation deadlock** (Trap 7). Chain karo: `thenCompose`, `thenCombine`.

### 3. Exceptions jo kabhi dikhte hi nahi

Raw thread ka uncaught exception kam se kam stderr pe stack trace chhaapta hai. CF exception ko future ke andar store kar leta hai; koi `join()`/`get()`/`exceptionally` na kare toh woh **chupchaap gayab** (Trap 5). Fire-and-forget CF pe bhi chain ke end mein `whenComplete((r, ex) -> { if (ex != null) log.error(...); })` ya `exceptionally` lagao.

### 4. `allOf` ka `Void`

`allOf(...).join()` se results nahi milte; original futures pe `join()` karo. Aur fail-fast nahi hai: ek future 50 ms pe fail hua, tab bhi `allOf` sabse slow future ka intezaar karta hai.

### 5. ThreadLocal context kho jaata hai

MDC trace id, security context, tenant id: sab ThreadLocal hain ([chapter 12](#/topic/mt-12)). Callback doosre thread pe chala toh woh context wahan nahi hai, aur logs mein trace id gayab. Executor ko wrap karo jo submit ke waqt context capture kare aur task ke around set/clear kare (Spring mein `TaskDecorator`), aur dhyaan rahe ki bina executor wala `xxxAsync` us wrapper ko bypass kar deta hai.

## CompletableFuture vs virtual threads vs structured concurrency

CF isliye bana tha kyunki platform threads mehenge hain: 500 ms ke intezaar ke liye ek thread block karna server pe bhaari padta tha, toh callbacks se "thread block mat karo" style aaya. Java 21 ke **virtual threads** ([chapter 13](#/topic/mt-13)) ne equation badal diya: virtual thread block hone pe carrier platform thread chhod deta hai, toh blocking code sasta hai. Wahi fan-out plain blocking code mein:

```java
import java.util.concurrent.*;

public class VirtualFanOut {
    record Page(double price, int stock) {}

    static double priceService(String sku) throws InterruptedException { Thread.sleep(120); return 1499.0; }
    static int stockService(String sku) throws InterruptedException { Thread.sleep(200); return 7; }

    public static void main(String[] args) throws Exception {
        long t0 = System.nanoTime();
        try (ExecutorService vts = Executors.newVirtualThreadPerTaskExecutor()) {
            Future<Double> price = vts.submit(() -> priceService("sku-42"));
            Future<Integer> stock = vts.submit(() -> stockService("sku-42"));
            Page page = new Page(price.get(), stock.get());      // plain blocking code, read top to bottom
            System.out.println(page + " in ~" + (System.nanoTime() - t0) / 1_000_000 + " ms");
        }
    }
}
```

```text
Page[price=1499.0, stock=7] in ~216 ms
```

Isme bhi ek kami hai: price fail ho jaaye toh stock call chalti rehti hai, aur cancellation tumhe khud likhna padta hai. **Structured concurrency** (`StructuredTaskScope`, Java 25 mein abhi **preview**, JEP 505) ye fix karta hai: subtasks ek scope mein bandhe hote hain, ek fail ho toh baaki interrupt hote hain, aur scope ke bahar koi subtask zinda nahi bachta. Chalane ke liye `java --enable-preview --source 25 ScopeDemo.java`:

```java
import java.util.concurrent.*;
import java.util.concurrent.StructuredTaskScope.*;

public class ScopeDemo {
    record Page(double price, int stock) {}

    static final long START = System.nanoTime();

    static void log(String msg) {
        System.out.printf("%4d ms  %s%n", (System.nanoTime() - START) / 1_000_000, msg);
    }

    static double priceService(String sku) throws InterruptedException {
        Thread.sleep(100);
        throw new IllegalStateException("price service 500");
    }

    static int stockService(String sku) throws InterruptedException {
        try {
            Thread.sleep(2000);
            return 7;
        } catch (InterruptedException e) {
            log("stock call interrupted: scope cancelled it");
            throw e;
        }
    }

    public static void main(String[] args) throws Exception {
        try (var scope = StructuredTaskScope.open()) {         // default: all must succeed, else fail
            Subtask<Double> price = scope.fork(() -> priceService("sku-42"));
            Subtask<Integer> stock = scope.fork(() -> stockService("sku-42"));
            scope.join();                                      // waits; throws if any subtask failed
            log("page = " + new Page(price.get(), stock.get()));
        } catch (FailedException e) {
            log("page failed: " + e.getCause());
        }
    }
}
```

```text
 108 ms  stock call interrupted: scope cancelled it
 112 ms  page failed: java.lang.IllegalStateException: price service 500
```

Price 100 ms pe fail hua aur 2 second wali stock call ~108 ms pe interrupt ho gayi. CF ke saath ye khud likhna padta. Preview API hai, toh releases ke beech badal sakti hai; Java 25 mein `StructuredTaskScope.open()` + `Joiner`s wala shape hai, aur subtasks default virtual threads pe chalte hain.

| | `CompletableFuture` | Virtual threads + blocking | Structured concurrency |
|---|---|---|---|
| Code style | Callback chain | Seedha, top to bottom | Seedha, `fork` + `join` |
| Errors | `exceptionally`/`handle`, `CompletionException` wrapping | Normal `try/catch` | `try/catch`, `FailedException` |
| Stack trace | Pool frames; caller ka path nahi dikhta (Trap 8) | Normal | Normal, subtasks scope se jude |
| Ek fail ho toh baaki | Chalte rehte hain | Chalte rehte hain, khud cancel karo | Auto interrupt |
| Cancel/timeout running task rokta hai? | Nahi | `Future.cancel(true)` interrupt karta hai | Haan (interrupt) |
| Java 25 status | Stable (Java 8 se) | Final (Java 21) | Preview |

CF ab bhi kab sahi tool hai: jab API khud CF deti hai (`HttpClient.sendAsync`, Spring Kafka ka `KafkaTemplate.send`, async DB/cache drivers); event-driven completion jahan result kisi aur event se aata hai (Kafka request-reply, WebSocket ack) aur `complete()` chahiye; ek non-blocking pipeline jisme thread hi nahi hona chahiye; aur Java 8–17 codebases. Naye request/response service code mein, Java 21+ pe virtual threads ke saath seedha blocking code aksar zyada readable hai. Interview mein yahi trade-off bolo: CF galat nahi hua, bas har jagah zaroori nahi raha. Detail [modern concurrency chapter](#/topic/java-14) aur [chapter 13](#/topic/mt-13) mein.

## Spring: `@Async` jo `CompletableFuture` return kare

Spring Boot mein fan-out ka common tareeka: client method pe `@Async`, return type `CompletableFuture`.

```java nocheck
@Configuration
@EnableAsync                                              // Boot configures an executor, but does not enable @Async
class AsyncConfig {
    @Bean
    ThreadPoolTaskExecutor ioExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(32);
        ex.setMaxPoolSize(32);
        ex.setQueueCapacity(1000);
        ex.setThreadNamePrefix("io-");
        return ex;
    }
}

@Service
class PriceClient {
    private final RestClient rest;

    PriceClient(RestClient rest) { this.rest = rest; }

    @Async("ioExecutor")                                  // runs on an io-* thread, via the proxy
    public CompletableFuture<Price> fetchPrice(String sku) {
        Price p = rest.get().uri("/prices/{sku}", sku).retrieve().body(Price.class);
        return CompletableFuture.completedFuture(p);     // just a carrier for the result
    }
}

@Service
class ProductService {
    private final PriceClient prices;
    private final StockClient stocks;

    ProductService(PriceClient prices, StockClient stocks) {
        this.prices = prices;
        this.stocks = stocks;
    }

    public ProductView load(String sku) {
        CompletableFuture<Price> price = prices.fetchPrice(sku);    // both calls start now, in parallel
        CompletableFuture<Stock> stock = stocks.fetchStock(sku);
        return price.thenCombine(stock, ProductView::new)
                    .orTimeout(500, TimeUnit.MILLISECONDS)
                    .join();                                       // the request thread waits here
    }
}
```

Rules jo interview mein poochhe jaate hain:

- `@Async` **proxy** se kaam karta hai. Same class ke andar `this.fetchPrice()` proxy bypass karta hai aur method synchronously caller thread pe chalta hai ([AOP chapter](#/topic/spring-05)). Method `public` ho aur doosre bean se call ho.
- Method ke andar `completedFuture(p)` bas result ka wrapper hai. Proxy method ko executor pe chalata hai aur caller ko **apna** future deta hai jo method khatam hone pe complete hota hai. Method exception phenke toh caller ka future exceptionally complete hota hai.
- `void` `@Async` method ka exception caller tak nahi pahunchta; woh `AsyncUncaughtExceptionHandler` ko jaata hai (default sirf log). Result ya error chahiye toh `CompletableFuture` return karo. Spring 6 mein `ListenableFuture` aur `AsyncResult` deprecated hain; CF hi standard hai.
- `@Async("ioExecutor")` se executor chuno. Boot ka default `applicationTaskExecutor` (threads `task-1`, `task-2`...) ki queue default unbounded hai, toh load pe tasks queue mein lambe intezaar karte hain. `spring.threads.virtual.enabled=true` pe Boot ka auto-configured executor virtual threads use karta hai.
- Caller ke `thenApply` callbacks `io-*` thread pe chalenge (pitfall: wahan heavy kaam). MDC/trace context ke liye executor pe `TaskDecorator`. Detail [caching & @Async chapter](#/topic/spring-16) mein.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Concurrent outputs mere runs ke samples hain, guarantee nahi.

### Trap 1: callbacks ka order aur thread

```java
import java.util.concurrent.*;

public class CfTrap1 {
    public static void main(String[] args) {
        CompletableFuture<String> f = CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            return "data";
        });
        f.thenAccept(s -> System.out.println("A " + s + " on " + Thread.currentThread().getName()));
        f.thenAccept(s -> System.out.println("B " + s + " on " + Thread.currentThread().getName()));
        System.out.println("main got " + f.join());
    }
}
```

**Answer: A aur B ka order guaranteed nahi, aur thread bhi nahi.** Mere 12 runs mein 8 baar A pehle aur 4 baar B pehle. Har run mein A `main` pe chala aur B pool thread pe:

```text
A data on main
B data on ForkJoinPool.commonPool-worker-1
main got data
```

`join()` karne wala thread jaagne ke baad pending callbacks chalane mein help karta hai (JDK source mein `waitingGet` end mein `postComplete()` call karta hai). Registration order pe kabhi bharosa mat karo; order chahiye toh ek hi chain banao: `f.thenAccept(A).thenRun(B)`. Aur pool threads daemon hain: `main` jaldi exit kare toh pending callbacks ka output aaye hi na, ye bhi possible hai.

### Trap 2: `var` aur `thenApply`

```java
import java.util.concurrent.*;

public class CfTrap2 {
    static CompletableFuture<Integer> fetchScore(String user) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            return user.length() * 10;
        });
    }

    public static void main(String[] args) {
        var result = CompletableFuture.supplyAsync(() -> "aarav")
                .thenApply(CfTrap2::fetchScore)
                .join();
        System.out.println("score = " + result);
    }
}
```

**Answer: `score = java.util.concurrent.CompletableFuture@79ad8b2f[Not completed]`** (hash har run mein alag). `thenApply` + future return karne wala function = `CompletableFuture<CompletableFuture<Integer>>`. `join()` ne bahar wala future khola; andar wala abhi 100 ms ke sleep mein tha. `var` ne compile error chhupa diya. Fix: `thenCompose(CfTrap2::fetchScore)`, output `score = 50`.

### Trap 3: `allOf` mein ek failure

```java
import java.util.concurrent.*;

public class CfTrap3 {
    static final long START = System.nanoTime();

    static CompletableFuture<String> call(String name, long ms, boolean fail) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(ms);
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            if (fail) throw new IllegalStateException(name + " failed");
            return name;
        });
    }

    public static void main(String[] args) {
        CompletableFuture<String> a = call("a", 500, false);
        CompletableFuture<String> b = call("b", 50, true);
        CompletableFuture<String> c = call("c", 200, false);
        try {
            CompletableFuture.allOf(a, b, c).join();
        } catch (CompletionException e) {
            System.out.println("allOf failed after ~" + (System.nanoTime() - START) / 1_000_000 + " ms: " + e.getCause());
        }
        System.out.println("a = " + a.join() + ", c = " + c.join());
    }
}
```

**Answer:**

```text
allOf failed after ~512 ms: java.lang.IllegalStateException: b failed
a = a, c = c
```

Do surprises: `b` 50 ms pe fail hua par `allOf` ~500 ms tak ruka (fail-fast nahi, sab ke khatam hone ka intezaar), aur `a`, `c` ke results theek-thaak available hain. Partial results chahiye toh `allOf` se **pehle** har future pe `exceptionally`/`handle` lagao, jaise product page mein kiya. Fail-fast chahiye toh structured concurrency, ya har future pe `whenComplete` jo failure pe ek result future ko turant `completeExceptionally` kare.

### Trap 4: `exceptionally` kahan lagaya

```java
import java.util.concurrent.*;

public class CfTrap4 {
    public static void main(String[] args) {
        CompletableFuture<Integer> qty = CompletableFuture.supplyAsync(() -> Integer.parseInt("1O")); // letter O, not zero

        int r1 = qty.thenApply(n -> n * 10).exceptionally(ex -> -1).join();
        int r2 = qty.exceptionally(ex -> -1).thenApply(n -> n * 10).join();

        System.out.println("r1 = " + r1 + ", r2 = " + r2);
    }
}
```

**Answer: `r1 = -1, r2 = -10`.** `r1` mein `thenApply` skip hua aur end ka `exceptionally` ne -1 diya. `r2` mein `exceptionally` ne pehle hi recover karke -1 diya, aur phir `thenApply` ne use 10 se multiply kiya. Ye `try/catch` jaisa hai: `catch` kahan hai, wahi decide karta hai ki baad ka code chalega ya nahi.

### Trap 5: exception kahan gaya?

```java
import java.util.concurrent.*;

public class CfTrap5 {
    public static void main(String[] args) throws Exception {
        CompletableFuture.runAsync(() -> {
            throw new IllegalStateException("email service down");
        });
        CompletableFuture.supplyAsync(() -> 10 / 0)
                .thenAccept(x -> System.out.println("result = " + x));

        Thread plain = new Thread(() -> {
            throw new IllegalStateException("plain thread failed");
        }, "plain");
        plain.start();
        plain.join();

        Thread.sleep(300);
        System.out.println("main done");
    }
}
```

**Answer:**

```text
Exception in thread "plain" java.lang.IllegalStateException: plain thread failed
	at CfTrap5.lambda$main$3(CfTrap5.java:12)
	at java.base/java.lang.Thread.run(Thread.java:1474)
main done
```

Do CF failures ka **koi nishaan nahi**. CF exception ko future mein store karta hai, uncaught exception handler tak jaane hi nahi deta; aur kisi ne result nahi dekha. Production mein yahi "email kabhi gaya hi nahi aur log mein kuch nahi" wala bug hai. Fix: chain ke end mein `whenComplete`/`exceptionally` se log karo, ya future return karke caller ko handle karne do.

### Trap 6: timeout ke baad payment

```java
import java.util.concurrent.*;

public class CfTrap6 {
    public static void main(String[] args) throws Exception {
        CompletableFuture<String> payment = CompletableFuture.supplyAsync(() -> {
            try {
                Thread.sleep(500);                             // slow payment gateway
            } catch (InterruptedException e) {
                throw new CompletionException(e);
            }
            System.out.println("gateway: payment captured");
            return "txn-981";
        }).orTimeout(100, TimeUnit.MILLISECONDS);

        try {
            payment.join();
        } catch (CompletionException e) {
            System.out.println("checkout: timed out (" + e.getCause() + "), telling user it failed");
        }
        Thread.sleep(700);                                     // keep the JVM alive to see what happens
    }
}
```

**Answer:**

```text
checkout: timed out (java.util.concurrent.TimeoutException), telling user it failed
gateway: payment captured
```

User ko "failed" bola, par paisa kat gaya. `orTimeout` sirf future ko complete karta hai, running task ko rokta nahi. Fix: payment call ka apna client-side timeout, idempotency key taaki retry double charge na kare, aur "timed out" ko "unknown" status maan ke reconcile karo (status poll ya webhook).

### Trap 7: single-thread pool mein nested `join`

```java
import java.util.concurrent.*;

public class CfTrap7 {
    public static void main(String[] args) throws Exception {
        ExecutorService single = Executors.newFixedThreadPool(1, r -> {
            Thread t = new Thread(r, "only-worker");
            t.setDaemon(true);                                  // so the stuck worker cannot keep the JVM alive
            return t;
        });

        CompletableFuture<String> outer = CompletableFuture.supplyAsync(() -> {
            CompletableFuture<String> inner = CompletableFuture.supplyAsync(() -> "inner", single);
            return "outer + " + inner.join();                  // waits for a task queued behind itself
        }, single);

        try {
            System.out.println(outer.get(1, TimeUnit.SECONDS));
        } catch (TimeoutException e) {
            System.out.println("no result after 1 s");
        }
        single.shutdownNow();                                   // interrupts only-worker ...
        Thread.sleep(200);
        System.out.println("outer done? " + outer.isDone());    // ... but join() ignores interrupts
    }
}
```

**Answer:**

```text
no result after 1 s
outer done? false
```

**Thread starvation deadlock**: pool ka akela thread `outer` chala raha hai aur `inner` ka wait kar raha hai, jabki `inner` queue mein usi thread ka wait kar raha hai. Bade pool mein bhi load pe yahi hota hai jab saare threads nested joins pe atke hon. Bonus: `shutdownNow()` ka interrupt bhi kaam nahi aaya, kyunki `join()` interrupt ignore karta hai. Daemon thread na hota toh JVM kabhi exit nahi karti. Fix: `thenCompose` se chain karo, ya inner kaam alag pool pe.

### Trap 8: `whenComplete` ne recover kiya?

```java
import java.util.concurrent.*;

public class CfTrap8 {
    public static void main(String[] args) {
        int value = CompletableFuture.supplyAsync(() -> 100 / 0)
                .whenComplete((r, ex) -> System.out.println("logged: " + ex))
                .join();
        System.out.println("value = " + value);
    }
}
```

**Answer: log chhapta hai, phir `main` crash; `value = ` kabhi nahi chhapta.**

```text
logged: java.util.concurrent.CompletionException: java.lang.ArithmeticException: / by zero
Exception in thread "main" java.util.concurrent.CompletionException: java.lang.ArithmeticException: / by zero
	at java.base/java.util.concurrent.CompletableFuture.wrapInCompletionException(CompletableFuture.java:323)
	at java.base/java.util.concurrent.CompletableFuture.encodeThrowable(CompletableFuture.java:359)
	at java.base/java.util.concurrent.CompletableFuture.completeThrowable(CompletableFuture.java:364)
	at java.base/java.util.concurrent.CompletableFuture$AsyncSupply.run(CompletableFuture.java:1791)
Caused by: java.lang.ArithmeticException: / by zero
	at CfTrap8.lambda$main$0(CfTrap8.java:5)
	at java.base/java.util.concurrent.CompletableFuture$AsyncSupply.run(CompletableFuture.java:1789)
	...
```

`whenComplete` `finally` hai, `catch` nahi: dekhta hai, result nahi badalta. Recover karna ho toh `handle` ya `exceptionally`. Stack trace bhi dekho: `AsyncSupply.run` aur pool frames hain, par `main` ka kaunsa code is call tak pahuncha, woh nahi. Async code ki debugging isi wajah se mushkil hai, aur virtual threads + blocking code ka ek bada fayda yahi hai.

::: card
@q `Future` ki kya limitations hain jo `CompletableFuture` solve karta hai?
@a `Future` sirf pull model hai: `get()` pe block karo ya `isDone()` poll karo. Callback nahi, do futures jodna ya ek ke baad doosri async call chain karna nahi, manually complete nahi kar sakte, aur error handling bas `ExecutionException` catch karna. CF `CompletionStage` deta hai: `thenApply/thenCompose/thenCombine/allOf`, `complete()`, `exceptionally/handle`, aur `orTimeout`.
:::

::: card
@q `thenApply` aur `thenCompose` mein kya farak hai?
@a `thenApply` = map: function plain value return karta hai, result `CF<U>`. `thenCompose` = flatMap: function khud future return karta hai, aur thenCompose use flatten karke `CF<U>` deta hai. Async function ke saath `thenApply` lagaya toh `CF<CF<U>>` milta hai. Rule: function future de toh compose, value de toh apply.
:::

::: card
@q `thenCompose` aur `thenCombine` kab use karoge?
@a `thenCompose` dependent calls ke liye: doosri call ko pehli ka result chahiye (user → uske orders), sequential hai. `thenCombine` independent calls ke liye: dono pehle start, dono complete hone pe BiFunction se jodo; latency = max, sum nahi. Independent calls ko compose chain mein daalna common performance bug hai.
:::

::: card
@q `allOf` kya return karta hai aur results kaise nikaloge?
@a `CompletableFuture<Void>`, results nahi. Pattern: `allOf(fs).thenApply(v -> list.stream().map(CompletableFuture::join).toList())`; yahan `join` block nahi karta kyunki sab complete hain. Koi future fail ho toh `allOf` `CompletionException` se fail hota hai, par sab ke khatam hone ke baad; fail-fast nahi. Partial results ke liye har future pe pehle `exceptionally`/`handle` lagao.
:::

::: card
@q `anyOf` kaise behave karta hai?
@a `CompletableFuture<Object>` deta hai (cast karna padta hai) aur pehle completion se complete hota hai, chahe woh failure ho, toh ek fast failure poore anyOf ko fail kar sakta hai. Baaki futures cancel nahi hote, chalte rehte hain. Do stages ke liye `applyToEither`/`acceptEither`.
:::

::: card
@q `thenApply` ka callback kaunsa thread chalata hai?
@a Guarantee nahi. Future pending ho toh aam taur pe woh thread jo use complete kare, ya koi aur thread jo us waqt completion help kar raha ho (jaise `join()` karne wala). Future pehle se complete ho toh caller thread, `thenApply` call ke andar hi. Isliye heavy/blocking callback non-async mein mat daalo; woh HTTP client, Netty ya timeout scheduler ka thread block kar sakta hai.
:::

::: card
@q `thenApply` vs `thenApplyAsync` vs `thenApplyAsync(fn, executor)`?
@a Function same, thread alag. `thenApply`: completing ya calling thread. `thenApplyAsync(fn)`: `ForkJoinPool.commonPool()`. `thenApplyAsync(fn, ex)`: diya gaya executor. Sasta transformation non-async; blocking ya heavy kaam apne executor ke saath async. Bina executor ke async har baar common pool pe hop karta hai.
:::

::: card
@q `supplyAsync` ka default executor kya hai aur blocking I/O ke liye kyun galat hai?
@a `ForkJoinPool.commonPool()`, parallelism default `cores - 1` (2-CPU pod pe 1). Ye JVM-wide shared hai: parallel streams aur libraries bhi isi pe hain. Blocking calls iske threads gher leti hain: mere demo mein 40 calls x 200 ms common pool (10 threads) pe ~834 ms, 40-thread pool pe ~212 ms. I/O ke liye hamesha apna bounded, named executor pass karo.
:::

::: card
@q `exceptionally`, `handle` aur `whenComplete` mein farak?
@a `exceptionally(ex -> value)`: sirf failure pe, replacement value deta hai (catch). `handle((r, ex) -> u)`: hamesha chalta hai, naya result (type bhi badal sakta hai) deta hai (try/catch). `whenComplete((r, ex) -> ...)`: hamesha chalta hai, sirf observe karta hai, same result ya exception aage jaata hai (finally). Recover karna ho toh whenComplete kaam nahi aayega.
:::

::: card
@q Handler mein exception `CompletionException` kyun aata hai?
@a CompletionStage ka rule: stage ka computation exception phenke toh dependent stages `CompletionException` ke saath fail hote hain jiska cause asli exception hai; `supplyAsync` bhi wrap karta hai. Sirf jis future ko khud `completeExceptionally(ex)` kiya, us pe directly laga handler raw ex dekhta hai. Isliye `instanceof` check se pehle `getCause()` se unwrap karo.
:::

::: card
@q `join()` aur `get()` mein kya farak hai?
@a Dono block karte hain. `get()` checked `ExecutionException` (cause = asli exception) aur `InterruptedException` phenkta hai, interrupt pe wait chhod deta hai, aur `get(timeout, unit)` bhi hai. `join()` unchecked `CompletionException` phenkta hai, lambdas mein convenient hai, par interrupt ignore karke wait karta rehta hai. Cancel hone pe dono `CancellationException`.
:::

::: card
@q `orTimeout`, `completeOnTimeout` aur `get(timeout)` mein farak?
@a `orTimeout` (Java 9) future ko hi `TimeoutException` se fail kar deta hai, toh poori chain ko pata chalta hai. `completeOnTimeout(value, ...)` future ko default value se complete karta hai (graceful degradation). `get(timeout)` sirf caller ka wait khatam karta hai; future pending rehta hai. Teeno mein running task nahi rukta.
:::

::: card
@q `cf.cancel(true)` running task ko rokta hai?
@a Nahi. Javadoc: `mayInterruptIfRunning` ka is implementation mein koi effect nahi. CF ko pata nahi kaunsa thread kaam kar raha hai; cancel bas future ko `CancellationException` se complete karta hai. Task chalta rehta hai (side effects bhi hote hain), aur cancel upstream propagate nahi hota. Rokna ho toh cooperative flag, executor ka `Future.cancel(true)` (interrupt), ya structured concurrency.
:::

::: card
@q CF mein exceptions "silently lost" kaise ho jaate hain?
@a CF exception ko future ke andar store karta hai; thread ke uncaught exception handler tak nahi jaata. Agar koi `join/get/exceptionally/handle/whenComplete` nahi karta (fire-and-forget `runAsync`, ya chain ka result ignore), toh na log, na stack trace. Fix: har chain ke end mein `whenComplete`/`exceptionally` se log karo, ya future return karke caller ko handle karne do.
:::

::: card
@q Thread starvation deadlock CF ke saath kaise hota hai?
@a Bounded pool ka task usi pool pe submit kiye inner future pe `join()`/`get()` kare. Saare threads outer tasks mein inner ka wait kar rahe hain, aur inner tasks queue mein free thread ka; koi aage nahi badhta. 1-thread pool pe turant, bade pool pe load ke time. `join()` interrupt bhi ignore karta hai. Fix: blocking ki jagah `thenCompose` se chain, ya inner kaam alag pool pe.
:::

::: card
@q `new CompletableFuture<>()` aur `complete()` ka real use kya hai?
@a Callback ya event-based APIs ko CF mein badalna: callback mein `cf::complete` aur `cf::completeExceptionally` pass karo. Kafka/JMS request-reply: correlation id → pending CF ka map, reply listener `complete()` kare, saath mein `orTimeout`. Pehla completion jeetta hai, baad ke `complete`/`cancel` false return karte hain. Tests mein bhi kaam aata hai.
:::

::: card
@q Virtual threads ke baad bhi `CompletableFuture` seekhna zaroori hai?
@a Haan, par role badla hai. Virtual threads ke saath blocking sasta hai, toh request/response code seedha blocking style mein likh sakte ho: readable, normal stack traces, normal try/catch. Structured concurrency (Java 25 mein preview) fan-out ke saath failure pe siblings ka auto-cancel deta hai. CF ab bhi sahi hai jab API khud CF deti hai (`HttpClient.sendAsync`, `KafkaTemplate.send`), result kisi event se aata hai (`complete()`), ya codebase Java 8–17 pe hai.
:::

::: card
@q Spring `@Async` + `CompletableFuture` ke pitfalls kya hain?
@a `@EnableAsync` zaroori; proxy-based hai, toh same class se self-invocation synchronous chalta hai. Method ka `completedFuture(x)` bas wrapper hai, caller ko proxy ka future milta hai. `void` method ka exception `AsyncUncaughtExceptionHandler` ko jaata hai, caller ko nahi. Named executor do (`@Async("ioExecutor")`); Boot ke default pool ki queue unbounded hai. MDC/security context ke liye `TaskDecorator`. `ListenableFuture`/`AsyncResult` Spring 6 mein deprecated.
:::

::: card
@q CF chain mein MDC trace id kyun gayab ho jaata hai?
@a MDC ThreadLocal pe hai, aur CF callbacks doosre threads pe chalte hain (pool thread, delay scheduler, completing thread). Context wahan copy nahi hota. Fix: executor ko wrap karo jo submit ke waqt context capture kare aur task ke around set/clear kare (Spring `TaskDecorator`), aur har async step mein wahi executor pass karo; bina executor wala `xxxAsync` common pool pe jaake wrapper bypass kar deta hai.
:::

::: quiz
@q `findUser(id)` `CompletableFuture<User>` deta hai aur `findOrders(user)` `CompletableFuture<List<Order>>`. `findUser(7).thenApply(this::findOrders)` ka type kya hai?
@options
- `CompletableFuture<List<Order>>`
- `CompletableFuture<CompletableFuture<List<Order>>>`
- `List<Order>`
- Compile error, `thenApply` future return karne wala function nahi leta
@answer 2
@explain `thenApply` map hai: function jo bhi return kare, woh naye future ke andar jaata hai, toh future ke andar future. Flatten karne ke liye `thenCompose`.
:::

::: quiz
@q Future `f` pehle se complete hai. `main` thread `f.thenApply(fn)` call karta hai. `fn` kaunsa thread chalayega?
@options
- `ForkJoinPool.commonPool()` ka koi worker
- Woh thread jisne `f` complete kiya tha
- `main` thread, `thenApply` call ke andar hi
- Ek naya thread
@answer 3
@explain Non-async callback already-complete future pe turant caller thread pe chalta hai. Common pool tab hota jab `thenApplyAsync(fn)` hota.
:::

::: quiz
@q `a` 500 ms mein succeed karta hai, `b` 50 ms pe fail hota hai, `c` 200 ms mein succeed. `CompletableFuture.allOf(a, b, c).join()` kya karega?
@options
- ~50 ms pe `CompletionException` phenkega
- ~500 ms pe `CompletionException` phenkega (cause = b ka exception)
- ~500 ms pe normally return karega, kyunki `allOf` sirf completion dekhta hai
- `a` aur `c` ko cancel karke ~50 ms pe return karega
@answer 2
@explain `allOf` saare futures ke complete hone ka intezaar karta hai, phir kisi ke fail hone pe `CompletionException` se fail hota hai. Fail-fast nahi hai, aur baaki futures cancel nahi hote; `a` aur `c` ke results available rehte hain.
:::

::: quiz
@q `qty` `NumberFormatException` se fail hota hai. `qty.exceptionally(ex -> -1).thenApply(n -> n * 10).join()` kya dega?
@options
- -1
- -10
- `CompletionException`
- 0
@answer 2
@explain `exceptionally` ne pehle hi recover karke -1 diya, aur chain normal ho gayi, toh `thenApply` ne -1 * 10 = -10 kiya. Ulta order (`thenApply` phir `exceptionally`) hota toh -1 aata.
:::

::: quiz
@q `CompletableFuture.runAsync(longTask, pool)` chal raha hai aur tum `cf.cancel(true)` call karte ho. Kya hota hai?
@options
- Task ka thread interrupt hota hai aur task ruk jaata hai
- Future `CancellationException` se complete hota hai, par task chalta rehta hai; thread interrupt nahi hota
- `cancel` false return karta hai kyunki task chal raha hai
- Pool shutdown ho jaata hai
@answer 2
@explain CF ka `cancel` bas `completeExceptionally(new CancellationException())` jaisa hai; Javadoc ke hisaab se `mayInterruptIfRunning` ka koi effect nahi. Running task aur uske side effects chalte rehte hain.
:::

::: quiz
@q `join()` aur `get()` ke baare mein kaunsa statement sahi hai?
@options
- `join()` checked `ExecutionException` phenkta hai
- `get()` unchecked `CompletionException` phenkta hai
- `get()` checked `ExecutionException`/`InterruptedException` phenkta hai; `join()` unchecked `CompletionException` aur interrupt pe wait nahi chhodta
- Dono block nahi karte
@answer 3
@explain `get()` `Future` ka checked contract follow karta hai aur interrupt pe `InterruptedException` deta hai. `join()` unchecked hai (lambdas mein aasaan), par interrupt ignore karke wait karta rehta hai.
:::

::: quiz
@q Do independent calls: price (300 ms) aur discount (200 ms). `fetchPrice().thenCompose(p -> fetchDiscount().thenApply(d -> p - d))` vs dono pehle start karke `price.thenCombine(discount, ...)`. Approximate latency?
@options
- Dono ~300 ms
- Compose ~500 ms, combine ~300 ms
- Compose ~300 ms, combine ~500 ms
- Dono ~500 ms
@answer 2
@explain Compose wali chain mein discount call tabhi shuru hoti hai jab price aa jaaye, toh latencies judti hain (mere run mein ~517 ms). Dono pehle start karke combine karne se latency = slowest call (~301 ms).
:::

::: quiz
@q `supplyAsync(() -> 1 / 0).whenComplete((r, ex) -> log(ex)).join()` kya karega?
@options
- 0 return karega
- `null` return karega, kyunki `whenComplete` ne exception handle kar liya
- Exception log karega, phir `join()` `CompletionException` phenkega
- Kuch log nahi karega
@answer 3
@explain `whenComplete` `finally` jaisa hai: result/exception dekhta hai par badalta nahi, toh failure aage propagate hota hai. Recover karne ke liye `handle` ya `exceptionally`.
:::

::: quiz
@q CF ke saath blocking JDBC calls karni hain. Best option kya hai?
@options
- `supplyAsync(() -> query())`, kyunki common pool automatically badh jaata hai
- `supplyAsync(() -> query(), ioExecutor)` jahan `ioExecutor` ek bounded, named pool hai (ya virtual-thread executor)
- `thenApply` mein `get()` call karke result lo
- `parallelStream()` use karo
@answer 2
@explain Common pool ki parallelism `cores - 1` hai aur ye JVM-wide shared hai; blocking calls use gher leti hain aur parallel streams ko bhi slow karti hain. I/O ke liye apna executor pass karo, aur callbacks mein block mat karo.
:::
