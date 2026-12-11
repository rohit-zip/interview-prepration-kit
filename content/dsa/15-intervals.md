# Intervals & Sweep Line

Calendar ki meeting, hotel ki booking, cab ki ride: ye sab **intervals** hain, yaani number line pe ek tukda `[start, end]`. Interviewers ko ye family bahut pasand hai, kyunki question real life jaisa lagta hai ("kitne meeting rooms chahiye?") aur naive O(n²) se sahi O(n log n) tak ka raasta ek saaf idea se nikalta hai.

Is topic ke 15 questions asal mein sirf chhe tricks pe chalte hain:

1. **Sort by start**, phir ek pass mein merge.
2. **Sort by end**, phir greedy pick (activity selection).
3. **Sweep line**: har interval ko do events (+1 aur −1) mein todo, sort karo, running count rakho.
4. **Min-heap of end times**: "kitne rooms / groups chahiye".
5. **Two pointers**, jab do sorted lists hon.
6. **TreeMap**, jab bookings ek ek karke (online) aa rahi hon.

Question padhte hi khud se poochho: **"Mujhe intervals ko jodna hai, chunna hai, ya kisi point pe ginna hai?"** Jodna → sort by start. Chunna (max non-overlapping) → sort by end. Ginna (max overlap, capacity) → sweep line ya heap. Aadha kaam wahin ho jaata hai.

## Interval ko represent karna, aur pehla sawaal

LeetCode pe intervals lagbhag hamesha `int[][] intervals` mein aate hain: `intervals[i][0]` start, `intervals[i][1]` end (kabhi ek column aur, jaise Car Pooling mein passengers). Java mein ek interval bas ek `int[]` hai, toh sort ke liye comparator chahiye: `Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]))`, jaisa [Sorting](#/topic/dsa-11) mein dekha.

Ab sabse zaroori baat, jo code se **pehle** clear karni hai: **endpoint interval ka hissa hai ya nahi?**

- **Closed interval `[s, e]`**: s aur e dono andar. `[1, 2]` aur `[2, 3]` dono mein point 2 hai, toh ye overlap karte hain. Touch = overlap.
- **Half-open interval `[s, e)`**: s andar, e bahar. Meeting 10 se 11 tak hai toh 11 baje room khaali hai, aur agli meeting 11 baje shuru ho sakti hai. `[1, 2)` aur `[2, 3)` overlap nahi karte.

```text
A        [==]        [1, 2]
B           [==]     [2, 3]
      0  1  2  3  4
```

Drawing ek hi hai; farak sirf rule ka hai. Aur rule har question mein alag hota hai:

| Question | `[1,2]` aur `[2,3]` | Kyun |
|---|---|---|
| Merge Intervals, Insert Interval | Overlap → merge | Closed; example mein `[1,4]` aur `[4,5]` milke `[1,5]` |
| Non-overlapping Intervals | Overlap nahi | Statement khud kehta hai ki touching intervals non-overlapping hain |
| Minimum Arrows | Overlap → ek arrow dono ko phodta hai | Arrow x pe har woh balloon phootta hai jiska `start ≤ x ≤ end` |
| Divide Intervals Into Min Groups | Overlap → alag group | `[1,5]` aur `[5,8]` mein 5 common hai |
| My Calendar, Car Pooling, Meeting Rooms | Overlap nahi | `[start, end)`; drop-off pe seat turant khaali |

::: tip
Interview mein pehla clarifying question yahi poochho: "Ek meeting 10 baje khatam ho aur doosri 10 baje shuru ho, toh kya ye clash hai?" Iska jawab tumhare har `<` aur `<=` ko decide karega.
:::

## Overlap test aur intersection: do lines jo yaad rakhni hain

Do intervals `a` aur `b` kab overlap **nahi** karte? Sirf do haalaat mein: ya toh `a` poora `b` se pehle khatam ho gaya (`a.end < b.start`), ya `b` poora `a` se pehle (`b.end < a.start`). Baaki har case (partial, nested, identical, touching) overlap hai. Is "nahi" wali condition ko ulta karo (De Morgan) aur overlap test mil gaya:

```text
overlap (closed):     a.start <= b.end  &&  b.start <= a.end
overlap (half-open):  a.start <  b.end  &&  b.start <  a.end
```

```text
a        [===========]              [2, 6]
b1             [==============]     [4, 9]   partial overlap
b2          [=====]                 [3, 5]   nested (a covers b2)
b3                   [=====]        [6, 8]   touching at 6
b4                      [=====]     [7, 9]   separate
      1  2  3  4  5  6  7  8  9 10
```

Closed rule se `a` ka overlap b1, b2 aur b3 teeno se hai; b4 se nahi (`b4.start = 7 > a.end = 6`). Is ek line se partial, nested, identical, sab cases ek saath handle ho jaate hain. "b ka start a ke andar hai ya b ka end a ke andar hai" jaisi conditions likhoge toh woh case chhoot jaata hai jahan b poora a ko dhak leta hai.

Overlap ho toh:

- **Intersection** (common hissa) = `[max(a.start, b.start), min(a.end, b.end)]`. Dono ke andar hona hai, toh baad wala start aur pehle wala end.
- **Union** (merge) = `[min(a.start, b.start), max(a.end, b.end)]`.

Intersection ka formula khud overlap test bhi hai: `lo = max(starts)`, `hi = min(ends)`; closed intervals pe `lo <= hi` toh overlap, warna nahi.

```java
class IntervalOps {
    // Closed intervals [s, e]: touching counts as overlap.
    static boolean overlaps(int[] a, int[] b) {
        return a[0] <= b[1] && b[0] <= a[1];
    }

    // Half-open intervals [s, e): touching does not count.
    static boolean overlapsHalfOpen(int[] a, int[] b) {
        return a[0] < b[1] && b[0] < a[1];
    }

    // Common part of two closed intervals, or null if they do not overlap.
    static int[] intersect(int[] a, int[] b) {
        int lo = Math.max(a[0], b[0]);
        int hi = Math.min(a[1], b[1]);
        return lo <= hi ? new int[]{lo, hi} : null;
    }
}
```

## Sort by start: merge aur insert ki family

n intervals mein se overlapping wale jodne hain. Bina sort kiye har pair check karna padega, aur ek merge ke baad bada interval phir doosron se jud sakta hai: O(n²) ya usse bura.

Intervals ko **start ke hisaab se sort** karo aur left se right chalo. Jo merged blocks bante hain, woh disjoint aur order mein hote hain. Naye interval `cur` ka start ab tak ke har start se bada ya barabar hai, toh woh sirf **aakhri block** se jud sakta hai:

- `cur.start <= last.end` → aakhri block mein ghus gaya; `last.end = max(last.end, cur.end)`.
- Warna gap hai → naya block shuru.

Pehle wale blocks aakhri block ke start se pehle hi khatam ho chuke hain, aur `cur` ka start usse peeche nahi ho sakta, toh `cur` unhe chhoo bhi nahi sakta. Sort ke baad ek pass: total O(n log n).

`max` kyun? Nested case: `[1, 10]` ke baad `[2, 3]` aaya. `last.end = cur.end` likha toh block `[1, 3]` ban jaayega aur 4 se 10 kho jaayega.

**Insert Interval** isi family ka hai, lekin list pehle se sorted aur merged hai, toh sort hi nahi chahiye: teen phase mein O(n). Isi soch se **Count Days Without Meetings** (merge karo, blocks ke beech ke gaps gino) aur **Remove Covered Intervals** nikalte hain. Remove Covered mein twist hai: same start pe **lamba pehle** aana chahiye (start asc, end desc), warna chhota wala "covered" pakda nahi jaata. Sort ka tie-breaker bhi answer badal sakta hai.

## Sort by end: zyada se zyada non-overlapping intervals

Doosri family: intervals mein se **zyada se zyada aise chuno jo aapas mein overlap na karein** (activity selection: ek hall, bahut events, maximum kitne host karoge?). Iske do roop: **minimum removals** = `n − (max non-overlapping)`, aur **minimum arrows** (kam se kam points jo har interval ko chhoo lein), jiska answer closed rule wale max non-overlapping ke barabar hai.

Greedy rule: **jo interval sabse pehle khatam hota hai, use chuno**, usse overlap karne wale chhod do, aur bache hue pe repeat. Code mein: end se sort, ek `lastEnd`, aur jo interval `lastEnd` ke baad shuru ho use le lo.

Pehle dekho ki baaki "natural" greedy kyun fail hote hain.

**Sabse pehle shuru hone wala lo (sort by start)?**

```text
A     [==========================)  [1, 10)
B        [==)                       [2, 3)
C              [==)                 [4, 5)
D                    [==)           [6, 7)
      1  2  3  4  5  6  7  8  9 10
```

A sabse pehle shuru hota hai. Use liya toh B, C, D teeno gaye: answer 1. Sahi answer 3 (B, C, D). Ek lamba interval sab kuch kha gaya.

**Sabse chhota lo?**

```text
A     [===========)                 [1, 5)
B              [========)           [4, 7)   sabse chhota
C                    [===========)  [6, 10)
      1  2  3  4  5  6  7  8  9 10
```

B sabse chhota hai, lekin woh A aur C dono se overlap karta hai. B liya toh answer 1; sahi answer 2 (A aur C).

**Sabse pehle khatam hone wala kyun sahi hai? Exchange argument.** Maan lo koi optimal answer OPT hai, aur end ke order mein uska pehla interval X hai. Greedy ne G liya, jo sabse pehle khatam hota hai, toh `G.end <= X.end`. Ab OPT mein X hata ke G daal do:

- G OPT ke baaki intervals se overlap nahi karega. Woh sab X ke khatam hone ke baad shuru hote the, aur G toh X se pehle (ya saath) khatam ho jaata hai.
- Ginti same rahi.

Matlab ek optimal answer aisa bhi hai jo G se shuru hota hai. G aur usse overlap karne wale hata do, aur bache hue pe yahi argument dobara lagao: har step pe greedy ka choice kisi optimal answer ka hissa hai. Ek line mein: **jaldi khatam hone wala interval aage ke liye sabse zyada jagah chhodta hai.** Ye "exchange argument" agle topic [Greedy](#/topic/dsa-16) mein baar baar aayega.

Touching rule yahan bhi code badalta hai: Non-overlapping Intervals mein touching chalta hai (`cur.start >= lastEnd` pe le lo), Arrows mein touching balloon usi arrow se phootta hai (naya arrow sirf `cur.start > arrowAt` pe).

::: interview
"Sort by end hi kyun, start kyun nahi?" ye follow-up pakka aata hai. Counterexample (ek lamba interval jo sab kha jaaye) aur exchange argument ki do lines bol do. Bonus: sort by start bhi chal jaata hai, agar overlap pe woh interval rakho jo **pehle khatam** ho (`lastEnd = min(lastEnd, cur.end)`). Core idea same: chhota end rakho.
:::

## Sweep line: +1 / −1 events

Teesri family: "**kisi bhi pal** zyada se zyada kitne intervals saath chal rahe the?" Yahi minimum meeting rooms hai, yahi car mein maximum passengers, yahi peak concurrent users.

Socho ek khadi line number line pe left se right khisak rahi hai. Active intervals ki ginti sirf tab badalti hai jab koi interval **shuru** (+1) ya **khatam** (−1) hota hai. Toh poori number line ki jagah sirf **2n events** dekho:

1. Har interval `[s, e)` se do events banao: `(s, +1)` aur `(e, −1)`.
2. Events ko time ke hisaab se sort karo.
3. Running sum rakho. Uska maximum = maximum overlap.

```text
m1       [========)                 [1, 4)
m2          [===========)           [2, 6)
m3             [=====)              [3, 5)
m4                   [========)     [5, 8)
      0  1  2  3  4  5  6  7  8  9
```

| Event (time, delta) | Active after | Note |
|---|---|---|
| (1, +1) m1 | 1 | |
| (2, +1) m2 | 2 | |
| (3, +1) m3 | 3 | **max = 3** |
| (4, −1) m1 | 2 | |
| (5, −1) m3 | 1 | same time: end pehle |
| (5, +1) m4 | 2 | |
| (6, −1) m2 | 1 | |
| (8, −1) m4 | 0 | |

Answer 3: teen rooms chahiye.

### Same time pe do events: tie-breaking

Time 5 pe m3 khatam ho rahi hai aur m4 shuru. Pehle kaunsa event? Yahin touching rule code mein utarta hai:

- **Half-open** (meetings, car pooling): 5 baje m3 ka room khaali ho chuka, toh **end pehle** (−1, phir +1). Ulta kiya toh nakli peak banega: `[1,5)` aur `[5,9)` pe 2 rooms aayenge, jabki 1 kaafi hai.
- **Closed** (Min Groups jaise): time 5 pe dono active hain, toh **start pehle** (+1, phir −1).

Java mein half-open ka saaf tareeka: events ko `(time, delta)` pe sort karo, delta ascending; −1 < +1, toh end apne aap pehle. Closed ke liye second key ulti karo, ya (integer coordinates pe) end event `e + 1` pe daalo: `[s, e]` ban jaata hai `[s, e + 1)`.

```java
class MaxOverlap {
    // Max number of half-open intervals [s, e) active at the same moment.
    static int maxOverlap(int[][] intervals) {
        int n = intervals.length;
        int[][] events = new int[2 * n][];
        for (int i = 0; i < n; i++) {
            events[2 * i] = new int[]{intervals[i][0], +1};       // start
            events[2 * i + 1] = new int[]{intervals[i][1], -1};   // end
        }
        // By time; on a tie -1 comes first, so a slot freed at t can be reused at t.
        Arrays.sort(events, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));
        int active = 0, best = 0;
        for (int[] e : events) {
            active += e[1];
            best = Math.max(best, active);
        }
        return best;
    }
}
```

::: warn
Sweep line ka sabse common bug: sirf time pe sort kiya, tie-breaking socha hi nahi. Ab same time wale events ka order input pe depend karta hai, aur sample test pass hone ke baad bhi bug zinda rehta hai. Comparator mein hamesha second key do, touching rule ke hisaab se.
:::

### Coordinates chhote hain: difference array

Saare time/positions chhoti range mein hon (Car Pooling mein 0 se 1000, Population mein 1950 se 2050), toh events sort karne ki bhi zaroorat nahi. [Prefix Sum](#/topic/dsa-03) wala **difference array** lo: `diff[s] += w`, `diff[e] -= w`, phir prefix sum = har point pe active weight. O(n + C), jahan C range ka size hai.

Tie-breaking yahan apne aap ho jaata hai: same index pe +w aur −w jud ke net ho jaate hain, aur us index ka prefix sum ek hi baar padhte ho. Ye exactly "end pehle" wala behaviour hai, yaani half-open. Closed interval `[l, r]` ke liye `diff[r + 1] -= w` karo, `diff[r]` nahi.

### Coordinates bade hain, ya data online aa raha hai: TreeMap

Coordinates 10^9 tak hon toh 10^9 size ka array nahi ban sakta. Do raaste:

- **Sorted events** (upar wala code): O(n log n), coordinates kitne bhi bade hon.
- **`TreeMap<Integer, Integer>` (time → net delta)**: `map.merge(s, 1, Integer::sum)`, `map.merge(e, -1, Integer::sum)`, phir `map.values()` sorted order mein ghoomo. Ye "sparse difference array" hai: same time ke deltas ek key mein jud jaate hain (half-open tie-break free mein). Asli fayda tab hai jab intervals **ek ek karke** aate hain aur har baar answer chahiye (online), jaise My Calendar II. [BST](#/topic/dsa-13) wala TreeMap yahan kaam aata hai.

### Sirf kuch points pe count chahiye: do sorted arrays

Kabhi sawaal ulta hota hai: intervals fixed hain, aur bahut saare query times diye hain. Har time t pe kitne intervals active hain? Closed intervals ke liye:

```text
active(t) = (starts <= t ki ginti) − (ends < t ki ginti)
```

Jo shuru ho chuke, unmein se woh ghatao jo t se pehle khatam ho gaye. Starts aur ends ko **alag alag** sort karo, aur har query pe do [binary searches](#/topic/dsa-07): O((n + q) log n).

## Min-heap of end times: kitne rooms chahiye

Meeting Rooms ka doosra classic solution: meetings ko **start se sort** karo, aur ek **min-heap** mein har room ki latest meeting ka end time rakho ([Heap](#/topic/dsa-14)). Heap ka top = woh room jo sabse pehle khaali hoga.

Har nayi meeting pe:

- `heap.peek() <= meeting.start` (half-open) → sabse jaldi khaali hone wala room free ho chuka hai. Use reuse karo: `poll`.
- Nayi meeting ka end heap mein daalo: `offer`.

End mein heap ka size = kitne rooms khule = answer.

Kyun sahi hai? Naya room tabhi khulta hai jab heap ka top bhi `> start` hai. Heap ki har entry kisi room ki latest meeting hai, jo `start` pe ya usse pehle shuru hui aur `start` ke baad khatam hogi. Matlab us pal saare rooms busy hain aur nayi meeting bhi chal rahi hai, toh heap size kabhi maximum overlap se zyada nahi hota (aur usse kam mein kaam chal nahi sakta). Bonus: heap mein `{end, roomId}` rakho toh ye bhi pata chalta hai ki kaunsi meeting kis room mein gayi; sweep line sirf ginti deta hai.

```java
class MeetingRooms {
    // Minimum rooms for half-open meetings [start, end).
    static int minRooms(int[][] meetings) {
        int[][] sorted = meetings.clone();                      // reorder a copy, not the caller's array
        Arrays.sort(sorted, (a, b) -> Integer.compare(a[0], b[0]));
        PriorityQueue<Integer> ends = new PriorityQueue<>();     // end time of each room's latest meeting
        for (int[] m : sorted) {
            if (!ends.isEmpty() && ends.peek() <= m[0]) ends.poll();   // earliest room is free: reuse it
            ends.offer(m[1]);
        }
        return ends.size();
    }
}
```

Closed rule (touching = clash) mein bas `<=` ki jagah `<` aayega.

## Do sorted lists ka intersection: two pointers

Do lists A aur B hain, dono sorted aur apne andar disjoint (jaise do logon ke free slots). Dono ka common hissa chahiye.

```text
A          [========]     [========]     [==]
B             [==============]     [==]
A∩B           [=====]     [==]     |
        0  1  2  3  4  5  6  7  8  9 10 11 12
```

[Two Pointers](#/topic/dsa-04) jaisa: `i` A pe, `j` B pe. Har step pe `A[i]` aur `B[j]` ka intersection nikaalo (closed hai, toh `[9, 9]` jaisa ek point bhi valid hai). Phir **jo pehle khatam hota hai, uska pointer aage badhao.** Kyun? Maan lo `A[i].end < B[j].end`. B ka agla interval `B[j].end` ke baad shuru hota hai, jo `A[i].end` se bhi aage hai, toh `A[i]` aage kisi B interval ko chhoo nahi sakta. `B[j]` abhi A ke agle interval se mil sakta hai. Kul O(m + n).

## Offline queries: queries ko bhi sort kar do

Kuch questions mein bahut saari **queries** aati hain, aur har query ka answer us "best" interval pe depend karta hai jo query point ko contain kare (jaise sabse chhota). Har query pe saare intervals scan karo toh O(n · q).

**Offline** trick: answers kis order mein nikle, farak nahi padta, toh queries ko bhi sort kar lo (original index yaad rakh ke). Ab dono ko saath sweep karo:

1. Intervals start se sorted, queries increasing.
2. Har query q pe: jin intervals ka `start <= q` hai, unhe heap mein daalo (key wahi jo "best" decide kare).
3. Top ka `end < q` hai toh `poll`. Ye **lazy deletion** hai: queries aage hi badhti hain, toh expired interval kabhi kaam nahi aayega. Andar dabe expired intervals tab tak pade rahein jab tak top pe na aayein.
4. Ab heap ka top is query ka answer hai.

Har interval ek baar push, zyada se zyada ek baar pop: O((n + q) log n).

## Online booking: TreeMap wala calendar

Ab bookings **ek ek karke** aati hain, aur har booking pe turant bolna hai: accept ya reject. Har baar sort karna mehenga hai, aur sorted `ArrayList` mein insert O(n).

Agar overlap bilkul allowed nahi, toh accepted bookings disjoint hain: start se bhi sorted, end se bhi. Naye `[s, e)` ka clash sirf **do padosiyon** se ho sakta hai: jo s pe ya usse pehle shuru hui (`floorEntry(s)`), aur jo s ke baad sabse pehle shuru hoti hai (`ceilingKey(s)`). Har booking O(log n). Ye [BST](#/topic/dsa-13) wale TreeMap ka sabse classic interview use hai.

Double booking allowed ho lekin triple nahi, toh bookings overlap kar sakti hain aur padosi wala trick toot jaata hai. Tab `TreeMap<time, delta>` mein naya interval daalo, sweep karke max active dekho, aur limit cross hui toh undo. Per booking O(n).

## Skyline: sweep + max-heap with lazy deletion

Skyline Problem is topic ka boss hai, lekin andar wahi sweep line hai. Buildings `[left, right, height]` hain, aur shehar ki bahari outline chahiye. Outline ki height sirf building edges pe badalti hai, toh wahi x-coordinates sweep karo. Har x pe:

- Jo buildings x tak shuru ho chuki hain, unhe ek **max-heap** (height se) mein daalo.
- Top pe jo building x pe ya pehle khatam ho chuki, use nikaalo. Wahi lazy deletion: `PriorityQueue.remove(obj)` O(n) hai, toh expired building tabhi nikaalo jab woh top pe aaye.
- Current height = heap top (heap khaali toh 0). Pichhli height se alag hai, toh ek key point `[x, height]` output karo.

Poora code practice set mein hai.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Overlapping intervals merge karo / union | Sort by start, aakhri block se compare, `max` se end badhao |
| Sorted, disjoint list mein naya interval | Teen phase: pehle wale, overlap absorb, baad wale; O(n), sort nahi |
| Max non-overlapping / min removals / min arrows | Sort by end, greedy: jo pehle khatam ho use lo |
| Ek interval doosre ko cover karta hai | Sort start asc, end desc; running max end |
| Kisi pal max kitne saath (rooms, passengers, peak load) | Sweep line +1/−1, tie-break touching rule se |
| Coordinates chhote (~10^6 tak) | Difference array + prefix sum |
| Coordinates bade (10^9) | Sorted events, ya `TreeMap<time, delta>` |
| Min rooms / groups, ya kaunsi meeting kis room mein | Sort by start + min-heap of end times |
| Do sorted interval lists ka common hissa | Two pointers; jo pehle khatam ho use aage badhao |
| Bahut saare point queries: "t pe kitne active" | Alag sorted starts aur ends + binary search |
| Har query ke liye best containing interval | Offline: queries sort + heap + lazy deletion |
| Bookings ek ek karke, overlap allowed nahi | `TreeMap<start, end>`: `floorEntry` + `ceilingKey` |
| Bookings ek ek karke, k overlaps tak allowed | `TreeMap<time, delta>` sweep per booking |
| Free time / gaps / khaali din | Merge karo, phir blocks ke beech ke gaps |
| Outline / skyline / har pal max height | Sweep x + max-heap (lazy deletion) |

## Pitfalls jo interval questions mein fail karwaate hain

1. **Touching rule galat.** `<` aur `<=` ka ek character answer badal deta hai. Code se pehle tay karo ki `[1,2]` aur `[2,3]` saath hain ya nahi, phir har comparison (merge, greedy, heap, sweep tie-break) usi rule se likho.
2. **Comparator overflow.** `(a, b) -> a[0] - b[0]` chhote numbers pe chalta hai, lekin Minimum Arrows mein values poori int range mein hain. `2147483647 - (-2147483646)` overflow hoke negative ban jaata hai, aur sort ulta. Hamesha `Integer.compare(a[0], b[0])` likho.
3. **Input intervals ko mutate karna.** Result list mein input ka hi array daal ke `last[1] = max(...)` kiya, toh caller ka data badal gaya. Result mein naya `int[]` daalo. `Arrays.sort(intervals, ...)` bhi input ka order badalta hai: LeetCode pe theek, real code mein copy pe sort karo ya interviewer se poochh lo.
4. **Aakhri merged interval bhool jaana.** `curStart` / `curEnd` variables ke saath merge karte ho toh loop ke baad aakhri block alag se add karna padta hai, aur log bhool jaate hain. Result list ke aakhri element ko hi "current block" banao: koi aakhri step bachta hi nahi.
5. **Sweep mein tie-break na dena** (upar wala warn).
6. **Closed interval pe difference array mein `diff[r]`.** Closed `[l, r]` ke liye `diff[r + 1] -= w`, aur array size `maxCoord + 2`.
7. **`List<int[]>` se `int[][]`.** `list.toArray(new int[0][])` likho; `(int[][]) list.toArray()` ClassCastException deta hai.
8. **Empty input.** Insert Interval mein list khaali ho sakti hai; `intervals[0]` tabhi chhuo jab constraints `n ≥ 1` guarantee karein.

::: interview
Interval question pe clean opening: (1) "Closed hain ya half-open, touching overlap hai?" (2) "Input sorted hai? Mutate kar sakta hoon?" (3) "Coordinates ki range?" (chhoti → difference array, badi → sort ya TreeMap). (4) "Saare intervals ek saath milenge ya ek ek karke?" Phir pattern ka naam lo: "Ye activity selection hai, sort by end, exchange argument se greedy sahi hai." Interviewer samajh jaata hai ki tum is family ko pehchaante ho.
:::

::: tutorial merge-intervals
#### Problem (apne words mein)
Intervals ki ek list di hai, kisi bhi order mein. Jo intervals overlap karte hain unhe jod do, aur aisi list return karo jismein koi do interval overlap na karein aur jo milke wahi saare points cover kare. Intervals closed hain, toh touching bhi overlap hai: `[1, 4]` aur `[4, 5]` milke `[1, 5]`.

Example: `[[1,3],[2,6],[8,10],[15,18]]` → `[[1,6],[8,10],[15,18]]`. `[[1,4],[4,5]]` → `[[1,5]]`.

#### Brute force
Har pair `(i, j)` check karo. Overlap mile toh dono ko unke union se replace karo, aur phir shuru se scan karo, jab tak koi pair overlap na kare. Har merge ke baad poora pair-scan dobara: worst case O(n³). Thoda better: overlap ko graph ka edge maano, connected components nikaalo, aur har component ka `[min start, max end]` lo. Fir bhi saare pairs check karne mein O(n²). Dono mein intervals ke order ka koi fayda nahi uthaya.

#### Optimal intuition
Pattern: **sort by start + merge into the last block**. Start se sort karne ke baad left se right chalo, aur result list ka **aakhri element** hi "current block" hai:

- `in[0] <= last[1]` → overlap ya touch. Block ko badhao: `last[1] = max(last[1], in[1])`. `max` isliye ki naya interval poora andar (nested) bhi ho sakta hai.
- Warna gap hai → naya block, result mein ek **naya** `int[]` (input ka array nahi, taaki baad mein `last[1]` badalne se caller ka data na badle).

Sirf aakhri block se compare kyun kaafi hai? Naye interval ka start ab tak ke har start se bada ya barabar hai, aur pichhle blocks aakhri block ke start se pehle hi khatam ho chuke hain. Toh woh unhe chhoo nahi sakta. Aur kyunki current block hamesha result list mein hi baitha hai, loop ke baad "aakhri block add karna" wala step hi nahi bachta.

#### Dry run
Input `[[8,10],[1,3],[2,6],[10,11]]`:

```text
[8,10]                         [=====]
[1,3]     [=====]
[2,6]        [===========]
[10,11]                              [==]
          1  2  3  4  5  6  7  8  9 10 11
```

Sort by start: `[1,3], [2,6], [8,10], [10,11]`.

| Step | Interval | Last block | Check | Action | Result |
|---|---|---|---|---|---|
| 1 | [1,3] | – | list khaali | naya block | [1,3] |
| 2 | [2,6] | [1,3] | 2 ≤ 3, overlap | end = max(3, 6) = 6 | [1,6] |
| 3 | [8,10] | [1,6] | 8 > 6, gap | naya block | [1,6], [8,10] |
| 4 | [10,11] | [8,10] | 10 ≤ 10, touch | end = max(10, 11) = 11 | [1,6], [8,11] |

```text
result    [==============]     [========]  [1, 6], [8, 11]
          1  2  3  4  5  6  7  8  9 10 11
```

#### Java code
```java
class Solution {
    public int[][] merge(int[][] intervals) {
        Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]));   // sort by start
        List<int[]> merged = new ArrayList<>();
        for (int[] in : intervals) {
            if (merged.isEmpty() || merged.get(merged.size() - 1)[1] < in[0]) {
                merged.add(new int[]{in[0], in[1]});      // gap: start a new block (a copy, input stays untouched)
            } else {
                int[] last = merged.get(merged.size() - 1);
                last[1] = Math.max(last[1], in[1]);       // overlap or touch: stretch the last block
            }
        }
        return merged.toArray(new int[0][]);
    }
}
```

#### Complexity
Time: O(n log n) — sort; uske baad ek O(n) pass. Space: O(n) — output list; Java object arrays ko TimSort se sort karta hai, jo O(n) tak extra le sakta hai.

#### Common mistakes
- `last[1] = in[1]` likhna, `max` ke bina: `[[1,10],[2,3]]` pe `[[1,3]]` aa jaata hai.
- Check mein `<` ki jagah `<=` ulta likhna (`last[1] <= in[0]` pe naya block): `[[1,4],[4,5]]` merge nahi hota.
- `curStart` / `curEnd` variables wale version mein loop ke baad aakhri block add karna bhool jaana.
- Result mein input ka hi array daal ke usko modify karna: caller ke intervals badal jaate hain. Ya comparator `a[0] - b[0]`, jo bade values pe overflow karta hai.
:::

::: tutorial insert-interval
#### Problem (apne words mein)
Ek list di hai jo start se sorted hai aur jiske intervals aapas mein overlap nahi karte. Usmein ek naya interval daalo, aur zaroorat ho toh merge karo, taaki list phir se sorted aur non-overlapping rahe. Touching yahan bhi merge hota hai. Original list khaali bhi ho sakti hai.

Example: `[[1,3],[6,9]]`, naya `[2,5]` → `[[1,5],[6,9]]`. `[]`, naya `[5,7]` → `[[5,7]]`.

#### Brute force
Naya interval list ke end mein jodo aur Merge Intervals chala do. Sahi answer, lekin O(n log n) sort, jabki list pehle se sorted thi: woh information waste ho gayi. Interviewer turant poochega "sort ki zaroorat kyun hai?"

#### Optimal intuition
Pattern: **three-phase linear scan**. List sorted aur disjoint hai, toh starts bhi badhte hain aur ends bhi. Naye interval `[s, e]` ke hisaab se har purana interval teen groups mein se ek mein aata hai, aur groups order mein hi aate hain:

1. **Poori tarah pehle**: `end < s`. Jaisa hai waisa copy.
2. **Overlap**: `start <= e`. Sabko naye interval mein absorb karo: `s = min(s, start)`, `e = max(e, end)`.
3. **Poori tarah baad mein**: baaki sab. Copy.

Phase 2 ke baad merged `[s, e]` **hamesha** add karo, chahe kuch absorb hua ho ya nahi (naya interval kisi gap mein bhi gir sakta hai). `s` aur `e` local variables hain, toh `newInterval` array bhi nahi badalta.

Phase 1 ki condition strict `<` hai, kyunki touching merge hota hai: `[1,2]` aur naya `[2,5]` ek ho jaane chahiye.

#### Dry run
List `[[1,2],[3,5],[6,7],[9,10],[12,14]]`, naya `[4,9]`:

```text
list    [==]  [=====]  [==]     [==]     [=====]
new              [==============]
        1  2  3  4  5  6  7  8  9 10 11 12 13 14
```

| Interval | Phase | Check | s, e after | Result so far |
|---|---|---|---|---|
| [1,2] | 1 | 2 < 4 | 4, 9 | [1,2] |
| [3,5] | 2 | 5 ≥ 4 (phase 1 khatam), 3 ≤ 9 | 3, 9 | [1,2] |
| [6,7] | 2 | 6 ≤ 9 | 3, 9 | [1,2] |
| [9,10] | 2 | 9 ≤ 9 (touch) | 3, 10 | [1,2] |
| [12,14] | – | 12 > 10, phase 2 khatam | – | [1,2], **[3,10]** |
| [12,14] | 3 | baaki sab copy | – | [1,2], [3,10], [12,14] |

```text
result  [==]  [====================]     [=====]
        1  2  3  4  5  6  7  8  9 10 11 12 13 14
```

#### Java code
```java
class Solution {
    public int[][] insert(int[][] intervals, int[] newInterval) {
        List<int[]> res = new ArrayList<>();
        int i = 0, n = intervals.length;
        int start = newInterval[0], end = newInterval[1];
        while (i < n && intervals[i][1] < start) {       // phase 1: ends before the new one starts
            res.add(intervals[i++]);
        }
        while (i < n && intervals[i][0] <= end) {        // phase 2: overlaps (touching included), absorb it
            start = Math.min(start, intervals[i][0]);
            end = Math.max(end, intervals[i][1]);
            i++;
        }
        res.add(new int[]{start, end});                  // always added, even if nothing was absorbed
        while (i < n) {                                  // phase 3: everything after
            res.add(intervals[i++]);
        }
        return res.toArray(new int[0][]);
    }
}
```

#### Complexity
Time: O(n) — har interval ek baar dekha, koi sort nahi. Space: O(n) — output list.

#### Common mistakes
- Phase 1 mein `<=` likhna: `[[1,2]]` + `[2,5]` pe `[[1,2],[2,5]]` aata hai, jabki `[[1,5]]` chahiye.
- Merged interval sirf phase 2 ke loop ke andar add karna: jab kuch absorb nahi hota (naya interval kisi gap mein gira), tab woh output se gayab.
- Poori list dobara sort karna: chalta hai, lekin O(n log n) aur interviewer ka follow-up pakka.
- Position dhoondhne ke liye binary search laga ke O(log n) claim karna: output list banane mein O(n) lagta hi hai.
:::

::: tutorial non-overlapping-intervals
#### Problem (apne words mein)
Intervals ki ek list di hai. Kam se kam kitne intervals hataoge taaki bache hue intervals mein koi do overlap na karein? Yahan touching overlap **nahi** hai: `[1,2]` aur `[2,3]` saath reh sakte hain.

Example: `[[1,2],[2,3],[3,4],[1,3]]` → 1 (`[1,3]` hatao). `[[1,2],[1,2],[1,2]]` → 2. `[[1,2],[2,3]]` → 0.

#### Brute force
Har subset try karo (2^n), check karo ki uske andar koi pair overlap na kare, aur sabse bada valid subset lo. Answer `n − size`. O(2^n · n²). Thoda better DP: start se sort karo, `dp[i]` = interval i pe khatam hone wala sabse lamba non-overlapping chain = `1 + max(dp[j])` jahan `end[j] <= start[i]`. O(n²), aur n 10^5 tak hai: TLE.

#### Optimal intuition
Pattern: **sort by end + greedy (activity selection)**. Minimum hataana = maximum rakhna. Toh sawaal ban gaya: zyada se zyada kitne non-overlapping intervals rakh sakte ho?

Greedy: end se sort karo. Pehla interval rakho (sabse pehle khatam hota hai). Aage har interval: agar uska `start >= lastEnd` hai toh rakh lo aur `lastEnd` update karo, warna hata do. `>=` isliye ki touching allowed hai.

Ye sahi kyun hai: concept section wala exchange argument. Sabse pehle khatam hone wala interval kisi bhi optimal answer ke pehle interval ki jagah le sakta hai, aur aage ke liye utni hi ya zyada jagah chhodta hai. Sort by start fail hota hai: ek lamba `[1,100]` sabse pehle shuru hota hai aur sab kuch kha jaata hai.

Note: overlap milne pe jo hataya, uska `lastEnd` kabhi mat lo. `lastEnd` hamesha **rakhe gaye** interval ka end hai.

#### Dry run
Input `[[1,3],[2,4],[3,5],[1,6],[5,7]]` (half-open, touching allowed):

```text
A        [=====)                 [1, 3)
B           [=====)              [2, 4)
C              [=====)           [3, 5)
D        [==============)        [1, 6)
E                    [=====)     [5, 7)
      0  1  2  3  4  5  6  7  8
```

End se sorted: A(3), B(4), C(5), D(6), E(7).

| Interval | lastEnd | start ≥ lastEnd? | Action | Kept |
|---|---|---|---|---|
| A [1,3) | – | pehla | rakho, lastEnd = 3 | 1 |
| B [2,4) | 3 | 2 < 3 | hatao | 1 |
| C [3,5) | 3 | 3 ≥ 3 (touch) | rakho, lastEnd = 5 | 2 |
| D [1,6) | 5 | 1 < 5 | hatao | 2 |
| E [5,7) | 5 | 5 ≥ 5 | rakho, lastEnd = 7 | 3 |

Kept = 3 (A, C, E), toh answer = 5 − 3 = **2**.

#### Java code
```java
class Solution {
    public int eraseOverlapIntervals(int[][] intervals) {
        Arrays.sort(intervals, (a, b) -> Integer.compare(a[1], b[1]));   // earliest end first
        int kept = 1;
        int lastEnd = intervals[0][1];                     // end of the last interval we kept
        for (int i = 1; i < intervals.length; i++) {
            if (intervals[i][0] >= lastEnd) {              // starts after (or exactly at) the last end: keep it
                kept++;
                lastEnd = intervals[i][1];
            }                                              // else: overlaps, remove it (lastEnd stays)
        }
        return intervals.length - kept;
    }
}
```

#### Complexity
Time: O(n log n) — sort; greedy pass O(n). Space: O(1) extra, sort ke alaawa.

#### Common mistakes
- Start se sort karke pehla interval rakhna: `[[1,100],[2,3],[4,5]]` pe answer 2 aata hai, sahi 1 hai.
- `>` likhna `>=` ki jagah: touching ko overlap maan liya, `[[1,2],[2,3]]` pe 1 aata hai, sahi 0.
- Hataaye gaye interval ka end `lastEnd` mein daal dena.
- Removals seedha ginne ki koshish mein "kaunsa hataun" ka faisla galat lena (jo baad mein khatam ho, woh hatao). `n − kept` wala tareeka zyada saaf hai.
:::

::: tutorial car-pooling
#### Problem (apne words mein)
Ek car sirf ek direction mein chalti hai aur usmein `capacity` seats hain. Har trip `[numPassengers, from, to]` hai: itne log `from` km pe chadhte hain aur `to` km pe utarte hain. Batao saare trips bina capacity cross kiye poore ho sakte hain ya nahi. Locations 0 se 1000 ke beech hain. Jo `to` pe utarte hain unki seat usi point pe khaali ho jaati hai.

Example: trips `[[2,1,5],[3,3,7]]`, capacity 4 → false (km 3 se 5 tak 5 log). Capacity 5 → true.

#### Brute force
Car mein log sirf pickup points pe badhte hain. Toh har trip ke `from` pe ruk ke dekho: kitne trips us point pe active hain (`from_j <= x < to_j`), unke passengers jodo, aur capacity se compare karo. n points × n trips = O(n²). (Har km 0..1000 pe aisa karna bhi chalega, lekin coordinates 10^9 hote toh woh namumkin hota.)

#### Optimal intuition
Pattern: **sweep line with weighted events**, aur coordinates chhote hain toh **difference array**. Car ka load sirf do jagah badalta hai: pickup pe `+p`, drop pe `−p`. Har trip ko do events mein todo, location ke order mein chalo, running load rakho. Load kabhi capacity se upar gaya → false.

Same location pe drop aur pickup dono hon toh? Log `to` pe utar jaate hain, toh seat wahin khaali: **drop pehle**. Yaani trip `[from, to)` half-open hai.

- **Difference array** (locations ≤ 1000): `diff[from] += p`, `diff[to] -= p`, phir 0 se 1000 tak prefix sum. Same index pe +p aur −p jud jaate hain, toh drop-pehle wala rule free mein. O(n + 1000).
- **Sorted events** (agar locations bade hote): `(location, delta)` pe sort, same location pe negative delta pehle. O(n log n).

#### Dry run
Trips `[[2,1,5],[3,3,7],[2,5,8]]`, capacity 5:

```text
t1 (2)       [===========)              2 log, 1 -> 5
t2 (3)             [===========)        3 log, 3 -> 7
t3 (2)                   [========)     2 log, 5 -> 8
          0  1  2  3  4  5  6  7  8  9
```

Sorted events (same location pe drop pehle):

| Event (location, delta) | Load after | ≤ 5? |
|---|---|---|
| (1, +2) | 2 | ✓ |
| (3, +3) | 5 | ✓ |
| (5, −2) t1 utra | 3 | ✓ |
| (5, +2) t3 chadha | 5 | ✓ |
| (7, −3) | 2 | ✓ |
| (8, −2) | 0 | ✓ |

Answer **true**. Agar km 5 pe pickup pehle kiya hota toh load ek pal ke liye 7 dikhta aur galat false aata. Difference array mein `diff[5] = −2 + 2 = 0`, toh prefix sums 0, 2, 2, 5, 5, 5, 5, 2, 0 (km 0 se 8): max 5, wahi answer.

#### Java code
Difference array (locations 0 se 1000):

```java
class Solution {
    public boolean carPooling(int[][] trips, int capacity) {
        int[] diff = new int[1001];                // locations are 0..1000
        for (int[] t : trips) {
            diff[t[1]] += t[0];                    // passengers get in at 'from'
            diff[t[2]] -= t[0];                    // and are out at 'to' (seat free right there)
        }
        int load = 0;
        for (int x = 0; x <= 1000; x++) {
            load += diff[x];                       // net change at x: drop and pickup already combined
            if (load > capacity) return false;
        }
        return true;
    }
}
```

Sorted events (coordinates kitne bhi bade hon):

```java
class Solution {
    public boolean carPooling(int[][] trips, int capacity) {
        int n = trips.length;
        int[][] events = new int[2 * n][];
        for (int i = 0; i < n; i++) {
            events[2 * i] = new int[]{trips[i][1], trips[i][0]};        // pickup: +passengers
            events[2 * i + 1] = new int[]{trips[i][2], -trips[i][0]};   // drop: -passengers
        }
        // By location; at the same location the negative delta (drop) comes first.
        Arrays.sort(events, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(a[1], b[1]));
        int load = 0;
        for (int[] e : events) {
            load += e[1];
            if (load > capacity) return false;
        }
        return true;
    }
}
```

#### Complexity
Difference array — Time: O(n + C), C = 1001. Space: O(C). Sorted events — Time: O(n log n). Space: O(n).

#### Common mistakes
- Same location pe pickup ko drop se pehle process karna: `[[2,1,5],[3,5,7]]`, capacity 3 pe galat false.
- Closed interval ki aadat mein `diff[to + 1] -= p` likhna: log ek km zyada baithe rehte hain.
- Array size 1000 rakhna: `to = 1000` pe ArrayIndexOutOfBoundsException.
- Sirf `from` pe check karna aur load ko saare trips ka total maan lena: jo pehle utar chuke, unhe bhi gin liya.
:::

::: practice minimum-number-of-arrows-to-burst-balloons
@hint
Jo balloon sabse pehle "khatam" hota hai, use kisi na kisi arrow se phootna hi hai. Us arrow ko kahan maaroge taaki woh aage ke zyada se zyada balloons bhi pakde?
@approach
Sort by end + greedy: Non-overlapping Intervals ka closed-rule wala bhai.

1. Balloons ko end se sort karo, `Integer.compare` se: values poori int range mein hain, `a[1] - b[1]` overflow karega.
2. Pehla arrow pehle balloon ke **end** pe: ye sabse right jagah hai jahan woh balloon phir bhi phootta hai, toh aage ke zyada balloons pakadti hai.
3. Aage har balloon: `start <= arrowAt` hai toh woh isi arrow se phoot gaya (touching bhi, closed hai). Warna naya arrow, uske end pe.

Time: O(n log n). Space: O(1) extra, sort ke alaawa.

```java
class Solution {
    public int findMinArrowShots(int[][] points) {
        Arrays.sort(points, (a, b) -> Integer.compare(a[1], b[1]));   // no subtraction: values span all of int
        int arrows = 1;
        int arrowAt = points[0][1];                  // shoot at the end of the earliest-ending balloon
        for (int i = 1; i < points.length; i++) {
            if (points[i][0] > arrowAt) {            // this balloon starts after the arrow: needs a new one
                arrows++;
                arrowAt = points[i][1];
            }
        }
        return arrows;
    }
}
```
:::

::: practice interval-list-intersections
@hint
Do pointers rakho, ek har list pe. Current pair ka intersection nikaalne ke baad, kis list ka current interval ab kisi kaam ka nahi raha?
@approach
Two pointers on intervals.

1. `lo = max(A[i][0], B[j][0])`, `hi = min(A[i][1], B[j][1])`. `lo <= hi` toh `[lo, hi]` add karo. Closed intervals hain, toh `[5, 5]` jaisa single point bhi valid intersection hai.
2. Jiska end chhota hai uska pointer aage badhao. Woh interval doosri list ke kisi agle interval ko chhoo nahi sakta, kyunki woh sab doosri list ke current interval ke end ke baad shuru hote hain.
3. Koi ek list khatam → ruk jao.

Time: O(m + n). Space: O(1) extra, output ke alaawa.

```java
class Solution {
    public int[][] intervalIntersection(int[][] firstList, int[][] secondList) {
        List<int[]> res = new ArrayList<>();
        int i = 0, j = 0;
        while (i < firstList.length && j < secondList.length) {
            int lo = Math.max(firstList[i][0], secondList[j][0]);
            int hi = Math.min(firstList[i][1], secondList[j][1]);
            if (lo <= hi) res.add(new int[]{lo, hi});           // closed: a single point counts
            if (firstList[i][1] < secondList[j][1]) i++;        // the one that ends first is done
            else j++;
        }
        return res.toArray(new int[0][]);
    }
}
```
:::

::: practice divide-intervals-into-minimum-number-of-groups
@hint
Ye Meeting Rooms wala sawaal hai, bas yahan touching intervals bhi clash karte hain. Heap wali condition mein ek character badlega.
@approach
Sort by start + min-heap of end times. Heap mein har group ka aakhri end.

1. Intervals ko start se sort karo.
2. Naya `[l, r]`: heap ka top (sabse jaldi khaali hone wala group) `< l` hai toh woh group free hai, `poll`. Closed intervals hain (`[1,5]` aur `[5,8]` intersect), isliye strict `<`, `<=` nahi.
3. `offer(r)`. End mein heap ka size = groups.

Answer = kisi bhi point pe max overlap, isliye sweep bhi chalta hai: coordinates ≤ 10^6, toh `diff[l]++`, `diff[r + 1]--` aur prefix max.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public int minGroups(int[][] intervals) {
        Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]));
        PriorityQueue<Integer> ends = new PriorityQueue<>();   // last end of each group, earliest on top
        for (int[] in : intervals) {
            if (!ends.isEmpty() && ends.peek() < in[0]) ends.poll();   // strict: touching intervals clash
            ends.offer(in[1]);
        }
        return ends.size();
    }
}
```
:::

::: practice my-calendar-i
@hint
Accepted bookings kabhi overlap nahi karti, toh unhe start ke order mein rakho. Naye booking ke liye kitne purane bookings check karne padenge?
@approach
TreeMap floor/ceiling. `TreeMap<start, end>` mein accepted bookings. Naya `[start, end)`:

1. `floorEntry(start)`: jo booking start pe ya usse pehle shuru hui. Uska end `> start` hai toh clash.
2. `ceilingKey(start)`: jo booking start ke baad sabse pehle shuru hoti hai. Woh `< end` hai toh clash.
3. Dono theek → `put(start, end)`, true.

Sirf do padosi kyun? Bookings disjoint hain: floor se pehle wali sab floor ke shuru hone se pehle khatam ho chuki hain, aur ceiling ke baad wali sab ceiling ke baad shuru hoti hain. Half-open hai, toh `prev.end == start` clash nahi.

Time: O(log n) per booking. Space: O(n). (List pe har booking ka O(n) check bhi pass ho jaata hai, lekin interviewer TreeMap wala answer sunna chahta hai.)

```java
class MyCalendar {
    private final TreeMap<Integer, Integer> booked = new TreeMap<>();   // start -> end, all disjoint

    public MyCalendar() {
    }

    public boolean book(int startTime, int endTime) {
        Map.Entry<Integer, Integer> prev = booked.floorEntry(startTime);   // starts at or before startTime
        if (prev != null && prev.getValue() > startTime) return false;     // still running at startTime
        Integer nextStart = booked.ceilingKey(startTime);                  // first booking starting at/after startTime
        if (nextStart != null && nextStart < endTime) return false;        // starts before we end
        booked.put(startTime, endTime);
        return true;
    }
}
```
:::

::: practice remove-covered-intervals
@hint
Start se sort karo. Same start wale do intervals mein kaun pehle aaye, taaki chhota wala "covered" pakda jaaye?
@approach
Sort by start asc, end desc.

1. Sort: start chhota pehle; start barabar ho toh end **bada** pehle.
2. Ab har pichhle interval ka start current se chhota ya barabar hai. Toh current covered hai agar aur sirf agar kisi pichhle ka end `>=` current end ho, yaani `maxEnd >= cur.end`.
3. Warna current bachta hai: `count++`, `maxEnd = cur.end`.

Tie-break kyun: `[1,2]` aur `[1,4]` mein `[1,2]` pehle aaya toh us waqt `maxEnd` chhota tha, aur woh "bacha" gina jaata, jabki `[1,4]` use cover karta hai.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int removeCoveredIntervals(int[][] intervals) {
        // Start ascending; for equal starts, the longer interval first.
        Arrays.sort(intervals, (a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0]) : Integer.compare(b[1], a[1]));
        int remaining = 0, maxEnd = Integer.MIN_VALUE;
        for (int[] in : intervals) {
            if (in[1] > maxEnd) {          // no earlier interval reaches this far: not covered
                remaining++;
                maxEnd = in[1];
            }
        }
        return remaining;
    }
}
```
:::

::: practice my-calendar-ii
@hint
Ab bookings aapas mein overlap kar sakti hain, toh do padosi dekhne se kaam nahi chalega. Har booking ke baad "kisi bhi pal max kitni bookings active hain" kaise nikaaloge?
@approach
Sweep line counting with a TreeMap (sparse difference array). `delta`: time → net change.

1. Naye `[start, end)` ke liye `delta[start] += 1`, `delta[end] -= 1`.
2. Keys sorted order mein ghoomte hue running sum lo. Kahin 3 hua toh triple booking: dono changes undo karo, false.
3. Same time ke deltas ek key mein jud jaate hain, toh half-open wala "end pehle" tie-break free mein. Zero ho chuki keys hata do taaki map chhota rahe.

Alternative: do lists, `booked` aur `overlaps` (double-booked hisse). Naya interval kisi `overlaps` se takraaye toh false; warna har `booked` ke saath uska intersection `overlaps` mein daalo aur khud `booked` mein jao.

Time: O(n) per booking, total O(n²) for n calls (1000 calls pe aaraam se). Space: O(n).

```java
class MyCalendarTwo {
    private final TreeMap<Integer, Integer> delta = new TreeMap<>();   // time -> net change in active bookings

    public MyCalendarTwo() {
    }

    public boolean book(int startTime, int endTime) {
        add(startTime, 1);
        add(endTime, -1);
        int active = 0;
        boolean ok = true;
        for (int d : delta.values()) {          // sweep in time order
            active += d;
            if (active >= 3) {                  // triple booking somewhere
                ok = false;
                break;
            }
        }
        if (!ok) {                              // undo this booking
            add(startTime, -1);
            add(endTime, 1);
        }
        return ok;
    }

    private void add(int time, int d) {
        int v = delta.getOrDefault(time, 0) + d;
        if (v == 0) delta.remove(time);         // keep the map small
        else delta.put(time, v);
    }
}
```
:::

::: practice maximum-population-year
@hint
Saal sirf 1950 se 2050 tak hain. Har insaan janm saal mein +1 aur maut saal mein −1 karta hai. Prefix Sum ka kaunsa trick yaad aaya?
@approach
Difference array.

1. `diff[birth]++`, `diff[death]--`. Maut wale saal mein insaan gina nahi jaata, yaani `[birth, death)` half-open, isliye `death + 1` nahi.
2. 1950 se 2050 tak prefix sum chalao. Count strictly `>` max ho tabhi saal note karo: tie pe sabse pehla saal hi rehta hai.

Time: O(n + 101). Space: O(1) (fixed size array).

```java
class Solution {
    public int maximumPopulation(int[][] logs) {
        int[] diff = new int[2051];
        for (int[] log : logs) {
            diff[log[0]]++;             // alive from the birth year
            diff[log[1]]--;             // not counted in the death year
        }
        int alive = 0, max = 0, bestYear = 1950;
        for (int year = 1950; year <= 2050; year++) {
            alive += diff[year];
            if (alive > max) {          // strict: keeps the earliest year on ties
                max = alive;
                bestYear = year;
            }
        }
        return bestYear;
    }
}
```
:::

::: practice count-days-without-meetings
@hint
`days` 10^9 tak ho sakta hai, toh har din ka boolean array nahi banega. Meetings ko merge karte hue beech ke gaps kaise gino?
@approach
Sort by start + merge.

1. Meetings ko start se sort karo. `coveredUntil` = ab tak ka sabse aakhri busy din (shuru mein 0).
2. Har meeting `[s, e]` (closed) pe: `s > coveredUntil + 1` hai toh beech ke `s − coveredUntil − 1` din khaali hain, jodo.
3. `coveredUntil = max(coveredUntil, e)`. `max` se overlapping aur nested meetings ek hi block ban jaate hain, toh koi din do baar nahi gina jaata.
4. End mein `days − coveredUntil` din bhi khaali hain.

Time: O(n log n). Space: O(1) extra.

```java
class Solution {
    public int countDays(int days, int[][] meetings) {
        Arrays.sort(meetings, (a, b) -> Integer.compare(a[0], b[0]));
        int free = 0, coveredUntil = 0;                   // last busy day seen so far
        for (int[] m : meetings) {
            if (m[0] > coveredUntil + 1) free += m[0] - coveredUntil - 1;   // gap before this meeting
            coveredUntil = Math.max(coveredUntil, m[1]);
        }
        return free + (days - coveredUntil);              // free days after the last meeting
    }
}
```
:::

::: practice minimum-interval-to-include-each-query
@hint
Queries ka jawab kisi bhi order mein nikaal sakte ho. Agar queries increasing order mein aayein, toh kaunse intervals "kaam ke" hain, aur kaunse hamesha ke liye bekaar ho gaye?
@approach
Offline queries + min-heap with lazy deletion.

1. Intervals ko start se sort karo. Query indices ko query value se sort karo (original index answer likhne ke liye).
2. Heap mein `{size, right}`, sabse chhota size top pe.
3. Har query q (increasing): jitne intervals ka `left <= q`, sab heap mein (pointer sirf aage badhta hai).
4. Top ka `right < q` hai toh `poll`: woh q ko contain nahi karta, aur aage ki queries aur badi hain, toh kabhi nahi karega.
5. Top ka size answer, heap khaali toh −1.

Time: O(n log n + q log q). Space: O(n + q).

```java
class Solution {
    public int[] minInterval(int[][] intervals, int[] queries) {
        Arrays.sort(intervals, (a, b) -> Integer.compare(a[0], b[0]));
        Integer[] order = new Integer[queries.length];
        for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Integer.compare(queries[a], queries[b]));   // answer queries in increasing order
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0]));   // {size, right}
        int[] ans = new int[queries.length];
        int i = 0;
        for (int qi : order) {
            int q = queries[qi];
            while (i < intervals.length && intervals[i][0] <= q) {               // every interval that has started
                heap.offer(new int[]{intervals[i][1] - intervals[i][0] + 1, intervals[i][1]});
                i++;
            }
            while (!heap.isEmpty() && heap.peek()[1] < q) heap.poll();            // lazy delete: ended before q
            ans[qi] = heap.isEmpty() ? -1 : heap.peek()[0];
        }
        return ans;
    }
}
```
:::

::: practice number-of-flowers-in-full-bloom
@hint
Har person ke liye saare flowers scan karna O(n · m) hai. Time t pe khile hue flowers = jo khil chuke, minus jo murjha chuke. Dono ginti sorted arrays mein kaise karoge?
@approach
Sorted starts + sorted ends + binary search.

1. Starts aur ends ko alag arrays mein nikaalo, dono sort karo.
2. Person time t pe aaya, bloom `[start, end]` closed hai: `bloom(t) = count(starts <= t) − count(ends < t)`.
3. `count(ends < t)` = `count(ends <= t − 1)` (t ≥ 1, overflow nahi). Dono ek hi "kitne ≤ x" binary search se.

Alternative: people ko sort karke (index yaad rakh ke) do pointers se sweep.

Time: O((n + m) log n). Space: O(n).

```java
class Solution {
    public int[] fullBloomFlowers(int[][] flowers, int[] people) {
        int n = flowers.length;
        int[] starts = new int[n], ends = new int[n];
        for (int i = 0; i < n; i++) {
            starts[i] = flowers[i][0];
            ends[i] = flowers[i][1];
        }
        Arrays.sort(starts);
        Arrays.sort(ends);
        int[] ans = new int[people.length];
        for (int i = 0; i < people.length; i++) {
            int t = people[i];
            ans[i] = countAtMost(starts, t) - countAtMost(ends, t - 1);   // started by t minus ended before t
        }
        return ans;
    }

    // Number of values <= x in a sorted array (upper-bound binary search).
    private int countAtMost(int[] sorted, int x) {
        int lo = 0, hi = sorted.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (sorted[mid] <= x) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }
}
```
:::

::: practice the-skyline-problem
@hint
Outline ki height sirf kisi building ke left ya right edge pe badal sakti hai. Har aise x pe "abhi khadi buildings mein sabse unchi" kaise nikaaloge, jab buildings beech beech mein khatam bhi ho rahi hain?
@approach
Sweep line + max-heap with lazy deletion.

1. Saare left aur right edges ki sorted list banao. Buildings left se sorted aati hain (input guarantee).
2. Har distinct x pe: jin buildings ka `left <= x`, unhe heap mein daalo: `{height, right}`, max height top pe.
3. Top ka `right <= x` hai toh `poll` (building `[left, right)` jaisi hai, x pe khatam). Neeche dabe expired buildings tab tak rehne do jab tak top pe na aayein.
4. `h` = top ki height, ya 0. Pichhli height se alag hai toh `[x, h]` add karo. Barabar ho toh skip: same height ki do lagatar lines nahi banti.

Ek x ke saare starts aur ends saath process hote hain, toh tie-breaking ka jhagda hi nahi. Touching buildings `[0,2,3]` aur `[2,5,3]` pe x = 2 pe height 3 hi rehti hai, koi nakli drop nahi.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public List<List<Integer>> getSkyline(int[][] buildings) {
        List<Integer> xs = new ArrayList<>();
        for (int[] b : buildings) {
            xs.add(b[0]);
            xs.add(b[1]);
        }
        Collections.sort(xs);
        PriorityQueue<int[]> heap = new PriorityQueue<>((a, b) -> Integer.compare(b[0], a[0]));   // {height, right}, tallest on top
        List<List<Integer>> res = new ArrayList<>();
        int i = 0, n = buildings.length, prevHeight = 0;
        for (int k = 0; k < xs.size(); k++) {
            int x = xs.get(k);
            if (k > 0 && x == xs.get(k - 1)) continue;                  // each x once
            while (i < n && buildings[i][0] <= x) {                    // buildings come sorted by left
                heap.offer(new int[]{buildings[i][2], buildings[i][1]});
                i++;
            }
            while (!heap.isEmpty() && heap.peek()[1] <= x) heap.poll(); // lazy delete: already ended
            int h = heap.isEmpty() ? 0 : heap.peek()[0];
            if (h != prevHeight) {                                      // outline changes here
                res.add(Arrays.asList(x, h));
                prevHeight = h;
            }
        }
        return res;
    }
}
```
:::

::: quiz
@q Closed intervals `[[1,4],[4,6],[7,8]]` pe Merge Intervals ka output kya hoga?
@options
- `[[1,6],[7,8]]`
- `[[1,4],[4,6],[7,8]]`
- `[[1,8]]`
- `[[1,6],[6,8]]`
@answer 1
@explain `[1,4]` aur `[4,6]` point 4 share karte hain, toh closed rule mein overlap hai aur `[1,6]` bante hain. `[7,8]` ka start 7 hai jo 6 se bada hai: 6 aur 7 ke beech koi common point nahi, toh woh alag rehta hai.
:::

::: quiz
@q Closed intervals `[3, 9]` aur `[9, 12]` ka intersection kya hai?
@options
- Koi intersection nahi
- `[9, 9]`
- `[3, 12]`
- `[9, 12]`
@answer 2
@explain Intersection = `[max(3, 9), min(9, 12)]` = `[9, 9]`. `lo <= hi` hai, toh ye valid hai: single point 9 dono mein hai. Half-open hote toh `lo < hi` chahiye hota aur koi intersection nahi hota.
:::

::: quiz
@q Zyada se zyada non-overlapping intervals chunne ke greedy mein intervals ko kis order mein process karte ho?
@options
- Start ascending
- End ascending
- Length ascending
- Jo sabse kam doosron se overlap kare, woh pehle
@answer 2
@explain Jo pehle khatam hota hai woh aage ke liye sabse zyada jagah chhodta hai (exchange argument). Start ascending `[[1,10],[2,3],[4,5]]` pe fail hota hai, aur length ascending `[[1,5],[4,7],[6,10]]` pe.
:::

::: quiz
@q Meetings half-open hain (`[start, end)`). Sweep line mein events `(time, delta)` hain: start pe +1, end pe −1. Same time wale events ka kya order hona chahiye taaki minimum rooms sahi aaye?
@options
- +1 pehle, phir −1
- −1 pehle, phir +1
- Koi farak nahi padta
- Jo input mein pehle aaya
@answer 2
@explain Jo meeting 10 baje khatam hui uska room 10 baje shuru hone wali meeting le sakti hai. +1 pehle process kiya toh ek pal ke liye nakli overlap dikhega: `[1,5)` aur `[5,9)` pe galat answer 2 aayega, jabki 1 room kaafi hai. `(time, delta)` ascending sort mein −1 apne aap pehle aata hai.
:::

::: quiz
@q Balloons ke coordinates poori int range mein hain (−2^31 se 2^31 − 1). End se sort karne ke liye kaunsa comparator sahi hai?
```java nocheck
Arrays.sort(points, /* comparator */);
```
@options
- `(a, b) -> a[1] - b[1]`
- `(a, b) -> Integer.compare(a[1], b[1])`
- `(a, b) -> (int) (a[1] - b[1])`
- `(a, b) -> Math.abs(a[1]) - Math.abs(b[1])`
@answer 2
@explain `a[1] - b[1]` int mein overflow karta hai: `2147483647 - (-2147483646)` negative ban jaata hai aur sort ulta ho jaata hai. `(int)` cast se kuch nahi badalta, kyunki subtraction pehle hi int mein ho chuka. `Math.abs` wala order hi galat hai. `Integer.compare` kabhi overflow nahi karta.
:::

::: quiz
@q 10^5 intervals hain jinke coordinates 10^9 tak jaate hain, aur 10^5 query times. Har time t pe kitne intervals active hain, ye sabse achha kaise nikaaloge?
@options
- 10^9 size ka difference array
- Starts aur ends ko alag sort karo, har query pe do binary searches
- Har query pe saare intervals scan karo
- Har interval ke saare points ek HashMap mein daalo
@answer 2
@explain `active(t) = count(starts <= t) − count(ends < t)`. Sort O(n log n), har query O(log n). 10^9 ka array memory mein nahi aayega, scan O(n · q) = 10^10 hai, aur har point daalna bhi 10^9 ke order ka kaam hai.
:::

::: quiz
@q Meetings `[0,30)`, `[5,10)`, `[10,15)`, `[15,20)` hain. Start se sort karke min-heap of end times chalaya. Kitne rooms chahiye?
@options
- 1
- 2
- 3
- 4
@answer 2
@explain `[0,30)` → heap {30}. `[5,10)`: top 30 > 5, naya room → {10, 30}. `[10,15)`: top 10 ≤ 10, room reuse → {15, 30}. `[15,20)`: top 15 ≤ 15, reuse → {20, 30}. Heap size 2. `[0,30)` poore time chalti hai, aur baaki teen ek ke baad ek doosre room mein.
:::

::: quiz
@q Interval List Intersections mein `A[i] = [5, 10]` aur `B[j] = [8, 12]` hain. `[8, 10]` add karne ke baad kaunsa pointer aage badhaoge?
@options
- i, kyunki A[i] pehle khatam hota hai
- j, kyunki B[j] baad mein shuru hua
- Dono
- Jiska start chhota hai
@answer 1
@explain B ka agla interval 12 ke baad shuru hoga, toh `A[i]` (jo 10 pe khatam hai) use chhoo nahi sakta: `A[i]` ka kaam khatam. `B[j]` ka 11 se 12 wala hissa abhi A ke agle interval se mil sakta hai, toh j ko rokna hai.
:::

::: quiz
@q Same input `[[1,2],[2,3],[3,4],[4,5]]`: Minimum Arrows (closed, touching ek arrow se phootta hai) ka answer aur Non-overlapping Intervals (touching allowed, minimum removals) ka answer kya hai?
@options
- 2 aur 0
- 4 aur 0
- 2 aur 2
- 1 aur 3
@answer 1
@explain Arrows: x = 2 pe `[1,2]` aur `[2,3]` phootte hain, x = 4 pe `[3,4]` aur `[4,5]`: 2 arrows. Non-overlapping mein touching chalta hai, toh chaaron saath reh sakte hain: 0 removals. Same greedy, sirf `>` aur `>=` ka farak.
:::

::: quiz
@q Difference array se closed interval `[l, r]` ke har point mein w jodna hai. Sahi update kaunsa hai?
@options
- `diff[l] += w; diff[r] -= w;`
- `diff[l] += w; diff[r + 1] -= w;`
- `diff[l - 1] += w; diff[r] -= w;`
- `diff[l] += w; diff[r - 1] -= w;`
@answer 2
@explain Prefix sum mein `diff[l]` ka +w l se aage har index tak pahunchta hai. Use r ke **baad** rokna hai, kyunki r bhi andar hai, toh −w `r + 1` pe. `diff[r] -= w` half-open `[l, r)` ke liye hai (Car Pooling, Population Year). Array ka size bhi `maxCoord + 2` rakho.
:::

::: drill w-int-overlap-two
@problem
Do closed intervals `[a, b]` aur `[c, d]` diye hain (`a <= b`, `c <= d`). Batao ki ye overlap karte hain ya nahi. Agar karte hain toh common hissa bhi print karo. Sirf ek point pe touch karna (jaise `[1, 3]` aur `[3, 6]`) bhi overlap hai, kyunki dono closed hain.

| Input | Output |
|---|---|
| `[1, 5]`, `[4, 8]` | `overlap [4, 5]` |
| `[1, 3]`, `[3, 6]` | `overlap [3, 3]` |
| `[1, 2]`, `[5, 7]` | `no overlap` |
@hint
Common hissa `[max(a, c), min(b, d)]` hota hai. Woh valid kab hai?
@solution
Dono intervals ka common hissa start = dono starts ka max, end = dono ends ka min. Agar `start <= end` hai toh overlap hai, warna nahi. Isse saare cases (ek doosre ke andar, partial, touch, alag) ek line mein cover ho jaate hain. Trap: chaar-paanch alag `if` likh ke cases ginna. Koi na koi case chhoot jaata hai (jaise ek interval doosre ke poora andar).

```java run
public class Main {
    static String overlap(int a, int b, int c, int d) {
        int start = Math.max(a, c), end = Math.min(b, d);
        return start <= end ? "overlap [" + start + ", " + end + "]" : "no overlap";
    }

    public static void main(String[] args) {
        System.out.println(overlap(1, 5, 4, 8));
        System.out.println(overlap(1, 3, 3, 6));
        System.out.println(overlap(1, 2, 5, 7));
    }
}
```

```output
overlap [4, 5]
overlap [3, 3]
no overlap
```

Time: O(1). Space: O(1). Half-open intervals `[a, b)` ke liye condition `start < end` ho jaati hai.
:::

::: drill w-int-point-count
@problem
Closed intervals ki list aur kuch query points diye hain. Har point ke liye batao kitne intervals use contain karte hain (`start <= p <= end`).

| Input | Output |
|---|---|
| intervals `[1, 4], [2, 6], [5, 8]`, points `[0, 2, 5, 8, 9]` | `[0, 2, 2, 1, 0]` |
| intervals `[3, 3]`, points `[3, 4]` | `[1, 0]` |
@hint
Point `p` ko contain karne wale = (jinka start `<= p` hai) minus (jo `p` se pehle hi khatam ho gaye, yaani end `< p`).
@solution
Brute force har point pe saare intervals check karta hai: O(n · q). Better: starts aur ends ko alag-alag sort karo, jaise sweep line mein events sort hote hain. Point `p` pe: `count(start <= p) - count(end < p)`. Dono counts binary search se O(log n) mein. Trap: end wale count mein `<= p` le lena. Jo interval exactly `p` pe khatam hota hai, woh closed hai, toh use abhi bhi ginna hai.

```java run
import java.util.Arrays;

public class Main {
    // number of values in sorted arr that are < x
    static int countLess(int[] arr, int x) {
        int lo = 0, hi = arr.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (arr[mid] < x) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    static int[] pointCounts(int[][] intervals, int[] points) {
        int n = intervals.length;
        int[] starts = new int[n], ends = new int[n];
        for (int i = 0; i < n; i++) { starts[i] = intervals[i][0]; ends[i] = intervals[i][1]; }
        Arrays.sort(starts);
        Arrays.sort(ends);
        int[] res = new int[points.length];
        for (int k = 0; k < points.length; k++) {
            int p = points[k];
            int started = countLess(starts, p + 1); // start <= p
            int finished = countLess(ends, p);      // end < p
            res[k] = started - finished;
        }
        return res;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(pointCounts(new int[][]{{1, 4}, {2, 6}, {5, 8}}, new int[]{0, 2, 5, 8, 9})));
        System.out.println(Arrays.toString(pointCounts(new int[][]{{3, 3}}, new int[]{3, 4})));
    }
}
```

```output
[0, 2, 2, 1, 0]
[1, 0]
```

Time: O((n + q) log n). Space: O(n) sorted copies. (`p + 1` tab overflow karega jab `p = Integer.MAX_VALUE` ho; aise inputs mein `long` use karo.)
:::

::: drill w-int-covered-length
@problem
Number line pe intervals `[l, r]` diye hain, har ek ki length `r - l` hai. Intervals overlap kar sakte hain. Sab milake number line ka **kitna hissa** cover hota hai? Overlapping hissa ek hi baar gino.

| Input | Output |
|---|---|
| `[1, 4], [2, 6], [8, 10]` | `7` (`[1, 6]` = 5, `[8, 10]` = 2) |
| `[5, 7], [1, 2], [2, 3]` | `4` (`[1, 3]` = 2, `[5, 7]` = 2) |
| `[0, 10], [2, 3]` | `10` |
@hint
Start ke hisaab se sort karo aur Merge Intervals ki tarah ek "current block" chalao.
@solution
Start se sort karo. Ek current block `[curL, curR]` rakho. Naya interval `curR` se pehle ya usi pe shuru hota hai toh block badhao (`curR = max(curR, r)`), warna current block ki length total mein jodo aur naya block shuru karo. End mein aakhri block jodna mat bhoolna. Trap: lengths seedha add karke overlap ghataane ki koshish. Teen-chaar intervals overlap hon toh ye hisaab bahut ulajh jaata hai, merge karna simple hai.

```java run
import java.util.Arrays;

public class Main {
    static long coveredLength(int[][] intervals) {
        int[][] a = intervals.clone();
        Arrays.sort(a, (x, y) -> Integer.compare(x[0], y[0]));
        long total = 0;
        int curL = a[0][0], curR = a[0][1];
        for (int i = 1; i < a.length; i++) {
            if (a[i][0] <= curR) {
                curR = Math.max(curR, a[i][1]);      // extends (or sits inside) the current block
            } else {
                total += curR - curL;                // gap: close the current block
                curL = a[i][0];
                curR = a[i][1];
            }
        }
        return total + (curR - curL);                // the last block
    }

    public static void main(String[] args) {
        System.out.println(coveredLength(new int[][]{{1, 4}, {2, 6}, {8, 10}}));
        System.out.println(coveredLength(new int[][]{{5, 7}, {1, 2}, {2, 3}}));
        System.out.println(coveredLength(new int[][]{{0, 10}, {2, 3}}));
    }
}
```

```output
7
4
10
```

Time: O(n log n) sort ki wajah se. Space: O(n) sorted copy (ya O(1) agar input sort karna allowed ho).
:::

::: tutorial c-minimum-platforms
#### Problem (apne words mein)
Ek station pe n trains aati hain. Har train ka arrival aur departure time diya hai (24-hour format, `HHMM` jaise `1015`). Ek platform pe ek waqt mein ek hi train ruk sakti hai. **Kam se kam kitne platforms** chahiye taaki kisi train ko wait na karna pade?

Rule jo hum poore sawaal mein follow karenge: agar ek train time `t` pe nikal rahi hai aur doosri `t` pe hi aa rahi hai, toh **dono ko alag platform chahiye**. Yaani departure time tak platform occupied maana jaata hai (arrival `<=` departure ho toh overlap).

Example: arrivals `[1000, 1015, 1020, 1200, 1210]`, departures `[1020, 1100, 1045, 1230, 1215]` → `3` (1020 pe teen trains station pe hain: pehli nikal rahi hai, doosri ruki hai, teesri aa rahi hai).

#### Brute force
Har train `i` ke liye gino kitni trains uske saath overlap karti hain (`arr[j] <= dep[i]` aur `arr[i] <= dep[j]`). Maximum count answer. Time O(n²).

#### Optimal intuition
Pattern: **sweep line with two sorted arrays**. Kaun si train kaun si hai, isse farak nahi padta. Bas itna chahiye ki time ke saath station pe trains ki ginti kaise badalti hai. Arrival = +1, departure = −1. Is ginti ka maximum = answer.

Arrivals aur departures **alag-alag** sort karo. Do pointers `i` (arrivals) aur `j` (departures). Agar `arr[i] <= dep[j]` hai toh agla event arrival hai: count++ (tie mein bhi arrival pehle, kyunki humare rule mein nikalti train ka platform abhi free nahi hai). Warna departure: count−−. Har step pe max update karo.

Agar question kehta ki nikalti train ka platform usi minute free ho jaata hai, toh condition `arr[i] < dep[j]` ho jaati. Interview mein ye tie rule pehle hi clear kar lo.

#### Dry run
Sorted arr = `[1000, 1015, 1020, 1200, 1210]`, sorted dep = `[1020, 1045, 1100, 1215, 1230]`.

| arr[i] | dep[j] | Event | count | max |
|---|---|---|---|---|
| 1000 | 1020 | arrival (1000 <= 1020) | 1 | 1 |
| 1015 | 1020 | arrival | 2 | 2 |
| 1020 | 1020 | arrival (tie, arrival first) | 3 | 3 |
| 1200 | 1020 | departure | 2 | 3 |
| 1200 | 1045 | departure | 1 | 3 |
| 1200 | 1100 | departure | 0 | 3 |
| 1200 | 1215 | arrival | 1 | 3 |
| 1210 | 1215 | arrival | 2 | 3 |

Saari arrivals ho gayi, loop khatam. Answer 3.

#### Java code
```java run
import java.util.Arrays;

public class Main {
    static int minPlatforms(int[] arrival, int[] departure) {
        int[] arr = arrival.clone(), dep = departure.clone();
        Arrays.sort(arr);
        Arrays.sort(dep);
        int i = 0, j = 0, count = 0, best = 0;
        while (i < arr.length) {
            if (arr[i] <= dep[j]) { // arrival first; on a tie the leaving train still holds its platform
                count++;
                i++;
                best = Math.max(best, count);
            } else {
                count--;
                j++;
            }
        }
        return best;
    }

    public static void main(String[] args) {
        System.out.println(minPlatforms(new int[]{1000, 1015, 1020, 1200, 1210}, new int[]{1020, 1100, 1045, 1230, 1215}));
        System.out.println(minPlatforms(new int[]{900, 1100}, new int[]{1000, 1130}));
        System.out.println(minPlatforms(new int[]{800, 900}, new int[]{900, 1000}));
    }
}
```

```output
3
1
2
```

Teesra example tie rule dikhata hai: 900 pe pehli train nikal rahi hai aur doosri aa rahi hai, isliye 2 platforms.

#### Complexity
Time: O(n log n), do sorts, phir ek linear sweep. Space: O(n) sorted copies (input sort karna allowed ho toh O(1)).

#### Common mistakes
- Arrivals aur departures ko pairs mein rakh ke sirf arrival se sort karna aur pairs ke saath chalna. Yahan pairing ki zaroorat hi nahi, dono alag sort karne se hi sweep sahi banta hai.
- Tie rule galat lagana: `<` aur `<=` ka farak answer badal deta hai. Question ka rule pehle confirm karo.
- `j` ko bounds check ke bina badhana. Fikr nahi: jab tak arrivals bachi hain, utni departures bhi bachi hoti hain jitni trains station pe hain, isliye `j` kabhi bahar nahi jaata. Loop condition sirf `i` pe rakho.
- Midnight cross karne wali trains (2350 se 0010). Ye simple version unhe handle nahi karta. Aise case mein minutes mein convert karke departure mein 24 × 60 jodo.
:::
