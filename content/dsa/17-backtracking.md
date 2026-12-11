# Backtracking

[Greedy](#/topic/dsa-16) mein tumne har step pe ek choice li aur usse chipak gaye, kabhi peeche mud ke nahi dekha. Backtracking bilkul ulta hai: **har choice try karo, aage jao, aur jab raasta band ho jaaye (ya answer mil jaaye) toh choice wapas lo aur agli try karo.** Jab question bole "saare subsets do", "saare permutations do", "har valid arrangement gino", "koi bhi ek valid board bana do", tab greedy ka ek raasta kaafi nahi, poora search chahiye. Aur us search ko saaf, bina duplicate ke, aur jaldi kaatne ka tareeka hi backtracking hai.

Achhi khabar: tum iske do tukde pehle hi likh chuke ho. [Recursion](#/topic/dsa-08) mein include/exclude wala trailer (lo ya chhodo, copy karo, undo karo), aur [Binary Trees](#/topic/dsa-12) mein root-to-leaf path (add, recurse, remove). Is topic mein wahi skeleton 30 questions pe lagega. Ye questions asal mein aath shapes mein aate hain:

1. **Subsets**: har element pe "lo ya chhodo".
2. **Combinations**: start index, aur ek stop condition (size k ya sum target).
3. **Permutations**: order matter karta hai, `used[]` array.
4. **Duplicates**: sort karo, phir ek hi level pe same value dobara mat try karo.
5. **Grid paths**: cell mark karo, aage jao, wapas aate hi unmark.
6. **Constraint placement**: N-Queens, Sudoku. Har cell pe sirf woh values jo rules todti nahi.
7. **String partitioning**: har position pe "yahan kaatun?" (palindromes, IP address, dictionary words).
8. **Bucket filling**: har element ko k buckets mein se kisi ek mein daalo.

Question padhte hi khud se poochho: **"Mujhe kya banana hai: subset (order matter nahi, size kuch bhi), combination (order matter nahi, size ya sum fixed), ya permutation (order matter karta hai)?"** Aur constraints dekho: n ≤ 10 ya n ≤ 20 jaise chhote numbers khud keh rahe hain ki exponential search allowed hai.

## Backtracking = decision tree pe DFS

Har backtracking problem ko ek **decision tree** ki tarah socho. Root pe kuch decide nahi hua. Har level pe ek decision hota hai, har edge ek choice hai, aur root se leaf tak ka raasta ek poora candidate answer.

`nums = [1, 2, 3]` ke saare subsets: level i pe sawaal hai "`nums[i]` lun ya nahi?"

```text
decision                                   []
"1 lun?"                   le liya /                \ chhoda
                                [1]                          []
"2 lun?"                 /           \                 /           \
                     [1,2]           [1]             [2]            []
"3 lun?"            /     \        /     \         /     \        /     \
               [1,2,3]  [1,2]   [1,3]    [1]    [2,3]    [2]     [3]     []
```

8 leaves = 2^3 subsets. Tree kabhi memory mein banta nahi; recursion use **DFS order** mein ghoomti hai. Ek waqt pe sirf ek raasta (root se current node tak) zinda rehta hai, aur wahi `path` hai. Har node pe teen kaam:

1. **Choose**: ek choice lo (`path.add(x)`, cell ko mark karo, queen rakho).
2. **Explore**: us choice ke saath recursion mein neeche jao.
3. **Un-choose**: wapas aate hi choice hatao, taaki agla sibling ek saaf state se shuru ho.

Teesra step hi naam ki wajah hai: **back**-tracking, peeche lautna. Isi wajah se space sirf O(depth) hai, poore tree ka nahi.

Brute force "pehle saare candidates bana lo, phir filter karo" se farak kya hai? Backtracking candidate ko **banate banate** check karta hai. 8 × 8 N-Queens mein agar pehli do rows ki queens hi ek doosre ko maar rahi hain, toh baaki 6 rows ke 8^6 arrangements banane ka koi matlab nahi: woh poora subtree wahin kaat do. Isko **pruning** kehte hain, aur achhi backtracking ka 80% kaam yahi hai.

## Universal template

Har backtracking solution is skeleton ka koi roop hai:

```java nocheck
void backtrack(State state) {
    if (isComplete(state)) {               // a full candidate (a leaf, or any node for subsets)
        result.add(copyOf(state));         // record a SNAPSHOT, the state keeps changing
        return;
    }
    for (Choice c : choicesAt(state)) {
        if (!isValid(state, c)) continue;  // prune: this branch can never lead to an answer
        apply(state, c);                   // choose
        backtrack(state);                  // explore
        undo(state, c);                    // un-choose: restore exactly what apply() changed
    }
}
```

Code likhne se pehle chaar sawaalon ke jawab ek line mein bolo. Interview mein yahi tumhara plan hai:

| Sawaal | Subsets | Permutations | N-Queens |
|---|---|---|---|
| State / path kya hai? | Ab tak chune elements | Ab tak rakhe elements, order mein | Har row mein queen ka column |
| Ek node pe choices kya hain? | `start` ke baad wale indices | Jo abhi tak use nahi hue | Current row ke columns |
| Record kab karna hai? | Har node pe | `path.size() == n` | `row == n` |
| Undo mein kya wapas karna hai? | Aakhri element hatao | Element hatao + `used[i] = false` | Queen hatao + teeno sets se nikalo |

**Copy kyun?** `path` ek hi `ArrayList` object hai jo poore search mein badalta rehta hai. `result.add(path)` us object ka reference daalta hai, snapshot nahi. Search khatam hote hote saare un-choose ho chuke hote hain, toh result mein ek hi khaali list n baar dikhegi: `[[], [], [], ...]`. `new ArrayList<>(path)` us pal ki copy leta hai. Ye wahi baat hai jo [Recursion](#/topic/dsa-08) ke include/exclude section mein dekhi thi.

State ke teen common roop, aur unka undo:

- **`List<Integer> path`**: `path.add(x)` → `path.remove(path.size() - 1)`. Dhyaan: `remove(int index)` chahiye; `Integer` pass kiya toh `remove(Object)` chal jaayega.
- **`StringBuilder sb`**: append se pehle `int len = sb.length()`, wapas aake `sb.setLength(len)`. Ek se zyada character jode hon tab bhi chalta hai.
- **Primitive parameter** (`int remain`, `int open`): har frame ki apni copy hai, undo ki zaroorat hi nahi. `dfs(i + 1, remain - x)` likho, `remain -= x` karke bhool mat jao.

::: warn
`result` ko `static` field mat banao. LeetCode saare test cases ek hi JVM mein chalata hai, toh pichhle test ke answers agle test ke result mein ghus jaate hain: pehla test pass, doosra fail, aur local pe sab theek dikhta hai. Instance field rakho (aur public method ke start mein naya bana do), ya `result` ko parameter mein pass karo.
:::

## Family 1: Subsets — har element pe lo ya chhodo

Subsets ke tree ke do shape hain, dono sahi:

- **Binary (include/exclude)**: upar wala tree. Level i pe do choices, record sirf leaf pe (`i == n`). Ye Recursion topic wala version hai.
- **N-ary (start index loop)**: har node khud ek subset hai. Node ke children: `start` ke baad ka koi bhi ek element jodo. Record **har node pe**, loop shuru hone se pehle.

```text
                      []                      start = 0
           /          |           \
        [1]          [2]          [3]         start = 1, 2, 3
       /    \         |
   [1,2]   [1,3]    [2,3]
     |
  [1,2,3]
```

8 nodes, 8 subsets, aur koi `[2,1]` nahi banta. Wajah: child hamesha apne se **aage** wale index ko jodta hai (`i + 1` se recurse), toh har subset sirf ek order mein (increasing index) banta hai. Yahi "start index" ka poora kaam hai: **order matter nahi karta, toh ek hi order allow karo.**

```java
class SubsetTemplate {
    List<List<Integer>> subsets(int[] nums) {
        List<List<Integer>> res = new ArrayList<>();
        build(nums, 0, new ArrayList<>(), res);
        return res;
    }

    private void build(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
        res.add(new ArrayList<>(path));            // every node is a valid subset
        for (int i = start; i < nums.length; i++) {
            path.add(nums[i]);                     // choose nums[i]
            build(nums, i + 1, path, res);         // only later indices from here on
            path.remove(path.size() - 1);          // un-choose
        }
    }
}
```

N-ary shape aage zyada kaam aata hai, kyunki combinations aur duplicates wale rules isi pe baithte hain.

## Family 2: Combinations — start index + stop condition

Combination bhi subset hi hai, bas ek shart ke saath: size exactly k, ya sum exactly target. Toh wahi start index loop, aur record tab jab shart poori ho. Shart poori hone ke baad aage jaane ka fayda nahi, toh `return`.

Variants sirf do jagah badalte hain: **record kab**, aur **recursion mein `i` ya `i + 1`**:

| Question | Record kab | Recurse with | Kyun |
|---|---|---|---|
| Combinations (n mein se k) | `path.size() == k` | `i + 1` | Har number ek baar |
| Combination Sum | `remain == 0` | `i` | Same number dobara le sakte ho |
| Combination Sum II | `remain == 0` | `i + 1` | Har element ek baar, input mein duplicates |
| Combination Sum III | `size == k && remain == 0` | `i + 1` | Digits 1–9, har digit ek baar |

**Reuse allowed** wala trick dhyaan se samjho. `i` se recurse karne ka matlab hai "agla element bhi `nums[i]` ya usse aage wala ho sakta hai". `nums[i]` baar baar aa sakta hai, lekin peeche wale index nahi, toh `[2,2,3]` banta hai par `[3,2,2]` nahi. Agar `0` se loop kiya (permutation ki tarah), toh `[2,2,3]`, `[2,3,2]`, `[3,2,2]` teeno aayenge: duplicates.

```java
class CombinationTemplate {
    // All ways to pick exactly k elements of nums (each index at most once).
    List<List<Integer>> choose(int[] nums, int k) {
        List<List<Integer>> res = new ArrayList<>();
        build(nums, k, 0, new ArrayList<>(), res);
        return res;
    }

    private void build(int[] nums, int k, int start, List<Integer> path, List<List<Integer>> res) {
        if (path.size() == k) {                    // the condition is met: record and stop going deeper
            res.add(new ArrayList<>(path));
            return;
        }
        for (int i = start; i < nums.length; i++) {
            path.add(nums[i]);
            build(nums, k, i + 1, path, res);      // i + 1: no reuse. Use i to allow reuse.
            path.remove(path.size() - 1);
        }
    }
}
```

## Family 3: Permutations — order matter karta hai

Permutation mein `[1,2]` aur `[2,1]` alag answers hain. Toh start index wala "sirf aage dekho" rule hatana padega: har position pe **koi bhi element jo abhi tak use nahi hua**. Loop hamesha `0` se, aur ek `boolean[] used` jo batata hai kaun path mein already hai. Record jab `path.size() == n`.

Level 1 pe n choices, level 2 pe n − 1, ..., toh n! leaves. Code Permutations tutorial mein hai. Doosra tareeka **swap-based** hai, bina extra list ke: position `first` ko fix karna hai, toh `first..n-1` mein se har element ko swap karke `first` pe lao, `first + 1` se recurse karo, phir swap wapas karo.

```java
class SwapPermutations {
    List<List<Integer>> permute(int[] nums) {
        List<List<Integer>> res = new ArrayList<>();
        build(nums, 0, res);
        return res;
    }

    // nums[0..first-1] is fixed; try every remaining element at position 'first'.
    private void build(int[] nums, int first, List<List<Integer>> res) {
        if (first == nums.length) {
            List<Integer> perm = new ArrayList<>();
            for (int x : nums) perm.add(x);        // snapshot of the current arrangement
            res.add(perm);
            return;
        }
        for (int i = first; i < nums.length; i++) {
            swap(nums, first, i);                  // choose nums[i] for position 'first'
            build(nums, first + 1, res);
            swap(nums, first, i);                  // un-choose: put it back
        }
    }

    private void swap(int[] a, int i, int j) {
        int t = a[i];
        a[i] = a[j];
        a[j] = t;
    }
}
```

Swap version memory bachata hai, lekin output lexicographic order mein nahi aata, aur duplicates handle karna mushkil hai. Interview mein `used[]` wala default rakho.

| | Subsets / Combinations | Permutations |
|---|---|---|
| Loop kahan se | `start` se | `0` se, `used[i]` skip |
| Recurse with | `i + 1` (ya reuse pe `i`) | koi index nahi, `used[]` sab sambhalta hai |
| Record kab | Har node / shart poori | `path.size() == n` |
| Kitne answers | 2^n / C(n, k) | n! |

## Duplicates: sort karo, phir ek level pe same value dobara mat try karo

Input mein duplicate values hon (`[1,2,2]`) toh upar wale templates duplicate answers denge: `[1,2]` do baar, ek baar pehle 2 se aur ek baar doosre se. Result ko `HashSet` mein daalna chalta hai, lekin duplicate subtrees phir bhi poore explore hote hain, aur interviewer use "lazy fix" maanta hai. Sahi tareeka: **duplicate branch ko paida hi mat hone do.**

### Subsets / combinations: `i > start && nums[i] == nums[i - 1]`

Pehle **sort** karo, taaki same values padosi ban jaayein. Ab ek node ke loop mein (yaani tree ke ek hi level pe, ek hi "slot" ke liye) agar value wahi hai jo abhi try ki thi, toh skip:

```text
nums = [1, 2, 2']  (sorted; 2' = the second 2)

                         []                         start = 0
            /             |             \
         [1]             [2]            [2'] SKIP   i = 2 > start, same value as i = 1
        /     \           |
    [1,2]   [1,2'] SKIP  [2,2']                     [2,2'] allowed: i = 2 == start
      |
  [1,2,2']
```

Result: `[]`, `[1]`, `[1,2]`, `[1,2,2]`, `[2]`, `[2,2]`. Chhe, sab unique.

Logic: ek slot mein "2" daalne ka faisla ek hi baar karo. Pehla 2 daala aur uska poora subtree explore hua, jismein "2 ke baad doosra 2" wale answers bhi aa gaye. Doosra 2 isi slot mein daalte toh wahi subtree dobara banta.

**`i > start`, `i > 0` nahi.** `[2]` node ke andar `start = 2` hai, aur `i = 2` pe `nums[2] == nums[1]`. Ye skip nahi hona chahiye: ye "2 ke baad doosra 2" (`[2,2]`) hai, naye slot mein. `i > 0` likha toh `[2,2]` aur `[1,2,2]` kho jaayenge. Rule sirf **ek hi loop ke andar** (siblings ke beech) lagta hai, parent-child ke beech nahi.

### Permutations: `i > 0 && nums[i] == nums[i - 1] && !used[i - 1]`

Permutations mein start index hai hi nahi, toh siblings pehchaanne ke liye `used[]` use karo. Rule: **same values hamesha left-to-right order mein use hongi.** `2'` tabhi use ho sakta hai jab `2` already path mein ho. Agar `2` abhi free hai (`!used[i - 1]`) aur tum `2'` lene chale, toh ye wahi branch hai jo `2` lene se ban chuki hai: skip.

```text
nums = [1, 1', 2]  (sorted)

                          []
            /              |                 \
         [1]            [1'] SKIP            [2]
        /    \        (1 is not used yet)   /     \
   [1,1']    [1,2]                       [2,1]   [2,1'] SKIP
     |         |                           |
 [1,1',2]  [1,2,1']                    [2,1,1']
```

Teen answers: `[1,1,2]`, `[1,2,1]`, `[2,1,1]`. Har jagah 1 pehle aur 1' baad mein aaya, toh "1 aur 1' ki jagah badal ke" bana koi duplicate nahi.

::: note
`used[i - 1]` (bina `!`) bhi sahi answers deta hai: woh ulta order force karta hai (1' pehle, phir 1). Lekin woh galat branches ko gehraai mein jaake kaatta hai, toh kaafi slow hai. `!used[i - 1]` sabse upar hi kaat deta hai. Interview mein `!used[i - 1]` likho aur "same values left-to-right order mein" wala reason bolo.
:::

## Pruning: tree ko jaldi kaato

Backtracking ka worst case exponential hai, lekin achhi pruning asli runtime ko bahut chhota kar deti hai. Chaar tarah ki pruning baar baar aati hai:

1. **Sorted input + `break`.** Combination Sum mein candidates sort kar lo. Loop mein `c[i] > remain` hua toh `break`, `continue` nahi: aage wale sab aur bade hain, unka bhi koi chance nahi. Combination Sum mein `candidates = [2, 3, ..., 31]` (30 numbers, LeetCode ki limit), `target = 40` pe sort + `break` wala version ~37,000 calls karta hai, aur bina pruning ke (remain negative hone tak jao, phir lauto) ~6.4 lakh: lagbhag 17x zyada. Answer same, tree chhota.
2. **Bound checks: bacha hua kaam ho bhi sakta hai?** Combinations (n mein se k) mein `k - size` aur numbers chahiye, toh loop `i <= n - (k - size) + 1` tak hi chalao. IP address mein 3 segments bache hain aur 10 digits, toh namumkin (har segment max 3 digit): turant `return`.
3. **Feasibility checks, sasti shart pehle.** Generate Parentheses: `)` tabhi jab `close < open`, warna prefix hi invalid. Partition into k subsets: `sum % k != 0` ya sabse bada element `sum / k` se bada, toh search shuru hi mat karo. Word Search: board mein word ke letters kaafi hi nahi, toh false.
4. **Order heuristics: mushkil choice pehle.** Buckets bharne mein bade elements pehle (galat raasta jaldi fail hota hai). Sudoku mein woh khaali cell pehle jismein sabse kam options hain. Word Search mein word ko ulta karke dhoondho agar aakhri letter board pe kam baar aata hai.

::: tip
Pruning ka check **recursive call se pehle** lagao (loop ke andar `continue` / `break`), call ke andar base case mein nahi. Andar check karne pe har bekaar branch ka ek function call, stack frame aur shayad path copy ho chuka hota hai. Answer same aayega, bas tree bada hoga.
:::

## Grid backtracking: mark karo, wapas aake restore karo

Word Search jaise questions mein path grid pe chalta hai: har step pe 4 padosi cells choices hain, aur ek path mein koi cell dobara use nahi ho sakta. Har cell ke liye alag `visited` set banane ki jagah **board pe hi mark karo**: `board[r][c] = '#'`, chaaron taraf explore, aur wapas aate hi purana character restore.

Restore kyun zaroori hai? Ek path ne cell ko use kiya aur fail ho gaya. Doosra path (kisi aur direction se aata hua) usi cell ko legitimately use karna chahega. Mark bacha raha toh woh path galat tareeke se block ho jaayega.

Ye [Graphs I](#/topic/dsa-18) ke grid DFS (number of islands) se ek important farak hai. Wahan sawaal hai "**kaunse cells** pahunch mein hain", toh har cell poore search mein ek hi baar visit hota hai aur `visited` kabhi undo nahi hota: O(m · n). Yahan sawaal hai "**kaunse paths**", aur ek cell alag alag paths mein baar baar aa sakta hai, toh har path ke baad undo: exponential. Code ek jaisa dikhta hai, farak sirf undo wali ek line ka hai.

## Constraint placement: N-Queens aur Sudoku

Yahan tum ek board bhar rahe ho aur har placement ko kuch rules follow karne hain. Pattern: **cells ko ek fixed order mein bharo, har cell pe sirf woh values try karo jo abhi koi rule nahi todti, aur rules ko O(1) mein check karne ke liye sets rakho.**

**N-Queens.** Har row mein exactly ek queen hogi (do queens ek row mein ho hi nahi sakti), toh row by row bharo: row r pe choice sirf column hai. Queen ko attack ka check teen cheezon pe chahiye: column, `\` diagonal, `/` diagonal. Ek diagonal ke saare cells pe ek quantity constant rehti hai:

```text
r - c  ("\" diagonal)       r + c  ("/" anti-diagonal)
 0 -1 -2 -3                   0  1  2  3
 1  0 -1 -2                   1  2  3  4
 2  1  0 -1                   2  3  4  5
 3  2  1  0                   3  4  5  6
```

`\` pe neeche-right jaate hue r aur c dono ek badhte hain, toh `r - c` same. `/` pe r badhta hai aur c ghatta hai, toh `r + c` same. Toh teen boolean arrays: `cols[c]`, `diag[r - c + n - 1]` (`+ n - 1` taaki index negative na ho), `anti[r + c]`, dono diagonal arrays size `2n - 1`. Queen rakhte waqt teeno true, hatate waqt teeno false. Check O(1), board scan karne ki zaroorat nahi.

**Sudoku.** 81 cells ko row-major order mein bharo. Teen sets: `rows[r][d]`, `cols[c][d]`, `boxes[b][d]`, jahan box index `b = (r / 3) * 3 + c / 3`. Ek farak: yahan **ek** solution chahiye, saare nahi. Toh function `boolean` return kare: neeche se `true` aaya toh turant upar `true` bhejo, **bina undo kiye**, taaki board pe bhare hue digits bache rahein. Undo sirf tab jab saari choices fail ho gayi hon.

::: interview
N-Queens pe follow-up aata hai: "diagonal check O(1) mein kaise?" `r - c` aur `r + c` wali table ek baar bana ke dikha do, interviewer turant convince ho jaata hai. Aur agar sirf count chahiye (N-Queens II), toh board ki strings banana chhod do; teen arrays (ya teen bitmasks) kaafi hain.
:::

## String ko todna: cut positions

"String ko pieces mein todo jahan har piece valid ho" (palindrome partitioning, IP addresses, word break, descending numbers) sab ek shape hain. State: `start`, yaani ab tak string ka kitna hissa kat chuka. Choices: agla piece `s[start..end]`, har `end` ke liye. Piece valid ho toh path mein daalo aur `end + 1` se recurse. `start == n` matlab poori string kat gayi: record.

```text
s = "aab", valid piece = palindrome

start 0:  "a"  |  "aa"  |  "aab" (not a palindrome, pruned)
  "a"  → start 1:  "a"  |  "ab" (pruned)
            "a" → start 2:  "b"  →  ["a", "a", "b"]
  "aa" → start 2:  "b"  →  ["aa", "b"]
```

n − 1 gaps hain aur har gap pe "kaato ya mat kaato", toh max 2^(n−1) partitions. Validity check jitna sasta, utna achha: palindrome ke liye ek `boolean[][]` table pehle se bana sakte ho, IP segment ke liye "leading zero nahi, value ≤ 255".

## Bucket filling: k barabar hisse

"Array ko k groups mein baanto jinka sum barabar ho" (Partition to K Equal Sum Subsets, Matchsticks to Square) mein decision ulta hai: har **element** ke liye choice hai "kis **bucket** mein jaaye?" k buckets, n elements: naive k^n. n = 16, k = 4 pe ye 4 × 10^9 hai, toh pruning zaroori hai:

- `sum % k != 0` → false. Sabse bada element `target = sum / k` se bada → false.
- **Bade elements pehle** (descending order). Bada element jaldi fail hota hai, toh galat branch upar hi kat jaati hai.
- **Same state dobara mat try karo.** Agar bucket b ka sum wahi hai jo bucket b − 1 ka (jo abhi try hua), toh element ko b mein daalna exactly wahi situation hai. Skip.
- **Khaali bucket fail hua → ruk jao.** Element ek khaali bucket mein daal ke fail ho gaya, toh doosre khaali bucket mein bhi fail hoga: buckets interchangeable hain.

```java nocheck
for (int b = 0; b < k; b++) {
    if (bucket[b] + x > target) continue;                 // overflow
    if (b > 0 && bucket[b] == bucket[b - 1]) continue;    // identical state, already tried
    bucket[b] += x;
    if (place(next)) return true;
    bucket[b] -= x;
    if (bucket[b] == 0) break;                            // an empty bucket failed: all empty ones will
}
```

Aakhri do lines "symmetry breaking" hain: k buckets ke k! arrangements asal mein ek hi solution hain, toh unme se sirf ek explore karo. (Isi question ka guaranteed-fast solution bitmask DP hai, O(n · 2^n), jo [DP III](#/topic/dsa-22) mein aayega.)

## Memoization: jab same subproblem baar baar aaye

Backtracking aur [DP](#/topic/dsa-20) ke beech ki line yahan hai. Usually backtracking ka state "poora path" hota hai, jo har node pe alag hai, toh cache karne ka fayda nahi. Lekin kabhi subtree ka answer path pe depend hi nahi karta, sirf ek chhote parameter pe.

Word Break II: `s` ko dictionary words mein todke **saare sentences** chahiye. Cut positions wala template lagao. Socho `s = "aaaa...ab"` aur dictionary `["a", "aa", "aaa"]`: index 10 tak pahunchne ke 274 tareeke hain ("a"+"a"+..., "aa"+"a"+..., "aaa"+...), aur har baar index 10 se aage ka poora subtree dobara explore hota hai. Lekin "index 10 se aage ki string ke saare sentences" sirf 10 pe depend karta hai, pichhle path pe nahi. Toh contract badlo: `sentencesFrom(i)` = suffix `s[i..]` ke saare sentences **return** karo (Recursion topic ka Style 1), aur `memo[i]` mein rakh lo. Har index ek baar solve.

Rule: **agar recursive function ka answer sirf uske parameters pe depend karta hai (path pe nahi) aur same parameters baar baar aate hain, toh memo lagao.** Yahi DP ka darwaaza hai. Dhyaan rahe, agar output khud exponential hai (bahut saare sentences), toh memo bhi output ke size se kam time nahi le sakta: woh sirf repeated kaam hataata hai.

## Complexity: leaves gino, har leaf ka kaam jodo

Backtracking ka time nikaalne ka formula: **(tree mein nodes ki ginti) × (har node ka kaam)**. Nodes gin'na mushkil ho toh leaves gino: internal nodes usually leaves ke same order mein hote hain. Plus har answer copy karne ka kaam.

| Problem | Leaves / answers | Har answer ka kaam | Time |
|---|---|---|---|
| Subsets (n) | 2^n | O(n) copy | O(n · 2^n) |
| Permutations (n distinct) | n! | O(n) copy | O(n · n!) |
| Combinations (n choose k) | C(n, k) | O(k) copy | O(k · C(n, k)) |
| Partitions of a string | 2^(n−1) | O(n) | O(n · 2^n) |
| Word Search (word length L) | m · n starts, phir har step pe ≤ 3 naye padosi | O(1) | O(m · n · 3^L) |
| N-Queens | ≤ n! (pruning se bahut kam) | O(n²) board copy | O(n!) roughly |
| Sudoku | ≤ 9^(khaali cells) | O(1) | Exponential, lekin board fixed 9 × 9 hai |

Space: recursion depth (n, ya word length, ya 81) + path, output ke alaawa.

Constraints padhke hi pata chal jaata hai ki kaunsa search chalega: 10! ≈ 3.6 × 10^6 aur 2^20 ≈ 10^6. Toh **n ≤ 8–10 → permutation-type search theek**, **n ≤ 15–20 → subset-type (2^n) theek**. n = 30 ho toh 2^30 ≈ 10^9: ab DP ya koi aur trick chahiye.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| "Saare subsets / power set" | Start index loop, har node pe record; ya include/exclude |
| Input mein duplicates + "unique subsets / combinations" | Sort + `i > start && nums[i] == nums[i - 1]` → skip |
| "Saare arrangements / orderings" | Permutations: loop `0` se + `used[]` |
| Duplicates + "unique permutations" | Sort + `!used[i - 1]` rule |
| "k elements chuno" | Start index + `size == k` pe record, bound `i <= n - (k - size) + 1` |
| Sum = target, same element baar baar le sakte ho | Recurse with `i`; sort + `break` jab element > remain |
| Sum = target, har element ek baar | Recurse with `i + 1`; duplicates hon toh sort + skip |
| Grid pe word / path, cell dobara nahi | DFS + cell mark (`'#'` ya 0), wapas aake restore |
| Har non-obstacle cell exactly ek baar | Grid DFS + "kitne cells bache" ka counter |
| Board pe pieces rakhne hain, attack / repeat rules | Row by row (ya cell by cell) + O(1) constraint sets |
| Sirf ek solution chahiye (Sudoku) | `boolean` return, success pe bina undo turant upar |
| String ko valid pieces mein todo | Cut positions: `start` se har `end`, valid piece pe recurse |
| Har character pe choice (case, digit ke letters, operator) | Position by position branching, StringBuilder + `setLength` |
| Array ko k equal-sum groups mein | Bucket filling: sort desc, same-sum skip, empty bucket pe `break` |
| Suffix / index ka answer path pe depend nahi karta | Memo on index (backtracking → DP) |
| n ≤ 10, "saare" / "gino" | n! search theek hai |
| n ≤ 20, har element pe haan / na | 2^n search ya bitmask |
| "k-th" arrangement in lexicographic order | Generate in order aur gino; ya factorial math se seedha |

## Pitfalls jo backtracking mein fail karwaate hain

1. **Undo bhool jaana.** `path.add` ke baad `remove` nahi, ya `used[i] = true` ke baad `false` nahi, ya grid cell restore nahi. Pehle branch ke baad har sibling kachra dekhta hai. Choose aur un-choose ko hamesha jodi mein likho, beech mein recursion.
2. **Path copy na karna.** `result.add(path)` → end mein saari entries ek hi (khaali) list. Hamesha `new ArrayList<>(path)` ya `sb.toString()`.
3. **Galat duplicate rule.** Subsets/combinations mein `i > 0` (sahi: `i > start`), sort karna bhool jaana (padosi hi nahi bane toh `nums[i] == nums[i - 1]` kuch nahi pakadta), ya permutations mein start index wala rule lagana.
4. **Reuse ke liye galat index.** Reuse allowed ho toh `i`, nahi toh `i + 1`. `start + 1` likhna ek classic typo hai: woh loop variable `i` ko ignore karta hai, toh `[2,2]` jaise galat answers bante hain.
5. **`static` result / counter.** Pichhle LeetCode test ka data agle mein leak. Instance field ho toh bhi public method mein reset karo.
6. **Pruning ke bina exponential blowup.** Bucket filling ya Sudoku pe bina pruning ke code TLE deta hai, chahe logic sahi ho. Sort, `break`, feasibility check, symmetry breaking: kam se kam ek zaroor socho.
7. **Success ke baad bhi undo.** Sudoku jaise "ek solution" waale question mein `true` milne ke baad bhi cell `'.'` kar diya toh board khaali wapas aata hai.

::: interview
Backtracking question pe clean opening: (1) "Ye subset type hai, permutation type, ya placement?" (2) Chaar template answers bolo: state, choices, kab record, kya undo. (3) Ek chhote input pe 2 level ka decision tree board pe bana do. (4) Complexity leaves se bolo: "2^n subsets, har ek ki O(n) copy." (5) Pruning khud se suggest karo: "Sort karke `break` kar sakta hoon." Interviewer ko dikhta hai ki tumne pattern pehchaana, ratta nahi maara.
:::

::: tutorial subsets
#### Problem (apne words mein)
Ek array diya hai jismein saare numbers alag (distinct) hain. Uske **saare subsets** return karo (power set), khaali subset bhi. Order kisi bhi tarah chalega, bas koi subset do baar nahi aana chahiye.

Example: `[1,2,3]` → `[[],[1],[2],[1,2],[3],[1,3],[2,3],[1,2,3]]`. `[0]` → `[[],[0]]`.

#### Brute force
Har subset ek n-bit number hai: bit i set matlab `nums[i]` liya. `mask` ko 0 se `2^n - 1` tak chalao aur har mask ke set bits ke elements ek list mein daalo. Ye galat nahi hai, aur time bhi O(n · 2^n) hi hai (output itna bada hai, isse kam ho hi nahi sakta). Iterative version bhi hai: `[[]]` se shuru karo, har naye element pe ab tak ke saare subsets ki copy mein use jodo. Interview mein ye dono bolna theek hai, lekin follow-ups (duplicates, sum constraint, size k) bitmask pe mushkil ho jaate hain. Backtracking template unhe ek line badal ke sambhal leta hai, isliye wahi seekhna hai.

#### Optimal intuition
Pattern: **include / exclude** (decision tree). Har element pe ek sawaal: "lun ya chhodun?" Level i pe `nums[i]` ka faisla, do branches. Depth n pe pahunche toh saare faisle ho gaye, aur `path` ek subset hai: uski **copy** result mein.

`path` shared list hai, toh include wali branch se lautte hi element hatao (un-choose), phir exclude wali branch chalao.

Doosra shape (start index loop) bhi neeche diya hai: har node khud ek subset hai, toh record har node pe. Subsets II aur Combination Sum isi shape pe bante hain, toh dono samajh lo.

#### Dry run
`nums = [1, 2, 3]`, include/exclude. Har row ek call; `i` = kis element ka faisla ho raha hai.

```text
dfs(i=0, [])
├─ take 1 → dfs(i=1, [1])
│   ├─ take 2 → dfs(i=2, [1,2])
│   │   ├─ take 3 → dfs(i=3, [1,2,3])   record [1,2,3]
│   │   └─ skip 3 → dfs(i=3, [1,2])     record [1,2]
│   └─ skip 2 → dfs(i=2, [1])
│       ├─ take 3 → dfs(i=3, [1,3])     record [1,3]
│       └─ skip 3 → dfs(i=3, [1])       record [1]
└─ skip 1 → dfs(i=1, [])
    ├─ take 2 → dfs(i=2, [2])
    │   ├─ take 3 → dfs(i=3, [2,3])     record [2,3]
    │   └─ skip 3 → dfs(i=3, [2])       record [2]
    └─ skip 2 → dfs(i=2, [])
        ├─ take 3 → dfs(i=3, [3])       record [3]
        └─ skip 3 → dfs(i=3, [])        record []
```

| Step | Kya hua | `path` us waqt |
|---|---|---|
| 1 | 1 add, 2 add, 3 add, leaf | `[1,2,3]` → record |
| 2 | 3 remove (un-choose), skip 3 branch, leaf | `[1,2]` → record |
| 3 | 2 remove, skip 2 branch, 3 add, leaf | `[1,3]` → record |
| 4 | 3 remove, leaf | `[1]` → record |
| 5 | 1 remove, skip 1 branch ... | `[]` se phir wahi pattern |

8 leaves, 8 subsets. Har remove theek usi add ko wapas leta hai jo is frame ne kiya tha.

#### Java code
Include / exclude:

```java
class Solution {
    public List<List<Integer>> subsets(int[] nums) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(nums, 0, new ArrayList<>(), res);
        return res;
    }

    // Decide nums[i..]; path holds what was taken from nums[0..i-1].
    private void dfs(int[] nums, int i, List<Integer> path, List<List<Integer>> res) {
        if (i == nums.length) {                 // every element decided: path is one subset
            res.add(new ArrayList<>(path));     // copy, path keeps changing
            return;
        }
        path.add(nums[i]);                      // choose: take nums[i]
        dfs(nums, i + 1, path, res);            // explore
        path.remove(path.size() - 1);           // un-choose
        dfs(nums, i + 1, path, res);            // explore without nums[i]
    }
}
```

Start index loop (har node ek subset):

```java
class Solution {
    public List<List<Integer>> subsets(int[] nums) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(nums, 0, new ArrayList<>(), res);
        return res;
    }

    private void dfs(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
        res.add(new ArrayList<>(path));         // record at every node, not only at leaves
        for (int i = start; i < nums.length; i++) {
            path.add(nums[i]);
            dfs(nums, i + 1, path, res);        // only later indices: each subset built in one order
            path.remove(path.size() - 1);
        }
    }
}
```

#### Complexity
Time: O(n · 2^n) — 2^n subsets, har ek ki copy O(n). Space: O(n) — recursion depth aur `path`, output ke alaawa.

#### Common mistakes
- `res.add(path)` bina copy: output `[[],[],[],...]` aata hai, kyunki saari entries ek hi list hain jo end mein khaali ho chuki hai.
- Include ke baad `remove` bhool jaana: exclude wali branch mein bhi element pada rehta hai, aur `[1,2,3]` jaise subsets baar baar aate hain.
- Start index version mein `dfs(nums, start + 1, ...)` likhna (`i + 1` ki jagah): `[2]` ke baad `start + 1` se loop phir 2 tak pahunchta hai aur `[2,2]` jaise galat subsets banate hain.
- Include/exclude version mein `i == nums.length` se pehle record kar dena: adhoore faisle record hote hain aur duplicates aate hain.
:::

::: tutorial subsets-ii
#### Problem (apne words mein)
Subsets wala hi sawaal, lekin ab array mein **duplicate values** ho sakti hain. Saare subsets return karo, lekin koi subset (as a multiset) do baar nahi aana chahiye. `[1,2]` aur `[2,1]` ek hi maane jaate hain.

Example: `[1,2,2]` → `[[],[1],[1,2],[1,2,2],[2],[2,2]]`. `[0]` → `[[],[0]]`.

#### Brute force
Subsets ka normal code chalao, har subset ko sort karke ek `HashSet<List<Integer>>` mein daalo, end mein set ko list banao. Sahi hai, lekin duplicate subsets **ban chuke** hote hain: `[2,2,2,2,2]` pe 32 subsets bante hain jabki unique sirf 6. Har subset ka sort + hashing O(n log n) extra. Interviewer poochega "duplicates paida hi kyun hone diye?"

#### Optimal intuition
Pattern: **sort + skip duplicates on the same level**. Pehle sort karo taaki same values padosi ban jaayein. Phir start index loop mein ek line:

`if (i > start && nums[i] == nums[i - 1]) continue;`

Matlab: is node ke children mein (ek hi "slot" ke liye) agar value wahi hai jo abhi pichhle sibling ne try ki thi, toh skip. Pehle wale 2 ka subtree already woh saare subsets de chuka hai jo doosre 2 se shuru hote, aur usse zyada bhi (kyunki usmein doosra 2 bhi aage le sakte ho).

`i > start` kyun, `i > 0` kyun nahi? `i == start` matlab ye is loop ka **pehla** choice hai. Pichhla element (`nums[i - 1]`) parent ne path mein daala tha, sibling nahi tha. Woh "2 ke baad doosra 2" hai: `[2,2]` ke liye zaroori.

#### Dry run
`nums = [2, 1, 2]` → sort → `[1, 2, 2']` (2' = doosra 2, index 2).

```text
dfs(start=0, [])                      record []
├─ i=0: 1 → dfs(start=1, [1])         record [1]
│   ├─ i=1: 2 → dfs(start=2, [1,2])   record [1,2]
│   │   └─ i=2: 2' (i == start, allowed) → dfs(start=3, [1,2,2'])   record [1,2,2]
│   └─ i=2: 2' → i > start (2 > 1) and same as nums[1] → SKIP
├─ i=1: 2 → dfs(start=2, [2])         record [2]
│   └─ i=2: 2' (i == start, allowed) → dfs(start=3, [2,2'])         record [2,2]
└─ i=2: 2' → i > start (2 > 0) and same as nums[1] → SKIP
```

| Node | Loop range | Skip hua? | Kyun |
|---|---|---|---|
| `[1]` pe i = 2 | start = 1 | Haan | Is slot mein 2 abhi try hua (i = 1) |
| `[1,2]` pe i = 2 | start = 2 | Nahi | Slot ka pehla choice; 2 parent ne daala |
| `[]` pe i = 2 | start = 0 | Haan | Root slot mein 2 try ho chuka |
| `[2]` pe i = 2 | start = 2 | Nahi | `[2,2]` naya subset hai |

Output: `[]`, `[1]`, `[1,2]`, `[1,2,2]`, `[2]`, `[2,2]`. Chhe, sab unique, aur koi duplicate subtree bana hi nahi.

#### Java code
```java
class Solution {
    public List<List<Integer>> subsetsWithDup(int[] nums) {
        Arrays.sort(nums);                                       // equal values side by side
        List<List<Integer>> res = new ArrayList<>();
        dfs(nums, 0, new ArrayList<>(), res);
        return res;
    }

    private void dfs(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
        res.add(new ArrayList<>(path));                          // every node is a subset
        for (int i = start; i < nums.length; i++) {
            if (i > start && nums[i] == nums[i - 1]) continue;   // this value was already tried in this slot
            path.add(nums[i]);
            dfs(nums, i + 1, path, res);
            path.remove(path.size() - 1);
        }
    }
}
```

#### Complexity
Time: O(n · 2^n) — worst case (sab distinct) 2^n subsets, har ek ki copy O(n); sort O(n log n) usmein chhup jaata hai. Space: O(n) — depth aur `path`, output ke alaawa.

#### Common mistakes
- Sort karna bhool jaana: `[2,1,2]` mein dono 2 padosi nahi, toh `nums[i] == nums[i - 1]` kuch nahi pakadta aur `[1,2]` / `[2,1]` jaise duplicates aate hain.
- `i > 0` likhna: `[2,2]` aur `[1,2,2]` gayab ho jaate hain.
- Include/exclude (binary) version mein ye rule seedha lagana: wahan "skip" branch mein agla same value bhi skip karna padta hai (jab tak value badle nahi), warna duplicates. Start index version mein rule saaf hai, wahi use karo.
- `HashSet` ke saath bina sort kiye subsets daalna: `[1,2]` aur `[2,1]` alag lists hain, set unhe duplicate nahi maanega.
:::

::: tutorial permutations
#### Problem (apne words mein)
Distinct numbers ka array diya hai. Uske **saare possible orderings** (permutations) return karo, kisi bhi order mein.

Example: `[1,2,3]` → `[[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]]`. `[0,1]` → `[[0,1],[1,0]]`. `[1]` → `[[1]]`.

#### Brute force
n positions, har position pe n mein se koi bhi number: n^n arrangements banao, phir sirf woh rakho jinmein koi number repeat nahi hua. n = 6 pe 46,656 arrangements, jinmein se sirf 720 valid. Galat (repeat wale) arrangements poore ban ke hi reject hote hain: yahi bina pruning ka brute force hai.

#### Optimal intuition
Pattern: **`used[]` array choices**. Position by position bharo. Har position pe choices: **saare numbers jo abhi path mein nahi hain**. Loop hamesha `0` se (order matter karta hai, toh start index nahi), aur `used[i]` true hai toh skip. Ye wahi brute force hai, bas repeat wali branch ko **banne se pehle** kaat diya.

Choose: `used[i] = true`, `path.add(nums[i])`. Explore. Un-choose: dono ulte. Record jab `path.size() == n`.

Level 1 pe n choices, level 2 pe n − 1, ..., toh n! leaves.

#### Dry run
`nums = [1, 2, 3]`:

```text
[]
├─ 1 → [1]          used {1}
│   ├─ 2 → [1,2]    used {1,2}
│   │   └─ 3 → [1,2,3]   record
│   └─ 3 → [1,3]
│       └─ 2 → [1,3,2]   record
├─ 2 → [2]
│   ├─ 1 → [2,1] → 3 → [2,1,3]   record
│   └─ 3 → [2,3] → 1 → [2,3,1]   record
└─ 3 → [3]
    ├─ 1 → [3,1] → 2 → [3,1,2]   record
    └─ 2 → [3,2] → 1 → [3,2,1]   record
```

Pehli do leaves ke beech kya hua, line by line:

| Kaam | `path` | `used` |
|---|---|---|
| choose 1, choose 2, choose 3 | `[1,2,3]` → record | T T T |
| un-choose 3 | `[1,2]` | T T F |
| loop khatam (3 hi bacha tha), un-choose 2 | `[1]` | T F F |
| `[1]` ke loop mein agla: choose 3 | `[1,3]` | T F T |
| choose 2 | `[1,3,2]` → record | T T T |

#### Java code
```java
class Solution {
    public List<List<Integer>> permute(int[] nums) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(nums, new boolean[nums.length], new ArrayList<>(), res);
        return res;
    }

    private void dfs(int[] nums, boolean[] used, List<Integer> path, List<List<Integer>> res) {
        if (path.size() == nums.length) {        // every position filled
            res.add(new ArrayList<>(path));
            return;
        }
        for (int i = 0; i < nums.length; i++) {  // from 0: order matters
            if (used[i]) continue;               // already placed earlier in this permutation
            used[i] = true;                      // choose
            path.add(nums[i]);
            dfs(nums, used, path, res);          // explore
            path.remove(path.size() - 1);        // un-choose, in reverse order
            used[i] = false;
        }
    }
}
```

#### Complexity
Time: O(n · n!) — n! leaves, har ek ki copy O(n). (Internal nodes bhi milake ~e · n! hain, same order.) Space: O(n) — depth, `path`, `used`, output ke alaawa.

#### Common mistakes
- Start index se loop karna (subsets ki aadat): sirf `[1,2,3]` milega, baaki orderings nahi.
- `used[i] = false` bhool jaana: pehli permutation ke baad koi number free hi nahi hota, output mein sirf ek permutation.
- `used` check `path.contains(nums[i])` se karna: chalta hai, lekin har check O(n), aur duplicates wale version (Permutations II) mein toot jaata hai kyunki value se index pata nahi chalta.
- Record karte waqt copy na lena: saari entries ek hi khaali list.
:::

::: tutorial combination-sum
#### Problem (apne words mein)
Distinct positive numbers ki list (`candidates`) aur ek `target` diya hai. Saare unique combinations do jinka sum `target` ho. **Ek number kitni bhi baar** use ho sakta hai. Do combinations tab alag hain jab kisi number ki ginti alag ho; order se farak nahi padta.

Example: `candidates = [2,3,6,7]`, `target = 7` → `[[2,2,3],[7]]`. `[2]`, `target = 1` → `[]`.

#### Brute force
Har position pe koi bhi candidate lo (loop `0` se), sum target hone tak. Ye sahi combinations deta hai lekin har ek ko kai orderings mein: `[2,2,3]`, `[2,3,2]`, `[3,2,2]`. Phir har result ko sort karke set mein daalo. Bahut saara duplicate kaam, aur sum target se aage nikal jaaye tab bhi branches tab tak chalti hain jab tak negative check na ho.

#### Optimal intuition
Pattern: **start index + reuse allowed**. Duplicate orderings rokne ke liye ek hi order allow karo: combination ke numbers hamesha index ke **non-decreasing** order mein chune jaayenge. Toh loop `start` se, aur recursion `i` se (`i + 1` nahi), kyunki `candidates[i]` dobara lena allowed hai, bas peeche wale nahi.

State: `remain` = target mein se ab tak ka sum ghata ke. `remain == 0` → record. Pruning: candidates sort kar lo. Loop mein `candidates[i] > remain` hua toh `break`: aage wale aur bade hain, unka bhi koi chance nahi.

`remain` primitive parameter hai (`remain - c[i]` pass karo), toh uska undo nahi chahiye, sirf `path` ka.

#### Dry run
`candidates = [2,3,6,7]` (sorted), `target = 7`:

```text
remain 7, []
├─ 2 → remain 5, [2]                 (start stays 0: 2 can repeat)
│   ├─ 2 → remain 3, [2,2]
│   │   ├─ 2 → remain 1, [2,2,2]
│   │   │   └─ 2 > 1 → break         (3, 6, 7 never tried)
│   │   ├─ 3 → remain 0, [2,2,3]     record
│   │   └─ 6 > 3 → break
│   ├─ 3 → remain 2, [2,3]           (start = 1: 2 is not allowed any more)
│   │   └─ 3 > 2 → break
│   └─ 6 > 5 → break
├─ 3 → remain 4, [3]
│   ├─ 3 → remain 1, [3,3]
│   │   └─ 3 > 1 → break
│   └─ 6 > 4 → break
├─ 6 → remain 1, [6]
│   └─ 6 > 1 → break
└─ 7 → remain 0, [7]                 record
```

Output `[[2,2,3],[7]]`. `[2,3]` ke baad 2 nahi aa sakta (start = 1), isliye `[2,3,2]` kabhi nahi banta. Aur har `break` ne us node ke baaki saare bade siblings ek saath kaat diye.

#### Java code
```java
class Solution {
    public List<List<Integer>> combinationSum(int[] candidates, int target) {
        Arrays.sort(candidates);                      // makes the break below valid
        List<List<Integer>> res = new ArrayList<>();
        dfs(candidates, 0, target, new ArrayList<>(), res);
        return res;
    }

    // Pick from candidates[start..] (reuse allowed) so that the picks add up to 'remain'.
    private void dfs(int[] c, int start, int remain, List<Integer> path, List<List<Integer>> res) {
        if (remain == 0) {
            res.add(new ArrayList<>(path));
            return;
        }
        for (int i = start; i < c.length; i++) {
            if (c[i] > remain) break;                 // sorted: every later candidate is bigger too
            path.add(c[i]);
            dfs(c, i, remain - c[i], path, res);      // i, not i + 1: c[i] may be used again
            path.remove(path.size() - 1);
        }
    }
}
```

#### Complexity
Time: O(N^(T/M + 1)) worst case — N candidates, T target, M sabse chhota candidate; tree ki depth max T/M (sabse chhota number baar baar), aur har node pe ≤ N branches. Pruning ke baad asli tree bahut chhota hota hai. Space: O(T/M) — recursion depth aur `path`.

#### Common mistakes
- `i + 1` se recurse karna: reuse band ho jaata hai, `[2,2,3]` nahi milta.
- Loop `0` se chalana: `[2,2,3]`, `[2,3,2]`, `[3,2,2]` teeno aate hain.
- Sort kiye bina `break` lagana: `[7,2,3]` pe 7 > remain hote hi `break` 2 aur 3 ko bhi chhod deta hai. Bina sort ke sirf `continue` safe hai.
- `remain -= c[i]` karke recurse karna aur wapas jodna bhool jaana. Primitive ko parameter mein `remain - c[i]` pass karo, undo ki zaroorat hi nahi.
:::

::: tutorial combination-sum-ii
#### Problem (apne words mein)
Numbers ki list (`candidates`, **duplicates ho sakte hain**) aur `target` diya hai. Saare unique combinations do jinka sum `target` ho, jahan list ka **har element sirf ek baar** use ho sakta hai. Same values wale do combinations (jaise do alag 1 se bana `[1,7]`) ek hi maane jaayenge.

Example: `[10,1,2,7,6,1,5]`, `target = 8` → `[[1,1,6],[1,2,5],[1,7],[2,6]]`. `[2,5,2,1,2]`, `target = 5` → `[[1,2,2],[5]]`.

#### Brute force
Saare 2^n subsets banao, jinka sum target hai unhe sort karke `HashSet` mein daalo. n = 100 tak ho sakta hai: 2^100 namumkin. Aur duplicates ki wajah se same combination kai baar banta hai (`[1,7]` dono 1 se).

#### Optimal intuition
Pattern: **sort + skip duplicates, no reuse**. Ye Combination Sum aur Subsets II ka milan hai:

1. **Sort** karo: same values padosi, aur `break` wali pruning valid.
2. Start index loop, recursion `i + 1` se (har element ek baar).
3. `if (i > start && c[i] == c[i - 1]) continue;` — ek slot mein ek value ek hi baar try karo. Doosra 1 usi slot mein lene se wahi subtree dobara banta jo pehle 1 ne banaya.
4. `if (c[i] > remain) break;` — aage sab bade.
5. `remain == 0` → record.

Dhyaan do: `[1,1,6]` mein dono 1 hain. Woh bachta hai kyunki doosra 1 **agle slot** mein aaya (`i == start`), same slot mein nahi.

#### Dry run
Sorted: `[1, 1', 2, 5, 6, 7, 10]`, `target = 8`.

```text
remain 8, [], start 0
├─ 1 → remain 7, [1], start 1
│   ├─ 1' (i == start, allowed) → remain 6, [1,1'], start 2
│   │   ├─ 2 → remain 4, [1,1',2]: next 5 > 4 → break
│   │   ├─ 5 → remain 1, [1,1',5]: next 6 > 1 → break
│   │   ├─ 6 → remain 0, [1,1',6]       record
│   │   └─ 7 > 6 → break
│   ├─ 2 → remain 5, [1,2], start 3
│   │   ├─ 5 → remain 0, [1,2,5]        record
│   │   └─ 6 > 5 → break
│   ├─ 5 → remain 2, [1,5]: next 6 > 2 → break
│   ├─ 6 → remain 1, [1,6]: next 7 > 1 → break
│   ├─ 7 → remain 0, [1,7]              record
│   └─ 10 > 7 → break
├─ 1' → i > start and same as previous → SKIP    (its whole subtree = duplicates of the one above)
├─ 2 → remain 6, [2], start 3
│   ├─ 5 → remain 1, [2,5]: next 6 > 1 → break
│   ├─ 6 → remain 0, [2,6]              record
│   └─ 7 > 6 → break
├─ 5 → remain 3, [5]: next 6 > 3 → break
├─ 6 → remain 2, [6]: next 7 > 2 → break
├─ 7 → remain 1, [7]: next 10 > 1 → break
└─ 10 > 8 → break
```

Output: `[1,1,6]`, `[1,2,5]`, `[1,7]`, `[2,6]`. Root pe 1' skip na hota toh `[1',2,5]`, `[1',7]` jaise duplicates aate.

#### Java code
```java
class Solution {
    public List<List<Integer>> combinationSum2(int[] candidates, int target) {
        Arrays.sort(candidates);                                  // duplicates side by side + enables break
        List<List<Integer>> res = new ArrayList<>();
        dfs(candidates, 0, target, new ArrayList<>(), res);
        return res;
    }

    private void dfs(int[] c, int start, int remain, List<Integer> path, List<List<Integer>> res) {
        if (remain == 0) {
            res.add(new ArrayList<>(path));
            return;
        }
        for (int i = start; i < c.length; i++) {
            if (i > start && c[i] == c[i - 1]) continue;          // same value already tried in this slot
            if (c[i] > remain) break;                             // sorted: nothing later can fit
            path.add(c[i]);
            dfs(c, i + 1, remain - c[i], path, res);              // i + 1: each element at most once
            path.remove(path.size() - 1);
        }
    }
}
```

#### Complexity
Time: O(n · 2^n) worst case — har element pe lo/chhodo, aur har answer ki copy O(n); sort aur `break` asli tree ko bahut chhota karte hain (target ≤ 30). Space: O(n) — depth aur `path`.

#### Common mistakes
- `i > 0` likhna: `[1,1,6]` gayab, kyunki doosra 1 agle slot mein bhi skip ho jaata hai.
- `i` se recurse karna (Combination Sum ki aadat): ek hi element baar baar use hota hai, `[1,1,1,1,1,1,1,1]` jaise galat answers.
- Duplicate check `break` ke baad likhna: ye order se farak nahi padta, lekin `break` ko sort ke bina lagana farak padta hai. Pehle sort, phir dono checks.
- Set of lists se dedupe karna: n = 100 pe duplicate subtrees explore karne mein hi TLE.
:::

::: tutorial word-search
#### Problem (apne words mein)
Letters ka ek m × n grid aur ek `word` diya hai. Kya word grid mein ek path ki tarah mil sakta hai, jahan har agla letter pichhle ka **upar/neeche/left/right padosi** ho, aur ek cell ek path mein **sirf ek baar** use ho?

Example: grid `[["A","B","C","E"],["S","F","C","S"],["A","D","E","E"]]`: `"ABCCED"` → true, `"SEE"` → true, `"ABCB"` → false (B dobara use karna padega).

#### Brute force
Har cell se shuru karke **saare** simple paths (length L) generate karo aur har path ka string word se compare karo. Paths ki ginti m · n · 4^L ke order ki hai, aur pehle hi letter pe mismatch ho tab bhi path poora banta hai. Bilkul bekaar.

#### Optimal intuition
Pattern: **grid DFS + mark visited (in place) + restore**. Har cell se ek DFS shuru karo: `dfs(r, c, k)` = "kya `word[k..]` cell (r, c) se shuru hoke mil sakta hai?"

- `k == L` → poora word mil gaya, true.
- Cell bahar hai, ya `board[r][c] != word[k]` → false (yahi pruning hai: pehle hi mismatch pe branch khatam).
- Warna cell ko `'#'` se mark karo (taaki is path mein dobara na aaye), chaaron padosiyon pe `dfs(..., k + 1)`, phir **purana letter restore**.

Restore isliye ki ye cell kisi **doosre path** mein (doosre starting point ya doosri direction se) phir kaam aa sakta hai. Separate `visited` array ki zaroorat nahi: board khud visited set hai.

Bonus pruning (LeetCode ka follow-up): (1) word ke kisi letter ki ginti board se zyada hai → seedha false. Board pe sirf A hon aur word `"AAAAAAAAAAAAB"` ho, toh search shuru hone se pehle hi jawab mil gaya. (2) Word ke aakhri letter ki ginti board pe pehle letter se kam hai → word ulta karke dhoondho, taaki starting points kam hon. Dono checks O(m · n + L) ke hain, toh lagaane mein koi nuksaan nahi.

#### Dry run
Upar wala grid, word `"ABCCED"`. Directions order: neeche, upar, right, left.

```text
     c0  c1  c2  c3
r0   A   B   C   E
r1   S   F   C   S
r2   A   D   E   E
```

| k | Cell | Letter | Chahiye | Kya hua |
|---|---|---|---|---|
| 0 | (0,0) | A | A | match, mark `#`; neeche (1,0) = S ≠ B fail, upar bahar, right chalo |
| 1 | (0,1) | B | B | match, mark; neeche (1,1) = F ≠ C fail, upar bahar, right chalo |
| 2 | (0,2) | C | C | match, mark; neeche chalo |
| 3 | (1,2) | C | C | match, mark; neeche chalo |
| 4 | (2,2) | E | E | match, mark; neeche bahar, upar (1,2) = `#` ≠ D, right (2,3) = E ≠ D, left chalo |
| 5 | (2,1) | D | D | match, mark; `dfs(k = 6)` |
| 6 | – | – | – | k == 6 == length → **true**; upar lautte hue har cell restore |

`"ABCB"` pe: (0,2) C ke baad B chahiye. Padosi: neeche C, upar bahar, right E, left (0,1) = `#` (is path ne already use kiya). Sab fail, toh false. Mark na kiya hota toh (0,1) ka B dobara le liya jaata aur galat true aata.

#### Java code
```java
class Solution {
    public boolean exist(char[][] board, String word) {
        int m = board.length, n = board[0].length;
        if (word.length() > m * n) return false;
        int[] count = new int[128];
        for (char[] row : board) for (char ch : row) count[ch]++;
        for (char ch : word.toCharArray()) {
            if (--count[ch] < 0) return false;              // board does not have enough of this letter
        }
        // Start from the rarer end: fewer starting cells, the search dies sooner.
        if (count[word.charAt(0)] > count[word.charAt(word.length() - 1)]) {
            word = new StringBuilder(word).reverse().toString();
        }
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                if (dfs(board, word, 0, r, c)) return true;
            }
        }
        return false;
    }

    // Can word[k..] be matched starting at cell (r, c)?
    private boolean dfs(char[][] b, String word, int k, int r, int c) {
        if (k == word.length()) return true;
        if (r < 0 || c < 0 || r >= b.length || c >= b[0].length || b[r][c] != word.charAt(k)) return false;
        char saved = b[r][c];
        b[r][c] = '#';                                      // mark: not reusable on this path
        boolean found = dfs(b, word, k + 1, r + 1, c) || dfs(b, word, k + 1, r - 1, c)
                || dfs(b, word, k + 1, r, c + 1) || dfs(b, word, k + 1, r, c - 1);
        b[r][c] = saved;                                    // restore for other paths
        return found;
    }
}
```

#### Complexity
Time: O(m · n · 3^L) — m · n starting cells, pehle step pe 4 directions aur uske baad har step pe max 3 (jis cell se aaye woh marked hai). Space: O(L) — recursion depth; marking board pe hi hai.

#### Common mistakes
- Mark hi na karna: `"ABCB"` jaise words pe ek cell do baar use hoke galat true.
- Restore bhool jaana: ek failed path ke marks doosre starting points ko block karte hain aur galat false aata hai.
- `found` true milte hi `return true` kar dena restore se pehle: LeetCode pe answer sahi aata hai, lekin board ganda ho jaata hai. Upar wale code mein restore hamesha hota hai.
- Base case ka order: `k == word.length()` check bounds check se **pehle** hona chahiye, warna aakhri letter grid ke kinaare pe ho toh agla (bahar wala) call false de deta hai.
:::

::: tutorial n-queens
#### Problem (apne words mein)
n × n chessboard pe n queens aise rakho ki koi do queen ek doosre ko attack na karein (same row, column ya diagonal mein na hon). **Saare** aise distinct boards return karo, har board strings ki list ke roop mein (`'Q'` queen, `'.'` khaali).

Example: n = 4 → do boards: `[".Q..","...Q","Q...","..Q."]` aur `["..Q.","Q...","...Q",".Q.."]`. n = 1 → `[["Q"]]`. n = 2 ya 3 → koi solution nahi.

#### Brute force
n² cells mein se n cells chuno (C(n², n) tareeke; n = 8 pe ~4.4 × 10^9), har arrangement check karo. Thoda behtar: har row mein ek queen (n^n arrangements; n = 8 pe 1.6 × 10^7), phir poora board check. Dono mein attack wali galti pehli do rows mein ho tab bhi poora board banta hai.

#### Optimal intuition
Pattern: **row by row placement + column & diagonal sets**. Har row mein exactly ek queen, toh row r pe sirf column chunna hai. Column c tabhi valid hai jab:

- `cols[c]` false (column khaali),
- `diag[r - c + n - 1]` false (`\` diagonal pe `r - c` constant hai; `+ n - 1` index ko non-negative banata hai),
- `anti[r + c]` false (`/` diagonal pe `r + c` constant).

Valid hai toh queen rakho, teeno true karo, agli row pe jao, wapas aake teeno false aur queen hatao. `r == n` → saari rows bhar gayi: board ki copy (strings) result mein. Check O(1), aur galat placement turant us subtree ko kaat deta hai.

#### Dry run
n = 4. Notation: (r, c). Har queen apna column, `r - c` aur `r + c` block karti hai.

| Step | Row | Try | Blocked by | Action |
|---|---|---|---|---|
| 1 | 0 | c0 | – | place (0,0): col 0, d 0, a 0 |
| 2 | 1 | c0, c1 | col 0; d = 0 | skip |
| 3 | 1 | c2 | – | place (1,2): col 2, d −1, a 3 |
| 4 | 2 | c0..c3 | col 0; a = 3; col 2; d = −1 | sab blocked → backtrack, (1,2) hatao |
| 5 | 1 | c3 | – | place (1,3): col 3, d −2, a 4 |
| 6 | 2 | c0 | col 0 | skip |
| 7 | 2 | c1 | – | place (2,1): col 1, d 1, a 3 |
| 8 | 3 | c0..c3 | col 0; col 1; d = 1; col 3 | sab blocked → backtrack, (2,1) hatao |
| 9 | 2 | c2, c3 | d = 0; col 3 | blocked → backtrack, (1,3) hatao; row 1 khatam → (0,0) hatao |
| 10 | 0 | c1 | – | place (0,1): col 1, d −1, a 1 |
| 11 | 1 | c0, c1, c2 | a = 1; col 1; d = −1 | skip |
| 12 | 1 | c3 | – | place (1,3): col 3, d −2, a 4 |
| 13 | 2 | c0 | – | place (2,0): col 0, d 2, a 2 |
| 14 | 3 | c0, c1 | col 0; col 1 | skip |
| 15 | 3 | c2 | – | place (3,2): row == n → **record** `[".Q..","...Q","Q...","..Q."]` |

Search aage chalta hai aur `(0,2)` se doosra (mirror) board bhi milta hai.

#### Java code
```java
class Solution {
    private int n;
    private char[][] board;
    private boolean[] cols, diag, anti;
    private List<List<String>> res;

    public List<List<String>> solveNQueens(int n) {
        this.n = n;
        board = new char[n][n];
        for (char[] row : board) Arrays.fill(row, '.');
        cols = new boolean[n];
        diag = new boolean[2 * n - 1];                  // index r - c + n - 1
        anti = new boolean[2 * n - 1];                  // index r + c
        res = new ArrayList<>();
        place(0);
        return res;
    }

    private void place(int r) {
        if (r == n) {                                   // a queen in every row
            List<String> snapshot = new ArrayList<>();
            for (char[] row : board) snapshot.add(new String(row));
            res.add(snapshot);
            return;
        }
        for (int c = 0; c < n; c++) {
            int d = r - c + n - 1, a = r + c;
            if (cols[c] || diag[d] || anti[a]) continue;   // attacked: prune
            cols[c] = diag[d] = anti[a] = true;            // choose
            board[r][c] = 'Q';
            place(r + 1);                                  // explore the next row
            board[r][c] = '.';                             // un-choose
            cols[c] = diag[d] = anti[a] = false;
        }
    }
}
```

#### Complexity
Time: O(n!) roughly — row 0 pe n choices, row 1 pe ≤ n − 1 (column block), aur diagonals isse bhi kam chhodte hain; har solution ki copy O(n²). Space: O(n²) — board; sets O(n), depth O(n).

#### Common mistakes
- Diagonal index `r - c` seedha array mein: negative index, `ArrayIndexOutOfBoundsException`. `+ n - 1` shift chahiye, aur array size `2n - 1`.
- `\` aur `/` mix karna: dono ke liye `r + c` (ya dono ke liye `r - c`) lagaya toh ek diagonal check hi nahi hota.
- Board ko `res` mein seedha daalna (`char[][]` ka reference): end tak sab `'.'` ho chuka hota hai. Har row ki `new String(row)` copy lo.
- Har placement pe poora board scan karke attack check karna: sahi hai, lekin O(n) per check; sets se O(1).
:::

::: practice permutations-ii
@hint
Permutations wala `used[]` code lo, aur input sort karo. Do same values mein se doosri ko kab lene do? Socho: same values hamesha left-to-right order mein hi use hon.
@approach
Sort + `used[]` + duplicate rule.

1. Sort karo taaki same values padosi hon.
2. Loop `0` se; `used[i]` true hai toh skip.
3. `i > 0 && nums[i] == nums[i - 1] && !used[i - 1]` → skip. Pichhla same value abhi free hai, matlab is slot mein woh value already try ho chuki (ya ho jaayegi); `nums[i]` ko pehle lena wahi permutation dobara banayega.
4. `path.size() == n` → copy record.

Time: O(n · n!) worst case. Space: O(n) depth + `used`.

```java
class Solution {
    public List<List<Integer>> permuteUnique(int[] nums) {
        Arrays.sort(nums);                                         // equal values side by side
        List<List<Integer>> res = new ArrayList<>();
        dfs(nums, new boolean[nums.length], new ArrayList<>(), res);
        return res;
    }

    private void dfs(int[] nums, boolean[] used, List<Integer> path, List<List<Integer>> res) {
        if (path.size() == nums.length) {
            res.add(new ArrayList<>(path));
            return;
        }
        for (int i = 0; i < nums.length; i++) {
            if (used[i]) continue;
            // Equal values are used left to right: nums[i] only after nums[i - 1] is already placed.
            if (i > 0 && nums[i] == nums[i - 1] && !used[i - 1]) continue;
            used[i] = true;
            path.add(nums[i]);
            dfs(nums, used, path, res);
            path.remove(path.size() - 1);
            used[i] = false;
        }
    }
}
```
:::

::: practice combinations
@hint
1 se n tak ke numbers mein se k chunne hain, order matter nahi karta. Start index loop, aur record kab? Bonus: agar bache hue numbers kam pad rahe hain toh loop aage kyun chalana?
@approach
Start index + size limit + bound pruning.

1. `dfs(start)`: path mein ab tak chune numbers.
2. `path.size() == k` → copy record, return.
3. Abhi `need = k - path.size()` aur chahiye. Agar `i` se n tak `need` numbers hi nahi bache, toh aage bekaar: loop `i <= n - need + 1` tak.
4. `i` add, `dfs(i + 1)`, remove.

Time: O(k · C(n, k)). Space: O(k).

```java
class Solution {
    public List<List<Integer>> combine(int n, int k) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(1, n, k, new ArrayList<>(), res);
        return res;
    }

    private void dfs(int start, int n, int k, List<Integer> path, List<List<Integer>> res) {
        if (path.size() == k) {
            res.add(new ArrayList<>(path));
            return;
        }
        int need = k - path.size();
        for (int i = start; i <= n - need + 1; i++) {    // leave room for the remaining picks
            path.add(i);
            dfs(i + 1, n, k, path, res);
            path.remove(path.size() - 1);
        }
    }
}
```
:::

::: practice palindrome-partitioning
@hint
Cut positions wala template: `start` se har `end` tak ka piece dekho. Piece palindrome hai tabhi aage badho. Baar baar palindrome check sasta kaise karoge?
@approach
Cut positions + palindrome check.

1. Pehle `pal[i][j]` table bana lo: `s[i] == s[j]` aur (length ≤ 2 ya `pal[i + 1][j - 1]`). i ko neeche se upar chalao taaki `pal[i + 1][..]` pehle se ready ho.
2. `dfs(start)`: `start == n` → path (pieces) ki copy record.
3. Har `end` from `start`: `pal[start][end]` hai toh `s.substring(start, end + 1)` add, `dfs(end + 1)`, remove.

Time: O(n · 2^n) — max 2^(n−1) partitions, har ek ki copy O(n); table O(n²). Space: O(n²) table + O(n) depth.

```java
class Solution {
    public List<List<String>> partition(String s) {
        int n = s.length();
        boolean[][] pal = new boolean[n][n];               // pal[i][j]: s[i..j] is a palindrome
        for (int i = n - 1; i >= 0; i--) {
            for (int j = i; j < n; j++) {
                pal[i][j] = s.charAt(i) == s.charAt(j) && (j - i < 2 || pal[i + 1][j - 1]);
            }
        }
        List<List<String>> res = new ArrayList<>();
        dfs(s, 0, pal, new ArrayList<>(), res);
        return res;
    }

    private void dfs(String s, int start, boolean[][] pal, List<String> path, List<List<String>> res) {
        if (start == s.length()) {                         // the whole string is cut
            res.add(new ArrayList<>(path));
            return;
        }
        for (int end = start; end < s.length(); end++) {
            if (!pal[start][end]) continue;                // only palindromic pieces
            path.add(s.substring(start, end + 1));
            dfs(s, end + 1, pal, path, res);
            path.remove(path.size() - 1);
        }
    }
}
```
:::

::: practice letter-combinations-of-a-phone-number
@hint
Har digit ek level hai, aur us digit ke 3–4 letters us level ki choices. Khaali input pe kya return karna hai, woh alag se socho.
@approach
Digit-by-digit choices with a StringBuilder.

1. Mapping array: `"abc"` for 2, ..., `"wxyz"` for 9.
2. `dfs(i)`: `i == digits.length()` → `sb.toString()` record.
3. `digits[i]` ke har letter ke liye: append, `dfs(i + 1)`, `deleteCharAt` (undo).
4. Input khaali ho toh `[]` (ek khaali string wala list nahi).

Time: O(4^n · n) — max 4^n strings, har ek O(n) ki. Space: O(n) depth.

```java
class Solution {
    private static final String[] KEYS = {"", "", "abc", "def", "ghi", "jkl", "mno", "pqrs", "tuv", "wxyz"};

    public List<String> letterCombinations(String digits) {
        List<String> res = new ArrayList<>();
        if (digits.isEmpty()) return res;                  // no digits: no combinations
        dfs(digits, 0, new StringBuilder(), res);
        return res;
    }

    private void dfs(String digits, int i, StringBuilder sb, List<String> res) {
        if (i == digits.length()) {
            res.add(sb.toString());
            return;
        }
        for (char ch : KEYS[digits.charAt(i) - '0'].toCharArray()) {
            sb.append(ch);
            dfs(digits, i + 1, sb, res);
            sb.deleteCharAt(sb.length() - 1);              // undo
        }
    }
}
```
:::

::: practice generate-parentheses
@hint
Har position pe do hi choices hain: `(` ya `)`. Kab `(` daal sakte ho, aur kab `)` daalna prefix ko invalid nahi banata?
@approach
Open/close counts as constraints.

1. State: `open` (kitne `(` daale), `close` (kitne `)` daale).
2. `open < n` → `(` daalo.
3. `close < open` → `)` daalo (prefix kabhi invalid nahi hota, isliye end mein validity check hi nahi chahiye).
4. Length `2n` → record.

Answers ki ginti n-th Catalan number hai, ~4^n / (n√n). Time: O(4^n / √n) roughly. Space: O(n).

```java
class Solution {
    public List<String> generateParenthesis(int n) {
        List<String> res = new ArrayList<>();
        dfs(n, 0, 0, new StringBuilder(), res);
        return res;
    }

    private void dfs(int n, int open, int close, StringBuilder sb, List<String> res) {
        if (sb.length() == 2 * n) {
            res.add(sb.toString());
            return;
        }
        if (open < n) {                                    // can still open one
            sb.append('(');
            dfs(n, open + 1, close, sb, res);
            sb.deleteCharAt(sb.length() - 1);
        }
        if (close < open) {                                // closing keeps the prefix valid
            sb.append(')');
            dfs(n, open, close + 1, sb, res);
            sb.deleteCharAt(sb.length() - 1);
        }
    }
}
```
:::

::: practice sudoku-solver
@hint
Cells ko ek fixed order mein bharo. Har khaali cell pe 1–9 mein se sirf woh digits jo row, column aur 3×3 box mein abhi nahi hain. Pehla complete board milte hi ruk jao.
@approach
Cell-by-cell with constraint sets.

1. Teen sets: `row[r][d]`, `col[c][d]`, `box[b][d]`, `b = (r / 3) * 3 + c / 3`. Pehle se bhare digits inmein mark karo.
2. `solve(pos)` (0..80, row-major): `pos == 81` → true. Cell bhara hai → `solve(pos + 1)`.
3. Khaali cell pe d = 1..9: teeno sets mein free hai toh rakho, mark karo, `solve(pos + 1)`. True aaya toh **turant true return** (undo mat karo, board pe digits rehne chahiye). Warna undo.
4. Koi digit nahi chala → false (caller backtrack karega).

Time: worst case 9^(khaali cells), lekin sets ki pruning se LeetCode ke boards milliseconds mein. Space: O(81) depth.

Interview mein pehla version likho. Brute force ko harane ke liye banaye gaye boards pe woh ~2 second tak le sakta hai; doosra version (bitmask sets + **MRV**: jis khaali cell mein sabse kam options hain, use pehle bharo) unhe bhi kuch milliseconds mein karta hai. 0 options wala cell mila toh turant dead end.

```java
class Solution {
    private final boolean[][] row = new boolean[9][10];
    private final boolean[][] col = new boolean[9][10];
    private final boolean[][] box = new boolean[9][10];

    public void solveSudoku(char[][] board) {
        for (int r = 0; r < 9; r++) {
            for (int c = 0; c < 9; c++) {
                if (board[r][c] != '.') {
                    int d = board[r][c] - '0';
                    row[r][d] = col[c][d] = box[r / 3 * 3 + c / 3][d] = true;
                }
            }
        }
        solve(board, 0);
    }

    // Fills cells pos..80 (row-major). Returns true once the whole board is filled.
    private boolean solve(char[][] board, int pos) {
        if (pos == 81) return true;
        int r = pos / 9, c = pos % 9;
        if (board[r][c] != '.') return solve(board, pos + 1);       // given digit, move on
        int b = r / 3 * 3 + c / 3;
        for (int d = 1; d <= 9; d++) {
            if (row[r][d] || col[c][d] || box[b][d]) continue;       // breaks a rule
            row[r][d] = col[c][d] = box[b][d] = true;
            board[r][c] = (char) ('0' + d);
            if (solve(board, pos + 1)) return true;                  // solved: keep the digits, stop
            board[r][c] = '.';                                       // undo
            row[r][d] = col[c][d] = box[b][d] = false;
        }
        return false;                                                // no digit fits: backtrack
    }
}
```

```java
class Solution {
    private final int[] rows = new int[9], cols = new int[9], boxes = new int[9];   // bit d set: digit d is used
    private final List<int[]> empty = new ArrayList<>();

    public void solveSudoku(char[][] board) {
        for (int r = 0; r < 9; r++) {
            for (int c = 0; c < 9; c++) {
                if (board[r][c] == '.') empty.add(new int[]{r, c});
                else flip(r, c, board[r][c] - '0');
            }
        }
        solve(board, 0);
    }

    // empty[k..] are still blank. Returns true once every cell is filled.
    private boolean solve(char[][] board, int k) {
        if (k == empty.size()) return true;
        int best = k;
        for (int i = k + 1; i < empty.size(); i++) {             // MRV: fill the most constrained cell next
            if (Integer.bitCount(options(empty.get(i))) < Integer.bitCount(options(empty.get(best)))) best = i;
        }
        Collections.swap(empty, k, best);
        int r = empty.get(k)[0], c = empty.get(k)[1];
        for (int m = options(empty.get(k)); m != 0; m &= m - 1) { // each set bit is a legal digit
            int d = Integer.numberOfTrailingZeros(m);
            flip(r, c, d);
            board[r][c] = (char) ('0' + d);
            if (solve(board, k + 1)) return true;
            flip(r, c, d);
            board[r][c] = '.';
        }
        return false;                                            // no options (or all failed): dead end
    }

    private int options(int[] cell) {
        int used = rows[cell[0]] | cols[cell[1]] | boxes[cell[0] / 3 * 3 + cell[1] / 3];
        return ~used & 0x3FE;                                    // bits 1..9 that are still free
    }

    private void flip(int r, int c, int d) {                    // XOR: marks on the way in, unmarks on the way out
        rows[r] ^= 1 << d;
        cols[c] ^= 1 << d;
        boxes[r / 3 * 3 + c / 3] ^= 1 << d;
    }
}
```
:::

::: practice partition-to-k-equal-sum-subsets
@hint
Har bucket ka sum `sum / k` hona chahiye. Har number ko k buckets mein se kisi ek mein daalo. Bade numbers pehle, aur jo buckets "same dikhte" hain unhe dobara try mat karo.
@approach
Bucket filling with pruning.

1. `sum % k != 0` → false. `target = sum / k`. Sabse bada > target → false.
2. Sort, aur bade se chhote ki taraf place karo (index n − 1 se 0): bada number galat branch jaldi kaatta hai.
3. Number x ke liye har bucket b: `bucket[b] + x > target` → skip. `bucket[b] == bucket[b - 1]` → skip (wahi state abhi try hui). Daalo, recurse, nikaalo.
4. Nikaalne ke baad `bucket[b] == 0` → `break`: khaali bucket mein fail hua toh har khaali bucket mein fail hoga.
5. Saare numbers place ho gaye → true (koi bucket target se upar nahi gaya aur total = k · target, toh sab exactly target).

Time: worst case O(k^n), pruning se n ≤ 16 pe fast. Guaranteed alternative: bitmask DP O(n · 2^n). Space: O(n + k).

```java
class Solution {
    public boolean canPartitionKSubsets(int[] nums, int k) {
        int sum = 0;
        for (int x : nums) sum += x;
        if (sum % k != 0) return false;
        int target = sum / k;
        Arrays.sort(nums);
        if (nums[nums.length - 1] > target) return false;
        return place(nums, nums.length - 1, new int[k], target);   // biggest first
    }

    // Puts nums[i], nums[i-1], ..., nums[0] into buckets without exceeding target.
    private boolean place(int[] nums, int i, int[] bucket, int target) {
        if (i < 0) return true;                                     // all placed: every bucket == target
        for (int b = 0; b < bucket.length; b++) {
            if (bucket[b] + nums[i] > target) continue;             // would overflow
            if (b > 0 && bucket[b] == bucket[b - 1]) continue;      // same state as the bucket just tried
            bucket[b] += nums[i];
            if (place(nums, i - 1, bucket, target)) return true;
            bucket[b] -= nums[i];
            if (bucket[b] == 0) break;                              // failed in an empty bucket: all empty ones fail
        }
        return false;
    }
}
```
:::

::: practice combination-sum-iii
@hint
Sirf digits 1–9, har digit ek baar, exactly k digits jinka sum n ho. Combinations ka template, do stop conditions ke saath.
@approach
Start index with size limit (aur sum).

1. `dfs(start, remain)`: path mein chune digits.
2. `path.size() == k` → `remain == 0` ho toh record; dono haalat mein return.
3. Digit `d` from `start` to 9, aur `d <= remain` (bada digit fit nahi hoga, aage wale aur bade: loop condition hi pruning hai).
4. Add, `dfs(d + 1, remain - d)`, remove.

Time: O(k · C(9, k)), constant-sized search. Space: O(k).

```java
class Solution {
    public List<List<Integer>> combinationSum3(int k, int n) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(1, k, n, new ArrayList<>(), res);
        return res;
    }

    private void dfs(int start, int k, int remain, List<Integer> path, List<List<Integer>> res) {
        if (path.size() == k) {
            if (remain == 0) res.add(new ArrayList<>(path));
            return;                                        // k digits used either way
        }
        for (int d = start; d <= 9 && d <= remain; d++) {  // bigger digits cannot fit either
            path.add(d);
            dfs(d + 1, k, remain - d, path, res);
            path.remove(path.size() - 1);
        }
    }
}
```
:::

::: practice restore-ip-addresses
@hint
Chaar segments chahiye, har segment 1–3 digits ka. Kaunse segments invalid hain (leading zero, 255 se bada)? Aur bache hue digits kab bahut kam ya bahut zyada hain?
@approach
Segment choices with validation (cut positions, exactly 4 pieces).

1. `dfs(start, parts)`: `need = 4 - parts.size()`, `left = n - start`.
2. `need == 0` → `left == 0` ho toh `String.join(".", parts)` record; return.
3. Pruning: `left < need` ya `left > 3 * need` → return.
4. Length 1..3 ke segment: length > 1 aur pehla char `'0'` → break (leading zero). Value > 255 → break. Warna add, `dfs(start + len)`, remove.

Time: O(1) — max 3^4 = 81 branches (string length ≤ 20, lekin valid sirf 4–12). Space: O(1).

```java
class Solution {
    public List<String> restoreIpAddresses(String s) {
        List<String> res = new ArrayList<>();
        dfs(s, 0, new ArrayList<>(), res);
        return res;
    }

    private void dfs(String s, int start, List<String> parts, List<String> res) {
        int need = 4 - parts.size(), left = s.length() - start;
        if (need == 0) {
            if (left == 0) res.add(String.join(".", parts));
            return;
        }
        if (left < need || left > 3 * need) return;         // too few or too many digits left
        for (int len = 1; len <= 3 && start + len <= s.length(); len++) {
            String seg = s.substring(start, start + len);
            if (len > 1 && seg.charAt(0) == '0') break;     // "0" is fine, "01" is not
            if (Integer.parseInt(seg) > 255) break;
            parts.add(seg);
            dfs(s, start + len, parts, res);
            parts.remove(parts.size() - 1);
        }
    }
}
```
:::

::: practice n-queens-ii
@hint
N-Queens wala hi search, lekin board ki strings nahi chahiye, sirf ginti. Kya state chahiye aur kya hata sakte ho?
@approach
Column & diagonal sets, count only.

1. Row by row placement, teen boolean arrays: `cols[c]`, `diag[r - c + n - 1]`, `anti[r + c]`.
2. `place(r)` return kare "row r se aage kitne valid completions" (Style 1, return value). `r == n` → 1.
3. Har free column: mark, `count += place(r + 1)`, unmark.
4. Board ki zaroorat hi nahi. Aur tez chahiye toh teeno arrays ko teen `int` bitmasks bana do: `free = ~(cols | diag | anti) & ((1 << n) - 1)`, aur lowest bit `free & -free` se ek ek column.

Time: O(n!) roughly. Space: O(n).

```java
class Solution {
    public int totalNQueens(int n) {
        return place(0, n, new boolean[n], new boolean[2 * n - 1], new boolean[2 * n - 1]);
    }

    // Number of ways to finish rows r..n-1 given the attacked columns and diagonals.
    private int place(int r, int n, boolean[] cols, boolean[] diag, boolean[] anti) {
        if (r == n) return 1;                              // one complete placement
        int count = 0;
        for (int c = 0; c < n; c++) {
            int d = r - c + n - 1, a = r + c;
            if (cols[c] || diag[d] || anti[a]) continue;
            cols[c] = diag[d] = anti[a] = true;
            count += place(r + 1, n, cols, diag, anti);
            cols[c] = diag[d] = anti[a] = false;
        }
        return count;
    }
}
```
:::

::: practice letter-case-permutation
@hint
Digit pe koi choice nahi, letter pe do: jaisa hai waisa, ya case badal ke. Kitni strings banengi?
@approach
Branch on letters (include/exclude jaisa binary tree).

1. String ko `char[]` banao, in place badlo.
2. `dfs(i)`: `i == n` → `new String(chars)` record.
3. Pehle "jaisa hai" wali branch: `dfs(i + 1)`.
4. Letter hai toh case flip karo (ASCII mein `ch ^ 32` lower ↔ upper), `dfs(i + 1)`, wapas flip (undo).

Time: O(n · 2^L), L = letters ki ginti. Space: O(n).

```java
class Solution {
    public List<String> letterCasePermutation(String s) {
        List<String> res = new ArrayList<>();
        dfs(s.toCharArray(), 0, res);
        return res;
    }

    private void dfs(char[] chars, int i, List<String> res) {
        if (i == chars.length) {
            res.add(new String(chars));                    // snapshot
            return;
        }
        dfs(chars, i + 1, res);                            // keep chars[i] as it is
        if (Character.isLetter(chars[i])) {
            chars[i] ^= 32;                                // 'a' ^ 32 == 'A' and back
            dfs(chars, i + 1, res);
            chars[i] ^= 32;                                // undo
        }
    }
}
```
:::

::: practice beautiful-arrangement
@hint
Ye permutations hi hain, bas har position pe ek shart: value position ko divide kare ya position value ko. Shart ko recursion ke andar hi check karo. Kaunsi positions sabse kam values allow karti hain?
@approach
Position-by-position with `used[]`, sirf count.

1. `count(pos)`: positions `pos, pos - 1, ..., 1` bharni hain. `pos == 0` → 1.
2. Har value v (1..n): `used[v]` nahi hai aur `v % pos == 0 || pos % v == 0` → use karo, `count(pos - 1)` jodo, undo.
3. Bade positions se shuru karo (n se neeche): bade pos ke liye valid values bahut kam hain, toh tree upar hi patla ho jaata hai.

Time: worst case O(n!), lekin shart itni pruning karti hai ki n = 15 aaraam se. Space: O(n).

```java
class Solution {
    public int countArrangement(int n) {
        return count(n, n, new boolean[n + 1]);
    }

    // Ways to fill positions pos, pos-1, ..., 1 with the unused values.
    private int count(int n, int pos, boolean[] used) {
        if (pos == 0) return 1;
        int total = 0;
        for (int v = 1; v <= n; v++) {
            if (used[v] || (v % pos != 0 && pos % v != 0)) continue;   // taken or not "beautiful" here
            used[v] = true;
            total += count(n, pos - 1, used);
            used[v] = false;
        }
        return total;
    }
}
```
:::

::: practice matchsticks-to-square
@hint
Square ki chaar bhujaayein barabar hain, toh ye "4 equal-sum buckets" wala sawaal hai. Partition to K Equal Sum Subsets wali pruning yahan bhi.
@approach
Bucket filling with pruning, k = 4.

1. Sum ko 4 se divide hona chahiye; `side = sum / 4`. Sabse lambi stick > side → false.
2. Sort, aur lambi sticks pehle place karo.
3. Har stick ke liye 4 sides try karo: overflow → skip; pichhli side jaisa hi length → skip; daalo, recurse, nikaalo; khaali side pe fail hua → break.
4. Saari sticks lag gayi → true.

Sum ko `long` mein lo: 15 sticks × 10^8 int ke kinaare tak jaata hai. Time: worst case O(4^n), pruning se fast. Space: O(n).

```java
class Solution {
    public boolean makesquare(int[] matchsticks) {
        long sum = 0;
        for (int m : matchsticks) sum += m;
        if (sum % 4 != 0) return false;
        int side = (int) (sum / 4);
        Arrays.sort(matchsticks);
        if (matchsticks[matchsticks.length - 1] > side) return false;
        return place(matchsticks, matchsticks.length - 1, new int[4], side);   // longest first
    }

    private boolean place(int[] m, int i, int[] sides, int target) {
        if (i < 0) return true;
        for (int b = 0; b < 4; b++) {
            if (sides[b] + m[i] > target) continue;
            if (b > 0 && sides[b] == sides[b - 1]) continue;          // identical side, already tried
            sides[b] += m[i];
            if (place(m, i - 1, sides, target)) return true;
            sides[b] -= m[i];
            if (sides[b] == 0) break;                                 // empty side failed: others will too
        }
        return false;
    }
}
```
:::

::: practice word-break-ii
@hint
Cut positions: har prefix jo dictionary word hai, uske baad baaki string ke saare sentences. "Index i se aage ke saare sentences" kya pichhle path pe depend karta hai?
@approach
Prefix choices + memo (backtracking → top-down DP).

1. Dictionary ko `HashSet` mein daalo.
2. `from(i)` = suffix `s[i..]` ke saare sentences (list return karo, Style 1). `i == n` → `[""]` (ek tareeka: kuch nahi).
3. Har `end > i`: `s[i..end)` word hai toh `from(end)` ke har sentence ke aage word jodo (khaali ho toh sirf word).
4. `memo[i]` mein result rakho; same index dobara aaye toh seedha return.

Time: O(n² + output size) roughly — n indices, har ek pe n prefixes; asli cost sentences banane ki hai, jo exponential ho sakti hai (aur usse kam ho hi nahi sakta). Space: memo mein saare suffix sentences.

```java
class Solution {
    public List<String> wordBreak(String s, List<String> wordDict) {
        return from(s, 0, new HashSet<>(wordDict), new HashMap<>());
    }

    // All sentences that s[start..] can be split into.
    private List<String> from(String s, int start, Set<String> dict, Map<Integer, List<String>> memo) {
        List<String> cached = memo.get(start);
        if (cached != null) return cached;
        List<String> res = new ArrayList<>();
        if (start == s.length()) {
            res.add("");                                   // one way to split an empty suffix
        } else {
            for (int end = start + 1; end <= s.length(); end++) {
                String word = s.substring(start, end);
                if (!dict.contains(word)) continue;
                for (String rest : from(s, end, dict, memo)) {
                    res.add(rest.isEmpty() ? word : word + " " + rest);
                }
            }
        }
        memo.put(start, res);
        return res;
    }
}
```
:::

::: practice maximum-length-of-a-concatenated-string-with-unique-characters
@hint
Har string pe: lo ya chhodo. Do strings mein common letter hai ya nahi, ye ek `&` se kaise pata chalega? Aur jis string mein khud repeat letter hai uska kya karoge?
@approach
Include / exclude with bitmask.

1. Har string ko 26-bit mask banao. Agar string ke andar hi koi letter repeat hai, use hata do (kabhi use nahi ho sakti).
2. `best(i, used)`: masks[i..] mein se, `used` letters already liye hue, max length.
3. `i == size` → `Integer.bitCount(used)`.
4. Skip branch hamesha. Take branch sirf `(used & mask) == 0` pe, `used | mask` ke saath.

Time: O(2^n), n ≤ 16. Space: O(n) depth. (`used` primitive hai, toh undo ki zaroorat nahi.)

```java
class Solution {
    public int maxLength(List<String> arr) {
        List<Integer> masks = new ArrayList<>();
        for (String w : arr) {
            int mask = 0;
            boolean ok = true;
            for (char ch : w.toCharArray()) {
                int bit = 1 << (ch - 'a');
                if ((mask & bit) != 0) {                   // a letter repeats inside the word itself
                    ok = false;
                    break;
                }
                mask |= bit;
            }
            if (ok) masks.add(mask);
        }
        return best(masks, 0, 0);
    }

    // Longest result using masks[i..] on top of the letters in 'used'.
    private int best(List<Integer> masks, int i, int used) {
        if (i == masks.size()) return Integer.bitCount(used);
        int result = best(masks, i + 1, used);             // skip masks[i]
        int m = masks.get(i);
        if ((used & m) == 0) result = Math.max(result, best(masks, i + 1, used | m));   // take it
        return result;
    }
}
```
:::

::: practice path-with-maximum-gold
@hint
Har gold wale cell se ek DFS shuru karo. Ek path mein cell dobara nahi aa sakta, lekin doosre paths mein aa sakta hai. Word Search wala mark/restore yaad hai?
@approach
Grid DFS + backtrack, return value = max gold.

1. `collect(r, c)` = (r, c) se shuru hone wale best path ka gold. Bahar ya 0 → 0.
2. Cell ka gold yaad rakho, cell ko 0 kar do (visited), chaaron padosiyon ka max lo, gold restore karo.
3. Return `gold + max(neighbours)`.
4. Har non-zero cell ko start maan ke max lo.

Time: O(m · n + G · 3^G) roughly, G ≤ 25 gold cells (har step pe max 3 naye padosi). Space: O(G) depth.

```java
class Solution {
    public int getMaximumGold(int[][] grid) {
        int best = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] > 0) best = Math.max(best, collect(grid, r, c));
            }
        }
        return best;
    }

    // Most gold on a path that starts at (r, c) and never revisits a cell.
    private int collect(int[][] g, int r, int c) {
        if (r < 0 || c < 0 || r >= g.length || c >= g[0].length || g[r][c] == 0) return 0;
        int gold = g[r][c];
        g[r][c] = 0;                                       // mark visited
        int more = Math.max(Math.max(collect(g, r + 1, c), collect(g, r - 1, c)),
                            Math.max(collect(g, r, c + 1), collect(g, r, c - 1)));
        g[r][c] = gold;                                    // restore for other paths
        return gold + more;
    }
}
```
:::

::: practice the-k-th-lexicographical-string-of-all-happy-strings-of-length-n
@hint
Letters `a`, `b`, `c` ko isi order mein try karoge toh strings apne aap lexicographic order mein banengi. Bas gino, aur k-th pe ruk jao.
@approach
Generate in order, count, stop early.

1. `build(sb)`: length n → `count++`; `count == k` → answer mil gaya, true return karke poora search rok do.
2. Har char `a`, `b`, `c` (isi order mein): pichhle char jaisa hai toh skip; append, recurse, true aaya toh return; undo.
3. Kul strings `3 · 2^(n-1)`; k usse zyada ho toh answer `""`.

Time: O(k · n) — k strings tak pahunchne mein. Space: O(n). (Math version: pehla char `(k - 1) / 2^(n-1)` se, phir har position pe bache hue 2 options mein se bit dekh ke; O(n).)

```java
class Solution {
    private int count;
    private String answer;

    public String getHappyString(int n, int k) {
        count = 0;
        answer = "";
        build(n, k, new StringBuilder());
        return answer;
    }

    // Generates happy strings in lexicographic order; returns true once the k-th is found.
    private boolean build(int n, int k, StringBuilder sb) {
        if (sb.length() == n) {
            if (++count == k) {
                answer = sb.toString();
                return true;
            }
            return false;
        }
        for (char ch = 'a'; ch <= 'c'; ch++) {
            if (sb.length() > 0 && sb.charAt(sb.length() - 1) == ch) continue;   // no equal neighbours
            sb.append(ch);
            if (build(n, k, sb)) return true;              // found: stop the whole search
            sb.deleteCharAt(sb.length() - 1);
        }
        return false;
    }
}
```
:::

::: practice find-unique-binary-string
@hint
n strings di hain, har ek length n ki, aur possible strings 2^n. Toh pehle n + 1 strings mein se koi ek toh missing hogi. Bonus: kya har di hui string se kam se kam ek position pe alag string seedha bana sakte ho?
@approach
Generate until missing (backtracking), ya diagonal trick.

Backtracking:
1. Di hui strings `HashSet` mein.
2. `0` / `1` order mein strings generate karo; length n pe set mein nahi hai → wahi answer, search rok do.
3. Pigeonhole: max n + 1 leaves tak hi jaana padega, toh time O(n²) (har leaf pe O(n) string).

Diagonal trick (Cantor): answer ka i-th bit = `nums[i]` ke i-th bit ka ulta. Toh answer har `nums[i]` se position i pe alag hai, kisi ke barabar nahi ho sakta. O(n).

```java
class Solution {
    public String findDifferentBinaryString(String[] nums) {
        Set<String> seen = new HashSet<>(Arrays.asList(nums));
        return build(nums.length, new StringBuilder(), seen);
    }

    // First string of length n (in 0/1 order) that is not in 'seen', or null.
    private String build(int n, StringBuilder sb, Set<String> seen) {
        if (sb.length() == n) {
            String s = sb.toString();
            return seen.contains(s) ? null : s;
        }
        for (char ch = '0'; ch <= '1'; ch++) {
            sb.append(ch);
            String found = build(n, sb, seen);
            sb.deleteCharAt(sb.length() - 1);
            if (found != null) return found;               // stop at the first missing string
        }
        return null;
    }
}
```

```java
class Solution {
    public String findDifferentBinaryString(String[] nums) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < nums.length; i++) {
            sb.append(nums[i].charAt(i) == '0' ? '1' : '0');   // differs from nums[i] at position i
        }
        return sb.toString();
    }
}
```
:::

::: practice expression-add-operators
@hint
Har gap pe choice: `+`, `-`, `*`, ya kuch nahi (digits jodo). `*` precedence todta hai: `2+3*4` mein 3 ko "wapas" lena padega. Pichhla term yaad rakho.
@approach
Operator choices with last operand.

1. `dfs(start, value, last)`: `value` = ab tak ke expression ka result, `last` = aakhri term (sign ke saath).
2. Agla number `num[start..i]`: leading zero ho toh sirf single `"0"` allowed (`i > start && num[start] == '0'` → break).
3. `start == 0` → bina operator: `dfs(i + 1, cur, cur)`.
4. Warna teen choices: `+` → `(value + cur, cur)`, `-` → `(value - cur, -cur)`, `*` → `(value - last + last * cur, last * cur)`: pichhla term hatao, use cur se multiply karke wapas jodo.
5. End pe `value == target` → expression record. `long` use karo (10 digits ka number int mein nahi aata).
6. StringBuilder ka undo `setLength(len)` se.

Time: O(n · 4^n). Space: O(n).

```java
class Solution {
    public List<String> addOperators(String num, int target) {
        List<String> res = new ArrayList<>();
        dfs(num, target, 0, 0, 0, new StringBuilder(), res);
        return res;
    }

    // value: result of the expression so far; last: its last term (needed to redo it for '*').
    private void dfs(String num, int target, int start, long value, long last, StringBuilder sb, List<String> res) {
        if (start == num.length()) {
            if (value == target) res.add(sb.toString());
            return;
        }
        int len = sb.length();
        long cur = 0;
        for (int i = start; i < num.length(); i++) {
            if (i > start && num.charAt(start) == '0') break;        // no multi-digit number with a leading zero
            cur = cur * 10 + (num.charAt(i) - '0');
            String piece = num.substring(start, i + 1);
            if (start == 0) {                                        // the first number has no operator
                sb.append(piece);
                dfs(num, target, i + 1, cur, cur, sb, res);
                sb.setLength(len);
            } else {
                sb.append('+').append(piece);
                dfs(num, target, i + 1, value + cur, cur, sb, res);
                sb.setLength(len);
                sb.append('-').append(piece);
                dfs(num, target, i + 1, value - cur, -cur, sb, res);
                sb.setLength(len);
                sb.append('*').append(piece);
                dfs(num, target, i + 1, value - last + last * cur, last * cur, sb, res);
                sb.setLength(len);
            }
        }
    }
}
```
:::

::: practice unique-paths-iii
@hint
Start se end tak aise paths gino jo har non-obstacle cell ko exactly ek baar chhuein. Pehle gin lo kitne cells chalne laayak hain; phir DFS mein "kitne bache" ka counter le jao.
@approach
Grid DFS visiting all cells.

1. Ek pass: chalne laayak cells (`!= -1`, start aur end milake) gino = `left`; start ki position note karo.
2. `walk(r, c, left)`: bahar ya obstacle/visited (`-1`) → 0.
3. End cell (`2`) pe → `left == 1` (sirf end bacha tha) toh 1, warna 0.
4. Cell ko `-1` mark karo, chaaron padosiyon pe `walk(..., left - 1)` ka sum, restore.

Time: O(3^(m·n)) worst case, m · n ≤ 20. Space: O(m · n) depth.

```java
class Solution {
    public int uniquePathsIII(int[][] grid) {
        int left = 0, sr = 0, sc = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] != -1) left++;                 // start, end and empty cells
                if (grid[r][c] == 1) {
                    sr = r;
                    sc = c;
                }
            }
        }
        return walk(grid, sr, sc, left);
    }

    // Paths from (r, c) to the end that use exactly 'left' cells, this one included.
    private int walk(int[][] g, int r, int c, int left) {
        if (r < 0 || c < 0 || r >= g.length || c >= g[0].length || g[r][c] == -1) return 0;
        if (g[r][c] == 2) return left == 1 ? 1 : 0;           // reached the end: did we cover everything?
        int saved = g[r][c];
        g[r][c] = -1;                                         // mark visited
        int paths = walk(g, r + 1, c, left - 1) + walk(g, r - 1, c, left - 1)
                  + walk(g, r, c + 1, left - 1) + walk(g, r, c - 1, left - 1);
        g[r][c] = saved;                                      // restore
        return paths;
    }
}
```
:::

::: practice remove-invalid-parentheses
@hint
Pehle ek scan se nikaalo ki kam se kam kitne `(` aur kitne `)` hatane padenge. Phir sirf utne hi hatane ki choices try karo, baaki characters rakho.
@approach
DFS with removal counts.

1. Scan: `open` balance rakho. `)` aaye aur `open == 0` → ye `)` hatana hi padega (`removeClose++`). End mein bacha `open` = hatane wale `(`. Ye minimum removals hain.
2. `dfs(i, open, remOpen, remClose)`: har character pe choices: (a) agar `(` hai aur `remOpen > 0` → hatao; (b) agar `)` hai aur `remClose > 0` → hatao; (c) rakho, lekin `)` tabhi jab `open > 0` (prefix valid rehna chahiye).
3. End pe `open == 0` aur dono counts 0 → valid string, `HashSet` mein daalo (`"())"` mein pehla ya doosra `)` hatane se same string banti hai).
4. Letters hamesha rakho.

Time: O(2^n · n) worst case, n ≤ 25 (≤ 20 brackets). Space: O(n) depth + results. (BFS alternative: string se ek ek character hata ke level by level; pehla level jismein koi valid string mile wahi answer.)

```java
class Solution {
    public List<String> removeInvalidParentheses(String s) {
        int open = 0, removeClose = 0;
        for (char ch : s.toCharArray()) {
            if (ch == '(') open++;
            else if (ch == ')') {
                if (open > 0) open--;                      // matched
                else removeClose++;                        // unmatched ')': must go
            }
        }
        Set<String> res = new HashSet<>();
        dfs(s, 0, 0, open, removeClose, new StringBuilder(), res);   // leftover '(' must go too
        return new ArrayList<>(res);
    }

    // open: unmatched '(' kept so far; remOpen / remClose: removals still to make.
    private void dfs(String s, int i, int open, int remOpen, int remClose, StringBuilder sb, Set<String> res) {
        if (i == s.length()) {
            if (open == 0 && remOpen == 0 && remClose == 0) res.add(sb.toString());
            return;
        }
        char ch = s.charAt(i);
        if (ch == '(' && remOpen > 0) dfs(s, i + 1, open, remOpen - 1, remClose, sb, res);    // remove it
        if (ch == ')' && remClose > 0) dfs(s, i + 1, open, remOpen, remClose - 1, sb, res);   // remove it
        if (ch == ')' && open == 0) return;                // keeping it would break the prefix
        int len = sb.length();
        sb.append(ch);                                     // keep it
        int next = ch == '(' ? open + 1 : ch == ')' ? open - 1 : open;
        dfs(s, i + 1, next, remOpen, remClose, sb, res);
        sb.setLength(len);
    }
}
```
:::

::: practice splitting-a-string-into-descending-consecutive-values
@hint
Pehla number tum chunte ho (koi bhi prefix, poori string nahi). Uske baad har agla number fixed hai: pichhla − 1. Toh asli choice sirf pehle piece ki hai.
@approach
Prefix choices.

1. Pehla piece `s[0..i]`, har `i < n - 1` (kam se kam do pieces). Value `first`.
2. `canFinish(start, prev)`: `start == n` → true. Warna `s[start..j]` ka value `cur` banao; `cur == prev - 1` → `canFinish(j + 1, cur)`; `cur > prev - 1` → break (digits jodne se value sirf badhti hai).
3. Leading zeros allowed hain (`"0090"` = 90), value hi compare hoti hai.
4. Overflow: string ≤ 20 chars. Agar `first` mein 11+ significant digits hain, toh `first - 1` ke liye 10+ digits chahiye: total 21+, namumkin. Toh `first >= 10^10` pe break, `long` kaafi hai.

Time: O(n³) se kam — pehle piece ke n choices; uske baad har piece lagbhag forced hai (pichhla − 1), toh har level pe ek O(n) scan aur aage ek hi raasta. n ≤ 20 pe ye kuch bhi nahi. Space: O(n) depth.

```java
class Solution {
    public boolean splitString(String s) {
        long first = 0;
        for (int i = 0; i < s.length() - 1; i++) {                 // leave at least one char for the rest
            first = first * 10 + (s.charAt(i) - '0');
            if (first >= 10_000_000_000L) break;                   // 11+ digits: the rest cannot hold first - 1
            if (canFinish(s, i + 1, first)) return true;
        }
        return false;
    }

    // Can s[start..] be split into prev - 1, prev - 2, ... (at least one piece)?
    private boolean canFinish(String s, int start, long prev) {
        if (start == s.length()) return true;
        long cur = 0;
        for (int j = start; j < s.length(); j++) {
            cur = cur * 10 + (s.charAt(j) - '0');
            if (cur > prev - 1) break;                             // only grows from here
            if (cur == prev - 1 && canFinish(s, j + 1, cur)) return true;
        }
        return false;
    }
}
```
:::

::: practice permutation-sequence
@hint
1..n ke permutations sorted order mein hain. Pehla digit 1 wale permutations kitne hain? (n − 1)!. Toh k-th permutation ka pehla digit kaunse "block" mein hai? Saare permutations banane ki zaroorat nahi.
@approach
Factorial number system (backtracking ka shortcut: poore subtrees skip karo).

1. `digits = [1..n]`, `k--` (0-based).
2. Har position pe: bache hue i digits mein se har ek se `(i - 1)!` permutations shuru hote hain. `idx = k / (i - 1)!` → `digits.remove(idx)` answer mein jodo. `k %= (i - 1)!`.
3. Repeat jab tak digits khatam.

Ye wahi decision tree hai, lekin har level pe hum jaante hain ki har branch mein kitni leaves hain, toh seedha sahi branch mein utar jaate hain. Time: O(n²) (list se remove). Space: O(n). (Saare permutations generate karke k-th lena O(n · n!) hai: n = 9 pe chal jaata hai, lekin interviewer yahi math wala answer chahta hai.)

```java
class Solution {
    public String getPermutation(int n, int k) {
        int[] fact = new int[n + 1];
        fact[0] = 1;
        List<Integer> digits = new ArrayList<>();
        for (int i = 1; i <= n; i++) {
            fact[i] = fact[i - 1] * i;
            digits.add(i);
        }
        k--;                                               // 0-based rank
        StringBuilder sb = new StringBuilder();
        for (int i = n; i >= 1; i--) {
            int idx = k / fact[i - 1];                     // each remaining digit leads a block of (i-1)! perms
            sb.append(digits.remove(idx));                 // remove(int index): take that digit out
            k %= fact[i - 1];
        }
        return sb.toString();
    }
}
```
:::

::: quiz
@q Subsets ke code mein record line `res.add(path);` likh di (copy ke bina). `nums = [1, 2]` pe output kya aayega?
@options
- `[[], [1], [2], [1,2]]`
- `[[], [], [], []]`
- `[[1,2], [1,2], [1,2], [1,2]]`
- Compile error
@answer 2
@explain `res` mein chaar baar **wahi ek** `path` object jaata hai, snapshot nahi. Search ke end tak har add ka remove ho chuka hai, toh woh list khaali hai, aur chaaron entries usi khaali list ko dikhati hain. Fix: `res.add(new ArrayList<>(path))`.
:::

::: quiz
@q Combination Sum mein ek number kitni bhi baar use ho sakta hai. Loop `for (int i = start; i < c.length; i++)` ke andar recursive call kaisi honi chahiye?
@options
- `dfs(c, i + 1, remain - c[i], ...)`
- `dfs(c, i, remain - c[i], ...)`
- `dfs(c, 0, remain - c[i], ...)`
- `dfs(c, start + 1, remain - c[i], ...)`
@answer 2
@explain `i` se recurse karne ka matlab: agla number `c[i]` khud ya usse aage wala. Reuse bhi ho gaya aur peeche wale index nahi aate, toh `[2,3,2]` jaise reorderings nahi bante. `i + 1` reuse band kar deta hai, `0` se duplicates (`[2,2,3]`, `[2,3,2]`, `[3,2,2]`), aur `start + 1` loop variable ko hi ignore karta hai.
:::

::: quiz
@q Subsets II (input sorted, duplicates allowed) mein duplicate skip ki sahi condition kaunsi hai?
```java nocheck
for (int i = start; i < nums.length; i++) {
    if (/* ? */) continue;
    path.add(nums[i]);
    dfs(nums, i + 1, path, res);
    path.remove(path.size() - 1);
}
```
@options
- `i > 0 && nums[i] == nums[i - 1]`
- `i > start && nums[i] == nums[i - 1]`
- `nums[i] == nums[start]`
- `path.contains(nums[i])`
@answer 2
@explain Skip sirf siblings ke beech (ek hi loop ke andar) chahiye. `i == start` loop ka pehla choice hai, uska `nums[i - 1]` parent ne path mein daala tha, toh `[2,2]` jaise subsets ke liye use allow karna zaroori hai. `i > 0` unhe bhi kaat deta hai. `path.contains` valid subsets jaise `[2,2]` ko rokta hai aur duplicates ko bhi nahi rokta.
:::

::: quiz
@q Permutations II mein input sorted hai: `[1, 1', 2]`. Rule `i > 0 && nums[i] == nums[i - 1] && !used[i - 1]` → skip. Root pe (path khaali) index 1 (`1'`) ke saath kya hoga, aur kyun?
@options
- Use hoga, kyunki `used[1]` false hai
- Skip hoga, kyunki pehla 1 abhi use nahi hua; is slot mein 1 lene ka branch pehle 1 se ban chuka hai
- Skip hoga, kyunki `i > start`
- Use hoga, kyunki 1' aur 1 alag indices hain
@answer 2
@explain Rule ka matlab hai "same values left-to-right order mein use hongi": `1'` tabhi jab `1` already path mein ho. Root pe `1` free hai, toh `1'` se shuru karna wahi permutations dobara banata jo `1` se shuru karke bane. Permutations mein start index hota hi nahi.
:::

::: quiz
@q Distinct elements wale array ke liye, n = 4: kitne subsets, kitne permutations, aur 4 mein se 2 ke kitne combinations?
@options
- 16, 24, 6
- 16, 24, 12
- 8, 24, 6
- 16, 12, 6
@answer 1
@explain Subsets = 2^4 = 16 (har element lo ya chhodo). Permutations = 4! = 24. Combinations C(4, 2) = 4! / (2! · 2!) = 6. 12 ordered pairs (4 · 3) hain, lekin combination mein order matter nahi karta, toh 2 se divide.
:::

::: quiz
@q Combination Sum mein candidates sorted hain. Loop mein `c[i] > remain` hone par `continue` ki jagah `break` kyun likh sakte ho?
@options
- `break` hamesha `continue` se tez hota hai, chahe array sorted na ho
- Sorted hai, toh aage ke saare candidates bhi `remain` se bade hain; unka koi chance nahi
- `break` recursion ko bhi rok deta hai, toh stack overflow nahi hota
- Kyunki har number sirf ek baar use ho sakta hai
@answer 2
@explain Sorted order mein `c[i] > remain` ka matlab `c[i + 1], c[i + 2], ...` bhi `> remain`. Toh baaki siblings ek saath kaat do. Bina sort ke `break` galat hai: `[7, 2, 3]`, target 5 pe 7 dekhte hi 2 aur 3 bhi chhoot jaate.
:::

::: quiz
@q N-Queens (n = 8) mein queen (2, 5) pe hai. Inmein se kaunsi cell is queen se **attack nahi** hoti?
@options
- (4, 3)
- (6, 1)
- (3, 2)
- (0, 3)
@answer 3
@explain Queen (2, 5): `r - c = -3`, `r + c = 7`. (4, 3): `r + c = 7`, same anti-diagonal. (6, 1): `r + c = 7`, same. (0, 3): `r - c = -3`, same `\` diagonal. (3, 2): column 2 alag, `r - c = 1`, `r + c = 5`: koi match nahi, safe.
:::

::: quiz
@q Word Search ke DFS mein cell ko `'#'` se mark karte ho. Chaaron directions explore karne ke baad original letter restore karna kyun zaroori hai?
@options
- Taaki recursion depth kam ho
- Kyunki LeetCode board ko modify karne nahi deta
- Taaki doosre paths (doosre starting points ya directions) is cell ko use kar sakein; mark sirf current path ke liye hai
- Restore zaroori nahi, sirf achhi aadat hai
@answer 3
@explain Mark ka matlab hai "is path mein ye cell already use ho chuka". Path fail hua toh cell free hona chahiye, kyunki koi aur path usse legitimately guzar sakta hai. Restore nahi kiya toh baad ke searches galat tareeke se block hote hain aur galat false aata hai. Number of Islands jaise reachability DFS mein undo nahi hota, kyunki wahan har cell ek hi baar chahiye.
:::

::: quiz
@q Sudoku solver mein `solve(pos)` `boolean` return karta hai. Neeche se `true` aane par kya karna chahiye?
@options
- Cell ko `'.'` karke `true` return karo
- Turant `true` return karo, bina undo kiye
- Agla digit try karo, shayad behtar solution ho
- `false` return karo taaki saare solutions mil sakein
@answer 2
@explain Sirf ek solution chahiye aur woh board mein hi likhna hai. `true` ka matlab hai neeche ke saare cells bhar chuke. Undo kiya toh board pe bhare digits mit jaayenge. Undo sirf tab jab saare digits fail ho jaayein, phir `false`.
:::

::: quiz
@q Partition to K Equal Sum Subsets (bucket filling) mein number x ko ek **khaali** bucket mein daal ke recursion fail ho gayi. Ab kya karna chahiye?
@options
- Agle khaali bucket mein try karo
- Loop `break` kar do: khaali buckets interchangeable hain, kisi aur khaali bucket mein bhi same fail hoga
- Pura answer `false`, kyunki ek bucket fail hua
- x ko do buckets mein baant do
@answer 2
@explain Saare khaali buckets ek jaise hain, toh x ko kisi bhi khaali bucket mein daalna exactly same situation hai. Pehla fail hua toh baaki bhi fail honge: `break`. Isi tarah "is bucket ka sum pichhle bucket ke barabar hai" pe bhi skip. Ye symmetry breaking k! duplicate arrangements kaat deta hai.
:::

::: drill w-bk-subsets-print
@problem
Distinct integers ka ek array diya hai. Uske **saare subsets** print karo (khaali subset bhi). Har subset mein elements array wale order mein hon. Subsets ka order: "pick pehle, phir not pick" recursion jo order deta hai.

| Input | Output |
|---|---|
| `[1, 2, 3]` | `[1, 2, 3]`, `[1, 2]`, `[1, 3]`, `[1]`, `[2, 3]`, `[2]`, `[3]`, `[]` (har ek alag line pe) |
| `[5]` | `[5]`, `[]` |
@hint
Har index pe do raaste hain: element ko current list mein lo, ya mat lo. Index end pe pahunche toh current list print karo.
@solution
`solve(i)`: agar `i == n` toh current list print karo. Warna (1) `nums[i]` add karo, `solve(i + 1)`, phir **remove** karo (backtrack). (2) Bina add kiye `solve(i + 1)`. n elements, har ek ke 2 choices, toh 2ⁿ subsets. Trap: add ke baad remove bhoolna. Tab ek branch ka element doosri branch mein leak hota hai aur subsets galat aate hain.

```java run
import java.util.*;

public class Main {
    static void subsets(int[] nums, int i, List<Integer> cur) {
        if (i == nums.length) {
            System.out.println(cur);
            return;
        }
        cur.add(nums[i]);                 // pick nums[i]
        subsets(nums, i + 1, cur);
        cur.remove(cur.size() - 1);       // undo the pick
        subsets(nums, i + 1, cur);        // do not pick nums[i]
    }

    public static void main(String[] args) {
        subsets(new int[]{1, 2, 3}, 0, new ArrayList<>());
        System.out.println("---");
        subsets(new int[]{5}, 0, new ArrayList<>());
    }
}
```

```output
[1, 2, 3]
[1, 2]
[1, 3]
[1]
[2, 3]
[2]
[3]
[]
---
[5]
[]
```

Time: O(n · 2ⁿ), 2ⁿ subsets aur har ek ko print karne mein O(n). Space: O(n) recursion depth + current list.
:::

::: drill w-bk-permutations-swap
@problem
Distinct integers ka array diya hai. Uske **saare permutations** print karo, bina extra `used[]` array ke: elements ko swap karke. Order wahi jo neeche wala swap-recursion deta hai.

| Input | Output |
|---|---|
| `[1, 2, 3]` | `[1, 2, 3]`, `[1, 3, 2]`, `[2, 1, 3]`, `[2, 3, 1]`, `[3, 2, 1]`, `[3, 1, 2]` |
| `[7, 8]` | `[7, 8]`, `[8, 7]` |
@hint
`permute(i)`: position `i` pe kaun baithega? Index `i` se `n - 1` tak har element ko baari-baari `i` pe swap karke laao.
@solution
`permute(i)`: agar `i == n` toh array print karo. Warna `j = i .. n - 1` ke liye: `swap(i, j)` (ab `nums[j]` position `i` pe fix hai), `permute(i + 1)`, phir `swap(i, j)` wapas (backtrack). Positions `0..i-1` already fix hain, baaki pe recursion. Trap: wapas swap na karna. Tab array ki state agle `j` ke liye badal chuki hoti hai aur kuch permutations repeat, kuch gayab ho jaate hain.

```java run
import java.util.Arrays;

public class Main {
    static void permute(int[] a, int i) {
        if (i == a.length) {
            System.out.println(Arrays.toString(a));
            return;
        }
        for (int j = i; j < a.length; j++) {
            swap(a, i, j);      // put a[j] at position i
            permute(a, i + 1);
            swap(a, i, j);      // restore before trying the next choice
        }
    }

    static void swap(int[] a, int i, int j) { int t = a[i]; a[i] = a[j]; a[j] = t; }

    public static void main(String[] args) {
        permute(new int[]{1, 2, 3}, 0);
        System.out.println("---");
        permute(new int[]{7, 8}, 0);
    }
}
```

```output
[1, 2, 3]
[1, 3, 2]
[2, 1, 3]
[2, 3, 1]
[3, 2, 1]
[3, 1, 2]
---
[7, 8]
[8, 7]
```

Time: O(n · n!), n! permutations, har ek print O(n). Space: O(n) recursion depth, koi extra array nahi.
:::

::: drill w-bk-subset-sums
@problem
Integers ka array diya hai (size chhota, n ≤ 15). Har subset ke elements ka sum nikaalo (khaali subset ka sum 0) aur saare 2ⁿ sums **ascending order** mein return karo. Same sum alag subsets se aaye toh dono baar gino.

| Input | Output |
|---|---|
| `[2, 3]` | `[0, 2, 3, 5]` |
| `[5, 2, 1]` | `[0, 1, 2, 3, 5, 6, 7, 8]` |
| `[1, 1]` | `[0, 1, 1, 2]` |
@hint
Subsets wala pick / not pick hi hai, bas list ki jagah ek running `sum` le ke chalo.
@solution
`solve(i, sum)`: `i == n` pe `sum` ko result mein daalo. Warna `solve(i + 1, sum + nums[i])` (pick) aur `solve(i + 1, sum)` (not pick). Sum ek primitive parameter hai, toh kuch "undo" karne ki zaroorat nahi: har call ki apni copy hai. End mein list sort karo. Trap: set use karna. Duplicate sums (jaise `[1, 1]` mein do baar 1) gayab ho jaayenge, jabki question saare 2ⁿ maangta hai.

```java run
import java.util.*;

public class Main {
    static List<Integer> subsetSums(int[] nums) {
        List<Integer> res = new ArrayList<>();
        solve(nums, 0, 0, res);
        Collections.sort(res);
        return res;
    }

    static void solve(int[] nums, int i, int sum, List<Integer> res) {
        if (i == nums.length) {
            res.add(sum);
            return;
        }
        solve(nums, i + 1, sum + nums[i], res); // pick
        solve(nums, i + 1, sum, res);           // not pick
    }

    public static void main(String[] args) {
        System.out.println(subsetSums(new int[]{2, 3}));
        System.out.println(subsetSums(new int[]{5, 2, 1}));
        System.out.println(subsetSums(new int[]{1, 1}));
    }
}
```

```output
[0, 2, 3, 5]
[0, 1, 2, 3, 5, 6, 7, 8]
[0, 1, 1, 2]
```

Time: O(2ⁿ · n) (2ⁿ sums + sort O(2ⁿ log 2ⁿ) = O(2ⁿ · n)). Space: O(2ⁿ) result + O(n) recursion.
:::

::: tutorial c-rat-in-maze
#### Problem (apne words mein)
n × n grid hai, `1` = khula cell, `0` = deewar. Ek rat `(0, 0)` pe hai aur use `(n - 1, n - 1)` tak jaana hai. Har step mein woh **D** (down), **L** (left), **R** (right) ya **U** (up) ja sakta hai, grid ke andar aur sirf khule cells pe. Ek path mein koi cell do baar nahi aa sakta. **Saare possible paths** direction strings ke roop mein, lexicographic (dictionary) order mein return karo. Start ya end hi band ho toh khaali list.

Example:
```text
1 1 0
1 1 0
0 1 1
```
→ `[DRDR, RDDR]`.

#### Brute force
Har cell se 4 directions, har possible sequence banao (lambai n² tak), phir check karo kaunsa valid hai aur end tak pahunchta hai. 4^(n²) sequences, aur bahut saare beech mein hi deewar se takra jaate hain. Unhe aage badhaana waste hai.

#### Optimal intuition
Pattern: **grid backtracking (DFS + visited, undo on return)**. Ek cell pe khade ho ke chaaron directions try karo. Jo direction valid hai (grid ke andar, khula, is path mein abhi tak visit nahi hua), wahan jao, path string mein letter jodo, aur aage recursion. Wapas aate waqt cell ko **unvisit** karo, kyunki doosre path mein ye cell phir aa sakta hai.

Lexicographic order free mein: directions ko alphabetical order **D, L, R, U** mein try karo. Pehle D wale saare paths banenge, phir L wale... toh result already sorted aata hai, alag se sort nahi karna padta.

Pruning: invalid cell pe recursion shuru hi mat karo. Isse dead branches turant kat jaati hain.

#### Dry run
Upar wala grid. `(r, c)` cells, path string bracket mein.

| Step | Cell | Path | Kya hua |
|---|---|---|---|
| 1 | (0, 0) | "" | D try → (1, 0) khula |
| 2 | (1, 0) | "D" | D → (2, 0) = 0, L bahar, R → (1, 1) |
| 3 | (1, 1) | "DR" | D → (2, 1) |
| 4 | (2, 1) | "DRD" | D bahar, L → (2, 0) = 0, R → (2, 2) = destination |
| 5 | (2, 2) | "DRDR" | **path mila** |
| 6 | (1, 1) | "DR" | L visited, R → (1, 2) = 0, U → (0, 1): wahan se D, L visited, R = 0, U bahar. Dead end, unvisit |
| 7 | (0, 0) | "" | L bahar, R → (0, 1) |
| 8 | (0, 1) | "R" | D → (1, 1) → D → (2, 1) → R → (2, 2): **"RDDR"** |
| 9 | (1, 1) | "RD" | L → (1, 0): aage sab visited ya band. Dead end |
| 10 | (0, 0) | "" | U bahar. Khatam |

Result: `[DRDR, RDDR]`.

#### Java code
```java run
import java.util.*;

public class Main {
    static final int[] DR = {1, 0, 0, -1};          // D, L, R, U (alphabetical)
    static final int[] DC = {0, -1, 1, 0};
    static final char[] DIR = {'D', 'L', 'R', 'U'};

    static List<String> findPaths(int[][] grid) {
        int n = grid.length;
        List<String> res = new ArrayList<>();
        if (grid[0][0] == 0 || grid[n - 1][n - 1] == 0) return res;
        boolean[][] visited = new boolean[n][n];
        visited[0][0] = true;
        dfs(grid, 0, 0, visited, new StringBuilder(), res);
        return res;
    }

    static void dfs(int[][] g, int r, int c, boolean[][] visited, StringBuilder path, List<String> res) {
        int n = g.length;
        if (r == n - 1 && c == n - 1) {
            res.add(path.toString());
            return;
        }
        for (int d = 0; d < 4; d++) {
            int nr = r + DR[d], nc = c + DC[d];
            if (nr < 0 || nc < 0 || nr >= n || nc >= n || g[nr][nc] == 0 || visited[nr][nc]) continue;
            visited[nr][nc] = true;
            path.append(DIR[d]);
            dfs(g, nr, nc, visited, path, res);
            path.deleteCharAt(path.length() - 1); // undo the move
            visited[nr][nc] = false;              // this cell may be used by another path
        }
    }

    public static void main(String[] args) {
        System.out.println(findPaths(new int[][]{{1, 1, 0}, {1, 1, 0}, {0, 1, 1}}));
        System.out.println(findPaths(new int[][]{{1, 0}, {1, 0}}));
        System.out.println(findPaths(new int[][]{{1, 1}, {1, 1}}));
    }
}
```

```output
[DRDR, RDDR]
[]
[DR, RD]
```

#### Complexity
Time: O(3^(n²)) worst case. Har cell se aane wali direction chhod ke max 3 naye raaste, aur path mein max n² cells. Practically pruning se bahut kam. Space: O(n²) visited + recursion depth.

#### Common mistakes
- Wapas aate waqt `visited` ko `false` na karna. Tab ek path ke cells doosre paths ke liye band ho jaate hain aur kuch valid paths chhoot jaate hain.
- Start cell ko visited mark karna bhoolna. Rat `(0, 0)` pe wapas aa ke loop bana sakta hai.
- Directions ko D, R, U, L jaise kisi aur order mein try karna aur phir sort bhoolna. Lexicographic chahiye toh D, L, R, U rakho.
- Start ya destination band hone ka check na karna. Destination 0 hai toh direct khaali list.
:::

::: tutorial c-m-coloring
#### Problem (apne words mein)
Ek undirected graph hai: V vertices (0 se V − 1) aur edges ki list. M colours hain (1 se M). Har vertex ko ek colour do aise ki koi bhi edge ke dono vertices ka colour **same na ho**. Kya ye possible hai? Agar haan, toh pehla mila valid colouring bhi print karo (vertex 0 se shuru, har vertex pe colour 1, 2, ... order mein try karke).

Example: V = 4, edges `(0,1), (1,2), (2,3), (3,0), (0,2)`, M = 3 → `true [1, 2, 3, 2]`. Same graph M = 2 pe → `false` (0, 1, 2 ek triangle hai, use 3 colours chahiye).

#### Brute force
Har vertex ko M mein se koi colour: kul M^V assignments. Har assignment banao, phir saari edges check karo. M = 3, V = 20 pe 3²⁰ ≈ 3.5 × 10⁹ assignments, har ek pe E edges check. Bahut slow, kyunki galat colour pehle vertex pe hi pata chal jaata hai phir bhi poora assignment banate hain.

#### Optimal intuition
Pattern: **backtracking: try each colour, check, undo**. Vertices ko ek-ek karke colour karo. Vertex `v` pe colour `c` tabhi do jab `v` ke kisi **already coloured** neighbour ka colour `c` na ho (`isSafe`). Safe hai toh assign karo aur `v + 1` pe jao. Aage kahin fail hua toh wapas aa ke `v` ka colour hatao (0) aur agla colour try karo. Saare colours fail toh `false` upar bhejo.

Brute force se fark: galat partial colouring pe turant ruk jaate ho. Worst case abhi bhi exponential hai (ye NP-complete problem hai), par practically bahut tez.

#### Dry run
Same graph, M = 2. Adjacency: 0 → {1, 3, 2}, 1 → {0, 2}, 2 → {1, 3, 0}, 3 → {2, 0}.

| Step | Vertex | Try colour | Safe? | Colours [0, 1, 2, 3] |
|---|---|---|---|---|
| 1 | 0 | 1 | haan | [1, 0, 0, 0] |
| 2 | 1 | 1 | nahi (0 ka 1) | |
| 3 | 1 | 2 | haan | [1, 2, 0, 0] |
| 4 | 2 | 1 | nahi (0 ka 1) | |
| 5 | 2 | 2 | nahi (1 ka 2) | colours khatam, backtrack |
| 6 | 1 | undo | | [1, 0, 0, 0], 1 ke colours khatam, backtrack |
| 7 | 0 | 2 | haan | [2, 0, 0, 0] |
| 8 | 1 | 1 | haan | [2, 1, 0, 0] |
| 9 | 2 | 1, 2 | dono nahi | backtrack ... 0 ke bhi colours khatam |

Answer: `false`. M = 3 pe step 5 mein vertex 2 ko colour 3 mil jaata, aur 3 ko colour 2: `[1, 2, 3, 2]`.

#### Java code
```java run
import java.util.*;

public class Main {
    static boolean colour(List<List<Integer>> adj, int m, int v, int[] col) {
        if (v == adj.size()) return true;                 // every vertex has a colour
        for (int c = 1; c <= m; c++) {
            if (isSafe(adj, v, c, col)) {
                col[v] = c;
                if (colour(adj, m, v + 1, col)) return true;
                col[v] = 0;                               // undo and try the next colour
            }
        }
        return false;
    }

    static boolean isSafe(List<List<Integer>> adj, int v, int c, int[] col) {
        for (int u : adj.get(v)) if (col[u] == c) return false;
        return true;
    }

    static void solve(int vertices, int[][] edges, int m) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < vertices; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) { adj.get(e[0]).add(e[1]); adj.get(e[1]).add(e[0]); }
        int[] col = new int[vertices];                    // 0 = not coloured yet
        if (colour(adj, m, 0, col)) System.out.println("true " + Arrays.toString(col));
        else System.out.println("false");
    }

    public static void main(String[] args) {
        int[][] edges = {{0, 1}, {1, 2}, {2, 3}, {3, 0}, {0, 2}};
        solve(4, edges, 3);
        solve(4, edges, 2);
        solve(3, new int[][]{}, 1);
    }
}
```

```output
true [1, 2, 3, 2]
false
true [1, 1, 1]
```

#### Complexity
Time: O(M^V · V) worst case (har vertex pe M colours, har check mein degree tak neighbours). Space: O(V + E) adjacency + O(V) colours aur recursion.

#### Common mistakes
- Backtrack pe colour ko 0 na karna. Tab `isSafe` purane, galat colour ko dekh ke sahi options reject kar deta hai.
- `isSafe` mein saare vertices check karna, sirf neighbours nahi. Non-adjacent vertices ka same colour bilkul allowed hai.
- Undirected graph mein edge sirf ek direction mein add karna. Tab `v` ko apna pehle wala neighbour dikhega hi nahi.
- Disconnected graph ki fikr karna. Ye code har vertex ko order mein colour karta hai, components ka koi alag handling nahi chahiye.
:::
