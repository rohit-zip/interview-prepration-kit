# Java fundamentals: JDK/JRE/JVM, pass-by-value, static & final

Tum roz Java likhte ho, IntelliJ mein Run dabate ho aur Spring Boot app chal jaati hai. Par interview mein jab koi poochta hai "Java pass-by-value hai ya pass-by-reference?" ya "static method override kyun nahi hota?", toh wahan 4 saal ka experience bhi atak jaata hai, kyunki ye cheezein roz ke kaam mein consciously sochni nahi padti. Is chapter mein wahi basics itne pakke karenge ki koi bhi trick question tumhe hila na sake.

## JDK vs JRE vs JVM

Teen layers socho, ek ke andar doosri:

| Layer | Kya hai | Andar kya hai | Kisko chahiye |
|---|---|---|---|
| **JVM** (Java Virtual Machine) | Ek abstract machine jo bytecode chalati hai | Class loader, bytecode verifier, interpreter, JIT compiler, garbage collector, runtime memory areas | Har Java program ko |
| **JRE** (Java Runtime Environment) | Program **run** karne ka environment | JVM + standard class libraries (`java.base`, `java.sql`, `java.net.http`...) | Sirf chalane wale ko (ab mostly historical concept) |
| **JDK** (Java Development Kit) | Program **banane** ka kit | JRE jaisa runtime + tools: `javac`, `jar`, `jshell`, `javadoc`, `jdeps`, `jlink`, `jcmd`, `jfr` | Developer ko |

Analogy: JVM car ka engine hai, JRE poori chalne layak car hai, aur JDK car + garage ke saare tools.

**Modern reality (Java 11 ke baad):** Oracle aur OpenJDK ne alag JRE download dena band kar diya. Kuch vendors (jaise Eclipse Temurin) abhi bhi JRE-only builds dete hain, par recommended tareeka hai **`jlink`**: Java 9 ke module system (JPMS) ki wajah se tum sirf zaroori modules wala chhota custom runtime bana sakte ho. Docker images ke liye ye bahut kaam ka hai.

```bash
# Which JDK modules does my app actually use?
jdeps --print-module-deps --ignore-missing-deps target/app.jar
# Build a trimmed runtime that contains only those modules
jlink --add-modules java.base,java.logging,java.sql \
      --strip-debug --no-header-files --no-man-pages \
      --output build/runtime
build/runtime/bin/java -jar target/app.jar
```

### Ek .java file ka safar

```mermaid
flowchart LR
    A[Hello.java] -->|javac| B[Hello.class bytecode]
    B -->|java Hello| C[Class loader]
    C --> D[Bytecode verifier]
    D --> E[Interpreter]
    E -->|hot methods| F[JIT compiler]
    F --> G[Native machine code]
```

1. **`javac` compile karta hai**: syntax aur type checks, phir **bytecode** wali `.class` file banti hai. Bytecode kisi CPU ki language nahi, JVM ki instruction set hai. Har class file `CAFEBABE` magic number se shuru hoti hai aur usme class file version hota hai (Java 25 = major version 69). Naye version ki class purane JVM pe chalao toh `UnsupportedClassVersionError` milta hai.
2. **`java Hello`**: JVM start hoti hai, **class loader** class ko lazily (pehli zaroorat pe) load karta hai.
3. **Verifier** check karta hai ki bytecode safe hai (stack misuse, illegal casts nahi).
4. **Interpreter** bytecode ko line by line chalana shuru karta hai, aur saath mein profile karta hai ki kaunse methods "hot" hain.
5. **JIT (Just-In-Time) compiler** hot methods ko native machine code mein compile kar deta hai. HotSpot mein tiered compilation hai: C1 jaldi compile karta hai, C2 aggressive optimisation karta hai. Isliye Java apps "warm up" hone ke baad fast hoti hain.
6. **Garbage collector** heap ke unreachable objects saaf karta rehta hai.

Shortcut: `java Hello.java` seedha source file chala deta hai (Java 11 se single file, Java 22 se multi-file programs bhi). Class loading, JIT aur GC ki details aage ke chapters (java-15, java-16) mein hain.

### Platform independence aur "JVM ek spec hai"

"Write once, run anywhere" ka matlab: **bytecode** platform independent hai. Same `.class` file Windows, Linux, Mac, x86, ARM sab pe chalegi. Par **JVM khud platform dependent hai**: har OS/CPU ke liye alag JVM build hota hai jo bytecode ko us machine ki language mein badalta hai.

JVM ek **specification** hai (JVM Specification + Java Language Specification). Uske kai implementations hain:

| Implementation | Kaun | Khaas baat |
|---|---|---|
| HotSpot | OpenJDK (Oracle JDK, Temurin, Corretto, Zulu, Microsoft Build of OpenJDK, sab isi pe based) | Default, sabse zyada use hone wala |
| Eclipse OpenJ9 | Eclipse Foundation (IBM Semeru) | Kam memory footprint, fast startup |
| GraalVM | Oracle | Graal JIT (Java mein likha compiler) + Native Image (AOT se native binary, bahut fast startup, Spring Boot native images) |

Interview line: "Java is platform independent because of bytecode; the JVM is platform specific."

## `main` method

Classic entry point:

```java
public class Hello {
    public static void main(String[] args) {
        String who = args.length > 0 ? args[0] : "World";
        System.out.println("Hello, " + who);
    }
}
```

| Keyword | Kyun |
|---|---|
| `public` | JVM ka launcher class ke bahar se method call karta hai, toh access chahiye |
| `static` | JVM ko object banaye bina call karna hai. Object banana ho toh constructor ke args kaun dega? |
| `void` | Return value ka koi use nahi. Exit code chahiye toh `System.exit(code)` |
| `main` | Launcher yahi fixed naam dhundhta hai |
| `String[] args` | Command-line arguments. `String... args` bhi valid hai |

### Java 25: compact source files aur instance main methods (JEP 512)

Java 21 se preview mein chal raha feature **Java 25 mein final** ho gaya. Do cheezein milti hain:

**1. Instance main methods.** `main` ab `static` ya `public` hona zaroori nahi, aur `String[] args` bhi optional hai:

```java
class Greeter {
    void main() {
        IO.println("Instance main: no public, no static, no args");
    }
}
```

Launcher pehle `main(String[] args)` dhundhta hai (static ya instance, private nahi hona chahiye). Na mile toh bina parameter wala `main()`. Agar chosen method instance method hai, toh class mein non-private no-arg constructor hona chahiye: launcher pehle object banata hai, phir `main` call karta hai.

**2. Compact source files.** File mein class declaration likhe bina seedha fields aur methods:

```java
// File: Hello.java (no class declaration at all)
String greeting = "Namaste";

void main() {
    List<String> names = List.of("Asha", "Ravi");   // java.base is auto-imported
    for (String name : names) {
        IO.println(greeting + ", " + name);
    }
}
```

- Compiler ek **implicitly declared final class** bana deta hai (naam file ke naam se), unnamed package mein. Doosra code is class ko naam se refer nahi kar sakta.
- Aisi file mein `java.base` module ke saare exported packages automatically import ho jaate hain (jaise `import module java.base;`, JEP 511, ye bhi Java 25 mein final). Isliye `List` bina import ke chal gaya.
- Naya `java.lang.IO` class: `IO.println(...)`, `IO.print(...)`, `IO.readln(prompt)`. Dhyan do: final version mein ye methods automatically static-import **nahi** hote, `IO.println` likhna padta hai.
- Chalao: `java Hello.java`, ya `javac Hello.java` phir `java Hello`.

Ye feature beginners aur chhote scripts ke liye hai. Production code (Spring Boot apps) mein normal classes aur classic `main` hi rahenge. Interview mein agar poocha jaaye "kya `public static void main` ab zaroori nahi?", toh jawab: Java 25 se nahi, par classic signature abhi bhi fully valid hai aur pehle check hota hai.

## Primitive vs reference types

Java mein do tarah ke types hain:

| Primitive | Size | Default (field/array mein) |
|---|---|---|
| `byte` | 8-bit | `0` |
| `short` | 16-bit | `0` |
| `int` | 32-bit | `0` |
| `long` | 64-bit | `0L` |
| `float` | 32-bit | `0.0f` |
| `double` | 64-bit | `0.0` |
| `char` | 16-bit (UTF-16 code unit) | `'\u0000'` |
| `boolean` | JVM-dependent | `false` |

**Reference types**: classes, interfaces, arrays, enums, records. Variable mein object khud nahi, object ka **reference** (pata) hota hai. Default `null`.

Important rule: default values sirf **fields aur array elements** ko milti hain. **Local variables ko koi default nahi milta**, bina assign kiye use karoge toh compile error:

```java nocheck
void demo() {
    int count;
    System.out.println(count); // compile error: variable count might not have been initialized
}
```

```java
public class Defaults {
    static int i;
    static boolean flag;
    static double d;
    static String s;

    public static void main(String[] args) {
        System.out.println(i + " " + flag + " " + d + " " + s); // 0 false 0.0 null
        int[] arr = new int[3];
        System.out.println(java.util.Arrays.toString(arr));     // [0, 0, 0]
    }
}
```

## Stack vs heap basics

- **Stack**: har thread ka apna stack hota hai. Har method call pe ek **stack frame** banta hai jisme us method ke local variables (primitives ki value, objects ke references) hote hain. Method return hua, frame gaya. Bahut deep recursion = `StackOverflowError`.
- **Heap**: saare threads share karte hain. **Saare objects aur arrays** yahin bante hain (`new`). Jin objects tak koi reference nahi pahunchta, unhe GC saaf karta hai. Heap full = `OutOfMemoryError: Java heap space`.
- Object ke fields (primitive bhi) object ke andar heap pe rehte hain, stack pe nahi.

```java
public class Memory {
    static class Point {
        int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }
    }

    public static void main(String[] args) {
        int count = 5;               // primitive: the value sits in main's stack frame
        Point p = new Point(1, 2);   // p (a reference) is on the stack, the Point object is on the heap
        Point q = p;                 // copies the reference, not the object
        q.x = 10;
        System.out.println(count + " " + p.x); // 5 10
    }
}
```

| Stack (frame of `main`) | | Heap |
|---|---|---|
| `count = 5` | | |
| `p = ref#A` | ──► | `Point#A { x = 10, y = 2 }` |
| `q = ref#A` | ──► | (same object #A) |

`p` aur `q` do alag variables hain, par dono ke andar same address hai. Isliye `q.x` badla toh `p.x` bhi badla dikha. (JIT ka escape analysis kabhi kabhi heap allocation hata deta hai, par mental model yahi rakho.)

## Java hamesha pass-by-value hai

Ye line ratt lo: **Java mein method ko jo bhi pass karo, uski copy jaati hai.** Primitive hai toh value ki copy. Reference hai toh **reference ki copy** (address ki copy), object ki copy nahi. Isko "pass-by-value of the reference" kehte hain.

Pass-by-reference (jaise C++ ka `int&`) ka matlab hota hai ki method ka parameter caller ke **variable ka hi doosra naam** ban jaaye. Java mein ye kabhi nahi hota. Teen proofs dekhte hain.

### Proof 1: swap kaam nahi karta

```java
public class SwapDemo {
    static class Dog {
        String name;
        Dog(String name) { this.name = name; }
    }

    static void swap(int a, int b) {
        int temp = a;
        a = b;
        b = temp;
    }

    static void swap(Dog a, Dog b) {
        Dog temp = a;
        a = b;
        b = temp;
        System.out.println("inside swap: a=" + a.name + ", b=" + b.name);
    }

    public static void main(String[] args) {
        int m = 1, n = 2;
        swap(m, n);
        System.out.println("ints after swap: " + m + ", " + n);   // 1, 2

        Dog x = new Dog("Tommy");
        Dog y = new Dog("Bruno");
        swap(x, y);                                                // inside swap: a=Bruno, b=Tommy
        System.out.println("after swap: x=" + x.name + ", y=" + y.name); // x=Tommy, y=Bruno
    }
}
```

`swap(x, y)` ke andar kya hua:

| Stack: `main` | Stack: `swap` (end mein) | Heap |
|---|---|---|
| `x = ref#1` | `a = ref#2` | `Dog#1 { name = "Tommy" }` |
| `y = ref#2` | `b = ref#1` | `Dog#2 { name = "Bruno" }` |

`swap` ne apne **local copies** `a` aur `b` ko ulat diya. `main` ke `x` aur `y` ko kisi ne chhua hi nahi. Agar Java pass-by-reference hota toh `x` aur `y` swap ho jaate.

### Proof 2: field badlo toh dikhta hai, parameter reassign karo toh nahi

```java
public class MutateVsReassign {
    static class Account {
        int balance;
        Account(int balance) { this.balance = balance; }
    }

    static void deposit(Account acc) {
        acc.balance += 100;          // follows the copied reference to the SAME object
    }

    static void replace(Account acc) {
        acc = new Account(999);      // only the local copy now points somewhere else
    }

    public static void main(String[] args) {
        Account mine = new Account(500);
        deposit(mine);
        System.out.println(mine.balance); // 600
        replace(mine);
        System.out.println(mine.balance); // still 600
    }
}
```

| Step | `main.mine` | `acc` (parameter) | Heap |
|---|---|---|---|
| `deposit` start | `ref#1` | `ref#1` (copy) | `Account#1 { 500 }` |
| `acc.balance += 100` | `ref#1` | `ref#1` | `Account#1 { 600 }` |
| `replace`: `acc = new ...` | `ref#1` | `ref#2` | `Account#1 { 600 }`, `Account#2 { 999 }` (garbage after return) |

Yahi confusion ki jad hai: log `deposit` dekh ke sochte hain "object pass-by-reference hua". Nahi, reference ki **copy** gayi, aur copy bhi same object ki taraf point karti hai, isliye mutation dikhta hai. Reassignment se sirf copy badalti hai.

### Arrays bhi same rule follow karte hain

```java
public class ArrayPass {
    static void fill(int[] arr) {
        arr[0] = 42;                  // mutates the shared array
    }

    static void reset(int[] arr) {
        arr = new int[] {0, 0, 0};    // rebinds only the local copy
    }

    public static void main(String[] args) {
        int[] nums = {1, 2, 3};
        fill(nums);
        reset(nums);
        System.out.println(java.util.Arrays.toString(nums)); // [42, 2, 3]
    }
}
```

DSA mein yahi cheez kaam aati hai: helper method mein array ya list modify karo toh caller ko dikhta hai (backtracking mein `path.add` / `path.remove` isi wajah se chalta hai).

### String immutability: "object pass kiya phir bhi change nahi hua"

```java
public class StringPass {
    static void shout(String s) {
        s = s + "!";          // creates a NEW String; only the local copy points to it
    }

    static void shout(StringBuilder sb) {
        sb.append("!");       // mutates the same builder object
    }

    public static void main(String[] args) {
        String name = "Asha";
        shout(name);
        System.out.println(name);    // Asha

        StringBuilder sb = new StringBuilder("Asha");
        shout(sb);
        System.out.println(sb);      // Asha!
    }
}
```

String **immutable** hai: uska koi method object ko badalta nahi, hamesha naya String banata hai. Toh `s = s + "!"` ne naya object banaya aur sirf local copy ko us pe point kiya. Same story `Integer`, `Long` jaise wrappers ki: `n++` naya `Integer` banata hai, caller ka variable wahi rehta hai.

::: interview
Ek line ka jawab: "Java is strictly pass-by-value. For objects, the value that gets copied is the reference, so you can mutate the object through it, but reassigning the parameter never affects the caller." Phir swap example se prove karo.
:::

## `static`: class ka, object ka nahi

`static` member **class** ka hota hai, kisi ek object ka nahi. Object bano ya na bano, static member ek hi copy mein rehta hai.

### Static fields aur methods

```java
public class Counter {
    static int created = 0;   // one copy shared by the whole class
    final int id;             // one copy per object

    Counter() {
        created++;
        id = created;
    }

    static int total() {      // no 'this' here: a static method has no object
        return created;
    }

    public static void main(String[] args) {
        Counter a = new Counter();
        Counter b = new Counter();
        Counter c = new Counter();
        System.out.println(a.id + " " + c.id + " " + Counter.total()); // 1 3 3
    }
}
```

Static method ke paas `this` nahi hota, isliye wo instance fields ya instance methods ko seedha access nahi kar sakta:

```java nocheck
public class Broken {
    int value = 5;
    static void print() {
        System.out.println(value); // compile error: non-static variable value cannot be referenced from a static context
    }
}
```

### Static blocks aur initialisation order

`static { ... }` block class **initialise** hote waqt **sirf ek baar** chalta hai. Class initialise kab hoti hai? Pehli "active use" pe: pehla object bana, koi static method call hua, koi static field (non-constant) padha/likha, `Class.forName(...)`, ya kisi subclass ka initialisation (parent pehle).

```java
public class InitOrder {
    static class Parent {
        static { System.out.println("1. Parent static block"); }
        { System.out.println("3. Parent instance block"); }
        Parent() { System.out.println("4. Parent constructor"); }
    }

    static class Child extends Parent {
        static { System.out.println("2. Child static block"); }
        { System.out.println("5. Child instance block"); }
        Child() { System.out.println("6. Child constructor"); }
    }

    public static void main(String[] args) {
        new Child();
        System.out.println("--- second object ---");
        new Child();   // static blocks do NOT run again: prints 3, 4, 5, 6
    }
}
```

Order yaad rakhne ka tareeka:

1. **Class load/initialise (ek baar)**: parent ke static fields + static blocks (textual order mein), phir child ke.
2. **Har `new` pe**: parent ke instance fields + instance blocks, phir parent constructor body; phir child ke instance fields + instance blocks, phir child constructor body.

Java 25 mein **flexible constructor bodies** (JEP 513) bhi final hue: ab `super(...)` se pehle kuch statements likh sakte ho (jaise argument validation), bas wahan object ko use nahi kar sakte (sirf apne fields assign kar sakte ho).

### Static nested class vs inner class

```java
public class Outer {
    private int secret = 7;

    static class Nested {             // no hidden link to an Outer object
        int read(Outer o) { return o.secret; }
    }

    class Inner {                     // carries a hidden reference: Outer.this
        int read() { return secret; }
    }

    public static void main(String[] args) {
        Outer outer = new Outer();
        Outer.Nested n = new Outer.Nested();   // no Outer instance needed
        Outer.Inner i = outer.new Inner();     // needs an Outer instance
        System.out.println(n.read(outer) + " " + i.read()); // 7 7
    }
}
```

Inner (non-static) class ke har object ke andar outer object ka chhupa hua reference hota hai. Agar inner object lamba jeeta hai (cache mein, listener ke roop mein), toh outer object bhi GC nahi ho paata, aur ye **memory leak** ka classic source hai. Rule (Effective Java bhi yahi kehta hai): inner class ko outer instance ki zaroorat nahi, toh use `static` bana do. Builder pattern isiliye static nested class use karta hai.

### Static methods override kyun nahi hote: method hiding

Overriding runtime pe **object ke actual type** se decide hoti hai (dynamic dispatch). Static methods object se bandhe hi nahi hain, wo compile time pe **reference ke declared type** se resolve hote hain. Child class mein same signature ka static method likhna override nahi, **method hiding** hai:

```java
public class HidingDemo {
    static class Animal {
        static String kind() { return "Animal"; }
        String sound() { return "..."; }
    }

    static class Dog extends Animal {
        static String kind() { return "Dog"; }       // hides Animal.kind()
        @Override String sound() { return "Woof"; }  // overrides Animal.sound()
    }

    public static void main(String[] args) {
        Animal a = new Dog();
        System.out.println(a.kind());   // Animal  (decided by the reference type at compile time)
        System.out.println(a.sound());  // Woof    (decided by the object type at runtime)
    }
}
```

Static method pe `@Override` lagaoge toh compile error. Aur instance method ko static se hide karna (ya ulta) bhi compile error hai.

### Static aur memory

- Class load hoti hai toh uski **metadata** (method bytecode, constant pool, field info) **Metaspace** mein jaati hai. Metaspace native memory hai jo Java 8 mein PermGen ki jagah aayi.
- Static fields ki **values** HotSpot mein class ke `java.lang.Class` object ke saath **heap** pe rehti hain (JDK 7 se). Interview mein "static variables Metaspace mein hote hain" bolna aadha sach hai: metadata Metaspace mein, static values heap pe.
- Static field se reachable har object tab tak zinda hai jab tak class loaded hai, aur app classes usually kabhi unload nahi hoti. Isliye `static Map<...> cache` jo bas badhta rehta hai, memory leak ka number one source hai.

### Static kab smell hai?

Theek use: constants (`static final`), pure utility functions (`Math.max`), static factory methods (`List.of`), static nested classes.

Smell:

- **Global mutable state** (`static List<Order> orders`): thread-safety issues, hidden coupling.
- **Testing mushkil**: static calls ko mock karna awkward hai. Spring mein dependencies ko beans banao aur constructor injection karo.
- **Unbounded static caches**: leak.
- Spring bean mein `static` field mein request-specific data rakhna: saare requests (threads) ek hi copy share karenge.

## `final`: ek baar assign, phir bas

### Final variables, blank finals

- `final` local variable ya parameter: ek hi baar assign ho sakta hai.
- `final` field: har constructor ke end tak **exactly once** assign hona chahiye. Declaration pe value nahi di toh wo **blank final** hai, constructor (ya instance block) mein assign karo.
- `static final` blank field: static block mein assign karo.

```java
public class Order {
    private final String id;               // blank final
    private final long createdAt;          // blank final
    private static final int MAX_ITEMS;    // static blank final

    static {
        MAX_ITEMS = 50;                    // assigned once, in a static block
    }

    Order(String id) {
        this.id = id;                      // every constructor must assign each final field exactly once
        this.createdAt = System.currentTimeMillis();
    }

    public static void main(String[] args) {
        Order o = new Order("ORD-1");
        System.out.println(o.id + " " + MAX_ITEMS + " " + (o.createdAt > 0)); // ORD-1 50 true
    }
}
```

Bonus: final fields ko Java Memory Model ek special guarantee deta hai: constructor complete hone ke baad doosre threads ko final fields ki sahi values dikhengi (safe publication). Multithreading track mein ispe detail aayegi.

### Final reference ≠ immutable object

`final` sirf **variable** ko lock karta hai (wo kisi aur object pe point nahi kar sakta). Object ke andar ka data badal sakta hai:

```java
import java.util.*;

public class FinalRef {
    public static void main(String[] args) {
        final List<String> cart = new ArrayList<>();
        cart.add("book");                 // fine: the list object itself is mutable
        cart.add("pen");
        // cart = new ArrayList<>();      // compile error: cannot assign a value to final variable cart
        System.out.println(cart);         // [book, pen]

        final int[] scores = {10, 20};
        scores[0] = 99;                   // also fine
        System.out.println(scores[0]);    // 99

        List<String> frozen = List.of("a", "b");
        try {
            frozen.add("c");
        } catch (UnsupportedOperationException e) {
            System.out.println("List.of() is truly unmodifiable");
        }
    }
}
```

Sach mein immutable chahiye toh: `List.of` / `List.copyOf`, saare fields `private final`, koi setter nahi, mutable fields ki defensive copy. **Records** ke fields final hote hain par wo bhi sirf **shallowly** immutable hain:

```java
import java.util.*;

public class RecordDemo {
    record Team(String name, List<String> members) {
        Team {
            members = List.copyOf(members);   // defensive copy: callers cannot change it later
        }
    }

    public static void main(String[] args) {
        List<String> raw = new ArrayList<>(List.of("Asha", "Ravi"));
        Team team = new Team("core", raw);
        raw.add("Intruder");
        System.out.println(team.members());   // [Asha, Ravi]
    }
}
```

### Effectively final aur lambdas

Lambda, anonymous class ya local class sirf un local variables ko use kar sakti hai jo `final` hain ya **effectively final** (declare ke baad kabhi reassign nahi hue, bhale `final` likha na ho).

```java nocheck
int count = 0;
names.forEach(n -> count++);  // compile error: local variables referenced from a lambda expression must be final or effectively final
```

Kyun? Lambda local variable ki **value copy** karke apne saath le jaata hai (capture). Local variable method ke stack frame mein hai, jo lambda chalne tak (kisi aur thread pe, baad mein) khatam ho chuka ho sakta hai. Agar variable badalne dete toh lambda ki copy aur original alag-alag ho jaate, aur ye illusion banta ki dono same variable share kar rahe hain. Java ne simple rule rakh diya: variable badlega hi nahi. Fields pe ye restriction nahi hai, kyunki wo heap pe object ke through access hote hain.

```java
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

public class EffectivelyFinal {
    public static void main(String[] args) {
        String prefix = "Hi ";                       // never reassigned, so effectively final
        List<String> names = List.of("Asha", "Ravi");
        names.forEach(n -> System.out.println(prefix + n));

        AtomicInteger total = new AtomicInteger();   // mutate an object, not the variable
        names.forEach(n -> total.addAndGet(n.length()));
        System.out.println(total.get());             // 8

        int viaStream = names.stream().mapToInt(String::length).sum(); // cleanest option
        System.out.println(viaStream);               // 8
    }
}
```

### Final methods aur final classes

- **Final method**: subclass override nahi kar sakti. Template method pattern mein skeleton method ko final rakhte hain taaki flow koi tod na de. (`private` aur `static` methods waise bhi override nahi hote.)
- **Final class**: koi extend nahi kar sakta. Examples: `String`, saare wrappers (`Integer`, `Long`...), `Math`, `System`. **Records** implicitly final hote hain, enums bhi effectively.
- **`String` final kyun?** Security (class names, file paths, URLs String mein hote hain, koi subclass inhe badal na de), string pool sharing safe rahe, `hashCode` cache ho sake (HashMap keys ke liye perfect), aur immutability se free thread-safety.
- Middle ground: **sealed classes** (Java 17) — "sirf in specific classes ko extend karne do".
- Myth: "`final` methods fast hote hain." Modern JIT class hierarchy dekh ke khud devirtualise kar deta hai. `final` design ke liye lagao, performance ke liye nahi.

### `final` vs `finally` vs `finalize`

| | Kya hai | Kab use |
|---|---|---|
| `final` | Keyword: variable reassign nahi, method override nahi, class extend nahi | Constants, immutability, design intent |
| `finally` | `try` ke saath block jo hamesha chalta hai (exception aaye ya na aaye, return ho tab bhi) | Cleanup. Aajkal mostly try-with-resources |
| `finalize()` | `Object` ka method jo GC object reclaim karne se pehle call kar sakta tha | Mat use karo. Java 9 mein deprecated, Java 18 mein **deprecated for removal** (JEP 421). Kab chalega ya chalega bhi, guarantee nahi. Alternatives: try-with-resources aur `java.lang.ref.Cleaner` |

`finally` kab **nahi** chalta: `System.exit()`, JVM crash / `kill -9`, ya `try` mein infinite loop / deadlock.

`finally` ke saath do tricky cases:

```java
public class FinallyDemo {
    static int a() {
        int x = 1;
        try {
            return x;      // the value 1 is saved as the return value right here
        } finally {
            x = 2;         // changes the local variable, not the saved return value
        }
    }

    @SuppressWarnings("finally")
    static int b() {
        try {
            return 1;
        } finally {
            return 2;      // overrides the try's return (and would even swallow an exception!)
        }
    }

    public static void main(String[] args) {
        System.out.println(a() + " " + b()); // 1 2
    }
}
```

`finally` mein `return` kabhi mat likho: wo exceptions ko bhi chupchaap nigal jaata hai.

## Interview traps: "ye kya print karega?"

Pehle khud answer socho, phir neeche dekho.

### Trap 1: wrapper increment

```java
public class Trap1 {
    static void bump(Integer n) {
        n++;
    }

    public static void main(String[] args) {
        Integer count = 10;
        bump(count);
        System.out.println(count);
    }
}
```

**Answer: `10`.** `n++` unbox karke 11 banata hai, naya `Integer` box karta hai aur sirf local `n` ko us pe point karta hai. `Integer` immutable hai, aur reference ki copy gayi thi.

### Trap 2: append, phir reassign

```java
public class Trap2 {
    static void edit(StringBuilder sb) {
        sb.append(" World");
        sb = new StringBuilder("Bye");
        sb.append("!");
    }

    public static void main(String[] args) {
        StringBuilder sb = new StringBuilder("Hello");
        edit(sb);
        System.out.println(sb);
    }
}
```

**Answer: `Hello World`.** Pehla `append` shared object pe hua. Reassignment ke baad wala `append` naye local object pe gaya, jo method ke saath hi khatam.

### Trap 3: static vs instance dispatch

```java
public class Trap3 {
    static class Parent {
        static String who() { return "Parent.static"; }
        String me() { return "Parent.instance"; }
    }

    static class Child extends Parent {
        static String who() { return "Child.static"; }
        @Override String me() { return "Child.instance"; }
    }

    public static void main(String[] args) {
        Parent p = new Child();
        System.out.println(p.who() + " | " + p.me());
    }
}
```

**Answer: `Parent.static | Child.instance`.** Static method reference type (`Parent`) se compile time pe resolve hua (hiding). Instance method object type (`Child`) se runtime pe (overriding).

### Trap 4: null reference pe static call

```java
public class Trap4 {
    static String hello() {
        return "no NPE!";
    }

    public static void main(String[] args) {
        Trap4 t = null;
        System.out.println(t.hello());
    }
}
```

**Answer: `no NPE!`.** Compiler `t.hello()` ko `Trap4.hello()` mein badal deta hai, reference kabhi dereference hi nahi hota. (IDE warning deta hai: static method instance se call mat karo.)

### Trap 5: compile-time constant aur class initialisation

```java
public class Trap5 {
    static class Config {
        static final int MAX = 10;          // compile-time constant
        static final Integer BOXED = 20;    // NOT a compile-time constant
        static {
            System.out.println("Config initialised");
        }
    }

    public static void main(String[] args) {
        System.out.println(Config.MAX);
        System.out.println(Config.BOXED);
    }
}
```

**Answer:**

```text
10
Config initialised
20
```

`static final` primitive (ya String) jiski value constant expression ho, wo **compile-time constant** hai: compiler value seedha caller mein copy (inline) kar deta hai, toh `Config` class initialise hi nahi hui. `BOXED` ek `Integer` object hai, constant nahi, toh use access karte hi class initialise hui aur static block chala.

### Trap 6: finally aur return ki value

```java
public class Trap6 {
    static String asString() {
        StringBuilder log = new StringBuilder("try");
        try {
            return log.toString();   // a new String is created right here
        } finally {
            log.append("+finally");
        }
    }

    static StringBuilder asBuilder() {
        StringBuilder log = new StringBuilder("try");
        try {
            return log;              // the reference is saved; the object is still shared
        } finally {
            log.append("+finally");
        }
    }

    public static void main(String[] args) {
        System.out.println(asString());
        System.out.println(asBuilder());
    }
}
```

**Answer:** `try` aur phir `try+finally`. Return value `finally` se pehle save ho jaati hai. Pehle case mein saved value ek alag String thi. Doosre case mein saved value ek reference thi, aur `finally` ne usi object ko mutate kar diya.

### Trap 7: Integer cache

```java
public class Trap7 {
    public static void main(String[] args) {
        Integer a = 127, b = 127;
        Integer c = 128, d = 128;
        System.out.println(a == b);
        System.out.println(c == d);
        System.out.println(c.equals(d));
    }
}
```

**Answer: `true`, `false`, `true`.** Autoboxing `Integer.valueOf` use karta hai, jo -128 se 127 tak ke objects cache karta hai. 127 dono baar same cached object, 128 do alag objects. `==` references compare karta hai, `equals` values. Wrappers ko hamesha `equals` se compare karo.

### Trap 8: initialisation order with values

```java
public class Trap8 {
    static int x = 10;
    static { x = x * 2; }
    static int y = x + 1;

    int z = y * 2;
    { z = z + 1; }

    Trap8() {
        z = z * 10;
    }

    public static void main(String[] args) {
        System.out.println(x + " " + y + " " + new Trap8().z);
    }
}
```

**Answer: `20 21 430`.** Static part textual order mein: `x = 10` → static block `x = 20` → `y = 21`. Object banne pe: field initializer `z = 42` → instance block `z = 43` → constructor `z = 430`.

::: card
@q JDK, JRE aur JVM mein kya fark hai?
@a JVM bytecode chalati hai (class loader, interpreter, JIT, GC). JRE = JVM + standard libraries, yaani run karne ke liye sab kuch. JDK = runtime + development tools (javac, jar, jshell, jlink, jcmd). Java 11 se Oracle/OpenJDK alag JRE nahi dete; `jlink` se sirf zaroori modules wala custom runtime banate hain.
:::

::: card
@q Java platform independent kaise hai? Kya JVM bhi platform independent hai?
@a `javac` platform-neutral bytecode banata hai jo kisi bhi JVM pe chal sakta hai. JVM khud platform dependent hai: har OS/CPU ke liye alag build jo bytecode ko native code mein interpret/JIT compile karta hai. "Write once, run anywhere" bytecode ki wajah se hai.
:::

::: card
@q Java pass-by-value hai ya pass-by-reference?
@a Hamesha pass-by-value. Primitives ki value copy hoti hai, objects ke case mein reference ki copy. Isliye parameter ke through object mutate karo toh caller ko dikhta hai, par parameter ko reassign karo (ya swap karo) toh caller pe koi asar nahi. Swap example isko prove karta hai.
:::

::: card
@q `main` method `public static void` kyun hai?
@a `public` taaki JVM launcher bahar se call kar sake. `static` taaki bina object banaye call ho sake (constructor args kaun dega?). `void` kyunki return value ka use nahi, exit code `System.exit` se. `String[] args` command-line arguments ke liye.
:::

::: card
@q Java 25 ke compact source files aur instance main methods kya hain?
@a JEP 512, Java 25 mein final. `main` ab instance method ho sakta hai, `public`/`static` nahi chahiye, aur `String[] args` optional hai. Compact source file mein class likhe bina seedha fields/methods likh sakte ho; compiler implicit final class banata hai aur `java.base` ke packages auto-import hote hain. `IO.println` naya helper hai. Classic `main` ab bhi valid hai aur launcher use pehle dhundhta hai.
:::

::: card
@q Stack aur heap mein kya rehta hai?
@a Har thread ka apna stack: method frames, local primitives aur references. Heap saare threads share karte hain: saare objects aur arrays, aur unke fields. Method return hote hi frame hat jaata hai; heap objects GC saaf karta hai jab unreachable ho jaayein. Deep recursion → StackOverflowError, heap full → OutOfMemoryError.
:::

::: card
@q Local variables ko default value kyun nahi milti?
@a Default values (0, false, null) sirf fields aur array elements ko milti hain. Local variable bina assign kiye use karna compile error hai ("might not have been initialized"). Compiler definite assignment check karke uninitialised-variable bugs pehle hi pakad leta hai.
:::

::: card
@q Static method override ho sakta hai?
@a Nahi. Overriding runtime pe object ke type se hoti hai, par static methods compile time pe reference ke declared type se resolve hote hain. Subclass mein same signature ka static method parent wale ko hide karta hai (method hiding). `Parent p = new Child(); p.staticMethod()` Parent ka version chalayega. Static pe `@Override` compile error deta hai.
:::

::: card
@q Static block kab chalta hai aur initialisation order kya hai?
@a Class ke initialise hone pe sirf ek baar (pehla object, static method call, non-constant static field access, `Class.forName`). Order: parent static → child static (ek baar); phir har `new` pe: parent instance fields/blocks → parent constructor → child instance fields/blocks → child constructor. Compile-time constant (`static final int X = 10`) access karne se class initialise nahi hoti, kyunki value inline ho jaati hai.
:::

::: card
@q Static nested class aur inner class mein kya fark hai?
@a Inner (non-static) class ke har object mein outer object ka hidden reference (`Outer.this`) hota hai, aur use banane ke liye outer instance chahiye. Static nested class ka koi link nahi, independent object hai. Inner class ka object lamba jiye toh outer bhi GC nahi hota, leak ho sakta hai. Outer state ki zaroorat nahi toh static nested use karo (jaise Builder).
:::

::: card
@q Static variables memory mein kahan rehte hain?
@a Class metadata (bytecode, method info, constant pool) Metaspace mein, jo Java 8 mein PermGen ki jagah aayi native memory hai. Static fields ki values HotSpot mein class ke `Class` object ke saath heap pe rehti hain (JDK 7 se). Static fields GC roots jaisa kaam karte hain, isliye static collections jo badhte rehte hain leak ka common source hain.
:::

::: card
@q `static` kab code smell hai?
@a Jab wo global mutable state ban jaaye (thread-safety issues, hidden coupling), jab testing ke liye mock karna pade, jab static cache unbounded badhe, ya Spring bean mein request-specific data static field mein rakha jaaye. Constants, pure utility methods, static factories aur static nested classes theek hain; baaki dependencies DI se inject karo.
:::

::: card
@q `final` reference ka matlab immutable object hai?
@a Nahi. `final` sirf variable ko lock karta hai, wo kisi doosre object pe point nahi kar sakta. Object ka internal state (list mein add, array element change) badal sakta hai. Immutability ke liye `List.of`/`List.copyOf`, private final fields, no setters aur defensive copies chahiye. Records bhi sirf shallowly immutable hain.
:::

::: card
@q Effectively final kya hai aur lambdas ko iski zaroorat kyun hai?
@a Jo local variable declare hone ke baad kabhi reassign nahi hua, wo effectively final hai, `final` likhna zaroori nahi. Lambda local variable ki value copy karke capture karta hai, aur original stack frame khatam ho sakta hai. Variable badalne dete toh copy aur original alag ho jaate, isliye Java sirf final/effectively final locals capture karne deta hai. Counter chahiye toh AtomicInteger ya stream use karo.
:::

::: card
@q Blank final kya hai?
@a Final field jise declaration pe value nahi di gayi. Usse har constructor ke end tak exactly ek baar assign karna zaroori hai (static blank final ko static block mein). Isse har object ki apni immutable value ho sakti hai, jaise order id.
:::

::: card
@q `String` class final kyun hai?
@a Security (paths, URLs, class names Strings hain, subclass inka behaviour badal na de), string pool safely share ho sake, hashCode cache ho sake (HashMap key ke liye perfect), aur immutability se free thread-safety. Agar extend ho sakti toh koi mutable subclass ye saari guarantees tod deta.
:::

::: card
@q `final`, `finally` aur `finalize` mein fark?
@a `final` keyword hai (no reassign / no override / no extend). `finally` try ke saath cleanup block hai jo exception ya return ke baad bhi chalta hai (System.exit ya JVM crash ke alawa). `finalize()` Object ka GC-callback tha, unpredictable aur slow, Java 9 mein deprecated aur Java 18 (JEP 421) se deprecated for removal; try-with-resources ya Cleaner use karo.
:::

::: card
@q `try` mein `return x` ho aur `finally` mein `x` badlo, kya return hoga?
@a Purani value. Return value `finally` chalne se pehle save ho jaati hai, toh `finally` mein local variable badalne se fark nahi padta. Par agar return value ek mutable object ka reference hai, toh `finally` us object ko mutate kar sakta hai aur caller ko change dikhega. Aur `finally` mein `return` likha toh wo try ka return (aur exception bhi) override kar deta hai.
:::

::: quiz
@q `static void swap(Dog a, Dog b) { Dog t = a; a = b; b = t; }` call karne ke baad caller ke `x` aur `y` ka kya hoga?
@options
- Swap ho jaayenge
- Waise hi rahenge
- Dono null ho jaayenge
- Compile error
@answer 2
@explain Method ko references ki copies milti hain. Copies swap hui, caller ke variables nahi. Java pass-by-value hai.
:::

::: quiz
@q `final List<String> list = new ArrayList<>();` ke baad kaunsi line compile hogi?
@options
- `list = new ArrayList<>();`
- `list.add("x");`
- `list = null;`
- Koi bhi nahi
@answer 2
@explain `final` variable ko reassign nahi kar sakte, par object mutable hai toh `add` chalega. Final reference ≠ immutable object.
:::

::: quiz
@q `Parent p = new Child();` aur dono classes mein `static String who()` hai. `p.who()` kya call karega?
@options
- Child.who()
- Parent.who()
- Runtime pe decide hoga
- Compile error
@answer 2
@explain Static methods reference ke declared type se compile time pe resolve hote hain. Child ka version Parent wale ko sirf hide karta hai, override nahi.
:::

::: quiz
@q `static int f() { try { return 1; } finally { return 2; } }` kya return karega?
@options
- 1
- 2
- Compile error
- Exception
@answer 2
@explain `finally` ka `return` try ke return ko override kar deta hai. Isliye `finally` mein return likhna bad practice hai, wo exceptions bhi nigal leta hai.
:::

::: quiz
@q Method ke andar `int count; System.out.println(count);` likha. Kya hoga?
@options
- 0 print hoga
- null print hoga
- Compile error
- Garbage value print hogi
@answer 3
@explain Local variables ko default value nahi milti. Compiler "variable might not have been initialized" error deta hai. Defaults sirf fields aur array elements ke liye hain.
:::

::: quiz
@q Kaunsa tool JDK mein hai par runtime-only image mein nahi hota?
@options
- JVM
- `java.base` module
- `javac`
- Garbage collector
@answer 3
@explain `javac` development tool hai, sirf JDK mein. JVM, `java.base` aur GC run karne ke liye zaroori hain, toh runtime mein bhi hote hain.
:::

::: quiz
@q Java 25 compact source file mein console pe print karne ka sahi tareeka kaunsa hai (bina kisi import ke)?
@options
- `println("hi");`
- `IO.println("hi");`
- `Console.println("hi");`
- `print("hi");`
@answer 2
@explain `java.lang.IO` class `println`, `print` aur `readln` deti hai. Final version (JEP 512) mein ye methods auto static-import nahi hote, isliye `IO.println` likhna padta hai. `System.out.println` bhi chalega.
:::

::: quiz
@q `class Config { static final int MAX = 10; static { System.out.println("init"); } }` — `System.out.println(Config.MAX);` kya print karega?
@options
- `init` phir `10`
- Sirf `10`
- Sirf `init`
- Compile error
@answer 2
@explain `MAX` compile-time constant hai, compiler uski value inline kar deta hai, toh `Config` class initialise hi nahi hoti aur static block nahi chalta.
:::

::: quiz
@q `Integer a = 128, b = 128;` — `a == b` kya hoga?
@options
- true
- false
- Compile error
- NullPointerException
@answer 2
@explain Integer cache sirf -128 se 127 tak hai. 128 ke liye do alag objects bante hain aur `==` references compare karta hai. Values compare karne ke liye `equals` use karo.
:::
