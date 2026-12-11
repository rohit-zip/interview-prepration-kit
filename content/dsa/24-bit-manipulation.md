# Bit Manipulation

Har `int` asal mein 32 switches ki ek line hai, har switch 0 ya 1. Bit manipulation matlab in switches ko seedha chhoona. Interview mein ye topic chhota hai lekin tricky: code 5 lines ka hota hai, aur poora game ek observation ka hota hai ("XOR mein pairs cancel ho jaate hain"). Woh pakad liya toh O(n) time, O(1) space wala answer nikalta hai, jo HashMap wale answer se ek level upar hai.

Is topic ke 15 questions sirf paanch tricks pe chalte hain:

1. **XOR**: pairs cancel ho jaate hain, aur `x ^ y` batata hai ki kaun se bits alag hain.
2. **`n & (n - 1)`**: sabse neeche wala set bit hata do.
3. **`n & -n`**: sirf sabse neeche wala set bit rakho.
4. **Per-bit counting**: 32 bit positions ko alag alag socho.
5. **Bitmask**: ek `int` ko chhote set ki tarah use karo.

Question padhte hi poochho: **"Har element do/teen baar wali ginti hai, 'kitne bits set/alag' hai, ya chhota set of items?"** Pehla → XOR ya per-bit count, doosra → popcount tricks, teesra → bitmask.

## Java ka `int` andar se: binary aur two's complement

Java ka `int` 32 bits ka **signed** number hai. Bits ko right se number karte hain: bit 0 sabse chhota (value 1), bit 1 (value 2), aise hi bit 30 (value 2^30) tak. Bit 31 khaas hai: woh **sign bit** hai, aur uska weight +2^31 nahi, **−2^31** hai. Isi system ko **two's complement** kehte hain.

Neeche 8-bit view hai (yahan sign bit ka weight −128). Java ke int mein upar ke 24 bits isi pattern se bhare hote hain: positive mein 0, negative mein 1.

| Value | Bits (8-bit view) | Note |
|---|---|---|
| 5 | `0000 0101` | 4 + 1 |
| −5 | `1111 1011` | −128 + 123 |
| −1 | `1111 1111` | saare bits 1 |
| `Integer.MAX_VALUE` | `0111 1111 ... 1111` | 2^31 − 1 |
| `Integer.MIN_VALUE` | `1000 0000 ... 0000` | −2^31, sirf sign bit |

Negative banane ka rule: **saare bits flip karo, phir 1 jodo**, yaani `-x == ~x + 1`. Isko palat do toh ek line milti hai jo yaad rakhni hai: **`~x == -x - 1`**. Matlab `~5 = -6`, `~0 = -1`, `~(-1) = 0`. Fayda: signed addition bit level pe bas normal addition hai; `5 + (-5)` ka aakhri carry bit 31 ke baahar gir jaata hai aur 0 bachta hai.

Range ek taraf jhuki hui hai: −2^31 se 2^31 − 1. Isliye **`Integer.MIN_VALUE` ka koi positive counterpart nahi**: `-Integer.MIN_VALUE` aur `Math.abs(Integer.MIN_VALUE)` dono overflow hoke −2147483648 hi lautate hain. Hidden tests mein ye corner case aksar hota hai.

::: tip
Debug karte waqt bits dekhne hon toh `Integer.toBinaryString(x)` (leading zeros nahi aate). Fixed 32 width: `String.format("%32s", Integer.toBinaryString(x)).replace(' ', '0')`.
:::

## Operators: & | ^ ~ << >> >>>

Neeche ke examples mein a = 12 (`1100`) aur b = 10 (`1010`):

| Operator | Naam | Rule (har bit pe) | Example | Result |
|---|---|---|---|---|
| `&` | AND | dono 1 → 1 | `12 & 10` | `1000` = 8 |
| `\|` | OR | koi ek bhi 1 → 1 | `12 \| 10` | `1110` = 14 |
| `^` | XOR | alag → 1, same → 0 | `12 ^ 10` | `0110` = 6 |
| `~` | NOT | har bit flip | `~12` | −13 |
| `<<` | left shift | bits left khiskao, right mein 0 bharo | `12 << 2` | 48 (= 12 · 4) |
| `>>` | arithmetic right shift | right khiskao, left mein **sign bit** bharo | `12 >> 2`, `-12 >> 2` | 3, −3 |
| `>>>` | logical right shift | right khiskao, left mein **hamesha 0** | `-12 >>> 28` | 15 |

Teen kaam ki baatein:

- `x << k` = x · 2^k (jab tak overflow na ho), aur `x >> k` = **floor**(x / 2^k), truncation nahi. `-7 >> 1 = -4`, lekin `-7 / 2 = -3`. Positive numbers pe dono same hain.
- **`>>` aur `>>>` sirf negative numbers pe alag hain.** `>>` sign bachata hai: `-16 >> 2 = -4`. `>>>` upar se 0 bharta hai: `-16 >>> 2 = 1073741820`. Number ko "32 bits ka pattern" maan rahe ho (reverse bits, unsigned input) toh `>>>`; signed number ko 2^k se divide kar rahe ho toh `>>`.
- Java shift distance ke sirf neeche ke 5 bits dekhta hai (long mein 6): `1 << 32` = 1, `1 << 33` = 2. Koi error nahi, bas chupchaap galat answer.

XOR ko do tarah yaad rakho: **"bina carry ka jod"** (1 + 1 = 0) aur **"kya ye do bits alag hain?"**.

## Ek bit pe kaam: check, set, clear, toggle

Har trick mein ek **mask** `1 << k` banta hai: sirf bit k pe 1, baaki sab 0. Phir operator decide karta hai ki us bit ke saath kya hoga.

```java
class BitOps {
    static boolean isSet(int n, int k) { return ((n >> k) & 1) == 1; }   // or (n & (1 << k)) != 0
    static int set(int n, int k)       { return n | (1 << k); }           // force bit k to 1
    static int clear(int n, int k)     { return n & ~(1 << k); }          // force bit k to 0
    static int toggle(int n, int k)    { return n ^ (1 << k); }           // flip bit k
    static int lowMask(int k)          { return (1 << k) - 1; }           // lowest k bits set, 0 <= k <= 31
}
```

n = 10 (`1010`) pe:

- Bit 1 set hai? `(10 >> 1) & 1` = `101 & 1` = 1 → haan.
- Bit 2 set karo: `1010 | 0100` = `1110` = 14.
- Bit 3 clear karo: `1010 & 0111` = `0010` = 2. (`~(1 << 3)` mein bit 3 chhod ke sab 1 hain.)
- Bit 0 toggle karo: `1010 ^ 0001` = `1011` = 11.

::: warn
`(n & (1 << k)) == 1` galat check hai: result ya toh 0 hota hai ya `1 << k`, aur 1 sirf k = 0 pe. `> 0` bhi galat hai: bit 31 pe `n & (1 << 31)` negative aata hai. Hamesha `!= 0` likho, ya `((n >> k) & 1) == 1`.
:::

## `n & (n - 1)`: sabse neeche wala set bit gayab

Ye bit manipulation ki sabse kaam ki line hai. Pehle dekho ki 1 ghataane se bits ka kya hota hai, n = 88 pe:

```text
n          0101 1000    (88)
n - 1      0101 0111    (87)   lowest 1 -> 0, zeros below it -> 1, everything above unchanged
n & (n-1)  0101 0000    (80)   lowest set bit is gone
```

1 ghataane pe borrow sabse neeche wale 1 tak jaata hai: woh 1 → 0, uske neeche ke saare 0 → 1, upar kuch nahi badalta. Ab AND karo: upar ke bits same (bach gaye), us position pe `1 & 0 = 0`, neeche `0 & 1 = 0`. Net effect: **sirf sabse neeche wala set bit hat gaya.**

Do seedhe use:

- **Power of two?** Usmein exactly ek bit set hota hai; use hatao aur 0 bache: `n > 0 && (n & (n - 1)) == 0`. `n > 0` zaroori hai, kyunki 0 aur `MIN_VALUE` (`MIN_VALUE & MAX_VALUE = 0`) pe bhi expression 0 deta hai.
- **Set bits ginna (Brian Kernighan):** `while (n != 0) { n &= n - 1; count++; }`. Loop utni hi baar chalta hai jitne bits set hain, aur negative n pe bhi max 32 rounds. Walkthrough tutorial mein hai.

## `n & -n`: sirf sabse neeche wala set bit

Ab ulta kaam: baaki sab hatao, sirf lowest set bit rakho. `-n = ~n + 1` yaad karo:

```text
n          0101 1000    (88)
~n         1010 0111
-n = ~n+1  1010 1000    the +1 ripples through the trailing ones and stops at n's lowest set bit
n & -n     0000 1000    (8)
```

`~n` mein n ke trailing zeros 1 ban gaye; +1 un sab ko phir 0 kar deta hai aur n ke lowest set bit wali position pe ruk jaata hai, jahan ab 1 hai. Us position ke upar `-n` aur `n` ek doosre ke ulte hain (AND = 0), aur neeche dono 0 hain. Bacha sirf woh ek bit. Java mein yahi `Integer.lowestOneBit(n)` hai.

Kahan kaam aata hai: Single Number III mein "koi ek bit jahan do numbers alag hain" pakadne ke liye (neeche dekho), aur Fenwick tree ke `i += i & -i` mein ([Advanced](#/topic/dsa-26)).

## XOR: pairs cancel ho jaate hain

XOR ke chaar rules, jinpe aadha topic chalta hai:

| Rule | Matlab |
|---|---|
| `a ^ a = 0` | koi bhi value khud ko cancel karti hai |
| `a ^ 0 = a` | 0 se XOR karne pe kuch nahi badalta |
| `a ^ b = b ^ a`, `(a ^ b) ^ c = a ^ (b ^ c)` | order aur grouping matter nahi karte |
| `a ^ b = c` ⇒ `a = b ^ c` | XOR apna inverse khud hai |

Pehle teen milao toh **"pairs cancel"** idea milta hai: list ko kisi bhi order mein XOR karo; do baar aane wali values `x ^ x = 0` ban ke gayab, bachti hai bas woh jo odd baar aayi. `3 ^ 5 ^ 3 ^ 7 ^ 5` = `(3 ^ 3) ^ (5 ^ 5) ^ 7` = 7. Na HashMap, na sort: O(n) time, O(1) space. Single Number aur Find the Difference yahi hain.

Chautha rule "decode" wale questions kholta hai: `encoded[i] = arr[i] ^ arr[i + 1]` aur `arr[i]` pata hai, toh `arr[i + 1] = arr[i] ^ encoded[i]`. Aur `x ^ y` mein 1 wahi hain jahan x aur y alag hain, toh **kitne bits alag = `Integer.bitCount(x ^ y)`**: Hamming Distance aur Minimum Bit Flips ek line ke sawaal hain.

### Temp ke bina swap (aur kyun nahi karna chahiye)

```java nocheck
a ^= b;   // a = a ^ b
b ^= a;   // b = b ^ (a ^ b) = original a
a ^= b;   // a = (a ^ b) ^ original a = original b
```

a = 5 (`101`), b = 3 (`011`): a = `110`, b = `011 ^ 110` = `101`, a = `110 ^ 101` = `011`. Swap ho gaya. Trivia ki tarah poocha jaata hai, lekin production mein mat likhna. (1) Dono ek hi jagah hon (`arr[i]` aur `arr[j]` with `i == j`) toh pehli line hi value ko 0 kar deti hai, hamesha ke liye. (2) Fast bhi nahi: JIT temp ko register mein rakhta hai, jabki XOR ke teen steps ek doosre ka wait karte hain. (3) Padhne wala ruk ke sochega. Temp variable likho.

## Counting bits: ek number, aur 0 se n tak sab

0 se n tak **har** number ke set bits chahiye toh har ek pe alag loop O(n log n) hai. Better: chhote numbers ke answers reuse karo, DP ki tarah. `i >> 1` = i bina aakhri bit ke; woh chhota hai toh uska answer pehle se pata hai, aur jo bit hataya woh `i & 1` tha:

```text
bits[i] = bits[i >> 1] + (i & 1)
```

13 = `1101`: `13 >> 1` = 6 = `110` (2 bits), `13 & 1` = 1, toh bits[13] = 3. Brackets zaroori hain (pitfalls dekho); dry run tutorial mein.

## Per-bit counting: har bit position ko alag socho

`&`, `|`, `^` mein har bit position independent hai: result ka bit 5 sirf inputs ke bit 5 pe depend karta hai. Toh poore number ke level pe kuch na sujhe toh **32 positions alag socho**: har position pe gino kitne numbers mein ye bit set hai. Kul O(32 · n).

**Har element teen baar, ek akela (Single Number II).** XOR fail hai: `x ^ x ^ x = x`. Per-bit dekho: kisi bit pe teen-teen baar wale numbers ka count 3 ka multiple hai, aur akela number us bit pe 1 hai toh count `3k + 1`. Toh **`count % 3`** hi answer ka woh bit hai. `[2, 2, 3, 2]` pe: bit 0 ka count 1 (sirf 3 mein) → 1; bit 1 ka count 4 → 4 % 3 = 1. Answer `11` = 3. Bit 31 bhi isi tarah set hota hai, toh negative answer apne aap sahi aata hai.

**Saare pairs ka Hamming distance (Total Hamming Distance).** Har pair pe `bitCount(x ^ y)` O(n²) hai. Per-bit socho: kisi bit pe c numbers mein 1 hai aur `n − c` mein 0, toh us bit pe alag hone wale pairs = `c · (n − c)`. Sab bits ka sum = answer. `[1, 3, 5]` (`001, 011, 101`): bit 0 pe c = 3 → 0; bit 1 pe c = 1 → 1 · 2 = 2; bit 2 pe c = 1 → 2. Total 4 (check: (1,3) → 1, (1,5) → 1, (3,5) → 2).

## Differing bit se split: do akele numbers

Ab har number do baar hai, sirf **do** numbers a aur b ek-ek baar (Single Number III). Sabka XOR karo toh `a ^ b` bachta hai. Isse a aur b alag kaise karein?

`a ^ b` ka har set bit ek position hai jahan a aur b **alag** hain. Lowest lo: `diff = xor & -xor`, aur saare numbers ko do groups mein baanto: jinmein ye bit set hai, aur jinmein nahi.

- a aur b alag groups mein jaate hain (us bit pe woh alag hain).
- Har pair ki dono copies same group mein jaati hain (same number, same bit).

Toh har group ab "ek akela, baaki pairs" hai, aur dono groups ka alag XOR = a aur b. Example `[6, 3, 6, 5]`: XOR = `3 ^ 5` = `110`, diff = `010`. Bit 1 set wale: 6, 3, 6 → XOR = 3. Baaki: 5. Answer [3, 5].

## Plus ke bina jod: XOR + carry

Binary addition ko do hisson mein todo:

- **Bina carry ka sum**: har bit pe `a_i + b_i` ka aakhri digit = `a ^ b`.
- **Carry**: jahan dono bits 1 the wahan se agle bit mein ek carry = `(a & b) << 1`.

Toh `a + b = (a ^ b) + ((a & b) << 1)`. Ye phir se ek addition hai, toh dohraate raho jab tak carry 0 na ho jaaye. Har round ke baad carry ka ek aur neeche wala bit pakka 0 ho jaata hai (`<< 1` right mein 0 daalta hai), toh 32 rounds ke andar carry khatam.

Negative numbers pe bhi yahi loop chalta hai (two's complement mein addition sirf bit pattern ka addition hai). Aur loop rukta isliye hai ki Java ka `int` 32 bits pe khatam hota hai: carry bit 31 se aage gaya toh gir jaata hai. Python jaisi unlimited-integer language mein yahi code negative pe infinite loop banata hai. Dry run tutorial mein.

## Bitmask: ek `int` = chhota sa set

Items kam hon (26 letters, ya n ≤ 20 cheezein) toh ek set ek `int` mein aa jaata hai: bit i = 1 matlab item i set mein hai. Set operations ek-ek instruction ban jaate hain:

| Set operation | Bitmask |
|---|---|
| Item i daalo | `mask \| (1 << i)` |
| Item i hai? | `((mask >> i) & 1) == 1` |
| Union / intersection | `a \| b` / `a & b` |
| Difference (a mein hai, b mein nahi) | `a & ~b` |
| Size | `Integer.bitCount(mask)` |
| Koi common item nahi? | `(a & b) == 0` |

Word ke letters ka mask: `for (char c : w.toCharArray()) mask |= 1 << (c - 'a');`. "abc" → `111`, "def" → `111000`, AND = 0 → koi common letter nahi. Character by character compare ki jagah ek AND: Maximum Product of Word Lengths ka core yahi hai.

n items ke saare subsets: `for (int mask = 0; mask < (1 << n); mask++)`, kul 2^n masks. Kisi mask ke saare non-empty submasks: `for (int sub = mask; sub > 0; sub = (sub - 1) & mask)`. Bitmask DP ([DP III](#/topic/dsa-22)) isi idea pe khada hai: `dp[mask]` ka mask yahi "kaunse items use ho chuke" wala set hai.

## Java ke built-in helpers

| Method | Kya deta hai | Example |
|---|---|---|
| `Integer.bitCount(x)` | set bits ki ginti (popcount) | `bitCount(12)` = 2, `bitCount(-1)` = 32 |
| `Integer.highestOneBit(x)` | sirf sabse upar wala set bit | `highestOneBit(12)` = 8 |
| `Integer.lowestOneBit(x)` | sirf sabse neeche wala set bit (`x & -x`) | `lowestOneBit(12)` = 4 |
| `Integer.numberOfTrailingZeros(x)` | neeche se kitne 0 (= lowest set bit ki position) | `(12)` = 2, `(0)` = 32 |
| `Integer.numberOfLeadingZeros(x)` | upar se kitne 0; `31 − nlz(x)` = floor(log2 x) | `(12)` = 28 |
| `Integer.toBinaryString(x)` | binary string, leading zeros ke bina | `"1100"`; −1 → 32 ones |
| `Integer.reverse(x)` | 32 bits ulte | `reverse(1)` = `MIN_VALUE` |
| `Integer.parseInt(s, 2)` | binary string → int | `parseInt("1100", 2)` = 12 |

`long` ke liye same naam `Long` class mein hain (`Long.bitCount` etc.).

::: interview
Interviewer "built-in mat use karo" bol sakta hai (Counting Bits ka follow-up yahi kehta hai). Pehle manual tareeka bolo (Kernighan, shifting loop), phir bata do ki production mein `Integer.bitCount` likhoge: modern CPUs pe JIT ise ek instruction (`POPCNT`) bana deta hai.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Har element do baar, ek akela | Sabka XOR |
| Har element teen (ya k) baar, ek akela | Per-bit count, `% 3` (ya `% k`) |
| Do akele numbers, baaki sab pairs | XOR all, `xor & -xor` se do groups |
| Set bits gino / power of two check | `n & (n - 1)` |
| 0 se n tak sabke set bits | `bits[i] = bits[i >> 1] + (i & 1)` |
| Do numbers mein kitne bits alag / kitne flips | `Integer.bitCount(x ^ y)` |
| Saare pairs ka bit difference ka sum | Per-bit `c · (n − c)` |
| `+` / `-` use karna mana | XOR + carry `(a & b) << 1` ka loop |
| `encoded[i] = arr[i] ^ arr[i + 1]`, original nikaalo | XOR inverse: `a ^ b = c` ⇒ `b = a ^ c` |
| Range `[l, r]` ke saare numbers ka AND | l aur r ka common binary prefix |
| XOR minimize/maximize, set bits ki ginti fixed | Greedy, upar wale bits se |
| Do numbers ka maximum XOR | Bitwise Trie ([Tries](#/topic/dsa-23)) |
| 32 bits ulte karo | 32 rounds: `res = (res << 1) \| (n & 1)`, `n >>>= 1` |
| Lowest set bit chahiye (Fenwick, split) | `n & -n` |
| Letters/items ka set, "koi common nahi" | 26-bit mask, `(m1 & m2) == 0` |
| n ≤ 20, saare subsets ya "kaunse use hue" state | Bitmask enumeration / bitmask DP |

## Pitfalls jo bit questions mein fail karwaate hain

1. **Operator precedence.** Java mein `&`, `^`, `|` ka precedence `==` se bhi neeche hai, aur `+` / `-` ka shifts se upar. `x & 1 == 0` = `x & (1 == 0)`: Java mein compile hi nahi hota (int & boolean), toh bach gaye. Asli khatra woh hai jo compile ho jaata hai: `bits[i >> 1] + i & 1` = `(bits[i >> 1] + i) & 1`, aur `1 << k - 1` = `1 << (k - 1)`. Rule: bitwise expression mein har jagah brackets.
2. **`1 << 31` negative hai** (= `MIN_VALUE`), aur `1 << 32` = 1 (shift distance mod 32). Bit 31 pe `> 0` wala check toot jaata hai.
3. **long ke liye `1L << k`.** `long mask = 1 << 40;` int mein compute hota hai: 40 mod 32 = 8, toh mask = 256. Chupchaap galat. `1L << 40` likho.
4. **Negative pe `>>` ka infinite loop.** `while (n != 0) { ...; n >>= 1; }` negative n pe −1 pe atak jaata hai. Bits ko pattern ki tarah padh rahe ho toh `>>>` lo, ya fixed 32 rounds.
5. **`MIN_VALUE`.** `Math.abs` aur unary minus dono `MIN_VALUE` hi lautate hain, aur `(n & (n - 1)) == 0` iske liye bhi true hai: power-of-two check mein `n > 0`.
6. **`toBinaryString` aur `parseInt`.** Leading zeros nahi aate, toh string ki length se bits mat gino. Negative number ki 32-character string `Integer.parseInt(s, 2)` pe NumberFormatException deti hai; `Integer.parseUnsignedInt(s, 2)` lo.
7. **`n % 2` negative pe −1 deta hai.** Last bit chahiye toh `n & 1`, jo hamesha 0 ya 1 hai.

::: interview
Bit question pe clean opening: (1) "Input signed number hai ya unsigned 32-bit pattern?" (2) "Negative ya `MIN_VALUE` aa sakta hai?" (3) "Built-ins allowed hain?" Phir trick ka naam lo ("pairs cancel karne ke liye XOR") aur ek 4-bit example pe ek line ka proof de do. Interviewer dekhna chahta hai ki tum trick ratte nahi, samajhte ho.
:::

::: tutorial single-number
#### Problem (apne words mein)
Ek non-empty integer array hai jismein har value exactly do baar aati hai, sirf ek value ek baar. Woh akeli value lautao. Shart: O(n) time aur sirf O(1) extra space. Values negative bhi ho sakti hain.

Example: `[7, 3, 7]` → 3. `[5, 9, 2, 9, 5]` → 2. `[-4]` → −4.

#### Brute force
Kai raaste hain, sab mein kuch na kuch extra:

- Har element ke liye poora array scan karke uski ginti: O(n²).
- Sort karo aur pairs mein chalo (`nums[i] != nums[i + 1]` pe mil gaya): O(n log n).
- HashSet: dikha toh add, dobara dikha toh remove; aakhir mein jo bacha. O(n) time, lekin O(n) space, aur shart O(1) space ki hai.
- Math: `2 · sum(distinct) − sum(all)`. Distinct nikaalne ke liye phir set chahiye (O(n) space), aur bade values pe int overflow ka dar.

#### Optimal intuition
Pattern: **XOR cancels pairs**. `x ^ x = 0`, `x ^ 0 = x`, aur XOR mein order matter nahi karta. Toh poore array ka XOR karo: har pair apne aap cancel ho jaata hai, chahe uski dono copies kitni bhi door hon, aur bachta hai sirf akela number.

Per-bit nazariye se bhi dekho: kisi bhi bit position pe pair wale numbers us bit ko even baar contribute karte hain, aur XOR ek bit pe bas "1 odd baar aaya?" batata hai. Toh result ka har bit wahi hai jo akele number ka hai.

Negative numbers se koi dikkat nahi: XOR sirf bits dekhta hai, aur sign bit bhi baaki bits ki tarah cancel hota hai.

#### Dry run
`[5, 9, 2, 9, 5]` (4-bit view):

| Step | num | num (binary) | res before | res after |
|---|---|---|---|---|
| 1 | 5 | 0101 | 0000 | 0101 (5) |
| 2 | 9 | 1001 | 0101 | 1100 (12) |
| 3 | 2 | 0010 | 1100 | 1110 (14) |
| 4 | 9 | 1001 | 1110 | 0111 (7) |
| 5 | 5 | 0101 | 0111 | 0010 (2) |

Beech mein `res` kuch bhi ajeeb value ho sakta hai (12, 14, 7), koi farak nahi. Order matter nahi karta, toh aakhir mein ye `(5 ^ 5) ^ (9 ^ 9) ^ 2 = 2` hi hai.

#### Java code
```java
class Solution {
    public int singleNumber(int[] nums) {
        int res = 0;                 // 0 is the identity for XOR
        for (int x : nums) {
            res ^= x;                // pairs cancel: x ^ x = 0
        }
        return res;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1) — ek variable.

#### Common mistakes
- `res = nums[0]` se shuru karke loop bhi index 0 se chalana: `nums[0]` do baar XOR hua aur cancel ho gaya. Ya toh 0 se shuru karo, ya loop 1 se.
- Yahi trick "har element **teen** baar" pe lagana: `x ^ x ^ x = x`, kuch cancel nahi hota. Wahan per-bit count `% 3` chahiye (Single Number II).
- HashSet wala answer de ke ruk jaana: sahi hai, lekin O(1) space ki shart toot-ti hai, aur interviewer XOR hi sunna chahta hai.
- Sum wala math trick: distinct values ke liye phir set chahiye, aur bade numbers pe int overflow.
:::

::: tutorial number-of-1-bits
#### Problem (apne words mein)
Ek integer n diya hai; uske binary representation mein kitne bits 1 hain (set bits, jise "Hamming weight" ya popcount kehte hain), woh lautao. LeetCode ka current version n ko positive deta hai; purane version mein input ko unsigned 32-bit pattern maana jaata tha, toh Java mein negative `int` bhi aa sakta tha. Hamara code dono handle karega.

Example: 13 (`1101`) → 3. 64 (`1000000`) → 1. −1 (32 ones) → 32.

#### Brute force
Saare 32 bits ek ek karke check karo: `for i in 0..31: count += (n >>> i) & 1`. Hamesha 32 iterations, chahe sirf ek bit set ho. Ye O(32) = O(1) hai, bura nahi, lekin isse kam kaam mein bhi ho sakta hai. `Integer.toBinaryString(n)` mein '1' ginna bhi chalega, bas ek string allocate hoti hai.

Ek version jo **galat** hai aur bahut log likhte hain: `while (n > 0) { count += n & 1; n >>= 1; }`. Negative n pe loop shuru hi nahi hota (answer 0). Aur `while (n != 0)` ke saath `>>` likha toh negative n kabhi 0 nahi banta (−1 pe atak jaata hai): infinite loop.

#### Optimal intuition
Pattern: **`n & (n - 1)` drops the lowest set bit** (Brian Kernighan). Har round mein ek set bit hatao aur gino; n = 0 ho jaaye toh ruk jao. Loop exactly utni baar chalta hai jitne bits set hain: 64 pe 1 iteration, 32 nahi.

Negative n pe bhi sahi hai: `n - 1` aur `&` bit pattern pe kaam karte hain, sign se farak nahi padta. `MIN_VALUE - 1` overflow hoke `MAX_VALUE` banta hai, aur `MIN_VALUE & MAX_VALUE = 0`: bilkul sahi, kyunki `MIN_VALUE` mein ek hi bit set tha.

Follow-up "ye function bahut baar call hoga": 256 entries ka lookup table banao (har byte ka popcount), aur number ko 4 bytes mein tod ke 4 lookups jodo. Production mein bas `Integer.bitCount(n)`.

#### Dry run
n = 44 = `101100`:

| Round | n (binary) | n − 1 (binary) | n & (n − 1) | count |
|---|---|---|---|---|
| 1 | 101100 (44) | 101011 (43) | 101000 (40) | 1 |
| 2 | 101000 (40) | 100111 (39) | 100000 (32) | 2 |
| 3 | 100000 (32) | 011111 (31) | 000000 (0) | 3 |

n = 0, loop khatam. Answer 3, sirf 3 iterations mein; brute force 32 karta.

#### Java code
```java
class Solution {
    public int hammingWeight(int n) {
        int count = 0;
        while (n != 0) {            // != 0, not > 0: also works for negative bit patterns
            n &= n - 1;             // drop the lowest set bit
            count++;
        }
        return count;
    }
}
```

#### Complexity
Time: O(k) — k = set bits ki ginti (≤ 32). Space: O(1).

#### Common mistakes
- `while (n > 0)` likhna: unsigned pattern ya negative input pe loop chalta hi nahi.
- Shift wale version mein `>>` use karna: negative n kabhi 0 nahi banta, infinite loop. `>>>` lo, ya fixed 32 rounds.
- `n % 2` se last bit nikalna: negative pe −1 aata hai. `n & 1` lo.
- Seedha `Integer.bitCount` likh ke ruk jaana: chalega, lekin interviewer manual trick (`n & (n - 1)`) aur uska reason sunna chahta hai.
:::

::: tutorial counting-bits
#### Problem (apne words mein)
Ek number n diya hai. 0 se n tak har number i ke set bits gino, aur `n + 1` length ka array lautao jismein `ans[i]` = i ke set bits. Follow-up: O(n) mein, ek pass mein, `Integer.bitCount` jaise built-in ke bina.

Example: n = 4 → `[0, 1, 1, 2, 1]`. n = 6 → `[0, 1, 1, 2, 1, 2, 2]`.

#### Brute force
Har i pe Kernighan ya 32-bit loop: O(n log n), kyunki har number mein lagbhag log n bits hain. Sahi hai, lekin ek baar nikaale hue answers dobara use nahi ho rahe: 6 = `110` ke bits ginte waqt 3 = `11` ke bits phir se gin rahe ho, jo pehle hi nikal chuke the.

#### Optimal intuition
Pattern: **DP on bits**. i ko ek bit right shift karo: `i >> 1` mein i ke saare bits hain, sirf aakhri wala nahi. `i >> 1` i se chhota hai, toh uska answer array mein pehle se baitha hai. Jo bit gira woh `i & 1` tha. Isliye:

`ans[i] = ans[i >> 1] + (i & 1)`, base `ans[0] = 0`.

Doosra recurrence bhi utna hi valid hai: `ans[i] = ans[i & (i - 1)] + 1` (lowest set bit hatao → chhota number mila, plus wahi ek bit). Dono O(n) hain; interview mein pehla wala samjhaana sabse aasaan hai.

#### Dry run
n = 8:

| i | binary | i >> 1 | ans[i >> 1] | i & 1 | ans[i] |
|---|---|---|---|---|---|
| 0 | 0 | – | – | – | 0 |
| 1 | 1 | 0 | 0 | 1 | 1 |
| 2 | 10 | 1 | 1 | 0 | 1 |
| 3 | 11 | 1 | 1 | 1 | 2 |
| 4 | 100 | 2 | 1 | 0 | 1 |
| 5 | 101 | 2 | 1 | 1 | 2 |
| 6 | 110 | 3 | 2 | 0 | 2 |
| 7 | 111 | 3 | 2 | 1 | 3 |
| 8 | 1000 | 4 | 1 | 0 | 1 |

Output `[0, 1, 1, 2, 1, 2, 2, 3, 1]`. Har row sirf apne se upar wali kisi row ko padhti hai, toh left se right bharna safe hai.

#### Java code
```java
class Solution {
    public int[] countBits(int n) {
        int[] ans = new int[n + 1];                  // ans[0] = 0
        for (int i = 1; i <= n; i++) {
            ans[i] = ans[i >> 1] + (i & 1);          // drop the last bit, add it back if it was 1
        }
        return ans;
    }
}
```

#### Complexity
Time: O(n) — har i pe O(1) kaam. Space: O(1) extra, output array ke alaawa.

#### Common mistakes
- Brackets bhoolna: `ans[i >> 1] + i & 1` compile ho jaata hai lekin `(ans[i >> 1] + i) & 1` ban jaata hai. i = 3 pe `(1 + 3) & 1 = 0` aata hai.
- Array size `n` rakhna, `n + 1` nahi: n ka answer hi chhoot jaata hai (ya ArrayIndexOutOfBounds).
- Loop `i < n` tak chalana: aakhri element 0 reh jaata hai.
- Follow-up ke baad bhi `Integer.bitCount(i)` lagana: question exactly yahi mana karta hai.
:::

::: tutorial sum-of-two-integers
#### Problem (apne words mein)
Do integers a aur b ka sum lautao, lekin `+` aur `-` operators use nahi kar sakte. Dono −1000 se 1000 ke beech hain, toh negative bhi aa sakte hain.

Example: a = 5, b = 3 → 8. a = −4, b = 7 → 3. a = −1, b = 1 → 0.

#### Brute force
School wala addition, bit by bit: bit 0 se 31 tak chalo, har bit pe `a_i`, `b_i` aur pichhla carry lo. Sum bit = `a_i ^ b_i ^ carry`, naya carry = majority (kam se kam do 1 hon toh 1). Result mein sum bit set karo. Ye sahi hai aur hamesha 32 steps leta hai, lekin har bit nikaalna, set karna, majority ka formula: code lamba hai aur galti ki jagah zyada. Saare 32 bits ek saath kyun nahi jod sakte?

#### Optimal intuition
Pattern: **XOR = sum without carry, AND << 1 = carry**. Saare bits ek saath add karo:

- `a ^ b`: har bit pe carry ignore karke sum (1 + 1 = 0, 1 + 0 = 1).
- `(a & b) << 1`: jahan dono 1 the, wahan se carry, ek position left.

`a + b = (a ^ b) + ((a & b) << 1)`. Ye phir ek addition hai, toh `a = XOR`, `b = carry` rakh ke dohraao, jab tak carry 0 na ho.

Khatam kyun hota hai: har round ke baad carry ka ek aur neeche wala bit pakka 0 ho jaata hai (`<< 1` right mein 0 daalta hai), toh 32 rounds ke andar carry 0. Negative numbers pe bhi yahi chalta hai: two's complement mein addition sirf bit pattern ka addition hai, aur jo carry bit 31 se aage gaya, Java ka `int` use gira deta hai. Isliye Java mein koi mask nahi chahiye (Python mein chahiye, wahan int ki koi 32-bit limit nahi).

Follow-up subtraction: `a - b = a + (-b) = a + (~b + 1)`, yaani `getSum(a, getSum(~b, 1))`.

#### Dry run
a = 5 (`0101`), b = 3 (`0011`):

| Round | a | b (carry in) | a ^ b (naya a) | (a & b) << 1 (naya b) |
|---|---|---|---|---|
| 1 | 0101 (5) | 0011 (3) | 0110 (6) | 0010 (2) |
| 2 | 0110 (6) | 0010 (2) | 0100 (4) | 0100 (4) |
| 3 | 0100 (4) | 0100 (4) | 0000 (0) | 1000 (8) |
| 4 | 0000 (0) | 1000 (8) | 1000 (8) | 0000 (0) |

Carry 0, answer a = 8. Carry har round ek step left gaya.

Negative case short mein, a = −1 (32 ones), b = 1: round 1 ke baad a = `1...1110` (−2), carry = 2. Round 2: a = −4, carry = 4. Har round carry ek step left jaata hai aur a ke neeche ek aur 0 aata hai. Round 31 ke baad a = `1000...0` (`MIN_VALUE`) aur carry = `1000...0`. Round 32: `a ^ b = 0`, aur `(a & b) << 1` mein bit 31 baahar gir gaya, carry = 0. Answer 0, 32 rounds mein.

#### Java code
```java
class Solution {
    public int getSum(int a, int b) {
        while (b != 0) {
            int carry = (a & b) << 1;   // positions where both are 1 carry into the next bit
            a = a ^ b;                  // sum ignoring carries
            b = carry;                  // add the carry in the next round
        }
        return a;
    }
}
```

#### Complexity
Time: O(1) — zyada se zyada 32 rounds (int ki width). Space: O(1).

#### Common mistakes
- Carry nikaalne se pehle `a = a ^ b` kar dena: carry ab naye a se banega, galat answer. Pehle carry temp mein rakho.
- `<< 1` bhool jaana: carry apni hi position pe judta rehta hai, galat answer ya infinite loop.
- Loop condition `a != 0` pe lagana: rukna tab hai jab jodne ko kuch na bache, yaani carry (b) 0 ho.
- Yahi logic Python mein bina `0xFFFFFFFF` mask ke likhna: negative input pe infinite loop. Java mein 32-bit overflow hi termination guarantee karta hai.
:::

::: practice reverse-bits
@hint
Answer ko left se bharo: n ka sabse neeche wala bit answer mein sabse pehle jaana chahiye, aur har naye bit ke saath pehle wale bits ek step left khisakne chahiye.
@approach
Bit-by-bit shifting, exactly 32 rounds.

1. `res = 0`. Har round: `res = (res << 1) | (n & 1)`: res ko left khiskao aur n ka current last bit res ke end mein daalo.
2. `n >>>= 1`: n ka agla bit last position pe lao. (Fixed 32 rounds mein `>>` bhi sahi bits padhta, lekin bit pattern ke saath `>>>` ki aadat daalo.)
3. `n != 0` pe mat ruko: n ke upar wale zeros bhi reverse hoke answer ke neeche ke bits bante hain, aur res ko poore 32 shifts chahiye. Exactly 32 baar chalao.

Example: 6 (`...0110`): bit 1 aur bit 2 ban jaate hain bit 30 aur bit 29 → 2^30 + 2^29 = 1610612736.

Follow-up "bahut baar call hoga": byte-wise lookup table, ya divide and conquer: pehle 16-16 bits swap, phir 8-8, 4-4, 2-2, 1-1 (masks `0x00FF00FF`, `0x0F0F0F0F`, `0x33333333`, `0x55555555`), sirf 5 steps. Library mein ye `Integer.reverse(n)` hai.

Time: O(32) = O(1). Space: O(1).

```java
class Solution {
    public int reverseBits(int n) {
        int res = 0;
        for (int i = 0; i < 32; i++) {
            res = (res << 1) | (n & 1);   // append n's current last bit to res
            n >>>= 1;                     // logical shift: treat n as a plain bit pattern
        }
        return res;
    }
}
```
:::

::: practice single-number-ii
@hint
XOR yahan kaam nahi karega (`x ^ x ^ x = x`). Har bit position ko alag dekho: us position pe kitne numbers mein 1 hai, aur woh ginti 3 ke saath kya rishta rakhti hai?
@approach
Per-bit counting mod 3.

1. Har bit position b (0 se 31) ke liye gino kitne numbers mein bit b set hai.
2. Teen-teen baar aane wale numbers us ginti mein 3 ka multiple jodte hain. Toh `count % 3` = akele number ka bit b (0 ya 1).
3. `count % 3 != 0` toh `res |= 1 << b`. Bit 31 bhi isi tarah set hota hai, toh negative answer apne aap sahi aata hai.

Time: O(32 · n). Space: O(1).

Follow-up (ek pass, bina 32 ke loop ke): do variables `ones` aur `twos` milke har bit pe ek counter (0 → 1 → 2 → 0) ki tarah kaam karte hain: `ones = (ones ^ x) & ~twos; twos = (twos ^ x) & ~ones;`. Aakhir mein `ones` answer hai. Interview mein pehle count wala samjhao; ye bonus hai.

```java
class Solution {
    public int singleNumber(int[] nums) {
        int res = 0;
        for (int b = 0; b < 32; b++) {
            int count = 0;
            for (int x : nums) count += (x >> b) & 1;   // how many numbers have bit b set
            if (count % 3 != 0) res |= 1 << b;           // the leftover belongs to the single number
        }
        return res;
    }
}
```
:::

::: practice single-number-iii
@hint
Sabka XOR karne pe `a ^ b` bachta hai. Iska koi bhi set bit batata hai ki a aur b kahan alag hain. Us bit ke basis pe poore array ko do hisson mein baant do.
@approach
XOR + lowest set bit split.

1. `xor` = poore array ka XOR = `a ^ b` (pairs cancel). a ≠ b, toh `xor != 0`.
2. `diff = xor & -xor`: lowest set bit, jahan a aur b alag hain. (`xor` = `MIN_VALUE` ho tab bhi theek: diff = `MIN_VALUE`, yaani bit 31.)
3. Har number: `(x & diff) != 0` → group A mein XOR karo, warna group B mein. Har pair ki dono copies same group mein jaati hain aur cancel; a aur b alag groups mein.
4. Dono groups ke XOR = do answers (kisi bhi order mein).

Time: O(n), do pass. Space: O(1).

```java
class Solution {
    public int[] singleNumber(int[] nums) {
        int xor = 0;
        for (int x : nums) xor ^= x;          // = a ^ b
        int diff = xor & -xor;                // lowest bit where a and b differ
        int a = 0, b = 0;
        for (int x : nums) {
            if ((x & diff) != 0) a ^= x;      // group with that bit set
            else b ^= x;                      // group without it
        }
        return new int[]{a, b};
    }
}
```
:::

::: practice hamming-distance
@hint
"Kitni positions pe bits alag hain": kaunsa operator exactly alag bits pe 1 deta hai? Uske baad sirf ginti bachti hai.
@approach
XOR + popcount.

1. `x ^ y`: 1 sirf wahan jahan x aur y ke bits alag hain.
2. Uske set bits gino: Kernighan loop (`z &= z - 1`) ya `Integer.bitCount(x ^ y)`.

Time: O(1) (zyada se zyada 32 bits). Space: O(1).

```java
class Solution {
    public int hammingDistance(int x, int y) {
        int z = x ^ y, count = 0;     // 1s exactly where x and y differ
        while (z != 0) {
            z &= z - 1;               // drop the lowest set bit
            count++;
        }
        return count;                 // same as Integer.bitCount(x ^ y)
    }
}
```
:::

::: practice bitwise-and-of-numbers-range
@hint
Left se right tak gino toh neeche ke bits baar baar flip hote hain, aur jo bit range mein ek baar bhi 0 hua, AND mein 0. Kaunse bits poori range mein kabhi nahi badalte?
@approach
Common prefix of bits.

1. Answer = `left` aur `right` ka **common binary prefix**, uske neeche sab 0.
2. Kyun: upar se pehli position jahan dono alag hain, wahan left mein 0 aur right mein 1 hai. Toh `prefix 0111...1` aur `prefix 1000...0` dono range mein hain: pehle mein woh bit 0 hai, doosre mein uske neeche ke saare bits 0. Matlab us position se neeche har bit AND mein 0. Prefix wale bits range ke har number mein same hain, toh bach jaate hain.
3. Implementation: dono ko right shift karte raho jab tak barabar na ho jaayein, shifts gino, phir `left << shifts`. (Doosra tareeka: `while (right > left) right &= right - 1;`.)

Brute force (left se right tak AND ka loop) range 2^31 tak ho sakti hai: TLE. Ye zyada se zyada 31 rounds.

Time: O(32). Space: O(1).

```java
class Solution {
    public int rangeBitwiseAnd(int left, int right) {
        int shifts = 0;
        while (left != right) {       // strip the differing low bits until only the common prefix is left
            left >>= 1;
            right >>= 1;
            shifts++;
        }
        return left << shifts;        // the prefix, with zeros below it
    }
}
```
:::

::: practice find-the-difference
@hint
t mein s ke saare characters hain, plus ek extra, shuffled. Single Number yaad karo: dono strings ke saare characters ek saath "mila" do toh kya bachega?
@approach
XOR cancels pairs, characters pe.

1. s aur t ke saare chars ka XOR. s ka har char t mein bhi hai, toh woh pair ban ke cancel; bachta hai extra wala.
2. `(char) x` return karo.

Alternative: chars ke codes ka `sum(t) − sum(s)`, ya 26 size ka count array. XOR mein na overflow, na extra space.

Time: O(n). Space: O(1).

```java
class Solution {
    public char findTheDifference(String s, String t) {
        int x = 0;
        for (int i = 0; i < s.length(); i++) x ^= s.charAt(i);   // every char of s also appears in t
        for (int i = 0; i < t.length(); i++) x ^= t.charAt(i);   // so only the extra one survives
        return (char) x;
    }
}
```
:::

::: practice minimum-bit-flips-to-convert-number
@hint
Ek flip ek bit badalta hai. Jo bits start aur goal mein pehle se same hain unhe chhoona hi nahi. Baaki ka sawaal Hamming Distance jaisa hai.
@approach
XOR + popcount: answer = `Integer.bitCount(start ^ goal)`.

`start ^ goal` mein 1 exactly un positions pe hai jo flip karni hain. Har aisi position ko ek baar flip karna hi padega aur ek flip ek hi position theek karta hai, toh yahi minimum hai. Ye Hamming Distance ka hi doosra roop hai.

Time: O(1). Space: O(1).

```java
class Solution {
    public int minBitFlips(int start, int goal) {
        return Integer.bitCount(start ^ goal);   // each differing bit needs exactly one flip
    }
}
```
:::

::: practice total-hamming-distance
@hint
Har pair ka Hamming distance alag nikaaloge toh n² pairs. Ulta socho: ek bit position pe kitne pairs alag hain? Ye sirf us position ke 1s aur 0s ki ginti pe depend karta hai.
@approach
Per-bit counting.

1. Har bit b (0 se 31): `c` = kitne numbers mein bit b set hai.
2. Us bit pe alag pairs = ek 1 wala aur ek 0 wala = `c · (n − c)`.
3. Sab bits ka sum = answer.

Overflow: n ≤ 10^4, toh ek bit pe max `5000 · 5000 = 2.5 · 10^7`, aur values 10^9 tak hain (30 bits), toh total 7.5 · 10^8 tak: int mein fit. Phir bhi long mein jodna safe aadat hai.

Time: O(32 · n). Space: O(1).

```java
class Solution {
    public int totalHammingDistance(int[] nums) {
        int n = nums.length;
        long total = 0;
        for (int b = 0; b < 32; b++) {
            int c = 0;
            for (int x : nums) c += (x >> b) & 1;   // numbers with bit b set
            total += (long) c * (n - c);            // every (1, 0) pair differs at bit b
        }
        return (int) total;
    }
}
```
:::

::: practice decode-xored-array
@hint
`encoded[i] = arr[i] ^ arr[i + 1]`, aur `arr[0]` tumhe diya hai. XOR ko "undo" kaise karte hain?
@approach
XOR properties: `a ^ b = c` ⇒ `b = a ^ c` (dono taraf a se XOR karo, `a ^ a` cancel ho jaata hai).

1. `arr[0] = first`.
2. Left se right: `arr[i + 1] = arr[i] ^ encoded[i]`.

Time: O(n). Space: O(n), sirf output.

```java
class Solution {
    public int[] decode(int[] encoded, int first) {
        int[] arr = new int[encoded.length + 1];
        arr[0] = first;
        for (int i = 0; i < encoded.length; i++) {
            arr[i + 1] = arr[i] ^ encoded[i];   // XOR undoes XOR
        }
        return arr;
    }
}
```
:::

::: practice minimize-xor
@hint
x mein set bits ki ginti fixed hai (jitne num2 mein). `x ^ num1` chhota tab hoga jab x ke bits num1 ke bits ke upar "baith" jaayein, khaaskar upar wale. Aur bache hue bits kahan daaloge taaki nuksaan sabse kam ho?
@approach
Greedy bit setting.

1. `k = Integer.bitCount(num2)`: x mein exactly k set bits chahiye.
2. Upar se neeche (bit 30 → 0): jahan num1 mein 1 hai, x mein bhi 1 lagao (XOR mein woh bit 0 ho jaata hai), jab tak k bacha hai. Upar wala bit cancel karna neeche ke saare bits milake bhi zyada keemti hai (2^b > 2^b − 1).
3. k abhi bhi bacha hai (num1 ke set bits kam pade)? Neeche se upar chalo: jahan x mein 0 hai wahan 1 lagao. Ye bits XOR mein 1 banenge hi, toh sabse sasti (neeche wali) positions lo.

Values ≤ 10^9 < 2^30, toh k ≤ 30 aur saare bits 0..30 ke andar rehte hain.

Time: O(31). Space: O(1).

```java
class Solution {
    public int minimizeXor(int num1, int num2) {
        int k = Integer.bitCount(num2);
        int x = 0;
        for (int b = 30; b >= 0 && k > 0; b--) {        // cancel num1's highest set bits first
            if (((num1 >> b) & 1) == 1) {
                x |= 1 << b;
                k--;
            }
        }
        for (int b = 0; k > 0; b++) {                   // leftover bits go to the cheapest free spots
            if (((x >> b) & 1) == 0) {
                x |= 1 << b;
                k--;
            }
        }
        return x;
    }
}
```
:::

::: practice maximum-product-of-word-lengths
@hint
Do words mein "koi common letter nahi" ko character by character check karna mehenga hai. Har word ke letters ko ek 26-bit number mein pack kar do; ab ye check kitne operations ka hai?
@approach
Bitmask of letters.

1. Har word ka mask: `mask |= 1 << (c - 'a')`.
2. Har pair (i, j): `(mask[i] & mask[j]) == 0` → koi common letter nahi → `len[i] · len[j]` se best update karo.
3. Optional optimisation: same mask wale words mein sirf sabse lamba kaam ka hai (`HashMap<mask, maxLen>`), toh pairs kam ho jaate hain.

Time: O(L + n²), L = total characters (masks banana), har pair O(1). Space: O(n).

```java
class Solution {
    public int maxProduct(String[] words) {
        int n = words.length;
        int[] mask = new int[n];
        for (int i = 0; i < n; i++) {
            for (char c : words[i].toCharArray()) mask[i] |= 1 << (c - 'a');   // set of letters in word i
        }
        int best = 0;
        for (int i = 0; i < n; i++) {
            for (int j = i + 1; j < n; j++) {
                if ((mask[i] & mask[j]) == 0) {                                  // no common letter
                    best = Math.max(best, words[i].length() * words[j].length());
                }
            }
        }
        return best;
    }
}
```
:::

::: quiz
@q Java mein kisi bhi `int x` ke liye `~x` kiske barabar hai?
@options
- `-x`
- `-x - 1`
- `-x + 1`
- `x - 1`
@answer 2
@explain Two's complement mein `-x = ~x + 1`, toh `~x = -x - 1`. Jaise `~5 = -6`, `~0 = -1`, `~(-1) = 0`.
:::

::: quiz
@q `-16 >> 2` aur `-16 >>> 2` ki values kya hain?
@options
- −4 aur −4
- −4 aur 1073741820
- 1073741820 aur −4
- −4 aur 4
@answer 2
@explain `>>` arithmetic shift hai: left mein sign bit (1) bharta hai, toh −16 / 4 = −4. `>>>` logical shift hai: left mein 0 bharta hai, toh sign bit chala gaya aur bada positive number bacha (`0x3FFFFFFC` = 1073741820). Positive numbers pe dono same hote hain.
:::

::: quiz
@q n = 40 (`101000`) ke liye `n & (n - 1)` kya dega?
@options
- 0
- 8
- 32
- 39
@answer 3
@explain 39 = `100111`. `101000 & 100111` = `100000` = 32. Sabse neeche wala set bit (value 8) hat gaya, baaki sab waisa hi raha.
:::

::: quiz
@q Kaunsa expression **har** `int n` (0, negative aur `Integer.MIN_VALUE` samet) ke liye sahi batata hai ki n power of two hai?
@options
- `(n & (n - 1)) == 0`
- `n > 0 && (n & (n - 1)) == 0`
- `(n & -n) == n`
- `Integer.bitCount(n) == 1`
@answer 2
@explain Option 1 aur 3 n = 0 pe true dete hain. Option 1, 3 aur 4 teeno `MIN_VALUE` pe true dete hain, kyunki usmein bhi ek hi bit set hai, lekin woh negative hai, power of two nahi. `n > 0` dono corner cases hata deta hai.
:::

::: quiz
@q n = 12 (`1100`) ke liye `n & -n` kya hai?
@options
- 4
- 8
- 12
- 1
@answer 1
@explain `-12 = ~12 + 1` = `...0011 + 1` = `...0100`. `1100 & ...0100` = `0100` = 4: sirf sabse neeche wala set bit. Yahi `Integer.lowestOneBit(12)` hai.
:::

::: quiz
@q `3 ^ 5 ^ 3 ^ 7 ^ 5` ki value kya hai?
@options
- 0
- 7
- 1
- 15
@answer 2
@explain XOR mein order matter nahi karta, toh isse `(3 ^ 3) ^ (5 ^ 5) ^ 7` padho. Pairs cancel ho ke 0 bante hain, aur `0 ^ 7 = 7`.
:::

::: quiz
@q Counting Bits mein kisi ne ye line likhi. Kya hoga?
```java nocheck
ans[i] = ans[i >> 1] + i & 1;
```
@options
- Compile error
- `+` pehle chalta hai, toh ye `(ans[i >> 1] + i) & 1` ban jaata hai aur answers galat aate hain
- Bilkul sahi hai
- i = 0 pe ArrayIndexOutOfBoundsException
@answer 2
@explain Java mein `+` ka precedence `&` se upar hai. Toh i = 3 pe `(ans[1] + 3) & 1 = 4 & 1 = 0`, jabki sahi answer 2 hai. Code compile ho jaata hai, isliye bug chhupa rehta hai. Sahi: `ans[i >> 1] + (i & 1)`.
:::

::: quiz
@q `long mask = 1 << 40;` ke baad `mask` ki value kya hogi?
@options
- 1099511627776 (2^40)
- 0
- 256
- Compile error
@answer 3
@explain `1` int literal hai, toh shift int mein hota hai, aur int shift distance ke sirf neeche ke 5 bits dekhta hai: 40 mod 32 = 8, toh `1 << 8` = 256. Phir woh long mein widen hota hai. 2^40 ke liye `1L << 40` likho.
:::

::: quiz
@q "Array mein har number exactly teen baar hai, sirf ek number ek baar. O(n) time aur O(1) extra space chahiye." Kaunsa approach?
@options
- Sabka XOR
- Har bit position pe set bits gino, `count % 3` answer ka bit hai
- Sort karke binary search
- `xor & -xor` se do groups mein split
@answer 2
@explain XOR fail hai kyunki `x ^ x ^ x = x`, triple cancel nahi hota. Per bit, teen baar wale numbers ginti mein 3 ka multiple jodte hain, toh `count % 3` sirf akele number ka bit bachata hai. Sort O(n log n) hai, aur split trick do akele numbers ke liye hai.
:::

::: quiz
@q n numbers ke saare pairs ka total Hamming distance per-bit counting se nikaalo toh time complexity kya hai?
@options
- O(n²)
- O(n log n)
- O(32 · n), yaani O(n)
- O(2^32)
@answer 3
@explain Har bit position pe ek pass mein c (set bits wale numbers) gino, aur us bit ka contribution `c · (n − c)` hai. 32 positions × n numbers = O(n). Har pair ka alag `bitCount(x ^ y)` O(n²) hota.
:::

::: drill w-bit-check-ith
@problem
Ek non-negative integer `n` aur ek bit position `i` di hai. Bits **right se 0-indexed** hain (sabse right wala bit = bit 0). Batao ki bit `i` set (1) hai ya nahi.

| n (binary) | i | Output |
|---|---|---|
| 13 (1101) | 2 | true |
| 13 (1101) | 1 | false |
| 5 (101) | 0 | true |
@hint
Ya toh `1` ko `i` jagah left shift karke `n` se AND karo, ya `n` ko `i` jagah right shift karke `& 1` dekho.
@solution
`1 << i` ek mask hai jismein sirf bit `i` on hai. `n & mask` non-zero hai toh woh bit set hai. Doosra tareeka: `(n >> i) & 1` bit `i` ko sabse right pe le aata hai. Trap: `(n & (1 << i)) == 1` mat likhna. AND ka result `1 << i` hota hai (jaise 4), 1 nahi, toh hamesha `!= 0` se compare karo.

```java run
public class Main {
    static boolean isSet(int n, int i) {
        return (n & (1 << i)) != 0; // not "== 1": the result is 1 << i
    }

    static boolean isSetByShift(int n, int i) {
        return ((n >> i) & 1) == 1;
    }

    public static void main(String[] args) {
        System.out.println(isSet(13, 2));
        System.out.println(isSet(13, 1));
        System.out.println(isSet(5, 0));
        System.out.println(isSetByShift(13, 2) + " " + isSetByShift(13, 1) + " " + isSetByShift(5, 0));
    }
}
```

```output
true
false
true
true false true
```

Time: O(1). Space: O(1).
:::

::: drill w-bit-set-clear-toggle
@problem
Integer `n` aur bit position `i` (right se 0-indexed) di hai. Teen naye numbers batao:
- **set**: bit `i` ko 1 kar do,
- **clear**: bit `i` ko 0 kar do,
- **toggle**: bit `i` ko ulta kar do.

| n (binary) | i | set | clear | toggle |
|---|---|---|---|---|
| 9 (1001) | 2 | 13 (1101) | 9 (1001) | 13 (1101) |
| 9 (1001) | 3 | 9 (1001) | 1 (0001) | 1 (0001) |
| 10 (1010) | 1 | 10 (1010) | 8 (1000) | 8 (1000) |
@hint
Teeno mein mask `1 << i` hi hai. Set ke liye OR, clear ke liye AND with NOT mask, toggle ke liye XOR.
@solution
- set: `n | (1 << i)`: OR ek bit ko 1 bana deta hai, baaki ko chhoota nahi.
- clear: `n & ~(1 << i)`: `~mask` mein sirf bit `i` zero hai, AND usko zero kar deta hai.
- toggle: `n ^ (1 << i)`: XOR with 1 bit palat deta hai, XOR with 0 kuch nahi karta.

Trap: clear ke liye `n & (1 << i)` (bina `~`) likhna. Woh baaki saare bits mita dega aur sirf bit `i` bachayega.

```java run
public class Main {
    static int setBit(int n, int i) { return n | (1 << i); }
    static int clearBit(int n, int i) { return n & ~(1 << i); }
    static int toggleBit(int n, int i) { return n ^ (1 << i); }

    public static void main(String[] args) {
        int[][] cases = {{9, 2}, {9, 3}, {10, 1}};
        for (int[] c : cases) {
            int n = c[0], i = c[1];
            System.out.println("n=" + n + " i=" + i + " -> set " + setBit(n, i)
                    + ", clear " + clearBit(n, i) + ", toggle " + toggleBit(n, i));
        }
    }
}
```

```output
n=9 i=2 -> set 13, clear 9, toggle 13
n=9 i=3 -> set 9, clear 1, toggle 1
n=10 i=1 -> set 10, clear 8, toggle 8
```

Time: O(1). Space: O(1).
:::

::: drill w-bit-odd-even
@problem
Integer `n` diya hai (negative bhi ho sakta hai). `%` use kiye bina batao ki woh `Even` hai ya `Odd`.

| n | binary ka last bit | Output |
|---|---|---|
| 6 | ...110 → 0 | Even |
| 7 | ...111 → 1 | Odd |
| -3 | ...101 → 1 | Odd |
| 0 | 0 | Even |
@hint
Binary mein odd number ka last bit hamesha 1 hota hai. Usse `& 1` se nikaalo.
@solution
Har bit ki value 2 ki power hai; bit 0 ke alawa saare bits even values (2, 4, 8, ...) dete hain. Toh number odd tabhi hai jab bit 0 set ho: `(n & 1) == 1`. Negative numbers two's complement mein store hote hain, aur wahan bhi odd ka last bit 1 hi hota hai (-3 = ...11111101), toh ye trick negatives pe bhi sahi hai. Compare karo `n % 2 == 1` se: woh -3 pe `-1` deta hai aur fail ho jaata hai.

```java run
public class Main {
    static String parity(int n) {
        return (n & 1) == 0 ? "Even" : "Odd";
    }

    public static void main(String[] args) {
        for (int n : new int[]{6, 7, -3, 0}) {
            System.out.println(n + " -> " + parity(n));
        }
        System.out.println("-3 % 2 = " + (-3 % 2) + " (that is why n % 2 == 1 fails for negatives)");
    }
}
```

```output
6 -> Even
7 -> Odd
-3 -> Odd
0 -> Even
-3 % 2 = -1 (that is why n % 2 == 1 fails for negatives)
```

Time: O(1). Space: O(1).
:::

::: drill w-bit-remove-last-set
@problem
Ek positive integer `n` diya hai. Uska **sabse right wala set bit** (lowest 1) hata do aur naya number batao. Isi trick se ye bhi batao ki `n` 2 ki power hai ya nahi.

| n (binary) | Last set bit hatane ke baad | Power of 2? |
|---|---|---|
| 12 (1100) | 8 (1000) | false |
| 7 (0111) | 6 (0110) | false |
| 16 (10000) | 0 | true |
@hint
`n - 1` likh ke dekho: lowest set bit 0 ban jaata hai aur uske right ke saare 0 bits 1 ban jaate hain. Ab `n & (n - 1)` socho.
@solution
`n - 1` karne pe lowest set bit tak ke saare bits palat jaate hain (1100 → 1011). Toh `n & (n - 1)` mein woh lowest 1 gayab ho jaata hai aur baaki bits same rehte hain (1100 & 1011 = 1000). Power of 2 mein sirf ek hi set bit hota hai, toh use hatane ke baad 0 bachega: `n > 0 && (n & (n - 1)) == 0`. Trap: `n > 0` check bhoolna. `0 & -1 = 0`, toh bina check ke 0 bhi "power of 2" ban jaayega.

```java run
public class Main {
    static int removeLastSetBit(int n) {
        return n & (n - 1);
    }

    static boolean isPowerOfTwo(int n) {
        return n > 0 && (n & (n - 1)) == 0; // n > 0 rules out 0 and negatives
    }

    public static void main(String[] args) {
        for (int n : new int[]{12, 7, 16}) {
            System.out.println(n + " -> " + removeLastSetBit(n) + ", power of two: " + isPowerOfTwo(n));
        }
        System.out.println("0 -> power of two: " + isPowerOfTwo(0));
    }
}
```

```output
12 -> 8, power of two: false
7 -> 6, power of two: false
16 -> 0, power of two: true
0 -> power of two: false
```

Time: O(1). Space: O(1).
:::

::: drill w-bit-count-set
@problem
Integer `n` mein kitne bits set (1) hain? Ise popcount bhi kehte hain. Java ke `Integer.bitCount` ke bina karo. Negative number ke liye uske 32-bit two's complement form ke bits gino.

| n (binary) | Output |
|---|---|
| 13 (1101) | 3 |
| 1024 (10000000000) | 1 |
| 0 | 0 |
| -1 (32 ones) | 32 |
@hint
Pichhli drill wali trick: `n & (n - 1)` har baar ek set bit hata deta hai. Kitni baar laga sakte ho jab tak `n` 0 na ho jaaye?
@solution
Simple tareeka: 32 baar `n & 1` check karo aur `n >>>= 1`. Brian Kernighan ka tareeka aur tez hai: loop utni hi baar chalta hai jitne set bits hain, kyunki `n &= n - 1` har iteration mein ek 1 mita deta hai. Loop condition `n != 0` rakho, `n > 0` nahi: negative number ka sign bit bhi gina jaana chahiye, aur `n > 0` pe -1 ke liye loop chalega hi nahi.

```java run
public class Main {
    static int countSetBits(int n) {
        int count = 0;
        while (n != 0) {   // "!= 0", not "> 0", so negatives work too
            n &= n - 1;    // drop the lowest set bit
            count++;
        }
        return count;
    }

    public static void main(String[] args) {
        for (int n : new int[]{13, 1024, 0, -1}) {
            System.out.println(n + " -> " + countSetBits(n));
        }
    }
}
```

```output
13 -> 3
1024 -> 1
0 -> 0
-1 -> 32
```

Time: O(number of set bits), worst case O(32). Space: O(1).
:::

::: drill w-bit-swap-xor
@problem
Do integer variables `a` aur `b` ki values swap karo, **bina teesra variable** liye, XOR se. Phir yahi trick ek array ke do indexes pe lagao, aur dhyaan rakho ki dono index same ho sakte hain.

| Input | Output |
|---|---|
| a = 5, b = 9 | a = 9, b = 5 |
| arr = [1, 2, 3], swap(0, 2) | [3, 2, 1] |
| arr = [3, 2, 1], swap(1, 1) | [3, 2, 1] (kuch nahi badla) |
@hint
XOR ki do properties: `x ^ x = 0` aur `x ^ 0 = x`. Teen XOR steps: `a ^= b; b ^= a; a ^= b;`
@solution
Step 1 ke baad `a = a ^ b`. Step 2: `b = b ^ (a ^ b) = a` (original a). Step 3: `a = (a ^ b) ^ a = b` (original b). Trap: agar dono "variables" ek hi memory location hain (array mein `i == j`), toh pehle hi step mein `x ^ x = 0` ho jaata hai aur value mit jaati hai. Isliye `i == j` pe kuch mat karo. Interview mein ye trick poochhte hain, lekin real code mein temp variable zyada readable hai.

```java run
import java.util.Arrays;

public class Main {
    static void swapInArray(int[] arr, int i, int j) {
        if (i == j) return; // x ^ x would wipe the value to 0
        arr[i] ^= arr[j];
        arr[j] ^= arr[i];
        arr[i] ^= arr[j];
    }

    public static void main(String[] args) {
        int a = 5, b = 9;
        a ^= b; // a = 5 ^ 9
        b ^= a; // b = 9 ^ (5 ^ 9) = 5
        a ^= b; // a = (5 ^ 9) ^ 5 = 9
        System.out.println("a = " + a + ", b = " + b);

        int[] arr = {1, 2, 3};
        swapInArray(arr, 0, 2);
        System.out.println(Arrays.toString(arr));
        swapInArray(arr, 1, 1);
        System.out.println(Arrays.toString(arr));
    }
}
```

```output
a = 9, b = 5
[3, 2, 1]
[3, 2, 1]
```

Time: O(1). Space: O(1).
:::

::: drill w-bit-print-binary
@problem
Ek non-negative integer `n` ka binary representation string mein banao, `Integer.toBinaryString` ke bina. Leading zeros nahi chahiye, aur 0 ka answer "0" hai.

| n | Output |
|---|---|
| 13 | 1101 |
| 10 | 1010 |
| 255 | 11111111 |
| 0 | 0 |
@hint
`n & 1` sabse right wala bit deta hai, `n >>= 1` use hata deta hai. Bits ulte order mein milenge, toh end mein reverse karo.
@solution
Loop mein last bit `n & 1` StringBuilder mein append karo aur `n >>= 1` karo jab tak `n > 0` hai. Bits right se left aate hain (13 → 1, 0, 1, 1), isliye end mein `reverse()`. Ye wahi "repeated division by 2" hai, bas `% 2` ki jagah `& 1` aur `/ 2` ki jagah `>> 1`. Trap: `n = 0` pe loop ek baar bhi nahi chalta aur empty string aati hai, toh use alag handle karo.

```java run
public class Main {
    static String toBinary(int n) {
        if (n == 0) return "0"; // the loop below would return ""
        StringBuilder sb = new StringBuilder();
        while (n > 0) {
            sb.append(n & 1); // lowest bit first
            n >>= 1;
        }
        return sb.reverse().toString();
    }

    public static void main(String[] args) {
        for (int n : new int[]{13, 10, 255, 0}) {
            System.out.println(n + " -> " + toBinary(n));
        }
    }
}
```

```output
13 -> 1101
10 -> 1010
255 -> 11111111
0 -> 0
```

Time: O(log n), har bit ek baar. Space: O(log n) string ke liye.
:::

::: drill w-bit-power-set
@problem
Distinct integers ka array diya hai. Uske **saare subsets** (power set) print karo, recursion ke bina, bitmask se. n elements ke `2^n` subsets hote hain.

Input: `[1, 2, 3]` → Output (mask 0 se 7 ke order mein):

| mask (binary) | Subset |
|---|---|
| 000 | [] |
| 001 | [1] |
| 010 | [2] |
| 011 | [1, 2] |
| 100 | [3] |
| 101 | [1, 3] |
| 110 | [2, 3] |
| 111 | [1, 2, 3] |
@hint
0 se `2^n − 1` tak har number ek subset hai: mask ka bit `j` set hai toh `arr[j]` subset mein hai.
@solution
n bits wala har mask "kaun sa element lena hai" ka ek unique choice hai, aur 0 se `(1 << n) − 1` tak saare choices cover ho jaate hain. Har mask ke liye j = 0..n−1 pe check karo `(mask >> j) & 1`, set hai toh `arr[j]` add karo. Trap: loop `mask <= (1 << n)` tak chala diya toh ek extra garbage subset aayega; sahi limit `mask < (1 << n)` hai. Aur ye sirf n ≤ ~20 tak practical hai (2^20 ≈ 10^6 subsets).

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static List<List<Integer>> powerSet(int[] arr) {
        int n = arr.length;
        List<List<Integer>> result = new ArrayList<>();
        for (int mask = 0; mask < (1 << n); mask++) {
            List<Integer> subset = new ArrayList<>();
            for (int j = 0; j < n; j++) {
                if (((mask >> j) & 1) == 1) subset.add(arr[j]); // bit j on -> take arr[j]
            }
            result.add(subset);
        }
        return result;
    }

    public static void main(String[] args) {
        for (List<Integer> s : powerSet(new int[]{1, 2, 3})) {
            System.out.println(s);
        }
    }
}
```

```output
[]
[1]
[2]
[1, 2]
[3]
[1, 3]
[2, 3]
[1, 2, 3]
```

Time: O(n · 2^n), har mask pe n bits check. Space: O(n · 2^n) saare subsets store karne ke liye.
:::

::: drill w-bit-xor-range
@problem
Do kaam karo, dono O(1) mein:
1. `1 ^ 2 ^ 3 ^ ... ^ N` nikaalo.
2. `L ^ (L+1) ^ ... ^ R` nikaalo.

| Query | Output |
|---|---|
| xor(1..5) | 1 |
| xor(1..6) | 7 |
| xor(1..7) | 0 |
| xor(1..8) | 8 |
| xor(3..6) | 4 |
| xor(4..8) | 8 |
@hint
1 se N tak ka XOR chhote N ke liye haath se likho (1, 3, 0, 4, 1, 7, 0, 8, ...). `N % 4` ke hisaab se pattern dikhega. Range ke liye prefix sums wala idea: f(R) ^ f(L − 1).
@solution
f(N) = 1 ^ 2 ^ ... ^ N ka pattern har 4 pe repeat hota hai:

| N % 4 | f(N) |
|---|---|
| 0 | N |
| 1 | 1 |
| 2 | N + 1 |
| 3 | 0 |

Range ke liye: f(R) mein 1..R hai aur f(L − 1) mein 1..L−1. XOR karne pe common part `x ^ x = 0` se cancel ho jaata hai, sirf L..R bachta hai. Bilkul prefix sum jaisa, bas minus ki jagah XOR. Trap: `f(L)` likh dena, `f(L − 1)` ki jagah: tab L khud bhi cancel ho jaayega.

```java run
public class Main {
    static int xorUpTo(int n) {
        switch (n % 4) {
            case 0: return n;
            case 1: return 1;
            case 2: return n + 1;
            default: return 0;
        }
    }

    static int xorRange(int l, int r) {
        return xorUpTo(r) ^ xorUpTo(l - 1); // 1..l-1 cancels out
    }

    public static void main(String[] args) {
        for (int n : new int[]{5, 6, 7, 8}) {
            System.out.println("xor(1.." + n + ") = " + xorUpTo(n));
        }
        System.out.println("xor(3..6) = " + xorRange(3, 6));
        System.out.println("xor(4..8) = " + xorRange(4, 8));
    }
}
```

```output
xor(1..5) = 1
xor(1..6) = 7
xor(1..7) = 0
xor(1..8) = 8
xor(3..6) = 4
xor(4..8) = 8
```

Time: O(1). Space: O(1).
:::
