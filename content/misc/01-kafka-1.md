# Kafka I: partitions, consumer groups, offsets

[hld-18](#/topic/hld-18) mein Kafka ko system design ki nazar se dekha tha: queue vs log, topic, key, consumer group, "Kafka tez kyun hai". SDE-2 interview mein jab tum resume pe "Kafka" likhte ho, toh interviewer wahin nahi rukta: "offset 5 lakh wala record broker disk pe kaise dhoondhta hai?", "partitions 6 se 8 kiye toh kya toota?", "auto commit pe message kab lose hota hai?", "lag kaise monitor karte ho, aur offsets reset kaise karoge?". Ye chapter isi "andar se kaise chalta hai" wale hisse ke liye hai. Aage: Kafka 4.x ka architecture (brokers + KRaft controllers, ZooKeeper ab nahi), partition ka disk layout (segments, sparse index, page cache, zero-copy), retention aur compaction, producer ka partitioner (Kafka ka asli murmur2, chalake dekhenge), batching, consumer ka poll loop, group coordinator aur assignors, offsets ka poora hisaab (commit timing, `auto.offset.reset`, replay, reset, lag), sizing, Java client code, CLI cheat sheet aur traps. Ordering, delivery semantics, transactions aur rebalancing ki depth [misc-02](#/topic/misc-02) mein hai. Saare `java run` programs JDK 25 pe chalaye gaye hain; versions as of Dec 2026 (latest feature release Kafka 4.4.0, Oct 2026).

## Kafka 4.x ka architecture: brokers aur KRaft controllers

### Do roles: broker aur controller

Kafka cluster ke har node (process) ka ek ya do role hote hain, jo `process.roles` config se set hote hain:

- **Broker**: data plane. Partitions ka data disk pe rakhta hai, producers ke writes leta hai, consumers ko fetch serve karta hai, aur followers ke roop mein doosre brokers se replicate karta hai.
- **Controller**: control plane. Cluster ka **metadata** sambhalta hai: kaunse topics hain, har partition ke replicas kahan hain, leader kaun hai, ISR kya hai, configs, ACLs, kaunse brokers zinda hain.

Kafka 3.x tak ye metadata **ZooKeeper** mein rehta tha aur ek broker "controller" ban ke ZooKeeper se baat karta tha. **Kafka 4.0 (March 2025) se ZooKeeper mode poori tarah hata diya gaya**: 4.x sirf **KRaft** (Kafka Raft) mode mein chalta hai. ZooKeeper wala cluster seedha 4.0 pe upgrade nahi hota: pehle 3.9 (bridge release) pe jao, wahan KRaft mein migrate karo, phir 4.x. Ek chhoti si naming baat bhi: KRaft mein node ki identity `node.id` hai; purana `broker.id` config 4.4 mein deprecated hai aur 5.0 mein hatega.

### Metadata log aur controller quorum

KRaft ka idea simple hai: **metadata bhi ek log hai**. Cluster mein jo bhi badla (topic bana, leader badla, ISR sikuda), woh ek record ban ke ek internal single-partition topic `__cluster_metadata` mein append hota hai. Ye log controllers ke beech **Raft** se replicate hota hai ([hld-15](#/topic/hld-15) mein Raft basics).

```mermaid
flowchart LR
    subgraph Q["Controller quorum (Raft)"]
        C1["controller 1 (active leader)"]
        C2["controller 2 (follower)"]
        C3["controller 3 (follower)"]
    end
    C1 -->|replicate metadata log| C2
    C1 -->|replicate metadata log| C3
    B1["broker 4"] -->|fetch metadata log + heartbeat| C1
    B2["broker 5"] -->|fetch metadata log + heartbeat| C1
    B3["broker 6"] -->|fetch metadata log + heartbeat| C1
```

- Controllers mein se ek **active controller** hai (Raft leader). Saare metadata changes wahi decide karta hai aur log mein likhta hai. Baaki controllers hot standby hain: unke paas poora log hai, toh failover seconds mein hota hai (ZooKeeper ke zamane mein naya controller pehle saara metadata ZooKeeper se padhta tha, bade clusters mein ye minutes le sakta tha).
- **Brokers** metadata log ko observer ki tarah fetch karte hain aur memory mein ek "metadata image" banate hain. Isliye har broker ko pata hai ki kis partition ka leader kaun hai, aur woh clients ko `Metadata` response de sakta hai.
- Brokers active controller ko **heartbeat** bhejte hain. Heartbeat band toh controller broker ko **fenced** mark karta hai aur uske leader partitions ke naye leaders ISR mein se chunta hai.
- Log hamesha nahi badhta: controllers aur brokers time-time pe **snapshot** lete hain, aur purana hissa truncate ho jaata hai.

Quorum majority pe chalta hai, toh controllers odd number mein rakhte hain:

| Controllers | Majority | Kitne fail ho sakte hain |
|---|---|---|
| 1 | 1 | 0 (sirf dev) |
| 3 | 2 | 1 |
| 5 | 3 | 2 |

Controller ka kaam list mein: broker registration aur fencing, topic/partition create-delete, **partition leader election** (leader broker mara toh ISR mein se naya), ISR changes record karna (followers peeche hue ya wapas aaye), configs aur ACLs, aur reassignment. Data ek bhi byte controllers se nahi guzarta: produce aur fetch seedha brokers pe jaate hain.

### Combined vs dedicated controller nodes

Ek node dono roles le sakta hai (**combined mode**) ya sirf ek (**dedicated**):

```properties
# Dedicated controller node (production): no client traffic, only metadata
process.roles=controller
node.id=1
controller.listener.names=CONTROLLER
listeners=CONTROLLER://controller-1.example.com:9093
controller.quorum.bootstrap.servers=controller-1.example.com:9093,controller-2.example.com:9093,controller-3.example.com:9093
```

```properties
# Broker node: talks to the quorum, serves clients
process.roles=broker
node.id=4
listeners=PLAINTEXT://broker-4.example.com:9092
controller.listener.names=CONTROLLER
controller.quorum.bootstrap.servers=controller-1.example.com:9093,controller-2.example.com:9093,controller-3.example.com:9093
log.dirs=/var/lib/kafka/data
```

```properties
# Combined mode (laptop, CI, small non-critical clusters): one process, both roles
process.roles=broker,controller
node.id=1
listeners=PLAINTEXT://localhost:9092,CONTROLLER://localhost:9093
controller.listener.names=CONTROLLER
controller.quorum.bootstrap.servers=localhost:9093
```

| | Combined (`broker,controller`) | Dedicated controllers |
|---|---|---|
| Nodes | Kam (3 nodes = poora cluster) | Zyada (3 controllers + N brokers) |
| Isolation | Broker ka heavy load (GC, disk) controller ko slow kar sakta hai | Controller pe client traffic nahi, stable |
| Scaling | Brokers aur controllers saath badhte hain | Brokers alag se badhao, controllers 3 ya 5 hi |
| Kahan | Dev, CI, chhote clusters | Production (Kafka docs critical deployments ke liye yahi recommend karte hain) |

Do quorum configs dikh sakte hain: purana static `controller.quorum.voters` (`1@host:9093,2@host:9093,...`, voters fixed) aur naya `controller.quorum.bootstrap.servers` (Kafka 3.9 ka **dynamic quorum**, KIP-853: controllers baad mein add/remove ho sakte hain). Naye clusters ke liye dynamic wala. Naya node shuru karne se pehle uski storage **format** karni padti hai, cluster id ke saath:

```bash
# Kafka 4.x quickstart: a single combined node on a laptop
KAFKA_CLUSTER_ID="$(bin/kafka-storage.sh random-uuid)"
bin/kafka-storage.sh format --standalone -t "$KAFKA_CLUSTER_ID" -c config/server.properties
bin/kafka-server-start.sh config/server.properties

# Health of the controller quorum: leader id, epoch, follower lag
bin/kafka-metadata-quorum.sh --bootstrap-server localhost:9092 describe --status
```

::: interview
"ZooKeeper Kafka mein kya karta tha aur ab kaun karta hai?" Jawab: "ZooKeeper cluster metadata store tha: brokers ki list, topics, partition leaders, ISR, configs, aur controller election. Kafka 4.0 se ZooKeeper hata diya gaya; ab KRaft hai: 3 ya 5 controllers ka Raft quorum, aur metadata ek replicated log `__cluster_metadata` mein. Active controller Raft leader hai; brokers us log ko fetch karke apni metadata cache update rakhte hain aur heartbeat bhejte hain. Fayde: ek hi system chalana, tez controller failover kyunki standby controllers ke paas poora log pehle se hai, aur zyada partitions per cluster. Production mein controllers dedicated nodes pe rakhte hain."
:::

### Topic, partition, replica: shabdon ka hisaab

Topic logical naam hai. Asli unit **partition** hai: ek ordered, append-only log jiska har record ek **offset** (0, 1, 2, ...) pe baitha hai. Har partition ki **replication factor** (RF) jitni copies alag brokers pe hoti hain:

| Term | Matlab |
|---|---|
| **Leader** | Woh replica jo produce leta hai aur (default) fetch serve karta hai. Har partition ka ek leader, alag partitions ke leaders alag brokers pe bikhre hote hain |
| **Follower** | Leader se fetch request bhej ke copy karta hai, bilkul ek consumer jaisa |
| **ISR** (in-sync replicas) | Leader + woh followers jo pichhle `replica.lag.time.max.ms` (default 30 s) mein leader ke end tak pahunche |
| **LEO** (log end offset) | Agla offset jo likha jaayega. Log mein offsets `0 .. LEO-1` |
| **High watermark (HW)** | Woh offset jahan tak data saare ISR mein pahunch chuka hai. Consumers sirf HW se pehle ka data padh sakte hain |
| **Log start offset** | Sabse purana offset jo abhi disk pe hai (retention ke baad badhta hai) |

```text
offset:   120 121 122 ... 996 997 998 999
          ^ log start offset               ^ LEO = 1000 (next offset to write)
          [------- committed: in all ISR -------][ only on leader ]
                                           HW = 997: consumers read up to offset 996
```

Producer ka `acks=all` matlab "saare ISR ne likh liya tab success", aur topic ka `min.insync.replicas` kehta hai ki ISR isse chhota ho toh write hi reject karo. Production default soch: **RF 3, `min.insync.replicas` 2, `acks=all`**. Ye durability ka poora khel (kya kab lose hota hai, unclean election, idempotent producer) [misc-02](#/topic/misc-02) mein hai.

## Partition = disk pe ek log

### Directory aur files

Broker ke `log.dirs` mein har partition replica ka ek folder hota hai, naam `<topic>-<partition>`. Folder ke andar log **segments** mein bata hai:

```text
$ ls -l /var/lib/kafka/data/orders-0/
-rw-r--r-- 1 kafka kafka      2096816 Dec 13 09:12 00000000000000000000.index
-rw-r--r-- 1 kafka kafka   1073740922 Dec 13 09:12 00000000000000000000.log
-rw-r--r-- 1 kafka kafka      3145224 Dec 13 09:12 00000000000000000000.timeindex
-rw-r--r-- 1 kafka kafka     10485760 Dec 13 11:47 00000000000003481206.index
-rw-r--r-- 1 kafka kafka    402653184 Dec 13 11:47 00000000000003481206.log
-rw-r--r-- 1 kafka kafka     10485756 Dec 13 11:47 00000000000003481206.timeindex
-rw-r--r-- 1 kafka kafka           25 Dec 13 09:12 leader-epoch-checkpoint
-rw-r--r-- 1 kafka kafka           43 Dec 12 18:03 partition.metadata
```

- File ka naam = segment ka **base offset** (pehle record ka offset), 20 digits zero-padded. `00000000000003481206.log` ka pehla record offset 3,481,206 hai. Naam se hi pata chal jaata hai ki kaunsa offset kis file mein hai.
- `.log`: asli records (record batches), bas append.
- `.index`: **sparse** offset index: (relative offset → file mein byte position). Har record ka nahi, lagbhag har `index.interval.bytes` (default 4096 bytes) pe ek entry. Har entry 8 bytes (4 byte relative offset + 4 byte position), isliye index chhota rehta hai aur memory-mapped (mmap) rakha jaata hai. Active segment ki index files `segment.index.bytes` (default 10 MiB) tak pre-allocate hoti hain aur roll pe asli size tak shrink hoti hain (upar closed segment ki ~2 MB index vs active ki 10 MiB).
- `.timeindex`: (timestamp → offset), 12 bytes per entry. "Kal 10 baje se padho" isi se hota hai.
- **Active segment** = sabse naya segment, jismein abhi append ho raha hai. Segment **roll** hota hai jab woh `segment.bytes` (default 1 GiB) tak bhar jaaye ya `segment.ms` (default 7 din) purana ho jaaye. Retention aur compaction sirf **closed** segments pe kaam karte hain, active pe nahi.

### Record batch ke andar kya hai

Producer records ko **batches** mein bhejta hai, aur broker unhe waise hi (compressed form mein bhi) disk pe likhta hai. Message format v2 (Kafka 0.11 se; purane v0/v1 formats 4.0 mein hata diye gaye) mein batch header mein yeh hota hai:

| Field | Kis kaam ka |
|---|---|
| `baseOffset`, `lastOffsetDelta` | Batch ke offsets; har record sirf apna delta rakhta hai |
| `firstTimestamp`, `maxTimestamp` | Time index aur retention ke liye |
| `attributes` | Compression codec, timestamp type, **transactional** bit, **control** bit (commit/abort marker) |
| `producerId`, `producerEpoch`, `baseSequence` | Idempotent producer ka dedupe ([misc-02](#/topic/misc-02)) |
| `partitionLeaderEpoch` | Leader badalne pe followers ka log truncate karne ke liye |
| `crc` | Corruption check |
| records | Har record: offset delta, timestamp delta, key, value, headers (varint encoded) |

Matlab compression **batch level** pe hota hai: bada batch = behtar compression. Broker (topic ka `compression.type=producer`, jo default hai) batch ko decompress kiye bina likh deta hai, aur consumer khud decompress karta hai.

### Offset N tak kaise pahunchte hain: sparse index

Consumer bolta hai "partition orders-0, offset 3,500,000 se padhao". Broker teen step karta hai:

1. **Segment chuno**: segments base offset se sorted map mein hain (Kafka mein ek `ConcurrentSkipListMap`). `floorEntry(target)` = woh segment jiska base offset ≤ target ho, sabse bada. O(log segments).
2. **Index mein binary search**: us segment ke sparse index mein sabse badi entry jiska offset ≤ target. Woh ek byte position deti hai.
3. **Scan**: us position se `.log` file aage padho jab tak target offset na mile. Index sparse hai, toh scan kuch KB ka hi hota hai.

Neeche ek toy partition hai: 40 records (700 se 999 bytes ke), chhota `segment.bytes` = 6000 aur `index.interval.bytes` = 2048 taaki segments aur index entries dikh sakein. Index entry ka rule Kafka ke `LogSegment` jaisa hai: pichhli entry ke baad `index.interval.bytes` se zyada bytes likhe ja chuke hon, tab agle record pe entry. Saath mein time index lookup aur time-based retention bhi hai.

```java run
import java.util.*;

public class Main {
    record Rec(long offset, long timestamp, int size) {}
    record IndexEntry(long offset, int position) {}
    record TimeEntry(long timestamp, long offset) {}

    // One segment = a .log file (records) + a sparse .index + a sparse .timeindex
    static class Segment {
        final long baseOffset;
        final List<Rec> records = new ArrayList<>();
        final List<IndexEntry> index = new ArrayList<>();
        final List<TimeEntry> timeIndex = new ArrayList<>();
        int sizeBytes = 0;
        int bytesSinceLastIndexEntry = 0;

        Segment(long baseOffset) { this.baseOffset = baseOffset; }

        String fileName() { return String.format("%020d", baseOffset); }

        long maxTimestamp() { return records.isEmpty() ? -1 : records.get(records.size() - 1).timestamp(); }

        void append(Rec r, int indexIntervalBytes) {
            if (bytesSinceLastIndexEntry > indexIntervalBytes) {      // same rule as Kafka's LogSegment
                index.add(new IndexEntry(r.offset(), sizeBytes));
                timeIndex.add(new TimeEntry(r.timestamp(), r.offset()));
                bytesSinceLastIndexEntry = 0;
            }
            records.add(r);
            sizeBytes += r.size();
            bytesSinceLastIndexEntry += r.size();
        }
    }

    static class PartitionLog {
        final TreeMap<Long, Segment> segments = new TreeMap<>();    // base offset -> segment
        final int segmentBytes, indexIntervalBytes;
        long nextOffset = 0;

        PartitionLog(int segmentBytes, int indexIntervalBytes) {
            this.segmentBytes = segmentBytes;
            this.indexIntervalBytes = indexIntervalBytes;
            segments.put(0L, new Segment(0));
        }

        Segment active() { return segments.lastEntry().getValue(); }

        long logStartOffset() { return segments.firstKey(); }

        void append(long timestamp, int size) {
            if (active().sizeBytes + size > segmentBytes) {          // roll: the active segment is full
                segments.put(nextOffset, new Segment(nextOffset));
            }
            active().append(new Rec(nextOffset++, timestamp, size), indexIntervalBytes);
        }

        String read(long target) {
            if (target == nextOffset) return "offset " + target + ": = log end offset, empty fetch (consumer waits for new data)";
            if (target < logStartOffset() || target > nextOffset) {
                return "offset " + target + ": OFFSET_OUT_OF_RANGE (log is " + logStartOffset() + ".." + (nextOffset - 1) + ")";
            }
            Segment seg = segments.floorEntry(target).getValue();     // 1. which segment
            IndexEntry start = new IndexEntry(seg.baseOffset, 0);     // 2. binary search the sparse index
            int lo = 0, hi = seg.index.size() - 1;
            while (lo <= hi) {
                int mid = (lo + hi) >>> 1;
                if (seg.index.get(mid).offset() <= target) { start = seg.index.get(mid); lo = mid + 1; }
                else hi = mid - 1;
            }
            int position = start.position(), scanned = 0;              // 3. scan forward in the .log
            for (Rec r : seg.records) {
                if (r.offset() < start.offset()) continue;
                if (r.offset() == target) break;
                position += r.size();
                scanned++;
            }
            return "offset " + target + ": segment " + seg.fileName() + ", index entry (" + start.offset() + " @ "
                    + start.position() + "), scan " + scanned + ", found at byte " + position;
        }

        long offsetForTime(long ts) {                                 // first offset with timestamp >= ts
            for (Segment s : segments.values()) {
                if (s.maxTimestamp() < ts) continue;                  // whole segment is older: skip it
                long from = s.baseOffset;
                for (TimeEntry e : s.timeIndex) if (e.timestamp() <= ts) from = e.offset();
                for (Rec r : s.records) if (r.offset() >= from && r.timestamp() >= ts) return r.offset();
            }
            return nextOffset;
        }

        void deleteOldSegments(long now, long retentionMs) {         // only closed segments are deleted
            while (segments.size() > 1) {
                Segment oldest = segments.firstEntry().getValue();
                if (now - oldest.maxTimestamp() <= retentionMs) break;
                segments.pollFirstEntry();
                System.out.println("retention: deleted segment " + oldest.fileName()
                        + " (newest record " + (now - oldest.maxTimestamp()) / 1000 + " s old)");
            }
        }
    }

    public static void main(String[] args) {
        PartitionLog log = new PartitionLog(6000, 2048);              // tiny segment.bytes / index.interval.bytes
        long t0 = 1_000_000;
        for (int i = 0; i < 40; i++) log.append(t0 + i * 1000L, 700 + (i * 37) % 300);

        for (Segment s : log.segments.values()) {
            System.out.printf("%s.log  records %d..%d  %4d bytes  index %s%n", s.fileName(), s.baseOffset,
                    s.baseOffset + s.records.size() - 1, s.sizeBytes,
                    s.index.stream().map(e -> e.offset() + "@" + e.position()).toList());
        }
        System.out.println("active segment = " + log.active().fileName());
        System.out.println();
        for (long target : new long[] {5, 12, 22, 30, 39, 40, 41}) System.out.println(log.read(target));

        System.out.println();
        System.out.println("first offset at/after t0+17.5s = " + log.offsetForTime(t0 + 17_500));

        System.out.println();
        log.deleteOldSegments(t0 + 45_000, 30_000);                   // retention.ms = 30 s in this toy
        System.out.println("log start offset is now " + log.logStartOffset());
        System.out.println(log.read(3));
    }
}
```

```output
00000000000000000000.log  records 0..6  5677 bytes  index [3@2211, 6@4755]
00000000000000000007.log  records 7..13  5990 bytes  index [10@2688, 13@5109]
00000000000000000014.log  records 14..19  5163 bytes  index [17@2865]
00000000000000000020.log  records 20..25  5295 bytes  index [23@2631]
00000000000000000026.log  records 26..31  5127 bytes  index [29@2397]
00000000000000000032.log  records 32..38  5865 bytes  index [35@2463, 38@4959]
00000000000000000039.log  records 39..39   943 bytes  index []
active segment = 00000000000000000039

offset 5: segment 00000000000000000000, index entry (3 @ 2211), scan 2, found at byte 3870
offset 12: segment 00000000000000000007, index entry (10 @ 2688), scan 2, found at byte 4265
offset 22: segment 00000000000000000020, index entry (20 @ 0), scan 2, found at byte 1717
offset 30: segment 00000000000000000026, index entry (29 @ 2397), scan 1, found at byte 3270
offset 39: segment 00000000000000000039, index entry (39 @ 0), scan 0, found at byte 0
offset 40: = log end offset, empty fetch (consumer waits for new data)
offset 41: OFFSET_OUT_OF_RANGE (log is 0..39)

first offset at/after t0+17.5s = 18

retention: deleted segment 00000000000000000000 (newest record 39 s old)
retention: deleted segment 00000000000000000007 (newest record 32 s old)
log start offset is now 14
offset 3: OFFSET_OUT_OF_RANGE (log is 14..39)
```

Output padho:

- Segment files ke naam unke base offset hain (`...0007.log` mein offsets 7 se 13). Index entries `3@2211` ka matlab "offset 3 is file mein byte 2211 pe shuru hota hai". Segment ka pehla record (position 0) index mein nahi chahiye: koi entry na mile toh segment ki shuruaat se scan karte hain, jaise offset 22 mein `(20 @ 0)`.
- Offset 5: segment 0, index se `3 @ 2211`, phir offsets 3 aur 4 skip (811 + 848 bytes) → byte 3870. Har lookup mein scan 0 se 2 records ka hai. Asli Kafka mein bhi yahi: 1 GiB segment, har ~4 KB pe index entry, toh scan kabhi ek-do index interval se zyada nahi.
- Offset 40 = LEO: error nahi, bas khaali fetch; consumer long-poll karta hai jab tak naya data aaye. Offset 41 (LEO se aage) ya log start se pehle = `OFFSET_OUT_OF_RANGE`.
- Time lookup: 17.5 s ke baad ka pehla record offset 18. Consumer ka `offsetsForTimes()` aur `--reset-offsets --to-datetime` yahi karte hain.
- Retention: `retention.ms` = 30 s (toy) pe pehle do segments gaye kyunki unka **sabse naya** record bhi 30 s se purana hai. Segment 14 ka newest record 26 s ka hai, toh poora segment bacha, chahe uske pehle records 31 s purane hon. Delete **poore segment** ka hota hai, record ka nahi. Log start offset 14 ho gaya; offset 3 maangne wala consumer ab `OFFSET_OUT_OF_RANGE` paayega, aur uska `auto.offset.reset` decide karega ki kahan se shuru kare (offsets section).

### Kafka itna tez kyun: page cache aur zero-copy

[hld-18](#/topic/hld-18) ne list di thi; yahan mechanism:

- **Append-only, sequential I/O**: writes hamesha file ke end pe. Disk (HDD bhi) sequential writes mein bahut tez hai, seek nahi lagta.
- **OS page cache, JVM heap nahi**: broker `write()` karta hai aur OS data ko page cache mein rakhta hai; disk pe flush OS apne time pe karta hai (Kafka by default har write pe `fsync` nahi karta, durability replication se aati hai). Consumers jo tail pe hain (just-written data padh rahe hain) seedha page cache se padhte hain, disk tak jaate hi nahi. Isliye Kafka broker ko chhota heap (kuch GB) aur machine ki baaki RAM page cache ke liye dete hain. Bonus: broker restart pe cache garam rehta hai, kyunki woh OS ka hai, JVM ka nahi.
- **Zero-copy (`sendfile`)**: normal server file padhta hai (kernel → user buffer), phir socket pe likhta hai (user → kernel): 4 copies aur 2 extra context switches. Kafka `FileChannel.transferTo()` use karta hai, jo Linux pe `sendfile(2)` hai: data page cache se seedha socket buffer/NIC tak, JVM ne bytes chhue hi nahi. Isi liye broker batches ko decompress nahi karta: bytes jaise aaye waise bhej diye.

```java
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.SocketChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

public class ZeroCopySend {
    // Send bytes [position, position + count) of a segment file straight to a socket.
    // On Linux, transferTo() becomes sendfile(2): page cache -> socket, no copy into the JVM heap.
    static long send(Path segment, long position, long count, SocketChannel socket) throws IOException {
        try (FileChannel file = FileChannel.open(segment, StandardOpenOption.READ)) {
            long sent = 0;
            while (sent < count) {
                long n = file.transferTo(position + sent, count - sent, socket);
                if (n <= 0) break;                 // end of file or the socket buffer is full
                sent += n;
            }
            return sent;
        }
    }
}
```

::: warn
Zero-copy tabhi hai jab broker ko bytes badalne na padein. **TLS on** ho toh data encrypt karna padta hai, jo user space mein hota hai, toh `sendfile` wala fayda khatam (CPU usage badhta hai). Aur agar consumer itna peeche hai ki uska data page cache se nikal chuka, toh fetch disk se hoga, aur ye "lagging consumer" baaki tail consumers ka cache bhi bigaad sakta hai. Lagging consumers ko alert pe rakho.
:::

### Retention: delete policy

`cleanup.policy=delete` (default) mein data consume hone se nahi, **time ya size** se hat-ta hai:

| Config | Default | Matlab |
|---|---|---|
| `retention.ms` | 604800000 (7 din) | Segment ka newest record isse purana → segment delete. `-1` = time limit nahi |
| `retention.bytes` | -1 (limit nahi) | **Per partition** size limit; total isse bada → sabse purane segments delete |
| `segment.bytes` / `segment.ms` | 1 GiB / 7 din | Roll kab ho. Active segment delete nahi hota, toh data retention se lamba bhi reh sakta hai |
| `log.retention.check.interval.ms` (broker) | 300000 (5 min) | Retention check kitni baar |

Do practical baatein: (1) low-traffic topic pe `retention.ms=1h` lagaya par segment 7 din tak roll hi nahi hua, toh data 7 din tak dikhega. Short retention ke saath `segment.ms` bhi chhota karo. (2) `retention.bytes` per partition hai: 12 partitions × 10 GB × RF 3 = 360 GB disk.

**Tiered storage** (KIP-405, Kafka 3.9 se production-ready): closed segments object storage (S3 jaisa) mein copy hote hain, aur local disk pe sirf recent data (`local.retention.ms` / `local.retention.bytes`). Consumer purana offset maange toh broker remote se laata hai. Lambi retention sasti ho jaati hai aur broker replace karna tez (kam local data copy karna padta hai).

### Log compaction

`cleanup.policy=compact`: har **key** ka sirf latest record rakho. Kaise chalta hai:

- **Log cleaner** threads (`log.cleaner.threads`, default 1) background mein chalte hain. Log ke do hisse: **clean** (pehle compact ho chuka) aur **dirty** (naya). Jab dirty hissa log ka `min.cleanable.dirty.ratio` (default 0.5) se zyada ho, cleaner us partition ko uthata hai.
- Cleaner dirty hisse se ek **offset map** banata hai: key → latest offset. Phir segments dobara likhta hai: jis record ke key ka newer offset map mein hai, woh drop. Offsets **nahi badalte**; log mein bas gaps aa jaate hain (offset 3, 5, 7...). Consumers ke liye ye normal hai.
- **Active segment kabhi compact nahi hota**, aur `min.compaction.lag.ms` (default 0) se naye records bhi nahi. Isliye compacted topic mein same key ke purane versions kaafi der dikh sakte hain. Upper bound chahiye toh `max.compaction.lag.ms`.
- **Tombstone** = key + `null` value = "is key ko delete karo". Tombstone ke aate hi purane values hat sakte hain, par tombstone khud kam se kam `delete.retention.ms` (default 1 din) tak rakha jaata hai, taaki jo consumer peeche hai woh bhi "delete" dekh le. Uske baad tombstone bhi gayab.

Toy cleaner: offset map, active segment skip, aur tombstone ka delete horizon (jab cleaner pehli baar tombstone ko rakhta hai tab `now + delete.retention.ms` set hota hai, jaisa naye Kafka versions karte hain):

```java run
import java.util.*;

public class Main {
    static class Rec {
        final long offset;
        final String key, value;                  // value == null is a tombstone
        long deleteHorizon = -1;                  // set when a cleaner pass first keeps a tombstone
        Rec(long offset, String key, String value) { this.offset = offset; this.key = key; this.value = value; }
        public String toString() { return offset + ":" + key + "=" + (value == null ? "null" : value); }
    }

    static final List<Rec> log = new ArrayList<>();
    static long activeSegmentBase = 0;            // records at or after this offset are in the active segment
    static final long DELETE_RETENTION_MS = 86_400_000;   // delete.retention.ms default: 1 day

    static void append(String key, String value) { log.add(new Rec(log.size() == 0 ? 0 : log.get(log.size() - 1).offset + 1, key, value)); }

    // One cleaner pass: keep only the latest record per key among the closed segments
    static void clean(long now) {
        Map<String, Long> latest = new HashMap<>();               // key -> latest offset (the "offset map")
        for (Rec r : log) if (r.offset < activeSegmentBase) latest.put(r.key, r.offset);
        log.removeIf(r -> {
            if (r.offset >= activeSegmentBase) return false;     // the active segment is never cleaned
            if (r.offset < latest.get(r.key)) return true;       // a newer value exists: drop this one
            if (r.value == null) {                               // the latest record is a tombstone
                if (r.deleteHorizon < 0) { r.deleteHorizon = now + DELETE_RETENTION_MS; return false; }
                return now >= r.deleteHorizon;                   // kept for delete.retention.ms, then dropped
            }
            return false;
        });
    }

    static Map<String, String> replayFromStart() {                // what a new consumer rebuilds
        Map<String, String> state = new TreeMap<>();
        for (Rec r : log) { if (r.value == null) state.remove(r.key); else state.put(r.key, r.value); }
        return state;
    }

    public static void main(String[] args) {
        append("user-1", "Mumbai");
        append("user-2", "Pune");
        append("user-1", "Delhi");
        append("user-3", "Goa");
        append("user-2", null);                                  // delete user-2
        append("user-1", "Jaipur");
        activeSegmentBase = 6;                                   // segment rolled; offsets 6+ are active
        append("user-4", "Surat");
        append("user-3", "Agra");

        long day = 86_400_000L;
        System.out.println("before          : " + log);
        clean(0);
        System.out.println("pass 1 (t=0)    : " + log);
        System.out.println("replayed state  : " + replayFromStart());

        append("user-5", "Kochi");
        activeSegmentBase = 8;                                   // another roll: offsets 6..7 are closed now
        append("user-1", "Indore");
        clean(day / 2);
        System.out.println("pass 2 (t=12h)  : " + log);
        clean(2 * day);
        System.out.println("pass 3 (t=48h)  : " + log);
        System.out.println("replayed state  : " + replayFromStart());
    }
}
```

```output
before          : [0:user-1=Mumbai, 1:user-2=Pune, 2:user-1=Delhi, 3:user-3=Goa, 4:user-2=null, 5:user-1=Jaipur, 6:user-4=Surat, 7:user-3=Agra]
pass 1 (t=0)    : [3:user-3=Goa, 4:user-2=null, 5:user-1=Jaipur, 6:user-4=Surat, 7:user-3=Agra]
replayed state  : {user-1=Jaipur, user-3=Agra, user-4=Surat}
pass 2 (t=12h)  : [4:user-2=null, 5:user-1=Jaipur, 6:user-4=Surat, 7:user-3=Agra, 8:user-5=Kochi, 9:user-1=Indore]
pass 3 (t=48h)  : [5:user-1=Jaipur, 6:user-4=Surat, 7:user-3=Agra, 8:user-5=Kochi, 9:user-1=Indore]
replayed state  : {user-1=Indore, user-3=Agra, user-4=Surat, user-5=Kochi}
```

Kya dikha:

- Pass 1 mein `user-1` ke Mumbai/Delhi aur `user-2=Pune` gaye. Par `3:user-3=Goa` **bacha**, jabki naya `user-3=Agra` maujood hai, kyunki Agra active segment mein hai aur offset map mein shaamil hi nahi hua. Compaction "eventually latest" hai, turant nahi.
- Tombstone `4:user-2=null` pass 1 aur pass 2 (12 ghante) mein bacha, pass 3 (48 ghante, `delete.retention.ms` = 1 din ke baad) mein gaya.
- Offsets kabhi nahi badle (3, 4, 5, ...). Naya consumer shuru se padhe toh har key ki latest state mil jaati hai: yahi "changelog topic" ka use case hai (Kafka Streams state stores, CDC, config, aur `__consumer_offsets` khud).

`cleanup.policy=compact,delete` = dono: har key ka latest, aur `retention.ms` se purane segments bhi delete (jaise "har device ka latest status, par 30 din se purane devices bhool jao").

::: interview
"Compacted topic mein maine key ki nayi value likhi; purani value turant gayab hogi?" Jawab: "Nahi. Compaction background cleaner karta hai, sirf closed segments pe, jab dirty ratio `min.cleanable.dirty.ratio` cross kare. Active segment ke records compact nahi hote, toh purani values kaafi der padhne mein aa sakti hain. Consumer ko hamesha same key ki multiple values handle karni chahiye, last wins. Delete ke liye tombstone (null value) bhejte hain, aur tombstone khud `delete.retention.ms` tak rehta hai. Compaction GDPR-style 'abhi delete karo' guarantee nahi hai; uske liye bounded `max.compaction.lag.ms` aur segment roll settings chahiye."
:::

## Producer: record se partition tak

### Record ki anatomy

`ProducerRecord` mein: **topic**, optional **partition** (diya toh partitioner skip), **key**, **value**, **headers** (trace id, event type, schema version jaisa metadata), aur **timestamp**. Timestamp default producer ka create time hai (`message.timestamp.type=CreateTime`); topic pe `LogAppendTime` set karo toh broker apna time likhta hai. Kafka 4.0 se broker `message.timestamp.after.max.ms` default 1 ghanta rakhta hai: producer ki ghadi 1 ghante se zyada aage ho toh record reject.

### Producer pipeline

```mermaid
flowchart LR
    S["send(record)"] --> SER["key/value serializer"]
    SER --> P["partitioner"]
    P --> ACC["RecordAccumulator: one batch queue per partition"]
    ACC --> SND["Sender thread: one request per broker"]
    SND --> L["partition leaders"]
    L -->|ack or error| CB["Callback / Future"]
```

1. `send()` turant return karta hai: record serialize hota hai, partition chuna jaata hai, aur record us partition ke current **batch** mein memory mein jud jaata hai. Total buffer `buffer.memory` (default 32 MiB); bhar gaya toh `send()` `max.block.ms` (default 60 s) tak block, phir exception.
2. Background **Sender thread** ready batches (bhar gaye ya `linger.ms` poora) ko leader broker ke hisaab se group karke ek `Produce` request mein bhejta hai.
3. Broker ka jawab aane pe callback chalta hai (Sender thread pe, toh callback mein heavy kaam mat karo). Retry, `delivery.timeout.ms` aur idempotence [misc-02](#/topic/misc-02) mein.

### Partitioner: key se partition

Kafka Java client ka rule (Kafka 4.x ka built-in partitioner):

- **Partition diya hai**: wahi.
- **Key hai**: `toPositive(murmur2(keyBytes)) % numPartitions`. `keyBytes` = serializer ke baad ke bytes. `toPositive` = `n & 0x7fffffff` (sign bit hatao; `Math.abs` nahi, kyunki `Math.abs(Integer.MIN_VALUE)` negative hi rehta hai).
- **Key null hai**: **sticky partitioning** (KIP-480, aur Kafka 3.3 se KIP-794 ka "uniform sticky"): ek partition chuno aur usmein tab tak records daalo jab tak `batch.size` bytes na ho jaayein, phir doosra partition. Isse bade batches bante hain (kam requests, behtar compression) aur lambe time mein load barabar. `partitioner.adaptive.partitioning.enable=true` (default) ke saath producer slow brokers wale partitions ko kam chunta hai.
- Purane `DefaultPartitioner` aur `UniformStickyPartitioner` classes Kafka 4.0 mein **hata di gayi**; built-in logic `partitioner.class` khaali chhodne pe milta hai. `partitioner.ignore.keys=true` keys ko partition ke liye ignore karta hai (key sirf compaction/consumers ke liye). `RoundRobinPartitioner` bhi hai, par woh batching kharab karta hai.

Ab Kafka ka asli murmur2, plain JDK mein. Ye code `org.apache.kafka.common.utils.Utils.murmur2` + `toPositive` jaisa hi hai; main ne iske outputs kafka-clients jar ke `Utils.murmur2` se match karke check kiye hain (har key ka hash aur 10,000 keys ka distribution same aaya). Python ya Go ke kuch clients default mein alag hash (jaise CRC32) use karte hain, toh mixed-language producers same key ko alag partitions mein bhej sakte hain; unhe murmur2-compatible partitioner pe set karna padta hai.

```java run
import java.nio.charset.StandardCharsets;

public class Main {
    // Same algorithm as org.apache.kafka.common.utils.Utils.murmur2 (Kafka's Java client)
    static int murmur2(byte[] data) {
        int length = data.length;
        int seed = 0x9747b28c;
        final int m = 0x5bd1e995;
        final int r = 24;
        int h = seed ^ length;
        int length4 = length / 4;
        for (int i = 0; i < length4; i++) {
            int i4 = i * 4;
            int k = (data[i4] & 0xff) + ((data[i4 + 1] & 0xff) << 8)
                    + ((data[i4 + 2] & 0xff) << 16) + ((data[i4 + 3] & 0xff) << 24);
            k *= m;
            k ^= k >>> r;
            k *= m;
            h *= m;
            h ^= k;
        }
        switch (length % 4) {            // the tail: fall-through is intentional
            case 3: h ^= (data[(length & ~3) + 2] & 0xff) << 16;
            case 2: h ^= (data[(length & ~3) + 1] & 0xff) << 8;
            case 1: h ^= data[length & ~3] & 0xff;
                    h *= m;
        }
        h ^= h >>> 13;
        h *= m;
        h ^= h >>> 15;
        return h;
    }

    static int toPositive(int n) { return n & 0x7fffffff; }   // not Math.abs: abs(MIN_VALUE) is negative

    static int partitionFor(String key, int numPartitions) {
        byte[] bytes = key.getBytes(StandardCharsets.UTF_8);    // what StringSerializer produces
        return toPositive(murmur2(bytes)) % numPartitions;
    }

    public static void main(String[] args) {
        System.out.println("key        murmur2     p(6)  p(8)  p(12)");
        for (String key : new String[] {"order-1", "order-2", "order-3", "order-4", "user-42", "acct-123"}) {
            int h = murmur2(key.getBytes(StandardCharsets.UTF_8));
            System.out.printf("%-9s  %08x  %4d  %4d  %5d%n", key, h,
                    partitionFor(key, 6), partitionFor(key, 8), partitionFor(key, 12));
        }

        int keys = 10_000;
        int[] load = new int[6];
        int stay8 = 0, stay12 = 0;
        for (int i = 0; i < keys; i++) {
            String key = "user-" + i;
            int p6 = partitionFor(key, 6);
            load[p6]++;
            if (partitionFor(key, 8) == p6) stay8++;
            if (partitionFor(key, 12) == p6) stay12++;
        }
        System.out.println();
        System.out.println("10000 keys over 6 partitions: " + java.util.Arrays.toString(load));
        System.out.printf("6 -> 8 partitions : %d keys keep their partition, %d move (%.1f%%)%n",
                stay8, keys - stay8, 100.0 * (keys - stay8) / keys);
        System.out.printf("6 -> 12 partitions: %d keys keep their partition, %d move (%.1f%%)%n",
                stay12, keys - stay12, 100.0 * (keys - stay12) / keys);
    }
}
```

```output
key        murmur2     p(6)  p(8)  p(12)
order-1    48d1d1f6     4     6     10
order-2    c1165d03     3     3      3
order-3    cd5c61df     3     7      3
order-4    72ebe2ea     2     2      2
user-42    5700682c     4     4      4
acct-123   e77b0c67     5     7     11

10000 keys over 6 partitions: [1700, 1668, 1703, 1575, 1650, 1704]
6 -> 8 partitions : 2538 keys keep their partition, 7462 move (74.6%)
6 -> 12 partitions: 4961 keys keep their partition, 5039 move (50.4%)
```

Kya seekha:

- Same key ka hash hamesha same (`order-1` → `48d1d1f6`), toh 6 partitions pe `order-1` hamesha partition 4 mein. Yahi per-key ordering ki chaabi hai.
- 10,000 keys 6 partitions mein lagbhag barabar (1575 se 1704). Hash achha spread karta hai; problem tab aati hai jab **ek key** hi bahut hot ho (neeche).
- **Partitions badhao toh keys hil jaati hain.** 6 → 8 pe ~75% keys ka partition badla, 6 → 12 pe ~50%. Maths: 6 → 12 mein key wahin rehti hai jab `h % 12 < 6`, yaani aadhi. 6 → 8 mein `h % 24` ke 24 residues mein sirf 0–5 (6 residues) pe `h % 8 == h % 6`, yaani 25% bachti hain.

Partitions badhane ka asli asar: `order-1` ke purane events partition 4 mein pade hain aur naye events (8 partitions ke baad) partition 6 mein jaayenge. Do alag consumers (ya ek hi consumer do alag partitions) unhe kisi bhi order mein process kar sakte hain: "SHIPPED" pehle, "PAID" baad mein. Aur compacted topic mein ek key ki do "latest" values do partitions mein baith jaati hain. Isliye:

- Keyed topic ka partition count **shuru mein soch ke** rakho (1–2 saal ki growth). Kafka partitions **kam** nahi kar sakta.
- Badhana hi pade toh: naya topic (zyada partitions) banao, producers ko dual-write ya cut-over karao, purana topic drain hone do, phir consumers switch. Ya ordering ke liye consumer side pe version check rakho.
- Keyless topics (logs, metrics) pe partitions badhana safe hai.

### Batching aur compression

| Config | Default (Kafka 4.x) | Kya karta hai |
|---|---|---|
| `batch.size` | 16384 (16 KiB) | Per-partition batch ka max size. Isse bade single record ka alag batch |
| `linger.ms` | **5** (4.0 se; pehle 0) | Batch bharne ke liye kitna rukna. 0 = jaise hi sender free ho, bhej do |
| `compression.type` | `none` | `gzip`, `snappy`, `lz4`, `zstd`. Batch-level |
| `buffer.memory` | 33554432 (32 MiB) | Saare pending batches ki memory |
| `max.request.size` | 1048576 (1 MiB) | Ek request ka max size |
| `max.block.ms` | 60000 | Buffer full ya metadata na mile toh `send()` kitna block kare |

Throughput tuning ka seedha funda: **bade batches = kam requests + behtar compression**. High-volume topic pe `linger.ms` 10–50 ms aur `batch.size` 64–256 KiB aur `compression.type=lz4` ya `zstd` aam baat hai; latency-sensitive pe `linger.ms` kam. Kafka 4.0 ne `linger.ms` default 0 se 5 isi liye kiya: 0 pe bhi load ke time batching hoti thi, par 5 ms ki chhoti wait se requests kaafi kam hote hain aur latency pe asar mamooli. Ek limit yaad rakho: broker/topic ka `max.message.bytes` (default ~1 MiB) **compressed batch** pe lagta hai.

## Consumer: poll loop aur consumer group

### Poll loop andar se

Consumer ka poora kaam ek loop hai:

```java nocheck
while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
    for (ConsumerRecord<String, String> r : records) {
        handle(r);                      // your processing
    }
    consumer.commitSync();              // commit the offsets returned by this poll
}
```

`poll()` ke andar kya hota hai:

- Consumer har assigned partition ke leader ko **fetch** request bhejta hai ("partition 2, offset 812 se do"). Broker tab tak rukta hai jab tak `fetch.min.bytes` (default 1) data na ho ya `fetch.max.wait.ms` (default 500 ms) na beet jaaye. Yahi long polling hai.
- Fetched data consumer ke andar buffer hota hai; `poll()` us buffer se max `max.poll.records` (default 500) records deta hai, aur background mein agla fetch pehle se bhej deta hai (prefetch). Response size `max.partition.fetch.bytes` (1 MiB per partition) aur `fetch.max.bytes` (50 MiB) se bandha hai.
- `poll()` hi group membership zinda rakhta hai: do `poll()` calls ke beech `max.poll.interval.ms` (default 300000 = 5 min) se zyada gaya toh consumer group se nikal diya jaata hai. Heartbeat ek background thread bhejta hai (`heartbeat.interval.ms` 3 s, `session.timeout.ms` 45 s, classic protocol mein); woh process ke zinda hone ka saboot hai, `max.poll.interval.ms` processing ke atakne ka.
- **`KafkaConsumer` thread-safe nahi hai.** Ek consumer = ek thread. Doosre thread se sirf `wakeup()` call karna safe hai (shutdown ke liye: `poll()` `WakeupException` phenkta hai).

| Config | Default | Kab chhedo |
|---|---|---|
| `max.poll.records` | 500 | Har record slow hai (DB call) toh kam karo, taaki ek batch 5 min ke andar khatam ho |
| `max.poll.interval.ms` | 300000 | Processing sach mein lambi hai toh badhao (par failure detection bhi slow hoga) |
| `fetch.min.bytes` / `fetch.max.wait.ms` | 1 / 500 | Throughput ke liye `fetch.min.bytes` badhao (bade fetches), latency badhegi |
| `max.partition.fetch.bytes` | 1 MiB | Bade records hain toh |
| `auto.offset.reset` | `latest` | Naye group ko history chahiye toh `earliest` |
| `enable.auto.commit` | `true` | At-least-once control chahiye toh `false` + manual commit |
| `isolation.level` | `read_uncommitted` | Transactional producers ke saath `read_committed` ([misc-02](#/topic/misc-02)) |

### Consumer group aur group coordinator

Group ka basic rule [hld-18](#/topic/hld-18) se yaad hai: **ek group ke andar har partition ek waqt pe ek hi consumer ke paas**; consumers partitions se zyada hon toh baaki idle; har naya group id poora data alag se padhta hai. Ab sawaal: ye bantwara karta kaun hai?

- Har group ka ek **group coordinator** broker hota hai. Kaunsa? `hash(group.id) % 50` se `__consumer_offsets` ka ek partition chuna jaata hai (`offsets.topic.num.partitions` default 50), aur us partition ka **leader broker** us group ka coordinator hai. Group ke committed offsets bhi usi partition mein likhe jaate hain, isliye coordinator hi offsets sambhalta hai.
- **Classic protocol** (ab tak ka default): consumers coordinator ko `JoinGroup` bhejte hain; coordinator ek consumer ko **group leader** banata hai; leader client-side **assignor** chala ke assignment banata hai aur `SyncGroup` se coordinator ko deta hai, jo sabko baant deta hai. Assignor consumer config `partition.assignment.strategy` se aata hai.
- **Naya consumer protocol** (KIP-848, Kafka 4.0 mein GA, client pe `group.protocol=consumer`): assignment **broker (coordinator) khud** karta hai, server-side assignors `uniform` aur `range` se, aur koi group-wide sync barrier nahi. Client default abhi bhi `classic` hai. Detail, aur eager vs cooperative rebalance, [misc-02](#/topic/misc-02) mein.

### Assignors: range vs round-robin vs sticky

Classic protocol ka default `partition.assignment.strategy` = `[RangeAssignor, CooperativeStickyAssignor]` hai (list mein pehla jo saare members support karein, woh chalta hai; isliye effectively Range, jab tak tum switch na karo). Teeno ka behaviour ek toy mein: do topics (`orders`, `payments`), 3-3 partitions, aur membership changes: c1, c2 → c3 juda → c2 gaya → c4 juda. "moved" = kitne partitions ka owner badla (jinka purana owner gaya, woh toh hilenge hi).

```java run
import java.util.*;

public class Main {
    // A topic-partition such as "orders-2"; sorted by topic, then partition number
    record TP(String topic, int partition) implements Comparable<TP> {
        public int compareTo(TP o) {
            int c = topic.compareTo(o.topic);
            return c != 0 ? c : Integer.compare(partition, o.partition);
        }
        public String toString() { return topic + "-" + partition; }
    }

    static final Map<String, Integer> TOPICS = new TreeMap<>(Map.of("orders", 3, "payments", 3));

    static List<TP> allPartitions() {
        List<TP> all = new ArrayList<>();
        TOPICS.forEach((t, n) -> { for (int p = 0; p < n; p++) all.add(new TP(t, p)); });
        Collections.sort(all);
        return all;
    }

    interface Assignor { Map<String, List<TP>> assign(List<String> members, Map<String, List<TP>> previous); }

    // RangeAssignor: each topic on its own; the first (n % c) members get one extra partition
    static Map<String, List<TP>> range(List<String> members, Map<String, List<TP>> previous) {
        Map<String, List<TP>> out = empty(members);
        TOPICS.forEach((topic, n) -> {
            int per = n / members.size(), extra = n % members.size(), p = 0;
            for (int i = 0; i < members.size(); i++) {
                int count = per + (i < extra ? 1 : 0);
                for (int k = 0; k < count; k++) out.get(members.get(i)).add(new TP(topic, p++));
            }
        });
        return out;
    }

    // RoundRobinAssignor: all partitions of all topics, dealt out like cards
    static Map<String, List<TP>> roundRobin(List<String> members, Map<String, List<TP>> previous) {
        Map<String, List<TP>> out = empty(members);
        List<TP> all = allPartitions();
        for (int i = 0; i < all.size(); i++) out.get(members.get(i % members.size())).add(all.get(i));
        return out;
    }

    // Sticky-style: stay balanced, but keep every partition where it was whenever possible
    static Map<String, List<TP>> sticky(List<String> members, Map<String, List<TP>> previous) {
        Map<String, List<TP>> out = empty(members);
        List<TP> all = allPartitions();
        int base = all.size() / members.size(), extra = all.size() % members.size();
        Set<TP> unassigned = new TreeSet<>(all);
        int bigOnes = 0;                                       // members allowed base + 1 partitions
        for (String m : members) {
            List<TP> kept = new ArrayList<>(previous.getOrDefault(m, List.of()));
            int quota = base + (bigOnes < extra && kept.size() > base ? 1 : 0);
            if (quota > base) bigOnes++;
            kept = kept.subList(0, Math.min(kept.size(), quota)); // give up the surplus
            out.get(m).addAll(kept);
            unassigned.removeAll(kept);
        }
        for (TP tp : unassigned) {                             // orphans go to the least loaded member
            String target = members.stream().min(Comparator.comparingInt((String m) -> out.get(m).size())
                    .thenComparing(m -> m)).orElseThrow();
            out.get(target).add(tp);
        }
        out.values().forEach(Collections::sort);
        return out;
    }

    static Map<String, List<TP>> empty(List<String> members) {
        Map<String, List<TP>> out = new TreeMap<>();
        for (String m : members) out.put(m, new ArrayList<>());
        return out;
    }

    static Map<TP, String> owners(Map<String, List<TP>> assignment) {
        Map<TP, String> o = new TreeMap<>();
        assignment.forEach((m, tps) -> tps.forEach(tp -> o.put(tp, m)));
        return o;
    }

    public static void main(String[] args) {
        List<List<String>> steps = List.of(
                List.of("c1", "c2"),
                List.of("c1", "c2", "c3"),           // c3 joins
                List.of("c1", "c3"),                 // c2 leaves (or crashes)
                List.of("c1", "c3", "c4"));          // c4 joins
        Map<String, Assignor> strategies = new LinkedHashMap<>();
        strategies.put("range", Main::range);
        strategies.put("round-robin", Main::roundRobin);
        strategies.put("sticky", Main::sticky);

        for (var s : strategies.entrySet()) {
            System.out.println("== " + s.getKey() + " ==");
            Map<String, List<TP>> prev = Map.of();
            int totalMoved = 0;
            for (List<String> members : steps) {
                Map<String, List<TP>> now = s.getValue().assign(members, prev);
                Map<TP, String> before = owners(prev), after = owners(now);
                int moved = 0;
                for (var e : after.entrySet()) {
                    String old = before.get(e.getKey());
                    if (old != null && !old.equals(e.getValue())) moved++;
                }
                totalMoved += moved;
                System.out.println(members + " -> " + now + (prev.isEmpty() ? "" : "  moved " + moved));
                prev = now;
            }
            System.out.println("total partitions moved: " + totalMoved);
        }
    }
}
```

```output
== range ==
[c1, c2] -> {c1=[orders-0, orders-1, payments-0, payments-1], c2=[orders-2, payments-2]}
[c1, c2, c3] -> {c1=[orders-0, payments-0], c2=[orders-1, payments-1], c3=[orders-2, payments-2]}  moved 4
[c1, c3] -> {c1=[orders-0, orders-1, payments-0, payments-1], c3=[orders-2, payments-2]}  moved 2
[c1, c3, c4] -> {c1=[orders-0, payments-0], c3=[orders-1, payments-1], c4=[orders-2, payments-2]}  moved 4
total partitions moved: 10
== round-robin ==
[c1, c2] -> {c1=[orders-0, orders-2, payments-1], c2=[orders-1, payments-0, payments-2]}
[c1, c2, c3] -> {c1=[orders-0, payments-0], c2=[orders-1, payments-1], c3=[orders-2, payments-2]}  moved 4
[c1, c3] -> {c1=[orders-0, orders-2, payments-1], c3=[orders-1, payments-0, payments-2]}  moved 4
[c1, c3, c4] -> {c1=[orders-0, payments-0], c3=[orders-1, payments-1], c4=[orders-2, payments-2]}  moved 4
total partitions moved: 12
== sticky ==
[c1, c2] -> {c1=[orders-0, orders-2, payments-1], c2=[orders-1, payments-0, payments-2]}
[c1, c2, c3] -> {c1=[orders-0, orders-2], c2=[orders-1, payments-0], c3=[payments-1, payments-2]}  moved 2
[c1, c3] -> {c1=[orders-0, orders-1, orders-2], c3=[payments-0, payments-1, payments-2]}  moved 2
[c1, c3, c4] -> {c1=[orders-0, orders-1], c3=[payments-0, payments-1], c4=[orders-2, payments-2]}  moved 2
total partitions moved: 6
```

Range aur round-robin ka output main ne kafka-clients ke asli `RangeAssignor` aur `RoundRobinAssignor` se match kiya hai. Sticky wala simplified hai ("sticky-style"); asli `CooperativeStickyAssignor` ne isi scenario mein har step pe utne hi partitions hilaaye, bas kaunsa partition hile, woh kabhi-kabhi alag tha.

| Assignor | Kaise baant-ta hai | Achha | Bura |
|---|---|---|---|
| **Range** | Har topic alag: sorted consumers ko lagatar range, pehle `n % c` consumers ko ek extra | Same partition number ke partitions (orders-0, payments-0) ek hi consumer ke paas: co-partitioned joins ke liye kaam ka | Bahut topics pe pehle consumers pe bojh: 2 consumers pe c1 = 4, c2 = 2 |
| **Round-robin** | Saare topic-partitions ek list mein, patte ki tarah baanto | Sabse balanced | Har membership change pe sab reshuffle (12 moves) |
| **Sticky / CooperativeSticky** | Balanced, par jo partition jahan tha wahin rakhne ki koshish | Kam moves (6), kam cache/state warm-up; cooperative version rebalance mein sabko rokta nahi | Assignment "sundar" pattern mein nahi dikhta (c1 = saare `orders`), par balance count se hota hai |

Moves kyun matter karte hain: jo partition hila, uske naye owner ko committed offset se shuru karna hai (pichhle owner ka uncommitted kaam dobara hoga), local caches/state dobara garam karne hain, aur eager protocol mein rebalance ke dauraan sab ruk jaata hai. Isliye naye setups mein `CooperativeStickyAssignor` (classic) ya `group.protocol=consumer` (naya, broker ka `uniform` assignor) chuno.

::: interview
"Topic mein 6 partitions hain aur consumer group mein 8 pods. Throughput kaise badhega?" Jawab: "Nahi badhega. Ek group mein ek partition ek hi consumer ke paas hota hai, toh 6 consumers kaam karenge aur 2 idle baithenge (hot standby ki tarah, koi mara toh partition unhe milega). Parallelism badhani hai toh partitions badhao, par keyed topic pe isse key → partition mapping badlegi aur per-key ordering transition ke dauraan toot sakti hai. Doosra option consumer ke andar parallelism: ek consumer records ko key ke hash se worker threads mein baante, order per key bacha ke. Aur agar ordering chahiye hi nahi aur queue jaisa kaam hai, toh Kafka 4.2+ ke share groups, jahan consumers partitions se zyada ho sakte hain."
:::

## Offsets: committed offset ka poora hisaab

### Committed offset = agla offset jo padhna hai

Do alag cheezein hain:

- **Position**: consumer ke andar ka pointer, agla record jo `poll()` dega. Memory mein, har `poll()` ke saath aage badhta hai.
- **Committed offset**: group ka durable bookmark, broker pe `__consumer_offsets` mein. Restart ya rebalance ke baad naya owner yahin se shuru karta hai.

Convention: committed offset = **agla offset jo padhna hai**, yaani last processed + 1. Offset 41 tak process kiya toh 42 commit karo. `r.offset()` commit karna classic off-by-one bug hai: restart pe last record har baar dobara aata hai (neeche toy ka case C).

`__consumer_offsets` ek internal **compacted** topic hai: key = (group, topic, partition), value = committed offset + metadata. Compacted isliye ki har key ka sirf latest offset chahiye. 50 partitions, RF `offsets.topic.replication.factor` = 3. Ek trap: group **empty** ho (koi consumer nahi) toh uske offsets `offsets.retention.minutes` (default 10080 = 7 din) ke baad expire ho jaate hain. Consumer 10 din band raha, wapas aaya, offsets gayab → `auto.offset.reset` lagega, aur default `latest` pe beech ka saara data skip!

### Auto commit andar se

`enable.auto.commit=true` (plain Java client ka default) pe commit koi alag timer thread nahi karta. **`poll()` ke andar**, agar `auto.commit.interval.ms` (default 5 s) beet chuka hai, consumer apni current **position** commit karta hai: yaani pichhle `poll()` ne jo records diye the, unke baad ka offset. `close()` pe aur rebalance se pehle bhi commit hota hai.

Iska matlab:

- Agar tum records **usi thread mein, agle `poll()` se pehle** process kar dete ho, toh auto commit effectively **at-least-once** hai: commit hone tak pichhla batch process ho chuka hota hai. Crash pe max ~5 s ka kaam dobara hoga.
- Agar tum records ek **doosre thread/executor ko de kar** turant agla `poll()` karte ho, toh agle `poll()` ka auto commit un records ko "done" maan lega jo abhi queue mein pade hain. Crash = woh records **lost** (at-most-once jaisa).
- Kitna dobara hoga ya kitna lost, ye timing pe depend karta hai. Isliye serious consumers `enable.auto.commit=false` aur manual commit. (Spring Kafka by default auto commit band rakhta hai aur container khud commit karta hai; `AckMode` [spring-15](#/topic/spring-15) mein.)

### `commitSync` vs `commitAsync`

| | `commitSync()` | `commitAsync(callback)` |
|---|---|---|
| Block karta hai | Haan, broker ke jawab tak | Nahi |
| Retry | Retriable errors pe khud retry | **Nahi** (purana commit naye ko overwrite na kar de, isliye) |
| Throughput | Har commit pe round trip ka wait | Tez |
| Kahan | Shutdown pe, rebalance callback mein, ya jab exactness zaroori ho | Normal loop mein |

Standard pattern: loop mein `commitAsync()`, aur `finally` mein (shutdown pe) ek last `commitSync()`. Bina arguments ke dono "last `poll()` ke saare partitions ki position" commit karte hain; beech mein commit karna ho (500 records ke batch ke beech) toh explicit map do:

```java nocheck
Map<TopicPartition, OffsetAndMetadata> done = new HashMap<>();
for (ConsumerRecord<String, String> r : records) {
    handle(r);
    done.put(new TopicPartition(r.topic(), r.partition()), new OffsetAndMetadata(r.offset() + 1)); // next offset
}
consumer.commitAsync(done, (offsets, ex) -> {
    if (ex != null) log.warn("commit failed for {}", offsets, ex);   // a later commit will cover it
});
```

### Commit timing ka asar: toy

Ek partition, offsets 0–9, `max.poll.records` = 4. Har case mein consumer 6 records process karne ke baad crash hota hai (case C mein crash nahi, bas restart), phir run 2 (restart, ya rebalance ke baad naya owner) committed offset se shuru karta hai. Saath mein start position ke rules (`auto.offset.reset`) aur lag:

```java run
import java.util.*;

public class Main {
    enum Commit { AFTER_PROCESSING, BEFORE_PROCESSING, LAST_OFFSET_BUG }

    static final int RECORDS = 10, MAX_POLL_RECORDS = 4;

    // One partition with offsets 0..9. Returns how many times each offset was processed.
    static int[] run(Commit mode, int crashAfterProcessing) {
        int[] processedCount = new int[RECORDS];
        Long committed = null;                    // null = this group has no committed offset yet
        int processedSoFar = 0;
        boolean crashed = false;
        for (int run = 1; run <= 2; run++) {      // run 2 = the restarted consumer (or a new owner after rebalance)
            long position = committed == null ? 0 : committed;      // auto.offset.reset=earliest for run 1
            while (position < RECORDS) {
                long end = Math.min(RECORDS, position + MAX_POLL_RECORDS);   // poll()
                if (mode == Commit.BEFORE_PROCESSING) committed = end;
                for (long off = position; off < end; off++) {
                    processedCount[(int) off]++;
                    processedSoFar++;
                    if (!crashed && processedSoFar == crashAfterProcessing) { crashed = true; break; }
                }
                if (crashed && run == 1) break;
                if (mode == Commit.AFTER_PROCESSING) committed = end;          // next offset to read
                if (mode == Commit.LAST_OFFSET_BUG) committed = end - 1;      // offset of the last record: wrong
                position = end;
            }
            System.out.printf("  run %d stopped, committed offset = %s%n", run, committed);
        }
        return processedCount;
    }

    static void report(String title, Commit mode, int crashAfter) {
        System.out.println(title);
        int[] c = run(mode, crashAfter);
        List<Integer> dup = new ArrayList<>(), lost = new ArrayList<>();
        for (int i = 0; i < c.length; i++) {
            if (c[i] > 1) dup.add(i);
            if (c[i] == 0) lost.add(i);
        }
        System.out.println("  duplicates " + dup + ", lost " + lost);
    }

    static String startPosition(String reset, Long committed, long logStart, long logEnd) {
        if (committed != null && committed >= logStart && committed <= logEnd) return "resume at " + committed;
        String why = committed == null ? "no committed offset" : "committed " + committed + " is out of range";
        return switch (reset) {
            case "earliest" -> why + " -> start at log start " + logStart;
            case "latest" -> why + " -> start at log end " + logEnd + " (only new records)";
            default -> why + " -> exception: " + (committed == null ? "NoOffsetForPartitionException" : "OffsetOutOfRangeException");
        };
    }

    public static void main(String[] args) {
        report("A. process, then commit (at-least-once); crash after 6 records:", Commit.AFTER_PROCESSING, 6);
        report("B. commit, then process (at-most-once); crash after 6 records:", Commit.BEFORE_PROCESSING, 6);
        report("C. commit record.offset() instead of offset + 1; clean restart:", Commit.LAST_OFFSET_BUG, -1);

        System.out.println("D. where does a consumer start? (log has offsets 120..999, log end offset 1000)");
        for (String reset : List.of("earliest", "latest", "none")) {
            System.out.printf("  %-22s: %s%n", reset + ", new group", startPosition(reset, null, 120, 1000));
        }
        System.out.printf("  %-22s: %s%n", "latest, committed 640", startPosition("latest", 640L, 120, 1000));
        System.out.printf("  %-22s: %s%n", "earliest, committed 50", startPosition("earliest", 50L, 120, 1000));
        System.out.printf("  %-22s: %s%n", "none, committed 50", startPosition("none", 50L, 120, 1000));
        System.out.printf("  %-22s: %d%n", "lag at committed 640", 1000 - 640);
    }
}
```

```output
A. process, then commit (at-least-once); crash after 6 records:
  run 1 stopped, committed offset = 4
  run 2 stopped, committed offset = 10
  duplicates [4, 5], lost []
B. commit, then process (at-most-once); crash after 6 records:
  run 1 stopped, committed offset = 8
  run 2 stopped, committed offset = 10
  duplicates [], lost [6, 7]
C. commit record.offset() instead of offset + 1; clean restart:
  run 1 stopped, committed offset = 9
  run 2 stopped, committed offset = 9
  duplicates [9], lost []
D. where does a consumer start? (log has offsets 120..999, log end offset 1000)
  earliest, new group   : no committed offset -> start at log start 120
  latest, new group     : no committed offset -> start at log end 1000 (only new records)
  none, new group       : no committed offset -> exception: NoOffsetForPartitionException
  latest, committed 640 : resume at 640
  earliest, committed 50: committed 50 is out of range -> start at log start 120
  none, committed 50    : committed 50 is out of range -> exception: OffsetOutOfRangeException
  lag at committed 640  : 360
```

- **A (process, phir commit)**: pehla batch 0–3 commit hua (4). Doosre batch mein 4, 5 process hue, commit se pehle crash. Restart 4 se: 4, 5 **dobara**. Koi loss nahi. Yahi at-least-once hai, aur isi liye consumer idempotent hona chahiye ([misc-02](#/topic/misc-02)).
- **B (commit, phir process)**: doosre batch ka commit (8) processing se pehle ho gaya; 4, 5 ke baad crash. Restart 8 se: 6, 7 kabhi process **nahi** hue. At-most-once.
- **C (off-by-one)**: crash nahi hua, par 10 ki jagah 9 commit hua, toh restart pe offset 9 dobara. Har deploy pe last record ka duplicate: debug karna mushkil bug.
- **D**: naye group ko `earliest` pe log start (120, kyunki retention ne 0–119 hata diye), `latest` pe LEO (1000, sirf naya data), `none` pe exception. Committed offset range mein ho toh `auto.offset.reset` lagta hi nahi. Committed 50 retention se pehle ka hai (out of range), toh reset policy lagi. Lag = 1000 − 640 = 360.

### `auto.offset.reset`: kab lagta hai

Sirf do situations mein: (1) group ka us partition pe **koi committed offset nahi** (naya group, ya offsets expire ho gaye), (2) committed offset **out of range** hai (retention ne woh data delete kar diya). Values: `earliest`, `latest` (default), `none` (exception, tum khud decide karo), aur Kafka 4.x mein `by_duration:<ISO-8601 duration>` jaise `by_duration:PT6H` ("6 ghante pehle se shuru").

Galat chunaav ke results: naya analytics service `latest` ke saath deploy hua → pehle din ka saara historical data skip. Payment consumer ke offsets expire hue aur `earliest` laga → 7 din ka data dobara process (double refunds, agar idempotent nahi). Critical consumers ke liye `none` + alert bhi valid choice hai.

### Seek aur replay

Code se position badalna: `seek(tp, offset)`, `seekToBeginning(tps)`, `seekToEnd(tps)`, aur time se `offsetsForTimes()` (time index wala lookup). Use cases: bug fix ke baad pichhle 2 ghante dobara process karo, ya consumer apne offsets DB mein khud rakhta hai (`ConsumerRebalanceListener.onPartitionsAssigned` mein DB se padh ke `seek`).

```java nocheck
// Replay the last two hours of 'orders' on every assigned partition
consumer.subscribe(List.of("orders"), new ConsumerRebalanceListener() {
    @Override public void onPartitionsRevoked(Collection<TopicPartition> partitions) { }

    @Override public void onPartitionsAssigned(Collection<TopicPartition> partitions) {
        long since = clock.millis() - Duration.ofHours(2).toMillis();
        Map<TopicPartition, Long> query = new HashMap<>();
        partitions.forEach(tp -> query.put(tp, since));
        consumer.offsetsForTimes(query).forEach((tp, found) -> {
            if (found != null) consumer.seek(tp, found.offset());   // first offset with timestamp >= since
            else consumer.seekToEnd(List.of(tp));                    // nothing that new: go to the end
        });
    }
});
```

Ops side pe yahi kaam CLI se, bina code badle. Shart: group **inactive** ho (saare consumers band), warna tool mana kar deta hai. Default **dry run** hai (plan dikhata hai); `--execute` se apply:

```bash
# Preview: move group 'billing' on topic 'orders' to 2026-12-13 08:00 UTC
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group billing \
  --topic orders --reset-offsets --to-datetime 2026-12-13T08:00:00.000Z --dry-run

# Apply it (all consumers of the group must be stopped)
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group billing \
  --topic orders --reset-offsets --to-datetime 2026-12-13T08:00:00.000Z --execute

# Other targets: --to-earliest, --to-latest, --to-offset 500, --shift-by -100, --by-duration PT2H
# Only some partitions: --topic orders:0,2
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group billing \
  --topic orders:0,2 --reset-offsets --shift-by -100 --execute
```

```text
GROUP     TOPIC     PARTITION  NEW-OFFSET
billing   orders    0          48211
billing   orders    1          47930
billing   orders    2          48602
```

### Consumer lag aur monitoring

**Lag = log end offset − committed offset**, per partition. (Precisely, consumer HW tak hi padh sakta hai, aur `read_committed` consumers LSO tak; tools jo "LOG-END-OFFSET" dikhate hain woh consumer ke nazariye se padhne layak end hai.) Group ka lag = saare partitions ka sum, par alert **per partition max** pe bhi lagao, kyunki ek atka hua partition sum mein chhup jaata hai.

```text
$ bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing

GROUP    TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG    CONSUMER-ID                                   HOST          CLIENT-ID
billing  orders  0          48211           48230           19     billing-app-1-3f6a2c1e-9d0b-4f5e-a8a7-1c2d3e4f5a6b  /192.0.2.21   billing-app-1
billing  orders  1          47930           47951           21     billing-app-1-3f6a2c1e-9d0b-4f5e-a8a7-1c2d3e4f5a6b  /192.0.2.21   billing-app-1
billing  orders  2          31877           48644           16767  billing-app-2-7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e  /192.0.2.22   billing-app-2
billing  orders  3          48390           48401           11     billing-app-2-7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e  /192.0.2.22   billing-app-2
```

Partition 2 ka lag 16,767 hai aur baaki 20 ke aas paas: ye "consumers kam hain" wala pattern nahi, ye **ek partition atka hai** wala pattern hai. Sambhav wajah: ek poison record jis pe consumer retry loop mein hai, ya partition 2 pe ek hot key, ya `billing-app-2` ki koi dependency slow. (Same consumer ka partition 3 theek chal raha hai, toh poison record ya hot key zyada likely.)

Monitoring ke tareeke:

- **CLI** (upar): ad-hoc check ke liye. `--describe --state` group ka state aur assignor dikhata hai, `--describe --members` members.
- **Client metrics** (JMX/Micrometer): `records-lag-max` (consumer ke apne partitions mein max lag), `records-lag` per partition. Spring Boot Actuator + Micrometer se Prometheus mein. Dhyan: ye consumer ke andar se aata hai; consumer mara toh metric bhi gayab.
- **Broker-side/external exporters** (Kafka exporter, Burrow, managed services ke dashboards): committed offsets broker se padhte hain, toh consumer down ho tab bhi lag dikhta hai. Alerting ke liye ye behtar.
- **Lag in time** offsets se zyada kaam ka hai: "10,000 records peeche" ka matlab traffic ke hisaab se 2 second ya 2 ghante ho sakta hai. Time lag = abhi − committed offset wale record ka timestamp. Alert: "time lag > 5 min" ya "lag lagatar 15 min se badh raha hai". Aur hamesha check: worst-case lag retention se kaafi kam ho, warna data padhne se pehle delete.

## Partitions kitne aur keys kaun si

Sizing ka formula [hld-18](#/topic/hld-18) mein hai (`partitions ≥ max(T/p, T/c)` + growth headroom). Yahan woh baatein jo tool ke andar se aati hain:

- **Per-partition throughput**: ek partition ek leader broker ki disk/network aur ek consumer thread se bandha hai. Producer side pe ek partition pe tens of MB/s tak jaana aam hai; asli bottleneck aksar **consumer ki per-record processing** (DB call, HTTP call) hoti hai. Isliye consumer ka throughput measure karke partitions nikaalo.
- **Bahut zyada partitions ka kharcha**: har partition replica = open files (har segment ki 3 files), index mmaps, replication fetches, leader election ka kaam. Producer ka batch per partition banta hai, toh partitions zyada aur traffic kam = chhote batches, kharab compression. KRaft ne cluster-wide partition limits kaafi badhaye hain, par "har topic 500 partitions, just in case" galat hai.
- **Consumer parallelism ka ceiling** = partition count (consumer groups mein). Future max pods se kam partitions mat rakho. Counts aise rakho jo kai numbers se divide hon (12, 24, 48, 60), taaki 4, 6 ya 12 consumers pe barabar bantwara ho.

**Key kaise chunein**:

| Requirement | Key | Kyun |
|---|---|---|
| Ek order ke events order mein | `orderId` | Order ke saare events ek partition mein |
| Ek user ke saare actions order mein | `userId` | Per-user ordering, users mein spread |
| Ek account ke ledger entries | `accountId` | Balance updates sequence mein |
| Ordering nahi chahiye (logs, metrics) | `null` | Sticky partitioner, best batching |
| Compacted "latest state" topic | Entity id | Compaction key = latest state ka key |

**Hot partition**: keys ka hash barabar baant-ta hai, par traffic keys mein barabar nahi hota. Ek bada merchant, ek celebrity, ek bot jo ek hi `userId` se hazaron events bhej raha. Pehchaan: broker metrics mein ek partition ka bytes-in baaki se kaafi zyada, aur us partition ka consumer lag akela badh raha. Fixes: key ko zyada granular karo (merchantId ki jagah orderId, agar ordering sirf order level pe chahiye), hot key ko salt karo (`merchant-9#0..7`, consumer side pe us merchant ka order chhodna padega), ya us traffic ko alag topic mein bhejo.

## Java client: producer aur consumer

Plain `kafka-clients` (4.x) ke saath. Ye library ke bina compile nahi hoga, isliye `nocheck`, par APIs current hain.

```java nocheck
import java.time.Duration;
import java.util.*;
import org.apache.kafka.clients.consumer.*;
import org.apache.kafka.clients.producer.*;
import org.apache.kafka.common.errors.WakeupException;
import org.apache.kafka.common.serialization.*;

public class OrdersClient {
    static KafkaProducer<String, String> producer() {
        Properties p = new Properties();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, "broker-1.example.com:9092,broker-2.example.com:9092");
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        p.put(ProducerConfig.ACKS_CONFIG, "all");                 // already the default since 3.0
        p.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);    // already the default since 3.0
        p.put(ProducerConfig.LINGER_MS_CONFIG, 20);               // bigger batches than the default 5 ms
        p.put(ProducerConfig.BATCH_SIZE_CONFIG, 64 * 1024);
        p.put(ProducerConfig.COMPRESSION_TYPE_CONFIG, "lz4");
        p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, 120_000); // total time budget for retries
        return new KafkaProducer<>(p);
    }

    static void publish(KafkaProducer<String, String> producer, String orderId, String json) {
        ProducerRecord<String, String> rec = new ProducerRecord<>("orders", orderId, json); // key = orderId
        rec.headers().add("event-type", "OrderPaid".getBytes());
        producer.send(rec, (meta, ex) -> {                       // runs on the producer's I/O thread
            if (ex != null) log.error("send failed for {}", orderId, ex);
            else log.debug("stored at {}-{}@{}", meta.topic(), meta.partition(), meta.offset());
        });
    }

    static void consume(KafkaConsumer<String, String> consumer) {
        try {
            consumer.subscribe(List.of("orders"));
            while (true) {
                ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
                for (ConsumerRecord<String, String> r : records) {
                    handle(r.key(), r.value());                  // must be idempotent: duplicates happen
                }
                consumer.commitAsync();                          // fast path, no retry
            }
        } catch (WakeupException e) {
            // shutdown: another thread called consumer.wakeup()
        } finally {
            try {
                consumer.commitSync();                           // last commit, with retries
            } finally {
                consumer.close();                                // leaves the group cleanly
            }
        }
    }

    static KafkaConsumer<String, String> consumer() {
        Properties c = new Properties();
        c.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, "broker-1.example.com:9092,broker-2.example.com:9092");
        c.put(ConsumerConfig.GROUP_ID_CONFIG, "billing");
        c.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        c.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        c.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);  // we commit after processing
        c.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        c.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 200);      // keep one batch well under max.poll.interval.ms
        c.put(ConsumerConfig.GROUP_PROTOCOL_CONFIG, "consumer"); // KIP-848 protocol (Kafka 4.0+ brokers)
        return new KafkaConsumer<>(c);
    }
}
```

Shutdown ke liye JVM shutdown hook se `consumer.wakeup()` call karo aur main thread ke khatam hone ka wait karo; `close()` group ko turant batata hai ki consumer ja raha hai, toh rebalance `session.timeout` ka wait kiye bina ho jaata hai. Spring Kafka mein yahi sab `KafkaTemplate`, `@KafkaListener`, listener container `concurrency` aur `AckMode` se hota hai: [spring-15](#/topic/spring-15).

## CLI cheat sheet

Kafka 4.x distribution ke `bin/` scripts. Kafka 4.2 se console tools ke kuch flags rename hue: formatter/reader ke liye `--property` ki jagah `--formatter-property` (consumer) aur `--reader-property` (producer), aur `--consumer-property`/`--producer-property` ki jagah `--command-property`. Purane flags abhi deprecated hain, purane versions pe wahi chalenge.

```bash
# Create a topic: 6 partitions, RF 3, min ISR 2
bin/kafka-topics.sh --bootstrap-server localhost:9092 --create --topic orders \
  --partitions 6 --replication-factor 3 --config min.insync.replicas=2

# Describe it: leader, replicas and ISR per partition
bin/kafka-topics.sh --bootstrap-server localhost:9092 --describe --topic orders

# Change a topic config (here: 3-day retention)
bin/kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type topics \
  --entity-name orders --add-config retention.ms=259200000

# Add partitions (only up; breaks key -> partition mapping for keyed topics)
bin/kafka-topics.sh --bootstrap-server localhost:9092 --alter --topic orders --partitions 12

# Produce keyed records: type  order-1:{"status":"PAID"}
bin/kafka-console-producer.sh --bootstrap-server localhost:9092 --topic orders \
  --reader-property parse.key=true --reader-property key.separator=:

# Consume from the beginning, print key, partition and offset, as group 'debug-cli'
bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic orders \
  --group debug-cli --from-beginning \
  --formatter-property print.key=true --formatter-property print.partition=true \
  --formatter-property print.offset=true

# Groups: list, describe lag, state and members
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing
bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group billing --state

# Latest offset of every partition (--time -2 = earliest)
bin/kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic orders --time -1

# Look inside a segment file on a broker
bin/kafka-dump-log.sh --files /var/lib/kafka/data/orders-0/00000000000000000000.log --print-data-log
```

`--describe --topic orders` ka output kuch aisa:

```text
Topic: orders  TopicId: q3Xh0pTkRZ2b7mY1cW9vLg  PartitionCount: 6  ReplicationFactor: 3  Configs: min.insync.replicas=2
    Topic: orders  Partition: 0  Leader: 1  Replicas: 1,2,3  Isr: 1,2,3  Elr:   LastKnownElr:
    Topic: orders  Partition: 1  Leader: 2  Replicas: 2,3,1  Isr: 2,3,1  Elr:   LastKnownElr:
    Topic: orders  Partition: 2  Leader: 3  Replicas: 3,1,2  Isr: 3,1     Elr:   LastKnownElr:
    Topic: orders  Partition: 3  Leader: 1  Replicas: 1,3,2  Isr: 1,3,2  Elr:   LastKnownElr:
    Topic: orders  Partition: 4  Leader: 2  Replicas: 2,1,3  Isr: 2,1,3  Elr:   LastKnownElr:
    Topic: orders  Partition: 5  Leader: 3  Replicas: 3,2,1  Isr: 3,2,1  Elr:   LastKnownElr:
```

Kaise padhein: leaders brokers 1, 2, 3 mein barabar bikhre hain (achha). `Replicas` ka pehla broker "preferred leader" hai. Partition 2 ka ISR `3,1` hai: broker 2 is partition ke liye peeche hai, ISR 2 = `min.insync.replicas` 2, toh writes abhi chal rahe hain, par ek aur replica gira toh `acks=all` writes reject honge. `Elr`/`LastKnownElr` columns Eligible Leader Replicas (KIP-966) ke hain, jo 4.1 se naye clusters pe default on hai ([misc-02](#/topic/misc-02)).

`--describe --group billing --state`:

```text
GROUP     COORDINATOR (ID)              ASSIGNMENT-STRATEGY  STATE   #MEMBERS
billing   broker-2.example.com:9092 (2)  range                Stable  2
```

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: consumers partitions se zyada

`orders` ke 4 partitions, `billing` group mein 6 consumers. Kya hoga?

**Answer**: 4 consumers ko ek-ek partition, 2 **idle** (koi assignment nahi). Throughput 4 consumers jitna hi. Idle wale bekaar nahi: koi consumer mara toh unhe partition milega. Par scale-out ke liye pods badhana yahan kaam nahi karega; partitions ya consumer ke andar ki parallelism badhao.

### Trap 2: same key, same partition... hamesha?

"Key = orderId hai, toh order ke saare events hamesha ek partition mein aayenge." Sahi?

**Answer**: Tab tak, jab tak **partition count nahi badalta** aur saare producers **same partitioner** use karte hain. 6 → 8 partitions pe lagbhag 75% keys naye partition pe chali jaati hain (upar ka toy), aur purane events purane partition mein pade rehte hain. Aur ek Python service jo default mein alag hash use karti ho, wahi key kisi aur partition mein bhej sakti hai. Saath mein producer pe explicit `partition` set karna ya custom partitioner bhi mapping tod sakta hai.

### Trap 3: offset commit pehle, processing baad mein

Consumer `poll()` karta hai, `commitSync()` karta hai, phir records process karta hai. Teesre record pe pod OOM se mar gaya. Restart pe?

**Answer**: Batch ke baaki records **kabhi process nahi honge**: commit pehle ho chuka tha, restart wahan se shuru hota hai. Ye at-most-once hai (toy ka case B). Auto commit + doosre thread pe processing bhi chupke se yahi karta hai. Fix: process karo, phir commit, aur consumer ko idempotent banao.

### Trap 4: slow batch aur rebalance storm

Har record pe ek external API call 2 s leti hai, `max.poll.records` = 500 (default). Kya hoga?

**Answer**: Ek batch = ~1000 s, jo `max.poll.interval.ms` (5 min) se bahut zyada hai. Consumer agla `poll()` time pe nahi karta, group se nikala jaata hai, rebalance hota hai, partition doosre consumer ko jaata hai jo **wahi batch** last committed offset se dobara shuru karta hai, aur woh bhi time out hota hai. Lag badhta jaata hai, duplicates bante jaate hain, group baar-baar rebalance mein. Heartbeat thread chal raha tha, isliye `session.timeout` ne kuch nahi pakda. Fix: `max.poll.records` chhota (jaise 50), processing tez (batch API, async I/O), ya `max.poll.interval.ms` badhao; aur commit ke time `CommitFailedException` aaye toh samjho ye hi hua. Detail [misc-02](#/topic/misc-02).

### Trap 5: compaction ne purani value kab hatayi?

Compacted topic `user-profile` mein `user-7` ki nayi value likhi. Naya consumer turant shuru se padhta hai. Kya use `user-7` ki sirf latest value dikhegi?

**Answer**: Zaroori nahi. Compaction background mein, sirf closed segments pe, aur dirty ratio cross hone pe hota hai. Nayi value active segment mein hai, purani shayad abhi compact nahi hui. Consumer ko dono milengi, order mein, aur "last wins" se state sahi banegi. Compaction space bachata hai, real-time dedupe nahi karta. Tombstone bhi `delete.retention.ms` tak dikhta rehta hai.

### Trap 6: ek partition atka, baaki ka kya?

Partition 2 pe ek poison record hai jis pe consumer infinite retry kar raha hai. Baaki partitions ka kya?

**Answer**: Jo partitions **doosre consumers** ke paas hain, woh normally chalte rehte hain: partitions independent logs hain, aur ek partition ka atakna doosre ko block nahi karta. Lag sirf partition 2 pe badhega (jaisa CLI output mein dikha). Lekin agar wahi consumer kai partitions sambhal raha hai aur ek hi thread pe retry loop mein atka hai, toh **us consumer ke** saare partitions ruk jaate hain; aur retry itna lamba ho ki `max.poll.interval.ms` cross ho jaaye toh rebalance. Fix: limited retries, phir DLQ ([misc-02](#/topic/misc-02), [spring-15](#/topic/spring-15)).

### Trap 7: consumer 10 din band raha

`reports` group ka akela consumer 10 din band tha. Topic ki retention 14 din hai. Wapas start hua, `auto.offset.reset=latest`. Kya hoga?

**Answer**: Group empty tha, toh 7 din (`offsets.retention.minutes` = 10080) baad uske committed offsets **expire** ho gaye. Data abhi bhi disk pe hai (14 din retention), par committed offset nahi, toh `latest` laga aur consumer seedha end pe chala gaya: 10 din ka data **chupchaap skip**. Fix: critical groups ke liye `offsets.retention.minutes` retention ke barabar ya zyada, ya `auto.offset.reset=none` + alert, ya restart se pehle offsets CLI se set karo.

### Trap 8: retention 1 ghanta, data 7 din

Low-traffic topic pe `retention.ms` = 1 ghanta set kiya. Ek din baad bhi purane records dikh rahe hain. Bug?

**Answer**: Nahi. Retention poore **closed segments** pe lagti hai, aur active segment tab tak roll nahi hota jab tak woh `segment.bytes` (1 GiB) tak na bhare ya `segment.ms` (7 din) na beete. Low traffic pe saara data ek hi active segment mein hai, jo delete nahi ho sakta. Short retention ke saath `segment.ms` bhi chhota karo (jaise 1 ghanta).

## Quick recap

- Kafka 4.x **sirf KRaft**: controllers ka Raft quorum (3 ya 5), metadata `__cluster_metadata` log mein, brokers use fetch karke metadata image rakhte hain aur heartbeat bhejte hain. ZooKeeper 4.0 mein gaya; production mein dedicated controllers.
- Partition = segments (`.log`, `.index`, `.timeindex`), naam = base offset. Lookup: segment ka floor → sparse index binary search → chhota scan. Index ~har 4 KB pe ek entry.
- Tez kyun: sequential append, OS page cache (chhota heap), zero-copy `sendfile` (TLS pe fayda kam), batching + batch-level compression.
- Retention poore closed segments pe (`retention.ms` 7 din default, `retention.bytes` per partition). Compaction: key ka latest, offsets same, active segment skip, tombstones `delete.retention.ms` tak.
- Keyed record → `toPositive(murmur2(key)) % numPartitions`. Null key → sticky partitioner. Partitions badhaye toh keys hilti hain (6 → 12 pe ~50%, 6 → 8 pe ~75%).
- Producer: `linger.ms` default 5 (4.0 se), `batch.size` 16 KiB, `buffer.memory` 32 MiB, compression `lz4`/`zstd` throughput ke liye.
- Consumer: single-threaded poll loop; `max.poll.records` 500, `max.poll.interval.ms` 5 min; coordinator = `__consumer_offsets` ke partition ka leader.
- Assignors: Range (per topic, imbalance), RoundRobin (balanced, sab hilta hai), (Cooperative)Sticky (balanced + kam moves). Naya protocol: broker-side `uniform`/`range`.
- Committed offset = next to read (offset + 1). Commit after processing = at-least-once; before = at-most-once. Auto commit `poll()` ke andar hota hai.
- `auto.offset.reset` sirf tab jab committed offset na ho ya out of range ho; empty group ke offsets 7 din mein expire.
- Lag = end offset − committed, per partition dekho, time mein socho, retention se kam rakho. Reset: `kafka-consumer-groups.sh --reset-offsets ... --execute` (group band ho).

::: card
@q Kafka 4.x mein ZooKeeper ki jagah kya hai aur woh kaise kaam karta hai?
@a KRaft. 3 ya 5 controller nodes ka Raft quorum, jismein ek active controller (Raft leader) hai. Saara metadata (topics, partition leaders, ISR, configs, brokers) `__cluster_metadata` naam ke replicated log mein append hota hai. Brokers is log ko fetch karke apni in-memory metadata image update rakhte hain aur active controller ko heartbeat bhejte hain; heartbeat band toh broker fenced aur uske partitions ke naye leaders ISR se. Kafka 4.0 se ZooKeeper mode hai hi nahi.
:::

::: card
@q Combined mode aur dedicated controllers mein kya farak hai, production mein kya chunoge?
@a Combined mode mein ek process `process.roles=broker,controller` dono kaam karta hai: kam nodes, par broker ka load (GC, disk, network) controller ko slow kar sakta hai. Dedicated mein controllers alag nodes pe sirf metadata sambhalte hain. Production mein dedicated (3 ya 5 controllers), dev/CI/chhote clusters mein combined.
:::

::: card
@q Broker disk pe ek partition kaise store hota hai?
@a `<topic>-<partition>` folder mein segments. Har segment ki teen files: `.log` (record batches), `.index` (sparse offset → byte position), `.timeindex` (timestamp → offset). File ka naam segment ka base offset hai, 20 digits. Sabse naya active segment hai jismein append hota hai; `segment.bytes` (1 GiB) ya `segment.ms` (7 din) pe roll hota hai. Retention aur compaction sirf closed segments pe.
:::

::: card
@q Broker offset N wala record kaise dhoondhta hai?
@a Teen step: (1) segments base offset se sorted hain, floor lookup se woh segment jiska base offset ≤ N; (2) us segment ke sparse index mein binary search: sabse badi entry jiska offset ≤ N, jo byte position deti hai; (3) wahan se `.log` scan karke N tak. Index har ~4 KB (`index.interval.bytes`) pe ek entry hai, toh scan chhota aur index mmap mein fit.
:::

::: card
@q Kafka itna fast kyun hai? Mechanism ke saath batao.
@a Sequential append-only writes (disk seek nahi). OS page cache: broker apna bada cache nahi rakhta, tail consumers memory se padhte hain, heap chhota. Zero-copy: `FileChannel.transferTo` = Linux `sendfile`, data page cache se seedha socket tak bina JVM copy ke (TLS on ho toh ye fayda kam). Batching aur batch-level compression jo broker decompress nahi karta. Aur partitions se horizontal scale.
:::

::: card
@q Retention kaise kaam karti hai aur data `retention.ms` se zyada der kyun reh sakta hai?
@a `cleanup.policy=delete` mein broker har 5 min check karta hai, aur jis closed segment ka newest record `retention.ms` se purana ho ya partition `retention.bytes` se bada ho, woh poora segment delete karta hai. Active segment delete nahi hota, aur woh `segment.bytes`/`segment.ms` pe hi roll hota hai, toh low-traffic topic pe data retention se kaafi lamba reh sakta hai. Short retention ke saath `segment.ms` bhi chhota rakho.
:::

::: card
@q Log compaction kya hai aur tombstone kya karta hai?
@a `cleanup.policy=compact` mein background cleaner har key ka sirf latest record rakhta hai; offsets nahi badalte, bas gaps aate hain. Sirf closed segments aur dirty ratio (`min.cleanable.dirty.ratio`) cross hone pe, toh purani values kuch der dikh sakti hain. Tombstone = key ke saath null value = delete; tombstone khud `delete.retention.ms` (1 din) tak rehta hai taaki peeche chal rahe consumers bhi delete dekh lein. Use: changelog/latest-state topics, `__consumer_offsets`.
:::

::: card
@q Producer key se partition kaise chunta hai, aur key null ho toh?
@a Partition explicitly diya ho toh wahi. Key ho toh `toPositive(murmur2(serializedKey)) % numPartitions`, toh same key hamesha same partition (jab tak count na badle). Key null ho toh sticky partitioner: ek partition mein `batch.size` bhar jaane tak records, phir agla; adaptive mode slow brokers ko kam chunta hai. Isse bade batches aur barabar load milta hai.
:::

::: card
@q Keyed topic mein partitions badhane se kya toot-ta hai?
@a Key → partition mapping, kyunki `hash % N` badal jaata hai: 6 se 12 pe lagbhag aadhi keys, 6 se 8 pe lagbhag 75% keys naye partition pe. Purane events purane partition mein aur naye events naye mein, toh per-key ordering transition mein toot sakti hai, aur compacted topic mein ek key ki do latest values ban sakti hain. Partitions kam nahi ho sakte. Isliye count shuru mein growth ke saath socho, ya naya topic bana ke migrate karo.
:::

::: card
@q `linger.ms` aur `batch.size` kya karte hain, Kafka 4.0 mein kya badla?
@a Producer har partition ke liye memory mein batch banata hai. `batch.size` (16 KiB) batch ka max size, `linger.ms` batch bharne ke liye kitna rukna. Bade batches = kam requests, behtar compression, zyada throughput, thodi zyada latency. Kafka 4.0 ne `linger.ms` default 0 se 5 ms kiya. Throughput ke liye `linger.ms` 10–50, `batch.size` 64 KiB+, aur `lz4`/`zstd` compression.
:::

::: card
@q Consumer ka `poll()` andar se kya karta hai aur `max.poll.interval.ms` kya hai?
@a Assigned partitions ke leaders ko fetch bhejta hai (`fetch.min.bytes`/`fetch.max.wait.ms` se long poll), data buffer karta hai, aur max `max.poll.records` (500) records deta hai; agla fetch background mein pehle se. Auto commit bhi poll ke andar hota hai. `max.poll.interval.ms` (5 min) do polls ke beech ka max gap hai; cross hua toh consumer group se nikal diya jaata hai aur rebalance hota hai. KafkaConsumer thread-safe nahi; doosre thread se sirf `wakeup()`.
:::

::: card
@q Group coordinator kaun hota hai aur classic protocol mein assignment kaun karta hai?
@a `hash(group.id) % 50` se `__consumer_offsets` ka ek partition chuna jaata hai; uska leader broker us group ka coordinator hai aur group ke offsets bhi wahi likhta hai. Classic protocol mein consumers JoinGroup bhejte hain, coordinator ek consumer ko leader banata hai, leader client-side assignor chala ke SyncGroup se assignment deta hai. Naye KIP-848 protocol mein assignment broker khud karta hai.
:::

::: card
@q Range, RoundRobin aur CooperativeSticky assignors mein farak?
@a Range har topic ko alag baant-ta hai, pehle consumers ko extra partition: bahut topics pe imbalance, par same partition number ek consumer pe (co-partitioning). RoundRobin saare topic-partitions patte ki tarah baant-ta hai: balanced, par har change pe bahut moves. Sticky balanced rehte hue partitions wahin rakhta hai jahan the: kam moves; Cooperative version rebalance mein sirf moving partitions revoke karta hai. Classic default list `[Range, CooperativeSticky]` hai.
:::

::: card
@q Committed offset aur position mein kya farak hai? Kaunsa number commit karte hain?
@a Position consumer ke andar ka pointer hai (agla record jo poll dega), memory mein. Committed offset group ka durable bookmark hai `__consumer_offsets` mein, jahan se restart ya naya owner shuru karta hai. Convention: commit = last processed offset + 1, yaani agla jo padhna hai. `record.offset()` commit kiya toh har restart pe last record duplicate.
:::

::: card
@q Auto commit kaise kaam karta hai aur ye kab message lose karta hai?
@a `enable.auto.commit=true` pe har `poll()` ke andar, agar `auto.commit.interval.ms` (5 s) beet gaya, consumer current position commit karta hai, yaani pichhle poll ke records. Agar processing usi thread mein agle poll se pehle ho jaati hai toh ye at-least-once hai (crash pe kuch seconds ka kaam dobara). Agar records doosre thread ko de ke turant poll kiya, toh pending records commit ho jaate hain aur crash pe lost.
:::

::: card
@q `commitSync` aur `commitAsync` kab use karoge?
@a `commitSync` broker ke jawab tak block karta hai aur retriable errors pe retry karta hai; `commitAsync` block nahi karta aur retry nahi karta (warna purana commit naye ko overwrite kar sakta hai). Pattern: loop mein `commitAsync`, shutdown pe `finally` mein `commitSync`, aur rebalance revoke callback mein `commitSync`.
:::

::: card
@q `auto.offset.reset` kab lagta hai aur kaun si values hain?
@a Sirf tab jab group ka us partition pe committed offset nahi hai (naya group ya offsets expire) ya committed offset out of range hai (retention ne delete kar diya). `earliest` = log start, `latest` (default) = end, sirf naya data, `none` = exception, aur Kafka 4.x mein `by_duration:PT6H` jaisa. Trap: empty group ke offsets `offsets.retention.minutes` (7 din) mein expire hote hain, phir `latest` chupchaap data skip karta hai.
:::

::: card
@q Consumer group ke offsets kisi time pe reset kaise karoge?
@a Saare consumers band karo (group inactive hona chahiye), phir `kafka-consumer-groups.sh --group billing --topic orders --reset-offsets --to-datetime 2026-12-13T08:00:00.000Z` pehle dry run (default) mein plan dekho, phir `--execute`. Aur options: `--to-earliest`, `--to-latest`, `--to-offset`, `--shift-by -100`, `--by-duration PT2H`. Code se: `offsetsForTimes()` + `seek()` partition assign hone pe.
:::

::: card
@q Consumer lag kya hai aur production mein kaise monitor karoge?
@a Lag = partition ka end offset − group ka committed offset. Per partition dekho, sum mein ek atka partition chhup jaata hai. Ad-hoc `kafka-consumer-groups.sh --describe`; dashboards ke liye client metric `records-lag-max` aur broker-side exporter (Kafka exporter, Burrow) jo consumer down ho tab bhi lag dikhaye. Alert time-lag pe ya "lag lagatar badh raha hai" pe, aur worst-case lag retention se kaafi kam rakho.
:::

::: quiz
@q Kafka 4.x cluster mein topic ka leader election aur ISR changes kaun record karta hai?
@options
- ZooKeeper ensemble
- Har partition ka leader broker apne log mein
- Group coordinator, `__consumer_offsets` mein
- Active KRaft controller, `__cluster_metadata` log mein
@answer 4
@explain Kafka 4.0 se ZooKeeper mode hai hi nahi. Metadata changes active controller (Raft leader) decide karta hai aur metadata log mein likhta hai; brokers use fetch karte hain. Group coordinator sirf consumer groups aur offsets sambhalta hai.
:::

::: quiz
@q Ek segment file ka naam `00000000000003481206.log` hai. Isse kya pata chalta hai?
@options
- Segment mein 3,481,206 records hain
- Segment 3,481,206 bytes ka hai
- Segment ka pehla record offset 3,481,206 pe hai
- Segment 3,481,206 ms pehle bana tha
@answer 3
@explain Segment file ka naam uska base offset hota hai, 20 digits zero-padded. Isi se broker floor lookup karke kisi offset ka segment dhoondhta hai.
:::

::: quiz
@q Topic ki `retention.ms` 1 ghanta hai, par traffic itna kam hai ki saara data ek hi segment mein hai (`segment.ms` default). 1 din baad kya hoga?
@options
- Purana data 1 ghante baad delete ho chuka hoga
- Data abhi bhi dikhega, kyunki active segment delete nahi hota aur woh abhi roll nahi hua
- Broker topic ko read-only kar dega
- Records ek ek karke delete hote hain, toh sirf last 1 ghante ka data bachega
@answer 2
@explain Retention poore closed segments pe lagti hai. Active segment `segment.bytes` (1 GiB) ya `segment.ms` (7 din) pe hi roll hota hai, toh tab tak kuch delete nahi hoga. Record-level deletion Kafka mein nahi hai.
:::

::: quiz
@q Keyed topic ke partitions 6 se 12 kiye (Kafka ka default murmur2 partitioner). Lagbhag kitni keys ka partition badlega?
@options
- 0%, keys apne partition pe hi rehti hain
- Lagbhag 100%
- Lagbhag 17%
- Lagbhag 50%
@answer 4
@explain Key wahin rehti hai jab `h % 12 == h % 6`, yaani jab `h % 12 < 6`: aadhe hashes. 6 se 8 pe ye lagbhag 75% ho jaata hai. Purane events purane partition mein rehte hain, isliye per-key ordering transition mein toot sakti hai.
:::

::: quiz
@q Producer record ki key `null` hai aur `partitioner.class` set nahi hai. Kafka 4.x Java client partition kaise chunega?
@options
- Hamesha partition 0
- Har record ke liye random partition
- Sticky: ek partition mein `batch.size` bhar jaane tak records, phir doosra partition
- Strict round-robin, har record agle partition mein
@answer 3
@explain Built-in partitioner null key ke liye uniform sticky partitioning karta hai (KIP-794), jo bade batches banata hai aur adaptive mode mein slow brokers se bachta hai. Strict round-robin `RoundRobinPartitioner` se milta hai, jo batching kharab karta hai.
:::

::: quiz
@q Ek consumer group ke 3 consumers hain aur 2 topics, har ek mein 4 partitions. Group `RangeAssignor` use karta hai. Sabse zyada partitions wale consumer ke paas kitne honge?
@options
- 4
- 3
- 2
- 8
@answer 1
@explain Range har topic ko alag baant-ta hai: 4 partitions / 3 consumers = 1 each, aur pehle consumer ko 1 extra. Dono topics mein wahi pehla consumer extra le leta hai, toh usko 2 + 2 = 4, baaki ko 2-2. RoundRobin yahan 3, 3, 2 deta.
:::

::: quiz
@q Consumer ne offsets 0 se 41 tak process kiye. Is partition ke liye kaunsa offset commit karna chahiye?
@options
- 42
- 41
- 40
- 0, kyunki commit group level pe hota hai
@answer 1
@explain Committed offset = agla offset jo padhna hai = last processed + 1. 41 commit kiya toh restart pe offset 41 dobara process hoga.
:::

::: quiz
@q Consumer har `poll()` ke turant baad `commitSync()` karta hai aur uske baad records process karta hai. Processing ke beech crash hua. Restart pe kya hoga?
@options
- Poora batch dobara process hoga (duplicates)
- Kuch nahi badlega, Kafka per-record ack track karta hai
- Batch ke baaki unprocessed records skip ho jaayenge (loss)
- Consumer crash se pehle ka offset broker se automatically rollback kara lega
@answer 3
@explain Commit processing se pehle ho gaya, toh restart committed offset (batch ke baad) se shuru hota hai: at-most-once. Kafka consumer groups per-record ack track nahi karte, sirf per-partition committed offset.
:::

::: quiz
@q `reports` group 10 din band raha. Topic retention 14 din hai, broker ka `offsets.retention.minutes` default (7 din), consumer pe `auto.offset.reset=latest`. Wapas start hone pe consumer kahan se padhega?
@options
- Last committed offset se, kyunki data abhi bhi disk pe hai
- Log ke shuru se
- Log ke end se, beech ka data skip karke
- Consumer start hi nahi hoga
@answer 3
@explain Empty group ke offsets 7 din baad expire ho gaye. Committed offset na hone pe `auto.offset.reset` lagta hai, aur `latest` end pe le jaata hai, toh 10 din ka data chupchaap skip. `earliest` hota toh shuru se, `none` hota toh exception.
:::

::: quiz
@q `kafka-consumer-groups.sh --describe` mein partition 2 ka lag 16,000 hai aur group ke baaki partitions ka lag 20 ke aas paas. Sabse sambhav wajah?
@options
- Poore group mein consumers kam hain
- Partition 2 pe kuch atka hai: poison record pe retry loop, hot key, ya us consumer ki slow dependency
- Broker ka page cache khaali hai
- Topic ki retention bahut lambi hai
@answer 2
@explain Consumers kam hon toh lag saare partitions pe badhta. Ek partition ka akela lag us partition ke specific problem ki taraf ishara karta hai. Isliye lag per partition monitor karo, sirf group ka sum nahi.
:::
