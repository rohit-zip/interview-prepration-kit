# Java 8: lambdas, functional interfaces, method refs

Tum roz lambdas likhte ho: `orders.forEach(o -> ...)`, `Comparator.comparing(User::getName)`, `executor.submit(() -> ...)`, Spring Security mein `http.authorizeHttpRequests(auth -> ...)`. Likhna aasaan hai, par interview mein sawaal "likhna aata hai?" nahi hota. Poochte hain: "`Comparator` mein do abstract methods dikhte hain, phir bhi wo functional interface kyun hai?", "lambda ke andar local variable kyun nahi badal sakte, par field badal sakte ho?", "lambda mein `this` kiska hai?", "`submit(() -> Thread.sleep(100))` compile kyun nahi hota?", "`Integer::toString` pe compiler kyun chillata hai?", "lambda ki `.class` file kahan hai?". Is chapter mein ye sab hai: lambdas kyun aaye, syntax, `java.util.function`, target typing aur overloads, capture ke rules, `this`, method references ke chaar roop, `invokedynamic` wala andar ka kaam, checked exceptions, aur Spring mein lambdas. Functional interface ki basic definition [chapter 4](#/topic/java-04) mein aur effectively final ka intro [chapter 1](#/topic/java-01) mein dekh chuke ho; yahan dono poori depth mein. Streams aur `Optional` agle [chapter 12](#/topic/java-12) mein hain, yahan sirf preview.

## Lambdas kyun aaye: behaviour ko data ki tarah pass karna

Java 8 (March 2014) se pehle "ye code baad mein chalana" ya "ye rule use karna" kehne ka ek hi tareeka tha: ek object banao jo kisi interface ko implement kare. Ek comparison pass karne ke liye poori anonymous class: `new Comparator<Product>() { @Override public int compare(...) { ... } }`. Asli logic ek line ka, baaki paanch line ceremony. Code neeche ki taraf phailta tha aur intent us shor mein chhup jaata tha.

Lambda isi ceremony ko hataata hai. Idea simple hai: **behaviour bhi data hai**. Jaise method ko `int` ya `String` pass karte ho, waise hi "kya karna hai" bhi pass karo. `select(cart, p -> p.pricePaise() > 1_000)` padhte hi samajh aata hai ki kya filter ho raha hai. Ek `select` method har rule ke saath chalega; `filterByPrice`, `filterByStock` jaise alag methods nahi likhne padenge. Ye wahi Strategy pattern hai ([LLD chapter](#/topic/lld-09)), bas bina class banaye.

Java 8 (JSR 335) ek package deal tha: lambdas + method references + `java.util.function` + **default methods**. Default methods isliye chahiye the taaki `Iterable` ko `forEach` aur `Collection` ko `removeIf` aur `stream()` jaise naye methods mil sakein, bina duniya bhar ki existing implementations tode ([chapter 4](#/topic/java-04)). In sab ke upar Streams API bani.

```java
import java.util.*;
import java.util.function.*;

public class WhyLambdas {
    record Product(String name, int pricePaise, boolean inStock) {}

    // Behaviour as a parameter: one method, any rule
    static List<String> select(List<Product> items, Predicate<Product> rule) {
        List<String> out = new ArrayList<>();
        for (Product p : items) {
            if (rule.test(p)) out.add(p.name());
        }
        return out;
    }

    public static void main(String[] args) {
        List<Product> cart = new ArrayList<>(List.of(
                new Product("pen", 2_000, true), new Product("bag", 90_000, false), new Product("ink", 500, true)));

        // Java 7 style: a whole anonymous class to pass one comparison
        Collections.sort(cart, new Comparator<Product>() {
            @Override
            public int compare(Product a, Product b) {
                return Integer.compare(a.pricePaise(), b.pricePaise());
            }
        });
        System.out.println(cart.getFirst().name());                                    // ink

        // Java 8: the same behaviour as a lambda, then as method references
        cart.sort((a, b) -> Integer.compare(b.pricePaise(), a.pricePaise()));
        System.out.println(cart.getFirst().name());                                    // bag
        cart.sort(Comparator.comparing(Product::name));
        System.out.println(cart.stream().map(Product::name).toList());                 // [bag, ink, pen]

        System.out.println(select(cart, Product::inStock));                            // [ink, pen]
        System.out.println(select(cart, p -> p.pricePaise() > 1_000));                 // [bag, pen]
    }
}
```

Ek baat pakki kar lo: lambda Java mein koi naya "function type" nahi laaya. Functions ab bhi first-class type nahi hain. Lambda hamesha kisi **interface ka object** banta hai, aur kaunsa interface, ye context decide karta hai (target typing, neeche).

## Lambda syntax: saare roop

Shape hamesha `(parameters) -> body` hai. Variants:

| Roop | Example | Rule |
|---|---|---|
| Koi parameter nahi | `() -> 42` | khaali `()` zaroori |
| Ek parameter, type inferred | `s -> s.length()` | parentheses optional |
| Do ya zyada | `(a, b) -> a + b` | parentheses zaroori |
| Explicit types | `(String s, int n) -> s.repeat(n)` | ya sab typed, ya koi nahi |
| `var` (Java 11, JEP 323) | `(var a, var b) -> a - b` | ya sab `var`, ya koi nahi. Fayda: annotation laga sakte ho, jaise `(@NonNull var s) -> ...` |
| Unnamed `_` (Java 22, JEP 456) | `(key, _) -> log(key)` | jo parameter use nahi karna, uska naam hi mat do |
| Expression body | `n -> n * 2` | value apne aap return hoti hai |
| Block body | `n -> { if (n < 0) return "neg"; return "pos"; }` | value chahiye toh har raaste pe `return` |

```java
import java.util.*;
import java.util.function.*;

public class Syntax {
    public static void main(String[] args) {
        Runnable noArgs = () -> System.out.println("no params");                  // () required
        Function<String, Integer> oneArg = s -> s.length();                        // parens optional for one inferred param
        BiFunction<Integer, Integer, Integer> twoArgs = (a, b) -> a + b;            // parens required for 2+
        BiFunction<Integer, Integer, Integer> typed = (Integer a, Integer b) -> a * b;   // explicit types
        BinaryOperator<Integer> withVar = (var a, var b) -> a - b;                 // Java 11: var (lets you add annotations)
        Function<Integer, String> block = n -> {                                   // block body: needs return
            if (n < 0) return "negative";
            return n % 2 == 0 ? "even" : "odd";
        };
        BiConsumer<String, Integer> ignoreSecond = (key, _) -> System.out.println("key=" + key);   // Java 22: unnamed _

        noArgs.run();                                                              // no params
        System.out.println(oneArg.apply("lambda") + " " + twoArgs.apply(2, 3) + " " + typed.apply(2, 3)
                + " " + withVar.apply(9, 4) + " " + block.apply(7));               // 6 5 6 5 odd
        ignoreSecond.accept("k1", 99);                                             // key=k1
        Map.of("a", 1).forEach((k, _) -> System.out.println("only key " + k));     // only key a
    }
}
```

JDK 25 ke `javac` se teen errors jo tum dekhoge:

```text
(Integer a, b) -> a + b
  error: invalid lambda parameter declaration
    (cannot mix implicitly-typed and explicitly-typed parameters)

(var a, Integer b) -> a + b
  error: invalid lambda parameter declaration
    (cannot mix 'var' and explicitly-typed parameters)

Function<String, Integer> f = s -> { s.length(); };
  error: incompatible types: bad return type in lambda expression
    missing return value
```

Teesre mein block body ke andar `s.length();` ek statement hai, return nahi. Expression body `s -> s.length()` mein wahi value apne aap return hoti.

## Functional interfaces

### Rule: exactly ek abstract method

Lambda ka target sirf **functional interface** ho sakta hai: jisme exactly ek abstract method ho (SAM, single abstract method). `default`, `static` aur `private` methods count nahi hote, aur `Object` ke public methods (`equals`, `hashCode`, `toString`) ko abstract redeclare karna bhi count nahi hota. Isiliye `Comparator` mein `compare` aur `equals` dono abstract dikhte hain, phir bhi wo functional interface hai. `@FunctionalInterface` optional hai; lagao toh compiler guard ban jaata hai. Ye sab example ke saath [chapter 4](#/topic/java-04) mein hai.

Teen edge cases jo interview mein surprise dete hain:

- **`Iterator` functional nahi hai** (`hasNext` aur `next` dono abstract): `Iterator<String> it = () -> true;` pe `error: incompatible types: Iterator is not a functional interface` aur saath mein `multiple non-overriding abstract methods found in interface Iterator`. Ulta, **`Iterable` functional hai** (sirf `iterator()` abstract; `forEach` aur `spliterator` default), toh `Iterable<String> it = () -> list.iterator();` likh ke for-each mein use kar sakte ho. `Iterable` pe `@FunctionalInterface` laga bhi nahi hai: annotation sirf check hai, shart nahi.
- **Abstract class kabhi target nahi**, chahe usme ek hi abstract method ho.
- **Generic abstract method**: agar single method khud generic ho (`<T> T same(T t)`), toh lambda nahi chalega (`invalid functional descriptor for lambda expression ... method (T)T in interface Identity is generic`), par method reference chal jaata hai, kyunki lambda apne type parameters declare nahi kar sakta. Rare hai, par "lambda aur method ref kabhi alag behave karte hain?" ka ek jawab yahi hai.

### `java.util.function`: chaar shapes yaad karo, 43 interfaces apne aap samajh aayenge

JDK 25 ke `java.util.function` package mein 43 interfaces hain, par ratne ki zaroorat nahi. Basic shapes chaar hain, baaki unke variations:

| Interface | Method | Shape | JDK mein kahan milta hai |
|---|---|---|---|
| `Function<T, R>` | `R apply(T t)` | T → R | `map.computeIfAbsent(k, fn)`, `stream.map` |
| `BiFunction<T, U, R>` | `R apply(T t, U u)` | (T, U) → R | `map.merge(k, v, fn)`, `map.compute` |
| `Supplier<T>` | `T get()` | () → T | `optional.orElseGet`, `ThreadLocal.withInitial`, `Collectors.toCollection` |
| `Consumer<T>` | `void accept(T t)` | T → kuch nahi | `iterable.forEach`, `optional.ifPresent` |
| `BiConsumer<T, U>` | `void accept(T t, U u)` | (T, U) → kuch nahi | `map.forEach((k, v) -> ...)` |
| `Predicate<T>` | `boolean test(T t)` | T → boolean | `collection.removeIf`, `stream.filter` |
| `UnaryOperator<T>` | `T apply(T t)`, extends `Function<T, T>` | T → T | `list.replaceAll` |
| `BinaryOperator<T>` | `T apply(T t, T u)`, extends `BiFunction<T, T, T>` | (T, T) → T | `stream.reduce` |

Naam se shape pehchano: **Function** kuch leta hai aur deta hai, **Consumer** sirf leta hai (side effect), **Supplier** sirf deta hai, **Predicate** haan/na bolta hai, **Operator** wahi type lautata hai jo leta hai, aur `Bi` matlab do inputs (`BiPredicate<T, U>` bhi hai). Teen arguments wala `TriFunction` JDK mein nahi hai: zaroorat ho toh apna interface banao, ya arguments ko ek record mein bundle karo.

```java
import java.util.*;
import java.util.function.*;

public class Families {
    public static void main(String[] args) {
        Map<String, List<String>> ordersByCity = new TreeMap<>();
        Function<String, List<String>> newBucket = city -> new ArrayList<>();       // T -> R
        ordersByCity.computeIfAbsent("BLR", newBucket).add("o1");
        ordersByCity.computeIfAbsent("BLR", newBucket).add("o2");
        ordersByCity.computeIfAbsent("DEL", newBucket).add("o3");

        BiConsumer<String, List<String>> printer = (city, ids) -> System.out.println(city + " -> " + ids);
        ordersByCity.forEach(printer);                                              // BLR -> [o1, o2]  then  DEL -> [o3]

        Supplier<String> expensiveDefault = () -> "guest";                          // () -> T, runs lazily
        System.out.println(Optional.<String>empty().orElseGet(expensiveDefault));   // guest

        List<String> tags = new ArrayList<>(List.of("java", "", "spring", " "));
        Predicate<String> blank = String::isBlank;                                  // T -> boolean
        tags.removeIf(blank);
        UnaryOperator<String> upper = String::toUpperCase;                          // T -> T
        tags.replaceAll(upper);
        Consumer<String> show = t -> System.out.print(t + " ");                     // T -> void
        tags.forEach(show);                                                         // JAVA SPRING
        System.out.println();

        Map<String, Integer> stock = new HashMap<>(Map.of("pen", 5));
        BiFunction<Integer, Integer, Integer> add = Integer::sum;                   // (T, U) -> R
        stock.merge("pen", 3, add);
        BinaryOperator<Integer> max = BinaryOperator.maxBy(Comparator.naturalOrder());   // (T, T) -> T
        System.out.println(stock + " " + List.of(4, 9, 2).stream().reduce(max).get());  // {pen=8} 9
    }
}
```

### Primitive specialisations: boxing ka kharcha bachao

Generics primitives nahi lete ([chapter 10](#/topic/java-10)), toh `Function<Integer, Integer>` mein har call pe `int` box hoke `Integer` banta hai aur result wapas unbox hota hai. `Integer.valueOf` sirf -128 se 127 tak cache karta hai; uske bahar har box naya heap object hai. Hot loop mein iska matlab lakhon chhote objects aur GC pressure. Isliye JDK ne `int`, `long` aur `double` ke liye alag interfaces diye. Naming ka pattern:

| Pattern | Matlab | Examples |
|---|---|---|
| `IntXxx` | input `int` | `IntPredicate` (int → boolean), `IntFunction<R>` (int → R), `IntConsumer`, `IntUnaryOperator` (int → int), `IntBinaryOperator` |
| `ToIntXxx` | output `int` | `ToIntFunction<T>` (T → int), `ToIntBiFunction<T, U>` |
| `IntToLongXxx` | int → long | `IntToLongFunction`, `IntToDoubleFunction`, `LongToIntFunction` ... |
| `XxxSupplier` | () → primitive | `IntSupplier`, `LongSupplier`, `DoubleSupplier`, `BooleanSupplier` |
| `ObjIntConsumer<T>` | (T, int) → kuch nahi | `ObjLongConsumer`, `ObjDoubleConsumer` |

Sirf `int`, `long`, `double` ke versions hain (plus `BooleanSupplier`). `char`, `short`, `byte`, `float` ke liye kuch nahi; wo `int` ya `double` mein widen ho jaate hain. Method ke naam bhi alag hain: `applyAsInt`, `getAsLong`, `applyAsDouble`. Streams mein yahi idea `IntStream` aur `mapToInt` ke roop mein aata hai ([chapter 12](#/topic/java-12)).

```java
import java.lang.management.ManagementFactory;
import java.util.function.*;

public class PrimitiveFns {
    static long allocatedBytes() {
        return ((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).getCurrentThreadAllocatedBytes();
    }

    static long runBoxed(Function<Integer, Integer> f, int n) {
        long sum = 0;
        for (int i = 0; i < n; i++) sum += f.apply(i);           // box i, then unbox the result
        return sum;
    }

    static long runPrimitive(IntUnaryOperator f, int n) {
        long sum = 0;
        for (int i = 0; i < n; i++) sum += f.applyAsInt(i);      // ints all the way
        return sum;
    }

    public static void main(String[] args) {
        IntPredicate even = n -> n % 2 == 0;                     // int -> boolean
        IntBinaryOperator larger = Math::max;                    // (int, int) -> int
        ToIntFunction<String> len = String::length;              // T -> int
        IntFunction<String> stars = "*"::repeat;                 // int -> R
        System.out.println(even.test(4) + " " + larger.applyAsInt(3, 9) + " " + len.applyAsInt("java") + " " + stars.apply(3));
        // true 9 4 ***

        Function<Integer, Integer> boxedDouble = x -> x * 2;
        IntUnaryOperator primitiveDouble = x -> x * 2;
        int n = 10_000_000;
        long t0 = allocatedBytes();
        long a = runBoxed(boxedDouble, n);
        long t1 = allocatedBytes();
        long b = runPrimitive(primitiveDouble, n);
        long t2 = allocatedBytes();
        System.out.println(a == b);                                                  // true
        System.out.printf("Function<Integer,Integer>: %,d bytes%n", t1 - t0);
        System.out.printf("IntUnaryOperator:          %,d bytes%n", t2 - t1);
    }
}
```

JDK 25 pe teen sample runs mein `Function` wali line ne lagbhag 7.7 se 11.7 MB dikhaya aur `IntUnaryOperator` ne har baar 792 bytes (wo bhi measurement ka apna kharcha). `java -Xint` (JIT band) pe `Function` wala 319,997,720 bytes gaya: lagbhag 2 crore `Integer` objects × 16 bytes, kyunki har call pe input aur output dono box hote hain. JIT ke escape analysis ne normal run mein zyada tar boxing hata di, par ye optimisation inlining pe tikka hai aur guaranteed nahi. Primitive interface pe allocation hamesha zero hai, JIT kuch kare ya na kare. Rule: hot path pe numbers ho toh primitive interface ya primitive stream lo.

### Compose karna: chhote functions se bada function

Functional interfaces ke default aur static methods lambdas ko jodne dete hain, bina naya lambda likhe:

- `f.andThen(g)`: pehle `f`, phir `g`, yaani `g(f(x))`. Left to right padho.
- `f.compose(g)`: pehle `g`, phir `f`, yaani `f(g(x))`. Ulta order. Interview mein yahi poochte hain (Trap 4).
- `Function.identity()`: `x -> x`. Classic use `Collectors.toMap(Order::id, Function.identity())`.
- `Predicate`: `and`, `or`, `negate`, aur Java 11 ka static `Predicate.not(...)`, jo method reference ke saath kaam aata hai: `filter(Predicate.not(String::isBlank))`. `and`/`or` `&&`/`||` ki tarah short-circuit karte hain. Order method chain ka hai, precedence ka nahi: `a.and(b).or(c)` matlab `(a && b) || c`.
- `Consumer.andThen`, `BiFunction.andThen`, `BinaryOperator.minBy/maxBy(comparator)`, `UnaryOperator.identity()`.
- `Comparator`: `comparing`, `thenComparing`, `reversed`, `nullsFirst`. Poora topic [chapter 9](#/topic/java-09) mein.

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;

public class Compose {
    record Order(String id, long amountPaise, boolean prepaid, String city) {}

    public static void main(String[] args) {
        Function<Integer, Integer> plus2 = x -> x + 2;
        Function<Integer, Integer> times3 = x -> x * 3;
        System.out.println(plus2.andThen(times3).apply(5));   // 21 : times3(plus2(5)), left to right
        System.out.println(plus2.compose(times3).apply(5));   // 17 : plus2(times3(5)), right to left

        Predicate<Order> bigTicket = o -> o.amountPaise() >= 500_000;
        Predicate<Order> prepaid = Order::prepaid;
        Predicate<Order> metro = o -> Set.of("BLR", "DEL", "BOM").contains(o.city());
        Predicate<Order> needsReview = bigTicket.and(prepaid.negate()).or(metro.negate());

        List<Order> orders = List.of(
                new Order("o1", 900_000, false, "BLR"),       // big + COD        -> review
                new Order("o2", 900_000, true, "DEL"),        // big but prepaid  -> fine
                new Order("o3", 10_000, true, "IXR"));        // non-metro        -> review
        System.out.println(orders.stream().filter(needsReview).map(Order::id).toList());   // [o1, o3]

        List<String> raw = List.of("java", "", "  ", "spring");
        System.out.println(raw.stream().filter(Predicate.not(String::isBlank)).toList()); // [java, spring]

        Map<String, Order> byId = orders.stream().collect(Collectors.toMap(Order::id, Function.identity()));
        System.out.println(byId.keySet().stream().sorted().toList());                      // [o1, o2, o3]

        BinaryOperator<Order> cheaper = BinaryOperator.minBy(Comparator.comparingLong(Order::amountPaise));
        System.out.println(cheaper.apply(orders.get(0), orders.get(2)).id());              // o3

        Consumer<String> log = s -> System.out.print("log:" + s);
        Consumer<String> audit = s -> System.out.println(" audit:" + s);
        log.andThen(audit).accept("o1");                                                   // log:o1 audit:o1
    }
}
```

### Purane interfaces bhi functional hain: `Runnable`, `Callable`, `Comparator`

Lambda ke liye interface ka Java 8 wala hona zaroori nahi. Jo bhi interface SAM rule follow kare, chahe Java 1.0 ka ho ya kisi library ka, lambda le lega. `Runnable` (1.0), `Comparator` (1.2) aur `Callable` (1.5) pe Java 8 mein `@FunctionalInterface` laga diya gaya, aur Spring ke `RowMapper`, `TransactionCallback` jaise purane interfaces bhi bina badle lambdas lene lage.

| | `Runnable` | `Callable<V>` | `Supplier<T>` |
|---|---|---|---|
| Method | `void run()` | `V call() throws Exception` | `T get()` |
| Value lautata hai | ✗ | ✓ | ✓ |
| Checked exception phenk sakta hai | ✗ | ✓ | ✗ |
| Kahan milta hai | `Thread`, `executor.execute` | `ExecutorService.submit`, `invokeAll` | `Optional.orElseGet`, `CompletableFuture.supplyAsync` |

`Callable` aur `Supplier` ka shape same hai (`() → value`); farak sirf `throws Exception` ka hai. Isi wajah se overloads mein ye dono takraate hain (agla section). Threads aur executors mein inka use [mt-01](#/topic/mt-01) aur [mt-06](#/topic/mt-06) mein hai.

## Target typing: lambda ka type context se aata hai

Lambda expression ka **apna koi type nahi** hota. Compiler dekhta hai ki lambda kis jagah likha hai aur wahan kaunsa functional interface expected hai; isse **target type** kehte hain. Target ke single abstract method se compiler parameters ke types infer karta hai aur body check karta hai. Target ye jagahein deti hain: assignment, method argument, `return`, cast, aur ternary (`? :`) ke branches.

Isliye ek hi lambda text alag-alag types ban sakta hai, aur bina target ke lambda likh hi nahi sakte:

```text
Object o = () -> {};
  error: incompatible types: Object is not a functional interface

var r = () -> {};
  error: cannot infer type for local variable r
    (lambda expression needs an explicit target-type)
```

Fix: cast se target do, `(Runnable) () -> {}`. Cast mein intersection type bhi chalta hai: `(Runnable & Serializable) () -> ...` ek aisa lambda banata hai jo dono implement kare.

```java
import java.io.Serializable;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;

public class TargetTyping {
    interface PriceSource { String fetch(); }                       // our own interface, no @FunctionalInterface

    static Supplier<String> pick(boolean cached) {
        return cached ? () -> "cached" : () -> "fresh";              // target comes from the return type
    }

    public static void main(String[] args) throws Exception {
        // One lambda text, three different types: the context decides
        Supplier<String> s = () -> "42";
        Callable<String> c = () -> "42";
        PriceSource p = () -> "42";
        System.out.println(s.get() + " " + c.call() + " " + p.fetch());   // 42 42 42
        System.out.println(s.getClass() == c.getClass());           // false: different interfaces, different classes

        Object o = (Runnable) () -> System.out.println("cast gives the target");
        ((Runnable) o).run();                                       // cast gives the target

        Runnable r = (Runnable & Serializable) () -> System.out.println("intersection cast");
        System.out.println(r instanceof Serializable);              // true
        System.out.println(pick(true).get());                       // cached
    }
}
```

### Overloads: compiler kaunsa method chunega?

Jab method overloaded ho aur dono overloads functional interfaces lete hon, compiler lambda ki body dekh ke decide karta hai. Do terms samjho:

- **Void-compatible**: body ka result phenka ja sakta hai. Expression body tab void-compatible hai jab wo akela statement ban sake (method call, assignment, `++`, `new`). Block body tab, jab kisi `return` mein value na ho.
- **Value-compatible**: body value deti hai. `() -> 42` sirf value-compatible hai (`42;` akela statement nahi ban sakta). `() -> System.out.println()` sirf void-compatible hai (`println` `void` hai). `() -> hits.incrementAndGet()` **dono** hai: value bhi deta hai, aur akela statement bhi ban sakta hai.

`ExecutorService` ke `submit(Runnable)` aur `submit(Callable<T>)` pe ye seedha dikhta hai. `Future<Integer>` wali lines tabhi compile hoti hain jab `Callable` chuna gaya ho:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class SubmitPick {
    public static void main(String[] args) throws Exception {
        AtomicInteger hits = new AtomicInteger();
        try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
            Future<?> f1 = pool.submit(() -> System.out.println("log"));     // void call: only Runnable fits
            Future<Integer> f2 = pool.submit(() -> 42);                       // a value, not a statement: only Callable fits
            Future<Integer> f3 = pool.submit(() -> hits.incrementAndGet());   // fits both: Callable wins
            Future<Object> f4 = pool.submit(() -> {                           // block that returns: Callable, so it may throw
                Thread.sleep(10);
                return null;
            });
            System.out.println(f1.get() + " " + f2.get() + " " + f3.get() + " " + f4.get());
        }
        // log
        // null 42 1 null
    }
}
```

| Call | Kaun fit hai | Nateeja |
|---|---|---|
| `submit(() -> System.out.println("log"))` | sirf `Runnable` | `Runnable`; `get()` `null` deta hai |
| `submit(() -> 42)` | sirf `Callable` | `Callable` |
| `submit(() -> hits.incrementAndGet())` | dono | `Callable`: JLS ka "most specific" rule non-void return wale interface ko void wale se zyada specific maanta hai |
| `submit(() -> Thread.sleep(100))` | sirf `Runnable` (`sleep` void hai) | compile error: `run()` checked `InterruptedException` nahi phenk sakta (Trap 5) |
| `submit(() -> { Thread.sleep(10); return null; })` | sirf `Callable` | chal gaya, kyunki `call()` `throws Exception` declare karta hai |

"Most specific" wale rule ki ek shart hai: lambda **explicitly typed** ho. Zero parameter wala lambda explicitly typed hi maana jaata hai, isliye `submit` mein ye kaam karta hai. Par `s -> s.toUpperCase()` jaise implicitly typed lambda pe compiler ye rule lagata hi nahi, toh `m(Consumer<String>)` aur `m(Function<String, String>)` ke beech `reference to m is ambiguous` milta hai (Trap 6). Aur jab dono overloads ka return non-void aur same ho, jaise `s(Supplier<String>)` aur `s(Callable<String>)`, toh `s(() -> "x")` bhi ambiguous hai, kyunki dono barabar specific hain (class ka naam `Api` hai):

```text
error: reference to s is ambiguous
  both method s(Supplier<String>) in Api and method s(Callable<String>) in Api match
```

::: tip
Apni API mein ek hi argument position pe alag-alag functional interfaces wale overloads mat banao (`process(Consumer<T>)` aur `process(Function<T, R>)`). Har caller ko cast ya explicit parameter types likhne padenge. Alag naam do: `forEachOrder(...)`, `mapOrders(...)`.
:::

## Effectively final: lambda value capture karta hai, variable nahi

[Chapter 1](#/topic/java-01) mein rule dekha tha: lambda sirf un local variables ko use kar sakta hai jo `final` ya **effectively final** hain, yaani initialise hone ke baad kabhi dobara assign nahi hue. Java 8 se ye rule anonymous aur local classes pe bhi laga; pehle wahan explicit `final` likhna padta tha. Ab poori kahani.

**Lambda variable nahi, uski value le jaata hai.** Internals wale section mein javap dikhayega ki capturing lambda captured value ko `invokedynamic` ka argument bana ke pass karta hai, aur wo lambda object ke andar copy ho jaati hai. Original local variable method ke stack frame mein hai, jo method return hote hi khatam; lambda uske baad bhi zinda reh sakta hai (callback, executor task). Agar variable baad mein badal sakta, toh do copies ban jaati: ek stack pe, ek lambda mein. Padhne wale ko lagta ki dono ek hi hain. Java ne ye ambiguity hi hata di: variable badlega nahi, toh copy aur original hamesha same rahenge.

**Doosri wajah concurrency safety hai.** Local variables by design thread-confined hain: har thread ka apna stack, toh locals pe kabhi data race nahi hoti. Agar lambdas captured locals ko modify kar paate, toh `executor.submit(() -> count++)` likhte hi ek local variable kai threads ke beech shared mutable state ban jaata, bina kisi synchronization ke. Rule ne ye darwaza hi band kar diya.

**Fields pe ye rule nahi hai.** Instance field use karne wala lambda `this` capture karta hai aur run time pe field ki current value padhta hai; static field ke liye kuch capture hi nahi hota. Isliye lambda mein `this.count++` compile ho jaata hai. Par compile hona thread-safe hona nahi hai: [mt-01](#/topic/mt-01) ka racy counter yahi tha.

Do errors jo zaroor dekhoge:

```text
int retries = 0;
Runnable r = () -> System.out.println(retries);
retries = 3;
  error: local variables referenced from a lambda expression must be final or effectively final

int x = 10;
Runnable r = () -> { int x = 5; System.out.println(x); };
  error: variable x is already defined in method main(String[])
```

Pehle mein error **lambda wali line** pe aata hai, bhale "galti" agli line (`retries = 3`) ki ho: reassignment ne variable ko effectively final se bahar kar diya. Doosre se dikhta hai ki lambda naya scope nahi banata, toh enclosing method ka variable naam dobara declare nahi kar sakte.

### Workarounds, aur kaunse "workarounds" asal mein smell hain

1. **Nayi effectively final copy**: `int copy = i;` aur lambda mein `copy`. Classic `for` loop mein yahi karna padta hai, kyunki `i++` se `i` har iteration badalta hai. Enhanced for (`for (String city : cities)`) mein har iteration ka variable naya hota hai, toh wahan seedha chal jaata hai.
2. **Mutation ki jagah value lautao**: counting, summing, collecting ke liye stream ka `count()`, `sum()`, `collect(...)` ya `reduce`. Asli fix yahi hai.
3. **Simple `for` loop**: agar sach mein state update karni hai, loop likho. `forEach` loop ka replacement nahi hai.

Do hacks compile ho jaate hain: `int[] box = {0}` (array ka reference final hai, uska element nahi) aur `AtomicInteger` (chapter 1 wala version, single thread mein theek). Dono smell hain, kyunki compiler ka safety net jaan-boojh ke kaata gaya: shared mutable state wapas aa gaya, bas chhup gaya. `int[]` parallel stream mein galat answer deta hai. `AtomicInteger` sahi hai, par saare threads ek counter pe ladte hain, aur code bata raha hai ki stream ko loop ki tarah use kiya. Reviewer poochega: `count()` kyun nahi?

```java
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.*;

public class CaptureHacks {
    public static void main(String[] args) {
        List<Integer> ids = IntStream.rangeClosed(1, 100_000).boxed().toList();

        int[] box = {0};                                            // array hack: compiles...
        ids.parallelStream().forEach(id -> { if (id % 2 == 0) box[0]++; });   // ...but box[0]++ is a data race
        System.out.println("int[] hack   : " + box[0]);             // usually less than 50000, varies per run

        AtomicInteger atomic = new AtomicInteger();                 // correct, but all threads hit one counter
        ids.parallelStream().forEach(id -> { if (id % 2 == 0) atomic.incrementAndGet(); });
        System.out.println("AtomicInteger: " + atomic.get());       // 50000

        long evens = ids.parallelStream().filter(id -> id % 2 == 0).count();   // no shared state at all
        System.out.println("filter+count : " + evens);              // 50000

        List<Runnable> tasks = new ArrayList<>();
        for (String city : List.of("BLR", "DEL")) {                 // enhanced for: a fresh variable each iteration
            tasks.add(() -> System.out.print(city + " "));
        }
        for (int i = 0; i < 2; i++) {
            int copy = i;                                           // classic for: i changes, so copy it first
            tasks.add(() -> System.out.print(copy + " "));
        }
        tasks.forEach(Runnable::run);                               // BLR DEL 0 1
        System.out.println();
    }
}
```

Mere chhe runs mein `int[]` wali line ne 12124 se 32872 ke beech values di, jabki sahi answer 50000 hai: lost updates, aur koi exception bhi nahi. Parallel streams ke rules (stateless, non-interfering lambdas) [mt-07](#/topic/mt-07) mein hain.

## `this` ka matlab: lambda vs anonymous class

Lambda **lexically scoped** hai: uski body bilkul enclosing method ke code jaisi treat hoti hai. `this`, `super`, bina qualifier ka `toString()`, field names, sab enclosing class ke hain. Anonymous class ek **nayi class** hai aur apna scope leke aati hai: andar `this` matlab anonymous object, uske fields bahar walon ko shadow karte hain, aur outer object tak `Outer.this` se pahunchna padta hai.

```java
public class ThisDemo {
    private final String name = "outer";

    @Override
    public String toString() { return "ThisDemo(" + name + ")"; }

    void show() {
        Runnable anon = new Runnable() {
            private final String name = "anon";

            @Override
            public void run() {
                System.out.println("anon this     = " + this);              // the anonymous object itself
                System.out.println("anon name     = " + name);              // its own field shadows outer
                System.out.println("outer via Cls = " + ThisDemo.this);     // reach the enclosing instance
            }

            @Override
            public String toString() { return "AnonRunnable"; }
        };

        Runnable lambda = () -> {
            System.out.println("lambda this   = " + this);                  // the enclosing ThisDemo
            System.out.println("lambda name   = " + name);                  // outer field
            System.out.println("same object?  = " + (this == ThisDemo.this));
        };

        anon.run();
        lambda.run();
    }

    public static void main(String[] args) {
        new ThisDemo().show();
    }
}
```

Output:

```text
anon this     = AnonRunnable
anon name     = anon
outer via Cls = ThisDemo(outer)
lambda this   = ThisDemo(outer)
lambda name   = outer
same object?  = true
```

| | Anonymous class | Lambda |
|---|---|---|
| Kya implement kar sakti hai | koi bhi interface ya class (abstract bhi), kitne bhi methods | sirf functional interface |
| `this` | anonymous object khud | enclosing instance |
| Scope | naya; apne fields aur variables bahar walon ko shadow kar sakte hain | koi naya scope nahi; enclosing local ka naam dobara declare = error |
| Apna state (fields) | rakh sakti hai | nahi |
| Compile output | alag `Outer$1.class` file | private synthetic method + `invokedynamic`; class runtime pe banti hai |
| Instance | har evaluation pe `new` | non-capturing: HotSpot ek hi instance reuse karta hai; capturing: naya |

**Memory angle.** `javap -p` se maine check kiya (JDK 25): jo lambda instance members use nahi karta, uski body `private static` synthetic method banti hai aur `this` capture hi nahi hota; jo field use karta hai, uska method non-static banta hai aur `this` capture hota hai. Anonymous class ke liye JDK 25 ka `javac` bhi outer reference ka field (`this$0`) tab nahi banata jab class use use na kare; par outer field use karne wali anonymous class outer object ko zinda rakhti hai. Classic leak yahi hai: ek bade object ke andar se listener ya callback kisi long-lived registry mein daal do, toh poora outer object GC nahi hoga ([chapter 17](#/topic/java-17)). `this` capture karne wale lambda pe bhi ye utna hi laagu hai.

## Method references: jab lambda sirf ek method call kare

Jab lambda ka poora kaam "ek existing method call karo, arguments same order mein do" ho, toh method reference likho: `s -> Integer.parseInt(s)` ki jagah `Integer::parseInt`. Method reference bhi lambda ki tarah target typing se hi apna type paata hai.

| Kism | Syntax | Example | Equivalent lambda |
|---|---|---|---|
| Static | `Class::staticMethod` | `Integer::parseInt` | `s -> Integer.parseInt(s)` |
| Bound instance | `expr::method` | `greeting::concat`, `System.out::println` | `s -> greeting.concat(s)` |
| Unbound instance | `Class::instanceMethod` | `String::compareToIgnoreCase` | `(a, b) -> a.compareToIgnoreCase(b)` |
| Constructor | `Class::new`, `Type[]::new` | `ArrayList::new`, `String[]::new` | `() -> new ArrayList<>()`, `n -> new String[n]` |

**Bound vs unbound** sabse zyada confuse karta hai. Bound mein receiver (jis object pe method chalega) pehle se fix hai: `greeting::concat` mein `greeting`. Unbound mein receiver abhi tay nahi hai; functional interface ka **pehla argument receiver ban jaata hai** aur baaki arguments method ko jaate hain. Isiliye `String::compareToIgnoreCase` (jo method ek hi parameter leta hai) ek `Comparator<String>` (do parameters) ban jaata hai: `(a, b) -> a.compareToIgnoreCase(b)`. Isi tarah `String::length` ek `Function<String, Integer>` hai aur `User::name` ek `Function<User, String>`. `this::validate` aur `super::validate` bhi bound references hain.

```java
import java.util.*;
import java.util.function.*;

public class MethodRefs {
    record User(String name, int age) {}

    public static void main(String[] args) {
        // 1. Static: ClassName::staticMethod
        Function<String, Integer> parse = Integer::parseInt;          // s -> Integer.parseInt(s)
        System.out.println(parse.apply("42") + 1);                    // 43

        // 2. Bound instance: expression::instanceMethod (receiver fixed now)
        String greeting = "Hello, ";
        UnaryOperator<String> greet = greeting::concat;               // s -> greeting.concat(s)
        System.out.println(greet.apply("Asha"));                      // Hello, Asha

        // 3. Unbound instance: ClassName::instanceMethod (first argument becomes the receiver)
        Comparator<String> ci = String::compareToIgnoreCase;          // (a, b) -> a.compareToIgnoreCase(b)
        List<String> names = new ArrayList<>(List.of("ravi", "Asha", "kiran", "Dev"));
        names.sort(ci);
        System.out.println(names);                                    // [Asha, Dev, kiran, ravi]
        Function<User, String> getName = User::name;                  // u -> u.name()
        System.out.println(getName.apply(new User("Meera", 31)));     // Meera

        // 4. Constructor: ClassName::new (and arrays: Type[]::new)
        Supplier<List<String>> listMaker = ArrayList::new;            // () -> new ArrayList<>()
        BiFunction<String, Integer, User> userMaker = User::new;      // (n, a) -> new User(n, a)
        IntFunction<String[]> arrayMaker = String[]::new;             // n -> new String[n]
        List<String> fresh = listMaker.get();
        fresh.add("x");
        System.out.println(fresh + " " + userMaker.apply("Dev", 28) + " " + arrayMaker.apply(3).length);
        // [x] User[name=Dev, age=28] 3

        String[] arr = names.stream().map(String::toUpperCase).toArray(String[]::new);
        System.out.println(Arrays.toString(arr));                     // [ASHA, DEV, KIRAN, RAVI]
    }
}
```

`ArrayList::new` ek `Supplier` bhi ban sakta hai aur `IntFunction` bhi (`ArrayList(int)` constructor): kaunsa constructor, ye target decide karta hai.

### Bound reference ke do subtle rules

1. **Receiver abhi evaluate hota hai, call pe nahi.** `s::length` likhte hi `s` evaluate ho jaata hai. `s` null hai toh NPE turant aata hai, reference banate waqt. Lambda `() -> s.length()` mein NPE tab aata hai jab lambda chalega.
2. **Receiver variable pe effectively-final rule nahi hai.** `msg::toUpperCase` ke baad `msg = "second"` legal hai, kyunki reference ne `msg` variable nahi, us waqt wala object pakda. Par wo object pakadta hai, uska snapshot nahi: mutable object (jaise `StringBuilder`) baad mein badla toh reference ko naya state dikhega (Trap 3).

```java
import java.util.function.*;

public class NullRecv {
    public static void main(String[] args) {
        String s = null;
        Supplier<Integer> viaLambda = () -> s.length();               // nothing evaluated yet
        System.out.println("lambda created");
        try {
            Supplier<Integer> viaRef = s::length;                     // receiver evaluated NOW
            System.out.println("ref created");
        } catch (NullPointerException e) {
            System.out.println("NPE while creating the method ref");
        }
        try {
            viaLambda.get();
        } catch (NullPointerException e) {
            System.out.println("NPE only when the lambda runs");
        }
    }
}
// lambda created
// NPE while creating the method ref
// NPE only when the lambda runs
```

**Kab method reference, kab lambda?** Method reference tab lo jab wo zyada saaf padhe: `map(User::name)`, `forEach(System.out::println)`, `toArray(String[]::new)`. Lambda rakho jab arguments ka order badalna ho, extra argument dena ho, ya ek se zyada kaam ho. IntelliJ aksar lambda ko method reference se replace karne ka suggestion deta hai; zyada tar maan lo, par overloaded methods pe ambiguity aa sakti hai, jaise `Integer::toString` (Trap 7).

## Andar se: `invokedynamic` aur `LambdaMetafactory`

Anonymous class compile hote hi apni `.class` file banati hai. Lambda nahi. Ye class compile karke dekho:

```java
import java.util.function.*;

public class Greeter {
    public static void main(String[] args) {
        String name = args.length > 0 ? args[0] : "Asha";
        Runnable hello = () -> System.out.println("hello");          // captures nothing
        Supplier<String> greet = () -> "hi " + name;                  // captures name
        Function<String, Integer> len = String::length;              // method reference
        Runnable anon = new Runnable() {
            @Override public void run() { System.out.println("anon"); }
        };
        hello.run();
        System.out.println(greet.get() + " " + len.apply(name));
        anon.run();
    }
}
```

```text
$ javac Greeter.java && ls *.class
Greeter$1.class
Greeter.class
```

Sirf anonymous class ko apni file mili. Ab `javap -c -p Greeter.class` (trimmed):

```text
  public static void main(java.lang.String[]);
    Code:
        14: invokedynamic #9,  0              // InvokeDynamic #0:run:()Ljava/lang/Runnable;
        ...
        21: invokedynamic #13,  0             // InvokeDynamic #1:get:(Ljava/lang/String;)Ljava/util/function/Supplier;
        ...
        27: invokedynamic #17,  0             // InvokeDynamic #2:apply:()Ljava/util/function/Function;
        ...
        34: new           #21                 // class Greeter$1

  private static java.lang.String lambda$main$1(java.lang.String);
  private static void lambda$main$0();
```

Aur `javap -v` ka `BootstrapMethods` section (trimmed):

```text
BootstrapMethods:
  0: #100 REF_invokeStatic java/lang/invoke/LambdaMetafactory.metafactory:(...)Ljava/lang/invoke/CallSite;
    Method arguments:
      #78 ()V
      #79 REF_invokeStatic Greeter.lambda$main$0:()V
      #78 ()V
  ...
  2: #100 REF_invokeStatic java/lang/invoke/LambdaMetafactory.metafactory:(...)Ljava/lang/invoke/CallSite;
    Method arguments:
      #88 (Ljava/lang/Object;)Ljava/lang/Object;
      #89 REF_invokeVirtual java/lang/String.length:()I
      #94 (Ljava/lang/String;)Ljava/lang/Integer;
```

Ise aise padho:

1. **Lambda body usi class ka ek private synthetic method ban jaati hai**: `lambda$main$0` (hello) aur `lambda$main$1` (greet). Captured value `name` us method ka parameter ban gayi. Lambda instance members use karta toh method non-static hota aur `this` bhi capture hota.
2. **Lambda likhne ki jagah ek `invokedynamic` instruction hai.** Uska descriptor kehta hai "mujhe ek `Runnable` do" (`()Ljava/lang/Runnable;`). Capturing lambda ke descriptor mein captured values ke types hain: `(Ljava/lang/String;)...Supplier` matlab "ye `String` lo aur `Supplier` do". Effectively-final rule ka mechanical sach yahi hai: value pass hoti hai, variable nahi.
3. **Method reference ko synthetic method nahi chahiye**: `String::length` ka bootstrap seedha `REF_invokeVirtual java/lang/String.length` handle leta hai.
4. Bootstrap method `LambdaMetafactory.metafactory` hai. [Chapter 2](#/topic/java-02) mein string concatenation ke liye `StringConcatFactory` dekha tha: same mechanism, alag factory.

Runtime pe:

```mermaid
sequenceDiagram
    participant C as Your code
    participant J as JVM
    participant L as LambdaMetafactory
    C->>J: invokedynamic, first time
    J->>L: bootstrap with interface method and lambda body handle
    L->>L: spin a hidden class that implements Runnable
    L-->>J: CallSite, linked once
    J-->>C: Runnable object
    C->>J: invokedynamic, later times
    J-->>C: same object if non-capturing, new object if capturing
```

- **Pehli baar** jab `invokedynamic` chalta hai, JVM bootstrap method call karta hai. `LambdaMetafactory` runtime pe ek chhoti class generate karta hai jo interface implement karti hai aur synthetic method ko call karti hai. Java 15 se ye **hidden class** hai (JEP 371): naam `Greeter$$Lambda/0x...` jaisa, disk pe koi file nahi, aur `Class.isHidden()` true. Call site ek hi baar link hota hai.
- **Non-capturing lambda** (kuch capture nahi karta): HotSpot ek hi instance bana ke call site se baandh deta hai, toh har baar wahi object milta hai. JDK 25 ke `InnerClassLambdaMetafactory.buildCallSite` mein comment hai: "In the case of a non-capturing lambda, we optimize linkage by pre-computing a single instance".
- **Capturing lambda**: har evaluation pe naya object (captured values constructor mein jaati hain). Class phir bhi call site ke liye ek hi hai.

```java
import java.util.*;
import java.util.function.*;

public class LambdaIdentity {
    public static void main(String[] args) {
        List<Runnable> plain = new ArrayList<>();
        List<Supplier<Integer>> capturing = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            plain.add(() -> System.out.println("tick"));          // captures nothing
            int n = i;
            capturing.add(() -> n * 10);                          // captures n
        }
        System.out.println(plain.get(0) == plain.get(1));         // true : same object reused
        System.out.println(capturing.get(0) == capturing.get(1)); // false: new object per evaluation
        System.out.println(capturing.get(0).getClass() == capturing.get(1).getClass());   // true : one class per call site

        Class<?> c = plain.get(0).getClass();
        System.out.println(c.getName());                          // LambdaIdentity$$Lambda/0x... (address varies per run)
        System.out.println("hidden=" + c.isHidden());             // hidden=true
        Runnable anon = new Runnable() { public void run() {} };
        System.out.println(anon.getClass().getName() + " hidden=" + anon.getClass().isHidden());   // LambdaIdentity$1 hidden=false
    }
}
```

Nateeja: lambdas ki **identity pe kabhi depend mat karo**. JLS khud kehta hai ki lambda evaluate karne pe ya naya instance ban sakta hai ya pehle wala reuse ho sakta hai. `==`, `synchronized (lambda)`, ya lambdas ko `HashSet` mein daal ke dedupe karna, sab implementation pe tika hai. Listener baad mein unregister karna ho toh lambda ka reference ek variable mein rakho aur wahi pass karo; naya likha hua lambda purane ke barabar nahi hoga.

**`invokedynamic` kyun, inner classes kyun nahi?** (1) Har lambda ki `.class` file nahi banti: jar chhota, startup pe kam classes load. (2) Class tabhi banti hai jab lambda pehli baar chale; jo kabhi nahi chala uska kharcha zero. (3) Bytecode sirf "is method handle se `Runnable` do" kehta hai; banane ki strategy JVM ki hai, toh naya JDK ise behtar kar sakta hai bina tumhara code recompile kiye. Ek dikhne wala side effect: stack traces mein `lambda$main$0` jaise frames aate hain; wo yahi synthetic methods hain.

**Serialization, ek line mein**: lambda tabhi serializable hai jab target type `Serializable` ho (`(Runnable & Serializable) () -> ...`), par Oracle ka Java tutorial ise inner classes ki tarah "strongly discouraged" kehta hai: serialized form synthetic method ke naam pe tika hai, jo recompile pe badal sakta hai.

::: interview
"Lambdas internally kaise kaam karte hain?" ka 30-second jawab: "Compiler lambda body ko usi class ke ek private synthetic method mein daalta hai aur lambda ki jagah `invokedynamic` likhta hai, jiska bootstrap `LambdaMetafactory.metafactory` hai. Pehli execution pe metafactory runtime pe ek hidden class banata hai jo functional interface implement karke us method ko call karti hai, aur call site link ho jaata hai. Captured values constructor arguments ban ke jaati hain. Non-capturing lambda ka ek hi instance reuse hota hai, capturing ka har baar naya. Isliye lambda ki alag `.class` file nahi hoti."
:::

## Checked exceptions aur lambdas

`Function.apply`, `Consumer.accept`, `Supplier.get`, `Predicate.test` koi checked exception declare nahi karte. Lambda body us single abstract method ki body hai, toh uske andar se checked exception bahar nahi ja sakta. Aur `forEach` ke bahar `try`/`catch` lagane se kuch nahi hota (Trap 8): exception `forEach` nahi phenk raha, lambda ki body phenk rahi hai. [Chapter 5](#/topic/java-05) mein chaar raaste aur reusable `unchecked(...)` adapter detail mein hain: lambda ke andar wrap karo (`UncheckedIOException`), adapter, failure ko data banao, ya simple loop. Yahan do cheezein aur.

**Exception ko type parameter banao.** API tumhari hai toh functional interface ke `throws` mein generic exception rakho: `interface ThrowingSupplier<T, E extends Exception> { T get() throws E; }`. Compiler `E` infer karta hai (`Sneaky::readConfig` se `IOException`), aur caller ko exactly wahi exception handle karna padta hai. Kuch chhupta nahi, kuch wrap nahi karna padta.

**Sneaky throw.** Generics ka ek trick checked exception ko compiler se chhupa deta hai: `<E extends Throwable> ... throws E { throw (E) t; }`. Call site pe `E` pe koi constraint nahi, toh compiler use `RuntimeException` infer karta hai, aur runtime pe cast erase ho chuka hai, toh asli `IOException` bina wrap ke nikal jaata hai. Lombok ka `@SneakyThrows` yahi karta hai.

```java
import java.io.IOException;
import java.util.*;

public class Sneaky {
    @FunctionalInterface
    interface ThrowingSupplier<T, E extends Exception> {
        T get() throws E;                                        // the checked exception is part of the type
    }

    static <T, E extends Exception> T retryOnce(ThrowingSupplier<T, E> call) throws E {
        try {
            return call.get();
        } catch (Exception first) {
            return call.get();                                   // second attempt; its exception propagates as E
        }
    }

    @SuppressWarnings("unchecked")
    static <E extends Throwable> RuntimeException sneakyThrow(Throwable t) throws E {
        throw (E) t;                                             // erased to Throwable: no cast check at runtime
    }

    static String readConfig() throws IOException {
        throw new IOException("config.yml missing");
    }

    public static void main(String[] args) {
        try {
            retryOnce(Sneaky::readConfig);                       // E inferred as IOException
        } catch (IOException e) {                                // so the compiler makes us handle it
            System.out.println("checked, as declared: " + e.getMessage());
        }

        List<String> files = List.of("a.yml");
        try {
            files.forEach(f -> {
                try {
                    readConfig();
                } catch (IOException e) {
                    throw sneakyThrow(e);                        // compiler thinks: unchecked
                }
            });
        } catch (Exception e) {                                  // catch (IOException e) would NOT compile here
            System.out.println(e.getClass().getName() + " escaped a Consumer");
        }
    }
}
// checked, as declared: config.yml missing
// java.io.IOException escaped a Consumer
```

::: warn
Sneaky throw production code mein mat lao (ya bahut soch ke lao). Caller `catch (IOException e)` likh hi nahi sakta (`exception IOException is never thrown in body of corresponding try statement`), use `catch (Exception e)` karna padta hai. Aur Spring ka `@Transactional` default mein sirf `RuntimeException` aur `Error` pe rollback karta hai: sneaky-thrown `IOException` runtime pe checked hi hai, toh transaction **commit** ho jaayega ([spring-09](#/topic/spring-09)). Wrap karna (`UncheckedIOException`) zyada honest hai.
:::

## Aage kya: Optional aur Streams ka preview

**`Supplier` matlab laziness.** Lambda ka ek bada fayda: code *abhi* nahi, *zaroorat pe* chalta hai. `Optional` mein ye roz dikhta hai:

```java
import java.util.*;

public class OptionalPreview {
    static String loadDefaultCity() {
        System.out.println("  (loadDefaultCity ran)");
        return "UNKNOWN";
    }

    public static void main(String[] args) {
        Optional<String> city = Optional.of(" blr ");
        String a = city.map(String::strip).map(String::toUpperCase).orElse(loadDefaultCity());          // argument evaluated first
        String b = city.map(String::strip).map(String::toUpperCase).orElseGet(OptionalPreview::loadDefaultCity);   // Supplier: only if empty
        System.out.println(a + " " + b);
    }
}
//   (loadDefaultCity ran)
// BLR BLR
```

`orElse(loadDefaultCity())` mein argument method call se pehle evaluate hota hai (Java ka normal rule), toh value maujood hote hue bhi default load hua. `orElseGet(Supplier)` supplier sirf khaali `Optional` pe chalata hai. Default mehenga hai (DB call, bada object) toh `orElseGet` lo. JDK mein ye idea aur jagah bhi hai: `Objects.requireNonNull(obj, () -> "message")` message tabhi banata hai jab null mile, aur `java.util.logging.Logger.fine(Supplier<String>)` string tabhi banata hai jab FINE level on ho.

**Streams** lambdas ke sabse bade consumer hain: `orders.stream().filter(Predicate).map(Function).toList()`. Har step mein diya gaya lambda **stateless aur non-interfering** hona chahiye: upar wale `int[]` hack ki tarah bahar ka state mat chhedo. Streams, Collectors aur `Optional` ka poora API [chapter 12](#/topic/java-12) mein.

## Spring mein lambdas

Spring ke kaafi extension points single-method interfaces hain, isliye config ab lambdas mein likha jaata hai:

```java nocheck
@Configuration
class AppConfig {

    @Bean
    CommandLineRunner seedData(ProductRepository repo) {        // CommandLineRunner: void run(String... args)
        return args -> repo.save(new Product("pen", 2_000));
    }

    @Bean
    RestClientCustomizer commonHeaders() {                       // void customize(RestClient.Builder builder)
        return builder -> builder.defaultHeader("X-Client", "prep-kit");
    }

    @Bean
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(auth -> auth             // Customizer<T>: void customize(T t)
                        .requestMatchers("/actuator/health").permitAll()
                        .anyRequest().authenticated())
                .httpBasic(Customizer.withDefaults())
                .build();
    }
}

// Pre-Java-8 single-method interfaces take lambdas too
List<Product> cheap = jdbcTemplate.query(
        "select name, price_paise from product where price_paise < ?",
        (rs, rowNum) -> new Product(rs.getString("name"), rs.getInt("price_paise")),   // RowMapper<T>
        1_000);
Long total = transactionTemplate.execute(status -> repo.count());                      // TransactionCallback<T>
```

- `@Bean` method ka return type functional interface ho toh body mein bas lambda lautao. `CommandLineRunner` app start hone pe chalta hai (seed data, warm-up). `RestClientCustomizer` jaise Boot customizers ek builder lete hain aur Boot inhe apne auto-configured `RestClient.Builder` pe apply karta hai.
- Spring Security ka lambda DSL: har section ek `Customizer<T>` leta hai. Security 6.1 mein purana `.and()` chaining style deprecate hua; aaj yahi standard hai ([spring-11](#/topic/spring-11)).
- `RowMapper<T>` aur `TransactionCallback<T>` Java 8 se pehle ke interfaces hain, par SAM hain, toh lambda le lete hain. Spring Cloud Stream mein `Function`/`Consumer`/`Supplier` beans hi message handlers ban jaate hain.

::: warn
Bean ke andar lambda ka `this` **asli bean object** hai, proxy nahi. `orders.forEach(o -> process(o))` mein agar `process` pe `@Transactional` ya `@Async` hai, toh call proxy se nahi guzarti aur annotation ignore ho jaata hai: wahi self-invocation pitfall ([spring-05](#/topic/spring-05)). Lambda ne kuch naya nahi bigaada, bas ye chhupa diya ki call `this` pe ho rahi hai.
:::

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: kaunsi line compile nahi hogi?

```java nocheck
List<Runnable> tasks = new ArrayList<>();
for (String city : List.of("BLR", "DEL")) {
    tasks.add(() -> System.out.println(city));      // line A
}
for (int i = 0; i < 3; i++) {
    tasks.add(() -> System.out.println(i));         // line B
}
int retries = 0;
Runnable r = () -> System.out.println(retries);     // line C
retries = 3;
```

**Answer: A compile hoti hai; B aur C dono pe `error: local variables referenced from a lambda expression must be final or effectively final`.** Enhanced for mein har iteration ka `city` ek naya variable hai jo kabhi reassign nahi hota. Classic for ka `i` ek hi variable hai jise `i++` badalta hai. Line C ka error lambda pe aata hai, jabki wajah agli line ka `retries = 3` hai. Fix: B mein `int copy = i;`, C mein reassignment hatao ya nayi variable lo.

### Trap 2: `this` aur `getClass()`

```java
public class LTrap2 {
    private final String label = "outer";

    void go() {
        Runnable anon = new Runnable() {
            private final String label = "inner";

            @Override
            public void run() {
                System.out.println(getClass().getName() + " " + label);
            }
        };
        Runnable lambda = () -> System.out.println(getClass().getName() + " " + label);
        anon.run();
        lambda.run();
        System.out.println(anon.getClass().getSimpleName().isEmpty());
    }

    public static void main(String[] args) {
        new LTrap2().go();
    }
}
```

**Answer: `LTrap2$1 inner`, `LTrap2 outer`, `true`.** Anonymous class ke andar `getClass()` aur `label` dono anonymous object ke hain. Lambda mein `getClass()` ka matlab `this.getClass()` hai, aur `this` enclosing `LTrap2` hai; `label` bhi outer field. Bonus: anonymous class ka `getSimpleName()` khaali string hota hai, kyunki uska source mein koi naam hi nahi.

### Trap 3: method reference ne kya pakda?

```java
import java.util.function.*;

public class LTrap3 {
    public static void main(String[] args) {
        StringBuilder log = new StringBuilder("v1");
        Supplier<String> ref = log::toString;
        Supplier<String> lam = () -> log.toString();
        log.append("-v2");
        System.out.println(ref.get() + " " + lam.get());

        String user = "asha";
        Supplier<String> upper = user::toUpperCase;
        user = "ravi";
        System.out.println(upper.get() + " " + user);
    }
}
```

**Answer: `v1-v2 v1-v2`, phir `ASHA ravi`.** Bound reference banate waqt receiver evaluate hota hai aur **object** pakda jaata hai, snapshot nahi; `StringBuilder` wahi object hai, toh append dono ko dikha. Doosre hisse mein `user` reassign hua, phir bhi compile hua: method reference ke receiver pe effectively-final rule nahi lagta (lambda `() -> user.toUpperCase()` yahan compile nahi hota). Reference ke paas purana `"asha"` object hai.

### Trap 4: `andThen` ya `compose`?

```java
import java.util.function.*;

public class LTrap4 {
    public static void main(String[] args) {
        Function<Integer, Integer> addTax = p -> p + 18;
        Function<Integer, Integer> half = p -> p / 2;
        System.out.println(addTax.andThen(half).apply(100));
        System.out.println(addTax.compose(half).apply(100));
        Predicate<String> empty = String::isEmpty;
        System.out.println(empty.negate().or(s -> s == null).test(""));
    }
}
```

**Answer: `59`, `68`, `false`.** `addTax.andThen(half)` = pehle tax, phir half: (100 + 18) / 2 = 59. `addTax.compose(half)` = pehle half, phir tax: 100 / 2 + 18 = 68. Teesri line: `""` empty hai, toh `negate()` false deta hai; `or` ka doosra predicate (`s == null`) bhi false. Yaad rakhne ka tareeka: `andThen` padhne ke order mein chalta hai, `compose` maths ke `f(g(x))` ki tarah andar se bahar.

### Trap 5: `submit` aur `Thread.sleep`

```java nocheck
ExecutorService pool = Executors.newSingleThreadExecutor();
pool.submit(() -> Thread.sleep(100));
```

**Answer: compile error: `unreported exception InterruptedException; must be caught or declared to be thrown`.** `Callable` toh checked exception phenk sakta hai, phir bhi? `Thread.sleep` `void` lautata hai, toh lambda sirf void-compatible hai aur sirf `submit(Runnable)` fit hota hai. `Runnable.run()` checked exception declare nahi karta. Exception overload chunne mein role nahi khelta; wo baad mein check hota hai. Fix: `pool.submit(() -> { Thread.sleep(100); return null; })`, jo value-compatible hai aur `Callable` chunta hai. Ya andar `InterruptedException` pakdo aur interrupt flag restore karo.

### Trap 6: implicitly typed lambda aur overloads

```java nocheck
import java.util.function.*;

public class LTrap6 {
    static void m(Consumer<String> c)         { System.out.println("Consumer"); }
    static void m(Function<String, String> f) { System.out.println("Function"); }

    public static void main(String[] args) {
        m(s -> s.toUpperCase());              // ?
        m((String s) -> s.toUpperCase());     // ?
    }
}
```

**Answer: pehli call pe `error: reference to m is ambiguous` (`both method m(Consumer<String>) in LTrap6 and method m(Function<String,String>) in LTrap6 match`); woh line hata do toh doosri `Function` print karti hai.** `s.toUpperCase()` method call hai, toh void-compatible bhi hai aur value-compatible bhi: dono fit. Implicitly typed lambda pe compiler "non-void zyada specific" wala rule lagata hi nahi, toh ambiguity. Explicit type dene se lambda explicitly typed ho jaata hai aur `Function` jeet jaata hai. Cast (`m((Function<String, String>) s -> s.toUpperCase())`) se bhi fix hota hai.

### Trap 7: overloaded method ka reference

```java nocheck
Function<Integer, String> f = Integer::toString;
```

**Answer: compile error.**

```text
error: incompatible types: invalid method reference
    reference to toString is ambiguous
      both method toString(int) in Integer and method toString() in Integer match
```

`Class::method` ke liye compiler do jagah dhoondhta hai: static method jo `Integer` argument le (`Integer.toString(int)`, unboxing se fit) aur instance method jo `Integer` receiver pe bina argument chale (`toString()`, unbound form). Dono mil gaye, toh ambiguous. Fix: `i -> Integer.toString(i)`, `Object::toString` ya `String::valueOf`.

### Trap 8: `try`/`catch` bahar lagaya, phir bhi error

```java nocheck
List<Path> paths = List.of(Path.of("a.txt"));
try {
    paths.forEach(p -> System.out.println(Files.readString(p)));
} catch (IOException e) {
    System.out.println("caught");
}
```

**Answer: do compile errors**: lambda ke andar `unreported exception IOException; must be caught or declared to be thrown`, aur `catch` pe `exception IOException is never thrown in body of corresponding try statement`. Exception lambda ki body (`Consumer.accept`) phenk rahi hai, jo `throws` declare nahi karti. `forEach` khud `IOException` nahi phenkta, toh bahar ka `catch` compiler ki nazar mein bekaar hai. Fix: `try`/`catch` lambda ke **andar** lagao aur `UncheckedIOException` mein wrap karo, ya simple `for` loop likho jahan checked exceptions normally chalte hain ([chapter 5](#/topic/java-05)).

::: card
@q Lambda expression kya hai aur Java 8 mein kyun aaya?
@a Lambda ek anonymous function jaisa expression hai jo kisi functional interface ka object banata hai: `(params) -> body`. Ye anonymous classes ki verbosity hatane aur behaviour ko data ki tarah pass karne ke liye aaya, jaise `list.sort((a, b) -> ...)` ya `removeIf(x -> ...)`. Java 8 (JSR 335) ne saath mein method references, `java.util.function`, default methods aur Streams diye. Java mein ab bhi function type nahi hai: lambda hamesha kisi interface ka instance hai.
:::

::: card
@q Functional interface kya hai? `Comparator` mein do abstract methods kyun dikhte hain?
@a Jisme exactly ek abstract method ho. `default`, `static`, `private` methods count nahi hote, aur `Object` ke public methods (`equals`, `hashCode`, `toString`) ka abstract redeclaration bhi count nahi hota. `Comparator` ka `equals(Object)` aisa hi redeclaration hai, toh asli abstract method sirf `compare` hai. `@FunctionalInterface` optional hai, bas compile-time check deta hai. `Iterator` (hasNext + next) functional nahi hai, `Iterable` (sirf iterator) hai.
:::

::: card
@q `java.util.function` ke core interfaces aur unke methods batao.
@a `Function<T,R>` `R apply(T)`, `BiFunction<T,U,R>` `R apply(T,U)`, `Supplier<T>` `T get()`, `Consumer<T>` `void accept(T)`, `BiConsumer<T,U>` `void accept(T,U)`, `Predicate<T>` `boolean test(T)`, `UnaryOperator<T>` (Function<T,T>), `BinaryOperator<T>` (BiFunction<T,T,T>). Yaad rakhne ka tareeka: Function leta-deta hai, Consumer sirf leta hai, Supplier sirf deta hai, Predicate boolean deta hai, Operator same type lautata hai.
:::

::: card
@q `IntFunction`, `ToIntFunction`, `IntPredicate` jaise primitive specialisations kyun hain?
@a Generics primitives nahi lete, toh `Function<Integer,Integer>` har call pe box/unbox karta hai, aur -128..127 ke bahar har box naya heap object hai. Hot loop mein ye lakhon objects aur GC pressure hai. Primitive versions (`IntUnaryOperator.applyAsInt`) seedha `int` pe chalte hain, zero allocation. Sirf int, long, double ke versions hain (plus `BooleanSupplier`). Naming: `IntXxx` = int input, `ToIntXxx` = int output.
:::

::: card
@q `Function.andThen` aur `compose` mein kya farak hai?
@a `f.andThen(g)` pehle f chalata hai phir g, yaani `g(f(x))`. `f.compose(g)` pehle g phir f, yaani `f(g(x))`. `andThen` padhne ke order mein chalta hai, `compose` maths wale composition ki tarah. `Predicate` ke paas `and`, `or`, `negate` aur Java 11 ka `Predicate.not` hai; `Function.identity()` `x -> x` deta hai.
:::

::: card
@q Target typing kya hai? `Object o = () -> {};` compile kyun nahi hota?
@a Lambda ka apna type nahi hota; compiler context (assignment, method argument, return, cast, ternary) se expected functional interface leta hai aur usi ke hisaab se parameters infer karta hai. Isliye same lambda `Supplier` bhi ban sakta hai aur `Callable` bhi. `Object` functional interface nahi hai, toh error "Object is not a functional interface". `var r = () -> {}` bhi fail hota hai. Fix: cast, jaise `(Runnable) () -> {}`.
:::

::: card
@q `executor.submit(lambda)` mein compiler `Runnable` aur `Callable` mein se kaise chunta hai?
@a Body dekh ke. `() -> 42` sirf value-compatible hai, toh `Callable`. `() -> System.out.println()` sirf void-compatible, toh `Runnable`. `() -> counter.incrementAndGet()` dono mein fit hai; zero-param lambda explicitly typed hai, aur most-specific rule non-void return wale (`Callable`) ko jitata hai. `submit(() -> Thread.sleep(100))` sirf `Runnable` mein fit hai aur `run()` checked exception nahi phenk sakta, toh compile error; `{ Thread.sleep(100); return null; }` likho.
:::

::: card
@q Lambda local variable ko modify kyun nahi kar sakta, par field ko kar sakta hai?
@a Lambda local variable ki value copy karke le jaata hai (`invokedynamic` ka argument ban ke), variable nahi. Local stack frame mein hai jo lambda se pehle khatam ho sakta hai; badalne dete toh copy aur original alag ho jaate. Saath hi locals thread-confined hain, aur mutation allow karne se wo threads ke beech unsynchronised shared state ban jaate. Field ke liye lambda `this` capture karta hai aur heap pe current value padhta/likhta hai, toh allowed hai, par thread-safe nahi.
:::

::: card
@q `int[]` ya `AtomicInteger` se effectively-final rule bypass karna smell kyun hai?
@a Ye compiler ke safety net ko jaan-boojh ke kaatna hai: shared mutable state wapas aa jaata hai, bas chhup jaata hai. `int[]` counter parallel stream mein lost updates deta hai (mere runs mein 50000 ki jagah 12k–33k). `AtomicInteger` correct hai par saare threads ek counter pe contend karte hain, aur ye dikhata hai ki stream ko loop ki tarah use kiya. Sahi fix: `count()`, `sum()`, `collect`, `reduce`, ya simple for loop.
:::

::: card
@q Lambda mein `this` kiska hota hai, aur anonymous class mein?
@a Lambda lexically scoped hai: `this` enclosing class ka instance hai, aur lambda naya scope nahi banata (enclosing local ka naam dobara declare karna error hai). Anonymous class nayi class hai: `this` anonymous object khud hai, uske fields bahar walon ko shadow karte hain, aur outer tak `Outer.this` se pahunchte hain. Static context mein lambda ka koi `this` nahi hota.
:::

::: card
@q Lambda aur anonymous class mein kya farak hai?
@a Lambda sirf functional interface target kar sakta hai; anonymous class koi bhi interface ya class (abstract bhi), kai methods ke saath. Lambda ka `this` enclosing object hai, apna state nahi rakh sakta, naya scope nahi banata. Anonymous class ki compile time pe alag `$1.class` file banti hai aur har evaluation pe `new` hota hai; lambda body private synthetic method banti hai, class runtime pe `LambdaMetafactory` se, aur non-capturing lambda ka ek instance reuse hota hai.
:::

::: card
@q Method references ke chaar types kya hain?
@a Static (`Integer::parseInt` = `s -> Integer.parseInt(s)`), bound instance (`greeting::concat` = `s -> greeting.concat(s)`, receiver pehle se fix), unbound instance (`String::compareToIgnoreCase` = `(a, b) -> a.compareToIgnoreCase(b)`, pehla argument receiver banta hai), aur constructor (`ArrayList::new`, array ke liye `String[]::new`). Kaunsa overload ya constructor chalega, ye target functional interface decide karta hai.
:::

::: card
@q Bound method reference aur equivalent lambda mein behaviour ka koi farak hai?
@a Haan. Bound reference ka receiver reference banate waqt hi evaluate hota hai: `s::length` mein `s` null hai toh NPE turant, jabki `() -> s.length()` mein call pe. Receiver variable pe effectively-final rule nahi hai, toh baad mein reassign kar sakte ho, aur reference purane object ko hi call karega. Par object pakda jaata hai, snapshot nahi: mutable object badla toh naya state dikhega.
:::

::: card
@q Lambdas internally kaise implement hote hain? Unki `.class` file kyun nahi banti?
@a javac lambda body ko usi class ke private synthetic method (`lambda$main$0`) mein daalta hai aur lambda ki jagah `invokedynamic` likhta hai, bootstrap `LambdaMetafactory.metafactory`. Pehli execution pe metafactory runtime pe hidden class (Java 15+) banata hai jo interface implement karke us method ko call karti hai; call site ek baar link hota hai. Captured values constructor arguments ban ke jaati hain. Method references ko synthetic method nahi chahiye. Fayde: kam class files, lazy creation, aur JVM strategy badal sakta hai bina recompile.
:::

::: card
@q Kya do baar evaluate hua lambda same object hota hai?
@a Spec guarantee nahi deta: JLS kehta hai naya instance ban sakta hai ya purana reuse ho sakta hai. HotSpot pe non-capturing lambda ka ek hi instance call site se bandha hota hai (har baar same object), aur capturing lambda har evaluation pe naya object banata hai. Isliye lambdas pe `==`, `synchronized` ya identity-based dedupe pe depend mat karo; listener unregister karna ho toh reference variable mein rakho.
:::

::: card
@q Lambda ke andar checked exception kaise handle karein?
@a `Function`, `Consumer` jaise interfaces `throws` declare nahi karte, toh checked exception lambda se bahar nahi ja sakta, aur `forEach` ke bahar `try/catch` kaam nahi karta. Options: lambda ke andar catch karke wrap (`UncheckedIOException`), ek `ThrowingFunction` + adapter, failure ko result/data banana, ya simple for loop. Apni API ho toh `interface ThrowingSupplier<T, E extends Exception> { T get() throws E; }` jaisa generic exception parameter rakho, compiler exact type infer karega.
:::

::: card
@q Sneaky throw kya hai aur khatarnak kyun hai?
@a Generics trick: `<E extends Throwable> void sneaky(Throwable t) throws E { throw (E) t; }`. Call site pe E `RuntimeException` infer hota hai aur cast erase ho jaata hai, toh checked exception bina wrap ke aur bina declare kiye nikal jaata hai (Lombok `@SneakyThrows`). Khatra: caller `catch (IOException)` likh hi nahi sakta (compile error), aur Spring `@Transactional` default mein checked exception pe rollback nahi karta, toh transaction commit ho jaata hai. Wrap karna behtar hai.
:::

::: quiz
@q Inme se kaunsa interface lambda ka target **nahi** ban sakta?
@options
- `Comparator<T>`
- `Runnable`
- `Iterator<T>`
- `Iterable<T>`
@answer 3
@explain `Iterator` mein `hasNext()` aur `next()` dono abstract hain, toh javac bolta hai "Iterator is not a functional interface". `Comparator` ka `equals` Object method ka redeclaration hai jo count nahi hota. `Iterable` mein sirf `iterator()` abstract hai, toh `@FunctionalInterface` na hote hue bhi wo lambda le leta hai.
:::

::: quiz
@q `T` lo, `boolean` lautao: ye kaunsa functional interface hai?
@options
- `Function<T, Boolean>` hi ek option hai
- `Supplier<T>`
- `Predicate<T>`
- `Consumer<T>`
@answer 3
@explain `Predicate<T>` ka method `boolean test(T t)` hai, aur ye primitive `boolean` lautata hai, isliye boxing nahi hoti. Saath mein `and`, `or`, `negate`, `Predicate.not` jaise composition methods milte hain. `Function<T, Boolean>` chalega par har result box hoga.
:::

::: quiz
@q `ExecutorService pool` ke liye `pool.submit(() -> counter.incrementAndGet())` (counter ek `AtomicInteger`) kaunsa overload chunega?
@options
- `submit(Runnable)`
- `submit(Callable<T>)`
- Compile error: reference to submit is ambiguous
- Runtime pe decide hota hai
@answer 2
@explain Method call statement bhi ban sakti hai aur value bhi deti hai, toh dono overloads applicable hain. Zero-parameter lambda explicitly typed maana jaata hai, aur most-specific rule non-void return wale functional interface (`Callable`) ko void wale (`Runnable`) se zyada specific maanta hai. Isliye `Future<Integer> f = pool.submit(() -> counter.incrementAndGet());` compile hota hai.
:::

::: quiz
@q Ye code kis line pe compile error dega?
```java nocheck
int x = 0;                                  // line 1
Runnable r = () -> System.out.println(x);   // line 2
x++;                                        // line 3
r.run();                                    // line 4
```
@options
- Line 1
- Line 2
- Line 3
- Koi error nahi, `0` print hoga
@answer 2
@explain `x++` ki wajah se `x` effectively final nahi raha, aur javac error us jagah report karta hai jahan lambda use reference karta hai: line 2 pe "local variables referenced from a lambda expression must be final or effectively final". Line 3 apne aap mein legal hai.
:::

::: quiz
@q `(a, b) -> a.compareToIgnoreCase(b)` (dono `String`) ka equivalent method reference kaunsa hai?
@options
- `String::compareToIgnoreCase`
- `"a"::compareToIgnoreCase`
- `Comparator::compareToIgnoreCase`
- `String::new`
@answer 1
@explain Ye unbound instance method reference hai: `Comparator<String>` ka pehla argument (`a`) receiver ban jaata hai aur doosra (`b`) method ka argument. `"a"::compareToIgnoreCase` bound reference hai jo ek hi argument wala function deta (`b -> "a".compareToIgnoreCase(b)`).
:::

::: quiz
@q javac lambda `() -> System.out.println("hi")` ke liye kya generate karta hai?
@options
- Ek alag `Outer$1.class` file, anonymous class ki tarah
- Ek private synthetic method (jaise `lambda$main$0`) aur lambda ki jagah `invokedynamic` instruction
- Ek `java.lang.reflect.Proxy` jo runtime pe banta hai
- Kuch nahi; JVM source code interpret karta hai
@answer 2
@explain Body ek private synthetic method banti hai aur lambda ki jagah `invokedynamic` aata hai jiska bootstrap `LambdaMetafactory.metafactory` hai. Implementing class runtime pe hidden class ke roop mein banti hai, disk pe koi file nahi. Anonymous class ko hi `Outer$1.class` milti hai.
:::

::: quiz
@q HotSpot (JDK 25) pe ye kya print karega?
```java
import java.util.*;

public class QIdentity {
    public static void main(String[] args) {
        List<Runnable> plain = new ArrayList<>();
        List<Runnable> capturing = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            int n = i;
            plain.add(() -> System.out.print("x"));
            capturing.add(() -> System.out.print(n));
        }
        System.out.println((plain.get(0) == plain.get(1)) + " " + (capturing.get(0) == capturing.get(1)));
    }
}
```
@options
- true true
- true false
- false false
- false true
@answer 2
@explain Non-capturing lambda ke liye metafactory ek hi instance bana ke call site se baandh deta hai, toh har evaluation pe same object. Capturing lambda (`n` capture karta hai) har baar naya object banata hai. JLS ye guarantee nahi deta, isliye production code mein lambdas ki identity pe depend mat karo.
:::

::: quiz
@q `Function<Integer, Integer> f = x -> x + 1, g = x -> x * 10;` ke baad `f.compose(g).apply(2)` kya dega?
@options
- 30
- 21
- 12
- 3
@answer 2
@explain `f.compose(g)` pehle `g` chalata hai, phir `f`: g(2) = 20, f(20) = 21. `f.andThen(g).apply(2)` hota toh pehle f (3) phir g (30).
:::

::: quiz
@q `Optional.of("blr").orElse(loadDefault())` mein `loadDefault()` kab chalta hai?
@options
- Kabhi nahi, kyunki value maujood hai
- Hamesha, kyunki argument method call se pehle evaluate hota hai
- Sirf jab value null ho
- Sirf pehli baar, phir cache hota hai
@answer 2
@explain Java method call se pehle saare arguments evaluate karta hai, toh `orElse(loadDefault())` value hone par bhi `loadDefault()` chala deta hai. `orElseGet(this::loadDefault)` ek `Supplier` leta hai jo sirf khaali `Optional` pe chalta hai. Mehenga default ho toh `orElseGet` lo.
:::
