# Kafka with Spring: retries & DLQ

Kafka ka theory side (partitions, consumer groups, offsets, delivery semantics) [HLD chapter 18](#/topic/hld-18) mein hai. Yahan sawaal ye hai ki **Spring Kafka** ke saath production mein kya hota hai: `KafkaTemplate` ka `send()` kab "successful" maana jaye, `@KafkaListener` ke peeche kitne threads chal rahe hain, offset kab commit hota hai, listener exception phenke toh record ka kya hota hai, ek kharab JSON poori partition ko kaise rok deta hai, retry topics ordering kyun todte hain, aur "DB mein save + Kafka pe publish" atomic kyun nahi hai. SDE-2 interview mein Kafka ka follow-up lagbhag hamesha isi taraf jaata hai: "message fail hua toh kya karoge?", "duplicate aaya toh?", "order kaise bachaoge?". Is chapter ke baad in sab ka jawab code ke saath doge.

Versions ka context: Boot 4 ke saath Spring for Apache Kafka 4.x aata hai, aur Kafka clients 4.x (ZooKeeper poori tarah gaya, KRaft only). Concepts Spring Kafka 3.x pe bhi same hain; jahan API badla hai wahan bataya hai.

## Big picture: Spring Kafka ke building blocks

Spring Kafka raw `KafkaProducer` / `KafkaConsumer` ke upar ek layer hai. Pieces ye hain:

| Piece | Kaam | Boot kya karta hai |
|---|---|---|
| `ProducerFactory` | `KafkaProducer` banata hai (default: ek shared, thread-safe producer) | `spring.kafka.producer.*` se auto-configure |
| `KafkaTemplate<K, V>` | `send()` ka convenient API, transactions, observation | Ek bean ready milta hai |
| `ConsumerFactory` | `KafkaConsumer` banata hai | `spring.kafka.consumer.*` |
| `ConcurrentKafkaListenerContainerFactory` | Har `@KafkaListener` ke liye container banata hai | Default factory `kafkaListenerContainerFactory` naam se |
| `MessageListenerContainer` | Poll loop chalata hai: `poll()` → listener call → offset commit → error handling | `spring.kafka.listener.*` |
| `@KafkaListener` | Tumhara business method | Annotation processing `@EnableKafka` se (Boot khud on karta hai) |
| `CommonErrorHandler` | Listener fail ho toh kya karna hai (`DefaultErrorHandler`) | Tumhara bean ho toh factory mein khud wire hota hai |
| `KafkaAdmin` + `NewTopic` beans | Startup pe topics create karta hai (agar nahi hain) | Auto-configured |

```mermaid
flowchart LR
    S["Service code"] --> T["KafkaTemplate"]
    T --> P["KafkaProducer (shared)"]
    P --> K[("Kafka topic")]
    K --> C["Listener container (poll loop)"]
    C --> L["@KafkaListener method"]
    C --> E["DefaultErrorHandler"]
    E --> D[("orders.DLT")]
```

Ek typical Boot config:

```yaml
spring:
  kafka:
    bootstrap-servers: localhost:9092
    producer:
      key-serializer: org.apache.kafka.common.serialization.StringSerializer
      value-serializer: org.apache.kafka.common.serialization.StringSerializer
      acks: all
      properties:
        enable.idempotence: true
        delivery.timeout.ms: 120000
        linger.ms: 5
    consumer:
      group-id: payment-service
      auto-offset-reset: earliest
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      properties:
        max.poll.interval.ms: 300000
    listener:
      ack-mode: record
      concurrency: 3
```

`spring.kafka.*` ke dedicated keys sirf common settings ke liye hain. Baaki koi bhi Kafka client property `properties:` map mein daal do, seedha client tak jaati hai.

::: note
Is chapter ke examples String payload pe hain taaki focus retry/commit pe rahe. JSON ke liye Spring Kafka JSON serializer/deserializer deta hai. Boot 4 / Spring Kafka 4 line mein Jackson 3 based variants aaye hain aur purane Jackson 2 wale deprecate ho rahe hain, isliye upgrade karte waqt apne version ke docs mein exact class names check karo. Concept same rehta hai: payload JSON, type info header ya config se.
:::

## Producer side: `KafkaTemplate`

### `send()` async hai: "return hua" ka matlab "pahunch gaya" nahi

`send()` record ko producer ke in-memory buffer (`RecordAccumulator`) mein daal ke turant laut aata hai. Background sender thread batches bana ke broker ko bhejta hai. Isliye `send()` ka return value ek future hai: Spring Kafka 3.0 se `CompletableFuture<SendResult<K, V>>` (pehle `ListenableFuture` tha, jo ab Spring se hi hat chuka hai).

```java nocheck
import java.util.concurrent.CompletableFuture;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import org.springframework.stereotype.Service;

@Service
class OrderEventPublisher {

    private final KafkaTemplate<String, String> template;

    OrderEventPublisher(KafkaTemplate<String, String> template) {
        this.template = template;
    }

    void publishPlaced(String orderId, String json) {
        CompletableFuture<SendResult<String, String>> f =
                template.send("orders", orderId, json);          // key = orderId → same partition per order

        f.whenComplete((result, ex) -> {
            if (ex != null) {
                // runs on the producer I/O thread: log, metric, maybe mark the outbox row for retry
                log.error("publish failed for order {}", orderId, ex);
            } else {
                var md = result.getRecordMetadata();
                log.debug("order {} → partition {} offset {}", orderId, md.partition(), md.offset());
            }
        });
    }
}
```

Teen baatein:

- **Callback producer ke network thread pe chalta hai.** Usme heavy kaam, blocking DB call ya dobara `send().get()` mat karo, warna saare sends atak jaayenge. Kaam bhaari hai toh apne executor pe `whenCompleteAsync` karo ([CompletableFuture chapter](#/topic/mt-08)).
- **`send().get()` = synchronous send.** Har record pe round trip ka wait, throughput gir jaata hai. Ye tab theek hai jab tumhe confirm chahiye hi chahiye (jaise outbox relay jo row ko "sent" mark karega), warna callback se kaam chalao.
- **Error kab aata hai:** retriable errors (leader change, timeout) pe producer khud retry karta hai, `delivery.timeout.ms` (default 2 min) tak. Future fail tab hota hai jab ye budget khatam ho jaye ya error non-retriable ho (record too large, serialization fail, authorization). Matlab callback mein `ex` aaya toh producer ne already kaafi koshish kar li hai.

### Key, partition aur ordering

Key ka ek hi kaam hai: **partition choose karna**. Default partitioner `murmur2(keyBytes) % numPartitions` karta hai, toh same key hamesha same partition mein, aur Kafka ordering sirf partition ke andar deta hai. Isliye "order-123 ke events order mein process hon" chahiye toh key = `orderId`.

| Key choice | Effect |
|---|---|
| `orderId` / `accountId` | Per-entity ordering. Hot entity = hot partition |
| `null` | Sticky partitioner: ek batch ek partition mein bhar ke agli pe jaata hai. Load balanced, ordering koi nahi |
| `tenantId` (bade tenants ke saath) | Skew: ek bada tenant ek partition (aur ek consumer thread) ko overload karega |

::: warn
Partition count badhaya toh `hash % n` badal jaata hai. Wahi key ab doosri partition mein jaayegi, aur transition ke dauraan us key ke purane aur naye events do alag consumers pe ek saath chal sakte hain. Ordering-sensitive topics ke partitions shuru mein hi soch ke rakho.
:::

### Headers

Headers metadata ke liye hain: event type, schema version, correlation/trace id, source service. Payload ko chhue bina routing ya filtering ho jaati hai.

```java nocheck
import org.apache.kafka.clients.producer.ProducerRecord;
import java.nio.charset.StandardCharsets;

ProducerRecord<String, String> record = new ProducerRecord<>("orders", orderId, json);
record.headers().add("event-type", "OrderPlaced".getBytes(StandardCharsets.UTF_8));
record.headers().add("schema-version", "3".getBytes(StandardCharsets.UTF_8));
template.send(record);
```

Spring ka `Message<?>` API bhi hai (`MessageBuilder.withPayload(json).setHeader(KafkaHeaders.TOPIC, "orders").setHeader(KafkaHeaders.KEY, orderId)`), aur Micrometer observation on karo toh trace context (`traceparent`) header mein khud chala jaata hai ([tracing](#/topic/spring-14)):

```yaml
spring:
  kafka:
    template:
      observation-enabled: true
    listener:
      observation-enabled: true
```

### Durable producer: kaun si settings sach mein matter karti hain

| Setting | Recommended | Kyun |
|---|---|---|
| `acks` | `all` (Kafka 3.0+ ka default) | Leader + saare in-sync replicas ne likha tab success |
| Topic `min.insync.replicas` | 2 (RF = 3 ke saath) | `acks=all` ka matlab tab hi hai jab ISR kam se kam 2 ho |
| `enable.idempotence` | `true` (3.0+ default) | Producer retry se aaye duplicates broker drop karta hai (producer id + sequence number) |
| `max.in.flight.requests.per.connection` | ≤ 5 | Idempotence ke saath ≤ 5 tak ordering safe |
| `delivery.timeout.ms` | default 120000 | Ek record ke liye total budget (retries samet) |
| `linger.ms` / `batch.size` / `compression.type` | 5-20 ms / 32-64 KB / `lz4` ya `zstd` | Throughput. Latency thodi badhti hai |

::: interview
"Idempotent producer on hai, toh exactly-once mil gaya?" **Nahi.** Idempotent producer sirf ek cheez fix karta hai: producer ne retry kiya aur broker ne pehla write bhi likh liya tha, toh duplicate. Consumer side duplicates (process kiya, commit se pehle crash, rebalance) iska scope hi nahi hain. Unke liye idempotent consumer chahiye (neeche).
:::

## Consumer side: `@KafkaListener` aur listener containers

### Threading model: `concurrency` vs partitions

`KafkaConsumer` thread-safe nahi hai, toh Spring har consumer ko apna ek thread deta hai. `concurrency = "3"` ka matlab: `ConcurrentMessageListenerContainer` andar **3 `KafkaMessageListenerContainer`** banata hai, har ek mein ek `KafkaConsumer` aur ek thread. Teeno ek hi consumer group mein hain, toh Kafka partitions unme baant deta hai.

```java nocheck
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
class PaymentListener {

    @KafkaListener(id = "payments", topics = "orders", groupId = "payment-service", concurrency = "3")
    void onOrder(ConsumerRecord<String, String> rec) {
        // one container thread per consumer; this method is called serially per thread
        paymentService.charge(rec.key(), rec.value());
    }
}
```

| Setup | Kya hota hai |
|---|---|
| 6 partitions, 1 instance, concurrency 3 | Har thread ko 2 partitions |
| 6 partitions, 2 instances, concurrency 3 | 6 consumers, har ek ko 1 partition. Best fit |
| 6 partitions, 3 instances, concurrency 3 | 9 consumers, **3 idle** baithe hain (kuch assign nahi hua) |
| 3 partitions, concurrency 10 | 7 threads bekaar |

Rule: **group ki max parallelism = partition count**. `instances × concurrency` ko partitions se zyada mat karo. Aur ek thread ke andar records ek-ek karke chalte hain, toh ek partition ka order bacha rehta hai. Agar tum listener ke andar records ko kisi thread pool mein phenk do toh ordering bhi gayi aur offset commit ka hisaab bhi (record abhi process ho raha hai, par container offset commit kar dega).

### Method signatures

Spring listener method ke parameters dekh ke sahi cheez inject karta hai:

```java nocheck
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.Payload;

@KafkaListener(topics = "orders", groupId = "audit")
void audit(@Payload String json,
           @Header(KafkaHeaders.RECEIVED_KEY) String key,
           @Header(KafkaHeaders.RECEIVED_PARTITION) int partition,
           @Header(KafkaHeaders.OFFSET) long offset,
           @Header(name = "event-type", required = false) String eventType) {
    // Spring Kafka 3.0 renamed RECEIVED_MESSAGE_KEY → RECEIVED_KEY and RECEIVED_PARTITION_ID → RECEIVED_PARTITION
}

@KafkaListener(topics = "clicks", groupId = "click-agg", batch = "true")
void onBatch(List<ConsumerRecord<String, String>> records) {
    // whole poll() result at once: good for bulk inserts (one JDBC batch per poll)
}
```

Batch listener throughput ke liye badhiya hai (ek poll = ek bulk insert), par error handling mushkil: batch ke beech ka ek record fail hua toh kya? Uske liye `BatchListenerFailedException(msg, index)` phenko taaki error handler ko pata chale kaunsa record kharab tha. Usse pehle wale commit ho jaate hain, wo record recover/retry hota hai, baaki dobara aate hain.

### `max.poll.interval.ms`: slow listener = rebalance storm

Container ka loop simple hai: `poll()` → har record pe listener → commit → phir `poll()`. Agar ek poll ke saare records process karne mein `max.poll.interval.ms` (default 5 min) se zyada laga, toh broker maan leta hai consumer mar gaya, use group se nikaal deta hai aur **rebalance** karta hai. Uske partitions doosre consumer ko milte hain, jo uncommitted records **phir se** process karega. Agla poll aate hi ye consumer bhi wapas join karta hai, phir rebalance. Ye loop production mein "rebalance storm" kehlata hai.

Fixes: `max.poll.records` kam karo (500 → 50), slow downstream pe timeout lagao, retry backoff ko chhota rakho (neeche), ya kaam ko batch/async design karo.

## Offset commits aur `AckMode`

Offset commit ka matlab: "is group ne partition P mein offset N tak kaam kar liya, restart pe N se shuru karna". Committed offset = **agla** record jo padhna hai. Spring Kafka by default Kafka ka `enable.auto.commit` **false** kar deta hai (jab tak tum explicitly set na karo) aur commit khud container karta hai, listener ke successfully return hone ke baad. Kab karta hai, woh `AckMode` decide karta hai:

| `AckMode` | Commit kab | Note |
|---|---|---|
| `BATCH` (default) | Ek `poll()` ke saare records process hone ke baad | Kam commits, crash pe poore batch ka redelivery |
| `RECORD` | Har record ke listener return hone ke baad | Zyada commits, redelivery sirf ek record ki |
| `TIME` / `COUNT` / `COUNT_TIME` | Har N ms / N records pe | Throughput tuning |
| `MANUAL` | Listener `ack.acknowledge()` kare; commit batch ke end pe | Async processing ke saath |
| `MANUAL_IMMEDIATE` | `acknowledge()` call hote hi (consumer thread pe) | Sabse fine control |

```java nocheck
@KafkaListener(topics = "orders", groupId = "invoice", containerFactory = "manualAckFactory")
void onOrder(ConsumerRecord<String, String> rec, Acknowledgment ack) {
    try {
        invoiceService.create(rec.value());
        ack.acknowledge();                       // commit this offset
    } catch (DownstreamBusyException e) {
        ack.nack(Duration.ofSeconds(2));         // seek back: this record comes again after ~2 s
    }
}
```

```yaml
spring:
  kafka:
    listener:
      ack-mode: manual_immediate
```

### At-least-once ka asli matlab

Process **pehle**, commit **baad mein**. Beech mein crash hua toh kya hoga, ye sequence dekho:

```mermaid
sequenceDiagram
    participant K as Kafka
    participant C as Consumer
    participant DB as Payments DB
    K->>C: record offset 41 (evt-7)
    C->>DB: charge evt-7 (committed in DB)
    Note over C: crash before offset commit
    K->>C: after restart / rebalance: offset 41 again
    C->>DB: charge evt-7 again?
```

Ye Kafka ka bug nahi, design hai. Isliye **har consumer ko idempotent likho** (neeche poora section hai). Ulta order (commit pehle, process baad mein) at-most-once deta hai: crash pe message gaya. Payments ya orders mein ye kabhi nahi chahiye.

::: tip
Rebalance pe bhi duplicates aate hain: partition revoke hone se pehle jo records process ho gaye par commit nahi hue, woh naye owner ko phir milte hain. Spring container revoke pe pending offsets commit karne ki koshish karta hai, par crash/kill ke case mein ye mauka nahi milta. Isliye "duplicates rare hain" maan ke code mat likho.
:::

## Errors: `DefaultErrorHandler`, backoff aur DLT

Listener ne exception phenka. Ab kya? Ye Spring Kafka ka sabse zyada poochha jaane wala hissa hai.

### Default behaviour

Spring Kafka 2.8 se record listeners ka default error handler `DefaultErrorHandler` hai (purane `SeekToCurrentErrorHandler` ki jagah). Iska kaam:

1. Fail hue record aur us poll ke baaki records ke liye consumer ko **seek back** karta hai, taaki agle poll mein wahi record dobara aaye. Commit nahi hota, toh record kho nahi sakta.
2. **Backoff** ke hisaab se retry karta hai. Default `FixedBackOff(0, 9)`: bina wait ke 9 retries, yaani total 10 delivery attempts.
3. Retries khatam hone pe **recoverer** chalata hai. Default recoverer record ko ERROR level pe log karke **skip** kar deta hai, aur offset commit ho jaata hai.

Matlab default setup mein ek fail hota record 10 baar turant try hota hai aur phir sirf log line mein bachta hai. Production ke liye do cheezein badlo: backoff (taaki downstream ko saans mile) aur recoverer (taaki record DLT mein jaaye, log mein nahi).

### Backoff + DLT config

```java nocheck
import org.apache.kafka.common.TopicPartition;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.support.ExponentialBackOffWithMaxRetries;

@Configuration
class KafkaErrorConfig {

    @Bean
    DefaultErrorHandler errorHandler(KafkaTemplate<Object, Object> template) {
        // Failed records go to "<topic>.DLT", same partition number (the default resolver)
        var recoverer = new DeadLetterPublishingRecoverer(template,
                (rec, ex) -> new TopicPartition(rec.topic() + ".DLT", rec.partition()));

        var backOff = new ExponentialBackOffWithMaxRetries(3);   // 3 retries = 4 attempts in total
        backOff.setInitialInterval(1_000);
        backOff.setMultiplier(2.0);
        backOff.setMaxInterval(10_000);

        var handler = new DefaultErrorHandler(recoverer, backOff);
        // retrying these can never succeed: send straight to the DLT
        handler.addNotRetryableExceptions(IllegalArgumentException.class, ValidationException.class);
        return handler;
    }
}
```

Boot mein ek `CommonErrorHandler` bean ho toh auto-configured `kafkaListenerContainerFactory` use khud pakad leta hai. Custom factory banao toh `factory.setCommonErrorHandler(handler)` khud karna padega.

`DefaultErrorHandler` kuch exceptions ko by default **not retryable** maanta hai, kyunki unhe dobara try karne se kuch nahi badlega: `DeserializationException`, `MessageConversionException`, `ConversionException`, `MethodArgumentResolutionException`, `NoSuchMethodException`, `ClassCastException`. Tumhari business validation errors bhi isi list mein daalo.

### `DeadLetterPublishingRecoverer` kya bhejta hai

DLT record mein original key/value hota hai, plus headers jinse baad mein debug aur replay ho sake:

| Header | Value |
|---|---|
| `kafka_dlt-original-topic` / `-partition` / `-offset` | Record kahan se aaya |
| `kafka_dlt-original-timestamp` | Original time |
| `kafka_dlt-original-consumer-group` | Kis group mein fail hua |
| `kafka_dlt-exception-fqcn` / `-message` / `-stacktrace` | Kyun fail hua |

Teen gotchas:

- **Same partition number**: default resolver DLT ki *same* partition mein bhejta hai. DLT ke partitions original se kam hain toh publish fail. DLT ko kam se kam utne partitions do, ya resolver mein partition `-1` do (Kafka khud choose kare).
- **DLT publish bhi fail ho sakta hai** (broker down). Tab recoverer exception phenkta hai, offset commit nahi hota, aur record phir try hota hai. Achha hai: kuch khota nahi.
- **Deserialization failure ka value raw `byte[]` hota hai.** Template ka value serializer use handle kar sake, warna DLT publish khud fail. `DeadLetterPublishingRecoverer` serializer-wise alag templates ka map le sakta hai, ya `ByteArraySerializer` wala template do.

### Simulation: retry, backoff, DLT, commit

Neeche plain Java mein wahi loop hai jo container + `DefaultErrorHandler` + `DeadLetterPublishingRecoverer` milke chalate hain: transient error pe exponential backoff ke saath retry, non-retryable error pe seedha DLT, retries khatam toh DLT, aur **har record handle hone ke baad hi** commit. Last record ek redelivered duplicate hai, jise idempotent consumer pakad leta hai. Backoff ko sleep ki jagah sirf jodte hain, taaki output deterministic rahe.

```java run
import java.util.*;

// A record as the listener sees it: topic, partition, offset, key, raw value
record Rec(String topic, int partition, long offset, String key, String value) {}

class TransientException extends RuntimeException {
    TransientException(String m) { super(m); }
}

class NotRetryableException extends RuntimeException {
    NotRetryableException(String m) { super(m); }
}

// The business listener. Its failures are scripted so the run is deterministic.
class PaymentListener {
    private final Map<String, Integer> callsPerKey = new TreeMap<>();
    private final Set<String> processedEventIds = new TreeSet<>();   // idempotent consumer

    void onMessage(Rec r) {
        int call = callsPerKey.merge(r.key(), 1, Integer::sum);
        if (r.value().startsWith("{bad")) throw new NotRetryableException("cannot parse JSON");
        if (r.key().equals("order-2") && call < 3) throw new TransientException("payment-service 503");
        if (r.key().equals("order-3")) throw new TransientException("payment-service timeout");
        String eventId = r.value();
        if (!processedEventIds.add(eventId)) {
            System.out.println("    duplicate " + eventId + " skipped (already processed)");
            return;
        }
        System.out.println("    charged " + eventId);
    }
}

// Mimics DefaultErrorHandler + DeadLetterPublishingRecoverer (blocking retries)
class ErrorHandler {
    private final int maxAttempts;
    private final long initialMs;
    private final double multiplier;
    private final long maxMs;
    final List<String> dlt = new ArrayList<>();
    long totalBackoffMs = 0;

    ErrorHandler(int maxAttempts, long initialMs, double multiplier, long maxMs) {
        this.maxAttempts = maxAttempts;
        this.initialMs = initialMs;
        this.multiplier = multiplier;
        this.maxMs = maxMs;
    }

    long backoff(int failedAttempt) {                 // 1st failure -> initialMs, then x multiplier
        double d = initialMs * Math.pow(multiplier, failedAttempt - 1);
        return Math.min((long) d, maxMs);
    }

    // returns normally when the record is "handled" (processed or dead-lettered)
    void handle(Rec r, PaymentListener listener) {
        for (int attempt = 1; ; attempt++) {
            try {
                listener.onMessage(r);
                return;
            } catch (NotRetryableException e) {
                System.out.println("    attempt " + attempt + " failed: " + e.getMessage() + " (not retryable)");
                publishToDlt(r, e, attempt);
                return;
            } catch (TransientException e) {
                if (attempt == maxAttempts) {
                    System.out.println("    attempt " + attempt + " failed: " + e.getMessage() + " (retries exhausted)");
                    publishToDlt(r, e, attempt);
                    return;
                }
                long wait = backoff(attempt);
                totalBackoffMs += wait;           // a real container would sleep here
                System.out.println("    attempt " + attempt + " failed: " + e.getMessage() + ", retry in " + wait + " ms");
            }
        }
    }

    private void publishToDlt(Rec r, RuntimeException e, int attempts) {
        String entry = r.topic() + ".DLT p" + r.partition() + " key=" + r.key()
                + " [original-offset=" + r.offset() + ", exception=" + e.getClass().getSimpleName()
                + ", attempts=" + attempts + "]";
        dlt.add(entry);
        System.out.println("    -> sent to DLT");
    }
}

public class Main {
    public static void main(String[] args) {
        List<Rec> partition0 = List.of(
                new Rec("payments", 0, 100, "order-1", "evt-1"),
                new Rec("payments", 0, 101, "order-2", "evt-2"),
                new Rec("payments", 0, 102, "order-9", "{bad json"),
                new Rec("payments", 0, 103, "order-3", "evt-3"),
                new Rec("payments", 0, 104, "order-1", "evt-1"));   // redelivered duplicate

        PaymentListener listener = new PaymentListener();
        ErrorHandler handler = new ErrorHandler(4, 1000, 2.0, 5000);
        long committed = 100;                                       // next offset to read

        for (Rec r : partition0) {
            System.out.println("offset " + r.offset() + " key=" + r.key());
            handler.handle(r, listener);
            committed = r.offset() + 1;                             // commit only after handling
        }

        System.out.println("committed offset: " + committed);
        System.out.println("total backoff: " + handler.totalBackoffMs + " ms (partition blocked meanwhile)");
        System.out.println("DLT records: " + handler.dlt.size());
        handler.dlt.forEach(d -> System.out.println("  " + d));
    }
}
```

```output
offset 100 key=order-1
    charged evt-1
offset 101 key=order-2
    attempt 1 failed: payment-service 503, retry in 1000 ms
    attempt 2 failed: payment-service 503, retry in 2000 ms
    charged evt-2
offset 102 key=order-9
    attempt 1 failed: cannot parse JSON (not retryable)
    -> sent to DLT
offset 103 key=order-3
    attempt 1 failed: payment-service timeout, retry in 1000 ms
    attempt 2 failed: payment-service timeout, retry in 2000 ms
    attempt 3 failed: payment-service timeout, retry in 4000 ms
    attempt 4 failed: payment-service timeout (retries exhausted)
    -> sent to DLT
offset 104 key=order-1
    duplicate evt-1 skipped (already processed)
committed offset: 105
total backoff: 10000 ms (partition blocked meanwhile)
DLT records: 2
  payments.DLT p0 key=order-9 [original-offset=102, exception=NotRetryableException, attempts=1]
  payments.DLT p0 key=order-3 [original-offset=103, exception=TransientException, attempts=4]
```

Output ki sabse important line: **"total backoff: 10000 ms (partition blocked meanwhile)"**. Blocking retries ka matlab hai ki jab tak `order-3` retry ho raha hai, partition 0 ka offset 104 (aur uske peeche ke hazaaron records) wait kar rahe hain. Ordering bachi, par latency gayi. Agar downstream 10 minute ke liye down hai, toh 10 minute ke blocking retries `max.poll.interval.ms` bhi tod denge. Isi ke liye non-blocking retries hain.

::: warn
Blocking retries ka total backoff `max.poll.interval.ms` se kaafi kam rakho (jaise 4 attempts mein 15-30 s). Lambe waits chahiye (minutes, hours) toh retry topics use karo, ya `KafkaListenerEndpointRegistry` se container ko pause karo jab tak downstream wapas na aaye (circuit breaker open hone pe pause, close pe resume: [Resilience4j](#/topic/spring-14)).
:::

## Non-blocking retries: `@RetryableTopic`

Idea: fail hua record **main topic se hata ke** ek retry topic pe daal do, main topic ka offset commit karo aur aage badho. Retry topic ka consumer record ko tab tak nahi chhoota jab tak uska "due time" na aa jaaye. Phir bhi fail toh agla retry topic (zyada delay), aur aakhir mein DLT.

```mermaid
flowchart LR
    M["orders"] -->|fail| R0["orders-retry-0 (1 s)"]
    R0 -->|fail| R1["orders-retry-1 (2 s)"]
    R1 -->|fail| R2["orders-retry-2 (4 s)"]
    R2 -->|fail| D["orders-dlt"]
    M -->|ok| OK["done"]
    R0 -->|ok| OK
```

```java nocheck
import org.springframework.kafka.annotation.DltHandler;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.annotation.RetryableTopic;
import org.springframework.kafka.support.KafkaHeaders;
import org.springframework.messaging.handler.annotation.Header;

@Component
class ShipmentListener {

    @RetryableTopic(
            attempts = "4",                                      // 1 main + 3 retries
            backoff = @Backoff(delay = 1_000, multiplier = 2.0, maxDelay = 30_000),
            exclude = { ValidationException.class },             // these go straight to the DLT
            autoCreateTopics = "true")
    @KafkaListener(topics = "orders", groupId = "shipping")
    void onOrder(String json) {
        shippingClient.createShipment(json);                     // throws on 5xx / timeout
    }

    @DltHandler
    void onDlt(String json, @Header(KafkaHeaders.RECEIVED_TOPIC) String topic) {
        alerts.raise("shipment failed permanently", topic, json); // park it for manual replay
    }
}
```

::: note
Spring Kafka 3.x mein `@Backoff` Spring Retry library se aata tha. Spring Kafka 4.x ne Spring Retry ki dependency hata di hai aur backoff ke liye apna annotation diya hai, toh upgrade karte waqt is attribute ka exact type apne version ke reference docs se check karo. Semantics (delay, multiplier, max delay) same hain.
:::

Andar kya hota hai:

1. Spring is ek listener ke liye kai endpoints register karta hai: main topic, har retry topic, aur DLT. Topics (`autoCreateTopics`) khud ban jaate hain. Suffixes default `-retry` aur `-dlt` hain; retry topics ke naam index ya delay value se suffix hote hain (configurable).
2. Main listener fail hua → record agle retry topic pe publish, header mein "isse pehle mat chhoona" timestamp. Main topic ka offset commit, agla record process. **Main partition kabhi block nahi hota.**
3. Retry topic ka consumer record dekhta hai. Due time abhi nahi aaya toh woh us partition ko **pause** karke wait karta hai aur time aane pe resume. Isliye ek retry topic mein saare records ka delay same hona chahiye, warna FIFO ke peeche wale late ho jaate hain (isi wajah se har delay level ka apna topic hai).
4. Last attempt bhi fail → DLT, jahan `@DltHandler` chalta hai (ya sirf DLT mein pada rehta hai).

### Ordering ka trade-off

| | Blocking (`DefaultErrorHandler`) | Non-blocking (`@RetryableTopic`) |
|---|---|---|
| Partition retry ke dauraan | Ruka rehta hai | Chalta rehta hai |
| Per-key ordering | Bachi rehti hai | **Toot sakti hai**: `order-7` ka event #1 retry topic mein hai, event #2 main pe process ho gaya |
| Lambe delays (minutes) | Nahi (`max.poll.interval.ms`) | Haan |
| Extra topics | Sirf DLT | Har delay level ka ek + DLT |
| Batch listeners | Supported (`BatchListenerFailedException`) | Supported nahi |
| Kab | Order zaroori: account balance, state machine events | Order independent: emails, notifications, enrichment, webhooks |

::: interview
"Retry topics se ordering toot-ti hai, toh payment events ke liye kya karoge?" Jawab: ordering-sensitive flow mein blocking retries rakho (chhote backoff ke saath), aur downstream lamba down ho toh container **pause** karo. Ya consumer ko aisa banao ki order matter na kare: har event mein version/sequence number, aur consumer purana version aane pe ignore kare (last-write-wins by version). Teesra option: ek key ka event retry mein hai toh us key ke naye events bhi usi ke peeche park karo, par ye khud ka "parking lot" logic hai aur complex hai.
:::

## Poison pills aur `ErrorHandlingDeserializer`

**Poison pill** = ek record jo kabhi process nahi ho sakta: galat JSON, purana schema, galat type. Sabse khatarnaak version deserialization failure hai, kyunki woh tumhare listener tak pahunchta hi nahi. Deserialization `KafkaConsumer.poll()` ke **andar** hota hai. Plain `JsonDeserializer` exception phenke toh `poll()` hi fail ho jaata hai, container wahi offset phir se poll karta hai, phir fail. Infinite loop, logs mein har second stack trace, aur partition hamesha ke liye ruki.

Fix: asli deserializer ko `ErrorHandlingDeserializer` mein wrap karo. Fail hone pe ye exception phenkne ki jagah `null` value + exception ko header mein rakh deta hai. Container use dekh ke `DeserializationException` error handler ko deta hai, jo use **not retryable** maan ke seedha recoverer (DLT) ko bhejta hai, original bytes ke saath.

```yaml
spring:
  kafka:
    consumer:
      value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
      properties:
        # the real deserializer that does the work
        spring.deserializer.value.delegate.class: org.apache.kafka.common.serialization.StringDeserializer
        # key too, if keys can be malformed
        # spring.deserializer.key.delegate.class: ...
```

(Delegate yahan JSON deserializer hoga jab payload JSON ho. String ka example sirf config ka shape dikhane ke liye hai.)

Poison pills ke aur sources aur unka ilaaj:

| Source | Ilaaj |
|---|---|
| Malformed bytes / galat schema | `ErrorHandlingDeserializer` → DLT |
| Valid JSON, business-invalid (amount negative) | Not-retryable exception → seedha DLT |
| Listener mein NPE jaisa bug | Retries ke baad DLT; fix deploy karke DLT se replay |
| Downstream permanently 4xx deta hai | 4xx ko not-retryable classify karo, 5xx/timeouts ko retryable |

Ye classification hi asli design kaam hai: **transient errors retry, permanent errors DLT, turant**.

### DLT ke baad kya?

DLT "kachre ka dabba" nahi, "hospital" hai. Production checklist:

- DLT depth pe metric + alert (DLT mein ek bhi record = kisi ko dekhna chahiye).
- Ek **replay tool**: DLT se record padh ke original topic pe wapas publish (fix deploy hone ke baad). Headers se original topic/partition/offset milta hai.
- DLT ka retention main topic se lamba rakho (jaise 14-30 din), taaki long weekend mein data expire na ho.
- Replay ke waqt duplicates aa sakte hain, toh consumer idempotent hona hi chahiye.

## Idempotent consumers

At-least-once + retries + replay = **har message ek se zyada baar aa sakta hai**. Consumer ko aisa banao ki do baar process karne ka effect ek baar jaisa ho. Teen common tareeke:

| Tareeka | Kaise | Kab |
|---|---|---|
| Processed-ids table | `processed_events(event_id PK)` mein insert, **same DB transaction** mein jisme business write | General purpose, sabse common |
| Natural idempotency | `UPSERT` / `INSERT ... ON CONFLICT DO NOTHING`, "set status = SHIPPED" (increment nahi) | Jab operation khud idempotent ho sake |
| Version check | Event mein entity version; consumer sirf `version > current` apply kare | Out-of-order delivery bhi handle karta hai |

```java nocheck
@Component
class InventoryListener {

    private final JdbcTemplate jdbc;
    private final InventoryRepository inventory;

    @KafkaListener(topics = "orders", groupId = "inventory")
    @Transactional                                     // DB transaction (JpaTransactionManager / DataSourceTransactionManager)
    void onOrderPlaced(ConsumerRecord<String, String> rec) {
        String eventId = new String(rec.headers().lastHeader("event-id").value(), StandardCharsets.UTF_8);

        // the unique constraint is the real guard; this insert and the stock update commit or roll back together
        int inserted = jdbc.update(
                "INSERT INTO processed_events(event_id, consumer) VALUES (?, 'inventory') ON CONFLICT DO NOTHING",
                eventId);
        if (inserted == 0) {
            return;                                    // duplicate: already applied, just let the offset commit
        }
        inventory.reserve(parse(rec.value()));
    }
}
```

Note karo: dedupe **event id** pe hai, Kafka offset pe nahi. Replay ya producer ka retry same event ko naye offset pe la sakta hai. Event id producer pe ek baar generate hoti hai (UUID / ULID, [IDs chapter](#/topic/hld-17)) aur header ya payload mein jaati hai.

Check-then-act ("pehle `SELECT` karo, nahi mila toh process") race-prone hai: do consumers (rebalance ke dauraan) ek saath check karke dono process kar sakte hain. Unique constraint + insert hi safe hai.

## Transactions: Kafka EOS aur DB + Kafka ka dual write

### Kafka transactions aur `read_committed`

Kafka transactions ek specific problem solve karte hain: **consume → process → produce, sab Kafka ke andar, exactly once**. Producer kai partitions/topics pe likhe aur consumer ke offsets bhi usi transaction mein commit ho; ya sab dikhega ya kuch nahi.

```yaml
spring:
  kafka:
    producer:
      transaction-id-prefix: tx-          # this alone makes Boot create a KafkaTransactionManager
    consumer:
      isolation-level: read_committed      # downstream consumers must skip aborted data
```

`transaction-id-prefix` set hote hi Boot `KafkaTransactionManager` banata hai aur listener container use karta hai. Ab har listener call ke around:

1. Container Kafka transaction begin karta hai.
2. Listener ke andar `kafkaTemplate.send(...)` usi transaction mein jaata hai.
3. Listener successfully return → container consumed offsets ko `sendOffsetsToTransaction` se transaction mein daal ke **commit**.
4. Exception → transaction **abort**: sent records invisible (read_committed consumers ke liye), offsets commit nahi, record phir aayega.

```java nocheck
@KafkaListener(topics = "orders", groupId = "pricing")
void enrich(ConsumerRecord<String, String> rec) {
    String priced = pricing.apply(rec.value());
    template.send("orders-priced", rec.key(), priced);   // part of the container's Kafka transaction
}

// Outside a listener: run several sends atomically
template.executeInTransaction(t -> {
    t.send("ledger", accountId, debit);
    t.send("ledger", otherAccountId, credit);
    return null;
});
```

::: warn
`read_committed` bhoolna common bug hai. Default `isolation.level` `read_uncommitted` hai, toh downstream consumer aborted transactions ke records bhi padh lega aur tumhara exactly-once wahin khatam. Transactions on karo toh har downstream consumer pe `read_committed` set karo.
:::

Cost: har transaction ke commit markers, extra round trips, aur `read_committed` consumers "last stable offset" tak hi padh sakte hain (open transaction peeche sab rok deta hai). Throughput chahiye aur duplicates idempotent consumer handle kar leta hai, toh transactions ki zaroorat nahi.

### DB + Kafka: dual write problem

Ab asli production sawaal. Ye code bahut dikhta hai:

```java nocheck
@Transactional
public Order placeOrder(PlaceOrderCommand cmd) {
    Order order = orderRepository.save(Order.from(cmd));          // 1. DB write (not committed yet)
    kafkaTemplate.send("orders", order.id(), toJson(order));      // 2. Kafka publish
    return order;
}                                                                  // 3. DB commit happens here
```

Kya galat ho sakta hai:

| Failure | Result |
|---|---|
| Kafka send ho gaya, phir DB commit fail (constraint, deadlock) | Event bahar gaya, order exist hi nahi karta. Downstream ghost order ship kar dega |
| DB commit ho gaya, phir app crash (send abhi buffer mein tha) | Order hai, event kabhi nahi gaya |
| Send fail hua par exception callback mein aaya (async) | DB commit ho chuka, event gaya hi nahi, kisi ko pata nahi |
| Consumer ne event padh ke turant DB se order maanga | Commit abhi hua nahi, "not found" |

DB transaction aur Kafka transaction **do alag systems** hain. Koi bhi ordering (pehle DB, phir Kafka, ya ulta) ek window chhodti hai. `KafkaTransactionManager` + `JpaTransactionManager` ko sync karna (ek ke commit ke turant baad doosra) "best effort" hai, atomic nahi: beech mein crash = inconsistency. Purana `ChainedKafkaTransactionManager` bhi deprecated hai, aur woh bhi atomicity nahi deta tha. Spring ka `@TransactionalEventListener(phase = AFTER_COMMIT)` se send karna pehli problem (ghost event) hata deta hai, par doosri (commit ke baad crash = event lost) bachi rehti hai.

**Fix: transactional outbox** ([HLD chapter 19](#/topic/hld-19)). Event ko Kafka pe bhejne ki jagah **same DB transaction** mein ek `outbox` table mein likho. Ek alag relay (scheduled poller ya Debezium jaisa CDC tool) outbox padh ke Kafka pe publish karta hai aur row ko sent mark karta hai.

```java nocheck
@Transactional
public Order placeOrder(PlaceOrderCommand cmd) {
    Order order = orderRepository.save(Order.from(cmd));
    outboxRepository.save(new OutboxEvent(UUID.randomUUID(), "Order", order.id(), "OrderPlaced", toJson(order)));
    return order;                           // both rows commit atomically, or neither does
}

@Component
class OutboxRelay {
    @Scheduled(fixedDelay = 500)
    @Transactional
    public void publishPending() {
        for (OutboxEvent e : outboxRepository.lockNextBatch(100)) {        // SELECT ... FOR UPDATE SKIP LOCKED
            kafkaTemplate.send("orders", e.aggregateId(), e.payload()).join(); // wait for the broker ack
            e.markSent();
        }
    }
}
```

```mermaid
sequenceDiagram
    participant S as OrderService
    participant DB as DB (orders + outbox)
    participant R as Outbox relay
    participant K as Kafka
    S->>DB: one transaction: insert order + insert outbox row
    R->>DB: poll unsent outbox rows
    R->>K: send (acks=all), wait for ack
    R->>DB: mark row sent
    Note over R,K: crash after send, before mark = resend later (duplicate)
```

Relay bhi at-least-once hai (send ke baad, mark se pehle crash = dobara send), isliye consumers phir se idempotent hone chahiye, event id ke saath. Pattern ka summary: **outbox producer side ka "lost event" fix karta hai, idempotent consumer duplicates ka.** Dono milke effectively-once dete hain.

::: interview
"Order save karke Kafka event bhejna hai, kaise atomic banaoge?" → Dual write problem bolo, do failure cases (ghost event, lost event) bolo, `@Transactional` ke andar `send()` kyun kaafi nahi woh bolo, phir outbox + relay (poller ya CDC) + idempotent consumers. Bonus: relay key = aggregate id rakhe taaki per-order ordering bani rahe, aur outbox table ko clean karne ka job.
:::

## Testing Kafka code

| Option | Kya hai | Plus | Minus |
|---|---|---|---|
| Unit test listener method | Listener ko plain object ki tarah call karo (`new PaymentListener(mockService).onOrder(record)`) | Milliseconds | Serialization, retries, commits test nahi hote |
| `@EmbeddedKafka` (`spring-kafka-test`) | Same JVM mein in-memory broker (Kafka 4 ke saath KRaft based) | Docker nahi chahiye, tez | Real broker config se thoda alag |
| Testcontainers Kafka | Docker mein asli broker | Production jaisa | Docker chahiye, startup kuch seconds |

```java nocheck
@SpringBootTest
@EmbeddedKafka(partitions = 1, topics = { "orders", "orders.DLT" })
@TestPropertySource(properties = "spring.kafka.bootstrap-servers=${spring.embedded.kafka.brokers}")
class PaymentListenerIT {

    @Autowired KafkaTemplate<String, String> template;
    @MockitoBean PaymentClient paymentClient;

    @Test
    void permanentFailureEndsInDlt() {
        when(paymentClient.charge(any())).thenThrow(new IllegalArgumentException("bad amount"));

        template.send("orders", "order-1", "{\"amount\": -5}");

        // async: poll until the record shows up in the DLT (Awaitility)
        await().atMost(Duration.ofSeconds(10))
               .untilAsserted(() -> assertThat(dltReader.records()).hasSize(1));
        verify(paymentClient, times(1)).charge(any());    // not retryable → only one attempt
    }
}
```

```java nocheck
@SpringBootTest
@Testcontainers
class OrderFlowIT {
    @Container
    @ServiceConnection                                   // Boot wires spring.kafka.bootstrap-servers for you
    static KafkaContainer kafka = new KafkaContainer("apache/kafka:4.1.0");   // pin the version you run in prod
    // ...
}
```

Testing tips: async assertions ke liye kabhi `Thread.sleep` mat lagao, Awaitility se poll karo. Har test unique topic/group use kare ya data clean kare, warna pichhle test ke records agle mein aa jaate hain. Retry tests mein backoff ko property se chhota kar do (1 s ki jagah 10 ms), warna suite slow. Detail [testing chapter](#/topic/spring-17) mein.

## Production checklist aur common traps

| Trap | Kya hota hai | Fix |
|---|---|---|
| Default error handler pe bharosa | 10 attempts turant, phir record sirf log mein | Backoff + `DeadLetterPublishingRecoverer` |
| `ErrorHandlingDeserializer` nahi | Ek galat message partition ko hamesha ke liye rok deta hai | Hamesha wrap karo |
| Listener mein thread pool | Ordering aur commit tracking dono toot jaate hain | Partitions badhao / concurrency badhao |
| `concurrency` > partitions | Idle threads | Partitions ≥ instances × concurrency |
| Lamba blocking backoff | `max.poll.interval.ms` toota → rebalance storm | Chhota backoff, ya retry topics, ya pause |
| Retry topics ordering-sensitive flow pe | Events out of order apply | Blocking retries ya version check |
| Non-idempotent consumer | Rebalance / replay pe double charge | Processed-ids table, upserts |
| `@Transactional` + `send()` | Ghost / lost events | Outbox |
| Transactions on, `read_committed` off | Aborted data downstream | `isolation-level: read_committed` |
| DLT pe monitoring nahi | Failures chupchaap jama | DLT lag/depth alert + replay tool |
| Callback mein blocking kaam | Producer I/O thread atak gaya | `whenCompleteAsync` apne executor pe |
| Har record pe `send().get()` | Throughput 10-100x gira | Async send, batching |

## Quick recap

- `KafkaTemplate.send()` async hai aur `CompletableFuture<SendResult>` deta hai. Callback producer I/O thread pe chalta hai; usme blocking kaam nahi.
- Key = partition = ordering. Same entity ke events ke liye entity id ko key banao.
- Durable producer: `acks=all`, `min.insync.replicas=2`, idempotence on. Idempotent producer sirf producer-retry duplicates hatata hai.
- `concurrency` = consumers (threads) per instance. Group parallelism partitions tak limited.
- Spring auto-commit band karke container se commit karwata hai; `AckMode` (default `BATCH`, `RECORD`, `MANUAL_IMMEDIATE`...) timing decide karta hai. At-least-once = process, phir commit = duplicates possible.
- `DefaultErrorHandler`: seek back + backoff + recoverer. Default 10 attempts, phir log-and-skip. Production mein `DeadLetterPublishingRecoverer` + exponential backoff + not-retryable classification.
- Blocking retries ordering bachate hain par partition rokte hain. `@RetryableTopic` partition nahi rokta par per-key ordering tod sakta hai.
- Deserialization poison pill ke liye `ErrorHandlingDeserializer`, jo record ko seedha DLT bhejta hai.
- Consumers ko event id pe idempotent banao (unique constraint, same DB transaction).
- Kafka transactions Kafka-to-Kafka exactly-once dete hain (`transaction-id-prefix` + `read_committed`). DB + Kafka atomic nahi: outbox + idempotent consumer.
- Tests: listener ka plain unit test, phir `@EmbeddedKafka` ya Testcontainers + Awaitility.

::: card
@q `KafkaTemplate.send()` return hone ka matlab kya hai?
@a Sirf itna ki record producer ke in-memory buffer mein chala gaya. Broker tak pahunchna async hai. `send()` `CompletableFuture<SendResult>` deta hai; success/failure uske callback mein pata chalta hai, aur failure tab aata hai jab producer ke retries `delivery.timeout.ms` tak khatam ho jaayein ya error non-retriable ho.
:::

::: card
@q `send()` ke callback mein kya nahi karna chahiye?
@a Blocking kaam: DB call, doosra `send().get()`, heavy processing. Callback producer ke network (sender) thread pe chalta hai, use block kiya toh saare sends atak jaate hain. Bhaari kaam ho toh `whenCompleteAsync` se apne executor pe bhejo.
:::

::: card
@q Kafka mein message ki key kya decide karti hai?
@a Partition. Default partitioner `murmur2(key) % partitions` karta hai, toh same key = same partition = us key ke events ordered. `null` key pe sticky partitioner chalta hai: load balanced, koi ordering nahi. Partition count badhane pe key ka partition badal sakta hai.
:::

::: card
@q Idempotent producer kya guarantee deta hai aur kya nahi?
@a Producer retry se bane duplicates broker drop kar deta hai (producer id + per-partition sequence number), aur ordering bachi rehti hai. Consumer side duplicates (process ke baad, commit se pehle crash; rebalance; replay) ye nahi rokta. End-to-end ke liye idempotent consumer ya Kafka transactions chahiye.
:::

::: card
@q `@KafkaListener(concurrency = "3")` andar kya banata hai?
@a `ConcurrentMessageListenerContainer` 3 child containers banata hai, har ek mein ek `KafkaConsumer` aur ek thread, sab same group mein. Kafka partitions unme baant deta hai. Instances × concurrency partitions se zyada hua toh extra consumers idle rehte hain.
:::

::: card
@q Listener ke andar records ko thread pool mein bhejna kyun galat hai?
@a Do cheezein tootti hain: ek partition ki ordering (records parallel chalne lagte hain), aur offset commit (container ko lagta hai record handle ho gaya, woh commit kar deta hai jabki kaam abhi chal raha hai; crash = message lost). Parallelism chahiye toh partitions aur concurrency badhao.
:::

::: card
@q Spring Kafka offsets kab commit karta hai?
@a Spring `enable.auto.commit` false rakhta hai aur commit container karta hai, listener successfully return hone ke baad. Kab: `AckMode` se. Default `BATCH` (poll ke saare records ke baad), `RECORD` (har record ke baad), `MANUAL`/`MANUAL_IMMEDIATE` (jab listener `ack.acknowledge()` kare).
:::

::: card
@q At-least-once mein duplicates kahan se aate hain?
@a Process karne ke baad, offset commit se pehle crash; rebalance jisme processed-but-uncommitted records naye owner ko milte hain; retry ke baad redelivery; DLT replay; producer side outbox relay ka resend. Isliye har consumer ko idempotent hona chahiye.
:::

::: card
@q `DefaultErrorHandler` default mein kya karta hai?
@a Fail hue record pe consumer ko seek back karta hai taaki wahi record dobara aaye, `FixedBackOff(0, 9)` se 9 retries (total 10 attempts) bina wait ke, phir default recoverer record ko log karke skip karta hai aur offset commit hota hai. Production mein backoff aur `DeadLetterPublishingRecoverer` configure karo.
:::

::: card
@q Kaunse exceptions retry nahi hone chahiye aur Spring mein kaise batate ho?
@a Jo dobara try se theek nahi honge: deserialization/conversion errors, validation failures, 4xx jaise permanent downstream errors. `DefaultErrorHandler` kuch ko by default not-retryable maanta hai (`DeserializationException`, `MessageConversionException`, `ClassCastException`...); apne `addNotRetryableExceptions(...)` se jodo. Ye seedha recoverer/DLT jaate hain.
:::

::: card
@q `DeadLetterPublishingRecoverer` DLT record mein kya daalta hai, aur partition ka gotcha kya hai?
@a Original key/value plus headers: original topic, partition, offset, timestamp, consumer group, exception class, message aur stack trace. Default destination `<topic>.DLT` ki **same partition number** hai, toh DLT ke partitions original se kam hon toh publish fail. Ya partitions barabar rakho ya resolver mein partition -1 do.
:::

::: card
@q Blocking aur non-blocking retries mein farak kya hai?
@a Blocking (`DefaultErrorHandler` + backoff): consumer usi record pe retry karta hai, partition ruka rehta hai, ordering bachi rehti hai, par lambe delays `max.poll.interval.ms` tod dete hain. Non-blocking (`@RetryableTopic`): record retry topic pe chala jaata hai, main partition aage badhta hai, lambe delays possible, par us key ki ordering toot sakti hai.
:::

::: card
@q `@RetryableTopic` delay kaise implement karta hai?
@a Fail hua record agle retry topic pe publish hota hai header mein due timestamp ke saath. Retry topic ka consumer due time se pehle record dekhta hai toh partition pause karta hai aur time aane pe resume karke process karta hai. Har delay level ka alag topic hota hai taaki ek topic ke saare records ka delay same rahe (FIFO). Last attempt ke baad DLT aur `@DltHandler`.
:::

::: card
@q Poison pill kya hai aur deserialization wala poison pill itna khatarnaak kyun hai?
@a Aisa record jo kabhi process nahi ho sakta. Deserialization `poll()` ke andar hota hai, toh plain deserializer fail hone pe container wahi offset baar baar poll karta hai: infinite loop, partition hamesha ke liye ruki. `ErrorHandlingDeserializer` failure ko header mein daal ke `DeserializationException` error handler tak pahunchata hai, jo use seedha DLT bhejta hai.
:::

::: card
@q Idempotent consumer kaise banaoge?
@a Producer har event ko ek unique event id de. Consumer business write ke **same DB transaction** mein `processed_events(event_id)` mein insert kare, unique constraint ke saath; conflict = duplicate, skip. Ya operation hi idempotent banao (upsert, "set status" na ki "increment"), ya entity version check. Offset pe dedupe mat karo, replay naye offset pe aata hai.
:::

::: card
@q Spring mein Kafka transactions kaise on karte ho aur kya milta hai?
@a `spring.kafka.producer.transaction-id-prefix` set karo; Boot `KafkaTransactionManager` banata hai aur container har listener call ko Kafka transaction mein chalata hai. Listener ke sends aur consumed offsets ek saath commit/abort hote hain (consume-process-produce exactly-once). Downstream consumers pe `isolation.level=read_committed` zaroori hai.
:::

::: card
@q `@Transactional` method mein `repo.save()` ke baad `kafkaTemplate.send()` karna galat kyun hai?
@a Dual write: DB aur Kafka alag systems hain. Send ho gaya aur DB commit fail = ghost event. DB commit ho gaya aur send se pehle crash = lost event. Send async fail = kisi ko pata nahi. Fix: transactional outbox (same DB tx mein outbox row, relay publish kare) + idempotent consumers.
:::

::: card
@q Outbox relay crash ho jaaye toh kya hota hai?
@a Agar send ke baad aur row ko "sent" mark karne se pehle crash hua, toh restart pe wahi event dobara publish hoga. Outbox at-least-once hai, isliye consumers ko event id pe dedupe karna padta hai. Relay key = aggregate id rakhe taaki per-aggregate ordering bani rahe.
:::

::: card
@q Kafka listener ka integration test kaise likhoge?
@a Business logic ka plain unit test (listener method ko seedha call karo). Phir `@SpringBootTest` + `@EmbeddedKafka` ya Testcontainers `KafkaContainer` + `@ServiceConnection`, record send karo, Awaitility se async assert karo (DLT mein aaya, DB row bani), `Thread.sleep` kabhi nahi. Retry tests mein backoff ko property se chhota karo.
:::

::: quiz
@q Ek topic ke 6 partitions hain. Service ke 3 instances hain aur har ek pe `@KafkaListener(concurrency = "4")`. Kitne consumers actually records process karenge?
@options
- 12
- 6
- 4
- 3
@answer 2
@explain Group mein 3 × 4 = 12 consumers hain, par ek partition group ke sirf ek consumer ko milta hai. 6 partitions → 6 active consumers, 6 idle. Group ki parallelism partition count tak limited hai.
:::

::: quiz
@q Spring Kafka mein `DefaultErrorHandler` ko bina kisi config ke use kiya. Listener ek record pe hamesha exception phenkta hai. Kya hoga?
@options
- Record hamesha ke liye retry hota rahega aur partition ruki rahegi
- Record ek baar fail hote hi `<topic>.DLT` mein chala jaayega
- Record 10 baar try hoga, phir log hoke skip ho jaayega aur offset commit hoga
- Container band ho jaayega
@answer 3
@explain Default backoff `FixedBackOff(0, 9)` hai: 9 retries, total 10 attempts, bina wait ke. Phir default recoverer record ko log karke skip karta hai. DLT ke liye `DeadLetterPublishingRecoverer` khud configure karna padta hai.
:::

::: quiz
@q Kaunsa setup per-key ordering ko sabse zyada risk mein daalta hai?
@options
- `DefaultErrorHandler` with exponential backoff
- `@RetryableTopic` with 3 retry topics
- `AckMode.RECORD`
- `enable.idempotence=true`
@answer 2
@explain Retry topics mein fail hua record main topic se hat jaata hai aur main partition aage badhta hai. Us key ka agla event pehle process ho sakta hai jabki purana retry topic mein wait kar raha hai. Blocking retries partition rokte hain, isliye ordering bachi rehti hai.
:::

::: quiz
@q Consumer ne record process kiya (DB mein payment save), aur offset commit hone se pehle pod kill ho gaya. Restart ke baad kya hoga?
@options
- Record kabhi nahi aayega, Kafka ne use delivered maan liya
- Record dobara aayega; consumer idempotent nahi hai toh double payment
- Kafka khud duplicate detect karke drop karega kyunki idempotence on hai
- Record DLT mein chala jaayega
@answer 2
@explain Committed offset purana hai, toh naya owner wahi record phir se padhega. Ye at-least-once ka normal behaviour hai. Producer idempotence ka isse koi lena dena nahi. Fix: event id pe idempotent consumer.
:::

::: quiz
@q Topic pe ek malformed JSON aaya. Consumer plain JSON deserializer use karta hai, koi `ErrorHandlingDeserializer` nahi. Kya hoga?
@options
- Listener ko `null` payload milega
- Record 10 retries ke baad skip ho jaayega
- `poll()` baar baar usi record pe fail hoga aur partition atak jaayegi
- Kafka broker record reject kar dega
@answer 3
@explain Deserialization `poll()` ke andar hota hai, listener tak pahunchta hi nahi. Container wahi offset dobara poll karta hai aur wahi failure aata hai: poison pill loop. `ErrorHandlingDeserializer` failure ko `DeserializationException` bana ke error handler tak le jaata hai, jo use DLT bhejta hai.
:::

::: quiz
@q `@Transactional` method mein pehle `orderRepository.save(order)` aur phir `kafkaTemplate.send("orders", ...)` hai. Commit ke time DB unique constraint fail hua. Result?
@options
- Kafka send bhi rollback ho jaata hai kyunki dono same transaction mein hain
- Order DB mein nahi hai par event Kafka pe publish ho chuka hai
- Kuch publish nahi hota kyunki `send()` commit ka wait karta hai
- Spring `ChainedTransactionManager` khud use kar leta hai
@answer 2
@explain DB transaction Kafka send ko control nahi karta. Send pehle hi broker ko chala gaya (ya jaane wala hai), DB commit baad mein fail hua: ghost event. Isi dual-write problem ka fix outbox pattern hai.
:::

::: quiz
@q Service A Kafka transactions use karke `orders-priced` pe likhti hai. Service B (consumer) ke config mein kya zaroori hai taaki aborted records na dikhein?
@options
- `enable.auto.commit=false`
- `isolation.level=read_committed`
- `acks=all`
- `transaction-id-prefix` set karna
@answer 2
@explain Default `read_uncommitted` consumer aborted transactions ke records bhi padh leta hai. `read_committed` sirf committed transactions ka data dikhata hai. `transaction-id-prefix` producer side ka setting hai.
:::

::: quiz
@q Listener har record pe ek slow downstream call karta hai (2 s). `max.poll.records=500` aur `max.poll.interval.ms=300000`. Kya problem aayegi?
@options
- Koi problem nahi, Kafka slow consumers ka wait karta hai
- Ek poll ke 500 records mein ~1000 s lagenge, poll interval toot jaayega, rebalance aur redelivery ka loop
- Producer slow ho jaayega
- Offsets do baar commit honge
@answer 2
@explain 500 × 2 s = 1000 s, jo 300 s ke `max.poll.interval.ms` se zyada hai. Broker consumer ko dead maan ke group se nikaal deta hai, partitions doosre ko milte hain aur uncommitted records phir process hote hain. Fix: `max.poll.records` kam karo, timeouts lagao, ya design badlo.
:::

::: quiz
@q Idempotent consumer ke liye dedupe key kya honi chahiye?
@options
- Kafka offset
- Partition number + offset
- Producer ka diya hua unique event id
- Record ka timestamp
@answer 3
@explain Wahi event replay, producer retry ya outbox relay ke resend se **naye offset** pe aa sakta hai, toh offset pe dedupe kaam nahi karta. Event id producer pe ek baar banti hai aur har copy mein same rehti hai.
:::

::: quiz
@q DLT ke baare mein kaunsi baat sahi hai?
@options
- DLT mein gaye records apne aap kuch der baad main topic pe wapas aa jaate hain
- DLT ka retention main topic se kam rakhna chahiye kyunki wahan kachra hai
- DLT depth pe alert, lamba retention aur ek replay tool chahiye, aur replay ke liye consumers idempotent hone chahiye
- `DeadLetterPublishingRecoverer` DLT publish fail hone pe record drop kar deta hai
@answer 3
@explain DLT "parking" hai: kisi ko dekhna aur fix ke baad replay karna hai. Apne aap wapas kuch nahi jaata. DLT publish fail ho toh recoverer exception phenkta hai, offset commit nahi hota aur record phir try hota hai, drop nahi.
:::
