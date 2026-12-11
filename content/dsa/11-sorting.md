# Sorting Algorithms

Sorting shayad pehla algorithm hai jo tumne college mein padha tha, aur isiliye log ise halke mein lete hain. Interview mein ye teen shaklon mein aata hai:

1. **"Implement karo"**: merge sort likho, quicksort ka worst case kab aata hai, stable ka matlab kya hai. Sort an Array (LeetCode 912) iska official roop hai.
2. **Sort ek tool ki tarah**: "pehle sort kar lo" se poora structure badal jaata hai. 3Sum aur binary search on answer mein ye kar chuke ho.
3. **Algorithm ko modify karna**: merge karte waqt kuch ginna (inversions, reverse pairs), partition se k-th element nikaalna (quickselect), ya values ko index bana ke O(n) mein sort karna (counting, bucket). Yahan dikhta hai ki tum algorithm **samajhte** ho ya sirf ratta hai.

Saath mein Java ka practical side: kaunsa `sort` call kaunsa algorithm chalata hai, comparator mein overflow, aur "Comparison method violates its general contract!" kyun aata hai. 4+ saal ke Java developer se ye expected hai. Ye topic [Recursion](#/topic/dsa-08) ke divide & conquer aur [Two Pointers](#/topic/dsa-04) ke partition pe khada hai.

## Sort karne se kya milta hai

Sorting ka asli fayda ye hai ki sort ke baad array mein **order ki information** aa jaati hai, aur bahut saare patterns usi pe chalte hain:

| Sorted array pe ye possible hai | Kyun | Example |
|---|---|---|
| Two pointers se pair sum | Left badhao toh sum badhta hai, right ghatao toh ghatta hai | 3Sum, Two Sum II |
| Binary search | Monotonic order chahiye | Lower bound, binary search on answer |
| Duplicates paas paas | Equal values ek saath aa jaati hain | Duplicates skip karna, grouping |
| Closest pair (1D) sirf neighbours mein | Kisi bhi pair ke beech wala element dono se kareeb hai | Min difference wale questions |
| Intervals ka overlap sirf pichhle se | Start ke order mein naya interval sirf last merged wale se takra sakta hai | Merge Intervals (topic 15) |
| Greedy choices | "Sabse chhota pehle", "jo jaldi khatam ho woh pehle" | Assign Cookies, activity selection (topic 16) |

Rule of thumb: O(n log n) allowed ho toh unsorted input dekh ke pehla sawaal poocho: **"Agar ye sorted hota toh kya aasaan ho jaata?"** Haan, aur original order ki zaroorat nahi (ya index saath le ja sakte ho), toh sort kar do. Sorting ka O(n log n) baaki kaam ke saamne mostly free hai.

::: tip
Original index bhi chahiye toh sort karne se pehle pairs banao: `int[][] p` jahan `p[i] = {nums[i], i}`, phir value se sort karo. Index value ke saath travel karega.
:::

## Saare sorts ek table mein

| Algorithm | Best | Average | Worst | Extra space | Stable | In-place |
|---|---|---|---|---|---|---|
| Bubble | O(n) (early exit) | O(n²) | O(n²) | O(1) | ✓ | ✓ |
| Selection | O(n²) | O(n²) | O(n²) | O(1) | ✗ | ✓ |
| Insertion | O(n) | O(n²) | O(n²) | O(1) | ✓ | ✓ |
| Merge | O(n log n) | O(n log n) | O(n log n) | O(n) | ✓ | ✗ |
| Quick (random pivot) | O(n log n) | O(n log n) | O(n²) | O(log n) stack | ✗ | ✓ |
| Heap | O(n log n) | O(n log n) | O(n log n) | O(1) | ✗ | ✓ |
| Counting | O(n + k) | O(n + k) | O(n + k) | O(n + k) | ✓ | ✗ |
| Radix (LSD) | O(d·(n + b)) | O(d·(n + b)) | O(d·(n + b)) | O(n + b) | ✓ | ✗ |
| Bucket | O(n + k) | O(n + k) | O(n²) | O(n + k) | ✓* | ✗ |

k = values ki range (ya buckets ki ginti), d = digits, b = base. *Bucket sort tabhi stable hai jab har bucket ke andar stable sort chale.

**In-place** = input array ke alawa sirf O(1) memory (recursion ka O(log n) stack chalta hai, isliye quicksort in-place kehlata hai). **Stable** = equal keys ka aapas ka order sort ke baad bhi wahi rahe; iska alag section neeche hai.

Bubble aur selection sort ka code shayad hi koi maange, bas ek-ek fact yaad rakho. **Bubble sort**: kisi pass mein ek bhi swap na ho toh ruk jao, sorted input pe O(n). **Selection sort**: har pass mein minimum aage, toh **swaps sirf n − 1** (sabse kam writes), lekin comparisons hamesha O(n²). Aur unstable: `[2a, 2b, 1]` mein 1 ko `2a` se swap kiya toh `[1, 2b, 2a]`. Pancake Sorting (practice) selection sort ka hi idea hai.

## Comparison sorts ki speed limit: n log n

Kya koi comparison-based sort O(n log n) se tez ho sakta hai? Nahi, aur iska intuition 30 second ka hai.

n distinct elements ke n! possible orders hain, aur sort ko inme se sahi wala pehchaanna hai. Har comparison (`a[i] < a[j]?`) ka jawab haan ya na hai, toh woh bachi hui possibilities ko zyada se zyada do hisson mein baant sakta hai. Ise binary **decision tree** socho: har node ek comparison, har leaf ek final order. n! leaves chahiye, toh height kam se kam log₂(n!) ≈ n log₂ n − 1.44n. Yaani **worst case mein Ω(n log n) comparisons unavoidable hain**. Chhota check: 3 elements ke 6 orders, aur 2 comparisons sirf 4 outcomes dete hain, toh kam se kam 3 chahiye.

Limit todne ka ek hi tareeka: **compare karna band karo**. Value ko hi array index bana do (counting sort) ya digit by digit chalo (radix sort). Ye O(n) tak jaate hain, lekin data pe assumption chahiye (integers, chhota range, ya uniform spread).

::: interview
"Kya ise O(n) mein sort kar sakte ho?" sun ke turant "nahi, n log n lower bound hai" mat bolna. Pehle constraints dekho. Lower bound sirf **comparison-based** sorts pe lagta hai. Sahi answer: "Comparison sort se nahi. Lekin values 0..1000 ke beech hain, toh counting sort se O(n + k) mein haan."
:::

## Insertion sort: chhota hai, par kaam ka hai

Taash ke patte haath mein arrange karne jaisa: left part hamesha sorted hai, naya element uthao aur use left mein tab tak khiskao jab tak sahi jagah na mil jaaye.

```java
class InsertionSort {
    void sort(int[] a) {
        for (int i = 1; i < a.length; i++) {
            int key = a[i];                      // a[0..i-1] is already sorted
            int j = i - 1;
            while (j >= 0 && a[j] > key) {       // strict >: equal keys never jump over each other (stable)
                a[j + 1] = a[j];                 // shift bigger elements one step right
                j--;
            }
            a[j + 1] = key;
        }
    }
}
```

Sabse important fact: insertion sort ka time **O(n + I)** hai, jahan I = **inversions** ki ginti (aise pairs `i < j` jinme `a[i] > a[j]`). Kyun? Har shift exactly ek inversion theek karta hai. Toh:

- Already sorted array: 0 inversions → O(n).
- Har element apni sahi jagah se zyada se zyada k door: har element ke ~k shifts → O(nk). k chhota ho toh practically linear.
- Reverse sorted: n(n − 1)/2 inversions → O(n²).

Isliye insertion sort **chhote** aur **lagbhag sorted** inputs ka king hai. Koi recursion nahi, koi extra array nahi, memory seedhi line mein padhta hai, toh kuch dozen elements tak woh merge sort aur quicksort se tez nikalta hai. Real libraries yahi karti hain: Java ka **TimSort** chhote runs ko binary insertion sort se banata hai, aur `Arrays.sort(int[])` bhi ~44 se chhote parts pe insertion sort pe switch kar jaata hai.

## Merge sort: divide & conquer ka textbook example

[Recursion](#/topic/dsa-08) mein divide & conquer ke teen steps dekhe the: divide, conquer, combine. Merge sort ka contract:

> `mergeSort(a, lo, hi)`: "a[lo..hi] ko ascending order mein sort kar deta hai."

- **Base case**: `lo >= hi`, yaani 0 ya 1 element. Already sorted.
- **Divide**: `mid = lo + (hi - lo) / 2`.
- **Conquer (leap of faith)**: `mergeSort(a, lo, mid)` aur `mergeSort(a, mid + 1, hi)`. Bharosa karo ki dono halves sorted aa gaye.
- **Combine**: do sorted halves ko ek sorted range mein **merge** karo.

Saara asli kaam merge mein hai, jo tum Merge Sorted Array mein kar chuke ho: dono halves ke start pe ek-ek pointer, jo chhota ho woh output mein aur uska pointer aage; ek half khatam toh doosre ka bacha hua seedha copy.

```java
class MergeStep {
    // Merges sorted a[lo..mid] and a[mid+1..hi] into sorted a[lo..hi], using tmp as scratch space.
    void merge(int[] a, int lo, int mid, int hi, int[] tmp) {
        int i = lo, j = mid + 1, k = lo;
        while (i <= mid && j <= hi) {
            if (a[i] <= a[j]) tmp[k++] = a[i++];   // on a tie take from the LEFT half: this makes it stable
            else tmp[k++] = a[j++];
        }
        while (i <= mid) tmp[k++] = a[i++];       // leftovers are already sorted
        while (j <= hi) tmp[k++] = a[j++];
        System.arraycopy(tmp, lo, a, lo, hi - lo + 1);
    }
}
```

Poora merge sort (aur quicksort, heap sort) Sort an Array tutorial mein hai.

### Recursion tree se O(n log n)

`[5, 2, 4, 6, 1, 3, 2, 6]` ka tree:

```text
level 0:          [5 2 4 6 1 3 2 6]                 merge work: 8
level 1:      [5 2 4 6]        [1 3 2 6]            merge work: 4 + 4 = 8
level 2:    [5 2]   [4 6]    [1 3]   [2 6]          merge work: 2 + 2 + 2 + 2 = 8
level 3:   [5] [2] [4] [6]  [1] [3] [2] [6]         base cases, no work
```

Har level pe saare merges mila ke exactly n elements touch hote hain, aur levels log₂ n hain. Toh **O(n log n)**, best, average, worst teeno mein, kyunki split hamesha beech se hota hai, data chahe jaisa ho. Recursion topic ki table ka paanchwa row: T(n) = 2T(n/2) + O(n).

Space: O(n) temp buffer + O(log n) stack. Buffer **ek baar** banao aur pass karo; har merge call mein `new int[]` matlab hazaaron allocations aur slow code.

Merge sort kab chuno: **guaranteed** O(n log n) chahiye; **stability** chahiye (Java ka TimSort bhi isi parivaar ka hai); **linked list** sort karni hai (random access nahi chahiye, Sort List topic 9 mein); ya **external sorting**, jab data RAM mein nahi aata: chunks sort karke disk pe likho, phir k-way merge (heap se, topic 14). Kamzori sirf ek: arrays pe O(n) extra memory.

## Count during merge: merge sort ka asli interview trick

**Inversion**: pair `(i, j)` jahan `i < j` aur `a[i] > a[j]`. Ye measure karta hai ki array "kitna unsorted" hai. Brute force do loops, O(n²). Merge sort se O(n log n), aur trick ye hai.

Har inversion teen mein se ek type ka hai: dono elements left half mein, dono right half mein (ye recursion gin legi), ya **cross**. Key observation: **halves ke andar order badalne se cross pairs ka count nahi badalta**, kyunki left half ka har element original array mein right half ke har element se pehle hi tha. Toh dono halves ko sort karne ki "chhoot" hai, aur sorted halves pe ginna aasaan hai.

Merge mein `a[j]` (right) ko `a[i]` (left) se pehle uthaya, matlab `a[i] > a[j]`. Left half sorted hai, toh `a[i..mid]` ke **saare** elements `a[j]` se bade hain: ek shot mein `mid − i + 1` inversions add.

```java
class Inversions {
    long count(int[] a) {
        return sortCount(a, 0, a.length - 1, new int[a.length]);
    }

    // Contract: returns the inversions inside a[lo..hi] and leaves a[lo..hi] sorted.
    private long sortCount(int[] a, int lo, int hi, int[] tmp) {
        if (lo >= hi) return 0;
        int mid = lo + (hi - lo) / 2;
        long count = sortCount(a, lo, mid, tmp) + sortCount(a, mid + 1, hi, tmp);
        int i = lo, j = mid + 1, k = lo;
        while (i <= mid && j <= hi) {
            if (a[i] <= a[j]) {
                tmp[k++] = a[i++];
            } else {
                count += mid - i + 1;            // a[i..mid] are all > a[j]: each forms an inversion with it
                tmp[k++] = a[j++];
            }
        }
        while (i <= mid) tmp[k++] = a[i++];
        while (j <= hi) tmp[k++] = a[j++];
        System.arraycopy(tmp, lo, a, lo, hi - lo + 1);
        return count;
    }
}
```

`<=` yahan bhi zaroori hai: equal elements inversion nahi hain, toh tie pe left pehle jaaye taaki gina na jaaye. Count `long` mein: n = 10^5 pe inversions ~5 × 10^9 tak.

Isi trick ke teen famous roop:

| Problem | Kya ginna hai | Merge mein kya badla |
|---|---|---|
| Count inversions | `a[i] > a[j]` | Right element uthate waqt `mid − i + 1` |
| Reverse Pairs (tutorial) | `a[i] > 2·a[j]` | Condition merge ke comparison se alag hai, toh merge se **pehle** ek alag two-pointer pass |
| Count of Smaller Numbers After Self (practice) | Har i ka apna alag count | Values ki jagah **indices** sort karo, taaki count sahi element ke khaate mein jaaye |

Ye sab Fenwick tree (topic 26) se bhi hote hain, lekin interview mein merge sort wala version zyada aata hai: koi naya data structure nahi chahiye.

## Quicksort: partition hi sab kuch hai

Merge sort aankh band karke todta hai aur saara kaam **baad mein** (merge) karta hai. Quicksort ulta hai: saara kaam **pehle** (partition), aur combine step hai hi nahi. Ek **pivot** chuno, array ko aise rearrange karo ki pivot se chhote left mein, bade right mein, aur pivot apni **final sorted position** pe; phir dono sides ko recursively sort karo. Jodne ka kaam nahi, dono sides pehle se sahi order mein hain.

### Lomuto partition

Pivot = last element. `i` "pivot se chhote" region ka end hai, `j` scan karta hai. Ye Two Pointers wala read/write partition hi hai.

```java
class LomutoQuickSort {
    void sort(int[] a, int lo, int hi) {
        if (lo >= hi) return;
        int p = partition(a, lo, hi);
        sort(a, lo, p - 1);                      // the pivot at p is final: leave it out
        sort(a, p + 1, hi);
    }

    // Uses a[hi] as the pivot and returns its final index; a[lo..i-1] < pivot after the loop.
    int partition(int[] a, int lo, int hi) {
        int pivot = a[hi], i = lo;
        for (int j = lo; j < hi; j++) {
            if (a[j] < pivot) swap(a, i++, j);
        }
        swap(a, i, hi);                          // pivot goes right after the "< pivot" block
        return i;
    }

    void swap(int[] a, int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

Likhna aasaan, lekin swaps zyada, aur **saare elements equal hon** toh har partition `n − 1` aur 0 mein toot ta hai (koi `a[j] < pivot` nahi), yaani O(n²).

### Hoare partition

Original (1961) version, two pointers ka "opposite ends" partition: `i` left se pivot se bada-ya-barabar element dhoondhta hai, `j` right se chhota-ya-barabar; dono mile toh swap.

```java
class HoareQuickSort {
    void sort(int[] a, int lo, int hi) {
        if (lo >= hi) return;
        int p = partition(a, lo, hi);
        sort(a, lo, p);                          // Hoare returns a split point, not the pivot's final index
        sort(a, p + 1, hi);
    }

    // After return: every element of a[lo..p] <= every element of a[p+1..hi].
    int partition(int[] a, int lo, int hi) {
        int pivot = a[lo + (hi - lo) / 2];       // never a[hi]: that can return p == hi and recurse forever
        int i = lo - 1, j = hi + 1;
        while (true) {
            do { i++; } while (a[i] < pivot);
            do { j--; } while (a[j] > pivot);
            if (i >= j) return j;
            int t = a[i]; a[i] = a[j]; a[j] = t;
        }
    }
}
```

Hoare average mein Lomuto se ~3 guna kam swaps karta hai, aur **equal elements pe dono pointers rukte aur swap karte hain**, toh all-equal array beech se toot ta hai: O(n log n). Do common galtiyan: (1) returned `p` pivot ki final position **nahi** hai, toh recursion `(lo, p)` aur `(p + 1, hi)` pe, `p − 1` pe nahi; (2) pivot `a[hi]` mat lo, warna `p == hi` aa ke infinite recursion.

### Worst case aur random pivot

Last-element pivot wale quicksort ko **already sorted** array do: har baar pivot sabse bada, partition `n − 1` aur 0 mein, kaam n + (n − 1) + ... = **O(n²)** aur depth n. n = 10^5 pe `StackOverflowError` bhi. Aur sorted input real life mein sabse common input hai!

Ilaaj: **random pivot**. Ab koi input "bura" nahi; bura case sirf bad luck se, jiski probability negligible hai. Expected time **har** input pe O(n log n) (~1.39 n log₂ n comparisons). Median-of-three bhi ek option hai. Stack ke liye: **chhote side pe recurse, bade side pe loop**. Chhota side aadhe se kam hai, toh depth guaranteed O(log n). Sort an Array tutorial mein yahi kiya hai.

### Duplicates: 3-way partition (Dutch national flag)

Random pivot bhi duplicates se Lomuto ko nahi bachata: saare 7 hon toh pivot bhi 7, aur phir `n − 1` / 0 ka split. LeetCode 912 ke tests mein aise arrays hain. Ilaaj: teen regions, `< pivot`, `== pivot`, `> pivot`. Ye wahi **Dutch national flag** hai jo Sort Colors ([Two Pointers](#/topic/dsa-04)) mein kiya tha, bas 0/1/2 ki jagah "pivot se chhota / barabar / bada":

```java nocheck
int lt = lo, i = lo, gt = hi;                  // [lo, lt) < pivot, [lt, i) == pivot, (gt, hi] > pivot
while (i <= gt) {
    if (a[i] < pivot) swap(a, lt++, i++);
    else if (a[i] > pivot) swap(a, i, gt--);   // the element that came from gt is unseen: keep i
    else i++;
}
// recurse only on [lo, lt - 1] and [gt + 1, hi]; the whole == block is already final
```

`[5, 1, 1, 2, 0, 0]`, pivot = 1:

| Step | `a[i]` | Action | Array | lt, i, gt |
|---|---|---|---|---|
| start | | | [5, 1, 1, 2, 0, 0] | 0, 0, 5 |
| 1 | 5 > 1 | swap(i, gt), gt-- | [0, 1, 1, 2, 0, 5] | 0, 0, 4 |
| 2 | 0 < 1 | swap(lt, i), lt++, i++ | [0, 1, 1, 2, 0, 5] | 1, 1, 4 |
| 3 | 1 == 1 | i++ | same | 1, 2, 4 |
| 4 | 1 == 1 | i++ | same | 1, 3, 4 |
| 5 | 2 > 1 | swap(i, gt), gt-- | [0, 1, 1, 0, 2, 5] | 1, 3, 3 |
| 6 | 0 < 1 | swap(lt, i), lt++, i++ | [0, 0, 1, 1, 2, 5] | 2, 4, 3 |

`i > gt`, loop khatam. `[0, 0]` < 1, `[1, 1]` == 1 (final jagah pe), `[2, 5]` > 1. All-equal array pe ek hi pass mein sab "== block" mein, recursion wahin khatam: O(n).

### Quickselect: k-th element bina poora sort kiye

Ek partition ke baad pivot apni final index pe hai. Wahi target index hai toh done; target left mein hai toh **sirf left** mein jao, warna sirf right mein. Expected kaam n + n/2 + n/4 + ... ≈ 2n = **O(n) average**. Worst case O(n²), isliye random pivot yahan bhi zaroori.

```java
class QuickSelect {
    private final Random rnd = new Random();

    // Returns the k-th smallest value (k is 0-based). Rearranges a.
    int kthSmallest(int[] a, int k) {
        int lo = 0, hi = a.length - 1;
        while (true) {
            int pivot = a[lo + rnd.nextInt(hi - lo + 1)];
            int lt = lo, i = lo, gt = hi;            // 3-way partition: safe with duplicates
            while (i <= gt) {
                if (a[i] < pivot) swap(a, lt++, i++);
                else if (a[i] > pivot) swap(a, i, gt--);
                else i++;
            }
            if (k < lt) hi = lt - 1;                 // answer is in the "< pivot" part
            else if (k > gt) lo = gt + 1;            // answer is in the "> pivot" part
            else return pivot;                       // k landed inside the "== pivot" block
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

k-th **largest** = `(n − k)`-th smallest (0-based). Sirf ek side mein jaana hai, toh recursion ki jagah loop. [Heap](#/topic/dsa-14) topic mein yahi "Kth Largest Element" heap se O(n log k) mein karenge. Interview mein dono bolo: heap simple hai aur streaming data pe bhi chalta hai; quickselect average mein tez hai lekin array badal deta hai aur worst case O(n²) hai.

## Heap sort: short mein

Array ko max-heap bana do (bottom-up, O(n)), phir baar baar root (maximum) ko last position pe swap karo, heap size ek kam karo, aur naye root ko **sift down** karo (O(log n)). **Worst case bhi** O(n log n), aur O(1) extra space.

Phir bhi kam use hota hai: unstable hai, aur parent-child (`i`, `2i + 1`) memory mein door door hote hain, toh cache-friendly nahi; quicksort aam taur pe tez nikalta hai. Iska asli role **fallback** ka hai: introsort (C++ `std::sort`) recursion zyada gehri ho jaaye toh heap sort pe switch karta hai, aur Java ka `Arrays.sort(int[])` bhi JDK 14 se yahi karta hai. Heap ki internals topic 14 mein, code Sort an Array tutorial mein.

## Non-comparison sorts: jab values hi index ban jaayein

### Counting sort

Values chhote range `[0, k]` mein hain? Toh compare karne ki zaroorat hi nahi. `count[v]++` karo, phir 0 se k tak jitni baar count hai utni baar likho. **O(n + k)** time, O(k) space.

```java
class CountingSort {
    // Sorts values in [0, maxValue] in O(n + maxValue).
    void sort(int[] a, int maxValue) {
        int[] count = new int[maxValue + 1];
        for (int x : a) count[x]++;
        int k = 0;
        for (int v = 0; v <= maxValue; v++) {
            for (int c = 0; c < count[v]; c++) a[k++] = v;
        }
    }
}
```

Kab use karo: k chhota ho, n ke aas paas ya usse kam (heights ≤ 100, values ≤ 1000, 26 letters). k = 10^9 ho toh count array hi 4 GB ka. Negatives hon toh `x − min` ko index banao. Fun fact: Java khud bade `byte[]`, `short[]`, `char[]` arrays pe counting sort hi chalata hai.

Objects ko key se (stable) sort karna ho toh "count likh do" nahi chalega, kyunki har element ke saath baaki data bhi hai. Tab **prefix sum** lagao: `count[v]` = "v se chhoti ya barabar keys kitni hain", phir input ko **right se left** padho aur har element ko `--count[key]` position pe rakho. Right se left isliye ki equal keys mein jo baad mein tha woh baad mein hi jaaye: stable. Radix sort isi pe chalta hai.

### Radix sort

Bade integers (10^9 tak) pe counting sort nahi chalta, lekin unke **digits** chhote range (0–9) mein hain. LSD (least significant digit) radix sort: pehle units digit se stable sort, phir tens se, phir hundreds se... d passes ke baad array sorted. Kyun? Tens digit wale pass mein jinka tens digit same hai, unka order units wale pass se aaya hai, aur **stable** sort use bigaadta nahi. Isliye har pass ka stable hona compulsory hai.

```java
class RadixSort {
    // LSD radix sort for non-negative ints, base 10: one stable counting pass per digit.
    void sort(int[] a) {
        int max = 0;
        for (int x : a) max = Math.max(max, x);
        int[] out = new int[a.length];
        for (long exp = 1; max / exp > 0; exp *= 10) {              // long: an int exp overflows after 10^9
            int[] count = new int[10];
            for (int x : a) count[(int) (x / exp % 10)]++;
            for (int d = 1; d < 10; d++) count[d] += count[d - 1];  // count[d] = how many digits are <= d
            for (int i = a.length - 1; i >= 0; i--) {               // right to left keeps it stable
                out[--count[(int) (a[i] / exp % 10)]] = a[i];
            }
            System.arraycopy(out, 0, a, 0, a.length);
        }
    }
}
```

Time O(d·(n + b)): 32-bit ints pe base 10 mein d ≤ 10. Practical implementations base 256 lete hain (4 passes, har pass ek byte). Negatives ho toh sab mein se `min` ghata do.

### Bucket sort

Range `[min, max]` ko buckets mein baanto, har element uske bucket mein, har bucket alag sort, phir order mein jod do. Data **uniformly spread** hai toh har bucket mein O(1) elements, total O(n); sab ek bucket mein gir gaye toh O(n²). Interview mein do jagah dikhta hai: **bucket index = frequency** (Top K Frequent Elements, [Arrays & Hashing](#/topic/dsa-02): frequency 1..n hi ho sakti hai), aur **pigeonhole**: n numbers ke beech n − 1 gaps hain, toh sabse bada gap average gap se chhota nahi ho sakta. Is ek line pe Maximum Gap (practice) khada hai.

## Stability: kya hai aur kab matter karta hai

Stable sort: **jinki key equal hai, unka aapas ka order sort ke baad bhi wahi rahe jo pehle tha.**

Example: employees pehle se **naam** ke order mein hain, ab department se sort kiya. Stable sort ke baad har department ke andar naam abhi bhi alphabetical hain; unstable ke baad bikhar sakte hain.

Kahan matter karta hai: **multi-key sorting, ek ek key karke**. "Department se, same department mein naam se" = pehle naam se sort, phir department se **stable** sort. Rule: **least important key pehle, most important aakhir mein** (radix sort yahi karta hai). Aur UI tables mein, jahan user ek column ke baad doosre pe click kare aur pichhla order tie-break mein bacha rehna chahiye.

```java
class StabilityDemo {
    record Emp(String name, String dept, int salary) {}

    List<Emp> twoStableSorts(List<Emp> emps) {
        List<Emp> list = new ArrayList<>(emps);
        list.sort(Comparator.comparing(Emp::name));   // least important key first
        list.sort(Comparator.comparing(Emp::dept));   // TimSort is stable: names stay sorted inside each dept
        return list;
    }

    List<Emp> oneSort(List<Emp> emps) {
        List<Emp> list = new ArrayList<>(emps);
        list.sort(Comparator.comparing(Emp::dept).thenComparing(Emp::name));   // same result, usually cleaner
        return list;
    }
}
```

Practical advice: Java mein ek hi comparator mein `thenComparing` se saari keys de do; saaf hai aur stability pe depend nahi karta.

**Primitives ke liye stability ka koi matlab nahi**: do `5` mein farak hi nahi kar sakte. Isliye Java primitives pe unstable (tez, kam memory) quicksort chalata hai, aur objects pe stable TimSort. Unstable sort ko stable banana ho toh original index ko aakhri tie-breaker bana do.

## Java mein sorting: jo daily kaam aata hai

### Kaunsa method, kaunsa algorithm

| Call | Algorithm | Stable | Note |
|---|---|---|---|
| `Arrays.sort(int[])` (aur `long[]`, `double[]`...) | Dual-pivot quicksort | ✗ (matter nahi karta) | Comparator allowed nahi |
| `Arrays.sort(T[])`, `Arrays.sort(T[], cmp)` | TimSort | ✓ | Worst case O(n) extra space |
| `Collections.sort(list)`, `list.sort(cmp)` | TimSort | ✓ | `ArrayList` apna internal array hi sort karta hai |
| `Arrays.sort(int[][], cmp)` | TimSort | ✓ | `int[]` ek object hai, toh rows objects ki tarah sort hoti hain |
| `stream.sorted()` | Stable (ordered stream pe) | ✓ | |

**Dual-pivot quicksort** (Java 7 se) do pivots se array ko teen hisson mein todta hai. Chhote parts pe insertion sort, aur JDK 14 se recursion zyada gehri ho toh heap sort fallback, toh worst case bhi O(n log n). Purane JDK mein "anti-quicksort" inputs ise quadratic bana sakte the (competitive programming mein ye hack hota tha).

**TimSort** real data ki khaasiyat use karta hai: real arrays mein aksar pehle se sorted tukde (**runs**) hote hain. Woh runs dhoondhta hai, chhote runs ko binary insertion sort se lamba karta hai (32 se chhote array pe sirf yahi), phir runs merge karta hai. Sorted input pe O(n), worst case O(n log n), stable.

### Comparator likhna: modern style

```java
class ComparatorStyles {
    record Emp(String name, String dept, int salary) {}

    void examples(List<Emp> list, int[][] intervals) {
        // dept A-Z, then salary high to low, then name A-Z
        list.sort(Comparator.comparing(Emp::dept)
                .thenComparing(Emp::salary, Comparator.reverseOrder())
                .thenComparing(Emp::name));

        // int[][] by first column, ties by second column (no subtraction anywhere)
        Arrays.sort(intervals, (x, y) -> x[0] != y[0] ? Integer.compare(x[0], y[0])
                                                      : Integer.compare(x[1], y[1]));

        // same thing with the builder; the explicit (int[] x) lets the chain infer the type
        Arrays.sort(intervals, Comparator.comparingInt((int[] x) -> x[0]).thenComparingInt(x -> x[1]));
    }
}
```

Teen gotchas jo production code mein bhi milte hain:

- **`.reversed()` poori chain ulti karta hai**: `comparing(Emp::dept).thenComparing(Emp::name).reversed()` = dept Z-A **aur** name Z-A. Sirf ek key ulti chahiye toh usi pe `Comparator.reverseOrder()` do (upar salary jaisa).
- **Lambda + chain = type inference fail**: `Comparator.comparing(e -> e.salary()).reversed()` compile nahi hota, chain mein `e` ka type `Object` infer hota hai. Method reference ya `(Emp e) -> ...` do.
- **`comparingInt` / `thenComparingInt`** primitive keys pe boxing bachate hain.

### `(a, b) -> a - b` kyun khatarnak hai

[Basics](#/topic/dsa-01) mein dekha tha: `a = -2_000_000_000`, `b = 2_000_000_000` pe `a - b` = −4 × 10^9, jo `int` mein overflow hoke **positive** ban jaata hai, aur order ulta. Sirf extreme values pe fail hota hai, toh tests pass aur bug production mein. Hamesha `Integer.compare`, `Long.compare`, `Double.compare` (ye NaN aur −0.0 bhi sahi handle karta hai).

### `int[]` ko descending sort karna

`Arrays.sort(int[], Collections.reverseOrder())` compile hi nahi hota, comparator sirf objects pe chalta hai. Options:

```java
class Descending {
    void sortThenReverse(int[] a) {               // best: O(n log n) + O(n), no boxing
        Arrays.sort(a);
        for (int l = 0, r = a.length - 1; l < r; l++, r--) {
            int t = a[l]; a[l] = a[r]; a[r] = t;
        }
    }

    Integer[] boxed(int[] a) {                    // works, but every int becomes an Integer object
        Integer[] b = Arrays.stream(a).boxed().toArray(Integer[]::new);
        Arrays.sort(b, Collections.reverseOrder());
        return b;
    }

    void bitwiseNotTrick(int[] a) {               // ~x = -x - 1 flips the order and never overflows
        for (int i = 0; i < a.length; i++) a[i] = ~a[i];
        Arrays.sort(a);
        for (int i = 0; i < a.length; i++) a[i] = ~a[i];
    }
}
```

Popular "negate, sort, negate" trick `Integer.MIN_VALUE` pe toot ti hai (`-Integer.MIN_VALUE` phir se `Integer.MIN_VALUE` hai). `~x` (= −x − 1) poori `int` range pe safe hai.

### Custom order: jab "bada" ka matlab kuch aur ho

Kabhi order kisi key se nahi, ek **rule** se aata hai. Largest Number (tutorial) mein `x` pehle aayega agar `x + y` (string concat) `y + x` se bada hai: `"3"` vs `"30"` → `"330"` > `"303"`, toh `"3"` pehle, jabki plain string compare `"30"` ko pehle rakhta. Ye comparator transitive kyun hai, woh tutorial mein.

### "Comparison method violates its general contract!"

Comparator ka contract teen rules ka hai:

1. **Antisymmetry**: `sign(cmp(a, b)) == -sign(cmp(b, a))`, aur `cmp(a, a) == 0`.
2. **Transitivity**: `a < b` aur `b < c` → `a < c`.
3. **Consistency**: `cmp(a, b) == 0` → `a` aur `b` har teesre element se ek jaisa compare hon.

TimSort merge karte waqt in rules pe bharosa karta hai, aur contradiction dikhe toh `IllegalArgumentException` phenkta hai. Ye **kabhi kabhi** hi detect hota hai (32 se chhote array pe merge hi nahi hota), isliye chhote tests pass aur production mein crash. Common culprits:

```java nocheck
(a, b) -> a < b ? -1 : 1                   // never returns 0: cmp(a, a) == 1 breaks rule 1
(a, b) -> a - b                            // overflow breaks transitivity on extreme values
(a, b) -> rnd.nextInt(3) - 1               // "shuffle by sorting": no consistent order at all
(a, b) -> Double.compare(a.score, b.score) // fine, unless score changes while the sort is running
```

Fix: comparator ko hamesha kisi **key ke natural order** pe le aao (`Integer.compare`, `Comparator.comparing(...)`), aur sort ke dauraan badalne wali values ka pehle snapshot lo.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| "Built-in sort mat use karo", O(n log n) | Merge sort (guaranteed) ya random pivot + 3-way quicksort |
| Pairs `i < j` jahan `a[i]` > kuch function of `a[j]`, count karo | Merge sort counting: sorted halves pe two pointers |
| Har element ke liye "right mein kitne chhote / bade" | Merge sort on indices (ya Fenwick tree, topic 26) |
| k-th smallest / largest, median, bina poora sort | Quickselect O(n) avg, ya heap O(n log k) |
| Values ka range chhota (≤ 10^5–10^6), letters, digits | Counting sort O(n + k) |
| O(n) chahiye aur values bade integers hain | Radix sort, ya bucket / pigeonhole |
| Sorted order mein adjacent elements ka max gap | Bucket sort + pigeonhole |
| Sirf 2–3 categories, ya bahut saare duplicates | Partition / Dutch national flag (3-way) |
| Order ek rule se define hai (concat, frequency phir value) | Custom comparator: `Integer.compare` + `thenComparing` |
| Closest pair / min difference (1D) | Sort, sirf adjacent pairs check |
| Intervals merge / overlap | Start (ya end) se sort, phir ek pass (topic 15) |
| Har element apni jagah se max k door | Insertion sort O(nk), ya size k + 1 ka heap O(n log k) |
| Linked list sort karo | Merge sort (Sort List, topic 9) |
| Sirf ek ajeeb operation allowed (prefix flip, specific swap) | Selection sort jaisa: sabse bada uthao, use final jagah bhejo |
| Even/odd ko alternate positions pe | Do index pointers, galat jagah wale ko swap |

## Pitfalls jo sorting mein sabse zyada fail karwaate hain

1. **Merge mein `<` likhna `<=` ki jagah**: stability gayi, aur inversion counting mein equal elements bhi gin gaye.
2. **Har merge call mein naya temp array**: ek buffer upar banao aur pass karo.
3. **Fixed pivot quicksort**: sorted input pe O(n²) aur `StackOverflowError`. Random pivot lo.
4. **Duplicates pe Lomuto**: random pivot ke baad bhi all-equal pe O(n²). 3-way partition ya Hoare lo.
5. **Hoare ko Lomuto ki tarah recurse karna**: `(lo, p)` aur `(p + 1, hi)`, `p − 1` nahi.
6. **Comparator bugs**: subtraction overflow, `.reversed()` se poori chain ulti, kabhi 0 return na karna.
7. **Counting sort bade range pe** (10^9 → memory gayi), ya negatives ka offset bhoolna.
8. **Conditions mein overflow**: `nums[i] > 2 * nums[j]` ko `long` mein karo; inversion count bhi `long` mein.
9. **Comparator ke andar `Integer` ka `==`**: −128..127 ke bahar reference compare hota hai. `Integer.compare` lo.
10. **`Arrays.asList(intArray)`** `List<Integer>` nahi, ek element wali `List<int[]>` deta hai. `Arrays.stream(a).boxed().toList()` lo.

::: interview
"Kaunsa sort use karoge?" ka answer ek naam nahi, ek checklist hai: **(1)** Memory: in-place chahiye toh quicksort / heap sort, memory hai toh merge sort. **(2)** Stability chahiye? Objects multi-key hain toh merge sort / TimSort. **(3)** Input lagbhag sorted hai? Insertion sort / TimSort. **(4)** Range chhoti hai? Counting / radix. **(5)** Linked list ya data disk pe? Merge sort. Is order mein bologe toh interviewer ko dikhega ki tum trade-offs samajhte ho, sirf naam ratte nahi.
:::

::: tutorial sort-an-array
#### Problem (apne words mein)
Ek integer array diya hai, use ascending order mein sort karke return karo. Shart: koi built-in sort function nahi, time O(n log n), aur extra space jitna kam ho sake. n ≤ 5 × 10^4, values −5 × 10^4 se 5 × 10^4 tak.

Example: `[5, 2, 3, 1]` → `[1, 2, 3, 5]`. `[5, 1, 1, 2, 0, 0]` → `[0, 0, 1, 1, 2, 5]`.

#### Brute force
Bubble, selection ya insertion sort: O(n²). n = 5 × 10^4 pe reverse sorted input ke liye ~1.25 × 10^9 shifts/comparisons: TLE. Random input pe bhi insertion sort ~n²/4 shifts karta hai.

Naive quicksort (first ya last element pivot) bhi yahan fail hota hai: LeetCode ke tests mein sorted arrays aur bahut saare duplicates wale arrays hain, jahan woh O(n²) ho jaata hai.

#### Optimal intuition
Pattern: **divide & conquer (merge sort)**. Contract: `mergeSort(a, lo, hi)` "a[lo..hi] ko sort karta hai". Base case 0 ya 1 element. Dono halves pe bharosa (leap of faith), phir do sorted halves ko two pointers se merge. Split hamesha beech se hai, toh har input pe log n levels × O(n) merge = O(n log n). Koi bura input exist hi nahi karta.

Do chhote optimisations:

- Temp buffer **ek baar** banao, saari merges usi ko use karein.
- `a[mid] <= a[mid + 1]` hai toh dono halves pehle se order mein hain, merge skip. Sorted input pe isse total time O(n) ho jaata hai.

Interviewer "kam space" pe push kare toh do aur options (dono neeche code mein hain):

- **Quicksort, random pivot + 3-way partition**: in-place, expected O(n log n), duplicates pe bhi safe. Chhote side pe recursion aur bade side pe loop se stack guaranteed O(log n).
- **Heap sort**: worst case bhi O(n log n) aur O(1) extra space, lekin unstable aur practice mein slow.

Bonus: is question mein values ka range sirf ~10^5 hai, toh counting sort O(n + k) bhi legal hai. Interview mein ek line mein mention karo, lekin interviewer aam taur pe comparison sort hi dekhna chahta hai.

#### Dry run
`[5, 2, 3, 1]`:

```text
mergeSort(0..3)            [5 2 3 1]
├── mergeSort(0..1)        [5 2]  -> merge [5] + [2]  -> [2 5]
└── mergeSort(2..3)        [3 1]  -> merge [3] + [1]  -> [1 3]
merge [2 5] + [1 3]        -> [1 2 3 5]
```

Aakhri merge step by step (`i` left half `[2, 5]` pe, `j` right half `[1, 3]` pe). `a[mid] = 5 > a[mid + 1] = 1`, toh early exit nahi:

| Step | a[i] | a[j] | Kaun gaya | tmp |
|---|---|---|---|---|
| 1 | 2 | 1 | 1 (right chhota) | [1] |
| 2 | 2 | 3 | 2 (left chhota) | [1, 2] |
| 3 | 5 | 3 | 3 | [1, 2, 3] |
| 4 | 5 | – | right khatam, left ka bacha copy | [1, 2, 3, 5] |

`tmp[0..3]` wapas `a` mein copy: `[1, 2, 3, 5]`.

#### Java code
Merge sort (main solution):

```java
class Solution {
    public int[] sortArray(int[] nums) {
        int[] tmp = new int[nums.length];          // one buffer, reused by every merge
        mergeSort(nums, 0, nums.length - 1, tmp);
        return nums;
    }

    // Contract: sorts a[lo..hi] (both inclusive) in ascending order.
    private void mergeSort(int[] a, int lo, int hi, int[] tmp) {
        if (lo >= hi) return;                      // 0 or 1 element: already sorted
        int mid = lo + (hi - lo) / 2;
        mergeSort(a, lo, mid, tmp);                // trust: left half comes back sorted
        mergeSort(a, mid + 1, hi, tmp);            // trust: right half comes back sorted
        if (a[mid] <= a[mid + 1]) return;          // halves already in order: nothing to merge
        merge(a, lo, mid, hi, tmp);
    }

    // Merges sorted a[lo..mid] and a[mid+1..hi] into sorted a[lo..hi].
    private void merge(int[] a, int lo, int mid, int hi, int[] tmp) {
        int i = lo, j = mid + 1, k = lo;
        while (i <= mid && j <= hi) {
            if (a[i] <= a[j]) tmp[k++] = a[i++];   // <= keeps equal keys in input order (stable)
            else tmp[k++] = a[j++];
        }
        while (i <= mid) tmp[k++] = a[i++];
        while (j <= hi) tmp[k++] = a[j++];
        System.arraycopy(tmp, lo, a, lo, hi - lo + 1);
    }
}
```

Quicksort: random pivot + 3-way partition, stack guaranteed O(log n):

```java
class Solution {
    private final Random rnd = new Random();

    public int[] sortArray(int[] nums) {
        quickSort(nums, 0, nums.length - 1);
        return nums;
    }

    private void quickSort(int[] a, int lo, int hi) {
        while (lo < hi) {
            int pivot = a[lo + rnd.nextInt(hi - lo + 1)];   // random pivot: no input is bad on purpose
            // 3-way partition: [lo, lt) < pivot, [lt, gt] == pivot, (gt, hi] > pivot
            int lt = lo, i = lo, gt = hi;
            while (i <= gt) {
                if (a[i] < pivot) swap(a, lt++, i++);
                else if (a[i] > pivot) swap(a, i, gt--);    // the new a[i] is unseen: do not move i
                else i++;
            }
            // Recurse into the smaller side, loop on the bigger one: depth stays O(log n).
            if (lt - lo < hi - gt) {
                quickSort(a, lo, lt - 1);
                lo = gt + 1;
            } else {
                quickSort(a, gt + 1, hi);
                hi = lt - 1;
            }
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

Heap sort: O(1) extra space:

```java
class Solution {
    public int[] sortArray(int[] nums) {
        int n = nums.length;
        for (int i = n / 2 - 1; i >= 0; i--) siftDown(nums, i, n);   // build a max-heap bottom-up: O(n)
        for (int end = n - 1; end > 0; end--) {
            swap(nums, 0, end);            // current max goes to its final slot
            siftDown(nums, 0, end);        // the heap is now nums[0..end-1]
        }
        return nums;
    }

    // Moves a[i] down until it is bigger than both children; the heap occupies a[0..size-1].
    private void siftDown(int[] a, int i, int size) {
        while (true) {
            int largest = i, l = 2 * i + 1, r = 2 * i + 2;
            if (l < size && a[l] > a[largest]) largest = l;
            if (r < size && a[r] > a[largest]) largest = r;
            if (largest == i) return;
            swap(a, i, largest);
            i = largest;
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i]; a[i] = a[j]; a[j] = t;
    }
}
```

#### Complexity
Merge sort: Time O(n log n) har case mein (sorted input pe early exit se O(n)). Space O(n) buffer + O(log n) stack.

Quicksort: Time O(n log n) expected; O(n²) worst case sirf bahut bure luck se. All-equal array ek hi partition mein khatam: O(n). Space O(log n) stack, guaranteed (chhote side pe hi recursion).

Heap sort: Time O(n log n) worst case bhi. Space O(1).

#### Common mistakes
- Har `merge` call mein `new int[hi - lo + 1]`: sahi chalega, lekin bahut saare allocations. Ek buffer pass karo.
- Merge ke baad `tmp` se wapas `a` mein copy bhoolna, ya galat offset se copy karna. `System.arraycopy(tmp, lo, a, lo, len)`, 0 se nahi.
- Quicksort mein fixed pivot, ya duplicates pe Lomuto: LeetCode pe TLE. Random pivot + 3-way partition lo.
- Heap sort mein build loop `n / 2 - 1` se shuru na karna, ya swap ke baad heap size (`end`) kam na karna. Tab sorted hissa phir se heap mein ghus jaata hai.
:::

::: tutorial largest-number
#### Problem (apne words mein)
Non-negative integers ki list hai. Inhe kisi bhi order mein laga ke (har number poora rahega, digits alag nahi honge) sabse bada possible number banao, aur use **string** mein return karo, kyunki woh `long` se bhi bada ho sakta hai.

Example: `[10, 2]` → `"210"`. `[3, 30, 34, 5, 9]` → `"9534330"`. `[0, 0]` → `"0"` (`"00"` nahi).

#### Brute force
Saare n! orders try karo, har order ki string banao, sabse badi rakho. n 100 tak hai; 100! permutations ka sawaal hi nahi. n = 10 pe bhi 36 lakh permutations × string building.

Pehle do "smart" guesses bhi galat hain:

- Numbers ko numerically descending sort karo: `[10, 2]` → `"102"`, jabki `"210"` bada hai.
- Strings ko lexicographically descending sort karo: `"30"` > `"3"` (same prefix, lambi string badi), toh `"303"`, jabki `"330"` bada hai.

#### Optimal intuition
Pattern: **custom comparator (exchange argument)**. Kisi bhi do pieces `x` aur `y` ke liye sirf ek sawaal: **`x` pehle ya `y` pehle?** Dono try karke dekho: `x + y` vs `y + x` (string concatenation). Dono ki length same hai, toh string compare hi numeric compare hai. Jo bada bane, wahi order.

Ye local rule global answer kyun deta hai? Exchange argument: maan lo final answer mein kahin do **adjacent** pieces `x y` hain jahan `y + x` > `x + y`. Unhe swap karo: aage ka aur peeche ka hissa same, beech ka hissa bada, total length same, toh poora number bada ho gaya. Matlab optimal answer mein koi adjacent pair "galat order" mein ho hi nahi sakta, yaani woh is comparator ke hisaab se sorted hai.

Sort ke liye comparator **transitive** hona chahiye (warna "violates its general contract"). Ye hai, aur proof chhota sa hai: `x` ke p digits aur `y` ke q digits hon, toh `x + y` ki value x·10^q + y hai. Toh `x + y > y + x` ⇔ x·(10^q − 1) > y·(10^p − 1) ⇔ x / (10^p − 1) > y / (10^q − 1). Har number ka ek fixed real-number key hai, aur comparator bas usi key ko compare kar raha hai, toh transitive.

Edge case: sort ke baad sabse badi piece hi `"0"` hai, toh saari pieces `"0"` hain. Answer `"0"`.

#### Dry run
`[3, 30, 34, 5, 9]`. Kuch key comparisons:

| x | y | x + y | y + x | Kaun pehle |
|---|---|---|---|---|
| 3 | 30 | 330 | 303 | 3 |
| 34 | 3 | 343 | 334 | 34 |
| 5 | 34 | 534 | 345 | 5 |
| 9 | 5 | 95 | 59 | 9 |
| 30 | 34 | 3034 | 3430 | 34 |

Sorted order: `9, 5, 34, 3, 30` → `"9534330"`.

#### Java code
```java
class Solution {
    public String largestNumber(int[] nums) {
        String[] parts = new String[nums.length];
        for (int i = 0; i < nums.length; i++) parts[i] = String.valueOf(nums[i]);
        // x goes before y when x+y is the bigger concatenation (same length, so string order = numeric order)
        Arrays.sort(parts, (x, y) -> (y + x).compareTo(x + y));
        if (parts[0].equals("0")) return "0";        // the biggest piece is "0", so every piece is "0"
        StringBuilder sb = new StringBuilder();
        for (String p : parts) sb.append(p);
        return sb.toString();
    }
}
```

#### Complexity
Time: O(n log n · L) — O(n log n) comparisons, aur har comparison do strings banata aur compare karta hai jinki length ≤ 2L (L ≤ 10 digits). Space: O(n · L) — pieces aur result string.

#### Common mistakes
- Comparator ulta likhna: `(x + y).compareTo(y + x)` sabse **chhota** number banata hai. Bada pehle chahiye, toh `(y + x).compareTo(x + y)`.
- Concatenation ko `Long.parseLong` se number bana ke compare karna: do 10-digit numbers ka concat 20 digits ka hai, `long` (19 digits tak) mein nahi aata.
- `[0, 0]` pe `"00"` return kar dena.
- Plain `Arrays.sort(parts, Collections.reverseOrder())`: ye `"30"` ko `"3"` se pehle rakhta hai.
:::

::: tutorial relative-sort-array
#### Problem (apne words mein)
Do arrays hain: `arr1` aur `arr2`. `arr2` ke elements distinct hain aur sab `arr1` mein maujood hain. `arr1` ko aise reorder karo ki jo values `arr2` mein hain woh `arr2` ke order mein aayein (har value ki saari copies ek saath), aur jo `arr2` mein nahi hain woh end mein ascending order mein. Values 0 se 1000 tak, lengths ≤ 1000.

Example: `arr1 = [2, 3, 1, 3, 2, 4, 6, 7, 9, 2, 19]`, `arr2 = [2, 1, 4, 3, 9, 6]` → `[2, 2, 2, 1, 4, 3, 3, 9, 6, 7, 19]`.

#### Brute force
Sabse seedha: `arr2` ke har value ke liye poora `arr1` scan karke matching copies nikaalo, phir bache hue elements sort karke end mein lagao. O(n·m + n log n).

Thoda better: custom comparator. Har value ka **rank** nikaalo: `arr2` mein index i pe hai toh rank i, nahi hai toh rank `1000 + value`. `arr2` ki length ≤ 1000 hai, toh ye rank saare `arr2` ranks ke baad aayega, aur aapas mein value ke order mein. Phir rank se sort:

```java
class Solution {
    public int[] relativeSortArray(int[] arr1, int[] arr2) {
        Map<Integer, Integer> pos = new HashMap<>();
        for (int i = 0; i < arr2.length; i++) pos.put(arr2[i], i);
        Integer[] boxed = Arrays.stream(arr1).boxed().toArray(Integer[]::new);
        // rank = index in arr2, or 1000 + value for values missing from arr2 (they go last, ascending)
        Arrays.sort(boxed, Comparator.comparingInt(x -> pos.getOrDefault(x, 1000 + x)));
        return Arrays.stream(boxed).mapToInt(Integer::intValue).toArray();
    }
}
```

Sahi hai aur general hai (range bada ho tab bhi chalega). Lekin O(n log n), aur boxing ka overhead.

#### Optimal intuition
Pattern: **counting sort**. Values 0..1000 hain, toh compare karne ki zaroorat hi nahi. `count[v]` = `arr1` mein v kitni baar hai. Ab output likhna simple hai:

1. `arr2` ke order mein chalo: har value v ko `count[v]` baar likho, aur count ko 0 tak ghatao.
2. Phir v = 0 se 1000 tak chalo: jiska count abhi bhi > 0 hai, woh `arr2` mein nahi tha; use utni baar likho. Ye loop khud ascending hai, toh "baaki ascending" free mein mil gaya.

Saari information `count` mein aa chuki hai, toh output seedha `arr1` mein overwrite kar sakte ho.

#### Dry run
`arr1 = [2, 3, 1, 3, 2, 4, 6, 7, 9, 2, 19]`, `arr2 = [2, 1, 4, 3, 9, 6]`.

Counts (sirf non-zero): `1:1, 2:3, 3:2, 4:1, 6:1, 7:1, 9:1, 19:1`.

| Phase | Value | Count | Output ab tak |
|---|---|---|---|
| arr2 | 2 | 3 | 2 2 2 |
| arr2 | 1 | 1 | 2 2 2 1 |
| arr2 | 4 | 1 | 2 2 2 1 4 |
| arr2 | 3 | 2 | 2 2 2 1 4 3 3 |
| arr2 | 9 | 1 | ... 3 3 9 |
| arr2 | 6 | 1 | ... 3 9 6 |
| leftover | 7 | 1 | ... 9 6 7 |
| leftover | 19 | 1 | ... 6 7 19 |

Final: `[2, 2, 2, 1, 4, 3, 3, 9, 6, 7, 19]`.

#### Java code
```java
class Solution {
    public int[] relativeSortArray(int[] arr1, int[] arr2) {
        int[] count = new int[1001];                 // values are in [0, 1000]
        for (int x : arr1) count[x]++;
        int k = 0;
        for (int x : arr2) {                         // arr2's values first, in arr2's order
            while (count[x] > 0) {
                arr1[k++] = x;
                count[x]--;
            }
        }
        for (int v = 0; v <= 1000; v++) {            // values missing from arr2 still have counts: ascending for free
            while (count[v] > 0) {
                arr1[k++] = v;
                count[v]--;
            }
        }
        return arr1;
    }
}
```

#### Complexity
Time: O(n + m + K) — `arr1` ek baar count, har element ek baar likha gaya, aur K = 1001 ka loop. Space: O(K) count array (output `arr1` mein hi likha).

#### Common mistakes
- Count array `new int[1000]` banana: value 1000 pe `ArrayIndexOutOfBoundsException`. Range inclusive hai, size `max + 1`.
- `arr2` wali values likhne ke baad unka count zero na hona: leftover loop unhe dobara likh dega.
- Comparator version mein `pos.get(a) == pos.get(b)` likhna: `Integer` ka `==` 127 ke upar reference compare karta hai. `Integer.compare` ya `comparingInt` lo.
- Leftover values ko ascending ki jagah `arr1` ke original order mein chhod dena.
:::

::: tutorial reverse-pairs
#### Problem (apne words mein)
Integer array mein aise pairs `(i, j)` gino jahan `i < j` aur `nums[i] > 2 × nums[j]`. n ≤ 5 × 10^4, values poori `int` range mein (negative bhi).

Example: `[1, 3, 2, 3, 1]` → 2 (index 1 aur 4: 3 > 2; index 3 aur 4: 3 > 2). `[2, 4, 3, 5, 1]` → 3 (4, 3 aur 5, teeno last wale 1 ke saath).

#### Brute force
Do loops, har pair check: O(n²), n = 5 × 10^4 pe ~1.25 × 10^9 checks: TLE. Upar se `2 * nums[j]` int mein overflow karta hai (nums[j] = 2^30 pe hi 2^31).

#### Optimal intuition
Pattern: **merge sort counting**. Concept section wala inversion trick, ek twist ke saath.

Pairs teen tarah ke: dono left half mein, dono right half mein (recursion ginegi), ya cross. Cross pairs ka count halves ke andar ka order badalne se nahi badalta, toh recursion se dono halves **sorted** le lo. Ab sorted halves pe:

- Left half ke har `a[i]` ke liye, right half mein kitne `a[j]` hain jinke liye `a[i] > 2·a[j]`? Right half sorted hai, toh ye ek **prefix** hai: `j` ko tab tak aage badhao jab tak condition sach hai. Count = `j − (mid + 1)`.
- `a[i]` badhta jaata hai (left bhi sorted hai), toh woh prefix bhi sirf badhta hai: `j` kabhi peeche nahi jaata. Poore left half ke liye ek hi pass, O(n). Negative values se bhi farak nahi padta, prefix wala argument tab bhi sach hai.

Twist: inversions mein condition (`a[i] > a[j]`) merge ke comparison jaisi thi, toh merge ke andar hi gin lete the. Yahan condition `a[i] > 2·a[j]` alag hai, toh **pehle alag pass se gino, phir normal merge karo**. Merge chhodna nahi hai, kyunki parent level sorted halves pe bharosa kar raha hai.

#### Dry run
`[1, 3, 2, 3, 1]`, pehla split `[1, 3, 2]` + `[3, 1]`:

| Merge | Left (sorted) | Right (sorted) | Counting pass | Cross count | Merged |
|---|---|---|---|---|---|
| [1] + [3] | [1] | [3] | 1 > 6? nahi | 0 | [1, 3] |
| [1, 3] + [2] | [1, 3] | [2] | 1 > 4? nahi. 3 > 4? nahi | 0 | [1, 2, 3] |
| [3] + [1] | [3] | [1] | 3 > 2? haan, j aage | 1 | [1, 3] |
| top | [1, 2, 3] | [1, 3] | 1 > 2? nahi (0). 2 > 2? nahi (0). 3 > 2? haan, j aage; 3 > 6? nahi (1) | 1 | [1, 1, 2, 3, 3] |

Total = 0 + 0 + 1 + 1 = **2**.

#### Java code
```java
class Solution {
    public int reversePairs(int[] nums) {
        return sortCount(nums, 0, nums.length - 1, new int[nums.length]);
    }

    // Contract: returns the reverse pairs inside a[lo..hi] and leaves a[lo..hi] sorted.
    private int sortCount(int[] a, int lo, int hi, int[] tmp) {
        if (lo >= hi) return 0;
        int mid = lo + (hi - lo) / 2;
        int count = sortCount(a, lo, mid, tmp) + sortCount(a, mid + 1, hi, tmp);

        // Cross pairs. Both halves are sorted now, and j only ever moves forward.
        int j = mid + 1;
        for (int i = lo; i <= mid; i++) {
            while (j <= hi && (long) a[i] > 2L * a[j]) j++;
            count += j - (mid + 1);                  // a[mid+1..j-1] all pair with a[i]
        }

        // Normal stable merge, so the parent call gets a sorted range.
        int i = lo, k = lo;
        j = mid + 1;
        while (i <= mid && j <= hi) tmp[k++] = (a[i] <= a[j]) ? a[i++] : a[j++];
        while (i <= mid) tmp[k++] = a[i++];
        while (j <= hi) tmp[k++] = a[j++];
        System.arraycopy(tmp, lo, a, lo, hi - lo + 1);
        return count;
    }
}
```

Count `int` mein theek hai: zyada se zyada n(n − 1)/2 ≈ 1.25 × 10^9 pairs, jo `Integer.MAX_VALUE` se kam hai.

#### Complexity
Time: O(n log n) — har level pe counting pass O(n) aur merge O(n), aur log n levels. Space: O(n) temp buffer + O(log n) stack.

#### Common mistakes
- `2 * a[j]` int mein: `a[j] = 1_500_000_000` pe overflow hoke negative, aur condition ulti. `2L * a[j]` aur `(long) a[i]` lo.
- Counting ko merge ke andar ghusa dena (merge wale `a[i] <= a[j]` comparison ke saath): woh `a[i] > a[j]` wale pairs ginega, `> 2·a[j]` wale nahi.
- Har `i` ke liye `j` ko `mid + 1` se reset karna: har level O(n²), poora fayda khatam.
- Count karke merge bhool jaana: parent level ke halves sorted nahi rahenge aur unki two-pointer counting galat ho jaayegi.
:::

::: practice count-of-smaller-numbers-after-self
@hint
Merge karte waqt jab left half ka koi element output mein jaata hai, right half ke kitne elements usse **pehle** ja chuke hain? Woh sab usse chhote the aur original array mein uske right mein the. Lekin merge mein values jagah badalti hain, toh count kis ke khaate mein likhoge?
@approach
Merge sort with indices. Values ki jagah ek `idx` array sort karo (`nums[idx[k]]` ke hisaab se), taaki har element ki original position yaad rahe, aur count `res[original index]` mein jode.

1. `idx = [0, 1, ..., n − 1]`; `sort(lo, hi)` `idx[lo..hi]` ko value se sort karta hai.
2. Merge mein ek counter `rightTaken`: right half se ab tak kitne elements output mein gaye.
3. Right element uthaya → `rightTaken++`. Left element uthaya → `res[idx[i]] += rightTaken`.
4. Tie pe **left pehle** (`<=`), kyunki equal value "smaller" nahi hai.

Ye inversion counting hi hai, bas har left element apne inversions khud ginta hai. (Fenwick tree + coordinate compression bhi O(n log n) deta hai, topic 26.)

Time: O(n log n). Space: O(n).

```java
class Solution {
    private int[] nums, idx, tmp, res;

    public List<Integer> countSmaller(int[] nums) {
        int n = nums.length;
        this.nums = nums;
        idx = new int[n];
        tmp = new int[n];
        res = new int[n];
        for (int i = 0; i < n; i++) idx[i] = i;
        sort(0, n - 1);
        List<Integer> ans = new ArrayList<>(n);
        for (int c : res) ans.add(c);
        return ans;
    }

    // Sorts idx[lo..hi] by value; adds to res every smaller value that sits to the right inside this range.
    private void sort(int lo, int hi) {
        if (lo >= hi) return;
        int mid = lo + (hi - lo) / 2;
        sort(lo, mid);
        sort(mid + 1, hi);
        int i = lo, j = mid + 1, k = lo, rightTaken = 0;
        while (i <= mid || j <= hi) {
            if (j > hi || (i <= mid && nums[idx[i]] <= nums[idx[j]])) {
                res[idx[i]] += rightTaken;           // those right elements are smaller and were to its right
                tmp[k++] = idx[i++];
            } else {
                rightTaken++;
                tmp[k++] = idx[j++];
            }
        }
        System.arraycopy(tmp, lo, idx, lo, hi - lo + 1);
    }
}
```
:::

::: practice sort-array-by-increasing-frequency
@hint
Do keys hain: pehle frequency (kam wala pehle), tie pe value (badi wali pehle). Pehle frequency gino, phir ek comparator. Yaad rakho, `int[]` pe comparator nahi chalta.
@approach
Custom comparator. Values −100..100 hain, toh `freq[x + 100]` array kaafi hai (HashMap bhi chalega). `Integer[]` mein box karo aur sort: frequency ascending, tie pe `Integer.compare(b, a)` (value descending). Phir wapas `int[]`.

Boxing se bachna ho toh dono keys ek `int` mein encode kar sakte ho: `key = freq × 1000 + (100 − x)`. Normal ascending `Arrays.sort` pe chhoti frequency pehle aayegi, aur tie pe bada x (kyunki `100 − x` chhota). Sort ke baad `x = 100 − key % 1000`. Interview mein comparator wala version zyada readable hai.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int[] frequencySort(int[] nums) {
        int[] freq = new int[201];                   // values are in [-100, 100]
        for (int x : nums) freq[x + 100]++;
        Integer[] boxed = Arrays.stream(nums).boxed().toArray(Integer[]::new);
        Arrays.sort(boxed, (a, b) -> {
            int fa = freq[a + 100], fb = freq[b + 100];
            return fa != fb ? Integer.compare(fa, fb)    // rarer value first
                            : Integer.compare(b, a);     // same frequency: bigger value first
        });
        return Arrays.stream(boxed).mapToInt(Integer::intValue).toArray();
    }
}
```
:::

::: practice height-checker
@hint
"Expected" order bas sorted order hai. Heights sirf 1..100 hain, toh sort karne ke liye compare karna zaroori hai?
@approach
Counting sort. `count[h]` bharo. Phir `heights` ko left se padho, aur saath mein ek pointer `v` rakho jo "sorted order mein is position pe kaunsi height aani chahiye" batata hai: `count[v] == 0` ho toh `v++`. `heights[i] != v` ho toh mismatch gino, phir `count[v]--`. Sorted array alag se banane ki bhi zaroorat nahi padi.

Clone karke `Arrays.sort` bhi bilkul theek hai (n ≤ 100, O(n log n)), lekin pattern counting sort ka hai.

Time: O(n + 100). Space: O(100).

```java
class Solution {
    public int heightChecker(int[] heights) {
        int[] count = new int[101];                  // 1 <= heights[i] <= 100
        for (int h : heights) count[h]++;
        int mismatches = 0, v = 1;
        for (int h : heights) {
            while (count[v] == 0) v++;               // v = the height that belongs here in sorted order
            if (h != v) mismatches++;
            count[v]--;
        }
        return mismatches;
    }
}
```
:::

::: practice minimum-absolute-difference
@hint
Sort karne ke baad sabse kam difference kin pairs ka ho sakta hai? Kya kabhi koi non-adjacent pair adjacent pair se kam difference de sakta hai?
@approach
Sort + adjacent pairs. Sorted array mein `a[i] < a[k] < a[j]` ho toh `a[j] − a[i]` > `a[k] − a[i]`, toh minimum difference hamesha kisi **adjacent** pair ka hota hai. Ek pass:

1. Sort.
2. Har i ke liye `diff = a[i + 1] − a[i]`. `diff < best` ho toh list clear karo aur `best = diff`; phir `diff == best` ho toh pair add karo.

Pairs apne aap ascending order mein aate hain. Elements distinct hain, toh diff > 0. Values ±10^6, diff ≤ 2 × 10^6, `int` mein aaram se.

Time: O(n log n). Space: O(1) extra (output aur sort ka stack chhod ke).

```java
class Solution {
    public List<List<Integer>> minimumAbsDifference(int[] arr) {
        Arrays.sort(arr);
        List<List<Integer>> res = new ArrayList<>();
        int best = Integer.MAX_VALUE;
        for (int i = 0; i + 1 < arr.length; i++) {
            int diff = arr[i + 1] - arr[i];
            if (diff < best) {                       // a strictly smaller gap: start over
                best = diff;
                res.clear();
            }
            if (diff == best) res.add(List.of(arr[i], arr[i + 1]));
        }
        return res;
    }
}
```
:::

::: practice maximum-gap
@hint
n numbers ki range `max − min` hai aur unke beech n − 1 gaps hain. Sabse bada gap kam se kam kitna hoga? Agar bucket ka size usse chhota rakho, toh kya answer kabhi ek bucket ke andar ho sakta hai?
@approach
Bucket sort + pigeonhole. n − 1 gaps ka sum `max − min` hai, toh sabse bada gap ≥ ⌈(max − min) / (n − 1)⌉. Bucket size `size = max(1, (max − min) / (n − 1))` rakho. Ek bucket ke andar do numbers ka difference ≤ size − 1 < answer, toh answer hamesha **ek bucket ke max aur agle non-empty bucket ke min** ke beech hai. Har bucket ka sirf min aur max chahiye, bucket ke andar sort nahi.

1. n < 2 ya min == max → 0.
2. Bucket index `(x − min) / size`; har bucket ka min/max update.
3. Non-empty buckets ko order mein chalo; `bucketMin − prevMax` ka maximum answer hai.

Radix sort (O(d·n)) karke adjacent differences dekhna bhi linear hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public int maximumGap(int[] nums) {
        int n = nums.length;
        if (n < 2) return 0;
        int min = Integer.MAX_VALUE, max = Integer.MIN_VALUE;
        for (int x : nums) {
            min = Math.min(min, x);
            max = Math.max(max, x);
        }
        if (min == max) return 0;
        int size = Math.max(1, (max - min) / (n - 1));   // the answer is at least this big
        int buckets = (max - min) / size + 1;
        int[] bMin = new int[buckets], bMax = new int[buckets];
        Arrays.fill(bMin, Integer.MAX_VALUE);
        Arrays.fill(bMax, Integer.MIN_VALUE);
        for (int x : nums) {
            int b = (x - min) / size;
            bMin[b] = Math.min(bMin[b], x);
            bMax[b] = Math.max(bMax[b], x);
        }
        int best = 0, prevMax = min;
        for (int b = 0; b < buckets; b++) {
            if (bMin[b] == Integer.MAX_VALUE) continue;  // empty bucket
            best = Math.max(best, bMin[b] - prevMax);    // gap between neighbouring buckets
            prevMax = bMax[b];
        }
        return best;
    }
}
```
:::

::: practice wiggle-sort-ii
@hint
Sorted array ko "chhota half" aur "bada half" mein baanto: even indices pe chhote, odd pe bade. Lekin median ki copies paas paas aa gayi toh strict `<` toot jaayega. Dono halves ko **ulte order** mein bharo toh kya hoga?
@approach
Sort karo, `mid = (n + 1) / 2`. Even indices (0, 2, 4, ...) pe chhota half `s[0..mid−1]` **ulte order** mein (`s[mid−1]`, `s[mid−2]`, ...), odd indices pe bada half `s[mid..n−1]` bhi ulte order mein. Har odd position bade half se hai aur uske padosi chhote half se, toh `<` aur `>` bante hain. Khatra sirf median ki copies se hai, jo chhote half ke end aur bade half ke start pe baithi hain. Ulta bharne se chhote half ki medians shuru ke even slots mein aur bade half ki medians aakhri odd slots mein jaati hain, yaani ek doosre se door. Seedha bharte toh `[4, 5, 5, 6]` → `[4, 5, 5, 6]` mein `5, 5` adjacent ho jaate.

Pattern wala follow-up (O(n) average): poora sort zaroori nahi. Sirf itna chahiye ki median se chhote, median ki copies, aur median se bade alag blocks mein hon. **Quickselect** (3-way partition ke saath) median dhoondhte dhoondhte array ko `[< median][= median][> median]` bana deta hai; phir wahi ulti filling. (Famous O(1) space version "virtual indexing" se partition seedha final positions pe karta hai, lekin interview mein ye version kaafi hai.)

Time: O(n log n) sort version, O(n) average quickselect version. Space: O(n) copy.

```java
class Solution {
    public void wiggleSort(int[] nums) {
        int n = nums.length;
        int[] s = nums.clone();
        Arrays.sort(s);
        int a = (n + 1) / 2 - 1, b = n - 1;          // ends of the small half and the big half
        for (int i = 0; i < n; i++) {
            nums[i] = (i % 2 == 0) ? s[a--] : s[b--];
        }
    }
}
```

Quickselect + 3-way partition (O(n) average):

```java
class Solution {
    private final Random rnd = new Random();

    public void wiggleSort(int[] nums) {
        int n = nums.length;
        int[] s = nums.clone();
        int mid = (n + 1) / 2;
        select(s, mid - 1);                          // s becomes [< median][== median][> median]
        int a = mid - 1, b = n - 1;
        for (int i = 0; i < n; i++) {
            nums[i] = (i % 2 == 0) ? s[a--] : s[b--];
        }
    }

    // 3-way quickselect: leaves s[k] = k-th smallest, with all copies of it in one block around k.
    private void select(int[] s, int k) {
        int lo = 0, hi = s.length - 1;
        while (lo < hi) {
            int pivot = s[lo + rnd.nextInt(hi - lo + 1)];
            int lt = lo, i = lo, gt = hi;
            while (i <= gt) {
                if (s[i] < pivot) swap(s, lt++, i++);
                else if (s[i] > pivot) swap(s, i, gt--);
                else i++;
            }
            if (k < lt) hi = lt - 1;
            else if (k > gt) lo = gt + 1;
            else return;
        }
    }

    private void swap(int[] s, int i, int j) {
        int t = s[i]; s[i] = s[j]; s[j] = t;
    }
}
```
:::

::: practice pancake-sorting
@hint
Ek flip prefix ko ulta karta hai. Do flips se kisi bhi element ko kisi bhi prefix ke **aakhri** slot tak kaise le jaaoge? Sabse bade element se shuru karo.
@approach
Selection sort via flips. `size` = n se 2 tak: value `size` (array permutation hai, toh ye sabse bada bacha element hai) kis index `i` pe hai, dhoondho.

1. `i == size − 1`: already sahi jagah pe, skip.
2. `i > 0` ho toh `flip(i + 1)`: woh front pe aa gaya.
3. `flip(size)`: front se uski final jagah `size − 1` pe.

Ab index `size − 1` aur uske aage ka hissa final hai, kabhi touch nahi hoga. Har element ke max 2 flips, toh ≤ 2n flips (limit 10n hai). Koi bhi valid sequence accept hoti hai.

Time: O(n²) (har round O(n) search + O(n) flips). Space: O(1) extra (output list chhod ke).

```java
class Solution {
    public List<Integer> pancakeSort(int[] arr) {
        List<Integer> flips = new ArrayList<>();
        for (int size = arr.length; size > 1; size--) {
            int i = 0;
            while (arr[i] != size) i++;              // arr is a permutation of 1..n
            if (i == size - 1) continue;             // already in its final slot
            if (i > 0) {
                flip(arr, i + 1);                    // bring it to the front
                flips.add(i + 1);
            }
            flip(arr, size);                         // send it from the front to index size - 1
            flips.add(size);
        }
        return flips;
    }

    private void flip(int[] a, int k) {              // reverses a[0..k-1]
        for (int l = 0, r = k - 1; l < r; l++, r--) {
            int t = a[l]; a[l] = a[r]; a[r] = t;
        }
    }
}
```
:::

::: practice sort-array-by-parity-ii
@hint
Do pointers: ek sirf even indices pe chalta hai, ek sirf odd pe. Jab even index pe odd value mile, toh kahin na kahin kisi odd index pe even value bhi galat baithi hogi.
@approach
Two index partition. `i` = 0, 2, 4, ... aur `j` = 1, 3, 5, .... Jab `nums[i]` odd hai, `j` ko (2 ke step se) tab tak aage badhao jab tak `nums[j]` even na mile, phir swap. Aadhe numbers even aur aadhe odd hain, toh jitne even slots galat hain utne hi odd slots galat hain: `j` hamesha kuch na kuch dhoondh lega, aur poore algorithm mein `j` sirf aage jaata hai.

Time: O(n) (i aur j dono ek-ek baar chalte hain). Space: O(1).

```java
class Solution {
    public int[] sortArrayByParityII(int[] nums) {
        int j = 1;                                   // walks odd indices
        for (int i = 0; i < nums.length; i += 2) {   // walks even indices
            if (nums[i] % 2 == 1) {                  // odd value sitting at an even index
                while (nums[j] % 2 == 1) j += 2;     // find an even value sitting at an odd index
                int t = nums[i]; nums[i] = nums[j]; nums[j] = t;
            }
        }
        return nums;
    }
}
```
:::

::: quiz
@q Inme se kaunsa sort (standard implementation mein) **stable** hai?
@options
- Quicksort (Lomuto partition)
- Heap sort
- Merge sort
- Selection sort
@answer 3
@explain Merge sort tie pe left half se uthata hai (`<=`), toh equal keys ka order bacha rehta hai. Quicksort aur heap sort swaps se elements ko door tak kooda dete hain. Selection sort bhi: `[2a, 2b, 1]` → `[1, 2b, 2a]`.
:::

::: quiz
@q Java mein `Arrays.sort(int[])` aur `Arrays.sort(Integer[])` ke baare mein kaunsa statement sahi hai?
@options
- Dono TimSort use karte hain
- `int[]` pe dual-pivot quicksort (unstable), `Integer[]` pe TimSort (stable)
- `int[]` pe TimSort, `Integer[]` pe dual-pivot quicksort
- Dono merge sort use karte hain, isliye dono stable hain
@answer 2
@explain Primitives ke liye stability ka koi matlab nahi (do 5 mein farak nahi kar sakte), toh tez aur kam memory wala dual-pivot quicksort. Objects ke liye stable TimSort, kyunki equal key wale objects baaki fields mein alag ho sakte hain.
:::

::: quiz
@q `arr` ek `Integer[]` hai. Ye comparator kab galat order deta hai?
```java nocheck
Arrays.sort(arr, (a, b) -> a - b);
```
@options
- Kabhi nahi, ye ascending sort ka standard tareeka hai
- Jab array mein duplicates hon
- Jab `a - b` int range ke bahar jaaye, jaise a = -2_000_000_000, b = 2_000_000_000
- Sirf jab array khaali ho
@answer 3
@explain −4 × 10^9 `int` mein overflow hoke positive ban jaata hai, toh comparator kehta hai a > b. Hamesha `Integer.compare(a, b)` ya `Comparator.naturalOrder()` lo.
:::

::: quiz
@q Is sort ke baad `list` kis order mein hogi?
```java nocheck
list.sort(Comparator.comparing(Emp::dept)
        .thenComparing(Emp::name)
        .reversed());
```
@options
- dept A-Z, same dept mein name Z-A
- dept Z-A, same dept mein name A-Z
- dept Z-A, same dept mein name Z-A
- Compile error
@answer 3
@explain `.reversed()` poori chain ke result ko ulta karta hai, sirf aakhri key ko nahi. Sirf name ulta chahiye toh `.thenComparing(Emp::name, Comparator.reverseOrder())`.
:::

::: quiz
@q Lomuto partition (pivot = last element) wala quicksort ek already sorted array (size n) pe kitna time lega?
@options
- O(n)
- O(n log n)
- O(n²)
- O(log n)
@answer 3
@explain Har baar pivot sabse bada element hai, toh partition n − 1 aur 0 mein toot ta hai: n + (n − 1) + ... = O(n²), aur recursion depth n (bade n pe `StackOverflowError`). Random pivot isko theek karta hai.
:::

::: quiz
@q 10^7 exam scores sort karne hain, har score 0 se 100 ke beech integer hai. Sabse achha choice kaunsa hai?
@options
- Merge sort
- Quicksort with random pivot
- Counting sort
- Heap sort
@answer 3
@explain Range k = 101 bahut chhoti hai, toh counting sort O(n + k), practically O(n). Comparison sorts n log n ki limit se neeche nahi ja sakte.
:::

::: quiz
@q Ek array mein har element apni final sorted position se zyada se zyada 2 position door hai. Insertion sort ka time kya hoga?
@options
- O(n²)
- O(n log n)
- O(n)
- O(2^n)
@answer 3
@explain Insertion sort ka time O(n + inversions) hai. Har element max k jagah door ho toh har element ke saath O(k) inversions hi ban sakti hain, total O(nk). k = 2 constant hai, toh O(n).
:::

::: quiz
@q Merge sort se inversions ginte waqt (left half = `a[lo..mid]`), jab right half ka `a[j]` left half ke `a[i]` se pehle output mein jaata hai, kitne inversions add karte ho?
@options
- 1
- `j − mid`
- `mid − i + 1`
- `hi − j + 1`
@answer 3
@explain Left half sorted hai aur `a[i] > a[j]`, toh `a[i..mid]` ke saare elements `a[j]` se bade hain, aur sab original array mein `a[j]` se pehle the. Woh `mid − i + 1` elements hain.
:::

::: quiz
@q Random pivot wale quickselect se k-th smallest element nikaalne ka **average** time kya hai?
@options
- O(log n)
- O(n)
- O(n log n)
- O(n²)
@answer 2
@explain Har partition ke baad sirf ek side mein jaate hain, aur woh side average mein lagbhag aadhi hoti hai: n + n/2 + n/4 + ... ≈ 2n. Worst case O(n²) hai (har baar kharab pivot), lekin random pivot ke saath bahut unlikely.
:::

::: quiz
@q Ye comparator `Arrays.sort` mein "Comparison method violates its general contract!" kyun dila sakta hai?
```java nocheck
(a, b) -> a < b ? -1 : 1
```
@options
- Kyunki ye descending order deta hai
- Kyunki equal elements pe dono taraf 1 deta hai, toh cmp(a, b) aur cmp(b, a) dono positive ho jaate hain
- Kyunki lambda comparator allowed nahi hai
- Kyunki ye boxing karta hai
@answer 2
@explain Contract kehta hai `sign(cmp(a, b)) == -sign(cmp(b, a))` aur `cmp(a, a) == 0`. Equal elements pe ye "a > b" aur "b > a" ek saath bolta hai. TimSort ko merge karte waqt ye contradiction dikh sakta hai, aur tab woh `IllegalArgumentException` phenkta hai.
:::

::: drill w-sort-merge
@problem
Merge sort khud likho: `mergeSort(int[] arr)` array ko ascending order mein sort kare (in place, yaani wahi array sort ho jaaye). `Arrays.sort` use nahi karna.

| Input | Output |
|---|---|
| [38, 27, 43, 3, 9, 82, 10] | [3, 9, 10, 27, 38, 43, 82] |
| [4, 4, 1] | [1, 4, 4] |
| [] | [] |
@hint
Array ko beech se do hisson mein todo, dono ko recursion se sort karo, phir do sorted hisson ko ek temp array ki madad se merge karo.
@solution
`sort(lo, hi)`: agar `lo >= hi` toh ek hi element hai, already sorted. Warna `mid = lo + (hi - lo) / 2`, `sort(lo, mid)`, `sort(mid + 1, hi)`, phir `merge`. Merge mein do pointers `i` (left half) aur `j` (right half) chalao, chhota wala temp mein daalo, bacha hua copy karo, aur temp ko wapas `arr[lo..hi]` mein likh do. Trap: `arr[i] <= arr[j]` ki jagah `<` likhna. Sort tab bhi sahi rahega, lekin **stable** nahi rahega (equal elements ka order badal jaayega). Ek temp array poore sort ke liye ek hi baar banao, har merge mein nahi.

```java run
import java.util.*;

public class Main {
    static void mergeSort(int[] arr) {
        if (arr.length < 2) return;
        sort(arr, new int[arr.length], 0, arr.length - 1);
    }

    static void sort(int[] arr, int[] tmp, int lo, int hi) {
        if (lo >= hi) return;               // 0 or 1 element
        int mid = lo + (hi - lo) / 2;
        sort(arr, tmp, lo, mid);
        sort(arr, tmp, mid + 1, hi);
        merge(arr, tmp, lo, mid, hi);
    }

    static void merge(int[] arr, int[] tmp, int lo, int mid, int hi) {
        int i = lo, j = mid + 1, k = lo;
        while (i <= mid && j <= hi) {
            tmp[k++] = (arr[i] <= arr[j]) ? arr[i++] : arr[j++]; // <= keeps it stable
        }
        while (i <= mid) tmp[k++] = arr[i++];
        while (j <= hi) tmp[k++] = arr[j++];
        for (k = lo; k <= hi; k++) arr[k] = tmp[k];
    }

    public static void main(String[] args) {
        int[][] tests = {{38, 27, 43, 3, 9, 82, 10}, {4, 4, 1}, {}};
        for (int[] t : tests) {
            mergeSort(t);
            System.out.println(Arrays.toString(t));
        }
    }
}
```

```output
[3, 9, 10, 27, 38, 43, 82]
[1, 4, 4]
[]
```

Time: O(n log n) har case mein: log n levels, har level pe O(n) merge. Space: O(n) temp array + O(log n) recursion.
:::

::: drill w-sort-quick
@problem
Quick sort khud likho, **Lomuto partition** ke saath (pivot = range ka last element). `quickSort(int[] arr)` array ko in place ascending sort kare.

| Input | Output |
|---|---|
| [10, 7, 8, 9, 1, 5] | [1, 5, 7, 8, 9, 10] |
| [3, 3, 1, 2] | [1, 2, 3, 3] |
| [] | [] |
@hint
Partition: pivot se chhote sab elements ko left side mein le aao (ek `i` pointer "chhote wale zone" ka end hai), phir pivot ko `i` pe rakh do. Ab pivot apni final jagah pe hai, dono taraf recursion karo.
@solution
Lomuto: `pivot = arr[hi]`, `i = lo`. `j` ko `lo` se `hi - 1` tak chalao: `arr[j] < pivot` ho toh `swap(i, j)` aur `i++`. End mein `swap(i, hi)`, ab pivot index `i` pe hai. Phir `sort(lo, i - 1)` aur `sort(i + 1, hi)`. Trap: recursion mein pivot ko dobara shaamil karna (`sort(lo, i)`). Equal elements pe ye infinite recursion bana sakta hai. Already sorted ya all-equal arrays pe Lomuto O(n²) ho jaata hai. Concept section mein random pivot, Hoare aur 3-way partition dekho.

```java run
import java.util.*;

public class Main {
    static void quickSort(int[] arr) {
        sort(arr, 0, arr.length - 1);
    }

    static void sort(int[] arr, int lo, int hi) {
        if (lo >= hi) return;
        int p = partition(arr, lo, hi);
        sort(arr, lo, p - 1);  // pivot at p is final, leave it out
        sort(arr, p + 1, hi);
    }

    // Lomuto: everything in [lo, i) is < pivot; returns the pivot's final index.
    static int partition(int[] arr, int lo, int hi) {
        int pivot = arr[hi];
        int i = lo;
        for (int j = lo; j < hi; j++) {
            if (arr[j] < pivot) {
                swap(arr, i, j);
                i++;
            }
        }
        swap(arr, i, hi);
        return i;
    }

    static void swap(int[] a, int i, int j) { int t = a[i]; a[i] = a[j]; a[j] = t; }

    public static void main(String[] args) {
        int[][] tests = {{10, 7, 8, 9, 1, 5}, {3, 3, 1, 2}, {}};
        for (int[] t : tests) {
            quickSort(t);
            System.out.println(Arrays.toString(t));
        }
    }
}
```

```output
[1, 5, 7, 8, 9, 10]
[1, 2, 3, 3]
[]
```

Time: average O(n log n), worst O(n²) (sorted input pe last-element pivot). Space: O(log n) average recursion, worst O(n). Stable nahi hai.
:::

::: drill w-sort-recursive-bubble
@problem
Bubble sort ko **recursion** se likho (loop sirf ek pass ke liye allowed hai, passes ka bahar wala loop nahi). Agar kisi pass mein ek bhi swap nahi hua toh turant ruk jao.

| Input | Output |
|---|---|
| [13, 46, 24, 52, 20, 9] | [9, 13, 20, 24, 46, 52] |
| [1, 2, 3] | [1, 2, 3] |
@hint
Ek pass ke baad sabse bada element last position pe pahunch jaata hai. Ab bachi hui problem size `n - 1` ki hai: `bubble(arr, n - 1)`.
@solution
`bubble(arr, n)`: agar `n <= 1` toh return. `j = 0..n-2` tak adjacent pairs compare karo aur ulte hon toh swap. Is pass mein koi swap nahi hua toh array sorted hai, return. Warna `bubble(arr, n - 1)`. Iterative wale ka bahar ka loop hi recursion ban gaya hai. Trap: base case `n == 0` rakhna aur `n = 1` pe bhi pass chalana. Galat nahi hai, par bekaar call hai. Inner loop `j < n - 1` tak hi jaana chahiye, warna `arr[j + 1]` bahar chala jaayega.

```java run
import java.util.*;

public class Main {
    static void bubble(int[] arr, int n) {
        if (n <= 1) return;
        boolean swapped = false;
        for (int j = 0; j < n - 1; j++) {
            if (arr[j] > arr[j + 1]) {
                int t = arr[j]; arr[j] = arr[j + 1]; arr[j + 1] = t;
                swapped = true;
            }
        }
        if (!swapped) return;   // already sorted, stop early
        bubble(arr, n - 1);     // largest of this range is now at n - 1
    }

    public static void main(String[] args) {
        int[] a = {13, 46, 24, 52, 20, 9};
        bubble(a, a.length);
        System.out.println(Arrays.toString(a));
        int[] b = {1, 2, 3};
        bubble(b, b.length);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
[9, 13, 20, 24, 46, 52]
[1, 2, 3]
```

Time: worst O(n²), already sorted pe O(n) (early exit). Space: O(n) recursion depth worst case.
:::

::: drill w-sort-recursive-insertion
@problem
Insertion sort ko recursion se likho: pehle `n - 1` elements ko recursion se sort karo, phir n-th element ko sorted hisse mein sahi jagah daalo.

| Input | Output |
|---|---|
| [13, 46, 24, 52, 20, 9] | [9, 13, 20, 24, 46, 52] |
| [5, 4, 3, 2, 1] | [1, 2, 3, 4, 5] |
@hint
`insertion(arr, n)`: base case `n <= 1`. Recursion ke baad `key = arr[n - 1]` ko left mein tab tak khiskao jab tak bada element mile.
@solution
Leap of faith: `insertion(arr, n - 1)` ke baad `arr[0..n-2]` sorted hai. Ab `key = arr[n - 1]`, `j = n - 2`. Jab tak `j >= 0 && arr[j] > key`, `arr[j + 1] = arr[j]` (shift right) aur `j--`. End mein `arr[j + 1] = key`. Trap: shift karne se pehle `key` ko save na karna. Pehla shift hi `arr[n - 1]` ko overwrite kar deta hai.

```java run
import java.util.*;

public class Main {
    static void insertion(int[] arr, int n) {
        if (n <= 1) return;
        insertion(arr, n - 1);        // first n-1 elements are now sorted
        int key = arr[n - 1];         // save before shifting overwrites it
        int j = n - 2;
        while (j >= 0 && arr[j] > key) {
            arr[j + 1] = arr[j];
            j--;
        }
        arr[j + 1] = key;
    }

    public static void main(String[] args) {
        int[] a = {13, 46, 24, 52, 20, 9};
        insertion(a, a.length);
        System.out.println(Arrays.toString(a));
        int[] b = {5, 4, 3, 2, 1};
        insertion(b, b.length);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
[9, 13, 20, 24, 46, 52]
[1, 2, 3, 4, 5]
```

Time: worst O(n²), nearly sorted pe O(n). Space: O(n) recursion depth.
:::

::: drill w-sort-counting
@problem
Array mein sirf chhote non-negative integers hain (0 se `k` tak, k chhota hai). Counting sort se array ko ascending sort karo, bina koi comparison kiye.

| Input | Output |
|---|---|
| [4, 2, 2, 8, 3, 3, 1] | [1, 2, 2, 3, 3, 4, 8] |
| [0, 5, 0, 3] | [0, 0, 3, 5] |
@hint
Size `max + 1` ka `count` array banao: `count[v]` = value v kitni baar aayi. Phir 0 se max tak chalo aur har value ko `count[v]` baar likho.
@solution
Pehle `max` nikaalo. `count[arr[i]]++` se frequency bharo. Phir `idx = 0` se `v = 0..max` chalo aur `count[v]` baar `arr[idx++] = v` likho. Trap: negative values. `count[-3]` exception dega. Negative ho toh sab mein `min` ghata ke offset karo. Doosri baat: jab values ke saath poore objects ho (stable sort chahiye, jaise radix sort ke andar), tab prefix sums wala version use karte hain jo output array mein right se left bharta hai.

```java run
import java.util.*;

public class Main {
    static void countingSort(int[] arr) {
        if (arr.length == 0) return;
        int max = arr[0];
        for (int v : arr) max = Math.max(max, v);
        int[] count = new int[max + 1];
        for (int v : arr) count[v]++;
        int idx = 0;
        for (int v = 0; v <= max; v++) {
            while (count[v]-- > 0) arr[idx++] = v; // write v as many times as it appeared
        }
    }

    public static void main(String[] args) {
        int[] a = {4, 2, 2, 8, 3, 3, 1};
        countingSort(a);
        System.out.println(Arrays.toString(a));
        int[] b = {0, 5, 0, 3};
        countingSort(b);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
[1, 2, 2, 3, 3, 4, 8]
[0, 0, 3, 5]
```

Time: O(n + k), jahan k = max value. Space: O(k). Jab k bahut bada ho (jaise values 10^9 tak) toh ye kaam ka nahi.
:::

::: tutorial c-count-inversions
#### Problem (apne words mein)
Ek array mein **inversion** woh pair `(i, j)` hai jahan `i < j` lekin `arr[i] > arr[j]`, yaani bada element chhote se pehle aa gaya. Kul inversions gino. Ye number batata hai ki array sorted hone se kitna "door" hai: sorted array mein 0, reverse-sorted mein `n(n-1)/2`.

Example: `[5, 3, 2, 4, 1]` → `8`. `[2, 4, 1, 3, 5]` → `3` (pairs (2,1), (4,1), (4,3)).

#### Brute force
Har pair `(i, j)` check karo: do nested loops, O(n²). n = 10^5 pe ~5·10^9 operations, time limit pakka exceed.

#### Optimal intuition
Pattern: **count during merge** (merge sort ka side effect). Merge sort array ko do halves mein todta hai. Inversions teen tarah ke hain: dono left half mein, dono right half mein, ya ek left mein aur ek right mein. Pehle do recursion gin lega. Teesra merge ke waqt gina jaata hai.

Merge ke waqt left `[i..mid]` aur right `[j..hi]` dono **sorted** hain. Jab `arr[j] < arr[i]` ho (right ka element chhota hai), toh left ka `arr[i]` bhi usse bada hai, aur left mein `arr[i]` ke baad wale sab bhi bade hain (sorted hai na). Toh ek hi baar mein `mid - i + 1` inversions jud jaate hain. Har pair alag-alag ginne ki zaroorat nahi.

Count ke liye `long` rakho: n = 10^5 pe inversions ~5·10^9 tak ja sakte hain, jo `int` mein fit nahi hote.

#### Dry run
`[5, 3, 2, 4, 1]` → split `[5, 3, 2]` | `[4, 1]`

| Merge | Kab count hua | Jude | Running total | Result |
|---|---|---|---|---|
| [5] + [3] | 3 < 5, left mein 1 bacha | 1 | 1 | [3, 5] |
| [3, 5] + [2] | 2 < 3, left mein 2 bache | 2 | 3 | [2, 3, 5] |
| [4] + [1] | 1 < 4, left mein 1 bacha | 1 | 4 | [1, 4] |
| [2, 3, 5] + [1, 4] | 1 < 2: left mein 3 bache | 3 | 7 | ... |
| | 2 aur 3 left se gaye (koi count nahi), phir 4 < 5: left mein 1 bacha | 1 | 8 | [1, 2, 3, 4, 5] |

Total = 8.

#### Java code
```java run
public class Main {
    static long countInversions(int[] arr) {
        int[] a = arr.clone(); // don't sort the caller's array
        return sortCount(a, new int[a.length], 0, a.length - 1);
    }

    static long sortCount(int[] a, int[] tmp, int lo, int hi) {
        if (lo >= hi) return 0;
        int mid = lo + (hi - lo) / 2;
        long count = sortCount(a, tmp, lo, mid) + sortCount(a, tmp, mid + 1, hi);
        int i = lo, j = mid + 1, k = lo;
        while (i <= mid && j <= hi) {
            if (a[i] <= a[j]) {
                tmp[k++] = a[i++];
            } else {
                count += mid - i + 1; // a[i..mid] are all greater than a[j]
                tmp[k++] = a[j++];
            }
        }
        while (i <= mid) tmp[k++] = a[i++];
        while (j <= hi) tmp[k++] = a[j++];
        for (k = lo; k <= hi; k++) a[k] = tmp[k];
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countInversions(new int[]{5, 3, 2, 4, 1}));
        System.out.println(countInversions(new int[]{2, 4, 1, 3, 5}));
        System.out.println(countInversions(new int[]{1, 2, 3}));
        System.out.println(countInversions(new int[]{3, 2, 1}));
    }
}
```

```output
8
3
0
3
```

#### Complexity
Time: O(n log n), normal merge sort, counting O(1) extra per step. Space: O(n) temp array + O(log n) recursion.

#### Common mistakes
- `count += 1` karna `count += mid - i + 1` ki jagah. Sirf ek pair ginega, baaki left ke bade elements chhoot jaayenge.
- Equal elements pe count karna (`a[i] >= a[j]` pe right se lena). Equal pair inversion nahi hai, isliye `<=` pe left se lo.
- `int` count. Bade n pe overflow, answer negative aa sakta hai.
- Original array ko sort kar dena jab caller ko woh wapas chahiye tha. `clone()` karke kaam karo, ya interviewer se pooch lo.
- Iske cousins: Reverse Pairs (`a[i] > 2·a[j]`) aur Count of Smaller Numbers After Self, dono isi trick pe chalte hain.
:::
