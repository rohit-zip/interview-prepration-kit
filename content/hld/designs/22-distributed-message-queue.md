# Design: Distributed Message Queue

"Kafka use karo" bolna har HLD answer mein aata hai. Par jab interviewer bole "chalo, Kafka khud design karo", tab pata chalta hai ki tum sirf naam jaante ho ya andar ki mechanics bhi: messages disk pe kaise rakhe jaate hain, broker mar jaaye toh data kyun nahi khota, consumer kaise yaad rakhta hai ki kahan tak padha, aur ek commodity machine 1 GB/s kaise likh leti hai. Is design mein hum ek **Kafka-jaisa distributed log** banayenge: durable, replicated, partitioned, aur consumer groups ke saath.

Queues aur pub-sub ka user-side view (topics, consumer groups, delivery semantics, kab Kafka vs RabbitMQ vs SQS) [hld-18](#/topic/hld-18) mein hai. Raft aur quorum [hld-15](#/topic/hld-15) mein. Yahan hum broker ke andar ghusenge.

## Problem and scope

Ek multi-tenant messaging platform banana hai jahan producers topics mein messages likhte hain aur alag alag consumer groups unhe apni speed se padhte hain. Messages consume hone ke baad delete nahi hote: woh retention period tak log mein rehte hain, taaki naya consumer purana data replay kar sake. Ordering per key chahiye, durability chahiye (ack hua message broker crash pe nahi khona chahiye), aur throughput bahut high.

Clarifying questions aur hamare assumptions:

- **Queue (message delete after ack) ya log (retain + replay)?** Log, Kafka-style. Classic queue semantics (per-message ack, visibility timeout) out of scope, par end mein zikr karenge.
- **Ordering?** Ek partition ke andar strict order; poore topic pe global order nahi.
- **Delivery guarantee?** Default at-least-once; idempotent producer + transactions se effectively-once option.
- **Message size?** Average ~1 KB, max 1 MB. Bade blobs S3 mein, message mein sirf pointer.
- **Retention?** Default 7 din, per topic configurable; kuch topics "compacted" (har key ki latest value).
- **Multi-region?** Ek region, 3 AZ. Cross-region replication alag tool (mirroring) se, out of scope.

## Requirements

### Functional

- Topics create/delete, har topic mein N partitions.
- **Produce**: key + value + headers; same key hamesha same partition mein.
- **Consume**: consumer groups; group ke andar har partition ek hi consumer ko; groups ek doosre se independent.
- **Offsets**: consumer commit kare ki kahan tak process kiya; restart pe wahin se resume. Kisi bhi offset ya timestamp pe seek.
- **Retention**: time/size based delete, ya log compaction (har key ka latest record).

### Non-functional

| Property | Target | Note |
|---|---|---|
| Throughput | ~500K msgs/s avg, ~1.5M peak, ~0.5–1.5 GB/s in | Cluster-wide |
| Produce latency | p99 < 10–20 ms with `acks=all` within a region | Replication ka wait included |
| End-to-end latency | p99 < 100 ms producer → consumer | |
| Durability | Ack hua message kisi ek broker ya ek AZ ke loss pe nahi khona chahiye | RF 3 across 3 AZs, min ISR 2 |
| Availability | 99.95%; ek broker ya ek AZ jaaye toh bhi produce/consume chalta rahe | Leader failover seconds mein |
| Ordering | Per partition strict | |
| Scalability | Horizontal: brokers aur partitions add karke | |

### Out of scope

- Per-message ack/redelivery queue semantics (SQS/RabbitMQ style) as the primary model.
- Cross-region mirroring, schema registry, stream processing (Kafka Streams/Flink).
- Exactly-once across external systems (DB + queue) beyond outbox mention ([hld-19](#/topic/hld-19)).

## Back-of-the-envelope estimates

| Quantity | Math | Result (approx) |
|---|---|---|
| Ingress | 500K msgs/s × 1 KB | **~500 MB/s** (peak ~1.5 GB/s) |
| Replication traffic | RF 3 → 2 follower copies | ~1 GB/s broker-to-broker |
| Egress | avg 3 consumer groups per topic | ~1.5 GB/s |
| Per day | 500 MB/s × 86,400 s | ~43 TB/day |
| 7-day retention | 43 TB × 7 | ~300 TB |
| With RF 3 | 300 TB × 3 | **~900 TB** on broker disks |
| Brokers for storage | ~40 TB usable per broker (12 × 4 TB, headroom) | ~25 brokers |
| Brokers for network | total ~3 GB/s ≈ 24 Gbps, plus peaks; 25 Gbps NICs | 25 brokers kaafi, ~30 with headroom |
| Partitions | safe ~5–10 MB/s per partition, plus consumer parallelism | thousands across all topics |

::: tip
Do conclusions bolo: (1) **disk storage aur network**, CPU nahi, brokers ki count decide karte hain; (2) consumers ka parallelism partitions se capped hai (12 partitions = max 12 active consumers per group), toh partition count throughput aur future consumer count dono dekh ke choose karo. Bahut zyada partitions bhi mehenge hain: zyada open files, zyada metadata, slow failover.
:::

## API design

Yeh HTTP REST nahi, ek binary TCP protocol hota hai (long-lived connections, request pipelining, batching). Neeche RPCs ko readable shape mein dikhaya hai.

```http
CreateTopic
```

```json
{"topic": "orders", "partitions": 12, "replicationFactor": 3,
 "configs": {"retention.ms": 604800000, "cleanup.policy": "delete", "min.insync.replicas": 2}}
```

```http
Produce  (to the partition leader)
```

```json
{
  "acks": "all",
  "producerId": 4021, "producerEpoch": 0,
  "batches": [
    {"topic": "orders", "partition": 7, "baseSequence": 118,
     "records": [{"key": "user-42", "value": "<bytes>", "headers": {"trace-id": "ab12"}, "timestamp": 1765432800123}]}
  ]
}
```

Response: `{"partition": 7, "baseOffset": 1048576, "logAppendTime": 1765432800130}` ya error (`NOT_LEADER` → metadata refresh karke naye leader pe retry, `NOT_ENOUGH_REPLICAS`, `MESSAGE_TOO_LARGE`).

```http
Fetch  (long poll)
```

```json
{"replicaId": -1, "maxWaitMs": 500, "minBytes": 1, "maxBytes": 52428800,
 "partitions": [{"topic": "orders", "partition": 7, "fetchOffset": 1048570}]}
```

Response mein records ka batch, aur `highWatermark` (consumer kahan tak padh sakta hai). Followers bhi yahi Fetch API use karte hain replication ke liye (bas `replicaId` unka broker ID hota hai).

```http
OffsetCommit / OffsetFetch
```

```json
{"groupId": "billing", "generationId": 17, "memberId": "c-3",
 "offsets": [{"topic": "orders", "partition": 7, "offset": 1048580}]}
```

Group management ke RPCs: `JoinGroup`, `SyncGroup`, `Heartbeat`, `LeaveGroup` (ya naye protocol mein ek `ConsumerGroupHeartbeat`). `Metadata` RPC client ko batata hai ki kaunsa broker kis partition ka leader hai.

Idempotency: `producerId` + per-partition `sequence` se broker duplicate batch pehchaan leta hai (deep dive 2).

## Data model

**On-disk layout (har broker pe):**

```text
/data/orders-7/
    00000000000000000000.log        # segment: records, append-only
    00000000000000000000.index      # sparse: offset -> byte position in .log
    00000000000000000000.timeindex  # sparse: timestamp -> offset
    00000000000001048576.log        # next segment, name = base offset
    00000000000001048576.index
    00000000000001048576.timeindex
    leader-epoch-checkpoint
```

- **Partition** = ek directory = ek append-only log, segments mein kata hua (jaise har 1 GB ya 7 din pe naya segment, "roll").
- **Record batch**: producer ke batch ko as-is likha jaata hai: base offset, count, CRC, compression codec, producer ID/epoch/sequence, records.
- **Offset**: partition ke andar monotonically increasing 64-bit number. Record ka "ID" yahi hai. Koi global ID nahi.
- **Sparse index**: har ~4 KB data pe ek entry, memory-mapped. Offset X dhundhna = segment choose karo (base offsets pe binary search) → index pe binary search → wahan se thoda scan.

**Cluster metadata** (controller quorum ke Raft log mein):

| Entity | Fields |
|---|---|
| Broker | id, rack/AZ, endpoints, registered epoch, fenced? |
| Topic | id (UUID), name, configs |
| Partition | topic id, partition no, replicas [b3, b7, b9], leader, leader epoch, ISR |

**Consumer offsets**: ek internal compacted topic (`__consumer_offsets`, ~50 partitions). Key = (group, topic, partition), value = offset + metadata. Group ka **group coordinator** wahi broker hai jo `hash(groupId) % 50` wale partition ka leader hai. Compaction ki wajah se sirf latest offset per key rehta hai.

**Kyun yeh model?** Har partition ek sequential file hai: writes sirf end pe append, reads mostly sequential. Koi B-tree nahi, koi random update nahi. Disk aur OS page cache yahi pattern sabse tez chalate hain.

## High-level design

```mermaid
flowchart LR
    P["Producers"] -->|"Produce to leader"| B1["Broker 1 (leader p0)"]
    P --> B2["Broker 2 (leader p1)"]
    B1 -->|"followers Fetch"| B2
    B2 -->|"followers Fetch"| B3["Broker 3"]
    B1 --> B3
    CQ["Controller quorum (Raft, 3 nodes)"] -->|"metadata log"| B1
    CQ --> B2
    CQ --> B3
    B1 --> C["Consumer group: billing"]
    B2 --> C
    B2 --> D["Consumer group: analytics"]
    GC["Group coordinator (offsets topic)"] --- C
```

### Write path

1. Producer startup pe `Metadata` RPC se partition → leader map leta hai aur cache karta hai.
2. `partition = hash(key) % numPartitions` (key nahi hai toh sticky/round-robin batch). Records ko per-partition batches mein jodta hai (`linger.ms` + `batch.size`), compress karta hai.
3. Batch leader broker ko jaata hai. Leader CRC/sequence check karta hai, offsets assign karta hai, segment file ke end pe append karta hai (OS page cache mein; fsync pe depend nahi, replication se durability).
4. Followers continuous `Fetch` se leader se records khinchte hain aur apne log mein likhte hain.
5. `acks=all`: jab ISR ke sab replicas ne record tak fetch kar liya, **high watermark** aage badhta hai aur leader producer ko ack bhejta hai.

### Read path

1. Consumer group join karta hai; coordinator partitions assign karta hai (har partition group mein ek consumer ko).
2. Consumer `OffsetFetch` se last committed offset leta hai, phir partition leader se `Fetch(offset)` long-poll karta hai.
3. Broker sparse index se byte position nikaalta hai aur file se **zero-copy** se socket pe bhej deta hai. Sirf high watermark tak ka data dikhta hai.
4. Consumer process karta hai, phir `OffsetCommit` (periodic ya manual after processing).

## Deep dives

### 1. Append-only segmented log, sequential I/O and zero-copy

**Kyun log?** Queue ko "list jisme se items delete hote hain" ki tarah banaoge toh har ack pe random disk update. Log mein sirf **append** hai: disk head (ya SSD ka write path) sequential chalta hai, jo random I/O se bahut tez hai. HDD pe sequential ~100s of MB/s hai jabki random 4 KB writes kuch hundred IOPS (yaani ~1 MB/s) tak gir jaate hain. Delete bhi sasta: poora purana segment file `rm`.

**Segments kyun?** Ek 300 GB file ko retention ke liye beech se kaata nahi ja sakta. Chhote segments (1 GB) se: retention = oldest segment file delete; compaction = ek segment at a time rewrite; offset lookup = sahi segment pe binary search.

**Page cache, fsync nahi.** Broker apna cache nahi rakhta; OS page cache use karta hai. Naya data abhi abhi likha gaya hai, toh tail consumers (jo real-time padh rahe hain) seedha memory se padhte hain. Durability per-write fsync se nahi, **replication** se aati hai: teen machines ka ek saath crash hona (alag AZ) bahut rare hai. (Fsync configurable hai, par default OS pe chhoda jaata hai.)

**Zero-copy.** Normal path: disk → kernel page cache → user-space buffer (JVM) → kernel socket buffer → NIC. Do extra copies aur context switches. `sendfile()` (Java mein `FileChannel.transferTo`) se page cache se seedha socket: data user space mein aata hi nahi. Iske liye zaroori hai ki **disk format = wire format** ho: producer ka compressed batch as-is store hota hai aur as-is consumer ko jaata hai. Broker decompress nahi karta. (TLS on ho toh zero-copy kaam nahi karta, kyunki encryption user space ya kernel TLS mein karni padti hai; yeh real trade-off hai.)

**Batching har jagah.** Producer batch karta hai, broker batch append karta hai, consumer batch fetch karta hai, compression batch pe hota hai (better ratio). Ek 1 KB message pe network round trip nahi.

Neeche ek chhota in-memory model: partition = segmented log, key se partition, consumer group offsets commit karta hai, crash pe redelivery, aur retention se purana segment gayab:

```java run
import java.util.*;

// One partition = an append-only log split into fixed-size segments.
class PartitionLog {
    private final int segmentSize;
    private final TreeMap<Long, List<String>> segments = new TreeMap<>(); // base offset -> records
    private long nextOffset = 0;

    PartitionLog(int segmentSize) { this.segmentSize = segmentSize; }

    synchronized long append(String value) {
        if (segments.isEmpty() || segments.lastEntry().getValue().size() == segmentSize) {
            segments.put(nextOffset, new ArrayList<>());       // roll a new segment
        }
        segments.lastEntry().getValue().add(value);
        return nextOffset++;
    }

    // Read up to max records starting at offset (like a fetch request).
    synchronized List<String> read(long offset, int max) {
        List<String> out = new ArrayList<>();
        Map.Entry<Long, List<String>> seg = segments.floorEntry(offset);
        while (seg != null && out.size() < max) {
            List<String> recs = seg.getValue();
            for (int i = (int) (offset - seg.getKey()); i < recs.size() && out.size() < max; i++) {
                out.add(recs.get(i));
                offset++;
            }
            seg = segments.higherEntry(seg.getKey());
        }
        return out;
    }

    // Retention: drop whole old segments, never single records.
    synchronized void deleteOldestSegment() { segments.pollFirstEntry(); }

    synchronized long logStartOffset() { return segments.isEmpty() ? nextOffset : segments.firstKey(); }
    synchronized long logEndOffset() { return nextOffset; }
    synchronized int segmentCount() { return segments.size(); }
}

class TopicLog {
    final List<PartitionLog> partitions = new ArrayList<>();

    TopicLog(int partitionCount, int segmentSize) {
        for (int i = 0; i < partitionCount; i++) partitions.add(new PartitionLog(segmentSize));
    }

    // Same key -> same partition -> per-key ordering.
    int partitionFor(String key) { return Math.floorMod(key.hashCode(), partitions.size()); }

    long send(String key, String value) {
        return partitions.get(partitionFor(key)).append(key + ":" + value);
    }
}

// Committed offsets per (group, partition): what a broker keeps in its offsets store.
class OffsetStore {
    private final Map<String, Long> committed = new TreeMap<>();

    synchronized long fetch(String group, int partition) {
        return committed.getOrDefault(group + "/p" + partition, 0L);
    }

    synchronized void commit(String group, int partition, long nextOffset) {
        committed.put(group + "/p" + partition, nextOffset);
    }

    synchronized String dump() { return committed.toString(); }
}

class Main {
    // Poll one batch; commit only if processing "succeeded".
    static List<String> poll(TopicLog t, OffsetStore store, String group, int p, int max, boolean commit) {
        long from = Math.max(store.fetch(group, p), t.partitions.get(p).logStartOffset());
        List<String> batch = t.partitions.get(p).read(from, max);
        if (commit) store.commit(group, p, from + batch.size());
        return batch;
    }

    public static void main(String[] args) {
        TopicLog orders = new TopicLog(2, 2);
        String[] keys = {"alice", "bob", "alice", "dave", "bob", "carol", "alice", "carol"};
        for (int i = 0; i < keys.length; i++) orders.send(keys[i], "order" + (i + 1));

        for (int p = 0; p < 2; p++) {
            PartitionLog log = orders.partitions.get(p);
            System.out.println("p" + p + " records=" + log.read(0, 100)
                    + " segments=" + log.segmentCount() + " LEO=" + log.logEndOffset());
        }

        OffsetStore store = new OffsetStore();
        // Group "billing": one consumer per partition.
        System.out.println("billing p0 batch1: " + poll(orders, store, "billing", 0, 2, true));
        System.out.println("billing p1 batch1: " + poll(orders, store, "billing", 1, 2, true));
        // Consumer of p0 crashes after reading batch2 but before commit.
        System.out.println("billing p0 batch2 (crash, no commit): " + poll(orders, store, "billing", 0, 2, false));
        // Rebalance: a new consumer takes p0 and resumes from the committed offset -> redelivery.
        System.out.println("billing p0 after rebalance: " + poll(orders, store, "billing", 0, 2, true));

        // Another group reads the same data independently from offset 0.
        System.out.println("analytics p1 batch1: " + poll(orders, store, "analytics", 1, 3, true));
        System.out.println("committed: " + store.dump());

        // Retention deletes the oldest segment of p1; a lagging group skips ahead to log start.
        orders.partitions.get(1).deleteOldestSegment();
        System.out.println("p1 logStartOffset after retention: " + orders.partitions.get(1).logStartOffset());
        System.out.println("reporting p1 (new group): " + poll(orders, store, "reporting", 1, 5, true));
    }
}
```

```output
p0 records=[alice:order1, alice:order3, dave:order4, alice:order7] segments=2 LEO=4
p1 records=[bob:order2, bob:order5, carol:order6, carol:order8] segments=2 LEO=4
billing p0 batch1: [alice:order1, alice:order3]
billing p1 batch1: [bob:order2, bob:order5]
billing p0 batch2 (crash, no commit): [dave:order4, alice:order7]
billing p0 after rebalance: [dave:order4, alice:order7]
analytics p1 batch1: [bob:order2, bob:order5, carol:order6]
committed: {analytics/p1=3, billing/p0=4, billing/p1=2}
p1 logStartOffset after retention: 2
reporting p1 (new group): [carol:order6, carol:order8]
```

Dhyaan do: `billing` ka p0 wala consumer batch padh ke commit se pehle mara, toh naye consumer ko wahi `[dave:order4, alice:order7]` dobara mile. Yahi **at-least-once** hai; isliye consumers idempotent hone chahiye ([hld-17](#/topic/hld-17)). `analytics` group same data independently padhta hai. Retention ne p1 ka pehla segment uda diya, toh naya group offset 2 se shuru hua.

### 2. Replication: leader/follower, ISR, high watermark, acks

Har partition ke RF (jaise 3) replicas alag brokers (alag AZ) pe. Ek **leader** saare reads aur writes leta hai; **followers** leader se Fetch karke copy rakhte hain.

Teen terms jo interview mein aane chahiye:

- **LEO (log end offset)**: har replica ka "mere log mein next offset kaunsa likha jaayega".
- **ISR (in-sync replicas)**: woh replicas jo leader se zyada peeche nahi (jaise last 30 s mein catch up kiya). Leader ISR maintain karta hai aur badalne pe controller ko batata hai.
- **High watermark (HW)**: ISR ke sab replicas ke LEO ka minimum. HW se neeche ka data "committed" hai: woh kisi bhi ISR replica ke leader banne pe bhi survive karega. Consumers sirf HW tak padh sakte hain.

| Leader LEO | Follower A LEO | Follower B LEO | ISR | HW |
|---|---|---|---|---|
| 10 | 10 | 10 | {L, A, B} | 10 |
| 13 | 12 | 10 | {L, A, B} | 10 |
| 13 | 13 | 10 (B slow for 30 s+) | {L, A} | 13 |

B ISR se bahar hua toh HW aage badh gaya. B catch up karega toh wapas ISR mein.

**Producer `acks`:**

| acks | Ack kab | Risk | Use |
|---|---|---|---|
| 0 | Bhejte hi, broker ka wait nahi | Data loss common | Metrics/logs jahan loss chalega |
| 1 | Leader ne apne log mein likh liya | Leader followers ke copy karne se pehle mara → loss | Medium durability |
| all | ISR ke sab replicas ke paas pahunch gaya (HW aage) | ISR shrink ho ke sirf leader bacha toh acks=all = acks=1 | Payments, orders |

Isliye `acks=all` ke saath **`min.insync.replicas=2`** set karo: ISR 2 se chhota hua toh broker produce reject karega (`NOT_ENOUGH_REPLICAS`). Availability thodi gayi, durability bachi. RF 3 + min ISR 2 = ek broker kabhi bhi jaa sakta hai bina loss aur bina downtime.

**Leader failure.** Controller broker ka heartbeat miss hone pe use fenced mark karta hai, us broker ki leader partitions ke liye **ISR mein se** naya leader chunta hai, leader epoch badhata hai, aur metadata log mein likhta hai. Producers ko `NOT_LEADER` milta hai, metadata refresh karke naye leader pe retry. Failover typically seconds mein.

**Unclean leader election.** Saare ISR replicas mar gaye, sirf ek out-of-sync replica zinda hai. Do options: use leader bana do (available, par uske paas jo nahi tha woh data **gaya**), ya wait karo jab tak ISR wala wapas aaye (consistent, par unavailable). Default: unclean election off (consistency). Yeh CAP trade-off ka textbook example hai ([hld-14](#/topic/hld-14)).

**Leader epoch aur truncation.** Purana leader wapas aaya toh uske log ke end mein kuch records ho sakte hain jo kabhi committed nahi hue (HW ke upar). Woh naye leader se poochta hai "epoch 5 kahan khatam hua?" aur us point ke baad ka apna log **truncate** kar deta hai, taaki sab replicas same history pe aa jaayein. Pehle sirf HW pe truncate hota tha, jisme edge cases mein data divergence thi; epoch-based truncation ne woh fix kiya.

**Idempotent producer.** Producer ne batch bheja, leader ne likha, ack network mein kho gaya, producer ne retry kiya: duplicate. Fix: har producer ko ek `producerId`, har partition pe batches ka `sequence` number. Leader har (producerId, partition) ka last sequence yaad rakhta hai; same ya purana sequence aaya toh duplicate ack kar deta hai bina dobara likhe; gap aaya toh error. Yeh ab default on hai modern Kafka clients mein.

**Transactions (brief).** Read-process-write pipeline mein "input offsets commit + output records" atomically chahiye: transaction coordinator, transaction markers, aur consumers `isolation.level=read_committed` se sirf committed records padhte hain. Yahi Kafka ka "exactly-once" hai, sirf Kafka ke andar. External DB ke saath outbox/idempotent consumer chahiye.

### 3. Consumer groups, offset storage and rebalancing

**Group semantics**: ek group = ek logical subscriber. Group ke andar har partition exactly ek consumer ko, toh partition ka order bana rehta hai aur kaam baant jaata hai. Alag groups = alag copies (pub-sub). 12 partitions aur 15 consumers → 3 idle.

**Group coordinator.** Group ID hash se ek `__consumer_offsets` partition milti hai; uska leader broker us group ka coordinator. Woh members ka heartbeat track karta hai, assignment karta hai (ya leader consumer se karwata hai), aur committed offsets store karta hai (offsets topic mein write + memory cache).

**Commit strategy = delivery semantics:**

| Kab commit | Crash pe kya | Semantics |
|---|---|---|
| Process se **pehle** commit | Processing adhoori, offset aage: message gaya | At-most-once |
| Process ke **baad** commit | Commit se pehle crash: message dobara | At-least-once (default, idempotent consumer ke saath) |
| Output + offset ek transaction mein | Dono ya koi nahi | Exactly-once (Kafka-to-Kafka, ya DB mein offset store karo) |

**Rebalancing.** Consumer aaya, gaya, ya heartbeat miss hua (GC pause, slow processing `max.poll.interval` cross) → partitions dobara baante jaate hain. Purana "eager" protocol mein sab consumers sab partitions chhodte the (stop-the-world). Better options:

- **Cooperative/incremental rebalancing**: sirf woh partitions move hote hain jinko move karna hai, baaki consumers chalte rehte hain.
- **Static membership**: consumer ka stable `group.instance.id`; rolling restart pe chhota disconnect rebalance trigger nahi karta.
- **Server-side assignment** (Kafka ka naya consumer group protocol, KIP-848, Kafka 4.0 mein GA): coordinator khud incremental assignment karta hai, clients simple ho jaate hain.

**Lag** = partition ka latest offset − group ka committed offset. Consumer lag hi is system ka sabse important health metric hai: lag badh raha hai = consumers peeche reh rahe hain.

::: interview
"Order of messages kaise guarantee karoge?" Jawab: ordering sirf partition ke andar hai. Jin messages ka order chahiye (ek user/order ke events) unhe same key do, toh same partition. Producer side pe retries ke saath bhi order bana rahe, iske liye idempotent producer (sequence numbers) on rakho. Consumer side pe partition ka processing single-threaded rakho, ya per-key parallelism karo.
:::

### 4. Retention and log compaction

Do cleanup policies, per topic:

**Delete (time/size retention).** `retention.ms = 7 din` ya `retention.bytes`. Background thread dekhta hai ki kis segment ka sabse naya record bhi retention se purana hai; poora segment file delete. Active (current) segment kabhi delete nahi hota. Isliye retention "kam se kam 7 din" hai, exactly nahi. Lagging consumer ka offset log start se peeche chala gaya toh `auto.offset.reset` (earliest/latest) decide karta hai kahan se shuru.

**Compaction.** Har key ki **latest value** rakho, purani values hata do. Use cases: changelog / state snapshot topics (user profile latest), `__consumer_offsets` khud, Kafka Streams state stores, CDC tables. Kaise:

- Log ke do hisse: **clean** (pehle compact ho chuka) aur **dirty** (naya).
- Cleaner thread dirty hisse ka key → latest offset map banata hai, phir purane segments ko rewrite karta hai, jin records ki key ka naya version hai unhe skip karke.
- Offsets **badalte nahi**; bas beech mein gaps aa jaate hain.
- **Tombstone** (key + null value) = delete. Tombstone kuch time (`delete.retention.ms`) tak rehta hai taaki consumers delete dekh lein, phir woh bhi hat jaata hai.

**Tiered storage.** 7 din × 900 TB local SSD/HDD mehenga hai aur broker replace karna slow (TBs copy karne padte hain). Tiered storage (Kafka mein KIP-405, 3.6 mein early access aur baad mein production-ready) purane segments object storage (S3) mein move karta hai; broker sirf recent hours ka data local rakhta hai. Retention mahinon tak sasta, broker stateless-jaisa aur fast recovery. Trade-off: purana data padhne wale consumers ki latency zyada.

### 5. Controller and metadata via Raft

Kisi ko decide karna hai: kaunsa broker zinda hai, har partition ka leader kaun, ISR kya hai, topics/configs. Yeh **cluster metadata** strongly consistent hona chahiye (do brokers dono khud ko leader na samjhein).

**Purana design: ZooKeeper.** Ek external ZooKeeper ensemble metadata rakhta tha, ek broker "controller" banta tha. Problems: alag system operate karna, controller failover pe saara metadata ZooKeeper se reload (bade clusters mein minutes), partitions ki count pe limit.

**Naya design: KRaft (Kafka Raft).** Kafka ne ZooKeeper hata diya (Kafka 4.0, 2025 se sirf KRaft). Design:

- 3 (ya 5) **controller nodes** ek Raft quorum banate hain ([hld-15](#/topic/hld-15)). Ek active controller (Raft leader).
- Saara metadata ek **replicated event log** hai (`__cluster_metadata`): "topic created", "partition 7 leader = b3, epoch 12", "broker 9 fenced". Event sourcing jaisa ([hld-19](#/topic/hld-19)).
- Har broker is log ko tail karta hai aur memory mein metadata image rakhta hai. Change propagate = log mein naya record.
- Controller failover = naya Raft leader, jiske paas metadata pehle se memory mein hai: seconds, minutes nahi.
- Periodic snapshots taaki log bounded rahe.

```mermaid
sequenceDiagram
    participant B9 as Broker 9
    participant C as Active controller
    participant Q as Controller quorum
    participant B3 as Broker 3
    B9--xC: heartbeats stop
    Note over C: B9 session expired, fence it
    C->>Q: append fence b9, p7 leader b3, epoch 13, ISR b3 and b5
    Q-->>C: majority ack (committed)
    B3->>C: fetch metadata log
    C-->>B3: new records
    Note over B3: becomes leader of p7 at epoch 13
```

**Fencing via epochs.** Har leader change pe leader epoch badhta hai. Purana leader (jo GC pause se wapas aaya) epoch 12 ke saath requests bhejega; followers aur controller usse reject karenge. Split-brain se bachne ka yahi tarika hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Storage model | Queue (delete on ack) | Append-only log with retention | Log: sequential I/O, replay, multiple independent consumers; per-message ack nahi |
| Durability | fsync per write | Replication + page cache | Replication across AZs: fsync per write throughput maar deta hai; 3 AZ ka ek saath crash rare |
| Replication | Leader-follower with ISR | Leaderless quorum (Dynamo-style) | Leader per partition: ordering aur offsets simple; ISR dynamic majority se kam replicas pe bhi chal leta hai |
| Ack level | acks=1 | acks=all + min ISR 2 | Critical topics: acks=all + min ISR 2; telemetry: acks=1 |
| Unclean election | On (available) | Off (no data loss) | Off by default; per topic on for loss-tolerant data |
| Consumer state | Broker tracks per-message acks | Consumer commits one offset per partition | Offset: O(partitions) state, sasta; cost: head-of-line blocking within a partition |
| Metadata | ZooKeeper | Raft quorum inside the system (KRaft) | KRaft: ek system kam, fast failover, zyada partitions |
| Old data | Local disks only | Tiered storage (S3) | Tiered for long retention; hot data local |
| Ordering | Global order (single partition) | Per-partition order | Per-partition: scale ke liye zaroori; key-based routing se per-entity order |

## Failures, bottlenecks and scaling

**10× scale pe:**

- **Network** pehle saturate hota hai (ingress + 2× replication + N× consumer egress). Fix: brokers add, rack-aware follower fetching (consumer apne AZ ke follower se padhe, cross-AZ cost bachta hai), compression (zstd/lz4).
- **Partition count**: lakhon partitions = zyada files, metadata, leader elections. KRaft limit badhata hai, par topic design mein bekaar partitions mat banao.
- **Rebalancing data**: naya broker add karne pe partitions automatically move nahi hote; reassignment tool se move karna padta hai (TBs copy, throttled). Tiered storage se yeh sasta hota hai.

**Hot partitions:** ek celebrity key (ek bada merchant ka saara traffic) ek partition pe. Fixes: key mein salt (`merchant-9:shard-3`) agar strict per-key order nahi chahiye, ya us key ko apna topic; consumers mein us partition ke andar parallel processing with per-key ordering.

**Failure scenarios:**

| Failure | Effect | Recovery |
|---|---|---|
| Follower slow/down | ISR se bahar; HW leader + baaki ISR se chalta hai | Catch up karke ISR mein wapas |
| Leader broker crash | Us partition pe kuch seconds produce/consume errors | Controller ISR se naya leader chunta hai; clients metadata refresh |
| Poora AZ down | RF 3 across 3 AZs: har partition ke 2 replicas bache | min ISR 2 satisfied, sab chalta rahe |
| Active controller crash | Metadata changes kuch seconds ruke, data path chalta rahe | Raft se naya controller leader |
| Disk full | Broker writes fail | Retention/quotas; disk usage alert 70–80% pe |
| Consumer stuck (poison message) | Lag badhta rahe, partition blocked | Retry topic + DLQ, skip after N attempts |
| Producer flood (noisy tenant) | Broker network/CPU saturate | Per-client quotas (bytes/s), throttle via response delay |

**Alerts that matter:** under-replicated partitions > 0, offline partitions > 0 (page!), ISR shrink rate, active controller count != 1, produce/fetch p99 latency, request queue time, disk usage, network utilization, consumer group lag (per group, as time-lag not just offsets), rejected produces (NOT_ENOUGH_REPLICAS).

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Scope: log vs queue, ordering per key, delivery semantics, retention, scale |
| 5–9 | Estimates: GB/s in, replication and egress multiples, TB/day, broker count from disk and network |
| 9–13 | APIs: Produce (acks, batching), Fetch (offset, long poll), OffsetCommit, Metadata |
| 13–20 | Data model: partition = segmented log, sparse index, offsets; HLD diagram with leaders/followers/controller/coordinator |
| 20–38 | Deep dives: segmented log + sequential I/O + zero-copy; replication (ISR, HW, acks, min ISR, unclean election); consumer groups + offsets + rebalancing; then retention/compaction or KRaft |
| 38–43 | Failures: broker loss, AZ loss, hot partition, poison message; key alerts |
| 43–45 | Trade-offs recap and follow-ups |

**L4 (SDE-2) answer must cover:** partitioned append-only log, key-based partitioning for ordering, leader/follower replication with RF 3, acks levels, consumer groups with committed offsets, retention by deleting segments, at-least-once and idempotent consumers.

**What makes it L5:** high watermark and ISR mechanics with min ISR, unclean election as an explicit CAP choice, leader epochs and fencing, idempotent producer via sequence numbers, zero-copy needing disk format = wire format, compaction with tombstones, KRaft metadata log, tiered storage, cooperative rebalancing, and numbers showing network is the bottleneck.

**Common follow-ups:**

- *"Partition count baad mein badhaya toh?"* `hash(key) % N` badal jaata hai, toh naye messages ek key ke liye doosri partition mein jaayenge: us transition pe per-key order toot sakta hai. Isliye shuru mein hi headroom ke saath partitions choose karo.
- *"Delayed / scheduled messages?"* Native nahi; time-bucketed topics ya ek scheduler service jo time aane pe publish kare.
- *"Per-message ack wala queue chahiye (work queue)?"* Offsets model mein ek slow message poori partition rok deta hai. Options: alag queue system (SQS/RabbitMQ), ya Kafka ke newer "share groups" (queue-like consumption) feature, jo recent versions mein aa raha hai.
- *"Consumer DB mein likhta hai, exactly-once kaise?"* Offset ko DB ke same transaction mein store karo, ya idempotent upsert (message ID / dedup table) karo.
- *"Message 1 MB se bada?"* Claim-check pattern: payload S3 mein, message mein reference.

## Quick recap

- Topic → partitions; partition = append-only log of segments; offset = position, per partition only.
- Sequential appends + OS page cache + batching + zero-copy (`sendfile`, disk format = wire format) se high throughput.
- Sparse offset index + segment base offsets → offset lookup fast; retention = oldest segment delete.
- Replication: leader + followers fetch; ISR = caught-up replicas; HW = min LEO of ISR; consumers sirf HW tak.
- acks=all + min.insync.replicas=2 + RF 3 across AZs = ek broker/AZ loss pe na data loss na downtime.
- Unclean leader election = availability vs data loss; default off.
- Idempotent producer: producerId + sequence se duplicate batches drop.
- Consumer groups: ek partition ek consumer; offsets compacted internal topic mein; commit after processing = at-least-once.
- Rebalance cost kam karo: cooperative, static membership, server-side assignment.
- Compaction: per key latest value, tombstones for delete; tiered storage for cheap long retention.
- KRaft: Raft-based controller quorum, metadata as a replicated log, epochs se fencing; ZooKeeper Kafka 4.0 se hat gaya.

::: card
@q Kafka-jaisa system disk pe itna fast kyun hai?
@a Partition ek append-only log hai, toh writes sequential hain (random I/O nahi). Broker OS page cache use karta hai, tail consumers memory se padhte hain. Har level pe batching aur batch compression. Aur zero-copy: sendfile se page cache se seedha socket, kyunki disk format aur wire format same hai, broker decompress nahi karta.
:::

::: card
@q Partition log ko segments mein kyun todte hain?
@a Retention ke liye poora purana segment file delete karna sasta hai, beech se file kaatna possible nahi. Compaction ek segment at a time rewrite karta hai. Offset lookup: segment base offsets pe binary search, phir us segment ke sparse index pe. Har segment ka naam uska base offset hota hai.
:::

::: card
@q ISR, LEO aur high watermark kya hain?
@a LEO = har replica ka next offset. ISR = woh replicas jo leader se zyada peeche nahi (time-based). High watermark = ISR ke LEOs ka minimum; usse neeche ka data committed hai aur kisi bhi ISR replica ke leader banne pe survive karega. Consumers sirf HW tak padhte hain.
:::

::: card
@q acks=all ke saath min.insync.replicas kyun zaroori hai?
@a acks=all ka matlab "ISR ke sab replicas"; agar ISR shrink ho ke sirf leader bacha toh acks=all asal mein acks=1 ban jaata hai. min.insync.replicas=2 kehta hai ki ISR 2 se kam ho toh produce reject karo. RF 3 + min ISR 2 = ek broker jaaye toh bhi na loss na downtime.
:::

::: card
@q Unclean leader election kya hai?
@a Saare ISR replicas down hain aur sirf out-of-sync replica zinda hai. Use leader banana = availability, par jo committed data uske paas nahi tha woh khoya. Wait karna = consistency, par partition unavailable. Default off; loss-tolerant topics pe on kar sakte ho. Pure CAP trade-off.
:::

::: card
@q Idempotent producer duplicates kaise rokta hai?
@a Har producer ko producerId milta hai aur har partition pe batches ka sequence number. Leader har (producerId, partition) ka last sequence yaad rakhta hai. Retry pe same sequence aaya toh likhe bina ack, gap aaya toh error. Network pe ack khone ke baad retry bhi duplicate nahi banata, aur order bhi bana rehta hai.
:::

::: card
@q Consumer group mein offsets kahan store hote hain aur commit timing se kya farak padta hai?
@a Internal compacted topic (__consumer_offsets) mein, key = group + topic + partition; group coordinator broker isko manage karta hai. Process se pehle commit = at-most-once, baad mein = at-least-once (default, idempotent consumer chahiye), output + offset ek transaction mein = exactly-once (Kafka ke andar).
:::

::: card
@q Rebalancing kyun mehenga hai aur kaise kam karte hain?
@a Consumer join/leave/timeout pe partitions dobara assign hote hain; purane eager protocol mein sab consumers ruk jaate the. Kam karne ke liye: cooperative/incremental rebalancing (sirf moved partitions rukte hain), static membership (rolling restart pe rebalance nahi), aur server-side assignment wala naya consumer group protocol.
:::

::: card
@q Log compaction kya hai aur tombstone kya karta hai?
@a Compaction har key ki sirf latest value rakhta hai, purani values hata deta hai; offsets nahi badalte, bas gaps aate hain. Changelog/state topics aur consumer offsets ke liye use hota hai. Tombstone = key with null value, matlab delete; kuch time rehta hai taaki consumers dekh lein, phir woh bhi hat jaata hai.
:::

::: card
@q KRaft ne ZooKeeper ko kaise replace kiya?
@a Controller nodes ka ek Raft quorum metadata ko ek replicated log (__cluster_metadata) mein rakhta hai: topic, partition leader, epoch, ISR changes events ki tarah. Brokers yeh log tail karke memory mein metadata rakhte hain. Controller failover seconds mein (naya Raft leader ke paas data pehle se), ek external system kam, aur zyada partitions support. Kafka 4.0 se ZooKeeper mode hat gaya.
:::

::: card
@q Per-key ordering kaise guarantee karte ho?
@a Same key = same partition (hash(key) % N), aur partition ke andar strict order. Producer retries ke saath order bachane ke liye idempotent producer. Consumer pe partition ko order mein process karo. Partition count badhane pe mapping badal jaati hai, isliye partitions headroom ke saath pehle se choose karo.
:::

::: quiz
@q Leader LEO = 20, follower A LEO = 18, follower B LEO = 15, teeno ISR mein hain. High watermark kya hai?
@options
- 20
- 18
- 15
- 17
@answer 3
@explain HW = ISR ke sab replicas ke LEO ka minimum = 15. Consumers offset 15 se pehle tak hi padh sakte hain. Agar B ISR se bahar ho jaaye toh HW 18 ho jaayega.
:::

::: quiz
@q RF 3, acks=all, min.insync.replicas=2. Do brokers down hain, ISR mein sirf leader bacha. Produce request ka kya hoga?
@options
- Success, kyunki leader ne likh liya
- Reject (NOT_ENOUGH_REPLICAS), kyunki ISR min 2 se kam hai
- Silently drop
- Kisi random broker pe redirect
@answer 2
@explain min ISR 2 ka poora point yahi hai: durability guarantee nahi de sakte toh write accept mat karo. Availability ki keemat pe durability.
:::

::: quiz
@q Zero-copy (sendfile) ka fayda tabhi milta hai jab:
@options
- Broker har message ko decompress karke validate kare
- Disk pe stored format hi network pe bheja jaane wala format ho
- Har message ke liye alag fsync ho
- Consumer har message pe alag request bheje
@answer 2
@explain Data user space mein aata hi nahi, page cache se seedha socket. Agar broker ko format badalna pade (decompress, convert) toh data user space mein laana padega aur zero-copy khatam. TLS bhi isi wajah se zero-copy rokta hai.
:::

::: quiz
@q Consumer ne batch process kiya, offset commit karne se pehle crash ho gaya. Restart (ya rebalance) ke baad kya hoga?
@options
- Batch skip ho jaayega
- Batch dobara deliver hoga (at-least-once), consumer idempotent hona chahiye
- Broker batch ko DLQ mein daal dega
- Partition permanently block ho jaayegi
@answer 2
@explain Naya consumer last committed offset se padhta hai, jo is batch se pehle ka hai. Isliye dobara delivery. Processing idempotent rakho (dedup key, upsert).
:::

::: quiz
@q Topic ke 12 partitions hain aur group mein 20 consumers. Kya hoga?
@options
- 20 consumers sab partitions share karenge, har message 20 baar
- 12 consumers ko ek-ek partition, 8 idle
- Broker automatically 20 partitions bana dega
- Group fail ho jaayega
@answer 2
@explain Group ke andar ek partition ek hi consumer ko. Parallelism partitions se capped hai. Zyada consumers chahiye toh pehle partitions badhao (per-key order ka dhyaan rakhte hue).
:::

::: quiz
@q Compacted topic mein ek key ke liye null value (tombstone) likha. Iska matlab?
@options
- Record corrupt hai
- Us key ko delete karna hai; cleaner purani values hatayega aur kuch time baad tombstone bhi
- Key ki value null set karke hamesha ke liye rakhni hai
- Poora partition clear ho jaayega
@answer 2
@explain Compaction per-key latest value rakhta hai; latest "null" = delete. Tombstone delete.retention.ms tak rehta hai taaki consumers delete event dekh sakein.
:::

::: quiz
@q KRaft mein controller failover ZooKeeper-based design se fast kyun hai?
@options
- Kyunki KRaft metadata store hi nahi karta
- Kyunki controllers Raft quorum hain aur naye leader ke paas metadata log pehle se memory mein hai, reload ki zaroorat nahi
- Kyunki brokers khud apne leader chunte hain
- Kyunki KRaft sirf ek controller node rakhta hai
@answer 2
@explain Purane design mein naye controller ko ZooKeeper se poora metadata load karna padta tha (bade clusters mein minutes). KRaft mein metadata ek replicated log hai jo sab controllers ke paas already hai.
:::
