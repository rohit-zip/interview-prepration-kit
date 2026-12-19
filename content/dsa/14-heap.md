# Heap / Priority Queue

[BST](#/topic/dsa-13) ke end mein ek rule of thumb tha: order-based queries (floor, ceiling, range) chahiye toh `TreeMap`, aur **baar baar sirf min ya max chahiye toh `PriorityQueue`**. Ye topic us doosri line ka hai.

Bahut saare problems ka asli sawaal ek hi hota hai: "abhi jitne elements hain, unmein sabse chhota (ya sabse bada) kaun hai?" Aur ye sawaal baar baar poochha jaata hai, jabki beech mein naye elements aa rahe hain aur purane nikal rahe hain. Options dekho:

| Structure | Min dekhna | Insert | Min nikaalna |
|---|---|---|---|
| Unsorted array / list | O(n) | O(1) | O(n) |
| Sorted array | O(1) | O(n) (shifting) | O(1) ya O(n), side pe depend |
| `TreeMap` / `TreeSet` | O(log n) | O(log n) | O(log n) |
| Binary heap | **O(1)** | **O(log n)** | **O(log n)** |

`TreeMap` bhi kaam kar deta, lekin woh har element ka poora sorted order maintain karta hai, jo humein chahiye hi nahi. Heap ek "kanjoos" structure hai: woh sirf itni guarantee deta hai ki **top pe sabse chhota baitha hai**, baaki order adhoora chhod deta hai. Isi kanjoosi ki wajah se woh ek plain array mein fit ho jaata hai, fast hai, aur peek O(1) hai.

Is topic ke 30 questions chhe patterns mein bant jaate hain: **top-K, K-way merge, two heaps, greedy scheduling, frontier expansion aur lazy deletion**. Pehle heap ki machinery samjho, phir patterns. Question padhte hi khud se poochho: **"Mujhe baar baar kiska best chahiye, aur heap mein ek waqt pe kitne elements rahenge?"**

## Binary heap: array mein chhupa hua tree

Binary heap do shartein poori karta hai:

1. **Shape: complete binary tree.** Aakhri level ke alaawa saare levels poore bhare, aur aakhri level left se bharta hai ([Binary Trees](#/topic/dsa-12) wali definition).
2. **Heap property (min-heap):** har node apne dono children se chhota ya barabar hai. Max-heap mein ulta: har node apne children se bada ya barabar.

Doosri shart ka seedha nateeja: kisi bhi root-to-leaf path pe values neeche jaate hue badhti hi hain, toh **root pe poore heap ka minimum** hota hai. Lekin dhyaan do, heap **sorted nahi hai**. Siblings mein koi order nahi, aur alag branches ki values ka aapas mein koi rishta nahi:

```text
          2              index:  0  1  2  3  4  5
        /   \            array: [2, 5, 3, 9, 6, 4]
       5     3
      / \   /
     9   6 4
```

Yahan 5 (level 1) apne cousin 4 (level 2) se bada hai, aur ye bilkul allowed hai. Guarantee sirf ek vertical path pe hai: 2 ≤ 5 ≤ 9, 2 ≤ 3 ≤ 4.

Shape complete hai, isliye tree ko pointers ki zaroorat hi nahi. Nodes ko level by level, left se right ek array mein likh do. Index math (0-based):

| Kya chahiye | Formula | Example (i = 1, value 5) |
|---|---|---|
| Left child | `2 * i + 1` | index 3 (value 9) |
| Right child | `2 * i + 2` | index 4 (value 6) |
| Parent | `(i - 1) / 2` | index 0 (value 2) |
| Leaf hai? | `i >= n / 2` | n = 6: indices 3, 4, 5 leaves hain |

Complete shape mein beech mein koi gap nahi hota, toh array ka har slot ek node hai aur last node hamesha `a[n - 1]` hai. Yahi do baatein, "pointers nahi" aur "last node turant mil jaata hai", heap ko itna halka banati hain. (Kuch textbooks 1-based index lete hain: children `2i` aur `2i + 1`, parent `i / 2`. Java code mein 0-based hi likho.)

## Sift-up aur sift-down: property wapas laana

Heap ke dono asli operations ek hi idea pe chalte hain: **pehle shape theek karo (kaam sirf array ke end pe), phir property ko ek hi path pe swaps se theek karo.**

### offer(x): end mein daalo, upar tairao (sift-up)

Naya element array ke end mein jaata hai, toh shape complete rehti hai. Ab property sirf ek jagah toot sakti hai: naya node apne parent se chhota ho sakta hai. Toh jab tak parent bada hai, swap karo aur ek level upar chalo.

Upar wale heap mein `offer(1)`:

| Step | Array | Kya hua |
|---|---|---|
| 0 | [2, 5, 3, 9, 6, 4, **1**] | 1 index 6 pe aaya; parent = (6 − 1) / 2 = index 2 (value 3) |
| 1 | [2, 5, **1**, 9, 6, 4, 3] | 3 > 1 → swap; naya parent = index 0 (value 2) |
| 2 | [**1**, 5, 2, 9, 6, 4, 3] | 2 > 1 → swap; root pe pahunch gaye, stop |

### poll(): root nikaalo, last ko root pe rakho, neeche dubao (sift-down)

Root (minimum) return karna hai. Jo hole bana, use **last element** se bharo (shape phir complete), aur us element ko neeche dubao: har step pe dono children mein se **chhote wale** se compare karo, aur agar woh chhota hai toh swap.

Chhota child hi kyun? Swap ke baad woh child parent banega, aur use doosre child se bhi chhota hona chahiye. Bada child upar chadha diya toh property wahin toot jaayegi.

Ab `[1, 5, 2, 9, 6, 4, 3]` pe `poll()`:

| Step | Array | Kya hua |
|---|---|---|
| 0 | [**3**, 5, 2, 9, 6, 4] | 1 return hoga; last element 3 root pe aaya, size ab 6 |
| 1 | [2, 5, **3**, 9, 6, 4] | children 5 aur 2, chhota 2; 3 > 2 → swap |
| 2 | [2, 5, 3, 9, 6, 4] | index 2 ka ek hi child, 4 (index 5); 3 < 4 → stop |

Dono operations ek root-to-leaf path pe chalte hain, aur complete tree ki height ⌊log2 n⌋ hai. Isliye dono **O(log n)**.

Interview mein kabhi kabhi bolte hain "PriorityQueue mat use karo, heap khud banao". Poora min-heap itna sa hai:

```java
class MinHeap {
    private int[] a;
    private int size;

    MinHeap() {
        a = new int[16];
    }

    // Bottom-up heapify: O(n). Indices >= n/2 are leaves, already valid 1-node heaps.
    MinHeap(int[] values) {
        a = Arrays.copyOf(values, Math.max(16, values.length));
        size = values.length;
        for (int i = size / 2 - 1; i >= 0; i--) siftDown(i);
    }

    void offer(int x) {
        if (size == a.length) a = Arrays.copyOf(a, size * 2);   // grow like ArrayList
        a[size] = x;
        siftUp(size++);
    }

    int peek() {
        if (size == 0) throw new NoSuchElementException();
        return a[0];
    }

    int poll() {
        int top = peek();
        a[0] = a[--size];                 // the last leaf fills the hole at the root
        siftDown(0);
        return top;
    }

    int size() {
        return size;
    }

    private void siftUp(int i) {
        while (i > 0) {
            int p = (i - 1) / 2;
            if (a[p] <= a[i]) break;      // parent already smaller: property holds
            swap(i, p);
            i = p;
        }
    }

    private void siftDown(int i) {
        while (true) {
            int l = 2 * i + 1, r = l + 1, smallest = i;
            if (l < size && a[l] < a[smallest]) smallest = l;
            if (r < size && a[r] < a[smallest]) smallest = r;
            if (smallest == i) break;     // smaller than both children: done
            swap(i, smallest);
            i = smallest;
        }
    }

    private void swap(int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

## Costs, aur heapify O(n) kyun hai

| Operation | Cost | Kyun |
|---|---|---|
| peek | O(1) | min hamesha `a[0]` pe |
| offer | O(log n) | ek leaf-to-root path |
| poll | O(log n) | ek root-to-leaf path |
| heapify (n elements se heap) | **O(n)** | neeche dekho |
| kisi arbitrary element ko dhoondhna / hataana | O(n) | heap search ke liye bana hi nahi |

n elements se heap banana hai. Seedha tareeka: n baar offer, O(n log n). Behtar tareeka **bottom-up heapify**: array ko jaisa hai waisa rakho, aur last non-leaf (`n/2 − 1`) se index 0 tak har node pe sift-down chalao. Leaves pehle se 1-node heaps hain, unhe chhoona hi nahi.

Ye O(n) kaise, jabki ek sift-down O(log n) hai? Kyunki sift-down ka cost node ki **height** hai (woh neeche kitna gir sakta hai), aur complete tree mein zyada tar nodes neeche hi baithe hain:

- ~n/2 nodes leaves hain: 0 kaam.
- ~n/4 nodes height 1 pe: zyada se zyada 1 swap.
- ~n/8 nodes height 2 pe: zyada se zyada 2 swaps, aur aage aise hi.

Total ≈ n · (1/4 + 2/8 + 3/16 + ...) = n · 1 = O(n). Poore log n tak sirf root girta hai, aur root ek hi hai. Ulta, n baar offer mein sift-up ka cost node ki **depth** hai, aur aadhe nodes (leaves) ki depth log n hai: "zyada nodes × zyada kaam", isliye O(n log n).

Java mein `new PriorityQueue<>(list)` andar se heapify karta hai (O(n)), jabki `pq.addAll(list)` ek ek karke offer karta hai (O(n log n)). Agar baad mein n polls karne hi hain toh total O(n log n) aayega hi, lekin "heapify O(n) kyun hai" interview ka classic sawaal hai, aur [Sorting](#/topic/dsa-11) wale heap sort ka pehla step yahi hai.

## Java ka `PriorityQueue`: jo docs mein chhota likha hai

`java.util.PriorityQueue` andar se yahi array wala binary heap hai.

| Method | Kya karta hai | Cost |
|---|---|---|
| `offer(e)` / `add(e)` | insert | O(log n) |
| `peek()` | top dekho; khaali pe `null` | O(1) |
| `poll()` | top nikaalo; khaali pe `null` | O(log n) |
| `size()`, `isEmpty()` | | O(1) |
| `remove(Object o)`, `contains(o)` | poora array scan | **O(n)** |
| `new PriorityQueue<>(collection)` | heapify | O(n) |
| iterator, for-each, `toString()` | array order, **sorted nahi** | O(n) |

Paanch baatein jo sabse zyada bugs bachaati hain:

**1. Default min-heap hai.** Max-heap ya objects ke liye comparator do:

```java
class HeapSetup {
    void examples() {
        PriorityQueue<Integer> minHeap = new PriorityQueue<>();
        PriorityQueue<Integer> maxHeap = new PriorityQueue<>(Collections.reverseOrder());

        // int[] {distance, index}: smaller distance first, ties broken by smaller index
        PriorityQueue<int[]> byDist = new PriorityQueue<>((a, b) ->
                a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));

        // Same order with Comparator helpers; the (int[] a) type is needed for inference in a chain
        PriorityQueue<int[]> byDist2 = new PriorityQueue<>(
                Comparator.comparingInt((int[] a) -> a[0]).thenComparingInt(a -> a[1]));
    }
}
```

**2. `(a, b) -> a - b` mat likho.** Subtraction overflow karta hai. `a = 1`, `b = Integer.MIN_VALUE` lo: `1 - (-2147483648)` = 2147483649, jo int mein nahi aata aur wrap hokar negative ban jaata hai. Comparator bolega "1 chhota hai MIN_VALUE se", aur heap chupchaap galat top dega. Hamesha `Integer.compare(a, b)` (max-heap ke liye `Integer.compare(b, a)`), `Long.compare`, `Double.compare`. Values chhoti hon (counts, 0–25 letters) tab bhi `Integer.compare` hi likho: habit bana lo, interviewer ise notice karta hai.

**3. Iteration sorted nahi hai.** `System.out.println(pq)` ya for-each loop array ka heap order dikhata hai. Sorted chahiye toh baar baar `poll()` karo (jo heap ko khaali kar deta hai), ya copy pe poll karo.

**4. `remove(Object)` O(n) hai.** Heap search nahi kar sakta, toh `remove(x)` pehle poora array scan karta hai, phir O(log n) mein property theek karta hai. Ek baar chalega; window ke har step pe chalaya toh O(n · k).

**5. Decrease-key nahi hai.** Kisi andar baithe element ki priority badalni ho (Dijkstra mein distance chhota hua, ya kisi class ka ratio badla), toh `PriorityQueue` ke paas koi method nahi. Aur andar rakhe object ka field badal diya toh heap ko pata hi nahi chalega, order chupchaap toot jaayega. Solution: **naya entry push karo** aur purane ko "stale" maan lo; jab woh top pe aaye, check karke phenk do. Isi ko **lazy deletion** kehte hain (aage poora section hai).

Do chhoti baatein aur: `null` daala toh `NullPointerException`, aur `PriorityQueue` thread-safe nahi hai (concurrent code mein `PriorityBlockingQueue`).

::: warn
Comparator **total order** hona chahiye: 0 tabhi return karo jab sach mein farak na pade ki pehle kaun nikle. Top K Frequent Words mein frequency barabar ho toh alphabetical order chahiye; sirf frequency compare ki toh heap tie ko kisi bhi taraf tod dega, aur answer kabhi sahi aayega, kabhi galat. Tie wala rule comparator mein likho, test case ke bharose mat chhodo.
:::

## Pattern 1: Top-K, heap of size k

"Array ke k sabse bade elements" (ya k-th largest). Teen tareeke:

1. **Sort**: O(n log n). Simple, lekin saare n elements ka order nikaal diya, jabki chahiye sirf k.
2. **Min-heap of size k**: O(n log k).
3. **Quickselect** ([Sorting](#/topic/dsa-11)): O(n) average, O(n²) worst; array modify karta hai aur poora data ek saath chahiye.

Heap wala idea: heap mein hamesha "ab tak ke k sabse bade" rakho. Naya element aaya:

- heap mein k se kam hain → daal do.
- warna, naya element heap ke **sabse chhote** se bada hai → sabse chhote ko nikaalo, naye ko daalo. Chhota ya barabar hai → ignore.

Sabse zaroori baat: **k largest ke liye min-heap**. Pehli baar ulta lagta hai, lekin socho: heap ka kaam hai "top-k club ka sabse kamzor member" turant batana, kyunki naye element ki takkar usi se hai. Club ka sabse kamzor = club ka minimum = min-heap ka root. Root ko **gatekeeper** samjho: usse bada hai toh andar aao, root bahar. End mein heap mein k largest hain, aur **root hi k-th largest hai**.

Saare n elements max-heap mein daal ke k baar poll karna bhi chalta hai, lekin woh O(n + k log n) time aur O(n) memory hai. Size-k heap ka asli fayda: **memory O(k)** aur **streaming**. Data ek ek karke aa raha ho (Kth Largest in a Stream), toh na sort chalega na quickselect; size-k heap har naye element pe O(log k) mein answer update kar deta hai.

| Tareeka | Time | Space | Streaming? | Input badalta hai? |
|---|---|---|---|---|
| Sort | O(n log n) | O(log n) se O(n) | ✗ | ✓ (ya copy banao) |
| Max-heap of all, k polls | O(n + k log n) | O(n) | ✗ | ✗ |
| Min-heap of size k | O(n log k) | O(k) | ✓ | ✗ |
| Quickselect | O(n) avg, O(n²) worst | O(1) | ✗ | ✓ |

Mirror rule: **k smallest / k closest → max-heap of size k** (club ka sabse kharab member = sabse bada distance = max-heap ka root). Shortcut yaad rakho: **jo element sabse pehle club se bahar jaayega, woh top pe hona chahiye.**

Top K Frequent Words ya K Weakest Rows mein comparison raw value pe nahi, kisi derived key (frequency, soldier count) pe hota hai, aur saath mein tie-break rule bhi. Wahan gatekeeper ka comparator poora ulta likhna padta hai: "sabse kharab pehle", ties mein bhi.

## Pattern 2: K-way merge

k sorted lists hain (total N elements), aur sab ko milake ek sorted sequence chahiye ([Linked List](#/topic/dsa-09) wala Merge k Sorted Lists yaad karo). Har step pe answer ka agla element kisi na kisi list ka **current head** hai, aur heads sirf k hain. Toh heap mein har list ka sirf ek element rakho, saath mein "kaunsi list, kaunsa index":

1. Har list ka pehla element heap mein daalo.
2. Min nikaalo, output mein lagao, aur **usi list** ka agla element heap mein daalo.
3. Heap khaali hone tak repeat.

Heap mein kabhi k se zyada entries nahi hoti, toh har step O(log k), total **O(N log k)**, space O(k). External sorting ka merge step bhi yahi hai.

Is pattern ke disguises:

- **News feed (Design Twitter)**: har followed user ki tweets time-sorted list hain; latest 10 chahiye → K-way merge (max-heap by time), 10 nikaalte hi ruk jao. Poora merge karna hi nahi hai.
- **Smallest range covering k lists**: heap mein har list ka ek element matlab ek "selection" jo saari lists ko cover karta hai, aur range = [heap ka min, current max]. Range sirf min ko aage badhaake hi chhoti ho sakti hai; max ko ek alag variable mein track karo.
- **k-th smallest across sorted lists / sorted matrix rows**: merge karte jao, k-th pop pe answer.

## Pattern 3: Two heaps (running median)

Numbers stream mein aa rahe hain aur har waqt median chahiye. Sorted list mein har insert O(n) hai. Idea: numbers ko do hisson mein baanto:

- `low`: chhoti aadhi, **max-heap** (top = chhoti aadhi ka sabse bada).
- `high`: badi aadhi, **min-heap** (top = badi aadhi ka sabse chhota).

Median inhi do tops ke beech baitha hai. Do rules maintain karo:

1. **Order rule**: `low` ka har element ≤ `high` ka har element, yaani `low.peek() <= high.peek()`.
2. **Size rule**: `low.size() == high.size()` ya `low.size() == high.size() + 1`. Extra element hamesha `low` mein. (Ulta convention bhi chalta hai, bas ek fix karo aur `findMedian` mein wahi assume karo.)

Median: sizes barabar → dono tops ka average; warna `low.peek()`. Har insert O(log n), median O(1).

Dono rules ek saath sambhaalne ki safe trick: naya number pehle `low` mein daalo, `low` ka top `high` mein bhejo (order rule pakka), aur agar ab `high` bada ho gaya toh uska top wapas `low` mein. Teen heap operations, if-else ka koi jungle nahi. Poora dry run Find Median tutorial mein hai.

Two heaps sirf median ke liye nahi hain. Jab bhi data do groups mein bantta ho aur har group ka best element chahiye, do heaps socho: Total Cost to Hire K Workers mein array ke dono ends ke candidates, Process Tasks Using Servers mein free servers aur busy servers.

## Pattern 4: Greedy + heap scheduling

Greedy ([Greedy](#/topic/dsa-16) topic aage aayega) mein har step pe "abhi ka best option" chahiye hota hai, aur options badalte rehte hain. Heap wahi best option O(log n) mein deta hai. Chaar common shapes:

**(a) Count-based, max-heap by remaining count.** Task Scheduler, Reorganize String, Longest Happy String: sabse zyada bachi hui cheez pehle use karo (warna end mein woh akeli phas jaayegi), lekin jo abhi use hui use thodi der heap se **bahar rakho** (cooldown). Bahar rakhne ke liye ek chhoti list ya ek `held` variable kaafi hai.

**(b) Unlock + choose.** IPO mein projects capital ke hisaab se unlock hote hain, Single-Threaded CPU mein tasks arrival time pe. Template:

```text
sort items by their unlock condition (capital needed / arrival time)
repeat:
    push every item that is unlocked now into a heap keyed by "how good"
    if the heap is empty: jump time forward (or stop)
    poll the best one and use it
```

Sort ek baar, pointer sirf aage badhta hai, aur heap "unlocked mein best" deta hai: O(n log n).

**(c) "Sabse pehle free kaun hoga?" → min-heap of end times.** Meeting rooms jaise questions ([Intervals](#/topic/dsa-15) mein poore aayenge): meetings start time se sort karo, chal rahi meetings ke end times min-heap mein rakho. Nayi meeting ke start tak jo khatam ho chuki (`heap.peek() <= start`), unhe nikaalo; heap ka size = abhi kitne rooms busy hain. Process Tasks Using Servers isi ka bada bhai hai.

**(d) Regret heap.** Furthest Building aur Minimum Refueling Stops: aage badhte jao, aur jo choices **past mein** li ja sakti thi unhe heap mein rakhte jao. Jab resource kam pade, tab decide karo ki past ki kaunsi choice best thi (sabse bada fuel station, sabse badi climb pe ladder) aur use "peeche jaake" le lo. Faisla tab tak taalo jab tak zaroorat na pade; heap batata hai ki taala hua best faisla kaunsa tha.

## Pattern 5: Frontier expansion

Kabhi candidates ka poora set bahut bada hota hai (n · m pairs), lekin uska structure sorted hai. Example: do sorted arrays, k sabse chhote pair sums chahiye. Saare n · m pairs bana ke sort karna O(nm log(nm)) hai. Observation: agar `(i, j)` answer mein hai, toh `(i, j − 1)` usse pehle aa chuka hoga, kyunki `nums2[j − 1] <= nums2[j]`. Matlab agla candidate hamesha kisi already-popped pair ka **padosi** hai.

Toh heap mein sirf **frontier** rakho, yaani abhi tak "khule" candidates. Pop karo, uske padosiyon ko push karo, k pops ke baad ruk jao.

Sabse bada jaal: **duplicates**. `(0, 0)` ke padosi `(1, 0)` aur `(0, 1)` hain, aur dono ka padosi `(1, 1)` hai: woh do baar push ho jaayega. Do fixes:

1. Ek `visited` set rakho (key `i * m + j`), push se pehle check karo.
2. Expansion ko ek direction mein baandh do: shuru mein saare `(i, 0)` daal do (k tak), aur pop pe sirf `(i, j + 1)` push karo. Ab har pair ka ek hi "parent" hai, toh duplicate ban hi nahi sakta.

Yahi idea k-th smallest element in a sorted matrix pe chalta hai (har row ek sorted list), aur K-th Smallest Prime Fraction pe (har denominator ki ek row). Trapping Rain Water II bhi frontier hai: boundary se andar ki taraf, hamesha sabse neechi diwaar se expand karo. Aur [Graphs II](#/topic/dsa-19) ka Dijkstra asal mein weighted graph pe min-heap wala frontier expansion hi hai.

## Lazy deletion: heap se "baad mein" hataao

Sliding Window Median lo: window size k, har step pe ek number aata hai aur ek purana nikalta hai. Two heaps median de dete hain, lekin purana number heap ke beech mein kahin pada hai, aur `remove(Object)` O(k) hai. n windows × O(k) = O(n · k): bade input pe TLE.

Lazy deletion ka funda: **abhi mat hataao, sirf yaad rakho ki ye hataana hai.**

- Ek `HashMap<Integer, Integer> delayed` rakho: value → kitni copies hataani baaki hain.
- Hataana ho toh `delayed` mein count badhao, aur us heap ka **valid size** (alag variable mein) ek kam karo. `heap.size()` pe ab bharosa nahi, kyunki usmein stale entries bhi baithi hain.
- Jab bhi kisi heap ke top pe stale value aaye (`delayed` mein hai), use poll karo aur count ghatao. Ise **prune** kehte hain. Rule: **top hamesha valid rakho**, kyunki median aur saare comparisons sirf top dekhte hain. Beech ki stale entries jab tak top pe na aayein, koi nuksaan nahi karti.

Har element zyada se zyada ek baar push aur ek baar pop hota hai, toh total O(n log n) hi rehta hai. Yahi trick Dijkstra mein bhi hai (purani, badi distance wali entry pop ho toh `if (d > dist[u]) continue;`), aur jab bhi "priority badal gayi" wali situation ho.

Alternative: `TreeMap<value, count>` ya indices ka `TreeSet`, jahan arbitrary delete seedha O(log k) hai. Code thoda lamba, logic seedha. Interview mein dono bolo.

## Heap vs TreeMap / TreeSet

[BST](#/topic/dsa-13) wala `TreeMap` bhi min aur max deta hai (`firstKey`, `lastKey`, `pollFirstEntry`). Toh kab kya?

| Zaroorat | `PriorityQueue` | `TreeMap` / `TreeSet` |
|---|---|---|
| Min (ya max) dekhna | O(1) | O(log n) |
| Insert / top hataana | O(log n) | O(log n) |
| Arbitrary element hataana | O(n) (ya lazy deletion) | O(log n) |
| Min **aur** max dono | ✗ (do heaps chahiye) | ✓ `first()` / `last()` |
| floor / ceiling / range queries | ✗ | ✓ |
| Duplicates | ✓ seedhe | `TreeSet` ✗, toh `TreeMap<value, count>` ya (value, index) pairs |
| n elements se build | O(n) heapify | O(n log n) |
| Sorted iteration | ✗ (poll karke hi, jo heap khaali karta hai) | ✓ |
| Memory / constant factor | ek array, cache-friendly | har entry ek node object, Red-Black balancing |

Rule: sirf "best element, baar baar" chahiye → heap (simple, tez, kam memory). Beech se delete, dono ends, ya order-based queries chahiye → `TreeMap` / `TreeSet`.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| k largest / k-th largest | Min-heap of size k (root = k-th largest); one-shot array pe quickselect bhi |
| k smallest / k closest | Max-heap of size k (root = sabse kharab jo abhi andar hai) |
| Stream mein k-th largest, har add ke baad | Min-heap of size k, `peek()` = answer |
| Top k by frequency / derived key, ties ke rule ke saath | Count map + size-k heap, comparator "worst first" (ties bhi ulte) |
| k sorted lists / arrays merge, ya unmein k-th smallest | K-way merge: har list ka ek head heap mein, O(N log k) |
| Saari lists ko cover karne wali sabse chhoti range | K-way merge + current max ka variable |
| Running median / median of a stream | Two heaps: `low` max-heap (extra element yahin), `high` min-heap |
| Sliding window median, ya heap se beech ka element hataana | Two heaps + lazy deletion (delayed map, valid sizes), ya `TreeMap` |
| Same cheez adjacent nahi / cooldown n | Max-heap by count + abhi use hua element hold pe |
| "Jo abhi afford / available hai, unmein best" (capital, arrival time) | Sort by unlock condition + heap of unlocked |
| Limited resource, faisla baad mein (ladders, refuel) | Regret heap: past choices heap mein, zaroorat pe best uthao |
| Baar baar max uthao, badlo, wapas rakho (stones, piles, pass ratio) | Max-heap simulation: poll → modify → offer |
| Sabse chhota free id / seat / server | Min-heap of free ids (+ counter for never-used), busy wale end time ki heap mein |
| k smallest pair sums, sorted matrix ka k-th, k-th fraction | Frontier expansion: seed ek column, pop pe sirf ek padosi push |
| Grid mein boundary se andar paani / weighted shortest path | Min-heap BFS (Dijkstra style) |

## Pitfalls jo heap questions mein sabse zyada fail karwaate hain

1. **Galat heap direction.** k largest ke liye max-heap of size k bana diya: ab root sabse bada hai, aur size k se upar jaate hi tum sabse bade ko hi bahar phenk rahe ho. k largest → min-heap, k smallest → max-heap.
2. **Comparator mein subtraction.** `(a, b) -> a - b` negative ya badi values pe overflow karta hai. `Integer.compare` / `Long.compare` / `Double.compare` likho. Sums ya products compare kar rahe ho toh pehle check karo ki woh khud int mein aate hain ya `long` chahiye.
3. **Ties bhool jaana.** "Barabar frequency pe alphabetically chhota", "barabar cost pe chhota index": ye rule comparator mein nahi likha toh heap tie ko kaise bhi todega. Aur size-k heap mein ye rule bhi **ulta** likhna padta hai, kyunki top pe sabse kharab chahiye.
4. **Stale entries ko valid maan lena.** Lazy deletion mein bina prune kiye `peek()` kiya, ya `heap.size()` ko window size maan liya, toh hataaya hua element median ban gaya. Valid size alag rakho, top hamesha prune karo.
5. **Loop mein `remove(Object)`.** Har call O(n). Ek baar theek hai, har step pe nahi.
6. **Heap ke andar baithe object ko mutate karna.** `pq.peek()[1]--` kiya toh heap ka order chupchaap toot gaya. Pehle `poll`, phir badlo, phir `offer`.
7. **Iteration ko sorted samajhna.** `for (int x : pq)` ya `new ArrayList<>(pq)` heap order deta hai, sorted order nahi.
8. **Khaali heap pe `poll()` ya `peek()`.** `null` aata hai, aur `int x = pq.poll();` pe unboxing `NullPointerException`. Loop condition mein `!pq.isEmpty()` pehle check karo.

::: interview
Heap question mein teen cheezein bol do, interviewer ko structure dikhta hai: (1) **"Heap mein kya hai aur kis order mein"**, jaise "min-heap of size k, top = abhi tak ka k-th largest" ya "har list ka current head". (2) **Heap ka max size**: k, n, ya k lists, kyunki complexity wahi tay karta hai (O(n log k) vs O(n log n)). (3) **Alternative ka trade-off**: "quickselect O(n) average hai lekin streaming pe nahi chalta", ya "TreeMap se arbitrary delete O(log n) mein hota; heap mein main lazy deletion karunga". Aur comparator likhte hi bol do: "subtraction nahi, `Integer.compare`, overflow se bachne ke liye".
:::

::: tutorial kth-largest-element-in-a-stream
#### Problem (apne words mein)
Ek class banao jo shuru mein `k` aur kuch numbers leti hai. Phir numbers ek ek karke `add` hote hain, aur har `add` ke baad ab tak aaye **saare** numbers mein k-th largest return karna hai (sorted descending mein k-th position; duplicates alag alag gine jaate hain). Shuru ki list mein k se ek kam number bhi ho sakte hain.

Example: k = 3, nums = [5, 1, 8]. `add(6)` → 5, `add(2)` → 5, `add(9)` → 6, `add(7)` → 7.

#### Brute force
Saare numbers ek list mein rakho; har `add` pe list sort karke `list.get(size - k)` lo: O(n log n) per add. Sorted list mein binary search se sahi jagah insert karo toh O(n) per add (shifting). Dono mein memory O(n), jabki chahiye sirf ek number.

#### Optimal intuition
Pattern: **min-heap of size k (gatekeeper)**. k-th largest jaanne ke liye sirf top k numbers yaad rakhne hain; baaki kabhi answer nahi ban sakte, kyunki numbers sirf aate hain, jaate nahi. Jo number abhi top k mein nahi hai, woh aage bhi kabhi nahi aayega.

Top k ko min-heap mein rakho. Root = top k ka sabse chhota = **k-th largest**, yaani answer `peek()` hai. Naya number root se bada hai toh root ki jagah le leta hai (poll + offer); chhota ya barabar hai toh top k pe koi asar nahi. Heap k se kam bhara ho toh bas daal do.

Constructor bhi yahi `add` logic reuse karta hai, toh shuru ke numbers alag se handle nahi karne padte.

#### Dry run
k = 3, nums = [5, 1, 8]. Heap ko `PriorityQueue` ke actual array order mein dikhaya hai (root pehle; baaki sorted nahi hota):

| Call | Heap pehle | Kya hua | Heap baad mein | Return |
|---|---|---|---|---|
| constructor: 5, 1, 8 | [] | size < 3, teeno andar | [1, 5, 8] | – |
| `add(6)` | [1, 5, 8] | 6 > root 1 → poll 1, offer 6 | [5, 8, 6] | 5 |
| `add(2)` | [5, 8, 6] | 2 ≤ root 5 → ignore | [5, 8, 6] | 5 |
| `add(9)` | [5, 8, 6] | 9 > 5 → poll 5, offer 9 | [6, 8, 9] | 6 |
| `add(7)` | [6, 8, 9] | 7 > 6 → poll 6, offer 7 | [7, 9, 8] | 7 |

Check: saare numbers [5, 1, 8, 6, 2, 9, 7] descending mein 9, 8, **7**. Heap mein sirf 3 numbers rahe, poore stream ke bawajood.

#### Java code
```java
class KthLargest {
    private final PriorityQueue<Integer> heap = new PriorityQueue<>();   // min-heap: the k largest so far
    private final int k;

    public KthLargest(int k, int[] nums) {
        this.k = k;
        for (int x : nums) add(x);
    }

    public int add(int val) {
        if (heap.size() < k) {
            heap.offer(val);                  // club not full yet: everyone gets in
        } else if (val > heap.peek()) {
            heap.poll();                      // the weakest of the top k leaves
            heap.offer(val);
        }
        return heap.peek();                   // root = smallest of the k largest = k-th largest
    }
}
```

#### Complexity
Time: constructor O(n log k), har `add` O(log k) — heap kabhi k se bada nahi hota. Space: O(k).

#### Common mistakes
- Max-heap lena: root sabse bada number dega, k-th nahi; aur size k pe rokne se sabse bade numbers hi bahar jaayenge.
- Heap ko badhne dena (saare numbers rakhna) aur har `add` pe k − 1 baar poll karke answer nikaalna: har call O(k log n) aur heap bhi barbaad.
- `heap.size() < k` wala case bhool jaana: shuru mein heap khaali hai, toh `heap.peek()` null deta hai aur `val > heap.peek()` pe `NullPointerException`.
- Har `add` mein `offer` ke baad `while (heap.size() > k) poll()` likhna galat nahi hai, lekin gatekeeper check (`val > heap.peek()`) chhote numbers ke liye heap ko chhoota hi nahi.
:::

::: tutorial kth-largest-element-in-an-array
#### Problem (apne words mein)
Ek integer array aur `k` diya hai. Array ko descending sort karne pe jo k-th element aata, woh return karo (distinct nahi; duplicates bhi gine jaate hain). Follow-up: poora sort kiye bina kar sakte ho?

Example: [7, 4, 9, 4, 1, 8], k = 3 → 7 (descending: 9, 8, 7, ...). Same array, k = 4 → 4.

#### Brute force
`Arrays.sort(nums)` aur `nums[n - k]` return karo. O(n log n) time, chhota aur sahi. Lekin saare n elements ka order nikaala, jabki chahiye sirf ek position. Interviewer turant poochhega "isse behtar?".

#### Optimal intuition
Do patterns, dono bolo:

1. **Min-heap of size k**: Kth Largest in a Stream wala hi idea. Har element offer karo; heap k se bada ho jaaye toh poll (sabse chhota bahar). Array khatam hone pe heap mein k largest bache, aur root k-th largest hai. O(n log k), O(k) memory, array ko chhoota nahi, aur streaming data pe bhi chalta hai.
2. **Quickselect** ([Sorting](#/topic/dsa-11) mein poora aaya tha): partition ke baad pivot apni final jagah pe hota hai; sirf us side mein jao jahan target index `n − k` hai. O(n) average, lekin O(n²) worst case (random pivot se lagbhag kabhi nahi), aur array badal jaata hai. Duplicates zyada hon toh 3-way partition zaroori, warna same values pe bhi quadratic ho sakta hai.

Interview line: "k chhota hai ya data stream hai toh heap; ek baar ka sawaal hai aur average O(n) chahiye toh quickselect."

#### Dry run
[7, 4, 9, 4, 1, 8], k = 3, heap version (offer, phir size > k ho toh poll). Heap array order mein:

| x | offer ke baad | size > 3? | poll ke baad |
|---|---|---|---|
| 7 | [7] | nahi | [7] |
| 4 | [4, 7] | nahi | [4, 7] |
| 9 | [4, 7, 9] | nahi | [4, 7, 9] |
| 4 | [4, 4, 9, 7] | haan, poll 4 | [4, 7, 9] |
| 1 | [1, 4, 9, 7] | haan, poll 1 | [4, 7, 9] |
| 8 | [4, 7, 9, 8] | haan, poll 4 | [7, 8, 9] |

`peek()` = 7. Dhyaan do, dono 4 alag elements ki tarah treat hue: ek chauthe step pe bahar gaya, doosra 8 aane pe.

#### Java code
Heap (O(n log k)):

```java
class Solution {
    public int findKthLargest(int[] nums, int k) {
        PriorityQueue<Integer> heap = new PriorityQueue<>();   // min-heap of the k largest seen so far
        for (int x : nums) {
            heap.offer(x);
            if (heap.size() > k) heap.poll();                  // drop the smallest of k + 1
        }
        return heap.peek();                                    // smallest of the k largest
    }
}
```

Quickselect with 3-way partition (O(n) average):

```java
class Solution {
    private final Random rnd = new Random();

    public int findKthLargest(int[] nums, int k) {
        int target = nums.length - k;                // k-th largest = (n - k)-th smallest, 0-based
        int lo = 0, hi = nums.length - 1;
        while (true) {
            int pivot = nums[lo + rnd.nextInt(hi - lo + 1)];
            int lt = lo, i = lo, gt = hi;            // after the loop: [< pivot][== pivot][> pivot]
            while (i <= gt) {
                if (nums[i] < pivot) swap(nums, lt++, i++);
                else if (nums[i] > pivot) swap(nums, i, gt--);
                else i++;
            }
            if (target < lt) hi = lt - 1;            // answer is in the smaller part
            else if (target > gt) lo = gt + 1;       // answer is in the bigger part
            else return pivot;                       // target landed in the == pivot block
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

#### Complexity
Heap: Time O(n log k) — n offers, heap size ≤ k + 1. Space O(k).
Quickselect: Time O(n) average (n + n/2 + n/4 + ...), O(n²) worst case. Space O(1).

#### Common mistakes
- Max-heap mein saare daal ke k baar poll karna: chalta hai, lekin O(n + k log n) time aur O(n) memory; "heap of size k" ka point hi chhoot gaya.
- k-th largest ko k-th smallest ke index pe dhoondhna: quickselect mein target `n − k` hai, `k − 1` nahi.
- Quickselect mein fixed pivot (pehla/aakhri element) aur 2-way partition: sorted ya all-equal input pe O(n²), aur aise test cases LeetCode pe hain.
- "Distinct k-th largest" samajh lena aur duplicates hata dena: question duplicates ko alag ginta hai.
:::

::: tutorial k-closest-points-to-origin
#### Problem (apne words mein)
2D plane pe points ki list aur `k` diya hai. Origin (0, 0) se sabse paas wale k points return karo (normal Euclidean distance). Output kisi bhi order mein chalega, aur answer unique hai.

Example: points = [[3, 3], [−1, 2], [4, −4], [1, 0], [2, −2]], k = 2 → [[−1, 2], [1, 0]] (squared distances 18, 5, 32, 1, 8).

#### Brute force
Points ko distance se sort karo, pehle k lo. O(n log n) time. Kaam karta hai, lekin saare points ka order nikaal diya, jabki chahiye sirf k.

#### Optimal intuition
Pattern: **max-heap of size k** (Top-K ka mirror). "k sabse chhote" chahiye, toh club ka sabse kharab member = jo **sabse door** hai. Wahi top pe hona chahiye, kyunki naye point ki takkar usi se hai. Isliye distance pe **max-heap**.

Naya point top se paas hai → top bahar, naya andar. Door ya barabar hai → ignore.

Do chhoti tricks:

- `sqrt` ki zaroorat nahi: `x² + y²` ka order wahi hai jo asli distance ka (sqrt increasing function hai), aur integers mein rehne se floating-point ke jhanjhat bhi nahi. Coordinates ≤ 10^4 hain, toh x² + y² ≤ 2·10^8, int mein aaraam se.
- Comparator `Integer.compare(dist(b), dist(a))`: b pehle, matlab ulta order, matlab max-heap.

Quickselect (distance pe) bhi O(n) average mein karta hai; heap wala streaming pe bhi chalta hai.

#### Dry run
points = [[3, 3], [−1, 2], [4, −4], [1, 0], [2, −2]], k = 2. Heap mein points hain, yahan unki squared distance dikhayi hai (top = sabse door):

| Point | d² | Kya hua | Heap (d², top pehle) |
|---|---|---|---|
| [3, 3] | 18 | size < 2, andar | [18] |
| [−1, 2] | 5 | size < 2, andar | [18, 5] |
| [4, −4] | 32 | 32 ≥ top 18 → ignore | [18, 5] |
| [1, 0] | 1 | 1 < 18 → poll 18, offer | [5, 1] |
| [2, −2] | 8 | 8 ≥ top 5 → ignore | [5, 1] |

Answer: d² = 5 aur 1 wale points, yaani [−1, 2] aur [1, 0].

#### Java code
```java
class Solution {
    public int[][] kClosest(int[][] points, int k) {
        // Max-heap by squared distance: the top is the farthest point we are still keeping
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(dist(b), dist(a)));
        for (int[] p : points) {
            if (heap.size() < k) {
                heap.offer(p);
            } else if (dist(p) < dist(heap.peek())) {
                heap.poll();                       // drop the farthest of the current k
                heap.offer(p);
            }
        }
        int[][] result = new int[k][];
        for (int i = 0; i < k; i++) result[i] = heap.poll();
        return result;
    }

    private int dist(int[] p) {
        return p[0] * p[0] + p[1] * p[1];          // squared distance: same order as the real one
    }
}
```

#### Complexity
Time: O(n log k) — har point pe zyada se zyada ek poll + offer, heap size ≤ k. Space: O(k).

#### Common mistakes
- Min-heap by distance lena aur size k pe poll karna: sabse **paas** wala bahar phenk doge.
- `Math.sqrt` ya `double` distance use karna: zaroorat nahi, aur comparator mein doubles ko subtract karke `(int)` cast kiya toh 0.4 jaise differences 0 ban jaate hain.
- Comparator mein `dist(b) - dist(a)` likhna: yahan values chhoti hain toh bach gaye, lekin aadat galat hai. Coordinates bade hon toh `long` distance aur `Long.compare`.
- Result ke liye heap pe iterate karke order ki chinta karna: order maanga hi nahi, `poll` ya iteration dono theek.
:::

::: tutorial task-scheduler
#### Problem (apne words mein)
Tasks ki list hai (har task ek capital letter A–Z) aur ek cooldown `n`. CPU har time unit mein ya ek task chalata hai ya idle rehta hai. Same letter ke do runs ke beech kam se kam `n` units ka gap hona chahiye. Saare tasks khatam karne mein minimum kitne units lagenge?

Example: tasks = [A, A, A, B, B], n = 2 → 7 (A B idle A B idle A). tasks = [A, B, C, D], n = 3 → 4 (koi letter repeat nahi, idle ki zaroorat nahi).

#### Brute force
Har time unit pe saare allowed choices (koi bhi available task, ya idle) try karo, backtracking se: exponential. Ya koi bhi available task utha lo (jaise alphabetical): fast hai lekin galat. tasks = [A, A, B, B, B], n = 1: alphabetical se A B A B idle B = 6, jabki optimal B A B A B = 5. Kaunsa task pehle, ye matter karta hai.

#### Optimal intuition
Pattern: **greedy + max-heap by remaining count** (aur ek closed-form formula).

Greedy: har round mein **sabse zyada bache hue task pehle**. Kyun? Jis task ki copies sabse zyada hain, wahi bottleneck hai: uski har do copies ke beech n ka gap chahiye. Use der se shuru kiya toh end mein woh akela bachega aur uske beech sirf idle bharne padenge.

Simulation: time ko rounds mein socho, har round mein `n + 1` slots. Ek round mein ek letter ek hi baar chal sakta hai (do baar chala toh gap < n). Toh har round:

1. Max-heap se `n + 1` tak alag alag tasks nikaalo (sabse zyada count wale pehle), har ek ka count 1 ghatao.
2. Jinka count bacha, unhe round ke **baad** wapas heap mein daalo (round ke beech daala toh wahi letter isi round mein phir nikal aayega).
3. Heap abhi bhi non-empty hai toh round poora chala: `time += n + 1` (khaali slots = idle). Khaali ho gaya toh ye aakhri round hai, aur trailing idle ki zaroorat nahi: `time += jitne tasks chale`.

Formula (heap ke bina): sabse frequent task `maxFreq` baar aata hai. Uske beech `maxFreq − 1` gaps, har ek `n` wide: skeleton `A _ _ A _ _ A` ki length `(maxFreq − 1)·(n + 1) + 1` hai. Jitne letters exactly `maxFreq` baar aate hain (`countMax`), woh sab aakhri row mein ek ek slot jodte hain: `(maxFreq − 1)·(n + 1) + countMax`. Baaki tasks gaps mein fit ho jaate hain. Agar tasks gaps se zyada hain, toh idle ki zaroorat hi nahi, answer `tasks.length`. Isliye answer = `max(tasks.length, frame)`.

#### Dry run
tasks = [A, A, A, B, B, C], n = 2 → counts A3, B2, C1. Heap mein sirf counts hain:

| Round | Heap shuru mein | Is round chale | Wapas daale | Heap baad mein | time |
|---|---|---|---|---|---|
| 1 | [3, 2, 1] | A, B, C (3 slots bhare) | A2, B1 | [2, 1] | 0 + 3 = 3 |
| 2 | [2, 1] | A, B, idle | A1 | [1] | 3 + 3 = 6 |
| 3 | [1] | A | – | [] | 6 + 1 = 7 |

Schedule: A B C | A B idle | A = 7. Formula: maxFreq = 3, countMax = 1 → (3 − 1)·3 + 1 = 7; max(6, 7) = 7. Dono match.

#### Java code
Heap simulation:

```java
class Solution {
    public int leastInterval(char[] tasks, int n) {
        int[] count = new int[26];
        for (char t : tasks) count[t - 'A']++;
        PriorityQueue<Integer> heap = new PriorityQueue<>(Collections.reverseOrder());  // remaining counts
        for (int c : count) if (c > 0) heap.offer(c);

        int time = 0;
        List<Integer> used = new ArrayList<>();
        while (!heap.isEmpty()) {
            int slots = n + 1;                       // one round: each task at most once
            int done = 0;
            used.clear();
            while (done < slots && !heap.isEmpty()) {
                int c = heap.poll();                 // the most frequent remaining task goes first
                if (c > 1) used.add(c - 1);
                done++;
            }
            for (int c : used) heap.offer(c);        // back only after the round, never inside it
            time += heap.isEmpty() ? done : slots;   // last round needs no idle tail
        }
        return time;
    }
}
```

Formula (O(T), sabse chhota code):

```java
class Solution {
    public int leastInterval(char[] tasks, int n) {
        int[] count = new int[26];
        int maxFreq = 0;
        for (char t : tasks) maxFreq = Math.max(maxFreq, ++count[t - 'A']);
        int countMax = 0;
        for (int c : count) if (c == maxFreq) countMax++;
        int frame = (maxFreq - 1) * (n + 1) + countMax;   // "A _ _ A _ _ A" skeleton + last row
        return Math.max(frame, tasks.length);            // enough tasks to fill every gap: no idle
    }
}
```

#### Complexity
Time: O(T) — T = tasks.length. Heap mein zyada se zyada 26 counts hain, toh har heap op O(log 26) = constant, aur total polls = T. Formula bhi O(T). Space: O(1) (26 size).

#### Common mistakes
- Aakhri round mein bhi `n + 1` jodna: trailing idles gine jaate hain aur answer bada aata hai.
- Formula mein `max(..., tasks.length)` bhool jaana: n = 0 ya bahut saare alag letters pe frame chhota nikalta hai.
- `countMax` bhool ke sirf `+ 1` karna: [A, A, B, B], n = 2 pe 4 aayega, sahi 5 hai (A B idle A B).
- Round ke beech hi decremented count heap mein wapas daal dena: wahi letter isi round mein dobara nikal aata hai, cooldown toot jaata hai.
:::

::: tutorial find-median-from-data-stream
#### Problem (apne words mein)
Ek `MedianFinder` class banao: `addNum(num)` stream se ek number jodta hai, aur `findMedian()` ab tak ke saare numbers ka median deta hai. Count odd ho toh beech wala, even ho toh beech ke do ka average (double).

Example: `addNum(4)`, `addNum(9)` → `findMedian()` = 6.5; phir `addNum(1)` → `findMedian()` = 4.0.

#### Brute force
Saare numbers ek list mein rakho aur `findMedian` pe sort karo: har query O(n log n). Thoda behtar: list ko sorted rakho (binary search se jagah dhoondho, wahan insert): `findMedian` O(1), lekin har insert O(n) shifting. 10^5 calls pe O(n²) territory.

#### Optimal intuition
Pattern: **two heaps**. Median ko sirf beech ke ek ya do numbers se matlab hai; baaki ka order bekaar hai. Toh numbers ko do hisson mein baanto:

- `low` = chhoti aadhi, **max-heap**, top = chhoti aadhi ka sabse bada.
- `high` = badi aadhi, **min-heap**, top = badi aadhi ka sabse chhota.

Rules: (1) `low` ka har number ≤ `high` ka har number, aur (2) `low` ka size `high` ke barabar ya ek zyada. Tab median = `low.peek()` (odd) ya dono tops ka average (even).

`addNum` ki trick jo dono rules ek saath sambhaalti hai, bina case analysis ke:

1. `low.offer(num)`.
2. `high.offer(low.poll())`: `low` ka sabse bada `high` mein gaya. Ab jo bhi `high` mein hai, woh `low` ke har number se bada ya barabar hai: order rule pakka.
3. Agar `high.size() > low.size()`: `low.offer(high.poll())`. Size rule wapas.

#### Dry run
Stream: 5, 15, 1, 3, 8.

| addNum | Step 1–2 ke baad (low → high) | Step 3 (size fix) | low (max-heap) | high (min-heap) | median |
|---|---|---|---|---|---|
| 5 | low {}, high {5} | high bada → 5 wapas low | {5} | {} | 5.0 |
| 15 | low {5, 15} → 15 high mein | sizes 1, 1 → theek | {5} | {15} | (5 + 15) / 2 = 10.0 |
| 1 | low {5, 1} → 5 high mein: high {5, 15} | high bada → 5 wapas | {5, 1} | {15} | 5.0 |
| 3 | low {5, 3, 1} → 5 high mein | sizes 2, 2 → theek | {3, 1} | {5, 15} | (3 + 5) / 2 = 4.0 |
| 8 | low {8, 3, 1} → 8 high mein: high {5, 8, 15} | high bada → 5 wapas | {5, 3, 1} | {8, 15} | 5.0 |

Check: sorted [1, 3, 5, 8, 15], median 5. Chauthe step pe sorted [1, 3, 5, 15], median (3 + 5) / 2 = 4. Dhyaan do, 3 aaya toh `low` mein gaya, aur purana 5 `high` mein chala gaya: order rule ne khud sab sambhaal liya.

#### Java code
```java
class MedianFinder {
    private final PriorityQueue<Integer> low = new PriorityQueue<>(Collections.reverseOrder()); // smaller half
    private final PriorityQueue<Integer> high = new PriorityQueue<>();                          // bigger half

    public MedianFinder() {}

    public void addNum(int num) {
        low.offer(num);
        high.offer(low.poll());              // biggest of the small half moves up: order rule holds
        if (high.size() > low.size()) {
            low.offer(high.poll());          // size rule: low keeps the extra element
        }
    }

    public double findMedian() {
        if (low.size() > high.size()) return low.peek();
        return ((long) low.peek() + high.peek()) / 2.0;   // long: the sum of two big ints can overflow
    }
}
```

Follow-ups jo poochhe jaate hain: saare numbers [0, 100] mein hain → 101 size ka count array, median count walk se (O(100)). 99% numbers [0, 100] mein hain → wahi count array, aur range ke bahar wale numbers ke liye do counters (ya do chhoti lists), kyunki median kabhi unmein nahi girega.

#### Complexity
Time: `addNum` O(log n) — teen ya chaar heap operations. `findMedian` O(1) — sirf do peeks. Space: O(n).

#### Common mistakes
- Dono heaps min-heap bana dena: `low` ka top chhoti aadhi ka **sabse chhota** dega, median nahi.
- Sirf size balance karna, order nahi: naya number seedha `low` mein daala (sizes theek), lekin woh `high` ke top se bada tha. Ab `low.peek() > high.peek()` aur median galat.
- `(low.peek() + high.peek()) / 2` likhna: int division (5 + 4 = 9, 9 / 2 = 4 instead of 4.5), aur bade numbers pe overflow. `2.0` se divide karo, sum `long` mein.
- Extra element `addNum` mein `low` mein rakha, lekin `findMedian` mein `high.peek()` return kiya: convention ek jagah fix karo.
:::

::: tutorial reorganize-string
#### Problem (apne words mein)
Lowercase string `s` di hai. Uske characters ko aise rearrange karo ki koi do adjacent characters same na hon. Koi bhi valid arrangement return karo; possible hi na ho toh empty string.

Example: "aaabc" → "abaca" (ya "acaba", koi bhi chalega). "aaab" → "" (teen a ko alag rakhne ke liye kam se kam do aur letters chahiye).

#### Brute force
Saare permutations generate karo aur pehla valid wala return karo: O(n! · n). 10 characters pe hi lakhon permutations; 500 pe sochna bhi bekaar.

#### Optimal intuition
Pehle feasibility: sabse frequent letter ki count `maxCount` hai. Use alag rakhne ke liye har do copies ke beech kam se kam ek aur letter chahiye, toh `maxCount ≤ (n + 1) / 2` hona zaroori hai (n = 5 pe 3 tak chalega: a _ a _ a). Ye condition kaafi bhi hai: greedy hamesha arrangement bana leta hai.

Pattern: **max-heap greedy placement with a held element** (Task Scheduler with n = 1). Har step pe:

1. Heap se **sabse zyada bacha hua** letter nikaalo aur append karo. Sabse frequent pehle kyun? Wahi end mein akela phas sakta hai; use jaldi jaldi kharch karo.
2. Jo letter abhi lagaya, woh agle step pe nahi lag sakta. Use heap mein wapas mat daalo; ek `held` variable mein rakho.
3. Pichhle step ka `held` letter (agar count bacha hai) ab heap mein wapas jaata hai.

Comparator: count descending, aur tie pe letter ascending, taaki order poori tarah defined ho.

Ek aur O(n) tareeka bhi hai: sabse frequent letter ko even indices (0, 2, 4, ...) pe bharo, phir baaki letters ko bache hue even aur phir odd indices pe. Heap wala zyada general hai: wahi code "k distance apart" jaise follow-ups mein queue lagake chal jaata hai.

#### Dry run
s = "aaabbc" → counts a3, b2, c1. n = 6, (6 + 1) / 2 = 3 ≥ 3, possible.

| Step | Heap (letter·count, top pehle) | Poll & append | Result | `held` wapas heap mein? | Naya `held` |
|---|---|---|---|---|---|
| 1 | a3, b2, c1 | a | "a" | – | a2 |
| 2 | b2, c1 | b | "ab" | a2 → haan | b1 |
| 3 | a2, c1 | a | "aba" | b1 → haan | a1 |
| 4 | b1, c1 | b (tie, b < c) | "abab" | a1 → haan | b0 |
| 5 | a1, c1 | a | "ababa" | b0 → nahi (count 0) | a0 |
| 6 | c1 | c | "ababac" | a0 → nahi | c0 |

Length 6 = n, return "ababac". Impossible case "aaab": a, b, a append honge, phir heap khaali aur held mein a1 bacha; length 3 < 4 → "". (Upar wala feasibility check isse pehle hi "" return kar deta.)

#### Java code
```java
class Solution {
    public String reorganizeString(String s) {
        int[] count = new int[26];
        for (char c : s.toCharArray()) count[c - 'a']++;

        // {letter, remaining}: higher count first, ties by letter, so the order is fully defined
        PriorityQueue<int[]> heap = new PriorityQueue<>((x, y) ->
                x[1] != y[1] ? Integer.compare(y[1], x[1]) : Integer.compare(x[0], y[0]));
        for (int i = 0; i < 26; i++) {
            if (count[i] > (s.length() + 1) / 2) return "";      // one letter is too frequent
            if (count[i] > 0) heap.offer(new int[]{i, count[i]});
        }

        StringBuilder sb = new StringBuilder();
        int[] held = null;                                        // letter used in the last step
        while (!heap.isEmpty()) {
            int[] cur = heap.poll();                              // most frequent letter allowed now
            sb.append((char) ('a' + cur[0]));
            cur[1]--;
            if (held != null && held[1] > 0) heap.offer(held);    // last step's letter is allowed again
            held = cur;
        }
        return sb.length() == s.length() ? sb.toString() : "";
    }
}
```

#### Complexity
Time: O(n log 26) = O(n) — har character ek poll aur zyada se zyada ek offer, heap mein ≤ 26 letters. Space: O(26) heap + O(n) output.

#### Common mistakes
- Abhi lagaya letter turant heap mein wapas daal dena: woh agle step pe phir top pe aa sakta hai ("aa...").
- "Har step pe top do letters nikaalo, dono append karo" wala popular version comparator sirf count pe rakh ke likhna. Count barabar ho toh kaun pehle nikle, ye heap ke andar ke order pe chhoot jaata hai. Jaise dono ko wapas daalne ka order ulta kar do (pehle b, phir a), toh "aabb" ka output "abba" aata hai. Tie ko comparator mein letter se todo, ya upar wala held-letter version lo, jo ties pe depend hi nahi karta.
- Count 0 wale letter ko heap mein wapas daalna: woh dobara append ho jaayega.
- Feasibility mein `n / 2` likhna: "aab" (n = 3, max 2) possible hai ("aba"), lekin 2 > 3 / 2 = 1 bolke "" return ho jaayega. Sahi bound `(n + 1) / 2`.
:::

::: practice last-stone-weight
@hint
Har turn mein do sabse bhaari stones chahiye, aur takkar ka result wapas pool mein jaata hai. "Sabse bada, baar baar" kaun deta hai?
@approach
Max-heap simulation. Saare stones max-heap mein daalo. Jab tak heap mein ek se zyada stone hai: `y = poll()` (sabse bhaari), `x = poll()` (doosra); agar `y != x` toh `y − x` wapas offer karo. End mein heap khaali hai toh 0, warna `peek()`.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int lastStoneWeight(int[] stones) {
        PriorityQueue<Integer> heap = new PriorityQueue<>(Collections.reverseOrder());
        for (int s : stones) heap.offer(s);
        while (heap.size() > 1) {
            int y = heap.poll(), x = heap.poll();     // the two heaviest, y >= x
            if (y != x) heap.offer(y - x);            // the leftover goes back into the pool
        }
        return heap.isEmpty() ? 0 : heap.peek();
    }
}
```
:::

::: practice top-k-frequent-words
@hint
Pehle frequencies gino. Phir size-k heap: top pe "sabse kharab" word chahiye. Barabar frequency pe kharab kaun hai, alphabetically chhota ya bada?
@approach
Count map + size-k min-heap, comparator "worst first": kam frequency pehle; frequency barabar ho toh alphabetically **bada** word pehle (kyunki ranking mein woh neeche hai). Har distinct word offer karo, size k se upar jaaye toh poll. End mein heap se poll karte jao (worst → best) aur list reverse karo.

Time: O(N + m log k), N = words, m = distinct words. Space: O(m).

```java
class Solution {
    public List<String> topKFrequent(String[] words, int k) {
        Map<String, Integer> freq = new HashMap<>();
        for (String w : words) freq.merge(w, 1, Integer::sum);

        // Worst word on top: lower frequency first; same frequency -> alphabetically larger first
        PriorityQueue<String> heap = new PriorityQueue<>((a, b) -> {
            int fa = freq.get(a), fb = freq.get(b);
            return fa != fb ? Integer.compare(fa, fb) : b.compareTo(a);
        });
        for (String w : freq.keySet()) {
            heap.offer(w);
            if (heap.size() > k) heap.poll();             // drop the worst of k + 1
        }
        List<String> result = new ArrayList<>();
        while (!heap.isEmpty()) result.add(heap.poll());  // worst ... best
        Collections.reverse(result);
        return result;
    }
}
```
:::

::: practice design-twitter
@hint
Har user ki tweets apne aap time ke order mein hain (append hoti jaati hain). News feed = kuch sorted lists ko milake latest 10. Ye kaunsa pattern hai, aur poora merge karna zaroori hai?
@approach
K-way merge, sirf 10 tak. Ek global counter har tweet ko timestamp deta hai. `tweets`: userId → list of {time, tweetId}. `following`: userId → set.

`getNewsFeed`: user khud + uske followees. Har ek ki list ka **aakhri** (latest) tweet max-heap (by time) mein daalo, saath mein user aur index. Poll karo, feed mein jodo, aur usi user ka pichhla tweet (index − 1) push karo; 10 hone pe ruk jao. User khud ko follow/unfollow kare toh bhi feed mein uske tweets aane chahiye, isliye khud ko feed banate waqt alag se jodo, set mein nahi.

Time: post/follow/unfollow O(1); getNewsFeed O(F + 10 log F), F = followees. Space: O(tweets + follows).

```java
class Twitter {
    private int time = 0;
    private final Map<Integer, List<int[]>> tweets = new HashMap<>();     // user -> {time, tweetId}
    private final Map<Integer, Set<Integer>> following = new HashMap<>();

    public Twitter() {}

    public void postTweet(int userId, int tweetId) {
        tweets.computeIfAbsent(userId, u -> new ArrayList<>()).add(new int[]{time++, tweetId});
    }

    public List<Integer> getNewsFeed(int userId) {
        Set<Integer> users = new HashSet<>(following.getOrDefault(userId, Set.of()));
        users.add(userId);                                     // own tweets are always in the feed
        // {time, tweetId, userId, index in that user's list}; latest first
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(b[0], a[0]));
        for (int u : users) {
            List<int[]> list = tweets.get(u);
            if (list == null || list.isEmpty()) continue;
            int i = list.size() - 1;
            heap.offer(new int[]{list.get(i)[0], list.get(i)[1], u, i});
        }
        List<Integer> feed = new ArrayList<>();
        while (!heap.isEmpty() && feed.size() < 10) {
            int[] top = heap.poll();
            feed.add(top[1]);
            int i = top[3] - 1;                                // the same user's previous tweet
            if (i >= 0) {
                int[] t = tweets.get(top[2]).get(i);
                heap.offer(new int[]{t[0], t[1], top[2], i});
            }
        }
        return feed;
    }

    public void follow(int followerId, int followeeId) {
        following.computeIfAbsent(followerId, u -> new HashSet<>()).add(followeeId);
    }

    public void unfollow(int followerId, int followeeId) {
        Set<Integer> set = following.get(followerId);
        if (set != null) set.remove(followeeId);
    }
}
```
:::

::: practice find-k-pairs-with-smallest-sums
@hint
Saare n·m pairs mat banao. Arrays sorted hain, toh `(i, j)` se pehle `(i, j − 1)` zaroor aata hai. Shuru mein heap mein kaunse pairs daaloge, aur pop ke baad kis ek padosi ko?
@approach
Frontier expansion. Har `i < min(k, n1)` ke liye `(i, 0)` heap mein seed karo (min-heap by `nums1[i] + nums2[j]`). k baar: sabse chhota pair pop karo, answer mein jodo, aur sirf `(i, j + 1)` push karo. Har pair ka ek hi parent hai (`(i, j − 1)`), toh duplicates ban hi nahi sakte, visited set ki zaroorat nahi.

Sum `Integer.compare` se compare karo: values ±10^9 tak hain, sum ±2·10^9 int mein aata hai, lekin do sums ka **difference** (subtraction wala comparator) overflow karega.

Time: O(k log min(k, n1)). Space: O(min(k, n1)).

```java
class Solution {
    public List<List<Integer>> kSmallestPairs(int[] nums1, int[] nums2, int k) {
        // {i, j} ordered by nums1[i] + nums2[j]
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) ->
                Integer.compare(nums1[a[0]] + nums2[a[1]], nums1[b[0]] + nums2[b[1]]));
        for (int i = 0; i < Math.min(k, nums1.length); i++) heap.offer(new int[]{i, 0});  // column 0

        List<List<Integer>> result = new ArrayList<>();
        while (result.size() < k && !heap.isEmpty()) {
            int[] cur = heap.poll();
            int i = cur[0], j = cur[1];
            result.add(List.of(nums1[i], nums2[j]));
            if (j + 1 < nums2.length) heap.offer(new int[]{i, j + 1});   // the only neighbour we expand
        }
        return result;
    }
}
```
:::

::: practice sliding-window-median
@hint
Two heaps se median milta hai. Problem: window se nikalne wala number heap ke beech mein kahin hai, aur `remove(Object)` O(k) hai. Kya use "baad mein" hataaya ja sakta hai, jab woh top pe aaye?
@approach
Two heaps + lazy deletion. `low` (max-heap) aur `high` (min-heap), extra element `low` mein. `delayed`: value → kitni copies hataani baaki. `lowSize` / `highSize` = sirf valid elements (heap ke `size()` mein stale entries bhi hain).

- **add(x)**: `x <= low.peek()` toh `low` mein, warna `high` mein; valid size badhao; rebalance.
- **remove(x)**: `delayed[x]++`. `x <= low.peek()` toh woh `low` ka hai: `lowSize--`, aur agar `x` hi top hai toh prune(low). Warna `high` ke saath same. Rebalance.
- **rebalance**: `lowSize > highSize + 1` toh `low` ka top `high` mein (phir prune(low)); `lowSize < highSize` toh ulta.
- **prune(heap)**: jab tak top `delayed` mein hai, poll karo aur count ghatao. Invariant: dono tops hamesha valid.

Median: k odd → `low.peek()`, warna `(low.peek() + high.peek()) / 2.0` double mein (values `Integer.MAX_VALUE` tak ho sakti hain). Alternative: indices ka `TreeSet` (value, index se compare), arbitrary delete O(log k).

Time: O(n log n). Space: O(n) (stale entries jama ho sakti hain).

```java
class Solution {
    private final PriorityQueue<Integer> low = new PriorityQueue<>(Collections.reverseOrder()); // smaller half
    private final PriorityQueue<Integer> high = new PriorityQueue<>();                          // bigger half
    private final Map<Integer, Integer> delayed = new HashMap<>();   // value -> copies still to remove
    private int lowSize, highSize;                                   // live elements only

    public double[] medianSlidingWindow(int[] nums, int k) {
        low.clear(); high.clear(); delayed.clear();
        lowSize = highSize = 0;
        double[] result = new double[nums.length - k + 1];
        for (int i = 0; i < nums.length; i++) {
            add(nums[i]);
            if (i >= k) remove(nums[i - k]);
            if (i >= k - 1) {
                result[i - k + 1] = (k % 2 == 1) ? low.peek() : ((double) low.peek() + high.peek()) / 2.0;
            }
        }
        return result;
    }

    private void add(int x) {
        if (low.isEmpty() || x <= low.peek()) { low.offer(x); lowSize++; }
        else { high.offer(x); highSize++; }
        rebalance();
    }

    private void remove(int x) {
        delayed.merge(x, 1, Integer::sum);           // physically removed later, when it reaches a top
        if (x <= low.peek()) {
            lowSize--;
            if (x == low.peek()) prune(low);
        } else {
            highSize--;
            if (x == high.peek()) prune(high);
        }
        rebalance();
    }

    private void rebalance() {
        if (lowSize > highSize + 1) {
            high.offer(low.poll()); lowSize--; highSize++;
            prune(low);
        } else if (lowSize < highSize) {
            low.offer(high.poll()); highSize--; lowSize++;
            prune(high);
        }
    }

    // Pops deleted values sitting on top, so peek() always shows a live element.
    private void prune(PriorityQueue<Integer> heap) {
        while (!heap.isEmpty()) {
            Integer d = delayed.get(heap.peek());
            if (d == null) break;
            int top = heap.poll();
            if (d == 1) delayed.remove(top); else delayed.put(top, d - 1);
        }
    }
}
```
:::

::: practice ipo
@hint
Jitna capital hai, us se jo projects start ho sakte hain unmein sabse zyada profit wala lo. Capital kabhi ghatta nahi, toh "afford kar sakte hain" wala set sirf badhta hai. Sort + kaunsi heap?
@approach
Unlock + choose. Projects ko required capital se sort karo, ek pointer rakho. k rounds: pointer se jitne projects ab afford ho sakte hain (`capital <= w`) unke profits max-heap mein daalo; heap khaali hai toh ruk jao (kuch start nahi ho sakta, aur aage bhi nahi hoga); warna `w += poll()`.

Greedy kyun sahi: profit non-negative hai, toh abhi sabse bada profit lene se capital zyada se zyada badhta hai, aur bada capital future ka affordable set bhi bada hi karta hai. Koi doosri choice isse behtar position mein nahi le jaati.

Time: O(n log n + k log n). Space: O(n).

```java
class Solution {
    public int findMaximizedCapital(int k, int w, int[] profits, int[] capital) {
        int n = profits.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Integer.compare(capital[a], capital[b]));   // by capital needed

        PriorityQueue<Integer> affordable = new PriorityQueue<>(Collections.reverseOrder());  // profits
        int p = 0;
        for (int round = 0; round < k; round++) {
            while (p < n && capital[order[p]] <= w) affordable.offer(profits[order[p++]]);   // unlock
            if (affordable.isEmpty()) break;              // nothing can be started now or later
            w += affordable.poll();                       // best unlocked project
        }
        return w;
    }
}
```
:::

::: practice ugly-number-ii
@hint
Har ugly number (1 ke alaawa) kisi chhote ugly number × 2, 3 ya 5 hai. Chhote se bade order mein generate karo: min-heap se, ya teen sorted "streams" ko merge karke.
@approach
Heap version: heap mein 1. n baar: min pop karo (ye agla ugly number hai), aur uske ×2, ×3, ×5 push karo agar pehle nahi dekhe (HashSet, `long` kyunki ×5 int se bahar ja sakta hai). n-th pop answer. O(n log n).

Behtar: teen pointers (DP). `ugly[i] = min(ugly[p2]·2, ugly[p3]·3, ugly[p5]·5)`, aur **har** pointer jiski value min ke barabar thi, aage badhao (6 = 2·3 = 3·2 dono se aata hai; ek hi pointer badhaya toh 6 do baar aayega). Ye asal mein teen sorted lists ka K-way merge hai, k = 3 fixed, isliye heap ki zaroorat nahi.

Time: O(n). Space: O(n).

```java
class Solution {
    public int nthUglyNumber(int n) {
        long[] ugly = new long[n];
        ugly[0] = 1;
        int p2 = 0, p3 = 0, p5 = 0;
        for (int i = 1; i < n; i++) {
            long a = ugly[p2] * 2, b = ugly[p3] * 3, c = ugly[p5] * 5;
            ugly[i] = Math.min(a, Math.min(b, c));
            if (ugly[i] == a) p2++;            // advance every stream that produced it: no duplicates
            if (ugly[i] == b) p3++;
            if (ugly[i] == c) p5++;
        }
        return (int) ugly[n - 1];
    }
}
```

Heap version:

```java
class Solution {
    public int nthUglyNumber(int n) {
        PriorityQueue<Long> heap = new PriorityQueue<>();
        Set<Long> seen = new HashSet<>();
        heap.offer(1L);
        seen.add(1L);
        long x = 1;
        for (int i = 0; i < n; i++) {
            x = heap.poll();                                  // the (i + 1)-th ugly number
            for (long f : new long[]{2, 3, 5}) {
                if (seen.add(x * f)) heap.offer(x * f);       // long: x * 5 can pass Integer.MAX_VALUE
            }
        }
        return (int) x;
    }
}
```
:::

::: practice single-threaded-cpu
@hint
Do cheezein baar baar chahiye: "ab tak kaunse tasks aa chuke hain" (arrival se sort + pointer) aur "aaye hue mein sabse chhota processing time, tie pe chhota index" (heap). Aur CPU khaali ho toh time ko aage kood jaana hai.
@approach
Unlock + choose. Task indices ko enqueue time se sort karo. `time` (long) aur pointer `p`. Jab tak saare tasks nahi ho jaate:

1. Heap khaali hai aur agla task abhi aaya nahi → `time` ko us task ke enqueue time pe kooda do (CPU idle).
2. Jitne tasks ka enqueue time ≤ `time` hai, sab heap mein (key: processing time, phir index).
3. Top task poll karo, order mein likho, `time += processingTime`.

`time` long rakho: 10^5 tasks × 10^9 processing time int mein nahi aata.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int[] getOrder(int[][] tasks) {
        int n = tasks.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Integer.compare(tasks[a][0], tasks[b][0]));   // by enqueue time

        // Available tasks: shorter processing time first, then smaller index
        PriorityQueue<Integer> ready = new PriorityQueue<>((a, b) ->
                tasks[a][1] != tasks[b][1] ? Integer.compare(tasks[a][1], tasks[b][1]) : Integer.compare(a, b));
        int[] result = new int[n];
        long time = 0;                       // 10^5 tasks of 10^9 each does not fit in an int
        int p = 0, r = 0;
        while (r < n) {
            if (ready.isEmpty() && time < tasks[order[p]][0]) time = tasks[order[p]][0];   // CPU idles
            while (p < n && tasks[order[p]][0] <= time) ready.offer(order[p++]);
            int t = ready.poll();
            result[r++] = t;
            time += tasks[t][1];
        }
        return result;
    }
}
```
:::

::: practice smallest-range-covering-elements-from-k-lists
@hint
Har list se ek element chuno; range = [chune hue ka min, max]. Range ko chhota karne ke liye kis element ko badalna chahiye: min ko ya max ko? Min heap se milega, max ek variable mein.
@approach
K-way merge + current max. Heap mein har list ka pehla element {value, list, index}; `max` = in sab ka max. Loop:

1. Top (min) poll karo. Candidate range `[min, max]`; width pichhle best se **strictly** chhoti ho tabhi update (min badhta hi jaata hai, toh barabar width pe pehle wala range chhote start wala hai, jo tie-break mein jeetta hai).
2. Us list ka agla element na ho toh ruk jao: ab koi selection us list ko cover nahi kar sakta.
3. Warna agla element push karo aur `max` update karo.

Min ko hi aage kyun badhaya: max ko chhota kar nahi sakte (lists sorted hain, aage sirf bade elements hain), aur min ke alaawa kisi aur ko badhaane se range sirf badhegi.

Time: O(N log k), N = total elements. Space: O(k).

```java
class Solution {
    public int[] smallestRange(List<List<Integer>> nums) {
        // {value, list index, element index}
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0]));
        int max = Integer.MIN_VALUE;
        for (int i = 0; i < nums.size(); i++) {
            int v = nums.get(i).get(0);
            heap.offer(new int[]{v, i, 0});
            max = Math.max(max, v);
        }
        int[] best = {heap.peek()[0], max};
        while (true) {
            int[] cur = heap.poll();                          // current min of the selection
            if (max - cur[0] < best[1] - best[0]) best = new int[]{cur[0], max};
            List<Integer> list = nums.get(cur[1]);
            if (cur[2] + 1 == list.size()) break;             // this list is used up: stop
            int next = list.get(cur[2] + 1);
            heap.offer(new int[]{next, cur[1], cur[2] + 1});
            max = Math.max(max, next);
        }
        return best;
    }
}
```
:::

::: practice relative-ranks
@hint
Har athlete ki position chahiye, lekin answer original order mein. Scores unique hain. Indices ko score ke hisaab se order karo, values ko nahi.
@approach
Max-heap of **indices**, compare `score[i]` se (ya indices ko sort karo). i-th poll (1-based rank) jis index ka hai, `answer[index]` mein rank likho: 1 → "Gold Medal", 2 → "Silver Medal", 3 → "Bronze Medal", baaki rank ka number string mein.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public String[] findRelativeRanks(int[] score) {
        int n = score.length;
        PriorityQueue<Integer> heap = new PriorityQueue<>((a, b) -> Integer.compare(score[b], score[a]));  // best first
        for (int i = 0; i < n; i++) heap.offer(i);
        String[] medals = {"Gold Medal", "Silver Medal", "Bronze Medal"};
        String[] answer = new String[n];
        for (int rank = 1; rank <= n; rank++) {
            int i = heap.poll();
            answer[i] = rank <= 3 ? medals[rank - 1] : String.valueOf(rank);
        }
        return answer;
    }
}
```
:::

::: practice the-k-weakest-rows-in-a-matrix
@hint
Har row mein 1s pehle aate hain, toh soldiers ginne ke liye binary search kaafi hai. Phir "k weakest, tie pe chhota index": size-k heap mein top pe kaun baithega?
@approach
Har row ke soldiers binary search se (pehla 0 kahan hai). Phir size-k **max**-heap, top pe sabse **strong** row: zyada soldiers pehle, barabar ho toh bada index pehle (kyunki woh "zyada strong" maana jaata hai). Har row offer, size > k toh poll. End mein poll karke result ko peeche se bharo (sabse strong pehle nikalta hai).

Time: O(m log n + m log k). Space: O(m) (soldier counts) + O(k).

```java
class Solution {
    public int[] kWeakestRows(int[][] mat, int k) {
        int m = mat.length;
        int[] soldiers = new int[m];
        for (int i = 0; i < m; i++) soldiers[i] = countOnes(mat[i]);

        // Strongest row on top (it leaves first): more soldiers, or same soldiers and bigger index
        PriorityQueue<Integer> heap = new PriorityQueue<>((a, b) ->
                soldiers[a] != soldiers[b] ? Integer.compare(soldiers[b], soldiers[a]) : Integer.compare(b, a));
        for (int i = 0; i < m; i++) {
            heap.offer(i);
            if (heap.size() > k) heap.poll();
        }
        int[] result = new int[k];
        for (int i = k - 1; i >= 0; i--) result[i] = heap.poll();   // the strongest of the k goes last
        return result;
    }

    // A row looks like 1 1 ... 1 0 ... 0: binary search for the first 0.
    private int countOnes(int[] row) {
        int lo = 0, hi = row.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (row[mid] == 1) lo = mid + 1; else hi = mid;
        }
        return lo;
    }
}
```
:::

::: practice smallest-number-in-infinite-set
@hint
Set mein shuru mein saare positive integers hain. Jo numbers abhi tak kabhi pop hi nahi hue, unhe ek counter se represent kar sakte ho. Wapas add hue numbers ke liye kya chahiye, aur ek hi number do baar add ho toh?
@approach
`next` = sabse chhota number jo kabhi pop nahi hua; `next` aur usse bade saare set mein hain. Jo numbers `next` se chhote hain aur `addBack` se wapas aaye, unke liye min-heap, saath mein ek HashSet taaki ek number heap mein do baar na jaaye.

- `popSmallest`: heap non-empty hai toh poll (heap ke saare numbers `next` se chhote hain) aur set se hatao; warna `next++` return.
- `addBack(num)`: `num < next` aur set mein naya hai tabhi heap mein daalo. `num >= next` toh woh already set mein hai, kuch mat karo.

`TreeSet` bhi chalega (`pollFirst`, aur add apne aap duplicate rokta hai).

Time: O(log m) per call, m = added-back numbers. Space: O(m).

```java
class SmallestInfiniteSet {
    private int next = 1;                                                 // every number >= next is present
    private final PriorityQueue<Integer> added = new PriorityQueue<>();   // returned numbers below next
    private final Set<Integer> inHeap = new HashSet<>();                  // stops duplicates in the heap

    public SmallestInfiniteSet() {}

    public int popSmallest() {
        if (!added.isEmpty()) {
            int x = added.poll();                     // everything in the heap is smaller than next
            inHeap.remove(x);
            return x;
        }
        return next++;
    }

    public void addBack(int num) {
        if (num < next && inHeap.add(num)) added.offer(num);   // num >= next is already in the set
    }
}
```
:::

::: practice remove-stones-to-minimize-the-total
@hint
Ek operation mein kisi pile se floor(x / 2) stones hatte hain. Sabse zyada stones kis pile se hatenge? Aur ye choice har operation ke baad badal sakti hai.
@approach
Max-heap simulation. floor(x / 2) x ke saath badhta hai, toh har operation sabse badi pile pe karo. k baar: `x = poll()`, `x − x / 2` wapas offer, total se `x / 2` ghatao. Exchange argument: kisi chhoti pile pe operation karna kabhi zyada nahi hataata.

Time: O(n log n + k log n). Space: O(n).

```java
class Solution {
    public int minStoneSum(int[] piles, int k) {
        PriorityQueue<Integer> heap = new PriorityQueue<>(Collections.reverseOrder());
        int total = 0;
        for (int p : piles) {
            heap.offer(p);
            total += p;
        }
        while (k-- > 0) {
            int x = heap.poll();                 // the biggest pile gives the biggest removal
            int removed = x / 2;
            total -= removed;
            heap.offer(x - removed);
        }
        return total;
    }
}
```
:::

::: practice furthest-building-you-can-reach
@hint
Ladders sabse badi climbs ke liye bachao. Lekin aage ki climbs pata nahi. Abhi tak ki climbs mein se kaunsi "ladder wali" hain, ise heap mein rakho; ladders kam pad jaayein toh kaunsi climb bricks pe shift karoge?
@approach
Regret heap. Aage chalte jao; har positive climb ko pehle "ladder se" maan ke min-heap mein daalo. Heap ka size ladders se zyada ho gaya toh sabse **chhoti** climb ko bricks se pay karo (poll karke bricks se ghatao). Bricks negative ho gaye toh current building tak hi pahunch sakte ho, return index. Loop poora ho gaya toh last building.

Isse ladders hamesha ab tak ki sabse badi `ladders` climbs pe lage rehte hain, jo optimal hai.

Time: O(n log L), L = ladders. Space: O(L).

```java
class Solution {
    public int furthestBuilding(int[] heights, int bricks, int ladders) {
        PriorityQueue<Integer> ladderClimbs = new PriorityQueue<>();   // climbs currently given a ladder
        for (int i = 0; i + 1 < heights.length; i++) {
            int climb = heights[i + 1] - heights[i];
            if (climb <= 0) continue;                  // going down or level is free
            ladderClimbs.offer(climb);
            if (ladderClimbs.size() > ladders) {
                bricks -= ladderClimbs.poll();         // the smallest climb is paid with bricks instead
                if (bricks < 0) return i;              // cannot reach building i + 1
            }
        }
        return heights.length - 1;
    }
}
```
:::

::: practice seat-reservation-manager
@hint
Hamesha sabse chhota free seat chahiye, aur seats wapas bhi aati hain. Constructor mein saare n seats heap mein daalna zaroori hai?
@approach
Counter + min-heap. `next` = sabse chhota seat jo kabhi reserve nahi hua (`next` aur aage ki saari seats free). `freed` min-heap mein woh seats jo reserve hoke wapas aayi; woh sab `next` se chhoti hain, kyunki reserve hui thi.

- `reserve()`: `freed` non-empty → poll, warna `next++`.
- `unreserve(seat)`: `freed.offer(seat)`.

Constructor O(1) (saare n seats heap mein daalna bhi chalta, heapify O(n), lekin bekaar memory).

Time: O(log m) per call. Space: O(m), m = unreserved seats at a time.

```java
class SeatManager {
    private int next = 1;                                                 // seats >= next were never reserved
    private final PriorityQueue<Integer> freed = new PriorityQueue<>();   // returned seats, all below next

    public SeatManager(int n) {}

    public int reserve() {
        return freed.isEmpty() ? next++ : freed.poll();
    }

    public void unreserve(int seatNumber) {
        freed.offer(seatNumber);
    }
}
```
:::

::: practice total-cost-to-hire-k-workers
@hint
Har session mein sirf pehle `candidates` aur aakhri `candidates` workers mein se chunna hai. Do groups, har group ka sabse sasta: kitne heaps? Aur dono ends overlap na karein, iske liye kya rakhoge?
@approach
Two heaps, dono ends se. `left` aur `right` min-heaps (cost). Pointers `i` (left se agla unseen) aur `j` (right se); `i <= j` tak hi refill karo taaki koi worker dono heaps mein na aaye. Har session:

1. `left` ko `candidates` tak bharo (`i++`), `right` ko bhi (`j--`).
2. Dono tops compare karo; barabar ho toh `left` jeetega (left side ke indices chhote hain).
3. Jeetne wale ko poll karo, cost jodo.

Total `long` mein (10^5 × 10^5).

Time: O((k + candidates) log candidates). Space: O(candidates).

```java
class Solution {
    public long totalCost(int[] costs, int k, int candidates) {
        PriorityQueue<Integer> left = new PriorityQueue<>(), right = new PriorityQueue<>();
        int i = 0, j = costs.length - 1;               // next unseen worker from each end
        long total = 0;
        for (int hired = 0; hired < k; hired++) {
            while (left.size() < candidates && i <= j) left.offer(costs[i++]);
            while (right.size() < candidates && i <= j) right.offer(costs[j--]);
            int a = left.isEmpty() ? Integer.MAX_VALUE : left.peek();
            int b = right.isEmpty() ? Integer.MAX_VALUE : right.peek();
            if (a <= b) total += left.poll();          // tie: the left one has the smaller index
            else total += right.poll();
        }
        return total;
    }
}
```
:::

::: practice maximum-subsequence-score
@hint
Score mein `min(nums2)` wala factor sabse tricky hai. Use fix karo: agar `nums2[i]` hi chune hue mein minimum hai, toh baaki k − 1 kahan se chunoge, aur kaise?
@approach
Sort + min-heap of size k. Indices ko `nums2` descending sort karo. Is order mein chalo: ab tak dekhe gaye har index ka `nums2` current se bada ya barabar hai, toh current ko minimum maan sakte ho. Ab sum maximize karna hai: ab tak ke `nums1` values mein se k sabse bade, yaani size-k min-heap + running sum (Top-K pattern).

Har index: `nums1` offer, sum mein jodo; size > k toh sabse chhota poll karke sum se ghatao; size == k toh `sum × nums2[current]` se answer update. (Agar current ka hi `nums1` poll ho gaya, toh ye product asli score se kam hai, answer kabhi zyada nahi ginta; aur optimal set apne minimum wale index pe zaroor gina jaata hai.)

Time: O(n log n). Space: O(n).

```java
class Solution {
    public long maxScore(int[] nums1, int[] nums2, int k) {
        int n = nums1.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Integer.compare(nums2[b], nums2[a]));   // nums2 descending

        PriorityQueue<Integer> chosen = new PriorityQueue<>();   // nums1 values of the best k so far
        long sum = 0, best = 0;
        for (int idx : order) {
            chosen.offer(nums1[idx]);
            sum += nums1[idx];
            if (chosen.size() > k) sum -= chosen.poll();          // drop the smallest nums1
            if (chosen.size() == k) best = Math.max(best, sum * nums2[idx]);   // nums2[idx] is the min
        }
        return best;
    }
}
```
:::

::: practice longest-happy-string
@hint
Reorganize String jaisa greedy: hamesha sabse zyada bacha letter lagao. Bas ek rukawat: agar pichhle do letters wahi hain, toh is baar? Aur kab rukna hai?
@approach
Max-heap of {letter, count}. Har step pe top letter nikaalo:

- Agar result ke aakhri do characters yahi letter hain: doosra sabse zyada wala letter chahiye. Heap khaali hai toh ruk jao (aur kuch nahi lag sakta). Warna doosre ko **ek baar** lagao, uska count ghatao, aur dono ko (doosre ko count bacha ho toh) wapas heap mein daalo.
- Warna top letter ek baar lagao, count ghatao, bacha ho toh wapas.

Ek baar mein ek hi letter lagao: do do lagane se chhote letters jaldi khatam hote hain aur string chhoti reh jaati hai.

Time: O(a + b + c) (heap mein ≤ 3 entries). Space: O(1) (output ke alaawa).

```java
class Solution {
    public String longestDiverseString(int a, int b, int c) {
        PriorityQueue<int[]> heap = new PriorityQueue<>((x, y) -> Integer.compare(y[1], x[1]));   // {letter, count}
        if (a > 0) heap.offer(new int[]{'a', a});
        if (b > 0) heap.offer(new int[]{'b', b});
        if (c > 0) heap.offer(new int[]{'c', c});

        StringBuilder sb = new StringBuilder();
        while (!heap.isEmpty()) {
            int[] first = heap.poll();
            int len = sb.length();
            if (len >= 2 && sb.charAt(len - 1) == first[0] && sb.charAt(len - 2) == first[0]) {
                if (heap.isEmpty()) break;                  // only this letter is left: stop
                int[] second = heap.poll();
                sb.append((char) second[0]);                // use the runner-up once
                if (--second[1] > 0) heap.offer(second);
                heap.offer(first);                          // first was not used, put it back
            } else {
                sb.append((char) first[0]);
                if (--first[1] > 0) heap.offer(first);
            }
        }
        return sb.toString();
    }
}
```
:::

::: practice k-th-smallest-prime-fraction
@hint
Har denominator `arr[j]` ke liye fractions `arr[0]/arr[j] < arr[1]/arr[j] < ...` ek sorted row banate hain. n sorted rows mein k-th smallest: kaunsa pattern? Fractions ko double ke bina compare kaise karoge?
@approach
Frontier expansion (K-way merge). Har denominator j (1 se n − 1) ke liye uska sabse chhota fraction `(0, j)` heap mein seed karo. k − 1 baar pop karo; popped `(i, j)` ke baad usi row ka agla `(i + 1, j)` push karo, agar `i + 1 < j`. Ab heap ka top k-th smallest hai.

Comparison: a/b < c/d ⇔ a·d < c·b (sab positive), `long` mein multiply karo. Double se bhi chalta, lekin cross-multiplication exact hai.

Time: O((n + k) log n). Space: O(n). (Binary search on the answer value wala O(n log W) approach bhi hai.)

```java
class Solution {
    public int[] kthSmallestPrimeFraction(int[] arr, int k) {
        int n = arr.length;
        // {i, j} = arr[i] / arr[j]; a/b < c/d  <=>  a*d < c*b, no doubles needed
        PriorityQueue<int[]> heap = new PriorityQueue<>((x, y) ->
                Long.compare((long) arr[x[0]] * arr[y[1]], (long) arr[y[0]] * arr[x[1]]));
        for (int j = 1; j < n; j++) heap.offer(new int[]{0, j});   // smallest fraction of each denominator
        for (int step = 1; step < k; step++) {
            int[] cur = heap.poll();
            if (cur[0] + 1 < cur[1]) heap.offer(new int[]{cur[0] + 1, cur[1]});   // next in the same row
        }
        int[] top = heap.peek();
        return new int[]{arr[top[0]], arr[top[1]]};
    }
}
```
:::

::: practice maximum-average-pass-ratio
@hint
Ek extra student kis class ko doge? Jahan uske aane se pass ratio sabse zyada badhe. Ye "badhat" har student ke baad badal jaati hai, toh har baar best chahiye.
@approach
Max-heap by marginal gain. Class (p, t) mein ek pakka-pass student jodne ka gain = (p + 1)/(t + 1) − p/t. Ye gain har naye student ke saath ghatta jaata hai (diminishing returns), isliye har student ko us waqt ke sabse bade gain wali class mein daalna optimal hai. extraStudents baar: poll, p++ aur t++, wapas offer. End mein saare ratios ka average.

Comparator `Double.compare(gain(b), gain(a))`; doubles ko subtract karke int mein cast kabhi mat karo. Object ko heap ke andar mutate mat karo: poll → badlo → offer.

Time: O((n + e) log n), e = extraStudents. Space: O(n).

```java
class Solution {
    public double maxAverageRatio(int[][] classes, int extraStudents) {
        // {pass, total}, best marginal gain on top
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Double.compare(gain(b), gain(a)));
        for (int[] c : classes) heap.offer(new int[]{c[0], c[1]});
        for (int s = 0; s < extraStudents; s++) {
            int[] c = heap.poll();             // poll, change, offer: never mutate inside the heap
            c[0]++;
            c[1]++;
            heap.offer(c);
        }
        double sum = 0;
        for (int[] c : heap) sum += (double) c[0] / c[1];   // order does not matter for a sum
        return sum / classes.length;
    }

    private double gain(int[] c) {
        return (double) (c[0] + 1) / (c[1] + 1) - (double) c[0] / c[1];
    }
}
```
:::

::: practice process-tasks-using-servers
@hint
Do sawaal baar baar aate hain: "free servers mein sabse halka kaun (weight, phir index)?" aur "busy servers mein sabse pehle kaun free hoga?". Do heaps. Koi server free nahi ho toh time ka kya karoge?
@approach
Two heaps (free / busy). `free`: {weight, index} min-heap. `busy`: {freeAt, index} min-heap by freeAt. Task j second j pe aata hai; `time = max(time, j)`.

1. `busy` se saare servers jinka `freeAt <= time` hai, `free` mein le aao.
2. `free` khaali hai toh `time` ko `busy.peek().freeAt` pe kooda do, aur us time pe free hone wale saare servers wapas lao.
3. `free` ka top lo, `ans[j] = index`, aur `busy` mein `{time + tasks[j], index}` daalo.

`time` aur `freeAt` long: tasks queue mein ruk sakte hain aur durations jud ke int se bahar jaa sakte hain.

Time: O((n + m) log n). Space: O(n).

```java
class Solution {
    public int[] assignTasks(int[] servers, int[] tasks) {
        // free servers: lighter first, then smaller index
        PriorityQueue<int[]> free = new PriorityQueue<>((a, b) ->
                a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));
        PriorityQueue<long[]> busy = new PriorityQueue<>((a, b) -> Long.compare(a[0], b[0]));   // {freeAt, index}
        for (int i = 0; i < servers.length; i++) free.offer(new int[]{servers[i], i});

        int[] ans = new int[tasks.length];
        long time = 0;
        for (int j = 0; j < tasks.length; j++) {
            time = Math.max(time, j);                          // task j arrives at second j
            if (free.isEmpty()) time = Math.max(time, busy.peek()[0]);   // wait for the first server
            while (!busy.isEmpty() && busy.peek()[0] <= time) {
                int s = (int) busy.poll()[1];
                free.offer(new int[]{servers[s], s});
            }
            int[] server = free.poll();
            ans[j] = server[1];
            busy.offer(new long[]{time + tasks[j], server[1]});
        }
        return ans;
    }
}
```
:::

::: practice minimum-cost-to-hire-k-workers
@hint
Group mein sabko ek hi "rate per quality" milta hai, aur woh rate group ke sabse ooche wage/quality ratio wale worker se tay hota hai. Us "captain" ko fix karo: baaki k − 1 mein kya minimize karna hai?
@approach
Sort by ratio + max-heap of size k. Group ka cost = (max ratio in group) × (sum of qualities). Workers ko wage/quality ratio ascending sort karo. Is order mein chalo: current worker ka ratio ab tak ka sabse bada hai, toh use captain maano. Ab sum of qualities minimize karna hai: ab tak ke workers mein k sabse **chhoti** qualities, yaani max-heap of size k (sabse badi quality bahar) + running sum. Size == k pe `sum × ratio` se answer update.

Ratio sort cross-multiplication se (`long`), taaki floating point ties galat na hon.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public double mincostToHireWorkers(int[] quality, int[] wage, int k) {
        int n = quality.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        // ascending wage/quality, compared without division: w1/q1 < w2/q2  <=>  w1*q2 < w2*q1
        Arrays.sort(order, (a, b) -> Long.compare((long) wage[a] * quality[b], (long) wage[b] * quality[a]));

        PriorityQueue<Integer> group = new PriorityQueue<>(Collections.reverseOrder());   // qualities, max on top
        long qualitySum = 0;
        double best = Double.MAX_VALUE;
        for (int idx : order) {
            group.offer(quality[idx]);
            qualitySum += quality[idx];
            if (group.size() > k) qualitySum -= group.poll();       // drop the largest quality
            if (group.size() == k) {
                double ratio = (double) wage[idx] / quality[idx];    // highest ratio in the group so far
                best = Math.min(best, qualitySum * ratio);
            }
        }
        return best;
    }
}
```
:::

::: practice minimum-number-of-refueling-stops
@hint
Kisi station pe rukna hai ya nahi, abhi decide mat karo. Jab fuel khatam hone lage, tab socho: jo stations peeche chhod aaye, unmein se kaunsa "le liya hota" toh sabse zyada fayda hota?
@approach
Regret heap. `reach` = ab tak ke stops ke saath kahan tak pahunch sakte ho (`long`, kyunki fuel jud ke 10^9 se aage jaata hai). Jab tak `reach < target`:

1. Jitne stations ki position ≤ `reach` hai, unka fuel max-heap mein daalo (unse guzar sakte hain).
2. Heap khaali hai toh -1 (aage badhne ka koi tareeka nahi).
3. Warna sabse bada fuel poll karke `reach` mein jodo, `stops++` (peeche jaake us station pe "ruk gaye").

Har stop pe sabse bada fuel lena minimum stops deta hai: koi bhi aur choice utna aage nahi le jaati.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int minRefuelStops(int target, int startFuel, int[][] stations) {
        PriorityQueue<Integer> passed = new PriorityQueue<>(Collections.reverseOrder());   // fuel behind us
        long reach = startFuel;                 // farthest position reachable with the stops taken so far
        int stops = 0, i = 0;
        while (reach < target) {
            while (i < stations.length && stations[i][0] <= reach) passed.offer(stations[i++][1]);
            if (passed.isEmpty()) return -1;    // no station left to refuel from
            reach += passed.poll();             // stop at the biggest station we already passed
            stops++;
        }
        return stops;
    }
}
```
:::

::: practice trapping-rain-water-ii
@hint
1D mein paani do taraf ki diwaaron se rukta tha. 2D mein kisi cell ka paani uske charon taraf ki diwaar ke **sabse neeche** point tak hi ruk sakta hai. Boundary se shuru karo: hamesha kis cell se andar badhoge?
@approach
Min-heap boundary BFS (Dijkstra jaisa). Saare boundary cells heap mein {height, r, c}, visited mark. Har baar sabse **neechi** boundary cell poll karo; uske har unvisited padosi ke liye:

- paani = `max(0, wall − height[padosi])`, jahan `wall` = popped cell ki (effective) height;
- padosi ko `max(wall, height[padosi])` height ke saath heap mein daalo, kyunki ab woh boundary ka hissa hai (bhara hua cell paani ke level tak diwaar ki tarah behave karta hai).

Kyun sahi: popped cell poori current boundary ka sabse neecha point hai. Uske padosi ka paani isse upar nahi ja sakta (wahin se beh jaayega), aur boundary ka har aur point isse ooncha hai, toh itna paani ruk bhi jaayega.

Time: O(mn log(mn)). Space: O(mn).

```java
class Solution {
    public int trapRainWater(int[][] heightMap) {
        int m = heightMap.length, n = heightMap[0].length;
        if (m < 3 || n < 3) return 0;
        boolean[][] seen = new boolean[m][n];
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0]));   // {wall, r, c}
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                if (r == 0 || c == 0 || r == m - 1 || c == n - 1) {
                    heap.offer(new int[]{heightMap[r][c], r, c});
                    seen[r][c] = true;
                }
            }
        }
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        int water = 0;
        while (!heap.isEmpty()) {
            int[] cur = heap.poll();                                  // lowest point of the boundary
            for (int[] d : dirs) {
                int r = cur[1] + d[0], c = cur[2] + d[1];
                if (r < 0 || c < 0 || r >= m || c >= n || seen[r][c]) continue;
                seen[r][c] = true;
                water += Math.max(0, cur[0] - heightMap[r][c]);       // filled up to the wall level
                heap.offer(new int[]{Math.max(cur[0], heightMap[r][c]), r, c});   // joins the boundary
            }
        }
        return water;
    }
}
```
:::

::: quiz
@q Ek binary heap 0-based array mein stored hai. Index 4 wale node ke children aur parent kis index pe hain?
@options
- Children 8 aur 9, parent 2
- Children 9 aur 10, parent 1
- Children 9 aur 10, parent 2
- Children 8 aur 10, parent 1
@answer 2
@explain 0-based: children `2i + 1` = 9 aur `2i + 2` = 10, parent `(i − 1) / 2` = 3 / 2 = 1 (integer division). 1-based formulas (`2i`, `2i + 1`, `i / 2`) 0-based array pe lagaoge toh pehla option aata hai.
:::

::: quiz
@q Inmein se kaunsa array ek valid **min-heap** hai (0-based, level order)?
@options
- [3, 1, 2]
- [1, 4, 2, 3, 5, 6]
- [1, 2, 3, 4, 0]
- [1, 3, 2, 7, 4, 5]
@answer 4
@explain Har parent apne children se chhota ya barabar hona chahiye. [3, 1, 2] mein root 3 > 1. [1, 4, 2, 3, 5, 6] mein index 1 (4) ka child index 3 (3) chhota hai. [1, 2, 3, 4, 0] mein index 1 (2) ka child index 4 (0) chhota hai. Aakhri wala valid hai, jabki sorted nahi hai: heap ko sirf parent-child order chahiye.
:::

::: quiz
@q 10^6 numbers ki stream aa rahi hai (memory mein poori nahi aa sakti), aur end mein 100 sabse bade numbers chahiye. Best approach?
@options
- Saare numbers max-heap mein daal ke 100 baar poll
- Saare numbers sort karke last 100
- Min-heap of size 100: naya number root se bada ho toh root ko replace karo
- Max-heap of size 100: naya number root se chhota ho toh root ko replace karo
@answer 3
@explain Min-heap of size k: root = top 100 ka sabse kamzor member, yaani gatekeeper. O(n log k) time aur sirf O(k) memory, aur streaming pe chalta hai. Pehle do options ko saare 10^6 numbers memory mein chahiye. Max-heap of size 100 k **smallest** ke liye hota hai.
:::

::: quiz
@q Ye code kya print karega?
```java nocheck
PriorityQueue<Integer> pq = new PriorityQueue<>((a, b) -> a - b);
pq.offer(Integer.MIN_VALUE);
pq.offer(1);
System.out.println(pq.peek());
```
@options
- 1
- -2147483648
- ArithmeticException
- Compile error
@answer 1
@explain 1 ko insert karte waqt comparator `1 - (-2147483648)` = 2147483649 nikaalta hai, jo int mein overflow hoke negative ban jaata hai. Heap samajhta hai 1 chhota hai, aur 1 root pe chala jaata hai. Java integer overflow pe exception nahi deta, chupchaap wrap karta hai. Fix: `Integer.compare(a, b)` ya default constructor.
:::

::: quiz
@q Ye code kya print karega?
```java nocheck
PriorityQueue<Integer> pq = new PriorityQueue<>();
pq.offer(3);
pq.offer(1);
pq.offer(2);
System.out.println(pq);
```
@options
- [1, 2, 3]
- [3, 1, 2]
- [1, 3, 2]
- [3, 2, 1]
@answer 3
@explain `toString()` andar ke array ka heap order dikhata hai, sorted order nahi. 3 → [3]; 1 aaya, parent 3 se chhota, swap → [1, 3]; 2 index 2 pe aaya, parent 1 se bada, wahin ruka → [1, 3, 2]. Sorted order sirf baar baar `poll()` se milta hai.
:::

::: quiz
@q n elements se bottom-up heapify (last non-leaf se root tak har node pe sift-down) O(n) kyun hai, jabki ek sift-down O(log n) hai?
@options
- Kyunki sift-down sirf root pe chalta hai
- Kyunki heapify ke baad array sorted ho jaata hai
- Kyunki Java ka JIT ise optimise kar deta hai
- Kyunki sift-down ka cost node ki height hai, aur zyada tar nodes neeche hain (aadhe leaves: 0 kaam, chauthai: 1 level, ...); total ≈ n · Σ h/2^(h+1) = O(n)
@answer 4
@explain Sift-down jitna neeche gir sakta hai utna hi kaam karta hai. Aadhe nodes leaves hain (0 kaam), chauthai ek level upar (≤ 1 swap), aur sirf root ko log n girna padta hai. Isiliye `new PriorityQueue<>(collection)` O(n) hai, jabki n alag `offer` O(n log n), kyunki sift-up ka cost depth hai aur zyada tar nodes gehre hain.
:::

::: quiz
@q Running median ke liye two heaps: `low` (max-heap, extra element yahin) aur `high` (min-heap). Stream 5, 15, 1, 3 ke baad heaps aur median kya hain?
@options
- low {1, 3}, high {5, 15}, median 4.0
- low {1, 3, 5}, high {15}, median 5.0
- low {1, 5}, high {3, 15}, median 4.0
- low {5, 15}, high {1, 3}, median 4.0
@answer 1
@explain Sorted [1, 3, 5, 15]: chhoti aadhi {1, 3} `low` mein, badi aadhi {5, 15} `high` mein, sizes barabar, median (3 + 5) / 2 = 4.0. Teesre option mein order rule toota (`low` ka 5 > `high` ka 3), chauthe mein halves ulte hain, doosre mein size rule toota (3 vs 1).
:::

::: quiz
@q k sorted arrays hain, total N elements. Min-heap (har array ka ek current element heap mein) se sab ko ek sorted array mein merge karne ki complexity?
@options
- O(N log N) time, O(N) heap
- O(N · k) time, O(k) heap
- O(N log k) time, O(k) heap
- O(k log N) time, O(1) heap
@answer 3
@explain Heap mein kabhi k se zyada entries nahi hoti, toh har poll/offer O(log k). Har element ek baar andar aata hai aur ek baar bahar: N · O(log k). Saare N elements ek heap mein daalte toh O(N log N); har step pe k heads linear scan karte toh O(N · k).
:::

::: quiz
@q Sliding Window Median mein har step pe purana number `PriorityQueue.remove(Object)` se hataaya. n = 10^5, k = 5 · 10^4. Kya hoga?
@options
- O(n log k): `remove(Object)` O(log k) hai, chal jaayega
- O(n): heap se remove O(1) hai
- Galat answer aayega, kyunki `remove` sirf top hata sakta hai
- O(n · k), lagbhag 5 · 10^9 operations: TLE. Lazy deletion ya `TreeMap` se O(n log k)
@answer 4
@explain `remove(Object)` pehle element dhoondhne ke liye poora array scan karta hai: O(k). Answer sahi aayega lekin bahut slow. Lazy deletion (delayed map + valid sizes + top prune) ya `TreeMap<value, count>` arbitrary delete ko O(log k) bana dete hain.
:::

::: quiz
@q Task Scheduler: tasks = [A, A, A, B, B, B, C], cooldown n = 2. Minimum kitne time units lagenge?
@options
- 7
- 8
- 9
- 10
@answer 2
@explain maxFreq = 3 (A aur B dono), countMax = 2. Frame = (3 − 1) · (2 + 1) + 2 = 8, aur max(8, 7 tasks) = 8. Ek schedule: A B C A B idle A B.
:::

::: drill w-heap-implement-min
@problem
Java ki `PriorityQueue` use kiye bina khud ka **min-heap** banao. Heap ko ek `int[]` aur ek `size` variable mein store karo. Teen operations chahiye: `insert(x)`, `peek()` (sabse chhota element, bina hataye) aur `extractMin()` (sabse chhota element hatao aur return karo).

| Operations | Output |
|---|---|
| insert 5, 3, 8, 1, 9, 2 → heap array | `[1, 3, 2, 5, 9, 8]` |
| peek | `1` |
| extractMin teen baar | `1 2 3` |
| ab size aur peek | `3`, `5` |
@hint
Index `i` ka parent `(i - 1) / 2` hai, children `2i + 1` aur `2i + 2`. Insert ke baad naya element upar chadhao (sift up), extract ke baad last element ko root pe rakh ke neeche utaaro (sift down).
@solution
**Insert:** element ko array ke end mein daalo, phir jab tak woh apne parent se chhota hai, swap karke upar le jao. **ExtractMin:** root answer hai. Last element ko root pe copy karo, size ghatao, phir root ko neeche le jao: dono children mein jo **chhota** hai uske saath swap, jab tak parent dono children se chhota na ho jaaye. Trap: sift down mein sirf left child se compare karna. Hamesha dono children mein se smaller chuno, warna heap property toot jaati hai.

```java run
import java.util.Arrays;

public class Main {
    static class MinHeap {
        private final int[] a;
        private int size;

        MinHeap(int capacity) { a = new int[capacity]; }

        int size() { return size; }

        void insert(int x) {
            if (size == a.length) throw new IllegalStateException("heap is full");
            a[size] = x;
            int i = size++;
            while (i > 0 && a[(i - 1) / 2] > a[i]) { // parent bigger: move the new value up
                swap(i, (i - 1) / 2);
                i = (i - 1) / 2;
            }
        }

        int peek() {
            if (size == 0) throw new IllegalStateException("heap is empty");
            return a[0];
        }

        int extractMin() {
            int min = peek();
            a[0] = a[--size]; // last element goes to the root
            siftDown(0);
            return min;
        }

        private void siftDown(int i) {
            while (true) {
                int l = 2 * i + 1, r = 2 * i + 2, smallest = i;
                if (l < size && a[l] < a[smallest]) smallest = l;
                if (r < size && a[r] < a[smallest]) smallest = r;
                if (smallest == i) return; // both children are bigger: heap property holds
                swap(i, smallest);
                i = smallest;
            }
        }

        private void swap(int i, int j) { int t = a[i]; a[i] = a[j]; a[j] = t; }

        int[] snapshot() { return Arrays.copyOf(a, size); }
    }

    public static void main(String[] args) {
        MinHeap h = new MinHeap(10);
        for (int x : new int[]{5, 3, 8, 1, 9, 2}) h.insert(x);
        System.out.println("heap array = " + Arrays.toString(h.snapshot()));
        System.out.println("peek = " + h.peek());
        System.out.println("extracted: " + h.extractMin() + " " + h.extractMin() + " " + h.extractMin());
        System.out.println("size = " + h.size() + ", peek = " + h.peek());
    }
}
```

```output
heap array = [1, 3, 2, 5, 9, 8]
peek = 1
extracted: 1 2 3
size = 3, peek = 5
```

Time: insert aur extractMin O(log n), kyunki element tree ki height tak hi chalta hai. peek O(1). Space: O(n) array.
:::

::: drill w-heap-check-array
@problem
Ek array diya hai. Batao ki woh ek valid **min-heap** hai ya nahi, yaani har index `i` ki value apne dono children (`2i + 1`, `2i + 2`, agar exist karte hain) se chhoti ya barabar hai.

| Input | Output |
|---|---|
| `[1, 3, 2, 5, 9, 8]` | `true` |
| `[10, 15, 14, 25, 30]` | `true` |
| `[1, 3, 2, 0]` | `false` (index 3 ka 0 apne parent 3 se chhota hai) |
@hint
Sirf un indices ko check karo jinke children hain: `0` se `n/2 - 1` tak.
@solution
Har internal node `i` (0 se `n/2 - 1`) ke liye left aur right child se compare karo. Koi bhi child parent se chhota mila toh `false`. Trap: right child ka index `n` se bahar ho sakta hai, uska bounds check bhool jaana `ArrayIndexOutOfBoundsException` deta hai.

```java run
public class Main {
    static boolean isMinHeap(int[] a) {
        int n = a.length;
        for (int i = 0; i <= n / 2 - 1; i++) {
            int l = 2 * i + 1, r = 2 * i + 2;
            if (l < n && a[l] < a[i]) return false;
            if (r < n && a[r] < a[i]) return false;
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(isMinHeap(new int[]{1, 3, 2, 5, 9, 8}));
        System.out.println(isMinHeap(new int[]{10, 15, 14, 25, 30}));
        System.out.println(isMinHeap(new int[]{1, 3, 2, 0}));
    }
}
```

```output
true
true
false
```

Time: O(n), har internal node ek baar. Space: O(1).
:::

::: drill w-heap-min-to-max
@problem
Ek array diya hai jo min-heap hai. Use **in place** max-heap mein badlo aur array print karo. (Ye tarika kisi bhi array ko max-heap banata hai, input ka min-heap hona zaroori nahi.)

| Input | Output |
|---|---|
| `[1, 3, 2, 5, 9, 8]` | `[9, 5, 8, 1, 3, 2]` |
| `[2, 4, 3, 7, 5]` | `[7, 5, 3, 4, 2]` |
@hint
Bottom-up heapify: last internal node (`n/2 - 1`) se index 0 tak, har node pe max-heap wala sift down chalao.
@solution
Leaves already apne aap mein valid heap hain, isliye kaam sirf internal nodes pe hai. Peeche se aage chalo: har node `i` ko uske bade child ke saath swap karte hue neeche bhejo jab tak woh dono children se bada na ho. Jab `i` pe pahunchte ho, uske dono subtrees pehle se max-heap hain, toh ek sift down kaafi hai. Trap: aage se (index 0 se) heapify karna. Tab neeche ke subtrees abhi heap nahi hote aur result galat aata hai.

```java run
import java.util.Arrays;

public class Main {
    static void toMaxHeap(int[] a) {
        for (int i = a.length / 2 - 1; i >= 0; i--) siftDownMax(a, i, a.length);
    }

    static void siftDownMax(int[] a, int i, int n) {
        while (true) {
            int l = 2 * i + 1, r = 2 * i + 2, largest = i;
            if (l < n && a[l] > a[largest]) largest = l;
            if (r < n && a[r] > a[largest]) largest = r;
            if (largest == i) return;
            int t = a[i]; a[i] = a[largest]; a[largest] = t;
            i = largest;
        }
    }

    public static void main(String[] args) {
        int[] a = {1, 3, 2, 5, 9, 8};
        toMaxHeap(a);
        System.out.println(Arrays.toString(a));
        int[] b = {2, 4, 3, 7, 5};
        toMaxHeap(b);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
[9, 5, 8, 1, 3, 2]
[7, 5, 3, 4, 2]
```

Time: O(n). Haan, n log n nahi: zyaadatar nodes neeche hain aur unka sift down chhota hota hai, total kaam n ke order ka aata hai. Space: O(1).
:::

::: drill w-heap-sort
@problem
Ek integer array ko **heap sort** se ascending order mein sort karo, in place (koi extra array nahi).

| Input | Output |
|---|---|
| `[4, 10, 3, 5, 1]` | `[1, 3, 4, 5, 10]` |
| `[5, -2, 5, 0]` | `[-2, 0, 5, 5]` |
@hint
Pehle poore array ko **max**-heap banao. Phir root (sabse bada) ko last position pe swap karo aur bache hue hisse ko heapify karo.
@solution
Do phase. (1) Bottom-up heapify se max-heap banao. (2) `end = n - 1` se `1` tak: `a[0]` (current max) ko `a[end]` se swap karo, ab woh apni final jagah pe hai. Heap ka size `end` maan ke root ko sift down karo. Trap: sift down mein heap size `n` hi pass karte rehna. Tab sorted hissa phir se heap mein ghus jaata hai. Ascending sort ke liye **max**-heap chahiye, min-heap nahi.

```java run
import java.util.Arrays;

public class Main {
    static void heapSort(int[] a) {
        int n = a.length;
        for (int i = n / 2 - 1; i >= 0; i--) siftDown(a, i, n);
        for (int end = n - 1; end > 0; end--) {
            int t = a[0]; a[0] = a[end]; a[end] = t; // max goes to its final place
            siftDown(a, 0, end);                     // heap is now a[0 .. end-1]
        }
    }

    static void siftDown(int[] a, int i, int n) {
        while (true) {
            int l = 2 * i + 1, r = 2 * i + 2, largest = i;
            if (l < n && a[l] > a[largest]) largest = l;
            if (r < n && a[r] > a[largest]) largest = r;
            if (largest == i) return;
            int t = a[i]; a[i] = a[largest]; a[largest] = t;
            i = largest;
        }
    }

    public static void main(String[] args) {
        int[] a = {4, 10, 3, 5, 1};
        heapSort(a);
        System.out.println(Arrays.toString(a));
        int[] b = {5, -2, 5, 0};
        heapSort(b);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
[1, 3, 4, 5, 10]
[-2, 0, 5, 5]
```

Time: O(n log n) har case mein. Space: O(1). Heap sort stable nahi hai.
:::

::: drill w-heap-k-largest
@problem
Ek array aur `k` diya hai. Array ke `k` sabse bade elements **descending order** mein return karo. Duplicates alag-alag gine jaate hain.

| Input | Output |
|---|---|
| `[3, 1, 9, 7, 5, 9, 2]`, k = 3 | `[9, 9, 7]` |
| `[10, 4]`, k = 1 | `[10]` |
| `[5, 5, 5, 1]`, k = 2 | `[5, 5]` |
@hint
Size `k` ka **min**-heap rakho. Heap ka top "abhi tak ke k bado mein sabse chhota" hai.
@solution
Har element heap mein daalo. Size `k` se zyada hua toh top (sabse chhota) nikaal do. End mein heap mein exactly k sabse bade bache. Unhe poll karo (ascending aayenge) aur list ko reverse karo. Trap: max-heap mein saare n elements daal ke k baar poll karna bhi chalta hai, par woh O(n) space aur O(n + k log n) hai. Size-k min-heap O(k) space mein kaam karta hai, jo stream ke liye zaroori hai.

```java run
import java.util.*;

public class Main {
    static List<Integer> kLargest(int[] nums, int k) {
        PriorityQueue<Integer> pq = new PriorityQueue<>(); // min-heap
        for (int x : nums) {
            pq.offer(x);
            if (pq.size() > k) pq.poll(); // drop the smallest of the k + 1
        }
        List<Integer> res = new ArrayList<>();
        while (!pq.isEmpty()) res.add(pq.poll());
        Collections.reverse(res);
        return res;
    }

    public static void main(String[] args) {
        System.out.println(kLargest(new int[]{3, 1, 9, 7, 5, 9, 2}, 3));
        System.out.println(kLargest(new int[]{10, 4}, 1));
        System.out.println(kLargest(new int[]{5, 5, 5, 1}, 2));
    }
}
```

```output
[9, 9, 7]
[10]
[5, 5]
```

Time: O(n log k). Space: O(k).
:::

::: tutorial c-merge-k-sorted-arrays
#### Problem (apne words mein)
K arrays diye hain, har ek ascending order mein sorted hai (lengths alag ho sakti hain, koi array khaali bhi ho sakta hai). Saare elements ko milake ek sorted array banao.

Example: `[[1, 4, 9], [2, 3, 8], [0, 10]]` → `[0, 1, 2, 3, 4, 8, 9, 10]`.

#### Brute force
- Saare elements ek list mein daalo aur sort karo: O(N log N), jahan N = total elements. Sorted hone ki jaankari waste ho gayi.
- Arrays ko ek-ek karke merge karo (pehle do, phir result + teesra...): har merge mein poora result dobara copy hota hai, O(N · k).

#### Optimal intuition
Pattern: **K-way merge with a min-heap**. Do sorted arrays merge karte waqt hum dono ke "front" compare karte hain. K arrays ke liye K fronts hain, aur unmein se minimum chahiye har step pe. "K cheezon mein se baar-baar minimum" = min-heap of size K.

Heap mein `{value, row, col}` rakho. Shuru mein har non-empty array ka pehla element daalo. Har step: heap se minimum nikaalo, output mein daalo, aur **usi row** ka agla element (`col + 1`) heap mein daalo agar hai. Heap kabhi K se bada nahi hota.

#### Dry run
`[[1, 4, 9], [2, 3, 8], [0, 10]]`, heap entries ko value (row) likha hai.

| Step | Pop | Push (same row ka next) | Heap ke baad | Output |
|---|---|---|---|---|
| start | | 1 (r0), 2 (r1), 0 (r2) | {0, 1, 2} | [] |
| 1 | 0 (r2) | 10 (r2) | {1, 2, 10} | [0] |
| 2 | 1 (r0) | 4 (r0) | {2, 4, 10} | [0, 1] |
| 3 | 2 (r1) | 3 (r1) | {3, 4, 10} | [0, 1, 2] |
| 4 | 3 (r1) | 8 (r1) | {4, 8, 10} | [.., 3] |
| 5 | 4 (r0) | 9 (r0) | {8, 9, 10} | [.., 4] |
| 6 | 8 (r1) | row 1 khatam | {9, 10} | [.., 8] |
| 7 | 9 (r0) | row 0 khatam | {10} | [.., 9] |
| 8 | 10 (r2) | row 2 khatam | {} | [.., 10] |

#### Java code
```java run
import java.util.*;

public class Main {
    static int[] mergeKSorted(int[][] arrays) {
        // heap entry: {value, row, col}, smallest value on top
        PriorityQueue<int[]> pq = new PriorityQueue<>((x, y) -> Integer.compare(x[0], y[0]));
        int total = 0;
        for (int r = 0; r < arrays.length; r++) {
            total += arrays[r].length;
            if (arrays[r].length > 0) pq.offer(new int[]{arrays[r][0], r, 0});
        }
        int[] out = new int[total];
        int k = 0;
        while (!pq.isEmpty()) {
            int[] top = pq.poll();
            out[k++] = top[0];
            int r = top[1], c = top[2] + 1;
            if (c < arrays[r].length) pq.offer(new int[]{arrays[r][c], r, c}); // next from the same row
        }
        return out;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(mergeKSorted(new int[][]{{1, 4, 9}, {2, 3, 8}, {0, 10}})));
        System.out.println(Arrays.toString(mergeKSorted(new int[][]{{5}, {}, {1, 5}})));
    }
}
```

```output
[0, 1, 2, 3, 4, 8, 9, 10]
[1, 5, 5]
```

#### Complexity
Time: O(N log k), har element ek baar heap mein jaata aur nikalta hai, heap ka size max k. Space: O(k) heap ke liye (output array alag).

#### Common mistakes
- Saare N elements ek saath heap mein daal dena. Kaam karega, par woh O(N log N) aur O(N) space hai, yaani sort hi kar diya.
- Pop ke baad "kisi bhi" row se next daal dena. Next element **usi row** se aana chahiye jahan se pop hua, isliye row aur col heap entry mein rakhne padte hain.
- Khaali arrays ka check bhoolna: `arrays[r][0]` pe exception.
- Comparator mein `x[0] - y[0]` likhna. Bade positive aur negative values pe overflow ho sakta hai, `Integer.compare` safe hai.
:::

::: tutorial c-max-sum-combinations
#### Problem (apne words mein)
Do arrays `A` aur `B` diye hain, dono size n ke. Har pair `(i, j)` ka sum `A[i] + B[j]` banta hai (kul n² pairs). Inmein se **K sabse bade sums** descending order mein return karo. Alag `(i, j)` pairs alag gine jaate hain, chahe sum same ho.

Example: `A = [1, 4, 2, 3]`, `B = [2, 5, 1, 6]`, K = 4 → `[10, 9, 9, 8]` (4+6, 4+5, 3+6, 3+5).

#### Brute force
Saare n² sums ek list mein banao, descending sort karo, pehle K lo. Time O(n² log n), space O(n²). n = 10⁵ pe n² = 10¹⁰, bilkul nahi chalega.

#### Optimal intuition
Pattern: **max-heap on a sorted grid + visited set**. Dono arrays descending sort karo. Ab sum ko ek grid ki tarah socho: `sum(i, j) = A[i] + B[j]`. Har row aur har column mein values aage badhne pe chhoti hoti hain. Sabse bada sum pakka `(0, 0)` hai.

Agar `(i, j)` answer mein liya, toh agle candidates sirf uske "neeche" `(i + 1, j)` aur "right" `(i, j + 1)` hain. Isliye: max-heap mein `(0, 0)` se shuru karo, K baar pop karo, har pop pe do neighbours push karo. Ek hi pair do raaste se aa sakta hai (`(1, 1)` ko `(0, 1)` aur `(1, 0)` dono push karenge), isliye **visited set** zaroori hai.

Ties: same sum pe pehle chhota `i`, phir chhota `j` pop hoga (comparator mein likha hai), taaki dry run fix rahe.

#### Dry run
Sorted: `A = [4, 3, 2, 1]`, `B = [6, 5, 2, 1]`, K = 4.

| Step | Pop (sum, i, j) | Push | Heap ke baad | Answer |
|---|---|---|---|---|
| start | | (10, 0, 0) | {10} | [] |
| 1 | (10, 0, 0) | (9, 1, 0), (9, 0, 1) | {9, 9} | [10] |
| 2 | (9, 0, 1) | (8, 1, 1), (6, 0, 2) | {9, 8, 6} | [10, 9] |
| 3 | (9, 1, 0) | (8, 2, 0); (1, 1) already visited | {8, 8, 6} | [10, 9, 9] |
| 4 | (8, 1, 1) | K poore | | [10, 9, 9, 8] |

#### Java code
```java run
import java.util.*;

public class Main {
    static List<Integer> maxSumCombinations(int[] a, int[] b, int k) {
        int n = a.length;
        Integer[] A = Arrays.stream(a).boxed().toArray(Integer[]::new);
        Integer[] B = Arrays.stream(b).boxed().toArray(Integer[]::new);
        Arrays.sort(A, Collections.reverseOrder());
        Arrays.sort(B, Collections.reverseOrder());

        // entry: {sum, i, j}; bigger sum first, ties by smaller i, then smaller j
        PriorityQueue<int[]> pq = new PriorityQueue<>((x, y) ->
            x[0] != y[0] ? Integer.compare(y[0], x[0]) : x[1] != y[1] ? Integer.compare(x[1], y[1]) : Integer.compare(x[2], y[2]));
        Set<Long> seen = new HashSet<>();
        pq.offer(new int[]{A[0] + B[0], 0, 0});
        seen.add(0L);

        List<Integer> res = new ArrayList<>();
        while (res.size() < k && !pq.isEmpty()) {
            int[] top = pq.poll();
            res.add(top[0]);
            int i = top[1], j = top[2];
            if (i + 1 < n && seen.add((long) (i + 1) * n + j)) pq.offer(new int[]{A[i + 1] + B[j], i + 1, j});
            if (j + 1 < n && seen.add((long) i * n + j + 1)) pq.offer(new int[]{A[i] + B[j + 1], i, j + 1});
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(maxSumCombinations(new int[]{1, 4, 2, 3}, new int[]{2, 5, 1, 6}, 4));
        System.out.println(maxSumCombinations(new int[]{3, 2}, new int[]{1, 4}, 2));
    }
}
```

```output
[10, 9, 9, 8]
[7, 6]
```

#### Complexity
Time: O(n log n + K log K), sort ke baad K pops, har pop pe max 2 push, heap ka size O(K). Space: O(K) heap + visited set (plus sorted copies).

#### Common mistakes
- Visited set bhoolna. `(1, 1)` do baar heap mein aayega aur answer mein duplicate sum aa jaayega.
- Pair ko key banate waqt `i * n + j` ko `int` mein rakhna. n = 10⁵ pe overflow, `long` use karo.
- Arrays sort karna bhool jaana. Tab `(0, 0)` sabse bada nahi rehta aur neighbour wala logic toot jaata hai.
- Sirf ek direction push karna (sirf `(i + 1, j)`). Tab `(0, 1)` jaise candidates kabhi heap mein aate hi nahi.
:::

::: tutorial c-topk-cosine-similarity
#### Problem (apne words mein)
`n` vectors diye hain (vector ka id = uska index) aur ek query vector `q`. Un `k` vectors ke ids lautao jinki `q` ke saath **cosine similarity** sabse zyada hai, best pehle. Cosine = `(q · v) / (|q| × |v|)`, yaani dono vectors ke beech ke angle ka cos: 1 = same direction, 0 = perpendicular, −1 = ulta. Do vectors ka score barabar ho toh **chhota id pehle** (taaki answer har run pe same aaye). Zero vector ka cosine define nahi hota, use skip karo.

Example: vectors `[(3,4), (1,0), (6,8), (0,2), (−3,4), (8,6), (0,0)]`, query `(4,3)`:
- k = 3 → `[5 (1.00), 0 (0.96), 2 (0.96)]`. Id 0 aur 2 ka score barabar hai, kyunki `(6,8)` bas `(3,4)` ka double hai: cosine length nahi, sirf direction dekhta hai.
- k = 2 → `[5, 0]`: tie mein id 0 jeeta, id 2 bahar.

#### Brute force
Har vector ka cosine nikaalo, poori list ko score (desc) aur id (asc) se sort karo, pehle k lo. Time O(n·d + n log n), jahan d = dimensions; space O(n) saare scores ke liye. Chalega, par jab n = 10 lakh aur k = 5 ho, toh 10 lakh scores ko sort karna bekaar ka kaam hai: humein sirf top 5 ka order chahiye.

#### Optimal intuition
Do alag tricks hain, dono interview mein bolo:

**1. Normalise ek hi baar.** Har vector ko pehle hi length 1 pe scale kar do (`v / |v|`, index banate waqt, ek baar). Query ko bhi har query pe ek baar. Ab `|q| = |v| = 1`, toh **cosine = dot product**: har comparison mein do square roots aur ek division bach gaye. Vector databases yahi karte hain.

**2. Top-k = size-k min-heap** (pattern: **Top-K with a heap**, jaise Kth Largest Element). Heap mein ab tak ke k best rakho, aur root pe unmein se **sabse kharab** (lowest score; tie pe bada id). Naya vector aaya: heap mein k se kam hain toh daal do; warna agar naya root se behtar hai toh root nikaalo, naya daalo. End mein heap ko poll karke ulta karo. O(n log k) time aur O(k) space: n = 10 lakh, k = 5 pe log k ≈ 2.3, log n ≈ 20.

Tie-break comparator ke andar hi likho ("score desc, phir id asc"), warna kaunsa id bachega woh heap ke internal order pe depend karega aur do runs (ya sort vs heap) alag answers denge.

**Ye kahan dikhta hai:** ye exactly woh "brute force" hai jo [aie-08](#/topic/aie-08) (vector search) ka starting point hai: exact top-k by dot product, ek min-heap ke saath. Embeddings kya hain aur cosine vs dot product ka farak [aie-04](#/topic/aie-04) mein hai. Crore vectors pe ye har query pe har vector padhta hai, isliye wahan HNSW/IVF jaise approximate indexes aate hain; par unke andar bhi aakhri top-k isi heap se nikalta hai.

#### Dry run
Query `(4,3)` normalise → `(0.8, 0.6)`. Normalised vectors: id 0 `(0.6, 0.8)`, id 1 `(1, 0)`, id 2 `(0.6, 0.8)`, id 3 `(0, 1)`, id 4 `(−0.6, 0.8)`, id 5 `(0.8, 0.6)`, id 6 zero (skip). k = 2. Heap ko `id:score` likha hai, root (sabse kharab) pehle.

| id | Score (dot) | Heap pehle | Kya hua | Heap baad |
|---|---|---|---|---|
| 0 | 0.48 + 0.48 = 0.96 | {} | size < 2, daalo | {0:0.96} |
| 1 | 0.80 | {0:0.96} | size < 2, daalo | {1:0.80, 0:0.96} |
| 2 | 0.96 | root 1:0.80 | 0.96 > 0.80, root hatao | {2:0.96, 0:0.96} (tie: bada id root pe) |
| 3 | 0.60 | root 2:0.96 | 0.60 < 0.96, skip | same |
| 4 | −0.48 + 0.48 = 0 | root 2:0.96 | skip | same |
| 5 | 0.64 + 0.36 = 1.00 | root 2:0.96 | 1.00 > 0.96, root (id 2) hatao | {0:0.96, 5:1.00} |
| 6 | zero vector | | skip | same |

Poll: 0, phir 5 → ulta → `[5, 0]`. Agar root ka tie-break galat hota (chhota id root pe), toh id 5 aane pe id 0 nikal jaata aur answer `[5, 2]` aata.

#### Java code
```java run
import java.util.*;

public class Main {
    record Hit(int id, double score) {}

    // Scale a vector to length 1. Returns null for the zero vector (cosine is undefined there).
    static double[] normalize(double[] v) {
        double sq = 0;
        for (double x : v) sq += x * x;
        if (sq == 0) return null;
        double norm = Math.sqrt(sq);
        double[] u = new double[v.length];
        for (int i = 0; i < v.length; i++) u[i] = v[i] / norm;
        return u;
    }

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    // true if x should rank above y: higher score first, smaller id on a tie
    static boolean better(Hit x, Hit y) {
        if (x.score() != y.score()) return x.score() > y.score();
        return x.id() < y.id();
    }

    // Top-k by cosine with a min-heap of size k. unit[i] is vector i already normalised
    // (done once, at index time), so cosine(q, v) is just a dot product.
    static List<Hit> topK(double[][] unit, double[] query, int k) {
        double[] q = normalize(query);
        List<Hit> result = new ArrayList<>();
        if (q == null || k <= 0) return result;
        // root = the worst of the k best so far: lowest score, and on a tie the larger id
        PriorityQueue<Hit> heap = new PriorityQueue<>((a, b) -> better(a, b) ? 1 : better(b, a) ? -1 : 0);
        for (int id = 0; id < unit.length; id++) {
            if (unit[id] == null) continue;                      // zero vector: skip
            Hit h = new Hit(id, dot(q, unit[id]));
            if (heap.size() < k) heap.offer(h);
            else if (better(h, heap.peek())) { heap.poll(); heap.offer(h); }
        }
        while (!heap.isEmpty()) result.add(heap.poll());         // worst first
        Collections.reverse(result);                             // best first
        return result;
    }

    // Brute force: score everything, sort everything, take k.
    static List<Hit> topKBySort(double[][] unit, double[] query, int k) {
        double[] q = normalize(query);
        List<Hit> all = new ArrayList<>();
        if (q == null) return all;                               // zero query: cosine undefined
        for (int id = 0; id < unit.length; id++) if (unit[id] != null) all.add(new Hit(id, dot(q, unit[id])));
        all.sort((a, b) -> better(a, b) ? -1 : better(b, a) ? 1 : 0);
        return all.subList(0, Math.min(k, all.size()));
    }

    static String show(List<Hit> hits) {
        StringBuilder sb = new StringBuilder();
        for (Hit h : hits) sb.append(String.format(Locale.ROOT, "(id %d, %.4f) ", h.id(), h.score()));
        return sb.toString().trim();
    }

    public static void main(String[] args) {
        double[][] vectors = {{3, 4}, {1, 0}, {6, 8}, {0, 2}, {-3, 4}, {8, 6}, {0, 0}};
        double[][] unit = new double[vectors.length][];
        for (int i = 0; i < vectors.length; i++) unit[i] = normalize(vectors[i]);   // once, at index time
        double[] query = {4, 3};

        for (int k : new int[]{2, 3, 4}) {
            List<Hit> heap = topK(unit, query, k);
            System.out.println("k=" + k + ": " + show(heap));
            System.out.println("  sort agrees: " + heap.equals(topKBySort(unit, query, k)));
        }
        System.out.println("k=10 (only 6 non-zero vectors): " + topK(unit, query, 10).size() + " hits");
    }
}
```

```output
k=2: (id 5, 1.0000) (id 0, 0.9600)
  sort agrees: true
k=3: (id 5, 1.0000) (id 0, 0.9600) (id 2, 0.9600)
  sort agrees: true
k=4: (id 5, 1.0000) (id 0, 0.9600) (id 2, 0.9600) (id 1, 0.8000)
  sort agrees: true
k=10 (only 6 non-zero vectors): 6 hits
```

Output padho: k = 2 pe tie ki wajah se id 2 bahar, k = 3 pe andar (id 0 ke baad). Heap aur full sort har k pe same list dete hain, kyunki dono ek hi `better()` rule use karte hain. k = 10 pe sirf 6 hits, kyunki zero vector skip hua.

#### Complexity
Time: O(n·d + n log k): har vector ka ek dot product (d multiply-adds), aur heap mein har vector pe max O(log k). Normalisation index time pe ek baar O(n·d), har query pe sirf query ka O(d). Space: O(k) heap (unit vectors index ka hissa hain, query ka kaam nahi).

#### Common mistakes
- Max-heap bana dena aur saare n vectors daal ke k baar poll karna: sahi answer, par O(n log n) time aur O(n) space; poora fayda gaya. Top-k **largest** ke liye **min**-heap of size k.
- Har comparison mein `|q|` aur `|v|` dobara nikaalna. Vectors ko ek baar normalise karo (aur query ko ek baar), phir cosine = dot product.
- Tie-break bhool jaana ya sirf sort mein likhna: heap ka root tie pe "kaunsa nikle" decide karta hai, toh rule comparator mein bhi hona chahiye, warna heap aur sort alag ids dete hain aur tests flaky ho jaate hain.
- Zero vector ko normalise karna: `0 / 0 = NaN`, aur `NaN` comparisons heap ka order chupchaap bigaad dete hain. Pehle check karo aur skip karo.
:::
