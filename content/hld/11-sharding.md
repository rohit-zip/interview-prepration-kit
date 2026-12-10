# Sharding & partitioning

[hld-10](#/topic/hld-10) mein replication ne data ki **copies** banayi: har replica ke paas poora data, taaki reads baant sakein aur ek machine girne pe system chalta rahe. Lekin replication ek problem solve nahi karti: agar **writes** ek primary ki capacity se zyada hain, ya data itna bada hai ki ek machine ki disk aur RAM mein fit hi nahi hota, toh 10 replicas bhi kuch nahi karengi, kyunki har replica ko wahi saare writes aur wahi poora data sambhalna hai. Iska jawab hai data ko **todna**: har machine ke paas data ka sirf ek hissa. Isi ko **sharding** (ya partitioning) kehte hain. Is chapter mein: kab shard karna chahiye (aur kab bilkul nahi), data kaise baantein, shard key kaise chunein, sharding ke baad kya kya toot-ta hai, aur jab 4 shards se 8 pe jaana ho toh live system mein data kaise move karein.

## Pehle sawaal: kya sach mein shard karna hai?

Sharding ek **one-way door** hai. Ek baar data 16 databases mein baant diya, toh wapas laana lagbhag namumkin, aur har naya feature ab "kaunse shard pe?" ke sawaal se guzarta hai. Isliye senior engineers sharding ko **sabse aakhri** option maante hain ([hld-04](#/topic/hld-04) ki evolution story yaad karo).

Shard karne se pehle ye sab try karo:

| Pehle ye | Kya solve karta hai |
|---|---|
| Missing indexes aur slow queries fix karo | Aadhe "DB slow hai" cases yahin khatam |
| Vertical scale (bada box) | Aaj ke bade instances hazaaron QPS aur TBs aaram se sambhalte hain |
| Read replicas ([hld-10](#/topic/hld-10)) | Read-heavy load |
| Cache ([hld-13](#/topic/hld-13)) | Hot reads, repeated queries |
| Archiving / TTL | Purana data (3 saal purane orders) cold storage mein; working set chhota |
| Functional split | Orders, users, catalog alag databases mein; har ek chhota |
| Single-node table partitioning | Badi table ke andar time-based pieces (neeche) |

**Kab sach mein shard karna padta hai** (signals):

- **Write throughput** ek primary se zyada hai. Replicas sirf reads baant-ti hain; har write primary pe hi jaata hai.
- **Data size**: ek node ki disk (aur practical limits: backup kitne ghante leta hai, restore kitna) se bada.
- **Working set RAM mein fit nahi**: hot data buffer pool se bahar, har query disk pe, latency upar.
- **Maintenance pain**: 20 TB ki ek table pe index banana, `VACUUM`, schema migration, backup/restore: sab ghanton/dinon ka kaam. Chhote shards pe ye parallel aur tez.
- **Blast radius**: ek DB gira toh poora product down. Shards ho toh sirf ek hissa.

::: interview
Interview mein "DB ko shard kar denge" pehli line mat bolo. Pehle numbers ([hld-07](#/topic/hld-07)): "Writes ~600K/s hain, ek primary 10–20K/s tak jaata hai, aur data 4 PB/year hai. Toh sharding zaroori hai." Bina numbers ke sharding bolna junior signal hai; numbers ke saath bolna senior.
:::

## Vocabulary: partitioning vs sharding

Naam alag alag jagah alag milte hain, toh pehle clear kar lo:

- **Partitioning** = data ko pieces mein todna. General word.
- **Sharding** = partitioning jahan pieces **alag machines** pe hain. MongoDB, Elasticsearch "shard" bolte hain; Cassandra, Kafka, DynamoDB "partition"; Bigtable "tablet"; HBase "region"; CockroachDB "range"; TiKV "region". Sab ek hi idea.

Do directions:

| | Vertical partitioning | Horizontal partitioning |
|---|---|---|
| Kya todte ho | **Columns** ya tables | **Rows** |
| Example | `users` ki badi `profile_photo` aur `bio` columns alag table mein; ya orders aur catalog alag DBs mein (functional split) | `user_id` 1–1 crore shard A, baaki shard B |
| Fayda | Har table/DB patla, hot columns cache mein | Writes aur data size dono baant jaate hain |
| Limit | Ek table phir bhi ek machine pe | Cross-shard queries, joins, transactions mushkil |

Is chapter mein "sharding" = **horizontal, multi-node**.

### Single-node table partitioning: sharding ka chhota bhai

Sharding se pehle ek sasta step: **ek hi database** ke andar badi table ko partitions mein todna. Postgres ka declarative partitioning (version 10 se):

```sql
CREATE TABLE events (
  event_id   BIGINT,
  user_id    BIGINT,
  created_at TIMESTAMPTZ NOT NULL,
  payload    JSONB
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_11 PARTITION OF events
  FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');
CREATE TABLE events_2026_12 PARTITION OF events
  FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
```

- **Partition pruning**: `WHERE created_at >= '2026-12-01'` sirf December wali partition padhega. Index chhote, scans chhote.
- **Retention free mein**: 13 mahine purana data hatana = `DROP TABLE events_2025_10` (ya `DETACH PARTITION`). Ek second ka kaam, jabki `DELETE FROM events WHERE created_at < ...` crore rows delete karega, WAL bharega, aur table mein bloat chhodega.
- **Maintenance per partition**: vacuum, reindex, backup chhote pieces pe.
- Postgres `RANGE`, `LIST` aur `HASH` partitioning support karta hai; MySQL mein bhi table partitioning hai.

Lekin ye sab **ek machine** pe hai: CPU, disk, write throughput ki limit wahi. Time-series aur logs jaisi tables ke liye ye pehla kadam hai, aur kai baar aakhri bhi.

## Sharding strategies

Asli sawaal: **ek row kaunse shard pe jaayegi?** Iska faisla ek column (ya columns) karta hai: **shard key** (partition key). Chaar main strategies:

### 1. Range-based

Shard key ki **value ranges** shards mein baant do.

```text
shard 1: user_id      1 – 10,000,000
shard 2: user_id 10,000,001 – 20,000,000
shard 3: user_id 20,000,001 – 30,000,000
```

- Range scans bahut achhe: "is user ke December ke orders" ya "A se C tak ke names" ek ya do shards pe.
- Ranges ko data ke hisaab se adjust kar sakte ho (ek range badi ho gayi toh split).
- **Problem: hot spots.** Agar key monotonic hai (auto-increment id, timestamp), toh **saare naye writes aakhri range** pe jaate hain. 10 shards hain, par likh sirf ek raha hai. Time-based range mein "aaj" wala shard hamesha garam, baaki thande.

HBase, Bigtable, CockroachDB, TiDB, Spanner range partitioning use karte hain, isliye unki docs monotonically badhti keys ke against warn karti hain aur hash prefix / "salting" ya hash-sharded indexes jaise workarounds deti hain.

### 2. Hash-based

Key ka **hash** lo aur hash se shard chuno. Simplest form: `shard = hash(key) % N`.

- **Even distribution**: achha hash function sequential ids ko bhi random-jaisa bikher deta hai. Hot range problem khatam.
- **Range queries gayi**: `user_id BETWEEN 100 AND 200` ab har shard pe jaayega, kyunki pados wali keys alag shards pe hain.
- **Resharding ka dard**: `% N` mein N badla toh almost har key ka shard badal jaata hai. 4 se 5 shards: ~80% data move. Iska ilaaj consistent hashing aur logical shards hain (neeche, aur [hld-12](#/topic/hld-12)).

Cassandra, DynamoDB, Redis Cluster, MongoDB (hashed shard key), Kafka (key wale messages) hash partitioning use karte hain.

::: warn
Hash function **stable** hona chahiye: har machine, har language, har restart pe same key ka same hash. Java ka `Object.hashCode()` (identity based) bilkul nahi chalega. `String.hashCode()` spec mein defined hai, par doosri languages mein wahi formula nahi hota aur distribution bhi average hai. Production mein Murmur3, xxHash, CRC32 jaisa well-defined hash lo. Cassandra ka default partitioner Murmur3 hai, Redis Cluster CRC16.
:::

### 3. Directory-based (lookup service)

Ek **lookup table** rakho: `key → shard`. Ya zyada practical: `tenant_id → shard`.

```text
tenant 101 (Flipkart-sized)  → shard 7 (dedicated)
tenant 102                   → shard 2
tenant 103                   → shard 2
```

- **Maximum flexibility**: kisi bhi key ko kisi bhi shard pe bhej sakte ho, ek badi tenant ko apna shard de sakte ho, ek ek tenant ko move kar sakte ho.
- **Costs**: har request pe ek extra lookup (cache karo), lookup service khud **SPOF** aur bottleneck ban sakti hai (replicate + cache), aur ek aur system maintain karna.

Multi-tenant SaaS mein ye bahut common hai: Slack, Notion, Shopify jaise systems ki public engineering posts mein tenant/workspace ko shard pe map karne wali kahaniyan milti hain.

### 4. Geo / tenant-based

Business dimension pe todo: **India ke users Mumbai region ke shards pe, EU ke Frankfurt pe**. Fayde: latency (data user ke paas), **data residency** laws (jaise RBI ka payment data localisation, GDPR), aur blast radius. Problem: regions ka size barabar nahi hota, aur ek user region badle toh uska data move karna.

### Comparison

| Strategy | Distribution | Range queries | Resharding | Kab |
|---|---|---|---|---|
| Range | Skew ho sakta hai, monotonic keys pe hot spot | Achhi | Ranges split/merge, aasaan | Time-series, ordered scans, auto-split wale DBs |
| Hash (`% N`) | Even | Nahi (scatter) | Bahut mehenga | Simple setups jahan N kabhi nahi badlega (rare) |
| Hash + consistent hashing / logical shards | Even | Nahi | Thoda data move | Default choice for key-value style access |
| Directory | Jaisa chaho | Depend karta hai | Bahut flexible | Multi-tenant, uneven tenants, gradual migrations |
| Geo | Region ke size pe | Region ke andar | Region badalna mehenga | Latency, data residency |

### Composite keys: dono duniya ka fayda

Real systems aksar mix karte hain: **pehla part hash, doosra part range**.

- Cassandra: `PRIMARY KEY ((conversation_id), sent_at)`: `conversation_id` partition key (hash se node), `sent_at` clustering key (partition ke andar sorted). "Is conversation ke latest 50 messages" ek partition pe ek sorted range read hai.
- DynamoDB: partition key + sort key, same idea.
- Citus: `tenant_id` pe distribute, aur andar Postgres ke normal indexes/ranges.

Pattern: **"Kis cheez ke andar query hoti hai?" wo hash part, "andar kis order mein padhte hain?" wo range part.**

## Shard key kaise chunein

Shard key sharding ka sabse important (aur sabse mushkil-se-badalne wala) decision hai. Chaar sawaal:

| Sawaal | Kyun |
|---|---|
| **Cardinality** kitni hai? | `country` ke sirf 200 values: 200 se zyada shards bekaar, aur India wala shard monster. `user_id` ke crore values: achha |
| **Distribution** even hai? | Kuch keys ke paas baaki se 1000x data ya traffic toh nahi? |
| **Query locality**: zyada tar queries ek shard pe khatam hoti hain? | Har query agar saare shards pe jaaye toh sharding ka fayda aadha |
| **Growth**: key ka data time ke saath kaise badhega? | Ek tenant aaj chhota, kal giant |

Golden rule: **shard key wahi ho jo sabse frequent queries ke WHERE mein hai.** Access patterns se chuno, data model se nahi ([hld-08](#/topic/hld-08) ka query-first modeling).

### Worked example 1: chat app

Queries: "conversation X ke latest messages", "conversation X mein naya message".

- Shard key `conversation_id`: dono queries **ek shard** pe. Conversation ke saare messages saath, time order mein (clustering key).
- `message_id` pe shard kiya toh ek conversation ke messages saare shards pe bikhar jaate, har chat open = scatter-gather. Bekaar.
- `sender_id` pe kiya toh "is conversation ke messages" phir bikhre hue (do log, do shards).
- Risk: bahut bada group ya ek conversation jo saalon chale, partition bahut bada ho jaata hai. Discord ki public engineering posts ka fix: partition key mein **time bucket** jodo, `(channel_id, bucket)`, jahan bucket = kuch dino ka window. Ek partition ka size bounded rehta hai.

### Worked example 2: e-commerce orders

Queries: (a) "meri orders" (customer app, bahut frequent), (b) "order 98123 ki detail" (support, tracking), (c) "seller S ke aaj ke orders" (seller dashboard).

| Shard key | (a) customer ke orders | (b) order by id | (c) seller ke orders |
|---|---|---|---|
| `customer_id` | Ek shard | Order id se shard pata nahi, scatter (jab tak id mein shard info na ho) | Scatter |
| `order_id` | Scatter | Ek shard | Scatter |
| `seller_id` | Scatter | Scatter | Ek shard |

Koi ek key teeno ko khush nahi karti. Practical design:

- **Primary shard key `customer_id`**, kyunki (a) sabse zyada traffic hai.
- (b) ke liye **order id mein shard id embed** karo (Instagram-style IDs, [hld-17](#/topic/hld-17)): order id se hi shard pata chal jaata hai, lookup nahi.
- (c) ke liye **alag read model**: seller-wise denormalized table/index, `seller_id` pe sharded, events se update (CQRS, [hld-19](#/topic/hld-19)).

Ye "ek primary shard key + doosre access patterns ke liye secondary structures" pattern har bade system mein dikhta hai.

### Worked example 3: multi-tenant SaaS

`tenant_id` natural shard key hai: ek company ka saara data ek shard pe, joins aur transactions tenant ke andar normal SQL. **Big tenant problem**: 99% tenants chhote, ek tenant (bada enterprise customer) baaki sab ke barabar. Fixes:

- Directory-based mapping, aur bade tenant ko **dedicated shard** (ya poora cluster).
- Bahut bade tenant ke andar doosra level: `(tenant_id, user_id)` pe sharding.
- "Noisy neighbour" se bachne ke liye per-tenant rate limits ([hld-20](#/topic/hld-20)).

### Worked example 4: time-series / metrics

Sirf `timestamp` pe range sharding = saare writes "abhi" wale shard pe: classic hot spot. Fix: `(series_id hash, time)`. Writes har series ke hash se bikhar jaate hain, aur ek series ki time range ek partition mein sorted. Purana data time-based partitions/buckets drop karke hatao.

## Hot spots aur celebrity problem

Even hash bhi tab fail hota hai jab **ek hi key** pe traffic pagal ho jaaye: ek celebrity ka profile, flash sale mein ek product, IPL final ka ek live score key. Hash ek key ko hamesha ek shard pe bhejta hai, toh woh shard pighal jaata hai, chahe baaki 99 aaram kar rahe hon.

Fixes:

1. **Reads ke liye**: cache ([hld-13](#/topic/hld-13)), replicas, CDN. Zyada tar hot keys read-hot hoti hain.
2. **Writes ke liye: key splitting / write sharding.** Hot key `likes:post_42` ko 10 sub-keys mein todo: `likes:post_42#0` … `likes:post_42#9`. Har write random suffix pe jaata hai, toh 10 shards pe bikhar jaata hai. Read pe **saare 10 padho aur jodo** (fan-in).

```text
write: likes:post_42#<random 0-9>  += 1      -> spreads over up to 10 shards
read:  sum(likes:post_42#0 .. #9)             -> 10 reads instead of 1
```

Trade-off: reads 10x mehenge, toh sirf **known hot keys** pe lagao (saari keys pe nahi). Hot key detect karne ke liye per-key traffic metrics, aur kuch systems (DynamoDB adaptive capacity, kuch caches) hot partitions ko khud handle karne ki koshish karte hain. Counters ke liye ek aur option: memory mein batch karo, har second ek baar DB pe likho.

::: tip
Interview mein celebrity problem ka 2-line jawab: "Read-hot key ke liye cache aur replicas. Write-hot key ke liye key ko N suffixes mein split karta hoon taaki writes N shards pe bikhrein, aur read pe N values jodta hoon. Ye sirf detected hot keys ke liye, warna har read N guna mehenga."
:::

## Sharding ke baad kya kya toot-ta hai

Ek database mein jo cheezein free thi, ab mehnat maangti hain. Yahi woh "costs" hain jo sharding ko one-way door banate hain.

### 1. Cross-shard queries: scatter-gather

Jo query shard key pe filter nahi karti, wo **saare shards** pe jaati hai, phir results merge hote hain.

```mermaid
flowchart LR
    Q["Query: orders where status = PENDING"] --> R[Router]
    R --> S1[Shard 1]
    R --> S2[Shard 2]
    R --> S3[Shard 3]
    R --> S4[Shard 4]
    S1 --> M[Merge, sort, limit]
    S2 --> M
    S3 --> M
    S4 --> M
```

- **Latency = sabse slow shard.** 64 shards mein se ek ka p99 kharab, toh poori query ka p99 kharab ([hld-04](#/topic/hld-04) ka tail latency at scale).
- **Load N guna**: har scatter query har shard pe kaam karwati hai. Shards badhaoge toh ye queries **saste nahi**, mehengi hoti jaati hain.
- Isliye design rule: **hot path ki queries single-shard honi chahiye.** Scatter-gather sirf rare, admin, ya analytics queries ke liye. Analytics ke liye waise bhi data warehouse mein copy (CDC se) behtar.

### 2. Joins

`orders JOIN customers` tab tak normal hai jab dono ek shard pe hon. Teen tareeke:

- **Co-location**: related tables ko **same shard key** pe shard karo. `customers`, `orders`, `order_items` teeno `customer_id` pe: ek customer ka sab kuch ek shard pe, joins local. Citus isko explicitly "co-located tables" kehta hai.
- **Reference / broadcast tables**: chhoti, kam badalne wali tables (countries, currencies, categories) ki **poori copy har shard pe**. Citus mein "reference tables", Vitess mein reference tables. Join local ho jaata hai.
- **Denormalize**: order row mein customer ka naam aur city copy kar do. Reads tez, updates ki zimmedari tumhari.

Aur application-level join (do queries, memory mein jodo) last resort.

### 3. Secondary indexes

Orders `customer_id` pe sharded hain. Ab "status = PENDING" ya "phone = X wala user" kaise dhoondhein? Do designs:

| | Local index (document-partitioned) | Global index (term-partitioned) |
|---|---|---|
| Kya hai | Har shard apne data ka index rakhta hai | Index khud alag se sharded hai, index ki key pe (`status`, `phone`) |
| Write | Sasta: sirf ek shard update | Mehenga: data shard + kisi doosre shard pe index entry; aksar **async** |
| Read | Scatter-gather: har shard ka index poochho | Ek index shard se pata, phir seedha data shard |
| Consistency | Data ke saath turant | Async ho toh thoda stale (eventual) |
| Examples | MongoDB, Elasticsearch, Cassandra secondary indexes; DynamoDB LSI | DynamoDB GSI (eventually consistent), app-maintained lookup tables |

Practical pattern: important lookups ke liye **apni lookup table** banao jo usi lookup key pe sharded ho: `user_by_phone(phone → user_id)`. Write pe do jagah likho (ya CDC/outbox se async, [hld-19](#/topic/hld-19)).

### 4. Unique constraints

`users` `user_id` pe sharded hai. "Email unique hona chahiye" ab ek DB ka `UNIQUE` index nahi kar sakta, kyunki do alag shards pe same email aa sakti hai. Fix: **email pe sharded ek uniqueness table** (`email → user_id`), us pe insert-if-not-exists (conditional write) pehle karo, phir user banao. Ya uniqueness ek central service / strongly consistent store se.

### 5. Aggregations aur pagination

- **Aggregation**: har shard pe partial aggregate, phir combine. `SUM` = shards ke SUM ka SUM, `COUNT` same. Lekin **`AVG` ka average galat hai**: shard pe (SUM, COUNT) lo, aakhir mein `ΣSUM / ΣCOUNT`. `COUNT(DISTINCT)` mehenga hai; approximate chalega toh HyperLogLog ([hld-23](#/topic/hld-23)) sketches merge ho jaate hain.
- **Top-N / pagination**: "latest 20 orders across sab" = har shard se top 20, merge, phir top 20. Page 50 (`OFFSET 1000`) = har shard se 1020 rows! Deep pagination sharded systems mein aur bhi mehenga, isliye cursor pagination ([hld-02](#/topic/hld-02)).

### 6. Transactions

Ek shard ke andar normal ACID. **Do shards ke beech** (paise ek user se doosre user ko, dono alag shards pe) atomic commit ke liye 2PC ya Saga chahiye ([hld-16](#/topic/hld-16)), dono mehenge aur complex. Best: aisi shard key chuno ki zyada tar transactions **single-shard** rahein. Jo bachein, unke liye Saga + idempotency ([hld-17](#/topic/hld-17)). Distributed SQL (Spanner, CockroachDB) ye andar karte hain, latency ki keemat pe ([hld-08](#/topic/hld-08)).

### 7. Auto-increment IDs

Har shard ka apna `AUTO_INCREMENT` = shard 1 pe bhi id 5, shard 2 pe bhi id 5. Global unique IDs ke liye Snowflake-style IDs, UUIDv7, ya ID mein shard number embed karna. Detail [hld-17](#/topic/hld-17) mein.

::: interview
Interviewer ka favourite follow-up: "Aapne `user_id` pe shard kiya. Ab admin panel mein 'last 1 hour ke saare failed payments' kaise dikhaoge?" Jawab: "Ye query shard key pe nahi hai, toh scatter-gather hoga. Rare admin query hai toh chalega, par hot path pe nahi daalunga. Better: payment events CDC se ek analytics store / search index mein jaate hain, admin wahan se query kare."
:::

## Rebalancing: shards badhane ka asli dard

Data badhta hai, ek din 4 shards kam padte hain. Naya shard jodna = kuch data ko purane shards se naye pe **move** karna, aur woh bhi live traffic ke beech.

### Kyun `hash % N` sabse bura hai

`hash % 4` se `hash % 5` pe jaao toh key tabhi apni jagah rehti hai jab `h % 4 == h % 5`, jo lagbhag 1/5 keys ke liye sach hai. Matlab **~80% data move**. Poora cluster ghanton/dinon tak data copy karega, network aur disk bhare rahenge.

### Fix 1: bahut saare logical shards, pehle din se

Trick: keys ko seedha machines pe mat bhejo. Pehle ek **fixed, bada number** of logical shards (jaise 1024) chuno, jo **kabhi nahi badlega**. Key → logical shard (hash se). Logical shard → physical node (ek chhoti lookup table se).

```text
key ──hash──▶ logical shard (0..1023, fixed forever) ──lookup──▶ physical node (db1..db5)
```

Naya node aaya toh sirf **kuch logical shards** ka mapping badlo aur unka data move karo. Keys ka logical shard kabhi nahi badalta. 4 se 5 nodes pe ~20% data move hota hai, 80% nahi.

```java
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.CRC32;

// Key -> logical shard (fixed forever) -> physical node (a small lookup table).
class ShardRouter {
    static final int LOGICAL_SHARDS = 1024;          // chosen once, never changes

    private final String[] shardToNode = new String[LOGICAL_SHARDS];

    ShardRouter(List<String> nodes) {
        for (int s = 0; s < LOGICAL_SHARDS; s++) {
            shardToNode[s] = nodes.get(s % nodes.size());   // initial round-robin placement
        }
    }

    static int logicalShard(String key) {
        CRC32 crc = new CRC32();                     // stable across JVMs and languages
        crc.update(key.getBytes(StandardCharsets.UTF_8));
        return (int) (crc.getValue() % LOGICAL_SHARDS);
    }

    String nodeFor(String key) {
        return shardToNode[logicalShard(key)];
    }

    // Adding a node = reassigning some logical shards. Only those shards' data moves.
    void addNode(String newNode, int totalNodesAfter) {
        int target = LOGICAL_SHARDS / totalNodesAfter;   // fair share for the new node
        Map<String, Integer> load = new HashMap<>();
        for (String n : shardToNode) load.merge(n, 1, Integer::sum);
        int moved = 0;
        for (int s = 0; s < LOGICAL_SHARDS && moved < target; s++) {
            String owner = shardToNode[s];
            if (load.get(owner) > target) {              // take shards only from overloaded nodes
                load.merge(owner, -1, Integer::sum);
                shardToNode[s] = newNode;
                moved++;
            }
        }
    }

    public static void main(String[] args) {
        List<String> keys = new ArrayList<>();
        for (int i = 0; i < 100_000; i++) keys.add("user:" + i);

        // Naive: node = hash(key) % N. Going from 4 to 5 nodes.
        int naiveMoved = 0;
        for (String k : keys) {
            int h = logicalShard(k);                     // reuse the same hash for a fair comparison
            if (h % 4 != h % 5) naiveMoved++;
        }

        // Logical shards: move ~1/5 of the shards to the new node.
        ShardRouter router = new ShardRouter(List.of("db1", "db2", "db3", "db4"));
        Map<String, String> before = new HashMap<>();
        for (String k : keys) before.put(k, router.nodeFor(k));
        router.addNode("db5", 5);
        int logicalMoved = 0;
        for (String k : keys) if (!before.get(k).equals(router.nodeFor(k))) logicalMoved++;

        System.out.printf("mod-N moved: %.1f%%%n", 100.0 * naiveMoved / keys.size());
        System.out.printf("logical shards moved: %.1f%%%n", 100.0 * logicalMoved / keys.size());
        // Output on 100,000 keys: mod-N moved: 79.7%   logical shards moved: 19.9%
    }
}
```

Do baatein code mein dekho: (1) `LOGICAL_SHARDS` constant hai, nodes ki ginti nahi; (2) `addNode` sirf ek array ki kuch entries badalta hai, aur bas wahi logical shards copy karne padenge. Ek logical shard poori unit mein move hota hai: copy karo, verify karo, mapping flip karo.

Ye idea bahut jagah hai:

- **Instagram** ne 2012 ki ek engineering post mein bataya tha ki unhone hazaaron **logical shards** (Postgres schemas) banaye jo kuch physical servers pe map the; server badhane pe schemas move hote the, keys ka shard kabhi nahi badla.
- **Redis Cluster**: hamesha **16,384 hash slots** (`CRC16(key) % 16384`). Nodes ke paas slots ke ranges hain; node jodne pe kuch slots move hote hain. `{user:42}:cart` jaise **hash tags** se related keys ek slot pe co-locate hoti hain.
- **Kafka**: topic ke partitions fixed hain. Partitions **badhaye** ja sakte hain par `hash(key) % partitions` badal jaata hai, toh ek key ke naye messages naye partition pe jaane lagte hain aur per-key ordering us transition pe toot sakti hai. Isliye partitions pehle se thode zyada rakho ([hld-18](#/topic/hld-18)).
- **Elasticsearch**: index ke primary shards ki ginti index banate waqt fix hoti hai. Badalni ho toh split/shrink APIs (sirf kuch multiples mein) ya reindex.

Kitne logical shards? Itne ki agle kai saal ke max nodes se kaafi zyada hon (har node pe kai logical shards), par itne bhi nahi ki har ek pe overhead (connections, metadata) bhaari pade. Hazaar-do hazaar common range hai.

### Fix 2: consistent hashing

Logical shards ka ek aur roop: hash space ko ek **ring** maano, nodes ring pe points hain, key apne aage wale node pe jaati hai. Node jodne pe sirf pados ki keys move hoti hain (~1/N). Virtual nodes se distribution even. Cassandra aur DynamoDB ki family isi pe chali. Poori kahani [hld-12](#/topic/hld-12) mein; abhi bas itna yaad rakho ki dono techniques ka goal same hai: **node badalne pe sirf thoda data move ho.**

### Fix 3: dynamic range splitting

Range-partitioned systems (HBase, Bigtable, CockroachDB, TiDB, Spanner) mein partitions ki ginti fixed nahi hoti: range ek size threshold cross kare (ya bahut garam ho jaaye) toh **automatically split** ho jaati hai, aur chhoti ranges merge. Ek balancer ranges ko nodes pe ghumaata rehta hai. Fayda: data ke saath partitions khud badhte hain, pehle se ginti nahi chunni. Dhyan: ek khaali naya table shuru mein **ek hi range** hai, toh shuru ka saara load ek node pe, jab tak splits na hon. Kuch systems "pre-splitting" ka option dete hain.

MongoDB ranged sharding mein bhi data **chunks** (key ranges) mein hota hai jinhe balancer shards ke beech move karta hai, aur naye versions mein `reshardCollection` se shard key online badli ja sakti hai (bhaari operation hai, version docs dekho).

### Online migration recipe: live system mein reshard

Maan lo tum app-level sharded MySQL pe ho aur 4 shards ko 8 mein todna hai (ya shard key hi badalni hai). Downtime nahi chahiye. Standard recipe:

```mermaid
flowchart TB
    A["1. Naye shards ready karo"] --> B["2. Backfill: snapshot copy + CDC se lagatar sync"]
    B --> C["3. Verify: row counts, checksums, shadow reads"]
    C --> D["4. Reads naye shards pe: pehle 1%, phir 100%"]
    D --> E["5. Writes cut over: chhota write pause ya routing flip"]
    E --> F["6. Purane shards se reads band, kuch din baad cleanup"]
```

1. **Prepare**: naye shards aur nayi routing table (abhi inactive).
2. **Backfill + sync**: purane data ka snapshot copy, aur saath mein **CDC** (binlog / WAL stream, jaise Debezium) se live changes lagatar naye shards pe apply. Alternative: application **dual writes** (dono jagah likho), par partial failures pe dono jagah ka data alag ho sakta hai, toh CDC usually safer hai.
3. **Verify**: counts, per-range checksums, aur **shadow reads** (purane se jawab do, naye se bhi padho aur compare karo, mismatch log karo).
4. **Reads cut over**, dheere dheere: feature flag se 1% → 10% → 100%. Kuch gadbad toh wapas.
5. **Writes cut over**: CDC lag zero hone ka wait, ek chhota write freeze (seconds), routing flip, writes naye shards pe. Kuch log is waqt reverse CDC (naye se purane) bhi chalate hain taaki rollback possible rahe.
6. **Cleanup**: purane shards read-only, monitoring, phir hatao.

Vitess ke resharding workflows (VReplication) andar se yahi steps automate karte hain.

::: warn
Resharding ka sabse bada risk **cut-over ke beech ki writes** hai: koi write purane shard pe gaya jab routing naye pe flip ho chuka tha, aur woh kho gaya. Isliye cut-over pe chhota write pause, idempotent writes, aur reconciliation job (dono taraf compare) rakhte hain. "Zero downtime" ka matlab aksar "kuch seconds ka write pause" hota hai; interview mein ye honestly bolo.
:::

## Request routing: request sahi shard tak kaise jaaye?

Client ko kaise pata ki `user_id = 42` kaunse node pe hai? Teen approaches:

```mermaid
flowchart LR
    subgraph A ["1. Smart client"]
        C1[Client with shard map] --> N1[Node 2]
    end
    subgraph B ["2. Routing tier"]
        C2[Client] --> P[Proxy / router] --> N2[Node 2]
    end
    subgraph C ["3. Any node forwards"]
        C3[Client] --> N3[Any node] --> N4[Node 2]
    end
```

| Approach | Kaise | Examples | Trade-off |
|---|---|---|---|
| Smart client | Client library ke paas shard map hai, seedha sahi node pe jaata hai | Redis Cluster clients (slot map cache, `MOVED` redirect pe update), Cassandra drivers (token-aware routing), app-level sharding library | Ek hop kam; par har language ke client mein logic, map update karna |
| Routing tier / proxy | Ek alag stateless layer route karti hai | Vitess **VTGate**, MongoDB **mongos**, Citus coordinator, ProxySQL | App simple; ek extra hop, proxy ko scale aur HA karna |
| Any node forwards | Client kisi bhi node se baat kare, node khud sahi node tak bhej de | Cassandra (har node coordinator ban sakta hai), Elasticsearch | Simple client; ek extra internal hop |

**Routing metadata** (kaunsa logical shard / range kis node pe) kahin consistent jagah rehni chahiye: **ZooKeeper**, **etcd** jaisi coordination service (Vitess ka topology service, HBase purane din se ZooKeeper), ya system ka apna Raft-based metadata (Kafka 4.0 se ZooKeeper hata ke KRaft; CockroachDB apni meta ranges). Routers ye map cache karte hain aur change pe update. Coordination services aur consensus [hld-15](#/topic/hld-15) mein.

## Real systems ek nazar mein

| System | Sharding ka tareeka |
|---|---|
| **Vitess** | MySQL ke upar sharding layer; YouTube mein bana, ab CNCF project. VTGate routing, "vindexes" se key → shard, online resharding |
| **Citus** | Postgres extension; distribution column pe tables shard, co-located tables, reference tables, coordinator query plan karta hai |
| **MongoDB** | Sharded cluster: `mongos` routers, config servers, shards; ranged ya hashed shard key, chunks ka balancer |
| **Cassandra / ScyllaDB** | Partition key ka Murmur3 hash, token ring + vnodes, koi bhi node coordinator |
| **DynamoDB** | Managed: partition key hash, partitions khud split, adaptive capacity hot keys ke liye |
| **Redis Cluster** | 16,384 hash slots, smart clients, hash tags se co-location |
| **CockroachDB / Spanner / TiDB** | Key ranges automatic split/merge, har range Raft/Paxos se replicate, distributed SQL ([hld-08](#/topic/hld-08)) |
| **Kafka** | Topic partitions, key ka hash → partition, partition = ordering ki unit |
| **Elasticsearch** | Index ke primary shards (count fixed at creation) + replica shards |

## Interview angle

Design mein sharding aaye toh ye order follow karo:

1. **Kyun**: numbers se dikhao ki ek primary kyun kaafi nahi (writes/s, TBs).
2. **Shard key + kyun**: "Messages `conversation_id` pe, kyunki chat open aur send dono ek conversation ke andar hain. Clustering key `message_id` (time-ordered) taaki latest N ek sorted read ho."
3. **Strategy**: hash (even) ya range (scans), aur logical shards / consistent hashing taaki baad mein node jodna sasta ho.
4. **Kya scatter-gather banega** aur usse kaise handle karoge: "User search by name hot path nahi hai; uske liye search index."
5. **Hot keys**: "Bada group / celebrity ho toh time-bucketing ya key splitting."
6. **Resharding plan**: "Logical shards se shuru, CDC se backfill, shadow reads, phir cut over."

::: interview
Common follow-ups aur ek-line jawab:
- "Ek shard full ho gaya?" → uske logical shards (ya range) split karke naye node pe move, CDC se sync.
- "Cross-shard transaction?" → shard key aisi chuni ki zyada tar single-shard; baaki Saga + idempotency.
- "Shard key galat nikli?" → naye key ke saath naya cluster, CDC se dual-run, verify, cut over. Mehenga hai, isliye key soch ke chunte hain.
- "Global unique email?" → email pe sharded uniqueness table, conditional insert pehle.
:::

::: interview
Ye bolna senior signal deta hai: "Main pehle din se 1024 logical shards rakhunga, bhale hi physical sirf 4 DBs hon. Isse resharding ek mapping change + kuch shards ka copy ban jaata hai, poore data ka reshuffle nahi."
:::

## Quick recap

- Sharding = rows ko alag machines pe baantna, taaki writes aur data size scale hon. Replication copies banata hai, sharding data todta hai; real systems dono karte hain.
- Pehle indexes, vertical scale, replicas, cache, archiving, functional split, single-node partitioning. Sharding one-way door hai.
- Strategies: range (scans achhe, monotonic keys pe hot spot), hash (even, range scans gaye), directory (flexible, extra lookup), geo/tenant (latency, residency). Composite key: hash part + range part.
- Shard key = sabse frequent queries ka WHERE. Cardinality, even distribution, locality, growth check karo.
- Hot key: reads ke liye cache/replicas, writes ke liye key ko suffixes mein split + read fan-in.
- Sharding ke baad: scatter-gather (latency = slowest shard), joins (co-locate, reference tables, denormalize), secondary indexes (local = scatter read, global = mehenga write), uniqueness tables, partial aggregates (AVG = ΣSUM/ΣCOUNT), cross-shard transactions (Saga/2PC), global IDs.
- `hash % N` badalne pe ~80% data move. Logical shards (fixed, bahut saare) ya consistent hashing se ~1/N. Range systems khud split karte hain.
- Live resharding: backfill + CDC, verify (checksums, shadow reads), reads cut over, chhote pause ke saath writes cut over, cleanup.
- Routing: smart client, routing tier (VTGate, mongos), ya any-node forwarding; metadata ZooKeeper/etcd/Raft mein.

::: card
@q Replication aur sharding mein kya farak hai? Kab kya?
@a Replication data ki poori copies banata hai: reads scale hote hain, availability badhti hai, lekin har replica ko saare writes aur poora data sambhalna padta hai. Sharding data ko todta hai: har node pe sirf ek hissa, toh writes aur storage dono scale hote hain. Read-heavy ya HA ke liye replication; writes ya data size ek machine se bahar ho toh sharding. Production mein har shard khud replicated hota hai.
:::

::: card
@q Shard karne se pehle kya kya try karna chahiye?
@a Slow queries aur indexes fix, vertical scaling, read replicas, cache, purana data archive/TTL, functional split (orders, users, catalog alag DBs), aur single-node table partitioning (time-based partitions, pruning, DROP se retention). Sharding tab jab writes/s ek primary se zyada hon, data ek node se bada ho, working set RAM mein na aaye, ya maintenance (backup, vacuum, migrations) asambhav ho jaaye.
:::

::: card
@q Range aur hash sharding ke trade-offs batao.
@a Range: pados ki keys saath, toh range scans aur ordered reads achhe, ranges split/merge aasaan; lekin skew aur monotonic keys (timestamp, auto-increment) pe saare writes aakhri range pe (hot spot). Hash: keys evenly bikharti hain, hot range nahi; lekin range queries har shard pe jaati hain, aur `% N` ke saath N badalna ~saara data move karta hai (consistent hashing / logical shards se fix).
:::

::: card
@q Directory-based sharding kya hai aur kab use karoge?
@a Ek lookup service/table jo key (ya tenant) ko shard se map karti hai. Bahut flexible: bade tenant ko dedicated shard, ek tenant ko move karna, uneven data handle karna. Cost: har request pe lookup (cache karo), lookup service khud SPOF/bottleneck (replicate karo), extra system. Multi-tenant SaaS mein common.
:::

::: card
@q Achhi shard key kaise chunoge?
@a Chaar checks: high cardinality (bahut saari distinct values), even distribution (data aur traffic dono), query locality (sabse frequent queries ek shard pe khatam hon, yaani key unke WHERE mein ho), aur growth (koi key time ke saath giant na bane). Access patterns se chuno. Baaki patterns ke liye secondary structures: shard id embedded IDs, lookup tables, alag read models.
:::

::: card
@q E-commerce orders ko kis key pe shard karoge?
@a Sabse frequent query "meri orders" hai, toh `customer_id`; customers, orders, order_items co-located, joins local. Order id se lookup ke liye order id mein shard id embed (ya lookup table), aur seller dashboard ke liye `seller_id` pe sharded alag read model, events/CDC se update. Koi ek key saare patterns ko single-shard nahi bana sakti.
:::

::: card
@q Hot key / celebrity problem kaise handle karoge?
@a Hash ek key ko hamesha ek shard pe bhejta hai, toh viral key us shard ko pighla deti hai. Read-hot: cache, replicas, CDN. Write-hot: key splitting, jaise `likes:42#0..#9`; write random suffix pe (10 shards pe bikhre), read pe saare 10 jodo. Ye sirf detected hot keys ke liye, warna har read 10x mehenga. Counters ke liye in-memory batching bhi.
:::

::: card
@q Scatter-gather query kya hai aur problem kya hai?
@a Jo query shard key pe filter nahi karti, router use saare shards pe bhejta hai aur results merge karta hai. Latency sabse slow shard jitni (tail latency amplification), aur load har shard pe, toh shards badhane se ye queries mehengi hoti hain. Hot path ki queries single-shard design karo; rare/admin/analytics ke liye scatter-gather ya alag analytics store.
:::

::: card
@q Sharded database mein joins kaise karoge?
@a (1) Co-location: related tables same shard key pe (customer, orders, items sab `customer_id` pe), joins local. (2) Reference tables: chhoti, rarely-changing tables (countries, categories) ki copy har shard pe. (3) Denormalization: zaroori fields copy karo. (4) Last resort: application-level join, do queries memory mein jodo.
:::

::: card
@q Local aur global secondary index mein kya farak hai?
@a Local (document-partitioned): har shard apne data ka index rakhta hai; write sasta aur consistent, lekin index pe read har shard pe jaata hai (scatter). Global (term-partitioned): index khud index key pe sharded; read ek index shard se seedha, lekin write do jagah aur aksar async, toh thoda stale. MongoDB/Elasticsearch/Cassandra local; DynamoDB GSI global (eventually consistent).
:::

::: card
@q Sharded DB mein email unique kaise rakhoge?
@a Users `user_id` pe sharded hain, toh ek DB ka UNIQUE index kaafi nahi. Email pe sharded ek uniqueness/lookup table (`email → user_id`) banao. Signup pe pehle us table mein conditional insert (exists toh fail), phir user row. Failure pe cleanup ya idempotent retry. Ye table "user by email" lookup ka global index bhi ban jaati hai.
:::

::: card
@q Sharded data pe AVG aur pagination kaise karte hain?
@a Har shard pe partial aggregate, phir combine. SUM aur COUNT seedhe jud jaate hain, lekin AVG ka average galat hai: har shard se (SUM, COUNT) lo, final = ΣSUM / ΣCOUNT. Top-N: har shard se top N, merge, phir top N. Deep offset (page 50) har shard se offset + limit rows maangta hai, isliye cursor pagination use karo. COUNT DISTINCT ke liye mergeable HyperLogLog sketches.
:::

::: card
@q `hash % N` se resharding itni mehengi kyun hai?
@a Key ka shard `hash % N` pe depend karta hai; N badla toh key wahin rehti hai sirf jab `h % N == h % (N+1)`, jo ~1/(N+1) keys ke liye sach hai. 4 se 5 shards pe ~80% keys ka shard badal jaata hai, matlab lagbhag poora data move. Fix: fixed logical shards (key → logical shard kabhi nahi badalta, sirf logical → physical mapping) ya consistent hashing; dono mein ~1/N data move hota hai.
:::

::: card
@q Logical shards ka idea kya hai? Examples do.
@a Pehle din se ek bada fixed number of logical shards (jaise 1024) chuno: key → logical shard (hash), logical shard → physical node (lookup table). Node jodne pe sirf kuch logical shards ka mapping badlo aur unka data copy karo; keys ka logical shard kabhi nahi badalta. Examples: Instagram ke Postgres schemas wale logical shards, Redis Cluster ke 16,384 hash slots, Kafka partitions, Elasticsearch primary shards.
:::

::: card
@q Live system ko zero-ish downtime ke saath reshard kaise karoge?
@a Naye shards ready → snapshot backfill + CDC se lagatar sync (dual writes ka alternative) → verify (counts, checksums, shadow reads) → reads dheere dheere naye shards pe (1% se 100%) → CDC lag zero, chhota write pause, routing flip, writes naye pe (rollback ke liye reverse CDC optional) → purane shards read-only, phir cleanup. Cut-over ke beech ki writes sabse bada risk hai.
:::

::: card
@q Dynamic range splitting kya hai?
@a Range-partitioned systems (HBase, Bigtable, CockroachDB, TiDB, Spanner) mein range size ya load threshold cross kare toh automatically do mein split hoti hai, chhoti ranges merge hoti hain, aur balancer unhe nodes pe ghumaata hai. Partitions ki ginti pehle se nahi chunni padti. Dhyan: naya table shuru mein ek range hai (sab load ek node pe) aur monotonic keys aakhri range ko garam rakhti hain; pre-splitting ya hash prefix madad karte hain.
:::

::: card
@q Request sahi shard tak kaise route hoti hai?
@a Teen tareeke: (1) Smart client: library ke paas shard map (Redis Cluster slot map + MOVED redirects, Cassandra token-aware drivers), ek hop kam. (2) Routing tier: stateless proxy (Vitess VTGate, mongos, Citus coordinator), app simple par extra hop. (3) Any node: client kisi bhi node pe, node forward kare (Cassandra coordinator). Mapping metadata ZooKeeper / etcd / Raft-based store mein, routers cache karte hain.
:::

::: card
@q Single-node table partitioning aur sharding mein kya farak hai?
@a Table partitioning (jaise Postgres `PARTITION BY RANGE (created_at)`) ek hi database ke andar badi table ko pieces mein todta hai: partition pruning se queries tez, `DROP PARTITION` se instant retention, maintenance per piece. Lekin CPU, disk aur write capacity ek hi machine ki. Sharding pieces ko alag machines pe rakhta hai, toh capacity badhti hai, lekin cross-shard queries, joins aur transactions ki complexity aati hai.
:::

::: card
@q Chat app ke messages kaise shard karoge?
@a Partition key `conversation_id` (hash), clustering key time-ordered `message_id`, kyunki "conversation kholo" aur "message bhejo" dono ek conversation ke andar hain: single-partition sorted reads/writes. Bade/purane conversations ke liye partition key mein time bucket: `(conversation_id, bucket)`, taaki partition size bounded rahe. `message_id` ya `sender_id` pe shard karna har chat open ko scatter-gather bana deta.
:::

::: quiz
@q Ek Postgres primary pe writes uski capacity se 5 guna ho gaye hain. Kaunsa step sach mein madad karega?
@options
- 5 read replicas jodna
- Redis cache lagana
- Data ko shards mein todna, taaki writes kai primaries mein bantein
- Connection pool badhana
@answer 3
@explain Replicas aur cache sirf reads ko offload karte hain; har write phir bhi usi primary pe jaata hai. Write throughput badhane ke liye writes ko kai primaries (shards) mein baantna padta hai.
:::

::: quiz
@q Orders table `created_at` timestamp pe range-sharded hai. Sabse badi problem kya hogi?
@options
- Range queries slow ho jaayengi
- Saare naye inserts aakhri (current time wale) shard pe jaayenge
- Data har shard pe duplicate ho jaayega
- Joins impossible ho jaayenge
@answer 2
@explain Monotonic key pe range partitioning mein har naya row sabse naye range mein girta hai, toh ek shard garam aur baaki thande. Fix: hash prefix ya `(series/customer hash, time)` jaisa composite key.
:::

::: quiz
@q `shard = hash(key) % 4` se `% 5` pe gaye. Lagbhag kitna data move hoga?
@options
- ~20%
- ~25%
- ~50%
- ~80%
@answer 4
@explain Key tabhi apne shard pe rehti hai jab `h % 4 == h % 5`, jo ~1/5 keys ke liye sach hai. Baaki ~80% move. Logical shards ya consistent hashing ke saath sirf ~20% (naye node ka hissa) move hota hai.
:::

::: quiz
@q Users `user_id` pe sharded hain (64 shards). "Phone number se user dhoondho" query ka kya hoga, agar koi extra structure nahi hai?
@options
- Ek shard pe chalegi
- Saare 64 shards pe scatter-gather
- Error, sharded DB mein WHERE allowed nahi
- Sirf primary shard pe chalegi
@answer 2
@explain Query shard key pe filter nahi karti, toh router ko har shard se poochhna padega. Hot path ho toh `phone → user_id` lookup table banao jo phone pe sharded ho (global index).
:::

::: quiz
@q Shard A pe AVG(price) = 100 (10 rows), Shard B pe AVG(price) = 200 (90 rows). Poore data ka sahi average?
@options
- 150
- 190
- 300
- 100
@answer 2
@explain Averages ka average galat hai. Sahi: (100 × 10 + 200 × 90) / 100 = 19,000 / 100 = 190. Isliye shards se (SUM, COUNT) lo aur aakhir mein ΣSUM / ΣCOUNT.
:::

::: quiz
@q Ek viral post ke like counter pe writes ek shard ko overload kar rahe hain. Best targeted fix?
@options
- Saari keys ko 10 suffixes mein split karna
- Sirf us hot key ko N sub-keys mein split karna, writes random sub-key pe, read pe sab jodna
- Read replicas jodna
- Shard key ko timestamp kar dena
@answer 2
@explain Write-hot key ke liye key splitting writes ko N shards pe bikherta hai. Sirf hot keys pe lagao, kyunki har read ab N reads hai. Replicas writes mein madad nahi karti.
:::

::: quiz
@q Local (document-partitioned) secondary index ka main nuksaan kya hai?
@options
- Writes do shards pe jaate hain
- Index stale rehta hai
- Index key pe read ke liye saare shards poochhne padte hain
- Index ko rebuild nahi kar sakte
@answer 3
@explain Har shard sirf apne data ka index rakhta hai, toh "status = PENDING" jaisi query har shard ke index pe jaati hai (scatter). Global index read ko ek shard pe le aata hai, par write mehenga aur aksar async.
:::

::: quiz
@q Redis Cluster mein keys nodes pe kaise map hoti hain?
@options
- `hash(key) % number_of_nodes`
- Fixed 16,384 hash slots; slots ke ranges nodes ko assigned
- Har node pe poora data
- Alphabetical ranges
@answer 2
@explain `CRC16(key) % 16384` se slot, aur slot se node. Node jodne pe sirf kuch slots move hote hain. Ye "fixed logical shards" pattern hai; `{...}` hash tags se related keys ek slot pe aati hain.
:::

::: quiz
@q Live resharding mein reads ko naye shards pe shift karne se pehle "shadow reads" kyun karte hain?
@options
- Taaki writes tez ho jaayein
- Purane system se jawab dete hue naye shards se bhi padh ke compare karna, taaki data mismatch pakda ja sake
- Taaki cache warm ho
- Taaki purane shards delete ho sakein
@answer 2
@explain Shadow reads production traffic pe naye data ko verify karte hain bina user ko affect kiye: jawab purane se, comparison naye ke saath, mismatches log. Confidence aane pe reads dheere dheere cut over karte hain.
:::

::: quiz
@q Multi-tenant SaaS `tenant_id` pe sharded hai, aur ek enterprise tenant baaki sab tenants ke barabar ho gaya. Sabse practical fix?
@options
- `tenant_id` ki jagah random key pe shard karna
- Directory mapping se us tenant ko dedicated shard dena, zarurat ho toh uske andar `(tenant_id, user_id)` pe aur todna
- Us tenant ka data delete karna
- Shards ki ginti double karna, kuch aur badle bina
@answer 2
@explain `tenant_id` sharding mein tenant ke andar ke joins aur transactions local rehte hain; ise todna mehenga hai. Big tenant ko apna shard (directory mapping se) dena aur zarurat pe second-level sharding sabse practical hai. Shards double karne se bhi ek tenant ek hi shard pe rahega.
:::
