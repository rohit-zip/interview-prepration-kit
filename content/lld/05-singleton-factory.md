# Creational I: Singleton & Factory Method

Ab tak is track mein tumne objects ko *model* karna seekha: [OOP ke chaar pillars](#/topic/lld-01), [SOLID](#/topic/lld-02), [composition aur UML](#/topic/lld-03), aur [machine-coding round ka flow](#/topic/lld-04). Is chapter se design patterns shuru hote hain, aur pehle do creational patterns aate hain. **Singleton** interviews mein sabse zyada poocha jaata hai aur production mein sabse zyada misuse hota hai. **Factory** ke naam pe teen alag cheezein chalti hain, aur log teeno ko mix kar dete hain.

## Design patterns: vocabulary hain, goal nahi

1994 mein Erich Gamma, Richard Helm, Ralph Johnson aur John Vlissides ki book *Design Patterns: Elements of Reusable Object-Oriented Software* aayi. Chaar authors the, isliye naam pada "Gang of Four" (GoF). Book ne 23 patterns ko naam diye. Pattern koi library ya copy-paste code nahi hai. Ye **baar baar aane wali design problem ka ek naam wala, aazmaya hua solution shape** hai, jise tum apne context ke hisaab se dhaalte ho.

| Family | Sawaal | GoF patterns | Is track mein |
|---|---|---|---|
| **Creational** (5) | Object kaun banaye, kab, kaise? | Singleton, Factory Method, Abstract Factory, Builder, Prototype | Ye chapter, [lld-06](#/topic/lld-06) |
| **Structural** (7) | Classes aur objects kaise jude? | Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy | [lld-07](#/topic/lld-07), [lld-08](#/topic/lld-08) |
| **Behavioral** (11) | Objects kaam aur zimmedari kaise baantein? | Chain of Responsibility, Command, Interpreter, Iterator, Mediator, Memento, Observer, State, Strategy, Template Method, Visitor | [lld-09](#/topic/lld-09), [lld-10](#/topic/lld-10), [lld-11](#/topic/lld-11) |

Patterns ka sabse bada fayda **vocabulary** hai. "Payment methods Strategy ke peeche hain, gateway SDK pe Adapter hai": ek line mein poora design samajh aa gaya. Interview mein tum code likhte likhte naam lete ho aur interviewer turant samajh jaata hai ki tum kya bana rahe ho.

Par pattern **goal nahi hai**. Kab *mat* lagao:

- **Variation hai hi nahi.** Ek hi implementation hai aur doosri expected nahi, toh interface + factory + registry sirf extra files hain.
- **Pattern pehle, problem baad mein.** "Visitor kahan lagaun?" ulti soch hai. Pehle smell dikhe (wahi `switch` teen jagah, constructor mein 9 parameters, `new ConcreteClass()` har jagah), phir ilaaj dhoondho.
- **Modern Java ne kai patterns chhote kar diye.** Ek method wala Strategy, Command ya Factory aaj ek lambda hai; Singleton ek `enum` hai; kai Visitor cases sealed types + pattern-matching `switch` se hal ho jaate hain.
- **Machine-coding mein pattern-stuffing red flag hai.** 90 minute mein 6 patterns ghusaoge toh code adhoora rahega aur design bhaari. [lld-01](#/topic/lld-01) ka rule: sirf wahi abstract karo jo badalne wala hai.

Har pattern ek hi template se padhenge: intent → problem (wo code jo dard deta hai) → structure → Java implementation → JDK/Spring mein kahan hai → kab use karein, kab nahi → pitfalls → machine-coding round.

Creational patterns ka common theme: `new ConcreteClass()` teen faisle hard-code karta hai: **kaunsi class** bane, **kitne** objects bane, aur **kab** bane. Singleton "kitne" ko control karta hai (exactly ek). Factory "kaunsi class" ko caller se chhupata hai.

## Singleton

**Intent:** class ka exactly ek instance ho, aur us tak pahunchne ka ek global access point ho.

Is ek line mein do alag vaade hain. "Ek hi instance" aksar genuine zaroorat hoti hai. "Global access point" aksar problem banta hai. Interview mein ye farak bol diya toh aadha jawab wahi ho gaya. Detail aage hai.

### Problem: do instances, duplicate IDs

```java
import java.util.*;

public class DuplicateIds {
    static class OrderIdGenerator {                                  // meant to be "the" id source
        private long next = 1;
        String nextId() { return "ORD-" + next++; }
    }

    static class CheckoutService {
        private final OrderIdGenerator ids = new OrderIdGenerator(); // each service makes its own
        String placeOrder() { return ids.nextId(); }
    }

    static class ReorderService {
        private final OrderIdGenerator ids = new OrderIdGenerator(); // ...and so does this one
        String reorder() { return ids.nextId(); }
    }

    public static void main(String[] args) {
        CheckoutService checkout = new CheckoutService();
        ReorderService reorder = new ReorderService();
        Set<String> seen = new HashSet<>();
        for (String id : List.of(checkout.placeOrder(), reorder.reorder(), checkout.placeOrder())) {
            System.out.println(id + (seen.add(id) ? "" : "  <-- duplicate!"));
        }
        // ORD-1
        // ORD-1  <-- duplicate!
        // ORD-2
    }
}
```

Dono services ne apna apna generator bana liya, toh do counters chal rahe hain aur `ORD-1` do orders ko mil gaya. Real life mein yahi hota hai: config file har request pe dobara parse hoti hai, ya har service apna connection pool banati hai (10 services × 20 connections = DB pe 200 connections). Zaroorat hai **ek** shared object ki.

### Structure

```mermaid
classDiagram
    class Singleton {
        -Singleton instance$
        -Singleton()
        +getInstance() Singleton$
        +operation()
    }
    class Client
    Client ..> Singleton : getInstance()
```

Teen ingredients: **private constructor** (bahar se `new` band), ek **static field** jisme instance rehta hai, aur ek **static access method** (ya `public static final` field).

### Paanch implementations

```java
import java.util.concurrent.atomic.AtomicLong;

public class SingletonVariants {
    // 1. Eager: created when the class is initialized (first active use of the class)
    static final class EagerIds {
        private static final EagerIds INSTANCE = new EagerIds();
        private final AtomicLong next = new AtomicLong(1);          // shared by all threads: keep it thread-safe

        private EagerIds() { System.out.println("  EagerIds created"); }
        static EagerIds getInstance() { return INSTANCE; }
        String nextId() { return "E-" + next.getAndIncrement(); }
    }

    // 2. Lazy + synchronized: correct, but every call takes the lock
    static final class LazySyncIds {
        private static LazySyncIds instance;

        private LazySyncIds() { System.out.println("  LazySyncIds created"); }
        static synchronized LazySyncIds getInstance() {
            if (instance == null) instance = new LazySyncIds();
            return instance;
        }
    }

    // 3. Double-checked locking: lock only on the first call; volatile is mandatory
    static final class DclIds {
        private static volatile DclIds instance;

        private DclIds() { System.out.println("  DclIds created"); }
        static DclIds getInstance() {
            DclIds local = instance;                                 // one volatile read on the fast path
            if (local == null) {
                synchronized (DclIds.class) {
                    local = instance;
                    if (local == null) instance = local = new DclIds();
                }
            }
            return local;
        }
    }

    // 4. Initialization-on-demand holder: lazy and thread-safe via class-init rules
    static final class HolderIds {
        private HolderIds() { System.out.println("  HolderIds created"); }

        private static final class Holder {                          // initialized on first Holder.INSTANCE access
            static final HolderIds INSTANCE = new HolderIds();
        }
        static HolderIds getInstance() { return Holder.INSTANCE; }
        static String version() { return "v1"; }                     // touching the outer class creates nothing
    }

    // 5. Enum: one constant = one instance, guaranteed by the JVM
    enum EnumIds {
        INSTANCE;
        private final AtomicLong next = new AtomicLong(1);
        EnumIds() { System.out.println("  EnumIds created"); }
        String nextId() { return "N-" + next.getAndIncrement(); }
    }

    public static void main(String[] args) {
        System.out.println("HolderIds.version() = " + HolderIds.version());
        System.out.println("first getInstance() calls:");
        EagerIds e = EagerIds.getInstance();
        LazySyncIds l = LazySyncIds.getInstance();
        DclIds d = DclIds.getInstance();
        HolderIds h = HolderIds.getInstance();
        EnumIds n = EnumIds.INSTANCE;
        System.out.println("second calls return the same objects: "
                + (e == EagerIds.getInstance() && l == LazySyncIds.getInstance() && d == DclIds.getInstance()
                   && h == HolderIds.getInstance() && n == EnumIds.INSTANCE));
        System.out.println(e.nextId() + " " + EagerIds.getInstance().nextId() + " " + n.nextId());
    }
}
```

Output:

```text
HolderIds.version() = v1
first getInstance() calls:
  EagerIds created
  LazySyncIds created
  DclIds created
  HolderIds created
  EnumIds created
second calls return the same objects: true
E-1 E-2 N-1
```

| Variant | Lazy? | Thread-safe? | Har call ka kharcha | Kab lo |
|---|---|---|---|---|
| Eager `static final` | Class init pe | ✓ (JVM) | Kuch nahi | Constructor sasta, class ka koi aur static entry point nahi |
| Lazy + `synchronized` | ✓ | ✓ | Har call pe lock | Kabhi kabhi call hota hai, simplicity chahiye |
| Double-checked locking | ✓ | ✓, sirf `volatile` ke saath | Ek volatile read | Jab interviewer specifically maange |
| Holder class | ✓ | ✓ (JVM) | Kuch nahi | Lazy chahiye aur class-based singleton |
| Enum | Enum class init pe | ✓ (JVM) | Kuch nahi | Default choice, jab tak kisi class ko extend na karna ho |

- **Eager utna eager nahi.** JVM class ko *first active use* pe initialize karta hai (JLS 12.4.1): static method call, static field access, ya `new`. Output mein `EagerIds created` pehli `getInstance()` pe aaya, program start pe nahi. Wasteful tabhi hai jab class ke doosre static members pehle use hon, ya constructor bahut bhaari ho.
- **Lazy + synchronized** correct hai; bas hot path pe 50 threads ek lock pe line lagayein toh dikhega.
- **DCL** mein `volatile` ke bina doosra thread half-constructed object dekh sakta hai. Poori JMM kahani [mt-03](#/topic/mt-03) mein; yahan rule yaad rakho: DCL ke saath `volatile` mandatory.
- **Holder**: nested `Holder` class tabhi initialize hoti hai jab `Holder.INSTANCE` pehli baar chhua jaaye, aur JVM class initialization lock ke andar exactly once karta hai. `HolderIds.version()` ne instance nahi banaya. JDK ka `Integer.IntegerCache` bhi aisi hi private nested class hai.
- **Enum**: Effective Java (Item 3) ise best tareeka kehti hai, kyunki reflection aur serialization ke against JVM khud guarantee deta hai. Limitation: enum kisi class ko `extend` nahi kar sakta (interface implement kar sakta hai).

::: interview
"Thread-safe singleton likho." Crisp jawab: "Default enum, kyunki JVM ek instance, thread-safety, reflection aur serialization sab sambhalta hai. Class chahiye aur lazy bhi, toh holder idiom: class initialization ka lock laziness aur safety free deta hai. DCL likhna pade toh `instance` `volatile` hoga, warna half-built object publish ho sakta hai." Phir ek line jodo: "Waise production mein main ise DI se ek instance bana ke inject karna prefer karta hoon."
:::

::: warn
Singleton = shared object = har thread isko ek saath use karega. Instance ka *creation* thread-safe hona kaafi nahi; uski **state** bhi thread-safe honi chahiye. Upar counter `AtomicLong` hai, `long next++` nahi. Singleton ke andar `HashMap` ya `SimpleDateFormat` rakha aur threads ne ek saath use kiya, toh bug pakka.
:::

### Singleton todne ke teen raaste

Private constructor compiler ka taala hai. JVM ke paas teen chor darwaze hain.

**1. Reflection.** `setAccessible(true)` private constructor ko bhi call kar deta hai:

```java
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;

public class ReflectionAttack {
    static final class PlainEager {
        private static final PlainEager INSTANCE = new PlainEager();
        private PlainEager() {}
        static PlainEager getInstance() { return INSTANCE; }
    }

    static final class GuardedEager {
        private static final GuardedEager INSTANCE = new GuardedEager();
        private GuardedEager() {
            if (INSTANCE != null) {                                  // a second call means someone cheated
                throw new IllegalStateException("use getInstance()");
            }
        }
        static GuardedEager getInstance() { return INSTANCE; }
    }

    enum EnumSingleton { INSTANCE }

    public static void main(String[] args) throws Exception {
        Constructor<PlainEager> c1 = PlainEager.class.getDeclaredConstructor();
        c1.setAccessible(true);                                      // private? not any more
        System.out.println("plain eager, same object? " + (c1.newInstance() == PlainEager.getInstance()));

        Constructor<GuardedEager> c2 = GuardedEager.class.getDeclaredConstructor();
        c2.setAccessible(true);
        try {
            c2.newInstance();
        } catch (InvocationTargetException e) {                      // the constructor threw
            System.out.println("guarded eager: " + e.getCause());
        }

        // An enum constructor secretly takes (String name, int ordinal)
        Constructor<EnumSingleton> c3 = EnumSingleton.class.getDeclaredConstructor(String.class, int.class);
        c3.setAccessible(true);
        try {
            c3.newInstance("HACK", 1);
        } catch (IllegalArgumentException e) {
            System.out.println("enum: " + e.getMessage());
        }
    }
}
```

Output:

```text
plain eager, same object? false
guarded eager: java.lang.IllegalStateException: use getInstance()
enum: Cannot reflectively create enum objects
```

Guard eager pe isliye chalta hai kyunki reflective constructor call se pehle JVM class initialize karta hai, toh asli `INSTANCE` pehle ban chuka hota hai. Holder mein bhi guard (`if (Holder.INSTANCE != null)`) kaam karta hai; maine dono order mein chala ke check kiya. Lazy variants (synchronized, DCL) mein guard adhoora hai: attacker `getInstance()` se **pehle** reflection chalaye toh `instance` abhi null hai, guard pass, aur baad mein `getInstance()` ek aur object bana deta hai. Enum ke liye `Constructor.newInstance` khud `IllegalArgumentException` deta hai.

**2. Serialization.** Singleton `Serializable` hai toh `readObject()` constructor ko bypass karke naya object bana deta hai:

```java
import java.io.*;

public class SerializationAttack {
    static final class NoResolve implements Serializable {
        static final NoResolve INSTANCE = new NoResolve();
        private NoResolve() {}
    }

    static final class WithResolve implements Serializable {
        static final WithResolve INSTANCE = new WithResolve();
        private WithResolve() {}

        @Serial
        private Object readResolve() { return INSTANCE; }           // swap the fresh copy for the real one
    }

    enum EnumSingleton { INSTANCE }                                  // enums serialize by name

    static Object roundTrip(Object o) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bytes)) { out.writeObject(o); }
        try (ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(bytes.toByteArray()))) {
            return in.readObject();
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("no readResolve : " + (roundTrip(NoResolve.INSTANCE) == NoResolve.INSTANCE));
        System.out.println("readResolve    : " + (roundTrip(WithResolve.INSTANCE) == WithResolve.INSTANCE));
        System.out.println("enum           : " + (roundTrip(EnumSingleton.INSTANCE) == EnumSingleton.INSTANCE));
        // no readResolve : false
        // readResolve    : true
        // enum           : true
    }
}
```

`readResolve()` deserialization ke baad call hota hai, aur jo ye return kare wahi caller ko milta hai; naya object garbage ban jaata hai. Effective Java ki baareeki: non-transient object reference fields hon toh crafted byte stream `readResolve` se pehle hi fake instance ka reference chura sakti hai. Isliye fields `transient` rakho, ya enum lo. Enum serialization mein sirf constant ka **naam** likha jaata hai aur padhte waqt `Enum.valueOf` wahi constant deta hai.

**3. Cloning.** `Object.clone()` protected hai aur tumhari class `Cloneable` nahi, toh default mein safe ho. Khatra tab hai jab parent `Cloneable` implement karke public `clone()` deta hai:

```java
public class CloneAttack {
    static class BaseService implements Cloneable {                  // someone made the parent cloneable
        @Override public BaseService clone() {
            try { return (BaseService) super.clone(); }
            catch (CloneNotSupportedException e) { throw new AssertionError(e); }
        }
    }

    static final class Registry extends BaseService {
        static final Registry INSTANCE = new Registry();
        private Registry() {}
    }

    static final class SafeRegistry extends BaseService {
        static final SafeRegistry INSTANCE = new SafeRegistry();
        private SafeRegistry() {}

        @Override public SafeRegistry clone() {                      // block the inherited copy
            throw new UnsupportedOperationException("singleton cannot be cloned");
        }
    }

    public static void main(String[] args) {
        System.out.println("clone == INSTANCE? " + (Registry.INSTANCE.clone() == Registry.INSTANCE));   // false
        try {
            SafeRegistry.INSTANCE.clone();
        } catch (UnsupportedOperationException e) {
            System.out.println(e.getMessage());                      // singleton cannot be cloned
        }
    }
}
```

Parent ka `clone()` checked exception declare nahi karta, isliye override `CloneNotSupportedException` nahi phenk sakta; unchecked exception do (ya `INSTANCE` lautao). Enum mein ye kaam pehle se hua hai: `Enum.clone()` `final` hai aur hamesha `CloneNotSupportedException` deta hai.

| Variant | Reflection | Serialization | Cloning |
|---|---|---|---|
| Eager | ✓ constructor guard ke saath | `readResolve` chahiye | ✓ jab tak `Cloneable` inherit na ho |
| Lazy + synchronized | ✗ guard adhoora | `readResolve` chahiye | Same |
| DCL | ✗ guard adhoora | `readResolve` chahiye | Same |
| Holder | ✓ guard ke saath | `readResolve` chahiye | Same |
| Enum | ✓ JVM guarantee | ✓ built-in | ✓ `Enum.clone()` final |

::: note
"Ek instance per JVM" bhi poora sach nahi. Static field **class** ka hai, aur JVM mein class ki identity hai naam + class loader. Same class do loaders se load hui (app servers, plugin systems, Spring Boot DevTools ka restart class loader) toh do `INSTANCE`. Sahi bolna: ek instance per class loader. Cluster mein har pod ka apna; cluster-wide "ek" chahiye toh DB, Redis ya leader election.
:::

### Spring ka singleton scope GoF Singleton nahi hai

Spring mein har bean by default `singleton` scope ka hota hai. Naam same hai, matlab alag:

```java nocheck
@Configuration
class IdConfig {
    @Bean IdGenerator orderIds()  { return new SequentialIds("ORD"); }
    @Bean IdGenerator refundIds() { return new SequentialIds("REF"); }   // same class, a second singleton bean
}

var a = new AnnotationConfigApplicationContext(IdConfig.class);
var b = new AnnotationConfigApplicationContext(IdConfig.class);

a.getBean("orderIds") == a.getBean("orderIds");    // true : one instance per bean definition per container
a.getBean("orderIds") == a.getBean("refundIds");   // false: two bean definitions of the same class
a.getBean("orderIds") == b.getBean("orderIds");    // false: two containers
new SequentialIds("X");                            // compiles: Spring never made the constructor private
```

| | GoF Singleton | Spring singleton scope |
|---|---|---|
| Kaun enforce karta hai | Class khud (private constructor) | Container, bean definition ke level pe |
| Kitne instances | Ek per class loader | Ek per bean definition per container |
| `new` kar sakte ho? | Nahi | Haan, normal class hai |
| Dependency kaise milti hai | Class khud `getInstance()` se laati hai | Constructor injection |
| Test mein replace | Mushkil | Fake/mock pass karo |
| Kab banta hai | Variant pe depend | Default: context startup pe; `@Lazy` se pehli zaroorat pe |

Spring ka singleton container ka **lifecycle decision** hai, class ke andar ghusa rule nahi; isliye ek class ke do beans normal hain. Common baat: singleton bean ko saare request threads ek saath use karte hain, toh wo **stateless** ya thread-safe ho (Trap 7). Baaki scopes aur singleton mein prototype inject karne wali problem [spring-02](#/topic/spring-02) mein.

### Global state, testability aur DI wala raasta

Singleton pe "anti-pattern" ka label "ek instance" ki wajah se nahi, "global access" ki wajah se lagta hai:

```java
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

public class TestabilityDemo {
    // ---------- Before: a hidden global dependency ----------
    enum GlobalIds {
        INSTANCE;
        private final AtomicLong next = new AtomicLong(1);
        String nextId() { return "ORD-" + next.getAndIncrement(); }
    }

    static final class OrderServiceV1 {
        String place(String item) {
            return GlobalIds.INSTANCE.nextId() + ":" + item;         // not visible in the constructor or signature
        }
    }

    // ---------- After: the dependency is an interface, passed in ----------
    interface IdGenerator { String nextId(); }

    static final class SequentialIds implements IdGenerator {       // an ordinary class, no static state
        private final AtomicLong next = new AtomicLong(1);
        @Override public String nextId() { return "ORD-" + next.getAndIncrement(); }
    }

    static final class OrderService {
        private final IdGenerator ids;
        OrderService(IdGenerator ids) { this.ids = Objects.requireNonNull(ids); }
        String place(String item) { return ids.nextId() + ":" + item; }
    }

    public static void main(String[] args) {
        // "Test 1" and "test 2" share the global counter: results depend on test order
        System.out.println(new OrderServiceV1().place("pen"));       // ORD-1:pen
        System.out.println(new OrderServiceV1().place("pen"));       // ORD-2:pen  <- a test expecting ORD-1 fails

        // Production wiring: ONE SequentialIds, created here and shared on purpose
        IdGenerator shared = new SequentialIds();
        OrderService checkout = new OrderService(shared);
        OrderService reorder = new OrderService(shared);
        System.out.println(checkout.place("pen") + " " + reorder.place("ink"));   // ORD-1:pen ORD-2:ink

        // Test wiring: a fixed fake, no global state to reset
        OrderService underTest = new OrderService(() -> "TEST-ID");
        System.out.println(underTest.place("pen"));                  // TEST-ID:pen
    }
}
```

Teen dikkatein:

- **Hidden dependency.** `OrderServiceV1` ka constructor kuch nahi maangta, par andar global counter pe tika hai; signature se pata hi nahi chalta.
- **Tests ek doosre ko chhoote hain.** Global state reset nahi hoti, toh result test order pe depend karta hai aur parallel tests flaky ho jaate hain.
- **Replace nahi kar sakte.** Fixed id, fake clock ya failing dependency test mein nahi daal sakte. Ye Dependency Inversion ka ulta hai ([lld-02](#/topic/lld-02)).

DI version mein `SequentialIds` normal class hai, aur "ek hi instance" ka faisla **composition root** leta hai (tumhara `main`, ya Spring container): ek object banao, sabko pass karo. Interview line: "Single instance chahiye, global access nahi."

### JDK aur Spring mein Singleton

- **`Runtime.getRuntime()`**: classic eager singleton. JDK source mein seedha `private static final Runtime currentRuntime = new Runtime();` hai.
- **`Comparator.naturalOrder()`**: andar `Comparators.NaturalOrderComparator.INSTANCE` lautata hai, jo ek **enum** hai. JDK khud enum singleton use karta hai.
- **`Collections.emptyList()`, `List.of()`, `Optional.empty()`**: hamesha ek hi shared immutable object. Strictly ye "static factory se cached instance" hai, par idea wahi: object immutable hai, toh ek se kaam chal jaata hai.
- **Spring**: har default-scope bean. Container inhe `DefaultSingletonBeanRegistry` mein rakhta hai aur har injection pe wahi object deta hai.

### Kab use karein, kab nahi

Use karo jab cheez sach mein process mein ek hi honi chahiye **aur** stateless ya thread-safe hai: config snapshot, metrics registry, id generator, in-memory cache, connection pool. Spring app mein ye sab beans hote hain, toh hand-written Singleton ki zaroorat kam hi padti hai.

Mat karo jab bas parameters pass karne se bachna ho (wo fancy naam wala global variable hai), jab state kisi request ya user ki ho (cart, current user), ya jab kal do chahiye ho sakte hon (multi-tenant config, read replica). Singleton ko do instances mein badalna har caller ko chhoota hai; DI wale design mein sirf wiring badalti hai.

### Pitfalls

- **Lazy bina synchronization**: do instances (Trap 2).
- **Static initialization order**: `INSTANCE` ke neeche wale static initializers constructor ka kaam reset kar dete hain (Trap 1).
- **Constructor mein exception**: static-init wale singletons ki class us JVM mein hamesha ke liye unusable (Trap 3).
- **Memory leak**: singleton app ke saath zinda rehta hai; usme growing `Map`, listeners ya bina eviction ka cache kabhi GC nahi hoga.
- **Mutable shared state**: sabse common production bug, khaaskar Spring beans mein (Trap 7).

### Machine-coding round mein Singleton

Parking Lot, Logger, Rate Limiter, in-memory repository: interviewer aksar poochta hai, "ParkingLot ko singleton banaoge?" Achha jawab do hisson mein:

1. "System mein ek lot hai, toh `main` mein ek instance bana ke gates aur services ko pass kar raha hoon; testing aur multi-lot extension dono aasaan."
2. "Class-level guarantee chahiye toh holder ya enum, aur andar ki state (`ConcurrentHashMap`, `AtomicLong`, locks) thread-safe."

[Logger](#/topic/lld-m10) mein singleton lagbhag expected hai; [Parking Lot](#/topic/lld-m01) mein dono jawab chalte hain agar reasoning saaf ho. Thread-safe variants ki coding practice [mt-14](#/topic/mt-14) mein.

## Factory: teen cheezein, ek naam

"Yahan factory lagao" bolne wala teen mein se koi bhi cheez matlab kar sakta hai:

| | Simple factory | Factory Method (GoF) | Static factory method (Effective Java) |
|---|---|---|---|
| Kya hai | Ek class/method jo input dekh ke sahi concrete object banata hai | Base class ka overridable method; **subclass** decide karti hai kaunsa product bane | Class ka apna naam wala static method, constructor ki jagah |
| GoF pattern? | Nahi, idiom hai | Haan | Nahi, Effective Java Item 1 |
| Mechanism | `switch` ya `Map`, ek jagah | Inheritance + override | Static method, aksar private constructor ke saath |
| Kya decouple karta hai | Client ko concrete classes se | Base/framework code ko product ki class se | Caller ko constructor ki limits se |
| Example | `SenderFactory.create(SMS)` | `Iterable.iterator()`, `ReportJob.createWriter()` | `List.of`, `Integer.valueOf`, `Money.ofRupees` |

Ek chautha cousin bhi hai, **Abstract Factory**: related objects ki poori family ek saath banana (light theme ka button + checkbox + dialog). Wo [lld-06](#/topic/lld-06) mein hai.

### Problem: `new` har jagah

```java
public class NewEverywhere {
    interface NotificationSender { void send(String to, String msg); }

    static final class SmsSender implements NotificationSender {
        private final String senderId;
        SmsSender(String senderId) { this.senderId = senderId; }
        public void send(String to, String msg) { System.out.println("SMS[" + senderId + "] " + to + ": " + msg); }
    }

    static final class EmailSender implements NotificationSender {
        private final String from;
        EmailSender(String from) { this.from = from; }
        public void send(String to, String msg) { System.out.println("EMAIL[" + from + "] " + to + ": " + msg); }
    }

    static final class OtpService {
        void sendOtp(String channel, String to) {
            NotificationSender sender;
            if (channel.equals("SMS")) sender = new SmsSender("SHOPIN");          // concrete class + config here...
            else if (channel.equals("EMAIL")) sender = new EmailSender("otp@shop.in");
            else throw new IllegalArgumentException("unknown channel " + channel);
            sender.send(to, "OTP 4821");
        }
    }

    static final class OrderAlerts {
        void shipped(String channel, String to) {
            NotificationSender sender;
            if (channel.equals("SMS")) sender = new SmsSender("SHOPIN");          // ...and the same chain again here
            else if (channel.equals("EMAIL")) sender = new EmailSender("orders@shop.in");
            else throw new IllegalArgumentException("unknown channel " + channel);
            sender.send(to, "your order has shipped");
        }
    }

    public static void main(String[] args) {
        new OtpService().sendOtp("SMS", "98xxxx1234");               // SMS[SHOPIN] 98xxxx1234: OTP 4821
        new OrderAlerts().shipped("EMAIL", "asha@mail.com");         // EMAIL[orders@shop.in] asha@mail.com: your order has shipped
        // Adding PUSH means finding and editing every if-else chain like these two
    }
}
```

Dard kahan hai: (1) har client ko concrete classes **aur unka config** (`"SHOPIN"`, from address) pata hai; (2) wahi if-else chain do jagah hai, kal teen hogi; (3) naya `PUSH` channel matlab har chain dhoondh ke edit karo, yaani shotgun surgery; (4) test mein fake sender nahi daal sakte, kyunki `new` andar hard-coded hai.

### Simple factory

Creation ko ek jagah le aao:

```java
public class SimpleFactoryDemo {
    enum Channel { SMS, EMAIL, PUSH }

    interface NotificationSender { String send(String to, String msg); }

    record SmsSender(String senderId) implements NotificationSender {
        public String send(String to, String msg) { return "SMS[" + senderId + "] " + to + ": " + msg; }
    }
    record EmailSender(String from) implements NotificationSender {
        public String send(String to, String msg) { return "EMAIL[" + from + "] " + to + ": " + msg; }
    }
    record PushSender(String appId) implements NotificationSender {
        public String send(String to, String msg) { return "PUSH[" + appId + "] " + to + ": " + msg; }
    }

    // Simple factory: the ONLY place that knows the concrete classes and their config
    static final class SenderFactory {
        static NotificationSender create(Channel channel) {
            return switch (channel) {                                // exhaustive over the enum: no default
                case SMS -> new SmsSender("SHOPIN");
                case EMAIL -> new EmailSender("noreply@shop.in");
                case PUSH -> new PushSender("shop-android");
            };
        }
    }

    public static void main(String[] args) {
        for (Channel c : Channel.values()) {
            System.out.println(SenderFactory.create(c).send("asha", "OTP 4821"));
        }
        // SMS[SHOPIN] asha: OTP 4821
        // EMAIL[noreply@shop.in] asha: OTP 4821
        // PUSH[shop-android] asha: OTP 4821
    }
}
```

Ab clients sirf `NotificationSender` interface aur `Channel` enum jaante hain. Enum + exhaustive `switch` ka bonus: `Channel` mein `WHATSAPP` jodoge toh ye `switch` **compile error** dega ("the switch expression does not cover all possible input values"), runtime surprise nahi.

Limitation: naya type matlab factory class edit. Ye halka sa Open/Closed violation hai, par ek hi jagah aur compiler-checked. Zyada tar machine-coding problems ke liye simple factory hi sahi default hai. Har jagah registry mat bana do.

### Registry-based factory: Open/Closed tak

Jab types bahar se plug hone chahiye (naye channels, plugins, config-driven types), toh factory ko concrete classes se bhi azaad karo. Factory ke andar sirf ek `Map<Key, Supplier<T>>`:

```java
import java.util.*;
import java.util.function.Supplier;

public class RegistryFactoryDemo {
    interface NotificationSender { String send(String to, String msg); }

    record SmsSender(String senderId) implements NotificationSender {
        public String send(String to, String msg) { return "SMS[" + senderId + "] " + to + ": " + msg; }
    }
    record EmailSender(String from) implements NotificationSender {
        public String send(String to, String msg) { return "EMAIL[" + from + "] " + to + ": " + msg; }
    }

    // Registry-based factory: knows NO concrete class. Closed for modification, open for extension.
    static final class SenderFactory {
        private final Map<String, Supplier<? extends NotificationSender>> registry;

        SenderFactory(Map<String, Supplier<? extends NotificationSender>> registry) {
            this.registry = Map.copyOf(registry);                    // immutable after construction: safe to share
        }

        NotificationSender create(String channel) {
            Supplier<? extends NotificationSender> maker = registry.get(channel);
            if (maker == null) {
                throw new IllegalArgumentException("no sender for '" + channel + "', known: " + new TreeSet<>(registry.keySet()));
            }
            return maker.get();
        }
    }

    // Added months later in a NEW file. SenderFactory is not touched.
    record WhatsAppSender(String businessId) implements NotificationSender {
        public String send(String to, String msg) { return "WA[" + businessId + "] " + to + ": " + msg; }
    }

    public static void main(String[] args) {
        // Wiring code (main, or a Spring @Configuration) is the only place that lists the implementations
        SenderFactory factory = new SenderFactory(Map.of(
                "SMS", () -> new SmsSender("SHOPIN"),
                "EMAIL", () -> new EmailSender("noreply@shop.in"),
                "WHATSAPP", () -> new WhatsAppSender("shop-wa")));    // the new channel = one registration line

        for (String channel : List.of("SMS", "WHATSAPP")) {
            System.out.println(factory.create(channel).send("asha", "order shipped"));
        }
        try {
            factory.create("FAX");
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());
        }
        // SMS[SHOPIN] asha: order shipped
        // WA[shop-wa] asha: order shipped
        // no sender for 'FAX', known: [EMAIL, SMS, WHATSAPP]
    }
}
```

`SenderFactory` mein ek bhi concrete class ka naam nahi. WhatsApp aaya toh ek nayi class aur wiring mein ek line; factory **closed for modification, open for extension** rahi ([OCP, lld-02](#/topic/lld-02)). Interview mein ye decisions bolo:

- **`Supplier` vs `Function`**: creation ko input chahiye (number plate, amount) toh `Function<String, Vehicle>`, jaise worked example mein.
- **Naya object ya shared?** Supplier har baar `new` kare ya cached stateless object de, ye factory ka faisla hai, caller ka nahi. Lifecycle chhupana factory ki asli taakat hai.
- **Thread-safety**: registry startup pe banao aur read-only rakho (`Map.copyOf`); runtime registration chahiye toh `ConcurrentHashMap`.
- **Enum key vs String key**: enum mein typo impossible par set closed; String sach mein open (plugins, config) par galat key runtime pe pakdi jaati hai. Unknown key pe known keys ke saath fail fast karo, `null` kabhi mat lautao.

Spring mein ye almost free hai: same interface ke saare beans ek `Map` mein inject ho jaate hain, key = bean name:

```java nocheck
@Component("SMS")   class SmsSender   implements NotificationSender { /* ... */ }
@Component("EMAIL") class EmailSender implements NotificationSender { /* ... */ }

@Component
class SenderFactory {
    private final Map<String, NotificationSender> senders;

    SenderFactory(Map<String, NotificationSender> senders) {   // Spring injects bean name -> bean
        this.senders = Map.copyOf(senders);
    }

    NotificationSender get(String channel) {
        NotificationSender s = senders.get(channel);
        if (s == null) throw new IllegalArgumentException("unknown channel " + channel + ", known: " + senders.keySet());
        return s;                                              // shared singleton beans: keep them stateless
    }
}
```

Naya channel = ek nayi `@Component` class. `SenderFactory` ko chhuna bhi nahi padta.

### Factory Method (GoF)

**Intent:** object banane ka ek method do, par **kaunsi class** banegi ye subclasses decide karein. GoF ise "virtual constructor" bhi kehte hain. Creator (base class) ke paas asli workflow hota hai, aur usme ek step "product banao" hota hai jo abstract ya overridable hai.

```mermaid
classDiagram
    class ReportJob {
        <<abstract>>
        +run(rows) String
        #createWriter() ReportWriter*
    }
    class ReportWriter
    <<interface>> ReportWriter
    ReportJob <|-- CsvReportJob
    ReportJob <|-- JsonReportJob
    ReportWriter <|.. CsvWriter
    ReportWriter <|.. JsonWriter
    ReportJob ..> ReportWriter : uses
    CsvReportJob ..> CsvWriter : creates
    JsonReportJob ..> JsonWriter : creates
```

```java
import java.util.*;
import java.util.function.Supplier;

public class FactoryMethodDemo {
    record Row(String sku, int qty) {}

    // Product
    interface ReportWriter {
        void header();
        void row(Row r);
        String finish();
    }

    // Concrete products
    static final class CsvWriter implements ReportWriter {
        private final StringBuilder sb = new StringBuilder();
        public void header() { sb.append("sku,qty\n"); }
        public void row(Row r) { sb.append(r.sku()).append(',').append(r.qty()).append('\n'); }
        public String finish() { return sb.toString().strip(); }
    }

    static final class JsonWriter implements ReportWriter {
        private final StringJoiner items = new StringJoiner(",", "[", "]");
        public void header() {}
        public void row(Row r) { items.add("{\"sku\":\"" + r.sku() + "\",\"qty\":" + r.qty() + "}"); }
        public String finish() { return items.toString(); }
    }

    // Creator: owns the workflow, but lets subclasses decide WHICH writer to create
    abstract static class ReportJob {
        final String run(List<Row> rows) {                          // the creator's real job
            ReportWriter w = createWriter();                         // the factory method call
            w.header();
            rows.stream().filter(r -> r.qty() > 0).forEach(w::row);  // shared rule: skip empty rows
            return w.finish();
        }

        protected abstract ReportWriter createWriter();              // the factory method
    }

    // Concrete creators
    static final class CsvReportJob extends ReportJob {
        @Override protected ReportWriter createWriter() { return new CsvWriter(); }
    }

    static final class JsonReportJob extends ReportJob {
        @Override protected ReportWriter createWriter() { return new JsonWriter(); }
    }

    // Modern alternative: pass the factory in as a Supplier (composition, no subclass per product)
    static final class ReportJob2 {
        private final Supplier<? extends ReportWriter> writers;
        ReportJob2(Supplier<? extends ReportWriter> writers) { this.writers = writers; }

        String run(List<Row> rows) {
            ReportWriter w = writers.get();
            w.header();
            rows.stream().filter(r -> r.qty() > 0).forEach(w::row);
            return w.finish();
        }
    }

    public static void main(String[] args) {
        List<Row> rows = List.of(new Row("pen", 3), new Row("ink", 0), new Row("book", 1));
        System.out.println(new CsvReportJob().run(rows));
        System.out.println(new JsonReportJob().run(rows));
        System.out.println(new ReportJob2(JsonWriter::new).run(rows));
    }
}
```

Output:

```text
sku,qty
pen,3
book,1
[{"sku":"pen","qty":3},{"sku":"book","qty":1}]
[{"sku":"pen","qty":3},{"sku":"book","qty":1}]
```

`ReportJob.run()` ko nahi pata writer CSV hai ya JSON; wo bas `createWriter()` call karta hai. Yahi Factory Method hai: **base class ka code product ki concrete class se decoupled**, aur decision inheritance se subclass ke paas. Ye aksar Template Method ([lld-10](#/topic/lld-10)) ka ek step hota hai.

JDK ka sabse famous factory method **`Iterable.iterator()`** hai. For-each loop sirf `iterator()` call karta hai; `ArrayList` apna private `Itr` deta hai, `HashSet` andar ke `HashMap` ka key iterator. Spring ka `AbstractFactoryBean` subclass se `createInstance()` override karwata hai: wo bhi factory method hai.

Modern variant `ReportJob2` hai: subclass ki jagah factory ko `Supplier` ke roop mein constructor mein do. Har format ke liye nayi subclass ki jagah ek class aur `JsonWriter::new`; ye composition over inheritance hai ([lld-03](#/topic/lld-03)). Interview mein GoF shape samjhao, par code mein Supplier wala version zyada flexible hai.

::: warn
Factory method ko **constructor se kabhi call mat karo**. Base class ka constructor subclass ke field assignments se pehle chalta hai, toh override ko subclass ke fields abhi `null`/0 dikhte hain (Trap 8). Effective Java ka rule hai: constructors overridable methods call na karein.
:::

### Static factory methods (Effective Java Item 1)

Ye GoF wala Factory Method nahi hai; ye class ka ek `static` method hai jo constructor ki jagah object deta hai. Effective Java ka pehla item yahi hai, aur iske fayde constructor ki limits todte hain:

1. **Naam hota hai.** `Discount.percent(10)` vs `new Discount(10, true)`: `true` ka matlab kisi ko nahi pata. Same parameter types ke do constructors ban nahi sakte; do naam wali factories ban sakti hain.
2. **Har baar naya object zaroori nahi**: `Integer.valueOf`, `Boolean.valueOf`, `List.of()` cached/shared instance dete hain.
3. **Return type ka koi bhi subtype**, chahe wo class public na ho. `List.of` ki asli classes `ImmutableCollections` ke andar chhupi hain.
4. **Input ke hisaab se class badal sakti hai.** `EnumSet.noneOf` 64 tak constants pe `RegularEnumSet` (ek `long` bitmask) deta hai, usse zyada pe `JumboEnumSet`.
5. **Implementation class abhi exist bhi na kare.** Service-provider frameworks (JDBC ka `DriverManager.getConnection`, `ServiceLoader`) runtime pe implementation dhoondhte hain.

Nuksaan: sirf private constructors wali class subclass nahi ho sakti (aksar achha hi hai), aur Javadoc mein ye constructors ki tarah alag nahi dikhte. Isliye naming conventions follow karo: `from` (conversion), `of` (kai values), `valueOf`, `getInstance` (shared ho sakta hai), `newInstance`/`create` (har baar naya), `getType`/`newType` (factory doosri class pe, jaise `Files.newBufferedReader`).

```java
public class StaticFactoryDemo {
    sealed interface Discount permits NoDiscount, Percent, Flat {
        long apply(long paise);

        // Static factories: named, validated, may cache, may return any permitted subtype
        static Discount none() { return NoDiscount.INSTANCE; }                // always the same object

        static Discount percent(int pct) {
            if (pct < 0 || pct > 100) throw new IllegalArgumentException("bad percent " + pct);
            return pct == 0 ? none() : new Percent(pct);                     // 0% is just "no discount"
        }

        static Discount flat(long paise) {
            if (paise < 0) throw new IllegalArgumentException("bad amount " + paise);
            return paise == 0 ? none() : new Flat(paise);
        }

        static Discount fromCoupon(String code) {                            // parse + pick the subtype
            if (code.startsWith("PCT")) return percent(Integer.parseInt(code.substring(3)));
            if (code.startsWith("OFF")) return flat(Long.parseLong(code.substring(3)) * 100);
            return none();
        }
    }

    enum NoDiscount implements Discount {
        INSTANCE;
        public long apply(long paise) { return paise; }
        @Override public String toString() { return "NoDiscount"; }
    }
    record Percent(int pct) implements Discount {
        public long apply(long paise) { return paise - paise * pct / 100; }
    }
    record Flat(long off) implements Discount {
        public long apply(long paise) { return Math.max(0, paise - off); }
    }

    public static void main(String[] args) {
        long bill = 50_000;                                                   // Rs 500.00
        for (String code : new String[] {"PCT10", "OFF150", "PCT0", "WELCOME"}) {
            Discount d = Discount.fromCoupon(code);
            System.out.println(code + " -> " + d + " -> " + d.apply(bill));
        }
        System.out.println(Discount.percent(0) == Discount.none());          // true: cached, no new object
        // PCT10 -> Percent[pct=10] -> 45000
        // OFF150 -> Flat[off=15000] -> 35000
        // PCT0 -> NoDiscount -> 50000
        // WELCOME -> NoDiscount -> 50000
        // true
    }
}
```

`percent(0)` validate bhi karta hai aur shared `none()` bhi lautata hai; `fromCoupon` input dekh ke subtype chunta hai. Yahi idea [lld-01](#/topic/lld-01) ke `Money.ofRupees` mein tha. Aur `NoDiscount` ek static factory ke peeche chhupa enum singleton hai. JDK mein ye har jagah hai:

```java
import java.text.NumberFormat;
import java.time.DayOfWeek;
import java.util.*;
import java.util.concurrent.*;

public class JdkFactories {
    public static void main(String[] args) {
        // 1. Caching: valueOf may hand back an existing object
        System.out.println(Integer.valueOf(127) == Integer.valueOf(127));   // true  (cached -128..127)
        System.out.println(Integer.valueOf(128) == Integer.valueOf(128));   // false (new objects)
        System.out.println(List.of() == List.of());                         // true  (one shared empty list)

        // 2. Return type is an interface; the real class is hidden and can vary with the input
        System.out.println(List.of(1).getClass().getSimpleName());          // List12
        System.out.println(List.of(1, 2, 3).getClass().getSimpleName());    // ListN
        System.out.println(EnumSet.noneOf(DayOfWeek.class).getClass().getSimpleName());  // RegularEnumSet

        // 3. getInstance: subclass picked from the locale
        System.out.println(Calendar.getInstance(Locale.of("en", "IN")).getClass().getSimpleName());  // GregorianCalendar
        System.out.println(Calendar.getInstance(Locale.of("th", "TH")).getClass().getSimpleName());  // BuddhistCalendar
        System.out.println(NumberFormat.getInstance(Locale.of("en", "IN")).getClass().getSimpleName());  // DecimalFormat
        NumberFormat compact = NumberFormat.getCompactNumberInstance(Locale.US, NumberFormat.Style.SHORT);
        System.out.println(compact.getClass().getSimpleName() + " " + compact.format(25_000));        // CompactNumberFormat 25K

        // 4. Executors: named factories that hide long constructors
        ExecutorService fixed = Executors.newFixedThreadPool(2);
        ExecutorService virtual = Executors.newVirtualThreadPerTaskExecutor();
        System.out.println(fixed.getClass().getSimpleName() + " / " + virtual.getClass().getSimpleName());
        // ThreadPoolExecutor / ThreadPerTaskExecutor
        fixed.shutdown();
        virtual.shutdown();
    }
}
```

- **`Integer.valueOf`** (aur autoboxing, jo andar `valueOf` hi call karta hai) -128 se 127 tak cached objects deta hai; upper limit `-XX:AutoBoxCacheMax` se badh sakti hai. Isliye wrappers ko `==` se compare karna bug hai, aur `new Integer(...)` Java 9 se deprecated hai.
- **`List.of`** ka return type `List` hai, asli class `List12`/`ListN` (package-private, immutable). JDK kal nayi class laaye, tumhara code nahi badlega.
- **`Calendar.getInstance`** locale dekh ke class chunta hai (Thai locale pe `BuddhistCalendar`). **`NumberFormat.getInstance`** `DecimalFormat` deta hai, `getCompactNumberInstance` `CompactNumberFormat`.
- **`Executors.newFixedThreadPool(2)`** andar se `new ThreadPoolExecutor(2, 2, 0L, MILLISECONDS, new LinkedBlockingQueue<>())` hai: lambe constructor ka naam wala shortcut. `newVirtualThreadPerTaskExecutor()` package-private `ThreadPerTaskExecutor` deta hai jise tum `new` kar hi nahi sakte. Pools [mt-06](#/topic/mt-06) mein.

### Spring: BeanFactory, `@Bean` aur FactoryBean

Spring container khud ek badi factory hai:

- **`BeanFactory`** container ka root interface hai (`getBean(...)`), `ApplicationContext` usi ka extended roop. Bean definitions registry hain, container factory.
- **`@Bean` method ek factory method hai**: bean definition mein wo "factory method" ke roop mein hi record hota hai. `@Configuration` class (default `proxyBeanMethods = true`) ka CGLIB subclass banta hai, jo ek `@Bean` method se doosre ko call karne pe container ka singleton lautata hai (Trap 6).
- **`FactoryBean<T>`** tab jab creation itna complex ho ki `@Bean` method kaafi na lage, ya library ko reusable creation logic dena ho. Bean ka naam product ko milta hai, factory `&` prefix se:

```java nocheck
@Component("paymentClient")
class PaymentClientFactoryBean implements FactoryBean<PaymentClient> {
    @Value("${payments.base-url}") private String baseUrl;

    @Override public PaymentClient getObject() {               // the complex creation lives here
        return PaymentClient.builder().baseUrl(baseUrl).timeout(Duration.ofSeconds(2)).retries(3).build();
    }

    @Override public Class<?> getObjectType() { return PaymentClient.class; }
    // isSingleton() defaults to true: the product is created once and cached
}

ctx.getBean("paymentClient");    // the PaymentClient (the product)
ctx.getBean("&paymentClient");   // the PaymentClientFactoryBean itself
```

Tumhara `OrderRepository extends JpaRepository<Order, Long>` sirf interface hai; implementation Spring Data ka `JpaRepositoryFactoryBean` banata hai. `LocalContainerEntityManagerFactoryBean` bhi `EntityManagerFactory` ka `FactoryBean` hai. `BeanFactory` (container) aur `FactoryBean` (container ke andar ek bean jo doosra object banata hai) ka farak classic interview question hai.

### Kab use karein, kab nahi

Factory lo jab concrete class **runtime pe decide** hoti hai (user input, config, request type), jab creation mein logic hai (config, validation, caching) jo kai callers repeat kar rahe hain, ya jab clients ko interface pe rakhna hai aur tests mein fake daalna hai.

Mat lo jab ek hi implementation hai aur variation expected nahi (`new OrderService(repo)` bilkul theek hai), jab simple value object hai (record constructor ya static `of` kaafi hai, `MoneyFactory` nahi), ya jab "factory of factories" ban raha hai bina doosri family ke.

### Pitfalls

- **Factory mein business logic.** Factory ka kaam object banana hai; pricing ya eligibility ke rules product ya service mein.
- **Unknown type pe `null` return.** NPE kahin door aayega. Known keys ke saath fail fast karo.
- **Mutable registry bina thread-safety.** Startup ke baad registry immutable rakho.
- **Subclass explosion.** Har product ke liye creator subclass ban rahi hai toh `Supplier` pass karo.
- **Constructor se factory method call** (Trap 8).
- **Static factory ka chhupa contract.** `List.of` immutable hai aur `null` reject karta hai; return type `List` hai par `add` `UnsupportedOperationException` deta hai.

### Machine-coding round mein Factory

Almost har problem mein ek creation point hota hai:

| Problem | Factory kya banati hai |
|---|---|
| [Parking Lot](#/topic/lld-m01) | Vehicle type → `Bike`/`Car`/`Truck`; slot type |
| [Splitwise](#/topic/lld-m04) | Split type (`EQUAL`, `EXACT`, `PERCENT`) → split object |
| [Chess](#/topic/lld-m08) | Piece type → `King`, `Queen`, ... |
| [Food Delivery](#/topic/lld-m15), [BookMyShow](#/topic/lld-m05) | Payment mode → `PaymentProcessor`; channel → `NotificationSender` |
| Command-input wale problems | Input line → `Command` object |

Presentation tip: interviewer ko bolo "creation ek jagah hai, baaki code interface pe chalta hai". Round ke end mein naya type aaye toh dikhao ki change sirf ek nayi class aur ek registration line hai.

## Worked mini design: parking entry gate

Dono patterns ek saath, machine-coding style. Requirements: (1) gate pe vehicle type aur number plate aata hai, ticket milta hai; (2) types abhi bike/car/truck hain, aage badhenge; (3) do gates parallel chalte hain aur ticket ids poore lot mein unique hone chahiye; (4) galat plate reject ho.

| Class | Pattern / role |
|---|---|
| `VehicleFactory` | Registry factory: `EnumMap<VehicleType, Function<String, Vehicle>>`, startup pe check ki har type ka maker hai |
| `TicketIds` / `SequentialTicketIds` | "Ek hi instance" chahiye, par DI se: composition root ek banata hai, dono gates share karte hain |
| `EntryGate` | Client: sirf factory aur `TicketIds` interface jaanta hai |
| `Bike`, `Car`, `Truck` | Products (records) |

```mermaid
classDiagram
    class Vehicle
    <<interface>> Vehicle
    class TicketIds
    <<interface>> TicketIds
    EntryGate --> VehicleFactory
    EntryGate --> TicketIds
    TicketIds <|.. SequentialTicketIds
    VehicleFactory ..> Vehicle : creates
    Vehicle <|.. Bike
    Vehicle <|.. Car
    Vehicle <|.. Truck
```

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;

public class ParkingEntryDemo {
    enum VehicleType { BIKE, CAR, TRUCK }

    interface Vehicle { String plate(); VehicleType type(); }
    record Bike(String plate) implements Vehicle  { public VehicleType type() { return VehicleType.BIKE; } }
    record Car(String plate) implements Vehicle   { public VehicleType type() { return VehicleType.CAR; } }
    record Truck(String plate) implements Vehicle { public VehicleType type() { return VehicleType.TRUCK; } }

    // Factory: the one place that maps a type to a concrete class
    static final class VehicleFactory {
        private final Map<VehicleType, Function<String, ? extends Vehicle>> makers;

        VehicleFactory(Map<VehicleType, Function<String, ? extends Vehicle>> makers) {
            EnumMap<VehicleType, Function<String, ? extends Vehicle>> copy = new EnumMap<>(VehicleType.class);
            copy.putAll(makers);
            for (VehicleType t : VehicleType.values()) {             // fail at startup, not at the gate
                if (!copy.containsKey(t)) throw new IllegalStateException("no maker for " + t);
            }
            this.makers = Collections.unmodifiableMap(copy);         // read-only after construction
        }

        Vehicle create(VehicleType type, String plate) {
            if (plate == null || !plate.matches("[A-Z]{2}\\d{2}[A-Z]{0,2}\\d{4}")) {
                throw new IllegalArgumentException("bad plate: " + plate);
            }
            return makers.get(type).apply(plate);
        }
    }

    // One shared id source: an ordinary class, made "single" by the wiring code
    interface TicketIds { String next(); }

    static final class SequentialTicketIds implements TicketIds {
        private final AtomicLong next = new AtomicLong(1);           // thread-safe: many gates call it at once
        @Override public String next() { return "T" + next.getAndIncrement(); }
    }

    record Ticket(String id, String gate, Vehicle vehicle) {}

    static final class EntryGate {
        private final String gateId;
        private final VehicleFactory vehicles;
        private final TicketIds ids;

        EntryGate(String gateId, VehicleFactory vehicles, TicketIds ids) {
            this.gateId = gateId;
            this.vehicles = vehicles;
            this.ids = ids;
        }

        Ticket admit(String type, String plate) {
            Vehicle v = vehicles.create(VehicleType.valueOf(type.toUpperCase()), plate);
            return new Ticket(ids.next(), gateId, v);
        }
    }

    public static void main(String[] args) throws Exception {
        // Composition root: build each shared object ONCE and pass it in
        VehicleFactory factory = new VehicleFactory(Map.of(
                VehicleType.BIKE, Bike::new,
                VehicleType.CAR, Car::new,
                VehicleType.TRUCK, Truck::new));
        TicketIds ids = new SequentialTicketIds();
        EntryGate north = new EntryGate("N", factory, ids);
        EntryGate south = new EntryGate("S", factory, ids);

        System.out.println(north.admit("car", "KA01AB1234"));
        System.out.println(south.admit("bike", "MH12XY0007"));
        try {
            north.admit("car", "not-a-plate");
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        // Rush hour: both gates issue 1000 tickets each, in parallel
        Set<String> issued = ConcurrentHashMap.newKeySet();
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            for (EntryGate gate : List.of(north, south)) {
                pool.submit(() -> {
                    for (int i = 0; i < 1000; i++) issued.add(gate.admit("truck", "DL01CA" + String.format("%04d", i)).id());
                });
            }
        }                                                            // close() waits for both tasks
        System.out.println("unique ticket ids: " + issued.size());
    }
}
```

Output:

```text
Ticket[id=T1, gate=N, vehicle=Car[plate=KA01AB1234]]
Ticket[id=T2, gate=S, vehicle=Bike[plate=MH12XY0007]]
rejected: bad plate: not-a-plate
unique ticket ids: 2000
```

Kya dhyan dena hai:

- Ek bhi `getInstance()` nahi, phir bhi poore lot mein ek hi id generator hai, kyunki `main` ne ek banaya aur dono gates ko diya. Test mein `() -> "T-FIXED"` pass karna ek line hai.
- Generator shared hai, isliye `AtomicLong`: parallel 2000 tickets, 2000 unique ids.
- `VehicleFactory` missing maker constructor mein hi pakad leta hai. `BUS` joda aur maker bhoole, toh app start hi nahi hoga; gate pe pehli bus ka intezaar nahi.
- Factory ka map construction ke baad read-only hai, toh dono gates bina lock ke share karte hain.
- Naya `Bus` = ek record + ek enum constant + ek registration line. `EntryGate` untouched.

## Interview traps

Pehle khud socho, phir answer padho.

### Trap 1: eager singleton, counter zero?

```java
public class InitOrder {
    static final class Registry {
        private static final Registry INSTANCE = new Registry();
        private static int created = 0;                    // initialized AFTER INSTANCE, in textual order

        private Registry() { created++; }

        static Registry getInstance() { return INSTANCE; }
        static int created() { return created; }
    }

    public static void main(String[] args) {
        Registry.getInstance();
        System.out.println("instances created: " + Registry.created());
    }
}
```

**Answer: `instances created: 0`.** Static initializers textual order mein chalte hain. Pehle `INSTANCE` bana, constructor ne `created` ko 1 kiya, phir agli line `created = 0` ne use reset kar diya. Fix: counter ko `INSTANCE` se upar declare karo, ya explicit `= 0` hata do (default 0 hai, aur bina initializer ke field reset nahi hota).

### Trap 2: lazy singleton, chaar threads

```java
import java.util.*;
import java.util.concurrent.*;

public class LazyRace {
    static final class LazyConfig {
        private static LazyConfig instance;

        private LazyConfig() {
            try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }  // slow load
        }

        static LazyConfig getInstance() {                    // no synchronization
            if (instance == null) instance = new LazyConfig();
            return instance;
        }
    }

    public static void main(String[] args) throws Exception {
        Set<LazyConfig> seen = ConcurrentHashMap.newKeySet();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            for (int i = 0; i < 4; i++) {
                pool.submit(() -> { go.await(); return seen.add(LazyConfig.getInstance()); });
            }
            go.countDown();                                  // release all four threads together
        }
        System.out.println("distinct instances: " + seen.size());
    }
}
```

**Answer: sample output `distinct instances: 4`.** Mere paanchon runs mein 4 aaya, par 1 se 4 tak kuch bhi aa sakta hai. Chaaron threads ne `instance == null` dekha, phir sab ne apna object bana liya (check-then-act race). Slow constructor ne window bada kiya; production mein ye "kabhi kabhi" hota hai, jo aur bura hai. Fix: holder idiom, enum, ya `synchronized`/DCL with `volatile`.

### Trap 3: holder singleton ka constructor fail ho gaya

```java
public class HolderFailure {
    static final class PaymentConfig {
        private final String apiKey;

        private PaymentConfig() {
            apiKey = System.getenv("PAYMENT_API_KEY_DEMO");
            if (apiKey == null) throw new IllegalStateException("PAYMENT_API_KEY_DEMO missing");
        }

        private static final class Holder {
            static final PaymentConfig INSTANCE = new PaymentConfig();
        }

        static PaymentConfig getInstance() { return Holder.INSTANCE; }
    }

    public static void main(String[] args) {
        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                PaymentConfig.getInstance();
            } catch (Throwable t) {
                System.out.println("attempt " + attempt + ": " + t);
            }
        }
    }
}
```

**Answer (env variable set nahi hai):**

```text
attempt 1: java.lang.ExceptionInInitializerError
attempt 2: java.lang.NoClassDefFoundError: Could not initialize class HolderFailure$PaymentConfig$Holder
```

Class initialization ek hi baar try hoti hai. Fail hui toh class "erroneous" state mein chali jaati hai, aur us JVM mein har agli koshish `NoClassDefFoundError` deti hai; retry ka koi raasta nahi. Production mein log mein sirf `NoClassDefFoundError` dikhta hai aur log class path dhoondhte rehte hain, jabki asli wajah pehli exception thi. Eager aur enum singleton pe bhi yahi hota hai. Fix: fail-prone kaam (network, env, file) singleton ke static init se bahar rakho, ya startup pe explicitly validate karo.

### Trap 4: enum singleton pe reflection

```java
public class EnumReflection {
    enum Config { INSTANCE }

    public static void main(String[] args) {
        try {
            var ctor = Config.class.getDeclaredConstructor();
            ctor.setAccessible(true);
            System.out.println(ctor.newInstance() == Config.INSTANCE);
        } catch (Exception e) {
            System.out.println(e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }
}
```

**Answer: `NoSuchMethodException: EnumReflection$Config.<init>()`.** Enum ka constructor compiler ke hisaab se `(String name, int ordinal)` leta hai, toh no-arg constructor hai hi nahi. Sahi signature `getDeclaredConstructor(String.class, int.class)` se mil jaata hai, par `newInstance` pe `IllegalArgumentException: Cannot reflectively create enum objects` aata hai. Dono taraf se darwaza band hai.

### Trap 5: autoboxing aur static factory cache

```java
public class BoxCache {
    public static void main(String[] args) {
        Integer a = 100, b = 100;
        Integer c = 1000, d = 1000;
        System.out.println((a == b) + " " + (c == d) + " " + c.equals(d));
    }
}
```

**Answer: `true false true`.** Autoboxing `Integer.valueOf` call karta hai, jo -128..127 ke liye cached objects deta hai, toh `a` aur `b` same object hain. 1000 cache ke bahar hai, toh do alag objects aur `==` false. Default JVM settings pe yahi aata hai; `-XX:AutoBoxCacheMax` badla toh `c == d` bhi true ho sakta hai, isliye `==` pe kabhi bharosa mat karo. Wrappers hamesha `equals` se compare karo.

### Trap 6: `@Configuration(proxyBeanMethods = false)`

```java nocheck
@Configuration(proxyBeanMethods = false)
class AppConfig {
    @Bean IdGenerator ids() { return new SequentialIds(); }

    @Bean OrderService orderService()   { return new OrderService(ids()); }    // plain Java method call
    @Bean RefundService refundService() { return new RefundService(ids()); }
}
```

Kitne `SequentialIds` objects banenge?

**Answer: teen.** Ek container ne `ids` bean ke liye banaya, aur do `orderService()`/`refundService()` ke andar seedhi Java calls se. `proxyBeanMethods = false` ("lite mode") mein CGLIB proxy nahi banta, toh `ids()` ek normal method call hai. Default `@Configuration` (`proxyBeanMethods = true`) mein proxy call intercept karke container ka singleton lautata, aur ek hi object hota. Lite mode mein sahi tareeka hai dependency ko parameter se lena: `@Bean OrderService orderService(IdGenerator ids)`. Order aur refund ab alag counters pe chal rahe hain, toh duplicate ids wahi problem hai jisse chapter shuru hua tha.

### Trap 7: singleton bean mein request ka data

```java nocheck
@Service
public class CheckoutService {                       // singleton scope: ONE object for all requests
    private String currentUserId;                    // shared by every request thread

    public Receipt checkout(String userId, Cart cart) {
        this.currentUserId = userId;
        Receipt r = pricing.price(cart);             // meanwhile another request overwrites currentUserId
        return r.forUser(currentUserId);             // may now belong to someone else
    }
}
```

Kya galat hai?

**Answer: data race.** `CheckoutService` ka ek hi object saari request threads share karti hain. User A ne field set kiya, pricing ke beech user B ne overwrite kar diya, aur A ki receipt pe B ka id chala gaya. Load test mein hi dikhta hai, local pe kabhi nahi. Fix: request ka data method parameters aur local variables mein rakho; singleton beans stateless hon. Sach mein per-request state chahiye toh request scope ([spring-02](#/topic/spring-02)), par pehle design dobara socho.

### Trap 8: factory method ko constructor se call kiya

```java
public class CtorFactory {
    interface Channel { String send(String msg); }

    abstract static class Notifier {
        private final Channel channel;

        Notifier() {
            channel = createChannel();                       // factory method called from the constructor
        }

        protected abstract Channel createChannel();
        String notify(String msg) { return channel.send(msg); }
    }

    static final class SmsNotifier extends Notifier {
        private final String senderId;

        SmsNotifier(String senderId) {
            super();                                         // runs createChannel() first...
            this.senderId = senderId;                        // ...and only then sets the field
        }

        @Override protected Channel createChannel() {
            String id = senderId;                            // read while the parent constructor is still running
            return msg -> "SMS[" + id + "] " + msg;
        }
    }

    public static void main(String[] args) {
        System.out.println(new SmsNotifier("SHOPIN").notify("hello"));
    }
}
```

**Answer: `SMS[null] hello`.** `super()` pehle chalta hai, wo overridden `createChannel()` call karta hai, aur us waqt `senderId` abhi assign nahi hua (null). Ek aur twist: agar field `private final String senderId = "SHOPIN";` hota (compile-time constant), toh javac value inline kar deta aur output sahi aata. Isliye ye bug kabhi dikhta hai, kabhi nahi. Fix: product lazily pehli zaroorat pe banao, ya `Supplier`/product constructor parameter se lo.

::: card
@q Design pattern kya hota hai, aur GoF ki teen families kaunsi hain?
@a Pattern ek baar baar aane wali design problem ka naam wala, aazmaya hua solution shape hai, library code nahi. GoF book (1994) mein 23 patterns: Creational 5 (Singleton, Factory Method, Abstract Factory, Builder, Prototype), Structural 7 (Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy), Behavioral 11 (Strategy, Observer, State, Command, Template Method, Iterator...). Sabse bada fayda shared vocabulary hai.
:::

::: card
@q Design patterns kab use nahi karne chahiye?
@a Jab variation hai hi nahi; jab pattern pehle aur problem baad mein soch rahe ho; jab Java feature wahi kaam chhota kar de (one-method Strategy/Command/Factory ke liye lambda, Singleton ke liye enum, sealed + switch); aur machine-coding mein jab pattern sirf dikhane ke liye lag raha ho. Pehle smell pehchano (repeated switch, hard-coded `new`, lamba constructor), phir pattern.
:::

::: card
@q Singleton ka intent kya hai, aur use banane ke ingredients?
@a Class ka exactly ek instance aur uska global access point. Ingredients: private constructor, static field jisme instance hai, aur static access method (`getInstance()`) ya `public static final` field. Do vaade alag hain: "ek instance" aksar sahi zaroorat hai, "global access" testability todta hai.
:::

::: card
@q Java mein singleton ke kaunse tareeke hain? Default kaunsa loge?
@a Eager `static final`, lazy + `synchronized` getInstance, double-checked locking (`volatile` ke saath), initialization-on-demand holder, aur enum. Default enum (Effective Java Item 3): thread-safe, reflection aur serialization proof. Class chahiye (kisi class ko extend karna ho) aur lazy chahiye toh holder. DCL sirf jab specifically maanga jaaye.
:::

::: card
@q Eager singleton kab banta hai? Kya wo hamesha wasteful hai?
@a Class initialization pe, jo first active use pe hoti hai (static method call, static field access, `new`), JVM start pe nahi. Agar class ka ek hi entry point `getInstance()` hai toh eager bhi practically lazy hai. Wasteful tab hai jab class ke doosre static members pehle use hote hain aur constructor bhaari hai.
:::

::: card
@q Double-checked locking mein `volatile` kyun zaroori hai?
@a `instance = new X()` mein allocate, constructor aur reference publish teen kaam hain, jo reorder ho sakte hain. Pehla check bina lock ke hai, toh doosre thread ko non-null reference ke saath default-valued fields dikh sakti hain. Volatile write/read happens-before banata hai: non-null dikha toh poora constructed object dikhega. Problem do instances ki nahi, half-built object ki hai.
:::

::: card
@q Holder class idiom lazy aur thread-safe kaise hai?
@a Instance ek private static nested `Holder` class ke `static final` field mein hai. JVM nested class ko tabhi initialize karta hai jab `Holder.INSTANCE` pehli baar access ho (JLS 12.4.1), aur class initialization lock ke andar exactly once hoti hai, result sab threads ko visible. Na `volatile`, na `synchronized`, aur outer class ke doosre static methods instance nahi banate.
:::

::: card
@q Enum singleton ko best kyun kehte hain? Limitations?
@a JVM guarantee deta hai: constant ek baar banta hai; reflection se enum constructor call karna `IllegalArgumentException("Cannot reflectively create enum objects")` deta hai; serialization sirf naam likhta hai aur padhte waqt wahi constant lautata hai; `Enum.clone()` final hai aur throw karta hai. Limitations: kisi class ko extend nahi kar sakta (interfaces chalenge), aur laziness sirf class-init level ki hai.
:::

::: card
@q Singleton ko kaise toda ja sakta hai, aur bachaav kya hai?
@a Reflection: `setAccessible(true)` se private constructor call; bachaav constructor guard (eager aur holder mein chalta hai, lazy variants mein adhoora) ya enum. Serialization: deserialization naya object banata hai; bachaav `readResolve()` jo `INSTANCE` lautaye + fields transient, ya enum. Cloning: parent `Cloneable` ho toh copy; bachaav `clone()` override karke throw. Alag class loaders bhi do instances bana dete hain.
:::

::: card
@q `readResolve()` kya karta hai?
@a Serializable class mein `private Object readResolve()` deserialization ke baad call hota hai, aur jo object ye return kare wahi `readObject()` ka result banta hai. Singleton mein `return INSTANCE;` likh ke naya bana object discard kar dete ho. Instance fields transient rakho, warna crafted stream `readResolve` se pehle reference chura sakti hai. Enum ko iski zaroorat nahi.
:::

::: card
@q Spring ka singleton scope aur GoF Singleton mein farak?
@a GoF mein class khud private constructor se ek instance per class loader enforce karti hai, aur access global `getInstance()` se. Spring mein container ek instance per bean definition per container rakhta hai; class normal hai, `new` ho sakta hai, same class ke do beans ya do contexts matlab alag instances, aur dependencies constructor injection se. Common baat: object shared hai, toh stateless ya thread-safe rakho.
:::

::: card
@q Singleton ko anti-pattern kyun kaha jaata hai? Alternative kya hai?
@a Problem "global access" se aati hai: hidden dependency (signature mein nahi dikhti), global state tests ke beech leak hoti hai (order-dependent, flaky parallel tests), fake se replace nahi kar sakte, aur DIP tootta hai. Alternative: class normal rakho, interface ke peeche, aur composition root (`main` ya Spring container) ek instance bana ke constructor injection se pass kare. Single instance haan, global access nahi.
:::

::: card
@q Kya singleton "ek per JVM" hota hai?
@a Nahi, ek per class loader. Static field class ka hai, aur JVM mein class ki identity naam + class loader hai. App servers, plugin systems ya Spring Boot DevTools ke restart class loader mein same class do loaders se load hui toh do singletons. Distributed system mein har pod ka apna; cluster-wide "ek" chahiye toh DB, Redis ya leader election.
:::

::: card
@q Simple factory, Factory Method aur static factory method mein farak?
@a Simple factory: ek class/method jo input (enum/string) dekh ke concrete object banata hai; GoF pattern nahi, idiom hai. Factory Method (GoF): base class ka overridable creation method, jahan subclass decide karti hai kaunsa product bane, aur base class ka workflow product class se decoupled rehta hai (`Iterable.iterator()`). Static factory method (Effective Java Item 1): class ka naam wala static method jo constructor ki jagah object deta hai (`List.of`, `Integer.valueOf`).
:::

::: card
@q Static factory methods ke fayde aur nuksaan?
@a Fayde: naam (intent saaf, same signature ke do variants), har baar naya object zaroori nahi (cache/shared), return type ka koi bhi non-public subtype, input ke hisaab se class badalna (`EnumSet` Regular/Jumbo), aur service-provider style jahan implementation baad mein aaye. Nuksaan: sirf private constructor wali class subclass nahi ho sakti, aur docs mein dhoondhna mushkil, isliye `of`/`from`/`valueOf`/`getInstance`/`newInstance` conventions.
:::

::: card
@q Registry-based factory Open/Closed principle kaise follow karti hai?
@a Factory ke andar `Map<Key, Supplier<T>>` (input chahiye toh `Function`) hai aur kisi concrete class ka naam nahi. Naya type = nayi class + wiring code mein ek registration; factory class edit nahi hoti. Registry startup pe bana ke immutable rakho (thread-safe), aur unknown key pe known keys ke saath fail fast karo. Spring mein `Map<String, Interface>` injection se ye free milta hai.
:::

::: card
@q `Integer a = 127, b = 127;` mein `a == b` true aur 128 pe false kyun?
@a Autoboxing `Integer.valueOf` call karta hai, jo static factory hai aur -128 se 127 tak cached objects lautata hai (upper limit `-XX:AutoBoxCacheMax` se badh sakti hai). Range ke bahar naye objects bante hain, toh `==` reference compare karke false deta hai. `Long`, `Short`, `Byte` bhi -128..127 cache karte hain. Wrappers hamesha `equals` se compare karo.
:::

::: card
@q `BeanFactory` aur `FactoryBean` mein farak?
@a `BeanFactory` Spring container ka root interface hai (`getBean`), aur `ApplicationContext` iska extended roop. `FactoryBean<T>` container ke andar ek special bean hai jo doosra object banata hai: `getObject()`, `getObjectType()`, `isSingleton()` (default true). `getBean("x")` product deta hai, `getBean("&x")` factory khud. Example: Spring Data ka `JpaRepositoryFactoryBean` repository interfaces ki implementation banata hai.
:::

::: card
@q Factory method ko constructor se call karna kyun galat hai?
@a Base class ka constructor subclass ke field assignments se pehle chalta hai. Base constructor ne overridable `createX()` call kiya toh override ko subclass ke fields `null`/0 dikhenge. Effective Java: constructors overridable methods call na karein. Fix: product lazily banao, ya `Supplier`/constructor parameter se lo.
:::

::: quiz
@q Kaunsa singleton variant bina kisi extra code ke reflection aur serialization dono attacks se safe hai?
@options
- Eager `static final`
- Double-checked locking with `volatile`
- Initialization-on-demand holder
- Enum
@answer 4
@explain Enum ke liye JVM khud reflective construction mana karta hai ("Cannot reflectively create enum objects") aur serialization sirf constant ka naam likhta hai, padhte waqt wahi constant lautata hai. Baaki variants ko constructor guard aur `readResolve` khud likhna padta hai.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q2 {
    public static void main(String[] args) {
        Integer a = 127, b = 127;
        Long c = 127L, d = 127L;
        Integer e = 200, f = 200;
        System.out.println((a == b) + " " + (c == d) + " " + (e == f));
    }
}
```
@options
- true true false
- true false false
- false false false
- true true true
@answer 1
@explain Autoboxing `valueOf` static factory use karta hai. `Integer` aur `Long` dono -128..127 cache karte hain, toh pehle do `==` true. 200 cache ke bahar hai, do alag objects, toh false (default JVM settings pe).
:::

::: quiz
@q Double-checked locking mein `instance` field `volatile` nahi hai. Sabse sahi risk kya hai?
@options
- Do alag instances ban sakte hain
- Doosre thread ko non-null reference mil sakta hai jabki object ke fields abhi default values pe hon
- Deadlock ho jaayega
- Code compile nahi hoga
@answer 2
@explain Doosra check lock ke andar hai, toh do instances nahi bante. Par fast-path wala thread bina lock ke padhta hai; reordering ki wajah se use half-constructed object dikh sakta hai. `volatile` happens-before deta hai. Poori kahani mt-03 mein.
:::

::: quiz
@q Output kya hoga?
```java
public class Q4 {
    static class Config {
        private Config() { System.out.println("created"); }
        private static class Holder { static final Config I = new Config(); }
        static Config get() { return Holder.I; }
        static void ping() { System.out.println("ping"); }
    }

    public static void main(String[] args) {
        Config.ping();
        Config.get();
        Config.get();
    }
}
```
@options
- `created` phir `ping`
- `ping` phir `created`
- `ping`, `created`, `created`
- `created`, `ping`, `created`
@answer 2
@explain `ping()` outer class ko initialize karta hai, par `Holder` ko nahi chhoota, toh instance nahi bana. Pehla `get()` `Holder` ko initialize karta hai (ek baar `created`), doosra wahi instance lautata hai.
:::

::: quiz
@q Ek `@Configuration` class mein same `SequentialIds` class ke do `@Bean` methods hain: `orderIds()` aur `refundIds()`. `ctx.getBean("orderIds") == ctx.getBean("refundIds")` kya dega?
@options
- true, kyunki default scope singleton hai
- false, kyunki singleton scope ka matlab ek instance per bean definition per container hai
- Startup pe exception: ek class ka ek hi singleton bean ho sakta hai
- true, agar class ka constructor private ho
@answer 2
@explain Spring ka singleton class-level nahi, bean-definition-level hai. Do bean definitions = do objects, chahe class same ho. Do alag contexts mein bhi alag objects honge.
:::

::: quiz
@q Inme se GoF Factory Method ka example kaunsa hai?
@options
- `Integer.valueOf(42)`
- `ArrayList` aur `HashSet` apna apna iterator dene ke liye `iterator()` implement karte hain, aur for-each loop sirf `iterator()` call karta hai
- `switch (channel)` se sender banane wala `SenderFactory.create()`
- `Runtime.getRuntime()`
@answer 2
@explain Factory Method mein creator ka code ek overridable creation method call karta hai aur subtype decide karta hai kaunsa product bane. `Integer.valueOf` static factory method hai, `switch` wala simple factory, aur `Runtime.getRuntime()` singleton accessor.
:::

::: quiz
@q Registry factory (`Map<String, Supplier<NotificationSender>>`) mein naya `WHATSAPP` channel jodna hai. Minimum change kya hai?
@options
- `SenderFactory` ke `switch` mein naya `case`
- Nayi `WhatsAppSender` class + wiring code mein ek registration entry; factory class untouched
- Har client mein `if (channel.equals("WHATSAPP"))`
- `NotificationSender` interface mein naya method
@answer 2
@explain Registry factory kisi concrete class ka naam nahi jaanti, toh naya type sirf nayi class aur ek registration line hai. Yahi Open/Closed: extension ke liye khula, modification ke liye band.
:::

::: quiz
@q `OrderService` andar `IdGen.getInstance().next()` call karta hai, aur unit test mein fixed id chahiye. Sabse achha refactor kaunsa hai?
@options
- Har test se pehle reflection se `IdGen.instance` field reset karo
- `IdGenerator` interface banao, `OrderService` use constructor mein le; production wiring ek instance pass kare, test fake
- `getInstance()` ko `synchronized` kar do
- `IdGen` ko enum bana do
@answer 2
@explain Problem global access aur hidden dependency hai, thread-safety nahi. Constructor injection se dependency signature mein dikhti hai, production mein ek shared instance rehta hai, aur test mein fake ek line mein jaata hai.
:::

::: quiz
@q Eager singleton `Serializable` hai par `readResolve()` nahi hai. Serialize karke wapas padha. `deserialized == INSTANCE`?
@options
- true, kyunki constructor private hai
- false, kyunki deserialization constructor bypass karke naya object banata hai
- `NotSerializableException` aayega
- true, kyunki field `static final` hai
@answer 2
@explain Deserialization class ka constructor call nahi karta, naya object seedha stream se banta hai. `private Object readResolve() { return INSTANCE; }` usko asli instance se replace karta hai. Enum mein ye built-in hai.
:::
