# Replication

Tumhara Postgres primary ek machine pe chal raha hai. Machine ka disk gaya, ya AZ mein power cut hua, ya reads itne badh gaye ki CPU 95% pe atak gaya. Teeno ka pehla jawab ek hi hai: **data ki copies doosri machines pe rakho**. Isi ko replication kehte hain. Sunne mein simple hai ("data copy kar do"), lekin asli mushkil copy karne mein nahi, copies ko **sync mein rakhne** mein hai: kab copy hogi, kitni der lagegi, aur jab primary mar jaaye toh kaunsi copy "sach" maani jaayegi. [hld-04](#/topic/hld-04) mein humne "read replicas" ka box diagram mein laga diya tha. Is chapter mein us box ke andar jhaankenge: single-leader, multi-leader aur leaderless replication, replication lag ki wajah se users ko dikhne wale ajeeb bugs, failover, split brain, aur interview mein kya bolna hai.

## Replication kyun?

Chaar alag wajah hain, aur design mein kaunsi wajah hai woh batana zaroori hai, kyunki har ek alag setup maangti hai:

| Goal | Matlab | Typical setup |
|---|---|---|
| **High availability** | Primary gira toh doosri copy turant kaam sambhale | Same region, doosre AZ mein standby + automatic failover |
| **Read scaling** | Reads ko kai machines mein baanto | Ek primary + kai read replicas |
| **Low latency (geo)** | User ke paas wali copy se padho | Har region mein replica (ya multi-leader) |
| **Durability** | Disk ya machine kharab hone pe data na jaaye | Kam se kam ek copy doosri machine / AZ pe, sync ya semi-sync |

Interview mein "replicas lagaunga" bolo toh ek line mein batao **kyun**: "Read:write 50:1 hai, toh 3 read replicas reads ke liye, aur ek sync standby doosre AZ mein failover ke liye."

### Replication backup nahi hai

Ye ek line yaad rakho: **replication tumhari galtiyon ko bhi copy karta hai**. Kisi ne production pe galti se `DROP TABLE orders` ya bina WHERE ka `DELETE` chala diya, toh woh command milliseconds mein saare replicas pe bhi chal jaayegi. Replicas hardware failure se bachate hain, insaani galti, bug ya ransomware se nahi.

Iske liye alag cheezein chahiye:

- **Backups + point-in-time recovery (PITR)**: roz ka base backup + continuous WAL/binlog archive (S3 jaisi jagah), taaki "kal 3:41 PM ki state" pe wapas ja sako.
- **Delayed replica**: ek replica jaan-boojh ke 1 ghanta peeche chalta hai (Postgres mein `recovery_min_apply_delay`, MySQL mein `SOURCE_DELAY`). Galti pakdi gayi toh us replica pe apply rok ke data nikaal lo.

::: warn
"Humare paas 3 replicas hain, backup ki zaroorat nahi" production ki sabse mehengi galatfehmiyon mein se ek hai. Replication availability deta hai, backup recovery deta hai. Dono chahiye.
:::

## Single-leader replication (primary / replica)

Sabse common model, aur Postgres, MySQL, SQL Server, MongoDB replica sets, Redis, sab by default yahi karte hain.

- Ek node **leader** (primary / master) hai. **Saari writes sirf isi pe** jaati hain.
- Baaki nodes **followers** (replicas / standbys / secondaries) hain. Leader har change ek **replication log** mein likhta hai aur followers usse same order mein apply karte hain.
- Reads leader se bhi ho sakti hain aur followers se bhi.

```mermaid
flowchart LR
    App[App servers] -->|writes| L[(Leader)]
    App -->|reads| F1[(Follower 1)]
    App -->|reads| F2[(Follower 2)]
    L -->|"replication log"| F1
    L -->|"replication log"| F2
```

Kyunki writes ek hi jagah hoti hain, **write conflicts hote hi nahi**: do log same row update karein toh leader ke andar normal locking/MVCC unhe order kar deti hai. Yahi is model ki sabse badi khoobi hai. Kami: writes ek machine tak simit (write scaling ke liye sharding chahiye, [hld-11](#/topic/hld-11)), aur leader gira toh failover ka jhanjhat.

### Sync vs async vs semi-sync

Client ne `COMMIT` bheja. Leader client ko "done" kab bole?

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant F as Follower
    C->>L: COMMIT
    L->>L: WAL mein likha (local durable)
    L->>F: log record bheja
    Note over L: Async - yahin client ko OK
    F-->>L: ACK (receive ya apply)
    Note over L: Sync / semi-sync - ACK ke baad OK
    L-->>C: OK
```

| Mode | Leader kab OK bolta hai | Leader crash pe data loss? | Write latency | Follower down / slow ho toh |
|---|---|---|---|---|
| **Asynchronous** | Apne disk pe likhte hi | Haan, jo follower tak nahi pahuncha woh gaya | Sabse kam | Koi asar nahi |
| **Synchronous** | Follower ke ACK ke baad | Nahi (ACK wale follower pe data hai) | + ek network round trip (aur follower ka fsync) | Writes ruk jaati hain (block) |
| **Semi-synchronous** | Kam se kam ek follower ne log **receive** kar liya | Practically nahi | + ek round trip | Timeout ke baad async pe gir jaata hai (config ke hisaab se) |

Real systems mein ye kaise dikhta hai:

- **PostgreSQL**: default async streaming replication. Sync ke liye `synchronous_standby_names` mein standbys ke naam do, jaise `'FIRST 1 (s1, s2)'` (priority order mein pehla jo zinda ho) ya `'ANY 1 (s1, s2, s3)'` (koi bhi ek, quorum style). Phir `synchronous_commit` decide karta hai ki "ACK" ka matlab kya hai: `remote_write` (standby ne OS ko de diya), `on` (standby ne disk pe flush kiya), `remote_apply` (standby ne apply bhi kar diya, toh wahan se padhne wale ko turant dikhega). `local` / `off` per-transaction bhi set ho sakte hain, jaise analytics inserts ke liye latency bachane ko.
- **MySQL**: default async binlog replication. **Semi-sync** plugin mein source kam se kam ek replica ke ACK ka wait karta hai ki event uske relay log mein pahunch gaya (apply nahi). `AFTER_SYNC` mode (default, "lossless") mein ACK commit dikhne se pehle aata hai. ACK timeout (`rpl_semi_sync_source_timeout`, default 10 s) cross hua toh source chupchaap async pe aa jaata hai, aur tumhari "no data loss" guarantee us waqt nahi rehti. **Group Replication / InnoDB Cluster** consensus pe chalta hai, woh alag duniya hai ([hld-15](#/topic/hld-15)).

Fully sync har follower ke saath koi nahi chalata: ek bhi follower slow ya down hua toh poori write path ruk jaati hai. Practical pattern: **ek sync (ya semi-sync) standby doosre AZ mein, baaki replicas async**. Isse ek extra durable copy guaranteed hai, aur read replicas latency nahi badhaate.

::: interview
"Sync ya async?" pe seedha trade-off bolo: "Async mein write latency kam aur follower ki problems leader ko nahi chhooti, lekin leader crash pe last kuch seconds ki committed writes ja sakti hain. Sync mein zero data loss, par har write pe ek cross-AZ round trip (~1–2 ms) aur follower down ho toh writes block. Isliye ek semi-sync standby durability ke liye, baaki async replicas reads ke liye."
:::

## Replication lag: users ko dikhne wale bugs

Async replication mein follower hamesha thoda **peeche** rehta hai. Normal din pe ye lag milliseconds ka hota hai. Lekin bada batch update, follower pe heavy query, network hiccup, ya follower ka chhota hardware, aur lag seconds ya minutes ka ho sakta hai. Leader pe likhna band karo toh followers aakhirkaar catch up kar lenge: isi ko **eventual consistency** kehte hain. "Aakhirkaar" kitna lamba hai, iski koi guarantee nahi.

Lag theory mein chhota lagta hai, lekin users ko teen bahut real bugs dikhte hain. Teeno ke naam interview mein bolna strong signal hai.

### 1. Read-your-writes (read-after-write consistency)

Story: Priya ne profile photo badli, "Save" dabaya. Write leader pe gayi. Page reload hua, read ek follower pe gaya jo abhi 2 second peeche hai. Purani photo dikhi. Priya ko laga save hi nahi hua, aur usne teen baar aur upload kiya.

```mermaid
sequenceDiagram
    participant U as User
    participant L as Leader
    participant F as Follower (lagging)
    U->>L: UPDATE photo = new
    L-->>U: OK
    L--)F: replication (2 s late)
    U->>F: GET profile
    F-->>U: photo = old (stale!)
```

Guarantee chahiye: **user ko hamesha apni khud ki likhi cheez dikhe** (doosron ki updates thodi der se dikhein toh chalega). Fixes:

- **Jo user khud edit kar sakta hai, woh leader se padho.** Apna profile leader se, doosron ke profiles followers se. Simple aur common.
- **Write ke baad thodi der leader se.** User ne pichle ~10–60 seconds mein kuch likha hai toh uski saari reads leader pe (timestamp session/cookie mein rakho). Window lag ke p99 se bada rakho.
- **Position-based wait.** Write ke baad leader ki log position yaad rakho (Postgres LSN `pg_current_wal_lsn()`, MySQL GTID). Read follower pe bhejo, lekin pehle check karo ki follower us position tak pahuncha ya nahi (Postgres replica pe `pg_last_wal_replay_lsn()`, MySQL mein `WAIT_FOR_EXECUTED_GTID_SET()`). Nahi pahuncha toh wait karo ya leader pe bhejo.
- **Multiple devices** ka twist: Priya ne phone se likha, laptop se padha. Ab "recent write" ki info server side (ya user id ke saath) rakhni padegi, sirf ek device ki cookie mein nahi.

### 2. Monotonic reads

Story: Rahul ne ek post pe naya comment dekha. Refresh kiya, comment **gayab**. Phir refresh kiya, wapas aa gaya. Hua ye ki pehli read ek up-to-date follower pe gayi, doosri ek lagging follower pe. User ko lagta hai time ulta chal raha hai.

Guarantee: ek baar naya data dekh liya toh **usse purana kabhi na dikhe**. Fix: **har user ko ek hi follower se padhao** (user id ke hash se replica choose karo, sticky). Woh follower mara toh doosre pe jaana padega, lekin normal din pe problem khatam. Position-based tareeka bhi chalta hai: client "maine LSN X tak dekh liya hai" token rakhe, aur sirf usse aage wale replica se padhe.

### 3. Consistent prefix reads

Story: Chat mein Amit ne poocha "Kal meeting kitne baje?" aur Sneha ne jawab diya "11 baje". Teesra user dekhta hai: pehle "11 baje", phir sawaal. Causally related writes ulte order mein dikhe.

Ye single-leader single-database mein kam hota hai (log ek order mein apply hota hai), lekin **sharded / partitioned** data mein common hai: sawaal ek partition pe, jawab doosre pe, aur dono partitions ke followers alag speed se chal rahe hain. Guarantee: agar writes kisi order mein hui hain, toh padhne wala unhe usi order mein dekhe. Fixes: causally related data ko **same partition** pe rakho (poori conversation ek partition, `conversation_id` se), ya har message ke saath sequence number / causal token aur client side pe order + gap detection ([hld-03](#/topic/hld-03) wala seq number trick).

| Anomaly | User ko kya dikha | Fix |
|---|---|---|
| Read-your-writes toota | Apni edit gayab | Apna data leader se; write ke baad X seconds leader; LSN/GTID wait |
| Monotonic reads toota | Data aaya, gaya, phir aaya | Sticky replica per user; client-side "last seen position" |
| Consistent prefix toota | Jawab sawaal se pehle | Related data ek partition mein; sequence numbers / causal tokens |

Ye teeno consistency models ka formal naam aur bada picture (linearizability, causal consistency) [hld-14](#/topic/hld-14) mein.

::: tip
Lag ko design mein **numbers ke saath** bolo: "Async replicas ka lag normally 100 ms se kam hai, p99 ~1 s. Feed aur search ke liye chalega. Checkout, balance aur 'mera order' page leader se padhenge." Saath mein lag ka alert: Postgres `pg_stat_replication` (`write_lag`, `flush_lag`, `replay_lag`), MySQL `SHOW REPLICA STATUS` ka `Seconds_Behind_Source`.
:::

## Replication log asal mein kya bhejta hai?

Leader followers ko "changes" bhejta hai, lekin change ko represent karne ke teen tareeke hain, aur har ek ke alag side effects hain.

### Statement-based

Leader jo SQL chalata hai wahi text followers ko bhej do: `UPDATE accounts SET balance = balance - 500 WHERE id = 7`. Chhota aur readable. Lekin **non-deterministic** statements tod dete hain:

- `NOW()`, `RAND()`, `UUID()`: follower pe alag value aayegi.
- `UPDATE ... LIMIT 10` bina ORDER BY: follower pe alag 10 rows update ho sakti hain.
- Auto-increment, triggers, stored procedures jinke side effects order pe depend karte hain.

Isliye MySQL ka purana `STATEMENT` binlog format ab rarely use hota hai; **`ROW` format default hai**.

### Physical (WAL shipping)

Storage engine ka apna write-ahead log ([hld-09](#/topic/hld-09)) seedha bhej do: "page 4211 ke offset 96 pe ye bytes likho". **PostgreSQL streaming replication** yahi hai.

- Follower leader ki byte-for-byte copy hai. Simple, fast, sab kuch replicate hota hai (indexes, sequences, schema changes).
- Lekin bahut **low-level**: leader aur follower ka major version aur architecture same hona chahiye. Isliye zero-downtime major version upgrade sirf physical replication se nahi hota.
- Follower sirf poori database copy kar sakta hai, chuni hui tables nahi.

### Logical / row-based

Har row ka change ek logical record mein: "table `orders` mein row insert hui: (id=9876, status='PLACED', ...)", "row id=42 ka `status` 'SHIPPED' hua", "row id=7 delete hui". **MySQL binlog `ROW` format** aur **PostgreSQL logical replication** (publications / subscriptions, Postgres 10 se) yahi karte hain.

- Storage format se independent: alag major versions ke beech replicate kar sakte ho (upgrade ka common tareeka), sirf kuch tables, ya alag schema wale target pe.
- Bahar ke systems isse padh sakte hain. Yahi **CDC (Change Data Capture)** ka base hai.

### CDC: database se doosre systems tak replication

Debezium jaise tools MySQL ka binlog ya Postgres ka logical decoding stream padhte hain aur har row change ek **Kafka** event bana dete hain. Downstream: search index (Elasticsearch) update karo, cache invalidate karo, data warehouse mein load karo, doosri service ko batao.

```mermaid
flowchart LR
    App[Order service] --> DB[(Postgres)]
    DB -->|"WAL / logical decoding"| DBZ[Debezium]
    DBZ --> K[Kafka topic orders.changes]
    K --> ES[Search index]
    K --> CA[Cache invalidator]
    K --> WH[Data warehouse]
```

Fayda: app ko "DB mein bhi likho aur Kafka mein bhi" (dual write) nahi karna padta, jo partial failure pe dono ko out of sync kar deta hai. CDC aur **outbox pattern** ki poori kahani [hld-19](#/topic/hld-19) mein.

| Method | Example | Pros | Cons |
|---|---|---|---|
| Statement-based | Purana MySQL `STATEMENT` | Chhota log | Non-deterministic functions tootte hain |
| Physical / WAL | Postgres streaming replication | Exact copy, fast, sab replicate | Same version/arch; poori DB hi |
| Logical / row | MySQL `ROW` binlog, Postgres logical replication | Version-independent, selective, CDC possible | Zyada log volume; DDL handling DB pe depend |

## Naya follower kaise judta hai

Ek naya replica add karna hai, aur leader pe writes chal rahi hain. Sirf files copy karna kaam nahi karega, kyunki copy ke beech data badal raha hai. Standard tareeka:

1. Leader ka **consistent snapshot** lo, aur yaad rakho snapshot log ki kis **position** pe tha (Postgres LSN, MySQL GTID set / binlog position). Postgres mein `pg_basebackup` yahi karta hai.
2. Snapshot naye node pe restore karo.
3. Follower leader se kehta hai: "mujhe position X ke baad ke saare changes do." Woh backlog apply karta hai.
4. Jab woh catch up kar le, normal follower ban gaya.

Leader ko utna log sambhal ke rakhna padta hai jitna follower ko chahiye. Postgres mein **replication slot** yahi guarantee deta hai, lekin ek dead slot WAL ko rokta rehta hai aur leader ka disk bhar sakta hai. Production mein "inactive replication slot" ka alert zaroor rakho.

## Failover: leader mar gaya, ab kya?

Follower ka marna aasaan hai: wapas aaye toh apni last position se catch up kar lo. **Leader** ka marna asli problem hai. Failover ke teen steps:

1. **Detect karo ki leader sach mein mara hai.** Distributed system mein "mara hua" aur "bahut slow" mein farak karna mushkil hai. Usually heartbeats aur timeout: 10–30 seconds tak jawab nahi toh dead maano.
2. **Naya leader chuno.** Sabse up-to-date follower (jiske paas sabse zyada log hai) best candidate hai, taaki data loss kam ho. Ye election ya ek controller ka faisla ho sakta hai.
3. **System ko naye leader pe point karo.** Clients ki writes naye leader pe jaayein (DNS / virtual IP / proxy update), baaki followers naye leader se replicate karein, aur purana leader wapas aaye toh woh **follower** bane, leader nahi.

### Timeout ka trade-off

| Timeout | Fayda | Nuksaan |
|---|---|---|
| Chhota (5 s) | Jaldi recovery | Network glitch ya GC pause pe bhi failover. Bekaar failovers khud outage aur data loss laate hain |
| Bada (60 s) | False alarms kam | Asli failure mein ek minute tak writes band |

Load spike ke waqt leader slow hota hai, timeout trigger hota hai, failover hota hai, naya leader bhi same load se slow, phir failover... Isliye bahut aggressive timeout khatarnaak hai.

### Async failover mein data loss

Async replication mein naye leader ke paas purane leader ki **aakhri kuch committed writes nahi hoti**. Client ko "OK" mil chuka tha, lekin woh writes ab exist nahi karti. Aur bura: purana leader wapas aaya toh uske paas woh writes hain jo naye leader ke paas nahi. Usually unhe **discard** kiya jaata hai.

Isse ek doosra bug paida hota hai: auto-increment ids. Purane leader ne id 1001–1005 de diye the (replicate nahi hue), naya leader bhi 1001 se dega. Agar woh ids kisi aur system (Redis cache, Kafka event, doosri service) tak pahunch chuke the, toh ab ek hi id do alag rows ki hai: galat user ko galat data.

Real story: **GitHub, October 2018**. East Coast data center aur network hub ke beech lagbhag 43 second ka network glitch hua. MySQL topology manager (Orchestrator) ne West Coast ke replicas ko primary bana diya. East Coast pe kuch seconds ki writes ho chuki thi jo West tak nahi pahunchi thi, aur ab dono taraf alag writes thi. In writes ko reconcile karne mein ~24 ghante tak service degraded rahi. Lesson: automatic failover bhi data loss aur lambi recovery la sakta hai, khaas kar cross-region.

### Split brain aur fencing

Sabse khatarnaak scenario: purana leader mara nahi tha, sirf network se kat gaya tha. Naya leader ban gaya, aur ab **do nodes dono khud ko leader** samajh ke writes le rahe hain. Isse **split brain** kehte hain. Dono taraf alag writes, aur unhe baad mein merge karna lagbhag namumkin.

Bachaav:

- **Fencing**: naya leader banne se pehle purane ko zabardasti band karo. Purani style **STONITH** ("Shoot The Other Node In The Head"): power off ya network se kaat do.
- **Fencing tokens**: har leader term ka ek badhta number (epoch / term). Storage ya downstream system purane (chhote) token wali writes reject kar deta hai. Purana leader zinda bhi ho toh uski writes kahin nahi pahunchti.
- **Lease / lock with TTL**: leader ek coordination store (etcd, ZooKeeper, Consul) mein lease rakhta hai aur renew karta rehta hai. Lease renew nahi kar paaya toh **khud** writes lena band kar de. **Patroni** (Postgres) yahi karta hai: leader key TTL ke saath DCS mein, aur jo leader key nahi rakh paaya woh khud ko demote karta hai.
- **Majority / quorum**: leader sirf tab writes le jab woh cluster ki majority ke saath baat kar pa raha ho. Minority side wala leader khud ruk jaata hai. Consensus protocols (Raft, Paxos) isi pe bane hain ([hld-15](#/topic/hld-15)).

### Tools aur managed options

| Tool / service | Kya karta hai |
|---|---|
| **Patroni** (Postgres) | etcd / Consul / ZooKeeper / Kubernetes ke through leader election, automatic failover, replicas reconfigure |
| **Orchestrator** (MySQL) | MySQL replication topology discover aur manage karta hai, failover pe sabse achha replica promote |
| **MySQL Group Replication / InnoDB Cluster** | Consensus-based, built-in failover |
| **AWS RDS Multi-AZ** | Doosre AZ mein synchronous standby (classic instance setup mein standby se reads nahi hoti); failover pe DNS endpoint naye primary pe, aam taur pe ek-do minute |
| **Amazon Aurora** | Replication **storage layer** pe: data 3 AZs mein 6 copies, write ke liye 4 ka quorum, read ke liye 3. Read replicas same storage padhte hain, toh lag aam taur pe bahut kam (AWS typically 100 ms se kam batata hai) |
| **MongoDB replica set** | Members aapas mein election karte hain (Raft jaisa protocol); primary unreachable hone ke ~10 s baad election, aam taur pe kuch seconds mein naya primary |

::: interview
"Leader mar gaya toh?" ka structured jawab: "Detection heartbeat + timeout se (20–30 s, taaki GC pause pe false failover na ho). Sabse up-to-date replica promote hoga, Patroni / RDS jaisa tool karta hai. Clients DNS ya proxy (PgBouncer / HAProxy) se naye primary pe jaate hain. Async replication hai toh last kuch writes ka risk hai, isliye ek semi-sync standby rakhunga. Split brain ke liye fencing: leader lease etcd mein, aur purana leader lease khote hi writes band karta hai."
:::

## Multi-leader replication

Single-leader mein saari writes ek region ke ek node pe jaati hain. Mumbai ke user ki write Virginia ke leader tak jaaye toh ~200 ms. Aur leader wala region gaya toh writes band. **Multi-leader** (master-master / active-active) mein **har region (ya data center) ka apna leader** hota hai. Local writes local leader pe, aur leaders aapas mein async replicate karte hain.

```mermaid
flowchart LR
    subgraph IN [Mumbai region]
        U1[Users] --> L1[(Leader A)]
    end
    subgraph US [Virginia region]
        U2[Users] --> L2[(Leader B)]
    end
    L1 <-->|"async, both ways"| L2
```

Kahan natural hai:

- **Multi-region apps** jahan har region local writes chahta hai aur region failure pe bhi writes chalni chahiye.
- **Offline-first clients**: phone ka calendar ya notes app. Har device ek "leader" hai (offline bhi likhta hai), aur network aane pe sync karta hai. Ye extreme multi-leader hai.
- **Collaborative editing** (Google Docs): har user ka local copy turant update hota hai, changes baad mein merge ([hld-d11](#/topic/hld-d11)).

### Asli problem: write conflicts

Mumbai mein Priya ne meeting ka title "Sprint planning" kiya, usi second Virginia mein Alex ne "Q3 roadmap". Dono leaders ne local write accept kar li (dono ko OK mila). Replicate hone pe dono leaders ke paas ek doosre ki conflicting write aati hai. Ab title kya hoga?

Single-leader mein ye problem thi hi nahi: doosri write pehli ke baad order hoti. Multi-leader mein conflict **write ke time detect nahi hota**, baad mein asynchronously pata chalta hai, jab user jaa chuka hai. Resolution ke tareeke:

| Tareeka | Kaise | Problem |
|---|---|---|
| **Conflict avoid karo** | Ek record ki saari writes hamesha ek hi "home" leader pe (user ka data uske home region mein) | Home region gaya toh us user ki writes band; user travel kare toh latency |
| **Last-write-wins (LWW)** | Har write pe timestamp, sabse bada jeetega | **Chupchaap data loss**: haarne wali write gayab, kisi ko pata nahi. Aur clocks skewed hon toh "baad wali" write bhi haar sakti hai |
| **Merge / app-level** | Dono versions rakho, app ya user resolve kare (Git merge jaisa), ya custom logic (cart: dono items ka union) | App mein complexity |
| **CRDTs** | Data structures jo kisi bhi order mein merge karo, same result | Har data type ke liye nahi bante, memory overhead |

**Clock skew wala danger** samjho: Virginia server ki ghadi 3 second aage hai. Mumbai mein jo write 2 second **baad** hui, uska timestamp phir bhi chhota hai, toh LWW use **haara** deta hai. NTP clocks ko milliseconds tak sync rakhta hai, lekin guarantee nahi deta, aur leap seconds / VM pauses alag. LWW tabhi theek hai jab write loss chalta ho (cache, "last seen" timestamp), ya data immutable ho (har write ek naya unique key).

**CRDTs (Conflict-free Replicated Data Types)** ek paragraph mein: aise data types jinke merge commutative, associative aur idempotent hain, toh replicas kisi bhi order mein updates paayein, aakhir mein same state pe pahunchte hain. Examples: G-Counter (har replica apna counter badhata hai, total = sabka sum, likes count ke liye), OR-Set (add/remove wala set, shopping cart), aur text ke liye sequence CRDTs. Riak, Redis Enterprise ke Active-Active databases, aur collaborative editing libraries (Yjs, Automerge) inhe use karti hain.

### Topologies

Leaders aapas mein kaise judein:

- **All-to-all**: har leader har doosre ko bhejta hai. Sabse common aur fault-tolerant, lekin network ke alag raaston ki wajah se writes order se bahar pahunch sakti hain (update pehle, insert baad mein).
- **Circular / ring** aur **star**: har write kai hops se guzarti hai. Ek node gira toh poora replication flow toot sakta hai.

### Ek region ke andar multi-leader kyun avoid karte hain

Same region mein latency ka fayda negligible hai, lekin conflicts, auto-increment collisions, triggers aur constraints (unique email do leaders pe alag alag pass ho gaya) ki saari mushkilein wahi hain. Rule of thumb: **ek region = single leader**. Multi-leader sirf multi-region ya offline clients ke liye, aur wahan bhi "har record ka home region" se conflicts kam karo. Managed example: **DynamoDB global tables** multi-region, multi-active hain aur default conflict resolution last-writer-wins hai (2025 mein AWS ne ek multi-region strong consistency mode bhi diya, apni limitations ke saath).

## Leaderless replication (Dynamo-style)

Teesra model: **koi leader hi nahi**. Client (ya uski taraf se ek coordinator node) write ko **saare replicas** ko ek saath bhejta hai, aur read bhi kai replicas se karta hai. Amazon ke 2007 Dynamo paper ne ye idea popular kiya; **Cassandra, ScyllaDB, Riak** isi style pe hain. (DynamoDB naam se milta hai, lekin uska internal design public nahi hai, toh use isi bucket mein mat daalo.)

### N, W, R aur quorum

- **N** = har data ki kitni copies (replication factor), jaise 3.
- **W** = write tab successful jab kam se kam W replicas ne ACK kiya.
- **R** = read mein kam se kam R replicas se jawab lo, aur sabse naya version chuno.

Agar **W + R > N**, toh jin W nodes pe likha aur jin R nodes se padha, unme kam se kam **ek common** zaroor hoga, toh read ko latest write dikhegi.

Worked example: N = 3, W = 2, R = 2. Write A aur B pe succeed hui, C down tha. Read B aur C se: C purana version deta hai, B naya. Versions (timestamp / version number) compare karke naya wala return. 2 + 2 > 3, toh overlap guaranteed.

```mermaid
flowchart LR
    C[Client] -->|write v2| A[("Replica A: v2")]
    C -->|write v2| B[("Replica B: v2")]
    C -.->|"write fails, node down"| X[("Replica C: v1")]
    C -->|read| B
    C -->|read| X
```

| Setting (N = 3) | Matlab |
|---|---|
| W = 3, R = 1 | Fast reads, lekin ek node down toh writes fail |
| W = 1, R = 3 | Fast writes, reads mehengi |
| W = 2, R = 2 | Balanced, ek node down bhi chalega (Cassandra `QUORUM`) |
| W = 1, R = 1 | Sabse fast, lekin stale reads possible (`ONE`) |

Cassandra mein ye har query ka **consistency level** hai: `ONE`, `QUORUM`, `LOCAL_QUORUM` (sirf local data center ki majority, multi-DC mein common), `ALL`. Quorum ki gehri baatein (W + R > N ke baad bhi edge cases, sloppy quorum ke saath kya tootta hai) aur consensus [hld-15](#/topic/hld-15) mein.

### Replicas ko wapas sync mein kaise laate hain

Node C kuch der down tha aur writes miss kar gaya. Usko catch up karane ke teen mechanisms:

- **Read repair**: read ke time coordinator ne dekha ki C ke paas purana version hai, toh naya version C pe likh deta hai. Jo data baar baar padha jaata hai woh khud theek ho jaata hai.
- **Hinted handoff**: C down tha toh coordinator (ya doosra node) C ke liye write ka ek "hint" sambhal ke rakhta hai, aur C wapas aaye toh use deliver kar deta hai. Hints ek limited window tak hi rakhe jaate hain (Cassandra mein default 3 ghante); usse lamba down raha toh repair chahiye.
- **Anti-entropy repair**: background process jo replicas ka data compare karta hai. Poora data compare karna mehenga hai, isliye **Merkle trees**: data ke ranges ke hashes ka tree. Root hash match toh poora range same; mismatch toh neeche jao aur sirf alag wale ranges sync karo. Cassandra mein `nodetool repair` yahi karta hai, aur ise regular chalana operational zimmedari hai.

### Sloppy quorum

Agar N "home" replicas mein se itne down hain ki W poora nahi ho raha, toh kya karein? **Strict quorum**: write fail. **Sloppy quorum** (Dynamo paper, Riak): write ko temporarily kisi **doosre** node pe likh do jo is data ka home nahi hai, aur baad mein hinted handoff se sahi node tak pahuncha do. Availability badhti hai, lekin ab W + R > N ka overlap guarantee nahi rehta, kyunki write "galat" nodes pe hai. Cassandra mein hints consistency level mein count nahi hote (sirf `ANY` level ko chhod ke), toh wahan quorum strict hai.

Leaderless mein **concurrent writes** bhi conflicts dete hain (do clients same key ko alag replicas pe likhein). Cassandra cell-level LWW (timestamps) use karta hai, toh multi-leader wala clock-skew danger yahan bhi hai.

## Teeno models ek table mein

| | Single-leader | Multi-leader | Leaderless |
|---|---|---|---|
| Writes kahan | Sirf leader | Har leader (har region) | Kai replicas pe ek saath |
| Write conflicts | Nahi | Haan, async detect | Haan (concurrent writes) |
| Write availability | Leader down = failover tak writes band | Ek region down bhi baaki regions likhte hain | Quorum milta rahe toh chalta hai |
| Read consistency | Leader se strong, replicas se lag | Eventual | Tunable (R, W) |
| Complexity | Sabse kam | Sabse zyada (conflicts) | Beech mein (repair ops) |
| Examples | Postgres, MySQL, MongoDB, Redis, SQL Server | DynamoDB global tables, CouchDB, offline apps, collaborative editors | Cassandra, ScyllaDB, Riak |

Aur ek chautha parivaar jo in teeno se alag hai: **consensus-based replication**. Har shard ka ek leader, lekin leader election aur har write ka commit **Raft / Paxos** majority se hota hai, toh failover automatic aur bina data loss ke, aur split brain impossible. **Google Spanner, CockroachDB, YugabyteDB, TiDB, etcd** aise hain. Kaise kaam karta hai: [hld-15](#/topic/hld-15).

## App angle: read/write splitting

Replicas tabhi kaam ke hain jab app reads unpe bheje. Teen tareeke:

1. **App mein do DataSources**: writes primary pe, reads replica pe. Sabse common Spring setup.
2. **Proxy**: ProxySQL (MySQL), Pgpool-II, ya cloud proxies, jo query dekh ke route karte hain. App ko kuch pata nahi, lekin proxy ko transaction aur read-your-writes ka context nahi pata.
3. **Driver level**: MySQL Connector/J ka replication-aware connection, Postgres JDBC ka `targetServerType` (`primary`, `preferSecondary`).

Spring mein `@Transactional(readOnly = true)` ko replica pe route karna popular pattern hai:

```java nocheck
// Routes each transaction to the primary or a replica based on the readOnly flag.
public class ReadWriteRoutingDataSource extends AbstractRoutingDataSource {
    @Override
    protected Object determineCurrentLookupKey() {
        return TransactionSynchronizationManager.isCurrentTransactionReadOnly()
                ? "replica" : "primary";
    }
}

@Configuration
class DataSourceConfig {
    @Bean
    DataSource dataSource(DataSource primaryDs, DataSource replicaDs) {
        var routing = new ReadWriteRoutingDataSource();
        routing.setTargetDataSources(Map.of("primary", primaryDs, "replica", replicaDs));
        routing.setDefaultTargetDataSource(primaryDs);
        routing.afterPropertiesSet();
        // Lazy proxy: the real connection is fetched only after the transaction
        // (and its readOnly flag) has started, so routing sees the right flag.
        return new LazyConnectionDataSourceProxy(routing);
    }
}

@Service
class ProfileService {
    @Transactional(readOnly = true)      // goes to a replica
    public Profile viewProfile(long userId) { /* ... */ return null; }

    @Transactional                       // goes to the primary
    public void updatePhoto(long userId, String url) { /* ... */ }
}
```

Teen baatein jo log bhool jaate hain:

- **`LazyConnectionDataSourceProxy` zaroori hai.** Uske bina connection transaction ka `readOnly` flag set hone se pehle hi le liya jaata hai, aur routing hamesha primary pe ho jaati hai.
- **Read-your-writes yahan bhi tootega.** `updatePhoto()` ke turant baad `viewProfile()` replica pe gaya toh purani photo. Jo screens user ki khud ki fresh writes dikhati hain, unhe primary pe rakho.
- **Replica pe long queries ka bhi asar hai.** Postgres hot standby pe lambi analytics query aur primary se aa rahe cleanup (VACUUM) ka conflict ho toh query "canceling statement due to conflict with recovery" se cancel ho sakti hai (`max_standby_streaming_delay`, `hot_standby_feedback` se tune hota hai, apne trade-offs ke saath). Heavy analytics ke liye alag replica ya warehouse rakho.

Monitoring: replication lag (seconds aur bytes), replica health, aur ek alert jab lag tumhare read-your-writes window (jaise 5 s) se bada ho jaaye. Lag zyada ho toh load balancer ya proxy us replica ko rotation se nikaal de ([hld-05](#/topic/hld-05) wale health checks yahan bhi kaam aate hain).

## Interview angle

Design mein "read replicas" ka box banate waqt ye 5 cheezein ek saath bolo:

1. **Kyun**: "Read:write 20:1 hai, primary ka CPU reads se bhara hai."
2. **Kaunsa model**: "Single-leader, async replicas reads ke liye, plus ek semi-sync standby doosre AZ mein failover ke liye."
3. **Lag ka asar aur fix**: "Feed replicas se, lekin user ki apni posts aur payment status primary se (read-your-writes). Per-user sticky replica taaki comments aate jaate na dikhein."
4. **Failover**: "Managed RDS / Patroni automatic failover, 30 s detection, fencing ke saath. Async ki wajah se kuch seconds ki writes ka risk accept kiya, ya sync standby."
5. **Backup alag**: "Replication backup nahi hai, PITR aur ek delayed replica bhi."

Common follow-ups:

- **"User apna post nahi dekh pa raha."** → Read-your-writes: own data primary se, ya write ke baad X seconds primary, ya LSN-based wait.
- **"Leader mar gaya toh?"** → Detection, election, client redirect, data loss risk, split brain + fencing.
- **"Multi-region mein writes kaise?"** → Single global leader (simple, cross-region write latency) vs multi-leader (local writes, conflicts) vs har user ka home region. Consensus DB (Spanner / CockroachDB) agar strong consistency chahiye.
- **"Cassandra mein stale read kyun aaya?"** → Consistency level `ONE` tha, W + R ≤ N. `QUORUM` / `LOCAL_QUORUM` pe le jao.

::: interview
Senior signal: replication ko CAP ke saath jodo, bina lecture ke. "Async replicas = availability aur latency jeete, consistency eventual hai. Isliye har read path pe main decide karta hoon ki woh stale chal sakta hai ya nahi." Ek line, aur interviewer ko dikh jaata hai ki tum trade-off samajhte ho. Poora CAP / PACELC [hld-14](#/topic/hld-14) mein.
:::

## Quick recap

- Replication = data ki copies kai nodes pe: availability, read scaling, geo latency, durability. **Backup nahi hai**: galtiyan bhi replicate hoti hain, PITR aur delayed replica alag chahiye.
- **Single-leader**: writes sirf leader pe, followers log apply karte hain. Conflicts nahi. Sync = no loss + latency + blocking; async = fast + loss risk; semi-sync = ek ACK, timeout pe async.
- **Replication lag** ke teen bugs: read-your-writes (apni edit gayab), monotonic reads (data aata-jaata), consistent prefix (jawab pehle). Fixes: own data leader se, sticky replica, LSN/GTID wait, related data ek partition.
- **Log formats**: statement (non-determinism se toot-ta hai), physical WAL (exact copy, same version), logical/row (version-independent, CDC ka base).
- **Failover**: detect (timeout trade-off), sabse up-to-date follower promote, clients redirect. Async mein data loss, split brain ka danger: fencing, leases, majority.
- **Multi-leader**: multi-region aur offline clients ke liye. Conflicts: avoid (home region), LWW (chupchaap loss, clock skew), merge, CRDTs. Ek region mein mat karo.
- **Leaderless**: N, W, R; W + R > N se overlap. Read repair, hinted handoff, Merkle-tree anti-entropy. Sloppy quorum availability badhata hai, overlap todta hai.
- **App**: Spring routing DataSource + `LazyConnectionDataSourceProxy`, fresh reads primary se, lag monitor karo.

::: card
@q Database replication kyun karte hain? Chaar wajah.
@a (1) High availability: primary gira toh standby sambhale. (2) Read scaling: reads kai replicas pe baanto. (3) Low latency: user ke paas wale region ki copy se padho. (4) Durability: disk ya machine jaane pe bhi data kisi aur node pe hai. Design mein batao kaunsi wajah hai, kyunki HA ke liye sync standby + failover chahiye aur read scaling ke liye async replicas.
:::

::: card
@q "Humare paas replicas hain toh backup nahi chahiye." Kya galat hai?
@a Replication har change copy karta hai, galtiyan bhi: `DROP TABLE`, bina WHERE ka DELETE, buggy migration, ransomware sab milliseconds mein saare replicas pe pahunch jaate hain. Replication hardware failure se bachata hai, recovery nahi deta. Iske liye base backups + continuous WAL/binlog archive (point-in-time recovery) aur optionally ek delayed replica (`recovery_min_apply_delay` / `SOURCE_DELAY`).
:::

::: card
@q Sync, async aur semi-sync replication mein kya farak hai?
@a Async: leader apne disk pe likhte hi client ko OK bolta hai; fast, follower ki problem leader ko nahi chhooti, lekin leader crash pe last writes ja sakti hain. Sync: follower ke ACK ke baad OK; zero loss, par ek extra round trip aur follower down ho toh writes block. Semi-sync (MySQL): kam se kam ek replica ne event receive kar liya tab OK; timeout pe async pe gir jaata hai. Practical: ek sync/semi-sync standby, baaki async.
:::

::: card
@q Replication lag kya hai, aur ye kab bada hota hai?
@a Async follower leader se kitna peeche hai (time ya log bytes mein). Normally milliseconds, lekin bade batch updates, follower pe heavy queries, chhota follower hardware, network issues ya long transactions mein seconds-minutes tak ja sakta hai. Monitor karo: Postgres `pg_stat_replication` (write/flush/replay lag), MySQL `Seconds_Behind_Source`.
:::

::: card
@q Read-your-writes consistency kya hai aur kaise achieve karoge?
@a User ko hamesha apni khud ki likhi cheez dikhe, chahe read replica pe jaaye. Tareeke: jo data user khud edit karta hai (apna profile) woh leader se padho; write ke baad kuch seconds tak us user ki reads leader pe; ya write ka LSN/GTID yaad rakho aur sirf us replica se padho jo us position tak pahunch gaya ho. Multi-device ke liye "recent write" info server side rakho.
:::

::: card
@q Monotonic reads aur consistent prefix reads kya hain?
@a Monotonic reads: ek baar naya data dekha toh baad mein purana na dikhe (comment aaya, gaya, aaya wala bug). Fix: har user ko ek hi replica se padhao (user id hash se sticky). Consistent prefix: causally related writes (sawaal, phir jawab) usi order mein dikhein. Partitioned data mein tootta hai; fix: related data ek partition mein, ya sequence numbers / causal tokens.
:::

::: card
@q Statement-based, physical (WAL) aur logical (row-based) replication mein farak?
@a Statement: SQL text bhejo; chhota, lekin NOW(), RAND(), LIMIT bina ORDER BY jaisi non-deterministic cheezein followers pe alag result deti hain. Physical WAL (Postgres streaming): byte-level page changes; exact copy, fast, lekin same major version/arch aur poori DB. Logical/row (MySQL ROW binlog, Postgres logical replication): har row ka before/after; version-independent, selective tables, aur CDC (Debezium → Kafka) ka base.
:::

::: card
@q CDC kya hai aur dual write se better kyun hai?
@a Change Data Capture: DB ka replication log (binlog / logical decoding) padh ke har row change ek event bana dena (Debezium → Kafka), jisse search index, cache, warehouse update hote hain. Dual write (app DB mein bhi likhe aur Kafka mein bhi) mein ek fail ho aur doosra succeed toh dono out of sync. CDC mein DB hi source of truth hai, events uske commit log se nikalte hain. Outbox pattern iska sibling hai.
:::

::: card
@q Naya replica bina downtime ke kaise add karte ho?
@a Leader ka consistent snapshot lo aur uski log position (LSN / GTID) note karo, snapshot naye node pe restore karo, phir follower leader se us position ke baad ke saare changes maangta hai aur apply karke catch up karta hai. Postgres mein `pg_basebackup` + replication slot. Dhyan: dead replication slot WAL rokta rehta hai aur leader ka disk bhar sakta hai, alert rakho.
:::

::: card
@q Leader failover ke steps aur usme kya galat ho sakta hai?
@a Steps: (1) heartbeat timeout se detect, (2) sabse up-to-date follower ko naya leader chuno, (3) clients aur baaki followers ko naye leader pe point karo, purana wapas aaye toh follower bane. Risks: async mein last committed writes ka loss; purane leader ke unreplicated auto-increment ids reuse hona; chhote timeout se bekaar failovers; split brain jab purana leader zinda nikle.
:::

::: card
@q Split brain kya hai aur kaise rokte hain?
@a Do nodes dono khud ko leader samajh ke writes lein, usually network partition ke baad. Data dono taraf alag ho jaata hai. Rokne ke tareeke: fencing (STONITH: purane ko band karo), fencing tokens (badhta epoch number, storage purane token ki writes reject kare), leader lease with TTL in etcd/ZooKeeper (lease khoya toh khud writes band, Patroni yahi karta hai), aur majority-based consensus (minority side ka leader ruk jaata hai).
:::

::: card
@q Failover timeout chhota rakhein ya bada?
@a Chhota (5 s): jaldi recovery, lekin GC pause, network glitch ya load spike pe bhi failover, aur har bekaar failover khud downtime aur data loss risk laata hai; load ke waqt failover cascade bhi ho sakta hai. Bada (60 s): false alarms kam, par asli failure mein utni der writes band. Typical 10–30 s, aur detection ko multiple signals (heartbeat + health checks) se confirm karo.
:::

::: card
@q Multi-leader replication kab use karte hain aur iski sabse badi problem kya hai?
@a Multi-region apps (har region local writes, region down bhi baaki likhte rahein), offline-first clients (phone apps), collaborative editing. Sabse badi problem: write conflicts, jo write ke time nahi, baad mein async detect hote hain. Isliye ek region ke andar multi-leader avoid karo; multi-region mein bhi "har record ka home region" se conflicts kam karo.
:::

::: card
@q Last-write-wins (LWW) kyun khatarnaak hai?
@a Concurrent writes mein ek ko chupchaap phenk deta hai: client ko OK mila tha, data gayab, kisi ko pata nahi. Aur timestamps alag machines ki clocks se aate hain; ek server ki ghadi 3 s aage ho toh baad mein hui write bhi haar sakti hai. LWW sirf tab theek hai jab loss acceptable ho (cache, last-seen) ya data immutable ho (har write naya unique key).
:::

::: card
@q CRDT kya hai? Ek example do.
@a Conflict-free Replicated Data Type: aisa data structure jiska merge commutative, associative aur idempotent hai, toh replicas updates kisi bhi order mein paayein, aakhir mein same state. Example: G-Counter, har replica apna alag counter badhata hai aur total = sabka sum, likes ke liye. OR-Set shopping cart ke liye, sequence CRDTs collaborative text (Yjs, Automerge) ke liye. Riak aur Redis Active-Active bhi use karte hain.
:::

::: card
@q Leaderless replication mein N, W, R kya hain, aur W + R > N kyun?
@a N = copies (replication factor), W = kitne replicas ka write ACK chahiye, R = kitne replicas se read. W + R > N ho toh jin nodes pe likha aur jinse padha unme kam se kam ek common hai, toh read latest version dekh sakta hai (versions compare karke). N = 3, W = 2, R = 2 balanced hai aur ek node down bhi chalta hai. W = R = 1 fast par stale reads possible.
:::

::: card
@q Leaderless system mein missed writes wale replica ko kaise sync karte hain?
@a Teen mechanisms: read repair (read ke time purana version dikha toh coordinator naya version us replica pe likh deta hai), hinted handoff (down node ke liye writes ka hint kisi aur node pe rakho, wapas aaye toh deliver; Cassandra default window 3 ghante), aur anti-entropy repair (background mein Merkle trees se replicas compare karke sirf alag ranges sync; Cassandra mein `nodetool repair` regular chalana padta hai).
:::

::: card
@q Sloppy quorum kya hai?
@a Jab data ke home replicas mein se W available nahi, toh write ko temporarily doosre nodes pe likh do aur baad mein hinted handoff se sahi nodes tak pahunchao (Dynamo paper, Riak). Availability badhti hai, lekin W + R > N ka overlap ab guarantee nahi, kyunki write home nodes pe hai hi nahi, toh read stale aa sakta hai. Cassandra mein hints consistency level mein nahi gine jaate (sirf `ANY` ke alawa).
:::

::: card
@q Spring Boot mein reads replica pe aur writes primary pe kaise bhejoge?
@a `AbstractRoutingDataSource` jiska `determineCurrentLookupKey()` `TransactionSynchronizationManager.isCurrentTransactionReadOnly()` dekh ke "replica" ya "primary" lautaye, aur use `LazyConnectionDataSourceProxy` mein wrap karo taaki connection readOnly flag set hone ke baad liya jaaye. Phir `@Transactional(readOnly = true)` replica pe jaata hai. Fresh data wali screens (user ki apni writes) primary pe rakho, warna read-your-writes tootega.
:::

::: quiz
@q Developer ne production pe galti se `DROP TABLE payments` chala diya. Do async read replicas hain. Kya hoga?
@options
- Replicas pe table bachi rahegi, wahan se restore kar lo
- Command replicas pe bhi replicate ho jaayegi aur table wahan se bhi chali jaayegi
- Async replicas DDL replicate nahi karte
- Replicas automatically backup bana lete hain
@answer 2
@explain Replication har change copy karta hai, galtiyan bhi, aur async mein bhi ye milliseconds mein ho jaata hai. Bachne ke liye PITR backups (base backup + WAL archive) ya ek delayed replica chahiye.
:::

::: quiz
@q Postgres mein `synchronous_commit = remote_apply` set kiya. Client ko OK kab milega?
@options
- Primary ke apne disk pe likhte hi
- Sync standby ne WAL receive karke OS ko diya tab
- Sync standby ne change apply kar diya, taaki wahan se padhne wale ko turant dikhe
- Saare async replicas ke ACK ke baad
@answer 3
@explain `remote_apply` sabse strict hai: standby pe change visible hone ke baad hi commit OK. `on` = standby ne disk pe flush kiya, `remote_write` = standby ne OS ko diya. Ye sirf `synchronous_standby_names` wale standbys pe lagta hai, async replicas pe nahi.
:::

::: quiz
@q User ne comment post kiya, page refresh kiya, aur comment nahi dikha. Thodi der baad dikh gaya. Kaunsi guarantee tooti?
@options
- Monotonic reads
- Read-your-writes
- Consistent prefix reads
- Linearizable writes
@answer 2
@explain User ko apni khud ki write nahi dikhi, kyunki read lagging replica pe gaya. Fix: apna data leader se padho, write ke baad kuch seconds leader pe route karo, ya LSN-based wait. Monotonic reads tab tootti jab data dikh ke phir gayab hota.
:::

::: quiz
@q MySQL semi-sync replication mein replica ne `rpl_semi_sync_source_timeout` tak ACK nahi bheja. Default behaviour kya hai?
@options
- Source writes hamesha ke liye block kar deta hai
- Source async replication pe gir jaata hai aur commits chalte rehte hain
- Transaction rollback ho jaata hai
- Replica automatically promote ho jaata hai
@answer 2
@explain Timeout ke baad source chupchaap async pe aa jaata hai taaki writes na rukein, aur replica wapas catch up kare toh semi-sync phir shuru. Matlab us window mein "no data loss" ki guarantee nahi thi; is state ka alert rakhna chahiye.
:::

::: quiz
@q Statement-based replication mein `UPDATE orders SET token = UUID() WHERE id = 5` ka problem kya hai?
@options
- UPDATE statements replicate hi nahi hote
- Follower pe `UUID()` alag value dega, toh leader aur follower ka data alag ho jaayega
- UUID column replicate nahi ho sakta
- Koi problem nahi
@answer 2
@explain Statement-based replication SQL text dobara chalata hai, aur non-deterministic functions (NOW, RAND, UUID) har node pe alag result dete hain. Row-based / logical replication actual new value bhejta hai, isliye MySQL ka default ROW format hai.
:::

::: quiz
@q Async replication wale cluster mein leader crash hua aur ek follower promote hua. Kaunsa risk sabse real hai?
@options
- Naye leader pe saare indexes rebuild karne padenge
- Leader ki aakhri kuch committed writes jo follower tak nahi pahunchi thi, kho jaayengi
- Saare followers ka data delete ho jaayega
- Reads permanently stale ho jaayengi
@answer 2
@explain Async mein client ko OK mil chuka tha, lekin write follower tak nahi gayi thi. Promote hone ke baad woh writes exist nahi karti, aur purane leader ke wapas aane pe usually discard hoti hain. Isliye ek semi-sync/sync standby rakhte hain.
:::

::: quiz
@q Network partition ke baad purana leader zinda hai aur naya leader bhi ban gaya. Dono writes le rahe hain. Isse kya kehte hain, aur ek standard bachaav?
@options
- Replication lag; zyada replicas lagao
- Split brain; fencing tokens ya lease ke saath fencing
- Hinted handoff; nodetool repair
- Sloppy quorum; W badhao
@answer 2
@explain Do leaders = split brain. Fencing (STONITH, ya badhte epoch/fencing tokens jinse purane leader ki writes reject hon) aur TTL-based leader lease (lease khoya toh khud writes band) iske standard bachaav hain. Consensus protocols majority se ise impossible bana dete hain.
:::

::: quiz
@q Multi-leader setup mein LWW conflict resolution hai. Virginia server ki clock 3 s aage hai. Mumbai mein 2 s baad hui write ka kya hoga?
@options
- Woh jeetegi kyunki woh baad mein hui
- Woh haar sakti hai, kyunki Virginia wali purani write ka timestamp bada hai
- Dono writes merge ho jaayengi
- Conflict error client ko milega
@answer 2
@explain LWW "baad wali" write ko timestamp se pehchaanta hai, real order se nahi. Clock skew se purani write ka timestamp bada ho sakta hai aur nayi write chupchaap phenki jaati hai. Isliye LWW sirf wahan jahan loss acceptable ho.
:::

::: quiz
@q Cassandra mein N = 3. Reads hamesha latest write dekhein, aur ek node down hone pe bhi reads aur writes dono chalein. Kaunsa combination?
@options
- W = 1, R = 1
- W = 3, R = 1
- W = 2, R = 2
- W = 1, R = 2
@answer 3
@explain W + R > N chahiye overlap ke liye: 2 + 2 = 4 > 3. Aur dono 2 hain, toh 3 mein se ek node down bhi W aur R poore hote hain. W = 3 ek node down pe writes fail karta, W = 1 R = 2 mein 1 + 2 = 3 overlap guarantee nahi.
:::

::: quiz
@q Spring mein `@Transactional(readOnly = true)` routing laga di, phir bhi saari queries primary pe ja rahi hain. Sabse likely wajah?
@options
- Replicas readOnly transactions support nahi karte
- `LazyConnectionDataSourceProxy` nahi lagaya, toh connection readOnly flag set hone se pehle hi le liya gaya
- HikariCP do pools allow nahi karta
- `readOnly` sirf JPA queries pe lagta hai
@answer 2
@explain Routing `determineCurrentLookupKey()` connection lete waqt chalta hai. Transaction manager connection pehle le leta hai aur readOnly flag baad mein set hota hai, toh lookup ko hamesha "primary" dikhta hai. Lazy proxy connection ko pehli query tak taal deta hai.
:::
