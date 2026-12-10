# LinkedHashMap, TreeMap & ConcurrentHashMap internals

[Chapter 7](#/topic/java-07) mein tumne `HashMap` ko andar se dekha: buckets, `hash()` spreading, resize ka lo/hi split aur treeify. Interview mein uske turant baad teen classes aati hain. **`LinkedHashMap`**: HashMap + saari entries ke through ek doubly linked list, jisse order aur 10 line ka LRU cache milta hai. **`TreeMap`**: hashing hai hi nahi, poora map ek red-black tree hai, aur asli taaqat `NavigableMap` API hai. **`ConcurrentHashMap`** (CHM): HashMap jaisa table, par CAS, per-bin locks, milke resize karne wale threads aur LongAdder-style counting ke saath. CHM ka *use* (atomic methods, `merge`, weakly consistent iteration ka demo) [Multithreading chapter 9](#/topic/mt-09) mein hai aur CAS ka basic [chapter 5](#/topic/mt-05) mein; yahan focus engine pe hai. Implementation details JDK 25 ke source (`src.zip`) se mila ke likhe hain, aur names wahi hain jo source mein hain.

## LinkedHashMap: HashMap ke upar ek doubly linked list

### Andar kya hai

`LinkedHashMap<K,V> extends HashMap<K,V> implements SequencedMap<K,V>`. Lookup ka saara kaam (hash, bucket, `equals`, resize, treeify) parent `HashMap` karta hai. LinkedHashMap bas ek cheez jodta hai: har entry pe do extra pointers.

```java nocheck
// java.util.LinkedHashMap (JDK 25), trimmed
static class Entry<K,V> extends HashMap.Node<K,V> {
    Entry<K,V> before, after;              // doubly linked list through ALL entries
}
transient LinkedHashMap.Entry<K,V> head;   // the eldest entry
transient LinkedHashMap.Entry<K,V> tail;   // the youngest entry
final boolean accessOrder;                 // false = insertion order, true = access order
```

Matlab har entry ek saath do lists mein hai:

- **Bucket chain** (`next`, HashMap se mila): "is key ko dhoondho" ke liye.
- **`before`/`after` list**: "saari entries kis order mein ghoomein" ke liye. `head` sabse purani entry hai, `tail` sabse nayi.

```mermaid
flowchart LR
    subgraph buckets["HashMap table"]
        B0["bin 0"] --> A["a=1"]
        B2["bin 2"] --> B["b=2"]
        B -->|next| C["c=3"]
    end
    HD([head]) -.-> A
    A -.->|after| B
    B -.->|after| C
    C -.-> TL([tail])
```

Yahan `a`, `b`, `c` isi order mein daale gaye. `b` aur `c` ek hi bucket mein hain (solid arrow, lookup ke liye), aur dotted arrows insertion order wali list hain (iteration ke liye).

Ek mazedaar detail: `HashMap.TreeNode` (treeified bucket ka node) `LinkedHashMap.Entry` ko extend karta hai. Isliye LinkedHashMap ka koi bucket tree ban jaaye toh bhi uske nodes order wali list mein rehte hain (aur plain HashMap ke tree nodes bhi `before`/`after` fields saath dhote hain).

### HashMap ke hooks: Template Method ka asli example

LinkedHashMap HashMap ka `put`/`remove` code copy nahi karta. HashMap mein kuch package-private methods hain jo LinkedHashMap override karta hai:

| HashMap mein | Kab call hota hai | LinkedHashMap kya karta hai |
|---|---|---|
| `newNode(...)` | Nayi entry banate waqt | `LinkedHashMap.Entry` banata hai aur `linkNodeAtEnd` se list ke end pe jodta hai |
| `afterNodeAccess(e)` | Existing key pe `put`, `compute`, `merge` waghera | `accessOrder` true ho toh node ko `tail` pe le jaata hai |
| `afterNodeInsertion(evict)` | Nayi key judne ke baad | `removeEldestEntry(head)` poochhta hai; `true` mila toh `head` hata deta hai |
| `afterNodeRemoval(e)` | Entry hatne ke baad | Node ko list se unlink karta hai |

HashMap mein teeno `afterNode*` methods khaali hain (`{ }`), source comment: "Callbacks to allow LinkedHashMap post-actions". LinkedHashMap `get` bhi override karta hai taaki `accessOrder` true ho toh `afterNodeAccess` chale. Algorithm ka dhaancha parent mein, chhote steps subclass mein: [Template Method pattern](#/topic/lld-10), seedha JDK ke andar. Har hook O(1) pointer changes hai, toh operations O(1) average hi rehte hain.

### Insertion order vs access order

Default constructor **insertion order** deta hai: entry ki position tab tay hoti hai jab key pehli baar aayi. Existing key pe dobara `put` sirf value badalta hai, position nahi.

Teen-argument constructor `new LinkedHashMap<>(16, 0.75f, true)` **access order** deta hai: list least-recently-accessed se most-recently-accessed tak chalti hai. Kaunsa operation "access" ginta hai, ye Javadoc exactly batata hai:

- **Access hai**: `get`, `getOrDefault`, `put`, `putIfAbsent`, `compute`, `computeIfAbsent`, `computeIfPresent`, `merge` (agar operation ke baad entry maujood ho). `replace` tabhi jab value sach mein replace hui. `putAll` har mapping ke liye ek access.
- **Access nahi hai**: `containsKey`, `containsValue`, aur `keySet()`/`values()`/`entrySet()` views pe kuch bhi, iteration samet.

Ek line jo interview mein bahut kaam aati hai, seedhe Javadoc se: *"In access-ordered linked hash maps, merely querying the map with `get` is a structural modification."* `get` node ko khiskaata hai aur `modCount` badhata hai. Do nateeje:

1. Access-order map pe iterate karte hue `get` kiya toh `ConcurrentModificationException` (Trap 2).
2. Access-order map pe **sirf reads** bhi asal mein writes hain. "Bas padh hi toh rahe hain, threads ke beech share kar do" wala argument yahan nahi chalta; bina lock ke linked list bigad sakti hai.

```java
import java.util.*;

public class LhmOrderDemo {
    public static void main(String[] args) {
        Map<String, Integer> insertion = new LinkedHashMap<>();             // default: insertion order
        Map<String, Integer> access = new LinkedHashMap<>(16, 0.75f, true); // accessOrder = true
        for (Map<String, Integer> m : List.of(insertion, access)) {
            m.put("a", 1);
            m.put("b", 2);
            m.put("c", 3);
            m.get("a");                 // an access
            m.put("b", 20);             // update of an existing key: also an access
            m.containsKey("c");         // NOT an access
        }
        System.out.println("insertion: " + insertion);   // {a=1, b=20, c=3}
        System.out.println("access:    " + access);      // {c=3, a=1, b=20}

        LinkedHashMap<String, Integer> seq = new LinkedHashMap<>();
        seq.put("x", 1);
        seq.put("y", 2);
        seq.put("z", 3);
        seq.putFirst("z", 30);          // existing key: moved to the front, value replaced
        seq.putLast("w", 4);            // new key: appended at the end
        seq.putFirst("v", 0);           // new key: inserted at the front
        System.out.println(seq);                                         // {v=0, z=30, x=1, y=2, w=4}
        System.out.println(seq.firstEntry() + " " + seq.lastEntry());    // v=0 w=4
        System.out.println(seq.pollFirstEntry() + " " + seq);            // v=0 {z=30, x=1, y=2, w=4}
        System.out.println(seq.reversed());                              // {w=4, y=2, x=1, z=30}
    }
}
```

### `removeEldestEntry`: 10 line ka LRU cache

`afterNodeInsertion` har nayi key ke baad `removeEldestEntry(head)` call karta hai. Default implementation `false` lautata hai (kuch mat hatao). Override karke `true` lautao toh map khud `head` hata deta hai, yaani sabse purani entry, ya access order mein **least recently used** entry. Access order + ye override = LRU cache:

```java
import java.util.*;

public class LruCache<K, V> extends LinkedHashMap<K, V> {
    private final int capacity;

    public LruCache(int capacity) {
        super(16, 0.75f, true);                    // access order: get() moves the entry to the tail
        this.capacity = capacity;
    }

    @Override
    protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        return size() > capacity;                  // asked after every insertion of a NEW key
    }

    public static void main(String[] args) {
        LruCache<String, String> cache = new LruCache<>(3);
        cache.put("u1", "Asha");
        cache.put("u2", "Bilal");
        cache.put("u3", "Chen");
        cache.get("u1");                           // u1 is now the most recently used
        cache.put("u4", "Dev");                    // evicts u2 (head = least recently used)
        System.out.println(cache);                 // {u3=Chen, u1=Asha, u4=Dev}
        cache.computeIfAbsent("u5", k -> "Esha");  // insertions via compute/merge also trigger eviction
        System.out.println(cache.keySet());        // [u1, u4, u5]
    }
}
```

Chhote par important points:

- Ye check sirf **nayi key** judne pe hota hai, existing key ke update pe nahi. Javadoc `put` aur `putAll` ka naam leta hai; JDK 25 ka code `computeIfAbsent`, `compute` aur `merge` ke insert path pe bhi `afterNodeInsertion` call karta hai, aur upar `u5` ne isi raaste `u3` ko evict karwaya.
- Map khaali tha aur pehli entry daali, tab bhi ye call hota hai; tab `eldest` wahi nayi entry hai.
- Javadoc ke mutabik method ke andar map ko khud modify karna allowed hai, par tab `false` lautana zaroori hai.
- Thread-safe nahi hai. Threads ke beech `Collections.synchronizedMap(new LruCache<>(n))` (har `get` bhi lock leta hai, jo zaroori hai kyunki `get` likhta hai), ya production mein Caffeine jaisi library. "LRU khud banao" (HashMap + apni DLL) wala version [DSA design topic](#/topic/dsa-27) mein hai.

::: interview
"LRU cache kaise banaoge?" pe pehle bolo: "Java ka `LinkedHashMap` access-order mode mein HashMap + doubly linked list hi hai. `get` entry ko tail pe le jaata hai, aur `removeEldestEntry` override karke `size() > capacity` pe head evict hota hai. Sab O(1)." Phir poochho ki library chalegi ya DLL khud likhna hai.
:::

### Java 21 `SequencedMap`: `putFirst`, `putLast` aur saathi

Java 21 se LinkedHashMap `SequencedMap` implement karta hai (overview [chapter 6](#/topic/java-06) mein). Internals ke level pe:

- `putFirst(k, v)`/`putLast(k, v)` ek `putMode` field (`PUT_FIRST`/`PUT_LAST`) set karke normal `put` hi call karte hain (`finally` mein wapas `PUT_NORM`). Nayi key ho toh `linkNodeAtEnd` `putMode` dekh ke node `head` ya `tail` pe jodta hai; key pehle se ho toh value replace hoti hai aur `afterNodeAccess` node ko front ya end pe **relocate** karta hai. Insertion-order map pe bhi chalta hai.
- Javadoc: explicit-positioning methods (`putFirst`, `lastEntry` ...) "do not generate entry accesses", toh access-order map mein bhi `putFirst` entry ko aage hi rakhta hai.
- `firstEntry()`/`lastEntry()`/`pollFirstEntry()` unmodifiable snapshots lautate hain; `reversed()` live view hai.

Ek jaal: `putFirst` + `removeEldestEntry`. Nayi key `head` pe judi, aur `head` hi "eldest" hai. Capacity bhari ho toh wahi entry turant evict ho jaati hai jo abhi daali (Trap 3).

### Cost: HashMap se kitna mehenga?

- **Memory**: har entry pe do extra references. Maine JDK 25 (compressed oops) pe 20 lakh `Integer` entries wale pre-sized maps ka heap naapa (keys/values chhod ke, table samet): `HashMap` ~41 bytes/entry, `LinkedHashMap` ~49, `TreeMap` ~40.
- **put/remove**: wahi O(1) average, bas kuch extra pointer writes; Javadoc: "just slightly below that of HashMap".
- **Iteration ulta tez ho sakti hai**: HashMap poora table scan karta hai (capacity ke proportional), LinkedHashMap sirf list (size ke proportional). `containsValue` bhi list pe chalta hai.

Rule: order chahiye (insertion order, dedupe-but-keep-order, LRU) toh LinkedHashMap, warna HashMap. Size pehle se pata ho toh `LinkedHashMap.newLinkedHashMap(n)` (Java 19) itni capacity deta hai ki n entries bina resize ke aa jaayein.

## TreeMap: red-black tree pe bani sorted map

### Node aur fields

TreeMap mein na hashing hai, na array. Poora map ek **red-black tree** hai, yaani self-balancing BST:

```java nocheck
// java.util.TreeMap (JDK 25), trimmed
private final Comparator<? super K> comparator;   // null = natural ordering (Comparable)
private transient Entry<K,V> root;
private transient int size = 0;

private static final boolean RED   = false;
private static final boolean BLACK = true;

static final class Entry<K,V> implements Map.Entry<K,V> {
    K key;
    V value;
    Entry<K,V> left;
    Entry<K,V> right;
    Entry<K,V> parent;
    boolean color = BLACK;
}
```

`parent` pointer se in-order successor (agli badi key) bina stack ke mil jaata hai, isliye poora iteration O(n) hai.

### Red-black tree ke paanch rules

Plain BST sorted input pe linked list ban jaata hai (height n). Red-black tree har node pe ek colour rakhta hai aur ye paanch rules hamesha sach rakhta hai:

1. Har node ya red hai ya black.
2. Root black hai.
3. Saare `null` children (leaves, jinhe "NIL" kehte hain) black maane jaate hain.
4. Red node ke dono children black hain. Matlab kisi bhi path pe do red lagataar nahi.
5. Kisi bhi node se uske neeche ke har `null` leaf tak, har path pe black nodes ki ginti same hai ("black-height").

Rule 4 aur 5 milke kehte hain ki sabse lamba path (red-black-red-black...) sabse chhote path (sirf black) ka zyada se zyada double hai. Isse height ≤ 2·log2(n + 1), aur `get`/`put`/`remove` **guaranteed** O(log n) ho jaate hain, worst case mein bhi, sirf average mein nahi. AVL se comparison aur BST basics [DSA BST topic](#/topic/dsa-13) mein hain.

**Insert ke baad balance kaise wapas aata hai** (high level; code yaad karne ki zaroorat nahi):

- Pehle normal BST insert. Naya node **red** rangta hai (`fixAfterInsertion` ki pehli line `x.color = RED`), kyunki red node black-height nahi badalta, sirf rule 4 tod sakta hai.
- Parent black hai: kuch nahi karna.
- Parent red hai aur "uncle" (parent ka sibling) bhi red: **recolour**. Parent aur uncle black, grandparent red, aur problem do level upar chali jaati hai.
- Parent red hai aur uncle black: ek ya do **rotations** + recolour, aur fix wahin khatam.
- Aakhir mein root ko black kar do.

**Rotation** ek O(1) pointer rearrangement hai jo sorted (in-order) order nahi badalta, sirf shape badalta hai. Neeche `rotateLeft(x)`: `y` upar aata hai, `x` uska left child banta hai, aur `y` ka purana left subtree `b` ab `x` ka right subtree hai. In-order dono taraf `a, x, b, y, c` hi hai.

```mermaid
flowchart TB
    subgraph pre["Pehle"]
        X1((x)) --> A1[a]
        X1 --> Y1((y))
        Y1 --> B1[b]
        Y1 --> C1[c]
    end
    subgraph post["rotateLeft x ke baad"]
        Y2((y)) --> X2((x))
        Y2 --> C2[c]
        X2 --> A2[a]
        X2 --> B2[b]
    end
```

Ek insert mein zyada se zyada 2 rotations, ek delete mein zyada se zyada 3; recolouring O(log n) level upar ja sakti hai. Javadoc ke mutabik algorithms Cormen, Leiserson, Rivest (*Introduction to Algorithms*) se adapt kiye gaye hain. HashMap ke tree buckets aur CHM ke `TreeBin` bhi red-black trees hain.

### Ordering: `Comparable` ya `Comparator`

Har comparison ek hi method se hota hai:

```java nocheck
// java.util.TreeMap.compare (JDK 25)
final int compare(Object k1, Object k2) {
    return comparator==null ? ((Comparable<? super K>)k1).compareTo((K)k2)
        : comparator.compare((K)k1, (K)k2);
}
```

Isse teen rules nikalte hain jo interview mein pakde jaate hain:

- **`compare(a, b) == 0` hi equality hai.** TreeMap `equals` aur `hashCode` kabhi call nahi karta. Comparator jinhe 0 bole, wo TreeMap ke liye ek hi key hain.
- **Same key pe `put` sirf value badalta hai, key object nahi.** Purana key object tree mein bana rehta hai. Case-insensitive map mein `"Content-Type"` ke baad `"content-type"` daalo toh key `"Content-Type"` hi rahegi.
- **Pehla `put` bhi compare karta hai.** Khaali map mein bhi `compare(key, key)` chalta hai (source comment: "type (and possibly null) check"). Toh non-Comparable key (bina comparator ke) pehle hi `put` pe `ClassCastException` deti hai, aur natural ordering mein `null` key `NullPointerException`.

Ordering ko `equals` se consistent kyun rakhna chahiye (aur `BigDecimal("1.0")` vs `"1.00"`), [chapter 3](#/topic/java-03) mein hai. TreeMap ka Javadoc saaf kehta hai: inconsistent ordering ke saath behaviour "well-defined" hai, bas wo `Map` ka general contract follow nahi karta; neeche `equals` symmetric bhi nahi raha. Comparators banane ke tareeke [chapter 9](#/topic/java-09) mein hain.

```java
import java.util.*;

public class TreeOrderDemo {
    static class Point { int x, y; Point(int x, int y) { this.x = x; this.y = y; } }   // not Comparable

    public static void main(String[] args) {
        TreeMap<String, Integer> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        headers.put("Content-Type", 1);
        headers.put("content-type", 2);                       // compare == 0: same key for TreeMap
        System.out.println(headers);                          // {Content-Type=2} : value replaced, OLD key kept
        System.out.println(headers.get("CONTENT-TYPE"));      // 2

        Map<String, Integer> hash = new HashMap<>(Map.of("content-type", 2));
        System.out.println(headers.equals(hash) + " " + hash.equals(headers));   // false true

        try {
            new TreeMap<Point, String>().put(new Point(1, 2), "p");   // even the FIRST put compares
        } catch (ClassCastException e) {
            System.out.println("ClassCastException");
        }
        try {
            new TreeMap<String, Integer>().put(null, 1);              // natural ordering: no null keys
        } catch (NullPointerException e) {
            System.out.println("NPE for null key");
        }
        TreeMap<String, Integer> nullable = new TreeMap<>(Comparator.nullsFirst(Comparator.naturalOrder()));
        nullable.put("b", 2);
        nullable.put(null, 0);
        nullable.put("a", null);                              // null values are always fine
        System.out.println(nullable);                         // {null=0, a=null, b=2}
        System.out.println(nullable.firstKey());              // null
    }
}
```

`headers.equals(hash)` `false` kyunki `AbstractMap.equals` `headers` ki key `"Content-Type"` ko `hash.get(...)` mein dhoondhta hai, aur HashMap case-sensitive hai. Ulta, `hash.equals(headers)` `"content-type"` ko TreeMap mein dhoondhta hai, jo case-insensitive hai, toh `true`. Contract tootne ka matlab yahi hai.

### Complexity

| Operation | Cost | Note |
|---|---|---|
| `get`, `put`, `remove`, `containsKey` | O(log n) guaranteed | Javadoc: "guaranteed log(n) time cost" |
| `firstKey`, `floorKey`, `ceilingKey`, `pollFirstEntry` ... | O(log n) | Ek root-to-leaf walk |
| `size()` | O(1) | Ek field |
| Poora iteration | O(n) | Successor `parent` pointers se |
| `containsValue` | O(n) | Values sorted nahi hain |
| `headMap` / `tailMap` / `subMap` banana | O(1) | Sirf ek view object |
| Range view ka `size()` | O(k) | View entries gin ke batata hai (map na badle tab tak cache rakhta hai) |

Matlab "is range mein kitni keys hain" TreeMap O(log n) mein nahi bata sakta (nodes subtree size nahi rakhte); range count/rank ke liye Fenwick ya segment tree chahiye ([DSA Advanced](#/topic/dsa-26)).

### `NavigableMap` API: floor se subMap tak

TreeMap `NavigableMap` hai (jo `SortedMap` aur `SequencedMap` ko extend karta hai). Methods ki list [DSA BST topic](#/topic/dsa-13) ke table mein hai; yahan teen baatein jo wahan nahi:

- Har `...Key` method ka ek `...Entry` jodidaar hai (`floorEntry`, `ceilingEntry`, `firstEntry`, `pollFirstEntry`). Ye entries **snapshot** hain (`AbstractMap.SimpleImmutableEntry`), toh `setValue` `UnsupportedOperationException` deta hai. `entrySet()` pe iterate karke mili entries pe `setValue` chalta hai (Trap 5).
- `headMap`, `tailMap`, `subMap`, `descendingMap` **live views** hain, copies nahi. Map badla toh view mein dikhega, aur view mein likha toh map mein jaayega. View ki range ke bahar key daali toh `IllegalArgumentException: key out of range`.
- Bounds ke defaults yaad rakho: `headMap(to)` exclusive, `tailMap(from)` inclusive, `subMap(from, to)` = `[from, to)`. Boolean wale overloads (`headMap(to, true)`, `subMap(from, true, to, false)`) se khud chuno.

```java
import java.util.*;

public class NavigableDemo {
    record Range(long end, String country) {}

    public static void main(String[] args) {
        // 1. Versioned config: which value was active at time t?  -> floorEntry
        TreeMap<Integer, String> limitHistory = new TreeMap<>();
        limitHistory.put(100, "limit=50");
        limitHistory.put(250, "limit=80");
        limitHistory.put(400, "limit=60");
        System.out.println(limitHistory.floorEntry(300));     // 250=limit=80
        System.out.println(limitHistory.floorEntry(99));      // null : nothing was active before t=100
        System.out.println(limitHistory.higherKey(250));      // 400  : next change strictly after 250

        // 2. IP-range lookup: start -> (end, country). floorEntry + one bounds check
        TreeMap<Long, Range> ipRanges = new TreeMap<>();
        ipRanges.put(1000L, new Range(1999L, "IN"));
        ipRanges.put(5000L, new Range(5999L, "SG"));
        for (long ip : new long[] {1500L, 3000L, 5999L}) {
            Map.Entry<Long, Range> e = ipRanges.floorEntry(ip);
            String hit = (e != null && ip <= e.getValue().end()) ? e.getValue().country() : "unknown";
            System.out.print(ip + "->" + hit + " ");
        }
        System.out.println();                                  // 1500->IN 3000->unknown 5999->SG

        // 3. Range views (score -> name; assume unique scores here)
        TreeMap<Integer, String> scores = new TreeMap<>(Map.of(40, "Ravi", 55, "Asha", 70, "Kiran", 85, "Meera", 92, "Dev"));
        System.out.println(scores.headMap(70));                 // {40=Ravi, 55=Asha}  : keys < 70
        System.out.println(scores.headMap(70, true));           // {40=Ravi, 55=Asha, 70=Kiran}
        System.out.println(scores.tailMap(85));                 // {85=Meera, 92=Dev} : keys >= 85
        System.out.println(scores.subMap(55, true, 85, false)); // {55=Asha, 70=Kiran}
        System.out.println(scores.descendingMap());             // {92=Dev, 85=Meera, 70=Kiran, 55=Asha, 40=Ravi}
        System.out.println(scores.descendingMap().firstEntry()); // 92=Dev : the top scorer

        SortedMap<Integer, String> passed = scores.tailMap(50);
        scores.put(60, "Neha");                                // write to the map ...
        System.out.println(passed.keySet());                   // [55, 60, 70, 85, 92] : ... the view sees it

        // 4. Scheduler: run-at time -> job, always take the earliest
        TreeMap<Long, String> jobs = new TreeMap<>(Map.of(30L, "email", 10L, "backup", 20L, "report"));
        while (!jobs.isEmpty()) System.out.print(jobs.pollFirstEntry().getValue() + " ");
        System.out.println();                                  // backup report email
    }
}
```

Interview mein TreeMap ke signals: "time t pe ya usse pehle ka latest" (versioned config, time-based key-value store) aur range lookup (IP ranges, tax slabs) → `floorEntry`; online bookings jahan naya interval sirf do padosiyon se clash kar sakta hai ([DSA Intervals](#/topic/dsa-15)); sliding window ka min/max jab elements bahar bhi jaate hain (`TreeMap<value, count>` multiset); scheduler/leaderboard → `pollFirstEntry`, `descendingMap`. Threads ke beech sorted map chahiye toh `ConcurrentSkipListMap` ([mt-09](#/topic/mt-09)).

### Null rules

Natural ordering mein `null` key pe `put`, `get`, `containsKey` sab NPE dete hain (khaali map ke pehle `put` pe bhi). Null-safe comparator (`Comparator.nullsFirst(Comparator.naturalOrder())`) do toh null key chalti hai. `null` values hamesha allowed. Aur `putFirst`/`putLast` hamesha `UnsupportedOperationException`: position comparator tay karta hai, tum nahi.

## ConcurrentHashMap (Java 8+): andar ka engine

Source comment mein design goal likha hai: reads (`get`, iterators) poori tarah concurrent, updates ka contention kam se kam, aur memory HashMap jitni ya kam. Neeche ka har hissa isi se nikalta hai.

### Table, Node aur special nodes

```java nocheck
// java.util.concurrent.ConcurrentHashMap (JDK 25), trimmed
transient volatile Node<K,V>[] table;                // created lazily on first insert, power-of-two size
private transient volatile Node<K,V>[] nextTable;    // non-null only while resizing
private transient volatile long baseCount;           // element count when there is no contention
private transient volatile int sizeCtl;              // init / resize control
private transient volatile int transferIndex;        // next bin range to hand out during a resize
private transient volatile CounterCell[] counterCells;

static class Node<K,V> implements Map.Entry<K,V> {
    final int hash;
    final K key;
    volatile V val;                                  // volatile: lock-free readers see the latest value
    volatile Node<K,V> next;
}

static final int MOVED     = -1; // hash for forwarding nodes
static final int TREEBIN   = -2; // hash for roots of trees
static final int RESERVED  = -3; // hash for transient reservations
static final int HASH_BITS = 0x7fffffff; // usable bits of normal node hash
```

HashMap ke `Node` se farak: `val` aur `next` `volatile` hain. Hash `spread(h) = (h ^ (h >>> 16)) & HASH_BITS` se banta hai. XOR wala hissa HashMap jaisa hi hai ([chapter 7](#/topic/java-07)), aur `& HASH_BITS` sign bit hata deta hai, toh normal node ka hash hamesha ≥ 0. Negative hash special nodes ke liye reserved hain, jinke key aur value `null` hote hain:

| Special node | `hash` | Kaam |
|---|---|---|
| `ForwardingNode` | `MOVED` (-1) | Resize ke dauraan purane table ke bin mein: "ye bin `nextTable` mein shift ho chuka" |
| `TreeBin` | `TREEBIN` (-2) | Treeified bin ka head; andar red-black tree ka `root` aur nodes ki `first` list |
| `ReservationNode` | `RESERVED` (-3) | `computeIfAbsent`/`compute` khaali bin mein value banate waqt placeholder (lock ke saath) |

Lookup code ek hi check se sabko pehchaan leta hai: hash negative hai toh `e.find(h, key)` call karo, aur har special node apna `find` jaanta hai.

### Reads: `get` kabhi lock nahi leta

`table` field `volatile` hai, par [mt-03](#/topic/mt-03) yaad karo: volatile array ka *reference* volatile hota hai, uske *elements* nahi. Isliye CHM slots ko teen helpers se padhta-likhta hai:

```java nocheck
static final <K,V> Node<K,V> tabAt(Node<K,V>[] tab, int i) {
    return (Node<K,V>)U.getReferenceAcquire(tab, ((long)i << ASHIFT) + ABASE);
}
static final <K,V> boolean casTabAt(Node<K,V>[] tab, int i, Node<K,V> c, Node<K,V> v) {
    return U.compareAndSetReference(tab, ((long)i << ASHIFT) + ABASE, c, v);
}
static final <K,V> void setTabAt(Node<K,V>[] tab, int i, Node<K,V> v) {
    U.putReferenceRelease(tab, ((long)i << ASHIFT) + ABASE, v);
}
```

`U` yahan `jdk.internal.misc.Unsafe` hai. JDK 25 mein bhi CHM `VarHandle` nahi, ye internal `Unsafe` hi use karta hai; source comment ke mutabik bina extra indirection ke ye karne ka aur koi tareeka nahi. (Tumhare app code mein yahi kaam `VarHandle` ya `AtomicReferenceArray` karte hain, [mt-05](#/topic/mt-05).) `tabAt` acquire read hai aur `setTabAt` release write. `setTabAt` hamesha bin lock ke andar call hota hai, isliye release kaafi hai.

`get(key)` ka raasta:

1. `h = spread(key.hashCode())`. `key` null ho toh yahin NPE.
2. `e = tabAt(tab, (n - 1) & h)`. Null hai toh `null` return.
3. Pehla node hi match kare toh `e.val` return.
4. `e.hash < 0` hai toh special node: `e.find(h, key)`. `ForwardingNode` naye table mein dhoondhta hai, `TreeBin` tree mein.
5. Warna `next` chain pe chalo.

Kahin `synchronized`, CAS ya wait nahi. Javadoc ki guarantee: retrievals "most recently *completed* update operations" dikhate hain, aur kisi key ka update us `get` se happens-before rakhta hai jo updated value dekhe. Toh `put(k, obj)` ke baad doosre thread ko `get(k)` se `obj` mila, toh `obj` ke fields bhi poore initialised dikhenge.

### Writes: `putVal` step by step

```mermaid
flowchart TD
    S["put(k, v)"] --> N{"k ya v null?"}
    N -->|haan| NPE["NullPointerException"]
    N -->|nahi| T{"table bana hai?"}
    T -->|nahi| I["initTable: sizeCtl pe CAS"]
    I --> F
    T -->|haan| F{"f = tabAt(tab, i)"}
    F -->|khaali bin| CAS["casTabAt: naya Node, bina lock"]
    CAS -->|CAS haara| F
    F -->|ForwardingNode| H["helpTransfer: resize mein madad, phir retry"]
    H --> F
    F -->|list ya TreeBin| L["synchronized f: append ya putTreeVal"]
    L --> TR{"bin mein 8+ nodes?"}
    TR -->|haan| TBIN["treeifyBin, table 64 se chhota ho toh resize"]
    TR -->|nahi| AC["addCount: count badhao, zaroorat ho toh resize"]
    TBIN --> AC
    CAS -->|CAS jeeta| AC
```

1. **Lazy init**: table null hai toh `initTable()`. Jo thread `sizeCtl` ko CAS se `-1` kar de wahi table banata hai; baaki `Thread.yield()` karke intezaar karte hain.
2. **Khaali bin**: `casTabAt(tab, i, null, newNode)`, koi lock nahi (source comment: "no lock when adding to empty bin"). Source ke mutabik zyada tar `put` isi case mein aate hain. CAS haara toh loop dobara.
3. **`ForwardingNode` mila**: resize chal raha hai; `helpTransfer` se thread khud madad karta hai, phir naye table pe retry. (`putIfAbsent` ka ek fast path bhi hai: pehla node hi wahi key ho toh bina lock ke purani value lauta do.)
4. **Bhara hua bin**: `synchronized (f)`, jahan `f` bin ka pehla node hai. Lock ke baad re-check: `tabAt(tab, i) == f`? Nahi (beech mein resize ya delete hua) toh retry. Haan toh list pe chalo: key mili toh value badlo, warna end pe naya node; `TreeBin` hai toh `putTreeVal`. List 8 (`TREEIFY_THRESHOLD`) tak lambi thi toh `treeifyBin`.
5. **Count**: nayi key judi ho toh `addCount(1L, binCount)`, jo size badhata hai aur zaroorat ho toh resize shuru karta hai. Existing key ka update count nahi chhoota.

**Pehla node hi lock kyun?** Har bin ka alag lock object memory barbaad karta; pehla node already hai, toh uska monitor hi lock. Safe isliye ki naye nodes hamesha **end** pe judte hain: jo node ek baar pehla bana wo tab tak pehla rehta hai jab tak delete na ho ya resize bin ko invalid na kare, aur dono cases "lock ke baad re-check" pakad leta hai.

**Contention kitna hota hai?** Source comment ka hisaab: random hashes aur 0.75 load factor pe bin sizes Poisson distribution (parameter ~0.5) follow karte hain: ~61% bins khaali, ~30% mein ek node, ~8% mein do. Do threads alag alag keys pe likh rahe hon toh lock contention ki probability lagbhag `1 / (8 × elements)` hai. Matlab per-bin locking practice mein lagbhag contention-free hai.

### Demo: lock bin ka hai, key ka nahi

```java
import java.util.concurrent.*;

public class BinLockDemo {
    static final long START = System.nanoTime();

    static void log(String msg) {
        System.out.printf("%4d ms  %s%n", (System.nanoTime() - START) / 1_000_000, msg);
    }

    public static void main(String[] args) throws Exception {
        ConcurrentHashMap<Integer, String> map = new ConcurrentHashMap<>();   // table of 16 bins
        map.put(1, "v1");                    // Integer 1  -> bin 1
        map.put(2, "v2");                    // Integer 2  -> bin 2
                                             // Integer 17 -> bin 1 as well (17 & 15 == 1)

        CountDownLatch insideCompute = new CountDownLatch(1);
        Thread slow = new Thread(() -> map.compute(1, (k, old) -> {
            insideCompute.countDown();
            try { Thread.sleep(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return old + "-updated";         // the remapping function runs while holding bin 1's lock
        }));
        slow.start();
        insideCompute.await();
        log("compute(1) is holding the lock of bin 1");

        log("get(1)     = " + map.get(1));  // reads never lock: old value, immediately
        map.put(2, "v2b");
        log("put(2)     done (bin 2, different lock)");
        map.put(17, "v17");                  // same bin as key 1: waits for that lock
        log("put(17)    done (bin 1, had to wait)");
        slow.join();
        log("get(1)     = " + map.get(1));
    }
}
```

Sample output (milliseconds machine ke hisaab se thode badlenge; teen runs mein pattern same raha):

```text
   1 ms  compute(1) is holding the lock of bin 1
   7 ms  get(1)     = v1
   7 ms  put(2)     done (bin 2, different lock)
1007 ms  put(17)    done (bin 1, had to wait)
1007 ms  get(1)     = v1-updated
```

`compute` ka remapping function bin ka lock pakad ke chalta hai. `get(1)` lock-free hai, isliye purani value `v1` turant mil gayi. Key 2 alag bin mein hai, uska `put` turant hua. Key 17 bilkul **alag key** hai, par 16-bin table mein `17 & 15 == 1`, wahi bin; uska `put` poora ek second ruka. Production mein yahi "ajeeb" latency ka source hai: ek slow `computeIfAbsent` (jiske andar DB call ho) ne us bin ki saari keys ke writes rok diye. Isliye mt-09 ka rule: compute functions chhote aur pure rakho.

### Resize: `ForwardingNode` aur milke transfer

HashMap mein resize ek thread karta hai. CHM mein jo bhi thread resize hota dekhe, wo madad karta hai:

1. **Trigger**: `addCount` ke baad count `sizeCtl` (threshold, `0.75 × n`) tak pahuncha. Ek thread `sizeCtl` ko CAS se negative karta hai, `2n` size ka `nextTable` banata hai aur `transferIndex = n` set karta hai.
2. **Kaam baanto**: table **stripes** mein baanta jaata hai. Har thread `transferIndex` pe CAS karke ek range claim karta hai: `stride = max(16, (n / 8) / NCPU)` bins (multi-core pe), end (index `n - 1`) se shuru karke neeche ki taraf.
3. **Har bin**: khaali hai toh uspe CAS se ek `ForwardingNode` daal do, taaki koi purane table mein insert na kar sake. Bhara hai toh pehle node pe `synchronized`, list ko `hash & n` se do hisson mein baanto: **lo** (naye table mein bhi index `i`) aur **hi** (index `i + n`), bilkul HashMap jaisa split ([chapter 7](#/topic/java-07)). Dono naye table mein `setTabAt`, aur purane bin mein `ForwardingNode`.
4. **Doosre threads**: `put` ko `ForwardingNode` mila toh `helpTransfer` (`sizeCtl` mein helper count +1) aur wo bhi stripes uthata hai. `get` ko mila toh `ForwardingNode.find` seedha `nextTable` mein dhoondh leta hai, bina ruke.
5. **Finish**: aakhri thread ek baar poore table ko dobara sweep karta hai, phir `table = nextTab` aur `sizeCtl = (n << 1) - (n >>> 1)`, yaani naye size ka 0.75.

Ek subtle choice: transfer purane nodes ke `next` pointers **badalta nahi**, copies banata hai (list ka aakhri hissa jo poora ek hi taraf jaa raha ho, wo reuse hota hai; source ke mutabik average mein ~1/6 nodes hi clone hote hain). Wajah: koi reader shayad abhi purane bin ki chain pe chal raha ho; `next` badalte toh wo bhatak jaata.

`sizeCtl` ek `int` mein poori state rakhta hai:

| `sizeCtl` | Matlab |
|---|---|
| `0` | Table abhi nahi bana; default size (16) se banega |
| `> 0`, table abhi null | Table is size se banega (constructor ne set kiya) |
| `-1` | Koi thread abhi table bana raha hai |
| Koi aur negative value | Resize chal raha hai: upar ke 16 bits mein table size se bana "resize stamp", neeche ke bits mein (1 + resize kar rahe threads) |
| `> 0`, table ban chuka | Agla resize threshold (`0.75 × n`) |

### Counting: `baseCount` + `CounterCell[]`

`size()` ke liye ek `AtomicLong` hota toh har `put` usi ek variable pe CAS karta: wahi contention jo per-bin locks ne bachaya tha, wapas aa jaata. Isliye CHM count ko [LongAdder](#/topic/mt-05) ki tarah baantta hai (source comment: "a specialization of LongAdder"):

- `addCount` pehle `baseCount` pe CAS try karta hai. Contention nahi hai toh kaam khatam.
- CAS fail hua (yaani koi aur thread bhi likh raha tha) toh `counterCells` table banti hai (size 2). Har thread `ThreadLocalRandom.getProbe()` se apna cell chunta hai aur usi pe CAS karta hai. Wahan bhi takraav ho toh `fullAddCount` cells ko double karta hai, CPUs ki ginti tak.
- `CounterCell` `@Contended` hai: har cell alag cache line pe, false sharing nahi.
- `size()` = `sumCount()` = `baseCount` + saare cells ka sum, `int` mein clamp (transient negative ho toh 0). `mappingCount()` wahi sum `long` mein deta hai. `isEmpty()` = `sumCount() <= 0`.

Sum padhte waqt koi lock nahi, toh concurrent updates ke beech ye **estimate** hai; updates ruk gaye (threads join ho gaye) toh exact. LongAdder seedha kyun nahi? Source ke mutabik CHM ko uski andar wali contention-sensing chahiye thi, taaki contended path pe resize threshold bhi kam baar padhna pade.

### `TreeBin`: jab ek bin bahut bhar jaaye

Bure `hashCode` (ya hash-flooding attack) mein ek bin mein bahut keys aa sakti hain, aur list walk O(n) ho jaata hai. CHM bhi HashMap ki tarah aise bin ko red-black tree bana deta hai:

- Bin ki list 8 (`TREEIFY_THRESHOLD`) tak pahunchi aur table kam se kam 64 (`MIN_TREEIFY_CAPACITY`) ka hai, toh `treeifyBin` list ko `TreeNode`s ke tree mein badalta hai. Table 64 se chhota hai toh tree ki jagah **resize** hota hai, kyunki zyada bins mein collisions khud ghat jaate hain. Resize ke split mein koi hissa 6 (`UNTREEIFY_THRESHOLD`) ya kam nodes ka bacha toh wapas list.
- Tree pehle hash se order hota hai; hash barabar ho aur keys `Comparable` hon toh `compareTo` se; warna class aur `System.identityHashCode` se tie-break. Matlab collision-heavy keys `Comparable` implement karein toh lookup O(log n) rehta hai.

HashMap se farak: HashMap tree ka root seedha table slot mein rakhta hai. CHM ke slot mein ek **`TreeBin`** wrapper baithta hai jo sirf `root` aur `first` (nodes ki linked list) pakadta hai. Wajah: bin ka pehla node hi lock hai, aur rotations mein root badal sakta hai; lock object stable chahiye.

Readers lock-free hain, par rotation ke beech tree pe chalna unsafe hai. Isliye TreeBin ke paas ek chhota "parasitic" read-write lock hai (`lockState`: `WRITER`, `WAITER`, `READER`). Writer (jo bin ka `synchronized` already pakde hai) restructure se pehle chal rahe readers ka wait karta hai. Reader **kabhi block nahi hota**: writer active ho toh wo `first` se `next` list pe linear chal leta hai.

### Null kyun nahi, aur iteration kaisi hai

Null keys/values na lene ka asli reason ambiguity hai: `get` ne `null` diya toh "key nahi hai" ya "key `null` pe mapped hai"? Concurrent map mein `containsKey` aur `get` ke beech doosra thread map badal sakta hai, toh ye farak pata hi nahi chal sakta (poori discussion [mt-09](#/topic/mt-09) mein). Code mein ye `putVal` ki pehli line pe enforce hota hai, aur `get(null)` mein `key.hashCode()` hi NPE de deta hai. Saath mein, `null` key/value fields special nodes ki pehchaan ka hissa bhi hain.

Iterators **weakly consistent** hain: andar ek `Traverser` table pe chalta hai aur `ForwardingNode` mile toh naye table mein jump karta hai (ek chhota `TableStack` rakhta hai taaki koi bin skip ya repeat na ho). Definition (`java.util.concurrent` package docs): kabhi CME nahi; jo elements iterator banne ke waqt the wo exactly ek baar milenge; baad ke changes "may (but are not guaranteed to)" dikhein. Demo mt-09 mein hai.

### Constructor ke chhote surprises

- `new ConcurrentHashMap<>(16)` ka matlab "16 **elements** bina resize ke" hai, "16 buckets" nahi: `1 + 16 / 0.75 = 22`, agla power of two **32**. Reflection se check kiya: `new HashMap<>(16)` ka table 16, `new ConcurrentHashMap<>(16)` ka 32.
- `loadFactor` argument sirf initial size nikaalne mein use hota hai; uske baad threshold hamesha 0.75 (`n - (n >>> 2)`).
- `concurrencyLevel` (teen-argument constructor) ab sirf sizing hint hai: initial capacity kam se kam itni rakhi jaati hai. Java 7 mein yahi segments ki ginti thi.

### History: Java 7 ka Segment design

Java 7 tak CHM **lock striping** se chalta tha: ek `Segment[]` array, jisme har `Segment` `ReentrantLock` ko extend karta aur apna chhota hash table rakhta. Hash pehle segment chunta, phir uske andar bucket. Default `concurrencyLevel` 16, yaani 16 segments aur ek saath ~16 writers, aur ye ginti kabhi nahi badalti thi. Reads zyada tar bina lock ke the; `size()` pehle bina lock ke segment counts kuch baar jodta, stable na mile toh saare segments lock karta. Java 8 ne poora redesign kiya: segments hate, locking per bin pe aayi, khaali bin pe CAS, tree bins, LongAdder-style counting aur milke resize. JDK 25 mein `Segment` class sirf serialization compatibility ke liye bachi hai (serialize karte waqt purane format ke 16 dummy segments likhe jaate hain).

## Comparison: kaunsa map kab

| | Order | `null` key / value | Thread-safe? | `get`/`put` | Iterator | Kab lo |
|---|---|---|---|---|---|---|
| `HashMap` | Koi nahi | ✓ (ek) / ✓ | ✗ | O(1) avg | Fail-fast | Default, single thread |
| `LinkedHashMap` | Insertion ya access | ✓ (ek) / ✓ | ✗ | O(1) avg | Fail-fast | Order preserve, LRU cache |
| `TreeMap` | Sorted (Comparable/Comparator) | Natural ordering mein ✗ / ✓ | ✗ | O(log n) guaranteed | Fail-fast | floor/ceiling, ranges, sorted output |
| `ConcurrentHashMap` | Koi nahi | ✗ / ✗ | ✓ CAS + per-bin lock, lock-free reads | O(1) avg | Weakly consistent | Shared map, cache, counters |
| `ConcurrentSkipListMap` | Sorted | ✗ / ✗ | ✓ Lock-free (CAS) | O(log n) expected | Weakly consistent | Sorted + concurrent (order book, leaderboard) |
| `Hashtable` | Koi nahi | ✗ / ✗ | ✓ Har method `synchronized` (ek lock) | O(1) avg, par ek lock | Iterator fail-fast, `Enumeration` nahi | Sirf legacy code |
| `Collections.synchronizedMap(m)` | `m` jaisa | `m` jaisa | ✓ Har call ek mutex pe | `m` + lock | `m` jaisa; iteration pe khud `synchronized (map)` | Kam contention, jaldi wrap karna ho |

::: interview
"Hashtable vs ConcurrentHashMap?" ka strong answer: "Dono thread-safe hain aur dono null nahi lete. Hashtable ka har method, `get` samet, `this` pe synchronized hai, toh ek waqt pe ek hi thread map chhoo sakta hai. CHM mein `get` kabhi lock nahi leta (acquire reads), khaali bin mein insert sirf CAS hai, aur bhare bin pe sirf us bin ke pehle node pe lock. Resize mein kai threads milke kaam karte hain, aur count `LongAdder` jaisa cells mein bata hai. Hashtable ke iterators fail-fast hain, toh iteration ke liye poora map lock karna padta hai; CHM ke weakly consistent hain. Java 8 se dono `merge`/`compute` atomic dete hain, par Hashtable mein wo bhi global lock pe. Naye code mein Hashtable ka koi reason nahi."
:::

## Interview traps: "kya print hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: LRU jo hot page hi nikaal de

```java
import java.util.*;

public class LTrap1 {
    static <K, V> Map<K, V> cache(int max, boolean accessOrder) {
        return new LinkedHashMap<>(16, 0.75f, accessOrder) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
                return size() > max;
            }
        };
    }

    public static void main(String[] args) {
        for (boolean accessOrder : new boolean[] {false, true}) {
            Map<String, String> c = cache(2, accessOrder);
            c.put("home", "<html>home</html>");
            c.put("about", "<html>about</html>");
            c.get("home");                      // home is the hot page
            c.put("login", "<html>login</html>");
            System.out.println(accessOrder + " -> " + c.keySet());
        }
    }
}
```

**Answer: `false -> [about, login]`, phir `true -> [home, login]`.** `accessOrder` ke bina map insertion order mein hai, toh `get("home")` ne kuch nahi badla; `home` sabse purani entry thi aur wahi evict hui, chahe sabse zyada use ho rahi ho. Ye FIFO cache hai, LRU nahi. Code review mein `new LinkedHashMap<>()` + `removeEldestEntry` dikhe toh poochho: teesra argument `true` kahan hai?

### Trap 2: access-order map ko print karna

```java
import java.util.*;

public class LTrap2 {
    public static void main(String[] args) {
        Map<String, Integer> lru = new LinkedHashMap<>(16, 0.75f, true);
        lru.put("a", 1);
        lru.put("b", 2);
        lru.put("c", 3);
        try {
            for (String key : lru.keySet()) {
                System.out.println(key + "=" + lru.get(key));
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("CME");
        }
        System.out.println(lru);
    }
}
```

**Answer: `a=1`, phir `CME`, phir `{b=2, c=3, a=1}`.** Access-order mein `get("a")` ne `a` ko tail pe khiskaaya aur `modCount` badhaya (Javadoc: `get` "is a structural modification"). Iterator ke agle `next()` ne mismatch pakda. Fix: `for (var e : lru.entrySet()) print(e.getKey() + "=" + e.getValue())`, kyunki views pe iteration access nahi ginti. Yahi bug logging ya metrics code mein aata hai jo cache ke "contents dump" karta hai.

### Trap 3: `putFirst` aur eviction

```java
import java.util.*;

public class LTrap3 {
    public static void main(String[] args) {
        LinkedHashMap<String, Integer> recent = new LinkedHashMap<>() {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Integer> eldest) {
                return size() > 3;
            }
        };
        recent.put("a", 1);
        recent.put("b", 2);
        recent.put("c", 3);
        recent.putFirst("urgent", 0);
        System.out.println(recent);
        recent.putLast("d", 4);
        System.out.println(recent);
    }
}
```

**Answer: `{a=1, b=2, c=3}`, phir `{b=2, c=3, d=4}`.** `putFirst` ne `urgent` ko `head` pe joda, phir `afterNodeInsertion` ne `removeEldestEntry(head)` poochha. `head` ab `urgent` hi tha, size 4 > 3, toh jo entry abhi daali wahi turant evict ho gayi. `putLast` normal raasta hai: `d` tail pe, `a` head se evict. Bounded map mein "priority wali entry aage daalo" chahiye toh `putFirst` mat lo; eviction logic khud likho ya alag structure rakho.

### Trap 4: "duplicates chahiye, toh comparator kabhi 0 mat lautao"

```java
import java.util.*;

public class TTrap {
    public static void main(String[] args) {
        TreeMap<Integer, String> board = new TreeMap<>((a, b) -> a >= b ? 1 : -1);
        board.put(90, "Asha");
        board.put(75, "Ravi");
        board.put(90, "Dev");
        System.out.println(board);
        System.out.println(board.get(90));
        System.out.println(board.containsKey(75));
        System.out.println(board.remove(90));
        System.out.println(board.size());
    }
}
```

**Answer: `{75=Ravi, 90=Asha, 90=Dev}`, `null`, `false`, `null`, `3`.** Duplicate scores toh aa gaye, par map toot gaya. Har lookup `compare(key, nodeKey) == 0` dhoondhta hai, jo ye comparator kabhi nahi deta: `get(90)` root (90) pe `1` paata hai, right jaata hai, aur null tak pahunch jaata hai. `containsKey(75)` bhi node 75 pe `compare(75, 75) = 1` paa ke aage nikal jaata hai. `remove` kuch nahi hatata. Fix: comparator ko consistent rakho aur duplicates ko value mein daalo (`TreeMap<Integer, List<String>>`), ya key mein tie-breaker jodo (score, phir name/id).

### Trap 5: views aur snapshot entries

```java
import java.util.*;

public class TTrap2 {
    public static void main(String[] args) {
        TreeMap<Integer, String> slots = new TreeMap<>(Map.of(10, "a", 20, "b", 30, "c"));
        NavigableMap<Integer, String> early = slots.headMap(25, false);
        early.put(5, "z");
        System.out.println(slots);
        try {
            early.put(40, "x");
        } catch (IllegalArgumentException e) {
            System.out.println(e.getMessage());
        }
        try {
            slots.firstEntry().setValue("A");
        } catch (UnsupportedOperationException e) {
            System.out.println("UOE");
        }
        for (Map.Entry<Integer, String> e : slots.entrySet()) e.setValue(e.getValue().toUpperCase());
        System.out.println(slots);
    }
}
```

**Answer: `{5=z, 10=a, 20=b, 30=c}`, `key out of range`, `UOE`, `{5=Z, 10=A, 20=B, 30=C}`.** `headMap` live view hai, toh range ke andar ki key (5) seedhe `slots` mein gayi. Range ke bahar (40) view `IllegalArgumentException` deta hai. `firstEntry()` (aur `floorEntry`, `pollFirstEntry` waghera) `SimpleImmutableEntry` snapshot lautate hain, toh `setValue` UOE. `entrySet()` ka iterator asli tree nodes deta hai, unpe `setValue` chalta hai.

### Trap 6: HashMap ko "thread-safe bana do"

```java
import java.util.*;
import java.util.concurrent.*;

public class CTrapNull {
    public static void main(String[] args) {
        Map<String, String> config = new HashMap<>();
        config.put("db.url", "jdbc:postgresql://db/app");
        config.put("db.password", null);                       // "not set yet"
        System.out.println(config.containsKey(null));

        try {
            Map<String, String> shared = new ConcurrentHashMap<>(config);   // "make it thread-safe"
            System.out.println(shared.size());
        } catch (NullPointerException e) {
            System.out.println("NPE while copying");
        }

        ConcurrentHashMap<String, String> chm = new ConcurrentHashMap<>();
        System.out.println(chm.computeIfAbsent("db.password", k -> null));
        System.out.println(chm.containsKey("db.password"));
        try {
            chm.containsKey(null);
        } catch (NullPointerException e) {
            System.out.println("NPE on containsKey(null)");
        }
    }
}
```

**Answer: `false`, `NPE while copying`, `null`, `false`, `NPE on containsKey(null)`.** HashMap `containsKey(null)` pe aaraam se `false` deta hai. CHM ka copy constructor andar `putAll` → `putVal` chalata hai, aur `null` value pe NPE (stack trace mein `ConcurrentHashMap.putVal` ← `putAll` ← `<init>`). Ek `null` value poora migration tod deti hai, aur ye aksar production mein pata chalta hai. `computeIfAbsent` ka function `null` lautaye toh koi entry nahi banti aur exception bhi nahi. CHM pe `containsKey(null)` bhi NPE hai, `false` nahi. Fix: copy se pehle nulls hatao ya sentinel value rakho (`Optional`, `""`, ek constant).

### Trap 7: `size()` beech mein kya dikhata hai?

```java
import java.util.*;
import java.util.concurrent.*;

public class CTrapSize {
    public static void main(String[] args) throws Exception {
        Map<Integer, Integer> batch = new HashMap<>();
        for (int i = 0; i < 100_000; i++) batch.put(i, i);

        ConcurrentHashMap<Integer, Integer> map = new ConcurrentHashMap<>();
        Thread writer = new Thread(() -> {
            for (int round = 0; round < 50; round++) {
                map.putAll(batch);                 // 100_000 entries in
                map.clear();                       // and all out again
            }
        });
        writer.start();

        int samples = 0, partial = 0;
        while (writer.isAlive()) {
            int s = map.size();
            samples++;
            if (s != 0 && s != 100_000) partial++;
        }
        System.out.println("partial sizes: " + partial + " of " + samples + " samples");
        System.out.println("final size: " + map.size());
    }
}
```

**Answer: monitor ko zyada tar beech wali values dikhti hain.** Mere chaar runs mein se ek ka sample output: `partial sizes: 74938526 of 114253334 samples`, phir `final size: 0` (numbers har run pe alag; chaaron runs mein 65 se 69% samples partial the). Bahut log sochte hain ki sirf `0` ya `100000` dikhega. Par `putAll` aur `clear` atomic nahi hain (Javadoc: concurrent retrievals "may reflect insertion or removal of only some entries"), aur `size()` bas us pal `baseCount` + cells ka sum hai. Writer ruk gaya toh `size()` exact (`0`). Lesson: concurrent updates ke beech `size()`/`isEmpty()` monitoring ke liye hain, decisions ke liye nahi. "All or nothing" dikhana ho toh naya map banao aur ek `volatile` reference (ya `AtomicReference`) swap karo.

### Trap 8: Hashtable mein doosri key ka read

```java
import java.util.*;
import java.util.concurrent.*;

public class CTrapHashtable {
    static long waitedMs(Map<String, Integer> map) throws InterruptedException {
        map.put("a", 1);
        map.put("b", 2);
        CountDownLatch inside = new CountDownLatch(1);
        Thread slow = new Thread(() -> map.compute("a", (k, v) -> {
            inside.countDown();
            try { Thread.sleep(500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return v + 1;                                // slow update of key "a"
        }));
        slow.start();
        inside.await();
        long t0 = System.nanoTime();
        map.get("b");                                    // a read of a DIFFERENT key
        long waited = (System.nanoTime() - t0) / 1_000_000;
        slow.join();
        return waited;
    }

    public static void main(String[] args) throws InterruptedException {
        System.out.println("Hashtable:         get(\"b\") waited " + waitedMs(new Hashtable<>()) + " ms");
        System.out.println("ConcurrentHashMap: get(\"b\") waited " + waitedMs(new ConcurrentHashMap<>()) + " ms");
    }
}
```

**Answer (sample, teen runs mein same pattern): `Hashtable: get("b") waited 510 ms`, `ConcurrentHashMap: get("b") waited 0 ms`.** Hashtable ka `compute` aur `get` dono `public synchronized` hain, yaani ek hi lock (`this`). Key `"a"` ka slow update chal raha hai toh key `"b"` ka read bhi ruk gaya. CHM mein `compute` sirf `"a"` ke bin ka lock pakadta hai, aur `get` kabhi lock leta hi nahi. Dono "thread-safe" hain; farak scalability ka hai. Ek baat dhyan rakho: Hashtable pe `put(k, get(k) + 1)` jaisa compound kaam bhi race hai (do alag synchronized calls), bilkul CHM ki tarah. Atomic update ke liye dono pe `merge`/`compute` lo.

::: card
@q LinkedHashMap internally kaise kaam karta hai?
@a Ye `HashMap` ko extend karta hai, toh lookup, buckets aur resize sab HashMap ka hai. Har entry `LinkedHashMap.Entry` hai jo `HashMap.Node` pe do pointers, `before` aur `after`, jodta hai; map `head` (eldest) aur `tail` (youngest) rakhta hai. HashMap ke hooks (`newNode`, `afterNodeAccess`, `afterNodeInsertion`, `afterNodeRemoval`) override karke ye list maintain hoti hai, sab O(1). Iteration list pe chalti hai, isliye order predictable hai.
:::

::: card
@q LinkedHashMap mein insertion order aur access order kya hai? Kaunse operations "access" hain?
@a Default insertion order: position key ke pehli baar aane se tay; existing key ka `put` position nahi badalta. `new LinkedHashMap<>(16, 0.75f, true)` access order deta hai: least recently accessed pehle. Access hain `get`, `getOrDefault`, `put`, `putIfAbsent`, `compute*`, `merge` (aur `replace` jab value badli). `containsKey` aur keySet/values/entrySet views pe iteration access nahi hain.
:::

::: card
@q LinkedHashMap se LRU cache kaise banta hai? `removeEldestEntry` kab call hota hai?
@a `accessOrder = true` wala constructor lo aur `removeEldestEntry(eldest)` override karke `size() > capacity` lautao. Har nayi key judne ke baad `afterNodeInsertion` ye method `head` ke saath call karta hai; `true` mila toh head (least recently used) hat jaata hai. Existing key ke update pe call nahi hota. JDK 25 mein `computeIfAbsent`/`compute`/`merge` ke insert path pe bhi call hota hai. Thread-safe nahi hai.
:::

::: card
@q Access-order LinkedHashMap pe `get` ko structural modification kyun kehte hain? Iska kya asar hai?
@a Kyunki `get` entry ko list ke tail pe khiskaata hai aur `modCount` badhata hai; Javadoc khud yahi kehta hai. Asar: (1) keySet pe iterate karte hue `get` kiya toh `ConcurrentModificationException`; (2) threads ke beech "sirf reads" bhi writes hain, toh bina lock ke share karna unsafe hai. Iteration ke liye `entrySet()` use karo, aur concurrent use ke liye synchronize karo.
:::

::: card
@q LinkedHashMap ki cost HashMap ke comparison mein kya hai?
@a Har entry pe do extra references: mere JDK 25 measurement mein node ~32 se ~40 bytes ho gaya (table samet ~41 se ~49 bytes per entry). put/remove wahi O(1) average, bas kuch pointer writes extra. Iteration ulta tez ho sakti hai: HashMap poora table scan karta hai (capacity ke proportional), LinkedHashMap sirf list (size ke proportional). Dono thread-safe nahi.
:::

::: card
@q LinkedHashMap mein `putFirst`/`putLast` kaise kaam karte hain? TreeMap mein kya hota hai?
@a Java 21 se LinkedHashMap `SequencedMap` hai. `putFirst`/`putLast` ek `putMode` set karke normal `put` call karte hain: nayi key head ya tail pe judti hai, existing key wahan relocate hoti hai (value replace). Ye entry access nahi ginte, aur insertion-order map pe bhi chalte hain. Jaal: `removeEldestEntry` ke saath `putFirst` nayi entry ko hi evict kar sakta hai. TreeMap pe dono hamesha `UnsupportedOperationException`, kyunki position comparator tay karta hai.
:::

::: card
@q TreeMap internally kya hai?
@a Ek red-black tree; koi hashing ya array nahi. Fields: `comparator` (null = natural ordering), `root`, `size`, `modCount`. Har node `TreeMap.Entry` hai jisme `key`, `value`, `left`, `right`, `parent` aur `boolean color` hai. `parent` se in-order successor milta hai, isliye iteration O(n). `get`/`put`/`remove`/`containsKey` guaranteed O(log n).
:::

::: card
@q Red-black tree ke rules kya hain aur ye O(log n) kaise guarantee karte hain?
@a Har node red ya black; root black; null leaves black; red node ke children black (do red lagataar nahi); kisi node se har leaf tak black nodes ki ginti same. Isse sabse lamba path sabse chhote ka zyada se zyada double hai, height ≤ 2·log2(n+1). Insert pe naya node red, phir recolouring aur zyada se zyada 2 rotations (delete pe 3), jo O(1) pointer changes hain aur sorted order nahi badalte.
:::

::: card
@q TreeMap do keys ko same kab maanta hai? Comparator equals se inconsistent ho toh kya hota hai?
@a Jab `compare(a, b) == 0`; `equals`/`hashCode` kabhi call nahi hote. Same key pe `put` value badalta hai par purana key object rakhta hai. Inconsistent comparator (jaise case-insensitive ya sirf length) pe "alag" objects ek key ban jaate hain aur data chupchaap merge hota hai; comparator jo kabhi 0 na lautaye, usse `get`/`containsKey`/`remove` kaam hi nahi karte. Javadoc: behaviour well-defined hai par `Map` ka general contract toot jaata hai.
:::

::: card
@q TreeMap mein null key aur null value ke rules kya hain?
@a Natural ordering mein null key pe `put`, `get`, `containsKey` NPE deta hai, khaali map pe bhi, kyunki pehla `put` bhi `compare(key, key)` chalata hai. Null-safe comparator (`Comparator.nullsFirst(...)`) do toh null key chalti hai. Null values hamesha allowed. Isi pehle compare ki wajah se non-Comparable key pehle hi `put` pe `ClassCastException` deti hai.
:::

::: card
@q TreeMap ke `headMap`/`subMap` views aur `floorEntry` jaisi entries ke rules kya hain?
@a Views live hain: map ka change view mein, view ka write map mein. View ki range ke bahar key daalo toh `IllegalArgumentException: key out of range`. Default bounds: `headMap(to)` exclusive, `tailMap(from)` inclusive, `subMap` = [from, to). `firstEntry`, `floorEntry`, `pollFirstEntry` waghera immutable snapshots hain, `setValue` UOE; `entrySet()` iterator ki entries pe `setValue` chalta hai. Range view ka `size()` O(k) hai, O(1) nahi.
:::

::: card
@q Java 8+ ConcurrentHashMap mein `put` kaise kaam karta hai?
@a Key/value null ho toh NPE. Table lazy init hota hai (`sizeCtl` pe CAS). Bin khaali ho toh naya node `casTabAt` se, bina lock. Bin pe `ForwardingNode` (hash MOVED) ho toh `helpTransfer` karke resize mein madad, phir retry. Warna bin ke pehle node pe `synchronized`, lock ke baad check ki wo abhi bhi pehla hai, phir list mein append ya `TreeBin.putTreeVal`. 8+ nodes pe treeify. Aakhir mein `addCount` size badhata hai aur zaroorat ho toh resize.
:::

::: card
@q ConcurrentHashMap ka `get` bina lock ke safe kaise hai?
@a Table slot `tabAt` se padha jaata hai, jo `Unsafe.getReferenceAcquire` hai (volatile array ke elements khud volatile nahi hote). Node ke `val` aur `next` volatile hain. Writes CAS ya release (`setTabAt`) se hote hain, toh update aur us value ko dekhne wale `get` mein happens-before hai. Special nodes (negative hash) apna `find` chalate hain: ForwardingNode naye table mein, TreeBin tree mein. `get` kabhi block nahi hota.
:::

::: card
@q ConcurrentHashMap resize kaise karta hai?
@a Count threshold (`sizeCtl`, 0.75n) tak pahunche toh ek thread `sizeCtl` negative karke 2n ka `nextTable` banata hai. Threads `transferIndex` pe CAS se bins ke stripes (kam se kam 16) claim karte hain, end se shuru karke. Har bin lock karke lo/hi do lists mein split hota hai (`hash & n`), naye table mein jaata hai, aur purane bin mein `ForwardingNode` lagta hai. Doosre writers ForwardingNode dekh ke madad karte hain, readers naye table mein dhoondh lete hain. Nodes copy hote hain, mutate nahi, taaki chal rahe readers na bhatkein.
:::

::: card
@q ConcurrentHashMap `size()` kaise nikalta hai aur ye estimate kyun hai?
@a Count `baseCount` + `CounterCell[]` mein hai, LongAdder ka specialization. Bina contention ke `baseCount` pe CAS; CAS fail ho toh thread probe se chuna gaya cell, aur cells CPUs tak double hote hain (cells `@Contended`). `size()` = `baseCount` + saare cells ka sum, int mein clamp; `mappingCount()` long deta hai. Sum bina lock ke padha jaata hai, toh concurrent updates ke beech estimate hai; updates ruk jaayein toh exact.
:::

::: card
@q CHM ka TreeBin kya hai aur HashMap ke tree bin se kaise alag hai?
@a Bin ki list 8 tak pahunche aur table ≥ 64 ho toh bin red-black tree banta hai (chhote table pe resize hota hai; split mein ≤ 6 nodes pe wapas list). HashMap root node seedha slot mein rakhta hai; CHM slot mein ek `TreeBin` wrapper rakhta hai jo `root` aur `first` pakadta hai, kyunki rotations se root badalta hai aur lock object stable chahiye. TreeBin ka chhota read-write lock writers ko readers ke khatam hone tak rokta hai; readers kabhi block nahi hote, writer active ho toh linked list pe chal lete hain.
:::

::: card
@q Java 7 aur Java 8 ke ConcurrentHashMap mein kya farak hai?
@a Java 7: lock striping. `Segment[]` (har segment ek `ReentrantLock` + apna hash table), default 16 segments, toh ~16 writers parallel, aur segment count fixed. Java 8+: segments hate; khaali bin pe CAS, bhare bin pe sirf pehle node pe `synchronized`, red-black tree bins, LongAdder-style counting, aur kai threads milke resize. `concurrencyLevel` ab sirf sizing hint hai, aur `Segment` class sirf serialization compatibility ke liye bachi hai.
:::

::: card
@q Hashtable, `Collections.synchronizedMap` aur ConcurrentHashMap mein kya chunoge?
@a Hashtable legacy hai: har method `this` pe synchronized, reads bhi, nulls nahi. `synchronizedMap` kisi bhi map ko ek mutex se wrap karta hai; nulls aur order backing map jaise, par iteration pe khud `synchronized (map)` lagana padta hai. CHM: lock-free reads, per-bin locks, atomic `compute`/`merge`, weakly consistent iterators, nulls nahi. Shared map ke liye default CHM; sorted + concurrent ke liye `ConcurrentSkipListMap`.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QLhm {
    public static void main(String[] args) {
        Map<String, Integer> m = new LinkedHashMap<>(16, 0.75f, true);
        m.put("a", 1);
        m.put("b", 2);
        m.put("c", 3);
        m.get("a");
        m.containsKey("b");
        System.out.println(m.keySet());
    }
}
```
@options
- [a, b, c]
- [b, c, a]
- [c, a, b]
- [a, c, b]
@answer 2
@explain Teesra argument `true` access order deta hai. `get("a")` ne `a` ko tail pe bheja. `containsKey` access nahi ginta, toh `b` apni jagah raha. Order: b, c, a.
:::

::: quiz
@q Access-ordered `LinkedHashMap` mein inme se kaunsa operation entry ko tail pe NAHI le jaata?
@options
- `get(key)`
- `putIfAbsent(key, v)` jab key pehle se ho
- `containsKey(key)`
- `merge(key, v, fn)`
@answer 3
@explain Javadoc ki list: `put`, `putIfAbsent`, `get`, `getOrDefault`, `compute*`, `merge` access hain (aur `replace` jab value badle). `containsKey`, `containsValue` aur views pe kuch bhi access nahi hai.
:::

::: quiz
@q `new TreeMap<String, Integer>(String.CASE_INSENSITIVE_ORDER)` mein `put("Java", 1)` aur phir `put("JAVA", 2)`. Map print karne pe kya aayega?
@options
- {JAVA=2, Java=1}
- {Java=2}
- {JAVA=2}
- {Java=1}
@answer 2
@explain Comparator ke liye dono same key hain (`compare == 0`). TreeMap value replace karta hai par purana key object (`"Java"`) rakhta hai.
:::

::: quiz
@q TreeMap mein `get` ki worst-case time complexity kya hai?
@options
- O(1)
- O(log n), guaranteed
- O(log n) average, O(n) worst case
- O(n)
@answer 2
@explain Red-black tree ki height ≤ 2·log2(n+1) rehti hai, toh `get`/`put`/`remove`/`containsKey` worst case mein bhi O(log n). Javadoc "guaranteed log(n) time cost" kehta hai. Average O(1) HashMap ka hai.
:::

::: quiz
@q `TreeMap<Integer, String> m` mein keys 10, 20, 30 hain. `m.headMap(25).put(40, "x")` kya karega?
@options
- 40 map mein jud jaayega
- 40 sirf view mein judega, map mein nahi
- `IllegalArgumentException`
- Chupchaap ignore
@answer 3
@explain `headMap` live view hai jiski range `< 25` hai. Range ke bahar ki key daalne pe `IllegalArgumentException: key out of range`. Range ke andar ki key (jaise 5) seedhe original map mein jaati.
:::

::: quiz
@q Java 8+ `ConcurrentHashMap` mein khaali bin mein naya key kaise daala jaata hai?
@options
- Poore map ka lock lekar
- Us bin ke `Segment` ka `ReentrantLock` lekar
- `casTabAt` se CAS, bina lock
- `synchronized (this)` se
@answer 3
@explain Khaali bin pe `casTabAt(tab, i, null, newNode)` hota hai; CAS haara toh retry. Lock (`synchronized` on first node) sirf tab chahiye jab bin mein pehle se node ho. Segments Java 7 ki baat hai.
:::

::: quiz
@q Resize ke dauraan ek thread `put` karte hue purane table mein `ForwardingNode` (hash `MOVED`) paata hai. Wo kya karta hai?
@options
- Resize khatam hone tak `wait()` karta hai
- `helpTransfer` karke khud bins transfer karne mein madad karta hai, phir naye table pe retry
- `ConcurrentModificationException` phenkta hai
- Entry purane table mein hi daal deta hai
@answer 2
@explain CHM ka resize cooperative hai: writers ForwardingNode dekh ke `sizeCtl` mein helper count badhate hain aur `transferIndex` se stripes claim karte hain. Readers rukte nahi; `ForwardingNode.find` naye table mein dhoondh leta hai.
:::

::: quiz
@q `ConcurrentHashMap.size()` kaise compute hota hai?
@options
- Ek `AtomicInteger` field padh ke
- Poora table scan karke nodes gin ke
- `baseCount` + saare `CounterCell` values ka sum, bina lock ke
- Saare bins lock karke exact count
@answer 3
@explain Count LongAdder ki tarah bata hai: bina contention ke `baseCount`, contention pe per-thread cells. `size()` sab jodta hai aur int mein clamp karta hai. Lock nahi hai, isliye concurrent updates ke beech ye estimate hai.
:::

::: quiz
@q `new ConcurrentHashMap<>(16)` ka pehla table kitne bins ka banta hai?
@options
- 16
- 32
- 64
- Pehli insert ke waqt 16, phir turant resize
@answer 2
@explain CHM ka `initialCapacity` "itne elements bina resize ke" hai: `1 + 16 / 0.75 = 22`, agla power of two 32. `new HashMap<>(16)` mein table 16 ka hota hai. Default constructor (`new ConcurrentHashMap<>()`) 16 bins banata hai.
:::
