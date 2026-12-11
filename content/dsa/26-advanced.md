# Advanced: Segment Tree, Fenwick, KMP / Rabin-Karp

Ye topic baaki topics se alag hai: yahan naya "soch" wala pattern nahi, balki chaar **power tools** hain: Fenwick tree (BIT), segment tree, aur string matching ke do classic algorithms, KMP aur Rabin-Karp. Charon ek hi pareshani door karte hain: **same data pe bahut saari queries**. Range sum baar baar, jabki beech mein values badal rahi hain; ek pattern lambe text mein; bahut saare substrings ka aapas mein comparison. Brute force har query pe sab dobara padhta hai, ye tools pichhla kaam yaad rakhte hain.

Question padhte hi khud se poochho: **"Kya main ek hi cheez baar baar recompute kar raha hoon, aur kya beech mein data badal raha hai?"** Ranges + updates → BIT ya segment tree. Strings + repeated comparison → KMP ya rolling hash.

## Pehle sach: interview mein ye kitna aata hai?

Seedhi baat: SDE-2 ke zyaadatar 45-minute rounds mein in mein se kuch bhi **zaroori nahi** hota. Segment tree ka sawaal rare hai, aur KMP poora bina dekhe likhwaana bhi rare. Phir bhi ye teen jagah kaam aate hain: **Hard rounds aur online assessments** (jahan O(n log n) sirf BIT ya segment tree se aata hai), **follow-ups** ("strStr O(n·m) hai, better?" ya "array badalta rahe toh prefix sum ka kya?", jahan naam aur idea bolna kaafi hai), aur **rolling hash ka idea**, jo KMP se zyada jagah aata hai (duplicate substrings, Repeated DNA Sequences, system design mein dedup).

| Tool | SDE-2 interview frequency | Kitna aana chahiye |
|---|---|---|
| Fenwick tree (BIT) | Kam, Hard rounds aur OAs mein | ~15 lines bina dekhe likh sako |
| Segment tree (point update, range query) | Kam | Build / update / query likh sako, 4n samjha sako |
| Lazy propagation | Bahut kam | Idea samjha sako; code optional |
| KMP / LPS array | Kam se medium (string Hards) | LPS ka matlab aur banana pakka |
| Rabin-Karp / rolling hash | Medium | Rolling update + mod + verify, bina bug ke |
| Z-function | Bahut kam | Naam aur ek line ka idea |

::: tip
Time kam hai toh order ye rakho: BIT aur rolling hash pehle (chhote hain aur sabse zyada jagah kaam aate hain), phir LPS array, phir segment tree. Lazy propagation sabse aakhir mein, aur sirf concept level pe.
:::

## Prefix sum updates ke saath kyun toot jaata hai

[Prefix Sum](#/topic/dsa-03) mein seekha tha: `pre[i]` = pehle i elements ka sum, toh `sum(l..r) = pre[r + 1] - pre[l]`, O(1) mein. Ye tab tak badhiya hai jab tak array **fixed** hai. Ab maan lo `nums[3]` badal gaya. `pre[4]`, `pre[5]`, ... `pre[n]` sab galat ho gaye, kyunki sabke andar `nums[3]` juda hai. Ek update = O(n).

Ab sawaal mein 10^5 updates aur 10^5 queries mixed hain:

| Approach | Update | Range query | 10^5 + 10^5 ops |
|---|---|---|---|
| Plain array | O(1) | O(n) | ~10^10, TLE |
| Prefix sum array | O(n) | O(1) | ~10^10, TLE |
| Fenwick tree / segment tree | O(log n) | O(log n) | ~3.4 × 10^6, aaraam se |

Plain array mein har element sirf apne aap ko yaad rakhta hai (update sasta, query mehengi). Prefix array mein har entry poore prefix ko yaad rakhti hai (query sasti, update mehenga). Beech ka raasta: **kuch chuni hui ranges ke sums** yaad rakho, aise ki har index sirf log n ranges mein ho (update sasta) aur har prefix sirf log n ranges ka jod ho (query sasti). BIT aur segment tree dono yahi karte hain, bas ranges alag tareeke se chunte hain.

## Fenwick tree (Binary Indexed Tree)

### `i & -i`: sabse neeche wala set bit

[Bit Manipulation](#/topic/dsa-24) se yaad karo: two's complement mein `-i = ~i + 1`, toh `i & -i` sirf **lowest set bit** bachata hai. `12 = 1100₂`, `12 & -12 = 0100₂ = 4`. Isse `lowbit(i)` bolte hain.

BIT ka poora idea ek line mein: **`tree[i]` un `lowbit(i)` elements ka sum hai jo index i pe khatam hote hain**, yaani range `(i - lowbit(i), i]`. Array 1-indexed hai.

| i | binary | lowbit(i) | tree[i] covers |
|---|---|---|---|
| 1 | 0001 | 1 | [1, 1] |
| 2 | 0010 | 2 | [1, 2] |
| 3 | 0011 | 1 | [3, 3] |
| 4 | 0100 | 4 | [1, 4] |
| 5 | 0101 | 1 | [5, 5] |
| 6 | 0110 | 2 | [5, 6] |
| 7 | 0111 | 1 | [7, 7] |
| 8 | 1000 | 8 | [1, 8] |

**Prefix query (neeche ki taraf)**: `sum(1..i)` ke liye `tree[i]` lo, phir `i -= lowbit(i)`, jab tak `i > 0`. Example `sum(1..7)` = `tree[7]` ([7,7]) + `tree[6]` ([5,6]) + `tree[4]` ([1,4]). Binary mein `111 → 110 → 100 → 0`: har step ek set bit hatata hai, toh zyada se zyada log n steps. Ranges aapas mein chipak ke poora [1, 7] bana dete hain, koi overlap nahi.

**Update (upar ki taraf)**: `nums[i] += delta` pe woh saare `tree[j]` badlo jinki range mein i aata hai. Woh hain i, phir `i += lowbit(i)`, aur aise hi aage. Example i = 3: `tree[3]` ([3,3]), `tree[4]` ([1,4]), `tree[8]` ([1,8]). Binary mein `0011 → 0100 → 1000`: har step lowest bit ko aage carry karta hai, toh yahan bhi log n steps. Proof ratne ki zaroorat nahi; upar wali table pe ek baar check kar lo ki 3 sach mein sirf [3,3], [1,4] aur [1,8] mein hai.

::: warn
**BIT 1-indexed hi kyun?** `0 & -0 = 0`. Index 0 pe lowbit 0 hai, toh `i += i & -i` kabhi aage nahi badhega: infinite loop (aur TLE, error nahi). Isliye BIT ka array size `n + 1` hota hai, aur 0-based input index `i` BIT mein `i + 1` pe jaata hai.
:::

```java
class Fenwick {
    private final long[] tree;   // 1-indexed: tree[i] = sum of (i - lowbit(i), i]

    Fenwick(int n) {
        tree = new long[n + 1];
    }

    // Add delta at position i (1-based). Walks up to every node whose range contains i.
    void update(int i, long delta) {
        for (; i < tree.length; i += i & -i) tree[i] += delta;
    }

    // Sum of positions 1..i. Walks down, one set bit at a time.
    long query(int i) {
        long sum = 0;
        for (; i > 0; i -= i & -i) sum += tree[i];
        return sum;
    }

    // Sum of positions l..r (1-based, inclusive).
    long rangeSum(int l, int r) {
        return query(r) - query(l - 1);
    }
}
```

Do baatein dhyaan rakho:

- BIT sirf **add** jaanta hai. "`nums[i]` ko val **set** karo" chahiye toh `delta = val - old` add karo, aur purani values ek alag array mein rakho.
- Range query ke liye **subtract** chahiye (`query(r) - query(l - 1)`). Sum, count, XOR mein chalta hai. Min / max mein nahi: prefix min se range min nahi nikalta. Wahan segment tree lagta hai.

### Counting: inversions aur "smaller after self"

Interview mein BIT ka sabse common use sum nahi, **counting** hai. BIT ko **values** pe banao: `bit[v]` = value v ab tak kitni baar aayi. Ab `query(v)` = ab tak kitne elements `≤ v` aaye. Left se right chalo: `a[j]` se pehle `j` elements aaye, unmein se `query(a[j])` chhote ya barabar the, toh `j - query(a[j])` bade the. Sabka jod = **inversions** (pairs `i < j` with `a[i] > a[j]`). Right se left chalo toh "har element ke baad kitne chhote" nikal aata hai.

Values 10^9 tak ya negative hon toh BIT values pe nahi ban sakta. **Coordinate compression**: values sort karo, duplicates hatao, aur har value ko uska rank (1..m) do. Order wahi rehta hai, aur BIT ka size m ≤ n.

```java
class Inversions {
    // Number of pairs i < j with a[i] > a[j], using a BIT over compressed values.
    static long countInversions(int[] a) {
        int[] vals = a.clone();
        Arrays.sort(vals);
        int m = 0;                                        // dedupe in place: vals[0..m-1] are unique
        for (int x : vals) if (m == 0 || vals[m - 1] != x) vals[m++] = x;
        long[] bit = new long[m + 1];
        long inversions = 0;
        for (int j = 0; j < a.length; j++) {
            int rank = Arrays.binarySearch(vals, 0, m, a[j]) + 1;   // 1-based rank of a[j]
            long notGreater = 0;                          // earlier elements <= a[j]
            for (int i = rank; i > 0; i -= i & -i) notGreater += bit[i];
            inversions += j - notGreater;                 // earlier elements > a[j]
            for (int i = rank; i <= m; i += i & -i) bit[i]++;
        }
        return inversions;
    }
}
```

[Sorting](#/topic/dsa-11) mein yahi ginti merge sort se ki thi, wahi O(n log n). Farak: merge sort ko poora array pehle chahiye, BIT elements ek ek karke aayein tab bhi chalta hai, aur code chhota hai.

## Segment tree

BIT sum aur count ke liye perfect hai. Lekin range **min / max**, range pe **update** ("index 2 se 9 tak sab mein +5"), ya koi custom merge (range ka gcd, range ka max subarray sum) chahiye toh segment tree.

### Structure: har node ek range

Har node ek range `[l, r]` ko represent karta hai aur us range ka answer (sum / min / max) store karta hai. Root poora array `[0, n - 1]` hai. Har node ke do bachche: `[l, mid]` aur `[mid + 1, r]`. Leaves single elements hain. Array `[1, 2, 3, 4, 5, 6]` ka sum tree:

```text
                      [0,5]=21
                 /               \
          [0,2]=6                 [3,5]=15
          /     \                 /      \
     [0,1]=3   [2,2]=3       [3,4]=9    [5,5]=6
      /    \                  /    \
 [0,0]=1  [1,1]=2        [3,3]=4  [4,4]=5
```

Tree ko pointers ke bina ek array mein rakhte hain, [Heap](#/topic/dsa-14) jaisa, bas 1-based: root index 1, node `i` ke bachche `2i` aur `2i + 1`.

### Size 4n kyun

Tree ki height `⌈log₂ n⌉` hai, toh node indices `2^(h+1)` tak ja sakte hain, aur ye hamesha `4n` se kam hai. "2n nodes hi toh hain, 2n kaafi hoga" wali galti mat karna: nodes 2n − 1 hi hain, lekin indices mein gaps hote hain. Upar wale n = 6 ke tree mein `[4,4]` ka index dekho: root 1 → `[3,5]` = 3 → `[3,4]` = 6 → `[4,4]` = 13. Aur 2n = 12. `4n` hamesha safe hai.

### Build, update, query

```java
class SegmentTree {
    private final int n;
    private final long[] tree;            // tree[node] = sum of its segment; root is node 1

    SegmentTree(int[] nums) {
        n = nums.length;
        tree = new long[4 * n];
        if (n > 0) build(nums, 1, 0, n - 1);
    }

    private void build(int[] nums, int node, int l, int r) {
        if (l == r) {
            tree[node] = nums[l];
            return;
        }
        int mid = (l + r) / 2;
        build(nums, 2 * node, l, mid);
        build(nums, 2 * node + 1, mid + 1, r);
        tree[node] = tree[2 * node] + tree[2 * node + 1];   // combine the children
    }

    void update(int idx, int val) {
        update(1, 0, n - 1, idx, val);
    }

    private void update(int node, int l, int r, int idx, int val) {
        if (l == r) {
            tree[node] = val;
            return;
        }
        int mid = (l + r) / 2;
        if (idx <= mid) update(2 * node, l, mid, idx, val);
        else update(2 * node + 1, mid + 1, r, idx, val);
        tree[node] = tree[2 * node] + tree[2 * node + 1];   // fix the path on the way back up
    }

    long query(int ql, int qr) {
        return query(1, 0, n - 1, ql, qr);
    }

    private long query(int node, int l, int r, int ql, int qr) {
        if (qr < l || r < ql) return 0;                     // no overlap: identity for sum
        if (ql <= l && r <= qr) return tree[node];          // fully inside: stored answer, stop here
        int mid = (l + r) / 2;                              // partial: ask both children
        return query(2 * node, l, mid, ql, qr) + query(2 * node + 1, mid + 1, r, ql, qr);
    }
}
```

Query ke teen case yaad rakho: **no overlap** → identity (sum ke liye 0), **poora andar** → stored value, wahin ruko, **partial** → dono bachchon se poochho aur combine karo.

O(log n) kyun? Query range ke sirf do kinaare hain. Har level pe zyada se zyada do nodes "partial" hote hain (jinke beech se koi kinaara guzarta hai); baaki ya poore andar hain ya poore bahar, aur wahin ruk jaate hain. Toh har level pe ≤ 4 nodes, height log n. Update ek root-to-leaf path hai: O(log n). Build har node ek baar: O(n).

Min ya max tree chahiye toh sirf do cheezein badlo: combine (`+` → `Math.min`) aur identity (`0` → `Integer.MAX_VALUE`). Min tree mein no-overlap pe 0 return kiya toh positive values wale array pe lagbhag har query ka answer 0 aayega.

### Lazy propagation: range update (concept)

Ab update ek index pe nahi, poori range pe hai: "index 0 se 5 tak sab mein +5". Har leaf alag se update karo toh O(n) per update, aur fayda khatam.

Lazy ka idea: query ki tarah update bhi range ko O(log n) **poore covered** nodes mein todta hai. Un nodes pe **ruk jao**. Unka sum `+= 5 × (range length)` kar do, aur ek note chhod do: `lazy[node] += 5`, matlab "mere bachchon ko abhi +5 dena baaki hai". Neeche tab hi jao jab koi aage ka update ya query is node ke **andar** jaana chahe, aur jaate waqt pehle ye note bachchon ko de do (**push down**). Lautte waqt parent ko bachchon se recompute karo (**pull up**).

Chhota example: 8 zeros ka array, `add(0, 5, +5)`.

1. Range [0, 5] do covered nodes mein bant jaati hai: `[0,3]` (sum = 4 × 5 = 20, lazy 5) aur `[4,5]` (sum = 10, lazy 5). Ancestors recompute: `[4,7]` = 10, root `[0,7]` = 30. `[0,3]` ke andar ka koi node chhua hi nahi.
2. Ab `query(2, 2)`: root se `[0,3]` mein jaana hai, aur woh partial hai, toh push: `[0,1]` aur `[2,3]` dono ko sum 10, lazy 5; `[0,3]` ka lazy 0. Phir `[2,3]` partial, push: `[2,2]` = 5, `[3,3]` = 5. Answer 5.

Kaam utna hi hua jitna query ko chahiye tha. Range add aur range sum dono O(log n). Code chhota sa hai (optional):

```java
class LazySegTree {
    private final int n;
    private final long[] sum, lazy;     // lazy[node]: "+v to every element" not yet given to the children

    LazySegTree(int n) {
        this.n = n;
        sum = new long[4 * n];
        lazy = new long[4 * n];
    }

    void rangeAdd(int ql, int qr, long v) { rangeAdd(1, 0, n - 1, ql, qr, v); }

    long rangeSum(int ql, int qr) { return rangeSum(1, 0, n - 1, ql, qr); }

    private void apply(int node, int l, int r, long v) {
        sum[node] += v * (r - l + 1);
        lazy[node] += v;
    }

    private void push(int node, int l, int r) {         // pay the pending debt to both children
        if (lazy[node] == 0) return;
        int mid = (l + r) / 2;
        apply(2 * node, l, mid, lazy[node]);
        apply(2 * node + 1, mid + 1, r, lazy[node]);
        lazy[node] = 0;
    }

    private void rangeAdd(int node, int l, int r, int ql, int qr, long v) {
        if (qr < l || r < ql) return;
        if (ql <= l && r <= qr) {                        // fully covered: stop and remember
            apply(node, l, r, v);
            return;
        }
        push(node, l, r);
        int mid = (l + r) / 2;
        rangeAdd(2 * node, l, mid, ql, qr, v);
        rangeAdd(2 * node + 1, mid + 1, r, ql, qr, v);
        sum[node] = sum[2 * node] + sum[2 * node + 1];   // pull up
    }

    private long rangeSum(int node, int l, int r, int ql, int qr) {
        if (qr < l || r < ql) return 0;
        if (ql <= l && r <= qr) return sum[node];
        push(node, l, r);
        int mid = (l + r) / 2;
        return rangeSum(2 * node, l, mid, ql, qr) + rangeSum(2 * node + 1, mid + 1, r, ql, qr);
    }
}
```

::: note
Interview mein lazy propagation code karne ko bahut kam bolte hain. "Covered node pe ruk ke debt note karo, andar jaate waqt chuka do" itna samjha diya, toh kaafi hai.
:::

### Bade coordinates: compression ya dynamic tree

Coordinates 10^9 tak hon (booking times, positions) toh `4 × 10^9` ka array nahi ban sakta. Do raaste:

- **Coordinate compression (offline)**: saare coordinates pehle se pata hain toh sort + unique karke rank do. Tree ka size = distinct coordinates. Intervals compress karte waqt dono endpoints daalna mat bhoolo.
- **Dynamic segment tree (online)**: array ki jagah `Node { left, right }` objects, aur child tabhi banao jab uske andar jaana pade. Har operation O(log C) naye nodes banata hai (C = coordinate range), toh q operations pe memory O(q log C). `[0, 10^9]` pe log C ≈ 30.

## BIT vs segment tree

| | Fenwick (BIT) | Segment tree |
|---|---|---|
| Code size | ~15 lines | ~40 lines (lazy ke saath ~60) |
| Memory | n + 1 | 4n |
| Point update + range sum | ✓ | ✓ |
| Range min / max query | ✗ (subtract nahi hota) | ✓ |
| Range update | Sirf add, do BITs wali trick se | ✓ lazy ke saath (add, assign, ...) |
| Custom merge (gcd, max subarray) | ✗ | ✓ |
| Counting (inversions, rank) | ✓ best choice | ✓ |
| Constant factor | Bahut chhota (simple loops) | Zyada (recursion) |

Rule of thumb: **sum ya count + point update → BIT. Baaki sab kuch → segment tree.**

## String matching: naive se KMP tak

Text `t` (length n) mein pattern `p` (length m) dhoondhna hai. Naive: har start i pe char by char compare, O(n·m) worst case. Worst case kab? `t = "aaaa...a"`, `p = "aaa...ab"`: har start pe m − 1 chars match hote hain, phir aakhri pe fail. Aur yaad rakho, Java ka `String.indexOf` / `contains` bhi andar se naive hai, toh interview mein `indexOf` ko O(n) mat bolna.

Naive ka asli waste: start i pe 6 chars match hue, 7th pe fail. Ab start i + 1 se sab dobara, jabki un 6 chars ke baare mein humein sab pata hai. KMP isi information ko use karta hai, aur text pointer ko kabhi peeche nahi le jaata.

### LPS array (prefix function)

`lps[i]` = `p[0..i]` ka **sabse lamba proper prefix jo suffix bhi hai**, uski length. Proper matlab poori string nahi (warna har string khud apna prefix aur suffix hai). Pattern `"ababaca"`:

| i | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| p[i] | a | b | a | b | a | c | a |
| lps[i] | 0 | 0 | 1 | 2 | 3 | 0 | 1 |

`lps[4] = 3`: `"ababa"` ka prefix `"aba"` aur suffix `"aba"` same hain. `lps[5] = 0`: `"ababac"` ka har suffix 'c' pe khatam hota hai, aur koi prefix 'c' pe khatam nahi hota (jab tak poori string na lo).

Matching mein iska matlab: j chars match ho chuke the aur agla char fail hua. Text ke pichhle j chars = `p[0..j-1]`. Pattern ko itna khiskao ki `p` ka prefix un chars ke suffix pe baith jaaye. Sabse kam khiskana = sabse lamba border = `lps[j - 1]`. Toh `j = lps[j - 1]`, aur text pointer wahin rehta hai.

### LPS kaise banate hain

`len` = abhi tak ka border length. i = 1 se m − 1 tak:

- `p[i] == p[len]` → border ek char badha: `len++`, `lps[i] = len`.
- Mismatch aur `len > 0` → agla chhota border try karo: `len = lps[len - 1]`, aur dobara compare (ye `while` hai, `if` nahi).
- Mismatch aur `len == 0` → `lps[i] = 0`.

Fallback `lps[len - 1]` hi kyun? `p[0..len-1]` abhi `p[0..i-1]` ka suffix hai. Jo bhi chhota border hoga, woh `p[0..len-1]` ka bhi suffix aur prefix hai, yaani uska border. Aur `p[0..len-1]` ka sabse lamba border `lps[len - 1]` pehle se table mein hai. "ababaca" pe i = 5 ('c'): len = 3, `p[3] = 'b' ≠ 'c'` → len = lps[2] = 1; `p[1] = 'b' ≠ 'c'` → len = lps[0] = 0; `p[0] = 'a' ≠ 'c'` → lps[5] = 0.

O(m) kyun, jabki andar `while` hai? `len` har i pe zyada se zyada 1 badhta hai, aur har fallback usse kam se kam 1 ghatata hai. Kul ghatna kul badhne se zyada nahi ho sakta, toh poore loop mein fallbacks ≤ m. Amortized O(m), matching bhi isi wajah se O(n).

```java
class KMP {
    // lps[i] = length of the longest proper prefix of p[0..i] that is also a suffix of p[0..i].
    static int[] buildLps(String p) {
        int[] lps = new int[p.length()];
        int len = 0;                                     // current border length
        for (int i = 1; i < p.length(); i++) {
            while (len > 0 && p.charAt(i) != p.charAt(len)) len = lps[len - 1];   // next shorter border
            if (p.charAt(i) == p.charAt(len)) len++;
            lps[i] = len;
        }
        return lps;
    }

    // Start index of every occurrence of a non-empty p in t, overlapping ones included.
    static List<Integer> findAll(String t, String p) {
        int[] lps = buildLps(p);
        List<Integer> res = new ArrayList<>();
        int j = 0;                                       // chars of p matched so far
        for (int i = 0; i < t.length(); i++) {           // i never moves back
            while (j > 0 && t.charAt(i) != p.charAt(j)) j = lps[j - 1];
            if (t.charAt(i) == p.charAt(j)) j++;
            if (j == p.length()) {                       // full match ending at i
                res.add(i - j + 1);
                j = lps[j - 1];                          // keep the border: overlapping matches
            }
        }
        return res;
    }
}
```

Full match ke baad `j = 0` mat karna, `j = lps[j - 1]` karo: `"aaaa"` mein `"aa"` ke matches 0, 1, 2 hain, aur `j = 0` sirf 0 aur 2 dega. Total time O(n + m).

Shortcut: `p + "#" + t` ka lps banao; jahan `lps == m`, wahan match khatam hua. `'#'` dono strings mein nahi hai, toh border kabhi m se lamba nahi hota.

**LPS ke applications**:

- **Longest happy prefix**: s ka sabse lamba proper prefix jo suffix bhi hai = `lps[n - 1]`. (Tutorial.)
- **Shortest palindrome**: s ka sabse lamba palindromic prefix chahiye, aur ye bhi ek lps se nikalta hai (practice set mein).
- **All occurrences / count**: upar wala `findAll`.
- **Period**: `period = n - lps[n - 1]`. Agar `n % period == 0`, toh string ek block ki repetition hai: `"abcabcabc"` ka lps[8] = 6, period 3.

### Z-function, ek paragraph mein

`z[i]` = s aur `s[i..]` ka longest common prefix. Ise bhi O(n) mein banate hain: ek window `[l, r)` yaad rakho jo ab tak ka sabse right tak pahuncha match hai, aur uske andar ke positions ke liye pichhli values reuse karo. Matching ke liye `p + "#" + t` ka z banao; jahan `z[i] == m`, wahan match shuru hota hai. KMP aur Z lagbhag same problems solve karte hain. Ek achhe se seekh lo (KMP), doosre ka naam aur idea pata ho.

## Rabin-Karp: rolling hash

KMP chars compare karta hai. Rabin-Karp ki soch alag hai: har window ko ek **number (hash)** mein badlo aur numbers compare karo. Do numbers compare karna O(1) hai. Bas ek shart: agli window ka hash pichhli window se O(1) mein nikalna chahiye. Tab saari windows ke hashes O(n) mein.

### Polynomial hash aur rolling update

String ko base-B ka number maan lo, jaise `"123" = 1·100 + 2·10 + 3`:

```text
hash(s[0..m-1]) = s[0]·B^(m-1) + s[1]·B^(m-2) + ... + s[m-1]·B^0   (mod M)
```

Window `t[i..i+m-1]` se `t[i+1..i+m]` pe jaane ke teen kadam:

1. Left char hatao: `h = h - t[i]·B^(m-1)`.
2. Shift: `h = h·B`.
3. Naya right char jodo: `h = h + t[i+m]`.

Decimal mein `"1234"` pe window `"123"` → `"234"`: 123 − 1·100 = 23, × 10 = 230, + 4 = 234.

### Mod, overflow aur negative numbers

- **M**: bada prime, jaise `1_000_000_007`. Hash hamesha `< M < 2^30` rahega, toh `h·B` long mein aaraam se aata hai. Do hashes ka product (`~10^18`) bhi long mein fit hai (`< 9.2 × 10^18`), lekin teen values ka product nahi: har multiply ke baad `% M` karo.
- **B**: alphabet size se bada (chars seedhe use kar rahe ho toh 131 ya 256 jaisa), aur ho sake toh random, taaki koi crafted test tumhare fixed hash ko tod na sake.
- **Negative mod**: Java mein `%` ka result negative ho sakta hai: `(-7) % 5 == -2`. Subtract ke baad hamesha `(h - x + M) % M`, jahan `x` pehle se `[0, M)` mein ho.
- Lowercase letters ko `c - 'a'` ki jagah `c - 'a' + 1` (1 se 26) do. 'a' = 0 hua toh `"a"`, `"aa"`, `"aaa"` sabka hash 0 aayega, aur alag lengths compare karte hi gadbad.

### Collisions: same hash, alag string

Hash ki values sirf M hain aur strings anant, toh do alag strings ka hash same ho sakta hai. Birthday paradox ke hisaab se `√M ≈ 3 × 10^4` alag strings mein hi kisi do ka hash takraane ka chance kaafi bada ho jaata hai, aur 10^5 windows toh aam baat hai. Do fixes:

1. **Verify**: hash match ho toh asli chars bhi compare karo (`regionMatches`). Answer hamesha sahi; collision sirf thoda time khaata hai.
2. **Double hashing**: do alag `(M, B)` pairs, dono hashes match hon tabhi equal maano. Galti ka chance ~`1 / (M1·M2) ≈ 10^-18`. Pair ko ek long mein pack kar lo: `h1 * M2 + h2`.

```java
class RabinKarp {
    static final long MOD = 1_000_000_007L, BASE = 131;

    // Start index of every occurrence of p in t.
    static List<Integer> findAll(String t, String p) {
        int n = t.length(), m = p.length();
        List<Integer> res = new ArrayList<>();
        if (m == 0 || m > n) return res;
        long pw = 1;                                     // BASE^(m-1): weight of the char that leaves
        for (int i = 1; i < m; i++) pw = pw * BASE % MOD;
        long hp = 0, ht = 0;
        for (int i = 0; i < m; i++) {
            hp = (hp * BASE + p.charAt(i)) % MOD;
            ht = (ht * BASE + t.charAt(i)) % MOD;
        }
        for (int i = 0; ; i++) {                         // window t[i .. i+m-1]
            if (ht == hp && t.regionMatches(i, p, 0, m)) res.add(i);   // equal hash is not proof: verify
            if (i + m == n) break;
            ht = (ht - t.charAt(i) * pw % MOD + MOD) % MOD;            // drop the left char, stay non-negative
            ht = (ht * BASE + t.charAt(i + m)) % MOD;                  // shift and add the right char
        }
        return res;
    }
}
```

Expected O(n + m). Worst case (bahut saare collisions, har ek pe verify) O(n·m), lekin achhe M aur B ke saath practically nahi hota.

### Prefix hash: kisi bhi substring ka hash O(1) mein

Kabhi ek fixed window nahi, balki alag alag lengths ke bahut saare substrings compare karne hote hain. Tab [prefix sum](#/topic/dsa-03) wala idea hash pe lagao: `h[i]` = `s[0..i-1]` ka hash, `pw[i] = B^i`. Phir:

```text
hash(s[l..r-1]) = h[r] - h[l]·B^(r-l)    (mod M)
```

Prefix sum jaisa hi hai, bas ghatane se pehle `h[l]` ko `r - l` positions left shift karna padta hai.

```java
class PrefixHash {
    static final long MOD = 1_000_000_007L, BASE = 131;
    final long[] h, pw;                  // h[i] = hash of s[0..i-1], pw[i] = BASE^i

    PrefixHash(String s) {
        int n = s.length();
        h = new long[n + 1];
        pw = new long[n + 1];
        pw[0] = 1;
        for (int i = 0; i < n; i++) {
            h[i + 1] = (h[i] * BASE + s.charAt(i)) % MOD;
            pw[i + 1] = pw[i] * BASE % MOD;
        }
    }

    // Hash of s[l..r-1] in O(1).
    long get(int l, int r) {
        return ((h[r] - h[l] * pw[r - l]) % MOD + MOD) % MOD;
    }
}
```

### Binary search on answer + rolling hash

"Sabse lamba substring jo do baar aata hai" jaise sawaalon mein ek monotonic property chhupi hai: length L ka duplicate hai toh L − 1 ka bhi hai (dono occurrences ka aakhri char hata do). Matlab answer lengths `true, true, ..., true, false, false`: [Binary Search](#/topic/dsa-07) on answer. Har L ke liye check rolling hash se O(n): saari windows ke hashes ek HashMap mein, koi repeat hua (aur verify bhi hua) toh true. Total O(n log n). Poora walkthrough Longest Duplicate Substring tutorial mein hai.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Range sum + point updates, mixed | BIT (ya segment tree) |
| Range min / max + updates | Segment tree |
| Range pe add / assign + range query | Segment tree + lazy propagation |
| "Kitne chhote / bade pehle ya baad mein", inversions, rank | BIT on values + coordinate compression |
| Values ya coordinates 10^9 tak | Compression (offline) ya dynamic segment tree (online) |
| DP jismein har step pe "values `[x − k, x − 1]` ka best" | Segment tree on values (range max) |
| Pattern ke saare occurrences, O(n + m) chahiye | KMP (ya Z-function) |
| Prefix jo suffix bhi ho, string ka period, repetition | LPS array |
| Palindromic prefix, "aage chars jodo" | `s + "#" + reverse(s)` ka LPS |
| Bahut saare substrings compare, duplicates, distinct count | Rolling / prefix hash + verify ya double hash |
| Longest substring with a property jo length mein monotonic ho | Binary search on length + rolling hash |
| String ko repeat karke pattern dhoondhna | Copies ka bound (`⌈m/n⌉ + 1`) + KMP / Rabin-Karp |

## Pitfalls

1. **BIT mein index 0.** `0 & -0 = 0`, toh update loop kabhi khatam nahi hota. 0-based index ko `+1` karke daalo, array size `n + 1`.
2. **BIT mein set ko add samajhna.** `update(i, val)` seedha add kiya jabki val set karni thi. `delta = val - old` add karo aur `old` array bhi update karo.
3. **Range query ka off-by-one.** 1-based mein `query(r) - query(l - 1)`; 0-based input pe `prefix(r + 1) - prefix(l)`.
4. **Segment tree size 2n.** Kuch n pe (jaise 6) index 2n se aage jaata hai: `ArrayIndexOutOfBoundsException`. `4n` lo.
5. **Galat identity.** Min tree mein no-overlap pe 0, ya max tree mein 0 jab values negative ho sakti hain. Identity woh value hai jo combine mein kuch na badle.
6. **Lazy mein push / pull bhoolna.** Partial node ke andar jaane se pehle push, lautte waqt bachchon se recompute.
7. **Hash overflow.** Teen badi values ka product long se bahar. Har multiply ke baad `% M`.
8. **Negative mod.** Java mein `(h - x) % M` negative ho sakta hai. `+ M` karke phir `% M`.
9. **Hash compare bina verify.** Equal hash ≠ equal string. Verify karo ya double hash lo.
10. **KMP fallback mein `while` ki jagah `if`, ya full match ke baad `j = 0`.** Pehla galat lps deta hai, doosra overlapping matches chhod deta hai.

::: interview
Range query sawaal pe aise kholo: "Updates hain? Kitne queries? Query sum hai ya min / max?" Static data → prefix sum. Sum + point updates → "BIT laga deta hoon, O(log n) dono." Min / max ya range update → segment tree. String matching pe: "Naive O(n·m) hai. O(n + m) ke liye KMP ka LPS array use karunga, ya Rabin-Karp rolling hash, lekin hash match pe verify karunga taaki collision se galat answer na aaye." Ye ek line interviewer ko bata deti hai ki tum trade-offs jaante ho.
:::

::: tutorial range-sum-query-mutable
#### Problem (apne words mein)
Ek integer array diya hai. Uspe do operations baar baar aayenge, kisi bhi order mein: `update(index, val)` jo us index ki value val **set** kar de, aur `sumRange(left, right)` jo left se right tak (dono inclusive) ka sum de. Dono milake 3 × 10^4 tak calls ho sakti hain.

Example: `nums = [1, 3, 5]`. `sumRange(0, 2)` → 9. `update(1, 2)` → array `[1, 2, 5]`. `sumRange(0, 2)` → 8.

#### Brute force
Do seedhe tareeke, dono ek taraf se dheeme:

- **Plain array**: update O(1), lekin har `sumRange` pe loop: O(n).
- **Prefix sum array**: `sumRange` O(1), lekin har update ke baad us index ke aage ka poora prefix dobara: O(n).

Calls mixed hain, toh dono O(n · q) mein jaate hain. Interviewer yahin poochta hai: "dono operations log n mein kar sakte ho?"

#### Optimal intuition
Pattern: **point update + range sum → Fenwick tree (BIT)**. Concept section wala BIT seedha lagta hai, bas teen chhoti baatein:

1. **1-indexing**: input index `i` BIT mein `i + 1` pe jaata hai.
2. **Set vs add**: BIT sirf add jaanta hai. `update(index, val)` pe `delta = val - nums[index]` add karo aur `nums[index] = val` yaad rakho. Isliye class mein values ki ek copy rakhni padti hai.
3. **Range**: `sumRange(l, r) = prefix(r + 1) - prefix(l)`, jahan `prefix(k)` = pehle k elements ka sum.

Constructor mein n baar `add` bhi chalta hai (O(n log n)), lekin O(n) build ka ek pyaara trick hai: pehle `tree[i] = nums[i-1]` socho, phir i = 1 se n tak har node apna poora sum agle covering node `i + lowbit(i)` ko de deta hai. Kyunki i badhte order mein chal rahe hain, kisi node ki baari aane tak uske saare chhote "bachche" apna hissa de chuke hote hain.

Segment tree bhi bilkul chalega: concept section ka `SegmentTree` class as-is wrap kar do (`update` → `update`, `sumRange` → `query`). BIT chhota aur tez hai, isliye pehli choice.

#### Dry run
`nums = [2, 1, 5, 3, 4]` (BIT positions 1 se 5). O(n) build:

| i | lowbit | Apna element | tree[i] (ranges jode) | Parent `i + lowbit` |
|---|---|---|---|---|
| 1 | 1 | 2 | 2 ([1,1]) | 2 |
| 2 | 2 | 1 | 1 + 2 = 3 ([1,2]) | 4 |
| 3 | 1 | 5 | 5 ([3,3]) | 4 |
| 4 | 4 | 3 | 3 + 3 + 5 = 11 ([1,4]) | 8 > 5, ruk |
| 5 | 1 | 4 | 4 ([5,5]) | 6 > 5, ruk |

`sumRange(1, 3)` → `prefix(4) - prefix(1)` = `tree[4]` − `tree[1]` = 11 − 2 = **9**. Check: 1 + 5 + 3 = 9.

`update(2, 1)`: purani value 5, delta = −4, BIT position 3:

| i | tree[i] pehle | tree[i] baad | next `i + lowbit` |
|---|---|---|---|
| 3 | 5 | 1 | 4 |
| 4 | 11 | 7 | 8 > 5, ruk |

`sumRange(0, 4)` → `prefix(5)` = `tree[5]` + `tree[4]` (5 = 101₂ → 100₂ → 0) = 4 + 7 = **11**. Check: 2 + 1 + 1 + 3 + 4 = 11.

#### Java code
```java
class NumArray {
    private final int[] nums;      // current values: needed to turn "set" into "add delta"
    private final int[] tree;      // Fenwick tree, 1-indexed

    public NumArray(int[] nums) {
        int n = nums.length;
        this.nums = nums.clone();
        tree = new int[n + 1];
        for (int i = 1; i <= n; i++) {                 // O(n) build
            tree[i] += nums[i - 1];
            int parent = i + (i & -i);
            if (parent <= n) tree[parent] += tree[i];  // hand the full range sum to the next covering node
        }
    }

    public void update(int index, int val) {
        add(index + 1, val - nums[index]);             // BIT only knows "add": pass the difference
        nums[index] = val;
    }

    public int sumRange(int left, int right) {
        return prefix(right + 1) - prefix(left);       // first right+1 elements minus first left elements
    }

    private void add(int i, int delta) {
        for (; i < tree.length; i += i & -i) tree[i] += delta;
    }

    private int prefix(int i) {                        // sum of the first i elements
        int sum = 0;
        for (; i > 0; i -= i & -i) sum += tree[i];
        return sum;
    }
}
```

#### Complexity
Time: constructor O(n); `update` aur `sumRange` O(log n), kyunki har loop har step pe ek bit hatata ya aage carry karta hai. Space: O(n) — tree aur values ki copy.

#### Common mistakes
- `update` mein `val` seedha add kar dena, delta ki jagah: value set hone ki bajaye badh jaati hai.
- `nums[index] = val` bhool jaana: agla update isi index pe galat delta nikaalega.
- 0-based index seedha BIT mein daalna: index 0 pe `i += i & -i` kabhi aage nahi badhta, infinite loop.
- `prefix(right) - prefix(left - 1)` likhna, jo 1-based formula hai: 0-based input pe har answer ek element khiska hua aata hai.
:::

::: tutorial longest-happy-prefix
#### Problem (apne words mein)
String s ka "happy prefix" woh non-empty prefix hai jo s ka suffix bhi ho, lekin poori s nahi. Sabse lamba happy prefix return karo; koi na ho toh `""`. s mein 10^5 tak lowercase letters.

Example: `"abcab"` → `"ab"`. `"aaaa"` → `"aaa"` (prefix aur suffix overlap kar sakte hain). `"abc"` → `""`.

#### Brute force
Length L = n − 1 se neeche aao, aur har L pe check karo ki `s.substring(0, L)` aur `s.substring(n - L)` equal hain ya nahi. Pehla match = answer. Har check O(L), toh worst case O(n²). Jaise `"aaaa...ab"`: har L pe prefix aur suffix lagbhag poore match hote hain aur aakhri char pe fail. n = 10^5 pe ~5 × 10^9 comparisons: TLE.

#### Optimal intuition
Pattern: **KMP prefix function (LPS)**. Definition pe dhyaan do: `lps[i]` = `s[0..i]` ka sabse lamba proper prefix jo suffix bhi hai. Toh poori string ke liye `lps[n - 1]` hi exactly happy prefix ki length hai. Answer `s.substring(0, lps[n - 1])`. Bas LPS array banana hai, O(n) mein.

Building wahi concept wala loop: `len` = current border. Match pe `len++`. Mismatch pe `len = lps[len - 1]` (agla chhota border), aur ye `while` mein, jab tak match na mile ya len 0 na ho jaaye.

Rolling hash se bhi hota hai: har L pe prefix hash aur suffix hash O(1) mein compare karo. Lekin hash collision ka risk hai, aur equal mile toh verify karna O(L) padta hai. LPS deterministic hai aur seedha.

#### Dry run
`s = "aabaaab"` (i: 0 se 6):

| i | s[i] | len pehle | Compare / fallback | lps[i] |
|---|---|---|---|---|
| 0 | a | – | proper prefix ke liye 0 | 0 |
| 1 | a | 0 | s[0] = a == a → len 1 | 1 |
| 2 | b | 1 | s[1] = a ≠ b → len = lps[0] = 0; s[0] = a ≠ b | 0 |
| 3 | a | 0 | s[0] = a == a → len 1 | 1 |
| 4 | a | 1 | s[1] = a == a → len 2 | 2 |
| 5 | a | 2 | s[2] = b ≠ a → len = lps[1] = 1; s[1] = a == a → len 2 | 2 |
| 6 | b | 2 | s[2] = b == b → len 3 | 3 |

`lps[6] = 3`, answer **`"aab"`**. Check: prefix `s[0..2]` = "aab", suffix `s[4..6]` = "aab".

i = 5 wali row dhyaan se dekho: fallback ke baad len 0 nahi, 1 pe ruka, aur wahan se phir match mila. `len = 0` reset karne wala galat version yahan 1 deta, aur i = 6 pe 0, toh answer `""` aata.

#### Java code
```java
class Solution {
    public String longestPrefix(String s) {
        int n = s.length();
        int[] lps = new int[n];
        int len = 0;                                         // length of the current border
        for (int i = 1; i < n; i++) {
            while (len > 0 && s.charAt(i) != s.charAt(len)) {
                len = lps[len - 1];                          // fall back to the next shorter border
            }
            if (s.charAt(i) == s.charAt(len)) len++;
            lps[i] = len;
        }
        return s.substring(0, lps[n - 1]);                   // longest proper prefix that is also a suffix
    }
}
```

#### Complexity
Time: O(n) — `len` har step pe zyada se zyada 1 badhta hai aur har fallback use ghatata hai, toh poore loop mein fallbacks ≤ n. Space: O(n) — lps array.

#### Common mistakes
- Mismatch pe `len = 0` kar dena: `"aabaaab"` pe `""` aata hai, sahi `"aab"`.
- Fallback ke liye `if`: ek hi baar peeche jaata hai, jabki chain mein kai baar jaana pad sakta hai.
- `len = lps[len]` likhna, `lps[len - 1]` ki jagah: border ki length aur index mein ek ka farak hai.
- Loop i = 0 se shuru karna: `s[0]` khud se match karke `lps[0] = 1` ban jaata hai, jo poori string ko apna border maanna hai.
:::

::: tutorial repeated-string-match
#### Problem (apne words mein)
Do strings a aur b. a ko kam se kam kitni baar repeat karke jodo (`a + a + ...`) ki b uske andar substring ban jaaye? Kabhi na ban sake toh −1. Dono ki length 10^4 tak.

Example: a = `"abcd"`, b = `"cdabcdab"` → 3 (`"abcdabcdabcd"` mein b hai, `"abcdabcd"` mein nahi). a = `"a"`, b = `"aa"` → 2. a = `"abc"`, b = `"wxyz"` → −1.

#### Brute force
k = 1, 2, 3, ... copies banao aur har baar `contains(b)` check karo. Pehli baat: rukoge kab? Bina bound ke −1 wale case mein loop kabhi khatam nahi hota. Doosri: `contains` naive hai, O(text · m) worst case, aur ye har k pe dobara.

#### Optimal intuition
Pattern: **bounded copies + KMP search**.

**Bound kitna?** Maan lo n = |a|, m = |b|. Repeated text har n chars pe khud ko dohrata hai. Toh agar b kahin bhi match karta hai, toh woh pehli copy ke andar kisi position `p < n` se shuru hone wala match bhi hai (match ko n ke multiples se left khiska do). Woh match `p + m − 1 ≤ n − 1 + m − 1` pe khatam hota hai, aur uske liye `⌈m/n⌉ + 1` copies kaafi hain. Itni copies mein b na mila → kabhi nahi milega → −1.

**Search**: `t = a.repeat(⌈m/n⌉ + 1)` pe KMP chalao (b ka lps). Saare matches ki length m hai, toh **pehla** match sabse pehle khatam bhi hota hai. Agar woh index `i` pe khatam hua (0-based), toh copies chahiye `i / n + 1`.

Rabin-Karp bhi seedha lagta hai: b ka hash nikaalo, t pe length m ki window roll karo, aur hash match pe chars verify karo. Dono O(n + m) hain; KMP mein collision ka jhanjhat hi nahi.

#### Dry run
a = `"abcd"`, b = `"cdabcdab"`: n = 4, m = 8, copies = 2 + 1 = 3, t = `"abcdabcdabcd"`. b ka lps = `[0, 0, 0, 0, 1, 2, 3, 4]`.

| i | t[i] | j pehle | Kya hua | j baad |
|---|---|---|---|---|
| 0 | a | 0 | b[0] = c ≠ a | 0 |
| 1 | b | 0 | b[0] = c ≠ b | 0 |
| 2 | c | 0 | match | 1 |
| 3 | d | 1 | match | 2 |
| 4 | a | 2 | match | 3 |
| 5 | b | 3 | match | 4 |
| 6 | c | 4 | match | 5 |
| 7 | d | 5 | match | 6 |
| 8 | a | 6 | match | 7 |
| 9 | b | 7 | match, j == m | 8 |

Match index 9 pe khatam: copies = 9 / 4 + 1 = **3**. Text ke chars 0–3 pehli copy, 4–7 doosri, 8–9 teesri copy mein hain.

#### Java code
KMP version:

```java
class Solution {
    public int repeatedStringMatch(String a, String b) {
        int n = a.length(), m = b.length();
        String t = a.repeat((m + n - 1) / n + 1);       // ceil(m / n) + 1 copies always suffice
        int[] lps = buildLps(b);
        int j = 0;                                     // chars of b matched so far
        for (int i = 0; i < t.length(); i++) {
            while (j > 0 && t.charAt(i) != b.charAt(j)) j = lps[j - 1];
            if (t.charAt(i) == b.charAt(j)) j++;
            if (j == m) return i / n + 1;              // first match ends at i, inside copy number i / n
        }
        return -1;
    }

    private int[] buildLps(String p) {
        int[] lps = new int[p.length()];
        for (int i = 1, len = 0; i < p.length(); i++) {
            while (len > 0 && p.charAt(i) != p.charAt(len)) len = lps[len - 1];
            if (p.charAt(i) == p.charAt(len)) len++;
            lps[i] = len;
        }
        return lps;
    }
}
```

Rabin-Karp version (hash match pe verify):

```java
class Solution {
    public int repeatedStringMatch(String a, String b) {
        final long MOD = 1_000_000_007L, BASE = 131;
        int n = a.length(), m = b.length();
        String t = a.repeat((m + n - 1) / n + 1);
        long hb = 0, ht = 0, pw = 1;                   // pw = BASE^(m-1)
        for (int i = 0; i < m; i++) {
            hb = (hb * BASE + b.charAt(i)) % MOD;
            ht = (ht * BASE + t.charAt(i)) % MOD;
            if (i > 0) pw = pw * BASE % MOD;
        }
        for (int i = 0; ; i++) {                       // window t[i .. i+m-1]
            if (ht == hb && t.regionMatches(i, b, 0, m)) return (i + m - 1) / n + 1;
            if (i + m == t.length()) return -1;
            ht = (ht - t.charAt(i) * pw % MOD + MOD) % MOD;       // drop the left char
            ht = (ht * BASE + t.charAt(i + m)) % MOD;             // add the right char
        }
    }
}
```

#### Complexity
Time: O(n + m) — text ki length `(⌈m/n⌉ + 1) · n ≤ m + 2n`, aur KMP us pe linear. Rabin-Karp expected O(n + m). Space: O(n + m) — repeated text aur lps.

#### Common mistakes
- Sirf `⌈m/n⌉` copies check karna, `+ 1` bhool jaana: a = `"abcd"`, b = `"cdab"` pe ek copy mein nahi milta, do mein milta hai.
- Bound ke bina `while (!t.contains(b))` loop: −1 wale case mein infinite loop.
- Hamesha `⌈m/n⌉ + 1` hi return kar dena: answer match ke **end** se aata hai, aur aksar `⌈m/n⌉` hi kaafi hota hai.
- Rabin-Karp mein hash match pe bina verify return: collision pe galat answer.
:::

::: tutorial longest-duplicate-substring
#### Problem (apne words mein)
String s (lowercase, length 2 se 3 × 10^4). Sabse lamba aisa substring dhoondo jo s mein kam se kam do baar aata ho; dono occurrences overlap kar sakti hain. Koi na ho toh `""`. Ek se zyada answers hon toh koi bhi chalega.

Example: `"banana"` → `"ana"` (index 1 aur 3 pe, overlap ke saath). `"abcd"` → `""`.

#### Brute force
Har pair of starts `(i, j)` ke liye common prefix ki length nikaalo, max lo: O(n²) pairs × O(n) compare = O(n³). Thoda better: har length L ke saare substrings `HashSet<String>` mein daalo. Lekin har substring banana O(L) hai, toh ek L pe O(n · L) time aur memory, aur saari lengths pe O(n³). n = 3 × 10^4 pe dono bahut dheeme. (Suffix array se O(n log n) hota hai, lekin wo interview mein likhne layak nahi.)

#### Optimal intuition
Pattern: **binary search on answer + rolling hash**. Do alag observations:

1. **Monotonic**: length L ka duplicate hai toh L − 1 ka bhi hai (dono occurrences ka aakhri char hata do). Toh lengths 1, 2, ... pe answer `true, true, ..., false, false`. Sabse bada true L [Binary Search](#/topic/dsa-07) se, `[1, n − 1]` mein.
2. **Fast check(L)**: length L ki saari windows ka hash rolling se O(1) each nikaalo. HashMap mein `hash → starts`. Same hash dobara mila toh chars se verify karo (`regionMatches`); asli match → us window ka start return. Verify isliye ki equal hash sirf "shayad equal" hai.

check O(n) expected, binary search log n baar: total O(n log n).

Verify mehenga to nahi? Pehla asli match milte hi return ho jaata hai, aur false collision (alag strings, same hash) 1e9+7 jaise mod pe kabhi kabhaar hi hota hai.

#### Dry run
`"banana"`, char value `c − 'a' + 1` (a = 1, b = 2, n = 14), B = 31 (mod itne chhote numbers ko nahi chhoota). `B^(L−1) = 31² = 961`.

Binary search: lo = 1, hi = 5.

**mid = 3**, check(3):

| Window | Kaise nikla | Hash | Map mein? |
|---|---|---|---|
| "ban" (0) | 2·961 + 1·31 + 14 | 1967 | nahi, daalo |
| "ana" (1) | (1967 − 2·961) · 31 + 1 | 1396 | nahi, daalo |
| "nan" (2) | (1396 − 1·961) · 31 + 14 | 13499 | nahi, daalo |
| "ana" (3) | (13499 − 14·961) · 31 + 1 | 1396 | **haan**, start 1 |

Verify: `s[1..3]` = "ana" == `s[3..5]` = "ana". True → best = "ana", lo = 4.

**mid = 4**, check(4): "bana", "anan", "nana" teeno alag, koi asli match nahi → false, hi = 3.

lo = 4 > hi = 3, ruk jao. Answer **"ana"**.

#### Java code
```java
class Solution {
    private static final long MOD = 1_000_000_007L, BASE = 31;

    public String longestDupSubstring(String s) {
        int lo = 1, hi = s.length() - 1, bestStart = -1, bestLen = 0;
        while (lo <= hi) {                             // binary search on the answer length
            int mid = lo + (hi - lo) / 2;
            int start = findDuplicate(s, mid);
            if (start >= 0) {                          // a duplicate of length mid exists: try longer
                bestStart = start;
                bestLen = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;                          // none of length mid, so none longer either
            }
        }
        return bestStart < 0 ? "" : s.substring(bestStart, bestStart + bestLen);
    }

    // Start of some substring of length len that occurs at least twice, or -1.
    private int findDuplicate(String s, int len) {
        long pw = 1;                                   // BASE^(len-1): weight of the char leaving the window
        for (int i = 1; i < len; i++) pw = pw * BASE % MOD;
        Map<Long, List<Integer>> seen = new HashMap<>();
        long h = 0;
        for (int i = 0; i < s.length(); i++) {
            if (i >= len) {                            // drop s[i - len], keep the hash non-negative
                h = (h - (s.charAt(i - len) - 'a' + 1) * pw % MOD + MOD) % MOD;
            }
            h = (h * BASE + (s.charAt(i) - 'a' + 1)) % MOD;
            if (i < len - 1) continue;                 // window not full yet
            int start = i - len + 1;
            List<Integer> starts = seen.computeIfAbsent(h, k -> new ArrayList<>());
            for (int other : starts) {
                if (s.regionMatches(other, s, start, len)) return start;   // a real match, not a collision
            }
            starts.add(start);
        }
        return -1;
    }
}
```

#### Complexity
Time: O(n log n) expected — log n binary search steps, har ek O(n) rolling check (collisions pe verify kabhi kabhaar). Space: O(n) — HashMap mein n tak hashes.

#### Common mistakes
- Hash match pe seedha `true`: kisi collision pe galat substring return ho jaayega.
- Subtract ke baad `+ MOD` bhool jaana: hash negative, aur same window ka hash alag aata hai.
- Hatane wale char ka weight `B^L` lena, `B^(L−1)` ki jagah.
- Binary search mein `hi = n`: poori string apna duplicate nahi hoti. Aur koi duplicate na mile toh `""` return karna bhool jaana.
:::

::: practice shortest-palindrome
@hint
Aage chars jodne hain, toh s ka jo hissa pehle se palindrome hai (shuru se) use bachao. Sabse lamba palindromic prefix chahiye, aur "prefix jo kisi aur cheez ka suffix bhi ho" sunke kaunsa array yaad aata hai?
@approach
KMP on `s + "#" + reverse(s)`.

1. s ka prefix `s[0..k-1]` palindrome hai ⇔ woh `reverse(s)` ka suffix bhi hai. Toh sabse lamba palindromic prefix = s ka sabse lamba prefix jo `reverse(s)` ka suffix ho.
2. `t = s + "#" + reverse(s)` banao aur uska lps. `lps[last]` wahi length k deta hai. `'#'` ki wajah se border s ki length se aage nahi ja sakta.
3. Bacha hua tail `s[k..]` palindrome ka hissa nahi hai: use ulta karke aage chipka do. Answer = `reverse(s)` ke pehle `n − k` chars + s.

Example: `"aacecaaa"`: palindromic prefix `"aacecaa"` (k = 7), aage `"a"` → `"aaacecaaa"`.

Time: O(n). Space: O(n).

```java
class Solution {
    public String shortestPalindrome(String s) {
        String rev = new StringBuilder(s).reverse().toString();
        String t = s + "#" + rev;                      // '#' keeps a border from running past s
        int[] lps = new int[t.length()];
        for (int i = 1, len = 0; i < t.length(); i++) {
            while (len > 0 && t.charAt(i) != t.charAt(len)) len = lps[len - 1];
            if (t.charAt(i) == t.charAt(len)) len++;
            lps[i] = len;
        }
        int k = lps[t.length() - 1];                   // longest palindromic prefix of s
        return rev.substring(0, s.length() - k) + s;   // mirror the leftover tail in front
    }
}
```
:::

::: practice count-of-range-sum
@hint
Range sum `[i, j)` = `pre[j] − pre[i]`. Har j ke liye ginna hai ki pichhle kitne prefix sums ek fixed window `[pre[j] − upper, pre[j] − lower]` mein aate hain. Values bahut badi hain, toh BIT seedha nahi lagega.
@approach
BIT on compressed prefix sums (merge sort wala tareeka bhi chalta hai, [Sorting](#/topic/dsa-11) jaisa).

1. `pre[0..n]` long mein banao (int overflow hoga).
2. Condition `lower ≤ pre[j] − pre[i] ≤ upper` ⇔ `pre[j] − upper ≤ pre[i] ≤ pre[j] − lower`.
3. Saare `pre` values sort karke compression. Left se right: har `pre[j]` pe BIT se gino ki pehle daale gaye kitne prefix sums us window mein hain (window ke dono kinaare binary search se rank mein badlo), phir `pre[j]` ko BIT mein daalo.
4. `upperBound(x)` = sorted array mein `≤ x` wale kitne; `lowerBound(y)` = `< y` wale kitne. Count = `query(upperBound(hi)) − query(lowerBound(lo))`.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int countRangeSum(int[] nums, int lower, int upper) {
        int n = nums.length;
        long[] pre = new long[n + 1];
        for (int i = 0; i < n; i++) pre[i + 1] = pre[i] + nums[i];
        long[] sorted = pre.clone();
        Arrays.sort(sorted);                                   // compression: rank = position in sorted
        int[] bit = new int[n + 2];
        int count = 0;
        for (long p : pre) {
            int hiRank = upperBound(sorted, p - lower);        // inserted values <= p - lower
            int loRank = lowerBound(sorted, p - upper);        // inserted values <  p - upper
            count += query(bit, hiRank) - query(bit, loRank);
            for (int i = lowerBound(sorted, p) + 1; i < bit.length; i += i & -i) bit[i]++;
        }
        return count;
    }

    private int query(int[] bit, int i) {
        int s = 0;
        for (; i > 0; i -= i & -i) s += bit[i];
        return s;
    }

    private int lowerBound(long[] a, long x) {                 // first index with a[idx] >= x
        int lo = 0, hi = a.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (a[mid] < x) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    private int upperBound(long[] a, long x) {                 // first index with a[idx] > x
        int lo = 0, hi = a.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (a[mid] <= x) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }
}
```
:::

::: practice create-sorted-array-through-instructions
@hint
Har insert pe do cheezein chahiye: ab tak kitne numbers isse strictly chhote aaye, aur kitne strictly bade. Values 10^5 tak hi hain.
@approach
BIT on values (counting). Values `1..10^5`, toh compression ki zaroorat bhi nahi; value hi BIT index hai.

1. i-th instruction x (0-based) se pehle i numbers aa chuke hain.
2. `less = query(x − 1)`, `greater = i − query(x)` (jo `≤ x` nahi hain, woh bade hain).
3. `cost += min(less, greater)`, phir `bit[x]++`.
4. Cost long mein jodo, end mein `% (10^9 + 7)`.

Time: O(n log V), V = max value. Space: O(V).

```java
class Solution {
    public int createSortedArray(int[] instructions) {
        int max = 0;
        for (int x : instructions) max = Math.max(max, x);
        int[] bit = new int[max + 1];                  // bit over values 1..max
        long cost = 0;
        for (int i = 0; i < instructions.length; i++) {
            int x = instructions[i];
            int less = query(bit, x - 1);
            int greater = i - query(bit, x);           // i numbers inserted so far
            cost += Math.min(less, greater);
            for (int j = x; j <= max; j += j & -j) bit[j]++;
        }
        return (int) (cost % 1_000_000_007);
    }

    private int query(int[] bit, int i) {
        int s = 0;
        for (; i > 0; i -= i & -i) s += bit[i];
        return s;
    }
}
```
:::

::: practice my-calendar-iii
@hint
Har booking ek range `[start, end)` pe +1 hai, aur har baar poori timeline ka max chahiye. Times 10^9 tak hain aur bookings ek ek karke aati hain.
@approach
Dynamic segment tree, range add + global max. (Sweep line wala `TreeMap<time, delta>` bhi pass hota hai, [Intervals](#/topic/dsa-15) jaisa, lekin har booking O(n).)

1. `[0, 10^9]` pe tree, nodes sirf zaroorat pe banao.
2. `[start, end − 1]` pe +1. Jo node poora covered hai, us pe `add++` aur `max++` karke ruk jao.
3. Partial node: bachchon mein jao, phir `max = add + max(left.max, right.max)`. Is node ka `add` uski poori range pe laga hai, toh bachchon ke max mein jodna padta hai. Bookings kabhi hatti nahi aur query hamesha poori timeline ki hai, isliye push down ki zaroorat hi nahi.
4. Answer = `root.max`.

Time: O(log C) per booking, C = 10^9. Space: O(q log C) nodes.

```java
class MyCalendarThree {
    private static final int MAX_TIME = 1_000_000_000;
    private final Node root = new Node();

    private static class Node {
        Node left, right;
        int add;   // bookings that cover this node's whole range
        int max;   // max overlap inside this range, including this node's own add
    }

    public MyCalendarThree() {
    }

    public int book(int startTime, int endTime) {
        update(root, 0, MAX_TIME, startTime, endTime - 1);   // half-open [start, end) -> [start, end - 1]
        return root.max;
    }

    private void update(Node node, int l, int r, int ql, int qr) {
        if (qr < l || r < ql) return;
        if (ql <= l && r <= qr) {                  // fully covered: one more booking on the whole range
            node.add++;
            node.max++;
            return;
        }
        if (node.left == null) node.left = new Node();
        if (node.right == null) node.right = new Node();
        int mid = l + (r - l) / 2;
        update(node.left, l, mid, ql, qr);
        update(node.right, mid + 1, r, ql, qr);
        node.max = node.add + Math.max(node.left.max, node.right.max);
    }
}
```
:::

::: practice falling-squares
@hint
Naya square us range pe abhi tak ki **sabse oonchi** height pe tikta hai. Toh har drop pe ek range-max query aur ek range update chahiye. Coordinates 10^8 tak hain lekin squares sirf 1000.
@approach
Coordinate compression + segment tree (range max query, range assign with lazy).

1. Square `[left, left + side)` ke cells `[left, left + side − 1]` (closed). Saare left aur right ends compress karo. Do squares overlap karte hain ⇔ unke compressed ranges overlap karte hain (order same rehta hai).
2. Har square: `h = query(l, r) + side`.
3. `update(l, r, h)`: poori range ki height ab h. Kyunki h range ki har height se bada hai, ye simple assign hai; lazy tag "is range ko h set karo" (h > 0, toh 0 = koi tag nahi).
4. Running max of all h = us step ka answer.

n ≤ 1000 hai, toh O(n²) bhi pass hota hai (har square pe pichhle saare overlapping squares ki max height), lekin segment tree wala bade n pe bhi chalega.

Time: O(n log n). Space: O(n).

```java
class Solution {
    private int[] max, tag;   // tag[node] > 0: whole segment set to that height, not yet pushed down

    public List<Integer> fallingSquares(int[][] positions) {
        TreeSet<Integer> coords = new TreeSet<>();
        for (int[] p : positions) {
            coords.add(p[0]);
            coords.add(p[0] + p[1] - 1);           // the square covers cells [left, left + side - 1]
        }
        Map<Integer, Integer> rank = new HashMap<>();
        for (int c : coords) rank.put(c, rank.size());
        int n = rank.size();
        max = new int[4 * n];
        tag = new int[4 * n];
        List<Integer> res = new ArrayList<>();
        int best = 0;
        for (int[] p : positions) {
            int l = rank.get(p[0]), r = rank.get(p[0] + p[1] - 1);
            int h = query(1, 0, n - 1, l, r) + p[1];   // rests on the tallest thing under it
            update(1, 0, n - 1, l, r, h);
            best = Math.max(best, h);
            res.add(best);
        }
        return res;
    }

    private void assign(int node, int h) {
        max[node] = h;
        tag[node] = h;
    }

    private void push(int node) {
        if (tag[node] > 0) {
            assign(2 * node, tag[node]);
            assign(2 * node + 1, tag[node]);
            tag[node] = 0;
        }
    }

    private void update(int node, int l, int r, int ql, int qr, int h) {
        if (qr < l || r < ql) return;
        if (ql <= l && r <= qr) {
            assign(node, h);
            return;
        }
        push(node);
        int mid = (l + r) / 2;
        update(2 * node, l, mid, ql, qr, h);
        update(2 * node + 1, mid + 1, r, ql, qr, h);
        max[node] = Math.max(max[2 * node], max[2 * node + 1]);
    }

    private int query(int node, int l, int r, int ql, int qr) {
        if (qr < l || r < ql) return 0;
        if (ql <= l && r <= qr) return max[node];
        push(node);
        int mid = (l + r) / 2;
        return Math.max(query(2 * node, l, mid, ql, qr), query(2 * node + 1, mid + 1, r, ql, qr));
    }
}
```
:::

::: practice range-module
@hint
Tracked hisse ko disjoint, sorted intervals ki list ki tarah rakho. Add pe overlapping (aur touching) intervals jod do, remove pe jo interval kinaare pe kata, use tod do.
@approach
`TreeMap<start, end>` of disjoint half-open intervals. (Dynamic segment tree with range assign bhi chalta hai, lekin ye chhota hai.)

1. **addRange(L, R)**: `floorEntry(L)` agar L tak pahunchta hai (`end ≥ L`) toh `L` ko uske start tak khiskao. Phir jitne intervals `[L, R]` mein shuru hote hain, unhe hatao aur R ko unke max end tak badhao. Aakhir mein `put(L, R)`. Touching intervals bhi jud jaate hain, isliye map hamesha "maximal" intervals rakhta hai.
2. **queryRange(L, R)**: maximal intervals hain, toh poora `[L, R)` ek hi interval ke andar hona chahiye: `floorEntry(L)` ka `end ≥ R`.
3. **removeRange(L, R)**: pehle R pe kaatne wale interval ka tail `[R, end)` bachao, phir L pe kaatne wale ka head `[start, L)` chhota karo, phir `[L, R)` mein shuru hone wale saare keys hatao (`subMap(L, R).clear()`). Order zaroori hai: pehle right, phir left.

Time: O(k log n) per operation, k = hataaye gaye intervals (amortized O(log n), kyunki har interval ek hi baar hatta hai). Space: O(n).

```java
class RangeModule {
    private final TreeMap<Integer, Integer> map = new TreeMap<>();   // start -> end, disjoint, [start, end)

    public RangeModule() {
    }

    public void addRange(int left, int right) {
        Map.Entry<Integer, Integer> prev = map.floorEntry(left);
        if (prev != null && prev.getValue() >= left) {           // touches or overlaps from the left
            left = prev.getKey();
            right = Math.max(right, prev.getValue());
        }
        Map.Entry<Integer, Integer> next = map.ceilingEntry(left);
        while (next != null && next.getKey() <= right) {         // absorb everything starting inside
            right = Math.max(right, next.getValue());
            map.remove(next.getKey());
            next = map.ceilingEntry(left);
        }
        map.put(left, right);
    }

    public boolean queryRange(int left, int right) {
        Map.Entry<Integer, Integer> e = map.floorEntry(left);
        return e != null && e.getValue() >= right;
    }

    public void removeRange(int left, int right) {
        Map.Entry<Integer, Integer> e = map.lowerEntry(right);
        if (e != null && e.getValue() > right) map.put(right, e.getValue());   // keep the tail [right, end)
        e = map.lowerEntry(left);
        if (e != null && e.getValue() > left) map.put(e.getKey(), left);       // trim the head to [start, left)
        map.subMap(left, true, right, false).clear();                         // drop everything inside
    }
}
```
:::

::: practice longest-increasing-subsequence-ii
@hint
`dp[v]` = value v pe khatam hone wali best subsequence ki length. Naye x ke liye pichhle values `[x − k, x − 1]` mein se max dp chahiye, aur ye query har element pe hai.
@approach
DP + segment tree on values (range max, point update).

1. Tree values `0..maxVal` pe, har leaf `v` pe `dp[v]`, shuru mein 0.
2. Left se right har x: `best = query(max(0, x − k), x − 1)`; `dp[x] = best + 1`. Strictly increasing hai, isliye range x − 1 pe khatam; gap ≤ k, isliye x − k se shuru.
3. Leaf x pe `max(dp[x], best + 1)` likho. Answer = sab dp ka max.

Plain DP O(n · k) hai, jo n, k = 10^5 pe TLE. Range max ke liye BIT nahi chalega (prefix nahi, beech ki range hai), segment tree chahiye. [DP III](#/topic/dsa-22) ke LIS ka ye "range-constrained" version hai.

Time: O(n log V). Space: O(V).

```java
class Solution {
    private int[] tree;
    private int size;

    public int lengthOfLIS(int[] nums, int k) {
        size = 0;
        for (int x : nums) size = Math.max(size, x);
        tree = new int[4 * (size + 1)];                       // range max over values 0..size
        int ans = 0;
        for (int x : nums) {
            int best = query(1, 0, size, Math.max(0, x - k), x - 1);   // best chain ending in [x-k, x-1]
            update(1, 0, size, x, best + 1);
            ans = Math.max(ans, best + 1);
        }
        return ans;
    }

    private void update(int node, int l, int r, int idx, int val) {
        if (l == r) {
            tree[node] = Math.max(tree[node], val);
            return;
        }
        int mid = (l + r) / 2;
        if (idx <= mid) update(2 * node, l, mid, idx, val);
        else update(2 * node + 1, mid + 1, r, idx, val);
        tree[node] = Math.max(tree[2 * node], tree[2 * node + 1]);
    }

    private int query(int node, int l, int r, int ql, int qr) {
        if (qr < l || r < ql) return 0;                       // identity for max (lengths are >= 0)
        if (ql <= l && r <= qr) return tree[node];
        int mid = (l + r) / 2;
        return Math.max(query(2 * node, l, mid, ql, qr), query(2 * node + 1, mid + 1, r, ql, qr));
    }
}
```
:::

::: practice count-good-triplets-in-an-array
@hint
Dono permutations hain. nums1 ke order mein chalo aur har value ko nums2 mein uski position se badal do. Ab "dono mein same order" ka matlab kya ban gaya? Triplet ko uske **beech wale** element se gino.
@approach
Position mapping + BIT counting.

1. `pos2[v]` = nums2 mein v ki position. `A[j] = pos2[nums1[j]]`. Good triplet = A mein increasing triplet (`i < j < k` aur `A[i] < A[j] < A[k]`).
2. Har beech wale j ke liye: `leftSmaller` = j se pehle kitne `A[i] < A[j]` (BIT se, A permutation hai toh compression nahi chahiye).
3. `rightGreater`: A[j] se bade total `n − 1 − A[j]` hain; unmein se left mein `j − leftSmaller` hain. Toh `rightGreater = (n − 1 − A[j]) − (j − leftSmaller)`.
4. `ans += leftSmaller × rightGreater` (long), phir `A[j]` BIT mein daalo.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public long goodTriplets(int[] nums1, int[] nums2) {
        int n = nums1.length;
        int[] pos2 = new int[n];
        for (int i = 0; i < n; i++) pos2[nums2[i]] = i;
        int[] bit = new int[n + 1];                        // over positions in nums2 (shifted by 1)
        long total = 0;
        for (int j = 0; j < n; j++) {
            int p = pos2[nums1[j]];
            int leftSmaller = 0;                           // earlier in nums1 and earlier in nums2
            for (int i = p; i > 0; i -= i & -i) leftSmaller += bit[i];
            long rightGreater = (n - 1 - p) - (j - leftSmaller);   // later in both arrays
            total += leftSmaller * rightGreater;
            for (int i = p + 1; i <= n; i += i & -i) bit[i]++;
        }
        return total;
    }
}
```
:::

::: practice booking-concert-tickets-in-groups
@hint
Har row mein free seats hamesha aakhir mein ek saath hote hain. `gather` ko "sabse pehli row jismein ≥ k free" chahiye, aur `scatter` ko "rows 0..maxRow mein total free". Ek hi tree dono kaise de?
@approach
Segment tree over rows, har node pe **max free** aur **sum free** dono.

1. `free[r]` = row r mein bache seats (shuru mein m). Agla free seat = `m − free[r]`.
2. **gather(k, maxRow)**: tree mein neeche utro: left child ka max ≥ k hai (aur woh maxRow ke andar hai) toh left, warna right. Pehli aisi row r mile toh `[r, m − free[r]]` return, `free[r] −= k`. Na mile toh khaali array.
3. **scatter(k, maxRow)**: `sum(0..maxRow) < k` → false. Warna sabse pehli non-full row se bharna shuru karo. `firstNotFull` pointer rakho: har row ek hi baar full hoti hai, toh total kaam amortized O((n + q) log n).
4. Sum long mein: `n · m` 5 × 10^4 × 10^9 tak ja sakta hai.

Time: gather O(log n), scatter amortized O(log n). Space: O(n).

```java
class BookMyShow {
    private final int n, m;
    private final int[] free;        // free seats per row (always the last free[r] seats of row r)
    private final int[] maxFree;     // segment tree: max free seats in a row of the segment
    private final long[] sumFree;    // segment tree: total free seats in the segment
    private int firstNotFull = 0;    // every row before this one is full

    public BookMyShow(int n, int m) {
        this.n = n;
        this.m = m;
        free = new int[n];
        maxFree = new int[4 * n];
        sumFree = new long[4 * n];
        for (int r = 0; r < n; r++) set(1, 0, n - 1, r, m);
    }

    public int[] gather(int k, int maxRow) {
        int row = firstFit(1, 0, n - 1, k, maxRow);
        if (row < 0) return new int[0];
        int seat = m - free[row];
        set(1, 0, n - 1, row, free[row] - k);
        return new int[]{row, seat};
    }

    public boolean scatter(int k, int maxRow) {
        if (sum(1, 0, n - 1, maxRow) < k) return false;
        while (k > 0) {
            while (free[firstNotFull] == 0) firstNotFull++;   // skip rows that are already full
            int take = Math.min(k, free[firstNotFull]);
            set(1, 0, n - 1, firstNotFull, free[firstNotFull] - take);
            k -= take;
        }
        return true;
    }

    private void set(int node, int l, int r, int row, int val) {   // point update: free[row] = val
        if (l == r) {
            free[row] = val;
            maxFree[node] = val;
            sumFree[node] = val;
            return;
        }
        int mid = (l + r) / 2;
        if (row <= mid) set(2 * node, l, mid, row, val);
        else set(2 * node + 1, mid + 1, r, row, val);
        maxFree[node] = Math.max(maxFree[2 * node], maxFree[2 * node + 1]);
        sumFree[node] = sumFree[2 * node] + sumFree[2 * node + 1];
    }

    private int firstFit(int node, int l, int r, int k, int maxRow) {   // leftmost row <= maxRow with free >= k
        if (l > maxRow || maxFree[node] < k) return -1;
        if (l == r) return l;
        int mid = (l + r) / 2;
        int res = firstFit(2 * node, l, mid, k, maxRow);
        return res >= 0 ? res : firstFit(2 * node + 1, mid + 1, r, k, maxRow);
    }

    private long sum(int node, int l, int r, int maxRow) {             // total free in rows 0..maxRow
        if (l > maxRow) return 0;
        if (r <= maxRow) return sumFree[node];
        int mid = (l + r) / 2;
        return sum(2 * node, l, mid, maxRow) + sum(2 * node + 1, mid + 1, r, maxRow);
    }
}
```
:::

::: practice find-beautiful-indices-in-the-given-array-i
@hint
Pehle a ke saare occurrences aur b ke saare occurrences nikaal lo (dono sorted aayenge). Ab har a-index ke liye bas itna jaanna hai ki koi b-index `k` ki doori ke andar hai ya nahi.
@approach
KMP all matches + two pointers.

1. KMP `findAll` se `as` (a ke starts) aur `bs` (b ke starts), dono increasing order mein.
2. Har `i` in `as`: pointer j ko tab tak aage badhao jab tak `bs[j] < i − k`. Woh b-indices agle (aur bade) i ke liye bhi bekaar hain, toh pointer kabhi peeche nahi jaata.
3. Ab `bs[j] ≤ i + k` hai toh i beautiful.

Version I mein a, b chhote hain, toh naive search bhi chal jaata; KMP version II (lambe a, b) mein bhi wahi code chalata hai.

Time: O(|s| + |a| + |b|). Space: O(|s|).

```java
class Solution {
    public List<Integer> beautifulIndices(String s, String a, String b, int k) {
        List<Integer> as = findAll(s, a), bs = findAll(s, b);
        List<Integer> res = new ArrayList<>();
        int j = 0;
        for (int i : as) {
            while (j < bs.size() && bs.get(j) < i - k) j++;   // too far left, for this i and every later one
            if (j < bs.size() && bs.get(j) <= i + k) res.add(i);
        }
        return res;
    }

    private List<Integer> findAll(String t, String p) {     // KMP: all (overlapping) occurrences
        int[] lps = new int[p.length()];
        for (int i = 1, len = 0; i < p.length(); i++) {
            while (len > 0 && p.charAt(i) != p.charAt(len)) len = lps[len - 1];
            if (p.charAt(i) == p.charAt(len)) len++;
            lps[i] = len;
        }
        List<Integer> res = new ArrayList<>();
        for (int i = 0, j = 0; i < t.length(); i++) {
            while (j > 0 && t.charAt(i) != p.charAt(j)) j = lps[j - 1];
            if (t.charAt(i) == p.charAt(j)) j++;
            if (j == p.length()) {
                res.add(i - j + 1);
                j = lps[j - 1];
            }
        }
        return res;
    }
}
```
:::

::: practice distinct-echo-substrings
@hint
Echo substring = koi string do baar lagaatar. Har half-length L aur har start i pe check karna hai ki `text[i..i+L)` aur `text[i+L..i+2L)` same hain ya nahi, aur distinct gine hain. Har check O(1) kaise?
@approach
Prefix hash (double) + har length ke liye HashSet.

1. Do alag mods ke saath prefix hashes banao, taaki kisi bhi substring ka hash O(1) mein mile.
2. Har half-length L (1 se n/2) aur har start i: dono halves ka hash equal → echo mila.
3. Distinct ginti: same L pe do echo strings tabhi same hain jab unke pehle halves same hon. Toh har L ke liye pehle half ka hash ek `HashSet` mein daalo, aur set ka size answer mein jodo. Alag L ki strings alag hain hi (length alag).
4. Double hash (pair ko `h1 * M2 + h2` se ek long mein pack) kyunki yahan verify nahi kar rahe: equal hash ko hi equal maan rahe hain, toh collision ka chance ~10^-18 tak giraana zaroori hai.

Time: O(n²) — ~n²/4 pairs, har ek O(1). Space: O(n).

```java
class Solution {
    private static final long M1 = 1_000_000_007L, M2 = 998_244_353L, B = 131;
    private long[] h1, h2, p1, p2;

    public int distinctEchoSubstrings(String text) {
        int n = text.length();
        h1 = new long[n + 1];
        h2 = new long[n + 1];
        p1 = new long[n + 1];
        p2 = new long[n + 1];
        p1[0] = p2[0] = 1;
        for (int i = 0; i < n; i++) {
            h1[i + 1] = (h1[i] * B + text.charAt(i)) % M1;
            h2[i + 1] = (h2[i] * B + text.charAt(i)) % M2;
            p1[i + 1] = p1[i] * B % M1;
            p2[i + 1] = p2[i] * B % M2;
        }
        int count = 0;
        for (int len = 1; 2 * len <= n; len++) {              // len = length of one half
            Set<Long> halves = new HashSet<>();               // distinct first halves for this len
            for (int i = 0; i + 2 * len <= n; i++) {
                long first = key(i, i + len);
                if (first == key(i + len, i + 2 * len)) halves.add(first);
            }
            count += halves.size();
        }
        return count;
    }

    private long key(int l, int r) {                          // double hash of text[l..r-1], packed
        long x = ((h1[r] - h1[l] * p1[r - l]) % M1 + M1) % M1;
        long y = ((h2[r] - h2[l] * p2[r - l]) % M2 + M2) % M2;
        return x * M2 + y;
    }
}
```
:::

::: quiz
@q Fenwick tree (1-indexed) mein `tree[12]` kis range ka sum store karta hai?
@options
- [1, 12]
- [9, 12]
- [12, 12]
- [5, 12]
@answer 2
@explain `12 = 1100₂`, toh `lowbit(12) = 12 & -12 = 4`. `tree[i]` range `(i − lowbit(i), i]` cover karta hai, yaani `(8, 12]` = [9, 12].
:::

::: quiz
@q Fenwick tree mein `query(13)` (positions 1..13 ka sum) kin `tree` indices ko jodta hai?
@options
- 13, 12, 8
- 13, 14, 16
- 13, 6, 3
- 1 se 13 tak saare
@answer 1
@explain Query mein `i -= i & -i`: `13 = 1101₂ → 1100₂ = 12 → 1000₂ = 8 → 0`. Ranges [13,13] + [9,12] + [1,8] = [1,13]. 13 → 14 → 16 update ka raasta hai (upar ki taraf), query ka nahi.
:::

::: quiz
@q Recursive segment tree (root index 1, bachche `2i` aur `2i + 1`) ko n = 6 elements ke liye `new long[2 * n]` mein banaya. Kya hoga?
@options
- Sab theek chalega, tree mein 2n − 1 nodes hi hain
- `ArrayIndexOutOfBoundsException`, kyunki kuch node indices 12 se aage jaate hain
- Answer galat aayega lekin crash nahi hoga
- Sirf build fail hoga, query chalegi
@answer 2
@explain Nodes 2n − 1 hi hain, lekin indices mein gaps hote hain. n = 6 pe `[3,3]` ka index 12 aur `[4,4]` ka 13 hai (1 → 3 → 6 → 12, 13), jabki array 0..11 tak hai, toh build hi crash karega. `4n` hamesha safe hai.
:::

::: quiz
@q 10^5 elements, aur 10^5 mixed operations. Kis case mein BIT kaafi nahi hai aur segment tree chahiye?
@options
- Point update + range sum
- Range minimum query + point update
- Inversions count karna
- Point update + prefix XOR
@answer 2
@explain BIT range query `query(r) − query(l − 1)` se nikaalta hai, jo sirf un operations pe chalta hai jinka "ulta" ho (sum, count, XOR). Prefix min se range min nahi nikal sakta, toh range min / max ke liye segment tree.
:::

::: quiz
@q `"aabaab"` ka LPS (prefix function) array kya hai?
@options
- `[0, 1, 0, 1, 2, 3]`
- `[0, 1, 0, 0, 1, 2]`
- `[0, 0, 0, 1, 2, 3]`
- `[0, 1, 0, 1, 1, 2]`
@answer 1
@explain i = 1: "aa" → 1. i = 2: 'b' kisi border ko nahi badhata → 0. i = 3: "a" → 1. i = 4: "aa" → 2. i = 5: "aab" prefix aur suffix dono → 3. Aakhri value 3 ka matlab "aabaab" ka sabse lamba proper border "aab" hai.
:::

::: quiz
@q KMP se pattern `"aa"` ko text `"aaaa"` mein dhoondh rahe ho, lekin full match ke baad `j = lps[j - 1]` ki jagah `j = 0` likh diya. Kitne matches report honge?
@options
- 1
- 2
- 3
- 4
@answer 2
@explain Sahi answer 3 hai (index 0, 1, 2), kyunki matches overlap karte hain. `j = 0` ke baad matcher pichhle match ka border bhool jaata hai, toh sirf index 0 aur 2 milte hain. `j = lps[j - 1]` border ko zinda rakhta hai.
:::

::: quiz
@q Rolling hash mein ye line likhi. Kya problem hai?
```java nocheck
h = (h - left * pw % MOD) % MOD;   // drop the left char
```
@options
- Koi problem nahi
- Java mein `%` negative result de sakta hai, toh same window ka hash alag aa sakta hai; `+ MOD` karke phir `% MOD` chahiye
- `pw` hamesha overflow karega
- `%` ki jagah `/` hona chahiye
@answer 2
@explain `h` chhota aur `left * pw % MOD` bada ho toh difference negative hai, aur Java ka `%` sign rakhta hai: `(-7) % 5 == -2`. Ab ek hi substring ke do alag hashes ban sakte hain aur match chhoot jaata hai. Sahi: `(h - left * pw % MOD + MOD) % MOD`.
:::

::: quiz
@q Rabin-Karp mein window ka hash pattern ke hash ke barabar nikla (single hash, mod 10^9 + 7). Sahi agla kadam kya hai?
@options
- Match pakka hai, index return karo
- Chars compare karke verify karo (ya pehle se double hashing use karo)
- Hash ko doosre base se dobara nikaalo, hamesha
- Is window ko skip kar do, equal hash aksar collision hota hai
@answer 2
@explain Equal hash sirf "shayad equal" hai: M values hain aur strings anant, toh collisions ho sakte hain. Verify karne se answer hamesha sahi rehta hai, aur cost sirf asli match ya kabhi kabhaar collision pe lagti hai. Double hashing collision chance ~10^-18 tak gira deta hai.
:::

::: quiz
@q Longest Duplicate Substring mein length pe binary search kyun valid hai?
@options
- Kyunki string sorted hai
- Kyunki length L ka duplicate hai toh length L − 1 ka bhi hai, toh "duplicate exists" length mein monotonic hai
- Kyunki hash values sorted hoti hain
- Kyunki answer hamesha n / 2 se chhota hota hai
@answer 2
@explain Dono occurrences ka aakhri char hata do, toh L − 1 length ka duplicate mil gaya. Toh lengths pe answer `true, ..., true, false, ..., false` hai, aur sabse aakhri true binary search se O(log n) checks mein milta hai.
:::

::: quiz
@q Har element ke liye "uske right mein kitne elements usse chhote hain" ginna hai. n = 10^5, values −10^9 se 10^9. Sabse saaf O(n log n) tareeka?
@options
- Har element ke right mein loop
- Right se left chalo, BIT on compressed values: pehle `query(rank − 1)`, phir `update(rank)`
- Prefix sum array on values
- 2 × 10^9 size ka BIT
@answer 2
@explain Values badi aur negative hain, toh compression se ranks 1..m do. Right se left chalte hue BIT mein ab tak right wale elements hain; `query(rank − 1)` unmein se strictly chhote gin deta hai. Loop O(n²) hai, values pe seedha array 2 × 10^9 ka banega, aur prefix sum updates ke saath nahi chalta.
:::

::: drill w-adv-segment-tree-sum
@problem
Ek integer array hai. Do tarah ki operations bahut baar aayengi:
- `sum(l, r)`: index `l` se `r` tak (dono inclusive, 0-indexed) ka sum,
- `update(i, value)`: `arr[i] = value` set karo.

Dono O(log n) mein karne hain, toh segment tree banao.

Array: `[1, 3, 5, 7, 9, 11]`

| Operation | Output |
|---|---|
| sum(1, 3) | 15 |
| update(1, 10) | |
| sum(1, 3) | 22 |
| sum(0, 5) | 43 |
@hint
Tree ko array `tree[4n]` mein rakho: node `idx` ke children `2*idx+1` aur `2*idx+2`. Har node ek range `[lo, hi]` ka sum rakhta hai. Query mein teen cases: koi overlap nahi, poora overlap, partial overlap.
@solution
Build: leaf pe `tree[idx] = arr[lo]`, warna dono halves build karke unka sum. Query `(l, r)` node `[lo, hi]` pe: range bahar hai toh 0; poori andar hai toh `tree[idx]`; warna dono children se pucho aur jodo. Update: leaf tak jao, value badlo, aur wapas aate waqt parents ka sum dobara banao. Trap: `tree` ka size `2n` rakhna. Ye recursive layout `4n` tak ke indexes use kar sakta hai, toh `2n` pe `ArrayIndexOutOfBoundsException` aayega.

```java run
public class Main {
    static int n;
    static int[] tree;

    static void build(int[] arr, int idx, int lo, int hi) {
        if (lo == hi) { tree[idx] = arr[lo]; return; }
        int mid = (lo + hi) / 2;
        build(arr, 2 * idx + 1, lo, mid);
        build(arr, 2 * idx + 2, mid + 1, hi);
        tree[idx] = tree[2 * idx + 1] + tree[2 * idx + 2];
    }

    static int query(int idx, int lo, int hi, int l, int r) {
        if (r < lo || hi < l) return 0;              // no overlap
        if (l <= lo && hi <= r) return tree[idx];    // full overlap
        int mid = (lo + hi) / 2;                     // partial overlap
        return query(2 * idx + 1, lo, mid, l, r) + query(2 * idx + 2, mid + 1, hi, l, r);
    }

    static void update(int idx, int lo, int hi, int pos, int value) {
        if (lo == hi) { tree[idx] = value; return; }
        int mid = (lo + hi) / 2;
        if (pos <= mid) update(2 * idx + 1, lo, mid, pos, value);
        else update(2 * idx + 2, mid + 1, hi, pos, value);
        tree[idx] = tree[2 * idx + 1] + tree[2 * idx + 2]; // recompute on the way back
    }

    public static void main(String[] args) {
        int[] arr = {1, 3, 5, 7, 9, 11};
        n = arr.length;
        tree = new int[4 * n];
        build(arr, 0, 0, n - 1);
        System.out.println(query(0, 0, n - 1, 1, 3));
        update(0, 0, n - 1, 1, 10);
        System.out.println(query(0, 0, n - 1, 1, 3));
        System.out.println(query(0, 0, n - 1, 0, 5));
    }
}
```

```output
15
22
43
```

Time: build O(n), query aur update O(log n). Space: O(4n) tree array.
:::

::: drill w-adv-segment-tree-min
@problem
Array diya hai. Queries: `min(l, r)` (0-indexed, inclusive range ka minimum) aur `update(i, value)`. Dono O(log n) mein.

Array: `[5, 2, 8, 6, 3, 7]`

| Operation | Output |
|---|---|
| min(0, 2) | 2 |
| min(3, 5) | 3 |
| min(2, 4) | 3 |
| update(4, 9) | |
| min(2, 4) | 6 |
| min(0, 5) | 2 |
@hint
Sum wale segment tree jaisa hi, bas combine mein `+` ki jagah `Math.min`, aur "no overlap" pe 0 ki jagah `Integer.MAX_VALUE` lautao.
@solution
Segment tree ka structure same rehta hai; sirf do cheezein badalti hain: (1) parent = `min(left, right)`, (2) no-overlap ka "neutral" value. Sum ke liye neutral 0 tha kyunki `x + 0 = x`; min ke liye neutral `Integer.MAX_VALUE` hai kyunki `min(x, MAX) = x`. Trap: no-overlap pe 0 lautana. Tab har query ka answer 0 aa sakta hai jabki array mein 0 hai hi nahi.

```java run
public class Main {
    static int n;
    static int[] tree;

    static void build(int[] arr, int idx, int lo, int hi) {
        if (lo == hi) { tree[idx] = arr[lo]; return; }
        int mid = (lo + hi) / 2;
        build(arr, 2 * idx + 1, lo, mid);
        build(arr, 2 * idx + 2, mid + 1, hi);
        tree[idx] = Math.min(tree[2 * idx + 1], tree[2 * idx + 2]);
    }

    static int query(int idx, int lo, int hi, int l, int r) {
        if (r < lo || hi < l) return Integer.MAX_VALUE; // neutral value for min
        if (l <= lo && hi <= r) return tree[idx];
        int mid = (lo + hi) / 2;
        return Math.min(query(2 * idx + 1, lo, mid, l, r), query(2 * idx + 2, mid + 1, hi, l, r));
    }

    static void update(int idx, int lo, int hi, int pos, int value) {
        if (lo == hi) { tree[idx] = value; return; }
        int mid = (lo + hi) / 2;
        if (pos <= mid) update(2 * idx + 1, lo, mid, pos, value);
        else update(2 * idx + 2, mid + 1, hi, pos, value);
        tree[idx] = Math.min(tree[2 * idx + 1], tree[2 * idx + 2]);
    }

    public static void main(String[] args) {
        int[] arr = {5, 2, 8, 6, 3, 7};
        n = arr.length;
        tree = new int[4 * n];
        build(arr, 0, 0, n - 1);
        System.out.println(query(0, 0, n - 1, 0, 2));
        System.out.println(query(0, 0, n - 1, 3, 5));
        System.out.println(query(0, 0, n - 1, 2, 4));
        update(0, 0, n - 1, 4, 9);
        System.out.println(query(0, 0, n - 1, 2, 4));
        System.out.println(query(0, 0, n - 1, 0, 5));
    }
}
```

```output
2
3
3
6
2
```

Time: build O(n), query aur update O(log n). Space: O(4n).
:::

::: drill w-adv-fenwick
@problem
Array diya hai (0-indexed). Operations:
- `add(i, delta)`: `arr[i] += delta`,
- `prefixSum(k)`: pehle `k` elements ka sum (index 0 se k−1),
- `rangeSum(l, r)`: l se r tak (inclusive) ka sum.

Fenwick tree (Binary Indexed Tree) se, har operation O(log n).

Array: `[2, 1, 4, 3, 5]`

| Operation | Output |
|---|---|
| prefixSum(3) | 7 |
| rangeSum(1, 3) | 8 |
| add(2, 6) | |
| rangeSum(1, 3) | 14 |
| prefixSum(5) | 21 |
@hint
Fenwick andar se **1-indexed** hota hai. Update mein `i += i & (-i)` se upar jao, query mein `i -= i & (-i)` se neeche. Range = prefix(r + 1) − prefix(l).
@solution
`bit[i]` ek chhote block ka sum rakhta hai, jiski length `i & (-i)` hai (i ka lowest set bit). Query: `i` se shuru karke `i -= i & -i` karte jao aur `bit[i]` jodte jao: har step ek block cover karta hai. Update: `i += i & -i` se un saare blocks ko update karo jo index i ko cover karte hain. Build ke liye har element pe `add` call kar do (O(n log n)). Trap: 0-indexed index seedha pass karna. `i = 0` pe `0 & -0 = 0` hai, toh update loop kabhi aage nahi badhega (infinite loop). Isliye andar `i + 1` karo.

```java run
public class Main {
    static int[] bit; // 1-indexed internally

    static void add(int i, int delta) {
        for (int x = i + 1; x < bit.length; x += x & (-x)) bit[x] += delta; // 0-indexed -> 1-indexed
    }

    static int prefixSum(int k) { // sum of the first k elements
        int s = 0;
        for (int x = k; x > 0; x -= x & (-x)) s += bit[x];
        return s;
    }

    static int rangeSum(int l, int r) {
        return prefixSum(r + 1) - prefixSum(l);
    }

    public static void main(String[] args) {
        int[] arr = {2, 1, 4, 3, 5};
        bit = new int[arr.length + 1];
        for (int i = 0; i < arr.length; i++) add(i, arr[i]);
        System.out.println(prefixSum(3));
        System.out.println(rangeSum(1, 3));
        add(2, 6);
        System.out.println(rangeSum(1, 3));
        System.out.println(prefixSum(5));
    }
}
```

```output
7
8
14
21
```

Time: add aur query O(log n), build O(n log n). Space: O(n).
:::

::: drill w-adv-kmp-lps
@problem
KMP ke do hisse banao:
1. Pattern ka **LPS array**: `lps[i]` = `pattern[0..i]` ka sabse lamba proper prefix jo suffix bhi hai.
2. LPS se text mein pattern ki **saari occurrences** ke starting indexes (overlapping bhi), O(n + m) mein.

| Input | Output |
|---|---|
| LPS of "aabaaab" | [0, 1, 0, 1, 2, 2, 3] |
| LPS of "aba" | [0, 0, 1] |
| "aba" in "abababa" | [0, 2, 4] |
| "aa" in "aaaa" | [0, 1, 2] |
| "xyz" in "abc" | [] |
@hint
LPS: `len` = abhi tak ka matched prefix. Match hua toh `len++`. Mismatch pe `len > 0` ho toh `len = lps[len − 1]` (i mat badhao), warna `lps[i] = 0`. Search mein bhi same logic, aur poora match hone pe `j = lps[j − 1]`.
@solution
Mismatch pe naive search pattern ko ek step khiska ke dobara shuru karta hai (O(n · m)). KMP kehta hai: jo part match ho chuka, uska longest prefix-suffix pehle se pata hai (`lps`), toh pattern ko seedha wahan tak khiska do; text ka pointer kabhi peeche nahi jaata. Search mein `j` = pattern mein kitna match hua. `j == m` pe match mila at `i − m + 1`, aur overlapping matches ke liye `j = lps[j − 1]`. Trap: mismatch pe `len = lps[len − 1]` ke baad `i++` bhi kar dena. Fallback ke baad usi character ko dobara compare karna hai.

```java run
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class Main {
    static int[] buildLps(String p) {
        int[] lps = new int[p.length()];
        int len = 0, i = 1;
        while (i < p.length()) {
            if (p.charAt(i) == p.charAt(len)) {
                lps[i++] = ++len;
            } else if (len > 0) {
                len = lps[len - 1]; // fall back, compare the same i again
            } else {
                lps[i++] = 0;
            }
        }
        return lps;
    }

    static List<Integer> search(String text, String p) {
        List<Integer> res = new ArrayList<>();
        int[] lps = buildLps(p);
        int j = 0; // characters of p matched so far
        for (int i = 0; i < text.length(); i++) {
            while (j > 0 && text.charAt(i) != p.charAt(j)) j = lps[j - 1];
            if (text.charAt(i) == p.charAt(j)) j++;
            if (j == p.length()) {
                res.add(i - p.length() + 1);
                j = lps[j - 1]; // keep going for overlapping matches
            }
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(buildLps("aabaaab")));
        System.out.println(Arrays.toString(buildLps("aba")));
        System.out.println(search("abababa", "aba"));
        System.out.println(search("aaaa", "aa"));
        System.out.println(search("abc", "xyz"));
    }
}
```

```output
[0, 1, 0, 1, 2, 2, 3]
[0, 0, 1]
[0, 2, 4]
[0, 1, 2]
[]
```

Time: O(n + m), LPS O(m) aur search O(n) (amortized; `j` jitna badhta hai usse zyada gir nahi sakta). Space: O(m) LPS.
:::

::: drill w-adv-z-function
@problem
String `s` ka **Z array** banao: `z[i]` = `s` aur `s[i..]` ka longest common prefix (convention: `z[0] = 0`). Phir Z array se text mein pattern ki saari occurrences dhoondo.

| Input | Output |
|---|---|
| Z of "aabxaab" | [0, 1, 0, 0, 3, 1, 0] |
| "ab" in "abcabab" | [0, 3, 5] |
| "aa" in "aaaa" | [0, 1, 2] |
@hint
Ek "Z-box" `[l, r)` rakho: abhi tak ka sabse right tak jaane wala match. `i < r` ho toh `z[i]` kam se kam `min(r − i, z[i − l])` hai; phir aage manually badhao. Search ke liye `pattern + "$" + text` ka Z array banao.
@solution
Naive Z O(n²) hai. Z-box trick: agar `i` kisi pehle mile match `[l, r)` ke andar hai, toh `s[i..r)` = `s[i−l .. r−l)`, toh `z[i − l]` ki jaankari reuse kar sakte ho (bas `r − i` se aage nahi). Phir jitna aage match ho, badhao, aur `r` aage gaya toh box update. Search: `pattern + '$' + text` mein jis position pe `z == m`, wahan pattern match hua; text index = position − m − 1. Separator `$` aisa character ho jo pattern/text mein na aaye, taaki match pattern se aage na "leak" ho.

```java run
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class Main {
    static int[] zFunction(String s) {
        int n = s.length();
        int[] z = new int[n];
        int l = 0, r = 0; // current Z-box is s[l..r)
        for (int i = 1; i < n; i++) {
            if (i < r) z[i] = Math.min(r - i, z[i - l]); // reuse what the box already knows
            while (i + z[i] < n && s.charAt(z[i]) == s.charAt(i + z[i])) z[i]++;
            if (i + z[i] > r) { l = i; r = i + z[i]; }
        }
        return z;
    }

    static List<Integer> search(String text, String p) {
        String s = p + "$" + text; // '$' must not appear in p or text
        int[] z = zFunction(s);
        List<Integer> res = new ArrayList<>();
        for (int i = p.length() + 1; i < s.length(); i++) {
            if (z[i] == p.length()) res.add(i - p.length() - 1);
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(zFunction("aabxaab")));
        System.out.println(search("abcabab", "ab"));
        System.out.println(search("aaaa", "aa"));
    }
}
```

```output
[0, 1, 0, 0, 3, 1, 0]
[0, 3, 5]
[0, 1, 2]
```

Time: O(n + m), har character pe `r` sirf aage badhta hai. Space: O(n + m) combined string aur Z array.
:::

::: drill w-adv-rabin-karp
@problem
Text mein pattern kitni baar aata hai (overlapping bhi gino) aur kin indexes pe? Rabin-Karp rolling hash se karo.

| Text, pattern | Output |
|---|---|
| "ababcab", "ab" | 3 at [0, 2, 5] |
| "aaaaa", "aaa" | 3 at [0, 1, 2] |
| "abcabc", "xyz" | 0 at [] |
@hint
Pattern ka hash ek baar nikaalo. Text ki har window ka hash pichhli window se O(1) mein nikaalo: sabse left character ka contribution hatao, sab ko base se multiply karo, naya character jodo. Hash match ho toh characters se verify karo.
@solution
Hash = `(c0 · B^(m−1) + c1 · B^(m−2) + ... + c(m−1)) mod M`. Window ko ek step aage khiskane ke liye: `hash = (hash − s[i] · B^(m−1)) · B + s[i + m]`, sab mod M mein. `B^(m−1) mod M` ek baar precompute karo. Trap 1: Java mein `%` negative result de sakta hai jab subtract kiya, toh `+ M` karke phir `% M`. Trap 2: hash barabar hona match ki guarantee nahi (collision), toh `regionMatches` se verify karo; tabhi answer kabhi galat nahi hoga.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static final long MOD = 1_000_000_007L, BASE = 256;

    static List<Integer> rabinKarp(String text, String p) {
        List<Integer> res = new ArrayList<>();
        int n = text.length(), m = p.length();
        if (m == 0 || m > n) return res;
        long high = 1; // BASE^(m-1) mod MOD
        for (int i = 0; i < m - 1; i++) high = high * BASE % MOD;
        long hp = 0, ht = 0;
        for (int i = 0; i < m; i++) {
            hp = (hp * BASE + p.charAt(i)) % MOD;
            ht = (ht * BASE + text.charAt(i)) % MOD;
        }
        for (int i = 0; ; i++) {
            if (hp == ht && text.regionMatches(i, p, 0, m)) res.add(i); // verify on a hash hit
            if (i + m == n) break;
            ht = (ht - text.charAt(i) * high % MOD + MOD) % MOD; // remove the left char, keep it non-negative
            ht = (ht * BASE + text.charAt(i + m)) % MOD;         // add the new right char
        }
        return res;
    }

    public static void main(String[] args) {
        String[][] cases = {{"ababcab", "ab"}, {"aaaaa", "aaa"}, {"abcabc", "xyz"}};
        for (String[] c : cases) {
            List<Integer> at = rabinKarp(c[0], c[1]);
            System.out.println(at.size() + " at " + at);
        }
    }
}
```

```output
3 at [0, 2, 5]
3 at [0, 1, 2]
0 at []
```

Time: O(n + m) average; collisions bahut hon toh worst case O(n · m) verify ki wajah se. Space: O(1) extra (result list ke alawa).
:::
