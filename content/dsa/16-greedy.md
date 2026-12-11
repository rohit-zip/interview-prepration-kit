# Greedy

Greedy ka funda ek line ka hai: **har step pe jo abhi sabse achha dikhe, woh le lo, aur us faisle ko kabhi wapas mat lo.** Na recursion tree, na memo table. Sahi order mein items dekho aur har item pe ek rule lagao. Isliye greedy solutions chhote hote hain: aksar ek sort aur ek loop, O(n log n).

Dikkat ye hai ki greedy **likhna** aasaan hai, **sahi** hona mushkil. Bahut saare greedy jo "obviously sahi" lagte hain, kisi chhote se input pe galat answer dete hain, aur interview mein woh input interviewer ke paas pehle se taiyaar hota hai. Is topic se do cheezein leke jaani hain:

1. Greedy ke common **shapes** pehchaanna: sort then pick, farthest reach, reset on failure, two passes, interval cover, monotonic stack, digit greedy, peeche se chalna.
2. Code likhne se **pehle** khud ko convince karna ki greedy sahi hai: pehle counterexample dhoondho, phir exchange argument ya "stays ahead" se ek chhota proof. Proof na bane toh DP pe shift ho jao.

[Intervals](#/topic/dsa-15) mein tum ek greedy dekh chuke ho: activity selection (sort by end, jo pehle khatam ho woh lo) aur uska exchange argument. Yahan wahi soch aur jagah lagayenge.

## Greedy kya hai: local best, no regret

Har greedy algorithm ke teen hisse hote hain:

1. **Order**: items kis order mein dekhoge? Kisi key se sort karke, left se right, ya peeche se.
2. **Rule**: har item pe kya faisla? Lo, chhodo, ya kisi ke saath jodo.
3. **No undo**: faisla ho gaya toh ho gaya. Peeche jaake badalna nahi.

Dukaandaar ka example lo. 30 rupaye change dena hai, coins {1, 2, 5, 10}. Woh sabse bade coin se shuru karta hai: 10, 10, 10. Kabhi nahi sochta "pehle 10 ki jagah 5 deta toh?" Ye greedy hai, aur Indian coins pe ye hamesha minimum coins deta hai.

Ab wahi rule coins {1, 3, 4} aur amount 6 pe chalao. Greedy 4 leta hai, phir 1, phir 1: **3 coins**. Lekin 3 + 3 = **2 coins**. Pehle step pe 4 lena local best tha, aur usi ne aage ka raasta kharab kar diya. Greedy ke paas "4 ki jagah 3 le lete hain" bolne ka option hi nahi tha.

Yahi greedy ki poori kahani hai: **local best hamesha global best nahi hota.** Kab hota hai, wahi pehchaanna seekhna hai.

## Greedy vs DP: kab peeche mud ke dekhna padta hai

DP (jo [DP I](#/topic/dsa-20) se shuru hoga) har step pe **saare choices** try karta hai aur sub-answers memo mein rakhta hai, taaki same kaam dobara na ho. Greedy har step pe **ek hi choice** karta hai. Toh greedy DP ka "lucky" special case hai: jab tum dikha sako ki saare choices mein se ek hamesha safe hai, toh baaki branches dekhne ki zaroorat hi nahi.

| | Greedy | DP | Backtracking |
|---|---|---|---|
| Har step pe | ek choice, pakki | saare choices, memo ke saath | saare choices, bina memo |
| Peeche jaana | kabhi nahi | sub-answers reuse | haan, undo karke |
| Typical time | O(n) / O(n log n) | O(n · choices), O(n²) | exponential |
| Galti ka nateeja | Wrong Answer | zyada time/memory | TLE |

Greedy kab kaafi nahi: jab aaj ka choice kal ke options ko aise badle ki "abhi best" wala choice baad mein nuksaan de. Coin change {1, 3, 4} yahi case hai. 0/1 knapsack bhi: sabse achhe value/weight ratio wala item lena galat ho sakta hai, kyunki items tod nahi sakte aur bacha hua space waste ho jaata hai. Wahi knapsack jahan items tod sakte ho (fractional), wahan ratio wala greedy perfect hai. Ek chhoti si condition (tod sakte ho ya nahi) greedy ko sahi ya galat bana deti hai.

::: tip
Rule of thumb: problem mein **"exact sum / minimum coins / count the ways / capacity mein max value, items nahi tootte"** jaisa kuch ho, toh pehle DP socho. **"Sort karke ek pass"** wala feel aaye aur ek choice doosre choices ko block na kare, toh greedy try karo, lekin chhote proof ke saath.
:::

## Do properties: greedy-choice aur optimal substructure

Textbooks greedy ke liye do properties bolti hain. Simple words mein:

- **Greedy-choice property**: koi na koi optimal answer aisa hai jo **tumhare greedy wale pehle choice** se shuru hota hai. Matlab pehla step lene se tum optimal se door nahi hote.
- **Optimal substructure**: pehla choice lene ke baad jo bacha hai, woh **same type ka chhota problem** hai, aur uska optimal answer + pehla choice = poore problem ka optimal answer.

Dono milke induction ban jaate hain: pehla step safe hai, bacha hua chhota problem hai, uska pehla step bhi safe, aur aise hi end tak. DP ko sirf optimal substructure chahiye, kyunki woh saare choices try karta hai. Greedy ko dono chahiye. Isliye greedy ke proof mein asli kaam greedy-choice property dikhana hota hai, aur uske liye do tools hain. Unse pehle ek step zero.

## Greedy ko sahi kaise sabit karein

### Step 0: counterexample hunting, code se pehle

Proof se pehle do minute apne hi greedy ko todne ki koshish karo. Rule socha? Ab uske dushman bano aur aisa chhota input dhoondho jahan woh galat ho:

- **Chhote inputs**: 2 se 4 elements, haath se saare cases.
- **Ties**: do items ki sort key barabar ho toh? Kya tie-break se answer badalta hai?
- **Extremes**: ek bahut bada item jo sab kha jaaye (jaise intervals mein `[1, 100]`), ya bahut saare chhote items.
- **"Best" ki alag definitions**: sabse bada, sabse chhota, sabse jaldi khatam, sabse sasta, ratio. Har ek pe ek tiny counterexample try karo. Jo bach jaaye, uspe proof socho.

Coin change {1, 3, 4} aur 6 yaad rakhna. "Greedy kab fail hota hai?" ka ye sabse famous jawab hai.

Practice ke waqt ek aur hathiyaar hai: **brute force ke saath random testing**. Chhote random inputs pe greedy aur exhaustive search (ya DP) dono chalao aur compare karo. Greedy ke bugs aise hi pakde jaate hain: sample tests pass, aur kisi 6 elements wale ajeeb input pe fail. Neeche wala program yahi karta hai: amounts 1 se 20 tak greedy aur DP ka answer milaata hai.

```java
class GreedyVsDp {
    // Greedy: always take the largest coin that still fits.
    static int greedyCoins(int[] coinsDesc, int amount) {
        int count = 0;
        for (int c : coinsDesc) {
            count += amount / c;
            amount %= c;
        }
        return amount == 0 ? count : -1;
    }

    // Exact minimum by DP (you will build this properly in the DP topics).
    static int dpCoins(int[] coins, int amount) {
        int[] best = new int[amount + 1];
        Arrays.fill(best, Integer.MAX_VALUE);
        best[0] = 0;
        for (int a = 1; a <= amount; a++) {
            for (int c : coins) {
                if (c <= a && best[a - c] != Integer.MAX_VALUE) best[a] = Math.min(best[a], best[a - c] + 1);
            }
        }
        return best[amount] == Integer.MAX_VALUE ? -1 : best[amount];
    }

    public static void main(String[] args) {
        int[] coins = {4, 3, 1};                       // largest first, for the greedy
        for (int amount = 1; amount <= 20; amount++) {
            int g = greedyCoins(coins, amount), d = dpCoins(coins, amount);
            if (g != d) System.out.println("amount " + amount + ": greedy " + g + ", optimal " + d);
        }
        // First line printed: "amount 6: greedy 3, optimal 2"
    }
}
```

### Tool 1: Exchange argument

Idea: maan lo koi optimal answer OPT hai jo greedy se alag hai. Pehli jagah dhoondho jahan dono alag hain. Ab OPT mein us jagah ki cheez ko **greedy wali cheez se exchange** kar do, aur dikhao ki answer **valid raha aur bura nahi hua**. Har aise swap ke baad OPT greedy ke thoda aur kareeb aa jaata hai, aur kabhi bura nahi hota. Toh greedy ka answer bhi optimal hai.

Classic example: **shortest job first**. Ek machine, n jobs, job i ko `t[i]` minute lagte hain. Har job ka waiting time = uske shuru hone tak ka time. Total waiting time minimum karna hai. Greedy rule: chhoti jobs pehle.

Proof, adjacent swap se. Kisi order mein do padosi jobs A aur B hain, A pehle chal rahi hai, aur `t[A] > t[B]` (ulta order). Dono ko swap kar do:

- A aur B se pehle wali jobs ka wait same rehta hai.
- Dono ke baad wali jobs ka wait bhi same, kyunki `t[A] + t[B]` utna hi hai.
- Pehle B ne `t[A]` extra wait kiya tha. Ab A `t[B]` extra wait karti hai.

Total wait `t[A] − t[B]` kam ho gaya. Matlab jis order mein ek bhi "ulta padosi pair" ho, woh optimal ho hi nahi sakta. Optimal order mein koi ulta pair nahi bachta, yaani woh sorted order hai.

Yahi technique Intervals ke activity selection mein lagi thi, aur yahan Assign Cookies, Two City Scheduling aur Maximum Units mein lagegi. Template yaad kar lo: **"OPT ka pehla alag choice greedy wale se badlo, dikhao answer valid hai aur bura nahi hua."**

### Tool 2: Greedy stays ahead

Doosra tareeka: dikhao ki **har step ke baad greedy ka partial answer kisi bhi doosri strategy ke partial answer se aage (ya barabar) hai.** Har step pe aage hai, toh end mein bhi aage hoga.

Activity selection pe dekho. Greedy ke chune intervals `g1, g2, ...` aur OPT ke `o1, o2, ...`, dono end ke order mein. Claim: har k ke liye `end(gk) <= end(ok)`. k = 1 pe sach hai, kyunki greedy ne sabse pehle khatam hone wala liya. Maan lo k pe sach hai. `o(k+1)` toh `ok` ke khatam hone ke baad shuru hota hai, yaani `gk` ke baad bhi, toh greedy ke paas `o(k+1)` lene ka option tha, aur usne usse bhi pehle (ya saath) khatam hone wala liya. Greedy kabhi OPT se peeche nahi rehta, isliye OPT se kam intervals bhi nahi chunta.

Jump Game II mein yahi argument chalega: k jumps ke baad greedy ki "farthest reach" kisi bhi jump sequence ki reach se kam nahi hoti.

::: interview
Interview mein formal proof nahi chahiye, lekin **ek-do line ka justification** zaroor chahiye. Achha jawab aisa sunta hai: "Sabse chhota cookie jo kaafi ho, main sabse kam greedy bachche ko deta hoon. Agar koi optimal answer use kisi aur ko deta hai, toh main dono cookies swap kar sakta hoon aur count kam nahi hoga, toh ye choice safe hai." Aur agar interviewer counterexample de de, toh ghabraao mat. "Achha, toh local choice safe nahi hai, ye DP banega" bolna bhi achha signal hai.
:::

## Greedy ke common shapes

Ab woh shapes jo baar baar aate hain. Question padhte hi inmein se kaunsa fit hota hai, ye pehchaan liya toh aadha kaam ho gaya.

### 1. Sort then pick

Items ko kisi key se sort karo, phir ek pass mein lo ya chhodo. Asli sawaal ek hi hai: **sort key kya hai?**

- **Assign Cookies**: dono arrays sort karo, aur sabse chhota cookie jo kaafi ho, sabse kam greedy bachche ko do. Tutorial neeche hai.
- **Boats to Save People** jaisa: sabse bhaari insaan ko sabse halke ke saath pair karne ki koshish, do pointers.
- **Two City Scheduling**: key na A ka cost hai na B ka. Key hai **farak**: "is insaan ko A bhejne se B ke muqable kitna bachta ya lagta hai". Jab har item ko do buckets mein se ek mein jaana ho aur buckets ka size fixed ho, toh difference (regret) se sort karo.

Sort key test karne ka tareeka: do aise items lo jinka order matter karta hai, aur exchange argument lagao. Jo key us swap ko justify kare, wahi sahi key hai.

### 2. Track the farthest reach

Array pe chalte hue ek variable rakho: "ab tak sabse door kahan tak pahunch sakte hain". Jump Game I mein bas check karo ki current index us reach ke andar hai ya nahi. Jump Game II mein ise **BFS levels** ki tarah socho:

```text
nums  = [2, 3, 1, 1, 4]
index    0  1  2  3  4

level 0: index 0            (start)
level 1: index 1..2         (index 0 se ek jump mein)
level 2: index 3..4         (level 1 se; farthest = 1 + 3 = 4)
```

Har level ek **contiguous range** hai. Current range khatam hote hi ek jump gino, aur agla range "ab tak ki farthest reach" tak. Graph BFS wali queue ki zaroorat hi nahi, kyunki levels range hain.

### 3. Reset on failure (Gas Station)

Circular route hai, har station pe gas milti hai aur agle station tak jaane mein kuch gas lagti hai. Kahan se shuru karein ki chakkar poora ho jaaye?

Brute force: har start se simulate karo, O(n²). Greedy observation ye hai: start `s` se chale aur station `i` ke baad tank negative ho gaya (i se i + 1 tak nahi pahunch sakte). Toh **s aur i ke beech ka koi bhi station `k` bhi start nahi ho sakta.** Kyun? s se chal ke k tak pahunchte waqt tank `>= 0` tha, warna pehle hi atak jaate. Matlab k pe tumhare paas **zero ya extra** fuel tha, aur us extra ke saath bhi i ke baad atak gaye. k se **khaali tank** ke saath shuru karoge toh wahin ya usse pehle atkoge. Isliye agla candidate seedha `i + 1` hai, beech wale sab skip. Har station ek hi baar dekha: O(n).

Aur agar poore route pe `total gas >= total cost` hai, toh answer exist karta hai, aur woh last reset wala start hi hai. Kyun, ye tutorial mein dekhenge.

### 4. Last-occurrence extension (Partition Labels)

Jab kisi character ka "dayra" uski **aakhri occurrence** tak jaata ho: pehle pass mein har character ka last index nikaalo. Doosre pass mein current part ka end `max(end, last[c])` se badhate jao. Index end pe pahunch jaaye toh part band. Ye asal mein Merge Intervals hi hai: har character ek interval `[first, last]` hai, aur merged blocks hi parts hain.

### 5. Two passes: left → right, phir right → left (Candy)

Jab har element pe **dono taraf ke constraints** hon (left padosi se zyada, right padosi se bhi zyada), toh ek pass mein dono sambhalna mushkil hai. Pehle pass mein sirf left constraint satisfy karo, doosre pass mein sirf right, aur har jagah dono ka `max` rakho. Har pass apne aap mein ek simple greedy hai, aur `max` dono ko saath satisfy karta hai bina kisi ko zaroorat se zyada diye.

### 6. Counting with sorted counts or a heap

Kai questions mein elements ki identity nahi, **frequencies** matter karti hain:

- **Hand of Straights**: sabse chhota bacha hua card kisi group ka **pehla** card hi ho sakta hai, kyunki usse chhota koi card hai hi nahi jo use beech mein rakhe. Ye forced move hai, choice hi nahi. TreeMap of counts ke saath sabse chhote se group banao.
- **Reduce Array Size to Half**: jin numbers ki frequency sabse zyada hai, unhe pehle hatao.
- **Unique frequencies**: frequencies sort karo aur bade se chhote ki taraf chalo, har ek ko "ab tak free sabse badi value" tak ghatao.

Heap tab aata hai jab har step pe "abhi ka max ya min" chahiye aur values badalti rehti hain, jaise Task Scheduler aur Reorganize String ([Heap](#/topic/dsa-14) mein dekh chuke ho).

### 7. Interval cover (taps, video stitching)

Range `[0, T]` ko **kam se kam intervals se poora dhakna** hai. Ye [Intervals](#/topic/dsa-15) wale activity selection ka ulta hai: wahan max non-overlapping chunne the, yahan min intervals se cover karna hai. Trick: har start point ke liye "yahan se shuru hone wala interval sabse door kahan tak jaata hai" nikaal lo. Ab ye bilkul Jump Game II hai: covered range khatam hone pe agla interval wahi lo jo sabse door le jaaye. Agar farthest aage badha hi nahi, toh beech mein gap hai: -1.

### 8. Monotonic stack + greedy (lexicographically smallest)

"Kuch characters ya digits hatao taaki result **sabse chhota** ho." Lexicographic order mein **aage wala character sabse zyada matter karta hai**, toh rule ye hai: naya chhota character aaye aur stack ke top pe bada character ho, toh bade ko hata do, agar hataane ki permission hai. [Stack & Queue](#/topic/dsa-10) wala Remove K Digits yahi tha: permission = `k > 0`. Remove Duplicate Letters mein permission ka matlab hai ki woh bada letter **aage phir aayega** (last occurrence check), toh abhi hata ke baad mein rakh sakte ho.

### 9. Digit greedy

Number ko bada ya chhota banana ho toh **sabse left wala digit pehle sudhaaro**, kyunki ek higher place pe +1 baaki saare lower places ke kul badlaav se zyada hota hai (100 > 99). Isi ek baat se teen questions nikalte hain:

- **Maximum 69 Number**: pehla 6 dhoondho, use 9 kar do.
- **Maximum Swap**: left se pehla digit jiske baad koi bada digit aata ho, use us bade digit se swap.
- **Monotone Increasing Digits**: jahan pehla "drop" ho, wahan left digit ghatao aur uske baad sab 9.

### 10. Working backwards

Kabhi aage se greedy confuse karta hai, aur peeche se saaf dikhta hai. Broken Calculator mein start se target tak pahunchna hai, operations ×2 aur −1. Aage se "kab double karun, kab ghataun?" ka jawab saaf nahi. Peeche se socho: ulte operations ÷2 aur +1 hain. Target odd hai toh ÷2 ho hi nahi sakta, toh move forced hai. Peeche se har step pe options kam hain, isliye greedy saaf ho jaata hai.

::: warn
Shape pehchaan lena proof nahi hai. "Ye sort then pick jaisa lag raha hai" sochke sort key guess mat karo. Har baar ek chhota counterexample try karo: Two City mein `costA` se sort karna, ya Maximum Units mein box count se sort karna, dono do-teen elements pe hi fail ho jaate hain.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Do lists, har item max ek baar match, zyada se zyada matches | Dono sort, two pointers, sabse chhota sufficient match |
| "Last index tak pahunch sakte ho?" | Ek `farthest` variable, index usse aage gaya toh false |
| Minimum jumps / steps, har jagah se ek range tak ja sakte ho | BFS levels as ranges (Jump Game II) |
| Circular route, har step pe net gain/loss, start dhoondho | Total check + tank negative pe reset |
| Har letter sirf ek part mein, zyada se zyada parts | Last occurrence + `end = max(end, last[c])` |
| Padosiyon se compare, dono taraf ka constraint | Do passes (left, right) + `max` |
| Consecutive numbers ke groups banao | Sorted counts (TreeMap), sabse chhote card se group |
| Kam se kam kitne hatao taaki aadha / unique ho | Frequencies sort karo, bade pehle |
| `[0, T]` ko minimum intervals se cover karo | Har start ka max reach + Jump Game II |
| Characters hatao, result lexicographically smallest | Monotonic stack + "ye aage phir milega?" check |
| Number ke digits badal ke max / min | Sabse left digit pehle; last occurrence, ya drop + 9s |
| Do operations (×2, −1), target tak minimum steps | Peeche se chalo (÷2, +1) |
| Har item do buckets mein se ek mein, buckets fixed size | Difference (regret) se sort |
| Fixed capacity, har item ek slot, max value | Value per slot se sort, bade pehle |
| `*` ya wildcard jo kai cheezein ban sakta hai | Ek number nahi, `[lo, hi]` range track karo |
| Unlimited buy/sell, max profit | Har uphill step ka profit jodo |
| Exact sum, minimum coins, items tod nahi sakte | Pehle counterexample dhoondho; aksar DP |

## Pitfalls jo greedy mein WA dilwaate hain

1. **Bina proof ke greedy.** "Sabse bada pehle" ya "sabse sasta pehle" natural lagta hai, isliye bina check kiye code kar dete hain. Code se pehle 2–3 element ka counterexample dhoondhne ki aadat daalo.
2. **Galat sort key.** Two City Scheduling mein `costA` se sort, Maximum Units mein `numberOfBoxes` se sort, Queue Reconstruction mein height ascending. Sab natural lagte hain, sab galat hain. Key ko exchange argument se justify karo.
3. **Ties ko ignore karna.** Barabar key wale items ka order kabhi answer badal deta hai: Queue Reconstruction mein same height pe chhota k pehle chahiye. Comparator mein second key socho.
4. **Reach updates mein off-by-one.** Jump Game II ka loop `n - 1` tak chalaya toh last index pe ek extra jump gin jaata hai. Taps / Video Stitching mein gap ka check `farthest <= i` hai, `<` nahi.
5. **Integer overflow.** Gas Station ka total `10^5 × 10^4 = 10^9` tak jaata hai, int mein bas fit hota hai. Maximum Units mein `10^6 × 1000`. Comparator mein `a - b` aur bade values: hamesha `Integer.compare`. Constraints dekh ke decide karo ki `long` chahiye ya nahi.
6. **Input mutate karna.** Can Place Flowers mein flowerbed array mein hi plant karna, ya input array ko sort karna. LeetCode pe chalta hai, interview mein poochh lo.
7. **Greedy jahan peeche mudna zaroori hai.** Coin change, 0/1 knapsack, longest increasing subsequence, "count the ways" wale sawaal: inmein local choice baad mein nuksaan deta hai. Wahan DP lagao ([DP I](#/topic/dsa-20) aur aage).

::: interview
Greedy question pe clean flow: (1) Brute force bolo (saare choices / saare orders). (2) Greedy rule bolo aur **bolke ek chhota counterexample try karo**: "ek chhota case dekhta hoon, `[..]` pe ye rule..." (3) Ek line ka justification: exchange ya stays ahead. (4) Phir code. Interviewer ko ye dikhna chahiye ki tumne guess nahi kiya, verify kiya.
:::

::: tutorial assign-cookies
#### Problem (apne words mein)
Har bachche ki ek "greed" value `g[i]` hai: use kam se kam itne size ka cookie chahiye, tabhi woh khush hoga. Har cookie ka size `s[j]` hai. Ek bachche ko zyada se zyada ek cookie milegi, aur ek cookie ek hi bachche ko. Zyada se zyada kitne bachche khush kar sakte ho?

Example: `g = [1, 2, 3]`, `s = [1, 1]` → 1 (dono cookies size 1 ki, sirf pehla bachcha khush). `g = [1, 2]`, `s = [1, 2, 3]` → 2.

#### Brute force
Har bachche ke liye try karo: ya toh use koi bhi bacha hua cookie do jo kaafi ho, ya use chhod do. Backtracking se saare assignments dekho aur max count lo. Har level pe m choices, toh worst case exponential. Bipartite matching se polynomial bhi ho jaata hai, lekin itni bhaari machinery ki zaroorat nahi.

#### Optimal intuition
Pattern: **sort both + match smallest**. Dono arrays sort karo. Sabse kam greedy bachche ko dekho aur cookies chhote se bade ki taraf dekho:

- Current cookie current bachche ke liye **chhota** hai → ye cookie kisi ke kaam ki nahi (baaki bachche toh aur zyada greedy hain). Phenk do, agla cookie.
- Cookie **kaafi** hai → isi bachche ko de do, dono aage badho.

Ye sahi kyun hai (exchange argument): maan lo `c` sabse chhota cookie hai jo sabse kam greedy bachche A ke liye kaafi hai. Koi optimal answer agar A ko koi aur cookie X deta hai aur `c` kisi bachche B ko, toh dono swap kar do: A ko `c` (kaafi hai), aur B ko X. X ≥ c (c sabse chhota tha) aur c B ke liye kaafi tha, toh X bhi kaafi hai. Count same raha. Agar OPT mein A ko kuch nahi mila, toh `c` B se leke A ko de do: count same. Toh "c → A" wala choice hamesha safe hai, aur baaki bacha problem same type ka chhota problem hai.

#### Dry run
`g = [5, 1, 3, 3]`, `s = [2, 1, 4, 3]`. Sort ke baad `g = [1, 3, 3, 5]`, `s = [1, 2, 3, 4]`.

| child (g) | cookie (s) | Kaafi? | Action | Khush |
|---|---|---|---|---|
| 0 (1) | 0 (1) | 1 ≥ 1 | do, dono aage | 1 |
| 1 (3) | 1 (2) | 2 < 3 | cookie phenko | 1 |
| 1 (3) | 2 (3) | 3 ≥ 3 | do, dono aage | 2 |
| 2 (3) | 3 (4) | 4 ≥ 3 | do, dono aage | 3 |
| 3 (5) | – | cookies khatam | ruko | 3 |

Answer **3**. Greed 5 wale bachche ke liye koi cookie bachi hi nahi, aur size 2 wali cookie kisi kaam ki nahi thi.

#### Java code
```java
class Solution {
    public int findContentChildren(int[] g, int[] s) {
        Arrays.sort(g);
        Arrays.sort(s);
        int child = 0, cookie = 0;
        while (child < g.length && cookie < s.length) {
            if (s[cookie] >= g[child]) child++;   // smallest cookie that is enough: give it to this child
            cookie++;                             // either used now, or too small for everyone left
        }
        return child;                             // number of children served
    }
}
```

#### Complexity
Time: O(n log n + m log m) — dono sorts; two-pointer pass O(n + m). Space: O(log n + log m) — primitive arrays ka sort (dual-pivot quicksort) ka recursion stack, aur koi extra nahi.

#### Common mistakes
- Sirf ek array sort karna, ya har bachche ke liye saari cookies scan karna: O(n · m), aur "kaunsi cookie" ka faisla galat ho sakta hai.
- Sabse kam greedy bachche ko **sabse badi** cookie de dena: badi cookie waste, jo kisi greedy bachche ke kaam aati.
- Cookie chhoti nikli toh `child++` kar dena. Bachcha wahi rehna chahiye, sirf cookie aage badhti hai.
- Ulta greedy (sabse badi cookie sabse greedy bachche ko, peeche se) bhi sahi hai, lekin dono pointers ki direction ek saath galat ki toh bugs aate hain. Ek direction pakdo.
:::

::: tutorial jump-game
#### Problem (apne words mein)
Ek array `nums` hai, tum index 0 pe khade ho. Index i se tum zyada se zyada `nums[i]` steps aage kood sakte ho (kam bhi). Batao aakhri index tak pahunch sakte ho ya nahi.

Example: `[2, 3, 1, 1, 4]` → true (0 → 1 → 4). `[3, 2, 1, 0, 4]` → false: har raasta index 3 pe atakta hai, jahan value 0 hai.

#### Brute force
Recursion: index i se har jump length 1 se `nums[i]` tak try karo. Memo ke bina exponential. Memo / DP ke saath: `good[i] = true` agar `i + 1 .. i + nums[i]` mein koi `good` index hai, peeche se bharo. O(n²) time, kyunki har index apni poori range dekhta hai. n = 10^4 pe 10^8 operations tak ja sakta hai.

#### Optimal intuition
Pattern: **track the farthest reach**. Key observation: **reachable indices hamesha ek prefix `[0, farthest]` hote hain.** Agar index i reachable hai aur `nums[i] = d`, toh `i + 1` se `i + d` tak sab reachable hain, beech mein koi gap nahi banta. Toh poora set yaad rakhne ki zaroorat nahi, sirf `farthest` kaafi hai.

Left se chalo:

- `i > farthest` → index i tak koi nahi pahunch sakta, aur jab i hi nahi pahunch sakte toh usse aage bhi nahi (har jump ka landing `<= farthest < i`). False.
- Warna `farthest = max(farthest, i + nums[i])`. `farthest >= n - 1` hote hi true.

Correctness ek line mein: `farthest` exactly "ab tak dekhe gaye reachable indices se max reach" hai, aur reachable set prefix hai, toh `i <= farthest` ka matlab hai i reachable hai.

(Same cheez peeche se: `goal = n - 1`, aur jo index `i + nums[i] >= goal` kare, woh naya goal. End mein `goal == 0` toh true.)

#### Dry run
`nums = [3, 2, 1, 0, 4]`:

| i | nums[i] | i ≤ farthest? | farthest after |
|---|---|---|---|
| 0 | 3 | 0 ≤ 0 | max(0, 3) = 3 |
| 1 | 2 | 1 ≤ 3 | max(3, 3) = 3 |
| 2 | 1 | 2 ≤ 3 | max(3, 3) = 3 |
| 3 | 0 | 3 ≤ 3 | max(3, 3) = 3 |
| 4 | 4 | **4 > 3** | – → **false** |

Har raasta index 3 pe hi khatam hota hai. Ab `[2, 3, 1, 1, 4]`: i = 0 pe farthest 2, i = 1 pe farthest `1 + 3 = 4 >= 4` → **true**.

#### Java code
```java
class Solution {
    public boolean canJump(int[] nums) {
        int farthest = 0;                                  // every index in [0, farthest] is reachable
        for (int i = 0; i < nums.length; i++) {
            if (i > farthest) return false;                // i is beyond everything reachable
            farthest = Math.max(farthest, i + nums[i]);
            if (farthest >= nums.length - 1) return true;  // last index is inside the reachable prefix
        }
        return true;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1).

#### Common mistakes
- Har `nums[i] == 0` pe false return kar dena. Zero tabhi problem hai jab koi usse **aage** kood na sake: `[2, 0, 0]` true hai.
- `i > farthest` ka check update ke **baad** karna: unreachable index ki reach bhi `farthest` mein jud jaati hai.
- Simulation mein hamesha sabse lamba jump lena ("jitna ho sake utna door"): `[2, 5, 0, 0]` pe 0 → 2 pe atak jaata hai, jabki 0 → 1 → 3 chalta hai. Farthest reach **saare** indices ka max hai, ek path nahi.
- n = 1: tum already last index pe ho, answer true. Loop pehle hi iteration mein sahi return karta hai.
:::

::: tutorial jump-game-ii
#### Problem (apne words mein)
Jump Game wala hi setup: index i se zyada se zyada `nums[i]` steps aage. Is baar guarantee hai ki last index tak pahunch sakte ho. **Kam se kam kitne jumps** mein pahunchoge?

Example: `[2, 3, 1, 1, 4]` → 2 (0 → 1 → 4). `[2, 3, 0, 1, 4]` → 2. `[0]` → 0 (already last index pe).

#### Brute force
DP: `dp[i]` = index i tak minimum jumps. `dp[0] = 0`, aur har i se `i + 1 .. i + nums[i]` tak `dp[j] = min(dp[j], dp[i] + 1)`. Ya graph banao (har i se uski range tak edges) aur BFS. Dono O(n · max jump), worst case O(n²).

#### Optimal intuition
Pattern: **BFS levels as ranges**. BFS mein level k = woh indices jo exactly k jumps mein pahunche. Jump Game wali observation se har level ek **contiguous range** hai: level 0 = `[0, 0]`, level 1 = `[1, nums[0]]`, aur level k+1 = level k ke end ke baad se level k ke kisi bhi index ki max reach tak.

Toh queue ki jagah do variables:

- `curEnd` = current level ka aakhri index.
- `farthest` = current level ke indices se sabse door kahan tak pahunch sakte hain (agle level ka end).

Left se chalo, `farthest` update karte raho. Jab `i == curEnd` ho jaaye, current level khatam: ek jump gino aur `curEnd = farthest`. Loop sirf `n - 2` tak, kyunki last index pe pahunch gaye toh wahan se jump nahi chahiye.

Correctness (stays ahead): k jumps ke baad reachable set exactly `[0, end_k]` hai, aur greedy `end_k` ko saare level-k indices ka max lekar exactly nikaalta hai. Koi bhi jump sequence k jumps mein `end_k` se aage nahi ja sakti. Toh jis pehle k pe `end_k >= n - 1` hota hai, wahi minimum hai. Ab "har baar sabse lamba jump lo" wala naive greedy kyun galat hai? Kyunki woh ek path follow karta hai. Hum poori range ka max dekhte hain, aur actual jump kis index se hua, woh baad mein decide hota hai.

#### Dry run
`nums = [2, 3, 1, 1, 4]`, n = 5, loop i = 0 se 3:

| i | nums[i] | farthest | i == curEnd? | jumps | curEnd |
|---|---|---|---|---|---|
| start | – | 0 | – | 0 | 0 |
| 0 | 2 | 2 | 0 == 0, level 0 khatam | 1 | 2 |
| 1 | 3 | 4 | no | 1 | 2 |
| 2 | 1 | 4 | 2 == 2, level 1 khatam | 2 | 4 |
| 3 | 1 | 4 | no | 2 | 4 |

Answer **2**. Level 1 = index 1..2, level 2 = index 3..4, last index level 2 mein hai.

#### Java code
```java
class Solution {
    public int jump(int[] nums) {
        int jumps = 0, curEnd = 0, farthest = 0;
        for (int i = 0; i < nums.length - 1; i++) {      // no jump needed from the last index
            farthest = Math.max(farthest, i + nums[i]);  // best reach from the current level
            if (i == curEnd) {                           // current level is exhausted: one more jump
                jumps++;
                curEnd = farthest;                       // next level ends here
            }
        }
        return jumps;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1).

#### Common mistakes
- Loop `i < n` tak chalana: jab `curEnd` exactly `n - 1` pe ho, last index pe ek extra jump gin jaata hai. `[1, 2]` pe answer 2 aata hai, sahi 1 hai. `[0]` pe 1 aata hai, sahi 0.
- "Har index se uska sabse lamba jump lo" wala greedy: `[2, 3, 1, 1, 4]` pe 0 → 2 → 3 → 4, yaani 3 jumps.
- `curEnd = farthest` har iteration pe kar dena, sirf level ke end pe nahi: jumps ki ginti bigad jaati hai.
- Agar problem reachability guarantee na kare, toh `i == curEnd` pe `farthest <= i` ka check chahiye, warna aage badhe bina bhi jumps gine jaate rehte hain aur galat answer aata hai. Taps aur Video Stitching mein yahi check lagta hai.
:::

::: tutorial gas-station
#### Problem (apne words mein)
n petrol pumps ek circle mein hain. Pump i pe `gas[i]` fuel milta hai, aur i se agle pump (i + 1, aur last se 0) tak jaane mein `cost[i]` lagta hai. Tank khaali leke kisi ek pump se shuru karna hai aur poora chakkar lagana hai. Woh starting index batao, ya -1 agar mumkin nahi. Answer agar hai toh unique hai.

Example: `gas = [1, 2, 3, 4, 5]`, `cost = [3, 4, 5, 1, 2]` → 3. `gas = [2, 3, 4]`, `cost = [3, 4, 3]` → -1 (total gas 9, total cost 10).

#### Brute force
Har start s se simulate karo: n steps, tank negative hua toh fail. O(n²). n = 10^5 pe 10^10 operations: TLE.

#### Optimal intuition
Pattern: **reset start on negative tank**. Har pump ka net `diff[i] = gas[i] − cost[i]`. Do facts:

1. **`sum(diff) < 0` → -1.** Poore chakkar mein jitna fuel milta hai, usse zyada lagta hai; kahin se bhi shuru karo, nahi hoga.
2. **Reset rule.** Start s se chale aur pump i ke baad tank pehli baar negative hua. Toh s se i tak ka koi bhi pump start nahi ho sakta: kisi k pe tum s se pahunche toh tank `>= 0` tha, aur us bonus ke saath bhi i ke baad atak gaye. Khaali tank se k pe shuru karoge toh aur pehle (ya wahin) atkoge. Toh agla candidate `i + 1`, aur tank 0.

Ek pass mein `total` aur `tank` dono jodo. End mein `total >= 0` toh last reset wala `start` hi answer hai.

Woh start sach mein kaam kyun karta hai? `start` se `n - 1` tak tank kabhi negative nahi hua (tabhi toh reset nahi hua). Wrap-around ke baad 0 se `start - 1` tak ka hissa failed segments se bana hai. Is hisse ka koi bhi **aakhri tukda** (kisi pump se `start - 1` tak) net negative hai, kyunki har failed segment beech mein `>= 0` tha aur end pe negative hua. Wrap ke baad pump j tak pahunch ke tank = `total − (j + 1 se start − 1 tak ka sum)`. Ghataaya gaya sum negative hai, toh tank `>= total >= 0`. Prefix sum ke graph mein dekho toh: start woh point hai jahan `diff` ka prefix sum sabse neeche (minimum) tha. Wahan se shuru karo toh graph us level se kabhi neeche nahi jaata.

#### Dry run
`gas = [1, 2, 3, 4, 5]`, `cost = [3, 4, 5, 1, 2]` → `diff = [-2, -2, -2, 3, 3]`.

| i | diff | total | tank (after adding) | tank < 0? | start |
|---|---|---|---|---|---|
| 0 | −2 | −2 | −2 | haan → reset, tank 0 | 1 |
| 1 | −2 | −4 | −2 | haan → reset | 2 |
| 2 | −2 | −6 | −2 | haan → reset | 3 |
| 3 | +3 | −3 | 3 | nahi | 3 |
| 4 | +3 | 0 | 6 | nahi | 3 |

`total = 0 >= 0` → answer **3**. Check: 3 se tank 3, 4 pe 3 + 3 = 6, phir 0, 1, 2 pe −2 −2 −2 = 0. Kabhi negative nahi.

#### Java code
```java
class Solution {
    public int canCompleteCircuit(int[] gas, int[] cost) {
        int total = 0, tank = 0, start = 0;
        for (int i = 0; i < gas.length; i++) {
            int diff = gas[i] - cost[i];
            total += diff;                 // whole-circle balance
            tank += diff;                  // balance since the current start
            if (tank < 0) {                // cannot reach i + 1 from start, nor from any pump in between
                start = i + 1;
                tank = 0;
            }
        }
        return total >= 0 ? start : -1;
    }
}
```

#### Complexity
Time: O(n) — ek pass. Space: O(1). `total` zyada se zyada `10^5 × 10^4 = 10^9` tak jaata hai, int mein fit.

#### Common mistakes
- `total` ka check bhool jaana: impossible case mein bhi koi `start` return ho jaata hai.
- Reset pe `start = i` likhna. Pump i khud bhi fail range mein hai, agla candidate `i + 1` hai.
- `tank` reset ke baad `total` ko bhi 0 kar dena. `total` poore circle ka hai, kabhi reset nahi hota.
- Har failed start ke baad `start + 1` se phir simulate karna (beech wale skip nahi kiye): wapas O(n²).
:::

::: tutorial partition-labels
#### Problem (apne words mein)
Lowercase letters ki ek string di hai. Use zyada se zyada tukdon mein kaato, aise ki har letter **sirf ek** tukde mein aaye. Tukdon ke sizes order mein return karo (tukde jodo toh original string wapas aani chahiye).

Example: `"abacdd"` → `[3, 1, 2]` (`"aba"`, `"c"`, `"dd"`). `"abab"` → `[4]`.

#### Brute force
Har position i pe check karo ki wahan kaat sakte hain ya nahi: left hisse ke letters aur right hisse ke letters mein koi common na ho. Har position pe dono sides scan karo: O(n²) (ya 26 · n prefix counts ke saath, lekin soch phir bhi "har cut alag se check"). Ya saare 2^(n−1) cut combinations try karo: exponential.

#### Optimal intuition
Pattern: **last occurrence extension**. Jis tukde mein letter c hai, woh kam se kam `last[c]` tak jaana chahiye, warna c ki aakhri copy doosre tukde mein chali jaayegi. Toh:

1. Pehle pass mein har letter ka last index.
2. Doosre pass mein current tukde ka `end = max(end, last[s[i]])`. Tukde mein jo bhi letter aata hai, woh end ko apni last occurrence tak kheench leta hai.
3. `i == end` → tukde ke andar ka koi letter aage nahi jaata, yahin kaato.

Ye earliest possible cut hai, aur earliest cut hamesha safe hai: tukda isse chhota ho hi nahi sakta (har letter ki last copy andar chahiye), aur yahan kaatne se aage ka problem same type ka chhota problem bachta hai. Har valid cut point greedy le leta hai, toh parts maximum. Intervals ki nazar se: har letter `[first, last]` interval hai, aur tukde = merged blocks.

#### Dry run
`s = "abaccbdeedf"` (index 0 se 10). Last index: a = 2, b = 5, c = 4, d = 9, e = 8, f = 10.

| i | s[i] | last[s[i]] | end | i == end? | Tukda |
|---|---|---|---|---|---|
| 0 | a | 2 | 2 | – | |
| 1 | b | 5 | 5 | – | |
| 2 | a | 2 | 5 | – | |
| 3 | c | 4 | 5 | – | |
| 4 | c | 4 | 5 | – | |
| 5 | b | 5 | 5 | haan | `"abaccb"`, size 6 |
| 6 | d | 9 | 9 | – | |
| 7 | e | 8 | 9 | – | |
| 8 | e | 8 | 9 | – | |
| 9 | d | 9 | 9 | haan | `"deed"`, size 4 |
| 10 | f | 10 | 10 | haan | `"f"`, size 1 |

Answer **[6, 4, 1]**.

#### Java code
```java
class Solution {
    public List<Integer> partitionLabels(String s) {
        int[] last = new int[26];
        for (int i = 0; i < s.length(); i++) last[s.charAt(i) - 'a'] = i;   // last index of each letter
        List<Integer> sizes = new ArrayList<>();
        int start = 0, end = 0;
        for (int i = 0; i < s.length(); i++) {
            end = Math.max(end, last[s.charAt(i) - 'a']);   // this part must reach the last copy of s[i]
            if (i == end) {                                 // no letter inside goes further: cut here
                sizes.add(end - start + 1);
                start = i + 1;
            }
        }
        return sizes;
    }
}
```

#### Complexity
Time: O(n) — do passes. Space: O(1) — 26 size ka array (output ke alaawa).

#### Common mistakes
- `end = last[c]` likhna, `max` ke bina: `"abba"` pe `b` aate hi end 2 ho jaata hai aur galat cut lagta hai.
- Size `end - start` likhna, `+ 1` ke bina.
- Size ki jagah substrings return karna, ya `start` update karna bhool jaana.
- Last index ki jagah first index ya counts use karna: tukde ki boundary sirf last occurrence se pata chalti hai.
:::

::: tutorial candy
#### Problem (apne words mein)
Bachche ek line mein khade hain, har ek ki `rating` hai. Har bachche ko kam se kam 1 candy deni hai, aur jis bachche ki rating apne **seedhe padosi** se zyada hai, use us padosi se zyada candies milni chahiye. Minimum total candies batao.

Example: `[1, 0, 2]` → 5 (candies `[2, 1, 2]`). `[1, 2, 2]` → 4 (`[1, 2, 1]`; barabar rating wale padosiyon pe koi rule nahi).

#### Brute force
Sabko 1 candy do, phir baar baar poori line scan karo: jahan bhi rule toot raha hai, wahan us bachche ki candy padosi + 1 kar do. Jab ek poora scan bina change ke ho jaaye, ruk jao. Sahi answer aata hai, lekin `[5, 4, 3, 2, 1]` jaisi girti line pe har scan sirf ek bachcha theek karta hai: O(n²).

#### Optimal intuition
Pattern: **two passes (left, right)**. Har bachche pe do alag constraints hain: left padosi wala aur right padosi wala. Dono ko alag alag greedy se sambhalo:

1. **Left pass** (left → right): `rating[i] > rating[i−1]` toh `c[i] = c[i−1] + 1`, warna 1. Ab har left constraint satisfied.
2. **Right pass** (right → left): `rating[i] > rating[i+1]` toh `c[i] = max(c[i], c[i+1] + 1)`. `max` isliye ki left pass ki zaroorat na toote.

Kyun minimum hai: left pass ka `c[i]` = i pe khatam hone wali badhti rating ki chain ki length. Is chain ki wajah se i ko kam se kam itni candies chahiye hi (har kadam pe +1 zaroori hai). Right se bhi waisa hi. Toh har bachche ko kam se kam `max(left, right)` chahiye, aur hum exactly utna hi dete hain. Aur ye assignment valid bhi hai: jahan `rating[i] > rating[i−1]` hai, wahan `rating[i−1]` ka right value 1 hai (woh apne right padosi se bada nahi), toh `c[i−1] = left[i−1] < left[i] <= c[i]`. Right side symmetric hai.

#### Dry run
`ratings = [2, 4, 3, 5, 2, 1]`:

| i | rating | left pass | right pass (i = 5 se 0) | final |
|---|---|---|---|---|
| 0 | 2 | 1 | 2 > 4? nahi → 1 | 1 |
| 1 | 4 | 2 (4 > 2) | 4 > 3 → max(2, 1 + 1) = 2 | 2 |
| 2 | 3 | 1 | 3 > 5? nahi → 1 | 1 |
| 3 | 5 | 2 (5 > 3) | 5 > 2 → max(2, 2 + 1) = **3** | 3 |
| 4 | 2 | 1 | 2 > 1 → max(1, 1 + 1) = **2** | 2 |
| 5 | 1 | 1 | last → 1 | 1 |

Total = 1 + 2 + 1 + 3 + 2 + 1 = **10**. Left pass ke baad index 4 (rating 2) aur index 5 (rating 1) dono ke paas 1 candy thi, jabki 2 > 1. Right pass ne pehle index 4 ko 2 diya, aur phir index 3 (rating 5 > 2) ko 3.

#### Java code
```java
class Solution {
    public int candy(int[] ratings) {
        int n = ratings.length;
        int[] candies = new int[n];
        Arrays.fill(candies, 1);
        for (int i = 1; i < n; i++) {                 // left neighbour rule
            if (ratings[i] > ratings[i - 1]) candies[i] = candies[i - 1] + 1;
        }
        for (int i = n - 2; i >= 0; i--) {            // right neighbour rule; keep what the left pass needed
            if (ratings[i] > ratings[i + 1]) candies[i] = Math.max(candies[i], candies[i + 1] + 1);
        }
        int total = 0;
        for (int c : candies) total += c;
        return total;
    }
}
```

#### Complexity
Time: O(n) — do passes. Space: O(n) — candies array. (Slopes gin ke O(1) space wala solution bhi hai, lekin interview mein do-pass hi expected hai.)

#### Common mistakes
- Ek hi pass mein dono padosi dekhna: girti line `[3, 2, 1]` pe pehle bachche ko pata hi nahi ki aage kitni lambi dhalaan hai.
- Right pass mein `max` ke bina `candies[i] = candies[i + 1] + 1` likhna: left pass ka bada value overwrite ho jaata hai aur left constraint toot jaata hai.
- Barabar rating ko barabar candies dena zaroori samajhna: `[1, 2, 2]` pe `[1, 2, 2]` (total 5) dena galat hai, `[1, 2, 1]` (total 4) allowed hai.
- Sabko 0 se shuru karna: har bachche ko kam se kam 1 chahiye.
:::

::: practice best-time-to-buy-and-sell-stock-ii
@hint
Jitni baar chaho khareedo-becho (ek waqt mein ek hi share). Ek bada uphill `1 → 5` ka profit, aur uske chhote steps `1 → 2 → 3 → 4 → 5` ke profits ka sum: dono compare karo.
@approach
Collect every uphill. Koi bhi trade (din i pe khareedo, din j pe becho) ka profit `p[j] − p[i]` beech ke daily differences ka sum hai. Negative differences sirf ghataate hain, toh koi bhi plan saare **positive** daily differences ke sum se zyada nahi kama sakta. Aur ye sum khud ek valid plan hai: har uphill din se pehle khareedo, us din becho.

1. `i = 1` se chalo.
2. `prices[i] > prices[i − 1]` toh farak profit mein jodo.

Time: O(n). Space: O(1).

```java
class Solution {
    public int maxProfit(int[] prices) {
        int profit = 0;
        for (int i = 1; i < prices.length; i++) {
            if (prices[i] > prices[i - 1]) profit += prices[i] - prices[i - 1];   // take every uphill step
        }
        return profit;
    }
}
```
:::

::: practice hand-of-straights
@hint
Sabse chhota bacha hua card kisi group mein kis position pe aa sakta hai? Usse chhota koi card hai hi nahi jo uske pehle aaye.
@approach
Sorted counts + consecutive groups. Sabse chhota card x kisi group ka pehla card hi ho sakta hai, toh group `x, x+1, ..., x+k−1` banana forced hai. Koi choice hi nahi, isliye greedy safe hai: ye group nahi ban sakta toh koi arrangement kaam nahi karega.

1. `hand.length % groupSize != 0` → false.
2. `TreeMap<card, count>` banao.
3. Jab tak map khaali nahi: `x = firstKey()`, aur `x` se `x + k − 1` tak har card ka count ek ghatao. Koi card missing → false. Count 0 ho toh key hata do.

Time: O(n log n) — har card ek baar ghatta hai, har operation O(log n). Space: O(n).

```java
class Solution {
    public boolean isNStraightHand(int[] hand, int groupSize) {
        if (hand.length % groupSize != 0) return false;
        TreeMap<Integer, Integer> count = new TreeMap<>();
        for (int card : hand) count.merge(card, 1, Integer::sum);
        while (!count.isEmpty()) {
            int first = count.firstKey();                     // smallest card must start a group
            for (int c = first; c < first + groupSize; c++) {
                Integer have = count.get(c);
                if (have == null) return false;               // a gap in the straight
                if (have == 1) count.remove(c);
                else count.put(c, have - 1);
            }
        }
        return true;
    }
}
```
:::

::: practice merge-triplets-to-form-target-triplet
@hint
Merge operation har position pe `max` leta hai, toh values sirf badhti hain. Jis triplet ki koi value target se badi hai, use kabhi bhi use kar sakte ho kya?
@approach
Filter + coverage. Jo triplet kisi bhi position pe target se bada hai, use liya toh woh position target se upar chali jaayegi aur kabhi neeche nahi aayegi: aise triplets phenk do. Bache hue "safe" triplets ko jitna chaho merge karo, koi value target se upar nahi jaayegi, toh sabko le lo. Ab bas ye dekhna hai ki teeno positions pe koi safe triplet target ki value **exactly** deta hai ya nahi.

1. Triplet ki koi value target se badi → skip.
2. Warna har position k pe `t[k] == target[k]` ho toh `got[k] = true`.
3. Teeno `got` true → true.

Time: O(n). Space: O(1).

```java
class Solution {
    public boolean mergeTriplets(int[][] triplets, int[] target) {
        boolean[] got = new boolean[3];
        for (int[] t : triplets) {
            if (t[0] > target[0] || t[1] > target[1] || t[2] > target[2]) continue;   // would overshoot: never use it
            for (int k = 0; k < 3; k++) {
                if (t[k] == target[k]) got[k] = true;                                  // this safe triplet supplies position k
            }
        }
        return got[0] && got[1] && got[2];
    }
}
```
:::

::: practice valid-parenthesis-string
@hint
`*` teen cheezein ban sakta hai: `(`, `)` ya kuch nahi. Toh "kitne `(` abhi khule hain" ek number nahi, ek range hai. Us range ka min aur max track karo.
@approach
Range of open counts. `lo` = khule `(` ki minimum possible ginti, `hi` = maximum. Har `*` range ko dono taraf ek se failata hai, aur beech ki har value possible rehti hai, isliye do numbers kaafi hain.

1. `(` → `lo++`, `hi++`. `)` → `lo--`, `hi--`. `*` → `lo--`, `hi++`.
2. `hi < 0` → sabse achhe case mein bhi `)` zyada hain: false.
3. `lo < 0` → `lo = 0` (negative ginti valid state nahi; matlab kisi `*` ko `)` ki jagah khaali maan lo).
4. End mein `lo == 0` → kisi choice se sab band ho sakte hain: true.

Brute force har `*` ke 3 options try karta hai (3^k), ya O(n²) DP. Greedy: Time O(n), Space O(1).

```java
class Solution {
    public boolean checkValidString(String s) {
        int lo = 0, hi = 0;                 // min and max possible number of unmatched '('
        for (char c : s.toCharArray()) {
            if (c == '(') {
                lo++;
                hi++;
            } else if (c == ')') {
                lo--;
                hi--;
            } else {                        // '*' can be ')', empty or '('
                lo--;
                hi++;
            }
            if (hi < 0) return false;       // too many ')' even if every '*' is '('
            if (lo < 0) lo = 0;             // an open count never goes below zero
        }
        return lo == 0;
    }
}
```
:::

::: practice increasing-triplet-subsequence
@hint
Do variables rakho: ab tak ka sabse chhota number, aur woh sabse chhota number jiske pehle usse chhota kuch aa chuka hai. Teesra kab milega?
@approach
Two smallest so far. `first` = ab tak ka minimum. `second` = sabse chhota value jo kisi length-2 badhti chain ka end hai. Koi `x > second` aaya → triplet mil gaya. Dono ko jitna ho sake chhota rakho, kyunki chhota tail aage zyada numbers ko accept karta hai (stays ahead).

Ek baarik baat: `first` baad mein kisi chhote number se update ho jaaye (jo `second` ke **baad** aaya), tab bhi `second` valid hai, kyunki uske pehle koi purana `first` tha.

1. `x <= first` → `first = x`.
2. Warna `x <= second` → `second = x`.
3. Warna → true.

Time: O(n). Space: O(1).

```java
class Solution {
    public boolean increasingTriplet(int[] nums) {
        int first = Integer.MAX_VALUE, second = Integer.MAX_VALUE;
        for (int x : nums) {
            if (x <= first) first = x;            // smallest value so far
            else if (x <= second) second = x;     // smallest value with something smaller before it
            else return true;                     // x > second > some earlier first
        }
        return false;
    }
}
```
:::

::: practice queue-reconstruction-by-height
@hint
Kisi insaan ka k sirf usse lambe ya barabar logon ko ginta hai. Chhote log kahin bhi khade hon, uska k nahi badalta. Toh pehle kinhe line mein khada karoge?
@approach
Sort + insert by index. Sort: height **descending**, same height pe k **ascending**. Phir har insaan ko list mein index k pe insert karo.

Kyun chalta hai: jab p ko daal rahe ho, list mein pehle se baithe sab log p se lambe hain, ya same height ke hain jinka k chhota hai (unhe p ke aage hi hona hai). Toh p ke aage exactly k log chahiye → index k. Baad mein aane wale sab p se chhote hain, woh p ke aage aa bhi jaayein toh p ki ginti nahi badalti.

Time: O(n²) — list mein n inserts, har ek O(n). Space: O(n).

```java
class Solution {
    public int[][] reconstructQueue(int[][] people) {
        // Tallest first; among equal heights, smaller k first.
        Arrays.sort(people, (a, b) -> a[0] != b[0] ? Integer.compare(b[0], a[0]) : Integer.compare(a[1], b[1]));
        List<int[]> queue = new ArrayList<>();
        for (int[] p : people) queue.add(p[1], p);   // everyone already placed is >= p, so index k is exact
        return queue.toArray(new int[0][]);
    }
}
```
:::

::: practice minimum-number-of-taps-to-open-to-water-a-garden
@hint
Tap i interval `[i − r, i + r]` ko paani deta hai. Har left point ke liye "yahan se sabse door kahan tak" nikaal lo. Ab ye kaunsa purana sawaal ban gaya?
@approach
Interval cover → Jump Game II. Garden `[0, n]` ka covered hissa `[0, curEnd]` hai. Agla tap aisa hona chahiye jo `curEnd` tak ya usse pehle shuru ho; unmein se jo sabse door tak jaaye, wahi lo, kyunki woh baaki sab ko dominate karta hai (stays ahead).

1. `reach[l]` = un taps ka max right end jinka left end (0 pe clamp karke) l hai. Right end n pe clamp.
2. `i = 0` se `n − 1` tak chalo, `farthest = max(farthest, reach[i])`.
3. `i == curEnd` → covered hissa yahin khatam. `farthest <= i` → gap, -1. Warna `taps++`, `curEnd = farthest`.

Time: O(n). Space: O(n).

```java
class Solution {
    public int minTaps(int n, int[] ranges) {
        int[] reach = new int[n + 1];                 // reach[l] = farthest right end of a tap starting at l
        for (int i = 0; i <= n; i++) {
            int l = Math.max(0, i - ranges[i]);
            int r = Math.min(n, i + ranges[i]);
            reach[l] = Math.max(reach[l], r);
        }
        int taps = 0, curEnd = 0, farthest = 0;
        for (int i = 0; i < n; i++) {                 // Jump Game II over positions 0..n
            farthest = Math.max(farthest, reach[i]);
            if (i == curEnd) {                        // watered part ends here: open one more tap
                if (farthest <= i) return -1;         // nothing reaches past i: a dry gap
                taps++;
                curEnd = farthest;
            }
        }
        return taps;
    }
}
```
:::

::: practice lemonade-change
@hint
5 ka note dono tarah ke change mein kaam aata hai, 10 ka sirf 20 ke change mein. Toh 20 ka change dete waqt kaunsa combination pehle try karoge?
@approach
Greedy change making. 5 aur 10 ke notes gino. 5 aaya → rakh lo. 10 aaya → ek 5 wapas do. 20 aaya → **pehle 10 + 5**, nahi toh 5 + 5 + 5. Kyun: do 5 ke notes woh sab kar sakte hain jo ek 10 kar sakta hai, ulta nahi. Toh 10 kharch karke 5 bachaana kabhi nuksaan nahi karta (exchange argument).

Time: O(n). Space: O(1).

```java
class Solution {
    public boolean lemonadeChange(int[] bills) {
        int fives = 0, tens = 0;
        for (int b : bills) {
            if (b == 5) {
                fives++;
            } else if (b == 10) {
                if (fives == 0) return false;
                fives--;
                tens++;
            } else {                                   // 20: spend a 10 first, fives are more flexible
                if (tens > 0 && fives > 0) {
                    tens--;
                    fives--;
                } else if (fives >= 3) {
                    fives -= 3;
                } else {
                    return false;
                }
            }
        }
        return true;
    }
}
```
:::

::: practice two-city-scheduling
@hint
Socho sabko pehle city B bhej diya. Ab exactly n logon ko A mein shift karna hai. Kisko shift karne se sabse zyada bachat hogi?
@approach
Sort by cost difference. Base cost = sabka `costB`. Insaan i ko A bhejne se total `costA − costB` badalta hai. Toh sabse chhote n differences wale A mein jaayein. Exchange: agar koi bada difference wala A mein hai aur chhota difference wala B mein, toh dono swap karne se cost kam ya barabar hoti hai.

1. `costA − costB` se ascending sort.
2. Pehle n → A, baaki n → B.

Time: O(n log n). Space: O(1) extra, sort ke alaawa.

```java
class Solution {
    public int twoCitySchedCost(int[][] costs) {
        // Smallest (costA - costB) first: these people save the most by going to A.
        Arrays.sort(costs, (x, y) -> Integer.compare(x[0] - x[1], y[0] - y[1]));
        int half = costs.length / 2, total = 0;
        for (int i = 0; i < costs.length; i++) total += i < half ? costs[i][0] : costs[i][1];
        return total;
    }
}
```
:::

::: practice wiggle-subsequence
@hint
Barabar values ko ignore karo aur graph ke peaks aur valleys gino. Har direction change ek aur element deta hai.
@approach
Count direction changes. Kisi bhi badhte (ya girte) run mein se uska **extreme** element (peak ya valley) lena andar ke kisi element se kabhi bura nahi, kyunki woh agle step ke liye sabse zyada jagah chhodta hai. Toh answer = 1 + non-zero differences ke sign kitni baar badle (pehla non-zero difference bhi ek change gina jaata hai).

1. `prevDiff = 0`, `count = 1`.
2. Har `diff = nums[i] − nums[i−1]`: `(diff > 0 && prevDiff <= 0) || (diff < 0 && prevDiff >= 0)` → `count++`, `prevDiff = diff`.

Zero difference pe kuch nahi. Same cheez `up` / `down` do variables se bhi likh sakte ho (`up = down + 1` jab badha, `down = up + 1` jab gira).

Time: O(n). Space: O(1).

```java
class Solution {
    public int wiggleMaxLength(int[] nums) {
        int count = 1, prevDiff = 0;
        for (int i = 1; i < nums.length; i++) {
            int diff = nums[i] - nums[i - 1];
            if ((diff > 0 && prevDiff <= 0) || (diff < 0 && prevDiff >= 0)) {   // direction changed
                count++;
                prevDiff = diff;
            }
        }
        return count;
    }
}
```
:::

::: practice maximum-units-on-a-truck
@hint
Truck mein har box ek hi jagah leta hai, chahe usmein kitne bhi units hon. Toh ek jagah ka sabse achha istemaal kaunsa box karta hai?
@approach
Sort by value density. Har box ka "weight" 1 hai, toh ye unit-weight knapsack hai, aur wahan greedy safe hai: agar koi kam units wala box liya aur zyada units wala chhoda, toh dono swap karne se answer badhta hai ya barabar rehta hai.

1. `unitsPerBox` descending sort.
2. Har type se `min(truckSize, count)` boxes lo, jagah ghatao, jagah khatam toh ruko.

Max answer `10^6 × 1000 = 10^9`, int mein fit. Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int maximumUnits(int[][] boxTypes, int truckSize) {
        Arrays.sort(boxTypes, (a, b) -> Integer.compare(b[1], a[1]));   // most units per box first
        int units = 0;
        for (int[] type : boxTypes) {
            int take = Math.min(truckSize, type[0]);
            units += take * type[1];
            truckSize -= take;
            if (truckSize == 0) break;
        }
        return units;
    }
}
```
:::

::: practice can-place-flowers
@hint
Left se chalo aur jahan bhi plant kar sakte ho wahin kar do. Kya pehli valid khaali jagah chhod ke aage lagaana kabhi fayda deta hai?
@approach
Greedy left-to-right placement. Sabse pehli valid jagah pe lagaya phool sirf apne right padosi ko block karta hai; koi aur arrangement jo is jagah ko chhod ke aage lagaata, uska pehla phool yahan shift kar do: arrangement valid rehti hai aur count same (exchange argument). Toh earliest placement safe hai.

1. Har i pe: `flowerbed[i] == 0`, left padosi 0 (ya i = 0), right padosi 0 (ya last index) → yahan lagao (`flowerbed[i] = 1`), `n--`.
2. `n <= 0` → true.

Input array badalta hai; interview mein copy pe kaam karne ka bol do. Time: O(len). Space: O(1).

```java
class Solution {
    public boolean canPlaceFlowers(int[] flowerbed, int n) {
        int len = flowerbed.length;
        for (int i = 0; i < len && n > 0; i++) {
            if (flowerbed[i] == 1) continue;
            boolean leftFree = i == 0 || flowerbed[i - 1] == 0;
            boolean rightFree = i == len - 1 || flowerbed[i + 1] == 0;
            if (leftFree && rightFree) {
                flowerbed[i] = 1;          // plant at the earliest valid spot
                n--;
            }
        }
        return n <= 0;
    }
}
```
:::

::: practice largest-perimeter-triangle
@hint
Sort karo. Agar sabse bade side ke saath uske turant chhote do sides triangle nahi bana paate, toh woh sabse bada side kisi bhi triangle mein aa sakta hai kya?
@approach
Sort + check triples. Triangle ka rule: do chhote sides ka sum sabse bade se **zyada** ho. Sabse bade side `a[i]` ke liye best partners `a[i−1]` aur `a[i−2]` hain (sabse bade do bache hue, sum maximum). Agar `a[i−2] + a[i−1] <= a[i]`, toh `a[i]` ke saath koi pair kaam nahi karega: use chhod do. Upar se pehla valid consecutive triple hi max perimeter hai.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int largestPerimeter(int[] nums) {
        Arrays.sort(nums);
        for (int i = nums.length - 1; i >= 2; i--) {
            if (nums[i - 2] + nums[i - 1] > nums[i]) {        // best partners for nums[i] work
                return nums[i - 2] + nums[i - 1] + nums[i];
            }
        }
        return 0;
    }
}
```
:::

::: practice minimum-cost-to-move-chips-to-the-same-position
@hint
2 step ka move free hai. Toh ek chip ko kin positions tak bilkul free mein le ja sakte ho? Position ki kaunsi property same rehti hai?
@approach
Parity counting. 2 step free hai, toh har chip apni **parity** (even/odd) wali kisi bhi position pe free mein ja sakti hai. Saari even chips ek even position pe, saari odd chips uske bagal wali odd position pe, free. Ab ek group ko 1 step khiskaana hai, har chip ka cost 1. Chhota group khiskao.

Answer: `min(oddCount, evenCount)`. Time: O(n). Space: O(1).

```java
class Solution {
    public int minCostToMoveChips(int[] position) {
        int odd = 0, even = 0;
        for (int p : position) {
            if (p % 2 == 0) even++;
            else odd++;
        }
        return Math.min(odd, even);   // move the smaller parity group by one step each
    }
}
```
:::

::: practice split-a-string-in-balanced-strings
@hint
Ek counter rakho: `L` pe +1, `R` pe −1. Counter zero hote hi kya karna chahiye?
@approach
Balance counter. Har valid split ke cut points wahi jagah hain jahan running balance 0 hota hai. Greedy **har** zero point pe kaatta hai, aur kaatne ke baad bacha hissa bhi balanced hai (total 0 tha, pehla hissa 0, toh baaki bhi 0). Toh jitne zero points, utne tukde, aur usse zyada ho hi nahi sakte.

Time: O(n). Space: O(1).

```java
class Solution {
    public int balancedStringSplit(String s) {
        int balance = 0, parts = 0;
        for (char c : s.toCharArray()) {
            balance += c == 'L' ? 1 : -1;
            if (balance == 0) parts++;    // cut at every balanced point
        }
        return parts;
    }
}
```
:::

::: practice maximum-69-number
@hint
Sirf ek digit badal sakte ho. Kaunsa 6 → 9 sabse zyada value badhata hai?
@approach
Change first 6. 6 → 9 karne se value `3 × 10^p` badhti hai, jahan p us digit ki place hai. Toh sabse **left** wala 6 badlo (sabse badi place). Koi 6 nahi → number jaisa hai waisa. 9 → 6 kabhi mat karo.

Time: O(digits). Space: O(digits).

```java
class Solution {
    public int maximum69Number(int num) {
        char[] d = String.valueOf(num).toCharArray();
        for (int i = 0; i < d.length; i++) {
            if (d[i] == '6') {            // leftmost 6 has the highest place value
                d[i] = '9';
                break;
            }
        }
        return Integer.parseInt(new String(d));
    }
}
```
:::

::: practice minimum-deletions-to-make-character-frequencies-unique
@hint
Frequencies ko bade se chhote order mein dekho. Har frequency ko kam se kam kitna ghatana padega taaki woh ab tak rakhi gayi frequencies se na takraaye?
@approach
Sort frequencies + decrement. Sabse badi frequency sabse upar wala slot le, uske baad wali us se kam se kam ek neeche, aur aise hi. `allowed` = abhi free sabse badi frequency.

1. 26 letters ki frequencies, sort.
2. Bade se chhote: `keep = min(freq, allowed)`, `deletions += freq − keep`, `allowed = max(0, keep − 1)`.
3. Frequency 0 tak ghat gayi = letter poora hata diya; 0 kai letters ki ho sakti hai.

Kyun: bade count ko upar wala slot dena kabhi nuksaan nahi karta; chhote count ko upar rakh ke bade ko neeche dhakelne se deletions badhte hi hain (exchange).

Time: O(n) — counting; 26 ka sort constant. Space: O(1).

```java
class Solution {
    public int minDeletions(String s) {
        int[] freq = new int[26];
        for (char c : s.toCharArray()) freq[c - 'a']++;
        Arrays.sort(freq);                                   // ascending, so walk from the end
        int deletions = 0, allowed = Integer.MAX_VALUE;      // highest frequency still free
        for (int i = 25; i >= 0 && freq[i] > 0; i--) {
            int keep = Math.min(freq[i], allowed);
            deletions += freq[i] - keep;
            allowed = Math.max(0, keep - 1);                 // the next one must be strictly smaller (or 0)
        }
        return deletions;
    }
}
```
:::

::: practice reduce-array-size-to-the-half
@hint
Set mein ek number daalne se array se uski saari copies hat jaati hain. Toh pehle kaunse numbers chunoge?
@approach
Sort frequencies desc. Har chuna hua number apni frequency jitne elements hataata hai. Kam se kam numbers mein aadha hataana hai, toh sabse zyada frequency wale pehle. Exchange: kisi chune hue number ko kisi bade frequency wale (na chune) se badlo, toh hataaye gaye elements kam nahi hote.

1. HashMap se frequencies.
2. Frequencies descending sort.
3. Jodte jao jab tak `removed * 2 >= n`.

Time: O(n log n) (frequencies pe bucket sort se O(n) bhi). Space: O(n).

```java
class Solution {
    public int minSetSize(int[] arr) {
        Map<Integer, Integer> count = new HashMap<>();
        for (int x : arr) count.merge(x, 1, Integer::sum);
        List<Integer> freqs = new ArrayList<>(count.values());
        freqs.sort(Collections.reverseOrder());              // biggest groups first
        int removed = 0, chosen = 0;
        for (int f : freqs) {
            removed += f;
            chosen++;
            if (removed * 2 >= arr.length) break;            // at least half is gone
        }
        return chosen;
    }
}
```
:::

::: practice broken-calculator
@hint
Aage se "kab double karun" saaf nahi hai. Target se peeche chalo: ulte operations ÷2 aur +1 hain. Odd target pe kaunsa possible hai?
@approach
Work backwards. Target se start ki taraf: target even hai toh ÷2, odd hai toh +1 (odd ko aadha kar hi nahi sakte). Jab target ≤ start ho jaaye, baaki sirf `start − target` baar +1 (aage ki direction mein −1).

Even pe ÷2 hi kyun, +1 kyun nahi? +1, +1, phir ÷2 (3 moves) wahi jagah pahunchata hai jo ÷2, phir +1 (2 moves). Toh jaldi aadha karna kabhi bura nahi.

Time: O(log target). Space: O(1).

```java
class Solution {
    public int brokenCalc(int startValue, int target) {
        int ops = 0;
        while (target > startValue) {
            if (target % 2 == 0) target /= 2;   // undo a doubling
            else target++;                      // undo a decrement
            ops++;
        }
        return ops + (startValue - target);     // the rest is plain decrements
    }
}
```
:::

::: practice remove-duplicate-letters
@hint
Har letter ka last index pehle nikaal lo. Stack ke top pe ek bada letter hai jo aage phir aayega: use abhi rakhna zaroori hai kya?
@approach
Monotonic stack + last occurrence. Result mein har letter ek baar, aur lexicographically sabse chhota. Pehli position sabse zyada matter karti hai, toh chhota letter jitna aage aa sake utna achha.

1. `last[c]` = har letter ka aakhri index.
2. Har char c: stack mein pehle se hai → skip (woh already apni best jagah pe hai).
3. Jab tak top `> c` aur `last[top] > i` (top aage phir milega) → pop. Chhota c pehle aa jaata hai, top baad mein dobara aa jaayega.
4. c push.

Time: O(n) — har char max ek push, ek pop. Space: O(26).

```java
class Solution {
    public String removeDuplicateLetters(String s) {
        int[] last = new int[26];
        for (int i = 0; i < s.length(); i++) last[s.charAt(i) - 'a'] = i;
        boolean[] inStack = new boolean[26];
        StringBuilder stack = new StringBuilder();                // used as a stack of chars
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (inStack[c - 'a']) continue;                       // already placed at its best spot
            while (stack.length() > 0) {
                char top = stack.charAt(stack.length() - 1);
                if (top <= c || last[top - 'a'] < i) break;       // smaller, or never comes back: keep it
                inStack[top - 'a'] = false;                       // bigger and appears later: drop it for now
                stack.deleteCharAt(stack.length() - 1);
            }
            stack.append(c);
            inStack[c - 'a'] = true;
        }
        return stack.toString();
    }
}
```
:::

::: practice monotone-increasing-digits
@hint
Left se pehla "drop" (`d[i−1] > d[i]`) dhoondho. Uske left wale digit ko 1 ghata do. Ab uske right ke digits kya bana doge taaki number sabse bada rahe?
@approach
Find drop + fill 9s. Number ka jitna lamba prefix waisa ka waisa rakh sako, utna achha. Drop wali jagah ke left digit ko 1 ghatana padega, aur uske baad ke saare digits 9 (sabse bade possible). Ghataane se left wala ek aur drop ban sakta hai (`332` → `322`), isliye **right se left** scan karo: har drop pe `d[i−1]--` aur `mark = i`. End mein `mark` se aage sab 9.

`10` → `09` → 9, `332` → `299`, `1234` → `1234`.

Time: O(digits). Space: O(digits).

```java
class Solution {
    public int monotoneIncreasingDigits(int n) {
        char[] d = String.valueOf(n).toCharArray();
        int mark = d.length;                          // digits from here on become '9'
        for (int i = d.length - 1; i > 0; i--) {
            if (d[i - 1] > d[i]) {                    // drop: lower the left digit, the rest will be 9s
                d[i - 1]--;
                mark = i;
            }
        }
        for (int i = mark; i < d.length; i++) d[i] = '9';
        return Integer.parseInt(new String(d));       // parseInt drops a leading '0'
    }
}
```
:::

::: practice video-stitching
@hint
Taps wala hi sawaal hai: har start time ke liye sabse lamba clip yaad rakho, phir Jump Game II ki tarah aage badho.
@approach
Interval cover (Jump Game II style). `[0, curEnd]` tak cover ho chuka hai. Agla clip woh jo `curEnd` tak ya pehle shuru ho aur sabse door tak jaaye.

1. `reach[s]` = start s wale clips ka max end (sirf `s <= time` wale).
2. `i = 0` se `time − 1` tak `farthest = max(farthest, reach[i])`.
3. `i == curEnd` → `farthest <= i` toh -1 (gap), warna `count++`, `curEnd = farthest`.

Time: O(n + time). Space: O(time).

```java
class Solution {
    public int videoStitching(int[][] clips, int time) {
        int[] reach = new int[time + 1];                // reach[s] = farthest end of a clip starting at s
        for (int[] c : clips) {
            if (c[0] <= time) reach[c[0]] = Math.max(reach[c[0]], c[1]);
        }
        int count = 0, curEnd = 0, farthest = 0;
        for (int i = 0; i < time; i++) {
            farthest = Math.max(farthest, reach[i]);
            if (i == curEnd) {                          // covered part ends here: need another clip
                if (farthest <= i) return -1;           // nothing continues past i
                count++;
                curEnd = farthest;
            }
        }
        return count;
    }
}
```
:::

::: practice maximum-swap
@hint
Left se pehla aisa digit dhoondho jiske baad koi bada digit aata hai. Use kis digit se swap karoge, aur woh bada digit kai baar aaye toh kaunsi copy?
@approach
Last occurrence of digits. Sabse left wali position jo sudhar sakti hai, wahi sabse zyada matter karti hai. Wahan sabse bada digit laao jo uske baad kahin hai, aur agar woh kai baar hai toh **sabse right wali copy** lo, taaki chhota digit sabse neeche wali place pe jaaye. `1993` → `9913` (aakhri 9 se swap), `9193` nahi.

1. `last[digit]` = har digit ka aakhri index.
2. Left se har i: `9` se `d[i] + 1` tak koi `big` jiska `last[big] > i` → swap aur return.
3. Kuch nahi mila → number already max.

Time: O(digits × 10). Space: O(digits).

```java
class Solution {
    public int maximumSwap(int num) {
        char[] d = String.valueOf(num).toCharArray();
        int[] last = new int[10];                          // last index of each digit
        for (int i = 0; i < d.length; i++) last[d[i] - '0'] = i;
        for (int i = 0; i < d.length; i++) {
            for (int big = 9; big > d[i] - '0'; big--) {   // biggest digit that appears later
                if (last[big] > i) {
                    int j = last[big];
                    char tmp = d[i];
                    d[i] = d[j];
                    d[j] = tmp;
                    return Integer.parseInt(new String(d));
                }
            }
        }
        return num;                                        // digits already non-increasing
    }
}
```
:::

::: practice advantage-shuffle
@hint
Tian Ji ki ghoda race: tumhara sabse tez ghoda unke sabse tez ko hara sakta hai toh lagao. Nahi hara sakta, toh unke sabse tez ke saamne apna sabse kamzor ghoda bhej do.
@approach
Sort + two pointers. `nums1` sort karo, aur `nums2` ke indices ko unki value ke **descending** order mein process karo (sabse mushkil opponent pehle).

- Hamara sabse bada number current opponent se bada hai → use isi pe lagao. Ye sabse mushkil bacha opponent hai; jo ghoda ise harata hai woh baaki sabko bhi harata, toh best ghoda yahan lagane se kuch nahi khota.
- Warna koi bhi ghoda ise nahi hara sakta → sabse kamzor ghoda yahan "kurbaan" karo, taaki achhe ghode baad ke liye bachein.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int[] advantageCount(int[] nums1, int[] nums2) {
        int n = nums1.length;
        int[] mine = nums1.clone();
        Arrays.sort(mine);
        Integer[] order = new Integer[n];                       // indices of nums2, biggest value first
        for (int i = 0; i < n; i++) order[i] = i;
        Arrays.sort(order, (x, y) -> Integer.compare(nums2[y], nums2[x]));
        int[] res = new int[n];
        int lo = 0, hi = n - 1;                                 // weakest and strongest unused
        for (int idx : order) {
            if (mine[hi] > nums2[idx]) res[idx] = mine[hi--];   // our best wins here
            else res[idx] = mine[lo++];                         // nobody wins this one: sacrifice the weakest
        }
        return res;
    }
}
```
:::

::: quiz
@q Coins `{1, 3, 4}` hain aur amount 6. Greedy (hamesha sabse bada coin jo fit ho) kitne coins dega, aur minimum kitne hain?
@options
- Greedy 2, minimum 2
- Greedy 3, minimum 2
- Greedy 3, minimum 3
- Greedy 4, minimum 2
@answer 2
@explain Greedy: 4, phir bache 2 ke liye 1 + 1, yaani 3 coins. Optimal: 3 + 3 = 2 coins. Pehla "sabse bada" choice hi galat tha, aur greedy wapas jaake use badal nahi sakta. Isliye coin change DP hai.
:::

::: quiz
@q Kis problem mein "value/weight ratio sabse zyada wala item pehle" greedy hamesha optimal answer deta hai?
@options
- 0/1 knapsack (item poora lo ya chhodo)
- Fractional knapsack (item ka hissa bhi le sakte ho)
- Kisi bhi coin set ke saath minimum coins
- Longest increasing subsequence
@answer 2
@explain Fractional mein capacity ka har unit sabse achhe ratio se bharna safe hai, aakhri item ko tod ke jagah poori bhar do. 0/1 mein tod nahi sakte, toh achhe ratio wala bada item jagah waste kar sakta hai: capacity 10, items (6 kg, 30), (5 kg, 20), (5 kg, 20). Ratio greedy 30 deta hai, optimal 40.
:::

::: quiz
@q Two City Scheduling (2n insaan, exactly n city A mein aur n city B mein, total cost minimum) mein logon ko kis key se sort karoge?
@options
- `costA` ascending
- `min(costA, costB)` ascending
- `costA − costB` ascending
- `costA + costB` descending
@answer 3
@explain Sabko B bhejo, phir n logon ko A shift karo. Shift karne ka cost `costA − costB` hai, toh sabse chhote n differences wale A mein jaayein. Sirf `costA` se sort karne pe aisa insaan A mein ja sakta hai jo B mein aur bhi sasta tha.
:::

::: quiz
@q Jump Game II mein naive rule "har index se jitna lamba jump possible ho utna lo" `[2, 3, 1, 1, 4]` pe kya deta hai?
@options
- 2 jumps, jo sahi hai
- 4 jumps; sahi answer 3
- 3 jumps; sahi answer 2
- Last index tak pahunchta hi nahi
@answer 3
@explain Naive: 0 → 2 (value 1) → 3 → 4, yaani 3 jumps. Sahi: 0 → 1 → 4, 2 jumps. Index 0 se chhota jump (index 1 pe) lena better tha kyunki wahan se reach 4 hai. BFS-levels wala greedy poori range ka max reach dekhta hai, ek path nahi.
:::

::: quiz
@q Gas Station mein start 0 se chale aur tank pehli baar station 4 ke baad negative hua (station 5 tak nahi pahunch sake). Agla start candidate kaunsa hona chahiye?
@options
- 1
- 4
- 5
- Pehle 1, 2, 3, 4 sab try karo
@answer 3
@explain 1 se 4 tak har station pe tum 0 se chal ke `>= 0` fuel ke saath pahunche the, aur us bonus ke saath bhi 4 ke baad atak gaye. Khaali tank se wahan se shuru karoge toh aur pehle atkoge. Toh beech wale sab skip, agla candidate 5.
:::

::: quiz
@q Candy problem: ratings `[1, 3, 2, 2, 1]` pe minimum total candies?
@options
- 5
- 6
- 7
- 9
@answer 3
@explain Left pass: `[1, 2, 1, 1, 1]`. Right pass: index 3 (2 > 1) → 2, index 1 (3 > 2) → max(2, 2) = 2. Final `[1, 2, 1, 2, 1]` = 7. Barabar ratings (2 aur 2) wale padosiyon pe koi rule nahi, isliye index 2 ko 1 candy chal jaati hai.
:::

::: quiz
@q Ek machine pe do padosi jobs hain: A (5 min) pehle, phir B (2 min). Dono ko swap kar diya. Saari jobs ka total waiting time kitna badlega?
@options
- 3 minute kam
- 3 minute zyada
- 7 minute kam
- Koi farak nahi
@answer 1
@explain Baaki jobs ka wait same rehta hai (A + B ka total time same hai). Pehle B ne A ke 5 minute wait kiye, ab A B ke 2 minute wait karti hai: 5 − 2 = 3 minute kam. Yahi exchange argument hai jo "shortest job first" ko sahi sabit karta hai.
:::

::: quiz
@q Partition Labels: `"abcbadeffe"` ka answer kya hai?
@options
- `[5, 1, 4]`
- `[4, 1, 1, 4]`
- `[5, 5]`
- `[10]`
@answer 1
@explain Last index: a = 4, b = 3, c = 2, d = 5, e = 9, f = 8. `a` pehle tukde ko 4 tak kheenchta hai, aur andar ke b, c usse aage nahi jaate: `"abcba"` (5). Phir `"d"` (1), kyunki d dobara nahi aata. Phir e ka last 9 hai: `"effe"` (4).
:::

::: quiz
@q Queue Reconstruction by Height mein log `[height, k]` hain. Insert-at-index-k wali trick ke liye sort order kya hona chahiye?
@options
- Height ascending, k ascending
- Height descending, k ascending
- Height descending, k descending
- Sirf k ascending
@answer 2
@explain Lambe log pehle daalo, kyunki chhote log unke k ko affect nahi karte. Same height pe chhota k pehle, kyunki same height wale bhi gine jaate hain aur chhote k wale ko aage hona hai. Phir har insaan index k pe insert hota hai.
:::

::: quiz
@q Remove Duplicate Letters mein stack ke top pe `'c'` hai aur naya letter `'a'` aaya (jo stack mein nahi hai). `'c'` ko pop kab kar sakte ho?
@options
- Hamesha, kyunki `'a' < 'c'`
- Sirf tab jab `'c'` string mein aage phir aata hai
- Sirf tab jab stack mein ek hi letter ho
- Kabhi nahi, ek baar push kiya toh final
@answer 2
@explain `'c'` aage phir milega toh use abhi hata ke baad mein rakh sakte ho, aur `'a'` pehle aa jaata hai: result chhota. Agar ye `'c'` ki aakhri copy thi, toh hataoge toh `'c'` result se gayab ho jaayega, jo allowed nahi.
:::

::: drill w-greedy-min-coins
@problem
Indian currency ke coins/notes hain: `1, 2, 5, 10, 20, 50, 100, 200, 500, 2000`, har ek ki supply unlimited. Ek amount `V` diya hai. **Kam se kam kitne** coins/notes mein V ban sakta hai? Kaunse use hue woh bhi bade se chhote order mein print karo.

| Input | Output |
|---|---|
| 49 | `[20, 20, 5, 2, 2]` (5 coins) |
| 93 | `[50, 20, 20, 2, 1]` (5 coins) |
| 2500 | `[2000, 500]` (2 coins) |
@hint
Sabse bade denomination se shuru karo jo bache hue amount se bada na ho.
@solution
Bade se chhote denominations pe chalo. Jab tak current coin bache hue amount mein fit hota hai, use lo aur amount ghatao. Indian (aur US) coin system "canonical" hai, isliye yahan greedy hamesha optimal hai. Trap: ye greedy **har** coin system pe kaam nahi karta. Coins `{1, 3, 4}` aur amount 6: greedy 4 + 1 + 1 = 3 coins deta hai, jabki 3 + 3 = 2 coins. Aise arbitrary coins ke liye DP (Coin Change) chahiye.

```java run
import java.util.*;

public class Main {
    static final int[] COINS = {2000, 500, 200, 100, 50, 20, 10, 5, 2, 1};

    static List<Integer> minCoins(int amount) {
        List<Integer> used = new ArrayList<>();
        for (int c : COINS) {
            while (amount >= c) { // take the biggest coin that still fits
                used.add(c);
                amount -= c;
            }
        }
        return used;
    }

    public static void main(String[] args) {
        for (int v : new int[]{49, 93, 2500}) {
            List<Integer> used = minCoins(v);
            System.out.println(v + " -> " + used + " (" + used.size() + " coins)");
        }
    }
}
```

```output
49 -> [20, 20, 5, 2, 2] (5 coins)
93 -> [50, 20, 20, 2, 1] (5 coins)
2500 -> [2000, 500] (2 coins)
```

Time: O(V) worst case coins ke liye (ya `amount / c` se O(number of denominations)). Space: O(answer size).
:::

::: drill w-greedy-sjf
@problem
CPU pe n processes chalne hain, sab time 0 pe aa chuke hain. Har process ka burst time (kitni der chalega) diya hai. Ek waqt mein ek hi process chalta hai aur beech mein roka nahi jaata (non-preemptive). Aisa order chuno ki **average waiting time** sabse kam ho. Kisi process ka waiting time = uske shuru hone se pehle kitni der ruka. Total aur average dono print karo.

| Input (burst times) | Output |
|---|---|
| `[4, 3, 7, 1, 2]` | total 20, average 4.0 |
| `[3, 1, 2, 5]` | total 10, average 2.5 |
| `[5, 5, 5]` | total 15, average 5.0 |
@hint
Lamba process pehle chala toh baaki sab uske peeche rukenge. Kaunsa process pehle chalna chahiye?
@solution
Shortest Job First: burst times ascending sort karo aur usi order mein chalao. Har process ka waiting time = usse pehle chale saare processes ke burst times ka sum, toh ek running sum rakho. Chhote jobs pehle rakhne se zyada processes ko kam wait karna padta hai. Trap: average nikalte waqt `total / n` integer division se karna. `10 / 4` int mein 2 aata hai, 2.5 nahi.

```java run
import java.util.Arrays;

public class Main {
    static void sjf(int[] burst) {
        int[] b = burst.clone();
        Arrays.sort(b);
        long elapsed = 0, totalWait = 0;
        for (int t : b) {
            totalWait += elapsed; // this job waited for everything before it
            elapsed += t;
        }
        double avg = (double) totalWait / b.length;
        System.out.println("total wait = " + totalWait + ", average = " + avg);
    }

    public static void main(String[] args) {
        sjf(new int[]{4, 3, 7, 1, 2});
        sjf(new int[]{3, 1, 2, 5});
        sjf(new int[]{5, 5, 5});
    }
}
```

```output
total wait = 20, average = 4.0
total wait = 10, average = 2.5
total wait = 15, average = 5.0
```

Time: O(n log n) sort ki wajah se. Space: O(n) copy.
:::

::: drill w-greedy-largest-number-sum
@problem
Do numbers diye hain: `d` (kitne digits) aur `s` (digits ka sum). **Sabse bada** `d`-digit number banao jiske digits ka sum exactly `s` ho. Number ki shuruaat 0 se nahi ho sakti (sirf `d = 1, s = 0` pe answer `0` hai). Possible nahi hai toh `-1`.

| Input | Output |
|---|---|
| d = 2, s = 9 | `90` |
| d = 3, s = 20 | `992` |
| d = 2, s = 20 | `-1` (2 digits ka max sum 18) |
| d = 3, s = 0 | `-1` |
@hint
Bada number chahiye toh left wale digits jitne bade ho sakein utne bade rakho.
@solution
Left se right har position pe `min(9, s)` daalo aur `s` mein se ghatao. Left digit ka weight sabse zyada hai, isliye wahan 9 daalna hamesha best hai. Pehle impossible cases check karo: `s > 9 * d` (itna sum aa hi nahi sakta) ya `s == 0` aur `d > 1` (leading zero ban jaayega). Trap: number ko `int`/`long` mein banana. d = 30 pe overflow hoga, isliye `StringBuilder` use karo.

```java run
public class Main {
    static String largestNumber(int d, int s) {
        if (s > 9 * d || (s == 0 && d > 1)) return "-1";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < d; i++) {
            int digit = Math.min(9, s); // biggest digit we can still afford
            sb.append(digit);
            s -= digit;
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(largestNumber(2, 9));
        System.out.println(largestNumber(3, 20));
        System.out.println(largestNumber(2, 20));
        System.out.println(largestNumber(3, 0));
    }
}
```

```output
90
992
-1
-1
```

Time: O(d). Space: O(d) string ke liye.
:::

::: tutorial c-n-meetings
#### Problem (apne words mein)
Ek hi meeting room hai aur n meetings hain. Meeting `i` (1 se number) ka start aur end time diya hai. Room mein ek waqt mein ek meeting. Agli meeting tabhi ho sakti hai jab uska start pichhli meeting ke end se **strictly bada** ho (end = 3 aur start = 3 allowed nahi). **Zyada se zyada** kitni meetings ho sakti hain? Chuni hui meetings ke numbers bhi print karo.

Example: start `[2, 1, 4, 6, 5, 9]`, end `[3, 4, 5, 8, 7, 11]` → 4 meetings: `[1, 3, 4, 6]`.

#### Brute force
Har subset try karo (2ⁿ), check karo ki usmein koi do meetings clash toh nahi karti, sabse bada valid subset lo. n = 30 pe hi 10⁹ subsets. Bekaar.

#### Optimal intuition
Pattern: **activity selection, sort by end time**. Intuition: jo meeting sabse **jaldi khatam** hoti hai, use pehle le lo. Wo room ko sabse jaldi free karti hai, toh baaki meetings ke liye sabse zyada time bachta hai.

Kyun sahi hai (exchange argument): maan lo kisi best answer ki pehli meeting X hai, aur sabse jaldi khatam hone wali meeting E hai. X ko E se badal do. E ka end X ke end se pehle ya barabar hai, toh X ke baad wali koi meeting E se clash nahi karegi. Count same raha, toh E se shuru karna kabhi nuksaan nahi karta. Yahi argument har step pe lagao.

Steps: (start, end, index) ko end se sort karo (tie mein chhota index pehle). `lastEnd = -infinity`. Har meeting: `start > lastEnd` hai toh lo aur `lastEnd = end`.

Dhyaan do: start time se sort karna kaam nahi karta. Ek meeting 0 se 100 tak, aur das chhoti meetings 1–2, 3–4... start-sort pehle lambi meeting le lega.

#### Dry run
End se sort: m1 (2, 3), m2 (1, 4), m3 (4, 5), m5 (5, 7), m4 (6, 8), m6 (9, 11).

| Meeting | (start, end) | start > lastEnd? | Liya? | lastEnd |
|---|---|---|---|---|
| m1 | (2, 3) | 2 > -inf | haan | 3 |
| m2 | (1, 4) | 1 > 3? nahi | nahi | 3 |
| m3 | (4, 5) | 4 > 3 | haan | 5 |
| m5 | (5, 7) | 5 > 5? nahi (strict) | nahi | 5 |
| m4 | (6, 8) | 6 > 5 | haan | 8 |
| m6 | (9, 11) | 9 > 8 | haan | 11 |

Answer: 4 meetings, `[1, 3, 4, 6]`.

#### Java code
```java run
import java.util.*;

public class Main {
    static List<Integer> maxMeetings(int[] start, int[] end) {
        int n = start.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        // earliest end first; on equal end, smaller meeting number first
        Arrays.sort(order, (x, y) -> end[x] != end[y] ? Integer.compare(end[x], end[y]) : Integer.compare(x, y));

        List<Integer> chosen = new ArrayList<>();
        long lastEnd = Long.MIN_VALUE;
        for (int i : order) {
            if (start[i] > lastEnd) { // must start strictly after the previous meeting ends
                chosen.add(i + 1);    // 1-based meeting number
                lastEnd = end[i];
            }
        }
        return chosen;
    }

    public static void main(String[] args) {
        List<Integer> a = maxMeetings(new int[]{2, 1, 4, 6, 5, 9}, new int[]{3, 4, 5, 8, 7, 11});
        System.out.println("count = " + a.size() + ", meetings = " + a);
        List<Integer> b = maxMeetings(new int[]{1, 1, 1}, new int[]{2, 3, 4});
        System.out.println("count = " + b.size() + ", meetings = " + b);
    }
}
```

```output
count = 4, meetings = [1, 3, 4, 6]
count = 1, meetings = [1]
```

#### Complexity
Time: O(n log n) sort, phir ek pass. Space: O(n) index array.

#### Common mistakes
- Start time ya duration se sort karna. Sirf **end time** wala greedy provably optimal hai.
- Strict aur non-strict ka farak: `start > lastEnd` vs `start >= lastEnd`. Question ka rule padho. LeetCode wale "non-overlapping intervals" mein touch allowed hota hai.
- Sort karte waqt original index kho dena. Meeting numbers chahiye toh index ke saath sort karo.
- `lastEnd = 0` se shuru karna. Agar koi meeting time 0 pe start hoti hai toh woh galti se reject ho jaayegi.
:::

::: tutorial c-job-sequencing
#### Problem (apne words mein)
n jobs hain. Har job ka id, ek **deadline** aur ek **profit** hai. Har job 1 unit time leti hai, aur ek waqt mein ek hi job chalti hai (time slots 1, 2, 3, ...). Job ka profit tabhi milta hai jab woh apni deadline wale slot tak (ya usse pehle) complete ho jaaye. Maximum profit kamao. Kitni jobs hui aur total profit print karo.

Example: jobs (id, deadline, profit) = J1 (3, 35), J2 (4, 30), J3 (4, 25), J4 (2, 20), J5 (3, 15), J6 (1, 12), J7 (2, 5) → 4 jobs, profit 110.

#### Brute force
Jobs ke saare subsets aur unke orders try karo, check karo deadlines meet hoti hain ya nahi. Exponential, O(2ⁿ · n) se bhi zyada.

#### Optimal intuition
Pattern: **greedy by profit + latest free slot**. Do ideas:

1. Sabse zyada profit wali job pehle consider karo. Agar use kahin fit kar sakte ho toh karo, kyunki ek bada profit chhodna kabhi faayde ka nahi.
2. Job ko uski deadline ke **sabse late free slot** mein rakho, jaldi wale slot mein nahi. Jaldi wale slots un jobs ke liye bacha ke rakho jinki deadline chhoti hai.

Steps: profit descending sort karo. `slot[1..maxDeadline]` khaali. Har job ke liye `t = deadline` se `1` tak neeche aao, pehla khaali slot mile toh job wahan rakho.

Speed-up: har job pe neeche scan karna worst case O(n) hai. **DSU (Disjoint Set Union)** se `find(d)` seedha "d ya usse pehle ka latest free slot" de deta hai. Slot use hone pe `parent[s] = s - 1` kar do. Tab total lagbhag O(n log n) ho jaata hai.

#### Dry run
Profit ke order mein (pehle se sorted), slots 1–4:

| Job | deadline, profit | Slots check (d se neeche) | Rakha | Slots 1..4 ke baad | Profit |
|---|---|---|---|---|---|
| J1 | 3, 35 | 3 khaali | slot 3 | [-, -, J1, -] | 35 |
| J2 | 4, 30 | 4 khaali | slot 4 | [-, -, J1, J2] | 65 |
| J3 | 4, 25 | 4 bhara, 3 bhara, 2 khaali | slot 2 | [-, J3, J1, J2] | 90 |
| J4 | 2, 20 | 2 bhara, 1 khaali | slot 1 | [J4, J3, J1, J2] | 110 |
| J5 | 3, 15 | 3, 2, 1 bhare | skip | | 110 |
| J6 | 1, 12 | 1 bhara | skip | | 110 |
| J7 | 2, 5 | 2, 1 bhare | skip | | 110 |

#### Java code
```java run
import java.util.*;

public class Main {
    record Job(String id, int deadline, int profit) {}

    static void schedule(Job[] jobs) {
        Job[] a = jobs.clone();
        Arrays.sort(a, (x, y) -> Integer.compare(y.profit(), x.profit())); // stable: equal profits keep input order
        int maxD = 0;
        for (Job j : a) maxD = Math.max(maxD, j.deadline());
        String[] slot = new String[maxD + 1]; // slot[1..maxD]
        int count = 0, profit = 0;
        for (Job j : a) {
            for (int t = j.deadline(); t >= 1; t--) {
                if (slot[t] == null) { // latest free slot not after the deadline
                    slot[t] = j.id();
                    count++;
                    profit += j.profit();
                    break;
                }
            }
        }
        List<String> order = new ArrayList<>();
        for (int t = 1; t <= maxD; t++) if (slot[t] != null) order.add(slot[t]);
        System.out.println("jobs = " + count + ", profit = " + profit + ", order = " + order);
    }

    public static void main(String[] args) {
        schedule(new Job[]{
            new Job("J1", 3, 35), new Job("J2", 4, 30), new Job("J3", 4, 25), new Job("J4", 2, 20),
            new Job("J5", 3, 15), new Job("J6", 1, 12), new Job("J7", 2, 5)});
        schedule(new Job[]{new Job("J1", 1, 50), new Job("J2", 1, 60)});
    }
}
```

```output
jobs = 4, profit = 110, order = [J4, J3, J1, J2]
jobs = 1, profit = 60, order = [J2]
```

#### Complexity
Time: O(n log n + n · D), jahan D = max deadline (har job slots scan kar sakti hai). DSU ke saath O(n log n). Space: O(D) slots.

#### Common mistakes
- Job ko sabse **pehle** free slot mein rakhna. Tab chhoti deadline wali jobs ke liye jagah nahi bachti. Dry run wale input pe: J1 → slot 1, J2 → slot 2, J3 → slot 3, aur J4 (deadline 2) ke liye koi slot nahi bacha. Profit 90 aata, 110 nahi.
- Deadline se sort karna. Profit se sort karna hai, deadline sirf jagah dhoondhne ke kaam aati hai.
- Slots array ko n size ka banana jabki deadline n se badi ho sakti hai. Size `maxDeadline + 1` rakho (ya `min(n, maxDeadline)`, kyunki n se zyada slots kabhi bhar nahi sakte).
- Slot 0 use kar lena. Time slots 1 se shuru hote hain.
:::

::: tutorial c-fractional-knapsack
#### Problem (apne words mein)
n items hain, har ek ki value aur weight di hai. Ek bag ki capacity `W` hai. Kisi item ka **koi bhi fraction** le sakte ho (aadha item = aadha weight, aadhi value). Bag mein maximum kitni value aa sakti hai? Answer 2 decimal places tak.

Example: values `[30, 40, 45, 77, 90]`, weights `[5, 10, 15, 22, 25]`, W = 60 → `230.00`.

#### Brute force
Fractions allowed hain, toh choices infinite hain. 0/1 jaisa socho toh bhi har subset try karna 2ⁿ hai, aur aakhri item ka fraction alag se tay karna padega. Seedha nahi banta.

#### Optimal intuition
Pattern: **greedy by value per weight (ratio)**. Bag mein har 1 kg jagah ki keemat hai. Jo item **prati kg sabse zyada value** deta hai, use pehle bharo. Fraction allowed hai, isliye kabhi "thoda jagah bach gayi par item fit nahi hua" waali problem nahi aati: aakhri item ka jitna hissa fit ho, utna lo.

Steps: ratio `value / weight` descending sort karo. Har item: poora fit hota hai toh poora lo, warna bachi capacity jitna fraction lo aur ruk jao.

Dhyaan do: ye greedy **sirf fractional** version pe sahi hai. 0/1 Knapsack (item ya poora ya bilkul nahi) mein ye fail hota hai, wahan DP lagti hai.

#### Dry run
Ratios: item1 30/5 = 6, item2 40/10 = 4, item3 45/15 = 3, item4 77/22 = 3.5, item5 90/25 = 3.6. Sorted: item1, item2, item5, item4, item3.

| Item | value, weight | Bachi capacity pehle | Liya | Value add | Total |
|---|---|---|---|---|---|
| item1 | 30, 5 | 60 | poora | 30 | 30 |
| item2 | 40, 10 | 55 | poora | 40 | 70 |
| item5 | 90, 25 | 45 | poora | 90 | 160 |
| item4 | 77, 22 | 20 | 20/22 hissa | 77 × 20/22 = 70 | 230 |
| item3 | 45, 15 | 0 | ruk gaye | | 230 |

#### Java code
```java run
import java.util.*;

public class Main {
    static double fractionalKnapsack(int[] value, int[] weight, int capacity) {
        int n = value.length;
        Integer[] order = new Integer[n];
        for (int i = 0; i < n; i++) order[i] = i;
        // highest value-per-weight first
        Arrays.sort(order, (x, y) -> Double.compare((double) value[y] / weight[y], (double) value[x] / weight[x]));

        double total = 0;
        int left = capacity;
        for (int i : order) {
            if (left == 0) break;
            if (weight[i] <= left) {          // whole item fits
                total += value[i];
                left -= weight[i];
            } else {                          // take only the part that fits, then the bag is full
                total += (double) value[i] * left / weight[i];
                left = 0;
            }
        }
        return total;
    }

    public static void main(String[] args) {
        // Locale.US keeps the decimal point a '.', whatever the machine's language settings
        System.out.println(String.format(Locale.US, "%.2f", fractionalKnapsack(new int[]{30, 40, 45, 77, 90}, new int[]{5, 10, 15, 22, 25}, 60)));
        System.out.println(String.format(Locale.US, "%.2f", fractionalKnapsack(new int[]{10}, new int[]{4}, 2)));
        System.out.println(String.format(Locale.US, "%.2f", fractionalKnapsack(new int[]{20, 30}, new int[]{10, 10}, 50)));
    }
}
```

```output
230.00
5.00
50.00
```

#### Complexity
Time: O(n log n) sort, phir ek pass. Space: O(n) index array.

#### Common mistakes
- Ratio ko integer division se nikaalna: `value / weight` int mein 77 / 22 = 3 deta hai aur 3.6 vs 3.5 ka farak mit jaata hai. `double` mein cast karo.
- Sirf value ya sirf weight se sort karna. Sort ka key **ratio** hai.
- Fraction lene ke baad loop chalate rehna. Bag bhar gaya, ab ruk jao.
- Isi greedy ko 0/1 Knapsack pe lagana. Wahan counter-example aasaani se milta hai, DP use karo.
:::
