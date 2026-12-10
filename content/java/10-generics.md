# Generics: erasure, wildcards, PECS

Tum roz generics likhte ho: `List<Order>`, `Map<String, List<User>>`, `Optional<T>`, `ResponseEntity<T>`, `JpaRepository<User, Long>`. Jab tak sab compile ho raha hai, koi sochta nahi. Interview mein sawaal wahan se aate hain jahan generics "ajeeb" lagte hain: "`List<Integer>` ko `List<Number>` variable mein kyun nahi daal sakte?", "`List<? extends Number>` mein `add` kyun nahi hota?", "`new T()` kyun nahi likh sakte?", "Jackson ko `TypeReference` kyun chahiye?". In sab ke jawab do ideas mein hain: **invariance** (compile time pe type safety) aur **type erasure** (runtime pe type arguments gayab). Is chapter mein: generics kyun aaye, generic classes/methods aur type inference, bounds, invariance, wildcards aur PECS, erasure aur uske side effects, heap pollution, workarounds, recursive generics, aur records/sealed types ke saath generics. Collections ka API ([chapter 6](#/topic/java-06)) aur Streams ([chapter 12](#/topic/java-12)) generics se bhare hain, toh ye chapter un dono ka grammar hai.

## Generics kyun? Raw types wala zamana

Java 5 (2004) se pehle collections sirf `Object` rakhte the. `List` mein kuch bhi daal sakte the, aur nikalte waqt har baar cast karna padta tha. Galat type andar ghus gaya toh compiler chup rehta, aur `ClassCastException` tab aata jab koi use padhta: aksar kisi aur class mein, kisi aur din.

```java
import java.util.*;

public class RawTypesDemo {
    @SuppressWarnings({"rawtypes", "unchecked"})
    static List loadOrderIds() {                        // Java 1.4 style: no type arguments
        List ids = new ArrayList();
        ids.add("ORD-1");
        ids.add("ORD-2");
        ids.add(3);                                     // a bug, and nothing stops it
        return ids;
    }

    @SuppressWarnings("rawtypes")
    public static void main(String[] args) {
        List ids = loadOrderIds();
        for (int i = 0; i < ids.size(); i++) {
            try {
                String id = (String) ids.get(i);        // a cast on every read
                System.out.println(id.toLowerCase());
            } catch (ClassCastException e) {
                System.out.println("ClassCastException at index " + i);   // far away from the real bug
            }
        }

        List<String> typed = new ArrayList<>();
        typed.add("ORD-1");
        // typed.add(3);                                // compile error: int cannot be converted to String
        String first = typed.get(0);                    // no cast
        System.out.println(first);
    }
}
```

Output: `ord-1`, `ord-2`, `ClassCastException at index 2`, `ORD-1`. Generics ne teen cheezein di:

1. **Compile-time type safety**: `List<String>` mein `3` daalne ki koshish compile hi nahi hoti (`incompatible types: int cannot be converted to String`). Bug IDE mein pakda gaya, production mein nahi.
2. **Casts khatam**: `typed.get(0)` seedha `String` deta hai.
3. **Code khud documentation**: `Map<String, List<Order>>` padh ke pata chal jaata hai andar kya hai.

Bina type arguments ke generic type ka naam (`List`, `ArrayList`) **raw type** kehlata hai. Wo sirf purane code ke saath compatibility ke liye zinda hai. Raw type use karte hi us expression ki generic checking band ho jaati hai, aur compiler sirf `rawtypes`/`unchecked` warnings deta hai. Naye code mein raw types mat likho.

Ek design decision is poore chapter ki jad hai. Java 5 ko lakhon lines ke purane code aur pehle se compiled libraries ke saath chalna tha, bina JVM badle. Isliye generics **type erasure** se implement hue: type arguments sirf compiler tak rehte hain, bytecode mein `ArrayList<String>` aur `ArrayList<Integer>` ek hi class hain. "`new T()` kyun nahi?" jaise aadhe sawaal isi decision se nikalte hain.

## Generic classes, interfaces aur methods

**Generic class/interface**: type parameter naam ke baad angle brackets mein aata hai, aur andar normal type ki tarah use hota hai. Convention ek capital letter ka hai: `T` (type), `E` (element), `K`/`V` (key/value), `R` (result). Lambe naam bhi chalte hain, jaise Spring Data ka `CrudRepository<T, ID>`.

**Generic method**: method ka apna type parameter, jo return type se **pehle** declare hota hai: `static <T> T firstOrDefault(List<T> list, T fallback)`. Ye class ke type parameter se independent hai. Static methods ke liye yahi raasta hai, kyunki class ka `T` static context mein use nahi ho sakta (error: `non-static type variable T cannot be referenced from a static context`). Static member poori class ka ek hai, kisi ek `Box<String>` ka nahi.

### Type inference aur diamond

Compiler type arguments khud nikaalta hai:

- **Arguments se**: `firstOrDefault(List.of("a"), "b")` → `T = String`.
- **Target type se**: `List<String> empty = Collections.emptyList();` mein koi argument nahi, par left side se `T = String`. Java 8 se ye inference method arguments ke andar bhi kaam karti hai (`process(Collections.emptyList())`).
- **Diamond `<>`** (Java 7): `Map<String, List<Integer>> m = new HashMap<>();` mein right side dohraani nahi padti. Java 9 se diamond anonymous classes ke saath bhi chalta hai.

`var` aur diamond saath mein jaal hain: `var list = new ArrayList<>();` mein left side se koi info nahi, toh type `ArrayList<Object>` ban jaata hai aur usme kuch bhi add ho jaata hai. `var` ke saath type right side pe likho: `var list = new ArrayList<String>();`.

### Explicit type witness

Kabhi inference fail hoti hai, ya tumhari marzi ka type nahi chunti. Tab call se pehle type khud likh do: `Collections.<String>emptyList()`, `List.<Number>of(1, 2.5)`. Static methods pe class name ke baad, instance methods pe `this.<T>foo()` ya `obj.<T>foo()`. Example: `var x = List.of(1, 2.5);` mein compiler `Integer` aur `Double` ka common type nikaalta hai, jo ek intersection type hai (`Number`, `Comparable<...>`, `Constable`, `ConstantDesc`), aur phir `List<Number> y = x;` pe error aata hai: `incompatible types: List<INT#1> cannot be converted to List<Number>`. `List.<Number>of(1, 2.5)` likho toh type seedha `List<Number>`.

Sabse common real case comparator chain hai: `words.sort(Comparator.comparing(s -> s.length()).reversed())` compile nahi hota (javac 25: `cannot find symbol ... location: variable s of type Object`). Inference target type se chalti hai, par `.reversed()` ke receiver, yaani `comparing(...)` ke result, ka koi target type nahi hota; aur implicitly typed lambda `s -> ...` se compiler `T` nahi nikaalta, toh `T = Object`. Witness `Comparator.<String, Integer>comparing(s -> s.length()).reversed()` ise theek karta hai; method reference `String::length` ya typed lambda `(String s) -> ...` bhi. Ye trap detail mein [chapter 9 (Trap 5)](#/topic/java-09) mein hai.

```java
import java.util.*;
import java.util.function.*;

public class GenericBasics {
    static class Box<T> {                                         // T: class-level type parameter
        private final T value;
        Box(T value) { this.value = value; }
        T get() { return value; }

        <R> Box<R> map(Function<? super T, ? extends R> f) {      // R: method-level type parameter
            return new Box<>(f.apply(value));
        }
    }

    interface Repository<T, ID> {                                 // generic interface, Spring Data style
        Optional<T> findById(ID id);
    }

    static <T> T firstOrDefault(List<T> list, T fallback) {      // <T> comes before the return type
        return list.isEmpty() ? fallback : list.get(0);
    }

    public static void main(String[] args) {
        Box<String> name = new Box<>("asha");                     // diamond: T from the left side
        Box<Integer> len = name.map(String::length);              // R inferred as Integer
        System.out.println(name.get() + " " + len.get());         // asha 4

        Repository<String, Integer> repo = id -> Optional.of("user-" + id);
        System.out.println(repo.findById(7).orElseThrow());       // user-7

        System.out.println(firstOrDefault(List.of(), "none"));    // none
        List<String> empty = Collections.emptyList();             // T inferred from the target type
        System.out.println(empty.size() + " " + Collections.<String>emptyList().size());   // 0 0

        var numbers = List.<Number>of(1, 2.5);                    // witness: element type is exactly Number
        List<Number> sameType = numbers;                          // fine; without the witness this line fails
        System.out.println(sameType);                             // [1, 2.5]

        var anything = new ArrayList<>();                         // var + diamond = ArrayList<Object>
        anything.add(1);
        anything.add("two");
        System.out.println(anything);                             // [1, two]
    }
}
```

## Bounded type parameters

Unbounded `T` pe tum sirf `Object` ke methods call kar sakte ho. `T` se number ki value chahiye ya compare karna hai, toh **bound** do: `<T extends Number>`. Bound mein `extends` class aur interface dono ke liye likhte hain (`implements` nahi). Ab `T` pe `doubleValue()` call ho sakta hai, aur `total(List.of("x"))` compile nahi hoga.

### `<T extends Comparable<? super T>>` step by step

Generic `max` likhte hain. Pehli koshish: `static <T extends Comparable<T>> T max(List<T> list)`, yaani "T apne aap se compare ho sakta hai". `Integer`, `String` ke liye chalta hai. Par `MaxDemo` class mein `max(dates)` (ek `List<LocalDate>`) call karo toh javac 25 ye bolta hai:

```text
MaxDemo.java:13: error: method max in class MaxDemo cannot be applied to given types;
        System.out.println(max(dates));
                           ^
  required: List<T>
  found:    List<LocalDate>
  reason: inference variable T has incompatible equality constraints ChronoLocalDate,LocalDate
  where T is a type-variable:
    T extends Comparable<T> declared in method <T>max(List<T>)
```

Wajah: `LocalDate` `Comparable<LocalDate>` **nahi** hai. Wo `ChronoLocalDate` implement karta hai, aur JDK mein `ChronoLocalDate extends ... Comparable<ChronoLocalDate>` hai. Matlab `LocalDate` sirf apne **parent type** se compare hone ka promise karta hai. Apni hierarchy mein bhi yahi hota hai: `Fruit implements Comparable<Fruit>` aur `Apple extends Fruit`, toh `Apple` ek `Comparable<Fruit>` hai, `Comparable<Apple>` nahi.

Fix `<T extends Comparable<? super T>>` ko tod ke padho:

1. `T extends Comparable<...>`: T ke paas `compareTo` hai.
2. `Comparable<? super T>`: wo `compareTo` kisi aise type ko leta hai jo **T ya T ka koi supertype** hai.
3. Milake: "T compare ho sakta hai, chahe comparison logic T ki class mein likha ho ya kisi parent mein." `LocalDate` ka `Comparable<ChronoLocalDate>` ab fit hai, kyunki `ChronoLocalDate` `LocalDate` ka supertype hai.

JDK ka asli signature (JDK 25 ke `Collections.java` se):

```java nocheck
public static <T extends Object & Comparable<? super T>> T max(Collection<? extends T> coll)
```

`Object &` kyun? Multiple bounds mein erasure **pehle bound** pe hota hai. Generics se pehle `Collections.max` `Object` return karta tha. Sirf `Comparable<? super T>` hota toh erased return type `Comparable` ho jaata aur purane compiled code ka binary signature toot jaata. `Object` ko pehla bound rakhne se erased signature `Object max(Collection)` hi raha. Binary compatibility ka ye trick interview mein bonus point hai.

### Multiple bounds

`<T extends A & B & C>` ka matlab: T teeno ka subtype hona chahiye. Rules: zyada se zyada **ek class**, aur wo **sabse pehle**; baaki interfaces. Class baad mein likhi (`<T extends Runnable & Number>`) toh error `interface expected here`. Erasure pehle bound ka hota hai.

```java
import java.time.*;
import java.util.*;

public class BoundsDemo {
    static <T extends Number> double total(List<T> values) {     // the bound allows Number methods
        double sum = 0;
        for (T v : values) sum += v.doubleValue();
        return sum;
    }

    static <T extends Comparable<? super T>> T max(Collection<? extends T> items) {
        Iterator<? extends T> it = items.iterator();
        T best = it.next();
        while (it.hasNext()) {
            T x = it.next();
            if (x.compareTo(best) > 0) best = x;
        }
        return best;
    }

    // one class first, then interfaces: T is both a Number and Comparable
    static <T extends Number & Comparable<? super T>> String describeMax(List<T> list) {
        T m = max(list);
        return m + " (as double " + m.doubleValue() + ")";
    }

    public static void main(String[] args) {
        System.out.println(total(List.of(1, 2, 3)) + " " + total(List.of(1.5, 2.5)));   // 6.0 4.0

        List<LocalDate> dates = List.of(LocalDate.of(2026, 1, 5), LocalDate.of(2026, 3, 1));
        System.out.println(max(dates));                           // 2026-03-01 : works thanks to ? super T
        System.out.println(max(List.of("kiwi", "apple", "pear")));   // pear
        System.out.println(describeMax(List.of(7L, 42L, 9L)));    // 42 (as double 42.0)
    }
}
```

## Invariance: `List<Integer>` ek `List<Number>` kyun nahi?

`Integer` `Number` ka subtype hai, toh intuition kehti hai `List<Integer>` bhi `List<Number>` ka subtype hoga. Nahi hai. Generics **invariant** hain: `List<A>` aur `List<B>` ka koi relation nahi jab tak `A` aur `B` exactly same na hon, chahe `A` `B` ka subclass ho.

Kyun? Maan lo ye allowed hota:

```java nocheck
List<Integer> ints = new ArrayList<>();
List<Number> nums = ints;      // suppose this compiled
nums.add(3.14);                // a Double is a Number: fine for a List<Number>
Integer i = ints.get(0);       // the "List<Integer>" now holds a Double: ClassCastException
```

Isliye doosri line pe hi error aata hai: `incompatible types: List<Integer> cannot be converted to List<Number>`.

Arrays ne Java 1.0 mein ulta decision liya tha: arrays **covariant** hain, `Integer[]` ek `Number[]` hai. Wahi hole wahan bhi khulta hai, par arrays ko apna component type runtime pe pata hota hai (wo **reified** hain), toh JVM har store pe check karta hai aur galat type pe `ArrayStoreException` deta hai. Generics ke paas ye option nahi tha: erasure ke baad runtime pe `ArrayList` ko pata hi nahi ki wo `Integer` ki list hai. Toh safety compile time pe deni padi, aur wo invariance se aati hai.

| | Arrays | Generics |
|---|---|---|
| Subtyping | covariant: `Integer[]` ek `Number[]` hai | invariant: `List<Integer>` ek `List<Number>` nahi |
| Runtime type info | reified: array apna component type jaanta hai | erased: runtime pe sirf `ArrayList` |
| Galat type store | runtime pe `ArrayStoreException` | compile error |
| Bug kab pakda gaya | production mein | IDE mein |

Invariance sirf **type argument** pe hai. Class ke level pe subtyping normal chalti hai jab argument same ho: `ArrayList<String>` ek `List<String>` hai, aur `List<String>` ek `Collection<String>`.

```java
import java.util.*;

public class CovarianceDemo {
    public static void main(String[] args) {
        Integer[] ints = {1, 2, 3};
        Number[] nums = ints;                          // arrays are covariant: compiles
        try {
            nums[0] = 3.14;                            // a Double into what is really an Integer[]
        } catch (ArrayStoreException e) {
            System.out.println("ArrayStoreException: " + e.getMessage());   // ArrayStoreException: java.lang.Double
        }
        System.out.println(nums.getClass().getSimpleName());   // Integer[] : the array knows its real type

        List<Integer> intList = new ArrayList<>(List.of(1, 2, 3));
        // List<Number> numList = intList;             // compile error: generics are invariant
        List<? extends Number> someNumbers = intList;  // allowed: "a list of some subtype of Number"
        Collection<Integer> asCollection = intList;    // allowed: same type argument
        System.out.println(someNumbers.get(0) + " " + asCollection.size());   // 1 3
    }
}
```

## Wildcards: `?`, `? extends T`, `? super T`

Invariance safe hai par rigid: `sum(List<Number>)` likha toh `List<Integer>` pass nahi hoga. **Wildcards** flexibility wapas laate hain, controlled tareeke se. Wildcard ka matlab hai "ek specific type hai, par mujhe nahi pata kaunsa".

**`List<?>` (unbounded)**: "kisi ek type ki list". Koi bhi `List<X>` pass ho sakti hai. Padhoge toh `Object` milega. Add sirf `null` kar sakte ho, kyunki compiler ko pata nahi list kis type ki hai. Ye teen alag cheezein hain:

- `List<Object>`: sirf `List<Object>` accept karta hai (`List<String>` nahi), aur isme kuch bhi add kar sakte ho.
- `List<?>`: koi bhi list accept karta hai, par `null` ke alawa add nahi. Type-safe.
- raw `List`: koi bhi list accept, aur kuch bhi add, bina check ke. Unsafe.

Jab method ko sirf type-independent kaam karna ho (`size`, `clear`, elements ko `Object` ki tarah print karna) toh `List<?>` lo.

**`List<? extends Number>` (upper bound)**: "Number ya uske kisi subtype ki list". `List<Integer>`, `List<Double>`, `List<Number>` sab chalenge. **Padhna safe** hai: jo bhi nikle, kam se kam `Number` hai. **Add nahi** kar sakte: list asal mein `List<Double>` ho sakti hai, toh `Integer` daalna galat hoga, aur compiler ko pata nahi. javac ka error: `incompatible types: int cannot be converted to CAP#1`, jahan `CAP#1` matlab "capture of ? extends Number", ek anjaan type. Sirf `null` add hota hai.

**`List<? super Integer>` (lower bound)**: "Integer ya uske kisi supertype ki list": `List<Integer>`, `List<Number>`, `List<Object>`. **Add safe** hai: `Integer` jo bhi daalo, in teeno mein fit. **Padhna** sirf `Object` deta hai, kyunki list `List<Object>` bhi ho sakti hai.

| Parameter type | Kaunsi lists pass ho sakti hain | `get` kya deta hai | Kya add kar sakte ho |
|---|---|---|---|
| `List<Number>` | sirf `List<Number>` | `Number` | koi bhi `Number` |
| `List<? extends Number>` | `List<Number>`, `List<Integer>`, `List<Double>` ... | `Number` | sirf `null` |
| `List<? super Integer>` | `List<Integer>`, `List<Number>`, `List<Object>` | `Object` | `Integer` (aur `null`) |
| `List<?>` | koi bhi list | `Object` | sirf `null` |

```java
import java.util.*;

public class WildcardDemo {
    static double sum(List<? extends Number> nums) {          // only reads: extends
        double total = 0;
        for (Number n : nums) total += n.doubleValue();
        return total;
    }

    static void addSquares(List<? super Integer> sink, int n) {   // only writes Integers: super
        for (int i = 1; i <= n; i++) sink.add(i * i);
    }

    static int countNonNull(List<?> items) {                  // only Object-level work: ?
        int c = 0;
        for (Object o : items) if (o != null) c++;
        return c;
    }

    public static void main(String[] args) {
        System.out.println(sum(List.of(1, 2, 3)) + " " + sum(List.of(1.5, 2.5)));   // 6.0 4.0

        List<Number> numbers = new ArrayList<>();
        List<Object> objects = new ArrayList<>();
        addSquares(numbers, 3);
        addSquares(objects, 2);
        System.out.println(numbers + " " + objects);          // [1, 4, 9] [1, 4]

        List<? extends Number> producer = numbers;
        Number first = producer.get(0);                       // reading gives a Number
        List<? super Integer> consumer = objects;
        Object any = consumer.get(1);                         // reading gives only Object
        System.out.println(first + " " + any);                // 1 4
        System.out.println(countNonNull(Arrays.asList("a", null, "b")));   // 2
    }
}
```

## PECS: Producer Extends, Consumer Super

Ye mnemonic Joshua Bloch ne *Effective Java* mein diya: **parameter tumhe T de raha hai (producer) toh `? extends T`; parameter T le raha hai (consumer) toh `? super T`. Dono karta hai toh exact `T`, wildcard nahi.** "Producer" aur "consumer" tumhare method ke nazariye se hain: jis collection se tum **padhte** ho wo elements produce kar raha hai; jisme **likhte** ho wo consume kar raha hai.

JDK ka har flexible API yahi rule follow karta hai (signatures JDK 25 source se):

| Method | Signature | PECS reading |
|---|---|---|
| `Collections.copy` | `<T> void copy(List<? super T> dest, List<? extends T> src)` | `src` produce karta hai, `dest` consume |
| `Collection.addAll` | `boolean addAll(Collection<? extends E> c)` | `c` se sirf padhna hai |
| `Collections.addAll` | `<T> boolean addAll(Collection<? super T> c, T... elements)` | `c` mein likhna hai |
| `Collections.max` | `<T extends Object & Comparable<? super T>> T max(Collection<? extends T> coll)` | `coll` producer; `Comparable` consumer |
| `List.sort` | `void sort(Comparator<? super E> c)` | comparator `E` leta hai: consumer |
| `Stream.map` | `<R> Stream<R> map(Function<? super T, ? extends R> mapper)` | function `T` khaata hai, `R` deta hai |

`Comparable` aur `Comparator` hamesha **consumers** hain: wo T ko lete hain aur `int` lautaate hain. Isiliye `Comparator<? super T>`: ek `Comparator<Person>` se `List<Employee>` sort ho sakti hai, kyunki jo comparator kisi bhi Person ko compare kar sakta hai, wo Employee ko bhi kar lega.

Apni class mein PECS: ek `Stack<E>` jisme `pushAll` aur `popAll` hain. Bina wildcard ke `pushAll(Iterable<E> src)` likha toh `Stack<Number>` mein `List<Integer>` push nahi hogi: javac `incompatible types: List<Integer> cannot be converted to Iterable<Number>` bolta hai.

```java
import java.util.*;

public class PecsDemo {
    static class Stack<E> {
        private final Deque<E> items = new ArrayDeque<>();
        void push(E e) { items.push(e); }
        E pop() { return items.pop(); }
        boolean isEmpty() { return items.isEmpty(); }

        void pushAll(Iterable<? extends E> src) {        // src PRODUCES E for us: extends
            for (E e : src) push(e);
        }

        void popAll(Collection<? super E> dst) {         // dst CONSUMES E from us: super
            while (!isEmpty()) dst.add(pop());
        }
    }

    static class Person {
        final String name;
        Person(String name) { this.name = name; }
        @Override public String toString() { return name; }
    }

    static class Employee extends Person {
        Employee(String name) { super(name); }
    }

    public static void main(String[] args) {
        Stack<Number> stack = new Stack<>();
        List<Integer> ints = List.of(1, 2);
        List<Double> doubles = List.of(3.5);
        stack.pushAll(ints);                             // List<Integer> fits Iterable<? extends Number>
        stack.pushAll(doubles);                          // so does List<Double>
        List<Object> sink = new ArrayList<>();
        stack.popAll(sink);                              // List<Object> fits Collection<? super Number>
        System.out.println(sink);                        // [3.5, 2, 1]

        List<Object> dest = new ArrayList<>(List.of("x", "y", "z"));
        List<Integer> src = List.of(10, 20);
        Collections.copy(dest, src);                     // T = Integer: dest is a List<? super Integer>
        System.out.println(dest);                        // [10, 20, z]

        Comparator<Person> byName = Comparator.comparing(p -> p.name);
        List<Employee> team = new ArrayList<>(List.of(new Employee("ravi"), new Employee("asha")));
        team.sort(byName);                               // sort(Comparator<? super Employee>)
        System.out.println(team + " max=" + Collections.max(team, byName));   // [asha, ravi] max=ravi
    }
}
```

Wildcards ke kuch design rules:

- Wildcards **input parameters** pe lagao. **Return type mein wildcard mat do** (`List<? extends Number> getAll()`): har caller ko wo wildcard jhelna padega. Concrete type return karo.
- Achha wildcard API invisible hota hai: caller sahi cheez pass karta hai aur chal jaata hai. Agar caller ko wildcards ke baare mein sochna pad raha hai, toh API design mein gadbad hai.
- **Type parameter ya wildcard?** `<T> void f(List<T> list)` aur `void f(List<?> list)` caller ke liye barabar hain. Type parameter tab lo jab T ko **do jagah jodna** ho: param aur return (`<T> T first(List<T>)`), ya do params (`<T> void copy(List<? super T>, List<? extends T>)`). Sirf ek jagah aaye toh wildcard simple hai.

::: interview
"PECS samjhao" pe sirf full form mat bolo. Ek JDK example do: "`Collections.copy(List<? super T> dest, List<? extends T> src)`. `src` se main padhta hoon, wo T produce karta hai, toh `extends`: `List<Integer>` bhi chalegi. `dest` mein likhta hoon, wo consume karta hai, toh `super`: `List<Number>` ya `List<Object>` bhi chalegi. Comparator hamesha consumer hai, isliye `sort(Comparator<? super E>)`. Return types mein wildcard nahi deta." Ye answer dikhata hai ki tum rule ka *kyun* samajhte ho.
:::

## Wildcard capture aur helper methods

`List<?>` ke do elements swap karne ka method likho:

```java nocheck
static void swap(List<?> list, int i, int j) {
    list.set(i, list.get(j));   // does not compile
}
```

javac 25 `-Xdiags:verbose` ke saath bilkul saaf batata hai kya hua:

```text
error: method set in interface List<E> cannot be applied to given types;
  required: int,CAP#1
  found:    int,CAP#2
  ...
    CAP#1 extends Object from capture of ?
    CAP#2 extends Object from capture of ?
```

Compiler har wildcard ko ek fresh anjaan type se replace karta hai: **capture conversion**. Aur ye har baar `list` likhne pe alag hota hai: `list.set` ke liye `CAP#1`, `list.get` ke liye `CAP#2`. Compiler prove nahi kar sakta ki dono same type hain, toh mana kar deta hai, jabki hum jaante hain ki element usi list se aaya hai.

Fix: ek private generic **helper method** jo capture ko naam de de.

```java
import java.util.*;

public class CaptureDemo {
    public static void swap(List<?> list, int i, int j) {   // clean public API
        swapHelper(list, i, j);                             // T is inferred as the captured type
    }

    private static <T> void swapHelper(List<T> list, int i, int j) {
        list.set(i, list.set(j, list.get(i)));              // everything is T here: type-safe
    }

    public static void main(String[] args) {
        List<String> names = new ArrayList<>(List.of("asha", "ravi", "dev"));
        swap(names, 0, 2);
        System.out.println(names);                          // [dev, ravi, asha]
    }
}
```

Helper call pe compiler `T = CAP#1` infer karta hai, aur helper ke andar sab kuch ek hi `T` hai. Public signature `List<?>` saaf rehta hai. Mazedaar baat: JDK 25 ka `Collections.swap(List<?> list, int i, int j)` ye helper nahi banata. Uske andar comment hai: "instead of using a raw type here, it's possible to capture the wildcard but it will require a call to a supplementary private method", aur phir raw `List` use kiya gaya hai. JDK ke andar ka code raw types se kaam chala sakta hai; tumhare code mein helper wala tareeka behtar hai.

## Type erasure: compiler asal mein kya banata hai

```mermaid
flowchart LR
    A["Source: List of String, T, bounds"] --> B["javac: type checks"]
    B --> C["Erase type params, insert casts, add bridge methods"]
    C --> D["Bytecode: plain List, Object, Comparable"]
    D --> E["JVM: knows nothing about type arguments"]
```

Compile hone ke baad generics ka zyada tar hissa gayab ho jaata hai. javac teen kaam karta hai:

1. **Type parameters ko unke erasure se replace karta hai**: unbounded `T` → `Object`; `T extends Comparable<T>` → `Comparable` (pehla bound); `List<String>` → `List`.
2. **Casts daalta hai** jahan generic value kisi specific type mein use hoti hai.
3. **Bridge methods banata hai**, taaki erasure ke baad bhi overriding aur polymorphism kaam kare.

### Cast: `javap -c` se dekho

```java
import java.util.*;

public class Erasure {
    static String first(List<String> list) {
        return list.get(0);
    }
}
```

`javac Erasure.java && javap -c -p Erasure` (JDK 25) ka relevant hissa:

```text
  static java.lang.String first(java.util.List<java.lang.String>);
    Code:
         0: aload_0
         1: iconst_0
         2: invokeinterface #7,  2            // InterfaceMethod java/util/List.get:(I)Ljava/lang/Object;
         7: checkcast     #13                 // class java/lang/String
        10: areturn
```

`List.get` bytecode mein `Object` return karta hai (`(I)Ljava/lang/Object;`), aur `checkcast String` compiler ne khud daala. Ye wahi cast hai jo tum Java 1.4 mein haath se likhte the. Generics casts khatam nahi karte, **compiler ko likhne dete hain**, aur compile-time checks ki wajah se ye cast fail nahi hota, jab tak raw types ya unchecked casts se kisi ne system ko dhokha na diya ho.

Bounded type parameter pehle bound mein erase hota hai. `class Holder<T extends Comparable<T>>` ke `private T value` field ka descriptor `javap -v` mein `Ljava/lang/Comparable;` dikhta hai, aur `set(T)` ka `(Ljava/lang/Comparable;)V`.

### Bridge methods

```java
public class Version implements Comparable<Version> {
    private final int major;

    public Version(int major) { this.major = major; }

    @Override
    public int compareTo(Version other) {
        return Integer.compare(major, other.major);
    }
}
```

`javap -c -p Version` mein tumhara likha method aur ek extra method dikhta hai:

```text
  public int compareTo(Version);
    Code:
         0: aload_0
         1: getfield      #7                  // Field major:I
         4: aload_1
         5: getfield      #7                  // Field major:I
         8: invokestatic  #13                 // Method java/lang/Integer.compare:(II)I
        11: ireturn

  public int compareTo(java.lang.Object);
    Code:
         0: aload_0
         1: aload_1
         2: checkcast     #8                  // class Version
         5: invokevirtual #19                 // Method compareTo:(LVersion;)I
         8: ireturn
```

`javap -v` us doosre method ke flags dikhata hai: `ACC_PUBLIC, ACC_BRIDGE, ACC_SYNTHETIC`. Ye **bridge method** hai. Kyun chahiye? Erasure ke baad `Comparable` interface ka method `compareTo(Object)` hai. Tumhari class mein sirf `compareTo(Version)` hai, jo JVM ke liye alag descriptor wala alag method hai. `TreeMap` jaisa code `Comparable` ke through `compareTo(Object)` call karta hai; bridge na ho toh tumhara method kabhi call hi na ho. Bridge cast karke asli method ko delegate karta hai. Side effect: koi raw type se galat object pass kare toh bridge ka `checkcast` `ClassCastException` deta hai. Covariant return types (override mein return type narrow karna) ke liye bhi bridges bante hain, aur reflection mein `Method.isBridge()` inhe pehchaanta hai.

### Runtime pe kya bachta hai?

- **Objects apne type arguments nahi jaante.** `new ArrayList<String>().getClass() == new ArrayList<Integer>().getClass()` `true` hai: dono ek hi `ArrayList.class`.
- **Declarations ka generic info bachta hai.** Class file ka `Signature` attribute fields, method parameters/return types, superclass aur interfaces ke type arguments save karta hai. `javap -v Erasure` mein `first` ke liye `descriptor: (Ljava/util/List;)Ljava/lang/String;` (erased, JVM isse call karta hai) ke saath `Signature: ... (Ljava/util/List<Ljava/lang/String;>;)Ljava/lang/String;` bhi hai. Reflection ise `getGenericReturnType()`, `getGenericSuperclass()` jaise methods se padhta hai. Jackson, Spring (`ResolvableType`) aur Hibernate isi se fields ke generic types samajhte hain.

Ek line mein: **declaration ka type bachta hai, object ka nahi.** Super type tokens (aage) isi line pe tike hain.

::: tip
Spring isi ka fayda dependency injection mein uthata hai. `class UserRepo implements Repository<User>` aur `class OrderRepo implements Repository<Order>` dono beans hon, toh `@Autowired Repository<User> repo` (ya constructor parameter) sahi bean chunta hai, bina `@Qualifier` ke: class declarations ke type arguments class file mein hain, aur Spring unhe generic type ko qualifier ki tarah use karke match karta hai. `List<PaymentGateway>` inject karo toh us type ke saare beans milte hain.
:::

```java
import java.lang.reflect.*;
import java.util.*;

public class ErasureRuntimeDemo {
    static class Version implements Comparable<Version> {
        final int major;
        Version(int major) { this.major = major; }
        @Override public int compareTo(Version o) { return Integer.compare(major, o.major); }
    }

    static Map<String, List<Integer>> scores = new HashMap<>();

    public static void main(String[] args) throws Exception {
        List<String> a = new ArrayList<>();
        List<Integer> b = new ArrayList<>();
        System.out.println(a.getClass() == b.getClass());          // true : one ArrayList.class

        for (Method m : Version.class.getDeclaredMethods()) {
            if (m.getName().equals("compareTo")) {
                System.out.println(m.getParameterTypes()[0].getSimpleName() + " bridge=" + m.isBridge());
            }
        }
        // Version bridge=false
        // Object bridge=true      (order of the two lines may vary)

        Field f = ErasureRuntimeDemo.class.getDeclaredField("scores");
        System.out.println(f.getType().getSimpleName());           // Map : erased type
        System.out.println(f.getGenericType());                    // java.util.Map<java.lang.String, java.util.List<java.lang.Integer>>
    }
}
```

### Erasure ke consequences

Ye sab compile errors javac 25 se nikale gaye hain:

| Kya nahi kar sakte | Kyun | javac 25 error |
|---|---|---|
| `new T()` | runtime pe T pata nahi, toh kaunsa constructor? | `unexpected type`, `required: class`, `found: type parameter T` |
| `new T[n]`, `new List<String>[n]` | array creation ko runtime component type chahiye (arrays reified hain) | `generic array creation` |
| `obj instanceof List<String>` (jab `obj` `Object` ho) | runtime pe sirf `List` check ho sakta hai | `Object cannot be safely cast to List<String>` |
| `List<int>` | erasure ke baad `Object`; `int` object nahi | `unexpected type`, `required: reference`, `found: int` |
| `print(List<String>)` aur `print(List<Integer>)` overloads | dono ka erasure `print(List)`, JVM ke liye same method | `name clash: print(List<Integer>) and print(List<String>) have the same erasure` |
| `static T cached;` | static field poori class ka ek hai, saare parameterizations share karte hain | `non-static type variable T cannot be referenced from a static context` |
| `class MyEx<T> extends Exception` | `catch` runtime type check hai | `a generic class may not extend java.lang.Throwable` ([chapter 5](#/topic/java-05)) |

Kuch notes:

- `instanceof` ke saath aaj ka javac ek exception deta hai: jab compiler prove kar sake ki check safe hai, tab generic type allowed hai. `Collection<String> c` pe `c instanceof List<String>` compile hota hai, kyunki agar `c` `List` hai toh `List<String>` hi hoga. `obj instanceof List<?>` hamesha chalta hai.
- Primitives nahi, toh `List<Integer>` mein har element ek alag boxed object hai: `int[]` se kai guna memory, aur `Integer` ka `==` trap ([chapter 1](#/topic/java-01)). Isiliye JDK mein `IntStream`, `ToIntFunction`, `IntFunction` jaise primitive specializations hain.
- Overload clash return type alag hone pe bhi rehta hai: `String first(List<String>)` aur `Integer first(List<Integer>)` pe bhi `name clash`. Alag erasure wale overloads (`print(List<String>)` aur `print(Set<String>)`) theek hain.
- Static field ek hi hai: `Counter<String>` aur `Counter<Integer>` ka static counter same variable hai (Trap 6).

## Reifiable vs non-reifiable types

**Reifiable type** wo hai jiska poora type info runtime pe available hai:

- primitives (`int`), non-generic types (`String`, `Integer`)
- raw types (`List`)
- unbounded wildcard parameterizations (`List<?>`, `Map<?, ?>`)
- inke arrays (`String[]`, `List<?>[]`)

**Non-reifiable**: `List<String>`, `T`, `List<? extends Number>`, `Map<String, Integer>`. Runtime pe inka sirf erased hissa bachta hai.

Isse ye rules nikalte hain:

- Array creation sirf reifiable component type ke saath: `new List<?>[10]` chalta hai, `new List<String>[10]` nahi.
- `instanceof` reifiable type ke saath (upar wala safe-cast exception chhod ke).
- Non-reifiable type pe cast (`(List<String>) obj`, `(T) obj`, `(T[]) new Object[n]`) compile hota hai, par **unchecked** warning ke saath, kyunki runtime pe sirf `List` (ya kuch bhi nahi) check hota hai.
- Varargs parameter andar se array hai, toh non-reifiable varargs (`List<String>...`, `T...`) warnings laate hain. Agla section.

## Heap pollution aur `@SafeVarargs`

**Heap pollution**: parameterized type ka variable aise object ko point kare jo us type ka nahi hai. Jaise `List<String>` variable ke peeche asal mein `Integer` wali list. Ye teen raaston se hota hai: raw types, unchecked casts, aur generic varargs. Khatarnak isliye ki exception wahan nahi aata jahan galti hui; wo wahan aata hai jahan compiler ka daala hua `checkcast` chalta hai, aksar bahut door.

```java
import java.util.*;

public class HeapPollutionDemo {
    @SuppressWarnings({"rawtypes", "unchecked"})
    static void legacyAppend(List list) {               // an old API that takes a raw List
        list.add(42);
    }

    static <T> T[] toArray(T... args) {                  // leaks its varargs array: unsafe
        return args;
    }

    static <T> T[] pickTwo(T a, T b, T c) {
        return toArray(a, b);                            // T is erased here, so an Object[] is created
    }

    @SafeVarargs                                         // safe: only reads the array, never leaks it
    static <T> List<T> listOf(T... items) {
        return new ArrayList<>(Arrays.asList(items));
    }

    public static void main(String[] args) {
        List<String> names = new ArrayList<>(List.of("asha"));
        legacyAppend(names);                             // heap pollution: an Integer inside a List<String>
        System.out.println(names.size() + " " + names);  // 2 [asha, 42] : no exception yet
        try {
            String s = names.get(1);                     // the compiler-inserted checkcast fails here
            System.out.println(s);
        } catch (ClassCastException e) {
            System.out.println("CCE when reading index 1");
        }

        try {
            String[] picked = pickTwo("a", "b", "c");
            System.out.println(picked.length);
        } catch (ClassCastException e) {
            System.out.println("CCE: " + e.getMessage().split(" \\(")[0]);
        }
        System.out.println(listOf("x", "y"));            // [x, y]
    }
}
```

Output:

```text
2 [asha, 42]
CCE when reading index 1
CCE: class [Ljava.lang.Object; cannot be cast to class [Ljava.lang.String;
[x, y]
```

`pickTwo` ke andar `T` erase ho chuka hai, toh `toArray(a, b)` ke liye compiler ne `Object[]` banaya. Wo `main` tak `String[]` ban ke pahuncha, aur caller pe compiler ka `checkcast String[]` fail ho gaya. Kisi line pe koi galti nahi dikhti, phir bhi crash.

Compiler ne chetaavni di thi. Plain `javac` sirf "uses unchecked or unsafe operations" wala note deta hai; `-Xlint:unchecked` ke saath (ya `java HeapPollutionDemo.java` chalao toh) do asli warnings dikhti hain: `toArray` pe `Possible heap pollution from parameterized vararg type T`, aur `pickTwo` ki call pe `unchecked generic array creation for varargs parameter of type T[]`. `List<String>...` jaise parameter pe bhi yahi dono aati hain.

**`@SafeVarargs`** method ke author ka promise hai ki method varargs array ke saath kuch unsafe nahi karta, aur ye call sites ki warnings band kar deta hai. Rules:

- Sirf **static, final ya private** methods aur constructors pe lag sakta hai, kyunki overridable method ka override unsafe ho sakta hai. `public <T> void log(T... xs)` (non-final instance method) pe javac 25: `Invalid SafeVarargs annotation. Instance method <T>log(T...) is neither final nor private.`
- Promise sach hona chahiye: array mein **kuch store mat karo**, aur array ka reference **bahar mat jaane do** (return, field, ya untrusted code ko pass). Upar ka `toArray` dono todta hai.
- JDK ke `List.of(E...)`, `Arrays.asList(T...)`, `Stream.of(T...)` aur `EnumSet.of(E, E...)` `@SafeVarargs` hain.

::: warn
`@SafeVarargs` compiler ko kuch check karne ko nahi kehta, sirf warnings chup karata hai. Uska Javadoc khud ek example deta hai: annotated method `List<String>...` array ko ek `Object[]` variable mein alias karke usme `List<Integer>` rakh deta hai. Koi warning nahi aati, aur runtime pe `ClassCastException`. Annotation tabhi lagao jab method array sirf padhta ho.
:::

## Workarounds: `Class<T>`, `Supplier<T>` aur super type tokens

Runtime pe T chahiye toh caller se maango.

- **`Class<T>` (type token)**: `type.cast(obj)` (checked cast), `type.isInstance(obj)`, `type.getDeclaredConstructor().newInstance()`, `Array.newInstance(type, n)`. Har jagah dikhta hai: `new EnumMap<>(Status.class)`, Spring ka `context.getBean(UserService.class)`, `jdbcTemplate.queryForObject(sql, Integer.class)`.
- **`Supplier<T>` / constructor reference**: reflection se behtar, kyunki compile time pe check hota hai: `Collectors.toCollection(TreeSet::new)`, `map.computeIfAbsent(k, x -> new ArrayList<>())`.
- **`IntFunction<T[]>`** arrays ke liye: `list.toArray(String[]::new)` (Java 11 ka `Collection.toArray(IntFunction)`), `stream.toArray(String[]::new)`.

Dikkat: `Class<T>` sirf reifiable type pakad sakta hai. `List<User>.class` likh hi nahi sakte, aur `List.class` raw hai. Jackson ko JSON array `List<User>` mein badalna hai, toh use kaise bataoge ki elements `User` hain?

**Super type token** (Neal Gafter ka idea): ek abstract generic class ka **anonymous subclass** banao: `new TypeReference<List<User>>() {}`. Us anonymous class ki declaration `extends TypeReference<List<User>>` class file ke `Signature` attribute mein save hoti hai: declaration ka type bachta hai! Constructor `getClass().getGenericSuperclass()` se `ParameterizedType` padh ke `List<User>` nikaal leta hai. Jackson ka `TypeReference`, Spring ka `ParameterizedTypeReference` aur Guava ka `TypeToken` yahi karte hain.

```java nocheck
// Jackson
List<User> users = mapper.readValue(json, new TypeReference<List<User>>() {});

// Spring RestTemplate
ResponseEntity<List<User>> resp = restTemplate.exchange(
        url, HttpMethod.GET, null, new ParameterizedTypeReference<List<User>>() {});
```

`{}` bhool gaye toh compile nahi hoga, kyunki class abstract hai. Wahi `{}` poora trick hai: subclass na bane toh generic info kahin save nahi hota.

```java
import java.lang.reflect.*;
import java.util.*;
import java.util.function.*;

public class TypeTokenDemo {
    static abstract class TypeRef<T> {                    // a mini TypeReference
        final Type type;
        protected TypeRef() {
            ParameterizedType parent = (ParameterizedType) getClass().getGenericSuperclass();
            this.type = parent.getActualTypeArguments()[0];
        }
    }

    static <T> T create(Class<T> type) throws ReflectiveOperationException {
        return type.getDeclaredConstructor().newInstance();   // possible only because the caller passed Class<T>
    }

    static <T> List<T> fill(int n, Supplier<? extends T> factory) {
        List<T> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add(factory.get());
        return out;
    }

    @SuppressWarnings("unchecked")
    static <T> T[] newArray(Class<T> type, int n) {
        return (T[]) Array.newInstance(type, n);          // a real String[] at runtime, not an Object[]
    }

    public static void main(String[] args) throws Exception {
        StringBuilder sb = create(StringBuilder.class);
        System.out.println(sb.append("built via Class<T>"));            // built via Class<T>

        List<List<String>> buckets = fill(2, ArrayList::new);
        System.out.println(buckets);                                    // [[], []]

        String[] arr = newArray(String.class, 3);
        System.out.println(arr.getClass().getSimpleName() + " " + arr.length);   // String[] 3

        TypeRef<Map<String, List<Integer>>> ref = new TypeRef<Map<String, List<Integer>>>() {};
        System.out.println(ref.type);   // java.util.Map<java.lang.String, java.util.List<java.lang.Integer>>

        List<String> plain = new ArrayList<>();
        System.out.println(Arrays.toString(plain.getClass().getTypeParameters()));   // [E] : no String anywhere
    }
}
```

## Recursive generics: `Enum<E extends Enum<E>>` aur self types

Jab type parameter apne hi bound mein aaye, use **recursive** (ya F-bounded) generic kehte hain. Sabse mashhoor JDK 25 mein:

```java nocheck
public abstract class Enum<E extends Enum<E>> implements Constable, Comparable<E>, Serializable
```

Har `enum Day` compiler ke liye `Enum<Day>` extend karta hai. Fayda: `Enum` ka `compareTo(E o)` `final` hai aur sirf **usi enum type** ko leta hai. `Day.MON.compareTo(Month.JAN)` compile nahi hota (`incompatible types: Month cannot be converted to Day`). `EnumSet<E extends Enum<E>>`, `EnumMap<K extends Enum<K>, V>` aur `Enum.valueOf(Class<T>, String)` (jahan `T extends Enum<T>`) isi bound se guarantee karte hain ki tum asli enum hi doge.

Doosra use: **self-typed builders**. Inheritance wale builders mein parent ka setter `Builder` return kare toh chain mein child ke methods kho jaate hain: `.body("x").flash(true)` compile nahi hoga, kyunki `body` ne parent builder lautaya. Fix: builder ko uske apne type pe parameterize karo, aur `self()` se "this" ko sahi type mein lautao. *Effective Java* ka hierarchical builder aur Lombok ka `@SuperBuilder` yahi pattern use karte hain.

```java
import java.util.*;

public class SelfTypeDemo {
    static abstract class Notification {
        final String to;
        final String body;

        abstract static class Builder<B extends Builder<B>> {    // B = the concrete builder type
            private String to;
            private String body;
            B to(String to) { this.to = to; return self(); }
            B body(String body) { this.body = body; return self(); }
            protected abstract B self();
            abstract Notification build();
        }

        Notification(Builder<?> b) { this.to = b.to; this.body = b.body; }
    }

    static final class Sms extends Notification {
        final boolean flash;

        static final class Builder extends Notification.Builder<Builder> {
            private boolean flash;
            Builder flash(boolean flash) { this.flash = flash; return this; }
            @Override protected Builder self() { return this; }
            @Override Sms build() { return new Sms(this); }
        }

        private Sms(Builder b) { super(b); this.flash = b.flash; }

        @Override public String toString() { return "Sms[to=" + to + ", body=" + body + ", flash=" + flash + "]"; }
    }

    enum Day { MON, TUE, WED }

    public static void main(String[] args) {
        Sms sms = new Sms.Builder()
                .to("asha")
                .body("OTP 4821")                         // returns Sms.Builder, not the base builder
                .flash(true)                              // so the subclass method is still reachable
                .build();                                 // and build() returns Sms (covariant override)
        System.out.println(sms);                          // Sms[to=asha, body=OTP 4821, flash=true]

        System.out.println(Day.MON.compareTo(Day.WED));   // -2 : ordinal difference
        System.out.println(EnumSet.range(Day.TUE, Day.WED));   // [TUE, WED]
    }
}
```

## Generics ke saath records aur sealed interfaces

Records generic ho sakte hain: `record Pair<A, B>(A first, B second) {}`. Sealed interfaces bhi: `sealed interface Result<T> permits Ok, Err`. Ye "success ya error" type `Optional` se zyada batata hai, kyunki failure ka reason bhi saath aata hai.

**Record patterns** (Java 21) type arguments khud infer karte hain. `Result<Integer>` pe `case Ok(var v)` likho toh compiler use `Ok<Integer>` samajhta hai aur `v` ka type `Integer` hota hai. Sealed hone ki wajah se switch exhaustive hai, `default` nahi chahiye. Erasure yahan bhi dikhta hai: `Object o` pe `o instanceof Pair<String, Integer> p` compile nahi hota (`Object cannot be safely cast to Pair<String,Integer>`), par record pattern `o instanceof Pair(String k, Integer v)` chalta hai, kyunki wo har component ko runtime pe alag se check karta hai (`String` aur `Integer` reifiable hain).

```java
import java.util.*;
import java.util.function.*;

public class ResultDemo {
    sealed interface Result<T> permits Ok, Err {
        default <R> Result<R> map(Function<? super T, ? extends R> f) {
            return switch (this) {
                case Ok<T>(T value) -> new Ok<>(f.apply(value));
                case Err<T>(String message) -> new Err<>(message);
            };
        }
    }
    record Ok<T>(T value) implements Result<T> {}
    record Err<T>(String message) implements Result<T> {}

    record Pair<A, B>(A first, B second) {
        Pair {
            Objects.requireNonNull(first);
            Objects.requireNonNull(second);
        }
    }

    static Result<Integer> parse(String s) {
        try {
            return new Ok<>(Integer.parseInt(s));
        } catch (NumberFormatException e) {
            return new Err<>("not a number: " + s);
        }
    }

    static String describe(Result<Integer> r) {
        return switch (r) {                                    // exhaustive: Result is sealed
            case Ok(var v) when v < 0 -> "negative " + v;      // Ok<Integer> inferred, v is an Integer
            case Ok(var v) -> "ok " + v;
            case Err(var msg) -> "error: " + msg;
        };
    }

    public static void main(String[] args) {
        System.out.println(describe(parse("42")));             // ok 42
        System.out.println(describe(parse("-7")));             // negative -7
        System.out.println(describe(parse("4x2")));            // error: not a number: 4x2
        System.out.println(parse("21").map(n -> n * 2));       // Ok[value=42]

        Object o = new Pair<>("age", 30);
        if (o instanceof Pair(String k, Integer v)) {          // each component is checked at runtime
            System.out.println(k + "=" + (v + 1));             // age=31
        }
    }
}
```

Sealed types aur pattern matching ka basic [chapter 4](#/topic/java-04) mein hai, aur records/patterns ka poora picture [chapter 13](#/topic/java-13) mein.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `List<Object>` vs `List<?>`

Kaunsi lines compile nahi hongi?

```java nocheck
static void printAll(List<Object> items) { items.forEach(System.out::println); }
static void printAny(List<?> items) { items.forEach(System.out::println); }

List<String> names = List.of("asha", "ravi");
printAll(names);              // A
printAny(names);              // B
List<?> wild = names;
wild.add("dev");              // C
wild.add(null);               // D
Object first = wild.get(0);   // E
```

**Answer: A aur C.** A: `incompatible types: List<String> cannot be converted to List<Object>`, invariance. `List<Object>` ka matlab "kuch bhi daal sakte ho", aur `List<String>` ye promise nahi kar sakti. C: `incompatible types: String cannot be converted to CAP#1`: `List<?>` mein compiler ko type pata nahi, toh `null` (D) ke alawa kuch add nahi hota. B aur E theek hain: koi bhi list pass ho sakti hai, aur padhne pe `Object` milta hai. (D compile hota hai, par runtime pe `UnsupportedOperationException` dega, kyunki `List.of` wali list immutable hai. Compiler type dekhta hai, mutability nahi.)

### Trap 2: `? extends` "read-only" hai?

```java
import java.util.*;

public class GTrap2 {
    public static void main(String[] args) {
        List<Integer> ints = new ArrayList<>(List.of(1, 2, 3));
        List<? extends Number> nums = ints;
        // nums.add(4);                                  // (a) what if you uncomment this?
        nums.remove(Integer.valueOf(1));
        nums.removeIf(n -> n.intValue() == 3);
        nums.add(null);
        Number first = nums.get(0);
        System.out.println(first + " " + ints);
    }
}
```

**Answer: `2 [2, null]`, aur (a) compile nahi hota** (`incompatible types: int cannot be converted to CAP#1`). `? extends` sirf un methods ko rokta hai jo parameter mein `E` maangte hain (`add(E)`, `set(int, E)`). `remove(Object)`, `removeIf`, `clear` ko `E` nahi chahiye, toh wo chalte hain, aur `null` har reference type ka member hai. Isliye "read-only" galat naam hai; sahi soch: "isme naye elements daal nahi sakte". Sach mein read-only chahiye toh `List.copyOf` ya `Collections.unmodifiableList`.

### Trap 3: erasure pe overloading

Kaunsi methods ek class mein saath reh sakti hain?

```java nocheck
class Printer {
    void print(List<String> list) {}
    void print(Set<String> set) {}           // 1
    void print(List<Integer> list) {}        // 2
    String first(List<String> l) { return l.get(0); }
    Integer first(List<Integer> l) { return l.get(0); }   // 3
}
```

**Answer: sirf 1.** 2 pe `name clash: print(List<Integer>) and print(List<String>) have the same erasure`: erasure ke baad dono `print(List)` hain. 3 mein return type alag hai phir bhi `name clash: first(List<Integer>) and first(List<String>) have the same erasure`, kyunki Java mein overloads parameter types se pehchaane jaate hain. 1 theek hai: erasure `print(Set)` alag hai. Fix: alag naam (`printNames`, `printIds`) ya ek generic method.

### Trap 4: raw type ne list ganda kiya

```java
import java.util.*;

public class GTrap4 {
    @SuppressWarnings({"rawtypes", "unchecked"})
    public static void main(String[] args) {
        List<String> names = new ArrayList<>();
        List raw = names;
        raw.add(42);
        System.out.println(names.size());
        System.out.println(names);
        Object o = names.get(0);
        System.out.println(o);
        System.out.println(names.get(0));
    }
}
```

**Answer: `1`, `[42]`, `42`, phir aakhri line pe `ClassCastException`** (`class java.lang.Integer cannot be cast to class java.lang.String ...`). `raw.add(42)` pe koi check nahi, kyunki runtime pe list ko pata hi nahi ki wo "String ki" hai. `Object o = names.get(0)` pe bhi crash nahi: target `Object` hai, toh javac ne `checkcast` nahi daala (`javap -c` mein dekha). Aakhri line pe `names.get(0)` ka static type `String` hai, toh `println(String)` overload chuna gaya aur uske pehle `checkcast String` laga: wahi fail hua. Bug `raw.add` pe hai, crash teen lines baad. Legacy code se raw list aaye toh boundary pe hi check karo, jaise `Collections.checkedList(list, String.class)`.

### Trap 5: `(T[]) new Object[n]` jo bahar nikal gaya

```java
import java.util.*;

public class GTrap5 {
    static class Bag<T> {
        private final T[] items;
        private int size;

        @SuppressWarnings("unchecked")
        Bag(int capacity) { items = (T[]) new Object[capacity]; }   // really an Object[]
        void add(T item) { items[size++] = item; }
        T get(int i) { return items[i]; }
        T[] toArray() { return Arrays.copyOf(items, size); }
    }

    public static void main(String[] args) {
        Bag<String> bag = new Bag<>(4);
        bag.add("a");
        bag.add("b");
        System.out.println(bag.get(1));
        Object[] asObjects = bag.toArray();
        System.out.println(asObjects.length);
        String[] asStrings = bag.toArray();
        System.out.println(asStrings.length);
    }
}
```

**Answer: `b`, `2`, phir `ClassCastException`** (`class [Ljava.lang.Object; cannot be cast to class [Ljava.lang.String; ...`). Andar `Object[]` ko `T[]` bolna tab tak theek hai jab tak array class ke andar rahe; `get(i)` pe caller ke paas cast `String` pe hota hai, jo element ke liye sahi hai. `ArrayList` bhi yahi karta hai: `transient Object[] elementData` aur `get` pe `(E) elementData[index]`. Par `toArray()` ne asli `Object[]` bahar bhej diya: `Object[]` variable mein koi cast nahi, `String[]` variable mein `checkcast String[]` fail. Fix: `toArray(IntFunction<T[]>)` lo (jaise `Collection.toArray(String[]::new)`), ya constructor mein `Class<T>` lo aur `Array.newInstance` se asli `T[]` banao.

### Trap 6: ek class, ek static

```java
import java.util.*;

public class GTrap6 {
    static class Counter<T> {
        static int created = 0;
        Counter() { created++; }
    }

    public static void main(String[] args) {
        List<String> a = new ArrayList<>();
        List<Integer> b = new ArrayList<>();
        System.out.println(a.getClass() == b.getClass());
        System.out.println(a.equals(b));
        new Counter<String>();
        new Counter<Integer>();
        new Counter<Double>();
        System.out.println(Counter.created);
        System.out.println(a instanceof ArrayList<?>);
    }
}
```

**Answer: `true`, `true`, `3`, `true`.** Erasure ke baad `ArrayList<String>` aur `ArrayList<Integer>` ek hi class hain. `a.equals(b)` bhi `true`: `List.equals` sirf elements compare karta hai, aur dono khaali hain; type argument ka koi role nahi. `Counter` ki teen parameterizations ka static `created` ek hi variable hai, toh 3. `instanceof ArrayList<?>` legal hai kyunki `ArrayList<?>` reifiable hai. Per-type counter chahiye toh `Map<Class<?>, Integer>` rakho.

### Trap 7: "same T" ka matlab same type nahi

```java
public class GTrap7 {
    static <T> boolean sameType(T a, T b) {
        return a.getClass() == b.getClass();
    }

    static <T> T pick(boolean first, T a, T b) {
        return first ? a : b;
    }

    public static void main(String[] args) {
        System.out.println(sameType(1, "one"));
        var x = pick(false, 1, "one");
        System.out.println(x + " " + x.getClass().getSimpleName());
    }
}
```

**Answer: compile ho jaata hai, aur print hota hai `false`, phir `one String`.** Log sochte hain `<T>` dono arguments ko same type pe majboor karega. Nahi: compiler aisa `T` dhoondhta hai jo dono ka common supertype ho. `Integer` aur `String` dono `Object`, `Serializable`, `Comparable<...>` hain, toh T ek intersection type ban jaata hai, aur `var x` ka type bhi wahi. Sach mein same type chahiye toh `Class<T>` jaisa ek "anchor" parameter do (`<T> void put(Class<T> key, T value)`), ya T ko class level pe fix karo (`Box<String>`).

### Trap 8: invariance kahan lagti hai, kahan nahi

Kaunsi line compile nahi hogi?

```java nocheck
List<Number> nums = new ArrayList<>();
nums.add(1);                     // A
nums.add(2.5);                   // B
List<Integer> ints = List.of(3);
nums.addAll(ints);               // C
nums = ints;                     // D
Number[] arr = new Integer[1];   // E
```

**Answer: sirf D** (`incompatible types: List<Integer> cannot be converted to List<Number>`). Log invariance ko elements pe laga dete hain, par wo sirf **list ke type** pe lagti hai. `List<Number>` mein koi bhi `Number` (`Integer`, `Double`) daal sakte ho: A, B theek. C bhi theek, kyunki `addAll(Collection<? extends E>)` PECS wala producer hai. D mein ek `List<Integer>` ko `List<Number>` banane ki koshish hai: invariance. E compile hota hai kyunki arrays covariant hain, par `arr[0] = 2.5` runtime pe `ArrayStoreException` dega. D hata ke chalao toh `nums` `[1, 2.5, 3]` print karta hai.

::: card
@q Generics kya hain aur Java mein kyun aaye?
@a Generics types ko parameter bana dete hain (`List<String>`), taaki compiler compile time pe type check kar sake. Fayde: galat type daalna compile error ban jaata hai (runtime `ClassCastException` nahi), casts compiler khud daalta hai, aur code self-documenting hota hai. Java 5 (2004) mein aaye; usse pehle raw collections sab kuch `Object` rakhte the aur har read pe haath se cast lagta tha.
:::

::: card
@q Type erasure kya hai, aur Java ne ise kyun chuna?
@a javac type checking ke baad type parameters ko unke erasure (unbounded T → `Object`, bounded → pehla bound) se replace karta hai, zaroori jagah casts daalta hai, aur bridge methods banata hai. Runtime pe `ArrayList<String>` aur `ArrayList<Integer>` ek hi class hain. Wajah: migration compatibility. Purana non-generic code, purani compiled libraries aur JVM bina badle generic code ke saath chal sakein.
:::

::: card
@q Bridge method kya hota hai?
@a Compiler ka banaya synthetic method jo erasure ke baad overriding ko zinda rakhta hai. `class Version implements Comparable<Version>` mein tum `compareTo(Version)` likhte ho, par erased interface method `compareTo(Object)` hai. Compiler `compareTo(Object)` bridge banata hai jo `checkcast Version` karke asli method call karta hai. `javap -v` mein flags `ACC_BRIDGE, ACC_SYNTHETIC` dikhte hain, reflection mein `Method.isBridge()`.
:::

::: card
@q List<Integer> ek List<Number> kyun nahi hai, jabki Integer[] ek Number[] hai?
@a Generics invariant hain. Agar `List<Integer>` ko `List<Number>` bana sakte toh usme `Double` add ho jaata aur `List<Integer>` toot jaati; erasure ki wajah se runtime pe ye pakda bhi nahi jaata, toh compiler pehle hi rok deta hai. Arrays covariant hain par reified hain: JVM har store pe component type check karta hai aur galat type pe `ArrayStoreException` deta hai. Arrays ki safety runtime pe, generics ki compile time pe.
:::

::: card
@q `? extends T` aur `? super T` mein kya farak hai?
@a `List<? extends Number>`: Number ya kisi subtype ki list. Padhoge toh `Number` milta hai, par add nahi kar sakte (sirf `null`), kyunki asli type pata nahi. `List<? super Integer>`: Integer ya kisi supertype ki list. `Integer` add kar sakte ho, par padhne pe sirf `Object` milta hai. Pehla producer (data deta hai), doosra consumer (data leta hai).
:::

::: card
@q PECS kya hai? Ek JDK example do.
@a Producer Extends, Consumer Super (Effective Java). Jis parameter se tum T padhte ho wo `? extends T`, jisme T likhte ho wo `? super T`; dono kaam toh exact `T`. Example: `Collections.copy(List<? super T> dest, List<? extends T> src)`. Comparators hamesha consumers hain, isliye `List.sort(Comparator<? super E>)`, aur `Stream.map(Function<? super T, ? extends R>)`. Return types mein wildcard nahi dete.
:::

::: card
@q List<?>, List<Object> aur raw List mein kya farak hai?
@a `List<Object>` sirf `List<Object>` accept karta hai (`List<String>` nahi) par usme kuch bhi add kar sakte ho. `List<?>` koi bhi list accept karta hai, par `null` ke alawa add nahi, aur padhne pe `Object`; ye type-safe hai. Raw `List` koi bhi list leta hai aur kuch bhi add karne deta hai bina check ke: generic checking band, heap pollution ka raasta. Naye code mein raw types nahi.
:::

::: card
@q `<T extends Comparable<T>>` ki jagah `<T extends Comparable<? super T>>` kyun likhte hain?
@a Kyunki kai types apne parent ke saath comparable hote hain, khud ke saath nahi. `LocalDate` `Comparable<ChronoLocalDate>` hai, `Comparable<LocalDate>` nahi; `Apple extends Fruit` jahan `Fruit implements Comparable<Fruit>`. `Comparable<T>` wala bound inhe reject kar deta hai (javac: "inference variable T has incompatible equality constraints"). `? super T` kehta hai "T apne aap se ya kisi supertype se compare ho sake", aur Comparable consumer hai, toh PECS bhi yahi kehta hai.
:::

::: card
@q Multiple bounds (`T extends A & B`) ke rules kya hain?
@a T ko saare bounds ka subtype hona chahiye. Zyada se zyada ek class ho sakti hai aur wo sabse pehle aani chahiye, baaki interfaces (warna error "interface expected here"). Erasure pehle bound ka hota hai, isliye `Collections.max` `<T extends Object & Comparable<? super T>>` likhta hai: erased return type `Object` rahe aur purane binaries na tootein.
:::

::: card
@q `new T()` aur `new T[n]` kyun nahi likh sakte? Workaround kya hai?
@a Erasure ke baad runtime pe T pata hi nahi: `new T()` ke liye kaunsa constructor, aur array ko apna component type runtime pe chahiye. Errors: "unexpected type ... found: type parameter T" aur "generic array creation". Workarounds: caller se `Class<T>` lo (`getDeclaredConstructor().newInstance()`, `Array.newInstance(type, n)`), `Supplier<T>` lo (`ArrayList::new`), ya arrays ke liye `IntFunction<T[]>` (`toArray(String[]::new)`). Internal storage ke liye `(T[]) new Object[n]` chal jaata hai jab tak array bahar na jaaye.
:::

::: card
@q Reifiable type kya hota hai?
@a Jiska poora type info runtime pe available ho: primitives, non-generic classes, raw types, unbounded wildcards (`List<?>`) aur inke arrays. `List<String>`, `T`, `List<? extends Number>` non-reifiable hain. Array creation aur `instanceof` reifiable types ke saath hi chalte hain (`new List<?>[10]` OK, `new List<String>[10]` nahi), aur non-reifiable types pe cast unchecked warning deta hai.
:::

::: card
@q Heap pollution kya hai, aur @SafeVarargs kab lagate hain?
@a Jab parameterized type ka variable aise object ko point kare jo us type ka nahi, jaise raw type se `Integer` daali gayi `List<String>`. Exception wahan aata hai jahan compiler ka `checkcast` chalta hai, galti se door. Generic varargs (`T...`, `List<String>...`) se bhi hota hai kyunki andar array banta hai. `@SafeVarargs` author ka promise hai ki method array mein store nahi karta aur use leak nahi karta; sirf static, final, private methods aur constructors pe lagta hai. `List.of`, `Arrays.asList`, `Stream.of` isse annotated hain.
:::

::: card
@q Kya `print(List<String>)` aur `print(List<Integer>)` overload kar sakte hain?
@a Nahi. Erasure ke baad dono `print(List)` hain, toh javac "name clash: ... have the same erasure" deta hai. Return type alag kar dene se bhi nahi chalta. Alag erasure wale overloads (`List` vs `Set`) theek hain. Fix: alag method names, ya ek generic method.
:::

::: card
@q Runtime pe generic type information bilkul nahi bachti?
@a Objects ke liye nahi bachti: `new ArrayList<String>()` ko nahi pata wo String ki hai. Par declarations ki bachti hai: class file ka `Signature` attribute fields, method params/returns aur superclass/interfaces ke type arguments rakhta hai, aur reflection `getGenericType()`, `getGenericSuperclass()` se padhta hai. Super type tokens (Jackson `TypeReference`, Spring `ParameterizedTypeReference`) anonymous subclass bana ke isi ka fayda uthate hain.
:::

::: card
@q Jackson ka TypeReference kaise kaam karta hai?
@a `new TypeReference<List<User>>() {}` ek anonymous subclass banata hai jiski declaration `extends TypeReference<List<User>>` class file mein save hoti hai. TypeReference ka constructor `getClass().getGenericSuperclass()` se `ParameterizedType` nikaal ke `List<User>` padh leta hai. `List<User>.class` likh nahi sakte aur `List.class` raw hai, isliye ye trick chahiye. `{}` hi asli trick hai: subclass na bane toh type kahin save nahi hota.
:::

::: card
@q Wildcard capture kya hai, aur helper method kyun likhte hain?
@a Compiler har wildcard ko ek fresh anjaan type (`CAP#1`) se replace karta hai, aur har baar variable likhne pe naya capture banata hai. Isliye `list.set(i, list.get(j))` `List<?>` pe compile nahi hota: `CAP#2` ko `CAP#1` mein nahi daal sakte. Fix: private `<T> void helper(List<T> list, ...)` jahan compiler `T` ko capture se infer karta hai; public API `List<?>` saaf rehta hai.
:::

::: card
@q `Enum<E extends Enum<E>>` jaisa recursive bound kyun hai?
@a Taaki `Enum` ke methods subclass ka exact type jaanein. `compareTo(E o)` final hai aur sirf usi enum type ko leta hai: `Day.MON.compareTo(Month.JAN)` compile nahi hota. `EnumSet<E extends Enum<E>>`, `EnumMap<K extends Enum<K>, V>` aur `Enum.valueOf(Class<T>, String)` isi se guarantee karte hain ki type asli enum hai. Yahi pattern self-typed builders (`Builder<B extends Builder<B>>`, Lombok `@SuperBuilder`) mein chain ko subclass type mein rakhta hai.
:::

::: card
@q Type witness kya hai aur kab chahiye?
@a Generic method call pe type argument khud likhna: `Collections.<String>emptyList()`, `List.<Number>of(1, 2.5)`. Tab chahiye jab inference fail ho ya galat type chune. Classic case: `Comparator.comparing(s -> s.length()).reversed()` compile nahi hota, kyunki `.reversed()` ke receiver ka target type nahi aur implicit lambda se `T = Object` ban jaata hai. Fix: witness `Comparator.<String, Integer>comparing(...)`, typed lambda `(String s) -> ...`, ya method reference `String::length`.
:::

::: quiz
@q `List<? extends Number> nums = new ArrayList<Integer>();` ke baad inme se kaunsi line compile hoti hai?
@options
- `nums.add(1);`
- `nums.add(Integer.valueOf(1));`
- `nums.add(null);`
- `nums.add((Number) 1);`
@answer 3
@explain `? extends Number` ka asli type anjaan hai (`List<Double>` bhi ho sakti thi), isliye compiler koi `Number`/`Integer` add nahi karne deta. `null` har reference type ka member hai, toh sirf wahi add hota hai. Padhna (`Number n = nums.get(0)`) aur `remove`/`clear` chalte hain.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QErasure {
    public static void main(String[] args) {
        List<String> a = new ArrayList<>();
        List<Integer> b = new LinkedList<>();
        List<Integer> c = new ArrayList<>();
        System.out.println((a.getClass() == c.getClass()) + " " + a.equals(b));
    }
}
```
@options
- false false
- true false
- true true
- Compile error: incomparable types
@answer 3
@explain Erasure ke baad `ArrayList<String>` aur `ArrayList<Integer>` ek hi `ArrayList.class` hain, toh pehla `true`. `List.equals` sirf elements aur order compare karta hai, implementation class ya type argument nahi; dono khaali hain, toh `true`. `a` aur `c` dono `List` declared hain, toh dono `getClass()` ka static type `Class<? extends List>` hai aur `==` compile hota hai.
:::

::: quiz
@q PECS ke hisaab se `copy` ka sabse flexible sahi signature kaunsa hai?
@options
- `<T> void copy(List<T> dest, List<T> src)`
- `<T> void copy(List<? extends T> dest, List<? super T> src)`
- `<T> void copy(List<? super T> dest, List<? extends T> src)`
- `void copy(List<?> dest, List<?> src)`
@answer 3
@explain `src` se padhte hain (producer → `extends`), `dest` mein likhte hain (consumer → `super`). Yahi JDK ka `Collections.copy` hai. Option 2 ulta hai: `dest` mein likh nahi paoge. Option 4 mein `dest` mein kuch add hi nahi hoga (capture ki wajah se), aur option 1 `List<Integer>` → `List<Number>` copy nahi karne deta.
:::

::: quiz
@q Inme se kaunsa expression compile hota hai?
@options
- `new List<String>[10]`
- `new List<?>[10]`
- `new ArrayList<int>()`
- `new T[10]` (generic class ke andar)
@answer 2
@explain Array creation ko reifiable component type chahiye. `List<?>` reifiable hai, `List<String>` aur `T` nahi ("generic array creation"). `ArrayList<int>` isliye nahi kyunki type arguments reference types hone chahiye ("unexpected type ... required: reference, found: int").
:::

::: quiz
@q `class Version implements Comparable<Version> { public int compareTo(Version o) {...} }` compile karne pe class file mein kya extra milta hai?
@options
- Kuch nahi, `compareTo(Version)` hi rehta hai
- Ek synthetic bridge method `compareTo(Object)` jo cast karke `compareTo(Version)` call karta hai
- `compareTo(Version)` ka naam badal ke `compareTo(Object)` ho jaata hai
- Ek runtime check jo galat type pe `ArrayStoreException` deta hai
@answer 2
@explain Erasure ke baad `Comparable` ka method `compareTo(Object)` hai. Polymorphism bachane ke liye javac `public int compareTo(Object)` banata hai (flags `ACC_BRIDGE, ACC_SYNTHETIC`), jo `checkcast Version` karke tumhara method call karta hai. `javap -c` mein dono dikhte hain.
:::

::: quiz
@q `class Holder<T extends Number & Comparable<T>> { T value; }` mein `value` field ka erased type kya hai?
@options
- `Object`
- `Number`
- `Comparable`
- `Number & Comparable`
@answer 2
@explain Erasure pehle bound ka hota hai, aur multiple bounds mein class (yahan `Number`) pehle aani chahiye. Isiliye `Collections.max` mein `Object` ko pehla bound rakha gaya, taaki erased return type `Object` rahe.
:::

::: quiz
@q Ye kya print karega?
```java
public class QArray {
    public static void main(String[] args) {
        Object[] arr = new String[2];
        try {
            arr[0] = "ok";
            arr[1] = 42;
            System.out.println("stored");
        } catch (ArrayStoreException e) {
            System.out.println("ASE " + e.getMessage());
        }
    }
}
```
@options
- stored
- ASE java.lang.Integer
- Compile error: Integer cannot be stored in Object[]
- ClassCastException
@answer 2
@explain Arrays covariant hain, toh `String[]` ko `Object[]` variable mein rakhna aur `Integer` store karna compile hota hai. Par array reified hai: JVM jaanta hai ki asal mein ye `String[]` hai aur store pe `ArrayStoreException` deta hai, message mein galat element ki class (`java.lang.Integer`). Generics mein yahi galti compile time pe pakdi jaati hai.
:::

::: quiz
@q `@SafeVarargs` inme se kis declaration pe compile error deta hai?
@options
- `static <T> List<T> of(T... xs)`
- `private <T> void log(T... xs)`
- `public final <T> void log(T... xs)`
- `public <T> void log(T... xs)` (non-final instance method)
@answer 4
@explain `@SafeVarargs` sirf static, final ya private methods aur constructors pe allowed hai, kyunki overridable method ka subclass version unsafe ho sakta hai. javac 25: "Invalid SafeVarargs annotation. Instance method <T>log(T...) is neither final nor private."
:::

::: quiz
@q `var list = new ArrayList<>();` ke baad `list` ka type kya hai?
@options
- `ArrayList<String>`
- `ArrayList<Object>`
- Raw `ArrayList`
- Compile error: cannot infer type
@answer 2
@explain `var` ko type right side se chahiye, aur diamond ko left side se. Dono taraf koi info nahi, toh diamond `Object` infer karta hai: `ArrayList<Object>`, jisme kuch bhi add ho jaata hai. `var` ke saath type argument right side pe likho: `new ArrayList<String>()`.
:::
