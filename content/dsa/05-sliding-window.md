# Sliding Window

Two Pointers mein tumne dekha ki do pointers ek hi direction mein chalte hue O(n²) ko O(n) bana dete hain. Sliding window usi family ka sabse famous member hai, aur interviews mein sabse zyada poocha jaane wala bhi. Funda yaad kar lo:

> Sliding window ka simple funda: jab question mein "contiguous subarray" ya "substring" ke saath longest/max/min/count bole, toh do pointers lo. Right pointer window badhata hai, left pointer tab sikodta hai jab condition toot jaaye.

Brute force mein tum har `(start, end)` pair try karte ho: O(n²) subarrays, aur agar har ek ka sum ya count dobara nikaala toh O(n³). Sliding window ki saari smartness ek observation mein hai: **agla window pichhle window se sirf ek-do element alag hota hai.** Ek element andar aaya, ek bahar gaya, baaki sab same. Toh poora kaam dobara kyun karna? Window ka ek chhota sa "state" (sum, counts, waghera) rakho aur use O(1) mein update karte jao.

Is topic ke baad tum fixed window, variable window (longest/shortest), counting aur "exactly K" wale saare questions ek hi soch se solve karoge. Chalo shuru karte hain.

## Sliding window kab lagta hai?

Teen signals ek saath dikhen toh sliding window ka socho:

1. **Contiguous**: "subarray", "substring", "consecutive elements", "window of size k". Agar subsequence hai (beech ke elements skip kar sakte ho), toh sliding window nahi, woh aksar DP ka kaam hai.
2. **Optimize ya count**: longest / shortest / maximum / minimum / "kitne subarrays".
3. **Condition jo add/remove se update ho**: sum, kisi cheez ka count, distinct elements, frequency. Aur sabse important baat: condition **monotonic** honi chahiye (iska matlab neeche detail mein samjhenge).

Window do tarah ki hoti hai: **fixed size** (size k question mein di hai) aur **variable size** (size hi answer hai, ya condition se decide hota hai).

## Fixed-size window: ek aaya, ek gaya

Sabse seedha case. Maan lo "k consecutive elements ka maximum sum" chahiye. Brute force har start se k elements jodta hai: O(n·k). Window approach: **right wala element add karo, aur jo element window se bahar gira (index `right - k`) use subtract karo.** Har step O(1), total O(n).

```java
class FixedTemplate {
    // Max sum of any k consecutive elements (assumes 1 <= k <= nums.length).
    long maxSumOfK(int[] nums, int k) {
        long sum = 0, best = Long.MIN_VALUE;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];                              // 1. nums[right] enters
            if (right >= k) sum -= nums[right - k];          // 2. nums[right - k] leaves
            if (right >= k - 1) best = Math.max(best, sum);  // 3. window [right-k+1 .. right] is full
        }
        return best;
    }
}
```

Teen lines, teen kaam:

- `sum += nums[right]`: naya element andar aaya.
- `if (right >= k) sum -= nums[right - k]`: warna window k se badi ho jaati, toh sabse purana element bahar.
- `if (right >= k - 1)`: window poori bhar chuki hai (pehli baar `right = k - 1` pe), tabhi answer record karo. Isse pehle record kiya toh adhoori window ka answer count ho jaayega.

Is `sum` ko hum **window state** bolte hain: woh chhoti si info jisse window ke baare mein question ka jawab turant mil jaaye. Sum ki jagah ye vowels ka count ho sakta hai, `int[26]` frequency ho sakti hai, ya ek HashMap. Shart bas ek hai: **add aur remove dono saste (O(1)) hone chahiye.** Window ka max/min aisa state nahi hai: max element bahar gaya toh naya max kaun hai, ye O(1) mein pata nahi chalta. Uske liye alag tool hai (neeche preview dekho).

::: tip
Fixed window ka ek aur style bhi chalta hai: pehle `0..k-1` ka sum ek loop mein bana lo, phir `right = k` se slide karo (pehle tutorial mein yahi style hai). Dono sahi hain. Single-loop style template ki tarah yaad rakhna aasaan hai, aur state kuch bhi ho, structure wahi rehta hai.
:::

## Variable-size window: asli khel yahan hai

Ab window ka size fixed nahi hai. Example: "longest subarray jiska sum ≤ limit" (saare numbers non-negative). Do pointers `left` aur `right`, aur dono **sirf aage** badhte hain:

- `right` har step pe ek aage: naya element window mein aaya.
- Agar window ab condition tod rahi hai (**invalid**), toh `left` ko aage khiskao jab tak window phir se valid na ho jaaye.
- Ab window `[left..right]` valid hai, answer update karo.

Asli sawaal ye hai: **ye sahi kyun hai?** Brute force n² windows dekhta hai, hum sirf lagbhag n. Jo windows humne kabhi dekhi hi nahi, unmein answer chhupa toh nahi reh gaya?

### Core invariant: validity monotonic honi chahiye

Sliding window tabhi kaam karta hai jab condition mein ye property ho:

> **Valid window ko sikodo (shrink) toh woh valid hi rehti hai. Invalid window ko badhao (grow) toh woh invalid hi rehti hai.**

Ye dono ek hi sikke ke do pehlu hain. "Sum ≤ limit, numbers non-negative" pe check karo: valid window se element hatao toh sum kam (ya same) hoga, window valid rahegi. Invalid window (sum > limit) mein naya non-negative element jodo toh sum aur badhega, window invalid hi rahegi.

Ab is property ka fayda dekho. Jab kisi `right = r` pe window `[l..r]` invalid thi aur humne `left` ko `l` se aage badhaya, toh humne `l` se shuru hone wali saari future windows `[l..r+1]`, `[l..r+2]`, ... bina dekhe chhod di. Kya ye safe tha? Haan! Woh sab `[l..r]` ko badha ke bani hain, aur invalid window badhane se invalid hi rehti hai. Toh `left` ko **kabhi peeche aane ki zaroorat nahi padti**, aur isi wajah se dono pointers sirf aage chalte hain. Yahi O(n) ka raaz hai.

### Negative numbers sab bigaad dete hain

Ab `nums = [5, -3]`, `limit = 4` lo. `[5]` invalid hai (5 > 4), toh left aage badh jaayega. Lekin `[5, -3]` ka sum 2 hai, valid hai, aur wahi longest answer hai! Negative number aate hi "invalid window badhao toh invalid rahegi" wali property toot gayi, aur window approach galat answer dega.

Isliye jab question mein **negative numbers** hon aur condition sum pe ho, toh sliding window bhool jao. Classic example: "subarray sum = k, negatives allowed". Uske liye [Prefix Sum + HashMap](#/topic/dsa-03) wala approach hai jo tum already kar chuke ho: har index pe `count[prefix - k]` dekho, O(n), aur negatives se koi farak nahi padta.

::: warn
Sum ya product wali condition dikhe toh sabse pehle constraints padho: `nums[i] >= 0` ya `nums[i] >= 1` likha hai? Haan toh sliding window chal sakta hai. Negatives allowed hain toh prefix sum + HashMap (ya kuch cases mein prefix sum + monotonic deque). Ye ek check bahut saare galat attempts bacha leta hai.
:::

## Teen templates jo zyada tar questions cover karte hain

Variable window ke questions teen shakal mein aate hain. Teeno ka skeleton same hai (right badhao, state update karo, zaroorat ho toh left sikodo). Farak bas do cheezon ka hai: **loop ki condition kya hai** aur **answer kab record karna hai**.

### Template 1: Longest valid window

"Sabse lambi window jo condition maane." Rule: **invalid ho toh shrink karo, aur answer shrink loop ke BAAD lo**, kyunki tab window guaranteed valid hai.

```java
class LongestTemplate {
    // Longest subarray with sum <= limit. Needs nums[i] >= 0 and limit >= 0.
    int longest(int[] nums, int limit) {
        int left = 0, best = 0;
        long sum = 0;                                     // window state
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];                           // 1. grow: nums[right] enters
            while (sum > limit) {                         // 2. invalid: shrink until valid again
                sum -= nums[left++];
            }
            best = Math.max(best, right - left + 1);      // 3. [left..right] is valid: record
        }
        return best;
    }
}
```

### Template 2: Shortest valid window

"Sabse chhoti window jo condition poori kare", jaise "sum ≥ target" ya "saare required characters cover ho gaye". Yahan monotonicity ulti direction mein chahiye: valid window ko badhao toh valid hi rahe (zyada elements = zyada sum, zyada coverage). Rule: **jab tak window valid hai, answer record karo aur shrink karo.** Answer shrink loop ke ANDAR, element hatane se PEHLE.

```java
class ShortestTemplate {
    // Shortest substring with at least k vowels (k >= 1). Returns 0 if there is none.
    int shortest(String s, int k) {
        int left = 0, vowels = 0, best = Integer.MAX_VALUE;
        for (int right = 0; right < s.length(); right++) {
            if (isVowel(s.charAt(right))) vowels++;       // 1. grow
            while (vowels >= k) {                         // 2. valid: record, then try a smaller one
                best = Math.min(best, right - left + 1);
                if (isVowel(s.charAt(left))) vowels--;
                left++;
            }
        }
        return best == Integer.MAX_VALUE ? 0 : best;
    }

    private boolean isVowel(char c) {
        return "aeiou".indexOf(c) >= 0;
    }
}
```

### Template 3: Counting subarrays (`right - left + 1` trick)

"Kitne subarrays condition maante hain?" Template 1 jaisa hi chalao. Har `right` pe shrink ke baad `[left..right]` woh **sabse lambi** valid window hai jo `right` pe khatam hoti hai. Aur shrink karne se validity nahi jaati, toh `[left+1..right]`, `[left+2..right]`, ..., `[right..right]` bhi sab valid hain. Yaani `right` pe khatam hone wale valid subarrays exactly `right - left + 1` hain. Har `right` ka count jod do, total mil gaya. Koi subarray do baar nahi ginta, kyunki har subarray ka end ek hi hota hai.

```java
class CountTemplate {
    // Number of subarrays with sum <= limit (nums[i] >= 0, limit >= 0).
    long countAtMost(int[] nums, int limit) {
        int left = 0;
        long sum = 0, count = 0;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            while (sum > limit) sum -= nums[left++];
            count += right - left + 1;   // [left..right], [left+1..right], ..., [right..right]
        }
        return count;
    }
}
```

Ulta case bhi yaad rakho: jab condition **"at least"** type ho (window badhane pe valid rehti hai), toh har `right` pe "jab tak valid hai, shrink karo" chalao. Loop ke baad `left` pehla aisa start hai jahan se window invalid hai, matlab starts `0..left-1` sab valid the: `count += left`. Practice set ke do questions isi pe hain.

::: tip
Count ko hamesha `long` mein rakho. n = 10^5 pe total subarrays lagbhag 5 × 10^9 hote hain, jo `int` mein nahi aate. LeetCode `int` return maange tab bhi constraints dekh ke confirm karo.
:::

## "Exactly K" = atMost(K) − atMost(K − 1)

Ab twist: "kitne substrings mein **exactly** k vowels hain?" Seedha window nahi chalega, kyunki exactly-k **monotonic nahi hai**: window shrink karo toh vowels k − 1 ho sakte hain (invalid), grow karo toh k + 1 (phir invalid). Dono taraf toot jaata hai, toh `left` ko kab khiskana hai, ye decide hi nahi ho paata.

Lekin "**at most** k" monotonic hai (shrink karne se vowels kam hi hote hain). Aur ek simple set wali baat:

> exactly k wale = (at most k wale) − (at most k − 1 wale)

"At most k" wale substrings mein 0, 1, ..., k vowels wale sab aate hain. Unmein se "at most k − 1" wale (0 se k − 1 tak) hata do, toh sirf exactly k wale bachte hain. Dono counts Template 3 se O(n) mein, toh total bhi O(n).

Chhota check: `s = "abc"`, k = 1. Saare 6 substrings mein at most 1 vowel hai, toh atMost(1) = 6. Zero vowel wale hain "b", "c", "bc", toh atMost(0) = 3. Exactly 1 = 6 − 3 = 3 ("a", "ab", "abc"). Sahi.

```java
class ExactlyK {
    // Substrings with exactly k vowels = atMost(k) - atMost(k - 1)
    long exactly(String s, int k) {
        return atMost(s, k) - atMost(s, k - 1);
    }

    private long atMost(String s, int k) {
        if (k < 0) return 0;                       // "at most -1 vowels": nothing qualifies
        int left = 0, vowels = 0;
        long count = 0;
        for (int right = 0; right < s.length(); right++) {
            if (isVowel(s.charAt(right))) vowels++;
            while (vowels > k) {
                if (isVowel(s.charAt(left))) vowels--;
                left++;
            }
            count += right - left + 1;
        }
        return count;
    }

    private boolean isVowel(char c) {
        return "aeiou".indexOf(c) >= 0;
    }
}
```

`k - 1` negative ho sakta hai (k = 0 pe), isliye `atMost` mein `k < 0` ka guard zaroori hai. Bina guard ke `while (vowels > -1)` empty window pe bhi true rehta aur `left` string ke bahar nikal jaata.

::: interview
"Exactly K" sunte hi interviewer dekhna chahta hai ki tum samajhte ho ki exactly-K directly slide kyun nahi hota. Ek line bolo: "Exactly-K monotonic nahi hai, at-most-K hai, toh exactly(K) = atMost(K) − atMost(K−1)." Agar elements ko 0/1 mein badal sakte ho (odd/even, vowel/consonant), toh prefix sum + HashMap (`count[prefix − k]`) bhi O(n) mein karta hai. Dono approaches bata do, achha impression padta hai.
:::

## Window state: kya track karein?

Template same rehta hai, sirf state badalta hai. Question padhte hi khud se poocho: **"Window valid hai ya nahi, ye O(1) mein jaanne ke liye mujhe kya pata hona chahiye?"**

| Condition | State | Add / remove |
|---|---|---|
| Sum ≤ / ≥ / = kuch, budget | `int`/`long sum` | `sum += x` / `sum -= x` |
| "At most k zeros / vowels / odd numbers" | ek `int` counter | match ho toh `++` / `--` |
| No repeating char, sirf lowercase | `int[26]` | `cnt[c - 'a']++` / `--` |
| Koi bhi ASCII char (space, digit, upper + lower) | `int[128]` | `cnt[c]++` / `--` |
| At most k distinct, values badi/arbitrary | `HashMap<Integer, Integer>` + `map.size()` | count 0 ho toh key **remove** |
| Values chhoti range mein (jaise `0..n`) | `int[]` counts + alag `distinct` counter | 0→1 pe `distinct++`, 1→0 pe `distinct--` |
| Anagram / permutation window | `need[26]` + `matches` counter | neeche dekho |
| "Saare required chars cover hue?" | `need[128]` + `missing` counter | Minimum Window Substring tutorial |
| "k replacements se sab same banao" | `int[26]` + `maxFreq` | neeche dekho |

### Distinct count: zero-count keys hatao

`map.size()` ko distinct count maan rahe ho toh jis key ka count 0 ho jaaye, use map se **remove** karna zaroori hai. Warna woh "bhoot key" size mein gini jaayegi aur distinct count jhooth bolega.

```java
class DistinctState {
    private final Map<Integer, Integer> cnt = new HashMap<>();

    void add(int x) {
        cnt.merge(x, 1, Integer::sum);
    }

    void remove(int x) {
        int c = cnt.get(x) - 1;
        if (c == 0) cnt.remove(x);   // keep only live keys, so size() == number of distinct values
        else cnt.put(x, c);
    }

    int distinct() {
        return cnt.size();
    }
}
```

### Anagram windows: `matches` counter

Window `p` ka anagram hai ya nahi, iske liye har step pe `Arrays.equals(need, win)` karna O(26) hai, total O(26·n). Interview mein ye bilkul acceptable hai. Lekin ek O(1) upgrade bhi hai: ek counter `matches` rakho = kitne letters (26 mein se) ke counts window aur target mein barabar hain. Jab kisi letter ka count badalne wala ho: badalne se pehle woh match kar raha tha toh `matches--`, badalne ke baad match karne laga toh `matches++`. `matches == 26` matlab window anagram hai. Har step pe sirf do letters badalte hain (ek aaya, ek gaya), toh update O(1). Yahi "ek counter se validity track karo" wala idea Minimum Window Substring mein `missing` counter ban ke wapas aata hai.

### Max frequency aur "stale" maxFreq

Longest Repeating Character Replacement jaise questions mein window valid hai agar `windowLength − maxFreq ≤ k`: sabse common character ko rehne do, baaki sab (yaani `length − maxFreq` characters) replace karo, aur itne replacements k se zyada nahi hone chahiye.

Dikkat: shrink karte waqt asli maxFreq kam ho sakta hai, aur use dobara nikaalne ke liye 26 counts scan karne padenge. Famous trick: **maxFreq ko kabhi kam hi mat karo.** Woh "stale" (purana) ho sakta hai, phir bhi answer sahi aata hai. Kyun?

- Humein sirf **longest** window ki length chahiye. Window ki length kabhi `maxFreq + k` se zyada nahi hoti, toh length ka naya record tabhi ban sakta hai jab maxFreq naya record banaye.
- Jab maxFreq badhta hai, woh current window ke ek real character ka real count hota hai. Us waqt window sach mein valid hai, aur uski length ek genuine answer hai.
- Jab maxFreq stale hai (current window mein asli max kam hai), window shayad thodi invalid ho, lekin uski length best answer se zyada nahi hoti. Woh bas same size pe aage slide karti rehti hai, naye record ka intezaar karte hue. Koi galat answer record nahi hota.

Poora dry run tutorial mein hai.

## Amortised O(n): nested while ke baawajood linear kyun?

Code mein `for` ke andar `while` dekh ke log O(n²) bol dete hain. Galat. Pointers ko gino: `right` 0 se n − 1 tak ek-ek karke jaata hai (n moves). `left` bhi sirf aage jaata hai aur kabhi `right + 1` se aage nahi jaata, toh poore algorithm mein `left` total **maximum n baar** badhta hai. `while` kisi step pe 5 baar chalega, kisi pe 0 baar, lekin sab milake n se zyada nahi.

Doosre shabdon mein: **har index window mein ek baar enter karta hai aur zyada se zyada ek baar leave karta hai.** Total ≤ 2n state updates, yaani O(n). Isi ko amortised analysis kehte hain: koi ek step mehnga ho sakta hai, lekin total kaam sasta hai.

::: interview
"For ke andar while hai, toh O(n²) hua na?" Interviewer ye jaan-boojh ke poochte hain. Jawab: "Nahi. Left pointer sirf aage badhta hai aur poore run mein n se zyada nahi badh sakta. Har element ek baar add aur zyada se zyada ek baar remove hota hai, toh total O(n), amortised."
:::

## Preview: Sliding Window Maximum

"Har size-k window ka maximum nikaalo." Sum aasaani se remove hota hai, max nahi: max element bahar gaya toh next max kaun? Har window scan karo toh O(n·k), TreeMap lo toh O(n log k). Optimal O(n) solution ek **monotonic deque** use karta hai (deque mein indices aise rakho ki unki values decreasing order mein hon). Ye Stack & Queue topic mein detail mein aayega. Abhi bas itna yaad rakho: **window ka max/min = monotonic deque.**

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| "Window of size k", "k consecutive elements" | Fixed window: right add, `right - k` remove |
| Longest substring/subarray jo condition maane (no repeat, at most k ...) | Template 1: shrink while invalid, phir record |
| Shortest subarray with sum ≥ target / saare chars cover kare | Template 2: while valid → record + shrink |
| "Kitne subarrays" with "at most" / "less than" condition | Template 3: `count += right - left + 1` |
| "Kitne subarrays" with "at least" condition | Shrink while valid, `count += left` |
| "Exactly k" (distinct, odd numbers, binary array ka sum) | atMost(k) − atMost(k − 1), ya prefix sum + HashMap |
| Anagram / permutation of p inside s | Fixed window of size `p.length()` + `int[26]` (+ matches counter) |
| "At most k flips / replacements" | Window mein "bad" elements ≤ k (ya `len − maxFreq ≤ k`) |
| Dono ends se elements hatao / uthao | Ulta socho: beech mein bachi hui contiguous window |
| Subarray sum = k, **negatives allowed** | Sliding window NAHI: prefix sum + HashMap |
| Har window ka max/min | Monotonic deque (Stack & Queue topic) |
| Subsequence (contiguous nahi) | Sliding window nahi: DP ya greedy socho |

## Pitfalls jo sliding window mein sabse zyada fail karwaate hain

1. **Answer galat waqt pe update karna.** Longest ke liye answer shrink loop ke **baad** (window valid hai). Shortest ke liye loop ke **andar**, element hatane se **pehle** (hatane ke baad window shayad valid hi na rahe). Fixed window mein tabhi jab window bhar chuki ho (`right >= k - 1`).
2. **`while` ki jagah `if`.** Ek naya element aane par kai elements hatane pad sakte hain ("abcb" mein doosra 'b' aaya toh 'a' aur pehla 'b' dono jaane chahiye). `if` sirf ek hatata hai aur window invalid reh jaati hai. Exception sirf woh case hai jahan window ko jaan-boojh ke kabhi sikudne nahi dete (stale maxFreq wala trick, jahan `if` aur `while` same kaam karte hain).
3. **Count decrement bhoolna, ya zero-count key na hatana.** Left khiskaya lekin `cnt[s.charAt(left)]--` nahi kiya, toh state jhooth bolega. HashMap mein count 0 hone pe `remove` nahi kiya, toh `map.size()` galat distinct count dega.
4. **Length ka off-by-one.** Inclusive window `[left..right]` ki length `right - left + 1` hai, `right - left` nahi.
5. **Empty window ke paar nikal jaana.** Agar condition aisi hai ki empty window bhi "invalid" ho sakti hai (jaise k = 0, ya "product < 1"), toh `while (left <= right && ...)` guard lagao, ya edge case pehle hi return kar do.
6. **Overflow.** Sums aur subarray counts ke liye `long` socho, aur `a * b` jaise products ko pehle `long` mein cast karo.

::: tutorial maximum-average-subarray-i
#### Problem (apne words mein)
Ek integer array `nums` (negative values bhi ho sakti hain) aur ek number `k` diya hai. Exactly `k` length ka woh contiguous subarray dhoondo jiska average sabse zyada ho, aur woh average (double) return karo.

Example: `nums = [1, 12, -5, -6, 50, 3], k = 4` → `12.75` (subarray `[12, -5, -6, 50]`, sum 51, 51 / 4 = 12.75).

#### Brute force
Har start `i` (0 se n − k) ke liye agle k elements ka sum nikaalo aur max track karo. Har window pe k additions, toh O(n·k) time, O(1) space. n = 10^5 aur k = 5 × 10^4 pe ye lagbhag 2.5 × 10^9 operations hain: TLE.

#### Optimal intuition
Pattern: **fixed-size sliding window**. Do consecutive windows mein sirf do elements ka farak hai: ek naya element right se aaya, ek purana left se gaya. Toh sum dobara jodne ki zaroorat nahi: `sum += nums[right] - nums[right - k]`. Har step O(1).

Ek chhota sa smart move: k fixed hai, toh **max average = max sum / k**. Har step pe double mein average nikaalne ki zaroorat nahi, bas max sum track karo aur end mein ek baar divide karo. Floating point comparisons ka jhanjhat bhi khatam.

#### Dry run
`nums = [1, 12, -5, -6, 50, 3], k = 4`. Pehli window `[0..3]` ka sum = 1 + 12 − 5 − 6 = 2.

| right | aaya (`nums[right]`) | gaya (`nums[right - k]`) | window | sum | best |
|---|---|---|---|---|---|
| 3 | (pehli window) | – | [1, 12, -5, -6] | 2 | 2 |
| 4 | 50 | 1 | [12, -5, -6, 50] | 2 + 50 − 1 = 51 | 51 |
| 5 | 3 | 12 | [-5, -6, 50, 3] | 51 + 3 − 12 = 42 | 51 |

Answer = 51 / 4 = 12.75.

#### Java code
```java
class Solution {
    public double findMaxAverage(int[] nums, int k) {
        int sum = 0;                                   // |sum| <= 1e5 * 1e4 = 1e9, fits in int
        for (int i = 0; i < k; i++) sum += nums[i];    // first window [0..k-1]
        int best = sum;
        for (int right = k; right < nums.length; right++) {
            sum += nums[right] - nums[right - k];      // nums[right] enters, nums[right - k] leaves
            best = Math.max(best, sum);
        }
        return (double) best / k;                      // divide once, at the end
    }
}
```

#### Complexity
Time: O(n) — pehli window O(k), phir har slide O(1). Space: O(1) — sirf do variables.

#### Common mistakes
- `best / k` likhna: dono `int` hain toh integer division hoga (51 / 4 = 12, 12.75 nahi). Pehle `(double)` cast karo.
- `best = 0` se start karna: saare numbers negative hon (`[-3, -1], k = 1`) toh answer −1 hai, 0 nahi. Best ko pehli window ke sum se initialize karo.
- Remove wala index galat likhna (`nums[right - k + 1]`): ye abhi bhi window ke andar hai. Jo element bahar gira woh `right - k` pe hai.
- Constraints dekhe bina `int` ya `long` chunna. Yahan max |sum| 10^9 hai, `int` mein aa jaata hai; values badi hon toh `long` lo.
:::

::: tutorial longest-substring-without-repeating-characters
#### Problem (apne words mein)
Ek string `s` di hai (letters, digits, symbols, spaces sab ho sakte hain). Sabse lambe **substring** (contiguous) ki length batao jismein koi bhi character repeat na ho.

Example: `"abcabcbb"` → 3 (`"abc"`); `"pwwkew"` → 3 (`"wke"`; `"pwke"` substring nahi hai, subsequence hai); `""` → 0.

#### Brute force
Har start `i` se aage badho aur ek HashSet mein characters daalte jao; jaise hi koi character repeat ho, ruk jao. Har start ke liye O(n) tak, toh O(n²) time aur O(min(n, charset)) space. n = 5 × 10^4 pe lagbhag 10^9 steps, TLE.

#### Optimal intuition
Pattern: **variable sliding window, Template 1 (longest valid)**. Condition "window mein koi duplicate nahi" monotonic hai: distinct characters wali window ko sikodo toh woh distinct hi rehti hai; duplicate wali window ko badhao toh duplicate rehta hai. Toh:

- `right` se character andar lo, uska count badhao.
- Agar uska count 2 ho gaya, toh window invalid hai. `left` se characters hataate jao jab tak us character ka count wapas 1 na ho jaaye.
- Ab window valid hai, length record karo.

State: `int[128]` counts (ASCII), kyunki string mein sirf lowercase nahi, kuch bhi ho sakta hai.

**Optimization (last index jump)**: character ka last index yaad rakho. Repeat mila toh `left` ko ek-ek karke khiskane ki jagah seedha `last[c] + 1` pe jump kara do. Lekin `left = Math.max(left, last[c] + 1)` likhna zaroori hai, kyunki last occurrence current window se pehle bhi ho sakti hai, aur left kabhi peeche nahi jaana chahiye.

#### Dry run
`s = "abcabcbb"` (counts wala version)

| right | char | action | left | window | best |
|---|---|---|---|---|---|
| 0 | a | add | 0 | "a" | 1 |
| 1 | b | add | 0 | "ab" | 2 |
| 2 | c | add | 0 | "abc" | 3 |
| 3 | a | 'a' do baar → 'a' hatao | 1 | "bca" | 3 |
| 4 | b | 'b' do baar → 'b' hatao | 2 | "cab" | 3 |
| 5 | c | 'c' do baar → 'c' hatao | 3 | "abc" | 3 |
| 6 | b | 'b' do baar → 'a', 'b' hatao | 5 | "cb" | 3 |
| 7 | b | 'b' do baar → 'c', 'b' hatao | 7 | "b" | 3 |

Answer 3. Dhyaan do, right = 6 pe ek saath do characters hatane pade, isliye `while` chahiye, `if` nahi.

#### Java code
```java
class Solution {
    public int lengthOfLongestSubstring(String s) {
        int[] cnt = new int[128];                      // ASCII: letters, digits, symbols, space
        int left = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            char c = s.charAt(right);
            cnt[c]++;
            while (cnt[c] > 1) {                       // c is duplicated: shrink until it is unique again
                cnt[s.charAt(left)]--;
                left++;
            }
            best = Math.max(best, right - left + 1);   // window is valid here
        }
        return best;
    }
}
```

Last-index jump wala version (same complexity, left ek hi jump mein pahunchta hai):

```java
class Solution {
    public int lengthOfLongestSubstring(String s) {
        int[] last = new int[128];
        Arrays.fill(last, -1);                         // -1 = not seen yet
        int left = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            char c = s.charAt(right);
            left = Math.max(left, last[c] + 1);        // never move left backwards
            last[c] = right;
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — har character ek baar window mein aata hai aur zyada se zyada ek baar jaata hai. Space: O(1) — 128 size ka fixed array (charset ke size pe depend karta hai, n pe nahi).

#### Common mistakes
- Last-index version mein `Math.max` bhoolna. `"abba"` pe: right = 3 ('a') pe `last['a'] + 1 = 1`, jabki left already 2 pe hai. Bina max ke left peeche chala jaata hai aur answer 3 aata hai, sahi answer 2 hai.
- `int[26]` aur `c - 'a'` use karna, jabki input mein space, digits ya uppercase bhi ho sakte hain: `ArrayIndexOutOfBoundsException`.
- `best` ko shrink loop se pehle update karna: tab invalid (duplicate wali) window ki length bhi count ho jaati hai.
- Substring aur subsequence mein confuse hona: `"pwke"` contiguous nahi hai, isliye `"pwwkew"` ka answer 3 hai, 4 nahi.
:::

::: tutorial minimum-size-subarray-sum
#### Problem (apne words mein)
Positive integers ka array `nums` aur ek number `target` diya hai. Sabse chhote contiguous subarray ki length batao jiska sum **kam se kam** `target` ho. Aisa koi subarray na ho toh 0 return karo.

Example: `target = 7, nums = [2, 3, 1, 2, 4, 3]` → 2 (`[4, 3]`). `target = 11, nums = [1, 1, 1, 1]` → 0.

#### Brute force
Har start `i` se sum jodte jao; jaise hi sum ≥ target ho, length record karke break. Worst case O(n²) time, O(1) space. n = 10^5 pe 5 × 10^9 operations, TLE.

#### Optimal intuition
Pattern: **variable sliding window, Template 2 (shortest valid)**. Saare numbers positive hain, toh validity (sum ≥ target) monotonic hai: valid window ko badhao toh sum aur badhega, valid hi rahegi. Toh:

- `right` badhao aur sum mein jodo.
- **Jab tak** sum ≥ target hai: ye window valid hai, iski length record karo, phir left wala element hata ke dekho ki aur chhoti window bhi valid hai kya.

Har `right` ke liye ye loop us `right` pe khatam hone wali sabse chhoti valid window dhoondh leta hai. Saare `right` ka minimum hi answer hai.

Follow-up (LeetCode bhi poochta hai): O(n log n) solution? Prefix sums strictly increasing hain (positive numbers), toh har `i` ke liye `prefix[i] + target` ko binary search se dhoondho. Binary Search topic mein ye pattern aayega. Interview mein O(n) window hi best hai, lekin follow-up ka jawab ready rakho.

#### Dry run
`target = 7, nums = [2, 3, 1, 2, 4, 3]`

| right | add | sum (add ke baad) | while sum ≥ 7: record, remove | left (baad mein) | best |
|---|---|---|---|---|---|
| 0 | 2 | 2 | – | 0 | ∞ |
| 1 | 3 | 5 | – | 0 | ∞ |
| 2 | 1 | 6 | – | 0 | ∞ |
| 3 | 2 | 8 | [0..3] len 4 → best 4; remove 2 → sum 6 | 1 | 4 |
| 4 | 4 | 10 | [1..4] len 4; remove 3 → 7. [2..4] len 3 → best 3; remove 1 → 6 | 3 | 3 |
| 5 | 3 | 9 | [3..5] len 3; remove 2 → 7. [4..5] len 2 → best 2; remove 4 → 3 | 5 | 2 |

Answer 2.

#### Java code
```java
class Solution {
    public int minSubArrayLen(int target, int[] nums) {
        int left = 0, sum = 0, best = Integer.MAX_VALUE;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            while (sum >= target) {                        // valid: record, then try a shorter one
                best = Math.min(best, right - left + 1);   // record BEFORE removing nums[left]
                sum -= nums[left++];
            }
        }
        return best == Integer.MAX_VALUE ? 0 : best;       // no valid window at all
    }
}
```

`sum` kabhi `target - 1 + nums[right]` se zyada nahi hota (≈ 10^9 + 10^4), toh `int` safe hai.

#### Complexity
Time: O(n) — har element ek baar add aur zyada se zyada ek baar remove (amortised). Space: O(1).

#### Common mistakes
- `while` ki jagah `if`: right = 4 pe do baar shrink karna tha, `if` sirf ek karta aur best 3 pe atak jaata.
- Answer ko shrink ke baad record karna: remove ke baad window shayad valid hi na ho, galat (chhota) answer aa jaayega.
- Koi valid window na mile toh `Integer.MAX_VALUE` return kar dena. Question 0 maangta hai.
- Yahi code negative numbers pe chala dena. Negatives ke saath (LeetCode 862) validity monotonic nahi rehti; wahan prefix sum + monotonic deque lagta hai.
:::

::: tutorial longest-repeating-character-replacement
#### Problem (apne words mein)
Uppercase English letters ki string `s` aur ek number `k` diya hai. Tum zyada se zyada `k` characters ko kisi bhi uppercase letter mein badal sakte ho. Batao ki aisa karne ke baad, ek hi letter se bana sabse lamba substring kitna lamba ho sakta hai.

Example: `s = "ABAB", k = 2` → 4 (dono A ko B bana do). `s = "AABABBA", k = 1` → 4 (`"AABA"` mein B ko A bana do).

#### Brute force
Har substring ke liye `length − (sabse common letter ka count)` nikaalo; ye k se kam ya barabar ho toh valid. Har start se aage badhte hue counts incrementally update karo: O(26·n²) ya O(n²). n = 10^5 pe TLE.

#### Optimal intuition
Pattern: **variable window + max frequency**. Ek window ko ek hi letter ka banane ke liye smartest choice hai uske sabse common letter ko rehne dena aur baaki sab badalna. Toh window valid hai agar:

> `windowLength − maxFreq ≤ k`

Ye condition monotonic hai: window se ek character hatao toh length 1 kam hoti hai aur maxFreq zyada se zyada 1 kam, toh `length − maxFreq` badh nahi sakta. Isliye Template 1 (longest valid) chalta hai.

**Stale maxFreq trick**: shrink karte waqt maxFreq ko kam karne ki zaroorat nahi. Humein sirf longest length chahiye, aur length `maxFreq + k` se upar tabhi jaa sakti hai jab maxFreq naya (real) record banaye. Jab maxFreq stale hota hai, window bas same size pe slide karti hai aur best answer nahi badalta, toh galat answer kabhi record nahi hota. Bonus: is trick ki wajah se window kabhi sikudti nahi, toh `while` sirf ek baar chalta hai (`if` likho toh bhi same result).

#### Dry run
`s = "AABABBA", k = 1` (indices 0..6: A A B A B B A)

| right | char | counts (A, B) | maxFreq | len − maxFreq | action | left | best |
|---|---|---|---|---|---|---|---|
| 0 | A | 1, 0 | 1 | 1 − 1 = 0 | – | 0 | 1 |
| 1 | A | 2, 0 | 2 | 2 − 2 = 0 | – | 0 | 2 |
| 2 | B | 2, 1 | 2 | 3 − 2 = 1 | – | 0 | 3 |
| 3 | A | 3, 1 | 3 | 4 − 3 = 1 | – | 0 | 4 |
| 4 | B | 3, 2 | 3 | 5 − 3 = 2 > 1 | s[0]='A' hatao → A = 2 | 1 | 4 |
| 5 | B | 2, 3 | 3 | 5 − 3 = 2 > 1 | s[1]='A' hatao → A = 1 | 2 | 4 |
| 6 | A | 2, 3 | 3 | 5 − 3 = 2 > 1 | s[2]='B' hatao → B = 2 | 3 | 4 |

Right = 4 ke baad window `"ABAB"` hai: asli maxFreq 2 hai, lekin stored maxFreq 3 (stale). Window sach mein invalid hai, phir bhi uski length (4) best se zyada nahi, toh koi nuksaan nahi. Right = 5 pe window `"BABB"` (B = 3) real mein valid hai. Answer 4.

#### Java code
```java
class Solution {
    public int characterReplacement(String s, int k) {
        int[] cnt = new int[26];
        int left = 0, maxFreq = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            int c = s.charAt(right) - 'A';
            cnt[c]++;
            maxFreq = Math.max(maxFreq, cnt[c]);        // only the new char's count changed
            while (right - left + 1 - maxFreq > k) {    // more than k chars would need replacing
                cnt[s.charAt(left) - 'A']--;            // maxFreq is NOT decreased (stale is fine)
                left++;
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — har step O(1), maxFreq update bhi sirf naye character se. Space: O(1) — 26 size ka array.

#### Common mistakes
- Shrink karte waqt `maxFreq--` kar dena: hata hua character shayad max wala tha hi nahi. Ya toh stale rehne do, ya 26 counts scan karke sahi max nikaalo (O(26·n), woh bhi accepted).
- Poori string ke most frequent letter ko fix karke sochna. Har window ka apna majority letter ho sakta hai (`"AABBBB"` mein end mein B jeetta hai).
- Condition ulti likhna: `maxFreq ≤ k` ya `length ≤ k`. Replace hone wale characters `length − maxFreq` hain.
- Uppercase input pe `'a'` subtract karna: negative index, crash.
:::

::: tutorial permutation-in-string
#### Problem (apne words mein)
Do lowercase strings `s1` aur `s2` di hain. Batao ki kya `s2` mein koi aisa contiguous substring hai jo `s1` ka permutation (yaani anagram: same letters, same counts, koi bhi order) ho.

Example: `s1 = "ab", s2 = "eidbaooo"` → `true` (`"ba"`). `s1 = "ab", s2 = "eidboaoo"` → `false`.

#### Brute force
`s2` ka har length-m substring (m = `s1.length()`) lo, use sort karke sorted `s1` se compare karo: O(n · m log m). Ya har substring ke counts nikaalo: O(n · m). Dono mein har window ka kaam dobara ho raha hai.

#### Optimal intuition
Pattern: **fixed window + frequency match**. Anagram ki length hamesha m hogi, toh window ka size fixed hai. Har slide pe ek character aata hai, ek jaata hai, toh counts O(1) mein update hote hain.

Compare kaise karein? `Arrays.equals(need, win)` har step O(26), total O(26·n), jo interview mein bilkul theek hai. O(1) compare ke liye **`matches` counter**: kitne letters (26 mein se) ke counts `need` aur `win` mein barabar hain. Kisi letter ka count badalne se pehle woh match kar raha tha toh `matches--`; badalne ke baad match karne laga toh `matches++`. `matches == 26` matlab window anagram hai.

Shuru mein window khaali hai, toh jin letters ka `need` 0 hai woh already match kar rahe hain. Isliye initial `matches` = un letters ki ginti jinka `need[c] == 0`.

#### Dry run
`s1 = "ab"` (need: a = 1, b = 1), `s2 = "eidbaooo"`, m = 2. Shuru mein 24 letters match (a aur b ko chhod ke sab ka need 0 hai).

| right | aaya | gaya | window | matches (baad mein) | full window? |
|---|---|---|---|---|---|
| 0 | e | – | "e" | 23 (e ab match nahi) | nahi |
| 1 | i | – | "ei" | 22 | haan, 22 ≠ 26 |
| 2 | d | e | "id" | 22 (d bigda, e sudhra) | 22 ≠ 26 |
| 3 | b | i | "db" | 24 (b sudhra, i sudhra) | 24 ≠ 26 |
| 4 | a | d | "ba" | 26 (a sudhra, d sudhra) | **26 → true** |

#### Java code
```java
class Solution {
    public boolean checkInclusion(String s1, String s2) {
        int m = s1.length(), n = s2.length();
        if (m > n) return false;
        int[] need = new int[26], win = new int[26];
        for (int i = 0; i < m; i++) need[s1.charAt(i) - 'a']++;
        int matches = 0;                                // letters whose window count equals need
        for (int c = 0; c < 26; c++) if (need[c] == 0) matches++;   // empty window matches these
        for (int right = 0; right < n; right++) {
            int in = s2.charAt(right) - 'a';
            if (win[in] == need[in]) matches--;         // was matching, about to change
            win[in]++;
            if (win[in] == need[in]) matches++;
            if (right >= m) {                           // window too big: drop s2[right - m]
                int out = s2.charAt(right - m) - 'a';
                if (win[out] == need[out]) matches--;
                win[out]--;
                if (win[out] == need[out]) matches++;
            }
            if (right >= m - 1 && matches == 26) return true;
        }
        return false;
    }
}
```

#### Complexity
Time: O(26 + n) = O(n) — har slide pe constant kaam. Space: O(1) — do 26-size arrays.

#### Common mistakes
- `matches` ko match/mismatch ke "transition" pe update na karna, balki har baar `matches++` kar dena. Counter sirf tab badalta hai jab koi letter match state mein aata ya usse bahar jaata hai.
- Window full hone se pehle hi answer check karna (adhoori window). Yahan `right >= m - 1` guard lagao.
- `m > n` case bhool jaana. Ye code bina guard ke bhi false deta, lekin guard se intent saaf rehta hai aur bekaar kaam bachta hai.
- HashMap ke counts ko `==` se compare karna (`Integer` cache trap, 127 ke upar fail). Lowercase letters hain toh `int[26]` lo.
:::

::: tutorial minimum-window-substring
#### Problem (apne words mein)
Do strings `s` aur `t` di hain (upper aur lowercase letters). `s` ka sabse chhota substring dhoondo jismein `t` ke saare characters aa jaayein, duplicates ke saath (agar `t` mein do 'A' hain toh window mein bhi kam se kam do 'A' chahiye). Aisa koi substring na ho toh `""` return karo.

Example: `s = "ADOBECODEBANC", t = "ABC"` → `"BANC"`. `s = "a", t = "aa"` → `""`.

#### Brute force
Har substring check karo ki woh `t` ko cover karta hai ya nahi: O(n²) substrings, har check O(52) (counts compare). Total O(n²) se upar; n = 10^5 pe TLE.

#### Optimal intuition
Pattern: **variable window, Template 2 (shortest valid) + need/missing counter**. "Window `t` ko cover karti hai" monotonic hai: covering window ko badhao toh cover karti hi rahegi. Toh right badhao, aur jab tak window valid hai, record karke left se sikodo.

Validity O(1) mein kaise check ho? Do cheezein:

- `need[c]`: character c abhi aur kitna chahiye. Shuru mein `t` ke counts. Window mein c aaya toh `need[c]--`. Negative matlab window mein c **zarurat se zyada** (surplus) hai.
- `missing`: `t` ke kitne characters (duplicates ginke) abhi cover nahi hue. Shuru mein `t.length()`.

Character c andar aaya: agar `need[c] > 0` tha (sach mein zaroorat thi), toh `missing--`. Phir `need[c]--`. Character c bahar gaya: `need[c]++`, aur agar ab `need[c] > 0` hai (surplus nahi tha, ek zaroori copy chali gayi), toh `missing++`. **`missing == 0` matlab window valid.**

Answer string loop ke andar mat banao. Sirf best start aur length yaad rakho, end mein ek baar `substring`.

#### Dry run
`s = "ADOBECODEBANC"` (index 0..12), `t = "ABC"` → need: A = 1, B = 1, C = 1, missing = 3. Sirf important steps:

| right | char | missing (baad mein) | valid window pe kya hua | left (baad mein) | best |
|---|---|---|---|---|---|
| 0 | A | 2 | – | 0 | – |
| 3 | B | 1 | – | 0 | – |
| 5 | C | 0 | "ADOBEC" (len 6) record; 'A' hata → missing 1 | 1 | "ADOBEC" |
| 9 | B | 1 | B surplus (need[B] = −1), missing same | 1 | "ADOBEC" |
| 10 | A | 0 | "DOBECODEBA" (10), phir D, O, B (surplus), E hatao; "CODEBA" (6) bhi 6 se chhota nahi; 'C' hata → missing 1 | 6 | "ADOBEC" |
| 12 | C | 0 | "ODEBANC" (7); O, D hatao; "EBANC" (5) → best; E hatao; "BANC" (4) → best; 'B' hata → missing 1 | 10 | "BANC" |

Answer `"BANC"`. Dekho right = 10 pe left ek saath 1 se 6 tak gaya. Yahi amortised O(n) hai.

#### Java code
```java
class Solution {
    public String minWindow(String s, String t) {
        if (t.length() > s.length()) return "";
        int[] need = new int[128];                 // > 0: still missing, < 0: surplus in the window
        for (int i = 0; i < t.length(); i++) need[t.charAt(i)]++;
        int missing = t.length();                  // chars of t (with duplicates) not yet covered
        int left = 0, bestStart = 0, bestLen = Integer.MAX_VALUE;
        for (int right = 0; right < s.length(); right++) {
            char in = s.charAt(right);
            if (need[in] > 0) missing--;           // this char was actually needed
            need[in]--;
            while (missing == 0) {                 // window covers t: record, then shrink
                if (right - left + 1 < bestLen) {
                    bestLen = right - left + 1;
                    bestStart = left;
                }
                char out = s.charAt(left++);
                need[out]++;
                if (need[out] > 0) missing++;      // we just dropped a needed copy
            }
        }
        return bestLen == Integer.MAX_VALUE ? "" : s.substring(bestStart, bestStart + bestLen);
    }
}
```

#### Complexity
Time: O(|s| + |t|) — har character `s` mein ek baar aata hai aur zyada se zyada ek baar jaata hai. Space: O(1) — 128 size ka fixed array.

#### Common mistakes
- `t` ke duplicates ignore karna (Set use karna). `t = "AA"` ke liye ek 'A' wali window valid nahi hai.
- Surplus character aane pe bhi `missing--` kar dena. Sirf tab ghatao jab `need[c] > 0` tha, warna window jaldi "valid" lagne lagegi.
- `int[26]` lena jabki upper aur lowercase dono hain. `int[128]` lo (ya `int[58]` with `c - 'A'`).
- Har valid window pe `s.substring(...)` bana ke compare karna: bekaar O(n) kaam aur garbage. Start aur length store karo, end mein ek baar banao.
:::

::: quiz
@q "Longest subarray with sum ≤ k" wala sliding window code tum aise array pe chalate ho jismein negative numbers bhi hain. Kya hoga?
@options
- Sahi answer aayega, bas thoda slow
- Galat answer aa sakta hai, kyunki validity monotonic nahi rehti
- Hamesha TLE
- Compile error
@answer 2
@explain Negative number aane se invalid window badhane par valid ban sakti hai (`[5, -3]`, k = 4: `[5]` invalid, `[5, -3]` valid). Left pointer pehle hi aage nikal chuka hota hai, toh answer miss ho jaata hai. Negatives ke saath sum wale questions mein prefix sum socho.
:::

::: quiz
@q Ye counting code chalta hai (saare numbers non-negative):
```java nocheck
for (int right = 0; right < n; right++) {
    sum += nums[right];
    while (sum > limit) sum -= nums[left++];
    count += right - left + 1;
}
```
`right - left + 1` har step pe kya gin raha hai?
@options
- `left` se shuru hone wale saare valid subarrays
- `right` pe khatam hone wale saare valid subarrays
- Ab tak dekhi gayi windows ki total ginti
- Window mein distinct elements
@answer 2
@explain Shrink ke baad `[left..right]` sabse lambi valid window hai jo `right` pe khatam hoti hai, aur usse chhote saare suffix (`[left+1..right]`, ..., `[right..right]`) bhi valid hain. Ye exactly `right - left + 1` subarrays hain, har ek ka end `right` hai, toh koi double count nahi.
:::

::: quiz
@q "Kitne subarrays mein exactly k distinct integers hain?" Sabse clean O(n) approach kya hai?
@options
- Ek variable window, `while (distinct > k)` shrink, aur `distinct == k` pe `count += right - left + 1`
- `atMost(k) − atMost(k − 1)`, dono sliding window se
- Size k ki fixed window
- Sort karke two pointers
@answer 2
@explain Exactly-k monotonic nahi hai, toh ek right ke liye valid starts ek beech ka range hote hain, aur pehla option zyada count kar dega. "At most k" monotonic hai aur Template 3 se countable hai. Exactly k = atMost(k) − atMost(k − 1).
:::

::: quiz
@q "Shortest valid window" template (jaise sum ≥ target) mein answer kab update karna chahiye?
@options
- Shrink loop khatam hone ke baad
- Shrink loop ke andar, left element hatane se pehle
- Shrink loop ke andar, left element hatane ke baad
- Sirf loop khatam hone par, ek baar
@answer 2
@explain Loop ke andar window valid hai, toh wahi record karo. Element hatane ke baad window shayad valid hi na rahe, aur loop ke baad toh window pakka invalid hai (isliye loop ruka).
:::

::: quiz
@q Variable sliding window mein `for` ke andar `while` hai. Overall time complexity kya hai?
@options
- O(n²), kyunki loop ke andar loop hai
- O(n log n)
- O(n), kyunki left aur right dono poore run mein maximum n baar badhte hain
- O(n·k)
@answer 3
@explain Amortised analysis: har index ek baar window mein aata hai aur zyada se zyada ek baar jaata hai. While loop ka total kaam poore run mein n se zyada nahi, toh O(n).
:::

::: quiz
@q Array mein negative numbers bhi hain. Puchha hai: "kitne subarrays ka sum exactly k hai?" Kaunsa approach lagaoge?
@options
- Variable sliding window
- Prefix sum + HashMap (`count[prefix − k]`)
- Fixed window of size k
- Sort + binary search
@answer 2
@explain Negatives ki wajah se sum monotonic nahi hai, toh sliding window kaam nahi karega. Prefix sum + HashMap har index pe poochta hai "kitne pehle wale prefixes `prefix − k` the?", O(n), negatives se koi farak nahi.
:::

::: quiz
@q "At most k distinct" window mein state `HashMap<Integer, Integer> cnt` hai. Remove aise likha hai: `cnt.put(x, cnt.get(x) - 1);` aur condition `while (cnt.size() > k)`. Bug kya hai?
@options
- Koi bug nahi
- Count 0 hone par key map mein reh jaati hai, toh `cnt.size()` distinct count se zyada batata hai
- `put` ki jagah `merge` likhna zaroori hai, warna compile error
- HashMap ki jagah TreeMap chahiye
@answer 2
@explain Zero-count key ab bhi map mein hai, toh `size()` usko bhi ginta hai. Window bekaar mein zyada sikud jaayegi aur answer galat aayega. Count 0 hone par `cnt.remove(x)` karo, ya alag `distinct` counter rakho.
:::

::: quiz
@q Longest Repeating Character Replacement mein window kab valid hai (k = allowed replacements)?
@options
- `windowLength − maxFreq ≤ k`
- `maxFreq ≤ k`
- `windowLength ≤ k`
- `distinct ≤ k`
@answer 1
@explain Sabse common letter ko rehne do aur baaki `windowLength − maxFreq` letters badlo. Ye badlav k se zyada nahi hone chahiye.
:::

::: quiz
@q "Array ke dono ends se elements hatao taaki hataaye gaye elements ka sum x ho; minimum kitne hatane padenge?" (saare numbers positive). Sabse achha reframe kya hai?
@options
- Har possible left-count aur right-count try karo (O(n²))
- Beech mein bachi contiguous window ka sum `total − x` hona chahiye; sabse lambi aisi window dhoondo
- Array sort karke greedy bade elements hatao
- Size x ki fixed window
@answer 2
@explain Dono ends se hatane ke baad jo bachta hai woh hamesha ek contiguous subarray hai. Minimum hatana = maximum bachana. Positive numbers hain toh "longest window with sum = total − x" seedha sliding window se O(n) mein.
:::

::: quiz
@q "Har size-k window ka maximum batao." Window state ke liye sirf ek `int max` variable kyun kaafi nahi hai?
@options
- Kyunki max nikaalna O(log n) hai
- Kyunki max element window se bahar jaaye toh naya max O(1) mein pata nahi chalta; iske liye monotonic deque chahiye
- Kyunki int overflow ho jaayega
- Kaafi hai, ek variable se kaam chal jaata hai
@answer 2
@explain Sum ko remove karna aasaan hai (subtract), max ko nahi. Monotonic deque (Stack & Queue topic) mein candidates decreasing order mein rehte hain, toh front hamesha current window ka max hota hai: total O(n).
:::

<!-- ===== Practice set (hint + approach) ===== -->

::: practice find-all-anagrams-in-a-string
@hint
Permutation in String yaad hai? Wahi fixed window, bas pehla match milne pe rukna nahi hai: har matching window ka start index collect karo.
@approach
Window size = `p.length()` (m). `need[26]` mein p ke counts, `win[26]` mein window ke counts. Right wala character add karo, `right - m` wala remove. Window full hai (`right >= m - 1`) aur counts barabar hain toh start index `right - m + 1` list mein daalo. Compare ke liye `Arrays.equals` (O(26) per step) kaafi hai; chaho toh tutorial wala `matches` counter laga ke O(1) kar do. `m > n` ho toh khaali list.

Time: O(26·n). Space: O(1) (output ke alawa).

```java
class Solution {
    public List<Integer> findAnagrams(String s, String p) {
        List<Integer> res = new ArrayList<>();
        int n = s.length(), m = p.length();
        if (m > n) return res;
        int[] need = new int[26], win = new int[26];
        for (int i = 0; i < m; i++) need[p.charAt(i) - 'a']++;
        for (int right = 0; right < n; right++) {
            win[s.charAt(right) - 'a']++;
            if (right >= m) win[s.charAt(right - m) - 'a']--;   // keep the window at size m
            if (right >= m - 1 && Arrays.equals(need, win)) res.add(right - m + 1);
        }
        return res;
    }
}
```
:::

::: practice fruit-into-baskets
@hint
Do baskets hain aur har basket mein sirf ek type. Problem ko "window mein maximum kitne alag types" wali language mein translate karo.
@approach
Ye seedha "longest subarray with at most 2 distinct values" hai (Template 1). State: `cnt[type]` (constraints mein types `0..n-1` hain, toh `int[n]` chalega; warna HashMap) aur ek `distinct` counter. Right add: count 0 se 1 hua toh `distinct++`. `while (distinct > 2)`: left wala hatao, count 1 se 0 hua toh `distinct--`. Shrink ke baad length record. Ye "at most K distinct" ka general template hai, yahan K = 2.

Time: O(n). Space: O(n) for the count array.

```java
class Solution {
    public int totalFruit(int[] fruits) {
        int[] cnt = new int[fruits.length];        // fruit types are in [0, n)
        int left = 0, distinct = 0, best = 0;
        for (int right = 0; right < fruits.length; right++) {
            if (cnt[fruits[right]]++ == 0) distinct++;
            while (distinct > 2) {
                if (--cnt[fruits[left]] == 0) distinct--;
                left++;
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```
:::

::: practice max-consecutive-ones-iii
@hint
Flip actually karne ki zaroorat nahi hai. Agar kisi window mein zeros ki ginti k se zyada nahi, toh kya woh poori window 1s ki ban sakti hai?
@approach
Longest window with `zeros <= k` (Template 1). Right pe 0 aaya toh `zeros++`. `while (zeros > k)`: left pe 0 tha toh `zeros--`, phir `left++`. Shrink ke baad `best = max(best, right - left + 1)`. k = 0 pe ye simple "longest run of 1s" ban jaata hai, alag handling nahi chahiye.

Time: O(n). Space: O(1).

```java
class Solution {
    public int longestOnes(int[] nums, int k) {
        int left = 0, zeros = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            if (nums[right] == 0) zeros++;
            while (zeros > k) {
                if (nums[left++] == 0) zeros--;
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```
:::

::: practice subarray-product-less-than-k
@hint
Saare numbers positive hain, toh product bhi sum ki tarah monotonic hai. Har right ke liye socho: kitne valid subarrays exactly yahin khatam hote hain? Aur k ki chhoti values pe dhyaan do.
@approach
Template 3 (counting). `prod *= nums[right]`; `while (prod >= k)` → `prod /= nums[left++]`; phir `count += right - left + 1`. Edge case: `k <= 1` ho toh koi bhi product (minimum 1) k se strictly kam nahi ho sakta, seedha 0 return karo. Is guard ke bina empty window pe bhi `prod = 1 >= k` rehta aur `left` array ke bahar chala jaata.

Time: O(n). Space: O(1). Product `k × 1000` se upar nahi jaata, `long` bas safety ke liye.

```java
class Solution {
    public int numSubarrayProductLessThanK(int[] nums, int k) {
        if (k <= 1) return 0;                      // every product is >= 1
        long prod = 1;
        int left = 0, count = 0;
        for (int right = 0; right < nums.length; right++) {
            prod *= nums[right];
            while (prod >= k) prod /= nums[left++];
            count += right - left + 1;             // subarrays ending at right
        }
        return count;
    }
}
```
:::

::: practice count-number-of-nice-subarrays
@hint
"Exactly k odd numbers" monotonic nahi hai. Kya "at most k odd numbers" monotonic hai? Dono ko kaise jodoge?
@approach
Odd ko 1 aur even ko 0 maano. Answer = `atMost(k) − atMost(k − 1)`, jahan `atMost(g)` Template 3 hai: odd count g se zyada ho toh shrink, phir `count += right - left + 1`. (k ≥ 1 hai, toh `k − 1` negative nahi hota, phir bhi guard rakhna achhi aadat hai.) Alternative: prefix sum + `int[n + 1]` count array, jahan prefix = ab tak ke odd numbers, `res += count[prefix - k]`.

Time: O(n). Space: O(1).

```java
class Solution {
    public int numberOfSubarrays(int[] nums, int k) {
        return atMost(nums, k) - atMost(nums, k - 1);
    }

    private int atMost(int[] nums, int k) {
        if (k < 0) return 0;
        int left = 0, odd = 0, count = 0;
        for (int right = 0; right < nums.length; right++) {
            odd += nums[right] & 1;
            while (odd > k) odd -= nums[left++] & 1;
            count += right - left + 1;
        }
        return count;
    }
}
```
:::

::: practice subarrays-with-k-different-integers
@hint
Exactly k distinct ko seedha ek window se count karna mushkil hai, kyunki ek right ke liye valid starts beech ka ek range hote hain. Isse do "at most" questions mein tod do.
@approach
`exactly(k) = atMost(k) − atMost(k − 1)`. `atMost(k)`: Template 3, state = `cnt[]` (values `1..n` hain toh `int[n + 1]`) + `distinct` counter; right add (0 → 1 pe `distinct++`), `while (distinct > k)` left hatao (1 → 0 pe `distinct--`), phir `count += right - left + 1`. Har call apna fresh count array banaye.

Time: O(n). Space: O(n).

```java
class Solution {
    public int subarraysWithKDistinct(int[] nums, int k) {
        return atMost(nums, k) - atMost(nums, k - 1);
    }

    private int atMost(int[] nums, int k) {
        int[] cnt = new int[nums.length + 1];      // values are in [1, n]
        int left = 0, distinct = 0, count = 0;
        for (int right = 0; right < nums.length; right++) {
            if (cnt[nums[right]]++ == 0) distinct++;
            while (distinct > k) {
                if (--cnt[nums[left++]] == 0) distinct--;
            }
            count += right - left + 1;
        }
        return count;
    }
}
```
:::

::: practice minimum-operations-to-reduce-x-to-zero
@hint
Left se kuch aur right se kuch elements hatane ke baad jo bachta hai, woh kaisa dikhta hai? Minimum hatana = maximum bachana.
@approach
Hataye gaye elements ka sum x hai, toh beech mein bacha contiguous hissa ka sum `target = total − x` hai. Minimum operations = n − (longest subarray with sum exactly `target`). Saare numbers positive hain, toh Template 1: grow, `while (sum > target)` shrink, aur `sum == target` pe length record karo. `target < 0` → −1. `target == 0` (poora array hatana hai) pe window khaali (length 0) ho jaati hai aur answer n aata hai; code ise apne aap handle karta hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public int minOperations(int[] nums, int x) {
        int total = 0;
        for (int v : nums) total += v;             // at most 1e5 * 1e4 = 1e9, fits in int
        int target = total - x;                    // the middle part we keep must sum to this
        if (target < 0) return -1;
        int left = 0, sum = 0, longest = -1;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            while (sum > target) sum -= nums[left++];
            if (sum == target) longest = Math.max(longest, right - left + 1);
        }
        return longest == -1 ? -1 : nums.length - longest;
    }
}
```
:::

::: practice binary-subarrays-with-sum
@hint
Zeros ki wajah se same sum wale kai windows bante hain, aur goal 0 bhi ho sakta hai. "Exactly" ko "at most" mein badlo.
@approach
`atMost(goal) − atMost(goal − 1)`, jahan `atMost(g)` Template 3 hai (window sum ≤ g, `count += right - left + 1`), aur `g < 0` pe 0 return (goal = 0 wala case). Alternative jo utna hi achha hai: prefix sum + `int[n + 1]` count array (prefix kabhi n se bada nahi hota): har index pe `res += cnt[prefix - goal]` (agar index valid ho), phir `cnt[prefix]++`.

Time: O(n). Space: O(1).

```java
class Solution {
    public int numSubarraysWithSum(int[] nums, int goal) {
        return atMost(nums, goal) - atMost(nums, goal - 1);
    }

    private int atMost(int[] nums, int g) {
        if (g < 0) return 0;
        int left = 0, sum = 0, count = 0;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            while (sum > g) sum -= nums[left++];
            count += right - left + 1;
        }
        return count;
    }
}
```
:::

::: practice maximum-points-you-can-obtain-from-cards
@hint
Exactly k cards dono ends se uthane hain. Jo n − k cards bach gaye, woh array mein kaise arranged hain?
@approach
Bache hue n − k cards hamesha ek contiguous window hain, toh answer = total − (size n − k wali window ka minimum sum), ek fixed window. Ya seedha k cards wala view: pehle left ke saare k cards lo, phir ek-ek karke left ka sabse andar wala card chhodo aur right end se ek card lo. Ye k + 1 combinations hain, har ek O(1) mein. k == n ho toh answer total hai, dono tareeke ise handle karte hain.

Time: O(k). Space: O(1).

```java
class Solution {
    public int maxScore(int[] cardPoints, int k) {
        int n = cardPoints.length, sum = 0;
        for (int i = 0; i < k; i++) sum += cardPoints[i];      // take all k cards from the left
        int best = sum;
        for (int i = 1; i <= k; i++) {                          // move one pick from the left end to the right end
            sum += cardPoints[n - i] - cardPoints[k - i];
            best = Math.max(best, sum);
        }
        return best;
    }
}
```
:::

::: practice longest-subarray-of-1s-after-deleting-one-element
@hint
Ek element delete karna compulsory hai. Window mein kitne zeros allow kar sakte ho, aur final length mein se kya ghatana padega?
@approach
Max Consecutive Ones III with k = 1: longest window with at most one zero. Delete karna zaroori hai, toh answer = window length − 1 (window mein zero hai toh wahi delete hoga; saare 1s hain toh koi ek 1 delete karna padega). Isliye saare 1s wale array ka answer n − 1 hai, n nahi. Code mein length − 1 seedha `right - left` likh do.

Time: O(n). Space: O(1).

```java
class Solution {
    public int longestSubarray(int[] nums) {
        int left = 0, zeros = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            if (nums[right] == 0) zeros++;
            while (zeros > 1) {
                if (nums[left++] == 0) zeros--;
            }
            best = Math.max(best, right - left);   // window length - 1: one element must go
        }
        return best;
    }
}
```
:::

::: practice contains-duplicate-ii
@hint
`|i − j| <= k` ka matlab: kya current element pichhle k elements mein se kisi ke barabar hai? Un "pichhle k" ko ek window maano.
@approach
HashSet ko size-k window ki tarah use karo. Index i pe `set.add(nums[i])` false de toh pichhle k mein duplicate mila: `true`. Warna add ho gaya; ab set ka size k se zyada hai toh sabse purana `nums[i - k]` hata do. Set mein hamesha last k values rehti hain (sab distinct, warna pehle hi return ho jaata). Alternative: HashMap value → last index, aur `i - last <= k` check.

Time: O(n). Space: O(min(n, k)).

```java
class Solution {
    public boolean containsNearbyDuplicate(int[] nums, int k) {
        Set<Integer> window = new HashSet<>();     // the last k values
        for (int i = 0; i < nums.length; i++) {
            if (!window.add(nums[i])) return true;
            if (window.size() > k) window.remove(nums[i - k]);
        }
        return false;
    }
}
```
:::

::: practice number-of-substrings-containing-all-three-characters
@hint
"Kam se kam ek a, ek b, ek c" wali window ko badhao toh woh valid hi rehti hai. Har right ke liye kitne starting points kaam karte hain?
@approach
"At least" wala counting: `cnt[3]`, right ka character add karo; `while` teeno counts > 0 hain: left wala hatao, `left++`. Loop ke baad starts `0..left-1` sab valid the (unki window `[start..right]` mein a, b, c teeno hain, kyunki woh `[left-1..right]` ko aur badhaati hain), toh `count += left`. Alternative: a, b, c ke last seen index rakho; har right pe `count += 1 + min(lastA, lastB, lastC)` (shuru mein −1).

Time: O(n). Space: O(1).

```java
class Solution {
    public int numberOfSubstrings(String s) {
        int[] cnt = new int[3];
        int left = 0, count = 0;
        for (int right = 0; right < s.length(); right++) {
            cnt[s.charAt(right) - 'a']++;
            while (cnt[0] > 0 && cnt[1] > 0 && cnt[2] > 0) {   // shrink while still valid
                cnt[s.charAt(left++) - 'a']--;
            }
            count += left;                         // starts 0..left-1 all give valid substrings
        }
        return count;
    }
}
```
:::

::: practice maximum-number-of-vowels-in-a-substring-of-given-length
@hint
Window ka size fixed hai. Ek slide pe vowels ka count kitna badal sakta hai?
@approach
Fixed window, state = window mein vowels ka count. Right ka char vowel ho toh +1, `right - k` wala vowel ho toh −1, aur `right >= k - 1` se max record karo. Answer k se zyada ho hi nahi sakta, toh `best == k` milte hi early return kar sakte ho.

Time: O(n). Space: O(1).

```java
class Solution {
    public int maxVowels(String s, int k) {
        int vowels = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            if (isVowel(s.charAt(right))) vowels++;
            if (right >= k && isVowel(s.charAt(right - k))) vowels--;
            if (right >= k - 1) best = Math.max(best, vowels);
            if (best == k) return k;               // cannot do better than all vowels
        }
        return best;
    }

    private boolean isVowel(char c) {
        return c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u';
    }
}
```
:::

::: practice frequency-of-the-most-frequent-element
@hint
Sirf +1 operations allowed hain, toh sabko kisi aisi value tak badhana hai jo array mein maujood hai. Sort karne ke baad, kisi value tak laane ke liye kaunse elements sabse saste padte hain?
@approach
Sort karo. Window `[left..right]` ke saare elements ko `nums[right]` (window ka max) tak laane ka cost = `nums[right] × length − windowSum`. Cost ≤ k toh window valid. Right badhne se cost badhti hai, left sikudne se ghatti hai, toh monotonic hai: Template 1 (`while cost > k` shrink). Answer = max length. `nums[right] × length` 10^10 tak ja sakta hai, toh `long` mein cast karo.

Time: O(n log n) (sorting). Space: O(1) (sort ke alawa).

```java
class Solution {
    public int maxFrequency(int[] nums, int k) {
        Arrays.sort(nums);
        long sum = 0;
        int left = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            // cost to raise every element of [left..right] up to nums[right]
            while ((long) nums[right] * (right - left + 1) - sum > k) {
                sum -= nums[left++];
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```
:::

::: practice get-equal-substrings-within-budget
@hint
Har position ka badalne ka cost alag se nikaal lo. Ab question kis jaane-pehchane form mein badal gaya?
@approach
`cost[i] = |s[i] − t[i]|` (hamesha non-negative). Ab ye "longest subarray with sum ≤ maxCost" hai, bilkul Template 1. Alag array banane ki bhi zaroorat nahi, loop mein hi cost nikaal lo.

Time: O(n). Space: O(1).

```java
class Solution {
    public int equalSubstring(String s, String t, int maxCost) {
        int left = 0, cost = 0, best = 0;
        for (int right = 0; right < s.length(); right++) {
            cost += Math.abs(s.charAt(right) - t.charAt(right));
            while (cost > maxCost) {
                cost -= Math.abs(s.charAt(left) - t.charAt(left));
                left++;
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```
:::

::: practice maximum-sum-of-distinct-subarrays-with-length-k
@hint
Window ka size fixed hai. Sum ke saath aur kya track karoge jisse O(1) mein pata chale ki window ke saare elements distinct hain?
@approach
Fixed window of size k. State: `long sum`, `cnt[value]` aur `distinct` (kitni values ka count > 0 hai). Window full hai aur `distinct == k` hai toh saare elements alag hain, sum se best update karo. Koi window valid na ho toh 0. Values ≤ 10^5 hain toh `int[100001]`, warna HashMap. Sum 10^10 tak ja sakta hai, `long` zaroori hai.

Time: O(n). Space: O(maxValue).

```java
class Solution {
    public long maximumSubarraySum(int[] nums, int k) {
        int[] cnt = new int[100_001];              // 1 <= nums[i] <= 1e5
        int distinct = 0;
        long sum = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            if (cnt[nums[right]]++ == 0) distinct++;
            sum += nums[right];
            if (right >= k) {
                int out = nums[right - k];
                if (--cnt[out] == 0) distinct--;
                sum -= out;
            }
            if (right >= k - 1 && distinct == k) best = Math.max(best, sum);
        }
        return best;
    }
}
```
:::

::: practice repeated-dna-sequences
@hint
Har length-10 window ek fixed window hai. "Pehle dekha hai kya?" kaunsa data structure batata hai? Bonus: sirf 4 letters hain, ek letter ko kitne bits chahiye?
@approach
Simple version: har window `s.substring(i, i + 10)` ko `seen` HashSet mein daalo; pehle se tha toh `result` set mein daalo (taaki output mein duplicate na aaye). O(10·n), bilkul accepted. Optimized: har letter 2 bits (A = 0, C = 1, G = 2, T = 3), toh 10 letters = 20 bits ka ek int. Rolling update: `mask = ((mask << 2) | code) & ((1 << 20) - 1)`, yaani purana letter apne aap bahar gir jaata hai. `seen` ek `byte[1 << 20]` array: 0 = kabhi nahi, 1 = ek baar, 2 = already report kiya.

Time: O(n). Space: O(4^10) fixed (~1 MB) + output.

```java
class Solution {
    public List<String> findRepeatedDnaSequences(String s) {
        List<String> res = new ArrayList<>();
        int[] code = new int[128];
        code['C'] = 1; code['G'] = 2; code['T'] = 3;          // 'A' stays 0
        byte[] seen = new byte[1 << 20];                       // 0 = never, 1 = once, 2 = reported
        int mask = 0, full = (1 << 20) - 1;
        for (int i = 0; i < s.length(); i++) {
            mask = ((mask << 2) | code[s.charAt(i)]) & full;   // keep only the last 10 letters
            if (i >= 9) {
                if (seen[mask] == 1) res.add(s.substring(i - 9, i + 1));
                if (seen[mask] < 2) seen[mask]++;
            }
        }
        return res;
    }
}
```
:::

::: practice substring-with-concatenation-of-all-words
@hint
Saare words ki length same hai (`w`). `s` ko `w`-size chunks mein padho toh ye "words ka" sliding window ban jaata hai. Kitne alag starting offsets try karne padenge?
@approach
`need` = words ka frequency map (duplicates ho sakte hain). Har offset `0..w-1` ke liye ek sliding window chalao jo ek step mein poora word (w characters) aage badhti hai:
1. Naya word `need` mein hai hi nahi → window reset (`left = right + w`), kyunki is word ke aar-paar koi answer nahi ban sakta.
2. Hai toh `win` mein count badhao; jab tak us word ka count `need` se zyada hai, left se words hatao (Template 1 ki tarah).
3. `used == words.length` → `left` ek answer hai; phir left se ek word hata ke aage badho.

Har offset pe O(n / w) words, har word ka substring O(w). Time: O(n·w). Space: O(m·w) (m = words ki ginti).

```java
class Solution {
    public List<Integer> findSubstring(String s, String[] words) {
        List<Integer> res = new ArrayList<>();
        int w = words[0].length(), total = words.length, n = s.length();
        if (n < w * total) return res;
        Map<String, Integer> need = new HashMap<>();
        for (String word : words) need.merge(word, 1, Integer::sum);
        for (int offset = 0; offset < w; offset++) {
            Map<String, Integer> win = new HashMap<>();
            int left = offset, used = 0;                   // used = words currently in the window
            for (int right = offset; right + w <= n; right += w) {
                String word = s.substring(right, right + w);
                if (!need.containsKey(word)) {             // a foreign word: no answer can cross it
                    win.clear();
                    used = 0;
                    left = right + w;
                    continue;
                }
                win.merge(word, 1, Integer::sum);
                used++;
                while (win.get(word) > need.get(word)) {   // too many copies: drop words from the left
                    win.merge(s.substring(left, left + w), -1, Integer::sum);
                    used--;
                    left += w;
                }
                if (used == total) {                       // the window holds exactly all words
                    res.add(left);
                    win.merge(s.substring(left, left + w), -1, Integer::sum);
                    used--;
                    left += w;
                }
            }
        }
        return res;
    }
}
```
:::

::: practice grumpy-bookstore-owner
@hint
Jin minutes mein owner grumpy nahi hai, un customers ko toh waise bhi khush hona hai. Technique lagane se sirf kya badalta hai?
@approach
Base = un minutes ke customers jahan `grumpy[i] == 0` (ye fixed hai). Technique `minutes` length ki ek window pe lagti hai aur extra gain deti hai = window ke andar jo grumpy minutes hain, unke customers. Fixed window se max extra gain nikaalo. Answer = base + maxGain.

Time: O(n). Space: O(1).

```java
class Solution {
    public int maxSatisfied(int[] customers, int[] grumpy, int minutes) {
        int base = 0, gain = 0, bestGain = 0;
        for (int i = 0; i < customers.length; i++) {
            if (grumpy[i] == 0) base += customers[i];
            else gain += customers[i];                          // customers we could rescue
            if (i >= minutes && grumpy[i - minutes] == 1) gain -= customers[i - minutes];
            bestGain = Math.max(bestGain, gain);
        }
        return base + bestGain;
    }
}
```
:::

::: practice minimum-recolors-to-get-k-consecutive-black-blocks
@hint
k consecutive black blocks chahiye. Kisi ek k-length window ko poora black banane mein kitne operations lagenge?
@approach
Kisi window ko black banane ka cost = us window mein 'W' ki ginti. Fixed window of size k, state = whites count; har full window pe minimum record karo.

Time: O(n). Space: O(1).

```java
class Solution {
    public int minimumRecolors(String blocks, int k) {
        int whites = 0, best = Integer.MAX_VALUE;
        for (int right = 0; right < blocks.length(); right++) {
            if (blocks.charAt(right) == 'W') whites++;
            if (right >= k && blocks.charAt(right - k) == 'W') whites--;
            if (right >= k - 1) best = Math.min(best, whites);
        }
        return best;
    }
}
```
:::

::: practice maximum-erasure-value
@hint
Ye Longest Substring Without Repeating Characters ka judwa bhai hai. Length ki jagah kya maximize karna hai, aur uske liye state mein kya jodna padega?
@approach
Template 1, state = `inWindow[value]` (values ≤ 10^4 hain toh `boolean[10001]`) + running `sum`. Right ki value pehle se window mein hai toh left se hataate jao (sum se bhi ghataao) jab tak woh nikal na jaaye. Phir add karo aur `best = max(best, sum)`. Sab positive hain, toh unique window jitni lambi, utna bada sum, lekin compare sum pe hi karo. Max sum ~10^9, `int` mein aa jaata hai.

Time: O(n). Space: O(maxValue).

```java
class Solution {
    public int maximumUniqueSubarray(int[] nums) {
        boolean[] inWindow = new boolean[10_001];   // 1 <= nums[i] <= 1e4
        int left = 0, sum = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            while (inWindow[nums[right]]) {         // duplicate: shrink until the old copy leaves
                inWindow[nums[left]] = false;
                sum -= nums[left++];
            }
            inWindow[nums[right]] = true;
            sum += nums[right];
            best = Math.max(best, sum);
        }
        return best;
    }
}
```
:::

::: practice count-subarrays-where-max-element-appears-at-least-k-times
@hint
"Max element" poore array ka max hai, toh woh ek fixed value hai. "At least k" wali window badhane pe valid rehti hai. Har right ke liye kitne starts kaam karte hain?
@approach
`mx` = array ka max, `cnt` = window mein `mx` kitni baar hai. Right add karo; `while (cnt >= k)`: left element `mx` ho toh `cnt--`, `left++`. Loop ke baad starts `0..left-1` sab valid hain (har ek mein kam se kam k baar `mx`), toh `ans += left`. Answer ~n²/2 tak ja sakta hai, isliye `long`.

Time: O(n). Space: O(1).

```java
class Solution {
    public long countSubarrays(int[] nums, int k) {
        int mx = 0;
        for (int v : nums) mx = Math.max(mx, v);
        long ans = 0;
        int left = 0, cnt = 0;
        for (int right = 0; right < nums.length; right++) {
            if (nums[right] == mx) cnt++;
            while (cnt >= k) {                     // shrink while still valid
                if (nums[left++] == mx) cnt--;
            }
            ans += left;                           // starts 0..left-1 are all valid
        }
        return ans;
    }
}
```
:::

::: practice length-of-longest-subarray-with-at-most-k-frequency
@hint
Window tabhi invalid hoti hai jab abhi-abhi add hua element limit cross kare. Toh shrink kab tak karna hai, aur kiska count check karna hai?
@approach
Template 1, state = HashMap counts (values 10^9 tak ja sakti hain). Right add karo; `while (count[nums[right]] > k)` left se elements hatao. Sirf naya element hi limit tod sakta hai (baaki sab pehle se ≤ k the), isliye sirf uska check kaafi hai. Shrink ke baad length record.

Time: O(n). Space: O(n).

```java
class Solution {
    public int maxSubarrayLength(int[] nums, int k) {
        Map<Integer, Integer> cnt = new HashMap<>();
        int left = 0, best = 0;
        for (int right = 0; right < nums.length; right++) {
            int x = nums[right];
            cnt.merge(x, 1, Integer::sum);
            while (cnt.get(x) > k) {               // only x can break the rule
                cnt.merge(nums[left++], -1, Integer::sum);
            }
            best = Math.max(best, right - left + 1);
        }
        return best;
    }
}
```
:::

::: practice number-of-sub-arrays-of-size-k-and-average-greater-than-or-equal-to-threshold
@hint
Average ≥ threshold ko bina division ke likh sakte ho kya?
@approach
`sum / k >= threshold` ⇔ `sum >= k × threshold` (k positive hai). Fixed window sum chalao, har full window pe compare karo aur count badhao. Division hatane se floating point aur integer division dono ke jhanjhat khatam. `k × threshold` aur sum dono max ~10^9, `int` mein fit.

Time: O(n). Space: O(1).

```java
class Solution {
    public int numOfSubarrays(int[] arr, int k, int threshold) {
        int need = k * threshold;                  // <= 1e5 * 1e4 = 1e9, fits in int
        int sum = 0, count = 0;
        for (int right = 0; right < arr.length; right++) {
            sum += arr[right];
            if (right >= k) sum -= arr[right - k];
            if (right >= k - 1 && sum >= need) count++;
        }
        return count;
    }
}
```
:::

::: drill w-sw-max-sum-k
@problem
Ek integer array aur window size `k` diya hai. Size `k` ke saare contiguous subarrays (windows) mein se maximum sum print karo. Maan lo `1 <= k <= n`.

| Input | Output |
|---|---|
| [2, 1, 5, 1, 3, 2], k = 3 | 9 (5 + 1 + 3) |
| [1, 9, -1, -2, 7, 3, -1, 2], k = 4 | 13 (9 - 1 - 2 + 7) |
| [4], k = 1 | 4 |
@hint
Pehli window ka sum ek baar nikaalo. Window ek step right khiskaane pe sirf ek element aata hai aur ek jaata hai.
@solution
Fixed-size window ka basic funda: pehle `k` elements ka sum lo. Phir har `i` (k se n - 1) pe `sum += arr[i] - arr[i - k]`: naya element andar, sabse purana bahar. Har window ke baad max update. Trap: `max` ko 0 se shuru karna. Saare negative numbers hon toh answer negative hoga, isliye `max` ko pehli window ke sum se shuru karo.

```java run
public class Main {
    static long maxWindowSum(int[] arr, int k) {
        long sum = 0;
        for (int i = 0; i < k; i++) sum += arr[i];
        long best = sum; // first window, not 0, so all-negative arrays work
        for (int i = k; i < arr.length; i++) {
            sum += arr[i] - arr[i - k]; // add the new element, drop the oldest
            best = Math.max(best, sum);
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(maxWindowSum(new int[]{2, 1, 5, 1, 3, 2}, 3));
        System.out.println(maxWindowSum(new int[]{1, 9, -1, -2, 7, 3, -1, 2}, 4));
        System.out.println(maxWindowSum(new int[]{4}, 1));
    }
}
```

```output
9
13
4
```

Time: O(n), har element ek baar andar, ek baar bahar. Space: O(1).
:::

::: drill w-sw-first-negative-k
@problem
Integer array aur window size `k` diya hai. Har size-`k` window (left se right) ke liye us window ka **pehla negative number** print karo. Window mein koi negative na ho toh `0`. Saare answers ek list mein.

| Input | Output |
|---|---|
| [12, -1, -7, 8, -15, 30, 16, 28], k = 3 | [-1, -1, -7, -15, -15, 0] |
| [-8, 2, 3, -6, 10], k = 2 | [-8, 0, -6, -6] |
@hint
Sirf negative numbers ke **indices** ek queue mein rakho. Front wala index window se bahar ho gaya ho toh use nikaal do.
@solution
Ek `ArrayDeque<Integer>` mein negative elements ke indices daalte jao (left se right, toh front hamesha sabse purana negative hai). Window `[i - k + 1, i]` poori hone par: front ka index `< i - k + 1` ho toh woh window se bahar hai, `pollFirst`. Ab front khaali nahi hai toh `arr[front]` answer, warna 0. Trap: values store karna indices ki jagah. Tab pata hi nahi chalta ki woh negative window se bahar gaya ya nahi.

```java run
import java.util.*;

public class Main {
    static List<Integer> firstNegatives(int[] arr, int k) {
        List<Integer> res = new ArrayList<>();
        Deque<Integer> negIdx = new ArrayDeque<>();
        for (int i = 0; i < arr.length; i++) {
            if (arr[i] < 0) negIdx.offerLast(i);
            if (i >= k - 1) {                               // window [i-k+1, i] is complete
                while (!negIdx.isEmpty() && negIdx.peekFirst() < i - k + 1) negIdx.pollFirst();
                res.add(negIdx.isEmpty() ? 0 : arr[negIdx.peekFirst()]);
            }
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(firstNegatives(new int[]{12, -1, -7, 8, -15, 30, 16, 28}, 3));
        System.out.println(firstNegatives(new int[]{-8, 2, 3, -6, 10}, 2));
    }
}
```

```output
[-1, -1, -7, -15, -15, 0]
[-8, 0, -6, -6]
```

Time: O(n), har index deque mein ek baar aata aur ek baar jaata hai. Space: O(k), deque mein sirf window ke negatives.
:::

::: drill w-sw-distinct-in-window
@problem
Integer array aur window size `k` diya hai. Har size-`k` window mein kitne **distinct** elements hain, left se right print karo.

| Input | Output |
|---|---|
| [1, 2, 1, 3, 4, 2, 3], k = 4 | [3, 4, 4, 3] |
| [4, 1, 1], k = 2 | [2, 1] |
@hint
Window ke elements ka frequency map rakho. Distinct count = map ka size. Element bahar jaaye aur uska count 0 ho jaaye toh key hata do.
@solution
Pehle `k` elements ki counts HashMap mein daalo, `map.size()` pehla answer. Har slide pe naya element `merge(x, 1)`, purane element ka count ghatao aur 0 hote hi `remove` karo. Trap: count 0 hone pe key na hatana. Tab `size()` mein woh "bhoot" key bhi gini jaati hai aur answer bada aata hai.

```java run
import java.util.*;

public class Main {
    static List<Integer> distinctPerWindow(int[] arr, int k) {
        List<Integer> res = new ArrayList<>();
        Map<Integer, Integer> freq = new HashMap<>();
        for (int i = 0; i < arr.length; i++) {
            freq.merge(arr[i], 1, Integer::sum);
            if (i >= k) {                       // arr[i - k] just left the window
                int out = arr[i - k];
                if (freq.merge(out, -1, Integer::sum) == 0) freq.remove(out);
            }
            if (i >= k - 1) res.add(freq.size());
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(distinctPerWindow(new int[]{1, 2, 1, 3, 4, 2, 3}, 4));
        System.out.println(distinctPerWindow(new int[]{4, 1, 1}, 2));
    }
}
```

```output
[3, 4, 4, 3]
[2, 1]
```

Time: O(n) average (HashMap). Space: O(k).
:::

::: tutorial c-longest-subarray-sum-k-positive
#### Problem (apne words mein)
Ek array mein saare numbers **positive** hain (zero bhi chalega, negative nahi). Target `k` diya hai. Sabse lambe contiguous subarray ki length batao jiska sum exactly `k` ho, warna 0.

Example: `[2, 3, 5, 1, 9]`, `k = 10` → `3` (`[2, 3, 5]`; `[1, 9]` bhi 10 hai par chhota hai).

#### Brute force
Har start `i` se aage badhte hue sum jodo, sum `k` ho toh length note karo, sum `k` se bada ho jaaye toh break (positives hain, aage sirf badhega). Worst case phir bhi O(n²).

Prefix sum + HashMap wala method (Prefix Sum topic ka "Longest Subarray with Sum K (with negatives)") yahan bhi chalta hai, O(n) time lekin O(n) space. Positives ke saath hum O(1) space mein kar sakte hain.

#### Optimal intuition
Pattern: **Variable-size sliding window**. Positives ki wajah se sum monotonic hai: right badhao toh sum badhta hai, left badhao toh sum ghatta hai. Isliye:
- Har step pe `arr[r]` window mein jodo.
- Jab tak `sum > k`, left se element nikaalo (`sum -= arr[l++]`). Bada sum kabhi aage jaake chhota nahi hoga jab tak left na hile.
- Ab `sum == k` ho toh `r - l + 1` se best update.

Negatives aate hi ye monotonic guarantee toot jaati hai (aage ka negative sum ghata sakta hai), isliye negatives wale version mein prefix sum + first-index HashMap hi use karna padta hai.

#### Dry run
`arr = [2, 3, 5, 1, 9]`, `k = 10`

| r | arr[r] | sum (jodne ke baad) | shrink | l | sum == k? | best |
|---|---|---|---|---|---|---|
| 0 | 2 | 2 | - | 0 | nahi | 0 |
| 1 | 3 | 5 | - | 0 | nahi | 0 |
| 2 | 5 | 10 | - | 0 | haan, len 3 | 3 |
| 3 | 1 | 11 | 2 hatao → 9 | 1 | nahi | 3 |
| 4 | 9 | 18 | 3 hatao → 15, 5 hatao → 10 | 3 | haan, len 2 | 3 |

Answer: 3.

#### Java code
```java run
public class Main {
    static int longestSubarraySumK(int[] arr, long k) {
        int l = 0, best = 0;
        long sum = 0;
        for (int r = 0; r < arr.length; r++) {
            sum += arr[r];
            while (sum > k && l <= r) {
                sum -= arr[l++]; // too big: shrink from the left
            }
            if (sum == k) best = Math.max(best, r - l + 1);
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(longestSubarraySumK(new int[]{2, 3, 5, 1, 9}, 10));
        System.out.println(longestSubarraySumK(new int[]{1, 2, 1, 1, 1}, 3));
        System.out.println(longestSubarraySumK(new int[]{5, 6}, 4));
    }
}
```

```output
3
3
0
```

#### Complexity
Time: O(n). `r` n baar badhta hai aur `l` bhi total n baar se zyada nahi badh sakta, toh andar wala `while` milake O(n). Space: O(1).

#### Common mistakes
- Negatives wale array pe ye window lagana. `[1, -1, 5, -2, 3]`, `k = 3` pe ye galat answer deta hai.
- `while` ki jagah `if` se shrink karna. Ek element nikaalne ke baad bhi sum `k` se bada reh sakta hai.
- Shrink karne se pehle hi `sum == k` check karke `continue` kar dena, ya check bhool jaana jab shrink ke baad sum exactly `k` bana.
- `sum` ko `int` rakhna jab values badi hon. `long` safe hai.
:::

::: tutorial c-longest-substring-k-distinct
#### Problem (apne words mein)
Ek string `s` aur number `k` diya hai. Sabse lambi substring (contiguous) ki length batao jismein **zyada se zyada `k` alag characters** hon.

Example: `"eceba"`, `k = 2` → `3` (`"ece"`). `"aabacbebebe"`, `k = 3` → `7` (`"cbebebe"`).

#### Brute force
Har start `i` se aage badho, ek set mein characters daalte jao, set ka size `k` se zyada ho toh break, warna length note karo. Time O(n²) (alphabet chhota maan ke), space O(k).

#### Optimal intuition
Pattern: **Variable window + HashMap of counts**. Window `[l, r]` ke andar har character ka count ek map mein rakho. `map.size()` = window mein distinct characters.
- `s[r]` ko andar lo (`count++`).
- Jab tak `map.size() > k`: `s[l]` ka count ghatao, 0 ho jaaye toh key hatao, `l++`.
- Ab window valid hai, `r - l + 1` se best update.

Ye wahi "expand right, shrink left jab rule toote" template hai. Rule yahan hai "distinct ≤ k". Distinct count sirf window chhoti karne se ghatta hai, isliye greedy shrink sahi hai.

#### Dry run
`s = "eceba"`, `k = 2`

| r | char | map (baad mein) | size > k? shrink | l | length | best |
|---|---|---|---|---|---|---|
| 0 | e | {e:1} | nahi | 0 | 1 | 1 |
| 1 | c | {e:1, c:1} | nahi | 0 | 2 | 2 |
| 2 | e | {e:2, c:1} | nahi | 0 | 3 | 3 |
| 3 | b | {e:1, b:1} | haan: e(0) → e:1, c(1) → c hata | 2 | 2 | 3 |
| 4 | a | {b:1, a:1} | haan: e(2) → e hata | 3 | 2 | 3 |

Answer: 3.

#### Java code
```java run
import java.util.*;

public class Main {
    static int longestKDistinct(String s, int k) {
        Map<Character, Integer> count = new HashMap<>();
        int l = 0, best = 0;
        for (int r = 0; r < s.length(); r++) {
            count.merge(s.charAt(r), 1, Integer::sum);
            while (count.size() > k) {             // too many distinct chars: shrink
                char out = s.charAt(l++);
                if (count.merge(out, -1, Integer::sum) == 0) count.remove(out);
            }
            best = Math.max(best, r - l + 1);
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(longestKDistinct("eceba", 2));
        System.out.println(longestKDistinct("aa", 1));
        System.out.println(longestKDistinct("aabacbebebe", 3));
        System.out.println(longestKDistinct("abc", 0));
    }
}
```

```output
3
2
7
0
```

#### Complexity
Time: O(n), `l` aur `r` dono sirf aage badhte hain. Space: O(k), map mein zyada se zyada k + 1 keys.

#### Common mistakes
- Count 0 hone pe key na hatana. `size()` tab galat (bada) aata hai aur window bina wajah sikudti rehti hai.
- `while` ki jagah `if` se shrink karna. Ek character hatane se distinct count kam ho, ye zaroori nahi (us character ki aur copies ho sakti hain).
- "Exactly k distinct" aur "at most k distinct" mein confuse hona. Exactly k ke liye trick: `atMost(k) - atMost(k - 1)` (count wale sawaalon mein) ya size check `== k` ke saath best update.
- `k = 0` pe window kabhi valid nahi hoti; code `while` mein har char turant hata deta hai aur 0 deta hai, ye sahi hai.
:::
