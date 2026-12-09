# Object class: equals/hashCode contract

Java ki har class, chahe tumne `extends` likha ho ya nahi, aakhir mein `java.lang.Object` se hi aati hai. Uske kuch methods tum roz bina soche use karte ho: `HashMap` har `get` pe `hashCode()` aur `equals()` call karta hai, logger har line pe `toString()`. Ye galat likhe hon toh compiler kuch nahi bolta. Bug seedha production mein dikhta hai: `HashSet` mein "duplicate" entries, cache jo kabhi hit nahi hota, Hibernate entity jo `Set` se remove hi nahi hoti, ya log file mein chhapa hua password. SDE-2 interviews mein ye topic almost pakka aata hai, kyunki ek hi sawaal se interviewer collections ke internals, OOP design aur JPA ka experience, teeno check kar leta hai.

## `java.lang.Object` ke methods: ek nazar mein

| Method | Modifiers | Kaam | Override karna hai? |
|---|---|---|---|
| `equals(Object)` | `public` | Do objects "logically" equal hain ya nahi. Default: `==` | Haan, value classes mein |
| `hashCode()` | `public native` | Hash-based collections ke liye ek `int` | Haan, jab bhi `equals` override karo |
| `toString()` | `public` | Debugging/logging ke liye text. Default: `ClassName@hexHash` | Haan, lagbhag har class mein |
| `getClass()` | `public final native` | Object ki **runtime** class (`Class<?>` object) | Nahi kar sakte (`final`) |
| `clone()` | `protected native` | Field-by-field copy, sirf `Cloneable` classes pe | Avoid karo (neeche dekhenge kyun) |
| `wait()`, `wait(long)`, `wait(long, int)` | `public final` | Thread ko object ke monitor pe sula do jab tak notify na ho | Nahi kar sakte |
| `notify()`, `notifyAll()` | `public final native` | Monitor pe wait kar rahe ek / saare threads ko jagao | Nahi kar sakte |
| `finalize()` | `protected`, deprecated for removal | GC se pehle cleanup ka purana hook | Kabhi nahi |

Teen quick notes:

- **`wait`/`notify`** Multithreading track mein detail mein aayenge. Abhi bas itna yaad rakho: inhe call karne ke liye us object ka monitor hold karna zaroori hai (`synchronized` block ke andar), warna `IllegalMonitorStateException`.
- **`finalize()`** Java 9 mein deprecated hua aur Java 18 mein (JEP 421) "for removal" mark ho gaya. Kab chalega (ya chalega bhi ya nahi) koi guarantee nahi, GC ko slow karta hai, aur object ko "zinda" bhi kar sakta hai. Resources ke liye `try-with-resources` (`AutoCloseable`), aur safety net chahiye toh `java.lang.ref.Cleaner` (Java 9). JDK 18+ mein `--finalization=disabled` flag se check kar sakte ho ki app finalization pe depend toh nahi karti.
- **`getClass()`** static type nahi, runtime type deta hai: `Object o = "hi";` ke baad `o.getClass()` `class java.lang.String` hai. Ye point JPA proxies mein bahut kaam aayega.

## Default `equals` aur `hashCode`: identity

`Object.equals` ka poora source ek line hai: `return (this == obj);`. Matlab jab tak override nahi karte, do objects tabhi equal hain jab wo **same object** hon. Isko **identity equality** kehte hain. Kai classes ke liye yahi sahi hai: `Thread`, `Socket`, Spring ke service beans, `StringBuilder`. In cheezon ki "do equal copies" ka koi matlab hi nahi. Par value classes (`Money`, `EmpId`, `Point`, composite cache keys) ko **logical equality** chahiye: same data matlab equal.

`Object.hashCode()` ek **identity hash code** deta hai: ek `int` jo us object ke saath uski poori life same rehta hai. `System.identityHashCode(obj)` hamesha yahi value deta hai, chahe class ne `hashCode()` override kiya ho ya nahi.

"Default hashCode = memory address" interview mein bahut log bolte hain, par modern HotSpot ke liye ye sahi nahi hai:

- GC objects ko move karta hai (compaction, young se old generation). Hash address se banta toh object move hote hi badal jaata, jabki contract kehta hai ki same object ka hash same rahe.
- HotSpot ka default tareeka (JDK 8 se) ek thread-local pseudo-random number generator hai. Value pehli baar maangne pe banti hai aur JVM use object ke header mein save kar leta hai, taaki object move ho tab bhi wahi rahe.
- Javadoc sirf itna kehta hai ki "as far as reasonably practical" alag objects ke alag numbers honge. **Uniqueness ki guarantee nahi hai**: do alag objects ka identity hash same ho sakta hai.

Default `toString()` hai `getClass().getName() + "@" + Integer.toHexString(hashCode())`. Toh `@` ke baad wala hex number bhi address nahi, bas hash hai (aur agar tumne `hashCode` override kiya hai toh tumhara wala hash).

```java
public class DefaultIdentity {
    static class User {                    // no equals/hashCode override
        final String email;
        User(String email) { this.email = email; }
    }

    public static void main(String[] args) {
        User a = new User("asha@example.com");
        User b = new User("asha@example.com");
        User c = a;

        System.out.println(a.equals(b));   // false: different objects, Object.equals is ==
        System.out.println(a.equals(c));   // true : same object
        System.out.println(a.hashCode() == System.identityHashCode(a));  // true
        System.out.println(a.hashCode() == a.hashCode());                 // true: stable for the object's lifetime
        System.out.println(a.toString().startsWith("DefaultIdentity$User@"));          // true
        System.out.println(a.toString().endsWith(Integer.toHexString(a.hashCode()))); // true

        String s1 = new String("hi"), s2 = new String("hi");
        System.out.println(s1.hashCode() == s2.hashCode());                               // true : String overrides it
        System.out.println(System.identityHashCode(s1) == System.identityHashCode(s2));   // false: identity differs
    }
}
```

## `equals` contract: paanch rules

`Object.equals` ka Javadoc ye rules deta hai (x, y, z non-null references hain):

| Rule | Matlab |
|---|---|
| **Reflexive** | `x.equals(x)` hamesha `true` |
| **Symmetric** | `x.equals(y)` true hai toh `y.equals(x)` bhi true (aur ulta bhi) |
| **Transitive** | `x.equals(y)` aur `y.equals(z)` true hain toh `x.equals(z)` bhi true |
| **Consistent** | Objects nahi badle toh baar baar call karne pe same answer |
| **Non-null** | `x.equals(null)` hamesha `false`, exception nahi |

Ye "achhi aadat" wali list nahi hai, ye **collections ka assumption** hai. `ArrayList.contains`, `HashMap.get`, `Set.add` sab maan ke chalte hain ki tumhara `equals` in rules ko follow karta hai. Rule toota toh behaviour unpredictable ho jaata hai: kabhi kaam karega, kabhi nahi, aur JDK upgrade pe result badal bhi sakta hai.

### Symmetry todna: "helpful" case-insensitive wrapper

```java
import java.util.*;

public class Symmetry {
    // Broken: tries to be "helpful" by also matching plain Strings
    static final class CaseInsensitiveString {
        private final String s;
        CaseInsensitiveString(String s) { this.s = Objects.requireNonNull(s); }

        @Override
        public boolean equals(Object o) {
            if (o instanceof CaseInsensitiveString other) return s.equalsIgnoreCase(other.s);
            if (o instanceof String str) return s.equalsIgnoreCase(str);   // one-way interoperability
            return false;
        }
        // hashCode() left out on purpose: this example is only about symmetry
    }

    public static void main(String[] args) {
        CaseInsensitiveString cis = new CaseInsensitiveString("Java");
        String s = "java";
        System.out.println(cis.equals(s));      // true
        System.out.println(s.equals(cis));      // false: String knows nothing about our class

        List<Object> list = new ArrayList<>();
        list.add(cis);
        System.out.println(list.contains(s));   // false: contains(o) calls o.equals(element)
    }
}
```

`cis` ko `String` ke baare mein pata hai, par `String` ko `cis` ke baare mein kuch nahi pata. Equality ek taraf se hai. `List.contains(o)` ka Javadoc `Objects.equals(o, e)` bolta hai, yaani `o.equals(e)`: call argument ki taraf se hoti hai. Isliye list mein `cis` pada hai, phir bhi `contains("java")` false. Fix simple hai: doosri type se equal hone ki koshish hi mat karo. `CaseInsensitiveString` sirf `CaseInsensitiveString` se compare ho.

### Transitivity todna: subclass ne field joda (`ColorPoint`)

Ye Effective Java (Joshua Bloch) ka classic example hai. `Point` ka `equals` sahi hai, ab `ColorPoint extends Point` ek `color` field jodta hai:

```java
public class Transitivity {
    static class Point {
        final int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Point p)) return false;
            return x == p.x && y == p.y;
        }

        @Override
        public int hashCode() { return 31 * x + y; }
    }

    static class ColorPoint extends Point {
        final String color;
        ColorPoint(int x, int y, String color) { super(x, y); this.color = color; }

        // Broken: "colour-blind" when compared with a plain Point, strict with another ColorPoint
        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Point)) return false;
            if (!(o instanceof ColorPoint cp)) return o.equals(this);  // plain Point: ignore colour
            return super.equals(cp) && color.equals(cp.color);
        }
    }

    public static void main(String[] args) {
        ColorPoint red  = new ColorPoint(1, 2, "RED");
        Point      p    = new Point(1, 2);
        ColorPoint blue = new ColorPoint(1, 2, "BLUE");

        System.out.println(red.equals(p));     // true
        System.out.println(p.equals(blue));    // true
        System.out.println(red.equals(blue));  // false: transitivity broken
    }
}
```

Agar `ColorPoint` plain `Point` se bhi color strictly compare kare, toh symmetry toot-ti hai (`p.equals(cp)` true, `cp.equals(p)` false). Color ignore kare toh transitivity toot-ti hai, jaisa upar dikha. Kadwa sach: **ek instantiable class ko extend karke equality mein naya value field jodna, aur saath mein contract bhi bachana, possible nahi hai.** (`getClass()` wala check ise "solve" karta hai, par apni keemat pe; neeche dekhenge.) Asli fix hai **composition over inheritance**: `ColorPoint` ek `Point` *hai* nahi, uske paas ek `Point` *hai*.

```java
public class Composition {
    record Point(int x, int y) {}
    record ColorPoint(Point point, String color) {}         // HAS-A Point, not IS-A Point

    public static void main(String[] args) {
        ColorPoint red  = new ColorPoint(new Point(1, 2), "RED");
        ColorPoint blue = new ColorPoint(new Point(1, 2), "BLUE");
        System.out.println(red.equals(blue));                    // false: colour matters
        System.out.println(red.point().equals(blue.point()));    // true : compare as points, explicitly
        System.out.println(red.equals(new Point(1, 2)));         // false: different types, never equal
    }
}
```

### Reflexivity aur `NaN`

Reflexivity todna mushkil lagta hai, par ek `double` field aur `==` kaafi hai:

```java
import java.util.*;

public class Reflexive {
    static final class Reading {
        final double value;
        Reading(double value) { this.value = value; }

        @Override
        public boolean equals(Object o) {
            return o instanceof Reading r && value == r.value;   // bug: NaN == NaN is false
        }

        @Override
        public int hashCode() { return Double.hashCode(value); }
    }

    public static void main(String[] args) {
        Reading r = new Reading(Double.NaN);
        System.out.println(r.equals(r));                        // false: not even equal to itself

        List<Reading> list = new ArrayList<>(List.of(r));
        Set<Reading> set = new HashSet<>(Set.of(r));
        System.out.println(list.contains(r));                   // false: ArrayList only calls equals
        System.out.println(set.contains(r));                    // true : HashMap checks == before equals
    }
}
```

Same object, do collections, do alag answers. JDK 25 ka `ArrayList` seedha `o.equals(element)` call karta hai, jabki `HashMap` pehle `==` check karta hai. Fix: `Double.compare(value, r.value) == 0` (detail neeche).

### Consistency aur non-null

- **Consistent**: `equals` ko kisi unreliable cheez pe depend mat karao. Sabse famous galti JDK mein hi hai: `java.net.URL.equals()` aur `hashCode()` host names ko IP address mein resolve karte hain, yaani DNS call (blocking). Network badla toh result badal sakta hai, aur `HashSet<URL>` mein har insert ek DNS lookup kar sakta hai. Iski jagah `URI` use karo, jo bina network ke components compare karta hai.
- **Non-null**: `null instanceof Foo` hamesha `false` hai, toh `if (!(o instanceof Foo f)) return false;` null case bhi sambhal leta hai. Bina check ke cast karke field padhoge toh NPE milega, jo contract ka violation hai.

## `hashCode` contract aur HashMap andar se

`Object.hashCode` ke Javadoc mein teen rules hain:

1. Ek hi execution mein, jab tak `equals` mein use hone wali info nahi badalti, same object ka `hashCode()` same `int` dega. Alag runs mein alag ho sakta hai.
2. `a.equals(b)` true hai toh `a.hashCode() == b.hashCode()` **zaroori** hai.
3. Unequal objects ke hash alag hona zaroori nahi (collision allowed hai), par alag hon toh hash tables fast chalti hain.

Short mein: **equal → same hash; same hash → equal ho bhi sakte hain, nahi bhi.** `return 42;` technically ek legal `hashCode` hai (contract follow karta hai), bas har key ek hi bucket mein jaayegi aur HashMap ek lambi list ban jaayega.

### `put` aur `get` andar se kya karte hain

JDK 25 ka `HashMap` ek key ke liye ye karta hai:

1. `h = key.hashCode()`, phir `h ^ (h >>> 16)`: upper 16 bits ko lower bits mein mix karta hai, kyunki bucket index sirf lower bits se banta hai. `null` key ka hash 0 hai.
2. Bucket index = `(n - 1) & hash`, jahan `n` table ka size hai (hamesha power of 2, default 16).
3. Us bucket ke har node pe check: `node.hash == hash && (node.key == key || key.equals(node.key))`. Pehle stored hash compare hota hai (sasta), phir `==`, aur tab jaake `equals`.
4. `put`: match mila toh value replace; nahi mila toh bucket mein naya node. Java 8 se, ek bucket mein 8 se zyada nodes hon aur table kam se kam 64 ka ho, toh wo list red-black tree ban jaati hai.
5. `get`: steps 1 se 3; match nahi mila toh `null`.

```mermaid
flowchart LR
    K["key.hashCode()"] --> S["spread + bucket index"]
    S --> B{"node ka hash same?"}
    B -->|nahi| N["agla node, ya null"]
    B -->|haan| E{"same ref ya equals()?"}
    E -->|haan| F["match mila"]
    E -->|nahi| N
```

Key insight: `equals` tak baat tabhi pahunchti hai jab **hash match ho jaaye**. Hash galat hai toh `equals` kabhi call hi nahi hota.

### Sirf `equals` override kiya: "lost" key

```java
import java.util.*;

public class LostKey {
    static final class EmpId {
        private final String dept;
        private final int number;
        EmpId(String dept, int number) { this.dept = dept; this.number = number; }

        @Override
        public boolean equals(Object o) {
            return o instanceof EmpId e && number == e.number && dept.equals(e.dept);
        }
        // hashCode() NOT overridden: Object's identity hash is used
    }

    public static void main(String[] args) {
        Map<EmpId, String> names = new HashMap<>();
        names.put(new EmpId("ENG", 7), "Asha");

        EmpId lookup = new EmpId("ENG", 7);
        System.out.println(lookup.equals(new EmpId("ENG", 7)));  // true
        System.out.println(names.get(lookup));                   // null: the key is "lost"
        System.out.println(names.containsKey(lookup));           // false

        names.put(new EmpId("ENG", 7), "Asha again");
        System.out.println(names.size());                        // 2: "duplicate" keys
    }
}
```

Dono `EmpId("ENG", 7)` logically equal hain, par `hashCode` Object wala hai, toh dono ke identity hash alag hain. Alag bucket mila toh `equals` ka mauka hi nahi aaya; kismat se same bucket mein aa bhi gaye toh step 3 ka `node.hash == hash` fail ho jaata. Ulta case bhi utna hi toota hai: sirf `hashCode` override kiya aur `equals` nahi, toh bucket sahi milega par default `equals` (`==`) false dega, aur phir bhi duplicates banenge (Trap 7 dekho).

### Mutable keys: insert ke baad key badal di

```java
import java.util.*;

public class MutableKey {
    public static void main(String[] args) {
        List<Integer> key = new ArrayList<>(List.of(1, 2));
        Set<List<Integer>> set = new HashSet<>();
        set.add(key);                               // stored in the bucket for hash 994

        key.add(3);                                 // hashCode is now 30817
        System.out.println(set.contains(key));      // false: looks in the wrong bucket
        System.out.println(set.remove(key));        // false: cannot remove it either
        System.out.println(set);                    // [[1, 2, 3]]: but it is still in there

        set.add(key);                               // same object added again
        System.out.println(set.size());             // 2
    }
}
```

HashMap ne entry insert ke waqt wale hash (994) ke bucket mein rakhi aur wahi hash node mein save kar liya. Key mutate hui, naya hash 30817 bana, lookup doosre bucket mein gaya. Entry wahin padi hai: iteration mein dikhti hai, par `get`/`remove` se kabhi nahi milegi. Long-running service mein ye seedha memory leak hai. Rules:

- Map keys aur Set elements **immutable** rakho: `String`, wrappers, enums, records (immutable components ke saath).
- `hashCode` mein sirf wahi fields jo `equals` mein hain, aur jo key rehte hue nahi badalte.
- Key badalni hi hai toh pehle `remove`, phir mutate, phir dobara `put`.

::: warn
`hashCode` sirf **ek JVM run** ke andar stable hai. `Enum.hashCode()` `final` hai aur identity hash use karta hai, toh har run mein alag aata hai, aur jis record ya class mein enum field hai uska hash bhi. Isliye `hashCode` ko DB mein store mat karo, aur services ke beech shard/partition chunne ke liye use mat karo. Partitioning ke liye stable bytes (jaise id ki String) pe explicit hash function lagao, aur negative hash ke liye `Math.abs` ki jagah `Math.floorMod(h, n)` (kyunki `Math.abs(Integer.MIN_VALUE)` negative hi rehta hai).
:::

::: interview
"equals override kiya toh hashCode kyun?" Jawab flow mein do: HashMap pehle `hashCode` se bucket chunta hai, bucket ke andar stored hash compare karta hai, aur tab `equals` chalata hai. Equal objects ke hash alag hue toh lookup galat bucket mein jaayega aur `equals` kabhi call nahi hoga: `get` null dega aur `Set` mein duplicates aayenge. Contract: equal objects ka hash same hona zaroori hai, ulta nahi.
:::

## Sahi `equals` aur `hashCode` kaise likhein

### Ek complete template

```java
import java.util.*;

public final class Product {                          // final: no subclass can break the contract
    private final String sku;                         // may be null in this example
    private final int stock;
    private final double weightKg;
    private final String[] tags;

    public Product(String sku, int stock, double weightKg, String[] tags) {
        this.sku = sku;
        this.stock = stock;
        this.weightKg = weightKg;
        this.tags = tags.clone();                     // defensive copy
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;                   // cheap shortcut
        if (!(o instanceof Product other)) return false;   // also handles null
        return stock == other.stock                   // cheap fields first
                && Double.compare(weightKg, other.weightKg) == 0
                && Objects.equals(sku, other.sku)     // null-safe
                && Arrays.equals(tags, other.tags);   // contents, not identity
    }

    @Override
    public int hashCode() {                           // same fields as equals, nothing extra
        int result = Objects.hashCode(sku);
        result = 31 * result + Integer.hashCode(stock);
        result = 31 * result + Double.hashCode(weightKg);
        result = 31 * result + Arrays.hashCode(tags);
        return result;
    }

    public static void main(String[] args) {
        Product a = new Product("SKU-1", 5, 0.5, new String[] {"tea"});
        Product b = new Product("SKU-1", 5, 0.5, new String[] {"tea"});
        Product c = new Product(null, 5, Double.NaN, new String[] {});
        Product d = new Product(null, 5, Double.NaN, new String[] {});

        System.out.println(a.equals(b) + " " + (a.hashCode() == b.hashCode()));   // true true
        System.out.println(c.equals(d) + " " + c.equals(c));                        // true true
        System.out.println(a.equals(null));                                         // false
        System.out.println(new HashSet<>(List.of(a, c)).contains(d));               // true
    }
}
```

- `@Override` hamesha lagao. Galti se `equals(Product p)` likh diya toh wo override nahi, **overload** ban jaata hai, aur collections use kabhi call nahi karte (Trap 1).
- **Pattern matching `instanceof`** (Java 16, JEP 394): type check, cast aur null check ek hi line mein.
- Class `final` hai, toh koi subclass contract nahi tod sakta.
- Sasti aur jaldi alag hone wali fields pehle compare karo, `&&` short-circuit kar dega.
- `hashCode` mein `equals` wali fields hi (ya unka subset). Jo field `equals` mein nahi hai, wo `hashCode` mein kabhi nahi, warna equal objects ke hash alag ho jaayenge.

IntelliJ mein Generate (Cmd+N / Alt+Insert) → `equals() and hashCode()` yahi code likh deta hai. Bas template aur `instanceof` vs `getClass()` wala option soch samajh ke chuno.

### `getClass()` vs `instanceof`

| | `getClass() != o.getClass()` | `instanceof` |
|---|---|---|
| Subclass ka object equal ho sakta hai? | Kabhi nahi | Haan |
| Contract kab safe hai? | Hamesha | Jab class `final` ho, ya subclasses equality mein naya state na jodein |
| Hibernate proxy / anonymous subclass | Toot jaata hai | Chalta hai |
| Liskov substitution | Violate karta hai: subclass apne parent jaisa treat nahi hota | Respect karta hai |
| Default choice | Kam hi; jab hierarchy open ho aur subclasses state jodti hon | Haan: `final` value classes aur entities |

`getClass()` symmetric aur transitive hai, par itna strict ki koi field na jodne wali subclass (anonymous class, Hibernate proxy) bhi parent ke equal nahi hoti (Trap 6). Modern advice: **value class ko `final` banao aur `instanceof` use karo**, ya seedha record lo.

### Field type ke hisaab se compare karo

| Field type | `equals` mein | `hashCode` mein |
|---|---|---|
| `int`, `long`, `short`, `byte`, `char`, `boolean` | `==` | `Integer.hashCode(x)`, `Long.hashCode(x)`, `Boolean.hashCode(b)`... |
| `double`, `float` | `Double.compare(a, b) == 0`, `Float.compare(a, b) == 0` | `Double.hashCode(d)`, `Float.hashCode(f)` |
| Object reference (null ho sakta hai) | `Objects.equals(a, b)` | `Objects.hashCode(a)` (null → 0) |
| Array | `Arrays.equals(a, b)`; nested arrays: `Arrays.deepEquals` | `Arrays.hashCode(a)`; nested: `Arrays.deepHashCode` |
| Derived/cached field (cached hash, computed full name) | Skip | Skip |

`double` pe `==` kyun nahi? `NaN == NaN` false hai (reflexivity gayi), aur `0.0 == -0.0` true hai jabki `Double.hashCode(0.0)` 0 aur `Double.hashCode(-0.0)` -2147483648 hai: equal objects, alag hash, contract gaya. `Double.compare` NaN ko NaN ke barabar maanta hai aur 0.0 ko -0.0 se alag, bilkul `Double.equals` aur `Double.hashCode` ki tarah. Arrays `Object` ka `equals` inherit karte hain, toh `arr1.equals(arr2)` sirf identity check hai.

### `Objects.hash` vs haath se 31 wala formula

- `Objects.hash(a, b, c)` readable hai. Andar ye `Arrays.hashCode(new Object[] {a, b, c})` hai: har call pe ek varargs array allocate hota hai aur primitives box hote hain. JIT kabhi kabhi ye allocation hata deta hai (escape analysis), par is pe bharosa mat karo. Normal DTOs aur entities ke liye ye cost ignore karo; hot path pe (lakhon lookups per second wali composite keys) manual formula likho.
- **31 kyun?** Odd prime hai. Even multiplier hota toh overflow pe bits shift hokar kho jaati (2 se multiply = left shift). Aur `31 * i == (i << 5) - i`, jo JIT khud optimise kar leta hai. `String.hashCode` bhi yahi use karta hai. Koi jaadu nahi, achhi convention hai.
- `Objects.hash(x)` **barabar nahi** hai `x.hashCode()` ke: single argument pe `31 + x.hashCode()` milta hai. Ek field ka hash chahiye toh `Objects.hashCode(x)` (null-safe).
- Array field `Objects.hash` mein mat daalo. `int[]` ek single `Object` ban jaata hai aur uska identity hash use hota hai; `Arrays.hashCode` lo.

### Records: compiler likh deta hai

Record ke liye compiler `equals`, `hashCode` aur `toString` khud generate karta hai, saare components ke basis pe. `Record.equals` ka Javadoc rule: argument **same record class** ka ho, reference components `Objects.equals` se compare hon, aur primitive components wrapper ke `compare` se (`Double.compare` etc.). `hashCode` ka exact algorithm unspecified hai, toh specific values pe depend mat karo.

```java
import java.util.*;

public class RecordEquality {
    record Point(int x, int y) {}
    record Sample(double value) {}
    record Tags(String[] values) {}                      // array component: identity equality!
    record SafeTags(List<String> values) {
        SafeTags { values = List.copyOf(values); }       // defensive, immutable copy
    }

    public static void main(String[] args) {
        System.out.println(new Point(1, 2).equals(new Point(1, 2)));            // true
        System.out.println(new Point(1, 2));                                    // Point[x=1, y=2]
        System.out.println(new Sample(Double.NaN).equals(new Sample(Double.NaN))); // true : like Double.compare
        System.out.println(new Sample(0.0).equals(new Sample(-0.0)));          // false: like Double.compare

        Tags a = new Tags(new String[] {"java"});
        Tags b = new Tags(new String[] {"java"});
        System.out.println(a.equals(b));                                        // false: arrays compared by identity
        System.out.println(a.toString().startsWith("Tags[values=[Ljava.lang.String;@"));  // true

        SafeTags c = new SafeTags(new ArrayList<>(List.of("java")));
        SafeTags d = new SafeTags(List.of("java"));
        System.out.println(c.equals(d) + " " + c);                              // true SafeTags[values=[java]]
    }
}
```

- Records `final` hote hain, toh `getClass()` vs `instanceof` wala jhagda hi khatam.
- **Array component** = trap. `Objects.equals` arrays pe identity check karta hai, aur `toString` `[Ljava.lang.String;@...` chhapta hai. Ya toh `equals`/`hashCode`/`toString` khud override karke `Arrays.*` use karo, ya array ki jagah `List.copyOf(...)` rakho.
- Records sirf **shallowly** immutable hain. Component ek mutable `ArrayList` hai toh record ka hash badal sakta hai (mutable key wala bug). Compact constructor mein `List.copyOf` ye band karta hai.
- Composite HashMap key ke liye record perfect hai: `record CacheKey(String userId, LocalDate day) {}`.

## `compareTo` ko `equals` ke saath consistent rakho

`HashSet`/`HashMap` equality ke liye `equals` + `hashCode` use karte hain. `TreeSet`/`TreeMap` `equals` ko **kabhi call nahi karte**: unke liye `compare(a, b) == 0` matlab same element. `Comparable` ka Javadoc kehta hai ki natural ordering ko equals ke saath consistent rakhna "strongly recommended" hai (required nahi), aur khud `BigDecimal` ko exception ke roop mein naam se batata hai:

```java
import java.math.BigDecimal;
import java.util.*;

public class BigDecimalSets {
    public static void main(String[] args) {
        BigDecimal a = new BigDecimal("1.0");
        BigDecimal b = new BigDecimal("1.00");

        System.out.println(a.equals(b));         // false: same value, different scale (1 vs 2)
        System.out.println(a.compareTo(b));      // 0    : numerically equal

        Set<BigDecimal> hash = new HashSet<>(List.of(a, b));
        Set<BigDecimal> tree = new TreeSet<>(List.of(a, b));
        System.out.println(hash.size() + " " + tree.size());   // 2 1

        System.out.println(a.stripTrailingZeros().equals(b.stripTrailingZeros()));  // true
    }
}
```

`BigDecimal.equals` value **aur scale** dono compare karta hai, `compareTo` sirf value. Real life mein: payment amounts ko HashMap key banana hai toh pehle normalise karo (`stripTrailingZeros()`, ya fixed `setScale(2, RoundingMode.HALF_UP)`). Tests mein `assertEquals(new BigDecimal("10.00"), total)` fail ho jaayega agar `total` `10.0` hai; `compareTo` ya AssertJ ka `isEqualByComparingTo` use karo.

Yahi trap custom `Comparator` ke saath bhi hai:

```java
import java.util.*;

public class ComparatorDedup {
    record Employee(int id, String name) {}

    public static void main(String[] args) {
        Set<Employee> byName = new TreeSet<>(Comparator.comparing(Employee::name));
        byName.add(new Employee(1, "Asha"));
        byName.add(new Employee(2, "Asha"));            // compare() == 0, so treated as a duplicate
        System.out.println(byName.size());              // 1
        System.out.println(byName.contains(new Employee(99, "Asha")));   // true

        Set<Employee> fixed = new TreeSet<>(Comparator.comparing(Employee::name).thenComparingInt(Employee::id));
        fixed.add(new Employee(1, "Asha"));
        fixed.add(new Employee(2, "Asha"));
        System.out.println(fixed.size());               // 2
    }
}
```

Naam se sort karna tha, par naam same hone pe doosra employee chupchaap gayab. Rule: sorted collection ka comparator ek **tie-breaker** (jaise id) pe khatam karo, taaki compare 0 sirf tab de jab objects sach mein equal hon.

## JPA/Hibernate entities: equality ka sabse tricky case

Entity ek "value" nahi hai, wo ek **DB row ki identity** hai, aur uski life mein state badalti hai (transient → managed → detached). Isliye value class wala template yahan seedha copy nahi hota. Teen problems hain.

**1. Generated id persist se pehle `null` hai.** `@GeneratedValue` wali id tab milti hai jab entity persist ya flush hoti hai (`IDENTITY` strategy mein INSERT pe, `SEQUENCE` mein persist ke waqt). Ab naive id-based code socho:

- `equals` = `Objects.equals(id, other.id)`: do naye, unsaved entities (dono ki id `null`) equal ho gayi! Ek `Set` mein do naye `OrderItem` daalo, doosra chupchaap drop.
- `hashCode` = `Objects.hashCode(id)`: save se pehle 0, save ke baad kuch aur. Item ko save se pehle `order.getItems()` (ek `HashSet`) mein daala tha, toh wo purane bucket mein phans gaya, aur baad mein `items.remove(item)` false deta hai. Wahi mutable-key wala bug, bas mutation Hibernate ne ki.

**2. Hibernate proxies.** `getReferenceById()` (ya `em.getReference()`) aur lazy `@ManyToOne` real object ki jagah ek **proxy** de sakte hain: runtime pe bani entity ki subclass, jiska naam `Book$HibernateProxy$...` jaisa hota hai. Do side effects:

- `getClass() != o.getClass()` wala `equals` proxy aur real object ko kabhi equal nahi maanega. `instanceof` subclass accept karta hai, isliye entities mein wahi chalta hai.
- Proxy ke apne fields (jaise `id`) set nahi hote; data andar wale real object mein hota hai aur method calls usko forward hoti hain. `other.id` (direct field access) proxy pe `null` padhega, `other.getId()` sahi id dega. Rule: entity ke `equals` mein doosre object ki state **getters se** padho.

**3. Persistence context ke bahar identity.** Ek persistence context (session) ke andar Hibernate ek row ke liye ek hi Java object deta hai, toh wahan default `==` bhi theek chalta hai. Dikkat tab aati hai jab alag transactions mein load hui detached entities ek hi `Set`/`Map` mein milti hain, ya entities cache mein rakhi jaati hain.

### Kaunsa pattern lein?

| Approach | Kab use karein | Dhyan rakho |
|---|---|---|
| Business key / natural id (ISBN, PAN, order number) | Entity ke paas unique, immutable key ho jo constructor mein hi mil jaaye | Key sach mein kabhi na badle (email badal sakta hai, toh wo kharab choice hai) |
| Id-based `equals` + constant `hashCode` | Sirf generated id hai | Do transient entities kabhi equal nahi; sabka hash same, toh bade Sets mein slow |
| Constructor mein app-generated UUID | Id khud generate kar sakte ho | Spring Data `save()` non-null id dekh ke `merge` karta hai (extra SELECT), jab tak `@Version` ya `Persistable` na ho |
| Override hi mat karo | Entities kabhi alag persistence contexts ke beech mix nahi hoti | Detached objects ke saath identity equality toot-ti hai |

Commonly recommended id-based pattern:

```java nocheck
@Entity
public class Book {

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE)
    private Long id;

    private String title;

    public Long getId() { return id; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Book other)) return false;       // instanceof: proxies are subclasses
        return getId() != null && getId().equals(other.getId());  // getters, never other.id
    }

    @Override
    public int hashCode() {
        return Book.class.hashCode();                       // constant: same before and after persist
    }
}
```

Constant `hashCode` ajeeb lagta hai, par logic solid hai: persist ke baad id aa gayi, phir bhi hash nahi badla, toh `Set` mein entity kabhi "lost" nahi hoti. Contract bhi safe hai: equal entities (same non-null id) ka hash same hai. Keemat: saari entities ek bucket mein, lookup O(n). Entity collections usually chhote hote hain (ek order ke items), toh ye chalta hai. Entity class aur ye methods `final` mat banao: proxy subclass ko methods override karne hote hain (JPA spec bhi final methods mana karta hai).

Business key mile toh wo aur seedha hai:

```java nocheck
@Entity
public class Book {
    @Id @GeneratedValue
    private Long id;

    @NaturalId                                  // Hibernate-specific; a unique column works too
    @Column(nullable = false, unique = true, updatable = false)
    private String isbn;

    protected Book() { }                        // for JPA
    public Book(String isbn) { this.isbn = Objects.requireNonNull(isbn); }

    public String getIsbn() { return isbn; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        return o instanceof Book other && isbn.equals(other.getIsbn());
    }

    @Override
    public int hashCode() { return isbn.hashCode(); }   // stable from construction onwards
}
```

### Lombok aur entities

`@Data` = `@Getter` + `@Setter` + `@RequiredArgsConstructor` + `@ToString` + `@EqualsAndHashCode`. DTOs pe theek hai, entities pe khatarnak:

- `@EqualsAndHashCode` default mein **saari** non-static, non-transient fields use karta hai: generated id (null se value), mutable columns aur collections. Matlab hash badalta rehta hai, aur upar wala lost-entity bug.
- Lazy collections `equals`/`hashCode`/`toString` mein aa gaye toh session ke bahar `LazyInitializationException`, aur andar ho toh surprise SELECT queries.
- Bidirectional relation (`Order.items` ↔ `Item.order`) pe dono taraf Lombok: `order.toString()` items print karta hai, har item apna order, order phir items... aur `StackOverflowError`. `hashCode` mein bhi yahi loop ban sakta hai (jaise naye, unsaved objects pe ya `Set` collections ke saath).
- Inheritance mein `@EqualsAndHashCode` ka default `callSuper = false` hai, yaani parent ki fields ignore. Lombok iska warning deta hai; parent ki fields bhi chahiye toh `callSuper = true`.

Entities pe safe setup:

```java nocheck
@Entity
@Getter
@Setter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@ToString(onlyExplicitlyIncluded = true)       // print only what you opt in
public class Order {

    @Id @GeneratedValue
    @ToString.Include
    private Long id;

    @ToString.Include
    private String status;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderItem> items = new ArrayList<>();    // never in toString/equals/hashCode

    // equals/hashCode: hand-written, using the id-based or business-key pattern above
}
```

::: tip
Records JPA entities nahi ban sakte (wo `final` hain, unke fields final hain aur no-arg constructor nahi hota), par DTOs aur query projections ke liye perfect hain. Naye code mein DTO ke liye Lombok `@Data`/`@Value` ki jagah record lo; entity ke liye `@Getter`/`@Setter` aur haath se likha `equals`/`hashCode`.
:::

::: interview
"JPA entity ka equals/hashCode kaise likhoge?" Best answer: "Natural key ho toh us pe. Warna id-based `equals` jo null id pe false de, `instanceof` aur getters ke saath taaki Hibernate proxies kaam karein, aur constant `hashCode` taaki persist ke baad hash na badle. Entity pe `@Data` ya default `@EqualsAndHashCode` kabhi nahi, kyunki lazy collections aur bidirectional relations se `LazyInitializationException` ya `StackOverflowError` aata hai."
:::

## `toString`: kaam ka, par safe

Default `ClassName@1b6d3586` logs mein bekaar hai, toh value classes aur DTOs mein `toString` override karo (records, IntelliJ aur Lombok sab ye likh dete hain). Par teen cheezon ka dhyan:

**1. Secrets aur PII kabhi nahi.** Logs central systems (ELK, Splunk, CloudWatch) mein jaate hain jahan bahut log padh sakte hain. Record ka auto `toString` **har** component print karta hai:

```java
public class SafeToString {
    record LoginRequest(String username, String password) {}

    record SafeLoginRequest(String username, String password) {
        @Override
        public String toString() {                       // never print the secret
            return "SafeLoginRequest[username=" + username + ", password=****]";
        }
    }

    public static void main(String[] args) {
        System.out.println(new LoginRequest("asha", "s3cr3t"));      // LoginRequest[username=asha, password=s3cr3t]
        System.out.println(new SafeLoginRequest("asha", "s3cr3t"));  // SafeLoginRequest[username=asha, password=****]
    }
}
```

Passwords, tokens, OTP, card numbers, Aadhaar/PAN jaise fields ko mask karo; Lombok mein un pe `@ToString.Exclude` lagao.

**2. Entities mein lazy associations nahi.** `log.info("Saved {}", order)` session ke bahar `LazyInitializationException` de sakta hai, ya andar extra queries chala sakta hai. Bidirectional relations ka `StackOverflowError` bhi yahin se aata hai.

**3. `toString` ko API mat banao.** Uska output parse karne wala code agle refactor pe tootega. Stable format chahiye toh alag method rakho. Aur `toString` sasta ho aur kabhi exception na phenke, kyunki logger ise kahin bhi call kar sakta hai. `log.debug("x = {}", obj)` jaisi parameterized logging mein `toString` tabhi chalta hai jab wo level enabled ho.

## `clone()` aur `Cloneable`: kyun "broken" maana jaata hai

`Cloneable` ek marker interface hai jisme **`clone()` method hai hi nahi**. Wo bas `Object.clone()` (jo `protected` hai) ka behaviour badalta hai: class `Cloneable` implement karti hai toh field-by-field copy milti hai, warna `CloneNotSupportedException`. Interface ka ye bahut ajeeb use hai, aur dikkatein yahin khatam nahi hoti:

```java
import java.util.*;

public class CloneDemo {
    static class Cart implements Cloneable {
        String owner;
        List<String> items = new ArrayList<>();

        Cart(String owner) {
            this.owner = owner;
            System.out.println("constructor ran for " + owner);
        }

        Cart(Cart other) {                                    // copy constructor: explicit, deep where needed
            this(other.owner);
            this.items = new ArrayList<>(other.items);
        }

        @Override
        public Cart clone() {                                 // covariant return, no checked exception for callers
            try {
                return (Cart) super.clone();                  // field-by-field copy, no constructor call
            } catch (CloneNotSupportedException e) {
                throw new AssertionError(e);                  // cannot happen: we implement Cloneable
            }
        }
    }

    public static void main(String[] args) {
        Cart original = new Cart("asha");                     // constructor ran for asha
        original.items.add("tea");

        Cart shallow = original.clone();                      // prints nothing: constructor skipped
        shallow.items.add("biscuits");
        System.out.println(original.items);                   // [tea, biscuits]: the list is shared!

        Cart copy = new Cart(original);                       // constructor ran for asha
        copy.items.add("milk");
        System.out.println(original.items + " " + copy.items); // [tea, biscuits] [tea, biscuits, milk]

        int[] arr = {1, 2, 3};
        int[] arrCopy = arr.clone();                          // arrays: clone() is fine and public
        arrCopy[0] = 99;
        System.out.println(arr[0] + " " + arrCopy[0]);        // 1 99
    }
}
```

Problems ek jagah:

- **Shallow copy**: `items` list dono objects mein share hui. Deep copy chahiye toh har mutable field haath se copy karo.
- **Constructor nahi chalta**: validation, invariants, logging, id assignment, sab skip.
- **`final` fields se jhagda**: deep copy ke liye `super.clone()` ke baad field reassign karni padti hai, jo `final` field pe possible nahi.
- **Awkward API**: `protected`, checked `CloneNotSupportedException`, aur `Object` return (covariant return type se thoda sudhra). Har superclass ko bhi `super.clone()` chain sahi se follow karni padti hai.

Alternatives: **copy constructor** (`new Cart(other)`), **static factory** (`Cart.copyOf(other)`), collections ke liye `new ArrayList<>(src)` ya `List.copyOf(src)`. Aur immutable objects (records, `String`) ko copy karne ki zaroorat hi nahi. Ek exception: **arrays** ka `clone()` public hai, sahi type return karta hai aur koi checked exception nahi deta, toh `arr.clone()` bilkul theek hai (bas 2D array mein andar wale arrays share hote hain).

## Interview traps: "ye kya print karega?"

Pehle khud answer socho, phir neeche dekho.

### Trap 1: overload, override nahi

```java
import java.util.*;

public class ETrap1 {
    static class Point {
        final int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }

        public boolean equals(Point p) {              // note the parameter type
            return p != null && x == p.x && y == p.y;
        }

        @Override
        public int hashCode() { return 31 * x + y; }
    }

    public static void main(String[] args) {
        Point a = new Point(1, 2);
        Point b = new Point(1, 2);
        Object o = b;
        System.out.println(a.equals(b));
        System.out.println(a.equals(o));
        System.out.println(new HashSet<>(List.of(a)).contains(b));
    }
}
```

**Answer: `true`, `false`, `false`.** `equals(Point)` ek naya overload hai; `Object.equals(Object)` override hua hi nahi. Overload compile time pe static type se chuna jaata hai: `a.equals(b)` mein argument `Point` hai toh naya method, `a.equals(o)` mein `Object` hai toh purana identity wala. `HashSet` `equals(Object)` hi call karta hai. `@Override` lagate toh compiler yahin error de deta.

### Trap 2: `Long` key, `int` lookup

```java
import java.util.*;

public class ETrap2 {
    public static void main(String[] args) {
        Map<Long, String> users = new HashMap<>();
        users.put(1L, "Asha");
        int id = 1;
        System.out.println(users.get(id));
        System.out.println(users.get((long) id));
        System.out.println(Long.valueOf(1).equals(1));
        System.out.println(1L == 1);
    }
}
```

**Answer: `null`, `Asha`, `false`, `true`.** `Map.get` ka parameter `Object` hai, toh `id` `Integer` mein box hua. `Long.equals` sirf `Long` ko accept karta hai, `Integer(1)` ko nahi. Primitives ke `==` mein numeric promotion hota hai, isliye `1L == 1` true. Spring/JPA code mein `Long` ids ke saath ye bug bahut common hai.

### Trap 3: `0.0`, `-0.0` aur `NaN`

```java
public class ETrap3 {
    public static void main(String[] args) {
        Double a = 0.0, b = -0.0;
        Double n1 = Double.NaN, n2 = Double.NaN;
        System.out.println((0.0 == -0.0) + " " + a.equals(b));
        System.out.println((Double.NaN == Double.NaN) + " " + n1.equals(n2));
    }
}
```

**Answer: `true false`, phir `false true`.** Primitive `==` IEEE 754 follow karta hai. `Double.equals` bits compare karta hai (`doubleToLongBits`), taaki contract bach sake: NaN apne aap ke barabar, aur 0.0 aur -0.0 alag (unke hash bhi alag hain).

### Trap 4: record mein array

```java
import java.util.*;

public class ETrap4 {
    record Order(String id, int[] qty) {}
    record Order2(String id, List<Integer> qty) {}

    public static void main(String[] args) {
        System.out.println(new Order("A", new int[] {1}).equals(new Order("A", new int[] {1})));
        System.out.println(new Order2("A", List.of(1)).equals(new Order2("A", List.of(1))));
        int[] x = {1, 2}, y = {1, 2};
        System.out.println(x.equals(y) + " " + Arrays.equals(x, y));
    }
}
```

**Answer: `false`, `true`, `false true`.** Record array component ko `Objects.equals` se compare karta hai, jo arrays pe identity hai. `List` ka `equals` content compare karta hai. Arrays ka apna `equals` bhi identity hai; content ke liye `Arrays.equals`.

### Trap 5: key mutate kar di

```java
import java.util.*;

public class ETrap5 {
    static class Tag {
        String name;
        Tag(String name) { this.name = name; }
        @Override public boolean equals(Object o) { return o instanceof Tag t && name.equals(t.name); }
        @Override public int hashCode() { return name.hashCode(); }
    }

    public static void main(String[] args) {
        Map<Tag, Integer> counts = new HashMap<>();
        Tag t = new Tag("java");
        counts.put(t, 1);
        t.name = "kotlin";
        System.out.println(counts.get(t));
        System.out.println(counts.get(new Tag("java")));
        System.out.println(counts.size());
    }
}
```

**Answer: `null`, `null`, `1`.** `get(t)` "kotlin" ke hash wale bucket mein dhundhta hai, jahan kuch nahi. `get(new Tag("java"))` sahi bucket mein pahunchta hai aur stored hash bhi match hota hai, par `equals` "java" ko "kotlin" se compare karke false deta hai. Entry map mein hai (size 1), par kisi bhi key se nahi milegi.

### Trap 6: `getClass()` aur anonymous subclass

```java
public class ETrap6 {
    static class Point {
        final int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }

        @Override
        public boolean equals(Object o) {
            if (o == null || getClass() != o.getClass()) return false;
            Point p = (Point) o;
            return x == p.x && y == p.y;
        }

        @Override
        public int hashCode() { return 31 * x + y; }
    }

    public static void main(String[] args) {
        Point p = new Point(1, 2);
        Point q = new Point(1, 2) { };        // anonymous subclass, adds nothing
        System.out.println(p.equals(q));
        System.out.println(p.hashCode() == q.hashCode());
    }
}
```

**Answer: `false`, `true`.** `q` ki runtime class `ETrap6$1` hai, toh `getClass()` check fail. Contract technically nahi toota (unequal objects ka same hash allowed hai), par ek subclass jo kuch naya nahi jodti, wo bhi parent ke barabar nahi. Hibernate proxy ke saath bilkul yahi hota hai. Double-brace initialisation (`new Foo() {{ ... }}`) bhi anonymous subclass hi banata hai.

### Trap 7: sirf `hashCode` override kiya

```java
import java.util.*;

public class ETrap7 {
    static class Code {
        final String value;
        Code(String value) { this.value = value; }
        @Override public int hashCode() { return value.hashCode(); }   // equals() NOT overridden
    }

    public static void main(String[] args) {
        Set<Code> set = new HashSet<>();
        set.add(new Code("IN"));
        set.add(new Code("IN"));
        System.out.println(set.size());
        System.out.println(set.contains(new Code("IN")));
    }
}
```

**Answer: `2`, `false`.** Bucket sahi mila, stored hash bhi match hua, par `equals` Object wala (`==`) hai aur teeno alag objects hain. Dono methods saath mein override hote hain, hamesha.

### Trap 8: `Objects.hash` vs `Objects.hashCode`

```java
import java.util.*;

public class ETrap8 {
    public static void main(String[] args) {
        Integer id = 42;
        System.out.println(id.hashCode());
        System.out.println(Objects.hashCode(id));
        System.out.println(Objects.hash(id));
        System.out.println(Objects.hash(1, 2) == Objects.hash(2, 1));
    }
}
```

**Answer: `42`, `42`, `73`, `false`.** `Objects.hashCode(x)` null-safe `x.hashCode()` hai. `Objects.hash(x)` varargs array ka hash hai: `31 * 1 + 42 = 73`. Aur order matter karta hai (994 vs 1024). Contract kisi ka nahi toota, bas "dono same hain" wali assumption galat hai.

::: card
@q equals aur hashCode ka contract kya hai?
@a Agar `a.equals(b)` true hai toh `a.hashCode() == b.hashCode()` hona hi chahiye. Ulta zaroori nahi: same hash wale objects unequal ho sakte hain (collision). Saath mein `hashCode` ek run ke andar stable rahe jab tak equals wali fields na badlein. `equals` khud reflexive, symmetric, transitive, consistent aur `equals(null)` pe false hona chahiye.
:::

::: card
@q Sirf equals override kiya, hashCode nahi, toh HashMap mein kya hoga?
@a HashMap pehle `hashCode` se bucket chunta hai, phir stored hash compare karta hai, aur tab `equals`. Do logically equal keys ke identity hash alag hain, toh lookup galat bucket mein jaata hai ya hash compare pe fail hota hai, `equals` kabhi call hi nahi hota. Result: `get` null deta hai aur same logical key do baar store ho jaati hai.
:::

::: card
@q Kya Object ka default hashCode memory address hai?
@a Modern HotSpot mein nahi. Default ek thread-local pseudo-random generator se banta hai (JDK 8 se) aur pehli call pe object header mein save ho jaata hai, kyunki GC objects ko move karta hai aur hash stable rehna chahiye. Spec uniqueness ki guarantee bhi nahi deta, do objects ka identity hash same ho sakta hai. `System.identityHashCode` ye value deta hai chahe hashCode override ho.
:::

::: card
@q equals mein getClass() use karein ya instanceof?
@a `getClass()` strict hai: subclass ka object kabhi equal nahi, chahe wo kuch naya na jode, toh Liskov tootta hai aur Hibernate proxies fail hote hain. `instanceof` subclasses accept karta hai aur safe hai jab class `final` ho ya subclasses equality mein state na jodein. Default: final value class + pattern matching `instanceof`, ya record.
:::

::: card
@q Subclass mein naya field jodke equals contract kyun nahi bachta?
@a `ColorPoint extends Point` mein color ko Point ke saath compare karo toh symmetry tootti hai, ignore karo toh transitivity (red == point, point == blue, par red != blue). Instantiable class ko extend karke value component jodna aur contract bachana possible nahi. Fix: composition, `ColorPoint` ke andar ek `Point` field, aur zaroorat ho toh `asPoint()` view.
:::

::: card
@q HashMap key ko insert ke baad mutate karne se kya hota hai?
@a Entry purane hash ke bucket mein padi rehti hai aur node mein purana hash stored hai. Naye hash se lookup doosre bucket mein jaata hai, toh `get`, `containsKey`, `remove` sab fail, jabki iteration mein entry dikhti hai. Same object dobara add ho sakta hai aur memory leak banta hai. Keys immutable rakho, ya pehle remove karo, mutate karo, phir put.
:::

::: card
@q equals mein double fields kaise compare karte hain aur kyun?
@a `Double.compare(a, b) == 0` aur hash ke liye `Double.hashCode(d)`. `==` se `NaN != NaN` (reflexivity tootti hai) aur `0.0 == -0.0` true aata hai jabki unke hash alag hain (contract tootta hai). `Double.compare` NaN ko equal aur 0.0/-0.0 ko alag maanta hai, bilkul `Double.equals` ki tarah. Records bhi primitives ke liye yahi wrapper `compare` semantics use karte hain.
:::

::: card
@q Objects.hash use karna theek hai? Cost kya hai?
@a Readable hai aur zyada tar code ke liye theek. Par har call pe varargs `Object[]` allocate hota hai aur primitives box hote hain, toh hot path pe `31 * result + ...` wala manual formula behtar hai. Dhyan do: `Objects.hash(x)` `31 + x.hashCode()` deta hai, `x.hashCode()` nahi; single field ke liye `Objects.hashCode(x)` lo. Array field ke liye `Arrays.hashCode`.
:::

::: card
@q hashCode mein 31 hi kyun use hota hai?
@a Odd prime hai: even multiplier se overflow pe bits shift hokar kho jaati. `31 * i == (i << 5) - i`, jo JIT optimise kar sakta hai. Hash ke bits achhe se mix hote hain aur `String.hashCode` bhi yahi convention use karta hai. Koi magic nahi, bas achhi aur purani convention.
:::

::: card
@q Records ke equals/hashCode kaise kaam karte hain? Array component ho toh?
@a Compiler saare components pe generate karta hai: same record class zaroori, reference components `Objects.equals` se, primitives wrapper ke `compare` se. hashCode ka exact algorithm unspecified hai. Array component pe `Objects.equals` identity check hai, toh same content wale do records unequal; `toString` bhi `[I@...` chhapta hai. Fix: `List.copyOf` use karo ya teeno methods override karke `Arrays.*` lagao.
:::

::: card
@q compareTo ko equals ke saath consistent kyun hona chahiye?
@a TreeSet/TreeMap equality ke liye sirf `compareTo`/`Comparator` use karte hain, `equals` nahi. Inconsistent hua toh same data HashSet aur TreeSet mein alag behave karta hai. Example: `new BigDecimal("1.0")` aur `"1.00"` `equals` pe false (scale alag) par `compareTo` 0, toh HashSet size 2 aur TreeSet size 1. Comparator ko id jaise tie-breaker pe khatam karo.
:::

::: card
@q JPA entity ka equals/hashCode kaise likhoge?
@a Natural/business key (ISBN, order number) ho toh us pe. Warna id-based: `equals` mein `instanceof` (proxy subclass hai) aur getters (proxy ke fields khaali hote hain), aur id null ho toh false. `hashCode` constant per class (jaise `Book.class.hashCode()`), taaki persist ke baad id aane pe hash na badle. Trade-off: bade sets mein O(n) lookup, jo entity collections ke liye acceptable hai.
:::

::: card
@q Generated id pe seedha Objects.equals/Objects.hash kyun galat hai?
@a Persist se pehle id null hai. `Objects.equals(null, null)` true, toh do naye entities equal ho jaati hain aur Set ek ko drop kar deta hai. Aur hash save se pehle aur baad mein alag hota hai, toh save se pehle `HashSet` mein daali entity galat bucket mein phans jaati hai aur `remove`/`contains` fail hote hain.
:::

::: card
@q Entities pe Lombok @Data kyun nahi lagana chahiye?
@a `@EqualsAndHashCode` saari fields use karta hai: null-se-value wali id, mutable columns, lazy collections. Isse hash badalta hai, lazy collections load hoti hain (ya `LazyInitializationException`), aur bidirectional relations pe `toString`/`hashCode` ek doosre ko call karke `StackOverflowError` dete hain. Entities pe `@Getter`/`@Setter`, `@ToString(onlyExplicitlyIncluded = true)` aur haath se likha equals/hashCode.
:::

::: card
@q Hibernate proxy equals ko kaise tod sakta hai?
@a Proxy runtime pe bani entity ki subclass hai. `getClass() != o.getClass()` proxy aur real object ko unequal bana deta hai. Proxy ke apne fields khaali hote hain, toh equals mein `other.id` null padhega; `other.getId()` intercept hokar sahi id deta hai. Isliye `instanceof` aur getters, aur entity ya in methods ko `final` mat banao.
:::

::: card
@q Cloneable ko broken kyun kehte hain? Alternative?
@a `Cloneable` mein `clone()` method hi nahi hai, wo bas protected `Object.clone()` ka behaviour badalta hai. Copy shallow hoti hai, constructor nahi chalta (invariants skip), `final` fields ke saath deep copy nahi ho sakti, aur API mein checked `CloneNotSupportedException` aur `Object` return hai. Alternative: copy constructor, static factory `copyOf`, ya immutable objects. Arrays ka `clone()` theek hai.
:::

::: card
@q toString override karte waqt kin baaton ka dhyan rakhna chahiye?
@a Debug ke liye useful fields daalo, par passwords, tokens, card numbers jaise secrets kabhi nahi; records ka auto `toString` sab print karta hai, toh override karke mask karo. Entities mein lazy associations aur bidirectional relations nahi, warna `LazyInitializationException` ya `StackOverflowError`. `toString` sasta ho, exception na phenke, aur uske output ko parse mat karo.
:::

::: card
@q finalize() ka kya status hai aur uski jagah kya use karein?
@a Java 9 mein deprecated, Java 18 (JEP 421) mein deprecated for removal. Kab chalega pata nahi, chalega bhi ya nahi guarantee nahi, GC slow karta hai aur object ko resurrect kar sakta hai. Resources ke liye `try-with-resources` + `AutoCloseable`, safety net ke liye `java.lang.ref.Cleaner`. `--finalization=disabled` se test kar sakte ho ki app is pe depend toh nahi karti.
:::

::: card
@q `Map<Long, String>` mein `get(1)` null kyun deta hai jabki key 1L hai?
@a `get` ka parameter `Object` hai, toh `int` 1 `Integer` mein box hota hai. `Long.equals` sirf `Long` instances ke liye true deta hai, toh `Long(1).equals(Integer(1))` false. Fix: `get(1L)` ya `get((long) id)`. Primitive `1L == 1` true hai kyunki wahan numeric promotion hota hai.
:::

::: quiz
@q Ek class ne `equals` override kiya par `hashCode` nahi. Do logically equal objects `HashSet` mein add kiye. `size()` kya hoga?
@options
- 1
- 2 (almost hamesha)
- Compile error
- Runtime exception
@answer 2
@explain Default `hashCode` identity based hai, toh dono ke hash alag hain. HashMap stored hash pehle compare karta hai, `equals` tak baat pahunchti hi nahi. Dono alag elements ki tarah store hote hain.
:::

::: quiz
@q Ye kya print karega?
```java
var a = new java.math.BigDecimal("2.0");
var b = new java.math.BigDecimal("2.00");
System.out.println(new HashSet<>(List.of(a, b)).size() + " " + new TreeSet<>(List.of(a, b)).size());
```
@options
- 1 1
- 2 2
- 2 1
- 1 2
@answer 3
@explain `BigDecimal.equals` scale bhi compare karta hai, toh HashSet ke liye 2.0 aur 2.00 alag hain. TreeSet `compareTo` use karta hai jo sirf value dekhta hai, toh wahan dono same hain.
:::

::: quiz
@q Modern HotSpot mein `Object.hashCode()` ka default value kya hota hai?
@options
- Object ka current memory address
- Class name ka hash
- Ek generated number jo pehli call pe ban ke object header mein store hota hai
- Hamesha 0 jab tak override na karo
@answer 3
@explain HotSpot default mein thread-local pseudo-random generator use karta hai aur value object ke saath save kar leta hai. Address use nahi ho sakta kyunki GC objects ko move karta hai aur hash stable rehna chahiye.
:::

::: quiz
@q `ColorPoint extends Point` ka `equals` plain `Point` ke saath color ignore karta hai, aur doosre `ColorPoint` ke saath color compare karta hai. Kaunsa rule tootta hai?
@options
- Reflexivity
- Transitivity
- Non-nullity
- Koi nahi
@answer 2
@explain `red.equals(p)` true, `p.equals(blue)` true, par `red.equals(blue)` false. Fix inheritance nahi, composition hai.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q {
    record R(int[] a) {}

    public static void main(String[] args) {
        System.out.println(new R(new int[] {1}).equals(new R(new int[] {1})));
    }
}
```
@options
- true
- false
- Compile error
- NullPointerException
@answer 2
@explain Record reference components ko `Objects.equals` se compare karta hai, aur arrays ka `equals` identity hai. Do alag arrays, toh false.
:::

::: quiz
@q JPA entity ke liye `hashCode` ka sabse safe option kaunsa hai jab sirf `@GeneratedValue` id ho?
@options
- `Objects.hash(id)`
- Lombok `@EqualsAndHashCode` default
- Constant per class, jaise `Book.class.hashCode()`
- `System.identityHashCode(this)`
@answer 3
@explain Id persist pe null se value banti hai, toh id-based hash badal jaata hai aur Set mein entity lost ho jaati hai. Constant hash state change pe stable rehta hai, aur equals (same non-null id) ke saath contract bhi follow karta hai.
:::

::: quiz
@q `Objects.hash(42)` kya return karta hai?
@options
- 42
- 73
- 0
- 1
@answer 2
@explain `Objects.hash` varargs array ka hash hai: `31 * 1 + 42 = 73`. Single object ka hash chahiye toh `Objects.hashCode(x)`.
:::

::: quiz
@q `Cloneable` implement karne wali class pe `super.clone()` kya karta hai?
@options
- Deep copy banata hai aur constructor chalata hai
- Shallow, field-by-field copy banata hai, constructor nahi chalta
- Sirf reference return karta hai
- Hamesha `CloneNotSupportedException` deta hai
@answer 2
@explain `Object.clone()` fields copy karta hai par referenced objects (jaise lists) share hote hain, aur koi constructor nahi chalta. Isliye copy constructors ya static factories prefer karo.
:::
