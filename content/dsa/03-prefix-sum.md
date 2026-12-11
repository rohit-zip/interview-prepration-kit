# Prefix Sum

[Arrays & Hashing](#/topic/dsa-02) mein tumne Product of Array Except Self mein "left ka product × right ka product" wali soch dekhi thi. Prefix sum usi soch ka sabse famous roop hai. Idea itna simple hai ki log ise halke mein le lete hain, aur phir "Subarray Sum Equals K" jaise question pe atak jaate hain. Is topic ka mantra:

> Jab question mein **"subarray ya range ka sum"** aaye, khud se poocho: **"Kya main is range sum ko do prefix sums ke difference ki tarah likh sakta hoon?"** Jaise hi `sum(l..r) = P[r+1] − P[l]` likha, aadha question solve ho jaata hai.

Is topic ke baad tum range queries O(1) mein, "subarray with sum k" O(n) mein (negative numbers ke saath bhi), "divisible by k" wale modulo questions, difference array se range updates aur 2D matrix ke rectangle sums, sab handle kar paoge.

## Idea: ek baar O(n) mehnat, phir har range sum O(1)

Socho ek array hai aur tumse 10^5 baar poocha jaata hai "index l se r tak ka sum kitna hai?". Har query pe loop chalaoge toh ek query O(n), total O(n × q). 10^5 × 10^5 = 10^10 operations, TLE pakka.

Trick: ek baar ek **prefix array** bana lo, jismein `P[i]` = pehle `i` elements ka sum, yaani `nums[0] + ... + nums[i−1]`. `P[0] = 0` ka matlab hai "abhi kuch nahi liya" (empty prefix).

`nums = [3, 1, 4, 1, 5, 9]`

| i | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| nums[i] | 3 | 1 | 4 | 1 | 5 | 9 | – |
| P[i] = sum of nums[0..i−1] | 0 | 3 | 4 | 8 | 9 | 14 | 23 |

Ab `sum(l..r)` (dono inclusive) chahiye toh:

```text
P[r+1]          = nums[0] + ... + nums[l-1] + nums[l] + ... + nums[r]
P[l]            = nums[0] + ... + nums[l-1]
--------------------------------------------------------------------
P[r+1] - P[l]   =                             nums[l] + ... + nums[r]
```

Common hissa (0 se l−1 tak) cancel ho gaya, bas range bachi. Example: `sum(2..4) = P[5] − P[2] = 14 − 4 = 10`. Check karo: 4 + 1 + 5 = 10. Sahi.

Build O(n), aur uske baad har query O(1). Ye classic precompute trade-off hai: O(n) extra space do, aur query time O(n) se O(1) ho jaata hai.

```java
int[] nums = {3, 1, 4, 1, 5, 9};
int n = nums.length;
int[] prefix = new int[n + 1];             // prefix[0] = 0 is the empty prefix
for (int i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + nums[i];   // prefix[i+1] = sum of nums[0..i]
}
int l = 2, r = 4;
int rangeSum = prefix[r + 1] - prefix[l];  // 14 - 4 = 10
```

::: tip
Prefix sum ko bank passbook ke "balance" column ki tarah socho. Do dates ke beech kitna kharcha hua? Dono dates ka balance subtract kar do. Beech ki saari entries dobara jodne ki zaroorat hi nahi.
:::

## Convention: size n + 1 wala prefix array (aur off-by-one ke traps)

Prefix do tareeke se banta hai, aur zyada tar bugs inhi dono ko mix karne se aate hain.

| | **Exclusive, size n + 1** (recommended) | **Inclusive / in-place, size n** |
|---|---|---|
| Definition | `P[i]` = sum of `nums[0..i−1]`, `P[0] = 0` | `S[i]` = sum of `nums[0..i]` |
| Range sum `l..r` | `P[r+1] − P[l]` | `S[r] − S[l−1]`, lekin `l = 0` pe sirf `S[r]` |
| Special case | koi nahi | `l = 0` alag handle karna padta hai |
| Extra space | O(n) | O(1), agar input array hi overwrite kar do |

Size n + 1 wale array mein `P[0] = 0` ek **sentinel** hai. Woh empty prefix ko represent karta hai, aur isi ki wajah se `l = 0` wala case bina if-else ke formula mein fit ho jaata hai. Yahi `P[0] = 0` aage HashMap pattern mein `map.put(0, 1)` ban ke wapas aayega, isliye isko dhyaan se yaad rakhna.

In-place version (`nums[i] += nums[i−1]`) space bachata hai, lekin input destroy ho jaata hai. Interview mein bina bataye input modify karna red flag ho sakta hai. Karna hai toh interviewer ko ek line mein bata do.

::: warn
Off-by-one ke classic traps:
- n + 1 convention mein `P[r] − P[l]` likh dena. Ye `nums[l..r−1]` ka sum hai, last element chhoot gaya.
- Problem ke indices **1-indexed** hon (jaise flights `1..n`) aur tumhara array 0-indexed ho. Shuru mein hi decide karo ki shift kahan karoge, aur ek comment likh do.
- `for (i = 1; i <= n; i++) P[i] = P[i−1] + nums[i−1]` aur `for (i = 0; i < n; i++) P[i+1] = P[i] + nums[i]` dono sahi hain. Galti tab hoti hai jab dono ka aadha-aadha mix ho jaaye. Ek style chuno aur usi pe tike raho.
:::

## Left sum vs right sum: array ki bhi zaroorat nahi

Kai questions mein har index `i` pe "left ka sum" aur "right ka sum" compare karna hota hai (pivot index, array ko do hisson mein todna). Yahan poora prefix array bhi nahi chahiye. Pehle `total` nikaal lo, phir ek pass mein running `leftSum` chalao:

`rightSum = total − leftSum − nums[i]`

Bas do variables, O(1) space. Product of Array Except Self mein suffix ke liye alag backward pass lagta tha, kyunki multiplication ka "undo" (division) allowed nahi tha. Addition ka undo (subtraction) free hai, isliye yahan suffix seedha `total` se nikal aata hai.

## Prefix sum + HashMap: "subarray with sum k" ka master pattern

Ye is topic ka sabse important section hai. Ye pattern interviews mein bahut aata hai, kabhi seedha, kabhi bhes badal ke.

Sawaal: kitne contiguous subarrays (ya sabse lamba kaunsa) hain jinka sum exactly `k` hai? Brute force mein har `(l, r)` pair check karo: prefix se har sum O(1) mein mil jaata hai, phir bhi pairs n² hain, toh O(n²).

Ab formula ko ulta karke dekho:

```text
sum(l..r)       = k
P[r+1] - P[l]   = k
P[l]            = P[r+1] - k
```

Matlab: jab tum index `r` pe ho aur current prefix `cur = P[r+1]` hai, toh har woh purana prefix jiski value `cur − k` thi, ek valid subarray ka starting point hai. Sawaal ban gaya: **"Ab tak kitne prefixes ki value `cur − k` thi?"**

Ye bilkul [Two Sum](#/topic/dsa-02?q=two-sum) wala complement lookup hai. Two Sum mein poochte the "kya `target − x` pehle dekha?". Yahan poochte hain "kitni baar `cur − k` pehle dekha?". HashMap mein `prefix value → kitni baar dekha` store karo, aur ek hi pass mein kaam khatam: O(n) time, O(n) space.

```java
int[] nums = {1, -1, 1};
int k = 1;
Map<Integer, Integer> seen = new HashMap<>();
seen.put(0, 1);                                // the empty prefix P[0] = 0
int cur = 0, count = 0;
for (int x : nums) {
    cur += x;                                  // cur = P[r+1]
    count += seen.getOrDefault(cur - k, 0);    // 1) how many earlier prefixes equal cur - k?
    seen.merge(cur, 1, Integer::sum);          // 2) only then record the current prefix
}
// count == 3
```

### `map.put(0, 1)` kyun?

Ye seed sabse zyada bhoola jaata hai. `P[0] = 0` yaad karo, yaani empty prefix. Jo subarray **index 0 se shuru** hota hai, uska sum `P[r+1] − P[0] = cur − 0` hai. Usko count karne ke liye map mein prefix `0` pehle se baitha hona chahiye, warna woh kabhi match hi nahi hoga.

Example: `nums = [3], k = 3`. `cur = 3`, dhoondo `cur − k = 0`. Seed hai toh count 1 (sahi). Seed nahi hai toh 0 (galat).

### Check pehle, insert baad mein

Order ulta kar diya (pehle `cur` daala, phir `cur − k` dhoondha) toh `k = 0` pe current prefix khud se match ho jaayega. Yaani ek **empty subarray** count ho jaayega. Two Sum wala hi rule hai: element khud ke saath pair nahi banna chahiye.

### Negative numbers: yahan sliding window kyun fail hota hai

Aage [Sliding Window](#/topic/dsa-05) (topic 5) padhoge, jo "sum = k" ya "sum ≤ k" type questions O(1) space mein karta hai. Lekin uski ek shart hai: **saare numbers non-negative hon**. Sliding window decide karta hai "sum zyada ho gaya toh left se element nikalo (sum ghatega)", aur "sum kam hai toh right badhao (sum badhega)". Ye greedy decision tabhi sahi hai jab window badhane se sum badhe aur sikodne se ghate, yaani sum **monotonic** ho.

Negative aate hi ye toot jaata hai. `nums = [5, -3, 1], k = 3` lo. Window `[5]` ka sum 5 > 3 hai, toh window bolega "left se nikalo", aur 5 chala gaya. Lekin sahi answer `[5, -3, 1]` tha (5 − 3 + 1 = 3): aage wala −3 sum ko wapas neeche le aata. Window ne 5 ko jaldi phenk diya, aur answer kabhi nahi mila.

Prefix sum + HashMap ko sign se koi farak nahi padta, kyunki woh koi greedy decision leta hi nahi. Bas algebra (`P[l] = cur − k`) aur ek lookup. Isliye negatives allowed hon toh yahi pattern lo.

::: interview
Common follow-up: "Agar saare numbers positive hon toh?" Jawab: tab sliding window bhi chalega, aur woh O(1) extra space mein karta hai. Negatives allowed hain toh prefix sum + HashMap, O(n) time aur O(n) space. Ye distinction tum khud bol do, toh interviewer ko pata chal jaata hai ki tum pattern ki shart samajhte ho, sirf ratta nahi maara.
:::

## Count map vs first-index map: count, longest, shortest

HashMap mein **value kya store karni hai**, ye question ka last hissa decide karta hai:

| Question poochta hai | Map mein value | Seed | Update rule |
|---|---|---|---|
| **Kitne** subarrays (count) | prefix kitni baar dekha | `put(0, 1)` | har baar `merge(cur, 1, Integer::sum)` |
| **Sabse lamba** subarray | prefix pehli baar kis index pe dekha | `put(0, -1)` | sirf pehli baar: `putIfAbsent(cur, i)` |
| **Sabse chhota** subarray | prefix aakhri baar kis index pe dekha | `put(0, -1)` | har baar overwrite: `put(cur, i)` |

Logic simple hai. Agar matching prefix index `j` pe tha, toh subarray `j+1 .. i` hai aur uski length `i − j`. Length **maximum** chahiye toh `j` jitna purana (chhota) ho utna achha, isliye first index rakho aur kabhi overwrite mat karo. Length **minimum** chahiye toh `j` jitna naya ho utna achha, isliye har baar overwrite karo.

Seed mein `−1` kyun? Empty prefix "index −1 pe khatam hota hai", yaani index 0 se bhi pehle. Tab index 0 se `i` tak wale subarray ki length `i − (−1) = i + 1` aati hai, jo bilkul sahi hai.

::: warn
Longest wale questions ka sabse common bug: har step pe `map.put(cur, i)` kar dena. First index overwrite ho jaata hai aur longest ki jagah chhota answer aata hai. Pehle lookup karo, aur sirf tab daalo jab key pehle se na ho.
:::

## Modulo variants: "sum k se divisible ho"

Jab question bole "subarray ka sum k se divisible ho" (ya "k ka multiple ho"), toh:

`(P[r+1] − P[l]) % k == 0` tabhi hota hai jab `P[r+1] % k == P[l] % k`

Yaani **do prefixes ka remainder same hai toh unke beech wala subarray k se divisible hai**. Ab map mein prefix sum ki jagah **remainder** store karo. Count chahiye toh `remainder → count`. "Kam se kam length 2 wala subarray exist karta hai kya?" jaisa sawaal ho toh `remainder → first index`. Aur remainders sirf `0..k−1` ho sakte hain, toh HashMap ki jagah seedha `int[k]` bhi chal jaata hai.

Bonus: poora prefix sum rakhne ki zaroorat bhi nahi. Running remainder rakho (`mod = (mod + x) % k`), toh number kabhi bada hi nahi hota aur overflow ka darr kam ho jaata hai.

### Java ka negative `%` trap

Java mein `%` ka result **dividend ka sign** leta hai:

```java
System.out.println(-7 % 3);                 // -1, not 2
System.out.println(((-7 % 3) + 3) % 3);     // 2  <- normalized into [0, k-1]
System.out.println(Math.floorMod(-7, 3));   // 2  <- the same thing, built in
```

Maths mein −1 aur 2 ek hi remainder class hain (−7 = 3 × (−3) + 2), lekin HashMap ke liye `-1` aur `2` alag keys hain. Array mein negatives hon aur tumne normalize nahi kiya, toh do prefixes jinka remainder asal mein same hai, alag buckets mein chale jaayenge aur count kam aayega. `int[k]` use kar rahe ho toh aur bura: `count[-1]` pe seedha `ArrayIndexOutOfBoundsException`.

Fix hamesha ek line ka hai: `((x % k) + k) % k` ya `Math.floorMod(x, k)`.

::: tip
Interview mein code likhte waqt bol do "Java mein negative mod normalize kar raha hoon". Ye chhoti si line dikhati hai ki tumhe language ke edge cases pata hain. Python mein `-7 % 3` sach mein 2 deta hai, isliye online Python solutions dekh ke Java mein port karne wale yahin fasate hain.
:::

## Balance trick: 0 ko −1 bana do

Kuch questions mein sum hota hi nahi, "barabar count" hota hai. Jaise: "sabse lamba subarray jismein 0s aur 1s barabar hon". Trick: **har 0 ko −1 maan lo**. Ab "0s aur 1s barabar" ka matlab hai "sum = 0", aur ye ban gaya "longest subarray with sum 0", yaani first-index map wala pattern with `k = 0`.

Is transform ko ek general tool samjho. Original array pe pattern seedha na dikhe, toh har element ko ek chhoti value mein map karke dekho:

- "X aur Y ki count barabar" → X = +1, Y = −1, phir sum = 0 dhoondo.
- "X ki count Y se zyada" → X = +1, Y = −1, phir sum > 0.
- "Exactly k odd numbers wale subarrays" → odd = 1, even = 0, phir count of sum = k.
- "Range mein kitne words vowel se shuru hote hain" → 1/0, phir prefix count.

Prefix sum ko is baat se koi matlab nahi ki numbers kahan se aaye. Usko bas jodne layak kuch chahiye.

## Prefix counts aur prefix XOR

**Prefix count**: har query poochti hai "range `[l, r]` mein kitne elements ek condition satisfy karte hain". Condition ko 1/0 mein badlo aur uska prefix sum bana lo: `cnt[i+1] = cnt[i] + (cond(a[i]) ? 1 : 0)`. Har query `cnt[r+1] − cnt[l]`. Alag-alag categories hon (jaise 26 letters), toh har category ka apna prefix array, `int[26][n + 1]`, aur query O(26).

**Prefix XOR**: XOR ki do properties yaad rakho: `x ^ x = 0` aur `x ^ 0 = x`. `px[i+1] = px[i] ^ a[i]` banao, aur:

`xor(l..r) = px[r+1] ^ px[l]`

Common hissa (0..l−1) dono mein hai, toh XOR karte hi khud se cancel hoke 0 ho jaata hai, bilkul subtraction ki tarah. XOR apna inverse khud hai.

::: note
Prefix trick kis operation pe chalta hai? Jiska **inverse** ho: sum (inverse subtraction), XOR (inverse XOR khud), count (subtraction). **Max/min pe nahi chalta**: `max(0..r)` aur `max(0..l−1)` se `max(l..r)` nahi nikal sakte, kyunki max ko "undo" nahi kar sakte. Range max/min ke liye sparse table ya segment tree chahiye (topic 26). Product bhi risky hai: ek zero aaya toh division se undo nahi kar sakte, aur overflow alag.
:::

## Difference array: range update O(1) mein

Ab ulta problem. Bahut saare updates aate hain, "index `l` se `r` tak har element mein `v` jodo", aur end mein ek baar final array chahiye. Har update pe loop chalaya toh O(n) per update, total O(n × q).

Trick: ek `diff` array (size n + 1) rakho aur har update pe sirf **do jagah** likho:

```text
diff[l]   += v      // from index l onwards, everything gets +v
diff[r+1] -= v      // from index r+1 onwards, cancel it again
```

End mein `diff` ka prefix sum lo, wahi final array hai. Prefix sum chalate waqt `+v` index `l` se aage "behna" shuru hota hai, aur `r+1` pe `−v` usko rok deta hai.

Example: n = 5 (shuru mein sab zero), updates: `[1, 3] += 2` aur `[2, 4] += 3`.

| index | 0 | 1 | 2 | 3 | 4 | 5 (extra) |
|---|---|---|---|---|---|---|
| update 1: `+2` at 1, `−2` at 4 | 0 | +2 | 0 | 0 | −2 | 0 |
| update 2: `+3` at 2, `−3` at 5 | 0 | 0 | +3 | 0 | 0 | −3 |
| diff (dono jod ke) | 0 | 2 | 3 | 0 | −2 | −3 |
| prefix sum of diff = final | 0 | 2 | 5 | 5 | 3 | – |

Check: index 2 aur 3 dono ranges mein hain, toh 2 + 3 = 5. Index 4 sirf doosri range mein hai, toh 3. Sahi.

```java
int n = 5;
int[][] updates = {{1, 3, 2}, {2, 4, 3}};     // {l, r, v}: add v to every index in [l, r]
int[] diff = new int[n + 1];                   // one spare slot, so r + 1 == n is safe
for (int[] u : updates) {
    diff[u[0]] += u[2];
    diff[u[1] + 1] -= u[2];
}
int[] result = new int[n];
int running = 0;
for (int i = 0; i < n; i++) {
    running += diff[i];
    result[i] = running;                       // [0, 2, 5, 5, 3]
}
```

Har update O(1), end mein ek O(n) pass, total O(n + q). Prefix sum aur difference array ek dusre ke ulte hain: prefix sum **range query** fast karta hai, difference array **range update**. Yahi "start pe +1, end ke baad −1" wali soch aage Intervals & Sweep line (topic 15) mein bhi aayegi, jaise "ek waqt pe kitni meetings chal rahi hain".

::: warn
Difference array **offline** hai: pehle saare updates, phir ek baar read. Agar updates aur queries mix hokar aayein ("update karo, ab sum batao, phir update karo"), toh har query pe O(n) ka prefix lagega. Us case mein Fenwick tree ya segment tree chahiye (topic 26).
:::

## 2D prefix sum: inclusion–exclusion

Matrix mein kisi rectangle ka sum baar-baar chahiye? Same idea, ek dimension upar. `P` ka size `(m + 1) × (n + 1)` rakho, aur:

`P[i][j]` = top-left corner `(0, 0)` se `(i−1, j−1)` tak ke rectangle ka sum.

**Build**: `P[i+1][j+1] = mat[i][j] + P[i][j+1] + P[i+1][j] − P[i][j]`

Upar wala rectangle (`P[i][j+1]`) aur left wala rectangle (`P[i+1][j]`) jodo. Dono mein top-left wala hissa (`P[i][j]`) aa gaya, yaani woh do baar jud gaya, toh ek baar ghatao. Phir current cell jodo.

**Query**: rectangle `(r1, c1)` se `(r2, c2)` tak (dono inclusive):

```text
             col c1         col c2
         +--------+----------------+
         |   A    |       B        |
 row r1  +--------+----------------+
         |   C    |     TARGET     |
 row r2  +--------+----------------+

P[r2+1][c2+1] = A + B + C + TARGET     everything from (0, 0)
P[r1][c2+1]   = A + B                  the strip above TARGET
P[r2+1][c1]   = A + C                  the strip left of TARGET
P[r1][c1]     = A                      the corner, removed twice

TARGET = P[r2+1][c2+1] - P[r1][c2+1] - P[r2+1][c1] + P[r1][c1]
```

Upar ki strip ghatayi, left ki strip ghatayi, lekin corner `A` dono strips mein tha, toh woh do baar ghat gaya. Isliye ek baar wapas jodo. Isi ko **inclusion–exclusion** kehte hain. Formula ratne ki zaroorat nahi, ye picture yaad rakho, formula khud ban jaayega. Build O(m × n), har query O(1).

## Overflow: kab `long` lena hai

Prefix sums elements se bahut bade ho jaate hain. Har element `int` mein fit hai, iska matlab ye nahi ki unka sum bhi fit hoga. Rule of thumb: `n × max|nums[i]|` nikaalo. 10^5 × 10^9 = 10^14, jo `int` (lagbhag 2.1 × 10^9) se kahin bada hai, toh `long`.

```java
int[] nums = {1_000_000_000, 1_000_000_000, 1_000_000_000};
long[] prefix = new long[nums.length + 1];
for (int i = 0; i < nums.length; i++) {
    prefix[i + 1] = prefix[i] + nums[i];   // long + int -> long, no overflow
}
// prefix[3] == 3_000_000_000L, which an int cannot hold
```

::: warn
Ek chupa hua bug: `Map<Long, Integer> seen` banaya, lekin lookup ek `int` value se kiya (`seen.get(intCur)`). `int` **`Integer`** mein box hota hai, `Long` mein nahi, aur `Integer.valueOf(5).equals(Long.valueOf(5))` false hai. Lookup hamesha miss hoga, aur compiler kuch nahi bolega, kyunki `get()` ka parameter `Object` hai. Key ka type aur lookup ka type hamesha same rakho: `long cur` rakho toh `cur - k` bhi `long` hi rahega.
:::

Modulo wale questions mein bhi dhyaan do: running remainder `mod` hamesha `k` se chhota hai, lekin `mod + x` khud overflow kar sakta hai agar `k` aur `x` dono 10^9 ke aas-paas hon. Wahan jodne se pehle `long` mein cast karo.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Bahut saari "range `[l, r]` ka sum" queries, array change nahi hota | 1D prefix array (size n + 1), query `P[r+1] − P[l]` |
| Har index pe left sum vs right sum (pivot, split) | `total` + running `leftSum`, `right = total − left − nums[i]` |
| **Count** subarrays with sum = k, negatives allowed | Prefix sum + HashMap `prefix → count`, seed `{0: 1}` |
| **Longest** subarray with sum = k | Prefix sum + HashMap `prefix → first index`, seed `{0: −1}` |
| **Shortest** subarray with a sum/remainder condition | Prefix + HashMap `→ last index` (overwrite) |
| Subarray sum "divisible by k" / "multiple of k" | Same remainder wale prefixes; negatives hon toh `((x % k) + k) % k` |
| "Equal number of 0s and 1s", "X aur Y barabar" | 0 → −1 transform, phir sum = 0 |
| "Exactly k odd (ya 'nice') elements wale subarrays" | odd → 1, even → 0, phir count of sum = k |
| Range mein kitne elements condition satisfy karte hain | Prefix count of a 1/0 array |
| Range XOR queries | Prefix XOR, `px[r+1] ^ px[l]` |
| Bahut saare "range `[l, r]` mein v jodo" updates, end mein ek read | Difference array, phir prefix sum |
| Matrix mein rectangle sum queries | 2D prefix + inclusion–exclusion |
| Sirf positive numbers, sum = / ≤ / ≥ k wala subarray | Sliding window bhi chalega, O(1) space (topic 5) |
| Range max/min queries | Prefix nahi chalega (inverse nahi hai), sparse table / segment tree |
| Updates aur queries mixed | Fenwick tree / segment tree (topic 26) |

::: interview
Prefix sum question explain karne ka flow: (1) brute force bolo, "har (l, r) pair, O(n²)". (2) Formula likho, `sum(l..r) = P[r+1] − P[l]`. (3) Rearrange karo, `P[l] = P[r+1] − k`, "toh mujhe sirf pichhle prefixes ka lookup chahiye, HashMap se O(1)". (4) Seed aur map ki value (count / first index / last index) justify karo. Ye chaar lines whiteboard pe aa gayi, toh code apne aap follow ho jaata hai.
:::

::: tutorial range-sum-query-immutable
#### Problem (apne words mein)
Ek integer array `nums` ek baar milta hai, uske baad bahut saari queries aati hain: `sumRange(left, right)` matlab `nums[left]` se `nums[right]` tak (dono inclusive) ka sum. Array kabhi change nahi hota. Ek class `NumArray` banani hai: constructor array leta hai, aur `sumRange` har query ka answer deta hai.

Example: `nums = [4, -1, 2, 7, -3]` → `sumRange(1, 3)` = 8, `sumRange(0, 4)` = 9, `sumRange(2, 2)` = 2.

#### Brute force
Har `sumRange` call pe `left` se `right` tak loop chalao. Ek query O(n), q queries pe O(n × q). n aur q dono 10^4 ke aas-paas hon toh 10^8 operations, aur interviewer ka poora point hi "bahut saari queries" hai.

Doosra extreme: saare `(l, r)` pairs ka answer pehle se ek 2D table mein rakh lo. Query O(1) ho jaayegi, lekin build O(n²) time aur O(n²) space. n = 10^4 pe 10^8 entries, memory khatam.

#### Optimal intuition
Pattern: **1D prefix sum**. Constructor mein ek baar `prefix` array (size n + 1) banao, jahan `prefix[i]` = pehle `i` elements ka sum aur `prefix[0] = 0`. Phir:

`sumRange(l, r) = prefix[r+1] − prefix[l]`

`prefix[r+1]` mein 0..r ka sum hai, `prefix[l]` mein 0..l−1 ka. Ghatao, toh sirf l..r bachta hai. Humne kaam ko query time se build time pe shift kar diya: O(n) ek baar, phir har query O(1). Question mein "Immutable" word hi hint hai: array badalta nahi, toh precomputed answer kabhi purana (stale) nahi hoga.

#### Dry run
`nums = [4, -1, 2, 7, -3]`

Build:

| i | nums[i] | prefix[i+1] = prefix[i] + nums[i] |
|---|---|---|
| – | – | prefix[0] = 0 |
| 0 | 4 | 0 + 4 = 4 |
| 1 | −1 | 4 − 1 = 3 |
| 2 | 2 | 3 + 2 = 5 |
| 3 | 7 | 5 + 7 = 12 |
| 4 | −3 | 12 − 3 = 9 |

`prefix = [0, 4, 3, 5, 12, 9]`

Queries:

| Query | Formula | Result | Check |
|---|---|---|---|
| sumRange(1, 3) | prefix[4] − prefix[1] = 12 − 4 | 8 | −1 + 2 + 7 = 8 |
| sumRange(0, 4) | prefix[5] − prefix[0] = 9 − 0 | 9 | poora array |
| sumRange(2, 2) | prefix[3] − prefix[2] = 5 − 3 | 2 | sirf nums[2] |

#### Java code
```java
class NumArray {
    private final int[] prefix; // prefix[i] = sum of nums[0..i-1], prefix[0] = 0

    public NumArray(int[] nums) {
        prefix = new int[nums.length + 1];
        for (int i = 0; i < nums.length; i++) {
            prefix[i + 1] = prefix[i] + nums[i];
        }
    }

    public int sumRange(int left, int right) {
        return prefix[right + 1] - prefix[left]; // sum of nums[left..right]
    }
}
```

#### Complexity
Time: O(n) constructor mein (ek pass), O(1) har `sumRange` mein (sirf do array reads). Space: O(n) — size n + 1 ka prefix array.

#### Common mistakes
- `sumRange` ke andar hi loop chala dena. Tab precompute ka koi fayda nahi.
- `prefix[right] − prefix[left]` likhna, jisse `nums[right]` chhoot jaata hai. Ya inclusive convention mein `left = 0` pe `prefix[left − 1]`, yaani index −1 aur exception.
- Constructor mein `int[] prefix = new int[...]` likh dena. Ye ek naya local variable hai jo field ko shadow karta hai, field null hi rehti hai aur `sumRange` pe NullPointerException. (Field `final` ho toh compiler yahin pakad leta hai, ek aur wajah `final` lagane ki.)
- Constraints na padhna. Yahan values chhoti hain toh `int` theek hai, lekin values 10^9 tak hon toh `long[]` chahiye.
:::

::: tutorial find-pivot-index
#### Problem (apne words mein)
Integer array `nums` mein woh **sabse left wala index** `i` dhoondo jahan `i` ke left wale saare elements ka sum, `i` ke right wale saare elements ke sum ke barabar ho. `nums[i]` khud kisi side mein nahi gina jaata, aur kinare pe khaali side ka sum 0 maana jaata hai. Aisa index na mile toh −1.

Example: `[2, 3, -1, 8, 4]` → 3 (left: 2 + 3 − 1 = 4, right: 4). `[1, 2, 3]` → −1. `[0, 5, -5]` → 0 (left khaali = 0, right 5 − 5 = 0).

#### Brute force
Har index `i` pe left ka sum aur right ka sum do alag loops se nikaalo aur compare karo. Har index pe O(n) kaam, toh total O(n²).

#### Optimal intuition
Pattern: **Left sum vs right sum** (prefix sum ka O(1)-space roop). Ek pass mein `total` nikaal lo. Phir left se chalte hue running `leftSum` rakho. Index `i` pe:

`rightSum = total − leftSum − nums[i]`

`leftSum == rightSum` hai toh mil gaya. Nahi toh `leftSum += nums[i]` karo aur aage badho. Prefix array banane ki bhi zaroorat nahi, kyunki har index pe sirf "ab tak ka sum" chahiye, jo ek variable mein aa jaata hai.

Pehla match milte hi return karo. Left se chal rahe ho, toh pehla match apne aap leftmost hai. Negative numbers se bhi koi dikkat nahi, kyunki har index check ho raha hai, koi greedy decision nahi liya ja raha.

#### Dry run
`nums = [2, 3, -1, 8, 4]`, total = 16

| i | nums[i] | leftSum | rightSum = 16 − leftSum − nums[i] | equal? |
|---|---|---|---|---|
| 0 | 2 | 0 | 14 | nahi |
| 1 | 3 | 2 | 11 | nahi |
| 2 | −1 | 5 | 12 | nahi |
| 3 | 8 | 4 | 4 | **haan** → return 3 |

Dhyaan do, index 2 pe leftSum 5 tha aur index 3 pe 4 ho gaya, kyunki −1 juda. Running sum ka upar-neeche hona bilkul normal hai.

#### Java code
```java
class Solution {
    public int pivotIndex(int[] nums) {
        int total = 0;
        for (int x : nums) total += x;

        int leftSum = 0;
        for (int i = 0; i < nums.length; i++) {
            int rightSum = total - leftSum - nums[i]; // everything after index i
            if (leftSum == rightSum) return i;        // first match = leftmost pivot
            leftSum += nums[i];                       // update AFTER the comparison
        }
        return -1;
    }
}
```

#### Complexity
Time: O(n) — do linear passes (total, phir scan). Space: O(1) — sirf do variables.

#### Common mistakes
- `nums[i]` ko left ya right sum mein shamil kar dena. Pivot element khud kisi side mein nahi hota.
- `leftSum += nums[i]` ko comparison se **pehle** likh dena. Ab har index pe pivot khud left mein gina jaata hai.
- Last match return kar dena (poora loop chala ke). Question leftmost maangta hai, pehla match milte hi return karo.
- Index 0 aur last index ke liye alag if-else likhna. Formula unhe apne aap handle karta hai: index 0 pe `leftSum = 0`, last index pe `rightSum = 0`.
:::

::: tutorial subarray-sum-equals-k
#### Problem (apne words mein)
Integer array `nums` (negative numbers bhi ho sakte hain) aur ek integer `k` diya hai. Batao kitne **contiguous, non-empty subarrays** aise hain jinka sum exactly `k` hai.

Example: `nums = [2, 1, 3], k = 3` → 2 (`[2, 1]` aur `[3]`). `nums = [1, -1, 1], k = 1` → 3 (`[1]`, `[1, -1, 1]`, aur last wala `[1]`).

#### Brute force
Har start `l` fix karo, `r` ko aage badhate hue running sum rakho, aur jab bhi sum == k ho, count++. O(n²) time, O(1) space. (Teen loops wala naive version O(n³) hai; running sum se ek loop bach jaata hai.) n = 2 × 10^4 pe lagbhag 2 × 10^8 steps. Interviewer O(n) chahta hai.

Sliding window? Nahi chalega. Negatives hain, toh window ka sum monotonic nahi rehta (concept section mein `[5, -3, 1]` wala example dekho).

#### Optimal intuition
Pattern: **Prefix sum + HashMap count**.

`sum(l..r) = P[r+1] − P[l] = k`, yaani `P[l] = P[r+1] − k`.

Index `r` pe current prefix `cur` hai. Jitne purane prefixes ki value `cur − k` thi, utne hi subarrays index `r` pe khatam hote hain jinka sum k hai. Toh HashMap mein `prefix value → kitni baar dekha` rakho, aur har step pe `count += map[cur − k]`. Ye Two Sum ka complement lookup hai, bas prefix sums pe.

Teen details se poora solution banta hai:
1. **Seed `{0: 1}`**: empty prefix, taaki index 0 se shuru hone wale subarrays bhi gine jaayein.
2. **Pehle lookup, phir apna prefix daalo**: warna `k = 0` pe empty subarray bhi gina jaayega.
3. **Count map, sirf "dekha ya nahi" nahi**: same prefix value kai baar aa sakti hai (negatives ya zeros ki wajah se), aur har occurrence ek alag subarray deta hai.

#### Dry run
`nums = [1, -1, 1], k = 1`

| i | nums[i] | cur | cur − k | map[cur − k] | count | map (step ke baad) |
|---|---|---|---|---|---|---|
| – | – | 0 | – | – | 0 | {0:1} |
| 0 | 1 | 1 | 0 | 1 | 1 | {0:1, 1:1} |
| 1 | −1 | 0 | −1 | 0 | 1 | {0:2, 1:1} |
| 2 | 1 | 1 | 0 | 2 | 3 | {0:2, 1:2} |

Answer 3. Last row samjho: `map[0] = 2` ka matlab do purane prefixes ki value 0 thi (empty prefix, aur index 1 ke baad wala prefix). Isliye do subarrays index 2 pe khatam hote hain: `[1, -1, 1]` (empty prefix se) aur akela `[1]` (index 1 wale prefix ke baad se). Plus index 0 wala `[1]`. Total 3.

#### Java code
```java
class Solution {
    public int subarraySum(int[] nums, int k) {
        Map<Integer, Integer> seen = new HashMap<>(); // prefix sum -> how many times seen so far
        seen.put(0, 1);                               // empty prefix: lets a subarray start at index 0
        int cur = 0, count = 0;
        for (int x : nums) {
            cur += x;
            count += seen.getOrDefault(cur - k, 0);   // earlier prefixes P with cur - P == k
            seen.merge(cur, 1, Integer::sum);         // record AFTER the lookup
        }
        return count;
    }
}
```

Is problem ke constraints mein `|cur| ≤ 2 × 10^4 × 1000 = 2 × 10^7`, toh `int` safe hai. Badi values hon toh `long cur` aur `Map<Long, Integer>` lo.

#### Complexity
Time: O(n) — ek pass, har step pe average O(1) HashMap operations. Space: O(n) — worst case har prefix alag, toh n + 1 entries.

#### Common mistakes
- `seen.put(0, 1)` bhool jaana. `[3], k = 3` pe answer 0 aa jaata hai.
- Lookup se pehle current prefix insert kar dena. `k = 0` pe har index pe ek extra (empty) subarray gina jaata hai.
- Count ki jagah HashSet ya first index store karna. `[0, 0, 0], k = 0` ka answer 6 hai, set wala approach kam batayega.
- Sliding window lagana. Negatives pe chupchaap galat answer deta hai.
:::

::: tutorial contiguous-array
#### Problem (apne words mein)
Ek binary array diya hai (sirf 0 aur 1). Sabse lambe contiguous subarray ki length batao jismein 0s aur 1s ki count barabar ho. Aisa koi subarray na ho toh 0.

Example: `[0, 1, 1, 0, 1, 1]` → 4 (`[0, 1, 1, 0]`). `[1, 1, 1]` → 0.

#### Brute force
Har start `l` se `r` badhate hue zeros aur ones ki running count rakho; barabar hon toh length update karo. O(n²) time. n = 10^5 pe 10^10 steps, TLE.

#### Optimal intuition
Pattern: **Balance transform (0 → −1) + prefix sum + first-index map**.

Har 0 ko −1 maan lo. Ab "0s aur 1s barabar" ka matlab hai "subarray ka sum 0". Running sum ko `balance` bolte hain: 1 pe +1, 0 pe −1.

Subarray `j+1 .. i` ka sum 0 tab hai jab index `j` ke baad wala balance aur index `i` ke baad wala balance same ho. Sabse lamba chahiye, toh har balance value ka **pehla** index yaad rakho. Wahi balance dobara mile toh `i − firstIndex[balance]` ek candidate length hai. Pehla index isliye kyunki woh sabse door hai, toh length sabse zyada.

Seed `{0: −1}`: shuru mein kuch nahi liya, balance 0 hai, "index −1 pe". Isse shuru se start hone wale subarrays ki length sahi aati hai, jaise `[0, 1]` ke liye `1 − (−1) = 2`.

Optimization: balance hamesha `[−n, n]` mein rehta hai, toh HashMap ki jagah `int[2n + 1]` (offset n ke saath, −2 se "not seen" mark karke) bhi use kar sakte ho. Boxing nahi, aur kaafi fast.

#### Dry run
`nums = [0, 1, 1, 0, 1, 1]`

| i | nums[i] | balance | pehle dekha? | length | best | firstIndex (step ke baad) |
|---|---|---|---|---|---|---|
| – | – | 0 | – | – | 0 | {0:−1} |
| 0 | 0 | −1 | nahi | – | 0 | {0:−1, −1:0} |
| 1 | 1 | 0 | haan, −1 pe | 1 − (−1) = 2 | 2 | same |
| 2 | 1 | 1 | nahi | – | 2 | {0:−1, −1:0, 1:2} |
| 3 | 0 | 0 | haan, −1 pe | 3 − (−1) = 4 | 4 | same |
| 4 | 1 | 1 | haan, 2 pe | 4 − 2 = 2 | 4 | same |
| 5 | 1 | 2 | nahi | – | 4 | {0:−1, −1:0, 1:2, 2:5} |

Answer 4 (index 0..3, `[0, 1, 1, 0]`). Index 4 pe balance 1 dobara mila, lekin first index 2 hi raha (overwrite nahi kiya), isliye wahan length sirf 2 bani.

#### Java code
```java
class Solution {
    public int findMaxLength(int[] nums) {
        Map<Integer, Integer> firstIndex = new HashMap<>(); // balance -> first index where it appeared
        firstIndex.put(0, -1);                              // balance 0 "before" index 0
        int balance = 0, best = 0;
        for (int i = 0; i < nums.length; i++) {
            balance += nums[i] == 1 ? 1 : -1;               // treat 0 as -1
            Integer first = firstIndex.get(balance);
            if (first != null) {
                best = Math.max(best, i - first);           // subarray first+1 .. i has sum 0
            } else {
                firstIndex.put(balance, i);                 // store only the FIRST occurrence
            }
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — ek pass, HashMap operations average O(1). Space: O(n) — n + 1 prefix positions hain, toh map mein zyada se zyada n + 1 entries.

#### Common mistakes
- Har baar `put(balance, i)` karke first index overwrite kar dena. Longest ki jagah chhote subarrays milte hain.
- Seed `{0: 0}` dena ya seed hi bhool jaana. `[0, 1]` pe answer 0 ya 1 aa jaata hai, jabki sahi 2 hai.
- 0 ko −1 kiye bina sochna "sum = length / 2" dhoondhte hain. Length pehle se pata nahi hai, toh ye lookup ban hi nahi paata.
- Length `i − first + 1` likhna. Subarray `first + 1 .. i` hai, toh length `i − first`.
:::

::: tutorial range-sum-query-2d-immutable
#### Problem (apne words mein)
Ek 2D integer matrix ek baar milti hai, phir bahut saari queries: `sumRegion(row1, col1, row2, col2)` matlab us rectangle ka sum jiska top-left corner `(row1, col1)` aur bottom-right corner `(row2, col2)` hai (dono inclusive). Matrix kabhi nahi badalti, aur har query O(1) mein chahiye. Class ka naam `NumMatrix`.

Example (3 × 3):
```text
1 2 3
4 5 6
7 8 9
```
`sumRegion(1, 1, 2, 2)` → 5 + 6 + 8 + 9 = 28. `sumRegion(0, 0, 0, 2)` → 6.

#### Brute force
Har query pe rectangle ke saare cells jodo: O(m × n) per query. Thoda better: har row ka alag 1D prefix bana lo, phir query mein har row se O(1) range sum lo, total O(m) per query. Kaam chalta hai, lekin O(1) query ke liye 2D soch chahiye.

#### Optimal intuition
Pattern: **2D prefix sum + inclusion–exclusion**. `P[i][j]` = `(0, 0)` se `(i−1, j−1)` tak ke rectangle ka sum. Size `(m + 1) × (n + 1)` rakho: extra zero row aur zero column ki wajah se edges pe koi if-else nahi lagta, bilkul 1D wale `P[0] = 0` jaisa.

**Build**: `P[i+1][j+1] = mat[i][j] + P[i][j+1] + P[i+1][j] − P[i][j]`. Upar wala rectangle + left wala rectangle; dono mein overlap (top-left) do baar aaya, toh ek baar ghatao; phir current cell jodo.

**Query**: `P[r2+1][c2+1] − P[r1][c2+1] − P[r2+1][c1] + P[r1][c1]`. Poora bada rectangle, minus upar ki strip, minus left ki strip, plus corner (jo do baar ghat gaya tha). Concept section wali A/B/C/TARGET picture yaad karo.

#### Dry run
Upar wali matrix ka `P` (4 × 4):

| | j=0 | j=1 | j=2 | j=3 |
|---|---|---|---|---|
| i=0 | 0 | 0 | 0 | 0 |
| i=1 | 0 | 1 | 3 | 6 |
| i=2 | 0 | 5 | 12 | 21 |
| i=3 | 0 | 12 | 27 | 45 |

Ek cell ka build: `P[2][2] = mat[1][1] + P[1][2] + P[2][1] − P[1][1] = 5 + 3 + 5 − 1 = 12` (aur sach mein 1 + 2 + 4 + 5 = 12).

Query `sumRegion(1, 1, 2, 2)`:

| Term | Value | Kya represent karta hai |
|---|---|---|
| P[3][3] | 45 | poori matrix |
| − P[1][3] | − 6 | row 0 (upar ki strip) |
| − P[3][1] | − 12 | column 0 (left ki strip) |
| + P[1][1] | + 1 | cell (0, 0), jo do baar ghat gaya |
| **Total** | **28** | 5 + 6 + 8 + 9 = 28 |

#### Java code
```java
class NumMatrix {
    private final int[][] prefix; // prefix[i][j] = sum of matrix[0..i-1][0..j-1]

    public NumMatrix(int[][] matrix) {
        int m = matrix.length, n = matrix[0].length;
        prefix = new int[m + 1][n + 1];
        for (int i = 0; i < m; i++) {
            for (int j = 0; j < n; j++) {
                // above + left - overlap (counted twice) + current cell
                prefix[i + 1][j + 1] = matrix[i][j] + prefix[i][j + 1] + prefix[i + 1][j] - prefix[i][j];
            }
        }
    }

    public int sumRegion(int row1, int col1, int row2, int col2) {
        return prefix[row2 + 1][col2 + 1]   // whole block from (0, 0)
                - prefix[row1][col2 + 1]    // strip above
                - prefix[row2 + 1][col1]    // strip on the left
                + prefix[row1][col1];       // corner, subtracted twice
    }
}
```

#### Complexity
Time: O(m × n) build, O(1) har query. Space: O(m × n) — `(m + 1) × (n + 1)` ka prefix.

#### Common mistakes
- Build mein `− P[i][j]` bhool jaana. Top-left area double count ho jaata hai aur saari values galat.
- Query mein `+ P[r1][c1]` bhool jaana, ya inclusive convention (`P[r1−1][c1−1]`) ko n + 1 convention ke saath mix kar dena. `r1 = 0` pe index −1.
- `(m + 1) × (n + 1)` ki jagah `m × n` array banana aur phir edges pe if-else ka jungle.
- Rows aur columns ulte (`P[j][i]`) likh dena. Square matrix pe test pass ho jaate hain, non-square pe ArrayIndexOutOfBounds.
:::

::: quiz
@q Size n + 1 wala prefix array, jahan `P[i]` = `nums[0..i−1]` ka sum aur `P[0] = 0`. `nums[l..r]` (dono inclusive) ka sum kya hoga?
@options
- `P[r] − P[l]`
- `P[r+1] − P[l]`
- `P[r] − P[l−1]`
- `P[r+1] − P[l+1]`
@answer 2
@explain `P[r+1]` mein `nums[0..r]` hai aur `P[l]` mein `nums[0..l−1]`. Ghatane pe sirf `nums[l..r]` bachta hai. `P[r] − P[l]` mein `nums[r]` chhoot jaata hai. Ye n + 1 convention isliye pasand hai kyunki `l = 0` pe bhi koi special case nahi.
:::

::: quiz
@q Subarray Sum Equals K ke prefix + HashMap solution se `map.put(0, 1)` hata diya. Kya hoga?
@options
- Kuch nahi, answer same rahega
- Index 0 se shuru hone wale subarrays count nahi honge
- `k = 0` pe infinite loop
- Negative numbers pe exception aayega
@answer 2
@explain Index 0 se shuru hone wale subarray ka sum `cur − P[0] = cur − 0` hai, toh uske liye map mein prefix 0 pehle se hona chahiye. Seed empty prefix ko represent karta hai. Bina seed ke `[3], k = 3` ka answer 0 aayega, jabki sahi 1 hai.
:::

::: quiz
@q Java mein `System.out.println(-7 % 3);` kya print karega?
@options
- 2
- -1
- 1
- -2
@answer 2
@explain Java mein `%` ka result dividend (yahan −7) ka sign leta hai, toh −1. Modulo-based prefix questions mein isko `((x % k) + k) % k` ya `Math.floorMod(x, k)` se `[0, k−1]` mein laao, warna same remainder class ke prefixes alag keys ban jaate hain.
:::

::: quiz
@q "Count subarrays with sum = k" mein array mein negative numbers bhi hain. Sliding window yahan kyun bharosemand nahi hai?
@options
- Kyunki sliding window HashMap use nahi kar sakta
- Kyunki negatives ki wajah se window badhane pe sum ghat bhi sakta hai, toh "kab sikodna hai" ka greedy decision galat ho jaata hai
- Kyunki sliding window sirf strings pe chalta hai
- Kyunki sliding window ki time complexity O(n²) hai
@answer 2
@explain Sliding window maan ke chalta hai ki element jodne se sum badhega aur nikalne se ghatega (monotonic). `[5, -3, 1], k = 3` mein window 5 ko jaldi nikaal deta hai aur `[5, -3, 1]` miss ho jaata hai. Prefix + HashMap mein koi greedy decision nahi, bas `P[l] = cur − k` ka lookup, isliye sign se farak nahi padta.
:::

::: quiz
@q "Longest subarray with sum = k" ke liye HashMap mein kya store karna chahiye?
@options
- prefix sum → kitni baar dekha (count)
- prefix sum → pehli baar kis index pe dekha (kabhi overwrite nahi)
- prefix sum → aakhri baar kis index pe dekha (har baar overwrite)
- prefix sum → boolean
@answer 2
@explain Subarray length `i − j` hai, jahan `j` matching prefix ka index hai. Length maximum chahiye toh `j` jitna purana ho utna achha, isliye first index, seed `{0: −1}`. Shortest ke liye ulta: last index rakho. Count ke liye frequency.
:::

::: quiz
@q Difference array mein "range `[l, r]` ke har element mein `v` jodo" wala update kaise karte hain (`diff` ka size n + 1 hai)?
@options
- `diff[l] += v; diff[r] -= v;`
- `diff[l] += v; diff[r + 1] -= v;`
- `diff[l - 1] += v; diff[r] -= v;`
- `diff[l] += v; diff[r + 1] += v;`
@answer 2
@explain Prefix sum lene pe `+v` index `l` se aage behta hai aur `r + 1` pe `−v` usko rok deta hai, toh sirf `[l, r]` mein `v` judta hai. `diff[r] -= v` likhoge toh index `r` chhoot jaayega. Size n + 1 isliye ki `r = n − 1` pe `r + 1` out of bounds na ho.
:::

::: quiz
@q 2D prefix `P` ka size `(m + 1) × (n + 1)` hai, `P[i][j]` = `(0, 0)` se `(i−1, j−1)` tak ka sum. Rectangle `(r1, c1)` se `(r2, c2)` (inclusive) ka sum kya hai?
@options
- `P[r2][c2] − P[r1][c2] − P[r2][c1] + P[r1][c1]`
- `P[r2+1][c2+1] − P[r1][c2+1] − P[r2+1][c1] + P[r1][c1]`
- `P[r2+1][c2+1] − P[r1][c2+1] − P[r2+1][c1] − P[r1][c1]`
- `P[r2+1][c2+1] − P[r1+1][c1+1]`
@answer 2
@explain Poora block minus upar ki strip minus left ki strip. Corner `P[r1][c1]` dono strips mein tha, toh do baar ghat gaya, isliye ek baar wapas jodna padta hai (inclusion–exclusion). Option 3 mein corner teen baar ghat raha hai.
:::

::: quiz
@q Array mein positive aur negative dono numbers hain. Poocha hai: "kitne subarrays ka sum 7 ka multiple hai?" Sabse natural approach kaunsa hai?
@options
- Sliding window with two pointers
- Sort karke two pointers
- Prefix sum ka remainder (normalized) + count of each remainder
- 2D prefix sum
@answer 3
@explain Do prefixes ka remainder same ho toh unke beech ka subarray 7 se divisible hai. Har remainder ki frequency rakho (`int[7]`, seed `count[0] = 1`). Negatives ki wajah se `((x % 7) + 7) % 7` zaroori hai. Sort karna subarray (contiguous) structure tod deta hai.
:::

::: quiz
@q Neeche ka code kya print karega?
```java
Map<Long, Integer> seen = new HashMap<>();
seen.put(5L, 1);
int cur = 5;
System.out.println(seen.getOrDefault(cur, 0));
```
@options
- 1
- 0
- Compile error
- ClassCastException
@answer 2
@explain `getOrDefault(Object, V)` ka key parameter `Object` hai, toh code compile ho jaata hai. `int cur` box hoke `Integer` banta hai, aur `Integer.valueOf(5).equals(5L)` false hai, toh key match nahi hoti aur default 0 aata hai. Prefix sums `long` mein rakho toh lookup bhi `long` se karo.
:::

::: quiz
@q Kis operation ke liye range answer `f(l..r)` ko do prefix values se O(1) mein **nahi** nikaal sakte?
@options
- Sum
- XOR
- Maximum
- Even numbers ki count
@answer 3
@explain Prefix trick ko ek inverse operation chahiye jo common prefix ko "undo" kare: sum aur count ke liye subtraction, XOR ke liye XOR khud. Max ka koi inverse nahi hai: `max(0..r)` aur `max(0..l−1)` se `max(l..r)` pata nahi chalta. Range max ke liye sparse table ya segment tree.
:::


<!-- ===== Practice set (hint + approach) ===== -->

::: practice running-sum-of-1d-array
@hint
Har position pe "shuru se ab tak ka total" chahiye. Pichhle index ka answer already ban chuka hai, usko reuse kar sakte ho?
@approach
Ye prefix sum ki definition hi hai (inclusive version, `S[i]` = `nums[0..i]`). Index 1 se chalo aur `nums[i] += nums[i − 1]` karo; `nums[i − 1]` mein already pichhla running sum hai. In-place karne se input badal jaata hai, interview mein ye bata do (ya naya array banao).

Time: O(n). Space: O(1) extra (in-place).

```java
class Solution {
    public int[] runningSum(int[] nums) {
        for (int i = 1; i < nums.length; i++) {
            nums[i] += nums[i - 1]; // nums[i-1] already holds the sum of nums[0..i-1]
        }
        return nums;
    }
}
```
:::

::: practice subarray-sums-divisible-by-k
@hint
Do prefix sums ka difference k se divisible kab hota hai? Unke remainders ke baare mein socho. Aur array mein negative numbers bhi hain, Java ka `%` yaad hai?
@approach
`sum(l..r) % k == 0` tab hota hai jab `P[r+1] % k == P[l] % k`. Toh har remainder kitni baar aaya, gino. Remainders `0..k−1` hain, toh `int[k]` kaafi hai, seed `count[0] = 1` (empty prefix). Har element pe running remainder update karo, `count[rem]` answer mein jodo (itne purane prefixes isi remainder ke the), phir `count[rem]++`. Negative numbers ki wajah se remainder normalize karna zaroori hai: `((x % k) + k) % k`, warna `count[-3]` pe exception.

Time: O(n). Space: O(k).

```java
class Solution {
    public int subarraysDivByK(int[] nums, int k) {
        int[] count = new int[k]; // count[r] = prefixes seen so far with remainder r
        count[0] = 1;             // the empty prefix
        int rem = 0, result = 0;
        for (int x : nums) {
            rem = ((rem + x) % k + k) % k; // keep it in [0, k-1] even for negative x
            result += count[rem];
            count[rem]++;
        }
        return result;
    }
}
```
:::

::: practice continuous-subarray-sum
@hint
Remainder wala trick hi hai, lekin ab count nahi chahiye, sirf "exist karta hai ya nahi", aur subarray ki length kam se kam 2 honi chahiye. Map mein value kya rakhoge taaki length check ho sake?
@approach
`remainder → first index` map, seed `{0: −1}`. Har index `i` pe running remainder `mod`. Agar `mod` pehle index `j` pe dekha tha aur `i − j ≥ 2`, toh `true`. **First index kabhi overwrite mat karo**: `[3, 0], k = 3` mein index 0 pe remainder 0 aata hai; overwrite kiya toh seed −1 kho jaata hai aur valid `[3, 0]` miss ho jaata hai. 0 bhi k ka multiple hai, toh `[0, 0]` valid hai. Overflow: is problem mein total sum int mein fit hone ki guarantee hai, phir bhi `mod + nums[i]` ko `long` mein jodna ek sasta safety net hai (ye guarantee na ho aur `k` bada ho toh int overflow ho sakta hai).

Time: O(n). Space: O(min(n, k)).

```java
class Solution {
    public boolean checkSubarraySum(int[] nums, int k) {
        Map<Integer, Integer> firstIndex = new HashMap<>(); // remainder -> first index seen
        firstIndex.put(0, -1);                              // empty prefix
        int mod = 0;
        for (int i = 0; i < nums.length; i++) {
            mod = (int) (((long) mod + nums[i]) % k);       // long add: safe even without the sum guarantee
            Integer first = firstIndex.get(mod);
            if (first == null) firstIndex.put(mod, i);      // keep only the first occurrence
            else if (i - first >= 2) return true;           // subarray first+1 .. i, length >= 2
        }
        return false;
    }
}
```
:::

::: practice corporate-flight-bookings
@hint
Har booking ek poori range `[first, last]` mein same seats jodti hai. Har booking pe range pe loop chalane ki jagah, sirf range ke dono "kinaron" pe kuch likh sakte ho? Flights 1 se numbered hain.
@approach
Difference array. Flights 1-indexed hain, toh 0-indexed mein `diff[first − 1] += seats` aur `diff[last] −= seats` (kyunki `(last − 1) + 1 = last`). `diff` ka size n + 1 rakho taaki `last = n` pe out of bounds na ho. Saari bookings ke baad `diff` ka running sum hi har flight ki total seats hai.

Time: O(n + b), b = bookings. Space: O(n).

```java
class Solution {
    public int[] corpFlightBookings(int[][] bookings, int n) {
        int[] diff = new int[n + 1];         // 0-indexed flights + one spare slot
        for (int[] b : bookings) {
            diff[b[0] - 1] += b[2];          // seats start at flight first
            diff[b[1]] -= b[2];              // and stop after flight last
        }
        int[] answer = new int[n];
        int running = 0;
        for (int i = 0; i < n; i++) {
            running += diff[i];
            answer[i] = running;
        }
        return answer;
    }
}
```
:::

::: practice find-the-highest-altitude
@hint
Safar altitude 0 se shuru hota hai aur har step pe gain judta hai. Har point ki altitude kya hai, shuru se ab tak ke gains ka...?
@approach
Har point ki altitude gains ka prefix sum hai. Running `alt` rakho aur uska maximum. `best` ko 0 se shuru karo, kyunki starting point (altitude 0) bhi ek point hai; saare gains negative hon toh answer 0 hi hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public int largestAltitude(int[] gain) {
        int alt = 0, best = 0;   // the starting point (altitude 0) counts too
        for (int g : gain) {
            alt += g;
            best = Math.max(best, alt);
        }
        return best;
    }
}
```
:::

::: practice matrix-block-sum
@hint
Har cell ke liye ek rectangle ka sum chahiye, jiska center wahi cell hai. Rectangle sum O(1) mein kaise milta hai? Edges pe rectangle matrix ke bahar na nikle, uska kya karoge?
@approach
2D prefix sum (`(m + 1) × (n + 1)`). Har cell `(i, j)` ke liye rectangle ke corners clamp karo: `r1 = max(0, i − k)`, `c1 = max(0, j − k)`, `r2 = min(m − 1, i + k)`, `c2 = min(n − 1, j + k)`. Phir inclusion–exclusion query. Brute force har cell pe (2k + 1)² cells jodta hai, O(m · n · k²).

Time: O(m × n). Space: O(m × n).

```java
class Solution {
    public int[][] matrixBlockSum(int[][] mat, int k) {
        int m = mat.length, n = mat[0].length;
        int[][] p = new int[m + 1][n + 1];
        for (int i = 0; i < m; i++)
            for (int j = 0; j < n; j++)
                p[i + 1][j + 1] = mat[i][j] + p[i][j + 1] + p[i + 1][j] - p[i][j];

        int[][] answer = new int[m][n];
        for (int i = 0; i < m; i++) {
            for (int j = 0; j < n; j++) {
                int r1 = Math.max(0, i - k), c1 = Math.max(0, j - k);          // clamp to the grid
                int r2 = Math.min(m - 1, i + k), c2 = Math.min(n - 1, j + k);
                answer[i][j] = p[r2 + 1][c2 + 1] - p[r1][c2 + 1] - p[r2 + 1][c1] + p[r1][c1];
            }
        }
        return answer;
    }
}
```
:::

::: practice minimum-value-to-get-positive-step-by-step-sum
@hint
`startValue` + (har prefix sum) ≥ 1 hona chahiye. Kaunsa prefix sum sabse "khatarnak" hai, aur uske liye `startValue` kitna chahiye?
@approach
Sabse chhota prefix sum `minPrefix` nikaalo. Shart `startValue + minPrefix ≥ 1`, toh `startValue = 1 − minPrefix`. `minPrefix` ko 0 se shuru karo: saare prefixes positive hon tab bhi `startValue` kam se kam 1 hona chahiye (positive), aur 0 se start karne pe answer apne aap 1 aata hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public int minStartValue(int[] nums) {
        int prefix = 0, minPrefix = 0;      // 0 keeps the answer >= 1
        for (int x : nums) {
            prefix += x;
            minPrefix = Math.min(minPrefix, prefix);
        }
        return 1 - minPrefix;
    }
}
```
:::

::: practice left-and-right-sum-differences
@hint
Find Pivot Index wali trick: ek baar total, phir running left sum. Right sum kaise niklega?
@approach
`total` nikaalo. Har index pe `right = total − left − nums[i]`, `answer[i] = |left − right|`, phir `left += nums[i]`. Do extra arrays (leftSum, rightSum) bhi chalenge, lekin zaroorat nahi.

Time: O(n). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public int[] leftRightDifference(int[] nums) {
        int total = 0;
        for (int x : nums) total += x;
        int[] answer = new int[nums.length];
        int left = 0;
        for (int i = 0; i < nums.length; i++) {
            int right = total - left - nums[i];
            answer[i] = Math.abs(left - right);
            left += nums[i];
        }
        return answer;
    }
}
```
:::

::: practice make-sum-divisible-by-p
@hint
Poore array ka remainder `target = total % p` hai. Tumhe ek aisa subarray hatana hai jiska remainder bhi exactly `target` ho, aur woh sabse chhota ho. Count / longest / shortest wali table mein se kaunsa map?
@approach
`target = total % p`; agar 0 hai toh kuch hatana hi nahi, return 0. Warna running remainder `cur` rakho. Subarray `j+1 .. i` ka remainder `target` tab hai jab `P[j] % p == (cur − target + p) % p`. Shortest chahiye, toh `remainder → last index` map (har baar overwrite), seed `{0: −1}`, aur `best = min(best, i − j)`. Poora array hatana allowed nahi, toh `best == n` ho toh −1. Total 10^14 tak jaa sakta hai, isliye sum ki jagah running remainder rakho (`p ≤ 10^9` aur `nums[i] ≤ 10^9`, toh `cur + nums[i]` int mein fit hai).

Time: O(n). Space: O(min(n, p)).

```java
class Solution {
    public int minSubarray(int[] nums, int p) {
        int target = 0;
        for (int x : nums) target = (target + x) % p;    // total % p without overflow
        if (target == 0) return 0;

        Map<Integer, Integer> lastIndex = new HashMap<>(); // remainder -> latest index
        lastIndex.put(0, -1);
        int n = nums.length, cur = 0, best = n;
        for (int i = 0; i < n; i++) {
            cur = (cur + nums[i]) % p;
            int need = (cur - target + p) % p;           // prefix remainder that would work
            Integer j = lastIndex.get(need);
            if (j != null) best = Math.min(best, i - j);
            lastIndex.put(cur, i);                       // overwrite: latest index = shortest subarray
        }
        return best == n ? -1 : best;                    // removing the whole array is not allowed
    }
}
```
:::

::: practice count-vowel-strings-in-ranges
@hint
Har word ko 1 (vowel se shuru aur vowel pe khatam) ya 0 mein badal do. Ab har query kya ban gayi?
@approach
Prefix count: `pre[i + 1] = pre[i] + (good(words[i]) ? 1 : 0)`, jahan good = first aur last char dono vowel. Har query `[l, r]` ka answer `pre[r + 1] − pre[l]`. Har query pe range loop karoge toh O(n × q), TLE.

Time: O(n + q). Space: O(n).

```java
class Solution {
    public int[] vowelStrings(String[] words, int[][] queries) {
        int n = words.length;
        int[] pre = new int[n + 1];                      // pre[i] = good words among words[0..i-1]
        for (int i = 0; i < n; i++) {
            String w = words[i];
            boolean good = isVowel(w.charAt(0)) && isVowel(w.charAt(w.length() - 1));
            pre[i + 1] = pre[i] + (good ? 1 : 0);
        }
        int[] answer = new int[queries.length];
        for (int q = 0; q < queries.length; q++) {
            answer[q] = pre[queries[q][1] + 1] - pre[queries[q][0]];
        }
        return answer;
    }

    private boolean isVowel(char c) {
        return c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u';
    }
}
```
:::

::: practice number-of-ways-to-split-array
@hint
Har split point pe left part ka sum aur right part ka sum chahiye, aur right part khaali nahi ho sakta. Constraints dekho: sum kitna bada ho sakta hai?
@approach
`total` ek baar nikaalo, phir `i = 0 .. n − 2` tak `left += nums[i]`, `right = total − left`, aur `left ≥ right` ho toh count++. Loop `n − 2` pe rukta hai taaki right mein kam se kam ek element rahe. `n × |nums[i]|` = 10^5 × 10^5 = 10^10, jo int se bada hai, toh `long` zaroori.

Time: O(n). Space: O(1).

```java
class Solution {
    public int waysToSplitArray(int[] nums) {
        long total = 0;
        for (int x : nums) total += x;
        long left = 0;
        int ways = 0;
        for (int i = 0; i < nums.length - 1; i++) {  // the right part must stay non-empty
            left += nums[i];
            if (left >= total - left) ways++;
        }
        return ways;
    }
}
```
:::

::: practice xor-queries-of-a-subarray
@hint
Sum ke liye `P[r+1] − P[l]` karte the. XOR ka "minus" kya hai? `a ^ a` kitna hota hai?
@approach
Prefix XOR: `px[i + 1] = px[i] ^ arr[i]`. Query `[l, r]` ka answer `px[r + 1] ^ px[l]`: common prefix `arr[0..l−1]` dono mein hai, aur `x ^ x = 0` hone se cancel ho jaata hai.

Time: O(n + q). Space: O(n).

```java
class Solution {
    public int[] xorQueries(int[] arr, int[][] queries) {
        int[] px = new int[arr.length + 1];              // px[i] = arr[0] ^ ... ^ arr[i-1]
        for (int i = 0; i < arr.length; i++) px[i + 1] = px[i] ^ arr[i];
        int[] answer = new int[queries.length];
        for (int q = 0; q < queries.length; q++) {
            answer[q] = px[queries[q][1] + 1] ^ px[queries[q][0]];
        }
        return answer;
    }
}
```
:::

::: practice plates-between-candles
@hint
Query range ke andar sirf **pehli candle aur aakhri candle ke beech** ki plates ginti hain. Agar har index ke liye "yahan se right mein agli candle" aur "yahan se left mein pichhli candle" pehle se pata ho, toh?
@approach
Teen arrays precompute karo: `plates[i + 1]` = `s[0..i]` mein plates ka prefix count; `prevCandle[i]` = index i ya usse pehle ki nearest candle (left → right pass, nahi toh −1); `nextCandle[i]` = index i ya usse baad ki nearest candle (right → left pass, nahi toh n). Query `[l, r]`: `a = nextCandle[l]` (range ki pehli candle), `b = prevCandle[r]` (range ki aakhri candle). `a < b` ho toh answer `plates[b] − plates[a]`, warna 0. Alternative: candle positions ki list pe binary search, O(q log n).

Time: O(n + q). Space: O(n).

```java
class Solution {
    public int[] platesBetweenCandles(String s, int[][] queries) {
        int n = s.length();
        int[] plates = new int[n + 1];   // plates[i] = number of '*' in s[0..i-1]
        int[] prevCandle = new int[n];   // nearest '|' at or before i, -1 if none
        int[] nextCandle = new int[n];   // nearest '|' at or after i, n if none
        for (int i = 0, last = -1; i < n; i++) {
            if (s.charAt(i) == '|') last = i;
            prevCandle[i] = last;
            plates[i + 1] = plates[i] + (s.charAt(i) == '*' ? 1 : 0);
        }
        for (int i = n - 1, next = n; i >= 0; i--) {
            if (s.charAt(i) == '|') next = i;
            nextCandle[i] = next;
        }
        int[] answer = new int[queries.length];
        for (int q = 0; q < queries.length; q++) {
            int a = nextCandle[queries[q][0]];   // first candle inside the range
            int b = prevCandle[queries[q][1]];   // last candle inside the range
            if (a < b) answer[q] = plates[b] - plates[a];
        }
        return answer;
    }
}
```
:::

::: practice grid-game
@hint
Robot 1 ka path kisi ek column `i` pe neeche mudta hai. Uske baad robot 2 ke liye sirf do hisse bachte hain. Kaunse? Aur robot 1 ka asli goal kya hai, apna score ya robot 2 ka?
@approach
Robot 1 column `i` pe neeche aaya toh top row ka `[0..i]` aur bottom row ka `[i..n−1]` khaali ho gaya. Robot 2 ke paas do hi options: top row ka `[i+1..n−1]` (suffix) ya bottom row ka `[0..i−1]` (prefix), aur woh bada wala lega. Robot 1 robot 2 ka score **minimize** karna chahta hai, toh answer = har `i` ke liye `max(topSuffix, bottomPrefix)` ka minimum. `top` ko poori top row ke sum se shuru karke ghatate jao, `bottom` ko 0 se badhate jao. Trap: robot 1 ka apna score greedily maximize karna galat answer deta hai. Sums 5 × 10^4 × 10^5 = 5 × 10^9 tak, toh `long`.

Time: O(n). Space: O(1).

```java
class Solution {
    public long gridGame(int[][] grid) {
        int n = grid[0].length;
        long top = 0;
        for (int x : grid[0]) top += x;               // top row cells to the right of the turn
        long bottom = 0;                              // bottom row cells to the left of the turn
        long best = Long.MAX_VALUE;
        for (int i = 0; i < n; i++) {
            top -= grid[0][i];                        // robot 1 collects top[0..i]
            best = Math.min(best, Math.max(top, bottom)); // robot 2 takes the better leftover
            bottom += grid[1][i];                     // robot 1 collects bottom[i..n-1]
        }
        return best;
    }
}
```
:::

::: practice number-of-submatrices-that-sum-to-target
@hint
1D mein "kitne subarrays ka sum = target" O(n) mein aata hai (Subarray Sum Equals K). Agar top row aur bottom row fix kar do, toh unke beech ke hisse ko ek 1D array kaise bana sakte ho?
@approach
Har pair `(top, bottom)` ke liye `colSum[c]` = rows `top..bottom` mein column c ka sum. `bottom` badhate hue ise incrementally update karo (har baar ek row jodo). Ab `colSum` pe Subarray Sum Equals K wala prefix + HashMap count chalao. Har submatrix exactly ek `(top, bottom)` pair aur ek column range se banta hai, toh har ek ek hi baar gina jaata hai. Rows aur columns mein jo chhota ho, usko "fix" karo: O(min² × max).

Time: O(m² × n). Space: O(n).

```java
class Solution {
    public int numSubmatrixSumTarget(int[][] matrix, int target) {
        int m = matrix.length, n = matrix[0].length;
        int count = 0;
        for (int top = 0; top < m; top++) {
            int[] colSum = new int[n];                       // colSum[c] = sum of matrix[top..bottom][c]
            for (int bottom = top; bottom < m; bottom++) {
                for (int c = 0; c < n; c++) colSum[c] += matrix[bottom][c];
                Map<Integer, Integer> seen = new HashMap<>(); // 1D: subarrays of colSum with sum == target
                seen.put(0, 1);
                int prefix = 0;
                for (int c = 0; c < n; c++) {
                    prefix += colSum[c];
                    count += seen.getOrDefault(prefix - target, 0);
                    seen.merge(prefix, 1, Integer::sum);
                }
            }
        }
        return count;
    }
}
```
:::

::: drill w-prefix-range-queries
@problem
Ek integer array `arr` aur kuch queries `(l, r)` di hain. Har query ke liye `arr[l] + arr[l+1] + ... + arr[r]` (dono ends included) print karo. Queries bahut saari ho sakti hain, isliye har query ko loop chala ke mat nikaalo: pehle ek prefix array banao, phir har query O(1) mein.

`arr = [3, 1, 4, 1, 5, 9]`

| Query (l, r) | Output |
|---|---|
| (0, 2) | 8 |
| (1, 4) | 11 |
| (3, 5) | 15 |
| (0, 5) | 23 |
@hint
`pre[i]` = pehle `i` elements ka sum (size n + 1, `pre[0] = 0`). Ab `sum(l, r)` ko do prefix values ke difference se likho.
@solution
`pre[i + 1] = pre[i] + arr[i]`. Range `l..r` ka sum = "pehle r + 1 elements" minus "pehle l elements" = `pre[r + 1] - pre[l]`. Size n + 1 wala array lene ka fayda: `l = 0` ke liye koi special case nahi, `pre[0] = 0` khud handle kar leta hai. Trap: `pre[r] - pre[l]` likhna (off-by-one, `arr[r]` chhoot jaata hai).

```java run
import java.util.*;

public class Main {
    static long[] buildPrefix(int[] arr) {
        long[] pre = new long[arr.length + 1]; // pre[i] = sum of the first i elements
        for (int i = 0; i < arr.length; i++) {
            pre[i + 1] = pre[i] + arr[i];
        }
        return pre;
    }

    static long rangeSum(long[] pre, int l, int r) {
        return pre[r + 1] - pre[l];
    }

    public static void main(String[] args) {
        int[] arr = {3, 1, 4, 1, 5, 9};
        long[] pre = buildPrefix(arr);
        int[][] queries = {{0, 2}, {1, 4}, {3, 5}, {0, 5}};
        for (int[] q : queries) {
            System.out.println(rangeSum(pre, q[0], q[1]));
        }
    }
}
```

```output
8
11
15
23
```

Time: O(n) prefix banane mein, phir har query O(1). Space: O(n) prefix array ke liye.
:::

::: drill w-prefix-2d
@problem
Ek `R x C` integer matrix di hai aur queries `(r1, c1, r2, c2)`: top-left corner `(r1, c1)` se bottom-right `(r2, c2)` tak ke rectangle ke saare elements ka sum print karo. Har query O(1) mein chahiye.

```text
1 2 3
4 5 6
7 8 9
```

| Query (r1, c1, r2, c2) | Output |
|---|---|
| (0, 0, 1, 1) | 12 |
| (1, 1, 2, 2) | 28 |
| (0, 0, 2, 2) | 45 |
| (2, 0, 2, 2) | 24 |
@hint
`pre[i][j]` = rows `0..i-1` aur cols `0..j-1` wale rectangle ka sum. Bada rectangle lo, upar wali patti aur left wali patti hatao, jo corner do baar hata woh wapas jodo.
@solution
Build: `pre[i+1][j+1] = mat[i][j] + pre[i][j+1] + pre[i+1][j] - pre[i][j]` (upar + left jodo, overlap corner ek baar ghatao). Query: `pre[r2+1][c2+1] - pre[r1][c2+1] - pre[r2+1][c1] + pre[r1][c1]`. Ye inclusion-exclusion hai. Trap: last term `+ pre[r1][c1]` bhool jaana, kyunki woh corner do baar subtract hua tha.

```java run
public class Main {
    static long[][] build(int[][] mat) {
        int rows = mat.length, cols = mat[0].length;
        long[][] pre = new long[rows + 1][cols + 1]; // extra row and column of zeros
        for (int i = 0; i < rows; i++) {
            for (int j = 0; j < cols; j++) {
                pre[i + 1][j + 1] = mat[i][j] + pre[i][j + 1] + pre[i + 1][j] - pre[i][j];
            }
        }
        return pre;
    }

    static long query(long[][] pre, int r1, int c1, int r2, int c2) {
        return pre[r2 + 1][c2 + 1] - pre[r1][c2 + 1] - pre[r2 + 1][c1] + pre[r1][c1];
    }

    public static void main(String[] args) {
        int[][] mat = {{1, 2, 3}, {4, 5, 6}, {7, 8, 9}};
        long[][] pre = build(mat);
        System.out.println(query(pre, 0, 0, 1, 1));
        System.out.println(query(pre, 1, 1, 2, 2));
        System.out.println(query(pre, 0, 0, 2, 2));
        System.out.println(query(pre, 2, 0, 2, 2));
    }
}
```

```output
12
28
45
24
```

Time: O(R·C) build, O(1) per query. Space: O(R·C).
:::

::: drill w-prefix-difference-array
@problem
Size `n` ka array hai, shuru mein saare 0. Kuch updates aate hain `(l, r, val)`: index `l` se `r` tak (dono included) har element mein `val` jodo. Saare updates ke baad final array print karo. Updates bahut hain, toh har update ko loop se mat lagao.

`n = 5`, updates: `(0, 2, +3)`, `(1, 4, +2)`, `(2, 3, -1)`

| Input | Output |
|---|---|
| n = 5, upar wale 3 updates | [3, 5, 4, 1, 2] |
| n = 3, update (0, 2, +7) | [7, 7, 7] |
@hint
Ek `diff` array rakho. Update ka asar sirf do jagah likho: kahan se shuru hota hai aur kahan khatam. End mein prefix sum lo.
@solution
Update `(l, r, val)`: `diff[l] += val` aur `diff[r + 1] -= val`. Matlab "index l se val chalu, r + 1 se band". Saare updates ke baad `diff` ka running sum hi final array hai. `diff` ko size `n + 1` lo taaki `r = n - 1` pe `r + 1` out of bounds na ho. Ye prefix sum ka ulta use hai: prefix sum range ka sum deta hai, difference array range mein add karta hai.

```java run
import java.util.*;

public class Main {
    static int[] applyUpdates(int n, int[][] updates) {
        int[] diff = new int[n + 1]; // one extra slot so r + 1 never goes out of bounds
        for (int[] u : updates) {
            diff[u[0]] += u[2];     // effect starts at l
            diff[u[1] + 1] -= u[2]; // and stops after r
        }
        int[] res = new int[n];
        int running = 0;
        for (int i = 0; i < n; i++) {
            running += diff[i];
            res[i] = running;
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(applyUpdates(5, new int[][]{{0, 2, 3}, {1, 4, 2}, {2, 3, -1}})));
        System.out.println(Arrays.toString(applyUpdates(3, new int[][]{{0, 2, 7}})));
    }
}
```

```output
[3, 5, 4, 1, 2]
[7, 7, 7]
```

Time: O(n + q), q = updates. Space: O(n).
:::

::: drill w-prefix-zero-sum-subarray
@problem
Integer array diya hai (negative bhi ho sakte hain). Batao kya koi **contiguous** subarray (kam se kam ek element) hai jiska sum exactly 0 ho. `true` ya `false` print karo.

| Input | Output |
|---|---|
| [4, 2, -3, 1, 6] | true (2, -3, 1) |
| [1, 2, 3] | false |
| [-3, 2, 1] | true (poora array) |
@hint
Agar same prefix sum do baar dikh jaaye, toh un dono positions ke beech ka hissa kya add kar raha hai?
@solution
Running sum chalao aur har sum ek HashSet mein daalo. Agar koi sum pehle bhi aa chuka hai, toh beech wale elements ka total 0 hai. Set ko shuru mein `0` se seed karo: warna jo subarray index 0 se shuru hota hai (jaise `[-3, 2, 1]`) woh miss ho jaayega. Ek element khud 0 ho toh bhi prefix repeat hota hai, woh bhi pakda jaata hai.

```java run
import java.util.*;

public class Main {
    static boolean hasZeroSumSubarray(int[] arr) {
        Set<Long> seen = new HashSet<>();
        seen.add(0L); // empty prefix, catches subarrays starting at index 0
        long sum = 0;
        for (int x : arr) {
            sum += x;
            if (!seen.add(sum)) return true; // same prefix sum seen before
        }
        return false;
    }

    public static void main(String[] args) {
        System.out.println(hasZeroSumSubarray(new int[]{4, 2, -3, 1, 6}));
        System.out.println(hasZeroSumSubarray(new int[]{1, 2, 3}));
        System.out.println(hasZeroSumSubarray(new int[]{-3, 2, 1}));
    }
}
```

```output
true
false
true
```

Time: O(n) average (HashSet). Space: O(n).
:::

::: tutorial c-longest-subarray-sum-k
#### Problem (apne words mein)
Ek integer array diya hai jismein **positive, negative aur zero** teeno ho sakte hain, aur ek target `k`. Sabse lambe contiguous subarray ki length batao jiska sum exactly `k` ho. Aisa koi subarray na ho toh 0.

Example: `[1, -1, 5, -2, 3]`, `k = 3` → `4` (`[1, -1, 5, -2]`). Aur `[2, 0, 0, 3]`, `k = 3` → `3` (`[0, 0, 3]`).

#### Brute force
Har start `i` se har end `j` tak running sum rakho, sum `k` mile toh `j - i + 1` se best update karo. Time O(n²), space O(1). n = 10^5 pe ye TLE dega.

Sliding window yahan kaam **nahi** karta. Window tab chalti hai jab right badhane se sum sirf badhe aur left badhane se sirf ghate. Negative numbers ke saath ye monotonic rule toot jaata hai: sum `k` se bada hone pe left ko sikodna galat ho sakta hai, kyunki aage ek negative aake sum wapas `k` pe la sakta hai.

#### Optimal intuition
Pattern: **Prefix sum + HashMap (first index)**. `sum(i+1 .. j) = pre[j] - pre[i]`. Humein chahiye `pre[j] - pre[i] = k`, yaani `pre[i] = pre[j] - k`. Toh har index `j` pe poochho: "kya `sum - k` pehle kabhi prefix sum tha? Agar haan, toh kis index pe?"

Length `j - i` tabhi maximum hogi jab `i` **sabse chhota** ho. Isliye map mein har prefix sum ka **pehla** index store karo, aur dobara wahi sum aaye toh overwrite mat karo (`putIfAbsent`). Zeros ki wajah se same prefix sum baar baar aata hai: `[2, 0, 0, 3]` mein prefix 2 teen baar aata hai (index 0, 1, 2). Agar last index (2) store kiya toh answer 1 aayega, jabki sahi answer 3 hai.

Map ko `{0: -1}` se seed karo: "kuch nahi liya toh sum 0, index -1". Isse index 0 se shuru hone wale subarray bhi pakde jaate hain.

#### Dry run
`arr = [1, -1, 5, -2, 3]`, `k = 3`, map shuru mein `{0: -1}`

| i | x | sum | sum - k | map mein mila? | length | best | map update |
|---|---|---|---|---|---|---|---|
| 0 | 1 | 1 | -2 | nahi | - | 0 | 1 → 0 |
| 1 | -1 | 0 | -3 | nahi | - | 0 | 0 pehle se hai, skip |
| 2 | 5 | 5 | 2 | nahi | - | 0 | 5 → 2 |
| 3 | -2 | 3 | 0 | haan, index -1 | 3 - (-1) = 4 | 4 | 3 → 3 |
| 4 | 3 | 6 | 3 | haan, index 3 | 1 | 4 | 6 → 4 |

Answer: 4.

#### Java code
```java run
import java.util.*;

public class Main {
    static int longestSubarraySumK(int[] arr, int k) {
        Map<Long, Integer> firstIndex = new HashMap<>();
        firstIndex.put(0L, -1); // empty prefix sits before index 0
        long sum = 0;
        int best = 0;
        for (int i = 0; i < arr.length; i++) {
            sum += arr[i];
            Integer j = firstIndex.get(sum - k);
            if (j != null) best = Math.max(best, i - j);
            firstIndex.putIfAbsent(sum, i); // keep the EARLIEST index for the longest subarray
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(longestSubarraySumK(new int[]{1, -1, 5, -2, 3}, 3));
        System.out.println(longestSubarraySumK(new int[]{-2, -1, 2, 1}, 1));
        System.out.println(longestSubarraySumK(new int[]{2, 0, 0, 3}, 3));
        System.out.println(longestSubarraySumK(new int[]{1, 2, 3}, 7));
    }
}
```

```output
4
2
3
0
```

#### Complexity
Time: O(n) average, ek pass aur har step pe O(1) HashMap kaam. Space: O(n), worst case har prefix sum alag.

#### Common mistakes
- `put` use karna `putIfAbsent` ki jagah. Same prefix sum dobara aane pe index aage khisak jaata hai aur length chhoti ho jaati hai (zeros wale test pe fail).
- `{0: -1}` seed bhoolna. Tab `[1, 2]`, `k = 3` jaisa case (poora array) miss hota hai.
- Pehle `put` karna, phir `sum - k` dhoondhna. `k = 0` pe current index khud se match karke length 0 deta hai. Pehle lookup, phir insert.
- Sirf positives wala variant ho toh sliding window O(1) space mein ho jaata hai (Sliding Window topic dekho), lekin negatives ke saath ye wala method hi chahiye.
:::

::: tutorial c-count-subarrays-xor-k
#### Problem (apne words mein)
Ek integer array aur ek number `k` diya hai. Kitne contiguous subarrays hain jinke saare elements ka XOR exactly `k` hai? Count return karo.

Example: `[4, 2, 2, 6, 4]`, `k = 6` → `4`. Woh subarrays hain `[4, 2]`, `[4, 2, 2, 6, 4]`, `[2, 2, 6]` aur `[6]`.

#### Brute force
Har start `i` se end `j` tak running XOR rakho aur jab woh `k` ho toh count++. Time O(n²), space O(1).

#### Optimal intuition
Pattern: **Prefix XOR + HashMap (count)**. Ye bilkul "Subarray Sum Equals K" jaisa hai, bas `+` ki jagah XOR. Prefix XOR `px[j]` = index 0 se j tak sabka XOR. Subarray `i+1 .. j` ka XOR = `px[j] ^ px[i]` (common hissa XOR mein khud cancel ho jaata hai, kyunki `a ^ a = 0`).

Humein chahiye `px[j] ^ px[i] = k`. Dono taraf `^ k` aur `^ px[i]` karo: `px[i] = px[j] ^ k`. Toh har index pe poochho: "ab tak kitne prefixes ka XOR `xr ^ k` tha?" Utne subarrays yahan khatam hote hain. Isliye map mein **count** rakho (first index nahi, kyunki yahan saare subarrays ginne hain).

Seed `{0: 1}`: empty prefix ka XOR 0, ek baar. Isse woh subarrays bhi gine jaate hain jo index 0 se shuru hote hain.

#### Dry run
`arr = [4, 2, 2, 6, 4]`, `k = 6`, map `{0: 1}`

| i | x | xr | need = xr ^ k | count[need] | total | map baad mein |
|---|---|---|---|---|---|---|
| 0 | 4 | 4 | 2 | 0 | 0 | {0:1, 4:1} |
| 1 | 2 | 6 | 0 | 1 | 1 | {0:1, 4:1, 6:1} |
| 2 | 2 | 4 | 2 | 0 | 1 | {0:1, 4:2, 6:1} |
| 3 | 6 | 2 | 4 | 2 | 3 | {0:1, 4:2, 6:1, 2:1} |
| 4 | 4 | 6 | 0 | 1 | 4 | {0:1, 4:2, 6:2, 2:1} |

Answer: 4.

#### Java code
```java run
import java.util.*;

public class Main {
    static long countSubarraysXorK(int[] arr, int k) {
        Map<Integer, Integer> freq = new HashMap<>();
        freq.put(0, 1); // empty prefix has XOR 0
        int xr = 0;
        long count = 0;
        for (int x : arr) {
            xr ^= x;
            count += freq.getOrDefault(xr ^ k, 0); // earlier prefixes that pair with this one
            freq.merge(xr, 1, Integer::sum);
        }
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countSubarraysXorK(new int[]{4, 2, 2, 6, 4}, 6));
        System.out.println(countSubarraysXorK(new int[]{5, 6, 7, 8, 9}, 5));
        System.out.println(countSubarraysXorK(new int[]{1, 1, 1}, 0));
    }
}
```

```output
4
2
2
```

#### Complexity
Time: O(n) average, ek pass. Space: O(n), har distinct prefix XOR ke liye ek entry.

#### Common mistakes
- `{0: 1}` seed bhoolna. `[4, 2]` (index 0 se shuru) jaise subarrays miss ho jaate hain.
- Lookup se pehle current `xr` ko map mein daal dena. `k = 0` pe current prefix khud se pair banake galat count deta hai.
- `xr - k` likhna (sum wali aadat). XOR mein inverse XOR hi hai: `xr ^ k`.
- Count ko `int` rakhna. n = 10^5 pe subarrays ~5 · 10^9 tak ho sakte hain, `long` lo.
:::
