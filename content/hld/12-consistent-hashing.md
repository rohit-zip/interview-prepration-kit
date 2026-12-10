# Consistent hashing

[Hld-11](#/topic/hld-11) mein data ko shards mein baantna dekha. Ab ek chhota sa sawaal jo bahut bada nikalta hai: **key kis server pe jaayegi, aur server badhne ya girne pe kitni keys apni jagah chhodengi?** Seedha jawab `hash(key) % N` hai, aur wahi production mein sabse mehengi galti ban jaata hai. Consistent hashing is problem ka classic solution hai: server add ya remove ho toh sirf thodi si keys hilti hain, baaki apni jagah pe. Cassandra ka token ring, memcached clients, Envoy ka ring hash load balancer, CDN cache routing, sab isi idea pe chalte hain. Interview mein "Design a distributed cache / KV store" aaye toh ye chapter seedha kaam aayega.

## Problem: `hash(key) % N`

Socho 4 Redis cache servers hain, aur application client side pe decide karti hai ki kaunsi key kahan jaaye:

```text
server = hash("user:42") % 4
```

Simple, fast, aur load bhi barabar baant-ta hai. Jab tak N same hai, sab badhiya. Ab Diwali sale aayi aur tumne 5th server joda. N = 5 ho gaya. Kitni keys ka server badla?

### Math: 80% keys hil jaati hain

Ek key apni jagah tabhi rehti hai jab `h % 4 == h % 5`. Dono ek saath sirf tab barabar hain jab `h % 20` 0, 1, 2 ya 3 ho (20 = 4 aur 5 ka LCM). Har 20 consecutive hash values mein se sirf 4 bachti hain:

| h | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | ... | 19 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| h % 4 | 0 | 1 | 2 | 3 | 0 | 1 | 2 | 3 | 0 | 1 | ... | 3 |
| h % 5 | 0 | 1 | 2 | 3 | 4 | 0 | 1 | 2 | 3 | 4 | ... | 4 |
| Same server? | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ... | ✗ |

Toh **20% keys bachti hain, 80% hil jaati hain.** General formula: N se N + 1 servers pe jaane mein sirf `1 / (N + 1)` keys bachti hain, `N / (N + 1)` move hoti hain.

| Change | Keys jo move hoti hain (`% N`) | Ideally kitni honi chahiye |
|---|---|---|
| 4 → 5 servers | 80% | 20% |
| 10 → 11 | ~91% | ~9% |
| 100 → 101 | ~99% | ~1% |
| 5 → 4 (ek server crash) | 80% | 20% (sirf mare hue server ki keys) |

"Ideally" wala column socho: naye server ka fair share `1 / (N + 1)` hai. Sirf utni keys hilni chahiye, wo bhi purane servers se naye server ki taraf. `% N` ulta karta hai: server jitne zyada, utna bura. Neeche ke Java demo mein 1 lakh keys pe actual run: `% N` ke saath 4 → 5 servers pe **80.1%** keys move hui.

### Ye disaster kyun hai

**Cache ke liye**: 80% keys naye server pe gayi, jahan unka data hai hi nahi. Cache hit ratio 95% se girke lagbhag 20% pe aa gaya. Database pe load `5%` se `80%` miss traffic, yaani **16x**. Database ek saath itna load sambhal nahi paata, latency badhti hai, timeouts, retries, aur cascading failure. Ironically ye tab hota hai jab tumne capacity **badhai** thi. Server crash pe bhi wahi: ek server gaya, N badla, aur baaki 4 healthy servers ki bhi zyada tar keys "galat jagah" pe pahunch gayi.

**Stateful partitions ke liye** (KV store, database shards): yahan data sach mein disk pe pada hai. 80% keys move = 80% data network pe ek server se doosre pe copy. Terabytes ka migration, sirf ek node jodne ke liye.

::: interview
"Hum `hash % N` kar lenge" bolte hi interviewer poochega: "Server add hua toh?" Jawab ready rakho: "`% N` mein N badalte hi lagbhag saari keys remap hoti hain, N/(N+1) fraction. Cache cold ho jaayega aur DB pe stampede. Isliye consistent hashing, jisme sirf ~1/(N+1) keys move hoti hain."
:::

## Hash ring

Idea 1997 ke ek MIT paper (Karger aur saathi) se aaya, jo baad mein Akamai CDN ki neev bana. Trick: servers aur keys dono ko **same hash space** pe rakho, aur us space ko ek gol ring maano.

1. Hash space lo, jaise 0 se 2^64 − 1. Iske dono sire jod do, toh ek **ring** ban gaya: sabse badi value ke baad wapas 0.
2. Har server ka naam (ya IP) hash karo, aur server ko ring pe us position pe rakh do.
3. Har key ko hash karo, ring pe uski position dhoondho, aur wahan se **clockwise chalo**. Jo pehla server mile, wahi key ka owner.

Chhota example, hash space 0–99:

```text
                    0
               95 .-'-. 5  k1
          A(90)  /       \
                |         |  15
       k4 (80)  |         |
                |         |  B(30)  <- k2 (25)
          C(70)  \       /
                  '-._.-'
                 k3 (55)
```

| Key | Position | Clockwise pehla server | Owner |
|---|---|---|---|
| k1 | 5 | B (30) | B |
| k2 | 25 | B (30) | B |
| k3 | 55 | C (70) | C |
| k4 | 80 | A (90) | A |
| k5 | 95 | (99 ke baad wrap) B (30) | B |

Har server **apne aur pichle server ke beech ka arc** own karta hai. B own karta hai (90, 30] (wrap ke saath), C own karta hai (30, 70], A own karta hai (70, 90].

### Server add karo

Naya server D position 50 pe aaya. Ab C ka arc (30, 70] do hisson mein toot gaya: (30, 50] D ka, (50, 70] C ka.

- k3 (55) abhi bhi C pe. k1, k2, k4, k5 bhi apni jagah.
- Sirf woh keys move hui jo (30, 50] mein thi, aur wo **sirf C se D** pe gayi. A aur B ko pata bhi nahi chala.

### Server hatao

B crash ho gaya. B ka arc (90, 30] ab clockwise agle server, yaani C (ya agar D hai toh D) ka ho gaya. Sirf B ki keys move hui. A, C, D ki ek bhi key nahi hili.

```mermaid
flowchart LR
    K["key: hash = 25"] --> W["walk clockwise"]
    W --> B{"B alive?"}
    B -->|yes| OB["owner = B (30)"]
    B -->|no| OD["owner = next node clockwise"]
```

**Kitni keys move hoti hain?** Average `K / (N + 1)` add pe (naya server apna fair share leta hai), aur remove pe sirf us server ki `~K / N` keys. Bilkul wahi "ideal" column jo `% N` mein miss ho raha tha.

**Lookup kaise hota hai?** Ring ke saare server positions ek **sorted structure** mein rakho. Key ka hash lo aur "is value ke barabar ya usse bada pehla position" dhoondho: binary search, O(log N). Kuch na mile (key sabse aakhri server ke baad hai) toh wrap karke pehla position. Java mein ye seedha `TreeMap.ceilingEntry()` hai; neeche code mein dekhoge.

## Basic ring ki problems

Upar ka ring theory mein sundar hai, par sirf ek position per server ke saath teen problems aati hain.

**1. Arcs barabar nahi hote.** Server positions hash se random aati hain. 4–5 random points ek circle pe daalo toh arcs bahut alag size ke bante hain: ek server ko ring ka 40% mil sakta hai, doosre ko 8%. Java demo ka actual run, 1 lakh keys, 4 servers, **1 position each**:

| Server | Keys |
|---|---|
| cache-1 | 9,603 |
| cache-2 | 16,585 |
| cache-3 | 34,923 |
| cache-4 | 38,889 |

Sabse bhaari server pe sabse halke se **4x** load. Aur jab cache-5 joda, toh wo ek chhote arc pe gira aur sirf **8.2%** keys le paaya, jabki fair share 20% hai. Naya server aadhe se zyada khaali baitha hai.

**2. Server gira toh poora load ek hi padosi pe.** B ka poora arc sirf C ko milta hai. C ka load achanak double, C bhi gir sakta hai, phir uska load D pe... domino effect. Aur recovery ka saara data copy bhi sirf ek node se hota hai.

**3. Servers barabar nahi hote.** Ek 64 GB machine aur ek 16 GB machine ko ring pe ek-ek position mili, toh dono ko barabar keys (theory mein). Bade server ko zyada hissa dene ka koi tareeka nahi.

## Virtual nodes (vnodes)

Fix simple hai: har physical server ko ring pe **ek nahi, bahut saari positions** do. `cache-1` ke liye `hash("cache-1#0")`, `hash("cache-1#1")`, ... `hash("cache-1#99")`. Har position ek **virtual node** hai, aur sab ka owner `cache-1` hi hai.

Ab ek server ka hissa ek bada random arc nahi, **100 chhote random arcs ka sum** hai, aur bahut saare random tukdon ka sum average ke kareeb aa jaata hai (law of large numbers). Same demo, vnodes badhate hue:

| Vnodes per server | Sabse bhaari / sabse halka | cache-5 jodne pe keys moved (ideal 20%) |
|---|---|---|
| 1 | 4.05x | 8.2% |
| 10 | 2.21x | 26.7% |
| 100 | 1.14x | 21.2% |
| 200 | 1.13x | 21.5% |

100 vnodes pe load lagbhag barabar (14% ka farak), aur naya server apna fair share (~20%) leta hai. Vnodes teeno problems solve karte hain:

- **Balance**: load bahut saare chhote arcs mein phaila.
- **Failure spread**: server gira toh uske 100 arcs ke 100 alag padosi hain, toh load saare bache hue servers pe barabar baant jaata hai, ek pe nahi. Recovery mein data copy bhi kai nodes se parallel.
- **Weights**: 64 GB machine ko 400 vnodes, 16 GB ko 100. Bade server ko 4x hissa, bina koi naya algorithm likhe.

**Kitne vnodes?** Tens se hundreds per server. Memcached ke classic **ketama** clients ~160 points per server rakhte hain. Cassandra ka `num_tokens` pehle default 256 tha; Cassandra 4.0 ne default 16 kar diya, saath mein ek smarter token allocation algorithm ke saath, kyunki 256 tokens ke saath repair aur streaming ke chhote ranges bahut ho jaate the.

**Cost**: ring mein `N × V` entries. 1,000 servers × 200 vnodes = 2 lakh entries, memory mein aaram se fit, lookup O(log 200,000) ≈ 18 comparisons. Bas ye metadata har client ke paas same hona chahiye (neeche pitfalls mein), aur zyada vnodes matlab rebalancing ke waqt zyada chhote ranges ka bookkeeping.

::: tip
Vnodes ke saath ek jhooth mat bolna: "vnodes keys move hone ko kam karte hain." Nahi. Average move hone wali keys `K / (N + 1)` hi rehti hain. Vnodes us movement ko **barabar aur saare servers mein phailaate** hain, aur load balance karte hain.
:::

## Replication on the ring

Distributed KV store mein har key ki kai copies chahiye ([hld-10](#/topic/hld-10)). Ring pe ye natural hai: key ka owner + **clockwise agle R − 1 alag physical servers**. Ise **preference list** kehte hain (Amazon ke 2007 wale Dynamo paper ka term).

Vnodes ke saath ek gotcha: clockwise chalte waqt agla vnode usi physical server ka ho sakta hai. Same machine pe do copies rakhna bekaar hai (machine gayi toh dono gayi). Isliye **vnodes skip karo jinke physical server already chune ja chuke hain**, jab tak R alag servers na mil jaayein.

Ek level aage: **rack / AZ awareness**. Teen replicas teen alag availability zones mein honi chahiye, warna ek AZ ka outage teeno copies le doobega. Cassandra ka `NetworkTopologyStrategy` yahi karta hai: clockwise chalte hue woh nodes skip karta hai jinka rack ya DC already cover ho chuka hai.

```mermaid
flowchart LR
    K["key hash"] --> O["owner: cache-3"]
    O --> R1["next distinct node: cache-5"]
    R1 --> R2["next distinct node: cache-4"]
```

Replicas mein se kitno ka jawab chahiye read/write ke liye (quorum, `R + W > N`), wo [hld-15](#/topic/hld-15) ka topic hai.

## Java implementation

Interview-style, chhota aur saaf. `TreeMap` sorted ring hai, `ceilingEntry` clockwise successor, aur wrap ke liye `firstEntry`. Hash ke liye MD5 ke pehle 8 bytes: achha spread, aur har JVM, har machine pe same value (ye zaroori hai, kyunki saare clients ko same ring dikhna chahiye).

```java
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

/** Consistent hash ring with virtual nodes. Not thread-safe: wrap with a lock or rebuild-and-swap in production. */
class ConsistentHashRing {
    private final TreeMap<Long, String> ring = new TreeMap<>();   // position on ring -> physical node
    private final Map<String, Integer> vnodeCount = new HashMap<>();
    private final int defaultVnodes;

    ConsistentHashRing(int defaultVnodes) {
        this.defaultVnodes = defaultVnodes;
    }

    void addNode(String node) {
        addNode(node, defaultVnodes);
    }

    /** More vnodes = bigger share of the ring; use it to weight bigger machines. */
    void addNode(String node, int vnodes) {
        vnodeCount.put(node, vnodes);
        for (int i = 0; i < vnodes; i++) {
            ring.put(hash(node + "#" + i), node);
        }
    }

    void removeNode(String node) {
        Integer vnodes = vnodeCount.remove(node);
        if (vnodes == null) return;
        for (int i = 0; i < vnodes; i++) {
            ring.remove(hash(node + "#" + i));
        }
    }

    /** First vnode clockwise from the key's position; wrap around to the start of the ring. */
    String getNode(String key) {
        if (ring.isEmpty()) throw new IllegalStateException("ring is empty");
        Map.Entry<Long, String> e = ring.ceilingEntry(hash(key));
        return (e != null ? e : ring.firstEntry()).getValue();
    }

    /** Owner + next replicas: walk clockwise, skipping vnodes of nodes already chosen. */
    List<String> getNodes(String key, int replicas) {
        if (ring.isEmpty()) throw new IllegalStateException("ring is empty");
        int want = Math.min(replicas, vnodeCount.size());
        LinkedHashSet<String> chosen = new LinkedHashSet<>();
        for (String node : ring.tailMap(hash(key), true).values()) {
            if (chosen.add(node) && chosen.size() == want) return new ArrayList<>(chosen);
        }
        for (String node : ring.values()) {                      // wrap around
            if (chosen.add(node) && chosen.size() == want) break;
        }
        return new ArrayList<>(chosen);
    }

    /** First 8 bytes of MD5 as a signed long: well spread, stable across JVMs. */
    static long hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("MD5").digest(s.getBytes(StandardCharsets.UTF_8));
            long h = 0;
            for (int i = 0; i < 8; i++) h = (h << 8) | (d[i] & 0xFF);
            return h;
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    public static void main(String[] args) {
        int keys = 100_000;
        for (int vnodes : new int[] {1, 10, 100, 200}) {
            ConsistentHashRing ring = new ConsistentHashRing(vnodes);
            for (int i = 1; i <= 4; i++) ring.addNode("cache-" + i);

            Map<String, String> before = new HashMap<>();
            Map<String, Integer> load = new TreeMap<>();
            for (int k = 0; k < keys; k++) {
                String key = "user:" + k;
                String node = ring.getNode(key);
                before.put(key, node);
                load.merge(node, 1, Integer::sum);
            }

            ring.addNode("cache-5");
            int moved = 0;
            for (Map.Entry<String, String> e : before.entrySet()) {
                if (!ring.getNode(e.getKey()).equals(e.getValue())) moved++;
            }
            int max = Collections.max(load.values()), min = Collections.min(load.values());
            System.out.printf("vnodes=%3d  load=%s  max/min=%.2f  moved after adding cache-5=%.1f%%%n",
                    vnodes, load, (double) max / min, 100.0 * moved / keys);
        }

        // Naive modulo for comparison: 4 -> 5 servers
        int movedMod = 0;
        for (int k = 0; k < keys; k++) {
            long h = hash("user:" + k);
            if (Math.floorMod(h, 4) != Math.floorMod(h, 5)) movedMod++;
        }
        System.out.printf("hash %% N, 4 -> 5 servers: moved=%.1f%%%n", 100.0 * movedMod / keys);

        ConsistentHashRing r = new ConsistentHashRing(100);
        for (int i = 1; i <= 5; i++) r.addNode("cache-" + i);
        System.out.println("replicas for user:42 -> " + r.getNodes("user:42", 3));
    }
}
```

Actual output (JDK 25, 1 lakh keys):

```text
vnodes=  1  load={cache-1=9603, cache-2=16585, cache-3=34923, cache-4=38889}  max/min=4.05  moved after adding cache-5=8.2%
vnodes= 10  load={cache-1=33127, cache-2=20126, cache-3=15020, cache-4=31727}  max/min=2.21  moved after adding cache-5=26.7%
vnodes=100  load={cache-1=23531, cache-2=24402, cache-3=25323, cache-4=26744}  max/min=1.14  moved after adding cache-5=21.2%
vnodes=200  load={cache-1=25396, cache-2=23458, cache-3=24669, cache-4=26477}  max/min=1.13  moved after adding cache-5=21.5%
hash % N, 4 -> 5 servers: moved=80.1%
replicas for user:42 -> [cache-3, cache-5, cache-4]
```

Code ke baare mein teen baatein jo interviewer poochh sakta hai:

- **Signed long ring**: `hash()` negative bhi de sakta hai. Koi dikkat nahi: ring bas `Long.MIN_VALUE` se `Long.MAX_VALUE` tak hai aur wrap `firstEntry()` se ho jaata hai.
- **Thread safety**: reads bahut, membership changes kabhi kabhi. Best pattern: naya `TreeMap` banao, phir ek `volatile` reference (ya `AtomicReference`) swap karo, taaki readers bina lock ke purana ya naya pura ring dekhein, aadha-adhura nahi. Ya `ConcurrentSkipListMap`.
- **MD5 kyun**: yahan security nahi chahiye, sirf achha spread aur har language mein same result. Production libraries aksar MurmurHash3 ya xxHash use karti hain (tez hain). Cassandra Murmur3 use karta hai.

## Alternatives: ring hi akela jawab nahi

Consistent hashing ek **goal** hai (kam movement + balance), ring uska sirf ek tareeka hai.

### Rendezvous hashing (Highest Random Weight)

Har key ke liye **har server** ka score nikaalo, `hash(server + key)`, aur jiska score sabse zyada ho wahi owner:

```java nocheck
String owner(String key, List<String> nodes) {
    String best = null;
    long bestScore = Long.MIN_VALUE;
    for (String node : nodes) {
        long score = ConsistentHashRing.hash(node + "|" + key);   // same hash helper as above
        if (score > bestScore) { bestScore = score; best = node; }
    }
    return best;
}
```

- Server hata, toh sirf wahi keys move hui jinka max score usi server ka tha. Naya server aaya, toh sirf woh keys jinke liye naye server ka score sabse zyada hai. Same demo pe 4 → 5 servers: **19.9%** keys moved, aur 4 servers pe load 24.8K–25.1K, lagbhag perfect.
- Koi ring, koi vnodes, koi metadata nahi. Code 6 lines.
- Kami: har lookup **O(N)**: saare servers ka hash. 10–50 servers pe koi baat nahi, 10,000 pe mehenga.
- Top-R scores le lo toh replicas bhi free mein mil jaate hain.

Chhote clusters (kuch dozen nodes) ke liye ye aksar ring se better choice hai.

### Jump consistent hash

Google ka 2014 ka algorithm (Lamping aur Veach). Memory zero, code itna sa:

```java
class JumpHash {
    /** Maps a 64-bit key to a bucket in [0, buckets). */
    static int jumpHash(long key, int buckets) {
        long b = -1, j = 0;
        while (j < buckets) {
            b = j;
            key = key * 2862933555777941757L + 1;
            j = (long) ((b + 1) * ((double) (1L << 31) / (double) ((key >>> 33) + 1)));
        }
        return (int) b;
    }
}
```

- Load almost perfectly even, aur N → N + 1 pe exactly `~1/(N + 1)` keys move hoti hain (demo: 4 → 5 pe 20.1%, har bucket ~20K).
- Kami: buckets **0 se N − 1 numbered** hote hain. Sirf aakhri bucket add ya remove kar sakte ho. "Server 2 mar gaya" handle nahi hota. Isliye ye storage shards ke liye theek hai (shards numbered hain aur replication alag se), dynamic cache fleet ke liye nahi jahan koi bhi node kabhi bhi gir sakta hai.

### Maglev hashing

Google ke Maglev load balancer (2016 paper) se. Har backend ek **permutation** banata hai, aur sab milke ek bade fixed lookup table (size M, ek prime jaise 65,537) ko bharte hain. Lookup = `table[hash(key) % M]`, yaani **O(1)**. Balance almost perfect, aur backend change pe disruption kam (ring jitna minimal nahi, par kaafi kam). Isliye L4 load balancers (Maglev, Envoy ka `MAGLEV` policy) mein popular hai, jahan per-packet speed chahiye. LB context [hld-05](#/topic/hld-05) mein.

### Consistent hashing with bounded loads

2016 ka ek paper (Mirrokni, Thorup, Zadimoghaddam): har server ki capacity cap karo, jaise average load ka 1.25x. Key ka owner full hai toh ring pe clockwise **agla server** lo. Hot servers pe load kabhi cap se upar nahi jaata, aur movement phir bhi kam rehta hai. Vimeo ne ise HAProxy mein contribute kiya (`hash-balance-factor`), video cache servers ke liye.

### Fixed slots / partitions: Redis Cluster, Kafka

Doosra bada family: keys ko **fixed number ke logical slots** mein daalo, aur slots ko nodes pe map karo.

- **Redis Cluster**: 16,384 hash slots. `slot = CRC16(key) % 16384`. Har master kuch slots own karta hai. Naya node aaya toh kuch slots (unki saari keys ke saath) us pe migrate hote hain. Ring nahi hai, par goal wahi: N badalne pe sab nahi hilta, sirf chune hue slots. Hash tags `{user:42}:cart` aur `{user:42}:profile` ko same slot pe force karte hain (multi-key operations ke liye).
- **Kafka**: topic ke fixed partitions, `hash(key) % partitions`. Partitions brokers pe distributed. Broker add karo toh partitions move ho sakti hain, keys ka partition nahi badalta. Lekin **partition count badhaya toh keys ka mapping badal jaata hai** (wahi `% N` problem), isliye partitions shuru mein soch ke rakho. Elasticsearch shards aur Couchbase ke 1,024 vBuckets bhi isi family ke hain. Detail [hld-11](#/topic/hld-11) mein.

| Approach | Lookup | Memory | Balance | Node add/remove | Best for |
|---|---|---|---|---|---|
| `hash % N` | O(1) | none | perfect | ~saari keys move | N kabhi nahi badalta |
| Ring + vnodes | O(log NV) | N × V entries | achha (vnodes pe depend) | ~K/N move, koi bhi node | Dynamo-style stores, cache clients |
| Rendezvous (HRW) | O(N) | none | bahut achha | minimal, koi bhi node | Chhote clusters (dozens) |
| Jump hash | O(log N) | none | perfect | minimal, sirf end pe | Numbered shards |
| Maglev | O(1) | table (M) | almost perfect | thoda zyada disruption | L4 load balancers |
| Bounded loads | O(log NV) + probes | ring | cap guaranteed | minimal | Hot-key prone caches |
| Fixed slots (Redis, Kafka) | O(1) | slot → node map | slot sizes pe depend | slots move, keys ka slot fixed | Clusters with explicit rebalancing |

## Kahan use hota hai

- **Dynamo-style databases**: Cassandra ka token ring (Murmur3 partitioner, tokens `−2^63` se `2^63 − 1`, vnodes `num_tokens` se), Riak, aur inspiration Amazon ka 2007 Dynamo paper. (DynamoDB, jo alag product hai, uske internals public nahi; uske baare mein ring ka claim mat karna.) ScyllaDB ne naye versions mein "tablets" naam ka dynamic approach bhi laaya hai.
- **Distributed cache clients**: memcached ke ketama-style clients (libmemcached, spymemcached), Redis client-side sharding. Proxy layers jaise twemproxy aur mcrouter bhi ring rakhte hain.
- **Load balancers**: NGINX `hash $request_uri consistent;` (ketama), HAProxy `hash-type consistent`, Envoy `RING_HASH` aur `MAGLEV`. Use case: same user / same URL hamesha same backend pe, taaki us backend ka local cache warm rahe.
- **CDN aur caching proxies**: edge cluster ke andar ek URL ek hi cache server pe, taaki ek PoP mein ek object ki 50 copies na banein ([hld-06](#/topic/hld-06)).
- **Real-time aur pub-sub**: chat room ya user id ka gateway / partition chunna, distributed rate limiter mein counter kis node pe ([hld-20](#/topic/hld-20)), sharded job schedulers.

## Pitfalls jo production mein kaatte hain

**1. Hot keys abhi bhi hot hain.** Consistent hashing **keys** ko barabar baant-ta hai, **traffic** ko nahi. Ek celebrity ka profile ya ek viral product 1 lakh requests/sec le raha hai, toh wo ek key hai, ek hi server pe jaayegi, aur wo server pighlega. Fixes: hot key ko replicate karke reads kai servers pe baanto (`product:99#1` ... `product:99#8`, client random suffix chune), app ke andar local in-memory cache, ya bounded loads. Caching wala detail [hld-13](#/topic/hld-13) mein.

**2. Kharab hash function.** Ring ka saara magic random-jaisi positions pe tika hai. Java ka `String.hashCode()` milte-julte strings ko **lagbhag consecutive** numbers deta hai: `"cache-1#0"` = −554807405, `"cache-1#1"` = −554807404, `"cache-1#2"` = −554807403. Matlab ek server ke 100 vnodes ring pe ek chhote se dher mein baith gaye, aur vnodes ka poora fayda khatam. Same demo, positions `String.hashCode()` se: **1,00,000 mein se 99,999 keys cache-1 pe**, cache-2 pe 1, baaki do pe 0. Ring positions ke liye MD5 / Murmur3 / xxHash jaisa well-mixed hash lo. Aur `Object.hashCode()` toh har process mein alag hota hai, wo kabhi nahi.

**3. Saare clients ka hash same hona chahiye.** Java service MD5 use kar rahi hai aur Go service FNV, toh ek hi key do alag servers pe jaayegi. Cache mein ye "random misses" dikhta hai, database mein data corruption. Hash function, vnode naming (`"cache-1#0"`) aur vnode count, teeno ek shared spec mein likho.

**4. Vnode count, naming ya hash badla = bada remap.** Ye `% N` waali galti chupke se wapas laata hai. Same demo, 10 servers: vnodes 100 se 200 kiye (purane `#0`–`#99` positions wahi rahe, har server ke 100 naye jude) toh **46%** keys hil gayi, kyunki naye vnodes har purane arc ko beech se kaat dete hain. Hash function ya vnode naming badli (jaise `"cache-1#0"` se `"cache-1-v2#0"`) toh saari positions nayi, aur **90%** keys hil gayi, bilkul random reassignment jitna. Aise change ko cache warm-up ya data migration ki tarah plan karo.

**5. Membership agreement.** Client A ko lagta hai 5 servers hain, client B ko 4 (usne abhi update nahi dekha). Same key, do owners. Raaste:
- Ek **coordination service** (ZooKeeper, etcd) membership ka source of truth, clients watch karte hain.
- **Gossip** protocol (Cassandra): nodes aapas mein membership aur tokens share karte hain, kuch seconds mein sab converge.
- **Proxy layer** (twemproxy, mcrouter, Envoy) jo akela ring rakhta hai; clients bas proxy se baat karte hain.

**6. Flapping nodes.** Network blip mein node 2 second ke liye "dead" dikha, ring se hataya, keys move hui, wo wapas aaya, keys phir move hui. Failure detector mein thoda patience rakho (kuch missed heartbeats ke baad hi hatao), aur temporary failure mein data move karne ki jagah hinted handoff jaisi technique ([hld-10](#/topic/hld-10)).

::: warn
Consistent hashing ye **nahi** batata ki data move kaise hoga. Ring sirf kehta hai "range (30, 50] ab C ki jagah D ka hai". Stateful systems mein us range ka data copy karna, copy ke dauran reads aur writes kahan jaayein, aur cutover kab ho, ye sab alag kaam hai ([hld-11](#/topic/hld-11) ka resharding section). Cache mein ye free hai (miss hua toh DB se bhar lo), database mein bilkul nahi.
:::

## Interview angle

**60-second explanation** (whiteboard pe circle banate hue):

> "`hash % N` mein N badalte hi N/(N+1) keys remap hoti hain, cache cold aur DB pe stampede. Consistent hashing mein servers aur keys dono same hash space pe hain jo ek ring hai. Key ka owner ring pe clockwise pehla server. Server add karne pe sirf uske aur pichle server ke beech ki keys move hoti hain, average K/(N+1). Basic ring mein arcs uneven hote hain, isliye har server ko 100–200 virtual nodes dete hain: load even, failure pe load sab mein baant-ta hai, aur bade server ko zyada vnodes de ke weight. Replication ke liye clockwise agle R distinct servers, alag AZs mein."

**Common follow-ups:**

| Sawaal | Jawab ki direction |
|---|---|
| "Kitni keys move hongi?" | Add pe ~K/(N+1), sirf naye server ki taraf; remove pe sirf us server ki ~K/N, uske successors ki taraf |
| "Virtual nodes kyun?" | Uneven arcs, single-successor overload, heterogeneous servers. Movement kam nahi karte, barabar karte hain |
| "Hot key?" | Consistent hashing traffic balance nahi karta. Key split / replicate, local cache, bounded loads |
| "Lookup complexity?" | Sorted ring pe binary search, O(log(N × V)). Rendezvous O(N), Maglev O(1) |
| "Client ko ring kaise pata?" | Coordination service, gossip, ya proxy. Sab clients ka hash aur vnode spec same |
| "Redis Cluster kya ring use karta hai?" | Nahi: 16,384 fixed slots, `CRC16 % 16384`, slots nodes ke beech migrate hote hain |

::: interview
Distributed cache ya KV store design mein consistent hashing ko akela mat chhodo. Saath mein bolo: "Replication factor 3, preference list mein alag AZs; membership gossip ya etcd se; node add hone pe sirf affected ranges stream hongi; hot keys ke liye read replicas ya key salting." Ek sentence mein poora picture interviewer ko senior signal deta hai.
:::

## Quick recap

- `hash % N`: N → N + 1 pe `N/(N+1)` keys move (4 → 5 pe 80%). Cache cold, DB stampede, stateful data ka massive migration.
- Hash ring: servers aur keys same hash space pe; owner = clockwise pehla server. Add pe sirf naye server ka arc move (~K/(N+1)), remove pe sirf us server ki keys.
- Lookup: sorted map (`TreeMap.ceilingEntry`, wrap pe `firstEntry`), O(log N).
- Basic ring ki problems: uneven arcs (demo mein 4x), failure pe ek padosi pe poora load, heterogeneous servers.
- Virtual nodes: har server ki 100–200 positions; load even (100 vnodes pe 1.14x), failure load sab mein, weights via vnode count. Movement ka amount nahi badalta.
- Replication: clockwise agle R **distinct physical** servers, rack / AZ aware.
- Alternatives: rendezvous (O(N), chhote clusters), jump hash (numbered shards), Maglev (O(1), LBs), bounded loads (hot servers cap), fixed slots (Redis 16,384, Kafka partitions).
- Pitfalls: hot keys, kharab hash (`String.hashCode` = clumping), sab clients ka same hash aur vnode spec, vnode count badla = bada remap (100 → 200 pe 46%, hash badla toh 90%), membership agreement, flapping.

::: card
@q `hash(key) % N` mein server add karne pe kya problem hai? Kitni keys move hoti hain?
@a N se N + 1 hone pe key tabhi bachti hai jab `h % N == h % (N+1)`, jo sirf `1/(N+1)` keys ke liye true hai. Toh `N/(N+1)` keys move hoti hain: 4 → 5 pe 80%, 100 → 101 pe 99%. Cache mein hit ratio crash, DB pe miss traffic ka stampede; stateful store mein almost poora data copy. Ideal: sirf `1/(N+1)`, naye server ka fair share.
:::

::: card
@q Consistent hashing kaise kaam karta hai? 30 second mein.
@a Servers aur keys dono ko same hash space pe hash karo, jo ek ring hai (max ke baad wapas 0). Key ka owner = ring pe key ki position se clockwise pehla server. Server add hua toh sirf uske aur pichle server ke beech ki keys us pe aati hain; remove hua toh sirf uski keys clockwise agle server pe jaati hain. Average movement K/(N+1), `% N` ke N/(N+1) ki jagah.
:::

::: card
@q Ring pe lookup kaise implement karoge? Complexity?
@a Server positions ek sorted map mein (Java `TreeMap<Long, String>`). Key ka hash lo, `ceilingEntry(hash)` = pehla position jo key ke barabar ya bada ho; null aaye toh wrap karke `firstEntry()`. Binary search, O(log(N × V)) jahan V vnodes per server. Membership change pe naya map bana ke atomic reference swap karo, taaki readers lock-free rahein.
:::

::: card
@q Basic ring (ek position per server) ki problems kya hain?
@a (1) Random positions se arcs uneven: kisi server ko ring ka 40%, kisi ko 8% (demo mein 4 servers pe 4x skew). (2) Server gira toh uska poora arc sirf ek clockwise padosi ko, jo overload hoke gir sakta hai (domino). (3) Bade aur chhote servers ko barabar hissa, weight dene ka tareeka nahi. Teeno ka fix virtual nodes.
:::

::: card
@q Virtual nodes kya hain aur kya fayda dete hain?
@a Har physical server ko ring pe kai positions (`hash("cache-1#0")`, `#1`, ...), typically 100–200. Server ka hissa bahut saare chhote random arcs ka sum ban jaata hai, toh load even (demo: 1 vnode pe 4x skew, 100 pe 1.14x). Server gire toh uske arcs ke alag alag padosi load baant lete hain, recovery bhi parallel. Bade server ko zyada vnodes = weighted share. Cost: N × V entries ka metadata aur thoda slow lookup.
:::

::: card
@q Kya virtual nodes move hone wali keys ki ginti kam karte hain?
@a Nahi. Average movement `K/(N+1)` add pe aur ek server ki keys remove pe, vnodes ke saath ya bina. Vnodes us movement ko saare servers mein barabar phailaate hain aur naye server ko uska fair share dilwate hain (1 vnode pe naya server sirf 8% le paaya, 100 vnodes pe ~21%, ideal 20%).
:::

::: card
@q Ring pe replication kaise hoti hai? Vnodes ke saath kya dhyan rakhna hai?
@a Key ka owner + clockwise agle R − 1 servers = preference list (Dynamo paper). Vnodes ke saath clockwise agla vnode same physical server ka ho sakta hai, toh already chune gaye servers ke vnodes skip karo jab tak R distinct physical servers na milein. Aur rack / AZ awareness: same AZ wale skip karo, taaki ek AZ outage saari copies na le jaaye (Cassandra NetworkTopologyStrategy).
:::

::: card
@q Consistent hashing hot key problem solve karta hai kya?
@a Nahi. Wo keys ko servers mein barabar baant-ta hai, traffic ko nahi. Ek viral key ek hi server pe jaayegi. Fixes: key ko suffix ke saath replicate karo (`key#1..#8`) aur reads random copy pe; app mein local cache; consistent hashing with bounded loads (owner full ho toh agla server); ya hot key ke liye alag handling.
:::

::: card
@q Ring positions ke liye `String.hashCode()` kyun nahi?
@a `String.hashCode()` milte-julte strings ko lagbhag consecutive numbers deta hai (`"cache-1#0"`, `"cache-1#1"` sirf 1 ka farak), toh ek server ke saare vnodes ek chhote dher mein baith jaate hain aur balance khatam (demo mein 1 lakh mein se 99,999 keys ek server pe). MD5 / Murmur3 / xxHash jaisa well-mixed hash lo. `Object.hashCode()` process-to-process badalta hai, wo bilkul nahi.
:::

::: card
@q Rendezvous (HRW) hashing kya hai? Kab ring se better?
@a Har key ke liye har server ka score `hash(server + key)`, max score wala owner. Server remove pe sirf uski keys move, add pe sirf woh jinke liye naya server top pe aaya; balance bahut achha, koi ring ya vnodes nahi, top-R scores = replicas. Kami: lookup O(N). Dozens of servers tak ring se simple aur better.
:::

::: card
@q Jump consistent hash kya hai aur uski limitation?
@a Google (2014) ka chhota algorithm: 64-bit key ko bucket [0, N) mein map karta hai, zero memory, O(log N), almost perfect balance, N → N + 1 pe sirf ~1/(N+1) keys move. Limitation: buckets numbered hain, sirf aakhri bucket add / remove ho sakta hai; beech ka "server 2 mar gaya" handle nahi hota. Numbered storage shards ke liye theek, dynamic cache fleet ke liye nahi.
:::

::: card
@q Maglev hashing kahan aur kyun use hota hai?
@a Google ke Maglev L4 load balancer se. Backends permutations se ek fixed prime-size lookup table (jaise 65,537) bharte hain; lookup `table[hash % M]` O(1). Balance almost perfect, backend change pe disruption kam (ring jitna minimal nahi). Per-packet speed chahiye wahan, jaise L4 LBs aur Envoy ka MAGLEV policy.
:::

::: card
@q Consistent hashing with bounded loads kya hai?
@a Har server ki capacity cap, jaise average load ka 1.25x. Key ka owner cap pe hai toh ring pe clockwise agla server jiske paas jagah hai. Kisi server ka load cap se upar nahi jaata aur movement phir bhi kam. Paper 2016 (Mirrokni, Thorup, Zadimoghaddam); Vimeo ne HAProxy mein `hash-balance-factor` ke roop mein contribute kiya.
:::

::: card
@q Redis Cluster consistent hashing ring use karta hai?
@a Nahi. 16,384 fixed hash slots: `slot = CRC16(key) % 16384`, aur har master kuch slots own karta hai. Node add / remove pe chune hue slots apni keys ke saath migrate hote hain, key ka slot kabhi nahi badalta. Goal same (kam movement), tareeka alag. Hash tags `{user:42}` multi-key operations ke liye keys ko same slot pe force karte hain.
:::

::: card
@q Kafka mein partitions badhane pe kya hota hai, aur ye consistent hashing se kaise related hai?
@a Kafka key ka partition `hash(key) % partitions` se chunta hai. Brokers add karne pe partitions move ho sakti hain, keys ka partition same rehta hai (fixed-partition approach). Lekin partition count badhaya toh `% N` wali problem: zyada tar keys naye partition pe, per-key ordering aur key-based state toot sakti hai. Isliye partitions shuru mein generous rakho.
:::

::: card
@q Saare clients ko same ring kaise dikhe? Agar na dikhe toh?
@a Na dikhe toh ek hi key do clients ke liye do alag servers pe jaayegi: cache mein random misses, store mein inconsistent data. Raaste: ZooKeeper / etcd membership ka source of truth (clients watch karein), gossip (Cassandra, seconds mein converge), ya proxy (twemproxy, mcrouter, Envoy) jo akela ring rakhe. Saath mein hash function, vnode naming aur vnode count ka shared spec.
:::

::: card
@q Ring pe ek node down hua. Turant use hata dena sahi hai?
@a Hamesha nahi. Network blip mein node "dead" dikha, hataya, keys move; wapas aaya, phir move: flapping se bekaar churn aur cache misses. Failure detector mein kuch missed heartbeats ka patience rakho, aur temporary failure mein data move karne ki jagah hinted handoff jaise tareeke (writes kisi aur node pe temporarily, node wapas aaye toh replay).
:::

::: card
@q Consistent hashing kahan kahan use hota hai?
@a Dynamo-style stores (Cassandra token ring + vnodes, Riak), memcached ketama clients aur proxies (twemproxy, mcrouter), load balancers mein cache affinity (NGINX `hash ... consistent`, HAProxy `hash-type consistent`, Envoy ring hash / Maglev), CDN cluster ke andar URL → cache server, chat gateways aur sharded pub-sub, distributed rate limiter counters.
:::

::: card
@q Kya consistent hashing stateful data ka migration handle karta hai?
@a Nahi. Ring sirf batata hai ki kaunsi range ka owner badla. Us range ka data copy karna, copy ke dauran reads / writes ka routing (dual reads, dual writes) aur cutover alag kaam hai. Cache mein ye free hai (miss pe DB se bhar lo), database mein proper streaming aur verification chahiye.
:::

::: quiz
@q 4 cache servers `hash % 4` se chal rahe hain. Ek 5th server joda (`hash % 5`). Lagbhag kitni keys ka server badlega?
@options
- 20%
- 25%
- 50%
- 80%
@answer 4
@explain Key tabhi bachti hai jab `h % 4 == h % 5`, yaani `h % 20` 0–3 ho: 4/20 = 20% bachti hain, 80% move hoti hain. General: `N/(N+1)`. Consistent hashing mein ye ~20% hota.
:::

::: quiz
@q Hash ring pe A (10), B (40), C (75) hain (space 0–99). Key ka hash 80 hai. Owner kaun?
@options
- A
- B
- C
- Koi nahi, key ring ke bahar hai
@answer 1
@explain 80 ke baad clockwise koi server nahi (C 75 pe peeche reh gaya), toh 99 ke baad wrap karke 0 se chalo: pehla server A (10).
:::

::: quiz
@q Ring pe N servers aur K keys hain. Ek naya server joda. Average kitni keys move hongi?
@options
- K
- K × N / (N + 1)
- K / (N + 1)
- K / 2
@answer 3
@explain Naya server ring ka apna fair share, ~1/(N+1), leta hai, aur sirf wahi keys purane servers se naye server pe jaati hain. Baaki sab apni jagah.
:::

::: quiz
@q Virtual nodes ka main fayda kya hai?
@options
- Move hone wali keys ki ginti aadhi ho jaati hai
- Load even hota hai, failure ka load saare servers mein baant-ta hai, aur servers ko weight de sakte hain
- Lookup O(1) ho jaata hai
- Replication ki zaroorat khatam ho jaati hai
@answer 2
@explain Vnodes se har server ka hissa bahut saare chhote arcs ka sum ban jaata hai, toh balance achha. Movement ka average nahi badalta, aur lookup O(log(N × V)) hi rehta hai.
:::

::: quiz
@q Replication factor 3 hai aur har server ke 100 vnodes hain. Key ke clockwise agle 3 vnodes mein se do same physical server ke nikle. Sahi kya hai?
@options
- Teeno vnodes pe copies rakh do, vnodes alag hain
- Same physical server ke repeat vnodes skip karo jab tak 3 alag servers na mil jaayein
- Replication factor 2 kar do
- Key ko rehash karo
@answer 2
@explain Same machine pe do copies = machine gayi toh dono gayi. Preference list mein distinct physical servers (aur ideally alag racks / AZs) chahiye.
:::

::: quiz
@q Ek celebrity ka profile key 1 lakh reads/sec le raha hai. Consistent hashing ke saath kya hoga?
@options
- Load automatically saare servers mein baant jaayega
- Wo key ek hi server pe jaayegi aur wo server hot ho jaayega
- Ring us key ke liye extra vnodes bana dega
- Key reject ho jaayegi
@answer 2
@explain Consistent hashing keys ko baant-ta hai, traffic ko nahi. Hot key ke liye replication / key salting, local cache ya bounded loads chahiye.
:::

::: quiz
@q Ring positions ke liye `String.hashCode()` pe `"cache-1#0"`, `"cache-1#1"`... use kiya. Kya problem hogi?
@options
- Koi problem nahi, hashCode deterministic hai
- Milte-julte strings ke hash lagbhag consecutive hain, toh ek server ke vnodes ek jagah dher ho jaate hain aur load bahut uneven
- Compile error aayega
- Har JVM pe alag result aayega
@answer 2
@explain `String.hashCode()` deterministic hai (spec mein defined), lekin last character ka farak hash mein sirf thoda farak deta hai. Vnodes ek chhote range mein jama ho jaate hain. Demo mein 99,999 / 1,00,000 keys ek server pe. MD5 / Murmur3 / xxHash lo.
:::

::: quiz
@q Jump consistent hash kis situation ke liye theek NAHI hai?
@options
- Numbered storage shards jo sirf end pe badhte hain
- Cache fleet jahan koi bhi beech ka server kabhi bhi crash ho sakta hai
- Jahan memory bahut kam ho
- Jahan perfect balance chahiye
@answer 2
@explain Jump hash buckets 0..N−1 deta hai aur sirf aakhri bucket add / remove kar sakta hai. Beech ka server gira toh use handle karne ka seedha tareeka nahi; wahan ring + vnodes ya rendezvous better.
:::

::: quiz
@q Redis Cluster keys ko nodes pe kaise distribute karta hai?
@options
- Hash ring with 256 vnodes per node
- 16,384 fixed hash slots (`CRC16(key) % 16384`), slots nodes ko assigned
- `hash(key) % number_of_nodes`
- Rendezvous hashing
@answer 2
@explain Redis Cluster ring use nahi karta. Fixed 16,384 slots hain; resharding mein slots apni keys ke saath ek node se doosre pe migrate hote hain, key ka slot nahi badalta.
:::

::: quiz
@q 10 servers ke ring pe vnode count 100 se badha ke 200 kar diya "balance improve karne ke liye" (purane positions same rahe). Kya side effect hoga?
@options
- Kuch nahi, sirf balance better hoga
- Naye vnodes har purane arc ko kaat dete hain, toh lagbhag aadhi keys (demo mein 46%) ke owners badal jaate hain
- Sirf 1/11 keys move hongi, jaise ek naya server jodne pe
- Lookup O(1) ho jaayega
@answer 2
@explain Har server ke 100 naye positions ring pe har purane arc ke beech mein girte hain, aur arc ka pehla hissa ab kisi aur server ka ho sakta hai. Demo mein 46% keys hili; hash function ya vnode naming badalne pe 90%. Aise change ko planned migration ki tarah karo.
:::
