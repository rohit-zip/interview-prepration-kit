# Design: Distributed Key-Value Store

"Design a key-value store like DynamoDB / Cassandra" ek aisa interview question hai jisme pichhle saare concept chapters ek saath kaam aate hain: consistent hashing, replication, quorum, CAP, LSM trees, gossip. Isme koi "business" nahi hai, koi user feed nahi: sirf `get(key)` aur `put(key, value)`. Par in do functions ke peeche hazaar machines pe data ko baantna, har failure ke baad bhi likhte rehna, aur divergent copies ko wapas ek karna, yahi asli engineering hai. Hum ek **Dynamo-style** (leaderless, highly available, eventually consistent, tunable) store design karenge, wahi model jo Amazon ke 2007 wale Dynamo paper se nikla aur Cassandra, Riak, ScyllaDB jaise systems ki neenv bana.

## Problem and scope

Ek distributed KV store chahiye jo crores-arbo keys rakhe, saikdon nodes pe phaila ho, kisi bhi node ya poore AZ ke girne pe bhi reads aur **writes dono** chalte rahein, aur jiski consistency client har request pe tune kar sake. Use case socho: shopping cart, user sessions, user preferences, IoT readings, feature store.

Clarifying questions (aur hamare assumptions):

- **Value size?** Typical ~1 KB, max 1 MB. Bade blobs (images) object storage mein, yahan sirf unka pointer.
- **Access pattern?** Sirf primary key pe get/put/delete. Range scans aur secondary indexes out of scope.
- **Consistency vs availability?** Writes kabhi reject nahi hone chahiye ("add to cart" hamesha chale). Eventual consistency default, per-request stronger option (quorum).
- **Read:write ratio?** ~70:30, write-heavy bhi ho sakta hai.
- **Multi-region?** Pehle single region, multiple AZs. Multi-region follow-up mein.
- **Transactions?** Nahi. Single-key operations hi atomic hain.

## Requirements

### Functional

1. `put(key, value, context)` aur `get(key) → value(s) + context`.
2. `delete(key)`.
3. Per-request consistency level: `ONE`, `QUORUM`, `ALL`.
4. Concurrent conflicting writes detect hon aur resolve ho sakein (store ya client).
5. Optional per-key TTL.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Availability | 99.99%, writes bhi failures ke dauraan | "Always writable" Dynamo ka core goal |
| Latency | p99 < 10 ms reads/writes within a region | Upar wali services ka latency budget |
| Scale | ~100 TB data, ~7 lakh ops/s peak, linearly scalable | Nodes add karke badhao, rearchitecture nahi |
| Durability | Ek acknowledged write 2 node failures tak survive kare | N = 3 replicas, alag AZs mein |
| Consistency | Eventual by default, tunable (R + W > N for read-your-writes in normal operation) | Availability first, par jab chahiye tab stronger |
| Operability | Node add/remove bina downtime, minimal data movement | Saikdon nodes pe roz kuch na kuch badalta hai |

[hld-14](#/topic/hld-14) ki language mein: ye ek **AP** system hai (partition ke dauraan available, consistency baad mein), aur PACELC mein **PA/EL** (normal time mein bhi latency ke liye consistency chhodta hai, jab tak client QUORUM na maange).

### Out of scope

- Range queries, secondary indexes, multi-key transactions.
- Linearizable compare-and-set (iske liye Paxos/Raft chahiye: Cassandra ke lightweight transactions jaisa; [hld-15](#/topic/hld-15)).
- Multi-region active-active (follow-up).

## Back-of-the-envelope estimates

| Quantity | Math / assumption | Result (approx) |
|---|---|---|
| Keys | assumption | 10^11 (10,000 crore) |
| Avg key + value + metadata | 1 KB | |
| Raw data | 10^11 × 1 KB | ~100 TB |
| Replicated (N = 3) | 100 × 3 | ~300 TB |
| With compaction headroom (LSM needs ~1.5–2x free space) | 300 × 1.7 | ~500 TB disk |
| Usable SSD per node | assumption | ~4 TB |
| Nodes | 500 / 4 | ~125, round to ~150 for growth |
| Peak ops | assumption | 5 lakh reads/s + 2 lakh writes/s |
| Replica writes/s (W fan-out to all N) | 2 lakh × 3 | 6 lakh/s → ~4K per node |
| Replica reads/s (R = 2) | 5 lakh × 2 | 10 lakh/s → ~7K per node |
| Network per node | (4K + 7K) × 1 KB | ~11 MB/s, chhota |

**Decisions**: per node load (~10K ops/s) ek modern SSD machine ke liye aaram ka hai, toh node count **storage** decide kar raha hai, throughput nahi. Writes ka bada share hai, toh write-optimized **LSM storage engine** ([hld-09](#/topic/hld-09)). 150 nodes pe roz koi na koi disk ya node marega, toh failure handling "exception" nahi, **normal path** hai: hinted handoff, anti-entropy, gossip sab day-1 se chahiye.

## API design

Client library (smart client) ya simple gRPC/HTTP API. Interface Dynamo jaisa: `get` sirf value nahi, ek **context** (version info, vector clock) bhi lautata hai, aur `put` us context ko wapas bhejta hai taaki store jaane ki ye write kis version ke upar hai.

```http
GET /v1/kv/cart:user:42?consistency=QUORUM
```

```json
{
  "key": "cart:user:42",
  "values": [
    { "value": "eyJpdGVtcyI6WyJtaWxrIiwiYnJlYWQiXX0=", "deleted": false },
    { "value": "eyJpdGVtcyI6WyJtaWxrIiwidGVhIl19", "deleted": false }
  ],
  "context": "vc:A=2,B=1,C=1"
}
```

Do values ka matlab: **siblings**. Do concurrent writes hue jinke beech koi order nahi tha; store ne dono rakhe, client merge karega (neeche deep dive 3).

```http
PUT /v1/kv/cart:user:42?consistency=QUORUM
Content-Type: application/json

{
  "value": "eyJpdGVtcyI6WyJtaWxrIiwiYnJlYWQiLCJ0ZWEiXX0=",
  "context": "vc:A=2,B=1,C=1",
  "ttlSeconds": 2592000
}
```

```json
{ "ok": true, "context": "vc:A=3,B=1,C=1" }
```

```http
DELETE /v1/kv/cart:user:42?consistency=QUORUM
X-Context: vc:A=3,B=1,C=1
```

- `consistency`: `ONE` (fastest, stale possible), `QUORUM` (majority of N), `ALL` (sabse strong, sabse kam available). Region-aware variant `LOCAL_QUORUM` multi-region mein.
- Errors: `503` agar required replicas available nahi (`UNAVAILABLE`), `504` agar time pe acks nahi aaye (write **ho bhi sakti hai** kuch replicas pe; client retry kare, puts idempotent hain kyunki version context ke saath hain).
- Auth: service-to-service mTLS + per-namespace ACL. Value opaque bytes hain; store unhe samajhta nahi.

## Data model

Store ke liye data model bahut simple hai; mushkil cheez **metadata** hai.

**Per key, on disk (each replica)**

| Field | Note |
|---|---|
| `key` | bytes, max ~256 B |
| `value` | bytes, max 1 MB (ya multiple siblings) |
| `version` | vector clock (ya LWW mode mein timestamp) |
| `tombstone` | delete marker, value ki jagah |
| `write_ts` | LWW aur TTL ke liye |
| `expires_at` | optional TTL |

**Partitioning metadata (har node ke paas copy)**

- **Ring**: hash space 0 … 2^64 − 1 (ya 2^128). Har physical node ke ~128–256 **virtual nodes (tokens)** ring pe random positions pe.
- **Preference list**: kisi key ke liye ring pe clockwise chalke pehle **N distinct physical nodes** (alag racks / AZs mein). Pehla = coordinator (default), baaki replicas.
- Ring metadata chhota hai (150 nodes × 256 tokens), gossip se sab nodes tak pahunchta hai, ya ek chhota strongly consistent config store (etcd / ZooKeeper) mein source of truth, gossip se distribution.

**Storage engine**: LSM per node (commit log + memtable + SSTables + Bloom filters), detail deep dive 5 mein.

**Shard key**: key ka hash (e.g., Murmur3). Uniform distribution, par range scans impossible: is design ka conscious trade-off ([hld-11](#/topic/hld-11)).

## High-level design

```mermaid
flowchart LR
    CL["Client (smart client lib)"] --> CO["Coordinator node"]
    CO --> R1["Replica 1 (AZ-a)"]
    CO --> R2["Replica 2 (AZ-b)"]
    CO --> R3["Replica 3 (AZ-c)"]
    R1 --- G["Gossip: membership + failure detection"]
    R2 --- G
    R3 --- G
    R1 --> S1[("LSM: commit log, memtable, SSTables")]
    CO --> H[("Hints store")]
```

Har node same hai (**leaderless, symmetric**): koi master nahi. Har node coordinator ban sakta hai, replica bhi hai, gossip mein bhi hai. Har node ke andar ye modules hain: request coordinator, ring/partitioner, replication manager, failure detector, hinted handoff store, anti-entropy (Merkle) service, aur storage engine.

**Write path (`put`, W = 2, N = 3)**

1. Client key hash karta hai, ring se preference list nikalta hai, aur seedha pehle healthy replica ko bhejta hai (smart client), ya kisi bhi node ko (wo forward kar dega).
2. Coordinator naya version banata hai (vector clock mein apna counter +1, ya LWW timestamp).
3. Coordinator teeno replicas ko **parallel** write bhejta hai.
4. Har replica: commit log mein append (durability), memtable mein insert, ack.
5. **W = 2 acks** aate hi client ko success. Teesra replica background mein complete hota hai.
6. Koi replica down hai toh coordinator kisi aur healthy node pe **hint** chhodta hai (hinted handoff, deep dive 4).

**Read path (`get`, R = 2)**

1. Coordinator teeno replicas ko read bhejta hai (ya do ko full read aur teesre ko sirf digest/hash, bandwidth bachane ke liye).
2. **R = 2** responses aate hi versions compare: ek version doosre ka descendant hai toh naya wala return; concurrent hain toh siblings return.
3. Stale replica dikha toh **read repair**: coordinator usse latest version background mein bhej deta hai.
4. Client ko value(s) + context.

## Deep dives

### 1. Partitioning: consistent hashing + virtual nodes

Simple `hash(key) % numNodes` ek node add karte hi lagbhag saare keys ko naye node pe shift kar deta hai. Consistent hashing ([hld-12](#/topic/hld-12)) mein node add/remove pe sirf ~1/N keys move hoti hain.

Par plain consistent hashing (ek node = ring pe ek point) mein do dikkatein:

- **Uneven ranges**: random points se kisi node ko ring ka 2x hissa mil sakta hai.
- **Heterogeneous hardware**: naya machine 2x bada hai, use 2x data milna chahiye.
- **Recovery hotspot**: node marta hai toh uska poora range sirf **ek** neighbour pe jaata hai.

**Virtual nodes (vnodes)**: har physical node ring pe 128–256 jagah baithta hai. Fayde:

- Law of large numbers se load barabar (har node ke paas bahut saare chhote ranges).
- Bade machine ko zyada tokens do.
- Node down hua toh uske 256 ranges **saikdon alag nodes** pe bant-te hain, toh recovery/streaming bhi parallel aur load spread.
- Naya node join kare toh wo sab nodes se thoda thoda range leta hai (parallel streaming).

**Preference list** banate waqt ring pe aage chalte hue wahi physical node dobara aaye (uska doosra vnode) toh skip, aur **rack/AZ-aware** raho: N = 3 replicas teen alag AZs mein. Warna ek AZ girne pe ek key ki saari copies ek saath gayab.

Trade-off: zyada vnodes = zyada metadata aur anti-entropy mein zyada chhote Merkle trees. Isliye modern systems kam tokens (jaise 16) + smart token allocation bhi use karte hain. Interview mein "~100–256 vnodes, aur trade-off metadata vs balance" kaafi hai.

**Node add karna (bootstrap)**: admin naya node add karta hai → wo apne tokens choose karta hai → un ranges ka data purane owners se **stream** hota hai (SSTables copy) → jab tak streaming chal rahi hai, writes purane aur naye dono owners ko jaate hain → complete hone pe ring update gossip hota hai aur purane owner extra data cleanup karte hain.

### 2. Replication aur quorum (N, R, W)

Har key N = 3 nodes pe. Client ka consistency level batata hai kitne replicas ka jawab chahiye:

| Setting | Matlab | Latency | Availability (N = 3) | Consistency |
|---|---|---|---|---|
| W = 1, R = 1 | Ek ack kaafi | Sabse tez | 2 nodes down bhi chalega | Stale reads common |
| W = 2, R = 2 (QUORUM) | Majority | Medium | 1 node down tak | R + W > N: normal operation mein latest write dikhega |
| W = 3, R = 1 | Sab pe likho, ek se padho | Writes slow | Ek bhi node down = writes fail | Reads fresh, par writes fragile |
| W = 1, R = 3 | Ulta | Reads slow | Reads fragile | |

**R + W > N** ka logic ([hld-15](#/topic/hld-15)): read set aur write set kam se kam ek replica pe overlap karte hain, toh read mein kam se kam ek replica pe latest acknowledged write hogi.

Par ye guarantee **linearizability nahi** hai, aur interviewer ko ye bolna L5 signal hai:

- **Sloppy quorum** (neeche) mein W acks preference list ke bahar ke nodes se bhi aa sakte hain, toh overlap toot sakta hai.
- Write W replicas pe fail hui par ek pe ho gayi: client ko error mila, par baad mein read repair use phaila dega ("failed" write ka zombie ho jaana).
- Concurrent writes + LWW mein ek write chupchaap haar jaati hai.

**Sloppy quorum + hinted handoff**: AZ-b ka replica down hai. Strict quorum mein agar ek aur fail ho toh write reject. Dynamo-style mein coordinator ring pe aage ka **agla healthy node** (jo is key ka owner nahi) le leta hai, use write ke saath ek hint deta hai: "ye actually node B ka hai". Write available rehti hai: "always writable" goal yahi hai. Consistency thodi kamzor, availability zyada: [hld-14](#/topic/hld-14) ka trade-off live.

::: interview
Interviewer: "R + W > N hai toh strongly consistent hai na?" Achha jawab: "Normal operation mein read-your-writes milta hai, par sloppy quorum, partial failed writes aur concurrent writes ke saath linearizable nahi. Strict linearizable single-key operations chahiye toh per-key consensus (Paxos/Raft) chahiye, jaise Cassandra ke lightweight transactions, jo bahut mehenge hain."
:::

### 3. Conflict resolution: LWW vs vector clocks

Leaderless system mein ek hi key pe do writes alag coordinators se, partition ke dauraan, ek saath ho sakti hain. Kaun jeeta?

**Option A: Last-Write-Wins (LWW)** (Cassandra ka default). Har write ke saath timestamp; bada timestamp jeeta.

- Simple: koi siblings nahi, client ko kuch nahi karna.
- **Silent data loss**: dono writes "successful" bataayi gayi, ek gayab. Cart mein phone se "bread" aur laptop se "tea" dono add kiya, ek bachega.
- **Clock skew**: ek node ki ghadi 2 second aage hai toh uski purani write naye ko hara deti hai. NTP skew milliseconds se seconds tak ho sakta hai.
- Theek kab: value immutable ho, ya har write poori value replace kare aur loss chalta ho (sessions, caches, sensor readings jahan latest hi maayne rakhta hai).

**Option B: Vector clocks** (original Dynamo, Riak). Har version ke saath `{node → counter}` map. Do versions compare:

- Ek ke saare counters ≤ doosre ke: pehla purana hai, drop karo (**causally ordered**).
- Dono mein kuch counters bade: **concurrent**. Dono rakho (siblings), client `get` pe dono dekhega aur merge karke likhega.

```java run
import java.util.*;

// A vector clock maps node id -> counter. TreeMap keeps printing deterministic.
class VectorClock {
    final TreeMap<String, Integer> counters = new TreeMap<>();

    VectorClock copy() {
        VectorClock v = new VectorClock();
        v.counters.putAll(counters);
        return v;
    }

    // The coordinator node increments its own entry when it accepts a write.
    VectorClock increment(String node) {
        VectorClock v = copy();
        v.counters.merge(node, 1, Integer::sum);
        return v;
    }

    // true if every entry of this clock is <= the other clock's entry
    boolean happenedBeforeOrEqual(VectorClock other) {
        for (Map.Entry<String, Integer> e : counters.entrySet()) {
            if (e.getValue() > other.counters.getOrDefault(e.getKey(), 0)) return false;
        }
        return true;
    }

    static String compare(VectorClock a, VectorClock b) {
        boolean aLeB = a.happenedBeforeOrEqual(b), bLeA = b.happenedBeforeOrEqual(a);
        if (aLeB && bLeA) return "EQUAL";
        if (aLeB) return "A_BEFORE_B (B wins, drop A)";
        if (bLeA) return "B_BEFORE_A (A wins, drop B)";
        return "CONCURRENT (keep both siblings)";
    }

    // After the client resolves siblings it writes back with the merged (pairwise max) clock.
    static VectorClock merge(VectorClock a, VectorClock b) {
        VectorClock m = a.copy();
        b.counters.forEach((k, v) -> m.counters.merge(k, v, Math::max));
        return m;
    }

    @Override public String toString() { return counters.toString(); }
}

class Main {
    public static void main(String[] args) {
        VectorClock v1 = new VectorClock().increment("A");   // cart = [milk] written via node A
        VectorClock v2 = v1.increment("A");                  // cart = [milk, eggs] via A
        VectorClock v3 = v2.increment("B");                  // phone adds bread via B
        VectorClock v4 = v2.increment("C");                  // laptop adds tea via C (partition)
        System.out.println("v1=" + v1 + " v2=" + v2 + " v3=" + v3 + " v4=" + v4);
        System.out.println("v1 vs v2: " + VectorClock.compare(v1, v2));
        System.out.println("v3 vs v4: " + VectorClock.compare(v3, v4));
        VectorClock resolved = VectorClock.merge(v3, v4).increment("A");
        System.out.println("resolved=" + resolved);
        System.out.println("v3 vs resolved: " + VectorClock.compare(v3, resolved));
    }
}
```

```output
v1={A=1} v2={A=2} v3={A=2, B=1} v4={A=2, C=1}
v1 vs v2: A_BEFORE_B (B wins, drop A)
v3 vs v4: CONCURRENT (keep both siblings)
resolved={A=3, B=1, C=1}
v3 vs resolved: A_BEFORE_B (B wins, drop A)
```

v3 aur v4 dono v2 se nikle par ek doosre ko nahi jaante: concurrent. Client dono carts ka union (`milk, eggs, bread, tea`) likhta hai merged clock ke saath, jo dono ka descendant hai, toh siblings khatam.

Vector clocks ki dikkatein: clock size nodes ke saath badhta hai (Dynamo ne purani entries truncate ki, jo rare false conflicts laata hai), aur **merge logic application ko likhna padta hai**. Riak ne baad mein "dotted version vectors" use kiye, jo siblings ka explosion kam karte hain.

**Option C: CRDTs** (conflict-free replicated data types): data type khud merge-able hai (G-counter, OR-set, LWW-register). Cart ko OR-set banao toh merge automatic aur deterministic. Riak aur Redis Enterprise (active-active) mein milte hain. Har cheez CRDT nahi ban sakti.

**Choice**: store dono modes support kare, **per namespace**: default **LWW** (simple, most use cases), aur un namespaces ke liye **vector clocks + siblings** (ya CRDT types) jahan lost updates bardasht nahi (cart). Interview mein ye trade-off clearly bolna hi kaafi hai.

### 4. Failures: gossip, hinted handoff aur Merkle-tree anti-entropy

150 nodes pe failure roz ki baat hai. Teen layers milke replicas ko wapas sync karti hain.

#### Failure detection: gossip

Central health-checker = SPOF aur bottleneck. Iski jagah **gossip**:

- Har node har second 1–3 random nodes ko apni **membership list** bhejta hai: `{node, heartbeat counter, status, tokens}`. Receiver merge karta hai (jo counter bada, wo naya).
- Kisi node ka heartbeat counter kaafi der se nahi badha → us node ko **suspect** maana jaata hai.
- Information O(log N) rounds mein poore cluster mein phail jaati hai, aur koi central component nahi.
- Simple timeout ki jagah **phi accrual failure detector** (Cassandra): heartbeats ke aane ke pattern se ek suspicion level (φ) nikalta hai; network slow ho toh khud adapt.
- **Temporary vs permanent failure** alag hai: gossip sirf "abhi unreachable" bolta hai, routing usko avoid karti hai. Ring se node **permanently** hatana admin/automation ka explicit kaam hai, taaki ek network blip pe TBs data ka reshuffle na ho.

#### Hinted handoff (short failures)

Replica B 10 minute ke liye down. Coordinator write ko ek doosre node D pe hint ke saath rakhta hai (`target = B`). Gossip batata hai B wapas aa gaya → D hints B ko replay karke delete kar deta hai. Hints ki window limited (jaise 3 ghante); usse lamba down raha toh hints drop aur kaam anti-entropy ka.

#### Read repair (hot keys pe)

Read ke dauraan stale replica dikha toh coordinator use naya version bhej deta hai. Frequently read hone wali keys apne aap theek. Kabhi na padhi gayi keys ke liye kaam nahi karta.

#### Anti-entropy with Merkle trees (sab kuch, background)

Do replicas ka 1 TB data compare karna hai. Har key bhejna = 1 TB network. **Merkle tree**: har node apne har token range ke liye ek hash tree banata hai: leaves = key-range buckets ke hash, upar ke nodes = children ke hash ka hash.

```mermaid
flowchart TB
    Root["root = H(H12 + H34)"] --> H12["H12 = H(H1 + H2)"]
    Root --> H34["H34 = H(H3 + H4)"]
    H12 --> L1["H1: keys bucket 1"]
    H12 --> L2["H2: keys bucket 2"]
    H34 --> L3["H3: keys bucket 3"]
    H34 --> L4["H4: keys bucket 4"]
```

- Pehle sirf root hash compare. Same → poora range in sync, done (ek hash ka exchange).
- Alag → children compare, sirf jo subtree alag hai usme neeche jaao. Aakhir mein sirf mismatched leaf buckets ki keys exchange.
- Kharcha: tree banana (data scan, CPU/IO mehenga), isliye scheduled repair (Cassandra mein `nodetool repair`, typically har kuch din, aur tombstone GC window se kam gap mein).

Teeno milke: hinted handoff = minutes ke failures, read repair = hot data, Merkle anti-entropy = baaki sab, eventually.

### 5. Storage engine: LSM tree per node

Har node pe local storage write-heavy hai, isliye **LSM tree** ([hld-09](#/topic/hld-09)):

**Write**: commit log mein sequential append (fsync policy: har write, ya group commit har ~10 ms) → memtable (sorted, in-memory) → memtable bhara (jaise 64–256 MB) toh immutable **SSTable** ke roop mein disk pe flush. Sab sequential I/O, isliye writes bahut tez.

**Read**: memtable → phir SSTables naye se purane. Har SSTable ka **Bloom filter** ([hld-23](#/topic/hld-23)) batata hai "ye key yahan pakka nahi hai", toh zyaada tar SSTables bina disk read ke skip. Sparse index + block cache se baaki. Ek key ke multiple versions alag SSTables mein ho sakte hain; newest version (ya vector-clock logic) jeetta hai.

**Compaction**: chhote SSTables ko merge karke purane versions aur expired data hatao. Size-tiered (write-heavy ke liye achha, space amplification zyada) vs leveled (read-heavy, write amplification zyada). Default size-tiered, read-heavy namespaces pe leveled.

**Deletes = tombstones**: delete bhi ek write hai (marker). Tombstone ko compaction tabhi hata sakta hai jab ek **grace period** (Cassandra mein `gc_grace_seconds`, default 10 din) guzar jaaye, aur us beech repair ho chuka ho. Warna: replica C delete ke waqt down tha, tombstone baaki replicas se hat gaya, C wapas aaya aur purani value anti-entropy se phir sab pe phail gayi: **deleted data resurrection**. Isliye rule: repair ko grace period se zyada frequently chalao.

**TTL**: expired values read pe ignore aur compaction pe drop.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Replication topology | Leader-follower per shard (strongly consistent, simpler reads) | Leaderless (any replica accepts writes) | Leaderless: "always writable", no failover pause; cost: conflicts |
| Partitioning | Range partitioning (scans possible) | Consistent hashing with vnodes | Hashing: uniform load, minimal movement; no range scans by design |
| Quorum | Strict quorum | Sloppy quorum + hinted handoff | Sloppy: writes survive node failures; consistency weaker |
| Conflict resolution | LWW timestamps | Vector clocks + siblings (or CRDTs) | Per namespace: LWW default, vector clocks/CRDT where lost updates hurt |
| Failure detection | Central health checker / ZooKeeper sessions | Gossip + phi accrual | Gossip: no SPOF, scales to hundreds of nodes |
| Repair | Only read repair | Hinted handoff + read repair + Merkle anti-entropy | All three: each covers a different failure window |
| Storage engine | B-tree (read-optimized, in-place updates) | LSM (write-optimized, sequential I/O) | LSM: write-heavy, append-only fits versioned data and tombstones |
| Cluster metadata | Only gossip | Consistent config store (etcd) + gossip distribution | Ring changes via etcd (no split-brain on topology), gossip for liveness |

## Failures, bottlenecks and scaling

**10x pe (1 PB, 70 lakh ops/s)**: nodes add karo; vnodes ki wajah se load aur streaming dono spread. Bottlenecks shift hote hain: gossip state size (hazaron nodes pe gossip messages bade, toh incremental diffs), repair time (Merkle trees bade, incremental repair chahiye), aur metadata (token count ghatao).

| Failure / bottleneck | Impact | Mitigation |
|---|---|---|
| One node down (minutes) | Uske ranges ke liye ek replica kam | Sloppy quorum + hinted handoff, QUORUM still met |
| Node down permanently (disk dead) | Replication factor ek kam, risk badha | Replace node, streaming from other replicas (vnodes = parallel), alert jab tak RF restore na ho |
| Whole AZ down | Har key ki ek copy gayi | AZ-aware placement: har key ki 2 copies baaki AZs mein, QUORUM chalta hai |
| Hot key (celebrity cart, viral counter) | Ek replica set overload | Client-side cache, key splitting (`key#0..7`), read from any replica with R = 1 for that namespace |
| Large partition / huge value | Compaction aur repair slow, GC pressure | Value size limit (1 MB), wide values ko chunks mein |
| Tombstone pile-up (queue-like usage) | Reads tombstones scan karte karte slow | Anti-pattern docs, tombstone warnings, TTL-based design |
| Network partition | Dono sides writes lete hain (AP) | Conflicts vector clocks / LWW se resolve, merge on heal |
| Coordinator timeout (504) | Client ko pata nahi write hua ya nahi | Idempotent puts (version context), client retry safe |

**Monitoring** ([hld-22](#/topic/hld-22)): per-node p99 read/write latency, pending hints count aur hint replay lag, dropped mutations, pending compactions aur SSTables per read, disk usage (compaction headroom 30%+ rakho), repair last-completed time per range (grace period se pehle!), gossip "down" nodes count, sibling count per key (conflicts ka spike = bug ya partition), read repair rate.

## How to run this in a 45-minute interview

| Minutes | What you do |
|---|---|
| 0–5 | Clarify: value size, consistency vs availability, operations, scale. Bolo "Dynamo-style AP, tunable" |
| 5–9 | Estimates: 100 TB × 3, ~150 nodes storage-bound, write-heavy → LSM |
| 9–13 | API: get/put with context and consistency level; data model with version + tombstone |
| 13–20 | HLD: symmetric nodes, coordinator, preference list, write/read path with W/R |
| 20–38 | Deep dives: consistent hashing + vnodes, N/R/W + sloppy quorum, conflict resolution (LWW vs vector clocks), failure handling (gossip, hints, Merkle), LSM |
| 38–45 | Failures (AZ down, hot keys, tombstones), monitoring, follow-ups |

**L4 (SDE-2) answer**: consistent hashing with vnodes, replication N = 3 across AZs, R + W > N, LWW vs vector clocks ka basic fark, gossip for membership, LSM storage ka write path.

**L5 answer**: sloppy quorum aur kyun R + W > N linearizability nahi deta, hinted handoff vs read repair vs Merkle anti-entropy kab kaun, tombstone resurrection aur grace period, AZ-aware preference lists, ring metadata ke liye consistent store vs gossip, per-namespace conflict strategy, aur 504 ke baad client ka idempotent retry.

**Common follow-ups**

- *"Strong consistency chahiye toh?"* Leader-based design per shard (Raft group per partition, jaise CockroachDB / TiKV) ya per-key Paxos for CAS. Latency aur availability ka cost.
- *"Multi-region kaise?"* Har region mein poora ring, async cross-region replication, `LOCAL_QUORUM` for latency, conflicts LWW / vector clocks se. Ya per-key "home region".
- *"Range scans chahiye?"* Hash partitioning mein nahi. Compound key (partition key + clustering key) jaise Cassandra: partition ke andar sorted, partitions ke beech nahi.
- *"Node add karne pe kitna data move hoga?"* ~1/(nodes+1) of total, vnodes ki wajah se saare nodes se thoda thoda, parallel.
- *"Counters (likes) kaise?"* LWW mein increments lose honge. CRDT G-counter / PN-counter (har node apna counter, sum = value).

## Quick recap

- Dynamo-style KV store: leaderless, AP, eventually consistent, tunable via N/R/W per request.
- Consistent hashing + vnodes: uniform load, minimal movement, failure ka load saikdon nodes pe bantta hai. Preference list = next N distinct physical nodes, alag AZs mein.
- R + W > N normal operation mein read-your-writes deta hai, linearizability nahi (sloppy quorum, partial writes, concurrent writes).
- LWW simple hai par clock skew aur silent lost updates; vector clocks concurrency detect karke siblings dete hain, client merge karta hai; CRDTs auto-merge.
- Gossip + phi accrual se membership aur failure detection, koi SPOF nahi; permanent removal explicit.
- Repair ki teen layers: hinted handoff (short outages), read repair (hot keys), Merkle-tree anti-entropy (sab kuch, background).
- Har node pe LSM: commit log + memtable + SSTables + Bloom filters + compaction; deletes tombstones hain, grace period se pehle repair warna resurrection.
- Node count storage decide karta hai, throughput nahi; failures normal path hain.

::: card
@q Dynamo-style KV store ko CAP aur PACELC mein kahan rakhoge?
@a AP: partition ke dauraan bhi dono sides reads aur writes lete hain, conflicts baad mein resolve. PACELC mein PA/EL: normal time mein bhi latency ke liye consistency chhodta hai, jab tak client QUORUM ya ALL na maange. Consistency per request tunable hai.
:::

::: card
@q Consistent hashing mein virtual nodes kyun chahiye?
@a Ek node = ek point se ranges uneven hote hain, bade machines ko zyada load dena mushkil, aur node girne pe uska poora load ek neighbour pe. Vnodes (har node ke 128–256 tokens) se load barabar, heterogeneous hardware ko zyada tokens, aur failure/bootstrap ki streaming saikdon nodes mein parallel. Cost: zyada metadata.
:::

::: card
@q N = 3, R = 2, W = 2 ka kya matlab hai aur R + W > N kyun?
@a Har key 3 replicas pe; write 2 acks pe success, read 2 replicas ke jawab pe. R + W > N se read aur write sets kam se kam ek replica pe overlap karte hain, toh normal operation mein read latest acknowledged write dekhta hai. Ek node down tak reads aur writes dono chalte hain.
:::

::: card
@q R + W > N hone pe bhi system linearizable kyun nahi hai?
@a Sloppy quorum mein acks preference list ke bahar ke nodes se aa sakte hain, toh overlap toot sakta hai. Partially failed write (client ko error, par ek replica pe likhi gayi) baad mein read repair se phail sakti hai. Concurrent writes mein LWW ek ko chupchaap hata deta hai. Linearizable chahiye toh consensus (Paxos/Raft).
:::

::: card
@q Sloppy quorum aur hinted handoff kya hai?
@a Preference list ka replica down hai toh coordinator ring pe agle healthy node pe write rakhta hai, ek hint ke saath ki ye actually kiska hai. Owner wapas aaya toh hint replay hoke delete. Isse writes node failures ke dauraan bhi chalti hain ("always writable"), consistency thodi kamzor.
:::

::: card
@q Last-write-wins ki problems kya hain?
@a Do concurrent writes mein ek chupchaap gayab (dono ko success bola gaya tha). Clock skew se purani write nayi ko hara sakti hai. Theek tab hai jab poori value replace hoti hai aur loss chalta hai (sessions, latest sensor reading). Cart ya counters ke liye galat.
:::

::: card
@q Vector clocks concurrent writes ko kaise detect karte hain?
@a Har version ke saath node → counter map. Agar A ke saare counters B ke ≤ hain toh A purana (causal order), drop. Dono mein kuch counters bade hain toh concurrent: dono siblings rakho, client merge karke merged (pairwise max) clock ke saath likhe. Cost: clock size aur application merge logic.
:::

::: card
@q Gossip protocol failure detection kaise karta hai?
@a Har node har second kuch random nodes ko apni membership list (heartbeat counters) bhejta hai, receiver merge karta hai. Kisi ka counter der tak nahi badha toh suspect. O(log N) rounds mein info phailti hai, koi central SPOF nahi. Phi accrual detector fixed timeout ki jagah heartbeat pattern se suspicion level nikalta hai. Permanent removal explicit hota hai.
:::

::: card
@q Merkle tree anti-entropy mein kaise kaam aata hai?
@a Har replica har token range ka hash tree banata hai: leaves = key buckets ke hash, parent = children ke hash ka hash. Do replicas pehle root compare karte hain; same toh done. Alag toh sirf mismatched subtrees mein neeche jaate hain, aur sirf alag leaf buckets ka data exchange. TBs compare karne ki jagah kuch hashes.
:::

::: card
@q Hinted handoff, read repair aur anti-entropy mein kya fark hai?
@a Hinted handoff chhote outages ke dauraan missed writes ko owner wapas aane pe replay karta hai. Read repair read ke waqt stale replica theek karta hai, toh sirf padhi jaane wali keys. Merkle anti-entropy background mein saara data compare karke baaki sab theek karta hai. Teeno alag failure windows cover karte hain.
:::

::: card
@q Tombstones aur deleted data resurrection kya hai?
@a Delete ek tombstone marker write hai. Agar compaction tombstone ko hata de jab ek replica (jo delete ke waqt down tha) abhi bhi purani value rakhta hai, toh repair purani value ko phir sab pe phaila dega. Isliye tombstones grace period (jaise 10 din) tak rakhte hain aur repair us period se zyada frequently chalate hain.
:::

::: card
@q KV store node pe LSM tree kyun, B-tree kyun nahi?
@a Workload write-heavy hai. LSM mein write = commit log append + memtable insert, sab sequential I/O, bahut tez. Versioned data aur tombstones append-only model mein natural hain. Reads ke liye Bloom filters aur compaction. B-tree in-place updates aur random I/O karta hai, read-heavy ke liye behtar.
:::

::: quiz
@q N = 3 ke saath kaunsa setting ek node down hone pe bhi reads aur writes dono chalne deta hai aur normal operation mein latest write padhta hai?
@options
- R = 1, W = 1
- R = 2, W = 2
- R = 3, W = 1
- R = 1, W = 3
@answer 2
@explain R + W = 4 > 3, toh overlap guaranteed, aur 2 ki zaroorat hai toh ek node down chalega. R = 3 ya W = 3 ek node down pe fail. R = W = 1 overlap nahi deta.
:::

::: quiz
@q Vector clocks v3 = {A:2, B:1} aur v4 = {A:2, C:1}. Inka relation kya hai?
@options
- v3 v4 se pehle ka hai
- v4 v3 se pehle ka hai
- Concurrent hain, dono siblings ke roop mein rakhne honge
- Equal hain
@answer 3
@explain v3 mein B bada hai, v4 mein C bada hai. Koi bhi doosre ka descendant nahi, toh concurrent. Client merge karke {A:3, B:1, C:1} jaise merged clock ke saath likhega.
:::

::: quiz
@q Physical node down hone pe vnodes ka sabse bada fayda kya hai?
@options
- Data kabhi move nahi hota
- Uska load aur recovery streaming saikdon nodes mein bant jaati hai, ek neighbour pe nahi
- Replication factor badh jaata hai
- Gossip ki zaroorat khatam
@answer 2
@explain Node ke 256 tokens ring pe phaile hain, toh har range ka next owner alag node hai. Ek node pe saara load nahi aata aur re-replication parallel hoti hai.
:::

::: quiz
@q Do replicas ke beech 1 TB data mein kuch keys ka fark dhoondhna hai, minimum network ke saath. Kya use karoge?
@options
- Saari keys ek doosre ko bhejo
- Merkle trees: root compare, phir sirf alag subtrees mein neeche
- Bloom filter exchange
- Read repair ka wait karo
@answer 2
@explain Merkle tree same ranges ke liye sirf ek hash exchange se pata chal jaata hai ki sab sync hai, aur fark sirf mismatched leaves tak le jaata hai. Read repair sirf padhi gayi keys theek karta hai.
:::

::: quiz
@q Ek replica delete ke waqt 2 hafte down tha. Wapas aane ke baad deleted key phir se dikhne lagi. Root cause?
@options
- Bloom filter ka false positive
- Tombstone grace period ke baad compaction se hat gaya, aur repair ne down replica ki purani value phaila di
- Vector clock overflow
- Hinted handoff zyada chala
@answer 2
@explain Tombstones grace period tak hi rehte hain. Usse lamba down replica purani value rakhta hai aur tombstone ke bina sab replicas use "missing data" samajh ke repair kar dete hain. Fix: grace period se pehle repair ya node replace.
:::

::: quiz
@q Dynamo-style store mein ek replica 10 minute ke liye down hai. Us dauraan aayi writes ka kya hota hai?
@options
- Reject ho jaati hain
- Sloppy quorum se agle healthy node pe hint ke saath likhi jaati hain, replica wapas aane pe replay
- Client ko khud retry karna padta hai jab tak replica wapas na aaye
- Sirf commit log mein jaati hain
@answer 2
@explain Hinted handoff chhote outages cover karta hai: write available rehti hai, aur hint owner ko baad mein deliver hota hai. Lambe outages ke liye anti-entropy.
:::

::: quiz
@q Shopping cart namespace ke liye kaunsa conflict resolution sabse sahi hai?
@options
- LWW with timestamps
- Vector clocks with siblings (ya OR-set CRDT), taaki concurrent adds lose na hon
- Pehli write jeetti hai
- Conflicts ignore karo
@answer 2
@explain LWW concurrent "add to cart" mein ek item chupchaap hata dega. Vector clocks concurrency detect karke dono versions dete hain aur client union karta hai; OR-set CRDT ye merge automatically karta hai.
:::
