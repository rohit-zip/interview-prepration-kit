# Recursion Basics

Ab tak tumne saara kaam loops se kiya: two pointers, sliding window, binary search. Is topic mein ek naya tool aata hai: aisa function jo **khud ko call karta hai**. Lekin recursion ko sirf "ek aur pattern" samajhna galti hogi. Ye ek **sochne ka tareeka** hai, aur aage ke aadhe se zyada topics isi pe khade hain:

- **Linked List**: reverse, merge, palindrome, sab ka ek clean recursive version hai.
- **Trees**: tree ka lagbhag 90% code recursion hai. Height, diameter, LCA, path sum, sab.
- **Backtracking**: literally recursion + "choice lo, explore karo, choice wapas lo".
- **Graphs**: DFS = recursion.
- **DP**: pehla draft hamesha recursion + memoization hota hai.

Is topic mein sirf 15 questions hain, lekin yahan jo mental model banega woh agle 15 topics tak kaam aayega. Toh jaldi mat karna.

Zyada tar log recursion mein isliye atakte hain kyunki woh har call ko dimaag mein trace karne ki koshish karte hain: `fib(5)` ne `fib(4)` ko bulaya, usne `fib(3)` ko, usne... aur teen level ke baad dimaag hang. Is topic ka goal ulta hai: **recursion ko trace karna nahi, uspe bharosa karna** seekhna. Tracing sirf do kaam ke liye hai: debugging aur complexity nikaalna.

## Leap of faith: pehle contract, phir bharosa

Recursive function likhne ka sabse important step code nahi hai. Woh ek sentence hai:

> **"Ye function, is input ke liye, exactly kya return karta hai?"**

Isko function ka **contract** bolte hain. Example: `sumDigits(n)`: "non-negative `n` ke digits ka sum return karta hai."

Ab recursive step likhte waqt tum maan lo ki **chhote input pe ye function already sahi kaam karta hai.** Kaise karta hai, uski fikar mat karo. Isi ko "leap of faith" kehte hain. 1234 ke digits ka sum kya hai? Last digit (4) + baaki number (123) ke digits ka sum. Aur "123 ke digits ka sum" kaun dega? `sumDigits(123)`, contract hi yahi hai!

```java
class Digits {
    // Contract: returns the sum of the digits of n (n >= 0).
    int sumDigits(int n) {
        if (n < 10) return n;                  // base case: a single digit is its own sum
        return n % 10 + sumDigits(n / 10);     // last digit + (trusted) digit sum of the rest
    }
}
```

Ye bilkul mathematical induction jaisa hai. Base case sahi hai, aur "agar chhote input pe sahi hai toh bade pe bhi sahi" sabit ho gaya, toh har input pe sahi. Tumhe `sumDigits(123)` andar kya karta hai ye dekhne ki zaroorat hi nahi, kyunki woh bhi yahi do lines chala raha hai.

Recursion likhne ki recipe, har baar:

1. **Contract** ek line mein likho (code comment mein bhi, aur interview mein bolo bhi). Parameters ka matlab bhi saaf rakho.
2. **Base case**: sabse chhota input jiska jawab seedha pata hai.
3. **Recursive case**: problem ko same type ke chhote problem mein todo, uska answer bharose se lo, aur usse apna answer banao.
4. **Progress check**: kya har call input ko base case ki taraf le ja rahi hai?

Ek aur example: `isPal(s, l, r)`: "kya `s[l..r]` (dono ends inclusive) palindrome hai?" Base case: `l >= r` (khaali ya ek character) → true. Recursive case: `s[l] == s[r]` aur andar wala hissa `isPal(s, l + 1, r - 1)` bhi palindrome ho. Bas. Two-pointer wala loop yahi kaam karta hai, recursion ne bas use ek definition ki shakal de di.

::: tip
Aadhe recursion bugs **fuzzy contract** se aate hain. Ek jagah tum `r` ko inclusive maan rahe ho, doosri jagah exclusive; ek jagah `i` "next element to decide" hai, doosri jagah "last decided element". Contract mein parameters ka exact matlab likh do, phir har line usi ke against check karo.
:::

::: interview
Recursive code likhne se pehle ek sentence bolo: "Main ek function `f(i)` define karta hoon jo ... return karta hai. Base case ye hai, aur `f(i)` ko `f(i + 1)` se aise banaunga." Interviewer ko turant dikhta hai ki tum structured soch rahe ho. Aur DP topics mein yahi sentence tumhara **state definition** ban jaayega.
:::

## Teen zaroori hisse: base case, recursive case, progress

| Hissa | Kya hai | Na ho toh kya hoga |
|---|---|---|
| Base case | Woh input jahan recursion rukta hai aur jawab seedha return hota hai | Infinite recursion → `StackOverflowError` |
| Recursive case | Chhote input pe khud ko call, aur us answer ka use | Function kuch solve hi nahi karta |
| Progress | Har call input ko base case ke **kareeb** le jaati hai | Base case hai, lekin kabhi pahuncha hi nahi jaata |

Teesra wala sabse sneaky hai. Ye dekho:

```java
int f(int n) {
    if (n == 0) return 1;
    return n * f(n - 2);   // f(3) -> f(1) -> f(-1) -> f(-3) ... never reaches 0
}
```

Base case hai, recursive case hai, `n` chhota bhi ho raha hai. Phir bhi odd `n` pe 0 skip ho jaata hai aur recursion negative numbers mein chala jaata hai. Fix: `if (n <= 0) return 1;`. Rule of thumb: **jab step 1 se bada ho (n − 2, n / 3), toh base case ko ek point nahi, ek range banao** (`<=`, `<`).

Multiple base cases bhi normal hain. Fibonacci mein `n = 0` aur `n = 1` dono chahiye, kyunki recursive case do peeche dekhta hai (`n - 1` aur `n - 2`). Jitna peeche dekhte ho, utne base cases socho.

## Call stack: andar kya ho raha hai

JVM har method call pe thread ke **call stack** pe ek **frame** push karta hai. Ek frame mein hota hai:

- **Parameters** ki values (Java pass-by-value hai: primitive ki copy, object ka reference copy hota hai, object nahi)
- **Local variables**
- **Return address**: kaam khatam karke caller ki kaunsi line pe wapas jaana hai
- **Beech ke values**: jaise `n % 10` jo `+` ke liye wait kar raha hai

Recursive call pe ek **naya** frame banta hai, aur purana frame wahin ruka rehta hai, apne locals ke saath. Sabse important baat: **har call ka apna `n` hai.** `sumDigits(1234)` wale frame ka `n` kabhi 123 nahi banta. Jab neeche wali call return karti hai, uska frame pop hota hai aur upar wala frame wahin se resume hota hai jahan ruka tha.

`sumDigits(1234)` ka trace:

| Step | Kya hua | Stack (bottom → top) | Return |
|---|---|---|---|
| 1 | `sumDigits(1234)` call | [1234] | |
| 2 | 1234 ≥ 10, pending: `4 + ?`, call `sumDigits(123)` | [1234, 123] | |
| 3 | pending: `3 + ?`, call `sumDigits(12)` | [1234, 123, 12] | |
| 4 | pending: `2 + ?`, call `sumDigits(1)` | [1234, 123, 12, 1] | |
| 5 | base case: 1 < 10 | pop 1 → [1234, 123, 12] | 1 |
| 6 | frame 12 resume: 2 + 1 | pop 12 → [1234, 123] | 3 |
| 7 | frame 123 resume: 3 + 3 | pop 123 → [1234] | 6 |
| 8 | frame 1234 resume: 4 + 6 | pop 1234 → [] | 10 |

Do phases dikh rahe hain. **Winding** (steps 1–4): calls neeche jaati hain, stack badhta hai. **Unwinding** (steps 5–8): returns upar aate hain, stack khaali hota hai. Kaam dono phases mein ho sakta hai, aur yahi head vs tail recursion ka farak hai (neeche dekhenge).

::: tip
IntelliJ mein `sumDigits` ke base case pe breakpoint lagao aur Debug window ka **Frames** panel dekho. Chaar frames dikhenge, har ek ka apna `n` (1234, 123, 12, 1). Kisi bhi frame pe click karo, uske locals dikh jaayenge. Ek baar ye apni aankh se dekh loge, call stack hamesha ke liye clear ho jaayega.
:::

## Recursion tree: time complexity aankh se padho

Recursion ka time nikaalne ka formula simple hai:

> **Time = (total calls) × (har call ka apna kaam, recursive calls ko chhod ke)**

Total calls ginne ke liye **recursion tree** banao: har node ek call hai, aur uske children woh calls hain jo usne ki. Zyada tar questions mein tree teen shakal mein se ek hota hai.

### Shape 1: linear chain (ek call, input ek kam)

```text
sumTo(4) -> sumTo(3) -> sumTo(2) -> sumTo(1) -> sumTo(0)
```

n + 1 nodes, har node pe O(1) kaam, toh **O(n) time**. Depth bhi n hai, toh **O(n) stack space**. Factorial, array/linked list ko ek-ek element karke process karna, sab isi shakal ke hain.

### Shape 2: binary tree (do calls, input ek-do kam)

```text
                    fib(4)
                 /          \
            fib(3)          fib(2)
           /      \         /     \
       fib(2)   fib(1)   fib(1)  fib(0)
       /    \
   fib(1)  fib(0)
```

Har level pe calls lagbhag double ho rahi hain aur depth n hai, toh nodes ~2^n, yaani **O(2^n) time**. (Exact growth ~1.618^n hai, lekin interview mein O(2^n) upper bound bolna bilkul theek hai.) General rule: **har call b branches banaye aur depth d ho, toh lagbhag b^d calls.** Teen calls aur depth n? O(3^n).

### Shape 3: halving (input aadha)

```text
power(x, 16) -> power(x, 8) -> power(x, 4) -> power(x, 2) -> power(x, 1) -> power(x, 0)
```

Har call input aadha karti hai, toh depth log₂ n. **O(log n) time aur O(log n) space.** Binary search ka recursive version, fast power, "power of two" check, sab yahi.

| Shape | Recurrence | Calls | Time (O(1) kaam per call) | Stack space |
|---|---|---|---|---|
| 1 call, n − 1 | T(n) = T(n−1) + O(1) | n | O(n) | O(n) |
| 1 call, n / 2 | T(n) = T(n/2) + O(1) | log n | O(log n) | O(log n) |
| 2 calls, n − 1 | T(n) = 2T(n−1) + O(1) | ~2^n | O(2^n) | O(n) |
| 2 calls, n / 2 | T(n) = 2T(n/2) + O(1) | ~2n | O(n) | O(log n) |
| 2 calls, n / 2, + O(n) kaam | T(n) = 2T(n/2) + O(n) | ~2n | O(n log n) | O(log n) |

Chautha row log ko surprise karta hai: do calls, har ek aadhe pe, toh calls per level 1, 2, 4, ..., n. Ye sum 2n se kam hai, toh O(n), O(n log n) nahi. Log n factor tabhi aata hai jab har level pe O(n) ka kaam ho (merge sort, paanchwa row).

## Space = maximum depth, aur Java ka StackOverflowError

Recursion ka space **total calls nahi, maximum depth** hai. Kyun? Ek waqt pe stack pe sirf ek root-to-leaf path ke frames hote hain. `fib(3)` wala poora subtree khatam hokar pop ho jaata hai, uske baad hi `fib(2)` wala subtree shuru hota hai. Isliye `fib(n)` mein ~2^n calls hain lekin space sirf O(n).

Ab Java ki reality. Har thread ka stack ek fixed size ka hota hai (aam taur pe 512KB–1MB, `-Xss` flag se badalta hai). Har frame kuch bytes leta hai, jo parameters aur locals pe depend karta hai. Stack bhar gaya toh **`StackOverflowError`**. Rough numbers yaad rakho:

- Depth ~10^3–10^4: safe.
- Depth ~10^5: risky. Simple function pe chal bhi sakta hai, thode zyada locals ho toh crash.
- Depth ~10^6 ya zyada: almost pakka crash.

Toh 10^5 nodes ki linked list ya ek seedhi line jaisa (skewed) tree recursion se process karna khatre ka kaam hai. Constraints dekh ke decide karo.

::: warn
**Java tail-call optimisation (TCO) nahi karta.** Kuch languages (Scheme, aur compiler level pe Scala ka `@tailrec` ya Kotlin ka `tailrec`) tail-recursive function ko loop mein badal dete hain, toh stack nahi badhta. `javac` aur JVM aisa kuch nahi karte: tail-recursive Java method bhi har call pe naya frame banata hai, aur depth 10^6 pe utna hi crash karega jitna normal recursion. Interview mein "maine tail recursive likha hai toh stack safe hai" Java ke liye galat statement hai.
:::

Deep recursion ke teen ilaaj hain: (1) iterative loop mein likho, (2) explicit stack use karo (neeche section hai), ya (3) competitive programming wala trick: `new Thread(null, task, "solver", 1 << 26)` se bade stack wala thread chalao. Interview mein pehle do hi bolo. Aur `StackOverflowError` ko `catch` karke chalana kabhi solution nahi hai.

## Head recursion vs tail recursion

**Head recursion**: recursive call pehle, apna kaam baad mein, yaani unwinding ke waqt. **Tail recursion**: apna kaam pehle, aur recursive call **sabse aakhri cheez**, uske baad kuch bhi bacha nahi.

```java
class PrintOrder {
    void head(int n) {               // prints 1 2 3 ... n
        if (n == 0) return;
        head(n - 1);                 // go all the way down first
        System.out.print(n + " ");   // work happens while unwinding
    }

    void tail(int n) {               // prints n ... 3 2 1
        if (n == 0) return;
        System.out.print(n + " ");   // work happens while winding
        tail(n - 1);                 // last action: nothing left to do after it returns
    }
}
```

Dono mein ek hi line ki jagah badli, aur output ka order ulta ho gaya. Head recursion **"reverse order mein kaam"** ka natural tool hai: linked list ko ulta print karna, tree ka postorder (pehle bachche, phir parent). Linked List aur Trees mein ye baar baar aayega.

Ek common confusion: `return n * fact(n - 1);` tail recursion **nahi** hai. Call return hone ke baad multiplication abhi bacha hai, toh frame ko zinda rehna padta hai. Tail version mein ek **accumulator** chahiye: `fact(n, acc)` → `return fact(n - 1, acc * n);`.

Java mein TCO nahi hai, toh tail recursion ka asli fayda ye hai: **tail-recursive function ko loop mein badalna trivial hai.** Parameters loop variables ban jaate hain, base case loop ki condition ban jaata hai. Neeche "recursion → iteration" section mein dekhenge.

## Answer wapas laane ke teen tareeke

Ek hi problem (array ka maximum) teen style mein:

```java
class ThreeStyles {
    // Style 1 - return value. Contract: max of a[i..n-1] (needs i <= n - 1).
    int maxFrom(int[] a, int i) {
        if (i == a.length - 1) return a[i];
        return Math.max(a[i], maxFrom(a, i + 1));       // combine on the way UP
    }

    // Style 2 - accumulator parameter. Contract: max of best and a[i..n-1].
    int maxAcc(int[] a, int i, int best) {
        if (i == a.length) return best;
        return maxAcc(a, i + 1, Math.max(best, a[i]));   // carry the answer on the way DOWN
    }

    // Style 3 - field updated as a side effect.
    private int best;

    int maxField(int[] a) {
        best = Integer.MIN_VALUE;                         // reset before every run
        visit(a, 0);
        return best;
    }

    private void visit(int[] a, int i) {
        if (i == a.length) return;
        best = Math.max(best, a[i]);
        visit(a, i + 1);
    }
}
```

| Style | Kab use karo | Aage kahan milega |
|---|---|---|
| Return value | **Default.** Answer chhote answers ko jod ke banta hai. Pure function, test karna aur memoize karna easy | Tree height, Fibonacci, saara DP |
| Accumulator parameter | Upar se neeche kuch "ab tak ka" le jaana ho: path so far, running sum, depth | Root-to-leaf path sum, tail form, backtracking ka `path` |
| Field / global | Answer kisi bhi call pe ban sakta hai jabki return value kuch aur bata rahi hai; ya bahut saare results collect karne hain | Tree diameter, max path sum, backtracking ka `result` list |

Do rules yaad rakho:

- **Memoization sirf Style 1 ke saath clean hai.** Memo tabhi kaam karta hai jab answer sirf parameters pe depend kare. Field se padhne-likhne wala function "pure" nahi hai, use cache karna khatarnak hai.
- **Field ko `static` mat banao.** LeetCode saare test cases ek hi JVM run mein chalata hai. Har test pe naya `Solution` object banta hai, toh instance field fresh milta hai, lekin `static` field ki value pichhle test se leak hoke aa jaati hai. Instance field bhi public method ke start mein reset karo, achhi aadat hai.

::: note
Accumulator primitive ho (`int sum`) toh har frame ke paas apni copy hai: neeche wali call use badle, upar wale frame pe koi asar nahi. Lekin accumulator object ho (`List<Integer> path`) toh saare frames **ek hi list** share karte hain, kyunki copy sirf reference ki hui hai. Isliye list mein kuch add kiya toh wapas aate waqt remove karna padta hai. Yahi backtracking ka "undo" step hai (neeche include/exclude section dekho).
:::

## Divide & conquer: fast power

**Divide & conquer** ke teen step hain: (1) **divide**: problem ko chhote, usually aadhe, parts mein todo; (2) **conquer**: har part recursively solve karo; (3) **combine**: unke answers jodo. Merge sort (Sorting topic) iska textbook example hai, aur binary search ek special case jahan sirf ek half mein jaana padta hai.

Sabse useful chhota example hai **fast power** (binary exponentiation). x^n ko naive tareeke se nikaalo toh n multiplications: O(n). n = 10^9 ya 10^15 ho toh khatam. Observation:

- n even: x^n = (x^(n/2))²
- n odd: x^n = (x^(n/2))² × x (Java mein positive `n / 2` neeche round hota hai, toh 5 / 2 = 2)
- n = 0: x^0 = 1

Matlab x^10 ke liye x^5 chahiye, x^5 ke liye x^2, x^2 ke liye x^1. Har step pe exponent aadha.

```java
class FastPower {
    // Contract: returns x^n for n >= 0 (assumes the result fits in a long).
    long power(long x, long n) {
        if (n == 0) return 1;
        long half = power(x, n / 2);                      // ONE recursive call, result reused
        return (n % 2 == 0) ? half * half : half * half * x;
    }
}
```

T(n) = T(n/2) + O(1), toh **O(log n)**. n = 10^15 pe sirf ~50 calls.

Teen cheezein jo interview mein sabse zyada galat hoti hain:

1. **Same call do baar.** `power(x, n / 2) * power(x, n / 2)` likha toh recurrence T(n) = 2T(n/2) + O(1) ban gaya, jo O(n) hai. Answer sahi aayega, lekin poora speedup gaya. Result ko `half` mein store karo.
2. **Modulo version mein overflow.** "Answer mod 10^9 + 7" wale questions mein har multiply ke baad `% mod` karo, aur sab kuch `long` mein rakho. `half` mod se chhota hai (~10^9), toh `half * half` ~10^18 tak jaata hai: `long` (max ~9.2 × 10^18) mein aaraam se aata hai, `int` mein bilkul nahi. Base ko bhi pehle `x % mod` kar lo.
3. **Negative exponent aur `Integer.MIN_VALUE`.** x^(−n) = (1/x)^n, toh `x = 1 / x; n = -n;`. Lekin `int n = Integer.MIN_VALUE` (−2147483648) pe `-n` overflow karke phir se −2147483648 deta hai, kyunki +2147483648 `int` mein aata hi nahi (`Math.abs` bhi yahi karta hai). Ilaaj: pehle `long N = n;` karo, phir negate. Poora solution Pow(x, n) tutorial mein hai.

## Master theorem: sirf intuition

Divide & conquer recurrences ka general form: **T(n) = a·T(n/b) + f(n)**. Yahan `a` = kitni recursive calls, `n/b` = har child ka size, `f(n)` = ek call ka apna kaam (divide + combine). Formula ratne ki zaroorat nahi. Bas recursion tree ke **har level ka total kaam** socho aur dekho ki neeche jaate hue woh kaise badalta hai:

| Kya hota hai | Total kaise nikle | Example |
|---|---|---|
| Har level pe kaam **barabar** | per-level kaam × levels (log n) | Binary search: T(n/2) + O(1) → O(log n). Merge sort: 2T(n/2) + O(n) → O(n log n) |
| Neeche jaate kaam **badhta** hai (leaves dominate) | leaves ki ginti, yaani n^(log_b a) | 2T(n/2) + O(1) → O(n). 4T(n/2) + O(1) → O(n²) |
| Neeche jaate kaam **ghatta** hai (root dominates) | sirf root ka kaam, f(n) | T(n/2) + O(n) → n + n/2 + n/4 + ... ≤ 2n → O(n) |

Merge sort ko is nazar se dekho: level 0 pe ek call n elements merge karti hai, level 1 pe do calls n/2 n/2, level 2 pe chaar calls n/4 each. Har level ka total n, aur levels log n, toh O(n log n). Interview mein ye reasoning bolna formula bolne se zyada impressive hai.

## Overlapping subproblems: memoization ka trailer

Upar wala `fib(4)` ka tree phir se dekho: `fib(2)` do baar compute hua. `fib(5)` mein `fib(3)` do baar aur `fib(2)` teen baar. n badhne pe ye repetition exponential ho jaata hai: `fib(50)` naive tareeke se ~4 × 10^10 calls karta hai, jabki **distinct inputs sirf 51 hain** (0 se 50).

Jab do cheezein ek saath hon:

1. Function **pure** hai (same input → hamesha same output, Style 1), aur
2. Recursion tree mein **same arguments baar baar** aa rahe hain,

toh har answer pehli baar compute karke ek cache mein rakh lo. Agli baar wahi input aaye toh cache se O(1) mein return. Isko **memoization** kehte hain.

```java
class MemoFib {
    private final Map<Integer, Long> memo = new HashMap<>();

    // Contract: returns the n-th Fibonacci number (n >= 0).
    long fib(int n) {
        if (n <= 1) return n;
        Long cached = memo.get(n);
        if (cached != null) return cached;             // solved before: O(1)
        long ans = fib(n - 1) + fib(n - 2);
        memo.put(n, ans);                              // remember before returning
        return ans;
    }
}
```

Ab har n sirf ek baar compute hota hai: **O(n) time, O(n) space** (memo + stack). `fib(50)` ab ~100 calls mein. Memoized recursion ka time nikaalne ka formula: **(distinct states) × (har state ka kaam)**.

Ye **top-down DP** hai. DP topics ([DP I](#/topic/dsa-20), [DP II](#/topic/dsa-21), [DP III](#/topic/dsa-22)) mein yahi idea bade states (`dp[i][j]`), bottom-up tables aur space optimisation tak jaayega. Abhi bas itna pakka kar lo: **repeated arguments + pure function = memo laga do.**

::: warn
`memo.computeIfAbsent(n, k -> fib(k - 1) + fib(k - 2))` dekhne mein bahut sundar lagta hai, lekin Java 9+ ka `HashMap` iss pe `ConcurrentModificationException` phenkta hai, kyunki mapping function ke andar recursive calls usi map mein naye entries daal rahi hain. Recursion ke saath hamesha `get` → compute → `put` wala explicit pattern likho.
:::

## Include / exclude: backtracking ka trailer

Bahut saare problems mein har element ke liye ek hi sawaal hota hai: **isko lun ya chhodun?** Saare subsets, subsequences, combination sum, knapsack, sab isi family ke hain. Recursion tree binary hota hai, depth n, aur 2^n leaves: **har leaf ek complete choice-set (subset) hai.**

Contract: `gen(nums, i)`: "index `i` se aage ke elements ke liye saari choices explore karo; `path` mein ab tak chune hue elements hain."

```java
class Subsets {
    private final List<List<Integer>> result = new ArrayList<>();
    private final List<Integer> path = new ArrayList<>();

    List<List<Integer>> all(int[] nums) {
        gen(nums, 0);
        return result;
    }

    private void gen(int[] nums, int i) {
        if (i == nums.length) {                  // every element has been decided
            result.add(new ArrayList<>(path));   // COPY: path keeps changing after this
            return;
        }
        path.add(nums[i]);                       // choice 1: include nums[i]
        gen(nums, i + 1);
        path.remove(path.size() - 1);            // undo choice 1
        gen(nums, i + 1);                        // choice 2: exclude nums[i]
    }
}
```

`nums = [1, 2]` ka tree:

```text
                         gen(0) path=[]
                  /                          \
          include 1                         exclude 1
        gen(1) path=[1]                   gen(1) path=[]
         /           \                     /           \
   include 2      exclude 2          include 2      exclude 2
  gen(2) [1,2]   gen(2) [1]         gen(2) [2]     gen(2) []
```

Do baatein jo yahan seekhni hain, kyunki Backtracking topic inhi pe khada hai:

1. **Copy karo.** `result.add(path)` likha toh result mein 4 baar **wahi ek list object** jaayega, aur end tak woh khaali ho chuka hoga: `[[], [], [], []]`. `new ArrayList<>(path)` us waqt ka snapshot leta hai.
2. **Undo karo.** `path` shared object hai, toh "choose → explore → unchoose". Remove bhool gaye toh exclude wali branch mein bhi pichhla element pada rahega. Agar state primitive hota (jaise `int sum` parameter), toh undo ki zaroorat hi nahi, har frame ki apni copy hoti.

Time: 2^n leaves, har leaf pe O(n) copy, toh O(n · 2^n). Space: O(n) depth (output ke alawa). Ye pattern [Backtracking](#/topic/dsa-17) mein permutations, N-Queens, word search tak jaayega.

## Recursion ko iteration mein badalna

Do cases hain.

**Case 1: tail recursion → seedha loop.** Parameters loop variables ban jaate hain, base case loop ki exit condition.

```java
class TailToLoop {
    int gcdRec(int a, int b) {
        if (b == 0) return a;
        return gcdRec(b, a % b);       // tail call: nothing to do after it returns
    }

    int gcdLoop(int a, int b) {
        while (b != 0) {               // same check as the base case
            int t = a % b;             // same parameter update as the call
            a = b;
            b = t;
        }
        return a;
    }
}
```

**Case 2: branching recursion → explicit stack.** JVM ka call stack khud simulate karo: ek `Deque` lo, aur har "frame" mein woh state push karo jo recursive call ke parameters mein hoti. Example: include/exclude se gino ki kitne subsets ka sum exactly `target` hai.

```java
class SubsetSumCount {
    int countIterative(int[] nums, int target) {
        int count = 0;
        Deque<int[]> stack = new ArrayDeque<>();
        stack.push(new int[]{0, 0});                     // frame = {index, sumSoFar}
        while (!stack.isEmpty()) {
            int[] frame = stack.pop();
            int i = frame[0], sum = frame[1];
            if (i == nums.length) {                      // the "base case"
                if (sum == target) count++;
                continue;
            }
            stack.push(new int[]{i + 1, sum});           // exclude nums[i]
            stack.push(new int[]{i + 1, sum + nums[i]}); // include nums[i] (pushed last, popped first)
        }
        return count;
    }
}
```

Stack ab heap pe hai, thread stack pe nahi, toh `StackOverflowError` ka sawaal hi nahi. Order wahi rakhna ho jo recursion mein tha, toh children ko **ulte order** mein push karo (jo pehle chahiye woh last push). Trees ka iterative DFS aur Graphs ka iterative DFS exactly isi technique se banta hai. Interview mein ye tab kaam aata hai jab interviewer bole "recursion ke bina karo", ya depth 10^5+ ho sakti ho.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Answer same problem ke chhote version se banta hai (n se n − 1, ya n / 2) | Contract + base case + ek chhoti call |
| x^n, a^b mod m, aur exponent bahut bada (10^9, 10^15) | Fast power: half nikaalo, square karo, O(log n) |
| "Is n a power of 2 / 3 / 4?" | `n <= 0` → false, phir baar baar divide karo (ya bit trick) |
| Row n row n − 1 se banti hai (grammar, Pascal) | Recursion on parent / previous row |
| Circle mein har k-th banda bahar | Josephus: J(n) = (J(n − 1) + k) % n |
| Har pass ke baad list aadhi ho jaati hai | Chhoti list ko naye labels do, answer map back karo |
| Har element ke liye lo / chhodo, "all subsets / subsequences" | Include/exclude recursion, 2^n (Backtracking) |
| Expression ya range ko kisi bhi point pe tod sakte ho | Divide & conquer on split point, memo on substring / range |
| Do players, dono optimal, ends se uthaate hain | Minimax on score difference, memo on (l, r) |
| Odd/even pe alag operations, minimum steps | Recursion with choices + memo (ya greedy bits) |
| Recursion tree mein same arguments baar baar | Memoization → DP topics |
| Depth 10^5 ya zyada ho sakti hai | Loop ya explicit stack (Java mein TCO nahi) |
| Kuch reverse order mein process karna hai | Head recursion (unwinding pe kaam) ya stack |

## Pitfalls jo recursion mein sabse zyada fail karwaate hain

1. **Base case missing.** Har input ke liye recursion kahin na kahin rukna chahiye. `n = 0`, khaali array, `l > r`: sab socho. Nahi toh `StackOverflowError`.
2. **Base case recursive call ke baad.** Check top pe hona chahiye, kisi bhi recursive call se pehle:
   ```java
   int sum(int n) {
       int rest = sum(n - 1);   // runs BEFORE the check below, so it never stops
       if (n == 0) return 0;
       return n + rest;
   }
   ```
3. **Progress nahi ho rahi.** `n - 2` step odd n pe 0 skip kar deta hai (base case ko range banao). Aur `f(n--)` ek classic trap hai: post-decrement purani value pass karta hai, toh `f(n--)` asal mein `f(n)` hai, infinite recursion. Hamesha `f(n - 1)` likho.
4. **Shared state ko undo na karna.** Shared `List`, `boolean[] visited` ya `StringBuilder` mein add kiya aur wapas aate waqt hataya nahi, toh doosri branch pichhli branch ka kachra dekhegi. Aur `result.add(path)` bina copy ke: end mein saare entries ek hi (khaali) list.
5. **Exponent tricks mein `int` overflow.** `n = -n` aur `Math.abs(n)` `Integer.MIN_VALUE` pe fail. `half * half` `int` mein overflow. `n + 1` `Integer.MAX_VALUE` pe negative. Exponent aur intermediate products ko `long` mein le jao.
6. **Same subcall do baar.** `power(x, n / 2) * power(x, n / 2)` jaisa code O(log n) ko O(n) bana deta hai, aur `fib` jaisi recursion mein bina memo ke exponential. Result variable mein rakho, ya memo lagao.
7. **Static ya bina reset ki field.** Pichhle test case ki value agle mein leak hoti hai (Style 3 wala rule).

::: interview
Recursive solution likhne ke baad complexity poochi jaaye toh do cheezein alag-alag bolo: "Time = calls × per-call kaam, yahan recursion tree mein ~X calls hain." Aur "Space = max depth, yahan depth Y hai, plus memo ka Z." Bahut log recursion ka stack space bolna bhool jaate hain, aur interviewer ye zaroor notice karta hai.
:::

::: tutorial fibonacci-number
#### Problem (apne words mein)
Fibonacci sequence aise define hai: F(0) = 0, F(1) = 1, aur aage har number pichhle do ka sum, F(n) = F(n − 1) + F(n − 2). Ek `n` (0 ≤ n ≤ 30) diya hai, F(n) return karo.

Example: `n = 4` → 3 (sequence 0, 1, 1, 2, 3). `n = 0` → 0.

#### Brute force
Definition ko seedha code mein likh do: `fib(n) = fib(n - 1) + fib(n - 2)`. Ye sahi hai, lekin recursion tree har level pe double hota hai, toh ~2^n calls (exact ~1.618^n).

```java
class Solution {
    public int fib(int n) {
        if (n <= 1) return n;
        return fib(n - 1) + fib(n - 2);   // same subproblems solved again and again
    }
}
```

Time O(2^n), space O(n) (depth). n = 30 pe ~27 lakh calls, LeetCode pe pass ho jaata hai. Lekin n = 50 pe ~4 × 10^10 calls, minutes lagenge. Interviewer turant poochega: "Can you do better?"

#### Optimal intuition
Pattern: **basic recursion + memoization**. Tree dekho: `fib(3)`, `fib(2)` baar baar compute ho rahe hain, jabki distinct inputs sirf n + 1 hain (0 se n). Function pure hai (same n → same answer), toh har answer pehli baar mein `memo[n]` mein save karo aur agli baar wahin se utha lo. Har n ab ek hi baar compute hota hai: O(n).

Ek step aage: F(i) ke liye sirf F(i − 1) aur F(i − 2) chahiye. Toh poora memo rakhne ki bhi zaroorat nahi, bas do variables, chhote se bade ki taraf (bottom-up). O(n) time, O(1) space. Ye top-down → bottom-up wala safar DP topics ka trailer hai.

#### Dry run
Naive `fib(5)` ka tree (15 calls). Jo nodes `*` se mark hain woh repeat ho rahe hain:

```text
                              fib(5)
                 /                              \
             fib(4)                            fib(3)*
          /         \                         /       \
      fib(3)       fib(2)*               fib(2)*      fib(1)
      /    \       /     \               /     \
  fib(2) fib(1) fib(1)  fib(0)        fib(1)  fib(0)
  /    \
fib(1) fib(0)
```

Memo wala version, `n = 5` (memo shuru mein sab −1):

| Step | Call | Kya hua | memo baad mein (index 2..5) |
|---|---|---|---|
| 1 | solve(5) | memo[5] khaali, `solve(4)` call | [−1, −1, −1, −1] |
| 2 | solve(4) | khaali, `solve(3)` call | [−1, −1, −1, −1] |
| 3 | solve(3) | khaali, `solve(2)` call | [−1, −1, −1, −1] |
| 4 | solve(2) | `solve(1)` = 1, `solve(0)` = 0 (base cases) → 1 | [1, −1, −1, −1] |
| 5 | solve(3) resume | `solve(1)` = 1 → 1 + 1 = 2 | [1, 2, −1, −1] |
| 6 | solve(4) resume | `solve(2)` → **memo hit**, 1 → 2 + 1 = 3 | [1, 2, 3, −1] |
| 7 | solve(5) resume | `solve(3)` → **memo hit**, 2 → 3 + 2 = 5 | [1, 2, 3, 5] |

Sirf 9 calls (15 ki jagah), aur memo hits ke neeche koi subtree nahi khulta. Answer 5.

#### Java code
Top-down (memoized recursion):

```java
class Solution {
    public int fib(int n) {
        int[] memo = new int[n + 1];
        Arrays.fill(memo, -1);                  // -1 = not computed yet (0 is a real answer: F(0) = 0)
        return solve(n, memo);
    }

    // Contract: returns F(n); memo[i] holds F(i) once it has been computed.
    private int solve(int n, int[] memo) {
        if (n <= 1) return n;                   // base cases: F(0) = 0, F(1) = 1
        if (memo[n] != -1) return memo[n];      // already solved: O(1)
        memo[n] = solve(n - 1, memo) + solve(n - 2, memo);
        return memo[n];
    }
}
```

Bottom-up, O(1) space:

```java
class Solution {
    public int fib(int n) {
        if (n <= 1) return n;
        int prev2 = 0, prev1 = 1;               // F(i - 2), F(i - 1)
        for (int i = 2; i <= n; i++) {
            int cur = prev1 + prev2;
            prev2 = prev1;
            prev1 = cur;
        }
        return prev1;
    }
}
```

#### Complexity
Memoized: Time O(n) — har `n` ek baar compute, baaki O(1) memo hits. Space O(n) — memo array + O(n) recursion depth. Bottom-up: Time O(n), Space O(1).

#### Common mistakes
- Sirf ek base case (`if (n == 0) return 0;`) rakhna: `fib(1)` phir `fib(0)` aur `fib(-1)` ko call karega aur `fib(-1)` kabhi nahi rukega. Recursion do peeche dekhti hai, toh do base cases chahiye (ya `n <= 1`).
- Memo ko recursive function ke **andar** `new` karna: har call ko naya khaali memo milta hai, caching hoti hi nahi. Memo ek baar bahar banao aur pass karo (ya field rakho).
- Memo bharna bhool jaana: `return solve(n - 1) + solve(n - 2);` likha aur `memo[n]` mein store nahi kiya, toh memo check hamesha miss hoga aur complexity phir 2^n.
- Bade n pe overflow: F(47) `int` se bahar hai. Yahan n ≤ 30 hai, theek hai; general case mein `long` ya mod lo.
:::

::: tutorial powx-n
#### Problem (apne words mein)
Ek `double x` aur ek `int n` diya hai (n negative bhi ho sakta hai, `Integer.MIN_VALUE` tak). `Math.pow` ke bina x^n nikaalo.

Example: `x = 2.0, n = 10` → 1024.0. `x = 2.0, n = -2` → 0.25 (1/2² = 1/4).

#### Brute force
`result = 1` lo aur |n| baar `x` se multiply karo; n negative ho toh end mein `1 / result`. Time O(|n|), aur |n| 2.1 × 10^9 tak ho sakta hai: TLE. Upar se `Math.abs(Integer.MIN_VALUE)` khud negative hai, toh loop ek baar bhi nahi chalega.

#### Optimal intuition
Pattern: **divide & conquer (fast exponentiation)**. Contract: `pow(x, N)` "N ≥ 0 ke liye x^N return karta hai."

- N = 0 → 1.
- `half = pow(x, N / 2)` **ek baar** nikaalo.
- N even → `half * half`; N odd → `half * half * x`.

Har call exponent aadha karti hai, toh depth sirf ~log₂|n| ≤ 32.

Negative n: x^(−n) = (1/x)^n, toh `x = 1 / x` aur exponent positive karo. Lekin `-n` ko `int` mein mat karo: `-(-2147483648)` `int` mein overflow hokar wahi −2147483648 rehta hai. Pehle `long N = n;` karo, phir `N = -N`.

#### Dry run
`x = 2, n = 10`. Winding: `pow(2,10) → pow(2,5) → pow(2,2) → pow(2,1) → pow(2,0)`. Unwinding (neeche se upar):

| Call | half (`pow(x, N/2)`) | N odd? | Return |
|---|---|---|---|
| pow(2, 0) | – (base case) | – | 1 |
| pow(2, 1) | pow(2, 0) = 1 | haan | 1 × 1 × 2 = 2 |
| pow(2, 2) | pow(2, 1) = 2 | nahi | 2 × 2 = 4 |
| pow(2, 5) | pow(2, 2) = 4 | haan | 4 × 4 × 2 = 32 |
| pow(2, 10) | pow(2, 5) = 32 | nahi | 32 × 32 = 1024 |

5 calls, 10 nahi. `x = 2, n = -2`: N = 2, x = 0.5 → 0.5 × 0.5 = 0.25.

#### Java code
```java
class Solution {
    public double myPow(double x, int n) {
        long N = n;                              // widen FIRST: -(-2^31) does not fit in an int
        if (N < 0) {
            x = 1 / x;                           // x^(-N) = (1/x)^N
            N = -N;
        }
        return pow(x, N);
    }

    // Contract: returns x^N for N >= 0.
    private double pow(double x, long N) {
        if (N == 0) return 1.0;
        double half = pow(x, N / 2);             // ONE recursive call, reused twice
        return (N % 2 == 0) ? half * half : half * half * x;
    }
}
```

Iterative version (same idea, bits of N se): `x` ko x, x², x⁴, x⁸... banate jao, aur jis bit pe N mein 1 hai, woh power result mein multiply karo.

```java
class Solution {
    public double myPow(double x, int n) {
        long N = n;
        if (N < 0) {
            x = 1 / x;
            N = -N;
        }
        double result = 1.0;
        while (N > 0) {
            if ((N & 1) == 1) result *= x;       // this bit of N is set: use the current power
            x *= x;                              // x, x^2, x^4, x^8, ...
            N >>= 1;
        }
        return result;
    }
}
```

#### Complexity
Time: O(log |n|) — har step exponent aadha. Space: O(log |n|) recursion stack (max ~32 frames); iterative version O(1).

#### Common mistakes
- `pow(x, N / 2) * pow(x, N / 2)` likhna: do calls → T(N) = 2T(N/2) + O(1) = O(N). Same answer, lekin TLE.
- `int` mein `n = -n` ya `Math.abs(n)`: `Integer.MIN_VALUE` pe dono negative hi rehte hain. Recursion `N == 0` tak kabhi nahi pahunchti (ya galat answer aata hai).
- Negative N seedha recursion mein bhejna aur odd check `N % 2 == 1` lagana: Java mein `-5 % 2 == -1` hai, toh odd negative exponent even samjha jaayega.
- Negative exponent pe `1 / x` karna bhool jaana, ya `1 / result` ko integer division bana dena (`1 / 4` in `int` = 0). Yahan sab `double` mein rakho.
:::

::: tutorial power-of-two
#### Problem (apne words mein)
Ek integer `n` diya hai (negative ya 0 bhi ho sakta hai). Batao ki kya kisi integer k ≥ 0 ke liye n = 2^k hai.

Example: `n = 1` → true (2^0). `n = 16` → true. `n = 6` → false. `n = 0` → false. `n = -16` → false.

#### Brute force
Saari powers try karo: k = 0 se 30 tak `1 << k == n` check karo (int mein 2^30 sabse badi power of 2 hai). Constraints chhote hain toh ye bhi pass hai, O(31). Lekin interview mein ye question recursion ka contract sochne aur phir O(1) bit trick tak pahunchne ke liye poocha jaata hai.

#### Optimal intuition
Pattern: **recursive halving**. Contract: `isPowerOfTwo(n)`: "kya n = 2^k hai?"

- n ≤ 0 → false (2^k hamesha positive hai). **Ye check sabse pehle.**
- n == 1 → true (2^0).
- n odd (aur > 1) → false: 2^k (k ≥ 1) hamesha even hai.
- n even → n power of 2 hai **agar aur sirf agar** n / 2 power of 2 hai. Bas `isPowerOfTwo(n / 2)` pe bharosa karo.

Depth log₂ n ≤ 31, toh O(log n).

**Follow-up (O(1), bina loop/recursion)**: power of 2 ke binary mein **exactly ek** bit set hota hai (16 = `10000`). `n & (n - 1)` sabse neeche wala set bit hata deta hai (16 & 15 = `10000 & 01111` = 0). Toh ek hi bit tha agar result 0 aaye. Saath mein `n > 0` zaroori hai.

#### Dry run
| Call | Check | Action |
|---|---|---|
| isPowerOfTwo(16) | even | recurse on 8 |
| isPowerOfTwo(8) | even | recurse on 4 |
| isPowerOfTwo(4) | even | recurse on 2 |
| isPowerOfTwo(2) | even | recurse on 1 |
| isPowerOfTwo(1) | n == 1 | **true** (upar tak true wapas jaata hai) |

`n = 24`: 24 → 12 → 6 → 3, aur 3 odd hai (> 1) → **false**. `n = 0`: pehli line `n <= 0` → **false**.

#### Java code
```java
class Solution {
    // Contract: true iff n == 2^k for some k >= 0.
    public boolean isPowerOfTwo(int n) {
        if (n <= 0) return false;          // 0, negatives and Integer.MIN_VALUE are never powers of two
        if (n == 1) return true;           // 2^0
        if (n % 2 != 0) return false;      // odd and > 1
        return isPowerOfTwo(n / 2);        // n is a power of two iff n / 2 is
    }
}
```

Bit trick version:

```java
class Solution {
    public boolean isPowerOfTwo(int n) {
        return n > 0 && (n & (n - 1)) == 0;   // exactly one set bit
    }
}
```

#### Complexity
Recursive: Time O(log n), Space O(log n) stack (max ~31 frames). Bit trick: O(1) time, O(1) space.

#### Common mistakes
- `n <= 0` check bhool jaana: `n = 0` pe `0 % 2 == 0` hai, toh `isPowerOfTwo(0)` phir `isPowerOfTwo(0)` ko call karega, infinite recursion.
- Bit trick mein `n > 0` hata dena: `Integer.MIN_VALUE` (binary `1000...0`) mein bhi ek hi bit set hai, toh `(n & (n - 1)) == 0` true dega. Lekin woh negative hai.
- `Math.log(n) / Math.log(2)` ko integer check karna: floating point error. Is machine pe `n = 2^29` ke liye ye 29.000000000000004 deta hai, aur "integer hai?" wala check fail.
- Base case `n == 1` ki jagah `n == 2` rakhna: `n = 1` (2^0) ka answer false aa jaayega.
:::

::: tutorial k-th-symbol-in-grammar
#### Problem (apne words mein)
Row 1 mein sirf "0" hai. Har agli row pichhli row se banti hai: har `0` ki jagah `01`, aur har `1` ki jagah `10`. Row `n` ka `k`-th symbol (1-indexed) batao. (1 ≤ n ≤ 30, 1 ≤ k ≤ 2^(n−1).)

Example: rows: 1 → `0`, 2 → `01`, 3 → `0110`, 4 → `01101001`. Toh `n = 4, k = 6` → 0. `n = 2, k = 2` → 1.

#### Brute force
Saari rows string ki tarah build karo aur row n ka (k − 1)-th character utha lo. Row n ki length 2^(n−1) hai, toh n = 30 pe ~53 crore characters. Time aur memory dono O(2^n): MLE/TLE.

#### Optimal intuition
Pattern: **recursion on parent**. Row n ka har symbol row n − 1 ke **ek hi parent** se bana hai. Parent j ke do bachche row n mein positions 2j − 1 aur 2j pe hain. Ulta socho: position k ka parent row n − 1 mein position `(k + 1) / 2` pe hai.

Aur bachche ka value parent se seedha nikalta hai:

- `0 → 01`, `1 → 10`: **left child (k odd) = parent ke barabar**, **right child (k even) = parent ka ulta**.

Contract: `kthGrammar(n, k)`: "row n ka k-th symbol". Base case: n == 1 → 0. Recursive case: `p = kthGrammar(n - 1, (k + 1) / 2)`, phir k odd ho toh `p`, even ho toh `1 - p`. Poori row banane ki zaroorat hi nahi: sirf ek root-to-leaf path, n calls.

**Bonus (O(1))**: har baar jab hum right child bane (k even), ek flip hua. 0-indexed position `k − 1` ke binary mein har 1-bit ek right-child step hai. Toh answer = (`k − 1` mein set bits ki ginti) % 2.

#### Dry run
`n = 4, k = 6`. Winding: parent positions nikaalte jao.

| Call | k odd/even | Parent call |
|---|---|---|
| (4, 6) | even (right child) | (3, (6 + 1) / 2 = 3) |
| (3, 3) | odd (left child) | (2, 2) |
| (2, 2) | even (right child) | (1, 1) |
| (1, 1) | base case | return 0 |

Unwinding: (2, 2) → even → flip 0 → **1**. (3, 3) → odd → same → **1**. (4, 6) → even → flip → **0**. Check: row 4 = `0 1 1 0 1 0 0 1`, 6th symbol = 0. Sahi.

Bonus check: k − 1 = 5 = `101`, do set bits → 2 % 2 = 0. Wahi answer.

#### Java code
```java
class Solution {
    // Contract: returns the k-th (1-indexed) symbol of row n.
    public int kthGrammar(int n, int k) {
        if (n == 1) return 0;                          // row 1 is "0"
        int parent = kthGrammar(n - 1, (k + 1) / 2);   // symbol that produced position k
        return (k % 2 == 1) ? parent : 1 - parent;     // left child copies, right child flips
    }
}
```

Bit-count version:

```java
class Solution {
    public int kthGrammar(int n, int k) {
        return Integer.bitCount(k - 1) & 1;   // one flip per right-child step = per set bit of (k - 1)
    }
}
```

#### Complexity
Recursive: Time O(n) — har level ek call. Space O(n) — recursion depth (max 30). Bit-count: O(1).

#### Common mistakes
- Parent position `k / 2` lena: 1-indexed mein k = 1 ka parent 0 ban jaata hai. Sahi formula `(k + 1) / 2` hai (ya 0-indexed mein `idx / 2`).
- Odd/even ulta pakadna: 1-indexed mein **odd k left child** hai (parent copy), even k right child (flip).
- Strings build karna "bas chhote n ke liye": n = 30 pe memory khatam. Constraint dekhte hi samajh jao ki poori row nahi ban sakti.
- `n` ko kam karna bhool jaana aur sirf `k` badalna: recursion row 1 tak pahunchegi hi nahi.
:::

::: tutorial find-the-winner-of-the-circular-game
#### Problem (apne words mein)
n dost (1 se n numbered) ek circle mein baithe hain. Dost 1 se shuru karke clockwise k dost gino (jahan se shuru kiya woh bhi count hota hai); k-th dost bahar. Phir uske theek baad wale dost se dobara k gino. Aakhri bacha dost winner hai, uska number return karo. (1 ≤ k ≤ n ≤ 500.)

Example: `n = 5, k = 2` → 3. `n = 6, k = 5` → 1.

#### Brute force
Simulation: `ArrayList` mein 1..n daalo, `idx = 0`. Har round: `idx = (idx + k - 1) % size`, `list.remove(idx)` (agla count usi index se shuru hota hai, kyunki remove ke baad agla dost wahin khisak aata hai). Ek bacha toh woh winner. Time O(n²) (har `remove` O(n) shift), space O(n). n ≤ 500 pe pass hai, lekin follow-up hai: **O(n) time, O(1) extra space**.

#### Optimal intuition
Pattern: **Josephus recursion**. Positions 0-indexed lo (0..n−1) aur contract: `J(n)`: "n logon ke circle mein, position 0 se counting shuru ho, toh winner ki position."

- Pehla bahar jaata hai position `(k − 1) % n`. Agli counting position `k % n` se shuru hoti hai.
- Ab n − 1 log bache hain, aur ye **wahi game hai, ek kam size ka**, bas start `k % n` se hai. Uska answer `J(n − 1)` bharose se le lo: ye chhote game mein, uske start se relative position hai.
- Chhote game ki position p ko original circle mein map karo: start `k` shift hai, toh original position = `(p + k) % n`.

Toh **J(n) = (J(n − 1) + k) % n**, base case **J(1) = 0** (akela banda hi winner). Final answer `J(n) + 1` (dost 1-numbered hain). Recursion tail nahi hai, lekin chain hai: J(1) se J(n) tak ek loop mein bhi nikal sakta hai, O(1) space.

#### Dry run
Pehle simulation se samjho, `n = 5, k = 2`, circle [1, 2, 3, 4, 5]:

| Round | Circle (count yahan se shuru) | Bahar |
|---|---|---|
| 1 | 1, 2, 3, 4, 5 | 2 |
| 2 | 3, 4, 5, 1 | 4 |
| 3 | 5, 1, 3 | 1 |
| 4 | 3, 5 | 5 |
| – | 3 | winner 3 |

Round 2 ka circle `[3, 4, 5, 1]` hi woh "chhota game" hai: 4 log, position 0 (dost 3) se shuru. Uska winner (dost 3) chhote game mein position 0 pe hai, aur original mein `(0 + 2) % 5 = 2` pe, yaani dost 3. Mapping sahi.

Ab formula se, J(m) = (J(m − 1) + 2) % m:

| m | J(m − 1) | J(m) |
|---|---|---|
| 1 | – | 0 (base) |
| 2 | 0 | (0 + 2) % 2 = 0 |
| 3 | 0 | (0 + 2) % 3 = 2 |
| 4 | 2 | (2 + 2) % 4 = 0 |
| 5 | 0 | (0 + 2) % 5 = 2 |

Answer = 2 + 1 = **3**.

#### Java code
```java
class Solution {
    public int findTheWinner(int n, int k) {
        return josephus(n, k) + 1;                 // 0-indexed position -> friend number
    }

    // Contract: 0-indexed winner position among n people when counting starts at position 0.
    private int josephus(int n, int k) {
        if (n == 1) return 0;                      // a single person wins
        return (josephus(n - 1, k) + k) % n;       // map the smaller game's answer back by shifting k
    }
}
```

Iterative, O(1) space:

```java
class Solution {
    public int findTheWinner(int n, int k) {
        int pos = 0;                               // J(1) = 0
        for (int m = 2; m <= n; m++) {
            pos = (pos + k) % m;                   // J(m) = (J(m - 1) + k) % m
        }
        return pos + 1;
    }
}
```

#### Complexity
Time: O(n) — J(1) se J(n) tak ek-ek step. Space: O(n) recursion stack; iterative O(1).

#### Common mistakes
- 1-indexed numbers pe seedha formula lagana: `% n` ka result 0..n−1 aata hai. 0-indexed mein socho aur end mein `+ 1` karo.
- `% (n - 1)` likhna: mapping current game (n log) mein ho rahi hai, toh `% n`.
- Simulation mein `idx = (idx + k) % size` likhna: start wala dost bhi count hota hai, toh `k - 1` aage jaana hai.
- Recursion mein `k` ko bhi chhota karna: k har round mein same rehta hai, sirf n ghatta hai.
:::

::: practice power-of-three
@hint
Power of Two wala hi skeleton. Kaunse n turant reject ho jaate hain, aur kis condition pe n / 3 pe bharosa kar sakte ho?
@approach
Recursive division. `n <= 0` → false (pehle!). `n == 1` → true (3^0). `n % 3 != 0` → false. Warna `isPowerOfThree(n / 3)`. Depth log₃ n ≤ 20.

Follow-up "bina loop/recursion": int mein sabse badi power of 3 hai 3^19 = 1162261467. 3 prime hai, toh iske divisors sirf powers of 3 hain: `n > 0 && 1162261467 % n == 0`. `Math.log(n) / Math.log(3)` mat karna: `Math.log(9) / Math.log(3)` = 2.0000000000000004 aata hai.

Time: O(log n). Space: O(log n) stack (follow-up O(1)).

```java
class Solution {
    public boolean isPowerOfThree(int n) {
        if (n <= 0) return false;
        if (n == 1) return true;
        return n % 3 == 0 && isPowerOfThree(n / 3);
    }
}
```
:::

::: practice count-good-numbers
@hint
Har position independent hai. Even index pe kitne digits allowed hain, odd pe kitne? Aur n 10^15 tak hai, toh exponent ke saath kya karna padega?
@approach
Even indices (0, 2, 4, ...) pe 5 choices (0, 2, 4, 6, 8), odd indices pe 4 choices (primes 2, 3, 5, 7). Even positions `(n + 1) / 2`, odd positions `n / 2`. Answer = 5^((n+1)/2) × 4^(n/2) mod 10^9 + 7.

Exponent 10^15 tak hai, toh **fast power with mod**: `half = power(b, e / 2)`, `sq = half * half % MOD`, odd e pe ek `* b % MOD`. Sab `long` mein, warna `half * half` overflow. Exponent bhi `long` hai (`int` mein 10^15 nahi aata).

Time: O(log n). Space: O(log n) stack.

```java
class Solution {
    private static final long MOD = 1_000_000_007L;

    public int countGoodNumbers(long n) {
        long evenSlots = (n + 1) / 2;    // indices 0, 2, 4, ...: digits 0, 2, 4, 6, 8
        long oddSlots = n / 2;           // indices 1, 3, 5, ...: primes 2, 3, 5, 7
        return (int) (power(5, evenSlots) * power(4, oddSlots) % MOD);
    }

    // Contract: base^exp % MOD for exp >= 0 and 0 <= base < MOD.
    private long power(long base, long exp) {
        if (exp == 0) return 1;
        long half = power(base, exp / 2);
        long sq = half * half % MOD;     // < 1e18 before the mod, fits in a long
        return (exp % 2 == 0) ? sq : sq * base % MOD;
    }
}
```
:::

::: practice different-ways-to-add-parentheses
@hint
Jo operator **sabse aakhir mein** apply hoga, woh expression ko do independent hisson mein tod deta hai. Har operator ko "last operator" maan ke dekho.
@approach
Divide & conquer on split point. Contract: `ways(expr)` = expr ke saare possible values (har tarah ke brackets ke saath). Har operator position i pe: `left = ways(expr[0..i))`, `right = ways(expr(i..])`, aur har `(a, b)` pair pe operator apply karke result mein daalo. Base case: expression mein koi operator nahi, toh woh ek number hai, `[parseInt(expr)]`. Same substring baar baar aata hai, toh `HashMap<String, List<Integer>>` se memoize karo.

Results ki ginti Catalan numbers ki tarah badhti hai (operators ≤ 10 hain, toh chhoti hai). Time roughly O(n × Catalan) ke aas paas, Space memo ke liye usi order ka.

```java
class Solution {
    private final Map<String, List<Integer>> memo = new HashMap<>();

    public List<Integer> diffWaysToCompute(String expression) {
        List<Integer> cached = memo.get(expression);
        if (cached != null) return cached;
        List<Integer> res = new ArrayList<>();
        for (int i = 0; i < expression.length(); i++) {
            char op = expression.charAt(i);
            if (op != '+' && op != '-' && op != '*') continue;
            List<Integer> left = diffWaysToCompute(expression.substring(0, i));   // op is applied LAST
            List<Integer> right = diffWaysToCompute(expression.substring(i + 1));
            for (int a : left) {
                for (int b : right) {
                    res.add(op == '+' ? a + b : op == '-' ? a - b : a * b);
                }
            }
        }
        if (res.isEmpty()) res.add(Integer.parseInt(expression));  // no operator: a plain number
        memo.put(expression, res);
        return res;
    }
}
```
:::

::: practice number-of-steps-to-reduce-a-number-to-zero
@hint
Ek step ke baad bacha hua kaam wahi problem hai, chhote number pe. Contract likho aur base case socho.
@approach
Contract: `steps(num)` = num ko 0 tak laane ke steps. `num == 0` → 0. Even → `1 + steps(num / 2)`, odd → `1 + steps(num - 1)`. Har do steps mein number kam se kam aadha hota hai, toh depth O(log num).

Bit trick (bonus): num > 0 ke liye har 1-bit ek "subtract" step deta hai, aur sabse upar wale bit ko chhod ke har bit ek "divide" step. Answer = (bit length − 1) + (set bits), yaani `31 - Integer.numberOfLeadingZeros(num) + Integer.bitCount(num)`. Check: 14 = `1110` → 3 + 3 = 6 steps.

Time: O(log num). Space: O(log num) stack.

```java
class Solution {
    public int numberOfSteps(int num) {
        if (num == 0) return 0;
        return 1 + numberOfSteps(num % 2 == 0 ? num / 2 : num - 1);
    }
}
```
:::

::: practice power-of-four
@hint
Har power of 4 power of 2 bhi hai, lekin ulta sach nahi (8). Recursion mein kya badlega? Bit trick mein woh ek set bit kahan hona chahiye?
@approach
Recursive: `n <= 0` → false, `n == 1` → true, `n % 4 != 0` → false, warna `isPowerOfFour(n / 4)`. O(log n).

O(1) follow-up: 4^k = 2^(2k), toh exactly ek bit set ho **aur woh even position pe ho** (0, 2, 4, ...). `n > 0 && (n & (n - 1)) == 0 && (n & 0x55555555) != 0`, jahan `0x55555555` = `0101...0101` (saari even positions). Ek aur tareeka: power of 2 hai aur `n % 3 == 1` (4^k mod 3 = 1, jabki 2 × 4^k mod 3 = 2).

Time: O(log n) recursive, O(1) bit trick. Space: O(log n) / O(1).

```java
class Solution {
    public boolean isPowerOfFour(int n) {
        if (n <= 0) return false;
        if (n == 1) return true;
        if (n % 4 != 0) return false;
        return isPowerOfFour(n / 4);
    }
}
```
:::

::: practice elimination-game
@hint
Pehle left-to-right pass ke baad kya bachta hai? Sirf even numbers: 2, 4, ..., yaani n / 2 numbers. Ab agla pass right-to-left hai. Kya ye kisi chhote, **mirror kiye hue** game jaisa nahi hai?
@approach
Contract: `f(n)` = 1..n se shuru, pehla pass left-to-right ho, toh aakhri bacha number. Base: `f(1) = 1`.

Pehle pass ke baad `m = n / 2` numbers bachte hain: 2, 4, ..., 2m, aur ab right-to-left pass hai. Right-to-left game ko ulti list pe left-to-right game ki tarah dekho: positions 1..m pe `f(m)` bharose se lo, ye **right se** position hai. Left se position = `m + 1 - f(m)`. Us position pe value `2 × position` hai. Toh **f(n) = 2 × (n/2 + 1 − f(n/2))**.

Check n = 9: f(1) = 1, f(2) = 2 × (2 − 1) = 2, f(4) = 2 × (3 − 2) = 2, f(9) = 2 × (5 − 2) = 6. Simulation: [1..9] → [2,4,6,8] → [2,6] → [6]. Sahi.

Time: O(log n). Space: O(log n) stack.

```java
class Solution {
    // Contract: last number left from 1..n when the first pass goes left to right.
    public int lastRemaining(int n) {
        if (n == 1) return 1;
        int m = n / 2;                               // survivors: 2, 4, ..., 2m
        return 2 * (m + 1 - lastRemaining(m));       // next pass goes right to left: mirrored game
    }
}
```
:::

::: practice predict-the-winner
@hint
Score ki jagah **score ka difference** socho: "jiski baari hai, woh opponent se kitna aage rahega?" Jo bhi tum uthaate ho, baaki game mein opponent wahi sawaal solve karega.
@approach
Minimax on difference. Contract: `diff(l, r)` = `nums[l..r]` bacha ho toh current player ka (apna total − opponent ka total), dono optimal khelein. Base: `l == r` → `nums[l]`. Recursive: left uthaya toh `nums[l] - diff(l + 1, r)` (ab opponent ki baari, uska fayda humara nuksaan), right uthaya toh `nums[r] - diff(l, r - 1)`; dono ka max. Player 1 jeetta hai agar `diff(0, n - 1) >= 0` (tie bhi player 1 ki jeet hai).

Bina memo O(2^n) (n ≤ 20, chal jaata hai). `(l, r)` states sirf n² hain, toh memo se O(n²). Ye interval DP ka trailer hai.

Time: O(n²) with memo. Space: O(n²) memo + O(n) stack.

```java
class Solution {
    private int[] nums;
    private Integer[][] memo;

    public boolean predictTheWinner(int[] nums) {
        this.nums = nums;
        memo = new Integer[nums.length][nums.length];
        return diff(0, nums.length - 1) >= 0;            // a tie also counts as a win for player 1
    }

    // Contract: (current player's total - opponent's total) on nums[l..r], both playing optimally.
    private int diff(int l, int r) {
        if (l == r) return nums[l];
        if (memo[l][r] != null) return memo[l][r];
        int best = Math.max(nums[l] - diff(l + 1, r), nums[r] - diff(l, r - 1));
        memo[l][r] = best;
        return best;
    }
}
```
:::

::: practice integer-replacement
@hint
Even pe koi choice nahi hai, odd pe do raaste hain. Dono try karo aur minimum lo. Aur `n = Integer.MAX_VALUE` pe `n + 1` ka kya hoga?
@approach
Recursion with choices. Contract: `steps(n)` = n ko 1 tak laane ke minimum operations. `n == 1` → 0. Even → `1 + steps(n / 2)`. Odd → `1 + min(steps(n + 1), steps(n - 1))`. Parameter `long` rakho: `Integer.MAX_VALUE + 1` int mein negative ho jaata hai.

Plain recursion bhi pass ho jaati hai, lekin kuch inputs (jaise 1431655765 = binary `1010...101`) pe ~10^7 calls ban jaati hain. `HashMap<Long, Integer>` memo lagao: har bit-level pe sirf do-teen distinct values aati hain, toh O(log n).

Greedy bonus (O(log n), O(1) space): odd n pe `n == 3` ya `n % 4 == 1` ho toh `n - 1`, warna `n + 1`. Idea: aisa choose karo jisse zyada trailing zeros banein.

Time: O(log n) with memo. Space: O(log n).

```java
class Solution {
    private final Map<Long, Integer> memo = new HashMap<>();

    public int integerReplacement(int n) {
        return steps(n);                          // widen to long: n + 1 overflows for Integer.MAX_VALUE
    }

    // Contract: minimum operations to turn n into 1.
    private int steps(long n) {
        if (n == 1) return 0;
        Integer cached = memo.get(n);
        if (cached != null) return cached;
        int res = (n % 2 == 0)
                ? 1 + steps(n / 2)
                : 1 + Math.min(steps(n + 1), steps(n - 1));
        memo.put(n, res);
        return res;
    }
}
```
:::

::: practice pascals-triangle-ii
@hint
Row r ka har andar wala element row r − 1 ke do padosiyon ka sum hai. Pichhli row pe bharosa karo. Follow-up: sirf ek list se, bina doosri row banaye?
@approach
Recursion on previous row. Contract: `getRow(r)` = Pascal triangle ki row r (0-indexed). Base: r == 0 → `[1]`. Recursive: `prev = getRow(r - 1)`, nayi row = `1`, phir `prev[j - 1] + prev[j]` (j = 1..r−1), phir `1`. Values `int` mein aa jaati hain (row 33 ka max C(33, 16) ≈ 1.17 × 10^9).

O(rowIndex) extra space follow-up: ek hi list rakho. Har nayi row ke liye end mein `1` add karo, phir j ko **right se left** chalao: `row[j] = row[j] + row[j - 1]`. Right se isliye ki `row[j - 1]` abhi tak purani row ka hi value hai; left se chalaoge toh naya value use ho jaayega aur answer galat.

Time: O(rowIndex²). Space: O(rowIndex²) recursive (har level ki list + stack), O(rowIndex) in-place version.

```java
class Solution {
    // Contract: returns row rowIndex (0-indexed) of Pascal's triangle.
    public List<Integer> getRow(int rowIndex) {
        if (rowIndex == 0) return new ArrayList<>(List.of(1));
        List<Integer> prev = getRow(rowIndex - 1);          // trust the previous row
        List<Integer> row = new ArrayList<>();
        row.add(1);
        for (int j = 1; j < rowIndex; j++) row.add(prev.get(j - 1) + prev.get(j));
        row.add(1);
        return row;
    }
}
```
:::

::: practice sum-of-all-subset-xor-totals
@hint
n ≤ 12 hai, toh saare 2^n subsets banana bilkul theek hai. Har element ke liye: lo ya chhodo. Ab tak ka XOR parameter mein le jao.
@approach
Include/exclude recursion, accumulator primitive hai toh undo ki zaroorat nahi. Contract: `dfs(i, xor)` = index i se aage ke elements ke liye saare choices pe, final XOR totals ka sum (jab ab tak ka XOR `xor` hai). Base: `i == n` → ek complete subset, return `xor`. Recursive: `dfs(i + 1, xor ^ nums[i]) + dfs(i + 1, xor)`.

Time: O(2^n). Space: O(n) stack.

Bonus O(n): jo bit kisi bhi element mein set hai, woh exactly aadhe subsets ke XOR mein set hota hai. Toh answer = (saare elements ka OR) × 2^(n−1).

```java
class Solution {
    public int subsetXORSum(int[] nums) {
        return dfs(nums, 0, 0);
    }

    // Contract: sum of XOR totals over all ways to decide nums[i..], given the XOR chosen so far.
    private int dfs(int[] nums, int i, int xor) {
        if (i == nums.length) return xor;            // one complete subset
        return dfs(nums, i + 1, xor ^ nums[i])       // include nums[i]
             + dfs(nums, i + 1, xor);                // exclude nums[i]
    }
}
```
:::

::: quiz
@q Ye function `f(6)` pe kya return karega?
```java nocheck
int f(int n) {
    if (n == 0) return 0;
    return (n % 2) + 10 * f(n / 2);
}
```
@options
- 110
- 11
- 6
- 101
@answer 1
@explain f(6) = 0 + 10·f(3), f(3) = 1 + 10·f(1), f(1) = 1 + 10·f(0) = 1. Toh f(3) = 11 aur f(6) = 110. Ye function n ka binary "decimal digits" mein bana deta hai: last bit units place pe aata hai, aur baaki bits recursion upar shift karta hai.
:::

::: quiz
@q `p(3)` kya print karega?
```java nocheck
void p(int n) {
    if (n == 0) return;
    System.out.print(n + " ");
    p(n - 1);
    System.out.print(n + " ");
}
```
@options
- 3 2 1 1 2 3
- 3 2 1 3 2 1
- 1 2 3 3 2 1
- 3 3 2 2 1 1
@answer 1
@explain Pehla print winding pe hota hai (3, 2, 1, neeche jaate hue), doosra unwinding pe (frames ulte order mein resume hote hain: pehle 1 wala, phir 2, phir 3). Head aur tail dono kaam ek hi function mein.
:::

::: quiz
@q Ye `power` function ki time complexity kya hai?
```java nocheck
long power(long x, int n) {
    if (n == 0) return 1;
    if (n % 2 == 0) return power(x, n / 2) * power(x, n / 2);
    return x * power(x, n - 1);
}
```
@options
- O(log n)
- O(n)
- O(n log n)
- O(2^n)
@answer 2
@explain Even n pe do calls, dono n / 2 pe: T(n) = 2T(n/2) + O(1). Recursion tree mein levels pe 1, 2, 4, ..., n calls, total ~2n, toh O(n). Odd step bas ek extra level jodta hai. `half` ko ek baar nikaal ke reuse karo toh O(log n) ho jaata hai.
:::

::: quiz
@q Is function ki time aur space complexity kya hai?
```java nocheck
int g(int n) {
    if (n <= 1) return 1;
    return g(n - 1) + g(n - 1) + g(n - 1);
}
```
@options
- Time O(3^n), Space O(3^n)
- Time O(3^n), Space O(n)
- Time O(n), Space O(n)
- Time O(n³), Space O(n)
@answer 2
@explain Har call teen calls banati hai aur depth n hai, toh ~3^n calls. Lekin stack pe ek waqt mein sirf ek root-to-leaf path hota hai (ek `g(n - 1)` poora khatam hoke pop hota hai, tab agla shuru), toh space = depth = O(n).
:::

::: quiz
@q `f(4)` call karne pe kya hoga?
```java nocheck
int f(int n) {
    if (n == 1) return 1;
    return n * f(n - 2);
}
```
@options
- 8 return hoga
- 4 return hoga
- 0 return hoga
- `StackOverflowError`
@answer 4
@explain 4 → 2 → 0 → −2 → ... Even n kabhi 1 pe nahi pahunchta, base case skip ho jaata hai aur recursion negative numbers mein chalta rehta hai. Step 2 ka ho toh base case range banao: `if (n <= 1) return 1;`.
:::

::: quiz
@q `sum(3)` ka result kya hai?
```java nocheck
int sum(int n) {
    if (n == 0) return 0;
    return n + sum(n--);
}
```
@options
- 6
- 5
- `StackOverflowError`
- 3
@answer 3
@explain `n--` post-decrement hai: expression ki value purana `n` hai, decrement baad mein hota hai. Toh `sum(n--)` asal mein `sum(3)` ko hi phir call karta hai, aur ye kabhi nahi rukta. Recursive call mein hamesha `n - 1` likho.
:::

::: quiz
@q Ye tail-recursive method `sumTo(10_000_000, 0)` ke saath default JVM settings pe chalaya. Kya hoga?
```java nocheck
long sumTo(long n, long acc) {
    if (n == 0) return acc;
    return sumTo(n - 1, acc + n);
}
```
@options
- Sahi answer, kyunki tail call optimise hokar loop ban jaata hai
- Almost pakka `StackOverflowError`, kyunki Java tail calls optimise nahi karta
- Compile error, Java tail recursion allow nahi karta
- `OutOfMemoryError`, kyunki heap bhar jaayega
@answer 2
@explain `javac` aur JVM dono tail-call optimisation nahi karte, toh har call naya frame banata hai. 10^7 depth default stack (~512KB–1MB) mein kabhi nahi aati. Fix: isse seedha loop mein badal do (tail recursion ka yahi fayda hai), ya explicit stack. Stack frames thread stack pe hain, heap pe nahi, isliye error `StackOverflowError` hai.
:::

::: quiz
@q `nums = [1, 2]` pe ye code chalne ke baad `res` mein kya hoga?
```java nocheck
void gen(int[] nums, int i, List<Integer> path, List<List<Integer>> res) {
    if (i == nums.length) { res.add(path); return; }
    path.add(nums[i]);
    gen(nums, i + 1, path, res);
    path.remove(path.size() - 1);
    gen(nums, i + 1, path, res);
}
```
@options
- [[1, 2], [1], [2], []]
- [[], [], [], []]
- [[1, 2]]
- `ConcurrentModificationException`
@answer 2
@explain `res.add(path)` copy nahi, **wahi ek list ka reference** daalta hai. Chaar baar same object add hua, aur undo steps ke baad end mein woh list khaali hai, toh chaaron entries `[]` dikhengi. Fix: `res.add(new ArrayList<>(path))`.
:::

::: quiz
@q Recurrence T(n) = 2T(n/2) + O(1) (jaise "array ka max, do halves mein tod ke") ki time complexity kya hai?
@options
- O(log n)
- O(n)
- O(n log n)
- O(n²)
@answer 2
@explain Levels pe calls 1, 2, 4, ..., n hain aur har call O(1) kaam karti hai. Total ≈ 2n, toh O(n). Log n factor tab aata jab har level pe O(n) kaam hota (jaise merge sort ka 2T(n/2) + O(n)).
:::

::: quiz
@q `int n = Integer.MIN_VALUE; n = -n;` ke baad `n` ki value kya hogi?
@options
- 2147483648
- 2147483647
- −2147483648 (overflow, value wahi rehti hai)
- 0
@answer 3
@explain `int` ki range −2147483648 se 2147483647 hai, toh +2147483648 represent hi nahi ho sakta. Negation overflow karke wapas −2147483648 deta hai (`Math.abs` bhi yahi karta hai). Pow(x, n) jaise questions mein isiliye pehle `long N = n;` karke phir negate karte hain.
:::

::: drill w-rec-subseq-sum-k
@problem
Positive integers ka array `arr` aur ek target `k` diya hai. **Subsequence** matlab kuch elements chuno (order wahi rehta hai, beech ke chhod sakte ho). Teen kaam karo:
1. Saare subsequences print karo jinka sum `k` hai.
2. Sirf **pehla** aisa subsequence print karo (milte hi ruk jao), na mile toh `none`.
3. Aise subsequences ki **ginti** return karo.

| arr, k | All | One | Count |
|---|---|---|---|
| [1, 2, 1], 2 | [1, 1] and [2] | [1, 1] | 2 |
| [5, 2, 3, 1], 5 | [5] and [2, 3] | [5] | 2 |
| [4, 6], 3 | (koi nahi) | none | 0 |
@hint
Har index pe do choice: element lo (pick) ya mat lo (not pick). "Print one" ke liye function `boolean` return kare, `true` mila toh aage call mat karo. "Count" ke liye function `int` return kare: left count + right count.
@solution
Teeno ek hi recursion tree hai, sirf return type badalta hai. Base case: `i == n` pe dekho ki `sum == k` hai ya nahi. Pick karte waqt element list mein daalo, call karo, phir **remove karo** (backtrack), tabhi not-pick wali branch ko saaf list milti hai. Print-one mein jaise hi koi branch `true` de, turant `true` return karo. Trap: positive numbers hain toh `sum > k` pe branch kaat sakte ho, lekin negative numbers wale array mein yeh pruning galat hai.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static void printAll(int[] arr, int i, List<Integer> cur, int sum, int k) {
        if (i == arr.length) {
            if (sum == k) System.out.println(cur);
            return;
        }
        cur.add(arr[i]);                        // pick
        printAll(arr, i + 1, cur, sum + arr[i], k);
        cur.remove(cur.size() - 1);             // undo the pick
        printAll(arr, i + 1, cur, sum, k);      // not pick
    }

    static boolean printOne(int[] arr, int i, List<Integer> cur, int sum, int k) {
        if (i == arr.length) {
            if (sum == k) {
                System.out.println("One: " + cur);
                return true;
            }
            return false;
        }
        cur.add(arr[i]);
        if (printOne(arr, i + 1, cur, sum + arr[i], k)) return true; // found: stop everything
        cur.remove(cur.size() - 1);
        return printOne(arr, i + 1, cur, sum, k);
    }

    static int count(int[] arr, int i, int sum, int k) {
        if (i == arr.length) return sum == k ? 1 : 0;
        return count(arr, i + 1, sum + arr[i], k)  // pick
             + count(arr, i + 1, sum, k);          // not pick
    }

    static void solve(int[] arr, int k) {
        System.out.println("All:");
        printAll(arr, 0, new ArrayList<>(), 0, k);
        if (!printOne(arr, 0, new ArrayList<>(), 0, k)) System.out.println("One: none");
        System.out.println("Count: " + count(arr, 0, 0, k));
    }

    public static void main(String[] args) {
        solve(new int[]{1, 2, 1}, 2);
        solve(new int[]{5, 2, 3, 1}, 5);
        solve(new int[]{4, 6}, 3);
    }
}
```

```output
All:
[1, 1]
[2]
One: [1, 1]
Count: 2
All:
[5]
[2, 3]
One: [5]
Count: 2
All:
One: none
Count: 0
```

Time: O(2^n × n) print ke liye (har subsequence print karna O(n)), count ke liye O(2^n). Space: O(n) — recursion depth aur current list.
:::

::: drill w-rec-binary-strings
@problem
Ek number `n` diya hai. Length `n` ki saari binary strings (sirf `0` aur `1`) print karo jinmein **do 1 lagatar na aayein**. Strings increasing (lexicographic) order mein, ek line mein space se alag.

| n | Output |
|---|---|
| 1 | 0 1 |
| 2 | 00 01 10 |
| 3 | 000 001 010 100 101 |
@hint
String character by character banao. `0` hamesha laga sakte ho. `1` sirf tab jab pichla character `1` nahi hai. Pehle `0` wali branch, phir `1` wali, toh order apne aap sorted aayega.
@solution
Recursion `build(n, current)`: length `n` ho gayi toh answer mein daalo. Warna `0` append karke call, aur agar last char `1` nahi hai toh `1` append karke call. Har level pe naya `String` banta hai (`current + '0'`), toh backtracking ki zarurat nahi. Trap: pehle `1` try kiya toh order ulta ho jaayega. Fun fact: count Fibonacci jaisa badhta hai (n = 1, 2, 3 pe 2, 3, 5).

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static void build(int n, String current, List<String> out) {
        if (current.length() == n) {
            out.add(current);
            return;
        }
        build(n, current + "0", out);                      // 0 is always allowed
        if (current.isEmpty() || current.charAt(current.length() - 1) != '1') {
            build(n, current + "1", out);                  // 1 only if the previous char is not 1
        }
    }

    static String noConsecutiveOnes(int n) {
        List<String> out = new ArrayList<>();
        build(n, "", out);
        return String.join(" ", out);
    }

    public static void main(String[] args) {
        System.out.println(noConsecutiveOnes(1));
        System.out.println(noConsecutiveOnes(2));
        System.out.println(noConsecutiveOnes(3));
    }
}
```

```output
0 1
00 01 10
000 001 010 100 101
```

Time: O(F(n) × n) — F(n) ≈ Fibonacci-many strings, har ek banane mein O(n). Space: O(n) recursion depth (output alag).
:::

::: drill w-rec-grid-paths
@problem
`r × c` grid hai. Tum top-left cell `(0, 0)` pe ho aur bottom-right cell `(r-1, c-1)` tak jaana hai. Har step mein sirf **right** ya **down** ja sakte ho. Kitne alag raaste hain? Recursion se nikalo.

| r, c | Output |
|---|---|
| 2, 2 | 2 |
| 3, 3 | 6 |
| 3, 7 | 28 |
| 1, 5 | 1 |
@hint
Cell `(i, j)` tak pahunchne ka aakhri step ya upar se aaya ya left se. Toh `ways(i, j) = ways(i-1, j) + ways(i, j-1)`. Pehli row ya pehle column mein sirf ek raasta hai.
@solution
Destination se peeche socho: `paths(i, j)` = `(0, 0)` se `(i, j)` tak ke raaste. Base case: `i == 0 || j == 0` → 1 (seedhi line). Recursive case: upar wale aur left wale cell ke raaston ka jod. Trap: base case mein sirf `(0, 0)` lena aur index ko negative jaane dena; ya toh negative check karo ya row/column 0 ko base banao. Yeh recursion same cells baar baar solve karti hai (exponential); DP topic mein isi ko memo se O(r × c) karenge.

```java run
public class Main {
    static long paths(int i, int j) {
        if (i == 0 || j == 0) return 1;           // first row or first column: one straight path
        return paths(i - 1, j) + paths(i, j - 1);  // came from above + came from the left
    }

    static long gridPaths(int r, int c) {
        return paths(r - 1, c - 1);
    }

    public static void main(String[] args) {
        System.out.println(gridPaths(2, 2));
        System.out.println(gridPaths(3, 3));
        System.out.println(gridPaths(3, 7));
        System.out.println(gridPaths(1, 5));
    }
}
```

```output
2
6
28
1
```

Time: O(2^(r+c)) — har call do calls banati hai (memo ke bina). Space: O(r + c) — recursion depth.
:::

::: drill w-rec-gcd
@problem
Do non-negative integers `a` aur `b` diye hain (dono 0 nahi). Unka GCD (sabse bada common divisor) **recursion** se nikalo.

| a, b | Output |
|---|---|
| 48, 18 | 6 |
| 17, 5 | 1 |
| 0, 7 | 7 |
| 12, 0 | 12 |
@hint
Euclid: `gcd(a, b) = gcd(b, a % b)`. Jab `b` zero ho jaaye, `a` hi answer hai.
@solution
Jo number `a` aur `b` dono ko divide karta hai, woh `a % b` ko bhi divide karega, isliye problem chhoti hoti jaati hai: `gcd(48, 18) → gcd(18, 12) → gcd(12, 6) → gcd(6, 0) = 6`. Base case `b == 0`. Trap: base case `a == 0` likhna aur `gcd(12, 0)` pe `12 % 0` se `ArithmeticException`. `a < b` ho toh pehli call khud swap kar deti hai (`gcd(5, 17) → gcd(17, 5)`), alag se handle nahi karna.

```java run
public class Main {
    static int gcd(int a, int b) {
        if (b == 0) return a;     // gcd(a, 0) = a
        return gcd(b, a % b);     // same divisors, smaller numbers
    }

    public static void main(String[] args) {
        System.out.println(gcd(48, 18));
        System.out.println(gcd(17, 5));
        System.out.println(gcd(0, 7));
        System.out.println(gcd(12, 0));
    }
}
```

```output
6
1
7
12
```

Time: O(log(min(a, b))) — har do steps mein numbers kam se kam aadhe hote hain. Space: O(log(min(a, b))) — recursion depth.
:::

::: tutorial c-print-subsequences
#### Problem (apne words mein)
Ek array `arr` diya hai (n elements). Uske **saare subsequences** print karo. Subsequence matlab kuch elements chuno, unka relative order same rahe (contiguous hona zaroori nahi). Empty subsequence bhi count hota hai. Total `2^n` honge.

Example: `[3, 1, 2]` → `[3, 1, 2]`, `[3, 1]`, `[3, 2]`, `[3]`, `[1, 2]`, `[1]`, `[2]`, `[]` (8 = 2^3).

#### Brute force
Har subsequence ek n-bit number ki tarah hai: bit `j` set hai toh `arr[j]` lo. `mask = 0` se `2^n - 1` tak loop chalao aur har mask ke set bits ke elements print karo. O(2^n × n). Kaam karta hai (Bit Manipulation topic mein yahi power set hai), lekin interview mein recursion wala version expected hai, kyunki aage yahi template Subsets, Combination Sum, Knapsack sab mein lagta hai.

#### Optimal intuition
Pattern: **Pick / not pick**. Index `i` pe khade ho. Do raaste:
1. `arr[i]` ko current list mein daalo (pick), `i + 1` pe jao.
2. `arr[i]` ko chhodo (not pick), `i + 1` pe jao.

`i == n` matlab saare elements pe decision ho gaya, current list ek complete subsequence hai, print karo. Pick ke baad wapas aate waqt element **remove** karo (backtrack), taaki not-pick branch ko list pehle jaisi mile. Har element pe 2 choice, n elements → `2^n` leaves, yahi saare subsequences hain. Exponential se better possible hi nahi, kyunki output hi `2^n` hai.

#### Dry run
`arr = [3, 1, 2]`. `f(i, list)`, P = pick, N = not pick. Pick branch pehle chalti hai, isliye print order yeh hai:

| Path (decision on 3, 1, 2) | List at i = 3 | Printed # |
|---|---|---|
| P P P | [3, 1, 2] | 1 |
| P P N | [3, 1] | 2 |
| P N P | [3, 2] | 3 |
| P N N | [3] | 4 |
| N P P | [1, 2] | 5 |
| N P N | [1] | 6 |
| N N P | [2] | 7 |
| N N N | [] | 8 |

Recursion tree ka pehla hissa: `f(0, [])` → pick 3 → `f(1, [3])` → pick 1 → `f(2, [3, 1])` → pick 2 → `f(3, [3, 1, 2])` print → remove 2 → not pick → `f(3, [3, 1])` print → wapas `f(1, [3])`, remove 1 → not pick → `f(2, [3])` ... aur aise hi.

#### Java code
```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static void printSubsequences(int[] arr, int i, List<Integer> cur) {
        if (i == arr.length) {               // a decision has been made for every element
            System.out.println(cur);
            return;
        }
        cur.add(arr[i]);                     // pick arr[i]
        printSubsequences(arr, i + 1, cur);
        cur.remove(cur.size() - 1);          // backtrack: undo the pick
        printSubsequences(arr, i + 1, cur);  // not pick arr[i]
    }

    public static void main(String[] args) {
        printSubsequences(new int[]{3, 1, 2}, 0, new ArrayList<>());
    }
}
```

```output
[3, 1, 2]
[3, 1]
[3, 2]
[3]
[1, 2]
[1]
[2]
[]
```

#### Complexity
Time: O(2^n × n) — 2^n leaves, har leaf pe list print karna O(n). Space: O(n) — recursion depth n aur current list (output count nahi kiya).

#### Common mistakes
- Backtrack (`remove`) bhoolna. Not-pick branch mein bhi picked element reh jaata hai aur output kachra ho jaata hai.
- `cur.remove(arr[i])` likhna. `List<Integer>` pe int argument **index** samjha jaata hai, galat element hatega ya exception; `cur.remove(cur.size() - 1)` likho.
- Leaf pe list ka reference result mein daal dena (`res.add(cur)`). Baad mein list badalti rahegi; copy daalo: `res.add(new ArrayList<>(cur))`.
- Subsequence aur subarray mix karna. Subarray contiguous hota hai (n(n+1)/2 hote hain), subsequence nahi (2^n).
:::

::: tutorial c-tower-of-hanoi
#### Problem (apne words mein)
Teen rods hain: A (source), B (helper), C (destination). Rod A pe `n` disks hain, neeche sabse badi, upar sabse chhoti. Saari disks C pe le jaani hain. Rules: ek baar mein ek hi disk move, sirf kisi rod ki sabse upar wali disk utha sakte ho, aur **badi disk kabhi chhoti disk ke upar nahi** rakh sakte. Saare moves print karo aur total moves batao.

Example: `n = 2` → `Move disk 1 from A to B`, `Move disk 2 from A to C`, `Move disk 1 from B to C` → 3 moves.

#### Brute force
Har state pe saare legal moves try karo (BFS/DFS over states) jab tak saari disks C pe na aa jaayein. States `3^n` hain, aur code bahut complex. Simulation se socho toh n = 3 ke baad hi haath se track karna mushkil hai.

#### Optimal intuition
Pattern: **Leap of faith (chhote sub-problem pe bharosa)**. Sabse badi disk `n` ko A se C le jaana hai. Uske liye A pe uske upar ki `n - 1` disks hatni chahiye aur C khaali hona chahiye. Toh:
1. Upar ki `n - 1` disks A se **B** pe le jao (C ko helper banake). Yeh wahi problem hai, chhoti.
2. Disk `n` ko A se C pe move karo.
3. `n - 1` disks B se **C** pe le jao (A ko helper banake).

Base case: `n == 0`, kuch nahi karna. Recurrence: `T(n) = 2T(n - 1) + 1`, `T(0) = 0` → `T(n) = 2^n - 1` moves. Aur yeh minimum hai: disk `n` move hone se pehle aur baad mein dono baar poora `n - 1` ka tower shift karna hi padega.

#### Dry run
`hanoi(3, A, C, B)` (n, from, to, via):

| Call | What happens | Move printed |
|---|---|---|
| hanoi(2, A, B, C) | hanoi(1, A, C, B) | 1: disk 1 A → C |
| hanoi(2, A, B, C) | move disk 2 | 2: disk 2 A → B |
| hanoi(2, A, B, C) | hanoi(1, C, B, A) | 3: disk 1 C → B |
| hanoi(3, A, C, B) | move disk 3 | 4: disk 3 A → C |
| hanoi(2, B, C, A) | hanoi(1, B, A, C) | 5: disk 1 B → A |
| hanoi(2, B, C, A) | move disk 2 | 6: disk 2 B → C |
| hanoi(2, B, C, A) | hanoi(1, A, C, B) | 7: disk 1 A → C |

7 moves = 2^3 - 1.

#### Java code
```java run
public class Main {
    static int moves = 0;

    // Move n disks from rod 'from' to rod 'to', using rod 'via' as the helper.
    static void hanoi(int n, char from, char to, char via) {
        if (n == 0) return;
        hanoi(n - 1, from, via, to);   // clear the way: n-1 disks go to the helper
        System.out.println("Move disk " + n + " from " + from + " to " + to);
        moves++;
        hanoi(n - 1, via, to, from);   // bring the n-1 disks on top of disk n
    }

    // Number of moves without printing: T(n) = 2T(n-1) + 1 = 2^n - 1
    static long countMoves(int n) {
        if (n == 0) return 0;
        return 2 * countMoves(n - 1) + 1;
    }

    public static void main(String[] args) {
        hanoi(3, 'A', 'C', 'B');
        System.out.println("Total moves: " + moves);
        System.out.println("Moves needed for n = 10: " + countMoves(10));
    }
}
```

```output
Move disk 1 from A to C
Move disk 2 from A to B
Move disk 1 from C to B
Move disk 3 from A to C
Move disk 1 from B to A
Move disk 2 from B to C
Move disk 1 from A to C
Total moves: 7
Moves needed for n = 10: 1023
```

#### Complexity
Time: O(2^n) — exactly 2^n - 1 moves print hote hain. Space: O(n) — recursion depth n.

#### Common mistakes
- Pehli recursive call mein rods ka order galat: `n - 1` disks ko **via** pe bhejna hai (`hanoi(n-1, from, via, to)`), seedha `to` pe nahi.
- Simulation ke chakkar mein padna. Recursion ko trust karo: "n - 1 disks shift ho jaayengi", bas teen steps sahi likho.
- Base case `n == 1` likhke uske andar move print karna bhi theek hai, lekin phir `n == 0` input pe infinite recursion. `n == 0` base case sabse safe hai.
- Moves ki ginti ko `int` mein rakhna bade n ke liye: n = 40 pe 2^40 - 1 int mein nahi aata, `long` lo.
:::
