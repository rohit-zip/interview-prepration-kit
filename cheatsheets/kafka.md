# Kafka cheat sheet

> Kafka queue nahi hai, **distributed commit log** hai: messages padhne ke baad delete nahi hote, retention tak rehte hain. Har consumer group apna offset rakhta hai, isliye same data ko kai services independently (aur dobara) padh sakti hain.

Kafka 4.x context: ZooKeeper poori tarah hata diya gaya (4.0 se **KRaft only**), aur naya consumer rebalance protocol (**KIP-848**) GA hai.

## 1. Glossary

| Term | Meaning |
|---|---|
| Broker | A Kafka server. Stores partitions, serves reads/writes. Cluster = many brokers |
| Topic | Named stream of records (logical). Split into partitions |
| Partition | Ordered, append-only log. **Unit of parallelism and of ordering** |
| Offset | Position of a record inside one partition. Committed offset = next record the group will read (stored in `__consumer_offsets`) |
| Record | key + value + headers + timestamp |
| Segment | A partition is stored as segment files; retention deletes whole old segments |
| Replica / replication factor | Copies of a partition on different brokers (RF = 3 is the usual choice) |
| Leader | The replica that takes all writes (and reads by default); followers copy from it |
| ISR (in-sync replicas) | Replicas caught up with the leader (within `replica.lag.time.max.ms`). With `acks=all` a write commits when all ISR have it |
| High watermark | Last offset copied to all ISR; consumers read only up to here |
| Consumer group | Consumers with the same `group.id`; each partition goes to exactly one consumer of the group |
| Group coordinator | Broker that manages a group's membership, assignment and committed offsets |
| Controller (KRaft) | Small quorum of controller nodes that keep cluster metadata in a Raft log (`__cluster_metadata`) and handle leader elections. Replaced ZooKeeper |

## 2. Producer configs

| Config | Default | What / why |
|---|---|---|
| `acks` | `all` (since 3.0) | `0` = fire and forget, `1` = leader wrote it, `all` = all ISR wrote it. Pair with topic `min.insync.replicas=2` for RF 3 |
| `retries` | `Integer.MAX_VALUE` | Effectively bounded by `delivery.timeout.ms` (default 2 min) |
| `enable.idempotence` | `true` (since 3.0) | Producer id + per-partition sequence number → broker drops duplicates caused by retries. Needs `acks=all`, `max.in.flight ≤ 5` |
| `max.in.flight.requests.per.connection` | 5 | With idempotence, ≤ 5 keeps order. Without idempotence + retries, set 1 for strict order |
| `linger.ms` | 5 (since 4.0, was 0) | Wait a bit to fill batches → better throughput, slightly more latency |
| `batch.size` | 16384 (16 KB) | Max batch per partition. Bigger batch + compression = higher throughput |
| `compression.type` | `none` | `gzip`, `snappy`, `lz4`, `zstd`. Compresses whole batches; `lz4` / `zstd` are common picks |
| `transactional.id` | none | Enables transactions (exactly-once across partitions / topics) |
| `key` → partition | — | `murmur2(key) % numPartitions` → same key, same partition, so **per-key ordering**. `null` key → sticky partitioner (fills a batch for one partition, then switches) |

::: warn
Partition count badhaya toh `hash(key) % n` badal jaata hai → wahi key ab doosri partition mein jayegi aur us key ka ordering transition ke dauraan toot sakta hai. Partitions sirf badha sakte ho, ghata nahi sakte.
:::

## 3. Consumer configs

| Config | Default | What / why |
|---|---|---|
| `group.id` | none | Needed for `subscribe()` and offset commits |
| `auto.offset.reset` | `latest` | Used only when there is no committed offset (or it is out of range): `earliest`, `latest`, `none` (throw) |
| `enable.auto.commit` | `true` | Commits every `auto.commit.interval.ms` (5 s) inside `poll()`. For control: `false` + `commitSync()` after processing |
| `max.poll.records` | 500 | Records returned per `poll()` |
| `max.poll.interval.ms` | 300000 (5 min) | Max gap between two `poll()` calls. Slow processing → consumer kicked out → rebalance |
| `session.timeout.ms` | 45000 (since 3.0) | Classic protocol: no heartbeat for this long → consumer considered dead. `heartbeat.interval.ms` = 3 s |
| `isolation.level` | `read_uncommitted` | `read_committed` → skip records of aborted transactions (needed for exactly-once) |
| `partition.assignment.strategy` | `[RangeAssignor, CooperativeStickyAssignor]` | Classic protocol only |
| `group.instance.id` | none | Static membership (see rebalancing) |
| `group.protocol` | `classic` (in 4.0) | Set `consumer` to opt in to the new KIP-848 protocol |

Consumers > partitions → extra consumers **idle** baithe rehte hain. Max parallelism of a group = partition count.

## 4. Delivery semantics

| Semantic | Meaning | How to get it |
|---|---|---|
| At-most-once | No duplicates, may lose messages | Commit offset **before** processing; producer `acks=0`, no retries |
| At-least-once | No loss, may duplicate (most common) | Commit offset **after** processing; producer `acks=all` + retries (idempotence on) |
| Exactly-once, Kafka → Kafka | Effect happens once | Idempotent producer + **transactions** (`transactional.id`, `sendOffsetsToTransaction`) + consumers with `isolation.level=read_committed`. Kafka Streams: `processing.guarantee=exactly_once_v2` |
| Exactly-once, Kafka → external DB/API | Effect happens once | At-least-once + **idempotent consumer**: dedupe on event id (processed-ids table / unique constraint), upserts, or save the offset in the same DB transaction as the data |

Idempotent producer sirf **producer retries** ke duplicates hatata hai. Consumer side duplicates (crash after processing, before commit; rebalance) ke liye consumer ko idempotent banana padta hai.

## 5. Ordering rules

- Order is guaranteed **only within a partition**. No global order across partitions.
- Need order per user / order / account → use that id as the **key**.
- Producer retries: keep `enable.idempotence=true` (order safe with in-flight ≤ 5).
- Consumer side: one partition is read by one consumer of the group. If you hand records to a thread pool, order is lost unless you shard work by key.
- Retry topics (below) break order for the retried key: a conscious trade-off.
- Need a strict global order → one partition (and accept the throughput limit).

## 6. Rebalancing

**Triggers:** consumer joins / leaves / crashes, `max.poll.interval.ms` exceeded, subscription changes, partitions added.

| Approach | How it works | Effect |
|---|---|---|
| Eager (Range, RoundRobin) | Every consumer revokes **all** partitions, then gets a new assignment | Stop-the-world pause for the whole group |
| Cooperative (`CooperativeStickyAssignor`, KIP-429) | Only partitions that move are revoked; others keep consuming | Much smaller pauses; may take 2 rounds |
| Static membership (`group.instance.id`, KIP-345) | Consumer that restarts within `session.timeout.ms` gets its old partitions back, no rebalance | Great for rolling deploys / Kubernetes StatefulSets |
| **KIP-848 new protocol** (GA in 4.0) | Group coordinator on the broker computes assignments (server-side assignors such as `uniform`, `range`); each member reconciles incrementally via heartbeats | No group-wide sync barrier; one slow member doesn't stall everyone. Opt in with `group.protocol=consumer`; session timeout / heartbeat interval become broker-side group configs |

`ConsumerRebalanceListener`: `onPartitionsRevoked` mein offsets commit karo, `onPartitionsAssigned` mein zaroorat ho toh `seek()`.

## 7. Retention & compaction

| Config | Default | Meaning |
|---|---|---|
| `cleanup.policy=delete` | default | Delete old segments by time or size |
| `retention.ms` | 604800000 (7 days) | Time-based retention |
| `retention.bytes` | -1 (no limit) | Size limit **per partition** |
| `cleanup.policy=compact` | — | Keep at least the **latest record per key**. Used for changelog / state topics and `__consumer_offsets` |
| Tombstone | — | Record with key + `null` value → key removed after `delete.retention.ms` (1 day) |
| `segment.bytes` | 1 GB | The active segment is never deleted or compacted |
| `compact,delete` | — | Both: latest per key, but still drop very old data |

Tiered storage (KIP-405) purane segments ko object storage (S3 jaisa) pe bhej deta hai, broker disk chhoti rehti hai.

## 8. Partition count: rules of thumb

- `partitions ≥ max(target MB/s ÷ per-partition producer MB/s, target MB/s ÷ per-partition consumer MB/s)`. Example: 100 MB/s chahiye, ek consumer ek partition se 10 MB/s process karta hai → kam se kam 10 partitions.
- Partitions = max consumers per group. Future growth ke liye thoda extra rakho (adding later remaps keys).
- Pick numbers that divide evenly among consumers (6, 12, 24...).
- Too many partitions cost: more open files, more client memory (one batch per partition), slower recovery. Old guidance was ~4,000 partitions per broker with ZooKeeper; KRaft raises cluster-wide limits a lot, but per-broker resources still matter.
- Durability default: RF = 3, `min.insync.replicas = 2`, `acks=all` → one broker can die with no data loss and writes keep working.

## 9. Retry topics + DLQ pattern

```text
orders ──fail──▶ orders-retry-1m ──fail──▶ orders-retry-10m ──fail──▶ orders-dlt
   ▲  consumer waits until record time + delay, then reprocesses    (alert + manual replay)
```

- Infinite retry on the main topic = **poison pill**: that partition is stuck behind one bad record.
- Non-retryable errors (deserialization, validation) → straight to DLQ. Retryable ones (timeouts, 5xx downstream) → retry topics with growing delays.
- Add headers: original topic / partition / offset, exception, attempt count.
- Spring Kafka: `@RetryableTopic` + `@DltHandler` (non-blocking retries), or `DefaultErrorHandler` + `DeadLetterPublishingRecoverer` (blocking retries, then DLT).
- Monitor DLQ size, and keep a replay tool.

## 10. Useful CLI (Kafka 4.x, always `--bootstrap-server`)

```bash
# scripts live in $KAFKA_HOME/bin
# KRaft: format storage once (single-node dev setup)
KAFKA_CLUSTER_ID="$(kafka-storage.sh random-uuid)"
kafka-storage.sh format --standalone -t "$KAFKA_CLUSTER_ID" -c config/server.properties

# topics
kafka-topics.sh --bootstrap-server localhost:9092 --create --topic orders --partitions 6 --replication-factor 3
kafka-topics.sh --bootstrap-server localhost:9092 --list
kafka-topics.sh --bootstrap-server localhost:9092 --describe --topic orders      # leader, replicas, ISR
kafka-topics.sh --bootstrap-server localhost:9092 --alter --topic orders --partitions 12

# produce / consume
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic orders
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic orders --from-beginning --group debug

# consumer groups: lag per partition, reset offsets (group must be inactive)
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group order-service
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --group order-service --topic orders \
  --reset-offsets --to-earliest --execute

# topic config, KRaft quorum status
kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type topics --entity-name orders \
  --add-config retention.ms=86400000
kafka-metadata-quorum.sh --bootstrap-server localhost:9092 describe --status
```

## 11. Rapid-fire interview Q&As

**Q1. Kafka vs RabbitMQ?**
Kafka = distributed log: retention, replay, many consumer groups on the same data, per-partition order, very high throughput. RabbitMQ = classic broker: message ack ke baad delete, flexible routing (exchanges), per-message priorities / TTL. Event streaming → Kafka; task queue with complex routing → RabbitMQ.

**Q2. Kafka itna fast kyun hai?**
Sequential disk appends, OS page cache, zero-copy transfer (`sendfile`) from disk to socket, batching + compression, and partitions processed in parallel. Note: TLS ke saath zero-copy nahi chalta kyunki data encrypt karna padta hai.

**Q3. Leader broker mar gaya, kya hota hai?**
Controller ISR mein se naya leader choose karta hai, clients metadata refresh karke naye leader pe chale jaate hain. `unclean.leader.election.enable=false` (default) ensures out-of-sync replica leader nahi banega: data loss nahi, par availability thodi kam.

**Q4. RF = 3, min.insync.replicas = 2, acks = all, aur 2 brokers down. Kya hoga?**
ISR mein sirf 1 replica → producer ko `NotEnoughReplicasException`, writes reject. Reads leader se chalte rahenge. Yahi durability ka trade-off hai.

**Q5. Ek user ke saare events order mein kaise process karoge?**
Key = userId → same partition. Producer idempotent rakho. Consumer side per partition sequential processing, ya thread pool mein bhi key-wise sharding taaki same user ka event ek hi thread pe jaye.

**Q6. Consumer lag kya hai aur kaise kam karoge?**
Lag = log-end offset − committed offset. Fix: consumers badhao (partitions tak), partitions badhao, processing fast karo (batching, async I/O), slow downstream ko decouple karo. `kafka-consumer-groups.sh --describe` se dekho.

**Q7. Duplicates kahan se aate hain aur kaise handle karoge?**
Producer retries (idempotence off), consumer crash after processing but before commit, rebalance ke dauraan uncommitted records. Fix: idempotent producer + idempotent consumer (event id dedupe, upsert), ya Kafka-to-Kafka ke liye transactions.

**Q8. ZooKeeper kyun hataya gaya? KRaft kya hai?**
KRaft mein metadata Kafka ke andar hi ek Raft-based log mein rehta hai, controllers ka quorum manage karta hai. Ek hi system operate karna, faster controller failover, aur kahin zyada partitions support. Kafka 4.0 se sirf KRaft.

**Q9. DB update aur Kafka publish dono atomically kaise karoge?**
Dual write problem. **Transactional outbox**: same DB transaction mein business row + outbox row likho, phir CDC (Debezium) ya poller outbox se Kafka pe publish kare. Consumers idempotent rakho kyunki publish at-least-once hoga.

**Q10. KIP-848 se kya badla?**
Rebalance logic client se hatke broker ke group coordinator pe aa gaya. Assignment incremental hai, group-wide stop-the-world barrier nahi, ek slow consumer poore group ko nahi rokta. Client `group.protocol=consumer` se opt in karta hai.
