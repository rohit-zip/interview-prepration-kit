# Message queues, Kafka & pub-sub

Ab tak ke chapters mein zyada tar kaam **synchronous** tha: client ne request bheji, server ne DB se baat ki, jawab wapas. Par asli systems mein bahut saara kaam aisa hota hai jiska jawab user ko **abhi** nahi chahiye: order place hua toh email bhejna, invoice banana, analytics mein count karna, recommendation model ko signal dena. Yeh sab agar order API ke andar synchronously karoge, toh order API utna hi slow aur utna hi fragile hoga jitna sabse kamzor downstream service. Is chapter mein woh tool seekhenge jo har bade system ki reedh ki haddi hai: **message queues aur logs**. Pehle intuition (async kyun, queue vs pub-sub), phir RabbitMQ/SQS vs Kafka, phir Kafka ke internals itni depth mein ki interview mein "Kafka laga dete hain" ke baad ke 10 follow-ups ka jawab de sako.

## Async kyun? Synchronous chain ka dard

Ek e-commerce checkout socho. Order service ko order save karne ke baad yeh sab karna hai:

1. Inventory reserve karna
2. Confirmation email bhejna
3. SMS bhejna
4. Analytics event record karna
5. Loyalty points dena

Synchronous design: order service ek ke baad ek sabko HTTP call karta hai.

```mermaid
flowchart LR
    U[User] --> O[Order service]
    O --> I[Inventory]
    O --> E[Email]
    O --> S[SMS]
    O --> A[Analytics]
    O --> L[Loyalty]
```

Isme teen dard hain:

- **Latency jud-ti hai.** Har call 50–200 ms ki hai toh user 500 ms+ wait karega, sirf isliye ki email chali jaaye. Email user ko 2 second baad mile toh bhi koi farak nahi padta.
- **Availability guna hoti hai (multiply).** Har service 99.9% available hai toh paanch ki chain ≈ 0.999^5 ≈ 99.5%. Matlab SMS provider down hua toh **order hi fail**. Yeh bilkul ulta hai: sabse kam zaroori cheez sabse zaroori cheez ko gira rahi hai.
- **Coupling.** Naya consumer (jaise fraud check) jodna hai toh order service ka code badlo, deploy karo. Order service ko pata hona chahiye ki duniya mein kaun kaun uske events mein interested hai.

Async design: order service order save karta hai, ek **event** "OrderPlaced" ek broker mein daal deta hai, aur turant user ko "order confirmed" bolta hai. Baaki services apni speed se event uthati hain.

```mermaid
flowchart LR
    U[User] --> O[Order service]
    O -->|OrderPlaced| B[("Broker: Kafka / RabbitMQ / SQS")]
    B --> E[Email]
    B --> S[SMS]
    B --> A[Analytics]
    B --> L[Loyalty]
```

Message broker ke chaar bade fayde, interview mein naam se bolo:

| Fayda | Matlab | Example |
|---|---|---|
| **Decoupling** | Producer ko consumers ka pata nahi; naya consumer bina producer badle jud jaata hai | Fraud team ne kal se OrderPlaced sunna shuru kiya, order team ko pata bhi nahi |
| **Load leveling (buffering)** | Spike broker mein jama hota hai, consumer apni steady speed se nikalta hai | Sale ke 10 min mein 10x orders; email service 2x speed se hi kaam karke 30 min mein catch up |
| **Failure isolation** | Consumer down hai toh messages broker mein wait karte hain, producer chalta rehta hai | SMS provider 1 ghanta down, wapas aaya toh pending SMS chale gaye |
| **Fan-out** | Ek event, kai independent consumers | OrderPlaced → email, analytics, loyalty, search index |

### Async ka keemat bhi hai

Async free nahi hai. Interviewer sunna chahta hai ki tumhe trade-off pata hai:

- **Eventual consistency**: order save ho gaya par loyalty points 3 second baad aaye. UI ko isse handle karna padega ("points processing mein hain").
- **Debugging mushkil**: ek request ab 5 services mein bikhri hai, kai seconds mein. Distributed tracing aur correlation id chahiye ([hld-22](#/topic/hld-22)).
- **Duplicates aur ordering**: almost har broker at-least-once deta hai, toh consumers ko idempotent banana padta hai ([hld-17](#/topic/hld-17)).
- **Ek aur system chalana**: broker ka cluster, monitoring, upgrades, capacity planning.

::: tip
Simple rule: **jis kaam ka result user ko response mein chahiye, woh synchronous; jo "iske baad yeh bhi ho jaana chahiye" type kaam hai, woh async.** Payment authorization ka result checkout response mein chahiye (sync). Payment ke baad receipt email, ledger analytics, partner notification async.
:::

## Do models: point-to-point queue vs pub-sub

Messaging ke do basic shapes hain. Inka fark saaf ho toh baaki sab aasaan hai.

### Point-to-point (work queue)

Ek queue, kai consumers, aur **har message sirf ek consumer ko** milta hai. Consumers ek doosre se compete karte hain ("competing consumers" pattern). Yeh **kaam baantne** ke liye hai: 1 lakh images resize karni hain, 20 workers lagao, har image ek hi worker resize kare.

### Publish-subscribe (pub-sub)

Ek topic, kai **subscribers**, aur **har subscriber ko har message ki apni copy** milti hai. Yeh **khabar phailane** ke liye hai: OrderPlaced email ko bhi chahiye, analytics ko bhi, loyalty ko bhi.

```mermaid
flowchart LR
    subgraph Q["Point-to-point: har message ek worker ko"]
        P1[Producer] --> Q1[(Queue)]
        Q1 --> W1[Worker 1]
        Q1 --> W2[Worker 2]
    end
    subgraph T["Pub-sub: har subscriber ko copy"]
        P2[Producer] --> T1[(Topic)]
        T1 --> S1[Email service]
        T1 --> S2[Analytics service]
    end
```

| | Point-to-point queue | Pub-sub |
|---|---|---|
| Ek message kitne consumers ko | Exactly ek (jo pehle uthaye) | Har subscriber ko ek copy |
| Kis liye | Work distribution, background jobs | Event notification, fan-out |
| Consumer badhane ka asar | Throughput badhta hai | Ek aur independent listener judta hai |
| Example | SQS queue, RabbitMQ queue, Celery jobs | SNS topic, RabbitMQ fanout exchange, Kafka topic |

Real systems dono ko milate hain. AWS mein classic combo: **SNS topic → kai SQS queues** (fan-out), aur har SQS queue ke peeche us service ke kai workers (competing). Kafka mein yeh combo built-in hai: **consumer groups**. Ek group ke andar partitions workers mein bant-te hain (queue jaisa), aur alag alag groups sab ko poora data milta hai (pub-sub jaisa). Yeh idea neeche detail mein.

## Queue vs log: RabbitMQ / SQS vs Kafka

Yeh chapter ka sabse important mental model hai. Brokers do family ke hain.

### Family 1: traditional message queue (RabbitMQ, SQS, ActiveMQ)

Broker ek **smart post office** hai. Message aaya, queue mein gaya, consumer ko diya, consumer ne **ack** kiya, broker ne message **delete** kar diya. Broker har message ki state track karta hai: kisko diya, ack aaya ya nahi, kab dobara dena hai.

- **RabbitMQ**: AMQP broker. Producer **exchange** pe bhejta hai; exchange rules (direct, topic pattern jaise `order.*.india`, fanout, headers) se queues mein route karta hai. Per-message ack, `prefetch` (consumer ko ek saath kitne unacked messages), priorities, delayed / TTL messages, dead-letter exchange. Durable aur replicated queues ke liye aajkal **quorum queues** (Raft-based) recommended hain. RabbitMQ mein "streams" bhi hain jo Kafka jaisa log dete hain, par uski pehchaan smart routing wali queue hi hai.
- **Amazon SQS**: fully managed queue, koi server nahi. Consumer message `ReceiveMessage` se leta hai, message **visibility timeout** (default 30 s) ke liye doosron se chhup jaata hai; consumer ne `DeleteMessage` kiya toh gaya, warna timeout ke baad wapas dikhta hai aur doosra consumer le leta hai. **Standard queue**: almost unlimited throughput, at-least-once, ordering best-effort. **FIFO queue**: message group ke andar strict order aur deduplication id se ek dedup window ke andar duplicates hatata hai, throughput limited. Retention default 4 din, max 14 din.

### Family 2: distributed log (Kafka, and similar: Pulsar, Redpanda, Kinesis)

Broker ek **dumb, bahut tez, append-only diary** hai. Message aaya, partition ke end mein append hua, bas. **Consume karne se message delete nahi hota.** Har consumer khud yaad rakhta hai ki diary mein kahan tak padha (**offset**). Message retention policy (jaise 7 din) ke hisaab se hi hat-ta hai.

```mermaid
flowchart LR
    subgraph Log["Partition: append-only log"]
        direction LR
        M0["0"] --- M1["1"] --- M2["2"] --- M3["3"] --- M4["4"] --- M5["5 (new writes here)"]
    end
    CA["Group A offset = 5"] -.-> M5
    CB["Group B offset = 2"] -.-> M2
```

Is ek design choice se sab kuch nikalta hai:

- **Replay**: naya consumer (ya bug fix ke baad purana) offset 0 se poori history dobara padh sakta hai. Queue mein message consume hua toh gaya.
- **Kai readers, zero extra cost**: 10 consumer groups same data padhein, broker pe ek hi copy.
- **Ordering**: partition ke andar strict order, kyunki woh ek append-only file hai.
- **Throughput**: sequential disk writes, OS page cache, batching, compression, aur zero-copy (`sendfile`) se disk se network tak. Ek modest cluster lakhon messages/second asaani se leta hai.
- **Consumer ki zimmedari zyada**: per-message ack nahi, sirf "is partition mein yahan tak padh liya" (offset commit). Ek message fail hua toh usko alag se retry karne ka built-in tareeka nahi (neeche retry topics).

| | RabbitMQ | Amazon SQS | Kafka |
|---|---|---|---|
| Model | Smart broker, queues + exchanges | Managed queue | Distributed append-only log |
| Consume ke baad message | Ack pe delete | Delete call pe delete | Rehta hai (retention tak) |
| Replay | ✗ (streams ke alawa) | ✗ | ✓ offset reset karo |
| Ordering | Per queue (ek consumer ho tab) | FIFO queue: per message group | Per partition |
| Routing | Bahut rich (exchanges, patterns) | Simple (SNS filter policies saath mein) | Topic + key, routing consumer side |
| Per-message ack / retry | ✓ ack, nack, requeue, DLX | ✓ visibility timeout, redrive to DLQ | ✗ offset-based; retry topics khud banao |
| Throughput | Medium-high | High (standard), managed | Bahut high |
| Ops | Cluster chalao | Zero ops | Cluster chalao ya managed (MSK, Confluent) |
| Best for | Task queues, complex routing, RPC-style jobs | AWS mein simple decoupling, jobs | Event streaming, high-volume pipelines, replay, CDC |

::: interview
"Kafka ya RabbitMQ?" ka jawab ek line mein: **"Agar mujhe events ka durable, replayable stream chahiye jo kai teams independently padhein, high throughput aur per-key ordering ke saath, toh Kafka. Agar mujhe jobs baantni hain, har message ka individual ack/retry/delay/priority chahiye, ya complex routing, toh RabbitMQ ya SQS."** Phir example: "Order events Kafka pe (analytics, search, email sab padhenge, aur kal naya consumer replay karega); PDF invoice generation SQS job queue pe."
:::

## Kafka ke building blocks

Ab Kafka andar se. Har term ek baar saaf samajh lo, kyunki interview mein yahi vocabulary bolni hai.

### Broker, cluster, topic

- **Broker**: ek Kafka server process. Production cluster mein typically 3 se lekar sau+ brokers.
- **Topic**: ek naam wali category of events, jaise `orders`, `payments`, `user-clicks`. Topic logical cheez hai; asli data partitions mein hai.

### Partition aur offset

Har topic **N partitions** mein bata hota hai. Har partition ek **ordered, append-only log** hai jo kisi ek broker pe (leader) rehta hai aur baaki brokers pe copies (replicas). Partition ke andar har message ka ek number hota hai: **offset** (0, 1, 2, ...). Offset sirf us partition ke andar meaningful hai; "offset 42" bina partition number ke kuch nahi batata.

Partitions kyun? **Parallelism aur scale.** Ek partition ek broker ki disk aur ek consumer ki speed se bandha hai. 12 partitions = data 12 jagah bikhra, aur 12 consumers parallel padh sakte hain.

### Message (record)

Har record mein: **key** (optional), **value** (bytes: JSON, Avro, Protobuf), **timestamp**, aur **headers** (metadata jaise trace id, event type). Default max message size lagbhag 1 MB hai; bade payloads (images, files) Kafka mein mat daalo, S3 mein rakho aur Kafka mein sirf reference bhejo.

### Producer: key decides the partition

Producer ko record bhejna hai. Partition kaise chuna jaata hai:

- **Key di hai**: `partition = hash(key) % numPartitions` (Java client murmur2 hash use karta hai). **Same key hamesha same partition** (jab tak partition count na badle). Yahi ordering ki chaabi hai.
- **Key null hai**: producer records ko partitions mein spread karta hai. Naye clients "sticky" partitioning karte hain: ek batch ek partition mein bhar ke bhejo, phir agla partition. Isse batches bade aur latency kam.
- **Custom partitioner**: khud ka logic, rare.

Producer records ko memory mein **batch** karta hai (`batch.size`, `linger.ms`) aur compress karke (`compression.type` = lz4 / zstd / snappy / gzip) bhejta hai. Throughput ka bada hissa yahin se aata hai. `linger.ms` thoda badhaoge toh batches bade, throughput zyada, latency thodi zyada.

### Ek toy Kafka: partitions, offsets aur consumer groups

Neeche ek in-memory toy hai: topic = N lists, offset = index, aur har consumer group ka committed offset alag. Isme teen cheezein dikhengi: (1) same key ke events ek hi partition mein aur order mein, (2) commit se pehle crash = duplicate processing, (3) doosra group same log independently padhta hai.

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

// A toy Kafka: a topic is N append-only lists (partitions); an offset is just an index.
final class MiniTopic {
    private final List<List<String>> partitions = new ArrayList<>();

    MiniTopic(int partitionCount) {
        for (int i = 0; i < partitionCount; i++) partitions.add(new ArrayList<>());
    }

    int partitionFor(String key) {                    // same key -> same partition, always
        return Math.floorMod(key.hashCode(), partitions.size());
    }

    void send(String key, String value) {
        partitions.get(partitionFor(key)).add(key + "=" + value);
    }

    int partitionCount() { return partitions.size(); }

    List<String> read(int partition, int fromOffset, int max) {
        List<String> p = partitions.get(partition);
        int to = Math.min(p.size(), fromOffset + max);
        return fromOffset >= to ? List.of() : p.subList(fromOffset, to);
    }

    int endOffset(int partition) { return partitions.get(partition).size(); }
}

// Committed offsets live per (group, partition): every group reads the whole log independently.
final class OffsetStore {
    private final Map<String, Integer> committed = new TreeMap<>();

    int committed(String group, int partition) {
        return committed.getOrDefault(group + "/p" + partition, 0);
    }

    void commit(String group, int partition, int nextOffset) {
        committed.put(group + "/p" + partition, nextOffset);
    }
}

class Main {
    public static void main(String[] args) {
        MiniTopic orders = new MiniTopic(3);
        String[] steps = {"CREATED", "PAID", "SHIPPED"};
        for (String step : steps) {                    // events of 4 orders, interleaved in time
            for (int id = 1; id <= 4; id++) orders.send("order-" + id, step);
        }

        System.out.println("== Partitions (key decides the partition) ==");
        for (int p = 0; p < orders.partitionCount(); p++) {
            System.out.println("p" + p + " " + orders.read(p, 0, 100));
        }

        OffsetStore offsets = new OffsetStore();

        System.out.println("== Group 'billing': crash before commit ==");
        int p = orders.partitionFor("order-1");
        List<String> batch = orders.read(p, offsets.committed("billing", p), 2);
        System.out.println("processed " + batch + " ... crashed before commit");
        batch = orders.read(p, offsets.committed("billing", p), 2);   // restart: resume from committed offset
        System.out.println("after restart processed " + batch + " (duplicates!)");
        offsets.commit("billing", p, offsets.committed("billing", p) + batch.size());
        System.out.println("billing committed offset on p" + p + " = " + offsets.committed("billing", p));

        System.out.println("== Group 'analytics' reads the same log independently ==");
        int total = 0;
        for (int q = 0; q < orders.partitionCount(); q++) {
            total += orders.read(q, offsets.committed("analytics", q), 100).size();
            offsets.commit("analytics", q, orders.endOffset(q));
        }
        System.out.println("analytics read " + total + " events; billing lag on p" + p + " = "
                + (orders.endOffset(p) - offsets.committed("billing", p)));
    }
}
```

```output
== Partitions (key decides the partition) ==
p0 [order-3=CREATED, order-3=PAID, order-3=SHIPPED]
p1 [order-1=CREATED, order-4=CREATED, order-1=PAID, order-4=PAID, order-1=SHIPPED, order-4=SHIPPED]
p2 [order-2=CREATED, order-2=PAID, order-2=SHIPPED]
== Group 'billing': crash before commit ==
processed [order-1=CREATED, order-4=CREATED] ... crashed before commit
after restart processed [order-1=CREATED, order-4=CREATED] (duplicates!)
billing committed offset on p1 = 2
== Group 'analytics' reads the same log independently ==
analytics read 12 events; billing lag on p1 = 4
```

Output ko dhyan se padho:

- Har order ke teen events **apne partition mein sahi order mein** hain (CREATED → PAID → SHIPPED), chahe alag orders ke events time mein mix hue the.
- p1 mein do keys aa gayi aur p1 baaki partitions se double bhara hai. Hashing perfectly balanced nahi hoti; chhote key-space mein skew dikhta hai. Asli systems mein hazaron keys hoti hain toh average ho jaata hai, par **hot key** (ek celebrity, ek bada merchant) ek partition ko bhar sakti hai.
- `billing` ne do events process kiye aur commit se pehle crash hua; restart pe wahi do events **dobara** aaye. Yeh at-least-once hai, aur isliye consumers ko idempotent hona chahiye.
- `analytics` ne poora log apni speed se padha, `billing` ke offset ko chhua bhi nahi. **Lag** = end offset − committed offset, yaani kitna kaam baaki hai.

### Kafka itna tez kyun hai?

Interview mein yeh "why" bolna achha signal hai:

1. **Sequential I/O**: sirf append; disks (HDD bhi) sequential writes mein bahut tez hain. Random seeks nahi.
2. **OS page cache**: Kafka apna bada in-heap cache nahi rakhta; OS ka page cache use karta hai. Recent data padhne wale consumers aksar memory se hi padhte hain.
3. **Zero-copy**: plaintext connections pe data page cache se seedha socket mein (`sendfile`), JVM heap mein copy nahi. (TLS on ho toh yeh fayda kam hota hai.)
4. **Batching + compression**: producer, broker aur consumer sab batches mein kaam karte hain. Network round trips kam.
5. **Partitioning**: kaam brokers aur consumers mein horizontally bat jaata hai.
6. **Dumb broker**: per-message state track nahi, sirf per-group per-partition ek offset.

Partition ka data disk pe **segments** mein hota hai (jaise 1 GB ki files). Purane segments retention ke hisaab se poore delete ho jaate hain; har segment ke saath ek sparse offset index hota hai taaki "offset 1,234,567 se padho" jaldi mil jaaye.

## Keys aur ordering

Kafka ki ordering guarantee ek line mein: **ek partition ke andar order guaranteed hai; partitions ke beech koi order nahi.**

Toh agar tumhe "ek order ke saare events sahi sequence mein process hon" chahiye, toh **key = orderId** rakho. Agar "ek user ke saare events order mein" chahiye, toh key = userId. Poore topic mein global ordering chahiye? Toh sirf **1 partition**, jiska matlab parallelism bhi 1. Almost kabhi global ordering ki zaroorat nahi hoti; zaroorat per-entity ordering ki hoti hai.

### Ordering kab toot-ti hai

- **Partition count badhaya**: `hash(key) % 6` aur `hash(key) % 12` alag partitions dete hain. Badlaav ke baad naye events naye partition mein, purane purane mein; ek consumer naya event purane se pehle padh sakta hai. Isliye partition count shuru mein soch ke rakho (neeche sizing), aur badhana ho toh migration plan ke saath.
- **Producer retries aur in-flight requests**: batch 1 fail hua, batch 2 succeed, batch 1 retry succeed → order ulta. Fix: **idempotent producer** (`enable.idempotence=true`, Kafka 3.0+ ka default), jo `max.in.flight.requests.per.connection` ≤ 5 ke saath bhi per-partition order bachata hai, kyunki broker sequence numbers check karta hai.
- **Consumer andar parallel process kare**: consumer ne poll kiye 500 records ek thread pool mein daal diye; ab order gaya. Order chahiye toh per-key parallelism karo (key ke hash se thread chuno) ya per partition ek thread.
- **Retry topic**: fail hua message retry topic mein gaya aur same key ka agla message aage nikal gaya. Iske baare mein neeche.

### Hot partition

Key-based partitioning ka side effect: ek key bahut hot ho toh uska partition overload. Jaise ek bahut bada seller jiske orders total ka 30% hain. Options: key mein salt (`sellerId#0..7`) jodo agar us seller ke andar strict order zaroori nahi (consumer side pe merge karna padega), ya us entity ke liye alag topic, ya ordering ki requirement ko aur granular key pe le jao (sellerId ki jagah orderId). Yahi problem sharding mein bhi dekhi thi ([hld-11](#/topic/hld-11)).

::: interview
Jab bhi design mein Kafka topic draw karo, saath mein **key bolo**: "`ride-events` topic, key = rideId, taaki ek ride ke events order mein aayein; 48 partitions." Bina key ke topic draw karna = interviewer ka agla sawaal "ordering kaise ensure karoge?"
:::

## Consumer groups aur rebalancing

### Consumer group: queue aur pub-sub ek saath

Consumers ek **group id** ke saath judte hain. Kafka rule: **ek group ke andar, har partition ek waqt pe exactly ek consumer ko assign hota hai.** Ek consumer ke paas kai partitions ho sakte hain.

```mermaid
flowchart LR
    subgraph T["Topic orders: 4 partitions"]
        P0[p0]
        P1[p1]
        P2[p2]
        P3[p3]
    end
    subgraph GA["Group billing (2 consumers)"]
        A1[consumer A1]
        A2[consumer A2]
    end
    subgraph GB["Group analytics (1 consumer)"]
        B1[consumer B1]
    end
    P0 --> A1
    P1 --> A1
    P2 --> A2
    P3 --> A2
    P0 -.-> B1
    P1 -.-> B1
    P2 -.-> B1
    P3 -.-> B1
```

Iska matlab:

- **Group ke andar** = point-to-point (har message group mein ek hi consumer ko). Kaam baant-ne ke liye consumers badhao.
- **Groups ke beech** = pub-sub (har group ko poora data). Naya use case = naya group id.
- **Max parallelism = partition count.** 4 partitions aur 6 consumers? 2 consumers **idle** baithe rahenge. Isliye partitions consumers ki future max count se zyada rakho.

### Offsets commit karna

Consumer ka loop: `poll()` → records process karo → **offset commit** karo ("is partition mein yahan tak ho gaya"). Committed offsets Kafka ke andar hi ek internal compacted topic `__consumer_offsets` mein jaate hain. Consumer restart ho ya partition kisi aur consumer ko jaaye, padhai last committed offset se shuru hoti hai.

- **Auto commit** (`enable.auto.commit=true`, plain Java client ka default): har 5 s background mein commit. Problem: commit processing se pehle ho gaya aur crash hua → message **lost** (at-most-once jaisa); ya processing ke baad, commit se pehle crash → duplicate. Behaviour time pe depend karta hai, control tumhare paas nahi.
- **Manual commit, processing ke baad**: process karo, phir `commitSync()` / `commitAsync()`. Yahi **at-least-once** ka standard tareeka hai. Spring Kafka by default auto-commit band rakhta hai aur container khud processing ke baad commit karta hai ([spring-15](#/topic/spring-15)).
- **Naya group, koi committed offset nahi**: `auto.offset.reset` decide karta hai: `latest` (default: sirf naye messages) ya `earliest` (shuru se). Naya analytics consumer jo history chahta hai, `earliest` lagayega.

### Consumer lag

**Lag = partition ka latest offset − group ka committed offset.** Yeh Kafka monitoring ka sabse important metric hai. Lag lagatar badh raha hai = consumers producers se slow hain; ya toh consumers badhao (partition count tak), ya processing tez karo, ya pata karo ki koi consumer atka hua hai. Burrow, Kafka exporter + Prometheus, ya managed service ke dashboards se monitor hota hai.

### Rebalancing: partitions ka dobara bantwara

Group mein koi consumer juda, gaya, crash hua, ya topic ke partitions badhe, toh partitions ka **rebalance** hota hai. Group coordinator (ek broker) yeh manage karta hai.

Consumer "zinda" hai ya nahi, do tareeke se pata chalta hai:

- **Heartbeats**: background thread heartbeat bhejta hai; `session.timeout.ms` (naye versions mein default 45 s) tak heartbeat nahi aaya toh consumer mara hua maana jaata hai.
- **Poll interval**: do `poll()` calls ke beech `max.poll.interval.ms` (default 5 min) se zyada gaya toh consumer "atka hua" maana jaata hai aur group se nikaala jaata hai. Classic bug: ek batch ki processing slow external call ki wajah se 6 minute le gayi → consumer group se bahar → rebalance → partition kisi aur ko → **wahi batch dobara** → woh bhi 6 minute... infinite rebalance loop. Fix: `max.poll.records` kam karo, processing tez karo, ya timeout badhao.

**Classic (eager) rebalance** "stop the world" tha: har rebalance pe **saare** consumers apne saare partitions chhod dete the, naya assignment aata tha, phir sab dobara shuru. 100 consumers ke group mein ek pod restart = sab ruk gaye.

Isko behtar karne ke steps:

- **Cooperative (incremental) rebalancing**: `CooperativeStickyAssignor`. Sirf woh partitions move hote hain jinhe move hona hai; baaki consumers padhte rehte hain.
- **Static membership** (`group.instance.id`): rolling deploy mein pod restart hua aur session timeout ke andar wapas aa gaya, toh rebalance hi nahi hota; usko wahi partitions wapas milte hain.
- **Naya consumer group protocol (KIP-848)**: Kafka 4.0 mein GA hua. Isme assignment logic broker (group coordinator) pe chala gaya, rebalances fully incremental hain aur group-wide sync barrier nahi hai. Client pe `group.protocol=consumer` set karke use hota hai. Bade groups mein rebalance ka dard kaafi kam hota hai. Classic protocol abhi bhi supported hai.

::: warn
Rebalance ke waqt duplicates aana normal hai: consumer A ne records process kiye par commit nahi kar paaya aur partition B ko chala gaya, toh B last committed offset se padhega. Isliye "rebalance pe duplicates" ka jawab hamesha **idempotent consumer** hai, rebalance ko "fix" karna nahi. Cooperative rebalancing + `onPartitionsRevoked` callback mein commit karke duplicates kam ho sakte hain, zero nahi.
:::

## Replication: leader, followers, ISR aur acks

Ek broker ki disk mar gayi toh data? Kafka har partition ko **replication factor (RF)** ke hisaab se copy karta hai, production mein typically **RF = 3**, teen alag brokers pe (aur rack awareness on ho toh teen alag racks / AZs mein).

- Har partition ka ek **leader** replica hota hai. Producer usi pe likhta hai, aur default mein consumers bhi wahin se padhte hain (KIP-392 ke baad consumers nazdeeki follower se bhi padh sakte hain, cross-AZ cost bachane ke liye).
- **Followers** leader se continuously data fetch karte hain, bilkul ek consumer ki tarah.
- **ISR (in-sync replicas)**: woh replicas jo leader ke saath catch-up mein hain (pichhle `replica.lag.time.max.ms`, default 30 s, ke andar leader ke end tak pahunche). Leader khud bhi ISR mein hai. Slow follower ISR se bahar ho jaata hai, catch up kare toh wapas.
- **High watermark**: woh offset jahan tak data **saare ISR** mein pahunch chuka hai. Consumers ko sirf high watermark tak ka data dikhta hai, taaki woh aisa data na padhein jo leader crash hone pe gayab ho sakta hai.
- Leader mara toh controller ISR mein se naya leader chunta hai. ISR wale replica ke paas saara committed data hai, isliye committed data loss nahi.

Yeh leader-follower replication wahi concept hai jo [hld-10](#/topic/hld-10) mein dekha tha, bas per partition.

### acks aur min.insync.replicas: durability ka dial

Producer ka `acks` setting decide karta hai ki "write successful" kab maana jaaye:

| `acks` | Leader kab success bolta hai | Durability | Latency |
|---|---|---|---|
| `0` | Producer wait hi nahi karta | Message kho sakta hai, pata bhi nahi chalega | Sabse kam |
| `1` | Leader ne apne log mein likh liya | Leader followers ke copy karne se pehle mara toh message gaya | Kam |
| `all` (`-1`) | Saare **ISR** replicas ne likh liya | Sabse strong | Thoda zyada |

`acks=all` Kafka 3.0+ ka default hai. Par ek trap hai: agar ISR sikud ke sirf leader reh gaya, toh `acks=all` bhi effectively `acks=1` ho gaya. Isliye broker/topic setting **`min.insync.replicas`** hai: agar ISR isse chhota hai toh `acks=all` wale writes **reject** (`NotEnoughReplicas` error), data loss ke risk pe chalne ke bajaye.

Standard durable setup, interview mein yaad rakho: **RF = 3, min.insync.replicas = 2, acks = all.** Ek broker down ho toh bhi writes chalte hain (ISR = 2) aur har acknowledged message kam se kam do machines pe hai. Do broker down hon toh writes ruk jaate hain (availability ke upar durability), par reads chalte rehte hain.

**Unclean leader election** (`unclean.leader.election.enable`, default `false`): agar saare ISR mar gaye aur sirf ek out-of-sync replica bacha hai, kya usko leader bana dein? `true` = availability wapas par kuch acknowledged messages **lost**; `false` = partition unavailable jab tak ISR wala replica wapas na aaye. Payments jaise data ke liye `false`; metrics/logs ke liye kabhi kabhi `true` chalta hai. Yeh seedha CAP ka trade-off hai ([hld-14](#/topic/hld-14)).

### KRaft: ZooKeeper gaya

Purane Kafka mein cluster metadata (kaunse topics, kaun leader, ISR, configs) **ZooKeeper** mein rehta tha, ek alag system jo chalana padta tha. **KRaft** mode mein Kafka khud ek Raft-based **controller quorum** (typically 3 controllers) chalata hai, aur metadata ek internal replicated log mein rehta hai ([hld-15](#/topic/hld-15) mein Raft basics). Fayde: ek hi system chalana, tez controller failover, aur zyada partitions support. **Kafka 4.0 (2025) se ZooKeeper mode poori tarah hata diya gaya**: Kafka 4.x sirf KRaft pe chalta hai. Interview mein "Kafka uses ZooKeeper" bolna ab purani jaankari lagti hai.

## Retention aur log compaction

Kafka consume hone pe delete nahi karta, toh data kab hat-ta hai? **Retention policy** (per topic, `cleanup.policy`):

### Delete policy (time / size)

`cleanup.policy=delete`: segments jo `retention.ms` (default 7 din) se purane hain ya partition `retention.bytes` se bada ho gaya, poore segments delete. Use case: event streams, logs, clickstream. Retention jitna lamba, replay window utna bada aur disk utni zyada. Example: 50 MB/s × 86,400 s × 7 din ≈ 30 TB, × RF 3 ≈ 90 TB raw disk (approx). Isiliye naye Kafka versions mein **tiered storage** hai (KIP-405): purane segments sasti object storage (S3 jaisi) mein, recent wale local disk pe. Isse lambi retention sasti ho jaati hai.

### Compaction policy

`cleanup.policy=compact`: Kafka har key ka **sirf latest value** rakhta hai; purane values background mein hat jaate hain. Order maintained rehta hai, offsets nahi badalte (beech ke gaps aa jaate hain).

```text
Before compaction:  k1=A  k2=B  k1=C  k3=D  k2=E  k1=null
After compaction:   k3=D  k2=E  k1=null   (k1's tombstone removed later)
```

- **Tombstone**: value = null wala record matlab "yeh key delete karo". Kuch der (`delete.retention.ms`) ke baad tombstone bhi hat jaata hai.
- Use case: **"latest state per key" ka changelog**: user profile updates, product prices, config, CDC streams jahan sirf current row chahiye, Kafka Streams ke state stores, aur `__consumer_offsets` khud. Naya consumer compacted topic ko shuru se padhe toh har key ki current state mil jaati hai, bina saari history ke.

`compact,delete` dono saath bhi set ho sakte hain: latest per key, aur bahut purani keys bhi hata do.

## Delivery semantics: at-most, at-least, exactly-once

Messaging mein teen guarantees ka naam aata hai. Pehle samjho ki duplicates aur losses aate kahan se hain.

| Semantics | Matlab | Kaise milta hai | Risk |
|---|---|---|---|
| **At-most-once** | Har message 0 ya 1 baar process | Pehle offset commit, phir process; producer `acks=0`, no retries | Crash pe loss |
| **At-least-once** | Har message 1 ya zyada baar | Pehle process, phir commit; producer retries + `acks=all` | Duplicates |
| **Exactly-once** | Effect exactly ek baar | Idempotent producer + transactions (Kafka ke andar), ya at-least-once + idempotent consumer | Complexity, Kafka ke bahar automatic nahi |

### Duplicates do jagah se aate hain

1. **Producer side**: producer ne bheja, broker ne likha, par ack network mein kho gaya. Producer retry karta hai → log mein **do copies**.
2. **Consumer side**: consumer ne process kiya (email bhej di), offset commit se pehle crash / rebalance → restart pe wahi message dobara → **do emails**. Toy demo mein yahi dikha.

### Idempotent producer

Producer side ka fix built-in hai. `enable.idempotence=true` (Kafka 3.0+ default) pe broker har producer ko ek **producer id (PID)** deta hai aur producer har partition ke liye har batch pe **sequence number** lagata hai. Broker ko same PID + sequence dobara mila toh woh chupchaap duplicate drop kar deta hai, aur sequence gap mila toh error. Result: producer retries se na duplicates, na reordering (per partition, per producer session).

### Transactions: read-process-write exactly-once

Stream processing ka common pattern: topic A se padho, kuch compute karo, topic B mein likho, offset commit karo. Teeno ek atomic unit hone chahiye. Kafka transactions yahi dete hain:

- Producer ko `transactional.id` do. `beginTransaction()` → output records bhejo → `sendOffsetsToTransaction(...)` se consumer offsets bhi **usi transaction** mein → `commitTransaction()`.
- Downstream consumers `isolation.level=read_committed` rakhein taaki aborted transactions ka data na dikhe.
- Kafka Streams mein yeh sab ek config hai: `processing.guarantee=exactly_once_v2`.

```java nocheck
Properties p = new Properties();
p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, "kafka:9092");
p.put(ProducerConfig.ACKS_CONFIG, "all");                 // default since Kafka 3.0
p.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, true);    // default since Kafka 3.0
p.put(ProducerConfig.TRANSACTIONAL_ID_CONFIG, "fraud-scorer-1");
KafkaProducer<String, String> producer = new KafkaProducer<>(p, new StringSerializer(), new StringSerializer());
producer.initTransactions();

while (true) {
    ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(500));
    if (records.isEmpty()) continue;
    producer.beginTransaction();
    try {
        Map<TopicPartition, OffsetAndMetadata> offsets = new HashMap<>();
        for (ConsumerRecord<String, String> r : records) {
            producer.send(new ProducerRecord<>("payment-scores", r.key(), score(r.value())));
            offsets.put(new TopicPartition(r.topic(), r.partition()), new OffsetAndMetadata(r.offset() + 1));
        }
        // Output records and consumed offsets commit atomically, or not at all.
        producer.sendOffsetsToTransaction(offsets, consumer.groupMetadata());
        producer.commitTransaction();
    } catch (KafkaException e) {
        producer.abortTransaction();   // real code: on fatal errors (e.g. ProducerFencedException) close instead
        // and rewind the consumer to the last committed offsets before retrying
    }
}
```

### Exactly-once ka asli sach

Kafka ka exactly-once **Kafka ke andar** (Kafka → process → Kafka) kaam karta hai. Jaise hi side effect bahar gaya (email bheji, payment gateway call kiya, Postgres mein row likhi), Kafka uski guarantee nahi de sakta. Email bhej di aur crash hua → Kafka transaction abort hoga, par email wapas nahi aayegi.

Bahar ki duniya ke liye formula: **at-least-once delivery + idempotent consumer = effectively-once processing.**

- Har event mein ek unique **event id** ho.
- Consumer ek `processed_events` table (inbox) mein event id store kare, **usi DB transaction mein** jisme business update ho. Event id pehle se hai → skip. (Detail: [hld-17](#/topic/hld-17) idempotency, [hld-19](#/topic/hld-19) inbox pattern.)
- Ya operation naturally idempotent ho: `SET status = 'SHIPPED'` safe hai, `balance = balance + 100` nahi.
- External APIs ko **idempotency key** bhejo (Stripe-style).

::: interview
Interviewer: "Kafka exactly-once deta hai na, toh duplicates ki tension kyun?" Strong jawab: "Kafka ka EOS idempotent producer aur transactions se Kafka-to-Kafka pipelines mein milta hai. Mera consumer DB likh raha hai aur email bhej raha hai, jo Kafka transaction ke bahar hai. Isliye main at-least-once maan ke chalunga: commit after processing, aur consumer idempotent: event id ka dedup table usi DB transaction mein jisme business write hai, aur external calls pe idempotency key."
:::

## Back-pressure aur consumer lag

**Back-pressure** = jab downstream slow ho toh upstream ko dheema karne ka mechanism, taaki koi beech mein memory se na phat jaaye.

- **Kafka consumers pull karte hain.** Broker zabardasti push nahi karta; consumer apni speed se `poll()` karta hai. Isliye slow consumer khud overload nahi hota, bas **lag** badhta hai, aur data disk pe safe pada rehta hai. Yeh natural back-pressure hai. Asli sawaal hai: lag retention se pehle khatam hoga ya nahi? Lag 7 din ki retention cross kar gaya toh **data consume hone se pehle delete**.
- **Consumer ke andar**: agar tum `poll()` ke records ko ek unbounded in-memory queue / thread pool mein daal ke turant agla `poll()` kar rahe ho, toh tumne back-pressure tod diya; memory phategi. Bounded queue rakho, ya `consumer.pause(partitions)` jab andar ka buffer bhara ho aur `resume()` jab khaali.
- **Producer side**: producer ka apna buffer hai (`buffer.memory`). Broker slow hua aur buffer bhara toh `send()` block karta hai `max.block.ms` tak, phir exception. Tumhare API ko decide karna hai: client ko 503 dena hai ya kuch aur.
- **RabbitMQ**: push model hai, isliye `prefetch` (QoS) limit zaroori hai: consumer ke paas max N unacked messages. Bina prefetch ke broker ek slow consumer pe hazaron messages phek dega. RabbitMQ memory/disk alarms pe publishers ko block bhi karta hai.
- **SQS**: consumer pull karta hai; long polling (`WaitTimeSeconds` up to 20 s) use karo taaki khaali receive calls ka kharcha kam ho. Processing visibility timeout se lambi chali toh message doosre consumer ko bhi mil jaayega (duplicate), toh timeout processing time se zyada rakho ya extend karo.

Lag badh raha hai toh options, order mein: (1) dekho koi consumer atka toh nahi (ek poison message, ek slow dependency), (2) consumers badhao (partition count tak), (3) processing batch karo (DB mein ek ek row ki jagah batch insert), (4) partitions badhao (ordering impact soch ke), (5) agar sach mein bahut peeche ho toh non-critical events skip karke latest se padhna (analytics jaisi cheezon ke liye).

## Failure handling: retry topics aur DLQ

Consumer ko ek message mila jo process nahi ho raha: JSON kharab hai (**poison pill**), ya downstream API 500 de raha hai. Kafka mein per-message nack nahi hai; offset aage nahi badhaya toh poora partition **atak** jaata hai, aur peeche ke saare messages bhi wait karte hain.

Do tarah ki failures alag treat karo:

- **Transient** (timeout, 503, DB failover): thodi der baad retry se theek ho jaayegi.
- **Permanent** (invalid data, schema mismatch, business rule violation): kitni bhi baar retry karo, fail hi hoga.

### Blocking retry

Consumer wahi message kuch baar (backoff ke saath, [hld-21](#/topic/hld-21)) wahin retry karta hai. Ordering bachti hai, par us beech partition ruka rehta hai. Chhote transient errors ke liye theek (jaise 3 tries, 1 s tak).

### Non-blocking retry topics + DLQ

Message fail hua toh usse **retry topic** mein daal do aur original partition mein aage badh jao. Alag alag delays ke retry topics:

```mermaid
flowchart LR
    M[orders] --> C[Consumer]
    C -->|fail| R1["orders-retry-10s"]
    R1 --> C1[Retry consumer]
    C1 -->|fail again| R2["orders-retry-5m"]
    R2 --> C2[Retry consumer]
    C2 -->|still failing| D["orders-dlq"]
    D --> H["Alert + manual / tool-based replay"]
```

- Retry consumer message ke header se time dekhta hai aur tab tak ruk-ta hai jab tak delay poora na ho (ya partition pause karta hai).
- Kuch attempts ke baad message **DLQ (dead letter queue / topic)** mein, error details headers mein (exception, original topic, partition, offset). DLQ pe **alert** lagao aur replay ka tool banao; DLQ jisme koi dekhta nahi, woh data ka kabristan hai.
- Permanent errors (deserialization fail, validation) seedha DLQ, retry waste mat karo.
- **Trade-off**: retry topic se **ordering toot-ti hai**. Order-42 ka "PAID" retry mein gaya aur "SHIPPED" aage process ho gaya. Jahan per-key ordering critical hai, wahan blocking retry karo, ya us key ke baad ke messages bhi park karo (complex), ya consumer ko out-of-order events handle karna sikhao (version check, state machine).

SQS aur RabbitMQ mein yeh built-in jaisa hai: SQS ki **redrive policy** (`maxReceiveCount` ke baad DLQ), RabbitMQ ka **dead-letter exchange**. Kafka mein yeh client/framework level pe hota hai: Spring Kafka ka `DefaultErrorHandler` + `DeadLetterPublishingRecoverer` aur `@RetryableTopic` ([spring-15](#/topic/spring-15)).

## Partition count kaise decide karein

Interview mein "kitne partitions?" ka jawab formula se do, number ratta mat maaro.

**Step 1: throughput target.** Peak write throughput T (MB/s). Ek partition pe producer kitna likh sakta hai (p) aur ek consumer ek partition se kitna process kar sakta hai (c), measure karo ya assume karo. Rough planning number: ek partition pe lagbhag ~10 MB/s (hardware aur message size pe bahut depend karta hai; sirf ballpark).

```text
partitions >= max(T / p, T / c)
```

Aksar bottleneck consumer hota hai, broker nahi. Example: 20,000 events/s, consumer har event pe ek 5 ms ka DB call karta hai → ek consumer thread ≈ 200 events/s → kam se kam 100 parallel consumers → **≥ 100 partitions** (ya consumer batch/async I/O se tez karo).

**Step 2: growth.** Partition count badhana key → partition mapping todta hai, aur **kam karna possible hi nahi** (naya topic banao aur migrate karo). Isliye 1–2 saal ki growth ke liye plan karo: aaj 30 chahiye toh 60 rakh lo.

**Step 3: consumer parallelism.** Max consumers per group = partitions. Future mein 40 pods chahiye toh kam se kam 40 partitions.

**Bahut zyada partitions ka bhi kharcha hai:**

- Har partition = files, memory buffers, replication traffic; broker pe metadata aur leader elections ka load. KRaft ne limits kaafi badha di hain, par free nahi.
- Producer batches partitions mein bat jaate hain → chhote batches → kam throughput aur zyada requests.
- Rebalance aur failover mein zyada partitions move hote hain.
- `acks=all` ke saath end-to-end latency thodi badh sakti hai.

Practical defaults: chhote topics ke liye 6–12, high-volume topics ke liye dozens se low hundreds; aur aise numbers jo consumers ke counts se achhe se divide hon (12, 24, 48, 60).

::: tip
Sizing bolte waqt ek line mein numbers do: "Peak 50k events/s, avg 1 KB = 50 MB/s. Consumer ek partition pe ~5 MB/s process karta hai, toh 10 minimum; 3x growth aur deploys ke liye headroom ke saath **48 partitions**, RF 3. Retention 3 din = 50 MB/s × 259,200 s ≈ 13 TB × 3 ≈ 39 TB (approx)." Estimation ki practice [hld-07](#/topic/hld-07) mein ki thi.
:::

## Nayi cheezein: share groups ("queues for Kafka")

Kafka ki ek purani limitation: consumer group mein parallelism partition count se bandha hai, aur per-message ack nahi hai. Isliye "job queue" use cases ke liye log RabbitMQ/SQS chunte the. Kafka 4.x mein **share groups** (KIP-932, informally "queues for Kafka") aaye hain: ek share group ke consumers ek hi partition ke records bhi aapas mein baant sakte hain, aur records **individually acknowledge / release / reject** hote hain, kuch had tak traditional queue jaisa (ordering guarantee isme nahi milti). Yeh feature early access aur preview stages se guzra hai aur versions ke saath mature ho raha hai, toh production mein use karne se pehle apne Kafka version ki release notes check karo. Interview mein mention karna achha signal hai, par design ka base mat banao.

## Real-world patterns jahan Kafka aata hai

| Use case | Kaise |
|---|---|
| Event-driven microservices | Har service apne domain events publish karti hai (OrderPlaced, PaymentCaptured); doosri services subscribe |
| Activity tracking / clickstream | Website events → Kafka → real-time dashboards + data lake (S3) + ML features |
| Log / metrics aggregation | App logs → Kafka → Elasticsearch / observability backend |
| CDC (change data capture) | Debezium DB ka binlog/WAL padh ke row changes Kafka mein; cache invalidation, search index, analytics sync ([hld-19](#/topic/hld-19)) |
| Stream processing | Kafka Streams / Flink se windowed aggregations: fraud score, ad clicks per minute ([hld-d18](#/topic/hld-d18)) |
| Buffer for spiky writes | Spike Kafka absorb kare, consumers DB mein steady rate se likhein |
| Notifications fan-out | Event → notification service → push/email/SMS workers ([hld-d07](#/topic/hld-d07)) |

## Interview angle

Design mein broker ka box banaate hi yeh checklist bolo (har point ek line):

1. **Kyun async**: decoupling, spike buffering, failure isolation, fan-out. Kya sync rahega aur kya async.
2. **Kaunsa broker**: replay aur multiple consumers aur high throughput → Kafka; job queue, per-message retry, routing → SQS / RabbitMQ.
3. **Topic aur key**: `order-events`, key = orderId (per-order ordering).
4. **Partitions aur RF**: throughput aur consumer parallelism se count; RF 3, min ISR 2, acks all.
5. **Delivery semantics**: at-least-once + idempotent consumers (event id dedup); Kafka transactions sirf Kafka-to-Kafka.
6. **Failures**: retry with backoff, retry topics, DLQ with alerting aur replay tool, poison pill handling.
7. **Back-pressure aur monitoring**: consumer lag alerts, retention > worst-case lag, autoscale consumers on lag.
8. **Schema**: Avro/Protobuf + schema registry, backward-compatible changes (naye fields optional).

Common follow-ups:

- **"Consumer down tha 2 ghante, kya hoga?"** → Messages retention ke andar safe hain; wapas aake committed offset se padhega, lag dheere dheere khatam. Retention lag se lambi honi chahiye.
- **"Ek message baar baar fail ho raha hai aur partition atak gaya?"** → Poison pill: limited retries, phir DLQ, aur aage badho. Deserialization errors ke liye error-handling deserializer.
- **"Order ke events out of order aa rahe hain?"** → Key = orderId, idempotent producer, consumer mein per-key sequential processing; aur consumer mein version/state check taaki purana event naye ko overwrite na kare.
- **"Kafka down ho gaya toh order API?"** → Producer buffer kuch der sambhalega; uske baad ya toh API fail kare, ya **transactional outbox** ([hld-19](#/topic/hld-19)): order + event ek DB transaction mein, relay baad mein Kafka ko bhejega. Order API Kafka ki availability se decouple.
- **"DB update aur Kafka publish dono atomic kaise?"** → Dual-write problem; outbox ya CDC. Yeh agle chapter ka topic hai.

::: interview
Senior-level signal: Kafka ko "magic durable pipe" mat bolo. Bolo **kya guarantee hai aur kya nahi**: "Per-partition ordering hai, global nahi; acknowledged writes RF 3 + min ISR 2 se do brokers pe hain; delivery at-least-once hai, toh har consumer event id se dedup karega; aur lag ko retention ke andar rakhne ke liye lag-based autoscaling aur alerts." Itna bol diya toh interviewer ke aadhe follow-ups khatam.
:::

## Quick recap

- Async messaging = decoupling, load leveling, failure isolation, fan-out. Keemat: eventual consistency, duplicates, debugging, ek aur system.
- **Point-to-point** (har message ek worker) vs **pub-sub** (har subscriber ko copy). Kafka consumer groups dono dete hain: group ke andar queue, groups ke beech pub-sub.
- **Queue (RabbitMQ / SQS)**: ack pe delete, per-message retry/DLQ, rich routing. **Log (Kafka)**: append-only, retention tak rehta hai, offsets consumer ke, replay, bahut high throughput.
- Kafka: topic → partitions → offsets. Key ka hash partition decide karta hai. **Ordering sirf partition ke andar**. Partition count badhane se key mapping badalti hai.
- Consumer group: har partition group mein ek consumer ko; max parallelism = partitions. Commit after processing = at-least-once. Lag = end offset − committed offset.
- Rebalancing: heartbeats + `max.poll.interval.ms`; eager → cooperative → static membership → naya consumer group protocol (KIP-848, Kafka 4.0 GA).
- Replication: leader + followers, ISR, high watermark. Durable setup: **RF 3, min.insync.replicas 2, acks all**, unclean leader election off.
- Kafka 4.x **sirf KRaft** pe; ZooKeeper hata diya gaya.
- Retention: delete (time/size, tiered storage) ya compact (latest value per key, tombstones).
- Delivery: at-most / at-least / exactly-once. Idempotent producer (PID + sequence) + transactions = Kafka-to-Kafka EOS. Bahar ke side effects ke liye at-least-once + idempotent consumer.
- Back-pressure: pull model, lag monitor karo, retention > lag; RabbitMQ mein prefetch; SQS visibility timeout.
- Failures: transient vs permanent; blocking retry vs retry topics + DLQ (ordering trade-off); DLQ pe alert + replay.
- Partitions = max(T/p, T/c) + growth headroom; kam nahi kar sakte; bahut zyada ka bhi kharcha.

::: card
@q Message queue / broker kyun lagate hain? Chaar fayde batao.
@a (1) Decoupling: producer ko consumers ka pata nahi, naya consumer bina producer badle judta hai. (2) Load leveling: spike broker mein buffer hota hai, consumer steady speed se nikalta hai. (3) Failure isolation: consumer down hai toh messages wait karte hain, producer chalta rehta hai. (4) Fan-out: ek event kai independent services tak. Keemat: eventual consistency, duplicates, debugging mushkil, ek aur system chalana.
:::

::: card
@q Point-to-point queue aur pub-sub mein kya fark hai?
@a Point-to-point mein har message sirf ek consumer ko milta hai (competing consumers), kaam baant-ne ke liye: image resize jobs. Pub-sub mein har subscriber ko har message ki apni copy milti hai, event notification ke liye: OrderPlaced email, analytics, loyalty sabko. Kafka consumer groups dono dete hain: group ke andar queue jaisa, alag groups ke beech pub-sub.
:::

::: card
@q Kafka (log) aur RabbitMQ/SQS (queue) mein core design fark kya hai?
@a Queue broker smart hai: har message ki state track karta hai aur ack pe delete karta hai; per-message retry, delay, priority, routing milta hai, par replay nahi. Kafka ek append-only log hai: consume se delete nahi hota, retention tak rehta hai, har consumer group apna offset rakhta hai. Isse replay, kai readers bina extra copy, per-partition ordering aur bahut high throughput milta hai, par per-message ack/retry khud banana padta hai.
:::

::: card
@q Kafka mein ordering guarantee kya hai aur ek order ke events ka order kaise ensure karoge?
@a Ordering sirf ek partition ke andar guaranteed hai, partitions ke beech nahi. Same key hamesha same partition mein jaati hai (hash(key) % partitions), toh key = orderId rakho. Saath mein idempotent producer (retries pe reorder nahi), aur consumer side pe per-key sequential processing. Partition count badhaya toh key mapping badal jaati hai, ordering us waqt toot sakti hai.
:::

::: card
@q Consumer group kaise kaam karta hai? 4 partitions aur 6 consumers ho toh?
@a Ek group ke andar har partition ek waqt pe exactly ek consumer ko assign hota hai; ek consumer ke paas kai partitions ho sakte hain. Isliye group ki max parallelism = partition count. 4 partitions aur 6 consumers mein 2 consumers idle rahenge (standby ki tarah). Alag group id wale consumers poora data independently padhte hain.
:::

::: card
@q Consumer lag kya hai aur kyun important hai?
@a Lag = partition ka latest offset minus group ka committed offset, yaani kitne messages abhi process hone baaki hain. Lagatar badhta lag matlab consumers producers se slow hain ya koi consumer atka hai. Danger: lag retention period cross kar gaya toh data consume hone se pehle delete ho jaayega. Lag pe alert aur lag-based autoscaling lagao.
:::

::: card
@q Rebalance kab hota hai, aur use kam disruptive kaise banate hain?
@a Jab consumer group mein koi juda, gaya, crash hua (heartbeat `session.timeout.ms` tak nahi aaya), `max.poll.interval.ms` se zyada processing mein atka, ya partitions badhe. Eager rebalance mein sab consumers saare partitions chhod dete the. Improvements: cooperative sticky assignor (sirf zaroori partitions move), static membership `group.instance.id` (rolling restart pe rebalance nahi), aur Kafka 4.0 mein GA hua naya consumer group protocol (KIP-848) jisme assignment broker pe aur fully incremental hai.
:::

::: card
@q ISR kya hai aur high watermark kya karta hai?
@a ISR (in-sync replicas) woh replicas hain jo leader ke saath caught up hain (`replica.lag.time.max.ms` ke andar); leader bhi ISR mein hai. Slow follower ISR se bahar ho jaata hai. High watermark woh offset hai jahan tak data saare ISR mein pahunch chuka hai; consumers sirf usi tak padhte hain, taaki leader crash pe gayab hone wala data kabhi dikhe hi nahi. Naya leader ISR mein se chuna jaata hai.
:::

::: card
@q acks=0, 1 aur all mein kya fark hai? min.insync.replicas kyun chahiye?
@a acks=0: producer wait nahi karta, loss ka pata bhi nahi. acks=1: leader ne likha toh success, par followers ke copy se pehle leader mara toh loss. acks=all: saare ISR ne likha tab success. Par ISR sikud ke sirf leader bacha toh all bhi 1 jaisa ho jaata hai, isliye min.insync.replicas: ISR isse chhota ho toh writes reject. Standard: RF 3, min ISR 2, acks all.
:::

::: card
@q Unclean leader election kya hai aur kab on karoge?
@a Jab saare in-sync replicas mar jaayein aur sirf out-of-sync replica bacha ho, toh usse leader banana unclean election hai. On (true): partition jaldi available, par kuch acknowledged messages lost. Off (default false): partition unavailable jab tak ISR wala replica wapas na aaye, par data loss nahi. Payments/orders ke liye off; metrics/logs jaise loss-tolerant data ke liye kabhi on. Yeh availability vs consistency ka trade-off hai.
:::

::: card
@q KRaft kya hai? Kafka 4.x mein ZooKeeper ka kya hua?
@a Pehle Kafka cluster metadata (topics, leaders, ISR, configs) ZooKeeper mein rakhta tha, ek alag system. KRaft mein Kafka khud ek Raft-based controller quorum chalata hai aur metadata ek internal replicated log mein rakhta hai. Fayde: ek hi system, tez failover, zyada partitions. Kafka 4.0 se ZooKeeper mode hata diya gaya; Kafka 4.x sirf KRaft pe chalta hai.
:::

::: card
@q Log compaction kya hai? Kab use karte hain?
@a `cleanup.policy=compact` mein Kafka har key ka sirf latest value rakhta hai, purane values background mein hat jaate hain; order aur offsets same rehte hain. Value null wala record tombstone hai (key delete). Use: "latest state per key" changelogs, jaise user profile, product price, CDC current state, Kafka Streams state stores, aur `__consumer_offsets`. Naya consumer shuru se padhe toh har key ki current state mil jaati hai.
:::

::: card
@q At-most-once, at-least-once aur exactly-once consumer side pe kaise milte hain?
@a At-most-once: pehle offset commit, phir process; crash pe message lost. At-least-once: pehle process, phir commit; crash pe duplicate. Exactly-once: Kafka-to-Kafka mein transactions (output records aur consumed offsets ek atomic commit) aur read_committed consumers; bahar ke side effects (DB, email) ke liye at-least-once + idempotent consumer = effectively-once.
:::

::: card
@q Idempotent producer kaise kaam karta hai?
@a `enable.idempotence=true` (Kafka 3.0+ default) pe broker producer ko ek producer id (PID) deta hai aur producer har partition pe har batch ko sequence number deta hai. Ack kho gaya aur producer ne retry kiya toh broker same PID + sequence dekh ke duplicate drop kar deta hai; sequence gap ho toh error. Isse retries se na duplicates aate hain na per-partition reordering, chahe 5 tak in-flight requests hon.
:::

::: card
@q Kafka "exactly-once" hai, phir bhi consumer ko idempotent kyun banate hain?
@a Kafka ka EOS sirf Kafka ke andar hai: read from Kafka, write to Kafka, offsets commit, sab ek transaction mein. Agar consumer DB mein likhta hai, email bhejta hai ya payment API call karta hai, woh Kafka transaction ke bahar hai: crash pe Kafka abort karega par email wapas nahi aayegi. Isliye event id ka dedup (inbox table, same DB transaction mein) ya naturally idempotent operations, aur external calls pe idempotency keys.
:::

::: card
@q Poison pill message kya hai aur Kafka consumer mein kaise handle karoge?
@a Aisa message jo kabhi process nahi hoga (kharab JSON, schema mismatch, invalid data). Kafka mein offset aage nahi badha toh poora partition atak jaata hai. Fix: transient aur permanent errors alag karo; transient ke liye limited retries with backoff (blocking ya retry topics), permanent ko seedha DLQ topic mein error headers ke saath daal ke aage badho. DLQ pe alert aur replay tool zaroori.
:::

::: card
@q Retry topics ka trade-off kya hai?
@a Fayda: failed message retry topic (jaise retry-10s, retry-5m) mein jaata hai aur main partition aage badhta rehta hai, toh ek kharab message baaki sabko block nahi karta. Nuksaan: same key ke messages ka order toot jaata hai, kyunki baad wala message pehle process ho sakta hai. Jahan per-key ordering critical hai wahan blocking retry, ya consumer ko version/state check se out-of-order events handle karna sikhao.
:::

::: card
@q Kafka topic ke liye partition count kaise decide karoge?
@a Formula: partitions >= max(T/p, T/c), jahan T peak throughput, p per-partition producer throughput, c per-partition consumer throughput (aksar consumer bottleneck hota hai). Phir future consumer parallelism aur 1–2 saal ki growth ka headroom, kyunki partitions kam nahi ho sakte aur badhane se key mapping badalti hai. Bahut zyada partitions ka bhi kharcha: metadata, chhote batches, lambe rebalances. Numbers 12, 24, 48 jaise rakho.
:::

::: card
@q Kafka mein back-pressure kaise kaam karta hai?
@a Consumers pull karte hain, toh slow consumer overload nahi hota, sirf lag badhta hai aur data disk pe safe rehta hai, retention tak. Risk: lag retention cross kare. Consumer ke andar records ko unbounded queue/thread pool mein daal ke poll karte rehna back-pressure todta hai; bounded buffer ya pause/resume use karo. Producer ka buffer.memory bhar jaaye toh send() max.block.ms tak block karta hai.
:::

::: quiz
@q Ek Kafka topic ke 6 partitions hain aur ek consumer group mein 8 consumers hain. Kya hoga?
@options
- Har consumer ko kuch partitions milenge, throughput 8x
- 6 consumers ko ek ek partition milega, 2 idle rahenge
- Kafka error dega, consumers partitions se zyada nahi ho sakte
- Har partition do consumers mein bat jaayega
@answer 2
@explain Group ke andar ek partition ek waqt pe sirf ek consumer ko assign hota hai, toh max parallelism = partition count. Extra consumers idle rehte hain aur kisi ke marne pe kaam aate hain.
:::

::: quiz
@q Ek order ke CREATED, PAID, SHIPPED events consumer ko sahi order mein milne chahiye. Sabse sahi tareeka?
@options
- Topic mein sirf 1 partition rakho
- Message key = orderId rakho
- Message key null rakho taaki load balance ho
- Consumer side pe timestamp se sort karo
@answer 2
@explain Same key hamesha same partition mein jaati hai aur partition ke andar order guaranteed hai. 1 partition bhi kaam karega par poore topic ki parallelism 1 ho jaayegi. Null key events ko partitions mein bikhra deti hai.
:::

::: quiz
@q RF = 3, min.insync.replicas = 2, acks = all. Do brokers (us partition ke do replicas) down ho gaye. Kya hoga?
@options
- Writes chalte rahenge, sirf leader pe
- Writes NotEnoughReplicas error se reject honge, reads chalte rahenge
- Reads aur writes dono band
- Kafka automatically acks=1 pe switch karega
@answer 2
@explain ISR sirf 1 bacha jo min.insync.replicas = 2 se kam hai, toh acks=all writes reject hote hain (data loss risk lene ke bajaye). Leader zinda hai toh already committed data padha ja sakta hai.
:::

::: quiz
@q Consumer ne record process kiya (DB mein row likhi), aur offset commit karne se pehle crash ho gaya. Restart pe kya hoga?
@options
- Record skip ho jaayega
- Record dobara process hoga, isliye consumer idempotent hona chahiye
- Kafka automatically DB write rollback kar dega
- Partition hamesha ke liye atak jaayega
@answer 2
@explain Consumer last committed offset se padhta hai, toh wahi record dobara aayega. Yeh at-least-once hai. DB write Kafka ke control mein nahi, isliye event id dedup jaisi idempotency chahiye.
:::

::: quiz
@q Kafka transactions (exactly-once) kis cheez ki guarantee dete hain?
@options
- Consumer ke saare external side effects (email, DB) exactly once
- Kafka se padhna, Kafka mein likhna aur offsets commit karna ek atomic unit mein
- Globally saare partitions mein ordering
- Broker kabhi crash nahi hoga
@answer 2
@explain EOS read-process-write Kafka-to-Kafka pipeline ke liye hai: output records aur consumed offsets saath commit ya abort. Bahar ke side effects ke liye idempotent consumer chahiye.
:::

::: quiz
@q Kaunsa use case log compaction ke liye sabse sahi hai?
@options
- Clickstream events jinka poora history analytics ko chahiye
- Har user ki latest profile state ka changelog
- Application debug logs
- Ek job queue jahan har job ek baar process ho
@answer 2
@explain Compaction har key ka sirf latest value rakhta hai, toh "current state per key" ke liye perfect hai. Clickstream aur logs ko poora history chahiye (delete policy with retention).
:::

::: quiz
@q Consumer ki processing ek batch pe max.poll.interval.ms se zyada time le rahi hai. Kya symptom dikhega?
@options
- Messages permanently lost
- Consumer group se nikaala jaata hai, rebalance hota hai aur wahi batch baar baar reprocess ho sakta hai
- Producer slow ho jaata hai
- Broker partition delete kar deta hai
@answer 2
@explain Poll interval cross hone pe consumer ko atka hua maana jaata hai, partition doosre ko milta hai jo last committed offset se wahi batch dobara padhta hai. Fix: max.poll.records kam karo, processing tez karo ya timeout badhao.
:::

::: quiz
@q Kafka mein ek consumer pe ek message permanently fail ho raha hai (invalid JSON). Best approach?
@options
- Infinite retry karte raho jab tak theek na ho
- Message ko DLQ topic mein error details ke saath daalo, offset aage badhao, aur DLQ pe alert lagao
- Consumer group delete kar do
- Partition count badhao
@answer 2
@explain Permanent errors retry se theek nahi hote, aur Kafka mein atka message poore partition ko block karta hai. DLQ mein daal ke aage badho, alert aur replay tool rakho.
:::

::: quiz
@q Kafka 4.x ke baare mein kaunsi baat sahi hai?
@options
- Kafka 4.x ko chalane ke liye ZooKeeper zaroori hai
- Kafka 4.x sirf KRaft mode mein chalta hai; ZooKeeper mode hata diya gaya
- KRaft sirf test environments ke liye hai
- Kafka 4.x mein replication hata di gayi
@answer 2
@explain Kafka 4.0 se ZooKeeper support remove ho gaya. Metadata ab Raft-based controller quorum aur internal metadata log mein rehta hai.
:::

::: quiz
@q Tumhe 1 lakh images resize karni hain, har job ka individual ack, retry with delay aur DLQ chahiye, replay ki zaroorat nahi. Sabse natural choice?
@options
- Kafka compacted topic
- SQS queue (ya RabbitMQ) with DLQ / redrive policy
- Redis pub/sub
- Ek single Kafka partition
@answer 2
@explain Yeh classic work queue hai: per-message ack, visibility timeout / retry aur DLQ SQS/RabbitMQ mein built-in hain. Kafka bhi kar sakta hai par retry aur per-message ack khud banana padega. Redis pub/sub at-most-once hai.
:::
