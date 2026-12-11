# Programming Foundations

Yeh DSA track ka **Topic 0** hai, yaani LeetCode shuru karne se pehle ki class. Yahan koi fancy algorithm nahi hai. Yahan woh cheezein hain jo har tutor pehle hafte mein karwata hai: input lena, if-else, loops, patterns, digits ke saath khelna, recursion ki pehli seedhi, frequency count karna aur teen basic sorts.

Tum 4+ saal se Java likh rahe ho, toh syntax naya nahi lagega. Lekin production code aur logic-building do alag muscles hain. Production mein framework sochta hai, yahan tumhe khud sochna hai ki loop kitni baar chalega, `i` kahan se shuru hoga aur kahan rukega, aur last iteration mein kya hoga. Yahi muscle aage two pointers, sliding window aur DP mein kaam aayegi. Isliye yeh topic skip mat karna, chahe drills easy lagein.

## Is topic ko kaise use karein

Har drill ek chhota sawaal hai. Question bhi yahin hai, solution bhi yahin. LeetCode ka link nahi hai, kyunki in sawaalon ka maqsad judge pass karna nahi, haath ko set karna hai.

Har drill pe yeh routine follow karo:

1. **Question padho** aur examples ko haath se (copy pe) solve karo. Pattern wale drills mein pehle row-wise table banao.
2. **IntelliJ mein khud likho.** Ek scratch project bana lo jismein ek `Main.java` ho. Har drill ke liye usi file ko overwrite karte jao.
3. **Run karo** aur apna output question ke example se match karo.
4. Atak jao toh pehle **Hint** kholo. 10–15 minute baad bhi na bane toh **Solution** dekho.
5. Solution dekhne ke baad **bina dekhe dobara likho.** Copy-paste se muscle nahi banti.
6. Drill ko "done" mark karo. Drills revision queue mein nahi jaate, kyunki yeh one-time foundation hai.

::: tip
Har solution ek poora `public class Main` hai jismein `main` method hai. Use seedha IntelliJ mein paste karke Run kar sakte ho. Output block mein wahi likha hai jo exact print hona chahiye.
:::

## Java program ka skeleton

DSA practice ke liye har program ka dhaancha yahi hai:

```java
public class Main {
    // Logic always goes in its own static method
    static int square(int x) {
        return x * x;
    }

    public static void main(String[] args) {
        System.out.println(square(7));      // prints 49 and moves to the next line
        System.out.print("No newline ");    // stays on the same line
        System.out.print("here");
        System.out.println();               // just a newline
        System.out.printf("%d squared is %d%n", 5, square(5));
        System.out.printf("%.2f%n", 10 / 3.0); // 3.33
    }
}
```

| Method | Kya karta hai | Kab use karein |
|---|---|---|
| `System.out.println(x)` | Print + next line | Ek answer per line |
| `System.out.print(x)` | Sirf print, line wahi | Patterns: ek row ke andar ke characters |
| `System.out.printf(fmt, ...)` | Format ke saath print | Decimal places, aligned output |

Ek habit abhi se daal lo: **logic ko `main` mein mat bharo.** Har drill mein ek alag `static` method banao (jaise `countDigits(int n)`) aur `main` se usse call karo. LeetCode aur interviews mein bhi tumhe ek method hi likhna hota hai, `main` nahi.

## Input lena: Scanner aur BufferedReader

Interviews aur LeetCode mein input method ke parameters mein aata hai. Lekin GFG, HackerRank aur kai company OAs (online assessments) mein tumhe khud `System.in` se padhna padta hai.

**Scanner** sabse aasaan hai:

```java
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();           // reads the next integer
        long big = sc.nextLong();
        String word = sc.next();        // reads one word (stops at a space)
        sc.nextLine();                  // eat the rest of the current line
        String line = sc.nextLine();    // reads a full line, spaces included
        int[] arr = new int[n];
        for (int i = 0; i < n; i++) arr[i] = sc.nextInt();
        System.out.println(n + " " + big + " " + word + " " + line + " " + arr.length);
    }
}
```

::: warn
`nextInt()` ke baad turant `nextLine()` call karoge toh khaali string milegi, kyunki `nextInt()` number padh leta hai par line ka `\n` wahi chhod deta hai. Isliye beech mein ek extra `sc.nextLine()` daalte hain.
:::

**BufferedReader** fast hai. Jab input 10^5 se zyada numbers ka ho, Scanner slow pad jaata hai aur TLE de sakta hai:

```java
import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        int n = Integer.parseInt(br.readLine().trim());
        StringTokenizer st = new StringTokenizer(br.readLine());
        long sum = 0;
        for (int i = 0; i < n; i++) sum += Long.parseLong(st.nextToken());
        System.out.println(sum);
    }
}
```

Rule of thumb: chhote input pe Scanner, bade input (OA, competitive) pe BufferedReader + StringTokenizer. Output bhi bahut zyada ho toh har line `println` karne ke bajaye ek `StringBuilder` mein jodo aur end mein ek baar print karo.

## Data types, range aur overflow

| Type | Size | Range (approx) | Kab |
|---|---|---|---|
| `int` | 32 bit | -2.1 * 10^9 se 2.1 * 10^9 | Default for counts, indices |
| `long` | 64 bit | -9.2 * 10^18 se 9.2 * 10^18 | Sum, product, factorial, jab answer 10^9 cross kare |
| `double` | 64 bit | decimal numbers | Average, division jismein fraction chahiye |
| `char` | 16 bit | 0 se 65535 (Unicode) | Characters, aur unka arithmetic |
| `boolean` | — | true / false | Flags |

`Integer.MAX_VALUE` = 2147483647. Isse ek bhi zyada karo toh value ghoom ke negative ho jaati hai. Isse **overflow** kehte hain, aur Java koi error nahi deta, chup chaap galat answer deta hai.

```java
public class Main {
    public static void main(String[] args) {
        int a = 100000;
        int wrong = a * a;              // overflow: 1410065408, not 10^10
        long right = (long) a * a;      // cast BEFORE multiplying
        long alsoWrong = a * a;         // still wrong: int * int overflows first, then widens
        System.out.println(wrong + " " + right + " " + alsoWrong);
    }
}
```

::: interview
"Sum of n numbers, har number 10^9 tak" — interviewer yeh isliye bolta hai taaki dekhe tum `long` use karte ho ya nahi. Constraints padhte hi max possible answer ka andaaza lagao: 10^5 numbers * 10^9 = 10^14, toh `int` mein nahi aayega.
:::

## Operators: integer division aur % ka trap

- `7 / 2` = `3`. Dono `int` hain toh fraction kat jaata hai (round nahi hota, zero ki taraf truncate hota hai). `-7 / 2` = `-3`.
- `7 / 2.0` = `3.5`. Ek bhi side `double` ho toh decimal division.
- `7 % 2` = `1`. Remainder.
- **Negative ka trap:** Java mein `-7 % 2` = `-1`, `1` nahi. Remainder ka sign pehle number (dividend) jaisa hota hai. Isliye odd check `n % 2 == 1` likhoge toh negative odd numbers fail honge. Hamesha `n % 2 != 0` likho.
- `++i` pehle badhata hai phir value deta hai, `i++` pehle value deta hai phir badhata hai. Akele line pe dono same hain.
- `&&` aur `||` short-circuit hain: `i < n && arr[i] > 0` mein agar `i < n` false hai toh `arr[i]` check hi nahi hoga. Index-out-of-bounds se bachne ka yahi tareeka hai, isliye boundary check hamesha pehle likho.

## Decisions: if-else, ternary, switch

```java
public class Main {
    static String sign(int n) {
        if (n > 0) return "positive";
        else if (n < 0) return "negative";
        else return "zero";
    }

    static int max(int a, int b) {
        return a > b ? a : b;          // ternary: condition ? valueIfTrue : valueIfFalse
    }

    static String size(int code) {
        // Arrow switch (Java 14+): no fall-through, no break needed
        return switch (code) {
            case 1 -> "small";
            case 2, 3 -> "medium";
            default -> "large";
        };
    }

    public static void main(String[] args) {
        System.out.println(sign(-4) + " " + max(3, 8) + " " + size(3));
    }
}
```

If-else ladder mein **order matter karta hai**. Pehli true condition jeet jaati hai, baaki check hi nahi hoti. Isliye grade wale sawaal mein `marks >= 90` pehle aata hai, `marks >= 75` baad mein. Ulta likha toh 95 waale ko bhi B mil jaayega.

Purane style ke `switch` (colon wale) mein har case ke baad `break` bhoolna classic bug hai: control agle case mein "fall through" kar jaata hai. Arrow switch (`->`) mein yeh problem hi nahi hai, toh wahi use karo.

## Loops: for, while, do-while

| Loop | Kab use karein |
|---|---|
| `for (int i = 0; i < n; i++)` | Pata hai kitni baar chalana hai (array traverse, 1 se n) |
| `while (n > 0)` | Pata nahi kitni baar, bas condition pata hai (digits nikalna, jab tak kuch bacha hai) |
| `do { } while (cond);` | Body kam se kam ek baar chalni hi chahiye (menu, `n = 0` ke digits) |

- `break` poora loop tod deta hai. `continue` sirf current iteration skip karta hai.
- Nested loop mein `break` sirf andar wala loop todta hai.
- **Off-by-one** sabse common bug hai: `i < n` vs `i <= n`. Ek line mein khud se pucho: "pehli value kya hai, aakhri value kya hai, total kitni baar chala?" `for (int i = 1; i <= n; i++)` n baar chalta hai, `for (int i = 0; i < n; i++)` bhi n baar, lekin values alag hain.

## Loop ko dry run kaise karein

Dry run matlab code ko computer ki tarah haath se chalana. Ek table banao jismein har variable ka column ho, aur har iteration ki ek row.

Example: `sum = 0; for (i = 1; i <= 4; i++) sum += i;`

| i | condition `i <= 4` | sum (baad mein) |
|---|---|---|
| 1 | true | 1 |
| 2 | true | 3 |
| 3 | true | 6 |
| 4 | true | 10 |
| 5 | false | loop khatam |

Interview mein bhi code likhne ke baad yahi karna hota hai. Jo bug run karke milta, woh dry run mein pehle hi pakda jaata hai.

## Functions (static methods) aur pass-by-value

Function = ek naam wala chhota kaam. Inputs parameters mein aate hain, output `return` se jaata hai. `void` method kuch return nahi karta, bas kaam karta hai (jaise print).

Java **hamesha pass-by-value** hai. Iska matlab:

- `int` jaise primitive pass karo toh method ko uski **copy** milti hai. Method ke andar badlo, bahar wala nahi badlega.
- Array pass karo toh **reference ki copy** milti hai. Dono ek hi array ko point karte hain, toh method ke andar `arr[0] = 99` kiya toh bahar bhi dikhega. Lekin method ke andar `arr = new int[5]` kiya toh bahar wala nahi badlega.

```java
public class Main {
    static void tryChange(int x, int[] arr) {
        x = 100;          // changes only the local copy
        arr[0] = 100;     // changes the caller's array (same object)
        arr = new int[]{7, 7};  // local variable now points elsewhere; caller unaffected
    }

    public static void main(String[] args) {
        int x = 1;
        int[] a = {1, 2, 3};
        tryChange(x, a);
        System.out.println(x + " " + a[0]);   // 1 100
    }
}
```

Yeh baat recursion aur backtracking mein bahut kaam aayegi, jab array ko modify karke "undo" karna padega.

## Arrays aur Strings basics

```java
public class Main {
    public static void main(String[] args) {
        int[] arr = new int[5];               // all zeros
        int[] nums = {4, 1, 3};
        System.out.println(nums.length);      // 3 (field, no brackets)

        String s = "hello";
        System.out.println(s.length());       // 5 (method, with brackets)
        System.out.println(s.charAt(1));      // e
        char c = 'a';
        System.out.println((char) (c + 1));   // b  (char arithmetic gives an int, cast back)
        System.out.println('c' - 'a');        // 2  (position of a letter in the alphabet)
        System.out.println('7' - '0');        // 7  (digit character to int)

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 3; i++) sb.append(i);
        sb.append('!');
        System.out.println(sb.reverse());     // !210
        System.out.println(arr[0] + nums[2]);
    }
}
```

- Array ka size fixed hai. Index `0` se `length - 1` tak. `arr[length]` = `ArrayIndexOutOfBoundsException`.
- String **immutable** hai. `s + "x"` har baar nayi string banata hai, toh loop mein string jodna O(n^2) ho jaata hai. Loop mein hamesha `StringBuilder`.
- String compare `s1.equals(s2)` se, `==` se nahi. `==` reference compare karta hai.
- `char` aslee mein ek number hai: `'A'` = 65, `'a'` = 97, `'0'` = 48. Exact numbers yaad rakhne ki zaroorat nahi, bas `c - 'a'` aur `(char) ('A' + i)` wala trick yaad rakho.

## Pattern problems kaise sochein

Pattern printing loops ka gym hai. Har pattern ek hi recipe se banta hai:

1. **Outer loop = rows.** Kitni lines print hongi? Usually `n`, kabhi `2n - 1` ya `2n`.
2. **Har row mein kya kya hai?** Left se right: pehle spaces? Phir stars/numbers? Phir aur spaces? Har hisse ke liye ek alag inner loop.
3. **Har hisse ki count row number `i` ke formula mein nikalo.** Iske liye ek chhoti table banao.
4. Row khatam hone pe `System.out.println()`.

Example, n = 4 ka star pyramid:

```text
   *
  ***
 *****
*******
```

| Row i | Spaces | Stars |
|---|---|---|
| 1 | 3 | 1 |
| 2 | 2 | 3 |
| 3 | 1 | 5 |
| 4 | 0 | 7 |

Table se formula dikh gaya: spaces = `n - i`, stars = `2 * i - 1`. Ab code bas table ka translation hai:

```java
public class Main {
    public static void main(String[] args) {
        int n = 4;
        for (int i = 1; i <= n; i++) {
            for (int s = 0; s < n - i; s++) System.out.print(" ");
            for (int k = 0; k < 2 * i - 1; k++) System.out.print("*");
            System.out.println();
        }
    }
}
```

::: tip
Pattern dekh ke seedha code likhne ki koshish mat karo. Pehle table, phir formula, phir code. Symmetric patterns (diamond, butterfly) ko do halves mein todo: upar wala half aur neeche wala half, dono ki alag table.
:::

## Digit extraction: % 10 aur / 10

Kisi bhi number ke digits nikalne ka ek hi funda hai:

- `n % 10` = **last digit** (1234 % 10 = 4)
- `n / 10` = **last digit hata do** (1234 / 10 = 123)

Inko loop mein chalao jab tak `n > 0` hai:

| n | n % 10 (digit) | n / 10 (bacha) |
|---|---|---|
| 1234 | 4 | 123 |
| 123 | 3 | 12 |
| 12 | 2 | 1 |
| 1 | 1 | 0 |

Isi ek loop se count digits, sum of digits, reverse number, palindrome, Armstrong, sab bante hain. Number ko ulta jodna ho toh `rev = rev * 10 + digit`. Har step O(1) aur loop `log10(n) + 1` baar chalta hai, toh complexity **O(log n)** hai (digits ki ginti).

Teen traps: `n = 0` pe `while (n > 0)` ek baar bhi nahi chalega (0 ke 1 digit hain). Negative number pe `n % 10` negative digit deta hai, toh pehle `Math.abs` lo. Aur reverse karte waqt `int` overflow ho sakta hai, toh `long` mein jodo.

## Recursion basics

Recursion = function jo khud ko call kare, lekin **chhote input** pe. Har recursive function ke do hisse:

1. **Base case**: sabse chhota input jiska answer seedha pata hai. Yahan ruk jaao. Base case nahi hai toh function kabhi nahi rukega aur `StackOverflowError` aayega.
2. **Recursive case**: problem ko chhota karke khud ko call karo, aur us answer se apna answer banao.

Har call **call stack** pe ek naya frame banata hai, apne local variables ke saath. `fact(3)` ka stack:

```text
fact(3) waits for fact(2)
  fact(2) waits for fact(1)
    fact(1) returns 1          <- base case
  fact(2) returns 2 * 1 = 2
fact(3) returns 3 * 2 = 6
```

Recursion likhne ke do style hain:

| Style | Idea | Example |
|---|---|---|
| **Parameterised** | Answer ko parameter mein saath le ke chalo, base case pe print/return | `sum(i, acc)`: `sum(i - 1, acc + i)` |
| **Functional** | Function khud answer return kare, chhote answer se bada answer banao | `sum(n) = n + sum(n - 1)` |

**Print call se pehle ya baad mein?** Yeh recursion ka pehla "aha" moment hai:

```java
public class Main {
    static void before(int n) {
        if (n == 0) return;
        System.out.print(n + " ");   // work BEFORE the call: prints on the way down
        before(n - 1);
    }

    static void after(int n) {
        if (n == 0) return;
        after(n - 1);
        System.out.print(n + " ");   // work AFTER the call: prints on the way back up
    }

    public static void main(String[] args) {
        before(3);                   // 3 2 1
        System.out.println();
        after(3);                    // 1 2 3
        System.out.println();
    }
}
```

`after` mein print tab hota hai jab neeche wali saari calls khatam ho chuki hon. Isko "backtracking" style kehte hain, aur aage trees, DFS aur backtracking topic mein yahi trick baar baar aayegi.

::: warn
Java ka default stack depth roughly 10^4 recursive calls tak safe hai. n = 10^5 ya 10^6 pe simple recursion bhi `StackOverflowError` de sakta hai. Aise case mein loop use karo.
:::

## Hashing basics: count karna seekho

Hashing ka simplest roop: **pehle se count karke rakh lo, phir har sawaal ka jawab O(1) mein do.** "Yeh number kitni baar aaya?" ka jawab har baar poora array scan karke dena O(n) per query hai. Ek baar count kar lo toh har query O(1).

| Kab | Kya use karo | Example |
|---|---|---|
| Values chhoti aur non-negative (jaise 0 se 10^6) | `int[] freq = new int[MAX + 1]` | `freq[x]++` |
| Sirf lowercase letters | `int[] freq = new int[26]` | `freq[c - 'a']++` |
| Values badi, negative, ya Strings | `HashMap<Integer, Integer>` | `map.merge(x, 1, Integer::sum)` |

- Array hashing fastest hai, lekin size max value jitna chahiye. 10^9 tak values ho toh array nahi bana sakte, HashMap lo.
- HashMap ke operations **average** O(1) hain.
- `HashMap` ka iteration order random jaisa hai. Output mein sorted order chahiye toh `TreeMap`, ya insertion order chahiye toh `LinkedHashMap`.
- Sirf "dekha hai ya nahi" chahiye (count nahi) toh `HashSet`.

## Basic sorting: ek overview

Teen basic sorts, teeno O(n^2) worst case. Interview mein inhe directly kam hi poocha jaata hai, lekin inke andar ke ideas (swap, shift, "sorted part badhta hai") aage har jagah aate hain.

| Sort | Idea ek line mein | Best | Worst | Stable? |
|---|---|---|---|---|
| Selection | Har round mein bache hue part ka **minimum** dhoondho aur aage swap karo | O(n^2) | O(n^2) | Nahi |
| Bubble | Pados wale elements compare karo, bada aage swap. Har round mein sabse bada end pe "bubble" ho jaata hai | O(n) (early exit) | O(n^2) | Haan |
| Insertion | Left ka part sorted hai. Agla element utha ke sorted part mein sahi jagah **shift karke** daalo (taash ke patte jaise) | O(n) (already sorted) | O(n^2) | Haan |

**Stable** matlab equal values ka original order bana rehta hai. Jab objects ko ek field pe sort karte ho (jaise age se, aur pehle naam se sorted tha), tab stability matter karti hai. Real code mein `Arrays.sort` use karo (primitives pe O(n log n) dual-pivot quicksort, objects pe stable TimSort). Merge sort aur quick sort Topic 11 mein detail mein aayenge.

## Agar question mein X dikhe → Y socho

| Question mein dikhe | Socho |
|---|---|
| "Read N numbers" / OA style input | Scanner (chhota input) ya BufferedReader (bada input) |
| Answer 10^9 se bada ho sakta hai, sum / product / factorial | `long`, multiply se pehle cast |
| Even / odd, divisible by k | `%`, negative ka dhyaan: `!= 0` likho |
| Kai ranges / categories (grade, slab) | if-else ladder, sabse strict condition pehle |
| Fixed values pe alag alag kaam (day, operator) | Arrow `switch` |
| Star / number / letter shapes | Row table: spaces, chars, formula in `i` |
| Digits, reverse, palindrome number | `% 10` aur `/ 10` ka loop |
| "Print 1 to N without a loop", chhota input | Recursion: base case + chhota call |
| "Kitni baar aaya", duplicates, first unique | Frequency array / `HashMap` |
| Chhota array sort karna hai, ya sort ka logic poocha | Selection / bubble / insertion idea, warna `Arrays.sort` |

## Pitfalls jo beginners ko sabse zyada fail karwaate hain

- `int` overflow: sum, factorial, `a * b`. Constraints dekho, `long` lo, multiply se pehle cast karo.
- `n % 2 == 1` se odd check: negative odd pe fail. `n % 2 != 0` likho.
- Integer division: `5 / 2` = 2. Average chahiye toh `5 / 2.0` ya `(double) sum / n`.
- Min/max ko `0` se initialise karna. Sab numbers negative hon toh max galat aayega. `arr[0]` se ya `Integer.MIN_VALUE` / `Integer.MAX_VALUE` se shuru karo.
- Off-by-one: `i <= n` vs `i < n`. Pehli aur aakhri value bolke check karo.
- Pattern mein `println` galat jagah: inner loop ke andar `println` daala toh har character nayi line pe.
- `n = 0` ka case bhool jaana (digits ke loops, factorial, sum).
- Recursion mein base case bhoolna, ya input ko chhota na karna (`f(n)` ke andar phir se `f(n)`).
- Loop mein `String +=`: O(n^2). `StringBuilder` lo.
- Old-style `switch` mein `break` bhoolna. Arrow switch use karo.

::: quiz
@q Java mein `-7 % 2` ka result kya hai?
@options
- 1
- -1
- 0
- Compile error
@answer 2
@explain Java mein remainder ka sign dividend (pehle number) jaisa hota hai, toh `-7 % 2` = `-1`. Isliye odd check `n % 2 != 0` se karte hain, `== 1` se nahi.
:::

::: quiz
@q `int a = 100000; long x = a * a;` ke baad x mein kya hoga?
@options
- 10000000000
- Overflow hui galat value, kyunki multiplication int mein hua
- Compile error
- 0
@answer 2
@explain `a * a` pehle `int` mein calculate hota hai aur overflow ho jaata hai, phir galat value long mein widen hoti hai. Sahi tareeka: `(long) a * a`.
:::

::: quiz
@q `nextInt()` ke turant baad `nextLine()` call karne pe usually kya milta hai?
@options
- Agli poori line
- Khaali string, kyunki pichli line ka newline abhi bacha tha
- Exception
- Agla integer
@answer 2
@explain `nextInt()` sirf number padhta hai, line ka `\n` chhod deta hai. Agla `nextLine()` wahi bacha hua khaali hissa padh leta hai. Beech mein ek extra `sc.nextLine()` daalo.
:::

::: quiz
@q n = 5 ke star pyramid (center aligned, sabse neeche 9 stars) mein row i (1 se shuru) mein kitne spaces aur stars hain?
@options
- spaces = i, stars = 2i
- spaces = n - i, stars = 2i - 1
- spaces = n - i, stars = i
- spaces = 2i - 1, stars = n - i
@answer 2
@explain Row 1 mein 4 spaces + 1 star, row 5 mein 0 spaces + 9 stars. Table banao toh spaces = n - i aur stars = 2i - 1 nikalta hai.
:::

::: quiz
@q Ek positive integer n ke digits count karne wale loop (`while (n > 0) { n /= 10; count++; }`) ki time complexity kya hai?
@options
- O(1)
- O(n)
- O(log n)
- O(sqrt n)
@answer 3
@explain Har step mein n 10 guna chhota hota hai, toh loop number ke digits jitni baar chalta hai, yaani log10(n) + 1. Yeh O(log n) hai.
:::

::: quiz
@q Is code ka output kya hai?

```java nocheck
static void f(int n) {
    if (n == 0) return;
    f(n - 1);
    System.out.print(n + " ");
}
// f(3)
```
@options
- 3 2 1
- 1 2 3
- 3 2 1 0
- Kuch print nahi hoga
@answer 2
@explain Print recursive call ke **baad** hai, toh woh tab chalta hai jab neeche ki saari calls return ho chuki hon. Sabse gehri call (n = 1) sabse pehle print karti hai: 1 2 3.
:::

::: quiz
@q Recursive function mein base case na ho toh kya hota hai?
@options
- Function ek baar chalke ruk jaata hai
- Compile error aata hai
- Calls kabhi nahi rukti aur StackOverflowError aata hai
- Function 0 return karta hai
@answer 3
@explain Har call stack pe ek frame banati hai. Rukne ki condition nahi hai toh frames bante jaate hain jab tak stack bhar na jaaye, phir StackOverflowError.
:::

::: quiz
@q Ek string mein sirf lowercase letters hain. Har letter ki frequency ke liye sabse simple aur fast structure kaunsa hai?
@options
- `HashMap<Character, Integer>`
- `int[26]` with index `c - 'a'`
- `TreeMap<Character, Integer>`
- `ArrayList<Character>`
@answer 2
@explain Sirf 26 possible keys hain, toh fixed size ka `int[26]` sabse fast hai aur hashing ka overhead nahi. HashMap tab lo jab values badi, negative ya arbitrary hon.
:::

::: quiz
@q Already sorted array pe kaunsa basic sort O(n) mein khatam ho jaata hai?
@options
- Selection sort
- Insertion sort
- Teeno O(n^2) hi lete hain
- Koi nahi
@answer 2
@explain Insertion sort mein har element apne left wale se compare hota hai aur sorted input pe koi shift nahi hota, toh n - 1 comparisons. Selection sort har baar minimum dhoondhta hai, toh hamesha O(n^2). (Bubble sort bhi early-exit flag ke saath O(n) ho jaata hai.)
:::

::: quiz
@q Kaunsa basic sort **stable** nahi hai?
@options
- Bubble sort
- Insertion sort
- Selection sort
- Teeno stable hain
@answer 3
@explain Selection sort minimum ko door wali position se swap karta hai, jisse equal values ka order badal sakta hai. Example: `[2a, 2b, 1]` mein 1 aur 2a swap hote hain → `[1, 2b, 2a]`.
:::

::: drill w-sum-of-two-numbers
@problem
Keyboard (standard input) se do integers padho, jo ek hi line mein space se separated hain, aur unka sum print karo. Yeh tumhara pehla "input lo, process karo, output do" program hai.

| Input | Output |
|---|---|
| `3 5` | `8` |
| `-4 10` | `6` |
| `1000000000 1000000000` | `2000000000` |

Numbers `-10^9` se `10^9` tak ho sakte hain.
@hint
`Scanner sc = new Scanner(System.in);` aur `sc.nextInt()` do baar. Teesra example dhyaan se dekho: 2 * 10^9 `int` mein aata hai kya?
@solution
`Scanner` se do baar `nextInt()` karo. Trap: dono numbers 10^9 ho sakte hain aur unka sum 2 * 10^9 hai, jo `Integer.MAX_VALUE` (2147483647 ≈ 2.1 * 10^9) se zyada hai. Toh numbers ko `long` mein padho (`nextLong()`), warna sum overflow hoke negative aa jaayega.

```java run
import java.util.Scanner;

public class Main {
    static long sum(long a, long b) {
        return a + b;
    }

    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        long a = sc.nextLong();   // long, because a + b can cross the int range
        long b = sc.nextLong();
        System.out.println(sum(a, b));
    }
}
```

```input
1000000000 1000000000
```

```output
2000000000
```

IntelliJ mein Run karne ke baad console mein `1000000000 1000000000` type karke Enter dabao. Baaki examples bhi try karo.

Time: O(1). Space: O(1).
:::

::: drill w-even-or-odd
@problem
Ek integer `n` diya hai. Agar woh even hai toh `Even` print karo, warna `Odd`. `n` negative ya zero bhi ho sakta hai.

| Input | Output |
|---|---|
| 4 | Even |
| -7 | Odd |
| 0 | Even |
@hint
`n % 2` dekho. Java mein `-7 % 2` ka result kya aata hai?
@solution
Jo number 2 se poora divide ho jaaye (remainder 0) woh even hai, aur 0 bhi even hai. Trap: `n % 2 == 1` likhoge toh `-7` pe fail hoga, kyunki Java mein `-7 % 2` = `-1` aata hai. Isliye `n % 2 == 0` se even check karo, aur baaki sab odd.

```java run
public class Main {
    static String evenOrOdd(int n) {
        return n % 2 == 0 ? "Even" : "Odd";   // works for negatives too
    }

    public static void main(String[] args) {
        System.out.println(evenOrOdd(4));
        System.out.println(evenOrOdd(-7));
        System.out.println(evenOrOdd(0));
    }
}
```

```output
Even
Odd
Even
```

Time: O(1). Space: O(1).
:::

::: drill w-largest-of-three
@problem
Teen integers `a`, `b`, `c` diye hain. Inmein se sabse bada return karo. Numbers negative ho sakte hain aur barabar bhi ho sakte hain.

| Input | Output |
|---|---|
| 3 9 5 | 9 |
| -1 -8 -3 | -1 |
| 7 7 2 | 7 |
@hint
Ek variable `max = a` se shuru karo, phir `b` aur `c` se compare karke update karo.
@solution
Do tareeke hain. Ek, nested if-else: `a >= b && a >= c` toh `a`, warna `b >= c` toh `b`, warna `c`. Doosra, jo zyada clean hai aur 3 se zyada numbers pe bhi scale karta hai: `max = a` rakho aur har agle number se compare karo. Trap: `>` ki jagah `>=` ka dhyaan, aur `max = 0` se shuru mat karna, warna sab negative hone pe 0 aa jaayega.

```java run
public class Main {
    static int largest(int a, int b, int c) {
        int max = a;              // start from a real value, never from 0
        if (b > max) max = b;
        if (c > max) max = c;
        return max;
    }

    public static void main(String[] args) {
        System.out.println(largest(3, 9, 5));
        System.out.println(largest(-1, -8, -3));
        System.out.println(largest(7, 7, 2));
    }
}
```

```output
9
-1
7
```

Real code mein `Math.max(a, Math.max(b, c))` bhi likh sakte ho.

Time: O(1). Space: O(1).
:::

::: drill w-leap-year
@problem
Ek saal (year) diya hai. Batao ki woh leap year hai ya nahi. Rule: jo saal 400 se divide ho woh leap year hai. Jo 100 se divide ho (lekin 400 se nahi) woh leap year **nahi** hai. Baaki jo 4 se divide ho woh leap year hai.

Output `Leap year` ya `Not a leap year`.

| Input | Output |
|---|---|
| 2024 | Leap year |
| 1900 | Not a leap year |
| 2000 | Leap year |
| 2023 | Not a leap year |
@hint
Conditions ko strict se loose order mein check karo: pehle 400, phir 100, phir 4.
@solution
Teen conditions hain aur unka order hi poora game hai. Pehle sabse strict wali check karo (400), phir uska exception (100), phir general rule (4). Ek line mein: `(y % 4 == 0 && y % 100 != 0) || y % 400 == 0`. Trap: sirf `y % 4 == 0` check karna, jisse 1900 galti se leap year ban jaata hai.

```java run
public class Main {
    static boolean isLeap(int year) {
        if (year % 400 == 0) return true;   // 2000, 2400
        if (year % 100 == 0) return false;  // 1900, 2100
        return year % 4 == 0;               // 2024
    }

    public static void main(String[] args) {
        int[] years = {2024, 1900, 2000, 2023};
        for (int y : years) {
            System.out.println(isLeap(y) ? "Leap year" : "Not a leap year");
        }
    }
}
```

```output
Leap year
Not a leap year
Leap year
Not a leap year
```

Time: O(1). Space: O(1).
:::

::: drill w-grade-calculator
@problem
Ek student ke marks (0 se 100) diye hain. Grade print karo:

| Marks | Grade |
|---|---|
| 90 – 100 | A |
| 75 – 89 | B |
| 60 – 74 | C |
| 40 – 59 | D |
| 0 – 39 | F |

Marks 0 se kam ya 100 se zyada hon toh `Invalid` print karo.

| Input | Output |
|---|---|
| 95 | A |
| 75 | B |
| 59 | D |
| 12 | F |
| 105 | Invalid |
@hint
Pehle invalid range nikaal do, phir if-else ladder sabse bade cut-off (90) se neeche ki taraf.
@solution
If-else ladder mein pehli true condition jeet jaati hai. Isliye sabse pehle invalid input reject karo, phir `>= 90`, `>= 75`, `>= 60`, `>= 40` is order mein. Har condition mein upper limit likhne ki zaroorat nahi, kyunki upar wali condition fail hui tabhi neeche aaye ho. Trap: order ulta likhna (`>= 40` pehle), jisse 95 ko bhi D mil jaata hai. Aur boundary values (75, 60) pe `>` ki jagah `>=` ka dhyaan.

```java run
public class Main {
    static String grade(int marks) {
        if (marks < 0 || marks > 100) return "Invalid";
        if (marks >= 90) return "A";
        else if (marks >= 75) return "B";
        else if (marks >= 60) return "C";
        else if (marks >= 40) return "D";
        else return "F";
    }

    public static void main(String[] args) {
        int[] tests = {95, 75, 59, 12, 105};
        for (int m : tests) System.out.println(grade(m));
    }
}
```

```output
A
B
D
F
Invalid
```

Time: O(1). Space: O(1).
:::

::: drill w-day-of-week-switch
@problem
Ek number `d` diya hai (1 se 7). Din ka naam print karo: 1 = Monday, 2 = Tuesday, ... 7 = Sunday. Koi aur number ho toh `Invalid day` print karo.

| Input | Output |
|---|---|
| 1 | Monday |
| 5 | Friday |
| 7 | Sunday |
| 9 | Invalid day |
@hint
Fixed values pe alag alag answer: `switch` ka perfect case. Arrow switch (`case 1 -> ...`) use karo.
@solution
Jab ek variable ki fixed values pe alag alag kaam ho, tab `switch` if-else ladder se zyada readable hai. Java 14+ ka arrow switch ek value return kar sakta hai aur usmein fall-through nahi hota, toh `break` bhoolne wala bug hi nahi hai. `default` invalid input sambhalta hai. (Alternative: `String[] days = {...}` aur `days[d - 1]`, lekin range check khud karna padega.)

```java run
public class Main {
    static String dayName(int d) {
        return switch (d) {
            case 1 -> "Monday";
            case 2 -> "Tuesday";
            case 3 -> "Wednesday";
            case 4 -> "Thursday";
            case 5 -> "Friday";
            case 6 -> "Saturday";
            case 7 -> "Sunday";
            default -> "Invalid day";
        };
    }

    public static void main(String[] args) {
        int[] tests = {1, 5, 7, 9};
        for (int d : tests) System.out.println(dayName(d));
    }
}
```

```output
Monday
Friday
Sunday
Invalid day
```

Time: O(1). Space: O(1).
:::

::: drill w-sum-first-n
@problem
Ek positive integer `n` diya hai. `1 + 2 + 3 + ... + n` ka sum return karo. Do tareekon se karo: ek loop se, aur ek formula se. `n` 10^5 tak ho sakta hai.

| Input | Output |
|---|---|
| 5 | 15 |
| 1 | 1 |
| 100000 | 5000050000 |
@hint
Loop: `sum += i`. Formula: `n * (n + 1) / 2`. Teesre example ka answer `int` mein aata hai kya?
@solution
Loop wala tareeka O(n) hai: 1 se n tak `sum += i`. Formula `n * (n + 1) / 2` O(1) hai (Gauss ki trick: 1 + n, 2 + (n - 1), ... har pair ka sum n + 1, aur n/2 pairs). Trap: n = 10^5 pe answer 5 * 10^9 hai, jo `int` mein overflow karega. `sum` ko `long` rakho, aur formula mein multiply se pehle `(long)` cast karo.

```java run
public class Main {
    static long sumLoop(int n) {
        long sum = 0;                         // long: the answer can exceed 2.1 * 10^9
        for (int i = 1; i <= n; i++) sum += i;
        return sum;
    }

    static long sumFormula(int n) {
        return (long) n * (n + 1) / 2;        // cast before multiplying
    }

    public static void main(String[] args) {
        int[] tests = {5, 1, 100000};
        for (int n : tests) {
            System.out.println(sumLoop(n) + " " + sumFormula(n));
        }
    }
}
```

```output
15 15
1 1
5000050000 5000050000
```

Time: loop O(n), formula O(1). Space: O(1).
:::

::: drill w-multiplication-table
@problem
Ek integer `n` diya hai. Uska 1 se 10 tak ka table is format mein print karo: `n x i = result`.

Input `7` ka output:

```text
7 x 1 = 7
7 x 2 = 14
7 x 3 = 21
...
7 x 10 = 70
```
@hint
`for (int i = 1; i <= 10; i++)` aur har line string jod ke print karo.
@solution
Loop ki pehli value 1 aur aakhri 10 hai, toh `i = 1; i <= 10`. Har line `n + " x " + i + " = " + (n * i)`. Trap: `n * i` ko bracket mein na rakhna. String concatenation left se right hota hai, toh `"... = " + n * i` theek hai (multiply pehle hota hai), lekin `"..." + n + i` likha toh numbers jud ke string ban jaayenge ("71" jaisa). Brackets se intent saaf rakho.

```java run
public class Main {
    static void printTable(int n) {
        for (int i = 1; i <= 10; i++) {
            System.out.println(n + " x " + i + " = " + (n * i));
        }
    }

    public static void main(String[] args) {
        printTable(7);
    }
}
```

```output
7 x 1 = 7
7 x 2 = 14
7 x 3 = 21
7 x 4 = 28
7 x 5 = 35
7 x 6 = 42
7 x 7 = 49
7 x 8 = 56
7 x 9 = 63
7 x 10 = 70
```

Time: O(1) (hamesha 10 lines). Space: O(1).
:::

::: drill w-factorial-iterative
@problem
Ek non-negative integer `n` (0 se 20) diya hai. `n! = 1 * 2 * 3 * ... * n` loop se nikalo. Yaad rakho `0! = 1`.

| Input | Output |
|---|---|
| 5 | 120 |
| 0 | 1 |
| 20 | 2432902008176640000 |
@hint
`result = 1` se shuru karo (0 se nahi!) aur 2 se n tak multiply karte jao. 20! kitna bada hai?
@solution
Product ka loop hamesha `1` se shuru hota hai, kyunki 1 multiplication ka identity hai (jaise sum ka 0). n = 0 pe loop chalega hi nahi aur answer 1 bachega, jo sahi hai. Trap: `int` mein sirf 12! tak aata hai, 13! overflow. `long` mein 20! tak aata hai, 21! `long` bhi overflow karta hai. Usse bade ke liye `BigInteger` chahiye.

```java run
public class Main {
    static long factorial(int n) {
        long result = 1;              // identity for multiplication; also handles n = 0
        for (int i = 2; i <= n; i++) result *= i;
        return result;
    }

    public static void main(String[] args) {
        System.out.println(factorial(5));
        System.out.println(factorial(0));
        System.out.println(factorial(20));
    }
}
```

```output
120
1
2432902008176640000
```

Time: O(n). Space: O(1).
:::

::: drill w-simple-calculator
@problem
Do integers `a`, `b` aur ek operator character diya hai (`+`, `-`, `*`, `/`, `%`). Result return karo. Division integer division hai. Agar `/` ya `%` ke saath `b = 0` ho toh `Cannot divide by zero` return karo. Koi aur operator ho toh `Invalid operator`.

| Input | Output |
|---|---|
| 8 + 3 | 11 |
| 8 / 3 | 2 |
| 8 % 3 | 2 |
| 7 / 0 | Cannot divide by zero |
| 2 ^ 3 | Invalid operator |
@hint
`switch` on `char`. Division wale cases mein pehle `b == 0` check karo.
@solution
Operator pe `switch` lagao aur har case ek String return kare. `/` aur `%` dono mein pehle `b == 0` check karo, warna Java `ArithmeticException: / by zero` throw karega. Trap: `8 / 3` = 2 hai, 2.67 nahi, kyunki dono `int` hain. Decimal answer chahiye hota toh `(double) a / b`.

```java run
public class Main {
    static String calculate(int a, char op, int b) {
        return switch (op) {
            case '+' -> String.valueOf(a + b);
            case '-' -> String.valueOf(a - b);
            case '*' -> String.valueOf(a * b);
            case '/' -> b == 0 ? "Cannot divide by zero" : String.valueOf(a / b);  // integer division
            case '%' -> b == 0 ? "Cannot divide by zero" : String.valueOf(a % b);
            default -> "Invalid operator";
        };
    }

    public static void main(String[] args) {
        System.out.println(calculate(8, '+', 3));
        System.out.println(calculate(8, '/', 3));
        System.out.println(calculate(8, '%', 3));
        System.out.println(calculate(7, '/', 0));
        System.out.println(calculate(2, '^', 3));
    }
}
```

```output
11
2
2
Cannot divide by zero
Invalid operator
```

Time: O(1). Space: O(1).
:::

::: drill w-count-pos-neg-zero
@problem
Ek integer array diya hai. Kitne numbers positive hain, kitne negative aur kitne zero, yeh count karke is format mein print karo: `Positives: p, Negatives: q, Zeros: z`.

| Input | Output |
|---|---|
| `[3, -1, 0, 7, -5, 0, 2]` | `Positives: 3, Negatives: 2, Zeros: 2` |
| `[-4, -4]` | `Positives: 0, Negatives: 2, Zeros: 0` |
@hint
Teen counters, ek loop, har element pe if / else if / else.
@solution
Teen counter variables `0` se shuru karo aur array pe ek baar chalo. Har element ke liye teen mein se exactly ek counter badhega: `> 0`, `< 0`, ya baaki (zero). Trap: zero ko positive ya negative mein gin lena (`>= 0` likh dena). For-each loop (`for (int x : arr)`) yahan clean hai kyunki index ki zaroorat nahi.

```java run
public class Main {
    static String countSigns(int[] arr) {
        int pos = 0, neg = 0, zero = 0;
        for (int x : arr) {
            if (x > 0) pos++;
            else if (x < 0) neg++;
            else zero++;
        }
        return "Positives: " + pos + ", Negatives: " + neg + ", Zeros: " + zero;
    }

    public static void main(String[] args) {
        System.out.println(countSigns(new int[]{3, -1, 0, 7, -5, 0, 2}));
        System.out.println(countSigns(new int[]{-4, -4}));
    }
}
```

```output
Positives: 3, Negatives: 2, Zeros: 2
Positives: 0, Negatives: 2, Zeros: 0
```

Time: O(n), ek pass. Space: O(1).
:::

::: drill w-min-max-array
@problem
Ek non-empty integer array diya hai. Ek hi pass mein uska minimum aur maximum nikalo aur `Min: x, Max: y` print karo.

| Input | Output |
|---|---|
| `[4, -2, 9, 0, 9, 3]` | `Min: -2, Max: 9` |
| `[-5, -1, -9]` | `Min: -9, Max: -1` |
| `[42]` | `Min: 42, Max: 42` |
@hint
`min` aur `max` dono ko `arr[0]` se shuru karo. `0` se kyun nahi? Doosra example dekho.
@solution
`min = max = arr[0]` rakho, phir index 1 se end tak har element se compare karke update karo. Trap: `max = 0` se shuru karna. Doosre example mein saare numbers negative hain, toh `max` 0 hi reh jaayega, jo array mein hai hi nahi. Isi tarah `min = 0` positive arrays pe galat. Ya toh `arr[0]` se shuru karo, ya `Integer.MAX_VALUE` / `Integer.MIN_VALUE` se.

```java run
public class Main {
    static String minMax(int[] arr) {
        int min = arr[0], max = arr[0];       // start from a real element
        for (int i = 1; i < arr.length; i++) {
            if (arr[i] < min) min = arr[i];
            if (arr[i] > max) max = arr[i];
        }
        return "Min: " + min + ", Max: " + max;
    }

    public static void main(String[] args) {
        System.out.println(minMax(new int[]{4, -2, 9, 0, 9, 3}));
        System.out.println(minMax(new int[]{-5, -1, -9}));
        System.out.println(minMax(new int[]{42}));
    }
}
```

```output
Min: -2, Max: 9
Min: -9, Max: -1
Min: 42, Max: 42
```

Time: O(n), ek pass. Space: O(1).
:::

::: drill w-pattern-rectangle
@problem
Ek integer `n` diya hai. `n` rows aur `n` columns ka stars ka square print karo (stars ke beech koi space nahi).

n = 4:

```text
****
****
****
****
```
@hint
Outer loop rows ke liye, inner loop har row ke stars ke liye. Row khatam hone pe `println()`.
@solution
Sabse basic pattern: har row same hai. Outer loop `n` baar (rows), inner loop `n` baar (columns), aur inner loop ke **baad** `System.out.println()`. Trap: `println` ko inner loop ke andar likhna, jisse har star alag line pe chala jaata hai.

| Row i | Stars |
|---|---|
| 1 | n |
| 2 | n |
| ... | n |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {          // rows
            for (int j = 1; j <= n; j++) {      // columns
                System.out.print("*");
            }
            System.out.println();               // end of the row
        }
    }

    public static void main(String[] args) {
        printPattern(4);
    }
}
```

```output
****
****
****
****
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-right-triangle
@problem
Ek integer `n` diya hai. Right-angled triangle print karo: row `i` mein `i` stars.

n = 5:

```text
*
**
***
****
*****
```
@hint
Inner loop ki upper limit ab `n` nahi, row number `i` hai.
@solution
Rectangle se ek hi farak: inner loop `j <= i` tak chalta hai, toh har row mein ek star zyada. Trap: inner loop ko `j <= n` chhod dena (rectangle ban jaata hai) ya row 0 se shuru karke pehli khaali line print kar dena.

| Row i | Stars |
|---|---|
| 1 | 1 |
| 2 | 2 |
| i | i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= i; j++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*
**
***
****
*****
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-number-triangle
@problem
Ek integer `n` (n ≤ 9) diya hai. Row `i` mein 1 se `i` tak ke numbers print karo, bina space ke.

n = 5:

```text
1
12
123
1234
12345
```
@hint
Shape wahi right triangle hai. Bas star ki jagah inner loop variable `j` print karo.
@solution
Right triangle ka code lo aur `"*"` ki jagah `j` print karo, kyunki `j` khud 1, 2, ..., i chalta hai. Trap: `i` print kar dena (woh agla pattern hai, 1 22 333).

| Row i | Print |
|---|---|
| 1 | 1 |
| 3 | 1 2 3 (j = 1..3) |
| i | j = 1..i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= i; j++) System.out.print(j);
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
1
12
123
1234
12345
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-repeat-triangle
@problem
Ek integer `n` (n ≤ 9) diya hai. Row `i` mein number `i` ko `i` baar print karo.

n = 5:

```text
1
22
333
4444
55555
```
@hint
Pichle pattern se sirf ek character ka farak hai. Kya print ho raha hai: column number ya row number?
@solution
Har row mein ek hi number repeat hota hai, aur woh row number hai. Toh inner loop wahi `j = 1..i`, lekin print `i`. Yeh pattern sikhata hai ki "count" aur "kya print karna hai" do alag sawaal hain.

| Row i | Kitni baar | Kya |
|---|---|---|
| 1 | 1 | 1 |
| 4 | 4 | 4 |
| i | i | i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= i; j++) System.out.print(i);   // the row number, i times
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
1
22
333
4444
55555
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-inverted-triangle
@problem
Ek integer `n` diya hai. Ulta right triangle print karo: pehli row mein `n` stars, har agli row mein ek kam.

n = 5:

```text
*****
****
***
**
*
```
@hint
Row `i` (1 se shuru) mein kitne stars hain? `n - i + 1`.
@solution
Do tareeke: (1) row `i` 1 se n, stars `n - i + 1`; (2) outer loop ko ulta chalao `i = n` se `1` tak aur stars `i`. Dono sahi hain. Trap: `n - i` likhna, jisse pehli row mein ek star kam aata hai aur aakhri row khaali.

| Row i | Stars |
|---|---|
| 1 | 5 |
| 2 | 4 |
| i | n - i + 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= n - i + 1; j++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*****
****
***
**
*
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-inverted-number
@problem
Ek integer `n` (n ≤ 9) diya hai. Pehli row mein 1 se n, doosri mein 1 se n - 1, aise hi aakhri row mein sirf 1.

n = 5:

```text
12345
1234
123
12
1
```
@hint
Inverted star triangle + number triangle ka mix. Inner loop `j = 1` se `n - i + 1` tak, print `j`.
@solution
Count inverted triangle jaisa (`n - i + 1`), content number triangle jaisa (`j`). Patterns isi tarah pichle patterns ke tukde jod ke bante hain.

| Row i | Print |
|---|---|
| 1 | 1..5 |
| 2 | 1..4 |
| i | 1..(n - i + 1) |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= n - i + 1; j++) System.out.print(j);
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
12345
1234
123
12
1
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-pyramid
@problem
Ek integer `n` diya hai. Center-aligned star pyramid print karo: row `i` mein `2i - 1` stars, aur sabse neeche wali row mein `2n - 1` stars. Stars ke beech space nahi, lekin left mein spaces se alignment.

n = 5:

```text
    *
   ***
  *****
 *******
*********
```
@hint
Har row = pehle kuch spaces, phir kuch stars. Dono ki count row `i` ke formula mein nikalo.
@solution
Row table banao. Spaces har row mein ek kam hote hain (`n - i`), stars har row mein 2 zyada (`2i - 1`, yaani 1, 3, 5, ...). Ab do inner loops: pehla spaces, doosra stars. Right side ke spaces print karne ki zaroorat nahi, woh dikhte nahi. Trap: stars `2i` likhna (even count se pyramid tedha dikhta hai) ya spaces `i` likhna (ulta jhuk jaata hai).

| Row i | Spaces | Stars |
|---|---|---|
| 1 | 4 | 1 |
| 2 | 3 | 3 |
| 3 | 2 | 5 |
| i | n - i | 2i - 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int s = 1; s <= n - i; s++) System.out.print(" ");
            for (int k = 1; k <= 2 * i - 1; k++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
    *
   ***
  *****
 *******
*********
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-inverted-pyramid
@problem
Ek integer `n` diya hai. Ulta pyramid print karo: pehli row mein `2n - 1` stars, har agli row mein 2 kam aur left mein ek space zyada.

n = 5:

```text
*********
 *******
  *****
   ***
    *
```
@hint
Spaces ab badh rahe hain (`i - 1`) aur stars ghat rahe hain. Stars ka formula table se nikalo.
@solution
Row 1 mein 0 spaces aur 9 stars, row 5 mein 4 spaces aur 1 star. Spaces = `i - 1`. Stars = `2 * (n - i) + 1`. Check: i = 1 → 2 * 4 + 1 = 9, i = 5 → 1. Trap: formula guess karna. Hamesha row 1 aur aakhri row pe formula plug karke verify karo.

| Row i | Spaces | Stars |
|---|---|---|
| 1 | 0 | 9 |
| 2 | 1 | 7 |
| i | i - 1 | 2(n - i) + 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int s = 1; s <= i - 1; s++) System.out.print(" ");
            for (int k = 1; k <= 2 * (n - i) + 1; k++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*********
 *******
  *****
   ***
    *
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-diamond
@problem
Ek integer `n` diya hai. Star pyramid (Pattern 7) ke theek neeche inverted pyramid (Pattern 8) print karo. Isse `2n` rows ka diamond banta hai, jismein beech ki sabse chaudi row do baar aati hai.

n = 4:

```text
   *
  ***
 *****
*******
*******
 *****
  ***
   *
```
@hint
Naya code mat socho. Do pichle patterns ko ek ke baad ek chalao.
@solution
Symmetric pattern ko halves mein todo. Upar wala half = Pattern 7 (spaces `n - i`, stars `2i - 1`). Neeche wala half = Pattern 8 (spaces `i - 1`, stars `2(n - i) + 1`). Bas dono loops ek method mein ek ke baad ek. Agar beech wali row sirf ek baar chahiye (2n - 1 rows ka diamond), toh neeche wala loop `i = 2` se shuru karo. Interview mein pucho ki kaunsa version chahiye.

| Half | Row i | Spaces | Stars |
|---|---|---|---|
| Upar | 1..n | n - i | 2i - 1 |
| Neeche | 1..n | i - 1 | 2(n - i) + 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {                         // top half: pyramid
            for (int s = 1; s <= n - i; s++) System.out.print(" ");
            for (int k = 1; k <= 2 * i - 1; k++) System.out.print("*");
            System.out.println();
        }
        for (int i = 1; i <= n; i++) {                         // bottom half: inverted pyramid
            for (int s = 1; s <= i - 1; s++) System.out.print(" ");
            for (int k = 1; k <= 2 * (n - i) + 1; k++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(4);
    }
}
```

```output
   *
  ***
 *****
*******
*******
 *****
  ***
   *
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-half-diamond
@problem
Ek integer `n` diya hai. Left-aligned half diamond (arrow) print karo: stars 1 se badh ke `n` tak jaayein, phir ghat ke 1 tak. Total `2n - 1` rows.

n = 5:

```text
*
**
***
****
*****
****
***
**
*
```
@hint
Ek hi loop `i = 1` se `2n - 1` tak. Row `i` mein stars: `i <= n` toh `i`, warna `2n - i`.
@solution
Do loops (badhta triangle + ghatta triangle) se bhi ban jaata hai, lekin ek loop wala tareeka sikhne layak hai: rows `1..2n-1`, aur stars = `i <= n ? i : 2n - i`. Check: i = 6, n = 5 → 10 - 6 = 4. Trap: beech wali row (n stars) do baar print karna.

| Row i | Stars |
|---|---|
| 1..5 | i |
| 6 | 4 |
| 9 | 1 |
| i > n | 2n - i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= 2 * n - 1; i++) {
            int stars = i <= n ? i : 2 * n - i;
            for (int k = 1; k <= stars; k++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*
**
***
****
*****
****
***
**
*
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-binary-triangle
@problem
Ek integer `n` diya hai. Right triangle print karo jismein `1` aur `0` alternate hon. Pehli row `1` se shuru hoti hai, doosri `0` se, teesri `1` se, aur aise hi.

n = 5:

```text
1
01
101
0101
10101
```
@hint
Rows aur columns ko 0 se gino. Cell (i, j) pe kya print hoga? `(i + j)` even hai ya odd?
@solution
Har row apne pichle row ki shuruaat ka ulta hai, aur row ke andar values alternate hoti hain. Dono baatein ek formula mein aa jaati hain: row `i` aur column `j` (dono 0 se) pe `(i + j) % 2 == 0` toh `1`, warna `0`. Check: (0,0) → 1, (1,0) → 0, (1,1) → 1. Yeh "checkerboard" trick grid problems mein bhi aati hai.

| Row i (0 se) | j = 0 | j = 1 | j = 2 |
|---|---|---|---|
| 0 | 1 | | |
| 1 | 0 | 1 | |
| 2 | 1 | 0 | 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (int j = 0; j <= i; j++) {
                System.out.print((i + j) % 2 == 0 ? 1 : 0);
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
1
01
101
0101
10101
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-number-crown
@problem
Ek integer `n` (n ≤ 9) diya hai. Row `i` mein: 1 se `i` tak numbers, phir `2 * (n - i)` spaces, phir `i` se 1 tak numbers. Aakhri row mein beech mein koi space nahi bachta.

n = 4:

```text
1      1
12    21
123  321
12344321
```
@hint
Har row ke teen hisse hain: badhte numbers, gap, ghatte numbers. Teen inner loops.
@solution
Row ko teen tukdon mein todo. (1) `j = 1..i` print `j`. (2) `2 * (n - i)` spaces, yeh gap har row mein 2 kam hota hai. (3) `j = i` se `1` tak ulta print. Trap: gap ko `n - i` lena (shape tedha ho jaata hai), ya right side bhi `1..i` badhta print karna.

| Row i | Left | Spaces | Right |
|---|---|---|---|
| 1 | 1 | 6 | 1 |
| 2 | 12 | 4 | 21 |
| 4 | 1234 | 0 | 4321 |
| i | 1..i | 2(n - i) | i..1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= i; j++) System.out.print(j);
            for (int s = 1; s <= 2 * (n - i); s++) System.out.print(" ");
            for (int j = i; j >= 1; j--) System.out.print(j);
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(4);
    }
}
```

```output
1      1
12    21
123  321
12344321
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-floyd
@problem
Ek integer `n` diya hai. Floyd's triangle print karo: row `i` mein `i` numbers, aur numbers 1 se lagaataar badhte rehte hain (row badalne pe reset nahi hote). Numbers ke beech ek space.

n = 5:

```text
1
2 3
4 5 6
7 8 9 10
11 12 13 14 15
```
@hint
Ek counter variable loops ke **bahar** banao aur har print ke baad badhao.
@solution
Shape right triangle hai, lekin value row ya column se nahi aati. Ek `num = 1` counter loops ke bahar rakho, har print ke baad `num++`. Kyunki counter outer loop ke bahar hai, woh rows ke beech reset nahi hota. Trap: counter ko outer loop ke andar declare karna (har row 1 se shuru ho jaayegi). Space numbers ke beech chahiye, toh pehle number ke alawa har number se pehle `" "` print karo.

| Row i | Count | Numbers |
|---|---|---|
| 1 | 1 | 1 |
| 3 | 3 | 4 5 6 |
| 5 | 5 | 11..15 |

```java run
public class Main {
    static void printPattern(int n) {
        int num = 1;                              // lives outside both loops
        for (int i = 1; i <= n; i++) {
            for (int j = 1; j <= i; j++) {
                if (j > 1) System.out.print(" ");
                System.out.print(num);
                num++;
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
1
2 3
4 5 6
7 8 9 10
11 12 13 14 15
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-letter-triangle
@problem
Ek integer `n` (n ≤ 26) diya hai. Row `i` mein `A` se shuru karke `i` letters print karo.

n = 5:

```text
A
AB
ABC
ABCD
ABCDE
```
@hint
`(char) ('A' + j)` se j-th letter milta hai (j = 0 pe A).
@solution
Number triangle jaisa hi hai, bas number ki jagah letter. `char` Java mein ek number hai, toh `'A' + j` ek `int` deta hai, use wapas `(char)` cast karo. Trap: cast bhoolna. `System.out.print('A' + 1)` letter nahi, `66` print karega.

| Row i (0 se) | Letters |
|---|---|
| 0 | A |
| 2 | A B C |
| i | 'A' + 0 .. 'A' + i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (int j = 0; j <= i; j++) {
                System.out.print((char) ('A' + j));   // cast back to char, else it prints a number
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
A
AB
ABC
ABCD
ABCDE
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-letter-inverted
@problem
Ek integer `n` (n ≤ 26) diya hai. Pehli row mein `A` se `n` letters, har agli row mein ek kam.

n = 5:

```text
ABCDE
ABCD
ABC
AB
A
```
@hint
Row `i` (0 se) mein `n - i` letters, hamesha `A` se shuru.
@solution
Inverted triangle + letters. Row `i` (0-indexed) mein `n - i` letters: `j = 0` se `n - i - 1` tak, print `(char) ('A' + j)`. Trap: loop limit mein off-by-one. Row 0 pe `n` letters aane chahiye aur aakhri row pe 1, dono plug karke check karo.

| Row i (0 se) | Letters |
|---|---|
| 0 | 5 (A..E) |
| 4 | 1 (A) |
| i | n - i |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (int j = 0; j < n - i; j++) System.out.print((char) ('A' + j));
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
ABCDE
ABCD
ABC
AB
A
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-letter-ramp
@problem
Ek integer `n` (n ≤ 26) diya hai. Row `i` mein alphabet ka i-th letter `i` baar print karo.

n = 5:

```text
A
BB
CCC
DDDD
EEEEE
```
@hint
Letter row se decide hota hai, column se nahi. Pattern 4 (1, 22, 333) yaad karo.
@solution
Pattern 4 ka letter version. Row `i` (0 se) ka letter `(char) ('A' + i)` hai, aur woh `i + 1` baar print hota hai. Letter ko inner loop ke bahar ek variable mein nikaal lo, code saaf rehta hai.

| Row i (0 se) | Letter | Kitni baar |
|---|---|---|
| 0 | A | 1 |
| 2 | C | 3 |
| i | 'A' + i | i + 1 |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            char ch = (char) ('A' + i);       // one letter per row
            for (int j = 0; j <= i; j++) System.out.print(ch);
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
A
BB
CCC
DDDD
EEEEE
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-letter-hill
@problem
Ek integer `n` (n ≤ 26) diya hai. Center-aligned pyramid print karo jismein har row ek palindrome ho: `A` se row ke letter tak badho, phir wapas `A` tak.

n = 4:

```text
   A
  ABA
 ABCBA
ABCDCBA
```
@hint
Spaces Pattern 7 jaise (`n - 1 - i`). Letters: `0..i` badhte, phir `i - 1..0` ghatte.
@solution
Shape star pyramid wala hai: row `i` (0 se) mein `n - 1 - i` spaces aur `2i + 1` characters. Characters ko do loops mein todo: pehla `j = 0..i` print `'A' + j` (peak tak), doosra `j = i - 1` se `0` tak ulta. Peak letter sirf ek baar aata hai, isliye doosra loop `i - 1` se shuru hota hai. Trap: doosra loop `i` se shuru karna, jisse peak do baar print hota hai (`ABCCBA`).

| Row i (0 se) | Spaces | Letters |
|---|---|---|
| 0 | 3 | A |
| 1 | 2 | A B A |
| 3 | 0 | A B C D C B A |
| i | n - 1 - i | A..('A'+i)..A |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (int s = 0; s < n - 1 - i; s++) System.out.print(" ");
            for (int j = 0; j <= i; j++) System.out.print((char) ('A' + j));      // up to the peak
            for (int j = i - 1; j >= 0; j--) System.out.print((char) ('A' + j));  // back down, peak once
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(4);
    }
}
```

```output
   A
  ABA
 ABCBA
ABCDCBA
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-letter-reverse
@problem
Ek integer `n` (n ≤ 26) diya hai. Pehli row mein n-th letter, doosri mein usse pichla + n-th, aise hi aakhri row mein `A` se n-th letter tak.

n = 5:

```text
E
DE
CDE
BCDE
ABCDE
```
@hint
Har row ka **aakhri** letter fix hai (n-th letter). Row `i` (0 se) ka pehla letter kaunsa hai?
@solution
Har row n-th letter pe khatam hoti hai. Row `i` (0-indexed) mein `i + 1` letters hain, toh pehla letter `'A' + (n - 1 - i)` hai. Inner loop us letter se n-th letter tak chalao. Check: n = 5, i = 0 → `'A' + 4` = E. i = 4 → A.

| Row i (0 se) | Start | End |
|---|---|---|
| 0 | E | E |
| 2 | C | E |
| i | 'A' + (n - 1 - i) | 'A' + (n - 1) |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (char ch = (char) ('A' + n - 1 - i); ch <= 'A' + n - 1; ch++) {
                System.out.print(ch);
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
E
DE
CDE
BCDE
ABCDE
```

`char` ko loop variable bhi bana sakte ho: `ch++` agle letter pe le jaata hai.

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-hollow-rectangle
@problem
Ek integer `n` diya hai. `n x n` ka khokhla (hollow) square print karo: sirf border pe stars, andar spaces.

n = 5:

```text
*****
*   *
*   *
*   *
*****
```
@hint
Har cell (i, j) ke liye pucho: kya yeh pehli/aakhri row ya pehla/aakhri column hai?
@solution
Poora `n x n` grid chalao aur har cell pe decide karo: agar `i == 0`, `i == n - 1`, `j == 0` ya `j == n - 1` hai toh border hai, `*` print karo. Warna space. Yeh "cell-by-cell condition" wala tareeka har hollow shape pe kaam karta hai. Trap: andar ke spaces print na karna (tab right border left mein chipak jaata hai).

| Cell | Print |
|---|---|
| Row 0 ya row n-1 | * |
| Column 0 ya column n-1 | * |
| Baaki | space |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 0; i < n; i++) {
            for (int j = 0; j < n; j++) {
                boolean border = i == 0 || i == n - 1 || j == 0 || j == n - 1;
                System.out.print(border ? "*" : " ");
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*****
*   *
*   *
*   *
*****
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-butterfly
@problem
Ek integer `n` diya hai. Butterfly print karo: har row mein left stars, beech mein gap, right stars. Stars 1 se badh ke `n` tak jaate hain (gap ghatta hai) aur phir wapas 1 tak. Total `2n - 1` rows.

n = 5:

```text
*        *
**      **
***    ***
****  ****
**********
****  ****
***    ***
**      **
*        *
```
@hint
Har row ka stars count Half Diamond (Pattern 10) jaisa. Gap = `2 * (n - stars)`.
@solution
Ek loop `i = 1..2n-1`. Har side ke stars = `i <= n ? i : 2n - i` (Pattern 10 wala formula). Beech ka gap = `2 * (n - stars)`, toh har row ki total chaudai `2n` rehti hai. Row ka structure: stars, gap, stars. Trap: gap ko `n - stars` lena, jisse dono wings chipak jaate hain.

| Row i | Stars (har side) | Gap |
|---|---|---|
| 1 | 1 | 8 |
| 4 | 4 | 2 |
| 5 | 5 | 0 |
| 6 | 4 | 2 |
| i | i <= n ? i : 2n - i | 2(n - stars) |

```java run
public class Main {
    static void printPattern(int n) {
        for (int i = 1; i <= 2 * n - 1; i++) {
            int stars = i <= n ? i : 2 * n - i;
            int gap = 2 * (n - stars);
            for (int k = 0; k < stars; k++) System.out.print("*");
            for (int k = 0; k < gap; k++) System.out.print(" ");
            for (int k = 0; k < stars; k++) System.out.print("*");
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
*        *
**      **
***    ***
****  ****
**********
****  ****
***    ***
**      **
*        *
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-symmetric-void
@problem
Ek integer `n` diya hai. Butterfly ka ulta print karo: upar `n` rows mein stars `n` se ghat ke 1 tak (beech ka gap badhta hai), phir neeche `n` rows mein stars 1 se badh ke `n` tak. Total `2n` rows, beech mein ek "void" (khaali jagah) banta hai.

n = 5:

```text
**********
****  ****
***    ***
**      **
*        *
*        *
**      **
***    ***
****  ****
**********
```
@hint
Do halves. Har row: stars, gap `2 * (n - stars)`, stars. Sirf stars count ka order alag hai.
@solution
Upar wala half: row `i` (0 se) mein har side `n - i` stars. Neeche wala half: row `i` (0 se) mein har side `i + 1` stars. Dono mein gap = `2 * (n - stars)`, wahi butterfly wala formula. Ek helper method `row(stars, n)` bana lo jo ek row print kare, toh dono halves bas usse call karte hain. Is version mein 1-star wali row do baar aati hai (2n rows).

| Half | Row i (0 se) | Stars (har side) | Gap |
|---|---|---|---|
| Upar | 0..n-1 | n - i | 2i |
| Neeche | 0..n-1 | i + 1 | 2(n - i - 1) |

```java run
public class Main {
    static void row(int stars, int n) {
        int gap = 2 * (n - stars);
        for (int k = 0; k < stars; k++) System.out.print("*");
        for (int k = 0; k < gap; k++) System.out.print(" ");
        for (int k = 0; k < stars; k++) System.out.print("*");
        System.out.println();
    }

    static void printPattern(int n) {
        for (int i = 0; i < n; i++) row(n - i, n);   // top half: stars shrink
        for (int i = 0; i < n; i++) row(i + 1, n);   // bottom half: stars grow
    }

    public static void main(String[] args) {
        printPattern(5);
    }
}
```

```output
**********
****  ****
***    ***
**      **
*        *
*        *
**      **
***    ***
****  ****
**********
```

Time: O(n^2). Space: O(1).
:::

::: drill w-pattern-concentric
@problem
Ek integer `n` (n ≤ 9) diya hai. `(2n - 1) x (2n - 1)` ka square print karo jismein sabse bahar wali layer mein `n`, uske andar `n - 1`, aise hi beech mein `1` ho (numbers ke beech space nahi).

n = 4:

```text
4444444
4333334
4322234
4321234
4322234
4333334
4444444
```
@hint
Cell (i, j) ki value us cell ki **sabse nazdeek border se doori** pe depend karti hai.
@solution
Har cell ke liye chaar dooriyan nikalo: top se `i`, left se `j`, bottom se `size - 1 - i`, right se `size - 1 - j` (jahan `size = 2n - 1`). In chaaron ka minimum batata hai cell kaunsi layer mein hai: border pe 0, uske andar 1, ... Value = `n - minDistance`. Check: corner (0,0) → min 0 → 4. Center (3,3) → min 3 → 1. Yeh "distance to nearest border" trick matrix problems (spiral, layers) mein bhi kaam aati hai. Trap: har layer ke liye alag loops likhne ki koshish, jo bahut complicated ho jaata hai.

| Cell (i, j), n = 4 | top, left, bottom, right | min | value |
|---|---|---|---|
| (0, 0) | 0, 0, 6, 6 | 0 | 4 |
| (1, 3) | 1, 3, 5, 3 | 1 | 3 |
| (3, 3) | 3, 3, 3, 3 | 3 | 1 |

```java run
public class Main {
    static void printPattern(int n) {
        int size = 2 * n - 1;
        for (int i = 0; i < size; i++) {
            for (int j = 0; j < size; j++) {
                int top = i, left = j, bottom = size - 1 - i, right = size - 1 - j;
                int d = Math.min(Math.min(top, bottom), Math.min(left, right));
                System.out.print(n - d);
            }
            System.out.println();
        }
    }

    public static void main(String[] args) {
        printPattern(4);
    }
}
```

```output
4444444
4333334
4322234
4321234
4322234
4333334
4444444
```

Time: O((2n - 1)^2) = O(n^2). Space: O(1).
:::

::: drill w-count-digits
@problem
Ek integer `n` diya hai. Batao usme kitne digits hain. Negative number ka sign digit nahi maana jaata, aur `0` mein 1 digit hota hai.

| Input | Output |
|---|---|
| 12345 | 5 |
| 0 | 1 |
| -907 | 3 |
@hint
`n % 10` last digit deta hai aur `n / 10` use hata deta hai. Jab tak number 0 na ho jaaye, digits hatate jao aur count karte jao. `0` wala case alag se socho.
@solution
Digit extraction ka sabse basic use: loop mein `n = n / 10` karte jao aur har baar `count++`. Number 0 ho gaya matlab saare digits nikal gaye. Sign ke liye pehle absolute value le lo (`long` mein, taaki `Integer.MIN_VALUE` ka abs overflow na kare).

Trap: `n = 0` pe `while (n > 0)` ek baar bhi nahi chalta aur answer 0 aa jaata hai, jabki sahi answer 1 hai. Isliye 0 ko pehle hi handle karo. (`(int) Math.log10(n) + 1` wala shortcut bhi 0 aur negative pe toot jaata hai.)

```java run
public class Main {
    static int countDigits(int n) {
        if (n == 0) return 1;            // 0 has exactly one digit
        long x = Math.abs((long) n);     // long avoids overflow for Integer.MIN_VALUE
        int count = 0;
        while (x > 0) {
            x /= 10;                     // drop the last digit
            count++;
        }
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countDigits(12345));
        System.out.println(countDigits(0));
        System.out.println(countDigits(-907));
    }
}
```

```output
5
1
3
```

Time: O(d), jahan d = digits ≈ log10(n). Space: O(1).
:::

::: drill w-reverse-number
@problem
Ek integer `n` diya hai. Uske digits ulte karke naya number return karo. Sign wahi rahega, aur ulta karne ke baad aage aane wale zeros gayab ho jaate hain (1200 ka reverse 21 hai). Answer `long` mein do, taaki bada reverse bhi fit ho jaaye.

| Input | Output |
|---|---|
| 1234 | 4321 |
| 1200 | 21 |
| -45 | -54 |
@hint
Ek `rev = 0` rakho. Har step pe last digit nikalo aur `rev = rev * 10 + digit` karo.
@solution
Last digit nikalo (`x % 10`), use `rev` ke peeche jodo (`rev * 10 + digit`), aur `x` se hata do (`x / 10`). Jaise ek stack se digits nikal ke doosre stack mein daal rahe ho. Sign ko alag rakho, kaam positive value pe karo, end mein sign wapas lagao.

Trap: `int` mein reverse karoge toh `1000000009` jaisa input ulta hoke `9000000001` banta hai, jo `int` mein overflow kar jaata hai. Isliye `rev` ko `long` rakho. (LeetCode ka Reverse Integer isi overflow ko alag tarike se handle karwata hai.)

```java run
public class Main {
    static long reverse(int n) {
        long x = Math.abs((long) n);
        long rev = 0;
        while (x > 0) {
            rev = rev * 10 + x % 10;   // append the last digit of x to rev
            x /= 10;                   // remove it from x
        }
        return n < 0 ? -rev : rev;
    }

    public static void main(String[] args) {
        System.out.println(reverse(1234));
        System.out.println(reverse(1200));
        System.out.println(reverse(-45));
    }
}
```

```output
4321
21
-54
```

Time: O(d), d = digits. Space: O(1).
:::

::: drill w-sum-of-digits
@problem
Ek integer `n` diya hai. Uske saare digits ka sum batao. Negative number ke liye sign ignore karo.

| Input | Output |
|---|---|
| 1234 | 10 |
| 0 | 0 |
| -507 | 12 |
@hint
Count Digits jaisa hi loop hai, bas `count++` ki jagah `sum += n % 10`.
@solution
Wahi digit extraction loop: `x % 10` se last digit lo, sum mein jodo, `x / 10` se hata do. Negative ke liye pehle absolute value lo.

Trap: negative number pe seedha `n % 10` lagaoge toh Java negative remainder deta hai (`-507 % 10 = -7`), aur sum ulta aa jaata hai. Pehle `Math.abs` karo.

```java run
public class Main {
    static int sumOfDigits(int n) {
        long x = Math.abs((long) n);
        int sum = 0;
        while (x > 0) {
            sum += x % 10;   // add the last digit
            x /= 10;         // drop it
        }
        return sum;
    }

    public static void main(String[] args) {
        System.out.println(sumOfDigits(1234));
        System.out.println(sumOfDigits(0));
        System.out.println(sumOfDigits(-507));
    }
}
```

```output
10
0
12
```

Time: O(d). Space: O(1).
:::

::: drill w-armstrong
@problem
Ek non-negative integer `n` diya hai jismein `k` digits hain. Agar har digit ki `k`-th power ka sum wapas `n` ke barabar aaye, toh `n` Armstrong number hai. Batao `n` Armstrong hai ya nahi.

Jaise 153 mein 3 digits hain: 1³ + 5³ + 3³ = 1 + 125 + 27 = 153, toh haan.

| Input | Output |
|---|---|
| 153 | true |
| 9474 | true |
| 123 | false |
@hint
Do kaam alag-alag karo: pehle digits gino (`k`), phir doosre loop mein har digit ki `k`-th power jodo. Original `n` ko bacha ke rakhna, kyunki loop usse 0 kar dega.
@solution
Step 1: `k` = digits ki ginti. Step 2: ek copy pe loop chalao, har digit `d` ke liye `d^k` sum mein jodo. End mein sum ko original `n` se compare karo.

Trap: loop seedha `n` pe chala diya toh end tak `n` 0 ho jaata hai aur compare galat hota hai. Hamesha copy pe kaam karo. Dusra trap: power hamesha 3 nahi hoti, digits ki ginti hoti hai (9474 ke liye 4). `Math.pow` double deta hai, isliye chhota integer power function khud likh lo.

```java run
public class Main {
    static int power(int base, int exp) {
        int result = 1;
        for (int i = 0; i < exp; i++) result *= base;
        return result;
    }

    static boolean isArmstrong(int n) {
        int k = String.valueOf(n).length();   // number of digits (n >= 0)
        int sum = 0;
        int x = n;                            // work on a copy, keep n for the comparison
        while (x > 0) {
            sum += power(x % 10, k);
            x /= 10;
        }
        return sum == n;
    }

    public static void main(String[] args) {
        System.out.println(isArmstrong(153));
        System.out.println(isArmstrong(9474));
        System.out.println(isArmstrong(123));
    }
}
```

```output
true
true
false
```

Time: O(d²) for the simple power loop (d ≤ 10, toh practically constant). Space: O(1).
:::

::: drill w-strong-number
@problem
Ek positive integer `n` ko Strong number kehte hain agar uske har digit ke factorial ka sum `n` ke barabar ho. Batao `n` Strong hai ya nahi.

Jaise 145: 1! + 4! + 5! = 1 + 24 + 120 = 145, toh haan.

| Input | Output |
|---|---|
| 145 | true |
| 123 | false |
| 40585 | true |
@hint
Digit sirf 0 se 9 tak hota hai. Toh 0! se 9! tak ke factorials ek baar array mein bana lo, phir har digit pe seedha lookup.
@solution
`fact[0..9]` pehle se bana lo (`fact[0] = 1`, `fact[i] = fact[i-1] * i`). Phir digit extraction loop mein har digit ka `fact[d]` sum mein jodo aur end mein `n` se compare karo. Har digit ke liye factorial dobara calculate karna waste hai.

Trap: factorial bahut tezi se badhta hai. 9! = 362880 `int` mein fit hai, lekin 13! `int` ko overflow kar deta hai. Yahan digit max 9 hai isliye safe hai, par factorial wale sawaalon mein hamesha range check karo. Aur `0! = 1` hota hai, 0 nahi (40585 mein yahi kaam aata hai).

```java run
public class Main {
    static final int[] FACT = new int[10];
    static {
        FACT[0] = 1;                                  // 0! = 1, not 0
        for (int i = 1; i <= 9; i++) FACT[i] = FACT[i - 1] * i;
    }

    static boolean isStrong(int n) {
        int sum = 0;
        int x = n;
        while (x > 0) {
            sum += FACT[x % 10];   // O(1) lookup instead of recomputing the factorial
            x /= 10;
        }
        return sum == n;
    }

    public static void main(String[] args) {
        System.out.println(isStrong(145));
        System.out.println(isStrong(123));
        System.out.println(isStrong(40585));
    }
}
```

```output
true
false
true
```

Time: O(d). Space: O(1) (10 size ka fixed array).
:::

::: drill w-print-divisors
@problem
Ek positive integer `n` diya hai. Uske saare divisors (jo `n` ko poora divide karte hain) **badhte order mein** ek line mein print karo, space se alag.

| Input | Output |
|---|---|
| 36 | 1 2 3 4 6 9 12 18 36 |
| 13 | 1 13 |
| 1 | 1 |
@hint
Divisors jodiyon mein aate hain: agar `i` divisor hai toh `n / i` bhi. Ek jodi ka chhota hissa hamesha `sqrt(n)` tak hota hai.
@solution
Brute force: 1 se `n` tak har number check karo, O(n). Better: `i` ko sirf `i * i <= n` tak chalao. Har divisor `i` ke saath uska jodidar `n / i` bhi mil jaata hai. Chhote waale ek list mein (already badhte order mein), bade waale doosri list mein (ye ghatte order mein aate hain). Print karte waqt chhoti list seedhi, badi list ulti.

Trap 1: perfect square mein `i == n / i` hota hai (36 ke liye 6). Use do baar mat daalo. Trap 2: `n / i` ko turant print kar doge toh order bigad jaata hai (1 36 2 18 ...). Isliye do lists.

```java run
import java.util.*;

public class Main {
    static String divisors(int n) {
        List<Integer> small = new ArrayList<>();
        List<Integer> large = new ArrayList<>();
        for (int i = 1; i <= n / i; i++) {          // same as i * i <= n, without overflow
            if (n % i == 0) {
                small.add(i);
                if (i != n / i) large.add(n / i);   // skip the duplicate for perfect squares
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int d : small) sb.append(d).append(' ');
        for (int j = large.size() - 1; j >= 0; j--) sb.append(large.get(j)).append(' ');
        return sb.toString().trim();
    }

    public static void main(String[] args) {
        System.out.println(divisors(36));
        System.out.println(divisors(13));
        System.out.println(divisors(1));
    }
}
```

```output
1 2 3 4 6 9 12 18 36
1 13
1
```

Time: O(sqrt(n)). Space: O(number of divisors).
:::

::: drill w-check-prime
@problem
Ek integer `n` (n ≥ 1) diya hai. Batao woh prime hai ya nahi. Prime woh hai jiske exactly do divisors hon: 1 aur khud. Dhyaan do, 1 prime nahi hai.

| Input | Output |
|---|---|
| 1 | false |
| 2 | true |
| 29 | true |
| 49 | false |
@hint
Agar `n` ka koi divisor hai (1 aur `n` ke alawa), toh ek divisor `sqrt(n)` se chhota ya barabar zaroor hoga.
@solution
Trial division: 2 se `sqrt(n)` tak har `i` check karo. Koi bhi `i` divide kar de toh prime nahi. Koi na kare toh prime. Kyun `sqrt(n)` tak kaafi hai: agar `n = a * b` hai toh `a` aur `b` dono `sqrt(n)` se bade nahi ho sakte.

Trap: `n = 1` ko alag handle karo, warna loop chalega hi nahi aur `true` aa jaayega. Loop condition `i * i <= n` likho toh bade `n` pe `i * i` overflow ho sakta hai; `i <= n / i` safe hai.

```java run
public class Main {
    static boolean isPrime(int n) {
        if (n < 2) return false;                 // 1 (and below) is not prime
        for (int i = 2; i <= n / i; i++) {       // i * i <= n, overflow-safe
            if (n % i == 0) return false;        // found a divisor other than 1 and n
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(isPrime(1));
        System.out.println(isPrime(2));
        System.out.println(isPrime(29));
        System.out.println(isPrime(49));
    }
}
```

```output
false
true
true
false
```

Time: O(sqrt(n)). Space: O(1).
:::

::: drill w-perfect-number
@problem
Ek positive integer `n` diya hai. Agar `n` ke saare proper divisors (khud `n` ko chhod ke baaki divisors) ka sum `n` ke barabar ho, toh woh Perfect number hai. Batao `n` Perfect hai ya nahi.

Jaise 6: proper divisors 1, 2, 3 aur 1 + 2 + 3 = 6.

| Input | Output |
|---|---|
| 6 | true |
| 28 | true |
| 12 | false |
| 1 | false |
@hint
Print All Divisors wali jodi trick yahan bhi lagao, bas print karne ki jagah sum karo. `n` khud ko sum mein mat jodna.
@solution
`sum = 1` se shuru karo (1 har `n > 1` ka proper divisor hai). Phir `i = 2` se `sqrt(n)` tak: agar `i` divide kare toh `i` aur `n / i` dono jodo, lekin perfect square mein ek hi baar. `i = 1` se shuru nahi kiya, isliye uska jodidar `n` khud kabhi sum mein nahi aata.

Trap: `n = 1` ke liye proper divisors hain hi nahi (sum 0), toh answer false. `sum = 1` se shuru karne wala code 1 pe galti se `true` de dega, isliye use pehle hi return kar do. 12 ke liye sum 1 + 2 + 3 + 4 + 6 = 16 hai, isliye false.

```java run
public class Main {
    static boolean isPerfect(int n) {
        if (n < 2) return false;          // 1 has no proper divisors
        int sum = 1;                      // 1 divides every n > 1
        for (int i = 2; i <= n / i; i++) {
            if (n % i == 0) {
                sum += i;
                if (i != n / i) sum += n / i;   // the partner divisor, once
            }
        }
        return sum == n;
    }

    public static void main(String[] args) {
        System.out.println(isPerfect(6));
        System.out.println(isPerfect(28));
        System.out.println(isPerfect(12));
        System.out.println(isPerfect(1));
    }
}
```

```output
true
true
false
false
```

Time: O(sqrt(n)). Space: O(1).
:::

::: drill w-gcd
@problem
Do non-negative integers `a` aur `b` diye hain (dono ek saath 0 nahi honge). Unka GCD (Greatest Common Divisor, ya HCF) batao: sabse bada number jo dono ko poora divide kare.

| Input | Output |
|---|---|
| a = 48, b = 18 | 6 |
| a = 17, b = 5 | 1 |
| a = 0, b = 7 | 7 |
@hint
Brute force: `min(a, b)` se neeche ki taraf chalo, pehla number jo dono ko divide kare wahi answer. Fast tarika: GCD(a, b) = GCD(b, a % b).
@solution
Brute force `min(a, b)` tak jaata hai, O(min(a, b)). Euclid ka algorithm kehta hai: jo number `a` aur `b` dono ko divide karta hai, woh `a % b` ko bhi divide karta hai. Toh `gcd(a, b) = gcd(b, a % b)`, aur jab `b` 0 ho jaaye tab `a` hi answer hai. Har step mein numbers bahut tezi se chhote hote hain.

Mini trace for (48, 18):

| a | b | a % b |
|---|---|---|
| 48 | 18 | 12 |
| 18 | 12 | 6 |
| 12 | 6 | 0 |
| 6 | 0 | stop, answer 6 |

Trap: `a < b` ho toh bhi chalta hai, pehla step khud swap kar deta hai (`gcd(5, 17)` → `gcd(17, 5)`). Aur `b = 0` base case hai, isliye `gcd(7, 0) = 7` aur `gcd(0, 7)` ek step mein wahi ban jaata hai.

```java run
public class Main {
    static int gcd(int a, int b) {
        while (b != 0) {
            int r = a % b;   // gcd(a, b) == gcd(b, a % b)
            a = b;
            b = r;
        }
        return a;            // gcd(a, 0) == a
    }

    public static void main(String[] args) {
        System.out.println(gcd(48, 18));
        System.out.println(gcd(17, 5));
        System.out.println(gcd(0, 7));
    }
}
```

```output
6
1
7
```

Time: O(log(min(a, b))). Space: O(1).
:::

::: drill w-lcm
@problem
Do positive integers `a` aur `b` diye hain. Unka LCM (Least Common Multiple) batao: sabse chhota positive number jo dono se poora divide ho jaaye. Answer `long` mein do.

| Input | Output |
|---|---|
| a = 4, b = 6 | 12 |
| a = 21, b = 6 | 42 |
| a = 7, b = 13 | 91 |
@hint
`a * b = gcd(a, b) * lcm(a, b)`. GCD tum already nikaal sakte ho.
@solution
Formula: `lcm = a * b / gcd(a, b)`. GCD Euclid se O(log) mein milta hai, toh LCM bhi utna hi fast.

Trap: pehle `a * b` karoge toh bade numbers pe `int` overflow ho jaata hai, chahe final LCM fit ho jaaye. Pehle divide karo, phir multiply: `a / gcd * b`, aur `long` mein karo. `a / gcd` hamesha exact integer hota hai, isliye koi precision loss nahi.

```java run
public class Main {
    static long gcd(long a, long b) {
        while (b != 0) {
            long r = a % b;
            a = b;
            b = r;
        }
        return a;
    }

    static long lcm(int a, int b) {
        return (long) a / gcd(a, b) * b;   // divide first so the product does not overflow
    }

    public static void main(String[] args) {
        System.out.println(lcm(4, 6));
        System.out.println(lcm(21, 6));
        System.out.println(lcm(7, 13));
    }
}
```

```output
12
42
91
```

Time: O(log(min(a, b))). Space: O(1).
:::

::: drill w-primes-up-to-n
@problem
Ek integer `N` diya hai. 2 se `N` tak ke saare prime numbers ek line mein, space se alag, print karo. Agar koi prime nahi hai, toh `none` print karo.

| Input | Output |
|---|---|
| 20 | 2 3 5 7 11 13 17 19 |
| 2 | 2 |
| 1 | none |
@hint
Check Prime wala function already hai. Har number pe use chala do.
@solution
2 se `N` tak har `x` pe `isPrime(x)` chalao (trial division `sqrt(x)` tak) aur jo prime ho use string mein jodo. Ye seedha aur sahi hai, aur `N` kuch lakh tak theek chalta hai.

Trap: `N < 2` pe list khaali hoti hai, us case ka output decide karke rakho (yahan `none`). Bade `N` (10^6 ya zyada) ke liye ye O(N·sqrt(N)) slow ho jaata hai. Wahan Sieve of Eratosthenes lagta hai, jo Math & Number Theory topic mein aayega.

```java run
public class Main {
    static boolean isPrime(int n) {
        if (n < 2) return false;
        for (int i = 2; i <= n / i; i++) {
            if (n % i == 0) return false;
        }
        return true;
    }

    static String primesUpTo(int n) {
        StringBuilder sb = new StringBuilder();
        for (int x = 2; x <= n; x++) {
            if (isPrime(x)) sb.append(x).append(' ');
        }
        return sb.length() == 0 ? "none" : sb.toString().trim();
    }

    public static void main(String[] args) {
        System.out.println(primesUpTo(20));
        System.out.println(primesUpTo(2));
        System.out.println(primesUpTo(1));
    }
}
```

```output
2 3 5 7 11 13 17 19
2
none
```

Time: O(N · sqrt(N)). Space: O(1) extra (output string ko chhod ke).
:::

::: drill w-power-loop
@problem
Ek integer `x` aur ek non-negative integer `n` diya hai. `x` ki power `n` (yaani x^n) loop se nikaalo, `Math.pow` use mat karo. Answer `long` mein do (maan lo answer `long` mein fit hota hai).

| Input | Output |
|---|---|
| x = 2, n = 10 | 1024 |
| x = 3, n = 0 | 1 |
| x = -2, n = 5 | -32 |
@hint
`result = 1` se shuru karo aur `n` baar `x` se multiply karo.
@solution
x^n matlab `x` ko `n` baar multiply karna. `result = 1` rakho (kisi bhi number ki power 0 = 1), phir loop `n` baar chalao. Negative base apne aap sahi sign deta hai: odd power negative, even power positive.

Trap: `int` mein karoge toh 2^31 pe hi overflow ho jaata hai. `long` bhi 2^63 pe overflow karta hai, aur Java koi error nahi deta, bas galat number aata hai. `Math.pow` double deta hai, jo bade numbers pe precision kho deta hai. Bahut bade `n` ke liye O(log n) wala fast power (binary exponentiation) Recursion topic ke Pow(x, n) mein aayega.

```java run
public class Main {
    static long power(long x, int n) {
        long result = 1;              // x^0 = 1
        for (int i = 0; i < n; i++) {
            result *= x;              // multiply by x, n times
        }
        return result;
    }

    public static void main(String[] args) {
        System.out.println(power(2, 10));
        System.out.println(power(3, 0));
        System.out.println(power(-2, 5));
    }
}
```

```output
1024
1
-32
```

Time: O(n). Space: O(1).
:::

::: drill w-fibonacci-series
@problem
Fibonacci series 0 aur 1 se shuru hoti hai, aur aage ka har number pichhle do ka sum hota hai: 0, 1, 1, 2, 3, 5, 8, ... Ek integer `N` (N ≥ 1) diya hai. Series ke pehle `N` numbers ek line mein print karo.

| Input | Output |
|---|---|
| 7 | 0 1 1 2 3 5 8 |
| 1 | 0 |
| 2 | 0 1 |
@hint
Poora array rakhne ki zaroorat nahi. Sirf pichhle do numbers yaad rakho.
@solution
Do variables `a = 0`, `b = 1` rakho. Har step pe `a` print karo, phir `next = a + b`, `a = b`, `b = next`. Ye "sliding" do variables wala idea aage DP mein bhi bahut aata hai (O(1) space DP).

Trap: `N = 1` aur `N = 2` pe log extra number print kar dete hain, kyunki pehle 0 aur 1 hardcode print karke loop `N - 2` baar chalate hain. Upar wala tareeka har `N` pe exactly `N` numbers deta hai. Values `int` mein 47th term ke aas-paas overflow karti hain, isliye `long` rakho.

```java run
public class Main {
    static String fibSeries(int n) {
        StringBuilder sb = new StringBuilder();
        long a = 0, b = 1;
        for (int i = 0; i < n; i++) {
            sb.append(a).append(' ');
            long next = a + b;   // slide the window of the last two numbers
            a = b;
            b = next;
        }
        return sb.toString().trim();
    }

    public static void main(String[] args) {
        System.out.println(fibSeries(7));
        System.out.println(fibSeries(1));
        System.out.println(fibSeries(2));
    }
}
```

```output
0 1 1 2 3 5 8
0
0 1
```

Time: O(N). Space: O(1) extra.
:::

::: drill w-decimal-to-binary
@problem
Ek non-negative integer `n` diya hai. Uska binary representation string ke roop mein return karo, `Integer.toBinaryString` use kiye bina.

| Input | Output |
|---|---|
| 13 | 1101 |
| 0 | 0 |
| 8 | 1000 |
@hint
Baar-baar 2 se divide karo aur remainder likhte jao. Remainders ulte order mein padho.
@solution
`n % 2` last binary digit deta hai (0 ya 1), aur `n / 2` use hata deta hai. Bilkul decimal digit extraction jaisa, bas base 10 ki jagah base 2. Remainders last bit se pehle bit ki taraf aate hain, isliye StringBuilder mein jodke end mein `reverse()` karo.

13 ka trace: 13 % 2 = 1, 6 % 2 = 0, 3 % 2 = 1, 1 % 2 = 1 → remainders 1 0 1 1 → ulta karo → 1101.

Trap: `n = 0` pe loop nahi chalta aur khaali string aati hai. Use pehle hi `"0"` return karo.

```java run
public class Main {
    static String toBinary(int n) {
        if (n == 0) return "0";
        StringBuilder sb = new StringBuilder();
        while (n > 0) {
            sb.append(n % 2);   // lowest bit first
            n /= 2;
        }
        return sb.reverse().toString();   // bits were collected from right to left
    }

    public static void main(String[] args) {
        System.out.println(toBinary(13));
        System.out.println(toBinary(0));
        System.out.println(toBinary(8));
    }
}
```

```output
1101
0
1000
```

Time: O(log n). Space: O(log n) for the string.
:::

::: drill w-binary-to-decimal
@problem
Ek string `s` di hai jismein sirf `0` aur `1` hain (ek binary number). Uski decimal value return karo, `Integer.parseInt(s, 2)` use kiye bina. Maan lo value `int` mein fit hoti hai.

| Input | Output |
|---|---|
| "1101" | 13 |
| "0" | 0 |
| "100000" | 32 |
@hint
Left se right chalo. Har naye bit pe ab tak ki value ko 2 se multiply karo aur bit jodo.
@solution
Decimal mein "123" padhte waqt hum `((1 * 10) + 2) * 10 + 3` karte hain. Binary mein bilkul wahi, bas 10 ki jagah 2: `value = value * 2 + bit`. `bit = s.charAt(i) - '0'` se char ko 0/1 integer mein badlo.

"1101" ka trace: 0 → 0·2+1 = 1 → 1·2+1 = 3 → 3·2+0 = 6 → 6·2+1 = 13.

Trap: `s.charAt(i)` seedha jod doge toh char ki ASCII value (48 ya 49) jud jaati hai. Hamesha `- '0'` karo.

```java run
public class Main {
    static int toDecimal(String s) {
        int value = 0;
        for (int i = 0; i < s.length(); i++) {
            int bit = s.charAt(i) - '0';   // '0' -> 0, '1' -> 1
            value = value * 2 + bit;       // shift left by one place, then add the bit
        }
        return value;
    }

    public static void main(String[] args) {
        System.out.println(toDecimal("1101"));
        System.out.println(toDecimal("0"));
        System.out.println(toDecimal("100000"));
    }
}
```

```output
13
0
32
```

Time: O(length of s). Space: O(1).
:::

::: drill w-rec-print-name
@problem
Ek string `s` aur integer `n` (n ≥ 0) diya hai. Bina loop ke, sirf recursion se, `s` ko `n` baar print karo, har baar nayi line mein.

| Input | Output |
|---|---|
| s = "Hello", n = 3 | Hello (3 lines) |
| s = "Rec", n = 1 | Rec |
@hint
Function `print(s, n)`: ek baar print karo, baaki `n - 1` baar ka kaam khud ko de do. Kab rukna hai?
@solution
Recursion ke teen hisse yaad rakho: **base case** (kab rukna hai: `n == 0`), **kaam** (ek baar print), aur **progress** (chhota problem: `n - 1`). Har call ek line print karke apna chhota version call karti hai.

Trace for ("Hello", 3):

```text
print("Hello", 3) -> prints Hello, calls print("Hello", 2)
  print("Hello", 2) -> prints Hello, calls print("Hello", 1)
    print("Hello", 1) -> prints Hello, calls print("Hello", 0)
      print("Hello", 0) -> base case, return
```

Trap: base case bhool gaye ya `n - 1` ki jagah `n` pass kar diya toh recursion kabhi nahi rukta aur `StackOverflowError` aata hai.

```java run
public class Main {
    static void printName(String s, int n) {
        if (n == 0) return;          // base case: nothing left to print
        System.out.println(s);       // do one unit of work
        printName(s, n - 1);         // let recursion handle the remaining n - 1
    }

    public static void main(String[] args) {
        printName("Hello", 3);
        printName("Rec", 1);
    }
}
```

```output
Hello
Hello
Hello
Rec
```

Time: O(n). Space: O(n) recursion stack.
:::

::: drill w-rec-1-to-n
@problem
Ek integer `N` (N ≥ 1) diya hai. Recursion se 1 se `N` tak ke numbers ek line mein, space se alag, print karo. Loop allowed nahi hai.

| Input | Output |
|---|---|
| 5 | 1 2 3 4 5 |
| 1 | 1 |
@hint
Function ko do cheezein do: abhi ka number `i` aur limit `N`. `i` print karo, phir `i + 1` ke saath call karo.
@solution
`f(i, n)`: agar `i > n` toh ruk jao (base case). Warna `i` print karo aur `f(i + 1, n)` call karo. Print call se **pehle** hai, isliye numbers badhte order mein aate hain.

Trace for N = 3:

```text
f(1, 3) prints 1 -> f(2, 3)
  f(2, 3) prints 2 -> f(3, 3)
    f(3, 3) prints 3 -> f(4, 3)
      f(4, 3) -> 4 > 3, base case, return
```

Trap: base case `i == n` rakha toh `n` khud print nahi hoga (off-by-one). `i > n` pe rukna hai.

```java run
public class Main {
    static void printUp(int i, int n) {
        if (i > n) return;               // base case: went past the limit
        System.out.print(i + " ");       // work happens before the call
        printUp(i + 1, n);
    }

    public static void main(String[] args) {
        printUp(1, 5);
        System.out.println();
        printUp(1, 1);
        System.out.println();
    }
}
```

```output
1 2 3 4 5
1
```

Time: O(N). Space: O(N) recursion stack.
:::

::: drill w-rec-n-to-1
@problem
Ek integer `N` (N ≥ 1) diya hai. Recursion se `N` se 1 tak ulti ginti ek line mein, space se alag, print karo.

| Input | Output |
|---|---|
| 5 | 5 4 3 2 1 |
| 3 | 3 2 1 |
@hint
Is baar sirf ek parameter kaafi hai: `n` print karo, phir `n - 1` ke saath call karo.
@solution
`f(n)`: agar `n < 1` toh ruk jao. Warna `n` print karo aur `f(n - 1)` call karo. Print call se pehle hai, isliye bada number pehle aata hai.

Trace for N = 3:

```text
f(3) prints 3 -> f(2)
  f(2) prints 2 -> f(1)
    f(1) prints 1 -> f(0)
      f(0) -> base case, return
```

Trap: base case `n == 1` pe return kar diya bina print kiye, toh 1 chhoot jaata hai. Ya toh `n < 1` pe ruko, ya `n == 1` pe pehle print phir return.

```java run
public class Main {
    static void printDown(int n) {
        if (n < 1) return;              // base case
        System.out.print(n + " ");      // print first, then go smaller
        printDown(n - 1);
    }

    public static void main(String[] args) {
        printDown(5);
        System.out.println();
        printDown(3);
        System.out.println();
    }
}
```

```output
5 4 3 2 1
3 2 1
```

Time: O(N). Space: O(N) recursion stack.
:::

::: drill w-rec-1-to-n-backtrack
@problem
Ek integer `N` (N ≥ 1) diya hai. 1 se `N` tak numbers ek line mein print karo, lekin ek condition ke saath: function `f(i)` ko `f(i - 1)` call karna hai (yaani parameter ghatta jaata hai), phir bhi output badhte order mein aana chahiye. Loop allowed nahi hai.

| Input | Output |
|---|---|
| 4 | 1 2 3 4 |
| 1 | 1 |
@hint
Print ko recursive call ke **baad** rakh do. Socho kaunsi call sabse pehle "wapas" aati hai.
@solution
`f(i)`: agar `i < 1` toh ruk jao. Warna pehle `f(i - 1)` call karo, aur wapas aane ke **baad** `i` print karo. Calls `f(4) → f(3) → f(2) → f(1) → f(0)` tak neeche jaati hain, aur print tab hota hai jab stack wapas khulta hai: pehle `f(1)` print karta hai, phir `f(2)`, ... Isko backtracking style kehte hain: kaam call ke baad, return ke raaste pe hota hai.

Trace for N = 3:

```text
f(3) calls f(2) first
  f(2) calls f(1) first
    f(1) calls f(0) first
      f(0) -> base case, return
    back in f(1): prints 1
  back in f(2): prints 2
back in f(3): prints 3
```

Isi trick ko ulta lagao (`f(i)` jo `f(i + 1)` call kare aur baad mein print kare) toh N se 1 tak print hoga.

Trap: print ko call se pehle rakh diya toh output `4 3 2 1` aayega. Call aur print ka order hi poora farak hai.

```java run
public class Main {
    static void printUpAfterCall(int i) {
        if (i < 1) return;                 // base case
        printUpAfterCall(i - 1);           // go down first
        System.out.print(i + " ");         // print while the stack unwinds
    }

    public static void main(String[] args) {
        printUpAfterCall(4);
        System.out.println();
        printUpAfterCall(1);
        System.out.println();
    }
}
```

```output
1 2 3 4
1
```

Time: O(N). Space: O(N) recursion stack.
:::

::: drill w-rec-sum-n
@problem
Ek integer `N` (N ≥ 0) diya hai. Recursion se 1 + 2 + ... + N ka sum nikaalo, do tarike se:
1. **Parameterised**: ab tak ka sum ek parameter mein aage pass hota hai.
2. **Functional**: function khud answer return karta hai, `sum(N) = N + sum(N - 1)`.

| Input | Output |
|---|---|
| 5 | 15 |
| 0 | 0 |
| 10 | 55 |
@hint
Parameterised: `f(i, acc)` jahan `acc` mein ab tak ka sum hai, base case pe `acc` hi answer. Functional: chhote problem ka answer maang lo aur usme `N` jodo.
@solution
**Parameterised**: `f(i, acc)` — `i` ko `acc` mein jodo aur `f(i - 1, acc + i)` call karo. Jab `i = 0` ho jaaye, `acc` hi poora sum hai. Answer parameter ke saath neeche jaata hai.

**Functional**: `sum(n) = n + sum(n - 1)`, aur `sum(0) = 0`. Yahan answer neeche se upar return hota hua aata hai. Interview mein zyada recursion (trees, DP) isi functional style mein hoti hai.

Trace for N = 3:

```text
Parameterised:            Functional:
f(3, 0)                   sum(3) = 3 + sum(2)
  f(2, 3)                   sum(2) = 2 + sum(1)
    f(1, 5)                   sum(1) = 1 + sum(0)
      f(0, 6) -> return 6       sum(0) = 0
                              returns 1, 3, 6 on the way up
```

Trap: functional version mein base case `sum(1) = 1` rakha toh `N = 0` pe recursion negative mein chali jaati hai aur kabhi nahi rukti. Base case sabse chhote valid input (yahan 0) pe rakho.

```java run
public class Main {
    // Parameterised: the running sum travels down as a parameter.
    static int sumParam(int i, int acc) {
        if (i == 0) return acc;          // base case: acc already holds the answer
        return sumParam(i - 1, acc + i);
    }

    // Functional: each call returns the answer of its own sub-problem.
    static int sumFunc(int n) {
        if (n == 0) return 0;            // base case
        return n + sumFunc(n - 1);
    }

    public static void main(String[] args) {
        int[] tests = {5, 0, 10};
        for (int n : tests) {
            System.out.println("parameterised(" + n + ") = " + sumParam(n, 0) + ", functional(" + n + ") = " + sumFunc(n));
        }
    }
}
```

```output
parameterised(5) = 15, functional(5) = 15
parameterised(0) = 0, functional(0) = 0
parameterised(10) = 55, functional(10) = 55
```

Time: O(N) for both. Space: O(N) recursion stack for both.
:::

::: drill w-rec-factorial
@problem
Ek integer `N` (0 ≤ N ≤ 20) diya hai. Recursion se `N!` (N factorial = 1 × 2 × ... × N) nikaalo. Yaad rakho `0! = 1`.

| Input | Output |
|---|---|
| 5 | 120 |
| 0 | 1 |
| 10 | 3628800 |
@hint
`fact(n) = n * fact(n - 1)`. Base case kya hoga?
@solution
Functional recursion: `fact(n) = n * fact(n - 1)`, aur base case `fact(0) = 1`. Har call chhota problem maangti hai, aur return ke raaste pe multiply hota jaata hai.

Trace for N = 4:

```text
fact(4) = 4 * fact(3)
  fact(3) = 3 * fact(2)
    fact(2) = 2 * fact(1)
      fact(1) = 1 * fact(0)
        fact(0) = 1            <- base case
      returns 1, 2, 6, 24 on the way up
```

Trap: `int` mein 13! hi overflow kar jaata hai. `long` mein 20! tak fit hota hai, 21! overflow karta hai (isliye constraint N ≤ 20). Base case `n == 1` rakha toh `fact(0)` kabhi nahi rukega.

```java run
public class Main {
    static long fact(int n) {
        if (n == 0) return 1;          // base case: 0! = 1
        return n * fact(n - 1);        // long holds up to 20!
    }

    public static void main(String[] args) {
        System.out.println(fact(5));
        System.out.println(fact(0));
        System.out.println(fact(10));
    }
}
```

```output
120
1
3628800
```

Time: O(N). Space: O(N) recursion stack.
:::

::: drill w-rec-array-sum
@problem
Ek integer array `arr` diya hai. Recursion se uske saare elements ka sum nikaalo. Khaali array ka sum 0 hai.

| Input | Output |
|---|---|
| [3, 1, 4, 1, 5] | 14 |
| [] | 0 |
| [-2, 7] | 5 |
@hint
Function ko ek index `i` do: `sum(i) = arr[i] + sum(i + 1)`. Index array ke bahar chala jaaye toh?
@solution
Array ko "pehla element + baaki array" ki tarah socho. `sum(arr, i)` matlab index `i` se end tak ka sum: `arr[i] + sum(arr, i + 1)`. Base case: `i == arr.length` pe koi element nahi bacha, return 0. Naya array banane ki zaroorat nahi, sirf index aage badhao.

Trace for [3, 1, 4]:

```text
sum(0) = 3 + sum(1)
  sum(1) = 1 + sum(2)
    sum(2) = 4 + sum(3)
      sum(3) = 0           <- i == length, base case
    returns 4, 5, 8
```

Trap: har call mein `Arrays.copyOfRange` se chhota array banaoge toh code chalega, lekin O(n²) time aur memory lagegi. Index pass karna sahi tarika hai.

```java run
public class Main {
    static int sum(int[] arr, int i) {
        if (i == arr.length) return 0;        // base case: no elements left
        return arr[i] + sum(arr, i + 1);      // first element + sum of the rest
    }

    public static void main(String[] args) {
        System.out.println(sum(new int[]{3, 1, 4, 1, 5}, 0));
        System.out.println(sum(new int[]{}, 0));
        System.out.println(sum(new int[]{-2, 7}, 0));
    }
}
```

```output
14
0
5
```

Time: O(n). Space: O(n) recursion stack.
:::

::: drill w-rec-reverse-array
@problem
Ek integer array diya hai. Use **in place** (naya array banaye bina) recursion se ulta karo.

| Input | Output |
|---|---|
| [1, 2, 3, 4, 5] | [5, 4, 3, 2, 1] |
| [10, 20] | [20, 10] |
| [7] | [7] |
@hint
Do pointers `l` aur `r` lo. Unke elements swap karo, phir andar wale hisse (`l + 1`, `r - 1`) ka kaam recursion ko de do.
@solution
`rev(arr, l, r)`: agar `l >= r` toh kuch karna baaki nahi (base case: pointers mil gaye ya cross ho gaye). Warna `arr[l]` aur `arr[r]` swap karo aur `rev(arr, l + 1, r - 1)` call karo. Ye two-pointer loop hi hai, bas loop ki jagah recursion.

Trace for [1, 2, 3, 4, 5]:

| call | swap | array after |
|---|---|---|
| rev(0, 4) | 1 ↔ 5 | [5, 2, 3, 4, 1] |
| rev(1, 3) | 2 ↔ 4 | [5, 4, 3, 2, 1] |
| rev(2, 2) | l >= r, stop | [5, 4, 3, 2, 1] |

Ek pointer wala version bhi hota hai: `rev(i)` jo `arr[i]` ko `arr[n - 1 - i]` se swap kare aur `i >= n / 2` pe ruke.

Trap: base case `l == r` rakha toh even length array (jahan pointers ek doosre ko cross karte hain, `l > r`) pe recursion nahi rukti. `l >= r` likho.

```java run
import java.util.Arrays;

public class Main {
    static void reverse(int[] arr, int l, int r) {
        if (l >= r) return;            // base case: pointers met or crossed
        int tmp = arr[l];
        arr[l] = arr[r];
        arr[r] = tmp;
        reverse(arr, l + 1, r - 1);    // reverse the inner part
    }

    public static void main(String[] args) {
        int[][] tests = {{1, 2, 3, 4, 5}, {10, 20}, {7}};
        for (int[] arr : tests) {
            reverse(arr, 0, arr.length - 1);
            System.out.println(Arrays.toString(arr));
        }
    }
}
```

```output
[5, 4, 3, 2, 1]
[20, 10]
[7]
```

Time: O(n). Space: O(n) recursion stack (n/2 calls).
:::

::: drill w-rec-palindrome-string
@problem
Ek string `s` di hai. Recursion se batao ki woh palindrome hai ya nahi (aage se aur peeche se same padhi jaaye). Characters exactly compare karo (case-sensitive, spaces bhi gine jaayenge).

| Input | Output |
|---|---|
| "madam" | true |
| "abca" | false |
| "a" | true |
@hint
Pehla aur aakhri character compare karo. Same hain toh andar wali string ka faisla recursion pe chhod do.
@solution
`check(s, i)`: index `i` ko uske mirror `n - 1 - i` se compare karo. Mismatch mila toh turant `false`. Match hua toh `check(s, i + 1)`. Base case: `i >= n / 2` matlab beech tak pahunch gaye aur sab match hua, toh `true`.

Trace for "abca" (n = 4):

```text
check(0): s[0] = 'a', s[3] = 'a' -> match, go to check(1)
  check(1): s[1] = 'b', s[2] = 'c' -> mismatch, return false
```

Trap: `s.substring(1, n - 1)` pass karke recursion karoge toh har call nayi string banati hai, O(n²). Index pass karo. (LeetCode Valid Palindrome mein non-alphanumeric skip karne aur lowercase karne ka extra kaam hai; yahan wo nahi hai.)

```java run
public class Main {
    static boolean isPalindrome(String s, int i) {
        int n = s.length();
        if (i >= n / 2) return true;                            // reached the middle, all pairs matched
        if (s.charAt(i) != s.charAt(n - 1 - i)) return false;   // a mirror pair differs
        return isPalindrome(s, i + 1);
    }

    public static void main(String[] args) {
        System.out.println(isPalindrome("madam", 0));
        System.out.println(isPalindrome("abca", 0));
        System.out.println(isPalindrome("a", 0));
    }
}
```

```output
true
false
true
```

Time: O(n). Space: O(n) recursion stack (n/2 calls).
:::

::: drill w-rec-sum-digits
@problem
Ek non-negative integer `n` diya hai. Recursion se uske digits ka sum nikaalo. Loop allowed nahi hai.

| Input | Output |
|---|---|
| 1234 | 10 |
| 9 | 9 |
| 0 | 0 |
@hint
Number = (baaki number) aur (last digit). Last digit `n % 10`, baaki number `n / 10`.
@solution
`digitSum(n) = n % 10 + digitSum(n / 10)`, aur base case `digitSum(0) = 0`. Ye loop wale Sum of Digits ka recursive version hai: loop ki har iteration ab ek recursive call hai.

Trace for 1234:

```text
digitSum(1234) = 4 + digitSum(123)
  digitSum(123) = 3 + digitSum(12)
    digitSum(12) = 2 + digitSum(1)
      digitSum(1) = 1 + digitSum(0)
        digitSum(0) = 0       <- base case
      returns 1, 3, 6, 10
```

Trap: base case `n < 10` pe `return n` bhi sahi hai, lekin `n == 10` wagairah ko dhyaan se test karo. `n == 0` wala base case sabse saaf hai aur input 0 ko bhi theek handle karta hai.

```java run
public class Main {
    static int digitSum(int n) {
        if (n == 0) return 0;                // base case: no digits left
        return n % 10 + digitSum(n / 10);    // last digit + sum of the remaining digits
    }

    public static void main(String[] args) {
        System.out.println(digitSum(1234));
        System.out.println(digitSum(9));
        System.out.println(digitSum(0));
    }
}
```

```output
10
9
0
```

Time: O(d), d = digits. Space: O(d) recursion stack.
:::

::: drill w-rec-is-sorted
@problem
Ek integer array diya hai. Recursion se batao ki woh non-decreasing order mein sorted hai ya nahi (barabar neighbours allowed hain). Khaali ya ek element wala array sorted maana jaata hai.

| Input | Output |
|---|---|
| [1, 2, 2, 5] | true |
| [3, 1, 2] | false |
| [7] | true |
@hint
`arr[i]` aur `arr[i + 1]` compare karo. Theek hai toh baaki array ka faisla recursion pe chhodo.
@solution
`sorted(arr, i)`: agar `i >= n - 1` toh compare karne ke liye koi jodi nahi bachi, `true`. Agar `arr[i] > arr[i + 1]` toh order toota, `false`. Warna `sorted(arr, i + 1)`. Pehli galat jodi milte hi recursion ruk jaati hai.

Trace for [3, 1, 2]:

```text
sorted(0): arr[0] = 3 > arr[1] = 1 -> return false
```

Trace for [1, 2, 2, 5]:

```text
sorted(0): 1 <= 2 -> sorted(1)
  sorted(1): 2 <= 2 -> sorted(2)
    sorted(2): 2 <= 5 -> sorted(3)
      sorted(3): i >= n - 1 -> true
```

Trap: condition `arr[i] >= arr[i + 1]` likh di toh barabar neighbours (2, 2) pe galat `false` aayega. Non-decreasing mein sirf `>` violation hai. Base case `i == n - 1` rakha toh khaali array (`n - 1 = -1`) pe `arr[0]` access hoke crash karega; `i >= n - 1` likho.

```java run
public class Main {
    static boolean isSorted(int[] arr, int i) {
        if (i >= arr.length - 1) return true;      // no pair left to compare
        if (arr[i] > arr[i + 1]) return false;     // order broken
        return isSorted(arr, i + 1);
    }

    public static void main(String[] args) {
        System.out.println(isSorted(new int[]{1, 2, 2, 5}, 0));
        System.out.println(isSorted(new int[]{3, 1, 2}, 0));
        System.out.println(isSorted(new int[]{7}, 0));
    }
}
```

```output
true
false
true
```

Time: O(n). Space: O(n) recursion stack.
:::

::: drill w-rec-fibonacci
@problem
Fibonacci numbers: F(0) = 0, F(1) = 1, aur F(n) = F(n - 1) + F(n - 2). Ek integer `n` (0 ≤ n ≤ 30) diya hai. Recursion se F(n) nikaalo.

| Input | Output |
|---|---|
| 6 | 8 |
| 10 | 55 |
| 1 | 1 |
@hint
Definition hi code hai. Bas do base cases chahiye, kyunki function do pichhli values pe depend karta hai.
@solution
Yahan ek call **do** recursive calls karti hai (multiple recursion): `fib(n) = fib(n - 1) + fib(n - 2)`. Base cases: `fib(0) = 0` aur `fib(1) = 1`. Do base cases chahiye kyunki `n - 2` se ek step mein 1 aur 0 dono tak pahunch sakte ho.

Recursion tree for fib(4):

```text
fib(4)
├── fib(3)
│   ├── fib(2)
│   │   ├── fib(1) = 1
│   │   └── fib(0) = 0
│   └── fib(1) = 1
└── fib(2)
    ├── fib(1) = 1
    └── fib(0) = 0
```

fib(4) ke liye 9 calls hui, aur `fib(2)` do baar calculate hua. Har level pe calls lagbhag double hoti hain, isliye time O(2^n) hai. n = 50 pe ye practically kabhi khatam nahi hota. Same sub-problem baar-baar solve ho raha hai: yahi "overlapping subproblems" hai, aur DP (memoization: ek baar nikaalo, yaad rakho) ise O(n) bana deta hai. Woh DP I topic mein aayega.

Trap: sirf `fib(1) = 1` base case rakha toh `fib(0)` call hone pe `fib(-1)`, `fib(-2)`... recursion kabhi nahi rukti.

```java run
public class Main {
    static int fib(int n) {
        if (n <= 1) return n;                 // base cases: fib(0) = 0, fib(1) = 1
        return fib(n - 1) + fib(n - 2);       // two recursive calls -> O(2^n) tree
    }

    public static void main(String[] args) {
        System.out.println(fib(6));
        System.out.println(fib(10));
        System.out.println(fib(1));
    }
}
```

```output
8
55
1
```

Time: O(2^n) (exponential recursion tree). Space: O(n) recursion stack (tree ki depth).
:::

::: drill w-hash-frequency-array
@problem
Ek array `arr` diya hai jiske saare elements `0` se `maxVal` ke beech hain (maxVal chhota hai, jaise 10 ya 10^5). Phir kai queries aati hain: har query ek number `x` hai, aur batana hai ki `x` array mein kitni baar aaya. Har query ka answer ek array mein return karo.

| Input | Output |
|---|---|
| arr = [1, 3, 2, 1, 3], maxVal = 10, queries = [1, 4, 2, 3, 10] | [2, 0, 1, 2, 0] |
| arr = [5, 5, 5], maxVal = 10, queries = [5, 0] | [3, 0] |

Constraint: queries bahut saari ho sakti hain, toh har query pe poora array scan karna slow hai.
@hint
Ek baar array scan karke `freq[value]++` bhar lo. Phir har query `freq[x]` se O(1) mein answer hoti hai.
@solution
Isko **number hashing** kehte hain: value hi index ban jaati hai. Pehle size `maxVal + 1` ka `int[] freq` banao (index `maxVal` bhi chahiye, isliye +1). Ek pass mein `freq[x]++` karo. Ab har query bas `freq[x]` padhna hai. Brute force mein har query pe poora array ginte, jo `q` queries ke liye O(n * q) hota. Trap: size `maxVal` rakha toh `freq[maxVal]` pe `ArrayIndexOutOfBoundsException` aayega.

```java run
import java.util.Arrays;

public class Main {
    static int[] answerQueries(int[] arr, int maxVal, int[] queries) {
        int[] freq = new int[maxVal + 1]; // +1 so that index maxVal exists
        for (int x : arr) {
            freq[x]++;
        }
        int[] ans = new int[queries.length];
        for (int i = 0; i < queries.length; i++) {
            ans[i] = freq[queries[i]]; // O(1) per query
        }
        return ans;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(answerQueries(new int[]{1, 3, 2, 1, 3}, 10, new int[]{1, 4, 2, 3, 10})));
        System.out.println(Arrays.toString(answerQueries(new int[]{5, 5, 5}, 10, new int[]{5, 0})));
    }
}
```

```output
[2, 0, 1, 2, 0]
[3, 0]
```

Time: O(n + q) — ek pass array pe, phir har query O(1). Space: O(maxVal) — freq array.
:::

::: drill w-hash-char-frequency
@problem
Ek string `s` di hai jismein sirf lowercase English letters (`a`–`z`) hain. Har letter kitni baar aaya, woh print karo, **a se z ke order mein**, sirf woh letters jo kam se kam ek baar aaye. Format: `letter:count`, space se alag.

| Input | Output |
|---|---|
| "banana" | a:3 b:1 n:2 |
| "hello" | e:1 h:1 l:2 o:1 |
| "zzz" | z:3 |
@hint
26 letters ke liye `int[26]` kaafi hai. Index nikalne ke liye `ch - 'a'` karo.
@solution
**Character hashing**: `'a'` ka index 0, `'b'` ka 1, ... `'z'` ka 25. `ch - 'a'` char ko seedha index bana deta hai (char arithmetic, kyunki char andar se ek number hai). Ek pass mein `cnt[ch - 'a']++`, phir 0 se 25 tak loop chalao aur non-zero wale print karo. Index wapas letter banane ke liye `(char) ('a' + i)` likho. Trap: `'a' + i` ko cast kiye bina print kiya toh number (97, 98...) print hoga, letter nahi.

```java run
public class Main {
    static String charFrequency(String s) {
        int[] cnt = new int[26];
        for (char ch : s.toCharArray()) {
            cnt[ch - 'a']++; // 'a' -> 0, 'b' -> 1, ...
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 26; i++) {
            if (cnt[i] > 0) {
                if (sb.length() > 0) sb.append(' ');
                sb.append((char) ('a' + i)).append(':').append(cnt[i]); // cast back to a letter
            }
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(charFrequency("banana"));
        System.out.println(charFrequency("hello"));
        System.out.println(charFrequency("zzz"));
    }
}
```

```output
a:3 b:1 n:2
e:1 h:1 l:2 o:1
z:3
```

Time: O(n + 26) = O(n). Space: O(26) = O(1) — array ka size input pe depend nahi karta.
:::

::: drill w-hash-frequency-map
@problem
Ek array `arr` diya hai jismein values kuch bhi ho sakti hain: negative, ya `10^9` jitni badi. Har distinct value ka count nikaalo aur **value ke increasing order** mein print karo, format `{value=count, ...}`.

| Input | Output |
|---|---|
| [10, -5, 10, 1000000000, -5, 10] | {-5=2, 10=3, 1000000000=1} |
| [7] | {7=1} |
@hint
`int[]` yahan kaam nahi karega (index negative ya 10^9 nahi ho sakta). `HashMap<Integer, Integer>` mein count karo, print karte waqt sorted chahiye.
@solution
Jab values ki range badi ho ya negative ho, array-based hashing fail ho jaati hai. Tab `HashMap` use karo: `freq.put(x, freq.getOrDefault(x, 0) + 1)` (ya `freq.merge(x, 1, Integer::sum)`). HashMap mein insert/lookup average O(1) hai. Trap: HashMap ka iteration order guaranteed nahi hai, isliye sorted output ke liye end mein `new TreeMap<>(freq)` banao, ya shuru se hi `TreeMap` lo (tab har operation O(log n) ho jaata hai).

```java run
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;

public class Main {
    static Map<Integer, Integer> countFrequencies(int[] arr) {
        Map<Integer, Integer> freq = new HashMap<>();
        for (int x : arr) {
            freq.put(x, freq.getOrDefault(x, 0) + 1);
        }
        return new TreeMap<>(freq); // sorted by key only for printing
    }

    public static void main(String[] args) {
        System.out.println(countFrequencies(new int[]{10, -5, 10, 1000000000, -5, 10}));
        System.out.println(countFrequencies(new int[]{7}));
    }
}
```

```output
{-5=2, 10=3, 1000000000=1}
{7=1}
```

Time: O(n) counting (average) + O(k log k) sorted copy, k = distinct values. Space: O(k).
:::

::: drill w-hash-high-low-frequency
@problem
Ek array diya hai. Woh element batao jo **sabse zyada baar** aaya, aur woh jo **sabse kam baar** aaya. Agar frequency mein tie ho, toh chhota element choose karo. Output format: `highest=X lowest=Y`.

| Input | Output |
|---|---|
| [10, 5, 10, 15, 10, 5] | highest=10 lowest=15 |
| [2, 2, 3, 3, 4] | highest=2 lowest=4 |
| [1, 2, 3] | highest=1 lowest=1 |
@hint
Pehle HashMap mein counts bhar lo. Phir map ke entries pe ek loop chalao aur max-count aur min-count wala element track karo, tie-break ke saath.
@solution
Do step: (1) frequency map banao, (2) entries pe loop karke best track karo. Tie-break rule ("chhota element") compare mein khud likho, tabhi answer HashMap ke iteration order pe depend nahi karega. Trap: `maxCount = 0` aur `minCount = 0` se shuru karna. `minCount` ko `Integer.MAX_VALUE` se shuru karo, warna koi bhi count usse chhota nahi hoga.

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static String highLow(int[] arr) {
        Map<Integer, Integer> freq = new HashMap<>();
        for (int x : arr) freq.merge(x, 1, Integer::sum);

        int maxCount = 0, maxEl = 0;
        int minCount = Integer.MAX_VALUE, minEl = 0;
        for (Map.Entry<Integer, Integer> e : freq.entrySet()) {
            int el = e.getKey(), c = e.getValue();
            if (c > maxCount || (c == maxCount && el < maxEl)) { maxCount = c; maxEl = el; }
            if (c < minCount || (c == minCount && el < minEl)) { minCount = c; minEl = el; }
        }
        return "highest=" + maxEl + " lowest=" + minEl;
    }

    public static void main(String[] args) {
        System.out.println(highLow(new int[]{10, 5, 10, 15, 10, 5}));
        System.out.println(highLow(new int[]{2, 2, 3, 3, 4}));
        System.out.println(highLow(new int[]{1, 2, 3}));
    }
}
```

```output
highest=10 lowest=15
highest=2 lowest=4
highest=1 lowest=1
```

Time: O(n) — counting + ek pass distinct values pe. Space: O(k), k = distinct values.
:::

::: drill w-hash-first-repeating
@problem
Array ko left se right padho. Jaise hi koi aisa element mile jo **pehle dekha ja chuka hai**, wahi answer hai (yaani jiska doosra occurrence sabse pehle aata hai). Koi element repeat nahi hota toh `-1` return karo.

| Input | Output |
|---|---|
| [3, 1, 4, 1, 3] | 1 |
| [5, 6, 7] | -1 |
| [2, 2] | 2 |

Pehle example mein 3 bhi repeat hota hai, lekin 3 ka doosra occurrence index 4 pe hai, aur 1 ka index 3 pe. Isliye answer 1.
@hint
Ek `HashSet` rakho "ab tak dekhe gaye" elements ka. Har element pe pehle check, phir add.
@solution
**HashSet seen-check**: har `x` pe agar `seen.contains(x)` true hai toh yahi pehla repeat hai, turant return karo. Warna `seen.add(x)`. Order important hai: pehle check, phir add. Ulta kiya toh har element khud ko hi "dekha hua" paayega. Dhyaan do: ek doosra variant bhi hota hai, "repeating elements mein jiska **pehla** occurrence sabse pehle ho" (wahan example 1 ka answer 3 hota). Question ki definition hamesha pehle confirm karo.

```java run
import java.util.HashSet;
import java.util.Set;

public class Main {
    static int firstRepeating(int[] arr) {
        Set<Integer> seen = new HashSet<>();
        for (int x : arr) {
            if (seen.contains(x)) return x; // second occurrence found first
            seen.add(x);
        }
        return -1;
    }

    public static void main(String[] args) {
        System.out.println(firstRepeating(new int[]{3, 1, 4, 1, 3}));
        System.out.println(firstRepeating(new int[]{5, 6, 7}));
        System.out.println(firstRepeating(new int[]{2, 2}));
    }
}
```

```output
1
-1
2
```

Time: O(n) average. Space: O(n) — set mein n elements tak.
:::

::: drill w-hash-first-non-repeating
@problem
Array mein woh **pehla element** (left se) dhoondo jo poore array mein **sirf ek baar** aaya ho. Aisa koi nahi hai toh `-1`.

| Input | Output |
|---|---|
| [4, 5, 4, 6, 5, 7] | 6 |
| [1, 1, 2, 2] | -1 |
| [9] | 9 |
@hint
Ek pass mein ye pata nahi chalega ki aage wahi element dobara aayega ya nahi. Do pass socho.
@solution
**Two passes with counts**: pehle pass mein saare counts HashMap mein bharo. Doosre pass mein array ko **original order** mein chalo, aur jiska count 1 hai woh pehla answer hai. Trap: doosra pass map pe chalana. HashMap ka order array wala order nahi hai, toh galat element mil sakta hai. Order hamesha array se lo.

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static int firstNonRepeating(int[] arr) {
        Map<Integer, Integer> cnt = new HashMap<>();
        for (int x : arr) cnt.merge(x, 1, Integer::sum);
        for (int x : arr) {              // walk the array, not the map, to keep the order
            if (cnt.get(x) == 1) return x;
        }
        return -1;
    }

    public static void main(String[] args) {
        System.out.println(firstNonRepeating(new int[]{4, 5, 4, 6, 5, 7}));
        System.out.println(firstNonRepeating(new int[]{1, 1, 2, 2}));
        System.out.println(firstNonRepeating(new int[]{9}));
    }
}
```

```output
6
-1
9
```

Time: O(n) — do pass. Space: O(n) — counts map.
:::

::: drill w-hash-count-distinct
@problem
Array mein kitne **alag-alag** (distinct) elements hain, woh count karo.

| Input | Output |
|---|---|
| [1, 2, 2, 3, 3, 3] | 3 |
| [] | 0 |
| [-1, -1, 0] | 2 |
@hint
Set duplicates ko apne aap hata deta hai.
@solution
Saare elements `HashSet` mein daal do, set ka `size()` hi answer hai, kyunki set ek value ko ek hi baar rakhta hai. Brute force: har element ke liye peeche check karna ki pehle aaya tha ya nahi, O(n²). Ek aur tareeka: sort karke count karo jahan `arr[i] != arr[i-1]`, O(n log n) time, O(1) extra space. Trap: empty array pe `arr[0]` access mat karna.

```java run
import java.util.HashSet;
import java.util.Set;

public class Main {
    static int countDistinct(int[] arr) {
        Set<Integer> set = new HashSet<>();
        for (int x : arr) set.add(x); // duplicates are ignored by the set
        return set.size();
    }

    public static void main(String[] args) {
        System.out.println(countDistinct(new int[]{1, 2, 2, 3, 3, 3}));
        System.out.println(countDistinct(new int[]{}));
        System.out.println(countDistinct(new int[]{-1, -1, 0}));
    }
}
```

```output
3
0
2
```

Time: O(n) average. Space: O(n).
:::

::: drill w-hash-arrays-equal
@problem
Do arrays `a` aur `b` diye hain. Check karo ki dono mein **bilkul same elements, same counts ke saath** hain, order kuch bhi ho sakta hai. `true` ya `false` print karo.

| Input | Output |
|---|---|
| a = [1, 2, 5, 4, 0], b = [2, 4, 5, 0, 1] | true |
| a = [1, 2, 2], b = [2, 1, 1] | false |
| a = [1, 2], b = [1, 2, 3] | false |
@hint
`a` ke elements ka count badhao, `b` ke elements ka count ghatao. End mein sab zero hone chahiye.
@solution
**Count up, count down**: pehle length check (alag length matlab seedha false). Phir ek map mein `a` ke har element pe +1 aur `b` ke har element pe -1. Agar dono arrays same multiset hain toh har count wapas 0 pe aayega. Trap: sirf `HashSet` compare karna. Example 2 mein dono sets `{1, 2}` hain, lekin counts alag hain, isliye answer false hai. Doosra tareeka: dono ko sort karke `Arrays.equals`, O(n log n).

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static boolean sameElements(int[] a, int[] b) {
        if (a.length != b.length) return false;
        Map<Integer, Integer> cnt = new HashMap<>();
        for (int x : a) cnt.merge(x, 1, Integer::sum);
        for (int x : b) cnt.merge(x, -1, Integer::sum);
        for (int c : cnt.values()) {
            if (c != 0) return false;
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(sameElements(new int[]{1, 2, 5, 4, 0}, new int[]{2, 4, 5, 0, 1}));
        System.out.println(sameElements(new int[]{1, 2, 2}, new int[]{2, 1, 1}));
        System.out.println(sameElements(new int[]{1, 2}, new int[]{1, 2, 3}));
    }
}
```

```output
true
false
false
```

Time: O(n) average. Space: O(n) — counts map.
:::

::: drill w-arr-largest
@problem
Ek non-empty array diya hai. Sabse bada element return karo.

| Input | Output |
|---|---|
| [3, 9, 2, 9, 1] | 9 |
| [-5, -2, -8] | -2 |
| [7] | 7 |
@hint
Ek variable `max` rakho aur har element se compare karo. `max` ko shuru mein kya value doge?
@solution
**Single pass tracking**: `max = arr[0]` se shuru karo, phir baaki elements pe `if (x > max) max = x`. Sort karke last element lena bhi chalega, par woh O(n log n) hai, bina wajah. Trap: `max = 0` se shuru karna. Saare elements negative hon (example 2) toh answer galat 0 aayega. Ya toh `arr[0]` lo ya `Integer.MIN_VALUE`.

```java run
public class Main {
    static int largest(int[] arr) {
        int max = arr[0]; // not 0: all elements may be negative
        for (int i = 1; i < arr.length; i++) {
            if (arr[i] > max) max = arr[i];
        }
        return max;
    }

    public static void main(String[] args) {
        System.out.println(largest(new int[]{3, 9, 2, 9, 1}));
        System.out.println(largest(new int[]{-5, -2, -8}));
        System.out.println(largest(new int[]{7}));
    }
}
```

```output
9
-2
7
```

Time: O(n). Space: O(1).
:::

::: drill w-arr-second-largest
@problem
Ek array diya hai jiske saare elements non-negative hain. **Second largest distinct** element return karo, yaani sabse bade se strictly chhota sabse bada element. Agar aisa koi element nahi hai (jaise saare equal hain) toh `-1`. Sorting allowed nahi hai.

| Input | Output |
|---|---|
| [12, 35, 1, 10, 34, 1] | 34 |
| [10, 10, 10] | -1 |
| [5, 9, 9, 3] | 5 |
@hint
Do variables, `largest` aur `second`, ek hi pass mein update karo. Naya largest mile toh purana largest kahan jaayega?
@solution
**Track top two**: `largest = -1, second = -1` (elements non-negative hain, toh -1 safe sentinel hai). Har `x` pe: agar `x > largest` toh purana largest ab second ban jaata hai (`second = largest; largest = x`). Warna agar `x < largest && x > second` toh sirf second update. Trap: `x < largest` wali condition bhoolna. Tab example 3 mein doosra 9 second ban jaata aur answer 9 aata, jabki distinct second largest 5 hai.

```java run
public class Main {
    static int secondLargest(int[] arr) {
        int largest = -1, second = -1; // elements are non-negative, so -1 means "not found"
        for (int x : arr) {
            if (x > largest) {
                second = largest;        // old largest drops to second place
                largest = x;
            } else if (x < largest && x > second) {
                second = x;              // strictly smaller than largest, so duplicates of largest are skipped
            }
        }
        return second;
    }

    public static void main(String[] args) {
        System.out.println(secondLargest(new int[]{12, 35, 1, 10, 34, 1}));
        System.out.println(secondLargest(new int[]{10, 10, 10}));
        System.out.println(secondLargest(new int[]{5, 9, 9, 3}));
    }
}
```

```output
34
-1
5
```

Time: O(n) — ek pass (sort karke karte toh O(n log n)). Space: O(1).
:::

::: drill w-arr-is-sorted
@problem
Check karo ki array **non-decreasing** order mein sorted hai ya nahi (equal neighbours allowed hain). Empty ya ek element wala array sorted maana jaata hai.

| Input | Output |
|---|---|
| [1, 2, 2, 5] | true |
| [3, 1, 2] | false |
| [4] | true |
@hint
Har element ko sirf uske left neighbour se compare karna kaafi hai.
@solution
**Compare neighbours**: `i = 1` se loop chalao, agar kahin bhi `arr[i] < arr[i - 1]` mila toh sorted nahi hai, turant false. Poora loop chal gaya toh true. Har pair ko har pair se compare karne ki zaroorat nahi, kyunki agar har adjacent pair theek hai toh poora array theek hai. Trap: `<=` use karna. Tab `[1, 2, 2, 5]` galti se unsorted ban jaayega, jabki equal neighbours allowed hain.

```java run
public class Main {
    static boolean isSorted(int[] arr) {
        for (int i = 1; i < arr.length; i++) {
            if (arr[i] < arr[i - 1]) return false; // equal neighbours are fine
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(isSorted(new int[]{1, 2, 2, 5}));
        System.out.println(isSorted(new int[]{3, 1, 2}));
        System.out.println(isSorted(new int[]{4}));
    }
}
```

```output
true
false
true
```

Time: O(n). Space: O(1).
:::

::: drill w-arr-reverse
@problem
Array ko **in place** reverse karo, yaani naya array banaye bina.

| Input | Output |
|---|---|
| [1, 2, 3, 4, 5] | [5, 4, 3, 2, 1] |
| [10, 20] | [20, 10] |
| [7] | [7] |
@hint
Ek pointer start pe, ek end pe. Swap karo aur dono ko andar ki taraf lao.
@solution
**Two pointers swap**: `left = 0, right = n - 1`. Jab tak `left < right`, dono ko swap karo, `left++`, `right--`. Odd length mein beech wala element apni jagah pe hi rehta hai. Trap: loop ko `i < n` tak chalana (sirf `n / 2` nahi). Tab har pair do baar swap hoga aur array wapas original ban jaayega.

```java run
import java.util.Arrays;

public class Main {
    static void reverse(int[] arr) {
        int left = 0, right = arr.length - 1;
        while (left < right) {
            int tmp = arr[left];
            arr[left] = arr[right];
            arr[right] = tmp;
            left++;
            right--;
        }
    }

    public static void main(String[] args) {
        int[][] tests = {{1, 2, 3, 4, 5}, {10, 20}, {7}};
        for (int[] t : tests) {
            reverse(t);
            System.out.println(Arrays.toString(t));
        }
    }
}
```

```output
[5, 4, 3, 2, 1]
[20, 10]
[7]
```

Time: O(n) — n/2 swaps. Space: O(1).
:::

::: drill w-arr-linear-search
@problem
Array aur ek `target` diya hai. `target` ka **pehla index** (0-based) return karo, na mile toh `-1`. Array sorted nahi hai.

| Input | Output |
|---|---|
| [4, 8, 15, 16, 23, 42], target = 16 | 3 |
| [4, 8, 15, 16, 23, 42], target = 5 | -1 |
| [2, 2, 2], target = 2 | 0 |
@hint
Left se right har element check karo. Milte hi ruk jao.
@solution
**Scan**: `i = 0` se `n - 1` tak, jahan `arr[i] == target` ho wahin `i` return. Loop khatam toh -1. Unsorted array pe isse better kuch nahi ho sakta, har element ek baar dekhna hi padega. Sorted array hota toh binary search O(log n) mein kar deta (Topic 7). Trap: milne ke baad `return` na karna, tab last occurrence ka index mil jaayega, pehle ka nahi.

```java run
public class Main {
    static int linearSearch(int[] arr, int target) {
        for (int i = 0; i < arr.length; i++) {
            if (arr[i] == target) return i; // first occurrence
        }
        return -1;
    }

    public static void main(String[] args) {
        int[] a = {4, 8, 15, 16, 23, 42};
        System.out.println(linearSearch(a, 16));
        System.out.println(linearSearch(a, 5));
        System.out.println(linearSearch(new int[]{2, 2, 2}, 2));
    }
}
```

```output
3
-1
0
```

Time: O(n) worst case. Space: O(1).
:::

::: drill w-arr-insert-at
@problem
Java array ka size fixed hota hai, isliye ek array `arr` lo jiski capacity badi hai lekin abhi sirf pehle `size` slots bhare hain. Ek value `val` ko index `pos` pe insert karo (0 ≤ pos ≤ size), baaki elements ek step right khisak jaayein. Naya size return karo.

| Input (bhare hue elements) | Operation | Output |
|---|---|---|
| [10, 20, 30, 40] | insert 25 at 2 | [10, 20, 25, 30, 40] |
| [10, 20, 25, 30, 40] | insert 5 at 0 | [5, 10, 20, 25, 30, 40] |
| [5, 10, 20, 25, 30, 40] | insert 50 at 6 (end) | [5, 10, 20, 25, 30, 40, 50] |
@hint
`pos` ke baad wale elements ko right shift karna hai. Shift kis direction se shuru karoge, taaki koi value overwrite na ho?
@solution
**Shift right**: last bhare element (`size - 1`) se `pos` tak **right se left** chalo aur `arr[i + 1] = arr[i]` karo. Phir `arr[pos] = val` aur `size + 1` return. Trap: left se right shift karna. Tab `arr[pos]` ki value aage copy hoti chali jaayegi aur baaki sab overwrite ho jaayega. Capacity full ho toh insert possible nahi (ArrayList isi case mein bada array bana ke copy karta hai).

```java run
import java.util.Arrays;

public class Main {
    static int insertAt(int[] arr, int size, int pos, int val) {
        if (size == arr.length) throw new IllegalStateException("array is full");
        for (int i = size - 1; i >= pos; i--) {
            arr[i + 1] = arr[i]; // move right-to-left so nothing gets overwritten
        }
        arr[pos] = val;
        return size + 1;
    }

    public static void main(String[] args) {
        int[] arr = new int[10];
        int size = 0;
        for (int x : new int[]{10, 20, 30, 40}) arr[size++] = x;

        size = insertAt(arr, size, 2, 25);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
        size = insertAt(arr, size, 0, 5);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
        size = insertAt(arr, size, size, 50);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
    }
}
```

```output
[10, 20, 25, 30, 40]
[5, 10, 20, 25, 30, 40]
[5, 10, 20, 25, 30, 40, 50]
```

Time: O(n) worst case (pos = 0 pe sab shift). Space: O(1).
:::

::: drill w-arr-delete-at
@problem
Ek array ke pehle `size` slots bhare hain. Index `pos` (0 ≤ pos < size) wala element delete karo: uske baad wale saare elements ek step left aa jaayein. Naya size return karo.

| Input (bhare hue elements) | Operation | Output |
|---|---|---|
| [10, 20, 30, 40, 50] | delete at 1 | [10, 30, 40, 50] |
| [10, 30, 40, 50] | delete at 3 (last) | [10, 30, 40] |
| [10, 30, 40] | delete at 0 | [30, 40] |
@hint
Insert ka ulta. Is baar shift left hai. Loop kis taraf se chalega?
@solution
**Shift left**: `i = pos` se `size - 2` tak `arr[i] = arr[i + 1]`. Is baar **left se right** chalna sahi hai, kyunki hum har slot mein uske right wala element la rahe hain, aur right wala abhi overwrite nahi hua. Phir `size - 1` return karo. Last slot mein purani value padi rehti hai, par woh ab "bhare hue" hisse mein nahi hai. Trap: loop `i < size - 1` ki jagah `i < size` tak chalana. Tab `arr[size]` access hoga, jo capacity full hone pe exception dega.

```java run
import java.util.Arrays;

public class Main {
    static int deleteAt(int[] arr, int size, int pos) {
        for (int i = pos; i < size - 1; i++) {
            arr[i] = arr[i + 1]; // pull the right neighbour in, left-to-right
        }
        return size - 1;
    }

    public static void main(String[] args) {
        int[] arr = {10, 20, 30, 40, 50};
        int size = arr.length;

        size = deleteAt(arr, size, 1);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
        size = deleteAt(arr, size, 3);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
        size = deleteAt(arr, size, 0);
        System.out.println(Arrays.toString(Arrays.copyOf(arr, size)));
    }
}
```

```output
[10, 30, 40, 50]
[10, 30, 40]
[30, 40]
```

Time: O(n) worst case. Space: O(1).
:::

::: drill w-arr-left-rotate-one
@problem
Array ko **ek position left rotate** karo: har element ek step left khisakta hai, aur pehla element sabse end pe chala jaata hai. In place karo.

| Input | Output |
|---|---|
| [1, 2, 3, 4, 5] | [2, 3, 4, 5, 1] |
| [7, 8] | [8, 7] |
| [9] | [9] |
@hint
Shift karne se pehle `arr[0]` kahin save kar lo, warna woh kho jaayega.
@solution
**Save first, shift**: `first = arr[0]` save karo. Phir `i = 1` se `n - 1` tak `arr[i - 1] = arr[i]` (left shift). End mein `arr[n - 1] = first`. Trap: `first` save kiye bina shift karna, kyunki pehli hi assignment `arr[0]` ko overwrite kar degi. Empty array pe `arr[0]` access mat karo.

```java run
import java.util.Arrays;

public class Main {
    static void leftRotateByOne(int[] arr) {
        if (arr.length == 0) return;
        int first = arr[0]; // save before it gets overwritten
        for (int i = 1; i < arr.length; i++) {
            arr[i - 1] = arr[i];
        }
        arr[arr.length - 1] = first;
    }

    public static void main(String[] args) {
        int[][] tests = {{1, 2, 3, 4, 5}, {7, 8}, {9}};
        for (int[] t : tests) {
            leftRotateByOne(t);
            System.out.println(Arrays.toString(t));
        }
    }
}
```

```output
[2, 3, 4, 5, 1]
[8, 7]
[9]
```

Time: O(n). Space: O(1).
:::

::: drill w-arr-left-rotate-d
@problem
Array ko **d positions left rotate** karo, in place aur O(1) extra space mein. `d` array ki length se bada bhi ho sakta hai.

| Input | Output |
|---|---|
| [1, 2, 3, 4, 5, 6, 7], d = 2 | [3, 4, 5, 6, 7, 1, 2] |
| [1, 2, 3], d = 4 | [2, 3, 1] |
| [5, 6], d = 0 | [5, 6] |
@hint
Pehle `d = d % n` karo. Phir teen reverse socho: pehle d elements, baaki elements, aur poora array.
@solution
**Reversal trick**: (1) `arr[0..d-1]` reverse, (2) `arr[d..n-1]` reverse, (3) poora array reverse. Example: [1,2,3,4,5,6,7], d=2 → [2,1,7,6,5,4,3] → reverse all → [3,4,5,6,7,1,2]. Brute force: ek-ek karke d baar rotate karo, O(n·d). Ya temp array mein pehle d elements rakho, O(d) extra space. Trap: `d %= n` bhoolna. d = 4, n = 3 pe index out of bounds aayega, jabki 4 rotations = 1 rotation.

```java run
import java.util.Arrays;

public class Main {
    static void reverse(int[] arr, int l, int r) {
        while (l < r) {
            int tmp = arr[l];
            arr[l++] = arr[r];
            arr[r--] = tmp;
        }
    }

    static void leftRotate(int[] arr, int d) {
        int n = arr.length;
        if (n == 0) return;
        d %= n;                  // rotating n times gives the same array
        reverse(arr, 0, d - 1);  // first d elements
        reverse(arr, d, n - 1);  // the rest
        reverse(arr, 0, n - 1);  // whole array
    }

    public static void main(String[] args) {
        int[] a = {1, 2, 3, 4, 5, 6, 7};
        leftRotate(a, 2);
        System.out.println(Arrays.toString(a));
        int[] b = {1, 2, 3};
        leftRotate(b, 4);
        System.out.println(Arrays.toString(b));
        int[] c = {5, 6};
        leftRotate(c, 0);
        System.out.println(Arrays.toString(c));
    }
}
```

```output
[3, 4, 5, 6, 7, 1, 2]
[2, 3, 1]
[5, 6]
```

Time: O(n) — har element do baar swap hota hai. Space: O(1).
:::

::: drill w-arr-union-sorted
@problem
Do **sorted** arrays `a` aur `b` diye hain (duplicates ho sakte hain). Unka union return karo: dono ke saare **distinct** elements, sorted order mein.

| Input | Output |
|---|---|
| a = [1, 1, 2, 3, 4, 5], b = [2, 3, 4, 4, 5, 6] | [1, 2, 3, 4, 5, 6] |
| a = [1, 2, 3], b = [] | [1, 2, 3] |
| a = [-3, 0, 0], b = [-3, 5] | [-3, 0, 5] |
@hint
Merge sort ka merge step yaad karo. Result mein daalne se pehle check karo ki last daala hua element same toh nahi.
@solution
**Two pointers merge**: `i` a pe, `j` b pe. Jo chhota hai use lo (equal ho toh a wala lo) aur uska pointer aage badhao. Result mein tabhi add karo jab result khaali ho ya uska last element is value se alag ho. Isse duplicates (ek hi array ke andar ke bhi, dono arrays ke beech ke bhi) apne aap hat jaate hain. Ek array khatam ho jaaye toh doosre ka bacha hua hissa usi rule se add karo. TreeSet se bhi hota hai, par woh O((n+m) log(n+m)) hai aur sorted input ka fayda nahi uthata.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static void addIfNew(List<Integer> res, int x) {
        if (res.isEmpty() || res.get(res.size() - 1) != x) res.add(x);
    }

    static List<Integer> union(int[] a, int[] b) {
        List<Integer> res = new ArrayList<>();
        int i = 0, j = 0;
        while (i < a.length && j < b.length) {
            if (a[i] <= b[j]) addIfNew(res, a[i++]);
            else addIfNew(res, b[j++]);
        }
        while (i < a.length) addIfNew(res, a[i++]);
        while (j < b.length) addIfNew(res, b[j++]);
        return res;
    }

    public static void main(String[] args) {
        System.out.println(union(new int[]{1, 1, 2, 3, 4, 5}, new int[]{2, 3, 4, 4, 5, 6}));
        System.out.println(union(new int[]{1, 2, 3}, new int[]{}));
        System.out.println(union(new int[]{-3, 0, 0}, new int[]{-3, 5}));
    }
}
```

```output
[1, 2, 3, 4, 5, 6]
[1, 2, 3]
[-3, 0, 5]
```

Time: O(n + m). Space: O(1) extra (result ko chhod ke).
:::

::: drill w-arr-intersection-sorted
@problem
Do **sorted** arrays `a` aur `b` diye hain. Unke common elements return karo, sorted order mein. Agar koi value `a` mein 3 baar aur `b` mein 2 baar hai, toh result mein 2 baar aayegi (dono counts ka minimum).

| Input | Output |
|---|---|
| a = [1, 2, 2, 3, 3, 4], b = [2, 2, 3, 5] | [2, 2, 3] |
| a = [1, 2], b = [3, 4] | [] |
| a = [1, 1, 1], b = [1, 1] | [1, 1] |
@hint
Do pointers. Values equal hon toh dono aage, warna sirf chhote wala aage.
@solution
**Two pointers merge**: agar `a[i] == b[j]` toh value result mein daalo aur `i++, j++` (ek pair consume hua). Agar `a[i] < b[j]` toh `a[i]` b mein aage kahin nahi milega (b sorted hai), toh `i++`. Warna `j++`. Koi bhi array khatam hote hi ruk jao. Brute force: a ke har element ke liye b mein dhoondo aur "used" mark karo, O(n·m). Trap: equal hone pe sirf ek pointer badhana, tab ek hi element baar-baar match hoga.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static List<Integer> intersection(int[] a, int[] b) {
        List<Integer> res = new ArrayList<>();
        int i = 0, j = 0;
        while (i < a.length && j < b.length) {
            if (a[i] == b[j]) {
                res.add(a[i]);
                i++;
                j++;             // one matching pair used up from each side
            } else if (a[i] < b[j]) {
                i++;
            } else {
                j++;
            }
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(intersection(new int[]{1, 2, 2, 3, 3, 4}, new int[]{2, 2, 3, 5}));
        System.out.println(intersection(new int[]{1, 2}, new int[]{3, 4}));
        System.out.println(intersection(new int[]{1, 1, 1}, new int[]{1, 1}));
    }
}
```

```output
[2, 2, 3]
[]
[1, 1]
```

Time: O(n + m). Space: O(1) extra (result ko chhod ke).
:::

::: drill w-arr-max-consecutive
@problem
Array mein **lagataar equal elements** ka sabse lamba run kitna lamba hai? Yaani sabse zyada kitne adjacent elements ek jaise hain. Empty array ke liye 0.

| Input | Output |
|---|---|
| [1, 1, 2, 2, 2, 3] | 3 |
| [4, 4, 4, 4] | 4 |
| [1, 2, 3] | 1 |
@hint
Ek `current` streak counter aur ek `best`. Element pichhle wale jaisa hai toh streak badhao, warna 1 se restart.
@solution
**Running streak counter**: `cur = 1, best = 1` (non-empty array ke liye). `i = 1` se: agar `arr[i] == arr[i - 1]` toh `cur++`, warna `cur = 1`. Har step pe `best = max(best, cur)`. Trap: `best` ko sirf streak tootne pe update karna. Tab last wali streak (example 2 mein poora array) kabhi count nahi hogi. Har step pe update karo, ya loop ke baad ek baar aur.

```java run
public class Main {
    static int longestRun(int[] arr) {
        if (arr.length == 0) return 0;
        int cur = 1, best = 1;
        for (int i = 1; i < arr.length; i++) {
            cur = (arr[i] == arr[i - 1]) ? cur + 1 : 1;
            best = Math.max(best, cur); // update every step, so the last run is counted too
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(longestRun(new int[]{1, 1, 2, 2, 2, 3}));
        System.out.println(longestRun(new int[]{4, 4, 4, 4}));
        System.out.println(longestRun(new int[]{1, 2, 3}));
    }
}
```

```output
3
4
1
```

Time: O(n). Space: O(1).
:::

::: drill w-sort-selection
@problem
Selection sort khud implement karo (ascending order). Har pass ke baad array print karo taaki dikhe ki har pass mein ek element apni final jagah pe pahunchta hai.

| Input | Output (final) |
|---|---|
| [64, 25, 12, 22, 11] | [11, 12, 22, 25, 64] |
| [5, -1, 3, 0] | [-1, 0, 3, 5] |
@hint
Pass `i` mein: index `i` se end tak ka **minimum** dhoondo, aur use index `i` pe swap kar do.
@solution
Idea: array ke do hisse hain, left mein sorted prefix, right mein unsorted. Har pass mein unsorted hisse ka minimum uthao aur use sorted prefix ke end pe rakh do (ek swap). n - 1 passes ke baad sab sorted.

Trace for [64, 25, 12, 22, 11]:

| Pass | Unsorted part ka min | Swap | Array after pass |
|---|---|---|---|
| 1 | 11 (index 4) | 64 ↔ 11 | [11, 25, 12, 22, 64] |
| 2 | 12 (index 2) | 25 ↔ 12 | [11, 12, 25, 22, 64] |
| 3 | 22 (index 3) | 25 ↔ 22 | [11, 12, 22, 25, 64] |
| 4 | 25 (index 3) | koi swap nahi | [11, 12, 22, 25, 64] |

**Stable nahi hai**: long-distance swap equal elements ka order bigaad deta hai. Example: [4a, 4b, 1] → pass 1 mein 4a ↔ 1 → [1, 4b, 4a], ab 4b pehle aa gaya. Fayda: swaps sirf n - 1 tak hote hain. Trap: inner loop mein har chhota element milte hi swap kar dena. Woh selection sort nahi raha, aur swaps bhi bahut zyada ho jaate hain. Pehle min ka index dhoondo, swap pass ke end mein ek hi baar.

```java run
import java.util.Arrays;

public class Main {
    static void selectionSort(int[] arr, boolean trace) {
        int n = arr.length;
        for (int i = 0; i < n - 1; i++) {
            int minIdx = i;
            for (int j = i + 1; j < n; j++) {
                if (arr[j] < arr[minIdx]) minIdx = j; // only remember the index
            }
            int tmp = arr[i];                         // one swap per pass
            arr[i] = arr[minIdx];
            arr[minIdx] = tmp;
            if (trace) System.out.println("pass " + (i + 1) + ": " + Arrays.toString(arr));
        }
    }

    public static void main(String[] args) {
        int[] a = {64, 25, 12, 22, 11};
        selectionSort(a, true);
        System.out.println(Arrays.toString(a));
        int[] b = {5, -1, 3, 0};
        selectionSort(b, false);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
pass 1: [11, 25, 12, 22, 64]
pass 2: [11, 12, 25, 22, 64]
pass 3: [11, 12, 22, 25, 64]
pass 4: [11, 12, 22, 25, 64]
[11, 12, 22, 25, 64]
[-1, 0, 3, 5]
```

Time: O(n²) har case mein, sorted input pe bhi (min dhoondhna hi padta hai). Space: O(1).
:::

::: drill w-sort-bubble
@problem
Bubble sort khud implement karo (ascending order), **early exit** ke saath: agar kisi pass mein ek bhi swap nahi hua toh array sorted hai, ruk jao. Har pass ke baad array print karo, aur jis pass mein swap nahi hua uske aage `no swaps, stop` likho.

| Input | Output (final) |
|---|---|
| [5, 1, 4, 2, 8] | [1, 2, 4, 5, 8] (3 passes) |
| [1, 2, 3, 4] | [1, 2, 3, 4] (sirf 1 pass) |
@hint
Har pass mein adjacent pairs compare karo aur ulte hon toh swap. Ek `boolean swapped` flag rakho.
@solution
Har pass mein sabse bada bacha hua element "bubble" hoke end tak pahunch jaata hai, isliye pass `i` ke baad last `i` elements fixed hain aur inner loop `n - 1 - i` tak hi chalta hai. Early exit flag se already-sorted array ek hi pass mein khatam: best case O(n).

Trace for [5, 1, 4, 2, 8]:

| Pass | Swaps in this pass | Array after pass |
|---|---|---|
| 1 | 5↔1, 5↔4, 5↔2 (5 vs 8: no swap) | [1, 4, 2, 5, 8] |
| 2 | 4↔2 | [1, 2, 4, 5, 8] |
| 3 | koi nahi → stop | [1, 2, 4, 5, 8] |

**Stable hai**: sirf tab swap karte hain jab `arr[j] > arr[j + 1]` (strictly bada), toh equal elements kabhi ek doosre ko cross nahi karte. Trap: `>=` likhna. Tab equal elements swap honge aur sort stable nahi rahega.

```java run
import java.util.Arrays;

public class Main {
    static void bubbleSort(int[] arr, boolean trace) {
        int n = arr.length;
        for (int i = 0; i < n - 1; i++) {
            boolean swapped = false;
            for (int j = 0; j < n - 1 - i; j++) {   // last i elements are already in place
                if (arr[j] > arr[j + 1]) {          // strict > keeps the sort stable
                    int tmp = arr[j];
                    arr[j] = arr[j + 1];
                    arr[j + 1] = tmp;
                    swapped = true;
                }
            }
            if (trace) System.out.println("pass " + (i + 1) + ": " + Arrays.toString(arr) + (swapped ? "" : " no swaps, stop"));
            if (!swapped) break;                    // early exit: already sorted
        }
    }

    public static void main(String[] args) {
        int[] a = {5, 1, 4, 2, 8};
        bubbleSort(a, true);
        System.out.println(Arrays.toString(a));
        int[] b = {1, 2, 3, 4};
        bubbleSort(b, true);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
pass 1: [1, 4, 2, 5, 8]
pass 2: [1, 2, 4, 5, 8]
pass 3: [1, 2, 4, 5, 8] no swaps, stop
[1, 2, 4, 5, 8]
pass 1: [1, 2, 3, 4] no swaps, stop
[1, 2, 3, 4]
```

Time: O(n²) worst/average, O(n) best (sorted input, early exit). Space: O(1).
:::

::: drill w-sort-insertion
@problem
Insertion sort khud implement karo (ascending order). Har step ke baad array print karo.

| Input | Output (final) |
|---|---|
| [12, 11, 13, 5, 6] | [5, 6, 11, 12, 13] |
| [9, 7, 5, 3] | [3, 5, 7, 9] |
@hint
Cards haath mein arrange karne jaisa: naya card uthao, aur use left ke sorted cards mein sahi jagah tak khiskao.
@solution
Left ka prefix hamesha sorted rehta hai. Step `i` pe `key = arr[i]` uthao, aur jab tak left wala element `key` se **bada** hai, use ek step right shift karo. Jo khaali jagah bachi, wahan `key` rakh do. Swap ki jagah shift karte hain, isliye har step mein sirf ek final write hota hai.

Trace for [12, 11, 13, 5, 6]:

| i | key | Kaun shift hua | Array after step |
|---|---|---|---|
| 1 | 11 | 12 | [11, 12, 13, 5, 6] |
| 2 | 13 | koi nahi | [11, 12, 13, 5, 6] |
| 3 | 5 | 13, 12, 11 | [5, 11, 12, 13, 6] |
| 4 | 6 | 13, 12, 11 | [5, 6, 11, 12, 13] |

**Stable hai**: shift sirf `arr[j] > key` pe hota hai, equal element ke aage nahi jaate. Almost-sorted data pe bahut fast (best case O(n)), isliye Java ka sort bhi chhote subarrays pe insertion sort use karta hai. Trap: `key` ko variable mein save kiye bina shift karna, kyunki pehla shift hi `arr[i]` ko overwrite kar deta hai.

```java run
import java.util.Arrays;

public class Main {
    static void insertionSort(int[] arr, boolean trace) {
        for (int i = 1; i < arr.length; i++) {
            int key = arr[i];            // save it, the shifts below overwrite arr[i]
            int j = i - 1;
            while (j >= 0 && arr[j] > key) {
                arr[j + 1] = arr[j];     // shift the bigger element one step right
                j--;
            }
            arr[j + 1] = key;
            if (trace) System.out.println("i=" + i + ": " + Arrays.toString(arr));
        }
    }

    public static void main(String[] args) {
        int[] a = {12, 11, 13, 5, 6};
        insertionSort(a, true);
        int[] b = {9, 7, 5, 3};
        insertionSort(b, false);
        System.out.println(Arrays.toString(b));
    }
}
```

```output
i=1: [11, 12, 13, 5, 6]
i=2: [11, 12, 13, 5, 6]
i=3: [5, 11, 12, 13, 6]
i=4: [5, 6, 11, 12, 13]
[3, 5, 7, 9]
```

Time: O(n²) worst (reverse sorted), O(n) best (already sorted). Space: O(1).
:::
