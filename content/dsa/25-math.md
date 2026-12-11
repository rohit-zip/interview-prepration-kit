# Math & Number Theory

Interview mein olympiad wala number theory nahi aata. Aata hai ek chhota sa toolkit, kabhi poora question ban ke (Count Primes, Excel columns), kabhi bade question ke andar chhup ke (DP ka "answer mod 10^9 + 7", geometry mein slope, greedy mein median).

Is topic ke 12 questions in tricks pe chalte hain:

1. **GCD** (Euclid): `gcd(a, b) = gcd(b, a % b)`, aur usi se LCM aur reduced fractions.
2. **Primes**: ek number ke liye trial division √n tak; bahut saare primes chahiye toh **Sieve**.
3. **Modular arithmetic**: bina overflow ke bade answers, fast power, modular inverse.
4. **Counting**: factorial ke factors, nCr, stars & bars.
5. **Base conversion**: digits nikaalna, Excel columns, digital root.
6. **Geometry basics**: slope ko fraction rakho (double nahi), rectangle = 2D interval.
7. **Median**: absolute distances ka sum median pe minimum hota hai.

In sabke neeche ek cheez har jagah ghusti hai: **overflow**. Math questions ke zyada wrong answers algorithm se nahi, `int` ke 2.1 × 10^9 pe phatne se aate hain.

## GCD aur LCM: Euclid ka algorithm

GCD (greatest common divisor) = sabse bada number jo dono ko divide kare: gcd(48, 18) = 6. Brute force: `min(a, b)` se neeche ki taraf har d try karo. O(min(a, b)), aur a, b 10^9 hon toh khatam.

**Euclid ka observation:** `gcd(a, b) = gcd(b, a % b)`. Kyun? Jo d dono a aur b ko divide karta hai, woh `a % b = a − q·b` ko bhi divide karega (d ke do multiples ka difference bhi d ka multiple hai). Ulta bhi sach: jo b aur `a % b` ko divide kare, woh `a = q·b + (a % b)` ko bhi karega. Dono pairs ke **common divisors ka set ek hi hai**, toh maximum bhi same. Numbers chhote hote jaate hain; `b = 0` pe ruko, kyunki `gcd(a, 0) = a`.

```java
class GcdLcm {
    static long gcdRec(long a, long b) {
        return b == 0 ? a : gcdRec(b, a % b);
    }

    static long gcd(long a, long b) {       // iterative: same steps, no recursion stack
        while (b != 0) {
            long t = a % b;
            a = b;
            b = t;
        }
        return a;
    }

    static long lcm(long a, long b) {
        return a / gcd(a, b) * b;           // divide first: a * b can overflow even when the lcm fits
    }
}
```

`a < b` ho toh pehla step `a % b = a` deta hai, yaani pair apne aap swap ho jaata hai.

**O(log min(a, b)) kyun?** Maan lo `a ≥ b`. Agar `b ≤ a/2`, toh `a % b < b ≤ a/2`. Agar `b > a/2`, toh `a % b = a − b < a/2`. Dono cases mein `a % b < a/2`, aur do steps baad yahi remainder pair ka bada number banta hai. Har do steps mein aadha → logarithmic. Worst case consecutive Fibonacci numbers pe aata hai (har quotient 1), tab bhi `int` ke liye ~45 steps.

**LCM** = `a · b / gcd(a, b)`, lekin code mein **pehle divide, phir multiply**: `a / gcd * b`, warna product beech mein overflow kar sakta hai jabki LCM khud fit ho. Array ka gcd = left se fold, `g = gcd(g, x)`.

::: tip
Java mein `Math.gcd` nahi hai (C++ ke `std::gcd` jaisa). Teen line ka loop khud likho. Negative inputs pe pehle `Math.abs`, aur yaad rakho `gcd(0, 0) = 0`: usse divide karne se pehle check karo.
:::

## Primes: trial division aur Sieve

**Ek number prime hai ya nahi:** agar `n = a × b` aur `a ≤ b`, toh `a ≤ √n`. Matlab n composite hai toh √n tak koi divisor zaroor milega. Toh 2 se √n tak check karo: O(√n). Condition `i * i <= n` likho, `Math.sqrt` ka double nahi; n `int` max ke paas ho toh `(long) i * i`.

Isi loop se **prime factorization**: har i pe jab tak divide ho, divide karte raho. Loop ke baad n > 1 bacha toh woh khud prime hai (√n se bada prime factor zyada se zyada ek hi ho sakta hai).

```java
class Primes {
    static boolean isPrime(int n) {
        if (n < 2) return false;
        for (int i = 2; (long) i * i <= n; i++) {
            if (n % i == 0) return false;
        }
        return true;
    }

    static List<Integer> primeFactors(int n) {      // 360 -> [2, 2, 2, 3, 3, 5]
        List<Integer> res = new ArrayList<>();
        for (int i = 2; (long) i * i <= n; i++) {
            while (n % i == 0) {
                res.add(i);
                n /= i;
            }
        }
        if (n > 1) res.add(n);                      // what is left is one prime above sqrt
        return res;
    }
}
```

**n tak ke saare primes:** har number pe trial division ~O(n√n). Yahan **Sieve of Eratosthenes** aata hai. Ulta socho: primes dhoondhne ki jagah composites kaato.

1. `composite[]` mein sab false. 2 se chalo.
2. i abhi tak kata nahi → i prime hai. Uske multiples kaat do.
3. Kaatna `i * i` se shuru karo, `2i` se nahi. `k · i` jahan `k < i`: k ka koi prime factor `p ≤ k < i` hai, toh woh number p ke round mein pehle hi kat chuka. Isi wajah se kaatne ka kaam sirf `i * i <= n` tak chahiye; usse bade bache hue numbers apne aap prime hain.

Kaam kitna? Har prime p lagbhag n/p numbers kaatta hai: n(1/2 + 1/3 + 1/5 + 1/7 + ...). Primes ke reciprocals ka sum ~ln ln n ki speed se badhta hai, toh **O(n log log n)**, practically linear. 10^7 tak aaraam se chalta hai; memory O(n).

Range `[L, R]` ho jahan R 10^12 tak hai lekin `R − L` ~10^6, toh **segmented sieve**: √R tak ke primes normal sieve se nikaalo, phir sirf window `[L, R]` mein unke multiples kaato.

## Modular arithmetic: bade answers, chhote numbers

DP aur counting mein "answer modulo 10^9 + 7 return karo" bahut aata hai. Yahi number kyun?

- **Prime hai**, toh har non-zero number ka modular inverse hota hai (neeche).
- Do residues ka sum `< 2 × (10^9 + 7)`, jo `int` max (2,147,483,647) se chhota hai: addition `int` mein safe.
- Do residues ka product `< ~10^18`, jo `long` (~9.2 × 10^18) mein aata hai.

```text
(a + b) mod m = ((a mod m) + (b mod m)) mod m
(a * b) mod m = ((a mod m) * (b mod m)) mod m
(a - b) mod m = ((a mod m) - (b mod m) + m) mod m
(a / b) mod m != ((a mod m) / (b mod m)) mod m      <- division does NOT work like this
```

Matlab har step pe mod le sakte ho, final answer same aayega. Java mein multiplication: `(long) a * b % MOD`. Cast **operand** pe lagao: `(long) (a * b)` mein multiply `int` mein ho chuka, overflow bhi ho chuka; cast kuch nahi bachata.

**Negative mod:** Java ka `%` dividend ka sign leta hai: `-7 % 3 == -1`, 2 nahi. Subtraction ke baad result negative aa sakta hai. Fix: `((x % m) + m) % m`, ya seedha `Math.floorMod(x, m)`, jo hamesha `[0, m − 1]` deta hai. [Prefix Sum](#/topic/dsa-03) ke modulo questions mein ye dekha tha.

**Fast modular exponentiation.** [Recursion](#/topic/dsa-08) wala fast power, bas har multiply ke baad `% mod`. Iterative version exponent ke bits padhta hai: `3^13`, 13 = 1101₂, toh `3^13 = 3^8 · 3^4 · 3^1`. Base har step pe square hota hai; jis bit pe 1 hai, wahan result mein multiply. O(log exp).

```java
class ModMath {
    static final long MOD = 1_000_000_007L;

    // mod must be below ~3 * 10^9 so that mod * mod fits in a long.
    static long modPow(long base, long exp, long mod) {
        long result = 1;
        base = Math.floorMod(base, mod);    // base may be negative or larger than mod
        while (exp > 0) {
            if ((exp & 1) == 1) result = result * base % mod;   // this bit is set: take this power
            base = base * base % mod;                           // base^1, base^2, base^4, base^8, ...
            exp >>= 1;
        }
        return result;
    }

    static long modInverse(long b) {        // valid only when MOD is prime and b % MOD != 0
        return modPow(b, MOD - 2, MOD);
    }
}
```

**Modular inverse (Fermat).** Mod ke andar `a / b` ka matlab hai `a × b⁻¹`, jahan `b · b⁻¹ ≡ 1 (mod m)`. Fermat's little theorem: m prime ho aur b m ka multiple na ho, toh `b^(m−1) ≡ 1 (mod m)`. Ek b alag karo: `b · b^(m−2) ≡ 1`, toh **`b⁻¹ = b^(m−2) mod m`**: ek modPow call. m prime nahi hai toh ye nahi chalta (wahan extended Euclid, aur inverse tabhi exist karta hai jab `gcd(b, m) = 1`), lekin interviews mein m lagbhag hamesha 10^9 + 7 hota hai.

**Exponent khud bahut bada ho** (2000 digits ka array), toh use number mat banao. Digits left se lo: exponent ab tak `x` tha aur digit `d` aaya, toh naya exponent `10x + d`, aur

```text
a^(10x + d) = (a^x)^10 · a^d
```

Har digit pe running result ki 10th power aur `a^d`: do chhote modPow. Super Pow ka yahi core hai.

## Counting: factorial, nCr, stars & bars

**Factorial ke trailing zeros.** Har trailing zero ek factor 10 = 2 × 5 se aata hai. n! mein 2 ke factors 5 se kahin zyada hain (har doosra number even hai), toh zeros = **5 ke factors ki ginti**. 1..n mein 5 ke multiples `n/5` hain, har ek ek 5 deta hai; 25 ke multiples ek *extra* 5 dete hain (`n/25`), 125 wale ek aur. Total `n/5 + n/25 + n/125 + ...`, O(log₅ n). n! compute karne ka sawaal hi nahi: 21! hi `long` se bahar hai.

**nCr.** Teen tareeke, constraints dekh ke chuno:

| Tareeka | Kab | Cost |
|---|---|---|
| Pascal: `C(n, r) = C(n−1, r−1) + C(n−1, r)` | n ~1000 tak; koi bhi mod (prime ho ya na ho), division nahi | O(n · r) DP |
| Multiplicative: `res = res * (n − r + i) / i`, i = 1..r | Mod nahi hai aur answer `long` mein aata hai | O(r) |
| `fact[n] · invFact[r] · invFact[n−r] mod p` | n 10^5–10^6, prime mod, bahut saari queries | O(n) precompute, O(1) per query |

Pascal ka logic: n items mein se r chuno, toh aakhri item ya toh liya (baaki n−1 mein se r−1) ya nahi liya (n−1 mein se r). Yahi triangle [Basics](#/topic/dsa-01) mein banaya tha. Multiplicative wala har step pe exact divide hota hai, kyunki i consecutive numbers ka product `i!` se divisible hai. Teesre mein division hai, isliye Fermat: `invFact[n] = modPow(fact[n], p − 2)`, phir neeche `invFact[i − 1] = invFact[i] · i`.

**Stars & bars.** "n identical cheezein k logon mein baanto, kisi ko 0 bhi mil sakta hai": n stars aur k − 1 bars ek line mein lagao; bars stars ko k groups mein kaatte hain. Kul `n + k − 1` jagah, unmein se bars ki jagah chuno: **`C(n + k − 1, k − 1)`**. 4 toffee, 3 bachche: `**|*|*` = (2, 1, 1), `||****` = (0, 0, 4); answer `C(6, 2) = 15`. Sabko kam se kam ek chahiye toh pehle sabko ek de do, bache `n − k` baanto: `C(n − 1, k − 1)`.

## Base conversion aur digits

Decimal se base b: `n % b` sabse right digit deta hai, `n / b` use hata deta hai; digits ulte order mein aate hain, end mein reverse. Base b se decimal (Horner): left se right, `value = value * b + digit`. Base 10 mein yahi loop digit sum aur Reverse Integer chalata hai.

**Excel columns ka twist.** A = 1, ..., Z = 26, AA = 27. Base 26 jaisa dikhta hai, lekin isme **zero digit hai hi nahi**: digits 1..26 hain, 0..25 nahi. Isliye seedha `n % 26` fail hota hai: 26 pe `26 % 26 = 0` aata hai, jabki answer "Z" hai. Fix: har digit nikaalne se **pehle n mein se 1 ghatao**, taaki digit 0..25 range mein aa jaaye (0 → A, 25 → Z), phir normal `% 26` aur `/ 26`. Ulti direction (title → number) mein twist nahi: Horner with `c − 'A' + 1`.

**Digital root.** "Digits jodte raho jab tak ek digit na bache": 38 → 11 → 2. Trick: `10 ≡ 1 (mod 9)`, toh har `10^k ≡ 1`, isliye **har number apne digit sum ke barabar hai mod 9**. Digit sum lene se value mod 9 nahi badalti, aur end mein 1..9 ka ek digit bachta hai (n > 0 ho toh). Isse O(1) formula nikalta hai; practice mein khud nikaalo.

## Geometry basics: fractions aur 2D intervals

**Slope ko double mat banao.** Do points ka slope `dy / dx`. Double mein teen dikkatein: vertical line pe `dx = 0`; `0.0` aur `-0.0` HashMap mein alag keys hain; aur do alag slopes precision ki wajah se ek hi double ban sakte hain. Saaf tareeka: slope ko **reduced fraction** rakho. `g = gcd(|dy|, |dx|)`, phir `(dy/g, dx/g)`, aur sign ka ek convention (jaise dx hamesha positive; `dx = 0` ho toh `dy = 1`). Ab same slope = exactly same pair, jise HashMap key bana sakte ho (string, ya do ints ek `long` mein pack karke).

Teen points collinear hain ya nahi, bina divide kiye: **cross product** `(x2 − x1)(y3 − y1) == (y2 − y1)(x3 − x1)`. Coordinates 10^9 tak hon toh `long` mein.

**Rectangle overlap = 2D interval overlap.** Axis-aligned rectangles tab overlap karte hain jab x-projections overlap karein **aur** y-projections bhi. Ek bhi axis pe gap mila toh alag. Har axis pe [Intervals](#/topic/dsa-15) wala test: `max(starts) < min(ends)`; positive area chahiye toh strict `<`, kyunki sirf edge chhoona overlap nahi. Overlap ka area: `max(0, min(rights) − max(lefts)) × max(0, min(tops) − max(bottoms))`.

## Median: absolute distance ka minimum

Line pe points `a_1..a_n` hain; aisa x chuno jahan `Σ |x − a_i|` minimum ho. Yahi hai "har move mein ek element ±1, sabko barabar karo".

Answer: **median**. x ko right mein 1 khiskao. Jo L points x ke left mein hain unse distance 1 badhi, jo R points right mein hain unse 1 ghati: net change `L − R`. Jab tak right mein zyada points hain, right jaana faayde ka hai. Ruko wahan jahan dono taraf barabar hon: median (n even ho toh do middle elements ke beech koi bhi x).

Mean nahi, kyunki mean **squared** distance (`Σ (x − a_i)²`) minimise karta hai. `[1, 2, 3, 100]` pe mean 26.5 hai, lekin best x 2 aur 3 ke beech: ek outlier median ko nahi hilaata. Median sort se (O(n log n)) ya [Quickselect](#/topic/dsa-11) se O(n) average.

## Overflow: math questions ka asli dushman

`int` max ~2.1 × 10^9, `long` max ~9.2 × 10^18. Constraints padhte hi multiply karke dekho. Common jagahein:

- `n * (n + 1) / 2` jab n = 10^5: 5 × 10^9. `(long) n * (n + 1) / 2` likho.
- Sieve mein `i * i`: i 46341 ya usse bada hua toh `int` overflow.
- `Math.abs(Integer.MIN_VALUE)` khud negative hai.
- `Math.pow` double deta hai; 2^53 ke baad integers exact nahi rehte. Integer powers loop ya modPow se.
- Digits se number banana (`res * 10 + d`): Reverse Integer jaisa pehle check karo, `res > (Integer.MAX_VALUE - d) / 10`.

Production code mein `Math.addExact`, `Math.multiplyExact`, `Math.toIntExact`: overflow pe chupchaap galat number ki jagah `ArithmeticException`. Interview mein `long` aur ek line ka comment ("10^5 × 10^5 = 10^10, isliye long") kaafi hai.

::: interview
"Modulo 10^9 + 7" dekhte hi ek line bol do: "Har addition ke baad mod, multiplication `long` cast ke saath, subtraction ke baad `floorMod`, division aaya toh Fermat inverse." Interviewer samajh jaata hai ki tum saare jaal jaante ho.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| GCD, fraction simplify, "sabse bada common divisor" | Euclid `gcd(b, a % b)`, O(log) |
| LCM, "kab saath milenge", cycles align | `a / gcd(a, b) * b`, `long` mein |
| Ek number prime hai ya nahi, ya uske factors | Trial division `i * i <= n` tak, O(√n) |
| n tak saare primes, primes in range | Sieve of Eratosthenes, `i * i` se kaato |
| "Answer mod 10^9 + 7" | Har step pe mod, `(long) a * b % MOD`, subtraction pe `floorMod` |
| x^n jahan n bahut bada, mod ke saath | Fast power (binary exponentiation), O(log n) |
| Mod ke andar division, bade n pe nCr | Fermat inverse `b^(p−2)`, fact + invFact |
| Exponent digits ke array mein | Digit by digit: `res = res^10 · a^d` |
| n! ke trailing zeros | 5 ke factors: `n/5 + n/25 + ...` |
| Identical cheezein groups mein baantne ke tareeke | Stars & bars `C(n + k − 1, k − 1)` |
| Chhote n pe nCr, ya mod prime nahi | Pascal's triangle DP |
| Excel column, A = 1 wala base | Base 26, har step pe pehle `n − 1` |
| Digits ka sum baar baar, 9 se divisibility | `n ≡ digit sum (mod 9)`, digital root |
| Points ek line pe, same slope | Reduced fraction `(dy/g, dx/g)` + HashMap, double nahi |
| Rectangles overlap ya overlap area | Har axis pe interval overlap, dono sach |
| Sabko barabar karo ±1 moves se, line pe meeting point | Median |
| Bade products ya lambe sums | `long`, ya `Math.multiplyExact` |

## Pitfalls jo math questions mein fail karwaate hain

1. **Cast galat jagah:** `(long) (a * b)` overflow ke baad cast karta hai. `(long) a * b` likho.
2. **Negative mod:** `-7 % 3 == -1`. Subtraction ke baad `Math.floorMod` ya `+ m`.
3. **Mod ke andar seedha division:** `(a / b) % m` galat hai jab a, b pehle se mod ho chuke. Inverse chahiye.
4. **Exponent pe mod lagana:** `a^b mod m ≠ a^(b mod m) mod m`. Exponent ko `m − 1` se reduce karna sirf tab chalta hai jab m prime ho aur a m ka multiple na ho.
5. **Sieve mein `int i * i`** bada i aate hi negative ho jaata hai; aur "n se chhote" vs "n tak" mein off-by-one.
6. **0 aur 1 ko prime ginna.** Sieve 2 se shuru karo.
7. **Slope as double:** precision, `-0.0`, vertical line.
8. **Excel ka `n % 26 == 0` case:** `n − 1` bhoole toh 26 pe "A@" jaisa kachra.
9. **Absolute distance pe mean lena:** median chahiye.

::: tutorial count-primes
#### Problem (apne words mein)
Ek integer n diya hai (0 se 5 × 10^6 tak). Batao n se **strictly chhote** kitne prime numbers hain.

Example: n = 10 → 4 (2, 3, 5, 7). n = 2 → 0 (2 khud n se chhota nahi). n = 0 ya 1 → 0.

#### Brute force
Har x < n pe trial division `i * i <= x` tak. Upper bound O(n√n). Composites jaldi nikal jaate hain, lekin 5 × 10^6 se neeche ~3.5 lakh primes hain aur har prime pe √p (2000 tak) divisions: kul ~5 × 10^8 operations, TLE ki seema pe. Aur ek hi kaam (2 se divide, 3 se divide...) har number pe alag alag dohraaya ja raha hai.

#### Optimal intuition
Pattern: **Sieve of Eratosthenes**. Har number se "kya tu prime hai?" poochne ki jagah, har prime se kaho "apne multiples kaat do".

- `composite[x]` default false. i ko 2 se n − 1 tak chalao.
- `composite[i]` abhi bhi false hai → koi chhota prime i ko divide nahi karta → i prime hai, count karo.
- Uske multiples `i * i` se kaato (chhote multiples `k · i`, `k < i`, k ke prime factor ne pehle hi kaat diye).
- `i * i` `long` mein lo: i 5 × 10^6 tak jaata hai aur `int` mein `i * i` negative ho jaayega.

Counting aur kaatna ek hi loop mein: jab `i * i >= n`, inner loop chalta hi nahi, sirf count hota hai.

#### Dry run
n = 30. Kaatna sirf i = 2, 3, 5 pe hota hai (6 × 6 = 36 > 30):

| i | Kata hua? | Kaatna shuru | Kate gaye |
|---|---|---|---|
| 2 | nahi → prime | 4 | 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28 |
| 3 | nahi → prime | 9 | 9, 15, 21, 27 (12, 18, 24 dobara) |
| 4 | haan | – | skip |
| 5 | nahi → prime | 25 | 25 (10, 15, 20 pehle hi kat chuke) |
| 6..29 | – | 36+ ≥ 30 | kuch nahi, bas jo bache woh count |

Bache hue: 2, 3, 5, 7, 11, 13, 17, 19, 23, 29 → answer **10**.

#### Java code
```java
class Solution {
    public int countPrimes(int n) {
        if (n < 3) return 0;                          // no prime is below 2
        boolean[] composite = new boolean[n];         // composite[x] == true -> x is not prime
        int count = 0;
        for (int i = 2; i < n; i++) {
            if (composite[i]) continue;
            count++;                                  // no smaller prime divides i: it is prime
            for (long j = (long) i * i; j < n; j += i) {   // smaller multiples are already crossed
                composite[(int) j] = true;
            }
        }
        return count;
    }
}
```

#### Complexity
Time: O(n log log n) — har prime p ~n/p numbers kaatta hai, aur `Σ 1/p` ~ln ln n. Space: O(n) — boolean array.

#### Common mistakes
- `i < n` ki jagah `i <= n` ya array size n + 1 leke n ko bhi ginna: n = 7 pe 4 aata hai, sahi 3 hai.
- Upar jaisa har i pe kaatne wala loop, lekin `int j = i * i`: i = 46341 pe overflow, negative index aur `ArrayIndexOutOfBoundsException`.
- `Arrays.fill(isPrime, true)` wale version mein 0 aur 1 ko false karna bhoolna: count 2 zyada.
- Har i pe (prime ho ya nahi) multiples kaatna: answer sahi, lekin kaam kaafi badh jaata hai.
:::

::: tutorial find-greatest-common-divisor-of-array
#### Problem (apne words mein)
Ek integer array diya hai. Usme sabse chhota aur sabse bada number lo, aur un dono ka GCD return karo. Values 1 se 1000 tak, kam se kam 2 elements.

Example: `[2, 5, 6, 9, 10]` → gcd(2, 10) = 2. `[7, 5, 6, 8, 3]` → gcd(3, 8) = 1. `[3, 3]` → 3.

#### Brute force
Min aur max nikaalo, phir `d = min` se neeche 1 tak chalo; pehla d jo dono ko divide kare, wahi answer. O(n + min). Yahan values 1000 tak hain toh pass ho jaayega, lekin values 10^9 hon toh ek pair pe hi 10^9 iterations. Interviewer yahan Euclid hi sunna chahta hai.

#### Optimal intuition
Pattern: **Euclid's GCD**. Ek pass mein min aur max, phir `gcd(a, b) = gcd(b, a % b)` jab tak `b = 0` na ho jaaye; tab a answer hai.

Kyun sahi hai: a aur b ke common divisors wahi hain jo b aur `a % b` ke hain (`a % b = a − q·b`), toh GCD nahi badalta, bas numbers chhote hote jaate hain. Har do steps mein bada number kam se kam aadha hota hai: O(log min).

Order ki fikar nahi: `gcd(48, 180)` ka pehla step `48 % 180 = 48` deta hai, aur pair `(180, 48)` ban jaata hai.

#### Dry run
`nums = [48, 180, 75, 120]` → min = 48, max = 180.

| a | b | a % b | Next pair |
|---|---|---|---|
| 180 | 48 | 36 | (48, 36) |
| 48 | 36 | 12 | (36, 12) |
| 36 | 12 | 0 | (12, 0) |
| 12 | 0 | – | b = 0, answer **12** |

Check: 48 = 12 × 4, 180 = 12 × 15, aur 4, 15 ka koi common factor nahi.

#### Java code
```java
class Solution {
    public int findGCD(int[] nums) {
        int min = Integer.MAX_VALUE, max = Integer.MIN_VALUE;
        for (int x : nums) {
            min = Math.min(min, x);
            max = Math.max(max, x);
        }
        return gcd(max, min);
    }

    private int gcd(int a, int b) {
        while (b != 0) {          // gcd(a, b) == gcd(b, a % b)
            int t = a % b;
            a = b;
            b = t;
        }
        return a;                 // gcd(a, 0) == a
    }
}
```

#### Complexity
Time: O(n + log(min)) — ek pass min/max ke liye, phir Euclid. Space: O(1).

#### Common mistakes
- Poore array ka GCD nikaal dena: `[4, 6, 8]` pe woh 2 deta hai, jabki min/max ka gcd(4, 8) = 4.
- `min` / `max` ko 0 se initialise karna: `min = 0` reh gaya toh `gcd(max, 0) = max` aata hai.
- Recursive version mein `gcd(a % b, b)` likhna: b kabhi badalta hi nahi, base case `b == 0` tak pahunchte hi nahi, aur StackOverflowError.
- Brute force mein 1 se upar ki taraf chal ke pehla divisor return karna: woh hamesha 1 hai.
:::

::: tutorial factorial-trailing-zeroes
#### Problem (apne words mein)
Integer n diya hai (0 se 10^4). n! (n factorial) ke end mein kitne zeros hain? Follow-up: logarithmic time mein karo.

Example: n = 5 → 5! = 120 → 1. n = 10 → 3628800 → 2. n = 0 → 0! = 1 → 0.

#### Brute force
n! compute karo aur end ke zeros gino. `long` mein 20! tak hi fit hota hai; 21! overflow. BigInteger se 10^4! ~35,000 digits ka number hai: bekaar ka kaam. Thoda better: har k = 1..n mein 5 kitni baar divide karta hai, jodo: O(n log n), phir bhi n tak loop.

#### Optimal intuition
Pattern: **count factors of 5** (Legendre's formula). Har trailing zero ek 10 = 2 × 5 hai. n! mein 2 ke factors 5 se kahin zyada hain, toh zeros = 5 ke factors.

- 5 ke multiples (`n / 5`) ek ek 5 dete hain.
- 25 ke multiples ek **extra** 5 dete hain (`n / 25`), 125 ke ek aur (`n / 125`)...

Total `n/5 + n/25 + n/125 + ...`. Code mein `n /= 5` karke jodte jao: pehli baar `n/5`, phir `(n/5)/5 = n/25`, aur aise hi. Ye `p *= 5` wale loop se better hai, kyunki p ko bada karne mein overflow ka khatra hai, n ko chhota karne mein nahi.

#### Dry run
n = 130:

| Step | n after `n /= 5` | Kaun gine gaye | zeros |
|---|---|---|---|
| 1 | 26 | 5 ke 26 multiples: 5, 10, ..., 130 | 26 |
| 2 | 5 | 25 ke multiples ka extra 5: 25, 50, 75, 100, 125 | 31 |
| 3 | 1 | 125 ka teesra 5 | 32 |
| 4 | – | n = 1 < 5, ruk jao | **32** |

125 = 5³ teeno rows mein ek ek baar gina gaya: total 3, jitne 5 uske andar hain.

#### Java code
```java
class Solution {
    public int trailingZeroes(int n) {
        int zeros = 0;
        while (n >= 5) {
            n /= 5;            // multiples of 5, then of 25, then of 125, ...
            zeros += n;
        }
        return zeros;
    }
}
```

#### Complexity
Time: O(log₅ n) — har step n ko 5 se divide karta hai. Space: O(1).

#### Common mistakes
- Sirf `n / 5` lena: n = 25 pe 5 aata hai, sahi 6 (25 do 5 deta hai).
- n! compute karna: 21! pe `long` overflow, aur answer bina error ke galat.
- 10 ke multiples ginna (`n / 10`): 5! = 120 mein ek zero hai, `5 / 10 = 0`.
- `for (int p = 5; p <= n; p *= 5)`: n `int` max ke paas ho toh p overflow karke loop galat chalta hai.
:::

::: tutorial super-pow
#### Problem (apne words mein)
`a^b mod 1337` nikaalo. a ek positive int hai (2^31 − 1 tak), aur b ek bahut bada positive number hai jo uske digits ke array mein diya hai (2000 digits tak, leading zero nahi).

Example: a = 2, b = `[3]` → 8. a = 2, b = `[1, 0]` → 1024. a = 1, b = `[4, 3, 3, 8, 5, 2]` → 1.

#### Brute force
b ko number banao aur fast power lagao: 2000 digits `long` mein kya, kisi primitive mein nahi aate. a ko b baar multiply karna: 10^2000 steps. `BigInteger.modPow` se chal jaayega, lekin interviewer ka asli sawaal yahi hai ki bina BigInteger ke kaise karoge.

#### Optimal intuition
Pattern: **modular exponentiation + exponent ko digit by digit todna**.

b ke digits left se padho. Ab tak ke digits ka number x hai aur agla digit d aaya, toh exponent `10x + d` ban gaya:

```text
a^(10x + d) = (a^x)^10 · a^d
```

Matlab running `result = a^x` ko 10th power karo aur `a^d` se multiply, sab mod 1337 mein. Har digit pe do modPow calls jinke exponent ≤ 10 hain: constant kaam. Pehle `a %= 1337` karo, taaki multiplication chhote numbers pe ho.

1337 = 7 × 191 prime nahi hai, toh Fermat wala "exponent ko m − 1 se reduce karo" yahan seedha nahi lagta. Digit wala tareeka kisi bhi modulus pe chalta hai.

#### Dry run
a = 2, b = `[2, 3]`, yaani `2^23 mod 1337`:

| Digit d | Exponent so far | `result^10 mod 1337` | `a^d mod 1337` | New result |
|---|---|---|---|---|
| start | 0 | – | – | 1 |
| 2 | 2 | 1^10 = 1 | 2^2 = 4 | 1 × 4 = **4** |
| 3 | 23 | 4^10 = 1048576 → 368 | 2^3 = 8 | 368 × 8 = 2944 → **270** |

Check: 2^23 = 8388608 = 1337 × 6274 + 270. Answer **270**.

#### Java code
```java
class Solution {
    private static final int MOD = 1337;

    public int superPow(int a, int[] b) {
        long result = 1;                                  // a^(digits read so far)
        for (int d : b) {
            // a^(10x + d) = (a^x)^10 * a^d
            result = modPow(result, 10) * modPow(a, d) % MOD;
        }
        return (int) result;
    }

    private long modPow(long base, int exp) {
        long res = 1;
        base %= MOD;                                      // a can be up to 2^31 - 1
        while (exp > 0) {
            if ((exp & 1) == 1) res = res * base % MOD;
            base = base * base % MOD;
            exp >>= 1;
        }
        return res;
    }
}
```

#### Complexity
Time: O(L) — L = b ki length; har digit pe do modPow, dono exponent ≤ 10 (constant). Space: O(1).

#### Common mistakes
- Exponent pe mod lagana (`b mod 1337`): exponent ke liye ye rule hai hi nahi, `a^b mod m ≠ a^(b mod m) mod m`.
- Fermat ki tarah exponent ko 1336 se reduce karna: 1337 prime nahi hai, galat answer.
- a ko pehle mod na karna aur `int` mein multiply: `a * a` with a = 2^31 − 1 overflow.
- Digits right se left padhna lekin formula wahi `result^10 · a^d` rakhna: woh formula sirf left se right sahi hai.
:::

::: practice excel-sheet-column-title
@hint
Ye base 26 hai, lekin digits 1 se 26 tak chalte hain, 0 se 25 nahi. 26 pe `26 % 26` kya deta hai, aur use "Z" kaise banaoge?
@approach
Bijective base 26 (1-indexed digits). Har step pe:

1. `n--`: digit range 1..26 ko 0..25 pe shift karo.
2. `'A' + n % 26` = sabse right letter.
3. `n /= 26` aur repeat jab tak n > 0.
4. Letters ulte aaye hain, reverse karo.

Kyun chalta hai: `n = 26q + r` jahan r 1..26 hai. Toh `n − 1 = 26q + (r − 1)` aur `r − 1` 0..25 mein hai: `% 26` sahi letter deta hai aur `/ 26` sahi q. Example 701: `701 − 1 = 700`, 700 % 26 = 24 → Y, 700 / 26 = 26; `26 − 1 = 25`, 25 % 26 = 25 → Z, 25 / 26 = 0. Ulta padho: "ZY".

Time: O(log₂₆ n). Space: O(1) extra, output ke alaawa.

```java
class Solution {
    public String convertToTitle(int columnNumber) {
        StringBuilder sb = new StringBuilder();
        while (columnNumber > 0) {
            columnNumber--;                                  // digits are 1..26: shift to 0..25
            sb.append((char) ('A' + columnNumber % 26));
            columnNumber /= 26;
        }
        return sb.reverse().toString();
    }
}
```
:::

::: practice excel-sheet-column-number
@hint
Ye string ko decimal number banane jaisa hai, bas base 26. Left se right chalte hue naya digit aane pe purani value ka kya hota hai?
@approach
Horner's method. `result = result * 26 + (c − 'A' + 1)`, left se right. Yahan koi twist nahi, kyunki letter ki value 1..26 seedhi use ho rahi hai. Sabse bada input "FXSHRXW" = 2^31 − 1, toh `int` mein fit.

Time: O(L). Space: O(1).

```java
class Solution {
    public int titleToNumber(String columnTitle) {
        int result = 0;
        for (char c : columnTitle.toCharArray()) {
            result = result * 26 + (c - 'A' + 1);    // shift left one base-26 digit, add this one
        }
        return result;
    }
}
```
:::

::: practice max-points-on-a-line
@hint
Ek point fix karo. Baaki points mein se kaun kaun uske saath ek hi line pe hain? Unmein common kya hai, aur use bina double ke exactly kaise likhoge?
@approach
Anchor + slope as reduced fraction + HashMap.

1. Har anchor i ke liye ek naya `HashMap<slope, count>`.
2. Har j > i: `dx`, `dy` nikaalo, `g = gcd(|dx|, |dy|)` se divide karo (points distinct hain, toh g kabhi 0 nahi).
3. Sign ek jaisa karo: `dx < 0`, ya `dx == 0` aur `dy < 0`, toh dono negate. Ab vertical = `(0, 1)`, horizontal = `(1, 0)`.
4. Same anchor + same slope = same line. `best = max(best, count + 1)` (+1 anchor ka).

Sirf j > i kyun kaafi hai: jo line i aur kisi pehle wale point k se guzarti hai, woh k ke anchor pe pehle hi gin li gayi. n = 1 pe answer 1.

Time: O(n² log C), C = coordinate range (gcd ke liye). Space: O(n).

```java
class Solution {
    public int maxPoints(int[][] points) {
        int n = points.length, best = 1;
        for (int i = 0; i < n; i++) {
            Map<Long, Integer> slopes = new HashMap<>();
            for (int j = i + 1; j < n; j++) {
                int dx = points[j][0] - points[i][0];
                int dy = points[j][1] - points[i][1];
                int g = gcd(Math.abs(dx), Math.abs(dy));          // > 0: points are distinct
                dx /= g;
                dy /= g;
                if (dx < 0 || (dx == 0 && dy < 0)) {              // one sign convention per slope
                    dx = -dx;
                    dy = -dy;
                }
                long key = dx * 100_000L + dy;                     // |dy| <= 20000: pairs map to distinct keys
                int count = slopes.merge(key, 1, Integer::sum);
                best = Math.max(best, count + 1);                  // + 1 for the anchor
            }
        }
        return best;
    }

    private int gcd(int a, int b) {
        while (b != 0) {
            int t = a % b;
            a = b;
            b = t;
        }
        return a;
    }
}
```
:::

::: practice ugly-number
@hint
Agar n ke prime factors sirf 2, 3 aur 5 hain, toh unhe ek ek karke nikaalte jao. End mein kya bachna chahiye? Aur 0 ya negative n ka kya?
@approach
Repeated division.

1. `n <= 0` → false (warna n = 0 pe `0 % 2 == 0` hamesha sach, loop kabhi nahi rukega).
2. 2, 3, 5 har ek se jab tak divide ho, divide karo.
3. `n == 1` bacha toh ugly; koi aur prime factor tha toh woh bacha rahega.

1 ugly hai (koi prime factor nahi). Time: O(log n), har division n ko kam se kam aadha karta hai. Space: O(1).

```java
class Solution {
    public boolean isUgly(int n) {
        if (n <= 0) return false;
        for (int p : new int[]{2, 3, 5}) {
            while (n % p == 0) n /= p;      // strip every allowed prime factor
        }
        return n == 1;                       // anything left is another prime factor
    }
}
```
:::

::: practice add-digits
@hint
10 ko 9 se divide karo toh remainder 1 aata hai. Toh kisi number aur uske digit sum ka mod 9 mein kya rishta hai? Loop ki zaroorat hi nahi padegi.
@approach
Digital root. `n ≡ digit sum (mod 9)`, toh baar baar digit sum lene se value mod 9 nahi badalti. End mein ek digit d bachta hai jo 1..9 mein hai (n > 0 ho toh) aur `d ≡ n (mod 9)`.

1..9 mein aisa ek hi digit hai: `d = 1 + (n − 1) % 9`. Seedha `n % 9` nahi, kyunki 9, 18, 27 pe woh 0 deta hai jabki answer 9 hai. n = 0 → 0.

Time: O(1). Space: O(1).

```java
class Solution {
    public int addDigits(int num) {
        if (num == 0) return 0;
        return 1 + (num - 1) % 9;          // the digit in 1..9 that is congruent to num mod 9
    }
}
```
:::

::: practice rectangle-overlap
@hint
Dono rectangles ki "parchhai" x-axis pe dekho, phir y-axis pe. Overlap ke liye in dono parchhaiyon ke saath kya hona chahiye?
@approach
2D interval overlap. Rectangle `[x1, y1, x2, y2]` ka x-projection `[x1, x2]` aur y-projection `[y1, y2]` hai.

1. x pe overlap: `max(left edges) < min(right edges)`.
2. y pe overlap: `max(bottom edges) < min(top edges)`.
3. Dono sach → overlap.

Strict `<` kyunki positive area chahiye: sirf edge ya corner chhoona overlap nahi. Subtraction nahi ho raha, toh coordinates ±10^9 pe bhi overflow nahi. Zero-width rectangle (line) apne aap false deta hai.

Time: O(1). Space: O(1).

```java
class Solution {
    public boolean isRectangleOverlap(int[] rec1, int[] rec2) {
        boolean xOverlap = Math.max(rec1[0], rec2[0]) < Math.min(rec1[2], rec2[2]);
        boolean yOverlap = Math.max(rec1[1], rec2[1]) < Math.min(rec1[3], rec2[3]);
        return xOverlap && yOverlap;        // strict: touching edges have zero area
    }
}
```
:::

::: practice closest-prime-numbers-in-range
@hint
right 10^6 tak hai aur range ke saare primes chahiye: kaunsa tool? Phir sabse kam gap wala pair sirf kin primes ke beech ho sakta hai?
@approach
Sieve + scan.

1. `right` tak sieve banao (0 aur 1 ko composite mark karo).
2. `[max(left, 2), right]` ke primes increasing order mein dekho. Sabse kam gap hamesha **padosi** primes mein hota hai, toh sirf `prev` aur current compare karo.
3. Gap strictly chhota ho tabhi update: tie pe chhota num1 (pehla pair) bachta hai.
4. Do primes bhi na mile → `[-1, -1]`.

Optional: gap 2 ya kam mila toh ruk sakte ho; 2 aur 3 ke alaawa do primes ka gap 2 se kam ho hi nahi sakta.

Time: O(R log log R). Space: O(R).

```java
class Solution {
    public int[] closestPrimes(int left, int right) {
        boolean[] composite = new boolean[right + 1];
        composite[0] = true;
        composite[1] = true;                                  // right >= 1
        for (int i = 2; (long) i * i <= right; i++) {
            if (composite[i]) continue;
            for (int j = i * i; j <= right; j += i) composite[j] = true;
        }
        int[] ans = {-1, -1};
        int prev = -1, bestGap = Integer.MAX_VALUE;
        for (int x = Math.max(left, 2); x <= right; x++) {
            if (composite[x]) continue;
            if (prev != -1 && x - prev < bestGap) {           // strict: keep the smallest num1 on ties
                bestGap = x - prev;
                ans = new int[]{prev, x};
            }
            prev = x;
        }
        return ans;
    }
}
```
:::

::: practice minimum-moves-to-equal-array-elements-ii
@hint
Har move ek element ko 1 badhata ya ghatata hai, toh target t ka cost `Σ |nums[i] − t|` hai. Kaunsa t ye sum minimise karta hai: mean ya kuch aur?
@approach
Median minimises absolute distance.

1. Sort karo. Target = median.
2. Cost bahar se andar pairs mein gino: `nums[j] − nums[i]` (i = 0, j = n − 1, phir andar). Har pair ke liye unke beech ka koi bhi target same cost deta hai (unka gap), aur median har pair ke beech hai. Toh ye sum hi minimum hai.
3. `long` mein jodo; values ±10^9 hain.

Mean galat hai: `[1, 2, 3, 100]` pe mean 26.5, cost kahin zyada. Quickselect se median O(n) average mein bhi mil sakta hai.

Time: O(n log n). Space: O(1) extra, sort ke alaawa.

```java
class Solution {
    public int minMoves2(int[] nums) {
        Arrays.sort(nums);
        long moves = 0;
        for (int i = 0, j = nums.length - 1; i < j; i++, j--) {
            moves += (long) nums[j] - nums[i];     // any target between them costs exactly this gap
        }
        return (int) moves;                         // the problem guarantees the answer fits in an int
    }
}
```
:::

::: quiz
@q Euclid's algorithm se `gcd(84, 36)` kya hai, aur kitne `%` steps lagte hain jab tak b = 0 na ho?
@options
- 6, 3 steps
- 12, 2 steps
- 12, 3 steps
- 4, 2 steps
@answer 2
@explain `84 % 36 = 12` → (36, 12). `36 % 12 = 0` → (12, 0). Do steps, answer 12. Har do steps mein bada number kam se kam aadha hota hai, isliye Euclid O(log min(a, b)) hai.
:::

::: quiz
@q Sieve of Eratosthenes mein prime i ke multiples `i * i` se kaatna kyun shuru karte hain, `2 * i` se kyun nahi?
@options
- `k · i` jahan `k < i`, woh k ke kisi chhote prime factor ke round mein pehle hi kat chuka hai
- `i * i` hamesha prime hota hai
- `2 * i` se shuru karne pe galat answer aata hai
- Sirf memory bachaane ke liye
@answer 1
@explain `2i` se shuru karna bhi sahi answer deta hai, bas faltu kaam hai. `k < i` ho toh k ka ek prime factor `p ≤ k < i` hai, aur `k · i` p ke multiples kaat-te waqt hi kat gaya. Isi wajah se outer kaatna sirf `i * i <= n` tak chahiye.
:::

::: quiz
@q `100!` ke end mein kitne zeros hain?
@options
- 20
- 25
- 24
- 10
@answer 3
@explain `100/5 = 20` (5 ke multiples) + `100/25 = 4` (25, 50, 75, 100 ka extra 5) + `100/125 = 0` = 24. Sirf `n/5` lene pe 20 aata hai, jo 25 ke multiples ka doosra 5 bhool jaata hai.
:::

::: quiz
@q Java mein `-7 % 3` aur `Math.floorMod(-7, 3)` kya dete hain?
@options
- `-1` aur `2`
- `2` aur `-1`
- `-1` aur `-1`
- `1` aur `2`
@answer 1
@explain Java ka `%` dividend (−7) ka sign leta hai: `-7 = 3 × (−2) + (−1)`, toh −1. `Math.floorMod` hamesha `[0, m − 1]` deta hai: `-7 = 3 × (−3) + 2`, toh 2. Mod ke saath subtraction ke baad `floorMod` ya `+ m` lagao.
:::

::: quiz
@q `a` aur `b` dono `int` hain aur `0 ≤ a, b < MOD`. `(a * b) mod MOD` kaunsa expression sahi deta hai?
```java nocheck
final int MOD = 1_000_000_007;
long r = /* ? */;
```
@options
- `(long) (a * b) % MOD`
- `a * b % MOD`
- `(long) a * b % MOD`
- `(a % MOD) * (b % MOD) % MOD`
@answer 3
@explain Cast pehle operand pe lagta hai, toh multiplication `long` mein hota hai (product < 10^18, fit). Pehle option mein `a * b` `int` mein overflow ho chuka, cast baad mein kuch nahi bachata. Doosre aur chauthe mein bhi multiplication `int` mein hai: `a % MOD` int hi rehta hai, aur 10^9 × 10^9 int mein nahi aata.
:::

::: quiz
@q Excel column number 28 ka title kya hai?
@options
- "BB"
- "AB"
- "BA"
- "AZ"
@answer 2
@explain `28 − 1 = 27`, `27 % 26 = 1` → B, `27 / 26 = 1`. Phir `1 − 1 = 0`, `0 % 26 = 0` → A, `0 / 26 = 0`. Ulta padho: "AB". Check: A = 1, toh `1 × 26 + 2 = 28`.
:::

::: quiz
@q p prime hai aur b, p ka multiple nahi. `(a / b) mod p` kaise nikaaloge (a, b pehle se mod p ho chuke hain)?
@options
- `(a / b) % p`, seedha integer division
- `a * b^(p−1) mod p`
- `a * b^(p−2) mod p`
- `a * (1.0 / b) mod p`
@answer 3
@explain Fermat: `b^(p−1) ≡ 1 (mod p)`, toh `b · b^(p−2) ≡ 1`, yaani `b^(p−2)` hi `b⁻¹` hai. `b^(p−1)` toh 1 hai, usse multiply karna kuch nahi karta. Integer ya double division mod ke andar kaam nahi karta.
:::

::: quiz
@q `nums = [1, 2, 9, 10, 100]`. Har move mein kisi ek element ko 1 badha ya ghata sakte ho. Sabko barabar karne ke minimum moves?
@options
- 150 (mean 24 ke paas)
- 108
- 107
- 91
@answer 3
@explain Target = median = 9: `8 + 7 + 0 + 1 + 91 = 107`. Target 10 pe 108, target 24 pe 150. Absolute distance ka sum median pe minimum hota hai; mean outlier 100 ki taraf khinch jaata hai.
:::

::: quiz
@q 5 identical toffees 3 bachchon mein baantni hain, kisi ko 0 bhi mil sakti hai. Kitne tareeke?
@options
- 10
- 15
- 35
- 21
@answer 4
@explain Stars & bars: 5 stars aur 2 bars, kul 7 jagah, bars ki 2 jagah chuno: `C(7, 2) = 21`. Har bachche ko kam se kam ek chahiye hoti toh `C(4, 2) = 6`.
:::

::: quiz
@q Max Points on a Line mein slope ko HashMap key banana hai. Sabse safe choice kaunsi hai?
@options
- `(double) dy / dx`
- gcd se reduced `(dy/g, dx/g)`, sign normalise karke
- `(dy, dx)` jaisa hai waisa
- `Math.atan2(dy, dx)` ka angle
@answer 2
@explain Double aur angle mein precision, `-0.0` vs `0.0` aur vertical line ki dikkat hai. Bina reduce kiye `(2, 4)` aur `(1, 2)` alag keys ban jaayenge, aur bina sign normalise kiye `(1, 2)` aur `(−1, −2)` bhi. Reduced + normalised fraction exact hai.
:::

::: drill w-math-sieve
@problem
Ek number `n` diya hai. 2 se `n` tak ke saare prime numbers ki list banao, Sieve of Eratosthenes se. `n < 2` ho toh list khaali.

| n | Output |
|---|---|
| 30 | [2, 3, 5, 7, 11, 13, 17, 19, 23, 29] |
| 10 | [2, 3, 5, 7] |
| 1 | [] |
@hint
Har number pe trial division mat karo. Ek `boolean[] composite` rakho; har prime `p` ke multiples ko cross kar do, **`p * p` se shuru** karke.
@solution
Shuru mein sab "prime" maano. `p` = 2, 3, 4, ... jab tak `p * p <= n`: agar `p` abhi tak cross nahi hua toh woh prime hai, aur uske multiples `p*p, p*p + p, ...` composite. `p * p` se isliye ki `2p, 3p, ..., (p−1)p` ko chhote primes pehle hi cross kar chuke. Trap: `p * p` int mein overflow kar sakta hai jab n ~ 10^9 ke paas ho; loop condition `(long) p * p <= n` ya `p <= n / p` likhna safe hai.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static List<Integer> primesUpTo(int n) {
        List<Integer> primes = new ArrayList<>();
        if (n < 2) return primes;
        boolean[] composite = new boolean[n + 1];
        for (int p = 2; (long) p * p <= n; p++) {
            if (composite[p]) continue;
            for (int m = p * p; m <= n; m += p) composite[m] = true; // smaller multiples already crossed
        }
        for (int i = 2; i <= n; i++) if (!composite[i]) primes.add(i);
        return primes;
    }

    public static void main(String[] args) {
        System.out.println(primesUpTo(30));
        System.out.println(primesUpTo(10));
        System.out.println(primesUpTo(1));
    }
}
```

```output
[2, 3, 5, 7, 11, 13, 17, 19, 23, 29]
[2, 3, 5, 7]
[]
```

Time: O(n log log n). Space: O(n) boolean array.
:::

::: drill w-math-prime-factors
@problem
Ek positive integer `n` ke prime factors **multiplicity ke saath** chhote se bade order mein nikaalo (jaise 60 = 2 · 2 · 3 · 5). `n = 1` ka koi prime factor nahi.

| n | Output |
|---|---|
| 60 | [2, 2, 3, 5] |
| 360 | [2, 2, 2, 3, 3, 5] |
| 97 | [97] |
| 1 | [] |
@hint
`i = 2` se shuru karo; jab tak `i` divide kare, use list mein daalo aur `n /= i`. Loop sirf `i * i <= n` tak. Loop ke baad `n > 1` bacha toh woh khud prime hai.
@solution
Har `i` ko poora "nichod" do: `while (n % i == 0)` mein add karo aur divide karo. Isse ek composite `i` (jaise 4) kabhi divide nahi karega, kyunki uske prime factors (2) pehle hi nikal chuke. `i * i <= n` tak isliye ki agar `n` mein `sqrt(n)` se bada factor hai toh woh ek hi ho sakta hai aur woh prime hoga. Trap: loop ke baad bacha hua `n > 1` add karna bhoolna: 97 ya 2 · 97 jaise cases mein bada prime chhoot jaayega.

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static List<Integer> primeFactors(int n) {
        List<Integer> factors = new ArrayList<>();
        for (int i = 2; (long) i * i <= n; i++) {
            while (n % i == 0) { // squeeze out every copy of i
                factors.add(i);
                n /= i;
            }
        }
        if (n > 1) factors.add(n); // leftover is a prime bigger than sqrt(original n)
        return factors;
    }

    public static void main(String[] args) {
        for (int n : new int[]{60, 360, 97, 1}) {
            System.out.println(n + " -> " + primeFactors(n));
        }
    }
}
```

```output
60 -> [2, 2, 3, 5]
360 -> [2, 2, 2, 3, 3, 5]
97 -> [97]
1 -> []
```

Time: O(sqrt(n)). Space: O(log n) factors (har factor kam se kam 2 hai).
:::

::: drill w-math-spf
@problem
Bahut saari queries aayengi, har query ek number `x` (≤ 100) hai, aur har ek ka prime factorization chahiye. Har query pe `sqrt(x)` tak trial division slow hai jab queries lakhon mein hon. Ek baar precompute karke har query O(log x) mein answer karo.

| Query x | Output |
|---|---|
| 12 | [2, 2, 3] |
| 45 | [3, 3, 5] |
| 97 | [97] |
| 64 | [2, 2, 2, 2, 2, 2] |
@hint
Sieve ko thoda badlo: boolean ki jagah har number ka **smallest prime factor (SPF)** store karo. Phir `x` ko baar-baar `spf[x]` se divide karo.
@solution
`spf[i] = i` se shuru karo. Har prime `p` (jiska `spf[p] == p`) ke liye uske multiples `m` (p*p se) pe agar `spf[m]` abhi bhi `m` hai toh `spf[m] = p` set karo. Pehla prime jo `m` ko touch karta hai wahi uska smallest prime factor hai. Query: `while (x > 1) { add spf[x]; x /= spf[x]; }`. Har step mein x kam se kam aadha hota hai, isliye O(log x). Trap: `spf[m]` ko bina check ke overwrite karna: tab bada prime chhote wale ko replace kar dega (jaise 12 ka SPF 3 ho jaayega).

```java run
import java.util.ArrayList;
import java.util.List;

public class Main {
    static int[] buildSpf(int max) {
        int[] spf = new int[max + 1];
        for (int i = 0; i <= max; i++) spf[i] = i;
        for (int p = 2; p * p <= max; p++) {
            if (spf[p] != p) continue; // p is not prime
            for (int m = p * p; m <= max; m += p) {
                if (spf[m] == m) spf[m] = p; // keep the smallest prime only
            }
        }
        return spf;
    }

    static List<Integer> factorize(int x, int[] spf) {
        List<Integer> factors = new ArrayList<>();
        while (x > 1) {
            factors.add(spf[x]);
            x /= spf[x];
        }
        return factors;
    }

    public static void main(String[] args) {
        int[] spf = buildSpf(100);
        for (int x : new int[]{12, 45, 97, 64}) {
            System.out.println(x + " -> " + factorize(x, spf));
        }
    }
}
```

```output
12 -> [2, 2, 3]
45 -> [3, 3, 5]
97 -> [97]
64 -> [2, 2, 2, 2, 2, 2]
```

Time: precompute O(N log log N), har query O(log x). Space: O(N) SPF array.
:::

::: drill w-math-mod-pow
@problem
`a^b mod m` nikaalo, jahan `b` 10^9 jitna bada ho sakta hai. b baar multiply karna bahut slow hai, aur seedha `Math.pow` overflow aur precision dono kharab karta hai.

| a, b, m | Output |
|---|---|
| 2, 10, 1000000007 | 1024 |
| 2, 30, 1000000007 | 73741817 |
| 2, 1000000006, 1000000007 | 1 |
| 5, 3, 13 | 8 |
| 7, 0, 1 | 0 |
@hint
Binary exponentiation: `b` ko binary mein dekho. Har step mein base ko square karo, aur jab `b` ka current bit 1 ho tab result mein multiply karo. Sab kuch `long` mein, har multiply ke baad `% m`.
@solution
`a^13 = a^8 · a^4 · a^1` (13 = 1101). Toh loop mein: `b & 1` ho toh `result = result * base % m`; phir `base = base * base % m` aur `b >>= 1`. O(log b) steps. Do traps: (1) `result * base` do int-size numbers ka product hai jo int mein overflow karta hai, isliye `long` use karo (m < 2^31 ho toh long mein fit ho jaata hai). (2) `result = 1` se shuru mat karo, `1 % m` se karo, warna `m = 1` pe answer 1 aayega jabki sahi answer 0 hai. Teesri line Fermat ka little theorem dikhati hai: prime p ke liye `a^(p−1) mod p = 1`.

```java run
public class Main {
    static long modPow(long a, long b, long m) {
        long result = 1 % m; // handles m == 1
        long base = a % m;
        while (b > 0) {
            if ((b & 1) == 1) result = result * base % m; // this bit of b is on
            base = base * base % m;
            b >>= 1;
        }
        return result;
    }

    public static void main(String[] args) {
        final long MOD = 1_000_000_007L;
        System.out.println(modPow(2, 10, MOD));
        System.out.println(modPow(2, 30, MOD));
        System.out.println(modPow(2, MOD - 1, MOD)); // Fermat: a^(p-1) = 1 mod p
        System.out.println(modPow(5, 3, 13));
        System.out.println(modPow(7, 0, 1));
    }
}
```

```output
1024
73741817
1
8
0
```

Time: O(log b). Space: O(1).
:::

::: drill w-math-ncr-mod
@problem
`nCr mod p` nikaalo, jahan `p = 1_000_000_007` (prime) aur `n` 10^5 tak ho sakta hai, queries bahut saari. `r > n` ya `r < 0` ho toh answer 0.

| n, r | Output |
|---|---|
| 5, 2 | 10 |
| 10, 3 | 120 |
| 6, 0 | 1 |
| 4, 6 | 0 |
| 100, 50 | 538992043 |
| 1000, 500 | 159835829 |
@hint
`nCr = n! / (r! · (n−r)!)`. Factorials mod p precompute kar lo. Modulo mein divide nahi kar sakte, lekin p prime hai toh `x` ka inverse `x^(p−2) mod p` hai (Fermat).
@solution
`fact[i] = fact[i−1] · i mod p` precompute. Inverse factorials bhi precompute: `invFact[N] = fact[N]^(p−2)`, phir peeche ki taraf `invFact[i−1] = invFact[i] · i`. Ab har query `fact[n] · invFact[r] · invFact[n−r]` (har multiply ke baad `% p`), yaani O(1). Trap: `fact[n] / (fact[r] * fact[n-r]) % p` likhna. Modulo ke baad normal division galat hai (jaise 10 mod 7 = 3, 3 / 2 kya hoga?). Isliye modular inverse chahiye, aur woh tabhi exist karta hai jab p prime ho aur n < p.

```java run
public class Main {
    static final long MOD = 1_000_000_007L;
    static long[] fact, invFact;

    static long modPow(long a, long b) {
        long result = 1, base = a % MOD;
        while (b > 0) {
            if ((b & 1) == 1) result = result * base % MOD;
            base = base * base % MOD;
            b >>= 1;
        }
        return result;
    }

    static void precompute(int max) {
        fact = new long[max + 1];
        invFact = new long[max + 1];
        fact[0] = 1;
        for (int i = 1; i <= max; i++) fact[i] = fact[i - 1] * i % MOD;
        invFact[max] = modPow(fact[max], MOD - 2); // Fermat inverse
        for (int i = max; i > 0; i--) invFact[i - 1] = invFact[i] * i % MOD;
    }

    static long nCr(int n, int r) {
        if (r < 0 || r > n) return 0;
        return fact[n] * invFact[r] % MOD * invFact[n - r] % MOD;
    }

    public static void main(String[] args) {
        precompute(100_000);
        System.out.println(nCr(5, 2));
        System.out.println(nCr(10, 3));
        System.out.println(nCr(6, 0));
        System.out.println(nCr(4, 6));
        System.out.println(nCr(100, 50));
        System.out.println(nCr(1000, 500));
    }
}
```

```output
10
120
1
0
538992043
159835829
```

Time: precompute O(N + log p), har query O(1). Space: O(N) do arrays.
:::

::: drill w-math-divisor-count-sum
@problem
Positive integer `n` ke kitne divisors hain, aur un sabka sum kya hai? `n` 10^9 tak ho sakta hai, toh 1 se n tak loop nahi chalega.

| n | Divisors | Count | Sum |
|---|---|---|---|
| 12 | 1, 2, 3, 4, 6, 12 | 6 | 28 |
| 36 | 1, 2, 3, 4, 6, 9, 12, 18, 36 | 9 | 91 |
| 13 | 1, 13 | 2 | 14 |
| 1 | 1 | 1 | 1 |
@hint
Divisors jodiyon mein aate hain: `i` divide kare toh `n / i` bhi divisor hai. Isliye `i * i <= n` tak chalo. Perfect square pe dhyaan.
@solution
`i` = 1 se `sqrt(n)` tak: agar `n % i == 0` toh `i` aur `n / i` dono divisors. Count mein 2 jodo aur sum mein `i + n / i`. Trap: jab `i == n / i` (perfect square, jaise 36 mein 6), toh woh ek hi divisor hai; use do baar mat gino. Sum `long` mein rakho: n ~ 10^9 ke divisors ka sum int se bada ho sakta hai.

```java run
public class Main {
    static long[] countAndSum(int n) {
        long count = 0, sum = 0;
        for (long i = 1; i * i <= n; i++) {
            if (n % i != 0) continue;
            long j = n / i;
            if (i == j) { count += 1; sum += i; }   // perfect square: count once
            else { count += 2; sum += i + j; }
        }
        return new long[]{count, sum};
    }

    public static void main(String[] args) {
        for (int n : new int[]{12, 36, 13, 1}) {
            long[] r = countAndSum(n);
            System.out.println(n + " -> count " + r[0] + ", sum " + r[1]);
        }
    }
}
```

```output
12 -> count 6, sum 28
36 -> count 9, sum 91
13 -> count 2, sum 14
1 -> count 1, sum 1
```

Time: O(sqrt(n)). Space: O(1).
:::
