# Fail-fast vs fail-safe; Comparable vs Comparator

[Chapter 6](#/topic/java-06) mein do cheezon ka trailer dekha tha: for-each mein `remove` karne pe `ConcurrentModificationException` (CME), aur `Comparable` vs `Comparator` ka basic farak. Wahan rules the; is chapter mein mechanism hai. Interview mein sawaal yahi se aate hain: "fail-fast iterator andar se kaise kaam karta hai?", "fail-safe kya hota hai, aur kya ye sach mein 'safe' hai?", "aakhri element hatane pe CME aata hai par second-last pe kyun nahi?", "`(a, b) -> a - b` mein kya galat hai?", "'Comparison method violates its general contract!' production mein kyun aaya?". Pehle iterators: contract, `modCount` ki machinery, safe tareeke, aur concurrent collections ke snapshot aur weakly consistent iterators. Phir ordering: `compareTo` ka contract, `Comparator` ke modern combinators, aur wo bugs jo tests mein nahi pakde jaate.

## Iterator ka contract

`Iterable<T>` ka ek hi kaam hai: `iterator()` dena. `Iterator<T>` ek cursor hai jiske chaar methods hain:

| Method | Kaam | Rule |
|---|---|---|
| `hasNext()` | Aur element bacha hai? | Side-effect free hona chahiye, kitni bhi baar call karo |
| `next()` | Agla element do, cursor aage | Kuch na bacha ho toh `NoSuchElementException` |
| `remove()` | Jo element **abhi `next()` ne diya**, use hatao | Default method `UnsupportedOperationException("remove")` phenkta hai (optional operation). Har `next()` ke baad sirf ek baar, warna `IllegalStateException` |
| `forEachRemaining(action)` (Java 8) | Jo bacha hai us pe action chalao | Default: `while (hasNext()) action.accept(next())` |

For-each loop compiler ke liye shortcut hai. Chapter 6 mein dekha tha ki `Iterable` pe ye `iterator()` + `hasNext()`/`next()` ban jaata hai. Ek farak yaad rakho: **array** pe for-each koi iterator nahi banata; JLS (14.14.2) ke hisaab se wo seedha index wala loop ban jaata hai, isliye array pe CME ka sawaal hi nahi. `Iterable.forEach(lambda)` (Java 8) ka default version andar for-each hi chalata hai, par `ArrayList` jaisi classes use override karke apna tez loop deti hain.

```java
import java.util.*;

public class IteratorContract {
    public static void main(String[] args) {
        List<String> langs = new ArrayList<>(List.of("java", "go", "rust", "kotlin"));
        Iterator<String> it = langs.iterator();

        System.out.println(it.next());                   // java : next() works even without hasNext()
        it.remove();                                     // removes "java", the element last returned
        try {
            it.remove();                                 // second remove() without a next() in between
        } catch (IllegalStateException e) {
            System.out.println("IllegalStateException");
        }

        it.next();                                       // go
        it.forEachRemaining(s -> System.out.print(s + " "));   // only what is left: rust kotlin
        System.out.println();
        try {
            it.next();                                   // nothing left
        } catch (NoSuchElementException e) {
            System.out.println("NoSuchElementException");
        }
        System.out.println(langs);                       // [go, rust, kotlin]

        Iterator<String> readOnly = List.of("a", "b").iterator();
        readOnly.next();
        try {
            readOnly.remove();                           // remove() is an optional operation
        } catch (UnsupportedOperationException e) {
            System.out.println("UnsupportedOperationException");
        }
    }
}
```

`Iterator` ka purana bhai `Enumeration` hai (`Vector.elements()`, `Hashtable.keys()`): sirf `hasMoreElements()`/`nextElement()`, koi `remove` nahi. Naye code mein ye nahi likhte, par interview mein ek fact poochha jaata hai: `Vector` ke Javadoc ke mutabik uske `iterator()` fail-fast hain, par `elements()` wala `Enumeration` **fail-fast nahi** hai. Purane API pe `Enumeration` mile toh `asIterator()` (Java 9) se use `Iterator` bana sakte ho.

## Fail-fast andar se: `modCount` aur `expectedModCount`

`ArrayList`, `HashMap`, `HashSet`, `TreeMap`, `ArrayDeque`, `PriorityQueue`: `java.util` ke saare general-purpose collections ke iterators **fail-fast** hain. Zyada tar mein machinery ek `int` counter hai (`ArrayDeque` apvaad hai: wo `modCount` nahi rakhta, aur iterator ko khaali `null` slot mile toh CME deta hai). `AbstractList` mein `protected transient int modCount` hai (`HashMap`, `TreeMap`, `PriorityQueue` ka apna field hai), aur har **structural modification** (jo size badle: `add`, `remove`, `clear`, `addAll`) pe `modCount++` hota hai. Iterator bante waqt uski copy le leta hai. JDK 25 ka `ArrayList.Itr` (thoda trim kiya hua):

```java nocheck
// java.util.ArrayList (JDK 25), trimmed
private class Itr implements Iterator<E> {
    int cursor;                       // index of next element to return
    int lastRet = -1;                 // index of last element returned; -1 if no such
    int expectedModCount = modCount;  // copy of the list's counter, taken at creation

    public boolean hasNext() {
        return cursor != size;        // note: no modCount check here
    }

    public E next() {
        checkForComodification();     // the actual fail-fast check
        int i = cursor;
        if (i >= size) throw new NoSuchElementException();
        Object[] elementData = ArrayList.this.elementData;
        if (i >= elementData.length) throw new ConcurrentModificationException();
        cursor = i + 1;
        return (E) elementData[lastRet = i];
    }

    public void remove() {
        if (lastRet < 0) throw new IllegalStateException();
        checkForComodification();
        ArrayList.this.remove(lastRet);   // this bumps modCount ...
        cursor = lastRet;
        lastRet = -1;
        expectedModCount = modCount;      // ... and the iterator re-syncs, so its own change is legal
    }

    final void checkForComodification() {
        if (modCount != expectedModCount) throw new ConcurrentModificationException();
    }
}
```

Teen baatein isi code se nikalti hain, aur aage ke saare traps inhi pe hain:

1. Check **`next()`** mein hai, `hasNext()` mein nahi. `hasNext()` sirf `cursor != size` dekhta hai.
2. `Iterator.remove()` legal hai kyunki wo `expectedModCount` ko dobara sync kar leta hai. List ka apna `remove` ye nahi karta.
3. "Structural" ka matlab hai size badalna. `set(i, x)` structural nahi, toh loop ke andar `set` CME nahi deta. `HashMap` mein bhi existing key pe `put` sirf value replace karta hai aur `modCount` nahi badhata; nayi key daalna structural hai. HashMap ka `modCount` aur uska `HashIterator` [chapter 7](#/topic/java-07) mein hain.

Naam mein "Concurrent" hai, par iske liye doosra thread zaroori nahi. **Single thread** kaafi hai: tumhara apna loop, tumhara apna `remove`:

```java
import java.util.*;

public class FailFastDemo {
    public static void main(String[] args) {
        List<Integer> ids = new ArrayList<>(List.of(1, 2, 3, 4, 5));
        try {
            for (Integer id : ids) {
                if (id == 1) ids.remove(id);             // remove(Object): structural change, modCount++
            }
        } catch (ConcurrentModificationException e) {
            StackTraceElement top = e.getStackTrace()[0];
            System.out.println("CME from " + top.getClassName() + "." + top.getMethodName());
        }
        System.out.println(ids);                         // [2, 3, 4, 5] : the remove itself happened

        List<String> names = new ArrayList<>(List.of("a", "b", "c"));
        for (String n : names) {
            names.set(0, n.toUpperCase());               // set() is not structural: no CME
        }
        System.out.println(names);                       // [C, b, c]

        Map<String, Integer> stock = new HashMap<>(Map.of("pen", 1, "ink", 2));
        for (String k : stock.keySet()) {
            stock.put(k, 0);                             // existing key: value update only, not structural
        }
        System.out.println(stock.values());              // [0, 0]
        try {
            for (String k : stock.keySet()) {
                stock.put(k + "-new", 1);                // new key: structural
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("HashMap: CME on new key");
        }
    }
}
```

Pehli line `CME from java.util.ArrayList$Itr.checkForComodification` print karti hai: exception `remove` se nahi, **agle `next()`** se aaya. Remove ho chuka hai; collection consistent hai, bas iterator ne aage chalne se mana kar diya.

Do JDK 25 details jo log nahi jaante: `ArrayList.sort(...)` aur `ArrayList.replaceAll(...)` bhi `modCount++` karte hain, chahe size na badle (source mein `replaceAll` ke paas ek TODO comment bhi hai). Toh loop ke andar list sort karna CME deta hai, already sorted list pe bhi (Trap 8).

### Ye concurrency ka tool nahi hai

`modCount` ek plain `int` hai: na `volatile`, na lock. Doosra thread list badle toh iterator wala thread naya `modCount` dekhega, iski koi guarantee Java Memory Model nahi deta ([mt-03](#/topic/mt-03)). Isliye `ArrayList` ka Javadoc khud kehta hai ki fail-fast behaviour guarantee nahi kiya ja sakta, CME **best-effort basis** pe aata hai, aur program ki correctness us pe depend nahi karni chahiye: *"the fail-fast behavior of iterators should be used only to detect bugs."* Fail-fast ek smoke detector hai, fire extinguisher nahi. Synchronized collection bhi isse nahi bachata: `Vector` ke iterators bhi fail-fast hain, aur `Collections.synchronizedList` pe iteration ke liye khud lock lena padta hai ([mt-09](#/topic/mt-09)).

### Best effort ka saboot: second-last vs last

"Best effort" sirf multi-threading ki baat nahi; single thread mein bhi CME miss hota hai. Same loop, teen alag elements hata ke dekho:

```java
import java.util.*;

public class BestEffort {
    static void removeDuring(String target) {
        List<String> list = new ArrayList<>(List.of("a", "b", "c", "d"));
        List<String> seen = new ArrayList<>();
        try {
            for (String s : list) {
                seen.add(s);
                if (s.equals(target)) list.remove(s);
            }
            System.out.println("remove " + target + ": no exception, seen=" + seen + " list=" + list);
        } catch (ConcurrentModificationException e) {
            System.out.println("remove " + target + ": CME, seen=" + seen + " list=" + list);
        }
    }

    public static void main(String[] args) {
        removeDuring("a");      // first element
        removeDuring("c");      // second-to-last
        removeDuring("d");      // last
    }
}
```

Output:

```text
remove a: CME, seen=[a] list=[b, c, d]
remove c: no exception, seen=[a, b, c] list=[a, b, d]
remove d: CME, seen=[a, b, c, d] list=[a, b, c]
```

Ulta lagta hai na? "Aakhri element hatana safe hoga" galat nikla, aur second-last chupchaap chal gaya. Sirf `cursor` aur `size` ka hisaab karo:

| Kya hataya | `next()` ke baad `cursor` | Remove ke baad `size` | `hasNext()` = `cursor != size` | Nateeja |
|---|---|---|---|---|
| `c` (second-last, index 2) | 3 | 3 | `3 != 3` → false | Loop khatam. `d` kabhi dekha hi nahi gaya. Koi exception nahi |
| `d` (last, index 3) | 4 | 3 | `4 != 3` → true | `next()` chala, `modCount` check fail → CME |

Second-last wala case sabse khatarnak hai: na exception, na log, bas ek element process nahi hua. "Expired items hatao" jaisa loop production mein aadha kaam karke nikal jaata hai.

::: warn
CME aaye toh bug pakda gaya. CME **na** aaye toh ye proof nahi ki code sahi hai. Loop ke andar collection ka apna `add`/`remove` kabhi mat chalao; neeche wale safe tareeke use karo.
:::

## Loop ke andar safely badalna

| Kaam | Safe tareeka | Note |
|---|---|---|
| Condition pe hatana | `removeIf(predicate)` | Sabse saaf. `ArrayList` pe O(n): pehle pass mein hatane wale index ek bitset mein mark, doosre mein compaction |
| Iterate karte hue hatana (complex logic) | `Iterator.remove()` | Har `next()` ke baad ek hi baar |
| Value replace | `ListIterator.set(x)`, ya loop ke bahar `list.replaceAll(f)` | `set` structural nahi |
| Beech mein insert | `ListIterator.add(x)` | Cursor ke **pehle** judta hai; agla `next()` use nahi lautata |
| Map entries hatana | `map.entrySet().removeIf(...)`, `map.values().removeIf(...)`, ya entry iterator pe `it.remove()` | Views live hain |
| Map values badalna | `entry.setValue(v)` ya `map.replaceAll((k, v) -> ...)` | Structural nahi |
| Kuch bhi, simple tareeke se | Copy pe iterate: `for (T x : new ArrayList<>(list))` | Extra O(n) memory |

Index wala `for (int i...)` loop bhi CME nahi deta, par remove ke baad `i--` bhoola toh agla element skip, aur `ArrayList` pe har remove O(n) shift hai, toh poora loop O(n²).

```java
import java.util.*;

public class SafeEdits {
    public static void main(String[] args) {
        List<Integer> nums = new ArrayList<>(List.of(1, 2, 3, 4, 5, 6));
        for (Iterator<Integer> it = nums.iterator(); it.hasNext(); ) {
            if (it.next() % 2 == 0) it.remove();         // iterator syncs expectedModCount itself
        }
        System.out.println(nums);                        // [1, 3, 5]

        nums.removeIf(n -> n > 4);                       // one call, one O(n) pass on ArrayList
        System.out.println(nums);                        // [1, 3]

        List<String> steps = new ArrayList<>(List.of("build", "test", "deploy"));
        ListIterator<String> li = steps.listIterator();
        while (li.hasNext()) {
            String s = li.next();
            if (s.equals("test")) li.add("scan");        // inserted before the cursor: next() won't return it
            if (s.equals("deploy")) li.set("DEPLOY");     // replaces the element last returned by next()
        }
        System.out.println(steps);                       // [build, test, scan, DEPLOY]
        while (li.hasPrevious()) System.out.print(li.previous() + " ");   // walk backwards
        System.out.println();                            // DEPLOY scan test build

        Map<String, Integer> cart = new HashMap<>(Map.of("pen", 0, "ink", 2, "pad", 1));
        for (Iterator<Map.Entry<String, Integer>> it = cart.entrySet().iterator(); it.hasNext(); ) {
            Map.Entry<String, Integer> e = it.next();
            if (e.getValue() == 0) it.remove();          // remove the whole mapping safely
            else e.setValue(e.getValue() * 10);          // setValue is not structural
        }
        System.out.println(new TreeMap<>(cart));         // {ink=20, pad=10}
    }
}
```

`ListIterator` `List` ka upgraded cursor hai: dono directions (`previous()`, `hasPrevious()`), index (`nextIndex()`), aur teen write operations: `remove`, `set`, `add`. `ArrayList.ListItr` mein `add` bhi `expectedModCount = modCount` karta hai, isiliye legal hai.

```mermaid
flowchart TD
    A["Loop ke andar collection badalna hai"] --> B{"Kya badalna hai?"}
    B -->|Condition pe hatana| C["removeIf"]
    B -->|Hatana, complex logic| D["Iterator.remove"]
    B -->|Value replace| E["ListIterator.set / Entry.setValue"]
    B -->|Beech mein insert| F["ListIterator.add"]
    B -->|Doosre threads bhi likhte hain| G["ConcurrentHashMap / CopyOnWriteArrayList"]
```

## "Fail-safe": snapshot aur weakly consistent iterators

Interview mein "fail-fast vs fail-safe" poochha jaata hai, par ek baat se shuru karo jo interviewer ko impress karti hai: **"fail-safe" JDK ka official term nahi hai.** JDK 25 ke `java.base` source mein ye shabd collections ke liye kahin nahi aata. JDK do precise terms use karta hai:

- **Snapshot** iterator (`CopyOnWriteArrayList`, `CopyOnWriteArraySet`): iterator banne ke pal ka internal array pakad leta hai. Wo array kabhi badalta nahi (har write nayi copy banata hai), toh interference impossible hai: **CME kabhi nahi**, aur iterator ko baad ka koi add/remove/set **kabhi nahi dikhta**. Iterator ke `remove`, `set`, `add` `UnsupportedOperationException` dete hain.
- **Weakly consistent** iterator (`ConcurrentHashMap`, `ConcurrentSkipListMap`, `ConcurrentLinkedQueue`, blocking queues): `java.util.concurrent` package doc ki definition: doosre operations ke saath parallel chal sakta hai, **kabhi CME nahi** deta, construction ke waqt jo elements the unhe **exactly ek baar** deta hai, aur baad ke changes **dikha bhi sakta hai, nahi bhi**. Koi copy nahi banti; iterator live data structure pe chalta hai. CHM ka iterator `remove()` support karta hai.

"Safe" ka matlab sirf itna hai ki exception nahi aayega. Data ka "is pal ka exact" view koi nahi deta: snapshot purana ho sakta hai, weakly consistent beech ka mix.

```java
import java.util.*;
import java.util.concurrent.*;

public class SnapshotVsWeak {
    public static void main(String[] args) {
        List<String> cow = new CopyOnWriteArrayList<>(List.of("a", "b", "c"));
        Iterator<String> snap = cow.iterator();          // holds the array as it is right now
        cow.add("d");
        cow.remove("a");
        StringBuilder sb = new StringBuilder();
        snap.forEachRemaining(sb::append);
        System.out.println(sb + " vs list " + cow);      // abc vs list [b, c, d]

        for (String s : cow) {
            if (s.equals("b")) cow.add("e");             // no CME, and the loop does not see "e"
        }
        System.out.println(cow);                         // [b, c, d, e]

        Iterator<String> it = cow.iterator();
        it.next();
        try {
            it.remove();                                 // snapshot iterators are read-only
        } catch (UnsupportedOperationException e) {
            System.out.println("COW iterator.remove: UnsupportedOperationException");
        }

        Map<String, Integer> chm = new ConcurrentHashMap<>(Map.of("p", 1, "q", 2, "r", 3));
        for (String k : chm.keySet()) {
            if (k.equals("q")) chm.remove(k);            // no CME from a weakly consistent iterator
            chm.putIfAbsent("new", 0);                   // this loop may or may not visit "new"
        }
        System.out.println(new TreeMap<>(chm));          // {new=0, p=1, r=3}
    }
}
```

COW ka snapshot sasta nahi hai: har write poora array copy karta hai, isliye ye sirf read-mostly, chhoti lists (listeners, config) ke liye hai. CHM ke weakly consistent iterator ka ek live demo (jisme hata hua key bhi loop mein dikh gaya) aur COW ki write cost ka benchmark [mt-09](#/topic/mt-09) mein hai.

| | Fail-fast | Snapshot | Weakly consistent |
|---|---|---|---|
| Kaun | `ArrayList`, `HashMap`, `HashSet`, `TreeMap`, `ArrayDeque`, `PriorityQueue` | `CopyOnWriteArrayList`, `CopyOnWriteArraySet` | `ConcurrentHashMap`, `ConcurrentSkipListMap`/`Set`, `ConcurrentLinkedQueue`, `BlockingQueue`s |
| Modification pe CME | ✓ (best effort) | ✗ kabhi nahi | ✗ kabhi nahi |
| Baad ke changes dikhenge? | Iteration hi fail hogi | ✗ kabhi nahi | Shayad; guarantee nahi |
| `iterator.remove()` | ✓ | ✗ UOE | ✓ (CHM) |
| Collection thread-safe? | ✗ | ✓ | ✓ |
| Kharcha | Ek `int` compare | Har write pe O(n) array copy | Koi copy nahi; result "fuzzy" |
| Mechanism | `modCount` vs `expectedModCount` | Kabhi na badalne wala array reference | Live structure pe hi traversal |

::: interview
"Fail-safe iterator kya hai?" ka strong jawab: "JDK ye term use nahi karta; do alag cheezein hain. Snapshot iterator, jaise `CopyOnWriteArrayList`, construction ke waqt ka array pakadta hai: CME nahi, updates nahi dikhte, `remove` UOE. Weakly consistent iterator, jaise `ConcurrentHashMap`, live structure pe chalta hai: CME nahi, purane elements exactly ek baar, naye shayad. Dono ka trade-off staleness hai. Fail-fast `ArrayList`/`HashMap` ka hai: `modCount` mismatch pe CME, par best effort, sirf bug detection ke liye."
:::

## Spliterator, ek chhote section mein

`Spliterator` (Java 8) streams ka iterator hai: `tryAdvance(action)` ek element process karta hai (`hasNext` + `next` ek call mein), `forEachRemaining` baaki sab, `trySplit()` bacha hua kaam do hisson mein todta hai taaki parallel stream doosre thread ko de sake, `estimateSize()` andaza deta hai, aur `characteristics()` batata hai ki source `SIZED`, `ORDERED`, `IMMUTABLE`, `CONCURRENT` waghera hai. Teen iterator styles yahan bhi dikhte hain: `ArrayList` ka spliterator late-binding aur fail-fast hai, COW wala `IMMUTABLE` (snapshot), aur CHM wala `CONCURRENT`. Custom spliterator ki zaroorat machine coding mein lagbhag kabhi nahi padti; `Iterable` ka default spliterator kaisa hota hai, wo [lld-11](#/topic/lld-11) mein dekha tha.

```java
import java.util.*;
import java.util.concurrent.*;

public class SpliteratorDemo {
    public static void main(String[] args) {
        List<Integer> list = new ArrayList<>(List.of(1, 2, 3, 4, 5, 6, 7, 8));
        Spliterator<Integer> right = list.spliterator();
        Spliterator<Integer> left = right.trySplit();    // hands off the first half
        System.out.println(left.estimateSize() + " + " + right.estimateSize());   // 4 + 4
        left.tryAdvance(x -> System.out.println("left starts at " + x));          // left starts at 1
        right.forEachRemaining(x -> System.out.print(x + " "));                   // 5 6 7 8
        System.out.println();

        System.out.println(list.spliterator().hasCharacteristics(Spliterator.SIZED));        // true
        System.out.println(new CopyOnWriteArrayList<>(list).spliterator()
                .hasCharacteristics(Spliterator.IMMUTABLE));                                 // true : snapshot
        System.out.println(new ConcurrentHashMap<>(Map.of(1, 1)).keySet().spliterator()
                .hasCharacteristics(Spliterator.CONCURRENT));                                // true
    }
}
```

Stream ke andar source list ko badalna **interference** hai, aur yahan fail-fast aur bhi kamzor hai: JDK 25 ka `ArrayListSpliterator.forEachRemaining` `modCount` sirf **loop ke end** mein check karta hai. Ek experiment: `[1, 2, 3]` ke stream mein `map(x -> { if (x == 1) list.remove(Integer.valueOf(3)); return x; })` chalao. JDK 25 pe CME nahi aata; spliterator purane array ka ab khaali (`null`) slot padh ke lambda ko `null` deta hai, aur `x == 1` ki unboxing pe `NullPointerException` aata hai. Stream ke source ko kabhi mat chhedo.

## Comparable: natural ordering

`Comparable<T>` (`java.lang`) class ke **andar** ek order define karta hai: `int compareTo(T other)`. Negative matlab "main chhota", zero "barabar", positive "main bada". Isko "natural ordering" kehte hain, aur `String`, `Integer`, `BigDecimal`, `LocalDate`, enums, sab Comparable hain. Jo bhi API order maangti hai aur tumne comparator nahi diya, wo isi pe chalti hai: `Collections.sort(list)`, `Arrays.sort(Object[])`, `TreeSet`/`TreeMap`, `PriorityQueue`, `Stream.sorted()`, `Collections.max`.

Contract (`compareTo` aur `compare` dono ka same hai) teen rules ka hai:

1. **Sign antisymmetry**: `sgn(x.compareTo(y)) == -sgn(y.compareTo(x))`. Isme `x.compareTo(x) == 0` bhi aa jaata hai.
2. **Transitivity**: `x > y` aur `y > z` toh `x > z`.
3. **Equal ka matlab sach mein equal**: `x.compareTo(y) == 0` toh har `z` ke liye `x` aur `y` ka `z` se compare same sign de.

Aur do recommendations: `compareTo(null)` pe `NullPointerException` (jabki `equals(null)` `false` deta hai), aur natural ordering **consistent with equals** ho, yaani `compareTo == 0` tabhi jab `equals` true. Ye "strongly recommended" hai, required nahi; kyun zaroori hai, wo agle section mein.

Return value ka sirf **sign** matter karta hai. `String.compareTo` `-1`, `31` jaisi values deta hai ([chapter 2](#/topic/java-02)); apne code mein kabhi `== -1` check mat karo, hamesha `< 0`.

```java
import java.util.*;

public class NaturalOrder {
    record Version(int major, int minor, int patch) implements Comparable<Version> {
        private static final Comparator<Version> ORDER =
                Comparator.comparingInt(Version::major)
                          .thenComparingInt(Version::minor)
                          .thenComparingInt(Version::patch);

        static Version parse(String s) {
            String[] p = s.split("\\.");
            return new Version(Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]));
        }

        @Override
        public int compareTo(Version other) {
            return ORDER.compare(this, other);           // uses every component, so consistent with equals
        }

        @Override
        public String toString() {
            return major + "." + minor + "." + patch;
        }
    }

    static class Ticket {}                               // not Comparable

    public static void main(String[] args) {
        List<String> raw = List.of("1.10.0", "1.2.3", "1.9.12", "1.2.10");
        System.out.println(new TreeSet<>(raw));          // [1.10.0, 1.2.10, 1.2.3, 1.9.12] : String order

        List<Version> versions = new ArrayList<>(raw.stream().map(Version::parse).toList());
        Collections.sort(versions);                      // uses compareTo
        System.out.println(versions);                    // [1.2.3, 1.2.10, 1.9.12, 1.10.0]
        System.out.println(Collections.max(versions));   // 1.10.0

        TreeSet<Version> set = new TreeSet<>(versions);
        System.out.println(set.ceiling(new Version(1, 3, 0)));   // 1.9.12

        try {
            new TreeSet<Object>().add(new Ticket());     // even the FIRST add compares the key with itself
        } catch (ClassCastException e) {
            System.out.println("ClassCastException");
        }
        try {
            versions.get(0).compareTo(null);
        } catch (NullPointerException e) {
            System.out.println("compareTo(null): NPE");
        }
    }
}
```

Pehli line real bug hai: version strings ko `String` ki tarah sort kiya toh `"1.10.0"` sabse pehle aaya. Ek mazedaar detail: non-Comparable object `TreeSet` mein **pehle hi** `add` pe `ClassCastException` deta hai, kyunki JDK 25 ka `TreeMap.addEntryToEmptyMap` type check ke liye `compare(key, key)` chalata hai.

## Consistent with equals: TreeSet/TreeMap ka nazariya

`HashSet`/`HashMap` equality `hashCode` + `equals` se decide karte hain. `TreeSet`/`TreeMap` `equals` ko **kabhi call nahi karte**: unke liye `compare(a, b) == 0` matlab "same key". Comparator `equals` se consistent nahi hai toh:

- `TreeSet.add` doosre element ko duplicate maan ke `false` lautata hai (element gayab).
- `TreeMap.put` naya entry nahi banata; **purani key rakhta hai aur sirf value badal deta hai** (JDK 25 `TreeMap.put` mein `t.value = value`, key ko haath nahi lagata). Ek order ka status doosre order pe chipak jaata hai (Trap 3).
- `contains`/`containsKey` un objects ke liye `true` dete hain jo set mein hain hi nahi.

`BigDecimal` (`"1.0"` vs `"1.00"`) wala JDK ka khud ka example aur `Comparator.comparing(Employee::name)` se employees gayab hone wala case [chapter 3](#/topic/java-03) mein hai; `comparingInt(String::length)` wala `TreeSet` trap chapter 6 mein. Rule ek hi hai: sorted collection ka comparator ek **unique tie-breaker** (id, ya poora natural order) pe khatam karo. Red-black tree mein ye `compare` kaise navigate karta hai, wo [chapter 8](#/topic/java-08) mein.

`HashMap` bhi `Comparable` ka faayda uthata hai: jab ek bucket tree ban jaata hai (treeify) aur keys ki class khud apne type se Comparable ho (jaise `String`, ya `class Id implements Comparable<Id>`), toh us tree ke andar order `compareTo` se tay hota hai ([chapter 7](#/topic/java-07)).

## Comparator: bahar se plug hone wala order

`Comparator<T>` (`java.util`) order ko class ke **bahar** rakhta hai: `int compare(T a, T b)`. Ek class ke jitne chahe utne orders, aur un classes ke liye bhi jinka source tumhare paas nahi. Ye GoF ka **Strategy** pattern hai: `List.sort`, `TreeMap`, `PriorityQueue` context hain, aur ordering ka rule bahar se aata hai ([lld-09](#/topic/lld-09)).

| | `Comparable<T>` | `Comparator<T>` |
|---|---|---|
| Package | `java.lang` | `java.util` |
| Method | `compareTo(T other)` | `compare(T a, T b)` |
| Kahan likha jaata hai | Class ke andar (class badalni padti hai) | Bahar: lambda, method reference, alag class |
| Kitne orders | Ek (natural) | Jitne chahiye |
| Kab | Ek obvious order ho: number, date, version, money | Context ke hisaab se order: "salary se", "naam se", "nearest first" |
| Jahan use hota hai | `Collections.sort(list)`, `new TreeSet<>()` | `list.sort(cmp)`, `new TreeSet<>(cmp)`, `new PriorityQueue<>(cmp)` |

Ek chhoti trivia: `Comparator` interface mein `boolean equals(Object)` bhi declared hai, phir bhi ye functional interface hai, kyunki `Object` ke public methods abstract method count mein nahi gine jaate.

### Modern combinators (Java 8+)

Haath se `if/else` waale comparators ab nahi likhte. Static factories aur default methods se chain banate hain:

- `Comparator.comparing(keyExtractor)`: key ke natural order se. `comparing(keyExtractor, keyComparator)`: key pe custom order, jaise `comparing(Emp::name, String.CASE_INSENSITIVE_ORDER)`.
- `comparingInt` / `comparingLong` / `comparingDouble`: primitive key, **har comparison pe boxing nahi**. `comparing(Emp::salary)` har call pe do `Integer` bana sakta hai; `comparingInt` seedha `Integer.compare` karta hai.
- `thenComparing(...)` / `thenComparingInt(...)`: tie-breaker. Pehla comparator 0 de tabhi chalta hai.
- `reversed()`: poori chain ulti. Andar `Collections.reverseOrder(this)` hai, jo arguments **swap** karta hai (`cmp.compare(b, a)`), negate nahi karta, kyunki `-Integer.MIN_VALUE` khud overflow hai.
- `Comparator.naturalOrder()`, `Comparator.reverseOrder()`: Comparable types ke liye ready-made.
- `Comparator.nullsFirst(cmp)` / `nullsLast(cmp)`: `null` ko pehle/aakhir rakhta hai, baaki `cmp` se. Dhyan do: ye jis cheez ko compare karta hai, usi ke `null` handle karta hai (Trap 7).
- `Map.Entry.comparingByKey()` / `comparingByValue()` (aur comparator wale overloads): entries sort karne ke liye, jaise frequency map se top-K.

```java
import java.util.*;
import java.util.stream.*;

public class Combinators {
    record Emp(String name, String dept, int salary, Integer bonus) {}

    static List<String> names(List<Emp> list) {
        return list.stream().map(Emp::name).toList();
    }

    public static void main(String[] args) {
        List<Emp> team = new ArrayList<>(List.of(
                new Emp("Ravi", "eng", 120, 10),
                new Emp("Asha", "ops", 90, null),
                new Emp("Kiran", "eng", 150, null),
                new Emp("Meera", "eng", 120, 5),
                new Emp("Dev", "ops", 90, 20)));

        // dept A-Z, then salary high to low, then name A-Z
        team.sort(Comparator.comparing(Emp::dept)
                .thenComparing(Emp::salary, Comparator.reverseOrder())
                .thenComparing(Emp::name));
        System.out.println(names(team));                 // [Kiran, Meera, Ravi, Asha, Dev]

        // comparingInt: the key stays an int, no Integer boxing per comparison
        team.sort(Comparator.comparingInt(Emp::salary).thenComparing(Emp::name));
        System.out.println(names(team));                 // [Asha, Dev, Meera, Ravi, Kiran]

        // reversed() flips the WHOLE chain built so far
        team.sort(Comparator.comparingInt(Emp::salary).thenComparing(Emp::name).reversed());
        System.out.println(names(team));                 // [Kiran, Ravi, Meera, Dev, Asha]

        // a nullable key: nullsLast wraps the comparator used for the KEY
        team.sort(Comparator.comparing(Emp::bonus, Comparator.nullsLast(Comparator.reverseOrder())));
        System.out.println(names(team));                 // [Dev, Ravi, Meera, Kiran, Asha]

        // top 2 words by frequency: Map.Entry.comparingByValue
        Map<String, Long> freq = Stream.of("to", "be", "or", "not", "to", "be", "to")
                .collect(Collectors.groupingBy(w -> w, Collectors.counting()));
        List<String> top2 = freq.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed()
                        .thenComparing(Map.Entry.comparingByKey()))
                .limit(2)
                .map(Map.Entry::getKey)
                .toList();
        System.out.println(top2);                        // [to, be]
    }
}
```

Teesri sort dekho: `.reversed()` ne salary **aur** naam dono ulte kiye (Ravi, Meera se pehle). Sirf ek key ulti chahiye toh usi key pe `Comparator.reverseOrder()` do, jaise pehli sort mein salary pe. Chauthi sort mein Kiran aur Asha dono ka bonus `null` hai; unka aapas ka order pichhli sort wala hi raha, kyunki `List.sort` stable hai (neeche).

`Map.Entry.<String, Long>comparingByValue()` mein explicit type arguments kyun? Wahi type inference wala issue jo lambdas ke saath `reversed()` pe aata hai (Trap 5): chain ke beech mein compiler target type nahi dekh paata.

## `(a, b) -> a - b`: overflow ka runnable proof

[DSA Basics](#/topic/dsa-01) aur [Sorting](#/topic/dsa-11) mein rule dekha tha: subtraction comparator mat likho. Yahan proof hai, jo chal ke dikhata hai ki ye sirf "galat sign" nahi, **transitivity** bhi todta hai:

```java
import java.util.*;

public class Overflow {
    public static void main(String[] args) {
        Comparator<Integer> bySubtraction = (a, b) -> a - b;          // looks fine, is broken
        Comparator<Integer> safe = Integer::compare;                  // or Comparator.naturalOrder()

        int big = 2_000_000_000, small = -2_000_000_000;
        System.out.println(big - small);                             // -294967296 : overflow!
        System.out.println(bySubtraction.compare(big, small));       // -294967296 : "big < small"
        System.out.println(safe.compare(big, small));                // 1

        // transitivity is broken: small < 0, 0 < big, but small > big
        System.out.println(bySubtraction.compare(small, 0) < 0);     // true
        System.out.println(bySubtraction.compare(0, big) < 0);       // true
        System.out.println(bySubtraction.compare(small, big) > 0);   // true

        List<Integer> balances = new ArrayList<>(List.of(small, big, 0, 7));
        balances.sort(bySubtraction);
        System.out.println(balances);                                // [0, 7, 2000000000, -2000000000]
        balances.sort(safe);
        System.out.println(balances);                                // [-2000000000, 0, 7, 2000000000]
    }
}
```

`2,000,000,000 − (−2,000,000,000)` = 4 × 10⁹, jo `int` ki range (~2.147 × 10⁹) se bahar hai; wrap hoke `-294967296` ban gaya. Comparator ka koi ek consistent order bacha hi nahi, toh sort ka output input ke order pe depend karta hai. Ye bug sirf extreme values pe dikhta hai: unit tests mein 1, 2, 3 pass, production mein `Integer.MIN_VALUE` sentinel ya bade balance aaye aur order bigad gaya. Yahi bug `long` timestamps ko `(int)` cast karne mein aur `double` difference ko `(int)` karne mein chhupta hai (Trap 4). Fix hamesha ek: `Integer.compare`, `Long.compare`, `Double.compare`, ya `comparingInt`/`comparingLong`/`comparingDouble`.

## "Comparison method violates its general contract!"

`List.sort`, `Collections.sort` aur `Arrays.sort(Object[])` andar **TimSort** chalate hain ([DSA Sorting](#/topic/dsa-11)). TimSort runs merge karte waqt galloping jaise optimisations karta hai jo contract pe bharosa karte hain. Comparator contract tode toh `mergeLo`/`mergeHi` mein ek run "time se pehle khatam" ho jaata hai, aur TimSort `IllegalArgumentException("Comparison method violates its general contract!")` phenkta hai. Teen baatein jo verify karke yaad rakhni chahiye:

- **32 se chhote input pe kabhi nahi.** `TimSort.MIN_MERGE = 32`; usse chhote array pe sirf binary insertion sort chalta hai, merge hota hi nahi. Broken comparator chhote input pe chupchaap **galat order** deta hai.
- **Javadoc ise "optional" kehta hai**: `@throws IllegalArgumentException (optional) if the comparator is found to violate the Comparator contract`. Detection ek side-effect hai, guarantee nahi. Ek experiment: never-zero comparator (`(x, y) -> x < y ? -1 : 1`, values 0–4) ko 200 random inputs pe chalaya, toh JDK 25 ne n = 31 pe ek baar bhi nahi phenka, n = 32 pe 200 mein se 4 baar, n = 100 pe 176 baar, aur n = 200 ya usse bade input pe har baar. Matlab test data chhota tha toh pass, production ka data bada tha toh crash.
- Purana `-Djava.util.Arrays.useLegacyMergeSort=true` flag JDK 25 mein abhi bhi hai aur exception "gayab" kar deta hai, par comparator phir bhi toota hua hai. Neeche wale NaN data pe flag ke saath chalaya toh exception nahi aaya, par non-NaN values bhi sorted nahi nikli (84 jagah order ulta). Fix comparator hai, flag nahi.

Realistic broken comparator: `double` scores ko `<` aur `>` se compare karna. `NaN` ke saath dono false hain, toh `NaN` har number ke "barabar" ho gaya: `1.0 == NaN`, `NaN == 3.0`, par `1.0 < 3.0`. Rule 3 gaya.

```java
import java.util.*;

public class ContractViolation {
    // Looks reasonable, but NaN is "equal" to everything: 1.0 == NaN, NaN == 3.0, yet 1.0 < 3.0
    static final Comparator<Double> NAIVE = (a, b) -> a < b ? -1 : (a > b ? 1 : 0);

    public static void main(String[] args) {
        List<Double> small = new ArrayList<>(List.of(3.0, Double.NaN, 1.0));
        small.sort(NAIVE);
        System.out.println(small);                       // [3.0, NaN, 1.0] : silently NOT sorted

        Random rnd = new Random(42);                     // fixed seed: same data on every run
        List<Double> scores = new ArrayList<>();
        for (int i = 0; i < 1000; i++) scores.add(rnd.nextInt(10) == 0 ? Double.NaN : rnd.nextDouble());

        try {
            new ArrayList<>(scores).sort(NAIVE);
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage() + " (from TimSort." + e.getStackTrace()[0].getMethodName() + ")");
        }

        List<Double> fixed = new ArrayList<>(scores);
        fixed.sort(Double::compare);                     // total order: -0.0 < 0.0, NaN is the largest
        boolean sorted = true;
        for (int i = 1; i < fixed.size(); i++) sorted &= Double.compare(fixed.get(i - 1), fixed.get(i)) <= 0;
        System.out.println(sorted + ", last = " + fixed.getLast());   // true, last = NaN
    }
}
```

Output: `[3.0, NaN, 1.0]`, phir `Comparison method violates its general contract! (from TimSort.mergeLo)`, phir `true, last = NaN`. Teen elements pe koi exception nahi, bas galat answer (TimSort ne poore array ko ek "ascending run" maan liya). Hazaar pe crash. Common culprits ki list (kabhi 0 na lautana, random comparator, sort ke beech badalne wali key) [DSA Sorting](#/topic/dsa-11) mein hai.

::: tip
Stack trace mein `TimSort.mergeLo`/`mergeHi` ke saath ye message dikhe toh data mein bug mat dhoondho, comparator dekho: `<`/`>` wale `double` compare, subtraction, `(int)` cast, kabhi 0 na lautana, ya aisi key jo sort ke dauraan badal rahi hai. Comparator ko `Comparator.comparing...` combinators se dobara likhna aksar sabse tez fix hai.
:::

## Sorting stability

**Stable** sort = jinka compare 0 hai, unka aapas ka order sort ke baad bhi wahi. Java mein kya guaranteed hai:

- `List.sort`, `Collections.sort`, `Arrays.sort(T[])`, `Arrays.sort(T[], cmp)`: Javadoc ke shabdon mein *"guaranteed to be stable"*.
- `Stream.sorted()`: **ordered** stream pe stable; unordered pe koi guarantee nahi.
- `Arrays.sort(int[])`: dual-pivot quicksort, par primitives pe stability ka matlab hi nahi.
- `PriorityQueue`: sort nahi, heap hai; equal priority ka order guaranteed **nahi**. FIFO chahiye toh ek badhta hua sequence number tie-breaker banao.
- `TreeSet`/`TreeMap`: equal (compare 0) elements rakhte hi nahi.

Multi-key sorting ka "pehle naam se, phir dept se stable sort" wala trick aur kab ye matter karta hai, [DSA Sorting](#/topic/dsa-11) mein. Java code mein seedha ek chain likho: `comparing(Emp::dept).thenComparing(Emp::name)`.

## Records + comparators

Records `equals`/`hashCode`/`toString` khud bana dete hain, `compareTo` nahi. Record Comparable banana ho toh upar `Version` wala pattern use karo: ek `private static final Comparator` constant combinators se, aur `compareTo` usko delegate kare. Har `compareTo` call pe nayi chain nahi banti, aur code padhne mein order ki spec jaisa lagta hai.

Record ke saath consistency ka ek pyaara fayda hai. [Chapter 3](#/topic/java-03) mein dekha tha ki record ka generated `equals` primitive components ko wrapper ke `compare` se check karta hai (`Double.compare` semantics). `comparingDouble` bhi andar `Double.compare` hai. Toh agar comparator **saare components** cover kare (aur reference components ka order unke `equals` se consistent ho, jaise `String`), toh record ka natural order apne aap `equals` se consistent hai, `0.0`/`-0.0` aur `NaN` jaise edge cases samet:

```java
import java.util.*;

public class RecordOrder {
    record Reading(String sensor, double value) implements Comparable<Reading> {
        static final Comparator<Reading> ORDER =
                Comparator.comparing(Reading::sensor).thenComparingDouble(Reading::value);

        @Override
        public int compareTo(Reading other) {
            return ORDER.compare(this, other);
        }
    }

    public static void main(String[] args) {
        Reading pos = new Reading("t1", 0.0), neg = new Reading("t1", -0.0);
        Reading nan1 = new Reading("t1", Double.NaN), nan2 = new Reading("t1", Double.NaN);

        // record equals() uses Double.compare semantics for double components, and so does comparingDouble
        System.out.println(pos.equals(neg) + " " + pos.compareTo(neg));      // false 1
        System.out.println(nan1.equals(nan2) + " " + nan1.compareTo(nan2));  // true 0

        List<Reading> all = List.of(pos, neg, nan1, nan2);
        System.out.println(new HashSet<>(all).size() + " " + new TreeSet<>(all).size());   // 3 3 : they agree

        Comparator<Reading> naive = (a, b) -> a.value() < b.value() ? -1 : (a.value() > b.value() ? 1 : 0);
        Set<Reading> broken = new TreeSet<>(naive);
        broken.addAll(all);
        System.out.println(broken.size());                                   // 1 : 0.0, -0.0 and NaN all "equal"
    }
}
```

`HashSet` aur `TreeSet` dono 3 bolte hain: dono ek hi equality maan rahe hain. Naive comparator wala `TreeSet` 1 bolta hai, kyunki uski nazar mein `0.0`, `-0.0` aur `NaN` sab ek hi cheez hain. Record ke comparator mein koi component chhoda (jaise sirf `value`), toh consistency gayi; sorted collection mein daalna hai toh baaki components tie-breaker banao.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `forEach` lambda bhi fail-fast hai

```java
import java.util.*;

public class ITrap1 {
    public static void main(String[] args) {
        List<Integer> jobs = new ArrayList<>(List.of(1, 2, 3));
        try {
            jobs.forEach(j -> {
                System.out.print(j + " ");
                if (j == 1) jobs.add(99);
            });
        } catch (ConcurrentModificationException e) {
            System.out.println("CME");
        }
        System.out.println(jobs);
    }
}
```

**Answer: `1 CME`, phir `[1, 2, 3, 99]`.** Koi explicit iterator nahi hai, phir bhi CME. `ArrayList.forEach` andar `modCount == expectedModCount && i < size` wala loop chalata hai: `add` ke baad loop turant ruka (2 aur 3 print nahi hue), aur end mein mismatch dekh ke CME. Internal iteration bhi fail-fast hai. `add` ho chuka hai, toh list mein `99` hai.

### Trap 2: kaunsa remove exception dega?

```java
import java.util.*;

public class ITrap2 {
    public static void main(String[] args) {
        List<String> queue = new ArrayList<>(List.of("t1", "t2", "t3"));
        for (String t : queue) {
            if (t.equals("t2")) queue.remove(t);
        }
        System.out.println(queue);

        List<String> other = new ArrayList<>(List.of("t1", "t2", "t3"));
        try {
            for (String t : other) {
                if (t.equals("t3")) other.remove(t);
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("CME " + other);
        }
    }
}
```

**Answer: `[t1, t3]`, phir `CME [t1, t2]`.** `t2` second-last hai: remove ke baad `cursor = 2`, `size = 2`, `hasNext()` false, loop chupchaap khatam aur `t3` kabhi check nahi hua. `t3` last hai: `cursor = 3`, `size = 2`, `hasNext()` true, `next()` mein `modCount` mismatch, CME. Moral: CME best effort hai, aur "last element safe hai" bhi myth hai.

### Trap 3: TreeMap mein status kis order ka hai?

```java
import java.util.*;

public class ITrap3 {
    record Order(String id, int amount) {}

    public static void main(String[] args) {
        Map<Order, String> status = new TreeMap<>(Comparator.comparingInt(Order::amount));
        status.put(new Order("A1", 500), "NEW");
        System.out.println(status.put(new Order("B7", 500), "PAID"));
        System.out.println(status);
        System.out.println(status.containsKey(new Order("Z9", 500)));
    }
}
```

**Answer: `NEW`, `{Order[id=A1, amount=500]=PAID}`, `true`.** Comparator ke hisaab se dono orders "same key" hain (amount 500). `TreeMap.put` ne purani key `A1` rakhi aur sirf value `PAID` kar di: ab A1 "paid" dikh raha hai jabki pay B7 ne kiya, aur B7 map mein hai hi nahi. `Z9` kabhi daala nahi, phir bhi `containsKey` true. Isi comparator wale `TreeSet<Order>` mein `add(B7)` `false` lautata hai aur B7 chupchaap drop ho jaata hai. Fix: `comparingInt(Order::amount).thenComparing(Order::id)`.

### Trap 4: `long` timestamps ka `(int)` cast

```java
import java.util.*;

public class ITrap4 {
    record Event(String name, long createdAt) {}

    public static void main(String[] args) {
        long day = 24L * 60 * 60 * 1000;
        List<Event> events = new ArrayList<>(List.of(
                new Event("signup", 0), new Event("renewal", 30 * day), new Event("login", 1 * day)));
        events.sort((a, b) -> (int) (a.createdAt() - b.createdAt()));
        System.out.println(events.stream().map(Event::name).toList());
    }
}
```

**Answer: `[renewal, signup, login]`.** 30 din = 2,592,000,000 ms, jo `int` mein nahi aata. `(int) (0 - 2,592,000,000)` wrap hoke **positive** `1,702,967,296` ban gaya, toh "signup renewal se bada hai". ~24.8 din se zyada ka farak (`Integer.MAX_VALUE` ms) har baar ye bug dega, isliye dev mein (sab events ek din ke) sab theek dikhta hai. Fix: `Comparator.comparingLong(Event::createdAt)` → `[signup, login, renewal]`. Yahi bug `(int) (a.price() - b.price())` mein bhi hai: `0.5` ka farak `0` ban jaata hai aur `TreeSet` element drop kar deta hai.

### Trap 5: `reversed()` aur lambda

```java nocheck
import java.util.*;

public class ReversedLambda {
    record Emp(String name, int salary) {}

    public static void main(String[] args) {
        List<Emp> team = new ArrayList<>();
        team.sort(Comparator.comparing(e -> e.salary()));               // OK: target type gives T = Emp
        team.sort(Comparator.comparing(e -> e.salary()).reversed());    // compile error
    }
}
```

**Answer: pehli line compile hoti hai, doosri nahi.** javac (JDK 25) bolta hai:

```text
error: cannot find symbol
        team.sort(Comparator.comparing(e -> e.salary()).reversed());
                                             ^
  symbol:   method salary()
  location: variable e of type Object
```

Pehli line mein `Comparator.comparing(...)` ka result seedha `sort` ko jaata hai, toh compiler target type (`Comparator<? super Emp>`) se `T = Emp` nikaal leta hai. Doosri line mein `comparing(...)` ke baad `.reversed()` call hai; method chain ke receiver ko target type nahi milta, toh `T` `Object` ban gaya aur `Object` pe `salary()` nahi hai. Fix: method reference (`comparing(Emp::salary).reversed()`), explicit lambda type (`comparing((Emp e) -> e.salary())`), ya type witness (`Comparator.<Emp, Integer>comparing(e -> e.salary())`). Teeno JDK 25 pe compile hote hain.

### Trap 6: CopyOnWriteArrayList mein loop ke andar add

```java
import java.util.*;
import java.util.concurrent.*;

public class ITrap6 {
    public static void main(String[] args) {
        List<String> cow = new CopyOnWriteArrayList<>(List.of("a", "b"));
        for (String s : cow) cow.add(s + "!");
        System.out.println(cow);

        List<String> plain = new ArrayList<>(List.of("a", "b"));
        try {
            for (String s : plain) plain.add(s + "!");
        } catch (ConcurrentModificationException e) {
            System.out.println("CME " + plain);
        }
    }
}
```

**Answer: `[a, b, a!, b!]`, phir `CME [a, b, a!]`.** COW ka loop snapshot `[a, b]` pe chala: na infinite loop, na CME, aur naye `a!`, `b!` loop ko dikhe hi nahi. `ArrayList` pe pehla `add` hua (`a!`), aur agle `next()` pe CME. Agar COW loop "naye elements bhi process karega" maan ke likha tha, toh wo bug hai.

### Trap 7: `nullsFirst` kis null ko sambhalta hai?

```java
import java.util.*;

public class ITrap7 {
    record User(String name) {}

    public static void main(String[] args) {
        List<User> users = new ArrayList<>(List.of(new User("ravi"), new User(null), new User("asha")));
        try {
            users.sort(Comparator.nullsFirst(Comparator.comparing(User::name)));
            System.out.println(users);
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
        users.sort(Comparator.comparing(User::name, Comparator.nullsFirst(Comparator.naturalOrder())));
        System.out.println(users);
    }
}
```

**Answer: `NPE`, phir `[User[name=null], User[name=asha], User[name=ravi]]`.** Bahar wala `nullsFirst` `User` objects ke `null` sambhalta hai, aur list mein koi `User` null nahi hai. Null `name` andar wale `comparing` tak pahuncha aur `String.compareTo` pe NPE. Null **key** ke liye `nullsFirst` ko `comparing` ka doosra argument (key comparator) banao.

### Trap 8: loop ke andar `set`, `sort`, `replaceAll`

```java
import java.util.*;
import java.util.function.*;

public class ITrap8 {
    static void attempt(String label, Consumer<List<Integer>> action) {
        List<Integer> list = new ArrayList<>(List.of(1, 2, 3));
        try {
            for (Integer x : list) action.accept(list);
            System.out.println(label + ": ok " + list);
        } catch (ConcurrentModificationException e) {
            System.out.println(label + ": CME");
        }
    }

    public static void main(String[] args) {
        attempt("set", l -> l.set(0, 10));
        attempt("sort", l -> l.sort(null));
        attempt("replaceAll", l -> l.replaceAll(x -> x));
    }
}
```

**Answer: `set: ok [10, 2, 3]`, `sort: CME`, `replaceAll: CME`.** Teeno mein size nahi badla, aur `sort` ne already sorted list ko chhua tak nahi, `replaceAll` ne har value wahi rakhi. Phir bhi JDK 25 ka `ArrayList.sort` aur `ArrayList.replaceAll` `modCount++` karte hain, toh iterator CME deta hai. Sirf `set` structural nahi hai. Interview mein "structural = size change" bolna theek hai, par ye exception yaad rakho.

::: card
@q Fail-fast iterator kya hai aur andar se kaise kaam karta hai?
@a `ArrayList`, `HashMap` jaise collections ek `modCount` counter rakhte hain jo har structural change (add/remove/clear) pe badhta hai. Iterator banate waqt uski copy `expectedModCount` mein jaati hai, aur har `next()` pe dono compare hote hain; mismatch hua toh `ConcurrentModificationException`. Iterator ka apna `remove()` legal hai kyunki wo `expectedModCount` ko re-sync karta hai. Ye best effort hai, sirf bugs pakadne ke liye.
:::

::: card
@q "Fail-safe" iterator kya hota hai?
@a Ye JDK ka official term nahi; JDK do cheezein bolta hai. Snapshot iterator (`CopyOnWriteArrayList`): banne ke pal ka array pakadta hai, CME kabhi nahi, baad ke changes kabhi nahi dikhte, `remove`/`set`/`add` pe UOE. Weakly consistent iterator (`ConcurrentHashMap`, skip list, concurrent queues): live structure pe chalta hai, CME kabhi nahi, construction ke waqt wale elements exactly ek baar, naye changes shayad dikhein. Trade-off: staleness ya fuzzy view.
:::

::: card
@q ConcurrentModificationException single thread mein kaise aata hai?
@a CME ka thread se lena-dena nahi, iterator ke peeche se structural change se hai. For-each loop ke andar `list.remove(x)` ya `list.add(x)` kiya toh `modCount` badh gaya, aur agle `next()` pe iterator ka `expectedModCount` match nahi hua. `list.forEach(lambda)` ke andar add/remove bhi CME deta hai. Fix: `removeIf`, `Iterator.remove()`, ya copy pe iterate.
:::

::: card
@q For-each mein second-last element remove karne pe CME kyun nahi aata?
@a `ArrayList` ka `hasNext()` sirf `cursor != size` check karta hai; `modCount` check `next()` mein hai. Second-last (index n-2) padhne ke baad `cursor = n-1`, remove ke baad `size = n-1`, toh `hasNext()` false aur loop khatam: aakhri element process hi nahi hota, exception bhi nahi. Last element hatane pe `cursor = n`, `size = n-1`, `hasNext()` true, `next()` CME deta hai.
:::

::: card
@q Structural modification kya hai? Loop ke andar kya safe hai?
@a Jo collection ka size badle: `add`, `remove`, `clear`, `addAll`, HashMap mein nayi key. `list.set(i, x)`, existing key pe `map.put`, aur `entry.setValue` structural nahi, toh CME nahi dete. JDK 25 ka exception: `ArrayList.sort` aur `ArrayList.replaceAll` size na badalne pe bhi `modCount++` karte hain, toh loop ke andar CME.
:::

::: card
@q Collection pe iterate karte hue elements safely kaise hatate ho?
@a Simple condition ho toh `removeIf(predicate)`: `ArrayList` pe ek O(n) operation. Complex logic ho toh explicit `Iterator` aur `it.remove()`. Maps pe `entrySet().removeIf(...)` ya entry iterator ka `remove`. Insert ya replace ke liye `ListIterator.add`/`set`. Index loop mein remove O(n²) hai aur `i--` bhoolne pe element skip hota hai.
:::

::: card
@q Iterator, ListIterator aur Enumeration mein kya farak hai?
@a `Enumeration` legacy hai (`Vector.elements()`, `Hashtable.keys()`): sirf `hasMoreElements`/`nextElement`, koi remove nahi, aur `Vector` ka Enumeration fail-fast nahi hai. `Iterator`: `hasNext`, `next`, optional `remove`, `forEachRemaining`. `ListIterator` sirf Lists pe: dono directions (`previous`), index (`nextIndex`), aur `set`/`add` bhi. `add` cursor ke pehle insert karta hai.
:::

::: card
@q CopyOnWriteArrayList ka iterator kaisa behave karta hai?
@a Snapshot iterator: banne ke pal ka internal array reference pakadta hai, jo kabhi nahi badalta kyunki har write nayi copy banata hai. Isliye CME kabhi nahi, aur iterator ko baad ke adds/removes nahi dikhte. Iterator pe `remove`, `set`, `add` `UnsupportedOperationException` dete hain; hatana ho toh list ka `remove` ya `removeIf`. Read-mostly chhoti lists ke liye, write-heavy ke liye nahi.
:::

::: card
@q ConcurrentHashMap ka iterator weakly consistent hai, matlab kya?
@a Doosre threads ke modifications ke saath chal sakta hai, kabhi CME nahi deta, construction ke waqt jo entries thi unhe ek hi baar deta hai, aur baad ke puts/removes dikha bhi sakta hai aur nahi bhi. Koi copy nahi banti, isliye sasta hai. Matlab "is pal ka exact snapshot" nahi milega; size ya aggregate exact chahiye toh alag synchronization socho.
:::

::: card
@q Fail-fast check ko concurrency control ki tarah kyun use nahi kar sakte?
@a `modCount` plain `int` hai, na volatile na lock, toh doosre thread ka change iterator thread ko dikhe, iski JMM guarantee nahi. Javadoc khud kehta hai ki fail-fast best effort hai aur sirf bug detection ke liye. Threads ke beech share karna hai toh `ConcurrentHashMap`, `CopyOnWriteArrayList` ya external lock. `Vector` jaise synchronized collection ke iterators bhi fail-fast hain.
:::

::: card
@q Comparable aur Comparator mein kya farak hai?
@a `Comparable` (`java.lang`) class ke andar `compareTo(T)`: ek natural order, class badalni padti hai (String, Integer, LocalDate). `Comparator` (`java.util`) bahar `compare(T, T)`: jitne chahe orders, un classes ke liye bhi jinka source nahi hai; Strategy pattern hai. `Collections.sort(list)`/`new TreeSet<>()` natural order lete hain, `list.sort(cmp)`/`new TreeSet<>(cmp)` comparator.
:::

::: card
@q compareTo ka contract kya hai?
@a Teen rules: sign antisymmetry (`sgn(x.compareTo(y)) == -sgn(y.compareTo(x))`), transitivity (x > y, y > z → x > z), aur `x.compareTo(y) == 0` hai toh har z ke saath x aur y ka result same sign. Sirf sign matter karta hai, exact value nahi. `compareTo(null)` NPE de. Aur strongly recommended: `compareTo == 0` tabhi jab `equals` true (consistent with equals).
:::

::: card
@q compareTo/Comparator ko equals ke saath consistent kyun rakhna chahiye?
@a TreeSet/TreeMap `equals` kabhi call nahi karte; `compare == 0` unke liye same key hai. Inconsistent comparator pe TreeSet doosra element drop karta hai, `TreeMap.put` purani key rakh ke sirf value badal deta hai, aur `contains` un objects pe true deta hai jo andar hain hi nahi. Same data HashSet aur TreeSet mein alag size deta hai. Fix: comparator ko unique tie-breaker (id) pe khatam karo.
:::

::: card
@q Comparator mein `(a, b) -> a - b` kyun galat hai?
@a Int overflow. `2_000_000_000 - (-2_000_000_000)` int mein wrap hoke negative ban jaata hai, toh bada number "chhota" dikhta hai. Isse transitivity bhi tootti hai, sort ka output garbage aur bade inputs pe TimSort ka "violates its general contract" exception. Sirf extreme values pe dikhta hai, isliye tests pass. Fix: `Integer.compare`, `Long.compare`, ya `Comparator.comparingInt`.
:::

::: card
@q "Comparison method violates its general contract!" kab aata hai?
@a TimSort (`List.sort`, `Collections.sort`, `Arrays.sort(Object[])`) merge karte waqt comparator ke contract pe bharosa karta hai; contradiction pakde toh `IllegalArgumentException`. Common causes: kabhi 0 na lautana, overflow wala subtraction, NaN-unaware double compare, sort ke beech badalti key. 32 se chhote input pe merge hota hi nahi, toh exception nahi, bas galat order; Javadoc bhi detection ko optional kehta hai. Fix comparator hai, legacy merge sort flag nahi.
:::

::: card
@q `comparing` aur `comparingInt` mein kya farak hai?
@a `comparing(Emp::salary)` key ko `Integer` (boxed) bana ke `compareTo` karta hai, toh har comparison pe boxing ho sakti hai. `comparingInt(Emp::salary)` `ToIntFunction` leta hai aur seedha `Integer.compare(int, int)` chalata hai: no boxing, aur bade sorts ya `PriorityQueue` mein measurable farak. Same `thenComparingInt`/`Long`/`Double` ke liye.
:::

::: card
@q `Comparator.comparing(e -> e.salary()).reversed()` compile kyun nahi hota?
@a Lambda ka type target type se aata hai. `comparing(...)` seedha `sort` mein jaaye toh target `Comparator<Emp>` milta hai. Par `.reversed()` chain mein receiver ko target type nahi milta, toh `T` `Object` infer hota hai aur `e.salary()` "cannot find symbol" deta hai. Fix: method reference `Emp::salary`, explicit `(Emp e) ->`, ya `Comparator.<Emp, Integer>comparing(...)`. Aur yaad rakho, `reversed()` poori chain ulti karta hai.
:::

::: card
@q Java ke kaunse sorts stable hain?
@a `List.sort`, `Collections.sort`, `Arrays.sort(T[])` aur `Arrays.sort(T[], cmp)` (TimSort) guaranteed stable hain. `Stream.sorted()` ordered stream pe stable. Primitive `Arrays.sort(int[])` dual-pivot quicksort hai, par wahan stability irrelevant. `PriorityQueue` equal priorities ka order guarantee nahi karta; FIFO chahiye toh sequence number tie-breaker. TreeSet/TreeMap equal elements rakhte hi nahi.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QSecondLast {
    public static void main(String[] args) {
        List<Integer> l = new ArrayList<>(List.of(1, 2, 3, 4));
        for (Integer x : l) {
            if (x == 3) l.remove(x);
        }
        System.out.println(l);
    }
}
```
@options
- [1, 2, 4]
- ConcurrentModificationException
- [1, 2]
- [1, 2, 3, 4]
@answer 1
@explain `3` second-last hai. Remove ke baad `cursor = 3` aur `size = 3`, toh `hasNext()` false aur loop bina exception ke khatam. `4` kabhi check nahi hua. `x` `Integer` hai, toh `remove(Object)` chala, value 3 hati.
:::

::: quiz
@q `ArrayList` pe for-each loop ke andar inme se kaunsa call CME NAHI deta?
@options
- `list.add(x)`
- `list.set(0, x)`
- `list.sort(null)`
- `list.removeIf(p)` jo kuch hataye
@answer 2
@explain `set` structural modification nahi hai, `modCount` nahi badalta. `add` aur element hatane wala `removeIf` size badalte hain. JDK 25 ka `ArrayList.sort` size na badalne pe bhi `modCount++` karta hai, toh wo bhi CME deta hai.
:::

::: quiz
@q `CopyOnWriteArrayList` ke iterator pe `it.remove()` call karne pe kya hota hai?
@options
- Element list se hat jaata hai
- `ConcurrentModificationException`
- `UnsupportedOperationException`
- `IllegalStateException`
@answer 3
@explain COW ka iterator ek immutable snapshot array pe chalta hai, toh uske `remove`, `set` aur `add` `UnsupportedOperationException` dete hain. Hatana ho toh list ka apna `remove` ya `removeIf` use karo, jo nayi copy banata hai.
:::

::: quiz
@q Ek thread `ConcurrentHashMap` ke `keySet()` pe iterate kar raha hai, aur doosra thread usi waqt nayi keys `put` kar raha hai. Kya sach hai?
@options
- Iterator `ConcurrentModificationException` phenkega
- Iterator naye keys hamesha dikhayega
- Iterator naye keys kabhi nahi dikhayega, kyunki wo snapshot hai
- CME nahi aayega; naye keys dikh bhi sakte hain aur nahi bhi
@answer 4
@explain CHM ka iterator weakly consistent hai: kabhi CME nahi, construction ke waqt wali keys exactly ek baar, aur baad ke changes ki koi guarantee nahi. Snapshot behaviour `CopyOnWriteArrayList` ka hai, CHM ka nahi.
:::

::: quiz
@q `Comparator<Integer> c = (a, b) -> a - b;` mein asli problem kya hai?
@options
- Ye boxing karta hai, bas slow hai
- Bade positive aur negative values pe int overflow se galat sign aata hai, aur transitivity tootti hai
- Ye `null` handle nahi karta, iske alawa sab theek hai
- Ye descending order deta hai
@answer 2
@explain `2_000_000_000 - (-2_000_000_000)` int range se bahar hai aur wrap hoke negative ban jaata hai. Order ulta, transitivity gayi, aur bade sorts pe TimSort contract exception bhi de sakta hai. `Integer.compare(a, b)` ya `Comparator.naturalOrder()` lo.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QTreeMap {
    record Item(String sku, int price) {}

    public static void main(String[] args) {
        Map<Item, Integer> qty = new TreeMap<>(Comparator.comparingInt(Item::price));
        qty.put(new Item("pen", 10), 1);
        qty.put(new Item("ink", 10), 5);
        System.out.println(qty.size() + " " + qty.keySet().iterator().next().sku());
    }
}
```
@options
- 2 pen
- 1 ink
- 1 pen
- 2 ink
@answer 3
@explain Comparator sirf price dekhta hai, toh dono items "same key" hain. `TreeMap.put` naya entry nahi banata: purani key (`pen`) rakhta hai aur value 5 kar deta hai. Size 1, key `pen`. Fix: `.thenComparing(Item::sku)`.
:::

::: quiz
@q 20 elements ki list ko ek aise comparator se sort kiya jo contract todta hai. Kya hoga?
@options
- Hamesha `IllegalArgumentException: Comparison method violates its general contract!`
- Exception nahi aayega; result galat order mein ho sakta hai
- Compile error
- `ConcurrentModificationException`
@answer 2
@explain `TimSort.MIN_MERGE` 32 hai: usse chhote input pe sirf binary insertion sort chalta hai, merge nahi hota, aur contract check merge mein hai. Toh exception nahi, bas order galat ho sakta hai. Bade inputs pe bhi detection guaranteed nahi; Javadoc ise "optional" kehta hai.
:::

::: quiz
@q `record Emp(String name, int salary)` ke liye kaunsi line compile NAHI hogi?
@options
- `list.sort(Comparator.comparing(Emp::salary).reversed());`
- `list.sort(Comparator.comparing(e -> e.salary()));`
- `list.sort(Comparator.comparing(e -> e.salary()).reversed());`
- `list.sort(Comparator.comparing((Emp e) -> e.salary()).reversed());`
@answer 3
@explain Chain mein `.reversed()` lagne pe `comparing` ke lambda ko target type nahi milta, toh `e` `Object` infer hota hai aur `e.salary()` "cannot find symbol" deta hai. Method reference ya explicit `(Emp e)` type isse theek karte hain. Bina chain ke (option 2) target type `sort` se mil jaata hai.
:::

::: quiz
@q `ListIterator` se `[a, b, c]` pe chalte hue `b` milne pe `li.add("x")` kiya. Loop ka agla `next()` kya lautayega, aur list kya banegi?
@options
- `x`, list `[a, b, x, c]`
- `c`, list `[a, b, x, c]`
- `c`, list `[a, x, b, c]`
- `ConcurrentModificationException`
@answer 2
@explain `ListIterator.add` element ko cursor ke pehle (yaani `b` ke baad) daalta hai, aur cursor uske aage chala jaata hai, toh agla `next()` `c` deta hai. Iterator khud `expectedModCount` sync karta hai, isliye CME nahi. Naya element `previous()` se milega.
:::
