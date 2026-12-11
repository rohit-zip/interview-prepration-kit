# Probabilistic structures: Bloom filter, HyperLogLog

Kuch sawaal aise hain jinka **exact** jawab bahut mehenga hai, par **lagbhag** jawab almost free hai. "Kya ye username pehle se liya hua hai?" (1 crore usernames, har request pe DB?) "Aaj kitne **unique** users aaye?" (har user id ek HashSet mein? 50 crore ids = kai GB RAM.) "Pichle 5 minute mein top 10 trending hashtags kaunse hain?" (har hashtag ka exact counter?) In teeno ka ek hi trick hai: thodi si accuracy chhodo, aur memory 100–1000 guna kam kar lo.

Is chapter mein teen classic **probabilistic data structures**: **Bloom filter** (membership: "ye item set mein hai?"), **HyperLogLog** (cardinality: "kitne unique items?"), aur **Count-Min Sketch** (frequency: "ye item kitni baar aaya?", aur uske upar top-K / heavy hitters). Teeno ke compiled Java implementations aur deterministic demos hain. Ye structures HLD mein baar baar aate hain: [hld-09](#/topic/hld-09) ke LSM tree ka read path, [hld-13](#/topic/hld-13) ka cache penetration fix, Caffeine ka TinyLFU, web crawler ([hld-d13](#/topic/hld-d13)), ad click aggregator ([hld-d18](#/topic/hld-d18)) aur analytics dashboards.

## Probabilistic kyun? Exact ka kharcha

Socho tumhe ek web crawler ke liye yaad rakhna hai ki kaunse URLs dekh liye. 100 crore (1 billion) URLs, average URL ~80 bytes.

| Approach | Memory approx | Jawab |
|---|---|---|
| Java `HashSet<String>` | 100+ GB (string data + object headers + hash table) | Exact |
| Sirf 8-byte hashes ka set | ~8 GB + table overhead | Almost exact (hash collisions rare) |
| Bloom filter, 1% false positives | **~1.2 GB** | "Pakka nahi dekha" ya "shayad dekha" |
| Bloom filter, 0.1% false positives | **~1.8 GB** | Same, kam galti |

Bloom filter 100 GB ko ~1–2 GB mein le aaya, aur ek machine ki RAM mein fit. Cost: kabhi kabhi woh bolega "shayad dekha" jab asal mein nahi dekha (false positive). Crawler ke liye iska matlab: kuch naye URLs miss ho jaayenge. 1% miss chalega? Aksar haan.

Probabilistic structures ka general deal:

- **Fixed, chhoti memory**: kitne bhi items daalo, size same (ya slowly badhta hai).
- **Error bounded aur tunable**: tum pehle se decide karte ho kitni galti chalegi, aur us hisaab se memory.
- **Ek direction mein hi galti**: Bloom filter kabhi "nahi hai" galat nahi bolta; Count-Min Sketch kabhi kam count nahi batata. Ye one-sided error design mein bahut kaam aata hai.
- **Mergeable** (zyada tar): 100 servers ke sketches jod ke global answer. Distributed systems ke liye perfect.

| Structure | Sawaal | Galti kis tarah ki | Typical size |
|---|---|---|---|
| Bloom filter | "x set mein hai?" | False positive possible, false negative kabhi nahi | ~10 bits per item (1% FP) |
| HyperLogLog | "Kitne distinct items?" | ±~1% (standard error) | Kuch KB, chahe crores items |
| Count-Min Sketch | "x kitni baar aaya?" | Sirf over-estimate, kabhi under nahi | Kuch hazaar counters |

## Bloom filter: idea

Burton Bloom ne 1970 mein ye structure diya. Setup bahut simple hai:

- Ek **bit array** of size **m**, saare bits 0.
- **k** alag hash functions, har ek item ko 0..m−1 ke beech ek position pe map karta hai.

**Add(x)**: x ke k hash nikaalo, un k positions ke bits 1 kar do.

**MightContain(x)**: x ke k positions dekho. **Koi bhi bit 0 hai** → x **pakka** kabhi add nahi hua (kyunki add hota toh woh bit 1 hota). **Saare bits 1 hain** → x **shayad** add hua hai, ya doosre items ne milke wahi bits 1 kar diye (false positive).

Chhota example, m = 12 bits, k = 3:

```text
add("ravi"):   h1=1, h2=5, h3=9     bits: 0 1 0 0 0 1 0 0 0 1 0 0
add("meera"):  h1=3, h2=5, h3=10    bits: 0 1 0 1 0 1 0 0 0 1 1 0

check("ravi"):  1,5,9  -> all 1  -> "maybe present"    (true)
check("arjun"): 2,5,9  -> bit 2 is 0 -> "definitely not" (correct)
check("kabir"): 1,3,10 -> all 1  -> "maybe present"    (FALSE POSITIVE: bits set by ravi + meera)
```

Kabir kabhi add nahi hua, par uske teeno bits doosron ne 1 kar diye. Yahi false positive hai. Aur false negative kyun nahi ho sakta? Bits sirf 0 se 1 jaate hain, kabhi wapas 0 nahi. Jo add hua, uske bits hamesha 1 rahenge.

```mermaid
flowchart LR
    Q["mightContain(x)"] --> H["compute k positions"]
    H --> C{"all k bits = 1?"}
    C -->|no| N["Definitely NOT in set: skip DB"]
    C -->|yes| M["Maybe in set: check the real store"]
```

Is diagram mein Bloom filter ka asli use dikh raha hai: woh **real store ke aage ek sasta guard** hai. "Nahi" pe tum mehenga kaam (disk read, DB query, network call) bacha lete ho. "Shayad" pe asli store se confirm karte ho.

## False positive math aur sizing

n items daalne ke baad, ek particular bit abhi bhi 0 hone ki probability `(1 − 1/m)^(kn) ≈ e^(−kn/m)`. False positive tab hota hai jab ek naye item ke k bits sab 1 hon:

```text
p ≈ (1 − e^(−kn/m))^k
```

Isse do practical formulas nikalte hain (optimal k ke saath):

```text
m = −n × ln(p) / (ln 2)^2        bits needed
k = (m / n) × ln 2               best number of hash functions
```

| False positive rate p | Bits per item (m/n) | Best k |
|---|---|---|
| 10% | ~4.8 | 3 |
| 1% | ~9.6 | 7 |
| 0.1% | ~14.4 | 10 |
| 0.01% | ~19.2 | 13 |

Yaad rakhne layak: **1% FP ke liye ~10 bits per item, aur har 10x kam FP ke liye ~4.8 bits aur.** Item kitna bhi bada ho (80-byte URL ya 1 KB JSON), bits per item same. Isliye Bloom filter itna compact hai: woh item store hi nahi karta.

Do baatein jo log bhoolte hain:

- **k zyada hamesha behtar nahi.** Zyada hash = zyada bits 1 = array jaldi bhar jaata hai. Optimal k pe lagbhag aadhe bits 1 hote hain.
- **n se zyada items daaloge toh FP rate tezi se badhta hai.** 10,000 ke liye size kiya, 30,000 daal diye, toh 1% wala filter ~30%+ FP pe pahunch sakta hai. Isliye expected n achhe se estimate karo ya **scalable Bloom filter** use karo (bhar jaane pe ek naya, bada filter jodte jaao; Redis ka `BF.RESERVE ... EXPANSION` yahi karta hai).

### k hash functions kahan se laayein?

k alag-alag hash algorithms nahi chahiye. **Kirsch–Mitzenmacher trick**: do achhe hashes h1, h2 nikaalo, phir `g_i(x) = h1(x) + i × h2(x) (mod m)` for i = 0..k−1. Theory aur practice dono mein utna hi achha. Guava ka `BloomFilter` aur zyada tar libraries yahi karti hain (ek 128-bit Murmur3 hash ke do halves). Hash **fast aur achhe spread wala** chahiye (Murmur3, xxHash, FNV + mixer); cryptographic (SHA-256) ki zaroorat nahi, woh slow hai.

## Bloom filter aur Count-Min Sketch: Java

Neeche ek hi runnable block mein dono structures hain, aur ek deterministic hash (FNV-1a + SplitMix64 finalizer) jo har JVM pe same result deta hai. Bloom filter 10,000 usernames ke liye 1% FP pe size hota hai, phir 1,00,000 aise names check karta hai jo kabhi add nahi hue. Count-Min Sketch ek hashtag stream ke counts estimate karta hai.

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

// Deterministic 64-bit hashing: FNV-1a over UTF-8 bytes, then a SplitMix64 finalizer to spread the bits.
final class Hashing {
    static long fnv1a(String s) {
        long h = 0xcbf29ce484222325L;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            h ^= (b & 0xff);
            h *= 0x100000001b3L;
        }
        return h;
    }

    static long mix(long z) {
        z = (z ^ (z >>> 30)) * 0xbf58476d1ce4e5b9L;
        z = (z ^ (z >>> 27)) * 0x94d049bb133111ebL;
        return z ^ (z >>> 31);
    }

    static long hash64(String s) {
        return mix(fnv1a(s));
    }
}

class BloomFilter {
    private final long[] bits;
    private final int m;   // number of bits
    private final int k;   // number of hash functions

    // Standard sizing: m = -n ln(p) / (ln 2)^2, k = (m / n) ln 2
    BloomFilter(int expectedItems, double falsePositiveRate) {
        this.m = (int) Math.ceil(-expectedItems * Math.log(falsePositiveRate) / (Math.log(2) * Math.log(2)));
        this.k = Math.max(1, (int) Math.round((double) m / expectedItems * Math.log(2)));
        this.bits = new long[(m + 63) / 64];
    }

    int bitCount() { return m; }
    int hashCount() { return k; }

    // Kirsch-Mitzenmacher: k indexes from two hashes, g_i = h1 + i * h2.
    private int index(long h1, long h2, int i) {
        return (int) Long.remainderUnsigned(h1 + i * h2, m);
    }

    void add(String item) {
        long h1 = Hashing.hash64(item);
        long h2 = Hashing.mix(h1 ^ 0x9e3779b97f4a7c15L) | 1;
        for (int i = 0; i < k; i++) {
            int idx = index(h1, h2, i);
            bits[idx >>> 6] |= 1L << (idx & 63);
        }
    }

    // false = definitely not present; true = probably present
    boolean mightContain(String item) {
        long h1 = Hashing.hash64(item);
        long h2 = Hashing.mix(h1 ^ 0x9e3779b97f4a7c15L) | 1;
        for (int i = 0; i < k; i++) {
            int idx = index(h1, h2, i);
            if ((bits[idx >>> 6] & (1L << (idx & 63))) == 0) return false;
        }
        return true;
    }
}

class CountMinSketch {
    private final int depth, width;
    private final long[][] table;

    CountMinSketch(int depth, int width) {
        this.depth = depth;
        this.width = width;
        this.table = new long[depth][width];
    }

    private int col(String item, int row) {
        long h = Hashing.mix(Hashing.hash64(item) + row * 0x9e3779b97f4a7c15L);
        return (int) Long.remainderUnsigned(h, width);
    }

    void add(String item, long count) {
        for (int r = 0; r < depth; r++) table[r][col(item, r)] += count;
    }

    // Never underestimates: collisions only add. Take the minimum over rows.
    long estimate(String item) {
        long best = Long.MAX_VALUE;
        for (int r = 0; r < depth; r++) best = Math.min(best, table[r][col(item, r)]);
        return best;
    }
}

class Main {
    public static void main(String[] args) {
        BloomFilter usernames = new BloomFilter(10_000, 0.01);
        System.out.println("Bloom filter: m=" + usernames.bitCount() + " bits (" + usernames.bitCount() / 8
                + " bytes), k=" + usernames.hashCount());
        for (int i = 0; i < 10_000; i++) usernames.add("user" + i);

        int falseNegatives = 0;
        for (int i = 0; i < 10_000; i++) if (!usernames.mightContain("user" + i)) falseNegatives++;
        int falsePositives = 0;
        for (int i = 0; i < 100_000; i++) if (usernames.mightContain("guest" + i)) falsePositives++;
        System.out.println("false negatives: " + falseNegatives);
        System.out.printf("false positives: %d of 100000 (%.2f%%)%n", falsePositives, falsePositives / 1000.0);
        System.out.println("\"user42\" taken? " + usernames.mightContain("user42"));
        System.out.println("\"chai_coder\" taken? " + usernames.mightContain("chai_coder"));

        // Stream: 3 heavy hitters plus 5000 light items that appear 1-3 times each.
        CountMinSketch cms = new CountMinSketch(4, 1000);
        Map<String, Long> exact = new TreeMap<>();
        String[] heavy = {"#ipl", "#diwali", "#budget"};
        long[] heavyCounts = {50_000, 20_000, 8_000};
        for (int h = 0; h < heavy.length; h++) {
            cms.add(heavy[h], heavyCounts[h]);
            exact.merge(heavy[h], heavyCounts[h], Long::sum);
        }
        for (int i = 0; i < 5_000; i++) {
            long c = 1 + i % 3;
            cms.add("#tag" + i, c);
            exact.merge("#tag" + i, c, Long::sum);
        }
        System.out.println("Count-Min Sketch (4 x 1000 counters):");
        for (String item : new String[]{"#ipl", "#diwali", "#budget", "#tag7", "#tag4242"}) {
            System.out.println("  " + item + " exact=" + exact.get(item) + " estimate=" + cms.estimate(item));
        }
    }
}
```

```output
Bloom filter: m=95851 bits (11981 bytes), k=7
false negatives: 0
false positives: 1006 of 100000 (1.01%)
"user42" taken? true
"chai_coder" taken? false
Count-Min Sketch (4 x 1000 counters):
  #ipl exact=50000 estimate=50006
  #diwali exact=20000 estimate=20006
  #budget exact=8000 estimate=8008
  #tag7 exact=2 estimate=7
  #tag4242 exact=1 estimate=8
```

Output padho:

- **Sizing formula se m = 95,851 bits ≈ 12 KB, k = 7.** 10,000 usernames as strings Java HashSet mein ~1 MB+ lete. 80x+ kam memory.
- **False negatives: 0.** Har added username mila. Ye guarantee hai, luck nahi.
- **False positives: 1.01%**, jo design target 1% ke bilkul paas hai. Formula kaam karta hai.
- Count-Min Sketch ke estimates kabhi exact se kam nahi (50,000 → 50,006), aur heavy hitters ke liye relative error tiny hai. Chhote items (`#tag4242`: exact 1, estimate 8) ka relative error bada hai. Ye CMS ka nature hai: **bade counts ke liye accurate, chhote counts ke liye shor**. Isliye woh heavy hitters ke liye perfect hai, long tail ke liye nahi.

## Deletes: counting Bloom filter aur cuckoo filter

Plain Bloom filter se **delete nahi kar sakte.** "ravi" ko hatane ke liye uske bits 0 karoge toh bit 5 bhi 0 hoga, jo "meera" ka bhi hai. Ab "meera" ke liye filter bolega "definitely not": false negative, jo Bloom filter ki sabse badi guarantee tod deta hai.

**Counting Bloom filter**: har bit ki jagah ek chhota counter (aksar 4 bits). Add pe k counters +1, delete pe −1, check pe "saare counters > 0?". Delete ho gaya, par memory **~4x**. Aur ek risk: counter overflow (4-bit max 15), aur kisi aise item ko delete karna jo kabhi add hi nahi hua tha, doosron ke counters galat kar deta hai.

**Cuckoo filter** (Fan aur saathi, 2014): bits ki jagah har item ka chhota **fingerprint** (jaise 8–16 bits) ek cuckoo hash table mein rakhta hai. Har fingerprint ke do possible buckets hote hain; jagah na mile toh purane fingerprint ko uske doosre bucket mein "dhakka" dete hain (cuckoo bird ki tarah). Fayde: **delete support**, aur low FP rates (roughly 3% se kam) pe Bloom filter se bhi kam space, lookups mein sirf 2 memory locations. Nuksaan: table bahut bhar jaaye (~95%) toh inserts fail ho sakte hain, aur same item ko bahut baar insert nahi kar sakte.

| | Bloom | Counting Bloom | Cuckoo |
|---|---|---|---|
| Delete | ✗ | ✓ | ✓ |
| Space (1% FP) | ~9.6 bits/item | ~4x Bloom | Bloom ke aas paas, low FP pe kam |
| Lookup cost | k random bit reads | k counter reads | 2 buckets |
| Insert kabhi fail? | Nahi (bas FP badhta hai) | Counter overflow | Haan, jab table bahut bhara ho |

Practical tareeka jab delete chahiye par cuckoo filter nahi hai: **time-based rebuild**. Har raat source of truth se naya Bloom filter bana ke swap kar do. Deleted items naye filter mein nahi aayenge.

## Bloom filter: real-world use cases

### 1. LSM tree ka read path

[hld-09](#/topic/hld-09) mein dekha tha: LSM tree (Cassandra, RocksDB, HBase, ScyllaDB) mein ek key 10–20 SSTables mein se kisi mein bhi ho sakti hai. Har SSTable pe disk read = bahut slow reads. Isliye **har SSTable ka apna Bloom filter** memory mein hota hai. Read pe pehle filter: "is SSTable mein ye key pakka nahi hai" → disk read skip. 1% FP pe 20 SSTables mein se aksar sirf 1 (jisme key sach mein hai) padhni padti hai. Cassandra mein table option `bloom_filter_fp_chance` isi ko tune karta hai (memory vs disk reads ka trade-off).

### 2. Cache penetration rokna

[hld-13](#/topic/hld-13) wala attack: koi random, non-existent product IDs maang raha hai, har request cache miss aur DB miss. Fix: saari valid product IDs ka Bloom filter app memory (ya Redis) mein. "Definitely not" → seedha 404, DB tak jaao hi mat. "Maybe" → normal cache → DB flow. FP wale 1% DB tak jaate hain, jo theek hai. Naye products add hone pe filter mein bhi add karo; deleted products ke liye periodic rebuild.

### 3. "Username already taken?"

Signup form pe har keystroke pe "ye username available hai?" check. Saare 10 crore usernames ka Bloom filter (~120 MB at 1%):

- Filter bole **"definitely not taken"** → turant green tick, DB call nahi. Zyada tar naye usernames isi raaste.
- Filter bole **"maybe taken"** → DB se confirm karo (ho sakta hai false positive ho).
- **Final signup pe DB ka unique constraint hi asli guard hai.** Filter sirf UX aur load ke liye hai, correctness ke liye nahi.

### 4. Web crawler: URL seen?

Crawler ([hld-d13](#/topic/hld-d13)) har page se naye links nikaalta hai, aur use pata hona chahiye ki kaunse URLs pehle crawl ho chuke. Billions URLs ke liye exact set bahut bada. Bloom filter: "definitely not seen" → queue mein daalo; "maybe seen" → skip. FP ka matlab: kuch naye URLs kabhi crawl nahi honge. Search engine ke liye 0.1% miss acceptable hai, ya un URLs ko kisi aur raaste (sitemap, recrawl) se pakda jaata hai.

### 5. Aur jagah

- **CDN "one-hit wonders"**: Akamai ne bataya tha ki unke cache mein aane wale bahut saare objects sirf ek hi baar request hote hain. Bloom filter se track karo "ye URL pehle maanga gaya tha?" aur object ko **doosri request pe hi cache karo**. Cache disk ka bada hissa kachre se bach jaata hai.
- **Recommendation / feed dedup**: "ye article is user ko pehle dikha chuke?" per-user chhota filter (Medium jaise products ne aisa use bataya hai).
- **Distributed joins**: bade table ka Bloom filter doosre node pe bhejo, taaki sirf matching rows network pe aayein (Spark aur kai query engines ka "Bloom filter join / runtime filter").
- **Malicious URL check**: browser local filter se check kare, "maybe" pe hi server se poochhe (Chrome Safe Browsing ka purana design isi tarah ka tha; ab woh hash prefixes use karta hai).

::: interview
Bloom filter bolne ka sahi tareeka hamesha **direction** ke saath: "Bloom filter false negatives nahi deta, toh 'nahi hai' pe main DB call skip kar sakta hoon. False positive 1% pe sirf 1% extra DB calls. 10 crore keys ke liye ~120 MB, ek Redis key ya app memory mein. Deletes support nahi, toh har raat rebuild." Aur yaad rakho: Bloom filter kabhi correctness ka final guard nahi, woh sirf mehenge kaam ka filter hai.
:::

### Redis mein Bloom filter

Redis Stack (aur Redis 8, jisme ye data types core distribution ka hissa ban gaye) mein ready-made commands hain:

```text
BF.RESERVE usernames 0.001 100000000      # target error rate, expected capacity
BF.ADD usernames chai_coder               # 1 = newly added
BF.EXISTS usernames chai_coder            # 1 = maybe present, 0 = definitely not
BF.MADD / BF.MEXISTS                      # batch versions
CF.ADD / CF.DEL / CF.EXISTS               # cuckoo filter, supports delete
```

Plain Redis mein bhi `SETBIT` / `GETBIT` se khud ka Bloom filter bana sakte ho (ek bada string = bit array), aur Guava (`BloomFilter.create(Funnels.stringFunnel(UTF_8), n, fpp)`) Java mein in-process version deta hai.

## HyperLogLog: kitne unique?

Ab doosra sawaal: **cardinality**, yaani distinct count. "Aaj homepage pe kitne unique visitors aaye?", "Is ad ko kitne unique users ne dekha?", "Is search query ko kitne alag users ne type kiya?"

Exact tareeka: ek set mein saare ids. 10 crore unique users × 16 bytes id = 1.6 GB, **har counter ke liye**. Ab har page ke liye, har ad ke liye, har din ke liye ek counter chahiye: lakhs of counters × GB = impossible. HyperLogLog (Flajolet aur saathi, 2007) ek counter ko **~12 KB** mein karta hai, **~0.81% standard error** ke saath (Redis ki setting), chahe 100 crore unique items hon.

### Intuition: leading zeros aur sikke

Ek sikka uchhalo jab tak heads na aaye. Kisi ne bataya "mujhe ek baar 10 tails lagataar aaye phir heads". Andaaza lagao usne kitni baar ye game khela? Ek run mein 10 tails ki probability 1/2^10 = 1/1024. Toh usne shayad ~1000 baar khela hoga.

HyperLogLog yahi karta hai: har item ko hash karo (hash = random-jaise bits). Hash mein **leading zeros** gino. Ek random hash mein k leading zeros ki probability 1/2^(k+1). Agar ab tak ka sabse bada leading-zero run 20 hai, toh roughly 2^20 ≈ 10 lakh distinct items dekhe honge. **Duplicates ka asar nahi**: same item ka hash same, toh woh max ko nahi badalta. Isliye ye distinct count hai, total count nahi.

Problem: ek akela max bahut noisy hai (ek lucky hash ne poora estimate bigaad diya). Fix: **stochastic averaging**.

1. Hash ke pehle **p bits** se ek **register** (bucket) chuno: m = 2^p registers.
2. Baaki bits mein leading zeros + 1 gino (rank), aur us register mein max rakho.
3. End mein saare registers ka **harmonic mean** (outliers ka asar kam karta hai) lo, ek constant se correct karo: `E = α × m² / Σ 2^(−register[j])`.
4. Bahut chhote counts ke liye (jab bahut registers abhi 0 hain) **linear counting** use karo: `m × ln(m / zeroRegisters)`.

Error: **standard error ≈ 1.04 / √m**.

| p | Registers m | Error (1.04/√m) | Memory (6-bit registers) |
|---|---|---|---|
| 10 | 1,024 | ~3.25% | ~768 bytes |
| 12 | 4,096 | ~1.63% | ~3 KB |
| 14 | 16,384 | ~0.81% | ~12 KB |
| 16 | 65,536 | ~0.41% | ~48 KB |

Har register mein 6 bits kaafi hain (max rank ~64). **Redis** p = 14 use karta hai: 16,384 registers × 6 bits = 12 KB per key, 0.81% standard error. Chhoti cardinalities ke liye Redis ek **sparse** representation rakhta hai jo aur bhi kam memory leta hai.

### Mergeability: HLL ka superpower

Do HLLs ko merge karna = **register-wise max**. Result exactly wahi HLL hai jo dono streams ko ek saath daalne pe banta. Isse:

- **Distributed counting**: har server apna HLL banaye, central jagah merge. Network pe sirf 12 KB per server.
- **Time rollups**: 24 hourly HLLs merge = daily unique users. 7 daily = weekly. Exact sets ke saath ye karna padta toh har ghante ke saare ids rakhne padte.
- **Unions free hain** ("Monday OR Tuesday visitors"). **Intersections direct nahi**: inclusion–exclusion (`|A ∩ B| = |A| + |B| − |A ∪ B|`) se nikaal sakte ho, par error bahut badh jaata hai jab intersection chhota ho.

### HyperLogLog: Java demo

Chhota HLL, p = 12 (4,096 registers), deterministic hash. Monday ko 2 lakh distinct users (har ek kai baar aaya), Tuesday ko 1 lakh (jinme se 50,000 Monday wale bhi). Phir merge.

```java run
import java.nio.charset.StandardCharsets;

// A tiny HyperLogLog: 2^p registers, each keeps the max "position of first 1-bit" seen.
class HyperLogLog {
    private final int p;          // index bits
    private final int m;          // number of registers = 2^p
    private final byte[] registers;

    HyperLogLog(int p) {
        this.p = p;
        this.m = 1 << p;
        this.registers = new byte[m];
    }

    static long hash64(String s) {                       // FNV-1a + SplitMix64 finalizer
        long h = 0xcbf29ce484222325L;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x100000001b3L; }
        h = (h ^ (h >>> 30)) * 0xbf58476d1ce4e5b9L;
        h = (h ^ (h >>> 27)) * 0x94d049bb133111ebL;
        return h ^ (h >>> 31);
    }

    void add(String item) {
        long h = hash64(item);
        int idx = (int) (h >>> (64 - p));                 // first p bits pick the register
        long rest = h << p;                               // remaining bits
        int rank = Math.min(Long.numberOfLeadingZeros(rest), 64 - p) + 1;
        if (rank > registers[idx]) registers[idx] = (byte) rank;
    }

    // Merge = register-wise max. This is why HLLs from many servers combine losslessly.
    void merge(HyperLogLog other) {
        for (int i = 0; i < m; i++) registers[i] = (byte) Math.max(registers[i], other.registers[i]);
    }

    long estimate() {
        double alpha = 0.7213 / (1 + 1.079 / m);
        double sum = 0;
        int zeros = 0;
        for (byte r : registers) {
            sum += Math.pow(2, -r);
            if (r == 0) zeros++;
        }
        double raw = alpha * m * m / sum;
        if (raw <= 2.5 * m && zeros > 0) {                // small range: linear counting is better
            raw = m * Math.log((double) m / zeros);
        }
        return Math.round(raw);
    }

    int bytes() { return m; }
}

class Main {
    public static void main(String[] args) {
        HyperLogLog monday = new HyperLogLog(12);         // 4096 registers
        HyperLogLog tuesday = new HyperLogLog(12);
        for (int i = 0; i < 500_000; i++) monday.add("user" + (i % 200_000));          // 200,000 distinct
        for (int i = 0; i < 500_000; i++) tuesday.add("user" + (150_000 + i % 100_000)); // 100,000 distinct, 50,000 overlap
        System.out.println("registers: " + monday.bytes() + " (one byte each here)");
        print("monday", 200_000, monday.estimate());
        print("tuesday", 100_000, tuesday.estimate());
        monday.merge(tuesday);
        print("monday OR tuesday", 250_000, monday.estimate());
    }

    static void print(String label, long exact, long estimate) {
        System.out.printf("%-18s exact=%d estimate=%d error=%.2f%%%n",
                label, exact, estimate, 100.0 * (estimate - exact) / exact);
    }
}
```

```output
registers: 4096 (one byte each here)
monday             exact=200000 estimate=200828 error=0.41%
tuesday            exact=100000 estimate=97097 error=-2.90%
monday OR tuesday  exact=250000 estimate=247037 error=-1.19%
```

- 5 lakh events (duplicates ke saath) se 2 lakh distinct ka estimate 0.41% error ke saath, **4 KB** mein.
- Tuesday ka error −2.9% hai: p = 12 pe standard error ~1.6% hai, toh kabhi kabhi 2 standard errors tak ja sakta hai. Zyada accuracy chahiye toh p badhao (Redis jaisa p = 14 → 0.81%).
- **Merge** (register-wise max) ne union ka sahi estimate diya (2.5 lakh), bina koi id dobara dekhe. Overlap wale 50,000 users do baar nahi gine gaye.

### Redis aur real-world HLL

```text
PFADD visitors:2026-12-11 user:42 user:77 user:42     # duplicates ignored
PFCOUNT visitors:2026-12-11                           # ~2
PFMERGE visitors:week visitors:2026-12-05 ... visitors:2026-12-11
PFCOUNT visitors:2026-12-10 visitors:2026-12-11       # union count, on the fly
```

HLL har jagah hai: Google ka **HyperLogLog++** (64-bit hash, bias correction, sparse mode) BigQuery ke `APPROX_COUNT_DISTINCT` mein, Trino / Presto ka `approx_distinct`, Elasticsearch ka `cardinality` aggregation, Druid, Spark ka `approx_count_distinct`. Jab dashboard pe "unique users: 4.2M" dikhta hai, woh aksar HLL hi hai.

::: tip
Exact count kab chahiye? Billing, payments, legal reports, ya jab number kisi user ko contract ke roop mein dikhaya jaata hai. "Ad ke 1,00,000 unique views pe advertiser ko charge karo" ke liye approximate shayad theek na ho (ya contract mein likha ho). Analytics dashboard, trending, monitoring ke liye HLL perfect hai. Interview mein ye line bolna maturity dikhata hai.
:::

## Count-Min Sketch aur heavy hitters

Teesra sawaal: **frequency**. "Ye hashtag pichle 5 minute mein kitni baar aaya?" "Ye IP kitni requests bhej raha hai?" "Ye product kitni baar dekha gaya?" Har item ka exact counter = utne counters jitne distinct items (karodon). **Count-Min Sketch (CMS)** (Cormode aur Muthukrishnan, 2005) fixed memory mein ye estimate deta hai.

### Structure

- Ek 2D array: **d rows × w columns** counters, sab 0.
- Har row ka apna hash function, jo item ko us row ke ek column pe map karta hai.
- **Add(x, c)**: har row mein x ke column ka counter +c. (d updates.)
- **Estimate(x)**: har row mein x ke column ka counter padho, **minimum** lo.

```text
            col0 col1 col2 col3 col4 col5
row0 (h0):   0    5    0   12    0    3      x -> col3 : 12
row1 (h1):   7    0    9    0    0    4      x -> col2 : 9
row2 (h2):   0   10    0    0    9    2      x -> col4 : 9
estimate(x) = min(12, 9, 9) = 9
```

Kyun minimum? Har counter mein x ka asli count **plus** woh items jo us row mein x ke saath collide hue. Collisions sirf **add** karte hain (counts negative nahi), toh har counter ≥ true count. Minimum woh row hai jisme sabse kam collision hua: best estimate. Isliye **CMS kabhi underestimate nahi karta** (sirf positive updates ke saath).

**Error guarantee**: `w = ⌈e / ε⌉` aur `d = ⌈ln(1/δ)⌉` lo, toh probability ≥ 1 − δ ke saath `estimate ≤ true + ε × N`, jahan N = saare counts ka total. Example: ε = 0.001 (N ka 0.1%), δ = 0.01 → w ≈ 2,719, d = 5 → ~13,600 counters, chahe karodon distinct items hon. Error N ke relative hai, isliye bade (heavy) items ke liye relative error chhota aur chhote items ke liye bada: wahi jo upar demo mein dikha.

Ek chhota improvement: **conservative update**: add karte waqt sirf woh counters badhao jo naye minimum se kam hain. Over-estimation kaafi kam hota hai (deletes ke saath kaam nahi karta).

### Top-K / heavy hitters

CMS akela "top 10 kaunse hain" nahi batata, kyunki usne items ke naam store nahi kiye. Combo:

1. Har event pe CMS update karo, aur us item ka estimate nikaalo.
2. Ek **size K min-heap** (ya sorted map) rakho: item ka estimate heap ke minimum se bada ho toh heap mein daalo (ya update karo), aur sabse chhota nikaalo.
3. Top-K = heap. Memory = CMS + K items.

```mermaid
flowchart LR
    S["Event stream of hashtags"] --> C["Count-Min Sketch update"]
    C --> E["estimate(tag)"]
    E --> H{"> heap min?"}
    H -->|yes| P["Insert / update in top-K min-heap"]
    H -->|no| D["Ignore"]
    P --> T["Top-K trending list"]
```

Distributed setup (trending hashtags, [hld-d18](#/topic/hld-d18) jaisa click aggregation): har stream processor (Flink / Kafka Streams) apni partition ka CMS + top-K banaye per minute window; CMS **merge = cell-wise sum** (same w, d aur hash functions chahiye); merge karke global top-K. Time windows ke liye har minute ka alag sketch, aur "last 5 minute" = 5 sketches ka sum.

Doosre heavy-hitter algorithms bhi hain jo items khud track karte hain: **Misra–Gries** aur **Space-Saving** (K counters, naya item aaye aur jagah na ho toh sabse chhote counter wale ko replace). Redis ka `TOPK.*` (HeavyKeeper algorithm par based) aur `CMS.*` commands ready-made hain:

```text
CMS.INITBYPROB hashtags 0.001 0.01        # epsilon, delta
CMS.INCRBY hashtags #ipl 1
CMS.QUERY hashtags #ipl
TOPK.RESERVE trending 10
TOPK.ADD trending #ipl #diwali
TOPK.LIST trending
```

### CMS kahan dikhta hai

- **Caffeine cache ka TinyLFU** ([hld-13](#/topic/hld-13)): har key ki approximate frequency ek CMS-jaise "frequency sketch" (4-bit counters) mein, jo periodically aadhi ki jaati hai (aging). Admission decision isi se.
- **Rate limiting / abuse detection** ([hld-20](#/topic/hld-20)): har IP ka approx request count, bina har IP ka exact counter rakhe; heavy hitters ko block.
- **Network monitoring**: kaunse flows sabse zyada bandwidth kha rahe hain.
- **Trending topics / search queries**, aur **database query optimizers** (frequency statistics).

## Kaunsa structure kab: decision table

| Sawaal | Structure | Memory feel | Galti |
|---|---|---|---|
| "x kabhi dekha?" (set membership) | Bloom filter (delete chahiye toh cuckoo) | ~10 bits/item at 1% | False positive only |
| "Kitne distinct?" | HyperLogLog | ~12 KB per counter | ±0.81% (Redis) |
| "x kitni baar?" | Count-Min Sketch | d × w counters | Over-estimate only, ≤ εN |
| "Top K sabse frequent?" | CMS + min-heap, Space-Saving, Redis TOPK | K items + sketch | Chhote counts noisy |
| "p99 latency?" (quantiles over a stream) | t-digest, HDR histogram, DDSketch | KBs | Bounded rank / relative error |
| "Do sets kitne similar?" | MinHash (+ LSH for near-duplicates) | k hashes per set | Jaccard estimate ±1/√k |

Last do rows bonus hain: [hld-22](#/topic/hld-22) ke percentiles ko stream pe mergeable tareeke se nikaalne ke liye **t-digest** / **DDSketch** jaise sketches use hote hain, aur near-duplicate documents (crawler, plagiarism) ke liye **MinHash**. Naam yaad rakho; detail interview mein rarely poochhi jaati hai.

## Interview angle

Probabilistic structures interview mein do tarah aate hain:

1. **Design ke andar ek component** ke roop mein (zyada common). Tum khud bolo:
   - Crawler: "URL-seen check ke liye Bloom filter, 1 billion URLs ~1.2 GB at 1% FP."
   - Cache / KV store: "Non-existent keys ke liye Bloom filter, cache penetration se bachane ke liye."
   - Analytics / ad clicks: "Unique users per ad per hour HLL mein, hourly HLLs merge karke daily."
   - Trending: "Per-minute Count-Min Sketch + top-K heap per partition, merge karke global top-K."
2. **Direct sawaal**: "Bloom filter explain karo / false positive rate kaise kam karoge / delete kyun nahi hota?"

Har baar teen cheezein bolo: **error ki direction** (FP only / over-estimate only), **memory ka number**, aur **exact kab chahiye** (signup ka final check DB unique constraint se, billing exact counters se).

::: interview
Common follow-up: "Bloom filter bhar gaya, FP rate 1% se 20% ho gaya, ab?" Jawab: "Plain Bloom filter resize nahi hota, kyunki original items ki list nahi hai. Ya toh source of truth se bada filter rebuild karke swap karo, ya scalable Bloom filter (naye, bade sub-filters jodte jaao; check sab pe). Aur aage se expected n ka 2x headroom rakh ke size karo."
:::

## Quick recap

- Probabilistic structures thodi accuracy ke badle 100–1000x memory bachate hain, fixed size, tunable aur one-sided error ke saath, aur aksar mergeable.
- **Bloom filter**: m bits + k hashes. Add = k bits 1; check = koi 0 → definitely not, sab 1 → maybe. **False negatives kabhi nahi**, false positives `p ≈ (1 − e^(−kn/m))^k`.
- Sizing: `m = −n ln p / (ln 2)²`, `k = (m/n) ln 2`. 1% → ~9.6 bits/item, k = 7; har 10x kam FP ke liye ~4.8 bits aur. n se zyada items = FP tezi se badhta hai.
- Kirsch–Mitzenmacher: do hashes se k hashes (`h1 + i·h2`). Fast non-crypto hash (Murmur3, xxHash).
- Delete nahi: counting Bloom (4-bit counters, ~4x memory) ya **cuckoo filter** (fingerprints, delete support). Ya periodic rebuild.
- Uses: LSM SSTable reads, cache penetration, username check (DB unique constraint final), crawler URL-seen, CDN one-hit wonders. Redis `BF.*`, `CF.*`.
- **HyperLogLog**: leading zeros ka max per register (first p bits se register), harmonic mean + correction; error ≈ 1.04/√m. Redis: 16,384 registers, ~12 KB, 0.81%. Merge = register-wise max (unions, time rollups); intersection sirf inclusion–exclusion se, noisy.
- **Count-Min Sketch**: d × w counters, estimate = min over rows, **kabhi underestimate nahi**; error ≤ εN with w = e/ε, d = ln(1/δ). Merge = cell-wise sum. Top-K = CMS + min-heap (ya Space-Saving, Redis TOPK). Caffeine TinyLFU isi idea pe.
- Exact chahiye toh exact: billing, payments, final uniqueness checks.

::: card
@q Bloom filter kya hai aur kaise kaam karta hai?
@a Ek m-bit array aur k hash functions. Add(x): x ke k positions ke bits 1. Check(x): k positions mein koi bhi 0 hai toh x pakka set mein nahi; saare 1 hain toh "shayad hai" (doosre items ne bhi woh bits 1 kiye ho sakte hain). Item khud store nahi hota, isliye bahut compact: 1% false positive pe ~10 bits per item, item kitna bhi bada ho.
:::

::: card
@q Bloom filter mein false negative kyun nahi ho sakta, par false positive kyun hota hai?
@a Bits sirf 0 se 1 jaate hain, kabhi wapas nahi. Jo item add hua uske k bits hamesha 1 rahenge, toh "nahi hai" kabhi galat nahi. False positive tab jab kisi naye item ke saare k positions doosre items ke adds se pehle hi 1 ho chuke hon. Isliye use real store ke aage guard ki tarah use karte hain: "nahi" pe mehenga kaam skip, "shayad" pe asli store se confirm.
:::

::: card
@q Bloom filter ka size kaise decide karoge? 1% aur 0.1% pe kitni memory?
@a Formulas: m = −n ln p / (ln 2)², k = (m/n) ln 2. 1% FP pe ~9.6 bits per item aur k ≈ 7; 0.1% pe ~14.4 bits aur k ≈ 10. Har 10x kam FP ke liye ~4.8 bits per item aur. Example: 100 crore URLs at 1% ≈ 9.6 Gbit ≈ 1.2 GB, jabki exact HashSet 100 GB+ leta. Expected n ka headroom rakho, kyunki zyada items daalne pe FP tezi se badhta hai.
:::

::: card
@q Bloom filter se delete kyun nahi kar sakte? Alternatives?
@a Ek bit kai items share karte hain; ek item ke bits 0 karoge toh doosre items ke liye false negative aa jaayega, jo Bloom ki main guarantee tod deta hai. Alternatives: counting Bloom filter (har bit ki jagah 4-bit counter, ~4x memory, overflow risk), cuckoo filter (fingerprints in cuckoo hash table, delete support, low FP pe Bloom se bhi compact), ya source of truth se periodic rebuild aur swap.
:::

::: card
@q Bloom filter mein k alag hash functions kaise banate hain?
@a Kirsch–Mitzenmacher trick: do achhe hashes h1, h2 nikaalo aur g_i = h1 + i × h2 (mod m), i = 0..k−1. Accuracy practically same hai. Hash fast aur achha spread wala ho (Murmur3, xxHash, FNV + mixer); SHA jaisa cryptographic hash zaroori nahi aur slow hai. Distributed setup mein saare nodes ka hash deterministic aur same hona chahiye.
:::

::: card
@q LSM tree databases Bloom filters kaise use karte hain?
@a Ek key kai SSTables mein se kisi mein bhi ho sakti hai, aur har SSTable check karna = disk read. Har SSTable ka Bloom filter memory mein hota hai; read pe pehle filter check: "definitely not" wali SSTables skip. Isse point reads mein aksar sirf ek SSTable padhni padti hai. Cassandra mein `bloom_filter_fp_chance` se memory vs disk reads tune karte hain.
:::

::: card
@q Cache penetration ko Bloom filter kaise rokta hai?
@a Saari valid keys (jaise product IDs) ka Bloom filter rakho. Request aayi aur filter ne "definitely not" bola toh seedha 404, na cache na DB. "Maybe" pe normal cache-aside flow. Random non-existent IDs wala attack DB tak nahi pahunchta; sirf ~1% false positives DB tak jaate hain. Naye items filter mein add karo, deletes ke liye periodic rebuild; saath mein negative caching aur rate limiting.
:::

::: card
@q Signup pe "username taken?" check mein Bloom filter ka role kya hai?
@a Har keystroke pe DB query mehengi hai. Filter "definitely not taken" bole toh turant available dikhao, DB call nahi; "maybe taken" pe DB se confirm karo kyunki false positive ho sakta hai. Final signup pe DB ka unique constraint hi correctness guard hai; filter sirf UX aur load bachane ke liye hai.
:::

::: card
@q Cuckoo filter Bloom filter se kaise alag hai?
@a Cuckoo filter har item ka chhota fingerprint cuckoo hash table mein rakhta hai; har fingerprint ke do candidate buckets hote hain, jagah na ho toh purane fingerprint ko uske alternate bucket mein shift karte hain. Fayde: delete support, lookup sirf 2 buckets, aur low FP rates (~3% se kam) pe Bloom se kam space. Nuksaan: table bahut bhar jaaye toh insert fail ho sakta hai.
:::

::: card
@q HyperLogLog ki intuition kya hai?
@a Random hash mein k leading zeros ki probability ~1/2^(k+1); agar sabse lamba leading-zero run k hai toh roughly 2^k distinct items dekhe honge. Duplicates ka hash same hota hai, toh woh max nahi badalte, isliye ye distinct count hai. Ek max noisy hota hai, isliye hash ke pehle p bits se 2^p registers mein baanto, har register mein max rank rakho, aur sabka harmonic mean le ke correction constant lagao. Chhote counts ke liye linear counting.
:::

::: card
@q HyperLogLog ka error aur memory kitna hai? Redis mein?
@a Standard error ≈ 1.04/√m, m = registers. Redis p = 14 use karta hai: 16,384 registers × 6 bits ≈ 12 KB per key, standard error ~0.81%, chahe crores distinct items hon. Chhoti cardinality pe Redis sparse encoding se aur kam memory leta hai. Commands: PFADD, PFCOUNT, PFMERGE.
:::

::: card
@q HyperLogLogs ko merge kaise karte hain aur ye kyun important hai?
@a Merge = register-wise max, aur result exactly wahi hai jo dono streams ek saath daalne pe banta. Isse distributed counting (har server ka HLL, central merge, sirf KBs network pe) aur time rollups (24 hourly HLLs = daily uniques, 7 daily = weekly) possible hain. Union free hai; intersection sirf inclusion–exclusion se nikalta hai aur chhote overlaps pe bahut noisy hota hai.
:::

::: card
@q Count-Min Sketch kaise kaam karta hai aur kyun kabhi underestimate nahi karta?
@a d rows × w columns counters; har row ka alag hash. Add(x): har row mein x ke column ka counter badhao. Estimate(x): sab rows ke counters ka minimum. Har counter = x ka asli count + collide hue items ke counts, aur counts sirf positive hain, toh har counter ≥ true count; minimum sabse kam collision wala. Guarantee: w = e/ε, d = ln(1/δ) pe probability 1 − δ ke saath error ≤ εN.
:::

::: card
@q Top-K trending hashtags real time mein kaise nikaaloge?
@a Har stream partition pe per-minute window ka Count-Min Sketch + size-K min-heap: har event pe CMS update, estimate heap ke minimum se bada ho toh heap mein daalo. Partitions ke CMS ko cell-wise sum se merge karo (same dimensions aur hashes), candidates ko merge karke global top-K. "Last 5 minute" = 5 per-minute sketches ka sum. Alternatives: Space-Saving / Misra–Gries, Redis TOPK.
:::

::: card
@q Count-Min Sketch chhote counts ke liye kyun kam accurate hai?
@a Error bound εN hai, yaani total stream volume N ke relative, item ke apne count ke relative nahi. Heavy hitter (50,000) pe +6 ka error 0.01% hai; ek item jiska count 1 hai uspe +7 ka error 700% hai. Isliye CMS heavy hitters aur top-K ke liye perfect hai, long-tail ke exact counts ke liye nahi.
:::

::: card
@q Bloom filter, HyperLogLog aur Count-Min Sketch: kaunsa kis sawaal ke liye?
@a Bloom: membership, "x dekha hai?" (false positive only). HyperLogLog: cardinality, "kitne unique?" (±~1%). Count-Min Sketch: frequency, "x kitni baar?" (over-estimate only), plus heap se top-K. Bonus: quantiles ke liye t-digest/DDSketch, similarity ke liye MinHash.
:::

::: card
@q Probabilistic structure kab use NAHI karna chahiye?
@a Jab exact answer business ya legal requirement ho: billing ("har unique view ka paisa"), payments, inventory, final uniqueness (username ka DB unique constraint), compliance reports. Aur jab data chhota hai: 10,000 items ka HashSet sasta aur exact hai, sketch ki complexity faltu. Sketches analytics, dashboards, filters aur guards ke liye hain, source of truth ke liye nahi.
:::

::: card
@q Bloom filter apni capacity se zyada bhar gaya. Kya karoge?
@a Plain Bloom filter resize nahi hota kyunki original items stored nahi hain. Options: source of truth se naya bada filter rebuild karke atomically swap; scalable Bloom filter (bhar jaane pe naya, bada sub-filter jodo aur check sab pe karo; Redis BF expansion yahi karta hai). Aage se expected n ka headroom rakh ke size karo aur FP rate monitor karo.
:::

::: quiz
@q Bloom filter ne `mightContain("x")` pe false return kiya. Iska matlab?
@options
- x shayad set mein hai
- x pakka set mein nahi hai
- x pakka set mein hai
- Filter full ho gaya hai
@answer 2
@explain False tab aata hai jab x ka koi ek bit 0 ho. Agar x add hua hota toh woh bit 1 hota, isliye Bloom filter mein false negatives nahi hote. True ka matlab sirf "shayad".
:::

::: quiz
@q 1% false positive rate ke liye Bloom filter ko roughly kitne bits per item chahiye?
@options
- ~1 bit
- ~9.6 bits
- ~64 bits
- Item ke size jitne bytes
@answer 2
@explain m/n = −ln(0.01)/(ln 2)² ≈ 9.6 bits per item, k ≈ 7. Item ka size matter nahi karta kyunki item store hi nahi hota.
:::

::: quiz
@q Plain Bloom filter se item delete kyun nahi karte?
@options
- Delete ka API nahi hota, bas itni baat hai
- Ek bit kai items share karte hain; use 0 karne se doosre items ke liye false negatives aa jaayenge
- Delete se false positive rate badhta hai
- Bits read-only memory mein hote hain
@answer 2
@explain Bits shared hain. Deletes chahiye toh counting Bloom filter ya cuckoo filter, ya periodic rebuild.
:::

::: quiz
@q Cassandra / RocksDB jaise LSM stores mein Bloom filters ka main fayda kya hai?
@options
- Writes ko fast karna
- Point reads mein un SSTables ka disk read skip karna jinme key pakka nahi hai
- Compaction ko band karna
- Range scans ko sorted rakhna
@answer 2
@explain Har SSTable ka filter memory mein hota hai; "definitely not" wali SSTables padhni hi nahi padti, toh read amplification bahut kam.
:::

::: quiz
@q Redis HyperLogLog ka approximate memory aur standard error kya hai?
@options
- 1 MB, 0.01%
- ~12 KB, ~0.81%
- 64 bytes, 5%
- Cardinality ke proportional memory, 0% error
@answer 2
@explain Redis 16,384 registers (p = 14) × 6 bits ≈ 12 KB rakhta hai; standard error 1.04/√16384 ≈ 0.81%, cardinality kitni bhi ho.
:::

::: quiz
@q Hourly unique-visitor HyperLogLogs se daily unique visitors kaise nikaaloge?
@options
- 24 hourly counts ko jod do
- 24 hourly HLLs ko register-wise max se merge karo, phir count
- Hourly counts ka average × 24
- Ye possible nahi, daily ke liye alag raw ids chahiye
@answer 2
@explain Counts jodne se jo user kai ghante aaya woh kai baar gina jaayega. HLL merge (register-wise max, Redis PFMERGE) exact union HLL deta hai.
:::

::: quiz
@q Count-Min Sketch ka estimate true count ke comparison mein kaisa hota hai (sirf positive updates)?
@options
- Hamesha exact
- Kabhi kam, kabhi zyada
- Hamesha true count ke barabar ya usse zyada
- Hamesha true count se kam
@answer 3
@explain Har counter mein true count plus colliding items ke counts hain, toh har row ka counter ≥ true. Minimum bhi ≥ true. Sirf over-estimate.
:::

::: quiz
@q Count-Min Sketch mein width w aur depth d kis cheez ko control karte hain?
@options
- w error size (ε ≈ e/w) aur d confidence (δ ≈ e^(−d))
- w confidence, d error size
- Dono sirf speed ko
- w items ki max sankhya, d max count
@answer 1
@explain Width badhane se collisions kam, toh error εN chhota. Depth (zyada independent rows) se bound fail hone ki probability δ kam hoti hai.
:::

::: quiz
@q Ek signup system Bloom filter use karta hai. Filter ne "maybe taken" bola. Sahi action?
@options
- Username reject kar do
- DB se confirm karo, kyunki ye false positive ho sakta hai; final guard DB unique constraint hai
- Filter ko reset kar do
- User ko random username de do
@answer 2
@explain "Maybe" ka matlab confirmed nahi. Bloom filter sirf "definitely not" pe DB call bachata hai; correctness DB se aati hai.
:::

::: quiz
@q Real-time "top 10 trending hashtags" ke liye sabse suitable approach?
@options
- HyperLogLog per hashtag
- Bloom filter of hashtags
- Count-Min Sketch per window + top-K min-heap, partitions ke sketches merge karke
- Har hashtag ka exact counter ek SQL table mein har event pe UPDATE
@answer 3
@explain HLL distinct count deta hai, Bloom sirf membership. Frequency + top-K ke liye CMS + heap (ya Space-Saving / Redis TOPK). Har event pe SQL UPDATE hot rows pe contention aur load deta hai.
:::
