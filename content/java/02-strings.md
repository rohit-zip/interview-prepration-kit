# Strings: pool, immutability, StringBuilder

String Java ka sabse zyada use hone wala object hai: HashMap keys, JSON, logs, SQL, URLs, headers, sab kuch String hai. Interviewers ko ye topic isliye pasand hai kyunki ek hi sawaal se wo JVM memory (pool, heap), design (immutability), performance (concatenation) aur API knowledge, sab check kar lete hain. Is chapter ke baad "`new String("a")` se kitne objects bante hain?" jaise sawaal ka jawab tum internals se doge, ratt ke nahi.

## String andar se: `final` class, `byte[]` aur `coder`

`String` ek `final` class hai (kyun, ye chapter 1 mein dekha) jo `CharSequence`, `Comparable<String>` aur `Serializable` implement karti hai. Khud dekho JDK 25 mein uske instance fields kya hain:

```text
$ javap -p java.lang.String | grep -v "("
public final class java.lang.String implements java.io.Serializable, java.lang.Comparable<java.lang.String>, java.lang.CharSequence, ... {
  private final byte[] value;
  private final byte coder;
  private int hash;
  private boolean hashIsZero;
  ...
}
```

| Field | Kaam |
|---|---|
| `value` | Asli characters, bytes ki form mein |
| `coder` | `0` = LATIN1 (1 byte per char), `1` = UTF16 (2 bytes per char) |
| `hash` | `hashCode()` ka cached result (`0` = abhi compute nahi hua) |
| `hashIsZero` | Agar hash sach mein `0` nikla, toh ye flag set hota hai taaki baar baar compute na ho |

### Compact Strings (JEP 254, Java 9)

Java 8 tak `value` ek `char[]` tha, yaani har character 2 bytes (UTF-16). Par real apps mein zyada tar strings (JSON keys, ids, English text, enum names) sirf Latin-1 range (U+0000 se U+00FF) ke characters se bante hain, jinke liye 1 byte kaafi hai. Isliye Java 9 mein **Compact Strings** aaye:

- Saare characters ≤ U+00FF → `coder = LATIN1`, 1 byte per char.
- Ek bhi character usse bada (jaise `€` U+20AC, ya koi emoji) → **poori string** `UTF16` mein, 2 bytes per char.

| String | coder | `value` ka size |
|---|---|---|
| `"Hello"` | LATIN1 | 5 bytes |
| `"café"` (é = U+00E9) | LATIN1 | 4 bytes |
| `"€100"` | UTF16 | 8 bytes |

Ye poori tarah internal hai: API wahi ki wahi, `length()` aur `charAt()` bilkul same behave karte hain. Heap ka bada hissa usually Strings hi hota hai, toh typical apps mein memory aur GC dono pe accha fark padta hai. `-XX:-CompactStrings` se ise band kar sakte ho (default on hai), par uski zaroorat almost kabhi nahi padti.

### Cached `hash`

`hashCode()` ka formula hai `s[0]*31^(n-1) + s[1]*31^(n-2) + ... + s[n-1]` (int overflow ke saath). Ye O(n) kaam hai, isliye String pehli baar calculate karke `hash` field mein rakh leti hai, agli baar seedha return. Ye sirf isliye safe hai kyunki String immutable hai: content kabhi badlega hi nahi, toh cached hash kabhi stale nahi hoga. HashMap mein String keys itni fast isi wajah se hain.

Dhyan do: `hash` field `final` **nahi** hai. Wo lazily set hota hai, aur do threads ek saath bhi compute kar sakte hain. JDK ka source code khud ise "benign data race" kehta hai: dono threads same value hi likhenge (computation idempotent hai aur immutable data se nikalta hai), toh kisi ko kabhi galat hash nahi dikhega.

::: note
Interview bonus: `"Aa".hashCode()` aur `"BB".hashCode()` dono `2112` hain. Collisions normal hain, isliye `HashMap` (aur String pe `switch`, neeche dekhenge) hash match hone ke baad `equals` se confirm karte hain.
:::

## String pool

**String pool** (HotSpot mein iska naam `StringTable` hai, ek hash table) JVM ka global cache hai jisme har unique content ka ek "canonical" String object rehta hai. Maqsad memory bachana hai, kyunki same literal (`"SUCCESS"`, `"id"`, `"application/json"`) code mein hazaaron jagah aata hai.

### Literal vs `new String("...")`

- **Literal** (`"java"`): JVM pool mein dekhta hai. Equal string pehle se hai toh wahi reference milta hai, nahi hai toh naya object banakar pool mein daal deta hai. HotSpot ye kaam lazily karta hai, jab wo literal wali instruction pehli baar chalti hai.
- **`new String("java")`**: `new` hamesha heap pe ek **naya** object banata hai, chahe wahi content pool mein pada ho. Argument `"java"` khud ek literal hai, toh wo pool mein jaata hai.

```java
public class PoolBasics {
    public static void main(String[] args) {
        String s1 = "java";
        String s2 = "java";
        String s3 = new String("java");

        System.out.println(s1 == s2);           // true  : both point to the pooled object
        System.out.println(s1 == s3);           // false : s3 is a separate heap object
        System.out.println(s1.equals(s3));      // true  : same content
        System.out.println(s1 == s3.intern());  // true  : intern() returns the pooled object
    }
}
```

| Variable | Kahan point karta hai |
|---|---|
| `s1` | Pool wala `"java"` object (#P) |
| `s2` | Wahi #P |
| `s3` | Heap pe naya object #N (content same, identity alag) |

**"`new String("java")` se kitne objects bante hain?"** Jawab: **do String objects** agar `"java"` pool mein pehle se nahi hai (ek literal wala pool mein, ek `new` wala heap pe), warna **ek**. Bonus detail jo interviewer ko impress karti hai: JDK 25 ka `String(String original)` constructor naya array copy nahi karta, sirf original ka `value` reference, `coder` aur cached hash le leta hai. Yaani do String objects, par backing `byte[]` ek hi. Moral: `new String("literal")` likhne ka koi fayda nahi, bas ek faltu object.

### Compile-time constant folding

`javac` constant expressions ko compile time pe hi jod deta hai. `String s = "a" + "b" + "c";` class file mein seedha `"abc"` ban jaata hai (`javap -v` ke constant pool mein `"a"` aur `"b"` dikhte hi nahi). Constant expression mein literals, primitive constants aur **constant variables** aate hain. Constant variable = `final` variable (local ya field) jiska type primitive ya String ho aur jo khud constant expression se initialise hua ho.

```java
public class ConstantFolding {
    static final String PREFIX = "user:";       // constant variable
    static String ja() { return "ja"; }

    public static void main(String[] args) {
        String java = "java";

        String folded = "ja" + "va";              // folded by javac into "java"
        final String a = "ja";                    // constant variable
        String viaFinal = a + "va";               // also folded
        String b = "ja";                          // NOT final: a plain variable
        String viaVar = b + "va";                 // built at runtime
        final String c = ja();                    // final, but a method call is not a constant
        String viaMethod = c + "va";              // built at runtime

        System.out.println(folded == java);              // true
        System.out.println(viaFinal == java);            // true
        System.out.println(viaVar == java);              // false
        System.out.println(viaMethod == java);           // false
        System.out.println((PREFIX + 42) == "user:42");  // true: int literals fold too
    }
}
```

::: warn
`final` lagane se folding tabhi hoti hai jab value khud compile-time constant ho. `final String c = ja();` final hai par constant variable nahi. Aur `static final Integer` ya `static final List` kabhi constant nahi hote.
:::

### Runtime concatenation naya object banata hai

Jahan bhi koi non-constant operand hai, concatenation runtime pe hota hai aur result ek **naya heap object** hota hai jo pool mein **nahi** jaata. Classic sawaal: `String s = new String("a") + new String("b");` se kitne String objects? Literals `"a"` aur `"b"` (pool mein, agar pehle se nahi the), do `new` wale objects, aur result `"ab"`: total **5**. Aur `"ab"` pool mein nahi hai, jab tak tum `intern()` call na karo. (Java 8 tak beech mein ek `StringBuilder` bhi banta tha.)

### `intern()`

`s.intern()` ka contract: pool mein `s` ke equal string hai toh wo return karo; nahi hai toh **`s` ko hi pool mein add karo** aur `s` return karo. Java 7 se pool heap pe hai, toh JVM content copy nahi karta, tumhare object ka reference hi table mein rakh leta hai:

```java
public class InternDemo {
    public static void main(String[] args) {
        String built = new String("ab") + new String("cd");  // "abcd" built at runtime, not pooled
        String pooled = built.intern();                      // pool had no "abcd", so built itself is added
        System.out.println(built == pooled);                 // true
        String literal = "abcd";                             // resolves to the pooled entry, which is built
        System.out.println(built == literal);                // true
    }
}
```

Agar `"abcd"` literal pehle hi kahin execute ho chuka hota, toh pool mein wahi hota aur `built.intern()` literal wala object return karta (`built == pooled` false). Doosra `true` HotSpot ke lazy literal resolution pe bhi depend karta hai, isliye is example ko intern ka behaviour samajhne ke liye use karo, production logic ke liye nahi.

**`intern()` kab use karein?** Jab bahut saare repeated values memory mein rakhne hon (jaise lakhon rows parse karte waqt country codes ya status values), toh `intern()` duplicates hata sakta hai. Par dhyan rakho:

- Har call ek native hash table lookup hai. JDK 25 mein default `StringTableSize` 65536 buckets hai (`-XX:StringTableSize` se badal sakte ho). Stats ke liye `jcmd <pid> VM.stringtable` ya `-XX:+PrintStringTableStatistics`.
- Aksar ek simple `HashMap<String, String>` wala dedup, ya neeche wala GC string deduplication, better option hai.
- Interned strings bhi unreachable hone pe GC ho jaati hain, toh "intern kiya matlab hamesha ke liye memory mein" wali soch galat hai.

### Pool kahan rehta hai?

| Java version | String pool |
|---|---|
| Java 6 tak | **PermGen** mein (fixed size). Zyada `intern()` kiya toh `OutOfMemoryError: PermGen space` |
| Java 7+ | **Heap** mein. Table native memory mein hai, par String objects normal heap objects hain aur normal tareeke se GC hote hain |
| Java 8+ | PermGen hata, Metaspace aaya (class metadata ke liye). Strings phir bhi heap mein hi rehti hain |

Interview mein "string pool Metaspace mein hai" bola toh galat hai. Sahi jawab: **heap mein, Java 7 se**.

### String deduplication (G1 aur baaki GCs)

`-XX:+UseStringDeduplication` (default **off**) `intern()` se bilkul alag feature hai. GC un String objects ko dekhta hai jo kuch GC cycles survive kar chuke hain (`StringDeduplicationAgeThreshold`, default 3), aur jinka content equal hai unke **backing `byte[]` arrays** ko ek shared array pe point kara deta hai. Duplicate arrays garbage ban jaate hain aur memory bachti hai.

Ye kya **nahi** karta: String objects ko merge nahi karta. Har object ka apna header aur fields bane rehte hain, aur `==` ka result bilkul nahi badalta (identity badalti toh program ka behaviour badal jaata).

```java
import java.util.*;

public class DedupDemo {
    // Run with: java -XX:+UseStringDeduplication -Xlog:stringdedup DedupDemo.java
    public static void main(String[] args) throws Exception {
        List<String> keep = new ArrayList<>();
        for (int i = 0; i < 200_000; i++) {
            keep.add(new String(new char[] {'d', 'u', 'p', 'e'}));  // equal content, separate objects and arrays
        }
        for (int round = 0; round < 6; round++) {
            System.gc();                                // let the strings age so they become candidates
            Thread.sleep(200);
        }
        System.out.println(keep.get(0) == keep.get(1));       // false: objects are never merged
        System.out.println(keep.get(0).equals(keep.get(1)));  // true
    }
}
```

JDK 25 pe ye run karo toh log mein `201722/4781.7K (deduped)` jaisi line aati hai (lagbhag 2 lakh arrays share ho gaye), phir bhi `==` false hi rehta hai. Ye feature JEP 192 se G1 ke liye aaya (Java 8u20), aur JDK 18 se Serial, Parallel aur ZGC bhi ise support karte hain.

| | `intern()` | String deduplication |
|---|---|---|
| Kaun karta hai | Tumhara code, explicitly | GC, background mein |
| Kya share hota hai | Poora String object (ek hi reference) | Sirf backing `byte[]` |
| `==` pe asar | Haan, interned strings `==` hoti hain | Koi asar nahi |
| Cost | Har call pe table lookup | GC ka thoda extra kaam, code change zero |

## Immutability: kyun aur kitni pakki

String **immutable** hai: object banne ke baad uska content kabhi nahi badalta. `toUpperCase()`, `replace()`, `concat()`, `trim()`, `substring()` sab naya String return karte hain (kuch badalna hi na ho toh kabhi kabhi wahi object; ye implementation detail hai, uspe logic mat banao).

```java
public class ImmutableDemo {
    public static void main(String[] args) {
        String s = "hello";
        s.concat(" world");           // result thrown away
        s.toUpperCase();              // result thrown away
        System.out.println(s);        // hello

        s = s.concat(" world").toUpperCase();   // reassign the VARIABLE to the new object
        System.out.println(s);        // HELLO WORLD
    }
}
```

Variable reassign hona aur object mutate hona do alag cheezein hain. `s = ...` ne sirf `s` ko naye object pe point kiya; purana `"hello"` object waisa ka waisa hai. Aur class `final` hai, toh koi mutable subclass bhi nahi bana sakta:

```java nocheck
class MyString extends String { }   // compile error: cannot inherit from final java.lang.String
```

### Immutable kyun banaya?

1. **Security**: File paths, URLs, hostnames, DB usernames, class names (`Class.forName("...")`) sab String hain. Socho ek method ne path validate kiya ("ye `/tmp` ke andar hai"), aur use karne se pehle kisi aur reference ne content badal diya. Immutable String ke saath "pehle check karo, phir use karo" safe hai. Class loading bhi isi bharose pe chalta hai.
2. **Pool safety**: Pool ka poora idea hi ye hai ki ek object hazaaron jagah share ho. Agar `"admin"` mutable hota aur kisi ek code path ne use badal diya, toh har jagah ka `"admin"` badal jaata.
3. **Hash caching**: Content fix hai toh `hashCode` ek baar compute karke cache ho sakta hai, jo HashMap/HashSet keys ke liye ideal hai. Mutable key ka hash insert ke baad badal jaaye toh entry galat bucket mein phans jaati hai aur `get` use kabhi nahi dhundh paata.
4. **Thread safety**: Immutable object ko bina kisi synchronization ke kitne bhi threads mein share kar sakte ho. Race condition possible hi nahi.

### "Immutable" ki exact guarantee kya hai?

- Public API ka koi method object ki observable state nahi badalta.
- `value` aur `coder` `private final` hain. `final` fields ki wajah se Java Memory Model guarantee deta hai ki properly constructed String doosre threads ko hamesha poori dikhegi.
- `hash` final nahi hai, par wo content nahi, derived cache hai. Bahar se uska koi fark observe nahi hota.
- Reflection se hack? Java 16/17 se JDK internals strongly encapsulated hain (JEP 396, JEP 403). `String.class.getDeclaredField("value").setAccessible(true)` ab `InaccessibleObjectException` deta hai. Purane Java mein log ye hack karke literals tak badal dete the.
- Immutability sirf String **object** ki hai. Reference variable (`String s`) jab tak `final` nahi, reassign ho sakta hai.

::: interview
"Why is String immutable?" ka jawab 4 points mein do: security, string pool, hashCode caching, thread safety. Phir ek line jodo: "isiliye class `final` bhi hai, warna koi mutable subclass ye saari guarantees tod deta." Bonus: Java 6 mein `substring()` parent ka `char[]` share karta tha, toh ek chhota sa substring bhi bade parent array ko zinda rakhke memory leak kar deta tha. Java 7u6 se `substring()` apna naya array banata hai.
:::

## Comparison: `==`, `equals`, `equalsIgnoreCase`, `compareTo`

| Method | Kya compare karta hai | Note |
|---|---|---|
| `a == b` | Reference identity (same object?) | Content compare karne ke liye kabhi mat use karo |
| `a.equals(b)` | Content, case-sensitive | `a` null hua toh NPE |
| `a.equalsIgnoreCase(b)` | Content, case ignore karke | Character by character compare, locale pe depend nahi karta |
| `a.compareTo(b)` | Lexicographic order, `int` return | Sorting ke liye (`Comparable<String>`) |
| `a.compareToIgnoreCase(b)` | Same, case ignore karke | `String.CASE_INSENSITIVE_ORDER` comparator bhi milta hai |

`compareTo` ka return value: pehla index `k` dhundho jahan chars alag hain, aur `this.charAt(k) - other.charAt(k)` return karo. Agar koi mismatch nahi (ek string doosri ka prefix hai), toh length ka difference. Javadoc exact value define karta hai, par apne code mein sirf sign check karo (`< 0`, `== 0`, `> 0`).

```java
import java.util.*;

public class CompareDemo {
    public static void main(String[] args) {
        System.out.println("apple".compareTo("banana"));       // -1 : 'a' - 'b'
        System.out.println("ab".compareTo("abcd"));            // -2 : a prefix, so length difference
        System.out.println("a".compareTo("B"));                // 31 : 'a' (97) - 'B' (66)
        System.out.println("a".compareToIgnoreCase("B"));      // -1
        System.out.println("Hello".equalsIgnoreCase("hELLO")); // true

        List<String> fruits = new ArrayList<>(List.of("cherry", "apple", "Banana"));
        Collections.sort(fruits);
        System.out.println(fruits);                            // [Banana, apple, cherry]  uppercase sorts first
        fruits.sort(String.CASE_INSENSITIVE_ORDER);
        System.out.println(fruits);                            // [apple, Banana, cherry]

        String input = null;
        System.out.println("yes".equals(input));               // false, no NPE
        System.out.println(Objects.equals(input, null));       // true
    }
}
```

Null-safe comparison ke do tareeke: constant ko left mein rakho (`"yes".equals(input)`), ya `Objects.equals(a, b)` use karo.

::: warn
`toLowerCase()` / `toUpperCase()` bina argument ke default locale use karte hain. Turkish locale mein `"TITLE".toLowerCase()` ka result `"tıtle"` (dotless ı) aata hai, aur `"title".equals(...)` fail ho jaata hai. Protocol keys, enum names, HTTP headers ke liye `toLowerCase(Locale.ROOT)` ya seedha `equalsIgnoreCase` use karo. User ko dikhne wali sorting (naam, cities) ke liye `java.text.Collator` hai.
:::

### String pe `switch`

Java 7 se String pe `switch` chalta hai. Compiler ise do steps mein todta hai: pehle `hashCode()` pe `lookupswitch`, phir match hue bucket mein `equals()` se confirm. Cases `"Aa"`, `"BB"`, `"start"` wale method ka `javap -c` output (thoda trim kiya hua):

```text
 5: invokevirtual String.hashCode
 8: lookupswitch {
          2112: 36        // "Aa" and "BB" share this hash
     109757538: 64        // "start"
       default: 75 }
36: ldc "BB"     ... invokevirtual String.equals
50: ldc "Aa"     ... invokevirtual String.equals
64: ldc "start"  ... invokevirtual String.equals
```

Iske do consequences hain:

- Selector `null` hua toh `hashCode()` call pe hi **NPE**. `default` null ko nahi pakadta.
- Java 21 se (pattern matching for switch) `case null` likh sakte ho.

```java
public class SwitchDemo {
    static String classic(String cmd) {
        switch (cmd) {                       // NPE if cmd is null
            case "start": return "starting";
            case "stop":  return "stopping";
            default:      return "unknown";
        }
    }

    static String modern(String cmd) {
        return switch (cmd) {
            case null    -> "no command";    // Java 21+: null handled explicitly
            case "start" -> "starting";
            case "stop"  -> "stopping";
            default      -> "unknown: " + cmd;
        };
    }

    public static void main(String[] args) {
        System.out.println(classic("start"));   // starting
        System.out.println(modern(null));       // no command
        try {
            classic(null);
        } catch (NullPointerException e) {
            System.out.println("classic switch threw NPE");
        }
    }
}
```

## Concatenation: `+`, `StringBuilder`, `StringBuffer`

### `+` ke peeche kya hota hai

- **Java 8 tak**: `javac` `"Hi " + name + ", age " + age` ko `new StringBuilder().append("Hi ").append(name)...toString()` chain mein compile karta tha.
- **Java 9+ (JEP 280)**: `javac` ek `invokedynamic` instruction daalta hai jiska bootstrap `StringConcatFactory.makeConcatWithConstants` hai. JDK 25 pe compile karke `javap -c` dekho:

```text
invokedynamic #7, 0  // InvokeDynamic #0:makeConcatWithConstants:(Ljava/lang/String;I)Ljava/lang/String;
```

Constant parts (`"Hi "`, `", age "`) ek "recipe" mein chale jaate hain, aur strings ko jodne ki actual strategy runtime pe JDK decide karta hai. Fayda: JDK upgrade karte hi concatenation ka better implementation mil jaata hai, bina code recompile kiye, aur bytecode bhi chhota hota hai. Matlab ek expression ke andar `+` likhna bilkul fine hai, wahan haath se `StringBuilder` likhne ki zaroorat nahi.

### Loop mein `+=`: O(n²)

Indy ek **expression** ko optimise karta hai, loop ko nahi. Har iteration mein `s += "x"` poori purani string copy karke naya object banata hai. Iteration `i` pe lagbhag `i` chars copy hote hain, toh total 1 + 2 + ... + n = **O(n²)**.

```java
public class ConcatLoop {
    public static void main(String[] args) {
        int n = 100_000;

        long t0 = System.nanoTime();
        String s = "";
        for (int i = 0; i < n; i++) {
            s += "x";                       // copies the whole string every time: O(n^2) overall
        }
        long t1 = System.nanoTime();

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            sb.append("x");                 // amortised O(1) per append
        }
        String fast = sb.toString();
        long t2 = System.nanoTime();

        System.out.println(s.equals(fast));                          // true
        System.out.println("+= loop      : " + (t1 - t0) / 1_000_000 + " ms");
        System.out.println("StringBuilder: " + (t2 - t1) / 1_000_000 + " ms");
    }
}
```

Ek MacBook pe JDK 25 ke saath n = 1,00,000 ke liye `+=` loop ~250 ms leta hai aur `StringBuilder` ~1 ms (exact numbers machine pe depend karte hain). Quadratic hai, toh n ko 10 guna karoge toh `+=` ka time roughly 100 guna badhega. DSA mein ye galti TLE ka seedha raasta hai.

### `StringBuilder`

Mutable sequence: andar `byte[] value`, `coder` aur `count` (kitne chars bhare hain). `append` array mein likhta jaata hai; jagah khatam hui toh bada array banakar copy (ArrayList jaisa, amortised O(1)).

- Default capacity **16**. `new StringBuilder("abc")` → 16 + 3 = **19**. `new StringBuilder(100)` → 100.
- Growth rule: nayi capacity = `max(required, old * 2 + 2)`. Ek ek char append karo toh 16 → 34 → 70 → 142...
- Final size pehle se pata hai toh capacity de do: `new StringBuilder(expectedLength)`. Saare resizes bach jaate hain.
- Builder bhi compact hai: shuru mein LATIN1, aur pehla non-Latin-1 char aate hi UTF16 mein "inflate" ho jaata hai.

```java
public class BuilderDemo {
    public static void main(String[] args) {
        StringBuilder sb = new StringBuilder();
        System.out.print(sb.capacity());                       // 16
        for (int i = 0; i < 40; i++) {
            int before = sb.capacity();
            sb.append('x');
            if (sb.capacity() != before) System.out.print(" -> " + sb.capacity());
        }
        System.out.println();                                  // 16 -> 34 -> 70

        StringBuilder b = new StringBuilder("hello");
        b.insert(0, "[").append("]");                          // [hello]
        b.setCharAt(1, 'H');                                   // [Hello]
        b.replace(1, 6, "World");                              // [World]
        b.deleteCharAt(0);                                     // World]
        b.reverse();                                           // ]dlroW
        System.out.println(b);

        b.setLength(0);                                        // reuse the same builder
        b.repeat("ab", 3).repeat('-', 2);                      // Java 21+
        System.out.println(b);                                 // ababab--

        StringBuilder x = new StringBuilder("hi"), y = new StringBuilder("hi");
        System.out.println(x.equals(y));                       // false: equals() is NOT overridden
        System.out.println(x.compareTo(y) == 0);               // true : Comparable since Java 11
        System.out.println("hi".contentEquals(x));             // true
    }
}
```

::: warn
`StringBuilder` `equals()` aur `hashCode()` override nahi karta, dono `Object` wale identity based hain. Do builders ka content compare karna hai toh `compareTo` (Java 11+), `contentEquals`, ya `toString().equals(...)`. Aur builder ko kabhi HashMap key mat banao.
:::

### `StringBuffer`

`StringBuffer` (Java 1.0) ki API same hai, par har public method `synchronized` hai. `StringBuilder` Java 5 mein aaya: wahi cheez, bina locking ke.

| | `String` | `StringBuilder` | `StringBuffer` |
|---|---|---|---|
| Mutable? | Nahi | Haan | Haan |
| Thread-safe? | Haan (immutable hai) | Nahi | Haan (synchronized methods) |
| Speed | Har "change" = naya object | Sabse fast | Lock ka overhead |
| Kab use | Default choice, keys, constants | Loop mein string banana, single thread | Purani APIs; naye code mein lagbhag kabhi nahi |

String banana almost hamesha ek thread ke andar local variable mein hota hai, isliye `StringBuilder`. Aur multiple threads ek builder share karein toh per-method lock bhi kaafi nahi: `if (sb.length() > 0) sb.append(",")` jaisa check-then-act phir bhi race karega. Wahan har thread apna builder rakhe aur end mein results join karo.

### `String.join`, `StringJoiner`, `Collectors.joining`

Delimiter wale joins ke liye "last comma hatao" wala jugaad mat likho:

```java
import java.util.*;
import java.util.stream.*;

public class JoinDemo {
    public static void main(String[] args) {
        System.out.println(String.join(", ", "a", "b", "c"));       // a, b, c
        System.out.println(String.join("|", List.of("x", "y")));     // x|y

        StringJoiner sj = new StringJoiner(", ", "[", "]");          // delimiter, prefix, suffix
        sj.setEmptyValue("EMPTY");
        System.out.println(sj);                                      // EMPTY
        sj.add("one").add("two");
        System.out.println(sj);                                      // [one, two]

        String braces = Stream.of("a", "b", "c")
                .collect(Collectors.joining(", ", "{", "}"));         // uses a StringJoiner internally
        System.out.println(braces);                                  // {a, b, c}
    }
}
```

## Modern String API (Java 11 se 21 tak)

| Method | Since | Kya karta hai |
|---|---|---|
| `isBlank()` | 11 | Empty hai ya sirf whitespace? |
| `strip()`, `stripLeading()`, `stripTrailing()` | 11 | Unicode-aware trim |
| `repeat(n)` | 11 | `"ab".repeat(3)` → `"ababab"` |
| `lines()` | 11 | `\n`, `\r`, `\r\n` pe todkar `Stream<String>` |
| `indent(n)` | 12 | Har line ke aage `n` spaces jodo (negative `n` = hatao); line endings `\n` ho jaati hain aur end mein `\n` lagta hai |
| `transform(f)` | 12 | `f.apply(this)`: method chain ke beech apna function lagao |
| `formatted(args...)` | 15 | `String.format(this, args)` ka instance version |
| `stripIndent()`, `translateEscapes()` | 15 | Text blocks wale helpers |
| `chars()`, `codePoints()` | 8 | `IntStream` of chars / code points |
| `splitWithDelimiters(regex, limit)` | 21 | Split karo, par delimiters bhi result mein rakho |
| `StringBuilder.repeat(...)` | 21 | Builder mein repeat karke append |

### `strip` vs `trim`

- `trim()` (Java 1.0) har wo char hatata hai jiska code ≤ U+0020: space, `\t`, `\n`, `\r` aur baaki ASCII control chars. Unicode spaces (jaise em space U+2003) ko nahi pehchanta.
- `strip()` `Character.isWhitespace()` use karta hai, toh Unicode whitespace bhi hata deta hai. `isBlank()` bhi isi rule pe chalta hai.
- Trap: non-breaking space (U+00A0, HTML ka `&nbsp;`) `Character.isWhitespace` ke hisaab se whitespace **nahi** hai. Toh `strip()` use nahi hatata aur `isBlank()` `false` deta hai. Web se copy-paste hua data saaf karna hai toh pehle `replace(' ', ' ')` karo.

```java
import java.util.*;

public class ModernApi {
    public static void main(String[] args) {
        String em = " hi ";                                        // em spaces around "hi"
        System.out.println(em.trim().length() + " " + em.strip().length()); // 4 2
        String nbsp = " hi ";                                      // non-breaking spaces
        System.out.println(nbsp.strip().length());                           // 4: NBSP is not whitespace
        System.out.println(" \t\n".isBlank() + " " + " ".isEmpty());         // true false

        System.out.println("ab".repeat(3));                                  // ababab
        System.out.println("a\nb\r\nc".lines().count());                     // 3
        System.out.println("Hi %s, you are %d".formatted("Asha", 30));       // Hi Asha, you are 30
        System.out.print("a\nb".indent(2));                                  // "  a\n  b\n"

        String shout = "hello".transform(s -> s + "!").transform(String::toUpperCase);
        System.out.println(shout);                                           // HELLO!

        System.out.println("hello".chars().filter(c -> c == 'l').count());   // 2
        System.out.println(Arrays.toString("a1b22c".splitWithDelimiters("\\d+", 0))); // [a, 1, b, 22, c]
    }
}
```

::: tip
`System.out.println("x".transform(String::toUpperCase))` compile hi nahi hota ("reference to println is ambiguous"): generic return type `R` ko compiler `println(char[])` aur `println(String)` dono se match kar sakta hai. Result pehle ek typed variable mein rakho, jaisa upar `shout` mein kiya.
:::

### Text blocks (Java 15)

Multi-line strings ke liye `"""` (JEP 378, Java 15 mein final). JSON, SQL, HTML test data ke liye perfect. Rules:

1. Opening `"""` ke baad usi line pe kuch nahi likhte; content agli line se shuru hota hai.
2. **Incidental whitespace** hat jaata hai: compiler saari non-blank lines aur closing `"""` (agar wo apni line pe hai) mein se sabse kam indentation dhundhta hai, aur utna har line se kaat deta hai. Isliye text block tumhare code ke indentation ke saath align reh sakta hai.
3. Har line ka trailing whitespace hata diya jaata hai, aur line endings `\n` ho jaati hain (file Windows wali ho tab bhi).
4. Closing `"""` apni alag line pe hai → string `\n` pe khatam hoti hai. Last content line ke end mein hai → koi `\n` nahi.
5. Do naye escapes: line ke end mein `\` matlab "yahan newline mat daalo" (line continuation), aur `\s` matlab ek space jo strip nahi hoga.

```java
public class TextBlocks {
    public static void main(String[] args) {
        String json = """
            {
              "name": "Asha",
              "city": "Pune"
            }
            """;
        System.out.print(json);                         // 4 lines; the common 12-space indent is gone
        System.out.println(json.endsWith("\n"));        // true: closing """ is on its own line

        String sql = """
            SELECT id, name \
            FROM users \
            WHERE active = 1""";
        System.out.println(sql);                        // SELECT id, name FROM users WHERE active = 1

        String padded = """
            red  \s
            green\s
            """;
        System.out.print(padded.replace(' ', '.'));     // "red..." then "green."

        String shifted = """
                indented
            base
            """;
        System.out.print(shifted.replace(' ', '.'));    // "....indented" then "base"

        String tb = """
            abc""";
        System.out.println(tb == "abc");                // true: a text block is a literal, so it is interned
    }
}
```

`padded` mein `red` ke baad teen spaces bache, kyunki trailing whitespace strip karne ka step escapes translate hone se **pehle** hota hai. Us waqt line `\s` pe khatam ho rahi thi, toh uske pehle wale do spaces trailing the hi nahi.

::: note
String Templates (`STR."Hello \{name}"`) Java 21 aur 22 mein preview feature the, par JDK 23 mein hata diye gaye. Java 25 mein ye feature hai hi nahi. Values daalne ke liye `formatted()`, `String.format` ya simple `+` use karo.
:::

### `split()`: regex ke jaal

`split` ka argument ek **regex** hai, plain string nahi. Teen bade traps:

1. **Regex metacharacters**: `.` ka matlab "koi bhi char". `"a.b".split(".")` mein har char delimiter ban gaya, saare tokens empty, aur trailing empty tokens hat gaye → **khaali array**. Escape karo: `"\\."` ya `Pattern.quote(".")`. Yahi story `|`, `$`, `*`, `+`, `?`, `(`, `[`, `\` ki hai.
2. **Trailing empty strings hat jaate hain** (default limit 0 pe). Leading empty string nahi hatti. Sab tokens chahiye toh `split(",", -1)`.
3. **Positive limit** `n`: zyada se zyada `n` parts, aur last part mein baaki sab kuch.

```java
import java.util.*;
import java.util.regex.Pattern;

public class SplitPitfalls {
    public static void main(String[] args) {
        System.out.println("a.b".split(".").length);                           // 0
        System.out.println(Arrays.toString("a.b".split("\\.")));               // [a, b]
        System.out.println(Arrays.toString("a.b".split(Pattern.quote("."))));  // [a, b]
        System.out.println(Arrays.toString("a|b".split("|")));                 // [a, |, b]

        System.out.println(Arrays.toString("a,b,,".split(",")));               // [a, b]
        System.out.println(Arrays.toString("a,b,,".split(",", -1)));           // [a, b, , ]
        System.out.println(Arrays.toString(",a,b".split(",")));                // [, a, b]
        System.out.println(Arrays.toString("k=v=w".split("=", 2)));            // [k, v=w]

        System.out.println("".split(",").length);                              // 1: [""], not 0!
        System.out.println(Arrays.toString("  a  b ".split("\\s+")));         // [, a, b]
        System.out.println(Arrays.toString("  a  b ".strip().split("\\s+")));  // [a, b]
    }
}
```

Performance note: `split` ek single non-meta char (jaise `","`) ya ek escaped char (jaise `"\\."`) ke liye fast path leta hai. Baaki har regex har call pe compile hota hai. Hot loop mein complex regex hai toh `Pattern` ko ek baar `static final` field mein compile karo aur `PATTERN.split(line)` use karo.

### `String.valueOf(null)` ka overload trap

```java
import java.util.*;

public class ValueOfNull {
    public static void main(String[] args) {
        Object obj = null;
        System.out.println(String.valueOf(obj));            // null  (valueOf(Object) handles null)
        System.out.println("" + obj);                       // null
        System.out.println(Objects.toString(obj, "N/A"));   // N/A

        char[] chars = null;
        try {
            System.out.println(String.valueOf(chars));      // valueOf(char[]) reads the array: NPE
        } catch (NullPointerException e) {
            System.out.println("NPE from valueOf(char[])");
        }
        try {
            System.out.println(String.valueOf(null));       // compiles! the most specific overload is valueOf(char[])
        } catch (NullPointerException e) {
            System.out.println("NPE from valueOf(null)");
        }
    }
}
```

Literal `null` `valueOf(Object)` aur `valueOf(char[])` dono se match karta hai. Compiler "most specific" overload chunta hai, aur `char[]` `Object` ka subtype hai, toh `valueOf(char[])` call hota hai jo array ko padhte hi NPE deta hai. Rule of thumb: null ho sakne wale object ko string banana ho toh `String.valueOf(obj)` ya `Objects.toString(obj, default)`, kabhi `obj.toString()` nahi.

## `char` vs code points

Java ka `char` 16-bit hai: ek **UTF-16 code unit**, poora Unicode character nahi. Unicode code points U+10FFFF tak jaate hain. U+FFFF se upar wale (**supplementary characters**: zyada tar emoji, kuch rare CJK characters, math symbols) do `char` mein store hote hain, jise **surrogate pair** kehte hain (high surrogate + low surrogate).

```java
public class CodePoints {
    public static void main(String[] args) {
        String s = "Hi😀";        // "Hi" + grinning face emoji U+1F600 (a surrogate pair)
        System.out.println(s.length());                               // 4: counts chars (code units)
        System.out.println(s.codePointCount(0, s.length()));          // 3: counts real characters
        System.out.println(Character.isHighSurrogate(s.charAt(2)));   // true: only half of the emoji
        System.out.println(Integer.toHexString(s.codePointAt(2)));    // 1f600
        System.out.println(s.chars().count() + " " + s.codePoints().count());   // 4 3

        // Reversing char by char splits the surrogate pair and corrupts the emoji
        StringBuilder manual = new StringBuilder();
        for (int i = s.length() - 1; i >= 0; i--) manual.append(s.charAt(i));
        String good = new StringBuilder(s).reverse().toString();    // reverse() keeps pairs together
        System.out.println(manual.toString().equals(good));           // false
        System.out.println(Integer.toHexString(good.codePointAt(0))); // 1f600

        s.codePoints().forEach(cp -> System.out.print(Character.charCount(cp) + " "));   // 1 1 2
        System.out.println();
    }
}
```

- `length()`, `charAt()`, `substring()` sab code units pe chalte hain. `s.substring(0, 3)` upar wale emoji ko beech se kaat dega.
- Asli characters ginne hain (username ki length limit, "emoji ke saath string reverse karo") toh `codePoints()`, `codePointCount()` aur `Character.charCount(cp)` use karo.
- Ek level aur upar: user jo "ek character" dekhta hai (grapheme) wo kai code points ka ho sakta hai. Skin-tone wala thumbs-up emoji 2 code points (4 chars) hai, par screen pe ek dikhta hai. Iske liye `BreakIterator.getCharacterInstance()` ya regex `\X`.
- Compact Strings yaad karo: ek emoji poori string ko UTF16 bana deta hai.
- DSA mein: `int[26]` frequency array tabhi chalta hai jab input lowercase English letters ho. General Unicode input ke liye code points ka `HashMap<Integer, Integer>` lo.

::: interview
"Reverse a string" ke baad follow-up aata hai: "emoji ho toh?" Jawab: char-by-char reverse surrogate pairs tod deta hai; `StringBuilder.reverse()` pairs ko saath rakhta hai, ya `codePoints()` pe kaam karo. Skin tones ya flags jaise multi-code-point sequences ke liye grapheme level (`BreakIterator`) chahiye.
:::

## Interview traps: "ye kya print karega?"

Pehle khud answer socho, phir neeche dekho.

### Trap 1: pool identity

```java
public class STrap1 {
    public static void main(String[] args) {
        String a = "interview";
        String b = new String("interview");
        String c = b.intern();
        String d = "inter" + "view";
        System.out.println((a == b) + " " + (a == c) + " " + (a == d) + " " + a.equals(b));
    }
}
```

**Answer: `false true true true`.** `b` naya heap object hai. `b.intern()` pool wala object (yaani `a`) return karta hai. `"inter" + "view"` compile time pe fold hokar wahi literal ban gaya.

### Trap 2: `final` aur constant folding

```java
public class STrap2 {
    public static void main(String[] args) {
        String full = "SpringBoot";
        final String f = "Spring";
        String nf = "Spring";
        System.out.println((f + "Boot") == full);
        System.out.println((nf + "Boot") == full);
        System.out.println((nf + "Boot").intern() == full);
    }
}
```

**Answer: `true`, `false`, `true`.** `f` constant variable hai, toh `f + "Boot"` compile time pe `"SpringBoot"` literal ban gaya. `nf` normal variable hai, toh runtime pe naya object bana. `intern()` pool wala `"SpringBoot"` return karta hai.

### Trap 3: intern kiska reference deta hai?

```java
public class STrap3 {
    public static void main(String[] args) {
        String s = new StringBuilder("hello").append("2026").toString();
        System.out.println(s.intern() == s);
        String t = new StringBuilder("hel").append("lo").toString();
        System.out.println(t.intern() == t);
    }
}
```

**Answer: `true`, `false`.** `"hello2026"` pool mein nahi tha, toh `s.intern()` ne `s` ko hi pool mein daal diya aur wahi return kiya. Par `"hello"` pehli line ke literal (`new StringBuilder("hello")`) ki wajah se pool mein pehle se tha, toh `t.intern()` wo literal object deta hai, `t` nahi.

### Trap 4: substring identity

```java
public class STrap4 {
    public static void main(String[] args) {
        String s = "hello";
        System.out.println(s.substring(0) == s);
        System.out.println(s.substring(0, 2) == "he");
        System.out.println(s.substring(1) == s.substring(1));
    }
}
```

**Answer: `true`, `false`, `false`.** Poori range ka substring JDK ke implementation mein `this` hi return karta hai (Javadoc iska promise nahi karta). Baaki har substring naya object hai, pooled nahi. Moral: Strings pe `==` kabhi nahi.

### Trap 5: return value ignore kar di

```java
public class STrap5 {
    public static void main(String[] args) {
        String name = "  asha  ";
        name.trim();
        name.toUpperCase();
        name.replace('a', 'A');
        System.out.println("[" + name + "]");
    }
}
```

**Answer: `[  asha  ]`.** Teeno methods naye Strings return karte hain jo kisi variable mein gaye hi nahi. Fix: `name = name.trim().toUpperCase();`. IntelliJ ka "result of method call ignored" inspection yahi pakadta hai.

### Trap 6: loop mein `+=` aur char arithmetic

```java
public class STrap6 {
    public static void main(String[] args) {
        String s = "";
        for (char c = 'a'; c < 'd'; c++) {
            s += c + 1;
        }
        System.out.println(s);
    }
}
```

**Answer: `9899100`.** `s += c + 1` ka matlab `s = s + (c + 1)`: right side pehle evaluate hota hai, aur `char + int` = `int` (98, 99, 100). Letters chahiye the toh `s += (char) (c + 1)` → `bcd`. Aur yaad rakho, loop mein `+=` waise bhi O(n²) hai; badi loops mein `StringBuilder` lo.

### Trap 7: `null` ke saath concatenation

```java
public class STrap7 {
    public static void main(String[] args) {
        String s = null;
        s += "a";
        String t = null;
        System.out.println(s + " " + (t + null) + " " + ("x" + null).length());
    }
}
```

**Answer: `nulla nullnull 5`.** String concatenation null ko `"null"` text mein badal deta hai, koi NPE nahi. `"x" + null` = `"xnull"`, length 5. (Null pe method call, jaise `s.length()`, zaroor NPE deta.)

### Trap 8: `switch` on null

```java
public class STrap8 {
    public static void main(String[] args) {
        String status = null;
        try {
            switch (status) {
                case "ACTIVE" -> System.out.println("active");
                default -> System.out.println("default");
            }
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
    }
}
```

**Answer: `NPE`.** String switch pehle `status.hashCode()` call karta hai. `default` null ko nahi pakadta, chahe arrow syntax ho. Java 21+ mein `case null ->` likho.

### Trap 9: concatenation ka order

```java
public class STrap9 {
    public static void main(String[] args) {
        System.out.println("" + 1 + 2);
        System.out.println(1 + 2 + "");
        System.out.println(1 + 2 + "3" + 4 + 5);
        System.out.println('a' + 'b' + "c");
    }
}
```

**Answer: `12`, `3`, `3345`, `195c`.** `+` left se right evaluate hota hai. Jab tak dono operands numeric hain, addition hota hai; ek baar String aa gayi toh aage sab concatenation. `'a' + 'b'` = 97 + 98 = 195, phir `"c"` juda.

### Trap 10: split aur builder equality

```java
public class STrap10 {
    public static void main(String[] args) {
        System.out.println("1.2.3".split(".").length);
        System.out.println("a,b,,".split(",").length);
        System.out.println(new StringBuilder("x").equals(new StringBuilder("x")));
    }
}
```

**Answer: `0`, `2`, `false`.** `.` regex mein "koi bhi char" hai, saare tokens empty aur trailing empties hat gaye. Doosre mein trailing empty strings hat gayi. `StringBuilder` `equals` override nahi karta, toh identity compare hui.

::: card
@q String immutable kyun hai?
@a Chaar reasons: (1) security: paths, URLs, class names, credentials String mein hote hain, validate karne ke baad koi badal na sake; (2) string pool: ek object hazaaron jagah safely share ho sake; (3) hashCode cache ho sake, isliye HashMap key ke liye perfect; (4) thread safety bina synchronization ke. Isi liye class `final` bhi hai, taaki koi mutable subclass ye guarantees na tode.
:::

::: card
@q `new String("hello")` se kitne objects bante hain?
@a Do String objects agar `"hello"` pool mein pehle se nahi hai: ek literal wala pool mein, ek `new` wala heap pe. Pool mein pehle se hai toh sirf ek naya. Modern JDK mein dono same backing `byte[]` share karte hain, kyunki `String(String)` constructor array copy nahi karta.
:::

::: card
@q String pool kahan rehta hai?
@a Java 7 se heap mein. Java 6 tak PermGen mein tha, jahan zyada intern karne pe `OutOfMemoryError: PermGen space` aata tha. Java 8 mein PermGen ki jagah Metaspace aaya, par wo class metadata ke liye hai; String pool ke objects heap pe hi hain aur normal GC hote hain.
:::

::: card
@q `intern()` kya karta hai aur kab use karna chahiye?
@a Pool mein equal string hai toh wo return karta hai, warna isi object ko pool mein add karke wahi return karta hai (Java 7+ mein reference store hota hai, copy nahi). Use tab jab bahut saare repeated values memory mein rakhne hon. Har call native hash table lookup hai, toh har jagah mat lagao; aksar HashMap-based dedup ya GC string deduplication better hai.
:::

::: card
@q Compact Strings kya hain?
@a JEP 254, Java 9. String ke andar `char[]` ki jagah `byte[]` + `coder` field. Saare chars Latin-1 (≤ U+00FF) mein hain toh 1 byte per char (LATIN1), warna poori string 2 bytes per char (UTF16). API same rehti hai, sirf memory bachti hai. `-XX:-CompactStrings` se band ho sakta hai, default on.
:::

::: card
@q String ka hashCode cache kaise hota hai aur ye thread-safe kyun hai?
@a Pehli `hashCode()` call pe compute karke non-final `hash` field mein store hota hai (asli 0 ke liye `hashIsZero` flag). Do threads ek saath compute karein toh bhi dono same value likhenge, kyunki result immutable content se nikalta hai. JDK ise benign data race kehta hai. Ye sirf immutability ki wajah se possible hai.
:::

::: card
@q `==`, `equals`, `equalsIgnoreCase` aur `compareTo` mein fark?
@a `==` reference identity check karta hai. `equals` content (case-sensitive), `equalsIgnoreCase` case ignore karke. `compareTo` lexicographic order deta hai: pehle mismatch pe chars ka difference, prefix ho toh length ka difference. Null-safe compare ke liye `"const".equals(x)` ya `Objects.equals(a, b)`.
:::

::: card
@q `final String a = "ja"; (a + "va") == "java"` true kyun hai, aur bina final ke false kyun?
@a `final` + constant initializer = constant variable, toh `a + "va"` compile-time constant expression hai aur javac use `"java"` literal mein fold kar deta hai, jo pooled hai. Bina final ke `a` normal variable hai, concatenation runtime pe hota hai aur naya unpooled object banta hai. Final variable agar method call se initialise hua toh bhi folding nahi hoti.
:::

::: card
@q Java 9 ke baad `+` operator kaise compile hota hai?
@a JEP 280: javac `invokedynamic` emit karta hai jiska bootstrap `StringConcatFactory.makeConcatWithConstants` hai. Constant parts recipe mein jaate hain aur joining strategy runtime pe JDK chunta hai. Fayda: bina recompile ke JDK upgrade se faster concatenation, aur chhota bytecode. Java 8 tak ye `StringBuilder.append` chain banta tha.
:::

::: card
@q Loop mein `s += x` kyun bura hai?
@a Har iteration poori purani string copy karke naya String object banata hai, toh total kaam 1 + 2 + ... + n = O(n²), plus bahut saara garbage. Indy concatenation ek expression ko optimise karta hai, loop ko nahi. Loop mein `StringBuilder` use karo, jo amortised O(1) per append hai.
:::

::: card
@q `StringBuilder` vs `StringBuffer`?
@a API same hai. `StringBuffer` (Java 1.0) ke methods `synchronized` hain, `StringBuilder` (Java 5) bina locking ke, isliye fast. String building almost hamesha single thread mein local variable pe hoti hai, toh `StringBuilder` default hai. Per-method locking compound operations (check-then-append) ko waise bhi atomic nahi banata.
:::

::: card
@q `StringBuilder` ki capacity kaise badhti hai?
@a Default 16; `new StringBuilder(str)` mein 16 + str.length(). Jagah kam padi toh nayi capacity = max(required, old * 2 + 2), yaani 16 → 34 → 70 → 142. Har resize array copy hai, toh final size pata ho toh constructor mein capacity de do. `setLength(0)` se builder reuse kar sakte ho.
:::

::: card
@q G1 string deduplication `intern()` se kaise alag hai?
@a `-XX:+UseStringDeduplication` (default off) mein GC equal content wale, kuch cycles survive kar chuke String objects ke backing `byte[]` ek kar deta hai. String objects alag hi rehte hain, toh `==` nahi badalta aur code change zero. `intern()` explicitly poora object share karta hai. Dedup pehle sirf G1 mein tha (JEP 192), JDK 18 se Serial, Parallel aur ZGC mein bhi.
:::

::: card
@q `strip()` aur `trim()` mein kya fark hai? `isBlank()` vs `isEmpty()`?
@a `trim()` sirf ≤ U+0020 wale chars (space aur ASCII control chars) hatata hai. `strip()` (Java 11) `Character.isWhitespace` use karta hai, toh Unicode spaces bhi hatata hai. Non-breaking space (U+00A0) dono nahi hatate. `isEmpty()` sirf length 0 check karta hai, `isBlank()` empty ya sirf whitespace.
:::

::: card
@q String pe `switch` andar se kaise kaam karta hai? Null pass karo toh?
@a Compiler pehle `hashCode()` pe lookupswitch banata hai, phir us bucket ke candidates ko `equals()` se confirm karta hai (collisions jaise "Aa"/"BB" ki wajah se). Null selector pe `hashCode()` call hi NPE de deta hai, `default` nahi pakadta. Java 21 se `case null` likh sakte ho.
:::

::: card
@q `split()` ke common pitfalls kya hain?
@a Argument regex hai: `split(".")` ya `split("|")` galat result dete hain, `"\\."` ya `Pattern.quote` use karo. Default limit 0 pe trailing empty strings hat jaati hain (leading nahi); sab chahiye toh limit -1. `"".split(",")` length 1 deta hai. Hot loop mein complex regex ke liye `Pattern` pre-compile karo.
:::

::: card
@q `length()` aur `codePointCount()` mein kya fark hai?
@a `length()` UTF-16 code units (chars) ginta hai. Emoji jaise supplementary characters (U+FFFF se upar) do chars ka surrogate pair hote hain, toh `"Hi" + emoji` ki length 4 par code points 3. Real characters ke liye `codePoints()`/`codePointCount`; screen pe dikhne wale characters (graphemes) ke liye `BreakIterator`.
:::

::: card
@q Text block mein incidental whitespace kya hai?
@a Code ke indentation ki wajah se aaye leading spaces. Compiler saari non-blank lines aur closing `"""` (agar apni line pe ho) ka minimum indentation nikal ke har line se hata deta hai; trailing spaces bhi strip hote hain aur line endings `\n` ho jaati hain. Line ke end mein `\` newline suppress karta hai, `\s` ek pakka space deta hai.
:::

::: card
@q Purane Java ka substring memory leak kya tha?
@a Java 6 tak `substring()` naya array nahi banata tha, parent ka `char[]` offset/count ke saath share karta tha. Ek bade string (jaise poori file) se chhota substring rakha toh poora bada array GC nahi hota tha. Java 7u6 se substring naya array copy karta hai: O(k) time, par leak khatam.
:::

::: card
@q `String.valueOf(null)` kya karta hai?
@a Compile ho jaata hai, par NPE deta hai. Literal null `valueOf(Object)` aur `valueOf(char[])` dono se match karta hai, compiler most specific overload `char[]` chunta hai, jo array dereference karke NPE deta hai. `Object` type ka null variable pass karo toh `valueOf(Object)` chalta hai aur `"null"` milta hai.
:::

::: quiz
@q `String a = "x"; String b = new String("x");` ke baad `a == b` kya hoga?
@options
- true
- false
- Compile error
- Depends on JVM flags
@answer 2
@explain `new` hamesha heap pe naya object banata hai. `a` pool wale object ko point karta hai, `b` naye object ko. Content same hai toh `a.equals(b)` true hoga.
:::

::: quiz
@q `"a.b.c".split(".").length` kya hoga?
@options
- 3
- 1
- 0
- 5
@answer 3
@explain `split` ka argument regex hai aur `.` har char match karta hai. Saare tokens empty bante hain, aur limit 0 pe trailing empty strings hat jaati hain, toh khaali array. Sahi: `split("\\.")`.
:::

::: quiz
@q Java 8 mein String pool kahan rehta hai?
@options
- PermGen
- Metaspace
- Heap
- Thread stack
@answer 3
@explain Java 7 se pool heap pe hai. PermGen Java 8 mein hata aur Metaspace aaya, par Metaspace class metadata ke liye hai, strings ke liye nahi.
:::

::: quiz
@q Ye kya print karega?
```java
final String p = "ab";
String q = "ab";
System.out.println(((p + "c") == "abc") + " " + ((q + "c") == "abc"));
```
@options
- true true
- true false
- false false
- false true
@answer 2
@explain `p` constant variable hai, toh `p + "c"` compile time pe `"abc"` literal mein fold ho gaya. `q` normal variable hai, concatenation runtime pe hua aur naya object bana.
:::

::: quiz
@q `"Hi😀".length()` (Hi + ek emoji) kya return karega?
@options
- 3
- 4
- 6
- 2
@answer 2
@explain Emoji U+1F600 supplementary character hai, jo do `char` (surrogate pair) leta hai. `length()` chars ginta hai: 2 + 2 = 4. `codePointCount` 3 dega.
:::

::: quiz
@q `System.out.println(1 + 2 + "3" + 4 + 5);` kya print karega?
@options
- 15
- 3345
- 12345
- 339
@answer 2
@explain Left se right: 1 + 2 = 3 (numeric), phir `3 + "3"` = `"33"`, aage sab concatenation: `"334"`, `"3345"`.
:::

::: quiz
@q `-XX:+UseStringDeduplication` on karne ke baad kya hota hai?
@options
- Saare equal String objects merge ho jaate hain aur `==` true dene lagta hai
- Har String automatically intern ho jaati hai
- GC equal content wali surviving strings ke backing `byte[]` share karwa deta hai, objects alag rehte hain
- Compile time pe duplicate literals hat jaate hain
@answer 3
@explain Deduplication sirf backing arrays share karta hai. String objects aur unki identity same rehti hai, isliye `==` ka result kabhi nahi badalta.
:::

::: quiz
@q Empty `StringBuilder` mein ek ek karke 17 chars append kiye. Ab `capacity()` kya hogi?
@options
- 17
- 32
- 34
- 24
@answer 3
@explain Default capacity 16 hai. 17th char pe resize hota hai: max(17, 16 * 2 + 2) = 34.
:::

::: quiz
@q String pe `switch` mein selector `null` ho aur `default` case maujood ho, toh kya hoga (bina `case null` ke)?
@options
- `default` branch chalegi
- Kuch nahi hoga
- NullPointerException
- Compile error
@answer 3
@explain String switch pehle selector ka `hashCode()` call karta hai, toh null pe NPE aata hai. `default` null ko handle nahi karta. Java 21+ mein `case null` likh sakte ho.
:::
