# Storage engines: B-tree vs LSM tree

[hld-08](#/topic/hld-08) mein humne decide kiya ki kab SQL aur kab NoSQL. Ab ek level neeche chalte hain: database apna data **disk pe asal mein kaise rakhta hai**. Ye wahi hissa hai jo decide karta hai ki ek write kitna mehenga hai aur ek read kitna. Cassandra 1 lakh writes per second aaram se kyun kha jaata hai, jabki Postgres range queries aur transactions mein kyun chamakta hai? MySQL mein random UUID primary key se inserts slow kyun ho jaate hain? In sab ka jawab storage engine mein hai. Tumne Spring Boot + JPA se saalon data save kiya hai; is chapter ke baad tumhe pata hoga ki `repository.save()` ke neeche bytes kahan jaate hain.

## Storage engine kya hai aur HLD mein kyun matter karta hai

Ek database ke do bade hisse hote hain:

- **Upar ka hissa**: SQL parser, query planner, transactions, replication, network protocol.
- **Neeche ka hissa: storage engine**. Iska kaam bas itna hai: key-value (ya rows) ko disk pe likhna, aur jab maange tab jaldi dhoondh ke dena. Crash ke baad data sahi rahe, ye bhi isi ki zimmedari hai.

MySQL mein ye bilkul dikhta hai: ek hi MySQL server ke neeche engine badal sakte ho (InnoDB default hai, MyRocks ek alternative). MongoDB ka engine WiredTiger hai. Cassandra, CockroachDB, TiKV ke neeche LSM-based engines hain.

Duniya ke zyada tar engines do families mein aate hain:

| Family | Core idea | Examples |
|---|---|---|
| **B-tree** (update-in-place) | Data sorted pages mein, jagah pe hi update karo | PostgreSQL, MySQL InnoDB, Oracle, SQL Server, SQLite, MongoDB (WiredTiger) |
| **LSM tree** (log-structured) | Kabhi overwrite mat karo, naya data append karo, background mein merge karo | Cassandra, ScyllaDB, RocksDB, LevelDB, HBase, Bigtable, CockroachDB (Pebble), TiKV |

HLD interview mein iska payoff seedha hai. Jab tum bolte ho "chat messages ke liye Cassandra", toh follow-up aayega "kyun?". "NoSQL hai, scale karta hai" kamzor jawab hai. "Write-heavy append workload hai, Cassandra LSM tree pe chalta hai jahan har write ek sequential append hai, aur partition key + clustering key pe reads predictable hain" senior jawab hai.

## Disk basics jo yaad rakhne hain

### Pages aur blocks

Disk byte-by-byte nahi padhi jaati. OS aur database **pages** (blocks) mein kaam karte hain:

| Kaun | Page size (default) |
|---|---|
| OS page / typical filesystem block | 4 KB |
| SQLite | 4 KB |
| PostgreSQL, Oracle | 8 KB |
| MySQL InnoDB | 16 KB |

Matlab ek row ka 1 byte badla, toh bhi disk pe poora page (8 ya 16 KB) likhna padta hai. Ye baat aage **write amplification** samajhne mein kaam aayegi.

### Sequential vs random I/O

Rough numbers (hardware ke hisaab se kaafi vary karte hain, order of magnitude yaad rakho):

| | HDD (spinning) | NVMe SSD |
|---|---|---|
| Random 4 KB read latency | ~5–10 ms (head move + disk ghoomne ka wait) | ~50–100 µs |
| Random IOPS | ~100–200 | lakhon (high-end pe 10 lakh+) |
| Sequential throughput | ~100–250 MB/s | kuch GB/s |

HDD ke zamane mein random I/O sequential se **sau guna se zyada** slow tha, isliye database design ka mantra bana: "random writes ko sequential writes mein badlo". SSD pe gap kaafi chhota ho gaya, par khatam nahi hua: bade sequential writes SSD ke liye bhi sabse friendly hain (neeche dekho), aur cloud disks (jaise AWS EBS) IOPS pe limit aur bill dono lagate hain.

### SSD ki writing quirks

SSD ek magic fast disk nahi hai, uske apne rules hain:

- SSD **page** level pe likhta hai (kuch KB), par **erase block** level pe mitata hai (ek block mein sainkdon pages). Ek likhe hue page ko overwrite nahi kar sakte; pehle poora block erase karna padta hai.
- Isliye SSD ka controller (FTL, Flash Translation Layer) naya data kisi khaali page pe likhta hai aur purane ko "invalid" mark karta hai. Baad mein **garbage collection** valid pages ko copy karke blocks khaali karta hai. Ye copying device ke andar ka **write amplification** hai.
- Flash cells ki **limited life** hoti hai (program/erase cycles). SSDs ki endurance TBW ya DWPD (drive writes per day) mein batayi jaati hai. Zyada likhoge, drive jaldi ghisegi.

Takeaway: jo engine bade, sequential, immutable files likhta hai (LSM), wo SSD ke liye naturally friendly hai. Jo chhote random in-place updates karta hai, wo SSD ke andar extra kaam karwata hai.

### Buffer pool aur page cache

Har read disk tak jaaye toh database ruk jaaye. Isliye RAM mein pages ka cache hota hai:

- **InnoDB buffer pool** (`innodb_buffer_pool_size`): dedicated DB server pe aksar RAM ka 50–75%.
- **Postgres** `shared_buffers` + OS ka page cache (dono milke kaam karte hain).

Jo pages baar baar padhe jaate hain (B-tree ka root, hot rows) wo RAM mein rehte hain. Disk sirf cache miss pe. Isliye HLD mein "working set RAM mein fit hota hai?" ek important sawaal hai: agar haan, toh reads RAM speed pe; agar nahi, toh har miss ek disk read.

## Sabse simple engine: append-only log + hash index

Dono trees samajhne se pehle ek bilkul simple engine socho:

1. Har write file ke **end mein append** karo: `user:7 → {"name": "Asha"}`.
2. RAM mein ek **HashMap** rakho: key → file mein byte offset.
3. Read: HashMap se offset lo, ek seek, value padh lo.
4. Update: naya version phir se append, HashMap ka offset update. Purana version file mein pada rehta hai.
5. Delete: ek special **tombstone** record append karo.
6. File bahut badi ho gayi? Usse segments mein todo aur background mein **compaction** karo: har key ka sirf latest version rakh ke naya segment likho, purane delete.

Ye Riak ke **Bitcask** engine ka design hai, aur kuch workloads ke liye kamaal ka hai:

| Achha | Bura |
|---|---|
| Har write ek sequential append: bahut fast | **Saari keys RAM mein fit honi chahiye** (HashMap) |
| Har read zyada se zyada ek disk seek | **Range query nahi**: "user:100 se user:200 tak" ke liye poori HashMap scan |
| Crash recovery simple: log replay karke index dobara bana lo | Restart pe index rebuild mein time (Bitcask iske liye "hint files" rakhta hai) |

Range queries aur RAM se bade key sets, dono ke liye data ko **sorted** rakhna padega. Iske do raaste hain, aur yahi is chapter ke do heroes hain:

- **B-tree**: data disk pe sorted pages mein rakho, aur update **jagah pe hi** (in place) karo.
- **LSM tree**: data pehle RAM mein sorted rakho, bhar jaaye toh ek **immutable sorted file** disk pe likh do, aur background mein files ko merge karte raho.

## B-tree aur B+tree

B-tree 1970 se databases ka default index structure hai, aur aaj bhi hai. Databases mein jo actually use hota hai wo **B+tree** variant hai, toh aage "B-tree" bolein toh B+tree hi samjho.

### Structure

- Har node ek **disk page** hai (InnoDB mein 16 KB).
- **Internal pages** mein sirf keys aur child pages ke pointers hote hain. Inka kaam sirf raasta dikhana hai.
- **Leaf pages** mein actual entries: ya toh poori row (clustered index), ya row ka pointer (secondary index).
- Saari leaves **same depth** pe hoti hain (tree hamesha balanced), aur leaves ek doosre se **linked** hoti hain, taaki range scan ek leaf se agli leaf pe chal sake.

```mermaid
flowchart TB
    R["Root page: 40, 80"] --> A["Leaf: keys 1-39"]
    R --> B["Leaf: keys 40-79"]
    R --> C["Leaf: keys 80-120"]
    A -.->|next| B
    B -.->|next| C
```

Root kehta hai: "40 se chhota toh left leaf, 40–79 beech wali, 80 ya bada toh right". Badi table mein beech mein internal levels aur hote hain.

### Fan-out aur height ka math

B-tree ka asli superpower **fan-out** hai: ek page mein kitne child pointers aate hain. Classic InnoDB calculation:

- Page = 16 KB = 16,384 bytes.
- Internal entry = 8-byte `BIGINT` key + ~6-byte page pointer ≈ 14 bytes.
- Fan-out ≈ 16,384 / 14 ≈ **1,170** children per internal page.
- Leaf page mein ~1 KB ki rows hon toh ~**16 rows** per leaf.

| Height (levels) | Kitni rows | Calculation |
|---|---|---|
| 1 (root hi leaf hai) | 16 | 16 |
| 2 | ~18,700 | 1,170 × 16 |
| 3 | **~2.2 crore** (21.9 million) | 1,170² × 16 |
| 4 | **~2,560 crore** (25.6 billion) | 1,170³ × 16 |

Matlab 2 crore rows ki table bhi sirf **3 levels** ki hai. Comparison ke liye: binary tree mein 2 crore keys ke liye ~25 levels lagte (log₂ 2.2 crore ≈ 24.4). Upar ke 1–2 levels (root aur uske bachche) itne hot hain ki hamesha buffer pool mein rehte hain, toh ek point lookup mein worst case 1–2 disk reads. Secondary index ki leaves mein entries chhoti hoti hain (key + primary key), toh ek leaf mein sainkdon entries aati hain aur tree aur bhi chhota.

::: tip
Interview mein ye one-liner yaad rakho: "B+tree ka fan-out ~1,000 hai, isliye billions of rows bhi 3–4 levels mein aa jaati hain, aur upar ke levels RAM mein cached rehte hain. Point lookup ≈ ek ya do disk reads."
:::

### Lookup, range scan, insert

**Point lookup** (`WHERE id = 57`): root page padho, usme binary search karo (40 ≤ 57 < 80), beech wale child pe jao, leaf tak pahuncho, row mil gayi.

**Range scan** (`WHERE id BETWEEN 50 AND 150`): pehle 50 wali leaf tak jao (point lookup ki tarah), phir **leaf links** pakad ke aage chalte jao jab tak 150 cross na ho. Upar ke levels dobara chhune ki zaroorat nahi. Isi wajah se B+tree range queries, `ORDER BY` aur "latest 20 orders of user 42" jaise queries mein bahut achha hai.

**Insert** (`id = 65`):

1. Sahi leaf dhoondo (40–79 wali).
2. Page mein jagah hai? Key ko sorted position pe daal do. Done. Ye **in-place update** hai: wahi page modify hua.
3. Page full hai? **Page split**: naya page allocate karo, aadhi entries usme shift karo, aur parent mein ek nayi separator key jodo. Parent bhi full ho toh wo bhi split. Root split ho toh tree ki height ek badh jaati hai: B-tree **upar se** badhta hai, isliye hamesha balanced rehta hai.

**Delete**: entry hatao. Page bahut khaali ho jaaye toh engine pages merge kar sakta hai, par zyada tar engines ye lazily karte hain.

### Page splits, fill factor aur fragmentation

Inserts ka **order** bahut matter karta hai:

- **Sequential keys** (auto-increment `id`): har naya insert sabse right wali leaf pe jaata hai. Page bharta hai, naya page shuru, purana page lagbhag full chhoda. MySQL docs ke hisaab se InnoDB har page mein ~1/16 jagah future ke liye chhodta hai, toh sequential inserts mein pages ~15/16 full rehte hain.
- **Random keys** (UUIDv4, email, hash): insert kisi bhi beech wali leaf pe girta hai. Full page beech se split hota hai, dono halves aadhe khaali. Pages ~50–70% full, zyada pages, zyada I/O, buffer pool mein kam useful data. Isko **fragmentation** kehte hain.

**Fill factor** ek knob hai jo batata hai ki page ko kitna bharna hai: Postgres mein B-tree index ka default `fillfactor` 90 hai (10% jagah future inserts/updates ke liye), tables ka 100. Fragmented index ko theek karne ke liye `REINDEX` (Postgres) ya `OPTIMIZE TABLE` (MySQL) jaisi maintenance hoti hai.

### Crash safety: WAL (write-ahead log)

In-place update khatarnak hai. Socho 16 KB page likhte waqt beech mein bijli chali gayi: aadha page naya, aadha purana (**torn page**). Ya transaction ne 5 pages badle aur sirf 3 disk tak pahunche. Database corrupt.

Fix: **Write-Ahead Log**. Rule simple hai: **page badalne se pehle, badlav ka record ek append-only log mein likho aur use disk pe pakka (fsync) karo**.

```mermaid
sequenceDiagram
    participant C as Client
    participant E as DB engine
    participant W as WAL on disk
    participant B as Buffer pool in RAM
    participant D as Data pages on disk
    C->>E: UPDATE accounts SET balance = 500
    E->>W: append redo record + fsync
    E->>B: change page in RAM, mark dirty
    E-->>C: COMMIT OK
    Note over B,D: later, at checkpoint
    B->>D: write dirty pages
```

- Commit tab "OK" hota hai jab WAL record disk pe hai. Data page baad mein, aaram se (checkpoint pe) likha jaata hai, aur ek page ke kai changes ek hi write mein chale jaate hain.
- Crash ke baad: last checkpoint se WAL **replay** karo, saare committed changes wapas aa jaate hain.
- WAL khud sequential append hai, isliye fast. Yahan bhi wahi "random ko sequential banao" wala funda.
- Postgres mein isko WAL kehte hain, InnoDB mein **redo log**.
- Torn pages ke liye extra suraksha: InnoDB ka **doublewrite buffer** (page pehle ek alag area mein likho, phir asli jagah), aur Postgres ka `full_page_writes` (checkpoint ke baad page ke pehle change pe poora page image WAL mein).

WAL ka ek bonus: replication. Replicas ko yahi log stream bhej do, wo replay kar lete hain ([hld-10](#/topic/hld-10)).

### B-tree mein write amplification

**Write amplification** = disk pe actually likhe gaye bytes ÷ application ne jitne bytes likhne ko kaha.

Ek 100-byte row update ka hisaab InnoDB mein:

- WAL / redo log mein record.
- Checkpoint pe poora **16 KB page**.
- Doublewrite buffer mein us page ki ek aur copy.

Yaani 100 bytes ke badle 32 KB+ disk writes, 300x se bhi zyada. Real life mein batching isse kam karti hai (ek page pe 50 updates checkpoint se pehle aaye toh page ek hi baar likha gaya), par jab updates **random pages** pe phaile hon tab ye cost poori lagti hai. Har extra secondary index bhi ek aur tree hai jisko update karna padta hai.

### Clustered vs heap: InnoDB vs Postgres

Dono B-tree use karte hain, par table ko alag tarah rakhte hain. (Composite aur covering index ki detail SQL track ke [sql-12](#/topic/sql-12) mein hai.)

**InnoDB: table hi B+tree hai (clustered index).**

- Primary key ka B+tree hi table hai; leaf pages mein **poori row** hoti hai, primary key ke order mein.
- Secondary index ki leaf mein `(secondary key, primary key value)` hota hai. Toh `WHERE email = ?` pehle email index walk karta hai, primary key nikaalta hai, phir **doosra walk** clustered index mein row ke liye. Covering index ho toh doosra walk bach jaata hai.
- Primary key range scans bahut fast (rows physically saath hain).

**Postgres: table ek heap hai, har index secondary hai.**

- Table pages mein rows kisi khaas order mein nahi (heap). Primary key index bhi ek normal B-tree hai jo `key → (page, slot)` yaani row ka physical address (TID) deta hai.
- **MVCC**: `UPDATE` purani row ko overwrite nahi karta, **naya version** likhta hai. Purana version "dead" ho jaata hai jab tak **VACUUM** (autovacuum) usse saaf na kare.
- Naya version naye address pe hai, toh in principle **har index** ko update karna padega, chahe indexed column badla bhi na ho. Iska optimization **HOT update** (Heap-Only Tuple): agar koi indexed column nahi badla aur same page mein jagah hai, toh index update skip.

| | InnoDB (clustered) | Postgres (heap) |
|---|---|---|
| Row kahan | Primary key B+tree ki leaf mein | Heap pages mein |
| Secondary index kya store karta hai | Primary key value | Row ka physical address (TID) |
| Secondary index se lookup | Do tree walks (covering na ho toh) | Index walk + heap fetch |
| Update | In place (purana version undo log mein) | Naya row version; HOT na ho toh har index update |
| Cleanup | Purge thread (undo log) | VACUUM |
| Primary key ka size matter karta hai? | Haan, har secondary index mein copy hota hai | Kam |

Uber ne 2016 ke ek famous engineering blog mein Postgres se MySQL pe move karne ka ek bada reason yahi bataya tha: bahut saare indexes wali tables pe updates ka write amplification aur us waqt ki replication ki dikkatein. Postgres ne tab se kaafi sudhaar kiye hain; point ye hai ki engine ka design real systems ke faisle badalta hai.

### UUID primary key ka trap

Classic follow-up: "MySQL mein UUID primary key lagaya, inserts slow kyun ho gaye?"

- **UUIDv4 random hai.** InnoDB mein table hi primary key ka B+tree hai, toh har naya row ek **random leaf** pe jaata hai. Har jagah page splits, pages aadhe khaali, aur poora index "hot" ban jaata hai: working set buffer pool se bada, cache misses, disk reads.
- **Size**: 16 bytes (aur agar `CHAR(36)` string mein rakha toh 36+ bytes) har secondary index mein copy hota hai. Indexes mote, kam entries per page.

Fix:

1. `BIGINT AUTO_INCREMENT` (single DB ke liye simplest).
2. **Time-ordered IDs**: **UUIDv7** (RFC 9562, 2024 mein standard; shuru ke bits timestamp hain, toh naye IDs hamesha "right side" pe jaate hain), ULID, ya Snowflake-style IDs ([hld-17](#/topic/hld-17)). Postgres 18 mein built-in `uuidv7()` function bhi aa gaya hai.
3. UUID ko `BINARY(16)` / native `uuid` type mein store karo, string mein nahi.

Postgres mein table heap hai, toh table ko farak kam padta hai, par primary key **index** ko wahi random-insert problem hoti hai. Toh wahan bhi UUIDv7 better hai.

::: interview
"UUID primary key slow kyun?" ka 20-second jawab: "InnoDB mein table primary key ka clustered B+tree hai. Random UUIDv4 har insert ko random leaf pe bhejta hai: page splits, half-empty pages, buffer pool misses. Aur 16-byte PK har secondary index mein copy hota hai. Main time-ordered ID lunga, jaise UUIDv7 ya Snowflake, jo right-most leaf pe append hota hai, aur binary mein store karunga."
:::

## LSM tree: likho tez, padho smart

**LSM tree** (Log-Structured Merge tree) ka idea 1996 ke ek paper (O'Neil aur saathi) se aaya, aur Google ke **Bigtable** paper (2006) ne memtable + SSTable wala design mainstream kar diya. Philosophy ek line mein: **"Disk pe kabhi kuch overwrite mat karo. Naya data likho, purana background mein merge karke saaf karo."**

### Write path

1. **WAL (commit log) mein append**: crash safety ke liye, sequential write.
2. **Memtable mein insert**: RAM mein ek **sorted** structure (usually skip list). Write yahin "complete" ho jaata hai.
3. Memtable bhar gaya (jaise RocksDB ka default `write_buffer_size` 64 MB)? Wo **immutable** ban jaata hai, naya memtable shuru, aur background thread usko disk pe ek **SSTable** (Sorted String Table) file ke roop mein flush kar deta hai. Ek bada, sequential write.
4. Flush ke baad us memtable ka WAL hissa delete kiya ja sakta hai.

```mermaid
flowchart LR
    W["write key, value"] --> WAL["WAL: append"]
    W --> M["Memtable: sorted, in RAM"]
    M -->|"full: flush"| L0["L0: SSTables"]
    L0 -->|compaction| L1["L1"]
    L1 -->|compaction| L2["L2: about 10x bigger"]
```

Dhyan do write path mein kya **nahi** hai: koi disk read nahi, koi purana page dhoondhna nahi, koi in-place update nahi. **Update** = naye version ka ek aur write (newer sequence number ke saath). **Delete** = ek **tombstone** ka write. Isliye LSM pe writes itne sasta hain.

### SSTable ke andar

SSTable ek immutable file hai jisme key-value pairs **key ke order mein** hote hain:

- **Data blocks**: sorted entries, chhote blocks mein (RocksDB mein default ~4 KB).
- **Index block**: har data block ki pehli (ya aakhri) key. Ye **sparse index** hai, har key ka nahi, har block ka. Lookup: index mein binary search → sahi block → us block mein dhoondho.
- **Bloom filter block**: is file mein kaunsi keys "ho sakti hain".
- **Footer**: metadata.

File kabhi modify nahi hoti: bas banti hai, padhi jaati hai, aur compaction ke baad delete hoti hai. Immutable files ke saath concurrency, caching, backup (file copy karo) aur replication sab aasaan hai.

### Read path

`get(key)`:

1. Active memtable mein dekho.
2. Immutable memtables (jo flush ho rahe hain) mein dekho.
3. SSTables mein, **newest se oldest**. Jo version pehle mila wahi sabse naya hai, wahin ruk jao. Tombstone mila toh jawab "not found".

Har SSTable pe pehle **Bloom filter** check: "ye key is file mein **pakka nahi** hai" bol diya toh file skip, bina disk read ke. Bloom filter kabhi "hai" bolta hai jab nahi hai (false positive), par kabhi "nahi" nahi bolta jab hai. ~10 bits per key pe false positive rate ~1% hota hai. (Bloom filter ka andar ka math [hld-23](#/topic/hld-23) mein.) "Ho sakta hai" aaya toh sparse index se ek block padho, jo aksar **block cache** (RAM) mein mil jaata hai.

**Range scan** mehenga hai: key range memtable aur bahut saari SSTables mein phaili ho sakti hai, toh engine sabke iterators kholta hai aur unhe **k-way merge** karta hai (DSA ka "merge k sorted lists", newest version jeetega). Bloom filters range ke liye kaam nahi aate.

Sabse bura case: aisi key jo exist hi nahi karti, ya bahut purani hai. Engine ko kai levels chhaanne padte hain. Isko **read amplification** kehte hain, aur isse kam rakhne ka hathiyar hai compaction.

### Compaction

Bina compaction ke SSTables ka dher lagta jaayega: reads slow (har read zyada files dekhega), aur disk pe purane versions aur tombstones jagah khaate rahenge. **Compaction** = kuch SSTables uthao, unhe merge-sort karo (sab already sorted hain, toh ye sasta merge hai), har key ka sirf newest version rakho, jo tombstones ab safe hain unhe phenko, nayi files likho, purani delete.

Do main strategies:

**Size-tiered (STCS)**: lagbhag same size ki kuch SSTables (jaise 4) jama hui, unhe merge karke ek badi file. Phir 4 badi files ek aur badi mein.

- Write amplification **kam** (har data kam baar dobara likha jaata hai).
- Read pe zyada files dekhni padti hain (same key kai files mein ho sakti hai).
- Space amplification **zyada**: ek key ke purane versions alag files mein pade rehte hain, aur bada merge karte waqt temporarily kaafi extra disk chahiye (worst case lagbhag double).
- Cassandra mein saalon tak default yahi raha.

**Leveled (LCS)**: data levels mein. L0 mein flush hui files (inki key ranges overlap kar sakti hain). L1, L2, ... har level pichle se ~10x bada, aur **ek level ke andar files ki key ranges overlap nahi karti**. Compaction ek file ko agle level ki overlapping files ke saath merge karta hai.

- Read: L0 ke baad har level mein **zyada se zyada ek file** dekhni hai. Reads predictable.
- Space amplification **kam** (~10% extra), kyunki ~90% data aakhri level mein hai.
- Write amplification **zyada**: ek key har level se guzarte waqt dobara likhi jaati hai, aur har baar ~10x data ke saath merge hoti hai. Roughly 10–30x total, workload pe depend.
- LevelDB aur RocksDB ka default.

| | Size-tiered | Leveled |
|---|---|---|
| Write amplification | Kam | Zyada |
| Read amplification | Zyada | Kam |
| Space amplification | Zyada | Kam |
| Best for | Write-heavy, reads kam | Read-heavy ya mixed, updates zyada |

Do aur naam jaan lo: **Time-window compaction (TWCS)** Cassandra mein time-series + TTL data ke liye (har time window ki files alag, expire hone pe poori file drop, merge ki zaroorat hi nahi), aur Cassandra 5 ki **Unified Compaction Strategy (UCS)** jo tiered aur leveled ke beech tune ki ja sakti hai.

### Tombstones: delete turant nahi hota

LSM mein delete ek **write** hai: tombstone. Purani value abhi bhi purani SSTables mein padi hai, aur tombstone ko tab tak zinda rehna padega jab tak compaction usko un saari purani files ke saath merge na kar le. Pehle tombstone hata diya toh purani value "wapas zinda" ho jaayegi.

Distributed systems mein ek aur parat: Cassandra mein tombstones kam se kam `gc_grace_seconds` (default 10 din) tak rakhe jaate hain, taaki koi replica jo delete ke waqt down tha, repair ke through delete seekh le. Warna wo replica purani value ko "sahi" maan ke wapas phaila deta (**zombie data**).

Practical nuksaan: jo table queue ki tarah use ho (insert, padho, delete), usme tombstones ka dher lagta hai, aur har read hazaron tombstones scan karta hai. Cassandra ek limit ke baad warning aur phir query failure tak deta hai. Isliye "Cassandra ko queue mat banao" ek famous anti-pattern hai.

### Write stalls

Compaction background mein chalta hai, par free nahi hai: CPU aur disk I/O khaata hai. Agar writes itni tez aa rahi hain ki compaction peeche reh gaya, toh L0 mein files jama hoti jaati hain aur reads bigadne lagte hain. Isse bachne ke liye RocksDB pehle writes ko **slow** karta hai, aur phir bhi na sambhle toh **rok deta hai** (write stall). Lesson: LSM capacity planning mein sirf ingestion nahi, **compaction ka I/O aur CPU** bhi gino, aur heavy compaction ke waqt p99 latency mein spikes expect karo.

### Kaun LSM use karta hai

| System | Note |
|---|---|
| **RocksDB** | Meta ka embedded key-value library (LevelDB ka fork). Bahut saare systems ke neeche engine |
| **LevelDB** | Google ka original embedded LSM library |
| **Cassandra / ScyllaDB** | Commit log + memtable + SSTables. ScyllaDB Cassandra-compatible C++ rewrite hai |
| **HBase / Bigtable** | Bigtable paper ne ye design popular kiya; HBase uska open-source cousin |
| **CockroachDB** | Pebble (Go mein likha, RocksDB-inspired) |
| **TiKV (TiDB ka storage)** | RocksDB |
| **YugabyteDB** | DocDB, RocksDB ka modified version |
| **MyRocks** | MySQL with RocksDB engine; Meta ne isse space aur write savings ke liye use kiya |

DynamoDB ke internal storage details publicly poori tarah documented nahi hain, toh interview mein uske engine pe claims mat karna. Aur Kafka "log" hai, LSM tree nahi: wo compaction ke bina append-only segments rakhta hai (log compaction ek alag, key-based feature hai).

## Teen amplifications aur RUM conjecture

Storage engines ko compare karne ki common language:

| Amplification | Matlab | Kahan dikhta hai |
|---|---|---|
| **Write** | Disk pe likhe bytes ÷ app ke bytes | B-tree: poora page + WAL + doublewrite. LSM: compaction mein data baar baar dobara likhna |
| **Read** | Ek query ke liye kitni disk reads | B-tree: tree ki height (~1–2 cache ke baad). LSM: kai SSTables / levels (Bloom filters aur cache se kam) |
| **Space** | Disk usage ÷ asli data size | B-tree: half-empty pages (fragmentation). LSM: purane versions + tombstones, compaction ka temporary space |

**RUM conjecture** (2016 ka ek research paper): koi bhi access method **Read** overhead, **Update** overhead aur **Memory/space** overhead, teeno ko ek saath minimum nahi kar sakta. Do ko optimize karoge toh teesra bigdega. B-tree reads aur space ke liye tune hai aur updates mein random I/O deta hai; LSM updates ke liye tune hai aur reads/space ko compaction aur Bloom filters se manage karta hai. Leveled vs size-tiered bhi isi triangle ke andar ka choice hai.

## B-tree vs LSM: head-to-head

| | B-tree (InnoDB, Postgres) | LSM (RocksDB, Cassandra) |
|---|---|---|
| Write pattern | Random in-place page updates (+ WAL) | Sequential appends + background compaction |
| Write throughput | Achha, random-write heavy load pe limit | Bahut high, sustained ingestion ke liye best |
| Point read | Predictable: tree height, cached upper levels | Memtable + kai SSTables; Bloom filters aur cache se fast, par worst case zyada |
| Range scan | Bahut achha (linked leaves) | Theek, par kai files merge karni padti hain |
| Space efficiency | Fragmentation se pages half-empty ho sakte hain | Leveled mein compact; versions/tombstones extra jagah |
| Latency predictability | Zyada stable | Compaction ke waqt spikes, write stalls ka risk |
| Updates / deletes | In place, turant | Naya version / tombstone, cleanup baad mein |
| SSD friendliness | Chhote random writes | Bade sequential writes, compression achhi |
| Best for | OLTP, transactions, read-heavy, range queries (orders, payments, bookings) | Write-heavy: logs, events, metrics, chat messages, IoT, time-series |

::: note
Ye "B-tree reads ke liye, LSM writes ke liye" ek achha starting rule hai, law nahi. Modern B-tree engines kaafi writes sambhal lete hain, aur achhe tuned LSM (Bloom filters, block cache, leveled compaction) reads mein bhi fast hain. Real decision mein apne workload pe benchmark karo, aur interview mein ye nuance ek line mein bol do.
:::

## Toy LSM in Java

Concept pakka karne ke liye ek chhota sa in-memory LSM. Disk nahi, WAL nahi, Bloom filter nahi, par write path, read path, tombstones aur compaction ka logic bilkul wahi hai:

```java
import java.util.*;

/** Toy LSM tree: a mutable memtable plus immutable sorted segments ("SSTables"), newest first. */
class ToyLsm {
    // A real engine stores a record type flag; a magic value keeps the toy short.
    private static final String TOMBSTONE = "__TOMBSTONE__";

    private final int memtableLimit;
    private TreeMap<String, String> memtable = new TreeMap<>();
    private final List<NavigableMap<String, String>> segments = new ArrayList<>(); // index 0 = newest

    ToyLsm(int memtableLimit) {
        this.memtableLimit = memtableLimit;
    }

    void put(String key, String value) {
        // A real engine appends to the WAL first, for crash safety.
        memtable.put(key, value);
        if (memtable.size() >= memtableLimit) flush();
    }

    void delete(String key) {
        put(key, TOMBSTONE);                          // a delete is just another write
    }

    String get(String key) {
        String v = memtable.get(key);
        for (int i = 0; v == null && i < segments.size(); i++) {
            v = segments.get(i).get(key);             // a real engine checks a Bloom filter first
        }
        return TOMBSTONE.equals(v) ? null : v;        // newest version wins; tombstone = not found
    }

    /** Range scan [from, to): merge every source, newer values overwrite older ones. */
    SortedMap<String, String> scan(String from, String to) {
        TreeMap<String, String> merged = new TreeMap<>();
        for (int i = segments.size() - 1; i >= 0; i--) {          // oldest first
            merged.putAll(segments.get(i).subMap(from, true, to, false));
        }
        merged.putAll(memtable.subMap(from, true, to, false));    // newest last
        merged.values().removeIf(TOMBSTONE::equals);
        return merged;
    }

    /** Freeze the memtable into a new immutable segment (the "flush to SSTable" step). */
    void flush() {
        if (memtable.isEmpty()) return;
        segments.add(0, Collections.unmodifiableNavigableMap(memtable));
        memtable = new TreeMap<>();
    }

    /** Merge all segments into one. Nothing older is left, so tombstones can be dropped. */
    void compact() {
        TreeMap<String, String> merged = new TreeMap<>();
        for (int i = segments.size() - 1; i >= 0; i--) merged.putAll(segments.get(i));
        merged.values().removeIf(TOMBSTONE::equals);
        segments.clear();
        if (!merged.isEmpty()) segments.add(Collections.unmodifiableNavigableMap(merged));
    }

    int segmentCount() {
        return segments.size();
    }

    public static void main(String[] args) {
        ToyLsm db = new ToyLsm(2);
        db.put("user:1", "Asha");
        db.put("user:2", "Ravi");                    // memtable full -> flushed as a segment
        db.put("user:1", "Asha K");                  // newer version; the old one stays on "disk"
        db.delete("user:2");                         // tombstone; memtable full -> second segment
        System.out.println(db.get("user:1"));        // Asha K
        System.out.println(db.get("user:2"));        // null, the tombstone shadows Ravi
        System.out.println(db.scan("user:0", "user:9")); // {user:1=Asha K}
        System.out.println(db.segmentCount());       // 2
        db.compact();
        System.out.println(db.segmentCount());       // 1: old Asha, Ravi and the tombstone are gone
    }
}
```

Code padhte waqt teen cheezein note karo:

- `get` newest se oldest jaata hai aur **pehla match** lautata hai. Isi liye update ke liye purana data dhoondhna nahi padta.
- `delete` sirf ek write hai. Tombstone ko compaction se pehle hata dete toh `get("user:2")` purana "Ravi" lauta deta: zombie data, live.
- `compact` sab segments merge karta hai, isliye tombstones phenkna safe hai. Asli engine mein compaction sirf kuch files merge karta hai; tab tombstone tabhi gir sakta hai jab koi aur purani file us key ko na rakhti ho.

## Row vs column storage

Ab tak ki saari baatein **row-oriented** storage ki thi: ek row ke saare columns disk pe saath. OLTP ke liye ye perfect hai: "order 9876 ki poori details do" ek jagah se mil jaati hain.

Analytics ka sawaal alag hai: "pichle 90 din mein har city ka total revenue". Ye query 50 columns wali table ke sirf 3 columns (`city`, `amount`, `order_date`) chahti hai, par crore rows ke. Row store mein har row ke saare 50 columns padhne padenge. **Column store** har column ko alag rakhta hai:

| | Row store (OLTP) | Column store (OLAP) |
|---|---|---|
| Disk pe layout | Row ke saare columns saath | Har column alag |
| Best query | Ek ya kuch rows, saare columns | Bahut rows, kuch columns, aggregates |
| Compression | Theek | Bahut achhi (same type ki values: dictionary, run-length, delta) |
| Single row insert/update | Sasta | Mehenga, isliye batch mein load karo |
| Examples | Postgres, MySQL, Oracle | Parquet / ORC files, ClickHouse, Amazon Redshift, BigQuery, Snowflake, Apache Druid / Pinot |

Mazedaar connection: ClickHouse ka MergeTree engine LSM jaisa sochta hai: har insert ek naya sorted "part" banata hai aur background mein parts merge hote hain. HLD mein jab bhi "analytics dashboard", "ad click aggregation" ya "metrics over months" aaye, bolo ki ye OLTP database pe nahi, ek columnar store / data warehouse pe chalega, aur data wahan stream (Kafka) ya batch se jaayega.

## In-memory stores: Redis

Redis saara data **RAM** mein rakhta hai, toh read path mein disk hai hi nahi: sub-millisecond latency. Durability ke liye do options hain, aur dono is chapter ke ideas hain: **RDB snapshots** (time time pe poore dataset ka point-in-time dump) aur **AOF** (append-only file: har write command log mein append, default `appendfsync everysec`, aur file badi ho toh background **rewrite**, yaani compaction). Trade-off: RAM mehenga hai, dataset RAM mein fit hona chahiye (ya cluster mein shard), aur everysec fsync pe crash mein ~1 second tak ka data ja sakta hai. Redis ki detail Misc track mein aur caching [hld-13](#/topic/hld-13) mein.

## Interview angle

Design interviews mein storage engine ka knowledge **database choice ko justify** karne mein kaam aata hai:

| Workload | Choice | Ek line ka reason |
|---|---|---|
| Chat messages (WhatsApp, Discord) | Cassandra / ScyllaDB | Write-heavy append, `(chat_id, message_time)` pe range reads, LSM sequential writes |
| Metrics, logs, IoT, events | LSM-based store ya time-series DB | Bahut high ingestion, TTL se purana data drop (TWCS) |
| Payments, ledger, bookings | Postgres / MySQL (B-tree) | Transactions, constraints, range queries, predictable reads |
| User profiles, catalog (read-heavy) | B-tree RDBMS ya document store + cache | Reads dominate, point lookups |
| Analytics, dashboards | Columnar warehouse (ClickHouse, BigQuery) | Kuch columns, bahut rows, aggregates |

Real example: Discord ne messages pehle MongoDB se Cassandra pe, aur baad mein (2022–23) Cassandra se ScyllaDB pe move kiye, aur unke engineering blog mein compaction, tombstones aur hot partitions jaise issues ki khul ke baat hai. Interview mein aise real references credibility dete hain.

**Common follow-ups aur unke short jawab:**

1. **"Cassandra mein reads writes se slow kyun?"** Write = WAL append + memtable. Read = memtable + kai SSTables check, newest version dhoondhna, tombstones skip karna. Bloom filters, block cache aur leveled compaction se isse kam karte hain.
2. **"LSM mein delete kaise hota hai?"** Tombstone write hota hai; data compaction ke baad hi physically jaata hai (Cassandra mein `gc_grace_seconds` ke baad).
3. **"B-tree range queries mein achha kyun?"** Leaves sorted aur linked hain: pehli key tak ek walk, phir sequential leaf scan.
4. **"WAL kya hai, kyun chahiye?"** Page badalne se pehle change ka sequential log fsync karo; crash ke baad replay. Commit fast (sirf log), pages baad mein.
5. **"Write amplification kya hai?"** Disk bytes ÷ app bytes. B-tree mein poora page + WAL; LSM mein compaction rewrites.
6. **"UUID primary key slow kyun?"** Random inserts → page splits, half-empty pages, cache misses, bade secondary indexes. UUIDv7 / Snowflake lo.

::: interview
Database choose karte waqt ek line mein **workload → engine → database** bolo: "Ye write-heavy append workload hai, read pattern `chat_id` ke andar time range hai. LSM engine pe writes sequential appends hain, isliye Cassandra; partition key `chat_id`, clustering key `message_time`." Ye ek line interviewer ko batati hai ki tum buzzword se nahi, mechanism se choose kar rahe ho.
:::

::: interview
Trade-off bhi khud bolo, bina pooche: "LSM ki keemat compaction hai: background I/O, p99 latency spikes, aur tombstones ka dhyan. Isliye is table ko queue ki tarah use nahi karenge, aur disk capacity compaction headroom ke saath plan karenge." Senior signal isi mein hai.
:::

## Quick recap

- Storage engine = disk pe data rakhne aur dhoondhne ka hissa. Do families: **B-tree** (update in place) aur **LSM** (append + merge).
- Disk pages mein kaam karti hai (Postgres 8 KB, InnoDB 16 KB). Random I/O sequential se mehenga, HDD pe bahut zyada, SSD pe kam par phir bhi. SSD overwrite nahi karta: erase blocks, GC, limited endurance.
- Simplest engine: append-only log + hash index (Bitcask). Fast writes, par keys RAM mein aur range queries nahi.
- **B+tree**: fan-out ~1,000, billions rows 3–4 levels mein, linked leaves se range scans. Inserts in place, full page pe split. Crash safety WAL se. Write amplification: poora page + WAL (+ doublewrite).
- InnoDB = clustered (table hi PK ka B+tree); Postgres = heap + MVCC + VACUUM, HOT updates. Random UUID PK = page splits; UUIDv7 / Snowflake lo.
- **LSM**: WAL → memtable → immutable SSTables → compaction. Writes sequential; reads memtable + SSTables newest-first, Bloom filters se files skip. Size-tiered = kam write amp; leveled = kam read aur space amp.
- Delete = tombstone, data compaction ke baad jaata hai. Compaction peeche reh gaya toh write stalls.
- Teen amplifications (read, write, space) aur RUM conjecture: teeno ek saath minimum nahi ho sakte.
- OLTP = row store, analytics = column store. Redis = RAM + snapshot/AOF.

::: card
@q Storage engine kya hota hai, aur B-tree vs LSM families mein basic farak kya hai?
@a Storage engine database ka wo hissa hai jo data disk pe likhta, dhoondhta aur crash ke baad sahi rakhta hai. B-tree family data ko sorted pages mein rakhti hai aur jagah pe hi update karti hai (Postgres, InnoDB, Oracle). LSM family kabhi overwrite nahi karti: writes memtable mein, phir immutable sorted files (SSTables), aur background compaction se merge (Cassandra, RocksDB, HBase). B-tree reads/range queries mein predictable, LSM writes mein bahut fast.
:::

::: card
@q Sequential I/O random I/O se fast kyun hai, aur SSD pe bhi ye kyun matter karta hai?
@a HDD pe random read ke liye head move aur disk rotation ka wait (~5–10 ms), sequential mein nahi; farak sau guna se zyada. SSD pe gap chhota hai, par SSD page likhta hai aur bade erase blocks mein mitata hai, overwrite nahi kar sakta. Chhote random writes se internal garbage collection aur write amplification badhta hai, drive ki life ghatti hai. Bade sequential writes SSD ke liye bhi sabse friendly hain, aur cloud disks IOPS limit bhi karte hain.
:::

::: card
@q Bitcask-style engine (append-only log + hash index) kaise kaam karta hai, aur uski limits kya hain?
@a Har write file ke end mein append, RAM ki HashMap mein key → offset. Read = ek hash lookup + ek seek. Update = naya append, delete = tombstone, background compaction purane versions hataata hai. Writes bahut fast. Limits: saari keys RAM mein fit honi chahiye, aur range queries nahi ho sakti kyunki hash index mein order nahi. In dono ke liye sorted structure chahiye: B-tree ya LSM.
:::

::: card
@q B+tree ki height itni kam kyun rehti hai? Math batao.
@a Har node ek disk page hai. InnoDB ka 16 KB page, internal entry ~14 bytes (8-byte key + pointer), toh fan-out ~1,170. 1 KB rows se leaf mein ~16 rows. Height 3 = 1,170² × 16 ≈ 2.2 crore rows, height 4 ≈ 2,500 crore. Upar ke levels buffer pool mein cached rehte hain, toh point lookup mein ~1–2 disk reads. Binary tree ko 2 crore keys ke liye ~25 levels lagte.
:::

::: card
@q B+tree aur B-tree mein kya farak hai, aur B+tree range scan mein achha kyun hai?
@a B+tree mein internal nodes sirf keys + child pointers rakhte hain (sirf navigation), saara data leaves mein hota hai, aur leaves linked list ki tarah jude hote hain. Isliye fan-out zyada (internal nodes mein data nahi) aur range scan seedha: pehli key tak ek walk, phir leaf links pe sequential chalo. Plain B-tree mein data internal nodes mein bhi hota hai, toh range scan ke liye tree mein upar-neeche jaana padta.
:::

::: card
@q Page split kya hai, aur random keys se fragmentation kyun hota hai?
@a Insert ke liye leaf page full ho toh engine naya page banata hai, aadhi entries shift karta hai aur parent mein separator key jodta hai; root split se height badhti hai. Sequential keys (auto-increment) hamesha right-most leaf pe jaati hain, pages lagbhag full rehte hain (InnoDB ~15/16). Random keys (UUIDv4) beech ke pages split karti hain, pages ~50–70% full: zyada pages, zyada I/O, kam useful cache. Fill factor (Postgres B-tree default 90) future inserts ke liye jagah chhodta hai.
:::

::: card
@q WAL (write-ahead log) kya hai aur kyun zaroori hai?
@a Rule: data page badalne se pehle change ka record ek append-only log mein likho aur fsync karo. Commit tab OK jab log disk pe hai; dirty pages baad mein checkpoint pe likhe jaate hain. Crash ke baad last checkpoint se WAL replay karke committed changes wapas. Fayde: commit fast (sirf sequential log write), torn/partial writes se bachav, aur wahi log replication ke liye stream hota hai. Postgres mein WAL, InnoDB mein redo log.
:::

::: card
@q B-tree mein write amplification kahan se aata hai?
@a Ek chhote row change ke liye: WAL record, checkpoint pe poora page (InnoDB 16 KB), InnoDB ke doublewrite buffer mein page ki ek aur copy (Postgres mein checkpoint ke baad pehle change pe full page image WAL mein). Har secondary index bhi ek aur tree hai jo update hota hai. Batching (ek page ke kai changes ek write mein) madad karta hai, par random pages pe phaile updates mehenge rehte hain.
:::

::: card
@q InnoDB clustered index aur Postgres heap mein kya farak hai?
@a InnoDB mein table hi primary key ka B+tree hai; leaves mein poori row. Secondary index primary key value store karta hai, toh secondary lookup = do tree walks (covering index na ho toh). Postgres mein table ek unordered heap hai; har index (PK bhi) row ka physical address (TID) deta hai. MVCC ki wajah se update naya row version banata hai, isliye HOT update na ho toh saare indexes update hote hain, aur dead versions VACUUM saaf karta hai.
:::

::: card
@q MySQL mein UUID primary key se inserts slow kyun hote hain? Fix kya hai?
@a InnoDB table PK ka clustered B+tree hai. UUIDv4 random hai, toh har insert random leaf pe: page splits, half-empty pages, poora index hot, buffer pool misses. Aur 16-byte (string mein 36-byte) PK har secondary index mein copy hota hai. Fix: auto-increment BIGINT, ya time-ordered ID: UUIDv7 (RFC 9562), ULID, Snowflake, jo right-most leaf pe append hote hain; aur UUID ko BINARY(16)/native type mein rakho.
:::

::: card
@q LSM tree ka write path step by step batao.
@a (1) Record WAL/commit log mein append (durability). (2) RAM ke sorted memtable (usually skip list) mein insert; write yahin complete. (3) Memtable full (jaise 64 MB) → immutable, naya memtable shuru, background mein flush ek immutable SSTable file ke roop mein (bada sequential write). (4) Flush ke baad wo WAL hissa hata sakte hain. Koi disk read nahi, koi in-place update nahi; update = naya version, delete = tombstone.
:::

::: card
@q LSM mein read kaise hota hai, aur Bloom filter kya role nibhata hai?
@a Memtable → immutable memtables → SSTables newest se oldest; pehla mila version sabse naya hai, tombstone mila toh not found. Har SSTable ka Bloom filter batata hai ki key "pakka nahi hai" ya "ho sakti hai"; "pakka nahi" pe file bina disk read skip. ~10 bits/key pe ~1% false positives. "Ho sakti hai" pe sparse index se ek block padho, jo aksar block cache mein milta hai. Range scans ke liye kai files ka k-way merge, Bloom filter madad nahi karta.
:::

::: card
@q Compaction kya hai? Size-tiered vs leveled compare karo.
@a Compaction kuch SSTables ko merge-sort karke har key ka newest version rakhta hai, overwritten values aur safe tombstones phenkta hai, nayi files likhta hai. Size-tiered: same size ki files milake badi file; write amplification kam, par read pe zyada files aur space amplification zyada (bade merge mein temporary extra disk). Leveled: har level ~10x bada, level ke andar ranges overlap nahi; read pe har level mein ek file, space ~10% extra, par write amplification zyada (roughly 10–30x). Cassandra ka purana default size-tiered, RocksDB/LevelDB ka leveled.
:::

::: card
@q LSM mein delete turant kyun nahi hota? Tombstone ka risk kya hai?
@a Delete ek tombstone ka write hai; purani value purani SSTables mein padi hai. Tombstone tab tak rakhna padta hai jab tak compaction use saare purane versions ke saath merge na kar le, warna purani value wapas dikhegi. Cassandra mein tombstone `gc_grace_seconds` (default 10 din) tak rehta hai taaki down replica repair se delete seekh le, warna zombie data. Risk: queue-jaisi tables (insert-read-delete) mein tombstones ka dher, reads hazaron tombstones scan karte hain, query fail tak ho sakti hai.
:::

::: card
@q Write stall kya hai aur kyun hota hai?
@a LSM mein compaction background mein CPU aur disk I/O khaata hai. Writes itni tez aayein ki compaction peeche reh jaaye, toh L0 mein files jama hoti hain aur reads bigadte hain. Engine (jaise RocksDB) protection ke liye pehle writes slow karta hai, phir rok deta hai: write stall. Isliye LSM capacity planning mein compaction ka I/O/CPU bhi gino, disk headroom rakho, aur compaction ke waqt p99 spikes expect karo.
:::

::: card
@q Read, write aur space amplification kya hain? RUM conjecture kya kehta hai?
@a Write amp = disk pe likhe bytes ÷ app ke bytes. Read amp = ek query ke liye disk reads. Space amp = disk usage ÷ asli data. RUM conjecture: Read, Update aur Memory/space overhead teeno ek saath minimum nahi ho sakte, do optimize karoge toh teesra bigdega. B-tree reads/space ke liye tune (random updates ki keemat), LSM updates ke liye (compaction, read checks ki keemat); leveled vs tiered bhi isi triangle ka choice hai.
:::

::: card
@q B-tree vs LSM: kab kya choose karoge?
@a B-tree (Postgres, MySQL): OLTP, transactions, read-heavy, range queries, predictable latency: payments, ledger, bookings, orders. LSM (Cassandra, RocksDB-based): write-heavy sustained ingestion: chat messages, events, logs, metrics, IoT, time-series. Nuance: modern B-trees bhi kaafi writes lete hain aur tuned LSMs reads mein fast hain, toh workload pe benchmark karo. LSM ki keemat: compaction I/O, p99 spikes, tombstones.
:::

::: card
@q Row store aur column store mein farak kya hai? Kab kaunsa?
@a Row store ek row ke saare columns saath rakhta hai: ek ya kuch rows ke saare columns chahiye (OLTP: "order 9876 do") toh best. Column store har column alag rakhta hai: bahut saari rows ke kuch columns pe aggregate (OLAP: "90 din ka city-wise revenue") mein sirf zaroori columns padhe jaate hain, compression bahut achha. Single-row writes mehenge, isliye batch load. Examples: Parquet/ORC, ClickHouse, Redshift, BigQuery, Snowflake.
:::

::: card
@q Redis data persist kaise karta hai, aur trade-off kya hai?
@a Data RAM mein, toh reads/writes sub-millisecond. Persistence: RDB snapshots (periodic point-in-time dump) aur AOF (har write command append-only log mein, default fsync har second, log badi ho toh background rewrite, yaani compaction). Trade-off: RAM mehenga, dataset RAM mein fit hona chahiye (ya cluster), aur everysec fsync pe crash mein ~1 second tak ka data ja sakta hai.
:::

::: quiz
@q InnoDB ka default page size kya hai?
@options
- 4 KB
- 8 KB
- 16 KB
- 64 KB
@answer 3
@explain InnoDB 16 KB pages use karta hai, Postgres 8 KB, SQLite 4 KB. Ek byte bhi badle toh disk pe poora page likha jaata hai.
:::

::: quiz
@q Ek B+tree mein internal page ka fan-out ~1,000 hai aur har leaf mein ~16 rows hain. 3 levels ka tree lagbhag kitni rows rakh sakta hai?
@options
- ~16,000
- ~1.6 crore (16 million)
- ~1,600 crore (16 billion)
- ~48,000
@answer 2
@explain Root ke ~1,000 children, unke ~1,000-1,000 children (leaves): ~10 lakh leaves × 16 rows ≈ 1.6 crore. Ek level aur jodo toh ~1,600 crore. Isliye billions rows bhi 3–4 levels mein aa jaati hain.
:::

::: quiz
@q Append-only log + in-memory hash index (Bitcask-style) engine kya **nahi** kar sakta?
@options
- Fast writes
- Ek disk seek mein point read
- Efficient range query, jaise "user:100 se user:200 tak"
- Crash ke baad recovery
@answer 3
@explain Hash index mein keys ka koi order nahi, toh range query ke liye poora index scan karna padta hai. Isi ke liye sorted structures (B-tree, LSM) chahiye. Saari keys RAM mein fit honi chahiye, ye uski doosri limit hai.
:::

::: quiz
@q Database "COMMIT OK" kab bolta hai, WAL use karne wale B-tree engine mein?
@options
- Jab saare modified data pages disk pe likh diye gaye
- Jab change ka record WAL mein disk pe fsync ho gaya
- Jab change buffer pool mein ho gaya, disk ki zaroorat nahi
- Jab agla checkpoint ho jaaye
@answer 2
@explain Commit ke liye sirf WAL record durable hona chahiye. Data pages baad mein checkpoint pe likhe jaate hain; crash hua toh WAL replay se changes wapas aa jaate hain.
:::

::: quiz
@q MySQL InnoDB table mein primary key UUIDv4 se UUIDv7 kiya. Inserts fast kyun ho gaye?
@options
- UUIDv7 chhota hai (8 bytes)
- UUIDv7 time-ordered hai, toh naye rows right-most leaf pe jaate hain aur random page splits band
- InnoDB UUIDv7 ko hash index mein rakhta hai
- UUIDv7 ke saath secondary indexes nahi bante
@answer 2
@explain UUIDv7 bhi 16 bytes hai, par shuru ke bits timestamp hain. Naye IDs badhte order mein aate hain, toh clustered B+tree mein inserts end pe append hote hain: kam page splits, full pages, hot pages buffer pool mein.
:::

::: quiz
@q LSM tree mein ek UPDATE kya karta hai?
@options
- Purani SSTable mein value overwrite karta hai
- Purani value padh ke, badal ke, wahi file dobara likhta hai
- Naye version ko memtable mein likhta hai; purana version baad mein compaction mein hatta hai
- Pehle tombstone likhta hai, phir purani file delete
@answer 3
@explain LSM kabhi overwrite nahi karta. Update bas ek naya write hai jiska sequence number naya hai; read newest version lautata hai, aur compaction purane versions ko phenk deta hai.
:::

::: quiz
@q LSM ke read path mein Bloom filter ne kisi SSTable ke liye "key nahi hai" bola. Iska matlab?
@options
- Key shayad hai, file padh ke confirm karo
- Key pakka us file mein nahi hai, file skip kar sakte ho
- Key delete ho chuki hai
- Key memtable mein hai
@answer 2
@explain Bloom filter false negative nahi deta: "nahi" ka matlab pakka nahi. Sirf "ho sakti hai" galat ho sakta hai (false positive), tab ek block read bekaar jaata hai.
:::

::: quiz
@q Leveled compaction ka size-tiered ke comparison mein sabse bada trade-off kya hai?
@options
- Reads slow, writes kam
- Read aur space amplification kam, par write amplification zyada
- Space amplification zyada, reads fast
- Koi trade-off nahi, leveled hamesha better hai
@answer 2
@explain Leveled mein har level ke andar key ranges overlap nahi karti, toh read pe har level mein ek file, aur ~90% data aakhri level mein hone se space kam. Keemat: data har level pe dobara likha jaata hai, write amplification zyada.
:::

::: quiz
@q Ek team Cassandra table ko job queue ki tarah use kar rahi hai (insert, process, delete). Kuch hafton mein reads bahut slow ho gaye. Sabse likely wajah?
@options
- Memtable bahut chhota hai
- Deletes tombstones bana rahe hain, aur reads ko hazaron tombstones scan karne pad rahe hain
- Bloom filters disable ho gaye
- WAL full ho gaya
@answer 2
@explain LSM mein delete ek tombstone write hai jo `gc_grace_seconds` aur compaction tak rehta hai. Queue pattern mein tombstones ka dher lagta hai aur har read unhe chhaanta hai. Ye famous anti-pattern hai; queue ke liye Kafka/SQS jaisa system lo.
:::

::: quiz
@q "Pichle 90 din ka city-wise revenue" jaisi analytics query crore rows pe chalani hai, table mein 50 columns hain. Kaunsa storage sabse sahi hai?
@options
- Row-oriented B-tree OLTP database
- Columnar store / data warehouse (jaise ClickHouse, BigQuery)
- Bitcask-style key-value store
- Redis
@answer 2
@explain Query bahut rows ke sirf kuch columns pe aggregate karti hai. Column store sirf wo columns padhta hai aur achhe compression ke saath; row store ko har row ke saare 50 columns padhne padte.
:::
