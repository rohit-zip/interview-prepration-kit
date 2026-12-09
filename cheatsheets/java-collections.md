# Java Collections complexities cheat sheet

> Interview mein "kaunsa collection kyun?" ka jawab teen cheezon se do: **underlying data structure**, **complexity**, **ordering / thread-safety**. Ye page wahi teen cheezein ek jagah deta hai.

## 1. Interface hierarchy

```text
Iterable
└─ Collection
   ├─ List ............ ArrayList, LinkedList, CopyOnWriteArrayList, Vector → Stack (legacy)
   ├─ Set ............. HashSet, LinkedHashSet, EnumSet, CopyOnWriteArraySet
   │  └─ SortedSet → NavigableSet ...... TreeSet, ConcurrentSkipListSet
   └─ Queue ........... PriorityQueue, ConcurrentLinkedQueue,
      │                 BlockingQueue: ArrayBlockingQueue, LinkedBlockingQueue,
      │                 PriorityBlockingQueue, DelayQueue, SynchronousQueue
      └─ Deque ........ ArrayDeque, LinkedList, ConcurrentLinkedDeque, LinkedBlockingDeque

Map  (separate tree, NOT a Collection)
├─ HashMap, Hashtable (legacy), ConcurrentHashMap, EnumMap, WeakHashMap, IdentityHashMap
├─ LinkedHashMap
└─ SortedMap → NavigableMap ...... TreeMap, ConcurrentSkipListMap

Java 21 (JEP 431) sequenced interfaces:
  SequencedCollection  ← List, Deque, SequencedSet (← SortedSet, LinkedHashSet)
  SequencedMap         ← LinkedHashMap, SortedMap
```

- `SequencedCollection`: `getFirst()`, `getLast()`, `addFirst()`, `addLast()`, `removeFirst()`, `removeLast()`, `reversed()`.
- `SequencedMap`: `firstEntry()`, `lastEntry()`, `pollFirstEntry()`, `pollLastEntry()`, `putFirst()`, `putLast()`, `reversed()`.
- Ab `list.get(list.size() - 1)` ki jagah `list.getLast()` likh sakte ho. Sorted collections pe `addFirst/addLast` → `UnsupportedOperationException`.

## 2. List

| Impl | Backed by | get(i) | add (end) | add / remove (middle) | contains | Nulls | Thread-safe |
|---|---|---|---|---|---|---|---|
| `ArrayList` | resizable array (default 10, grows 1.5x) | O(1) | O(1) amortized | O(n) shift | O(n) | yes | no |
| `LinkedList` | doubly linked list | O(n) | O(1) | O(n) to reach, O(1) unlink via iterator | O(n) | yes | no |
| `Vector` | array (grows 2x), synchronized methods | O(1) | O(1) amortized | O(n) | O(n) | yes | yes (legacy, slow) |
| `CopyOnWriteArrayList` | array copied on every write | O(1) | O(n) | O(n) | O(n) | yes | yes, lock-free reads |
| `List.of(...)` | immutable | O(1) | UOE | UOE | O(n) | no (NPE) | yes (immutable) |

Order: all keep insertion order. Rule of thumb: 99% cases mein `ArrayList`. `LinkedList` cache-unfriendly hai, real code mein rarely jeetti hai.

## 3. Set

| Impl | Backed by | add / remove / contains | Ordering | Nulls | Thread-safe |
|---|---|---|---|---|---|
| `HashSet` | `HashMap` (keys) | O(1) avg | none | one null | no |
| `LinkedHashSet` | `LinkedHashMap` | O(1) avg | insertion order | one null | no |
| `TreeSet` | `TreeMap` (red-black tree) | O(log n) | sorted (natural / comparator) | no (NPE with natural ordering) | no |
| `EnumSet` | bit vector | O(1) | enum declaration order | no | no |
| `CopyOnWriteArraySet` | `CopyOnWriteArrayList` | O(n) | insertion order | yes | yes |
| `ConcurrentSkipListSet` | skip list | O(log n) | sorted | no | yes |
| `Set.of(...)` | immutable | O(1) | unspecified | no (NPE) | yes (immutable) |

## 4. Queue / Deque

| Impl | Backed by | offer / poll | peek | Ordering | Nulls | Thread-safe |
|---|---|---|---|---|---|---|
| `ArrayDeque` | circular resizable array | O(1) amortized, both ends | O(1) | FIFO or LIFO | no | no |
| `LinkedList` | doubly linked list | O(1) both ends | O(1) | FIFO or LIFO | yes | no |
| `PriorityQueue` | binary min-heap in an array | O(log n) | O(1) | by priority (iteration is NOT sorted) | no | no |
| `ArrayBlockingQueue` | bounded array, one lock | O(1) | O(1) | FIFO | no | yes, blocking `put`/`take` |
| `LinkedBlockingQueue` | linked nodes, separate put/take locks; default capacity `Integer.MAX_VALUE` | O(1) | O(1) | FIFO | no | yes |
| `PriorityBlockingQueue` | heap, unbounded | O(log n) | O(1) | priority | no | yes |
| `DelayQueue` | heap of `Delayed` | O(log n) | O(1) | by expiry time | no | yes |
| `SynchronousQueue` | no storage, direct hand-off | — | — | — | no | yes |
| `ConcurrentLinkedQueue` / `Deque` | lock-free linked nodes (CAS) | O(1) | O(1) | FIFO | no | yes, non-blocking; `size()` is O(n) |

`contains` / `remove(Object)` is O(n) for all of them.

| Operation | Throws on failure | Returns special value |
|---|---|---|
| Insert | `add(e)` → IllegalStateException if full | `offer(e)` → false |
| Remove head | `remove()` → NoSuchElementException | `poll()` → null |
| Examine head | `element()` → NoSuchElementException | `peek()` → null |

Deque as **stack**: `push` / `pop` / `peek` (sab First end pe). Deque as **queue**: `offer` (Last) / `poll` (First).

## 5. Map

| Impl | Backed by | get / put / remove | Ordering | Null key / value | Thread-safe |
|---|---|---|---|---|---|
| `HashMap` | array of bins: linked list → red-black tree | O(1) avg | none | 1 null key, null values | no |
| `LinkedHashMap` | HashMap + doubly linked list | O(1) avg | insertion, or access order (`accessOrder = true` → LRU) | yes / yes | no |
| `TreeMap` | red-black tree | O(log n) | sorted by key | no (natural ordering) / yes | no |
| `Hashtable` | array + chaining, every method synchronized | O(1) avg | none | no / no | yes (legacy, one lock) |
| `ConcurrentHashMap` | array of bins, CAS + per-bin lock | O(1) avg | none | no / no | yes |
| `ConcurrentSkipListMap` | skip list | O(log n) | sorted | no / no | yes |
| `EnumMap` | array indexed by ordinal | O(1) | enum order | no / yes | no |
| `WeakHashMap` | hash table, weak keys | O(1) avg | none | yes / yes | no (entry vanishes after key is GC'd) |
| `IdentityHashMap` | linear-probe table, `==` not `equals` | O(1) avg | none | yes / yes | no |
| `Map.of(...)` | immutable | O(1) | unspecified | no / no | yes (immutable) |

`Collections.synchronizedMap(m)` = single-mutex wrapper; iterate inside `synchronized (map) { ... }`.

## 6. HashMap internals (numbers yaad rakho)

| Thing | Value / rule |
|---|---|
| Default initial capacity | 16 (always a power of 2; table created lazily on first put) |
| Load factor | 0.75 → threshold = capacity × 0.75 (16 → 12 entries) |
| Resize | when size > threshold, capacity doubles; each node stays at index `i` or moves to `i + oldCap` (bit check `hash & oldCap`) |
| Hash spreading | `hash = h ^ (h >>> 16)` → high bits mix into low bits, because index uses only low bits |
| Bucket index | `(n - 1) & hash` (fast modulo since n is a power of 2) |
| `TREEIFY_THRESHOLD` | 8: when one bin's list grows past 8 nodes → red-black tree (O(log n) lookups in that bin) |
| `MIN_TREEIFY_CAPACITY` | 64: if table is smaller than 64, it resizes instead of treeifying |
| `UNTREEIFY_THRESHOLD` | 6: a tree bin with ≤ 6 nodes after a resize split goes back to a linked list |
| Null key | hash 0 → bucket 0 |
| Max capacity | 2^30 |
| Pre-sizing | `HashMap.newHashMap(n)` (Java 19+) sizes for n entries without resize; `new HashMap<>(n)` treats n as capacity, not entry count |

**put() flow:** hash → index → bin empty? place node : walk bin (`hash` match + `equals`) → replace value, else append at tail (Java 8+) → treeify check → `++size > threshold` ? resize.

Java 7 mein head insertion thi, concurrent resize pe infinite loop ban sakta tha. Java 8 tail insertion + order-preserving split. Phir bhi HashMap thread-safe nahi hai: concurrent puts mein updates lose ho sakte hain.

## 7. ConcurrentHashMap notes

- **Java 7:** Segments (lock striping with `ReentrantLock`, default 16 segments).
- **Java 8+:** segments gone. Empty bin → insert via **CAS**; non-empty bin → `synchronized` on the **bin's head node**. `get()` is lock-free (volatile reads). Resize is done by multiple threads together.
- **No null keys or values:** `get(k) == null` ka matlab sirf "absent" ho sakta hai; concurrent world mein `containsKey` + `get` atomic nahi hote, isliye null ban.
- Iterators are **weakly consistent**: never throw `ConcurrentModificationException`, may or may not show concurrent updates.
- `size()` is an estimate under concurrency (counter cells, like `LongAdder`); `mappingCount()` returns `long`.
- Compound actions ke liye atomic methods use karo: `putIfAbsent`, `computeIfAbsent`, `compute`, `merge`. `if (!map.containsKey(k)) map.put(k, v)` is a race (check-then-act).
- `computeIfAbsent` ka function chhota rakho aur usme **same map ko modify mat karo** (recursive update → `IllegalStateException`).

## 8. Fail-fast vs fail-safe iterators

| | Fail-fast | Fail-safe (snapshot / weakly consistent) |
|---|---|---|
| Examples | `ArrayList`, `LinkedList`, `HashMap`, `HashSet`, `TreeMap` | `ConcurrentHashMap`, `CopyOnWriteArrayList`, `ConcurrentLinkedQueue`, `ConcurrentSkipListMap` |
| How | `modCount` checked against `expectedModCount` on every `next()` | COW: iterates a snapshot array; concurrent ones: weakly consistent traversal |
| Modify while iterating | `ConcurrentModificationException` (best effort, even single-threaded) | no exception |
| Sees new changes? | — | COW: no (old snapshot); CHM: maybe |
| Cost | none | COW copies the whole array on every write |

Safe removal while looping: `iterator.remove()` or `list.removeIf(x -> ...)` / `map.entrySet().removeIf(...)`.

## 9. Immutable and unmodifiable

| Factory | Null elements | add / remove / set | Copy or view? | Note |
|---|---|---|---|---|
| `List.of`, `Set.of`, `Map.of` (Java 9) | NPE (even `contains(null)` throws NPE) | UOE | independent, truly immutable | `Set.of` / `Map.of` duplicates → IllegalArgumentException; `Map.of` up to 10 pairs, then `Map.ofEntries` |
| `List.copyOf` (Java 10) | NPE | UOE | copy | generally no new copy if input is already an unmodifiable list |
| `Arrays.asList(arr)` | allowed | `set` OK; `add`/`remove` → UOE | write-through **view** of the array | fixed-size; `Arrays.asList(int[])` gives a list with ONE element (the array) |
| `Collections.unmodifiableList(list)` | allowed | UOE | read-only **view** | changes to the original list show through |
| `stream.toList()` (Java 16) | allowed | UOE | unmodifiable | |
| `Collectors.toList()` | allowed | mutable in practice | — | mutability not guaranteed by the spec |
| `Collectors.toUnmodifiableList()` | NPE | UOE | unmodifiable | |

UOE = `UnsupportedOperationException`. Unmodifiable sirf collection ko lock karta hai, andar ke objects mutable reh sakte hain.

## 10. Most useful API methods

```java
String[] words = {"a", "b", "a", "c", "a"};
Map<String, Integer> freq = new HashMap<>();
for (String w : words) freq.merge(w, 1, Integer::sum);              // frequency count
int c = freq.getOrDefault("z", 0);                                  // 0 if absent
freq.putIfAbsent("d", 0);                                           // only if key missing
Map<Integer, List<String>> byLen = new HashMap<>();
for (String w : words) byLen.computeIfAbsent(w.length(), k -> new ArrayList<>()).add(w);  // multimap
for (Map.Entry<String, Integer> e : freq.entrySet()) System.out.println(e.getKey() + "=" + e.getValue());
freq.entrySet().removeIf(e -> e.getValue() == 0);                   // remove while iterating, safely
List<Map.Entry<String, Integer>> top2 = freq.entrySet().stream()
        .sorted(Map.Entry.comparingByValue(Comparator.reverseOrder()))
        .limit(2).toList();                                         // top-k by value
```

```java
TreeMap<Integer, String> tm = new TreeMap<>(Map.of(10, "a", 20, "b", 30, "c"));
Integer f = tm.floorKey(25);      // 20   greatest key <= 25 (null if none!)
Integer g = tm.ceilingKey(25);    // 30   least key >= 25
Integer lo = tm.lowerKey(20);     // 10   strictly less
Integer hi = tm.higherKey(20);    // 30   strictly greater
var head = tm.headMap(20);        // {10=a}        keys < 20 (exclusive)
var tail = tm.tailMap(20);        // {20=b, 30=c}  keys >= 20 (inclusive)
var mid = tm.subMap(10, 30);      // {10=a, 20=b}  [10, 30)
var first = tm.pollFirstEntry();  // removes and returns 10=a
```

```java
Deque<Integer> dq = new ArrayDeque<>();
dq.offerFirst(1); dq.offerLast(2);                 // add at either end
Integer a = dq.peekFirst(), b = dq.peekLast();     // null if empty
Integer x = dq.pollFirst(), y = dq.pollLast();     // remove, null if empty

PriorityQueue<Integer> minHeap = new PriorityQueue<>();
PriorityQueue<Integer> maxHeap = new PriorityQueue<>(Comparator.reverseOrder());
PriorityQueue<int[]> byFirst = new PriorityQueue<>((p, q) -> Integer.compare(p[0], q[0]));
PriorityQueue<String> byLen = new PriorityQueue<>(
        Comparator.comparingInt(String::length).thenComparing(Comparator.naturalOrder()));
```

Other handy ones: `Collections.frequency`, `Collections.nCopies`, `Collections.reverse`, `Collections.swap`, `Arrays.fill`, `Arrays.copyOfRange`, `Arrays.binarySearch` (returns `-(insertionPoint) - 1` when absent), `List.reversed()` (Java 21 view).

## 11. Comparable vs Comparator

| | `Comparable<T>` | `Comparator<T>` |
|---|---|---|
| Package | `java.lang` | `java.util` |
| Method | `compareTo(T o)` | `compare(T a, T b)` |
| Lives | inside the class: "natural order" | outside, as a lambda / separate class |
| How many | one per class | as many as you want |
| Used by | `Collections.sort(list)`, `TreeMap` keys, `Arrays.sort(Object[])` | `list.sort(cmp)`, `new TreeMap<>(cmp)`, `new PriorityQueue<>(cmp)` |
| Build | — | `comparing`, `comparingInt`, `thenComparing`, `reversed`, `nullsFirst` |

```java
record Emp(String name, int age, double salary) {}

class EmpSort {
    static void sort(List<Emp> emps) {
        // salary high → low, then name A → Z
        emps.sort(Comparator.comparingDouble(Emp::salary).reversed().thenComparing(Emp::name));
    }
}
```

`compareTo` ko `equals` ke saath consistent rakho: `new BigDecimal("1.0")` aur `new BigDecimal("1.00")` → `HashSet` mein 2 elements (equals scale bhi dekhta hai), `TreeSet` mein 1 (compareTo == 0).

## 12. Common pitfalls

- `equals` override kiya par `hashCode` nahi → `HashSet` / `HashMap` mein duplicates ya "missing" keys.
- HashMap ka key mutable object hai aur put ke baad uska field badla → hashCode badla → entry kabhi nahi milegi. Keys immutable rakho (String, records).
- `int[]` ko HashSet / HashMap key banaya → identity based `equals`; `List<Integer>`, record, ya `Arrays.toString(arr)` use karo.
- for-each ke andar `list.remove(x)` → `ConcurrentModificationException`; `removeIf` ya iterator use karo.
- `list.remove(1)` on `List<Integer>` index 1 hatata hai; value ke liye `list.remove(Integer.valueOf(1))`.
- Comparator `(a, b) -> a - b` overflow → `Integer.compare(a, b)`.
- `PriorityQueue` ko print / iterate karne se sorted order nahi milta; sirf `poll()` order sorted hai.
- `tm.floorKey(x)` null de sakta hai → `int k = tm.floorKey(x)` pe NPE (auto-unboxing).
- `subList`, `keySet()`, `values()`, `entrySet()` sab **views** hain; parent ko structurally modify kiya toh `subList` CME dega.
- `Collections.synchronizedList` ko iterate karte waqt bhi manual `synchronized (list)` chahiye.
- `Stack` aur `Vector` legacy hain → `ArrayDeque`; `Hashtable` → `ConcurrentHashMap`.
- `HashMap` iteration order pe kabhi depend mat karo; order chahiye toh `LinkedHashMap` / `TreeMap`.
