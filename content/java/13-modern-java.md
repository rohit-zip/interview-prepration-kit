# Modern Java to 25 LTS

Bahut si teams abhi bhi Java 8 ki aadat se code likhti hain: har DTO pe 60 lines ke getters, `equals` aur `hashCode`, `instanceof` ke baad cast, aur `switch` mein bhoola hua `break`. Interview mein poochha jaata hai "Java 17 ya 21 ke kaunse features use kiye hain?", "record aur Lombok `@Value` mein kya farak hai?", "sealed class ka fayda kya hai?" ya "ye switch compile kyun nahi hua?". Is chapter mein Java 9 se 25 tak ke **language features** hain jo roz ke code aur interviews mein kaam aate hain: `var`, switch expressions, records, sealed types, pattern matching, aur Java 25 ke naye final features. Har feature ke saath ye bhi likha hai ki wo kis release mein final hua. Sealed types ka basic intro [chapter 4](#/topic/java-04) mein ho chuka hai aur compact source files [chapter 1](#/topic/java-01) mein. Virtual threads, scoped values aur structured concurrency agle chapter [java-14](#/topic/java-14) mein hain, yahan nahi.

## LTS cadence: 8, 11, 17, 21, 25

Java 10 (March 2018) se har **6 mahine** ek naya feature release aata hai, har March aur September. Inme se kuch releases **LTS (Long-Term Support)** hote hain:

```mermaid
flowchart LR
    J8["Java 8 LTS (Mar 2014)"] --> J11["Java 11 LTS (Sep 2018)"] --> J17["Java 17 LTS (Sep 2021)"] --> J21["Java 21 LTS (Sep 2023)"] --> J25["Java 25 LTS (Sep 2025)"]
```

Java 17 tak LTS har 3 saal pe aata tha. Uske baad gap **2 saal** ho gaya: 17 → 21 → 25. Isi rhythm se agla LTS Java 29 (September 2027) hona expected hai. Non-LTS releases (22, 23, 24) ko zyada tar vendors sirf agle release tak, yaani lagbhag 6 mahine, updates dete hain. LTS ko Oracle, Eclipse Temurin, Amazon Corretto, Azul jaise vendors saalon tak security patches dete hain.

**Companies LTS se LTS kyun jump karti hain?**

- **Security patches**: production mein aisa JDK chahiye jise saalon tak fixes milte rahein. Non-LTS pe har 6 mahine upgrade karna padega.
- **Ecosystem**: frameworks, build tools, APM agents aur base Docker images LTS ko target karte hain. Spring Boot 3 se minimum Java 17 hai, isliye bahut si companies 8/11 se seedha 17 pe aayin.
- **Upgrade ka kharcha**: har upgrade = dependency bumps, regression testing, aur hatayi gayi cheezein. Java 11 mein JAXB jaise Java EE modules JDK se nikal gaye. Java 17 mein JDK internals ka strong encapsulation aaya, jisne reflection hacks wali purani libraries tod deen. Ye dard 6 mahine mein ek baar kaun lega? Do-teen saal mein ek baar theek hai.
- Beech ke releases mein features **preview** mein aate hain. LTS tak pahunchte pahunchte wo final ho chuke hote hain, toh ek saath bundle mein mil jaate hain.

**Preview feature** poora specified hota hai par permanent nahi. Use karne ke liye `javac --release 25 --enable-preview` aur `java --enable-preview` chahiye, aur aisi class file sirf **usi exact JDK version** pe chalti hai. Preview feature agle release mein badal bhi sakta hai aur hat bhi sakta hai: String Templates Java 21 aur 22 mein preview the, phir Java 23 mein poori tarah hata diye gaye. Rule: production code mein preview nahi.

## Timeline: Java 9 se 25 tak kya aaya

Sirf wo cheezein jo interviews aur roz ke code mein matter karti hain. "Final" ka matlab: us release se bina `--enable-preview` ke chalta hai.

| Release | Language features | Useful APIs / tooling |
|---|---|---|
| 9 (2017) | Private interface methods, modules (JPMS) | `List.of`, `Set.of`, `Map.of`, JShell, `Objects.requireNonNullElse` |
| 10 (2018) | **`var`** (JEP 286) | `List.copyOf`, `Collectors.toUnmodifiableList` |
| **11 LTS** | `var` in lambda parameters (JEP 323) | `isBlank`, `strip`, `repeat`, `lines`; standard `HttpClient`; `java Hello.java` (single-file launch) |
| 12, 13 | (switch expressions, text blocks: preview) | `String.indent`, `String.transform`, `Collectors.teeing` (12) |
| 14 | **Switch expressions + `yield`** (JEP 361) | Helpful NullPointerExceptions (JEP 358) |
| 15 | **Text blocks** (JEP 378) | `String.formatted`, `Math.absExact` |
| 16 | **Records** (JEP 395), **`instanceof` patterns** (JEP 394) | `Stream.toList()`, `Stream.mapMulti` |
| **17 LTS** | **Sealed classes** (JEP 409) | JDK internals strongly encapsulated |
| 18 | | UTF-8 default charset (JEP 400), `jwebserver`, `Math.ceilDiv` |
| 19, 20 | (record patterns, switch patterns, virtual threads: preview) | |
| **21 LTS** | **Pattern matching for `switch`** (JEP 441), **record patterns** (JEP 440) | Sequenced collections (JEP 431), virtual threads ([java-14](#/topic/java-14)), `Math.clamp`, `StringBuilder.repeat` |
| 22 | **Unnamed variables and patterns `_`** (JEP 456) | Multi-file `java` launcher, Foreign Function & Memory API |
| 23 | (String Templates removed) | Markdown doc comments (`///`) |
| 24 | | Stream Gatherers; virtual threads no longer pinned by `synchronized` (JEP 491) |
| **25 LTS** | **Flexible constructor bodies** (JEP 513), **module import declarations** (JEP 511), **compact source files + instance `main`** (JEP 512) | Scoped values final ([java-14](#/topic/java-14)) |
| 25 (preview) | Primitive types in patterns (JEP 507, third preview) | Structured concurrency (preview) |

::: tip
Kaunsa feature kis release se hai, ye khud check karne ki trick: naye JDK ka `javac` purane release ke rules se bhi compile kar sakta hai. `javac --release 15 Money.java` (jisme record ho) pe JDK 25 bolta hai "records are not supported in -source 15 (use -source 16 or higher to enable records)". Is chapter ki "final in" releases isi tarah check ki gayi hain.
:::

## `var` (Java 10): local variable type inference

`var` compiler ko bolta hai: "type right side se khud nikaal lo". Ye **dynamic typing nahi** hai. Type compile time pe fix ho jaata hai, aur bytecode bilkul waisa hi banta hai jaisa explicit type likhne pe.

**Kahan chalta hai**: initializer wale local variables, classic `for` ka index, enhanced `for` ka variable, try-with-resources ka resource, aur Java 11 se lambda parameters.

**Kahan nahi**: fields, method parameters, return types, catch parameters (bina initializer wali jagahein), aur jahan right side se type nikal hi na sake. Ye errors maine JDK 25 pe khud chala ke liye hain:

```java nocheck
// each line compiled on its own, inside a method (the last one at class level)
var a;                      // cannot infer type for local variable a (cannot use 'var' on variable without initializer)
var b = null;               // cannot infer type ... (variable initializer is 'null')
var c = {1, 2};             // cannot infer type ... (array initializer needs an explicit target-type)
var f = () -> 42;           // cannot infer type ... (lambda expression needs an explicit target-type)
var m = String::length;     // cannot infer type ... (method reference needs an explicit target-type)
var x = 1, y = 2;           // 'var' is not allowed in a compound declaration
var[] arr = new int[3];     // 'var' is not allowed as an element type of an array
class Order { var id = 1; } // 'var' is not allowed here  (fields, parameters, return types: same)
```

Lambda aur method reference ka koi apna type nahi hota. Unhe target type chahiye (`Supplier<Integer>`, `Function<String, Integer>`...), aur `var` wahi target type cheen leta hai.

```java
import java.util.*;
import java.io.*;

public class VarDemo {
    public static void main(String[] args) throws IOException {
        var orders = new HashMap<String, List<Integer>>();         // type is obvious from the right side
        orders.computeIfAbsent("asha", k -> new ArrayList<>()).add(499);
        for (var entry : orders.entrySet()) {                      // enhanced for: OK
            System.out.println(entry.getKey() + " " + entry.getValue());   // asha [499]
        }
        for (var i = 0; i < 2; i++) System.out.print(i + " ");     // classic for: OK
        System.out.println();                                      // 0 1
        try (var reader = new BufferedReader(new StringReader("line1"))) {   // try-with-resources: OK
            System.out.println(reader.readLine());                 // line1
        }

        var list = new ArrayList<>();                              // diamond + var = ArrayList<Object>!
        list.add("a");
        list.add(42);                                              // compiles: anything goes into a List<Object>
        System.out.println(list);                                  // [a, 42]

        var total = 0;                                             // int, not double
        total += 2.5;                                              // compound assignment narrows silently
        System.out.println(total);                                 // 2

        var counter = new Object() { int hits; };                  // non-denotable anonymous type
        counter.hits++;                                            // works only because of var
        System.out.println(counter.hits);                          // 1

        int var = 7;                                               // legal: var is a reserved type name, not a keyword
        System.out.println(var);                                   // 7
    }
}
```

Pitfalls jo interview mein poochhe jaate hain:

- **`var` + diamond = `Object`**. `var list = new ArrayList<>()` mein compiler ke paas element type ka koi clue nahi, toh `ArrayList<Object>` banta hai. Type argument right side pe likho: `new ArrayList<String>()` (Trap 3).
- **Literal ka type**. `var total = 0` `int` hai. `total += 2.5` compile ho jaata hai kyunki compound assignment mein chhupa cast hota hai, aur result `2` aata hai. `javac -Xlint:all` yahan "implicit cast from double to int in compound assignment is possibly lossy" warning deta hai. `var price = 0.0` ya `long count = 0` likho.
- **Concrete type milta hai, interface nahi**. `var ids = new ArrayList<Long>()` ka type `ArrayList<Long>` hai, `List<Long>` nahi. Local variable ke liye ye theek hai.
- **Readability**. `var result = service.process(request);` padh ke type pata nahi chalta. Rule of thumb: `var` tab, jab type right side se dikh raha ho (`new`, factory method jaise `List.of`, cast). Method ka return type unclear ho toh explicit type likho.
- **Lambda parameters mein `var` (Java 11)** sirf annotations lagane ke liye kaam ka hai: `(@NonNull var a, @NonNull var b) -> a + b`. Mix nahi kar sakte: `(var p, q) -> ...` pe error "cannot mix 'var' and implicitly-typed parameters".
- `var` keyword nahi, **reserved type name** hai. Isliye `int var = 7` legal hai (purane code ke liye), par `class var {}` illegal hai: "as of release 10, 'var' is a restricted type name and cannot be used for type declarations".

## Text blocks (Java 15): ek minute ka recap

`"""` wale multi-line strings JSON, SQL aur test data ke liye hain. Compiler common indentation (incidental whitespace) hata deta hai, line endings `\n` kar deta hai, line ke end ka `\` newline jodne se rokta hai, aur `\s` ek pakka space hai. Text block ek normal `String` literal hai, toh intern bhi hota hai. Values daalne ke liye `"""...""".formatted(a, b)` (Java 15) ya `String.format` lo. String Templates ab Java mein nahi hain. Poore rules aur traps [chapter 2](#/topic/java-02) mein hain.

## Switch expressions (Java 14) aur `yield`

Purane `switch` statement ki do problems thi: **fall-through** (ek `break` bhoola aur agla case bhi chal gaya) aur value return karne ke liye bahar ek variable declare karna. Java 14 (JEP 361) ne do alag cheezein di:

1. **Arrow labels `case X ->`**: sirf ek case chalta hai, fall-through nahi. Ek label mein kai values: `case SAT, SUN ->`. Right side pe expression, block, ya `throw`.
2. **Switch expression**: poora `switch` ek value deta hai: `int hours = switch (day) { ... };`.

Switch **expression** ke rules:

- **Exhaustive** hona chahiye: har possible input ka case. `enum` pe saare constants cover kar do toh `default` nahi chahiye. `int` ya `String` pe `default` lagana hi padega.
- Block wale case se value nikalne ke liye **`yield`** hai, `return` nahi. `return` method se bahar jaata hai, aur expression ke beech se method chhod dena allowed nahi.
- Colon labels (`case 1:`) bhi expression mein chalte hain. Wahan fall-through wapas aa jaata hai, toh har path pe `yield` chahiye.
- Ek hi `switch` mein `->` aur `:` mix nahi kar sakte.

```java
public class SwitchExpr {
    enum Day { MON, TUE, WED, THU, FRI, SAT, SUN }

    static int workHours(Day d) {
        return switch (d) {                                     // enum: all constants covered, no default
            case SAT, SUN -> 0;                                 // several labels, no fall-through
            case FRI -> 6;
            case MON, TUE, WED, THU -> {
                int base = 8;
                yield d == Day.MON ? base + 1 : base;           // a block produces its value with yield
            }
        };
    }

    static String oldStyleButExpression(int code) {
        return switch (code) {                                  // colon labels also work in an expression
            case 200:
            case 201:
                yield "ok";                                     // still falls through, so yield is needed
            case 404:
                yield "not found";
            default:
                yield "error " + code;
        };
    }

    public static void main(String[] args) {
        int week = 0;
        for (Day d : Day.values()) week += workHours(d);
        System.out.println(week);                               // 39
        System.out.println(oldStyleButExpression(201) + ", " + oldStyleButExpression(500));   // ok, error 500

        int yield = 5;                                          // yield is not a reserved keyword, so this compiles
        System.out.println(yield);                              // 5
    }
}
```

Galat use pe ye errors aate hain (JDK 25):

```java nocheck
// each bad case compiled on its own
String s = switch (code) {
    case 200 -> { return "ok"; }         // error: attempt to return out of a switch expression
    case 201 -> { break; }               // error: attempt to break out of a switch expression
    case 202 -> { log("x"); }            // error: switch rule completes without providing a value
    case 204: yield "empty";             // error: different case kinds used in the switch
};                                       // and without default: the switch expression does not cover all possible input values
```

**Enum switch mein `default` kyun nahi lagana chahiye?** Agar saare constants cover hain aur `default` nahi hai, toh kal `Day` mein naya constant judte hi compiler har aisa switch pakad lega. `default` lagaya toh wo check chala jaata hai. Aur agar enum ko alag se recompile kiya aur switch wali class ko nahi (separate compilation), toh compiler ka daala hua chhupa default runtime pe **`MatchException`** phenkta hai (Java 21+). Maine ye khud chala ke dekha: enum mein `L` joda, sirf enum recompile kiya, aur purane switch ne `java.lang.MatchException` diya.

## Records (Java 16)

### Ek line mein kya milta hai

`record Money(long paise, String currency) {}` likhne pe compiler deta hai:

- har component ke liye ek `private final` field,
- **canonical constructor** (saare components, usi order mein),
- har component ka **accessor**: `paise()` aur `currency()`, `getPaise()` nahi,
- `equals`, `hashCode` aur `toString`, saare components ke basis pe.

Rules: record implicitly **`final`** hai aur `java.lang.Record` ko extend karta hai, toh kisi aur class ko extend nahi kar sakta (interfaces implement kar sakta hai). Extra **instance fields allowed nahi** ("field declaration must be static"): record ka state sirf uske components hain. Static fields, static methods, instance methods, nested types aur extra constructors allowed hain. Nested record implicitly `static` hota hai.

```java
import java.util.*;

public class RecordBasics {
    // One line = private final fields, canonical constructor, accessors, equals, hashCode, toString
    record Money(long paise, String currency) implements Comparable<Money> {
        static final Money ZERO_INR = new Money(0, "INR");       // static fields are allowed

        Money {                                                   // compact canonical constructor
            if (paise < 0) throw new IllegalArgumentException("negative amount: " + paise);
            currency = currency.toUpperCase();                    // normalise the PARAMETER, not this.currency
        }                                                         // fields are assigned here, automatically

        Money(long paise) { this(paise, "INR"); }                 // non-canonical: must delegate to this(...)

        Money plus(Money other) {                                 // instance methods are fine
            if (!currency.equals(other.currency)) throw new IllegalArgumentException("currency mismatch");
            return new Money(paise + other.paise, currency);      // "modify" = return a new record
        }

        @Override
        public int compareTo(Money o) { return Long.compare(paise, o.paise); }
    }

    public static void main(String[] args) {
        Money a = new Money(15_000, "inr");
        Money b = new Money(15_000);
        System.out.println(a);                                    // Money[paise=15000, currency=INR]
        System.out.println(a.paise() + " " + a.currency());       // 15000 INR : accessors are paise(), not getPaise()
        System.out.println(a.equals(b) + " " + (a.hashCode() == b.hashCode()));   // true true
        System.out.println(a.plus(b));                            // Money[paise=30000, currency=INR]
        System.out.println(Collections.max(List.of(a, Money.ZERO_INR)));          // Money[paise=15000, currency=INR]
        try {
            new Money(-1, "INR");
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());                   // negative amount: -1
        }
        System.out.println(a instanceof Record);                  // true: every record extends java.lang.Record
    }
}
```

### Constructors: compact, canonical aur custom

- **Compact constructor** (`Money { ... }`): parameter list nahi likhte. Andar parameters ko validate ya normalise karo, aur body ke end pe compiler khud `this.paise = paise; this.currency = currency;` kar deta hai. Isliye andar **parameter** ko reassign karo (`currency = currency.toUpperCase()`), field ko nahi. `this.paise = paise` likha toh error: "cannot assign a value to final variable paise". Validation ke liye yahi sabse saaf jagah hai.
- **Explicit canonical constructor** (`Money(long paise, String currency) { ... }`): har field khud assign karni padegi, warna "variable paise might not have been initialized". Iska access record se kamzor nahi ho sakta: `public record` ka compact constructor package-private likha toh "invalid canonical constructor ... (attempting to assign stronger access privileges; was public)".
- **Non-canonical constructor** (jaise `Money(long paise)`): ise kisi doosre constructor ko `this(...)` se call karna hi padega. Fields khud assign kiye toh error "constructor is not canonical, so it must invoke another constructor". Java 25 se `this(...)` se pehle normal statements (validation, logging) likh sakte ho (neeche flexible constructor bodies dekho).

Java serialization bhi record ko canonical constructor se hi banata hai, toh compact constructor ki validation deserialization pe bhi chalti hai. Normal classes mein ye guarantee nahi milti.

### Accessors aur generated methods

Accessor khud bhi likh sakte ho (jaise mask karne ke liye), par wo `public` hona chahiye, return type same, aur `throws` clause nahi ("invalid accessor method in record"). Ek baarik baat jo bahut kam log jaante hain: generated `toString`, `equals` aur `hashCode` **fields ko seedha padhte hain**, tumhara override kiya accessor call nahi karte (Trap 7). Ulta, **record patterns accessor call karte hain**, toh wahan tumhara override dikhega. `equals` ke exact rules (`double` components `Double.compare` se, array component pe identity check) [chapter 3](#/topic/java-03) mein hain.

### Immutability shallow hai: collections ke saath records

Fields `final` hain, par `final` sirf reference lock karta hai. Component ek `ArrayList` hai toh caller us list ko baad mein badal sakta hai. Record ka `hashCode` badal jaata hai, aur `HashSet`/`HashMap` mein wo record "gum" ho jaata hai:

```java
import java.util.*;

public class RecordCollections {
    record LeakyCart(String userId, List<String> items) {}             // stores the caller's list as-is

    record Cart(String userId, List<String> items) {
        Cart {
            Objects.requireNonNull(userId, "userId");
            items = List.copyOf(items);                                  // defensive + unmodifiable copy (rejects nulls)
        }
    }

    public static void main(String[] args) {
        List<String> raw = new ArrayList<>(List.of("pen"));
        LeakyCart leaky = new LeakyCart("u1", raw);
        Cart safe = new Cart("u1", raw);

        Set<LeakyCart> seen = new HashSet<>(Set.of(leaky));
        raw.add("ink");                                                 // the caller keeps mutating its list
        System.out.println(leaky.items() + " " + safe.items());         // [pen, ink] [pen]
        System.out.println(seen.contains(leaky));                       // false: hashCode changed after insertion

        try {
            safe.items().add("hack");
        } catch (UnsupportedOperationException e) {
            System.out.println("Cart.items() is unmodifiable");
        }
    }
}
```

Rule: collection component ho toh compact constructor mein `List.copyOf` / `Set.copyOf` / `Map.copyOf`. Ye copy bhi banata hai aur unmodifiable bhi, toh accessor bina nayi copy ke wahi list return kar sakta hai. Andar ke objects (jaise `List<User>` ke `User`) phir bhi mutable ho sakte hain: deep immutability ke liye unhe bhi records ya immutable types rakho. Array component se bacho ([chapter 3](#/topic/java-03)).

### Local records

Method ke andar bhi record declare kar sakte ho (Java 16). Stream pipelines mein beech ka "tuple" banane ke liye perfect, jahan pehle log `Map.Entry` ya `Object[]` se kaam chalate the:

```java
import java.util.*;
import java.util.stream.*;

public class LocalRecords {
    record Order(String city, long amountPaise) {}

    public static void main(String[] args) {
        List<Order> orders = List.of(new Order("Pune", 500), new Order("Delhi", 900),
                                     new Order("Pune", 700), new Order("Goa", 100));

        record CityTotal(String city, long total) {}                     // local record: a named tuple for this method only

        List<CityTotal> top = orders.stream()
                .collect(Collectors.groupingBy(Order::city, Collectors.summingLong(Order::amountPaise)))
                .entrySet().stream()
                .map(e -> new CityTotal(e.getKey(), e.getValue()))
                .sorted(Comparator.comparingLong(CityTotal::total).reversed())
                .limit(2)
                .toList();
        System.out.println(top);   // [CityTotal[city=Pune, total=1200], CityTotal[city=Delhi, total=900]]
    }
}
```

Local record implicitly **static** hai: wo method ke local variables capture nahi kar sakta. Record ke method mein bahar ka local `factor` use kiya toh error "non-static variable factor cannot be referenced from a static context". Lambda aur anonymous class capture kar sakte hain, local record nahi.

### Records vs Lombok `@Value`

| | `record` | Lombok `@Value` |
|---|---|---|
| Kya hai | Language feature (JLS) | Annotation processor, build time pe code generate karta hai |
| Accessor naam | `name()`, `active()` | `getName()`, `isActive()` (JavaBeans style) |
| Class `final`, fields `private final` | ✓ | ✓ |
| `equals` / `hashCode` / `toString` | ✓ | ✓ |
| Extra instance fields | ✗ | ✓ |
| Kisi class ko extend karna | ✗ (`Record` extend karta hai) | ✓ |
| Builder, `withX` methods | ✗ (khud likho) | `@Builder`, `@With` |
| Record patterns (`case Money(var p, var c)`) | ✓ | ✗ |
| IDE/build plugin chahiye | ✗ | ✓ |

Naye code mein immutable DTOs aur value objects ke liye **record** pehli choice hai. Lombok tab, jab JavaBeans naming chahiye (purane frameworks), builder chahiye, ya inheritance. Record ke andar nested builder ka pattern [lld-06](#/topic/lld-06) mein hai.

### JPA entity record kyun nahi ho sakta, par DTO kyun ho sakta hai

Jakarta Persistence spec entity se ye maangta hai: public/protected **no-arg constructor**, class **`final` nahi**, aur persistent fields `final` nahi. Record teeno tod deta hai. Iske peeche asli wajahein:

- **Lazy loading proxies**: Hibernate entity ki **subclass** bana ke proxy banata hai. Record `final` hai, subclass ban hi nahi sakti.
- **Dirty checking**: entity load hoti hai, tum setter se state badalte ho, aur flush pe Hibernate changes detect karke `UPDATE` likhta hai. Record ka state badal hi nahi sakta.
- **Hydration**: Hibernate pehle khaali object banata hai, phir fields bharta hai. Record ka koi no-arg constructor nahi, aur `Field.set` ka Javadoc saaf kehta hai ki record class ke final fields reflection se bhi set nahi ho sakte.
- **Identity**: entity ki equality id se honi chahiye, saare fields se nahi. Record ka `equals` saare components compare karta hai.

Records ki sahi jagah Spring app mein **DTOs aur value objects** hain:

```java nocheck
// Request/response DTOs: Jackson binds JSON straight into the canonical constructor
public record CreateOrderRequest(@NotBlank String userId, @NotEmpty List<@Valid OrderItem> items) {}

// Spring Data JPA: a record as a DTO projection (JPQL constructor expression)
public record OrderSummary(Long id, String status, BigDecimal total) {}

public interface OrderRepository extends JpaRepository<Order, Long> {
    @Query("select new com.shop.order.OrderSummary(o.id, o.status, o.total) from Order o where o.userId = :userId")
    List<OrderSummary> findSummaries(@Param("userId") String userId);
}

// Type-safe config: Spring Boot 3+ binds through the constructor, no setters needed
@ConfigurationProperties(prefix = "payment.gateway")
public record GatewayProperties(String baseUrl, Duration timeout, int maxRetries) {}

// The entity itself stays a normal, mutable class
@Entity
public class Order {
    @Id @GeneratedValue private Long id;
    private String status;
    protected Order() {}                     // required by JPA
    // getters, setters, equals/hashCode based on id
}
```

Modern Hibernate (6.x) records ko `@Embeddable` value object (jaise `Money`, `Address`) ke roop mein bhi support karta hai, kyunki embeddable ki apni identity nahi hoti. Aur records cache keys, Kafka event payloads aur method se do values lautane ke liye bhi badhiya hain.

::: tip
Record kab **nahi**: jab object ka state time ke saath badalta hai (entity, builder ke andar ka state), jab inheritance chahiye, ya jab internal representation chhupana ho. Record ka state hi uska public API hai: har component ka public accessor hai, aur record pattern se koi bhi use todke andar dekh sakta hai.
:::

## Sealed classes aur interfaces (Java 17)

Basic rules [chapter 4](#/topic/java-04) mein ho chuke hain, short recap: `sealed` type `permits` mein batata hai ki sirf kaun extend/implement kar sakta hai. Har permitted subclass `final`, `sealed` ya `non-sealed` honi chahiye (records aur enums ke liye ye implicit hai). Sab ek hi file mein hon toh `permits` chhod sakte ho. List se bahar ki class ne implement kiya toh error: "class is not allowed to extend sealed class: Shape (as it is not listed in its 'permits' clause)".

Yahan focus **modelling** pe hai. Sealed type tab lo jab domain mein "ye inme se **ek hi** cheez ho sakti hai, aur list fixed hai":

- **Payment result**: `Success`, `Declined`, `Pending`. Gateway inke alawa kuch nahi lautata.
- **Shapes**: `Circle`, `Polygon` (aage `Triangle`, `Quad`).
- **Order events**: `Placed`, `Paid`, `Shipped`, `Cancelled`.
- **API result / Either**: `Ok<T>`, `Err`.

```mermaid
classDiagram
    class PaymentResult {
        <<sealed>>
    }
    class Success {
        <<record>>
        String txnId
        long amountPaise
    }
    class Declined {
        <<record>>
        String code
        boolean retryable
    }
    class Pending {
        <<record>>
        String txnId
        int pollAfterSeconds
    }
    PaymentResult <|.. Success
    PaymentResult <|.. Declined
    PaymentResult <|.. Pending
```

```java
import java.util.*;

public class PaymentResults {
    // A closed set of outcomes: the gateway can only ever return one of these
    sealed interface PaymentResult permits Success, Declined, Pending {}
    record Success(String txnId, long amountPaise) implements PaymentResult {}
    record Declined(String code, boolean retryable) implements PaymentResult {}
    record Pending(String txnId, int pollAfterSeconds) implements PaymentResult {}

    // Shapes: a sealed abstract class with a sealed and a non-sealed branch
    sealed static abstract class Shape permits Circle, Polygon {}
    static final class Circle extends Shape {}
    sealed static abstract class Polygon extends Shape permits Triangle, Quad {}
    static final class Triangle extends Polygon {}
    static non-sealed class Quad extends Polygon {}                  // open again: anyone may extend Quad
    static class Kite extends Quad {}

    // An enum can implement a sealed interface too (enums are implicitly final or sealed)
    sealed interface Channel permits Email, Push {}
    enum Email implements Channel { TRANSACTIONAL, MARKETING }
    record Push(String deviceId) implements Channel {}

    static String nextStep(PaymentResult r) {
        return switch (r) {                                          // exhaustive: no default needed
            case Success s -> "ship order, txn " + s.txnId();
            case Declined d when d.retryable() -> "ask user to retry (" + d.code() + ")";
            case Declined d -> "show failure (" + d.code() + ")";
            case Pending p -> "poll again in " + p.pollAfterSeconds() + "s";
        };
    }

    public static void main(String[] args) {
        List<PaymentResult> results = List.of(new Success("T1", 49_900), new Declined("INSUFFICIENT_FUNDS", true),
                                              new Declined("CARD_BLOCKED", false), new Pending("T2", 30));
        results.forEach(r -> System.out.println(nextStep(r)));
        // ship order, txn T1
        // ask user to retry (INSUFFICIENT_FUNDS)
        // show failure (CARD_BLOCKED)
        // poll again in 30s

        System.out.println(PaymentResult.class.isSealed());                         // true
        System.out.println(Arrays.stream(PaymentResult.class.getPermittedSubclasses())
                .map(Class::getSimpleName).toList());                               // [Success, Declined, Pending]
        System.out.println(Quad.class.isSealed() + " " + new Kite().getClass().getSuperclass().getSimpleName()); // false Quad
        System.out.println(Arrays.toString(Channel.class.getPermittedSubclasses()).contains("Email"));    // true
    }
}
```

**Sealed vs enum**: enum ek fixed set of **instances** hai (har constant ek singleton, sabka shape same). Sealed ek fixed set of **types** hai: har type ka apna data hai (`Success` ke paas `txnId`, `Declined` ke paas `code`), aur har type ke kitne bhi objects ban sakte hain. Sealed + records ko "algebraic data type" kehte hain: records product type hain (ye **aur** ye field), sealed sum type hai (ye **ya** ye type).

::: warn
Sealed hierarchy ke exhaustive switch mein `default` lagana compile toh ho jaata hai, par phir naya subtype jodne pe compiler kuch nahi bolega aur naya case chupchaap `default` mein chala jaayega. Sealed switch mein `default` mat likho. Compiler ka error hi tumhara checklist hai.
:::

## Pattern matching

### `instanceof` patterns (Java 16)

`if (o instanceof String s)` ek saath type check, cast aur naya variable deta hai, aur `null` pe `false` deta hai. Variable ka scope **flow-sensitive** hai: wahin tak jahan compiler ko pakka pata hai ki match hua. `o instanceof String s && s.isEmpty()` chalta hai, par `o instanceof String s || s.isEmpty()` pe "cannot find symbol" aata hai, kyunki `||` ke right side pe pahunche matlab match **nahi** hua. Negation ke saath early return bhi chalta hai: `if (!(o instanceof String s)) return;` ke baad `s` scope mein hai. `equals` ka modern idiom: `return o instanceof Point p && x == p.x && y == p.y;` ([chapter 3](#/topic/java-03)). Java 21 se `"x" instanceof String s` jaisa "hamesha true" pattern bhi allowed hai. Java 16 mein ye error tha.

### Pattern matching for `switch` (Java 21)

Java 21 (JEP 441) se `switch` kisi bhi reference type pe chal sakta hai, aur `case` mein **type patterns** aate hain:

- `case Integer i ->`: type check + binding.
- **Guard**: `case Integer i when i < 0 ->`. Pattern match ho **aur** condition true ho.
- **`case null`**: pehle switch `null` pe hamesha NPE deta tha. Ab `case null ->` ya `case null, default ->` likh sakte ho. `case null` nahi likha toh pattern switch bhi `null` pe **NPE** deta hai, chahe `default` ho (Trap 6).
- **Exhaustiveness**: pattern wala switch, chahe **statement ho ya expression**, exhaustive hona chahiye. `Object` jaisi open type pe `default` chahiye. Sealed type ya enum pe saare cases kaafi hain. Purane style ke statement (int/String/enum pe constants) pe ye rule nahi lagta.
- **Dominance**: upar wala case neeche wale ko poora dhak le toh neeche wala kabhi chal hi nahi sakta, aur compiler error deta hai: "this case label is dominated by a preceding case label". Isliye specific pehle, general baad mein: `String` pehle, `CharSequence` baad mein. Guarded `Integer i when ...` pehle, plain `Integer i` baad mein. `default` sabse aakhir mein.

```java
import java.util.*;

public class PatternSwitch {
    // Before Java 16: check, cast, new variable, three steps
    static String oldWay(Object o) {
        if (o instanceof String) {
            String s = (String) o;
            return "text:" + s.length();
        }
        return "other";
    }

    // Java 21: one switch, type patterns + guards + case null
    static String describe(Object o) {
        return switch (o) {
            case null -> "null input";                           // without this, null throws NPE
            case Integer i when i < 0 -> "negative int " + i;    // guard: pattern + extra condition
            case Integer i -> "int " + i;                         // unguarded Integer AFTER the guarded one
            case String s when s.isBlank() -> "blank text";
            case String s -> "text:" + s.length();
            case int[] arr -> "int array of " + arr.length;      // array types work too
            case List<?> list when list.isEmpty() -> "empty list";
            case List<?> list -> "list, first = " + list.getFirst();
            default -> "something else: " + o.getClass().getSimpleName();   // Object is not sealed: default required
        };
    }

    // instanceof patterns: scope follows the flow of the code
    static int textLength(Object o) {
        if (!(o instanceof String s)) {
            return -1;                                           // s is NOT in scope here
        }
        return s.length();                                       // s IS in scope here: we only reach this if it matched
    }

    public static void main(String[] args) {
        Object[] inputs = {null, -5, 7, " ", "hello", new int[3], List.of(), List.of("a", "b"), 2.5};
        for (Object in : inputs) System.out.println(describe(in));
        // null input, negative int -5, int 7, blank text, text:5, int array of 3,
        // empty list, list, first = a, something else: Double   (one per line)
        System.out.println(oldWay("abc") + " " + textLength("abcd") + " " + textLength(42));   // text:3 4 -1
    }
}
```

Compile errors jo interviewer dikhata hai (JDK 25 ke asli messages):

```java nocheck
static String a(Object o) {
    return switch (o) {
        case CharSequence cs -> "text";
        case String s -> "string";          // error: this case label is dominated by a preceding case label
        default -> "other";
    };
}

static String b(Object o) {
    return switch (o) {
        default -> "other";
        case String s -> "string";          // error: this case label is dominated by a preceding case label
    };
}

static void c(Object o) {
    switch (o) {                            // error: the switch statement does not cover all possible input values
        case String s -> System.out.println(s);
        case Integer i -> System.out.println(i);
    }
}
```

### Record patterns (Java 21)

Record pattern (JEP 440) type check ke saath record ko **todke** uske components nikaal leta hai: `if (o instanceof Point(int x, int y))`. Asli taakat **nesting** hai: pattern ke andar pattern, kitni bhi gehraai tak. Component ka type `var` se infer karwa sakte ho, aur generic records ke type arguments bhi infer hote hain.

```java
public class RecordPatterns {
    record Point(int x, int y) {}
    enum Color { RED, GREEN }
    record ColoredPoint(Point p, Color c) {}
    record Line(ColoredPoint start, ColoredPoint end) {}
    record Pair<A, B>(A first, B second) {}

    static String classify(Object o) {
        return switch (o) {
            // nested deconstruction: Line -> ColoredPoint -> Point, in one pattern
            case Line(ColoredPoint(Point(var x1, var y1), var c1), ColoredPoint(Point(var x2, var y2), _))
                    when x1 == x2 -> "vertical " + c1 + " line at x=" + x1 + " (" + Math.abs(y2 - y1) + " long)";
            case Line(ColoredPoint s, ColoredPoint e) -> "line from " + s.p() + " to " + e.p();
            case Pair(String k, Integer v) -> "pair " + k + "=" + (v + 1);    // generic types are inferred
            case Pair<?, ?> p -> "some other pair " + p;
            default -> "unknown";
        };
    }

    public static void main(String[] args) {
        var a = new ColoredPoint(new Point(2, 1), Color.RED);
        var b = new ColoredPoint(new Point(2, 9), Color.GREEN);
        var c = new ColoredPoint(new Point(5, 5), Color.GREEN);
        System.out.println(classify(new Line(a, b)));   // vertical RED line at x=2 (8 long)
        System.out.println(classify(new Line(a, c)));   // line from Point[x=2, y=1] to Point[x=5, y=5]
        System.out.println(classify(new Pair<>("qty", 41)));      // pair qty=42
        System.out.println(classify(new Pair<>(1, 2)));           // some other pair Pair[first=1, second=2]
    }
}
```

`null` ke rules, jo traps mein aate hain:

- Record pattern khud **`null` ko kabhi match nahi karta**. `null instanceof Box(var v)` `false` hai.
- Component `null` ho toh nested pattern pe depend karta hai. `Box(String s)` `new Box(null)` ko match **nahi** karta (null `String` nahi hai). Par `Box(Object o)` aur `Box(var v)` match karte hain, kyunki ye component type ke liye "unconditional" hain aur null ko bhi le lete hain.
- Matching ke waqt record ke **accessor methods call hote hain**. Accessor exception phenke toh wo `MatchException` mein lipat ke aata hai. Isi wajah se `R(A a)` aur `R(B b)` (sealed `I` ke dono subtypes) exhaustive maane jaate hain, phir bhi `new R(null)` pe `MatchException` aata hai. Maine ye chala ke check kiya hai.

### Unnamed variables aur patterns `_` (Java 22)

Jo variable ya component chahiye hi nahi, uska naam `_` rakho (JEP 456, Java 22 mein final). Code ka intent saaf hota hai aur "unused variable" warnings bhi nahi aate. Allowed jagahein: pattern components (`Placed(_, long amount)`), poora type pattern (`case Shipped _`), `catch (NumberFormatException _)`, lambda parameters (`(_, qty) -> ...`), enhanced-for (`for (var _ : list)`), aur aise local variables jinka sirf side effect chahiye. Ek `case` mein kai patterns comma se likh sakte ho (`case Shipped _, Cancelled _ ->`), par tabhi jab koi binding na ho. `case Placed(String id, _), Paid(String id, _)` pe error "illegal attempt to redefine an existing match binding" aata hai. (`_` Java 9 se identifier ke roop mein band hai, isliye ye naya role use mil saka.)

```java
import java.util.*;

public class Unnamed {
    sealed interface Event permits Placed, Paid, Shipped, Cancelled {}
    record Placed(String orderId, long amountPaise) implements Event {}
    record Paid(String orderId, String txnId) implements Event {}
    record Shipped(String orderId, String awb) implements Event {}
    record Cancelled(String orderId, String reason) implements Event {}

    static boolean isTerminal(Event e) {
        return switch (e) {
            case Shipped _, Cancelled _ -> true;                 // several patterns in one label: no bindings allowed
            case Placed _, Paid _ -> false;
        };
    }

    static long revenue(List<Event> events) {
        long sum = 0;
        for (Event e : events) {
            if (e instanceof Placed(_, long amount)) sum += amount;   // ignore the component you do not need
        }
        return sum;
    }

    public static void main(String[] args) {
        List<Event> log = List.of(new Placed("o1", 49_900), new Paid("o1", "T9"),
                                  new Placed("o2", 1_000), new Cancelled("o2", "user"));
        System.out.println(log.stream().filter(Unnamed::isTerminal).count());   // 1
        System.out.println(revenue(log));                                        // 50900

        int parsed = 0;
        for (String s : List.of("12", "x", "30")) {
            try {
                parsed += Integer.parseInt(s);
            } catch (NumberFormatException _) {                  // the exception object is not used
                System.out.println("skipping " + s);             // skipping x
            }
        }
        System.out.println(parsed);                              // 42

        Map<String, Integer> stock = new TreeMap<>(Map.of("pen", 0, "ink", 5));
        stock.forEach((_, qty) -> System.out.print(qty + " "));  // unused lambda parameter
        System.out.println();                                    // 5 0

        int rows = 0;
        for (var _ : log) rows++;                                // loop variable not needed
        System.out.println(rows);                                // 4
    }
}
```

### Primitive patterns: Java 25 mein abhi PREVIEW

Primitive types ke patterns (`case byte b`, `d instanceof int i`) Java 25 mein **third preview** (JEP 507) mein hain, final nahi. Bina flag ke compiler bolta hai "primitive patterns are a preview feature and are disabled by default". Idea: pattern tabhi match kare jab value bina information khoye us type mein fit ho jaaye. Sirf jaankari ke liye, production mein mat use karo:

```java
// PREVIEW in Java 25 (third preview). Run with: java --enable-preview PrimitivePatterns.java
public class PrimitivePatterns {
    static String fits(int value) {
        return switch (value) {
            case byte b -> "fits in a byte: " + b;               // matches only if no information is lost
            case short s -> "fits in a short: " + s;
            case int i -> "needs an int: " + i;                  // unconditional for an int selector
        };
    }

    public static void main(String[] args) {
        System.out.println(fits(100));                           // fits in a byte: 100
        System.out.println(fits(1_000));                         // fits in a short: 1000
        System.out.println(fits(100_000));                       // needs an int: 100000

        double d = 42.0;
        if (d instanceof int whole) System.out.println("whole number " + whole);   // whole number 42
    }
}
```

## Sealed + records + switch: Visitor ka modern replacement

[lld-11](#/topic/lld-11) mein classic **Visitor** dekha: har element class mein `accept(visitor)`, har visitor mein har type ka `visit` overload, aur double dispatch ki ceremony. Uska maksad tha: "data classes ko chhuye bina naye operations jodna". Modern Java mein yahi kaam **sealed interface (kaunse types) + records (data) + exhaustive pattern switch (operation)** se hota hai. Har operation ek normal function hai jisme ek `switch` hai, aur compiler guarantee karta hai ki har type handle hua.

Realistic example: ek chhota **expression evaluator** (rule engines, pricing formulas aur query builders mein yahi shape hoti hai). Teen operations: evaluate, pretty-print aur simplify. Simplify mein nested record patterns tree ki **shape** match karte hain (jaise "0 se multiply"), jo Visitor mein bahut verbose ho jaata.

```mermaid
classDiagram
    class Expr {
        <<sealed>>
    }
    class Num {
        <<record>>
        int value
    }
    class Var {
        <<record>>
        String name
    }
    class Add {
        <<record>>
        Expr left
        Expr right
    }
    class Mul {
        <<record>>
        Expr left
        Expr right
    }
    class Neg {
        <<record>>
        Expr operand
    }
    Expr <|.. Num
    Expr <|.. Var
    Expr <|.. Add
    Expr <|.. Mul
    Expr <|.. Neg
```

```java
import java.util.*;

public class ExprEval {
    // The data: a closed set of node types (sealed + records = an algebraic data type)
    sealed interface Expr permits Num, Var, Add, Mul, Neg {}
    record Num(int value) implements Expr {}
    record Var(String name) implements Expr {}
    record Add(Expr left, Expr right) implements Expr {}
    record Mul(Expr left, Expr right) implements Expr {}
    record Neg(Expr operand) implements Expr {}

    // Operation 1: evaluate. Each operation is one function with one exhaustive switch.
    static int eval(Expr e, Map<String, Integer> env) {
        return switch (e) {
            case Num(int v) -> v;
            case Var(String name) -> {
                Integer v = env.get(name);
                if (v == null) throw new IllegalArgumentException("unbound variable " + name);
                yield v;
            }
            case Add(Expr l, Expr r) -> eval(l, env) + eval(r, env);
            case Mul(Expr l, Expr r) -> eval(l, env) * eval(r, env);
            case Neg(Expr x) -> -eval(x, env);
        };
    }

    // Operation 2: pretty-print
    static String show(Expr e) {
        return switch (e) {
            case Num(int v) -> String.valueOf(v);
            case Var(String name) -> name;
            case Add(var l, var r) -> "(" + show(l) + " + " + show(r) + ")";
            case Mul(var l, var r) -> "(" + show(l) + " * " + show(r) + ")";
            case Neg(var x) -> "-" + show(x);
        };
    }

    // Operation 3: simplify. Nested record patterns match on the SHAPE of the tree.
    static Expr simplify(Expr e) {
        Expr s = switch (e) {                                  // simplify children first (bottom-up)
            case Add(var l, var r) -> new Add(simplify(l), simplify(r));
            case Mul(var l, var r) -> new Mul(simplify(l), simplify(r));
            case Neg(var x) -> new Neg(simplify(x));
            case Num _, Var _ -> e;                            // leaves: nothing to do (Java 22+)
        };
        return switch (s) {                                    // then local rewrite rules
            case Add(Num(int a), Num(int b)) -> new Num(a + b);
            case Mul(Num(int a), Num(int b)) -> new Num(a * b);
            case Add(var x, Num(int z)) when z == 0 -> x;
            case Mul(Num(int z), _) when z == 0 -> new Num(0);
            case Mul(Num(int one), var x) when one == 1 -> x;
            case Neg(Neg(var x)) -> x;
            default -> s;                                      // optional rules, so default is fine here
        };
    }

    public static void main(String[] args) {
        // (x * (2 + 3)) + (0 * y)
        Expr e = new Add(new Mul(new Var("x"), new Add(new Num(2), new Num(3))),
                         new Mul(new Num(0), new Var("y")));
        System.out.println(show(e));                           // ((x * (2 + 3)) + (0 * y))
        System.out.println(eval(e, Map.of("x", 4, "y", 9)));   // 20
        Expr simple = simplify(e);
        System.out.println(show(simple));                      // (x * 5)
        System.out.println(simple);                            // Mul[left=Var[name=x], right=Num[value=5]]
        System.out.println(show(simplify(new Neg(new Neg(new Mul(new Num(1), new Var("z")))))));   // z
    }
}
```

`simplify` ke doosre switch mein `default` jaan-boojh ke hai: wo rewrite rules **optional** hain ("koi rule laga toh lagao, warna wahi lautao"), har type ka alag operation nahi. `eval` aur `show` mein `default` nahi hai, toh kal `record Div(...)` jodoge toh compiler dono methods pe error dega.

Visitor se tulna:

| | Classic Visitor | Sealed + records + switch |
|---|---|---|
| Naya operation | Nayi visitor class | Naya function (ek switch) |
| Naya type | Har visitor mein naya `visit` (compiler pakadta hai) | Har switch mein naya case (compiler pakadta hai) |
| Boilerplate | `accept` har class mein, visitor interface, double dispatch | Kuch nahi |
| Shape pe matching ("Mul jiska left 0 hai") | Visitor ke andar `instanceof` aur casts | Nested record patterns + `when` |
| Kab lein | Hierarchy sealed nahi ho sakti (library ki classes), ya traversal structure ke andar chhupana ho | Closed hierarchy jo tumhare control mein ho |

Dono ka trade-off same hai (expression problem, [lld-01](#/topic/lld-01)): naye operations sasta, naye types mehenga. Agar naye types baar baar aayenge (payment methods, notification channels), toh polymorphic method (har class apna `fee()` deti hai) hi better hai.

## Chhote par kaam ke additions

Ek ek line ke features jo code saaf karte hain aur interviews mein "aur kya naya use kiya?" ka jawab bante hain:

- **String API** (11 se 15): `isBlank()`, `strip()` (Unicode-aware `trim`), `repeat(n)`, `lines()`, `indent(n)` (12), `formatted(...)` (15). Details aur `strip` vs `trim` [chapter 2](#/topic/java-02) mein.
- **`Stream.toList()`** (16): unmodifiable list deta hai aur `null` elements allow karta hai. `Collectors.toList()` ke Javadoc mein likha hai ki returned list ke type ya mutability ki koi guarantee nahi (aaj `ArrayList` aata hai). Result mein baad mein add karna hai toh `Collectors.toCollection(ArrayList::new)` lo.
- **Sequenced collections** (21): `getFirst()`, `getLast()`, `reversed()` waghera, `List`, `Deque`, `LinkedHashSet`, `TreeSet`, `LinkedHashMap` sab pe ek hi API ([chapter 6](#/topic/java-06)).
- **`Math` exact methods**: `addExact`, `multiplyExact`, `toIntExact` (Java 8 se) overflow pe chupchaap wrap hone ki jagah `ArithmeticException` dete hain. Paise aur counters ke calculation ke liye yahi lo. Baad mein jude: `absExact` (15), `ceilDiv` (18), `clamp` (21). `Math.abs(Integer.MIN_VALUE)` negative hi rehta hai, aur `Math.floorMod` negative numbers pe bhi positive remainder deta hai.
- **`Objects.requireNonNullElse(x, default)`** aur `requireNonNullElseGet(x, supplier)` (9): `x != null ? x : default` ka saaf version. `Objects.requireNonNull(x, "msg")` constructor validation ke liye.
- **Helpful NullPointerExceptions** (Java 14, JEP 358, Java 15 se default on): NPE ka message ab batata hai ki **kya** null tha. Local variable ka naam tabhi dikhta hai jab code debug info (`javac -g`) ke saath compile hua ho, warna `"<local1>"` jaisa placeholder aata hai.

```java
import java.util.*;
import java.util.stream.*;

public class SmallAdditions {
    record Address(String city) {}
    record Customer(String name, Address address) {}

    public static void main(String[] args) {
        // Stream.toList() (16) vs Collectors.toList()
        List<String> a = Stream.of("x", "y").toList();                       // unmodifiable
        List<String> b = Stream.of("x", "y").collect(Collectors.toList());   // ArrayList today, not guaranteed
        b.add("z");
        try {
            a.add("z");
        } catch (UnsupportedOperationException e) {
            System.out.println("toList() is unmodifiable, b = " + b);        // toList() is unmodifiable, b = [x, y, z]
        }

        // Sequenced collections (21)
        List<Integer> recent = new ArrayList<>(List.of(10, 20, 30));
        System.out.println(recent.getFirst() + " " + recent.getLast() + " " + recent.reversed());   // 10 30 [30, 20, 10]

        // Math exact methods: fail loudly instead of wrapping around
        int balance = Integer.MAX_VALUE;
        System.out.println(balance + 1);                                     // -2147483648 : silent overflow
        try {
            Math.addExact(balance, 1);
        } catch (ArithmeticException e) {
            System.out.println(e.getMessage());                              // integer overflow
        }
        long big = 3_000_000_000L;
        try {
            Math.toIntExact(big);                                            // long -> int, but checked
        } catch (ArithmeticException e) {
            System.out.println(e.getMessage());                              // integer overflow
        }
        System.out.println(Math.abs(Integer.MIN_VALUE));                     // -2147483648 : abs can stay negative
        System.out.println(Math.floorMod(-7, 3) + " " + (-7 % 3));          // 2 -1
        System.out.println(Math.ceilDiv(7, 2) + " " + Math.clamp(150, 0, 100));   // 4 100

        // Objects helpers
        String region = null;
        System.out.println(Objects.requireNonNullElse(region, "ap-south-1"));    // ap-south-1
        System.out.println(Objects.requireNonNullElseGet(region, () -> "computed")); // computed

        // Helpful NullPointerExceptions (14, default on since 15)
        Customer c = new Customer("Ravi", null);
        try {
            System.out.println(c.address().city().length());
        } catch (NullPointerException e) {
            System.out.println(e.getMessage());
            // Cannot invoke "SmallAdditions$Address.city()" because the return value of
            // "SmallAdditions$Customer.address()" is null
        }
    }
}
```

### Flexible constructor bodies (Java 25)

Java 25 se pehle constructor ki **pehli statement** `super(...)` ya `this(...)` honi chahiye thi. Validation ya argument calculate karne ke liye log static helper methods likhte the. Java 25 (JEP 513) se `super(...)` se **pehle** normal statements likh sakte ho, ek shart ke saath: wahan `this` use nahi kar sakte (fields padhna, instance methods call karna). Error: "cannot reference this before supertype constructor has been called". Haan, **apni class ke fields assign** kar sakte ho, aur yahi ek purana bug theek karta hai: superclass constructor koi overridden method call kare, toh wo method ab subclass ke fields set hue dekhega, default `0`/`null` nahi.

```java
public class FlexibleCtor {
    static class Account {
        final String id;
        Account(String id) {
            this.id = id;
            describe();                                   // calls an overridable method from the constructor
        }
        void describe() { System.out.println("account " + id); }
    }

    static class SavingsAccount extends Account {
        private final double rate;

        SavingsAccount(String id, double rate) {
            if (rate < 0 || rate > 0.1) {                 // Java 25: validate BEFORE calling super(...)
                throw new IllegalArgumentException("bad rate " + rate);
            }
            String normalised = id.trim().toUpperCase();  // compute the argument in a local first
            this.rate = rate;                             // assign own field before super(...) (allowed in 25)
            super(normalised);
        }

        @Override
        void describe() { System.out.println("savings " + id + " @ " + rate); }   // sees rate already set
    }

    public static void main(String[] args) {
        new SavingsAccount(" sb-101 ", 0.04);             // savings SB-101 @ 0.04
        try {
            new SavingsAccount("sb-102", 0.5);
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());           // bad rate 0.5
        }
    }
}
```

Agar `this.rate = rate` ko `super(...)` ke baad likhte (purana tareeka), toh `describe()` "@ 0.0" print karta, kyunki superclass constructor chalte waqt `rate` abhi set nahi hua tha. Ye code `--release 24` pe "flexible constructors is not supported in -source 24" deta hai. Records ke non-canonical constructors mein bhi `this(...)` se pehle statements ab allowed hain.

### Module import declarations (Java 25)

`import module java.base;` (JEP 511) us module ke **saare exported packages** import kar deta hai: `java.util`, `java.util.stream`, `java.time`, `java.io` sab ek line mein. Scripts, demos aur prototypes ke liye kaam ka hai. Tumhara code module mein hona zaroori nahi. Do module imports mein same naam ki class ho toh use karne pe error aata hai: `java.base` + `java.sql` mein `Date` pe "reference to Date is ambiguous / both class java.sql.Date in java.sql and class java.util.Date in java.util match". Fix: ek single-type import (`import java.sql.Date;`), jo module imports pe hamesha jeetta hai. Production code mein explicit imports hi rakho, IDE waise bhi khud manage karta hai.

```java
import module java.base;                     // every package exported by java.base: java.util, java.util.stream, java.time ...
import module java.sql;                      // java.sql, javax.sql (+ modules that java.sql requires transitively)
import java.sql.Date;                        // single-type import wins over module imports: resolves the ambiguity

public class ModuleImport {
    public static void main(String[] args) {
        List<LocalDate> days = Stream.of("2026-12-01", "2026-12-10").map(LocalDate::parse).toList();
        System.out.println(ChronoUnit.DAYS.between(days.getFirst(), days.getLast()));   // 9
        Date sqlDate = Date.valueOf(days.getLast());                                    // java.sql.Date
        System.out.println(sqlDate + " " + Connection.class.getName());                 // 2026-12-10 java.sql.Connection
    }
}
```

### Compact source files aur instance `main` (Java 25)

JEP 512 ne `void main()` (bina `public static`, bina `String[] args`) aur bina class declaration wali files final kar di. Aisi file mein `java.base` automatically import hota hai (upar wala module import), aur `IO.println` milta hai. Ye beginners aur scripts ke liye hai, Spring Boot apps ke liye nahi. Poori detail [chapter 1](#/topic/java-01) mein hai.

## Interview mein Java versions ke baare mein kya bolein

"Kaunsa Java version use karte ho, aur naye features mein se kya use kiya?" lagbhag har Java interview mein aata hai. Version number se zyada interviewer ye dekhta hai ki tumne features **kyun** use kiye. Har LTS ka ek line ka summary yaad rakho:

- **8**: lambdas, streams, `Optional`, `java.time`. Modern Java ka base.
- **11**: `var` (10 se), `List.of`/`copyOf`, String helpers, standard `HttpClient`. Java EE modules JDK se bahar.
- **17**: records, sealed classes, text blocks, switch expressions, `instanceof` patterns, helpful NPEs. Spring Boot 3 ka minimum.
- **21**: pattern matching for `switch`, record patterns, sequenced collections, virtual threads.
- **25**: unnamed `_` (22), flexible constructor bodies, module imports, compact source files, scoped values, aur 22–24 ke saare finals ek LTS mein.

::: interview
Template (apne project ke hisaab se bharo): "Hum Java 17 se 21 pe gaye, aur ab 25 LTS pe jaane ka plan hai. Saare DTOs aur Kafka event payloads records ban gaye: compact constructor mein validation, `List.copyOf` se defensive copy, aur Lombok kam hua. Payment gateway ke result ke liye sealed interface + records banaye (`Success`, `Declined`, `Pending`) aur pattern-matching `switch` lagaya bina `default` ke, toh naya status aaya toh compiler ne har handle karne wali jagah dikha di. Preview features production mein nahi use karte. Hum LTS se LTS jaate hain kyunki libraries, base images aur security patches LTS pe milte hain." Iske baad interviewer aksar records vs Lombok, JPA entities aur exhaustiveness pe follow-up poochta hai. Wo sab upar hai.
:::

Version-wise bolte waqt galti mat karna: records **16** mein final hue the (17 mein nahi), sealed **17** mein, pattern matching for switch aur record patterns **21** mein, `_` **22** mein. Primitive patterns aur structured concurrency Java 25 mein **abhi bhi preview** hain.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: record mein mutable list

```java
import java.util.*;

public class MTrap1 {
    record Team(String name, List<String> members) {}

    public static void main(String[] args) {
        List<String> people = new ArrayList<>(List.of("Asha"));
        Team core = new Team("core", people);
        Set<Team> teams = new HashSet<>(List.of(core));
        people.add("Ravi");
        System.out.println(core);
        System.out.println(teams.contains(core));
        System.out.println(teams.contains(new Team("core", List.of("Asha"))));
    }
}
```

**Answer: `Team[name=core, members=[Asha, Ravi]]`, `false`, `false`.** Record ne caller ki list ka reference rakha, copy nahi. `people.add` ke baad record ka state aur `hashCode` dono badal gaye. Set ne `core` ko purane hash wale bucket mein rakha tha, toh `contains(core)` galat bucket dekhta hai. Purani value wala naya `Team` sahi bucket mein jaata hai, par andar pada object ab `[Asha, Ravi]` hai, toh `equals` fail. Record set mein hai par kisi ko milega nahi. Fix: compact constructor mein `members = List.copyOf(members);`.

### Trap 2: non-sealed type pe switch

```java nocheck
public class MTrap2 {
    interface Shape {}                                   // NOT sealed
    record Circle(double r) implements Shape {}
    record Square(double side) implements Shape {}

    static double area(Shape s) {
        return switch (s) {
            case Circle c -> Math.PI * c.r() * c.r();
            case Square q -> q.side() * q.side();
        };
    }
}
```

**Answer: compile error, "the switch expression does not cover all possible input values".** Tumhe pata hai ki sirf do shapes hain, compiler ko nahi: `Shape` normal interface hai, kal koi bhi `Triangle` implement kar sakta hai, kisi aur jar mein bhi. Do fixes: `sealed interface Shape permits Circle, Square {}` (behtar, exhaustiveness check milta hai), ya `default` jodo (check gaya). Sealed karne pe `default` hata dena.

### Trap 3: `var` aur diamond

```java nocheck
import java.util.*;

public class MTrap3 {
    public static void main(String[] args) {
        var ids = new ArrayList<>();
        ids.add(101);
        int first = ids.get(0);
    }
}
```

**Answer: compile error teesri line pe, "incompatible types: Object cannot be converted to int".** Diamond ko type argument right side se nahi mila, aur `var` ke saath left side pe bhi koi target type nahi. Toh compiler ne `ArrayList<Object>` maan liya. `ids.add(101)` chal gaya (sab kuch `Object` hai), par `get` `Object` lautata hai. Fix: `var ids = new ArrayList<Integer>();` ya `List<Integer> ids = new ArrayList<>();`. `var` ke saath diamond kabhi khaali mat chhodo.

### Trap 4: case ka order

```java nocheck
public class MTrap4 {
    static String kind(Object o) {
        return switch (o) {
            case Number n -> "number";
            case Integer i when i > 100 -> "big int";
            case Integer i -> "int";
            default -> "other";
        };
    }
}
```

**Answer: compile error, dono `Integer` cases pe: "this case label is dominated by a preceding case label".** Har `Integer` ek `Number` hai, toh pehla case use pehle hi kha lega aur neeche wale kabhi nahi chalenge. Purana `switch` aisa dead code chupchaap compile kar deta, pattern switch nahi karta. Fix: specific se general, `Integer i when i > 100` → `Integer i` → `Number n` → `default`. Guarded case hamesha usi type ke unguarded case se **pehle** aata hai.

### Trap 5: `yield` vs `return`

```java nocheck
public class MTrap5 {
    static String a(int code) {
        switch (code) {                                  // switch STATEMENT
            case 200 -> { return "ok"; }
            default -> { return "fail"; }
        }
    }

    static String b(int code) {
        String r = switch (code) {                       // switch EXPRESSION
            case 200 -> { return "ok"; }
            default -> "fail";
        };
        return r;
    }
}
```

**Answer: `a` compile hota hai, `b` pe error "attempt to return out of a switch expression".** Arrow syntax dono mein hai, par `a` statement hai: uske block se method ka `return` bilkul theek hai. `b` expression hai: usko ek value deni hi hai, aur beech mein method chhod ke bhaagna allowed nahi. Block se value dene ke liye `yield "ok";` likho. `break` bhi expression se bahar nahi ja sakta.

### Trap 6: pattern switch aur `null`

```java
public class MTrap6 {
    record Box(Object content) {}

    static String open(Object o) {
        return switch (o) {
            case Box(String s) -> "box of text " + s;
            case Box(Object x) -> "box of " + x;
            default -> "not a box";
        };
    }

    public static void main(String[] args) {
        System.out.println(open(new Box("pen")));
        System.out.println(open(new Box(null)));
        try {
            System.out.println(open(null));
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
    }
}
```

**Answer: `box of text pen`, `box of null`, `NPE`.** `Box(String s)` `null` component ko match nahi karta, par `Box(Object x)` component type ke liye unconditional hai, toh null bhi le leta hai. Teesri call pe selector khud `null` hai: `case null` nahi hai, toh switch NPE phenkta hai, aur `default` `null` ko **nahi** pakadta. Fix: `case null ->` ya `case null, default ->`.

### Trap 7: overridden accessor aur `toString`

```java
public class MTrap7 {
    record User(String name, String email) {
        @Override
        public String email() {
            return email.charAt(0) + "***";
        }
    }

    public static void main(String[] args) {
        User u = new User("Asha", "asha@shop.in");
        System.out.println(u.email());
        System.out.println(u);
        System.out.println(u.equals(new User("Asha", "asha@shop.in")));
    }
}
```

**Answer: `a***`, `User[name=Asha, email=asha@shop.in]`, `true`.** Generated `toString`, `equals` aur `hashCode` fields ko seedha padhte hain, accessor ko call nahi karte. Toh "masking" sirf `u.email()` pe hua, aur logs mein `toString` ne poora email chhaap diya. Ye real PII leak hai. Masking chahiye toh `toString` bhi khud override karo. Ulta, record pattern `User(var n, var e)` accessor call karta hai aur `a***` deta hai.

### Trap 8: `var` aur numbers

```java
import java.util.*;

public class MTrap8 {
    public static void main(String[] args) {
        var total = 0;
        for (var price : List.of(19.99, 5.01)) {
            total += price;
        }
        System.out.println(total);

        var ratio = 1 / 2;
        var exact = 1 / 2.0;
        System.out.println(ratio + " " + exact);
    }
}
```

**Answer: `24`, phir `0 0.5`.** `var total = 0` ne type `int` bana diya. `total += price` compound assignment hai, jisme chhupa `(int)` cast hai: `0 + 19.99` → `19`, phir `19 + 5.01` → `24`. Na compile error, na exception, bas paisa gayab. `1 / 2` int division hai (`0`), `1 / 2.0` double (`0.5`). `var` literal se type leta hai, tumhari niyat se nahi. Fix: `var total = 0.0`, aur paise ke liye `long` paise ya `BigDecimal`.

::: card
@q Java ki release cadence kya hai aur LTS versions kaunse hain?
@a Java 10 (2018) se har 6 mahine ek feature release aata hai, March aur September mein. LTS: 8 (2014), 11 (2018), 17 (2021), 21 (2023), 25 (2025). 17 tak LTS har 3 saal pe tha, ab har 2 saal pe. Non-LTS ko zyada tar vendors sirf agle release tak (~6 mahine) updates dete hain, LTS ko saalon tak.
:::

::: card
@q Companies har release pe upgrade kyun nahi karti, LTS se LTS kyun jaati hain?
@a Security patches saalon tak sirf LTS pe milte hain. Frameworks, APM agents aur base images LTS ko target karte hain (Spring Boot 3 ka minimum Java 17 hai). Har upgrade ka kharcha hai: dependency bumps, regression testing, hatayi gayi APIs (11 mein Java EE modules gaye, 17 mein JDK internals encapsulate hue). Beech ke releases ke preview features LTS tak final ho jaate hain, toh ek saath mil jaate hain.
:::

::: card
@q Preview feature kya hota hai? Production mein use karna chahiye?
@a Fully specified par temporary feature, jo feedback ke liye release mein aata hai. `javac --release N --enable-preview` aur `java --enable-preview` chahiye, aur class file sirf usi exact JDK version pe chalti hai. Agle release mein badal ya hat sakta hai: String Templates 21 aur 22 mein preview the aur 23 mein hata diye gaye. Isliye production mein nahi. Java 25 mein primitive patterns aur structured concurrency abhi preview hain.
:::

::: card
@q `var` kahan use kar sakte ho aur kahan nahi?
@a Sirf local variables pe jinka initializer ho, `for`/enhanced-for ke variables, try-with-resources, aur Java 11 se lambda parameters. Fields, method parameters, return types pe nahi. `var x;`, `var x = null`, `var a = {1, 2}`, `var f = () -> 1` aur method reference pe error, kyunki type infer nahi ho sakta. Ye static typing hi hai: type compile time pe fix, bytecode same. `var` keyword nahi, reserved type name hai (`int var = 1` legal).
:::

::: card
@q `var` ke common pitfalls kya hain?
@a `var list = new ArrayList<>()` `ArrayList<Object>` banata hai. `var total = 0` `int` hai, toh `total += 2.5` chupchaap truncate karta hai. `var` concrete type deta hai (`ArrayList`, `List` nahi). Aur `var r = service.process(x)` padhne wale se type chhupa deta hai. Rule: `var` tab jab type right side se saaf dikhe.
:::

::: card
@q Switch expression aur purane switch statement mein kya farak hai? `yield` kya hai?
@a Switch expression (Java 14) ek value deta hai aur exhaustive hona chahiye (enum ke saare constants, warna `default`). Arrow labels (`case A, B ->`) mein fall-through nahi hota. Block wale case se value `yield` se aati hai. `return` ya `break` se expression se bahar nahi ja sakte, aur `->` aur `:` ek switch mein mix nahi hote. `yield` contextual keyword hai, toh `int yield = 5` abhi bhi compile hota hai.
:::

::: card
@q Record kya generate karta hai aur uski restrictions kya hain?
@a Har component ke liye `private final` field, canonical constructor, accessor (`name()`, `getName()` nahi), aur saare components pe based `equals`/`hashCode`/`toString`. Record implicitly final hai aur `java.lang.Record` extend karta hai, toh kisi class ko extend nahi kar sakta, par interfaces implement kar sakta hai. Extra instance fields allowed nahi. Static members, methods aur extra constructors (jo `this(...)` call karein) allowed hain.
:::

::: card
@q Compact constructor kya hai? Usme `this.x = x` kyun nahi likhte?
@a Canonical constructor ka short form, bina parameter list ke: `Money { ... }`. Andar parameters validate ya normalise karo (`currency = currency.toUpperCase()`), aur end mein compiler khud saare fields assign karta hai. Field pehle hi assign kar diya toh wo final field ka double assignment hoga, isliye error "cannot assign a value to final variable". Validation aur defensive copy ke liye yahi jagah hai, aur Java deserialization bhi isi constructor se guzarta hai.
:::

::: card
@q Kya records immutable hain?
@a Sirf shallowly. Fields final hain, par component ek mutable `ArrayList` hai toh caller us list ko badal sakta hai, aur record ka `hashCode` badal ke wo HashSet/HashMap mein gum ho sakta hai. Fix: compact constructor mein `List.copyOf`/`Map.copyOf` (copy + unmodifiable). Andar ke objects bhi immutable chahiye toh unhe bhi records rakho. Array components se bacho.
:::

::: card
@q Record aur Lombok `@Value` mein kya farak hai?
@a Record language feature hai, Lombok annotation processor jo build time pe code generate karta hai. Record ke accessors `name()` hain, Lombok ke `getName()`. Lombok extra fields, inheritance, `@Builder` aur `@With` deta hai; record nahi. Record ke saath record patterns (`case Money(var p, var c)`) milte hain, aur koi plugin nahi chahiye. Naye immutable DTOs ke liye record, JavaBeans naming ya builder chahiye toh Lombok.
:::

::: card
@q JPA entity record kyun nahi ho sakta? Spring app mein records kahan use karte ho?
@a JPA ko no-arg constructor, non-final class aur non-final fields chahiye. Hibernate lazy loading ke liye entity ki subclass proxy banata hai (record final hai), dirty checking ke liye state badalna padta hai (record immutable hai), aur record ke final fields reflection se bhi set nahi hote. Entity equality id pe honi chahiye, saare fields pe nahi. Records ki jagah: request/response DTOs (Jackson), JPQL constructor expressions aur Spring Data projections, `@ConfigurationProperties`, embeddable value objects, events aur cache keys.
:::

::: card
@q Sealed types se domain modelling kaise karte ho? Sealed aur enum mein farak?
@a Jab value "inme se ek hi" ho aur list fixed ho, jaise payment result (`Success`, `Declined`, `Pending`), toh sealed interface + har case ka record. Enum fixed set of instances hai (sabka same shape). Sealed fixed set of types hai, har type ka apna data. Fayda: pattern switch bina `default` ke exhaustive hota hai, aur naya type jodte hi compiler har adhoora switch pakad leta hai. Isliye sealed switch mein `default` mat likho.
:::

::: card
@q Pattern matching for switch mein `null` kaise handle hota hai?
@a `case null` na ho toh `null` selector pe switch NPE deta hai, chahe `default` ho. `default` null ko nahi pakadta. Null handle karna hai toh `case null ->` ya `case null, default ->` likho. Record patterns khud null ko kabhi match nahi karte. Nested component null ho toh sirf unconditional pattern (`Box(Object o)`, `Box(var v)`) match karta hai, `Box(String s)` nahi.
:::

::: card
@q Pattern switch mein dominance kya hai?
@a Agar upar wala case neeche wale case ke saare inputs pehle hi le leta hai, toh neeche wala dead code hai aur compiler error deta hai: "this case label is dominated by a preceding case label". Jaise `case CharSequence cs` ke baad `case String s`, ya `case Integer i` ke baad `case Integer i when i > 0`. Order: specific se general, guarded case usi type ke unguarded se pehle, `default` aakhir mein.
:::

::: card
@q Pattern switch kab exhaustive hona zaroori hai, aur runtime pe `MatchException` kab aata hai?
@a Har switch expression, aur har pattern wala switch statement, exhaustive hona chahiye. Sealed type ya enum ke saare cases kaafi hain, open type (`Object`, normal interface) pe `default` chahiye. Agar compile ke baad sealed hierarchy ya enum badal gaya aur switch wali class recompile nahi hui, toh compiler ka chhupa default `MatchException` phenkta hai. Record pattern matching ke waqt accessor exception phenke toh bhi wo `MatchException` mein wrap hota hai.
:::

::: card
@q Record patterns kya hain aur kab kaam aate hain?
@a Java 21 (JEP 440): `case Point(int x, int y)` type check ke saath record ko components mein tod deta hai, aur patterns nest ho sakte hain: `case Line(Point(var x1, var y1), Point p2)`. Generic type arguments aur `var` infer hote hain. Tree jaisi data (expression trees, events, JSON-like models) pe shape-based logic ke liye, jaise "Mul jiska left 0 hai", bina casts ke. Matching ke waqt accessors call hote hain.
:::

::: card
@q Unnamed variables aur patterns `_` kya hain?
@a Java 22 (JEP 456) mein final. Jo variable ya component use nahi hona, uska naam `_`: `case Shipped _`, `Placed(_, long amount)`, `catch (Exception _)`, `(_, v) -> v`, `for (var _ : list)`. Intent saaf hota hai. Ek case mein kai patterns (`case A _, B _ ->`) tabhi likh sakte ho jab koi binding na ho.
:::

::: card
@q Visitor pattern ki jagah sealed + records + switch kab use karoge?
@a Jab hierarchy closed ho aur tumhare control mein ho, aur naye operations zyada aate hon. Har operation ek function mein ek exhaustive switch hota hai, `accept`/double dispatch ki ceremony nahi lagti, nested record patterns aur `when` guards milte hain, aur naya type jodne pe compiler har switch pakad leta hai. Classic Visitor tab, jab hierarchy sealed nahi ho sakti (library classes) ya traversal structure ke andar chhupana ho. Naye types baar baar aate hon toh polymorphic methods.
:::

::: card
@q Java 25 ke flexible constructor bodies kya hain?
@a JEP 513, Java 25 mein final. Ab `super(...)`/`this(...)` se pehle statements likh sakte ho: arguments validate karna, locals mein calculate karna, aur apni class ke fields assign karna. `this` ko padhna ya instance methods call karna abhi bhi mana hai ("cannot reference this before supertype constructor has been called"). Fayda: static helper hacks khatam, aur superclass constructor se call hua overridden method subclass ke fields set hue dekhta hai.
:::

::: card
@q Module import declaration kya hai? Koi jaal?
@a Java 25 (JEP 511): `import module java.base;` us module ke saare exported packages import karta hai. Code ka module mein hona zaroori nahi. Jaal: do modules mein same simple name ho (jaise `java.util.Date` aur `java.sql.Date`) toh use karne pe "reference to Date is ambiguous" aata hai. Single-type import (`import java.sql.Date;`) module import pe jeetta hai. Scripts aur demos ke liye achha hai, production mein explicit imports rakho.
:::

::: quiz
@q Records kis Java release mein final (non-preview) hue?
@options
- Java 14
- Java 16
- Java 17
- Java 21
@answer 2
@explain Records Java 14 aur 15 mein preview the aur Java 16 (JEP 395) mein final hue. Log aksar "17" bolte hain kyunki 17 pehla LTS tha jisme records the. Sealed classes 17 mein final hui.
:::

::: quiz
@q Inme se kaunsa LTS release NAHI hai?
@options
- Java 11
- Java 17
- Java 23
- Java 25
@answer 3
@explain LTS: 8, 11, 17, 21, 25. Java 23 normal 6-monthly feature release tha, jise sirf agle release tak updates mile. 17 ke baad LTS har 2 saal pe aata hai.
:::

::: quiz
@q `var list = new ArrayList<>();` mein `list` ka type kya hai?
@options
- `List<Object>`
- `ArrayList<Object>`
- `ArrayList<?>`
- Compile error
@answer 2
@explain Diamond ko type argument chahiye, aur `var` ke saath left side pe koi target type nahi hai, toh compiler `Object` maan leta hai. `var` concrete type deta hai, toh `List` nahi `ArrayList`. Fix: `new ArrayList<String>()`.
:::

::: quiz
@q Ye kya print karega?
```java
public class QNull {
    static String f(Object o) {
        return switch (o) {
            case String s -> "string";
            default -> "default";
        };
    }

    public static void main(String[] args) {
        try {
            System.out.println(f(null));
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
    }
}
```
@options
- string
- default
- NPE
- Compile error
@answer 3
@explain `case null` nahi hai toh pattern switch bhi `null` selector pe NPE phenkta hai. `default` null ko nahi pakadta. Null handle karne ke liye `case null ->` ya `case null, default ->` likho.
:::

::: quiz
@q Switch expression ke block wale case se value lautane ka sahi tareeka kya hai?
@options
- `return value;`
- `break value;`
- `yield value;`
- Block ka aakhri expression apne aap value ban jaata hai
@answer 3
@explain `yield` hi switch expression ke block se value deta hai. `return` pe "attempt to return out of a switch expression" aur `break` pe "attempt to break out of a switch expression" error aata hai. Java mein "aakhri expression = value" wala rule nahi hai.
:::

::: quiz
@q Compact constructor mein `name` ko trim karke store karne ka sahi tareeka kaunsa hai?
@options
- `this.name = name.strip();`
- `name = name.strip();`
- `setName(name.strip());`
- Records mein ye possible nahi
@answer 2
@explain Compact constructor mein parameter ko reassign karte hain, aur body ke end pe compiler `this.name = name` khud karta hai. `this.name = ...` likhne pe "cannot assign a value to final variable name" error aata hai. Records mein setters nahi hote.
:::

::: quiz
@q Ye kya print karega?
```java
public class QDom {
    sealed interface Pay permits Upi, Card {}
    record Upi(String vpa) implements Pay {}
    record Card(String last4, boolean intl) implements Pay {}

    static String fee(Pay p) {
        return switch (p) {
            case Card(var l, var intl) when intl -> "3%";
            case Card c -> "2%";
            case Upi _ -> "0%";
        };
    }

    public static void main(String[] args) {
        System.out.println(fee(new Card("4242", true)) + " " + fee(new Card("1111", false)) + " " + fee(new Upi("a@b")));
    }
}
```
@options
- 3% 2% 0%
- 2% 2% 0%
- Compile error: dominated case label
- Compile error: switch not exhaustive, default chahiye
@answer 1
@explain Guarded `Card` case unguarded `Card c` se pehle hai, toh dominance error nahi aata. `Pay` sealed hai aur `Card` + `Upi` dono cover hain, toh `default` ki zaroorat nahi. `_` (Java 22) poore type pattern ke liye bhi chalta hai.
:::

::: quiz
@q Java 25 mein primitive type patterns (`case byte b`, `x instanceof int i`) ka status kya hai?
@options
- Java 21 se final hain
- Java 25 mein final hue
- Java 25 mein abhi bhi preview hain (`--enable-preview` chahiye)
- Java 23 mein hata diye gaye
@answer 3
@explain Primitive patterns 23 aur 24 mein preview the aur Java 25 mein third preview (JEP 507) hain. Bina flag ke compiler "primitive patterns are a preview feature and are disabled by default" deta hai. Java 23 mein String Templates hataye gaye the, primitive patterns nahi.
:::

::: quiz
@q Java 25 ke flexible constructor bodies ke saath `super(...)` se pehle kya NAHI kar sakte?
@options
- Arguments validate karke exception phenkna
- Local variable mein argument calculate karna
- Apni class ka field assign karna
- Apni class ka instance method call karna
@answer 4
@explain `super(...)` se pehle object adhoora hai, toh `this` ko padhna ya instance methods call karna mana hai: "cannot reference this before supertype constructor has been called". Validation, locals aur apne fields assign karna (sirf likhna, padhna nahi) allowed hai.
:::
