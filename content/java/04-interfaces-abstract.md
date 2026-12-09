# OOP in Java: interfaces vs abstract classes

Tum roz `interface` likhte ho: `UserService`, `PaymentGateway`, `JpaRepository` wali repositories. Spring ke saath kaam karte karte interface lagbhag reflex ban jaata hai. Par interview mein jab poochha jaata hai "abstract class kab aur interface kab?", "default methods ka diamond problem kaise solve hota hai?", ya "ye code compile hoga?", tab precise rules chahiye, sirf aadat nahi. Is chapter mein wahi rules hain: overriding aur overloading compiler kaise decide karta hai, abstract classes aur interfaces Java 25 tak kahan pahunche, sealed types kya laaye, aur ye sab Spring ke proxies se kaise juda hai.

## Chaar pillars, Java ki zubaan mein

OOP ke chaar pillars sab ne padhe hain. Interview mein definition kam aur "Java mein ye kis cheez se hota hai" zyada poochha jaata hai:

| Pillar | Ek line mein | Java mein kis cheez se |
|---|---|---|
| **Encapsulation** | State chhupao, sirf controlled operations do | `private` fields, validated constructors/methods, immutable classes, packages aur modules |
| **Abstraction** | "Kya karta hai" dikhao, "kaise" chhupao | Interfaces, abstract classes, public API vs internal classes |
| **Inheritance** | Type aur behaviour reuse karo (IS-A) | `extends` (ek hi class), `implements` (kai interfaces), interface `extends` interface |
| **Polymorphism** | Ek reference, alag objects, alag behaviour | Overriding + dynamic dispatch (runtime), overloading (compile time), generics |

Design ke angle se (SOLID, composition over inheritance, UML) ye pillars [LLD track](#/track/lld) mein detail mein aayenge. Yahan focus language ke rules pe hai.

### Polymorphism ke do roop: compile time vs runtime

- **Compile-time (static) polymorphism = overloading.** Same naam, alag parameter list. Kaunsa method chalega, ye compiler **arguments ke static (declared) type** se decide karke bytecode mein likh deta hai.
- **Runtime (dynamic) polymorphism = overriding.** Subclass parent ka method same signature ke saath dobara likhti hai. Kaunsa version chalega, ye JVM **object ke actual (runtime) type** se decide karta hai. Isko **dynamic dispatch** kehte hain.

```java
import java.util.*;

public class Dispatch {
    static class Notifier {
        String send(String msg) { return "base:" + msg; }
    }

    static class SmsNotifier extends Notifier {
        @Override String send(String msg) { return "sms:" + msg; }
    }

    static class EmailNotifier extends Notifier {
        @Override String send(String msg) { return "email:" + msg; }
    }

    static String describe(Notifier n)    { return "Notifier"; }      // overloads: picked at compile time
    static String describe(SmsNotifier n) { return "SmsNotifier"; }

    public static void main(String[] args) {
        List<Notifier> all = List.of(new SmsNotifier(), new EmailNotifier());
        for (Notifier n : all) {
            System.out.println(n.send("hi") + " / " + describe(n));
        }
        // sms:hi / Notifier
        // email:hi / Notifier
        System.out.println(describe(new SmsNotifier()));               // SmsNotifier
    }
}
```

Loop mein `n` ka static type `Notifier` hai. `send` overridden hai, toh object ka type jeeta (`sms`, `email`). `describe` overloaded hai, toh compiler ne `describe(Notifier)` pehle hi fix kar diya, object chahe kuch bhi ho.

**JVM ye kaise karta hai (conceptually)?** HotSpot har class ke liye ek **vtable** (virtual method table) rakhta hai: methods ki ek list, jisme har overridable method ka ek fixed slot hota hai. Subclass parent ki table copy karti hai, aur jo method override kiya uske slot mein apna pointer daal deti hai. `n.send()` ke liye bytecode `invokevirtual` hai: runtime pe object ki class ki vtable kholo, `send` wale slot se method uthao. Interface methods ke liye aisa hi ek **itable** hota hai (`invokeinterface`), thoda mehenga lookup. `static`, `private` methods aur constructors ko dispatch ki zaroorat hi nahi, wahan target compile time pe pata hai. Performance ki chinta mat karo: JIT hot call sites pe dekh leta hai ki actually kaunsi class aa rahi hai (inline caching, class hierarchy analysis) aur virtual call ko direct call bana ke inline bhi kar deta hai.

## Overriding ke rules: compiler kya check karta hai

Subclass ka instance method parent ke method ko tab override karta hai jab **naam aur parameter types same** hon. Baaki sab rules isi ke around hain:

| Rule | Allowed | Not allowed (compile error) |
|---|---|---|
| Return type | Same; reference types mein **subtype** bhi (covariant return, Java 5) | Primitive return badalna (`int` → `long`), unrelated type |
| Access modifier | Same ya **wider** (`protected` → `public`) | Narrower (`public` → package-private) |
| Checked exceptions | Same, **narrower** (subclass), ya bilkul nahi | Naya ya broader checked exception |
| Unchecked exceptions | Kuch bhi | Koi restriction nahi |
| `final` method | Inherit aur call ho sakta hai | Override nahi ho sakta |
| `static` method | Same signature ka static = **hiding** | Static ko instance se "override" karna, ya ulta |
| `private` method | Same naam ka naya method likh sakte ho (unrelated) | Override nahi hota, kyunki inherit hi nahi hota |

Ye rules **Liskov substitution** se aate hain: jahan parent chal raha tha, wahan child bina surprise ke chalna chahiye. Caller ne `public` method dekha tha, toh child use chhupa nahi sakta. Caller ne sirf `IOException` handle kiya tha, toh child `Exception` nahi phenk sakta. Caller ko `Animal` milna tha, toh `Dog` dena theek hai (Dog bhi Animal hai).

```java
import java.io.*;

public class OverrideRules {
    static class Animal {
        String name = "animal";                              // fields are hidden, never overridden
        protected Animal reproduce() throws IOException { return new Animal(); }
        String getName() { return name; }
    }

    static class Dog extends Animal {
        String name = "dog";                                 // hides Animal.name

        @Override
        public Dog reproduce() { return new Dog(); }         // covariant return, wider access, no checked exception

        @Override
        String getName() { return name + " (super: " + super.getName() + ")"; }
    }

    public static void main(String[] args) throws IOException {
        Animal a = new Dog();
        System.out.println(a.name);                          // animal : fields follow the reference type
        System.out.println(((Dog) a).name);                  // dog
        System.out.println(a.getName());                     // dog (super: animal) : methods follow the object
        System.out.println(a.reproduce().getClass().getSimpleName());   // Dog

        Dog d = new Dog();
        Dog puppy = d.reproduce();                           // no cast, no try/catch: Dog's signature is used
        System.out.println(puppy.name);                      // dog
    }
}
```

Teen baatein dhyan se dekho:

- **Fields polymorphic nahi hote.** `a.name` compile time pe `Animal` ka field chun leta hai. Child mein same naam ka field likhna **field hiding** hai: object mein ab do alag `name` fields hain. Real code mein ye lagbhag hamesha bug hota hai, toh fields `private` rakho aur getters se padho.
- **Checked exceptions bhi static type se.** `a.reproduce()` pe compiler `Animal` ka signature dekhta hai, isliye `main` ko `throws IOException` chahiye tha, bhale hi runtime pe Dog ka version chala jo kuch nahi phenkta. `d.reproduce()` pe ye zaroorat nahi.
- **`super.method()`** parent ka version call karta hai. Ye sirf ek level upar jaata hai; `super.super.x()` Java mein nahi hai.

Rule todoge toh compiler ye errors deta hai (JDK 25 ke actual messages):

```java nocheck
import java.io.*;

class Base {
    public void run() {}
    void read() throws IOException {}
    int size() { return 0; }
    final void stop() {}
}

class Sub extends Base {
    void run() {}                           // error: attempting to assign weaker access privileges; was public
    void read() throws Exception {}         // error: overridden method does not throw Exception
    long size() { return 0; }               // error: return type long is not compatible with int
    void stop() {}                          // error: overridden method is final
    @Override void start() {}               // error: method does not override or implement a method from a supertype
}
```

Static method hiding [chapter 1](#/topic/java-01) mein dekh chuke ho. Static ko instance method se "override" karo toh error "overridden method is static", ulta karo toh "overriding method is static".

::: tip
`@Override` hamesha lagao. Ye sirf documentation nahi, compiler check hai: method sach mein override nahi kar raha (typo, galat parameter type, parent mein signature badal gaya), toh turant compile error. [Chapter 3](#/topic/java-03) ka `equals(Point p)` wala bug isi se pakda jaata.
:::

::: warn
**Constructor se overridable method kabhi call mat karo.** Parent ka constructor child ke field initialisers se *pehle* chalta hai. Agar parent constructor koi method call kare jo child ne override kiya hai, toh child ka method aise object pe chalega jiske fields abhi `null`/`0` hain (Trap 1 dekho). Constructor se sirf `private`, `static` ya `final` methods call karo.
:::

## Overloading resolution: compiler ke teen phases

Overloading mein compiler ko saare same-naam methods mein se ek chunna hota hai. JLS (15.12.2) ye kaam **teen phases** mein karta hai, aur jis phase mein pehla match mila, wahin ruk jaata hai:

1. **Phase 1: bina boxing aur bina varargs.** Sirf exact match, primitive widening (`int` → `long` → `float` → `double`) aur reference widening (`String` → `Object`).
2. **Phase 2: boxing/unboxing allowed.** (`int` → `Integer`, `Integer` → `int`), phir bhi varargs nahi.
3. **Phase 3: varargs.**

Ek phase mein ek se zyada candidates mile toh **most specific** jeetta hai (jiska parameter type doosre ka subtype hai, ya primitive mein narrower hai). Koi most specific nahi nikla toh "reference to m is ambiguous".

Short mein yaad rakho: **widening > boxing > varargs**.

```java
public class Overloads {
    static String a(long x)    { return "long"; }
    static String a(Integer x) { return "Integer"; }
    static String a(int... x)  { return "varargs"; }

    static String b(Integer x) { return "Integer"; }
    static String b(int... x)  { return "varargs"; }

    static String c(Object o)  { return "Object"; }
    static String c(String s)  { return "String"; }

    static String d(Number n)  { return "Number"; }

    public static void main(String[] args) {
        System.out.println(a(5));      // long    : phase 1 (widening) wins before boxing is even tried
        System.out.println(b(5));      // Integer : phase 2 (boxing) wins before varargs
        System.out.println(c(null));   // String  : null fits both, String is more specific than Object
        Object o = "hi";
        System.out.println(c(o));      // Object  : the static type of the argument decides, not the object
        System.out.println(d(5));      // Number  : boxing first (int -> Integer), then widening is fine
    }
}
```

Do cheezein compile hi nahi hoti:

```java nocheck
public class Demo {
    static void m(Long x) {}
    static void n(String s) {}
    static void n(Integer i) {}

    public static void main(String[] args) {
        m(5);       // error: incompatible types: int cannot be converted to Long
                    // (widening THEN boxing, int -> long -> Long, is not allowed)
        n(null);    // error: reference to n is ambiguous
                    //   both method n(String) in Demo and method n(Integer) in Demo match
    }
}
```

`int` → `Integer` → `Number` (boxing ke baad reference widening) chalta hai, par `int` → `long` → `Long` nahi. `null` wala trap [chapter 2](#/topic/java-02) ke `String.valueOf(null)` mein bhi dekha tha: wahan `char[]` aur `Object` mein `char[]` zyada specific tha, toh compile ho gaya aur NPE aaya. Do unrelated types (`String`, `Integer`) hon toh compile error. Fix: cast karo, `n((String) null)`.

::: interview
"Overloading aur overriding mein farak?" Ek line se mat chhodo. Bolo: "Overloading compile time pe resolve hoti hai, arguments ke static type se, teen phases mein: widening, phir boxing, phir varargs. Overriding runtime pe object ke actual type se, vtable dispatch ke through. Isliye jab dono mix hon, pehle compiler static type se *signature* chunta hai, phir JVM us signature ka *override* object ke type se chunta hai." Trap 2 exactly yahi check karta hai.
:::

## Abstract classes

`abstract` class ek adhoori class hai: kuch kaam karke rakhti hai, kuch subclasses pe chhodti hai. Rules:

- `new` se object nahi ban sakta: `new Shape()` pe error "Shape is abstract; cannot be instantiated". Anonymous subclass (`new Shape() { ... }`) se ban sakta hai, kyunki wo ek concrete subclass hai.
- **Constructors hote hain**, aur chalte bhi hain: har subclass ka constructor `super(...)` se inhe call karta hai. Kaam: common fields initialise karna aur invariants check karna.
- **State** ho sakti hai: instance fields, `final` fields, `private` fields, sab.
- Concrete, `abstract`, `static`, `final`, `private`, `protected` methods: sab allowed.
- Jis class mein ek bhi abstract method hai, wo class `abstract` honi chahiye. Ulta zaroori nahi: **bina abstract method ki abstract class** bhi legal hai. Iska use "akele object mat banao, extend karo" bolne ke liye hota hai. Classic example: Servlet API ka `HttpServlet` abstract hai, par uske saare methods concrete hain; tum `doGet`/`doPost` jo chahiye override karte ho.
- Concrete subclass ko saare abstract methods implement karne padte hain, warna wo bhi `abstract` declare ho.
- Abstract class interface implement karke uske methods implement na kare, ye bhi chalta hai; zimmedari pehli concrete subclass pe aati hai.
- Abstract method `final`, `static` ya `private` nahi ho sakta (teeno ka matlab "override nahi hoga", jabki abstract ka matlab "override karna hi padega"): error "illegal combination of modifiers: abstract and final".

Sabse bada use case hai **template method pattern**: algorithm ka skeleton parent mein `final` method ke roop mein, aur badalne wale steps abstract ya overridable "hooks".

```java
import java.util.*;

public class TemplateDemo {
    static abstract class ReportExporter {
        private final String name;                          // state shared by every subclass
        private int exported;

        protected ReportExporter(String name) {             // constructor runs for every subclass
            this.name = Objects.requireNonNull(name);
        }

        public final String export(List<String> rows) {    // template method: final, so the flow is fixed
            StringBuilder sb = new StringBuilder(header());
            for (String row : rows) sb.append(formatRow(row));
            exported++;
            return sb.append(footer()).toString();
        }

        protected abstract String formatRow(String row);    // step each subclass must supply
        protected String header() { return "[" + name + "]"; }   // hooks with defaults
        protected String footer() { return ""; }
        int exported() { return exported; }
    }

    static class CsvExporter extends ReportExporter {
        CsvExporter() { super("csv"); }
        @Override protected String formatRow(String row) { return row + ";"; }
    }

    static class HtmlExporter extends ReportExporter {
        HtmlExporter() { super("html"); }
        @Override protected String formatRow(String row) { return "<td>" + row + "</td>"; }
        @Override protected String footer() { return "<end>"; }
    }

    public static void main(String[] args) {
        for (ReportExporter e : List.of(new CsvExporter(), new HtmlExporter())) {
            System.out.println(e.export(List.of("a", "b")));
        }
        // [csv]a;b;
        // [html]<td>a</td><td>b</td><end>

        ReportExporter anon = new ReportExporter("anon") {    // anonymous subclass of an abstract class
            @Override protected String formatRow(String row) { return row.toUpperCase(); }
        };
        System.out.println(anon.export(List.of("x")) + " " + anon.exported());   // [anon]X 1
    }
}
```

Spring mein ye pattern har jagah hai. `OncePerRequestFilter` ka `doFilter` `final` hai: "is request pe filter pehle chal chuka hai?" wala logic wo khud sambhalta hai, aur tum sirf abstract `doFilterInternal` likhte ho. `AbstractRoutingDataSource` mein tum sirf `determineCurrentLookupKey()` implement karte ho, routing ka baaki kaam parent karta hai.

## Interfaces: version by version

Interface ek **contract** hai: "jo bhi mujhe implement karega, wo ye kar sakta hai." Java 8 se pehle ye pure contract tha, ab thoda behaviour bhi le sakta hai:

| Version | Kya add hua | Implicit modifiers |
|---|---|---|
| Java 8 se pehle | Constants | `public static final` (initialise karna zaroori) |
| Java 8 se pehle | Abstract methods | `public abstract` |
| Java 8 se pehle | Nested types (class, interface; baad mein enum, record bhi) | `public static` |
| **Java 8** | `default` methods (body ke saath) | `public` |
| **Java 8** | `static` methods | `public` (ya Java 9 se `private static`) |
| **Java 9** | `private` methods, instance aur static | sirf interface ke andar dikhte hain |
| **Java 17** | `sealed` interfaces | neeche dekhenge |

Default methods kyun aaye? **Interface evolution** ke liye. Java 8 ko `Collection.stream()`, `Collection.removeIf`, `Iterable.forEach`, `List.sort`, `Map.getOrDefault` add karne the. Abstract method add karte toh duniya ki har `List` implementation (Guava, Hibernate ke `PersistentBag`, tumhari apni classes) compile hona band ho jaati. Default method ke saath purani classes ko implementation free mein mil gaya.

```java
public class InterfaceTour {
    interface PaymentGateway {
        int MAX_RETRIES = 3;                                  // implicitly public static final

        String charge(String orderId, long paise);            // implicitly public abstract
        String name();

        default String refund(String orderId, long paise) {   // Java 8: default method
            return log("refund " + orderId + " " + paise);
        }

        static String currency() { return "INR"; }          // Java 8: static, call as PaymentGateway.currency()

        private String log(String msg) {                      // Java 9: private helper shared by defaults
            return "[" + name() + "] " + msg;
        }
    }

    static class UpiGateway implements PaymentGateway {
        @Override public String charge(String orderId, long paise) { return "charged " + orderId; }
        @Override public String name() { return "upi"; }
    }

    public static void main(String[] args) {
        PaymentGateway g = new UpiGateway();
        System.out.println(g.charge("o1", 4999));            // charged o1
        System.out.println(g.refund("o1", 4999));            // [upi] refund o1 4999
        System.out.println(PaymentGateway.currency());       // INR
        System.out.println(UpiGateway.MAX_RETRIES);          // 3 : constants are inherited
    }
}
```

Rules jo interviews mein pakde jaate hain:

- **Implement karte waqt `public` likhna zaroori hai.** Interface method implicitly `public` hai; class mein `void greet() {}` (package-private) likha toh error "attempting to assign weaker access privileges; was public". Ye superclass se aaye method pe bhi lagta hai: agar parent class ka package-private `click()` kisi interface ka `click()` "implement" kar raha ho, toh bhi yahi error.
- **Static interface methods inherit nahi hote.** `UpiGateway.currency()` aur `ArrayList.of(...)` dono "cannot find symbol" dete hain, aur `g.currency()` (instance se call) pe error "illegal static interface method call". Hamesha `PaymentGateway.currency()`, `List.of(...)`.
- **Default method `Object` ke public methods override nahi kar sakta.** `default boolean equals(Object o)` pe error "default method equals in interface Named overrides a member of java.lang.Object". Wajah: class wins rule (neeche) ki wajah se `Object` ka version hamesha jeetega, toh aisa default kabhi chalega hi nahi. `equals`, `hashCode`, `toString` ko interface mein **abstract** redeclare kar sakte ho (documentation ke liye), default nahi.
- Interface methods `final`, `protected` ya `synchronized` nahi ho sakte, toh default method hamesha override ho sakta hai.

::: warn
**Constant interface antipattern**: sirf constants rakhne ke liye interface banana aur classes se use `implement` karwana (taaki constants bina prefix ke use ho sakein). Isse constants class ke public API ka hissa ban jaate hain aur hamesha ke liye wahan atak jaate hain. Constants ke liye `final class` with `private` constructor, ya `enum` lo, aur `import static` karo.
:::

### Functional interfaces aur `@FunctionalInterface`

Jis interface mein **exactly ek abstract method** ho, wo functional interface hai, aur lambda ya method reference uska target ban sakta hai. Default, static aur private methods count nahi hote. `Object` ke public methods ko abstract redeclare karna bhi count nahi hota: isiliye `Comparator` mein `compare` aur `equals` dono abstract dikhte hain, phir bhi wo functional interface hai.

`@FunctionalInterface` optional hai (bina iske bhi lambda chalega), par lagana chahiye: koi doosra abstract method jod de toh compiler turant bolega "Unexpected @FunctionalInterface annotation ... multiple non-overriding abstract methods found in interface Calc". `Runnable`, `Callable`, `Comparator` aur `java.util.function` ke saare interfaces pe ye laga hai.

```java
public class FunctionalDemo {
    @FunctionalInterface
    interface Discount {
        long apply(long paise);                               // the single abstract method

        default Discount andThen(Discount next) { return p -> next.apply(apply(p)); }
        static Discount flat(long off) { return p -> Math.max(0, p - off); }
        boolean equals(Object o);                             // Object's public method: does not count
    }

    public static void main(String[] args) {
        Discount tenPercent = p -> p * 90 / 100;
        Discount combo = tenPercent.andThen(Discount.flat(500));
        System.out.println(combo.apply(10_000));              // 8500
    }
}
```

Lambdas, built-in functional interfaces aur method references [chapter 11](#/topic/java-11) mein detail mein hain. Note: abstract class kabhi lambda ka target nahi ban sakti, chahe usme ek hi abstract method ho.

### Diamond problem: Java ke teen rules

Classes mein multiple inheritance Java isliye nahi deta kyunki do parents ki **state** aur constructors ko merge karna gadbad hai (C++ ka "deadly diamond"). Interfaces ke paas state nahi hai, par Java 8 ke baad behaviour (default methods) hai. Toh agar do interfaces same default method dein, kaunsa chalega? Java ke teen rules, isi order mein:

1. **Class wins.** Superclass chain mein kahin bhi us method ka declaration hai (concrete ya abstract), toh wo interface ke default se jeetta hai.
2. **More specific interface wins.** `B extends A` aur dono ne default diya, toh `B` ka (wo `A` ko override kar chuka hai).
3. **Warna conflict**: class ko khud override karna padega. Kisi ek parent ka version chahiye toh `X.super.method()`.

```java
public class DiamondRules {
    interface Camera { default String click() { return "Camera"; } }
    interface Phone  { default String click() { return "Phone"; } }

    // Rule 1: class wins
    static class Device { public String click() { return "Device"; } }
    static class SmartPhone extends Device implements Camera, Phone { }

    // Rule 2: the more specific interface wins
    interface ProCamera extends Camera { @Override default String click() { return "ProCamera"; } }
    static class Dslr implements Camera, ProCamera { }

    // Rule 3: unrelated defaults clash, so the class must override (and may delegate with X.super)
    static class CameraPhone implements Camera, Phone {
        @Override
        public String click() { return Camera.super.click() + "+" + Phone.super.click(); }
    }

    public static void main(String[] args) {
        System.out.println(new SmartPhone().click());     // Device
        System.out.println(new Dslr().click());           // ProCamera
        System.out.println(new CameraPhone().click());    // Camera+Phone
    }
}
```

Override na karo toh:

```java nocheck
class CameraPhone implements Camera, Phone { }
// error: types Camera and Phone are incompatible;
//   class CameraPhone inherits unrelated defaults for click() from types Camera and Phone

interface Scanner { String click(); }                 // abstract, unrelated to Camera
class Kiosk implements Camera, Scanner { }
// error: Kiosk is not abstract and does not override abstract method click() in Scanner
```

Doosre case mein ek interface default de raha hai aur doosra unrelated interface wahi method abstract maang raha hai: Java default ko chupchaap jeetne nahi deta, decision tumhara. Aur `X.super.m()` sirf **direct** superinterface ke liye likh sakte ho, grandparent ke liye nahi.

## Sealed classes aur interfaces (Java 17)

`final` bolta hai "koi extend nahi karega", normal class bolti hai "koi bhi extend kare". **Sealed** (Java 17, JEP 409) beech ka raasta hai: "sirf ye listed types extend/implement kar sakte hain."

- `sealed interface Payment permits Upi, Card, Wallet {}`. Subclasses same file mein hon toh `permits` chhod sakte ho, compiler khud infer karta hai.
- Har permitted subclass ko teen mein se ek modifier chahiye: **`final`** (yahin ruko), **`sealed`** (aage bhi limited list), ya **`non-sealed`** (yahan se hierarchy phir open). Kuch nahi likha toh error "sealed, non-sealed or final modifiers expected". Records implicitly `final` hain, toh unhe kuch likhna nahi padta.
- Permitted subclasses same module mein hon (unnamed module ho toh same package mein), aur sealed type ko **directly** extend karein.

Asli fayda Java 21 mein aaya: **pattern matching for `switch`** (JEP 441) aur **record patterns** (JEP 440). Compiler ko pata hai ki `Payment` ke sirf teen roop hain, toh `switch` **exhaustive** hai aur `default` ki zaroorat nahi:

```java
public class SealedDemo {
    sealed interface Payment permits Upi, Card, Wallet {}
    record Upi(String vpa) implements Payment {}                        // records are implicitly final
    record Card(String last4, boolean international) implements Payment {}
    static non-sealed class Wallet implements Payment {}                // reopened: anyone may extend Wallet
    static final class PromoWallet extends Wallet {}

    static String fee(Payment p) {
        return switch (p) {                                             // no default: all cases are known
            case Upi u -> "0 for " + u.vpa();
            case Card(String last4, boolean intl) when intl -> "3.5% on *" + last4;
            case Card c -> "2% on *" + c.last4();
            case Wallet w -> "1% (" + w.getClass().getSimpleName() + ")";
        };
    }

    public static void main(String[] args) {
        System.out.println(fee(new Upi("asha@upi")));        // 0 for asha@upi
        System.out.println(fee(new Card("4242", true)));     // 3.5% on *4242
        System.out.println(fee(new Card("1111", false)));    // 2% on *1111
        System.out.println(fee(new PromoWallet()));          // 1% (PromoWallet)
    }
}
```

Kal koi `record NetBanking(...) implements Payment` jode (aur `permits` mein daale), toh har aisa `switch` compile hona band ho jaayega jab tak naya case handle na ho: error "the switch expression does not cover all possible input values". Ye feature hai: compiler tumhe har us jagah le jaata hai jahan naya case sochna hai. Isiliye sealed hierarchies ke switch mein `default` mat lagao, warna ye check kho doge. Records, sealed types aur patterns ka poora picture [chapter 13](#/topic/java-13) mein.

## Interface ya abstract class? Decision table

| | Interface | Abstract class |
|---|---|---|
| Instance state (fields) | ✗ sirf `public static final` constants | ✓ koi bhi fields |
| Constructor | ✗ | ✓ (subclass `super(...)` se call karti hai) |
| Kitne parents? | Class kai interfaces implement kar sakti hai; interface kai interfaces extend kar sakta hai | Sirf ek class extend ho sakti hai |
| Method access | `public` (abstract/default/static) ya `private` | Koi bhi: `public`, `protected`, package-private, `private` |
| `final` methods (template method lock) | ✗ | ✓ |
| Lambda target | ✓ agar ek hi abstract method | ✗ kabhi nahi |
| Naya method jodna (evolution) | `default` jodo toh purane implementers compile hote rehte hain; abstract jodo toh sab toot-te hain | Concrete method jodna safe; abstract jodo toh saari subclasses toot-ti hain |
| Relationship | "can do" (capability): `Comparable`, `AutoCloseable` | "is a" (shared base): `AbstractList`, `HttpServlet` |
| `sealed` ho sakta hai? | ✓ | ✓ |

**Modern guidance:**

- **Type define karne ke liye interface pehli choice.** Ek class kai interfaces implement kar sakti hai, toh existing class ko naya capability dena aasaan hai (`implements Comparable<Order>`), aur testing mein mock/fake banana trivial hai.
- **Abstract class tab, jab sach mein state ya constructor logic share karna ho**, ya template method ka flow `final` karke lock karna ho.
- **Dono saath mein: skeletal implementation.** JDK ka pattern: `List` interface (type) + `AbstractList` abstract class (common code). Users `List` pe program karte hain, implementers chahein toh `AbstractList` extend karke 2 methods likh dete hain. `Map`/`AbstractMap`, `Collection`/`AbstractCollection` bhi aise hi hain.
- **Code reuse ke liye inheritance se pehle composition socho.** Sirf code share karne ke liye `extends` karoge toh parent ki har implementation detail (aur har future change) child pe aa jaayegi. Ye [LLD track](#/track/lld) ka "composition over inheritance" wala topic hai.

Default methods ka risk: naya default un implementations ke invariants nahi jaanta jo pehle se exist karti hain. Effective Java ka example: Java 8 ka `Collection.removeIf` default Apache Commons ke `SynchronizedCollection` ka lock nahi leta tha, toh us wrapper pe wo call thread-safe nahi rahi. Published interface mein default jodne se pehle existing implementations ke baare mein socho.

### Spring connection: interface pe inject karo, proxies samjho

Spring mein `@Autowired PaymentGateway gateway` (interface type) kyun likhte hain, `UpiGateway` kyun nahi?

- **Loose coupling aur testing**: service ko sirf contract pata hai. Test mein Mockito mock ya fake de do, prod mein real bean.
- **Multiple implementations**: `@Primary` / `@Qualifier` se ek chuno, ya `List<PaymentGateway>` / `Map<String, PaymentGateway>` (bean name → bean) inject karke strategy pattern bana lo.
- **Proxies**: `@Transactional`, `@Cacheable`, `@Async` jaise features Spring tumhare bean ke aage ek **proxy** khada karke deta hai. Proxy ke do tareeke hain, aur dono ki limitations seedha is chapter ke rules se aati hain.

JDK dynamic proxy bina Spring ke dekh sakte ho:

```java
import java.lang.reflect.*;

public class ProxyDemo {
    interface OrderService { String place(String item); }

    static class OrderServiceImpl implements OrderService {
        @Override public String place(String item) { return "placed " + item; }
    }

    public static void main(String[] args) {
        OrderService target = new OrderServiceImpl();
        InvocationHandler handler = (proxy, method, methodArgs) -> {
            System.out.println("begin tx: " + method.getName());         // what transactional advice does
            Object result = method.invoke(target, methodArgs);
            System.out.println("commit tx");
            return result;
        };
        OrderService proxy = (OrderService) Proxy.newProxyInstance(
                OrderService.class.getClassLoader(), new Class<?>[] {OrderService.class}, handler);

        System.out.println(proxy.place("book"));          // begin tx: place / commit tx / placed book
        System.out.println(proxy instanceof OrderService);       // true
        System.out.println(proxy instanceof OrderServiceImpl);   // false: it only implements the interface
        System.out.println(proxy.getClass().getSimpleName());    // $Proxy0
    }
}
```

| | JDK dynamic proxy | CGLIB proxy |
|---|---|---|
| Kaise banta hai | Runtime pe nayi class jo target ke **interfaces implement** karti hai | Runtime pe target class ki **subclass**, jo methods override karti hai |
| Zaroorat | Bean kam se kam ek interface implement kare | Class `final` na ho; jin methods pe advice chahiye wo `final`/`private` na hon |
| Proxy ka type | Sirf interface; concrete class type se inject karoge toh `BeanNotOfRequiredTypeException` | Target class ka subtype, toh class type se inject chal jaata hai |
| Spring mein default | Plain Spring Framework (`proxyTargetClass = false`) jab interface ho | **Spring Boot 2.0 se default** (`spring.aop.proxy-target-class=true`), interface ho tab bhi |

CGLIB subclassing hai, toh overriding ke rules seedhe laagu hote hain:

- **`final` class**: subclass ban hi nahi sakti, toh startup pe proxy creation fail ("Could not generate CGLIB subclass ..."). Fix: class ko non-final karo, ya bean interface implement karta ho toh JDK proxies use karo (`spring.aop.proxy-target-class=false`).
- **`final` method**: override nahi ho sakta, toh us method pe advice **chupchaap skip** ho jaati hai (bas ek log line aati hai). Upar se, call proxy object pe hi chal jaati hai jiske injected fields set nahi hote, toh NPE bhi aa sakta hai. `@Transactional` method ko kabhi `final` mat banao.
- **`private` method**: subclass ko dikhta hi nahi, toh `@Transactional private void x()` ka koi asar nahi.
- **Self-invocation**: bean ke andar `this.otherMethod()` proxy ko bypass karta hai, toh wahan bhi advice nahi lagti. Ye aur proxies ki baaki detail [Spring AOP chapter](#/topic/spring-05) mein.

Bonus: `interface UserRepository extends JpaRepository<User, Long>` ka implementation tumne kabhi nahi likha. Spring Data startup pe us interface ka JDK dynamic proxy banata hai jo calls ko `SimpleJpaRepository` aur generated queries tak forward karta hai. Interfaces + proxies ka isse achha example nahi milega.

## Marker interfaces vs annotations

**Marker interface** mein koi method nahi hota; wo bas ek type tag hai jise JVM ya library `instanceof` se check karti hai:

- **`Serializable`**: `ObjectOutputStream` sirf inhe serialize karta hai, baaki pe `NotSerializableException`.
- **`Cloneable`**: `Object.clone()` ka behaviour on karta hai ([chapter 3](#/topic/java-03) mein dekha ki ye design kyun broken maana jaata hai).
- **`RandomAccess`**: `ArrayList` jaisi lists ke liye "index se access O(1) hai". `Collections.binarySearch` jaise algorithms isko check karke index-based ya iterator-based raasta chunte hain.

```java
import java.io.*;
import java.util.*;

public class MarkerDemo {
    static class Plain { int x = 1; }
    static class Dto implements Serializable { int x = 1; }

    static void write(Object o) {
        try (ObjectOutputStream out = new ObjectOutputStream(OutputStream.nullOutputStream())) {
            out.writeObject(o);
            System.out.println("ok: " + o.getClass().getSimpleName());
        } catch (NotSerializableException e) {
            System.out.println("NotSerializableException: " + e.getMessage());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public static void main(String[] args) {
        write(new Dto());                                               // ok: Dto
        write(new Plain());                                             // NotSerializableException: MarkerDemo$Plain
        System.out.println(new ArrayList<>() instanceof RandomAccess);  // true
        System.out.println(new LinkedList<>() instanceof RandomAccess); // false
    }
}
```

Annotations (`@FunctionalInterface`, `@Entity`, `@Component`) bhi marker ka kaam karti hain. Kaunsa kab?

| | Marker interface | Marker annotation |
|---|---|---|
| Naya **type** banta hai? | Haan: method parameter `Serializable` le sakta hai, galat object compile time pe pakda jaata hai | Nahi, check runtime pe reflection se |
| Kahan lag sakta hai | Sirf classes/interfaces | Methods, fields, parameters, packages bhi |
| Extra data | Nahi | Attributes (`@Table(name = "orders")`) |
| Inherit hota hai | Haan, saari subclasses pe | Class annotation tabhi jab `@Inherited` ho |

Rule of thumb: marker ka matlab "ye object X type ka hai" aur tum use method parameters mein use karoge, toh interface. Framework metadata (scanning, config) ke liye annotation. (Irony: `ObjectOutputStream.writeObject` `Object` leta hai, `Serializable` nahi, toh ye compile-time fayda JDK ne khud gawa diya.)

## `instanceof`, casting aur pattern matching

- **Upcast** (`Dog` → `Animal`) implicit aur hamesha safe.
- **Downcast** (`Animal` → `Dog`) explicit, aur JVM runtime pe check karta hai. Object sach mein `Dog` nahi hai toh `ClassCastException`.
- Compiler sirf **impossible** casts reject karta hai: `(String) someInteger` pe error "incompatible types: Integer cannot be converted to String", kyunki dono unrelated classes hain. Non-final class ko kisi bhi interface mein cast karna compile ho jaata hai (koi subclass us interface ko implement kar sakti hai), par **final** class ke saath nahi: `(Runnable) someInteger` compile error hai, kyunki `Integer` final hai aur `Runnable` implement nahi karta.
- `null instanceof X` hamesha `false`. `null` ko cast karna safe hai.

**Pattern matching for `instanceof`** (Java 16, JEP 394) check, cast aur naya variable ek saath deta hai. Variable ka scope **flow-sensitive** hai: wahan tak jahan compiler ko pakka pata hai ki match hua.

```java
public class CastDemo {
    sealed interface Shape permits Circle, Rect {}
    record Circle(double r) implements Shape {}
    record Rect(double w, double h) implements Shape {}

    static String describe(Object o) {
        if (o instanceof String s && !s.isBlank()) return "text of length " + s.length();   // s usable after &&
        if (!(o instanceof Shape shape)) return "unknown: " + o;      // shape is in scope after this if
        if (shape instanceof Rect(double w, double h) && w == h) return "square " + w;   // record pattern, Java 21
        return "shape " + shape;
    }

    public static void main(String[] args) {
        System.out.println(describe("hello"));           // text of length 5
        System.out.println(describe(new Rect(2, 2)));    // square 2.0
        System.out.println(describe(new Circle(1)));     // shape Circle[r=1.0]
        System.out.println(describe(null));              // unknown: null

        Object o = Integer.valueOf(42);
        Number n = (Number) o;                           // fine: an Integer IS-A Number
        try {
            String s = (String) o;                       // compiles (Object -> String), fails at runtime
        } catch (ClassCastException e) {
            System.out.println(e.getMessage());
            // class java.lang.Integer cannot be cast to class java.lang.String (java.lang.Integer and
            // java.lang.String are in module java.base of loader 'bootstrap')
        }
        System.out.println(n);                           // 42
    }
}
```

Code mein bahut saare `instanceof` checks ek type hierarchy pe chal rahe hon, toh ruk ke socho: ya toh ye behaviour polymorphic method mein jaana chahiye (har subclass apna version de), ya hierarchy sealed karke exhaustive `switch` lagao. Primitive types ke patterns (`o instanceof int i`) JDK 25 mein abhi **preview** hain; `--enable-preview` ke bina compiler "primitive patterns are a preview feature" bolta hai.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: constructor se overridable method

```java
public class OTrap1 {
    static class Base {
        Base() { init(); }
        void init() { System.out.println("Base.init"); }
    }

    static class Child extends Base {
        private String name = "child";
        private int count = 5;

        Child() { System.out.println("Child() name=" + name + " count=" + count); }

        @Override
        void init() { System.out.println("Child.init name=" + name + " count=" + count); }
    }

    public static void main(String[] args) {
        new Child();
    }
}
```

**Answer: `Child.init name=null count=0`, phir `Child() name=child count=5`.** `new Child()` pehle `Base()` chalata hai, jo `init()` call karta hai. Dynamic dispatch object ke type (`Child`) pe jaata hai, par `Child` ke field initialisers abhi chale hi nahi, toh default values dikhti hain. `super()` khatam hone ke baad hi `name = "child"` aur `count = 5` assign hote hain.

### Trap 2: overload aur override ek saath

```java
public class OTrap2 {
    static class Printer {
        String print(Object o) { return "Printer.Object"; }
    }

    static class FancyPrinter extends Printer {
        @Override String print(Object o) { return "Fancy.Object"; }
        String print(String s) { return "Fancy.String"; }
    }

    public static void main(String[] args) {
        Printer p = new FancyPrinter();
        FancyPrinter f = new FancyPrinter();
        System.out.println(p.print("hi"));
        System.out.println(f.print("hi"));
        System.out.println(f.print((Object) "hi"));
    }
}
```

**Answer: `Fancy.Object`, `Fancy.String`, `Fancy.Object`.** `p` ka static type `Printer` hai, jisme sirf `print(Object)` hai, toh compiler ne wahi signature chuna. Runtime pe us signature ka override `FancyPrinter` mein mila. `print(String)` ek naya overload hai jo sirf `FancyPrinter` type ke reference se dikhta hai.

### Trap 3: private method "override"

```java
public class OTrap3 {
    static class Parent {
        private String id() { return "Parent"; }
        static String kind() { return "Parent.kind"; }
        String show() { return id() + " " + kind(); }
    }

    static class Child extends Parent {
        String id() { return "Child"; }                 // a brand new method, not an override
        static String kind() { return "Child.kind"; }   // hides, does not override
    }

    public static void main(String[] args) {
        System.out.println(new Child().show());
        System.out.println(new Child().id());
    }
}
```

**Answer: `Parent Parent.kind`, phir `Child`.** `private` method inherit hi nahi hota, toh `Child.id()` uska override nahi, ek alag method hai. `Parent.show()` ke andar `id()` hamesha Parent ka private version call karta hai. `kind()` static hai, `Parent` ke code mein `Parent.kind()` hi bind hua. `Child.id()` pe `@Override` lagate toh compile error milta.

### Trap 4: `List.remove(int)` vs `remove(Object)`

```java
import java.util.*;

public class OTrap4 {
    public static void main(String[] args) {
        List<Integer> nums = new ArrayList<>(List.of(5, 10, 1, 7));
        nums.remove(1);
        System.out.println(nums);

        Collection<Integer> c = nums;
        c.remove(1);
        System.out.println(nums);

        nums.remove(Integer.valueOf(7));
        System.out.println(nums);
    }
}
```

**Answer: `[5, 1, 7]`, `[5, 7]`, `[5]`.** `List` mein do overloads hain: `remove(int index)` aur `remove(Object o)`. `remove(1)` phase 1 mein hi `remove(int)` se match ho gaya (bina boxing), toh **index 1** (value 10) hata. `Collection` mein sirf `remove(Object)` hai, toh wahan `1` box hokar **value 1** hata. Same object, alag static type, alag method. Value hatani ho toh `Integer.valueOf(x)` likho.

### Trap 5: diamond jo compile ho jaata hai

```java
public class OTrap5 {
    interface Walker  { default String move() { return "walk"; } }
    interface Swimmer extends Walker { }
    interface Flyer   extends Walker { default String move() { return "fly"; } }

    static class Duck implements Swimmer, Flyer { }

    public static void main(String[] args) {
        System.out.println(new Duck().move());
    }
}
```

**Answer: compile hota hai aur `fly` print karta hai.** `Swimmer` ke paas apna koi `move` nahi, wo sirf `Walker` ka default inherit karta hai. `Flyer` ne `Walker.move` override kar diya, toh wo zyada specific hai (rule 2). Conflict tabhi hota jab `Swimmer` bhi apna alag default deta.

### Trap 6: abstract class ka object?

```java
public class OTrap6 {
    static abstract class Shape {
        Shape() { System.out.println("Shape() for " + getClass().getName()); }
        abstract double area();
    }

    public static void main(String[] args) {
        Shape s = new Shape() {
            @Override double area() { return 4.0; }
        };
        System.out.println(s.area());
    }
}
```

**Answer: compile hota hai. Output `Shape() for OTrap6$1`, phir `4.0`.** `new Shape() { ... }` abstract class ka object nahi, uski ek anonymous concrete subclass (`OTrap6$1`) ka object hai. Abstract class ka constructor bhi chala, kyunki har subclass ka constructor `super()` call karta hai.

### Trap 7: widening, boxing, varargs ek saath

```java
public class OTrap7 {
    static String f(int x)     { return "int"; }
    static String f(long x)    { return "long"; }
    static String f(Integer x) { return "Integer"; }
    static String f(Object x)  { return "Object"; }
    static String f(int... x)  { return "varargs"; }

    public static void main(String[] args) {
        byte b = 1;
        char c = 'A';
        long l = 1;
        Integer boxed = 1;
        System.out.println(f(b) + " " + f(c) + " " + f(l) + " " + f(boxed) + " " + f(2.0) + " " + f());
    }
}
```

**Answer: `int int long Integer Object varargs`.** `byte` aur `char` phase 1 mein widen hokar `int` aur `long` dono se match karte hain; `int` narrower hai, toh wo jeeta. `Integer boxed` phase 1 mein hi `f(Integer)` aur `f(Object)` dono se match karta hai (unboxing ki zaroorat nahi); `Integer` zyada specific. `2.0` (double) kisi primitive overload mein fit nahi, phase 2 mein `Double` banke `Object` mein gaya. `f()` sirf varargs se match hota hai.

### Trap 8: kaunsi line compile nahi hogi?

```java nocheck
public class OTrap8 {
    static class Animal {}
    static class Dog extends Animal {}
    static final class Cat extends Animal {}

    public static void main(String[] args) {
        Animal a = new Dog();
        Runnable r1 = (Runnable) a;           // line A
        Runnable r2 = (Runnable) new Cat();   // line B
        Cat c = (Cat) a;                      // line C
    }
}
```

**Answer: sirf line B compile nahi hoti: "incompatible types: Cat cannot be converted to Runnable".** `Cat` final hai aur `Runnable` implement nahi karta, toh koi bhi `Cat` object kabhi `Runnable` ho hi nahi sakta. Line A compile hoti hai kyunki `Animal` final nahi hai: kisi subclass ka `Runnable` implement karna possible hai. Line C bhi compile hoti hai (`Cat` `Animal` ka subtype hai). Line B hata do, toh runtime pe line A pe hi `ClassCastException` aayega, kyunki `Dog` `Runnable` nahi hai.

::: card
@q Interface aur abstract class mein main farak kya hai?
@a Abstract class mein instance state, constructors, `protected`/`final` methods ho sakte hain, par class sirf ek hi class extend kar sakti hai. Interface mein state nahi (sirf `public static final` constants), constructor nahi, methods `public` ya `private`, par ek class kai interfaces implement kar sakti hai aur functional interface lambda target ban sakta hai. Interface "can do" capability ke liye, abstract class jab state/constructor logic share karna ho ya template method `final` karna ho.
:::

::: card
@q Abstract class ka constructor kyun hota hai jab object hi nahi ban sakta?
@a Object subclass ka banta hai, par uske andar parent ka hissa bhi hota hai jise initialise karna hai. Har subclass constructor pehle `super(...)` call karta hai, toh abstract class ka constructor common fields set karta hai aur invariants (jaise null check) enforce karta hai. Anonymous subclass bhi isi constructor ko call karti hai.
:::

::: card
@q Java 8 mein default methods kyun laaye gaye?
@a Interface evolution ke liye. `Collection.stream()`, `removeIf`, `Iterable.forEach`, `List.sort` jaise methods existing interfaces mein jodne the. Abstract method jodte toh har existing implementation (library ho ya tumhari) compile hona band kar deti. Default method body ke saath aata hai, toh purani classes ko implementation free mein mil gaya aur wo chahein toh override kar sakti hain.
:::

::: card
@q Default methods ke saath diamond problem Java kaise solve karta hai?
@a Teen rules, order mein. 1: class wins, superclass chain mein method ka declaration hai toh wahi. 2: more specific interface wins, `B extends A` hai toh B ka default. 3: warna compile error ("inherits unrelated defaults"), class ko override karna padega, aur chahe toh `A.super.method()` se kisi ek parent ka version call kar sakti hai. `X.super` sirf direct superinterface ke liye.
:::

::: card
@q Overloading aur overriding mein farak?
@a Overloading: same naam, alag parameters; compile time pe arguments ke static type se resolve, return type ya access se koi lena dena nahi. Overriding: same signature subclass mein; runtime pe object ke actual type se dynamic dispatch (vtable). Mix mein compiler pehle static type se signature chunta hai, phir JVM us signature ka override object ke type se chunta hai.
:::

::: card
@q Overriding ke rules kya hain?
@a Same naam aur parameter types. Return type same ya covariant (subtype, sirf references). Access same ya wider, narrower nahi. Checked exceptions same, narrower ya bilkul nahi; naya ya broader nahi, unchecked pe koi rok nahi. `final`, `static` aur `private` methods override nahi hote (static hide hota hai, private inherit hi nahi hota). `@Override` lagao taaki compiler verify kare.
:::

::: card
@q Kya static ya private methods override ho sakte hain?
@a Nahi. Static methods class ke hain, compile time pe reference type se bind hote hain; subclass mein same signature ka static method parent wale ko **hide** karta hai. Private methods inherit hi nahi hote, toh subclass mein same naam ka method bilkul alag method hai aur parent ke code se kabhi call nahi hoga. Dono pe `@Override` compile error dega.
:::

::: card
@q Kya fields polymorphic hote hain?
@a Nahi. Field access compile time pe reference ke static type se resolve hota hai. Child mein same naam ka field parent wale ko hide karta hai, aur object mein dono fields alag alag rehte hain: `Parent p = new Child(); p.name` parent wala deta hai. Isliye fields private rakho aur overridable getters se padho.
:::

::: card
@q Overload resolution ke phases kya hain?
@a Phase 1: bina boxing aur varargs, sirf exact aur widening. Phase 2: boxing/unboxing allowed. Phase 3: varargs. Pehle phase mein match mila toh wahin ruk jaata hai, aur multiple matches mein most specific jeetta hai, warna "ambiguous" error. Isliye `m(long)` vs `m(Integer)` mein `m(5)` long chunta hai. Widening ke baad boxing nahi hota (`int` → `Long` fail), boxing ke baad reference widening hota hai (`int` → `Integer` → `Object`).
:::

::: card
@q Functional interface kya hai? @FunctionalInterface zaroori hai?
@a Jis interface mein exactly ek abstract method ho; default, static, private methods aur `Object` ke public methods ki abstract redeclaration count nahi hoti (isliye `Comparator` functional hai). Lambda aur method reference iska target ban sakte hain. Annotation optional hai, par lagao: koi doosra abstract method jode toh compiler error deta hai. Abstract class kabhi lambda target nahi hoti.
:::

::: card
@q Interface ka default method equals/hashCode/toString kyun nahi de sakta?
@a Class wins rule ki wajah se. Har class `Object` extend karti hai, aur `Object` ka `equals`/`hashCode`/`toString` hamesha interface default se jeetega, toh aisa default kabhi chalega hi nahi. Java ise compile error bana deta hai. Interface inhe abstract redeclare kar sakta hai (contract document karne ke liye), default nahi.
:::

::: card
@q Sealed classes kya hain aur kyun use karein?
@a Java 17 (JEP 409): `sealed` class/interface `permits` se batata hai ki sirf kaun extend kar sakta hai. Har permitted subclass `final`, `sealed` ya `non-sealed` honi chahiye (records implicitly final). Fayda: domain model closed rehta hai, aur Java 21 ke pattern matching `switch` mein compiler exhaustiveness check karta hai, `default` ki zaroorat nahi. Naya subtype jodo toh har incomplete switch compile error deta hai.
:::

::: card
@q Constructor se overridable method call karna kyun khatarnak hai?
@a Parent constructor child ke field initialisers se pehle chalta hai. Dynamic dispatch child ka override call karega, jo aise object pe chalega jiske fields abhi `null`/`0` hain, toh NPE ya galat state. Constructor se sirf `private`, `static` ya `final` methods call karo, ya initialisation alag factory/init step mein karo.
:::

::: card
@q JDK dynamic proxy aur CGLIB proxy mein kya farak hai?
@a JDK proxy runtime pe ek class banata hai jo target ke interfaces implement karti hai, toh bean ko interface chahiye aur proxy concrete class type ka nahi hota (class type se inject karo toh `BeanNotOfRequiredTypeException`). CGLIB target class ki subclass banata hai, toh `final` class proxy nahi hoti aur `final`/`private` methods pe advice nahi lagti. Spring Boot 2.0 se default CGLIB hai (`spring.aop.proxy-target-class=true`).
:::

::: card
@q Spring mein beans ko interface type se inject kyun karte hain?
@a Loose coupling: caller sirf contract jaanta hai, implementation badal sakte ho. Testing: mock ya fake aasani se. Multiple implementations: `@Qualifier`/`@Primary` ya `List<Interface>`/`Map<String, Interface>` inject karke strategy pattern. Aur JDK dynamic proxies (jaise Spring Data repositories) sirf interface type ke hote hain, toh interface pe inject karna har proxy type ke saath chalta hai.
:::

::: card
@q @Transactional method final ho toh kya hota hai?
@a CGLIB proxy subclass hai aur `final` method override nahi kar sakti, toh transaction advice chupchaap skip ho jaati hai, koi startup error nahi, bas log line. Call proxy object pe hi chalti hai jiske injected fields null hote hain, toh NPE bhi aa sakta hai. Class hi `final` ho toh CGLIB proxy banta hi nahi. `private` methods aur self-invocation (`this.x()`) pe bhi advice nahi lagti.
:::

::: card
@q Marker interface kya hai? Annotation se kab behtar hai?
@a Bina methods ka interface jo type tag ka kaam karta hai: `Serializable`, `Cloneable`, `RandomAccess`. Fayda: ye ek type define karta hai, toh method parameter mein use karke galat object compile time pe pakad sakte ho, aur `instanceof` check sasta hai. Annotations flexible hain: methods/fields pe lag sakti hain aur attributes rakh sakti hain, framework metadata ke liye wahi behtar. "Ye object X type ka hai" bolna ho toh interface.
:::

::: card
@q ClassCastException kab aata hai, aur compiler kaunse casts pakadta hai?
@a Downcast runtime pe check hota hai; object us type ka nahi toh `ClassCastException`. Compiler sirf impossible casts reject karta hai: unrelated classes (`(String) integerRef`) ya final class ko aise interface mein jo wo implement nahi karti (`(Runnable) integerRef`). Non-final class se interface cast compile ho jaata hai. Pattern matching `instanceof` (Java 16) check aur cast ek saath karke CCE ka risk hata deta hai.
:::

::: card
@q Interface ke static methods inherit hote hain?
@a Nahi. Implementing class ya sub-interface ke naam se call nahi kar sakte (`ArrayList.of()` "cannot find symbol"), aur instance reference se call karne pe "illegal static interface method call". Hamesha interface ke naam se: `List.of()`, `Comparator.naturalOrder()`. Interface ke constants (fields) inherit hote hain, static methods nahi.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q1 {
    static String m(long x)    { return "long"; }
    static String m(Integer x) { return "Integer"; }
    static String m(int... x)  { return "varargs"; }

    public static void main(String[] args) {
        System.out.println(m(5));
    }
}
```
@options
- long
- Integer
- varargs
- Compile error: ambiguous
@answer 1
@explain Overload resolution phase 1 mein boxing aur varargs allowed nahi, sirf widening. `int` → `long` widening se match mil gaya, toh compiler `Integer` aur varargs tak pahunchta hi nahi.
:::

::: quiz
@q Java 25 mein interface ke andar inme se kya allowed hai?
@options
- `protected` method
- Instance field jo har object ka alag ho
- `private` method jo default methods share karein
- Constructor
@answer 3
@explain Java 9 se interfaces mein `private` (instance aur static) methods allowed hain, taaki default methods common code share kar sakein. Fields hamesha `public static final` hote hain, constructor aur `protected` methods allowed nahi.
:::

::: quiz
@q `class C implements A, B {}` jahan `A` aur `B` dono unrelated interfaces `default String hello()` dete hain, aur `C` override nahi karti. Kya hoga?
@options
- `A` ka version chalega, kyunki wo pehle likha hai
- `B` ka version chalega
- Compile error: C inherits unrelated defaults for hello()
- Runtime pe `AbstractMethodError`
@answer 3
@explain Na class wins lagta hai na more specific interface, toh Java decision tumpe chhodta hai. `C` ko `hello()` override karna padega, aur chahe toh `A.super.hello()` call kar sakti hai.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q4 {
    static class Parent { String name = "parent"; String getName() { return name; } }
    static class Child extends Parent { String name = "child"; @Override String getName() { return name; } }

    public static void main(String[] args) {
        Parent p = new Child();
        System.out.println(p.name + " " + p.getName());
    }
}
```
@options
- child child
- parent parent
- parent child
- child parent
@answer 3
@explain Fields polymorphic nahi hote: `p.name` static type `Parent` ka field padhta hai. Method overridden hai, toh `getName()` runtime pe `Child` ka chalta hai jo `Child.name` lautata hai.
:::

::: quiz
@q Parent method `void read() throws IOException` hai. Inme se kaunsa override compile hoga?
@options
- `void read() throws Exception`
- `void read() throws FileNotFoundException`
- `private void read()`
- `int read()`
@answer 2
@explain Overriding method same ya narrower checked exception phenk sakta hai; `FileNotFoundException` `IOException` ki subclass hai. `Exception` broader hai, `private` access narrow karta hai, aur primitive return type badalna allowed nahi.
:::

::: quiz
@q Sealed interface ki permitted subclass ke liye kaunsa modifier zaroori hai?
@options
- Sirf `final`
- `final`, `sealed` ya `non-sealed` mein se ek (records implicitly final hain)
- `abstract`
- Koi modifier zaroori nahi
@answer 2
@explain Har permitted subclass ko batana padta hai ki hierarchy aage kaise chalegi: `final` (band), `sealed` (aage bhi limited) ya `non-sealed` (open). Records aur enums ke liye ye implicit hai.
:::

::: quiz
@q Spring Boot app mein ek `@Service` class ka `@Transactional public final void pay()` method hai (default CGLIB proxies). Kya hoga?
@options
- Startup pe compile error
- Transaction normally lagega
- Transaction advice apply nahi hogi, kyunki CGLIB final method override nahi kar sakta
- Spring automatically JDK proxy use karega aur transaction lagega
@answer 3
@explain CGLIB proxy target ki subclass hai jo methods override karke advice jodti hai. `final` method override nahi ho sakta, toh call bina transaction ke chalti hai (aur proxy ke null fields ki wajah se NPE bhi aa sakta hai). Spring sirf log karta hai, fail nahi karta.
:::

::: quiz
@q Inme se kaun valid functional interface hai (lambda ka target ban sakta hai)?
@options
- Abstract class jisme ek hi abstract method hai
- Interface jisme do abstract methods hain
- Interface jisme ek abstract method, do default methods aur `boolean equals(Object o)` ki abstract declaration hai
- Interface jisme sirf default methods hain
@answer 3
@explain Default methods count nahi hote, aur `Object` ke public methods (`equals`) ki abstract redeclaration bhi count nahi hoti, toh sirf ek abstract method bacha. `Comparator` exactly aisa hi hai. Abstract class kabhi lambda target nahi hoti.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class Q9 {
    public static void main(String[] args) {
        List<Integer> list = new ArrayList<>(List.of(3, 10, 1));
        list.remove(1);
        System.out.println(list);
    }
}
```
@options
- [3, 1]
- [3, 10]
- [10, 1]
- Compile error
@answer 1
@explain `remove(1)` phase 1 mein bina boxing `remove(int index)` se match hota hai, toh **index 1** (value 10) hata aur `[3, 1]` bacha. Value 1 hatani ho toh `remove(Integer.valueOf(1))`, jo `remove(Object)` chunta hai.
:::
