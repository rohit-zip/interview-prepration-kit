# Arrays & Hashing

Ye DSA ka pehla "asli" topic hai, aur sabse zyada pay karne wala bhi. Interviews mein bahut saare questions ka base yahi hai: ek array diya hai, aur tumhe kuch dhoondna, count karna ya group karna hai. Is poore topic ka ek hi mantra yaad rakho:

> Jab bhi tumhara brute force do nested loops (O(n²)) wala bane, khud se poocho: **"Kya inner loop ka kaam ek HashMap/HashSet lookup se ho sakta hai?"** Zyada tar jawab haan hota hai, aur O(n²) seedha O(n) ban jaata hai.

Trade-off simple hai: hum O(n) extra **space** dete hain aur badle mein **time** bachate hain. Interview mein ye line bolna bhi points deta hai.

Is topic ke baad tum Two Sum se lekar First Missing Positive tak ke patterns pehchaan paoge. Pehle Java ke tools pakke karte hain, phir patterns.

## Arrays in Java: jo cheezein interview mein kaam aati hain

### `int[]` vs `ArrayList<Integer>`

| | `int[]` | `ArrayList<Integer>` |
|---|---|---|
| Size | Fixed, banate waqt decide | Dynamic, `add()` amortized O(1) |
| Element | Primitive `int` (4 bytes) | `Integer` object ka reference (object ~16 bytes + reference) |
| Access | `a[i]` | `list.get(i)` |
| Length | `a.length` (field) | `list.size()` (method) |
| Default value | `0` | list khaali hoti hai |

**Boxing cost**: `list.add(5)` andar se `Integer.valueOf(5)` call karta hai (autoboxing), aur `list.get(i) + 1` pe unboxing hoti hai. 10^6 elements pe `ArrayList<Integer>` roughly 4–5x zyada memory leta hai aur cache-unfriendly bhi hai, kyunki objects heap mein bikhre hote hain. Rule of thumb: **size pata hai toh `int[]`**. Size pata nahi, ya return type hi `List<Integer>` hai, tab `ArrayList`.

::: warn
`int x = map.get(key);` agar key map mein nahi hai toh `get()` null deta hai, aur null ko `int` mein unbox karte hi **NullPointerException**. Ya toh `Integer x` lo aur null check karo, ya `getOrDefault(key, 0)` use karo.
:::

### Arrays utility class: kaam ki cheezein aur unke traps

```java
int[] a = {5, 3, 8, 1};
Arrays.sort(a);                            // primitives: dual-pivot quicksort, O(n log n)
int[] part = Arrays.copyOfRange(a, 1, 3);  // [from, to) -> 'to' is EXCLUSIVE -> {3, 5}
int[] dp = new int[10];
Arrays.fill(dp, -1);                       // works on a 1D array only
System.out.println(Arrays.toString(a));    // printing 'a' directly gives something like [I@1b6d3586
System.out.println(Arrays.equals(a, part)); // content comparison; a.equals(part) compares references
```

Pitfalls jo log baar-baar karte hain:

- **Descending sort on `int[]` nahi hota.** `Arrays.sort(arr, Collections.reverseOrder())` sirf object arrays (`Integer[]`) pe chalta hai. `int[]` ko descending chahiye toh sort karke reverse karo.
- Primitives ka sort quicksort hai (stable nahi, lekin primitives ke liye stability matter nahi karti). Objects ka sort TimSort hai: stable, guaranteed O(n log n).
- **`Arrays.asList(int[])` ek trap hai.** Ye `List<int[]>` banata hai jismein ek hi element hai: poora array. Primitive array ko list banana ho toh `Arrays.stream(a).boxed()` use karo.
- `Arrays.asList(...)` **fixed-size** list deta hai: `add()`/`remove()` pe `UnsupportedOperationException`. Aur ye original array ka "view" hai, `set()` karoge toh array bhi badlega. `List.of(...)` poori tarah immutable hai aur null allow nahi karta.

```java
int[] prim = {1, 2, 3};
List<int[]> wrong = Arrays.asList(prim);   // size 1: the whole array is ONE element
List<Integer> right = Arrays.stream(prim).boxed().collect(Collectors.toList());

List<String> fixed = Arrays.asList("a", "b");
// fixed.add("c");                         // UnsupportedOperationException at runtime
List<String> growable = new ArrayList<>(Arrays.asList("a", "b"));
growable.add("c");                         // fine
```

### 2D arrays

Java mein 2D array asal mein "array of arrays" hai. `grid.length` = rows, `grid[0].length` = columns (pehle check kar lo ki `grid.length > 0`). Har row alag object hai, isliye jagged arrays (alag-alag length ki rows) bhi possible hain.

```java
int m = 3, n = 4;
int[][] grid = new int[m][n];
for (int[] row : grid) Arrays.fill(row, -1);    // fill each row separately
int rows = grid.length, cols = grid[0].length;

int[][] shallow = grid.clone();                 // rows are SHARED with grid
int[][] deep = new int[rows][];
for (int i = 0; i < rows; i++) deep[i] = grid[i].clone();

int[][] dirs = {{0, 1}, {1, 0}, {0, -1}, {-1, 0}}; // right, down, left, up
```

`grid.clone()` sirf outer array copy karta hai, andar ki rows wahi rehti hain. Deep copy ke liye har row clone karo. Aur traversal row-by-row (outer loop rows, inner loop columns) karo, ye memory layout ke hisaab se fast hai.

## HashMap / HashSet: DSA ka sabse bada hathiyaar

### Average O(1) kyun?

HashMap andar se ek **array of buckets** hai. `put(key, value)` pe:

1. `key.hashCode()` nikalta hai, usko thoda "spread" karta hai (`h ^ (h >>> 16)`), taaki upar ke bits bhi kaam aayein.
2. Bucket index = `hash & (capacity - 1)` (capacity hamesha power of 2 hoti hai, isliye modulo ki jagah ye fast AND).
3. Us bucket mein jaake `equals()` se existing keys compare karta hai: mil gayi toh value replace, nahi toh nayi entry.

Agar hash function keys ko achhe se failata hai, toh har bucket mein 1–2 entries hi hoti hain, toh lookup O(1). **Load factor 0.75**: jaise hi entries `capacity × 0.75` se zyada hoti hain, capacity double hoti hai aur saari entries rehash hoti hain. Ye resize O(n) hai, lekin kabhi-kabhi hi hota hai, isliye **amortized O(1)**.

### Worst case

Agar saari keys ek hi bucket mein gir jaayein (kharab `hashCode()` ya jaan-boojh ke banaya adversarial input), toh bucket ek lambi linked list ban jaati hai aur lookup O(n). Java 8 se: kisi bucket mein 8 se zyada entries ho jaayein (aur table capacity kam se kam 64 ho) toh woh bucket **red-black tree** mein convert ho jaata hai (treeify), toh worst case O(log n).

::: interview
"HashMap ki complexity kya hai?" Jawab: **average O(1)** for get/put, **worst case O(log n)** Java 8+ mein treeification ki wajah se (pehle O(n) tha). Saath mein load factor 0.75 aur resize ka zikr kar do, impression achha padta hai.
:::

Baaki do cousins: **HashSet** andar se HashMap hi hai (har key ke saath ek dummy value). **TreeMap/TreeSet** red-black tree hain: O(log n), lekin keys sorted rehti hain aur `floorKey`, `ceilingKey` jaise kaam milte hain. HashMap ka iteration order guaranteed nahi hai. Insertion order chahiye toh `LinkedHashMap`, sorted order chahiye toh `TreeMap`.

### Key ka rule: equals() aur hashCode()

`String`, `Integer`, `Long`, `List`, `Set` aur records, sab content-based `equals()`/`hashCode()` dete hain, toh ye sab safe keys hain. Apni class ko key banana hai toh dono override karo (ya `record` use karo). Aur **mutable object ko key mat banao**: put karne ke baad key badli toh uska hash badal gaya, aur entry map mein "kho" jaati hai.

**`int[]` key nahi ban sakta.** Arrays `Object` ka default `equals()`/`hashCode()` use karte hain, jo identity (reference) pe chalta hai. Do alag arrays, same content, phir bhi alag keys.

```java
class KeyDemo {
    record Cell(int r, int c) {}                    // records get equals/hashCode for free

    void demo() {
        Map<int[], Integer> bad = new HashMap<>();
        bad.put(new int[]{1, 2}, 5);
        System.out.println(bad.get(new int[]{1, 2}));   // null! a different array object

        Map<String, Integer> ok1 = new HashMap<>();
        ok1.put(Arrays.toString(new int[]{1, 2}), 5);   // key is the String "[1, 2]"

        Map<List<Integer>, Integer> ok2 = new HashMap<>();
        ok2.put(List.of(1, 2), 5);                      // List has content-based equals/hashCode

        Set<Cell> visited = new HashSet<>();
        visited.add(new Cell(1, 2));
        System.out.println(visited.contains(new Cell(1, 2))); // true

        int r = 7, c = 3, cols = 1000;
        long encoded = (long) r * cols + c;             // grid cell (r, c) -> one number key
    }
}
```

Grid problems mein cell `(r, c)` ko ek number `r * cols + c` mein encode karna sabse fast option hai.

### Kaam ke API methods

```java
Map<String, Integer> freq = new HashMap<>();
String[] words = {"a", "b", "a"};
for (String w : words) freq.merge(w, 1, Integer::sum);   // counting: the cleanest one-liner
// older style, same result: freq.put(w, freq.getOrDefault(w, 0) + 1);

int zCount = freq.getOrDefault("z", 0);                   // no NPE for a missing key

Map<String, List<Integer>> groups = new HashMap<>();
groups.computeIfAbsent("even", k -> new ArrayList<>()).add(2); // creates the list on first use

Map<Integer, Integer> firstIndex = new HashMap<>();
firstIndex.putIfAbsent(7, 0);                             // stores 7 -> 0
firstIndex.putIfAbsent(7, 5);                             // ignored: keeps the FIRST index

for (Map.Entry<String, Integer> e : freq.entrySet()) {     // key and value in one pass
    System.out.println(e.getKey() + " -> " + e.getValue());
}
```

- `merge(key, 1, Integer::sum)`: key nahi hai toh 1 daalo, hai toh purani value + 1. Bonus: agar function `null` return kare toh key remove ho jaati hai, sliding window mein ye bahut kaam aata hai.
- `computeIfAbsent(key, k -> new ArrayList<>())`: "list hai toh do, nahi hai toh banao, daalo aur do". Grouping ke liye perfect.
- `putIfAbsent`: "first occurrence" store karne ke liye.
- `keySet()` pe loop karke `get()` karne se har key pe ek extra lookup hota hai. Key aur value dono chahiye toh `entrySet()`.

## Frequency counting: int[26] vs HashMap

Counting is topic ka sabse common kaam hai. Kaunsa tool lena hai, ye input ki range decide karti hai:

- **Sirf lowercase letters** → `int[26]`, index `ch - 'a'`. Fast, no boxing, aur do counts ko `Arrays.equals()` se compare kar sakte ho.
- **ASCII characters** → `int[128]` (ya `int[256]`), index seedha `ch`.
- **Values chhoti range [0..k] mein** → `int[k + 1]` (counting sort wala idea).
- **Arbitrary integers, Unicode, ya huge range** → `HashMap<Integer, Integer>`.

```java
String s = "banana";
int[] cnt = new int[26];
for (char ch : s.toCharArray()) cnt[ch - 'a']++;   // cnt[0] ('a') = 3, cnt['n' - 'a'] = 2
```

::: tip
Interview mein constraints padho: "s consists of lowercase English letters" dikha toh bina soche `int[26]`. Interviewer follow-up mein Unicode poochega, tab HashMap pe switch karna hai.
:::

## Is topic ke core patterns

### 1. Complement lookup

Do elements ka sum (ya difference) target ke barabar chahiye. Har element `x` pe tumhe pata hai ki partner `target - x` hona chahiye. Toh sawaal ban jaata hai "kya `target - x` pehle dekha hai?", aur ye HashMap O(1) mein bata deta hai. Ek pass, pehle check karo, phir current daalo. Yahi idea aage "subarray sum = k" (prefix sum + HashMap) mein bhi aayega. Example: Two Sum, 4Sum II.

### 2. Grouping by canonical key

Jab "equivalent" cheezon ko group karna ho (anagrams, same pattern wale words, shifted strings), toh har item ka ek **canonical form** banao jo saare equivalent items ke liye same ho. Anagrams ke liye sorted string ya 26-count signature. Phir `HashMap<key, List<item>>` mein `computeIfAbsent` se daal do. Example: Group Anagrams, Equal Row and Column Pairs.

### 3. Bucket sort by frequency

"Top k most frequent" mein sort (O(n log n)) ya heap (O(n log k)) ki jagah ek observation use karo: frequency hamesha 1 se n ke beech hoti hai. Toh `buckets[freq]` = us frequency wale elements, aur high frequency se neeche aate hue k uthao. O(n). Example: Top K Frequent Elements, Sort Characters By Frequency.

### 4. Prefix & suffix products (ya sums)

Jab har index i ke liye "baaki sab ka" kuch (product/sum/max) chahiye, toh answer = (i ke left ka result) combine (i ke right ka result). Left wala ek forward pass mein, right wala backward pass mein. Division ki zaroorat nahi, aur zero wala jhanjhat bhi khatam. Example: Product of Array Except Self, Trapping Rain Water (left max / right max).

### 5. Kadane's algorithm

Maximum sum contiguous subarray. Har index pe decision: pichhle subarray ko extend karun, ya yahin se naya start karun? Agar pichhla running sum negative hai toh woh sirf boj hai, chhod do. `cur = max(x, cur + x)`, `best = max(best, cur)`. Ye asal mein ek chhota DP hai. Variants: circular subarray (total − min subarray), max product subarray (max aur min dono track karo).

### 6. Boyer-Moore voting

Majority element (n/2 se zyada baar) O(1) space mein. Ek candidate aur count rakho: same element pe +1, alag pe −1, count 0 hua toh naya candidate. Majority ke votes baaki sab milke bhi cancel nahi kar sakte, isliye woh bachta hai. n/3 wale variant mein 2 candidates rakho, aur end mein ek verify pass zaroor karo.

### 7. Index as hash / cyclic placement

Jab values **1..n range** mein hon aur O(1) extra space maanga ho, toh array ko hi HashMap bana do: value `v` ka "ghar" index `v - 1` hai. Do tareeke: (a) **sign marking**: `v` dekha toh `nums[v-1]` ko negative kar do; (b) **cyclic placement**: swap karte raho jab tak har value apne ghar na pahunch jaaye. Phir ek scan mein jo index "galat" hai wahi answer hai. Example: First Missing Positive, Find All Duplicates, Missing Number.

### 8. Matrix traversal tricks

- **Spiral**: chaar boundaries (`top`, `bottom`, `left`, `right`), har side walk ke baad us boundary ko andar khiskao.
- **Rotate 90° clockwise in place**: pehle transpose (`m[i][j] ↔ m[j][i]`), phir har row reverse.
- **In-place markers**: Set Matrix Zeroes mein extra arrays ki jagah first row aur first column ko hi marker bana do. Game of Life mein ek cell mein do states encode karo (purana state bit 0 mein, naya bit 1 mein).

```text
1 2 3      1 4 7      7 4 1
4 5 6  ->  2 5 8  ->  8 5 2
7 8 9      3 6 9      9 6 3
original   transpose  reverse each row = rotated 90° clockwise
```

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Do elements ka sum/difference = target, array unsorted | HashMap complement lookup (value → index) |
| "Koi duplicate hai?", "pehle dekha hai?" | HashSet seen-check (`add()` false de toh duplicate) |
| Anagram, "same characters", permutation of a string | Frequency count, `int[26]` |
| "Equivalent cheezon ko group karo" | Canonical key + `HashMap<key, List>` |
| Top k frequent / most common | Count + bucket sort O(n), ya min-heap of size k |
| "Har index ke liye baaki sab ka product/sum", division mana | Prefix & suffix pass |
| Max sum contiguous subarray | Kadane |
| Ek buy, ek sell / max `a[j] - a[i]` with j > i | Running minimum |
| Element jo n/2 (ya n/3) se zyada baar aaye, O(1) space | Boyer-Moore voting |
| Values 1..n mein, missing/duplicate dhoondo, O(1) space | Index as hash: sign marking ya cyclic placement |
| Longest consecutive run, unsorted, O(n) chahiye | HashSet + sirf sequence start se walk |
| Matrix spiral / rotate / in-place zeroes | Boundary walk / transpose + reverse / first row-col markers |
| Subarray ka sum = k | Prefix sum + HashMap (agla topic!) |

## Java pitfalls jo chupke se fail karwaate hain

### Integer == aur cache

```java
Integer a = 127, b = 127;
System.out.println(a == b);       // true: Integer caches objects for -128..127
Integer x = 1000, y = 1000;
System.out.println(x == y);       // false: two different objects
System.out.println(x.equals(y));  // true: always use equals() (or unbox to int)
```

Real bug: `if (map1.get(c) == map2.get(c))` jaisa comparison chhote counts pe pass hota hai aur 128 se upar fail. Hidden test cases yahi pakadte hain. Fix: `.equals()`, `Objects.equals()` (null-safe), ya pehle `int` variables mein nikaal lo.

Ek aur trap: `List<Integer>` pe `list.remove(1)` index 1 hataata hai, value 1 nahi. Value hatani hai toh `list.remove(Integer.valueOf(1))`.

### int overflow

`int` ki range lagbhag ±2.1 × 10^9 hai. 10^5 elements × 10^9 value ka sum 10^14 hoga, toh `long` lo.

```java
int p = 100_000, q = 100_000;
long wrong = p * q;            // multiplied as int first, overflows -> 1410065408
long right = (long) p * q;     // 10000000000
Comparator<Integer> safe = Integer::compare; // never (u, v) -> u - v for arbitrary ints
```

- `(lo + hi) / 2` overflow kar sakta hai, `lo + (hi - lo) / 2` likho.
- `Math.abs(Integer.MIN_VALUE)` negative hi rehta hai!
- Comparator mein `a - b` overflow karke galat order de sakta hai, `Integer.compare(a, b)` use karo.

### ConcurrentModificationException

Collection pe for-each chalate hue usi collection mein add/remove karoge toh fail-fast iterator `ConcurrentModificationException` phek deta hai.

```java
List<Integer> nums = new ArrayList<>(List.of(1, 2, 3, 4));
// for (Integer v : nums) if (v % 2 == 0) nums.remove(v);  // ConcurrentModificationException
nums.removeIf(v -> v % 2 == 0);                             // safe

Map<Character, Integer> cnt = new HashMap<>(Map.of('a', 0, 'b', 2));
cnt.entrySet().removeIf(e -> e.getValue() == 0);           // safe removal from a map

Iterator<Integer> it = nums.iterator();
while (it.hasNext()) if (it.next() > 2) it.remove();         // explicit iterator, also safe
```

::: interview
Approach batane ka standard flow: pehle brute force aur uski complexity bolo, phir bottleneck pinpoint karo ("inner loop sirf ek value dhoondh raha hai"), phir optimize ("HashMap se O(1) lookup, total O(n), space O(n)"). Code likhne se pehle interviewer se approach confirm karo.
:::

::: tutorial two-sum
#### Problem (apne words mein)
Ek integer array `nums` aur ek number `target` diya hai. Do **alag positions** dhoondo jinki values ka sum exactly `target` ho, aur un dono indices ko return karo. Guarantee hai ki exactly ek valid jodi hai, aur ek element ko khud ke saath nahi jod sakte.

Example: `nums = [3, 2, 4], target = 6` → `[1, 2]` (2 + 4 = 6). `[0, 0]` galat hai, 3 ko do baar use nahi kar sakte.

#### Brute force
Har pair `(i, j)` with `i < j` check karo: `nums[i] + nums[j] == target`? Do nested loops, O(n²) time, O(1) space. n = 10^4 pe lagbhag 5 × 10^7 comparisons, chal toh jaayega, lekin interviewer turant bolega "better karo".

Sort + two pointers bhi ek option hai (O(n log n)), lekin sort karte hi original indices kho jaate hain, toh `(value, index)` pairs sort karne padenge. Extra jhanjhat.

#### Optimal intuition
Pattern: **HashMap complement lookup**. Index `i` pe tumhe partner chahiye `need = target - nums[i]`. Sawaal bas itna hai: "kya `need` maine pehle dekha hai, aur kis index pe?" Ye "pehle dekha hai kya" wala sawaal HashMap O(1) mein answer karta hai. Toh inner loop ko ek `map.get()` se replace kar do. Map mein `value → index` store karo.

Order important hai: **pehle check, phir insert**. Isse element khud se pair nahi banta. Aur ek hi pass kaafi hai, kyunki jodi `(i, j)` mein jab hum `j` pe pahunchenge, `i` already map mein baitha hoga.

#### Dry run
`nums = [3, 2, 4], target = 6`

| i | nums[i] | need = 6 − nums[i] | need map mein? | map (step ke baad) |
|---|---|---|---|---|
| 0 | 3 | 3 | nahi (map khaali hai) | {3→0} |
| 1 | 2 | 4 | nahi | {3→0, 2→1} |
| 2 | 4 | 2 | haan, index 1 pe | return `[1, 2]` |

Dhyaan do: i = 0 pe need = 3 khud `nums[0]` hai, lekin abhi map mein nahi hai, isliye galat `[0, 0]` nahi bana.

#### Java code
```java
class Solution {
    public int[] twoSum(int[] nums, int target) {
        Map<Integer, Integer> indexOf = new HashMap<>(); // value -> index where we saw it
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i];
            Integer j = indexOf.get(need);
            if (j != null) {
                return new int[]{j, i};
            }
            indexOf.put(nums[i], i); // insert AFTER the check, so an element never pairs with itself
        }
        return new int[0]; // unreachable: the problem guarantees exactly one answer
    }
}
```

#### Complexity
Time: O(n) — ek pass, har step pe average O(1) `get`/`put`. Space: O(n) — worst case map mein n − 1 entries.

#### Common mistakes
- Pehle saare elements map mein daal dena aur phir bina `j != i` check ke search karna → `[3, 2, 4], 6` pe `[0, 0]` aa jaata hai.
- `int j = map.get(need);` likhna → key na ho toh null unbox hoke NullPointerException.
- Duplicates (`[3, 3], target 6`) se darna: one-pass mein ye apne aap handle hota hai, kyunki pehla 3 map mein hai jab dusra 3 aata hai.
- Indices ki jagah values return kar dena, ya array sort karke original indices bigaad dena.
:::

::: tutorial contains-duplicate
#### Problem (apne words mein)
Ek integer array diya hai. Batao ki kya koi bhi value kam se kam do baar aati hai. Aati hai toh `true`, sab values distinct hain toh `false`.

Example: `[1, 2, 3, 1]` → `true`; `[1, 2, 3, 4]` → `false`.

#### Brute force
Har pair compare karo: O(n²) time, O(1) space. n = 10^5 pe 5 × 10^9 comparisons, TLE pakka.

Thoda better: sort karo aur adjacent elements compare karo. O(n log n) time, extra space lagbhag nahi, lekin input array modify ho jaata hai.

#### Optimal intuition
Pattern: **HashSet seen-check**. Array ek baar scan karo aur har element ko "dekhe hue" set mein daalte jao. Agar koi element pehle se set mein hai, toh duplicate mil gaya, turant `true`.

Java trick: `set.add(x)` khud `boolean` return karta hai: naya element tha toh `true`, pehle se tha toh `false`. Toh check aur insert ek hi call mein ho jaata hai.

#### Dry run
`nums = [1, 2, 3, 1]`

| i | x | `seen.add(x)` | seen (step ke baad) | result |
|---|---|---|---|---|
| 0 | 1 | true | {1} | aage chalo |
| 1 | 2 | true | {1, 2} | aage chalo |
| 2 | 3 | true | {1, 2, 3} | aage chalo |
| 3 | 1 | **false** | {1, 2, 3} | return `true` |

#### Java code
```java
class Solution {
    public boolean containsDuplicate(int[] nums) {
        Set<Integer> seen = new HashSet<>();
        for (int x : nums) {
            if (!seen.add(x)) { // add() returns false when x is already in the set
                return true;
            }
        }
        return false;
    }
}
```

#### Complexity
Time: O(n) — ek pass, har `add` average O(1). Space: O(n) — worst case (sab distinct) saare elements set mein.

#### Common mistakes
- Set ki jagah `List.contains()` use karna. Woh O(n) hai, toh total phir se O(n²).
- `contains()` aur phir `add()`, do lookups. Galat nahi hai, lekin `add()` ka return value use karna cleaner hai.
- Early return bhool jaana aur poora array scan karke end mein `set.size() != nums.length` check karna. Sahi hai, lekin duplicate jaldi mil jaaye toh bhi poora kaam hota hai.
- Trade-off na batana: memory tight ho toh sort wala O(1)-space approach bolo, aur bata do ki input modify hoga.
:::

::: tutorial valid-anagram
#### Problem (apne words mein)
Do strings `s` aur `t` di hain (sirf lowercase English letters). Check karo ki kya `t` ko `s` ke letters rearrange karke banaya ja sakta hai, yaani dono mein har letter exactly utni hi baar aata ho.

Example: `s = "listen", t = "silent"` → `true`; `s = "rat", t = "car"` → `false`.

#### Brute force
Dono strings ke char arrays sort karo aur compare karo (`Arrays.equals`). Anagrams sort hoke same string ban jaate hain. Time O(n log n), space O(n) for char arrays. Kaam karta hai, lekin counting se O(n) mil sakta hai.

#### Optimal intuition
Pattern: **Frequency count** with `int[26]`. Letters sirf 26 hain, toh HashMap ki zaroorat nahi. `s` ke har letter pe `count[ch - 'a']++`, `t` ke har letter pe `--`. Anagram hai toh end mein saare counts zero.

Chhota sa smart trick: pehle lengths compare karo. Lengths equal hain, toh `t` process karte waqt agar koi count **negative** ho gaya, matlab `t` mein woh letter `s` se zyada hai, turant `false`. Aur agar koi count negative nahi hua, toh saare zero hi honge, kyunki counts ka total sum zero hai aur koi negative nahi hai. Isliye last mein alag se "sab zero hain?" check ki zaroorat nahi.

#### Dry run
`s = "tea", t = "eat"`

| Step | char | count (sirf non-zero) | negative? |
|---|---|---|---|
| s process | t, e, a | {a:1, e:1, t:1} | - |
| t[0] | e | {a:1, e:0, t:1} | nahi |
| t[1] | a | {a:0, e:0, t:1} | nahi |
| t[2] | t | {a:0, e:0, t:0} | nahi → return `true` |

`s = "rat", t = "car"` mein: s ke baad {a:1, r:1, t:1}. `t[0] = 'c'` pe count[c] = −1 → turant `false`.

#### Java code
```java
class Solution {
    public boolean isAnagram(String s, String t) {
        if (s.length() != t.length()) return false;
        int[] count = new int[26];
        for (int i = 0; i < s.length(); i++) {
            count[s.charAt(i) - 'a']++;
        }
        for (int i = 0; i < t.length(); i++) {
            // lengths are equal, so if any count dips below zero, t has an extra letter
            if (--count[t.charAt(i) - 'a'] < 0) return false;
        }
        return true;
    }
}
```

#### Complexity
Time: O(n) — dono strings ka ek-ek pass. Space: O(1) — 26 size ka fixed array, input size pe depend nahi karta.

#### Common mistakes
- Length check hata dena. Negative wala trick tabhi sahi hai jab lengths equal hon: `s = "ab", t = "a"` pe bina length check ke `true` aa jaayega.
- Uppercase ya Unicode input pe `ch - 'a'` negative ya 25 se bada index deta hai → ArrayIndexOutOfBounds. Follow-up "Unicode ho toh?" ka jawab: `HashMap<Integer, Integer>` on code points (`s.codePoints()`).
- Sorted char arrays ko `==` se compare karna (reference compare). `Arrays.equals()` ya `new String(arr).equals(...)` use karo.
:::

::: tutorial group-anagrams
#### Problem (apne words mein)
Strings ka ek array diya hai (lowercase letters). Jo strings ek dusre ke anagram hain unhe ek group mein daalo, aur saare groups return karo. Groups ka order ya group ke andar ka order matter nahi karta.

Example: `["eat", "tea", "tan", "ate", "nat", "bat"]` → `[["eat","tea","ate"], ["tan","nat"], ["bat"]]`.

#### Brute force
Har string ko baaki sab se `isAnagram` se compare karo aur visited mark karte jao. n strings, average length k: O(n² · k). n = 10^4 pe ye 10^8 × k, bahut slow.

#### Optimal intuition
Pattern: **Grouping by canonical key**. Har string ka ek aisa "fingerprint" banao jo saare anagrams ke liye same ho aur non-anagrams ke liye alag. Phir `HashMap<fingerprint, List<String>>` mein daal do, kaam khatam. Fingerprint ke do options:

1. **Sorted string**: `"eat"` → `"aet"`. Simple, cost O(k log k) per string.
2. **Count signature**: 26 counts ko string mein encode karo, jaise `"1#0#0#0#1#...#1#..."`. Cost O(k + 26) per string, lambi strings ke liye better.

```java nocheck
char[] chars = s.toCharArray();
Arrays.sort(chars);
String key = new String(chars);   // option 1: "eat" -> "aet"
```

Count signature mein `#` separator zaroori hai: bina separator ke counts `[1, 11]` aur `[11, 1]` dono `"111"` ban jaayenge, collision.

#### Dry run
Readability ke liye yahan sorted key dikha rahe hain. Count signature ke saath grouping bilkul same hoti hai.

| s | key | map (step ke baad) |
|---|---|---|
| eat | aet | {aet: [eat]} |
| tea | aet | {aet: [eat, tea]} |
| tan | ant | {aet: [eat, tea], ant: [tan]} |
| ate | aet | {aet: [eat, tea, ate], ant: [tan]} |
| nat | ant | {aet: [eat, tea, ate], ant: [tan, nat]} |
| bat | abt | {aet: [...], ant: [...], abt: [bat]} |

Answer = `map.values()` → 3 groups.

#### Java code
```java
class Solution {
    public List<List<String>> groupAnagrams(String[] strs) {
        Map<String, List<String>> groups = new HashMap<>();
        for (String s : strs) {
            groups.computeIfAbsent(signature(s), k -> new ArrayList<>()).add(s);
        }
        return new ArrayList<>(groups.values());
    }

    // "eat" -> "1#0#0#0#1#...": letter counts; '#' keeps multi-digit counts unambiguous
    private String signature(String s) {
        int[] count = new int[26];
        for (int i = 0; i < s.length(); i++) {
            count[s.charAt(i) - 'a']++;
        }
        StringBuilder sb = new StringBuilder();
        for (int c : count) {
            sb.append(c).append('#');
        }
        return sb.toString();
    }
}
```

#### Complexity
Time: O(n · k) — har string ke liye O(k) counting + O(26) key banana (sorted key ke saath O(n · k log k)). Space: O(n · k) — map saari strings aur unki keys rakhta hai.

#### Common mistakes
- `int[]` (count array) ko seedha key banana. Arrays ka `hashCode` identity based hai, toh har string apne alag group mein chali jaayegi.
- Count signature mein separator na lagana → alag counts same key bana dete hain.
- `return groups.values();` likhna. Woh `Collection` hai, `List` nahi, compile error. `new ArrayList<>(groups.values())` karo.
- Empty string `""` se ghabrana: uski key bhi valid hai (saare zero), toh woh apna group bana leti hai.
:::

::: tutorial top-k-frequent-elements
#### Problem (apne words mein)
Ek integer array aur ek number `k` diya hai. Woh `k` values return karo jo array mein sabse zyada baar aati hain. Answer unique hone ki guarantee hai, aur output kisi bhi order mein de sakte ho. Follow-up: O(n log n) se better karo.

Example: `nums = [1, 1, 1, 2, 2, 3], k = 2` → `[1, 2]`.

#### Brute force
HashMap se frequency count karo, phir distinct values ko frequency ke hisaab se descending sort karo aur pehle k le lo. Time O(n log n) (d distinct values ka sort). Thoda better: **min-heap of size k**, O(n log k), interview mein ye bhi acceptable hai, mention zaroor karna.

#### Optimal intuition
Pattern: **Bucket sort by frequency**. Key observation: kisi bhi element ki frequency 1 se n ke beech hi ho sakti hai (n = array length). Toh sort karne ki jagah ek list of buckets banao, size n + 1, jahan `buckets[f]` = un saari values ki list jinki frequency exactly f hai. Phir f = n se neeche ki taraf chalo aur k values utha lo.

Yahan frequency khud index ban gayi. Sorting ki zaroorat hi nahi padi, kyunki indices already sorted hain.

#### Dry run
`nums = [1, 1, 1, 2, 2, 3], k = 2`, n = 6

1. Count: `{1: 3, 2: 2, 3: 1}`
2. Buckets (index = frequency):

| f | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| buckets[f] | [] | [3] | [2] | [1] | [] | [] | [] |

3. f = 6, 5, 4 pe kuch nahi. f = 3 → `1` uthao (result = [1]). f = 2 → `2` uthao (result = [1, 2]). k pura, return `[1, 2]`.

#### Java code
```java
class Solution {
    public int[] topKFrequent(int[] nums, int k) {
        Map<Integer, Integer> freq = new HashMap<>();
        for (int x : nums) {
            freq.merge(x, 1, Integer::sum);
        }

        // buckets.get(f) = all values that appear exactly f times (f is between 1 and n)
        List<List<Integer>> buckets = new ArrayList<>();
        for (int i = 0; i <= nums.length; i++) {
            buckets.add(new ArrayList<>());
        }
        for (Map.Entry<Integer, Integer> e : freq.entrySet()) {
            buckets.get(e.getValue()).add(e.getKey());
        }

        int[] result = new int[k];
        int idx = 0;
        for (int f = nums.length; f >= 1 && idx < k; f--) {
            for (int value : buckets.get(f)) {
                result[idx++] = value;
                if (idx == k) return result;
            }
        }
        return result;
    }
}
```

#### Complexity
Time: O(n) — counting O(n), buckets bharna O(d) jahan d ≤ n, aur buckets walk O(n). Space: O(n) — map + buckets.

#### Common mistakes
- Buckets ka size n rakhna, n + 1 nahi. Jab saare elements same hon toh frequency = n, index n chahiye → IndexOutOfBounds.
- Low frequency se upar ki taraf walk karna → least frequent mil jaate hain.
- Heap approach mein saare elements ka max-heap banana (O(n log n)). Sahi tarika: size k ka **min-heap**, size k se badha toh `poll()`.
- `List<Integer>[] buckets = new List[n + 1]` likhna galat nahi hai, lekin generic array creation pe unchecked warning aati hai. `List<List<Integer>>` cleaner hai.
:::

::: tutorial product-of-array-except-self
#### Problem (apne words mein)
Ek integer array `nums` diya hai. Ek naya array banao jismein position `i` pe `nums` ke **baaki saare elements ka product** ho (sirf `nums[i]` ko chhod ke). Division use nahi karna, aur O(n) time chahiye. Har prefix/suffix product 32-bit int mein fit hone ki guarantee hai.

Example: `[1, 2, 3, 4]` → `[24, 12, 8, 6]`.

#### Brute force
Har `i` ke liye baaki saare elements multiply karo: O(n²).

Division wala shortcut: total product nikaalo aur har jagah `total / nums[i]`. Ek, problem mana karti hai. Do, zero aate hi toot jaata hai (zero se divide, aur ek zero ho toh baaki sab zero ban jaate hain).

#### Optimal intuition
Pattern: **Prefix & suffix products**. `answer[i]` = (i ke **left** wale saare elements ka product) × (i ke **right** wale saare elements ka product).

- Left products ek forward pass mein: running `prefix` rakho, pehle `answer[i] = prefix` likho, phir `prefix *= nums[i]`.
- Right products backward pass mein, lekin alag array nahi chahiye. Ek variable `suffix` rakho aur `answer[i] *= suffix` karte jao.

Isse extra space O(1) ho jaata hai (output array count nahi hota). Zero ka bhi koi special case nahi, sab apne aap sahi aata hai.

#### Dry run
`nums = [1, 2, 3, 4]`

Pass 1 (left → right), `answer[i]` = i ke left ka product:

| i | nums[i] | answer[i] = prefix | prefix (baad mein) |
|---|---|---|---|
| 0 | 1 | 1 | 1 |
| 1 | 2 | 1 | 2 |
| 2 | 3 | 2 | 6 |
| 3 | 4 | 6 | 24 |

Pass 2 (right → left), right ka product multiply:

| i | suffix (pehle) | answer[i] × suffix | suffix (baad mein) |
|---|---|---|---|
| 3 | 1 | 6 × 1 = 6 | 4 |
| 2 | 4 | 2 × 4 = 8 | 12 |
| 1 | 12 | 1 × 12 = 12 | 24 |
| 0 | 24 | 1 × 24 = 24 | 24 |

Answer: `[24, 12, 8, 6]`.

#### Java code
```java
class Solution {
    public int[] productExceptSelf(int[] nums) {
        int n = nums.length;
        int[] answer = new int[n];

        // pass 1: answer[i] = product of nums[0..i-1]
        int prefix = 1;
        for (int i = 0; i < n; i++) {
            answer[i] = prefix;
            prefix *= nums[i];
        }

        // pass 2: multiply in the product of nums[i+1..n-1]
        int suffix = 1;
        for (int i = n - 1; i >= 0; i--) {
            answer[i] *= suffix;
            suffix *= nums[i];
        }
        return answer;
    }
}
```

#### Complexity
Time: O(n) — do linear passes. Space: O(1) extra — sirf do variables (output array ko extra space nahi gina jaata).

#### Common mistakes
- Loop ke andar dono lines ka order ulta kar dena (`prefix *= nums[i]` pehle) → `answer[i]` mein `nums[i]` khud bhi multiply ho jaata hai.
- `prefix` ya `suffix` ko 0 se initialize karna → sab kuch zero.
- Division approach likh dena aur zeros pe fasna.
- Do alag arrays (`left[]`, `right[]`) banana galat nahi, lekin follow-up "O(1) extra space" mein yahi single-variable trick expected hai.
:::

::: tutorial longest-consecutive-sequence
#### Problem (apne words mein)
Ek unsorted integer array diya hai. Sabse lambi aisi sequence ki length batao jismein consecutive integers hon (x, x+1, x+2, ...). Ye numbers array mein kahin bhi, kisi bhi order mein ho sakte hain. O(n) time mein karna hai.

Example: `[100, 4, 200, 1, 3, 2]` → `4` (sequence 1, 2, 3, 4).

#### Brute force
Har element x ke liye x+1, x+2, ... array mein linear search se dhoondo: O(n²) ya worse.

Sort karke scan: O(n log n), duplicates skip karne padenge. Achha hai, lekin question O(n) maang raha hai.

#### Optimal intuition
Pattern: **HashSet sequence start**. Saare numbers HashSet mein daal do, ab "x+1 hai kya?" O(1) mein pata chalta hai.

Lekin har number se walk shuru kiya toh phir O(n²) (sequence 1..n mein 1 se n steps, 2 se n−1, ...). Trick: **walk sirf sequence ke start se karo**. x start tab hai jab `x - 1` set mein **nahi** hai. Agar `x - 1` hai, toh x kisi sequence ke beech mein hai, skip.

Ab har sequence exactly ek baar walk hoti hai (sirf uske start se), toh while loop ke saare steps milake bhi total O(n) hi hote hain.

#### Dry run
`set = {100, 4, 200, 1, 3, 2}` (HashSet ka iteration order alag ho sakta hai, result same rahega)

| x | x−1 set mein? | start? | walk | length | best |
|---|---|---|---|---|---|
| 100 | 99 nahi | haan | 100 (101 nahi) | 1 | 1 |
| 4 | 3 hai | nahi | - | - | 1 |
| 200 | 199 nahi | haan | 200 | 1 | 1 |
| 1 | 0 nahi | haan | 1, 2, 3, 4 (5 nahi) | 4 | 4 |
| 3 | 2 hai | nahi | - | - | 4 |
| 2 | 1 hai | nahi | - | - | 4 |

#### Java code
```java
class Solution {
    public int longestConsecutive(int[] nums) {
        Set<Integer> set = new HashSet<>();
        for (int x : nums) set.add(x);

        int best = 0;
        for (int x : set) {                    // iterate the set, so duplicates are never re-walked
            if (set.contains(x - 1)) continue; // x is not the start of a run
            int length = 1;
            while (set.contains(x + length)) {
                length++;
            }
            best = Math.max(best, length);
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — set banana O(n); har element while loop mein total ek hi baar check hota hai. Space: O(n) — HashSet.

#### Common mistakes
- Start check (`x - 1` absent) bhool jaana → har element se walk → O(n²), bade test pe TLE.
- Set ki jagah original array pe loop chalana. Agar sequence ka start bahut baar repeat hua (jaise `[1, 1, 1, ..., 2, 3, ..., n]`), toh har copy pe poori walk → phir se O(n²).
- Empty array pe 1 return karna. `best = 0` se start karo.
- Sort wala solution dena jab question ne explicitly O(n) maanga hai. Use as "brute/better" bolo, final nahi.
:::

::: tutorial maximum-subarray
#### Problem (apne words mein)
Ek integer array diya hai (negatives bhi ho sakte hain). Ek **non-empty contiguous** subarray dhoondo jiska sum sabse bada ho, aur woh sum return karo.

Example: `[-2, 1, -3, 4, -1, 2, 1, -5, 4]` → `6` (subarray `[4, -1, 2, 1]`).

#### Brute force
Har start `i` ke liye `j` aage badhao aur running sum rakho: O(n²). (Har subarray ka sum alag se nikaala toh O(n³).)

#### Optimal intuition
Pattern: **Kadane's algorithm**. Har index `i` pe socho: "jo best subarray **exactly i pe khatam** hota hai, uska sum kya hai?" Iske sirf do options hain:

1. Pichhle index pe khatam hone wala best subarray extend karo: `cur + nums[i]`.
2. Yahin se fresh start karo: `nums[i]`.

Jo bada ho woh lo: `cur = max(nums[i], cur + nums[i])`. Simple bhasha mein: pichhla running sum negative hai toh woh sirf boj hai, phenk do. Final answer = har index ke `cur` ka max.

Ye asal mein DP hai (`dp[i] = max(nums[i], dp[i-1] + nums[i])`), bas poora dp array rakhne ki jagah ek variable.

#### Dry run
`nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4]`, start: `cur = best = -2`

| i | nums[i] | cur = max(nums[i], cur + nums[i]) | best |
|---|---|---|---|
| 0 | -2 | -2 (init) | -2 |
| 1 | 1 | max(1, -1) = 1 | 1 |
| 2 | -3 | max(-3, -2) = -2 | 1 |
| 3 | 4 | max(4, 2) = 4 | 4 |
| 4 | -1 | max(-1, 3) = 3 | 4 |
| 5 | 2 | max(2, 5) = 5 | 5 |
| 6 | 1 | max(1, 6) = 6 | 6 |
| 7 | -5 | max(-5, 1) = 1 | 6 |
| 8 | 4 | max(4, 5) = 5 | 6 |

Answer: 6.

#### Java code
```java
class Solution {
    public int maxSubArray(int[] nums) {
        int cur = nums[0];  // best sum of a subarray that ends at the current index
        int best = nums[0]; // best sum seen anywhere so far
        for (int i = 1; i < nums.length; i++) {
            cur = Math.max(nums[i], cur + nums[i]); // extend the previous run, or start fresh at i
            best = Math.max(best, cur);
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1) — do variables.

#### Common mistakes
- `best = 0` se start karna. All-negative array `[-3, -1, -2]` pe answer −1 hai, lekin code 0 dega (empty subarray allowed nahi hai).
- Subarray (contiguous) ko subsequence samajh lena. Subsequence ho toh bas saare positives jod do, problem hi alag hai.
- Follow-up "subarray ke indices bhi do" pe atak jaana: jab fresh start ho tab `start = i` set karo, aur jab `best` update ho tab `(start, i)` save karo.
:::

::: tutorial best-time-to-buy-and-sell-stock
#### Problem (apne words mein)
`prices[i]` = din `i` pe stock ka price. Tumhe ek din khareedna hai aur **kisi baad wale din** bechna hai (sirf ek transaction). Maximum profit batao. Profit possible hi nahi hai toh 0.

Example: `[7, 1, 5, 3, 6, 4]` → `5` (din 1 pe 1 mein lo, din 4 pe 6 mein becho). `[7, 6, 4, 3, 1]` → `0`.

#### Brute force
Har buy day `i` aur har sell day `j > i` ka profit check karo: O(n²). n = 10^5 pe TLE.

#### Optimal intuition
Pattern: **Running minimum**. Har din khud se poocho: "agar main **aaj** bechun, toh best buy price kya hota?" Jawab: ab tak ka sabse kam price. Toh aaj ka best profit = `price - minSoFar`. Ek pass mein `minSoFar` update karte jao aur max profit track karo.

Ye Kadane ka hi cousin hai: max of `a[j] - a[i]` with `j > i`. Jab bhi "pehle wala chhota, baad wala bada" type difference maximize karna ho, running min socho.

#### Dry run
`prices = [7, 1, 5, 3, 6, 4]`

| day | price | minPrice (baad mein) | price − minPrice | maxProfit |
|---|---|---|---|---|
| 0 | 7 | 7 | 0 | 0 |
| 1 | 1 | 1 | 0 | 0 |
| 2 | 5 | 1 | 4 | 4 |
| 3 | 3 | 1 | 2 | 4 |
| 4 | 6 | 1 | 5 | 5 |
| 5 | 4 | 1 | 3 | 5 |

#### Java code
```java
class Solution {
    public int maxProfit(int[] prices) {
        int minPrice = Integer.MAX_VALUE; // cheapest buy price seen so far
        int maxProfit = 0;                // not trading at all gives 0
        for (int price : prices) {
            if (price < minPrice) {
                minPrice = price;         // a cheaper day to buy
            } else {
                maxProfit = Math.max(maxProfit, price - minPrice); // sell today
            }
        }
        return maxProfit;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1).

#### Common mistakes
- Global max − global min nikaal dena. Max, min se **pehle** aa sakta hai (`[7, 6, 4, 3, 1]` mein 7 − 1 = 6 galat hai, answer 0 hai).
- `maxProfit` ko negative se initialize karna ya negative profit return karna. Minimum answer 0 hai.
- Is problem ko "Stock II" (unlimited transactions) se mix karna. Wahan har positive daily difference jodna hota hai, yahan sirf ek transaction.
:::

::: tutorial majority-element
#### Problem (apne words mein)
Size n ka array diya hai jismein ek element **n/2 se zyada baar** aata hai (ye guaranteed hai). Woh element return karo. Follow-up: O(n) time aur O(1) space mein.

Example: `[2, 2, 1, 1, 1, 2, 2]` → `2` (7 mein se 4 baar).

#### Brute force
- HashMap se count karo, jiska count > n/2 woh answer: O(n) time, lekin O(n) space.
- Sort karo aur `nums[n/2]` return karo (majority hamesha beech wali position cover karega): O(n log n).
- Har element ka count nested loop se: O(n²).

#### Optimal intuition
Pattern: **Boyer-Moore voting**. Isko election ki tarah socho: ek `candidate` aur uska `count` rakho. Same element aaya toh count++, alag aaya toh count−− (ek majority vote aur ek opposing vote aapas mein cancel). Count 0 ho gaya toh agla element naya candidate.

Kyun kaam karta hai: har cancellation mein ek majority element aur ek non-majority element "mar" jaate hain. Majority element n/2 se zyada hai, toh baaki saare milke bhi uske saare votes cancel nahi kar sakte. End mein jo candidate bacha, wahi majority hai.

Dhyaan do: ye guarantee **tabhi** hai jab majority exist kare. Agar question mein guarantee nahi hai, toh doosre pass mein candidate ka count verify karo.

#### Dry run
`nums = [2, 2, 1, 1, 1, 2, 2]`

| i | x | count pehle 0? | candidate | count (baad mein) |
|---|---|---|---|---|
| 0 | 2 | haan → candidate = 2 | 2 | 1 |
| 1 | 2 | nahi | 2 | 2 |
| 2 | 1 | nahi | 2 | 1 |
| 3 | 1 | nahi | 2 | 0 |
| 4 | 1 | haan → candidate = 1 | 1 | 1 |
| 5 | 2 | nahi | 1 | 0 |
| 6 | 2 | haan → candidate = 2 | 2 | 1 |

Answer: 2.

#### Java code
```java
class Solution {
    public int majorityElement(int[] nums) {
        int candidate = 0;
        int count = 0;
        for (int x : nums) {
            if (count == 0) {
                candidate = x; // all earlier votes cancelled out, pick a new candidate
            }
            count += (x == candidate) ? 1 : -1;
        }
        return candidate; // correct because a majority (> n/2) is guaranteed to exist
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1) — do variables.

#### Common mistakes
- Final `count` ko majority element ki frequency samajhna. Woh sirf "bache hue votes" hain.
- Bina guarantee wale variant mein verify pass na karna. `[1, 2, 3]` pe algorithm 3 dega, jo majority nahi hai.
- Majority Element II (n/3 se zyada) mein ek hi candidate rakhna. Wahan 2 candidates aur 2 counts chahiye, plus verify pass.
:::

::: tutorial first-missing-positive
#### Problem (apne words mein)
Ek unsorted integer array diya hai (negatives, zero, duplicates sab ho sakte hain). Sabse **chhota positive integer** (1, 2, 3, ...) batao jo array mein nahi hai. O(n) time aur O(1) extra space mein karna hai.

Example: `[3, 4, -1, 1]` → `2`; `[1, 2, 0]` → `3`; `[7, 8, 9, 11, 12]` → `1`.

#### Brute force
- 1, 2, 3, ... har candidate ke liye poora array scan karo: O(n²).
- HashSet mein saare daalo, phir 1 se check karo: O(n) time, lekin O(n) space (follow-up fail).
- Sort karke scan: O(n log n).

#### Optimal intuition
Pattern: **Index as hash (cyclic placement)**.

Pehli key observation: size n ke array ka answer hamesha **[1, n+1]** mein hota hai. Best case mein array mein exactly 1..n sab hain, tab answer n+1. Warna 1..n mein se koi missing hai. Toh zero, negatives, aur n se bade numbers bekaar hain, unhe ignore karo.

Ab array ko hi HashSet bana do: value `v` (1 ≤ v ≤ n) ka "ghar" index `v − 1` hai. Har position `i` pe, jab tak `nums[i]` valid range mein hai aur apne ghar pe nahi baitha, use swap karke ghar bhejo. Swap se jo naya value `i` pe aaya, uske liye bhi yahi karo (isliye `while`, `if` nahi). Iske baad ek scan: pehla index `i` jahan `nums[i] != i + 1`, answer `i + 1`. Sab sahi hain toh `n + 1`.

While loop ke bawajood O(n) kyun? Har swap kam se kam ek value ko uske final ghar pe permanently bitha deta hai, toh total swaps ≤ n.

Duplicates ke liye condition `nums[nums[i] - 1] != nums[i]` hai: agar ghar pe already wahi value baithi hai, swap mat karo, warna infinite loop.

#### Dry run
`nums = [3, 4, -1, 1]`, n = 4

| step | i | nums (pehle) | action | nums (baad mein) |
|---|---|---|---|---|
| 1 | 0 | [3, 4, -1, 1] | 3 ka ghar index 2 → swap(0, 2) | [-1, 4, 3, 1] |
| 2 | 0 | [-1, 4, 3, 1] | -1 range ke bahar → i++ | same |
| 3 | 1 | [-1, 4, 3, 1] | 4 ka ghar index 3 → swap(1, 3) | [-1, 1, 3, 4] |
| 4 | 1 | [-1, 1, 3, 4] | 1 ka ghar index 0 → swap(1, 0) | [1, -1, 3, 4] |
| 5 | 1 | [1, -1, 3, 4] | -1 range ke bahar → i++ | same |
| 6 | 2 | [1, -1, 3, 4] | 3 already ghar pe → i++ | same |
| 7 | 3 | [1, -1, 3, 4] | 4 already ghar pe → done | same |

Scan: index 0 pe 1 (sahi), index 1 pe −1 ≠ 2 → answer **2**.

#### Java code
```java
class Solution {
    public int firstMissingPositive(int[] nums) {
        int n = nums.length;
        // Place every value v in [1, n] at index v - 1.
        for (int i = 0; i < n; i++) {
            while (nums[i] >= 1 && nums[i] <= n && nums[nums[i] - 1] != nums[i]) {
                int home = nums[i] - 1; // compute before swapping: nums[i] changes below
                int tmp = nums[home];
                nums[home] = nums[i];
                nums[i] = tmp;
            }
        }
        // The first index that does not hold its own value gives the answer.
        for (int i = 0; i < n; i++) {
            if (nums[i] != i + 1) return i + 1;
        }
        return n + 1;
    }
}
```

#### Complexity
Time: O(n) — total swaps ≤ n, plus do linear scans. Space: O(1) extra — input array hi HashSet ka kaam kar raha hai (input modify hota hai, interview mein ye bata do).

#### Common mistakes
- While condition `nums[i] != i + 1` rakhna. `[1, 1]` pe index 1 ka 1 ghar (index 0) pe jaata hai jahan already 1 hai, swap se kuch nahi badalta → infinite loop.
- Swap inline likhna (`nums[i] = nums[nums[i] - 1]` ...). `nums[i]` beech mein badal jaata hai toh doosra index galat calculate hota hai. `home` pehle nikaal lo.
- Range check ke pehle `nums[nums[i] - 1]` access karna → negative ya bade index pe ArrayIndexOutOfBounds. `&&` ka short-circuit order important hai.
- Last ka `return n + 1` bhool jaana (`[1, 2, 3]` ka answer 4 hai).
:::

::: tutorial spiral-matrix
#### Problem (apne words mein)
Ek m × n matrix diya hai. Saare elements **spiral order** mein return karo: top row left se right, phir right column upar se neeche, phir bottom row right se left, phir left column neeche se upar, aur phir andar wali layer pe yahi repeat.

Example: `[[1,2,3],[4,5,6],[7,8,9]]` → `[1, 2, 3, 6, 9, 8, 7, 4, 5]`.

#### Brute force
Direction simulation: ek `visited[][]` boolean matrix rakho, ek direction mein chalte jao, jab boundary ya visited cell aaye toh right turn le lo. Time O(m·n) hi hai, lekin O(m·n) extra space lagta hai aur turning logic mein bugs aasani se aate hain.

#### Optimal intuition
Pattern: **Matrix boundary walk**. Chaar boundaries rakho: `top`, `bottom`, `left`, `right`. Ek layer = chaar walks, aur har walk ke baad us side ki boundary ko ek step andar khiskao:

1. Top row: `left → right`, phir `top++`.
2. Right column: `top → bottom`, phir `right--`.
3. Bottom row: `right → left`, phir `bottom--`, **sirf agar `top <= bottom`**.
4. Left column: `bottom → top`, phir `left++`, **sirf agar `left <= right`**.

Tricky part yahi do checks hain. Jab andar sirf ek row ya ek column bachi ho, toh step 1 ya 2 usko already le chuka hota hai, aur bina check ke step 3 ya 4 wahi elements dobara add kar dete hain.

#### Dry run
`matrix = [[1,2,3,4],[5,6,7,8],[9,10,11,12]]` (3 × 4)

| walk | boundaries (pehle) | elements added | update |
|---|---|---|---|
| top row | t=0, b=2, l=0, r=3 | 1, 2, 3, 4 | top = 1 |
| right col | t=1, b=2, l=0, r=3 | 8, 12 | right = 2 |
| bottom row (1 ≤ 2 ✓) | t=1, b=2, l=0, r=2 | 11, 10, 9 | bottom = 1 |
| left col (0 ≤ 2 ✓) | t=1, b=1, l=0, r=2 | 5 | left = 1 |
| top row | t=1, b=1, l=1, r=2 | 6, 7 | top = 2 |
| right col | t=2, b=1, l=1, r=2 | (kuch nahi, t > b) | right = 1 |
| bottom row (2 ≤ 1 ✗) | - | skip | - |
| left col (1 ≤ 1 ✓) | t=2, b=1, l=1, r=1 | (kuch nahi, b < t) | left = 2 |

Loop khatam (top > bottom). Result: `[1, 2, 3, 4, 8, 12, 11, 10, 9, 5, 6, 7]`.

#### Java code
```java
class Solution {
    public List<Integer> spiralOrder(int[][] matrix) {
        List<Integer> result = new ArrayList<>();
        int top = 0, bottom = matrix.length - 1;
        int left = 0, right = matrix[0].length - 1;

        while (top <= bottom && left <= right) {
            for (int c = left; c <= right; c++) result.add(matrix[top][c]);   // top row, left -> right
            top++;
            for (int r = top; r <= bottom; r++) result.add(matrix[r][right]); // right column, top -> bottom
            right--;
            if (top <= bottom) {                                               // a bottom row still remains
                for (int c = right; c >= left; c--) result.add(matrix[bottom][c]);
                bottom--;
            }
            if (left <= right) {                                               // a left column still remains
                for (int r = bottom; r >= top; r--) result.add(matrix[r][left]);
                left++;
            }
        }
        return result;
    }
}
```

#### Complexity
Time: O(m · n) — har element exactly ek baar add hota hai. Space: O(1) extra — sirf chaar boundaries (output list ko nahi gina).

#### Common mistakes
- Bottom row aur left column walks se pehle `top <= bottom` / `left <= right` check bhool jaana → non-square matrix (jaise 3 × 4 ya ek single row) pe elements duplicate ho jaate hain.
- `matrix[r][c]` mein row aur column ulta likhna (`matrix[c][r]`), square matrix pe test pass ho jaata hai aur rectangle pe crash.
- Boundaries exclusive aur inclusive mix karna. Ek convention chuno (yahan sab inclusive) aur usi pe tike raho.
- Spiral Matrix II (1..n² se matrix bharna) mein bhi bilkul yahi template chalta hai, bas `add` ki jagah `matrix[..][..] = val++`.
:::

::: quiz
@q `Map<int[], Integer> map` mein `map.put(new int[]{1, 2}, 5)` ke baad `map.get(new int[]{1, 2})` kya return karega?
@options
- 5
- ClassCastException
- Compile error
- null
@answer 4
@explain Arrays `Object` ka default `equals()`/`hashCode()` use karte hain jo reference (identity) pe chalta hai. Naya array alag object hai, toh key match nahi hoti. Content-based key ke liye `Arrays.toString()`, `List<Integer>` ya record use karo.
:::

::: quiz
@q One-pass Two Sum mein current element ko HashMap mein complement **check karne ke baad** kyun daalte hain?
@options
- Taaki element khud ke saath pair na ban jaaye
- Taaki HashMap resize na ho
- Taaki duplicate values ignore ho jaayein
- Taaki output sorted order mein aaye
@answer 1
@explain Pehle daal diya toh `nums = [3, 2, 4], target = 6` mein 3 apna hi complement (3) map mein dhoond lega aur `[0, 0]` return hoga. Check pehle, insert baad mein.
:::

::: quiz
@q Kadane's algorithm mein `best = 0` se start karne par kaunsa input galat answer dega?
@options
- [1, 2, 3]
- [0, 0, 0]
- [5, -2, 5]
- [-3, -1, -2]
@answer 4
@explain All-negative array mein sahi answer −1 hai (non-empty subarray `[-1]`), lekin `best = 0` se start karoge toh 0 aayega. `cur` aur `best` dono `nums[0]` se initialize karo.
:::

::: quiz
@q Boyer-Moore voting ka final candidate bina verify kiye kab guaranteed sahi hota hai?
@options
- Jab koi element n/2 se zyada baar aata ho
- Hamesha
- Jab array sorted ho
- Jab saare elements distinct hon
@answer 1
@explain Algorithm majority ko tabhi bachata hai jab woh exist kare. Agar guarantee nahi hai (jaise `[1, 2, 3]`, jahan woh 3 dega), toh doosre pass mein candidate ka count check karna padta hai.
:::

::: quiz
@q Default JVM settings pe `Integer x = 1000, y = 1000; System.out.println(x == y);` kya print karega?
@options
- true
- false
- NullPointerException
- Compile error
@answer 2
@explain `Integer` sirf −128 se 127 tak ke objects cache karta hai. 1000 ke liye do alag objects bante hain, aur `==` reference compare karta hai. Wrapper types ke liye hamesha `equals()` use karo.
:::

::: quiz
@q Top K Frequent Elements ko bucket sort se O(n) mein karte waqt buckets ka size kya hona chahiye (n = nums.length)?
@options
- k
- n
- n + 1
- Distinct elements ki count
@answer 3
@explain Frequency 1 se n tak ho sakti hai (jab saare elements same hon toh frequency n). Frequency ko seedha index banana hai, toh index n tak chahiye, yaani size n + 1.
:::

::: quiz
@q First Missing Positive mein, size n ke array ka answer hamesha kis range mein hota hai?
@options
- [0, n]
- [1, n]
- [1, n + 1]
- [1, max(nums) + 1]
@answer 3
@explain Agar array mein exactly 1..n saare hain toh answer n + 1, warna 1..n mein se koi missing hai. Isliye sirf 1..n range ki values kaam ki hain, aur array ke indices 0..n−1 unke "ghar" ban sakte hain.
:::

::: quiz
@q Longest Consecutive Sequence ka HashSet solution O(n) kyun hai, jabki for loop ke andar while loop hai?
@options
- Kyunki HashSet ka har operation O(1) hai, bas itna kaafi hai
- Kyunki while loop sirf sequence ke start (jahan x − 1 set mein nahi) se chalta hai, toh har element total ek hi baar walk hota hai
- Kyunki HashSet elements ko sorted rakhta hai
- Kyunki while loop maximum 26 baar chalta hai
@answer 2
@explain Start check ke bina har element se walk hota aur sequence 1..n pe O(n²) lagta. Start check ki wajah se har sequence sirf ek baar walk hoti hai, toh saare walks ka total n steps.
:::

::: quiz
@q Question: "Words ki list di hai, unhe group karo jo ek dusre ke anagram hain." Kaunsa approach sabse natural hai?
@options
- Sliding window
- Sorted list pe two pointers
- HashMap with canonical key (sorted string ya 26-count signature)
- Binary search
@answer 3
@explain "Equivalent cheezon ko group karo" = grouping by canonical key. Har anagram ka fingerprint same hota hai, toh `HashMap<key, List<String>>` mein `computeIfAbsent` se group ho jaate hain.
:::

::: quiz
@q `for (Integer v : list) { if (v % 2 == 0) list.remove(v); }` ArrayList pe chalane se aam taur pe kya hota hai?
@options
- ConcurrentModificationException aata hai (kuch cases mein elements chupke se skip bhi ho jaate hain)
- Saare even numbers safely remove ho jaate hain
- Compile error aata hai
- Infinite loop ban jaata hai
@answer 1
@explain For-each ke peeche fail-fast iterator hai. Loop ke beech collection structurally modify karoge toh agle `next()` pe ConcurrentModificationException. Safe tarika: `list.removeIf(v -> v % 2 == 0)` ya `iterator.remove()`.
:::


<!-- ===== Practice set (hint + approach) ===== -->

::: practice valid-sudoku
@hint
Sirf filled cells check karne hain. Har row, har column aur har 3x3 box ke liye "kaunse digits dekh liye" track karo. Box ka number row aur column se kaise nikaaloge?
@approach
Teen lookup tables rakho: `rows[9][9]`, `cols[9][9]`, `boxes[9][9]` (boolean ya HashSet). Har filled cell (r, c) ke digit d ke liye box index `b = (r / 3) * 3 + c / 3`. Agar d pehle se `rows[r]`, `cols[c]` ya `boxes[b]` mein hai toh false, warna teeno mein mark karo. Solvable hona check nahi karna, sirf rules.

Time: O(81) = O(1). Space: O(1) (fixed 3 x 81 booleans).

```java
class Solution {
    public boolean isValidSudoku(char[][] board) {
        boolean[][] rows = new boolean[9][9], cols = new boolean[9][9], boxes = new boolean[9][9];
        for (int r = 0; r < 9; r++) {
            for (int c = 0; c < 9; c++) {
                char ch = board[r][c];
                if (ch == '.') continue;
                int d = ch - '1';                    // '1'..'9' -> 0..8
                int b = (r / 3) * 3 + c / 3;         // 3x3 box index 0..8
                if (rows[r][d] || cols[c][d] || boxes[b][d]) return false;
                rows[r][d] = cols[c][d] = boxes[b][d] = true;
            }
        }
        return true;
    }
}
```
:::

::: practice rotate-array
@hint
Pehle `k = k % n` karo. Ab socho: poore array ko ulta karne se last k elements kahan pahunchte hain?
@approach
Reverse trick: right rotation by k = (1) poora array reverse, (2) pehle k elements reverse, (3) baaki n - k reverse. Example [1,2,3,4,5], k = 2 → [5,4,3,2,1] → [4,5,3,2,1] → [4,5,1,2,3]. `k %= n` bhoole toh k > n pe index out of bounds. Extra array wala approach (`res[(i + k) % n] = nums[i]`) bhi O(n) hai par O(n) space leta hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public void rotate(int[] nums, int k) {
        int n = nums.length;
        k %= n;
        reverse(nums, 0, n - 1);
        reverse(nums, 0, k - 1);
        reverse(nums, k, n - 1);
    }

    private void reverse(int[] a, int i, int j) {
        while (i < j) {
            int t = a[i];
            a[i++] = a[j];
            a[j--] = t;
        }
    }
}
```
:::

::: practice set-matrix-zeroes
@hint
O(m + n) space mein do marker arrays se easy hai. O(1) ke liye: matrix ki pehli row aur pehla column hi marker ban sakte hain, bas unka apna state pehle bacha lo.
@approach
1. Do flags: kya pehli row mein koi 0 hai, kya pehle column mein koi 0 hai.
2. Inner matrix (i ≥ 1, j ≥ 1) mein 0 mile toh `matrix[i][0] = 0` aur `matrix[0][j] = 0` (row/col ko mark karo).
3. Inner cells ko markers dekh ke zero karo.
4. End mein flags ke hisaab se pehli row aur pehla column zero karo. Yeh order zaroori hai, pehle kiya toh markers bigad jaayenge.

Time: O(m * n). Space: O(1).

```java
class Solution {
    public void setZeroes(int[][] matrix) {
        int m = matrix.length, n = matrix[0].length;
        boolean firstRow = false, firstCol = false;
        for (int j = 0; j < n; j++) if (matrix[0][j] == 0) firstRow = true;
        for (int i = 0; i < m; i++) if (matrix[i][0] == 0) firstCol = true;
        for (int i = 1; i < m; i++)
            for (int j = 1; j < n; j++)
                if (matrix[i][j] == 0) { matrix[i][0] = 0; matrix[0][j] = 0; }   // use row 0 / col 0 as markers
        for (int i = 1; i < m; i++)
            for (int j = 1; j < n; j++)
                if (matrix[i][0] == 0 || matrix[0][j] == 0) matrix[i][j] = 0;
        if (firstRow) for (int j = 0; j < n; j++) matrix[0][j] = 0;
        if (firstCol) for (int i = 0; i < m; i++) matrix[i][0] = 0;
    }
}
```
:::

::: practice rotate-image
@hint
90 degree clockwise rotation ko do simple operations mein tod sakte ho jo dono in-place hote hain. Ek mein diagonal ka role hai.
@approach
Clockwise rotate = **transpose** (`matrix[i][j]` ↔ `matrix[j][i]`) + phir **har row reverse**. Transpose mein sirf `j > i` wale cells swap karo, warna har pair do baar swap hoke wapas original ban jaayega. Anticlockwise chahiye toh transpose + har column reverse (ya pehle rows reverse karke transpose).

Time: O(n^2). Space: O(1).

```java
class Solution {
    public void rotate(int[][] matrix) {
        int n = matrix.length;
        for (int i = 0; i < n; i++)
            for (int j = i + 1; j < n; j++) {       // upper triangle only
                int t = matrix[i][j];
                matrix[i][j] = matrix[j][i];
                matrix[j][i] = t;
            }
        for (int[] row : matrix)
            for (int l = 0, r = n - 1; l < r; l++, r--) {
                int t = row[l];
                row[l] = row[r];
                row[r] = t;
            }
    }
}
```
:::

::: practice next-permutation
@hint
Right se dekho. Jo suffix descending hai woh apni "last" permutation pe hai, usse bada nahi ho sakta. Toh pehla element kaunsa hai jise badalna padega?
@approach
1. Right se pehla index `i` dhoondho jahan `nums[i] < nums[i + 1]` (pivot). Isse right wala suffix descending hai.
2. Agar pivot mila: suffix mein right se pehla element `j` dhoondho jo `nums[i]` se bada ho, aur dono swap karo. (Suffix descending hai, toh yahi sabse chhota bada element hai.)
3. Suffix (`i + 1` se end) ko reverse karo taaki woh ascending (sabse chhota) ban jaaye.
4. Pivot na mile (poora array descending, jaise [3,2,1]) toh i = -1 rehta hai aur poora array reverse hoke sabse chhoti permutation ban jaata hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public void nextPermutation(int[] nums) {
        int n = nums.length, i = n - 2;
        while (i >= 0 && nums[i] >= nums[i + 1]) i--;      // pivot: first dip from the right
        if (i >= 0) {
            int j = n - 1;
            while (nums[j] <= nums[i]) j--;                // rightmost element bigger than pivot
            swap(nums, i, j);
        }
        for (int l = i + 1, r = n - 1; l < r; l++, r--) swap(nums, l, r);   // make suffix ascending
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i];
        a[i] = a[j];
        a[j] = t;
    }
}
```
:::

::: practice majority-element-ii
@hint
n/3 se zyada baar aane wale elements maximum kitne ho sakte hain? Boyer-Moore voting ko utne candidates ke saath chalao.
@approach
Aise elements max 2 ho sakte hain (teen hote toh total > n ho jaata). Do candidates aur do counters rakho:
- x kisi candidate ke barabar hai toh uska count++.
- Warna kisi candidate ka count 0 hai toh x ko wahan baitha do.
- Warna dono counts-- (teen alag elements ek saath "cancel").
Voting sirf candidates deta hai, guarantee nahi. Isliye doosre pass mein actual counts gin ke `> n / 3` verify karo.

Time: O(n). Space: O(1).

```java
class Solution {
    public List<Integer> majorityElement(int[] nums) {
        int c1 = 0, c2 = 1, cnt1 = 0, cnt2 = 0;   // two distinct dummy candidates
        for (int x : nums) {
            if (x == c1) cnt1++;
            else if (x == c2) cnt2++;
            else if (cnt1 == 0) { c1 = x; cnt1 = 1; }
            else if (cnt2 == 0) { c2 = x; cnt2 = 1; }
            else { cnt1--; cnt2--; }
        }
        cnt1 = 0;
        cnt2 = 0;
        for (int x : nums) {                       // verify the candidates
            if (x == c1) cnt1++;
            else if (x == c2) cnt2++;
        }
        List<Integer> res = new ArrayList<>();
        if (cnt1 > nums.length / 3) res.add(c1);
        if (cnt2 > nums.length / 3) res.add(c2);
        return res;
    }
}
```
:::

::: practice find-all-duplicates-in-an-array
@hint
Values 1 se n ke beech hain, matlab har value ek valid index ki taraf point karti hai. Kya array khud "seen" marker ban sakta hai bina extra memory ke?
@approach
Index as hash (sign marking): har value v ke liye index `|v| - 1` pe jao. Wahan number already negative hai toh v pehle dekh chuke ho, yani duplicate hai, answer mein daalo. Warna use negative karke mark kar do. `Math.abs` zaroori hai kyunki current value khud pehle negate ho chuki ho sakti hai. (Input modify hota hai. Interviewer bole toh end mein sab wapas positive kar do.)

Time: O(n). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public List<Integer> findDuplicates(int[] nums) {
        List<Integer> res = new ArrayList<>();
        for (int i = 0; i < nums.length; i++) {
            int idx = Math.abs(nums[i]) - 1;
            if (nums[idx] < 0) res.add(idx + 1);   // already marked: second occurrence
            else nums[idx] = -nums[idx];           // first occurrence: mark as seen
        }
        return res;
    }
}
```
:::

::: practice missing-number
@hint
0 se n tak ke saare numbers ka sum (ya XOR) tumhe pehle se pata hai. Array ka sum usse kitna kam hai?
@approach
Sum approach: expected = n * (n + 1) / 2, answer = expected - actual sum. Bade n pe overflow ho sakta hai (yahan n ≤ 10^4, safe).
XOR approach (overflow-free): `x ^ x = 0`, toh saare indexes 0..n aur saari values ko XOR karo. Jo number sirf ek baar aaya (missing wala) wahi bachega.
Sorting O(n log n) aur HashSet O(n) space lete hain, dono avoid ho sakte hain.

Time: O(n). Space: O(1).

```java
class Solution {
    public int missingNumber(int[] nums) {
        int xor = nums.length;                     // n itself is never an index
        for (int i = 0; i < nums.length; i++) xor ^= i ^ nums[i];
        return xor;
    }
}
```
:::

::: practice find-all-numbers-disappeared-in-an-array
@hint
Find All Duplicates wala sign marking trick yahan bhi chalega. Marking ke baad kaunse indexes "unmarked" bache honge?
@approach
Pass 1: har value v ke liye index `|v| - 1` ko negative kar do (agar pehle se negative hai toh chhod do). Pass 2: jo index i abhi bhi positive hai, uski value (i + 1) array mein kabhi aayi hi nahi, use answer mein daalo.

Time: O(n). Space: O(1) extra (output list count nahi hoti).

```java
class Solution {
    public List<Integer> findDisappearedNumbers(int[] nums) {
        for (int x : nums) {
            int idx = Math.abs(x) - 1;
            if (nums[idx] > 0) nums[idx] = -nums[idx];   // mark value idx + 1 as present
        }
        List<Integer> res = new ArrayList<>();
        for (int i = 0; i < nums.length; i++) if (nums[i] > 0) res.add(i + 1);
        return res;
    }
}
```
:::

::: practice ransom-note
@hint
Magazine ke har letter ka stock gin lo. Note likhte waqt stock kab kam pad jaayega?
@approach
`int[26]` count array: magazine ke har char pe ++. Phir ransomNote ke har char pe --, aur koi count negative hua toh false. Sirf lowercase letters hain isliye HashMap ki zaroorat nahi, array fast hai.

Time: O(m + n). Space: O(1) (26 ints).

```java
class Solution {
    public boolean canConstruct(String ransomNote, String magazine) {
        int[] cnt = new int[26];
        for (int i = 0; i < magazine.length(); i++) cnt[magazine.charAt(i) - 'a']++;
        for (int i = 0; i < ransomNote.length(); i++)
            if (--cnt[ransomNote.charAt(i) - 'a'] < 0) return false;
        return true;
    }
}
```
:::

::: practice happy-number
@hint
Process ya toh 1 pe pahunchega ya kisi loop mein phansega. Loop ko kaise pakdoge?
@approach
Next number = digits ke squares ka sum. Values jaldi chhoti ho jaati hain (10 digit number ka next ≤ 810), toh sequence ya 1 pe khatam hogi ya cycle banayegi. HashSet mein har value daalo; koi value dobara aaye toh cycle hai, false. Follow-up: O(1) space ke liye Floyd's slow/fast pointer (slow ek step, fast do step), wahi jo linked list cycle mein use hota hai.

Time: O(log n) per step, steps bounded hain. Space: O(k) set ke liye (Floyd se O(1)).

```java
class Solution {
    public boolean isHappy(int n) {
        Set<Integer> seen = new HashSet<>();
        while (n != 1 && seen.add(n)) n = next(n);   // add returns false on a repeat
        return n == 1;
    }

    private int next(int n) {
        int sum = 0;
        while (n > 0) {
            int d = n % 10;
            sum += d * d;
            n /= 10;
        }
        return sum;
    }
}
```
:::

::: practice sort-characters-by-frequency
@hint
Pehle har character ki frequency gino. Phir characters ko frequency ke hisaab se arrange karna hai, pura string sort karne ki zaroorat nahi.
@approach
Frequency count (`int[128]`, kyunki letters aur digits ASCII hain). Phir distinct characters ko frequency descending sort karo (max 62 distinct, toh yeh sort practically O(1) hai) aur har char ko utni baar append karo. General alphabet ke liye bucket sort: `bucket[f]` = woh chars jinki frequency f hai, phir f = n se 1 tak chalo (Top K Frequent jaisa).

Time: O(n). Space: O(n) output ke liye.

```java
class Solution {
    public String frequencySort(String s) {
        int[] freq = new int[128];
        for (char c : s.toCharArray()) freq[c]++;
        List<Character> chars = new ArrayList<>();
        for (char c = 0; c < 128; c++) if (freq[c] > 0) chars.add(c);
        chars.sort((a, b) -> Integer.compare(freq[b], freq[a]));   // most frequent first
        StringBuilder sb = new StringBuilder(s.length());
        for (char c : chars) sb.append(String.valueOf(c).repeat(freq[c]));
        return sb.toString();
    }
}
```
:::

::: practice 4sum-ii
@hint
Chaar loops O(n^4) hain. Chaar arrays ko do-do ke groups mein todo, Two Sum wali complement lookup yaad karo.
@approach
Meet in the middle: pehle nums1 aur nums2 ke saare pair sums ki frequency HashMap mein daalo (n^2 entries). Phir nums3 aur nums4 ke har pair (c, d) ke liye `-(c + d)` map mein dhoondho aur uski frequency answer mein jodo. Count chahiye, indexes nahi, isliye frequency store karna kaafi hai.

Time: O(n^2). Space: O(n^2).

```java
class Solution {
    public int fourSumCount(int[] nums1, int[] nums2, int[] nums3, int[] nums4) {
        Map<Integer, Integer> pairSum = new HashMap<>();
        for (int a : nums1) for (int b : nums2) pairSum.merge(a + b, 1, Integer::sum);
        int count = 0;
        for (int c : nums3) for (int d : nums4) count += pairSum.getOrDefault(-(c + d), 0);
        return count;
    }
}
```
:::

::: practice game-of-life
@hint
Saare cells ek saath update hone chahiye, toh naya state likhte waqt purana state kho nahi sakte. Ek int mein 0/1 ke alawa aur bits bhi hoti hain.
@approach
In-place state encoding: bit 0 = current state, bit 1 = next state. Pass 1: har cell ke 8 neighbours ka live count `board[nr][nc] & 1` se gino (sirf purana state padhte ho). Rules lagao: live cell with 2 ya 3 neighbours zinda rehta hai, dead cell with exactly 3 zinda hota hai. Next state 1 ho toh `board[r][c] |= 2`. Pass 2: har cell `>>= 1` karo, next state current ban jaata hai. Extra copy wala solution O(m * n) space leta hai.

Time: O(m * n). Space: O(1).

```java
class Solution {
    public void gameOfLife(int[][] board) {
        int m = board.length, n = board[0].length;
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                int live = 0;
                for (int dr = -1; dr <= 1; dr++)
                    for (int dc = -1; dc <= 1; dc++) {
                        if (dr == 0 && dc == 0) continue;
                        int nr = r + dr, nc = c + dc;
                        if (nr >= 0 && nr < m && nc >= 0 && nc < n) live += board[nr][nc] & 1;   // old state only
                    }
                boolean alive = (board[r][c] & 1) == 1;
                if ((alive && (live == 2 || live == 3)) || (!alive && live == 3)) board[r][c] |= 2;   // next state in bit 1
            }
        }
        for (int r = 0; r < m; r++)
            for (int c = 0; c < n; c++) board[r][c] >>= 1;
    }
}
```
:::

::: practice design-hashmap
@hint
Key ko ek bucket index mein convert karo (`key % size`). Do keys ek hi bucket mein aa gayi (collision) toh dono kahan rakhoge?
@approach
Separate chaining, bilkul Java ke `HashMap` jaisa: buckets ka array, har bucket ek linked list of (key, value) nodes. `put`: bucket mein key mili toh value update, warna naya node. `get`: bucket ki list scan. `remove`: list se node unlink. Prime bucket count (10007) keys ko achhe se spread karta hai. Keys sirf 0..10^6 hain toh `int[1000001]` (direct addressing) bhi chalega, lekin interviewer hashing internals dekhna chahta hai. Bonus discussion: load factor badhne pe resize (rehash) aur Java 8 ka treeify.

Time: O(1) average per operation (O(n / buckets) chain length). Space: O(buckets + entries).

```java
class MyHashMap {
    private static class Entry {
        final int key;
        int value;
        Entry next;

        Entry(int key, int value, Entry next) {
            this.key = key;
            this.value = value;
            this.next = next;
        }
    }

    private static final int SIZE = 10007;            // prime bucket count spreads keys well
    private final Entry[] buckets = new Entry[SIZE];

    public MyHashMap() {}

    private int index(int key) { return key % SIZE; } // keys are non-negative in this problem

    public void put(int key, int value) {
        int i = index(key);
        for (Entry e = buckets[i]; e != null; e = e.next) {
            if (e.key == key) { e.value = value; return; }
        }
        buckets[i] = new Entry(key, value, buckets[i]); // insert at the head of the chain
    }

    public int get(int key) {
        for (Entry e = buckets[index(key)]; e != null; e = e.next) {
            if (e.key == key) return e.value;
        }
        return -1;
    }

    public void remove(int key) {
        int i = index(key);
        Entry dummy = new Entry(-1, -1, buckets[i]);
        for (Entry prev = dummy; prev.next != null; prev = prev.next) {
            if (prev.next.key == key) { prev.next = prev.next.next; break; }
        }
        buckets[i] = dummy.next;
    }
}
```
:::

::: practice design-hashset
@hint
Design HashMap jaisa hi hai, bas value nahi store karni. Bucket kaise choose karoge aur collision kaise sambhaloge?
@approach
Fixed number of buckets (prime, jaise 10007), har bucket ek chhoti list. `add`: bucket mein nahi hai toh daalo. `remove`: bucket se hatao. `contains`: bucket scan. Java trap: `List<Integer>` pe `remove(key)` index hatayega, value nahi, isliye `remove(Integer.valueOf(key))`. Simplest alternative: keys ≤ 10^6 hain toh `boolean[1000001]` (direct addressing), O(1) guaranteed par memory fixed.

Time: O(1) average per operation. Space: O(buckets + keys).

```java
class MyHashSet {
    private static final int SIZE = 10007;
    private final List<List<Integer>> buckets = new ArrayList<>(SIZE);

    public MyHashSet() {
        for (int i = 0; i < SIZE; i++) buckets.add(new LinkedList<>());
    }

    private List<Integer> bucket(int key) { return buckets.get(key % SIZE); }

    public void add(int key) {
        List<Integer> b = bucket(key);
        if (!b.contains(key)) b.add(key);
    }

    public void remove(int key) {
        bucket(key).remove(Integer.valueOf(key));   // remove by value, not by index
    }

    public boolean contains(int key) {
        return bucket(key).contains(key);
    }
}
```
:::

::: practice intersection-of-two-arrays-ii
@hint
Common elements utni baar chahiye jitni baar dono mein common hain. Ek array ka "stock" gin lo, doosre se consume karo.
@approach
nums1 ki frequency map banao. nums2 ke har x ke liye count > 0 ho toh x answer mein daalo aur count-- karo. Follow-ups jo interviewer puchta hai: dono sorted hon toh two pointers (O(1) extra space); nums1 chhota ho toh map chhote wale ka banao; nums2 disk pe ho (memory mein na aaye) toh map nums1 ka rakho aur nums2 ko chunks mein stream karo.

Time: O(m + n). Space: O(min(m, n)) agar map chhote array ka banao.

```java
class Solution {
    public int[] intersect(int[] nums1, int[] nums2) {
        Map<Integer, Integer> count = new HashMap<>();
        for (int x : nums1) count.merge(x, 1, Integer::sum);
        List<Integer> res = new ArrayList<>();
        for (int x : nums2) {
            int c = count.getOrDefault(x, 0);
            if (c > 0) {
                res.add(x);
                count.put(x, c - 1);
            }
        }
        return res.stream().mapToInt(Integer::intValue).toArray();
    }
}
```
:::

::: practice number-of-good-pairs
@hint
Jab ek value tisri baar aati hai, toh woh kitne naye pairs banati hai? Pehle aaye hue same values ka count kaam aayega.
@approach
Left se chalo aur har value ka "ab tak ka count" rakho. Naya x aaya toh woh pehle ke saare same x ke saath ek ek pair banata hai, toh `pairs += seen[x]`, phir `seen[x]++`. Alternative: final count c ho toh us value ke c * (c - 1) / 2 pairs. Values ≤ 100 hain, toh HashMap ki jagah array.

Time: O(n). Space: O(1) (101 ints).

```java
class Solution {
    public int numIdenticalPairs(int[] nums) {
        int[] seen = new int[101];
        int pairs = 0;
        for (int x : nums) pairs += seen[x]++;   // pair x with every earlier x, then count it
        return pairs;
    }
}
```
:::

::: practice brick-wall
@hint
Line jitni zyada bricks ke **edges** (joints) se guzregi, utni kam bricks kategi. Har row mein edges kis position pe hain?
@approach
Har row mein brick widths ka running sum hi us row ke edge positions hain (last brick ka edge mat gino, woh wall ka border hai). HashMap mein har position pe kitni rows ka edge hai, woh gino. Jis position pe sabse zyada edges hain wahan line kheencho: kati hui bricks = rows - maxEdges. Koi edge na ho toh answer = rows.

Time: O(total bricks). Space: O(distinct edge positions).

```java
class Solution {
    public int leastBricks(List<List<Integer>> wall) {
        Map<Integer, Integer> edges = new HashMap<>();
        int best = 0;
        for (List<Integer> row : wall) {
            int pos = 0;
            for (int i = 0; i < row.size() - 1; i++) {   // skip the last brick: its edge is the wall border
                pos += row.get(i);
                best = Math.max(best, edges.merge(pos, 1, Integer::sum));
            }
        }
        return wall.size() - best;
    }
}
```
:::

::: practice longest-harmonious-subsequence
@hint
Subsequence hai, toh order matter nahi karta. Max - min exactly 1 matlab sirf do values allowed hain: x aur x + 1.
@approach
Frequency map banao. Har key x ke liye agar x + 1 bhi map mein hai toh candidate = freq[x] + freq[x + 1]. Sabka max answer hai. Dhyan do: sirf x wale elements (jaise [1,1,1]) valid nahi hain kyunki difference exactly 1 hona chahiye, isliye x + 1 present hona zaroori hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public int findLHS(int[] nums) {
        Map<Integer, Integer> freq = new HashMap<>();
        for (int x : nums) freq.merge(x, 1, Integer::sum);
        int best = 0;
        for (Map.Entry<Integer, Integer> e : freq.entrySet()) {
            Integer next = freq.get(e.getKey() + 1);
            if (next != null) best = Math.max(best, e.getValue() + next);
        }
        return best;
    }
}
```
:::

::: practice degree-of-an-array
@hint
Degree wale element ka shortest subarray uski pehli occurrence se aakhri occurrence tak hota hai. Har element ke liye kya kya track karoge?
@approach
Har value ke liye do cheezein: pehli occurrence ka index aur count. Ek hi pass mein: x ka count badhao aur current span `i - first[x] + 1` nikaalo. Count current degree se bada hai toh degree aur answer dono update karo; count degree ke barabar hai toh shorter span lo. (Doosra tareeka: first, last, count teen maps, phir max count wale elements mein min(last - first + 1).)

Time: O(n). Space: O(n).

```java
class Solution {
    public int findShortestSubArray(int[] nums) {
        Map<Integer, Integer> first = new HashMap<>(), count = new HashMap<>();
        int degree = 0, best = 0;
        for (int i = 0; i < nums.length; i++) {
            int x = nums[i];
            first.putIfAbsent(x, i);
            int c = count.merge(x, 1, Integer::sum);
            int len = i - first.get(x) + 1;
            if (c > degree || (c == degree && len < best)) {
                degree = c;
                best = len;
            }
        }
        return best;
    }
}
```
:::

::: practice find-the-difference-of-two-arrays
@hint
Duplicates ignore karne hain aur "isme hai, usme nahi" check karna hai. Kaunsa data structure dono kaam O(1) mein karta hai?
@approach
Dono arrays ke HashSet banao (duplicates apne aap hat jaate hain). Phir set1 ke woh elements jo set2 mein nahi, aur set2 ke woh jo set1 mein nahi. Java mein `new HashSet<>(s1)` pe `removeAll(s2)` bhi chalega, bas original set modify na ho isliye copy banao.

Time: O(m + n). Space: O(m + n).

```java
class Solution {
    public List<List<Integer>> findDifference(int[] nums1, int[] nums2) {
        Set<Integer> s1 = new HashSet<>(), s2 = new HashSet<>();
        for (int x : nums1) s1.add(x);
        for (int x : nums2) s2.add(x);
        List<Integer> only1 = new ArrayList<>(), only2 = new ArrayList<>();
        for (int x : s1) if (!s2.contains(x)) only1.add(x);
        for (int x : s2) if (!s1.contains(x)) only2.add(x);
        return Arrays.asList(only1, only2);
    }
}
```
:::

::: practice unique-number-of-occurrences
@hint
Pehle har value ki frequency nikaalo. Ab sawaal yeh hai: kya koi do frequencies same hain?
@approach
Frequency map banao (value → count). Phir saari counts ek HashSet mein daalo. Agar set ka size map ke size ke barabar hai toh saari counts unique hain, warna koi repeat hui. Yeh "frequency of frequencies" pattern hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public boolean uniqueOccurrences(int[] arr) {
        Map<Integer, Integer> freq = new HashMap<>();
        for (int x : arr) freq.merge(x, 1, Integer::sum);
        return new HashSet<>(freq.values()).size() == freq.size();
    }
}
```
:::

::: practice determine-if-two-strings-are-close
@hint
Dono operations kya **nahi** badal sakte? Swap se order badalta hai, aur doosre operation se do letters ki counts aapas mein exchange hoti hain. Naye letters kabhi nahi aate.
@approach
Operation 1 (swap) se koi bhi arrangement possible hai, toh order matter nahi karta. Operation 2 sirf existing letters ki frequencies ko aapas mein badalta hai. Toh close hone ki do conditions:
1. Dono strings mein **same set of letters** ho (koi letter ek mein ho aur doosre mein nahi, toh impossible).
2. Frequencies ka **multiset** same ho: dono ke `int[26]` sort karke compare karo.
Length alag ho toh turant false.

Time: O(n) (26 size ka sort constant hai). Space: O(1).

```java
class Solution {
    public boolean closeStrings(String word1, String word2) {
        if (word1.length() != word2.length()) return false;
        int[] f1 = new int[26], f2 = new int[26];
        for (char c : word1.toCharArray()) f1[c - 'a']++;
        for (char c : word2.toCharArray()) f2[c - 'a']++;
        for (int i = 0; i < 26; i++)
            if ((f1[i] == 0) != (f2[i] == 0)) return false;   // same set of letters
        Arrays.sort(f1);
        Arrays.sort(f2);
        return Arrays.equals(f1, f2);                          // same multiset of counts
    }
}
```
:::

::: practice equal-row-and-column-pairs
@hint
Har (row, column) pair ko element by element compare karna O(n^3) hai. Kya har row ko ek key bana ke HashMap mein rakh sakte ho?
@approach
Har row ko ek hashable key mein convert karo (jaise `Arrays.toString(row)`) aur map mein uski frequency gino (same rows repeat ho sakti hain). Phir har column ka array banao, usi tarah key banao aur map se frequency answer mein jodo. Yaad rahe: `int[]` ko seedha key nahi bana sakte, uska hashCode identity based hai.

Time: O(n^2). Space: O(n^2).

```java
class Solution {
    public int equalPairs(int[][] grid) {
        int n = grid.length;
        Map<String, Integer> rowCount = new HashMap<>();
        for (int[] row : grid) rowCount.merge(Arrays.toString(row), 1, Integer::sum);
        int pairs = 0;
        for (int c = 0; c < n; c++) {
            int[] col = new int[n];
            for (int r = 0; r < n; r++) col[r] = grid[r][c];
            pairs += rowCount.getOrDefault(Arrays.toString(col), 0);
        }
        return pairs;
    }
}
```
:::

::: practice pairs-of-songs-with-total-durations-divisible-by-60
@hint
(a + b) % 60 == 0 ke liye sirf a % 60 aur b % 60 matter karte hain. Two Sum jaisa socho, par remainders pe.
@approach
Har song ka remainder r = t % 60. Isse pair banane ke liye pehle wale songs ka remainder `(60 - r) % 60` hona chahiye (`% 60` isliye ki r = 0 ka partner bhi 0 hai, 60 nahi). Left se chalo: pehle `seen[(60 - r) % 60]` answer mein jodo, phir `seen[r]++`. Pehle count, phir add, taaki song khud se pair na bane.

Time: O(n). Space: O(1) (60 ints).

```java
class Solution {
    public int numPairsDivisibleBy60(int[] time) {
        int[] seen = new int[60];
        int pairs = 0;
        for (int t : time) {
            int r = t % 60;
            pairs += seen[(60 - r) % 60];   // earlier songs that complete this one
            seen[r]++;
        }
        return pairs;
    }
}
```
:::

::: practice count-number-of-bad-pairs
@hint
Bad pairs seedha ginna mushkil hai. Total pairs mein se good pairs ghata do. Good pair ki condition ko rearrange karke i aur j ko alag alag side pe le aao.
@approach
Good pair: `j - i == nums[j] - nums[i]` ⇔ `nums[i] - i == nums[j] - j`. Toh har index ki key `nums[i] - i` banao; same key wale saare pairs good hain. Left se chalo, `good += seen[key]`, phir `seen[key]++`. Answer = n * (n - 1) / 2 - good. n = 10^5 pe pairs ~5 * 10^9 hain, isliye `long` zaroori hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public long countBadPairs(int[] nums) {
        Map<Integer, Integer> seen = new HashMap<>();
        long good = 0;
        for (int i = 0; i < nums.length; i++) {
            int key = nums[i] - i;                 // equal keys form a good pair
            int c = seen.getOrDefault(key, 0);
            good += c;
            seen.put(key, c + 1);
        }
        long n = nums.length;
        return n * (n - 1) / 2 - good;
    }
}
```
:::

::: practice set-mismatch
@hint
1 se n tak har number ek baar aana chahiye tha. Count gino: kiska count 2 hai, kiska 0?
@approach
Size n + 1 ka count array, har value ka count. Phir 1 se n tak: count 2 wala duplicate, count 0 wala missing. Return [duplicate, missing], order ka dhyan rakho. O(1) space ke liye: sign marking (index `|v| - 1` already negative mila toh v duplicate; end mein jo index positive bacha woh missing) ya sum/sum-of-squares math.

Time: O(n). Space: O(n) (sign marking se O(1)).

```java
class Solution {
    public int[] findErrorNums(int[] nums) {
        int n = nums.length;
        int[] count = new int[n + 1];
        for (int x : nums) count[x]++;
        int dup = -1, missing = -1;
        for (int v = 1; v <= n; v++) {
            if (count[v] == 2) dup = v;
            else if (count[v] == 0) missing = v;
        }
        return new int[]{dup, missing};
    }
}
```
:::

::: practice summary-ranges
@hint
Array sorted aur unique hai. Ek range tab tak chalti hai jab tak agla number exactly +1 hai. Range ka start yaad rakho.
@approach
Pointer i se range shuru karo (start = i). Jab tak `nums[i + 1] == nums[i] + 1` hai, i aage badhao. Range khatam: start == i ho toh sirf "a", warna "a->b". Phir i++ karke agli range. `nums[i + 1] - nums[i] == 1` mat likhna: values -2^31 se 2^31 - 1 tak hain aur subtraction overflow kar sakta hai.

Time: O(n). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public List<String> summaryRanges(int[] nums) {
        List<String> res = new ArrayList<>();
        int i = 0, n = nums.length;
        while (i < n) {
            int start = i;
            while (i + 1 < n && nums[i + 1] == nums[i] + 1) i++;
            res.add(start == i ? String.valueOf(nums[start]) : nums[start] + "->" + nums[i]);
            i++;
        }
        return res;
    }
}
```
:::

::: practice diagonal-traverse
@hint
Ek hi diagonal ke saare cells mein `r + c` same hota hai. Diagonal number even hai ya odd, usse direction (upar ya neeche) decide hoti hai.
@approach
Diagonals d = 0 se m + n - 2 tak hain (d = r + c). Even d pe upar-right jaana hai: start row = min(d, m - 1), col = d - row, phir row--, col++ jab tak bounds mein. Odd d pe neeche-left: start col = min(d, n - 1), row = d - col, phir row++, col--. Boundary bounce ke if-else se kaafi clean hai aur bugs kam.

Time: O(m * n). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public int[] findDiagonalOrder(int[][] mat) {
        int m = mat.length, n = mat[0].length;
        int[] res = new int[m * n];
        int k = 0;
        for (int d = 0; d < m + n - 1; d++) {
            if (d % 2 == 0) {                          // moving up-right: row decreases
                int r = Math.min(d, m - 1), c = d - r;
                while (r >= 0 && c < n) res[k++] = mat[r--][c++];
            } else {                                   // moving down-left: row increases
                int c = Math.min(d, n - 1), r = d - c;
                while (c >= 0 && r < m) res[k++] = mat[r++][c--];
            }
        }
        return res;
    }
}
```
:::

::: practice rearrange-array-elements-by-sign
@hint
Positives aur negatives ka count barabar hai aur answer positive se shuru hota hai. Toh positives kin indexes pe jaayenge, aur negatives kin pe?
@approach
Positives even indexes (0, 2, 4...) pe aur negatives odd indexes (1, 3, 5...) pe jaayenge. Do write pointers rakho, `pos = 0` aur `neg = 1`. Input ko left se padho aur har element ko uske pointer pe likh ke pointer += 2. Left se padhne ki wajah se relative order apne aap preserve rehta hai.

Time: O(n). Space: O(n) output ke liye.

```java
class Solution {
    public int[] rearrangeArray(int[] nums) {
        int[] res = new int[nums.length];
        int pos = 0, neg = 1;
        for (int x : nums) {
            if (x > 0) { res[pos] = x; pos += 2; }
            else { res[neg] = x; neg += 2; }
        }
        return res;
    }
}
```
:::

::: practice maximum-sum-circular-subarray
@hint
Circular subarray do tarah ka ho sakta hai: normal (beech mein) ya wrap-around. Wrap-around wala subarray asal mein beech ka ek hissa **chhod** deta hai. Kaunsa hissa chhodna best hai?
@approach
Case 1 (no wrap): normal Kadane ka max subarray sum.
Case 2 (wrap): total sum - (minimum subarray sum). Beech ka sabse "bura" hissa hata do, bacha hua wrap-around subarray hai. Min subarray Kadane ko ulta chala ke milta hai.
Answer = max(case 1, case 2), ek special case ke saath: agar saare elements negative hain toh min subarray poora array hai aur case 2 empty subarray (sum 0) dega, jo allowed nahi. Isliye maxSum < 0 ho toh seedha maxSum return karo.

Time: O(n), ek hi pass. Space: O(1).

```java
class Solution {
    public int maxSubarraySumCircular(int[] nums) {
        int total = 0, curMax = 0, curMin = 0;
        int best = Integer.MIN_VALUE, worst = Integer.MAX_VALUE;
        for (int x : nums) {
            curMax = Math.max(curMax + x, x);
            best = Math.max(best, curMax);
            curMin = Math.min(curMin + x, x);
            worst = Math.min(worst, curMin);
            total += x;
        }
        return best < 0 ? best : Math.max(best, total - worst);   // all negative: no wrap possible
    }
}
```
:::

::: practice minimum-number-of-steps-to-make-two-strings-anagram
@hint
Dono strings ki length same hai. t mein kaunse characters "extra" hain jo s mein utne nahi hain? Har extra char ek replacement hai.
@approach
Ek `int[26]` diff array: s ke char pe ++, t ke char pe --. Jahan diff positive hai, wahan t mein woh char kam hai, aur utne hi chars t mein kahin aur extra honge. Har step ek extra char ko missing char mein badalta hai, toh answer = saare positive diffs ka sum (negatives ka sum bhi same niklega).

Time: O(n). Space: O(1).

```java
class Solution {
    public int minSteps(String s, String t) {
        int[] diff = new int[26];
        for (int i = 0; i < s.length(); i++) {
            diff[s.charAt(i) - 'a']++;
            diff[t.charAt(i) - 'a']--;
        }
        int steps = 0;
        for (int d : diff) if (d > 0) steps += d;
        return steps;
    }
}
```
:::

::: drill w-arr-pair-sum-exists
@problem
Ek array aur ek number `k` diya hai. Kya do **alag indices** wale elements hain jinka sum `k` hai? Pehle brute force likho, phir HashSet wala. Dono ka answer print karo.

| Input | Output |
|---|---|
| [8, 7, 2, 5, 3, 1], k = 10 | brute=true hash=true |
| [1, 2, 4], k = 8 | brute=false hash=false |
| [5, 5], k = 10 | brute=true hash=true |
@hint
Har `x` ke liye sawaal hai: kya `k - x` pehle dikh chuka hai?
@solution
**Brute force**: har pair `(i, j)` with `i < j` check karo, O(n²). **HashSet**: left se chalo; har `x` pe pehle check karo ki `k - x` set mein hai ya nahi, phir `x` ko set mein daalo. Set mein sirf pichhle elements hain, isliye ek element khud se pair nahi banata. Example 2 mein 4 + 4 = 8 hai, par ek hi 4 hai, toh answer false. Example 3 mein do alag 5 hain, toh true. Trap: pehle poora set bhar ke phir check karna. Tab `[1, 2, 4], k = 8` pe 4 khud se match hoke galat true dega.

```java run
import java.util.HashSet;
import java.util.Set;

public class Main {
    static boolean pairBrute(int[] a, int k) {
        for (int i = 0; i < a.length; i++)
            for (int j = i + 1; j < a.length; j++)
                if (a[i] + a[j] == k) return true;
        return false;
    }

    static boolean pairHash(int[] a, int k) {
        Set<Integer> seen = new HashSet<>();
        for (int x : a) {
            if (seen.contains(k - x)) return true; // check first, so x never pairs with itself
            seen.add(x);
        }
        return false;
    }

    public static void main(String[] args) {
        int[][] arrs = {{8, 7, 2, 5, 3, 1}, {1, 2, 4}, {5, 5}};
        int[] ks = {10, 8, 10};
        for (int t = 0; t < arrs.length; t++) {
            System.out.println("brute=" + pairBrute(arrs[t], ks[t]) + " hash=" + pairHash(arrs[t], ks[t]));
        }
    }
}
```

```output
brute=true hash=true
brute=false hash=false
brute=true hash=true
```

Time: brute O(n²), hash O(n) average. Space: brute O(1), hash O(n).
:::

::: drill w-arr-count-pairs-sum
@problem
Ek array aur `k` diya hai. Kitne index pairs `(i, j)` hain jinme `i < j` aur `a[i] + a[j] == k`? Same value alag indices pe ho toh alag pairs ginenge.

| Input | Output |
|---|---|
| [1, 5, 7, -1, 5], k = 6 | 3 |
| [1, 1, 1, 1], k = 2 | 6 |
| [10, 12, 10, 15, -1], k = 125 | 0 |
@hint
Pichhle drill jaisa, par set ki jagah map rakho: `k - x` ab tak **kitni baar** aaya?
@solution
**HashMap complement count**: left se chalo. Har `x` pe `count += freq[k - x]`, kyunki pichhle jitne bhi `k - x` hain, sab `x` ke saath ek-ek pair banate hain. Phir `freq[x]++`. Example 1: pairs (1,5), (1,5 doosra wala), (7,-1) = 3. Example 2: chaar 1 mein se koi bhi do = 4C2 = 6. Trap: pehle `freq[x]++` karke phir count karna. Tab `k = 2x` hone pe x khud se pair ban jaata hai. Count bade arrays mein `int` se bahar ja sakta hai (n²/2), toh `long` lo.

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static long countPairs(int[] a, int k) {
        Map<Integer, Integer> freq = new HashMap<>();
        long count = 0;
        for (int x : a) {
            count += freq.getOrDefault(k - x, 0); // every earlier (k - x) pairs with this x
            freq.merge(x, 1, Integer::sum);       // add x only after counting
        }
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countPairs(new int[]{1, 5, 7, -1, 5}, 6));
        System.out.println(countPairs(new int[]{1, 1, 1, 1}, 2));
        System.out.println(countPairs(new int[]{10, 12, 10, 15, -1}, 125));
    }
}
```

```output
3
6
0
```

Time: O(n) average. Space: O(n).
:::

::: drill w-matrix-transpose
@problem
Matrix ka **transpose** banao: row `i`, column `j` wala element row `j`, column `i` pe chala jaata hai.
1. Kisi bhi `n × m` matrix ke liye naya `m × n` matrix return karo.
2. Square `n × n` matrix ke liye **in place** karo.

| Input | Output |
|---|---|
| [[1,2,3],[4,5,6]] (2×3, new matrix) | [[1,4],[2,5],[3,6]] |
| [[1,2],[3,4]] (square, in place) | [[1,3],[2,4]] |
| [[1,2,3],[4,5,6],[7,8,9]] (in place) | [[1,4,7],[2,5,8],[3,6,9]] |
@hint
In place mein sirf diagonal ke upar wale cells (`j > i`) ko unke mirror `(j, i)` se swap karo.
@solution
Naya matrix: `res[j][i] = mat[i][j]`, size `m × n`. Non-square ke liye in place possible nahi (shape hi badal jaata hai). Square in place: diagonal ek mirror hai. Har `i` ke liye `j = i + 1` se loop chala ke `mat[i][j]` ↔ `mat[j][i]` swap karo. Trap: inner loop `j = 0` se chalana. Tab har pair do baar swap hoga (ek baar `(i,j)` pe, ek baar `(j,i)` pe) aur matrix wapas original ban jaayega. Rotate Image (LeetCode 48) isi transpose + row reverse se banta hai.

```java run
import java.util.Arrays;

public class Main {
    static int[][] transpose(int[][] mat) {
        int n = mat.length, m = mat[0].length;
        int[][] res = new int[m][n];
        for (int i = 0; i < n; i++)
            for (int j = 0; j < m; j++)
                res[j][i] = mat[i][j];
        return res;
    }

    static void transposeInPlace(int[][] mat) {
        int n = mat.length;
        for (int i = 0; i < n; i++) {
            for (int j = i + 1; j < n; j++) { // only above the diagonal, so each pair swaps once
                int t = mat[i][j];
                mat[i][j] = mat[j][i];
                mat[j][i] = t;
            }
        }
    }

    public static void main(String[] args) {
        System.out.println(Arrays.deepToString(transpose(new int[][]{{1, 2, 3}, {4, 5, 6}})));
        int[][] sq = {{1, 2}, {3, 4}};
        transposeInPlace(sq);
        System.out.println(Arrays.deepToString(sq));
        int[][] sq3 = {{1, 2, 3}, {4, 5, 6}, {7, 8, 9}};
        transposeInPlace(sq3);
        System.out.println(Arrays.deepToString(sq3));
    }
}
```

```output
[[1, 4], [2, 5], [3, 6]]
[[1, 3], [2, 4]]
[[1, 4, 7], [2, 5, 8], [3, 6, 9]]
```

Time: O(n·m). Space: O(n·m) new matrix ke liye, in place O(1).
:::

::: drill w-matrix-snake
@problem
Matrix ko **snake order** mein padho: row 0 left se right, row 1 right se left, row 2 phir left se right, aise hi. Saare elements ek list mein return karo.

| Input | Output |
|---|---|
| [[1,2,3],[4,5,6],[7,8,9]] | [1, 2, 3, 6, 5, 4, 7, 8, 9] |
| [[1,2],[3,4],[5,6]] | [1, 2, 4, 3, 5, 6] |
| [[5]] | [5] |
@hint
Row number even hai toh normal loop, odd hai toh ulta loop.
@solution
**Alternate row direction**: har row `i` pe agar `i % 2 == 0` toh `j = 0 → m-1`, warna `j = m-1 → 0`. Bas itna. Ye 2D traversal ki basic practice hai, Spiral Matrix aur Diagonal Traverse isi soch ka bada version hain. Trap: rows aur columns ka size mix karna. Non-square matrix pe `mat.length` rows hain, `mat[0].length` columns.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static List<Integer> snake(int[][] mat) {
        List<Integer> res = new ArrayList<>();
        int m = mat[0].length;
        for (int i = 0; i < mat.length; i++) {
            if (i % 2 == 0) {
                for (int j = 0; j < m; j++) res.add(mat[i][j]);      // left to right
            } else {
                for (int j = m - 1; j >= 0; j--) res.add(mat[i][j]); // right to left
            }
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(snake(new int[][]{{1, 2, 3}, {4, 5, 6}, {7, 8, 9}}));
        System.out.println(snake(new int[][]{{1, 2}, {3, 4}, {5, 6}}));
        System.out.println(snake(new int[][]{{5}}));
    }
}
```

```output
[1, 2, 3, 6, 5, 4, 7, 8, 9]
[1, 2, 4, 3, 5, 6]
[5]
```

Time: O(n·m). Space: O(1) extra (output list ko chhod ke).
:::

::: drill w-arr-leaders
@problem
Array ka ek element **leader** hai agar woh apne right ke **saare** elements se strictly bada ho. Last element hamesha leader hota hai. Saare leaders unke original left-to-right order mein return karo.

| Input | Output |
|---|---|
| [16, 17, 4, 3, 5, 2] | [17, 5, 2] |
| [1, 2, 3] | [3] |
| [5, 5, 3] | [5, 3] |
@hint
Left se har element ke liye right side dekhna O(n²) hai. Right se chalo aur "ab tak ka max" yaad rakho.
@solution
**Scan from the right**: `maxRight` rakho jo right side ka maximum hai. Right se chalte hue agar `a[i] > maxRight` toh `a[i]` leader hai, aur ab `maxRight = a[i]`. Leaders right-to-left order mein milte hain, isliye end mein list reverse karo. Example 3: right se 3 (leader), 5 > 3 (leader), pehla 5 > 5 nahi (strictly bada chahiye) → [5, 3]. Trap: `>=` likhna, tab equal values bhi leader ban jaayengi.

```java run
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class Main {
    static List<Integer> leaders(int[] a) {
        List<Integer> res = new ArrayList<>();
        int maxRight = Integer.MIN_VALUE;
        for (int i = a.length - 1; i >= 0; i--) {
            if (a[i] > maxRight) {       // strictly greater than everything to its right
                res.add(a[i]);
                maxRight = a[i];
            }
        }
        Collections.reverse(res);        // collected right-to-left
        return res;
    }

    public static void main(String[] args) {
        System.out.println(leaders(new int[]{16, 17, 4, 3, 5, 2}));
        System.out.println(leaders(new int[]{1, 2, 3}));
        System.out.println(leaders(new int[]{5, 5, 3}));
    }
}
```

```output
[17, 5, 2]
[3]
[5, 3]
```

Time: O(n). Space: O(1) extra (output ko chhod ke).
:::

::: drill w-arr-kadane-print
@problem
Maximum sum wala **contiguous subarray** dhoondo (kam se kam ek element), aur sum ke saath uska **start aur end index** (0-based) aur subarray bhi print karo. Ek se zyada answer hon toh jo algorithm pehle pakde woh chalega.

| Input | Output |
|---|---|
| [-2, 1, -3, 4, -1, 2, 1, -5, 4] | sum=6 start=3 end=6 subarray=[4, -1, 2, 1] |
| [5, -9, 6, -2, 3] | sum=7 start=2 end=4 subarray=[6, -2, 3] |
| [-3, -1, -2] | sum=-1 start=1 end=1 subarray=[-1] |
@hint
Kadane: running sum negative ho jaaye toh use phenk do aur agle index se naya subarray shuru karo. Naya start kahan se hoga, woh ek variable mein yaad rakho.
@solution
**Kadane with indices**: `cur` running sum hai, aur `s` current subarray ka start. Har `i` pe `cur += a[i]`. Agar `cur > best` toh `best = cur`, `start = s`, `end = i`. Phir agar `cur < 0` toh negative prefix kisi bhi aage wale subarray ka sum sirf ghatayega, isliye `cur = 0` aur `s = i + 1`. `best` ko `Integer.MIN_VALUE` se shuru karo aur reset se **pehle** update karo, tabhi all-negative array (example 3) mein bhi sabse bada single element mil jaata hai. Trap: `best = 0` se shuru karna, tab all-negative pe galat answer 0 aayega.

```java run
import java.util.Arrays;

public class Main {
    static void maxSubarray(int[] a) {
        int best = Integer.MIN_VALUE, cur = 0;
        int start = 0, end = 0, s = 0;
        for (int i = 0; i < a.length; i++) {
            cur += a[i];
            if (cur > best) {        // update before the reset, so all-negative arrays work
                best = cur;
                start = s;
                end = i;
            }
            if (cur < 0) {           // a negative prefix only hurts what comes next
                cur = 0;
                s = i + 1;
            }
        }
        System.out.println("sum=" + best + " start=" + start + " end=" + end
                + " subarray=" + Arrays.toString(Arrays.copyOfRange(a, start, end + 1)));
    }

    public static void main(String[] args) {
        maxSubarray(new int[]{-2, 1, -3, 4, -1, 2, 1, -5, 4});
        maxSubarray(new int[]{5, -9, 6, -2, 3});
        maxSubarray(new int[]{-3, -1, -2});
    }
}
```

```output
sum=6 start=3 end=6 subarray=[4, -1, 2, 1]
sum=7 start=2 end=4 subarray=[6, -2, 3]
sum=-1 start=1 end=1 subarray=[-1]
```

Time: O(n). Space: O(1).
:::

::: tutorial c-merge-sorted-no-extra-space
#### Problem (apne words mein)
Do sorted arrays `a` (size n) aur `b` (size m) diye hain. Inhe aise rearrange karo ki saare n + m elements milake sorted ho jaayein: sabse chhote n elements `a` mein (sorted), aur baaki m elements `b` mein (sorted). Condition: koi teesra array nahi, sirf O(1) extra space.

Example: `a = [1, 4, 8, 10]`, `b = [2, 3, 9]` → `a = [1, 2, 3, 4]`, `b = [8, 9, 10]`.

#### Brute force
Ek naya array `c` of size n + m lo, normal two-pointer merge karo, phir pehle n elements `a` mein aur baaki `b` mein copy karo. Time O(n + m), lekin space O(n + m). Yahi cheez question mana kar raha hai.

**Better (swap then sort)**: `a` ka sabse bada element `a` ke end pe hai aur `b` ka sabse chhota `b` ke start pe. `i = n - 1`, `j = 0` lo. Jab tak `a[i] > b[j]` hai, dono swap karo, `i--`, `j++`. Jaise hi `a[i] <= b[j]` hua, ruk jao, kyunki ab `a` ke saare elements `b` ke saare elements se chhote ya barabar hain. Lekin swaps ke baad dono arrays andar se unsorted ho sakte hain, toh dono ko sort karo. Time O(min(n, m) + n log n + m log m), space O(1). Kaam karta hai, lekin sort ka cost aata hai.

#### Optimal intuition
Pattern: **gap method** (shell sort ka idea). Dono arrays ko ek virtual array maano jiski length `len = n + m` hai: index `k < n` matlab `a[k]`, warna `b[k - n]`. Ek `gap` lo, shuru mein `ceil(len / 2)`. Har pass mein left pointer `l = 0` aur right `r = l + gap` ko saath-saath aage badhao, aur jahan bhi `value(l) > value(r)` ho, swap kar do. Pass ke baad `gap = ceil(gap / 2)`. Jab `gap = 1` wala pass ho jaaye, ruk jao.

Kyun kaam karta hai: bade gap pe door ke galat elements jaldi apni sahi taraf pahunch jaate hain. Gap ghatte-ghatte array "almost sorted" hota jaata hai, aur last `gap = 1` pass bubble sort ke ek pass jaisa hai jo bache hue adjacent galat pairs theek kar deta hai. Har pass O(n + m) hai aur gap har baar aadha hota hai, toh total O((n + m) log(n + m)), bina kisi extra array ke.

#### Dry run
`a = [1, 4, 8, 10]`, `b = [2, 3, 9]` → virtual array (index 0–3 = a, 4–6 = b): `[1, 4, 8, 10 | 2, 3, 9]`, len = 7.

| gap | Compare (l, r) | Swap? | Virtual array after pass |
|---|---|---|---|
| ceil(7/2) = 4 | (0,4) 1 vs 2 ok · (1,5) 4 vs 3 swap · (2,6) 8 vs 9 ok | 1 | [1, 3, 8, 10 \| 2, 4, 9] |
| ceil(4/2) = 2 | (0,2) ok · (1,3) ok · (2,4) 8 vs 2 swap · (3,5) 10 vs 4 swap · (4,6) 8 vs 9 ok | 2 | [1, 3, 2, 4 \| 8, 10, 9] |
| ceil(2/2) = 1 | (1,2) 3 vs 2 swap · (5,6) 10 vs 9 swap · baaki ok | 2 | [1, 2, 3, 4 \| 8, 9, 10] |

gap = 1 ho chuka, ruk jao. `a = [1, 2, 3, 4]`, `b = [8, 9, 10]`.

#### Java code
```java run
import java.util.Arrays;

public class Main {
    // Treat a and b as one virtual array of length n + m.
    static int get(int[] a, int[] b, int k) {
        return k < a.length ? a[k] : b[k - a.length];
    }

    static void set(int[] a, int[] b, int k, int val) {
        if (k < a.length) a[k] = val;
        else b[k - a.length] = val;
    }

    static void mergeGap(int[] a, int[] b) {
        int len = a.length + b.length;
        int gap = (len + 1) / 2;                 // ceil(len / 2)
        while (gap > 0) {
            for (int l = 0, r = gap; r < len; l++, r++) {
                int x = get(a, b, l), y = get(a, b, r);
                if (x > y) {                     // out of order across the gap: swap
                    set(a, b, l, y);
                    set(a, b, r, x);
                }
            }
            if (gap == 1) break;                 // the gap-1 pass was the last one
            gap = (gap + 1) / 2;                 // ceil(gap / 2)
        }
    }

    // The "better" approach: swap the big tail of a with the small head of b, then sort both.
    static void mergeSwapSort(int[] a, int[] b) {
        int i = a.length - 1, j = 0;
        while (i >= 0 && j < b.length && a[i] > b[j]) {
            int t = a[i]; a[i] = b[j]; b[j] = t;
            i--;
            j++;
        }
        Arrays.sort(a);
        Arrays.sort(b);
    }

    public static void main(String[] args) {
        int[][][] tests = {
            {{1, 4, 8, 10}, {2, 3, 9}},
            {{10, 12}, {5, 18, 20}},
            {{1, 2, 3}, {4, 5}},
        };
        for (int[][] t : tests) {
            int[] a = t[0].clone(), b = t[1].clone();
            mergeGap(a, b);
            System.out.println("gap:       a=" + Arrays.toString(a) + " b=" + Arrays.toString(b));
            int[] a2 = t[0].clone(), b2 = t[1].clone();
            mergeSwapSort(a2, b2);
            System.out.println("swap+sort: a=" + Arrays.toString(a2) + " b=" + Arrays.toString(b2));
        }
    }
}
```

```output
gap:       a=[1, 2, 3, 4] b=[8, 9, 10]
swap+sort: a=[1, 2, 3, 4] b=[8, 9, 10]
gap:       a=[5, 10] b=[12, 18, 20]
swap+sort: a=[5, 10] b=[12, 18, 20]
gap:       a=[1, 2, 3] b=[4, 5]
swap+sort: a=[1, 2, 3] b=[4, 5]
```

#### Complexity
Gap method: Time O((n + m) log(n + m)) — log(n + m) passes, har pass O(n + m). Space O(1).
Swap + sort: Time O(min(n, m) + n log n + m log m). Space O(1) (primitive `Arrays.sort` in place hai).

#### Common mistakes
- `gap = len / 2` (floor) lena. Odd length pe gap chhota pad jaata hai aur kuch pairs kabhi compare nahi hote, toh ceil hi lo: `(len + 1) / 2`.
- `gap == 1` pe break bhoolna. `ceil(1 / 2) = 1` hota hai, toh loop kabhi khatam nahi hoga.
- Virtual index mapping galat karna: `k >= n` hone pe `b[k - n]`, `b[k]` nahi. Ek `get`/`set` helper likh lo, teen alag cases (a-a, a-b, b-b) ke if-else se bachoge.
- Swap-then-sort mein loop condition mein `a[i] > b[j]` ke saath bounds check (`i >= 0`, `j < m`) bhoolna.
:::

::: tutorial c-minhash-lsh
#### Problem (apne words mein)
`n` documents diye hain. **Near-duplicate** pairs dhoondho: woh pairs jinki Jaccard similarity ek threshold (yahan 0.6) ya usse zyada hai. Document ka set = uske character 4-shingles (lower-case karke, spaces normalise karke, har 4 lagataar characters ka ek substring). Jaccard(A, B) = |A ∩ B| / |A ∪ B|.

Example: "Refunds are issued within **5** business days of approval" aur wahi line **7** ke saath: 50-50 shingles, 46 common, union 54 → Jaccard 46/54 = 0.85 → near-duplicate. "Orders ship daily from our Pune warehouse" ka in dono se Jaccard 0 hai.

#### Brute force
Har pair ke shingle sets ka exact Jaccard nikaalo: n(n−1)/2 pairs, har pair pe O(S) kaam (S = shingles per doc), toh O(n² · S). 6 docs = 15 pairs, chalega. 1 crore docs = ~5 × 10^13 pairs: kabhi khatam nahi hoga. Aur har doc ka poora shingle set memory mein rakhna bhi bhaari hai.

#### Optimal intuition
Do steps, dono hashing pe:

**1. MinHash: har doc ko ek chhoti signature mein dabao.** Ek hash function `h` lo jo shingles ko "random order" mein lagata hai. Doc ka MinHash = uske shingles mein se `min h(x)`. Jaadu: **P[minhash(A) == minhash(B)] = Jaccard(A, B)**, kyunki union mein jo shingle `h` ke hisaab se sabse chhota hai, woh dono sets mein ho (intersection mein) tabhi dono ka minimum same aata hai. Toh m alag hash functions lo, har doc ki m numbers ki signature banao, aur **estimate = kitni positions barabar hain / m**. Hash functions deterministic: `h_i(x) = (a_i · x + b_i) mod p`, p = 2^31 − 1 (prime), `a_i`, `b_i` ek fixed seed se. Shingle → number `String.hashCode()` se (Java spec mein fixed formula hai, toh har JVM pe same). Ab har doc S shingles ki jagah sirf m = 20 numbers.

**2. LSH banding: saare pairs compare hi mat karo.** Signature ko b bands mein todo, har band mein r rows (m = b × r). Har band ke liye ek HashMap: key = us band ki r values, value = docs. Jo do docs **kisi bhi ek band** mein same bucket mein gire, woh **candidate pair**. Similar docs ke kisi band ke saare r values match hone ke chances zyada hain; alag docs ke bahut kam. Probability ki candidate bane = `1 − (1 − s^r)^b`, jahan s = Jaccard: ek S-curve jiska mod lagbhag `(1/b)^(1/r)` pe hai. Hamare b = 10, r = 2 pe mod ≈ 0.32, toh 0.6 ke pairs lagbhag hamesha pakde jaate hain (s = 0.54 pe 0.97, s = 0.85 pe ~1.0), aur 0.26 wale pairs ka bhi ~50% chance hai.

**3. Verify.** Candidates ka exact Jaccard nikaalo aur threshold se filter karo: LSH sirf candidates deta hai, final decision exact check se. Pattern: **hashing for similarity (MinHash) + bucketing to avoid O(n²) (LSH)**.

Tuning: r badhao → curve right shift (kam false positives, zyada missed pairs); b badhao → left shift (kam miss, zyada candidates).

**Ye kahan dikhta hai:** RAG ingestion mein exact hash sirf exact copies pakadta hai; "policy v3 vs v4" jaise near-duplicates ke liye MinHash ya embedding similarity chahiye ([aie-09](#/topic/aie-09)). Embeddings wala dedupe (meaning pe) [aie-04](#/topic/aie-04) mein hai; MinHash shabd/characters ke overlap pe kaam karta hai, sasta hai, aur web crawl aur training-data dedupe mein bahut chalta hai.

#### Dry run
Chhote numbers pe MinHash ka funda. A = {2, 4, 6}, B = {2, 4, 9} (shingle ids). Exact Jaccard = |{2, 4}| / |{2, 4, 6, 9}| = 2/4 = 0.5. Chaar hash functions `h_i(x) = (i · x) mod 11`, i = 1..4:

| h | h(A) = h(2), h(4), h(6) | min A | h(B) = h(2), h(4), h(9) | min B | Match? |
|---|---|---|---|---|---|
| x mod 11 | 2, 4, 6 | 2 | 2, 4, 9 | 2 | haan (min common shingle 2 pe) |
| 2x mod 11 | 4, 8, 1 | 1 | 4, 8, 7 | 4 | nahi (A ka min shingle 6 se, jo B mein nahi) |
| 3x mod 11 | 6, 1, 7 | 1 | 6, 1, 5 | 1 | haan (shingle 4) |
| 4x mod 11 | 8, 5, 2 | 2 | 8, 5, 3 | 3 | nahi (A ka min shingle 6 se) |

Signatures A = [2, 1, 1, 2], B = [2, 4, 1, 3]. 2 of 4 match → estimate 0.5 = exact. (Asli mein estimate sirf average mein sahi hota hai; m jitna bada, error utna kam.)

Banding, b = 2, r = 2: band 0 = A [2, 1], B [2, 4] → alag bucket; band 1 = A [1, 2], B [1, 3] → alag. Toh A, B candidate **nahi** bane, jabki Jaccard 0.5 hai: ye LSH ka **false negative** hai. Isiliye neeche ke program mein m = 20 (10 bands × 2 rows) hai.

#### Java code
```java run
import java.util.*;

public class Main {
    static final long P = 2_147_483_647L;   // prime 2^31 - 1
    static final int K = 4;                  // shingle length in characters

    // Character k-shingles of a lower-cased, space-normalised text.
    static Set<String> shingles(String text) {
        String t = text.toLowerCase(Locale.ROOT).trim().replaceAll("\\s+", " ");
        Set<String> s = new TreeSet<>();
        for (int i = 0; i + K <= t.length(); i++) s.add(t.substring(i, i + K));
        return s;
    }

    static double jaccard(Set<String> x, Set<String> y) {
        int inter = 0;
        for (String s : x) if (y.contains(s)) inter++;
        int union = x.size() + y.size() - inter;
        return union == 0 ? 0 : (double) inter / union;
    }

    // Signature: for each hash function i, the minimum of (a[i] * x + b[i]) mod P over all shingles x.
    static long[] signature(Set<String> sh, long[] a, long[] b) {
        long[] sig = new long[a.length];
        Arrays.fill(sig, Long.MAX_VALUE);
        for (String s : sh) {
            long x = s.hashCode() & 0x7fffffffL;               // String.hashCode is fixed by the Java spec
            for (int i = 0; i < a.length; i++) sig[i] = Math.min(sig[i], (a[i] * x + b[i]) % P);
        }
        return sig;
    }

    static double estimate(long[] s1, long[] s2) {
        int same = 0;
        for (int i = 0; i < s1.length; i++) if (s1[i] == s2[i]) same++;
        return (double) same / s1.length;
    }

    // LSH banding: docs whose signatures agree on every row of at least one band become candidates.
    static Set<List<Integer>> candidates(long[][] sigs, int bands, int rows) {
        Set<List<Integer>> pairs = new TreeSet<>(Comparator.comparing((List<Integer> p) -> p.get(0)).thenComparing(p -> p.get(1)));
        for (int band = 0; band < bands; band++) {
            Map<String, List<Integer>> buckets = new HashMap<>();
            for (int d = 0; d < sigs.length; d++) {
                long[] part = Arrays.copyOfRange(sigs[d], band * rows, band * rows + rows);
                buckets.computeIfAbsent(Arrays.toString(part), x -> new ArrayList<>()).add(d);
            }
            for (List<Integer> docs : buckets.values())
                for (int i = 0; i < docs.size(); i++)
                    for (int j = i + 1; j < docs.size(); j++) pairs.add(List.of(docs.get(i), docs.get(j)));
        }
        return pairs;
    }

    public static void main(String[] args) {
        String[] docs = {
            "Refunds are issued within 5 business days of approval",
            "Refunds are issued within 7 business days of approval",
            "Refunds are usually issued within 5 business days after approval",
            "Orders ship daily from our Pune warehouse",
            "Orders ship from our Pune warehouse daily",
            "Refunds for cancelled orders are issued after approval",
        };
        int bands = 10, rows = 2, n = bands * rows;
        double threshold = 0.6;

        Random rnd = new Random(2026);                            // fixed seed: same hash functions every run
        long[] a = new long[n], b = new long[n];
        for (int i = 0; i < n; i++) { a[i] = 1 + rnd.nextInt(Integer.MAX_VALUE - 1); b[i] = rnd.nextInt(Integer.MAX_VALUE); }

        List<Set<String>> sh = new ArrayList<>();
        long[][] sigs = new long[docs.length][];
        for (int d = 0; d < docs.length; d++) { sh.add(shingles(docs[d])); sigs[d] = signature(sh.get(d), a, b); }

        System.out.println("brute force: " + docs.length * (docs.length - 1) / 2 + " pairs; exact Jaccard vs MinHash estimate:");
        for (int i = 0; i < docs.length; i++)
            for (int j = i + 1; j < docs.length; j++)
                System.out.printf(Locale.ROOT, "  d%d-d%d  exact %.2f  estimate %.2f%n", i, j,
                        jaccard(sh.get(i), sh.get(j)), estimate(sigs[i], sigs[j]));

        Set<List<Integer>> cand = candidates(sigs, bands, rows);
        System.out.println("LSH candidates (" + bands + " bands x " + rows + " rows): " + cand);
        for (List<Integer> p : cand) {
            double j = jaccard(sh.get(p.get(0)), sh.get(p.get(1)));
            System.out.printf(Locale.ROOT, "  verify d%d-d%d: exact %.2f -> %s%n", p.get(0), p.get(1), j,
                    j >= threshold ? "near-duplicate" : "false positive, dropped");
        }
    }
}
```

```output
brute force: 15 pairs; exact Jaccard vs MinHash estimate:
  d0-d1  exact 0.85  estimate 0.75
  d0-d2  exact 0.63  estimate 0.60
  d0-d3  exact 0.00  estimate 0.00
  d0-d4  exact 0.00  estimate 0.00
  d0-d5  exact 0.26  estimate 0.35
  d1-d2  exact 0.54  estimate 0.40
  d1-d3  exact 0.00  estimate 0.00
  d1-d4  exact 0.00  estimate 0.00
  d1-d5  exact 0.26  estimate 0.40
  d2-d3  exact 0.00  estimate 0.00
  d2-d4  exact 0.00  estimate 0.00
  d2-d5  exact 0.29  estimate 0.20
  d3-d4  exact 0.77  estimate 0.65
  d3-d5  exact 0.05  estimate 0.00
  d4-d5  exact 0.05  estimate 0.00
LSH candidates (10 bands x 2 rows): [[0, 1], [0, 2], [1, 2], [1, 5], [3, 4]]
  verify d0-d1: exact 0.85 -> near-duplicate
  verify d0-d2: exact 0.63 -> near-duplicate
  verify d1-d2: exact 0.54 -> false positive, dropped
  verify d1-d5: exact 0.26 -> false positive, dropped
  verify d3-d4: exact 0.77 -> near-duplicate
```

Output padho:
- Estimates exact ke kareeb hain par barabar nahi: 20 hash functions pe estimate 0.05 ke steps mein hi aa sakta hai, aur error ~±0.1 normal hai (d0-d1: 0.85 vs 0.75). Zyada hash functions → kam error, zyada kaam.
- LSH ne 15 mein se sirf 5 pairs candidate banaye; brute force ko saare 15 exact check karne pade. Bade n pe yahi O(n²) se bachaav hai.
- d1-d2 (0.54) aur d1-d5 (0.26) candidate bane par verify mein gire: banding ke **false positives**, isliye verify step zaroori hai. d0-d5 ka Jaccard bhi 0.26 hai par woh candidate nahi bana: same similarity, ~50% chance, alag kismat.
- Sahi near-duplicates: d0-d1 (sirf 5 vs 7), d0-d2 (0.63), aur d3-d4 (same shabd, alag order; shingles ka zyada hissa common).

#### Complexity
n docs, S shingles per doc, m = b × r hash functions. Signatures: O(n · S · m). Banding: O(n · m) hashing + candidates ki ginti C. Verify: O(C · S). Total roughly O(n · S · m + C · S) instead of O(n² · S), jab tak buckets bahut bade na hon (ek bucket mein t docs = t² pairs, jaise saare docs ek boilerplate share karein). Space: O(n · m) signatures + buckets.

#### Common mistakes
- Estimate ko final answer maan lena. MinHash ek probabilistic estimate hai aur LSH false positives deta hai: candidates ko hamesha exact Jaccard (ya doosre check) se verify karo.
- Hash functions har run pe random seed se banana, ya `HashMap`/`Object.hashCode` jaisi cheez pe depend karna jo run-to-run badalti hai: signatures purane index se match hi nahi karengi. Seed fix karo aur `a`, `b` store karo.
- `(a · x + b) mod p` `int` mein karna: `a · x` overflow ho jaata hai aur negative numbers aate hain. `long` mein karo, aur x ko non-negative rakho (`& 0x7fffffff`).
- Band ki key mein band ka number na rakhna, ya saare bands ek hi HashMap mein daalna: band 0 ke [5, 9] aur band 3 ke [5, 9] galti se ek bucket mein aa jaate hain. Har band ka alag map (ya key mein band index).
- Shingles se pehle text normalise na karna (case, extra spaces): "Refunds  are" aur "refunds are" alag shingles ban jaate hain.
:::
