# Basics: Complexity & Java for DSA

Welcome to the DSA track! Is topic mein koi fancy algorithm nahi hai. Yahan hum woh foundation set karenge jo baaki saare 26 topics mein kaam aayega: interview mein problem ko live kaise approach karna hai, Big-O bina ratta maare kaise nikaalna hai, aur Java ke woh tools aur traps jo DSA code mein baar baar aate hain.

Tum 4+ saal se Java likh rahe ho, toh syntax tumhare liye problem nahi hai. Asli problem yeh hai ki production Java aur interview Java alag cheezein hain. Production mein tum `List<Order>` pe stream chalate ho aur Spring baaki sab sambhaal leta hai. Interview mein 45 minute ke andar ek `int[]` pe O(n) solution chahiye, aur `Integer == Integer` jaisi chhoti si galti poora solution galat kar sakti hai.

## DSA round actually kya test karta hai

Ek typical coding round 45–60 minute ka hota hai: 5 minute intro, 35–40 minute mein 1–2 problems, aur aakhri 5 minute tumhare questions. SDE-2 level pe rough expectation: ek Medium problem ~20–25 minute mein, clean aur mostly bug-free code ke saath, kam se kam hints leke.

Interviewer sirf "answer sahi hai ya nahi" nahi dekhta. Woh in signals pe score karta hai:

| Signal | Interviewer kya dekhta hai |
|---|---|
| Problem solving | Kya tum brute force se optimal tak khud pahunche? Pattern pehchana? |
| Communication | Apni soch bolkar bata rahe the, ya 10 minute chup chaap type karte rahe? |
| Coding | Clean naming, sahi data structure, chhote helper methods, koi random bug nahi |
| Testing | Khud dry run kiya aur edge cases pakde, ya interviewer ko bug dhoondhna pada? |
| Complexity | Time aur space dono, confidently aur sahi reason ke saath? |

::: tip
Silent coding sabse bada red flag hai. Interviewer tumhare dimaag mein nahi jhaank sakta, jo tum bologe wahi score hoga. Galat idea ko bolkar reject karna bhi positive signal hai: "Yeh O(n^2) hoga, n = 10^5 pe TLE dega, toh kuch better sochta hoon."
:::

## Problem ko live kaise approach karein

Har problem pe yeh 7-step routine follow karo. Shuru mein mechanical lagega, 20–30 problems ke baad automatic ho jaayega.

1. **Clarify**: Input ka size kitna hai? Negative numbers aa sakte hain? Duplicates? Array sorted hai? Empty input possible hai? Answer na mile toh kya return karna hai? Yeh sawaal puchna weakness nahi, seniority dikhata hai.
2. **Examples**: Diya hua example haath se solve karo, phir apna ek chhota example aur ek edge case banao. Problem ki galat understanding yahin pakdi jaati hai.
3. **Brute force**: Sabse seedha solution uski complexity ke saath bolo. Code karna zaroori nahi, bolna zaroori hai. Isse interviewer ko pata chalta hai ki problem tumhe samajh aa gayi.
4. **Optimise**: Khud se pucho, brute force mein *repeated kaam* kahan ho raha hai? Constraints dekho (neeche wali table) aur target complexity decide karo. Common levers: HashMap/HashSet, sorting, two pointers, prefix sum, heap, binary search.
5. **Code**: Approach pe interviewer ka "haan, theek hai" lo, phir likho. Meaningful names (`left`, `right`, `freq`), chhote helpers.
6. **Test**: Code ko ek example pe line by line dry run karo. Phir edge cases: empty, single element, sab same, negative, bahut bade numbers (overflow).
7. **Complexity**: Time aur space dono reason ke saath bolo: "HashMap mein n inserts, har ek O(1) average, toh O(n) time aur O(n) space."

::: interview
"Can you do better?" yeh line almost har round mein aati hai. Iska jawab dene ke liye lower bound pata hona chahiye. Jaise unsorted array mein kuch dhoondhna hai toh har element ko kam se kam ek baar dekhna hi padega, toh O(n) se better possible nahi. Yeh confidently bolna bhi ek strong answer hai.
:::

## Big-O intuition

Big-O ek simple sawaal ka jawab hai: **input n badhne pe kaam kitni tezi se badhta hai?** Exact seconds nahi, growth rate. Agar n double karne pe kaam double hota hai toh O(n). Agar 4 guna hota hai toh O(n^2).

### Time vs space

- **Time complexity**: kitne basic operations (comparison, assignment, arithmetic) chalenge.
- **Space complexity**: kitni *extra* memory lagegi: naye arrays, HashMap, aur recursion ka call stack. Input array usually count nahi karte, aur output bhi aksar exclude karte hain. Interviewer ko bata do ki tum kaunsa convention use kar rahe ho.

Dono mein aksar trade-off hota hai: O(n) space ka HashMap lo, aur badle mein O(n^2) time O(n) ban jaata hai. Two Sum isi ka classic example hai (next topic).

### Constants aur chhote terms drop karo

`3n^2 + 5n + 100` → O(n^2). Kyun? n = 10^5 pe n^2 = 10^10 hai jabki 5n sirf 5 * 10^5. Chhota term bas noise hai. Constant (3) bhi hata do kyunki woh machine aur language pe depend karta hai, growth pe nahi.

Do alag inputs ho toh dono rakho. Size n aur m ke do arrays pe nested loop O(n * m) hai, O(n^2) nahi. Do loops ek ke baad ek (consecutive) hon toh O(n + m).

### Best, average, worst case

- Linear search: best O(1) (pehla hi element match), worst O(n).
- HashMap `get`: average O(1). Worst case mein saari keys ek hi bucket mein (Java 8+ bade bucket ko red-black tree bana deta hai, toh O(n) ki jagah ~O(log n)).
- Quicksort: average O(n log n), worst O(n^2) (har baar bura pivot).

Interview mein "O(n)" bolne ka default matlab worst case hota hai (hashing ke case mein expected/average). Agar sirf average case acha hai toh saaf bolo: "average O(1), worst O(n)".

### Amortised complexity: ArrayList ka `add`

`ArrayList` andar ek array rakhta hai. Woh full ho jaaye toh Java ~1.5x bada naya array banata hai aur saare elements copy karta hai. Yeh ek baar ka O(n) kaam hai. Lekin copy itni kam baar hoti hai ki n `add` calls ka total kaam phir bhi O(n) rehta hai (copies ka size geometric series mein badhta hai). Isliye kehte hain `add` **amortised O(1)** hai: kabhi kabhi mehenga, average pe sasta. `HashMap` ka resize (load factor 0.75 cross hone pe capacity double) bhi isi tarah amortised hai.

## Loops aur recursion ki complexity kaise nikaalein

Rule simple hai: **har loop kitni baar chalega, aur andar kitna kaam hai.** Nested ho toh multiply karo, ek ke baad ek ho toh add karo.

```java
int n = 1000, ops = 0;
for (int i = 0; i < n; i++) ops++;                      // O(n)

for (int i = 0; i < n; i++)
    for (int j = 0; j < n; j++) ops++;                  // O(n^2)

for (int i = 0; i < n; i++)
    for (int j = i + 1; j < n; j++) ops++;              // n(n-1)/2 steps, still O(n^2)

for (int i = 1; i < n; i *= 2) ops++;                   // i doubles each step: O(log n)

for (int i = n; i > 0; i /= 2) ops++;                   // i halves each step: O(log n)

for (int i = 0; i < n; i++)
    for (int j = 1; j < n; j *= 2) ops++;               // n times log n: O(n log n)
```

**log n ka intuition**: jab bhi har step pe problem aadhi ho rahi ho (ya counter double ho raha ho), steps log2(n) honge. 10^9 ko baar baar 2 se divide karo toh ~30 steps mein 1 aa jaata hai. Isliye binary search 10^9 size pe bhi instantly chalta hai.

::: warn
Har nested loop O(n^2) nahi hota. Agar inner pointer kabhi peeche nahi jaata (jaise two pointers ya sliding window mein `left` sirf aage badhta hai), toh dono pointers milkar total ~2n steps chalte hain, yaani O(n). Loops gin ke andaza mat lagao, yeh gino ki inner body **total** kitni baar chali.
:::

::: interview
Tricky one: `for (i = 1..n) for (j = i; j <= n; j += i)`. Inner loop n/i baar chalta hai. Total = n/1 + n/2 + n/3 + ... + n/n = n * (1 + 1/2 + ... + 1/n) ≈ n ln n, yaani **O(n log n)** (harmonic series). Sieve of Eratosthenes isi wajah se fast hai.
:::

### Recursion: recursion tree aur call stack

Recursion ka time nikaalne ke liye **recursion tree** socho: har node ek function call hai. Total time = (nodes ki ginti) x (har node ka apna kaam).

```java
int fib(int n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);   // two branches per call
}
```

`fib(n)` har call pe do calls banata hai aur tree ki depth n hai, toh ~2^n nodes, yaani **O(2^n) time**. Dhyan do ki `fib(3)` jaisi calls kai baar repeat ho rahi hain. Yahi repeated kaam memoization/DP ka entry point hai, DP topics mein detail mein dekhenge.

**Space ka trap**: recursion free nahi hai. Har active call stack pe ek frame leta hai. Space = recursion tree ki **maximum depth**, total nodes nahi, kyunki ek time pe stack pe sirf ek root-to-leaf path hota hai. Isliye `fib(n)` ka space O(n) hai, O(2^n) nahi.

Kuch common recurrences yaad rakho:

| Recurrence | Example | Time | Stack space |
|---|---|---|---|
| T(n) = T(n-1) + O(1) | factorial, linked list recursion | O(n) | O(n) |
| T(n) = T(n/2) + O(1) | recursive binary search | O(log n) | O(log n) |
| T(n) = 2T(n/2) + O(n) | merge sort | O(n log n) | O(log n) stack + O(n) merge buffer |
| T(n) = 2T(n-1) + O(1) | naive fib, generating subsets | O(2^n) | O(n) |

Merge sort ka intuition: log n levels hain, aur har level pe total O(n) merge ka kaam, toh O(n log n).

::: warn
Java mein default thread stack chhota hota hai (aam taur pe ~512KB–1MB), toh ~10^4–10^5 depth ke aas paas `StackOverflowError` aa sakta hai. 10^5 nodes ki linked list ya skewed tree pe recursion risky hai, wahan iterative solution socho.
:::

## n ki limit → kaunsi complexity chalegi

Constraints problem ka sabse bada hint hote hain. Online judge pe roughly **10^8 simple operations per second** maan ke chalo (Java mein thoda kam bhi ho sakta hai). Toh n dekhte hi target complexity pata chal jaati hai:

| n ki limit | Max complexity jo chalegi | Kya sochna chahiye |
|---|---|---|
| n ≤ 10 | O(n!) | Saare permutations, brute force backtracking |
| n ≤ 20 | O(2^n), O(n * 2^n) | Subsets, bitmask DP |
| n ≤ 500 | O(n^3) | Teen nested loops, Floyd-Warshall, interval DP |
| n ≤ 5000 | O(n^2) | Do nested loops, 2D DP |
| n ≤ 10^5 – 10^6 | O(n log n) ya O(n) | Sorting, heap, binary search, HashMap, two pointers, sliding window |
| n > 10^6 (10^9, 10^18) | O(log n), O(sqrt n), O(1) | Binary search on answer, math formula |

Example: n ≤ 10^5 hai aur tumhara idea O(n^2) hai, toh 10^10 operations, TLE pakka. Turant socho ki sorting ya HashMap se O(n log n) ya O(n) kaise banega.

::: tip
Reverse engineering bhi karo. Agar n ≤ 20 diya hai toh interviewer almost certainly exponential (2^n) solution expect kar raha hai. Wahan polynomial solution dhoondhne mein time waste mat karo.
:::

## Java for DSA

Ab woh Java toolkit jo har problem mein use hoga. Zyada tar cheezein tum jaante ho, isliye focus un baaton pe hai jo interview mein bug ya TLE banti hain.

### Arrays aur `Arrays` utility class

```java
int[] arr = {5, 2, 9, 1};
Arrays.sort(arr);                                   // [1, 2, 5, 9]
int[] filled = new int[5];
Arrays.fill(filled, -1);                            // [-1, -1, -1, -1, -1]
int[] part = Arrays.copyOfRange(arr, 1, 3);         // [2, 5] (end index exclusive)
int pos = Arrays.binarySearch(arr, 5);              // 2, works only on a sorted array
System.out.println(Arrays.toString(arr));           // printing arr directly shows a hash, not values
int[][] grid = new int[3][4];                       // 3 rows x 4 cols, all zeros
for (int[] row : grid) Arrays.fill(row, 7);         // fill works on 1D only, so loop over rows
boolean same = Arrays.equals(arr, part);            // compares contents; arr == part compares references
```

- Defaults: `new int[n]` mein sab 0, `boolean[]` mein false, object arrays mein `null`.
- `arr.length` (field), `str.length()` (method), `list.size()` (method). Teeno alag hain, aur interview mein typo yahin hota hai.
- `Arrays.asList(intArray)` tumhe `List<int[]>` deta hai, `List<Integer>` nahi. Boxed list chahiye toh `Arrays.stream(arr).boxed().toList()`.

### `ArrayList`

```java
List<Integer> list = new ArrayList<>();
list.add(10);
list.add(20);
list.add(30);
int first = list.get(0);              // O(1)
list.set(1, 25);                      // O(1)
list.add(0, 5);                       // O(n): shifts everything right
list.remove(1);                       // removes the element at INDEX 1
list.remove(Integer.valueOf(30));     // removes the VALUE 30
int[] asArray = list.stream().mapToInt(Integer::intValue).toArray();
Collections.reverse(list);
```

::: warn
`List<Integer>` pe `list.remove(1)` index 1 hataata hai, value 1 nahi, kyunki `remove(int index)` wala overload exact match hai. Value hataani ho toh `list.remove(Integer.valueOf(1))`. Yeh bug koi error nahi deta, bas silently galat answer deta hai.
:::

`get`/`set` O(1), end pe `add` amortised O(1), lekin beech mein `add`/`remove` aur `contains` O(n). Agar loop ke andar `list.contains(x)` likh rahe ho toh tumhara O(n) solution chupke se O(n^2) ban gaya. Wahan `HashSet` use karo.

### `HashMap` aur `HashSet`

DSA ka sabse important tool. `put`, `get`, `containsKey`, `remove` sab average O(1).

```java
int[] nums = {1, 2, 2, 3, 3, 3};
Map<Integer, Integer> freq = new HashMap<>();
for (int x : nums) freq.put(x, freq.getOrDefault(x, 0) + 1);
// shorter, same effect: for (int x : nums) freq.merge(x, 1, Integer::sum);

Map<String, List<String>> groups = new HashMap<>();
groups.computeIfAbsent("aet", k -> new ArrayList<>()).add("eat");   // creates the list on first use

for (Map.Entry<Integer, Integer> e : freq.entrySet()) {
    System.out.println(e.getKey() + " appears " + e.getValue() + " times");
}

Set<Integer> seen = new HashSet<>();
boolean isNew = seen.add(5);      // add returns false if 5 was already present
```

Yaad rakhne layak baatein:

- **Iteration order guaranteed nahi hai.** Insertion order chahiye toh `LinkedHashMap`. Sorted keys chahiye toh `TreeMap` (O(log n), saath mein `floorKey`, `ceilingKey` jaise kaam ke methods).
- **`int[]` ko key mat banao.** Arrays `equals`/`hashCode` override nahi karte, toh same content wale do arrays alag keys ban jaate hain. Key ke liye `String` (jaise `Arrays.toString(arr)`) ya `List<Integer>` use karo.
- Keys chhoti range mein hon (jaise sirf lowercase letters) toh `int[26]` count array HashMap se kaafi fast hai: na hashing, na boxing.

### `ArrayDeque`: stack bhi, queue bhi

```java
Deque<Integer> stack = new ArrayDeque<>();
stack.push(1);
stack.push(2);
int top = stack.peek();       // 2
int popped = stack.pop();     // 2 (LIFO)

Queue<Integer> queue = new ArrayDeque<>();
queue.offer(1);
queue.offer(2);
int front = queue.poll();     // 1 (FIFO)
```

**`Stack` kyun nahi?** `Stack` purani class hai jo `Vector` extend karti hai. Uska har method synchronized hai (bina wajah slow), aur Java docs khud bolte hain ki uski jagah `Deque` use karo. **`LinkedList` kyun nahi?** Har element ke liye alag node object banta hai, memory zyada lagti hai aur cache-friendly nahi hai. `ArrayDeque` ek circular array hai, dono se fast. Bas yaad rahe ki `ArrayDeque` mein `null` insert nahi kar sakte.

Empty deque pe behaviour: `pop()`/`remove()` exception phenkte hain, `poll()`/`peek()` `null` return karte hain. Aur us `null` ko `int` mein unbox kiya toh `NullPointerException`.

### `PriorityQueue` (heap) aur comparators

```java
PriorityQueue<Integer> minHeap = new PriorityQueue<>();                              // smallest on top (default)
PriorityQueue<Integer> maxHeap = new PriorityQueue<>(Collections.reverseOrder());    // largest on top
PriorityQueue<Integer> risky = new PriorityQueue<>((a, b) -> b - a);                 // can overflow
PriorityQueue<Integer> safe = new PriorityQueue<>((a, b) -> Integer.compare(b, a));  // always correct
PriorityQueue<int[]> byFirst = new PriorityQueue<>((p, q) -> Integer.compare(p[0], q[0]));
minHeap.offer(5);                  // O(log n)
int smallest = minHeap.peek();     // O(1)
minHeap.poll();                    // O(log n)
```

`(a, b) -> b - a` bahut popular hai lekin dangerous hai. Agar `a = -2_000_000_000` aur `b = 2_000_000_000` ho toh `b - a` = 4 * 10^9, jo `int` mein overflow hoke negative ban jaata hai. Comparator ulta answer deta hai aur heap ka order toot jaata hai. `Integer.compare(b, a)` ya `Collections.reverseOrder()` hamesha safe hain. Chhoti positive values (jaise frequencies) pe subtraction chal jaayega, par habit safe wali daalo.

Do aur traps:

- PriorityQueue ko for-each se iterate ya print karoge toh **sorted order nahi milega**. Sorted order sirf baar baar `poll()` karne se milta hai.
- `remove(Object)` aur `contains` O(n) hain, O(log n) nahi.

### `String` immutable hai, `StringBuilder` use karo

Java mein `String` immutable hai. Har `+` ek naya String object banata hai aur purane characters copy karta hai. Loop mein `s += c` karoge toh n iterations mein 1 + 2 + ... + n characters copy honge, yaani **O(n^2)**.

```java
StringBuilder sb = new StringBuilder();
for (int i = 0; i < 5; i++) sb.append(i);     // amortised O(1) per append: "01234"
sb.reverse();                                  // "43210"
sb.setCharAt(0, 'x');                          // "x3210"
sb.deleteCharAt(sb.length() - 1);              // "x321"
String result = sb.toString();

String word = "racecar";
char[] chars = word.toCharArray();             // modify the char[], then build a new String
Arrays.sort(chars);
String sorted = new String(chars);             // "aaccerr"
boolean equal = word.equals("racecar");        // compare content with equals, never with ==
```

### `char` arithmetic

`char` andar se ek number hai (Unicode code), isliye uspe math chalti hai:

```java
int[] count = new int[26];
for (char c : "hello".toCharArray()) count[c - 'a']++;   // 'a' -> 0, 'b' -> 1, ..., 'z' -> 25
char third = (char) ('a' + 2);                             // 'c' (cast needed: char + int is an int)
int digit = '7' - '0';                                     // 7, digit char to int
boolean isAlnum = Character.isLetterOrDigit('x');
char upper = Character.toUpperCase('q');                   // 'Q'
```

### `int` overflow aur `long` kab use karein

`int` ki range lagbhag ±2.1 * 10^9 hai (`Integer.MAX_VALUE = 2147483647`). Usse aage jaane pe Java koi error nahi deta, value chupchaap wrap ho jaati hai.

```java
int a = 100_000, b = 100_000;
int wrong = a * b;              // 1410065408, silently overflowed
long stillWrong = a * b;        // multiplication happens in int first, then widened: same garbage
long right = (long) a * b;      // 10000000000, cast BEFORE multiplying
int max = Integer.MAX_VALUE;
int wrapped = max + 1;          // -2147483648
```

`long` kab lena hai: n numbers ka sum jahan n * maxValue 2 * 10^9 cross kar sakta hai; ~10^5 se bade do numbers ka product; pairs count (n = 10^5 pe n * (n - 1) / 2 ≈ 5 * 10^9); aur modular arithmetic mein `(x * y) % MOD`. Rule of thumb: constraints ki values multiply karke dekho, 2 * 10^9 ke paas pahunche toh `long`.

### `Integer` caching ka `==` trap

```java
Integer x = 127, y = 127;
System.out.println(x == y);         // true: values -128..127 are cached, same object
Integer p = 128, q = 128;
System.out.println(p == q);         // false: two different objects
System.out.println(p.equals(q));    // true: compares values
```

Objects pe `==` reference compare karta hai. Chhoti values wale test cases cache ki wajah se pass ho jaate hain, aur bade hidden test cases pe fail. Classic bug: `map.get(a) == map.get(b)` ya `stack.peek() == list.get(i)`. Fix: `.equals()` use karo, ya pehle `int` variable mein unbox karo.

### Sorting: `Arrays.sort` vs `Collections.sort`

```java
int[] prim = {3, 1, 2};
Arrays.sort(prim);                                                // primitives: dual-pivot quicksort, ascending only
Integer[] boxed = {3, 1, 2};
Arrays.sort(boxed, Collections.reverseOrder());                   // objects: TimSort (stable), comparator allowed
int[][] intervals = {{5, 6}, {1, 3}, {2, 4}};
Arrays.sort(intervals, (u, v) -> Integer.compare(u[0], v[0]));    // sort rows by start
List<String> names = new ArrayList<>(List.of("bob", "alice", "eve"));
Collections.sort(names);                                          // natural order
names.sort(Comparator.comparingInt(String::length).thenComparing(s -> s));   // by length, then alphabetical
```

- `Arrays.sort(int[])` **dual-pivot quicksort** use karta hai. Fast hai, stable nahi, lekin primitives ke liye stability ka koi matlab hi nahi banta.
- Objects (`Integer[]`, `List`, `int[][]`) ke liye **TimSort** use hota hai, jo stable hai: equal keys apna original relative order rakhti hain. Jab ek key pe sort karne ke baad doosri key pe sort karte ho tab yeh matter karta hai.
- `int[]` ko comparator ke saath sort nahi kar sakte. Descending chahiye toh ascending sort karke reverse karo, ya `Integer[]` mein box karo.
- Sorting O(n log n) hai. Agar problem O(n) maang rahi hai toh sort se bachna padega.

### `Math` helpers aur safe mid

```java
int big = Math.max(3, 7), small = Math.min(3, 7);
int dist = Math.abs(-5);
int stillNegative = Math.abs(Integer.MIN_VALUE);   // -2147483648: no positive int exists for it
int r = Math.floorMod(-7, 3);                      // 2, while -7 % 3 == -1 in Java
long root = (long) Math.sqrt(1_000_000L);          // sqrt returns a double
int lo = 1_500_000_000, hi = 2_000_000_000;
int badMid = (lo + hi) / 2;                        // lo + hi overflows, mid becomes negative
int mid = lo + (hi - lo) / 2;                      // always safe
```

- `Math.pow` `double` return karta hai. Integers ke liye loop ya `long` multiplication better hai (precision issues se bachoge).
- Java mein `%` ka sign dividend jaisa hota hai: `-7 % 3 == -1`. Positive remainder chahiye toh `Math.floorMod` ya `((x % m) + m) % m`.
- `Integer.MAX_VALUE` / `Integer.MIN_VALUE` ko "infinity" sentinel ki tarah use karo, lekin unpe `+ 1` mat karna.
- `Math.addExact(a, b)` overflow pe exception phenkta hai. Debugging mein kaam aata hai.

::: interview
"Binary search mein `(lo + hi) / 2` kyun nahi?" Kyunki `lo + hi` `Integer.MAX_VALUE` cross karke negative ho sakta hai. `lo + (hi - lo) / 2` mathematically same hai par kabhi overflow nahi karta. Yeh bug saalon tak JDK ke apne `Arrays.binarySearch` mein bhi tha.
:::

## Is topic ka flow

Neeche 4 tutorial questions hain. Chhote hain, lekin har ek ek basic skill sikhata hai: simulation (Fizz Buzz), digit extraction (Palindrome Number), overflow handling (Reverse Integer) aur nested lists (Pascal's Triangle). Uske baad 6 practice questions hain jo tum LeetCode pe khud solve karoge. Easy lagein tab bhi 7-step routine follow karna, kyunki yahi habit aage Medium aur Hard pe kaam aayegi.

::: tutorial fizz-buzz
#### Problem (apne words mein)
1 se n tak har number ke liye ek string banao: number 3 se divisible ho toh "Fizz", 5 se ho toh "Buzz", dono se ho toh "FizzBuzz", warna number khud string ban ke jaaye. Saari strings ek list mein return karo.

Example: n = 5 → ["1", "2", "Fizz", "4", "Buzz"]

#### Brute force
Yahan brute force aur optimal ek hi hain: har i pe conditions check karo. Output hi n strings ka hai, toh O(n) se kam possible nahi. Asli trap **conditions ka order** hai. Naive code aisa dikhta hai:

```java nocheck
if (i % 3 == 0) ans.add("Fizz");
else if (i % 5 == 0) ans.add("Buzz");
else if (i % 15 == 0) ans.add("FizzBuzz");   // never reached!
```

15 pe pehli condition hi true ho jaati hai, toh "FizzBuzz" kabhi nahi aata. Complexity O(n) hai, par answer galat.

#### Optimal intuition
Pattern: **Simulation**. Problem jo bole woh step by step karo, bas sabse specific condition (15 se divisible) pehle check karo, phir general wali (3, 5).

Interviewer ka favourite follow-up: "Kal 7 pe 'Jazz' bhi add karna ho toh?" If-else ke combinations explode ho jaayenge (3*5, 3*7, 5*7, 3*5*7...). Better approach: string **build** karo. 3 se divisible toh "Fizz" append, 5 se divisible toh "Buzz" append, kuch append nahi hua toh number. Naya rule bas ek nayi entry hai. Yeh wahi Open/Closed thinking hai jo tum Spring code mein use karte ho.

#### Dry run
n = 15 ke interesting points:

| i | i % 3 | i % 5 | Output |
|---|---|---|---|
| 1 | 1 | 1 | "1" |
| 3 | 0 | 3 | "Fizz" |
| 5 | 2 | 0 | "Buzz" |
| 9 | 0 | 4 | "Fizz" |
| 10 | 1 | 0 | "Buzz" |
| 15 | 0 | 0 | "FizzBuzz" |

#### Java code
```java
class Solution {
    public List<String> fizzBuzz(int n) {
        List<String> ans = new ArrayList<>(n);
        for (int i = 1; i <= n; i++) {
            if (i % 15 == 0) ans.add("FizzBuzz");      // most specific rule first
            else if (i % 3 == 0) ans.add("Fizz");
            else if (i % 5 == 0) ans.add("Buzz");
            else ans.add(String.valueOf(i));
        }
        return ans;
    }
}
```

Extensible version (follow-up ke liye):

```java
class Solution {
    // LinkedHashMap keeps insertion order, so "Fizz" is always appended before "Buzz"
    private static final Map<Integer, String> RULES = new LinkedHashMap<>();
    static {
        RULES.put(3, "Fizz");
        RULES.put(5, "Buzz");
        // RULES.put(7, "Jazz");   // a new rule is a single line
    }

    public List<String> fizzBuzz(int n) {
        List<String> ans = new ArrayList<>(n);
        for (int i = 1; i <= n; i++) {
            StringBuilder sb = new StringBuilder();
            for (Map.Entry<Integer, String> rule : RULES.entrySet()) {
                if (i % rule.getKey() == 0) sb.append(rule.getValue());
            }
            ans.add(sb.length() == 0 ? String.valueOf(i) : sb.toString());
        }
        return ans;
    }
}
```

#### Complexity
Time: O(n), har number pe constant kaam (2–3 modulo checks). Space: O(1) extra, output list count nahi karte kyunki woh answer hi hai. (Technically har number ki string mein O(log n) digits hain, lekin interview mein O(n) bolna standard hai.)

#### Common mistakes
- 3 aur 5 pehle check karna aur 15 baad mein, jisse "FizzBuzz" kabhi nahi aata.
- Loop 0 se shuru karna ya `i < n` likhna. Range 1 se n **inclusive** hai.
- Easy question samajh ke clarify na karna. Pucho: list return karni hai ya print karna hai? 1-indexed values chahiye?
:::

::: tutorial palindrome-number
#### Problem (apne words mein)
Ek integer x diya hai. Batao ki uske digits aage se aur peeche se padhne pe same hain ya nahi. Negative numbers palindrome nahi maane jaate, kyunki "-121" ulta padho toh "121-" banta hai. Follow-up: bina String mein convert kiye karo.

Example: 121 → true, -121 → false, 10 → false

#### Brute force
Number ko String banao aur uske reverse se compare karo:

```java
class Solution {
    public boolean isPalindrome(int x) {
        String s = String.valueOf(x);
        return s.equals(new StringBuilder(s).reverse().toString());
    }
}
```

Kaam karta hai aur O(d) time hai (d = digits ≈ log10 x), lekin O(d) extra space lagta hai aur follow-up ("no string conversion") fail ho jaata hai. Doosra brute force: poora number reverse karke compare karo. Lekin bade numbers (jaise 2147483647) reverse hoke `int` overflow kar dete hain.

#### Optimal intuition
Pattern: **Digit extraction**. `x % 10` last digit deta hai aur `x / 10` last digit hata deta hai. Yeh pair aage bahut problems mein aayega.

Key insight: poora number reverse karne ki zaroorat nahi, sirf **aadha**. Last digits pop karke ek `rev` number mein daalte jao jab tak `x > rev` hai. Jaise hi `rev` `x` ke barabar ya bada hua, matlab hum beech mein pahunch gaye:

- Even digits (1221): end mein x = 12, rev = 12, toh `x == rev`.
- Odd digits (12321): end mein x = 12, rev = 123. Middle digit (3) ignore karo: `x == rev / 10`.

Aadha reverse karne se overflow ka sawaal hi nahi uthta.

Do edge cases pehle hi nipta do: negative number → false. Aur jo number 0 pe khatam hota hai (10, 120) woh palindrome tabhi ho sakta hai jab woh khud 0 ho, kyunki koi number 0 se shuru nahi hota.

#### Dry run
x = 12321:

| Step | pop = x % 10 | rev | x (after /10) | x > rev? |
|---|---|---|---|---|
| start | - | 0 | 12321 | yes |
| 1 | 1 | 1 | 1232 | yes |
| 2 | 2 | 12 | 123 | yes |
| 3 | 3 | 123 | 12 | no, stop |

x = 12, rev = 123 → `x == rev / 10` → 12 == 12 → **true**.

x = 10: trailing zero check (`x % 10 == 0 && x != 0`) turant **false** deta hai. Yeh check na ho toh loop ke baad x = 0, rev = 1, aur `x == rev / 10` → 0 == 0 → galat true aa jaata.

#### Java code
```java
class Solution {
    public boolean isPalindrome(int x) {
        // Negatives are never palindromes; a number ending in 0 can only be one if it is 0 itself
        if (x < 0 || (x % 10 == 0 && x != 0)) return false;
        int rev = 0;
        while (x > rev) {
            rev = rev * 10 + x % 10;   // push the last digit of x onto rev
            x /= 10;                   // drop the last digit of x
        }
        // Even digit count: x == rev. Odd digit count: rev has the extra middle digit.
        return x == rev || x == rev / 10;
    }
}
```

#### Complexity
Time: O(log10 x), har step ek digit kam hota hai aur sirf aadhe digits process hote hain. Space: O(1).

#### Common mistakes
- Trailing zero wala case bhool jaana (10, 100 galti se true aa jaate hain).
- Poora number reverse karna aur `int` overflow ignore karna.
- Loop condition `x > 0` rakhna aur saath mein half-reverse wala return check, dono ka mix galat answer deta hai.
- Negative ke liye `Math.abs` lena. -121 palindrome nahi hai.
:::

::: tutorial reverse-integer
#### Problem (apne words mein)
Ek 32-bit signed integer ke digits ulte kar do, sign wahi rehna chahiye. Agar ulta number 32-bit range [-2^31, 2^31 - 1] se bahar chala jaaye toh 0 return karo. Condition: maan ke chalo ki 64-bit (`long`) value store nahi kar sakte.

Example: 123 → 321, -120 → -21, 1534236469 → 0 (ulta 9646324351 banta hai jo range se bahar hai)

#### Brute force
String banao, reverse karo, sign sambhalo aur `Long.parseLong` karke range check karo. Ya seedha `long rev` mein reverse karke end mein check karo. Dono O(d) hain aur chalte bhi hain, lekin problem ki explicit condition (no 64-bit) tod dete hain. Interviewer yahi dekhna chahta hai ki tum overflow **hone se pehle** pakad sakte ho ya nahi. `Integer.parseInt` overflow pe `NumberFormatException` phenkta hai, aur try/catch se control flow chalana clean code nahi hai.

#### Optimal intuition
Pattern: **Overflow handling**. Digit pop/push wahi hai jo palindrome mein tha: `pop = x % 10; x /= 10; rev = rev * 10 + pop`. Bas ek extra kaam: `rev * 10 + pop` karne se **pehle** check karo ki result range mein rahega.

`rev * 10 + pop > MAX` tab hoga jab:

- `rev > MAX / 10` (yaani 214748364 se bada), toh `rev * 10` hi overflow karega, ya
- `rev == MAX / 10` aur `pop > 7` (MAX = 2147483647 ka last digit 7 hai).

Negative side pe mirror image: `rev < MIN / 10`, ya `rev == MIN / 10` aur `pop < -8` (MIN = -2147483648).

Java ka helpful fact: `%` ka sign dividend jaisa hota hai. `-123 % 10 == -3` aur `-123 / 10 == -12`. Toh negative numbers ke liye alag code nahi chahiye: pop khud negative aata hai aur rev negative banta jaata hai.

#### Dry run
x = -123:

| Step | pop = x % 10 | x after /10 | Overflow check | rev |
|---|---|---|---|---|
| 1 | -3 | -12 | safe | -3 |
| 2 | -2 | -1 | safe | -32 |
| 3 | -1 | 0 | safe | -321 |

Answer: -321.

x = 1534236469: 9 pops ke baad rev = 964632435. Ab pop = 1, aur check `rev > 214748364` true hai, toh multiply karne se pehle hi **return 0**.

#### Java code
```java
class Solution {
    public int reverse(int x) {
        int rev = 0;
        while (x != 0) {
            int pop = x % 10;   // negative for negative x, e.g. -123 % 10 == -3
            x /= 10;
            // Check BEFORE rev * 10 + pop, because after it the value has already wrapped
            if (rev > Integer.MAX_VALUE / 10 || (rev == Integer.MAX_VALUE / 10 && pop > 7)) return 0;
            if (rev < Integer.MIN_VALUE / 10 || (rev == Integer.MIN_VALUE / 10 && pop < -8)) return 0;
            rev = rev * 10 + pop;
        }
        return rev;
    }
}
```

#### Complexity
Time: O(log10 x), int mein max 10 digits. Space: O(1).

#### Common mistakes
- Multiply karne ke **baad** overflow check karna. Tab tak value wrap ho chuki hoti hai aur check bekaar hai.
- `Math.abs(x)` leke kaam karna. `Math.abs(Integer.MIN_VALUE)` khud negative hai.
- Yeh maan lena ki `%` hamesha positive deta hai. Java mein `-7 % 10 == -7`.
- Reversed string `Integer.parseInt` ko dena aur exception handle na karna.
:::

::: tutorial pascals-triangle
#### Problem (apne words mein)
`numRows` diya hai. Pascal's triangle ki pehli `numRows` rows banao. Har row ke dono kinaare 1 hain, aur beech ka har number upar wali row ke do adjacent numbers ka sum hai.

Example: numRows = 5 → [[1], [1,1], [1,2,1], [1,3,3,1], [1,4,6,4,1]]

#### Brute force
Har entry ko seedha formula se nikaalo: row i ka j-th element = C(i, j) = i! / (j! * (i - j)!). Har entry ke liye factorials O(i) lete hain, toh total O(n^3). Bada problem overflow hai: 21! `long` mein bhi nahi aata, jabki numRows 30 tak ho sakta hai (29! chahiye hoga). Yeh approach galat answers degi.

#### Optimal intuition
Pattern: **Nested lists**, aur har row pichhli row se banti hai (yeh DP ka sabse simple roop hai). Row i banane ke liye sirf row i - 1 chahiye: `row[j] = prev[j - 1] + prev[j]`, aur kinaaron (j = 0 aur j = i) pe 1. Har entry O(1) mein banti hai. Na factorial, na overflow: numRows ≤ 30 pe sabse badi value ~7.8 * 10^7 hai, jo `int` mein aaram se aati hai.

Java skill: `List<List<Integer>>` banana. Har row ke liye **naya** `ArrayList`, aur pichhli row `rows.get(i - 1)` se.

#### Dry run
numRows = 5:

| i | prev row | Kaise bani | New row |
|---|---|---|---|
| 0 | - | sirf kinaara | [1] |
| 1 | [1] | dono kinaare | [1, 1] |
| 2 | [1, 1] | 1, (1+1), 1 | [1, 2, 1] |
| 3 | [1, 2, 1] | 1, (1+2), (2+1), 1 | [1, 3, 3, 1] |
| 4 | [1, 3, 3, 1] | 1, (1+3), (3+3), (3+1), 1 | [1, 4, 6, 4, 1] |

#### Java code
```java
class Solution {
    public List<List<Integer>> generate(int numRows) {
        List<List<Integer>> rows = new ArrayList<>();
        for (int i = 0; i < numRows; i++) {
            List<Integer> row = new ArrayList<>(i + 1);   // a fresh list for every row
            for (int j = 0; j <= i; j++) {
                if (j == 0 || j == i) {
                    row.add(1);                            // both edges are 1
                } else {
                    List<Integer> prev = rows.get(i - 1);
                    row.add(prev.get(j - 1) + prev.get(j));
                }
            }
            rows.add(row);
        }
        return rows;
    }
}
```

#### Complexity
Time: O(numRows^2), total entries 1 + 2 + ... + numRows = numRows * (numRows + 1) / 2 aur har ek O(1). Space: O(1) extra; output khud O(numRows^2) hai.

#### Common mistakes
- Ek hi `row` object reuse karke baar baar `rows.add(row)` karna. Saari rows same list ko point karengi.
- `j == i` wala right edge bhool jaana, jisse `prev.get(j)` pe `IndexOutOfBoundsException` aata hai.
- Off-by-one: row index 0-based hai aur row i mein i + 1 elements hote hain.
- Variation "Pascal's Triangle II" (sirf ek row, O(k) space) mein ek hi list ko **right se left** update karna padta hai. Left se karoge toh values overwrite ho jaayengi.
:::

::: practice plus-one
@hint
Last digit se shuru karo. Carry kab aage jaata hai, aur kab turant ruk sakte ho?
@approach
Right se left chalo. Digit < 9 hai toh use +1 karo aur turant return kar do, carry yahin khatam. Digit 9 hai toh use 0 karo aur carry left le jao. Loop poora chal gaya matlab saare digits 9 the (999 → 1000): size n + 1 ka naya array banao, pehla element 1, baaki default 0. Number ko `long` mein convert karne ka socho bhi mat, digits 100 tak ho sakte hain.

Time: O(n) worst case. Space: O(1) extra (sirf all-9s case mein naya O(n) array).

```java
class Solution {
    public int[] plusOne(int[] digits) {
        for (int i = digits.length - 1; i >= 0; i--) {
            if (digits[i] < 9) {
                digits[i]++;
                return digits;
            }
            digits[i] = 0;   // 9 + 1 = 10: write 0 and carry 1 to the left
        }
        int[] res = new int[digits.length + 1];
        res[0] = 1;          // all digits were 9, e.g. 999 -> 1000
        return res;
    }
}
```
:::

::: practice max-consecutive-ones
@hint
Ek counter rakho jo abhi chal rahi 1s ki streak ginta hai. 0 milne pe us counter ka kya hoga?
@approach
Single pass. `cur` = current streak of 1s, `best` = ab tak ki max streak. 1 mile toh `cur++` aur `best` update; 0 mile toh `cur = 0`. `best` ko har 1 pe update karo, sirf 0 pe nahi, warna array 1s pe khatam hone pe last streak miss ho jaayegi.

Time: O(n). Space: O(1).

```java
class Solution {
    public int findMaxConsecutiveOnes(int[] nums) {
        int cur = 0, best = 0;
        for (int x : nums) {
            if (x == 1) best = Math.max(best, ++cur);
            else cur = 0;
        }
        return best;
    }
}
```
:::

::: practice richest-customer-wealth
@hint
Har customer (row) ki total wealth us row ka sum hai. Ab bas saari rows mein max chahiye.
@approach
Outer loop rows pe, inner loop us row ke elements ka sum. Har row ke baad `best` update karo. 2D array traversal ka sabse basic form hai, aur `for (int[] row : accounts)` wala enhanced for-loop isse clean bana deta hai.

Time: O(m * n). Space: O(1).

```java
class Solution {
    public int maximumWealth(int[][] accounts) {
        int best = 0;
        for (int[] customer : accounts) {
            int sum = 0;
            for (int money : customer) sum += money;
            best = Math.max(best, sum);
        }
        return best;
    }
}
```
:::

::: practice find-numbers-with-even-number-of-digits
@hint
Ek number ke digits kaise ginoge? `x / 10` kitni baar karna padta hai jab tak woh 0 na ho jaaye?
@approach
Har number ke digits gino: loop mein `v /= 10` jab tak `v > 0`, har baar count++. Count even ho toh answer++. Alternative: `String.valueOf(x).length()`, simple hai par har number pe ek String object banta hai. Values ≤ 10^5 hain, toh range check bhi chalega (10–99, 1000–9999 aur 100000 even digit wale hain), lekin digit loop zyada general hai.

Time: O(n * d), d ≤ 6 toh effectively O(n). Space: O(1).

```java
class Solution {
    public int findNumbers(int[] nums) {
        int count = 0;
        for (int x : nums) {
            int digits = 0;
            for (int v = x; v > 0; v /= 10) digits++;
            if (digits % 2 == 0) count++;
        }
        return count;
    }
}
```
:::

::: practice concatenation-of-array
@hint
Answer ki length 2n hai. `nums[i]` answer mein kin do indexes pe jaayega?
@approach
Size 2n ka array banao. Har i (0 se n - 1) ke liye `ans[i] = nums[i]` aur `ans[i + n] = nums[i]`, ek hi loop mein dono writes. Alternative: `System.arraycopy` do baar, complexity same.

Time: O(n). Space: O(n) output ke liye, extra O(1).

```java
class Solution {
    public int[] getConcatenation(int[] nums) {
        int n = nums.length;
        int[] ans = new int[2 * n];
        for (int i = 0; i < n; i++) {
            ans[i] = nums[i];
            ans[i + n] = nums[i];
        }
        return ans;
    }
}
```
:::

::: practice shuffle-the-array
@hint
Pehla half x's hai, doosra half y's. Output mein x_i aur y_i kaunse indexes pe baithenge?
@approach
Pattern: index math. i = 0 se n - 1 tak: `ans[2 * i] = nums[i]` (x_i) aur `ans[2 * i + 1] = nums[i + n]` (y_i). Bas ek loop.

Bonus (agar interviewer O(1) extra space maange): values ≤ 1000 hain jo 10 bits mein aa jaati hain, toh ek int mein do numbers pack kar sakte ho (`nums[i] |= nums[i + n] << 10`), phir end se unpack karke sahi jagah likho.

Time: O(n). Space: O(n) output ke liye.

```java
class Solution {
    public int[] shuffle(int[] nums, int n) {
        int[] ans = new int[2 * n];
        for (int i = 0; i < n; i++) {
            ans[2 * i] = nums[i];          // x_i
            ans[2 * i + 1] = nums[i + n];  // y_i
        }
        return ans;
    }
}
```
:::

::: quiz
@q Is code ki time complexity kya hai?

```java nocheck
for (int i = 0; i < n; i++)
    for (int j = i; j < n; j++)
        count++;
```
@options
- O(n)
- O(n log n)
- O(n^2)
- O(2^n)
@answer 3
@explain Inner loop n, n-1, ..., 1 baar chalta hai, total n(n+1)/2. Constants aur lower terms hatao toh O(n^2). `j = i` se shuru karne se kaam aadha hota hai, growth ka order nahi badalta.
:::

::: quiz
@q `for (int i = 1; i < n; i *= 2)` wala loop kitni baar chalega?
@options
- O(n)
- O(log n)
- O(sqrt n)
- O(n / 2)
@answer 2
@explain i ki values 1, 2, 4, 8, ... hain, n tak pahunchne mein log2(n) steps. Jab counter multiply/divide ho raha ho (add nahi), toh log n socho.
:::

::: quiz
@q Constraints mein n ≤ 10^5 hai. Kaunsa approach safely time limit mein chalega?
@options
- O(n^3)
- O(n^2)
- O(n log n)
- O(2^n)
@answer 3
@explain ~10^8 operations per second maan ke chalo. n^2 = 10^10 matlab TLE. n log n ≈ 1.7 * 10^6, aaram se chalega.
:::

::: quiz
@q Recursive `fib(n)` (bina memoization ke, `fib(n-1) + fib(n-2)`) ki time aur space complexity kya hai?
@options
- Time O(n), Space O(n)
- Time O(2^n), Space O(2^n)
- Time O(2^n), Space O(n)
- Time O(n^2), Space O(1)
@answer 3
@explain Recursion tree mein ~2^n calls hain, toh time O(2^n). Lekin ek time pe stack pe sirf ek root-to-leaf path hota hai jiski max length n hai, toh space O(n).
:::

::: quiz
@q Is code ka output kya hoga?

```java nocheck
Integer a = 1000, b = 1000;
System.out.println(a == b);
```
@options
- true
- false
- Compile error
- NullPointerException
@answer 2
@explain Integer cache sirf -128 se 127 tak hai. 1000 ke liye do alag objects bante hain aur `==` reference compare karta hai, toh false. `a.equals(b)` true deta.
:::

::: quiz
@q `int x = 100000 * 100000;` chalne ke baad x mein kya hoga?
@options
- 10000000000
- Compile error
- Ek galat (overflowed) value, bina kisi error ke
- ArithmeticException
@answer 3
@explain int multiplication silently wrap hota hai (x = 1410065408). Sahi value ke liye `(long) 100000 * 100000` likho, cast multiply se pehle.
:::

::: quiz
@q Max-heap ke liye comparator `(a, b) -> b - a` mein kya problem hai?
@options
- Yeh max-heap ki jagah min-heap bana deta hai
- Bahut bade positive/negative values pe subtraction overflow karke galat order deta hai
- PriorityQueue lambda comparator accept nahi karta
- Koi problem nahi, hamesha sahi hai
@answer 2
@explain Jaise a = -2 * 10^9, b = 2 * 10^9 pe `b - a` int range se bahar jaake negative ho jaata hai. `Integer.compare(b, a)` ya `Collections.reverseOrder()` use karo.
:::

::: quiz
@q `List<Integer> list = new ArrayList<>(List.of(5, 7, 1)); list.remove(1);` ke baad list kya hogi?
@options
- [5, 7]
- [5, 1]
- [7, 1]
- Compile error
@answer 2
@explain `remove(int index)` overload exact match hai, toh index 1 (value 7) hatta hai. Value 1 hataani ho toh `list.remove(Integer.valueOf(1))`.
:::

::: quiz
@q Loop mein n baar `s += ch` (s ek `String` hai) karne ki total time complexity kya hai?
@options
- O(n)
- O(n log n)
- O(n^2)
- O(1)
@answer 3
@explain String immutable hai, har `+=` naya String banake saare purane characters copy karta hai: 1 + 2 + ... + n = O(n^2). `StringBuilder.append` amortised O(1) hai, toh total O(n).
:::

::: quiz
@q Binary search mein `int mid = (lo + hi) / 2;` ki jagah `lo + (hi - lo) / 2` kyun likhte hain?
@options
- Kyunki yeh fast hai
- Kyunki `lo + hi` int overflow karke negative ho sakta hai
- Kyunki `(lo + hi) / 2` hamesha round up karta hai
- Dono mein koi fark nahi
@answer 2
@explain Jab lo aur hi dono ~10^9 ke paas hon toh `lo + hi` `Integer.MAX_VALUE` cross kar jaata hai. `hi - lo` kabhi overflow nahi karta, isliye `lo + (hi - lo) / 2` safe hai.
:::

::: drill w-java-stringbuilder-reverse
@problem
Ek string `s` ko reverse karke return karo, do tareekon se: (1) `StringBuilder.reverse()` se, (2) khud loop likh ke, `StringBuilder` mein end se characters append karke. Dono ka answer same hona chahiye. Output mein string ko `[ ]` mein print karo taaki empty string bhi dikhe.

| Input | Output |
|---|---|
| "hello" | [olleh] [olleh] |
| "Java DSA" | [ASD avaJ] [ASD avaJ] |
| "" | [] [] |
@hint
Java mein `String` immutable hai. Loop mein `res = res + ch` mat karo, `StringBuilder` lo.
@solution
`new StringBuilder(s).reverse().toString()` ek line ka kaam hai. Manual version mein `i = s.length() - 1` se 0 tak `sb.append(s.charAt(i))`. Ye drill asli mein yeh sikhata hai ki **String immutable hai**: loop mein `res += ch` har baar naya String object banata hai aur poora purana content copy karta hai, toh n characters ke liye O(n²) ho jaata hai. `StringBuilder` andar ek resizable char array rakhta hai, toh append amortized O(1) hai. Interview mein string banana ho toh hamesha StringBuilder.

```java run
public class Main {
    static String reverseBuiltIn(String s) {
        return new StringBuilder(s).reverse().toString();
    }

    static String reverseManual(String s) {
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = s.length() - 1; i >= 0; i--) {
            sb.append(s.charAt(i)); // amortized O(1), unlike String concatenation
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        for (String s : new String[]{"hello", "Java DSA", ""}) {
            System.out.println("[" + reverseBuiltIn(s) + "] [" + reverseManual(s) + "]");
        }
    }
}
```

```output
[olleh] [olleh]
[ASD avaJ] [ASD avaJ]
[] []
```

Time: O(n) dono tareekon mein. Space: O(n) — naya builder/string.
:::

::: drill w-java-sort-desc
@problem
Ek `int[]` ko **descending order** mein sort karke naya `int[]` return karo. Values poori `int` range mein ho sakti hain, `Integer.MIN_VALUE` aur `Integer.MAX_VALUE` bhi.

| Input | Output |
|---|---|
| [5, 2, 9, 1] | [9, 5, 2, 1] |
| [3, -1, 3] | [3, 3, -1] |
| [2147483647, -2147483648, 0] | [2147483647, 0, -2147483648] |
@hint
`Arrays.sort(int[])` Comparator nahi leta. Comparator sirf objects (`Integer[]`) pe chalta hai.
@solution
Do raaste: (1) `int[]` ko `Integer[]` mein box karo, `Arrays.sort(boxed, Collections.reverseOrder())`, phir wapas `int[]`. (2) Primitive array ko ascending sort karo aur phir two pointers se reverse kar do. Ye bina boxing ke hai, isliye fast hai. Trap: comparator `(a, b) -> b - a` likhna. `b - a` overflow kar sakta hai (jaise `2147483647 - (-2147483648)`), aur tab order ulta-pulta ho jaata hai. Hamesha `Integer.compare(b, a)` ya `Collections.reverseOrder()` use karo.

```java run
import java.util.Arrays;
import java.util.Collections;

public class Main {
    // Way 1: box, sort with a comparator, unbox
    static int[] sortDescBoxed(int[] a) {
        Integer[] boxed = Arrays.stream(a).boxed().toArray(Integer[]::new);
        Arrays.sort(boxed, Collections.reverseOrder()); // never (x, y) -> y - x: it can overflow
        return Arrays.stream(boxed).mapToInt(Integer::intValue).toArray();
    }

    // Way 2: sort primitives ascending, then reverse in place (no boxing)
    static int[] sortDescPrimitive(int[] a) {
        int[] r = a.clone();
        Arrays.sort(r);
        for (int i = 0, j = r.length - 1; i < j; i++, j--) {
            int t = r[i]; r[i] = r[j]; r[j] = t;
        }
        return r;
    }

    public static void main(String[] args) {
        int[][] tests = {{5, 2, 9, 1}, {3, -1, 3}, {Integer.MAX_VALUE, Integer.MIN_VALUE, 0}};
        for (int[] t : tests) {
            System.out.println(Arrays.toString(sortDescBoxed(t)) + " " + Arrays.toString(sortDescPrimitive(t)));
        }
    }
}
```

```output
[9, 5, 2, 1] [9, 5, 2, 1]
[3, 3, -1] [3, 3, -1]
[2147483647, 0, -2147483648] [2147483647, 0, -2147483648]
```

Time: O(n log n). Space: O(n) — boxed array / copy.
:::

::: drill w-java-sort-pairs
@problem
Pairs ka ek `int[][]` diya hai (har pair `[first, second]`). Do order mein sort karke print karo:
- **Order A**: `first` ascending, tie ho toh `second` ascending.
- **Order B**: `first` ascending, tie ho toh `second` **descending**.

| Input | Order A | Order B |
|---|---|---|
| [[3,1],[1,2],[3,0],[1,1]] | [[1,1],[1,2],[3,0],[3,1]] | [[1,2],[1,1],[3,1],[3,0]] |
| [[2,5],[2,5],[0,9]] | [[0,9],[2,5],[2,5]] | [[0,9],[2,5],[2,5]] |
@hint
`Arrays.sort(pairs, comparator)` chalega, kyunki `int[]` khud ek object hai. Comparator mein pehle `first` compare karo, equal ho tabhi `second`.
@solution
Intervals, events, (value, index) pairs: DSA mein ye bahut aata hai. Comparator do style mein likh sakte ho: lambda `(a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1])`, ya chained `Comparator.comparingInt((int[] p) -> p[0]).thenComparingInt(p -> p[1])`. Descending ke liye arguments ulte karo: `Integer.compare(b[1], a[1])`. Trap: `a[0] - b[0]` likhna (bade numbers pe overflow). Aur chained version mein pehle lambda ka type `(int[] p)` likhna padta hai, warna Java type infer nahi kar paata.

```java run
import java.util.Arrays;
import java.util.Comparator;

public class Main {
    static int[][] orderA(int[][] pairs) {
        int[][] p = pairs.clone();
        Arrays.sort(p, Comparator.comparingInt((int[] x) -> x[0]).thenComparingInt(x -> x[1]));
        return p;
    }

    static int[][] orderB(int[][] pairs) {
        int[][] p = pairs.clone();
        Arrays.sort(p, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(b[1], a[1]));
        return p;
    }

    public static void main(String[] args) {
        int[][][] tests = {{{3, 1}, {1, 2}, {3, 0}, {1, 1}}, {{2, 5}, {2, 5}, {0, 9}}};
        for (int[][] t : tests) {
            System.out.println(Arrays.deepToString(orderA(t)));
            System.out.println(Arrays.deepToString(orderB(t)));
        }
    }
}
```

```output
[[1, 1], [1, 2], [3, 0], [3, 1]]
[[1, 2], [1, 1], [3, 1], [3, 0]]
[[0, 9], [2, 5], [2, 5]]
[[0, 9], [2, 5], [2, 5]]
```

Time: O(n log n). Space: O(n) — copy of the outer array (inner pairs shared).
:::

::: drill w-java-word-count
@problem
Ek sentence diya hai (lowercase words, beech mein ek ya zyada spaces, shuru/end mein bhi spaces ho sakte hain). Har word ka count nikaalo aur words ke **alphabetical order** mein print karo. Saath mein sabse zyada aane wala word bhi batao (tie ho toh alphabetically chhota).

| Input | Output |
|---|---|
| "the cat and the hat" | {and=1, cat=1, hat=1, the=2} top=the |
| "a a a b" | {a=3, b=1} top=a |
| "  to be  or not to be " | {be=2, not=1, or=1, to=2} top=be |
@hint
`s.trim().split("\\s+")` extra spaces sambhal leta hai. Count ke liye `map.merge(word, 1, Integer::sum)`.
@solution
`merge(key, 1, Integer::sum)` ka matlab: key nahi hai toh 1 daalo, hai toh purani value + 1. Ye `getOrDefault` wale pattern ka chhota version hai. Sorted print ke liye seedha `TreeMap` use karo (keys sorted rehti hain). Top word ke liye entries pe loop karo, aur TreeMap mein keys already sorted hain, toh strictly bada count milne pe hi update karne se tie mein alphabetically chhota word apne aap bach jaata hai. Trap: `split(" ")`. Multiple spaces pe ye empty strings deta hai, aur `""` bhi ek "word" gina jaayega.

```java run
import java.util.Map;
import java.util.TreeMap;

public class Main {
    static void wordCount(String s) {
        Map<String, Integer> cnt = new TreeMap<>(); // keys stay sorted
        for (String w : s.trim().split("\\s+")) {   // "\\s+" handles runs of spaces
            cnt.merge(w, 1, Integer::sum);
        }
        String top = null;
        int best = 0;
        for (Map.Entry<String, Integer> e : cnt.entrySet()) {
            if (e.getValue() > best) {              // strict >: on a tie the earlier (smaller) word stays
                best = e.getValue();
                top = e.getKey();
            }
        }
        System.out.println(cnt + " top=" + top);
    }

    public static void main(String[] args) {
        wordCount("the cat and the hat");
        wordCount("a a a b");
        wordCount("  to be  or not to be ");
    }
}
```

```output
{and=1, cat=1, hat=1, the=2} top=the
{a=3, b=1} top=a
{be=2, not=1, or=1, to=2} top=be
```

Time: O(W log W), W = words (TreeMap insert O(log W)). Space: O(W).
:::

::: drill w-java-deque
@problem
Ek int array diya hai. `ArrayDeque` ko do tarah use karo:
1. **Stack** (LIFO): saare elements push karo, phir pop karte jao jab tak khaali na ho. Pop ka order print karo.
2. **Queue** (FIFO): saare elements offer karo, phir poll karte jao. Poll ka order print karo.

| Input | Output |
|---|---|
| [1, 2, 3, 4] | stack: [4, 3, 2, 1] queue: [1, 2, 3, 4] |
| [5, 9] | stack: [9, 5] queue: [5, 9] |
| [] | stack: [] queue: [] |
@hint
Stack ke liye `push` / `pop` / `peek`, queue ke liye `offer` / `poll` / `peek`. Dono ek hi class ke methods hain.
@solution
`ArrayDeque` dono ends pe O(1) add/remove deta hai. **Stack**: `push(x)` = addFirst, `pop()` = removeFirst, toh jo last mein gaya woh pehle nikla. **Queue**: `offer(x)` = addLast, `poll()` = removeFirst, toh jo pehle gaya woh pehle nikla. Java ki purani `Stack` class synchronized aur legacy hai, aur `LinkedList` ka har node alag object hai. Interview mein `Deque<Integer> st = new ArrayDeque<>()` hi likho. Traps: ek hi deque pe `push` aur `offer` mix karna (dono alag ends pe daalte hain), aur khaali deque pe `pop()` (exception) vs `poll()` (null) ka fark bhoolna. ArrayDeque mein `null` daal bhi nahi sakte.

```java run
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

public class Main {
    static List<Integer> asStack(int[] arr) {
        Deque<Integer> st = new ArrayDeque<>();
        for (int x : arr) st.push(x);           // addFirst
        List<Integer> out = new ArrayList<>();
        while (!st.isEmpty()) out.add(st.pop()); // removeFirst: last in, first out
        return out;
    }

    static List<Integer> asQueue(int[] arr) {
        Deque<Integer> q = new ArrayDeque<>();
        for (int x : arr) q.offer(x);            // addLast
        List<Integer> out = new ArrayList<>();
        while (!q.isEmpty()) out.add(q.poll());  // removeFirst: first in, first out
        return out;
    }

    public static void main(String[] args) {
        int[][] tests = {{1, 2, 3, 4}, {5, 9}, {}};
        for (int[] t : tests) {
            System.out.println("stack: " + asStack(t) + " queue: " + asQueue(t));
        }
    }
}
```

```output
stack: [4, 3, 2, 1] queue: [1, 2, 3, 4]
stack: [9, 5] queue: [5, 9]
stack: [] queue: []
```

Time: O(n) — har operation O(1). Space: O(n).
:::

::: drill w-java-convert-collections
@problem
Ek `int[]` diya hai. Teen helper methods likho aur unhe chain karo:
1. `int[]` → `Integer[]`
2. `Integer[]` → `List<Integer>` (aisi list jisme baad mein add/sort kar sako)
3. List ko descending sort karo, phir `List<Integer>` → `int[]`

Har step ka result print karo. Saath mein dikhao ki `Arrays.asList(intArray)` ka size kya aata hai.

| Input | Output |
|---|---|
| [3, 1, 2] | [3, 1, 2] → [3, 1, 2] → [3, 2, 1], asList size = 1 |
| [] | [] → [] → [], asList size = 1 |
@hint
Streams: `Arrays.stream(a).boxed()` box karta hai, `list.stream().mapToInt(Integer::intValue)` unbox karta hai.
@solution
Java generics primitives ke saath kaam nahi karte (`List<int>` nahi hota), isliye ye conversions DSA code mein baar-baar aate hain. `Arrays.stream(a).boxed().toArray(Integer[]::new)` box karta hai. `new ArrayList<>(Arrays.asList(boxed))` ek modifiable list deta hai. Sirf `Arrays.asList(boxed)` fixed-size hota hai, us pe `add` karoge toh `UnsupportedOperationException`. Wapas: `list.stream().mapToInt(Integer::intValue).toArray()`. Bada trap: `Arrays.asList(intArray)` ek `List<int[]>` banata hai jisme **ek hi element** hai (poora array), isliye uska size hamesha 1 aata hai.

```java run
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class Main {
    static Integer[] toBoxed(int[] a) {
        return Arrays.stream(a).boxed().toArray(Integer[]::new);
    }

    static List<Integer> toList(Integer[] boxed) {
        return new ArrayList<>(Arrays.asList(boxed)); // modifiable copy; plain asList is fixed-size
    }

    static int[] toIntArray(List<Integer> list) {
        return list.stream().mapToInt(Integer::intValue).toArray();
    }

    public static void main(String[] args) {
        int[][] tests = {{3, 1, 2}, {}};
        for (int[] a : tests) {
            Integer[] boxed = toBoxed(a);
            List<Integer> list = toList(boxed);
            System.out.println(Arrays.toString(boxed) + " -> " + list);
            list.sort(Collections.reverseOrder());
            System.out.println(Arrays.toString(toIntArray(list)));
            System.out.println("Arrays.asList(int[]) size = " + Arrays.asList(a).size()); // a List<int[]> with one element
        }
    }
}
```

```output
[3, 1, 2] -> [3, 1, 2]
[3, 2, 1]
Arrays.asList(int[]) size = 1
[] -> []
[]
Arrays.asList(int[]) size = 1
```

Time: O(n) har conversion, sort O(n log n). Space: O(n).
:::
