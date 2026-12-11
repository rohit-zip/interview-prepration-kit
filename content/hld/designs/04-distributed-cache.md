# Design: Distributed Cache

[hld-13](#/topic/hld-13) mein humne cache ko **use** karna seekha: cache-aside, invalidation, stampede, Redis vs Memcached. Is chapter mein hum us cache ko **banayenge**: ek Redis/Memcached jaisi distributed caching service jo terabytes data RAM mein rakhe, lakhs-crores ops/s sub-millisecond mein serve kare, nodes add/remove pe bina downtime reshard ho, aur memory bharne pe samajhdaari se purana data hataaye. Interview mein ye question aksar "Design Memcached" ya "Design a distributed cache like Redis Cluster" ke naam se aata hai. Focus: request routing, sharding aur resharding, replication aur failover, eviction aur TTL, hot keys aur memory management.

## Problem and scope

Ek in-memory key-value caching service chahiye jise company ki saari services share karein (ek internal "cache as a service", ElastiCache jaisa). Clients `GET/SET/DEL` with TTL karte hain. Data loss **acceptable** hai (ye cache hai, source of truth DB hai), par latency aur throughput nahi.

Clarifying questions (aur assumptions):

- **Cache hai ya primary datastore?** Cache. Node restart pe data jaana chalega, par ek saath poora cluster cold ho jaana nahi (DB gir jaayega).
- **Data types?** Strings (opaque bytes) + counters (`INCR`). Rich types (lists, sorted sets) optional follow-up.
- **Value size?** Typical ~1 KB, max 1 MB.
- **Consistency?** Ek key ka ek hi owner (primary); replicas async. Failover pe kuch recent writes ka loss chalta hai.
- **Multi-tenant?** Haan, har team ka apna logical cluster / namespace, quotas ke saath.
- **Scale?** ~5 TB hot data, ~50 lakh (5M) ops/s peak.

## Requirements

### Functional

1. `GET`, `SET` (with TTL), `DEL`, `MGET`, `INCR`, compare-and-set (`CAS`).
2. Per-key TTL; expired keys kabhi return na hon.
3. Memory full hone pe configurable eviction policy (LRU, LFU, TTL-based, no-eviction).
4. Online scaling: nodes add/remove bina downtime.
5. Replication aur automatic failover.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Latency | p99 < 1 ms within an AZ (server side), p99.9 < 5 ms | Cache ka poora point latency hai |
| Throughput | 50 lakh ops/s peak, horizontally scalable | Saari services ka hot path |
| Availability | 99.99%; node failure pe failover seconds mein | Cache gira toh DB pe stampede |
| Consistency | Per-key single owner; read-your-writes from primary; replicas eventually | Cache ke liye kaafi |
| Durability | Not required (optional snapshots for warm restart) | Source of truth DB hai |
| Hit ratio | Eviction policy se maximize | DB load hit ratio se decide hota hai ([hld-13](#/topic/hld-13)) |

### Out of scope

- Strong consistency / transactions across keys.
- Persistence as a database (AOF fsync-always jaisa).
- Rich data structures ka implementation (mention only).

## Back-of-the-envelope estimates

| Quantity | Math / assumption | Result (approx) |
|---|---|---|
| Hot data | assumption | 5 TB |
| Avg item (key + value) | assumption | ~1 KB |
| Items | 5 TB / 1 KB | ~5 × 10^9 (500 crore) |
| Per-item overhead (hash entry, object header, TTL, LRU bits) | ~50–80 B | ~+8% memory |
| Usable RAM per node | 128 GB host, ~75% for data (fork/COW, fragmentation, buffers ke liye headroom) | ~96 GB |
| Primary shards | 5.4 TB / 96 GB | ~60, round to 64 |
| With 1 replica each | 64 × 2 | 128 nodes |
| Peak ops | assumption | 5 × 10^6 /s |
| Ops per primary | 5M / 64 | ~80K/s, Redis-class single node ke liye theek (with I/O threads / pipelining) |
| Network per primary | 80K × ~1.2 KB | ~100 MB/s ≈ 0.8 Gbps, 10–25 Gbps NIC pe aaram |

**Decisions**: memory 5 TB hai, toh **sharding mandatory**. Per node ops 80K/s hai, toh shard count memory se decide ho raha hai aur throughput headroom bacha hai: ek hot key hi asli khatra hai (ek key ek node pe 80K se zyada maange). Network bhi theek hai. Har node ko 100% RAM nahi dena: snapshot/replication ke liye fork ke time copy-on-write, fragmentation aur client buffers ke liye ~25% headroom.

## API design

Data plane ek compact binary / text protocol hai (Redis ka RESP, Memcached ka text/meta protocol), HTTP nahi, kyunki har request pe HTTP headers ka overhead sub-ms budget kha jaata hai. Persistent TCP connections, pipelining.

**Data plane (logical commands)**

```text
SET  user:42:profile  <bytes>  EX 600      -> OK
GET  user:42:profile                        -> <bytes> | (nil)
MGET user:42:profile user:43:profile        -> [<bytes>, (nil)]
DEL  user:42:profile                        -> 1
INCR page:home:views                        -> 1043
GETS user:42:cart                           -> <bytes> cas=8812
CAS  user:42:cart <bytes> 8812 EX 600       -> STORED | EXISTS (someone changed it)
```

- **TTL har SET pe**: no-TTL keys ko policy se discourage karo (memory leak ka sabse common source).
- **CAS** (check-and-set with a version token): read-modify-write bina lost update ke, optimistic locking jaisa.
- **Errors jo client library samajhti hai**: `MOVED <slot> <node>` (key ab doosre node ki hai, apna map update karo), `ASK <slot> <node>` (migration chal raha hai, sirf is request ke liye doosre node pe jaao), `OOM` (no-eviction policy aur memory full).

**Control plane (REST, platform team ke liye)**

```http
POST /v1/clusters
Content-Type: application/json

{
  "name": "checkout-cache",
  "memoryGb": 512,
  "replicasPerShard": 1,
  "evictionPolicy": "allkeys-lfu",
  "maxValueBytes": 1048576
}
```

```json
{ "clusterId": "cc-7f21", "shards": 8, "endpoints": ["cache-cc-7f21.internal:6379"], "status": "PROVISIONING" }
```

`POST /v1/clusters/{id}:scale` (`{"memoryGb": 1024}`) resharding trigger karta hai; `GET /v1/clusters/{id}/topology` slot map deta hai.

## Data model

**Har node ke andar (in-memory)**

| Structure | Kya hai | Note |
|---|---|---|
| Main dict | hash table: key → object | Incremental rehashing (resize ek baar mein nahi, har operation pe thoda), taaki latency spike na ho |
| Object | `{value bytes, encoding, lru/lfu bits (24 bits), refcount}` | LRU clock ya LFU counter object ke andar hi |
| Expires dict | key → expire timestamp (ms) | Sirf TTL wali keys; active expiry isi ko sample karta hai |
| Slot index | slot → keys | Resharding pe ek slot ki keys jaldi nikalne ke liye |

**Cluster metadata**

- **16,384 hash slots** (Redis Cluster ka model): `slot = CRC16(key) mod 16384`. Har primary ke paas slots ke ranges. Map chhota hai (16K entries), har client aur node ke paas copy.
- **Hash tags**: `{user:42}:profile` aur `{user:42}:cart` mein sirf `{}` ke andar wala hash hota hai, toh dono ek slot mein: multi-key operations possible.
- **Source of truth for topology**: control plane ka consistent config store (etcd jaisa) ya Redis Cluster jaisa built-in gossip + epoch-based voting. Hum control plane + config store lete hain (multi-tenant platform ke liye simple ops), nodes aapas mein gossip sirf failure detection ke liye.

Control plane ka apna DB (Postgres): clusters, tenants, quotas, node inventory. Ye hot path mein kabhi nahi aata.

## High-level design

```mermaid
flowchart LR
    A["App + smart client (slot map)"] --> P1["Shard 1 primary"]
    A --> P2["Shard 2 primary"]
    A --> P3["Shard N primary"]
    P1 --> R1["Replica 1 (other AZ)"]
    P2 --> R2["Replica 2 (other AZ)"]
    P3 --> R3["Replica N (other AZ)"]
    CP["Control plane: config store + failover manager"] -.->|"topology, health"| P1
    CP -.-> P2
    CP -.-> P3
    A -.->|"refresh slot map"| CP
```

**Write path (`SET k v EX 600`)**

1. Client library `CRC16(k) mod 16384` se slot nikalti hai, local slot map se owner primary.
2. Persistent connection pe command bhejti hai (pipelined with others).
3. Primary dict mein value rakhta hai, expires dict mein TTL, LRU/LFU bits update, `OK`.
4. Primary command ko replication stream mein daalta hai; replica **async** apply karta hai (client wait nahi karta).
5. Agar node bolta hai `MOVED`, client slot map refresh karke retry.

**Read path (`GET k`)**

1. Slot → primary (ya, agar client ne stale reads allow kiye hain, same-AZ replica).
2. Node lookup: key nahi → nil (miss). Key hai par expire ho chuki → delete karo aur nil (lazy expiry). Warna value + LRU/LFU bits update.
3. Miss pe application DB se laakar `SET` karti hai (cache-aside, [hld-13](#/topic/hld-13)).

## Deep dives

### 1. Routing: client-side vs proxy

Key kis node pe hai, ye decide kaun karega?

| Approach | Kaise | Latency | Pros | Cons |
|---|---|---|---|---|
| Smart client | Client library ke paas slot map, seedha sahi node | Zero extra hop | Fastest, no extra infra | Har language mein smart library chahiye; topology change pe saare clients update; har client har node se connection |
| Proxy tier | Client ek proxy ko bolta hai (twemproxy, mcrouter, Envoy jaisa), proxy route karta hai | +1 hop (~0.1–0.3 ms) | Dumb clients, connection pooling, central routing/metrics, easy migrations | Extra tier, uska scaling aur HA, thodi latency |
| Server-side redirect | Kisi bhi node ko bhejo, wo `MOVED` se sahi node batata hai | Miss pe +1 RTT | Client simple ho sakta hai | Normal path pe nahi chalega, sirf fallback |
| Sidecar proxy | Har app pod ke saath local proxy | Localhost hop, negligible | Proxy ke fayde, extra network hop nahi | Har pod pe resource, ops complexity |

**Connection count ka math**: 5,000 app instances × 64 primaries = 3.2 lakh connections, har node pe 5,000. Manageable, par 20,000 instances pe har node pe 20K connections + unke buffers memory khaate hain. Isi wajah se Facebook ne memcache ke saamne mcrouter jaisa proxy rakha.

**Choice**: **smart client** default (Java mein Lettuce/Jedis jaise cluster-aware clients ka model), aur un languages / bahut bade fleets ke liye **sidecar proxy**. `MOVED`/`ASK` redirects resharding ke dauraan correctness dete hain, chahe client ka map thoda purana ho.

### 2. Sharding aur resharding: hash slots vs ring

Do popular models:

**(a) Consistent hashing ring** (Memcached clients, ketama-style, [hld-12](#/topic/hld-12)): client ring pe key hash karke node chunta hai. Naya node aaya toh ~1/N keys uske paas "chali jaati hain", par **data move nahi hota**: wo keys bas naye node pe miss hoti hain aur DB se dobara bharti hain. Cache ke liye ye acceptable hai (thoda hit ratio dip), aur bahut simple hai. Dikkat: alag clients ke paas alag node list ho (ek ne update dekha, doosre ne nahi) toh same key do nodes pe, stale data.

**(b) Fixed hash slots + live migration** (Redis Cluster): 16,384 slots, nodes ke paas slot ranges. Node add karna = kuch slots purane nodes se naye node pe **migrate** karna:

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Source node (slot 700)
    participant T as Target node
    Note over S,T: Slot 700 marked MIGRATING on S, IMPORTING on T
    C->>S: GET k (slot 700)
    alt key still on S
        S-->>C: value
    else key already moved
        S-->>C: ASK 700 T
        C->>T: ASKING + GET k
        T-->>C: value
    end
    Note over S,T: When all keys moved, slot owner = T (new epoch)
    C->>S: GET k
    S-->>C: MOVED 700 T
    Note over C: Client updates slot map
```

- Keys slot-by-slot, batch mein copy hoti hain (data actually move hota hai, cache warm rehta hai).
- Migration ke dauraan: key source pe hai toh source jawab deta hai; nahi toh `ASK` redirect (sirf us request ke liye). Migration complete → `MOVED` (permanent, client map update).
- Slot count fixed hai, toh "kaunsi key kahan" ka mapping chhota aur deterministic; rebalance = slots ko move karna, keys ko individually decide nahi karna.

**Choice**: **hash slots + live migration**. Multi-tenant platform pe scale-up ke time hit ratio girna (option a) DB pe sudden load hai; slots ke saath migration controlled, throttled aur observable hai. Migration ko throttle karo (MB/s limit) taaki shard ki normal latency kharab na ho, aur peak hours mein mat chalao.

::: interview
"Node add karne pe kya hota hai?" ka do-line jawab: "Ring-based cache mein ~1/N keys remap hoti hain aur wo naye node pe cold misses ki tarah bharti hain. Slot-based cache mein slots live migrate hote hain; beech mein ASK redirect, end mein MOVED, client apna slot map update karta hai." Saath mein bolo ki migration throttled aur off-peak hoti hai.
:::

### 3. Replication aur failover

Har primary ka ek (ya do) replica, **doosre AZ** mein.

- **Async replication**: primary command apply karke turant client ko reply, phir replication stream mein bhejta hai. Sync replication cache ke latency budget ko double kar deta. Cost: failover pe last few ms/seconds ki writes lost. Cache ke liye chalta hai: lost writes = kuch extra misses.
- **Full sync**: naya replica (ya bahut peeche ho gaya replica) ko primary snapshot bhejta hai (fork + copy-on-write), phir backlog. Isi fork ke liye RAM headroom chahiye: write-heavy primary pe COW se memory temporarily badh sakti hai.
- **Partial resync**: replica thodi der disconnected raha toh primary ka **replication backlog** (ring buffer, jaise 100 MB–1 GB) se sirf missing part; full snapshot nahi.

**Failure detection aur failover**:

1. Nodes aapas mein (aur control plane ke health checks) ping karte hain. Primary ko majority of observers ne `node-timeout` (jaise 5–15 s) tak unreachable dekha → FAIL.
2. Failover manager (ya Redis Cluster mein baaki primaries ka vote) us shard ke **sabse up-to-date replica** (sabse bada replication offset) ko promote karta hai, naya **config epoch** ke saath.
3. Topology update: clients `MOVED` se ya control plane se naya map lete hain.
4. Purana primary wapas aaya → uska epoch purana hai, wo replica ban jaata hai.

**Split brain**: network partition mein purana primary minority side pe akela, clients ab bhi likh rahe hain, majority side ne naya primary bana diya. Wo writes baad mein lost. Guard: primary writes reject kare agar `N` seconds se koi replica connected nahi ("min-replicas-to-write" jaisa setting), aur cluster node-timeout ke baad minority side ka primary khud writes band kare.

**Choice**: 1 replica per shard default (critical tenants ke liye 2), async, failover ~10–20 s mein. Chhota detection timeout = false failovers (GC pause ya network blip pe), bada = lamba outage. 

### 4. Eviction aur TTL expiry

Memory bhar gayi. Kaunsi key hatao?

**Policies** (per cluster configurable):

| Policy | Kya hatata hai | Kab |
|---|---|---|
| `allkeys-lru` | Least recently used, saari keys mein se | General cache, recency matters |
| `allkeys-lfu` | Least frequently used (decay ke saath) | Stable popularity, scan-type traffic se bachao |
| `volatile-lru` / `volatile-ttl` | Sirf TTL wali keys; ya jinka TTL sabse paas | Cache + kuch "permanent" keys mix |
| `noeviction` | Kuch nahi, writes pe OOM error | Jab data kho nahi sakte (cache nahi, store) |

**Exact LRU mehenga hai**: har access pe doubly linked list update (do extra pointers per key = 16 B × 500 crore = ~80 GB sirf pointers ke liye, aur har GET pe list ka write, lock contention). Redis isliye **approximated LRU** karta hai: har object mein 24-bit LRU clock; evict karte waqt kuch random keys **sample** karo (default 5, configurable), unme sabse purani ko hatao (ek chhota eviction pool best candidates yaad rakhta hai). Sample 10 karo toh lagbhag exact LRU jaisa result, CPU thoda zyada. **LFU** mode mein wahi 24 bits ek logarithmic access counter (Morris-counter style) + last-decay time rakhte hain, taaki ek baar ka scan purane popular data ko bahar na kare.

Memcached alag tareeka leta hai: slab classes ke andar **segmented LRU** (hot / warm / cold queues), aur ek background crawler.

**TTL expiry: lazy + active**

- **Lazy (passive)**: `GET` pe check karo; expire ho chuki toh delete karke miss return. Sasta, par jo key kabhi padhi hi nahi jaati wo memory mein padi rehti hai.
- **Active**: background cycle (second mein kai baar) expires dict mein se kuch keys sample karke expired wali hatata hai; agar sample mein bahut saari expired nikli (jaise 25%+), toh turant agla round. CPU time per cycle capped, taaki latency na bigde.
- Dono milke: padhi jaane wali keys turant, baaki eventually.
- Replicas pe: replica khud expire nahi karta; primary expire karke `DEL` replicate karta hai (warna primary aur replica alag-alag data dikhayenge). Replica read pe logically expired key ko "nil" dikhata hai.

Ek chhota single-node version: `LinkedHashMap` access-order mode = LRU list, `removeEldestEntry` = capacity eviction, aur lazy + active expiry ek manual clock ke saath:

```java run
import java.util.*;

// LRU cache with per-entry TTL. LinkedHashMap(accessOrder = true) keeps entries from
// least to most recently used; removeEldestEntry evicts when capacity is exceeded.
// Expiry is lazy (checked on get) plus an "active" sweep that samples a few entries.
class LruTtlCache<K, V> {
    private record Item<V>(V value, long expiresAt) {}

    private final int capacity;
    private final LinkedHashMap<K, Item<V>> map;
    private long now; // manual clock in ms, injected by the caller
    int evictedLru = 0, expiredLazy = 0, expiredActive = 0;

    LruTtlCache(int capacity) {
        this.capacity = capacity;
        this.map = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, Item<V>> eldest) {
                boolean evict = size() > LruTtlCache.this.capacity;
                if (evict) evictedLru++;
                return evict;
            }
        };
    }

    void advanceClock(long ms) { now += ms; }

    void put(K key, V value, long ttlMs) {
        map.put(key, new Item<>(value, now + ttlMs));
    }

    V get(K key) {
        Item<V> e = map.get(key); // also moves the key to most-recently-used
        if (e == null) return null;
        if (e.expiresAt() <= now) { // lazy expiry
            map.remove(key);
            expiredLazy++;
            return null;
        }
        return e.value();
    }

    // Active expiry: look at up to `sample` entries from the LRU end and drop expired ones.
    void activeExpireCycle(int sample) {
        Iterator<Map.Entry<K, Item<V>>> it = map.entrySet().iterator();
        for (int i = 0; i < sample && it.hasNext(); i++) {
            if (it.next().getValue().expiresAt() <= now) {
                it.remove();
                expiredActive++;
            }
        }
    }

    String keys() { return map.keySet().toString(); }
}

class Main {
    public static void main(String[] args) {
        LruTtlCache<String, String> cache = new LruTtlCache<>(3);
        cache.put("user:1", "Asha", 10_000);
        cache.put("user:2", "Ravi", 2_000);
        cache.put("user:3", "Meera", 10_000);
        cache.get("user:1");                       // user:1 becomes most recently used
        cache.put("user:4", "Kabir", 10_000);      // capacity 3 -> evicts LRU (user:2)
        System.out.println("after put user:4 -> " + cache.keys());

        cache.advanceClock(5_000);
        cache.put("user:5", "Zoya", 1_000);        // evicts LRU (user:3)
        System.out.println("after put user:5 -> " + cache.keys());

        cache.advanceClock(1_500);                 // user:5 has now expired
        System.out.println("get user:5 -> " + cache.get("user:5"));
        System.out.println("get user:1 -> " + cache.get("user:1"));

        cache.advanceClock(4_000);                 // t = 10.5 s: user:1 and user:4 expired
        cache.activeExpireCycle(20);
        System.out.println("after active cycle -> " + cache.keys());
        System.out.println("evictedLru=" + cache.evictedLru + " expiredLazy=" + cache.expiredLazy
            + " expiredActive=" + cache.expiredActive);
    }
}
```

```output
after put user:4 -> [user:3, user:1, user:4]
after put user:5 -> [user:1, user:4, user:5]
get user:5 -> null
get user:1 -> Asha
after active cycle -> []
evictedLru=2 expiredLazy=1 expiredActive=2
```

Dhyaan do: `user:1` ko `get` karne se wo list ke end (most recent) pe gaya, isliye `user:2` evict hua, `user:1` nahi. Ye exact LRU hai (har key pe do pointers); production cache isi ko sampling se approximate karta hai taaki memory aur CPU bache.

### 5. Hot keys aur memory management

**Hot keys**: ek key (cricket match ka live score, flash sale product, celebrity profile) ko 5 lakh reads/s. Wo ek slot = ek primary pe hai, jo ~1 lakh ops/s hi sambhal sakta hai. Sharding yahan madad nahi karti, kyunki key ek hi hai.

Detection: client libraries ya proxies top-K keys sample karke report karein (count-min sketch, [hld-23](#/topic/hld-23)); LFU mode mein server khud hot keys bata sakta hai; per-shard ops/CPU skew pe alert.

Mitigation (sasta se mehenga):

1. **Client-side L1 cache** (Caffeine, 1–5 s TTL) sirf detected hot keys ke liye: 5 lakh reads/s ka bada hissa app ki memory se hi.
2. **Read from replicas**: hot shard ke replicas (aur extra replicas) pe reads spread; thodi staleness.
3. **Key replication / suffixing**: `score:match:91#0 … #7` mein copies, reader random suffix padhe, writer saare update kare. 8x read capacity, writes 8x.
4. **Request coalescing** proxy/client mein: same key ke concurrent GETs ek hi request bane.

Hot **write** keys (ek counter pe lakhs INCR/s): local aggregation (har app instance 1 s tak count jodke ek INCRBY bheje) ya counter ko N sub-keys mein split karke read pe sum.

**Memory management**:

- **Fragmentation**: values alag sizes ki aati-jaati rehti hain, allocator ke beech chhote khaali tukde. RSS used memory se 1.5x tak jaa sakta hai. Redis jemalloc use karta hai (size classes se fragmentation kam) aur **active defragmentation** chala sakta hai (live objects ko move karke pages khaali karna). Metric: fragmentation ratio = RSS / used memory.
- **Memcached slab allocator**: memory 1 MB pages mein, har page ek **slab class** ko (chunk sizes ek growth factor, default 1.25, se badhte hain: 96 B, 120 B, 152 B...). Item apne size ke sabse chhote fitting chunk mein. Fragmentation predictable, par **slab calcification**: workload badla (chhote values se bade values), purani class ke paas pages fanse hain. Fix: slab rebalancer/automover pages ko classes ke beech move karta hai.
- **Per-key overhead**: chhote values mein overhead (dict entry, object header, expiry entry) value se bada ho sakta hai. Bahut saari chhoti keys ko ek hash mein group karna (`user:42` hash with fields) compact encodings (listpack) use karta hai aur memory kaafi bachata hai.
- **`maxmemory` aur headroom**: eviction `maxmemory` pe trigger hota hai, par host RAM usse ~25% zyada rakho: fork/COW during snapshots, replication buffers, client output buffers (ek slow consumer ka buffer GBs tak badh sakta hai, toh client output buffer limits lagao), aur fragmentation.
- **Big values aur big keys**: 1 MB values aur lakhs elements wale collections network aur single-threaded event loop dono ko block karte hain (ek `DEL` of a huge key bhi). Size limit lagao, bade deletes ko async (`UNLINK` jaisa) karo.
- **Threading**: Memcached multi-threaded hai; Redis ka command execution single-threaded hai (no locks, predictable), aur Redis 6 se network I/O threads alag. Ek host pe zyada cores use karne ke liye ek host pe multiple Redis shards bhi chala sakte ho.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Routing | Proxy tier | Smart client with slot map | Smart client: no extra hop; sidecar proxy for huge fleets / other languages |
| Sharding | Consistent hashing ring (no data move, cold misses) | Fixed hash slots + live migration | Slots: controlled rebalancing, hit ratio stays up during scale-out |
| Replication | Synchronous | Asynchronous | Async: sub-ms writes; failover may lose a few writes, acceptable for a cache |
| Topology source of truth | Pure gossip + voting among nodes | Control plane config store + health checks | Control plane: simpler ops for multi-tenant; gossip only for liveness |
| Eviction | Exact LRU (linked list) | Sampled approximate LRU / LFU | Approximate: near-identical hit ratio, no per-key pointers, no list contention |
| Expiry | Only lazy | Lazy + active sampling | Both: read keys expire instantly, unread keys don't leak memory |
| Hot keys | Bigger node | L1 client cache + replica reads + key suffixing | Layered: sharding can't split one key |
| Threading | Multi-threaded (Memcached) | Single-threaded execution + I/O threads (Redis) | Single-threaded per shard + many shards per host: no lock overhead, simple atomic commands |

## Failures, bottlenecks and scaling

**10x (50 TB, 5 crore ops/s)**: ~640 primaries. Bottlenecks: client connection count (sidecar proxies / connection pooling), slot map size fine (16K slots fixed, par har shard ke paas kam slots; bahut bade clusters ko multiple independent clusters mein split karo per tenant/domain), failure detection gossip traffic O(N^2) ki taraf badhta hai, toh cluster size cap karo (Redis Cluster ki official guidance ~1,000 nodes tak ki hai) aur aage multiple clusters.

| Failure | Impact | Mitigation |
|---|---|---|
| Primary down | Us shard ke slots unavailable jab tak failover | Replica promote (~10–20 s); clients retry with backoff; app cache-miss path DB pe (circuit breaker ke saath) |
| Whole cache cluster down / cold restart | DB pe 10–100x load, cascading failure | Multi-AZ replicas, snapshots for warm restart, DB pe load shedding aur request coalescing, gradual traffic ramp |
| Network partition | Split brain, minority primary pe writes lost | min-replicas-to-write, node timeout ke baad minority primary writes band |
| Hot key | Ek shard ka CPU 100%, us shard ki saari keys slow | L1 cache, replica reads, key suffixing, hot-key alerts |
| Memory full with noeviction | Writes fail (OOM) | Policy review, TTL enforcement, alerts at 80% |
| Resharding during peak | Latency spikes | Throttled migration, off-peak scheduling, pause button |
| Slow command / big key | Single-threaded loop block, sab clients slow | Slowlog alerts, big-key scans, `UNLINK`, value size limits, dangerous commands (`KEYS *`) disable |
| Mass expiry (same TTL on millions of keys) | Ek saath misses, DB spike, expiry CPU spike | TTL jitter (±10%) ([hld-13](#/topic/hld-13) avalanche) |

**Monitoring** ([hld-22](#/topic/hld-22)): hit ratio per tenant (sabse important business metric), p99/p999 latency per shard, ops/s skew across shards (hot shards), used memory vs maxmemory aur evictions/s (evictions badhe aur hit ratio gira = cluster chhota hai), fragmentation ratio, replication lag/offset diff, failovers count, connected clients aur output buffer sizes, expired keys/s, slowlog entries.

## How to run this in a 45-minute interview

| Minutes | What you do |
|---|---|
| 0–5 | Clarify: cache vs store, data types, value size, consistency, scale, multi-tenant |
| 5–9 | Estimates: 5 TB / ~96 GB usable = ~64 shards, ops per shard, headroom reasons |
| 9–13 | API (GET/SET/TTL/CAS, MOVED/ASK) aur in-node data structures |
| 13–20 | HLD: smart client + slot map, primaries + replicas across AZs, control plane |
| 20–38 | Deep dives: routing, slots vs ring + live migration, async replication + failover + split brain, eviction (approx LRU/LFU) + lazy/active TTL, hot keys + memory |
| 38–45 | Failures (cold cache, hot key, mass expiry), monitoring, follow-ups |

**L4 (SDE-2) answer**: sharding with consistent hashing / slots, replicas in another AZ with failover, LRU eviction and TTL, client-side routing, cache-down ka DB pe asar.

**L5 answer**: live slot migration with ASK/MOVED, async replication ka loss window aur split-brain guard, approximate LRU ka reason (memory + contention), LFU vs LRU for scans, lazy + active expiry aur replicas pe expiry, hot key detection aur layered mitigation, memory headroom for fork/COW aur fragmentation, connection count ka problem aur proxy ka trade-off.

**Common follow-ups**

- *"Cache aur DB consistency kaise?"* Ye cache service ki nahi, client pattern ki zimmedari hai: cache-aside with delete-on-write, TTL backstop ([hld-13](#/topic/hld-13)).
- *"Persistence chahiye toh?"* Periodic snapshots (RDB-style, fork + COW) warm restart ke liye, ya append-only log (fsync har second) for near-durability. Cache ke liye snapshots kaafi.
- *"Multi-region?"* Har region ka apna cluster (cache local data ka hi). Cross-region invalidation events (Kafka) se; active-active replication rarely worth it for a cache.
- *"Consistent hashing kyun nahi seedha?"* Chal sakta hai (Memcached world), par scale-out pe cold misses aur client-view mismatch. Slots se migration controlled.
- *"Ek node pe kitne ops?"* Rough: single-threaded Redis-class node ~1 lakh simple ops/s, pipelining aur I/O threads se zyada; ye hardware aur value size pe depend karta hai, isliye load test se confirm karo.

## Quick recap

- Distributed cache = sharded in-memory KV with TTL, eviction, replication; data loss acceptable, latency nahi.
- 5 TB / ~96 GB usable per node ≈ 64 shards; RAM ka ~25% headroom (fork/COW, fragmentation, buffers).
- Routing: smart client with slot map (no extra hop) ya proxy/sidecar (dumb clients, fewer connections); MOVED/ASK redirects correctness dete hain.
- Hash slots (16,384) + live migration se resharding controlled; ring-based mein keys remap hoke cold misses.
- Async replication to another AZ, failover by promoting the most up-to-date replica with a new epoch; split brain se min-replicas-to-write bachata hai.
- Eviction: sampled approximate LRU/LFU (exact LRU ke pointers aur contention se bachne ke liye); TTL lazy + active, primary hi expire karke DEL replicate karta hai.
- Hot keys sharding se nahi sulajhti: L1 client cache, replica reads, key suffixing, coalescing.
- Memory: jemalloc / slabs, fragmentation ratio, big keys, client output buffer limits, TTL jitter against mass expiry.

::: card
@q Distributed cache mein client-side routing aur proxy routing mein kya trade-off hai?
@a Smart client ke paas slot map hota hai aur wo seedha sahi node pe jaata hai: zero extra hop, par har language mein smart library aur har client ka har node se connection. Proxy (mcrouter, twemproxy, Envoy) dumb clients, connection pooling aur central control deta hai, cost ek extra hop aur ek aur tier. Bade fleets ke liye sidecar proxy beech ka raasta hai.
:::

::: card
@q Redis Cluster mein key kis node pe jaati hai?
@a slot = CRC16(key) mod 16384. Har primary ke paas slot ranges hain, aur client ke paas slot → node map. Hash tag {user:42} lagane se sirf braces ka part hash hota hai, toh related keys ek slot mein aati hain aur multi-key commands chal sakte hain.
:::

::: card
@q MOVED aur ASK redirect mein kya fark hai?
@a MOVED permanent hai: slot ab doosre node ka hai, client apna slot map update kare. ASK temporary hai: slot migrate ho raha hai aur ye key already target pe chali gayi; client sirf is request ke liye ASKING ke saath target pe jaaye, map update na kare.
:::

::: card
@q Cache cluster mein node add karne pe ring-based aur slot-based mein kya hota hai?
@a Ring (Memcached clients): ~1/N keys naye node pe map hoti hain par data move nahi hota, wo cold misses ban ke DB se bharti hain, hit ratio dip. Slot-based: kuch slots ka data live migrate hota hai (throttled), cache warm rehta hai, ASK/MOVED se requests sahi jagah.
:::

::: card
@q Cache mein replication async kyun, aur iska cost kya hai?
@a Sync replication har write ki latency double karega, jo sub-ms budget tod deta hai. Async mein primary turant reply karta hai. Cost: failover pe last kuch writes lost aur replica reads thode stale. Cache ke liye chalta hai, kyunki lost write sirf ek extra miss hai.
:::

::: card
@q Cache failover mein split brain kaise rokoge?
@a Partition mein purana primary minority side pe likhta reh sakta hai jabki majority ne naya primary bana diya; wo writes lost. Guard: primary writes reject kare agar koi replica connected/acknowledging nahi (min-replicas-to-write), node timeout ke baad minority primary khud writes band kare, aur config epochs se purana primary wapas aake replica bane.
:::

::: card
@q Redis exact LRU kyun nahi karta?
@a Exact LRU ke liye har key pe linked list ke do pointers (crores keys pe GBs) aur har GET pe list update (write + contention). Redis har object mein 24-bit LRU clock rakhta hai aur eviction pe kuch random keys sample karke sabse purani hatata hai (pool ke saath). Sample size badhao toh exact ke kareeb. Hit ratio lagbhag same, memory aur CPU kam.
:::

::: card
@q LRU vs LFU eviction kab?
@a LRU recency dekhta hai: ek bada scan (batch job ne saari keys padhi) popular keys ko bahar kar deta hai. LFU frequency dekhta hai (logarithmic counter + decay), toh ek baar padhi keys jaldi jaati hain aur stable popular keys bachi rehti hain. Recency-driven workloads (sessions, feeds) LRU, stable popularity (catalog) LFU.
:::

::: card
@q TTL expiry lazy aur active dono kyun?
@a Lazy: GET pe check, expire ho toh delete. Sasta, par jo key kabhi padhi nahi jaati wo memory mein padi rehti hai. Active: background cycle expires dict se keys sample karke expired hatata hai, bahut mili toh dobara, CPU capped. Dono milke padhi jaane wali keys turant aur baaki eventually saaf.
:::

::: card
@q Hot key ko kaise handle karoge jab sharding kaam nahi aati?
@a Detect: client/proxy sampling, count-min sketch, per-shard skew alerts. Mitigate: client-side L1 cache with 1–5 s TTL, replica reads, key suffixing (key#0..7, random read, sab pe write), request coalescing. Hot write counters ke liye local aggregation + INCRBY ya sub-key counters.
:::

::: card
@q Cache node ki saari RAM maxmemory mein kyun nahi deni chahiye?
@a Snapshot/full sync ke liye fork hota hai aur write-heavy load pe copy-on-write memory badhata hai; allocator fragmentation se RSS used memory se zyada hota hai; replication aur client output buffers bhi RAM khaate hain. ~25% headroom na ho toh OOM killer node ko maar dega.
:::

::: card
@q Memcached slab allocator aur slab calcification kya hai?
@a Memory 1 MB pages mein, har page ek slab class ko jiske fixed chunk size hain (growth factor ~1.25). Item sabse chhote fitting chunk mein: fragmentation predictable. Workload ka size pattern badla toh purani classes ke paas pages fanse rehte hain aur nayi class evict karti rehti hai: calcification. Slab rebalancer pages ko move karta hai.
:::

::: quiz
@q Redis Cluster mein resharding ke dauraan client ko ASK redirect mila. Client ko kya karna chahiye?
@options
- Slot map permanently update karo
- Sirf is request ke liye ASKING ke saath target node pe jaao, map mat badlo
- Error throw karo
- Thodi der baad source node pe retry karo
@answer 2
@explain ASK ka matlab hai migration chal raha hai aur ye key target pe pahunch chuki hai. Ownership abhi badli nahi; complete hone pe MOVED aayega, tab map update.
:::

::: quiz
@q Cache ke liye async replication choose karne ka main cost kya hai?
@options
- Reads slow ho jaate hain
- Failover pe last kuch writes lost ho sakti hain
- Sharding possible nahi rehti
- Eviction kaam nahi karta
@answer 2
@explain Primary replica ke ack ka wait nahi karta, toh crash pe unreplicated writes chali jaati hain. Cache mein iska matlab bas kuch extra misses hai, isliye ye trade-off theek hai.
:::

::: quiz
@q Redis approximated LRU kaise kaam karta hai?
@options
- Saari keys ka exact linked list rakhta hai
- Eviction ke waqt kuch random keys sample karke unme sabse purani (LRU clock se) hatata hai
- Sabse pehle insert hui key hatata hai
- Random key hatata hai
@answer 2
@explain Har object mein 24-bit LRU clock hota hai. Sampling (default 5, configurable) aur ek eviction pool se exact LRU ke kareeb result milta hai bina per-key pointers aur list update ke.
:::

::: quiz
@q Ek key ko 5 lakh reads/s mil rahe hain aur ek shard ~1 lakh ops/s sambhalta hai. Shards 64 se 128 karne se kya hoga?
@options
- Problem solve, load aadha
- Kuch nahi badlega, ek key hamesha ek hi shard pe rehti hai
- Key do shards mein split ho jaayegi
- Hit ratio badh jaayega
@answer 2
@explain Sharding keys ko baant-ti hai, ek key ke traffic ko nahi. Hot key ke liye L1 client cache, replica reads ya key suffixing chahiye.
:::

::: quiz
@q Jo keys kabhi padhi nahi jaati, unka TTL khatam hone pe memory kaise free hoti hai?
@options
- Lazy expiry se
- Active expiry cycle se, jo expires dict sample karke expired keys hatata hai
- Sirf eviction se
- Kabhi free nahi hoti
@answer 2
@explain Lazy expiry sirf access pe chalti hai. Background active cycle unread expired keys ko bhi saaf karta hai, CPU limit ke saath.
:::

::: quiz
@q Ek batch job ne ek baar saari keys scan ki aur uske baad hit ratio gir gaya. Kaunsi eviction policy ise rokti?
@options
- allkeys-lru
- allkeys-lfu
- noeviction
- volatile-ttl
@answer 2
@explain LRU mein scan wali keys "recent" ban jaati hain aur popular keys bahar ho jaati hain. LFU frequency dekhta hai, toh ek baar padhi keys jaldi evict hoti hain.
:::

::: quiz
@q Lakhs keys same TTL ke saath ek saath set hui thi aur ek saath expire hui, DB pe spike aaya. Sabse seedha fix?
@options
- TTL hata do
- TTL mein random jitter (jaise ±10%) jodo
- Cache size double karo
- Replicas badhao
@answer 2
@explain Jitter expiry ko time pe phaila deta hai, toh misses aur DB load ek saath nahi aate (cache avalanche). Size ya replicas se ye pattern nahi badalta.
:::
