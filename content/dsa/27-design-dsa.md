# Design-style DSA

Ab tak har question ek function tha. Is topic mein question ek **class** hai: constructor aur kuch methods (`get`, `put`, `getRandom`), jinhe judge hazaaron baar kisi bhi order mein call karta hai. Ise "design a data structure" round kehte hain, aur LRU Cache aaj bhi sabse zyada poochhe jaane wale sawaalon mein hai.

Achhi khabar: koi naya algorithm nahi hai. HashMap, doubly linked list, ArrayList, TreeMap, heap, binary search, sab tum seekh chuke ho. Skill hai unhe **jodna**, taaki ek structure ki kamzori doosra dhak de. DSA track ka ye aakhri topic poore track ka revision bhi hai.

Is topic ke 10 questions paanch ideas pe chalte hain:

1. **HashMap + doubly linked list**: order maintain karna (LRU, LFU, All O(1)).
2. **HashMap + ArrayList, swap-with-last**: O(1) mein random pick (GetRandom, dono versions).
3. **History rakhna**: purana version padhna (Snapshot Array: per-index history + binary search; Browser History: list + cursor).
4. **HashMap + TreeSet**: har group ka best, jab values badalti rahein (Food Ratings).
5. **Sirf HashMaps, bas sahi cheez store karo**: running totals, expiry times (Underground System, Authentication Manager).

## "Design a data structure" asal mein kya test karta hai

Har question mein kuch operations hote hain aur har ek ka complexity target ("`get` aur `put` dono O(1) average"). Interviewer chaar cheezein dekhta hai:

- **API**: har method kya leta hai, kya lautata hai, aur missing key pe kya karta hai (−1? empty string? exception?).
- **Per-operation complexity**: "overall fast" kaafi nahi. Har method ka apna target hai, aur ek bhi method O(n) nikla toh design fail.
- **Invariants**: woh rules jo har method ke pehle aur baad sach hone chahiye, jaise "key map mein hai ⇔ list mein uska node hai". Do structures hon toh lagbhag har bug isi rule ke tootne se aata hai.
- **Edge cases**: capacity 1, existing key ka update, khaali structure pe query, duplicates, aakhri element ka remove.

Analogy: ye **database index** jaisa hai. Data ek structure mein pada hai (table), aur HashMap index hai jo seedha us row tak le jaata hai. Doosra structure woh order ya shape deta hai jo HashMap ke paas nahi.

## Interview mein 5 step approach

Seedha code likhna shuru mat karo. Ye paanch steps bolte hue karo. 5–8 minute lagte hain, aur interviewer ko exactly yahi sunna hai:

1. **Operations aur unki frequency clear karo.** Kaunse methods hain, kaunsa sabse zyada call hoga, missing key pe kya return, capacity 0 ho sakti hai, values duplicate ho sakti hain?
2. **Har operation ka target likho.** Board pe chhoti si table: `get → O(1)`, `put → O(1)`, `evict → O(1)`. Ab saaf hai ki kya chahiye.
3. **Structures jodo.** Har operation ke liye poochho: "ye kaam is target mein kaun karta hai?" Ek structure sab nahi kar paata (aksar nahi kar paata), toh do lo aur unhe link karo: HashMap ki value doosre structure ka **node ya index** ho.
4. **Invariants bolo.** Ek do lines: "map ka har key list ke ek node pe point karta hai; list mein front = most recent." Har method ke end mein ye sach hona chahiye.
5. **Har operation chala ke dikhao.** Chhota example lo (capacity 2) aur har method ka asar dono structures pe trace karo, edge cases ke saath. Phir code: pehle chhote helpers (`addFront`, `unlink`), phir public methods unke upar.

::: interview
Interviewer aksar beech mein requirement badalta hai: "ab expiry bhi chahiye", "ab multi-threaded". Step 4 mein invariants saaf bole the toh naya requirement bas ek aur invariant hai. Invariants bolna formality nahi hai.
:::

## Building blocks: kaun kya sasta deta hai

Har design inhi tukdon se banta hai. Yaad rakho kaun kya **sasta** deta hai, aur kahan **mehenga** padta hai:

| Structure | Sasta | Mehenga |
|---|---|---|
| `HashMap` / `HashSet` | key se lookup, insert, delete: O(1) avg | koi order nahi, "i-th element" nahi, min/max nahi |
| Doubly linked list (sentinels ke saath) | dono ends pe add/remove O(1); node haath mein ho toh **kahin se bhi remove O(1)** | key se dhoondhna O(n) |
| `ArrayList` | index se access O(1); end pe add/remove O(1) amortised | beech se remove O(n), shifting ki wajah se |
| `TreeMap` / `TreeSet` | insert, delete, min, max, floor, ceiling: O(log n) | O(1) mein kuch nahi |
| `PriorityQueue` (heap) | min/max peek O(1); push/pop O(log n) | beech ka element hatana ya update karna O(n) |
| `ArrayDeque` (stack/queue) | dono ends O(1) | beech mein kuch nahi |

Teen baatein table se aage:

- **Doubly linked list** ([Linked List](#/topic/dsa-09)): node ka reference ho toh `node.prev.next = node.next; node.next.prev = node.prev;` aur kaam khatam. Sentinel `head`/`tail` se null checks gayab. Key se search nahi kar sakti, isliye saath mein HashMap key → node.
- **ArrayList** random index deta hai. Beech se remove O(n) hai, lekin order ki parwaah na ho toh **swap-with-last**: hole mein aakhri element likho, aakhri slot hatao. Kuch shift nahi hota, toh O(1).
- **TreeSet vs heap** ([BST](#/topic/dsa-13), [Heap](#/topic/dsa-14)): dono "best" dete hain, lekin heap andar baithe element ko update nahi kar sakta (lazy deletion chahiye). Values badalti rehti hain toh TreeSet saaf hai, kyunki uska `remove` bhi O(log n) hai. `TreeMap.floorEntry` "is version se pehle ka latest" bhi deta hai.

```java
class SwapRemove {
    // O(1) removal from a list whose order does not matter: fill the hole with the last element.
    static void removeAt(List<Integer> list, int i) {
        int lastIdx = list.size() - 1;
        list.set(i, list.get(lastIdx));   // overwrite the hole (harmless if i == lastIdx)
        list.remove(lastIdx);             // removing the last slot shifts nothing
    }
}
```

::: tip
Jab ek operation "key se dhoondho" maange aur doosra "order" ya "random index", toh lagbhag pakka answer hai: **HashMap + woh doosra structure**, jahan HashMap ki value us structure ka node ya index ho.
:::

## LRU Cache: HashMap + doubly linked list

LRU (Least Recently Used) cache: capacity fixed hai, aur bharne pe woh key nikaalo jise sabse lambe time se kisi ne chhua nahi (`get` ya `put`). Ye har jagah hai: browser cache, OS page cache, database buffer pool, Redis ki `allkeys-lru` policy.

Teen kaam O(1) mein chahiye: key se value dhoondhna, kisi key ko "abhi use hua" mark karna, aur sabse purani key dhoondh ke nikaalna.

- **HashMap akela**: lookup O(1), lekin "sabse purana kaun" ke liye poora scan, O(n).
- **Linked list akeli**: recency order mil gaya, lekin key dhoondhna O(n).
- **Dono saath**: list mein nodes recency order mein (front = most recent, back = least recent), aur HashMap key → node. `get` = map se node, unlink, front pe. Naya key = node front pe; capacity cross hui toh `tail.prev` hatao, list se bhi aur map se bhi.

```text
map:   1 -> n1    2 -> n2    3 -> n3

head <-> [3] <-> [1] <-> [2] <-> tail
         most recent      least recent: evict this one
```

Do details jo interview mein pakadte hain:

1. **Node mein key bhi rakho**, sirf value nahi. Evict karte waqt `tail.prev` node haath mein hai, aur map se use hataane ke liye uski key chahiye.
2. **Doubly kyun, singly kyun nahi?** Beech ka node hatane ke liye uska pichhla node chahiye. Singly mein woh dhoondhna O(n) hai.

Invariant: map ki keys aur list ke nodes **bilkul same set** hain, aur list recency order mein hai. Har method dono ko saath update karta hai. Poora code tutorial mein hai.

### `LinkedHashMap` wala shortcut

Java mein ye structure bana banaya milta hai. `LinkedHashMap` andar se HashMap + doubly linked list hi hai. Constructor ka teesra argument `accessOrder = true` ho toh har `get`/`put` us entry ko list ke end pe le jaata hai, aur `removeEldestEntry` har `put` ke baad poochhta hai "sabse purani entry hata doon?":

```java
class LRUCache {
    private final Map<Integer, Integer> map;

    public LRUCache(int capacity) {
        map = new LinkedHashMap<>(16, 0.75f, true) {          // true = access order, not insertion order
            @Override
            protected boolean removeEldestEntry(Map.Entry<Integer, Integer> eldest) {
                return size() > capacity;                       // checked after every put
            }
        };
    }

    public int get(int key) {
        return map.getOrDefault(key, -1);                       // a hit also moves the key to the recent end
    }

    public void put(int key, int value) {
        map.put(key, value);
    }
}
```

Interviewer accept karega? Poochh lena hi best hai:

- **Accept** jab LRU kisi bade sawaal ka chhota hissa hai (kisi service mein cache lagana), ya interviewer bol de "library use kar sakte ho". Production mein bhi yahi (ya Caffeine) use karoge.
- **Accept nahi** jab sawaal hi "LRU Cache implement karo" hai. Tab woh DLL ke pointers dekhna chahta hai. Strategy: 30 second mein LinkedHashMap wala bolo (library jaante ho, ye dikhta hai), phir poochho "khud implement karun?" aur HashMap + DLL banao.

## LFU Cache: frequency buckets

LFU (Least Frequently Used): bharne pe woh key nikaalo jo **sabse kam baar** use hui. Tie ho (do keys dono 2 baar use hui) toh unmein se LRU wali. Har `get` aur `put` us key ka use count +1 karta hai.

Seedha idea: TreeSet ordered by `(freq, lastUsedTime)`, har touch pe remove + add, O(log n). Achha pehla jawab, lekin target O(1) hai.

O(1) design teen cheezon se banta hai:

- `nodes`: key → node (value, freq).
- `buckets`: freq → us freq wale nodes ki doubly linked list, **recency order** mein. Har bucket apne aap mein ek chhota LRU hai.
- `minFreq`: abhi sabse chhoti freq kaunsi hai.

Operations:

- **Touch** (`get`, ya existing key pe `put`): node ko bucket `f` se nikaalo aur bucket `f + 1` ke front pe daalo. Bucket `f` khaali ho gaya aur `f == minFreq` tha, toh `minFreq = f + 1`.
- **Naya key**: cache bhara hai toh `buckets[minFreq]` ke back se evict karo. Phir naya node freq 1 wale bucket mein, aur `minFreq = 1`.

```text
minFreq = 1
freq 1:  head <-> [5] <-> [4] <-> tail     evict 4 (least recent among the least frequent)
freq 2:  head <-> [2] <-> tail
freq 4:  head <-> [7] <-> [1] <-> tail
```

**O(1) kyun hai? minFreq dhoondhne ke liye loop kyun nahi chahiye?** Kyunki minFreq sirf do tarah se badal sakti hai:

1. Touch se kisi key ki freq **exactly ek** se badhti hai. Agar minFreq wala bucket isi se khaali hua, toh woh key ab `minFreq + 1` pe baithi hai, toh nayi minimum exactly `minFreq + 1` hai. Search ki zaroorat hi nahi.
2. Naya key hamesha freq 1 pe aata hai, aur 1 se chhoti freq hoti hi nahi, toh `minFreq = 1`.

Eviction ke baad minFreq wala bucket khaali ho sakta hai, lekin eviction sirf naya key daalte waqt hota hai, aur uske turant baad `minFreq = 1` set hota hai. Koi stale value bachti hi nahi.

Shortcut: har bucket ek `LinkedHashSet<Integer>` bhi ho sakta hai (insertion order = recency, sabse purana = `iterator().next()`). Tutorial mein apna DLL hai, taaki mechanics clear rahein.

## Insert / Delete / GetRandom O(1)

Set chahiye jismein `insert`, `remove` aur uniform `getRandom` teeno O(1) hon. `HashSet` mein "i-th element" hota hi nahi, toh random pick O(n). `ArrayList` random index deta hai, lekin value dhoondhna aur beech se remove O(n).

Jodo: `ArrayList` values ke liye, `HashMap` value → index. Remove mein swap-with-last: aakhri value hole mein likho, **map mein uska index update karo**, aakhri slot hatao. Order bigadta hai, lekin set ke order ki kisi ko parwaah nahi.

**Duplicates allowed (multiset)**: ab ek value kai indices pe ho sakti hai, toh map value → **indices ka set**. Remove mein value ka koi bhi ek index uthao, wahan aakhri element likho, aur aakhri element ke index set mein `lastIdx` hata ke naya index daalo. Do cases pe dhyaan: hataaya ja raha index khud aakhri ho, ya hataayi value aur aakhri value same ho. `getRandom` apne aap count ke hisaab se weighted hai, kyunki 3 copies list mein 3 slots leti hain.

## Versioned data: history + binary search

Kuch designs mein "abhi ki value" ke saath **purani** value bhi chahiye: snapshot ke waqt kya tha, ya time t pe key ki value kya thi.

Har snapshot pe poori copy = O(n · s) memory aur har `snap` O(n), jabki zyada tar indices badalte hi nahi. Better: **sirf badlaav record karo**. Har index (ya key) ki apni history list: `(version, value)` pairs, jo version ke order mein append hote hain. Version sirf aage badhta hai, toh list apne aap sorted hai. "Version v pe value kya thi?" = history mein woh **aakhri pair jiska version ≤ v**. Sorted list pe ye [Binary Search](#/topic/dsa-07) ka "last element ≤ target" hai, O(log h). Ya har index pe `TreeMap<version, value>` rakho aur `floorEntry(v)` lo.

Yahi pattern Snapshot Array mein hai (version = snap id), aur Binary Search topic ke Time Based Key-Value Store mein (version = timestamp). Real duniya mein ye MVCC hai: Postgres aur InnoDB row ke purane versions rakhte hain, taaki purana transaction apna purana snapshot padh sake.

## Count buckets: All O(1)

All O(1) mein strings ke counts hain: `inc`, `dec`, `getMaxKey`, `getMinKey`, sab O(1); heap ya TreeMap sirf O(log n) denge. LFU wala bucket idea chalta hai, lekin count ghatta bhi hai aur max bhi chahiye, toh ek `minFreq` variable kaafi nahi.

Trick: buckets ko hi count ke order mein ek **sorted doubly linked list** bana do. Har bucket = ek count + us count wali keys. Ek key ka count sirf ±1 badalta hai, toh woh sirf **padosi** bucket mein jaata hai, ya apne bagal mein naya bucket banata hai. Sorted order banaye rakhne ke liye kabhi search nahi karna padta. Min = pehla bucket, max = aakhri bucket. Poora code practice set mein hai.

## Thread-safety: "ab ise concurrent banao"

LRU ke baad ye follow-up bahut common hai. Teen level ka jawab do:

1. **Har public method `synchronized`** ([synchronized](#/topic/mt-02)), aur `get` bhi! LRU mein `get` read nahi hai: woh node ko front pe move karta hai, yaani list badalta hai. Ek lock, sahi aur simple; kam contention pe kaafi hai.
2. **"ConcurrentHashMap le lete hain" kaafi kyun nahi.** CHM har map operation ko akele safe banata hai, lekin hamara invariant **do** structures ka hai. Thread A ne map mein put kiya, aur list update karne se pehle thread B ne evict kar diya: invariant toot gaya. Compound operation ko ek lock chahiye hi. Isi wajah se `ReadWriteLock` bhi LRU mein madad nahi karta: har `get` asal mein write hai.
3. **Scale ke liye sharding (lock striping).** Keys ko `hash(key) % N` se N alag LRU caches mein baanto, har ek ka apna lock. Contention lagbhag N guna kam, lekin eviction ab per-shard LRU hai, global nahi; aksar ye trade-off chalta hai. Caffeine jaisi libraries reads ko buffer mein record karke baad mein batch mein replay karti hain, taaki `get` pe lock ki ladai na ho.

```java
class SynchronizedLru<K, V> {
    private final Map<K, V> map;

    SynchronizedLru(int capacity) {
        map = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
                return size() > capacity;
            }
        };
    }

    // get reorders the access list, so it needs the same lock as put.
    public synchronized V get(K key) {
        return map.get(key);
    }

    public synchronized void put(K key, V value) {
        map.put(key, value);
    }
}
```

::: warn
`Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, true))` bhi chalta hai, lekin uske upar ka "pehle `containsKey`, phir `put`" jaisa koi bhi compound kaam phir se race hai. Lock hamesha poore operation pe chahiye, sirf map ke ek call pe nahi.
:::

## Har design ki complexity

| Design | Structures | Operations | Space |
|---|---|---|---|
| LRU Cache | HashMap + DLL | get, put: O(1) | O(capacity) |
| LFU Cache | key → node, freq → DLL, minFreq | get, put: O(1) | O(capacity) |
| Insert Delete GetRandom | HashMap value → index + ArrayList | sab O(1) avg | O(n) |
| ... duplicates allowed | HashMap value → index set + ArrayList | sab O(1) avg | O(n) |
| Browser History | ArrayList + cursor + last valid index | visit, back, forward: O(1) | O(visits) |
| Snapshot Array | har index ki (snapId, value) list | set O(1), snap O(1), get O(log s) | O(length + sets) |
| All O(1) | key → bucket + count buckets ki DLL | sab O(1) | O(keys) |
| Underground System | id → check-in, route → (total, count) | sab O(1) | O(active + routes) |
| Food Ratings | food → entry, cuisine → TreeSet | change, highest: O(log n) | O(n) |
| Authentication Manager | LinkedHashMap token → expiry | sab O(1) amortised | O(tokens) |

## Apna design test kaise karo

Design ke bugs sample test pe nahi dikhte; woh kisi ajeeb sequence pe aate hain (evict ke turant baad usi key ka put, capacity 1). Sabse taakatwar tareeka: ek **brute-force reference** likho jo slow hai lekin obviously sahi (sab kuch ek list mein, linear scan), phir dono ko **same random operations** do aur har step pe answers compare karo. Ranges chhoti rakho (keys 0–4, capacity 1–3), taaki evictions baar baar hon.

```java nocheck
// Put this in the same file as your LRUCache and run main.
class LruFuzz {
    // Brute force: a list in recency order, least recent first. O(n) per call, but obviously right.
    static class NaiveLru {
        private final int capacity;
        private final List<int[]> items = new ArrayList<>();   // {key, value}

        NaiveLru(int capacity) { this.capacity = capacity; }

        int get(int key) {
            for (int i = 0; i < items.size(); i++) {
                if (items.get(i)[0] == key) {
                    int[] e = items.remove(i);
                    items.add(e);                               // now the most recent
                    return e[1];
                }
            }
            return -1;
        }

        void put(int key, int value) {
            items.removeIf(e -> e[0] == key);
            if (items.size() == capacity) items.remove(0);      // least recent sits at the front
            items.add(new int[]{key, value});
        }
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        for (int round = 0; round < 2000; round++) {
            int cap = 1 + rnd.nextInt(3);                       // tiny capacity: evictions all the time
            LRUCache fast = new LRUCache(cap);
            NaiveLru slow = new NaiveLru(cap);
            for (int step = 0; step < 50; step++) {
                int key = rnd.nextInt(5);                       // few keys: lots of hits and updates
                if (rnd.nextBoolean()) {
                    int a = fast.get(key), b = slow.get(key);
                    if (a != b) throw new AssertionError("round " + round + ", step " + step + ": " + a + " vs " + b);
                } else {
                    int v = rnd.nextInt(100);
                    fast.put(key, v);
                    slow.put(key, v);
                }
            }
        }
        System.out.println("all good");
    }
}
```

Practice mein har design pe ye 10 minute ka test woh bugs pakad leta hai jo warna interviewer pakadta. `getRandom` ka exact answer compare nahi hota: check karo ki value set mein hai, aur lakh calls pe har value lagbhag barabar baar aayi.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Fixed capacity, "least recently used" nikaalo | HashMap + DLL (sentinels); ya `LinkedHashMap(accessOrder = true)` |
| "Least frequently used", tie pe LRU | key → node, freq → DLL bucket, `minFreq` |
| O(1) mein random element | ArrayList (index) + HashMap value → index; remove = swap-with-last |
| Random, duplicates ke saath, count ke hisaab se | Same, lekin value → index **set** |
| Kisi purane version / time pe value | Per-key `(version, value)` history + binary search, ya `TreeMap.floorEntry` |
| Back / forward / undo / redo | Array + cursor (ya do stacks); naya action forward history kaat deta hai |
| Counts ±1 badalte hain, min aur max dono O(1) | Count buckets ki sorted DLL + key → bucket |
| Har group ka best, values update hoti hain | Group → TreeSet (ya heap + lazy deletion) + key → current entry |
| Average / total per pair (route, user) | Raw events mat rakho; pair → (sum, count) |
| Expiry / TTL, time sirf aage badhta hai | Map key → expiry; expiry order = insertion order ho toh front se purge |
| Interviewer: "ab thread-safe banao" | Pehle `synchronized` (get bhi), phir sharding; CHM akela kaafi nahi |

## Pitfalls jo design questions mein fail karwaate hain

1. **Do mein se ek structure update karna bhool jaana.** Evict mein list se node hataya, map se key nahi (ya node mein key rakhi hi nahi, toh hata hi nahi sakte): ab `get` ek dead node lautata hai. Swap-remove mein moved element ka index map mein update nahi kiya. Har method ke end mein invariant zor se bolo.
2. **Stale `minFreq`.** Bucket khaali hone pe update bhool gaye, ya naye key pe `minFreq = 1` reset nahi kiya: agla eviction galat (ya khaali) bucket se.
3. **Iterate karte hue remove.** `for (String k : map.keySet()) if (expired) map.remove(k);` → `ConcurrentModificationException`. `iterator.remove()` ya `map.values().removeIf(...)` use karo.
4. **Sentinel aur capacity ke edge cases.** Capacity 0 pe `size == capacity` turant true, aur `tail.prev` asli node nahi, `head` sentinel hai: use "evict" kiya toh list toot jaati hai. Existing key ke `put` pe eviction mat karo (pehle "key hai?", phir size check). Naya node pehle map mein daal ke size check kiya toh woh khud evict ho sakta hai.
5. **`list.remove(val)` with `int`.** `List<Integer>` pe ye **index** se hataata hai, value se nahi. Value se: `remove(Integer.valueOf(val))`.
6. **`Integer` ko `==` se compare karna.** −128 se 127 tak (Integer cache) sahi chalta hai, phir chupchaap galat. `.equals()` ya pehle `int` mein unbox karo.

::: interview
Clean opening jo har design question pe chalta hai: "HashMap lookup deta hai, order nahi; DLL order deta hai, lookup nahi. Toh map ki value DLL ka node hogi. Invariant: dono mein exactly same keys." Phir capacity 2 ka trace, phir code. Aakhri mein khud bolo: "Thread-safe chahiye toh har method pe ek lock, get pe bhi, kyunki woh order badalta hai."
:::

::: tutorial lru-cache
#### Problem (apne words mein)
Ek fixed capacity wala key-value cache banao. `get(key)` value lautaye, ya key na ho toh −1. `put(key, value)` value daale ya update kare; capacity cross ho toh woh key nikaalo jo sabse lambe time se use nahi hui. `get` aur `put` dono "use" gine jaate hain, aur dono O(1) average chahiye.

Example: capacity 2. `put(1,10)`, `put(2,20)`, `get(1)` → 10, `put(3,30)` (2 nikla, kyunki 1 abhi use hua tha), `get(2)` → −1.

#### Brute force
Har key ke saath ek "last used" timestamp rakho (HashMap mein). `get` O(1), lekin eviction ke liye saare keys scan karke sabse chhota timestamp dhoondho: O(capacity). Ya ek list recency order mein rakho: har `get` pe key dhoondh ke end pe le jaana O(n). Dono mein ek operation O(n) hai, aur 2·10^5 calls × 3000 capacity pe ye slow hai, aur interviewer O(1) maang raha hai.

#### Optimal intuition
Pattern: **HashMap + doubly linked list**. List recency order rakhti hai (head ke paas most recent, tail ke paas least recent), aur HashMap key → node deta hai, taaki node tak O(1) mein pahunch sako. Node haath mein ho toh DLL use O(1) mein unlink kar deti hai.

- `get`: map se node; na mile toh −1. Mile toh unlink + front pe add.
- `put` existing key: value update, front pe le jao. Koi eviction nahi.
- `put` naya key: bhara hai toh `tail.prev` evict (list se unlink, aur **node ki key** se map se remove). Phir naya node front pe aur map mein.

Sentinel `head`/`tail` kabhi remove nahi hote, toh asli nodes ke `prev`/`next` kabhi null nahi: insert aur unlink mein ek bhi if nahi.

#### Dry run
Capacity 2. List head se tail ki taraf (left = most recent):

| Operation | Kya hua | List (recent → old) | Map keys | Return |
|---|---|---|---|---|
| put(1,10) | naya, jagah hai | [1] | {1} | – |
| put(2,20) | naya, jagah hai | [2, 1] | {1, 2} | – |
| get(1) | hit, front pe | [1, 2] | {1, 2} | 10 |
| put(3,30) | naya, full: evict tail.prev = 2 | [3, 1] | {1, 3} | – |
| get(2) | miss | [3, 1] | {1, 3} | −1 |
| put(1,15) | existing: update + front, no evict | [1, 3] | {1, 3} | – |
| put(4,40) | naya, full: evict 3 | [4, 1] | {1, 4} | – |
| get(3) | miss | [4, 1] | {1, 4} | −1 |
| get(1) | hit, front pe | [1, 4] | {1, 4} | 15 |

`put(1,15)` pe dekho: existing key thi, toh size check tak pahunche hi nahi. Pehle size check karte toh 3 bina wajah evict ho jaata.

#### Java code
```java
class LRUCache {
    private static class Node {
        int key, value;
        Node prev, next;
        Node(int key, int value) { this.key = key; this.value = value; }
    }

    private final int capacity;
    private final Map<Integer, Node> map = new HashMap<>();
    // Sentinels: head.next is the most recently used, tail.prev the least recently used.
    private final Node head = new Node(0, 0), tail = new Node(0, 0);

    public LRUCache(int capacity) {
        this.capacity = capacity;
        head.next = tail;
        tail.prev = head;
    }

    public int get(int key) {
        Node node = map.get(key);
        if (node == null) return -1;
        unlink(node);
        addFront(node);                      // a read is a use
        return node.value;
    }

    public void put(int key, int value) {
        if (capacity == 0) return;           // nothing fits; also keeps us from evicting the head sentinel
        Node node = map.get(key);
        if (node != null) {                  // existing key: update and mark as recent, no eviction
            node.value = value;
            unlink(node);
            addFront(node);
            return;
        }
        if (map.size() == capacity) {        // full: drop the least recently used
            Node lru = tail.prev;
            unlink(lru);
            map.remove(lru.key);             // this is why the node stores its key
        }
        node = new Node(key, value);
        map.put(key, node);
        addFront(node);
    }

    private void addFront(Node node) {
        node.prev = head;
        node.next = head.next;
        head.next.prev = node;
        head.next = node;
    }

    private void unlink(Node node) {
        node.prev.next = node.next;
        node.next.prev = node.prev;
    }
}
```

#### Complexity
Time: O(1) average per `get`/`put` — ek HashMap call aur kuch pointer updates. Space: O(capacity) — har key ka ek node aur ek map entry.

#### Common mistakes
- Node mein sirf value rakhna: eviction pe map se key hataane ka koi O(1) tareeka nahi bachta.
- `get` mein node ko front pe le jaana bhool jaana: `get` bhi "use" hai, warna galat key evict hogi.
- Existing key ke `put` pe pehle size check: cache full ho toh bina wajah ek key evict ho jaati hai.
- `addFront` mein pointers ka order galat: `head.next = node` pehle likh diya toh `head.next.prev = node` ab node ko hi point karega, aur purana first node list se kat jaayega.
:::

::: tutorial lfu-cache
#### Problem (apne words mein)
Fixed capacity wala cache, lekin eviction rule alag: woh key nikaalo jo **sabse kam baar** use hui. Barabar use wali keys mein se woh jo sabse pehle use hui thi (LRU). Har `get` (hit) aur har `put` us key ka count +1 karta hai; naya key count 1 se shuru. `get` miss pe −1. Dono operations O(1) average.

Example: capacity 2. `put(1,10)`, `put(2,20)`, `get(1)` → 10 (ab 1 ka count 2), `put(3,30)` → 2 nikla (count 1), `get(2)` → −1.

#### Brute force
HashMap key → (value, freq, lastUsed). `get` O(1). Eviction pe saari keys scan karke sabse chhota `(freq, lastUsed)` dhoondho: O(capacity) per put. Better: `TreeSet` ordered by `(freq, lastUsed)`; har touch pe remove + update + add, eviction `pollFirst()`: O(log n). Achha pehla jawab, lekin target O(1) hai.

#### Optimal intuition
Pattern: **HashMap + frequency buckets (har bucket ek DLL)**.

- `nodes`: key → node. Node mein key, value, freq.
- `buckets`: freq → us freq ke nodes ki DLL, front = most recent. Har bucket ek mini-LRU hai, toh tie-break free mein milta hai.
- `minFreq`: sabse chhoti freq jiska bucket khaali nahi.

Touch (hit): node ko bucket `f` se nikaalo, `f + 1` ke front pe daalo. Bucket `f` khaali hua aur `minFreq == f` tha, toh `minFreq = f + 1`. Ye exact hai, kyunki jis node ki wajah se bucket khaali hua woh ab `f + 1` pe hai.

Naya key: full ho toh `buckets[minFreq]` ki **tail** wala node (us freq mein least recent) evict. Naya node bucket 1 mein, `minFreq = 1`.

minFreq kabhi search nahi karni padti: touch se woh max ek badhti hai, aur insert pe 1 ho jaati hai. Bas.

#### Dry run
Capacity 2. Bucket lists mein left = most recent.

| Operation | Kya hua | Buckets | minFreq | Return |
|---|---|---|---|---|
| put(1,10) | naya | f1: [1] | 1 | – |
| put(2,20) | naya | f1: [2, 1] | 1 | – |
| get(1) | 1: f1 → f2; f1 khaali nahi | f1: [2], f2: [1] | 1 | 10 |
| put(3,30) | full: evict f1 ki tail = 2; 3 → f1 | f1: [3], f2: [1] | 1 | – |
| get(2) | miss | same | 1 | −1 |
| get(3) | 3: f1 → f2; f1 khaali aur minFreq tha | f2: [3, 1] | **2** | 30 |
| put(4,40) | full: evict f2 ki tail = 1 (tie, 1 purana); 4 → f1 | f1: [4], f2: [3] | 1 | – |
| get(1) | miss | same | 1 | −1 |
| get(3) | 3: f2 → f3; f2 khaali, lekin minFreq 1 hai | f1: [4], f3: [3] | 1 | 30 |

`put(4,40)` pe 1 aur 3 dono ki freq 2 thi; bucket ki tail pe 1 tha kyunki 3 baad mein touch hua. Yahi LRU tie-break hai.

#### Java code
```java
class LFUCache {
    private static class Node {
        int key, value, freq = 1;
        Node prev, next;
        Node(int key, int value) { this.key = key; this.value = value; }
    }

    // Doubly linked list with sentinels; head side = most recently used within this frequency.
    private static class DList {
        final Node head = new Node(0, 0), tail = new Node(0, 0);
        int size;

        DList() {
            head.next = tail;
            tail.prev = head;
        }

        void addFront(Node n) {
            n.prev = head;
            n.next = head.next;
            head.next.prev = n;
            head.next = n;
            size++;
        }

        void remove(Node n) {
            n.prev.next = n.next;
            n.next.prev = n.prev;
            size--;
        }
    }

    private final int capacity;
    private int minFreq = 0;
    private final Map<Integer, Node> nodes = new HashMap<>();     // key -> node
    private final Map<Integer, DList> buckets = new HashMap<>();  // freq -> nodes with that freq

    public LFUCache(int capacity) {
        this.capacity = capacity;
    }

    public int get(int key) {
        Node node = nodes.get(key);
        if (node == null) return -1;
        touch(node);
        return node.value;
    }

    public void put(int key, int value) {
        if (capacity == 0) return;
        Node node = nodes.get(key);
        if (node != null) {                          // existing key: update value, count the use
            node.value = value;
            touch(node);
            return;
        }
        if (nodes.size() == capacity) {              // evict: least frequent, LRU among ties
            DList list = buckets.get(minFreq);
            Node victim = list.tail.prev;
            list.remove(victim);
            if (list.size == 0) buckets.remove(minFreq);
            nodes.remove(victim.key);
        }
        node = new Node(key, value);
        nodes.put(key, node);
        buckets.computeIfAbsent(1, f -> new DList()).addFront(node);
        minFreq = 1;                                 // a brand-new key always has the lowest frequency
    }

    // Move a node from bucket f to bucket f + 1.
    private void touch(Node node) {
        int f = node.freq;
        DList list = buckets.get(f);
        list.remove(node);
        if (list.size == 0) {
            buckets.remove(f);
            if (minFreq == f) minFreq = f + 1;       // the node that emptied it now sits at f + 1
        }
        node.freq = f + 1;
        buckets.computeIfAbsent(f + 1, k -> new DList()).addFront(node);
    }
}
```

#### Complexity
Time: O(1) average per `get`/`put` — kuch HashMap calls aur pointer updates; minFreq ke liye koi loop nahi. Space: O(capacity) — har key ka ek node; khaali buckets turant hata diye jaate hain, toh buckets bhi capacity se zyada nahi.

#### Common mistakes
- Existing key ke `put` pe freq na badhana: `put` bhi use hai.
- Naye key ke baad `minFreq = 1` reset bhool jaana: agla eviction kisi purane (ya khaali) bucket se hoga.
- Touch mein minFreq **har baar** badha dena, ye check kiye bina ki bucket khaali hua aur woh minFreq hi tha.
- Eviction bucket ke **front** se karna: woh us freq ka most recent hai. Least recent `tail.prev` hai.
:::

::: tutorial insert-delete-getrandom-o1
#### Problem (apne words mein)
Ek set banao jismein teen kaam O(1) average mein hon: `insert(val)` (pehle se ho toh false), `remove(val)` (na ho toh false), aur `getRandom()` jo maujooda elements mein se koi bhi ek, sabko barabar chance dekar, lautaye. `getRandom` tabhi call hoga jab set khaali na ho.

Example: `insert(5)` → true, `insert(8)` → true, `insert(5)` → false, `remove(5)` → true, `getRandom()` → 8.

#### Brute force
Sirf `ArrayList`: `getRandom` O(1), lekin insert se pehle `contains` O(n) aur `remove(Object)` O(n) (dhoondhna + shift). Sirf `HashSet`: insert/remove O(1), lekin `getRandom` ke liye iterator ko random position tak chalana O(n). Har akela structure ek operation mein O(n) pe atakta hai.

#### Optimal intuition
Pattern: **HashMap + ArrayList, swap-with-last delete**.

- `vals` (ArrayList): saari values, taaki `vals.get(rand.nextInt(size))` O(1) ho.
- `indexOf` (HashMap): value → `vals` mein uska index, taaki `contains` aur "kahan hai" O(1) ho.

Remove ka trick: beech se nikaalne mein shifting O(n) hai. Lekin set ka order kisi ko nahi chahiye, toh hataayi value ke slot mein **aakhri value** likh do, map mein aakhri value ka index update karo, aur list ka aakhri slot hatao (O(1), kuch shift nahi hota).

Order zaroori hai: pehle `indexOf.put(last, idx)`, phir `indexOf.remove(val)`. Jab `val` khud hi aakhri hai, toh `last == val`, aur ulta order `val` ko map mein wapas daal deta.

#### Dry run
| Operation | vals | indexOf | Return |
|---|---|---|---|
| insert(5) | [5] | {5:0} | true |
| insert(8) | [5, 8] | {5:0, 8:1} | true |
| insert(3) | [5, 8, 3] | {5:0, 8:1, 3:2} | true |
| insert(8) | same | same | false |
| remove(5) | idx 0, last 3: vals[0] = 3, aakhri hatao → [3, 8] | 3 → 0, 5 hatao → {3:0, 8:1} | true |
| remove(8) | idx 1, last 8 (khud): vals[1] = 8, aakhri hatao → [3] | 8 → 1, phir 8 hatao → {3:0} | true |
| remove(7) | same | same | false |
| getRandom() | [3] | | 3 |

#### Java code
```java
class RandomizedSet {
    private final Map<Integer, Integer> indexOf = new HashMap<>();   // value -> its index in vals
    private final List<Integer> vals = new ArrayList<>();
    private final Random rand = new Random();

    public RandomizedSet() {
    }

    public boolean insert(int val) {
        if (indexOf.containsKey(val)) return false;
        indexOf.put(val, vals.size());
        vals.add(val);
        return true;
    }

    public boolean remove(int val) {
        Integer idx = indexOf.get(val);
        if (idx == null) return false;
        int lastIdx = vals.size() - 1;
        int last = vals.get(lastIdx);
        vals.set(idx, last);            // move the last value into the hole
        indexOf.put(last, idx);
        vals.remove(lastIdx);           // index-based remove of the last slot: O(1)
        indexOf.remove(val);            // after the put, so it also works when val == last
        return true;
    }

    public int getRandom() {
        return vals.get(rand.nextInt(vals.size()));
    }
}
```

#### Complexity
Time: O(1) average per operation — HashMap calls aur list ke end pe kaam. Space: O(n) — list aur map, dono mein har value ek baar.

#### Common mistakes
- `indexOf.remove(val)` ko `indexOf.put(last, idx)` se pehle likhna: `val` aakhri element ho toh woh map mein wapas aa jaata hai, aur agla `insert(val)` false lautata hai.
- Moved element ka index map mein update na karna: agla `remove(last)` galat slot hataata hai.
- `vals.remove(val)` likhna: `int` argument pe ye **index** `val` ko hataata hai (ya `IndexOutOfBoundsException`), aur value se hatao toh bhi O(n).
- Har `getRandom` call pe `new Random()` banana: kaam chal jaata hai, lekin bekaar object aur interviewer ki nazar mein sloppy. Ek field kaafi hai.
:::

::: practice design-browser-history
@hint
Do stacks se ho jaata hai, lekin ek list aur ek cursor se aur bhi simple hai. Naya page visit karne pe "forward" wali history ka kya hota hai, aur use sach mein delete karna zaroori hai?
@approach
Array + cursor. `pages` list, `cur` = current page ka index, `last` = valid history ka aakhri index.

1. `visit(url)`: `cur++`, us slot pe url likho (list chhoti ho toh add, warna purane dead entry ko overwrite). `last = cur`: forward history ab invalid hai, delete karne ki zaroorat nahi.
2. `back(steps)`: `cur = max(0, cur - steps)`.
3. `forward(steps)`: `cur = min(last, cur + steps)`.

Do stacks wala version: back stack aur forward stack, har step ek push/pop, toh `back(steps)` O(steps). Array version mein jump seedha O(1).

Time: O(1) har operation (add amortised O(1)). Space: O(visits).

```java
class BrowserHistory {
    private final List<String> pages = new ArrayList<>();
    private int cur = 0;      // index of the page we are on
    private int last = 0;     // pages[0..last] is valid; anything after is dead forward history

    public BrowserHistory(String homepage) {
        pages.add(homepage);
    }

    public void visit(String url) {
        cur++;
        if (cur < pages.size()) pages.set(cur, url);   // overwrite a dead entry
        else pages.add(url);
        last = cur;                                    // forward history is gone
    }

    public String back(int steps) {
        cur = Math.max(0, cur - steps);
        return pages.get(cur);
    }

    public String forward(int steps) {
        cur = Math.min(last, cur + steps);
        return pages.get(cur);
    }
}
```
:::

::: practice snapshot-array
@hint
Har `snap` pe poori array copy karoge toh memory aur time dono jaayenge. Sirf woh record karo jo badla. `get(index, snapId)` mein tumhe us index ka kaunsa badlaav chahiye?
@approach
Per-index history + binary search.

1. Har index ki list of `{snapId, value}`, shuru mein `{0, 0}`. snapId sirf badhta hai, toh list sorted rehti hai.
2. `set`: aakhri entry ka snapId current snapId hi hai toh value overwrite karo (same snap mein do sets), warna naya pair append.
3. `snap`: bas counter return karo aur badhao. Koi copy nahi.
4. `get(index, snapId)`: history mein **aakhri entry jiska snapId ≤ given** (binary search, upper-mid). `{0, 0}` hamesha hai, toh answer milta hi hai.

Alternative: har index pe `TreeMap<snapId, value>` aur `floorEntry(snapId).getValue()`. Same complexity, code chhota.

Time: `set`, `snap` O(1); `get` O(log s). Space: O(length + set calls).

```java
class SnapshotArray {
    private final List<int[]>[] history;   // per index: {snapId, value}, snapIds increasing
    private int snapId = 0;

    @SuppressWarnings("unchecked")
    public SnapshotArray(int length) {
        history = new List[length];
        for (int i = 0; i < length; i++) {
            history[i] = new ArrayList<>();
            history[i].add(new int[]{0, 0});              // every index starts as 0
        }
    }

    public void set(int index, int val) {
        List<int[]> h = history[index];
        int[] latest = h.get(h.size() - 1);
        if (latest[0] == snapId) latest[1] = val;         // same snap: overwrite
        else h.add(new int[]{snapId, val});
    }

    public int snap() {
        return snapId++;
    }

    public int get(int index, int snap_id) {
        List<int[]> h = history[index];
        int lo = 0, hi = h.size() - 1;                    // last entry with entry[0] <= snap_id
        while (lo < hi) {
            int mid = lo + (hi - lo + 1) / 2;             // upper mid, since lo = mid moves right
            if (h.get(mid)[0] <= snap_id) lo = mid;
            else hi = mid - 1;
        }
        return h.get(lo)[1];
    }
}
```
:::

::: practice all-oone-data-structure
@hint
LFU ke frequency buckets yaad karo. Count sirf ±1 badalta hai, toh key ko sirf padosi bucket mein jaana hai. Agar buckets khud count ke order mein ek linked list hon, toh min aur max kahan milenge?
@approach
Count buckets ki sorted doubly linked list.

1. Har bucket: ek `count` + us count wali keys ka set. Buckets `head` se `tail` tak count ke badhte order mein (sentinels ke saath). Map: key → uska bucket.
2. `inc(key)`: current bucket (naya key ho toh `head`, count 0) ke **just next** wala bucket `count + 1` ka hai toh wahi, warna beech mein naya bucket bana do. Key wahan daalo, purane bucket se hatao; purana khaali ho toh list se unlink.
3. `dec(key)`: count 1 tha toh key poori hata do. Warna current ke **just prev** wala `count − 1` hai toh wahi, warna naya bucket beech mein. Phir purane se hatao.
4. `getMaxKey` = `tail.prev` ki koi key, `getMinKey` = `head.next` ki koi key; list khaali toh `""`.

Sorted order kabhi search se nahi banana padta, kyunki naya bucket hamesha apne padosi ke bagal mein banta hai. Keys ke liye `LinkedHashSet`: uska `iterator().next()` O(1) hai, jabki `HashSet` khaali table slots scan kar sakta hai.

Time: har operation O(1) (key hashing ke alaawa). Space: O(keys).

```java
class AllOne {
    private static class Bucket {
        final int count;
        final Set<String> keys = new LinkedHashSet<>();
        Bucket prev, next;
        Bucket(int count) { this.count = count; }
    }

    private final Bucket head = new Bucket(0), tail = new Bucket(0);   // sentinels; counts grow head -> tail
    private final Map<String, Bucket> where = new HashMap<>();        // key -> its bucket

    public AllOne() {
        head.next = tail;
        tail.prev = head;
    }

    public void inc(String key) {
        Bucket cur = where.get(key);                       // null means count 0
        Bucket from = cur == null ? head : cur;
        Bucket target = from.next;
        if (target == tail || target.count != from.count + 1) {
            target = insertAfter(from, new Bucket(from.count + 1));
        }
        target.keys.add(key);
        where.put(key, target);
        if (cur != null) removeKey(cur, key);
    }

    public void dec(String key) {
        Bucket cur = where.get(key);                       // guaranteed to exist
        if (cur.count == 1) {
            where.remove(key);                             // count drops to 0: key leaves
        } else {
            Bucket target = cur.prev;
            if (target == head || target.count != cur.count - 1) {
                target = insertAfter(cur.prev, new Bucket(cur.count - 1));
            }
            target.keys.add(key);
            where.put(key, target);
        }
        removeKey(cur, key);
    }

    public String getMaxKey() {
        return tail.prev == head ? "" : tail.prev.keys.iterator().next();
    }

    public String getMinKey() {
        return head.next == tail ? "" : head.next.keys.iterator().next();
    }

    private Bucket insertAfter(Bucket b, Bucket nb) {
        nb.prev = b;
        nb.next = b.next;
        b.next.prev = nb;
        b.next = nb;
        return nb;
    }

    private void removeKey(Bucket b, String key) {
        b.keys.remove(key);
        if (b.keys.isEmpty()) {                            // empty bucket leaves the list
            b.prev.next = b.next;
            b.next.prev = b.prev;
        }
    }
}
```
:::

::: practice design-underground-system
@hint
Average nikaalne ke liye har trip ka record rakhna zaroori nahi. Ek route ke liye kaunse do numbers kaafi hain? Aur jo customer abhi train mein hai, uske baare mein kya yaad rakhna hai?
@approach
Do HashMaps, aur sahi cheez store karo.

1. `active`: customer id → (check-in station, time). Ek customer ek waqt pe ek hi jagah ho sakta hai.
2. `checkOut`: `active` se entry nikaalo, route key `"start->end"` banao, aur `stats[route]` mein total time aur trips ki ginti badhao.
3. `getAverageTime`: `total / count`, double mein.

Route key mein separator zaroori hai: `"AB" + "C"` aur `"A" + "BC"` dono bina separator `"ABC"` ban jaate. Total ko `long` rakho, kai trips ka sum bada ho sakta hai.

Time: har operation O(1) (string length ke alaawa). Space: O(active customers + routes).

```java
class UndergroundSystem {
    private record CheckIn(String station, int time) {}

    private final Map<Integer, CheckIn> active = new HashMap<>();   // customer id -> where and when they entered
    private final Map<String, long[]> stats = new HashMap<>();      // "start->end" -> {total time, trips}

    public UndergroundSystem() {
    }

    public void checkIn(int id, String stationName, int t) {
        active.put(id, new CheckIn(stationName, t));
    }

    public void checkOut(int id, String stationName, int t) {
        CheckIn in = active.remove(id);
        long[] s = stats.computeIfAbsent(in.station() + "->" + stationName, r -> new long[2]);
        s[0] += t - in.time();
        s[1]++;
    }

    public double getAverageTime(String startStation, String endStation) {
        long[] s = stats.get(startStation + "->" + endStation);
        return (double) s[0] / s[1];
    }
}
```
:::

::: practice design-a-food-rating-system
@hint
Har cuisine ka "best" chahiye, aur ratings badalti rehti hain. Kaunsa sorted structure kisi bhi element ko O(log n) mein hata ke dobara daal sakta hai? Aur food se uski cuisine aur current entry tak kaise pahunchoge?
@approach
HashMap + TreeSet per cuisine.

1. Entry = `(name, rating)`. Order: rating descending, phir name ascending (tie pe lexicographically chhota).
2. `byCuisine`: cuisine → `TreeSet<Food>`. `current`: food → uski abhi wali entry. `cuisineOf`: food → cuisine.
3. `changeRating`: purani entry TreeSet se **remove**, nayi entry add, `current` update.
4. `highestRated`: `TreeSet.first()`.

Entry immutable record hai, aur rating badalne pe naya record banta hai. TreeSet ke andar baithe object ka rating badal diya toh tree ko pata hi nahi chalega aur order chupchaap toot jaayega. Alternative: har cuisine ka max-heap + lazy deletion (naya entry push, top pe stale entry mile toh phenko).

Time: `changeRating` O(log n), `highestRated` O(log n), constructor O(n log n). Space: O(n).

```java
class FoodRatings {
    private record Food(String name, int rating) {}

    private static final Comparator<Food> BEST_FIRST =
            Comparator.comparingInt(Food::rating).reversed().thenComparing(Food::name);

    private final Map<String, Food> current = new HashMap<>();             // food -> its live entry
    private final Map<String, String> cuisineOf = new HashMap<>();
    private final Map<String, TreeSet<Food>> byCuisine = new HashMap<>();

    public FoodRatings(String[] foods, String[] cuisines, int[] ratings) {
        for (int i = 0; i < foods.length; i++) {
            Food f = new Food(foods[i], ratings[i]);
            current.put(foods[i], f);
            cuisineOf.put(foods[i], cuisines[i]);
            byCuisine.computeIfAbsent(cuisines[i], c -> new TreeSet<>(BEST_FIRST)).add(f);
        }
    }

    public void changeRating(String food, int newRating) {
        TreeSet<Food> set = byCuisine.get(cuisineOf.get(food));
        set.remove(current.get(food));              // remove the old entry, never mutate it in place
        Food updated = new Food(food, newRating);
        set.add(updated);
        current.put(food, updated);
    }

    public String highestRated(String cuisine) {
        return byCuisine.get(cuisine).first().name();
    }
}
```
:::

::: practice insert-delete-getrandom-o1-duplicates-allowed
@hint
Ye RandomizedSet hi hai, bas ab ek value list mein kai jagah ho sakti hai. Map mein value ke saath ek index ki jagah kya rakhoge? Aur swap-with-last mein moved element ka kaunsa index badlega?
@approach
HashMap value → indices ka set, plus ArrayList.

1. `insert(val)`: list ke end mein daalo, `idx[val]` mein naya index add. Return true agar ye pehli copy hai.
2. `remove(val)`: `idx[val]` khaali/missing ho toh false. Warna koi bhi ek index `i` uthao aur set se hatao.
3. `i` aakhri index nahi hai toh: aakhri value `last` ko `i` pe likho, aur `idx[last]` mein `lastIdx` hata ke `i` daalo. (Agar `last == val` hai toh ye usi set pe kaam karta hai, aur sahi rehta hai.)
4. Aakhri slot hatao; `idx[val]` khaali ho gaya toh map se bhi hatao.
5. `getRandom`: random index. 3 copies 3 slots leti hain, toh probability apne aap count ke proportional.

Index sets ke liye `LinkedHashSet`: "koi bhi ek index" (`iterator().next()`) O(1) mein milta hai.

Time: har operation O(1) average. Space: O(n).

```java
class RandomizedCollection {
    private final List<Integer> vals = new ArrayList<>();
    private final Map<Integer, Set<Integer>> idx = new HashMap<>();   // value -> indices holding it
    private final Random rand = new Random();

    public RandomizedCollection() {
    }

    public boolean insert(int val) {
        Set<Integer> s = idx.computeIfAbsent(val, v -> new LinkedHashSet<>());
        s.add(vals.size());
        vals.add(val);
        return s.size() == 1;                         // true if this is the first copy
    }

    public boolean remove(int val) {
        Set<Integer> s = idx.get(val);
        if (s == null) return false;
        int i = s.iterator().next();                  // any slot holding val
        s.remove(i);
        int lastIdx = vals.size() - 1;
        if (i != lastIdx) {                           // fill the hole with the last element
            int last = vals.get(lastIdx);
            vals.set(i, last);
            Set<Integer> ls = idx.get(last);          // may be s itself when last == val
            ls.remove(lastIdx);
            ls.add(i);
        }
        vals.remove(lastIdx);                         // index-based remove of the last slot
        if (s.isEmpty()) idx.remove(val);
        return true;
    }

    public int getRandom() {
        return vals.get(rand.nextInt(vals.size()));
    }
}
```
:::

::: practice design-authentication-manager
@hint
Har token ke liye bas uska expiry time yaad rakho. Bonus socho: har naya expiry `currentTime + ttl` hai aur time sirf aage badhta hai. Toh expiry ka order kis order jaisa hai?
@approach
HashMap with expiry. Token ki expiry `t + ttl` hai, aur `currentTime == expiry` pe token expired maana jaata hai (expiry pehle hoti hai), isliye unexpired = `expiry > now`.

Simple version: `HashMap<token, expiry>`. `renew` sirf tab jab `expiry > now`. `countUnexpiredTokens` mein `values().removeIf(e -> e <= now)` (iterate karte hue `map.remove` mat karna, CME aayega), phir `size()`. Count O(n).

Better (jo neeche hai): har write ka expiry `currentTime + ttl` hai aur `currentTime` strictly badhta hai, toh **insertion order = expiry order**. `LinkedHashMap` lo, `renew` pe remove + put (taaki token end pe jaaye), aur expired tokens hamesha front pe milenge. Purge = front se tab tak hatao jab tak `expiry <= now`.

Time: har operation amortised O(1) — har token ek baar hi purge hota hai. Space: O(live tokens).

```java
class AuthenticationManager {
    private final int ttl;
    // tokenId -> expiry. Every write uses currentTime + ttl, and time only moves forward,
    // so insertion order (with remove + put on renew) is also expiry order.
    private final LinkedHashMap<String, Integer> expiry = new LinkedHashMap<>();

    public AuthenticationManager(int timeToLive) {
        ttl = timeToLive;
    }

    public void generate(String tokenId, int currentTime) {
        expiry.put(tokenId, currentTime + ttl);
    }

    public void renew(String tokenId, int currentTime) {
        purge(currentTime);
        if (expiry.remove(tokenId) != null) {            // still alive: move it to the back
            expiry.put(tokenId, currentTime + ttl);
        }
    }

    public int countUnexpiredTokens(int currentTime) {
        purge(currentTime);
        return expiry.size();
    }

    // Expired tokens are always at the front; expiry == now counts as expired.
    private void purge(int now) {
        Iterator<Integer> it = expiry.values().iterator();
        while (it.hasNext() && it.next() <= now) it.remove();
    }
}
```
:::

::: quiz
@q LRU Cache mein list doubly linked kyun chahiye, singly linked kyun nahi?
@options
- Doubly list mein key se search O(1) hai
- Beech ka node hatane ke liye uska pichhla node chahiye, jo singly list mein O(n) mein milta hai
- Singly list mein front pe add karna O(n) hai
- Doubly list kam memory leti hai
@answer 2
@explain `get` pe node beech mein kahin bhi ho sakta hai, aur use unlink karna hai. Doubly list mein `node.prev` seedha mil jaata hai, toh O(1). Search to HashMap karta hai; list kisi mein bhi O(n) search karegi. Doubly list har node pe ek extra pointer leti hai, kam nahi.
:::

::: quiz
@q LRU ke Node class mein value ke saath key bhi kyun store karte hain?
@options
- `get` mein key compare karne ke liye
- HashMap ko node ka hashCode nikaalne ke liye
- Sentinel nodes ko asli nodes se alag pehchanne ke liye
- Eviction pe `tail.prev` node milta hai, aur map se uski entry hatane ke liye key chahiye
@answer 4
@explain Evict karte waqt hum list ki taraf se aate hain: node haath mein hai, key nahi. `map.remove(lru.key)` ke bina map mein ek dead entry bach jaati, aur use dhoondhne ke liye poora map scan karna padta.
:::

::: quiz
@q LFU Cache mein `minFreq = 2` hai, aur freq 2 wale bucket mein sirf key 7 hai. `get(7)` call hua. Ab `minFreq` kya hoga?
@options
- 1
- 2
- 3
- Saare buckets scan karke nikaalna padega
@answer 3
@explain Key 7 freq 2 se 3 pe gayi aur bucket 2 khaali ho gaya. Kisi bhi key ki freq 2 se kam nahi thi (minFreq 2 tha), aur jo key bucket 2 khaali karke gayi woh ab 3 pe hai, toh nayi minimum exactly 3 hai. Isi wajah se LFU mein minFreq ke liye scan kabhi nahi karna padta.
:::

::: quiz
@q RandomizedSet mein `vals = [10, 20, 30, 40]` aur map `{10:0, 20:1, 30:2, 40:3}` hai. `remove(20)` (swap-with-last) ke baad `vals` aur map kya honge?
@options
- `[10, 40, 30]`, `{10:0, 40:1, 30:2}`
- `[10, 30, 40]`, `{10:0, 30:1, 40:2}`
- `[10, 40, 30, 20]`, `{10:0, 40:1, 30:2}`
- `[40, 10, 30]`, `{40:0, 10:1, 30:2}`
@answer 1
@explain Aakhri value 40 ko index 1 (20 ki jagah) pe likho, map mein 40 → 1, aakhri slot hatao, aur 20 ko map se hatao. `[10, 30, 40]` shifting wala remove hai: woh O(n) hai, aur 30, 40 dono ke index badalne padte.
:::

::: quiz
@q `getRandom` ko O(1) mein uniform random element chahiye. Sirf `HashSet` kyun kaafi nahi?
@options
- HashSet duplicates allow karta hai
- HashSet mein "i-th element" nahi hota; random position tak iterator chalana O(n) hai
- HashSet ka `remove` O(n) hai
- `Random` class HashSet ke saath kaam nahi karti
@answer 2
@explain HashSet insert/remove/contains O(1) deta hai, lekin index se access nahi. Random index chahiye toh array/ArrayList chahiye. Isliye design ArrayList (random access) + HashMap value → index (O(1) dhoondhna) ka jod hai.
:::

::: quiz
@q Snapshot Array mein index 0 ki history `[(0, 5), (2, 7), (5, 9)]` hai (pairs `(snapId, value)`). `get(0, 4)` kya lautayega?
@options
- 9
- 5
- 7
- 0
@answer 3
@explain Snap 4 ke waqt ki value = aakhri badlaav jiska snapId ≤ 4, yaani `(2, 7)`. `(5, 9)` snap 4 ke baad hua. Ye binary search ka "last element ≤ target" hai, ya TreeMap ka `floorEntry(4)`.
:::

::: quiz
@q Interviewer bolta hai "LRU cache ko thread-safe banao, reads bahut zyada hain". `ReadWriteLock` lagakar `get` pe read lock aur `put` pe write lock lena kyun galat hai?
@options
- LRU mein `get` bhi list ka order badalta hai, toh woh asal mein write hai; do threads read lock ke saath list ko saath mein badal denge
- ReadWriteLock Java mein deprecated hai
- Read lock HashMap ke saath kaam nahi karta
- Kuch galat nahi, ye best solution hai
@answer 1
@explain `get` node ko front pe move karta hai: chaar pointers badalte hain. Read lock ke andar do `get` ek saath chale toh list corrupt. Sahi jawab: har method pe ek hi exclusive lock, aur scale ke liye keys ko shards mein baant ke har shard ka apna lock.
:::

::: quiz
@q Ek structure chahiye: har cuisine ka highest rated food, aur kisi bhi food ki rating kabhi bhi badal sakti hai. Sabse saaf design kaunsa hai?
@options
- Har cuisine ki ArrayList, har query pe max scan
- Har cuisine ka PriorityQueue, aur rating badalne pe andar baithe object ka field update kar do
- Ek global HashMap food → rating
- Har cuisine ka TreeSet ordered by (rating desc, name asc), plus food → current entry ka map
@answer 4
@explain TreeSet purani entry O(log n) mein hata ke nayi daal deta hai, aur `first()` best deta hai. Heap ke andar object ka field badalne se heap ko pata hi nahi chalta, order toot jaata hai (heap ke saath lazy deletion chahiye). Scan har query pe O(n) hai.
:::

::: quiz
@q Is code ke baad `vals` mein kya bachega?
```java nocheck
List<Integer> vals = new ArrayList<>(List.of(10, 20, 30));
int x = 1;
vals.remove(x);
```
@options
- `[10, 20, 30]`, kyunki 1 list mein hai hi nahi
- `[20, 30]`
- `[10, 30]`, kyunki `int` argument pe `remove(int index)` chalta hai
- Compile error
@answer 3
@explain `List` mein do overloads hain: `remove(int index)` aur `remove(Object o)`. `int` argument pe exact match `remove(int index)` hai, toh index 1 (value 20) hat gaya. Value hatani ho toh `vals.remove(Integer.valueOf(x))`. Design questions mein ye bug sabse zyada GetRandom mein aata hai.
:::

::: quiz
@q Kaunsi requirement ke liye "count buckets ki sorted doubly linked list + key → bucket map" sahi design hai?
@options
- Har key ka count +1/−1 hota hai, aur min-count key aur max-count key dono O(1) mein chahiye
- Kisi purane snapshot pe value chahiye
- O(1) mein uniformly random key chahiye
- Har key ki expiry track karni hai
@answer 1
@explain Count sirf ±1 badalta hai, toh key hamesha padosi bucket mein jaati hai, aur sorted order bina search ke bana rehta hai. Min = pehla bucket, max = aakhri (All O(1)). Snapshot ke liye history + binary search, random ke liye ArrayList + map, expiry ke liye map + expiry order.
:::

::: drill w-design-lru-linkedhashmap
@problem
Capacity `c` wala LRU cache banao, Java ke `LinkedHashMap` se (doubly linked list khud likhe bina):
- `get(key)`: value lautao, ya `-1` agar key nahi hai. Get bhi "use" gina jaata hai.
- `put(key, value)`: daalo ya update karo. Capacity se zyada ho jaaye toh **least recently used** key nikaal do.

Capacity 2:

| Operation | Output |
|---|---|
| put(1, 1), put(2, 2), get(1) | 1 |
| put(3, 3) → key 2 evict, get(2) | -1 |
| put(4, 4) → key 1 evict, get(1) | -1 |
| get(3) | 3 |
| get(4) | 4 |
@hint
`new LinkedHashMap<>(capacity, 0.75f, true)`: teesra argument `accessOrder = true` iteration order ko "least recently accessed pehle" bana deta hai. Eviction ke liye `removeEldestEntry` override karo.
@solution
`LinkedHashMap` andar se HashMap + doubly linked list hi hai, yaani wahi structure jo LRU ke liye chahiye. `accessOrder = true` dene pe har `get` / `put` us entry ko list ke end (most recent) pe le jaata hai. `removeEldestEntry` har insert ke baad call hota hai; `size() > capacity` pe `true` lautao toh head (eldest = least recent) hat jaata hai. Interview mein pehle ye 10-line version bolo, phir interviewer maange toh khud ki linked list wala version (LeetCode 146, isi topic ka tutorial). Trap: constructor mein `accessOrder` dena bhool jaana. Default insertion order hai, aur tab ye FIFO cache ban jaata hai, LRU nahi.

```java run
import java.util.LinkedHashMap;
import java.util.Map;

public class Main {
    static class LRUCache {
        private final Map<Integer, Integer> map;

        LRUCache(int capacity) {
            // accessOrder = true: get() and put() move the entry to the most-recent end
            this.map = new LinkedHashMap<>(capacity, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<Integer, Integer> eldest) {
                    return size() > capacity;
                }
            };
        }

        int get(int key) {
            Integer v = map.get(key); // counts as an access
            return v == null ? -1 : v;
        }

        void put(int key, int value) {
            map.put(key, value);
        }

        String keysOldestFirst() {
            return map.keySet().toString();
        }
    }

    public static void main(String[] args) {
        LRUCache cache = new LRUCache(2);
        cache.put(1, 1);
        cache.put(2, 2);
        System.out.println(cache.get(1));
        cache.put(3, 3); // evicts 2
        System.out.println(cache.get(2));
        cache.put(4, 4); // evicts 1
        System.out.println(cache.get(1));
        System.out.println(cache.get(3));
        System.out.println(cache.get(4));
        System.out.println("keys (least recent first): " + cache.keysOldestFirst());
    }
}
```

```output
1
-1
-1
3
4
keys (least recent first): [3, 4]
```

Time: get aur put O(1) average. Space: O(capacity).
:::

::: drill w-design-ttl-cache
@problem
Ek key-value store banao jismein har entry ki expiry (TTL) ho. Time hum khud argument mein denge (seconds), real clock nahi:
- `put(key, value, ttl, now)`: entry `now + ttl` tak valid hai. Same key dobara put ho toh value aur expiry dono naye.
- `get(key, now)`: valid hai toh value, warna `-1`. Entry `now >= expireAt` pe expire maani jaayegi.
- `size(now)`: abhi kitni valid entries hain (expired ko hata ke).

| Operation | Output |
|---|---|
| put("a", 1, ttl 10, t 0); get("a", t 5) | 1 |
| get("a", t 10) | -1 |
| put("b", 2, ttl 5, t 12); put("b", 3, ttl 5, t 14); get("b", t 18) | 3 |
| get("b", t 19) | -1 |
| put("x", 7, ttl 3, t 20); put("y", 8, ttl 10, t 20); size(t 25) | 1 |
@hint
`HashMap<String, Entry>` jahan Entry mein value aur `expireAt`. Get pe check karo; expired ho toh usi waqt hata do (lazy deletion).
@solution
Har entry ke saath absolute expiry time `now + ttl` store karo (ttl nahi, kyunki ttl relative hai). `get` mein `now >= expireAt` ho toh entry delete karke `-1`: isse "lazy expiry" kehte hain, jaise Redis karta hai. `size` mein saari entries pe chalo aur expired ko `removeIf` se hata do. Real system mein background cleaner ya expiry ke hisaab se sorted structure (PriorityQueue) bhi hota hai, taaki kabhi na padhi gayi keys memory na khaayein. Trap: re-put pe purani expiry rakh lena. Naya put = nayi expiry, isliye "b" t = 18 pe bhi zinda hai (expiry 19).

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static class TtlCache {
        private static class Entry {
            final int value;
            final long expireAt;
            Entry(int value, long expireAt) { this.value = value; this.expireAt = expireAt; }
        }

        private final Map<String, Entry> map = new HashMap<>();

        void put(String key, int value, long ttl, long now) {
            map.put(key, new Entry(value, now + ttl)); // a new put resets the expiry
        }

        int get(String key, long now) {
            Entry e = map.get(key);
            if (e == null) return -1;
            if (now >= e.expireAt) { map.remove(key); return -1; } // lazy expiry
            return e.value;
        }

        int size(long now) {
            map.values().removeIf(e -> now >= e.expireAt);
            return map.size();
        }
    }

    public static void main(String[] args) {
        TtlCache cache = new TtlCache();
        cache.put("a", 1, 10, 0);
        System.out.println(cache.get("a", 5));
        System.out.println(cache.get("a", 10));
        cache.put("b", 2, 5, 12);
        cache.put("b", 3, 5, 14);
        System.out.println(cache.get("b", 18));
        System.out.println(cache.get("b", 19));
        cache.put("x", 7, 3, 20);
        cache.put("y", 8, 10, 20);
        System.out.println(cache.size(25));
    }
}
```

```output
1
-1
3
-1
1
```

Time: put aur get O(1) average, size O(n). Space: O(n) entries.
:::

::: tutorial c-design-hit-counter
#### Problem (apne words mein)
Ek website ke hits ginne wala counter banao:
- `hit(t)`: second `t` pe ek hit aaya.
- `getHits(t)`: pichhle **300 seconds** mein kitne hits aaye, yaani time range `(t − 300, t]` mein.

Calls time ke order mein aati hain (`t` kabhi peeche nahi jaata), aur ek hi second mein bahut saare hits aa sakte hain.

Example: hit(1), hit(2), hit(3) → getHits(4) = 3. hit(300) → getHits(300) = 4. getHits(301) = 3, kyunki second 1 ab window `(1, 301]` se bahar hai.

Note: ye LeetCode 362 hai, jo premium-only hai, isliye yahan apne version pe practise karte hain. Interview mein ye system design ka chhota bhai hai (rate limiter, metrics).

#### Brute force
Saare hit timestamps ek list mein daalo, aur `getHits(t)` pe poori list scan karke gino ki kitne `> t − 300` hain. hit O(1), lekin getHits O(total hits ever), aur memory bhi hamesha badhti rehti hai, kyunki purane hits kabhi delete nahi hote.

#### Optimal intuition
**Approach 1: queue (sliding window).** Timestamps ek queue mein daalo. Calls sorted aati hain, toh purane hits hamesha queue ke front pe honge. `getHits(t)` pe front se tab tak nikaalo jab tak `front <= t − 300`; jo bacha woh window hai, answer = `queue.size()`. Har hit ek baar andar aata hai aur ek baar bahar, toh amortized O(1). Problem: ek second mein 1 lakh hits aaye toh queue mein 1 lakh entries.

**Approach 2: 300 circular buckets.** Window sirf 300 seconds ki hai, toh `times[300]` aur `counts[300]` rakho. Second `t` ka bucket `t % 300` hai. hit(t): agar `times[idx] != t` toh woh bucket kisi purane second ka hai, use reset karo (`times[idx] = t`, `counts[idx] = 1`); warna `counts[idx]++`. getHits(t): saare 300 buckets pe chalo aur un buckets ke counts jodo jinke liye `t − times[i] < 300`. Memory fixed O(300), chahe hits kitne bhi hon. Pattern: **sliding window over time with fixed buckets** (yahi idea rate limiters mein use hota hai).

#### Dry run
Bucket approach. Hits: 1, 2, 3, 300 (sab alag buckets: 1, 2, 3, 0).

| Call | Bucket badla | Window check | Answer |
|---|---|---|---|
| hit(1) | idx 1: times = 1, count = 1 | | |
| hit(2) | idx 2: times = 2, count = 1 | | |
| hit(3) | idx 3: times = 3, count = 1 | | |
| getHits(4) | | 4−1, 4−2, 4−3 sab < 300 | 3 |
| hit(300) | idx 0: times = 300, count = 1 | | |
| getHits(300) | | 299, 298, 297, 0 sab < 300 | 4 |
| getHits(301) | | 301 − 1 = 300, **not** < 300 → bucket 1 bahar | 3 |
| hit(301) x3 | idx 1: times 1 ≠ 301 → reset, phir count = 3 | | |
| getHits(600) | | 600 − 300 = 300 → bucket 0 bahar; bucket 1 (301): 299 < 300 | 3 |
| getHits(601) | | bucket 1: 601 − 301 = 300 → bahar | 0 |

#### Java code
```java run
import java.util.ArrayDeque;
import java.util.Deque;

public class Main {
    // Approach 1: a queue of timestamps (one entry per hit).
    static class QueueHitCounter {
        private final Deque<Integer> q = new ArrayDeque<>();

        void hit(int t) { q.addLast(t); }

        int getHits(int t) {
            while (!q.isEmpty() && q.peekFirst() <= t - 300) q.pollFirst(); // drop hits outside (t-300, t]
            return q.size();
        }
    }

    // Approach 2: 300 circular buckets (fixed memory, no matter how many hits).
    static class BucketHitCounter {
        private final int[] times = new int[300];
        private final int[] counts = new int[300];

        void hit(int t) {
            int idx = t % 300;
            if (times[idx] != t) { // the bucket still holds an old second: reuse it
                times[idx] = t;
                counts[idx] = 1;
            } else {
                counts[idx]++;
            }
        }

        int getHits(int t) {
            int total = 0;
            for (int i = 0; i < 300; i++) {
                if (counts[i] > 0 && t - times[i] < 300) total += counts[i];
            }
            return total;
        }
    }

    public static void main(String[] args) {
        QueueHitCounter a = new QueueHitCounter();
        BucketHitCounter b = new BucketHitCounter();
        int[] hits1 = {1, 2, 3};
        for (int t : hits1) { a.hit(t); b.hit(t); }
        System.out.println(a.getHits(4) + " " + b.getHits(4));
        a.hit(300); b.hit(300);
        System.out.println(a.getHits(300) + " " + b.getHits(300));
        System.out.println(a.getHits(301) + " " + b.getHits(301));
        for (int k = 0; k < 3; k++) { a.hit(301); b.hit(301); }
        System.out.println(a.getHits(600) + " " + b.getHits(600));
        System.out.println(a.getHits(601) + " " + b.getHits(601));
    }
}
```

```output
3 3
4 4
3 3
3 3
0 0
```

#### Complexity
Queue: hit O(1), getHits amortized O(1), space O(hits in the last 300 s), jo bahut bada ho sakta hai. Buckets: hit O(1), getHits O(300) = O(1), space O(300) fixed.

#### Common mistakes
- Window boundary galat: `(t − 300, t]` hai, toh second `t − 300` ka hit **bahar** hai. Queue mein `<= t − 300` pop karo, bucket mein `t − times[i] < 300` check karo.
- Bucket approach mein reset bhool jaana: second 301 ka hit bucket 1 mein second 1 ke purane count ke upar jud jaayega.
- Follow-up "ek second mein lakhon hits" pe queue approach hi bolte rehna. Wahan buckets (ya queue mein `(time, count)` pairs) ka point yahi hai.
- Multi-threaded follow-up: dono methods ek shared state badalte hain, toh `synchronized` ya `AtomicIntegerArray` / `LongAdder` per bucket. Distributed version mein har server ke counts ko aggregate karna padta hai (yahin se rate limiter design ki baat shuru hoti hai).
:::

::: tutorial c-token-rate-limiter
#### Problem (apne words mein)
LLM API ke saamne ek rate limiter banao jo **requests nahi, tokens** ginta hai: ek chhoti request 50 tokens ki ho sakti hai, ek badi 50,000 ki. Har user ki ek token bucket: capacity `C` tokens (burst), aur `r` tokens per second refill. Time hamesha parameter mein aata hai (koi real clock nahi).
- `tryConsume(user, tokens, nowMillis)`: itne tokens hain toh kaato aur `true`, warna `false` (kuch mat kaato).
- LLM call ka asli token count response ke baad pata chalta hai. Isliye `reserve(user, requestId, estimate, now)` pehle estimate kaat leta hai, aur `reconcile(requestId, actual, now)` baad mein farak theek karta hai: kam use hua toh **refund** (par bucket kabhi capacity se upar nahi), zyada hua toh **extra charge** (bucket negative ho sakta hai = karza). Call fail hui aur koi token bill nahi hua toh `actual = 0` (beech mein toota stream jitne tokens bane utne pe settle hota hai, jaise [gsd-d05](#/topic/gsd-d05) mein). Same `requestId` ka doosra reconcile kuch nahi karta.

Example (C = 1,000, r = 100/s): t = 0 pe `tryConsume(asha, 600)` → true, 400 bache; turant 500 → false. t = 1 s pe 100 refill → 500 → `tryConsume(asha, 500)` → true. 1,500 tokens kabhi fit nahi honge → hamesha false.

#### Brute force
Per user ek **sliding log**: har request ka `(time, tokens)` ek list mein; har call pe pichhle 10 s (`C / r`) ki entries ka sum nikaalo aur check karo `sum + tokens ≤ C`. Har call O(window ki entries), aur memory har request ke saath badhti hai; ek active user ke hazaaron entries. Sasta fixed-window counter (har minute ka ek counter) memory bachata hai par window ke edge pe do guna burst jaane deta hai (window types [hld-20](#/topic/hld-20) mein).

#### Optimal intuition
Pattern: **token bucket with lazy refill** (design-style DSA, Hit Counter ka bada bhai). Har user ke sirf do numbers: `available` aur `lastMillis`. Koi background thread refill nahi karta; har call pe pehle **jitna time beeta utna jodo**: `available = min(C, available + elapsed × r)`, phir check aur kaato. Har call O(1), har user O(1) memory.

Teen chhoti par important details:
- **Milli-tokens mein gino.** `elapsed (ms) × r (tokens/s)` = milli-tokens, exact integer. Agar seedha tokens mein `elapsed × r / 1000` karo toh har 5 ms ki call pe 0.5 token round-down se kho jaata hai, aur bahut saari chhoti calls wala user kabhi refill hi nahi paata.
- **Jo kabhi fit nahi hoga use turant mana karo.** `tokens > C` ka matlab hai "kitna bhi ruko, nahi hoga": `false` (API mein 400 jaisa) do, "baad mein try karo" mat bolo.
- **Reserve → reconcile.** Sirf "bacha hai?" check karke chhod diya toh 50 concurrent requests ek saath check pass karke limit tod dengi. Isliye pehle worst case (prompt + max output) **kaato**, aur asli usage aane pe farak lautao ya extra kaato. Refund `min(C, ...)` se capped hai: lambe time baad aaya refund bucket ko C se upar le gaya toh user ko capacity se bada burst mil jaayega. Open reservations ek map mein (`requestId → user, tokens`); reconcile use **remove** karta hai, toh duplicate ya unknown id pe refund dobara nahi milta.

**Ye kahan dikhta hai:** LLM providers ki limits requests ke saath tokens per minute mein bhi hoti hain ([aie-05](#/topic/aie-05)), aur LLM gateway har team ki key pe yahi "reserve worst case → settle actual → release" karta hai, distributed version ke saath ([gsd-d05](#/topic/gsd-d05)). Wahan ke rules yahi hain: refund capacity pe capped, overrun debt ban sakta hai, aur jis request ki reservation open nahi uspe refund nahi.

#### Dry run
C = 1,000, r = 100/s. User meera pehli baar t = 20,000 ms pe aati hai (naya user full bucket se shuru).

| t (ms) | Call | Refill | Pehle | Kya hua | Baad |
|---|---|---|---|---|---|
| 20,000 | reserve r1, 700 | naya user | 1,000 | 700 ≤ 1,000, kaato | 300 |
| 20,000 | reserve r2, 400 | 0 | 300 | 400 > 300 → false | 300 |
| 21,000 | reconcile r1, actual 250 | +100 | 400 | refund 700 − 250 = 450 | 850 |
| 21,000 | reconcile r1 again | | 850 | r1 open nahi → 0 | 850 |
| 21,000 | reserve r2, 400 | 0 | 850 | kaato | 450 |
| 21,500 | reconcile r2, actual 1,000 | +50 | 500 | charge 1,000 − 400 = 600 extra | −100 (karza) |
| 22,000 | reserve r3, 300 | +50 | −50 | false | −50 |
| 26,000 | reserve r3, 300 | +400 | 350 | kaato | 50 |
| 33,000 | reconcile r3, actual 0 (call fail) | +700 | 750 | refund 300, par cap 1,000 → sirf 250 laga | 1,000 |

#### Java code
```java run
import java.util.*;

public class Main {
    // Per-user token bucket counted in LLM tokens. Time always comes in as a parameter.
    // Internally everything is in milli-tokens, so refill never loses fractions to integer division.
    static class TokenRateLimiter {
        static class Bucket {
            long availableMilli;    // milli-tokens, so refill never loses fractions to integer division
            long lastMillis;
            Bucket(long availableMilli, long lastMillis) { this.availableMilli = availableMilli; this.lastMillis = lastMillis; }
        }

        record Reservation(String user, long tokens) {}

        private final long capacityMilli;
        private final long refillPerSec;                                       // tokens per second
        private final Map<String, Bucket> buckets = new HashMap<>();           // user -> bucket
        private final Map<String, Reservation> open = new HashMap<>();         // requestId -> open reservation

        TokenRateLimiter(long capacity, long refillPerSec) {
            this.capacityMilli = capacity * 1000;
            this.refillPerSec = refillPerSec;
        }

        // Lazy refill: nothing runs in the background; each call adds what accrued since the last call.
        private Bucket bucket(String user, long now) {
            Bucket b = buckets.computeIfAbsent(user, u -> new Bucket(capacityMilli, now));   // a new user starts full
            long elapsed = Math.max(0, now - b.lastMillis);       // a clock that goes backwards adds nothing
            if (b.availableMilli < capacityMilli)                 // ms x tokens/s = milli-tokens
                b.availableMilli = Math.min(capacityMilli, b.availableMilli + elapsed * refillPerSec);
            b.lastMillis = Math.max(b.lastMillis, now);
            return b;
        }

        boolean tryConsume(String user, long tokens, long now) {
            if (tokens <= 0 || tokens * 1000 > capacityMilli) return false;    // can never fit: reject, don't make them wait
            Bucket b = bucket(user, now);
            if (b.availableMilli < tokens * 1000) return false;
            b.availableMilli -= tokens * 1000;
            return true;
        }

        // Reserve the estimate up front (prompt tokens + max output tokens).
        boolean reserve(String user, String requestId, long estimate, long now) {
            if (open.containsKey(requestId) || !tryConsume(user, estimate, now)) return false;
            open.put(requestId, new Reservation(user, estimate));
            return true;
        }

        // Real usage is known: refund the unused part (never above capacity) or charge the overrun
        // (the bucket may go below zero: that debt delays the user's next requests).
        // A failed call reconciles with actual = 0. Returns the change applied (+ refund, - extra charge),
        // or 0 for an unknown or repeated id.
        long reconcile(String requestId, long actual, long now) {
            Reservation r = open.remove(requestId);
            if (r == null) return 0;                               // duplicate or unknown: never refund twice
            Bucket b = bucket(r.user(), now);
            long before = b.availableMilli;
            b.availableMilli = Math.min(capacityMilli, b.availableMilli + (r.tokens() - actual) * 1000);
            return (b.availableMilli - before) / 1000;
        }

        long available(String user, long now) {
            return Math.floorDiv(bucket(user, now).availableMilli, 1000);
        }
    }

    public static void main(String[] args) {
        TokenRateLimiter lim = new TokenRateLimiter(1000, 100);   // burst 1,000 tokens, refill 100 tokens/s

        System.out.println("t=0     asha 600  -> " + lim.tryConsume("asha", 600, 0) + ", left " + lim.available("asha", 0));
        System.out.println("t=0     asha 500  -> " + lim.tryConsume("asha", 500, 0) + ", left " + lim.available("asha", 0));
        System.out.println("t=0     ravi 900  -> " + lim.tryConsume("ravi", 900, 0) + ", left " + lim.available("ravi", 0));
        System.out.println("t=1000  asha 500  -> " + lim.tryConsume("asha", 500, 1000) + ", left " + lim.available("asha", 1000));
        System.out.println("t=1000  asha 1500 -> " + lim.tryConsume("asha", 1500, 1000) + " (more than capacity, never fits)");
        System.out.println("t=1005  asha left " + lim.available("asha", 1005) + " (0.5 token is kept, not lost)");
        System.out.println("t=1010  asha left " + lim.available("asha", 1010));

        System.out.println("reserve then reconcile (meera):");
        System.out.println("t=20000 r1 reserve 700 -> " + lim.reserve("meera", "r1", 700, 20000) + ", left " + lim.available("meera", 20000));
        System.out.println("t=20000 r2 reserve 400 -> " + lim.reserve("meera", "r2", 400, 20000) + ", left " + lim.available("meera", 20000));
        System.out.println("t=21000 r1 used 250    -> change " + lim.reconcile("r1", 250, 21000) + ", left " + lim.available("meera", 21000));
        System.out.println("t=21000 r1 again       -> change " + lim.reconcile("r1", 250, 21000) + " (duplicate ignored)");
        System.out.println("t=21000 r2 reserve 400 -> " + lim.reserve("meera", "r2", 400, 21000) + ", left " + lim.available("meera", 21000));
        System.out.println("t=21500 r2 used 1000   -> change " + lim.reconcile("r2", 1000, 21500) + ", left " + lim.available("meera", 21500) + " (debt)");
        System.out.println("t=22000 r3 reserve 300 -> " + lim.reserve("meera", "r3", 300, 22000) + ", left " + lim.available("meera", 22000));
        System.out.println("t=26000 r3 reserve 300 -> " + lim.reserve("meera", "r3", 300, 26000) + ", left " + lim.available("meera", 26000));
        System.out.println("t=33000 r3 failed      -> change " + lim.reconcile("r3", 0, 33000) + ", left " + lim.available("meera", 33000) + " (refund capped at capacity)");
    }
}
```

```output
t=0     asha 600  -> true, left 400
t=0     asha 500  -> false, left 400
t=0     ravi 900  -> true, left 100
t=1000  asha 500  -> true, left 0
t=1000  asha 1500 -> false (more than capacity, never fits)
t=1005  asha left 0 (0.5 token is kept, not lost)
t=1010  asha left 1
reserve then reconcile (meera):
t=20000 r1 reserve 700 -> true, left 300
t=20000 r2 reserve 400 -> false, left 300
t=21000 r1 used 250    -> change 450, left 850
t=21000 r1 again       -> change 0 (duplicate ignored)
t=21000 r2 reserve 400 -> true, left 450
t=21500 r2 used 1000   -> change -600, left -100 (debt)
t=22000 r3 reserve 300 -> false, left -50
t=26000 r3 reserve 300 -> true, left 50
t=33000 r3 failed      -> change 250, left 1000 (refund capped at capacity)
```

Output padho:
- asha aur ravi ki buckets alag hain: ravi ke 900 ne asha pe koi asar nahi daala.
- t = 1,005 pe asha ke paas 0.5 token hai (print floor karta hai, toh 0), t = 1,010 pe 1. Milli-tokens ki wajah se aadha token khoya nahi.
- meera wala hissa dry run table se line-by-line match karta hai: duplicate reconcile pe change 0, overrun ke baad −100 ka karza, aur aakhri refund 300 ki jagah 250 kyunki bucket capacity pe ruk gaya.

#### Complexity
`tryConsume`, `reserve`, `reconcile`: O(1) each (HashMap lookup + thodi arithmetic). Space: O(U + R), U = users ki buckets, R = open reservations. Sliding log ke O(requests in window) se bahut kam.

#### Common mistakes
- Refund pe cap bhoolna: `available += refund` bina `min(C, ...)` ke. Lambi request ke baad bucket C se upar chala jaata hai aur user ek baar mein limit se zyada bhej deta hai.
- Duplicate reconcile pe dobara refund dena (retry ya double callback): reservation ko map se `remove` karo aur sirf tabhi refund do jab woh mila.
- Overrun pe bucket ko 0 pe clamp karna. Asli usage ho chuka hai; usse chhupaoge toh user estimate jaan-boojh ke kam rakh ke limit se zyada khayega. Negative (karza) rehne do, refill use dheere-dheere chukaata hai.
- `System.currentTimeMillis()` method ke andar padhna: test deterministic nahi rehte aur clock peeche jaaye toh refill negative ho jaata hai. Time parameter (ya injected clock) lo, aur `elapsed` ko `max(0, ...)` se bachao.
- Thread-safety bhoolna: do threads ek hi user ki bucket pe "check, phir kaato" kar sakte hain. Per-user `synchronized` (ya bucket pe lock / CAS loop) lagao; distributed mein Redis Lua script ya local leases ([gsd-d05](#/topic/gsd-d05)).
:::
