# Databases: SQL vs NoSQL

Tumne Spring Data JPA ke saath PostgreSQL ya MySQL pe saalon kaam kiya hai: entity banao, repository banao, `@Transactional` lagao, ho gaya. HLD interview mein database ka sawaal ek line ka hota hai, "data kahan store karoge aur kyun?", lekin jawab se interviewer bahut kuch pakad leta hai. "MongoDB, kyunki NoSQL scale karta hai" sunte hi red flag. "Messages ka access pattern conversation ke andar time-ordered reads hai, write volume din ke arabon mein hai, aur cross-conversation transactions nahi chahiye, isliye Cassandra jaisa wide-column store, conversation_id partition key ke saath" sunte hi green flag. Is chapter mein yahi soch banayenge: SQL vs NoSQL koi dharm-yuddh nahi hai, ye **access patterns, scale aur consistency** ka hisaab hai.

## Pehle sahi sawaal: "SQL ya NoSQL" galat framing hai

"NoSQL" ek database nahi hai. Ye ek chhatri hai jiske neeche key-value, document, wide-column aur graph jaise bilkul alag systems aate hain. Redis aur Cassandra mein utna hi fark hai jitna Redis aur PostgreSQL mein. Isliye interview mein "SQL ya NoSQL?" ki jagah ye paanch sawaal poochho:

| Sawaal | Kyun matter karta hai | Example |
|---|---|---|
| Data ka shape kya hai? | Tables aur relationships, nested objects, ya nodes aur edges | Orders + items + payments = relational; social graph = graph |
| Access patterns kya hain? | Key se lookup, range scan, ad-hoc filters, multi-hop traversal | "Conversation ke latest 50 messages" = partition + sorted range |
| Scale kitna hai? | Reads/writes per second, total storage, growth | 1,000 writes/s ek Postgres aaram se; 10 lakh writes/s nahi |
| Consistency kitni chahiye? | Paise aur inventory mein galti nahi chalti; likes count thoda stale chal jaayega | Ledger = ACID; view counter = eventual |
| Team aur ops? | Kaun chalayega, kaun debug karega raat 3 baje | Managed DynamoDB vs self-hosted Cassandra cluster |

::: interview
Database choose karte waqt pehle access patterns bolo, phir database ka naam. "Pehle main reads aur writes list karta hoon: X, Y, Z. Inme sabse heavy Y hai. Isliye..." Ye order interviewer ko dikhata hai ki tum tool se nahi, problem se shuru kar rahe ho.
:::

## Relational databases: design ki nazar se

Relational model (1970, Codd) mein data **tables** mein hota hai, har row ek entity, aur tables ke beech relationships **foreign keys** se. SQL track mein tum iska practical side dekh chuke ho; yahan design ka angle:

- **Schema-on-write**: table ka schema pehle tay hota hai, aur galat type ya missing NOT NULL column wali row DB khud reject kar deta hai. Data hamesha ek known shape mein rehta hai.
- **Normalization**: har fact ek hi jagah store ho, taaki update ek jagah karna pade aur data aapas mein contradict na kare. Detail [sql-13](#/topic/sql-13) mein.
- **Joins**: data normalize karke alag tables mein rakha, aur query ke time jod liya. Sabse bada fayda: **aaj tumhe nahi pata kal kaunsi query chahiye hogi**, aur relational DB lagbhag koi bhi query chala dega (index ho toh fast, na ho toh slow, par chalega zaroor).
- **ACID transactions**, ek line mein har letter ([sql-14](#/topic/sql-14) mein detail):
  - **Atomicity**: transaction ke saare writes ya toh sab hue, ya ek bhi nahi.
  - **Consistency**: transaction DB ko ek valid state se doosri valid state mein le jaata hai (constraints toot nahi sakte).
  - **Isolation**: parallel transactions ek doosre ka adha-adhura kaam nahi dekhte (kitna nahi dekhte, wo isolation level tay karta hai).
  - **Durability**: commit ho gaya toh crash ke baad bhi data bacha rahega (WAL ki wajah se, [hld-09](#/topic/hld-09)).
- **Constraints**: `UNIQUE`, `FOREIGN KEY`, `CHECK`, `NOT NULL`. Ye business invariants ko DB level pe guard karte hain. "Ek seat do baar book na ho" ka sabse simple aur sabse reliable solution: `UNIQUE (show_id, seat_no)`. App mein kitne bhi bugs hon, DB doosri row accept nahi karega.
- **Mature ecosystem**: 40+ saal ka tooling. SQL sab jaante hain, ORMs (Hibernate), migrations (Flyway, Liquibase), point-in-time recovery, query planner, `EXPLAIN`, monitoring, aur har cloud pe managed service (RDS, Aurora, Cloud SQL).

Aaj ka PostgreSQL sirf "rows aur columns" nahi hai. JSONB (documents), full-text search, table partitioning, aur extensions (PostGIS for geo, pgvector for embeddings, TimescaleDB for time-series) ke saath ye kai NoSQL use cases ka kaafi achha "pehla jawab" ban jaata hai.

### Relational kahan thakta hai

| Pressure | Kya hota hai | Kab real problem banta hai |
|---|---|---|
| Bahut high write throughput | Ek primary saare writes leta hai; WAL, indexes aur locks ki limit aati hai | Lakhon writes/second (chat messages, IoT events, clickstream) |
| Horizontal scale-out | Data ko kai machines pe todna (sharding, [hld-11](#/topic/hld-11)) relational DB khud nahi karta; cross-shard joins aur transactions mushkil | Data ek bade box mein fit na ho, ya writes ek primary se zyada hon |
| Badalta / flexible schema | Har product category ke alag attributes; 50 crore rows wali table pe `ALTER TABLE` ghanton chalta hai ya lock leta hai | Catalog jaisi cheezein jahan har item ka shape alag hai |
| Bahut bade fan-out reads | Ek feed request = 500 logon ke posts join + sort | Har request pe heavy join, bahut high QPS pe |

Dhyan do: ye limits **bahut bade scale** pe aati hain. Ek achhe bade machine pe tuned Postgres ya MySQL hazaron se le kar das hazaron simple writes per second aur usse kahin zyada reads (replicas ke saath) sambhal leta hai, aur crore-crore rows usme aaram se rehti hain. Zyada tar startups aur kai bade companies ka core data aaj bhi relational hai.

::: tip
`ALTER TABLE` ka darr asli hai par manageable hai. Postgres mein default value ke saath naya nullable column add karna (Postgres 11+) metadata-only hai, turant ho jaata hai. MySQL mein gh-ost ya pt-online-schema-change jaise tools table ko chupchaap copy karke online migration karte hain. "Schema change mushkil hai, isliye NoSQL" ek kamzor argument hai.
:::

## NoSQL: ek nahi, kai families

"NoSQL" ka matlab aajkal "Not only SQL" maana jaata hai. Ye movement 2000s ke beech mein do papers se nikla: Google ka **Bigtable** (2006) aur Amazon ka **Dynamo** (2007). Dono ki problem same thi: ek machine pe fit na hone wala data, aur bina downtime ke hazaron machines tak badhna. Cassandra (Facebook, 2008) ne dono ke ideas jode.

Zyada tar NoSQL systems mein ye common traits milte hain:

- **Partitioning built-in**: data key ke hash se apne aap nodes pe bant jaata hai ([hld-12](#/topic/hld-12)). Naya node jodo, data rebalance.
- **Denormalized data**: joins nahi (ya bahut limited), isliye jo data saath padha jaata hai wo saath store hota hai, chahe copies banein.
- **Flexible schema**: DB har row/document ka shape enforce nahi karta.
- **Tunable consistency**: kai systems tumhe choose karne dete hain ki read fresh chahiye ya thoda stale chalega ([hld-14](#/topic/hld-14)).
- **Query model narrow**: jis access pattern ke liye design kiya, wo bahut fast. Doosra pattern ya toh slow, ya impossible.

Ab har family ko ek ek karke dekhte hain.

### Key-value stores

**Model**: ek giant distributed HashMap. Key → value, aur value DB ke liye ek opaque blob hai (DB uske andar nahi jhaankta). Operations: `GET key`, `PUT key value`, `DELETE key`.

```text
session:8f3a91   ->  {"userId": 42, "roles": ["BUYER"], "expiresAt": 1765400000}
cart:user:42     ->  {"items": [{"sku": "IPH15", "qty": 1}]}
ratelimit:ip:1.2.3.4:2026-12-10T10:15  ->  37
```

**Redis** is family ka superstar hai, par plain key-value se kaafi zyada: in-memory hai aur values rich data structures ho sakti hain (strings, hashes, lists, sets, **sorted sets**, streams), har ek ke apne atomic operations ke saath:

```text
INCR ratelimit:ip:1.2.3.4:2026-12-10T10:15        # atomic counter
EXPIRE ratelimit:ip:1.2.3.4:2026-12-10T10:15 60
ZADD leaderboard 4200 "user:42"                    # sorted set: score + member
ZRANGE leaderboard 0 9 REV WITHSCORES              # top 10, highest first
```

| | Key-value |
|---|---|
| Products | Redis (aur uska open-source fork Valkey), Memcached, DynamoDB (KV mode), etcd (chhota, strongly consistent config store) |
| Strengths | Key lookup O(1), sub-millisecond latency (in-memory), scaling simple (key hash karo, node chuno) |
| Weaknesses | Value ke andar ki field se query nahi (jab tak secondary index na ho), joins nahi, Redis mein data RAM se bada nahi ho sakta aur RAM mehenga hai |
| Use cases | Cache, sessions, rate limiter counters, feature flags, shopping cart, leaderboards, distributed locks (dhyan se), dedupe keys |

::: warn
Redis ko primary database banana socha-samjha faisla hona chahiye. Persistence (RDB snapshots, AOF log) hai, par default settings mein crash pe aakhri ek-do second ke writes ja sakte hain, aur replication async hai. Cache, counters, leaderboards ke liye perfect; paise ka ledger Redis mein mat rakho. Caching patterns ki detail [hld-13](#/topic/hld-13) mein.
:::

### Document stores

**Model**: data **documents** mein, jo JSON jaise (MongoDB mein BSON) hote hain, aur documents **collections** mein. Har document self-contained hai: nested objects aur arrays ke saath. Key-value se fark: DB document ke andar dekh sakta hai, toh kisi bhi field pe index aur query ban sakti hai.

```json
{
  "_id": "order_9876",
  "userId": 42,
  "status": "SHIPPED",
  "placedAt": "2026-12-10T10:15:00Z",
  "shippingAddress": { "city": "Pune", "pincode": "411001" },
  "items": [
    { "sku": "IPH15", "name": "iPhone 15", "qty": 1, "price": 79900 },
    { "sku": "CBL-C", "name": "USB-C Cable", "qty": 2, "price": 499 }
  ],
  "total": 80898
}
```

Relational mein ye 3–4 tables hoti (orders, order_items, addresses) aur padhne ke liye joins. Yahan ek read mein poora order. Tumhare Java object ka shape aur DB ka shape same hai: ORM wali "impedance mismatch" kam.

**Embed karo ya reference?** Document modeling ka sabse important faisla:

| Embed (document ke andar) | Reference (alag document, id rakho) |
|---|---|
| Hamesha saath padha jaata hai | Alag se bhi padha jaata hai |
| Bounded hai (order ke items: 1–50) | Unbounded hai (viral post ke comments: lakhon) |
| Parent ke saath hi badalta hai | Kai documents share karte hain (product ki details har order mein copy karoge toh price update kahan kahan karoge?) |

Unbounded array embed karna classic galti hai: MongoDB mein ek document ki hard limit **16 MB** hai, aur us se bahut pehle hi bada document har update pe mehenga ho jaata hai.

| | Document |
|---|---|
| Products | MongoDB, Couchbase, Firestore, Amazon DocumentDB; PostgreSQL JSONB (middle ground) |
| Strengths | Objects jaisa natural model, har document ka apna shape, nested data ek read mein, field indexes aur rich queries |
| Weaknesses | Cross-document joins limited (MongoDB ka `$lookup` hai, par core strength nahi), denormalized copies sync rakhna tumhari zimmedari, bina discipline ke schema drift |
| Use cases | Product catalog (har category ke alag attributes), content/CMS, user profiles, event logging, rapidly badalte prototypes |

**Postgres JSONB, middle ground**: core fields normal columns mein, flexible attributes ek JSONB column mein, aur GIN index se un pe query:

```sql
CREATE TABLE products (
  id       BIGINT PRIMARY KEY,
  name     TEXT NOT NULL,
  price    INTEGER NOT NULL,
  attrs    JSONB NOT NULL DEFAULT '{}'          -- category-specific attributes
);
CREATE INDEX idx_products_attrs ON products USING GIN (attrs);

-- laptops with 16 GB RAM (containment query uses the GIN index)
SELECT id, name, price
FROM products
WHERE attrs @> '{"ram_gb": 16, "type": "laptop"}';
```

Transactions, joins, constraints sab bache rahe, aur flexibility bhi mil gayi. "Flexible schema chahiye" ke liye MongoDB laane se pehle ye option zaroor bolo.

### Wide-column stores

**Model**: naam confusing hai, toh dhyan se. Data **tables** mein hota hai, har row ek **partition key** se identify hoti hai, aur ek partition ke andar rows ek **clustering key** se **sorted** rehti hain. Partition key decide karti hai ki data kis node pe jaayega; clustering key decide karti hai ki partition ke andar data kis order mein disk pe baithega. Storage engine usually LSM tree hota hai, jo writes ke liye bana hai ([hld-09](#/topic/hld-09)).

```sql
-- CQL (Cassandra Query Language): looks like SQL, behaves very differently
CREATE TABLE sensor_readings (
  device_id  text,
  day        date,
  ts         timestamp,
  temp_c     double,
  humidity   double,
  PRIMARY KEY ((device_id, day), ts)     -- partition key: (device_id, day); clustering key: ts
) WITH CLUSTERING ORDER BY (ts DESC);

-- fast: one partition, a sorted slice
SELECT ts, temp_c FROM sensor_readings
WHERE device_id = 'pune-17' AND day = '2026-12-10' AND ts > '2026-12-10 09:00:00';

-- rejected (or needs ALLOW FILTERING = full scan): no partition key given
SELECT * FROM sensor_readings WHERE temp_c > 45;
```

Mental model: `Map<PartitionKey, SortedMap<ClusteringKey, Row>>`, jo hazaron nodes pe phaila hua hai.

| | Wide-column |
|---|---|
| Products | Apache Cassandra, ScyllaDB (C++ mein Cassandra-compatible rewrite), HBase, Google Bigtable |
| Strengths | Bahut high write throughput, nodes jodo toh capacity linearly badhti hai, multi-datacenter replication built-in, Cassandra mein koi single master nahi (har node write le sakta hai) |
| Weaknesses | Query mein partition key dena hi padega (arbitrary WHERE nahi), joins nahi, aggregations limited, deletes tombstones banate hain jo reads slow karte hain, data modeling aur ops (compaction, repair) mushkil |
| Use cases | Chat messages, activity feeds, IoT / sensor data, time-series events, audit logs, "write bahut, read key se" wale workloads |

::: note
**Wide-column ≠ columnar analytics.** Cassandra "wide-column" hai par row-oriented tarike se partition store karta hai. ClickHouse, BigQuery, Redshift, Snowflake **columnar** hain: har column alag se compress karke store karte hain, taaki "1 arab rows pe `SUM(amount) GROUP BY city`" tez chale. Pehla OLTP (live app traffic) ke liye, doosra OLAP (analytics) ke liye. Interview mein ye mix kiya toh turant pakda jaata hai.
:::

Cassandra 5.0 (2024) mein Storage-Attached Indexes (SAI) aaye, jinse non-key columns pe secondary indexes pehle se kaafi behtar ho gaye, par design ka core rule wahi hai: **table query ke hisaab se banao**.

### Graph databases

**Model**: **nodes** (entities) aur **edges** (relationships), dono pe properties. Relationships first-class citizen hain: ek node se uske neighbours tak jaana index lookup nahi, seedha pointer follow karna hai ("index-free adjacency").

```text
(:User {name: "Asha"}) -[:FOLLOWS]-> (:User {name: "Ravi"})
(:User {name: "Ravi"}) -[:BOUGHT]->  (:Product {name: "Kindle"})
```

"Asha ke friends ke friends jo Asha ke friend nahi hain" (Cypher, Neo4j ki query language):

```text
MATCH (a:User {name: "Asha"})-[:FRIEND]->(:User)-[:FRIEND]->(fof:User)
WHERE fof <> a AND NOT (a)-[:FRIEND]->(fof)
RETURN fof.name, count(*) AS mutual
ORDER BY mutual DESC
LIMIT 10;
```

SQL mein yahi query self-joins ki chain hai, aur har extra "hop" ke saath join badhte jaate hain (recursive CTE se bhi ho jaata hai, [sql-07](#/topic/sql-07), par bade graph pe mehenga).

| | Graph |
|---|---|
| Products | Neo4j (Cypher), Amazon Neptune (Gremlin, openCypher, SPARQL), JanusGraph |
| Strengths | Multi-hop traversals (3–6 hops) tez, relationships pe flexible queries, graph algorithms (shortest path, PageRank, communities) |
| Weaknesses | Sharding mushkil (graph ko kahan kaatoge?), bulk aggregations aur simple CRUD mein faida nahi, niche skills |
| Use cases | Fraud rings (same device / card / address share karne wale accounts), recommendations, knowledge graphs, network / dependency analysis, access-control graphs |

Interesting fact: duniya ka sabse bada social graph (Facebook) graph database pe nahi chalta. Unka **TAO** system sharded MySQL ke upar ek graph-aware caching layer hai. Simple, 1–2 hop queries ("mere friends", "is post pe likes") ke liye sharded relational + cache bahut door tak jaata hai. Graph DB tab chamakta hai jab **gehre, unpredictable traversals** chahiye.

### Specialised stores (brief)

Inhe bhi "NoSQL" bulaya jaata hai, par ye ek specific kaam ke liye bane hain aur aksar **primary database ke saath** chalte hain, uski jagah nahi:

| Type | Kya karta hai | Products | Design mein kab |
|---|---|---|---|
| Search engine | Inverted index se full-text search, relevance ranking, fuzzy match, facets | Elasticsearch, OpenSearch, Solr | Product search, log search, autocomplete. Primary DB se CDC ke through sync ([hld-25](#/topic/hld-25)) |
| Time-series | Time-stamped points, append-heavy writes, time buckets, downsampling, retention policies | InfluxDB, TimescaleDB (Postgres extension), Prometheus | Metrics, monitoring, IoT, stock ticks |
| Vector | Embeddings (float arrays) pe nearest-neighbour search (ANN, jaise HNSW index) | pgvector (Postgres extension), Pinecone, Milvus, Weaviate, Qdrant, OpenSearch k-NN | Semantic search, recommendations, RAG wale LLM apps ([hld-d30](#/topic/hld-d30)) |
| Object storage | Bade binary blobs (images, videos, backups, logs) by key, bahut sasta, bahut durable | Amazon S3, Google Cloud Storage, Azure Blob | Har design mein jahan files hain: bytes S3 mein, metadata DB mein |
| Columnar warehouse | Analytics: arabon rows pe aggregations | ClickHouse, BigQuery, Redshift, Snowflake, Parquet on S3 | Dashboards, reports, ad-click aggregation |

Object storage ko "blobs ka database" samjho: S3 ka API key-value hi hai (`PUT bucket/key`, `GET bucket/key`), design durability 99.999999999% (11 nines) hai, aur 2020 se read-after-write strongly consistent hai. Galti jo mat karna: 5 MB ki image DB ke BLOB column mein. Image S3 mein, DB mein sirf `s3_key`, size, content-type, owner.

## Data modeling: entities-first vs query-first

Ye SQL vs NoSQL ka sabse gehra fark hai, aur interview mein yahin depth dikhti hai.

| | Relational (entities-first) | NoSQL (query-first) |
|---|---|---|
| Shuruaat | Entities aur relationships (ER diagram) | Access patterns ki list |
| Normalization | Normalize karo, har fact ek jagah | Denormalize karo, jo saath padha jaata hai wo saath rakho |
| Naya query aaya | Index jodo, query likho | Naya table / index banao, purana data backfill karo |
| Duplicate data | Kam | Jaan-boojh ke, har query ke liye ek copy |
| Write cost | Ek jagah likho | Har copy mein likho (fan-out on write) |
| Schema | Schema-on-write (DB enforce karta hai) | Schema-on-read (app code samajhta hai) |

### Worked example: chat app ke messages

Access patterns pehle:

1. **Conversation ke latest 50 messages** (app kholte hi; sabse zyada).
2. Upar scroll: usse purane 50 (pagination).
3. **User ki conversation list**, last activity ke hisaab se sorted (inbox screen).
4. **Message bhejna**: sabse heavy write. Maan lo din mein arabon messages.

**Postgres version** (entities-first):

```sql
CREATE TABLE conversations (
  id          BIGINT PRIMARY KEY,
  title       TEXT,
  last_activity TIMESTAMPTZ NOT NULL
);
CREATE TABLE conversation_members (
  conversation_id BIGINT REFERENCES conversations(id),
  user_id         BIGINT NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE messages (
  id              BIGINT PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id),
  sender_id       BIGINT NOT NULL,
  body            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_msg_conv_time ON messages (conversation_id, created_at DESC);

-- pattern 1
SELECT id, sender_id, body, created_at
FROM messages
WHERE conversation_id = 42
ORDER BY created_at DESC
LIMIT 50;

-- pattern 3: inbox
SELECT c.id, c.title, c.last_activity
FROM conversation_members m
JOIN conversations c ON c.id = m.conversation_id
WHERE m.user_id = 7
ORDER BY c.last_activity DESC
LIMIT 20;
```

Saaf, flexible, aur moderate scale pe bilkul sahi. Kal "kisi bhi conversation mein keyword search" ya "is mahine sabse active groups" chahiye toh bas ek query (aur shayad ek index). Dikkat sirf scale pe: arabon messages/day ek primary pe nahi jaayenge, aur `messages` table ko conversation_id se shard karna padega ([hld-11](#/topic/hld-11)).

**Cassandra version** (query-first): har access pattern ke liye ek table.

```sql
-- CQL. Pattern 1 and 2: one partition per conversation, newest first
CREATE TABLE messages_by_conversation (
  conversation_id  uuid,
  message_id       timeuuid,          -- time-ordered unique id
  sender_id        uuid,
  body             text,
  PRIMARY KEY ((conversation_id), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

-- Pattern 3: one partition per user, sorted by last activity (denormalized copy)
CREATE TABLE conversations_by_user (
  user_id          uuid,
  last_activity    timestamp,
  conversation_id  uuid,
  title            text,
  last_message     text,               -- copied for the inbox preview
  PRIMARY KEY ((user_id), last_activity, conversation_id)
) WITH CLUSTERING ORDER BY (last_activity DESC, conversation_id ASC);

-- pattern 1: a single-partition, already-sorted read
SELECT message_id, sender_id, body
FROM messages_by_conversation
WHERE conversation_id = 6f1c... LIMIT 50;

-- pattern 2: older page, using the last message_id seen as the cursor
SELECT message_id, sender_id, body
FROM messages_by_conversation
WHERE conversation_id = 6f1c... AND message_id < 9a3e... LIMIT 50;
```

Ab **write cost** dekho. Ek message bhejne pe:

1. `messages_by_conversation` mein ek insert.
2. Conversation ke **har member** ke `conversations_by_user` partition mein `last_activity` aur `last_message` update. 200 members wale group mein 200 writes.
3. Aur ek gotcha: `last_activity` clustering key ka hissa hai, aur Cassandra mein primary key ka column update nahi hota. Toh "update" = purani row delete + nayi insert. Delete se **tombstone** banta hai, jo reads ko slow karta hai jab tak compaction saaf na kare.

Reads super cheap, writes mehenge aur complicated: yahi denormalization ka deal hai.

**Ek aur trap: partition bahut bada.** Ek 5 saal purana, bahut active group: ek partition mein crore messages, ek node pe, kabhi khatam na hone wala. Fix: time bucket ko partition key mein jodo, `PRIMARY KEY ((conversation_id, bucket), message_id)`, jahan bucket = month (ya 10 din). Purane messages padhne ke liye client pichle bucket pe jaata hai. Discord ke public engineering blogs mein yahi pattern (channel + time bucket) describe hua hai, pehle Cassandra pe aur baad mein ScyllaDB pe.

**DynamoDB version**: partition key (PK) + sort key (SK), aur alag access patterns ke liye GSI (global secondary index, ek alternate key jisse DynamoDB ek alag projection maintain karta hai).

| PK | SK | Attributes |
|---|---|---|
| `CONV#42` | `MSG#2026-12-10T10:15:00Z#9f3` | sender=7, body="hi" |
| `CONV#42` | `MSG#2026-12-10T10:16:30Z#a11` | sender=9, body="hello" |
| `USER#7` | `CONV#42` | title="Trip", lastActivity=2026-12-10T10:16:30Z, GSI1PK=`USER#7`, GSI1SK=`2026-12-10T10:16:30Z` |

- Pattern 1: `Query PK = "CONV#42" AND begins_with(SK, "MSG#")`, descending order (`ScanIndexForward = false`), `Limit = 50`.
- Pattern 3: GSI1 pe `Query GSI1PK = "USER#7"`, descending. GSI ka sort key `lastActivity` hai, toh inbox sorted milta hai.

Yahan ek table mein do entity types (messages aur membership) rakhe hain: isse **single-table design** kehte hain. Fayda: related items ek hi `Query` mein, kam round trips. Nuksaan: table padhna mushkil, naya access pattern jodna mushkil, aur har galti mehngi. Aajkal kai teams simpler multi-table design pasand karti hain jab tak single-table ka fayda clearly na dikhe. Interview mein concept bolna kaafi hai.

::: interview
Is example ka moral ek line mein: "Relational mein main data model karta hoon aur queries baad mein aati hain. Cassandra/DynamoDB mein queries pehle aati hain aur har query ke liye data ek baar aur likha jaata hai. Isliye naya access pattern aane pe NoSQL mein migration + backfill lagta hai." Interviewer aksar follow-up karta hai: "Ab messages mein keyword search chahiye." Jawab: Cassandra se nahi, ek search engine (Elasticsearch) mein CDC se index karo.
:::

## Consistency aur transactions: ACID vs BASE (aur ye fark ab dhundhla kyun hai)

Purani kahani: SQL = **ACID**, NoSQL = **BASE**: **B**asically **A**vailable (kuch nodes gire toh bhi system jawab deta hai), **S**oft state (state replicas ke beech badal rahi ho sakti hai), **E**ventually consistent (writes ruk jaayein toh aakhir mein saare replicas same ho jaayenge).

Aaj ki asliyat: dono taraf knobs hain. Ye CAP aur PACELC ki duniya hai, jiski proper detail [hld-14](#/topic/hld-14) mein hai, aur quorum ka math [hld-15](#/topic/hld-15) mein. Yahan sirf ek jhalak:

- **Cassandra**: har query ke saath consistency level: `ONE` (fast, shayad stale), `QUORUM` / `LOCAL_QUORUM` (majority), `ALL`. Agar read replicas (R) + write replicas (W) > replication factor (N), toh read ko latest write dikhegi.
- **DynamoDB**: reads by default eventually consistent; base table pe **strongly consistent read** option hai, jo double read capacity khaata hai. GSIs sirf eventually consistent hain.
- **MongoDB**: write concern (`w: "majority"`: majority replicas ne likha tabhi ACK), read concern (`majority`, `linearizable`), aur read preference (secondary se padha toh stale ho sakta hai).
- **Relational** bhi "eventually consistent" ban jaata hai jab tum async read replica se padhte ho ([hld-10](#/topic/hld-10)): primary pe likha, replica pe 200 ms baad dikha.

### Transactions aaj kahan khade hain

| Database | Single row / item / document | Multi-item transactions |
|---|---|---|
| PostgreSQL, MySQL | Atomic | Poore ACID, koi bhi rows, koi bhi tables, isolation levels ke saath |
| MongoDB | Ek document ka update atomic (isliye embedding transactions bachata hai) | Multi-document ACID transactions: replica sets pe 4.0 (2018) se, sharded clusters pe 4.2 se. Kaam karte hain par mehenge; default time limit ~60 s |
| DynamoDB | Ek item atomic, **conditional writes** (`attribute_not_exists`, version check) | `TransactWriteItems` / `TransactGetItems`: ek request mein limited items (aaj ~100 tak, pehle 25 tha), ek region ke andar, aur normal writes se double capacity cost |
| Cassandra | Ek partition ke andar ke writes atomic | **Lightweight transactions** (LWT: `IF NOT EXISTS`, `IF col = x`): Paxos pe compare-and-set, ek partition ke liye, normal write se kai guna slow. General multi-partition ACID transactions (Accord) project mein develop ho rahe hain |
| Redis | Har command atomic, Lua scripts atomic | `MULTI`/`EXEC` (rollback nahi), cluster mein sirf same hash slot ki keys |

Toh "NoSQL mein transactions nahi hote" ab outdated statement hai. Sahi statement: **"NoSQL mein transactions limited, mehenge, ya kisi scope tak bandhe hain, aur design unke bina chalne ke liye kiya jaata hai."**

Seat booking ka invariant teen tareekon se:

```sql
-- PostgreSQL: the unique constraint is the lock
CREATE TABLE seat_bookings (
  show_id     BIGINT,
  seat_no     TEXT,
  booking_id  UUID NOT NULL,
  PRIMARY KEY (show_id, seat_no)
);
INSERT INTO seat_bookings VALUES (88, 'A12', 'b7c1...');   -- second insert fails: duplicate key -> 409

-- Cassandra (CQL): lightweight transaction
INSERT INTO seat_bookings (show_id, seat_no, booking_id)
VALUES (88, 'A12', b7c1...) IF NOT EXISTS;                 -- returns [applied] = false for the loser
```

```java nocheck
// DynamoDB (AWS SDK for Java v2): conditional put
PutItemRequest req = PutItemRequest.builder()
        .tableName("seat_bookings")
        .item(Map.of(
                "showSeat", AttributeValue.fromS("show#88#A12"),
                "bookingId", AttributeValue.fromS(bookingId)))
        .conditionExpression("attribute_not_exists(showSeat)")
        .build();
try {
    dynamo.putItem(req);                       // only the first writer wins
} catch (ConditionalCheckFailedException e) {
    throw new SeatTakenException();            // map to 409 Conflict
}
```

Teeno mein ek hi idea hai: **check aur write ek atomic step mein, DB ke andar**. App mein "pehle padho, khaali hai toh likho" do steps mein karoge toh race condition aayegi.

::: warn
Jab invariant **kai entities** pe hai (ek account se paisa ghatao, doosre mein jodo; inventory ghatao aur order banao), tab relational ya distributed SQL natural choice hai. NoSQL mein bhi ho sakta hai, par transaction limits, retries aur design effort ke saath. Distributed transactions aur Saga ka pattern [hld-16](#/topic/hld-16) mein.
:::

## Scaling: kaun kaise badhta hai

```mermaid
flowchart LR
    subgraph R [Relational path]
        R1[Bigger box] --> R2[Read replicas]
        R2 --> R3[Cache in front]
        R3 --> R4["Sharding: app-level, Vitess, Citus"]
    end
    subgraph N ["Cassandra / DynamoDB path"]
        N1[Pick partition key] --> N2[Add nodes]
        N2 --> N3[Data rebalances automatically]
    end
```

**Relational**: pehle vertical ([hld-04](#/topic/hld-04)), phir reads ke liye replicas ([hld-10](#/topic/hld-10)) aur cache ([hld-13](#/topic/hld-13)), phir badi tables ka partitioning, aur aakhir mein sharding ([hld-11](#/topic/hld-11)). Sharding relational DB ke liye "bolt-on" hai: shard key choose karna, routing, resharding, cross-shard queries, sab tumhari ya middleware ki zimmedari. Ise aasaan karne wale tools: **Vitess** (MySQL ke liye, YouTube mein bana, aaj Slack aur kai companies use karti hain), **Citus** (Postgres extension). Bade naam jo relational pe hi scale hue: Instagram (sharded Postgres), Facebook (sharded MySQL), Shopify aur GitHub (MySQL).

**Cassandra / DynamoDB**: partitioning **design ka hissa** hai. Partition key hash hoti hai aur data nodes pe apne aap baant jaata hai ([hld-12](#/topic/hld-12)); naya node jodo, data rebalance. DynamoDB managed hai: capacity on-demand, partitions khud split hote hain. Yahan ki problem **hot partition** hai: ek partition key pe bahut traffic (celebrity ka profile, ek viral live match). Ek DynamoDB partition ki bhi throughput limit hoti hai (roughly 3,000 reads aur 1,000 writes capacity units per second), toh partition key **high-cardinality** aur evenly distributed honi chahiye. Hot key ke liye key ke peeche random suffix (write sharding) aur reads pe scatter-gather.

**MongoDB**: replica sets (primary + secondaries) aur sharding built-in, ek **shard key** ke saath (ranged ya hashed). Galat shard key (monotonic badhta timestamp, ranged mode mein) saare inserts ek shard pe bhejti hai.

### NewSQL / distributed SQL

Sawaal: kya SQL + ACID + horizontal scale ek saath mil sakta hai? **Distributed SQL** ka jawab "haan, ek keemat pe":

- Data ko key ranges mein todo, har range ko 3 (ya 5) replicas pe rakho, aur har range ke replicas **Raft ya Paxos** consensus se sync rahein ([hld-15](#/topic/hld-15)).
- Multi-range transactions ke liye distributed commit protocol ([hld-16](#/topic/hld-16)), jo user ke liye normal `BEGIN ... COMMIT` dikhta hai.
- Automatic sharding aur rebalancing, replica failover automatic.

| Product | Khaas baat |
|---|---|
| Google Spanner | TrueTime (GPS + atomic clocks) se globally ordered commits, "external consistency"; GCP pe managed |
| CockroachDB | Postgres wire-compatible, default isolation SERIALIZABLE, multi-region features |
| YugabyteDB | Postgres ka query layer reuse karta hai, RocksDB-based storage |
| TiDB | MySQL-compatible; TiKV (row store) + TiFlash (columnar) se OLTP aur analytics dono (HTAP) |
| Amazon Aurora DSQL | Serverless, Postgres-compatible, multi-region active-active, optimistic concurrency; 2025 mein GA |

**Keemat**:

- **Latency**: har write ko replicas ki majority ka ACK chahiye. Ek region ke andar kuch milliseconds extra; regions ke paar wala quorum ho toh tens se hundreds of milliseconds.
- **Contention**: ek hi hot row pe bahut transactions = retries (khaas kar optimistic concurrency mein). App ko retry-safe hona chahiye.
- **Compatibility**: "Postgres-compatible" ka matlab "poora Postgres" nahi. Kuch features, extensions, ya isolation behaviours alag hote hain; migration se pehle test karo.
- **Cost aur ops**: zyada nodes, zyada paisa, aur naye failure modes samajhne padte hain.

Kab lo: jab data ek box mein fit nahi hota **aur** strong consistency + SQL chahiye (global payments, multi-region inventory, banking core), aur tum warna khud MySQL shard karne wale the. Kab mat lo: jab ek Postgres + replicas kaafi hai, jo zyada tar systems ke liye sach hai.

## Myths jo interview mein mat bolna

**1. "SQL scale nahi karta."** Instagram, Facebook, YouTube, Shopify, GitHub ka core data relational pe hai, sharding ke saath. Scale architecture se aata hai (replicas, cache, sharding), database ki category se nahi. Sahi statement: "Relational ko horizontally scale karna zyada manual kaam hai."

**2. "NoSQL schemaless hai."** Schema hamesha hota hai, sawaal ye hai ki **kaun enforce karta hai**. NoSQL mein schema-on-read: schema tumhare application code mein hai, aur jab 3 versions ke documents (`phone`, `phoneNumber`, `contact.phone`) mix ho jaate hain toh har reader ko teeno handle karne padte hain. MongoDB mein JSON Schema validation bhi hai, use karo.

**3. "MongoDB data lose karta hai."** Ye reputation shuruaati saalon (2010–2012 ke aaspaas) ke defaults se aayi, jab writes bina acknowledgement ke jaate the. Aaj default write concern `majority` hai (5.0 se), journaling on hai. Data loss ka risk configuration se aata hai (`w: 1` + async replication + failover), aur ye kisi bhi DB pe lagta hai jo async replicate karta hai.

**4. "Big data hai, toh NoSQL."** "Big data" aksar **analytics** hota hai, aur uska ghar columnar warehouse / data lake hai (BigQuery, Snowflake, ClickHouse, Parquet on S3), Cassandra ya MongoDB nahi. Aur 10 crore rows "big data" nahi hai; ek indexed Postgres table usse aaram se sambhalta hai.

**5. "NoSQL hamesha fast hai."** Jis query ke liye table design hua, uske liye fast. Galat query (partition key ke bina) = full cluster scan ya scatter-gather, jo relational se bhi slow ho sakta hai.

**6. "Joins slow hote hain."** Indexed joins OLTP mein bilkul theek hain; ek order ke 5 items join karna microseconds ka kaam hai. Mehenge hain **cross-shard joins** aur bade unindexed joins.

## Polyglot persistence: har kaam ka apna store

Bade systems ek database pe nahi chalte. Typical e-commerce:

```mermaid
flowchart LR
    App[Services] -->|writes| PG[("PostgreSQL: source of truth")]
    PG -->|"CDC: Debezium / outbox"| K[Kafka]
    K --> ES[("Elasticsearch: search")]
    K --> CH[("ClickHouse: analytics")]
    K --> RD[("Redis: cache, counters")]
    App -->|files| S3[("S3: images")]
```

Fayda: har store apne kaam mein best. Keemat, jo interview mein bolni chahiye:

- **Ops cost**: har naye store ke backups, upgrades, monitoring, security patches, on-call runbooks, aur team mein uske experts.
- **Consistency between stores**: order Postgres mein bana par Elasticsearch mein abhi nahi dikha. Search results thode stale honge; product ko ye acceptable hona chahiye.
- **Dual-write problem**: app code se pehle Postgres, phir Elasticsearch mein likha, aur beech mein crash hua toh dono alag. Fix: app sirf source of truth mein likhe, baaki stores **CDC** (change data capture, jaise Debezium jo DB ka log padhta hai) ya **outbox pattern** ([hld-19](#/topic/hld-19)) se update hon.
- **Golden rule**: har data item ka **ek hi source of truth**. Baaki sab derived views hain jo zarurat pe dobara banaye ja sakte hain (Elasticsearch index ko Postgres se rebuild kar sakte ho; ulta nahi).

::: tip
Interview mein naya store jodte waqt ek line mein uska sync bhi batao: "Search ke liye Elasticsearch, jo Postgres se CDC ke through Kafka pe update hoga, ~1–2 second lag ke saath." Bina sync bataye store jodna adhura design lagta hai.
:::

## Decision guide

Default: **PostgreSQL (ya MySQL) se shuru karo**, kyunki ye flexible queries, transactions, constraints aur mature tooling deta hai, aur zyada tar scale pe kaafi hai. Doosra store tab lo jab koi specific zarurat clearly dikhe:

```mermaid
flowchart TD
    S[Start: Postgres] --> Q1{"Write volume beyond one primary, simple key-based reads?"}
    Q1 -->|yes| W["Wide-column: Cassandra, ScyllaDB, DynamoDB"]
    Q1 -->|no| Q2{"Sub-ms reads of hot data or counters?"}
    Q2 -->|yes| C["Add Redis in front"]
    Q2 -->|no| Q3{"Full-text search, deep graph traversals, analytics?"}
    Q3 -->|yes| X["Add a specialised store, fed by CDC"]
    Q3 -->|no| P["Stay on Postgres: replicas, then sharding"]
```

| Agar zarurat ye hai | Toh soch |
|---|---|
| Complex queries, joins, reporting, transactions | Relational |
| Paisa, inventory, bookings (invariants) | Relational ya distributed SQL |
| Bahut high write throughput, key-based reads, time-ordered data | Wide-column (Cassandra, ScyllaDB) ya DynamoDB |
| Key se lookup, sub-ms latency, counters, TTL | Redis |
| Har item ka alag shape, nested data ek saath padha jaata hai | Document store ya Postgres JSONB |
| Multi-hop relationships, fraud rings | Graph DB |
| Full-text search, relevance | Elasticsearch / OpenSearch |
| Metrics, sensor data | Time-series DB |
| Arabon rows pe analytics | Columnar warehouse |
| Images, videos, files | Object storage (S3) + metadata in DB |
| Embeddings, semantic search | pgvector ya vector DB |

### Classic designs mein kya chalta hai

| Design | Pick | Kyun |
|---|---|---|
| URL shortener | Key-value (DynamoDB / Cassandra) ya Postgres + Redis cache | Pure key lookup, read-heavy (100:1), joins nahi. Postgres bhi theek, kyunki data chhota hai; scale pe KV |
| Chat messages | Cassandra / ScyllaDB / HBase | Write-heavy, partition = conversation (+ time bucket), time-ordered reads |
| User profiles | Postgres (ya document store) | Moderate scale, kabhi kabhi flexible fields (JSONB), cache ke peeche |
| Payments / ledger | Postgres ya distributed SQL | ACID, constraints, double-entry, audit; consistency > everything |
| Product catalog | Document store ya Postgres JSONB + Elasticsearch | Har category ke alag attributes; search alag engine mein |
| Feed timeline | Redis (precomputed timelines) + Cassandra (persisted feed) | Fan-out on write, latest N padhna, sorted by time |
| Leaderboard | Redis sorted set | `ZADD` / `ZRANGE ... REV` O(log n), real-time rank; durable copy DB mein |
| Analytics events | Kafka → ClickHouse / BigQuery | Append-only, aggregations, OLAP |
| Social graph | Sharded MySQL + cache (TAO style), ya graph DB for deep traversals | 1–2 hop queries ke liye relational + cache kaafi |
| Search | Elasticsearch / OpenSearch | Inverted index, relevance; primary DB se CDC |
| Sessions | Redis | TTL, fast, loss tolerable (re-login) |
| Metrics / monitoring | Time-series DB (Prometheus, InfluxDB) | Time buckets, downsampling, retention |

## Interview angle

**Justification ka template (2–3 sentences):** "[Data] ka main access pattern [X] hai, scale [Y] hai, aur consistency requirement [Z] hai. Isliye [DB], with [key / schema choice]. Trade-off: [kya chhoda], jise hum [kaise handle karenge]."

Examples:

- "Messages ka pattern 'conversation ke latest messages' hai, writes arabon per day hain, aur cross-conversation transactions nahi chahiye. Isliye Cassandra, partition key `(conversation_id, month_bucket)`, clustering key `message_id DESC`. Trade-off: ad-hoc queries nahi hongi; search ke liye Elasticsearch CDC se."
- "Bookings ka invariant hai ki ek seat ek hi baar bike, aur payments ke saath atomic update chahiye. Scale ek city-sharded Postgres mein fit hai. Isliye Postgres, `UNIQUE (show_id, seat_no)` ke saath. Trade-off: global scale pe city/region se shard karna padega."

**Common follow-ups aur unke jawab ka direction:**

| Follow-up | Direction |
|---|---|
| "Postgres kyun nahi?" (jab tumne NoSQL chuna) | Number se jawab: writes/sec, data size, ya access pattern jo ek primary pe nahi chalega |
| "Cassandra kyun nahi?" (jab tumne Postgres chuna) | Transactions / invariants / ad-hoc queries chahiye, aur scale abhi ek primary + replicas mein fit hai |
| "Naya query aaya, ab?" | Relational: index. NoSQL: naya table/GSI + backfill, ya search engine |
| "Search kaise sync rahega?" | CDC / outbox, eventual consistency, rebuild possible |
| "Hot partition aaya toh?" | Better partition key, write sharding (key + suffix), cache in front |
| "Do stores mein atomically likhna hai" | Dual write mat karo: ek source of truth + CDC / outbox, ya Saga ([hld-16](#/topic/hld-16)) |
| "Data kitna hoga?" | Estimation ([hld-07](#/topic/hld-07)): rows × size × replication × years |

::: interview
Sabse strong signal: **"Main ek hi database se shuru karunga aur specialised store tab jodunga jab specific bottleneck dikhe."** Har box ke liye alag fancy database banana (Mongo yahan, Neo4j wahan, Cassandra kahin aur) junior design lagta hai, kyunki tumne har store ki ops aur sync ki keemat nahi gini.
:::

::: interview
Interviewer "SQL ya NoSQL?" pooche toh ek sentence mein reframe karo: "Ye access patterns pe depend karta hai. Main pehle reads aur writes list karta hoon." Phir upar wala template. Kabhi bhi "NoSQL scale karta hai, SQL nahi" mat bolna.
:::

## Quick recap

- "SQL vs NoSQL" ki jagah poochho: data ka shape, access patterns, scale, consistency, ops.
- Relational: schema-on-write, joins se koi bhi future query, ACID, constraints invariants guard karte hain, mature tooling. Thakta hai bahut high writes, scale-out aur bade fan-out pe, aur ye limits kaafi bade scale pe aati hain.
- NoSQL families: key-value (Redis, DynamoDB), document (MongoDB, JSONB), wide-column (Cassandra, ScyllaDB, HBase, Bigtable), graph (Neo4j, Neptune). Plus search, time-series, vector, object storage, columnar warehouses.
- Wide-column ≠ columnar analytics.
- Modeling: relational entities-first + normalize; NoSQL query-first + denormalize, har access pattern ke liye ek table, writes mehenge.
- Transactions: NoSQL mein bhi hain (Mongo multi-doc, DynamoDB TransactWriteItems, Cassandra LWT), par limited aur mehenge. Invariants across entities = relational / distributed SQL.
- Scaling: relational = vertical → replicas → cache → sharding (Vitess, Citus); Cassandra/DynamoDB = partitioning built-in, hot partitions se bacho. Distributed SQL = SQL + scale, consensus latency ki keemat pe.
- Polyglot persistence: ek source of truth, baaki CDC / outbox se derived; dual writes nahi.
- Default Postgres; doosra store tab jab specific need number ke saath dikhe.

::: card
@q SQL vs NoSQL choose karte waqt kaunse sawaal poochoge?
@a "SQL ya NoSQL" galat framing hai. Paanch sawaal: (1) data ka shape (relations, nested documents, graph), (2) access patterns (key lookup, range scan, ad-hoc queries, traversals), (3) scale (writes/sec, storage, growth), (4) consistency requirement (paisa vs likes count), (5) team aur ops (managed vs self-hosted). Default Postgres, aur doosra store tab jab koi specific need number ke saath dikhe.
:::

::: card
@q Relational databases ke main strengths kya hain design ki nazar se?
@a Schema-on-write (DB data ka shape enforce karta hai), normalization (har fact ek jagah), joins (future ki koi bhi query chal jaayegi), ACID transactions, constraints (UNIQUE, FK, CHECK jo invariants guard karte hain, jaise double booking), aur mature tooling (SQL, ORMs, migrations, PITR, EXPLAIN, managed services). Aaj Postgres JSONB, full-text, partitioning aur pgvector jaise extensions bhi deta hai.
:::

::: card
@q Relational database kahan strain karta hai?
@a (1) Bahut high write throughput, kyunki ek primary saare writes leta hai. (2) Horizontal scale-out: sharding bolt-on hai, cross-shard joins aur transactions mushkil. (3) Bahut flexible ya badalta schema aur badi tables pe migrations. (4) Bahut bade fan-out reads (feed jaisa) high QPS pe. Ye limits bade scale pe aati hain; ek tuned Postgres + replicas zyada tar systems ke liye kaafi hai.
:::

::: card
@q NoSQL ki chaar main families aur unke use cases batao.
@a Key-value (Redis, DynamoDB): key se O(1) lookup; cache, sessions, counters, leaderboards. Document (MongoDB, Couchbase, Postgres JSONB): nested JSON, field indexes; catalog, profiles, CMS. Wide-column (Cassandra, ScyllaDB, HBase, Bigtable): partition key + sorted clustering key, huge writes; chat messages, IoT, feeds, time-series events. Graph (Neo4j, Neptune): nodes + edges, multi-hop traversals; fraud rings, recommendations, knowledge graphs.
:::

::: card
@q Wide-column store aur columnar database mein kya fark hai?
@a Wide-column (Cassandra, HBase, Bigtable) OLTP ke liye hai: data partition key se nodes pe bantta hai aur partition ke andar clustering key se sorted rows hoti hain; live app ke key-based reads/writes. Columnar (ClickHouse, BigQuery, Redshift, Snowflake) OLAP ke liye hai: har column alag compress karke store hota hai taaki arabon rows pe SUM/GROUP BY tez chale. Naam milta-julta hai, kaam bilkul alag.
:::

::: card
@q Document store mein embed karein ya reference? Rule kya hai?
@a Embed jab data hamesha saath padha jaata hai, bounded hai (order ke items), aur parent ke saath hi badalta hai. Reference jab unbounded hai (viral post ke lakhon comments), alag se bhi padha jaata hai, ya kai documents share karte hain (product details). MongoDB mein document ki 16 MB limit hai, aur bade documents har update pe mehenge hote hain. Ek document ka update atomic hai, toh sahi embedding transactions ki zarurat kam karta hai.
:::

::: card
@q Cassandra mein partition key aur clustering key kya karte hain?
@a Partition key hash hoke decide karti hai ki data kis node pe jaayega; ek partition ka saara data ek jagah. Clustering key partition ke andar rows ka sort order decide karti hai, toh range reads ("latest 50 messages") ek sorted slice hain. Query mein partition key dena zaroori hai, warna full scan (`ALLOW FILTERING`). Mental model: `Map<PartitionKey, SortedMap<ClusteringKey, Row>>`.
:::

::: card
@q Query-first data modeling kya hai, aur iska write cost kya hai?
@a NoSQL (Cassandra, DynamoDB) mein pehle access patterns list karte hain, phir har pattern ke liye ek table ya index banate hain, aur jo data saath padha jaata hai wo saath (denormalized) store hota hai. Reads ek partition se cheap ho jaate hain, par har write ko saari copies update karni padti hain (chat mein message + har member ka inbox row). Naya access pattern = naya table + backfill. Relational mein ulta: entities model karo, queries baad mein.
:::

::: card
@q Chat messages ke liye Cassandra table kaise design karoge? Bade group ka kya?
@a `PRIMARY KEY ((conversation_id), message_id)` with `CLUSTERING ORDER BY (message_id DESC)`, `message_id` timeuuid. Latest messages ek partition ka sorted slice hai, pagination `message_id < cursor` se. Bade, purane groups mein partition unbounded ho jaata hai, toh time bucket partition key mein jodo: `((conversation_id, month), message_id)`. Inbox ke liye alag `conversations_by_user` table (denormalized).
:::

::: card
@q DynamoDB mein partition key, sort key aur GSI kya hain?
@a Partition key (PK) hash hoke item ki physical partition decide karti hai; sort key (SK) us partition ke andar items ko sorted rakhti hai, jisse `begins_with` aur range queries chalti hain. GSI ek alternate PK/SK wala index hai jo DynamoDB khud maintain karta hai, doosre access patterns ke liye, aur ye sirf eventually consistent hota hai. Single-table design mein kai entity types ek table mein rakhte hain taaki related items ek Query mein aayein.
:::

::: card
@q ACID aur BASE mein kya fark hai, aur kya ye fark aaj bhi saaf hai?
@a ACID: atomicity, consistency, isolation, durability (classic relational). BASE: basically available, soft state, eventually consistent (classic NoSQL). Aaj dono taraf knobs hain: Cassandra per-query consistency (ONE, QUORUM, ALL), DynamoDB strongly consistent reads, MongoDB write/read concern; aur relational bhi async replica se padhne pe eventually consistent ho jaata hai. Fark ab "defaults aur cost" ka hai, black and white nahi.
:::

::: card
@q Kya NoSQL databases transactions support karte hain?
@a Haan, limited form mein. MongoDB: ek document atomic, multi-document ACID transactions 4.0 (replica set) / 4.2 (sharded) se, par mehenge. DynamoDB: single item conditional writes, aur TransactWriteItems limited items (~100) ke saath, double cost. Cassandra: single partition atomic, LWT (`IF NOT EXISTS`) Paxos pe, slow. Redis: MULTI/EXEC aur Lua, bina rollback. Kai entities pe invariant ho toh relational ya distributed SQL natural hai.
:::

::: card
@q "Ek seat ek hi baar book ho" alag databases mein kaise guarantee karoge?
@a Check aur write ek atomic step mein, DB ke andar. Postgres: `PRIMARY KEY / UNIQUE (show_id, seat_no)`, doosra insert duplicate key error deta hai → 409. Cassandra: `INSERT ... IF NOT EXISTS` (LWT). DynamoDB: conditional put with `attribute_not_exists(showSeat)`. App mein "pehle read, phir write" do steps mein karna race condition hai.
:::

::: card
@q Hot partition kya hai aur kaise handle karoge?
@a Ek partition key pe disproportionate traffic (celebrity profile, viral match), jabki baaki partitions khaali baithe hain. Har partition ki throughput limit hoti hai (DynamoDB mein roughly 3,000 read / 1,000 write units per second per partition), toh wo node bottleneck ban jaata hai. Fix: high-cardinality, evenly distributed partition key; write sharding (key ke saath random suffix, reads pe scatter-gather); hot reads ke liye cache in front.
:::

::: card
@q NewSQL / distributed SQL kya promise karta hai aur keemat kya hai?
@a SQL + ACID + horizontal scale: data key ranges mein toot ke Raft/Paxos replicated groups mein rehta hai, automatic sharding, rebalancing aur failover, aur distributed transactions. Products: Spanner (TrueTime), CockroachDB, YugabyteDB, TiDB, Aurora DSQL. Keemat: har write pe quorum latency (cross-region mein bahut zyada), hot rows pe contention aur retries, "Postgres-compatible" ≠ poora Postgres, aur cost/ops. Tab lo jab strong consistency + scale dono chahiye.
:::

::: card
@q "SQL doesn't scale" myth ko kaise counter karoge?
@a Instagram (sharded Postgres), Facebook (sharded MySQL, TAO cache ke saath), YouTube (Vitess), Shopify, GitHub ka core data relational hai. Scale architecture se aata hai: vertical, read replicas, caching, partitioning, sharding. Sahi statement: relational ko horizontally scale karna zyada manual kaam hai (shard key, routing, cross-shard queries), aur Vitess/Citus jaise tools usse aasaan karte hain.
:::

::: card
@q "NoSQL is schemaless" galat kyun hai?
@a Schema hamesha hota hai; sawaal hai kaun enforce karta hai. NoSQL mein schema-on-read: schema application code mein rehta hai, aur jab alag versions ke documents mix hote hain (`phone` vs `phoneNumber`), har reader ko sab handle karna padta hai. Isliye MongoDB ka JSON Schema validation, versioned documents aur migrations ka discipline chahiye. Relational schema-on-write hai: DB khud galat shape reject karta hai.
:::

::: card
@q Polyglot persistence kya hai aur iski hidden cost kya hai?
@a Har kaam ke liye best store: Postgres source of truth, Elasticsearch search, Redis cache, ClickHouse analytics, S3 files. Cost: har store ka ops (backups, upgrades, monitoring, on-call), stores ke beech eventual consistency, aur dual-write problem. Fix: app sirf source of truth mein likhe, baaki stores CDC (Debezium) ya outbox ke through Kafka se update hon. Har data item ka ek hi source of truth; baaki rebuildable derived views.
:::

::: card
@q URL shortener, chat, payments aur leaderboard ke liye kaunsa database?
@a URL shortener: key-value (DynamoDB/Cassandra) ya Postgres + Redis cache, kyunki pure key lookup aur read-heavy. Chat messages: Cassandra/ScyllaDB, partition = conversation (+ time bucket), write-heavy. Payments/ledger: Postgres ya distributed SQL, kyunki ACID aur constraints. Leaderboard: Redis sorted set (`ZADD`, `ZRANGE ... REV`), durable copy DB mein.
:::

::: card
@q Interview mein database choice ko 2–3 sentences mein kaise justify karoge?
@a Template: "Main access pattern X hai, scale Y hai, consistency requirement Z hai. Isliye DB, is key/schema ke saath. Trade-off ye hai, jise aise handle karenge." Example: "Messages ka pattern conversation ke latest messages hai, writes arabon per day, cross-conversation transactions nahi. Isliye Cassandra, `(conversation_id, month)` partition key. Ad-hoc search ke liye Elasticsearch CDC se."
:::

::: quiz
@q Product catalog mein har category ke attributes alag hain (laptop ki RAM, saree ka fabric), par orders aur payments ke saath transactions bhi chahiye. Sabse balanced pehla choice kya hai?
@options
- Har category ki alag table
- PostgreSQL, core fields columns mein aur flexible attributes JSONB column mein (GIN index ke saath)
- Cassandra, kyunki schema flexible hai
- Redis hashes
@answer 2
@explain JSONB flexible attributes deta hai aur GIN index se un pe query hoti hai, jabki transactions, joins aur constraints Postgres mein bache rehte hain. Cassandra mein transactions aur ad-hoc queries nahi milenge, aur Redis primary catalog store ke liye sahi nahi.
:::

::: quiz
@q Cassandra table `PRIMARY KEY ((device_id, day), ts)` hai. Kaunsi query efficiently chalegi?
@options
- `WHERE temp_c > 45`
- `WHERE ts > '2026-12-10 09:00:00'`
- `WHERE device_id = 'pune-17' AND day = '2026-12-10' AND ts > '2026-12-10 09:00:00'`
- `WHERE device_id = 'pune-17'`
@answer 3
@explain Partition key ke **dono** columns dene padte hain (device_id aur day), tabhi Cassandra ek partition pe jaata hai, aur clustering key `ts` pe range slice sorted data pe chalti hai. Baaki options mein poori partition key nahi hai, toh full scan (`ALLOW FILTERING`) chahiye.
:::

::: quiz
@q "Wide-column database" ke baare mein kaunsa statement sahi hai?
@options
- Ye ClickHouse aur BigQuery jaisa columnar analytics engine hai
- Cassandra aur HBase jaise OLTP stores hain jo partition key se data baant ke partition ke andar rows sorted rakhte hain
- Ye har column ko alag file mein store karke aggregations fast karta hai
- Ye sirf graph data ke liye hai
@answer 2
@explain Wide-column (Cassandra, HBase, Bigtable) live app traffic ke liye hai: partition + sorted clustering key. Columnar warehouses (ClickHouse, BigQuery, Redshift) analytics ke liye hain. Naam ka confusion interview mein common trap hai.
:::

::: quiz
@q Chat app ke Cassandra design mein ek naya requirement aaya: "kisi bhi conversation mein keyword se messages search karo." Sabse sahi approach?
@options
- Messages table pe `ALLOW FILTERING` ke saath `LIKE` query
- Har keyword ke liye Cassandra mein naya table
- Messages ko CDC / stream ke through Elasticsearch jaise search engine mein index karo
- Messages ko Redis mein copy karo
@answer 3
@explain Full-text search inverted index ka kaam hai. Cassandra partition key ke bina scan karega, aur har keyword ke liye table practical nahi. Search engine ko primary store se CDC ya event stream ke through sync karo, thode lag ke saath.
:::

::: quiz
@q MongoDB mein ek order ke saath uske 3–5 line items hamesha padhe jaate hain aur order ke saath hi badalte hain. Inhe kaise model karoge?
@options
- Order document ke andar embed karo
- Har item ka alag collection, order mein sirf ids
- Ek alag database mein
- Har item ko ek alag order bana do
@answer 1
@explain Bounded, saath padha jaane wala, parent ke saath badalne wala data embed karo: ek read mein poora order, aur ek document ka update atomic hai. Reference tab jab data unbounded ho ya kai documents share karein.
:::

::: quiz
@q DynamoDB ke baare mein kaunsa statement sahi hai?
@options
- GSI se strongly consistent reads milte hain
- DynamoDB mein transactions bilkul nahi hote
- Base table pe strongly consistent read ka option hai (double read cost), GSIs sirf eventually consistent hain
- Partition key low-cardinality honi chahiye taaki data ek jagah rahe
@answer 3
@explain Default reads eventually consistent hain, base table pe strongly consistent read possible hai. GSIs hamesha eventually consistent. TransactWriteItems limited items ke saath transactions deta hai. Partition key high-cardinality honi chahiye, warna hot partitions.
:::

::: quiz
@q Ek service order Postgres mein likhti hai aur turant Elasticsearch mein bhi index karti hai. Kabhi kabhi search mein order missing milta hai. Root cause aur fix?
@options
- Elasticsearch slow hai; bada cluster lo
- Dual-write problem: dono writes ke beech failure; sirf Postgres mein likho aur Elasticsearch ko CDC / outbox se update karo
- Postgres ka isolation level badhao
- Elasticsearch ko source of truth bana do
@answer 2
@explain App se do stores mein likhna atomic nahi hai; beech mein crash ya error se dono alag ho jaate hain. Ek source of truth (Postgres) mein likho, aur derived stores CDC (Debezium) ya outbox pattern se update karo. Elasticsearch ko kabhi bhi Postgres se rebuild kar sakte ho.
:::

::: quiz
@q Distributed SQL (CockroachDB, Spanner) ka sabse bada trade-off kya hai?
@options
- SQL support nahi hota
- Transactions nahi hote
- Har write ko replicas ke quorum ka wait karna padta hai, toh latency zyada (khaas kar cross-region), aur hot rows pe contention/retries
- Data ek hi machine pe rehta hai
@answer 3
@explain Distributed SQL consensus (Raft/Paxos) se strong consistency aur scale deta hai, par har write ko majority ka ACK chahiye. Region ke paar quorum ho toh latency bahut badh jaati hai, aur ek hi hot row pe kai transactions retries laate hain.
:::

::: quiz
@q Ek startup ke paas 5 crore orders hain, ~300 writes/sec, aur bahut saari reporting queries. Engineer bolta hai "data bada hai, NoSQL pe chalo." Sahi response?
@options
- Haan, 5 crore rows ke baad relational kaam nahi karta
- Nahi, ye scale ek indexed Postgres (replicas ke saath) aaram se sambhalta hai, aur reporting ke liye joins/SQL chahiye; analytics bahut badhe toh warehouse jodo
- MongoDB lo kyunki wo fast hai
- Redis mein sab daal do
@answer 2
@explain 5 crore rows aur 300 writes/sec relational ke liye moderate hai. Reporting ko flexible SQL chahiye, jo NoSQL mein mushkil hai. "Big data" ka sahi ghar analytics warehouse hai, OLTP NoSQL nahi.
:::

::: quiz
@q Leaderboard: lakhon players, score har game ke baad update, "top 10" aur "mera rank" turant chahiye. Sabse natural fit?
@options
- Postgres mein `ORDER BY score DESC` har request pe
- Redis sorted set (`ZADD`, `ZRANGE ... REV`, `ZREVRANK`), durable copy DB mein
- Neo4j
- S3
@answer 2
@explain Sorted set mein score update aur rank dono O(log n) hain, sub-millisecond. Postgres har request pe sort karega (index ke saath bhi "mera rank" mehenga hai). Redis loss se bachne ke liye scores ka durable copy primary DB mein rakho.
:::
