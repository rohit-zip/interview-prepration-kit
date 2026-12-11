# Stack & Queue

Linked List tak tumne data store karna aur traverse karna seekha. Stack aur Queue ka sawaal alag hai: **agla element kaunsa nikalega?** Dono "restricted" structures hain: saare operations sirf ends pe hote hain. Yahi restriction inki taakat hai, kyunki order structure khud sambhaal leta hai.

Interview mein ye topic do level pe aata hai:

- **Seedhe sawaal**: brackets match karo, expression evaluate karo, min stack design karo, queue ko stacks se banao. Ye easy-medium hain, lekin Java API ki chhoti galtiyon (empty stack pe `pop()`, `Integer` ko `==` se compare karna) se yahin log fail hote hain.
- **Monotonic stack / deque**: "next greater element", "largest rectangle in histogram", "sliding window maximum". Pattern pehchaan mein aaya toh O(n²) brute force seedha O(n). FAANG ke medium/hard mein ye baar baar aata hai.

Is topic ka mantra:

> **Stack tab lo jab kaam "sabse recent pending cheez" se ho. Queue tab lo jab "jo pehle aaya, woh pehle jaaye". Aur monotonic stack tab, jab har element ko apne "agle bade ya chhote" ka intezaar ho.**

## LIFO vs FIFO: do order, do duniya

**Stack = LIFO** (Last In, First Out). Shaadi mein plates ka dher socho: jo plate sabse baad mein upar rakhi, wahi sabse pehle uthegi. Teen operations: `push` (upar rakho), `pop` (upar se hatao), `peek` (upar dekho, hatao mat). Teeno O(1).

**Queue = FIFO** (First In, First Out). Railway ticket counter ki line: jo pehle aaya, uska kaam pehle. `offer` (peeche jodo), `poll` (aage se nikalo), `peek` (aage dekho). Ye bhi O(1).

Real duniya mein dono har jagah hain:

| Jagah | Structure | Kyun |
|---|---|---|
| Editor ka Undo (Ctrl+Z) | Stack | Sabse recent change sabse pehle undo hota hai |
| Browser ka Back button | Stack | Last visited page pe wapas |
| JVM call stack | Stack | Jo method sabse baad mein call hua, woh sabse pehle return karta hai ([Recursion](#/topic/dsa-08) mein dekha) |
| IDE mein bracket matching | Stack | Jo bracket sabse baad mein khula, woh sabse pehle band hona chahiye |
| BFS (tree level order, graph shortest path) | Queue | Paas wale nodes pehle, door wale baad mein |
| `ThreadPoolExecutor` ka work queue, Kafka partition, printer | Queue | Fairness: pehle aaya task pehle chale |
| Rate limiter: "last 3 second ke requests" | Queue | Purane timestamps aage se nikalte jaate hain |

Ek line ki pehchaan: **stack "reverse order" aur "nesting" ka structure hai, queue "arrival order" ka.** Jab kuch ulta process karna ho (undo, andar se bahar, reverse), stack socho. Jab arrival order bachana ho (level by level, time window, round robin), queue socho.

Teesra bhai hai **Deque** (double-ended queue, "deck" bolte hain): dono ends pe add/remove O(1). Ye stack aur queue dono ka superset hai, aur monotonic deque isi pe banta hai.

## Java mein kya use karein: `ArrayDeque`, bas

Stack ho ya queue, Java mein ek hi class lo: **`ArrayDeque`**. Type `Deque` interface rakho:

```java
class Setup {
    void demo() {
        Deque<Integer> stack = new ArrayDeque<>();   // push / pop / peek
        Queue<Integer> queue = new ArrayDeque<>();   // offer / poll / peek
        Deque<Integer> dq = new ArrayDeque<>();      // both ends: offerFirst/Last, pollFirst/Last, peekFirst/Last
    }
}
```

| Kaam | Stack style | Queue style | Khaali hone pe |
|---|---|---|---|
| Daalo | `push(x)` | `offer(x)` | – |
| Nikalo | `pop()` | `poll()` | `pop()` → `NoSuchElementException`, `poll()` → `null` |
| Dekho | `peek()` | `peek()` | `null` |
| Size / khaali? | `size()`, `isEmpty()` | same | – |

Ek trap yahin chhupa hai. `push` = `addFirst`, `pop` = `removeFirst`, `peek` = `peekFirst`, lekin `offer` = `addLast` aur `poll` = `pollFirst`. Matlab stack ka top aur queue ka head dono "front" hain, aur ek hi object pe `push` aur `offer` mix karoge toh order gadbad. **Ek object, ek style.** Deque chahiye toh explicit `First`/`Last` wale methods likho.

Doosri baat: **`ArrayDeque` mein `null` allowed nahi**, `push(null)` turant `NullPointerException`. Kyunki `poll()`/`peek()` `null` return karke "khaali hai" batate hain; `null` element bhi ho sakta toh matlab ambiguous ho jaata.

### `Stack` class kyun nahi?

- `Stack extends Vector`, aur Vector ka har method `synchronized` hai. Single-threaded DSA code mein bhi har push/pop pe lock ka overhead.
- Vector se `get(i)`, `add(i, x)`, `remove(i)` bhi inherit hote hain: koi bhi stack ke beech mein ghus sakta hai.
- Java ka Javadoc khud bolta hai ki LIFO ke liye `Deque` use karo, `Stack` legacy hai.

### `LinkedList` kyun nahi?

`LinkedList` bhi `Deque` implement karta hai, lekin har element ke liye ek alag Node object banta hai: memory zyada, aur heap mein bikhre nodes CPU cache ka fayda nahi lene dete. `ArrayDeque` andar se ek contiguous circular array hai, cache-friendly aur practically kaafi tez. DSA mein `LinkedList` lene ki koi wajah nahi.

::: tip
`Deque<Integer>` har `int` ko `Integer` mein box karta hai. Hot loops mein speed chahiye toh plain array ko stack banao: `int[] st = new int[n]; int top = -1;` push = `st[++top] = x`, pop = `st[top--]`, peek = `st[top]`, empty = `top == -1`. Strings ke liye `StringBuilder` khud ek stack hai: `append` = push, `setLength(len - 1)` = pop, `charAt(len - 1)` = peek, aur answer already sahi order mein milta hai.
:::

::: interview
Code likhte hue ek line bol do: "Main `ArrayDeque` use kar raha hoon, `Stack` legacy hai, Vector extend karta hai aur synchronized hai." Interviewer ko turant dikhta hai ki tum Java andar tak jaante ho. Aur `PriorityQueue` naam se queue hai lekin FIFO nahi hai, woh heap hai ([Heap](#/topic/dsa-14) topic mein aayega).
:::

## Matching aur nesting: stack mein woh rakho jo abhi "khula" hai

Stack questions ka sabse important mental model:

> **Stack mein woh cheezein hain jo shuru ho chuki hain lekin abhi khatam nahi hui.**

Opener aaya → push. Closer aaya → woh sirf **sabse recent khule** opener ko band kar sakta hai, toh top se match karo aur pop. "Sabse recent" kyun? Kyunki nesting mein andar wala pehle band hota hai: `{ [ ( ) ] }` mein `(` sabse baad mein khula aur sabse pehle band hua. Ye exactly LIFO hai. `( [ ) ]` invalid hai kyunki `)` tab aaya jab top pe `[` khula baitha tha.

Bracket string teen tarah fail hoti hai, aur teeno ka check alag hai:

1. Closer aaya aur stack khaali hai (band karne ko kuch khula hi nahi).
2. Closer aaya aur top pe galat type ka opener hai.
3. String khatam ho gayi aur stack mein abhi bhi openers bache hain.

Isi model ke variations:

- **Sirf ek type ka bracket**: stack ki zaroorat nahi, ek `balance` counter kaafi hai (`(` pe +1, `)` pe −1, kabhi negative na ho, end mein 0). Stack sirf "kaunsa type khula hai" yaad rakhta tha; ek type ho toh sirf ginti bachti hai.
- **Position chahiye** (kaunse brackets hatane hain, sabse lamba valid substring kitna lamba hai): character ki jagah uska **index** push karo.
- **Context push karo**: `3[a2[c]]` jaise nested encoding mein `[` aate hi "ab tak bana string aur repeat count" push karo, aur `]` pe pop karke jodo. Ye recursion ka manual version hai: `[` = function call (naya context), `]` = return (result bahar wale context mein jodo).

### Cancel-pairs family

Ek aur family jo stack se hi banti hai: **stack mein ab tak ke "survivors" rakho**. Naya element top ke saath cancel hota hai toh pop, warna push. Adjacent duplicates hatana (`"abbaca"` → `"ca"`), `"aA"` jaise pairs hatana, `*` se pichhla character mitaana, asteroids ka takraana, sab isi shape ke hain. Kyun stack? Kyunki ek pair cancel hone ke baad naye padosi ban jaate hain (`"abba"` mein `bb` hate toh `a` aur `a` padosi), aur woh padosi exactly stack ka naya top hai.

## Expression evaluation

### Postfix (RPN): stack ka sabse seedha use

Infix `(3 + 4) * 2` ka postfix (Reverse Polish Notation) hai `3 4 + 2 *`. Postfix mein brackets aur precedence ki zaroorat nahi: operator apne operands ke **baad** aata hai, aur uske operands hamesha "sabse recent do pending values" hote hain. Rule:

- Number → push.
- Operator → pehla pop = **right** operand `b`, doosra pop = **left** operand `a`, phir `a op b` push.
- End mein stack mein ek hi value bachti hai: answer.

`+` aur `*` mein order se farak nahi padta, lekin `-` aur `/` mein padta hai. `5 2 -` ka matlab 5 − 2 hai, 2 − 5 nahi.

### Infix with precedence: `+ -` vs `* /`

`3 + 5 * 2 - 8 / 4` jaisi expression (brackets nahi) ka trick: har number ko **uske pehle wale operator** ke saath dekho.

- Pehle `+` → number push karo.
- Pehle `-` → `-number` push karo.
- Pehle `*` ya `/` → top pop karo, number ke saath combine karo, result push karo.

End mein stack ka sum hi answer. Stack asal mein **terms ki list** hai jo end mein judegi: `*` aur `/` ka precedence zyada hai toh woh turant pichhle term mein jud jaate hain, jabki `+`/`-` naya term shuru karte hain. Java ka `/` zero ki taraf truncate karta hai (`-7 / 2 == -3`), jo yahan chahiye.

Full general case (precedence + brackets) ke liye **shunting-yard** algorithm hai (numbers aur operators ke do stacks). Interview mein rare hai, naam pata hona kaafi hai.

### Signs aur brackets (sirf `+ -`)

`1 - (2 - (3 + 4))` mein running `result` aur current `sign` rakho. `(` aaya → bahar ka `result` aur bracket ke pehle wala `sign` push karo, andar fresh start. `)` aaya → `result = pushedResult + pushedSign × result`. Wahi "context push karo" wala model jo decode string mein tha.

## Design-style: stack aur queue ko naya kaam sikhana

### Min stack: har level pe snapshot

Stack pe `getMin()` bhi O(1) chahiye. Ek `min` variable se kaam nahi chalega: `pop` ne min hi nikaal diya toh naya min kaun? Insight: **jab tak koi element stack mein hai, uske neeche ka hissa nahi badalta.** Toh har element ke saath "iska aur iske neeche sabka min" ka snapshot rakh lo; pop karte hi pichhla snapshot top pe aa jaata hai. Max stack, undo wala state, sab isi "har level pe aggregate ka snapshot" idea se bante hain. Details tutorial mein.

### Queue using two stacks: amortised O(1)

Do stacks: `in` aur `out`. Push hamesha `in` pe. Pop/peek hamesha `out` se, aur **sirf tab jab `out` khaali ho**, `in` ka saara maal pop karke `out` mein push kar do. Ulta karne se order reverse hota hai, aur LIFO ka LIFO = FIFO. `in` ke top pe sabse naya element tha, transfer ke baad `out` ke top pe sabse purana.

Ek akela pop worst case mein O(n) hai (jab transfer hota hai). Phir bhi ise O(1) kyun bolte hain? **Har element ki zindagi dekho:** `in` mein push, transfer (ek pop + ek push), aur `out` se pop. Total 4 operations, aur element kabhi `out` se wapas `in` mein nahi jaata, toh do baar transfer ho hi nahi sakta. Toh n operations ka total kaam ≤ 4n: **har operation average O(1), kisi bhi sequence pe guaranteed**. Isi ko **amortised O(1)** kehte hain. Ye "average case" (random input) nahi hai, worst-case sequence ka average hai. `ArrayList.add` bhi isi wajah se amortised O(1) hai.

Galti jo amortisation tod deti hai: har push ya peek pe saara maal `in` → `out` → `in` ghumana. Tab har op O(n) hai.

### Circular queue (ring buffer)

Fixed size `k` ka array, `head` index aur `size` count. Naya element `(head + size) % k` pe jaata hai, rear `(head + size - 1) % k` pe hai, aur dequeue pe `head = (head + 1) % k`. Modulo array ke end ko shuru se jod deta hai, toh khaali hui jagah reuse hoti hai. Sirf `head` aur `tail` rakhoge toh "full" aur "empty" dono mein `head == tail` hota hai; alag `size` ye confusion khatam karta hai. `ArrayDeque` aur `ArrayBlockingQueue` andar se yahi ring buffer hain.

## Monotonic stack: jab har element ko apne "agle bade" ka intezaar ho

Problem: har index `i` ke liye right side mein pehla element batao jo `nums[i]` se bada ho (**Next Greater Element**). Brute force: har `i` se right scan karo. Decreasing array pe har scan end tak jaata hai, toh O(n²).

Insight: left se right chalo, aur stack mein un indices ko rakho jinka next greater **abhi tak nahi mila** (pending). Naya element `x` aaya, toh jitne pending elements `x` se chhote hain, **un sabka answer `x` hi hai**. Ye chhote wale kahan milenge? Agar stack ke values top ki taraf **decreasing** hain, toh saare chhote wale top pe hi baithe hain: pop karte jao, aur jaise hi top `x` se bada ya barabar mile, ruk jao, uske neeche sab aur bade hain.

**Invariant**: stack (bottom → top) ke values decreasing hain (barabar wale saath baith sakte hain, kyunki pop sirf strictly chhote pe hota hai). Ye apne aap bana rehta hai: `x` ko push karne se pehle usse chhote sab pop ho chuke hote hain, toh `x` jis element ke upar baithta hai woh `x` se chhota nahi hai.

```java
class MonoStack {
    // ans[i] = index of the first element to the right of i that is strictly greater, or -1.
    int[] nextGreaterIndex(int[] nums) {
        int n = nums.length;
        int[] ans = new int[n];
        Arrays.fill(ans, -1);                         // whatever stays in the stack has no answer
        Deque<Integer> stack = new ArrayDeque<>();    // pending indices; values decrease bottom -> top
        for (int i = 0; i < n; i++) {
            while (!stack.isEmpty() && nums[stack.peek()] < nums[i]) {
                ans[stack.pop()] = i;                 // nums[i] is the first greater element for it
            }
            stack.push(i);
        }
        return ans;
    }
}
```

`nums = [2, 1, 5, 3, 6]` pe:

| i | nums[i] | Pop (index ko answer mila) | Stack baad mein (values) |
|---|---|---|---|
| 0 | 2 | – | [2] |
| 1 | 1 | – | [2, 1] |
| 2 | 5 | 1 (value 1) → 2, 0 (value 2) → 2 | [5] |
| 3 | 3 | – | [5, 3] |
| 4 | 6 | 3 (value 3) → 4, 2 (value 5) → 4 | [6] |

End mein index 4 (value 6) pending reh gaya, uska answer −1.

**O(n) kyun hai?** `for` ke andar `while` dekh ke O(n²) lagta hai. Lekin har index **exactly ek baar push** hota hai aur **zyada se zyada ek baar pop**. Poore loop mein total pops ≤ n, toh saare `while` iterations milake bhi ≤ n. Ye bhi amortised argument hai: kisi ek `i` pe `while` lamba chal sakta hai, lekin woh pops dobara kabhi nahi honge.

**Values nahi, indices daalo.** Index se value mil jaati hai (`nums[idx]`), value se index nahi (duplicates ho toh bilkul nahi). Aur zyada tar answers ko index hi chahiye: distance (`i - idx`), width (histogram), ya `ans[idx]` likhna.

### Chaar variants, ek table

| Chahiye | Pop condition (`while`) | Stack order (bottom → top) | Answer kab milta hai |
|---|---|---|---|
| Next greater | `nums[top] < nums[i]` | decreasing | popped index ka answer = `i` |
| Next smaller | `nums[top] > nums[i]` | increasing | popped index ka answer = `i` |
| Previous greater | `nums[top] <= nums[i]` | strictly decreasing | pops ke baad, push se pehle: top (ya −1) = `i` ka answer |
| Previous smaller | `nums[top] >= nums[i]` | strictly increasing | pops ke baad, push se pehle: top (ya −1) = `i` ka answer |

Ek pass mein dono boundaries bhi mil jaati hain: jab `i` kisi `mid` ko pop karta hai, toh `i` = `mid` ka next (smaller/greater), aur pop ke baad jo naya top hai woh `mid` ka previous. Histogram aur contribution technique isi pe chalte hain.

**Strict vs non-strict** (`<` vs `<=`) decide karta hai ki barabar values ke saath kya hoga, toh duplicates wala test case hamesha haath se socho. Circular array mein (last ke baad first) loop `2n` baar chalao aur index `i % n` lo.

### Contribution technique: har element kitne subarrays ka "hero" hai

"Saare subarrays ke minimum ka sum" jaise questions mein n(n+1)/2 subarrays hain, toh unpe loop karna O(n²) se kam nahi hoga. Ulta socho: subarrays pe loop mat karo, **elements pe** karo. Har `arr[i]` kitne subarrays ka minimum hai? Tab answer = Σ `arr[i] × count(i)`.

`arr[i]` subarray `[l..r]` ka minimum tab hai jab `l..r` mein koi element usse chhota na ho. Toh `l` left mein **previous smaller** tak (usse pehle ruk ke) ja sakta hai, aur `r` right mein **next smaller** tak (usse pehle ruk ke). Choices: `left = i - prevSmaller(i)` aur `right = nextSmaller(i) - i` (koi na mile toh −1 aur n). `count(i) = left × right`.

`arr = [3, 1, 2, 4]`:

| i | arr[i] | prev smaller | next smaller | left | right | arr[i] × left × right |
|---|---|---|---|---|---|---|
| 0 | 3 | −1 | 1 | 1 | 1 | 3 |
| 1 | 1 | −1 | 4 (n) | 2 | 3 | 6 |
| 2 | 2 | 1 | 4 (n) | 1 | 2 | 4 |
| 3 | 4 | 2 | 4 (n) | 1 | 1 | 4 |

Total 17. Brute force se check: single elements 3 + 1 + 2 + 4 = 10, length 2 ke mins 1 + 1 + 2 = 4, length 3 ke 1 + 1 = 2, poora array 1. Total 17.

**Duplicates ka jaal**: `arr = [2, 2]`. Dono sides "strictly smaller" lo toh subarray `[2, 2]` dono indices ke count mein aa jaata hai (double count). Dono sides "smaller or equal" lo toh kisi ke count mein nahi aata (miss). Fix: **ek side strict, doosri non-strict**. Jaise left mein previous **strictly smaller** (`<`) aur right mein next **smaller-or-equal** (`<=`). Ab barabar minimums wala har subarray exactly ek owner ko milta hai: unme se sabse right wale ko. Code practice set mein Sum of Subarray Minimums pe hai; wahan answer bada hota hai, toh `long` aur mod `10^9 + 7` mat bhoolna. "Sum of subarray ranges" (max − min) isi technique ko do baar lagata hai.

### Largest rectangle: boundaries ka idea

Har bar `i` se poocho: "agar main hi rectangle ki sabse chhoti bar hoon, toh kitna phail sakta hoon?" Left mein previous smaller tak, right mein next smaller tak: width = `next - prev - 1`. Increasing stack dono boundaries ek pass mein deta hai, aur end mein height 0 ka "sentinel" bache stack ko khaali karta hai. Poora dry run tutorial mein hai.

::: interview
Jab bhi tumhara brute force "har `i` ke liye right/left scan karo jab tak kuch bada/chhota na mile" jaisa ho, ruk ke bolo: "Ye next greater/smaller element hai, monotonic stack se O(n) ho jaayega, kyunki har index ek baar push aur ek baar pop hota hai." Ye sentence sunte hi interviewer samajh jaata hai ki tum pattern jaante ho, aur amortised O(n) ki reasoning bhi.
:::

## Monotonic deque: window ka max/min O(n) mein

[Sliding Window](#/topic/dsa-05) mein dekha tha ki window ka sum aasaani se maintain hota hai, max nahi: max element bahar gaya toh naya max kaun? Monotonic deque iska jawab hai.

Deque mein **indices** rakho, aur unke values front → back **decreasing** rakho. Tab front hamesha current window ka max hai. Har naye index `i` pe chaar steps:

1. **Front expire**: front ka index window se bahar ho gaya (`peekFirst() <= i - k`) toh `pollFirst()`.
2. **Back se pop**: jab tak back ka value `<= nums[i]` hai, `pollLast()`. Ye elements ab kabhi max nahi ban sakte: `nums[i]` unse bada (ya barabar) hai **aur** unse baad window se niklega. Ek "bada aur naya" element purane chhote elements ko hamesha ke liye bekaar kar deta hai.
3. `offerLast(i)`.
4. `i >= k - 1` ho toh answer = `nums[peekFirst()]`.

Stack kyun nahi? Kyunki elements **do taraf se** nikalte hain: purane front se expire hote hain, bekaar wale back se pop. Deque = monotonic stack + front se expiry. Har index ek baar andar, zyada se zyada ek baar bahar: O(n). Window min ke liye increasing deque.

### Deque on prefix sums: shortest subarray with sum ≥ k (negatives ke saath)

Negatives ke saath sliding window fail hota hai (window badhane se sum ghat bhi sakta hai). Prefix sums lo: `sum(j..i-1) = P[i] - P[j]`, aur sabse chhota `i - j` chahiye jahan `P[i] - P[j] >= k`. Candidate starts `j` ka deque rakho, `P[j]` front → back increasing:

- **Front pop**: `P[i] - P[front] >= k` hai toh answer `i - front` record karo aur front hata do. Kyun safe? Aage koi bhi `i' > i` isi front ke saath sirf **lambi** subarray dega, toh is start ka kaam khatam.
- **Back pop**: `P[back] >= P[i]` hai toh back bekaar hai. `i` baad mein aata hai (chhoti subarray dega) aur uska prefix chhota ya barabar hai (difference bada ya barabar dega). Har future end ke liye `i` behtar start hai.

Yahi do pops deque ko monotonic rakhte hain. Code practice set mein hai.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Brackets / tags match karne hain, nesting valid hai? | Stack of openers (ya expected closers) |
| Sirf ek type ka bracket, "minimum add" | Balance counter, stack ki zaroorat nahi |
| Kaunse brackets hatane hain, longest valid substring | Stack of **indices** |
| Nested encoding `k[...]`, nested expression | `[` / `(` pe outer context push, `]` / `)` pe pop karke jodo |
| Postfix (RPN) expression | Number push, operator pe do pop (`b` pehle, `a` baad mein) |
| Infix with `+ - * /`, brackets nahi | Terms ka stack: `*` `/` turant top ke saath |
| Adjacent pairs cancel hote hain (duplicates, `aA`, `*`, collisions) | Survivors ka stack (StringBuilder as stack) |
| Stack pe O(1) getMin / getMax | Har element ke saath snapshot |
| Queue sirf stacks se / stack sirf queues se | Do stacks (amortised O(1)) / queue rotate karo |
| Har element ka next / previous greater ya smaller | Monotonic stack of indices |
| "Kitne din baad", "kitne din se", span | Monotonic stack, answer = index difference |
| Sabse chhota number digits hata ke, lexicographically smallest subsequence | Monotonic increasing stack (greedy pop) |
| Saare subarrays ka min/max ka sum | Contribution: `arr[i] × left × right`, ek side strict |
| Bars / histogram / 1s wale matrix mein sabse bada rectangle | Increasing stack + sentinel; matrix → har row ka histogram |
| Size-k window ka max/min | Monotonic deque |
| Shortest subarray sum ≥ k, negatives allowed | Prefix sums + monotonic deque |
| "Last t milliseconds", turns / round robin | Queue |
| Circular array mein next greater | Loop `2n` baar, index `i % n` |

## Pitfalls jo is topic mein sabse zyada fail karwaate hain

1. **Khaali stack pe pop/peek.** `pop()` khaali pe `NoSuchElementException` deta hai. `peek()` `null` deta hai, aur `int top = stack.peek();` us `null` ko unbox karte hi `NullPointerException`. `while` condition mein `!stack.isEmpty() &&` hamesha **pehle** likho.
2. **Values store karna, indices nahi.** Distance, width, ya window se bahar hua ya nahi, ye sab index se pata chalta hai.
3. **Strict vs non-strict comparison.** `<` aur `<=` ka farak sirf duplicates pe dikhta hai, isliye random test pe bug chhup jaata hai. Daily Temperatures mein `<=` barabar temperature ko "garam" maan lega. Contribution questions mein dono side same comparison = double count ya miss.
4. **Loop ke baad bache hue elements bhool jaana.** Stack mein jo reh gaye unka "next greater" nahi mila: default −1 ya 0. Histogram mein bache bars ka area abhi bana hi nahi: loop `i = n` tak chalao aur wahan height 0 maano (**sentinel trick**), sab apne aap pop ho jaayenge. Remove K Digits mein bacha `k` end se hatana padta hai.
5. **`Integer` ko `==` se compare karna.** `stack.peek() == minStack.peek()` do `Integer` objects ke **references** compare karta hai. −128 se 127 tak Integer cache ki wajah se sahi chalta hai, 128 aur upar pe fail. Ek side ko `int` mein unbox karo ya `.equals()` use karo.
6. **Ek `ArrayDeque` pe `push` aur `offer` mix karna.** Dono alag ends pe daalte hain (`push` front pe, `offer` back pe), order gadbad.
7. **Operand order.** RPN aur calculators mein pehla pop right operand hai. `a - b` ki jagah `b - a` likha toh sirf `-` aur `/` wale tests fail honge.

::: warn
`Deque` ka `remove(Object)` aur `contains(Object)` O(n) hain. Agar monotonic stack/deque ke andar tum "beech se element dhoondh ke hatao" likh rahe ho, toh algorithm galat track pe hai. Monotonic structures mein sirf ends pe kaam hota hai, isi wajah se O(n) hai.
:::

::: tutorial valid-parentheses
#### Problem (apne words mein)
Ek string mein sirf `( ) [ ] { }` characters hain. Batao ki brackets valid hain ya nahi: har opener ka same type ka closer ho, aur andar wala bracket bahar wale se pehle band ho.

Example: `"([]{})"` → true. `"(]"` → false. `"([)]"` → false (types sahi hain, order galat). `"(("` → false.

#### Brute force
String mein jab tak `"()"`, `"[]"` ya `"{}"` dikhe, use hata do (`replace`). Aakhir mein string khaali bachi toh valid. Valid string mein hamesha kam se kam ek aisa adjacent pair hota hai (sabse andar wala), isliye ye sahi hai. Lekin har pass O(n) ka naya string banata hai aur n/2 passes tak lag sakte hain: O(n²) time, O(n) space.

#### Optimal intuition
Pattern: **stack matching**. Stack mein woh openers hain jo abhi khule hain. Closer aaya toh woh sirf **sabse recent khule** opener ko band kar sakta hai, yaani stack ke top ko. Match hua toh pop, warna false.

Chhota sa trick code ko saaf kar deta hai: opener ki jagah uska **expected closer** push karo (`(` aaya toh `)` push). Ab closer aane pe check sirf itna hai: "kya top exactly yahi character hai?" Teen failure cases yaad rakho: closer aaya aur stack khaali; closer top se match nahi hua; end mein stack khaali nahi. Bonus: odd length wali string kabhi valid nahi ho sakti, pehle hi `false`.

#### Dry run
`s = "{[]()}"` (stack mein expected closers, bottom → top):

| Step | Char | Kya hua | Stack |
|---|---|---|---|
| 1 | `{` | opener, push `}` | `}` |
| 2 | `[` | opener, push `]` | `} ]` |
| 3 | `]` | closer, top `]` match, pop | `}` |
| 4 | `(` | opener, push `)` | `} )` |
| 5 | `)` | closer, top `)` match, pop | `}` |
| 6 | `}` | closer, top `}` match, pop | (khaali) |

End mein stack khaali → **true**.

`s = "([)]"`: `(` → push `)`, `[` → push `]`, ab `)` aaya lekin top `]` hai → mismatch → **false**.

#### Java code
```java
class Solution {
    public boolean isValid(String s) {
        if (s.length() % 2 == 1) return false;            // odd length can never be balanced
        Deque<Character> stack = new ArrayDeque<>();      // expected closers of the brackets still open
        for (char c : s.toCharArray()) {
            if (c == '(') stack.push(')');
            else if (c == '[') stack.push(']');
            else if (c == '{') stack.push('}');
            else if (stack.isEmpty() || stack.pop() != c) return false;   // nothing open, or wrong type
        }
        return stack.isEmpty();                           // leftover openers were never closed
    }
}
```

#### Complexity
Time: O(n) — har character pe ek O(1) push ya pop. Space: O(n) — worst case saare openers (`"(((("`) stack mein.

#### Common mistakes
- End mein `stack.isEmpty()` check bhool jaana: `"(("` pe true aa jaayega.
- Closer pe pehle khaali check na karna: `")"` pe `pop()` khaali stack pe `NoSuchElementException` phenkega.
- Har type ka alag counter rakhna (`round`, `square`, `curly`): `"([)]"` mein teeno counters balanced hain, phir bhi string invalid hai. Counters order yaad nahi rakhte, stack rakhta hai.
- `Stack<Character>` lena chalega, lekin `ArrayDeque` behtar hai (synchronized overhead nahi). Interview mein ek line mein ye bol dena.
:::

::: tutorial min-stack
#### Problem (apne words mein)
Ek `MinStack` class banao jo normal stack ke `push`, `pop`, `top` ke saath `getMin()` bhi de: stack mein abhi jo sabse chhota element hai. Chaaron operations O(1) hone chahiye. `pop`, `top`, `getMin` hamesha non-empty stack pe hi call honge.

Example: `push(-2), push(0), push(-3), getMin() → -3, pop(), top() → 0, getMin() → -2`.

#### Brute force
`getMin()` pe poora stack scan karo: O(n). Ya ek `min` variable rakho: push pe update aasaan hai, lekin jab `pop` ne min hi hata diya, toh naya min dhoondhne ke liye phir poora scan, O(n). `TreeMap<value, count>` se O(log n) ho jaayega, lekin O(1) nahi.

#### Optimal intuition
Pattern: **stack with running min (snapshot)**. Key observation: jab tak koi element stack mein baitha hai, **uske neeche wale elements badal nahi sakte**. Toh push ke waqt hi "is element aur iske neeche sabka min" calculate karke element ke saath rakh lo. Ye ek snapshot hai jo tab tak valid hai jab tak element upar baitha hai. Pop karte hi neeche wale element ka snapshot top pe aa jaata hai, jo uske time ka sahi min hai. Kuch recompute nahi karna.

Do tareeke:
1. **Pairs**: stack of `{value, minSoFar}`. Sabse simple, bug-free.
2. **Do stacks**: main stack + `mins` stack. `mins` pe push sirf tab jab `val <= mins.peek()` ho, aur pop pe agar nikla hua value `mins` ke top ke barabar hai toh `mins` se bhi pop. Thodi memory bachti hai jab bahut saare bade values hon.

#### Dry run
Pairs wala version: `push(5), push(3), push(7), push(3), getMin, pop, getMin, pop, pop, getMin`

| Op | Stack of (value, min), bottom → top | Return |
|---|---|---|
| push(5) | (5,5) | |
| push(3) | (5,5) (3,3) | |
| push(7) | (5,5) (3,3) (7,3) | |
| push(3) | (5,5) (3,3) (7,3) (3,3) | |
| getMin | same | 3 |
| pop | (5,5) (3,3) (7,3) | |
| getMin | same | 3 |
| pop | (5,5) (3,3) | |
| pop | (5,5) | |
| getMin | same | 5 |

Do-stack version pe same ops: `mins` banta hai [5] → [5, 3] → (7 pe kuch nahi) → [5, 3, 3]. Dhyaan do, doosra 3 bhi push hua kyunki condition `<=` hai. Pehle pop (3) pe `mins` [5, 3], aur getMin abhi bhi 3, sahi. Agar condition `<` hoti, toh `mins` sirf [5, 3] hota, pehle pop pe hi [5] ban jaata, aur getMin 5 deta jabki stack mein (5, 3, 7) hain. Galat.

#### Java code
Pairs version:

```java
class MinStack {
    private final Deque<int[]> stack = new ArrayDeque<>();   // {value, min of this element and all below it}

    public MinStack() {}

    public void push(int val) {
        int min = stack.isEmpty() ? val : Math.min(val, stack.peek()[1]);
        stack.push(new int[]{val, min});
    }

    public void pop() {
        stack.pop();                     // the snapshot below becomes the top: nothing to recompute
    }

    public int top() {
        return stack.peek()[0];
    }

    public int getMin() {
        return stack.peek()[1];
    }
}
```

Do-stack version:

```java
class MinStack {
    private final Deque<Integer> stack = new ArrayDeque<>();
    private final Deque<Integer> mins = new ArrayDeque<>();  // top = current minimum

    public MinStack() {}

    public void push(int val) {
        stack.push(val);
        if (mins.isEmpty() || val <= mins.peek()) mins.push(val);   // <= keeps duplicate minimums
    }

    public void pop() {
        int val = stack.pop();                    // unbox to int: never compare two Integers with ==
        if (val == mins.peek()) mins.pop();
    }

    public int top() {
        return stack.peek();
    }

    public int getMin() {
        return mins.peek();
    }
}
```

#### Complexity
Time: O(1) — har operation ek-do push/pop/peek. Space: O(n) — pairs version mein har element ke saath ek extra int; do-stack version worst case (decreasing pushes) mein bhi O(n).

#### Common mistakes
- Do-stack version mein `<` likhna `<=` ki jagah: duplicate minimum ka ek pop dono copies ka min hata deta hai (dry run dekho).
- `if (stack.pop() == mins.peek())` likhna: dono `Integer` hain, toh `==` references compare karta hai. −128 se 127 tak cache ki wajah se chalta hai, 128 aur upar pe fail. Ek side ko `int` variable mein le lo.
- Sirf ek `min` field rakhna aur pop pe usse update na kar paana.
- Follow-up "O(1) extra space": `val - min` ko `long` mein store karne wala encoding trick hai. Interview mein naam le sakte ho, lekin pairs/do-stack version hi expected hai.
:::

::: tutorial evaluate-reverse-polish-notation
#### Problem (apne words mein)
Ek arithmetic expression postfix form (Reverse Polish Notation) mein tokens ke array ki shakal mein diya hai. Tokens ya toh integers hain (negative bhi, jaise `"-11"`) ya `+ - * /`. Expression ka value int mein return karo. Division zero ki taraf truncate hota hai, expression hamesha valid hai aur zero se division nahi hoga.

Example: `["2","1","+","3","*"]` → (2 + 1) × 3 = 9. `["4","13","5","/","+"]` → 4 + 13 / 5 = 4 + 2 = 6.

#### Brute force
Tokens ko ek list mein rakho. Baar baar pehla operator dhoondo, uske theek pehle ke do numbers ke saath evaluate karo, aur teeno tokens ko result se replace kar do. Har reduction mein dhoondhna aur list shift karna O(n), aur ~n/2 operators hain: O(n²).

#### Optimal intuition
Pattern: **stack expression evaluation**. Postfix mein operator ke operands hamesha uske theek pehle ki do "pending" values hain, aur pending values mein se sabse recent chahiye: yahi stack hai. Number aaya → push. Operator aaya → `b = pop()` (right operand), `a = pop()` (left operand), `a op b` push. End mein stack mein ek hi number bachta hai.

Order ka dhyaan: pehla pop **right** operand hai. `["5","2","-"]` ka matlab 5 − 2 = 3 hai, 2 − 5 nahi.

#### Dry run
`tokens = ["4","13","5","/","+"]`:

| Token | Kya hua | Stack (bottom → top) |
|---|---|---|
| `4` | number, push | [4] |
| `13` | number, push | [4, 13] |
| `5` | number, push | [4, 13, 5] |
| `/` | b = 5, a = 13, 13 / 5 = 2, push | [4, 2] |
| `+` | b = 2, a = 4, 4 + 2 = 6, push | [6] |

Answer: **6**.

#### Java code
```java
class Solution {
    public int evalRPN(String[] tokens) {
        Deque<Integer> stack = new ArrayDeque<>();
        for (String t : tokens) {
            switch (t) {
                case "+" -> stack.push(stack.pop() + stack.pop());
                case "*" -> stack.push(stack.pop() * stack.pop());
                case "-" -> {
                    int b = stack.pop(), a = stack.pop();   // first pop is the RIGHT operand
                    stack.push(a - b);
                }
                case "/" -> {
                    int b = stack.pop(), a = stack.pop();
                    stack.push(a / b);                      // Java truncates toward zero, as required
                }
                default -> stack.push(Integer.parseInt(t)); // numbers, including negatives like "-11"
            }
        }
        return stack.pop();
    }
}
```

#### Complexity
Time: O(n) — har token pe O(1) kaam. Space: O(n) — worst case aadhe tokens numbers hain jo stack mein ek saath baithe hon.

#### Common mistakes
- `-` aur `/` mein operands ulte: `stack.pop() - stack.pop()` ka matlab `b - a` hai. `+` aur `*` mein chal jaata hai, isliye bug chhup jaata hai.
- Operator pehchaanne ke liye `t.charAt(0) == '-'` check karna: `"-11"` bhi `-` se shuru hota hai aur operator samjha jaayega. Poore string ko compare karo (`switch` on `String` ya `t.equals("-")`).
- Python wali `//` soch: Python floor division karta hai (`-7 // 2 = -4`), Java truncate (`-7 / 2 = -3`). Is problem ko truncate chahiye, Java ka `/` bilkul sahi hai.
:::

::: tutorial daily-temperatures
#### Problem (apne words mein)
`temperatures[i]` = din `i` ka temperature. Har din ke liye batao ki kitne din baad pehli baar usse **zyada garam** din aayega. Aisa koi din aage na ho toh 0.

Example: `[73,74,75,71,69,72,76,73]` → `[1,1,4,2,1,1,0,0]`. Din 2 (75) ke baad pehla garam din, din 6 (76) hai: 4 din baad.

#### Brute force
Har din `i` ke liye `j = i + 1` se aage scan karo jab tak `temperatures[j] > temperatures[i]` na mile. Decreasing array (`[100, 99, 98, ...]`) pe har scan end tak jaata hai: O(n²). n = 10^5 pe ~5 × 10^9 comparisons, TLE.

#### Optimal intuition
Pattern: **monotonic decreasing stack** (next greater element). Stack mein un dino ke **indices** rakho jinka garam din abhi tak nahi aaya. Naya din `i` aaya: stack ke top pe jitne din usse thande hain, un sabka jawab aaj mil gaya, `i - index`. Unhe pop karo. Jaise hi top aaj se garam ya barabar ho, ruko. Phir aaj ko push karo.

Indices isliye kyunki answer **distance** hai. Stack ke temperatures bottom → top non-increasing rehte hain, aur har index ek baar push, zyada se zyada ek baar pop: O(n).

#### Dry run
`[73,74,75,71,69,72,76,73]` (stack entries `index:temp`):

| i | temp | Pops (index → answer) | Stack baad mein |
|---|---|---|---|
| 0 | 73 | – | [0:73] |
| 1 | 74 | 0 → 1 − 0 = 1 | [1:74] |
| 2 | 75 | 1 → 1 | [2:75] |
| 3 | 71 | – | [2:75, 3:71] |
| 4 | 69 | – | [2:75, 3:71, 4:69] |
| 5 | 72 | 4 → 1, 3 → 2 | [2:75, 5:72] |
| 6 | 76 | 5 → 1, 2 → 4 | [6:76] |
| 7 | 73 | – | [6:76, 7:73] |

Index 6 aur 7 stack mein reh gaye, unka answer default 0. Result `[1,1,4,2,1,1,0,0]`.

#### Java code
```java
class Solution {
    public int[] dailyTemperatures(int[] temperatures) {
        int n = temperatures.length;
        int[] ans = new int[n];                          // default 0 = no warmer day ahead
        Deque<Integer> stack = new ArrayDeque<>();       // indices still waiting; temps non-increasing bottom -> top
        for (int i = 0; i < n; i++) {
            while (!stack.isEmpty() && temperatures[stack.peek()] < temperatures[i]) {
                int j = stack.pop();
                ans[j] = i - j;                          // day i is the first warmer day after day j
            }
            stack.push(i);
        }
        return ans;
    }
}
```

Speed chahiye toh same logic array-stack ke saath (boxing nahi):

```java
class Solution {
    public int[] dailyTemperatures(int[] temperatures) {
        int n = temperatures.length;
        int[] ans = new int[n];
        int[] st = new int[n];
        int top = -1;
        for (int i = 0; i < n; i++) {
            while (top >= 0 && temperatures[st[top]] < temperatures[i]) {
                int j = st[top--];
                ans[j] = i - j;
            }
            st[++top] = i;
        }
        return ans;
    }
}
```

#### Complexity
Time: O(n) — har index ek baar push, zyada se zyada ek baar pop. Space: O(n) — decreasing input pe saare indices stack mein.

#### Common mistakes
- `<=` likhna `<` ki jagah: barabar temperature wala din pop hokar answer pa lega, jabki woh "zyada garam" nahi hai. `[70, 70, 71]` pe sahi answer `[2, 1, 0]` hai, `<=` se `[1, 1, 0]` aayega.
- Stack mein temperatures daalna: tab distance kaise nikaaloge? Index daalo, temperature `temperatures[idx]` se mil jaayega.
- Leftover ko 0 set karna bhool jaana. Java mein `int[]` default 0 hai toh yahan free mein ho gaya, lekin Next Greater Element mein default −1 chahiye: `Arrays.fill` yaad rakhna.
:::

::: tutorial next-greater-element-i
#### Problem (apne words mein)
Do arrays hain: `nums2` (saare values distinct) aur `nums1`, jo `nums2` ka subset hai. `nums1` ke har value `x` ke liye: `nums2` mein `x` jahan hai, uske **right** mein pehla element jo `x` se bada ho, woh batao. Na mile toh −1.

Example: `nums1 = [4,1,2]`, `nums2 = [1,3,4,2]` → `[-1,3,-1]`. 4 ke right mein sirf 2 hai (chhota), 1 ke baad 3 bada hai, 2 ke baad kuch nahi.

#### Brute force
`nums1` ke har `x` ke liye `nums2` mein `x` ki position dhoondo, phir wahan se right scan karo. O(m · n), jahan m = `nums1.length`, n = `nums2.length`.

#### Optimal intuition
Pattern: **monotonic stack + HashMap**. Next greater sirf `nums2` ki ordering pe depend karta hai, `nums1` toh bas sawaal pooch raha hai. Toh `nums2` pe ek baar next greater element wala monotonic stack chalao aur har value ka answer `HashMap<value, nextGreater>` mein daal do. Phir `nums1` ke har sawaal ka jawab O(1) lookup.

Yahan stack mein **values** daalna theek hai, kyunki values distinct hain (map ki key ban sakti hain) aur answer bhi value hi chahiye, distance nahi. Lekin default habit indices ki hi rakho; ye exception isliye chal raha hai kyunki problem ne distinct guarantee kiya hai.

#### Dry run
`nums2 = [1,3,4,2]`:

| x | Pops (value → next greater) | Stack baad mein |
|---|---|---|
| 1 | – | [1] |
| 3 | 1 → 3 | [3] |
| 4 | 3 → 4 | [4] |
| 2 | – | [4, 2] |

4 aur 2 stack mein reh gaye, map mein nahi hain, toh −1. Map = {1: 3, 3: 4}. `nums1 = [4,1,2]` → `[-1, 3, -1]`.

#### Java code
```java
class Solution {
    public int[] nextGreaterElement(int[] nums1, int[] nums2) {
        Map<Integer, Integer> next = new HashMap<>();     // value -> its next greater value in nums2
        Deque<Integer> stack = new ArrayDeque<>();        // values still waiting, decreasing bottom -> top
        for (int x : nums2) {
            while (!stack.isEmpty() && stack.peek() < x) {
                next.put(stack.pop(), x);                 // x is the first greater value to its right
            }
            stack.push(x);
        }
        int[] ans = new int[nums1.length];
        for (int i = 0; i < nums1.length; i++) {
            ans[i] = next.getOrDefault(nums1[i], -1);     // still in the stack = no greater element
        }
        return ans;
    }
}
```

#### Complexity
Time: O(n + m) — `nums2` pe ek monotonic pass, `nums1` pe O(1) lookups. Space: O(n) — map aur stack.

#### Common mistakes
- `nums1` ke andar next greater dhoondhna: position `nums2` mein matter karti hai, `nums1` mein nahi.
- −1 default bhool jaana: `next.get(x)` `null` deta hai aur `int` mein unbox hote hi `NullPointerException`. `getOrDefault` use karo.
- Har `x` ke liye `nums2` mein position linear search se dhoondhna: phir se O(m · n). Index chahiye toh value → index ka bhi map bana lo.
:::

::: tutorial largest-rectangle-in-histogram
#### Problem (apne words mein)
`heights[i]` ek histogram ki bar ki height hai, har bar ki width 1, aur bars ek doosre se chipki hain. Sabse bade rectangle ka area batao jo poori tarah bars ke andar fit ho.

Example: `[2,1,5,6,2,3]` → 10 (bars 5 aur 6 pe height 5, width 2). `[2,4]` → 4.

#### Brute force
Har pair `(l, r)` ke liye rectangle ki height = `l..r` ka minimum, area = min × (r − l + 1). `l` fix karke `r` badhate hue running min rakho: O(n²). Ya har bar ko height maan ke left-right expand karo: wahi O(n²) (saare equal ya increasing bars pe). n = 10^5 pe TLE.

#### Optimal intuition
Pattern: **monotonic increasing stack (boundaries)**. Sabse bade rectangle ki height kisi na kisi bar ki height ke barabar hogi (warna height thodi aur badha sakte the). Toh har bar `i` se poocho: "agar main is rectangle ki sabse chhoti bar hoon, toh kitna phail sakta hoon?" Left mein **previous smaller** bar tak, right mein **next smaller** bar tak (dono exclusive). Width = `next - prev - 1`.

Dono boundaries ek hi pass mein: stack mein indices, heights bottom → top increasing. Bar `i` aayi aur top ki height `>= heights[i]` hai, toh top ka rectangle aage nahi badh sakta: right boundary `i` mil gaya. Pop karo, aur pop ke baad jo naya top hai woh left boundary hai (usse chhoti bar). Area calculate karo.

**Sentinel**: loop `i = n` tak chalao aur wahan height 0 maano. 0 sabse chhota hai, toh end mein bache saare bars pop hokar apna area de dete hain; alag cleanup loop nahi likhna padta.

#### Dry run
`heights = [2,1,5,6,2,3]`, stack mein indices:

| i | h | Pops (bar: height, left, width → area) | Stack baad mein | best |
|---|---|---|---|---|
| 0 | 2 | – | [0] | 0 |
| 1 | 1 | bar 0: h 2, left −1, width 1 − (−1) − 1 = 1 → 2 | [1] | 2 |
| 2 | 5 | – | [1, 2] | 2 |
| 3 | 6 | – | [1, 2, 3] | 2 |
| 4 | 2 | bar 3: h 6, left 2, width 1 → 6; bar 2: h 5, left 1, width 4 − 1 − 1 = 2 → **10** | [1, 4] | 10 |
| 5 | 3 | – | [1, 4, 5] | 10 |
| 6 | 0 (sentinel) | bar 5: h 3, width 1 → 3; bar 4: h 2, left 1, width 4 → 8; bar 1: h 1, left −1, width 6 → 6 | [6] | 10 |

Answer **10**.

#### Java code
```java
class Solution {
    public int largestRectangleArea(int[] heights) {
        int n = heights.length, best = 0;
        Deque<Integer> stack = new ArrayDeque<>();                // indices, heights increasing bottom -> top
        for (int i = 0; i <= n; i++) {
            int h = (i == n) ? 0 : heights[i];                    // sentinel 0 flushes every bar at the end
            while (!stack.isEmpty() && heights[stack.peek()] >= h) {
                int height = heights[stack.pop()];                // shortest bar of this rectangle
                int left = stack.isEmpty() ? -1 : stack.peek();   // previous smaller bar (exclusive)
                best = Math.max(best, height * (i - left - 1));   // i = right boundary (exclusive)
            }
            stack.push(i);
        }
        return best;
    }
}
```

#### Complexity
Time: O(n) — har index ek baar push, ek baar pop. Space: O(n) — increasing heights pe saare indices stack mein. Area max 10^4 × 10^5 = 10^9, `int` mein fit.

#### Common mistakes
- Width ka off-by-one: `i - left - 1` hai, aur stack khaali ho toh `left = -1` (0 nahi). `left = 0` lene se pehla bar chhoot jaata hai.
- Loop ke baad bache bars bhool jaana: `[1, 2, 3]` jaise increasing input pe loop mein kabhi pop hi nahi hota. Sentinel (ya alag cleanup loop) zaroori hai.
- Pop se **pehle** `stack.peek()` ko left boundary maan lena: woh khud current bar hai. Pehle pop, phir naya top.
- Equal heights: `>=` ho ya `>`, max area dono mein sahi aata hai, kyunki barabar bars mein se ek na ek poori width pakad leta hai. Lekin contribution counting (Sum of Subarray Minimums) mein ye dheel nahi chalti.
:::

::: tutorial sliding-window-maximum
#### Problem (apne words mein)
Ek array aur window size `k` diya hai. Size-`k` window left se right ek-ek step khiskti hai. Har position pe window ka maximum batao.

Example: `nums = [1,3,-1,-3,5,3,6,7], k = 3` → `[3,3,5,5,6,7]`.

#### Brute force
Har window scan karo: O(k) per window, total O(n · k). n = 10^5 aur k = 5 × 10^4 pe ~2.5 × 10^9, TLE. Beech ka raasta: `TreeMap<value, count>` ya max-heap (lazy deletion) se O(n log n). Chalega, lekin interviewer O(n) chahta hai.

#### Optimal intuition
Pattern: **monotonic deque**. [Sliding Window](#/topic/dsa-05) mein sum aasaani se maintain hota tha, max nahi. Observation: agar `j < i` aur `nums[j] <= nums[i]`, toh `j` **kabhi bhi** max nahi banega, kyunki jab tak `j` window mein hai, `i` bhi hai (woh baad mein aaya, baad mein niklega) aur `i` bada ya barabar hai. Toh `j` ko hamesha ke liye phenk do.

Bache hue candidates ke values front → back decreasing hote hain, aur front sabse bada = current max. Har index `i` pe:
1. Front ka index window se bahar (`<= i - k`) → `pollFirst`.
2. Back pe `nums[back] <= nums[i]` → `pollLast` (bar bar).
3. `offerLast(i)`.
4. `i >= k - 1` → `ans = nums[peekFirst()]`.

#### Dry run
`nums = [1,3,-1,-3,5,3,6,7], k = 3` (deque entries `index:value`, front → back):

| i | nums[i] | Front expire | Back pops | Deque baad mein | Output |
|---|---|---|---|---|---|
| 0 | 1 | – | – | [0:1] | – |
| 1 | 3 | – | 0:1 | [1:3] | – |
| 2 | −1 | – | – | [1:3, 2:−1] | 3 |
| 3 | −3 | – | – | [1:3, 2:−1, 3:−3] | 3 |
| 4 | 5 | 1:3 (1 ≤ 4 − 3) | 3:−3, 2:−1 | [4:5] | 5 |
| 5 | 3 | – | – | [4:5, 5:3] | 5 |
| 6 | 6 | – | 5:3, 4:5 | [6:6] | 6 |
| 7 | 7 | – | 6:6 | [7:7] | 7 |

Output `[3,3,5,5,6,7]`.

#### Java code
```java
class Solution {
    public int[] maxSlidingWindow(int[] nums, int k) {
        int n = nums.length;
        int[] ans = new int[n - k + 1];
        Deque<Integer> dq = new ArrayDeque<>();      // indices; values decrease from front to back
        for (int i = 0; i < n; i++) {
            if (!dq.isEmpty() && dq.peekFirst() <= i - k) dq.pollFirst();          // slid out of the window
            while (!dq.isEmpty() && nums[dq.peekLast()] <= nums[i]) dq.pollLast(); // can never be the max again
            dq.offerLast(i);
            if (i >= k - 1) ans[i - k + 1] = nums[dq.peekFirst()];               // front = max of nums[i-k+1..i]
        }
        return ans;
    }
}
```

#### Complexity
Time: O(n) — har index ek baar `offerLast`, aur zyada se zyada ek baar poll (front ya back se). Space: O(k) — deque mein ek waqt pe window ke hi indices; output alag se O(n − k + 1).

#### Common mistakes
- Deque mein values daalna: phir pata hi nahi chalega ki front wala element window se bahar gaya ya nahi (khaas kar duplicates ke saath).
- Expiry ke liye `if` dekh ke confuse hona ki `while` chahiye: `if` kaafi hai, kyunki window har step pe ek hi index aage badhti hai, toh ek step mein zyada se zyada ek index expire hota hai. (`while` likhoge toh bhi galat nahi.)
- Window poori hone se pehle answer likhna (`i < k - 1` pe), ya output index `i` rakhna `i - k + 1` ki jagah.
- Min chahiye aur max wala code copy kar diya: comparison ulta karna padta hai (increasing deque, `>=` pe back pop).
:::

::: practice implement-queue-using-stacks
@hint
Ek stack ko doosre stack mein ulta daalo toh order reverse ho jaata hai. Ye transfer **kab** karna hai taaki har element sirf ek baar transfer ho?
@approach
Two stacks, amortised. `in` stack mein saare push. `out` stack se pop/peek. `out` khaali ho **tabhi** `in` ka saara maal pop karke `out` mein push karo: ulta hone se sabse purana element `out` ke top pe aa jaata hai. `empty()` = dono khaali.

Har element ki zindagi mein max 4 operations (push, transfer pop + push, final pop), aur `out` se wapas `in` mein kabhi nahi jaata. Isliye n operations ka total O(n), yaani amortised O(1) per op (ek akela pop worst case O(n)).

Time: amortised O(1) per operation. Space: O(n).

```java
class MyQueue {
    private final Deque<Integer> in = new ArrayDeque<>();    // newest element on top
    private final Deque<Integer> out = new ArrayDeque<>();   // oldest element on top

    public MyQueue() {}

    public void push(int x) {
        in.push(x);
    }

    public int pop() {
        peek();                                          // makes sure out holds the front element
        return out.pop();
    }

    public int peek() {
        if (out.isEmpty()) {
            while (!in.isEmpty()) out.push(in.pop());    // reverse once: oldest ends up on top
        }
        return out.peek();
    }

    public boolean empty() {
        return in.isEmpty() && out.isEmpty();
    }
}
```
:::

::: practice decode-string
@hint
`[` aate hi andar ek naya "context" shuru hota hai. Bahar wala adhoora string aur repeat count kahin sambhaal ke rakhna padega, jab tak `]` na aa jaaye.
@approach
Stack of counts & strings. Chaar cases:
- Digit → `k = k * 10 + digit` (count multi-digit ho sakta hai, jaise `12[a]`).
- `[` → `k` aur ab tak bana `cur` dono push karo, phir `cur` naya khaali aur `k = 0`.
- `]` → andar ka string `cur` hai; `count = pop`, `outer = pop`, aur `cur = outer + cur × count`.
- Letter → `cur` mein append.

End mein `cur` hi answer. Ye recursion ka manual version hai: `[` = call, `]` = return.

Time: O(output length) — har character output mein ek baar likha jaata hai (repeat ki copies bhi output ka hissa hain). Space: O(output length).

```java
class Solution {
    public String decodeString(String s) {
        Deque<Integer> counts = new ArrayDeque<>();
        Deque<StringBuilder> outer = new ArrayDeque<>();   // text built before each open '['
        StringBuilder cur = new StringBuilder();
        int k = 0;
        for (char c : s.toCharArray()) {
            if (Character.isDigit(c)) {
                k = k * 10 + (c - '0');
            } else if (c == '[') {
                counts.push(k);
                outer.push(cur);
                cur = new StringBuilder();
                k = 0;
            } else if (c == ']') {
                String inner = cur.toString();
                cur = outer.pop();
                cur.append(inner.repeat(counts.pop()));
            } else {
                cur.append(c);
            }
        }
        return cur.toString();
    }
}
```
:::

::: practice asteroid-collision
@hint
Takkar sirf ek hi case mein hoti hai: pehle wala right ja raha ho (`> 0`) aur naya left aa raha ho (`< 0`). Survivors ko stack mein rakho; naya asteroid top se kitni baar lad sakta hai?
@approach
Stack simulation (cancel-pairs family). Survivors ka stack. Naya asteroid `a`:
- Jab tak `a < 0` aur top `> 0` hai, takkar: top chhota hai toh top phatta (pop) aur `a` aage ladta hai; barabar hain toh dono phatte; top bada hai toh `a` phatta.
- `a` zinda bacha toh push.

`[-2, 1]` mein takkar nahi hoti (left wala pehle se left ja raha hai, right wala right). Stack bottom → top already left-to-right order mein hai, wahi answer.

Time: O(n) — har asteroid ek baar push, max ek baar pop. Space: O(n).

```java
class Solution {
    public int[] asteroidCollision(int[] asteroids) {
        int[] st = new int[asteroids.length];          // array used as the stack of survivors
        int top = -1;
        for (int a : asteroids) {
            boolean alive = true;
            while (alive && a < 0 && top >= 0 && st[top] > 0) {   // right-mover on stack meets left-mover
                if (st[top] < -a) {
                    top--;                             // stack top explodes, a keeps going
                } else {
                    if (st[top] == -a) top--;          // equal size: both explode
                    alive = false;                     // a explodes
                }
            }
            if (alive) st[++top] = a;
        }
        return Arrays.copyOf(st, top + 1);
    }
}
```
:::

::: practice next-greater-element-ii
@hint
Array circular hai, toh last element ka next greater shuru mein bhi ho sakta hai. Array ko do baar "chalao" toh?
@approach
Monotonic stack on circular array. Next greater wala template, bas loop `i = 0..2n-1` aur value `nums[i % n]`. Doosre lap mein pending indices ko array ke shuru wale elements dikh jaate hain. Indices sirf pehle lap mein push karo (`i < n`). Jo do lap ke baad bhi stack mein hai (array ka max aur uske barabar wale), unka answer −1.

Time: O(n) — 2n iterations, har index ek baar push/pop. Space: O(n).

```java
class Solution {
    public int[] nextGreaterElements(int[] nums) {
        int n = nums.length;
        int[] ans = new int[n];
        Arrays.fill(ans, -1);
        Deque<Integer> stack = new ArrayDeque<>();       // indices waiting for a greater element
        for (int i = 0; i < 2 * n; i++) {
            int x = nums[i % n];
            while (!stack.isEmpty() && nums[stack.peek()] < x) ans[stack.pop()] = x;
            if (i < n) stack.push(i);                    // second lap only answers, never pushes
        }
        return ans;
    }
}
```
:::

::: practice car-fleet
@hint
Ek car apne aage wali car ko overtake nahi kar sakti. Target ke sabse paas wali car se shuru karo, aur har car ka "akele chalti toh kab pahunchti" time socho.
@approach
Sort + stack of arrival times. Cars ko position ke hisaab se descending sort karo (target ke sabse paas pehle). Har car ka time = `(target - position) / speed` (double mein). Stack mein har fleet ke leader ka arrival time:
- Car ka time top se **zyada** hai → woh aage wale fleet ko pakad nahi paayegi, naya fleet (push).
- Time ≤ top → woh aage wale ko raste mein (ya target pe) pakad legi aur uski speed pe chalegi: usi fleet mein merge, kuch push nahi.

Answer = stack size. Stack ke times bottom → top increasing rehte hain, toh sirf top se compare kaafi hai (ek `lastTime` variable bhi chalega).

Time: O(n log n) sort ki wajah se. Space: O(n).

```java
class Solution {
    public int carFleet(int target, int[] position, int[] speed) {
        int n = position.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> position[b] - position[a]);    // closest to the target first
        Deque<Double> fleets = new ArrayDeque<>();                   // arrival time of each fleet's leader
        for (int i : order) {
            double t = (double) (target - position[i]) / speed[i];
            if (fleets.isEmpty() || t > fleets.peek()) fleets.push(t);   // cannot catch up: new fleet
        }
        return fleets.size();
    }
}
```
:::

::: practice remove-k-digits
@hint
Number chhota banana hai toh left wale digits sabse zyada matter karte hain. Agar koi digit apne right wale digit se bada hai, toh use hatane se kya hota hai?
@approach
Monotonic increasing stack (greedy). Left se right chalo. Jab tak `k > 0` aur stack ka top current digit se **bada** hai, top hata do (`k--`): ek bade digit ki jagah chhota digit us position pe aa jaata hai, jo poore number ko chhota karta hai. Phir current push.

Loop ke baad bhi `k` bacha hai (jaise `"12345"`, digits already increasing) → end se `k` digits hatao (wahi sabse bade hain). Phir leading zeros hatao, aur khaali string ho toh `"0"`.

Time: O(n) — har digit ek baar push, max ek baar pop. Space: O(n).

```java
class Solution {
    public String removeKdigits(String num, int k) {
        StringBuilder st = new StringBuilder();          // kept digits, non-decreasing
        for (char c : num.toCharArray()) {
            while (k > 0 && st.length() > 0 && st.charAt(st.length() - 1) > c) {
                st.setLength(st.length() - 1);           // a bigger digit before a smaller one: drop it
                k--;
            }
            st.append(c);
        }
        st.setLength(st.length() - k);                   // leftover removals: drop the largest, at the end
        int i = 0;
        while (i < st.length() - 1 && st.charAt(i) == '0') i++;   // strip leading zeros, keep one digit
        String res = st.substring(i);
        return res.isEmpty() ? "0" : res;
    }
}
```
:::

::: practice basic-calculator-ii
@hint
`*` aur `/` ka kaam turant ho sakta hai (pichhle number ke saath), `+` aur `-` ka kaam end tak taal sakte ho. Har number ko uske **pehle wale** operator ke saath dekho.
@approach
Stack with operator precedence. `op = '+'` se shuru karo (pehle number ke liye). Number poora padh lo (multi-digit). Jab operator aaye ya string khatam ho, pichhle `op` ke hisaab se:
- `+` → push `num`; `-` → push `-num`
- `*` → `push(pop() * num)`; `/` → `push(pop() / num)` (Java truncate karta hai, wahi chahiye)

Phir `op` = naya operator, `num = 0`. Spaces skip. End mein stack ka sum. Stack ki jagah sirf "last term" variable rakh ke O(1) space bhi ho jaata hai.

Time: O(n). Space: O(n) (O(1) with the last-term trick).

```java
class Solution {
    public int calculate(String s) {
        Deque<Integer> terms = new ArrayDeque<>();       // terms to be added at the end
        int num = 0;
        char op = '+';                                   // operator BEFORE the current number
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isDigit(c)) num = num * 10 + (c - '0');
            if ((!Character.isDigit(c) && c != ' ') || i == s.length() - 1) {
                switch (op) {
                    case '+' -> terms.push(num);
                    case '-' -> terms.push(-num);
                    case '*' -> terms.push(terms.pop() * num);
                    default -> terms.push(terms.pop() / num);
                }
                op = c;
                num = 0;
            }
        }
        int sum = 0;
        for (int t : terms) sum += t;
        return sum;
    }
}
```
:::

::: practice sum-of-subarray-minimums
@hint
Subarrays pe loop mat karo. Har `arr[i]` se poocho: "main kitne subarrays ka minimum hoon?" Left aur right mein kahan tak ja sakte ho? Barabar values ka kya?
@approach
Monotonic stack contribution (concept section dekho). `arr[i]` ka count = `(i - prevLess) × (nextLessOrEqual - i)`, jahan left side **strictly smaller** aur right side **smaller-or-equal** hai, taaki barabar minimums wala har subarray sirf ek baar gina jaaye. Answer = Σ `arr[i] × count` mod 10^9 + 7.

Ek hi pass: increasing stack, `while arr[top] >= cur` pop. Jo `mid` pop hua, uska right boundary `i` (pehla `<=` element) aur left boundary pop ke baad wala top (pehla strictly chhota). End mein sentinel (`i = n`, value `Integer.MIN_VALUE`) sab ko pop kar deta hai. Single pass mein dono sides apne aap opposite strictness ki hoti hain (`>=` ki jagah `>` likho toh bas strict aur non-strict sides aapas mein badal jaati hain, answer phir bhi sahi). Double count ka bug tab aata hai jab prev aur next do alag loops mein same comparison se nikaalo. Product `long` mein lo: `arr[mid] × left × right` ~10^13 tak jaa sakta hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public int sumSubarrayMins(int[] arr) {
        final long MOD = 1_000_000_007L;
        int n = arr.length;
        long sum = 0;
        Deque<Integer> stack = new ArrayDeque<>();              // indices, values strictly increasing
        for (int i = 0; i <= n; i++) {
            int cur = (i == n) ? Integer.MIN_VALUE : arr[i];    // sentinel pops everything at the end
            while (!stack.isEmpty() && arr[stack.peek()] >= cur) {
                int mid = stack.pop();
                int left = stack.isEmpty() ? -1 : stack.peek(); // previous strictly smaller
                // i = next smaller-or-equal, so a tie is owned only by its rightmost copy
                sum = (sum + (long) arr[mid] * (mid - left) * (i - mid)) % MOD;
            }
            stack.push(i);
        }
        return (int) sum;
    }
}
```
:::

::: practice maximal-rectangle
@hint
Har row ko "zameen" maan lo. Us row tak har column mein upar ki taraf kitne lagaataar `'1'` hain? Ye ek histogram hai.
@approach
Histogram per row + monotonic stack. `heights[j]` = current row pe khatam hone wale lagaataar `'1'` ki ginti column `j` mein: `'1'` → `heights[j] + 1`, `'0'` → 0. Har row ke baad Largest Rectangle in Histogram chalao aur max lo. Koi bhi all-ones rectangle kisi na kisi row pe "khada" hai, toh us row ke histogram mein pakda jaayega.

Time: O(rows × cols) — har row pe O(cols) histogram. Space: O(cols).

```java
class Solution {
    public int maximalRectangle(char[][] matrix) {
        int cols = matrix[0].length, best = 0;
        int[] heights = new int[cols];
        for (char[] row : matrix) {
            for (int j = 0; j < cols; j++) {
                heights[j] = row[j] == '1' ? heights[j] + 1 : 0;   // consecutive 1s ending at this row
            }
            best = Math.max(best, largestRectangle(heights));
        }
        return best;
    }

    private int largestRectangle(int[] h) {
        int n = h.length, best = 0;
        int[] st = new int[n + 1];                    // array stack of indices, heights increasing
        int top = -1;
        for (int i = 0; i <= n; i++) {
            int cur = (i == n) ? 0 : h[i];            // sentinel
            while (top >= 0 && h[st[top]] >= cur) {
                int height = h[st[top--]];
                int left = top >= 0 ? st[top] : -1;
                best = Math.max(best, height * (i - left - 1));
            }
            st[++top] = i;
        }
        return best;
    }
}
```
:::

::: practice implement-stack-using-queues
@hint
Queue mein naya element peeche jaata hai, lekin stack ko woh aage chahiye. Push ke baad baaki saare elements ko ek-ek karke peeche bhej do toh?
@approach
Queue rotation. Ek hi queue. `push(x)`: `x` offer karo, phir `size - 1` baar `offer(poll())` karo. Ab `x` front pe hai aur baaki purane order mein uske peeche, yaani queue ka front = stack ka top. `pop` = `poll`, `top` = `peek`, `empty` = `isEmpty`.

Push O(n) aur baaki O(1). (Ulta bhi kar sakte ho: push O(1), pop pe rotate.)

Time: push O(n), pop/top/empty O(1). Space: O(n).

```java
class MyStack {
    private final Queue<Integer> q = new ArrayDeque<>();

    public MyStack() {}

    public void push(int x) {
        q.offer(x);
        for (int i = 1; i < q.size(); i++) q.offer(q.poll());   // rotate: x moves to the front
    }

    public int pop() {
        return q.poll();
    }

    public int top() {
        return q.peek();
    }

    public boolean empty() {
        return q.isEmpty();
    }
}
```
:::

::: practice online-stock-span
@hint
Aaj ka price jin pichhle dino ke price se bada ya barabar hai, unke "span" ka kaam aaj ke span mein aa gaya. Unhe yaad rakhne ki zaroorat ab bhi hai?
@approach
Monotonic stack with counts. Stack mein `{price, span}`, prices bottom → top strictly decreasing. `next(price)`: `span = 1`, phir jab tak top ka price `<= price` hai, uska span jod do aur pop. Phir `{price, span}` push. Popped din ab kabhi kisi ke span ki "deewar" nahi banenge, kyunki aaj ka price unse bada ya barabar hai aur aaj unke baad hai. Unka span aaj ke span mein absorb ho gaya.

Online hai (har call pe ek price), isliye indices ki jagah span store karte hain.

Time: amortised O(1) per call. Space: O(n).

```java
class StockSpanner {
    private final Deque<int[]> stack = new ArrayDeque<>();   // {price, span}, prices strictly decreasing bottom -> top

    public StockSpanner() {}

    public int next(int price) {
        int span = 1;
        while (!stack.isEmpty() && stack.peek()[0] <= price) {
            span += stack.pop()[1];                  // absorb the days the popped price already covered
        }
        stack.push(new int[]{price, span});
        return span;
    }
}
```
:::

::: practice simplify-path
@hint
Path ko `/` se tod do. Har hissa ya toh directory mein andar jaata hai, ya ek level upar, ya kuch nahi karta.
@approach
Stack of directories. `path.split("/")` ke har part pe:
- `""` (do `//` ke beech) ya `"."` → skip.
- `".."` → stack khaali nahi hai toh pop (root ke upar nahi ja sakte).
- Baaki sab (`"..."` bhi) → directory name, push.

Answer = `"/" + saare names "/" se jode hue` (root se leaf order mein). Deque ke `offerLast`/`pollLast` use karo taaki iteration order root → leaf rahe aur `String.join` seedha chale.

Time: O(n). Space: O(n).

```java
class Solution {
    public String simplifyPath(String path) {
        Deque<String> dirs = new ArrayDeque<>();
        for (String part : path.split("/")) {
            if (part.isEmpty() || part.equals(".")) continue;      // "//" or "." changes nothing
            if (part.equals("..")) {
                if (!dirs.isEmpty()) dirs.pollLast();              // go up, never above root
            } else {
                dirs.offerLast(part);                              // a real name, even "..."
            }
        }
        return "/" + String.join("/", dirs);                       // iterates first (root) to last
    }
}
```
:::

::: practice baseball-game
@hint
`"C"` pichhla score cancel karta hai, `"D"` aur `"+"` pichhle ek-do scores dekhte hain. "Pichhla" = sabse recent = stack ka top.
@approach
Stack simulation. Number → push. `"C"` → pop. `"D"` → `push(2 × peek())`. `"+"` → top do scores ka sum push: pehle top pop karke yaad rakho, neeche wala peek karo, top wapas push, phir sum push. End mein stack ka sum.

Time: O(n). Space: O(n).

```java
class Solution {
    public int calPoints(String[] operations) {
        Deque<Integer> scores = new ArrayDeque<>();
        for (String op : operations) {
            switch (op) {
                case "+" -> {
                    int last = scores.pop(), prev = scores.peek();
                    scores.push(last);
                    scores.push(last + prev);
                }
                case "D" -> scores.push(2 * scores.peek());
                case "C" -> scores.pop();
                default -> scores.push(Integer.parseInt(op));
            }
        }
        int sum = 0;
        for (int s : scores) sum += s;
        return sum;
    }
}
```
:::

::: practice remove-all-adjacent-duplicates-in-string
@hint
`"abba"` mein `bb` hate toh do `a` padosi ban jaate hain. Naya padosi hamesha "ab tak bache hue string ka aakhri character" hai.
@approach
Stack cancel pairs. `StringBuilder` ko stack banao: current char top ke barabar hai toh pop (pair cancel), warna append. End mein builder hi answer, already sahi order mein.

Time: O(n). Space: O(n).

```java
class Solution {
    public String removeDuplicates(String s) {
        StringBuilder sb = new StringBuilder();          // used as a stack
        for (char c : s.toCharArray()) {
            int n = sb.length();
            if (n > 0 && sb.charAt(n - 1) == c) sb.setLength(n - 1);   // pair cancels
            else sb.append(c);
        }
        return sb.toString();
    }
}
```
:::

::: practice remove-all-adjacent-duplicates-in-string-ii
@hint
Ab pair nahi, `k` same characters ek saath hatte hain. Top pe sirf character kaafi nahi, ye bhi chahiye ki woh lagaataar kitni baar aaya hai.
@approach
Stack with counts. Har bache character ke saath uske run ki length rakho (`run[j]` = builder ke index `j` pe khatam hone wala equal-chars run). Naya char append karo; pichhla char same hai toh `run = pichhla run + 1`, warna 1. Run `k` ho gaya toh builder se aakhri `k` chars hata do. Hatne ke baad naya top apna purana run count yaad rakhta hai, toh chain reactions apne aap handle hote hain.

Time: O(n). Space: O(n).

```java
class Solution {
    public String removeDuplicates(String s, int k) {
        StringBuilder sb = new StringBuilder();
        int[] run = new int[s.length()];          // run[j] = length of the equal-char run ending at sb[j]
        for (char c : s.toCharArray()) {
            int n = sb.length();
            sb.append(c);
            run[n] = (n > 0 && sb.charAt(n - 1) == c) ? run[n - 1] + 1 : 1;
            if (run[n] == k) sb.setLength(n + 1 - k);   // drop the k equal characters
        }
        return sb.toString();
    }
}
```
:::

::: practice make-the-string-great
@hint
Same letter, alag case (`'a'` aur `'A'`) agal-bagal ho toh dono hatte hain. ASCII mein unka farak kitna hai?
@approach
Stack cancel pairs. Builder as stack: top aur current char ka absolute difference 32 hai (`'a' - 'A' == 32`) toh pop, warna append. Ye check "same letter, opposite case" ko exactly pakadta hai, kyunki do alag letters ka farak 32 sirf tab hota hai jab woh same letter ke do cases hon (letters 26 hi hain).

Time: O(n). Space: O(n).

```java
class Solution {
    public String makeGood(String s) {
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            int n = sb.length();
            if (n > 0 && Math.abs(sb.charAt(n - 1) - c) == 32) sb.setLength(n - 1);   // e.g. 'a' next to 'A'
            else sb.append(c);
        }
        return sb.toString();
    }
}
```
:::

::: practice minimum-add-to-make-parentheses-valid
@hint
Ek hi type ka bracket hai, toh stack mein sirf `(` hi jaayenge. Kya poora stack chahiye, ya sirf uski size?
@approach
Balance counter. `open` = abhi tak ke unmatched `(`. `(` → `open++`. `)` → `open > 0` ho toh match (`open--`), warna ye `)` akela hai: iske liye ek `(` add karna padega (`add++`). End mein bache `open` ko bhi ek-ek `)` chahiye. Answer = `add + open`.

Time: O(n). Space: O(1).

```java
class Solution {
    public int minAddToMakeValid(String s) {
        int open = 0, add = 0;              // open = unmatched '(' so far; add = ')' with nothing to match
        for (char c : s.toCharArray()) {
            if (c == '(') open++;
            else if (open > 0) open--;
            else add++;                     // must insert a '(' before this ')'
        }
        return add + open;                  // every leftover '(' needs a ')'
    }
}
```
:::

::: practice minimum-remove-to-make-valid-parentheses
@hint
Kaunse brackets hatane hain, ye jaanne ke liye unki **position** chahiye. Unmatched `)` scan karte hi dikh jaate hain; unmatched `(` kab pata chalte hain?
@approach
Stack of indices. Ek pass: `(` ka index push. `)` aaya aur stack khaali → ye `)` unmatched, mark karo; warna pop (match). Loop ke baad stack mein bache indices unmatched `(` hain, unhe bhi mark karo. Marked characters chhod ke string banao. Har unmatched bracket ko hatana zaroori hai aur kaafi bhi, toh ye minimum removal hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public String minRemoveToMakeValid(String s) {
        char[] a = s.toCharArray();
        Deque<Integer> open = new ArrayDeque<>();        // indices of '(' not matched yet
        for (int i = 0; i < a.length; i++) {
            if (a[i] == '(') {
                open.push(i);
            } else if (a[i] == ')') {
                if (open.isEmpty()) a[i] = '*';          // unmatched ')': mark for removal
                else open.pop();
            }
        }
        while (!open.isEmpty()) a[open.pop()] = '*';     // leftover '(' are unmatched too
        StringBuilder sb = new StringBuilder();
        for (char c : a) if (c != '*') sb.append(c);
        return sb.toString();
    }
}
```
:::

::: practice score-of-parentheses
@hint
Har `(` ek naya level kholta hai jiska score 0 se shuru hota hai. `)` pe andar wale level ka score bahar wale level mein kaise jodoge?
@approach
Stack depth scoring. Stack mein har khule level ka ab tak ka score; shuru mein bahar wala level 0. `(` → push 0. `)` → `inner = pop`; is pair ka score = `inner == 0 ? 1 : 2 × inner` (`"()"` = 1, `"(A)"` = 2A); ye bahar wale level ke score mein jodo (`"AB"` = A + B). End mein bacha ek value answer.

Bonus O(1) space: har `"()"` jo depth `d` pe hai, `2^d` deta hai. Depth track karo aur jab `)` ke theek pehle `(` ho, `1 << depth` jodo.

Time: O(n). Space: O(n).

```java
class Solution {
    public int scoreOfParentheses(String s) {
        Deque<Integer> stack = new ArrayDeque<>();
        stack.push(0);                                   // score of the outermost level
        for (char c : s.toCharArray()) {
            if (c == '(') {
                stack.push(0);                           // a new inner level starts at 0
            } else {
                int inner = stack.pop();
                int score = inner == 0 ? 1 : 2 * inner;  // "()" = 1, "(A)" = 2 * A
                stack.push(stack.pop() + score);         // "AB" = A + B
            }
        }
        return stack.pop();
    }
}
```
:::

::: practice design-circular-queue
@hint
Fixed size array mein front aur rear dono aage badhte hain aur end pe wapas 0 pe aa jaate hain. "Full" aur "empty" mein farak kaise karoge?
@approach
Array ring buffer. `buf[k]`, `head` (front ka index) aur `size`. `enQueue`: full ho toh false, warna `buf[(head + size) % k] = value`, `size++`. `deQueue`: empty ho toh false, warna `head = (head + 1) % k`, `size--`. `Front` = `buf[head]`, `Rear` = `buf[(head + size - 1) % k]` (empty pe −1). `size` ki wajah se full (`size == k`) aur empty (`size == 0`) mein koi confusion nahi.

Time: O(1) har operation. Space: O(k).

```java
class MyCircularQueue {
    private final int[] buf;
    private int head = 0, size = 0;

    public MyCircularQueue(int k) {
        buf = new int[k];
    }

    public boolean enQueue(int value) {
        if (isFull()) return false;
        buf[(head + size) % buf.length] = value;     // slot right after the rear, wrapping around
        size++;
        return true;
    }

    public boolean deQueue() {
        if (isEmpty()) return false;
        head = (head + 1) % buf.length;
        size--;
        return true;
    }

    public int Front() {
        return isEmpty() ? -1 : buf[head];
    }

    public int Rear() {
        return isEmpty() ? -1 : buf[(head + size - 1) % buf.length];
    }

    public boolean isEmpty() {
        return size == 0;
    }

    public boolean isFull() {
        return size == buf.length;
    }
}
```
:::

::: practice number-of-recent-calls
@hint
Pings badhte hue time pe aate hain. Jo ping ab `[t − 3000, t]` se bahar ho gaya, kya woh kabhi wapas range mein aayega?
@approach
Queue sliding time window. Har `ping(t)` pe `t` queue ke peeche daalo, phir front se woh saare times nikaalo jo `t - 3000` se chhote hain. Time hamesha badhta hai, toh nikla hua ping kabhi wapas kaam ka nahi. Queue size = answer. Ye fixed-time-window rate limiter ka core hai.

Time: amortised O(1) per ping (har ping ek baar andar, ek baar bahar). Space: O(W), jahan W = 3000 ms window mein pings ki max ginti.

```java
class RecentCounter {
    private final Queue<Integer> q = new ArrayDeque<>();

    public RecentCounter() {}

    public int ping(int t) {
        q.offer(t);
        while (q.peek() < t - 3000) q.poll();    // too old for [t - 3000, t]
        return q.size();
    }
}
```
:::

::: practice removing-stars-from-a-string
@hint
Har `*` apne left ka sabse paas wala bacha hua character mitaata hai. "Sabse paas wala bacha hua" = ?
@approach
Stack simulation. Builder as stack: letter → append, `*` → aakhri character hatao (`setLength(len - 1)`). Problem guarantee karta hai ki har `*` ke left mein hatane ko kuch hoga. End mein builder hi answer.

Time: O(n). Space: O(n).

```java
class Solution {
    public String removeStars(String s) {
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            if (c == '*') sb.setLength(sb.length() - 1);   // remove the closest remaining char on the left
            else sb.append(c);
        }
        return sb.toString();
    }
}
```
:::

::: practice dota2-senate
@hint
Har senator ke liye best move: **agle** opponent ko ban karna jiski baari sabse pehle aane wali hai. Dono parties ke senators ko unki baari ke order mein kaise rakhoge?
@approach
Two queues simulation. Radiant aur Dire ke indices alag queues mein. Har step dono fronts compare karo: jiska index chhota hai, uski baari pehle hai, toh woh doosre ke front ko ban karta hai (woh queue se gaya). Jeetne wala agle round mein phir aayega, toh use `index + n` ke saath apni queue ke peeche daalo (`+ n` se round order bana rehta hai). Jiski queue pehle khaali, woh haara.

Time: O(n) — har comparison mein ek senator hamesha ke liye ban hota hai. Space: O(n).

```java
class Solution {
    public String predictPartyVictory(String senate) {
        int n = senate.length();
        Queue<Integer> radiant = new ArrayDeque<>(), dire = new ArrayDeque<>();
        for (int i = 0; i < n; i++) {
            if (senate.charAt(i) == 'R') radiant.offer(i);
            else dire.offer(i);
        }
        while (!radiant.isEmpty() && !dire.isEmpty()) {
            int r = radiant.poll(), d = dire.poll();
            if (r < d) radiant.offer(r + n);     // r acts first, bans d, and votes again next round
            else dire.offer(d + n);
        }
        return radiant.isEmpty() ? "Dire" : "Radiant";
    }
}
```
:::

::: practice basic-calculator
@hint
Sirf `+`, `-` aur brackets hain. Bracket ke andar ka result bahar kaise jaayega? `(` ke waqt kya yaad rakhna padega?
@approach
Stack for signs & parentheses. Running `result`, current `sign` (+1/−1), aur `num` (multi-digit). `+`/`-` → `result += sign × num`, `num = 0`, naya `sign`. `(` → `result` aur `sign` dono push, phir `result = 0, sign = 1` (andar fresh start). `)` → `result += sign × num`, phir `result = popSign × result + popResult`. End mein `result + sign × num`.

Unary minus (`"-(2+3)"`, `"-2"`) apne aap chal jaata hai: `-` bas `sign = -1` set karta hai aur `result` mein 0 judta hai.

Time: O(n). Space: O(n) — nesting depth jitna.

```java
class Solution {
    public int calculate(String s) {
        Deque<Integer> stack = new ArrayDeque<>();   // saved (result, sign) for every open '('
        int result = 0, sign = 1, num = 0;
        for (char c : s.toCharArray()) {
            if (Character.isDigit(c)) {
                num = num * 10 + (c - '0');
            } else if (c == '+' || c == '-') {
                result += sign * num;
                num = 0;
                sign = (c == '+') ? 1 : -1;
            } else if (c == '(') {
                stack.push(result);                  // what was computed outside
                stack.push(sign);                    // the sign in front of this '('
                result = 0;
                sign = 1;
            } else if (c == ')') {
                result += sign * num;
                num = 0;
                result = stack.pop() * result;       // apply the sign before '('
                result += stack.pop();               // add the outer result
            }                                        // spaces are ignored
        }
        return result + sign * num;
    }
}
```
:::

::: practice longest-valid-parentheses
@hint
Indices push karo. Valid substring ki length nikaalne ke liye "is valid run ke theek pehle wala index" chahiye. Shuru mein woh kya hoga?
@approach
Stack of indices with a base. Stack mein shuru mein `-1` (base: valid run ke theek pehle ki position). `(` → index push. `)` → pop. Ab stack khaali ho gaya toh ye `)` unmatched hai, ye naya base ban jaata hai (push `i`). Warna `i - peek()` ek valid run ki length hai, max lo.

Alternative O(1) space: left-to-right aur right-to-left do passes mein `open`/`close` counters (barabar hon toh length record, galat direction mein zyada ho jaayein toh reset).

Time: O(n). Space: O(n).

```java
class Solution {
    public int longestValidParentheses(String s) {
        Deque<Integer> stack = new ArrayDeque<>();
        stack.push(-1);                                   // index just before the current valid run
        int best = 0;
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == '(') {
                stack.push(i);
            } else {
                stack.pop();                              // match the latest '(' (or drop the base)
                if (stack.isEmpty()) stack.push(i);       // unmatched ')': new base
                else best = Math.max(best, i - stack.peek());
            }
        }
        return best;
    }
}
```
:::

::: practice 132-pattern
@hint
Right se left chalo. Kisi bhi point pe "2" ke liye sabse achha candidate kaun hai: woh sabse bada value jiske left mein usse bada "3" mil chuka hai. Ab "1" ko bas usse chhota hona hai.
@approach
Monotonic stack from right. Right se left chalo, stack mein "3" ke candidates (bottom → top decreasing). `two` = ab tak ka best "2" (shuru mein `Integer.MIN_VALUE`). Har `nums[i]`:
1. `nums[i] < two` → `nums[i]` "1" hai, answer true.
2. Jab tak top `< nums[i]` hai, pop karo aur `two = popped`: ye values ab "2" ban sakti hain, kyunki `nums[i]` unke left mein hai aur unse bada hai (woh "3" hai).
3. `nums[i]` push.

`two` kabhi ghatta nahi, aur ek valid (3, 2) pair ke saath sabse bada "2" rakhna "1" ke liye sabse aasaan target hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public boolean find132pattern(int[] nums) {
        Deque<Integer> stack = new ArrayDeque<>();      // candidates for "3", decreasing bottom -> top
        int two = Integer.MIN_VALUE;                    // largest "2" seen with a bigger "3" to its left
        for (int i = nums.length - 1; i >= 0; i--) {
            if (nums[i] < two) return true;             // nums[i] is the "1"
            while (!stack.isEmpty() && stack.peek() < nums[i]) two = stack.pop();
            stack.push(nums[i]);
        }
        return false;
    }
}
```
:::

::: practice shortest-subarray-with-sum-at-least-k
@hint
Negatives allowed hain, toh sliding window kaam nahi karega. Prefix sums pe socho: `P[i] - P[j] >= k` aur `i - j` minimum. Kaunse `j` kabhi kaam ke nahi?
@approach
Monotonic deque on prefix sums (concept section). `P[0] = 0`, `P[i+1] = P[i] + nums[i]` (`long`). Deque mein start candidates `j`, `P[j]` front → back increasing. Har `i = 0..n`:
1. Jab tak `P[i] - P[front] >= k`: answer `i - front` record karo, front hatao (aage wale `i` isse sirf lambi subarray denge).
2. Jab tak `P[back] >= P[i]`: back hatao (`i` baad mein hai aur chhota/barabar prefix hai, hamesha behtar start).
3. `i` ko back pe daalo.

Koi answer na mile toh −1.

Time: O(n). Space: O(n).

```java
class Solution {
    public int shortestSubarray(int[] nums, int k) {
        int n = nums.length;
        long[] pre = new long[n + 1];                         // pre[i] = sum of nums[0..i-1]
        for (int i = 0; i < n; i++) pre[i + 1] = pre[i] + nums[i];
        Deque<Integer> dq = new ArrayDeque<>();               // start candidates, pre[] increasing front -> back
        int best = n + 1;
        for (int i = 0; i <= n; i++) {
            while (!dq.isEmpty() && pre[i] - pre[dq.peekFirst()] >= k) {
                best = Math.min(best, i - dq.pollFirst());    // later ends would only be longer
            }
            while (!dq.isEmpty() && pre[dq.peekLast()] >= pre[i]) dq.pollLast();  // i is a later, lower start
            dq.offerLast(i);
        }
        return best == n + 1 ? -1 : best;
    }
}
```
:::

::: practice validate-stack-sequences
@hint
Ek asli stack lo aur `pushed` ko order mein push karte jao. Kab pop karna chahiye? Greedy socho.
@approach
Stack simulation. `pushed` ka har element push karo, phir **jab tak** top `popped[j]` ke barabar hai, pop karo aur `j++`. Greedy safe hai: agar top abhi hi wahi element hai jo next pop hona chahiye, toh use abhi pop na karna kabhi madad nahi karta (uske upar kuch aur push ho gaya toh woh phir kabhi nahi nikal paayega). End mein stack khaali → valid.

Time: O(n). Space: O(n).

```java
class Solution {
    public boolean validateStackSequences(int[] pushed, int[] popped) {
        Deque<Integer> stack = new ArrayDeque<>();
        int j = 0;                                        // next value that must be popped
        for (int x : pushed) {
            stack.push(x);
            while (!stack.isEmpty() && stack.peek() == popped[j]) {   // Integer vs int: unboxed, safe
                stack.pop();
                j++;
            }
        }
        return stack.isEmpty();
    }
}
```
:::

::: quiz
@q Ye code kya print karega?
```java nocheck
Deque<Integer> dq = new ArrayDeque<>();
dq.push(1);
dq.push(2);
dq.offer(3);
System.out.println(dq.poll() + " " + dq.peekLast());
```
@options
- 1 3
- 2 3
- 3 1
- 2 1
@answer 2
@explain `push` front pe daalta hai, `offer` back pe. push(1) → [1], push(2) → [2, 1], offer(3) → [2, 1, 3]. `poll()` front se nikaalta hai → 2, aur `peekLast()` → 3. Isiliye ek `ArrayDeque` pe stack aur queue methods mix mat karo.
:::

::: quiz
@q `Deque<Integer> st = new ArrayDeque<>();` (khaali). Inmein se kaunsa statement exception **nahi** phenkega?
@options
- `int a = st.pop();`
- `int b = st.peek();`
- `Integer c = st.poll();`
- `st.push(null);`
@answer 3
@explain `pop()` khaali pe `NoSuchElementException` deta hai. `peek()` `null` deta hai, lekin `int` mein unbox karte hi `NullPointerException`. `ArrayDeque` `null` element allow nahi karta, toh `push(null)` bhi NPE. Sirf `poll()` ka `null` ek `Integer` variable mein chupchaap aa jaata hai.
:::

::: quiz
@q Next greater element template mein (pop jab tak `nums[top] < nums[i]`), stack ke values bottom → top kis order mein rehte hain?
@options
- Increasing (chhote neeche, bade upar)
- Non-increasing (bade neeche, chhote upar; barabar wale saath reh sakte hain)
- Strictly decreasing, barabar values kabhi saath nahi
- Koi fixed order nahi
@answer 2
@explain `nums[i]` push hone se pehle usse **strictly chhote** sab pop ho jaate hain, toh woh apne se bade ya barabar element ke upar baithta hai. Barabar wala pop nahi hota (condition `<` hai), isliye order non-increasing hai, strictly decreasing nahi.
:::

::: quiz
@q Monotonic stack ke `for` loop ke andar ek `while` loop hai jo pop karta hai. n elements ke liye poore algorithm mein `while` ki body total kitni baar chal sakti hai?
@options
- Zyada se zyada n baar, kyunki har index sirf ek baar push hota hai aur ek baar hi pop ho sakta hai
- n²/2 baar (decreasing array pe)
- n log n baar
- k × n baar, k = stack ki max size
@answer 1
@explain Har `while` iteration ek pop hai, aur har index ek hi baar push hota hai, toh total pops ≤ n. Kisi ek `i` pe `while` lamba chal sakta hai, lekin woh un pops ka kharcha hai jo dobara nahi honge. Isliye poora algorithm amortised O(n) hai.
:::

::: quiz
@q Largest Rectangle in Histogram, `heights = [2,1,5,6,2,3]`. Index 4 (height 2) process karte waqt stack mein indices `[1, 2, 3]` hain. Kaunse areas calculate honge?
@options
- 6 aur 10
- Sirf 6
- 6 aur 5
- 12 aur 10
@answer 1
@explain Bar 3 (height 6) pop: left boundary index 2, width 4 − 2 − 1 = 1, area 6. Bar 2 (height 5) pop: left boundary index 1, width 4 − 1 − 1 = 2, area 10. Bar 1 (height 1) < 2, toh ruk gaye. 10 hi final answer hai.
:::

::: quiz
@q Sliding Window Maximum, `nums = [1, 3, -1, -3, 5]`, `k = 3`. Index 3 process hone ke baad deque mein kaunse **values** hain (front → back)?
@options
- [3, −1, −3]
- [3]
- [−1, −3]
- [1, 3, −1, −3]
@answer 1
@explain i = 0: [1]. i = 1: 3 aaya, 1 ≤ 3 pop → [3]. i = 2: [3, −1]. i = 3: front index 1 abhi window [1..3] mein hai, aur −3 se koi chhota back pe nahi → [3, −1, −3]. Front 3 = window max. Index 4 (value 5) pe front expire hoga aur 5 baaki sabko pop kar dega.
:::

::: quiz
@q Sum of Subarray Minimums mein kisi ne **dono** sides strictly smaller use kiye (left: previous strictly smaller, right: next strictly smaller). `arr = [2, 2]` pe ye formula kya dega? (Sahi answer 6 hai.)
@options
- 6
- 8
- 4
- 2
@answer 2
@explain Index 0: left 1, right 2 (koi strictly chhota nahi, n = 2) → 2 × 1 × 2 = 4. Index 1: left 2, right 1 → 2 × 2 × 1 = 4. Total 8: subarray [2, 2] dono ke count mein aa gaya. Fix: ek side strict, doosri non-strict (`<=`), taaki tie sirf ek owner ko mile.
:::

::: quiz
@q RPN evaluate karte waqt kisi ne `-` ke liye `stack.push(stack.pop() - stack.pop());` likha. `["5", "2", "-", "3", "*"]` pe kya milega?
@options
- 9
- −9
- 3
- −3
@answer 2
@explain Pehla `pop()` 2 deta hai (right operand), doosra 5. Code `2 - 5 = -3` karta hai, phir `-3 × 3 = -9`. Sahi answer (5 − 2) × 3 = 9 hai. Pehle `b = pop()`, phir `a = pop()`, aur `a - b` push karo.
:::

::: quiz
@q Queue using two stacks (`in` aur `out`, transfer sirf jab `out` khaali ho). Ek akele `pop()` ka worst case, aur n operations ka total, kya hai?
@options
- O(1) aur O(n)
- O(n) aur O(n)
- O(n) aur O(n²)
- O(log n) aur O(n log n)
@answer 2
@explain Transfer wale pop mein `in` ke saare elements move hote hain, toh ek pop O(n) ho sakta hai. Lekin har element zindagi mein sirf ek baar transfer hota hai, toh n operations ka total O(n): amortised O(1) per operation.
:::

::: quiz
@q Har element ke liye uske **left** mein sabse paas wala strictly chhota element chahiye. Kaunsa approach sahi hai?
@options
- Left se right chalo, increasing stack; pop jab tak `nums[top] >= nums[i]`, phir top (ya −1) hi `i` ka answer, phir `i` push
- Left se right chalo, decreasing stack; pop jab tak `nums[top] < nums[i]`, popped index ka answer `i`
- Size k ka monotonic deque
- Array sort karke binary search
@answer 1
@explain Previous smaller ke liye apne se bade ya barabar sab pop karo; jo bacha top hai woh left mein sabse paas wala strictly chhota hai. Doosra option next **greater** deta hai. Sort karne se positions (left/right) ka order hi kho jaata hai.
:::

::: drill w-sq-stack-array
@problem
Fixed capacity wala ek stack khud likho, andar ek `int[]` array use karke (Java ka `Stack`/`ArrayDeque` nahi). Operations: `push(x)` (bhar gaya ho toh `false` lautao), `pop()` aur `peek()` (khaali ho toh `-1` lautao), `size()`, `isEmpty()`.

| Operations (capacity 3) | Output |
|---|---|
| push 10, 20, 30, 40 | true, true, true, false |
| peek, pop, pop | 30, 30, 20 |
| size, pop, isEmpty, pop | 1, 10, true, -1 |
@hint
Ek `top` index rakho jo last bhare hue slot pe ho. Khaali stack mein `top = -1`.
@solution
`top` shuru mein -1. Push: `top + 1 == capacity` toh full, warna `arr[++top] = x`. Pop: empty hai toh -1, warna `arr[top--]`. Peek: `arr[top]`. Size: `top + 1`. Trap: `++top` aur `top++` ka farak. Push mein pehle badhao phir likho, pop mein pehle padho phir ghatao. (Asli code mein -1 lautane ki jagah exception phenkna better hai, kyunki -1 khud ek valid value ho sakti hai.)

```java run
public class Main {
    static class ArrayStack {
        private final int[] arr;
        private int top = -1; // index of the top element, -1 when empty

        ArrayStack(int capacity) { arr = new int[capacity]; }

        boolean push(int x) {
            if (top + 1 == arr.length) return false; // overflow
            arr[++top] = x;
            return true;
        }

        int pop() {
            if (top == -1) return -1;                // underflow
            return arr[top--];
        }

        int peek() { return top == -1 ? -1 : arr[top]; }
        int size() { return top + 1; }
        boolean isEmpty() { return top == -1; }
    }

    public static void main(String[] args) {
        ArrayStack s = new ArrayStack(3);
        for (int x : new int[]{10, 20, 30, 40}) System.out.println("push " + x + ": " + s.push(x));
        System.out.println("peek: " + s.peek());
        System.out.println("pop: " + s.pop());
        System.out.println("pop: " + s.pop());
        System.out.println("size: " + s.size());
        System.out.println("pop: " + s.pop());
        System.out.println("isEmpty: " + s.isEmpty());
        System.out.println("pop on empty: " + s.pop());
    }
}
```

```output
push 10: true
push 20: true
push 30: true
push 40: false
peek: 30
pop: 30
pop: 20
size: 1
pop: 10
isEmpty: true
pop on empty: -1
```

Time: har operation O(1). Space: O(capacity).
:::

::: drill w-sq-queue-array
@problem
Fixed capacity wali queue ek `int[]` array pe banao, **circular** tareeke se, taaki aage se nikle hue slots dobara use ho sakein. Operations: `enqueue(x)` (full ho toh `false`), `dequeue()` aur `front()` (khaali ho toh `-1`), `isEmpty()`.

| Operations (capacity 3) | Output |
|---|---|
| enqueue 1, 2, 3, 4 | true, true, true, false |
| dequeue, enqueue 4, front | 1, true, 2 |
| dequeue × 3, isEmpty, dequeue | 2, 3, 4, true, -1 |
@hint
`front` index aur `size` rakho. Agla khaali slot `(front + size) % capacity` hai. `%` hi "circle" banata hai.
@solution
Enqueue: `size == capacity` toh full; warna `arr[(front + size) % cap] = x; size++`. Dequeue: `x = arr[front]; front = (front + 1) % cap; size--`. Trap: `% cap` bhool jaana. Tab index array ke bahar chala jaata hai, ya simple (non-circular) queue mein aage ke khaali slots hamesha ke liye waste ho jaate hain. `size` alag rakhne se "full vs empty" ka confusion bhi khatam (dono mein front == rear hota hai).

```java run
public class Main {
    static class CircularQueue {
        private final int[] arr;
        private int front = 0, size = 0;

        CircularQueue(int capacity) { arr = new int[capacity]; }

        boolean enqueue(int x) {
            if (size == arr.length) return false;
            arr[(front + size) % arr.length] = x; // next free slot, wrapping around
            size++;
            return true;
        }

        int dequeue() {
            if (size == 0) return -1;
            int x = arr[front];
            front = (front + 1) % arr.length;
            size--;
            return x;
        }

        int front() { return size == 0 ? -1 : arr[front]; }
        boolean isEmpty() { return size == 0; }
    }

    public static void main(String[] args) {
        CircularQueue q = new CircularQueue(3);
        for (int x : new int[]{1, 2, 3, 4}) System.out.println("enqueue " + x + ": " + q.enqueue(x));
        System.out.println("dequeue: " + q.dequeue());
        System.out.println("enqueue 4: " + q.enqueue(4)); // reuses the freed slot 0
        System.out.println("front: " + q.front());
        for (int i = 0; i < 3; i++) System.out.println("dequeue: " + q.dequeue());
        System.out.println("isEmpty: " + q.isEmpty());
        System.out.println("dequeue on empty: " + q.dequeue());
    }
}
```

```output
enqueue 1: true
enqueue 2: true
enqueue 3: true
enqueue 4: false
dequeue: 1
enqueue 4: true
front: 2
dequeue: 2
dequeue: 3
dequeue: 4
isEmpty: true
dequeue on empty: -1
```

Time: har operation O(1). Space: O(capacity).
:::

::: drill w-sq-stack-linked-list
@problem
Linked list se ek stack banao jiski koi fixed capacity na ho. Operations: `push(x)`, `pop()` aur `peek()` (khaali ho toh `-1`), `size()`, `isEmpty()`.

| Operations | Output |
|---|---|
| push 1, 2, 3, peek | 3 |
| pop, pop, size, isEmpty | 3, 2, 1, false |
| pop, isEmpty, pop | 1, true, -1 |
@hint
Stack ka top = list ka head. Head pe insert aur head se delete dono O(1) hain.
@solution
Push: `head = new Node(x, head)`. Pop: `x = head.data; head = head.next`. Ek `size` counter saath rakho. Trap: top ko tail pe rakhna. Tab pop ke liye second-last node dhoondhna padega, jo O(n) hai.

```java run
public class Main {
    static class LinkedStack {
        private static class Node {
            int data;
            Node next;
            Node(int data, Node next) { this.data = data; this.next = next; }
        }

        private Node head; // top of the stack
        private int size;

        void push(int x) { head = new Node(x, head); size++; }

        int pop() {
            if (head == null) return -1;
            int x = head.data;
            head = head.next;
            size--;
            return x;
        }

        int peek() { return head == null ? -1 : head.data; }
        int size() { return size; }
        boolean isEmpty() { return head == null; }
    }

    public static void main(String[] args) {
        LinkedStack s = new LinkedStack();
        s.push(1);
        s.push(2);
        s.push(3);
        System.out.println("peek: " + s.peek());
        System.out.println("pop: " + s.pop());
        System.out.println("pop: " + s.pop());
        System.out.println("size: " + s.size());
        System.out.println("isEmpty: " + s.isEmpty());
        System.out.println("pop: " + s.pop());
        System.out.println("isEmpty: " + s.isEmpty());
        System.out.println("pop on empty: " + s.pop());
    }
}
```

```output
peek: 3
pop: 3
pop: 2
size: 1
isEmpty: false
pop: 1
isEmpty: true
pop on empty: -1
```

Time: har operation O(1). Space: O(n) nodes.
:::

::: drill w-sq-queue-linked-list
@problem
Linked list se ek queue banao (FIFO). Operations: `enqueue(x)`, `dequeue()` aur `front()` (khaali ho toh `-1`), `isEmpty()`. Khaali hone ke baad dobara enqueue bhi sahi chalna chahiye.

| Operations | Output |
|---|---|
| enqueue 10, 20, 30, front, dequeue | 10, 10 |
| enqueue 40, dequeue × 3 | 20, 30, 40 |
| isEmpty, dequeue, enqueue 50, front | true, -1, 50 |
@hint
Do pointer rakho: `head` (yahan se nikalo) aur `tail` (yahan jodo). Dono O(1).
@solution
Enqueue: naya node; queue khaali hai toh `head = tail = node`, warna `tail.next = node; tail = node`. Dequeue: `x = head.data; head = head.next`, aur agar `head` null ho gaya toh `tail = null` bhi karo. Trap: last element nikalne ke baad `tail` purane node pe atka reh jaata hai. Agla enqueue us mare hue node ke peeche judta hai aur queue ko kabhi dikhta hi nahi.

```java run
public class Main {
    static class LinkedQueue {
        private static class Node {
            int data;
            Node next;
            Node(int data) { this.data = data; }
        }

        private Node head, tail; // remove at head, add at tail

        void enqueue(int x) {
            Node node = new Node(x);
            if (tail == null) head = tail = node;
            else { tail.next = node; tail = node; }
        }

        int dequeue() {
            if (head == null) return -1;
            int x = head.data;
            head = head.next;
            if (head == null) tail = null; // queue became empty
            return x;
        }

        int front() { return head == null ? -1 : head.data; }
        boolean isEmpty() { return head == null; }
    }

    public static void main(String[] args) {
        LinkedQueue q = new LinkedQueue();
        q.enqueue(10);
        q.enqueue(20);
        q.enqueue(30);
        System.out.println("front: " + q.front());
        System.out.println("dequeue: " + q.dequeue());
        q.enqueue(40);
        for (int i = 0; i < 3; i++) System.out.println("dequeue: " + q.dequeue());
        System.out.println("isEmpty: " + q.isEmpty());
        System.out.println("dequeue on empty: " + q.dequeue());
        q.enqueue(50);
        System.out.println("front: " + q.front());
    }
}
```

```output
front: 10
dequeue: 10
dequeue: 20
dequeue: 30
dequeue: 40
isEmpty: true
dequeue on empty: -1
front: 50
```

Time: har operation O(1). Space: O(n) nodes.
:::

::: drill w-sq-next-smaller
@problem
Ek array diya hai. Har element ke liye uske **right** mein sabse paas wala element dhoondho jo usse **strictly chhota** ho. Aisa koi nahi hai toh `-1`. Answer array return karo.

| Input | Output |
|---|---|
| [4, 8, 5, 2, 25] | [2, 5, 2, -1, -1] |
| [13, 7, 6, 12] | [7, 6, -1, -1] |
@hint
Right se left chalo aur ek stack rakho. Current element se bade ya barabar sab pop kar do. Jo top bacha, wahi answer hai.
@solution
Pattern: **monotonic stack** (next greater ka ulta). Right se left chalo. Har `x` ke liye stack se woh sab pop karo jo `>= x` hain, kyunki woh kisi bhi left element ke liye `x` se behtar candidate nahi ho sakte (x unse chhota bhi hai aur paas bhi). Stack khaali toh -1, warna top. Phir `x` push karo. Trap: `>` se pop karna (`>=` ki jagah). Tab equal element answer ban jaayega, jabki chahiye strictly chhota.

```java run
import java.util.*;

public class Main {
    static int[] nextSmaller(int[] arr) {
        int n = arr.length;
        int[] ans = new int[n];
        Deque<Integer> stack = new ArrayDeque<>(); // values, increasing from bottom to top
        for (int i = n - 1; i >= 0; i--) {
            while (!stack.isEmpty() && stack.peek() >= arr[i]) stack.pop();
            ans[i] = stack.isEmpty() ? -1 : stack.peek();
            stack.push(arr[i]);
        }
        return ans;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(nextSmaller(new int[]{4, 8, 5, 2, 25})));
        System.out.println(Arrays.toString(nextSmaller(new int[]{13, 7, 6, 12})));
    }
}
```

```output
[2, 5, 2, -1, -1]
[7, 6, -1, -1]
```

Time: O(n), har element ek baar push aur zyada se zyada ek baar pop. Space: O(n) stack.
:::

::: drill w-sq-prev-smaller
@problem
Ek array diya hai. Har element ke liye uske **left** mein sabse paas wala element dhoondho jo usse **strictly chhota** ho; nahi hai toh `-1`.

| Input | Output |
|---|---|
| [4, 5, 2, 10, 8] | [-1, 4, -1, 2, 2] |
| [3, 1, 2] | [-1, -1, 1] |
| [2, 2, 1] | [-1, -1, -1] |
@hint
Next smaller jaisa hi, bas left se right chalo.
@solution
Left se right chalo. Har `x` ke liye stack se `>= x` wale pop karo; bacha hua top (ya -1) answer hai; phir `x` push karo. Stack hamesha bottom se top tak increasing rehta hai. Ye pattern Largest Rectangle in Histogram aur Sum of Subarray Minimums ki neev hai, wahan values ki jagah **indices** push karte hain. Trap: equal elements. `[2, 2, 1]` mein doosre 2 ka answer -1 hai, 2 nahi, kyunki strictly chhota chahiye.

```java run
import java.util.*;

public class Main {
    static int[] prevSmaller(int[] arr) {
        int[] ans = new int[arr.length];
        Deque<Integer> stack = new ArrayDeque<>();
        for (int i = 0; i < arr.length; i++) {
            while (!stack.isEmpty() && stack.peek() >= arr[i]) stack.pop();
            ans[i] = stack.isEmpty() ? -1 : stack.peek();
            stack.push(arr[i]);
        }
        return ans;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(prevSmaller(new int[]{4, 5, 2, 10, 8})));
        System.out.println(Arrays.toString(prevSmaller(new int[]{3, 1, 2})));
        System.out.println(Arrays.toString(prevSmaller(new int[]{2, 2, 1})));
    }
}
```

```output
[-1, 4, -1, 2, 2]
[-1, -1, 1]
[-1, -1, -1]
```

Time: O(n). Space: O(n).
:::

::: drill w-sq-reverse-stack
@problem
Ek stack ko ulta karo, **sirf recursion** use karke. Koi doosra stack, queue ya array nahi. Sirf `push`, `pop`, `peek`, `isEmpty` allowed hain.

| Stack (top → bottom) | Output (top → bottom) |
|---|---|
| 4 3 2 1 | 1 2 3 4 |
| 9 | 9 |
@hint
Do functions: `reverse(stack)` aur `insertAtBottom(stack, x)`. Top nikaalo, baaki ko reverse karo, phir nikala hua element sabse neeche daalo.
@solution
`reverse`: stack khaali hai toh return. Warna `top = pop()`, `reverse(stack)` (baaki ulta ho gaya, leap of faith), phir `insertAtBottom(stack, top)`. `insertAtBottom`: khaali hai toh `push(x)`. Warna `t = pop()`, `insertAtBottom(stack, x)`, `push(t)`. Recursion ka call stack hi chhupa hua extra storage hai. Trap: `reverse` ke andar seedha `push(top)` kar dena. Wapas wahi stack ban jaayega, isliye bottom pe daalna zaroori hai.

```java run
import java.util.*;

public class Main {
    static void insertAtBottom(Deque<Integer> stack, int x) {
        if (stack.isEmpty()) { stack.push(x); return; }
        int t = stack.pop();
        insertAtBottom(stack, x);
        stack.push(t);
    }

    static void reverse(Deque<Integer> stack) {
        if (stack.isEmpty()) return;
        int top = stack.pop();
        reverse(stack);              // the rest is now reversed
        insertAtBottom(stack, top);  // old top goes to the bottom
    }

    static String show(Deque<Integer> stack) {
        StringBuilder sb = new StringBuilder();
        for (int x : stack) sb.append(sb.length() > 0 ? " " : "").append(x); // ArrayDeque iterates top -> bottom
        return sb.toString();
    }

    public static void main(String[] args) {
        Deque<Integer> s = new ArrayDeque<>();
        for (int x = 1; x <= 4; x++) s.push(x);
        System.out.println("Before: " + show(s));
        reverse(s);
        System.out.println("After:  " + show(s));
        Deque<Integer> one = new ArrayDeque<>(List.of(9));
        reverse(one);
        System.out.println("Single: " + show(one));
    }
}
```

```output
Before: 4 3 2 1
After:  1 2 3 4
Single: 9
```

Time: O(n²), har element ke liye `insertAtBottom` O(n) chalta hai. Space: O(n) recursion depth.
:::

::: drill w-sq-sort-stack
@problem
Ek stack ko sort karo taaki **sabse bada element top pe** ho, sirf recursion use karke (koi extra stack ya array nahi).

| Stack (top → bottom) | Output (top → bottom) |
|---|---|
| 41 3 32 2 11 | 41 32 11 3 2 |
| 2 1 3 | 3 2 1 |
@hint
Reverse wale jaisa hi structure: top nikaalo, baaki ko sort karo, phir nikala hua element **sahi jagah** daalo (`sortedInsert`).
@solution
`sort`: khaali hai toh return. `x = pop()`, `sort(stack)`, `sortedInsert(stack, x)`. `sortedInsert`: stack khaali hai ya `peek() <= x` toh `push(x)` (x sabse bada hai, top pe ja sakta hai). Warna `t = pop()`, `sortedInsert(stack, x)`, `push(t)`. Ye insertion sort hi hai, bas recursion ke andar. Trap: comparison ulta likhna (`>=`). Tab sabse chhota top pe aayega.

```java run
import java.util.*;

public class Main {
    static void sortedInsert(Deque<Integer> stack, int x) {
        if (stack.isEmpty() || stack.peek() <= x) { stack.push(x); return; }
        int t = stack.pop();   // t is bigger than x, keep it above x
        sortedInsert(stack, x);
        stack.push(t);
    }

    static void sort(Deque<Integer> stack) {
        if (stack.isEmpty()) return;
        int x = stack.pop();
        sort(stack);
        sortedInsert(stack, x);
    }

    static Deque<Integer> stackOf(int... pushes) {
        Deque<Integer> s = new ArrayDeque<>();
        for (int x : pushes) s.push(x);
        return s;
    }

    static String show(Deque<Integer> stack) {
        StringBuilder sb = new StringBuilder();
        for (int x : stack) sb.append(sb.length() > 0 ? " " : "").append(x); // top -> bottom
        return sb.toString();
    }

    public static void main(String[] args) {
        Deque<Integer> s = stackOf(11, 2, 32, 3, 41); // pushed in this order, so 41 is on top
        System.out.println("Before: " + show(s));
        sort(s);
        System.out.println("After:  " + show(s));
        Deque<Integer> t = stackOf(3, 1, 2);
        sort(t);
        System.out.println("Second: " + show(t));
    }
}
```

```output
Before: 41 3 32 2 11
After:  41 32 11 3 2
Second: 3 2 1
```

Time: O(n²). Space: O(n) recursion depth.
:::

::: drill w-sq-to-infix
@problem
Expressions mein operands single letters hain aur operators `+ - * / ^` hain.
1. Ek **postfix** expression (operator baad mein, jaise `ab*c+`) ko fully parenthesised **infix** mein badlo.
2. Ek **prefix** expression (operator pehle, jaise `*+ab-cd`) ko bhi infix mein badlo.

| Input | Output |
|---|---|
| postfix `ab*c+` | ((a*b)+c) |
| postfix `abc*+` | (a+(b*c)) |
| prefix `*+ab-cd` | ((a+b)*(c-d)) |
| prefix `+a*bc` | (a+(b*c)) |
@hint
Strings ka stack. Operand mila toh push. Operator mila toh do pop karo aur `"(" + left + op + right + ")"` push karo. Prefix ko **right se left** padho.
@solution
Postfix: left se right. Operator pe pehla pop **right** operand hai, doosra pop **left** (kyunki left pehle push hua tha). Prefix: right se left padho. Operator pe pehla pop **left** operand hai, doosra **right**. End mein stack mein ek hi string bachegi, wahi answer. Trap: pop order ulta kar dena. `+` aur `*` mein pata nahi chalta, lekin `-`, `/`, `^` mein answer galat ho jaata hai.

```java run
import java.util.*;

public class Main {
    static String postfixToInfix(String exp) {
        Deque<String> st = new ArrayDeque<>();
        for (char c : exp.toCharArray()) {
            if (Character.isLetterOrDigit(c)) st.push(String.valueOf(c));
            else {
                String right = st.pop(), left = st.pop(); // left was pushed first
                st.push("(" + left + c + right + ")");
            }
        }
        return st.pop();
    }

    static String prefixToInfix(String exp) {
        Deque<String> st = new ArrayDeque<>();
        for (int i = exp.length() - 1; i >= 0; i--) {   // read right to left
            char c = exp.charAt(i);
            if (Character.isLetterOrDigit(c)) st.push(String.valueOf(c));
            else {
                String left = st.pop(), right = st.pop(); // order flips compared to postfix
                st.push("(" + left + c + right + ")");
            }
        }
        return st.pop();
    }

    public static void main(String[] args) {
        System.out.println(postfixToInfix("ab*c+"));
        System.out.println(postfixToInfix("abc*+"));
        System.out.println(prefixToInfix("*+ab-cd"));
        System.out.println(prefixToInfix("+a*bc"));
    }
}
```

```output
((a*b)+c)
(a+(b*c))
((a+b)*(c-d))
(a+(b*c))
```

Time: O(n²) worst case, kyunki string concatenation har step pe nayi string banata hai (characters count karo toh). Space: O(n). Same idea se postfix → prefix bhi hota hai: push `op + left + right`.
:::

::: tutorial c-infix-to-postfix
#### Problem (apne words mein)
Ek infix expression diya hai (jaise hum likhte hain: `a+b*c`). Operands single letters hain, operators `+ - * / ^` hain, aur parentheses ho sakte hain. Isko **postfix** (Reverse Polish) mein badlo, jahan operator apne dono operands ke baad aata hai. Precedence: `^` sabse upar, phir `* /`, phir `+ -`. `^` right-associative hai (`a^b^c` = `a^(b^c)`), baaki sab left-associative.

Examples: `a+b*c` → `abc*+`. `(a+b)*c` → `ab+c*`. `a^b^c` → `abc^^`.

#### Brute force
Expression ka poora parse tree banao (recursive descent parser) aur phir uska postorder traversal karo. Sahi hai, lekin interview mein zyada code hai aur parser likhna alag skill hai. Ek aur galat-shortcut: "operators ko end mein chipka do". Ye precedence aur brackets dono tod deta hai.

#### Optimal intuition
Pattern: **operator stack (Dijkstra ka shunting-yard)**. Operands seedha output mein jaate hain, kyunki postfix mein operands ka order same rehta hai. Operators ek stack mein intezaar karte hain jab tak unke right operand poore nahi ho jaate.

Naya operator `c` aaye toh stack se woh operators pop karke output mein daalo jo **pehle evaluate hone chahiye**: jinki precedence `c` se zyada hai, ya barabar hai aur `c` left-associative hai. `^` ke liye barabar wale pop nahi hote (right-assoc). Phir `c` push karo.
- `(` aaye: push karo, ye ek "deewar" hai.
- `)` aaye: `(` milne tak sab pop karke output mein daalo, phir `(` hata do.
- End mein: stack mein jo bacha sab pop karke output mein daal do.

#### Dry run
`a+b*(c-d)/e`

| Char | Kya hua | Stack (bottom → top) | Output |
|---|---|---|---|
| a | operand | – | a |
| + | push | + | a |
| b | operand | + | ab |
| * | top `+` chhota hai, push | + * | ab |
| ( | push | + * ( | ab |
| c | operand | + * ( | abc |
| - | top `(` hai, push | + * ( - | abc |
| d | operand | + * ( - | abcd |
| ) | `(` tak pop | + * | abcd- |
| / | top `*` barabar (left-assoc) → pop; `+` chhota → push | + / | abcd-* |
| e | operand | + / | abcd-*e |
| end | sab pop | – | abcd-*e/+ |

#### Java code
```java run
import java.util.*;

public class Main {
    static int prec(char op) {
        switch (op) {
            case '^': return 3;
            case '*': case '/': return 2;
            case '+': case '-': return 1;
            default: return -1; // '(' never gets popped by an operator
        }
    }

    static String infixToPostfix(String exp) {
        StringBuilder out = new StringBuilder();
        Deque<Character> ops = new ArrayDeque<>();
        for (char c : exp.toCharArray()) {
            if (Character.isLetterOrDigit(c)) {
                out.append(c);
            } else if (c == '(') {
                ops.push(c);
            } else if (c == ')') {
                while (ops.peek() != '(') out.append(ops.pop());
                ops.pop(); // drop '('
            } else {
                // Pop operators that must be applied before c.
                while (!ops.isEmpty() && ops.peek() != '('
                        && (prec(ops.peek()) > prec(c) || (prec(ops.peek()) == prec(c) && c != '^'))) {
                    out.append(ops.pop());
                }
                ops.push(c);
            }
        }
        while (!ops.isEmpty()) out.append(ops.pop());
        return out.toString();
    }

    public static void main(String[] args) {
        System.out.println(infixToPostfix("a+b*c"));
        System.out.println(infixToPostfix("(a+b)*c"));
        System.out.println(infixToPostfix("a^b^c"));
        System.out.println(infixToPostfix("a+b*(c-d)/e"));
        System.out.println(infixToPostfix("a+b*(c^d-e)^(f+g*h)-i"));
    }
}
```

```output
abc*+
ab+c*
abc^^
abcd-*e/+
abcd^e-fgh*+^*+i-
```

#### Complexity
Time: O(n), har character ek baar push aur ek baar pop. Space: O(n) stack aur output.

#### Common mistakes
- `^` ko left-associative maan lena. `a^b^c` ka answer `ab^c^` aa jaayega, jo `(a^b)^c` hai.
- Barabar precedence pe pop na karna (`+ -` ya `* /`). `a-b+c` ka answer `abc+-` aa jaata hai, jo `a-(b+c)` hai, galat.
- `(` ko bhi precedence comparison mein pop kar dena. `(` sirf `)` se hatna chahiye.
- End mein bache hue operators output mein daalna bhool jaana.
:::

::: tutorial c-celebrity
#### Problem (apne words mein)
Ek party mein `n` log hain (0 se n-1). Ek `n × n` matrix `knows` diya hai: `knows[i][j] == 1` matlab i, j ko jaanta hai. **Celebrity** woh hai jo kisi ko nahi jaanta, aur jise baaki sab jaante hain. Celebrity ka index return karo, koi nahi hai toh `-1`. (Zyada se zyada ek hi celebrity ho sakta hai. Socho kyun.)

Example: `knows = [[0,1,0],[0,0,0],[0,1,0]]` → `1` (person 1 kisi ko nahi jaanta, 0 aur 2 dono 1 ko jaante hain).

#### Brute force
Har person `c` ke liye check karo: row `c` poori 0 ho aur column `c` mein (diagonal chhod ke) sab 1 hon. Har candidate ke liye O(n) check, total O(n²). Chhote n pe theek hai, lekin interviewer O(n) maangega.

#### Optimal intuition
Pattern: **elimination**. Ek hi sawaal `knows[a][b]` se do mein se ek person pakka bahar ho jaata hai:
- `knows[a][b] == 1` → a kisi ko jaanta hai, toh a celebrity nahi ho sakta.
- `knows[a][b] == 0` → b ko a nahi jaanta, toh b celebrity nahi ho sakta (celebrity ko sab jaante hain).

Do pointers lo, `a = 0` aur `b = n - 1`. Har step mein ek ko eliminate karo, jab tak `a == b` na ho jaaye. Bacha hua person sirf **candidate** hai, pakka celebrity nahi. Isliye end mein ek verify pass chalao (uski row aur column check). Stack se bhi ye ho sakta hai (do pop karo, ek wapas push karo), lekin do pointers mein O(1) space lagta hai.

#### Dry run
`knows = [[0,0,1,0],[0,0,1,0],[0,0,0,0],[0,0,1,0]]`

| a | b | knows[a][b] | Kaun bahar | Naya (a, b) |
|---|---|---|---|---|
| 0 | 3 | 0 | 3 (0 usse nahi jaanta) | (0, 2) |
| 0 | 2 | 1 | 0 (0 kisi ko jaanta hai) | (1, 2) |
| 1 | 2 | 1 | 1 | (2, 2) |

Candidate = 2. Verify: row 2 = [0,0,0,0], aur `knows[0][2] = knows[1][2] = knows[3][2] = 1`. Answer 2.

#### Java code
```java run
public class Main {
    static int findCelebrity(int[][] knows) {
        int n = knows.length;
        int a = 0, b = n - 1;
        while (a < b) {
            if (knows[a][b] == 1) a++; // a knows someone, so a is out
            else b--;                  // nobody-knows-b evidence: b is out
        }
        int c = a; // the only possible candidate
        for (int i = 0; i < n; i++) {
            if (i == c) continue;
            if (knows[c][i] == 1 || knows[i][c] == 0) return -1;
        }
        return c;
    }

    public static void main(String[] args) {
        System.out.println(findCelebrity(new int[][]{{0, 1, 0}, {0, 0, 0}, {0, 1, 0}}));
        System.out.println(findCelebrity(new int[][]{{0, 1}, {1, 0}}));
        System.out.println(findCelebrity(new int[][]{{0, 0, 1, 0}, {0, 0, 1, 0}, {0, 0, 0, 0}, {0, 0, 1, 0}}));
    }
}
```

```output
1
-1
2
```

#### Complexity
Time: O(n). Elimination mein n-1 sawaal, verify mein 2(n-1). Space: O(1).

#### Common mistakes
- Verify pass skip karna. Elimination sirf candidate deta hai. `[[0,1],[1,0]]` mein candidate 1 aata hai, par woh celebrity nahi hai.
- Verify mein `i == c` (diagonal) ko bhi check kar lena. `knows[c][c]` ka matlab kuch nahi hai.
- Galat elimination logic: `knows[a][b] == 1` pe b ko hata dena. Ulta hai: jo jaanta hai (a) woh bahar.
- "Do celebrity ho sakte hain" maan lena. Do celebrity A aur B hote toh A ko B ko jaanna padta (sab B ko jaante hain), lekin celebrity kisi ko nahi jaanta. Contradiction.
:::
