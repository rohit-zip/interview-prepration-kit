# Binary Search

Two Pointers aur Sliding Window mein tumne O(n²) ko O(n) banaya. Binary search usse bhi ek level upar le jaata hai: har step pe search space **aadha** ho jaata hai. 10^9 size ka space ho toh bhi sirf ~30 steps. Lekin is topic ki asli taakat "sorted array mein element dhoondo" nahi hai, woh toh warm-up hai. Asli funda ye hai:

> Binary search ka simple funda: jahan bhi ek yes/no sawaal kisi point ke baad flip ho jaata hai (no, no, no, yes, yes, yes), wahan woh flip point log time mein mil jaata hai. Sorted array sirf ek example hai. Speed, capacity, days, distance, kuch bhi ho sakta hai.

Binary search ka idea 2 minute ka hai, lekin bug-free code likhna mushkil hai: off-by-one, infinite loop, overflow, teeno yahin milte hain. Isliye hum **ek hi template** pakdenge, uska loop invariant samjhenge, aur lower bound, rotated array, peak, "binary search on answer", sab usi se nikaalenge.

## log n ka hisaab: itna fast kyun?

Har step pe range aadhi: n → n/2 → n/4 → ... → 1. Kitne steps? Jitni baar n ko 2 se divide kar sako, yaani log₂(n).

| Range size | Steps (≈ log₂) |
|---|---|
| 10^3 | 10 |
| 10^6 | 20 |
| 10^9 | 30 |
| 10^18 | 60 |

Ye table yaad rakhne layak hai, kyunki "binary search on answer" mein har step pe hum O(n) ka kaam karenge. Range 10^9 aur n = 10^5 ho toh bhi total 30 × 10^5 = 3 × 10^6 operations: bilkul aaram se pass.

## Asli idea: sorted array nahi, monotonic predicate

**Predicate** matlab ek function `P(x)` jo true/false deta hai. **Monotonic** matlab search space pe left se right jaate hue answers kuch aise dikhte hain:

```
x:     0  1  2  3  4  5  6  7
P(x):  F  F  F  F  T  T  T  T
                   ^ boundary: pehla T
```

Ek baar T hua toh aage T hi rahega. Binary search bas is boundary ko dhoondhta hai. Kyun kaam karta hai? Mid pe `P(mid)` check karo:

- **T mila**: boundary mid pe hai ya uske left mein (mid ke right mein toh sab T hi hai).
- **F mila**: boundary strictly mid ke right mein hai (mid aur uske left mein sab F hai).

Ek check, aur aadha space gayab. Ab dekho kitni alag-alag cheezein isi shakal ki hain:

| Search space | Predicate `P(x)` | Pehla T kya hai |
|---|---|---|
| Sorted array ke index `i` | `a[i] >= target` | target ki first position / insert position |
| Versions `1..n` | `isBadVersion(v)` | pehla kharab version |
| Koko ki speed `k = 1..max` | "speed k se h ghante mein khatam ho jaayega?" | minimum speed |
| Rotated sorted array ke index `i` | `a[i] <= a[n-1]` | minimum element ki position |
| Integers `m = 0..x` | `m * m > x` | floor(√x) + 1 |

Dhyaan do: "sorted array" bas woh special case hai jahan `a[i] >= target` monotonic ban jaata hai *kyunki* array sorted hai. Search space array ke indices ho sakte hain, ya numbers ki ek range (speed, capacity, days) jo array mein kahin likhi bhi nahi hai. Rotated array sorted nahi hai, phir bhi uspe ek monotonic predicate mil jaata hai.

::: tip
Binary search code likhne se pehle ek line bolo: "Mera search space ___ hai, aur predicate ___ hai jo F F F T T T jaisa dikhta hai." Ye line ban gayi toh code 2 minute ka hai. Nahi ban rahi, toh ya binary search nahi lagega, ya predicate abhi theek se define nahi hua.
:::

## Ek template jo hamesha chale: "first true"

Ye is chapter ka primary template hai. Isko samajh liya toh baaki sab iske variations hain.

```java
class FirstTrueTemplate {
    // Smallest x in [lo, hi) with pred(x) == true, or hi if there is none.
    // pred must be monotonic on [lo, hi): F F ... F T T ... T
    int firstTrue(int lo, int hi, IntPredicate pred) {
        while (lo < hi) {                      // [lo, hi) is the "unknown" zone
            int mid = lo + (hi - lo) / 2;      // lo <= mid < hi, always
            if (pred.test(mid)) hi = mid;      // mid is T: answer is mid or to its left
            else lo = mid + 1;                 // mid is F: answer is strictly to its right
        }
        return lo;                             // lo == hi == first T (or the original hi)
    }
}
```

### Invariant: teen zones

Is code ki correctness ek invariant pe tiki hai. Har iteration ke shuru mein search space teen hisson mein bata hota hai:

```
   ... lo-1 | lo  ...........  hi-1 | hi ...
   F  F  F  |  ?   ?   ?   ?   ?    | T  T  T
 (sab F pakka)   (unknown zone)       (sab T pakka, ya hi = end)
```

> **Invariant:** `lo` se pehle wala har x F hai. `hi` aur uske baad wala har x T hai (ya `hi` original end hai, jise hum "T maan lete hain"). Sirf `[lo, hi)` unknown hai.

- **Shuru mein:** `lo` = start, `hi` = end (past-the-end). Dono pakke zones khaali hain, invariant apne aap sach hai.
- **`P(mid)` T:** mid aur uske right mein sab T, toh `hi = mid`. **`P(mid)` F:** mid aur uske left mein sab F, toh `lo = mid + 1`. Dono moves invariant bachaate hain.
- **Progress:** `lo <= mid < hi`, toh dono moves unknown zone ko kam se kam 1 se chhota karte hain. Loop pakka khatam hoga.
- **Khatam hone pe:** `lo == hi`, unknown zone khaali. Left mein sab F, `lo` se sab T. `lo` hi boundary hai.

Edge cases free mein: sab F hon toh original `hi` return hota hai ("koi T nahi"), sab T hon toh start. Aur **`hi` khud kabhi evaluate nahi hota** (`mid < hi`), isliye `hi = n` (array ke bahar) rakhna safe hai.

### Chhota dry run

`a = [1, 3, 3, 5, 8]`, target 3, predicate `a[i] >= 3` → `F T T T T`. Pehla T index 1 pe hona chahiye.

| lo | hi | mid | a[mid] | P(mid) | action |
|---|---|---|---|---|---|
| 0 | 5 | 2 | 3 | T | hi = 2 |
| 0 | 2 | 1 | 3 | T | hi = 1 |
| 0 | 1 | 0 | 1 | F | lo = 1 |
| 1 | 1 | – | – | – | loop khatam, return 1 |

Ek sawaal jo sabke mann mein aata hai: index 2 pe T mila tha, wahi ruk kyun nahi gaye? Kyunki humein **pehla** T chahiye. Mid T hai, lekin shayad uske left mein aur T hon. Isliye `hi = mid` karke mid ko candidate ki tarah range mein rakhte hain (phenkte nahi), aur loop ko aage chalne dete hain.

### Exact match ke liye 3-way variant

Jab sirf "target hai ya nahi" poochha ho (distinct elements, koi bhi index chalega), toh ye classic version bhi theek hai:

```java
class ExactSearch {
    int indexOf(int[] a, int target) {
        int lo = 0, hi = a.length - 1;         // CLOSED range [lo, hi]
        while (lo <= hi) {                     // a 1-element range still needs a check
            int mid = lo + (hi - lo) / 2;
            if (a[mid] == target) return mid;
            if (a[mid] < target) lo = mid + 1;
            else hi = mid - 1;
        }
        return -1;
    }
}
```

Invariant: "target hai toh closed range `[lo, hi]` mein hai". Dono branches mid ko bahar kar deti hain, toh range hamesha chhoti hoti hai. Lekin first/last occurrence, insert position, "smallest x such that ..." jaise **boundary** sawaalon ke liye first-true template hi use karo.

::: tip
LeetCode discuss mein `while (lo <= hi)` + `ans` variable wali style bhi bahut dikhegi (`P(mid)` true ho toh `ans = mid; hi = mid - 1;`). Woh bhi sahi hai. Problem tab hoti hai jab log dono styles mix karte hain. Ek chuno aur usi pe tike raho; is chapter mein first-true.
:::

## Lower bound, upper bound, first/last occurrence: sab ek hi template se

Sorted array pe 90% boundary sawaal in do functions se nikal jaate hain. Dono mein sirf ek character ka farak hai: `>=` vs `>`.

```java
class Bounds {
    // First index i with a[i] >= t (a.length if none). Also the insert position of t.
    int lowerBound(int[] a, int t) {
        int lo = 0, hi = a.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (a[mid] >= t) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    // First index i with a[i] > t (a.length if none).
    int upperBound(int[] a, int t) {
        int lo = 0, hi = a.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (a[mid] > t) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }
}
```

Example: `a = [1, 3, 3, 3, 5, 8]`, t = 3 → `lowerBound = 1`, `upperBound = 4`. Ab dekho kya-kya nikalta hai:

| Chahiye | Formula | Is example mein |
|---|---|---|
| Insert position of t | `lowerBound(t)` | 1 |
| First occurrence of t | `lb = lowerBound(t)`, valid agar `lb < n && a[lb] == t` | 1 |
| Last occurrence of t | `upperBound(t) - 1`, valid agar t mila ho | 3 |
| Count of t | `upperBound(t) - lowerBound(t)` | 3 |
| Sabse bada element `< t` | index `lowerBound(t) - 1` (−1 = koi nahi) | index 0 (value 1) |
| Sabse bada element `<= t` (floor) | index `upperBound(t) - 1` | index 3 (value 3) |
| Sabse chhota element `> t` | index `upperBound(t)` (n = koi nahi) | index 4 (value 5) |
| Kitne elements `>= t` | `n - lowerBound(t)` | 5 |

### Last true kaise nikle?

Kai predicates ulte dikhte hain: `T T T F F F`. Jaise "`m * m <= x`" ya "kya balls ko kam se kam d gap pe rakh sakte hain". Yahan humein **last true** chahiye. Naya template mat banao. Predicate ulta karo: `!P` ab `F F F T T T` hai. Uska first true = P ka pehla F. Aur:

> **last true = first false − 1**

Agar ye value start se bhi chhoti aa jaaye, matlab ek bhi T nahi tha. Upar table ki last-occurrence wali row yahi trick hai: "`a[i] <= t`" ka last true = "`a[i] > t`" ka first true − 1 = `upperBound(t) - 1`.

::: tip
`upperBound(t)` ko `lowerBound(t + 1)` likhna integers pe chal jaata hai, lekin `t = Integer.MAX_VALUE` pe `t + 1` overflow hoke `Integer.MIN_VALUE` ban jaata hai aur answer 0 aata hai. Alag function (`>` wala) likhna zyada safe hai.
:::

## mid nikaalne ka sahi tareeka: overflow

`int mid = (lo + hi) / 2;` dikhne mein sahi hai, lekin `lo + hi` int ki limit (2^31 − 1 ≈ 2.147 × 10^9) se upar gaya toh overflow hoke negative ban jaata hai. Answer-space searches mein ye seedha hota hai (First Bad Version mein n = 2^31 − 1 tak). Java ki apni `Arrays.binarySearch` mein bhi ye bug saalon raha, 2006 mein fix hua. Teen safe options:

1. **`lo + (hi - lo) / 2`**: `hi - lo` range ka size hai, overflow nahi hota. Ye hamara default hai.
2. **`(lo + hi) >>> 1`**: sum overflow hoke sign bit mein jaata hai, lekin unsigned shift un 32 bits ko unsigned maan ke sahi aadha deta hai. JDK yahi use karta hai. Shart: `lo`, `hi` dono non-negative.
3. **`long`**: answer space bada ho (10^14 jaise) toh `lo`, `hi`, `mid` sab `long`.

::: warn
Negative ranges mein `(lo + hi) / 2` ek aur trap hai: Java ka `/` zero ki taraf round karta hai, floor nahi karta. `lo = -3, hi = -2` pe `(-5) / 2 = -2 = hi`. Template maanta hai ki `mid < hi`, toh `hi = mid` pe range chhoti hi nahi hogi: infinite loop. `lo + (hi - lo) / 2` mein `hi - lo >= 0` hai, toh woh hamesha floor deta hai. Isliye wahi likho, har jagah.
:::

## Infinite loop ka jaal: `lo = mid`

Log jab "last true" seedha dhoondhte hain, toh aisa code likhte hain:

```java nocheck
while (lo < hi) {
    int mid = lo + (hi - lo) / 2;   // floor
    if (P(mid)) lo = mid;           // keep mid as a candidate
    else hi = mid - 1;
}
```

`lo = 4, hi = 5` lo aur maan lo `P(4)` true hai. `mid = 4` (floor), `lo = mid = 4`. Kuch nahi badla: **infinite loop.** Do elements bache hon toh floor mid hamesha `lo` hota hai, aur `lo = mid` se kuch nahi hilta. Fix: `lo = mid` wali branch ho toh mid ko **upar** round karo, `lo + (hi - lo + 1) / 2`. Rule: **jo pointer mid pe set hota hai, mid ko us pointer se door round karo.**

| Mid ko rakhne wali branch | Mid ka formula | Loop |
|---|---|---|
| `hi = mid` (first true) | floor: `lo + (hi - lo) / 2` | `while (lo < hi)` |
| `lo = mid` (last true) | ceil: `lo + (hi - lo + 1) / 2` | `while (lo < hi)` |
| dono branches `mid ± 1` (exact match, `ans` style) | floor | `while (lo <= hi)` |

Ek aur hang karne wala combo: `while (lo <= hi)` ke saath `hi = mid` (`lo == hi == mid` pe kuch nahi badalta). Hamara template is jaal mein kabhi nahi phansta, aur "last true" ke liye hum "first false − 1" use karte hain, toh ceil-mid ki zaroorat hi nahi. Bas dusron ka code padhte waqt ise pehchaanna aana chahiye.

::: interview
"Ye loop terminate kyun karega?" ye follow-up common hai. Jawab: "Har iteration mein unknown zone `[lo, hi)` strictly chhota hota hai, kyunki `mid < hi` hai aur `lo = mid + 1 > mid`." Aur submit karne se pehle hamesha 1 aur 2 elements wale input pe code ko mann mein chala lo. Binary search ke 90% bugs 2-element range pe pakde jaate hain.
:::

## Rotated sorted array: kaunsa half sorted hai?

`[0, 1, 2, 4, 5, 6, 7]` ko ghumao toh `[4, 5, 6, 7, 0, 1, 2]` banta hai: do sorted blocks, beech mein ek "drop" (7 → 0), aur pehle block ka har element doosre ke har element se bada. Do kaam ki baatein:

**1. Kisi bhi mid pe `[lo..mid]` aur `[mid..hi]` mein se kam se kam ek half sorted hota hai**, kyunki drop ek hi jagah hai. `nums[lo] <= nums[mid]` matlab left half sorted, warna right. Sorted half pe "target iski range mein hai?" ek comparison hai; haan toh wahan jao, nahi toh doosre half mein (walkthrough tutorial mein).

**2. Minimum dhoondhna = ek monotonic predicate.** `nums[i] <= nums[n-1]` lo. Pehle block ka har element last se bada (F), doosre block ka har element `<=` last (T):

```
nums:              4  5  6  7  0  1  2
nums[i] <= 2 ?     F  F  F  F  T  T  T
                               ^ minimum
```

Array sorted nahi hai, phir bhi predicate monotonic hai, aur minimum = first true. Unrotated array (`[1, 2, 3]`) pe sab T, answer index 0, koi special case nahi. Is chapter ka sabse bada lesson yahi hai: **sorted order nahi, monotonic predicate dhoondho.**

### Duplicates aate hi O(n)

`[1, 1, 1, 1, 0, 1, 1]` aur `[1, 1, 0, 1, 1, 1, 1]` dono mein `nums[lo] == nums[mid] == nums[hi]`. Koi comparison nahi bata sakta ki drop kis taraf hai. Safe move: end wala ek element chhod do (uski copy mid pe hai) aur range ek se chhoti karo. Worst case O(n). Aur ye algorithm ki kamzori nahi: `[1, 1, ..., 0, ..., 1]` mein 0 kahin bhi ho sakta hai, koi bhi algorithm har position dekhe bina use nahi dhoondh sakta. Interview mein ye seedha bata do.

## Peak finding: bina sorted array ke binary search

"Koi bhi peak dhoondho" (dono neighbours se bada; array ke bahar −∞). Koi sorted order nahi, phir bhi O(log n). Idea: **mid pe slope dekho.** `nums[mid] < nums[mid + 1]` (chadhai) → right mein peak pakka hai: chadhte raho, kahin utraai aayegi (wahi peak) ya end tak chadhai rahegi aur last element peak hoga. Utraai ho toh mid ya uske left mein peak pakka.

Yahan predicate globally monotonic **nahi** hai (`[1, 3, 2, 4, 1]` mein slope upar, neeche, upar, neeche). Phir bhi chalta hai, kyunki humein **koi bhi** peak chahiye aur har step pe woh half rakhte hain jismein peak guaranteed hai. General principle:

> Binary search ke liye sorted array zaroori nahi. Zaroori hai ek O(1) check jo bata de ki answer kis half mein **guaranteed** hai.

Mountain array (strictly upar, phir strictly neeche) mein `a[i] > a[i+1]` sach mein `F F F T T T` hai, aur peak = first true.

## 2D matrix: flatten karo ya staircase chalo

**Type 1: poori matrix ek hi sorted list hai** (har row ka pehla element pichhli row ke last se bada). Ye ek lambi sorted array (length `m·n`) hai jo row-by-row kaati gayi hai. Virtual index `k` → `row = k / n`, `col = k % n` (n = columns), aur `[0, m·n)` pe normal binary search. O(log(m·n)), copy banane ki zaroorat nahi.

**Type 2: rows sorted, columns sorted, lekin rows aapas mein overlap karti hain.** Flatten nahi chalega. **Staircase search**: top-right corner se shuru karo, jahan se left jaao toh values ghatti hain aur neeche jaao toh badhti hain. Value > target → neeche wale sab aur bade, column bekaar, left jao. Value < target → left wale sab aur chhote, row bekaar, neeche jao. Har step ek row ya column khatam: O(m + n). Bottom-left bhi chalta hai (mirror); top-left/bottom-right nahi, kyunki wahan dono directions ek jaisi badhti/ghatti hain.

Staircase **counting** bhi karta hai ("kitne elements `<= x`", O(m + n)), jo aage binary search on answer mein feasibility check banta hai.

## Binary search on answer: sabse powerful pattern

Bahut saare medium/hard questions mein binary search array pe nahi, **answer ki possible values pe** hota hai. Pehchaan: question **"minimum X jisse kaam ho jaaye"** ya **"maximum X jo possible ho"** poochta hai, aur seedha X nikaalna mushkil hai, lekin **kisi given X ke liye "kaam hoga ya nahi" check karna aasaan hai** (aksar ek greedy O(n) pass).

Koko Eating Bananas: "minimum speed jisse h ghante mein kele khatam ho jaayein". Formula mushkil hai, lekin "speed 5 se kitne ghante lagenge?" ek simple loop hai. Speed badhao toh ghante kam hi honge, toh "kya speed k chalegi?" `F F F T T T` hai.

### Recipe: 4 steps

1. **Answer space `[lo, hi]` define karo.** `lo` = sabse chhota possible answer, `hi` = sabse bada answer jo pakka kaam kare. Galat bounds = galat answer, isliye yahan 30 second soch ke likho.
2. **`feasible(x)` likho.** "Agar answer x ho, toh kya saari conditions poori hoti hain?" Mostly greedy simulation: left se right chalo aur ginti karo (kitne din, kitne parts, kitne ghante).
3. **Monotonicity prove karo, ek line mein.** Minimise ke liye: "x se kaam hota hai toh x + 1 se bhi hoga." Maximise ke liye: "x se kaam hota hai toh x − 1 se bhi hoga." Ye line nahi bani, toh binary search galat hai.
4. **Direction chuno.** Minimise → first true. Maximise → last true = first false − 1.

```java
class AnswerSearch {
    // MINIMISE: smallest x in [lo, hi] with feasible(x). hi must be feasible.
    long minimise(long lo, long hi, LongPredicate feasible) {
        while (lo < hi) {                       // hi is never tested: it is the known-good answer
            long mid = lo + (hi - lo) / 2;
            if (feasible.test(mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    // MAXIMISE: largest x in [lo, hi] with feasible(x). Returns lo - 1 if even lo fails.
    long maximise(long lo, long hi, LongPredicate feasible) {
        long a = lo, b = hi + 1;                // first INfeasible x in [lo, hi + 1)
        while (a < b) {
            long mid = a + (b - a) / 2;
            if (!feasible.test(mid)) b = mid;
            else a = mid + 1;
        }
        return a - 1;                           // last feasible = first infeasible - 1
    }
}
```

Minimise mein `hi` kabhi test nahi hota (`mid < hi`), kyunki woh guaranteed kaam karta hai, bilkul array wale `hi = n` jaisa. Maximise mein `hi + 1` ko "pakka infeasible" sentinel maan ke wahi template chala hai.

**Complexity:** O(log(hi − lo) × cost of feasible). Koko mein ≈ 30 steps × O(n) = O(n log(max)). Interview mein aise hi bolo, sirf "O(log n)" nahi.

### Common shapes

| Question ki shakal | x kya hai | `feasible(x)` | Direction |
|---|---|---|---|
| Minimum speed / capacity taaki kaam H ghante / D din mein ho | speed, capacity | simulate karo: time(x) ≤ limit? | min → first true |
| Array ko k contiguous parts mein baanto, sabse bade part ka sum minimise | allowed max part-sum | greedy: kitne parts lage ≤ k? | min → first true |
| m cheezein rakho, kisi bhi do ke beech ka minimum gap maximise | minimum gap | greedy: gap ≥ x rakh ke m fit hue? | max → last true |
| k bandon mein se har ek ko barabar x do, x maximise | per-person amount | Σ (a[i] / x) ≥ k? | max → last true |
| Minimum din / time jab tak kuch ho jaaye | din, time | time x tak ho gaya? | min → first true |
| Bade implicit sorted set ka kth smallest (matrix, multiplication table) | value | count(≤ x) ≥ k? | min → first true |

"**Minimise the maximum**" aur "**maximise the minimum**" ye do phrases binary search on answer ke sabse bade signals hain. Inhe dekhte hi recipe chalu karo.

::: tip
"kth smallest" wale case mein ek doubt aata hai: hum values pe search kar rahe hain, toh jo answer mila woh matrix ka actual element hai bhi ya nahi? Hai. Pehla x jahan `count(≤ x) >= k` hua, wahan `count(≤ x − 1) < k` tha. Count sirf tab badhta hai jab x kisi actual element ke barabar ho, toh x khud ek element hai.
:::

::: warn
Answer-space bounds ke teen classic bugs. (1) `lo = 0` rakha aur feasible mein `x` se divide kiya: division by zero. Speed/divisor wale questions mein `lo = 1`. (2) Ship capacity mein `lo = 1` rakha: capacity sabse bhaari package se kam hui toh woh package kabhi ship hi nahi hoga, aur greedy galat count dega. `lo = max(weights)` rakho. (3) `hi` itna chhota rakha ki woh feasible hi nahi: template `hi` ko bina check kiye return kar dega. Aur feasible ke andar sums/products ke liye `long` lo: Σ ceil(pile / k) 10^4 piles × 10^9 tak jaa sakta hai.
:::

::: interview
Binary search on answer mein interviewer ka pehla sawaal hota hai: "Monotonic kyun hai?" Ek line ka proof ready rakho ("speed badhane se kisi pile ka time badh nahi sakta"). Doosra: "Bounds kaise chune?" (`lo` = sabse chhota meaningful answer, `hi` = jo pakka kaam kare). Teesra: complexity, jo O(n log(range)) hai, O(log n) nahi. Ye teen cheezein khud bol do, impression achha padta hai.
:::

## Java ke built-in tools: `Arrays.binarySearch`, `Collections.binarySearch`, TreeMap

**`Arrays.binarySearch(a, key)`** (array ascending sorted hona chahiye, warna result undefined):

- Key mili: uska index return hota hai. **Lekin duplicates hon toh koi bhi matching index aa sakta hai**, first ki koi guarantee nahi.
- Key nahi mili: `-(insertionPoint) - 1` return hota hai. `insertionPoint` = pehla element jo key se bada hai uska index (sab chhote hon toh `a.length`). Ye hamesha negative hota hai, insertion point 0 ho tab bhi (−1).

```java
class BuiltInDemo {
    void demo() {
        int[] a = {10, 20, 30};
        int r1 = Arrays.binarySearch(a, 20);   //  1  (found)
        int r2 = Arrays.binarySearch(a, 25);   // -3  -> insertion point 2
        int r3 = Arrays.binarySearch(a, 5);    // -1  -> insertion point 0
        int r4 = Arrays.binarySearch(a, 40);   // -4  -> insertion point 3
        int ins = r2 >= 0 ? r2 : -r2 - 1;      // decode: 2 (same as ~r2)
    }
}
```

Range wala overload bhi hai: `Arrays.binarySearch(a, from, to, key)` (to exclusive), aur objects ke liye Comparator wala. **`Collections.binarySearch(list, key)`** ka contract bilkul same hai. ArrayList pe O(log n), lekin LinkedList pe beech ke elements tak pahunchne mein hi O(n) lag jaata hai.

Duplicates ke saath first/last occurrence ya count chahiye, toh built-in pe bharosa mat karo. Apna `lowerBound`/`upperBound` likho.

**TreeMap / TreeSet**: jab data dynamic hai (beech-beech mein inserts aate rahein), toh sorted array pe binary search mehnga padta hai (har insert O(n)). TreeMap har operation O(log n) mein karta hai aur bounds wale sawaal directly deta hai:

| TreeMap method | Matlab | Array equivalent |
|---|---|---|
| `floorKey(t)` | sabse bada key `<= t` | `upperBound(t) - 1` |
| `ceilingKey(t)` | sabse chhota key `>= t` | `lowerBound(t)` |
| `lowerKey(t)` | sabse bada key `< t` | `lowerBound(t) - 1` |
| `higherKey(t)` | sabse chhota key `> t` | `upperBound(t)` |

Koi aisa key na ho toh `null` aata hai. `floorEntry(t)` key ke saath value bhi deta hai. Time Based Key-Value Store jaise questions mein ye ek line ka kaam kar deta hai.

::: warn
`int k = map.floorKey(t);` likha aur floor exist hi nahi karta, toh `null` ko `int` mein unbox karne pe `NullPointerException`. Pehle `Integer k = map.floorKey(t);` lo, null check karo, phir use karo.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Sorted array, target dhoondho / insert position | `lowerBound`: first true of `a[i] >= t` |
| First/last occurrence, ya sorted array mein x ka count | `lowerBound`, `upperBound - 1`, `ub - lb` |
| Constraints ya follow-up mein "O(log n)" | Kahin binary search hai: monotonic predicate dhoondho |
| Rotated sorted array | Ek half hamesha sorted; minimum = first `a[i] <= a[n-1]` |
| Rotated + duplicates | Equal ends pe ek-ek shrink, worst case O(n) |
| "Koi bhi peak", mountain / bitonic array | Slope: `a[mid] < a[mid+1]` toh right jao |
| Matrix jiski rows ek chain mein sorted hain | Flatten: `k / n`, `k % n` |
| Matrix: rows aur columns alag-alag sorted | Staircase from top-right, O(m + n) |
| "Minimum speed / capacity / days / time such that ..." | Binary search on answer, first true |
| "Minimise the maximum" (largest part, max load) | Binary search on answer (min) + greedy feasible |
| "Maximise the minimum" (gap, distance, candies) | Binary search on answer (max) = first false − 1 |
| Sorted matrix / multiplication table ka kth smallest | Binary search on value + count(≤ x) |
| √x, "sabse bada k jahan f(k) ≤ n" | Binary search on answer, `long` math |
| Sorted timestamps, "t ya usse pehle ka latest" | `upperBound(t) - 1`, ya `TreeMap.floorKey` |
| Har query: "sorted array mein kitne ≥ x" | Ek baar sort, phir har query pe `lowerBound` |
| Do sorted arrays ka median / kth element | Chhoti array pe partition binary search |

## Pitfalls jo binary search mein sabse zyada fail karwaate hain

1. **Answer space ke galat bounds:** `lo = 0` aur phir `x` se divide; `hi` jo feasible hi nahi; capacity mein `lo` sabse bade item se kam.
2. **Overflow:** `(lo + hi) / 2`, feasibility sums, `mid * mid`, `(p + k - 1) / k`. Shaq ho toh `long`.
3. **Return pe off-by-one:** `lowerBound` absent target pe `n` deta hai, `a[lb]` se pehle `lb < n` check karo. "Last true = first false − 1" ka "− 1" bhoolna common hai.
4. **Templates mix karna:** `lo <= hi` ke saath `hi = mid`, ya floor mid ke saath `lo = mid`. Dono infinite loop.
5. **Predicate monotonic hi nahi:** "exactly k parts" monotonic nahi, "at most k parts" hai. Bina proof binary search = random answer.
6. **Duplicates pe `Arrays.binarySearch` se first occurrence maan lena.**
7. **Sort bhool jaana:** positions/potions unsorted hon toh pehle `Arrays.sort`.
8. **Negative ranges mein `/ 2` truncation:** `lo + (hi - lo) / 2` hamesha floor deta hai.

::: tutorial binary-search
#### Problem (apne words mein)
Ek ascending sorted array `nums` hai jismein saare numbers distinct hain, aur ek `target`. Target ka index return karo, aur agar woh array mein nahi hai toh −1. Solution O(log n) hona chahiye.

Example: `nums = [-1, 0, 3, 5, 9, 12], target = 9` → 4. `target = 2` → −1.

#### Brute force
Left se right har element check karo: O(n) time, O(1) space. Correct hai, lekin array ke sorted hone ka koi fayda nahi uthaya. Question khud O(log n) maangta hai, toh interviewer linear scan pe ruk jaayega.

#### Optimal intuition
Pattern: **classic binary search** (lower bound). Predicate `nums[i] >= target` sorted array pe `F F F T T T` hai. Uska first true (lower bound) woh pehli jagah hai jahan target ho sakta hai. Agar target array mein hai, toh woh exactly wahin hoga. Toh:

1. First-true template se `lo` nikaalo (`lo = 0, hi = n`).
2. `lo < n && nums[lo] == target` hai toh `lo` return karo, warna −1.

Ye wahi template hai jo baaki chapter mein har jagah chalega. Neeche 3-way version bhi diya hai jo is specific question (distinct values, exact match) ke liye utna hi achha hai, aur interviews mein bahut dikhta hai.

#### Dry run
`nums = [-1, 0, 3, 5, 9, 12]`, `target = 9`. Predicate: `nums[mid] >= 9`.

| lo | hi | mid | nums[mid] | nums[mid] >= 9? | action |
|---|---|---|---|---|---|
| 0 | 6 | 3 | 5 | F | lo = 4 |
| 4 | 6 | 5 | 12 | T | hi = 5 |
| 4 | 5 | 4 | 9 | T | hi = 4 |
| 4 | 4 | – | – | – | stop: `nums[4] == 9`, return 4 |

`target = 2`:

| lo | hi | mid | nums[mid] | nums[mid] >= 2? | action |
|---|---|---|---|---|---|
| 0 | 6 | 3 | 5 | T | hi = 3 |
| 0 | 3 | 1 | 0 | F | lo = 2 |
| 2 | 3 | 2 | 3 | T | hi = 2 |
| 2 | 2 | – | – | – | stop: `nums[2] = 3 != 2`, return −1 |

Lower bound 2 aaya, yaani agar 2 hota toh index 2 pe hota. Wahan 3 hai, toh 2 array mein nahi hai.

#### Java code
```java
class Solution {
    public int search(int[] nums, int target) {
        int lo = 0, hi = nums.length;            // first index with nums[i] >= target, in [0, n]
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] >= target) hi = mid;
            else lo = mid + 1;
        }
        return (lo < nums.length && nums[lo] == target) ? lo : -1;
    }
}
```

3-way exact-match version (closed range, `lo <= hi`):

```java
class Solution {
    public int search(int[] nums, int target) {
        int lo = 0, hi = nums.length - 1;        // if target exists, it is inside [lo, hi]
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] == target) return mid;
            if (nums[mid] < target) lo = mid + 1;
            else hi = mid - 1;
        }
        return -1;
    }
}
```

#### Complexity
Time: O(log n) — har iteration mein range aadhi. Space: O(1) — sirf teen variables.

#### Common mistakes
- 3-way version mein `while (lo < hi)` likhna: single element array `[5]`, target 5 pe loop chalega hi nahi aur −1 aayega. Closed range `[lo, hi]` ke saath `lo <= hi` chahiye.
- Lower-bound version mein `nums[lo]` bina `lo < nums.length` check ke padhna: target sabse bade element se bhi bada ho toh `lo = n` aata hai, `ArrayIndexOutOfBoundsException`.
- `(lo + hi) / 2` ki aadat. Yahan n chhota hai toh chal jaayega, lekin answer-space questions mein yahi aadat overflow karwaati hai. Hamesha `lo + (hi - lo) / 2`.
- Templates mix karna: `lo <= hi` ke saath `hi = mid` likha toh `lo == hi` pe infinite loop.
:::

::: tutorial find-first-and-last-position-of-element-in-sorted-array
#### Problem (apne words mein)
Ek non-decreasing sorted array `nums` (duplicates allowed) aur ek `target` diya hai. Target ki pehli aur aakhri position `[first, last]` return karo. Target na mile toh `[-1, -1]`. O(log n) chahiye.

Example: `nums = [5, 7, 7, 8, 8, 10], target = 8` → `[3, 4]`. `target = 6` → `[-1, -1]`. `nums = [], target = 0` → `[-1, -1]`.

#### Brute force
Linear scan: pehli baar target dikhe toh first, aakhri baar dikhe toh last. O(n) time.

Ek "smart dikhne wala" brute force bhi hai: binary search se koi bhi ek 8 dhoondho, phir left aur right ek-ek step expand karo. Ye bhi worst case O(n) hai: array poora target se bhara ho (`[8, 8, 8, ..., 8]`) toh expand n steps lega. Interviewer exactly yahi input daal ke poochega.

#### Optimal intuition
Pattern: **lower bound + upper bound**. Do boundaries chahiye, toh do first-true searches:

- **first** = `lowerBound(target)`: pehla index jahan `nums[i] >= target`. Predicate `F F F T T T`.
- **last** = `upperBound(target) - 1`: `upperBound` pehla index hai jahan `nums[i] > target`. Uske theek pehle wala index aakhri `<= target` hai. Yahi "last true = first false − 1" hai.

Pehle check karo ki target hai bhi ya nahi: `first == n` ya `nums[first] != target` matlab absent. Present hai toh last pakka valid hai.

#### Dry run
`nums = [5, 7, 7, 8, 8, 10]`, `target = 8`.

`lowerBound(8)`, predicate `nums[mid] >= 8`:

| lo | hi | mid | nums[mid] | P | action |
|---|---|---|---|---|---|
| 0 | 6 | 3 | 8 | T | hi = 3 |
| 0 | 3 | 1 | 7 | F | lo = 2 |
| 2 | 3 | 2 | 7 | F | lo = 3 |
| 3 | 3 | – | – | – | first = 3, `nums[3] == 8` |

`upperBound(8)`, predicate `nums[mid] > 8`:

| lo | hi | mid | nums[mid] | P | action |
|---|---|---|---|---|---|
| 0 | 6 | 3 | 8 | F | lo = 4 |
| 4 | 6 | 5 | 10 | T | hi = 5 |
| 4 | 5 | 4 | 8 | F | lo = 5 |
| 5 | 5 | – | – | – | upperBound = 5, last = 4 |

Answer `[3, 4]`. Target 6 ke liye `lowerBound(6) = 1` aata hai, lekin `nums[1] = 7 != 6`, toh `[-1, -1]`.

#### Java code
```java
class Solution {
    public int[] searchRange(int[] nums, int target) {
        int first = lowerBound(nums, target);
        if (first == nums.length || nums[first] != target) return new int[]{-1, -1};
        int last = upperBound(nums, target) - 1;     // last index with nums[i] <= target
        return new int[]{first, last};
    }

    // First index i with nums[i] >= target (nums.length if none).
    private int lowerBound(int[] nums, int target) {
        int lo = 0, hi = nums.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] >= target) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    // First index i with nums[i] > target (nums.length if none).
    private int upperBound(int[] nums, int target) {
        int lo = 0, hi = nums.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] > target) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }
}
```

#### Complexity
Time: O(log n) — do binary searches. Space: O(1).

#### Common mistakes
- Koi ek occurrence dhoondh ke linear expand karna: sab-target array pe O(n).
- Empty array ya "target sabse bada" case mein `nums[first]` bina `first == nums.length` check ke padhna: exception.
- `last` ke liye `lowerBound(target + 1) - 1` likhna. Yahan constraints (±10^9) mein chal jaayega, lekin `target = Integer.MAX_VALUE` pe `target + 1` overflow hoke galat answer deta hai. Alag `>` wala search safe hai.
- `Arrays.binarySearch` se first occurrence maan lena. Duplicates mein woh koi bhi matching index de sakta hai.
:::

::: tutorial search-in-rotated-sorted-array
#### Problem (apne words mein)
Ek ascending sorted array (saare values distinct) ko kisi unknown index pe rotate kar diya gaya hai, jaise `[0, 1, 2, 4, 5, 6, 7]` → `[4, 5, 6, 7, 0, 1, 2]`. Is rotated array mein `target` ka index O(log n) mein dhoondho, na ho toh −1.

Example: `nums = [4, 5, 6, 7, 0, 1, 2], target = 0` → 4. `target = 3` → −1. `nums = [1], target = 0` → −1.

#### Brute force
Linear scan, O(n). Correct, lekin O(log n) maanga gaya hai.

Ek valid O(log n) alternative bhi hai (two-pass): pehle minimum ka index nikaalo (agla tutorial), us index pe array do sorted parts mein bat jaata hai, phir jis part ki range mein target aata hai usmein normal binary search. Interview mein one-pass version zyada expected hai, lekin ye bhi bata sakte ho.

#### Optimal intuition
Pattern: **rotated array, find the sorted half**. Rotated array mein ek hi "drop" hai (7 → 0). Kisi bhi `mid` pe, drop ya toh `[lo..mid]` mein hai ya `[mid..hi]` mein, dono mein nahi. Toh **kam se kam ek half poora sorted hai**, aur sorted half pe "target iski range mein hai ya nahi" ek comparison se pata chalta hai.

Values distinct hain aur exact index chahiye, toh 3-way closed-range style (`lo <= hi`, `mid ± 1`) natural hai:

| Condition | Sorted half | Target us half mein hai? | Move |
|---|---|---|---|
| `nums[lo] <= nums[mid]` | left `[lo..mid]` | `nums[lo] <= target < nums[mid]` | haan: `hi = mid - 1`, nahi: `lo = mid + 1` |
| warna | right `[mid..hi]` | `nums[mid] < target <= nums[hi]` | haan: `lo = mid + 1`, nahi: `hi = mid - 1` |

Range check sirf sorted half pe karte hain, kyunki sirf wahi half pe "min aur max ends pe hain" wali baat sach hai. Unsorted half ke baare mein hum kuch nahi bolte, bas "target sorted half mein nahi hai, toh doosre mein hoga" se wahan jaate hain.

#### Dry run
`nums = [4, 5, 6, 7, 0, 1, 2]`, `target = 0`.

| lo | hi | mid | nums[mid] | sorted half | target uski range mein? | action |
|---|---|---|---|---|---|---|
| 0 | 6 | 3 | 7 | left [4..7] (4 ≤ 7) | 4 ≤ 0? nahi | lo = 4 |
| 4 | 6 | 5 | 1 | left [0..1] (0 ≤ 1) | 0 ≤ 0 < 1? haan | hi = 4 |
| 4 | 4 | 4 | 0 | – | `nums[mid] == target` | return 4 |

`target = 3`:

| lo | hi | mid | nums[mid] | sorted half | target uski range mein? | action |
|---|---|---|---|---|---|---|
| 0 | 6 | 3 | 7 | left [4..7] | 4 ≤ 3? nahi | lo = 4 |
| 4 | 6 | 5 | 1 | left [0..1] | 3 < 1? nahi | lo = 6 |
| 6 | 6 | 6 | 2 | left [2..2] | 3 < 2? nahi | lo = 7 |
| 7 | 6 | – | – | – | `lo > hi` | return −1 |

#### Java code
```java
class Solution {
    public int search(int[] nums, int target) {
        int lo = 0, hi = nums.length - 1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] == target) return mid;
            if (nums[lo] <= nums[mid]) {                        // left half [lo..mid] is sorted
                if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
                else lo = mid + 1;
            } else {                                            // right half [mid..hi] is sorted
                if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
                else hi = mid - 1;
            }
        }
        return -1;
    }
}
```

#### Complexity
Time: O(log n) — har step pe aadha half discard. Space: O(1).

#### Common mistakes
- `nums[lo] <= nums[mid]` ki jagah `<` likhna. Jab `lo == mid` ho (do elements bache), left half ek hi element hai aur sorted hai. `<` ke saath code galti se right half ko sorted maan leta hai: `[3, 1]`, target 1 pe ye −1 de deta hai.
- Range check mein boundaries galat: `target < nums[mid]` strict hona chahiye (mid already check ho chuka), aur `nums[lo] <= target` inclusive.
- Unsorted half pe range check lagana. Uske ends min/max nahi hote, toh woh check kuch bhi bata sakta hai.
- Duplicates wale version (Search in Rotated Sorted Array II) pe yahi code chala dena: `[1, 0, 1, 1, 1]` mein `nums[lo] == nums[mid] == nums[hi]` hai aur sorted half decide nahi hota. Wahan alag handling chahiye (practice set).
:::

::: tutorial find-minimum-in-rotated-sorted-array
#### Problem (apne words mein)
Ek ascending sorted array (distinct values) ko 1 se n baar rotate kiya gaya hai (n baar rotate = wapas original). Iska minimum element O(log n) mein return karo.

Example: `[3, 4, 5, 1, 2]` → 1. `[4, 5, 6, 7, 0, 1, 2]` → 0. `[11, 13, 15, 17]` → 11.

#### Brute force
Poora array scan karke min nikaalo, ya woh jagah dhoondho jahan `nums[i] > nums[i + 1]` (drop). Dono O(n).

#### Optimal intuition
Pattern: **rotated array, compare with right end**. Concept section wala predicate yaad karo: `nums[i] <= nums[n-1]`. Pehle (bade) block mein sab F, doosre block mein sab T: `F F F F T T T`. Minimum = first true.

Code mein hum `nums[mid]` ko current `nums[hi]` se compare karte hain (distinct values pe ye `nums[n-1]` se compare karne jaisa hi decision deta hai):

- `nums[mid] > nums[hi]`: mid aur hi ke beech drop hai, toh mid bade block mein hai. Minimum strictly mid ke right mein: `lo = mid + 1`.
- `nums[mid] < nums[hi]`: `[mid..hi]` sorted hai, toh is part ka min `nums[mid]` hai. Minimum mid ya uske left mein: `hi = mid`.

Ye exactly first-true template hai. Bas `hi = n - 1` se shuru karte hain (`n` nahi), kyunki last index pe predicate pakka T hai, toh answer `[0, n-1]` mein guaranteed hai. Loop `lo < hi` hai, toh `mid < hi` aur `nums[hi]` hamesha valid index hai.

**`nums[lo]` se compare kyun nahi?** Bina rotate hue array `[1, 2, 3, 4, 5]` pe `nums[mid] > nums[lo]` true hai, aur "left sorted hai toh right jao" wali soch tumhe galat side bhej degi. Right end ke saath aisa koi ambiguity nahi.

#### Dry run
`nums = [4, 5, 6, 7, 0, 1, 2]`

| lo | hi | mid | nums[mid] | nums[hi] | nums[mid] > nums[hi]? | action |
|---|---|---|---|---|---|---|
| 0 | 6 | 3 | 7 | 2 | haan (drop right mein) | lo = 4 |
| 4 | 6 | 5 | 1 | 2 | nahi | hi = 5 |
| 4 | 5 | 4 | 0 | 1 | nahi | hi = 4 |
| 4 | 4 | – | – | – | – | return `nums[4] = 0` |

#### Java code
```java
class Solution {
    public int findMin(int[] nums) {
        int lo = 0, hi = nums.length - 1;        // the minimum is always inside [lo, hi]
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;        // mid < hi
            if (nums[mid] > nums[hi]) lo = mid + 1;  // the drop is between mid and hi
            else hi = mid;                           // [mid..hi] is sorted: min is at mid or left
        }
        return nums[lo];
    }
}
```

#### Complexity
Time: O(log n). Space: O(1).

#### Common mistakes
- `nums[lo]` se compare karna: unrotated array pe galat side jaata hai.
- `while (lo <= hi)` ke saath `hi = mid`: `lo == hi` pe `hi = mid` kuch nahi badalta, infinite loop.
- `hi = mid - 1` likhna: mid khud minimum ho sakta hai (dry run mein index 4), use range se bahar mat phenko.
- Index (`lo`) return kar dena jabki value (`nums[lo]`) maangi gayi hai.
:::

::: tutorial find-peak-element
#### Problem (apne words mein)
Ek array diya hai jismein koi bhi do adjacent elements barabar nahi hain. Array ke dono taraf bahar ki values −∞ maano. **Peak** woh element hai jo apne dono neighbours se strictly bada ho. Kisi bhi ek peak ka index O(log n) mein return karo.

Example: `[1, 2, 3, 1]` → 2. `[1, 2, 1, 3, 5, 6, 4]` → 1 ya 5 (dono valid).

#### Brute force
Left se chalo; pehla `i` jahan `nums[i] > nums[i + 1]` woh peak hai (usse pehle sab chadhai thi). Aisa koi `i` na mile toh array poora increasing hai aur last index peak hai. O(n).

#### Optimal intuition
Pattern: **binary search on slope**. Mid pe dekho slope kis taraf hai:

- `nums[mid] < nums[mid + 1]` (chadhai): right mein peak pakka hai. Chadhte jao; kahin na kahin utraai aayegi (wahi peak), ya end tak chadhai rahegi aur last element peak hoga (kyunki uske baad −∞).
- `nums[mid] > nums[mid + 1]` (utraai): mid ya uske left mein peak pakka hai.

Precise invariant ye hai: **`lo` pe hum "chadh ke aaye" hain (`nums[lo-1] < nums[lo]`, ya `lo = 0`) aur `hi` se "utar ke jaate" hain (`nums[hi] > nums[hi+1]`, ya `hi = n-1`).** Aisi range mein peak hona hi hai. `hi = mid` (utraai mili) aur `lo = mid + 1` (chadhai mili) dono is invariant ko bachaate hain. Jab `lo == hi`, us element ke dono neighbours chhote hain, matlab woh peak hai.

Array sorted nahi hai, phir bhi binary search chal gaya. Kyunki humein koi bhi peak chahiye aur har step pe hum woh half rakhte hain jismein peak guaranteed hai.

#### Dry run
`nums = [1, 2, 1, 3, 5, 6, 4]`

| lo | hi | mid | nums[mid] | nums[mid+1] | slope | action |
|---|---|---|---|---|---|---|
| 0 | 6 | 3 | 3 | 5 | chadhai | lo = 4 |
| 4 | 6 | 5 | 6 | 4 | utraai | hi = 5 |
| 4 | 5 | 4 | 5 | 6 | chadhai | lo = 5 |
| 5 | 5 | – | – | – | – | return 5 (value 6) |

Index 1 (value 2) bhi peak hai, lekin humne pehle hi step mein right half chuna. Question koi bhi peak maangta hai, toh 5 bilkul sahi hai.

#### Java code
```java
class Solution {
    public int findPeakElement(int[] nums) {
        int lo = 0, hi = nums.length - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;        // mid < hi, so mid + 1 is a valid index
            if (nums[mid] > nums[mid + 1]) hi = mid;  // going down: a peak is at mid or left of it
            else lo = mid + 1;                        // going up: a peak is right of mid
        }
        return lo;
    }
}
```

#### Complexity
Time: O(log n). Space: O(1).

#### Common mistakes
- `while (lo <= hi)` likhna: `mid = n - 1` pe `nums[mid + 1]` array ke bahar.
- `Integer.MIN_VALUE` ko −∞ sentinel bana ke `nums[mid - 1]` aur `nums[mid + 1]` dono check karna: constraints mein values khud `Integer.MIN_VALUE` ho sakti hain, toh sentinel aur real value mein farak nahi rehta. Sirf `mid` aur `mid + 1` compare karo, sentinel ki zaroorat hi nahi.
- Ye maan lena ki binary search ke liye array sorted hona zaroori hai, aur isliye O(n) pe ruk jaana.
- "Sabse bada peak" (global max) samajh lena. Question koi bhi local peak maangta hai; global max ke liye O(n) lagta hai.
:::

::: tutorial koko-eating-bananas
#### Problem (apne words mein)
`piles[i]` mein kele hain aur guard `h` ghante mein lautega (`h >= piles.length`). Koko ek speed `k` chunti hai: har ghante woh ek pile uthati hai aur usmein se `k` kele khaati hai. Pile mein `k` se kam bache hon toh woh pile khatam karti hai aur us ghante ka baaki time bekaar jaata hai. Sabse chhoti integer speed `k` batao jisse saare kele `h` ghante ke andar khatam ho jaayein.

Example: `piles = [3, 6, 7, 11], h = 8` → 4. `piles = [30, 11, 23, 4, 20], h = 5` → 30.

#### Brute force
`k = 1, 2, 3, ...` try karo; har k ke liye ghante gino; pehla k jo `h` mein fit ho woh answer. k max pile (10^9) tak jaa sakta hai, aur har check O(n). Worst case 10^9 × 10^4: TLE.

#### Optimal intuition
Pattern: **binary search on answer**. Recipe ke 4 steps lagao:

1. **Answer space:** `k` ki range `[1, max(piles)]`. Speed `max(piles)` pe har pile 1 ghante mein khatam, total `n` ghante, aur `n <= h` given hai. Toh `max(piles)` pakka kaam karta hai; usse zyada speed ka koi fayda nahi.
2. **feasible(k):** ghante = Σ ceil(pile / k). Ye `<= h` hai?
3. **Monotonic:** speed badhao toh kisi bhi pile ka `ceil(pile / k)` badh nahi sakta, toh total ghante ghatte ya same rehte hain. k chalta hai toh k + 1 bhi chalega: `F F F T T T`.
4. **Direction:** minimum speed chahiye → first true.

Ceil ke liye `(p + k - 1) / k` common trick hai, lekin `p ≈ 10^9` pe `p + k - 1` int overflow kar sakta hai. `(p - 1) / k + 1` same answer deta hai (p ≥ 1 ke liye) aur overflow nahi karta. Total ghante `long` mein rakho: k = 1 pe 10^4 piles × 10^9 = 10^13.

#### Dry run
`piles = [3, 6, 7, 11], h = 8`. Range `[1, 11]`; 11 pakka feasible hai, isliye use test nahi karte.

| lo | hi | mid (k) | ghante: ceil(3/k) + ceil(6/k) + ceil(7/k) + ceil(11/k) | ≤ 8? | action |
|---|---|---|---|---|---|
| 1 | 11 | 6 | 1 + 1 + 2 + 2 = 6 | haan | hi = 6 |
| 1 | 6 | 3 | 1 + 2 + 3 + 4 = 10 | nahi | lo = 4 |
| 4 | 6 | 5 | 1 + 2 + 2 + 3 = 8 | haan | hi = 5 |
| 4 | 5 | 4 | 1 + 2 + 2 + 3 = 8 | haan | hi = 4 |
| 4 | 4 | – | – | – | return 4 |

Dhyaan do, k = 5 aur k = 4 dono 8 ghante lete hain. Template ruka nahi, aur chhota k dhoondhta raha, kyunki humein **minimum** feasible speed chahiye.

#### Java code
```java
class Solution {
    public int minEatingSpeed(int[] piles, int h) {
        int lo = 1, hi = 0;
        for (int p : piles) hi = Math.max(hi, p);     // speed = max pile always works (n <= h)
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (canFinish(piles, mid, h)) hi = mid;   // fast enough: try slower
            else lo = mid + 1;                        // too slow: must go faster
        }
        return lo;
    }

    private boolean canFinish(int[] piles, int k, int h) {
        long hours = 0;
        for (int p : piles) {
            hours += (p - 1) / k + 1;                 // ceil(p / k) without int overflow
            if (hours > h) return false;              // early exit
        }
        return true;
    }
}
```

#### Complexity
Time: O(n log M), M = max(piles) — log M (≈ 30) binary search steps, har step pe O(n) feasibility. Space: O(1).

#### Common mistakes
- `lo = 0` se shuru karna: `mid` 0 aa sakta hai aur `p / k` mein division by zero.
- `(p + k - 1) / k` int mein: `p = 10^9` aur `k` bhi bada ho toh sum 2^31 − 1 se upar chala jaata hai.
- `hours` ko `int` rakhna: chhote k pe total ghante 10^13 tak jaate hain.
- `hours == h` milte hi ruk jaana, jaise exact match chahiye ho. Humein minimum k chahiye jahan `hours <= h`; equal milne ke baad bhi chhota k try karna hai.
:::

::: tutorial median-of-two-sorted-arrays
#### Problem (apne words mein)
Do sorted arrays `nums1` (size m) aur `nums2` (size n) diye hain (dono mein se ek khaali ho sakta hai, lekin `m + n >= 1`). Dono ko milaake jo sorted array banega, uska median return karo (double). Time O(log(m + n)) chahiye.

Example: `[1, 3]` aur `[2]` → 2.0 (merged `[1, 2, 3]`). `[1, 2]` aur `[3, 4]` → 2.5 (merged `[1, 2, 3, 4]`, (2 + 3) / 2).

#### Brute force
Dono arrays ko merge karo (merge sort wala two-pointer merge) aur beech wala element ya do elements ka average lo. O(m + n) time, O(m + n) space. Thoda better: merge karte hue sirf middle tak chalo aur last do values yaad rakho, O(1) space. Phir bhi O(m + n), jabki log maanga gaya hai.

#### Optimal intuition
Pattern: **partition binary search**. Median ka matlab hai: merged array ko do halves mein kaato, **left half** aur **right half**, aise ki left ka har element right ke har element se chhota ya barabar ho. Phir:

- total odd: median = left half ka max.
- total even: median = (left ka max + right ka min) / 2.

Left half ka size fix karo: `half = (m + n + 1) / 2` (odd total pe extra element left mein jaata hai). Ab merge kiye bina socho: left half = A ke pehle `i` elements + B ke pehle `j` elements, jahan `j = half - i`. Sirf ek hi cheez choose karni hai, `i`. Picture:

| | left half | right half |
|---|---|---|
| A | A[0] ... A[i−1] | A[i] ... A[m−1] |
| B | B[0] ... B[j−1] | B[j] ... B[n−1] |

A apne andar sorted hai, B bhi. Toh "left ≤ right" ke liye sirf **cross** checks bachte hain:

- `A[i−1] <= B[j]` (A ka left-max, B ke right-min se bada nahi)
- `B[j−1] <= A[i]` (B ka left-max, A ke right-min se bada nahi)

Jo index exist nahi karta (`i = 0`, `i = m`, `j = 0`, `j = n`), use −∞ / +∞ maano.

Ab binary search kahan se aaya? Agar `A[i−1] > B[j]`, toh A se zyada elements le liye: **i ghatao**. Agar `B[j−1] > A[i]`, toh A se kam liye: **i badhao**. `i` badhane se `A[i−1]` badhta hai aur `B[j]` ghatta hai, toh ye decision monotonic hai: `i` ki range `[0, m]` pe binary search.

Teen details:

1. **Chhoti array pe search karo** (m ≤ n). Tab har `i` ke liye `j = half - i` hamesha `[0, n]` mein rehta hai, aur time O(log(min(m, n))) ho jaata hai.
2. `hi = m` (m − 1 nahi): `i = m` ka matlab A ke saare elements left mein, ye bhi valid partition ho sakta hai.
3. Yahan hum ek exact condition (valid partition) dhoondh rahe hain, toh 3-way closed-range style (`lo <= hi`) natural hai: valid → return, i bada → `hi = i - 1`, i chhota → `lo = i + 1`. Valid partition hamesha exist karta hai, toh loop andar se hi return karega.

#### Dry run
`A = [1, 22, 24, 25]` (m = 4), `B = [2, 3, 6, 10, 19, 28]` (n = 6). Total 10, `half = (10 + 1) / 2 = 5`. Merged hota `[1, 2, 3, 6, 10, 19, 22, 24, 25, 28]`, median (10 + 19) / 2 = 14.5. Dekhte hain bina merge kiye kaise aata hai.

| lo | hi | i | j = 5 − i | A left | A right | B left | B right | A[i−1] ≤ B[j]? | B[j−1] ≤ A[i]? | action |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 4 | 2 | 3 | 1, 22 | 24, 25 | 2, 3, 6 | 10, 19, 28 | 22 ≤ 10 ✗ | – | A se zyada liya: hi = 1 |
| 0 | 1 | 0 | 5 | (khaali) | 1, 22, 24, 25 | 2, 3, 6, 10, 19 | 28 | −∞ ≤ 28 ✓ | 19 ≤ 1 ✗ | A se kam liya: lo = 1 |
| 1 | 1 | 1 | 4 | 1 | 22, 24, 25 | 2, 3, 6, 10 | 19, 28 | 1 ≤ 19 ✓ | 10 ≤ 22 ✓ | valid! |

Final partition:

| | left half (5 elements) | right half (5 elements) |
|---|---|---|
| A (i = 1) | 1 | 22, 24, 25 |
| B (j = 4) | 2, 3, 6, 10 | 19, 28 |

Left max = max(1, 10) = 10. Right min = min(22, 19) = 19. Total even hai, toh median = (10 + 19) / 2.0 = **14.5**. Merge kiye bina, 3 steps mein.

#### Java code
```java
class Solution {
    public double findMedianSortedArrays(int[] nums1, int[] nums2) {
        if (nums1.length > nums2.length) return findMedianSortedArrays(nums2, nums1);  // search the smaller one
        int[] a = nums1, b = nums2;
        int m = a.length, n = b.length;
        int half = (m + n + 1) / 2;              // size of the left half (gets the extra one when odd)
        int lo = 0, hi = m;                      // i = how many elements of a go to the left half
        while (lo <= hi) {
            int i = lo + (hi - lo) / 2;
            int j = half - i;                    // always in [0, n] because m <= n
            int aLeft  = (i == 0) ? Integer.MIN_VALUE : a[i - 1];
            int aRight = (i == m) ? Integer.MAX_VALUE : a[i];
            int bLeft  = (j == 0) ? Integer.MIN_VALUE : b[j - 1];
            int bRight = (j == n) ? Integer.MAX_VALUE : b[j];
            if (aLeft > bRight) {
                hi = i - 1;                      // took too many from a
            } else if (bLeft > aRight) {
                lo = i + 1;                      // took too few from a
            } else {                             // valid partition
                int maxLeft = Math.max(aLeft, bLeft);
                if ((m + n) % 2 == 1) return maxLeft;
                int minRight = Math.min(aRight, bRight);
                return ((long) maxLeft + minRight) / 2.0;
            }
        }
        throw new IllegalArgumentException("input arrays must be sorted");
    }
}
```

`Integer.MIN_VALUE` / `MAX_VALUE` sentinels yahan safe hain kyunki constraints mein values ±10^6 tak hi hain, aur `m + n >= 1` hone se sentinel kabhi median mein nahi aata.

#### Complexity
Time: O(log(min(m, n))) — chhoti array ki `[0, m]` range pe binary search, har step O(1). Space: O(1).

#### Common mistakes
- Badi array pe search karna: tab `j = half - i` negative ya `n` se bada ho sakta hai, aur `b[j]` pe exception.
- `hi = m - 1` rakhna: `A = [1, 2], B = [3, 4]` mein sirf `i = 2` valid hai (A poora left mein), woh kabhi test hi nahi hoga.
- `half` aur odd/even formula ka mismatch. `half = (m + n + 1) / 2` ke saath odd median = left max. Agar `half = (m + n) / 2` liya toh odd median right min ban jaata hai. Ek convention chuno aur dono jagah wahi lagao.
- `(maxLeft + minRight) / 2` likhna: integer division, 14.5 ki jagah 14. `2.0` se divide karo.
- Edges pe sentinels bhoolna: `i = 0` pe `a[i - 1]` padhna seedha `ArrayIndexOutOfBoundsException`.
:::

::: practice search-insert-position
@hint
Target na mile toh woh kahan baithega? Woh position kis predicate ka "first true" hai?
@approach
Ye seedha `lowerBound` hai: pehla index jahan `nums[i] >= target`. Target mila toh wahi uska index hai, nahi mila toh wahi insert position. `hi = n` rakho, kyunki target sabse bada ho toh answer `n` hai (array ke end pe insert). Koi alag "found / not found" handling nahi chahiye.

Time: O(log n). Space: O(1).

```java
class Solution {
    public int searchInsert(int[] nums, int target) {
        int lo = 0, hi = nums.length;            // answer can be n (insert at the end)
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] >= target) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }
}
```
:::

::: practice search-a-2d-matrix
@hint
Har row ka pehla element pichhli row ke last element se bada hai. Toh ye matrix asal mein kya hai? Copy banaye bina use waise hi treat karo.
@approach
Matrix ek lambi sorted array hai (length `m·n`) jo row-by-row kaati gayi hai. Virtual index `k` ko cell mein badlo: `row = k / n`, `col = k % n` (n = columns). `[0, m·n)` pe lower bound (`value >= target`) nikaalo aur end mein equality check karo. Alternative: pehle first column pe binary search karke row dhoondo, phir us row mein. Complexity same hai.

Time: O(log(m·n)). Space: O(1).

```java
class Solution {
    public boolean searchMatrix(int[][] matrix, int target) {
        int m = matrix.length, n = matrix[0].length;
        int lo = 0, hi = m * n;                  // virtual sorted array of length m * n
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (matrix[mid / n][mid % n] >= target) hi = mid;
            else lo = mid + 1;
        }
        return lo < m * n && matrix[lo / n][lo % n] == target;
    }
}
```
:::

::: practice search-a-2d-matrix-ii
@hint
Ek aisa corner dhoondho jahan se ek direction mein values badhti hain aur doosri mein ghatti hain. Wahan se har comparison kitna kuch khatam kar deta hai?
@approach
**Staircase search** top-right corner `(0, n − 1)` se. Value == target → true. Value > target → is column mein neeche sab aur bade hain, column khatam: `c--`. Value < target → is row mein left wale sab aur chhote hain, row khatam: `r++`. Grid se bahar nikle toh false. Har step ek row ya column hataata hai. Har row pe alag binary search (O(m log n)) bhi accept hota hai, lekin staircase expected answer hai.

Time: O(m + n). Space: O(1).

```java
class Solution {
    public boolean searchMatrix(int[][] matrix, int target) {
        int r = 0, c = matrix[0].length - 1;     // start at the top-right corner
        while (r < matrix.length && c >= 0) {
            int v = matrix[r][c];
            if (v == target) return true;
            if (v > target) c--;                 // whole column below is even bigger
            else r++;                            // whole row to the left is even smaller
        }
        return false;
    }
}
```
:::

::: practice single-element-in-a-sorted-array
@hint
Single element se pehle har pair (even, odd) index pe hota hai. Single element ke baad ye pattern kaise badalta hai?
@approach
Single element se pehle pairs `(0,1), (2,3), ...` pe hain, yaani even index `i` pe `nums[i] == nums[i + 1]`. Single element ke baad sab ek position shift ho jaata hai, toh even `i` pe `nums[i] != nums[i + 1]`. Even indices pe predicate "pair toota hua hai" `F F F T T T` hai, aur first true = single element. Mid ko even bana lo (odd ho toh `mid--`). Pair intact → `lo = mid + 2`, toota → `hi = mid`. `lo`, `hi` hamesha even rehte hain. (`mid ^ 1` se partner index nikaalne wala trick bhi chalta hai.)

Time: O(log n). Space: O(1).

```java
class Solution {
    public int singleNonDuplicate(int[] nums) {
        int lo = 0, hi = nums.length - 1;        // answer is an even index in [lo, hi]; n is odd
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (mid % 2 == 1) mid--;             // look at the pair that starts at an even index
            if (nums[mid] == nums[mid + 1]) lo = mid + 2;  // pair intact: single is further right
            else hi = mid;                                 // pair broken: single is at mid or left
        }
        return nums[lo];
    }
}
```
:::

::: practice capacity-to-ship-packages-within-d-days
@hint
"Minimum capacity" + "D din ke andar". Kisi fixed capacity ke liye kitne din lagenge, ye nikaalna kitna aasaan hai? Capacity kam se kam kitni honi hi chahiye?
@approach
Binary search on answer (minimise). Range: `lo = max(weights)` (isse kam capacity pe sabse bhaari package kabhi ship nahi hoga), `hi = sum(weights)` (ek hi din mein sab). `feasible(cap)`: order mein packages load karo; agla package fit na ho toh naya din. Din `<= days`? Monotonic: badi capacity se din kam ya same. First true.

Time: O(n log(sum)). Space: O(1).

```java
class Solution {
    public int shipWithinDays(int[] weights, int days) {
        int lo = 0, hi = 0;
        for (int w : weights) {
            lo = Math.max(lo, w);                // must carry the heaviest package
            hi += w;                             // one day for everything (<= 2.5 * 10^7)
        }
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (daysNeeded(weights, mid) <= days) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private int daysNeeded(int[] weights, int cap) {
        int d = 1, load = 0;
        for (int w : weights) {
            if (load + w > cap) {                // start a new day
                d++;
                load = 0;
            }
            load += w;
        }
        return d;
    }
}
```
:::

::: practice minimum-number-of-days-to-make-m-bouquets
@hint
Din badhte hain toh khile hue phool sirf badhte hain, kabhi ghatte nahi. "Din d tak m bouquets ban sakte hain?" kaise check karoge? Aur kab answer −1 hai?
@approach
Pehle impossible case: `m·k > n` (ye product `long` mein karo, 10^6 × 10^5 int mein nahi aata) → −1. Warna answer `[min(bloomDay), max(bloomDay)]` mein hai (aakhri din sab khil chuke hote hain). `feasible(d)`: left se chalo, khile hue phoolon (`bloomDay[i] <= d`) ki consecutive run gino; run `k` hote hi ek bouquet aur run = 0; band phool pe run = 0. Bouquets `>= m`? Monotonic: din badhe toh har run lambi hi hoti hai. Minimise → first true.

Time: O(n log(max)). Space: O(1).

```java
class Solution {
    public int minDays(int[] bloomDay, int m, int k) {
        if ((long) m * k > bloomDay.length) return -1;      // not enough flowers at all
        int lo = Integer.MAX_VALUE, hi = 0;
        for (int d : bloomDay) {
            lo = Math.min(lo, d);
            hi = Math.max(hi, d);                           // on the last day everything bloomed
        }
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (bouquets(bloomDay, k, mid) >= m) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private int bouquets(int[] bloomDay, int k, int day) {
        int made = 0, run = 0;
        for (int b : bloomDay) {
            if (b <= day) {
                if (++run == k) {                           // k adjacent bloomed flowers
                    made++;
                    run = 0;
                }
            } else {
                run = 0;                                    // adjacency broken
            }
        }
        return made;
    }
}
```
:::

::: practice split-array-largest-sum
@hint
Ulta socho: agar har part ka sum zyada se zyada X allowed ho, toh kam se kam kitne parts banenge? Ye count X ke saath kaise badalta hai?
@approach
"Minimise the maximum" → binary search on answer. `x` = kisi part ka allowed max sum. Range `[max(nums), sum(nums)]`. `feasible(x)`: greedy, current part mein jitna aa sake bharo, `x` cross hone wala ho toh naya part. Parts `<= k`? (k se kam parts bane toh bhi theek: kisi part ko tod ke exactly k bana sakte ho, max badhega nahi, aur `k <= n` given hai.) Monotonic: bada x → parts kam ya same. First true. DP solution O(k·n²) bhi hai, lekin binary search wala chhota aur fast hai.

Time: O(n log(sum)). Space: O(1).

```java
class Solution {
    public int splitArray(int[] nums, int k) {
        int lo = 0, hi = 0;
        for (int x : nums) {
            lo = Math.max(lo, x);                // every part holds at least its biggest element
            hi += x;                             // a single part (sum <= 10^9 fits in int)
        }
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (partsNeeded(nums, mid) <= k) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private int partsNeeded(int[] nums, int maxSum) {
        int parts = 1, sum = 0;
        for (int x : nums) {
            if (sum + x > maxSum) {              // close this part, start a new one
                parts++;
                sum = 0;
            }
            sum += x;
        }
        return parts;
    }
}
```
:::

::: practice time-based-key-value-store
@hint
Ek key ke saare `set` timestamps pehle se increasing order mein aate hain. Toh "timestamp t ya usse pehle ka latest" kaunsa bound hai?
@approach
`HashMap<String, List<Entry>>`: `set` bas list ke end mein append karta hai (timestamps strictly increasing aate hain, toh list apne aap sorted hai). `get(key, t)`: list mein pehla index jahan `ts > t` (upper bound) nikaalo; uska pichhla index answer hai. Woh −1 ho (saare timestamps t se baad ke) ya key hi na ho → `""`. Alternative: `HashMap<String, TreeMap<Integer, String>>` aur `floorEntry(t)`, same complexity aur code chhota, bas memory zyada.

Time: `set` O(1), `get` O(log n). Space: O(total sets).

```java
class TimeMap {
    private record Entry(int ts, String value) {}

    private final Map<String, List<Entry>> map = new HashMap<>();

    public TimeMap() {}

    public void set(String key, String value, int timestamp) {
        map.computeIfAbsent(key, k -> new ArrayList<>()).add(new Entry(timestamp, value));
    }

    public String get(String key, int timestamp) {
        List<Entry> list = map.get(key);
        if (list == null) return "";
        int lo = 0, hi = list.size();            // first index with ts > timestamp
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (list.get(mid).ts() > timestamp) hi = mid;
            else lo = mid + 1;
        }
        return lo == 0 ? "" : list.get(lo - 1).value();   // last entry with ts <= timestamp
    }
}
```
:::

::: practice find-k-closest-elements
@hint
Answer hamesha array ki ek contiguous window (size k) hogi. Window ke start pe binary search socho: do padosi starts `s` aur `s + 1` mein se kaunsa better hai, ye kaunse do elements decide karte hain?
@approach
Window start `s` ki range `[0, n − k]`. Window `[mid, mid + k − 1]` aur `[mid + 1, mid + k]` mein farak sirf do elements ka hai: `arr[mid]` (jaata hai) aur `arr[mid + k]` (aata hai). Agar `x − arr[mid] > arr[mid + k] − x`, toh naya element strictly closer hai, window right khiskao (`lo = mid + 1`). Warna (tie pe chhota element jeetta hai) `hi = mid`. Signed differences use karo, `Math.abs` nahi: abs se `arr[mid] == arr[mid + k]` jaise duplicate cases mein galat direction mil jaati hai. `hi = n − k` kabhi evaluate nahi hota, toh `arr[mid + k]` hamesha valid index hai.

Time: O(log(n − k) + k). Space: O(1) (output ke alawa).

```java
class Solution {
    public List<Integer> findClosestElements(int[] arr, int k, int x) {
        int lo = 0, hi = arr.length - k;         // best window start is in [0, n - k]
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            // arr[mid] leaves, arr[mid + k] enters: shift right only if the newcomer is strictly closer
            if (x - arr[mid] > arr[mid + k] - x) lo = mid + 1;
            else hi = mid;
        }
        List<Integer> res = new ArrayList<>();
        for (int i = lo; i < lo + k; i++) res.add(arr[i]);
        return res;
    }
}
```
:::

::: practice sqrtx
@hint
Answer woh sabse bada m hai jiska `m * m <= x`. Ye "last true" hai. Aur `m * m` kis type mein compute karoge?
@approach
Predicate `m * m > x` m ke saath `F F F T T T` hai. First true nikaalo aur 1 ghatao (last true = first false − 1). Range `[0, x + 1)`, sab `long` mein, kyunki `x` 2^31 − 1 tak hai aur `mid * mid` int mein overflow karega. Newton's method bhi ek option hai, lekin interview mein binary search hi expected hai.

Time: O(log x). Space: O(1).

```java
class Solution {
    public int mySqrt(int x) {
        long lo = 0, hi = (long) x + 1;          // first m with m * m > x lies in [0, x + 1]
        while (lo < hi) {
            long mid = lo + (hi - lo) / 2;
            if (mid * mid > x) hi = mid;
            else lo = mid + 1;
        }
        return (int) (lo - 1);                   // last m with m * m <= x
    }
}
```
:::

::: practice search-in-rotated-sorted-array-ii
@hint
Tutorial wala "ek half sorted hai" logic tab tootega jab `nums[lo]`, `nums[mid]`, `nums[hi]` teeno barabar hon. Us case mein kaunsa move hamesha safe hai?
@approach
Same as distinct version, bas ek extra case: `nums[lo] == nums[mid] == nums[hi]` (aur `nums[mid]` target nahi hai) → sorted half decide nahi ho sakta, toh `lo++` aur `hi--`. Ye safe hai kyunki dono ends ki value `nums[mid]` ke barabar hai, jo target nahi hai. Baaki cases mein `nums[lo] <= nums[mid]` se left half sorted maano, warna right, aur tutorial jaisa range check. Worst case (lagbhag sab equal) O(n), aur isse better possible nahi.

Time: O(log n) average, O(n) worst. Space: O(1).

```java
class Solution {
    public boolean search(int[] nums, int target) {
        int lo = 0, hi = nums.length - 1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] == target) return true;
            if (nums[lo] == nums[mid] && nums[mid] == nums[hi]) {
                lo++;                                   // can't tell which half is sorted:
                hi--;                                   // drop two copies that are not the target
            } else if (nums[lo] <= nums[mid]) {         // left half [lo..mid] is sorted
                if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
                else lo = mid + 1;
            } else {                                    // right half [mid..hi] is sorted
                if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
                else hi = mid - 1;
            }
        }
        return false;
    }
}
```
:::

::: practice find-the-smallest-divisor-given-a-threshold
@hint
Divisor badhaoge toh sum ka kya hoga? Aur sabse bada divisor jiski kabhi zaroorat padegi, woh kitna hai?
@approach
Smallest `d` jahan Σ ceil(nums[i] / d) `<= threshold`. Range `[1, max(nums)]`: `d = max` pe har term 1 hai, sum = n, aur `n <= threshold` given hai, toh max pakka feasible. Monotonic: d badha → har term ghata ya same. First true. `d = 1` pe sum 5 × 10^10 tak jaata hai, toh `long` ya early exit.

Time: O(n log(max)). Space: O(1).

```java
class Solution {
    public int smallestDivisor(int[] nums, int threshold) {
        int lo = 1, hi = 0;
        for (int x : nums) hi = Math.max(hi, x);  // d = max gives sum = n <= threshold
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (sumOfCeils(nums, mid, threshold) <= threshold) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private long sumOfCeils(int[] nums, int d, int threshold) {
        long sum = 0;
        for (int x : nums) {
            sum += (x - 1) / d + 1;               // ceil(x / d) for x >= 1
            if (sum > threshold) break;           // already too big
        }
        return sum;
    }
}
```
:::

::: practice first-bad-version
@hint
`isBadVersion(v)` versions pe `F F F T T T` deta hai. Bas pehla T chahiye. Lekin n 2^31 − 1 tak ja sakta hai, mid kaise nikaaloge?
@approach
Pure first-true template. `lo = 1`, `hi = n` (version n pakka bad hai, toh use test karne ki zaroorat nahi, woh known-T sentinel hai). `isBadVersion(mid)` true → `hi = mid`, warna `lo = mid + 1`. Asli trap overflow hai: `(lo + hi) / 2` n ≈ 2^31 pe negative ho jaata hai aur code hang/TLE karta hai. `lo + (hi - lo) / 2` likho.

Time: O(log n) API calls. Space: O(1).

```java
/* The isBadVersion API is defined in the parent class VersionControl.
      boolean isBadVersion(int version); */

public class Solution extends VersionControl {
    public int firstBadVersion(int n) {
        int lo = 1, hi = n;                      // version n is known to be bad
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;        // (lo + hi) / 2 overflows near 2^31
            if (isBadVersion(mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }
}
```
:::

::: practice guess-number-higher-or-lower
@hint
`guess(mid)` khud batata hai ki kis taraf jaana hai. Ye exact-match wala 3-way case hai. Return values ka matlab dhyaan se padho.
@approach
Closed range `[1, n]`, `while (lo <= hi)`. `guess(mid)`: 0 → mil gaya. −1 → tumhara guess bada hai (`mid > pick`), `hi = mid - 1`. 1 → guess chhota hai, `lo = mid + 1`. Sign ulta padhna sabse common galti hai. n 2^31 − 1 tak hai, toh `lo + (hi - lo) / 2`.

Time: O(log n). Space: O(1).

```java
public class Solution extends GuessGame {
    // guess(num): -1 if num > pick, 1 if num < pick, 0 if num == pick
    public int guessNumber(int n) {
        int lo = 1, hi = n;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            int res = guess(mid);
            if (res == 0) return mid;
            if (res < 0) hi = mid - 1;           // my guess is too high
            else lo = mid + 1;                   // my guess is too low
        }
        return -1;                               // unreachable for valid input
    }
}
```
:::

::: practice valid-perfect-square
@hint
Sqrt(x) wala hi kaam hai, bas end mein ek check. Library `Math.sqrt` allowed nahi hai.
@approach
Pehla `m` dhoondho jahan `m * m >= num` (lower bound, range `[1, num]`; `num` khud hamesha is condition ko poora karta hai). Phir check `m * m == num`. Sab `long` mein. Ek O(√n) trick bhi hai (1 + 3 + 5 + ... odd numbers ka sum perfect square hota hai), lekin binary search O(log n) hai.

Time: O(log num). Space: O(1).

```java
class Solution {
    public boolean isPerfectSquare(int num) {
        long lo = 1, hi = num;                   // first m with m * m >= num
        while (lo < hi) {
            long mid = lo + (hi - lo) / 2;
            if (mid * mid >= num) hi = mid;
            else lo = mid + 1;
        }
        return lo * lo == num;
    }
}
```
:::

::: practice arranging-coins
@hint
k poori rows banane ke liye kitne coins chahiye? Woh formula k ke saath badhta hai, toh sabse bada k dhoondho jo n mein fit ho.
@approach
k complete rows ke liye `k(k + 1) / 2` coins chahiye. Sabse bada k jahan `k(k + 1) / 2 <= n` → last true = (pehla k jahan `k(k + 1) / 2 > n`) − 1. Range `[0, n + 1)`, sab `long` mein (`mid * (mid + 1)` int mein overflow karega). O(1) formula `floor((√(8n + 1) − 1) / 2)` bhi hai, lekin floating point precision ka dhyaan rakhna padta hai.

Time: O(log n). Space: O(1).

```java
class Solution {
    public int arrangeCoins(int n) {
        long lo = 0, hi = (long) n + 1;          // first k with k(k+1)/2 > n lies in [0, n + 1]
        while (lo < hi) {
            long mid = lo + (hi - lo) / 2;
            if (mid * (mid + 1) / 2 > n) hi = mid;
            else lo = mid + 1;
        }
        return (int) (lo - 1);                   // last k with k(k+1)/2 <= n
    }
}
```
:::

::: practice peak-index-in-a-mountain-array
@hint
Mountain mein pehle strictly chadhai hai, phir strictly utraai. `arr[i] > arr[i + 1]` predicate i ke saath kaisa dikhta hai?
@approach
Mountain mein `arr[i] > arr[i + 1]` sach mein monotonic hai: chadhai pe F, utraai pe T. Peak = first true. Find Peak Element wala hi code: `lo = 0, hi = n − 1`, `arr[mid] > arr[mid + 1]` → `hi = mid`, warna `lo = mid + 1`. `mid < hi` hai, toh `mid + 1` valid index.

Time: O(log n). Space: O(1).

```java
class Solution {
    public int peakIndexInMountainArray(int[] arr) {
        int lo = 0, hi = arr.length - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] > arr[mid + 1]) hi = mid;   // on the way down: peak is mid or left
            else lo = mid + 1;                       // on the way up: peak is right
        }
        return lo;
    }
}
```
:::

::: practice find-in-mountain-array
@hint
Mountain ko peak pe todo toh do sorted arrays milte hain: ek ascending, ek descending. Minimum index chahiye, toh pehle kaunsa half dekhoge?
@approach
Teen binary searches, sab first-true template se: (1) peak = pehla i jahan `get(i) > get(i + 1)`. (2) Ascending part `[0, peak]` mein lower bound (`get(i) >= target`); mila toh return, kyunki left half ke indices hamesha chhote hain. (3) Descending part `[peak + 1, n − 1]` mein predicate ulta: pehla i jahan `get(i) <= target`, phir equality check. Total ≈ 2·14 + 15 + 15 ≈ 58 `get` calls (n = 10^4 pe), 100 ki limit ke andar. `length()` ek baar call karke variable mein rakho.

Time: O(log n) calls. Space: O(1).

```java
class Solution {
    public int findInMountainArray(int target, MountainArray mountainArr) {
        int n = mountainArr.length();
        // 1. peak = first i with a[i] > a[i + 1]
        int lo = 0, hi = n - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (mountainArr.get(mid) > mountainArr.get(mid + 1)) hi = mid;
            else lo = mid + 1;
        }
        int peak = lo;
        // 2. ascending part [0, peak]: first i with a[i] >= target
        lo = 0;
        hi = peak;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (mountainArr.get(mid) >= target) hi = mid;
            else lo = mid + 1;
        }
        if (mountainArr.get(lo) == target) return lo;
        // 3. descending part [peak + 1, n - 1]: first i with a[i] <= target
        lo = peak + 1;
        hi = n - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (mountainArr.get(mid) <= target) hi = mid;
            else lo = mid + 1;
        }
        return mountainArr.get(lo) == target ? lo : -1;
    }
}
```
:::

::: practice kth-missing-positive-number
@hint
Index i tak pahunchte-pahunchte kitne positive numbers miss ho chuke hain? Woh count `arr[i]` aur `i` se ek formula mein nikalta hai.
@approach
`arr[i]` tak `1..arr[i]` mein `arr[i]` numbers hain, jinmein se `i + 1` array mein hain. Toh `missing(i) = arr[i] − (i + 1)`, aur array strictly increasing hone se ye non-decreasing hai. Pehla `i` dhoondho jahan `missing(i) >= k` (range `[0, n]`). Answer `lo + k`: answer se pehle `lo` array elements aate hain aur `k` missing numbers, toh answer = `lo + k`. Linear O(n) bhi chal jaata hai (n ≤ 1000), lekin follow-up log maangta hai.

Time: O(log n). Space: O(1).

```java
class Solution {
    public int findKthPositive(int[] arr, int k) {
        int lo = 0, hi = arr.length;             // first i with arr[i] - (i + 1) >= k
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] - (mid + 1) >= k) hi = mid;
            else lo = mid + 1;
        }
        return lo + k;                           // lo array values and k missing numbers come first
    }
}
```
:::

::: practice magnetic-force-between-two-balls
@hint
"Minimum force maximise karo" = maximise the minimum. Ek given gap d ke saath m balls rakh paoge ya nahi, ye greedy kaise check karega? Positions sorted hain kya?
@approach
Pehle positions sort karo. `feasible(d)`: pehli ball sabse left basket mein, phir har agli ball pehli aisi basket mein jo last ball se `>= d` door ho; count `>= m`? Greedy optimal hai kyunki har ball ko jitna left ho sake rakhne se aage ke liye sabse zyada jagah bachti hai. Monotonic: gap d chalta hai toh d − 1 bhi chalega (`T T T F F F`). Maximise → first false − 1. `d = 1` hamesha chalta hai (positions distinct, `m <= n`), aur `span / (m − 1) + 1` kabhi nahi chalta (m balls ka min gap average gap se bada nahi ho sakta), toh wahi sentinel `hi` hai.

Time: O(n log n + n log(span)). Space: O(1) (sort ke alawa).

```java
class Solution {
    public int maxDistance(int[] position, int m) {
        Arrays.sort(position);
        int n = position.length;
        int lo = 1, hi = (position[n - 1] - position[0]) / (m - 1) + 1;  // hi: a gap that surely fails
        while (lo < hi) {                        // first gap d that does NOT fit
            int mid = lo + (hi - lo) / 2;
            if (!canPlace(position, m, mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo - 1;                           // last gap that fits
    }

    private boolean canPlace(int[] pos, int m, int d) {
        int count = 1, last = pos[0];            // greedy: first ball in the leftmost basket
        for (int i = 1; i < pos.length && count < m; i++) {
            if (pos[i] - last >= d) {
                count++;
                last = pos[i];
            }
        }
        return count >= m;
    }
}
```
:::

::: practice minimized-maximum-of-products-distributed-to-any-store
@hint
Maan lo kisi bhi store ko zyada se zyada x items milne hain. Ek product type ke q items ke liye kitne stores lagenge?
@approach
"Minimise the maximum" → binary search on answer. `feasible(x)`: har product type ko `ceil(q / x)` stores chahiye; Σ `<= n`? Range `[1, max(quantities)]` (x = max pe har type ek store, total m ≤ n). Monotonic: x bada → stores kam. First true. Sum `x = 1` pe 10^10 tak jaata hai, toh `long` ya early exit.

Time: O(m log(max)). Space: O(1).

```java
class Solution {
    public int minimizedMaximum(int n, int[] quantities) {
        int lo = 1, hi = 0;
        for (int q : quantities) hi = Math.max(hi, q);   // x = max needs m <= n stores
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (storesNeeded(quantities, mid, n) <= n) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private long storesNeeded(int[] quantities, int x, int n) {
        long stores = 0;
        for (int q : quantities) {
            stores += (q - 1) / x + 1;           // ceil(q / x)
            if (stores > n) break;               // already too many
        }
        return stores;
    }
}
```
:::

::: practice count-negative-numbers-in-a-sorted-matrix
@hint
Rows aur columns dono non-increasing hain. Ek row mein negatives kahan se shuru hote hain, aur upar wali row mein woh boundary kis taraf khiskegi?
@approach
**Staircase** bottom-left `(m − 1, 0)` se. `grid[r][c] < 0` → is row mein `c` se aage sab negative: `count += n − c`, phir upar jao (`r--`); upar wali row mein negatives `c` ya usse right se hi shuru honge, toh `c` wahi rehta hai. Warna `c++`. Har step ek row ya column khatam. Alternative: har row pe binary search se pehla negative, O(m log n).

Time: O(m + n). Space: O(1).

```java
class Solution {
    public int countNegatives(int[][] grid) {
        int m = grid.length, n = grid[0].length;
        int r = m - 1, c = 0, count = 0;         // start at the bottom-left corner
        while (r >= 0 && c < n) {
            if (grid[r][c] < 0) {
                count += n - c;                  // the rest of this row is negative too
                r--;                             // the row above starts its negatives at c or later
            } else {
                c++;
            }
        }
        return count;
    }
}
```
:::

::: practice kth-smallest-element-in-a-sorted-matrix
@hint
Index pe nahi, **values** pe binary search karo. Kisi value x ke liye "matrix mein kitne elements `<= x` hain" kitni jaldi gin sakte ho?
@approach
Binary search on value. Range `[matrix[0][0], matrix[n−1][n−1]]`. `count(x)` staircase se O(n): bottom-left se, `matrix[r][c] <= x` → us column mein `r + 1` elements gino aur right jao, warna upar jao. Pehla x jahan `count(x) >= k` = answer (concept wala tip: ye x matrix ka actual element hota hai). Values −10^9..10^9 hain, toh `hi − lo` 2 × 10^9 tak jaata hai: `lo`, `hi`, `mid` `long` mein rakho. Min-heap approach O(k log n) bhi chalta hai.

Time: O(n log(range)). Space: O(1).

```java
class Solution {
    public int kthSmallest(int[][] matrix, int k) {
        int n = matrix.length;
        long lo = matrix[0][0], hi = matrix[n - 1][n - 1];  // long: hi - lo can exceed int range
        while (lo < hi) {
            long mid = lo + (hi - lo) / 2;
            if (countAtMost(matrix, mid) >= k) hi = mid;
            else lo = mid + 1;
        }
        return (int) lo;
    }

    // Staircase from the bottom-left corner: how many elements are <= x, in O(n).
    private int countAtMost(int[][] matrix, long x) {
        int n = matrix.length, r = n - 1, c = 0, count = 0;
        while (r >= 0 && c < n) {
            if (matrix[r][c] <= x) {
                count += r + 1;                  // this cell and everything above it in column c
                c++;
            } else {
                r--;
            }
        }
        return count;
    }
}
```
:::

::: practice find-minimum-in-rotated-sorted-array-ii
@hint
Tutorial wala code `nums[mid]` ko `nums[hi]` se compare karta hai. Dono barabar hon toh kya tum pakka bol sakte ho ki `nums[hi]` ko hata dene se minimum value nahi khoyegi?
@approach
Find Minimum (distinct) wala hi code, ek extra case ke saath: `nums[mid] == nums[hi]` → `hi--`. Safe kyun? `nums[hi]` ki ek copy `nums[mid]` pe range ke andar bachi hai, toh minimum **value** nahi khoti. `>` → `lo = mid + 1`, `<` → `hi = mid`. Worst case (jaise `[1, 1, 1, 0, 1]` type arrays) O(n). Interview mein bolo ki duplicates ke saath O(n) se better possible nahi, kyunki equal values kuch nahi batati.

Time: O(log n) average, O(n) worst. Space: O(1).

```java
class Solution {
    public int findMin(int[] nums) {
        int lo = 0, hi = nums.length - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (nums[mid] > nums[hi]) lo = mid + 1;       // the drop is right of mid
            else if (nums[mid] < nums[hi]) hi = mid;      // [mid..hi] sorted: min at mid or left
            else hi--;                                    // equal: nums[hi] has a copy at mid
        }
        return nums[lo];
    }
}
```
:::

::: practice successful-pairs-of-spells-and-potions
@hint
Har spell ke liye potions mein ek threshold hai jiske upar wale saare potions successful hain. Potions sorted hon toh woh threshold kaise milega?
@approach
Potions ek baar sort karo. Har spell `s` ke liye pehla index dhoondho jahan `s * potions[i] >= success` (lower bound); successful pairs = `m − index`. Product `long` mein karo (10^5 × 10^5 = 10^10). Alternative: required potion `ceil(success / s)` nikaal ke us value ka lower bound. Spells ko bhi sort karke two pointers lagaana bhi ek tareeka hai, lekin original order wapas laana padta hai.

Time: O((n + m) log m). Space: O(1) (output aur sort ke alawa).

```java
class Solution {
    public int[] successfulPairs(int[] spells, int[] potions, long success) {
        Arrays.sort(potions);
        int m = potions.length;
        int[] res = new int[spells.length];
        for (int i = 0; i < spells.length; i++) {
            long s = spells[i];
            int lo = 0, hi = m;                  // first potion with s * p >= success
            while (lo < hi) {
                int mid = lo + (hi - lo) / 2;
                if (s * potions[mid] >= success) hi = mid;
                else lo = mid + 1;
            }
            res[i] = m - lo;
        }
        return res;
    }
}
```
:::

::: practice minimum-time-to-complete-trips
@hint
Time t tak bus i kitne trips kar leti hai? Time badhne pe total trips ka kya hota hai? Aur kitna time pakka kaafi hai?
@approach
`trips(t) = Σ t / time[i]`. Minimum t jahan `trips(t) >= totalTrips`. Range `[1, min(time) · totalTrips]` (sabse fast bus akeli itne time mein sab trips kar legi), jo 10^14 tak jaata hai, toh sab `long`. Feasible mein **early exit zaroori hai**: bina uske Σ `long` ko bhi overflow kar sakta hai (10^5 buses × 10^14). Monotonic: zyada time → zyada trips. First true.

Time: O(n log(range)). Space: O(1).

```java
class Solution {
    public long minimumTime(int[] time, int totalTrips) {
        long minT = Long.MAX_VALUE;
        for (int t : time) minT = Math.min(minT, t);
        long lo = 1, hi = minT * totalTrips;      // the fastest bus alone finishes by then
        while (lo < hi) {
            long mid = lo + (hi - lo) / 2;
            if (enoughTrips(time, totalTrips, mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private boolean enoughTrips(int[] time, int totalTrips, long t) {
        long trips = 0;
        for (int x : time) {
            trips += t / x;
            if (trips >= totalTrips) return true; // early exit also prevents overflow
        }
        return false;
    }
}
```
:::

::: practice maximum-candies-allocated-to-k-children
@hint
Har bachche ko x candies dene hain. Ek pile se kitne bachchon ka kaam ho jaata hai? "x maximise karo" ka matlab kaunsa variant?
@approach
`feasible(x)`: Σ `candies[i] / x` `>= k`? (k 10^12 tak hai, toh `long`.) Monotonic: x chalta hai toh x − 1 bhi. Maximise → first false − 1. Range `[1, max + 1)`; `max + 1` pakka infeasible sentinel hai. Agar x = 1 bhi nahi chalta (total candies < k), toh template `lo = 1` deta hai aur answer `lo − 1 = 0`, bina kisi special case ke.

Time: O(n log(max)). Space: O(1).

```java
class Solution {
    public int maximumCandies(int[] candies, long k) {
        int max = 0;
        for (int c : candies) max = Math.max(max, c);
        int lo = 1, hi = max + 1;                // first x that does NOT work lies in [1, max + 1]
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (!canGive(candies, k, mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo - 1;                           // last x that works (0 if even x = 1 fails)
    }

    private boolean canGive(int[] candies, long k, int x) {
        long children = 0;
        for (int c : candies) {
            children += c / x;
            if (children >= k) return true;
        }
        return false;
    }
}
```
:::

::: practice kth-smallest-number-in-multiplication-table
@hint
Table mein 9 × 10^8 tak cells ho sakte hain, use banana mat. Kisi value x ke liye row i mein kitne numbers `<= x` hain, kya ek formula se nikal sakta hai?
@approach
Binary search on value, Kth Smallest in a Sorted Matrix jaisa. Row i (1-indexed) mein `i, 2i, ..., n·i` hain, toh usmein `<= x` wale `min(x / i, n)` hain. `count(x) = Σ_{i=1..m} min(x / i, n)`, O(m). Pehla x in `[1, m·n]` jahan `count(x) >= k` = answer. `m·n <= 9 × 10^8` int mein fit hai.

Time: O(m log(m·n)). Space: O(1).

```java
class Solution {
    public int findKthNumber(int m, int n, int k) {
        int lo = 1, hi = m * n;                  // m * n <= 9 * 10^8 fits in int
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (countAtMost(m, n, mid) >= k) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private int countAtMost(int m, int n, int x) {
        int count = 0;
        for (int i = 1; i <= m; i++) {
            count += Math.min(x / i, n);         // row i is i, 2i, ..., n*i
        }
        return count;
    }
}
```
:::

::: quiz
@q Sorted array `a` pe in mein se kaunsa predicate binary search ke liye **monotonic nahi** hai?
@options
- `a[i] >= 10`
- `a[i] > 10`
- `a[i] == 10`
- `2 * a[i] > 25`
@answer 3
@explain `a[i] == 10` ka pattern `F F T T F F` ho sakta hai (10 ke baad bade numbers pe phir F). Binary search ko ek hi flip point chahiye. Isliye exact match bhi lower bound (`>=`) se karte hain aur end mein equality check karte hain.
:::

::: quiz
@q `a = [2, 4, 4, 4, 7]` aur `t = 4` pe ye code kya return karega?
```java nocheck
int lo = 0, hi = a.length;
while (lo < hi) {
    int mid = lo + (hi - lo) / 2;
    if (a[mid] > t) hi = mid;
    else lo = mid + 1;
}
return lo;
```
@options
- 1
- 3
- 4
- 5
@answer 3
@explain Ye upper bound hai: pehla index jahan `a[i] > 4`, yaani index 4 (value 7). Last occurrence of 4 = `4 − 1 = 3`, aur lower bound (`>=`) 1 deta. Count of 4 = 4 − 1 = 3.
:::

::: quiz
@q Ye "last true" code kab infinite loop mein phansega?
```java nocheck
while (lo < hi) {
    int mid = lo + (hi - lo) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid - 1;
}
```
@options
- Jab range mein sirf 1 element bacha ho
- Jab `hi == lo + 1` ho aur `ok(lo)` true ho
- Jab `ok` hamesha false return kare
- Kabhi nahi, ye code safe hai
@answer 2
@explain Do elements bache hon toh floor mid = `lo`. `ok(lo)` true hua toh `lo = mid = lo`, kuch nahi badla, aur yahi hamesha repeat hoga. `lo = mid` wali branch ke saath ceil mid (`lo + (hi - lo + 1) / 2`) chahiye, ya phir "first false − 1" wala template use karo.
:::

::: quiz
@q `int[] a = {10, 20, 30, 40};` ke liye `Arrays.binarySearch(a, 25)` kya return karta hai?
@options
- -2
- -3
- 2
- 1
@answer 2
@explain 25 nahi mila. Uska insertion point 2 hai (pehla element jo 25 se bada hai, yaani 30, index 2 pe). Return value `-(insertionPoint) - 1 = -3`. Decode: `-(-3) - 1 = 2`.
:::

::: quiz
@q "Array ko k contiguous parts mein baanto taaki sabse bade part ka sum minimum ho." Sabse pehle kaunsa approach socho?
@options
- Sliding window
- Binary search on answer + greedy feasibility check
- Sort karke two pointers
- Prefix sum + HashMap
@answer 2
@explain "Minimise the maximum" binary search on answer ka classic signal hai. Answer space = `[max element, total sum]`, `feasible(x)` = greedy se gino kitne parts lagenge jab har part ka sum ≤ x ho, aur check karo ki ≤ k. Sort karna toh contiguous parts ka matlab hi bigaad dega.
:::

::: quiz
@q Koko Eating Bananas (n piles, sabse badi pile M) ke binary-search-on-answer solution ki time complexity kya hai?
@options
- O(n log n)
- O(log M)
- O(n log M)
- O(n · M)
@answer 3
@explain Speed ki range `[1, M]` pe binary search: log M steps. Har step pe feasibility check saari piles pe chalta hai: O(n). Total O(n log M). Sirf "O(log n)" bolna interview mein galat maana jaayega.
:::

::: quiz
@q Find Minimum in Rotated Sorted Array mein hum `nums[mid]` ko `nums[hi]` se compare karte hain, `nums[lo]` se nahi. Kyun?
@options
- `nums[lo]` se compare karne pe overflow hota hai
- Bina rotate hue array (jaise `[1, 2, 3, 4, 5]`) pe `nums[lo]` wala comparison galat side bhej deta hai
- `nums[hi]` wala comparison O(1) hai, `nums[lo]` wala O(n)
- Koi farak nahi, dono hamesha same answer dete hain
@answer 2
@explain Unrotated array pe `nums[mid] > nums[lo]` true hota hai, toh "left sorted hai, right jao" wali soch minimum (index 0) se door le jaati hai. Right end ke saath `nums[mid] < nums[hi]` ka matlab saaf hai: `[mid..hi]` sorted, min mid ya left mein.
:::

::: quiz
@q Matrix ki har row sorted hai aur har column bhi sorted hai, lekin rows aapas mein overlap karti hain. Staircase search kis corner se shuru karoge?
@options
- Top-left
- Top-right
- Center
- Bottom-right
@answer 2
@explain Top-right se left jaao toh values ghatti hain, neeche jaao toh badhti hain, toh har comparison ek poori row ya column khatam karta hai: O(m + n). Bottom-left bhi chalta hai (mirror). Top-left aur bottom-right pe dono directions mein values ek jaisi badalti hain, decide nahi kar sakte.
:::

::: quiz
@q `int lo = 1_500_000_000, hi = 2_000_000_000;` ke saath `int mid = (lo + hi) / 2;` ka kya hoga?
@options
- `mid = 1750000000`
- `lo + hi` overflow hoke negative ban jaata hai, mid galat (negative) aata hai
- Compile error
- `ArithmeticException` throw hota hai
@answer 2
@explain `lo + hi = 3.5 × 10^9` int ki limit (≈ 2.147 × 10^9) se bada hai, toh silently wrap hoke negative ho jaata hai. Java int overflow pe exception nahi deta. Fix: `lo + (hi - lo) / 2`, ya `(lo + hi) >>> 1`, ya `long`.
:::

::: quiz
@q Rotated sorted array **with duplicates** mein target dhoondhne ki worst-case time complexity kya hai?
@options
- O(log n)
- O(n)
- O(n log n)
- O(1)
@answer 2
@explain `[1, 1, 1, 0, 1, 1, 1]` jaise input mein `nums[lo] == nums[mid] == nums[hi]` hota hai aur koi comparison nahi batata ki drop kis taraf hai. Hum ends ko ek-ek karke hataate hain, toh worst case O(n). Aur koi bhi algorithm isse better nahi kar sakta, kyunki akela alag element kahin bhi chhupa ho sakta hai.
:::

::: drill w-bs-iterative-recursive
@problem
Ek sorted (increasing) array `arr` aur ek `target` diya hai. Target ka index return karo, aur agar woh array mein nahi hai toh `-1`. Do version likhne hain: ek `while` loop wala (iterative) aur ek recursive. Dono ka answer same aana chahiye.

`arr = [3, 7, 11, 15, 22, 30]`

| target | Output (iterative, recursive) |
|---|---|
| 15 | 3 3 |
| 4 | -1 -1 |
| 30 | 5 5 |
@hint
Range `[lo, hi]` rakho. `mid` pe value target se badi hai toh right half bekaar hai, chhoti hai toh left half bekaar hai. Recursive version mein `lo` aur `hi` parameters ban jaate hain.
@solution
Har step mein search space aadha hota hai. `mid = lo + (hi - lo) / 2` likho, `(lo + hi) / 2` nahi, warna bade indexes pe `int` overflow ho sakta hai. Loop `lo <= hi` tak chalta hai, kyunki single element wali range bhi check karni hai. Recursive version bilkul same logic hai: base case `lo > hi` matlab range khaali, return -1.

```java run
public class Main {
    static int searchIterative(int[] arr, int target) {
        int lo = 0, hi = arr.length - 1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;      // avoids int overflow of (lo + hi)
            if (arr[mid] == target) return mid;
            if (arr[mid] < target) lo = mid + 1; // answer can only be on the right
            else hi = mid - 1;                   // answer can only be on the left
        }
        return -1;
    }

    static int searchRecursive(int[] arr, int target, int lo, int hi) {
        if (lo > hi) return -1;                  // empty range: not found
        int mid = lo + (hi - lo) / 2;
        if (arr[mid] == target) return mid;
        if (arr[mid] < target) return searchRecursive(arr, target, mid + 1, hi);
        return searchRecursive(arr, target, lo, mid - 1);
    }

    public static void main(String[] args) {
        int[] arr = {3, 7, 11, 15, 22, 30};
        for (int target : new int[]{15, 4, 30}) {
            System.out.println(searchIterative(arr, target) + " " + searchRecursive(arr, target, 0, arr.length - 1));
        }
    }
}
```

```output
3 3
-1 -1
5 5
```

Time: O(log n) — har step mein range aadhi. Space: O(1) iterative, O(log n) recursive (call stack ki depth).
:::

::: drill w-bs-lower-bound
@problem
Sorted array `arr` aur ek number `x` diya hai. **Lower bound** nikalo: sabse chhota index `i` jahan `arr[i] >= x`. Agar aisa koi index nahi hai (saare elements `x` se chhote hain), toh `n` (array ki length) return karo.

`arr = [1, 2, 2, 3, 5, 8]`

| x | Output |
|---|---|
| 2 | 1 |
| 4 | 4 |
| 9 | 6 |
| 0 | 0 |
@hint
`arr[mid] >= x` hai toh `mid` ek possible answer hai, use note karo aur left mein aur chhota index dhoondho.
@solution
Answer variable `ans = n` se shuru karo. Jab bhi `arr[mid] >= x` mile, `ans = mid` karo aur `hi = mid - 1` (shayad left mein bhi koi `>= x` ho). Warna `lo = mid + 1`. Trap: duplicate mile toh ruk mat jaana, lower bound hamesha **pehla** valid index hai. Java mein `Arrays.binarySearch` duplicates ke saath koi bhi index de sakta hai, isliye interview mein lower bound khud likhna aana chahiye.

```java run
public class Main {
    static int lowerBound(int[] arr, int x) {
        int lo = 0, hi = arr.length - 1, ans = arr.length; // default: no element >= x
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] >= x) {
                ans = mid;      // candidate, but look for a smaller index
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        int[] arr = {1, 2, 2, 3, 5, 8};
        for (int x : new int[]{2, 4, 9, 0}) System.out.println(lowerBound(arr, x));
    }
}
```

```output
1
4
6
0
```

Time: O(log n). Space: O(1).
:::

::: drill w-bs-upper-bound
@problem
Sorted array `arr` aur number `x` diya hai. **Upper bound** nikalo: sabse chhota index `i` jahan `arr[i] > x` (strictly bada). Aisa index na ho toh `n` return karo.

`arr = [1, 2, 2, 3, 5, 8]`

| x | Output |
|---|---|
| 2 | 3 |
| 5 | 5 |
| 8 | 6 |
| 0 | 0 |
@hint
Lower bound wala code hi hai, bas condition `>=` ki jagah `>` ho jaati hai.
@solution
Lower bound se sirf ek character ka farak: `arr[mid] > x` pe answer note karo aur left jao. Upper bound ka matlab hai "x ke saare copies ke just baad wala index". Yaad rakhne ka trick: `upperBound(x) - lowerBound(x)` = x kitni baar aaya.

```java run
public class Main {
    static int upperBound(int[] arr, int x) {
        int lo = 0, hi = arr.length - 1, ans = arr.length;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] > x) {   // strictly greater: the only change from lower bound
                ans = mid;
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        int[] arr = {1, 2, 2, 3, 5, 8};
        for (int x : new int[]{2, 5, 8, 0}) System.out.println(upperBound(arr, x));
    }
}
```

```output
3
5
6
0
```

Time: O(log n). Space: O(1).
:::

::: drill w-bs-floor-ceil
@problem
Sorted array `arr` aur number `x` diya hai. Do cheezein nikalo:
- **Floor**: array ka sabse bada element jo `<= x` ho.
- **Ceil**: array ka sabse chhota element jo `>= x` ho.

Jo exist na kare uske liye `-1` print karo.

`arr = [10, 20, 30, 40, 50]`

| x | Output |
|---|---|
| 25 | floor=20 ceil=30 |
| 30 | floor=30 ceil=30 |
| 5 | floor=-1 ceil=10 |
| 55 | floor=50 ceil=-1 |
@hint
Do alag binary search. Floor ke liye `arr[mid] <= x` mile toh answer note karo aur right jao (bada chahiye). Ceil ke liye ulta.
@solution
Floor: `arr[mid] <= x` hai toh `mid` wali value ek candidate hai, lekin shayad right mein isse bada bhi `<= x` mil jaaye, toh `lo = mid + 1`. Ceil: `arr[mid] >= x` pe candidate note karo aur `hi = mid - 1`. Dhyaan do: ceil basically lower bound wali value hai. Trap: answer variable ko `-1` se initialise karna mat bhoolna, warna "exist nahi karta" wala case galat print hoga.

```java run
public class Main {
    static int floor(int[] arr, int x) {
        int lo = 0, hi = arr.length - 1, ans = -1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] <= x) {
                ans = arr[mid];   // candidate; try to find a bigger one on the right
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return ans;
    }

    static int ceil(int[] arr, int x) {
        int lo = 0, hi = arr.length - 1, ans = -1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] >= x) {
                ans = arr[mid];   // candidate; try to find a smaller one on the left
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        int[] arr = {10, 20, 30, 40, 50};
        for (int x : new int[]{25, 30, 5, 55}) {
            System.out.println("floor=" + floor(arr, x) + " ceil=" + ceil(arr, x));
        }
    }
}
```

```output
floor=20 ceil=30
floor=30 ceil=30
floor=-1 ceil=10
floor=50 ceil=-1
```

Time: O(log n) har query. Space: O(1).
:::

::: drill w-bs-count-occurrences
@problem
Sorted array `arr` aur number `x` diya hai. Batao `x` array mein kitni baar aata hai. Linear scan nahi, O(log n) chahiye.

`arr = [1, 2, 2, 2, 3, 4, 4, 7]`

| x | Output |
|---|---|
| 2 | 3 |
| 4 | 2 |
| 5 | 0 |
@hint
Sorted array mein saare `x` ek saath baithe hote hain. Pehla `x` kahan se shuru hota hai aur `x` ke baad wala element kahan se?
@solution
Count = `upperBound(x) - lowerBound(x)`. Lower bound pehle `x` ka index deta hai (ya jahan `x` hona chahiye tha), upper bound `x` ke block ke just baad ka. `x` na ho toh dono same index denge aur farak 0. Trap: pehle `x` dhoondh ke phir left-right linear chalna, woh worst case O(n) ho jaata hai (jab poora array `x` hi ho).

```java run
public class Main {
    // first index with arr[i] >= x (or n)
    static int lowerBound(int[] arr, int x) {
        int lo = 0, hi = arr.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] >= x) hi = mid; else lo = mid + 1;
        }
        return lo;
    }

    // first index with arr[i] > x (or n)
    static int upperBound(int[] arr, int x) {
        int lo = 0, hi = arr.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] > x) hi = mid; else lo = mid + 1;
        }
        return lo;
    }

    static int countOccurrences(int[] arr, int x) {
        return upperBound(arr, x) - lowerBound(arr, x);
    }

    public static void main(String[] args) {
        int[] arr = {1, 2, 2, 2, 3, 4, 4, 7};
        for (int x : new int[]{2, 4, 5}) System.out.println(countOccurrences(arr, x));
    }
}
```

```output
3
2
0
```

Time: O(log n) — do binary search. Space: O(1).

Note: yahan bounds ko `lo < hi` + `hi = mid` style mein likha hai (half-open range `[lo, hi)`). Pichle drills ka `ans` variable style aur ye style dono sahi hain, ek pakka kar lo.
:::

::: drill w-bs-rotation-count
@problem
Ek sorted array (saare elements distinct) ko kuch baar right rotate kiya gaya hai. Batao kitni baar rotate hua. Example: `[2, 3, 6, 12, 15, 18]` ko 2 baar right rotate karo toh `[15, 18, 2, 3, 6, 12]` banta hai.

| Input | Output |
|---|---|
| [15, 18, 2, 3, 6, 12] | 2 |
| [3, 4, 5, 1, 2] | 3 |
| [1, 2, 3, 4] | 0 |
@hint
Rotation count = sabse chhote element ka index. Minimum kis half mein hai, yeh `arr[mid]` aur `arr[hi]` compare karke pata chalta hai.
@solution
Original array ka pehla element (minimum) rotate hoke index `k` pe pahunch jaata hai, toh answer = minimum ka index. Agar `arr[mid] > arr[hi]` hai, toh beech mein kahin "drop" hai jo mid ke right mein hai, isliye `lo = mid + 1`. Warna `mid` se `hi` tak sorted hai aur minimum `mid` ya uske left mein hai, `hi = mid`. Trap: `arr[mid]` ko `arr[lo]` se compare karna, woh bina rotation wale array pe galat side le jaata hai.

```java run
public class Main {
    static int rotationCount(int[] arr) {
        int lo = 0, hi = arr.length - 1;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (arr[mid] > arr[hi]) lo = mid + 1; // the drop (minimum) is right of mid
            else hi = mid;                         // mid..hi is sorted, minimum is at mid or left
        }
        return lo; // index of the minimum = number of right rotations
    }

    public static void main(String[] args) {
        System.out.println(rotationCount(new int[]{15, 18, 2, 3, 6, 12}));
        System.out.println(rotationCount(new int[]{3, 4, 5, 1, 2}));
        System.out.println(rotationCount(new int[]{1, 2, 3, 4}));
    }
}
```

```output
2
3
0
```

Time: O(log n). Space: O(1).
:::

::: drill w-bs-nth-root
@problem
Do positive integers `n` aur `m` diye hain. Aisa integer `r` dhoondho jiske liye `r^n == m` ho. Agar koi integer root exist nahi karta toh `-1` return karo. (`m` 10^9 tak ho sakta hai.)

| n, m | Output |
|---|---|
| 3, 27 | 3 |
| 4, 69 | -1 |
| 2, 16 | 4 |
| 5, 1 | 1 |
@hint
Answer `1` se `m` ke beech hai, aur `r^n` r badhne pe badhta hi hai. Yeh "binary search on answer" hai. Power nikaalte waqt overflow se bacho.
@solution
`lo = 1`, `hi = m`. `mid^n` nikalo: barabar hai toh mil gaya, chhota hai toh right jao, bada hai toh left. Trap: `mid^n` seedha `Math.pow` ya `long` mein bhi overflow kar sakta hai (`mid = 10^9`, `n = 3`). Isliye power loop mein multiply karte jao aur jaise hi value `m` se badi ho, wahin ruk ke "bada hai" bata do.

```java run
public class Main {
    // returns 0 if mid^n < m, 1 if mid^n == m, 2 if mid^n > m (stops early, so no overflow)
    static int compare(long mid, int n, int m) {
        long result = 1;
        for (int i = 0; i < n; i++) {
            result *= mid;
            if (result > m) return 2;
        }
        return result == m ? 1 : 0;
    }

    static int nthRoot(int n, int m) {
        long lo = 1, hi = m;
        while (lo <= hi) {
            long mid = lo + (hi - lo) / 2;
            int c = compare(mid, n, m);
            if (c == 1) return (int) mid;
            if (c == 0) lo = mid + 1; // mid^n too small
            else hi = mid - 1;        // mid^n too big
        }
        return -1;
    }

    public static void main(String[] args) {
        System.out.println(nthRoot(3, 27));
        System.out.println(nthRoot(4, 69));
        System.out.println(nthRoot(2, 16));
        System.out.println(nthRoot(5, 1));
    }
}
```

```output
3
-1
4
1
```

Time: O(n log m) — log m steps, har step mein n multiplications. Space: O(1).
:::

::: drill w-bs-row-max-ones
@problem
Ek binary matrix di hai jiski har row sorted hai (pehle saare 0, phir saare 1). Woh row ka index batao jismein sabse zyada 1 hain. Tie ho toh chhota index. Kisi row mein ek bhi 1 na ho toh `-1`.

| Matrix | Output |
|---|---|
| [[0,0,1,1], [0,1,1,1], [0,0,0,1]] | 1 |
| [[0,0], [0,0]] | -1 |
| [[0,1], [1,1]] | 1 |
@hint
Sorted row mein pehla 1 kahan hai, yeh lower bound of 1 hai. Us row mein 1 ki ginti = `cols - firstOneIndex`.
@solution
Har row pe lower bound of `1` lagao, count = `m - index`. Jo row strictly zyada count de, wahi answer (strictly isliye taaki tie pe pehli row bani rahe). Trap: best count ko `0` se shuru karo aur answer `-1` se, taaki all-zero matrix pe `-1` hi aaye. (Bonus: top-right corner se staircase walk O(n + m) mein bhi hota hai.)

```java run
public class Main {
    // first index with row[i] >= 1, i.e. where the 1s start
    static int firstOne(int[] row) {
        int lo = 0, hi = row.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (row[mid] >= 1) hi = mid; else lo = mid + 1;
        }
        return lo;
    }

    static int rowWithMaxOnes(int[][] mat) {
        int best = 0, ansRow = -1;
        for (int i = 0; i < mat.length; i++) {
            int ones = mat[i].length - firstOne(mat[i]);
            if (ones > best) { // strictly greater keeps the smaller index on ties
                best = ones;
                ansRow = i;
            }
        }
        return ansRow;
    }

    public static void main(String[] args) {
        System.out.println(rowWithMaxOnes(new int[][]{{0, 0, 1, 1}, {0, 1, 1, 1}, {0, 0, 0, 1}}));
        System.out.println(rowWithMaxOnes(new int[][]{{0, 0}, {0, 0}}));
        System.out.println(rowWithMaxOnes(new int[][]{{0, 1}, {1, 1}}));
    }
}
```

```output
1
-1
1
```

Time: O(n log m) — n rows, har row pe binary search. Space: O(1).
:::

::: tutorial c-aggressive-cows
#### Problem (apne words mein)
Ek line mein `n` stalls hain, unki positions array `stalls` mein di hain (sorted nahi hain). `k` gaayein (cows) rakhni hain, har stall mein max ek. Gaayein aapas mein ladti hain, isliye unhe aise rakho ki **kinhi bhi do gaayon ke beech ki minimum distance jitni ho sake utni badi** ho. Woh maximum possible minimum distance return karo.

Example: `stalls = [0, 3, 4, 7, 10, 9]`, `k = 4` → `3` (positions 0, 3, 7, 10 pe rakho, sabse chhota gap 3 hai).

#### Brute force
Distance `d = 1, 2, 3, ...` ek-ek karke try karo aur har `d` ke liye check karo ki `k` gaayein us gap ke saath fit hoti hain ya nahi. Jo last `d` fit hua, wahi answer. Check O(n) ka hai, aur `d` max (max - min) tak jaata hai, toh O(n × range). Range 10^9 ho toh bahut slow.

#### Optimal intuition
Pattern: **Binary search on answer (max of min)**. Do observations:
1. Agar distance `d` ke saath `k` gaayein fit ho jaati hain, toh har chhote `d` ke saath bhi fit hongi. Yaani answer space monotonic hai: `true true true ... true false false`. Humein last `true` chahiye.
2. Ek `d` fix ho toh check greedy hai: stalls sort karo, pehli gaay pehle stall pe, phir har agla stall jo last gaay se `>= d` door ho, wahan agli gaay. Jitna jaldi rakhoge utni jagah baaki stalls ke liye bachegi.

Toh `d` pe binary search lagao: `lo = 1`, `hi = max - min`. `canPlace(mid)` true hai toh answer note karo aur bada try karo, warna chhota.

#### Dry run
Sorted stalls: `[0, 3, 4, 7, 9, 10]`, `k = 4`, `lo = 1`, `hi = 10`.

| lo | hi | mid | Greedy placement | Cows | Result |
|---|---|---|---|---|---|
| 1 | 10 | 5 | 0, 7 | 2 | fail → hi = 4 |
| 1 | 4 | 2 | 0, 3, 7, 9 | 4 | ok → ans = 2, lo = 3 |
| 3 | 4 | 3 | 0, 3, 7, 10 | 4 | ok → ans = 3, lo = 4 |
| 4 | 4 | 4 | 0, 4, 9 | 3 | fail → hi = 3 |

`lo > hi`, ruk jao. Answer: 3.

#### Java code
```java run
import java.util.Arrays;

public class Main {
    // Can we place k cows so that every two neighbours are at least dist apart?
    static boolean canPlace(int[] stalls, int k, int dist) {
        int placed = 1, last = stalls[0]; // first cow always goes in the first stall
        for (int i = 1; i < stalls.length; i++) {
            if (stalls[i] - last >= dist) {
                placed++;
                last = stalls[i];
                if (placed == k) return true;
            }
        }
        return placed >= k;
    }

    static int aggressiveCows(int[] stalls, int k) {
        Arrays.sort(stalls);
        int lo = 1, hi = stalls[stalls.length - 1] - stalls[0], ans = 0;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (canPlace(stalls, k, mid)) {
                ans = mid;      // feasible, try a bigger minimum distance
                lo = mid + 1;
            } else {
                hi = mid - 1;   // too greedy, shrink the distance
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        System.out.println(aggressiveCows(new int[]{0, 3, 4, 7, 10, 9}, 4));
        System.out.println(aggressiveCows(new int[]{4, 2, 1, 3, 6}, 2));
        System.out.println(aggressiveCows(new int[]{1, 2, 4, 8, 9}, 3));
    }
}
```

```output
3
5
3
```

#### Complexity
Time: O(n log n + n log R) — sort, phir R = (max - min) range pe binary search, har step mein O(n) greedy check. Space: O(1) extra (sort ke alawa).

#### Common mistakes
- Stalls ko sort karna bhool jaana. Greedy check sirf sorted positions pe sahi hai.
- `lo = 0` se shuru karna. Distance 0 ka matlab do gaayein ek hi stall mein, jo allowed nahi; `lo = 1` rakho.
- Max-of-min question mein galat direction: feasible mila toh **bada** try karna hai (`lo = mid + 1`), chhota nahi.
- Greedy mein pehli gaay ko pehle stall pe na rakhna. Pehle stall pe rakhne se kabhi nuksaan nahi hota.
:::

::: tutorial c-allocate-books
#### Problem (apne words mein)
`n` books hain, `pages[i]` = i-th book ke pages. `m` students mein books baatni hain. Rules: har student ko **lagatar (contiguous)** books milengi, har student ko kam se kam ek book, aur har book kisi na kisi ko milegi. Kisi ek student ko mile **maximum pages** ko minimum karna hai. Woh minimum value return karo. `m > n` ho toh baatna possible nahi, `-1` do.

Example: `pages = [12, 34, 67, 90]`, `m = 2` → `113` (Student 1: 12 + 34 + 67 = 113, Student 2: 90).

Yahi pattern **Painter's Partition** (boards ko k painters mein baatna, sabse lamba kaam minimum) aur LeetCode ka **Split Array Largest Sum** hai. Ek samajh liya toh teeno ho gaye.

#### Brute force
Har possible limit `L = max(pages)` se `sum(pages)` tak try karo, aur check karo ki kya `m` ya kam students mein har ek ko `<= L` pages dekar baat sakte hain. Pehla `L` jo kaam kare wahi answer. O(n × sum), sum bada ho toh bahut slow.

#### Optimal intuition
Pattern: **Binary search on answer (min of max)**.
- Limit `L` ke saath baatna possible hai toh usse badi har limit ke saath bhi possible hai. Monotonic: `false false ... true true`. Humein pehla `true` chahiye.
- Range: `lo = max(pages)` (sabse moti book kisi ek ko poori milegi hi), `hi = sum(pages)` (ek student sab le le).
- Check greedy hai: books left se right do, current student ke pages mein jodte jao; agli book jodne se `L` cross ho toh naya student. Students ki ginti `<= m` hai toh `L` feasible.

Kyun `<= m` chalega, `== m` nahi? Agar kam students mein ho gaya, toh kisi ka ek-aadh book alag karke extra students ko de sakte ho, max badhega nahi (kyunki `m <= n`).

#### Dry run
`pages = [12, 34, 67, 90]`, `m = 2`, `lo = 90`, `hi = 203`.

| lo | hi | mid | Greedy split | Students | Result |
|---|---|---|---|---|---|
| 90 | 203 | 146 | [12, 34, 67] [90] | 2 | ok → ans = 146, hi = 145 |
| 90 | 145 | 117 | [12, 34, 67] [90] | 2 | ok → ans = 117, hi = 116 |
| 90 | 116 | 103 | [12, 34] [67] [90] | 3 | fail → lo = 104 |
| 104 | 116 | 110 | [12, 34] [67] [90] | 3 | fail → lo = 111 |
| 111 | 116 | 113 | [12, 34, 67] [90] | 2 | ok → ans = 113, hi = 112 |
| 111 | 112 | 111 | [12, 34] [67] [90] | 3 | fail → lo = 112 |
| 112 | 112 | 112 | [12, 34] [67] [90] | 3 | fail → lo = 113 |

`lo > hi`. Answer: 113.

#### Java code
```java run
public class Main {
    // How many students are needed if nobody may get more than limit pages?
    static int studentsNeeded(int[] pages, int limit) {
        int students = 1;
        long current = 0;
        for (int p : pages) {
            if (current + p > limit) { // this book goes to a new student
                students++;
                current = p;
            } else {
                current += p;
            }
        }
        return students;
    }

    static int allocateBooks(int[] pages, int m) {
        if (m > pages.length) return -1; // every student needs at least one book
        int lo = 0, hi = 0;
        for (int p : pages) {
            lo = Math.max(lo, p); // the biggest book must fit in one student's share
            hi += p;              // one student takes everything
        }
        int ans = hi;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            if (studentsNeeded(pages, mid) <= m) {
                ans = mid;      // feasible, try a smaller maximum
                hi = mid - 1;
            } else {
                lo = mid + 1;   // too many students needed, allow more pages each
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        System.out.println(allocateBooks(new int[]{12, 34, 67, 90}, 2));
        System.out.println(allocateBooks(new int[]{25, 46, 28, 49, 24}, 4));
        System.out.println(allocateBooks(new int[]{10, 20}, 3));
    }
}
```

```output
113
71
-1
```

#### Complexity
Time: O(n log S) — S = sum of pages, har binary search step pe O(n) greedy. Space: O(1).

#### Common mistakes
- `lo = 0` ya `lo = min(pages)` rakhna. Limit sabse moti book se chhoti ho toh woh book kisi ko de hi nahi sakte; greedy galat count deta hai. `lo = max(pages)` rakho.
- `m > n` ka case check na karna.
- Feasibility mein `== m` likhna. Kam students mein ho gaya matlab `m` mein bhi ho jaayega, `<= m` sahi hai.
- Books ko sort kar dena. Yahan order fixed hai (contiguous allocation), sort karna problem badal deta hai.
:::

::: tutorial c-kth-element-two-sorted
#### Problem (apne words mein)
Do sorted arrays `a` (size n) aur `b` (size m) diye hain. Agar dono ko merge karke ek sorted array banayein, toh uska `k`-th element (1-indexed) kya hoga? Merge kiye bina, log time mein batao.

Example: `a = [2, 3, 6, 7, 9]`, `b = [1, 4, 8, 10]`, `k = 5` → merged `[1, 2, 3, 4, 6, 7, 8, 9, 10]`, 5th element `6`.

#### Brute force
Do pointers se merge karo (ya sirf k steps tak merge simulate karo) aur k-th element utha lo. O(k) time, O(1) space agar sirf count karo. Theek hai, lekin interviewer log time maangta hai.

#### Optimal intuition
Pattern: **Binary search on partition** (Median of Two Sorted Arrays wala hi trick). Merged array ke pehle `k` elements mein `a` ke kuch elements (`cut1`) aur `b` ke baaki (`cut2 = k - cut1`) honge. Sahi `cut1` woh hai jahan:
- `l1 = a[cut1 - 1]`, `l2 = b[cut2 - 1]` (left side ke last elements)
- `r1 = a[cut1]`, `r2 = b[cut2]` (right side ke first elements)
- aur `l1 <= r2` aur `l2 <= r1`. Tab answer `max(l1, l2)`.

Agar `l1 > r2` toh `a` se zyada le liye, `cut1` chhota karo. Agar `l2 > r1` toh `a` se kam liye, bada karo. Yeh monotonic hai, toh `cut1` pe binary search.

Range dhyaan se: `cut1` kam se kam `max(0, k - m)` (b mein itne hi elements hain) aur zyada se zyada `min(k, n)`. Binary search hamesha **chhote array** pe karo, taaki O(log min(n, m)) aaye aur index bounds simple rahein. Khaali side ke liye `Integer.MIN_VALUE` / `MAX_VALUE` sentinel use karo.

#### Dry run
`a = [7, 8, 9]` (chhota, n = 3), `b = [1, 2, 3, 4, 5, 6]` (m = 6), `k = 5`. Merged: `[1, 2, 3, 4, 5, 6, 7, 8, 9]` → answer 5.

`lo = max(0, 5 - 6) = 0`, `hi = min(5, 3) = 3`.

| lo | hi | cut1 | cut2 | l1 | r1 | l2 | r2 | Check | Action |
|---|---|---|---|---|---|---|---|---|---|
| 0 | 3 | 1 | 4 | 7 | 8 | 4 | 5 | l1 = 7 > r2 = 5 | hi = 0 |
| 0 | 0 | 0 | 5 | -inf | 7 | 5 | 6 | l1 <= r2, l2 <= r1 | answer max(-inf, 5) = 5 |

#### Java code
```java run
public class Main {
    static int kthElement(int[] a, int[] b, int k) {
        if (a.length > b.length) return kthElement(b, a, k); // binary search on the smaller array
        int n = a.length, m = b.length;
        int lo = Math.max(0, k - m), hi = Math.min(k, n);
        while (lo <= hi) {
            int cut1 = lo + (hi - lo) / 2; // elements taken from a
            int cut2 = k - cut1;           // elements taken from b
            int l1 = cut1 == 0 ? Integer.MIN_VALUE : a[cut1 - 1];
            int l2 = cut2 == 0 ? Integer.MIN_VALUE : b[cut2 - 1];
            int r1 = cut1 == n ? Integer.MAX_VALUE : a[cut1];
            int r2 = cut2 == m ? Integer.MAX_VALUE : b[cut2];
            if (l1 <= r2 && l2 <= r1) return Math.max(l1, l2); // valid partition
            if (l1 > r2) hi = cut1 - 1; // took too many from a
            else lo = cut1 + 1;         // took too few from a
        }
        return -1; // unreachable for 1 <= k <= n + m
    }

    public static void main(String[] args) {
        int[] a = {2, 3, 6, 7, 9};
        int[] b = {1, 4, 8, 10};
        System.out.println(kthElement(a, b, 5));
        System.out.println(kthElement(a, b, 1));
        System.out.println(kthElement(a, b, 9));
        System.out.println(kthElement(new int[]{7, 8, 9}, new int[]{1, 2, 3, 4, 5, 6}, 5));
    }
}
```

```output
6
1
10
5
```

#### Complexity
Time: O(log min(n, m)) — sirf chhote array ke cut pe binary search. Space: O(1) (swap wali recursion sirf ek level ki hai).

#### Common mistakes
- `lo = 0`, `hi = n` rakh dena. Agar `k > m` hai toh `a` se kam se kam `k - m` lene hi padenge, warna `cut2 > m` hoke index out of bounds.
- Bade array pe binary search karna. Bounds ka hisaab bigadta hai aur complexity bhi log(max) ho jaati hai.
- Answer `max(l1, l2)` ki jagah `min(r1, r2)` lena. k-th element left half ka **sabse bada** element hai.
- Khaali side ke liye sentinel bhoolna (`cut1 == 0` ya `cut1 == n`), seedha `ArrayIndexOutOfBounds`.
:::

::: tutorial c-median-row-sorted-matrix
#### Problem (apne words mein)
`n × m` matrix di hai jiski **har row sorted** hai (columns sorted hone ki guarantee nahi). Total cells `n × m` odd hain. Saare elements ka median batao, yaani sort karne pe beech wala element. Poori matrix ko flatten karke sort karna allowed nahi (extra space nahi chahiye).

Example: `[[1, 3, 5], [2, 6, 9], [3, 6, 9]]` → sorted `1 2 3 3 5 6 6 9 9` → median `5`.

#### Brute force
Saare elements ek array mein daalo, sort karo, `arr[(n*m)/2]` return karo. Time O(nm log(nm)), space O(nm).

#### Optimal intuition
Pattern: **Binary search on value + counting with upper bound**. Median ka matlab: woh sabse chhota value `x` jiske liye "matrix mein `<= x` wale elements" ki ginti `(n*m)/2` se **zyada** ho. (9 elements mein median 5th hai, yaani `<= median` count kam se kam 5 = 9/2 + 1.)

- Count of `<= x` x badhne pe badhta hai → monotonic → `x` pe binary search.
- Range: `lo` = pehle column ka minimum, `hi` = last column ka maximum (rows sorted hain, toh yahi global min/max).
- Ek row mein `<= x` kitne hain = us row ka upper bound of `x`. Saari rows ka jod lo: O(n log m).

`count(mid) <= need` (need = nm/2) hai toh median `mid` se bada hai: `lo = mid + 1`. Warna `hi = mid - 1`. End mein `lo` hi answer hai, aur woh hamesha matrix ki koi actual value hoti hai (sabse chhota x jiska count need se zyada hai).

#### Dry run
Matrix `[[1, 3, 5], [2, 6, 9], [3, 6, 9]]`, `need = 9 / 2 = 4`, `lo = 1`, `hi = 9`.

| lo | hi | mid | Count `<= mid` per row | Total | Action |
|---|---|---|---|---|---|
| 1 | 9 | 5 | 3, 1, 1 | 5 | 5 > 4 → hi = 4 |
| 1 | 4 | 2 | 1, 1, 0 | 2 | 2 <= 4 → lo = 3 |
| 3 | 4 | 3 | 2, 1, 1 | 4 | 4 <= 4 → lo = 4 |
| 4 | 4 | 4 | 2, 1, 1 | 4 | 4 <= 4 → lo = 5 |

`lo = 5 > hi = 4`. Answer: 5.

#### Java code
```java run
public class Main {
    // number of elements <= x in a sorted row
    static int upperBound(int[] row, int x) {
        int lo = 0, hi = row.length;
        while (lo < hi) {
            int mid = lo + (hi - lo) / 2;
            if (row[mid] > x) hi = mid; else lo = mid + 1;
        }
        return lo;
    }

    static int matrixMedian(int[][] mat) {
        int n = mat.length, m = mat[0].length;
        int lo = Integer.MAX_VALUE, hi = Integer.MIN_VALUE;
        for (int[] row : mat) {
            lo = Math.min(lo, row[0]);     // smallest value overall
            hi = Math.max(hi, row[m - 1]); // largest value overall
        }
        int need = (n * m) / 2; // the median has more than this many elements <= it
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            int count = 0;
            for (int[] row : mat) count += upperBound(row, mid);
            if (count <= need) lo = mid + 1; // median is bigger than mid
            else hi = mid - 1;               // mid could be the median, look left
        }
        return lo;
    }

    public static void main(String[] args) {
        System.out.println(matrixMedian(new int[][]{{1, 3, 5}, {2, 6, 9}, {3, 6, 9}}));
        System.out.println(matrixMedian(new int[][]{{1, 3, 8}, {2, 3, 4}, {1, 2, 5}}));
        System.out.println(matrixMedian(new int[][]{{1}, {2}, {3}}));
    }
}
```

```output
5
3
2
```

#### Complexity
Time: O(n log m × log R) — R = value range (max - min); har binary search step pe n rows ka upper bound. Space: O(1).

#### Common mistakes
- Index pe binary search sochna. Matrix poori sorted nahi hai, isliye search **values** pe hota hai, indexes pe nahi.
- Lower bound use karna (count of `< x`). Duplicates (jaise do 3, do 6) pe ginti galat ho jaati hai; `<= x` chahiye, yaani upper bound.
- Condition `count < need` likhna. Median ke liye `<= mid` count `need + 1` ya zyada hona chahiye, toh `count <= need` pe right jaana hai.
- `lo`/`hi` ko `0` aur `Integer.MAX_VALUE` rakhna. Chalega, lekin negative values pe fail aur steps zyada; actual min/max lo.
:::

::: practice find-a-peak-element-ii
@hint
Ek column chuno (beech wala), us column ka maximum element dhoondho. Ab sirf uske left aur right neighbour se compare karna kaafi hai. Kisi taraf bada neighbour hai toh peak usi taraf ke columns mein pakka hai.
@approach
Columns pe binary search. `mid` column mein maximum value wali row `r` nikalo (O(m)). Ab `mat[r][mid]` apne upar-neeche walon se bada hai hi (column max hai). Agar left aur right dono se bhi bada hai toh yahi peak. Agar left neighbour bada hai, toh left half mein peak exist karta hai (us bade value se "chadhte raho", border pe -1 hai toh kahin rukna padega), toh `hi = mid - 1`; warna `lo = mid + 1`. Adjacent cells equal nahi hote, isliye yeh hamesha kaam karta hai.

Time O(m log n), Space O(1). Rows kam hain toh rows pe binary search karke O(n log m) bhi kar sakte ho.

```java
class Solution {
    public int[] findPeakGrid(int[][] mat) {
        int m = mat.length, n = mat[0].length;
        int lo = 0, hi = n - 1;
        while (lo <= hi) {
            int mid = lo + (hi - lo) / 2;
            int row = 0;
            for (int i = 1; i < m; i++) {
                if (mat[i][mid] > mat[row][mid]) row = i; // max of this column
            }
            int left = mid > 0 ? mat[row][mid - 1] : -1;
            int right = mid < n - 1 ? mat[row][mid + 1] : -1;
            if (mat[row][mid] > left && mat[row][mid] > right) return new int[]{row, mid};
            if (left > mat[row][mid]) hi = mid - 1; // a peak exists on the left
            else lo = mid + 1;                      // a peak exists on the right
        }
        return new int[]{-1, -1};
    }
}
```
:::
