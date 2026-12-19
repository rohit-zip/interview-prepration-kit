# Strings

Achhi khabar: strings mein koi bilkul naya jaadu nahi hai. String asal mein characters ka array hi hai, toh frequency count, two pointers, sliding window sab yahan bhi chalte hain. Valid Anagram, Valid Palindrome aur Longest Substring Without Repeating Characters string questions hi the, aur woh tum kar chuke ho.

Toh naya kya hai? Teen cheezein:

1. **Java ki String ke rules**: immutability, kaunsa operation kitna mehnga hai, `substring` ki chhupi cost. Galat tool lagaya toh O(n) solution chupchaap O(n²) ban jaata hai.
2. **String-specific techniques**: expand around center, character mapping (bijection), overflow guard ke saath parsing, strings pe school wala addition/multiplication, aur simulation.
3. **Edge cases ki aadat**: spaces, leading zeros, empty string, case, overflow. String questions mein logic aksar aasaan hota hai; log edge cases pe fail hote hain.

## Java String: DSA ke liye zaroori baatein

String pool, `byte[]` + coder, Compact Strings jaise internals [Java Core: Strings](#/topic/java-02) chapter mein detail mein hain. Yahan sirf woh baatein jo DSA code ki complexity aur correctness pe asar daalti hain.

### Immutable string aur `+=` ka O(n²) jaal

Java ki `String` immutable hai: ek baar bani toh uska content kabhi nahi badalta. `s += c` purani string ko edit nahi karta; ek **nayi** string banata hai aur purane saare characters usmein copy karta hai. Loop mein ye karoge toh iteration `i` pe `i` characters copy honge, total 1 + 2 + ... + n = **O(n²)**. n = 10^5 pe ye lagbhag 5 × 10^9 character copies hain: seedha TLE.

Fix simple hai: **loop mein string banani ho toh `StringBuilder`**. Andar ek resizable array hai (ArrayList jaisa), toh `append` amortised O(1) hai.

```java
class BuildString {
    String slow(int n) {
        String s = "";
        for (int i = 0; i < n; i++) s += 'a';         // copies the whole string every time: O(n^2)
        return s;
    }

    String fast(int n) {
        StringBuilder sb = new StringBuilder(n);      // final size known: no resizing at all
        for (int i = 0; i < n; i++) sb.append('a');   // amortised O(1)
        return sb.toString();                         // one final O(n) copy
    }
}
```

Ek expression ke andar `+` (jaise `"(" + a + ", " + b + ")"`) bilkul theek hai. Problem sirf **loop ke andar** baar-baar jodne mein hai.

### Kaunsa operation kitna mehnga

n aur m = strings ki lengths. Ye table interview mein complexity bolte waqt kaam aayegi.

| Operation | Cost | Note |
|---|---|---|
| `s.length()`, `s.charAt(i)` | O(1) | |
| `s.substring(i, j)` | O(j − i) | nayi string allocate + copy |
| `s.toCharArray()` | O(n) | poori copy, lekin mutable |
| `s.equals(t)`, `s.compareTo(t)` | O(n) | char-by-char |
| `s.indexOf(t)`, `s.contains(t)` | O(n·m) worst | simple search, KMP nahi |
| `s + t` | O(n + m) | nayi string |
| `s.split(regex)` | O(n) + regex ka kharcha | har token nayi string |
| `sb.append(x)` | amortised O(1) per char | |
| `sb.charAt(i)`, `sb.setCharAt(i, c)` | O(1) | |
| `sb.deleteCharAt(sb.length() - 1)`, `sb.setLength(len)` | O(1) | end se hatana sasta hai |
| `sb.insert(0, x)`, `sb.deleteCharAt(0)` | O(n) | baaki sab shift hote hain |
| `sb.reverse()`, `sb.toString()` | O(n) | |

### `charAt` ya `toCharArray`?

Sirf padhna hai toh `s.charAt(i)`: O(1), koi extra memory nahi. String ko **badalna** hai (in-place reverse, swap, compaction) toh `char[] a = s.toCharArray()` lo, kaam karo, aur end mein `new String(a)` ya `new String(a, 0, len)` se wapas string banao. Ye O(n) extra space hai, lekin Java mein string ko in-place badalne ka aur koi raasta nahi. Interviewer "O(1) extra space" bole toh clarify kar lo ki input `char[]` maana jaaye. `for (char c : s.toCharArray())` bhi chalta hai, bas ye ek O(n) copy hai: andar wale loop mein baar-baar mat karo.

### `substring` free nahi hai

Java 7u6 se `substring` **nayi string allocate karke characters copy karta hai**: O(k), jahan k substring ki length hai. Loop mein har position pe `s.substring(i, j)` sirf compare karne ke liye banaya toh chupke se ek extra factor aa gaya. Do aadatein daalo:

- Comparison ke liye substring mat banao. `s.startsWith(prefix, offset)`, `s.regionMatches(...)` ya seedha char loop use karo.
- Answer ka substring end mein **ek baar** banao: loop mein sirf `bestStart` aur `bestLen` track karo (Minimum Window Substring mein yahi kiya tha).

::: tip
`sb.append(s, start, end)` string ka hissa `[start, end)` seedha builder mein copy karta hai, beech mein koi substring object nahi banta. Words ko reverse ya rearrange karte waqt ye chhoti si aadat garbage bachati hai.
:::

### `==` vs `equals`

`==` reference compare karta hai, `equals` content. Literals pool mein share hote hain, isliye kabhi-kabhi `==` "chal jaata hai": local test pass, runtime pe bani string pe fail. **Strings ke liye hamesha `equals`**. Yahi trap HashMap se nikle `Integer` values pe hai: `==` sirf -128..127 tak sahi chalta hai (Integer cache).

## Character tricks

`char` Java mein ek 16-bit number hai, toh uspe arithmetic chalta hai. Ye teen lines baar-baar kaam aayengi:

- `c - 'a'` → lowercase letter ka index 0..25 (`'a'` → 0, `'z'` → 25). Uppercase ke liye `c - 'A'`.
- `c - '0'` → digit character ki value (`'7' - '0'` = 7).
- `(char) ('a' + i)` → index se wapas letter. Cast zaroori hai, kyunki `'a' + i` ka type `int` hai.

Helper methods: `Character.isDigit`, `isLetter`, `isLetterOrDigit`, `isUpperCase`, `toLowerCase`, `isWhitespace`. Dhyaan rakhna, ye **Unicode** samajhte hain: `Character.isLetter('é')` bhi `true` hai, aur uske baad `c - 'a'` array ke bahar chala jaayega. Sirf English letters chahiye toh explicit range check sabse safe hai:

```java
class CharTricks {
    // Counts English letters case-insensitively; digits, spaces and punctuation are ignored.
    int[] letterCounts(String s) {
        int[] cnt = new int[26];
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 'a' && c <= 'z') cnt[c - 'a']++;
            else if (c >= 'A' && c <= 'Z') cnt[c - 'A']++;   // same bucket as its lowercase letter
        }
        return cnt;
    }
}
```

Container constraints decide karte hain:

| Input mein kya hai | Container | Index |
|---|---|---|
| Sirf lowercase (ya sirf uppercase) English letters | `int[26]` | `c - 'a'` / `c - 'A'` |
| Letters + digits + spaces + symbols (ASCII) | `int[128]` | seedha `c` |
| "Koi bhi ASCII character" | `int[256]` (safe side) | seedha `c` |
| Unicode text, ya keys poore words hain | `HashMap<Character, Integer>` / `HashMap<String, Integer>` | – |

Array HashMap se kaafi tez hai (na hashing, na boxing), aur uska space O(1) maana jaata hai: size alphabet pe depend karta hai, n pe nahi.

::: warn
`char` arithmetic ke do classic traps. Pehla: `sb.append(c + 1)` agla letter nahi, ek **number** append karta hai (`'a' + 1` = 98, type `int`). Likhna tha `sb.append((char) (c + 1))`. Doosra: `"" + c + 1` deta hai `"a1"`, jabki `c + 1 + ""` deta hai `"98"`. Evaluation left to right hota hai: jab tak string nahi aayi, `+` numbers jodta hai.
:::

::: interview
String question milte hi pehle 20 second clarify karo: "Input mein sirf lowercase letters hain ya uppercase, digits, spaces bhi? Case-sensitive compare karna hai? Empty string aa sakti hai?" Isse tumhara container (`int[26]` vs `int[128]` vs HashMap) decide hota hai, aur interviewer ko dikhta hai ki tum edge cases pehle sochte ho.
:::

## Strings compare karna aur lexicographic order

`a.compareTo(b)` dictionary order batata hai: negative matlab `a` pehle, 0 barabar, positive `a` baad mein. Logic: left se pehla index jahan characters alag hain, unka difference. Koi alag na mile (ek string doosri ka prefix hai) toh **chhoti string pehle**: `"app"` < `"apple"`.

Teen baatein jo interview mein kaam aati hain:

- **ASCII order**: space (32) < digits (48–57) < uppercase (65–90) < lowercase (97–122). Isliye `"Zebra".compareTo("apple")` negative hai. Case ignore karna ho toh `compareToIgnoreCase`.
- **Numbers as strings**: lexicographically `"10"` < `"9"`, kyunki `'1'` < `'9'`. Bina leading zeros wale numeric strings ke liye pehle length dekho (lambi = badi), barabar ho tab `compareTo`. `long` mein na aane wale numbers ke liye yahi tareeka hai.
- **Sorting ki cost**: `Arrays.sort(String[])` mein har comparison O(L) tak hai, toh total O(n log n · L). Bonus: sort ke baad poori list ka common prefix sirf pehli aur aakhri string compare karke mil jaata hai.

## Parsing patterns

Atoi, calculators, version compare, decode string: pehla kaam string todna ya numbers nikaalna hota hai. Do templates yaad rakho.

### Digits padhna aur overflow guard

Left se right: `num = num * 10 + d`. Overflow hone ke **baad** check karna bekaar hai, kyunki Java chupchaap wrap-around kar deta hai (result positive bhi reh sakta hai). Multiply se **pehle** check karo:

> `num * 10 + d > MAX` tabhi jab `num > (MAX − d) / 10`

Right side pe sirf subtraction aur division hai, toh woh khud overflow nahi karta. `num` integer hai aur division neeche round karta hai, isliye ye equivalence exact hai.

```java
class DigitParser {
    // Reads the run of digits that starts at index i. Returns -1 if the value does not fit in an int.
    int readNumber(String s, int i) {
        int num = 0;
        while (i < s.length() && s.charAt(i) >= '0' && s.charAt(i) <= '9') {
            int d = s.charAt(i) - '0';
            if (num > (Integer.MAX_VALUE - d) / 10) return -1;   // num * 10 + d would overflow
            num = num * 10 + d;
            i++;
        }
        return num;
    }
}
```

Doosra tareeka: `long` mein jama karo aur har digit ke baad `Integer.MAX_VALUE` cross hone ka check. Ye sahi hai **sirf isliye ki tum pehle overflow pe hi ruk jaate ho**; 25 digits bina ruke padhe toh `long` bhi wrap ho jaayega. Poora version (spaces, sign, clamp) atoi tutorial mein hai.

### Whitespace pe split: safe tareeka

`split` ka argument ek **regex** hai, aur ye teen jagah kaat-ta hai:

- `"a  b".split(" ")` → `["a", "", "b"]`: do spaces ke beech ek khaali token.
- `"  a b".split("\\s+")` → `["", "a", "b"]`: leading whitespace se khaali pehla token. Pehle `trim()` karo: `s.trim().split("\\s+")`. Phir bhi `"   "` jaisa input `[""]` dega, yaani ek khaali "word".
- `"1.2".split(".")` → khaali array, kyunki regex mein `.` matlab "koi bhi character". Escape karo: `split("\\.")`. Yahi kahani `|`, `+`, `*` ki hai.

In jaalon se bachne ka sabse bharosemand tareeka hai **manual scan**: spaces skip karo, word ka start yaad rakho, word ke end tak chalo.

```java
class WordScanner {
    // Splits s on runs of spaces; leading, trailing and repeated spaces are all ignored.
    List<String> words(String s) {
        List<String> out = new ArrayList<>();
        int i = 0, n = s.length();
        while (i < n) {
            while (i < n && s.charAt(i) == ' ') i++;   // skip a run of spaces
            if (i == n) break;
            int start = i;
            while (i < n && s.charAt(i) != ' ') i++;   // consume one word: s[start..i-1]
            out.add(s.substring(start, i));
        }
        return out;
    }
}
```

Is shape ko **group scan** kehte hain: bahar ka loop ek group shuru karta hai, andar ka `while` us group ke end tak le jaata hai. Run-length encoding, String Compression, Count and Say sab isi shape mein likhe jaate hain.

## Palindrome techniques

Palindrome = aage se aur peeche se same. Teen tarah ke sawaal: check karo, sabse lamba dhoondo, ya saare gino.

### Check: two pointers

Ek pointer start pe, ek end pe, andar ki taraf compare karte jao: O(n) time, O(1) space. [Two Pointers](#/topic/dsa-04) mein Valid Palindrome I/II mein ye kar chuke ho. Range wala helper bahut reuse hota hai:

```java
class PalindromeCheck {
    // Is s[l..r] (both ends inclusive) a palindrome?
    boolean isPal(String s, int l, int r) {
        while (l < r) {
            if (s.charAt(l++) != s.charAt(r--)) return false;
        }
        return true;
    }
}
```

### Expand around center: 2n − 1 centers kyun?

"Sabse lamba palindromic substring" ke liye har substring pe `isPal` chalao toh O(n²) × O(n) = O(n³). Ulta socho: har palindrome apne **center** ke around mirror hota hai. Toh har possible center se dono taraf ek-ek step failao, jab tak dono side ke characters match karein.

Center kitne hain? Odd-length palindrome (`"aba"`) ka center ek **character** hai: n options. Even-length (`"abba"`) ka center do characters ke **beech ka gap** hai: n − 1 options. Total **2n − 1**. Sirf characters ko center maana toh saare even palindromes miss: interview ka sabse common bug.

Do baatein is approach ko sahi aur tez banati hain:

- **Har palindrome ka exactly ek center hai**, toh har palindromic substring exactly ek baar milta hai: na miss, na double.
- **Pehla mismatch aate hi ruk jao.** `s[l..r]` palindrome nahi hai toh usi center ka koi bada substring bhi nahi ho sakta, kyunki woh `s[l..r]` ko andar rakhta hai. Sliding window wali monotonic property yaad aayi?

Ek hi loop se dono tarah ke centers: `c` = 0 se 2n − 2, `l = c / 2`, `r = l + c % 2`. Even `c` pe `l == r` (character center), odd `c` pe `r = l + 1` (gap center).

Cost: har center pe O(n) tak expansion, toh worst case O(n²) (jaise `"aaaa...a"`), space O(1). DP (`dp[i][j]` = kya `s[i..j]` palindrome hai) bhi O(n²) time leta hai, lekin O(n²) memory bhi.

### Count vs longest

Expansion same, bas record alag: **longest** ke liye har center ki final length dekho aur best ka start + length yaad rakho; **count** ke liye har successful expansion step ek naya `(l, r)` palindrome hai, toh har step pe `count++`. Dono tutorials mein ye side-by-side dikhega.

Related sawaal "kya letters rearrange karke palindrome ban sakta hai?" ka expansion se lena-dena nahi: har character ka joda chahiye, sirf ek akela beech mein baith sakta hai. Bas odd counts gino.

::: interview
"O(n²) se better?" Jawab: Manacher's algorithm O(n) mein har center ka palindrome radius nikaalta hai, pehle mile palindromes ki mirror information reuse karke. Naam aur ye ek line kaafi hai; likhwane ka chance bahut kam hai. Trade-off bhi bolo: DP aur expand dono O(n²) time, lekin expand O(1) space mein.
:::

## Character mapping aur bijection

Isomorphic Strings, Word Pattern jaise questions poochte hain: "kya `s` ko `t` mein ek consistent replacement se badal sakte ho?" Do shartein:

1. Ek character hamesha **same** character pe jaaye (function).
2. Do **alag** characters same character pe na jaayein (one-to-one).

Dono mil ke **bijection**. Sirf ek map `s → t` sirf pehli shart check karta hai. `s = "ab"`, `t = "cc"`: a → c, b → c, koi conflict nahi, lekin answer `false` hai kyunki do letters ek hi letter pe gaye. Sahi tareeke:

- **Do maps**: `s → t` aur `t → s`, har pair pe dono check (ya ek map + "already used" set).
- **Last-seen index**: har position pe `s[i]` aur `t[i]` dono se poochho "pichhli baar kab dikhe the?" Structure same hai toh jawab hamesha barabar hoga.

Anagram ([Arrays & Hashing](#/topic/dsa-02)) se farak: anagram mein sirf counts same chahiye, isomorphic mein **pattern**. `"egg"` aur `"add"` isomorphic hain (dono ka shape "x y y"), anagram nahi.

::: warn
Last-seen index ko HashMap se likhte waqt log `map1.put(c, i) != map2.put(w, i)` likhte hain. `put` purani value `Integer` object deta hai, aur `!=` references compare karta hai: index 127 tak Integer cache ki wajah se sahi, uske baad galat. `Objects.equals(...)` ya `int[]` arrays use karo.
:::

## Output banana: StringBuilder ke saath

Answer string banate waqt teen aadatein:

- **Ulta order chahiye? End mein ek baar reverse.** `sb.append(d)` karte jao aur end mein `sb.reverse()`. Har baar `sb.insert(0, d)` poore builder ko shift karta hai: O(n²).
- **Words jodne hain?** `String.join(" ", list)` ya `Collectors.joining(" ")`. Khud loop likho toh separator word se **pehle** lagao (pehla word nahi hai toh space), taaki end mein hatana na pade.
- **`char[]` pe kaam kiya?** `new String(arr, 0, len)`. In-place compaction mein read aur write do pointers hote hain, aur `write` tak ka hissa hi answer hai.

Chhoti cheezein: `" ".repeat(k)` (Java 11+) k spaces deta hai; `sb.setLength(sb.length() - 1)` aakhri character O(1) mein hatata hai (backtracking mein kaam aayega).

```java
class OutputDemo {
    String demo(List<String> words, char[] buf, int len) {
        String joined = String.join(" ", words);                                  // "a b c"
        String listed = words.stream().collect(Collectors.joining(",", "[", "]")); // "[a,b,c]"
        String head = new String(buf, 0, len);                                    // first len chars only
        return joined + listed + head + " ".repeat(3);
    }
}
```

## Strings pe digit-by-digit arithmetic

Add Strings, Add Binary, Multiply Strings: numbers itne bade hote hain (10^4 digits tak) ki `long` mein nahi aate, aur `BigInteger` interviewer allow nahi karta. Toh wahi karo jo school mein kiya tha: **right se left**, ek-ek digit, carry ke saath.

Skeleton teen hisson mein:

1. Do pointers `i` aur `j` dono strings ke **aakhri** index pe, aur `carry = 0`.
2. Loop tab tak chalao jab tak `i >= 0 || j >= 0 || carry > 0`. Jo string khatam ho gayi uska digit 0 maano. `sum = carry + digitA + digitB`, output digit `sum % base`, naya carry `sum / base`.
3. Digits ulte order mein bane hain (units pehle), toh end mein ek baar `reverse()`.

`478 + 64` pe dekho:

| Step | digitA | digitB | carry (andar) | sum | output digit | carry (bahar) |
|---|---|---|---|---|---|---|
| 1 | 8 | 4 | 0 | 12 | 2 | 1 |
| 2 | 7 | 6 | 1 | 14 | 4 | 1 |
| 3 | 4 | (khatam, 0) | 1 | 5 | 5 | 0 |

Output digits "245", reverse karke "542". Condition mein `carry > 0` kyun? `99 + 1` mein dono strings khatam hone ke baad bhi carry bachta hai, jo naya digit banata hai ("100"). Base 2 (Add Binary) mein bas `% 2` aur `/ 2`.

Multiplication mein ek extra insight chahiye: `num1` ke index `i` aur `num2` ke index `j` wale digits ka product result ki **fixed positions** pe girta hai. Kaunsi positions, ye practice set mein khud nikaalna.

## Simulation: rules ko dhyaan se follow karo

Zigzag Conversion, Count and Say, Text Justification jaise questions mein koi "trick" nahi, bas process ko step-by-step chalana hai. Galtiyan logic ki kam, **index aur edge cases** ki zyada hoti hain. Tareeka:

- Pehle 1–2 examples haath se chalao aur pattern note karo (zigzag mein row number pendulum ki tarah neeche-upar chalta hai).
- Har special case ko naam do aur alag handle karo (zigzag mein sirf ek row, text justification mein last line).
- Consecutive same characters hon toh group scan.

**Run-length encoding** iska classic example hai: `"aaabcc"` → `"a3b1c2"`.

```java
class RunLength {
    String encode(String s) {
        StringBuilder sb = new StringBuilder();
        int i = 0, n = s.length();
        while (i < n) {
            int j = i;
            while (j < n && s.charAt(j) == s.charAt(i)) j++;   // s[i..j-1] is one run
            sb.append(s.charAt(i)).append(j - i);               // the char, then the run length
            i = j;                                              // jump straight to the next run
        }
        return sb.toString();
    }
}
```

`i = j` wali line pe dhyaan do: andar ka loop group khatam karke `j` ko agle group ke start pe chhodta hai, toh outer loop seedha wahan jump karta hai. Har character ek hi baar dekha gaya: O(n), nested loop ke baawajood (Sliding Window wala amortised argument).

## Pattern matching: abhi naive, KMP baad mein

"Kya `needle` `haystack` mein hai?" Naive: har start se char-by-char compare, worst case O(n·m) (jaise `"aaaa...ab"` mein `"aa...ab"`, jahan har start pe needle lagbhag poora match hokar aakhri char pe fail hota hai). Java ka `indexOf`/`contains` bhi simple search hai, KMP nahi. Constraints chhote hon toh naive theek hai. Linear O(n + m) wale **KMP**, **Z-function** aur **Rabin-Karp** (rolling hash) [Topic 26](#/topic/dsa-26) mein aayenge.

Ek observation abhi se: `s + s` mein `s` ke saare rotations substrings ke roop mein baithe hote hain (`"abcdabcd"` mein `"bcda"`, `"cdab"`, `"dabc"`). Practice set ke do questions iska fayda uthate hain.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Loop mein string banani hai | `StringBuilder`, kabhi `+=` nahi |
| Character frequency, anagram, "first unique" | `int[26]` / `int[128]` count array |
| Saari strings ka common prefix | Vertical scan (ya sort karke pehli aur aakhri compare) |
| Palindrome check (non-alphanumeric skip karke) | Two pointers + `isLetterOrDigit` |
| Longest / count palindromic **substrings** | Expand around center, 2n − 1 centers |
| Letters rearrange karke palindrome? | Odd counts gino (maximum ek odd allowed) |
| Palindromic **subsequence** | DP (topic 21), expand around center nahi |
| "Same pattern / structure", isomorphic, word pattern | Do maps (bijection) ya last-seen index |
| String se number nikaalna, atoi, calculator | Manual digit parse + overflow guard (pehle check, phir multiply) |
| Extra ya multiple spaces wale words | `trim().split("\\s+")` ya manual group scan |
| Bade numbers as strings: add / multiply | Right se left, carry, end mein reverse |
| Consecutive same characters, compress, count-and-say | Group scan: `while (j < n && s[j] == s[i]) j++` |
| Rotation ya repeated pattern | Doubled string `s + s` |
| Substring search, "first occurrence" | Abhi naive O(n·m); KMP / Rabin-Karp topic 26 mein |
| Longest substring with a condition (no repeat, at most k ...) | [Sliding window](#/topic/dsa-05) |
| Custom alphabet order | Order ke hisaab se counting sort, ya `rank[c]` array |

## Pitfalls jo string questions mein sabse zyada fail karwaate hain

1. **`substring` ka end exclusive hai.** `s.substring(i, j)` = `s[i..j-1]`, length `j − i`. Inclusive `[l..r]` chahiye toh `substring(l, r + 1)`.
2. **ASCII vs Unicode assumptions.** `int[26]` tabhi jab constraints "lowercase English letters" bolein; space, digit ya uppercase aaya toh `c - 'a'` se `ArrayIndexOutOfBoundsException`. `Character.isDigit` Unicode digits pe bhi `true` deta hai, toh strict ASCII ke liye range check likho. Emoji do `char` lete hain; DSA mein rare, follow-up mein possible.
3. **Leading zeros.** Output mein `"0042"` galat hai. Multiplication jaise results se aage ke zeros hatao, lekin sab zero hon toh `"0"` return karo, empty string nahi.
4. **Parsing mein overflow.** Multiply ke baad `< 0` check bharosemand nahi. Pehle guard, phir multiply. `Math.abs(Integer.MIN_VALUE)` bhi negative hai, isliye magnitude positive side pe jama karo aur sign end mein lagao.
5. **Empty string.** `s.charAt(0)` crash karega. Loop conditions aur `"".split(...)` (jo `[""]` deta hai) dhyaan se dekho.
6. **`StringBuilder` ka `equals`.** Woh content compare nahi karta; `sb.toString().equals(...)` ya `sb.compareTo(other) == 0` (Java 11+).
7. **Case sensitivity.** "A" aur "a" same hain ya alag, pehle confirm karo: Longest Palindrome mein alag, Valid Palindrome mein same.

::: tutorial longest-common-prefix
#### Problem (apne words mein)
Strings ka ek array diya hai (sirf lowercase letters, koi string khaali bhi ho sakti hai). Sabse lamba aisa prefix batao jo **saari** strings mein common ho. Koi common prefix na ho toh `""` return karo.

Example: `["flower", "flow", "flight"]` → `"fl"`. `["dog", "racecar", "car"]` → `""`.

#### Brute force
Pehli string ka har prefix lo, sabse lambe se shuru karke, aur check karo ki kya baaki saari strings is prefix se shuru hoti hain (`startsWith`). Pehla prefix jo sab pe chal jaaye wahi answer. Pehli string ki length m hai toh m prefixes × n strings × O(m) compare = O(n·m²), aur har prefix ke liye ek naya `substring` object bhi.

#### Optimal intuition
Pattern: **vertical scan**. Saari strings ko ek ke neeche ek likho aur **column by column** padho. Column `col` pe pehli string ka character lo aur baaki har string ke `col` wale character se match karo. Jaise hi koi string khatam ho jaaye (`col == length`) ya koi character alag nikle, answer hai `first.substring(0, col)`. Agar pehli string poori match ho gayi, toh woh khud answer hai.

Fayda: hum sirf utne columns padhte hain jitna common prefix hai (+1), aur pehle mismatch pe ruk jaate hain. Har character zyada se zyada ek baar dekha jaata hai.

Doosre valid tareeke, interview mein naam le sakte ho: **horizontal scan** (prefix = pehli string, har agli string ke saath tab tak chhota karo jab tak `startsWith` true na ho), **sort trick** (sort ke baad sirf pehli aur aakhri string compare karo), aur bahut saari queries hon toh **Trie** (topic 23).

#### Dry run
`strs = ["flower", "flow", "flight"]`, `first = "flower"`

| col | first[col] | "flow"[col] | "flight"[col] | kya hua |
|---|---|---|---|---|
| 0 | f | f (match) | f (match) | aage badho |
| 1 | l | l (match) | l (match) | aage badho |
| 2 | o | o (match) | i (mismatch) | return `first.substring(0, 2)` = `"fl"` |

#### Java code
```java
class Solution {
    public String longestCommonPrefix(String[] strs) {
        String first = strs[0];
        for (int col = 0; col < first.length(); col++) {
            char c = first.charAt(col);
            for (int r = 1; r < strs.length; r++) {
                // strs[r] ended, or it disagrees at this column: the prefix stops here
                if (col == strs[r].length() || strs[r].charAt(col) != c) {
                    return first.substring(0, col);
                }
            }
        }
        return first;   // every column of the first string matched
    }
}
```

#### Complexity
Time: O(S) worst case, jahan S = saari strings ki total length (jab sab strings same hon). Normally O(n × answer ki length). Space: O(1) extra, answer wale substring ke alawa.

#### Common mistakes
- `col == strs[r].length()` check bhoolna. `["ab", "a"]` pe doosri string pehle khatam hoti hai aur `charAt(1)` crash karega.
- Loop poora chalne ke baad `""` return kar dena. `["a", "a"]` ka answer `"a"` hai: pehli string poori match hui toh wahi answer hai.
- Har column pe `prefix += c` karke string banana. Yahan nuksaan chhota hai, lekin aadat galat hai: sirf index track karo aur end mein ek `substring`.
- Empty array ka case: LeetCode `n >= 1` guarantee karta hai, lekin interview mein `strs.length == 0` pe `""` ka guard bol dena achha lagta hai.
:::

::: tutorial isomorphic-strings
#### Problem (apne words mein)
Do barabar length ki strings `s` aur `t` di hain (koi bhi ASCII characters). Kya `s` ke characters ko replace karke `t` banaya ja sakta hai, is shart ke saath ki ek character hamesha ek hi character se replace ho, aur do alag characters same character na banein? (Character khud pe map ho sakta hai.)

Example: `"egg", "add"` → `true`. `"foo", "bar"` → `false` ('o' ko ek baar 'a' aur ek baar 'r' banna padega). `"paper", "title"` → `true`.

#### Brute force
Definition seedha check karo: har pair `(i, j)` ke liye `s[i] == s[j]` tabhi true ho jab `t[i] == t[j]` true ho. Yahi "same structure" ka matlab hai. O(n²) pairs; n = 5 × 10^4 pe lagbhag 1.25 × 10^9 comparisons, TLE.

#### Optimal intuition
Pattern: **two-way character mapping (bijection)**. Ek map `s → t` guarantee karta hai ki ek character hamesha ek hi character pe jaaye. Lekin "do alag characters same character pe na jaayein" ke liye ulta map `t → s` bhi chahiye.

Kyun? `s = "badc"`, `t = "baba"` lo. Sirf `s → t` map banao: b → b, a → a, d → b, c → a. Koi conflict nahi, lekin answer `false` hai, kyunki b aur d dono 'b' pe gaye. Ulta map isse pakad leta hai: `t` ka 'b' pehle se `s` ke 'b' se juda hai, ab 'd' usse judna chahta hai, toh conflict.

Characters ASCII hain, toh HashMap ki jagah `int[256]` arrays lo (-1 = abhi koi mapping nahi). Har position pe teen cases:

- Dono characters naye hain: pair bana do `a ↔ b`.
- Koi ek ya dono pehle se kisi aur ke saath jude hain aur pairing match nahi karti: `false`.
- Pairing pehle se exactly yahi hai: aage badho.

Alternative (**last-seen index**): `lastS[s[i]]` aur `lastT[t[i]]` hamesha barabar hone chahiye. Do characters ka "pichhli baar kab dikhe" same hai matlab unki history ka structure same hai.

#### Dry run
`s = "paper"`, `t = "title"`

| i | s[i] | t[i] | sToT[s[i]] (pehle) | tToS[t[i]] (pehle) | action |
|---|---|---|---|---|---|
| 0 | p | t | – | – | naya pair p ↔ t |
| 1 | a | i | – | – | naya pair a ↔ i |
| 2 | p | t | t | p | pairing match, aage |
| 3 | e | l | – | – | naya pair e ↔ l |
| 4 | r | e | – | – | naya pair r ↔ e |

Answer `true`. Ab `s = "badc"`, `t = "baba"`:

| i | s[i] | t[i] | sToT[s[i]] (pehle) | tToS[t[i]] (pehle) | action |
|---|---|---|---|---|---|
| 0 | b | b | – | – | naya pair b ↔ b |
| 1 | a | a | – | – | naya pair a ↔ a |
| 2 | d | b | – | b | `t` ka 'b' pehle se 'b' ka hai, 'd' ka nahi → `false` |

#### Java code
```java
class Solution {
    public boolean isIsomorphic(String s, String t) {
        int[] sToT = new int[256], tToS = new int[256];
        Arrays.fill(sToT, -1);                          // -1 = not paired yet
        Arrays.fill(tToS, -1);
        for (int i = 0; i < s.length(); i++) {
            char a = s.charAt(i), b = t.charAt(i);
            if (sToT[a] == -1 && tToS[b] == -1) {       // both free: pair them up
                sToT[a] = b;
                tToS[b] = a;
            } else if (sToT[a] != b || tToS[b] != a) {  // an existing pairing disagrees
                return false;
            }
        }
        return true;
    }
}
```

Last-seen index wala version (index + 1 store karte hain taaki 0 ka matlab "kabhi nahi dikha" rahe):

```java
class Solution {
    public boolean isIsomorphic(String s, String t) {
        int[] lastS = new int[256], lastT = new int[256];   // 0 = never seen, else last index + 1
        for (int i = 0; i < s.length(); i++) {
            char a = s.charAt(i), b = t.charAt(i);
            if (lastS[a] != lastT[b]) return false;          // different histories
            lastS[a] = i + 1;
            lastT[b] = i + 1;
        }
        return true;
    }
}
```

#### Complexity
Time: O(n) — har position pe O(1) kaam. Space: O(1) — do 256-size arrays (charset pe depend, n pe nahi).

#### Common mistakes
- Sirf ek map (`s → t`) rakhna. `"badc"`/`"baba"` ya `"ab"`/`"cc"` pe galat `true` aayega.
- Reverse check ke liye `map.containsValue(b)` use karna. Chalta hai, lekin `containsValue` poora map scan karta hai, toh har step O(k) ho jaata hai.
- Last-seen version mein raw index (`i`) store karna. Index 0 aur "kabhi nahi dikha" (default 0) mein farak hi nahi bachta. `i + 1` store karo.
- HashMap wale last-seen version mein `Integer` values ko `!=` se compare karna: 127 ke baad Integer cache ki wajah se galat answer.
:::

::: tutorial reverse-words-in-a-string
#### Problem (apne words mein)
String `s` mein words hain (letters aur digits), aur unke beech ek ya zyada spaces. Shuru aur end mein bhi faltu spaces ho sakte hain. Words ka order ulta karke string return karo, jismein words ke beech exactly ek space ho aur aage-peeche koi space na ho.

Example: `"  the sky  is blue "` → `"blue is sky the"`. `"a good   example"` → `"example good a"`.

#### Brute force
`split(" ")` karo, khaali tokens skip karo, aur har word ko result ke **aage** jodo: `res = word + " " + res`. Har prepend poori result string copy karta hai, toh total O(n²) character copies. Aur `split(" ")` multiple spaces pe khaali tokens deta hai, jinhe alag se filter karna padta hai.

#### Optimal intuition
Pattern: **split + reverse**, ya bina regex ke **backward scan**.

Library version sabse pehle bolo, kyunki ye clean aur O(n) hai: `s.trim().split("\\s+")`, array ko reverse karo, `String.join(" ", ...)`. Phir interviewer manual version maange toh:

- Right se left chalo. Spaces skip karo; jo pehla non-space mila woh word ka **aakhri** character hai.
- Left ki taraf tab tak chalo jab tak space ya string ka start na aa jaaye: ab word ka start mil gaya.
- Word ko `StringBuilder` mein append karo. Separator rule: builder khaali nahi hai toh word se pehle ek space.

Words end se padhe, toh woh apne aap ulte order mein append hote hain. Koi prepend nahi, koi reverse nahi.

Follow-up "in-place, O(1) extra space" (C++ jaisi mutable strings ke liye): poore `char[]` ko reverse karo, phir har word ko wapas reverse karo, aur saath mein extra spaces compact karo. `"the sky"` → `"yks eht"` → `"sky the"`.

#### Dry run
`s = "a good   example"` (index 0 pe 'a', 2–5 pe "good", 6–8 pe spaces, 9–15 pe "example")

| Round | spaces skip ke baad `i` (word ka end) | word ke start se pehle `i` | word | sb |
|---|---|---|---|---|
| 1 | 15 | 8 | `s[9..15]` = "example" | "example" |
| 2 | 5 | 1 | `s[2..5]` = "good" | "example good" |
| 3 | 0 | -1 | `s[0..0]` = "a" | "example good a" |

Round 3 ke baad `i = -1`, loop khatam. Answer `"example good a"`.

#### Java code
```java
class Solution {
    public String reverseWords(String s) {
        StringBuilder sb = new StringBuilder();
        int i = s.length() - 1;
        while (i >= 0) {
            while (i >= 0 && s.charAt(i) == ' ') i--;   // skip spaces between words
            if (i < 0) break;                           // only spaces were left
            int end = i;                                // last char of this word
            while (i >= 0 && s.charAt(i) != ' ') i--;   // stop just before the word starts
            if (sb.length() > 0) sb.append(' ');        // exactly one space between words
            sb.append(s, i + 1, end + 1);               // copy s[i+1..end], no substring object
        }
        return sb.toString();
    }
}
```

In-place follow-up, `char[]` pe teen steps:

```java
class Solution {
    public String reverseWords(String s) {
        char[] a = s.toCharArray();
        int n = a.length;
        reverse(a, 0, n - 1);                              // 1. reverse the whole array
        int write = 0, read = 0;
        while (read < n) {
            if (a[read] == ' ') { read++; continue; }      // drop extra spaces
            if (write > 0) a[write++] = ' ';               // one space before every word except the first
            int start = write;
            while (read < n && a[read] != ' ') a[write++] = a[read++];   // shift the word left
            reverse(a, start, write - 1);                  // 2. fix the letters of this word
        }
        return new String(a, 0, write);                    // 3. ignore the leftover tail
    }

    private void reverse(char[] a, int l, int r) {
        while (l < r) {
            char tmp = a[l];
            a[l++] = a[r];
            a[r--] = tmp;
        }
    }
}
```

`write` kabhi `read` se aage nahi nikalta: har word se pehle kam se kam ek space tha jo humne skip kiya, aur hum zyada se zyada ek hi space likhte hain. Isliye left shift karte waqt koi unread character overwrite nahi hota.

#### Complexity
Time: O(n) — har character ek baar padha aur ek baar copy hua. Space: O(n) — output (ya `char[]`) ke liye; in-place version mein uske upar O(1) extra.

#### Common mistakes
- `s.split(" ")` use karna: multiple spaces se khaali tokens aate hain aur output mein double spaces ho jaate hain.
- `split("\\s+")` se pehle `trim()` bhoolna: leading spaces ek khaali pehla token dete hain, jo reverse ke baad end mein ek extra space ban jaata hai.
- Words ko `insert(0, ...)` ya `word + " " + res` se aage jodna: har baar poori string shift/copy, O(n²).
- Har word ke baad space lagana aur aakhri wala hatana bhool jaana. Separator word se pehle lagao, sirf tab jab builder khaali na ho.
:::

::: tutorial longest-palindromic-substring
#### Problem (apne words mein)
String `s` di hai (digits aur English letters, length 1000 tak). Iska sabse lamba **contiguous** hissa return karo jo palindrome ho. Ek se zyada answers barabar length ke hon toh koi bhi ek chalega.

Example: `"babad"` → `"bab"` (`"aba"` bhi sahi). `"cbbd"` → `"bb"`.

#### Brute force
Har `(i, j)` substring ko two pointers se check karo aur sabse lamba valid palindrome yaad rakho. O(n²) substrings × O(n) check = O(n³). n = 1000 pe ~10^8 se upar operations, aur har substring ka copy bana diya toh aur bura.

#### Optimal intuition
Pattern: **expand around center**. Palindrome apne center ke around mirror hota hai, toh har possible center se dono taraf failao jab tak characters match karein.

- 2n − 1 centers: n characters (odd length, `"aba"`) aur n − 1 gaps (even length, `"abba"`).
- Ek center pe pehla mismatch aate hi ruko: bada substring iss chhote ko andar rakhta hai, toh woh bhi palindrome nahi ho sakta.
- Har center se mile palindrome ki length dekho; sabse lambe ka start aur length yaad rakho. Substring sirf end mein ek baar banao.

Helper `expand(l, r)` jab rukta hai tab `l` aur `r` dono palindrome ke ek step **bahar** hote hain, isliye length `r - l - 1` hai. Center `i` aur length `len` se start nikalta hai `i - (len - 1) / 2`; ye formula odd aur even dono cases pe kaam karta hai (neeche dry run mein check karo).

Doosre options: DP (`dp[i][j] = s[i] == s[j] && (j - i < 3 || dp[i + 1][j - 1])`) bhi O(n²) time, lekin O(n²) space. Manacher O(n), follow-up ke liye naam yaad rakho.

#### Dry run
`s = "babad"` (indices 0..4)

| center i | odd: `expand(i, i)` | odd len | even: `expand(i, i + 1)` | even len | best (start, len) |
|---|---|---|---|---|---|
| 0 | "b", phir l = -1 pe ruka | 1 | 'b' ≠ 'a' | 0 | (0, 1) "b" |
| 1 | "a" → "bab", phir l = -1 | 3 | 'a' ≠ 'b' | 0 | (1 − 1, 3) = (0, 3) "bab" |
| 2 | "b" → "aba", phir 'b' ≠ 'd' | 3 | 'b' ≠ 'a' | 0 | 3 > 3 nahi, (0, 3) |
| 3 | "a", phir 'b' ≠ 'd' | 1 | 'a' ≠ 'd' | 0 | (0, 3) |
| 4 | "d", phir r bahar | 1 | r bahar | 0 | (0, 3) |

Answer `s.substring(0, 3)` = `"bab"`. Even case ka start check: `"cbbd"` mein center 1, `expand(1, 2)` length 2 deta hai, start = 1 − (2 − 1) / 2 = 1 − 0 = 1, substring `"bb"`. Sahi.

#### Java code
```java
class Solution {
    public String longestPalindrome(String s) {
        int start = 0, maxLen = 0;
        for (int i = 0; i < s.length(); i++) {
            int odd = expand(s, i, i);          // center on s[i]:             "aba"
            int even = expand(s, i, i + 1);     // center between s[i], s[i+1]: "abba"
            int len = Math.max(odd, even);
            if (len > maxLen) {
                maxLen = len;
                start = i - (len - 1) / 2;      // works for both odd and even lengths
            }
        }
        return s.substring(start, start + maxLen);
    }

    // Grows [l..r] outwards while it is a palindrome; returns the final palindrome's length.
    private int expand(String s, int l, int r) {
        while (l >= 0 && r < s.length() && s.charAt(l) == s.charAt(r)) {
            l--;
            r++;
        }
        return r - l - 1;                       // l and r stopped one step outside the palindrome
    }
}
```

#### Complexity
Time: O(n²) — 2n − 1 centers, har ek pe O(n) tak expansion. Space: O(1) — sirf indices (answer string ke alawa).

#### Common mistakes
- Sirf odd centers (`expand(i, i)`) chalana: `"cbbd"` pe answer `"c"` aayega, `"bb"` nahi.
- Expand ke baad length `r - l + 1` likhna. Loop ek step zyada chal ke ruka hai, sahi length `r - l - 1` hai.
- Even case mein start galat nikalna. Formula `i - (len - 1) / 2` ko dono cases pe haath se verify karo.
- Har improvement pe `s.substring(...)` banana: chalega, lekin bekaar allocations. Start aur length store karo, end mein ek baar banao.
:::

::: tutorial palindromic-substrings
#### Problem (apne words mein)
Lowercase string `s` di hai (length 1000 tak). Batao ki iske kitne substrings palindrome hain. Alag positions wale substrings alag gine jaate hain, chahe unka text same ho.

Example: `"abc"` → 3 (`"a"`, `"b"`, `"c"`). `"aaa"` → 6 (teen `"a"`, do `"aa"`, ek `"aaa"`).

#### Brute force
Saare O(n²) substrings ko O(n) mein check karo: O(n³). n = 1000 pe ~1.7 × 10^8 character comparisons, aur substring objects banaye toh memory bhi.

#### Optimal intuition
Pattern: **expand around center (count)**. Longest Palindromic Substring wali expansion hi hai, bas har successful step pe `count++`:

- Har center se expand karte waqt har step ek naya `(l, r)` pair hai, yaani ek naya palindromic substring.
- Har palindrome ka exactly ek center hota hai, toh koi double counting nahi.
- Mismatch pe ruk jao, kyunki usi center ka koi bada substring palindrome nahi ho sakta.

Is baar dono tarah ke centers ek hi loop mein: `c` = 0 se 2n − 2, `l = c / 2`, `r = l + c % 2`. Even `c` → character center, odd `c` → gap center.

#### Dry run
`s = "aaa"`, n = 3, centers c = 0..4

| c | shuru mein (l, r) | mile palindromes | count (baad mein) |
|---|---|---|---|
| 0 | (0, 0) | "a" [0..0]; phir l = -1, ruko | 1 |
| 1 | (0, 1) | "aa" [0..1]; phir l = -1, ruko | 2 |
| 2 | (1, 1) | "a" [1..1], "aaa" [0..2]; phir l = -1 | 4 |
| 3 | (1, 2) | "aa" [1..2]; phir r = 3 bahar | 5 |
| 4 | (2, 2) | "a" [2..2]; phir r = 3 bahar | 6 |

Answer 6.

#### Java code
```java
class Solution {
    public int countSubstrings(String s) {
        int n = s.length(), count = 0;
        for (int c = 0; c < 2 * n - 1; c++) {      // 2n - 1 centers: n chars + (n - 1) gaps
            int l = c / 2, r = l + c % 2;          // even c: on a char, odd c: between two chars
            while (l >= 0 && r < n && s.charAt(l) == s.charAt(r)) {
                count++;                           // s[l..r] is one more palindrome
                l--;
                r++;
            }
        }
        return count;
    }
}
```

#### Complexity
Time: O(n²) — worst case `"aaaa...a"` jahan har center lagbhag poora expand hota hai. Space: O(1). Maximum answer n(n + 1)/2 = 500500, `int` mein aaram se.

#### Common mistakes
- Sirf odd centers gin-na: `"aaa"` pe 4 aayega, 6 nahi.
- Same text wale substrings ko ek hi baar gin-na (HashSet mein daalna). Question positions gin raha hai, aur Set O(n³) memory bhi kha jaayega.
- Mismatch ke baad bhi expand karte rehna: us center ke saare bade substrings mein ye non-palindrome andar baitha hai.
- `l = c / 2, r = l + c % 2` ki jagah `r = c - l` jaisa kuch improvise karna aur off-by-one. Mapping ko "aaa" jaise chhote input pe haath se verify kar lo.
:::

::: tutorial string-to-integer-atoi
#### Problem (apne words mein)
Ek string ko 32-bit signed integer mein badlo, in rules se: shuru ke spaces (' ') ignore karo; phir ek optional `'+'` ya `'-'`; phir jitne digits lagatar milein padho (leading zeros chalenge) aur pehle non-digit pe ruk jao. Koi digit na mile toh 0. Value `[-2^31, 2^31 - 1]` ke bahar jaaye toh nazdeeki limit pe clamp karo.

Example: `"42"` → 42. `"   -042"` → -42. `"1337c0d3"` → 1337. `"words 987"` → 0. `"-91283472332"` → -2147483648.

#### Brute force
Digits ko ek alag string mein ikattha karke `Integer.parseInt` / `Long.parseLong` chala do. 11+ digits pe `parseInt` aur 20+ digits pe `parseLong` bhi `NumberFormatException` dete hain, toh clamp ke liye try-catch aur special cases. `BigInteger` chal jaayega, lekin interviewer exactly yahi dekhna chahta hai ki tum overflow **khud** handle kar sakte ho ya nahi.

#### Optimal intuition
Pattern: **parsing with overflow guard**. Ek pointer `i` left se right, aur teen phases ek ke baad ek: spaces → sign → digits. Ye ek chhoti si state machine hai; har phase apna kaam karke `i` ko aage chhodta hai.

Digits phase mein magnitude ko hamesha **positive** `int` mein jama karo: `result = result * 10 + d`. Multiply se **pehle** guard: `result > (MAX - d) / 10` hai toh agla step overflow karega, turant clamp karke return.

Negative numbers ke liye alag guard nahi chahiye. `-2147483648` ki magnitude 2147483648 hai, jo positive `int` mein nahi aati, toh guard trigger hoga aur hum `MIN_VALUE` return karenge, jo exactly sahi value hai. `-2147483647` tak ki magnitudes positive side mein aaram se aati hain.

#### Dry run
`s = "   -042abc"`

| i | char | phase | action | result |
|---|---|---|---|---|
| 0–2 | ' ' | spaces | skip | 0 |
| 3 | '-' | sign | sign = -1 | 0 |
| 4 | '0' | digits | 0 × 10 + 0 | 0 |
| 5 | '4' | digits | 0 × 10 + 4 | 4 |
| 6 | '2' | digits | 4 × 10 + 2 | 42 |
| 7 | 'a' | – | digit nahi, ruko | 42 |

Return `sign × result` = -42.

Overflow wala case: `"-91283472332"`. 9 digits ke baad `result = 912834723`. Agla digit `d = 3`: guard `912834723 > (2147483647 − 3) / 10 = 214748364` true hai, toh turant `Integer.MIN_VALUE` return.

#### Java code
```java
class Solution {
    public int myAtoi(String s) {
        int n = s.length(), i = 0;
        while (i < n && s.charAt(i) == ' ') i++;                    // 1. leading spaces
        int sign = 1;
        if (i < n && (s.charAt(i) == '+' || s.charAt(i) == '-')) {  // 2. at most one sign
            if (s.charAt(i) == '-') sign = -1;
            i++;
        }
        int result = 0;                                             // magnitude so far, never negative
        while (i < n && s.charAt(i) >= '0' && s.charAt(i) <= '9') { // 3. digits until a non-digit
            int d = s.charAt(i) - '0';
            if (result > (Integer.MAX_VALUE - d) / 10) {            // result * 10 + d would overflow
                return sign == 1 ? Integer.MAX_VALUE : Integer.MIN_VALUE;
            }
            result = result * 10 + d;
            i++;
        }
        return sign * result;                                       // no digits read: 0
    }
}
```

#### Complexity
Time: O(n) — har character zyada se zyada ek baar. Space: O(1).

#### Common mistakes
- Overflow ke **baad** check karna, jaise `if (result * 10 + d < 0)`. Wrap-around ke baad value positive bhi ho sakti hai (`1000000000 * 10` int mein 1410065408 banta hai), toh ye check fail hota hai.
- Do signs ya sign ke baad space allow kar dena: `"+-12"` aur `"- 12"` dono ka answer 0 hai.
- `Character.isDigit` use karna: ye Unicode digits ko bhi digit maanta hai. Yahan ASCII range check sahi aur saaf hai.
- Pehle poori string `trim()` karna: chal jaata hai, lekin nayi string allocate karta hai aur rule sirf ' ' ko skip karne ka hai. Seedha index se skip karo.
:::

::: quiz
@q Ye code n characters ki string banata hai. Iski time complexity kya hai?
```java nocheck
String res = "";
for (int i = 0; i < n; i++) res += 'x';
```
@options
- O(n)
- O(n log n)
- O(n²)
- O(1) per step, toh total O(n)
@answer 3
@explain String immutable hai. Har `+=` nayi string banata hai aur purane saare characters copy karta hai: 1 + 2 + ... + n = O(n²). `StringBuilder.append` amortised O(1) hai, toh wahi kaam O(n) mein.
:::

::: quiz
@q `"a  b c".split(" ")` ('a' ke baad do spaces) kitne elements ka array deta hai?
@options
- 3
- 4
- 5
- 2
@answer 2
@explain Do spaces ke beech ek khaali token banta hai: `["a", "", "b", "c"]`. Isliye multiple spaces wale input pe `trim().split("\\s+")` ya manual scan use karo.
:::

::: quiz
@q Expand around center se length n ki string ke saare palindromic substrings dhoondhne hain. Kitne centers try karne padenge?
@options
- n
- n − 1
- 2n − 1
- n²
@answer 3
@explain Odd-length palindromes ka center ek character hai (n options), even-length ka center do characters ke beech ka gap (n − 1 options). Total 2n − 1.
:::

::: quiz
@q Isomorphic check mein sirf ek map (`s → t`) rakha hai. Kaunsa pair galti se `true` dega, jabki strings isomorphic nahi hain?
@options
- "egg", "add"
- "paper", "title"
- "foo", "bar"
- "ab", "cc"
@answer 4
@explain Map banega a → c, b → c: koi conflict nahi, lekin do alag letters ek hi letter pe gaye. Ise pakadne ke liye ulta map (`t → s`) chahiye. "foo"/"bar" ek map bhi pakad leta hai (o → a, phir o → r), aur baaki do pairs sach mein isomorphic hain.
:::

::: quiz
@q `num >= 0` hai aur usmein digit `d` jodna hai (`num * 10 + d`). Kaunsi condition **pehle se** sahi batati hai ki ye int overflow karega?
@options
- `num * 10 + d > Integer.MAX_VALUE`
- `num > (Integer.MAX_VALUE - d) / 10`
- `num > Integer.MAX_VALUE / 10`
- `num * 10 + d < 0`
@answer 2
@explain Pehla option int mein kabhi true nahi ho sakta (overflow ho chuka hota hai). Teesra `num == 214748364` aur `d >= 8` wala case miss karta hai. Chautha bharosemand nahi, kyunki wrap-around ke baad value positive bhi ho sakti hai. Doosre mein sirf subtraction aur division hai, toh woh khud overflow nahi karta.
:::

::: quiz
@q `"10".compareTo("9")` aur `"app".compareTo("apple")` ke results ke sign kya hain?
@options
- Dono positive
- Dono negative
- Pehla positive, doosra negative
- Pehla negative, doosra positive
@answer 2
@explain Pehle mismatch pe '1' < '9', toh `"10"` dictionary mein pehle aata hai: negative. `"app"` `"apple"` ka prefix hai, aur chhoti string pehle aati hai: negative. Numbers ko strings ki tarah compare karna ho toh pehle length dekho.
:::

::: quiz
@q `String s = "interview";` Toh `s.substring(2, 5)` kya return karega?
@options
- "ter"
- "nte"
- "terv"
- "te"
@answer 1
@explain End index exclusive hai: indices 2, 3, 4 = 't', 'e', 'r'. Length hamesha `end − start` = 3.
:::

::: quiz
@q Do bade numbers (strings) add kar rahe ho aur digits right se left nikal rahe hain. Answer string banane ka sabse achha tareeka?
@options
- Har digit pe `sb.insert(0, d)`
- Har digit pe `res = d + res`
- Har digit pe `sb.append(d)`, aur end mein ek baar `sb.reverse()`
- Digits ko `List<Integer>` mein daal ke har step pe sort
@answer 3
@explain `insert(0, ...)` aur prepend dono har step pe poora content shift/copy karte hain: O(n²). Append amortised O(1) hai aur end ka ek reverse O(n), toh total O(n).
:::

::: quiz
@q "Check karo ki `goal` string `s` ka rotation hai ya nahi" (jaise "abcde" → "cdeab"). Sabse clean idea kya hai?
@options
- Dono strings sort karke compare karo
- Har rotation `substring` se banao aur compare karo, total O(n)
- `int[26]` counts compare karo
- Lengths barabar hon aur `(s + s).contains(goal)`
@answer 4
@explain `s + s` mein `s` ke saare rotations substrings ke roop mein hote hain. Sort aur counts sirf anagram check karte hain, order nahi (`"abc"` vs `"acb"`). Har rotation banana O(n²) hai, O(n) nahi.
:::

::: quiz
@q Input `"A man, a plan"` pe frequency count ke liye `cnt[c - 'a']++` (with `int[] cnt = new int[26]`) har character pe chala diya. Kya hoga?
@options
- Uppercase aur space/comma pe galat (negative) index, `ArrayIndexOutOfBoundsException`
- Sahi counts aayenge
- Compile error
- Sirf uppercase letters ignore ho jaayenge
@answer 1
@explain `'A' - 'a'` = -32 aur `' ' - 'a'` = -65: negative index, crash. Ya toh pehle filter + `toLowerCase` karo, ya `int[128]` lo aur seedha `c` ko index banao.
:::

<!-- ===== Practice set (hint + approach) ===== -->

::: practice first-unique-character-in-a-string
@hint
Do pass socho. Pehle pass mein aisa kya ikattha karoge ki doosre pass mein har character ke baare mein O(1) mein pata chal jaaye ki woh unique hai?
@approach
Pehle pass mein `int[26]` mein har letter ka count. Doosre pass mein string ko **original order** mein chalo aur pehla index jiska count 1 hai return karo; koi nahi mila toh -1. Doosra pass counts array pe nahi, string pe chalna zaroori hai, kyunki "first" ka matlab string mein pehla hai, alphabet mein nahi. Follow-up (characters stream mein aa rahe hain): counts + ek queue jiske front se repeated characters hatate raho.

Time: O(n). Space: O(1) (26-size array).

```java
class Solution {
    public int firstUniqChar(String s) {
        int[] cnt = new int[26];
        for (int i = 0; i < s.length(); i++) cnt[s.charAt(i) - 'a']++;
        for (int i = 0; i < s.length(); i++) {
            if (cnt[s.charAt(i) - 'a'] == 1) return i;   // first in string order, not alphabet order
        }
        return -1;
    }
}
```
:::

::: practice word-pattern
@hint
Isomorphic Strings jaisa hi hai, bas ek taraf characters hain aur doosri taraf poore words. Words aur pattern ki ginti barabar na ho toh?
@approach
`s.split(" ")` se words nikaalo (constraints mein single spaces hain). Ginti `pattern.length()` se alag ho toh seedha `false`. Phir bijection: do maps, `Character → String` aur `String → Character`. `putIfAbsent` purani value deta hai: woh `null` nahi hai aur current se alag hai, toh conflict. Words ko hamesha `equals` se compare karo, `==` se nahi.

Time: O(n + L), L = `s` ki length. Space: O(k) distinct words ke liye.

```java
class Solution {
    public boolean wordPattern(String pattern, String s) {
        String[] words = s.split(" ");
        if (words.length != pattern.length()) return false;
        Map<Character, String> p2w = new HashMap<>();
        Map<String, Character> w2p = new HashMap<>();
        for (int i = 0; i < words.length; i++) {
            char c = pattern.charAt(i);
            String w = words[i];
            String mappedWord = p2w.putIfAbsent(c, w);       // previous word for c, or null
            Character mappedChar = w2p.putIfAbsent(w, c);    // previous char for w, or null
            if (mappedWord != null && !mappedWord.equals(w)) return false;
            if (mappedChar != null && mappedChar != c) return false;   // unboxed: compares values
        }
        return true;
    }
}
```
:::

::: practice longest-palindrome
@hint
Palindrome banane ke liye har character ka joda chahiye: ek left side, ek right side. Kitne characters bina jode ke reh sakte hain, aur kahan?
@approach
Har character ka count lo (upper aur lowercase **alag** hain, toh `int[128]`). Har count ke `count / 2 * 2` characters jodon mein lag jaate hain. Agar kisi bhi character ka count odd tha, toh ek bacha hua character beech mein baith sakta hai: +1. Palindrome banana nahi hai, sirf length chahiye.

Time: O(n). Space: O(1).

```java
class Solution {
    public int longestPalindrome(String s) {
        int[] cnt = new int[128];                  // 'A' and 'a' are different letters here
        for (int i = 0; i < s.length(); i++) cnt[s.charAt(i)]++;
        int len = 0;
        boolean hasOdd = false;
        for (int c : cnt) {
            len += c / 2 * 2;                      // every full pair can sit on both sides
            if (c % 2 == 1) hasOdd = true;
        }
        return hasOdd ? len + 1 : len;             // one leftover char can go in the middle
    }
}
```
:::

::: practice find-the-index-of-the-first-occurrence-in-a-string
@hint
`haystack` ki har start position se `needle` ko character by character match karo. Kaunsi start positions try karne ka matlab hi nahi banta?
@approach
Naive matching: `start` ko 0 se `n − m` tak chalao (usse aage needle fit hi nahi hoti). Har start pe `k` ko tab tak badhao jab tak characters match karein; `k == m` ho gaya toh `start` return. Worst case O(n·m), jo yahan ke constraints (10^4) pe theek hai. One-liner `haystack.indexOf(needle)` bhi hai, lekin interviewer loop dekhna chahta hai, aur follow-up mein O(n + m) ke liye KMP (topic 26) ka naam lo.

Time: O(n·m) worst. Space: O(1).

```java
class Solution {
    public int strStr(String haystack, String needle) {
        int n = haystack.length(), m = needle.length();
        for (int start = 0; start + m <= n; start++) {     // needle must fit inside haystack
            int k = 0;
            while (k < m && haystack.charAt(start + k) == needle.charAt(k)) k++;
            if (k == m) return start;
        }
        return -1;
    }
}
```
:::

::: practice roman-to-integer
@hint
Normally symbols bade se chhote order mein aate hain aur bas jud jaate hain. Kab ek symbol ko jodne ki jagah ghatana padta hai? Uske right wale symbol ko dekho.
@approach
Har symbol ki value lo. Agar current symbol ki value **agle** symbol se chhoti hai (jaise "IV" mein I, "XC" mein X), toh use ghatao; warna jodo. Subtractive pairs sirf isi shape mein aate hain, toh ek look-ahead kaafi hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public int romanToInt(String s) {
        int total = 0;
        for (int i = 0; i < s.length(); i++) {
            int v = value(s.charAt(i));
            if (i + 1 < s.length() && v < value(s.charAt(i + 1))) total -= v;   // IV, IX, XL, XC, CD, CM
            else total += v;
        }
        return total;
    }

    private int value(char c) {
        return switch (c) {
            case 'I' -> 1;
            case 'V' -> 5;
            case 'X' -> 10;
            case 'L' -> 50;
            case 'C' -> 100;
            case 'D' -> 500;
            default -> 1000;   // 'M'
        };
    }
}
```
:::

::: practice add-binary
@hint
School wala addition, bas base 2. Dono strings ke end se shuru karo aur carry saath le ke chalo. Jab dono strings khatam ho jaayein lekin carry bacha ho?
@approach
Concept section ka digit-by-digit skeleton: `i`, `j` dono ke aakhri index pe, `carry = 0`. Loop `while (i >= 0 || j >= 0 || carry > 0)`: `sum = carry` + jo digits bache hain. Output bit `sum % 2`, naya carry `sum / 2`. End mein ek baar reverse. `Integer.parseInt(a, 2)` mat karo: strings 10^4 bits tak lambi ho sakti hain.

Time: O(max(m, n)). Space: O(max(m, n)) output ke liye.

```java
class Solution {
    public String addBinary(String a, String b) {
        StringBuilder sb = new StringBuilder();
        int i = a.length() - 1, j = b.length() - 1, carry = 0;
        while (i >= 0 || j >= 0 || carry > 0) {
            int sum = carry;
            if (i >= 0) sum += a.charAt(i--) - '0';
            if (j >= 0) sum += b.charAt(j--) - '0';
            sb.append(sum % 2);                     // current bit
            carry = sum / 2;
        }
        return sb.reverse().toString();             // bits were produced right to left
    }
}
```
:::

::: practice multiply-strings
@hint
Grade-school multiplication. `num1[i] × num2[j]` ka result final answer ki kis position pe girta hai? Sab partial products ek hi `int[m + n]` array mein jama karo.
@approach
Product mein zyada se zyada `m + n` digits hote hain, toh `pos = new int[m + n]`. `num1[i]` ka place value 10^(m−1−i) hai aur `num2[j]` ka 10^(n−1−j); unka product `pos[i + j]` (tens) aur `pos[i + j + 1]` (units) pe girta hai. Dono loops right se left chalao: `mul = d1 × d2 + pos[i + j + 1]`, phir `pos[i + j + 1] = mul % 10` aur `pos[i + j] += mul / 10`. End mein leading zeros skip karo; kuch na bache toh `"0"`.

Time: O(m·n). Space: O(m + n).

```java
class Solution {
    public String multiply(String num1, String num2) {
        int m = num1.length(), n = num2.length();
        int[] pos = new int[m + n];                    // pos[k] has place value 10^(m + n - 1 - k)
        for (int i = m - 1; i >= 0; i--) {
            for (int j = n - 1; j >= 0; j--) {
                int mul = (num1.charAt(i) - '0') * (num2.charAt(j) - '0') + pos[i + j + 1];
                pos[i + j + 1] = mul % 10;             // units digit stays here
                pos[i + j] += mul / 10;                // carry moves one place left
            }
        }
        StringBuilder sb = new StringBuilder();
        for (int d : pos) {
            if (sb.length() == 0 && d == 0) continue;  // skip leading zeros
            sb.append(d);
        }
        return sb.length() == 0 ? "0" : sb.toString(); // "0" * anything
    }
}
```
:::

::: practice string-compression
@hint
Group scan + do pointers. Ek pointer groups padhta hai, doosra compressed output **usi array** mein likhta hai. Writer kabhi reader se aage kyun nahi nikalta?
@approach
`i` se ek group padho: `j` ko tab tak badhao jab tak `chars[j] == chars[i]`. Group ki length `j − i`. `chars[write++] = chars[i]`, aur length 1 se zyada ho toh uske digits (jaise 12 → '1', '2') likho. Phir `i = j`. Safe kyun: length 1 ka group 1 char likhta hai, length k ≥ 2 ka group `1 + digits(k)` ≤ k chars, toh `write` hamesha `i` ke peeche ya barabar rehta hai. Return `write` (nayi length).

Time: O(n). Space: O(1) extra.

```java
class Solution {
    public int compress(char[] chars) {
        int write = 0, i = 0, n = chars.length;
        while (i < n) {
            int j = i;
            while (j < n && chars[j] == chars[i]) j++;   // chars[i..j-1] is one group
            chars[write++] = chars[i];
            if (j - i > 1) {
                for (char d : Integer.toString(j - i).toCharArray()) chars[write++] = d;
            }
            i = j;
        }
        return write;
    }
}
```
:::

::: practice integer-to-roman
@hint
Greedy: har step pe sabse bada symbol lo jo abhi bachi value mein fit ho jaaye. Subtractive forms (IV, IX, XL ...) ko alag symbols maan lo.
@approach
13 values ki descending table banao: 1000 M, 900 CM, 500 D, 400 CD, 100 C, 90 XC, 50 L, 40 XL, 10 X, 9 IX, 5 V, 4 IV, 1 I. Har value ke liye `while (num >= value)` symbol append karo aur value ghatao. Subtractive pairs table mein daal diye toh greedy hamesha sahi standard form deta hai.

Time: O(1) (num ≤ 3999, output 15 chars se kam). Space: O(1).

```java
class Solution {
    private static final int[] VAL = {1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1};
    private static final String[] SYM = {"M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"};

    public String intToRoman(int num) {
        StringBuilder sb = new StringBuilder();
        for (int k = 0; k < VAL.length; k++) {
            while (num >= VAL[k]) {      // take the biggest symbol that still fits
                sb.append(SYM[k]);
                num -= VAL[k];
            }
        }
        return sb.toString();
    }
}
```
:::

::: practice zigzag-conversion
@hint
Har character kisi ek row mein jaata hai, aur row number ek pendulum ki tarah 0 se neeche last row tak jaata hai, phir wapas upar. Sirf ek row ho toh?
@approach
Har row ke liye ek `StringBuilder`. `row = 0`, `step = +1`. Har character ko `rows[row]` mein daalo; row 0 pe ho toh `step = +1`, last row pe ho toh `step = −1`; phir `row += step`. End mein saari rows jod do. Edge case: `numRows == 1` pe row 0 hi top bhi hai aur bottom bhi, step logic -1 pe le jaayega; seedha `s` return karo. Math wala tareeka bhi hai (cycle length `2 × (numRows − 1)`), lekin simulation zyada readable hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public String convert(String s, int numRows) {
        if (numRows == 1 || numRows >= s.length()) return s;   // no zigzag at all
        StringBuilder[] rows = new StringBuilder[numRows];
        for (int r = 0; r < numRows; r++) rows[r] = new StringBuilder();
        int row = 0, step = 1;
        for (int i = 0; i < s.length(); i++) {
            rows[row].append(s.charAt(i));
            if (row == 0) step = 1;                    // bounce off the top row
            else if (row == numRows - 1) step = -1;    // bounce off the bottom row
            row += step;
        }
        StringBuilder out = new StringBuilder(s.length());
        for (StringBuilder r : rows) out.append(r);
        return out.toString();
    }
}
```
:::

::: practice add-strings
@hint
Add Binary wala hi skeleton, bas base 10. Strings ko number mein convert karne ki koshish kyun fail hogi?
@approach
Numbers 10^4 digits tak ho sakte hain, `long` mein nahi aayenge (aur question library conversion mana karta hai). Right se left: `sum = carry + digitA + digitB`, append `sum % 10`, carry `sum / 10`. Loop condition mein `carry > 0` rakho taaki `"9" + "1"` = `"10"` ka aakhri carry na chhoote. End mein reverse.

Time: O(max(m, n)). Space: O(max(m, n)).

```java
class Solution {
    public String addStrings(String num1, String num2) {
        StringBuilder sb = new StringBuilder();
        int i = num1.length() - 1, j = num2.length() - 1, carry = 0;
        while (i >= 0 || j >= 0 || carry > 0) {
            int sum = carry;
            if (i >= 0) sum += num1.charAt(i--) - '0';
            if (j >= 0) sum += num2.charAt(j--) - '0';
            sb.append(sum % 10);
            carry = sum / 10;
        }
        return sb.reverse().toString();
    }
}
```
:::

::: practice count-and-say
@hint
Har term pichhle term ko "bolke padhna" hai: kitni baar, kaunsa digit. Concept section ki kaunsi encoding hai ye?
@approach
Run-length encoding, bas order ulta: pehle count, phir digit. `cur = "1"` se shuru karo aur n − 1 baar group scan chalao: har group ke liye `count` aur `digit` append. Har step pe naya `StringBuilder`; `cur` pe `+=` mat karna. Lengths har step ~1.3 guna badhti hain, n ≤ 30 pe koi dikkat nahi.

Time: O(total length of all terms). Space: O(length of the last term).

```java
class Solution {
    public String countAndSay(int n) {
        String cur = "1";
        for (int step = 1; step < n; step++) {
            StringBuilder next = new StringBuilder();
            int i = 0;
            while (i < cur.length()) {
                int j = i;
                while (j < cur.length() && cur.charAt(j) == cur.charAt(i)) j++;   // one run
                next.append(j - i).append(cur.charAt(i));    // say the count, then the digit
                i = j;
            }
            cur = next.toString();
        }
        return cur;
    }
}
```
:::

::: practice length-of-last-word
@hint
End se shuru karo. Aakhri word tak pahunchne se pehle kis cheez ko skip karna padega?
@approach
`i = n − 1` se peeche chalo. Pehle trailing spaces skip karo, phir non-space characters gino jab tak space ya string ka start na aa jaaye. `split` ki zaroorat nahi, aur poori string scan karne ki bhi nahi: sirf aakhri word aur uske baad ke spaces dekhe jaate hain.

Time: O(n) worst. Space: O(1).

```java
class Solution {
    public int lengthOfLastWord(String s) {
        int i = s.length() - 1, len = 0;
        while (i >= 0 && s.charAt(i) == ' ') i--;     // skip trailing spaces
        while (i >= 0 && s.charAt(i) != ' ') {        // walk back through the last word
            len++;
            i--;
        }
        return len;
    }
}
```
:::

::: practice reverse-words-in-a-string-iii
@hint
Words ka order same rehta hai, sirf har word ke andar letters ulte hone hain. Two Pointers wala reverse har word pe alag se chalao.
@approach
`char[]` lo. Ek `start` rakho; jab bhi space ya array ka end aaye, `[start, i − 1]` ek word hai: use two pointers se in-place reverse karo aur `start = i + 1`. Loop ko `i <= n` tak chalao taaki aakhri word bhi pakda jaaye. End mein `new String(arr)`. Constraints mein words ke beech single space hai.

Time: O(n). Space: O(n) (char array).

```java
class Solution {
    public String reverseWords(String s) {
        char[] a = s.toCharArray();
        int start = 0;
        for (int i = 0; i <= a.length; i++) {
            if (i == a.length || a[i] == ' ') {          // a[start..i-1] is one word
                for (int l = start, r = i - 1; l < r; l++, r--) {
                    char t = a[l];
                    a[l] = a[r];
                    a[r] = t;
                }
                start = i + 1;
            }
        }
        return new String(a);
    }
}
```
:::

::: practice rotate-string
@hint
`s` ko khud ke saath jod do. Ab `s` ke saare rotations kahan dikh rahe hain? Ek length wala check bhi mat bhoolna.
@approach
`s + s` mein `s` ka har rotation ek substring ke roop mein maujood hai (rotation by k = `(s + s)` ka index k se shuru hone wala n-length hissa). Toh answer: lengths barabar hon **aur** `(s + s).contains(goal)`. Length check zaroori hai, warna `goal = "a"` jaisi chhoti string bhi "mil" jaayegi. `contains` naive hai (O(n²) worst), n ≤ 100 pe koi farak nahi; KMP se O(n).

Time: O(n²) worst with `contains`. Space: O(n).

```java
class Solution {
    public boolean rotateString(String s, String goal) {
        return s.length() == goal.length() && (s + s).contains(goal);
    }
}
```
:::

::: practice repeated-substring-pattern
@hint
Agar `s` kisi chhote piece ka repeat hai, toh `s` ko us piece ki length jitna rotate karo toh wapas `s` hi milega. Rotate String wala doubled trick yaad karo, lekin trivial rotations (0 aur n) ko kaise hataoge?
@approach
Trick: `t = s + s`, uska pehla aur aakhri character hata do, aur check karo ki `s` usmein hai ya nahi. Kyun: agar `s` = piece × k (k ≥ 2), toh `s` offset `|piece|` pe milega, jo 1 aur n − 1 ke beech hai. Ulta, agar `s` kisi offset d (0 < d < n) pe mila, toh `s` d-rotation ke baad same hai, matlab `s` ka period `gcd(d, n)` hai, jo n ko divide karta hai: `s` repeat hai. Pehla-aakhri char hatane se offsets 0 aur n wale trivial matches hat jaate hain.

Zyada intuitive alternative: n ke har divisor `len` (≤ n/2) ke liye check karo ki `s[i] == s[i − len]` saare `i ≥ len` ke liye. O(n × divisors) time.

Time: O(n²) worst (naive `contains`), O(n) with KMP. Space: O(n).

```java
class Solution {
    public boolean repeatedSubstringPattern(String s) {
        String doubled = s + s;
        return doubled.substring(1, doubled.length() - 1).contains(s);   // skip the trivial matches at 0 and n
    }
}
```

Divisor wala version:

```java
class Solution {
    public boolean repeatedSubstringPattern(String s) {
        int n = s.length();
        for (int len = n / 2; len >= 1; len--) {
            if (n % len != 0) continue;                    // the piece must tile s exactly
            int i = len;
            while (i < n && s.charAt(i) == s.charAt(i - len)) i++;   // does s have period len?
            if (i == n) return true;
        }
        return false;
    }
}
```
:::

::: practice largest-odd-number-in-string
@hint
Number odd hai ya even, ye uska sirf ek digit decide karta hai. Kaunsa? Aur substring jitna lamba, number utna bada kyun hai yahan?
@approach
Number odd tabhi hai jab uska **aakhri** digit odd ho. Toh right se chalo aur pehla odd digit dhoondo, index `i` pe. Answer `num.substring(0, i + 1)`: ye sabse lamba odd prefix hai, aur leading zeros nahi hain toh lamba matlab bada. Koi odd digit nahi mila toh `""`. Saare substrings banane ki zaroorat nahi, kyunki "largest" hamesha prefix hi hoga.

Time: O(n). Space: O(1) (output ke alawa).

```java
class Solution {
    public String largestOddNumber(String num) {
        for (int i = num.length() - 1; i >= 0; i--) {
            if ((num.charAt(i) - '0') % 2 == 1) return num.substring(0, i + 1);   // longest odd prefix
        }
        return "";
    }
}
```
:::

::: practice maximum-nesting-depth-of-the-parentheses
@hint
Har '(' pe ek level andar, har ')' pe ek level bahar. Sabse gehra level kitna gaya, bas wahi track karna hai.
@approach
Ek `depth` counter: '(' pe `depth++` aur max update, ')' pe `depth--`. Baaki characters (digits, operators) ignore. Input valid parentheses string hai, toh depth kabhi negative nahi hoti. Stack ki zaroorat nahi, kyunki sirf ek hi tarah ka bracket hai aur humein sirf ginti chahiye.

Time: O(n). Space: O(1).

```java
class Solution {
    public int maxDepth(String s) {
        int depth = 0, best = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '(') best = Math.max(best, ++depth);
            else if (c == ')') depth--;
        }
        return best;
    }
}
```
:::

::: practice remove-outermost-parentheses
@hint
Outermost '(' woh hai jo depth ko 0 se 1 karta hai, aur outermost ')' woh jo 1 se 0 karta hai. Baaki sab rakhna hai.
@approach
Depth counter. '(' aaye: agar depth abhi 0 nahi hai toh append karo, phir `depth++`. ')' aaye: pehle `depth--`, phir agar depth 0 nahi hai toh append. Order ka khel samjho: '(' ke liye check increment se **pehle**, ')' ke liye decrement ke **baad**; dono mein condition yahi hai ki ye bracket outermost level pe nahi hai.

Time: O(n). Space: O(n) output ke liye.

```java
class Solution {
    public String removeOuterParentheses(String s) {
        StringBuilder sb = new StringBuilder();
        int depth = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '(') {
                if (depth > 0) sb.append(c);   // not the opening bracket of a primitive
                depth++;
            } else {
                depth--;
                if (depth > 0) sb.append(c);   // not the closing bracket of a primitive
            }
        }
        return sb.toString();
    }
}
```
:::

::: practice sum-of-beauty-of-all-substrings
@hint
n ≤ 500, toh saare O(n²) substrings dekh sakte ho. Bas har substring ke counts shuru se dobara mat nikaalo: start fix karo aur end ko ek-ek karke badhao.
@approach
Har start `i` ke liye ek fresh `freq[26]`. End `j` ko `i` se aage badhao, `freq[s[j]]++` (pichhle substring se O(1) update). Phir 26 counts mein se max aur **non-zero** min nikaalo (jo letter substring mein hai hi nahi, uska 0 min nahi banna chahiye), aur `max − min` total mein jodo. Ye "prefix se incrementally badhao" wahi idea hai jo brute-force subarrays ko O(n³) se O(n²) laata hai.

Time: O(26·n²) ≈ 6.5 × 10^6. Space: O(1).

```java
class Solution {
    public int beautySum(String s) {
        int n = s.length(), total = 0;
        for (int i = 0; i < n; i++) {
            int[] freq = new int[26];
            for (int j = i; j < n; j++) {
                freq[s.charAt(j) - 'a']++;              // extend s[i..j-1] to s[i..j] in O(1)
                int max = 0, min = Integer.MAX_VALUE;
                for (int f : freq) {
                    if (f == 0) continue;               // only letters present in the substring
                    max = Math.max(max, f);
                    min = Math.min(min, f);
                }
                total += max - min;
            }
        }
        return total;
    }
}
```
:::

::: practice compare-version-numbers
@hint
Dono versions ko '.' pe todo aur revision-by-revision integer ki tarah compare karo. Ek version mein kam revisions hon toh missing wale ko kya maanoge? Aur `split` ka argument regex hai.
@approach
`split("\\.")` (sirf `"."` likha toh regex "koi bhi char" ban jaata hai aur khaali array milega). Index 0 se `max(a.length, b.length)` tak chalo; jo revision nahi hai woh 0. `Integer.parseInt` leading zeros ("01" → 1) apne aap sambhal leta hai. Pehla farak milte hi -1 ya 1; sab barabar toh 0. Extra space bachana ho toh do pointers se manual parse: har side se agla number padho (`num * 10 + d`) jab tak '.' na aaye.

Time: O(n + m). Space: O(n + m) split ke liye.

```java
class Solution {
    public int compareVersion(String version1, String version2) {
        String[] a = version1.split("\\."), b = version2.split("\\.");   // "." alone would mean "any char"
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int x = i < a.length ? Integer.parseInt(a[i]) : 0;        // missing revision counts as 0
            int y = i < b.length ? Integer.parseInt(b[i]) : 0;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }
}
```
:::

::: practice greatest-common-divisor-of-strings
@hint
Agar koi string `x` dono strings ko "divide" karti hai (dono `x` ke repeats hain), toh `str1 + str2` aur `str2 + str1` ke baare mein kya sach hoga? Aur sabse lambi `x` ki length numbers ke kis GCD se judi hai?
@approach
Agar dono ek hi base `x` ke repeats hain, toh jodne ka order matter nahi karta: `str1 + str2` aur `str2 + str1` dono `x` ka hi repeat hain, aur barabar lengths ke, toh equal. Ulta bhi sach hai (ek classic lemma): agar `str1 + str2 == str2 + str1`, toh dono kisi common base ke powers hain. Tab sabse lambi divisor string ki length `gcd(len1, len2)` hai, aur woh `str1` ka utna prefix hai. Barabar nahi toh `""`.

Time: O(m + n). Space: O(m + n) concatenations ke liye.

```java
class Solution {
    public String gcdOfStrings(String str1, String str2) {
        if (!(str1 + str2).equals(str2 + str1)) return "";   // no common base string
        return str1.substring(0, gcd(str1.length(), str2.length()));
    }

    private int gcd(int a, int b) {
        return b == 0 ? a : gcd(b, a % b);
    }
}
```
:::

::: practice custom-sort-string
@hint
Poora comparison sort karne ki zaroorat nahi. Counting sort socho: `order` tumhe batata hai ki buckets kis sequence mein khaali karne hain.
@approach
`s` ke har letter ka count `int[26]` mein. Phir `order` ke har character ke liye utni baar use append karo aur count 0 kar do. Jo letters `order` mein nahi the, woh end mein kisi bhi order mein append (question unka order free chhodta hai). Comparator wala sort (`rank[c]` = order mein position) bhi chalega, lekin O(n log n) aur `Character[]` boxing ke saath.

Time: O(|s| + |order|). Space: O(1) extra (output ke alawa).

```java
class Solution {
    public String customSortString(String order, String s) {
        int[] cnt = new int[26];
        for (int i = 0; i < s.length(); i++) cnt[s.charAt(i) - 'a']++;
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < order.length(); i++) {
            char c = order.charAt(i);
            while (cnt[c - 'a'] > 0) {                 // empty this bucket in the given order
                sb.append(c);
                cnt[c - 'a']--;
            }
        }
        for (int c = 0; c < 26; c++) {                 // letters that order does not mention
            while (cnt[c] > 0) {
                sb.append((char) ('a' + c));
                cnt[c]--;
            }
        }
        return sb.toString();
    }
}
```
:::

::: practice text-justification
@hint
Greedy: har line mein jitne words fit ho sakein utne daalo (har do words ke beech kam se kam ek space gin ke). Uske baad sirf spaces baantne ka hisaab hai, aur last line aur single-word line apne alag rules follow karti hain.
@approach
1. Line packing: `i` se shuru karke `j` ko tab tak badhao jab tak `letters + (j + 1 − i) + words[j + 1].length() ≤ maxWidth` (letters = ab tak ke words ki lengths, `(j + 1 − i)` = minimum spaces agar `j + 1` bhi aaye).
2. `gaps = j − i`. Agar ye **last line** hai ya **sirf ek word** hai: words ek-ek space se jodo aur right side spaces se `maxWidth` tak bharo.
3. Warna `spaces = maxWidth − letters`; har gap ko `spaces / gaps`, aur pehle `spaces % gaps` gaps ko ek extra (left wale gaps ko zyada milta hai).
4. `i = j + 1`, agli line.

Time: O(total output) = O(lines × maxWidth). Space: O(maxWidth) per line builder.

```java
class Solution {
    public List<String> fullJustify(String[] words, int maxWidth) {
        List<String> res = new ArrayList<>();
        int i = 0, n = words.length;
        while (i < n) {
            int j = i, letters = words[i].length();          // words[i..j] go on this line
            while (j + 1 < n && letters + (j + 1 - i) + words[j + 1].length() <= maxWidth) {
                j++;
                letters += words[j].length();
            }
            int gaps = j - i;
            StringBuilder line = new StringBuilder(maxWidth);
            if (j == n - 1 || gaps == 0) {                   // last line or a single word: left-justify
                for (int k = i; k <= j; k++) {
                    if (k > i) line.append(' ');
                    line.append(words[k]);
                }
                line.append(" ".repeat(maxWidth - line.length()));
            } else {
                int spaces = maxWidth - letters;
                int each = spaces / gaps, extra = spaces % gaps;   // the leftmost 'extra' gaps get one more
                for (int k = i; k <= j; k++) {
                    line.append(words[k]);
                    if (k < j) line.append(" ".repeat(each + (k - i < extra ? 1 : 0)));
                }
            }
            res.add(line.toString());
            i = j + 1;
        }
        return res;
    }
}
```
:::

::: drill w-str-reverse
@problem
Ek string di hai. Use ulta karke nayi string return karo. `StringBuilder.reverse()` use mat karo, khud do pointers se karo (interview mein yahi poocha jaata hai).

| Input | Output |
|---|---|
| "hello" | "olleh" |
| "Java DSA" | "ASD avaJ" |
| "a" | "a" |
@hint
Java mein `String` immutable hai. Pehle `char[]` mein badlo, phir dono ends se swap karo.
@solution
`s.toCharArray()` se array banao, `l = 0`, `r = n - 1`, swap karte hue andar badho jab tak `l < r`. Phir `new String(arr)`. Trap: loop mein `result = result + s.charAt(i)` karna: har `+` ek nayi String banata hai, poora kaam O(n²) ho jaata hai.

```java run
public class Main {
    static String reverse(String s) {
        char[] arr = s.toCharArray(); // Strings are immutable, so work on a char array
        int l = 0, r = arr.length - 1;
        while (l < r) {
            char tmp = arr[l];
            arr[l++] = arr[r];
            arr[r--] = tmp;
        }
        return new String(arr);
    }

    public static void main(String[] args) {
        System.out.println(reverse("hello"));
        System.out.println(reverse("Java DSA"));
        System.out.println(reverse("a"));
    }
}
```

```output
olleh
ASD avaJ
a
```

Time: O(n). Space: O(n) char array ke liye (String immutable hai, isse bach nahi sakte).
:::

::: drill w-str-count-types
@problem
Ek sentence di hai. Usmein kitne vowels, consonants, digits aur spaces hain, ginke print karo. Vowels a, e, i, o, u hain (capital bhi). Baaki letters consonants. Punctuation jaise `!` ya `,` kisi mein nahi gine jaate.

| Input | Output |
|---|---|
| "Hello World 2025" | Vowels: 3, Consonants: 7, Digits: 4, Spaces: 2 |
| "DSA in Java 21!" | Vowels: 4, Consonants: 5, Digits: 2, Spaces: 3 |
@hint
Har character ko classify karo: pehle letter hai ya nahi (`Character.isLetter`), letter hai toh vowel ya consonant.
@solution
Ek loop, char ko lowercase karo, phir `if-else` chain: letter hai toh `"aeiou".indexOf(c) >= 0` se vowel check, warna consonant; `Character.isDigit` toh digit; `c == ' '` toh space; baaki ignore. Trap: "jo vowel nahi woh consonant" likh dena bina letter check kiye. Tab digits, spaces aur `!` bhi consonant gin jaate hain.

```java run
public class Main {
    static String countTypes(String s) {
        int vowels = 0, consonants = 0, digits = 0, spaces = 0;
        for (char ch : s.toCharArray()) {
            char c = Character.toLowerCase(ch);
            if (Character.isLetter(c)) {
                if ("aeiou".indexOf(c) >= 0) vowels++;
                else consonants++;
            } else if (Character.isDigit(c)) {
                digits++;
            } else if (c == ' ') {
                spaces++;
            } // anything else (punctuation) is not counted
        }
        return "Vowels: " + vowels + ", Consonants: " + consonants + ", Digits: " + digits + ", Spaces: " + spaces;
    }

    public static void main(String[] args) {
        System.out.println(countTypes("Hello World 2025"));
        System.out.println(countTypes("DSA in Java 21!"));
    }
}
```

```output
Vowels: 3, Consonants: 7, Digits: 4, Spaces: 2
Vowels: 4, Consonants: 5, Digits: 2, Spaces: 3
```

Time: O(n). Space: O(1).
:::

::: drill w-str-toggle-case
@problem
Ek string di hai. Har lowercase letter ko uppercase aur har uppercase ko lowercase mein badlo. Digits, spaces aur baaki characters waise ke waise rahenge. Ye char arithmetic se karo.

| Input | Output |
|---|---|
| "Hello World" | "hELLO wORLD" |
| "jAVA 21" | "Java 21" |
@hint
`'a' - 'A'` = 32. Lowercase se uppercase banane ke liye `c - 'a' + 'A'`.
@solution
Har char pe: `'a'..'z'` range mein hai toh `(char) (c - 'a' + 'A')`, `'A'..'Z'` mein hai toh `(char) (c - 'A' + 'a')`, warna same rakho. Result `StringBuilder` mein jodo. Trap: `(char)` cast bhool jaana. `c - 'a' + 'A'` ka type `int` hai, `append` usko number ki tarah likh dega (jaise `72`).

```java run
public class Main {
    static String toggleCase(String s) {
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            if (c >= 'a' && c <= 'z') sb.append((char) (c - 'a' + 'A'));
            else if (c >= 'A' && c <= 'Z') sb.append((char) (c - 'A' + 'a'));
            else sb.append(c); // digits, spaces, symbols stay as they are
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(toggleCase("Hello World"));
        System.out.println(toggleCase("jAVA 21"));
    }
}
```

```output
hELLO wORLD
Java 21
```

Time: O(n). Space: O(n) naye StringBuilder ke liye.
:::

::: drill w-str-palindrome
@problem
Ek string di hai (sirf letters). Batao kya woh palindrome hai, **case ignore karke**: `"Madam"` palindrome hai kyunki `M` aur `m` same maane jaayenge.

| Input | Output |
|---|---|
| "Madam" | true |
| "Level" | true |
| "Java" | false |
@hint
Two pointers wahi purane, bas compare karne se pehle dono characters ko same case mein le aao.
@solution
`l = 0`, `r = n - 1`, har step `Character.toLowerCase(s.charAt(l))` aur `Character.toLowerCase(s.charAt(r))` compare karo. Mismatch toh false. Doosra tareeka: `new StringBuilder(s).reverse().toString().equalsIgnoreCase(s)`, chalta hai lekin O(n) extra space leta hai. Trap: poori string ko pehle `toLowerCase()` karke phir compare karna bhi O(n) extra space hai; char-by-char lowercase sasta hai.

```java run
public class Main {
    static boolean isPalindromeIgnoreCase(String s) {
        int l = 0, r = s.length() - 1;
        while (l < r) {
            if (Character.toLowerCase(s.charAt(l)) != Character.toLowerCase(s.charAt(r))) return false;
            l++;
            r--;
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(isPalindromeIgnoreCase("Madam"));
        System.out.println(isPalindromeIgnoreCase("Level"));
        System.out.println(isPalindromeIgnoreCase("Java"));
    }
}
```

```output
true
true
false
```

Time: O(n). Space: O(1).
:::

::: drill w-str-count-words
@problem
Ek sentence di hai jismein words spaces se alag hain. Spaces ek se zyada bhi ho sakti hain, aur shuru ya end mein bhi. Kitne words hain, print karo.

| Input | Output |
|---|---|
| "  Hello   world  from Java " | 4 |
| "single" | 1 |
| "     " | 0 |
@hint
Ek word wahan shuru hota hai jahan character space nahi hai aur uske pehle wala character space hai (ya woh string ka pehla character hai).
@solution
Ek pass: index `i` pe `s[i] != ' '` aur (`i == 0` ya `s[i-1] == ' '`) ho toh naya word shuru hua, `count++`. Trap: `s.split(" ").length` likhna. Multiple spaces pe beech mein khaali strings aati hain aur count galat aata hai. `s.trim().split("\\s+")` chalta hai, lekin khaali/sirf-spaces string pe `[""]` deta hai, yaani length 1, jabki answer 0 hai.

```java run
public class Main {
    static int countWords(String s) {
        int count = 0;
        for (int i = 0; i < s.length(); i++) {
            boolean startsWord = s.charAt(i) != ' ' && (i == 0 || s.charAt(i - 1) == ' ');
            if (startsWord) count++;
        }
        return count;
    }

    public static void main(String[] args) {
        System.out.println(countWords("  Hello   world  from Java "));
        System.out.println(countWords("single"));
        System.out.println(countWords("     "));
    }
}
```

```output
4
1
0
```

Time: O(n). Space: O(1).
:::

::: drill w-str-longest-word
@problem
Ek sentence di hai (kam se kam ek word, words spaces se alag). Sabse lamba word aur uski length print karo. Agar do words barabar lambe hon toh jo **pehle** aaya woh.

| Input | Output |
|---|---|
| "I love dynamic programming" | programming 11 |
| "the quick brown fox" | quick 5 |
| "Java" | Java 4 |
@hint
Sentence ko words mein todo aur ek "best so far" rakho. Tie pe update na ho, iske liye comparison strict rakho.
@solution
`s.trim().split("\\s+")` se words lo (`\\s+` ek ya zyada spaces ko ek separator maanta hai). `best` ko pehle word se shuru karo, aur sirf tab badlo jab `w.length() > best.length()`. Trap: `>=` likhna. Tab tie pe baad wala word jeet jaata hai ("brown" aata, "quick" nahi).

```java run
public class Main {
    static String longestWord(String s) {
        String[] words = s.trim().split("\\s+");
        String best = words[0];
        for (String w : words) {
            if (w.length() > best.length()) best = w; // strict > keeps the first one on ties
        }
        return best;
    }

    public static void main(String[] args) {
        String[] tests = {"I love dynamic programming", "the quick brown fox", "Java"};
        for (String t : tests) {
            String w = longestWord(t);
            System.out.println(w + " " + w.length());
        }
    }
}
```

```output
programming 11
quick 5
Java 4
```

Time: O(n). Space: O(n) words array ke liye.
:::

::: drill w-str-char-frequency-ordered
@problem
Ek lowercase string di hai. Har alag character aur uski frequency print karo, us order mein jismein character string mein **pehli baar** aaya. Format: `char` ke turant baad count, pairs space se alag.

| Input | Output |
|---|---|
| "programming" | p1 r2 o1 g2 a1 m2 i1 n1 |
| "aabbcab" | a3 b3 c1 |
@hint
Pehle `int[26]` mein saare counts gino. Doosre pass mein string ko phir se left se padho aur har character ko sirf pehli baar print karo.
@solution
Pass 1: `freq[c - 'a']++`. Pass 2: string left se padho; agar `printed[c]` false hai toh `c` + `freq` likho aur `printed[c] = true`. Isse order apne aap "first appearance" wala ban jaata hai. `LinkedHashMap` bhi same kaam karta hai (insertion order yaad rakhta hai). Trap: plain `HashMap` pe iterate karke print karna. Uska order guaranteed nahi hai, output kabhi bhi badal sakta hai.

```java run
public class Main {
    static String frequenciesInOrder(String s) {
        int[] freq = new int[26];
        for (char c : s.toCharArray()) freq[c - 'a']++;
        boolean[] printed = new boolean[26];
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            if (printed[c - 'a']) continue; // already printed at its first appearance
            printed[c - 'a'] = true;
            if (sb.length() > 0) sb.append(' ');
            sb.append(c).append(freq[c - 'a']);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(frequenciesInOrder("programming"));
        System.out.println(frequenciesInOrder("aabbcab"));
    }
}
```

```output
p1 r2 o1 g2 a1 m2 i1 n1
a3 b3 c1
```

Time: O(n), do passes. Space: O(1), do fixed size-26 arrays (output string alag).
:::

::: drill w-str-anagram-sort
@problem
Do lowercase strings di hain. Batao kya woh ek doosre ke anagram hain, yaani same characters same count mein, bas order alag. Ye **sorting** se karo.

| Input | Output |
|---|---|
| "listen", "silent" | true |
| "rat", "car" | false |
| "ab", "abc" | false |
@hint
Dono strings ke characters ko sort karo. Anagram hain toh sorted form ekdum same hogi.
@solution
Pehle length check: alag hai toh seedha false. Phir dono ko `char[]` banao, `Arrays.sort`, aur `Arrays.equals` se compare. Ye O(n log n) hai; frequency count (`int[26]`) wala tareeka O(n) hai, woh Arrays & Hashing mein Valid Anagram mein dekha. Trap: `a.equals(b)` sorted arrays pe karna. Arrays pe `equals` reference compare karta hai, content nahi; `Arrays.equals` chahiye.

```java run
import java.util.*;

public class Main {
    static boolean isAnagram(String a, String b) {
        if (a.length() != b.length()) return false;
        char[] x = a.toCharArray();
        char[] y = b.toCharArray();
        Arrays.sort(x);
        Arrays.sort(y);
        return Arrays.equals(x, y); // compares contents, not references
    }

    public static void main(String[] args) {
        System.out.println(isAnagram("listen", "silent"));
        System.out.println(isAnagram("rat", "car"));
        System.out.println(isAnagram("ab", "abc"));
    }
}
```

```output
true
false
false
```

Time: O(n log n) sorting. Space: O(n) do char arrays.
:::

::: drill w-str-remove-duplicate-chars
@problem
Ek lowercase string di hai. Har character ki sirf **pehli** occurrence rakho, baad wali copies hata do. Bache characters ka order same rehna chahiye.

| Input | Output |
|---|---|
| "programming" | "progamin" |
| "banana" | "ban" |
| "abc" | "abc" |
@hint
Ek `boolean[26] seen` rakho. Character pehli baar dikhe toh result mein jodo aur mark karo.
@solution
Left se chalo; `seen[c - 'a']` false hai toh `c` ko `StringBuilder` mein append karo aur `seen` true karo, warna skip. Order apne aap maintain hota hai kyunki hum left se chal rahe hain. Trap: `HashSet<Character>` mein daal ke set se string banana. Set order nahi rakhta, output `"progamin"` ki jagah kuch aur aa sakta hai.

```java run
public class Main {
    static String removeDuplicates(String s) {
        boolean[] seen = new boolean[26];
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            if (!seen[c - 'a']) {
                seen[c - 'a'] = true;
                sb.append(c); // first occurrence: keep it
            }
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(removeDuplicates("programming"));
        System.out.println(removeDuplicates("banana"));
        System.out.println(removeDuplicates("abc"));
    }
}
```

```output
progamin
ban
abc
```

Time: O(n). Space: O(1) extra (fixed 26 booleans), output alag.
:::

::: tutorial c-bpe-merges
#### Problem (apne words mein)
Byte-pair encoding (BPE) tokenizer ki training implement karo. Input: ek chhota corpus (word → kitni baar aaya) aur `k`. Har word ko characters mein todo aur end pe `_` marker lagao. Phir `k` baar: saare words mein **adjacent pairs** gino (word ki frequency se weighted), sabse frequent pair ko ek naye symbol mein merge karo (tie pe pair jo lexicographically chhota hai, pehle left symbol, phir right), aur har word mein us pair ki saari non-overlapping occurrences left se right replace karo. Output: merges ki ordered list. Phir ek naye word ko encode karo: characters + `_`, aur merges **usi order mein** apply karo.

Example: corpus `low ×5, lower ×2, newest ×6, widest ×3`, k = 8 → merges `e+s, es+t, est+_, l+o, lo+w, e+w, ew+est_, n+ewest_`. Encode: `lowest` → `[low, est_]`, `slow` → `[s, low, _]`.

#### Brute force
Har round mein saare words ke saare pairs dobara gino (HashMap), max nikaalo, phir har word pe merge apply karo. Ek round O(N), jahan N = corpus ke total symbols (distinct words, frequency se nahi), toh k merges O(k · N). Real tokenizer training mein k = 1 lakh merges aur corpus crores words ka: har round poora corpus dobara ginna hi bottleneck hai. Aur dekho: ek merge `(e, s)` sirf un words ko badalta hai jinmein `e s` tha; `low` ke pairs kabhi nahi badle, phir bhi har round gine gaye.

#### Optimal intuition
Pattern: **incremental counts + inverted index + max-heap with lazy deletion**.

- `counts`: pair → count, rounds ke beech **rakhe raho**, dobara mat banao.
- `where`: pair → un words ke ids jinmein ye pair hai (inverted index). Merge `(a, b)` pe sirf `where[(a,b)]` wale words chhuo: har aise word ke purane pairs `counts` se ghatao (× freq), merge lagao, naye pairs jodo (× freq), aur naye pairs ke liye `where` update karo.
- Max kaise nikale? Har round poora `counts` scan karna phir O(distinct pairs) hai. Isliye max-heap of `(count, pair)`, order: count desc, phir pair asc (wahi tie-break). Jab kisi pair ka count badle, ek **naya** entry daalo; purana entry heap mein pada rehne do. Pop pe check karo: entry ka count `counts` ke current count se match nahi karta toh woh **stale** hai, phenko aur agla pop karo. Yahi **lazy deletion** hai (heap se beech ka element O(log n) mein nahi hata sakte, toh hatate hi nahi).

`where` bhi lazy hai: merge ke baad word mein pair nahi bacha, toh bhi id set mein reh sakta hai. Isliye merge lagane ke baad check karo ki word sach mein badla; nahi badla toh skip.

Encoding: aakhri word pe merges ko learned order mein replay karo, jaise [aie-01](#/topic/aie-01) ka toy tokenizer karta hai. Merge order hi tokenizer hai: order badla toh same word ke tokens badal jaate hain.

**Ye kahan dikhta hai:** LLM tokenizers yahi algorithm (byte-level version) use karte hain. Tokens kya hain, byte-level BPE kyun, aur token count cost ko kaise badalta hai, woh [aie-01](#/topic/aie-01) mein hai; yahan sirf DSA angle hai: training ko tez kaise karein.

#### Dry run
Words: `l o w _` ×5, `l o w e r _` ×2, `n e w e s t _` ×6, `w i d e s t _` ×3.

Shuru ke counts (frequency se weighted):

| Pair | Count | Pair | Count |
|---|---|---|---|
| e s | 6 + 3 = 9 | w e | 2 + 6 = 8 |
| s t | 9 | l o, o w | 7 each |
| t _ | 9 | n e, e w | 6 each |
| w _ | 5 | w i, i d, d e | 3 each |
| e r, r _ | 2 each | | |

| Round | Max (tie-break) | Kaunse words chhue | Kya badla |
|---|---|---|---|
| 1 | `e s`, `s t`, `t _` sab 9; `e s` sabse chhota | newest, widest | `e s` → 0, `s t` → 0, `d e` → 0, `w e` 8 → 2, naye `w es` 6, `es t` 9, `d es` 3 |
| 2 | `es t` 9 vs `t _` 9; "es" < "t" | newest, widest | `est _` 9 |
| 3 | `est _` 9 | newest, widest | `w est_` 6, `d est_` 3 |
| 4 | `l o` 7 vs `o w` 7 | low, lower | `lo w` 7 |
| 5 | `lo w` 7 | low, lower | `low _` 5, `low e` 2 |
| 6 | `e w`, `n e`, `w est_` sab 6; `e w` sabse chhota | newest | `n ew` 6, `ew est_` 6 |
| 7 | `ew est_` 6 vs `n ew` 6; "ew" < "n" | newest | `n ewest_` 6 |
| 8 | `n ewest_` 6 | newest | newest ab ek symbol |

Dekho round 1 mein `low` aur `lower` ko haath bhi nahi lagaya: brute force unke pairs bhi dobara ginta. Encode `lowest`: `l o w e s t _` → round 1–3 ke merges `l o w est_` banate hain, round 4–5 `low est_`. Baaki merges match nahi hote → `[low, est_]`.

#### Java code
```java run
import java.util.*;

public class Main {
    // An adjacent symbol pair. Natural order (left, then right) is the tie-break among equal counts.
    record Pair(String a, String b) implements Comparable<Pair> {
        public int compareTo(Pair o) {
            int c = a.compareTo(o.a);
            return c != 0 ? c : b.compareTo(o.b);
        }
        public String toString() { return a + " + " + b; }
    }

    static long pairUpdates = 0;   // how many pair-count changes each method makes (the work we want to cut)

    static List<String> split(String word) {
        List<String> s = new ArrayList<>();
        for (char c : word.toCharArray()) s.add(String.valueOf(c));
        s.add("_");                                            // end-of-word marker, as in aie-01
        return s;
    }

    // Replace every non-overlapping (a, b) with "ab", left to right.
    static List<String> applyMerge(List<String> s, Pair p) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < s.size(); i++) {
            if (i + 1 < s.size() && s.get(i).equals(p.a()) && s.get(i + 1).equals(p.b())) { out.add(p.a() + p.b()); i++; }
            else out.add(s.get(i));
        }
        return out;
    }

    // Brute force: every round recounts every pair of every word.
    static List<Pair> trainBrute(Map<String, Integer> corpus, int k) {
        List<List<String>> words = new ArrayList<>();
        List<Integer> freq = new ArrayList<>();
        corpus.forEach((w, f) -> { words.add(split(w)); freq.add(f); });
        List<Pair> merges = new ArrayList<>();
        for (int round = 0; round < k; round++) {
            Map<Pair, Integer> counts = new HashMap<>();
            for (int w = 0; w < words.size(); w++) {
                List<String> s = words.get(w);
                for (int i = 0; i + 1 < s.size(); i++) {
                    counts.merge(new Pair(s.get(i), s.get(i + 1)), freq.get(w), Integer::sum);
                    pairUpdates++;
                }
            }
            Pair best = null;
            for (var e : counts.entrySet()) {
                Pair p = e.getKey();
                int c = e.getValue();
                if (best == null || c > counts.get(best) || (c == counts.get(best) && p.compareTo(best) < 0)) best = p;
            }
            if (best == null) break;                           // every word is a single symbol
            merges.add(best);
            for (int w = 0; w < words.size(); w++) words.set(w, applyMerge(words.get(w), best));
        }
        return merges;
    }

    // Better: keep pair counts across rounds, plus pair -> words that contain it, plus a max-heap
    // with lazy deletion. A merge only touches the words that contain the merged pair.
    static List<Pair> trainIncremental(Map<String, Integer> corpus, int k) {
        List<List<String>> words = new ArrayList<>();
        List<Integer> freq = new ArrayList<>();
        corpus.forEach((w, f) -> { words.add(split(w)); freq.add(f); });
        Map<Pair, Integer> counts = new HashMap<>();
        Map<Pair, Set<Integer>> where = new HashMap<>();
        // heap entry = {count snapshot, pair}: highest count first, then the smaller pair
        PriorityQueue<Map.Entry<Integer, Pair>> heap = new PriorityQueue<>((x, y) ->
                !x.getKey().equals(y.getKey()) ? Integer.compare(y.getKey(), x.getKey()) : x.getValue().compareTo(y.getValue()));

        for (int w = 0; w < words.size(); w++) addPairs(w, words.get(w), freq.get(w), +1, counts, where, null);
        counts.forEach((p, c) -> heap.offer(Map.entry(c, p)));

        List<Pair> merges = new ArrayList<>();
        while (merges.size() < k && !heap.isEmpty()) {
            Map.Entry<Integer, Pair> top = heap.poll();
            Pair best = top.getValue();
            if (!top.getKey().equals(counts.getOrDefault(best, 0)) || top.getKey() == 0) continue;   // stale entry
            merges.add(best);
            Set<Pair> changed = new HashSet<>();
            for (int w : new ArrayList<>(where.get(best))) {
                List<String> before = words.get(w);
                List<String> after = applyMerge(before, best);
                if (after.size() == before.size()) continue;   // stale index entry: the pair is gone from this word
                addPairs(w, before, freq.get(w), -1, counts, where, changed);   // take the old pairs out
                addPairs(w, after, freq.get(w), +1, counts, where, changed);    // put the new pairs in
                words.set(w, after);
            }
            for (Pair p : changed) {
                int c = counts.getOrDefault(p, 0);
                if (c > 0) heap.offer(Map.entry(c, p));       // one fresh entry per changed pair
            }
        }
        return merges;
    }

    static void addPairs(int w, List<String> s, int f, int sign, Map<Pair, Integer> counts,
                         Map<Pair, Set<Integer>> where, Set<Pair> changed) {
        for (int i = 0; i + 1 < s.size(); i++) {
            Pair p = new Pair(s.get(i), s.get(i + 1));
            counts.merge(p, sign * f, Integer::sum);
            if (sign > 0) where.computeIfAbsent(p, x -> new HashSet<>()).add(w);
            if (changed != null) changed.add(p);
            pairUpdates++;
        }
    }

    // Encoding = replay the learned merges in the order they were learned.
    static List<String> encode(String word, List<Pair> merges) {
        List<String> s = split(word);
        for (Pair p : merges) s = applyMerge(s, p);
        return s;
    }

    public static void main(String[] args) {
        Map<String, Integer> corpus = new LinkedHashMap<>();
        corpus.put("low", 5);
        corpus.put("lower", 2);
        corpus.put("newest", 6);
        corpus.put("widest", 3);
        int k = 8;

        pairUpdates = 0;
        List<Pair> brute = trainBrute(corpus, k);
        long bruteWork = pairUpdates;
        pairUpdates = 0;
        List<Pair> fast = trainIncremental(corpus, k);
        long fastWork = pairUpdates;

        for (int i = 0; i < fast.size(); i++) System.out.println("merge " + (i + 1) + ": " + fast.get(i));
        System.out.println("same merges: " + brute.equals(fast));
        System.out.println("pair-count updates: brute " + bruteWork + ", incremental " + fastWork);
        for (String w : new String[]{"lowest", "newer", "wider", "slow"}) System.out.println(w + " -> " + encode(w, fast));

        // A bigger corpus: 2,000 pseudo-random words (fixed seed), 200 merges.
        Random rnd = new Random(42);
        Map<String, Integer> big = new LinkedHashMap<>();
        String letters = "abcdeilnorstu";
        for (int i = 0; i < 2000; i++) {
            StringBuilder sb = new StringBuilder();
            int len = 3 + rnd.nextInt(6);
            for (int j = 0; j < len; j++) sb.append(letters.charAt(rnd.nextInt(letters.length())));
            big.merge(sb.toString(), 1 + rnd.nextInt(5), Integer::sum);
        }
        pairUpdates = 0;
        List<Pair> b2 = trainBrute(big, 200);
        long w1 = pairUpdates;
        pairUpdates = 0;
        List<Pair> f2 = trainIncremental(big, 200);
        long w2 = pairUpdates;
        System.out.println("big corpus: " + big.size() + " words, same 200 merges: " + b2.equals(f2)
                + ", pair-count updates: brute " + w1 + ", incremental " + w2);
    }
}
```

```output
merge 1: e + s
merge 2: es + t
merge 3: est + _
merge 4: l + o
merge 5: lo + w
merge 6: e + w
merge 7: ew + est_
merge 8: n + ewest_
same merges: true
pair-count updates: brute 107, incremental 107
lowest -> [low, est_]
newer -> [n, ew, e, r, _]
wider -> [w, i, d, e, r, _]
slow -> [s, low, _]
big corpus: 1983 words, same 200 merges: true, pair-count updates: brute 1309196, incremental 60848
```

Output padho:
- Dono methods ke merges same (`same merges: true`), aur dry run table se match. Chhote corpus pe dono ka kaam barabar (107 pair updates), kyunki har merge lagbhag aadhe corpus ko chhoota hai aur incremental method har chhue word ke pairs do baar (ghatao + jodo) ginta hai.
- Bade corpus (1,983 distinct words, 200 merges) pe farak dikhta hai: brute force 13 lakh pair updates, incremental ~61 hazaar, kyunki har merge sirf thode words ko chhoota hai. Corpus jitna bada, farak utna zyada.
- `newer` → `[n, ew, e, r, _]`: `newest_` poora merge hua tha par `newer` mein `est_` nahi hai, toh sirf `e w` wala merge laga. `wider` ke kisi pair ka merge nahi, toh 6 single characters. `slow` corpus mein nahi tha, phir bhi known piece `low` mil gaya: subword ka fayda.

#### Complexity
N = total symbols in distinct words, k = merges. Brute force: O(k · N) time. Incremental: shuru mein O(N) counting; har merge ka kaam = (chhue gaye words ki lengths) + (badle pairs × log H) heap ke liye, H = heap size. Worst case (ek pair har word mein ho) ye bhi O(N) per merge, par real corpus mein zyada merges rare pairs ke hote hain jo kuch hi words mein hain, toh practically bahut kam. Space: O(N) counts + index + heap (stale entries samet). Encoding ek word ki: O(k · L) replay se (L = word length); real tokenizers merge → rank ka map rakhte hain aur word ke andar baar-baar sabse kam rank wala pair merge karte hain, taaki saare k merges scan na karne padein.

#### Common mistakes
- Tie-break na likhna. HashMap ki iteration order pe "pehla max" chuna toh merges JVM ya input order ke hisaab se badal sakte hain, aur tokenizer reproducible nahi rehta.
- Pairs ko word frequency se weight na karna: `newest ×6` ka `e s` 6 ginna hai, 1 nahi.
- Encoding mein merges kisi aur order mein lagana (jaise "sabse lamba token pehle" ya alphabetical). BPE ka encoding learned order (rank) se hi hota hai.
- Lazy heap mein stale check bhoolna: purane bade count wala entry pop hua aur use valid maan liya, toh galat pair merge ho jaata hai. Pop pe hamesha `entry.count == counts.get(pair)` check karo.
- End-of-word marker bhoolna: tab `low` word aur `lower` ke andar ka `low` ek hi token ban jaate hain, aur decode pe word boundaries kho jaati hain.
:::
