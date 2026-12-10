# HashMap internals: hashing, resize, treeify

[Chapter 6](#/topic/java-06) mein HashMap ek line mein nipat gaya tha: "buckets ka array, average O(1)". [Chapter 3](#/topic/java-03) mein tumne dekha ki `hashCode` bucket chunta hai aur `equals` bucket ke andar sahi key dhoondhta hai. Ab wada poora karte hain: JDK 25 ki `java/util/HashMap.java` kholke dekhenge ki `put` aur `get` andar kya karte hain. SDE-2 interview mein ye lagbhag pakka aata hai, aur follow-ups gehre jaate hain: "`h ^ (h >>> 16)` kyun?", "capacity power of two kyun?", "0.75 kyun?", "resize mein entries kahan jaati hain?", "treeify 8 pe kyun, aur 64 ka kya role hai?", "Java 7 wala infinite loop kya tha?". Har jawab source se nikalenge, JDK 25 ke exact field aur constant names ke saath.

## Andar ka dhaancha: `table`, `Node` aur fields

HashMap ka dil ek array hai:

```java nocheck
transient Node<K,V>[] table;
```

Array ka har slot ek **bucket** hai (source code mein "bin"). Khaali bucket `null` hota hai. Bhara hua bucket ek linked list ka pehla node hota hai, ya bahut bhar jaaye toh ek red-black tree ka root. `table.length` ko **capacity** kehte hain, aur ye hamesha power of two hoti hai: 16, 32, 64...

Har entry ek `Node` hai (JDK 25 se, methods hata ke):

```java nocheck
static class Node<K,V> implements Map.Entry<K,V> {
    final int hash;      // spread hash of the key, computed once when the node is created
    final K key;
    V value;
    Node<K,V> next;      // next node in the same bucket (singly linked)
}
```

Do baatein yahin se nikalti hain:

- `hash` **final** hai: insert ke waqt ek baar calculate hoke node mein save. Lookup pehle yahi stored hash compare karta hai (sasta `int` comparison), aur resize bhi yahi use karta hai, `hashCode()` dobara call nahi hota. Mutable keys isi wajah se tootti hain.
- `key` final hai, `value` nahi. Same key pe dobara `put` sirf value badalta hai; node aur key object purane hi rehte hain (Trap 8). `next` ek hi direction mein hai: bucket ek singly linked chain hai.

Baaki fields:

| Field | Kaam |
|---|---|
| `transient int size` | kitne key-value mappings hain |
| `transient int modCount` | structural changes ka counter, fail-fast iterators ke liye |
| `int threshold` | size isse upar gaya toh resize (`capacity × loadFactor`). Table banne se pehle initial capacity bhi yahin rakhi jaati hai |
| `final float loadFactor` | table kitna bharne dena hai; default `0.75f` |
| `transient Set<Map.Entry<K,V>> entrySet` | `entrySet()` view ka cache |

Aur constants, jo interview mein naam se poochhe jaate hain:

| Constant | Value | Matlab |
|---|---|---|
| `DEFAULT_INITIAL_CAPACITY` | `1 << 4` (16) | default buckets |
| `MAXIMUM_CAPACITY` | `1 << 30` | table isse bada nahi hota |
| `DEFAULT_LOAD_FACTOR` | `0.75f` | default load factor |
| `TREEIFY_THRESHOLD` | 8 | bucket ki list kab tree bane |
| `UNTREEIFY_THRESHOLD` | 6 | resize ke split mein tree kab wapas list bane |
| `MIN_TREEIFY_CAPACITY` | 64 | isse chhote table mein treeify ki jagah resize |

### Lazy allocation

`new HashMap<>()` koi array nahi banata: sirf `loadFactor` set hota hai, `table` `null` aur `threshold` 0 rehte hain. `new HashMap<>(100)` bhi nahi: wo `tableSizeFor(100)`, yaani 128, ko kuch der ke liye `threshold` field mein rakh deta hai. Asli array **pehle `put`** pe `resize()` banata hai, toh hazaaron DTOs mein pade khaali maps 16 slots ki memory nahi khaate. `ArrayList` bhi yahi karta hai ([chapter 6](#/topic/java-06)).

## `hash()`: spreading aur power-of-two index

Key se bucket tak do steps hain:

```java nocheck
static final int hash(Object key) {
    int h;
    return (key == null) ? 0 : (h = key.hashCode()) ^ (h >>> 16);
}

// inside putVal / getNode, with n = table.length:
int index = (n - 1) & hash;
```

Pehle index wala hissa samjho. `n = 16` hai toh `n - 1 = 15 = 0b1111`, aur `& 15` hash ke sirf aakhri 4 bits rakhta hai. Power of two `n` ke liye ye bilkul `hash mod n` jaisa hai, teen fayde ke saath:

1. **Speed**: `&` ek simple bit operation hai, jabki `%` division hai aur kaafi mehnga.
2. **Negative hash**: `hashCode()` negative ho sakta hai. `"Interview".hashCode() % 16` ka result `-15` hai, aur array index `-15` matlab exception. `(n - 1) & hash` hamesha `0` se `n - 1` ke beech rehta hai.
3. **Resize split**: capacity double hone pe mask mein bas ek bit judti hai. Isi se resize mein har node ki nayi jagah ek bit dekh ke tay ho jaati hai (resize section).

Keemat bhi hai: 16 buckets wala table 32-bit hash ke **sirf neeche ke 4 bits** dekhta hai. Jin keys ke hashCodes sirf upar ke bits mein alag hain, wo sab ek bucket mein girenge (source comment ka example: chhote table mein poore numbers wali `Float` keys). Isiliye `hash()` **spreading** karta hai: `h >>> 16` upar ke 16 bits neeche laata hai, aur XOR unhe neeche ke 16 bits mein mila deta hai. Ab index pe upar ke bits ka bhi asar padta hai.

```java
public class SpreadDemo {
    static int spread(int h) { return h ^ (h >>> 16); }     // what HashMap.hash() does for a non-null key

    public static void main(String[] args) {
        int n = 16;                                          // table length: always a power of two
        for (int i = 1; i <= 4; i++) {
            int h = i << 16;                                 // hashCodes that differ ONLY in the high bits
            System.out.println("hashCode " + h + ": raw index " + ((n - 1) & h)
                    + ", spread index " + ((n - 1) & spread(h)));
        }
        int neg = "Interview".hashCode();
        System.out.println(neg + " % 16 = " + (neg % n) + ", but (n - 1) & spread = " + ((n - 1) & spread(neg)));
    }
}
```

Output:

```
hashCode 65536: raw index 0, spread index 1
hashCode 131072: raw index 0, spread index 2
hashCode 196608: raw index 0, spread index 3
hashCode 262144: raw index 0, spread index 4
-1787891359 % 16 = -15, but (n - 1) & spread = 15
```

Bina spreading ke chaaron keys bucket 0 mein jaatin; spreading ke baad chaar alag buckets. Sirf ek shift aur ek XOR kyun? Source comment ka trade-off: zyada tar hashCodes pehle se theek bikhre hote hain, aur bahut bure cases tree bins sambhal lete hain, toh sabse sasta mixing kaafi hai. (Java 7 mein kai shifts wala bhaari function tha; Java 8 ne trees aane ke baad use halka kiya.)

### `tableSizeFor`: capacity hamesha power of two

Tum `new HashMap<>(100)` likho, table 100 ka nahi banega. Constructor capacity ko agle power of two tak round up karta hai:

```java nocheck
static final int tableSizeFor(int cap) {
    int n = -1 >>> Integer.numberOfLeadingZeros(cap - 1);
    return (n < 0) ? 1 : (n >= MAXIMUM_CAPACITY) ? MAXIMUM_CAPACITY : n + 1;
}
```

`cap = 100` lo: `99 = 0b1100011` (7 bits), toh `numberOfLeadingZeros` 25 hai. `-1 >>> 25` saat 1s deta hai (`0b1111111` = 127), aur `+ 1` se 128. `cap - 1` isliye ki agar cap khud power of two ho (16) toh wahi rahe: `15 = 0b1111` → 16.

| `new HashMap<>(x)` | 1 | 10 | 16 | 17 | 100 | 1000 |
|---|---|---|---|---|---|---|
| capacity | 1 | 16 | 16 | 32 | 128 | 1024 |

## `put` ka poora safar: `putVal`

`put(key, value)` seedha `putVal(hash(key), key, value, false, true)` call karta hai. Teesra argument `onlyIfAbsent` hai (`putIfAbsent` ise `true` bhejta hai), chautha `evict` (LinkedHashMap ke hook ke liye). JDK 25 ka code, comments humare:

```java nocheck
final V putVal(int hash, K key, V value, boolean onlyIfAbsent, boolean evict) {
    Node<K,V>[] tab; Node<K,V> p; int n, i;
    if ((tab = table) == null || (n = tab.length) == 0)
        n = (tab = resize()).length;                          // 1. lazy allocation
    if ((p = tab[i = (n - 1) & hash]) == null)
        tab[i] = newNode(hash, key, value, null);             // 2. empty bin: just place it
    else {
        Node<K,V> e; K k;
        if (p.hash == hash &&
            ((k = p.key) == key || (key != null && key.equals(k))))
            e = p;                                            // 3. first node is the same key
        else if (p instanceof TreeNode)
            e = ((TreeNode<K,V>)p).putTreeVal(this, tab, hash, key, value);   // 4. tree bin
        else {
            for (int binCount = 0; ; ++binCount) {            // 5. walk the list
                if ((e = p.next) == null) {
                    p.next = newNode(hash, key, value, null); //    append at the TAIL
                    if (binCount >= TREEIFY_THRESHOLD - 1)    //    bin already had 8 nodes
                        treeifyBin(tab, hash);
                    break;
                }
                if (e.hash == hash &&
                    ((k = e.key) == key || (key != null && key.equals(k))))
                    break;                                    //    same key found in the chain
                p = e;
            }
        }
        if (e != null) {                                      // 6. existing key: replace value
            V oldValue = e.value;
            if (!onlyIfAbsent || oldValue == null)
                e.value = value;
            afterNodeAccess(e);
            return oldValue;                                  //    no modCount++, no size++
        }
    }
    ++modCount;                                               // 7. a new mapping was added
    if (++size > threshold)
        resize();
    afterNodeInsertion(evict);
    return null;
}
```

Code ke numbers ke hisaab se, jo baatein interview mein bolne layak hain:

- **Step 1**: table pehle `put` pe banta hai (default 16, threshold 12).
- **Step 3 ka order**: pehle `p.hash == hash` (sasta `int` compare), phir `==`, aur tab jaake `equals`. Hash match na ho toh `equals` call hi nahi hota; same object ho toh `equals` ki zaroorat nahi. [Chapter 3](#/topic/java-03) ka "equals tabhi chalta hai jab hash match ho" yahin se aata hai.
- **Step 5**: naya node **tail** pe judta hai. `binCount >= 7` ka matlab hai list mein pehle se 8 nodes the aur ye 9th juda, tab `treeifyBin`.
- **Step 6**: existing key pe sirf value badalti hai aur purani value return hoti hai. `modCount` aur `size` nahi chhoote, kyunki ye structural change nahi.
- **Step 7**: resize insert ke **baad** hota hai. `afterNodeAccess`/`afterNodeInsertion` HashMap mein khaali hooks hain; `LinkedHashMap` inhe override karke order aur LRU eviction sambhalta hai ([chapter 8](#/topic/java-08)).

```mermaid
flowchart TD
    A["put(key, value)"] --> B["hash = hash(key)"]
    B --> C{"table null?"}
    C -->|haan| D["resize(): table banao"]
    C -->|nahi| E["i = (n - 1) AND hash"]
    D --> E
    E --> F{"tab[i] khaali?"}
    F -->|haan| G["tab[i] = newNode"]
    F -->|nahi| H{"bin mein same key mili?"}
    H -->|haan| I["value replace, purani value return"]
    H -->|nahi| J["tail pe append ya putTreeVal"]
    J --> K{"bin mein pehle se 8 the?"}
    K -->|haan| L["treeifyBin"]
    K -->|nahi| M["++modCount"]
    L --> M
    G --> M
    M --> N{"++size > threshold?"}
    N -->|haan| O["resize()"]
    N -->|nahi| P["return null"]
    O --> P
```

## `get` aur `getNode`

`get(key)` andar `getNode(key)` call karta hai (JDK 25 mein signature `final Node<K,V> getNode(Object key)` hai):

```java nocheck
final Node<K,V> getNode(Object key) {
    Node<K,V>[] tab; Node<K,V> first, e; int n, hash; K k;
    if ((tab = table) != null && (n = tab.length) > 0 &&
        (first = tab[(n - 1) & (hash = hash(key))]) != null) {
        if (first.hash == hash && // always check first node
            ((k = first.key) == key || (key != null && key.equals(k))))
            return first;
        if ((e = first.next) != null) {
            if (first instanceof TreeNode)
                return ((TreeNode<K,V>)first).getTreeNode(hash, key);
            do {
                if (e.hash == hash &&
                    ((k = e.key) == key || (key != null && key.equals(k))))
                    return e;
            } while ((e = e.next) != null);
        }
    }
    return null;
}
```

Wahi recipe: hash, index, pehla node (zyada tar buckets mein ek hi node hota hai, isliye ye fast path hai), phir tree ya list. `containsKey`, `getOrDefault`, `replace` sab isi pe chalte hain.

Ek important baat: `get` ka `null` do cheezein bata sakta hai, "key nahi hai" ya "key hai par value `null` hai". Farak chahiye toh `containsKey`. `ConcurrentHashMap` ne isi ambiguity ki wajah se null values hi band kar di hain ([chapter 8](#/topic/java-08)).

### Worked example: paanch keys, teen buckets

```java
import java.util.*;

public class BucketDemo {
    static int spread(Object key) {                          // same as HashMap.hash()
        int h;
        return key == null ? 0 : (h = key.hashCode()) ^ (h >>> 16);
    }

    public static void main(String[] args) {
        Map<String, Integer> map = new HashMap<>();          // 16 buckets after the first put
        for (String k : List.of("Flipkart", "PhonePe", "Uber", "Aa", "BB")) {
            map.put(k, k.length());
            System.out.println(k + ": hashCode " + k.hashCode() + ", index " + (15 & spread(k)));
        }
        System.out.println(map);
        System.out.println(map.get("PhonePe") + " " + map.get("Swiggy"));
    }
}
```

Output:

```
Flipkart: hashCode 1916568613, index 9
PhonePe: hashCode 1069169635, index 9
Uber: hashCode 2629658, index 2
Aa: hashCode 2112, index 0
BB: hashCode 2112, index 0
{Aa=2, BB=2, Uber=4, Flipkart=8, PhonePe=7}
7 null
```

```mermaid
flowchart LR
    subgraph T["table: Node array, length 16"]
        direction TB
        S0["0"]
        S2["2"]
        S9["9"]
        SN["baaki 13 slots: null"]
    end
    S0 --> A["Aa, hash 2112"] --> B["BB, hash 2112"]
    S2 --> U["Uber, hash 2629682"]
    S9 --> F["Flipkart, hash 1916597785"] --> P["PhonePe, hash 1069155417"]
```

(Diagram mein node ke andar wala stored hash hai, yaani spread ke baad wala.) Yahan collision ke dono roop dikhte hain:

- **Bucket 9**: `"Flipkart"` aur `"PhonePe"` ke hash alag hain, bas index same aaya. `get("PhonePe")` pehle node pe `first.hash == hash` fail hote hi aage badh jaata hai, `"Flipkart".equals(...)` call hi nahi hota. Stored hash ka yahi fayda hai.
- **Bucket 0**: `"Aa"` aur `"BB"` ka `hashCode` hi same hai (2112). Yahan hash compare pass hota hai aur `equals` hi farak karta hai.

Aur print order dekho: `{Aa, BB, Uber, Flipkart, PhonePe}`. Ye insertion order nahi, **bucket order** hai (0, 2, 9), aur har bucket ke andar chain order.

## Collisions aur chaining

Do alag keys ek bucket mein aayein toh **collision** hai, aur HashMap use **separate chaining** se sambhalta hai: bucket ek list hai. (Open addressing, yaani agla khaali slot dhoondhna, `IdentityHashMap` karta hai, HashMap nahi.)

Average O(1) ka daawa ek assumption pe khada hai: hash achha bikhra ho aur load factor 0.75 se upar na jaaye. Source comment ke mutabik random hashes pe kisi bucket mein k nodes hone ki probability lagbhag Poisson distribution follow karti hai (parameter ~0.5):

| Nodes in a bin | 0 | 1 | 2 | 3 | 4 | ... | 8 |
|---|---|---|---|---|---|---|---|
| Probability | 0.607 | 0.303 | 0.076 | 0.013 | 0.0016 | ... | 0.00000006 |

Achhe hashCodes ke saath 8 nodes wala bucket lagbhag kabhi nahi banta. Isi wajah se `TREEIFY_THRESHOLD = 8` hai: tree tabhi bane jab kuch sach mein gadbad ho. Worst case mein (sab keys ek bucket mein, jaise `hashCode()` `return 42;`) list pe har `get` O(n) hai. Java 8 se pehle yahi end tha; Java 8 ke tree bins kuch shartein poori hon toh ise O(log n) kar dete hain.

## Resize: table double karna

### Kab hota hai

- `putVal` mein nayi key judne ke baad `++size > threshold`.
- `treeifyBin` mein, jab table `MIN_TREEIFY_CAPACITY` (64) se chhota ho.
- `putAll` / `new HashMap<>(otherMap)` mein pehle hi, aane wale size ke hisaab se.
- `computeIfAbsent`, `compute`, `merge` mein **pehle** (`size > threshold` ho toh, insert se pehle).

`threshold = capacity × loadFactor`. Default map: 16 × 0.75 = 12, toh **13th** key judte hi table 32 ka ho jaata hai (threshold 24), phir 64 (48), 128 (96)... Har resize mein `newCap = oldCap << 1` aur `newThr = oldThr << 1`. `MAXIMUM_CAPACITY` (2^30) pe pahunch ke threshold `Integer.MAX_VALUE` ho jaata hai aur table aur nahi badhta.

**0.75 kyun?** Javadoc ke shabdon mein ye "time aur space ke beech achha tradeoff" hai. Load factor bada (jaise 1.0) toh memory kam lagegi par chains lambi, aur `get`/`put` dono dheeme. Chhota (jaise 0.5) toh chains chhoti par aadhe buckets khaali, aur iteration bhi mehngi (neeche). 0.75 pe average bucket occupancy ~0.5 rehti hai (upar wali Poisson table), jo practically chhoti chains deti hai bina bahut memory gawaye.

### Java 8 ka split trick: lo aur hi lists

Naive resize har node ka index naye `n` se dobara nikalta. Java 8 ek observation use karta hai. Capacity 16 se 32 hui toh mask `0b01111` se `0b11111` ho gaya: **sirf ek nayi bit judi, jiski value `oldCap` (16) hai.** Toh har node ke liye sirf do options hain:

- `(hash & oldCap) == 0`: nayi bit 0 hai, index **wahi** rehta hai (`j`). Ye "lo" list.
- `(hash & oldCap) != 0`: nayi bit 1 hai, index **`j + oldCap`** ho jaata hai. Ye "hi" list.

Worked example: 16 buckets wale table ke bucket 1 mein chaar nodes hain, hashes 1, 17, 33, 49 (isi order mein). Resize 32 pe:

| hash | binary (neeche ke 6 bits) | `hash & 16` | list | naya index |
|---|---|---|---|---|
| 1 | `00 0001` | 0 | lo | 1 |
| 17 | `01 0001` | 16 | hi | 1 + 16 = 17 |
| 33 | `10 0001` | 0 | lo | 1 |
| 49 | `11 0001` | 16 | hi | 17 |

Cross-check: `33 & 31 = 1` aur `49 & 31 = 17`. `resize()` ek pass mein chain ko `loHead/loTail` aur `hiHead/hiTail` mein baant deta hai, phir `newTab[j] = loHead` aur `newTab[j + oldCap] = hiHead`. Nodes **tail pe** jodte hain, toh relative order bacha rehta hai: lo `[1, 33]`, hi `[17, 49]`. Na `hashCode()` dobara call, na modulo. Tree bins ke liye yahi kaam `TreeNode.split` karta hai, aur jo half 6 (`UNTREEIFY_THRESHOLD`) ya kam nodes ka bache, wo wapas list ban jaata hai.

Ye split iteration order bhi badal deta hai, aur ye bina reflection ke dikhta hai. `Integer.hashCode()` value khud hai, toh chhote numbers ka bucket bas `value & (n - 1)` hai:

```java
import java.util.*;

public class ResizeOrderDemo {
    public static void main(String[] args) {
        Map<Integer, String> m = new HashMap<>();            // 16 buckets, threshold 12
        for (int k : new int[] {5, 33, 2, 17, 1}) m.put(k, "v");
        System.out.println(m.keySet());                      // bucket 1 holds 33 -> 17 -> 1

        for (int k = 6; k <= 12; k++) m.put(k, "v");         // size 12: still 16 buckets
        System.out.println(m.keySet());

        m.put(13, "v");                                      // size 13 > 12: resize to 32
        System.out.println(m.keySet());                      // 17 moved to bucket 17 (hi list)
    }
}
```

Output:

```
[33, 17, 1, 2, 5]
[33, 17, 1, 2, 5, 6, 7, 8, 9, 10, 11, 12]
[33, 1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17]
```

`5` sabse pehle daala tha, phir bhi aakhri mein dikha: order bucket ka hai. Bucket 1 mein `33`, `17`, `1` jude (teeno `& 15` pe 1). 13th put pe resize hua: `33` aur `1` (bit 16 zero) lo list mein bucket 1 pe rahe, order bacha; `17` (bit 16 set) hi list mein bucket 17 pe gaya, isliye ab sabse aakhri mein hai.

### Resize ki keemat aur presizing

Ek resize O(n) hai (naya array, har node relink). Capacity double hoti hai, toh n puts ka total phir bhi O(n), yaani amortised O(1) per put. Par teen practical baatein:

- **Latency spike**: resize trigger karne wala ek `put` saari keemat chukata hai. Lakhon entries wale map mein ye ek request ki latency mein dikhta hai, aur purana array garbage banta hai.
- **Table kabhi chhota nahi hota**: `remove` aur `clear()` sirf entries hatate hain, bada array pada rehta hai.
- **Iteration O(capacity + size) hai**: iterator har slot pe jaata hai, khaali ho tab bhi. Javadoc isi liye kehta hai ki iteration matter kare toh initial capacity bahut badi mat rakho.

Size pehle se pata ho toh presize karo, par **constructor ka argument capacity hai, entries ki ginti nahi**:

| Code | Capacity | Threshold | 100 entries daalne pe |
|---|---|---|---|
| `new HashMap<>()` | 16 | 12 | 4 resizes: 13th, 25th, 49th aur 97th put pe (aakhir mein 256) |
| `new HashMap<>(100)` | 128 | 96 | 97th put pe ek resize (256) |
| `HashMap.newHashMap(100)` (Java 19) | 256 | 192 | koi resize nahi |

`HashMap.newHashMap(int numMappings)` (Java 19) andar `calculateHashMapCapacity` use karta hai: `(int) Math.ceil(numMappings / (double) DEFAULT_LOAD_FACTOR)`, yaani 100 / 0.75 → 134 → `tableSizeFor` → 256. JDK 25 ke constructors ka Javadoc khud `@apiNote` mein yahi recommend karta hai. Same family: `HashSet.newHashSet`, `LinkedHashMap.newLinkedHashMap`, `LinkedHashSet.newLinkedHashSet`, `WeakHashMap.newWeakHashMap`. Java 19 se pehle: `new HashMap<>((int) Math.ceil(n / 0.75))`. `new HashMap<>(otherMap)` aur `putAll` ye hisaab khud kar lete hain.

::: interview
"N entries ke liye initial capacity kitni do?" Jawab: `ceil(N / 0.75)`, aur HashMap use agle power of two tak le jaayega. N = 100 pe `new HashMap<>(100)` galat hai: capacity 128 banegi, threshold 96, aur 97th put pe resize ho jaayega. Java 19+ mein seedha `HashMap.newHashMap(100)` likho. Saath mein bolo ki resize O(n) hai, aur bade map mein wo latency spike ban sakta hai, isliye presizing matter karti hai.
:::

## Treeify: jab bucket tree ban jaaye

### Kab: 8, 64 aur 6

`putVal` mein 9th node judte hi (bucket mein pehle se 8 the) `treeifyBin(tab, hash)` call hota hai. Par wo turant tree nahi banata:

```java nocheck
final void treeifyBin(Node<K,V>[] tab, int hash) {
    int n, index; Node<K,V> e;
    if (tab == null || (n = tab.length) < MIN_TREEIFY_CAPACITY)
        resize();                                   // small table: grow instead of treeify
    else if ((e = tab[index = (n - 1) & hash]) != null) {
        // replace every Node with a TreeNode (keeping next order), then hd.treeify(tab)
    }
}
```

Table 64 se chhota hai toh **resize** hota hai. Logic: chhote table mein lambi chain ki sabse sambhavit wajah kam buckets hain. Doubling se keys bikhar jaayengi, aur tree (jiske nodes do guna bade hain) ki zaroorat nahi padegi.

Maan lo har key ka `hashCode()` same hai (`return 42;`), default map mein. Maine JDK 25 pe ye sequence `--add-opens` ke saath reflection laga ke verify kiya:

| Kaunsi key | Kya hua | Table | Bucket index | Bucket ka type |
|---|---|---|---|---|
| 1 se 8 | list mein append | 16 | 10 | list (8 nodes) |
| 9th | `treeifyBin`, table < 64, toh resize | 32 | 10 | list (9) |
| 10th | `treeifyBin`, phir resize | 64 | 42 | list (10) |
| 11th | `treeifyBin`, ab treeify | 64 | 42 | `TreeNode` bin (11) |

Same hash wale nodes resize mein saath hi rehte hain (sabki `hash & oldCap` bit same hai), isliye in resizes se chain chhoti nahi hui; bure hash mein ye bas tree tak ka raasta lamba karte hain.

Wapas list: resize ke `split` mein jo half 6 ya kam nodes ka ho (`UNTREEIFY_THRESHOLD`), aur `remove` pe jab tree bahut chhota dikhe (source comment: 2 se 6 nodes ke beech, shape pe depend). 8 pe banao, 6 pe todo: ye gap (hysteresis) jaan-boojh ke hai, taaki count 7-8 ke aas paas ghoome toh baar baar conversion na ho.

### `TreeNode`: andar kya hai

```java nocheck
static final class TreeNode<K,V> extends LinkedHashMap.Entry<K,V> {
    TreeNode<K,V> parent;  // red-black tree links
    TreeNode<K,V> left;
    TreeNode<K,V> right;
    TreeNode<K,V> prev;    // needed to unlink next upon deletion
    boolean red;
}
```

`TreeNode` `LinkedHashMap.Entry` ko extend karta hai (jo khud `HashMap.Node` extend karta hai), taaki ek hi class LinkedHashMap mein bhi chale. Source comment ke mutabik ye normal node se lagbhag **do guna bada** hai, isiliye tree sirf zaroorat pe. Tree bin mein `next` links bhi bane rehte hain, toh iteration aur untreeify list ki tarah chalte hain.

Tree mein nodes **kis order** mein lagte hain? Ye hissa interview mein farak dikhata hai:

1. Pehle **hash** se: chhota hash left, bada right. Ek bucket mein alag hash wali keys seedhe hash se O(log n) mein milti hain.
2. Hash barabar ho aur key `class C implements Comparable<C>` jaisi ho (`comparableClassFor` reflection se check karta hai), toh **`compareTo`** se.
3. Dono fail hon toh insert ke waqt **`tieBreakOrder`**: class name, phir `System.identityHashCode`. Ye sirf insert ki jagah tay karta hai; lookup isse kaam nahi chala sakta.

Nateeja: same hash **aur** non-Comparable keys pe `find` ko dono subtrees dhoondhne padte hain, toh lookup phir bhi **O(n)**. Source comment ke shabdon mein worst case O(log n) tab hai jab keys ke "distinct hashes" hon ya wo "orderable" hon.

### Ye kyun aaya: hash flooding

Java 8 mein ye change JEP 180 ("Handle Frequent HashMap Collisions with Balanced Trees") se aaya. Bure `hashCode` ke alawa ek bada concern security ka tha. `String.hashCode()` deterministic hai aur uska formula sabko pata hai. `"Aa"` aur `"BB"` dono ka hash 2112 hai, toh in do blocks ko jodke 2^k strings bana sakte ho jinka hash ek hi hai (`"AaAa"`, `"AaBB"`, `"BBAa"`, `"BBBB"` ...). Attacker aisi hazaaron keys ek HTTP request ke form parameters ya JSON body mein bheje, aur server unhe HashMap mein daale, toh list wale buckets mein har insert O(n) aur poori request O(n²) CPU. Isse **hash-flooding DoS** kehte hain. `String` Comparable hai, toh tree bin mein ye O(log n) per operation pe ruk jaata hai.

### Demo: colliding keys aur timing

Treeify seedhe dekhne ke liye `table` field padhna padega. JDK 25 pe bina flags ke ye reflection fail hota hai:

```
java.lang.reflect.InaccessibleObjectException: Unable to make field transient java.util.HashMap$Node[] java.util.HashMap.table accessible: module java.base does not "opens java.util" to unnamed module @6ee12bac
```

(Upar wali 9/10/11 table maine `--add-opens java.base/java.util=ALL-UNNAMED` laga ke verify ki thi, jo production code mein nahi karna chahiye.) Isliye demo **time measure** karta hai:

```java
import java.util.*;

public class CollisionDemo {
    record GoodKey(int id) {}                                   // record hashCode: well spread

    record BadKey(int id) {                                     // every key in ONE bucket, not Comparable
        @Override public int hashCode() { return 42; }
    }

    record BadComparableKey(int id) implements Comparable<BadComparableKey> {
        @Override public int hashCode() { return 42; }          // still one bucket...
        @Override public int compareTo(BadComparableKey o) {    // ...but the tree bin can order keys
            return Integer.compare(id, o.id);
        }
    }

    static <K> long millis(List<K> keys) {
        long start = System.nanoTime();
        Map<K, Integer> map = new HashMap<>();
        for (int i = 0; i < keys.size(); i++) map.put(keys.get(i), i);
        for (K k : keys) if (map.get(k) == null) throw new AssertionError(k);
        return (System.nanoTime() - start) / 1_000_000;
    }

    public static void main(String[] args) {
        System.out.println("Aa".hashCode() + " " + "BB".hashCode());     // 2112 2112

        int n = 20_000;
        List<GoodKey> good = new ArrayList<>();
        List<BadKey> bad = new ArrayList<>();
        List<BadComparableKey> badCmp = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            good.add(new GoodKey(i));
            bad.add(new BadKey(i));
            badCmp.add(new BadComparableKey(i));
        }
        System.out.println("good hashCode          : " + millis(good) + " ms");
        System.out.println("constant, Comparable   : " + millis(badCmp) + " ms");
        System.out.println("constant, !Comparable  : " + millis(bad) + " ms");

        List<String> colliding = new ArrayList<>(List.of(""));       // 2^15 strings, ONE hashCode
        for (int round = 0; round < 15; round++) {
            List<String> next = new ArrayList<>();
            for (String s : colliding) { next.add(s + "Aa"); next.add(s + "BB"); }
            colliding = next;
        }
        Set<Integer> hashes = new HashSet<>();
        for (String s : colliding) hashes.add(s.hashCode());
        System.out.println(colliding.size() + " strings, distinct hashCodes = " + hashes.size());
        System.out.println("colliding Strings      : " + millis(colliding) + " ms");
    }
}
```

Sample output (JDK 25, laptop; timings har run aur machine pe alag aayenge, ratio dekho):

```
2112 2112
good hashCode          : 3 ms
constant, Comparable   : 16 ms
constant, !Comparable  : 1614 ms
32768 strings, distinct hashCodes = 1
colliding Strings      : 29 ms
```

Kya dikha:

- Achha hashCode: 20000 keys ke put + get ~3 ms.
- Same hash, par key **Comparable**: tree bin `compareTo` se O(log n) chalta hai. Dheema, par gracefully: ~16 ms.
- Same hash aur **non-Comparable**: tree bhi nahi bachata, har operation poora bucket chhaanta hai. ~100 guna dheema, aur O(n²): n = 10000 pe ~350 ms aaya, yaani n double karne pe time ~4 guna.
- 32768 colliding Strings (hash-flooding ka asli payload) kuch dasiyon ms mein (mere runs mein 29 se 60), kyunki `String` Comparable hai. Pure list mein yahi O(n²) hota.

::: tip
Treeify ek safety net hai, fix nahi. Apni keys ka `hashCode` sahi likho (records, `Objects.hash`, ya IDE generated, [chapter 3](#/topic/java-03)). Aur jo keys bahar se aati hain (request params, headers, JSON keys), unke liye `String` ya koi aur Comparable type hi key rakho, taaki bure case mein bhi tree O(log n) de sake.
:::

## `null` key

`hash(null)` 0 deta hai, toh `null` key hamesha **bucket 0** mein jaati hai. Comparison null-safe hai: `(k = p.key) == key` do nulls ko match karta hai, aur `key != null && key.equals(k)` null pe `equals` call hi nahi karta. Isliye ek `null` key aur kitni bhi `null` values chalti hain (HashSet mein ek `null` element). `ConcurrentHashMap`, `Hashtable` aur `Map.of` null key aur null value dono reject karte hain ([chapter 6 ki table](#/topic/java-06)).

## Iteration order: koi guarantee nahi

Javadoc saaf kehta hai: HashMap order ki koi guarantee nahi deta, aur ye bhi nahi ki order "time ke saath constant" rahega. Andar `HashIterator` table ko index 0 se `n - 1` tak chalta hai, aur har bucket ki chain ko order mein. Toh order keys ke hash, **capacity** (Trap 4, aur upar ka resize demo), aur bucket ke andar ke order pe depend karta hai. Chhoti JDK 25 detail: `put` naya node chain ki **tail** pe jodta hai, jabki `computeIfAbsent`, `compute` aur `merge` bucket ke **head** pe (`newNode(hash, key, v, first)`). Same keys, alag method, alag order.

`HashMap<Integer, ...>` mein chhote numbers aksar sorted dikhte hain, kyunki `Integer.hashCode()` value khud hai. Ye illusion hai: `16` aur `1` daalo, `{16=..., 1=...}` print hoga. Tests mein HashMap ka `toString()` compare karna isi wajah se flaky hai. Order chahiye toh `LinkedHashMap`, sorted chahiye toh `TreeMap`.

## `modCount` aur fail-fast iterators

`modCount` sirf **structural modification** pe badhta hai: nayi key insert, `remove`, `clear`. Existing key ki value badalna (`put` same key pe, `replace`, `Map.Entry.setValue`) structural nahi hai, isliye loop ke andar existing keys ki values badalna CME nahi deta, par nayi key daalna deta hai.

`HashIterator` bante waqt `expectedModCount = modCount` save karta hai aur har `nextNode()` pe compare karta hai (`hasNext()` sirf `next != null` dekhta hai). `iterator.remove()` `removeNode` ke baad `expectedModCount` re-sync kar leta hai. `forEach(BiConsumer)` aur `replaceAll` poora loop chalake **end mein** check karte hain, aur `computeIfAbsent`/`compute`/`merge` check karte hain ki tumhare function ne map toh nahi badla (Trap 5). Ye sab best effort hai; fail-fast vs snapshot vs weakly consistent iterators [chapter 9](#/topic/java-09) mein.

## Mutable keys: kya tootta hai, andar se

[Chapter 3](#/topic/java-03) mein dekha tha ki insert ke baad key mutate karo toh entry "gum" ho jaati hai. Exact wajah: `Node.hash` **final** hai aur insert ke waqt ka hash rakhta hai. Mutated key se `get` naya hash banata hai (galat bucket, ya `e.hash == hash` fail). Purani value wali equal key se `get` hash match kar leta hai, par `equals` ab mutated key se compare hota hai aur false deta hai. Resize bhi nahi bachata, kyunki wo `e.hash` use karta hai, `hashCode()` dobara nahi. Entry iteration mein dikhti hai par `get`/`remove` se nahi milti: memory leak. Aur key wapas purani state mein aaye toh entry phir mil jaati hai (Trap 3), jo bug ko aur confusing banata hai. Rule: keys immutable rakho (`String`, wrappers, enums, records).

## Thread safety: HashMap ko share mat karo

HashMap mein koi lock, `volatile` ya CAS nahi hai. Do threads ek saath likhein toh:

- Dono ko ek hi khaali bucket mila aur dono ne `tab[i] = newNode(...)` likha: ek entry overwrite. Same chain ki tail pe dono ne `p.next = ...` likha: ek node gayab.
- `++size` aur `++modCount` atomic nahi: `size()` asli entries se match nahi karta.
- Ek thread resize karke nodes naye table mein le ja raha hai, doosra purane table mein likh raha hai: wo entry naye table tak kabhi nahi pahunchti.

```java
import java.util.*;

public class RaceDemo {
    public static void main(String[] args) throws Exception {
        Map<Integer, Integer> map = new HashMap<>();
        int threads = 4, perThread = 25_000;
        List<Thread> workers = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            int base = t * perThread;                          // each thread has its OWN keys
            Thread w = new Thread(() -> {
                for (int i = 0; i < perThread; i++) map.put(base + i, i);
            });
            w.setDaemon(true);                                 // never keeps the JVM alive
            workers.add(w);
            w.start();
        }
        for (Thread w : workers) w.join(5_000);                // bounded wait, just in case
        int reachable = 0;
        for (int k = 0; k < threads * perThread; k++) if (map.containsKey(k)) reachable++;
        System.out.println("expected 100000, size() = " + map.size() + ", reachable keys = " + reachable);
    }
}
```

Sample output (har run alag; maine 8 baar chalaya, har baar entries gayab thin):

```
expected 100000, size() = 43061, reachable keys = 93233
```

Har thread ki keys alag thin, koi "same key ka race" nahi tha, phir bhi is run mein ~7000 entries gayab hui (doosre runs mein 20000 se 67000 tak). Aur `size()` asli reachable keys se bhi match nahi karta, kabhi kam, kabhi zyada, kyunki `size` ka counter khud lost updates ka shikaar hai. Koi exception nahi aaya. Silent corruption hi sabse khatarnak hai.

### Java 7 ka infinite loop, aur Java 8 mein kya badla

Interview ka classic sawaal, jisme accurate rehna zaroori hai:

- **Java 7** mein naya node bucket ke **head** pe judta tha, aur resize (`transfer`) har chain ko copy karte waqt **ulta** kar deta tha. Do threads ek saath resize karein toh ek ka purana `next` pointer aur doosre ka ulta order milke **cycle** bana sakte the (A → B → A). Phir us bucket pe `get` hamesha ghoomta: 100% CPU, thread hang.
- **Java 8+** mein append **tail** pe hai aur resize lo/hi split se **order bachata** hai, isliye wo reversal wala cycle ab nahi banta.
- Par HashMap thread-safe **nahi** bana. Lost entries aur galat `size` (upar ka demo) aaj bhi aate hain, aur race ke beech internal links (tree bins ke parent/left/right bhi) kisi bhi ajeeb state mein ja sakte hain. Javadoc ka rule: kam se kam ek thread structurally modify kare toh **bahar se synchronize** karna hi padega.

Fix:

- Shared, mutable map: **`ConcurrentHashMap`**. Atomic `merge`/`compute`/`computeIfAbsent`, lock-free reads. Internals [chapter 8](#/topic/java-08) mein, sahi use aur traps [mt-09](#/topic/mt-09) mein.
- `Collections.synchronizedMap(new HashMap<>())`: har call ek lock pe; iteration ke liye `synchronized (map)` khud lagana padega.
- Map ek baar banta hai aur phir sirf padha jaata hai: ek thread mein banao, `Map.copyOf(...)` se immutable karo, aur safely publish karo (jaise `final` field ya `volatile`). Concurrent **reads** bina writes ke safe hain.

::: warn
"Sirf ek thread likhta hai, baaki padhte hain" bhi safe nahi hai. Reader ko writer ka half-done state dikh sakta hai (jaise resize ke beech naya table jisme abhi saare nodes nahi pahunche), aur bina happens-before ke updates dikhne ki guarantee bhi nahi. Is case mein bhi `ConcurrentHashMap` lo. JMM aur happens-before: [mt-03](#/topic/mt-03).
:::

## `HashSet`: HashMap + dummy value

`HashSet` ka apna koi hashing code nahi hai. JDK 25 se:

```java nocheck
transient HashMap<E,Object> map;
static final Object PRESENT = new Object();   // dummy value shared by every entry

public boolean add(E e)         { return map.put(e, PRESENT) == null; }
public boolean remove(Object o) { return map.remove(o) == PRESENT; }
public boolean contains(Object o) { return map.containsKey(o); }
```

Element key banta hai, value hamesha wahi shared `PRESENT`. `add` `false` deta hai jab element pehle se tha (kyunki `put` ne purani value `PRESENT` lautaayi). Toh is chapter ki har baat (spreading, resize, treeify, null, iteration order, thread safety) HashSet pe bhi laagu hai. JDK 25 mein `HashSet(Collection c)` `HashMap.newHashMap(Math.max(c.size(), 12))` se presize karta hai, aur `LinkedHashSet` ek package-private HashSet constructor se andar `LinkedHashMap` banata hai. Har element ek poora `Node` hai, isliye `HashSet<Integer>` memory mein `boolean[]` ya `BitSet` se kaafi bhaari hai.

## Java 8 API methods andar se

`Map` interface mein ye default methods hain, par HashMap inhe **override** karta hai taaki ek hi hash aur ek hi bucket walk mein kaam ho jaaye. `get` + `put` likhoge toh do baar hashing aur do baar walk.

| Method | Andar kya hota hai | Yaad rakhne wali baat |
|---|---|---|
| `getOrDefault(k, d)` | `getNode`; node nahi mila toh `d` | key ki value `null` hai toh `null` milega, default nahi |
| `putIfAbsent(k, v)` | `putVal(..., onlyIfAbsent = true, ...)` | existing value `null` ho toh use bhi "absent" maan ke replace karta hai |
| `computeIfAbsent(k, f)` | bucket walk; value non-null mili toh wahi return; warna `f(k)`, aur non-null result insert | `f` ka `null` result kuch store nahi karta; multimap idiom: `.computeIfAbsent(k, x -> new ArrayList<>()).add(v)` |
| `computeIfPresent(k, f)` | value non-null ho toh `f(k, old)`; result `null` toh entry remove | sliding window counts: `v == 1 ? null : v - 1` |
| `compute(k, f)` | `f(k, oldOrNull)`; result `null` toh remove, warna set/insert | sabse general read-modify-write |
| `merge(k, v, f)` | absent (ya null value) toh `v` daalo; warna `f(old, v)`; result `null` toh remove | `v` null nahi ho sakta (NPE); frequency count: `merge(w, 1, Integer::sum)` |

Teeno compute-wale methods (aur `merge`) function call se pehle `modCount` yaad rakhte hain, aur function ke baad badla mila toh `ConcurrentModificationException`. Aur dhyan do: HashMap mein ye methods **atomic nahi** hain. Atomic sirf `ConcurrentHashMap` mein hain.

```java
import java.util.*;

public class ComputeDemo {
    public static void main(String[] args) {
        Map<String, Integer> freq = new HashMap<>();
        for (String w : "to be or not to be".split(" ")) freq.merge(w, 1, Integer::sum);
        System.out.println(freq.get("to") + " " + freq.get("or"));          // 2 1

        Map<String, List<String>> byCity = new HashMap<>();
        byCity.computeIfAbsent("Pune", k -> new ArrayList<>()).add("Asha");
        byCity.computeIfAbsent("Pune", k -> new ArrayList<>()).add("Ravi"); // list exists: function not called
        System.out.println(byCity);                                          // {Pune=[Asha, Ravi]}

        Map<Character, Integer> window = new HashMap<>(Map.of('a', 2, 'b', 1));
        window.computeIfPresent('b', (k, v) -> v == 1 ? null : v - 1);       // null result removes 'b'
        window.computeIfPresent('a', (k, v) -> v == 1 ? null : v - 1);       // 2 -> 1
        System.out.println(window);                                          // {a=1}

        System.out.println(byCity.computeIfAbsent("Delhi", k -> null));      // null: nothing stored
        System.out.println(byCity.containsKey("Delhi"));                     // false

        freq.merge("or", 1, (oldV, newV) -> null);                           // null result removes "or"
        System.out.println(freq.containsKey("or"));                          // false
    }
}
```

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: sirf `equals`, `hashCode` nahi

```java
import java.util.*;

public class HTrap1 {
    static class Point {
        final int x, y;
        Point(int x, int y) { this.x = x; this.y = y; }
        @Override public boolean equals(Object o) {
            return o instanceof Point p && p.x == x && p.y == y;
        }
    }

    public static void main(String[] args) {
        Set<Point> visited = new HashSet<>();
        visited.add(new Point(1, 2));
        visited.add(new Point(1, 2));
        System.out.println(visited.size());
        System.out.println(visited.contains(new Point(1, 2)));
        Point p = new Point(3, 4);
        visited.add(p);
        System.out.println(visited.contains(p));
    }
}
```

**Answer: `2`, `false`, `true`.** Har `new Point` ka identity hash alag hai, toh `putVal` ya toh alag bucket mein jaata hai, ya same bucket mein `p.hash == hash` pe hi fail ho jaata hai. `equals` tak baat pahunchti hi nahi. Teesri line `true` isliye ki wahi object hai: same identity hash, aur `==` match. "Equal objects, same hash" contract toota toh HashSet duplicates rakhta hai aur lookups miss karta hai. Fix: `hashCode` bhi override karo, ya `record Point(int x, int y)`.

### Trap 2: `int[]` ko key banana (DSA visited set)

```java
import java.util.*;

public class HTrap2 {
    public static void main(String[] args) {
        Set<int[]> seen = new HashSet<>();
        seen.add(new int[] {0, 1});
        System.out.println(seen.contains(new int[] {0, 1}));

        Set<List<Integer>> seenList = new HashSet<>();
        seenList.add(List.of(0, 1));
        System.out.println(seenList.contains(List.of(0, 1)));

        record Cell(int r, int c) {}
        Set<Cell> seenCell = new HashSet<>();
        seenCell.add(new Cell(0, 1));
        System.out.println(seenCell.contains(new Cell(0, 1)));
    }
}
```

**Answer: `false`, `true`, `true`.** Arrays `equals`/`hashCode` override nahi karte: dono `Object` wale hain (identity). Do alag `int[]` objects kabhi equal nahi, content chahe same ho. Grid BFS mein `Set<int[]> visited` likhna classic bug hai: har cell dobara visit hota hai. `List<Integer>` content pe hash karta hai, aur record compiler-generated `equals`/`hashCode` deta hai, toh `record Cell` sabse saaf hai. Performance chahiye toh `r * cols + c` ko `int` key banao, ya seedha `boolean[][]`.

### Trap 3: key mutate karo, phir wapas karo

```java
import java.util.*;

public class HTrap3 {
    public static void main(String[] args) {
        List<String> key = new ArrayList<>(List.of("a"));
        Map<List<String>, Integer> map = new HashMap<>();
        map.put(key, 1);

        key.add("b");
        System.out.println(map.get(key));
        System.out.println(map.get(List.of("a")));
        System.out.println(map.size());

        key.remove("b");
        System.out.println(map.get(key));
    }
}
```

**Answer: `null`, `null`, `1`, `1`.** Node mein insert ke waqt wala hash (`["a"]` ka) save hai. `get(key)` ab `["a", "b"]` ka hash nikalta hai, jo stored hash se match nahi karta. `get(List.of("a"))` ka hash match karta hai aur bucket bhi sahi hai, par `equals` `["a"]` ko node ki key (ab `["a", "b"]`) se compare karta hai: false. Entry map mein hai (size 1), par kisi bhi key se nahi milti. Key wapas `["a"]` hui toh hash phir stored hash se match aur `equals` bhi true, entry "zinda" ho gayi. Production mein ye "kabhi milta hai, kabhi nahi" wala bug ban jaata hai.

### Trap 4: same entries, alag order

```java
import java.util.*;

public class HTrap4 {
    public static void main(String[] args) {
        Map<Integer, String> m = new HashMap<>();
        m.put(1, "one");
        m.put(16, "sixteen");
        m.put(3, "three");
        System.out.println(m);

        Map<Integer, String> big = new HashMap<>(64);
        big.putAll(m);
        System.out.println(big);
        System.out.println(m.equals(big));
    }
}
```

**Answer: `{16=sixteen, 1=one, 3=three}`, `{1=one, 3=three, 16=sixteen}`, `true`.** 16 buckets mein `16 & 15 = 0`, toh `16` bucket 0 mein gaya aur sabse pehle print hua. 64 buckets mein `16` apne index 16 pe hai, toh aakhri mein. Entries same hain, isliye `equals` true, par `toString` alag. Isiliye tests mein HashMap ka printed form compare mat karo, aur order chahiye toh `LinkedHashMap`/`TreeMap` lo.

### Trap 5: `computeIfAbsent` ke saath recursive memo

```java
import java.util.*;

public class HTrap5 {
    static Map<Integer, Long> memo = new HashMap<>();

    static long fib(int n) {
        if (n < 2) return n;
        return memo.computeIfAbsent(n, k -> fib(k - 1) + fib(k - 2));
    }

    public static void main(String[] args) {
        try {
            System.out.println(fib(30));
        } catch (ConcurrentModificationException e) {
            System.out.println("CME");
        }
    }
}
```

**Answer: `CME`.** DP mein ye pattern bahut "clean" lagta hai, par mapping function ke andar ka `fib(k - 1)` khud `computeIfAbsent` call karke map mein entry daal deta hai. Bahar wala call function se pehle `int mc = modCount` yaad rakhta hai, wapas aake `mc != modCount` dekhta hai aur CME phenkta hai. Single thread mein bhi. Map ko same map ke function ke andar badalna mana hai. `ConcurrentHashMap` mein bhi ye allowed nahi: is code pe maine JDK 25 pe `IllegalStateException: Recursive update` dekha. Fix: explicit `get`, phir calculate, phir `put`:

```java
import java.util.*;

public class FibMemo {
    static Map<Integer, Long> memo = new HashMap<>();

    static long fib(int n) {
        if (n < 2) return n;
        Long cached = memo.get(n);
        if (cached != null) return cached;
        long v = fib(n - 1) + fib(n - 2);
        memo.put(n, v);
        return v;
    }

    public static void main(String[] args) {
        System.out.println(fib(30));                         // 832040
    }
}
```

### Trap 6: `null` values aur Java 8 methods

```java
import java.util.*;

public class HTrap6 {
    public static void main(String[] args) {
        Map<String, Integer> stock = new HashMap<>();
        stock.put("pen", null);
        System.out.println(stock.getOrDefault("pen", 0));
        System.out.println(stock.getOrDefault("ink", 0));
        System.out.println(stock.putIfAbsent("pen", 5));
        System.out.println(stock.get("pen"));
        System.out.println(stock.merge("pen", 10, Integer::sum));
    }
}
```

**Answer: `null`, `0`, `null`, `5`, `15`.** `getOrDefault` default tabhi deta hai jab **node hi na ho**. `"pen"` ka node hai (value `null`), toh `null` mila. Ise `int` mein unbox karte toh NPE. `putIfAbsent` ke liye `null` value "absent" jaisi hai (`onlyIfAbsent` ke saath bhi `oldValue == null` pe value set hoti hai), toh 5 set hua aur purani value `null` lauti. Phir `merge` ne `5 + 10 = 15` kiya. Lesson: HashMap mein `null` values mat rakho, ye methods har jagah alag behave karte hain.

### Trap 7: `putIfAbsent` se multimap

```java
import java.util.*;

public class HTrap7 {
    public static void main(String[] args) {
        Map<String, List<String>> teams = new HashMap<>();
        try {
            teams.putIfAbsent("dev", new ArrayList<>()).add("asha");
        } catch (NullPointerException e) {
            System.out.println("NPE");
        }
        System.out.println(teams);

        teams.computeIfAbsent("qa", k -> new ArrayList<>()).add("ravi");
        teams.computeIfAbsent("qa", k -> new ArrayList<>()).add("kiran");
        System.out.println(teams.get("qa"));
    }
}
```

**Answer: `NPE`, `{dev=[]}`, `[ravi, kiran]`.** `putIfAbsent` `putVal` ki tarah **purani** value lautata hai. Pehli baar key absent thi, toh return `null`, aur `null.add(...)` NPE. List map mein daal di gayi thi, par `"asha"` kabhi nahi judi: `{dev=[]}`. `computeIfAbsent` **current** value lautata hai (nayi bani ho ya pehle se ho), isliye multimap ka sahi idiom wahi hai. Ek aur farak: `putIfAbsent(k, new ArrayList<>())` har call pe nayi list bana deta hai chahe zaroorat na ho, jabki `computeIfAbsent` ka function sirf absent hone pe chalta hai.

### Trap 8: equal key dobara `put`: kaunsa key object bachta hai?

```java
import java.util.*;

public class HTrap8 {
    public static void main(String[] args) {
        String k1 = new String("id");
        String k2 = new String("id");
        Map<String, Integer> map = new HashMap<>();
        map.put(k1, 1);
        map.put(k2, 2);
        String stored = map.keySet().iterator().next();
        System.out.println(map.size() + " " + map.get(k1));
        System.out.println(stored == k1);
        System.out.println(stored == k2);

        Set<String> set = new HashSet<>();
        System.out.println(set.add(k1) + " " + set.add(k2));
    }
}
```

**Answer: `1 2`, `true`, `false`, `true false`.** `k2.equals(k1)` true hai, toh doosra `put` same node pe gaya aur sirf `value` badli. `Node.key` final hai, isliye map mein **pehla key object** (`k1`) hi bacha. HashSet mein bhi `add(k2)` `false` deta hai aur `k1` hi rehta hai. Ye tab matter karta hai jab equal objects mein farak ho: jaise case-insensitive key wrapper (pehla casing bacha rehta hai), ya entities jinke `equals` mein sirf id hai par baaki fields alag hain.

::: card
@q HashMap internally kaise store karta hai?
@a Ek `Node<K,V>[] table` array, jiska har slot ek bucket hai. Har `Node` mein `final int hash`, `final K key`, `V value` aur `Node next` hai, toh bucket ek singly linked list hai. Ek bucket bahut bhar jaaye toh wo red-black tree (`TreeNode`) ban jaata hai. Table ki length (capacity) hamesha power of two hai, default 16, aur array pehle `put` pe banta hai (lazy).
:::

::: card
@q `hash()` mein `h ^ (h >>> 16)` kyun karte hain?
@a Index `(n - 1) & hash` se banta hai, jo sirf neeche ke bits dekhta hai: 16 buckets pe sirf 4 bits. Jin keys ke hashCodes sirf upar ke bits mein alag hain, wo sab ek bucket mein girte. `h >>> 16` upar ke 16 bits neeche laata hai aur XOR unhe mila deta hai, toh upar ke bits ka bhi index pe asar padta hai. Ek shift aur ek XOR jaan-boojh ke sasta rakha hai, kyunki bure cases ke liye tree bins hain.
:::

::: card
@q HashMap ki capacity hamesha power of two kyun hoti hai?
@a Teen wajah. (1) `(n - 1) & hash` power of two pe `hash mod n` ke barabar hai, aur division se bahut sasta. (2) Negative hash pe bhi index 0 se n-1 ke beech rehta hai, jabki `%` negative de sakta hai. (3) Resize mein mask mein sirf ek bit judti hai, toh har node ya same index pe rehta hai ya `index + oldCap` pe jaata hai. Isi liye `tableSizeFor` kisi bhi diye gaye number ko agle power of two tak round up karta hai.
:::

::: card
@q `put` internally step by step kya karta hai?
@a `putVal(hash(key), ...)`: table null ho toh `resize()`. Index `(n - 1) & hash`. Bucket khaali ho toh naya Node. Warna har node pe `hash ==` aur phir `==`/`equals` check. Key mili toh value replace karke purani return (modCount nahi badhta). Tree bin ho toh `putTreeVal`, list ho toh tail pe append. Bucket mein pehle se 8 the toh `treeifyBin`. Nayi key judi toh `++modCount`, aur `++size > threshold` pe resize.
:::

::: card
@q Load factor kya hai aur default 0.75 kyun?
@a Load factor batata hai ki table kitna bharne dena hai: `threshold = capacity × loadFactor`, aur size usse upar jaate hi table double hota hai. 0.75 time aur space ka tradeoff hai: zyada load factor matlab kam memory par lambi chains, kam matlab chhoti chains par khaali buckets aur mehngi iteration. 0.75 pe average bucket occupancy ~0.5 hai, toh random hashes mein kisi bucket ke 8 nodes tak pahunchne ki probability ~6 in 100 million hai. Default map 13th put pe 16 se 32 hota hai.
:::

::: card
@q Java 8 mein resize kaise hota hai?
@a Capacity double hoti hai (`oldCap << 1`), threshold bhi double. Har bucket ki chain ek pass mein do lists mein baant di jaati hai: `(hash & oldCap) == 0` wale "lo" list mein same index `j` pe, baaki "hi" list mein `j + oldCap` pe. `hashCode()` dobara call nahi hota (stored hash use hota hai), modulo nahi lagta, aur tail pe jodne se relative order bacha rehta hai. Tree bins `split` se bante hain, aur 6 ya kam nodes wala half wapas list ban jaata hai.
:::

::: card
@q Bucket list se tree kab banta hai?
@a Jab ek bucket mein pehle se 8 nodes (`TREEIFY_THRESHOLD`) hon aur 9th jude. Par agar table 64 (`MIN_TREEIFY_CAPACITY`) se chhota hai, toh treeify ki jagah resize hota hai, kyunki chhote table mein lambi chain ki wajah aksar kam buckets hote hain. Default map mein same-hash keys: 9th pe 32, 10th pe 64, 11th pe tree. Wapas list: resize split mein ≤ 6 (`UNTREEIFY_THRESHOLD`) ya remove pe tree bahut chhota ho jaaye. 8 aur 6 ka gap flapping rokta hai.
:::

::: card
@q Tree bin mein nodes kis order mein hote hain, aur worst case hamesha O(log n) kyun nahi?
@a Pehle hash se. Hash barabar ho aur key `class C implements Comparable<C>` ho toh `compareTo` se. Dono na chalein toh insert ke liye `tieBreakOrder` (class name, phir `System.identityHashCode`), jo sirf placement ke liye hai, lookup ke liye nahi. Isliye same hash aur non-Comparable keys pe `find` ko dono subtrees dekhne padte hain: O(n). O(log n) tabhi jab hashes alag hon ya keys Comparable hon.
:::

::: card
@q Java 8 mein HashMap mein trees kyun laaye gaye?
@a JEP 180 se. Bure `hashCode` ya jaan-boojh ke colliding keys se ek bucket mein hazaaron nodes ho sakte the, aur list mein har operation O(n). Ye hash-flooding DoS ka raasta tha: `"Aa"` aur `"BB"` ka hash same hai, toh 2^k colliding Strings banake HTTP params ya JSON keys mein bhejo aur server O(n²) CPU khaaye. `String` Comparable hai, toh tree bin mein ye O(log n) pe ruk jaata hai.
:::

::: card
@q HashMap null key ko kaise handle karta hai?
@a `hash(null)` 0 return karta hai, toh null key hamesha bucket 0 mein jaati hai. Comparison null-safe hai: `p.key == key` do nulls ko match kar deta hai, aur `key != null && key.equals(k)` null pe equals call nahi karta. Isliye ek null key aur kitni bhi null values allowed hain. `ConcurrentHashMap` aur `Hashtable` dono reject karte hain.
:::

::: card
@q HashMap ka iteration order kya hai, aur wo badal kyun sakta hai?
@a Iterator table ko index 0 se n-1 tak chalta hai aur har bucket ki chain ko order mein, toh order bucket index ka hai, insertion ka nahi. Index capacity pe depend karta hai, isliye resize ke baad ya alag initial capacity pe same keys ka order badal jaata hai. Javadoc koi order guarantee nahi deta, time ke saath constant rehne ki bhi nahi. Order chahiye toh LinkedHashMap, sorted chahiye toh TreeMap.
:::

::: card
@q HashMap thread-safe kyun nahi hai? Java 7 ka infinite loop kya tha?
@a Koi lock ya CAS nahi: do threads ek bucket mein likhein toh ek entry overwrite, `size++` lost, resize ke beech purane table mein likhi entry gayab. Java 7 mein head insertion aur resize mein chain reverse hoti thi, toh concurrent resize se cycle ban sakta tha aur `get` hamesha ghoomta (100% CPU). Java 8 tail pe append aur order-preserving split karta hai, toh wo cycle nahi banta, par lost entries aur corrupted state aaj bhi hote hain. Shared map ke liye ConcurrentHashMap.
:::

::: card
@q HashSet internally kaise kaam karta hai?
@a Andar `HashMap<E, Object> map` hai, aur har element ki value ek hi shared dummy object `PRESENT` hai. `add(e)` = `map.put(e, PRESENT) == null`, `remove(o)` = `map.remove(o) == PRESENT`, `contains` = `containsKey`. Toh hashing, resize, treeify, null handling, iteration order sab HashMap jaisa. Equal element dobara add karne pe `false` aata hai aur pehla object hi rehta hai.
:::

::: card
@q `new HashMap<>(n)` aur `HashMap.newHashMap(n)` mein kya farak hai?
@a `new HashMap<>(n)` ka n **capacity** hai (power of two tak round up), entries ki ginti nahi: `new HashMap<>(100)` = 128 buckets, threshold 96, toh 97th put pe resize. `HashMap.newHashMap(n)` (Java 19) n **expected mappings** leta hai aur `ceil(n / 0.75)` capacity banata hai: 100 ke liye 256 buckets, koi resize nahi. Java 19 se pehle `new HashMap<>((int) Math.ceil(n / 0.75))`.
:::

::: card
@q `modCount` kab badhta hai? Kya `put` hamesha badhata hai?
@a Sirf structural modification pe: nayi key insert, remove, clear. Existing key pe `put` sirf value badalta hai aur `modCount` nahi chhoota, toh iteration ke beech existing keys ki values badalna CME nahi deta. Nayi key daali toh agle `next()` pe CME. `forEach`/`replaceAll` end mein check karte hain, aur `compute`/`merge`/`computeIfAbsent` check karte hain ki function ne map toh nahi badla.
:::

::: card
@q Mutable key insert ke baad badal di. Resize hone pe kya wo theek ho jaayegi?
@a Nahi. `Node.hash` final hai aur insert ke waqt ka hash rakhta hai, aur resize bhi yahi stored hash use karta hai, `hashCode()` dobara call nahi karta. Mutated key se lookup naya hash banata hai (galat bucket ya hash mismatch); purani value wali equal key se lookup hash match karta hai par `equals` fail hota hai. Entry iteration mein dikhti hai par mil nahi sakti: memory leak. Keys immutable rakho.
:::

::: card
@q `computeIfAbsent` ko `get` + `put` ki jagah kyun use karein? Kya ye HashMap mein atomic hai?
@a HashMap ise override karta hai: ek hash, ek bucket walk, aur value nahi mili tabhi function call. `get` + `put` mein do baar hashing aur walk. Multimap ke liye idiomatic: `map.computeIfAbsent(k, x -> new ArrayList<>()).add(v)`. Function `null` de toh kuch store nahi hota, aur function ke andar map badla toh CME. HashMap mein ye atomic **nahi** hai; atomic sirf ConcurrentHashMap mein hai.
:::

::: card
@q `get()` ne `null` diya. Iska matlab key nahi hai?
@a Zaroori nahi. HashMap null values allow karta hai, toh `null` ka matlab ya "key absent" hai ya "key hai, value null". Farak ke liye `containsKey`. Isi wajah se `getOrDefault` null value pe default nahi, null deta hai. ConcurrentHashMap ne ye ambiguity hatane ke liye null values hi ban kar di hain, kyunki concurrent code mein `containsKey` + `get` atomic nahi.
:::

::: quiz
@q Default `new HashMap<>()` mein kaunsi `put` (nayi keys) pehla resize trigger karti hai?
@options
- 12th
- 13th
- 16th
- 17th
@answer 2
@explain Capacity 16 aur load factor 0.75, toh threshold 12. Resize `++size > threshold` pe hota hai, yaani jab size 13 bane: 13th nayi key judne ke baad table 32 ka hota hai aur threshold 24.
:::

::: quiz
@q `new HashMap<>(17)` ka table (pehle put ke baad) kitne buckets ka hoga?
@options
- 17
- 16
- 24
- 32
@answer 4
@explain `tableSizeFor` capacity ko agle power of two tak round up karta hai. 17 se bada ya barabar sabse chhota power of two 32 hai. 16 dete toh 16 hi rehta.
:::

::: quiz
@q JDK 25 ka HashMap bucket index kaise nikaalta hai (n = table length)?
@options
- `key.hashCode() % n`
- `Math.abs(key.hashCode()) % n`
- `(n - 1) & (h ^ (h >>> 16))`, jahan `h = key.hashCode()`
- `(h ^ (h >>> 16)) % (n - 1)`
@answer 3
@explain `hash()` pehle upar ke 16 bits ko XOR se neeche mix karta hai, phir `(n - 1) & hash`. Power-of-two n pe ye mod jaisa hai par sasta, aur negative hash pe bhi valid index deta hai. `%` negative de sakta hai, aur `Math.abs(Integer.MIN_VALUE)` khud negative hai.
:::

::: quiz
@q Default map (16 buckets) mein ek hi bucket mein 8 keys hain. Same bucket mein 9th key aati hai. Kya hoga?
@options
- Bucket turant red-black tree ban jaata hai
- Table resize hokar 32 ka ho jaata hai, bucket abhi list hi hai
- `IllegalStateException`
- Kuch nahi, list lambi hoti jaati hai, tree kabhi nahi banta
@answer 2
@explain `treeifyBin` call hota hai, par table `MIN_TREEIFY_CAPACITY` (64) se chhota hai, toh treeify ki jagah `resize()`. Same-hash keys hon toh 10th key pe 64 aur 11th pe tree banta hai.
:::

::: quiz
@q Capacity 16 se 32 resize hui. Purane bucket 5 ka node naye table mein kahan ja sakta hai?
@options
- Kahin bhi, hash dobara calculate hota hai
- Sirf 5
- 5 ya 21
- 5 ya 10
@answer 3
@explain Mask mein sirf `oldCap` (16) wali bit judti hai. `(hash & 16) == 0` toh "lo" list, index 5 hi rehta hai; warna "hi" list, index 5 + 16 = 21. `hashCode()` dobara call nahi hota.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QNull {
    public static void main(String[] args) {
        Map<String, Integer> m = new HashMap<>();
        m.put("a", null);
        System.out.println(m.getOrDefault("a", 1) + " " + m.getOrDefault("b", 2));
    }
}
```
@options
- 1 2
- null 2
- null null
- NullPointerException
@answer 2
@explain `getOrDefault` default tabhi deta hai jab key ka node hi na ho. `"a"` ka node hai jiski value `null` hai, toh `null` mila. `"b"` absent hai, toh 2. String concatenation mein `null` print hota hai, NPE nahi.
:::

::: quiz
@q Saari keys ka `hashCode()` same hai aur key class `Comparable` NAHI hai. Bucket tree ban chuka hai. Ek `get` ki worst-case complexity?
@options
- O(1)
- O(log n)
- O(n)
- O(n log n)
@answer 3
@explain Tree pehle hash se order hota hai, phir `compareTo` se. Yahan dono kaam nahi aate: hash sab ka same hai aur key Comparable nahi. `tieBreakOrder` sirf insert ki jagah tay karta hai, toh `find` ko dono subtrees chhaanne padte hain. O(log n) ke liye alag hashes ya Comparable keys chahiye.
:::

::: quiz
@q `HashSet.add(e)` andar kya karta hai?
@options
- Apne `Object[]` array mein linear search karke add
- `map.put(e, PRESENT) == null`, jahan `map` ek `HashMap` hai
- `map.putIfAbsent(e, e)`
- `TreeMap` mein insert
@answer 2
@explain HashSet ke andar `HashMap<E, Object>` hai aur value ek shared dummy `PRESENT` object. `put` purani value lautata hai: pehli baar `null` (toh `add` true), dobara `PRESENT` (toh false).
:::

::: quiz
@q Java 8+ mein do threads bina synchronization ke ek `HashMap` mein alag alag keys `put` kar rahe hain. Kya sach hai?
@options
- Java 8 ne HashMap ko thread-safe bana diya
- Sirf same key pe race hoti hai, alag keys safe hain
- Entries lose ho sakti hain aur `size()` galat ho sakta hai; Java 7 wala reversal cycle ab nahi banta, par map phir bhi thread-safe nahi
- Hamesha `ConcurrentModificationException` aata hai
@answer 3
@explain Java 8 ne tail insertion aur order-preserving resize se Java 7 ka cycle wala infinite loop hataya, par koi locking nahi joda. Alag keys bhi same bucket ya resize ke beech takra sakti hain, aur `size++` atomic nahi. CME sirf iterators detect karte hain, aur wo bhi best effort. Shared map ke liye ConcurrentHashMap.
:::
