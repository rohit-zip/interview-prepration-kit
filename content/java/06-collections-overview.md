# Collections framework overview

Tum roz collections use karte ho: repository se `List<Order>`, cache ke liye `Map<String, User>`, duplicates hatane ke liye `Set`. Choice aadat se hoti hai: list chahiye toh `ArrayList`, map chahiye toh `HashMap`. Par SDE-2 interview mein sawaal aage jaata hai: "ArrayList aur LinkedList mein kab kya?", "PriorityQueue print karne pe sorted kyun nahi aata?", "`Arrays.asList` pe `add` kyun fail hua?", "for-each mein remove pe exception kyun aaya, aur kabhi kabhi kyun nahi?". Is chapter mein poora naksha hai: hierarchy, har implementation andar kya hai aur uski complexity, immutable aur view collections, iteration ke rules, aur thread safety. Level "kaunsa aur kyun" ka hai. HashMap ki andar ki kahani [chapter 7](#/topic/java-07) mein hai, aur LinkedHashMap, TreeMap, ConcurrentHashMap ke internals [chapter 8](#/topic/java-08) mein.

## Bada naksha: interfaces ki hierarchy

Framework do alag pedon (trees) mein bata hai. Pehla `Iterable` (jo bhi for-each mein chal sake) → `Collection` ("elements ka group"), aur uske teen bade hisse: `List` (order + index, duplicates allowed), `Set` (unique elements) aur `Queue` (processing order: FIFO ya priority). `Deque` dono ends wali `Queue` hai. Doosra ped `Map` ka hai: key se value.

```mermaid
flowchart TD
    I[Iterable] --> C[Collection]
    C --> SC[SequencedCollection]
    C --> S[Set]
    C --> Q[Queue]
    SC --> L[List]
    SC --> D[Deque]
    Q --> D
    SC --> SS[SequencedSet]
    S --> SS
    SS --> SoS[SortedSet] --> NS[NavigableSet]
    M[Map] --> SM[SequencedMap] --> SoM[SortedMap] --> NM[NavigableMap]
```

Arrow ka matlab hai "neeche wala interface upar wale ko extend karta hai". Har interface ki main implementations:

| Interface | Roz use hone wali | Legacy / special purpose |
|---|---|---|
| `List` | `ArrayList`, `LinkedList` | `Vector`, `Stack`, `CopyOnWriteArrayList` (concurrent) |
| `Set` | `HashSet`, `LinkedHashSet` (sequenced), `TreeSet` (navigable) | `EnumSet`, `CopyOnWriteArraySet` |
| `Queue` / `Deque` | `ArrayDeque`, `PriorityQueue` (sirf `Queue`) | `LinkedList` (ye `List` aur `Deque` dono hai), `BlockingQueue` family |
| `Map` | `HashMap`, `LinkedHashMap` (sequenced), `TreeMap` (navigable) | `EnumMap`, `IdentityHashMap`, `WeakHashMap`, `Hashtable`, `ConcurrentHashMap` |

**`Map` `Collection` kyun nahi hai?** `Collection` ka basic operation `add(E element)` hai: ek akela element. Map mein pair hota hai, aur uska contract alag hai (key unique, value nahi). Isliye Map alag hai, par wo teen **views** deta hai jo collections hain: `keySet()` (ek `Set`), `values()` (ek `Collection`) aur `entrySet()` (`Set<Map.Entry<K, V>>`). Ye copies nahi, live views hain: `map.keySet().remove(k)` map se poori entry hata deta hai.

Do design ideas aur, jo poore framework mein dikhte hain:

- **Interface pe program karo.** `List<Order> orders = new ArrayList<>()` likho, `ArrayList<Order> orders = ...` nahi; parameters aur return types mein bhi interface. Implementation badalni ho toh ek line badlegi. JDK ki implementations skeletal classes (`AbstractList`, `AbstractMap`) pe bani hain, wahi pattern jo [chapter 4](#/topic/java-04) mein dekha.
- **Optional operations.** `Collection` ke Javadoc mein `add`, `remove`, `clear` "optional operation" hain: implementation support na kare toh `UnsupportedOperationException` (UOE) phenk sakti hai. `List.of(...)`, `Arrays.asList(...)` aur `Collections.unmodifiableList(...)` yahi karte hain. Type `List` hai, phir bhi `add` runtime pe fail hota hai aur compiler kuch nahi bolta. Ye jaan-boojh ke liya gaya trade-off hai: har read-only variant ka alag interface hota toh hierarchy kai guna badi ho jaati.

### Java 21: Sequenced collections

Java 21 se pehle "pehla" aur "aakhri" element nikalne ka common tareeka nahi tha: List pe `list.get(list.size() - 1)`, `Deque` pe `getLast()`, `SortedSet` pe `last()`, aur `LinkedHashSet` pe poora iterate karo. Ulta iterate karne ka bhi har type pe alag jugaad tha.

JEP 431 (Java 21) ne teen interfaces jode jo hierarchy ke beech mein fit hote hain (diagram dekho):

- **`SequencedCollection`**: `getFirst()`, `getLast()`, `addFirst()`, `addLast()`, `removeFirst()`, `removeLast()` aur `reversed()`. `List` aur `Deque` ab isi ko extend karte hain.
- **`SequencedSet`**: wahi methods, par `reversed()` ek `SequencedSet` deta hai. `LinkedHashSet` ise implement karta hai, aur `SortedSet` (yaani `TreeSet`) ise extend karta hai.
- **`SequencedMap`**: `firstEntry()`, `lastEntry()`, `pollFirstEntry()`, `pollLastEntry()`, `putFirst()`, `putLast()`, `reversed()`, plus `sequencedKeySet()`, `sequencedValues()`, `sequencedEntrySet()`. Implement karte hain `LinkedHashMap` aur `SortedMap` (yaani `TreeMap`).

`HashSet` aur `HashMap` inme nahi hain, kyunki unka koi defined order hi nahi hai. Chhote rules: `reversed()` copy nahi, **view** hai, toh usme likha hua original mein jaata hai. Sorted collections pe `addFirst`/`addLast`/`putFirst` UOE dete hain, kyunki position comparator decide karta hai, tum nahi. Khaali collection pe `getFirst()` `NoSuchElementException` deta hai, `get(0)` wala `IndexOutOfBoundsException` nahi.

```java
import java.util.*;

public class SequencedDemo {
    public static void main(String[] args) {
        List<String> list = new ArrayList<>(List.of("a", "b", "c"));
        System.out.println(list.getFirst() + " " + list.getLast());   // a c
        System.out.println(list.reversed());                          // [c, b, a]

        List<String> rev = list.reversed();                           // a view, not a copy
        rev.addFirst("z");                                            // first of the view = last of the list
        System.out.println(list);                                     // [a, b, c, z]

        LinkedHashSet<String> seen = new LinkedHashSet<>(List.of("x", "y", "z"));
        seen.addFirst("z");                                           // already present: moved to the front
        System.out.println(seen + " last=" + seen.getLast());         // [z, x, y] last=y

        LinkedHashMap<String, Integer> lhm = new LinkedHashMap<>();
        lhm.put("one", 1);
        lhm.put("two", 2);
        lhm.putFirst("zero", 0);
        System.out.println(lhm + " " + lhm.lastEntry());              // {zero=0, one=1, two=2} two=2

        TreeSet<Integer> sorted = new TreeSet<>(List.of(30, 10, 20));
        System.out.println(sorted.getFirst() + " " + sorted.reversed());   // 10 [30, 20, 10]
        try {
            sorted.addFirst(5);                                       // a sorted set decides positions itself
        } catch (UnsupportedOperationException e) {
            System.out.println("UnsupportedOperationException");
        }
        try {
            new ArrayList<String>().getFirst();
        } catch (NoSuchElementException e) {
            System.out.println("NoSuchElementException");
        }
    }
}
```

`LinkedHashSet.addFirst` aur `LinkedHashMap.putFirst` existing element ko **move** karte hain, duplicate nahi banate.

## List: ArrayList, LinkedList aur legacy

### ArrayList andar se

`ArrayList` ek resizable array hai: andar `Object[] elementData` aur ek `size` field. Do alag numbers hain: **capacity** (array ki length) aur **size** (kitne elements sach mein hain).

- `new ArrayList<>()` turant 10 ka array nahi banata. Pehle ek shared khaali array rakhta hai, aur **pehle `add` pe** capacity 10 hoti hai.
- Array bhar jaaye toh naya array banta hai: `newCapacity = old + (old >> 1)`, yaani **~1.5 guna** (10 → 15 → 22 → 33 → 49 ...), aur `Arrays.copyOf` saare references naye array mein copy karta hai. JDK 25 mein ye logic `ArrayList.grow` aur `ArraysSupport.newLength` mein hai.
- Isliye end pe `add` **amortised O(1)** hai: kabhi kabhi O(n) copy hoti hai, par capacity constant factor se badhti hai, toh n adds ka total kaam O(n) rehta hai.
- `get(i)` aur `set(i, x)` O(1): seedha array index. Isiliye `ArrayList` `RandomAccess` marker implement karta hai ([chapter 4](#/topic/java-04)).
- Beech mein `add(i, x)` ya `remove(i)` **O(n)**: peeche ke saare elements `System.arraycopy` se ek jagah khiskaane padte hain. `contains`/`indexOf` linear search hain, O(n).
- Array **apne aap chhota nahi hota**: million elements ke baad `clear()` kiya toh bhi bada array pada rahega (`trimToSize()` hai). Size pehle se pata ho toh `new ArrayList<>(n)` se resizes bacha lo (par capacity size nahi hai, Trap 8).
- `ArrayList<Integer>` ka array references ka hai; har `Integer` heap pe alag object. Badi numeric list mein performance matter kare toh `int[]` lo (generics primitives kyun nahi lete: [chapter 10](#/topic/java-10)).

### LinkedList: kitaab mein achhi, production mein kam

`LinkedList` doubly linked list hai: har element ek alag `Node` object (`item`, `next`, `prev`), aur list `first`/`last` pointers rakhti hai. Ye `List` bhi hai aur `Deque` bhi.

Dono ends pe add/remove O(1), par `get(i)` O(n) (JDK paas wale end se chalta hai, phir bhi O(n)). "Beech mein insert O(1)" wala textbook claim sirf tab sach hai jab tum **pehle se us position pe ho** (jaise `ListIterator` ke saath); warna pehle O(n) chal ke wahan pahunchna padta hai. Practice mein ye lagbhag hamesha `ArrayList` ya `ArrayDeque` se haarti hai:

- **Memory**: har element ke liye ek alag object (object header + teen references). Typical 64-bit JVM pe ye ~24 bytes per node banta hai, jabki `ArrayList` ka ek slot sirf ek reference hai (compressed oops ke saath 4 bytes).
- **Cache locality**: array ke elements memory mein lagataar hain, toh CPU ek cache line mein kai elements le aata hai. Linked nodes heap mein bikhre hain, har `next` naya cache miss ho sakta hai. Isliye `ArrayList` ka O(n) `arraycopy` (tight memory copy) aksar `LinkedList` ke O(n) pointer-chasing se tez nikalta hai.
- **Queue ya stack** ke liye `ArrayDeque` dono ends pe O(1) deta hai, bina per-node objects ke.

`LinkedList` tab theek hai jab iterator ke saath chalte hue beech mein bahut inserts/removes hon, ya queue mein `null` elements chahiye (`ArrayDeque` null nahi leta). Ye cases kam hain. DSA wali linked list ([DSA Linked List](#/topic/dsa-09)) alag cheez hai: wahan nodes tum khud banate ho.

### Vector aur Stack: legacy

`Vector` Java 1.0 ka `ArrayList` hai: har public method `synchronized`, default growth 2×. Single thread mein har call pe lock bekaar kharcha hai, aur multi-threaded code mein bhi kaafi nahi (compound actions ko phir bhi external lock chahiye). `Stack extends Vector` aur kharab hai: `Stack` IS-A `Vector`, toh `stack.add(0, x)` ya `stack.get(5)` compile ho jaata hai aur LIFO abstraction toot jaata hai. `Stack` ka apna Javadoc `Deque<Integer> stack = new ArrayDeque<>();` recommend karta hai. Farak: `Stack` print/iterate karo toh bottom se top milta hai, `ArrayDeque` (as stack) top se bottom.

### `subList` ek view hai, aur `remove` ke do overloads

`list.subList(from, to)` (from inclusive, to exclusive) nayi list nahi, parent ka **view** hai: view pe `set`/`add`/`remove` parent mein dikhte hain. Useful idiom: `list.subList(2, 5).clear()` parent se range hata deta hai. Ulta khatarnak hai: parent ko **structurally** badla (add/remove) toh purana subList bekaar, aur uspe agla operation `ConcurrentModificationException` deta hai (Trap 6). Rakhna ho toh copy lo: `new ArrayList<>(list.subList(a, b))`.

`List<Integer>` pe `remove(1)` **index 1** hatata hai (`remove(int)`), value 1 nahi; value hatani ho toh `remove(Integer.valueOf(1))`. Overload resolution ka ye case [chapter 4 ke Trap 4](#/topic/java-04) mein detail mein hai.

```java
import java.util.*;

public class ListDemo {
    public static void main(String[] args) {
        List<Integer> nums = new ArrayList<>(List.of(10, 20, 30, 40, 50, 60));

        List<Integer> middle = nums.subList(1, 4);       // [20, 30, 40] : a view, from inclusive, to exclusive
        middle.set(0, 99);                               // writes through to nums
        System.out.println(nums);                        // [10, 99, 30, 40, 50, 60]

        nums.subList(1, 3).clear();                      // idiom: remove a range from the parent
        System.out.println(nums);                        // [10, 40, 50, 60]

        nums.remove(1);                                  // remove(int index): removes 40
        nums.remove(Integer.valueOf(60));                // remove(Object): removes the value 60
        System.out.println(nums);                        // [10, 50]

        Deque<String> stack = new ArrayDeque<>();
        Stack<String> legacy = new Stack<>();
        for (String s : List.of("a", "b", "c")) { stack.push(s); legacy.push(s); }
        System.out.println(stack + " " + legacy);        // [c, b, a] [a, b, c] : iteration order differs
        System.out.println(stack.pop() + " " + legacy.pop());   // c c
        legacy.add(0, "oops");                           // Stack IS-A Vector, so this compiles
        System.out.println(legacy);                      // [oops, a, b]
    }
}
```

## Set: uniqueness kaun decide karta hai?

Set ka contract simple hai: duplicate nahi. Par "duplicate" ka matlab implementation pe depend karta hai.

- **`HashSet`**: andar ek `HashMap` hai; element key ban jaata hai aur value ek dummy `PRESENT` object. `add`, `remove`, `contains` average O(1). Order ki koi guarantee nahi, aur elements badhne pe resize ke baad order badal bhi sakta hai. Ek `null` allowed.
- **`LinkedHashSet`**: andar `LinkedHashMap`. Insertion order yaad rakhta hai; same element dobara add karo toh uski position nahi badalti. Cost: har entry pe do extra pointers. "Duplicates hatao par order mat bigaado" ka default jawab hai `new LinkedHashSet<>(list)`.
- **`TreeSet`**: andar `TreeMap`, yaani red-black tree. Elements **sorted** (natural order ya diya gaya `Comparator`), operations O(log n). Asli taakat `NavigableSet` API hai: `first`, `last`, `floor(x)` (x se chhota ya barabar, sabse bada), `ceiling(x)` (x se bada ya barabar, sabse chhota), `lower`, `higher`, `headSet`, `tailSet`, `subSet` (range views), `pollFirst`, `descendingSet`. "Nearest value", "range mein kya hai" jaise DSA problems mein ye bahut kaam aata hai. Natural ordering ke saath `null` daalo toh NPE.
- **`EnumSet`**: sirf ek enum ke constants ke liye. Andar **bit vector**: 64 tak constants hon toh ek `long` (har bit ek constant), zyada hon toh `long[]`. `add`/`contains` ek bit operation hai, iteration declaration order mein. `EnumSet.of`, `noneOf`, `allOf`, `range`, `complementOf` se banta hai. Flags aur permissions ke liye `HashSet<Day>` ki jagah yahi lo.

**Equality kaun decide karta hai**, ye is section ka sabse important point hai. `HashSet`/`LinkedHashSet` `hashCode()` aur `equals()` use karte hain: dono sahi override nahi kiye toh "duplicates" andar aa jaayenge ([chapter 3](#/topic/java-03)). `TreeSet` `equals` ko **kabhi call nahi karta**; uske liye `compare(a, b) == 0` matlab same element. Comparator `equals` se consistent na ho toh `TreeSet` chupchaap elements drop kar deta hai (Trap 7, aur chapter 3 ka `BigDecimal` example).

```java
import java.util.*;

public class SetDemo {
    enum Day { MON, TUE, WED, THU, FRI, SAT, SUN }

    public static void main(String[] args) {
        List<String> words = List.of("pear", "apple", "fig", "apple", "kiwi");

        Set<String> hash = new HashSet<>(words);
        Set<String> linked = new LinkedHashSet<>(words);
        TreeSet<String> tree = new TreeSet<>(words);
        System.out.println(hash.size() + " " + hash.contains("fig"));   // 4 true (order unspecified)
        System.out.println(linked);                      // [pear, apple, fig, kiwi] : first insertion wins
        System.out.println(tree);                        // [apple, fig, kiwi, pear] : sorted

        System.out.println(tree.ceiling("b"));           // fig  : smallest >= "b"
        System.out.println(tree.floor("b"));             // apple: largest <= "b"
        System.out.println(tree.headSet("kiwi"));        // [apple, fig] : strictly less (a view)
        System.out.println(tree.pollFirst() + " " + tree);   // apple [fig, kiwi, pear]

        EnumSet<Day> weekend = EnumSet.of(Day.SAT, Day.SUN);
        EnumSet<Day> weekdays = EnumSet.complementOf(weekend);
        System.out.println(weekdays);                    // [MON, TUE, WED, THU, FRI]
        System.out.println(EnumSet.range(Day.TUE, Day.THU));   // [TUE, WED, THU]

        try {
            tree.add(null);                              // natural ordering cannot compare null
        } catch (NullPointerException e) {
            System.out.println("TreeSet: NPE on null");
        }
    }
}
```

::: warn
Set mein daalne ke baad element ka koi aisa field mat badlo jo `hashCode`/`equals` (ya `compareTo`) mein use hota hai. HashSet ne element ko purane hash wale bucket mein rakha tha; field badalte hi `contains` aur `remove` use dhoondh nahi paayenge, aur wo set mein "zinda par gum" ho jaayega. Set ke elements aur Map ki keys immutable rakho: `String`, records, value objects.
:::

## Queue aur Deque

`Queue` ka idea: elements ek processing order mein nikalte hain. Usually FIFO, par `PriorityQueue` mein "sabse chhota pehle". Har operation ke **do version** hain: ek failure pe exception phenkta hai, doosra special value lautata hai.

| Operation | Exception wala | Special value wala |
|---|---|---|
| Insert | `add(e)`: bounded queue full ho toh `IllegalStateException` | `offer(e)`: `false` |
| Head hatao | `remove()`: khaali ho toh `NoSuchElementException` | `poll()`: `null` |
| Head dekho | `element()`: khaali ho toh `NoSuchElementException` | `peek()`: `null` |

Unbounded queues (`ArrayDeque`, `PriorityQueue`) mein `add` aur `offer` practically same hain; farak bounded queues (`ArrayBlockingQueue`) pe aata hai. DSA code mein `offer`/`poll`/`peek` likho; `poll()` ka `null` matlab "khaali". Isi wajah se zyada tar queues `null` element nahi leti, warna wo `null` ambiguous ho jaata.

`Deque` dono ends deta hai: `offerFirst`/`offerLast`, `pollFirst`/`pollLast`, `peekFirst`/`peekLast` (aur exception wale `addFirst`, `removeFirst`, `getFirst` ...). Stack methods bhi isi mein hain: `push` = `addFirst`, `pop` = `removeFirst`, `peek` = `peekFirst`. Ek hi interface stack bhi, queue bhi.

### ArrayDeque: default stack aur queue

`ArrayDeque` ek **circular array** hai: `head` aur `tail` indices array ke andar ghoomte hain, toh dono ends pe add/remove amortised O(1), bina elements khiskaaye. `null` allowed nahi (NPE), thread-safe nahi. Javadoc ke mutabik ye stack ke roop mein `Stack` se aur queue ke roop mein `LinkedList` se tez hone ki ummeed hai. **Rule: stack ya queue chahiye toh `ArrayDeque`.** BFS queue, monotonic stack, sliding window maximum, sab isi se ([DSA Stack & Queue](#/topic/dsa-10)).

### PriorityQueue: binary heap

`PriorityQueue` andar ek array mein **binary min-heap** rakhta hai: index `i` ke children `2i + 1` aur `2i + 2` pe, aur har parent apne children se chhota ya barabar. Isse:

- `peek()` O(1): sabse chhota element hamesha index 0 pe.
- `offer`/`poll` O(log n): naya element neeche se upar "sift up" hota hai, aur `poll` ke baad aakhri element root pe aake "sift down".
- `remove(Object)` aur `contains` **O(n)**: heap sirf parent-child order rakhta hai, search ka koi shortcut nahi. Isiliye Dijkstra jaise algorithms mein "decrease key" ki jagah nayi entry daal dete hain aur purani ko poll ke waqt ignore karte hain.
- `new PriorityQueue<>(collection)` heap ko O(n) mein bana deta hai (heapify), jo n baar `offer` (O(n log n)) se sasta hai.

Sabse common galti: **iteration aur `toString()` sorted nahi hote.** Wo array ka heap order dikhate hain. Sorted order sirf baar baar `poll()` karne pe milta hai. Max-heap ke liye `new PriorityQueue<>(Comparator.reverseOrder())`, custom objects ke liye `Comparator.comparingInt(...)`. Equal priority wale elements ka order guaranteed nahi (heap stable nahi hota). Top-K, merge K sorted lists, scheduling jaise problems [DSA Heap topic](#/topic/dsa-14) mein aayenge.

```java
import java.util.*;

public class QueueDemo {
    public static void main(String[] args) {
        Queue<String> q = new ArrayDeque<>();
        System.out.println(q.poll() + " " + q.peek());   // null null : empty queue, no exception
        try {
            q.remove();
        } catch (NoSuchElementException e) {
            System.out.println("remove() on empty: NoSuchElementException");
        }
        q.offer("t1");
        q.offer("t2");
        System.out.println(q.poll() + " " + q);          // t1 [t2] : FIFO

        PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 4, 2, 3));
        System.out.println(pq);                          // [1, 2, 4, 5, 3] : heap array order, NOT sorted
        System.out.println(pq.peek());                   // 1 : head is always the smallest
        StringBuilder sb = new StringBuilder();
        while (!pq.isEmpty()) sb.append(pq.poll()).append(' ');
        System.out.println(sb);                          // 1 2 3 4 5 : only poll() gives sorted order

        PriorityQueue<String> maxByLen = new PriorityQueue<>(
                Comparator.comparingInt(String::length).reversed());
        maxByLen.addAll(List.of("go", "java", "c"));
        System.out.println(maxByLen.poll());             // java

        try {
            new ArrayDeque<String>().offer(null);
        } catch (NullPointerException e) {
            System.out.println("ArrayDeque: no nulls");
        }
    }
}
```

## Map: key se value tak

- **`HashMap`**: buckets ka array. Key ka `hashCode` bucket chunta hai aur `equals` bucket ke andar sahi key dhoondhta hai. `get`/`put`/`remove` average O(1). Ek bucket bahut bhar jaaye toh Java 8 se wo red-black tree ban jaata hai, taaki bure hash wale case mein bhi lookup O(n) tak na gire. Order ki koi guarantee nahi. Ek `null` key aur kitni bhi `null` values. Capacity, load factor, resize aur treeify: [chapter 7](#/topic/java-07).
- **`LinkedHashMap`**: `HashMap` + saari entries ke through ek doubly linked list. Default mein **insertion order**. Constructor `new LinkedHashMap<>(16, 0.75f, true)` se **access order** milta hai: har `get`/`put` us entry ko end pe le jaata hai. Saath mein `removeEldestEntry` override karo toh kuch lines mein **LRU cache** ban jaata hai (neeche code). Internals [chapter 8](#/topic/java-08) mein, aur "LRU khud banao" wala interview version [DSA design topic](#/topic/dsa-27) mein.
- **`TreeMap`**: red-black tree, keys sorted, O(log n). `NavigableMap` API: `floorKey`/`floorEntry`, `ceilingKey`, `lowerKey`, `higherKey`, `firstEntry`, `pollFirstEntry`, `headMap`, `tailMap`, `subMap`, `descendingMap`. Real use: price slabs, "is timestamp pe kaunsa config active tha", room bookings. `floorKey` kuch na mile toh `null` deta hai; `int` mein unbox kiya toh NPE.
- **`EnumMap`**: enum keys ke liye. Andar ek array jo key ke `ordinal()` se index hota hai, toh `HashMap` se tez aur compact; iteration enum ke declaration order mein. `null` key nahi.
- **`IdentityHashMap`**: keys ko `equals` se nahi, **`==`** se compare karta hai (hash: `System.identityHashCode`), jaan-boojh ke `Map` contract todte hue. Use case: object graph traversal (serialization, deep copy, cycle detection) mein "ye exact object pehle dekha?", jahan do equal par alag objects alag gine jaane chahiye.
- **`WeakHashMap`**: keys **weak references** se pakdi jaati hain; key ka bahar koi strong reference na bache toh GC ke baad entry apne aap gayab. Jaal: value key ko strongly refer kare toh entry kabhi nahi hatti, aur `String` literal keys kabhi collect nahi hoti. Reference types [chapter 17](#/topic/java-17) mein.
- **`Hashtable`**: legacy; har method synchronized, nulls nahi. Naye code mein `HashMap` ya `ConcurrentHashMap`.

Java 8 ke default methods roz ka Map code chhota kar dete hain: `getOrDefault`, `putIfAbsent`, `computeIfAbsent` (multimap ke liye: `map.computeIfAbsent(k, x -> new ArrayList<>()).add(v)`), `merge` (frequency count) aur `replaceAll`. Quick list [cheat sheet](#/cheatsheet/java-collections) mein hai.

```java
import java.util.*;

public class MapDemo {
    enum Status { NEW, PAID, SHIPPED }

    public static void main(String[] args) {
        Map<String, Integer> stock = new HashMap<>();
        stock.put(null, 0);                              // HashMap: one null key is fine
        stock.put("pen", null);                          // null values are fine too
        System.out.println(stock.get("pen") + " " + stock.containsKey("pen"));   // null true

        String[] words = {"to", "be", "or", "not", "to", "be"};
        Map<String, Integer> freq = new TreeMap<>();
        for (String w : words) freq.merge(w, 1, Integer::sum);
        System.out.println(freq);                        // {be=2, not=1, or=1, to=2} : sorted by key

        TreeMap<Integer, String> slabs = new TreeMap<>(Map.of(0, "free", 500, "flat 50", 2000, "10%"));
        System.out.println(slabs.floorEntry(1499));      // 500=flat 50 : greatest key <= 1499
        System.out.println(slabs.ceilingKey(2001));      // null : nothing >= 2001
        System.out.println(slabs.headMap(2000));         // {0=free, 500=flat 50}

        Map<String, Integer> lru = new LinkedHashMap<>(16, 0.75f, true) {   // true = access order
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Integer> eldest) {
                return size() > 2;                       // keep at most 2 entries
            }
        };
        lru.put("a", 1);
        lru.put("b", 2);
        lru.get("a");                                    // "a" becomes most recently used
        lru.put("c", 3);                                 // evicts "b", the least recently used
        System.out.println(lru);                         // {a=1, c=3}

        EnumMap<Status, Integer> counts = new EnumMap<>(Status.class);
        counts.put(Status.SHIPPED, 4);
        counts.put(Status.NEW, 7);
        System.out.println(counts);                      // {NEW=7, SHIPPED=4} : enum declaration order

        String k1 = new String("id"), k2 = new String("id");
        Map<String, Integer> byEquals = new HashMap<>();
        Map<String, Integer> byIdentity = new IdentityHashMap<>();
        for (String k : List.of(k1, k2)) { byEquals.put(k, 1); byIdentity.put(k, 1); }
        System.out.println(byEquals.size() + " " + byIdentity.size());   // 1 2

        freq.keySet().remove("or");                      // keySet() is a live view: removes the mapping
        System.out.println(freq);                        // {be=2, not=1, to=2}
    }
}
```

`null` ke rules implementation ke hisaab se badalte hain, aur interview mein seedhe poochhe jaate hain:

| Map | `null` key | `null` value | Kyun |
|---|---|---|---|
| `HashMap`, `LinkedHashMap` | ✓ (ek) | ✓ | null key ka hash 0 maan liya jaata hai |
| `TreeMap` | ✗ natural ordering mein NPE (comparator null handle kare, jaise `Comparator.nullsFirst(...)`, toh chalega) | ✓ | key compare karni padti hai |
| `EnumMap` | ✗ | ✓ | key ka `ordinal()` chahiye |
| `IdentityHashMap`, `WeakHashMap` | ✓ | ✓ | |
| `Hashtable`, `ConcurrentHashMap` | ✗ | ✗ | `get` ka `null` sirf "absent" matlab de; concurrent code mein `containsKey` + `get` atomic nahi ([chapter 8](#/topic/java-08)) |
| `Map.of(...)` | ✗ | ✗ | immutable factories nulls reject karti hain |

Sets mein bhi yahi pattern hai: `HashSet`/`LinkedHashSet` ek `null` le lete hain, `TreeSet` (natural ordering) aur `EnumSet` nahi.

## Kaunsa collection kab? Decision table

Pehle teen sawaal poocho: (1) **duplicates chahiye ya unique?** (2) **order kaisa: koi nahi, insertion, ya sorted?** (3) **access kaise hoga: index se, key se, ya ends/priority se?** Phir:

| Zaroorat | Lo | Main operations (time) |
|---|---|---|
| Ordered list, index access, duplicates OK (default) | `ArrayList` | `get` O(1), end pe `add` O(1) amortised, beech mein add/remove O(n), `contains` O(n) |
| Unique elements, fast `contains` | `HashSet` | add/remove/contains O(1) avg |
| Unique + insertion order | `LinkedHashSet` | O(1) avg |
| Unique + sorted, floor/ceiling, ranges | `TreeSet` | O(log n) |
| Key → value lookup | `HashMap` | get/put O(1) avg |
| Key → value, insertion order ya LRU | `LinkedHashMap` | O(1) avg |
| Key → value, sorted keys, floor/ceiling, ranges | `TreeMap` | O(log n) |
| Stack (LIFO), queue (FIFO) ya dono ends | `ArrayDeque` | dono ends pe O(1) amortised |
| Baar baar min/max, top-K, scheduling | `PriorityQueue` | offer/poll O(log n), peek O(1), `remove(Object)` O(n) |
| Enum keys ya enum flags | `EnumMap` / `EnumSet` | O(1), bahut compact |
| Fixed data, constants, defensive copy | `List.of` / `Set.of` / `Map.of` / `List.copyOf` | reads same as above, writes UOE |
| Threads ke beech shared map | `ConcurrentHashMap` | O(1) avg, atomic `compute`/`merge` |
| Threads ke beech read-mostly list (listeners) | `CopyOnWriteArrayList` | read O(1), har write O(n) copy |
| Producer-consumer | `BlockingQueue` (`ArrayBlockingQueue`, `LinkedBlockingQueue`) | blocking `put`/`take` |

::: interview
"ArrayList ya LinkedList?" pe sirf Big-O mat bolo. Bolo: "Default `ArrayList`. `get` O(1), end pe add amortised O(1), aur memory contiguous hai toh cache-friendly. LinkedList ka middle insert O(1) tabhi hai jab iterator pehle se wahan ho, warna O(n) walk; upar se har node ek extra object hai aur pointer chasing cache misses deta hai. Queue ya stack chahiye toh `ArrayDeque`. LinkedList ka genuine use case bahut kam hai." Ye answer data structure aur hardware dono ki samajh dikhata hai.
:::

## Immutability aur views

Teen alag cheezein hain jo log aksar mix kar dete hain:

- **Unmodifiable**: is reference se badal nahi sakte (mutator methods UOE dete hain).
- **Immutable**: koi bhi, kabhi nahi badal sakta, kyunki data ka koi mutable reference bahar exist hi nahi karta.
- **View**: apna data nahi, kisi aur collection ki "khidki". Source badla toh view mein dikhega.

| Kya | Nulls | Modify? | Copy ya view? |
|---|---|---|---|
| `List.of`, `Set.of`, `Map.of` (Java 9) | ✗ NPE (`contains(null)` pe bhi) | ✗ UOE | apna data, truly immutable |
| `List.copyOf`, `Set.copyOf`, `Map.copyOf` (Java 10) | ✗ NPE | ✗ UOE | copy (input pehle se `List.of` wali list ho toh wahi instance lautata hai) |
| `Collections.unmodifiableList(src)` | ✓ | ✗ UOE | **view**: `src` ke changes dikhte hain |
| `Arrays.asList(arr)` | ✓ | `set` ✓, `add`/`remove` ✗ UOE | array ka **view**, write-through dono taraf |
| `stream.toList()` (Java 16) | ✓ | ✗ UOE | unmodifiable copy |
| `Collectors.toList()` | ✓ | aaj `ArrayList` deta hai, par spec mutability ki guarantee nahi deta | copy |

Kuch details jo trap banti hain:

- `Set.of("a", "a")` aur `Map.of` mein duplicate key `IllegalArgumentException` dete hain. `Map.of` sirf 10 pairs tak hai; usse zyada ke liye `Map.ofEntries(Map.entry(k, v), ...)`.
- `Set.of` aur `Map.of` ka iteration order **unspecified** hai, aur JDK use jaan-boojh ke **har JVM run pe randomise** karta hai (ek salt value se), taaki koi us pe depend na kare. Same program do baar chalao, alag order aa sakta hai. Order chahiye toh `List.of`, ya `LinkedHashSet`/`LinkedHashMap`.
- `Arrays.asList` `java.util.ArrayList` nahi deta; `Arrays` ki ek private nested class (`Arrays$ArrayList`) deta hai jo fixed-size hai. Growable list chahiye toh `new ArrayList<>(Arrays.asList(...))` ya `new ArrayList<>(List.of(...))`.
- Ye sab **shallow** hai: list unmodifiable hai, uske andar ke objects nahi. `List.of(user).get(0).setName("x")` maze se chalega.

```java
import java.util.*;
import java.util.stream.*;

public class ImmutDemo {
    public static void main(String[] args) {
        List<String> source = new ArrayList<>(List.of("a", "b"));

        List<String> view = Collections.unmodifiableList(source);   // read-only VIEW
        List<String> copy = List.copyOf(source);                    // independent immutable COPY
        source.add("c");
        System.out.println(view + " " + copy);                      // [a, b, c] [a, b]

        String[] arr = {"x", "y", "z"};
        List<String> fixed = Arrays.asList(arr);                    // fixed-size, backed by arr
        fixed.set(0, "X");                                          // writes into the array
        arr[2] = "Z";                                               // array change shows in the list
        System.out.println(fixed + " " + Arrays.toString(arr));    // [X, y, Z] [X, y, Z]

        List<String> fromStream = Stream.of("p", null).toList();    // unmodifiable, nulls allowed
        System.out.println(fromStream);                             // [p, null]

        for (Runnable r : List.<Runnable>of(
                () -> view.add("d"),
                () -> copy.add("d"),
                () -> fixed.add("d"),
                () -> fromStream.add("d"),
                () -> List.of("a", null))) {
            try {
                r.run();
            } catch (RuntimeException e) {
                System.out.println(e.getClass().getSimpleName());
            }
        }
        // UnsupportedOperationException (x4), then NullPointerException
    }
}
```

::: tip
Constructor ya record mein collection aaye toh **defensive copy** lo: `this.items = List.copyOf(items);`. Caller baad mein apni list badle toh bhi tumhara object safe rahega, aur getter bina nayi copy ke wahi list return kar sakta hai kyunki wo immutable hai. `Collections.unmodifiableList(items)` yahan kaafi nahi: caller ke paas original reference abhi bhi hai, aur view uske changes dikha dega.
:::

## Iteration aur `ConcurrentModificationException`

For-each loop compiler ke liye `Iterator` ka shortcut hai:

```java nocheck
for (String s : list) { ... }
// is compiled to roughly:
for (Iterator<String> it = list.iterator(); it.hasNext(); ) { String s = it.next(); ... }
```

`ArrayList`, `HashMap` jaise general-purpose collections ek counter rakhte hain: **`modCount`**, jo har **structural modification** (add, remove, clear; `set` nahi) pe badhta hai. Iterator bante waqt ye value apne `expectedModCount` mein save karta hai, aur har `next()` pe dono compare karta hai. Match nahi hua toh `ConcurrentModificationException` (CME). Naam mein "concurrent" hai, par ye **single thread mein bhi aata hai**: loop ke andar `list.remove(x)` kiya, toh list iterator ke peeche se badal gayi. (`ArrayList.sort` bhi `modCount` badhata hai, toh loop ke beech sort karna bhi CME deta hai.)

Safe tareeke:

1. **`Iterator.remove()`**: iterator khud hatata hai aur apna `expectedModCount` update kar leta hai.
2. **`removeIf(predicate)`** (Java 8): sabse saaf. `ArrayList` ise ek pass mein O(n) mein karta hai. Maps pe `map.entrySet().removeIf(...)` ya `map.values().removeIf(...)`.
3. Values badalni hain (structural change nahi): `ListIterator.set` ya `list.replaceAll(...)`.
4. Copy pe iterate karo, original badlo: `for (String s : new ArrayList<>(list))`.

Index wale `for (int i = 0; ...)` loop mein remove karne se CME nahi aata, par har remove ke baad index sambhalna padta hai (warna agla element skip), aur `ArrayList` pe ye O(n²) ban jaata hai. `removeIf` behtar hai.

```java
import java.util.*;

public class CmeDemo {
    public static void main(String[] args) {
        List<String> names = new ArrayList<>(List.of("asha", "bob", "chen", "dev"));
        try {
            for (String n : names) {
                if (n.startsWith("b")) names.remove(n);      // structural change behind the iterator's back
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("CME, list is now " + names);   // CME, list is now [asha, chen, dev]
        }

        Iterator<String> it = names.iterator();              // fix 1: remove through the iterator
        while (it.hasNext()) {
            if (it.next().startsWith("c")) it.remove();
        }
        System.out.println(names);                           // [asha, dev]

        names.removeIf(n -> n.length() > 3);                 // fix 2: removeIf (Java 8)
        System.out.println(names);                           // [dev]

        Map<String, Integer> scores = new HashMap<>(Map.of("a", 40, "b", 75, "c", 90));
        scores.values().removeIf(s -> s < 50);               // views support removeIf too
        scores.entrySet().removeIf(e -> e.getKey().equals("c"));
        System.out.println(scores);                          // {b=75}
    }
}
```

::: warn
Fail-fast check **best effort** hai, guarantee nahi. Javadoc saaf kehta hai ki program ki correctness CME pe depend nahi karni chahiye. Mashhoor example: list ka **second-last** element for-each ke andar remove karo toh exception aata hi nahi; loop chupchaap khatam ho jaata hai aur aakhri element check hi nahi hota (Trap 5). Fail-fast vs fail-safe (snapshot, weakly consistent) iterators ka poora comparison [chapter 9](#/topic/java-09) mein hai.
:::

## Thread safety: ek overview

`ArrayList`, `LinkedList`, `HashMap`, `HashSet`, `TreeMap`, `ArrayDeque`, `PriorityQueue`: **koi bhi thread-safe nahi.** Do threads ek saath likhein toh updates lose hote hain, `size` galat hota hai, ya internal state bigad ke ajeeb exceptions aate hain. Teen raaste:

- **`Collections.synchronizedList/Map/Set(...)`**: wrapper jo har method ko ek hi lock pe `synchronized` karta hai. Par: (1) saare threads ek lock pe line lagaate hain; (2) **iteration** ek call nahi, toh loop ke around `synchronized (list) { ... }` khud lagana padta hai; (3) `if (!map.containsKey(k)) map.put(k, v)` jaise compound actions do calls hain, beech mein doosra thread ghus sakta hai. `Vector`/`Hashtable` isi approach ke legacy versions hain.
- **`java.util.concurrent`**: concurrency ke liye hi bane collections.
  - `ConcurrentHashMap`: fine-grained locking + CAS, lock-free reads, aur atomic compound methods (`putIfAbsent`, `computeIfAbsent`, `merge`). Iterators CME nahi dete. `null` keys/values nahi. Internals [chapter 8](#/topic/java-08) mein.
  - `CopyOnWriteArrayList`: har write poore array ki copy banata hai, reads bina lock ke. Read-mostly data (event listeners, config) ke liye badhiya, write-heavy ke liye bura.
  - `BlockingQueue` (`ArrayBlockingQueue`, `LinkedBlockingQueue`): `put` queue full hone pe wait karta hai, `take` khaali hone pe. Producer-consumer ka seedha jawab.
  - `ConcurrentLinkedQueue`, aur sorted + concurrent ke liye `ConcurrentSkipListMap`/`ConcurrentSkipListSet`.
- **Immutable collections** (`List.of`, `List.copyOf`): jo badal hi nahi sakta, use threads ke beech share karna safe hai.

```java
import java.util.*;
import java.util.concurrent.*;

public class ThreadSafetyDemo {
    static int count(Map<String, Integer> map) throws InterruptedException {
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {    // ExecutorService is AutoCloseable (Java 19+)
            for (int t = 0; t < 8; t++) {
                pool.submit(() -> {
                    for (int i = 0; i < 10_000; i++) map.merge("hits", 1, Integer::sum);
                });
            }
        }                                                                   // close() waits for all tasks
        return map.get("hits");
    }

    public static void main(String[] args) throws InterruptedException {
        System.out.println("HashMap:           " + count(new HashMap<>()));            // less than 80000, varies per run
        System.out.println("ConcurrentHashMap: " + count(new ConcurrentHashMap<>()));  // always 80000

        List<String> shared = Collections.synchronizedList(new ArrayList<>(List.of("a", "b")));
        shared.add("c");                                    // single calls are synchronized
        synchronized (shared) {                             // iteration is NOT: hold the wrapper's lock yourself
            for (String s : shared) System.out.print(s);
        }
        System.out.println();                               // abc
    }
}
```

Ek sample run mein `HashMap` wali line ne lagbhag 15000 print kiya (har run pe number alag aata hai): 80000 mein se zyada tar updates gayab, aur koi exception bhi nahi aaya. Ye silent data loss hi sabse khatarnak hai. Threads, locks aur concurrent collections ki poori detail [Multithreading track](#/track/mt) mein hai, khaas kar [concurrent collections aur BlockingQueue](#/topic/mt-09) wala topic.

## `Collections` aur `Arrays`: kaam ke utilities

Naam confuse karte hain: **`Collection`** ek interface hai, **`Collections`** static helper methods wali utility class hai, aur "Collections framework" poora system. Kaam ke methods:

- **`Collections`**: `sort(list)` (andar se `list.sort(null)`), `reverse`, `shuffle`, `swap`, `max`/`min` (comparator ke saath bhi), `frequency`, `nCopies`, `binarySearch` (sorted list pe), `disjoint`, `addAll`, `emptyList`/`singletonList` (immutable), `unmodifiableX`, `synchronizedX`, `reverseOrder()`.
- **`Arrays`**: `sort` (primitives pe dual-pivot quicksort; objects pe TimSort, jo **stable** hai), `binarySearch` (element na mile toh `-(insertionPoint) - 1`), `fill`, `copyOf`, `copyOfRange`, `equals`/`deepEquals`, `toString`/`deepToString` (2D array print karne ke liye), `asList`, `stream`, `setAll`. Ye sorting algorithms andar se kaise kaam karte hain: [DSA Sorting](#/topic/dsa-11).

```java
import java.util.*;

public class UtilDemo {
    record Emp(String name, int age) {}

    public static void main(String[] args) {
        int[] arr = {5, 2, 8, 1};
        Arrays.sort(arr);                                         // primitives: dual-pivot quicksort
        System.out.println(Arrays.toString(arr));                 // [1, 2, 5, 8]
        System.out.println(Arrays.binarySearch(arr, 5));          // 2
        System.out.println(Arrays.binarySearch(arr, 3));          // -3 : -(insertion point 2) - 1

        int[][] grid = new int[2][3];
        for (int[] row : grid) Arrays.fill(row, -1);
        System.out.println(Arrays.deepToString(grid));            // [[-1, -1, -1], [-1, -1, -1]]

        List<Integer> nums = new ArrayList<>(List.of(3, 1, 3, 2));
        System.out.println(Collections.max(nums) + " " + Collections.frequency(nums, 3));   // 3 2
        Collections.swap(nums, 0, 1);
        Collections.reverse(nums);
        System.out.println(nums);                                 // [2, 3, 3, 1]
        System.out.println(Collections.nCopies(3, "ab"));         // [ab, ab, ab]

        List<Emp> team = new ArrayList<>(List.of(new Emp("Ravi", 30), new Emp("Asha", 25), new Emp("Kiran", 30)));
        team.sort(Comparator.comparingInt(Emp::age).reversed().thenComparing(Emp::name));
        System.out.println(team.stream().map(Emp::name).toList());   // [Kiran, Ravi, Asha]
    }
}
```

### Comparable vs Comparator: preview

Sorted collections (`TreeSet`, `TreeMap`, `PriorityQueue`) aur sort methods ko order chahiye. Ye do jagah se aata hai:

- **`Comparable<T>`** (`java.lang`): class ke andar `compareTo`, yaani "natural order". `String`, `Integer`, `LocalDate` sab Comparable hain. Ek class ka ek hi natural order hota hai.
- **`Comparator<T>`** (`java.util`): bahar se diya gaya order, aksar lambda. Jitne chahe utne: `Comparator.comparing(Emp::name)`, `comparingInt`, `thenComparing`, `reversed`, `nullsFirst`.

Do rules abhi yaad rakho. Comparator mein `(a, b) -> a - b` mat likho (bade numbers pe int overflow se galat sign), `Integer.compare(a, b)` ya `comparingInt` lo. Aur sorted collections ke comparator ko `equals` ke saath consistent rakho, warna elements gayab (Trap 7). Poora topic [chapter 9](#/topic/java-09) mein.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `Arrays.asList` aur primitive array

```java
import java.util.*;

public class CTrap1 {
    public static void main(String[] args) {
        int[] primitives = {3, 1, 2};
        Integer[] boxed = {3, 1, 2};
        System.out.println(Arrays.asList(primitives).size());
        System.out.println(Arrays.asList(boxed).size());
        System.out.println(Arrays.asList(boxed).contains(1));
        System.out.println(List.of(primitives).contains(1));
    }
}
```

**Answer: `1`, `3`, `true`, `false`.** `Arrays.asList(T... a)` generic varargs hai, aur `T` primitive nahi ho sakta. Toh `int[]` khud ek object ban ke `T = int[]` ho jaata hai: ek `List<int[]>` jisme **ek** element hai, poora array. `Integer[]` pe `T = Integer`, teen elements. `List.of(primitives)` bhi `List<int[]>` hai; `contains(1)` compile ho jaata hai kyunki parameter `Object` hai, par `Integer` kabhi `int[]` ke barabar nahi. Fix: `Arrays.stream(primitives).boxed().toList()`.

### Trap 2: `List.of` ko badalna

```java
import java.util.*;

public class CTrap2 {
    public static void main(String[] args) {
        List<String> roles = List.of("ADMIN", "USER");
        try {
            System.out.println(roles.contains(null));
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
        try {
            roles.add("GUEST");
        } catch (UnsupportedOperationException e) {
            System.out.println("UnsupportedOperationException");
        }
        List<String> mutable = new ArrayList<>(roles);
        mutable.add("GUEST");
        System.out.println(mutable);
    }
}
```

**Answer: `NPE`, `UnsupportedOperationException`, `[ADMIN, USER, GUEST]`.** `List.of` wali lists nulls ke saath itni sakht hain ki `contains(null)` jaisa read bhi NPE deta hai (`ArrayList` yahan `false` deta). `add` UOE deta hai kyunki list immutable hai, aur ye compile time pe nahi pakda jaata. Ye bug aksar tab aata hai jab koi method `List.of()` ya `Collections.emptyList()` return kare aur caller usme add kare. Badalna hai toh pehle copy: `new ArrayList<>(roles)`.

### Trap 3: `Set<Short>` aur `remove`

```java
import java.util.*;

public class CTrap3 {
    public static void main(String[] args) {
        Set<Short> set = new HashSet<>();
        for (short i = 0; i < 100; i++) {
            set.add(i);
            set.remove(i - 1);
        }
        System.out.println(set.size());

        List<Integer> list = new ArrayList<>(List.of(1, 2, 3));
        list.remove(Integer.valueOf(1));
        list.remove(1);
        System.out.println(list);
    }
}
```

**Answer: `100`, phir `[2]`.** `i - 1` ka type `int` hai (short arithmetic int ban jaati hai). `Set.remove` ka parameter `Object` hai, toh wo `Integer` mein box hota hai, aur `Short.valueOf(4).equals(Integer.valueOf(4))` `false` hai. Kuch bhi remove nahi hua, aur compiler ne kuch nahi bola kyunki `remove(Object)` kuch bhi le leta hai. List wale hisse mein pehle value 1 hati (`[2, 3]`), phir `remove(1)` ne **index 1** hataya (`[2]`).

### Trap 4: PriorityQueue ko print karna

```java
import java.util.*;

public class CTrap4 {
    public static void main(String[] args) {
        PriorityQueue<Integer> pq = new PriorityQueue<>();
        for (int x : new int[] {7, 3, 9, 1, 5}) pq.offer(x);
        System.out.println(pq);
        System.out.println(pq.peek());
        pq.remove(Integer.valueOf(3));
        System.out.println(pq);
    }
}
```

**Answer: `[1, 3, 9, 7, 5]`, `1`, `[1, 5, 9, 7]`.** `toString` heap array ko as-is dikhata hai. Trace: `7` → `3` upar aaya `[3, 7]` → `9` `[3, 7, 9]` → `1` index 3 pe aaya, pehle `7` se phir `3` se swap `[1, 3, 9, 7]` → `5` ka parent `3` hai, wahin ruka `[1, 3, 9, 7, 5]`. `remove(3)`: aakhri element `5` uski jagah aaya, children (`7`) se chhota hai toh wahin ruka. Heap property (parent ≤ children) hamesha sach hai, sorted order nahi.

### Trap 5: for-each mein remove, par exception nahi

```java
import java.util.*;

public class CTrap5 {
    public static void main(String[] args) {
        List<String> cart = new ArrayList<>(List.of("soap", "expired-milk", "expired-bread"));
        for (String item : cart) {
            if (item.startsWith("expired")) cart.remove(item);
        }
        System.out.println(cart);
    }
}
```

**Answer: koi exception nahi, output `[soap, expired-bread]`.** `ArrayList` ka iterator `hasNext()` mein sirf `cursor != size` check karta hai; `modCount` wala check `next()` mein hota hai. `"expired-milk"` (index 1) padhne ke baad `cursor = 2` hai; remove ke baad `size = 2`. `hasNext()` false, loop khatam, aur `"expired-bread"` kabhi dekha hi nahi gaya. Bug silent hai, isliye CME se bhi khatarnak. Fix: `cart.removeIf(i -> i.startsWith("expired"))`.

### Trap 6: `subList` aur parent ka modification

```java
import java.util.*;

public class CTrap6 {
    public static void main(String[] args) {
        List<Integer> all = new ArrayList<>(List.of(1, 2, 3, 4, 5));
        List<Integer> firstThree = all.subList(0, 3);
        firstThree.set(0, 100);
        System.out.println(all);
        all.add(6);
        System.out.println(all);
        System.out.println(firstThree);
    }
}
```

**Answer: `[100, 2, 3, 4, 5]`, `[100, 2, 3, 4, 5, 6]`, phir teesri `println` pe `ConcurrentModificationException`.** SubList view hai, toh `set` parent mein dikha. Phir parent pe `add` structural change tha; subList apna `modCount` parent se compare karta hai aur ab wo invalid hai. Parent ke `add` pe kuch nahi hua, exception tab aaya jab subList ko use kiya (yahan `toString` ke iterator ne). SubList chhote, local kaam ke liye hai; rakhna ho toh copy bana lo.

### Trap 7: TreeSet ka comparator jo elements kha jaata hai

```java
import java.util.*;

public class CTrap7 {
    public static void main(String[] args) {
        Set<String> byLength = new TreeSet<>(Comparator.comparingInt(String::length));
        byLength.addAll(List.of("kiwi", "pear", "apple", "fig", "mango"));
        System.out.println(byLength);
        System.out.println(byLength.contains("plum"));

        Set<String> ignoreCase = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        ignoreCase.addAll(List.of("Java", "JAVA", "java"));
        System.out.println(ignoreCase);
    }
}
```

**Answer: `[fig, kiwi, apple]`, `true`, `[Java]`.** `TreeSet` ke liye `compare == 0` matlab duplicate. `"pear"` ki length `"kiwi"` jitni hai, `"mango"` ki `"apple"` jitni, toh dono chupchaap drop. `contains("plum")` bhi `true`, kyunki 4 length wala ek element (`"kiwi"`) maujood hai. Case-insensitive set mein pehla daala gaya `"Java"` jeeta. Ye kabhi kabhi intended hota hai (case-insensitive unique names), par galti se hua toh data loss hai. Fix: tie-breaker jodo, `Comparator.comparingInt(String::length).thenComparing(Comparator.naturalOrder())`.

### Trap 8: capacity size nahi hai

```java
import java.util.*;

public class CTrap8 {
    public static void main(String[] args) {
        List<Integer> slots = new ArrayList<>(5);
        System.out.println(slots.size());
        try {
            slots.set(0, 42);
        } catch (IndexOutOfBoundsException e) {
            System.out.println(e.getMessage());
        }
        List<Integer> zeros = new ArrayList<>(Collections.nCopies(5, 0));
        zeros.set(0, 42);
        System.out.println(zeros);
    }
}
```

**Answer: `0`, `Index 0 out of bounds for length 0`, `[42, 0, 0, 0, 0]`.** `new ArrayList<>(5)` sirf andar ke array ki **capacity** 5 karta hai; `size` abhi bhi 0 hai, aur `get`/`set` sirf `index < size` pe chalte hain. DSA mein "n khaali slots wali list" chahiye toh `new ArrayList<>(Collections.nCopies(n, 0))`, ya seedha `int[]`.

::: card
@q Collection, Collections aur Collections framework mein kya farak hai?
@a `Collection` ek interface hai (`List`, `Set`, `Queue` ka parent). `Collections` ek utility class hai jisme static helpers hain: `sort`, `reverse`, `unmodifiableList`, `synchronizedMap`, `nCopies` waghera. Collections framework poora system hai: interfaces, implementations aur algorithms, jo `java.util` (aur concurrent wale `java.util.concurrent`) mein hain.
:::

::: card
@q Map Collection interface ko extend kyun nahi karta?
@a `Collection` ka model akele elements ka hai (`add(E)`), jabki Map key-value pairs rakhta hai jinka contract alag hai (key unique). Dono ko zabardasti ek interface mein daalte toh methods ajeeb ho jaate. Isliye Map alag hierarchy hai, par `keySet()`, `values()` aur `entrySet()` jaise collection **views** deta hai, jo live hain: view se remove karo toh map se bhi hatega.
:::

::: card
@q ArrayList vs LinkedList: kab kya?
@a Default `ArrayList`: `get` O(1), end pe add amortised O(1), contiguous memory toh cache-friendly. LinkedList: dono ends pe O(1), par `get(i)` O(n), aur middle insert O(1) sirf tab jab iterator pehle se wahan ho. Har node ek extra object (~24 bytes) aur pointer chasing se cache misses. Queue/stack ke liye `ArrayDeque` better hai, toh LinkedList ka genuine use case bahut kam hai.
:::

::: card
@q ArrayList internally kaise grow karta hai?
@a Andar `Object[]` hai. `new ArrayList<>()` pehle khaali shared array rakhta hai aur pehle `add` pe capacity 10 karta hai. Bhar jaane pe nayi capacity `old + old/2` (~1.5×) hoti hai aur `Arrays.copyOf` se copy. Isliye end pe add amortised O(1). Array apne aap shrink nahi hota (`trimToSize()` hai), aur size pehle se pata ho toh `new ArrayList<>(n)` se resizes bachao. Capacity aur size alag hain.
:::

::: card
@q HashSet internally kaise kaam karta hai?
@a HashSet ke andar ek `HashMap` hai: element key banta hai aur value ek dummy `PRESENT` object. Toh `add`/`contains`/`remove` HashMap ke `put`/`containsKey`/`remove` hain, average O(1), aur uniqueness `hashCode` + `equals` se decide hoti hai. `add` false lautata hai jab key pehle se thi. LinkedHashSet isi tarah LinkedHashMap use karta hai, TreeSet TreeMap.
:::

::: card
@q HashSet, LinkedHashSet aur TreeSet mein kya farak hai?
@a HashSet: koi order nahi, O(1) avg, ek null allowed. LinkedHashSet: insertion order, O(1) avg, thodi extra memory (har entry pe do pointers). TreeSet: sorted (natural ya comparator), O(log n), `NavigableSet` API (`floor`, `ceiling`, `headSet`, `pollFirst`), natural ordering mein null nahi. Equality: pehle do `equals`/`hashCode` se, TreeSet `compareTo`/`compare` se.
:::

::: card
@q Stack class kyun use nahi karni chahiye? Kya use karein?
@a `Stack` `Vector` ko extend karta hai: har method synchronized (bekaar overhead), aur `Vector` ke methods (`add(index, x)`, `get(i)`) bhi milte hain jo LIFO abstraction tod dete hain. Iteration bhi bottom se top hota hai. Uska apna Javadoc `Deque` recommend karta hai: `Deque<Integer> stack = new ArrayDeque<>()` aur `push`/`pop`/`peek`.
:::

::: card
@q ArrayDeque andar se kya hai, aur stack/queue ke liye default kyun hai?
@a Circular resizable array: `head` aur `tail` indices array ke andar ghoomte hain, toh dono ends pe add/remove amortised O(1) bina elements khiskaaye. Na `LinkedList` jaise per-node objects, na `Stack` jaisa synchronization. Javadoc kehta hai stack ke roop mein ye `Stack` se aur queue ke roop mein `LinkedList` se tez hone ki ummeed hai. `null` elements allowed nahi, thread-safe nahi.
:::

::: card
@q PriorityQueue internally kaise kaam karta hai? Use print karne pe sorted kyun nahi aata?
@a Array mein binary min-heap: index i ke children 2i+1 aur 2i+2, har parent children se chhota ya barabar. `peek` O(1), `offer`/`poll` O(log n) (sift up/down), `remove(Object)`/`contains` O(n). Heap sirf parent-child order rakhta hai, poora sorted nahi, isliye iterator aur `toString` array order dikhate hain. Sorted order sirf baar baar `poll()` se milta hai. Max-heap: `Comparator.reverseOrder()`.
:::

::: card
@q Queue mein add/offer, remove/poll, element/peek mein kya farak hai?
@a Har pair mein pehla method failure pe exception phenkta hai, doosra special value lautata hai. `add` bounded queue full hone pe `IllegalStateException`, `offer` `false`. `remove()` aur `element()` khaali queue pe `NoSuchElementException`, `poll()` aur `peek()` `null`. Isi wajah se zyada tar queues null elements allow nahi karti, warna `poll()` ka null ambiguous ho jaata.
:::

::: card
@q HashMap, LinkedHashMap aur TreeMap mein kab kya?
@a HashMap: fastest, O(1) avg, koi order nahi. LinkedHashMap: O(1) avg + insertion order, ya `accessOrder = true` pe access order, jo `removeEldestEntry` ke saath LRU cache ban jaata hai. TreeMap: red-black tree, O(log n), keys sorted, `NavigableMap` methods (`floorKey`, `ceilingKey`, `headMap`, `subMap`) ranges aur "nearest key" ke liye.
:::

::: card
@q Kaunse maps null key ya null value allow karte hain?
@a HashMap aur LinkedHashMap: ek null key, null values bhi. TreeMap: natural ordering mein null key pe NPE (null handle karne wala comparator ho toh chalega), values null ho sakti hain. EnumMap: null key nahi. IdentityHashMap aur WeakHashMap: dono allowed. Hashtable, ConcurrentHashMap aur `Map.of`: na null key, na null value. CHM mein isliye kyunki `get` ka null sirf "absent" matlab de, concurrent code mein ambiguity na ho.
:::

::: card
@q List.of, Arrays.asList aur Collections.unmodifiableList mein kya farak hai?
@a `List.of`: truly immutable, nulls pe NPE (`contains(null)` pe bhi), har mutator UOE. `Arrays.asList`: array ka fixed-size view; `set` chalta hai aur array mein likhta hai, `add`/`remove` UOE, nulls OK. `Collections.unmodifiableList`: original list ka read-only view; tum us reference se badal nahi sakte, par original badli toh changes dikhenge. Defensive copy ke liye `List.copyOf`.
:::

::: card
@q Set.of ka iteration order kya hota hai?
@a Unspecified, aur JDK use jaan-boojh ke har JVM run pe ek salt value se randomise karta hai, taaki koi code us order pe depend na kare. Same program do baar chalao toh alag order mil sakta hai. `Map.of` ke saath bhi yahi. Order chahiye toh `List.of`, `LinkedHashSet` ya `LinkedHashMap`.
:::

::: card
@q ConcurrentModificationException kab aata hai? Kya ye sirf multi-threading mein aata hai?
@a Nahi, single thread mein bhi. Collections `modCount` rakhte hain jo har structural change (add/remove/clear) pe badhta hai. Fail-fast iterator banate waqt ye value save karta hai aur har `next()` pe compare karta hai; mismatch toh CME. For-each ke andar `list.remove(x)` classic case hai. Ye check best effort hai: second-last element remove karne pe exception nahi aata, loop aakhri element skip kar deta hai.
:::

::: card
@q Loop chalate hue collection se elements safely kaise hatayein?
@a `Iterator.remove()` (iterator khud hatata hai aur apna expected count update karta hai), ya Java 8 ka `removeIf(predicate)`, jo `ArrayList` pe ek pass O(n) hai. Maps pe `map.entrySet().removeIf(...)` ya `map.values().removeIf(...)`. Ya copy pe iterate karke original badlo. For-each ke andar collection ka apna `remove` kabhi nahi.
:::

::: card
@q Collections.synchronizedMap aur ConcurrentHashMap mein kya farak hai?
@a `synchronizedMap` har method ko ek hi lock pe synchronized karta hai: saare threads line mein, iteration ke liye khud `synchronized (map)` lagana padta hai, aur check-then-act do calls hain toh race rehti hai. ConcurrentHashMap fine-grained locking + CAS use karta hai, reads lock-free, atomic `putIfAbsent`/`computeIfAbsent`/`merge` deta hai, aur iterators CME nahi dete. Null keys/values nahi leta.
:::

::: card
@q Java 21 ke sequenced collections kya hain?
@a JEP 431 ne `SequencedCollection`, `SequencedSet` aur `SequencedMap` jode, taaki defined order wale saare collections ka common API ho: `getFirst`, `getLast`, `addFirst`, `addLast`, `removeFirst`, `removeLast`, `reversed()` (view), aur maps pe `firstEntry`, `lastEntry`, `pollFirstEntry`, `putFirst`, `putLast`. List, Deque, LinkedHashSet, TreeSet, LinkedHashMap, TreeMap inme aate hain; HashSet/HashMap nahi. Sorted collections pe `addFirst`/`putFirst` UOE dete hain.
:::

::: card
@q EnumSet aur EnumMap kyun use karein?
@a Enum constants ki ginti fixed hai, toh EnumSet andar bit vector hai (64 tak constants ke liye ek `long`) aur EnumMap ek array jo `ordinal()` se index hota hai. Dono HashSet/HashMap se tez aur compact hain, iteration enum declaration order mein, aur null key/element allow nahi karte. Flags, permissions, status-wise counts ke liye perfect.
:::

::: card
@q IdentityHashMap aur WeakHashMap kab kaam aate hain?
@a IdentityHashMap keys ko `equals` ki jagah `==` se compare karta hai, jaan-boojh ke Map contract todta hai; object graph traversal (serialization, deep copy, visited set) mein kaam aata hai jahan equal par alag objects alag gine jaane chahiye. WeakHashMap keys ko weak reference se rakhta hai: key ka bahar koi strong reference na bache toh GC ke baad entry gayab. Jaal: value key ko strongly refer kare toh entry kabhi nahi hatti.
:::

::: quiz
@q Modern Java mein stack (LIFO) ke liye recommended class kaunsi hai?
@options
- `Stack`
- `Vector`
- `ArrayDeque`
- `LinkedList`
@answer 3
@explain `ArrayDeque` circular array hai: `push`/`pop`/`peek` amortised O(1), bina synchronization ke aur bina per-node objects ke. `Stack` legacy hai (`Vector` extend karta hai, synchronized, aur index methods se LIFO tootta hai); uska Javadoc khud `Deque` recommend karta hai.
:::

::: quiz
@q `ArrayList` (default constructor) bhar jaane pe nayi capacity kitni rakhta hai?
@options
- Purani capacity + 1
- Purani capacity ka ~1.5 guna (`old + (old >> 1)`)
- Purani capacity ka 2 guna
- Hamesha 10 zyada
@answer 2
@explain `ArrayList.grow` preferred growth `oldCapacity >> 1` rakhta hai, yaani 10 → 15 → 22 → 33. `Vector` default mein 2 guna badhta hai. Constant factor se growth ki wajah se end pe add amortised O(1) hai.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QSet {
    public static void main(String[] args) {
        Set<String> s = new LinkedHashSet<>(List.of("b", "a", "c"));
        s.add("b");
        s.add("d");
        System.out.println(s);
    }
}
```
@options
- [a, b, c, d]
- [b, a, c, d]
- [a, c, b, d]
- Order unspecified hai
@answer 2
@explain LinkedHashSet insertion order rakhta hai, aur pehle se maujood element dobara add karne pe uski position nahi badalti. Toh `b` pehle hi rahega aur `d` end mein judega.
:::

::: quiz
@q Inme se kaunsa map `null` key allow karta hai?
@options
- `TreeMap` (natural ordering)
- `ConcurrentHashMap`
- `Hashtable`
- `HashMap`
@answer 4
@explain HashMap ek null key leta hai (uska hash 0 maana jaata hai). TreeMap natural ordering mein null compare nahi kar sakta (NPE), aur Hashtable/ConcurrentHashMap null key aur null value dono reject karte hain.
:::

::: quiz
@q `PriorityQueue` mein n elements hain. `pq.remove(someObject)` ki time complexity kya hai?
@options
- O(1)
- O(log n)
- O(n)
- O(n log n)
@answer 3
@explain Heap mein kisi arbitrary element ko dhoondhne ka shortcut nahi, linear search chahiye (O(n)); mil jaane ke baad hatana O(log n) hai. Sirf head wale operations (`poll`, `remove()`) O(log n) hain, aur `peek` O(1).
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QView {
    public static void main(String[] args) {
        List<String> src = new ArrayList<>(List.of("a", "b"));
        List<String> ro = Collections.unmodifiableList(src);
        List<String> copy = List.copyOf(src);
        src.add("c");
        System.out.println(ro.size() + " " + copy.size());
    }
}
```
@options
- 2 2
- 3 3
- 3 2
- UnsupportedOperationException
@answer 3
@explain `Collections.unmodifiableList` sirf ek read-only view hai, toh source mein juda `c` usme dikhta hai (size 3). `List.copyOf` ne us waqt ki independent copy bana li thi (size 2). `src.add` legal hai kyunki `src` khud ek normal ArrayList hai.
:::

::: quiz
@q Java 21 ka `SequencedCollection` inme se kaun implement NAHI karta?
@options
- `ArrayList`
- `ArrayDeque`
- `HashSet`
- `TreeSet`
@answer 3
@explain HashSet ka koi defined encounter order nahi, toh wo sequenced nahi hai. `List` aur `Deque` seedhe `SequencedCollection` extend karte hain, aur `TreeSet` `SortedSet` ke through `SequencedSet` hai. `LinkedHashSet` bhi `SequencedSet` hai.
:::

::: quiz
@q Khaali `ArrayDeque` pe `poll()` aur `remove()` call karne pe kya hota hai?
@options
- Dono `null` lautate hain
- Dono `NoSuchElementException` phenkte hain
- `poll()` `null` lautata hai, `remove()` `NoSuchElementException` phenkta hai
- `poll()` exception phenkta hai, `remove()` `null` lautata hai
@answer 3
@explain Queue ke har operation ke do roop hain: `offer`/`poll`/`peek` special value (`false`/`null`) lautate hain, `add`/`remove`/`element` exception phenkte hain. Isiliye ArrayDeque null elements nahi leta: `poll()` ka `null` sirf "khaali" ka matlab de.
:::

::: quiz
@q `List<Integer> list = new ArrayList<>(List.of(5, 6, 7)); list.remove(1);` ke baad list kya hai?
@options
- [6, 7]
- [5, 7]
- [5, 6]
- Compile error: ambiguous
@answer 2
@explain `remove(1)` overload resolution ke pehle phase mein hi bina boxing `remove(int index)` se match ho jaata hai, toh index 1 (value 6) hatta hai. Value hatani ho toh `list.remove(Integer.valueOf(1))`.
:::
