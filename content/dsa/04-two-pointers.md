# Two Pointers

Arrays & Hashing mein humne O(n²) ko O(n) banane ka ek tareeka seekha tha: inner loop ko HashMap lookup se replace karo, space do aur time bachao. Two pointers doosra bada tareeka hai, aur iski khoobi ye hai ki zyada tar cases mein **extra space O(1)** hi lagta hai. Bas do indices (pointers) rakho, aur unhe ek smart rule se khiskao.

Is poore topic ka mantra:

> Brute force mein agar tum saare pairs `(i, j)` check kar rahe ho, toh poocho: **"Kya ek comparison ke baad main bahut saare pairs ek saath discard kar sakta hoon?"** Data sorted ho, ya koi invariant pakad mein aa jaaye, toh jawab aksar haan hota hai, aur O(n²) ban jaata hai O(n).

Complexity ka funda Basics se yaad karo: dono pointers sirf ek direction mein chalte hain, kabhi peeche nahi aate. Toh dono milke total ~2n steps chalte hain. Code mein `while` ke andar `while` dikhe tab bhi total kaam O(n) hi hai, kyunki gino ki pointers **total** kitni baar hile.

## Two pointers ki families

Ek hi naam ke peeche kai alag patterns chhupe hain. Pehle map dekh lo:

| Family | Pointers kaise chalte hain | Typical sawaal |
|---|---|---|
| Opposite ends (converging) | `l = 0`, `r = n - 1`, dono andar ki taraf | Sorted array mein pair sum, palindrome, container |
| Same direction (read/write) | `r` har element padhta hai, `w` sirf "rakhne layak" pe badhta hai | In-place remove, filter, dedupe |
| Two sequences | Har array/string pe apna ek pointer | Merge, subsequence check, intersection |
| Partition (2 ya 3 pointers) | Pointers regions ki boundaries hain | Even/odd alag karo, Dutch national flag |
| Fast/slow | Ek pointer doosre se tez chalta hai | Linked list cycle, middle node (Linked List topic) |

Asli skill do cheezon mein hai: (1) question padhte hi family pehchaanna, aur (2) ye bata paana ki pointer ko khiskana **safe kyun hai**. Doosri cheez interview mein sabse zyada poochi jaati hai.

## Family 1: Opposite ends aur elimination argument

### Sorted array mein pair sum

Sorted array `a` aur ek `target` diya hai, aisa pair chahiye jiska sum target ho. Brute force saare n(n−1)/2 pairs check karta hai. Two pointers mein `l = 0`, `r = n − 1` se start karo:

- `a[l] + a[r] == target` → mil gaya.
- `a[l] + a[r] < target` → sum chhota hai, `l++`.
- `a[l] + a[r] > target` → sum bada hai, `r--`.

Ye koi andaza nahi hai, isko prove kar sakte hain. Saare pairs ko ek matrix ki tarah socho: row = `l`, column = `r`, cell = `a[l] + a[r]` (sirf `l < r` wale cells). Array sorted hai, toh **har row mein right jaate hue sum badhta hai**, aur **har column mein neeche jaate hue sum badhta hai**.

```text
a = [1, 3, 4, 6, 9], target = 11       cell = a[row] + a[col]

             col 1  col 2  col 3  col 4
              (3)    (4)    (6)    (9)
row 0 (1)      4      5      7     10    <- start here: top-right corner
row 1 (3)      -      7      9     12
row 2 (4)      -      -     10     13
row 3 (6)      -      -      -     15
```

Hum top-right corner `(l = 0, r = n − 1)` se start karte hain. Ye cell apni row ke bache hue cells mein **sabse bada** hai, aur apne column ke bache hue cells mein **sabse chhota**. Isi wajah se ek comparison bahut kuch bata deta hai:

- Agar `a[l] + a[r] < target`: row `l` ka sabse bada sum bhi kam pad gaya. Matlab `a[l]` kisi bhi bache hue partner ke saath target tak nahi pahunch sakta. **Poori row discard**, `l++`.
- Agar `a[l] + a[r] > target`: column `r` ka sabse chhota sum bhi zyada hai. Matlab `a[r]` kisi ke saath kaam ka nahi. **Poora column discard**, `r--`.

Upar wale example pe chalao: (0, 4) = 10 < 11, row 0 gayi. (1, 4) = 12 > 11, column 4 gaya. (1, 3) = 9 < 11, row 1 gayi. (2, 3) = 10 < 11, row 2 gayi. Ab `l == r`, koi pair nahi bacha, toh answer "nahi hai". Sirf 4 comparisons mein saare 10 pairs ka faisla ho gaya.

Har step O(1) mein ek poori row ya column uda deta hai, aur rows + columns milke ~n hain. Toh n steps ke andar ya toh answer milta hai, ya saare pairs khatam. Answer wala pair kabhi galti se discard nahi hota, kyunki hum sirf woh pairs udaate hain jinke baare mein **prove ho chuka hai** ki woh answer nahi ho sakte. Isi ko **elimination argument** kehte hain. Two Sum II, 3Sum, Container With Most Water, boats wale sawaal, sab isi ke variations hain.

::: interview
"Pointer ko move karna safe kyun hai?" Ye follow-up almost pakka aata hai. Ek line ka jawab: "Sum chhota hai, aur `a[l]` ka sabse bada possible partner `a[r]` already try ho gaya, toh `a[l]` kisi bhi valid pair mein ho hi nahi sakta. Isliye `l` ko hataana safe hai." Whiteboard pe chhota sa matrix bana ke dikhao, impression strong padta hai.
:::

::: tip
Ye wahi staircase search hai jo row-wise aur column-wise sorted 2D matrix mein hota hai: top-right corner se start karo, chhota hai toh neeche, bada hai toh left. Binary Search topic mein "Search a 2D Matrix II" isi logic pe chalega.
:::

### Bina sorting ke opposite ends: symmetry

Har opposite-ends problem ko sorted data nahi chahiye. Palindrome check ya string reverse mein dono sirey ek doosre ke **mirror** hain: `s[l]` ka kaam `s[r]` ke saath hai, aur dono pointers saath-saath andar aate hain. Kuch characters ignore karne hon (spaces, punctuation), toh sirf us side ka pointer aage karo aur us step mein compare mat karo.

### Container-style: "chhoti deewar ko khiskao"

Container With Most Water jaise sawaal mein do lines ke beech ka area = `min(h[l], h[r]) × (r − l)` hai. Yahan array sorted nahi hai, phir bhi elimination chalta hai. Maan lo `h[l] ≤ h[r]`. Ab `l` ko kisi bhi andar wali line `r' < r` ke saath jodo:

- width `r' − l` current width se **kam** hogi, aur
- height `min(h[l], h[r'])` kabhi `h[l]` se zyada nahi ho sakti.

Toh `l` ke saath banne wala har bacha hua container current wale se bada ho hi nahi sakta. `l` ka best answer dekh liya, use discard karo: `l++`. Lambi deewar khiskane ka koi fayda nahi, kyunki height chhoti deewar decide karti hai aur width ghat rahi hai. Trapping Rain Water mein bhi isi type ka argument chalta hai; dono ke dry run tutorials mein hain.

## Family 2: Same direction, read/write pointers

In-place filtering ka pattern: array ko bina naye array ke modify karna hai, kuch elements "rakhne" hain aur kuch "phenkne". Do pointers lo:

- `r` (read): har element ko ek baar padhta hai, hamesha aage.
- `w` (write): agli jagah jahan rakhne layak element likhna hai.

Invariant: **`nums[0 .. w−1]` mein ab tak ka final answer hai**, original order mein. Aur `w ≤ r` hamesha, isliye likhte waqt kabhi koi unread element overwrite nahi hota.

```java
class ReadWriteTemplate {
    // Keeps the elements that pass 'keep' at the front, in their original order.
    // Returns the new length; whatever sits after that index does not matter.
    int filter(int[] nums, IntPredicate keep) {
        int w = 0;                              // nums[0..w-1] is the final answer so far
        for (int r = 0; r < nums.length; r++) {
            if (keep.test(nums[r])) {
                nums[w++] = nums[r];
            }
        }
        return w;
    }
}
```

Is ek template se teen tarah ke sawaal bante hain:

1. **Value ke basis pe filter**: "ye value hatao" → `keep = x != val`.
2. **Sorted array dedupe**: "rakhne layak" ka matlab "ye value **last likhi hui** value se alag hai". Toh `nums[r]` ko `nums[w − 1]` se compare karo. Har value k baar tak allow ho, toh bhi yahi soch lagao: written region ke kis element se compare karna chahiye?
3. **Order bhi bachana hai aur phenke hue elements bhi** (jaise zeros ko end mein bhejna): overwrite ki jagah `swap(nums[w], nums[r])` karo. Rakhne wale aage aa jaate hain, baaki apne aap peeche khisak jaate hain.

::: warn
Comparison hamesha **written region** (`nums[w − ...]`) se karo, read region (`nums[r − ...]`) se nahi. Simple dedupe mein `nums[r − 1]` wala comparison sanyog se kaam kar jaata hai, lekin "har value max 2 baar" jaise variant mein `nums[r − 2]` tab tak overwrite ho chuka ho sakta hai. `[1, 1, 1, 2, 2, 3]` pe try karke dekhna, galat answer aayega.
:::

Agla topic, **Sliding Window**, bhi same-direction two pointers hi hai: `right` window badhata hai, `left` sikodta hai. Farak bas itna hai ki wahan dono pointers ke beech ka hissa (window) hi answer hai.

## Family 3: Do sequences, har ek pe ek pointer

Do sorted arrays ko merge karna (merge sort ka merge step) is family ka classic example hai: `i` pehle array pe, `j` doosre pe. Jo chhota ho use output mein daalo aur sirf usi ka pointer aage karo. Har step mein ek element final hota hai, toh O(m + n).

```java
class MergeTemplate {
    int[] merge(int[] a, int[] b) {
        int[] out = new int[a.length + b.length];
        int i = 0, j = 0, k = 0;
        while (i < a.length && j < b.length) {
            out[k++] = (a[i] <= b[j]) ? a[i++] : b[j++];   // '<=' keeps the merge stable
        }
        while (i < a.length) out[k++] = a[i++];           // leftovers of a
        while (j < b.length) out[k++] = b[j++];           // leftovers of b
        return out;
    }
}
```

### Peeche se bharo (fill from the back)

Agar merge **in-place** karna ho, jaise bade array ke end mein khaali jagah hai aur doosra array usi mein merge karna hai, toh aage se bharne mein problem hai: pehle array ke woh elements overwrite ho jaayenge jo abhi padhe hi nahi. Trick: **sabse bada element pehle decide karo, aur end se bharo**. End mein khaali slots hain, toh wahan likhna safe hai.

Ye safe kyun hai? Maan lo pehle array (m elements) ka last unread index `i` hai, doosre (n elements) ka `j`, aur write index `k`. Ab tak `(m − 1 − i) + (n − 1 − j)` elements likhe ja chuke hain, toh `k = i + j + 1`. Jab tak doosre array mein kuch bacha hai (`j ≥ 0`), `k > i` rahega, yaani writer hamesha reader se aage hai aur koi unread element nahi kuchla jaata. Jab doosra array khatam ho jaaye, pehle array ke bache elements already sahi jagah baithe hain. "Sabse bada pehle, peeche se bharo" wala idea practice set mein ek se zyada jagah kaam aayega.

### Matching aur subsequence

Is family ka doosra roop: ek string ke characters doosri mein **usi order mein** dhoondhna. Badi string pe pointer har step aage, chhoti pe sirf match hone par. Jaldi wala match le lena (greedy) safe hai, kyunki isse aage ke liye zyada se zyada jagah bachti hai. Sorted arrays ka intersection bhi aisa hi hai: jo chhota ho woh pointer aage, equal ho toh dono. Ye HashSet wale approach ka O(1)-extra-space alternative hai.

## Family 4: Partitioning aur Dutch national flag

### Do hisse

"Saare even aage, saare odd peeche" jaisa partition, jahan andar ka order matter nahi karta. Do tareeke hain:

- **Opposite ends**: `l` left se galat-side wala element dhoondhta hai, `r` right se. Dono mil jaayein toh swap.
- **Read/write (Lomuto style)**: `w` even region ka end hai, `r` scan karta hai, even mile toh `swap(nums[w++], nums[r])`.

Yahi partition Quick Sort ka dil hai, Sorting topic mein detail se aayega.

### Teen hisse: Dutch national flag

Jab array mein sirf teen tarah ki values hon (jaise 0, 1, 2) aur unhe one-pass mein in-place group karna ho, toh teen pointers rakho: `low`, `mid`, `high`. Array hamesha chaar regions mein bata rehta hai:

```text
[ 0 0 0 | 1 1 1 | ? ? ? ? | 2 2 2 ]
          ^       ^       ^
         low     mid     high

[0, low) = 0s    [low, mid) = 1s    [mid, high] = unknown    (high, n-1] = 2s
```

`mid` unknown region ka pehla element uthata hai aur use sahi region mein bhejta hai. Loop tab tak chalta hai jab tak unknown region khaali na ho jaaye (`mid <= high`). Sabse important subtlety: jab `nums[mid]` ko `high` wale element se swap karte ho, toh `mid` pe jo naya element aaya hai woh **unknown region se aaya hai**, kisi ne use abhi tak dekha nahi. Isliye us case mein `mid` ko aage mat badhao. Lekin `low` ke saath swap karne par `mid` pe jo aata hai woh 1s region se aata hai (ya `low == mid` hai), yaani known hai, toh wahan `mid` bhi badhao. Aur har branch mein kam se kam ek pointer hilta hai, toh loop ka khatam hona guaranteed hai.

## Fast/slow pointers: sirf ek preview

Ek aur family hai jiska yahan sirf naam le rahe hain: **fast/slow** (tortoise and hare). Ek pointer 1 step chalta hai, doosra 2 steps. Linked list mein cycle detect karna (Floyd's algorithm), middle node dhoondhna, aur "end se n-th node" (do pointers ke beech n ka fixed gap) sab isi se hote hain. Arrays pe bhi kabhi-kabhi dikhta hai jab array ko linked list ki tarah treat karo (value = next index), jaise "Find the Duplicate Number". Ye sab Linked List topic mein detail se karenge.

## Sort + fix one + two pointers: k-Sum family

3Sum (teen numbers jinka sum zero ho) ka plan: array sort karo, ek element `nums[i]` fix karo, aur `i + 1 .. n − 1` pe sorted Two Sum chalao, target `−nums[i]` ke saath. Ek loop × O(n) pass = O(n²). HashMap wala O(n²) bhi hai, lekin sorted array pe duplicates handle karna saaf hai aur extra space nahi lagta.

General rule: **k-Sum = (k − 2) fixed loops + ek two-pointer pass = O(n^(k−1))**. 4Sum = O(n³). Sort ka O(n log n) inke saamne chhota hai.

### Duplicates skip karna (sabse zyada bugs yahin hote hain)

Output mein unique combinations chahiye. Sorted array mein same values paas-paas hoti hain, toh skip karna aasaan hai, bas teen rules dhyaan se:

1. **Fixed level pe**: `if (i > start && nums[i] == nums[i − 1]) continue;`. Agar ye value pichhli iteration mein fix ho chuki hai, toh same combinations dobara banenge. `i > start` isliye ki us level ka pehla element hamesha process hona chahiye (aur `i − 1` range ke bahar na jaaye). Compare **pichhle** se karo, agle se nahi. Agle se compare karke skip kiya toh value ki pehli occurrence hi chhoot jaayegi, aur `[−1, −1, 2]` jaise combos jo dono −1 use karte hain, gaayab ho jaayenge.
2. **Match milne ke baad**: dono pointers move karo, phir `l` ko tab tak aage karo jab tak `nums[l] == nums[l − 1]`, aur `r` ko tab tak peeche jab tak `nums[r] == nums[r + 1]`. In skip loops mein `l < r` guard zaroor lagao.
3. **Match na mile** toh skip ki zaroorat nahi. Normal `l++` / `r--` duplicates ko apne aap paar kar lega (thoda extra kaam, par sahi).

Pruning bonus: 3Sum mein sorted array pe agar `nums[i] > 0` hai toh break, kyunki teeno numbers positive honge aur sum zero ho hi nahi sakta.

::: warn
4Sum mein values 10^9 tak ho sakti hain. Chaar ka sum 4 × 10^9 `int` mein overflow karke negative ban jaata hai aur galat "match" de sakta hai. `long sum = (long) a + b + c + d;` likho. `(long) (a + b + c + d)` galat hai, kyunki bracket ke andar ka sum pehle hi `int` mein overflow ho chuka hoga.
:::

## Two pointers vs HashMap: kab kya chuno

Two Sum jaise sawaal dono tareekon se ho jaate hain, isliye interviewer poochta hai "kaunsa better hai?" Jawab situation pe depend karta hai:

| Situation | Choice | Kyun |
|---|---|---|
| Input already sorted hai | Two pointers | O(n) time, O(1) space, sort ka cost bhi nahi |
| Unsorted, **original indices** return karne hain | HashMap | Sort karte hi indices bigad jaate hain |
| Sirf values chahiye, **unique combinations** (3Sum, 4Sum) | Sort + two pointers | Duplicate skipping aasaan, koi extra set nahi |
| Condition **inequality** hai (`< target`, `≤ limit`, closest) | Sort + two pointers | HashMap sirf exact value dhoondh sakta hai, "isse chhota" nahi |
| Memory tight hai, input modify karna allowed hai | Sort + two pointers | Extra space lagbhag O(1) |
| Data stream mein aa raha hai, ek hi pass milega | HashMap | Sort ke liye poora data pehle chahiye |

### Jab sorting woh information mita de jo chahiye thi

Sort karna free nahi hai, aur sirf O(n log n) ki wajah se nahi. Sort karne se pehle khud se poocho: **"Kya answer elements ki original position ya order pe depend karta hai?"**

- **Indices chahiye**: original Two Sum mein sort ke baad index galat ho jaate hain. Ya toh `(value, index)` pairs sort karo, ya HashMap lo.
- **Contiguity chahiye**: subarray ya substring wale sawaal (sum = k, longest window) mein sort karte hi "contiguous" ka matlab khatam. Wahan prefix sum ya sliding window lagta hai.
- **Order ka constraint hai**: "pehle kharido, baad mein becho" jaise sawaal jahan `i < j` aur i, j ke roles alag hain. Sort se time ka order hi bigad jaata hai.

Ulta bhi samjho: agar answer sirf **values ke collection** pe depend karta hai, toh sort karna safe hai. "Kitne pairs `i < j` ka sum target se kam hai" mein pair asal mein unordered hai (`a + b = b + a`), toh array permute karne se count nahi badalta. Jis subsequence sawaal mein sirf min aur max matter karte hon, wahan bhi sort chalega, kyunki subset ki min/max position pe depend nahi karti.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Sorted array + pair ka sum/difference = target | Opposite ends, elimination argument |
| Triplets/quadruplets, "unique combinations" with a sum | Sort + (k − 2) fixed loops + two pointers, duplicate skip |
| Palindrome, reverse, mirror comparison | Opposite ends, dono saath andar |
| "Do lines ke beech max area/paani" | Opposite ends, chhoti side khiskao |
| "In-place remove/dedupe", "return the new length", O(1) space | Read/write pointers |
| "Relative order maintain karo" + kuch elements end mein bhejne hain | Read/write with swap |
| Do sorted arrays merge, in-place, end mein khaali jagah | Two sequences, peeche se bharo |
| Sirf 2–3 distinct values ko group karna, one pass | Partition / Dutch national flag |
| "Kya s, t ka subsequence hai?", do strings ko saath padhna | Har sequence pe ek pointer |
| Pairs count karo jinka sum `<` ya `≤` target, ya closest sum | Sort + opposite ends, ek shot mein `r − l` pairs gino |
| Pairing karke max minimize karna, capacity wale jode | Sort + greedy: bade ko chhote ke saath jodne ki koshish |
| Contiguous subarray/substring with a condition | Sliding window (agla topic) |
| Linked list cycle, middle node, n-th from end | Fast/slow ya gap pointers (Linked List topic) |

## Common pitfalls

### 1. Infinite loop: koi pointer hila hi nahi

Har branch mein kam se kam ek pointer move hona chahiye. Sabse common bug: match wali branch mein count badhaya ya answer add kiya, aur pointers hilana bhool gaye.

```java nocheck
while (l < r) {
    int sum = a[l] + a[r];
    if (sum < target) l++;
    else if (sum > target) r--;
    else count++;            // BUG: neither pointer moves -> infinite loop
}
```

Code likhne ke baad har `if/else` branch pe ungli rakho aur poocho: "yahan kaun hila?"

### 2. `l < r` ya `l <= r`?

Socho ki `l == r` ka matlab kya hai. Pair chahiye (do alag elements) → `l < r`, warna ek element khud se jud jaayega. Lekin agar ek akela element bhi valid unit hai (jaise boat mein sirf ek insaan, ya ek element wala subsequence), toh `l <= r`, warna beech wala chhoot jaayega.

### 3. Duplicate skipping ke off-by-one

- Skip loop mein `l < r` guard nahi hai toh `nums[l + 1]` jaisa access array ke bahar ja sakta hai.
- Skip pehle karo ya baad mein, ek style pakdo. Safe style: pehle `l++; r--;`, phir `while (l < r && nums[l] == nums[l − 1]) l++;`.
- Nested fixed loops mein inner level ka check `i > 0` nahi, `i > start` hai (4Sum mein `b > a + 1`).

### 4. Overflow

Do values 10^9 ki hon toh unka sum 2 × 10^9 abhi `int` mein fit hota hai (max ~2.147 × 10^9), lekin teen ya chaar ka nahi. Area ya square jaise product mein bhi constraints check karo. Doubt ho toh `long`. Aur haan, opposite-ends wala sum logic sirf **sorted** data pe valid hai: sort bhool gaye toh code chalega, answer galat aayega.

::: interview
Two pointers solution present karte waqt teen cheezein bolo: (1) pointers kahan se start hote hain, (2) **invariant** kya hai ("`w` se pehle sab final hai", "jo pairs discard kiye woh answer ho hi nahi sakte"), (3) total O(n) kyun hai (har pointer sirf ek direction mein, max n steps). Invariant bolne se interviewer ko dikhta hai ki tumne pattern ratta nahi, samjha hai.
:::

::: tutorial valid-palindrome
#### Problem (apne words mein)
Ek string `s` di hai. Sirf letters aur digits ko dekho (space, comma, colon jaise baaki sab characters ignore), aur uppercase/lowercase ka farak bhi ignore karo. Batao ki bachi hui string aage se aur peeche se same padhi jaati hai ya nahi.

Example: `"Was it a car or a cat I saw?"` → `true` (cleaned: `wasitacaroracatisaw`). `"race a car"` → `false`. Sirf symbols wali string jaise `" ,"` → `true` (cleaned string khaali hai, aur khaali string palindrome hai).

#### Brute force
Ek nayi string banao jismein sirf alphanumeric characters hon, lowercase mein. Phir use reverse karke compare karo (`new StringBuilder(clean).reverse()`). Time O(n), lekin space bhi O(n) cleaned copy ke liye. Galat nahi hai, par interviewer turant poochega "bina extra string ke?"

#### Optimal intuition
Pattern: **Opposite ends (symmetry)**. Palindrome ka matlab hi ye hai ki position `l` wala character position `r` wale ka mirror hai. Toh `l = 0`, `r = n − 1` se start karo:

- `s[l]` alphanumeric nahi → sirf `l++`, is step mein compare nahi.
- `s[r]` alphanumeric nahi → sirf `r--`.
- Dono valid → lowercase karke compare. Mismatch toh `false`, warna dono andar.

Jab `l >= r` ho jaaye, toh beech tak sab match ho chuka, answer `true`. Cleaned string kabhi banti hi nahi, isliye O(1) space. Beech ka akela character (odd length) kabhi compare nahi hota, aur zaroorat bhi nahi: woh khud ka hi mirror hai.

#### Dry run
`s = "a,b B:A"` (index: 0 `a`, 1 `,`, 2 `b`, 3 space, 4 `B`, 5 `:`, 6 `A`)

| Step | l | r | s[l] | s[r] | Action |
|---|---|---|---|---|---|
| 1 | 0 | 6 | a | A | lowercase mein match, l = 1, r = 5 |
| 2 | 1 | 5 | , | : | `,` alphanumeric nahi → l = 2 |
| 3 | 2 | 5 | b | : | `:` alphanumeric nahi → r = 4 |
| 4 | 2 | 4 | b | B | match, l = 3, r = 3 |
| 5 | 3 | 3 | - | - | `l < r` false → return `true` |

#### Java code
```java
class Solution {
    public boolean isPalindrome(String s) {
        int l = 0, r = s.length() - 1;
        while (l < r) {
            char a = s.charAt(l), b = s.charAt(r);
            if (!Character.isLetterOrDigit(a)) {
                l++;                         // skip junk on the left, compare nothing this step
            } else if (!Character.isLetterOrDigit(b)) {
                r--;                         // skip junk on the right
            } else {
                if (Character.toLowerCase(a) != Character.toLowerCase(b)) return false;
                l++;
                r--;
            }
        }
        return true;
    }
}
```

#### Complexity
Time: O(n) — har iteration mein `l` ya `r` (ya dono) kam se kam ek step andar aate hain, toh total ≤ n iterations. Space: O(1) — sirf do indices.

#### Common mistakes
- `Character.isLetter()` use karna. Digits bhi count hote hain: `"0P"` pe `isLetter` wala code `0` ko skip karke `true` de dega, sahi answer `false` hai.
- Case ignore karna bhool jaana (`'A' != 'a'`).
- Skip ko inner loop `while (!Character.isLetterOrDigit(s.charAt(l))) l++;` se likhna bina `l < r` guard ke. `",,"` jaisi string pe index bahar chala jaata hai.
- Pehle cleaned string bana lena aur phir uspe two pointers chalana. Chalega, lekin O(1) space wala point hi kho diya.
:::

::: tutorial two-sum-ii-input-array-is-sorted
#### Problem (apne words mein)
Ek array `numbers` diya hai jo non-decreasing order mein sorted hai, aur ek `target`. Do alag positions dhoondo jinki values ka sum target ho, aur unke **1-based** indices return karo (chhota index pehle). Exactly ek answer guaranteed hai, aur sirf constant extra space use karna hai.

Example: `numbers = [2, 3, 4, 7, 11, 15], target = 10` → `[2, 4]` (3 + 7 = 10).

#### Brute force
Saare pairs check karo: O(n²) time. Ya Arrays & Hashing wala HashMap approach: O(n) time, lekin O(n) space, aur question constant space maang raha hai.

Ek beech ka option: har `numbers[i]` ke liye `target − numbers[i]` ko baaki array mein binary search karo. O(n log n) time, O(1) space. Achha hai, lekin sortedness ka poora fayda nahi uthata.

#### Optimal intuition
Pattern: **Opposite ends on a sorted array**, aur iske peeche concept section wala **elimination argument** hai. `l = 0`, `r = n − 1`:

- Sum chhota hai → `numbers[l]` ka sabse bada possible partner `numbers[r]` tha, woh bhi kam pada. Toh `numbers[l]` kisi bhi pair mein nahi ho sakta → `l++`.
- Sum bada hai → `numbers[r]` ka sabse chhota possible partner `numbers[l]` tha, woh bhi zyada nikla. Toh `numbers[r]` bekaar hai → `r--`.

Har step ek element ko hamesha ke liye hata deta hai, aur answer wala pair kabhi nahi hatta (kyunki hum sirf "prove ho chuke bekaar" elements hataate hain). Isliye n steps mein answer milna pakka hai.

#### Dry run
`numbers = [2, 3, 4, 7, 11, 15], target = 10`

| Step | l | r | numbers[l] + numbers[r] | Decision |
|---|---|---|---|---|
| 1 | 0 | 5 | 2 + 15 = 17 | > 10 → 15 ka sabse chhota partner bhi zyada, r-- |
| 2 | 0 | 4 | 2 + 11 = 13 | > 10 → r-- |
| 3 | 0 | 3 | 2 + 7 = 9 | < 10 → 2 ka sabse bada partner bhi kam, l++ |
| 4 | 1 | 3 | 3 + 7 = 10 | match → return `[2, 4]` (1-based) |

#### Java code
```java
class Solution {
    public int[] twoSum(int[] numbers, int target) {
        int l = 0, r = numbers.length - 1;
        while (l < r) {
            int sum = numbers[l] + numbers[r];
            if (sum == target) {
                return new int[]{l + 1, r + 1};   // the problem wants 1-based indices
            } else if (sum < target) {
                l++;                              // numbers[l] cannot reach target with anyone left
            } else {
                r--;                              // numbers[r] overshoots even with the smallest left
            }
        }
        return new int[0];                        // unreachable: exactly one answer is guaranteed
    }
}
```

#### Complexity
Time: O(n) — har step mein `l` ya `r` ek baar hilta hai, max n − 1 steps. Space: O(1) — sirf do pointers.

#### Common mistakes
- 0-based indices return karna (`[1, 3]`). Is problem mein answer 1-based hai.
- `while (l <= r)` likhna. Jis variant mein answer guaranteed nahi hai, wahan `l == r` pe ek hi element do baar jud jaayega (`[1, 5, 6], target 10` pe galat `[2, 2]`).
- Sorted input ke bawajood HashMap lagana. Kaam karega, lekin interviewer ise "sortedness ka fayda nahi uthaya" maanega, aur O(1) space ki demand bhi toot jaati hai.
- Bade values wale variant mein `int sum` ka overflow bhoolna. Values 10^9 ke paas hon toh `long` lo.
:::

::: tutorial 3sum
#### Problem (apne words mein)
Ek integer array `nums` diya hai. Aise saare **unique** triplets `[a, b, c]` dhoondo (teen alag positions se) jinka sum 0 ho. Same values wala triplet output mein ek hi baar aana chahiye; triplets ka order ya triplet ke andar ka order matter nahi karta.

Example: `[-1, 0, 1, 2, -1, -4]` → `[[-1, -1, 2], [-1, 0, 1]]`. `[0, 0, 0, 0]` → `[[0, 0, 0]]`. `[1, 2, -4]` → `[]`.

#### Brute force
Teen nested loops, har triplet ka sum check. Unique banane ke liye har triplet ko sort karke `Set<List<Integer>>` mein daalo. Time O(n³): n = 3000 pe lagbhag 4.5 × 10^9 operations, TLE pakka.

HashMap wala O(n²) bhi possible hai (ek fix karo, baaki pe Two Sum with set), lekin duplicates hataane ke liye phir bhi set of lists chahiye, jo messy aur memory-heavy hai.

#### Optimal intuition
Pattern: **Sort + fix one + two pointers**. Sort karne ke baad ek element `nums[i]` fix karo. Ab sawaal ban gaya: `i + 1 .. n − 1` mein do numbers dhoondo jinka sum `−nums[i]` ho. Ye exactly sorted Two Sum hai, O(n) mein.

Sirf `i` ke **right** mein kyun dhoondhte hain? Kyunki jis triplet mein `i` se pehle wala koi index hai, woh tab hi mil chuka jab woh pehla index fix hua tha.

Duplicates ke liye do jagah skip:
1. `i` level pe: `nums[i] == nums[i − 1]` ho toh skip, ye value already fix ho chuki.
2. Match milne ke baad: `l` aur `r` dono hilao, aur same values paar karo, taaki agla triplet alag ho.

Pruning: sorted array mein `nums[i] > 0` aate hi break, kyunki aage sab positive hain.

#### Dry run
`nums = [-1, 0, 1, 2, -1, -4]` → sorted `[-4, -1, -1, 0, 1, 2]` (indices 0..5)

| i (value) | l, r | sum | Action |
|---|---|---|---|
| 0 (−4) | 1, 5 | −4 − 1 + 2 = −3 | < 0 → l++ |
| | 2, 5 | −3 | l++ |
| | 3, 5 | −4 + 0 + 2 = −2 | l++ |
| | 4, 5 | −4 + 1 + 2 = −1 | l++ → l == r, stop |
| 1 (−1) | 2, 5 | −1 − 1 + 2 = 0 | add `[-1, -1, 2]`, l = 3, r = 4 (koi duplicate nahi) |
| | 3, 4 | −1 + 0 + 1 = 0 | add `[-1, 0, 1]`, l = 4, r = 3, stop |
| 2 (−1) | - | - | `nums[2] == nums[1]` → skip |
| 3 (0) | 4, 5 | 0 + 1 + 2 = 3 | > 0 → r-- → l == r, stop |

Loop `i < n − 2` tak chalta hai, toh result: `[[-1, -1, 2], [-1, 0, 1]]`.

#### Java code
```java
class Solution {
    public List<List<Integer>> threeSum(int[] nums) {
        Arrays.sort(nums);
        List<List<Integer>> res = new ArrayList<>();
        int n = nums.length;
        for (int i = 0; i < n - 2; i++) {
            if (nums[i] > 0) break;                          // smallest of the three is positive
            if (i > 0 && nums[i] == nums[i - 1]) continue;   // this first value was already fixed
            int l = i + 1, r = n - 1;
            while (l < r) {
                int sum = nums[i] + nums[l] + nums[r];
                if (sum < 0) {
                    l++;
                } else if (sum > 0) {
                    r--;
                } else {
                    res.add(List.of(nums[i], nums[l], nums[r]));
                    l++;
                    r--;
                    while (l < r && nums[l] == nums[l - 1]) l++;   // skip equal second values
                    while (l < r && nums[r] == nums[r + 1]) r--;   // skip equal third values
                }
            }
        }
        return res;
    }
}
```

#### Complexity
Time: O(n²) — sort O(n log n), phir har `i` ke liye O(n) ka two-pointer pass. Space: O(1) extra (output ko chhod ke; Java ka primitive sort O(log n) stack use karta hai).

#### Common mistakes
- Skip ke liye `nums[i] == nums[i + 1]` (agla) check karna. Isse value ki pehli occurrence hi skip ho jaati hai aur `[-1, -1, 2]` jaise triplets miss ho jaate hain.
- Match ke baad sirf ek pointer hilana, ya skip loops mein `l < r` guard bhoolna (index bahar).
- Pruning `nums[i] >= 0` pe break karna. `[0, 0, 0]` miss ho jaayega.
- Dedupe ke liye `HashSet<List<Integer>>` pe bharosa karna. Answer sahi aayega, lekin interviewer duplicate-skip logic hi dekhna chahta hai, aur ye slow bhi hai.
:::

::: tutorial container-with-most-water
#### Problem (apne words mein)
Array `height` mein har index `i` pe ek vertical line hai jiski oonchai `height[i]` hai. Koi do lines chuno; woh x-axis ke saath milke ek container banati hain jismein `min(height[i], height[j]) × (j − i)` paani aata hai. Maximum kitna paani rakh sakte ho? (Container tilt nahi hota, aur beech ki lines rukawat nahi hain.)

Example: `[1, 8, 6, 2, 5, 4, 8, 3, 7]` → `49` (index 1 aur 8: min(8, 7) × 7).

#### Brute force
Saare pairs `(i, j)` ka area nikaalo aur max lo. O(n²) time, O(1) space. n = 10^5 pe 5 × 10^9 pairs, TLE.

#### Optimal intuition
Pattern: **Opposite ends, chhoti deewar khiskao**. Sabse chaudi width se start karo: `l = 0`, `r = n − 1`. Area nikaalo, phir socho kaunsi deewar ka kaam khatam ho chuka hai.

Maan lo `height[l] ≤ height[r]`. `l` ko kisi bhi andar wali line `r' < r` ke saath jodoge toh:
- width `r' − l` abhi wali se kam hogi, aur
- height `min(height[l], height[r'])` ≤ `height[l]`, yaani abhi wali height se zyada nahi.

Toh `l` ke saath banne wala koi bhi bacha hua container abhi wale se bada nahi ho sakta. `l` ka best answer already dekh liya → `l++`. Lambi deewar (`r`) ko khiskaate toh width ghatti aur height phir bhi chhoti deewar (`l`) hi decide karti, koi fayda nahi. Dono barabar hon toh kisi ko bhi khiskao: dono ka kaam khatam ho chuka hai.

Ye wahi elimination argument hai: har step ek line ko uske saare bache hue pairs ke saath discard karta hai.

#### Dry run
`height = [1, 8, 6, 2, 5, 4, 8, 3, 7]`

| Step | l (h) | r (h) | area = min × width | best | Move |
|---|---|---|---|---|---|
| 1 | 0 (1) | 8 (7) | 1 × 8 = 8 | 8 | 1 < 7 → l++ |
| 2 | 1 (8) | 8 (7) | 7 × 7 = 49 | 49 | 7 chhota → r-- |
| 3 | 1 (8) | 7 (3) | 3 × 6 = 18 | 49 | r-- |
| 4 | 1 (8) | 6 (8) | 8 × 5 = 40 | 49 | barabar → r-- |
| 5 | 1 (8) | 5 (4) | 4 × 4 = 16 | 49 | r-- |
| 6 | 1 (8) | 4 (5) | 5 × 3 = 15 | 49 | r-- |
| 7 | 1 (8) | 3 (2) | 2 × 2 = 4 | 49 | r-- |
| 8 | 1 (8) | 2 (6) | 6 × 1 = 6 | 49 | r-- → l == r, stop |

Answer: 49. 36 pairs mein se sirf 8 check kiye.

#### Java code
```java
class Solution {
    public int maxArea(int[] height) {
        int l = 0, r = height.length - 1, best = 0;
        while (l < r) {
            int h = Math.min(height[l], height[r]);
            best = Math.max(best, h * (r - l));
            if (height[l] < height[r]) {
                l++;              // every container using l with a closer r is smaller: l is done
            } else {
                r--;              // symmetric: r is done (on a tie, either side is done)
            }
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — har step mein ek pointer andar, max n − 1 steps. Space: O(1).

#### Common mistakes
- Lambi deewar ko khiskana ("badi height dhoondhenge"). Height chhoti deewar decide karti hai, toh ye kabhi help nahi karta aur answer miss ho sakta hai.
- Area mein `max(height[l], height[r])` lena. Paani chhoti deewar tak hi bharta hai.
- Pointer khiskane ke baad area nikaalna, ya `best` update karna bhool jaana. Pehle current pair ka area, phir move.
- Ye maan lena ki ye Trapping Rain Water jaisa hai. Yahan sirf do lines ke beech ka ek container hai, beech ki lines ignore hoti hain.
:::

::: tutorial trapping-rain-water
#### Problem (apne words mein)
Array `height` mein har index pe width 1 ka ek bar hai (elevation map). Baarish ke baad bars ke beech gaddhon mein paani ruk jaata hai. Total kitni units paani rukega?

Example: `[2, 0, 3, 1, 0, 2]` → `5` (index 1 pe 2 units, index 3 pe 1, index 4 pe 2).

#### Brute force
Kisi index `i` pe paani ka level = `min(i ke left mein sabse oonchi deewar, i ke right mein sabse oonchi deewar)` (dono mein `i` khud bhi shaamil). Paani = level − `height[i]`. Brute force har `i` ke liye left aur right scan karke max nikaalta hai: O(n²) time, O(1) space.

Better: Prefix Sum topic aur Arrays & Hashing wale "prefix & suffix" idea se `leftMax[]` (aage se) aur `rightMax[]` (peeche se) arrays pehle bana lo. Phir har index O(1) mein. O(n) time, lekin O(n) space.

#### Optimal intuition
Pattern: **Left/right max with two pointers**. Hume har index pe `min(leftMax, rightMax)` chahiye, dono ka exact value nahi. Bas ye pata hona chahiye ki **kaunsa chhota hai**.

`l = 0`, `r = n − 1`, aur `leftMax` (l tak ka max), `rightMax` (r tak ka max) track karo. Hum hamesha **chhoti deewar wala pointer** khiskate hain. Iska side effect ye hai ki ab tak jo bhi bars cross hue, woh sab current badi deewar se chhote ya barabar the. Toh jab `height[l] < height[r]` hai:

- `leftMax ≤ height[r]`, aur `l` ke right mein asli max kam se kam `height[r]` hai.
- Matlab `l` pe level = `min(leftMax, asliRightMax) = leftMax`. Right side ka exact max jaanne ki zaroorat hi nahi!
- Toh `leftMax` update karo, `leftMax − height[l]` paani jodo, `l++`.

Ulta case (`height[l] >= height[r]`) bilkul symmetric hai: `r` pe level `rightMax` hai. Har index ek hi baar process hota hai, O(1) space mein.

#### Dry run
`height = [2, 0, 3, 1, 0, 2]`

| Step | l (h) | r (h) | Kaunsi side | Max update | Paani jodo | Total |
|---|---|---|---|---|---|---|
| 1 | 0 (2) | 5 (2) | 2 < 2 nahi → right | rightMax = 2 | 2 − 2 = 0 | 0 |
| 2 | 0 (2) | 4 (0) | right | rightMax = 2 | 2 − 0 = 2 | 2 |
| 3 | 0 (2) | 3 (1) | right | rightMax = 2 | 2 − 1 = 1 | 3 |
| 4 | 0 (2) | 2 (3) | 2 < 3 → left | leftMax = 2 | 2 − 2 = 0 | 3 |
| 5 | 1 (0) | 2 (3) | left | leftMax = 2 | 2 − 0 = 2 | 5 |
| 6 | 2 | 2 | `l == r`, stop | - | - | 5 |

Index 2 (sabse oonchi deewar) kabhi process nahi hua, aur zaroorat bhi nahi: sabse oonchi deewar ke upar paani ruk hi nahi sakta.

#### Java code
```java
class Solution {
    public int trap(int[] height) {
        int l = 0, r = height.length - 1;
        int leftMax = 0, rightMax = 0, water = 0;
        while (l < r) {
            if (height[l] < height[r]) {
                // a wall at least height[r] >= leftMax exists on the right, so leftMax is the level at l
                leftMax = Math.max(leftMax, height[l]);
                water += leftMax - height[l];
                l++;
            } else {
                // symmetric: a wall at least height[l] >= rightMax exists on the left
                rightMax = Math.max(rightMax, height[r]);
                water += rightMax - height[r];
                r--;
            }
        }
        return water;
    }
}
```

#### Complexity
Time: O(n) — har index ek baar process hota hai. Space: O(1) — chaar variables, koi array nahi.

#### Common mistakes
- Max update karne se pehle paani jodna. `leftMax − height[l]` negative ho sakta hai jab `height[l]` naya max ho. Pehle `max` update, phir paani.
- Badi deewar wali side process karna. Uska level abhi pakka nahi hai, kyunki doosri side ka asli max chhota bhi ho sakta hai.
- Level ke liye `max(leftMax, rightMax)` lena. Paani hamesha chhoti boundary tak bharta hai.
- Prefix/suffix wale O(n)-space solution pe ruk jaana. Interview mein pehle woh batao (achha stepping stone hai), phir O(1) space pe upgrade karo. Ek monotonic stack approach bhi hai, woh Stack topic mein aayega.
:::

::: tutorial remove-duplicates-from-sorted-array
#### Problem (apne words mein)
Ek non-decreasing sorted integer array diya hai. Use **in-place** aise badlo ki har distinct value sirf ek baar aaye, original order mein, array ke shuru mein. Distinct values ki ginti `k` return karo. `k` ke baad array mein kya bacha hai, woh matter nahi karta. Naya array banana allowed nahi.

Example: `[1, 1, 2, 3, 3]` → return `3`, aur array ka shuru `[1, 2, 3, ...]`.

#### Brute force
Har duplicate milne pe baaki saare elements ko ek step left shift karo (jaise `ArrayList.remove`). Bahut saare duplicates hon toh O(n²). Ya `LinkedHashSet` mein daal ke wapas likho: O(n) time lekin O(n) extra space, jo question mana kar raha hai.

#### Optimal intuition
Pattern: **Read/write pointers**. Array sorted hai, toh duplicates hamesha paas-paas hain. Ek value "nayi" tabhi hai jab woh **last likhi hui value** (`nums[w − 1]`) se alag ho.

- `w` = agli jagah jahan nayi value likhni hai. Pehla element hamesha unique hai, toh `w = 1` se start.
- `r` = 1 se end tak scan. `nums[r] != nums[w − 1]` ho toh `nums[w] = nums[r]`, `w++`.

Invariant: `nums[0 .. w − 1]` mein ab tak ki saari distinct values sorted order mein hain. `w ≤ r` hamesha, toh kuch bhi unread overwrite nahi hota. End mein `w` hi answer hai.

#### Dry run
`nums = [1, 1, 2, 3, 3]`, start `w = 1`

| r | nums[r] | nums[w − 1] | Nayi value? | Action | w | Array |
|---|---|---|---|---|---|---|
| 1 | 1 | 1 | nahi | skip | 1 | [1, 1, 2, 3, 3] |
| 2 | 2 | 1 | haan | nums[1] = 2 | 2 | [1, 2, 2, 3, 3] |
| 3 | 3 | 2 | haan | nums[2] = 3 | 3 | [1, 2, 3, 3, 3] |
| 4 | 3 | 3 | nahi | skip | 3 | [1, 2, 3, 3, 3] |

Return `3`. Pehle teen slots `[1, 2, 3]` hain; baaki kuch bhi ho, farak nahi padta.

#### Java code
```java
class Solution {
    public int removeDuplicates(int[] nums) {
        if (nums.length == 0) return 0;
        int w = 1;                                  // nums[0..w-1] holds the distinct values so far
        for (int r = 1; r < nums.length; r++) {
            if (nums[r] != nums[w - 1]) {           // differs from the last value we kept
                nums[w++] = nums[r];
            }
        }
        return w;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1) — in-place, sirf do indices.

#### Common mistakes
- `w = 0` se start karke `nums[w − 1]` padhna → index −1, exception.
- Empty array ka case na sochna. LeetCode pe n ≥ 1 hai, lekin interview mein bolna chahiye.
- `k` ki jagah array ki poori length return karna, ya `k` ke baad wale slots ko "saaf" karne mein time lagana (zaroorat nahi).
- Ye na pehchaanna ki ye trick sirf **sorted** input pe kaam karti hai. Unsorted mein duplicates door-door ho sakte hain, wahan HashSet chahiye.
:::

::: practice move-zeroes
@hint
Ek pointer yaad rakhe ki agla non-zero kahan jaana chahiye, doosra array scan kare. Kya zeros ko alag se handle karna padega, ya woh apne aap peeche chale jaayenge?
@approach
**Read/write with swap**. `w` = agle non-zero ki jagah. `r` se scan karo; non-zero mile toh `nums[w]` aur `nums[r]` swap karo, `w++`. Non-zeros apne relative order mein aage aa jaate hain aur zeros khud peeche dhakel diye jaate hain. Overwrite karke end mein zeros bharna bhi sahi hai, lekin swap wala ek hi pass mein kaam khatam karta hai. Follow-up "writes kam karo": `w != r` ho tabhi swap karo.

Time: O(n). Space: O(1).

```java
class Solution {
    public void moveZeroes(int[] nums) {
        int w = 0;                       // nums[0..w-1] = non-zeros in original order
        for (int r = 0; r < nums.length; r++) {
            if (nums[r] != 0) {
                int t = nums[w];
                nums[w] = nums[r];
                nums[r] = t;
                w++;
            }
        }
    }
}
```
:::

::: practice merge-sorted-array
@hint
`nums1` ke end mein khaali jagah hai. Aage se likhoge toh kya kharab hoga? Sabse bada element final array mein kahan jaayega, ye tumhe pakka pata hai.
@approach
**Merge from the back**. Teen pointers: `i = m − 1` (nums1 ka last real element), `j = n − 1` (nums2 ka last), `k = m + n − 1` (likhne ki jagah). Jo bada ho woh `nums1[k]` mein, uska pointer peeche. Loop `j >= 0` tak; nums2 khatam hote hi nums1 ke bache elements already sahi jagah hain. `i >= 0` check zaroori hai, warna m = 0 ya nums1 pehle khatam hone pe index −1. Writer kabhi unread data ko nahi kuchalta, kyunki `k = i + j + 1 > i` jab tak `j ≥ 0`.

Time: O(m + n). Space: O(1).

```java
class Solution {
    public void merge(int[] nums1, int m, int[] nums2, int n) {
        int i = m - 1, j = n - 1, k = m + n - 1;
        while (j >= 0) {
            if (i >= 0 && nums1[i] > nums2[j]) nums1[k--] = nums1[i--];
            else nums1[k--] = nums2[j--];
        }
    }
}
```
:::

::: practice squares-of-a-sorted-array
@hint
Negative numbers ke squares bade ho jaate hain, toh squares ka order toot jaata hai. Sabse bada square array ke beech se aayega ya kinaaron se?
@approach
**Opposite ends, fill from back**. Sabse bada square hamesha ya toh sabse left wale (sabse negative) ka hai ya sabse right wale ka. `l = 0`, `r = n − 1`; `|nums[l]|` aur `|nums[r]|` compare karo, bade ka square result ke end mein (`k = n − 1` se neeche) daalo aur uska pointer andar karo. Brute force (square karke sort) O(n log n) hai; ye O(n).

Time: O(n). Space: O(1) extra (output array chhod ke).

```java
class Solution {
    public int[] sortedSquares(int[] nums) {
        int n = nums.length;
        int[] res = new int[n];
        int l = 0, r = n - 1;
        for (int k = n - 1; k >= 0; k--) {          // biggest square goes last
            if (Math.abs(nums[l]) > Math.abs(nums[r])) {
                res[k] = nums[l] * nums[l];
                l++;
            } else {
                res[k] = nums[r] * nums[r];
                r--;
            }
        }
        return res;
    }
}
```
:::

::: practice sort-colors
@hint
Sirf teen values, ek pass, in-place, aur library sort mana hai. Array ko chaar hisson mein socho: pakke 0s, pakke 1s, abhi unknown, pakke 2s. Kitne pointers chahiye?
@approach
**Dutch national flag**. `low = 0`, `mid = 0`, `high = n − 1`; loop `while (mid <= high)`:
- `nums[mid] == 0` → swap(low, mid), `low++`, `mid++`.
- `nums[mid] == 1` → `mid++`.
- `nums[mid] == 2` → swap(mid, high), `high--`. `mid` mat badhao, kyunki high se aaya element abhi unknown hai.

Counting sort (pehle gino, phir likho) bhi O(n) hai lekin do pass leta hai; interviewer aksar one-pass maangta hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public void sortColors(int[] nums) {
        int low = 0, mid = 0, high = nums.length - 1;
        while (mid <= high) {
            if (nums[mid] == 0) swap(nums, low++, mid++);
            else if (nums[mid] == 1) mid++;
            else swap(nums, mid, high--);   // the element arriving at mid is unseen: re-check it
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i];
        a[i] = a[j];
        a[j] = t;
    }
}
```
:::

::: practice 4sum
@hint
3Sum mein ek element fix kiya tha. Yahan kitne fix karoge? Aur 10^9 jitne bade chaar numbers jodne par `int` ka kya haal hoga?
@approach
**Sort + fix two + two pointers**. Sort karo; do nested loops `a` aur `b` (dono pe duplicate skip: `a > 0 && nums[a] == nums[a − 1]`, aur `b > a + 1 && nums[b] == nums[b − 1]`). Andar `l = b + 1`, `r = n − 1` pe two pointers. Sum ko `long` mein nikaalo, kyunki chaar values ka sum `int` overflow kar sakta hai. Match pe dono pointers hilao aur equal values skip karo, bilkul 3Sum ki tarah.

Time: O(n³). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public List<List<Integer>> fourSum(int[] nums, int target) {
        Arrays.sort(nums);
        List<List<Integer>> res = new ArrayList<>();
        int n = nums.length;
        for (int a = 0; a < n - 3; a++) {
            if (a > 0 && nums[a] == nums[a - 1]) continue;
            for (int b = a + 1; b < n - 2; b++) {
                if (b > a + 1 && nums[b] == nums[b - 1]) continue;
                int l = b + 1, r = n - 1;
                while (l < r) {
                    long sum = (long) nums[a] + nums[b] + nums[l] + nums[r];   // can exceed int
                    if (sum < target) {
                        l++;
                    } else if (sum > target) {
                        r--;
                    } else {
                        res.add(List.of(nums[a], nums[b], nums[l], nums[r]));
                        l++;
                        r--;
                        while (l < r && nums[l] == nums[l - 1]) l++;
                        while (l < r && nums[r] == nums[r + 1]) r--;
                    }
                }
            }
        }
        return res;
    }
}
```
:::

::: practice 3sum-closest
@hint
3Sum ka hi dhaancha hai, bas "sum == 0" ki jagah "target se kitna door hai" track karna hai. Pointer kis taraf jaaye, ye sum aur target ka comparison batayega.
@approach
**Sort + fix one + two pointers**. Sort karo, `i` fix karo, `l = i + 1`, `r = n − 1`. Har sum pe `|sum − target|` ko best se compare karke update karo. `sum < target` → `l++`; `sum > target` → `r--`; barabar → turant return (isse paas kuch ho hi nahi sakta). `best` ko pehle teen elements ke sum se initialize karo, `Integer.MAX_VALUE` se nahi, warna `best − target` overflow ho sakta hai.

Time: O(n²). Space: O(1).

```java
class Solution {
    public int threeSumClosest(int[] nums, int target) {
        Arrays.sort(nums);
        int n = nums.length;
        int best = nums[0] + nums[1] + nums[2];
        for (int i = 0; i < n - 2; i++) {
            int l = i + 1, r = n - 1;
            while (l < r) {
                int sum = nums[i] + nums[l] + nums[r];
                if (Math.abs(sum - target) < Math.abs(best - target)) best = sum;
                if (sum < target) l++;
                else if (sum > target) r--;
                else return sum;                     // exact hit: cannot do better
            }
        }
        return best;
    }
}
```
:::

::: practice boats-to-save-people
@hint
Ek boat mein max 2 log, aur weight limit hai. Sabse bhaari insaan ko kisi na kisi boat mein jaana hi hai. Uske saath kise bhejna sabse "sasta" padega?
@approach
**Sort + greedy pairing**. Sort karo; `l` = sabse halka, `r` = sabse bhaari. Har round mein bhaari wala boat leta hai (`r--`, `boats++`), aur agar `people[l] + people[r] <= limit` hai toh halka bhi saath chala jaata hai (`l++`). Safe kyun: agar sabse halka bhi bhaari ke saath fit nahi hota, toh koi bhi nahi hoga, bhaari ko akela jaana hi hai. Aur fit hota hai toh halke ko saath bhejna kabhi nuksaan nahi karta (exchange argument). Condition `l <= r` hai, kyunki akela bacha insaan bhi ek boat leta hai.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int numRescueBoats(int[] people, int limit) {
        Arrays.sort(people);
        int l = 0, r = people.length - 1, boats = 0;
        while (l <= r) {
            if (people[l] + people[r] <= limit) l++;   // the lightest rides along
            r--;                                        // the heaviest always leaves now
            boats++;
        }
        return boats;
    }
}
```
:::

::: practice valid-palindrome-ii
@hint
Normal palindrome check chalao. Pehla mismatch milte hi tumhare paas sirf do options bachte hain. Kaunse?
@approach
**Opposite ends with one skip**. `l`, `r` se compare karo. Pehle mismatch `(l, r)` pe ya toh `s[l]` hatao ya `s[r]`: answer = `isPal(l + 1, r) || isPal(l, r − 1)`. Sirf pehle mismatch pe branch karna kaafi hai, kyunki us se pehle ke saare pairs match ho chuke hain aur ek hi deletion allowed hai. Har mismatch pe recursively dono branches khologe (jab k deletions allowed hon) toh exponential ho jaata hai, yahan zaroorat nahi.

Time: O(n). Space: O(1).

```java
class Solution {
    public boolean validPalindrome(String s) {
        int l = 0, r = s.length() - 1;
        while (l < r) {
            if (s.charAt(l) != s.charAt(r)) {
                return isPal(s, l + 1, r) || isPal(s, l, r - 1);   // drop the left or the right char
            }
            l++;
            r--;
        }
        return true;
    }

    private boolean isPal(String s, int l, int r) {
        while (l < r) {
            if (s.charAt(l++) != s.charAt(r--)) return false;
        }
        return true;
    }
}
```
:::

::: practice is-subsequence
@hint
`s` ke characters `t` mein usi order mein milne chahiye (beech mein gap chalega). Agar `s[i]` ka match `t` mein jaldi mil raha hai, toh kya use turant le lena chahiye?
@approach
**Two sequences, one pointer each**. `i` on `s`, `j` on `t`. `j` har step aage; `s[i] == t[j]` ho toh `i++`. End mein `i == s.length()` toh true. Jaldi wala match lena safe hai, kyunki isse `s` ke baaki characters ke liye `t` mein zyada se zyada jagah bachti hai. Follow-up (bahut saare `s`, ek hi `t`): `t` ke har character ki positions ki list pehle bana lo, phir har `s[i]` ke liye "current position ke baad agli position" binary search se dhoondho (Binary Search topic).

Time: O(|t|). Space: O(1).

```java
class Solution {
    public boolean isSubsequence(String s, String t) {
        int i = 0;
        for (int j = 0; j < t.length() && i < s.length(); j++) {
            if (s.charAt(i) == t.charAt(j)) i++;    // greedy: take the earliest match
        }
        return i == s.length();
    }
}
```
:::

::: practice remove-duplicates-from-sorted-array-ii
@hint
Read/write template hi hai, bas ab har value max 2 baar reh sakti hai. Naya element likhne se pehle **written region** ke kis element se compare karoge taaki teesri copy na jaaye?
@approach
**Read/write pointers**. `w` = write index. Element `x` ko rakho agar `w < 2` ya `x != nums[w − 2]`. Array sorted hai, toh agar `nums[w − 2] == x` hai, matlab written region ke last do slots already `x` hain, teesri copy nahi chahiye. Comparison written region se hi karo (concept section wali warning yaad karo). General rule: max k copies → `w < k || x != nums[w − k]`.

Time: O(n). Space: O(1).

```java
class Solution {
    public int removeDuplicates(int[] nums) {
        int w = 0;
        for (int x : nums) {
            if (w < 2 || x != nums[w - 2]) nums[w++] = x;   // compare with the WRITTEN region
        }
        return w;
    }
}
```
:::

::: practice remove-element
@hint
Order matter nahi karta aur `k` ke baad kya bacha hai woh bhi nahi. Concept section ka read/write template seedha lag jaata hai.
@approach
**Read/write pointers**. Har `x != val` ko `nums[w++]` mein likho, end mein `w` return. Alternative jab `val` bahut kam baar aata ho: `nums[i] == val` mile toh use last element se replace karo aur length ghatao (writes kam hote hain, order bigadta hai, jo yahan allowed hai).

Time: O(n). Space: O(1).

```java
class Solution {
    public int removeElement(int[] nums, int val) {
        int w = 0;
        for (int x : nums) {
            if (x != val) nums[w++] = x;
        }
        return w;
    }
}
```
:::

::: practice reverse-string
@hint
Pehla aur aakhri character jagah badlenge, phir doosra aur second-last... kab rukna hai?
@approach
**Opposite ends swap**. `l = 0`, `r = n − 1`, swap karo aur dono andar, jab tak `l < r`. In-place hai, O(1) extra. Recursion se bhi ho jaata hai lekin O(n) stack lagta hai, jo "O(1) extra memory" wali condition todta hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public void reverseString(char[] s) {
        for (int l = 0, r = s.length - 1; l < r; l++, r--) {
            char t = s[l];
            s[l] = s[r];
            s[r] = t;
        }
    }
}
```
:::

::: practice reverse-vowels-of-a-string
@hint
Reverse String jaisa hi hai, bas consonants apni jagah rehte hain. Har pointer ko kab rukna chahiye? Uppercase vowels bhi yaad rakhna.
@approach
**Opposite ends swap with skipping**. String ko `char[]` banao. `l` ko aage karo jab tak vowel na mile, `r` ko peeche jab tak vowel na mile (dono skip loops mein `l < r` guard). Phir swap aur dono andar. Vowel check dono cases ke liye: `"aeiouAEIOU".indexOf(c) >= 0` (ya `boolean[128]` lookup).

Time: O(n). Space: O(n) (Java String immutable hai, toh char array banana padta hai).

```java
class Solution {
    public String reverseVowels(String s) {
        char[] c = s.toCharArray();
        int l = 0, r = c.length - 1;
        while (l < r) {
            while (l < r && !isVowel(c[l])) l++;
            while (l < r && !isVowel(c[r])) r--;
            char t = c[l];
            c[l] = c[r];
            c[r] = t;
            l++;
            r--;
        }
        return new String(c);
    }

    private boolean isVowel(char ch) {
        return "aeiouAEIOU".indexOf(ch) >= 0;
    }
}
```
:::

::: practice backspace-string-compare
@hint
Stack se easy hai, lekin O(1) space mein? `#` apne se **pehle** wale character ko mitaata hai. String ko kis direction se padhoge toh pata rahega ki kaunsa character bachega?
@approach
**Backward scan on two strings**. Dono strings ke end se pointer. Helper: `skip` count rakho; `#` mile toh `skip++`, normal character pe `skip > 0` ho toh use mitao (`skip--`), warna yahi agla bacha hua character hai. Dono strings ka agla bacha character compare karo; ek khatam aur doosri nahi → false. Brute force: `StringBuilder` ko stack ki tarah use karke dono final strings banao (O(n) space).

Time: O(n + m). Space: O(1).

```java
class Solution {
    public boolean backspaceCompare(String s, String t) {
        int i = s.length() - 1, j = t.length() - 1;
        while (i >= 0 || j >= 0) {
            i = nextKept(s, i);
            j = nextKept(t, j);
            if (i < 0 || j < 0) return i < 0 && j < 0;   // both must run out together
            if (s.charAt(i) != t.charAt(j)) return false;
            i--;
            j--;
        }
        return true;
    }

    // Moving left from index i, returns the index of the next char that survives backspaces (or -1).
    private int nextKept(String str, int i) {
        int skip = 0;
        while (i >= 0) {
            if (str.charAt(i) == '#') {
                skip++;
                i--;
            } else if (skip > 0) {
                skip--;
                i--;
            } else {
                break;
            }
        }
        return i;
    }
}
```
:::

::: practice sort-array-by-parity
@hint
Andar ka order matter nahi karta. Left side pe odd mila aur right side pe even mila, toh kya karoge?
@approach
**Partition from two ends**. `l` left se: even hai toh theek, `l++`. `r` right se: odd hai toh theek, `r--`. Dono galat jagah pe hon toh swap. Read/write version bhi chalta hai: even mile toh `swap(w++, r)`. Negative numbers wale variant mein `x % 2 == 1` fail karta hai (`−3 % 2 == −1`), wahan `(x & 1) == 1` ya `x % 2 != 0` likho.

Time: O(n). Space: O(1).

```java
class Solution {
    public int[] sortArrayByParity(int[] nums) {
        int l = 0, r = nums.length - 1;
        while (l < r) {
            if (nums[l] % 2 == 0) {
                l++;                       // already on the correct (even) side
            } else if (nums[r] % 2 != 0) {
                r--;                       // already on the correct (odd) side
            } else {
                int t = nums[l];           // odd on the left, even on the right: swap
                nums[l] = nums[r];
                nums[r] = t;
                l++;
                r--;
            }
        }
        return nums;
    }
}
```
:::

::: practice merge-strings-alternately
@hint
Har string pe ek pointer, baari-baari se ek-ek character. Ek string jaldi khatam ho jaaye toh doosri ka bacha hissa?
@approach
**Two sequences, one pointer each**. `StringBuilder` lo; jab tak koi bhi string bachi hai, `word1` mein character bacha ho toh append, phir `word2` ka. Bacha hua tail apne aap aa jaata hai. Loop mein `String +=` mat karo, har baar nayi string banti hai (O(n²)).

Time: O(m + n). Space: O(m + n) output ke liye.

```java
class Solution {
    public String mergeAlternately(String word1, String word2) {
        StringBuilder sb = new StringBuilder(word1.length() + word2.length());
        int i = 0, j = 0;
        while (i < word1.length() || j < word2.length()) {
            if (i < word1.length()) sb.append(word1.charAt(i++));
            if (j < word2.length()) sb.append(word2.charAt(j++));
        }
        return sb.toString();
    }
}
```
:::

::: practice max-number-of-k-sum-pairs
@hint
Har operation mein do numbers hatate ho jinka sum k ho. Sorted array pe Two Sum II wala pointer logic yaad karo, bas pehla match milne pe rukna nahi hai.
@approach
**Sort + opposite ends**. Sort karo. `sum == k` → `ops++`, dono pointers andar. `sum < k` → `l++`; `sum > k` → `r--`. Match ko turant le lena safe hai: elimination argument wahi hai, aur ek matched pair ko lene se kisi aur pair ka mauka nahi chhinta jo answer badha sake. Alternative: HashMap counts, ek pass, average O(n): `x` ke liye `k − x` ka count > 0 ho toh `ops++` aur us count ko ghatao, warna `x` ka count badhao.

Time: O(n log n). Space: O(1) extra (sort ke alawa).

```java
class Solution {
    public int maxOperations(int[] nums, int k) {
        Arrays.sort(nums);
        int l = 0, r = nums.length - 1, ops = 0;
        while (l < r) {
            long sum = (long) nums[l] + nums[r];   // up to 2 * 10^9: fits in int, but barely
            if (sum == k) {
                ops++;
                l++;
                r--;
            } else if (sum < k) {
                l++;
            } else {
                r--;
            }
        }
        return ops;
    }
}
```
:::

::: practice valid-triangle-number
@hint
Sorted sides `a ≤ b ≤ c` ke liye teen triangle conditions mein se sirf ek check karni padti hai. Kaunsi? Ab sabse badi side fix karke baaki do ko ek saath kaise ginoge?
@approach
**Sort + fix largest + two pointers**. Sort karo. `a ≤ b ≤ c` mein triangle tabhi banta hai jab `a + b > c` (baaki do conditions apne aap sahi). Sabse badi side `k` ko end se fix karo; `l = 0`, `r = k − 1`. Agar `nums[l] + nums[r] > nums[k]`, toh `l .. r − 1` ka har element bhi `r` ke saath kaam karega (woh `nums[l]` se bade ya barabar hain) → `count += r − l`, `r--`. Warna `l++`. Largest fix karne se condition "sum > fixed value" ban jaati hai, jo sorted pointers ke saath monotonic hai. Zero length sides apne aap fail ho jaati hain.

Time: O(n²). Space: O(1) extra.

```java
class Solution {
    public int triangleNumber(int[] nums) {
        Arrays.sort(nums);
        int count = 0;
        for (int k = nums.length - 1; k >= 2; k--) {      // nums[k] is the largest side
            int l = 0, r = k - 1;
            while (l < r) {
                if (nums[l] + nums[r] > nums[k]) {
                    count += r - l;                       // every i in [l, r-1] also works with r
                    r--;
                } else {
                    l++;
                }
            }
        }
        return count;
    }
}
```
:::

::: practice number-of-subsequences-that-satisfy-the-given-sum-condition
@hint
Is condition mein sirf subsequence ka min aur max matter karte hain, toh kya sort karna safe hai? Min fix karo: max kitna bada ho sakta hai, aur beech ke elements kitne tareekon se chune ja sakte hain?
@approach
**Sort + opposite ends + powers of 2**. Subsequence ko ek subset samjho; condition sirf min + max pe hai, toh sort karne se count nahi badalta. `l` = min, `r` = sabse bada allowed max. Agar `nums[l] + nums[r] <= target`: `nums[l]` ko min maan ke, `l + 1 .. r` ke har element ko lo ya chhodo → `2^(r − l)` subsequences. Jodo aur `l++`. Warna `r--` (ye max kisi bhi bache min ke saath zyada hai). `l <= r` rakho, kyunki single element subsequence (`2 × nums[l] <= target`) bhi count hota hai (`2^0 = 1`). Powers of 2 pehle se mod `10^9 + 7` ke saath bana lo.

Time: O(n log n). Space: O(n) powers ke liye.

```java
class Solution {
    public int numSubseq(int[] nums, int target) {
        final int MOD = 1_000_000_007;
        Arrays.sort(nums);
        int n = nums.length;
        int[] pow2 = new int[n];
        pow2[0] = 1;
        for (int i = 1; i < n; i++) pow2[i] = pow2[i - 1] * 2 % MOD;   // < 2 * MOD, fits in int
        int l = 0, r = n - 1, count = 0;
        while (l <= r) {
            if (nums[l] + nums[r] <= target) {
                count = (count + pow2[r - l]) % MOD;   // nums[l] is the min; each of l+1..r is in or out
                l++;
            } else {
                r--;                                   // nums[r] is too big for every remaining min
            }
        }
        return count;
    }
}
```
:::

::: practice bag-of-tokens
@hint
Score kamaane ke liye sabse sasta token khelna, aur power wapas paane ke liye sabse mehenga token kurbaan karna. Kab face-down khelna worth it hai, aur kya last move hamesha faayde ka hota hai?
@approach
**Sort + greedy from both ends**. Sort karo; `l` = sabse sasta, `r` = sabse mehenga. Power kaafi hai toh `tokens[l]` face-up khelo (power ghatao, score++, `best` update). Nahi hai aur score > 0 hai toh `tokens[r]` face-down (power badhao, score−−). Dono nahi ho sakte toh ruk jao. `best` alag se track karo, kyunki end mein kiya gaya face-down move score ghata ke kuch wapas nahi deta. Condition `l <= r` hai, kyunki `l == r` pe bhi ek token bacha hai jo face-up khela ja sakta hai.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int bagOfTokensScore(int[] tokens, int power) {
        Arrays.sort(tokens);
        int l = 0, r = tokens.length - 1, score = 0, best = 0;
        while (l <= r) {
            if (power >= tokens[l]) {
                power -= tokens[l++];       // cheapest token buys a point
                score++;
                best = Math.max(best, score);
            } else if (score > 0) {
                power += tokens[r--];       // trade a point for the most power
                score--;
            } else {
                break;
            }
        }
        return best;
    }
}
```
:::

::: practice minimize-maximum-pair-sum-in-array
@hint
Sabse bada number kisi na kisi ke saath jodi banayega. Uske saath kise jodna chahiye taaki uska pair sum sabse chhota rahe? Phir baaki array pe wahi soch.
@approach
**Sort + pair ends**. Sort karke `nums[i]` ko `nums[n − 1 − i]` ke saath jodo, answer in pairs ka max sum. Exchange argument: agar sabse bade ko sabse chhote ke alawa kisi aur ke saath jodo, toh sabse chhote ko swap karke laane se koi bhi pair sum bada nahi hota. Values chhoti range mein hain (≤ 10^5), toh counting sort se O(n + V) bhi ho sakta hai.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int minPairSum(int[] nums) {
        Arrays.sort(nums);
        int best = 0;
        for (int l = 0, r = nums.length - 1; l < r; l++, r--) {
            best = Math.max(best, nums[l] + nums[r]);   // smallest with largest
        }
        return best;
    }
}
```
:::

::: practice shortest-unsorted-continuous-subarray
@hint
Sorted copy se compare karna O(n log n) hai. O(n) ke liye: left se chalte hue koi element apne se pehle wale max se chhota hai toh woh galat jagah pe hai. Ab right se bhi socho.
@approach
**Scan from both ends**. Left → right running `max` rakho: `nums[i] < max` ho toh `i` galat jagah pe hai, `end = i` (aakhri aisa index right boundary hai). Right → left running `min` rakho: `nums[i] > min` ho toh `start = i` (aakhri aisa index left boundary hai). Koi `end` nahi mila toh array sorted hai, answer 0. Warna `end − start + 1`. Brute force: sorted copy banao, pehla aur aakhri mismatch index dhoondho.

Time: O(n). Space: O(1).

```java
class Solution {
    public int findUnsortedSubarray(int[] nums) {
        int n = nums.length, start = 0, end = -1;
        int max = Integer.MIN_VALUE, min = Integer.MAX_VALUE;
        for (int i = 0; i < n; i++) {             // something bigger sits before i -> i is misplaced
            if (nums[i] < max) end = i;
            else max = nums[i];
        }
        for (int i = n - 1; i >= 0; i--) {        // something smaller sits after i -> i is misplaced
            if (nums[i] > min) start = i;
            else min = nums[i];
        }
        return end == -1 ? 0 : end - start + 1;
    }
}
```
:::

::: practice intersection-of-two-arrays
@hint
HashSet wala approach O(n) extra space leta hai. Dono arrays sorted hon toh ek-ek pointer se common values kaise nikaaloge? Aur result mein ek value do baar na aaye, iska kya?
@approach
**Sort + two pointers**. Dono sort karo, `i` aur `j`. Chhota wala pointer aage; equal ho toh value result mein daalo (agar last daali value se alag hai), aur dono aage. Sorted hone ki wajah se same values lagaatar aati hain, toh "last daali value se alag" check hi dedupe ke liye kaafi hai. HashSet approach O(n + m) time deta hai; ye O(n log n + m log m) time, O(1) extra (output aur sort ke alawa). Follow-up: dono arrays pehle se sorted streams hon (disk pe) toh yahi merge-style scan best hai.

Time: O(n log n + m log m). Space: O(1) extra.

```java
class Solution {
    public int[] intersection(int[] nums1, int[] nums2) {
        Arrays.sort(nums1);
        Arrays.sort(nums2);
        int[] res = new int[Math.min(nums1.length, nums2.length)];
        int i = 0, j = 0, k = 0;
        while (i < nums1.length && j < nums2.length) {
            if (nums1[i] < nums2[j]) {
                i++;
            } else if (nums1[i] > nums2[j]) {
                j++;
            } else {
                if (k == 0 || res[k - 1] != nums1[i]) res[k++] = nums1[i];   // skip repeats
                i++;
                j++;
            }
        }
        return Arrays.copyOf(res, k);
    }
}
```
:::

::: practice count-pairs-whose-sum-is-less-than-target
@hint
Pair `i < j` asal mein unordered hai, toh sort karne se count nahi badalta. Sorted array mein `nums[l] + nums[r] < target` mila, toh `nums[l]` ke kitne partners ek saath confirm ho gaye?
@approach
**Sort + opposite ends counting**. Sort karo. Agar `a[l] + a[r] < target`, toh `a[l]` ka `l + 1 .. r` ke har element ke saath sum bhi `< target` hai (woh sab `a[r]` se chhote ya barabar hain) → `count += r − l`, `l++`. Warna `r--` (`a[r]` bache hue sabse chhote ke saath bhi bada hai). n ≤ 50 hai toh O(n²) brute bhi pass hoga, lekin interview mein ye counting trick hi dikhani hai; yahi trick 3Sum Smaller jaise variants mein kaam aati hai.

Time: O(n log n). Space: O(n) (list ko array mein copy kiya).

```java
class Solution {
    public int countPairs(List<Integer> nums, int target) {
        int[] a = nums.stream().mapToInt(Integer::intValue).toArray();
        Arrays.sort(a);
        int l = 0, r = a.length - 1, count = 0;
        while (l < r) {
            if (a[l] + a[r] < target) {
                count += r - l;       // a[l] pairs with every index in (l, r]
                l++;
            } else {
                r--;
            }
        }
        return count;
    }
}
```
:::

::: quiz
@q Sorted array `a` mein two pointers chal rahe hain aur `a[l] + a[r] < target` aaya. `l++` karna safe kyun hai?
@options
- Kyunki `a[r]` bacha hua sabse bada element hai, toh `a[l]` kisi bhi bache partner ke saath target tak nahi pahunch sakta
- Kyunki `a[l]` duplicate ho sakta hai
- Kyunki `r--` karne se sum badh jaata
- Kyunki target hamesha positive hota hai
@answer 1
@explain Ye elimination argument hai: `a[l]` ka best possible partner `a[r]` tha aur woh bhi kam pada, toh `a[l]` wali poori "row" discard. `r--` se sum ghatta hai, badhta nahi.
:::

::: quiz
@q Container With Most Water mein `height[l] = 3` aur `height[r] = 8` hai. Agla step kya hona chahiye?
@options
- `r--`, kyunki badi deewar ko khiskane se height badh sakti hai
- `l++`, kyunki `l` ke saath koi bhi andar wala container current wale se bada nahi ho sakta
- Dono pointers ek saath khiskao
- Beech ki saari lines `l` ke saath check karo
@answer 2
@explain Area chhoti deewar (3) se limit hai. `l` ko kisi andar wali line ke saath jodo toh width ghategi aur height 3 se upar nahi jaayegi. Toh `l` ka kaam khatam, `l++`.
:::

::: quiz
@q Dutch national flag (Sort Colors) mein `nums[mid] == 2` pe `swap(mid, high)` ke baad `high--` karte hain, lekin `mid++` nahi. Kyun?
@options
- `mid++` karne se array ke bahar chale jaayenge
- Swap ke baad `mid` pe jo element aaya woh unknown region se aaya hai, use abhi check karna baaki hai
- Algorithm ko stable banane ke liye
- Kyunki 2 hamesha `mid` pe hi rehna chahiye
@answer 2
@explain `[mid, high]` unknown region hai. `high` se aaya element 0, 1 ya 2 kuch bhi ho sakta hai, toh agli iteration mein `mid` usi ko dobara dekhta hai. `low` wale swap mein aisa nahi hota, kyunki wahan se aane wala element pehle se dekha hua 1 hai.
:::

::: quiz
@q Merge Sorted Array (nums1 ke end mein n khaali slots, nums2 ko usi mein merge karna hai) mein peeche se kyun bharte hain?
@options
- Peeche se bharna stable hai, aage se nahi
- Aage se bharne par nums1 ke woh elements overwrite ho jaate jo abhi padhe hi nahi
- Peeche se bharne mein comparisons aadhe ho jaate hain
- Kyunki nums2 descending order mein hota hai
@answer 2
@explain End mein khaali slots hain, toh wahan likhna safe hai. Write index `k = i + j + 1` hamesha nums1 ke read index `i` se aage rehta hai jab tak nums2 mein elements bache hain, isliye kuch unread kabhi nahi kuchla jaata.
:::

::: quiz
@q 3Sum mein fixed index ke duplicates skip karne ke liye pichhle element (`nums[i] == nums[i − 1]`) ki jagah agle element (`nums[i] == nums[i + 1]`) se compare karke skip kiya. Sorted input `[-1, -1, 2]` pe kya hoga?
@options
- Same sahi answer aayega
- Triplet `[-1, -1, 2]` miss ho jaayega
- Wahi triplet do baar aayega
- Infinite loop
@answer 2
@explain i = 0 pe `nums[0] == nums[1]` hai toh skip ho gaya. i = 1 pe sirf ek element (2) bacha hai, pair ban hi nahi sakta. Jo triplet dono −1 use karta hai woh sirf pehli occurrence fix karke hi mil sakta tha.
:::

::: quiz
@q Is code mein kya bug hai? (`a` sorted hai)

```java nocheck
int l = 0, r = a.length - 1, count = 0;
while (l < r) {
    int sum = a[l] + a[r];
    if (sum < target) l++;
    else if (sum > target) r--;
    else count++;
}
```
@options
- `l < r` ki jagah `l <= r` hona chahiye
- Match wali branch mein koi pointer nahi hilta, toh infinite loop
- `sum` hamesha `long` hona chahiye
- `r` ko `a.length` se start hona chahiye
@answer 2
@explain Har branch mein kam se kam ek pointer hilna chahiye. Match pe `count++` ke baad `l` aur `r` wahi rahe, toh loop wahin atak jaata hai. Fix: match pe bhi pointers move karo (aur duplicates ka dhyaan rakho).
:::

::: quiz
@q "Ek **unsorted** array mein do numbers ke **original indices** return karo jinka sum target hai." Sabse achha approach?
@options
- Sort + opposite ends
- HashMap complement lookup
- Dutch national flag
- Read/write pointers
@answer 2
@explain Sort karte hi original indices bigad jaate hain. HashMap ek pass mein O(n) time mein index ke saath answer deta hai. Two pointers tab best hai jab input pehle se sorted ho (Two Sum II).
:::

::: quiz
@q 4Sum ko "sort + do fixed loops + two pointers" se solve karne ki time complexity kya hai?
@options
- O(n²)
- O(n² log n)
- O(n³)
- O(n⁴)
@answer 3
@explain k-Sum = (k − 2) fixed loops + ek O(n) two-pointer pass = O(n^(k−1)). k = 4 pe O(n³). Sort ka O(n log n) isme chhup jaata hai.
:::

::: quiz
@q Trapping Rain Water (two pointers) mein `height[l] < height[r]` hai. Index `l` pe kitna paani rukega?
@options
- `rightMax − height[l]`
- `leftMax − height[l]` (leftMax update karne ke baad), kyunki right side pe kam se kam leftMax jitni oonchi deewar pakki hai
- `height[r] − height[l]`
- `max(leftMax, rightMax) − height[l]`
@answer 2
@explain Hamesha chhoti side khiskti hai, isliye `leftMax ≤ height[r]` rehta hai, aur `l` ke right ka asli max kam se kam `height[r]` hai. Toh level = `min(leftMax, asliRightMax) = leftMax`. Right ka exact max jaanne ki zaroorat nahi.
:::

::: quiz
@q Sorted array mein count karna hai ki kitne pairs `(i < j)` ka sum target se kam hai. `a[l] + a[r] < target` mila. Is ek check se kitne pairs ek saath confirm ho jaate hain?
@options
- 1
- `r − l`
- `r − l + 1`
- `n − r`
@answer 2
@explain `a[l]` ko `l + 1 .. r` ke kisi bhi element ke saath jodo, sum `a[l] + a[r]` se zyada nahi hoga (sorted hai). Woh `r − l` pairs hain. Phir `l++`, kyunki `a[l]` ke saare valid partners gin liye.
:::

::: drill w-tp-palindrome-string
@problem
Ek string `s` di hai. Batao ki woh aage se aur peeche se same padhi jaati hai ya nahi. Characters exactly compare karo (case bhi matter karta hai). Nayi string mat banao, do pointers se check karo.

| Input | Output |
|---|---|
| "racecar" | true |
| "abba" | true |
| "abca" | false |
| "a" | true |
@hint
Ek pointer shuru pe, ek end pe. Jab tak dono milte nahi, characters compare karo aur andar ki taraf badho.
@solution
`l = 0`, `r = n - 1`. Jab tak `l < r`: `s.charAt(l) != s.charAt(r)` mila toh turant false, warna `l++`, `r--`. Loop bina mismatch ke khatam hua toh palindrome hai. Odd length mein beech wala character akela bachta hai, use compare karne ki zaroorat nahi, isliye `l < r` (na ki `l <= r`) kaafi hai. Trap: reverse karke nayi string banana kaam karta hai, lekin O(n) extra space leta hai.

```java run
public class Main {
    static boolean isPalindrome(String s) {
        int l = 0, r = s.length() - 1;
        while (l < r) {
            if (s.charAt(l) != s.charAt(r)) return false;
            l++;
            r--;
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(isPalindrome("racecar"));
        System.out.println(isPalindrome("abba"));
        System.out.println(isPalindrome("abca"));
        System.out.println(isPalindrome("a"));
    }
}
```

```output
true
true
false
true
```

Time: O(n), har character zyada se zyada ek baar. Space: O(1).
:::

::: drill w-tp-pair-sum-sorted
@problem
Ek **sorted** (ascending) integer array aur target `k` diya hai. Do alag indices `i < j` dhoondo jinka `arr[i] + arr[j] = k` ho, aur `[i, j]` print karo. Aisa pair na ho toh `[-1, -1]`. Agar ek se zyada pair hon, toh jo neeche wala algorithm pehle pakde woh chalega.

`arr = [1, 2, 4, 7, 11, 15]`

| k | Output |
|---|---|
| 15 | [2, 4] (4 + 11) |
| 9 | [1, 3] (2 + 7) |
| 10 | [-1, -1] |
@hint
Sabse chhota + sabse bada se shuru karo. Sum zyada hai toh kaunsa pointer hilana chahiye taaki sum ghate?
@solution
`l = 0`, `r = n - 1`. Sum `== k` toh mil gaya. Sum `< k` toh sum badhana hai: `l++` (bada element aayega). Sum `> k` toh `r--`. Kyun safe hai: jab sum `> k` hai, toh `arr[r]` ka kisi bhi bache hue `l` ke saath sum aur bada hi hoga, isliye `arr[r]` ko hamesha ke liye chhod sakte ho. Trap: unsorted array pe ye logic galat hai, wahan HashSet chahiye.

```java run
import java.util.*;

public class Main {
    static int[] pairWithSum(int[] arr, int k) {
        int l = 0, r = arr.length - 1;
        while (l < r) {
            int sum = arr[l] + arr[r];
            if (sum == k) return new int[]{l, r};
            if (sum < k) l++;   // need a bigger sum
            else r--;           // need a smaller sum
        }
        return new int[]{-1, -1};
    }

    public static void main(String[] args) {
        int[] arr = {1, 2, 4, 7, 11, 15};
        System.out.println(Arrays.toString(pairWithSum(arr, 15)));
        System.out.println(Arrays.toString(pairWithSum(arr, 9)));
        System.out.println(Arrays.toString(pairWithSum(arr, 10)));
    }
}
```

```output
[2, 4]
[1, 3]
[-1, -1]
```

Time: O(n), har step mein ek pointer andar aata hai. Space: O(1).
:::

::: drill w-tp-merge-sorted
@problem
Do sorted arrays `a` aur `b` diye hain. Ek naya sorted array banao jismein dono ke saare elements hon (duplicates bhi rakhne hain). `Arrays.sort` use mat karo.

| Input | Output |
|---|---|
| a = [1, 3, 5, 7], b = [2, 3, 6] | [1, 2, 3, 3, 5, 6, 7] |
| a = [], b = [4, 5] | [4, 5] |
| a = [1, 1], b = [1] | [1, 1, 1] |
@hint
Dono arrays ke front pe ek-ek pointer. Jo chhota hai woh result mein jaata hai aur uska pointer aage badhta hai.
@solution
`i` array `a` pe, `j` array `b` pe, `k` result pe. Jab tak dono mein elements bache hain, `a[i] <= b[j]` ho toh `a[i]` lo warna `b[j]`. Ek array khatam hone ke baad doosre ka bacha hua hissa seedha copy karo. Ye merge sort ka "merge" step hai. Trap: bache hue elements copy karna bhool jaana (output chhota aata hai).

```java run
import java.util.*;

public class Main {
    static int[] merge(int[] a, int[] b) {
        int[] res = new int[a.length + b.length];
        int i = 0, j = 0, k = 0;
        while (i < a.length && j < b.length) {
            if (a[i] <= b[j]) res[k++] = a[i++];
            else res[k++] = b[j++];
        }
        while (i < a.length) res[k++] = a[i++]; // leftovers of a
        while (j < b.length) res[k++] = b[j++]; // leftovers of b
        return res;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(merge(new int[]{1, 3, 5, 7}, new int[]{2, 3, 6})));
        System.out.println(Arrays.toString(merge(new int[]{}, new int[]{4, 5})));
        System.out.println(Arrays.toString(merge(new int[]{1, 1}, new int[]{1})));
    }
}
```

```output
[1, 2, 3, 3, 5, 6, 7]
[4, 5]
[1, 1, 1]
```

Time: O(n + m). Space: O(n + m) result array ke liye.
:::

::: drill w-tp-segregate-01
@problem
Ek array mein sirf 0 aur 1 hain. Saare 0 left mein aur saare 1 right mein le aao, **in-place**, ek hi pass mein. Count karke dobara bharna mat (two pointers se karo).

| Input | Output |
|---|---|
| [0, 1, 0, 1, 1, 0] | [0, 0, 0, 1, 1, 1] |
| [1, 1, 0] | [0, 1, 1] |
| [0, 0] | [0, 0] |
@hint
Left pointer pehla galat-jagah wala 1 dhoondhta hai, right pointer aakhri galat-jagah wala 0. Dono mil gaye toh swap.
@solution
`l = 0`, `r = n - 1`. Agar `arr[l] == 0` toh woh sahi jagah pe hai, `l++`. Agar `arr[r] == 1` toh woh bhi sahi jagah pe hai, `r--`. Dono galat hain (`arr[l] = 1`, `arr[r] = 0`) toh swap karo aur dono andar badhao. Ye partition ka sabse simple roop hai (quick sort ka partition aur Dutch flag isi ka bada bhai hai).

```java run
import java.util.*;

public class Main {
    static void segregate(int[] arr) {
        int l = 0, r = arr.length - 1;
        while (l < r) {
            if (arr[l] == 0) l++;
            else if (arr[r] == 1) r--;
            else {                 // arr[l] == 1 and arr[r] == 0: both misplaced
                arr[l] = 0;
                arr[r] = 1;
                l++;
                r--;
            }
        }
    }

    public static void main(String[] args) {
        int[][] tests = {{0, 1, 0, 1, 1, 0}, {1, 1, 0}, {0, 0}};
        for (int[] t : tests) {
            segregate(t);
            System.out.println(Arrays.toString(t));
        }
    }
}
```

```output
[0, 0, 0, 1, 1, 1]
[0, 1, 1]
[0, 0]
```

Time: O(n), ek pass. Space: O(1).
:::

::: drill w-tp-count-pairs-less
@problem
Ek integer array (unsorted) aur number `k` diya hai. Kitne pairs `(i, j)` with `i < j` hain jinka `arr[i] + arr[j] < k` (strictly kam) hai? Count print karo.

| Input | Output |
|---|---|
| [1, 5, 3, 2, 4], k = 6 | 4 |
| [-1, 1, 2, 3, 1], k = 2 | 3 |
| [5, 5, 5], k = 3 | 0 |
@hint
Pehle sort karo. Agar `arr[l] + arr[r] < k` hai, toh `arr[l]` ke saath aur kaun kaun se elements bhi chalenge?
@solution
Sort ke baad `l = 0`, `r = n - 1`. Agar `arr[l] + arr[r] < k`: `arr[l]` ko `l + 1 .. r` mein se kisi ke bhi saath jodo, sum aur chhota ya barabar hoga, toh ek saath `r - l` pairs gin lo aur `l++`. Warna sum bada hai, `r--`. Pairs indices ke hain, isliye sort karne se count nahi badalta. Trap: `<` ki jagah `<=` likhna, ya har valid pair pe sirf `count++` karna (tab bahut pairs chhoot jaate hain).

```java run
import java.util.*;

public class Main {
    static long countPairsLess(int[] arr, int k) {
        int[] a = arr.clone();
        Arrays.sort(a);
        int l = 0, r = a.length - 1;
        long count = 0;
        while (l < r) {
            if (a[l] + a[r] < k) {
                count += r - l; // a[l] pairs with every index in l+1..r
                l++;
            } else {
                r--;
            }
        }
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countPairsLess(new int[]{1, 5, 3, 2, 4}, 6));
        System.out.println(countPairsLess(new int[]{-1, 1, 2, 3, 1}, 2));
        System.out.println(countPairsLess(new int[]{5, 5, 5}, 3));
    }
}
```

```output
4
3
0
```

Time: O(n log n) sort ki wajah se, two-pointer pass O(n). Space: O(n) clone ke liye (original array badalna allowed ho toh O(1) extra).
:::
