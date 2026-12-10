# Streams, Collectors & Optional

Spring service mein tum roz aisa code likhte ho: `orders.stream().filter(Order::isPaid).map(Order::total).toList()`, ya `userRepository.findById(id).orElseThrow(...)`. Kaam chal jaata hai, review mein bhi pass ho jaata hai. Par interview mein sawaal ek level neeche jaata hai: "`filter` pehle saare elements pe chalta hai ya ek-ek karke?", "`peek` ne kuch print kyun nahi kiya?", "`toMap` production mein `IllegalStateException` kyun phenk raha hai?", "`orElse` aur `orElseGet` toh same hain na?". Live coding mein "word frequency nikaalo" ya "har department ka highest paid employee" jaise sawaal streams se 3-4 lines mein ho jaate hain, bas Collectors haath mein baithe hone chahiye.

Is chapter mein: stream andar se kaise chalta hai (laziness, short-circuiting, stateful ops), roz ke operations, primitive streams, Collectors in depth, Java 24 ke Stream Gatherers, infinite streams, exceptions aur performance. Phir Optional: kis liye bana hai aur kahan nahi lagana. Lambdas aur method references [chapter 11](#/topic/java-11) mein ho chuke; yahan unhe use karenge. Parallel streams (ForkJoinPool, splitting, kab fayda, `reduce` ke parallel rules) [Multithreading chapter 7](#/topic/mt-07) mein detail mein hain, toh yahan focus sequential streams pe hai.

## Stream kya hai, aur kya nahi

Stream **data structure nahi hai**. Wo kisi source (collection, array, range, file, generator) ke upar operations ki ek **pipeline** hai. Collection data rakhta hai; stream us data pe kaam ka ek nuskha hai. Isse chaar baatein nikalti hain:

- **Stream kuch store nahi karta.** Elements source se aate hain aur pipeline se guzar jaate hain.
- **Source ko badalta nahi.** `filter` source list se kuch nahi hatata, naya result banta hai.
- **Lazy hai.** Jab tak terminal operation nahi aata, kuch nahi chalta (agla section).
- **Single use hai.** Ek baar terminal op chal gaya (ya stream pe aage koi op laga diya), toh wahi stream dobara use karne pe `IllegalStateException`.

Har pipeline ke teen hisse hote hain:

```mermaid
flowchart LR
    S["Source: list.stream()"] --> F["filter: intermediate, lazy"] --> M["map: intermediate, lazy"] --> T["toList(): terminal, runs everything"]
```

1. **Source**: `collection.stream()`, `Arrays.stream(arr)`, `Stream.of(a, b, c)`, `IntStream.range(0, n)`, `map.entrySet().stream()`, `str.chars()`, `Files.lines(path)`, `Stream.iterate`/`generate`.
2. **Intermediate operations** (zero ya zyada): `filter`, `map`, `flatMap`, `sorted`, `distinct`, `limit`... Har ek naya `Stream` lautata hai, isliye chaining hoti hai.
3. **Terminal operation** (exactly ek): `toList`, `collect`, `forEach`, `reduce`, `count`, `findFirst`... Ye stream nahi, result (ya side effect) deta hai, aur yahi poori pipeline ko chalata hai.

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class StreamBasics {
    public static void main(String[] args) {
        List<String> names = new ArrayList<>(List.of("ravi", "asha", "kiran", "dev"));

        List<String> longNames = names.stream()          // source
                .filter(n -> n.length() > 3)             // intermediate
                .map(String::toUpperCase)                // intermediate
                .toList();                               // terminal: only now does the work happen
        System.out.println(longNames);                   // [RAVI, ASHA, KIRAN]
        System.out.println(names);                       // [ravi, asha, kiran, dev] : source untouched

        Stream<String> aNames = names.stream().filter(n -> n.startsWith("a"));
        System.out.println(aNames.count());              // 1
        try {
            aNames.count();                              // second terminal op on the same stream
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());          // stream has already been operated upon or closed
        }

        // Need the same pipeline twice? Keep a Supplier and build a fresh stream each time.
        Supplier<Stream<String>> fresh = () -> names.stream().filter(n -> n.startsWith("a"));
        System.out.println(fresh.get().count() + " " + fresh.get().findFirst().orElse("-"));   // 1 asha
    }
}
```

Single use kyun? Stream ek iterator jaisa hai: source se elements ek baar kheenche, aur khatam. Har source dobara padha ja sake, ye zaroori nahi (file ya network se aata data), toh API ne simple rule rakha: ek stream, ek traversal. Dobara chahiye toh source se naya stream banao. `Stream` `AutoCloseable` bhi hai; collections ke streams ko close karne ki zaroorat nahi, par `Files.lines` jaisa I/O wala stream try-with-resources mein rakho ([chapter 5](#/topic/java-05)).

## Laziness: kaam tab hota hai jab terminal op aata hai

Sabse important concept. Intermediate operations sirf **pipeline ka plan** banate hain; asli kaam terminal op pe hota hai. Aur jab hota hai, toh element **ek-ek karke poori pipeline se guzarta hai** (vertical), "pehle sab ka filter, phir sab ka map" (horizontal) nahi. Dekho:

```java
import java.util.*;
import java.util.stream.*;

public class LazyDemo {
    public static void main(String[] args) {
        Stream<String> pipeline = Stream.of("a1", "b2", "a3", "b4", "a5")
                .filter(s -> {
                    System.out.println("filter " + s);
                    return s.startsWith("a");
                })
                .map(s -> {
                    System.out.println("  map  " + s);
                    return s.toUpperCase();
                });
        System.out.println("pipeline built, nothing has run yet");

        List<String> firstTwo = pipeline.limit(2).toList();   // terminal op starts the flow
        System.out.println("result " + firstTwo);
    }
}
```

Output (JDK 25):

```text
pipeline built, nothing has run yet
filter a1
  map  a1
filter b2
filter a3
  map  a3
result [A1, A3]
```

Teen baatein: (1) `filter`/`map` ki lambdas pipeline banate waqt nahi chali. (2) `a1` filter se seedha map mein gaya, phir `b2` aaya: element-by-element. (3) `limit(2)` ko do elements mil gaye toh pipeline ruk gayi; `b4` aur `a5` ko kisi ne chhua hi nahi. JDK andar har stage ko ek `Sink` mein wrap karta hai, aur source ka spliterator har element ko is chain mein `accept` karke aage push karta hai. Isliye stateless stages ke beech koi temporary list nahi banti, aur poori pipeline ek pass mein chalti hai. Haath se likha loop bhi yahi karta: ek loop, andar `if` aur transform.

### Short-circuiting

Kuch operations ko poora stream dekhne ki zaroorat nahi: jawab milte hi ruk jaate hain. **Short-circuiting terminal ops**: `findFirst`, `findAny`, `anyMatch`, `allMatch`, `noneMatch`. **Short-circuiting intermediate ops**: `limit`, `takeWhile`. Inhi ki wajah se infinite stream bhi kaam ka hai.

```java
import java.util.*;
import java.util.stream.*;

public class ShortCircuit {
    public static void main(String[] args) {
        List<Integer> nums = List.of(4, 8, 15, 16, 23, 42);

        boolean anyOdd = nums.stream()
                .peek(n -> System.out.print("check " + n + " | "))
                .anyMatch(n -> n % 2 == 1);              // stops at the first match (15)
        System.out.println("anyOdd=" + anyOdd);          // check 4 | check 8 | check 15 | anyOdd=true

        boolean allSmall = nums.stream()
                .peek(n -> System.out.print("check " + n + " | "))
                .allMatch(n -> n < 10);                  // stops at the first failure (15)
        System.out.println("allSmall=" + allSmall);      // check 4 | check 8 | check 15 | allSmall=false

        // limit makes an infinite source safe: only 5 elements are ever generated
        List<Integer> squares = Stream.iterate(1, i -> i + 1).map(i -> i * i).limit(5).toList();
        System.out.println(squares);                     // [1, 4, 9, 16, 25]

        // Empty stream: anyMatch is false, allMatch and noneMatch are true ("vacuous truth")
        List<Integer> none = List.of();
        System.out.println(none.stream().anyMatch(n -> n > 0) + " "
                + none.stream().allMatch(n -> n > 0) + " "
                + none.stream().noneMatch(n -> n > 0)); // false true true
    }
}
```

Khaali stream pe `allMatch` ka `true` interview mein poocha jaata hai: "koi bhi element condition fail nahi karta" khaali set ke liye sach hai. Business logic mein dhyan rakho: `orders.stream().allMatch(Order::isPaid)` khaali cart pe `true` dega.

::: note
Java 9 se `count()` pipeline **chalaye bina** jawab de sakta hai, agar size source se hi pata ho aur beech ke ops ginti na badlein (`map`, `peek`, `sorted`). `List.of("a", "b", "c").stream().peek(System.out::println).count()` kuch print nahi karta, bas 3 lautata hai. Ye `Stream.count()` ke javadoc mein likha hai (Trap 2). `filter` ya `flatMap` ho toh pipeline chalti hai, kyunki ginti badal sakti hai.
:::

## Stateless vs stateful, aur encounter order

**Stateless** ops ko ek element process karne ke liye sirf wahi element chahiye: `filter`, `map`, `flatMap`, `peek`, `mapMulti`. **Stateful** ops ko pichle elements yaad rakhne padte hain: `distinct` (ab tak dekhe gaye elements ka set), `sorted` (sab elements), `limit`/`skip` (ginti), `takeWhile`/`dropWhile` (condition kab tooti). Javadoc inhe yahi naam deta hai.

Sabse bhaari `sorted` hai: wo ek **barrier** hai. Jab tak upstream ka aakhri element nahi aa jaata, sort ho hi nahi sakta, toh `sorted` saare elements buffer karta hai, sort karta hai, phir aage bhejta hai:

```java
import java.util.*;
import java.util.stream.*;

public class SortedBarrier {
    public static void main(String[] args) {
        List<Integer> result = Stream.of(5, 3, 8, 1)
                .peek(x -> System.out.println("before sorted: " + x))
                .sorted()                                // stateful: must see ALL elements first
                .peek(x -> System.out.println("after sorted:  " + x))
                .limit(2)
                .toList();
        System.out.println(result);
    }
}
```

```text
before sorted: 5
before sorted: 3
before sorted: 8
before sorted: 1
after sorted:  1
after sorted:  3
[1, 3]
```

Vertical flow `sorted` pe toot gaya: chaaron upar se guzre, phir neeche sirf do aaye (`limit(2)` ke baad sorted ne aur elements bhejna band kar diya). Iska matlab: **infinite stream pe `sorted` kabhi khatam nahi hota**. `Stream.iterate(1, x -> x + 1).sorted().limit(3)` buffer bharta rehta hai; maine `-Xmx32m` pe chalaya toh `java.lang.OutOfMemoryError: Java heap space` aaya. `limit` ko `sorted` se **pehle** lagao. `distinct` buffer nahi karta (pehli baar dekha element turant aage), par infinite stream pe utne distinct elements na hon toh wo bhi atak jaata hai (Trap 6).

Aur rules jo yaad rakhne layak hain:

- **`distinct`** `equals`/`hashCode` use karta hai ([chapter 3](#/topic/java-03)). Ordered stream pe duplicates mein se pehli occurrence bachti hai.
- **`sorted()`** natural order use karta hai; elements `Comparable` na hon toh terminal op pe `ClassCastException`. Custom order ke liye `sorted(Comparator.comparing(...))`. Ordered streams pe sort **stable** hai (equal elements ka relative order bachta hai).
- **Encounter order**: `List`, arrays, `range`, `iterate` ka order defined hai; `HashSet` ka nahi, aur `Stream.generate` unordered hai. Ordered stream pe `findFirst`, `limit`, `toList` wahi order respect karte hain. `unordered()` ek hint hai ki "order se matlab nahi", jo parallel mein `limit`/`distinct` sasta karta hai ([mt-07](#/topic/mt-07)).

## Roz ke intermediate operations

| Operation | Kya karta hai | Type |
|---|---|---|
| `filter(pred)` | condition pass toh aage, warna drop | stateless |
| `map(fn)` | ek element → ek naya element | stateless |
| `flatMap(fn)` | ek element → ek stream; saari streams flatten | stateless |
| `mapMulti(fn)` (16) | ek element → 0..n outputs, ek sink mein push karke | stateless |
| `mapToInt/Long/Double`, `boxed()` | primitive stream mein jaana, ya wapas | stateless |
| `peek(action)` | element ko dekho, badlo mat; debugging ke liye | stateless |
| `distinct()` | duplicates hatao | stateful |
| `sorted()`, `sorted(cmp)` | sort; ordered stream pe stable | stateful, barrier |
| `limit(n)`, `skip(n)` | pehle n lo / pehle n chhodo | stateful (`limit` short-circuiting) |
| `takeWhile(pred)`, `dropWhile(pred)` (9) | pehli failure tak lo / chhodo | stateful (`takeWhile` short-circuiting) |
| `gather(gatherer)` (24) | apna custom intermediate op | stateful |

**`map` vs `flatMap`**: `map` one-to-one hai. Agar tumhara function khud ek list/stream lautata hai, toh `map` se `Stream<List<String>>` milega, ek stream jiske elements lists hain. `flatMap` har element ke stream ko kholke sabko ek `Stream<String>` mein mila deta hai. Order → items, sentence → words, user → roles: ye sab `flatMap` hain.

**`takeWhile` vs `filter`**: `filter` har element check karta hai. `takeWhile` **pehli failure pe ruk jaata hai**, baad mein condition phir sach ho toh bhi. Sorted data pe (`timestamp < cutoff`) ye `filter` se sasta hai kyunki baaki stream padhta hi nahi; unsorted data pe galat answer de sakta hai.

**`mapMulti`** (Java 16) `flatMap` ka alternative hai: har element ke liye ek `Consumer` (sink) milta hai, aur tum jitne chahe utne outputs `accept` kar do. Har element ke liye ek chhota `Stream` object nahi banta, aur imperative logic (loop, `if`, `try`) likhna aasaan hai. Java type khud infer nahi kar pata, isliye aksar `.<String>mapMulti(...)` jaisa type witness lagta hai.

**`peek`**: javadoc khud kehta hai ki ye "mainly to support debugging" hai. Isme business logic (DB save, counter badhana) mat daalo: terminal op nahi hai toh chalega nahi, `count()` jaisa op skip kar sakta hai, aur short-circuit hone pe kuch elements tak pahunchega hi nahi.

```java
import java.util.*;
import java.util.stream.*;

public class IntermediateOps {
    record Order(String id, List<String> items) {}

    public static void main(String[] args) {
        List<Order> orders = List.of(
                new Order("o1", List.of("pen", "book")),
                new Order("o2", List.of()),
                new Order("o3", List.of("book", "lamp")));

        // flatMap: each order becomes a stream of items, and all of them are flattened into one stream
        List<String> items = orders.stream().flatMap(o -> o.items().stream()).toList();
        System.out.println(items);                                   // [pen, book, book, lamp]

        // distinct uses equals/hashCode; sorted with a Comparator; skip + limit = pagination
        List<String> page = items.stream()
                .distinct()
                .sorted(Comparator.comparing(String::length).thenComparing(Comparator.reverseOrder()))
                .skip(1).limit(2)
                .toList();
        System.out.println(page);                                    // [lamp, book]

        // takeWhile/dropWhile (Java 9) stop at the FIRST failure; filter checks every element
        List<Integer> temps = List.of(21, 24, 29, 31, 26, 33);
        System.out.println(temps.stream().takeWhile(t -> t < 30).toList());   // [21, 24, 29]
        System.out.println(temps.stream().dropWhile(t -> t < 30).toList());   // [31, 26, 33]
        System.out.println(temps.stream().filter(t -> t < 30).toList());      // [21, 24, 29, 26]

        // mapMulti (Java 16): push zero or more outputs per element into a sink, no inner stream
        List<String> viaMapMulti = orders.stream()
                .<String>mapMulti((order, sink) -> {
                    for (String item : order.items()) sink.accept(order.id() + ":" + item);
                })
                .toList();
        System.out.println(viaMapMulti);                             // [o1:pen, o1:book, o3:book, o3:lamp]

        // mapMulti as "filter + map" in one step: keep only the strings that parse
        List<Integer> parsed = Stream.of("10", "x", "30")
                .<Integer>mapMulti((s, sink) -> {
                    try { sink.accept(Integer.parseInt(s)); } catch (NumberFormatException ignored) { }
                })
                .toList();
        System.out.println(parsed);                                  // [10, 30]
    }
}
```

## Terminal operations

| Operation | Kya lautata hai | Note |
|---|---|---|
| `forEach(action)`, `forEachOrdered(action)` | `void` | side effect ke liye |
| `collect(collector)` | collector ka result | `List`, `Map`, `String`, kuch bhi |
| `toList()` (16) | unmodifiable `List` | nulls allowed |
| `reduce(...)` | `T`, `Optional<T>` ya `U` | teen forms, neeche |
| `count()` | `long` | pipeline skip kar sakta hai |
| `min(cmp)`, `max(cmp)` | `Optional<T>` | stream khaali ho sakti hai |
| `findFirst()`, `findAny()` | `Optional<T>` | short-circuiting |
| `anyMatch`, `allMatch`, `noneMatch` | `boolean` | short-circuiting |
| `toArray()`, `toArray(String[]::new)` | `Object[]` / `String[]` | generator se typed array |

**`forEach` vs `forEachOrdered`**: `forEach` encounter order ki guarantee nahi deta. Sequential stream pe practically order wahi aata hai, par parallel stream pe elements jis thread pe jab process hon, tab print hote hain. `forEachOrdered` order ki guarantee deta hai (parallel mein uski keemat chukaake). Mere teen runs:

```java
import java.util.stream.*;

public class ForEachOrder {
    public static void main(String[] args) {
        IntStream.range(0, 10).parallel().forEach(i -> System.out.print(i + " "));
        System.out.println(" <- forEach (parallel)");
        IntStream.range(0, 10).parallel().forEachOrdered(i -> System.out.print(i + " "));
        System.out.println(" <- forEachOrdered (parallel)");
    }
}
```

```text
6 5 1 3 0 7 4 2 9 8  <- forEach (parallel)
0 1 2 3 4 5 6 7 8 9  <- forEachOrdered (parallel)
6 2 5 4 7 1 3 0 8 9  <- forEach (parallel)
0 1 2 3 4 5 6 7 8 9  <- forEachOrdered (parallel)
6 9 1 2 5 4 3 7 0 8  <- forEach (parallel)
0 1 2 3 4 5 6 7 8 9  <- forEachOrdered (parallel)
```

Isi tarah `findAny` "koi bhi ek" deta hai (parallel mein jo pehle mile), aur `findFirst` encounter order ka pehla. Sequential code mein `findFirst` likho, intent saaf rehta hai.

**`reduce` ke teen forms**:

1. `reduce(BinaryOperator)`: koi starting value nahi, toh khaali stream ke liye `Optional<T>` lautata hai.
2. `reduce(identity, accumulator)`: identity se shuru, result ka type element jaisa. Khaali stream pe identity milti hai.
3. `reduce(identity, accumulator, combiner)`: jab result ka type element se alag ho (`String` ke stream se `Integer` total). Combiner do partial results jodta hai; sequential mein use nahi hota par signature mein chahiye, kyunki wahi code parallel bhi chal sakta hai.

Identity sach mein identity honi chahiye (`+` ke liye 0, `*` ke liye 1) aur operation associative. Sequential mein galat identity bhi "sahi dikh" sakti hai, par parallel mein answer badal jaata hai; real outputs ke saath ye rules [mt-07 ke "Reduction ke rules"](#/topic/mt-07) mein hain. Practical baat: aksar `reduce` ki jagah specialised op behtar hai: `mapToInt(...).sum()`, `max(...)`, `Collectors.joining()`, `Collectors.summingLong(...)`.

```java
import java.util.*;
import java.util.stream.*;

public class TerminalOps {
    public static void main(String[] args) {
        List<String> words = List.of("stream", "map", "filter", "reduce", "collect");

        // reduce, form 1: no identity, so the result is an Optional (the stream may be empty)
        Optional<String> longest = words.stream().reduce((a, b) -> a.length() >= b.length() ? a : b);
        System.out.println(longest.orElse("none"));                        // collect

        // reduce, form 2: identity + accumulator, same type in and out
        int product = Stream.of(1, 2, 3, 4).reduce(1, (a, b) -> a * b);
        System.out.println(product);                                        // 24

        // reduce, form 3: result type differs from element type, so a combiner is needed too
        int totalChars = words.stream().reduce(0,
                (sum, w) -> sum + w.length(),                              // accumulator: (Integer, String) -> Integer
                Integer::sum);                                             // combiner: merges partial sums (parallel)
        System.out.println(totalChars);                                     // 28
        System.out.println(words.stream().mapToInt(String::length).sum());  // 28 : same thing, much clearer

        System.out.println(words.stream().min(Comparator.naturalOrder()).get());    // collect
        System.out.println(words.stream().filter(w -> w.length() > 10).findFirst()); // Optional.empty
        String[] arr = words.stream().filter(w -> w.contains("e")).toArray(String[]::new);
        System.out.println(arr.length + " " + Arrays.toString(arr));      // 4 [stream, filter, reduce, collect]

        // toList() (Java 16) vs collect(Collectors.toList()) vs Collectors.toUnmodifiableList() (Java 10)
        List<String> a = Stream.of("x", null).toList();                   // unmodifiable, nulls allowed
        List<String> b = Stream.of("x", null).collect(Collectors.toList()); // an ArrayList today, but no promise
        b.add("y");
        System.out.println(a + " " + b + " " + b.getClass().getSimpleName()); // [x, null] [x, null, y] ArrayList
        try {
            a.add("y");
        } catch (UnsupportedOperationException e) {
            System.out.println("toList(): UnsupportedOperationException");
        }
        try {
            Stream.of("x", null).collect(Collectors.toUnmodifiableList());
        } catch (NullPointerException e) {
            System.out.println("toUnmodifiableList(): NullPointerException");
        }
    }
}
```

### `toList()` vs `Collectors.toList()`: kab kya?

| | Modify kar sakte ho? | `null` elements | Guarantee |
|---|---|---|---|
| `stream.toList()` (16) | ✗ UOE | ✓ | javadoc: unmodifiable, type ki guarantee nahi |
| `collect(Collectors.toList())` | aaj haan (`ArrayList`) | ✓ | javadoc: "no guarantees on the type, mutability, serializability, or thread-safety" |
| `collect(Collectors.toUnmodifiableList())` (10) | ✗ UOE | ✗ NPE | unmodifiable |
| `collect(Collectors.toCollection(ArrayList::new))` | ✓ | ✓ | exactly wahi type jo tumne diya |

Rule: result sirf padhna hai toh `toList()` (chhota aur intent saaf). Baad mein `add` karna hai toh `toCollection(ArrayList::new)`, kyunki `Collectors.toList()` ki mutability pe javadoc koi promise nahi karta. Purane code ko `collect(Collectors.toList())` se `toList()` pe migrate karte waqt dekh lo ki koi caller list modify toh nahi karta, warna runtime pe UOE.

## Primitive streams: IntStream, LongStream, DoubleStream

`Stream<Integer>` ka har element ek `Integer` object hai: heap allocation, pointer, aur arithmetic se pehle unboxing. Generics primitives nahi lete ([chapter 10](#/topic/java-10)), isliye JDK ne teen alag primitive streams diye: `IntStream`, `LongStream`, `DoubleStream`. Inke paas extra methods hain jo `Stream<T>` pe nahi: `sum()`, `average()`, `summaryStatistics()`, `range`.

- **Aana-jaana**: `mapToInt(Emp::salary)` (object → int), `boxed()` (int → `Integer`), `mapToObj(i -> ...)` (int → object), `asLongStream()`, `asDoubleStream()`.
- **`range(a, b)`** end exclusive, **`rangeClosed(a, b)`** inclusive. `for (int i = 0; i < n; i++)` ka stream version.
- `max()`, `min()`, `findFirst()` **`OptionalInt`** dete hain, aur `average()` **`OptionalDouble`** (khaali stream ka average nahi hota). `OptionalInt` mein `map`/`filter`/`flatMap` nahi hain; sirf `getAsInt`, `orElse`, `ifPresent` jaise basic methods.
- `String.chars()` ek `IntStream` deta hai (char values), DSA mein frequency ke kaam aata hai.

```java
import java.util.*;
import java.util.stream.*;

public class PrimitiveStreams {
    record Emp(String name, int salary) {}

    public static void main(String[] args) {
        System.out.println(IntStream.range(1, 5).boxed().toList());         // [1, 2, 3, 4] : end exclusive
        System.out.println(IntStream.rangeClosed(1, 5).sum());              // 15 : end inclusive

        List<Emp> team = List.of(new Emp("Asha", 120), new Emp("Ravi", 95), new Emp("Kiran", 70));
        int payroll = team.stream().mapToInt(Emp::salary).sum();           // Stream<Emp> -> IntStream, no boxing
        System.out.println(payroll);                                        // 285

        IntSummaryStatistics stats = team.stream().mapToInt(Emp::salary).summaryStatistics();
        System.out.println(stats);  // IntSummaryStatistics{count=3, sum=285, min=70, average=95.000000, max=120}
        System.out.println(stats.getMax() + " " + stats.getAverage());     // 120 95.0

        OptionalDouble avg = IntStream.empty().average();                   // empty stream: no average
        OptionalInt max = IntStream.of(3, 9, 4).max();
        System.out.println(avg + " " + max.getAsInt());                     // OptionalDouble.empty 9

        // chars() gives an IntStream of char values; mapToObj goes back to objects
        String word = "banana";
        String letters = word.chars().distinct().mapToObj(c -> String.valueOf((char) c))
                .collect(Collectors.joining(","));
        System.out.println(letters);                                        // b,a,n
        long aCount = word.chars().filter(c -> c == 'a').count();
        System.out.println(aCount);                                         // 3

        int[] squares = IntStream.rangeClosed(1, 5).map(i -> i * i).toArray();
        System.out.println(Arrays.toString(squares));                       // [1, 4, 9, 16, 25]
        System.out.println(Arrays.stream(squares).asLongStream().map(x -> x * 1_000_000_000L).max().getAsLong()); // 25000000000
    }
}
```

`summaryStatistics()` ek pass mein count, sum, min, max aur average deta hai; paanch alag streams chalaane ki zaroorat nahi. Overflow ka dhyan rakho: `IntStream.sum()` `int` lautata hai aur chupchaap overflow hota hai (`Integer.MAX_VALUE + 1` ka sum `-2147483648` aaya). Badi ginti ya paise ke liye `mapToLong(...).sum()`.

## Collectors in depth

`collect(collector)` **mutable reduction** hai: ek container (list, map, StringBuilder) banao, har element usme daalo, aakhir mein final result do. `Collector` interface ke andar chaar functions hain: supplier (naya container), accumulator (element daalo), combiner (parallel mein do containers jodo) aur finisher (container ko final result banao). Tum rarely khud likhoge; `Collectors` class ke factory methods kaafi hain. Neeche ke examples `Emp(name, dept, salary)` record pe hain.

### `toMap`: duplicate keys ka jaal

`toMap(keyMapper, valueMapper)` tab tak theek hai jab tak keys unique hon. **Do elements ki key same hui toh `IllegalStateException`**, aur message mein dono values aati hain. Production mein ye tab phatta hai jab data mein pehli baar duplicate aata hai (do users ka same email, ek SKU do baar). Fix ke liye teesra argument **merge function** hai: clash pe kaunsi value rakhni hai (`Integer::sum`, pehli wali, badi wali). Chautha argument **map supplier**: default `HashMap` hai (order nahi), `TreeMap::new` ya `LinkedHashMap::new` de sakte ho.

Ek aur jaal: `toMap` **null value pe NPE** deta hai, jabki `HashMap` khud null values le leta hai. Andar `toMap` `Objects.requireNonNull` (bina merge function) ya `Map.merge` (merge function ke saath) use karta hai, aur dono null value reject karte hain.

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class ToMapDemo {
    record Emp(String name, String dept, int salary) {}

    public static void main(String[] args) {
        List<Emp> emps = List.of(
                new Emp("Asha", "ENG", 120), new Emp("Ravi", "ENG", 95), new Emp("Kiran", "SALES", 70),
                new Emp("Meera", "HR", 60), new Emp("Dev", "SALES", 85));

        // unique keys: fine
        Map<String, Integer> salaryByName = emps.stream()
                .collect(Collectors.toMap(Emp::name, Emp::salary));
        System.out.println(salaryByName.get("Dev"));                     // 85

        // duplicate keys without a merge function: IllegalStateException
        try {
            emps.stream().collect(Collectors.toMap(Emp::dept, Emp::name));
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());   // Duplicate key ENG (attempted merging values Asha and Ravi)
        }

        // merge function decides what happens on a clash; 4th argument picks the Map type
        Map<String, Integer> payrollByDept = emps.stream()
                .collect(Collectors.toMap(Emp::dept, Emp::salary, Integer::sum, TreeMap::new));
        System.out.println(payrollByDept);                               // {ENG=215, HR=60, SALES=155}

        Map<String, Emp> topPaid = emps.stream()
                .collect(Collectors.toMap(Emp::dept, Function.identity(),
                        BinaryOperator.maxBy(Comparator.comparingInt(Emp::salary)), TreeMap::new));
        topPaid.forEach((d, e) -> System.out.print(d + "=" + e.name() + " "));
        System.out.println();                                            // ENG=Asha HR=Meera SALES=Dev

        // keep the first one seen and preserve encounter order
        Map<String, String> firstPerDept = emps.stream()
                .collect(Collectors.toMap(Emp::dept, Emp::name, (first, second) -> first, LinkedHashMap::new));
        System.out.println(firstPerDept);                                // {ENG=Asha, SALES=Kiran, HR=Meera}

        // a null value is rejected even though HashMap itself allows null values
        try {
            Stream.of("a", "b").collect(Collectors.toMap(s -> s, s -> s.equals("b") ? null : s));
        } catch (NullPointerException e) {
            System.out.println("toMap: NullPointerException for a null value");
        }
    }
}
```

### `groupingBy` aur downstream collectors

`groupingBy(classifier)` SQL ke `GROUP BY` jaisa hai: classifier har element ki key nikalta hai, aur result `Map<K, List<T>>` (default `HashMap` + `toList()`). Asli taakat **downstream collector** mein hai: har group ke elements ke saath kya karna hai. Teen-argument form `groupingBy(classifier, mapFactory, downstream)` map ka type bhi chunne deta hai (sorted keys ke liye `TreeMap::new`).

| Downstream | Har group ki value | Use |
|---|---|---|
| (default) `toList()` | `List<T>` | group ke saare elements |
| `counting()` | **`Long`** | har group mein kitne |
| `summingInt/Long/Double(fn)` | `Integer`/`Long`/`Double` | total; `summingInt` overflow ho sakta hai |
| `averagingInt/Long/Double(fn)` | `Double` | average |
| `mapping(fn, downstream)` | jo downstream de | sirf naam chahiye, poora object nahi |
| `filtering(pred, downstream)` (9) | | khaali groups bhi bachte hain |
| `flatMapping(fn, downstream)` (9) | | har group ki saari skills/tags |
| `toSet()`, `toCollection(TreeSet::new)` | `Set<T>` | unique values per group |
| `minBy/maxBy(cmp)` | **`Optional<T>`** | har group ka top/bottom |
| `collectingAndThen(c, fn)` | `fn` ka result | Optional unwrap, ya unmodifiable banana |
| `joining(", ")` | `String` | CSV-style |
| `groupingBy(...)` | nested `Map` | multi-level grouping |

```java
import java.util.*;
import java.util.stream.*;
import static java.util.stream.Collectors.*;

public class GroupingDemo {
    record Emp(String name, String dept, int salary) {}

    public static void main(String[] args) {
        List<Emp> emps = List.of(
                new Emp("Asha", "ENG", 120), new Emp("Ravi", "ENG", 95), new Emp("Kiran", "SALES", 70),
                new Emp("Meera", "HR", 60), new Emp("Dev", "SALES", 85), new Emp("Neha", "ENG", 120));

        // 1-arg groupingBy: HashMap<K, List<T>> (key order not guaranteed)
        Map<String, List<Emp>> byDept = emps.stream().collect(groupingBy(Emp::dept));
        System.out.println(byDept.get("SALES").size());                          // 2

        // 3-arg form: classifier, map factory, downstream collector
        Map<String, Long> headcount = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, counting()));        // counting() gives Long
        System.out.println(headcount);                                          // {ENG=3, HR=1, SALES=2}

        Map<String, List<String>> names = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, mapping(Emp::name, toList())));
        System.out.println(names);                    // {ENG=[Asha, Ravi, Neha], HR=[Meera], SALES=[Kiran, Dev]}

        Map<String, Integer> payroll = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, summingInt(Emp::salary)));
        System.out.println(payroll);                                            // {ENG=335, HR=60, SALES=155}

        Map<String, Double> avg = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, averagingInt(Emp::salary)));
        System.out.println(avg);                                                // {ENG=111.66666666666667, HR=60.0, SALES=77.5}

        Map<String, Set<Integer>> distinctSalaries = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, mapping(Emp::salary, toSet())));
        System.out.println(distinctSalaries.get("ENG").size());                 // 2 : {120, 95}

        // maxBy gives Optional<Emp>; collectingAndThen unwraps it (a group is never empty)
        Map<String, String> topEarner = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new,
                        collectingAndThen(maxBy(Comparator.comparingInt(Emp::salary)), o -> o.get().name())));
        System.out.println(topEarner);                                          // {ENG=Asha, HR=Meera, SALES=Dev}

        // filtering (Java 9) keeps empty groups; filter() before grouping drops them
        Map<String, List<String>> richViaFiltering = emps.stream()
                .collect(groupingBy(Emp::dept, TreeMap::new, filtering(e -> e.salary() > 90, mapping(Emp::name, toList()))));
        Map<String, List<String>> richViaFilter = emps.stream().filter(e -> e.salary() > 90)
                .collect(groupingBy(Emp::dept, TreeMap::new, mapping(Emp::name, toList())));
        System.out.println(richViaFiltering);                                   // {ENG=[Asha, Ravi, Neha], HR=[], SALES=[]}
        System.out.println(richViaFilter);                                      // {ENG=[Asha, Ravi, Neha]}

        // partitioningBy: always exactly two keys, false and true
        Map<Boolean, List<String>> split = emps.stream()
                .collect(partitioningBy(e -> e.salary() >= 100, mapping(Emp::name, toList())));
        System.out.println(split);                    // {false=[Ravi, Kiran, Meera, Dev], true=[Asha, Neha]}
        System.out.println(Stream.<Emp>empty().collect(partitioningBy(e -> e.salary() > 0)));   // {false=[], true=[]}

        // joining with delimiter, prefix and suffix
        System.out.println(emps.stream().map(Emp::name).collect(joining(", ", "Team[", "]")));
        // Team[Asha, Ravi, Kiran, Meera, Dev, Neha]

        // teeing (Java 12): two collectors over one pass, then merge their results
        String range = emps.stream().collect(teeing(
                minBy(Comparator.comparingInt(Emp::salary)),
                maxBy(Comparator.comparingInt(Emp::salary)),
                (min, max) -> min.get().salary() + ".." + max.get().salary()));
        System.out.println(range);                                              // 60..120

        // toCollection: choose the exact collection type
        TreeSet<String> sortedDepts = emps.stream().map(Emp::dept).collect(toCollection(TreeSet::new));
        System.out.println(sortedDepts);                                        // [ENG, HR, SALES]
    }
}
```

Kuch details jo yahan se nikli:

- **`counting()` `Long` deta hai**, `Integer` nahi. `Map<String, Integer>` mein assign karoge toh compile error; aur do `Long` ko `==` se compare kiya toh Trap 8.
- **`maxBy` ties pe pehla element rakhta hai** (`BinaryOperator.maxBy` `compare >= 0` pe left wala lautata hai), isliye ENG mein Asha aaya, Neha nahi. Tie-breaking chahiye toh comparator mein `thenComparing` jodo.
- **`filtering` vs `filter`**: report mein "har department dikhao, chahe count 0 ho" chahiye toh `filtering`, kyunki pehle `filter` kiya toh wo department map mein aayega hi nahi.
- **`partitioningBy`** `groupingBy` ka boolean version hai, par fark ye ki dono keys (`false`, `true`) **hamesha** maujood hoti hain, khaali stream pe bhi. `groupingBy(e -> e.salary() >= 100)` mein jo group khaali ho uski key hi nahi hoti.
- **`teeing`** (Java 12) ek pass mein do collectors chalata hai aur merger se dono results jodta hai: min aur max saath mein, ya sum aur count se average.
- `groupingBy` ke default `HashMap` ka key order unspecified hai; printing ya API response mein order chahiye toh `TreeMap::new`/`LinkedHashMap::new` do.

### Interview-style examples

Ye sawaal machine coding aur "Java round" mein baar baar aate hain. Har ek ka pattern yaad rakho: **frequency = `groupingBy(identity(), counting())`**, **order chahiye = `LinkedHashMap::new`**, **top-K = entries ko comparator se sort + `limit`**.

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class InterviewStreams {
    record Emp(String name, String dept, int salary) {}

    public static void main(String[] args) {
        // 1. Word frequency
        String text = "the cat and the dog and the bird";
        Map<String, Long> freq = Arrays.stream(text.split("\\s+"))
                .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
        System.out.println(freq.get("the") + " " + freq.get("and") + " " + freq.get("cat"));   // 3 2 1

        // 2. Top-K frequent words: count desc, then alphabetical for ties
        List<String> top2 = freq.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed()
                        .thenComparing(Map.Entry.comparingByKey()))
                .limit(2)
                .map(Map.Entry::getKey)
                .toList();
        System.out.println(top2);                                               // [the, and]

        // 3. First non-repeating character: LinkedHashMap keeps the encounter order
        String s = "swiss";
        Optional<Character> firstUnique = s.chars().mapToObj(c -> (char) c)
                .collect(Collectors.groupingBy(Function.identity(), LinkedHashMap::new, Collectors.counting()))
                .entrySet().stream()
                .filter(e -> e.getValue() == 1)
                .map(Map.Entry::getKey)
                .findFirst();
        System.out.println(firstUnique.orElse('-'));                            // w

        // 4. Duplicates in a list
        List<Integer> nums = List.of(4, 1, 4, 7, 1, 9, 4);
        List<Integer> dups = nums.stream()
                .collect(Collectors.groupingBy(Function.identity(), TreeMap::new, Collectors.counting()))
                .entrySet().stream()
                .filter(e -> e.getValue() > 1)
                .map(Map.Entry::getKey)
                .toList();
        System.out.println(dups);                                               // [1, 4]

        List<Emp> emps = List.of(
                new Emp("Asha", "ENG", 120), new Emp("Ravi", "ENG", 95), new Emp("Kiran", "SALES", 70),
                new Emp("Meera", "HR", 60), new Emp("Dev", "SALES", 85), new Emp("Neha", "ENG", 120));

        // 5. Second highest DISTINCT salary
        Optional<Integer> second = emps.stream().map(Emp::salary).distinct()
                .sorted(Comparator.reverseOrder()).skip(1).findFirst();
        System.out.println(second.orElseThrow());                               // 95

        // 6. Department with the highest average salary
        String bestDept = emps.stream()
                .collect(Collectors.groupingBy(Emp::dept, Collectors.averagingInt(Emp::salary)))
                .entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .map(Map.Entry::getKey)
                .orElse("none");
        System.out.println(bestDept);                                           // ENG

        // 7. Group anagrams: the sorted letters are the key
        List<String> words = List.of("eat", "tea", "tan", "ate", "nat", "bat");
        Collection<List<String>> groups = words.stream()
                .collect(Collectors.groupingBy(w -> {
                    char[] c = w.toCharArray();
                    Arrays.sort(c);
                    return new String(c);
                }, LinkedHashMap::new, Collectors.toList()))
                .values();
        System.out.println(groups);                                             // [[eat, tea, ate], [tan, nat], [bat]]

        // 8. Names of the top 3 earners, highest first, ties by name
        System.out.println(emps.stream()
                .sorted(Comparator.comparingInt(Emp::salary).reversed().thenComparing(Emp::name))
                .limit(3).map(Emp::name).toList());                            // [Asha, Neha, Ravi]
    }
}
```

Example 5 mein `distinct()` zaroori hai: Asha aur Neha dono 120 pe hain, bina `distinct` ke "second highest" bhi 120 aata. Ye wahi "Nth highest salary" problem hai jo [SQL track](#/track/sql) mein `DENSE_RANK` se hota hai. Example 2 mein `Map.Entry.<String, Long>comparingByValue()` ka type witness zaroori hai, warna `.reversed()` ke baad compiler types infer nahi kar pata. DSA mein yahi problems ([Top K Frequent Words](#/topic/dsa-14), [Group Anagrams](#/topic/dsa-02)) heap/HashMap se O(n log k) mein karna sikhaya jaata hai; stream version saaf hai par poora sort O(n log n) karta hai. Interview mein ye trade-off bolo.

::: interview
"Har department ka highest paid employee nikaalo" pe do valid jawab hain, aur dono jaanna plus point hai: `groupingBy(Emp::dept, collectingAndThen(maxBy(comparingInt(Emp::salary)), Optional::get))`, ya `toMap(Emp::dept, identity(), BinaryOperator.maxBy(comparingInt(Emp::salary)))`. Pehla downstream collectors ki samajh dikhata hai, doosra chhota hai aur `Optional` unwrap nahi karna padta. Saath mein bolo ki ties pe pehla employee aayega, aur deterministic output chahiye toh comparator mein `thenComparing(Emp::name)`.
:::

## Stream Gatherers (Java 24)

Intermediate operations ki list fixed thi: `map`, `filter`, `distinct`... "Teen-teen ke batches banao", "sliding window ka average", "running total" jaisa kuch chahiye tha toh stream tod ke loop likhna padta tha. Terminal side pe `Collector` extension point tha; intermediate side pe kuch nahi. **Stream Gatherers** yahi gap bharte hain: Java 22 aur 23 mein preview, **Java 24 mein final (JEP 485)**, toh Java 25 LTS pe bina flags ke chalte hain.

`stream.gather(gatherer)` ek naya intermediate op hai, aur `java.util.stream.Gatherers` mein paanch built-in gatherers hain:

| Gatherer | Kya karta hai |
|---|---|
| `windowFixed(n)` | n-n ke non-overlapping batches (aakhri chhota ho sakta hai) |
| `windowSliding(n)` | n size ki sliding windows, ek-ek khiskate hue |
| `scan(init, fn)` | running accumulation: har input pe ek output (prefix sum) |
| `fold(init, fn)` | poore stream ka ek result, jo aage stream mein jaata hai |
| `mapConcurrent(max, fn)` | `fn` ko virtual threads pe chalata hai, max concurrency ke saath, output order bachake |

Custom gatherer chaar hisson se banta hai, `Collector` jaisa hi: **initializer** (state), **integrator** (har element pe: state update karo, downstream ko `push` karo; `false` lautao toh stream ruk jaati hai), optional **combiner** (parallel) aur **finisher** (end mein bacha hua state flush). `Gatherer.ofSequential(...)` sequential gatherer banata hai, aur `Integrator.ofGreedy` batata hai ki ye gatherer khud se kabhi short-circuit nahi karta.

```java
import java.util.*;
import java.util.stream.*;

public class GatherersDemo {
    // state for the custom gatherer below
    static final class Last<T> {
        T value;
        boolean seen;
    }

    // custom gatherer: drop an element if it equals the one just before it (like Unix "uniq")
    static <T> Gatherer<T, ?, T> dropConsecutiveDuplicates() {
        return Gatherer.<T, Last<T>, T>ofSequential(
                Last::new,                                                  // initializer: fresh state per stream
                Gatherer.Integrator.ofGreedy((last, element, downstream) -> {
                    if (last.seen && Objects.equals(last.value, element)) return true;   // skip, keep going
                    last.seen = true;
                    last.value = element;
                    return downstream.push(element);                        // emit; false = downstream is done
                }));
    }

    public static void main(String[] args) throws Exception {
        List<Integer> nums = List.of(1, 2, 3, 4, 5, 6, 7);

        System.out.println(nums.stream().gather(Gatherers.windowFixed(3)).toList());
        // [[1, 2, 3], [4, 5, 6], [7]]
        System.out.println(nums.stream().gather(Gatherers.windowSliding(3)).toList());
        // [[1, 2, 3], [2, 3, 4], [3, 4, 5], [4, 5, 6], [5, 6, 7]]
        System.out.println(nums.stream().gather(Gatherers.scan(() -> 0, Integer::sum)).toList());
        // [1, 3, 6, 10, 15, 21, 28] : running total, one output per input
        System.out.println(nums.stream().gather(Gatherers.fold(() -> "", (acc, n) -> acc + n)).toList());
        // [1234567] : a single result at the end

        // 3-day moving average with windowSliding
        List<Double> moving = Stream.of(10, 20, 30, 40)
                .gather(Gatherers.windowSliding(3))
                .map(w -> w.stream().mapToInt(Integer::intValue).average().orElse(0))
                .toList();
        System.out.println(moving);                                        // [20.0, 30.0]

        System.out.println(Stream.of("a", "a", "b", "b", "b", "a", "c", "c")
                .gather(dropConsecutiveDuplicates()).toList());           // [a, b, a, c]

        // mapConcurrent: blocking calls on virtual threads, at most 3 at a time, output order preserved
        long start = System.nanoTime();
        List<String> results = Stream.of(1, 2, 3, 4, 5, 6)
                .gather(Gatherers.mapConcurrent(3, id -> {
                    try {
                        Thread.sleep(200);                                  // pretend this is an HTTP call
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                    return "user-" + id + (Thread.currentThread().isVirtual() ? "(v)" : "");
                }))
                .toList();
        long ms = (System.nanoTime() - start) / 1_000_000;
        System.out.println(results + " in ~" + ms + " ms");
    }
}
```

Aakhri line ka sample output (mere teen runs mein 413 se 423 ms ke beech aaya):

```text
[user-1(v), user-2(v), user-3(v), user-4(v), user-5(v), user-6(v)] in ~414 ms
```

Chhe calls, har ek 200 ms, ek waqt mein teen: ~400 ms, sequential ke 1200 ms ki jagah. Result order input wala hi hai, aur `(v)` dikhata hai ki kaam virtual threads pe hua. Parallel stream mein blocking I/O common ForkJoinPool ke gine-chune threads ko atka deta hai ([mt-07](#/topic/mt-07)); `mapConcurrent` isi kaam ke liye bana hai. Virtual threads ki detail [mt-13](#/topic/mt-13) mein. Interview mein Gatherers ka level itna kaafi hai: kya hain, kyun aaye, built-ins ke naam, aur ek custom ka anatomy.

## Infinite streams

Do factory methods infinite streams dete hain, aur Java 9 ka ek variant finite:

- **`Stream.iterate(seed, next)`**: `seed, next(seed), next(next(seed)), ...`. Infinite aur ordered. `limit` ya `takeWhile` zaroori.
- **`Stream.iterate(seed, hasNext, next)`** (Java 9): `for (x = seed; hasNext(x); x = next(x))` ka stream version. Khud finite.
- **`Stream.generate(supplier)`**: har element supplier se. Infinite aur **unordered**. Random IDs, constants, test data.

```java
import java.util.*;
import java.util.concurrent.atomic.*;
import java.util.stream.*;

public class InfiniteStreams {
    record Fib(long a, long b) {
        Fib next() { return new Fib(b, a + b); }
    }

    public static void main(String[] args) {
        // iterate(seed, next): infinite, so limit it
        System.out.println(Stream.iterate(1, x -> x * 2).limit(8).toList());
        // [1, 2, 4, 8, 16, 32, 64, 128]

        // iterate(seed, hasNext, next) (Java 9): a for-loop as a stream, finite by itself
        System.out.println(Stream.iterate(1, x -> x < 1000, x -> x * 3).toList());
        // [1, 3, 9, 27, 81, 243, 729]

        // Fibonacci: carry the state in a record
        System.out.println(Stream.iterate(new Fib(0, 1), Fib::next).map(Fib::a).limit(10).toList());
        // [0, 1, 1, 2, 3, 5, 8, 13, 21, 34]

        // takeWhile stops an infinite stream on a condition
        System.out.println(Stream.iterate(1, x -> x + 1).map(x -> x * x).takeWhile(sq -> sq < 50).toList());
        // [1, 4, 9, 16, 25, 36, 49]

        // generate(supplier): every element comes from the supplier
        AtomicInteger counter = new AtomicInteger();
        System.out.println(Stream.generate(() -> "id-" + counter.incrementAndGet()).limit(3).toList());
        // [id-1, id-2, id-3]
        System.out.println(Stream.generate(() -> "ab").limit(3).collect(Collectors.joining()));   // ababab
    }
}
```

Infinite stream ke saath teen khatre: (1) `limit`/`takeWhile` bhool gaye toh `toList()` kabhi khatam nahi hoga. (2) `sorted` ko saare elements chahiye, toh OOM (upar dekha). (3) `distinct` + `limit(n)` tabhi khatam hota hai jab stream mein sach mein n distinct values hon (Trap 6). Fibonacci jaisi state ho toh use record mein rakho, jaise upar `Fib`.

## Exceptions in streams

Stream mein exception ka behaviour laziness se samjho:

- Exception **terminal op pe** aata hai, kyunki wahi lambdas chalata hai. Stack trace mein `AbstractPipeline`, `ReduceOps` jaise JDK frames ki lambi list hogi; apni lambda wali line dhoondho.
- Pipeline **beech mein ruk jaati hai**. Jo elements pehle process ho chuke, unke side effects ho chuke (DB writes, logs); baaki ka koi result nahi milta.
- Checked exceptions lambda se bahar nahi ja sakte (`Function.apply` kuch declare nahi karta). Wrap karna, `ThrowingFunction` adapter, `UncheckedIOException`: ye sab [chapter 5](#/topic/java-05) mein code ke saath hai.
- Ek kharab element se poora batch fail nahi karna, toh failure ko "zero elements" bana do (`flatMap` + `Stream.empty()`, ya `mapMulti`), ya har element ka result object (success/failure) banao aur baad mein `partitioningBy` karo.

```java
import java.util.*;
import java.util.stream.*;

public class StreamExceptions {
    public static void main(String[] args) {
        List<String> raw = List.of("10", "20", "abc", "40");

        Stream<Integer> parsed = raw.stream()
                .peek(s -> System.out.println("parsing " + s))
                .map(Integer::parseInt);                        // nothing runs here: lazy
        System.out.println("pipeline built");
        try {
            System.out.println(parsed.toList());                // the exception surfaces at the terminal op
        } catch (NumberFormatException e) {
            System.out.println("failed: " + e.getMessage());    // failed: For input string: "abc"
        }

        // Skip bad input instead of failing the whole stream: turn the failure into "no element"
        List<Integer> good = raw.stream()
                .flatMap(s -> {
                    try {
                        return Stream.of(Integer.parseInt(s));
                    } catch (NumberFormatException e) {
                        return Stream.empty();                  // log it in real code
                    }
                })
                .toList();
        System.out.println(good);                               // [10, 20, 40]
    }
}
```

Output: `pipeline built`, phir `parsing 10`, `parsing 20`, `parsing abc`, aur `failed: ...`. `40` tak pipeline pahunchi hi nahi.

**Non-interference**: stream chalte waqt uske source ko modify mat karo. `ArrayList` ka spliterator end mein `modCount` check karta hai aur `ConcurrentModificationException` deta hai, par **saare elements process karne ke baad** (Trap 7), toh side effects ho chuke hote hain. Naya data chahiye toh stream se naya collection banao.

## Performance: stream ya loop?

Streams free nahi hain: pipeline ke stage objects, lambda objects, `Optional`, aur sabse bada, **boxing**. Par JIT simple pipelines ko kaafi achhe se optimise karta hai. Ek rough comparison: 50 lakh `int` mein se even numbers ke squares ka sum, chaar tareekon se. Har round ek baar `nanoTime`, JMH nahi, toh sirf andaaza hai:

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class LoopVsStream {
    static final int N = 5_000_000;

    public static void main(String[] args) {
        int[] arr = new Random(42).ints(N, 0, 1000).toArray();
        List<Integer> boxed = Arrays.stream(arr).boxed().toList();

        for (int round = 1; round <= 5; round++) {                 // early rounds include JIT warm-up
            long t1 = time(() -> {
                long sum = 0;
                for (int x : arr) if (x % 2 == 0) sum += (long) x * x;
                return sum;
            });
            long t2 = time(() -> Arrays.stream(arr).filter(x -> x % 2 == 0).asLongStream().map(x -> x * x).sum());
            long t3 = time(() -> boxed.stream().filter(x -> x % 2 == 0).mapToLong(x -> (long) x * x).sum());
            long t4 = time(() -> boxed.stream().filter(x -> x % 2 == 0).map(x -> (long) x * x).reduce(0L, Long::sum));
            System.out.printf("round %d: loop %d ms | IntStream %d ms | List<Integer> + mapToLong %d ms | List<Integer> + reduce %d ms%n",
                    round, t1, t2, t3, t4);
        }
    }

    static long time(Supplier<Long> work) {
        long start = System.nanoTime();
        long result = work.get();
        if (result == 42) System.out.println();                      // use the result so it is not dead code
        return (System.nanoTime() - start) / 1_000_000;
    }
}
```

Sample output (mera laptop, JDK 25; har run mein numbers thode alag):

```text
round 1: loop 15 ms | IntStream 24 ms | List<Integer> + mapToLong 58 ms | List<Integer> + reduce 115 ms
round 2: loop 18 ms | IntStream 13 ms | List<Integer> + mapToLong 42 ms | List<Integer> + reduce 84 ms
round 3: loop 17 ms | IntStream 15 ms | List<Integer> + mapToLong 41 ms | List<Integer> + reduce 77 ms
round 4: loop 19 ms | IntStream 20 ms | List<Integer> + mapToLong 50 ms | List<Integer> + reduce 75 ms
round 5: loop 14 ms | IntStream 14 ms | List<Integer> + mapToLong 42 ms | List<Integer> + reduce 61 ms
```

Kya seekha: (1) Warm-up ke baad `int[]` pe loop aur `IntStream` lagbhag barabar. "Stream slow hai" by default sach nahi. (2) `List<Integer>` wala version ~3x slow: data khud boxed hai, har element ek alag object, pointer chasing aur cache misses. (3) `map` + `reduce(0L, Long::sum)` aur slow: har step pe naya `Long` box hota hai. **Bada farak stream vs loop ka nahi, primitive vs boxed ka hai.** Asli decision ke liye JMH se naapo.

Kab **loop** behtar hai (readability ke liye, speed ke liye nahi):

- Early exit ki complex condition, `break`/`continue` labels, ya ek saath kai accumulators update karne hain.
- Index chahiye (`i` aur `i + 1` compare karna, two pointers, sliding window). DSA mein loops hi likho.
- Checked exceptions, ya local variables badalne hain (lambda sirf effectively final capture karta hai, [chapter 1](#/topic/java-01)).
- Debugging: loop pe breakpoint seedha lagta hai; lambda chain mein step karna mushkil.

Kab **stream** behtar: transformation, filtering, grouping, aggregation, jahan code "kya chahiye" bolta hai, "kaise" nahi. Lambda 2-3 lines se lambi ho toh usse named method mein nikaalo aur method reference use karo. Parallel sirf naap ke, [mt-07](#/topic/mt-07) ke NQ rule ke saath.

## Optional: "shayad value hai, shayad nahi"

### Kis liye bana hai

`Optional<T>` ek chhota container hai jisme ya toh ek non-null value hai, ya kuch nahi. Javadoc saaf kehta hai: ye **primarily method return type** ke liye hai, jahan "koi result nahi" represent karna zaroori ho aur `null` lautana galti karwa sakta ho. `User findUser(id)` padh ke nahi pata chalta ki null aa sakta hai; `Optional<User> findUser(id)` signature mein hi bol deta hai "ho sakta hai na mile", aur caller ko handle karne pe majboor karta hai. Javadoc ye bhi kehta hai ki `Optional` type ka variable **khud kabhi null nahi hona chahiye**.

Ye `null` ko poori language se hataane ke liye nahi bana. Fields, parameters, collections ke andar ye galat tool hai (anti-patterns neeche).

### Banana, chain karna, value nikalna

- **Banana**: `Optional.of(x)` (x null hua toh turant NPE; jab pakka pata ho ki non-null hai), `Optional.ofNullable(x)` (null ho toh empty), `Optional.empty()`.
- **Transform**: `map(fn)` value ho toh `fn` lagata hai, aur `fn` ne `null` lautaya toh result **empty** (NPE nahi). `flatMap(fn)` tab jab `fn` khud `Optional` lautata hai, warna `Optional<Optional<T>>` banega. `filter(pred)` condition fail ho toh empty.
- **Value nikalna**: `orElse(default)`, `orElseGet(supplier)`, `orElseThrow()` (Java 10, `get()` ka saaf naam: empty pe `NoSuchElementException`), `orElseThrow(() -> new XNotFound(id))`.
- **Action**: `ifPresent(consumer)`, `ifPresentOrElse(consumer, runnable)` (9).
- **Fallback aur stream**: `or(() -> otherOptional)` (9) lazily doosra source try karta hai; `stream()` (9) Optional ko 0 ya 1 element ka stream banata hai, `flatMap(Optional::stream)` empties hataane ka idiom hai. `isEmpty()` (11).

```java
import java.util.*;

public class OptionalBasics {
    record Address(String city, String pincode) {}
    record User(String name, Address address, String email) {}

    static final Map<Integer, User> DB = Map.of(
            1, new User("Asha", new Address("Pune", "411001"), "asha@x.com"),
            2, new User("Ravi", null, null));

    static Optional<User> findUser(int id) {
        return Optional.ofNullable(DB.get(id));            // absent id -> Optional.empty()
    }

    static Optional<String> emailOf(User u) {
        return Optional.ofNullable(u.email());
    }

    public static void main(String[] args) {
        Optional<String> a = Optional.of("x");
        Optional<String> b = Optional.ofNullable(null);
        Optional<String> c = Optional.empty();
        System.out.println(a + " " + b + " " + c);         // Optional[x] Optional.empty Optional.empty
        try {
            Optional.of(null);
        } catch (NullPointerException e) {
            System.out.println("Optional.of(null): NPE");
        }

        // map: null-safe navigation. A null result from the mapper becomes Optional.empty()
        for (int id : new int[] {1, 2, 3}) {
            String city = findUser(id)
                    .map(User::address)
                    .map(Address::city)
                    .orElse("unknown");
            System.out.print(city + " ");
        }
        System.out.println();                              // Pune unknown unknown

        // flatMap: the mapper itself returns an Optional, so don't wrap twice
        Optional<Optional<String>> nested = findUser(1).map(OptionalBasics::emailOf);
        Optional<String> flat = findUser(1).flatMap(OptionalBasics::emailOf);
        System.out.println(nested + " " + flat);           // Optional[Optional[asha@x.com]] Optional[asha@x.com]

        // filter keeps the value only if the predicate passes
        System.out.println(findUser(1).map(User::name).filter(n -> n.startsWith("R")));   // Optional.empty

        // ifPresentOrElse (Java 9), or (Java 9), stream (Java 9), isEmpty (Java 11)
        findUser(3).ifPresentOrElse(
                u -> System.out.println("found " + u.name()),
                () -> System.out.println("no user 3"));    // no user 3
        Optional<User> fallback = findUser(3).or(() -> findUser(1));     // lazily try another source
        System.out.println(fallback.map(User::name).orElseThrow());       // Asha
        List<String> emails = List.of(1, 2, 3).stream()
                .map(OptionalBasics::findUser)
                .flatMap(Optional::stream)                 // drop the empties
                .flatMap(u -> emailOf(u).stream())
                .toList();
        System.out.println(emails + " " + findUser(9).isEmpty());          // [asha@x.com] true

        try {
            findUser(9).get();                             // get() on empty
        } catch (NoSuchElementException e) {
            System.out.println(e.getMessage());            // No value present
        }
        try {
            findUser(9).orElseThrow(() -> new IllegalArgumentException("user 9 not found"));
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());            // user 9 not found
        }
    }
}
```

`findUser(2).map(User::address).map(Address::city)` wali chain purane `if (u != null && u.getAddress() != null) ...` ka replacement hai: beech mein koi bhi step null de, chain empty ban jaati hai aur end mein `orElse`.

### `orElse` vs `orElseGet`: eager vs lazy

Sabse zyada poocha jaane wala Optional sawaal. `orElse(x)` ek normal method hai, toh Java **call se pehle argument evaluate karta hai**, chahe Optional mein value ho ya na ho. `orElseGet(supplier)` ek function leta hai jo **sirf empty hone pe** chalta hai. Proof:

```java
import java.util.*;

public class OrElseVsOrElseGet {
    static int dbCalls = 0;

    static String loadDefaultFromDb() {
        dbCalls++;
        System.out.println("  (expensive DB call)");
        return "default";
    }

    public static void main(String[] args) {
        Optional<String> present = Optional.of("cached");

        System.out.println("orElse:");
        String r1 = present.orElse(loadDefaultFromDb());          // argument is evaluated BEFORE the call
        System.out.println("  result = " + r1 + ", dbCalls = " + dbCalls);

        System.out.println("orElseGet:");
        String r2 = present.orElseGet(OrElseVsOrElseGet::loadDefaultFromDb);   // supplier runs only if empty
        System.out.println("  result = " + r2 + ", dbCalls = " + dbCalls);

        System.out.println("orElseGet on empty:");
        String r3 = Optional.<String>empty().orElseGet(OrElseVsOrElseGet::loadDefaultFromDb);
        System.out.println("  result = " + r3 + ", dbCalls = " + dbCalls);
    }
}
```

```text
orElse:
  (expensive DB call)
  result = cached, dbCalls = 1
orElseGet:
  result = cached, dbCalls = 1
orElseGet on empty:
  (expensive DB call)
  result = default, dbCalls = 2
```

Value maujood thi, phir bhi `orElse` ne DB call kar di; result mein use nahi hua par kaam ho gaya. Ye sirf performance ka sawaal nahi: `orElse(userRepo.save(new User(...)))` har baar ek naya user **insert** karega. Rule: default ek constant ya pehle se bana object ho (`orElse("unknown")`, `orElse(List.of())`) toh `orElse`; koi computation, I/O ya side effect ho toh `orElseGet`. Exception ke liye `orElseThrow(() -> ...)`, jo khud lazy hai.

### Anti-patterns

| Anti-pattern | Problem | Behtar |
|---|---|---|
| Field `Optional<String> middleName` | `Optional` `Serializable` nahi hai (session ya cache mein serialize hone wale objects toot jaate hain), har field pe extra object, aur field khud null ho sakta hai | nullable field, getter `Optional.ofNullable(middleName)` lautaye |
| Parameter `void send(Optional<String> cc)` | caller ko wrap karna padta hai, aur teen states ban jaati hain: value, empty, `null` Optional | overloads, ya nullable parameter + validation |
| `Optional<List<T>>`, `List<Optional<T>>` | khaali collection pehle se "kuch nahi" ka matlab deta hai | khaali list lautao; stream mein `flatMap(Optional::stream)` |
| `opt.get()` bina check | empty pe `NoSuchElementException: No value present` | `orElseThrow(...)`, `orElse`, `map` |
| `if (opt.isPresent()) { use(opt.get()); }` | null check hi hai, bas lamba | `opt.ifPresent(this::use)`, `map(...).orElse(...)` |
| `Optional<Optional<T>>` | Optional-returning function pe `map` | `flatMap` |
| Optional-returning method se `return null` | caller `.map` karega aur NPE; poora point khatam | `return Optional.empty()` |
| `Optional.of(maybeNull)` | value null hui toh NPE | `Optional.ofNullable` |
| `opt1 == opt2`, `synchronized (opt)` | `Optional` value-based class hai, identity pe bharosa nahi | `equals` |
| `orElse(expensiveCall())` | eager evaluation | `orElseGet` |

Primitive versions `OptionalInt`, `OptionalLong`, `OptionalDouble` boxing bachate hain (`IntStream.max()` yahi deta hai), par inme `map`/`filter`/`flatMap` nahi hain.

### Spring Data mein Optional

Spring Data ka `CrudRepository` `Optional<T> findById(ID id)` deta hai, aur derived queries bhi `Optional` lauta sakti hain. Service layer ka standard pattern:

```java nocheck
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);                   // derived query returning Optional
}

@Service
public class UserService {
    private final UserRepository repo;

    public UserService(UserRepository repo) {
        this.repo = repo;
    }

    public UserDto get(Long id) {
        return repo.findById(id)                                // Optional<User>
                .map(UserDto::from)
                .orElseThrow(() -> new UserNotFoundException(id));   // @ControllerAdvice maps it to 404
    }

    public User findOrCreate(String email) {
        return repo.findByEmail(email)
                .orElseGet(() -> repo.save(new User(email)));    // orElse here would INSERT every time
    }
}
```

`findOrCreate` mein `orElse(repo.save(...))` likha toh user pehle se hone pe bhi naya row insert hoga (ya unique constraint pe exception): yahi upar wala eager evaluation bug, production version. `getReferenceById(id)` alag cheez hai: wo DB hit kiye bina ek lazy proxy deta hai, aur row na ho toh `EntityNotFoundException` tab aata hai jab proxy ka state padha jaaye. Persistence context aur proxies [Spring JPA chapter](#/topic/spring-08) mein, exception → 404 mapping [`@ControllerAdvice` chapter](#/topic/spring-07) mein.

::: tip
Optional return karne wale method ka naam aur signature hi documentation hai: `Optional<User> findByEmail` bolta hai "na mile toh normal hai". Jahan absence ek **bug** hai (config key missing, ID jo abhi insert kiya), wahan Optional mat lautao; seedha exception phenko. Har cheez ko Optional mein lapetna null checks ko bas `.orElse(null)` mein badal deta hai.
:::

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho. Saare outputs JDK 25 pe chala ke liye gaye hain.

### Trap 1: ek stream, do raaste

```java
import java.util.*;
import java.util.stream.*;

public class STrap1 {
    public static void main(String[] args) {
        Stream<String> base = Stream.of("java", "kotlin", "go").filter(s -> s.length() > 2);
        Stream<String> upper = base.map(String::toUpperCase);
        try {
            Stream<Integer> lengths = base.map(String::length);
            System.out.println(lengths.toList());
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());
        }
        System.out.println(upper.toList());
    }
}
```

**Answer: `stream has already been operated upon or closed`, phir `[JAVA, KOTLIN]`.** Sirf terminal op nahi, **intermediate op bhi stream ko "link" kar deta hai**. `base.map(...)` pehli baar call hote hi `base` ka kaam khatam; doosri baar `base.map(...)` pe exception isi line pe aaya, kisi terminal op pe nahi. `upper` wali pipeline theek chali (`"go"` ko filter ne hata diya). Branch karna ho toh `Supplier<Stream<T>>`, ya pehle `toList()` karke list se do alag streams.

### Trap 2: `peek` jo print hi nahi karta

```java
import java.util.*;
import java.util.stream.*;

public class STrap2 {
    public static void main(String[] args) {
        List<String> names = List.of("a", "b", "c");
        names.stream().peek(n -> System.out.println("peek1 " + n)).map(String::toUpperCase);
        System.out.println("---");
        long n1 = names.stream().peek(n -> System.out.println("peek2 " + n)).count();
        System.out.println("count = " + n1);
        long n2 = names.stream().filter(n -> !n.equals("b")).peek(n -> System.out.println("peek3 " + n)).count();
        System.out.println("count = " + n2);
    }
}
```

**Answer: `---`, `count = 3`, `peek3 a`, `peek3 c`, `count = 2`.** Pehli line mein terminal op hi nahi, toh `peek1` kabhi nahi chala. Doosri mein source ek `List` hai jiska size pata hai, aur `peek` ginti nahi badalta, toh `count()` ne pipeline chalaye bina 3 lauta diya; `peek2` ek baar bhi print nahi hua (ye `count` ke javadoc ka hi example hai). Teesri mein `filter` ginti badal sakta hai, toh pipeline sach mein chali. Moral: `peek`/`map` ke side effects pe kabhi bharosa mat karo.

### Trap 3: `sorted` aur `findFirst` ka order

```java
import java.util.*;
import java.util.stream.*;

public class STrap3 {
    public static void main(String[] args) {
        Optional<String> first = Stream.of("b", "a", "c")
                .map(s -> {
                    System.out.println("map " + s);
                    return s;
                })
                .sorted()
                .filter(s -> {
                    System.out.println("filter " + s);
                    return true;
                })
                .findFirst();
        System.out.println(first.get());
    }
}
```

**Answer: `map b`, `map a`, `map c`, `filter a`, `a`.** `sorted` barrier hai, toh upstream `map` teeno pe pehle chala. Sort ke baad `a` neeche gaya, `filter` ne pass kiya, `findFirst` ko jawab mil gaya, aur sorted ne `b`, `c` aage bheje hi nahi (JDK ka sorting sink downstream ka cancellation check karta hai). `sorted` hata do toh output vertical ho jaata: `map b`, `filter b`, `b`, aur `a`, `c` tak pipeline pahunchti hi nahi.

### Trap 4: `toMap` aur same length

```java
import java.util.*;
import java.util.stream.*;

public class STrap4 {
    public static void main(String[] args) {
        List<String> fruits = List.of("apple", "kiwi", "mango");
        Map<Integer, String> byLength = fruits.stream()
                .collect(Collectors.toMap(String::length, f -> f));
        System.out.println(byLength);
    }
}
```

**Answer: `Exception in thread "main" java.lang.IllegalStateException: Duplicate key 5 (attempted merging values apple and mango)`.** `"apple"` aur `"mango"` dono ki length 5. Bina merge function ke `toMap` clash pe exception phenkta hai, chupchaap overwrite nahi karta (`HashMap.put` se ulta). Fix intent pe depend karta hai: `toMap(String::length, f -> f, (x, y) -> x)` (pehla rakho), `(x, y) -> x + "," + y` (jodo), ya `groupingBy(String::length)` agar saare chahiye. Unit test ke chhote data mein ye kabhi nahi phatta, production ke pehle duplicate pe phatta hai.

### Trap 5: `orElse` ne sequence kha liya

```java
import java.util.*;

public class STrap5 {
    static int sequence = 100;

    static int nextId() {
        return ++sequence;                       // imagine a DB sequence or an INSERT
    }

    public static void main(String[] args) {
        Optional<Integer> existing = Optional.of(7);
        int id1 = existing.orElse(nextId());
        int id2 = existing.orElseGet(STrap5::nextId);
        int id3 = Optional.<Integer>empty().orElse(nextId());
        System.out.println(id1 + " " + id2 + " " + id3 + " sequence=" + sequence);
    }
}
```

**Answer: `7 7 102 sequence=102`.** `id1` ke liye value maujood thi, phir bhi `orElse` ka argument `nextId()` pehle evaluate hua: 101 bekaar gaya. `orElseGet` ne supplier call hi nahi kiya. `id3` empty tha, toh 102 mila. Real life mein yahi "gap in invoice numbers" ya "duplicate row insert" bug banta hai.

### Trap 6: `distinct` + `limit` jo kabhi khatam nahi hota

```java
import java.util.*;
import java.util.stream.*;

public class STrap6 {
    public static void main(String[] args) throws Exception {
        System.out.println(Stream.iterate(0, i -> (i + 1) % 3).distinct().limit(3).toList());

        Thread t = new Thread(() ->
                System.out.println(Stream.iterate(0, i -> (i + 1) % 3).distinct().limit(4).toList()));
        t.setDaemon(true);                       // lets the JVM exit even if this never finishes
        t.start();
        t.join(1000);
        System.out.println("limit(4) still running after 1s: " + t.isAlive());
    }
}
```

**Answer: `[0, 1, 2]`, phir `limit(4) still running after 1s: true`.** Stream `0, 1, 2, 0, 1, 2, ...` hamesha chalti hai, aur usme sirf teen distinct values hain. `limit(3)` ko teen mil gaye, done. `limit(4)` chautha distinct element dhoondhta rehta hai jo kabhi nahi aayega: infinite loop, 100% CPU. (Demo daemon thread mein hai taaki program khatam ho sake.) Infinite stream pe `sorted` aur bura hai: wo buffer karta rehta hai aur `OutOfMemoryError` deta hai. Rule: infinite stream pe stateful op lagane se pehle socho ki wo kabhi "bas" bol payega ya nahi.

### Trap 7: stream ke andar source mein add

```java
import java.util.*;

public class STrap7 {
    public static void main(String[] args) {
        List<Integer> prices = new ArrayList<>(List.of(100, 200, 300));
        try {
            prices.stream()
                    .filter(p -> p >= 200)
                    .forEach(p -> prices.add(p / 2));   // add a discounted copy to the same list
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getSimpleName());
        }
        System.out.println(prices);
    }
}
```

**Answer: `ConcurrentModificationException`, phir `[100, 200, 300, 100, 150]`.** Exception aaya, par **list badal chuki hai**. `ArrayList` ka spliterator saare original elements traverse karta hai aur `modCount` sirf end mein check karta hai, toh dono `add` ho gaye aur phir CME. Matlab exception ne data corruption roka nahi, bas baad mein bataya. Ye stream ka non-interference rule hai: source ko pipeline ke dauraan mat chhuo. Sahi: `List<Integer> discounted = prices.stream().filter(...).map(p -> p / 2).toList(); prices.addAll(discounted);`.

### Trap 8: `counting()` aur `==`

```java
import java.util.*;
import java.util.stream.*;

public class STrap8 {
    public static void main(String[] args) {
        Map<Boolean, Long> counts = IntStream.range(0, 2000).boxed()
                .collect(Collectors.partitioningBy(i -> i % 2 == 0, Collectors.counting()));
        System.out.println(counts);
        System.out.println(counts.get(true) == counts.get(false));
        System.out.println(counts.get(true).equals(counts.get(false)));
    }
}
```

**Answer: `{false=1000, true=1000}`, `false`, `true`.** `counting()` `Long` object deta hai. `==` do objects ke references compare karta hai, values nahi. `Long.valueOf` sirf -128 se 127 tak cached objects deta hai ([chapter 1 ke Integer cache](#/topic/java-01) jaisa), toh 1000 ke do alag objects bane. Chhote test data (count 3 vs 3) pe `==` `true` deta aur bug chhup jaata. Fix: `equals`, ya `long` mein unbox karke compare: `counts.get(true).longValue() == counts.get(false)`.

::: card
@q Stream kya hai? Collection se kaise alag hai?
@a Stream data structure nahi, kisi source (collection, array, range, file, generator) ke upar operations ki pipeline hai. Collection data store karta hai aur baar baar iterate ho sakta hai; stream kuch store nahi karta, source ko modify nahi karta, lazy hai, infinite ho sakta hai, aur sirf ek baar consume hota hai. Dobara use karo toh `IllegalStateException: stream has already been operated upon or closed`.
:::

::: card
@q Intermediate aur terminal operations mein kya farak hai?
@a Intermediate ops (`filter`, `map`, `sorted`, `distinct`, `limit`) naya Stream lautate hain aur lazy hain: sirf pipeline ka plan banate hain. Terminal op (`toList`, `collect`, `forEach`, `reduce`, `count`, `findFirst`) result ya side effect deta hai aur wahi poori pipeline chalata hai. Ek pipeline mein exactly ek terminal op hota hai; uske bina koi lambda nahi chalti.
:::

::: card
@q Stream mein laziness ka matlab kya hai, aur elements kis order mein process hote hain?
@a Terminal op aane tak kuch nahi chalta. Jab chalta hai, toh har element poori pipeline se ek-ek karke guzarta hai (vertical): `a1` filter phir map, phir `b2`. "Pehle sab filter, phir sab map" nahi. JDK har stage ko `Sink` mein wrap karke ek pass mein chalata hai, isliye temporary lists nahi banti aur `limit`/`findFirst` jaldi ruk sakte hain. Exception: `sorted` jaisa barrier, jo pehle saare elements buffer karta hai.
:::

::: card
@q Short-circuiting operations kaunse hain?
@a Terminal: `findFirst`, `findAny`, `anyMatch`, `allMatch`, `noneMatch`; jawab milte hi ruk jaate hain. Intermediate: `limit` aur `takeWhile`. Inhi ki wajah se infinite stream (`Stream.iterate`, `generate`) ke saath kaam ho paata hai. Khaali stream pe `anyMatch` false, `allMatch` aur `noneMatch` true (vacuous truth).
:::

::: card
@q Stateless aur stateful intermediate operations mein kya farak hai? `sorted` khaas kyun hai?
@a Stateless (`filter`, `map`, `flatMap`, `peek`) ko sirf current element chahiye. Stateful ko pichle elements yaad rakhne padte hain: `distinct` (seen set), `sorted`, `limit`/`skip` (count), `takeWhile`/`dropWhile`. `sorted` barrier hai: saare upstream elements buffer karke sort karta hai, phir aage bhejta hai. Isliye infinite stream pe `sorted` kabhi khatam nahi hota (OOM), aur `limit` uske pehle lagana chahiye.
:::

::: card
@q `map` aur `flatMap` mein kya farak hai? `mapMulti` kab?
@a `map` one-to-one hai; function list lautaye toh `Stream<List<T>>` milega. `flatMap` one-to-many hai: har element ka function ek Stream deta hai aur sab ek flat stream mein mil jaate hain (orders → items, sentences → words). `mapMulti` (Java 16) wahi kaam ek sink mein `accept` karke karta hai: har element ke liye naya Stream object nahi banta, aur loop/if/try jaisa imperative logic aasaan hai.
:::

::: card
@q `peek` kab use karna chahiye?
@a Sirf debugging ke liye, javadoc bhi yahi kehta hai. Terminal op na ho toh chalta hi nahi, short-circuit hone pe kuch elements tak pahunchta nahi, aur Java 9+ mein `count()` size pata hone pe pipeline skip kar deta hai, toh `list.stream().peek(...).count()` kuch print nahi karta. Business logic (save, counter, audit) `peek` mein kabhi mat daalo.
:::

::: card
@q `reduce` ke teen forms kya hain? Combiner kab chahiye?
@a (1) `reduce(op)`: identity nahi, toh `Optional<T>`. (2) `reduce(identity, op)`: identity se shuru, khaali stream pe identity. (3) `reduce(identity, accumulator, combiner)`: jab result type element type se alag ho; combiner partial results jodta hai (parallel mein). Identity sach mein identity ho aur op associative ho, warna parallel mein galat answer. Aksar `sum()`, `max()`, collectors zyada saaf hain.
:::

::: card
@q `stream.toList()` aur `collect(Collectors.toList())` mein kya farak hai?
@a `toList()` (Java 16) unmodifiable list deta hai (`add` pe UOE) par nulls allow karta hai. `Collectors.toList()` aaj `ArrayList` deta hai, par javadoc type, mutability ya thread-safety ki koi guarantee nahi deta. `Collectors.toUnmodifiableList()` (Java 10) unmodifiable hai aur null pe NPE deta hai. Mutable list chahiye toh `toCollection(ArrayList::new)`. Migration mein dekho ki koi caller list modify toh nahi karta.
:::

::: card
@q IntStream jaise primitive streams kyun hain?
@a `Stream<Integer>` mein har element ek boxed object hai: allocation, pointer chasing aur unboxing. `IntStream`/`LongStream`/`DoubleStream` primitives pe kaam karte hain aur extra methods dete hain: `sum`, `average` (OptionalDouble), `summaryStatistics`, `range`/`rangeClosed`. `mapToInt` se jaate hain, `boxed`/`mapToObj` se wapas. Mere benchmark mein bada farak stream vs loop ka nahi, primitive vs boxed ka tha.
:::

::: card
@q `Collectors.toMap` mein duplicate keys aur null values ka kya hota hai?
@a Bina merge function ke duplicate key pe `IllegalStateException: Duplicate key K (attempted merging values A and B)`. Teesra argument merge function hai (`Integer::sum`, `(a, b) -> a`), chautha map supplier (`TreeMap::new`, `LinkedHashMap::new`). Null value pe NPE aata hai, jabki HashMap khud null values leta hai, kyunki toMap andar `requireNonNull`/`Map.merge` use karta hai.
:::

::: card
@q `groupingBy` ke downstream collectors kya hote hain? Examples do.
@a `groupingBy(classifier, downstream)` mein downstream batata hai ki har group ke elements ka kya banana hai. Default `toList()`. Common: `counting()` (Long), `summingInt`, `averagingInt` (Double), `mapping(Emp::name, toList())`, `toSet()`, `maxBy` (Optional), `collectingAndThen(maxBy(..), Optional::get)`, `filtering` (khaali groups bachte hain), aur nested `groupingBy`. Teen-arg form map type bhi chunta hai: `groupingBy(f, TreeMap::new, counting())`.
:::

::: card
@q `partitioningBy` aur `groupingBy` mein kya farak hai?
@a `partitioningBy(predicate)` sirf do groups banata hai, `Map<Boolean, ...>`, aur `false` aur `true` dono keys hamesha maujood hoti hain, khaali stream pe bhi. `groupingBy` kisi bhi key type pe group karta hai, aur sirf unhi keys ko rakhta hai jinke elements hain. Boolean split ke liye `partitioningBy` intent bhi saaf dikhata hai.
:::

::: card
@q Stream Gatherers kya hain?
@a Java 24 mein final (JEP 485) feature jo custom intermediate operations deta hai: `stream.gather(gatherer)`. Collector terminal side ka extension point tha, Gatherer intermediate side ka. Built-ins `Gatherers` mein: `windowFixed`, `windowSliding`, `scan` (running total), `fold`, `mapConcurrent` (virtual threads pe concurrent map, order preserved). Custom gatherer mein initializer, integrator (push downstream, `false` = stop), optional combiner aur finisher hote hain.
:::

::: card
@q Stream ke andar exception aaye ya source modify karein toh kya hota hai?
@a Exception terminal op pe aata hai (laziness), pipeline wahin rukti hai, aur pehle process hue elements ke side effects ho chuke hote hain. Checked exceptions lambda se bahar nahi jaate, wrap karna padta hai. Source modify karna non-interference rule todta hai: ArrayList ka spliterator saare elements process karke end mein CME deta hai, toh data badal chuka hota hai. Naya collection banao, source mat chhuo.
:::

::: card
@q Optional kis liye bana hai, aur kahan use nahi karna chahiye?
@a Javadoc ke hisaab se primarily method return type ke liye, jahan "koi result nahi" ek normal outcome hai aur null lautana galti karwa sakta hai (`Optional<User> findByEmail`). Fields mein nahi (Serializable nahi, extra object), parameters mein nahi (teen states ban jaati hain), collections ke saath nahi (khaali list lautao). Optional variable khud kabhi null nahi hona chahiye, aur Optional method se `null` kabhi return mat karo.
:::

::: card
@q `orElse` aur `orElseGet` mein kya farak hai?
@a `orElse(x)` ka argument call se pehle hamesha evaluate hota hai, chahe value maujood ho. `orElseGet(supplier)` supplier sirf empty hone pe chalata hai. Toh `orElse(repo.save(...))` ya `orElse(expensiveCall())` value hone pe bhi chalega: wasted work ya duplicate inserts. Constant default ke liye `orElse`, computation/I-O/side effect ke liye `orElseGet`, error ke liye `orElseThrow(() -> ...)`.
:::

::: card
@q Optional mein `map` aur `flatMap` mein kya farak hai? `get()` kyun avoid karein?
@a `map(fn)` value pe `fn` lagata hai aur result ko wrap karta hai; `fn` null de toh empty Optional. Agar `fn` khud Optional lautata hai toh `map` se `Optional<Optional<T>>` banega, isliye `flatMap`. `get()` empty pe `NoSuchElementException: No value present` deta hai aur `isPresent()` + `get()` bas lamba null check hai. `orElseThrow`, `orElse`, `map`, `ifPresent` use karo.
:::

::: card
@q Stream kab use karein aur loop kab?
@a Stream: transformation, filtering, grouping, aggregation, jahan code "kya chahiye" bolta hai. Loop: index chahiye (two pointers, i aur i+1), complex early exit/break, kai accumulators ek saath, checked exceptions, local variables badalne hain, ya step-by-step debugging. Performance mein simple primitive pipelines loop ke barabar hain warm-up ke baad; asli cost boxing hai. Parallel sirf naap ke.
:::

::: quiz
@q Inme se kaunsa **terminal** operation hai?
@options
- `peek`
- `sorted`
- `flatMap`
- `reduce`
@answer 4
@explain `reduce` result lautata hai aur pipeline chalata hai, isliye terminal hai. `peek`, `sorted` (stateful) aur `flatMap` intermediate hain: naya Stream lautate hain aur lazy hain.
:::

::: quiz
@q Ye program kya print karega?
```java
import java.util.stream.*;

public class QLazy {
    public static void main(String[] args) {
        Stream.of("x", "y").peek(System.out::println).map(String::toUpperCase);
        System.out.println("end");
    }
}
```
@options
- `x`, `y`, `end`
- `X`, `Y`, `end`
- Sirf `end`
- `IllegalStateException`
@answer 3
@explain Pipeline mein koi terminal operation nahi hai, toh intermediate ops (`peek`, `map`) kabhi chalte hi nahi. Streams lazy hain: kaam sirf terminal op pe hota hai.
:::

::: quiz
@q `Stream.of(1, 2, 3, 4, 5).filter(x -> x > 2).findFirst()` mein `filter` ki lambda kitni baar chalegi?
@options
- 1
- 3
- 5
- 0, kyunki findFirst lazy hai
@answer 2
@explain Elements ek-ek karke aate hain: 1 (fail), 2 (fail), 3 (pass). `findFirst` short-circuiting hai, toh 3 milte hi pipeline ruk jaati hai; 4 aur 5 kabhi filter tak nahi pahunchte. Result `Optional[3]`.
:::

::: quiz
@q `Stream.of(1, 3, 5, 2, 7).takeWhile(x -> x % 2 == 1).toList()` ka result kya hai?
@options
- [1, 3, 5, 7]
- [1, 3, 5]
- [2, 7]
- [1]
@answer 2
@explain `takeWhile` pehli failure (2) pe ruk jaata hai, baad mein 7 odd ho toh bhi nahi leta. `filter` hota toh [1, 3, 5, 7] aata. `dropWhile` same predicate ke saath [2, 7] deta.
:::

::: quiz
@q `List.of()` (khaali list) pe `list.stream().allMatch(x -> x > 0)` kya lautata hai?
@options
- `true`
- `false`
- `NoSuchElementException`
- `Optional.empty`
@answer 1
@explain Khaali stream pe `allMatch` aur `noneMatch` `true` dete hain (koi element condition fail nahi karta: vacuous truth), aur `anyMatch` `false`. Business logic mein dhyan: khaali cart pe `allMatch(Order::isPaid)` true aayega.
:::

::: quiz
@q `emps.stream().collect(Collectors.groupingBy(Emp::dept, Collectors.counting()))` ka type kya hai?
@options
- `Map<String, Integer>`
- `Map<String, Long>`
- `Map<String, List<Emp>>`
- `Map<String, int>`
@answer 2
@explain `counting()` hamesha `Long` deta hai. Isliye `Map<String, Integer>` mein assign karna compile error hai, aur do counts ko `==` se compare karna 127 se upar galat answer deta hai (boxed objects ka reference compare).
:::

::: quiz
@q `User` record mein `nickname` null hai. `Optional.of(user).map(User::nickname)` kya deta hai?
@options
- `NullPointerException`
- `Optional[null]`
- `Optional.empty`
- `NoSuchElementException`
@answer 3
@explain `Optional.map` mapper ke result ko `Optional.ofNullable` jaisa wrap karta hai, toh null result empty Optional ban jaata hai. Isiliye `map` chains null-safe navigation ke liye use hoti hain. NPE tab aata jab `Optional.of(user.nickname())` likhte.
:::

::: quiz
@q `Optional<String> cached = Optional.of("hit");` ke saath `cached.orElse(loadFromDb())` mein `loadFromDb()` call hoga?
@options
- Nahi, kyunki value maujood hai
- Haan, argument call se pehle hamesha evaluate hota hai
- Sirf pehli baar
- Compile error, `orElse` ko supplier chahiye
@answer 2
@explain `orElse` normal method hai, toh Java pehle argument evaluate karta hai, phir method call. Value maujood ho toh bhi `loadFromDb()` chalega aur uska result phenk diya jaayega. Lazy behaviour ke liye `orElseGet(() -> loadFromDb())`.
:::

::: quiz
@q `Stream.of("x", null).toList()` ke baare mein kya sahi hai?
@options
- NPE, kyunki `toList()` nulls reject karta hai
- Mutable `ArrayList` milta hai
- Unmodifiable list milti hai jisme `null` allowed hai
- `IllegalStateException`
@answer 3
@explain `Stream.toList()` (Java 16) unmodifiable list deta hai (`add` pe UOE) par nulls allow karta hai: `[x, null]`. `Collectors.toUnmodifiableList()` null pe NPE deta, aur `Collectors.toList()` aaj mutable `ArrayList` deta hai (bina guarantee ke).
:::
