# Kafka II: ordering, delivery semantics, rebalancing

[misc-01](#/topic/misc-01) mein Kafka ki mashinari dekhi: partitions, segments, partitioner, consumer groups aur offsets. Ab woh sawaal jo SDE-2 interview mein Kafka ka asli imtihaan hote hain: "order ke events ulte kyun aaye?", "`acks=all` laga tha, phir bhi data kaise gaya?", "exactly-once ka matlab mera DB ek hi baar update hoga?", "deploy ke time consumers 2 minute ruk kyun jaate hain?". Is chapter mein: ordering kahan tak guaranteed hai aur kaise toot-ti hai, durability (`acks`, ISR, `min.insync.replicas`, unclean election), idempotent producer andar se (producer id, epoch, sequence numbers), transactions aur last stable offset, exactly-once ki asli seema, rebalancing (eager vs cooperative vs Kafka 4.x ka naya consumer protocol), rebalance listeners, failure patterns, aur share groups ("queues for Kafka"). [hld-18](#/topic/hld-18) ne semantics ka overview diya tha aur [spring-15](#/topic/spring-15) ne Spring ka retry/DLT setup; yahan mechanism hai, jise tum whiteboard pe samjha sako. Saare `java run` toys JDK 25 pe chalaye gaye hain; versions as of Dec 2026 (Kafka 4.4.0 latest).

## Ordering: guarantee kahan tak hai

### Ek line ki guarantee

**Kafka ek partition ke andar order guarantee karta hai, partitions ke beech nahi.** Ek partition mein jo record pehle append hua, uska offset chhota hai, aur har consumer use pehle padhega. Do partitions ke records ka aapas mein koi order nahi: consumer A partition 0 ka offset 900 padh raha ho aur consumer B partition 1 ka offset 12, dono "sahi" hain.

Iska seedha nateeja:

- **Per-entity ordering** chahiye (ek order ke events, ek account ki entries) toh **key = entity id**. Same key → same partition → order bacha ([misc-01](#/topic/misc-01) mein murmur2 dekha).
- **Global ordering** (poore topic mein) chahiye toh sirf **1 partition**, yaani parallelism 1 aur throughput ek partition jitna. Practically kabhi-kabhi hi chahiye; aksar requirement per-entity hoti hai. Interview mein ye clarify karna hi signal hai.
- **Ordering vs parallelism** ka trade-off: key jitni granular (orderId > customerId > merchantId), parallelism utni zyada aur hot partition ka risk utna kam; key jitni moti, ordering ka scope utna bada.

### Order kahan-kahan toot-ta hai

| Jagah | Kaise | Fix |
|---|---|---|
| Producer retries | Batch 1 fail, batch 2 (already in flight) succeed, batch 1 retry → log mein 2, 1 | Idempotent producer (default on) |
| Partition count badla | Key ka partition badla, purane events purane partition mein | Count pehle se socho / naye topic pe migrate ([misc-01](#/topic/misc-01)) |
| Key badli | Event ki key `customerId` se `orderId` kar di, ya ek event type alag key se bheja | Ek entity ke saare events ek hi key se |
| Alag producers | Do services same entity ke events alag time pe bhejti hain | Ek entity ka ek owner producer, ya consumer side pe version check |
| Consumer ke andar thread pool | `poll()` ke records pool mein daale, order gaya | Key-based worker queues (neeche) |
| Retry topic | Fail record retry topic mein, same key ka agla record aage | Blocking retry, ya version check ([spring-15](#/topic/spring-15)) |

### Producer retries aur `max.in.flight.requests.per.connection`

Producer ek broker connection pe ek saath kai requests "in flight" rakh sakta hai (`max.in.flight.requests.per.connection`, default 5): jawab aane se pehle agli bhej do, taaki network idle na rahe. Ab socho: batch 1 (PAID) leader change ki wajah se fail hua, batch 2 (SHIPPED) already bheja ja chuka tha aur naye leader pe likh gaya, phir batch 1 ka retry likha gaya. Log mein SHIPPED pehle, PAID baad mein.

Purana fix tha `max.in.flight.requests.per.connection=1` (ek waqt pe ek request, throughput kam). **Ab ye zaroori nahi**: idempotent producer (Kafka 3.0 se default on) ke saath broker har batch ka sequence number check karta hai aur out-of-order batch reject karta hai, toh 5 tak in-flight requests ke saath bhi per-partition order bachta hai. Toy neeche idempotence section mein (cases C aur D).

### Consumer ke andar parallelism, per-key order ke saath

Ek consumer ek thread hai. Agar per-record kaam slow hai (HTTP call, DB write) aur partitions badhana option nahi, toh consumer ke andar workers lagao, **par key ke hisaab se**: same key ke records hamesha same worker ki queue mein. Ek worker apni queue FIFO process karta hai, toh har key ka order bacha, aur alag keys parallel chalti hain.

Doosri problem commit ki hai: workers out of order khatam karte hain. Offset 5 ho gaya par 3 abhi chal raha hai, toh 6 commit nahi kar sakte (crash pe 3 kho jaayega). Rule: **commit = sabse chhota offset jo abhi khatam nahi hua** (contiguous done prefix ke baad wala). Toy mein dono:

```java run
import java.util.*;
import java.util.concurrent.*;

public class Main {
    record Rec(long offset, String key, int version) {}

    // Tracks which offsets are done and returns the highest offset that is safe to commit
    static class CommitTracker {
        private final TreeSet<Long> done = new TreeSet<>();
        private long next;                                   // every offset below this is done

        CommitTracker(long start) { next = start; }

        synchronized long complete(long offset) {
            done.add(offset);
            while (done.remove(next)) next++;                // advance over a contiguous done prefix
            return next;                                     // commit this value (next offset to read)
        }
    }

    public static void main(String[] args) throws Exception {
        List<Rec> batch = new ArrayList<>();                 // one poll(): 5 keys, 6 versions each, interleaved
        for (int v = 1; v <= 6; v++) for (String k : List.of("acct-1", "acct-2", "acct-3", "acct-4", "acct-5")) {
            batch.add(new Rec(batch.size(), k, v));
        }

        int workers = 3;
        List<BlockingQueue<Rec>> queues = new ArrayList<>();
        Map<String, List<Integer>> seen = new ConcurrentHashMap<>();
        Map<String, String> workerOfKey = new ConcurrentSkipListMap<>();
        List<Thread> threads = new ArrayList<>();
        Rec poison = new Rec(-1, "", 0);
        for (int w = 0; w < workers; w++) {
            BlockingQueue<Rec> q = new LinkedBlockingQueue<>();
            queues.add(q);
            String name = "worker-" + w;
            Thread t = new Thread(() -> {
                try {
                    for (Rec r = q.take(); r != poison; r = q.take()) {
                        seen.computeIfAbsent(r.key(), k -> Collections.synchronizedList(new ArrayList<>())).add(r.version());
                        workerOfKey.put(r.key(), name);
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, name);
            threads.add(t);
            t.start();
        }

        for (Rec r : batch) queues.get(Math.floorMod(r.key().hashCode(), workers)).put(r);   // same key -> same queue
        for (BlockingQueue<Rec> q : queues) q.put(poison);
        for (Thread t : threads) t.join();

        for (String key : new TreeSet<>(seen.keySet())) {
            System.out.println(key + " on " + workerOfKey.get(key) + " saw versions " + seen.get(key));
        }

        CommitTracker tracker = new CommitTracker(0);
        long[] completionOrder = {0, 2, 1, 4, 5, 3};          // workers finish out of order
        for (long off : completionOrder) {
            System.out.println("offset " + off + " done -> safe to commit " + tracker.complete(off));
        }
    }
}
```

```output
acct-1 on worker-0 saw versions [1, 2, 3, 4, 5, 6]
acct-2 on worker-1 saw versions [1, 2, 3, 4, 5, 6]
acct-3 on worker-2 saw versions [1, 2, 3, 4, 5, 6]
acct-4 on worker-0 saw versions [1, 2, 3, 4, 5, 6]
acct-5 on worker-1 saw versions [1, 2, 3, 4, 5, 6]
offset 0 done -> safe to commit 1
offset 2 done -> safe to commit 1
offset 1 done -> safe to commit 3
offset 4 done -> safe to commit 3
offset 5 done -> safe to commit 3
offset 3 done -> safe to commit 6
```

- 5 keys, 3 workers: `acct-1` aur `acct-4` dono `worker-0` pe, par har key ne versions 1 se 6 order mein dekhe, chahe workers parallel chal rahe the. (Worker ka choice `String.hashCode` pe hai, toh deterministic.)
- Commit tracker: offset 2 khatam hua par 1 nahi, toh commit 1 pe ruka. 1 aate hi 3 (0, 1, 2 done). 4 aur 5 khatam hue par 3 nahi, toh 3 pe ruka; 3 aate hi seedha 6.

Real libraries (jaise Confluent ka parallel consumer) yahi karti hain, saath mein per-partition pause/resume (backpressure) aur rebalance pe in-flight kaam ka hisaab. Khud likho toh rebalance pe dhyan: revoke hone se pehle workers drain karo ya un partitions ka kaam chhod do, warna naya owner aur purana worker ek hi record ek saath chalayenge.

## Durability: `acks`, ISR aur `min.insync.replicas`

### Kab "write ho gaya" maana jaaye

Producer ka `acks` decide karta hai ki leader kab success bole:

| `acks` | Success kab | Kab data jaata hai |
|---|---|---|
| `0` | Producer wait nahi karta | Network glitch, broker down: kuch bhi. Pata bhi nahi chalta |
| `1` | Leader ne apne log mein likha | Leader followers ke copy karne se pehle mara |
| `all` / `-1` | Saare **current ISR** members ne likha | ISR sirf leader tak sikud gaya tha aur leader ki disk gayi (agar `min.insync.replicas=1`) |

Broker/topic ka **`min.insync.replicas`** (default **1**) `acks=all` ki asli taakat hai: ISR isse chhota ho toh `acks=all` write **reject** (`NOT_ENOUGH_REPLICAS`), producer retry karta rehta hai `delivery.timeout.ms` (default 2 min) tak. Durability ke liye availability chhodi. `acks=0` ya `1` wale producers pe `min.insync.replicas` lagta hi nahi.

Kafka 3.0 se producer defaults `acks=all` aur `enable.idempotence=true` hain. Par **`min.insync.replicas` ka default abhi bhi 1** hai, aur topic/broker ka `default.replication.factor` bhi 1. Isliye "default se hi durable hai" galat hai: RF 3 aur `min.insync.replicas=2` khud set karna padta hai.

Toy: teen replicas (b1 leader), aur chaar setups mein leader marta hai:

```java run
import java.util.*;

public class Main {
    // One partition with three replicas. The leader decides when a write counts as acknowledged.
    static class Partition {
        final Map<String, List<String>> logs = new TreeMap<>();
        final Set<String> isr = new TreeSet<>();
        String leader;
        final String acks;
        final int minIsr;
        final List<String> acked = new ArrayList<>();

        Partition(String acks, int minIsr) {
            this.acks = acks;
            this.minIsr = minIsr;
            for (String r : List.of("b1", "b2", "b3")) { logs.put(r, new ArrayList<>()); isr.add(r); }
            leader = "b1";
        }

        void produce(String msg) {
            if (acks.equals("all") && isr.size() < minIsr) {
                System.out.println("  produce " + msg + ": NOT_ENOUGH_REPLICAS (ISR " + isr + " < min.insync.replicas "
                        + minIsr + "), producer keeps retrying");
                return;
            }
            logs.get(leader).add(msg);
            if (acks.equals("all")) {                     // wait until every ISR member has it
                for (String r : isr) if (!r.equals(leader) && !logs.get(r).contains(msg)) logs.get(r).add(msg);
            }
            acked.add(msg);
        }

        void followersCatchUp(String... replicas) {       // replication that happened in the background
            for (String r : replicas) logs.put(r, new ArrayList<>(logs.get(leader)));
        }

        void leaderDies(boolean uncleanAllowed) {
            String dead = leader;
            isr.remove(dead);
            Optional<String> next = isr.stream().findFirst();
            if (next.isPresent()) {
                leader = next.get();
                System.out.println("  " + dead + " dies -> " + leader + " (in ISR) becomes leader");
            } else if (uncleanAllowed) {
                leader = logs.keySet().stream().filter(r -> !r.equals(dead)).findFirst().orElseThrow();
                System.out.println("  " + dead + " dies, ISR empty -> UNCLEAN election of " + leader);
            } else {
                leader = null;
                System.out.println("  " + dead + " dies, ISR empty -> partition OFFLINE until an ISR replica returns");
            }
        }

        void report() {
            if (leader == null) { System.out.println("  acked " + acked + ", readable: nothing (offline)"); return; }
            List<String> lost = new ArrayList<>(acked);
            lost.removeAll(logs.get(leader));
            System.out.println("  acked " + acked + ", new leader has " + logs.get(leader) + ", LOST " + lost);
        }
    }

    public static void main(String[] args) {
        System.out.println("1. acks=1");
        Partition p1 = new Partition("1", 1);
        p1.produce("m1");
        p1.followersCatchUp("b2", "b3");
        p1.produce("m2");
        p1.produce("m3");                                   // acked by b1 alone, followers not there yet
        p1.leaderDies(false);
        p1.report();

        System.out.println("2. acks=all, min.insync.replicas=2, ISR {b1,b2,b3}");
        Partition p2 = new Partition("all", 2);
        for (String m : List.of("m1", "m2", "m3")) p2.produce(m);
        p2.leaderDies(false);
        p2.report();

        System.out.println("3. acks=all, min.insync.replicas=1, followers fell out of ISR");
        Partition p3 = new Partition("all", 1);
        p3.produce("m1");
        p3.isr.removeAll(List.of("b2", "b3"));             // slow for > replica.lag.time.max.ms
        p3.produce("m2");
        p3.produce("m3");                                   // 'all' of ISR = just the leader
        p3.leaderDies(true);
        p3.report();

        System.out.println("4. same as 3, but min.insync.replicas=2");
        Partition p4 = new Partition("all", 2);
        p4.produce("m1");
        p4.isr.removeAll(List.of("b2", "b3"));
        p4.produce("m2");
        p4.leaderDies(false);
        p4.report();
    }
}
```

```output
1. acks=1
  b1 dies -> b2 (in ISR) becomes leader
  acked [m1, m2, m3], new leader has [m1], LOST [m2, m3]
2. acks=all, min.insync.replicas=2, ISR {b1,b2,b3}
  b1 dies -> b2 (in ISR) becomes leader
  acked [m1, m2, m3], new leader has [m1, m2, m3], LOST []
3. acks=all, min.insync.replicas=1, followers fell out of ISR
  b1 dies, ISR empty -> UNCLEAN election of b2
  acked [m1, m2, m3], new leader has [m1], LOST [m2, m3]
4. same as 3, but min.insync.replicas=2
  produce m2: NOT_ENOUGH_REPLICAS (ISR [b1] < min.insync.replicas 2), producer keeps retrying
  b1 dies, ISR empty -> partition OFFLINE until an ISR replica returns
  acked [m1], readable: nothing (offline)
```

1. **`acks=1`**: m2, m3 sirf b1 pe the jab producer ko "success" mila. b1 mara, b2 (ISR mein tha, kyunki 30 s ke `replica.lag.time.max.ms` ke andar tha) leader bana, aur m2, m3 gaye. Jab b1 wapas aayega, woh apna log naye leader ke hisaab se **truncate** karega.
2. **`acks=all`, min ISR 2**: har ack se pehle saare ISR ke paas data, toh naya leader sab rakhta hai. Ye standard setup hai: **RF 3, `min.insync.replicas=2`, `acks=all`**.
3. **`acks=all`, min ISR 1**: followers slow hue aur ISR se nikle, ISR = sirf b1. Ab `acks=all` ka matlab "b1 ne likha", yaani `acks=1` jaisa. b1 mara, ISR khaali, `unclean.leader.election.enable=true` tha toh out-of-sync b2 leader bana: m2, m3 lost. (Unclean `false` hota toh partition offline rehta jab tak b1 na aaye; aur agar b1 ki disk hi gayi ho, toh data tab bhi gaya.)
4. **Wahi, min ISR 2**: m2 reject hua, ack hi nahi mila. Producer ko pata hai ki write nahi hua, toh woh retry/alert karega. Koi **acknowledged** write lose nahi hua. Yahi trade-off hai: ek broker down + ek slow = writes ruk jaate hain.

### Unclean leader election aur ELR

`unclean.leader.election.enable` (default `false`): ISR ka koi replica zinda na ho, toh kya out-of-sync replica ko leader banayein? `true` = partition jaldi wapas, par acknowledged data lose (consistency gayi). `false` = partition unavailable jab tak ISR ka replica wapas na aaye. Payments/orders ke liye `false`; metrics/logs ke liye kabhi `true` chal jaata hai. CAP ka seedha trade-off ([hld-14](#/topic/hld-14)).

Kafka 4.1 se naye clusters pe **Eligible Leader Replicas (ELR, KIP-966)** default on hai. Idea: jab ISR `min.insync.replicas` se neeche gire, toh jo replicas ISR se nikle par high watermark tak ka saara data rakhte hain, woh ELR list mein jaate hain, aur leader mare toh unme se **clean** leader chuna ja sakta hai. Toy ke case 4 jaisi situation mein classic behaviour "offline" tha; ELR ke saath b2/b3 (jinke paas acknowledged m1 hai) safely leader ban sakte hain. `kafka-topics.sh --describe` ke `Elr` / `LastKnownElr` columns yahi dikhate hain.

::: interview
"`acks=all` laga tha, phir bhi data lose hua. Kaise?" Jawab: "`acks=all` ka matlab 'saare **current ISR** ne likha', 'saare replicas ne' nahi. Agar `min.insync.replicas` 1 hai (jo default hai) aur followers slow hoke ISR se nikal gaye, toh ISR sirf leader hai aur `acks=all` effectively `acks=1` ban gaya. Leader ki disk gayi, ya unclean election on tha, toh acknowledged writes gaye. Fix: RF 3, `min.insync.replicas=2`, `acks=all`, `unclean.leader.election.enable=false`. Tab ISR 2 se kam hone pe writes reject honge, chupchaap lose nahi."
:::

## Idempotent producer andar se

### Duplicates producer se kaise aate hain

Producer ne batch bheja, leader ne likha aur followers tak gaya, par **ack network mein kho gaya** (ya `request.timeout.ms` beet gaya). Producer ko pata nahi ki write hua ya nahi, toh woh retry karta hai (retries default `Integer.MAX_VALUE`, `delivery.timeout.ms` tak). Bina dedupe ke log mein do copies. Idempotence ke saath yahi kahani aise khatam hoti hai:

```mermaid
sequenceDiagram
    participant P as Producer pid 4001
    participant L as Partition leader
    P->>L: batch seq 0 = order-7 PAID
    L->>L: append at offset 0, remember seq 0
    L--xP: ack lost on the network
    P->>L: retry batch seq 0
    L->>L: seq 0 already in the last 5 batches
    L-->>P: success, offset 0, nothing appended
```

### Producer id, epoch, sequence

`enable.idempotence=true` (default) pe:

1. Producer start pe broker se ek **producer id (PID)** leta hai, aur ek **epoch** (0 se).
2. Har partition ke liye producer apna **sequence number** rakhta hai (0, 1, 2, ...). Har batch mein `producerId`, `producerEpoch`, `baseSequence` jaata hai (batch header, [misc-01](#/topic/misc-01)).
3. Leader har (PID, partition) ke liye last appended sequence aur **last 5 batches** ki metadata yaad rakhta hai (isi liye `max.in.flight.requests.per.connection` ≤ 5):
   - sequence = last + 1 → append.
   - sequence pichhle 5 mein se kisi ka → **duplicate**: dobara mat likho, purana offset lauta do (producer ke liye success).
   - sequence aage ka (gap) → **`OUT_OF_ORDER_SEQUENCE`**, reject. Producer pehle wala batch retry karega, phir ye.
   - epoch purana → reject (fenced).
4. Shart: `acks=all`, `retries > 0`, `max.in.flight.requests.per.connection ≤ 5`. Explicitly idempotence on karke koi conflicting setting do toh `ConfigException`; idempotence explicitly set na ho aur conflict ho toh chupchaap off ho jaata hai. (Classic trap: kisi ne "performance ke liye" `acks=1` lagaya aur idempotence bhi chali gayi.)

Toy: ek partition leader jo (PID, epoch, sequence) check karta hai, aur paanch scenarios:

```java run
import java.util.*;

public class Main {
    record Batch(long producerId, short epoch, int baseSequence, String payload) {}

    // One partition leader. Idempotent batches are checked per producer id: epoch, then sequence.
    static class PartitionLeader {
        final List<String> log = new ArrayList<>();
        final Map<Long, Short> epochs = new HashMap<>();              // producerId -> current epoch
        final Map<Long, Integer> lastSeq = new HashMap<>();           // producerId -> last appended sequence
        final Map<Long, Deque<int[]>> recent = new HashMap<>();       // producerId -> last 5 (sequence, offset)

        String append(Batch b) {
            if (b.producerId() < 0) {                                  // not idempotent: always append
                log.add(b.payload());
                return "APPENDED at offset " + (log.size() - 1);
            }
            short known = epochs.getOrDefault(b.producerId(), (short) -1);
            if (b.epoch() < known) return "REJECTED: INVALID_PRODUCER_EPOCH (fenced zombie)";
            if (b.epoch() > known) {                                   // new epoch: sequences restart at 0
                epochs.put(b.producerId(), b.epoch());
                lastSeq.put(b.producerId(), -1);
                recent.put(b.producerId(), new ArrayDeque<>());
            }
            for (int[] seen : recent.get(b.producerId())) {
                if (seen[0] == b.baseSequence()) return "DUPLICATE_SEQUENCE: already at offset " + seen[1] + ", not appended";
            }
            int expected = lastSeq.get(b.producerId()) + 1;
            if (b.baseSequence() != expected) {
                return "REJECTED: OUT_OF_ORDER_SEQUENCE (got " + b.baseSequence() + ", expected " + expected + ")";
            }
            log.add(b.payload());
            lastSeq.put(b.producerId(), b.baseSequence());
            Deque<int[]> q = recent.get(b.producerId());
            q.addLast(new int[] {b.baseSequence(), log.size() - 1});
            if (q.size() > 5) q.removeFirst();                         // broker remembers only the last 5 batches
            return "APPENDED at offset " + (log.size() - 1);
        }
    }

    static void step(PartitionLeader leader, String what, Batch b) {
        System.out.printf("  %-34s -> %s%n", what, leader.append(b));
    }

    public static void main(String[] args) {
        System.out.println("A. idempotence OFF, ack lost, producer retries");
        PartitionLeader a = new PartitionLeader();
        step(a, "send PAID (ack lost on the way)", new Batch(-1, (short) 0, 0, "order-7 PAID"));
        step(a, "retry PAID", new Batch(-1, (short) 0, 0, "order-7 PAID"));
        System.out.println("  log = " + a.log);

        System.out.println("B. idempotence ON (pid 4001), same failure");
        PartitionLeader b = new PartitionLeader();
        step(b, "send PAID seq 0 (ack lost)", new Batch(4001, (short) 0, 0, "order-7 PAID"));
        step(b, "retry PAID seq 0", new Batch(4001, (short) 0, 0, "order-7 PAID"));
        System.out.println("  log = " + b.log);

        System.out.println("C. idempotence OFF, 2 in flight, first batch fails once");
        PartitionLeader c = new PartitionLeader();
        System.out.println("  send PAID                          -> NOT_LEADER_OR_FOLLOWER (leader moved), will retry");
        step(c, "send SHIPPED (already in flight)", new Batch(-1, (short) 0, 1, "order-7 SHIPPED"));
        step(c, "retry PAID", new Batch(-1, (short) 0, 0, "order-7 PAID"));
        System.out.println("  log = " + c.log + "  <- reordered");

        System.out.println("D. idempotence ON, 2 in flight, first batch fails once");
        PartitionLeader d = new PartitionLeader();
        System.out.println("  send PAID seq 0                    -> NOT_LEADER_OR_FOLLOWER (leader moved), will retry");
        step(d, "send SHIPPED seq 1 (in flight)", new Batch(4001, (short) 0, 1, "order-7 SHIPPED"));
        step(d, "retry PAID seq 0", new Batch(4001, (short) 0, 0, "order-7 PAID"));
        step(d, "retry SHIPPED seq 1", new Batch(4001, (short) 0, 1, "order-7 SHIPPED"));
        System.out.println("  log = " + d.log);

        System.out.println("E. restarts");
        PartitionLeader e = new PartitionLeader();
        step(e, "pid 4001 sends REFUNDED seq 0", new Batch(4001, (short) 0, 0, "order-7 REFUNDED"));
        step(e, "app restarts, new pid 4002 resends", new Batch(4002, (short) 0, 0, "order-7 REFUNDED"));
        step(e, "txn restart: pid 4001, epoch 1", new Batch(4001, (short) 1, 0, "order-8 PAID"));
        step(e, "old instance (epoch 0) resumes", new Batch(4001, (short) 0, 1, "order-8 PAID"));
        System.out.println("  log = " + e.log);
    }
}
```

```output
A. idempotence OFF, ack lost, producer retries
  send PAID (ack lost on the way)    -> APPENDED at offset 0
  retry PAID                         -> APPENDED at offset 1
  log = [order-7 PAID, order-7 PAID]
B. idempotence ON (pid 4001), same failure
  send PAID seq 0 (ack lost)         -> APPENDED at offset 0
  retry PAID seq 0                   -> DUPLICATE_SEQUENCE: already at offset 0, not appended
  log = [order-7 PAID]
C. idempotence OFF, 2 in flight, first batch fails once
  send PAID                          -> NOT_LEADER_OR_FOLLOWER (leader moved), will retry
  send SHIPPED (already in flight)   -> APPENDED at offset 0
  retry PAID                         -> APPENDED at offset 1
  log = [order-7 SHIPPED, order-7 PAID]  <- reordered
D. idempotence ON, 2 in flight, first batch fails once
  send PAID seq 0                    -> NOT_LEADER_OR_FOLLOWER (leader moved), will retry
  send SHIPPED seq 1 (in flight)     -> REJECTED: OUT_OF_ORDER_SEQUENCE (got 1, expected 0)
  retry PAID seq 0                   -> APPENDED at offset 0
  retry SHIPPED seq 1                -> APPENDED at offset 1
  log = [order-7 PAID, order-7 SHIPPED]
E. restarts
  pid 4001 sends REFUNDED seq 0      -> APPENDED at offset 0
  app restarts, new pid 4002 resends -> APPENDED at offset 1
  txn restart: pid 4001, epoch 1     -> APPENDED at offset 2
  old instance (epoch 0) resumes     -> REJECTED: INVALID_PRODUCER_EPOCH (fenced zombie)
  log = [order-7 REFUNDED, order-7 REFUNDED, order-8 PAID]
```

- **A vs B**: wahi lost-ack retry. Bina idempotence ke `PAID` do baar log mein; idempotence ke saath leader ne sequence 0 pehchana aur purana offset 0 lauta diya.
- **C vs D**: do batches in flight, pehla ek baar fail. Bina idempotence ke log mein SHIPPED pehle. Idempotence ke saath leader ne seq 1 ko reject kiya (expected 0), producer ne pehle seq 0 phir seq 1 bheja: order bacha, 5 in-flight ke saath bhi.
- **E**: idempotence **ek producer session** ki hai. App restart hua toh naya PID (4002), sequence 0 se, aur leader ke liye ye bilkul naya producer hai: app ne apne level pe jo resend kiya, woh **duplicate** ban gaya. `transactional.id` ke saath restart pe **wahi PID** milta hai aur epoch badhta hai (1); purana zombie instance (epoch 0) jaag ke likhne aaye toh fenced.

Matlab idempotent producer sirf **producer ke internal retries** se aane wale duplicates aur reordering rokta hai. App-level retries ("send fail hua toh catch karke dobara `send()`"), restarts, ya do alag producers ke duplicates iske scope mein nahi: unke liye consumer-side dedupe.

## Delivery semantics end to end

[hld-18](#/topic/hld-18) ki table yaad karo: at-most-once (commit pehle), at-least-once (commit baad mein, producer retries), exactly-once. End-to-end guarantee teen kadiyon ka jod hai, aur sabse kamzor kadi jeetti hai:

| Kadi | At-most-once | At-least-once | Exactly-once (Kafka ke andar) |
|---|---|---|---|
| Producer → broker | `acks=0`, retries nahi | `acks=all` + retries | Idempotent producer (+ transactions) |
| Broker storage | RF 1 / unclean on | RF 3, min ISR 2 | Same |
| Consumer | Commit before processing | Process, phir commit | Offsets transaction ke andar (`sendOffsetsToTransaction`), `read_committed` |

Production ka 90% sach: **at-least-once delivery + idempotent consumer = effectively-once**. Kafka transactions tab jab input aur output dono Kafka hain (stream processing).

## Transactions

### Kya problem solve karte hain

Consume → transform → produce loop: `payments` se padho, score karo, `payment-scores` mein likho, input offset commit karo. Teen writes hain (output records, kai partitions mein; aur `__consumer_offsets` mein offset). Crash beech mein hua toh ya output duplicate hoga ya input skip. Transactions teeno ko **atomic** banate hain: sab dikhega ya kuch nahi.

### Andar kya hota hai

- Producer ko ek stable **`transactional.id`** do (jaise `scorer-<partition-or-instance>`). `initTransactions()` **transaction coordinator** (ek broker; `hash(transactional.id)` se internal topic `__transaction_state` ka partition, uska leader) se PID leta hai aur **epoch bump** karta hai. Isse same `transactional.id` ka koi purana instance (zombie: GC pause se jaaga, ya network partition ke baad wapas aaya) **fenced** ho jaata hai: uski har request `ProducerFencedException` / invalid epoch se reject.
- `beginTransaction()` client-side hai. Pehli baar kisi partition pe likhne se pehle producer coordinator ko batata hai (partition transaction mein add), aur coordinator ye `__transaction_state` mein record karta hai.
- Records normal partitions mein **turant likhe jaate hain**, transactional bit ke saath. Kuch "hold" nahi hota.
- `sendOffsetsToTransaction(offsets, consumer.groupMetadata())` consumer offsets ko bhi usi transaction mein daal deta hai (group metadata se group coordinator zombie consumers ko bhi fence karta hai).
- `commitTransaction()`: coordinator pehle `__transaction_state` mein PREPARE_COMMIT likhta hai (yahi decision point hai), phir har shaamil partition mein ek **control record (transaction marker)** COMMIT likhwata hai, phir COMPLETE_COMMIT. Abort mein ABORT markers. Ye internally ek 2-phase commit hai, Kafka ke partitions tak seemit.

```mermaid
sequenceDiagram
    participant P as Producer
    participant TC as Txn coordinator
    participant TL as Txn log
    participant OUT as Output partitions
    participant OFS as Offsets partition
    P->>TC: initTransactions, transactional.id
    TC-->>P: PID and bumped epoch
    P->>TC: add output partitions
    TC->>TL: ONGOING
    P->>OUT: transactional records, written now
    P->>TC: sendOffsetsToTransaction
    P->>OFS: consumer offsets, pending
    P->>TC: commitTransaction
    TC->>TL: PREPARE_COMMIT, the decision
    TC->>OUT: COMMIT marker
    TC->>OFS: COMMIT marker
    TC->>TL: COMPLETE_COMMIT
```

- `transaction.timeout.ms` (default 60 s): transaction itni der open rahi toh coordinator khud abort kar deta hai.
- Kafka 4.0 mein KIP-890 (phase 2) complete hua: broker side pe "hanging"/zombie transactions ke against extra defense, jaise har transaction pe epoch bump aur partition add karne se pehle server-side verification.

### Consumer side: `read_committed` aur LSO

Default `isolation.level=read_uncommitted`: consumer transactional records turant dekh leta hai, aborted bhi (markers app ko kabhi nahi milte). `read_committed`:

- Sirf **last stable offset (LSO)** tak padhta hai. LSO = sabse purane **open** transaction ka pehla offset (koi open na ho toh high watermark).
- Aborted transactions ke records skip karta hai. Broker har segment ke saath ek aborted-transaction index (`.txnindex`) rakhta hai, jisse consumer ko batata hai ki fetched range mein kaunse producers ke kaunse ranges aborted hain.

Toy: ek log mein non-transactional producer `plain`, transaction A (open), transaction B (aborted):

```java run
import java.util.*;

public class Main {
    enum Kind { DATA, COMMIT_MARKER, ABORT_MARKER }

    record Entry(long offset, String producer, boolean transactional, Kind kind, String value) {}

    static final List<Entry> log = new ArrayList<>();

    static void write(String producer, boolean txn, Kind kind, String value) {
        log.add(new Entry(log.size(), producer, txn, kind, value));
    }

    // Last stable offset: the first offset of the oldest transaction that is still open (or the end of the log)
    static long lastStableOffset() {
        Map<String, Long> open = new TreeMap<>();
        for (Entry e : log) {
            if (!e.transactional()) continue;
            if (e.kind() == Kind.DATA) open.putIfAbsent(e.producer(), e.offset());
            else open.remove(e.producer());                       // a marker closes the transaction
        }
        return open.values().stream().min(Long::compare).orElse((long) log.size());
    }

    static List<String> readUncommitted() {
        List<String> out = new ArrayList<>();
        for (Entry e : log) if (e.kind() == Kind.DATA) out.add(e.offset() + ":" + e.value());
        return out;
    }

    static List<String> readCommitted() {
        long lso = lastStableOffset();
        Set<Long> abortedData = new HashSet<>();                // like the broker's aborted-transaction index
        Map<String, List<Long>> pending = new HashMap<>();
        for (Entry e : log) {
            if (e.offset() >= lso || !e.transactional()) continue;
            if (e.kind() == Kind.DATA) pending.computeIfAbsent(e.producer(), k -> new ArrayList<>()).add(e.offset());
            else {
                List<Long> done = pending.remove(e.producer());
                if (e.kind() == Kind.ABORT_MARKER && done != null) abortedData.addAll(done);
            }
        }
        List<String> out = new ArrayList<>();
        for (Entry e : log) {
            if (e.offset() >= lso) break;                         // never read past the LSO
            if (e.kind() == Kind.DATA && !abortedData.contains(e.offset())) {
                out.add(e.offset() + ":" + e.value());
            }
        }
        return out;
    }

    static void show(String when) {
        System.out.println(when);
        System.out.println("  log end offset = " + log.size() + ", LSO = " + lastStableOffset());
        System.out.println("  read_uncommitted sees " + readUncommitted());
        System.out.println("  read_committed   sees " + readCommitted());
    }

    public static void main(String[] args) {
        write("plain", false, Kind.DATA, "a");                    // a non-transactional producer
        write("txn-A", true, Kind.DATA, "A1");
        write("txn-B", true, Kind.DATA, "B1");
        write("txn-A", true, Kind.DATA, "A2");
        write("txn-B", true, Kind.DATA, "B2");
        write("txn-B", true, Kind.ABORT_MARKER, "abort");         // B aborted
        write("plain", false, Kind.DATA, "b");
        show("1. A still open, B aborted:");

        write("txn-A", true, Kind.COMMIT_MARKER, "commit");       // A commits
        show("2. A committed:");
    }
}
```

```output
1. A still open, B aborted:
  log end offset = 7, LSO = 1
  read_uncommitted sees [0:a, 1:A1, 2:B1, 3:A2, 4:B2, 6:b]
  read_committed   sees [0:a]
2. A committed:
  log end offset = 8, LSO = 8
  read_uncommitted sees [0:a, 1:A1, 2:B1, 3:A2, 4:B2, 6:b]
  read_committed   sees [0:a, 1:A1, 3:A2, 6:b]
```

- Step 1: A ka pehla record offset 1 pe hai aur A open hai, toh **LSO = 1**. `read_committed` consumer sirf `0:a` dekhta hai. Dhyan do: `6:b` **non-transactional** hai, phir bhi nahi dikha, kyunki woh LSO ke aage hai. Ek open transaction poore partition ke `read_committed` readers ko rok deta hai.
- `read_uncommitted` sab data dekhta hai, aborted B1, B2 bhi.
- Step 2: A commit hua, LSO = log end. `read_committed` ko A1, A2 aur b mile, B ke aborted records skip. Markers (offset 5 aur 7) offsets kha gaye par app ko kabhi nahi dikhe, isliye transactional topics mein offsets mein gaps normal hain.

Production matlab: ek producer ne transaction khola aur atak gaya (GC pause, bug), toh `transaction.timeout.ms` tak downstream `read_committed` consumers ka **lag badhta rahega** bina kisi error ke. `read_committed` consumers ke lag ko LSO ke hisaab se monitor karo, aur transaction timeout chhota rakho.

### Consume-transform-produce loop

[hld-18](#/topic/hld-18) mein basic loop tha. Yahan woh hissa jo interview mein galat hota hai: errors aur rewind.

```java nocheck
// Input consumer: read_committed, auto commit off (offsets go through the producer's transaction)
consumerProps.put(ConsumerConfig.ISOLATION_LEVEL_CONFIG, "read_committed");
consumerProps.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
// Output producer: a stable transactional.id per instance; idempotence is implied
producerProps.put(ProducerConfig.TRANSACTIONAL_ID_CONFIG, "scorer-" + instanceId);

producer.initTransactions();                       // fences older producers with this transactional.id
consumer.subscribe(List.of("payments"));

while (running) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(200));
    if (records.isEmpty()) continue;
    producer.beginTransaction();
    try {
        Map<TopicPartition, OffsetAndMetadata> next = new HashMap<>();
        for (ConsumerRecord<String, String> r : records) {
            producer.send(new ProducerRecord<>("payment-scores", r.key(), score(r.value())));
            next.put(new TopicPartition(r.topic(), r.partition()), new OffsetAndMetadata(r.offset() + 1));
        }
        producer.sendOffsetsToTransaction(next, consumer.groupMetadata());
        producer.commitTransaction();
    } catch (ProducerFencedException | OutOfOrderSequenceException | AuthorizationException fatal) {
        producer.close();                          // another instance owns this transactional.id now: stop
        throw fatal;
    } catch (KafkaException e) {
        producer.abortTransaction();               // output records become invisible to read_committed readers
        // The consumer's position already moved past these records: rewind to the committed offsets
        Map<TopicPartition, OffsetAndMetadata> committed = consumer.committed(consumer.assignment());
        for (TopicPartition tp : consumer.assignment()) {
            OffsetAndMetadata c = committed.get(tp);
            if (c != null) consumer.seek(tp, c.offset());
            else consumer.seekToBeginning(List.of(tp));
        }
    }
}
```

Teen galtiyan jo log karte hain: (1) abort ke baad rewind nahi karte, toh woh records chupchaap skip ho jaate hain (consumer ki position aage ja chuki hai); (2) `ProducerFencedException` pe abort karke chalte rehte hain, jabki ye fatal hai: koi aur instance ab owner hai; (3) downstream consumers pe `read_committed` lagana bhool jaate hain. Kafka Streams mein ye sab ek config hai: `processing.guarantee=exactly_once_v2`. Spring Kafka mein `transaction-id-prefix` ([spring-15](#/topic/spring-15)).

### Exactly-once kya cover nahi karta

Kafka EOS ka scope: **Kafka se padho, Kafka mein likho, Kafka mein offset commit karo**. Jaise hi side effect bahar gaya, guarantee khatam:

- Loop ke andar Postgres mein row likhi aur phir transaction abort hua: Kafka output invisible ho gaya, **DB row nahi**. Retry pe row dobara.
- Email bheja, payment gateway call kiya, HTTP POST kiya: abort se woh wapas nahi aate.
- Consumer `read_uncommitted` pe hai: aborted data padh liya.

Bahar ke liye patterns:

| Problem | Pattern | Kahan |
|---|---|---|
| Consumer DB update karta hai | **Idempotent consumer**: processed-events table mein event id, same DB transaction mein | [spring-15](#/topic/spring-15), [hld-17](#/topic/hld-17) |
| Consumer offsets DB ke saath atomic chahiye | Offsets DB mein hi store karo (same transaction), assign pe `seek` | [misc-01](#/topic/misc-01) seek section |
| Service DB update + event publish | **Transactional outbox** (ya CDC): event outbox table mein same transaction, relay Kafka ko bheje | [hld-19](#/topic/hld-19) |
| External API call | Idempotency key bhejo (gateway dedupe kare) | [hld-17](#/topic/hld-17) |

KIP-939 (Kafka producer ka external 2PC mein participant banna, jaise DB transaction ke saath) accept hua hai, par uske public APIs ka release status apne Kafka version ke notes mein check karo; interview mein uspe design mat tikao.

::: interview
"Kafka exactly-once deta hai, toh mera consumer jo Postgres mein balance update karta hai, ek baar hi update karega?" Jawab: "Nahi. Kafka EOS idempotent producer + transactions se milta hai, aur sirf Kafka-to-Kafka path cover karta hai: output records, aur input offsets, ek atomic transaction mein. Postgres write Kafka transaction ka hissa nahi hai: abort ya crash ke baad record phir aayega aur DB phir update hoga. Main isse at-least-once maanunga: process karke commit, aur consumer idempotent: event id ko `processed_events` table mein unique constraint ke saath, balance update ke **same DB transaction** mein insert. Duplicate aaya toh insert fail, update skip. Publish side pe outbox."
:::

## Rebalancing

### Rebalance kab hota hai

Group ke partitions ka dobara bantwara. Triggers:

- Naya consumer join (scale up, deploy ka naya pod).
- Consumer **gracefully leave** (`close()`).
- Consumer **crash**: heartbeat `session.timeout.ms` (classic, default 45 s) tak nahi aaya.
- Consumer **atka**: do `poll()` ke beech `max.poll.interval.ms` (5 min) se zyada. Heartbeat thread zinda tha, par processing atki: client khud group chhodta hai.
- **Subscription badla**: topic ke partitions badhe, ya regex subscription se naya topic match hua.

Har rebalance mein jo partition hila, uska naya owner last committed offset se shuru karta hai, toh purane owner ka processed-par-uncommitted kaam **dobara** hota hai. Rebalance = duplicates ka bada source.

### Classic protocol: eager vs cooperative

Classic protocol (JoinGroup + SyncGroup, client-side assignor, [misc-01](#/topic/misc-01)) ke do flavours hain:

- **Eager** (Range, RoundRobin, purana Sticky): rebalance shuru hote hi **har member apne saare partitions revoke** karta hai, sab JoinGroup karte hain, leader assignment banata hai, SyncGroup, phir sab dobara shuru. Ek pod add hua aur 100 consumers ka group poora ruka: "stop the world".
- **Cooperative incremental** (`CooperativeStickyAssignor`): members apne owned partitions ke saath rejoin karte hain aur **processing jaari rakhte hain**. Assignor sirf woh partitions revoke karwata hai jo hilne hain; un partitions ko kisi aur ko dene ke liye ek **doosra rebalance round** hota hai (ek partition do jagah ek saath assign na ho, isliye). Baaki partitions kabhi rukte nahi.

**Naya consumer protocol (KIP-848)**, Kafka 4.0 mein GA, client pe `group.protocol=consumer`:

- **Broker (group coordinator) assignment karta hai**, server-side assignors se: `uniform` (default; client ke CooperativeSticky/Sticky/RoundRobin ki jagah) aur `range`. Client `group.remote.assignor` se chun sakta hai. Client-side assignors is protocol mein supported nahi.
- **Koi group-wide sync barrier nahi.** Har member apna `ConsumerGroupHeartbeat` bhejta hai (owned partitions ke saath). Membership badli toh coordinator **group epoch** badhata hai aur naya **target assignment** nikalta hai. Har member heartbeat ke jawab mein apna hissa paata hai aur **reconcile** karta hai: pehle jo partitions ab uske nahi, unhe revoke karke batata hai; jo partition kisi aur se aana hai, woh tab milta hai jab purana owner use chhod de. Jin members ka kuch nahi badla, unke liye rebalance hua hi nahi.

```mermaid
sequenceDiagram
    participant C4 as c4 new member
    participant GC as Group coordinator
    participant C3 as c3
    C4->>GC: heartbeat, joining, owns nothing
    GC->>GC: bump group epoch, compute new target
    C3->>GC: regular heartbeat, owns p2 p5
    GC-->>C3: your target is p2, so revoke p5
    C3->>C3: onPartitionsRevoked p5, commit
    C3->>GC: heartbeat, now owns p2
    C4->>GC: heartbeat
    GC-->>C4: p5 is free now, it is yours
```

c1 aur c2 ke heartbeats mein kuch nahi badla, unhe pata bhi nahi chala. Ek partition kabhi do members ke paas ek saath nahi hota: c4 ko p5 tabhi milta hai jab c3 batata hai ki usne chhod diya.

- Timeouts broker pe: `group.consumer.session.timeout.ms` (default 45000), `group.consumer.heartbeat.interval.ms` (default 5000). Client pe `session.timeout.ms`, `heartbeat.interval.ms`, `partition.assignment.strategy` aur `enforceRebalance()` is protocol ke saath **supported nahi** (set karoge toh error). Regex subscriptions broker pe evaluate hote hain (`subscribe(SubscriptionPattern)`).
- Migration: classic group ko online migrate kar sakte ho (consumers ko ek-ek karke `group.protocol=consumer` ke saath roll karo), bas classic assignor custom metadata na rakhta ho. Ek baar groups naye protocol pe aa gaye, cluster sirf 3.4.1+ tak downgrade ho sakta hai.
- Roadmap (KIP-1274): 4.3 se classic-protocol consumers ek recommendation log karte hain, 5.0 mein client default `consumer` hone ka plan hai. Interview mein bolo: "eager vs cooperative classic protocol ki baat hai; Kafka 4.x mein recommended path broker-driven incremental protocol hai."

### Toy: wahi membership change, teen protocols

6 partitions, c1–c3 ke paas 2-2. Phir c4 join karta hai, phir c2 crash hota hai. Har protocol mein kya hota hai, aur kitne partitions us dauraan process nahi ho rahe:

```java run
import java.util.*;

public class Main {
    static final int PARTITIONS = 6;

    // Balanced target that keeps partitions where they are when possible (sticky / "uniform" style)
    static Map<String, TreeSet<Integer>> target(List<String> members, Map<String, TreeSet<Integer>> owned) {
        Map<String, TreeSet<Integer>> out = new TreeMap<>();
        int base = PARTITIONS / members.size(), extra = PARTITIONS % members.size(), big = 0;
        TreeSet<Integer> free = new TreeSet<>();
        for (int p = 0; p < PARTITIONS; p++) free.add(p);
        for (String m : members) {
            List<Integer> kept = new ArrayList<>(owned.getOrDefault(m, new TreeSet<>()));
            int quota = base + (big < extra && kept.size() > base ? 1 : 0);
            if (quota > base) big++;
            out.put(m, new TreeSet<>(kept.subList(0, Math.min(quota, kept.size()))));
            free.removeAll(out.get(m));
        }
        for (int p : free) {
            String least = members.stream().min(Comparator.comparingInt((String m) -> out.get(m).size())
                    .thenComparing(m -> m)).orElseThrow();
            out.get(least).add(p);
        }
        return out;
    }

    static Set<Integer> diff(Set<Integer> a, Set<Integer> b) { Set<Integer> d = new TreeSet<>(a); d.removeAll(b); return d; }

    // Returns the new assignment; prints what each protocol makes members do
    static Map<String, TreeSet<Integer>> rebalance(String protocol, List<String> members,
                                                   Map<String, TreeSet<Integer>> before, Set<String> crashed) {
        Map<String, TreeSet<Integer>> goal = target(members, before);
        Set<Integer> paused = new TreeSet<>();
        switch (protocol) {
            case "eager" -> {
                for (String m : before.keySet()) if (!crashed.contains(m)) paused.addAll(before.get(m));
                System.out.println("    round 1: all " + members.size() + " members revoke everything they own " + paused
                        + ", JoinGroup + SyncGroup, then get " + goal);
                for (String m : crashed) paused.addAll(before.get(m));
            }
            case "cooperative" -> {
                Map<String, Set<Integer>> revoke = new TreeMap<>();
                for (String m : members) {
                    Set<Integer> r = diff(before.getOrDefault(m, new TreeSet<>()), goal.get(m));
                    if (!r.isEmpty()) revoke.put(m, r);
                    paused.addAll(r);
                }
                for (String m : crashed) paused.addAll(before.get(m));
                if (revoke.isEmpty()) {
                    System.out.println("    round 1: all " + members.size() + " members rejoin, nobody revokes, orphans assigned -> " + goal);
                } else {
                    System.out.println("    round 1: all " + members.size() + " members rejoin, keep the rest, revoke only " + revoke);
                    System.out.println("    round 2: all members rejoin again, freed partitions assigned -> " + goal);
                }
            }
            default -> {                                   // KIP-848: per-member reconciliation via heartbeats
                List<String> touched = new ArrayList<>();
                for (String m : members) {
                    Set<Integer> r = diff(before.getOrDefault(m, new TreeSet<>()), goal.get(m));
                    Set<Integer> a = diff(goal.get(m), before.getOrDefault(m, new TreeSet<>()));
                    if (!r.isEmpty()) { touched.add(m + " revokes " + r); paused.addAll(r); }
                    if (!a.isEmpty()) touched.add(m + " gets " + a);
                }
                for (String m : crashed) paused.addAll(before.get(m));
                System.out.println("    coordinator bumps the group epoch and computes the target " + goal);
                System.out.println("    via heartbeats: " + String.join(", ", touched) + "; nobody else does anything");
            }
        }
        System.out.println("    partitions not being processed during the change: " + paused.size() + " of " + PARTITIONS + " " + paused);
        return goal;
    }

    public static void main(String[] args) {
        for (String protocol : List.of("eager", "cooperative", "consumer")) {
            System.out.println("== " + protocol + " ==");
            Map<String, TreeSet<Integer>> now = target(List.of("c1", "c2", "c3"), Map.of());
            System.out.println("  start " + now);
            System.out.println("  c4 joins:");
            now = rebalance(protocol, List.of("c1", "c2", "c3", "c4"), now, Set.of());
            System.out.println("  c2 crashes (session timeout):");
            now = rebalance(protocol, List.of("c1", "c3", "c4"), now, Set.of("c2"));
        }
    }
}
```

```output
== eager ==
  start {c1=[0, 3], c2=[1, 4], c3=[2, 5]}
  c4 joins:
    round 1: all 4 members revoke everything they own [0, 1, 2, 3, 4, 5], JoinGroup + SyncGroup, then get {c1=[0, 3], c2=[1, 4], c3=[2], c4=[5]}
    partitions not being processed during the change: 6 of 6 [0, 1, 2, 3, 4, 5]
  c2 crashes (session timeout):
    round 1: all 3 members revoke everything they own [0, 2, 3, 5], JoinGroup + SyncGroup, then get {c1=[0, 3], c3=[1, 2], c4=[4, 5]}
    partitions not being processed during the change: 6 of 6 [0, 1, 2, 3, 4, 5]
== cooperative ==
  start {c1=[0, 3], c2=[1, 4], c3=[2, 5]}
  c4 joins:
    round 1: all 4 members rejoin, keep the rest, revoke only {c3=[5]}
    round 2: all members rejoin again, freed partitions assigned -> {c1=[0, 3], c2=[1, 4], c3=[2], c4=[5]}
    partitions not being processed during the change: 1 of 6 [5]
  c2 crashes (session timeout):
    round 1: all 3 members rejoin, nobody revokes, orphans assigned -> {c1=[0, 3], c3=[1, 2], c4=[4, 5]}
    partitions not being processed during the change: 2 of 6 [1, 4]
== consumer ==
  start {c1=[0, 3], c2=[1, 4], c3=[2, 5]}
  c4 joins:
    coordinator bumps the group epoch and computes the target {c1=[0, 3], c2=[1, 4], c3=[2], c4=[5]}
    via heartbeats: c3 revokes [5], c4 gets [5]; nobody else does anything
    partitions not being processed during the change: 1 of 6 [5]
  c2 crashes (session timeout):
    coordinator bumps the group epoch and computes the target {c1=[0, 3], c3=[1, 2], c4=[4, 5]}
    via heartbeats: c3 gets [1], c4 gets [4]; nobody else does anything
    partitions not being processed during the change: 2 of 6 [1, 4]
```

- **Eager**: c4 ke join pe saare 6 partitions ruke, chahe final assignment mein sirf partition 5 hila (c3 → c4). Crash pe bhi saare 6: c2 ke 2 partitions toh orphan the hi, baaki 4 ko bhi members ne revoke kiya.
- **Cooperative**: join pe sirf partition 5 ruka, par do rounds lage, aur dono rounds mein **saare members** ko JoinGroup/SyncGroup karna pada (processing chalte hue). Crash pe koi revoke nahi, c2 ke orphans ek round mein baante.
- **Consumer protocol**: wahi 1 aur 2 partitions ruke, par sirf jin members ka assignment badla unhone kuch kiya; c1 ke liye dono events "hue hi nahi". Bade groups (sau-sau members) mein yahi farak hai: koi global round nahi jismein ek slow member sabko rok de.

(Toy mein `uniform`/sticky jaisa target hai; asli assignors ke exact partitions alag ho sakte hain, counts ka pattern wahi.)

### Static membership

Rolling deploy mein har pod restart = leave + join = do rebalances per pod. **`group.instance.id`** (har pod ka stable id, jaise StatefulSet ka pod name `billing-0`) set karo toh member **static** ho jaata hai: restart pe leave request nahi jaati, aur session timeout ke andar wahi id wapas aaye toh use **wahi partitions** bina rebalance ke milte hain. Trade-off: static member sach mein mar gaya toh uske partitions tab tak ruke rahenge jab tak session timeout na beete, isliye timeout restart time se thoda hi zyada rakho. Naya consumer protocol bhi static membership support karta hai.

### Rebalance listener aur `CommitFailedException`

```java nocheck
consumer.subscribe(List.of("orders"), new ConsumerRebalanceListener() {
    @Override
    public void onPartitionsRevoked(Collection<TopicPartition> partitions) {
        // Called before we lose these partitions (on the poll thread): finish or drop in-flight work,
        // then commit what is done so the next owner does not redo it.
        drainWorkers(partitions);
        consumer.commitSync(doneOffsets(partitions));
    }

    @Override
    public void onPartitionsAssigned(Collection<TopicPartition> partitions) {
        // Warm caches, or seek() to offsets stored in your own DB.
    }

    @Override
    public void onPartitionsLost(Collection<TopicPartition> partitions) {
        // We were kicked out (session timeout, poll interval exceeded): someone else may own these already.
        // Do NOT commit here; just drop local state for these partitions.
        dropState(partitions);
    }
});
```

- `onPartitionsRevoked`: graceful handover ka mauka. Yahan `commitSync` karo (async nahi: abhi pakka chahiye). Eager mein ye har rebalance pe saare partitions ke liye chalta hai; cooperative/naye protocol mein sirf jo hil rahe hain unke liye.
- `onPartitionsLost`: partitions **chhine gaye**, chhode nahi. Commit ki koshish fail hogi aur kar bhi di toh galat hogi. Default implementation `onPartitionsRevoked` call karti hai, isliye agar revoked mein commit hai toh lost ko override karo.
- **`CommitFailedException`**: commit ke waqt pata chala ki group aage badh chuka hai (tum group se nikal diye gaye the, partitions kisi aur ke paas hain). Retry mat karo; ye retriable nahi. Matlab: tumne jo batch process kiya, woh doosra consumer bhi process karega. Log karo, local state chhodo, aur `poll()` pe wapas jao (consumer rejoin karega). Baar-baar aaye toh asli bug `max.poll.interval.ms` vs processing time hai: `max.poll.records` ghatao.

::: interview
"Deploy ke time hamare consumers 1–2 minute ke liye ruk jaate hain aur lag spike hota hai. Kya karoge?" Jawab: "Ye rolling restart ke rebalances hain. Classic eager protocol pe har pod restart pe poora group stop-the-world hota hai, do baar (leave aur join). Steps: (1) Kafka 4.x brokers pe consumers ko `group.protocol=consumer` pe le jao, jahan broker incremental reconciliation karta hai aur sirf hilne wale partitions rukte hain; classic pe rehna ho toh `CooperativeStickyAssignor`. (2) `group.instance.id` se static membership, taaki restart session timeout ke andar ho toh rebalance hi na ho. (3) Graceful shutdown: `wakeup()` + `close()`, aur `onPartitionsRevoked` mein commit, taaki duplicates kam hon. (4) `max.poll.records` itna rakho ki ek batch processing `max.poll.interval.ms` se kaafi kam ho."
:::

## Failure handling patterns

Consumer ko ek record mila jo process nahi ho raha. Kafka mein per-record nack nahi hai (consumer groups mein): committed offset aage nahi badhaya toh partition wahin atka. Options, mechanism level pe (Spring ka `DefaultErrorHandler`, `@RetryableTopic`, `DeadLetterPublishingRecoverer` ka config [spring-15](#/topic/spring-15) mein hai, yahan repeat nahi):

- **Poison pill** (deserialize hi nahi hota, schema galat): retry bekaar hai. Deserializer ko error-tolerant banao (error ko record ki tarah aage do), aur seedha DLQ. Warna consumer har `poll()` pe usi offset pe phatega aur partition hamesha ke liye atka.
- **Transient error** (503, timeout, DB failover): **blocking retry** with backoff, wahin. Partition rukta hai par order bachta hai. Dhyan: total retry time `max.poll.interval.ms` se kam rahe, warna rebalance storm.
- **Lambi/unknown recovery**: **retry topics** (`orders-retry-1m`, `orders-retry-10m`) aur phir **DLQ**. Main partition aage badhta hai, par **per-key ordering toot-ti hai**: order-42 ka PAID retry mein, SHIPPED aage process. Jahan ordering critical hai, wahan blocking retry, ya us key ke baad ke records bhi park karo, ya consumer ko version check se out-of-order safe banao.
- **DLQ ke saath**: error details headers mein (original topic, partition, offset, exception), DLQ pe alert, aur replay tool. Jis DLQ ko koi nahi dekhta, woh data loss hi hai, bas der se.
- **Consumer-side idempotency** har case mein: retry, rebalance, replay, aur producer restarts sab duplicates laate hain. Event id + unique constraint ([spring-15](#/topic/spring-15) ka processed-events pattern), ya naturally idempotent writes (`UPSERT`, `SET status = 'SHIPPED'`), ya version check (`apply only if event.version > row.version`), jo out-of-order bhi sambhalta hai.

## Share groups: "Queues for Kafka" (KIP-932)

### Kya hai

Consumer groups ki do limits: parallelism ≤ partitions, aur per-record ack nahi (sirf ek offset per partition). Job-queue workloads (har message ek independent task, order ki parwah nahi) ke liye log isliye RabbitMQ/SQS chunte the. **Share groups** Kafka mein queue semantics laate hain:

- Ek share group ke **kai consumers ek hi partition** se records le sakte hain. Consumers partitions se zyada ho sakte hain (default max `group.share.max.size` = 200 members).
- Broker records ko consumer ke liye **acquire** karta hai, ek time-limited **acquisition lock** ke saath (`group.share.record.lock.duration.ms`, default 30 s). Lock ke andar ack nahi aaya toh record wapas available, kisi aur ko milega.
- Har record ka alag **acknowledgement**: `ACCEPT` (ho gaya), `RELEASE` (abhi nahi ho paaya, dobara deliver karo: transient error), `REJECT` (kabhi nahi hoga, dobara mat bhejo), aur 4.2 se `RENEW` (abhi kaam chal raha hai, lock badhao).
- Har record ka **delivery count** track hota hai; limit (`group.share.delivery.count.limit`, default 5, range 2–10) ke baad record archive ho jaata hai (aur nahi bheja jaata). Kafka 4.4 mein share groups ke liye **DLQ** support aaya (KIP-1191, feature `share.version=2`).
- **Ordering guarantee nahi**: same partition ke records alag consumers pe parallel chalte hain, aur RELEASE hua record baad mein aata hai.

Status: 4.0 mein early access, 4.1 mein preview, **Kafka 4.2 mein production-ready**. Cluster pe share feature version enable hona chahiye (versions ke notes dekho), aur 3 se kam brokers wale clusters pe share-state replication settings ghatani padti hain.

```java nocheck
Properties p = new Properties();
p.put("bootstrap.servers", "broker-1.example.com:9092");
p.put("group.id", "thumbnail-workers");                  // a share group
p.put("share.acknowledgement.mode", "explicit");         // default "implicit": next poll() accepts everything
p.put("key.deserializer", StringDeserializer.class.getName());
p.put("value.deserializer", StringDeserializer.class.getName());

try (KafkaShareConsumer<String, String> consumer = new KafkaShareConsumer<>(p)) {
    consumer.subscribe(List.of("image-uploads"));
    while (running) {
        for (ConsumerRecord<String, String> r : consumer.poll(Duration.ofMillis(500))) {
            try {
                makeThumbnail(r.value());
                consumer.acknowledge(r, AcknowledgeType.ACCEPT);
            } catch (TransientStorageException e) {
                consumer.acknowledge(r, AcknowledgeType.RELEASE);   // try again later, maybe on another consumer
            } catch (CorruptImageException e) {
                consumer.acknowledge(r, AcknowledgeType.REJECT);    // never redeliver
            }
        }
        consumer.commitSync();                                      // send the acknowledgements
    }
}
```

### Consumer group ya share group?

| | Consumer group | Share group |
|---|---|---|
| Max parallelism | Partition count | Partitions se zyada consumers |
| Ordering | Per partition (per key) | Koi guarantee nahi |
| Progress tracking | Ek committed offset per partition | Per-record state (acquired, acked, delivery count) |
| Ek record fail | Partition atakta hai (ya retry topic) | Sirf woh record RELEASE/REJECT, baaki chalte hain |
| Redelivery limit / DLQ | Khud banao (retry topics) | Built-in delivery count, 4.4 mein DLQ |
| Replay | Offsets reset karo | Event streaming jaisa replay nahi, queue semantics |
| Use case | Event streams, CDC, per-entity ordered processing | Independent jobs: emails, thumbnails, webhooks, scoring |

Rule of thumb: order ya per-key state chahiye → consumer group. Har message independent task hai aur workers ko partition count se azaad scale karna hai → share group (ya SQS/RabbitMQ agar Kafka already nahi hai).

## Interview traps: "kya hoga?"

### Trap 1: "exactly-once" aur DB

Kafka Streams app `exactly_once_v2` pe hai, aur ek `foreach` mein har record pe Postgres mein insert karta hai. Crash ke baad kya?

**Answer**: Kafka output aur offsets exactly-once hain, par Postgres insert transaction ke bahar hai. Crash/abort ke baad records dobara process honge aur **inserts duplicate** ho sakte hain. Fix: idempotent insert (event id pe unique constraint, `ON CONFLICT DO NOTHING`), ya output Kafka topic mein likho aur ek idempotent sink (Kafka Connect upsert) DB mein le jaaye.

### Trap 2: `acks=all` with `min.insync.replicas=1`

RF 3, `acks=all`, `min.insync.replicas=1` (default). Do followers network issue se ISR se bahar. Leader broker ki disk fail. Acknowledged data ka kya?

**Answer**: Lost. ISR = sirf leader tha, toh `acks=all` ne sirf leader ka likhna dekha. `min.insync.replicas=2` hota toh woh writes reject hote (producer ko error milta, data "acknowledged" hota hi nahi). Toy ka case 3 vs 4.

### Trap 3: idempotence aur producer restart

Idempotent producer on hai. App ne `send()` kiya, timeout ka exception aaya, app restart hua aur usne wahi event dobara bheja. Duplicate?

**Answer**: Haan, ho sakta hai. Restart pe naya PID milta hai aur sequences 0 se; broker ke liye ye alag producer hai. Idempotence sirf ek producer session ke internal retries cover karti hai. Pehla send shayad log mein likha ja chuka tha. `transactional.id` restart ke paar PID/epoch bachata hai (zombie fencing), par app-level resend ka dedupe tab bhi consumer pe hi hona chahiye.

### Trap 4: rebalance beech processing mein

Consumer ne 500 records ka batch liya, 300 process kiye, aur tabhi rebalance hua (naya pod aaya); partition doosre consumer ko gaya. Kya hoga?

**Answer**: Agar commit sirf batch ke end pe hota hai, toh naya owner last committed offset se shuru karega aur woh **300 records dobara** process honge. Purana consumer bhi apna batch khatam karne ki koshish kare aur commit kare toh `CommitFailedException`. Kam karne ke liye: `onPartitionsRevoked` mein jo ho gaya woh commit karo, cooperative/naya protocol (sirf hilne wale partitions revoke), chhote batches. Zero karne ke liye: idempotent consumer.

### Trap 5: 10 minute per batch

Consumer ka har batch ~10 min leta hai (har record pe heavy ML call). Consumer baar-baar group se nikal jaata hai, logs mein heartbeats theek hain. Kyun?

**Answer**: Heartbeat thread `session.timeout` ke liye zinda hone ka saboot deta hai, par `max.poll.interval.ms` (5 min) do `poll()` ke beech ka gap hai. 10 min mein `poll()` nahi hua, toh consumer khud group chhod deta hai, rebalance hota hai, partition doosre ko, jo wahi batch dobara shuru karta hai: infinite loop. Fix: `max.poll.records` ghatao (har batch 1–2 min), processing parallel/async karo (key-based workers + `pause()`/`resume()` taaki poll chalta rahe), ya `max.poll.interval.ms` badhao (par asli crash detection slow hogi). Share groups mein `RENEW` se lock badhate hain.

### Trap 6: key badli, order gaya

`order-events` topic ki key `customerId` thi. Ek naye feature ke saath team ne key `orderId` kar di. Deploy ke dauraan ek order ke events out of order kyun aaye?

**Answer**: Naye events (key = orderId) alag partition mein ja sakte hain jabki usi order ke purane events (key = customerId) purane partition mein pending hain. Do partitions ke beech koi ordering nahi, toh consumer naya event pehle process kar sakta hai. Key change ek migration hai: purana topic drain karo phir switch, ya consumer mein entity version check.

### Trap 7: open transaction aur lag

Ek producer ne transaction shuru kiya aur uska pod freeze ho gaya (lamba GC pause). Downstream `read_committed` consumers ka lag badhne laga, jabki doosre non-transactional producers likh rahe hain aur consumer healthy hai. Kyun?

**Answer**: `read_committed` sirf LSO tak padhta hai, aur LSO us open transaction ke pehle offset pe atka hai. Uske baad likhe gaye non-transactional records bhi tab tak nahi dikhenge jab tak transaction commit/abort na ho, ya `transaction.timeout.ms` (default 60 s) pe coordinator use abort na kare. Lag LSO ke hisaab se monitor karo aur transaction timeout realistic rakho.

### Trap 8: share group se ordering

Team ne `payments` topic pe share group laga diya taaki 50 workers 12 partitions se padh sakein. Ek account ke debit aur credit kabhi-kabhi ulte apply ho rahe hain. Kyun?

**Answer**: Share groups ordering guarantee nahi dete: same partition (same key) ke records alag workers pe ek saath chal sakte hain, aur RELEASE hua record baad mein dobara aata hai. Per-account order chahiye toh consumer group + key = accountId (aur consumer ke andar key-based workers), ya consumer pe version check.

## Quick recap

- Ordering sirf **partition ke andar**. Per-entity order = key. Global order = 1 partition. Partition count, key change, consumer thread pool aur retry topics order todte hain.
- Idempotent producer (3.0 se default) retries se aane wale duplicates aur reordering rokta hai, ≤ 5 in-flight ke saath bhi: PID + epoch + per-partition sequence, broker last 5 batches yaad rakhta hai. Scope = ek producer session.
- Durability: RF 3, `min.insync.replicas=2`, `acks=all`, unclean election off. `min.insync.replicas` ka default 1 hai, toh `acks=all` akela kaafi nahi. ELR (4.1+ naye clusters) clean leaders ke options badhata hai.
- Transactions: `transactional.id` + `initTransactions` (fencing), records turant likhe jaate hain, commit/abort markers, `sendOffsetsToTransaction`, `read_committed` LSO tak padhta hai aur aborted skip karta hai. Abort pe consumer rewind karo; `ProducerFencedException` fatal.
- EOS sirf Kafka-to-Kafka. DB/email/HTTP ke liye idempotent consumer, outbox, idempotency keys.
- Rebalance triggers: join, leave, crash (session timeout), `max.poll.interval.ms`, subscription/partition change. Har rebalance = possible duplicates.
- Eager = sab rukta hai. Cooperative = sirf hilne wale partitions, par do rounds aur sab members. KIP-848 (`group.protocol=consumer`, 4.0 GA) = broker-side assignment (`uniform`/`range`), per-member heartbeat reconciliation, koi global barrier nahi; `session.timeout.ms`, `heartbeat.interval.ms`, `partition.assignment.strategy` client pe nahi chalte.
- Static membership (`group.instance.id`) rolling restarts pe rebalance bachata hai. `onPartitionsRevoked` mein commit, `onPartitionsLost` mein nahi. `CommitFailedException` = tum group se nikale ja chuke the.
- Failures: poison pill seedha DLQ, transient pe blocking retry, retry topics order todte hain, DLQ pe alert + replay.
- Share groups (4.2 production-ready): partition se zyada consumers, per-record ACCEPT/RELEASE/REJECT/RENEW, delivery count limit, ordering nahi.

::: card
@q Kafka ordering ki guarantee kya hai aur ek order ke saare events order mein kaise rakhoge?
@a Order sirf ek partition ke andar guaranteed hai, partitions ke beech nahi. Isliye key = orderId: same key hamesha same partition, toh us order ke events append order mein padhe jaayenge. Global order chahiye toh 1 partition, jo parallelism khatam karta hai. Dhyan: partition count badalna, key badalna, consumer ke andar random thread pool aur retry topics ye order tod sakte hain.
:::

::: card
@q Producer retries order kaise tod sakte hain aur aaj ise kaise rokte hain?
@a Kai requests in flight hon (`max.in.flight.requests.per.connection` default 5) aur pehla batch fail hoke retry ho jabki doosra likh gaya, toh log mein order ulta. Purana fix in-flight = 1 tha. Ab idempotent producer (3.0 se default) har batch pe per-partition sequence bhejta hai; broker gap wala batch `OUT_OF_ORDER_SEQUENCE` se reject karta hai, toh producer pehle wala pehle likhta hai. 5 tak in-flight ke saath order bachta hai.
:::

::: card
@q Idempotent producer andar se kaise kaam karta hai?
@a Start pe broker se producer id (PID) aur epoch milta hai. Har partition ke liye producer sequence number rakhta hai aur har batch pe bhejta hai. Leader har PID ka last sequence aur last 5 batches yaad rakhta hai: next sequence → append, pehle dekha hua → duplicate, offset lauta do, gap → out-of-order reject, purana epoch → fenced. Shart: `acks=all`, retries > 0, in-flight ≤ 5. Scope ek producer session hai; restart pe naya PID.
:::

::: card
@q `acks=0`, `1` aur `all` mein data kab lose hota hai?
@a `acks=0`: producer wait hi nahi karta, kuch bhi kho sakta hai bina pata chale. `acks=1`: leader ne likha aur followers ke copy karne se pehle mara, toh naya leader bina us data ke. `acks=all`: saare current ISR ne likha; lose tab jab ISR sirf leader tak sikud gaya tha (min ISR 1) aur leader gaya, ya unclean election on tha. Standard: RF 3, min ISR 2, acks all, unclean off.
:::

::: card
@q `min.insync.replicas` kya karta hai aur iska default kya hai?
@a Topic/broker config: `acks=all` write tabhi accept jab ISR mein kam se kam itne replicas hon; kam hon toh `NOT_ENOUGH_REPLICAS` aur producer retry karta hai. Default 1 hai, jisse `acks=all` ISR sikudne pe `acks=1` jaisa ho jaata hai. RF 3 ke saath 2 rakho: ek broker down ho toh writes chalte hain, do down toh writes rukte hain par acknowledged data kabhi ek hi machine pe nahi hota. `acks=0/1` pe ye lagta hi nahi.
:::

::: card
@q Unclean leader election kya hai?
@a Jab ISR ka koi replica zinda nahi, tab out-of-sync replica ko leader banana. `unclean.leader.election.enable=true` se partition jaldi available, par jo acknowledged data us replica ke paas nahi tha woh gaya. `false` (default) pe partition offline rehta hai jab tak ISR replica wapas na aaye. Consistency vs availability: payments ke liye false. Kafka 4.1+ ka ELR (eligible leader replicas) clean options badhata hai.
:::

::: card
@q Kafka transactions kaise kaam karte hain?
@a Producer stable `transactional.id` ke saath `initTransactions()` karta hai: coordinator PID deta hai aur epoch bump karke purane zombie instances ko fence karta hai. Records partitions mein turant likhe jaate hain (transactional bit ke saath), consumer offsets `sendOffsetsToTransaction` se usi transaction mein. Commit pe coordinator `__transaction_state` mein prepare likhta hai, phir har partition mein COMMIT control marker, phir complete. Abort pe ABORT markers. Timeout `transaction.timeout.ms` (60 s) pe auto-abort.
:::

::: card
@q `read_committed` aur last stable offset (LSO) kya hai?
@a `isolation.level=read_committed` consumer sirf LSO tak padhta hai, jo sabse purane open transaction ka pehla offset hai (koi open na ho toh high watermark), aur aborted transactions ke records skip karta hai (broker ka aborted-transaction index batata hai). Side effect: ek open transaction uske baad ke non-transactional records ko bhi rok deta hai, toh atka transaction = badhta lag. Default `read_uncommitted` hai, jo aborted data bhi dikhata hai.
:::

::: card
@q Zombie fencing kya hai?
@a Ek instance GC pause ya network partition mein atka, uski jagah naya instance same `transactional.id` ke saath chala, aur purana jaag ke likhne lage: ye zombie hai. `initTransactions()` epoch badha deta hai, toh purane epoch wali har request reject hoti hai (`ProducerFencedException`). Consumer side pe `sendOffsetsToTransaction(offsets, groupMetadata)` group generation se purane consumer ke offset commits bhi fence karta hai. `ProducerFencedException` fatal hai: producer close karo.
:::

::: card
@q Consume-transform-produce loop mein abort ke baad kya karna zaroori hai?
@a Consumer ki position abort ke baad bhi aage ja chuki hoti hai, toh har assigned partition ko last committed offset pe `seek` karo, warna woh records chupchaap skip honge. Fatal errors (`ProducerFencedException`, `OutOfOrderSequenceException`, authorization) pe abort nahi, producer close. Aur downstream consumers pe `read_committed`. Kafka Streams yeh sab `exactly_once_v2` se karta hai.
:::

::: card
@q Kafka exactly-once kya cover nahi karta?
@a Kafka ke bahar ke side effects: DB writes, emails, HTTP calls, payment gateway. Transaction abort se Kafka output invisible hota hai par DB row ya bheji email wapas nahi aati, aur retry pe dobara hoti hai. Iske liye at-least-once + idempotent consumer (event id unique constraint same DB transaction mein), outbox pattern publish ke liye, aur external calls pe idempotency keys.
:::

::: card
@q Consumer group rebalance kab trigger hota hai?
@a Member join (scale up, naya pod), graceful leave (`close()`), crash (heartbeat session timeout tak nahi aaya), processing atakna (`max.poll.interval.ms` cross, client khud group chhodta hai), aur subscription change (topic ke partitions badhe ya regex se naya topic match). Har rebalance mein hile hue partitions ka uncommitted kaam naya owner dobara karta hai.
:::

::: card
@q Eager aur cooperative rebalancing mein farak?
@a Eager mein rebalance pe har member apne saare partitions revoke karta hai, sab rejoin aur sync karte hain, tab tak poora group ruka (stop the world). Cooperative (`CooperativeStickyAssignor`) mein members owned partitions ke saath rejoin karte hain aur processing chalu rakhte hain; sirf hilne wale partitions revoke hote hain aur ek doosre round mein naye owner ko milte hain. Downside: do rounds, aur har round mein saare members shaamil.
:::

::: card
@q KIP-848 ka naya consumer group protocol kya badalta hai?
@a Kafka 4.0 mein GA, client pe `group.protocol=consumer`. Assignment broker ka group coordinator karta hai (server-side `uniform` ya `range`, `group.remote.assignor` se), client-side assignors nahi. Koi group-wide JoinGroup/SyncGroup barrier nahi: har member heartbeat se apna target paata hai aur khud reconcile karta hai, pehle revoke phir naye partitions jab purana owner chhode. Timeouts broker pe (`group.consumer.session.timeout.ms` 45 s, heartbeat 5 s); client ke `session.timeout.ms`, `heartbeat.interval.ms`, `partition.assignment.strategy` supported nahi. Client default abhi `classic`.
:::

::: card
@q Static membership kya hai aur kab use karoge?
@a Consumer pe `group.instance.id` (stable id, jaise pod name) set karo. Restart pe leave request nahi jaati, aur session timeout ke andar same id wapas aaye toh wahi partitions bina rebalance ke milte hain. Rolling deploys aur Kubernetes StatefulSets ke liye. Trade-off: member sach mein mara toh partitions session timeout tak ruke rahenge.
:::

::: card
@q `onPartitionsRevoked` aur `onPartitionsLost` mein kya farak hai?
@a Revoked graceful handover hai: partitions abhi tumhare hain aur jaane wale hain, toh in-flight kaam khatam/drop karke `commitSync` karo. Lost ka matlab partitions chhin chuke hain (session timeout, poll interval cross), koi aur owner ho sakta hai; commit mat karo, sirf local state chhodo. Default `onPartitionsLost` revoked ko call karta hai, toh revoked mein commit ho toh lost override karo.
:::

::: card
@q `CommitFailedException` kab aata hai aur kya karoge?
@a Jab commit ke time group aage badh chuka ho: consumer group se nikala gaya tha (aksar `max.poll.interval.ms` cross hone se) aur partitions kisi aur ko mil gaye. Retriable nahi; matlab woh batch doosra consumer bhi process karega. Log karo, local state chhodo, `poll()` pe wapas jao. Baar-baar aaye toh processing time vs `max.poll.interval.ms` fix karo: `max.poll.records` ghatao ya processing tez karo.
:::

::: card
@q Share groups (KIP-932) kya hain aur consumer group se kab behtar hain?
@a Kafka 4.2 mein production-ready "queues for Kafka". Share group ke kai consumers ek hi partition se records lete hain, toh consumers partitions se zyada ho sakte hain. Har record acquisition lock (30 s default) ke saath milta hai aur individually ACCEPT, RELEASE (dobara bhejo), REJECT ya RENEW hota hai; delivery count limit (default 5) ke baad archive, 4.4 mein DLQ. Ordering guarantee nahi. Independent jobs (emails, thumbnails) ke liye share group; ordered per-key processing ke liye consumer group.
:::

::: card
@q Ek consumer ke andar parallel processing karte hue per-key order aur safe commit kaise rakhoge?
@a Records ko key ke hash se fixed worker queues mein daalo: same key hamesha same worker, jo FIFO process karta hai, toh per-key order bacha aur alag keys parallel. Commit ke liye ek tracker: sirf contiguous done prefix ke baad ka offset commit karo, yaani sabse chhota abhi-pending offset. Queues bhar jaayein toh partitions `pause()` karo, aur rebalance revoke pe workers drain karo.
:::

::: quiz
@q Idempotent producer on hai aur `max.in.flight.requests.per.connection=5`. Pehla batch ek retriable error se fail hota hai jabki doosra batch already bheja ja chuka hai. Log mein order kya hoga?
@options
- Doosra batch pehle, kyunki woh pehle pahuncha
- Dono batches duplicate ho jaayenge
- Producer `ConfigException` dega kyunki in-flight 1 hona chahiye
- Pehla batch pehle; broker doosre ko out-of-order sequence se reject karta hai aur producer sahi order mein dobara bhejta hai
@answer 4
@explain Broker har (PID, partition) ka expected sequence jaanta hai; gap wala batch reject hota hai. Idempotence ke saath 5 tak in-flight allowed hai aur order bachta hai. In-flight = 1 ki zaroorat sirf bina idempotence ke thi.
:::

::: quiz
@q RF 3, `acks=all`, `min.insync.replicas=1`. Dono followers ISR se bahar hain. Producer ke writes ka kya hoga?
@options
- Writes sirf leader pe likh ke acknowledge honge, aur leader gaya toh woh data lose ho sakta hai
- Writes `NOT_ENOUGH_REPLICAS` se reject honge
- Producer automatically `acks=1` pe switch karke warning dega
- Writes tab tak block rahenge jab tak followers ISR mein wapas na aayein
@answer 1
@explain `acks=all` ka matlab saare current ISR members; ISR = sirf leader, toh leader ka likhna kaafi hai. Reject tab hota jab `min.insync.replicas=2` hota.
:::

::: quiz
@q App restart hone ke baad ek event dobara bhejta hai. Producer pe `enable.idempotence=true` hai par `transactional.id` nahi. Kya broker duplicate rokega?
@options
- Haan, idempotence har duplicate rokti hai
- Haan, agar event ki key same hai
- Nahi, restart pe naya producer id milta hai aur broker ke liye ye naya producer hai
- Nahi, kyunki idempotence sirf `acks=1` ke saath kaam karti hai
@answer 3
@explain Dedupe (PID, sequence) pe hai aur ek producer session tak seemit hai. Key se koi dedupe nahi hota. Idempotence ke liye `acks=all` zaroori hai, `acks=1` nahi.
:::

::: quiz
@q Partition mein offsets 0–9 hain. Transaction T offset 3 pe shuru hua aur abhi open hai; offsets 5–9 non-transactional records hain. `read_committed` consumer kahan tak padh sakta hai?
@options
- Offsets 0–2 tak (LSO = 3)
- Offsets 0–9 tak, T ke records chhod ke
- Offsets 0–2 aur 5–9
- Kuch nahi, jab tak T commit na ho
@answer 1
@explain LSO = sabse purane open transaction ka pehla offset = 3. `read_committed` LSO se aage nahi padhta, chahe aage ke records non-transactional hon. Isliye atka hua transaction downstream lag badhata hai.
:::

::: quiz
@q Kafka transaction mein producer `commitTransaction()` karta hai. Consumers ko commit ka pata kaise chalta hai?
@options
- Transaction ke records commit tak broker memory mein rakhta hai aur commit pe likhta hai
- Consumer har record ke liye transaction coordinator se status poochta hai
- ZooKeeper mein transaction status update hota hai
- Coordinator har shaamil partition mein ek COMMIT control record (marker) likhwata hai
@answer 4
@explain Records turant partitions mein likhe jaate hain; commit/abort ka faisla control markers se partitions tak pahunchta hai, aur `read_committed` consumers LSO aur aborted index se decide karte hain. Kafka 4.x mein ZooKeeper hai hi nahi.
:::

::: quiz
@q Consume-transform-produce loop mein `KafkaException` aaya aur tumne `abortTransaction()` kiya. Aur kya zaroori hai?
@options
- Kuch nahi, abort se consumer position bhi wapas chali jaati hai
- Consumer ko har assigned partition ke last committed offset pe `seek` karna
- Producer ko close karke naya `transactional.id` lena
- `enable.auto.commit=true` karna
@answer 2
@explain Abort output aur transaction ke offsets ko discard karta hai, par consumer ki in-memory position aage ja chuki hai. Rewind na kiya toh woh records skip honge. Producer close sirf fatal errors (jaise fencing) pe.
:::

::: quiz
@q 6 partitions, 3 consumers (2-2). Ek 4th consumer join karta hai. Classic protocol ke eager assignor ke saath rebalance ke dauraan kitne partitions ki processing rukegi?
@options
- 0
- 1
- 2
- 6
@answer 4
@explain Eager mein har member rebalance shuru hote hi apne saare partitions revoke karta hai, chahe final assignment mein ek hi partition hile. Cooperative ya `group.protocol=consumer` mein sirf hilne wala partition (yahan 1) rukta.
:::

::: quiz
@q `group.protocol=consumer` ke saath consumer pe `session.timeout.ms=10000` set kiya. Kya hoga?
@options
- Consumer 10 s ka session timeout use karega
- Broker ka timeout override ho jaayega
- Ye config naye protocol ke saath supported nahi; session timeout broker ka `group.consumer.session.timeout.ms` decide karta hai
- Consumer automatically classic protocol pe chala jaayega
@answer 3
@explain KIP-848 mein heartbeat aur session timeouts broker-side configs hain. `session.timeout.ms`, `heartbeat.interval.ms` aur `partition.assignment.strategy` client pe is protocol ke saath supported nahi.
:::

::: quiz
@q Consumer ka `commitSync()` `CommitFailedException` deta hai. Iska sabse sambhav matlab?
@options
- Consumer group se nikala ja chuka tha (aksar `max.poll.interval.ms` cross hone se) aur partitions kisi aur ko assign ho gaye
- Broker ki disk full hai, thodi der baad retry karo
- Offset galat format mein hai
- Topic delete ho gaya
@answer 1
@explain Ye non-retriable hai: group aage badh chuka hai. Batch doosra consumer bhi process karega. Processing time vs `max.poll.interval.ms` fix karo.
:::

::: quiz
@q Kaunsa workload share group ke liye sabse sahi hai?
@options
- Bank account ki ledger entries jo har account ke liye order mein apply honi chahiye
- CDC stream jisse search index update hota hai
- Uploaded images ke thumbnails banana, har image ek independent task, workers partitions se zyada
- Ek compacted topic se latest user profiles padhna
@answer 3
@explain Share groups per-record ack aur partition se zyada consumers dete hain par ordering nahi. Ledger aur CDC ko per-key order chahiye (consumer group), aur compacted latest-state reading bhi consumer group/replay ka kaam hai.
:::
