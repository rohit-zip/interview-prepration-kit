# Theory: Indexes (clustered, composite, covering) & EXPLAIN

Ab tak tumne queries **sahi** likhna seekha. Is chapter ka sawaal hai: query **tez** kaise ho? 28 employees wali table pe har query 1 ms mein chalti hai. 5 crore orders wali table pe wahi query 40 second le sakti hai, aur API timeout ho jaata hai. Farak lagbhag hamesha ek cheez ka hota hai: **index**.

SDE-2 interviews mein yeh topic teen jagah aata hai:

1. Seedha: "Clustered aur non-clustered index mein farak?", "Composite index `(a, b)` pe `WHERE b = ?` chalega?"
2. Debugging: "Yeh query slow hai, kaise dhoondhoge kyun?" Jawab: `EXPLAIN`.
3. System design mein: "Is table pe kaunse indexes banaoge?" ([hld-09](#/topic/hld-09) mein B-tree vs LSM dekha tha; yahan B-tree index ka practical use hai.)

::: note
Yeh theory chapter hai, graded exercises nahi hain. Par playground mein SQLite ka `EXPLAIN QUERY PLAN` chalta hai: koi bhi query ke aage `EXPLAIN QUERY PLAN` likho aur plan dekho. `CREATE INDEX ...;` aur query ek hi Run mein likho (har Run pe database fresh banta hai). Is chapter ke SQLite plans `company` schema pe asli mein chala ke liye gaye hain.
:::

## Index kya hai: kitaab ke peeche wala index

Bina index ke, `SELECT * FROM orders WHERE customer_id = 42` ke liye database ko **har row** padhni padti hai: isko **full table scan** (Postgres: `Seq Scan`, MySQL: `type = ALL`, SQLite: `SCAN`) kehte hain. 5 crore rows, sab disk se, sirf 6 matching rows ke liye.

Index ek **alag, sorted data structure** hai: `(customer_id → row ka pata)`. Kitaab ke peeche wale index jaisa: "B-tree ... page 214". Sorted hai, toh binary-search jaisa jump karke 42 tak pahuncho, wahan se row ka address lo, aur seedha row padho.

| | Full scan | Index lookup |
|---|---|---|
| Rows padhi | Saari N | ~log(N) index pages + sirf matching rows |
| 5 crore rows pe (approx) | Lakhon pages, seconds | 3–4 index pages + kuch rows, ~1 ms |
| Kab better | Jab zyada tar rows chahiye, ya table chhoti hai | Jab thodi rows chahiye (high selectivity) |

## B+tree: index andar se kaisa dikhta hai

Almost har relational database ka default index **B+tree** hai (Postgres, MySQL InnoDB, SQLite, Oracle, SQL Server).

```mermaid
flowchart TD
  R["Root: 40 | 80"] --> A["Internal: 10 | 25"]
  R --> B["Internal: 55 | 70"]
  R --> C["Internal: 90 | 120"]
  A --> L1["Leaf: 1..9"]
  A --> L2["Leaf: 10..24"]
  A --> L3["Leaf: 25..39"]
  L1 -.-> L2
  L2 -.-> L3
```

Teen baatein yaad rakho:

1. **Har node ek disk page hai** (Postgres 8 KB, InnoDB 16 KB, SQLite default 4 KB). Ek page mein sau-do sau keys aa jaati hain, toh tree bahut **chauda aur chhota** hota hai. Fanout ~500 ho toh 3 levels mein ~12.5 crore keys (500³), 4 levels mein arabon. Root aur upar ke levels aksar memory (buffer pool) mein rehte hain, toh ek lookup = 1–2 asli disk reads.
2. **Data sirf leaf mein**, aur leaves ek **linked list** mein jude hain. Isliye range query (`BETWEEN`, `>`, `ORDER BY`) tez hai: pehli key tak jump karo, phir leaves pe chalte jao.
3. **Keys sorted hain.** Isi se `=`, `<`, `>`, `BETWEEN`, `LIKE 'abc%'` (prefix), `ORDER BY`, `MIN/MAX` sab index se ho sakte hain. Aur isi se samajh aata hai ki `LIKE '%abc'` kyun nahi ho sakta (neeche).

Complexity: lookup O(log N), range scan O(log N + K) jahan K matching rows hain. Insert/delete bhi O(log N), par page split / merge ka kaam saath mein.

::: tip
Hash index (`=` ke liye O(1)) bhi hote hain (Postgres `USING HASH`, MySQL MEMORY engine), par woh range, sort aur prefix match nahi kar sakte. Isliye default B+tree hai. Doosre specialised types: Postgres **GIN** (JSONB, arrays, full-text), **GiST** (geo, ranges), **BRIN** (bahut badi, naturally ordered tables jaise time-series logs). Full-text search ka inverted index [hld-25](#/topic/hld-25) mein.
:::

## Clustered vs non-clustered (secondary) index

Yeh interview ka sabse common index sawaal hai, aur jawab database pe depend karta hai.

**Clustered index** = table ka data **khud** index ke order mein stored hai. Leaf node mein poori row hai. Isliye ek table pe **ek hi** clustered index ho sakta hai (data ko ek hi order mein rakh sakte ho).

**Secondary (non-clustered) index** = alag structure, leaf mein sirf indexed columns + row tak pahunchne ka **pointer**. Ek table pe kai ho sakte hain.

### MySQL InnoDB: table hi primary key ka B+tree hai

- InnoDB mein table **PK pe clustered** hoti hai. Leaf pages mein poori rows PK order mein.
- PK nahi diya? Toh pehla `UNIQUE NOT NULL` index clustered banta hai; woh bhi nahi toh InnoDB ek hidden 6-byte row id bana leta hai.
- **Secondary index ke leaf mein PK value hoti hai**, physical address nahi. Toh `WHERE email = ?` ke liye: email index mein dhoondho → PK mila → PK (clustered) index mein dobara dhoondho → row. Isko **double lookup** / bookmark lookup kehte hain.

```text
idx_email (secondary)               PRIMARY (clustered = the table)
 'a@x.com' -> PK 1042      ---->     PK 1042 -> (1042, 'a@x.com', 'Asha', 'Pune', ...)
 'b@y.com' -> PK 17        ---->     PK 17   -> (17,   'b@y.com', 'Bhanu', ...)
```

Do practical nateeje:

1. **PK chhota rakho.** Har secondary index mein PK copy hota hai. `BIGINT` (8 bytes) vs `CHAR(36)` UUID string (36 bytes): 5 secondary indexes pe yeh farak GBs ka hai.
2. **PK badhta hua (monotonic) rakho.** Auto-increment PK ke inserts hamesha tree ke right end pe jaate hain: pages bharte jaate hain, split kam. Random **UUID v4** PK har insert ko tree ke kisi random page mein daalta hai: page splits, aadhe khaali pages, cache misses. Isliye InnoDB mein UUID v4 PK insert-heavy tables pe slow hota hai. Fix: auto-increment / Snowflake id ([hld-17](#/topic/hld-17)), ya time-ordered **UUIDv7** (binary 16 bytes mein store karo).

### PostgreSQL: heap + saare indexes secondary

- Postgres mein table ek **heap** hai: rows kisi khaas order mein nahi, jahan jagah mili wahan.
- **Har** index (PK bhi) secondary hai, aur leaf mein row ka physical address (**TID / ctid** = page number + slot) hota hai. Lookup: index → TID → heap page.
- `CLUSTER table USING index` ek baar ke liye table ko index order mein re-write kar deta hai, par naye inserts us order ko maintain nahi karte. Toh Postgres mein "clustered index" jaisa permanent cheez nahi hai.
- UPDATE Postgres mein nayi row version likhta hai (MVCC, [chapter 14](#/topic/sql-14)), toh naya TID; har index update karna padta hai, jab tak **HOT update** na ho (koi indexed column nahi badla aur usi page mein jagah thi).

### SQLite: rowid tables

- Normal SQLite table ek B-tree hai jo **rowid** pe keyed hai, yaani rowid pe clustered. `INTEGER PRIMARY KEY` column rowid ka alias hai. Plan mein dikhega: `SEARCH employees USING INTEGER PRIMARY KEY (rowid=?)`.
- Secondary index ke leaf mein indexed columns + rowid. InnoDB jaisa hi double lookup.
- `CREATE TABLE ... WITHOUT ROWID` se table apne declared PK pe clustered ho jaati hai.

| | InnoDB | PostgreSQL | SQLite |
|---|---|---|---|
| Table storage | PK pe clustered B+tree | Heap (unordered) | rowid pe clustered B-tree |
| Secondary index leaf mein | Indexed cols + **PK value** | Indexed cols + **TID** (physical) | Indexed cols + **rowid** |
| PK lookup | Ek tree walk | Index + heap fetch | Ek tree walk |
| Secondary lookup | Secondary + PK tree walk | Index + heap fetch | Secondary + rowid tree walk |
| Random UUID PK ka nuksaan | Bada (page splits, bade secondaries) | Kam (sirf PK index mein) | Rowid alias nahi hoga toh beech ka |

::: interview
"Clustered vs non-clustered?" Jawab do levels pe: (1) concept: clustered = data khud index order mein, ek hi ho sakta hai; non-clustered = alag structure + pointer, kai ho sakte hain. (2) engine detail: "InnoDB mein PK clustered hai aur secondary index PK value store karta hai, isliye PK chhota aur monotonic rakhte hain. Postgres mein table heap hai aur saare indexes secondary hain, TID point karte hain." Yeh doosra hissa L4/L5 signal hai.
:::

## SQLite mein khud dekho: pehla EXPLAIN QUERY PLAN

`company` schema pe, bina index ke:

```sql
EXPLAIN QUERY PLAN
SELECT * FROM employees WHERE city = 'Pune';
```

```text
QUERY PLAN
`--SCAN employees
```

`SCAN` = full table scan. Ab index banao aur wahi query:

```sql
CREATE INDEX idx_emp_city ON employees(city);

EXPLAIN QUERY PLAN
SELECT * FROM employees WHERE city = 'Pune';
```

```text
QUERY PLAN
`--SEARCH employees USING INDEX idx_emp_city (city=?)
```

`SEARCH ... USING INDEX` = index se seek. `(city=?)` batata hai ki index ka kaunsa hissa use hua. SQLite plan ke words:

| SQLite plan mein | Matlab |
|---|---|
| `SCAN t` | Poori table padhi |
| `SEARCH t USING INDEX i (a=?)` | Index se seek, phir row fetch |
| `SEARCH t USING COVERING INDEX i (...)` | Sirf index se jawab, table touch nahi (neeche) |
| `SEARCH t USING INTEGER PRIMARY KEY (rowid=?)` | PK (rowid) se seedha row |
| `SCAN t USING COVERING INDEX i` | Poora index padha (table se chhota hai), par seek nahi |
| `USE TEMP B-TREE FOR ORDER BY` / `GROUP BY` | Sort ke liye alag se kaam: index se order nahi mila |
| `MULTI-INDEX OR` | OR ke dono hisson ke liye alag index, results union |

## Composite index aur leftmost-prefix rule

Composite (multi-column) index `(a, b, c)` data ko pehle `a` se sort karta hai, `a` same ho toh `b` se, phir `c` se. Bilkul phone directory jaisa: surname, phir first name. Directory surname se sorted hai, toh "sab Sharma" dhoondhna aasaan hai, par "sab jinka first name Rahul hai" ke liye poori directory padhni padegi.

Index `(dept_id, salary)` pe:

| WHERE | Index use? | Kyun |
|---|---|---|
| `dept_id = 1` | ✓ seek | Leftmost column |
| `dept_id = 1 AND salary > 100000` | ✓ seek on dono | Equality on `a`, phir `b` pe range |
| `salary > 100000` | ✗ seek (scan ho sakta hai) | Leftmost column missing |
| `dept_id IN (1, 3) AND salary = 95000` | ✓ | IN = kai equalities |
| `dept_id > 1 AND salary = 95000` | Sirf `dept_id` pe seek | Range ke baad wale columns seek mein kaam nahi aate |

Yeh **leftmost-prefix rule** hai: index `(a, b, c)` in prefixes ki tarah kaam karta hai: `(a)`, `(a, b)`, `(a, b, c)`. `b` akela ya `c` akela nahi.

Doosra rule: **range ke baad seek ruk jaata hai.** `WHERE a = 1 AND b > 10 AND c = 5` pe index `(a, b, c)` `a` aur `b` se seek karega, par `c` ko sirf filter ki tarah check karega (MySQL isko *Index Condition Pushdown* kehta hai: filter index pe hi lag jaata hai, row fetch se pehle). Isliye column order ka rule of thumb, **ESR**:

1. **E**quality wale columns pehle (`=`, `IN`)
2. phir **S**ort wale (`ORDER BY` ke columns)
3. phir **R**ange wale (`>`, `<`, `BETWEEN`)

Example: `WHERE customer_id = ? AND status = ? ORDER BY created_at DESC LIMIT 20` ke liye `(customer_id, status, created_at)` best hai: do equalities se exact slice, aur woh slice `created_at` se already sorted, toh sort hi nahi karna, pehli 20 rows lo aur ruk jao.

SQLite mein yeh dikhta hai:

```sql
CREATE INDEX idx_emp_dept_salary ON employees(dept_id, salary);

EXPLAIN QUERY PLAN
SELECT * FROM employees WHERE dept_id = 1 ORDER BY hire_date;
```

```text
QUERY PLAN
|--SEARCH employees USING INDEX idx_emp_dept_salary (dept_id=?)
`--USE TEMP B-TREE FOR ORDER BY
```

`dept_id` se seek hua, par order `hire_date` ka chahiye aur index `salary` se sorted hai, toh alag sort (`TEMP B-TREE`). `ORDER BY salary` hota toh sort gayab ho jaata.

::: tip
Kuch databases leftmost column ke bina bhi **skip scan** kar lete hain (MySQL 8 mein, aur Postgres ke naye versions mein bhi B-tree skip scan aaya hai): jab pehle column ki distinct values bahut kam hon, toh har value ke liye alag seek. Yeh bonus hai, design ka base nahi. Index design karte waqt leftmost-prefix hi maan ke chalo.
:::

### Do single indexes vs ek composite

`WHERE dept_id = 1 AND city = 'Pune'` ke liye `(dept_id)` aur `(city)` alag alag indexes kaafi hain? Database ek hi use karega aur doosri condition filter karega, ya dono ko combine karega (Postgres **BitmapAnd**, MySQL **index merge**). Combine karna kaam karta hai par composite `(dept_id, city)` jitna sasta nahi. Jo query sabse zyada chalti hai, uske liye composite banao.

Aur `(a, b)` hai toh alag `(a)` index **redundant** hai: `(a, b)` hi `a` wali queries serve kar deta hai. Redundant indexes sirf writes slow karte hain.

## Covering index aur index-only scan

Secondary index se row ka pata mila, phir table (heap / clustered index) se row padhi: yeh doosra step mehenga hai, khaas kar jab rows bikhri hui pages pe hon (har row = ek random I/O). Agar query ke **saare** columns index mein hi hain, toh table pe jaana hi nahi padta. Yeh **covering index** hai, aur plan **index-only scan** kehlata hai.

```sql
EXPLAIN QUERY PLAN
SELECT emp_id, salary FROM employees WHERE dept_id = 1 AND salary > 100000;
```

```text
QUERY PLAN
`--SEARCH employees USING COVERING INDEX idx_emp_dept_salary (dept_id=? AND salary>?)
```

`emp_id` index mein kaise? SQLite secondary index mein rowid hota hai, aur `emp_id` rowid ka alias hai. InnoDB mein bhi yahi: secondary index mein PK free mein hota hai.

Covering index banane ke tareeke:

```sql
-- add the extra columns at the end of the key
CREATE INDEX idx_orders_cust_date_amt ON orders (customer_id, order_date, amount);

-- PostgreSQL 11+ / SQL Server: INCLUDE adds payload columns that are not part of the key
CREATE INDEX idx_orders_cust_date ON orders (customer_id, order_date) INCLUDE (amount);
```

`INCLUDE` wale columns sort/seek mein kaam nahi aate, bas leaf mein saath rakhe jaate hain. Index chhota aur saaf rehta hai.

| Engine | Plan mein covering kaise dikhta hai |
|---|---|
| SQLite | `USING COVERING INDEX` |
| MySQL | `Extra: Using index` |
| PostgreSQL | `Index Only Scan` (+ `Heap Fetches: N`) |

Postgres ka twist: MVCC ki wajah se index ko nahi pata ki row "visible" hai ya nahi. Postgres **visibility map** dekhta hai: page "all-visible" mark hai toh heap skip, warna heap fetch. Isliye `Index Only Scan` ke saath `Heap Fetches: 50000` dikhe toh table pe VACUUM nahi hua; autovacuum ko tune karo.

`SELECT *` covering index ka dushman hai: saare columns maang liye toh koi index cover nahi kar sakta. Sirf zaroori columns maango.

## Selectivity aur cardinality

- **Cardinality** = column mein kitni **distinct** values. `email`: bahut zyada (har row alag). `status`: 5. `gender`: 2–3.
- **Selectivity** = condition kitni rows **chhaant** ke deti hai, fraction mein. `email = ?` → 1 row / 1 crore = bahut selective. `status = 'delivered'` → 80% rows = bilkul selective nahi.

Index tab faida deta hai jab condition **selective** ho. Kyun? Index se har matching row ke liye ek random I/O (row fetch) hota hai. Agar 80% rows chahiye, toh 80 lakh random reads se behtar hai poori table ek baar sequentially padh lo. Planner yahi calculate karta hai: rough rule ke taur pe, jab matching rows table ke kuch percent (aksar ~5–20%, data aur hardware pe depend) se zyada hon, full scan sasta pad jaata hai.

Teen nateeje:

1. Low-cardinality column (`gender`, `is_active`) pe akela index usually bekaar hai. Composite ke beech mein (`(is_active, created_at)`) ya partial index mein kaam aa sakta hai.
2. **Skewed data**: `status = 'pending'` sirf 0.1% rows hai par `status = 'delivered'` 90%. Same column, ek value pe index accha, doosri pe nahi. Planner **statistics** (histograms, most-common values) se yeh jaanta hai.
3. **Stale statistics** = galat plans. Bulk load ke baad Postgres mein `ANALYZE table`, MySQL mein `ANALYZE TABLE t` chalao. Autovacuum / auto-stats usually sambhal lete hain, par bade import ke turant baad nahi.

## Index kab use NAHI hota

Interview ka favourite: "index hai phir bhi query slow kyun?" Yeh list yaad karo:

| Pattern | Kyun | Fix |
|---|---|---|
| Column pe function: `WHERE LOWER(email) = ?`, `WHERE YEAR(created_at) = 2024`, `DATE(login_time) = ?` | Index `email` ke sorted values pe hai, `LOWER(email)` pe nahi | Expression index (`CREATE INDEX ... (lower(email))`), ya range likho: `created_at >= '2024-01-01' AND created_at < '2025-01-01'` |
| Column pe arithmetic: `WHERE salary * 12 > 1200000` | Wahi: expression pe index nahi | Constant side pe le jao: `salary > 100000` |
| Leading wildcard: `LIKE '%sharma'` | Sorted order prefix se kaam karta hai; beginning pata nahi | Full-text / trigram index (Postgres `pg_trgm`), reversed column, ya search engine |
| Implicit cast: `phone` VARCHAR hai aur `WHERE phone = 9876543210` (number) | MySQL har row ka phone number mein convert karta hai, index bekaar | Type match karo: `'9876543210'`. JDBC mein sahi `setString` / `setLong` |
| `OR` different columns pe: `city = ? OR dept_id = ?` | Ek index dono ko cover nahi karta | Dono pe index (bitmap OR / index merge / `MULTI-INDEX OR`), ya `UNION` |
| Low selectivity: `status = 'delivered'` (90%) | Full scan sasta hai | Theek hai! Ya composite / partial index |
| Leftmost column missing | Leftmost-prefix rule | Column order badlo ya naya index |
| `!=`, `NOT IN`, `NOT LIKE` | Zyada tar rows match, seek ka faida nahi | Usually theek hai; positive condition mein badlo agar ho sake |
| Chhoti table | Ek-do pages hain, index overhead zyada | Kuch nahi karna |
| Different collation / charset in JOIN | Comparison se pehle conversion | Columns ka collation same rakho |

SQLite mein do dekh lo:

```sql
EXPLAIN QUERY PLAN SELECT * FROM employees WHERE lower(city) = 'pune';
-- `--SCAN employees

EXPLAIN QUERY PLAN SELECT * FROM employees WHERE city LIKE '%une';
-- `--SCAN employees
```

Dono mein `idx_emp_city` hone ke bawajood `SCAN`.

`OR` ke liye SQLite smart hai jab dono taraf index ho:

```text
QUERY PLAN
`--MULTI-INDEX OR
   |--INDEX 1
   |  `--SEARCH employees USING INDEX idx_emp_city (city=?)
   `--INDEX 2
      `--SEARCH employees USING INDEX idx_emp_dept_salary (dept_id=?)
```

### Partial aur expression indexes

```sql
-- partial index (PostgreSQL, SQLite): index only the rows queries care about
CREATE INDEX idx_orders_pending ON orders (created_at) WHERE status = 'pending';

-- expression index (PostgreSQL, SQLite; MySQL 8.0.13+ "functional key parts")
CREATE INDEX idx_users_email_lower ON users (lower(email));
```

Partial index chhota hai (sirf 0.1% pending rows), writes pe sasta, aur "pending orders, purane pehle" wali job queue query ke liye perfect. Shart: query ka WHERE index ki condition ko imply kare (`WHERE status = 'pending' AND ...`). Soft delete wala **partial unique index** (`... WHERE deleted_at IS NULL`) [chapter 11](#/topic/sql-11) mein dekha tha.

Expression index tab use hota hai jab query mein **wahi expression** likha ho: `WHERE lower(email) = ?`.

## Indexes free nahi hain: writes ka kharcha

Har index ek aur B+tree hai jo har write pe update hota hai.

- **INSERT**: table + har index mein entry. 8 indexes = 9 tree inserts.
- **DELETE**: har index se entry hatao (ya dead mark karo).
- **UPDATE**: sirf un indexes pe asar jinka column badla (InnoDB). Postgres mein non-HOT update **har** index ko chhoota hai.
- **Storage aur memory**: indexes buffer pool / RAM mein jagah lete hain. Kabhi kabhi table se bade ho jaate hain.
- **Locks**: InnoDB mein secondary index pe bhi locks lagte hain (gap locks, [chapter 15](#/topic/sql-15)).

Write-heavy table (logs, events, metrics) pe 2–3 indexes kaafi, aur aksar wahan LSM-based stores (Cassandra, RocksDB) ka case banta hai ([hld-09](#/topic/hld-09)). Read-heavy table (product catalogue) pe zyada indexes theek hain.

**Unused indexes dhoondho aur hatao**: Postgres mein `pg_stat_user_indexes` (jahan `idx_scan = 0`), MySQL mein `sys.schema_unused_indexes`. Duplicate / redundant indexes (`(a)` jab `(a, b)` hai) bhi.

Bada index production table pe banana: Postgres `CREATE INDEX CONCURRENTLY` (writes block nahi karta, par slow hai aur transaction ke andar nahi chalta), MySQL InnoDB online DDL (`ALGORITHM=INPLACE, LOCK=NONE`).

## EXPLAIN in PostgreSQL

`EXPLAIN` plan dikhata hai (**estimate**, query chalti nahi). `EXPLAIN ANALYZE` query **sach mein chalata hai** aur actual time / rows bhi dikhata hai.

::: warn
`EXPLAIN ANALYZE` ek `UPDATE` / `DELETE` pe chalaoge toh woh sach mein data badal dega. Production pe use transaction mein lapeto: `BEGIN; EXPLAIN ANALYZE UPDATE ...; ROLLBACK;`.
:::

Neeche ke outputs ek bade `orders` table (~10 lakh rows) ke **illustrative** examples hain; numbers tumhare data pe alag honge, shape yahi rahega.

**Seq Scan** (koi useful index nahi):

```text
EXPLAIN SELECT * FROM orders WHERE customer_id = 42;

Seq Scan on orders  (cost=0.00..20834.00 rows=10 width=52)
  Filter: (customer_id = 42)
```

**Index Scan** (index `(customer_id)` banane ke baad):

```text
Index Scan using idx_orders_customer on orders  (cost=0.42..44.60 rows=10 width=52)
  Index Cond: (customer_id = 42)
```

**Kaise padho:**

- `cost=0.42..44.60`: planner ke abstract units (disk page reads jaisa), **milliseconds nahi**. Pehla number = pehli row dene ka kharcha (startup), doosra = saari rows ka total.
- `rows=10`: planner ka **estimate**. `width` = average row size bytes mein.
- `Index Cond` = index se seek hua. `Filter` = rows padhne ke **baad** check hua (aur `Rows Removed by Filter` bataega kitni bekaar padhi).

**EXPLAIN ANALYZE** mein actuals bhi:

```text
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 42;

Index Scan using idx_orders_customer on orders  (cost=0.42..44.60 rows=10 width=52) (actual time=0.031..0.058 rows=12 loops=1)
  Index Cond: (customer_id = 42)
  Buffers: shared hit=15
Planning Time: 0.110 ms
Execution Time: 0.081 ms
```

- `actual time=0.031..0.058` = milliseconds (pehli row .. aakhri row), **per loop**. `loops=1000` ho toh total = time × loops.
- `rows=10` (estimate) vs `rows=12` (actual): close hai, toh statistics theek hain. **Estimate aur actual mein 100x ka farak** = stale stats ya correlated columns; yahi bad plans ki jad hai.
- `Buffers: shared hit` = cache se pages, `read` = disk se. Naye Postgres versions mein ANALYZE ke saath buffers default mein dikhte hain.

**Bitmap scan** (beech ki selectivity: kuch hazaar rows):

```text
Bitmap Heap Scan on orders  (cost=95.20..8740.10 rows=5200 width=52)
  Recheck Cond: (order_date >= '2025-01-01'::date)
  ->  Bitmap Index Scan on idx_orders_date  (cost=0.00..93.90 rows=5200 width=0)
        Index Cond: (order_date >= '2025-01-01'::date)
```

Pehle index se saare matching TIDs ek **bitmap** mein (page order mein sorted), phir heap pages **ek ek baar, order mein** padho. Index scan (har row random I/O) aur seq scan (sab padho) ke beech ka raasta. Do indexes ko `BitmapAnd` / `BitmapOr` se jod bhi sakta hai.

**Plan tree neeche se upar padho**: sabse andar (indented) node pehle chalta hai, uska output parent ko jaata hai.

## EXPLAIN in MySQL

```text
EXPLAIN SELECT * FROM orders WHERE customer_id = 42;

+----+-------------+--------+------+---------------------+---------------------+---------+-------+------+----------+-------+
| id | select_type | table  | type | possible_keys       | key                 | key_len | ref   | rows | filtered | Extra |
+----+-------------+--------+------+---------------------+---------------------+---------+-------+------+----------+-------+
|  1 | SIMPLE      | orders | ref  | idx_orders_customer | idx_orders_customer | 8       | const |   12 |   100.00 | NULL  |
+----+-------------+--------+------+---------------------+---------------------+---------+-------+------+----------+-------+
```

Sabse important column **`type`** (access type), best se worst:

| type | Matlab |
|---|---|
| `const` / `system` | PK / unique se ek row (`WHERE id = 5`) |
| `eq_ref` | Join mein har row ke liye unique index se exactly ek match |
| `ref` | Non-unique index pe equality |
| `range` | Index pe range (`BETWEEN`, `>`, `IN`) |
| `index` | **Poora index** scan (table se chhota, par phir bhi full) |
| `ALL` | **Full table scan**: red flag bade tables pe |

Baaki columns: `possible_keys` (kaunse indexes consider hue), `key` (kaunsa chuna), `key_len` (composite index ke kitne bytes / columns use hue: leftmost-prefix check karne ka tareeka), `rows` (estimate), `filtered` (estimate % jo WHERE ke baad bachega).

**`Extra`** column ke important values:

| Extra | Matlab | Accha / bura |
|---|---|---|
| `Using index` | Covering index, table touch nahi | Accha |
| `Using where` | Rows padhne ke baad filter | Normal; `type = ALL` ke saath bura |
| `Using index condition` | Index Condition Pushdown | Accha |
| `Using filesort` | Alag se sort (index se order nahi mila) | Bade result pe bura |
| `Using temporary` | Temp table (GROUP BY / DISTINCT ke liye) | Bade result pe bura |

MySQL 8.0.18+ mein `EXPLAIN ANALYZE` hai (tree format, actual time aur rows ke saath), aur `EXPLAIN FORMAT=TREE` Postgres jaisa tree dikhata hai. Slow queries pakadne ke liye **slow query log** (`long_query_time`) on karo; Postgres mein `pg_stat_statements` extension aur `auto_explain`.

## EXPLAIN QUERY PLAN in SQLite (join wala)

```sql
EXPLAIN QUERY PLAN
SELECT e.first_name, d.dept_name
FROM employees e
JOIN departments d ON d.dept_id = e.dept_id
WHERE e.city = 'Pune';
```

```text
QUERY PLAN
|--SEARCH e USING INDEX idx_emp_city (city=?)
`--SEARCH d USING INTEGER PRIMARY KEY (rowid=?)
```

Padho: outer loop `employees` pe (city index se Pune wale), aur har employee ke liye `departments` mein PK se ek seek. Yeh **nested loop join** hai, index ke saath: SQLite basically sirf nested loops karta hai (zaroorat pade toh temporary "automatic index" bana leta hai).

`GROUP BY` bina matching index ke:

```text
EXPLAIN QUERY PLAN SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id;

QUERY PLAN
|--SCAN orders
`--USE TEMP B-TREE FOR GROUP BY
```

`(customer_id)` pe index ho toh rows already grouped order mein milti hain aur temp B-tree hat jaata hai.

## Join algorithms: nested loop, hash, merge

Plan mein join ka naam dekh ke samajhna chahiye ki kya ho raha hai.

| Algorithm | Kaise kaam karta hai | Kab best | Cost (approx) |
|---|---|---|---|
| **Nested loop** | Outer table ki har row ke liye inner table mein dhoondho | Outer side chhota + inner pe index (**index nested loop**) | O(N × log M) index ke saath; bina index O(N × M) |
| **Hash join** | Chhoti table se hash table banao (build), badi table ko scan karke probe | Bade, unsorted inputs, sirf `=` join | O(N + M), memory chahiye (kam pade toh disk pe spill) |
| **Merge join** | Dono inputs join key pe sorted, saath saath chalo (merge sort ka merge) | Dono already sorted (index se) ya bahut bade | O(N + M) + sort ka kharcha agar sorted nahi |

| Database | Kya support karta hai |
|---|---|
| PostgreSQL | Teeno |
| MySQL 8 | Nested loop (index ke saath), aur 8.0.18 se hash join. Merge join nahi |
| SQLite | Nested loop (automatic indexes ke saath) |

Postgres plan example (illustrative):

```text
Hash Join  (cost=270.00..25500.00 rows=95000 width=60)
  Hash Cond: (o.customer_id = c.customer_id)
  ->  Seq Scan on orders o  (cost=0.00..20834.00 rows=1000000 width=40)
        Filter: (status = 'delivered'::text)
  ->  Hash  (cost=145.00..145.00 rows=10000 width=24)
        ->  Seq Scan on customers c  (cost=0.00..145.00 rows=10000 width=24)
```

Chhoti `customers` se hash bana, badi `orders` ne probe kiya. Agar query `WHERE c.customer_id = 42` hoti, toh planner nested loop + index chunta.

::: warn
**Nested loop + galat estimate = disaster.** Planner ne socha outer side 10 rows degi, isliye nested loop chuna; asal mein 5 lakh aayi, aur inner seek 5 lakh baar chala. EXPLAIN ANALYZE mein `rows=10` estimate vs `rows=500000` actual aur `loops=500000` dikhega. Fix: `ANALYZE` (stats refresh), Postgres mein correlated columns ke liye extended statistics (`CREATE STATISTICS`), ya query rewrite.
:::

## Pagination: OFFSET ka chhupa kharcha

`ORDER BY id LIMIT 20 OFFSET 100000` database ko 100020 rows padh ke 100000 phenkne padti hain. Page 5000 tak pahunchte pahunchte API slow. **Keyset (seek) pagination**:

```sql
-- first page
SELECT order_id, order_date FROM orders ORDER BY order_id LIMIT 20;

-- next page: continue after the last id the client saw
SELECT order_id, order_date FROM orders
WHERE order_id > 1020
ORDER BY order_id LIMIT 20;
```

Index se seedha 1020 pe jump, phir 20 rows. Har page O(log N + 20). Sort multiple columns pe ho toh `WHERE (created_at, id) < (?, ?)` (row comparison; Postgres, MySQL, SQLite teeno support karte hain). Trade-off: "page 37 pe jao" nahi kar sakte, sirf next/prev, jo infinite scroll / feeds ke liye theek hai. Cursor-based APIs ([hld-02](#/topic/hld-02)) yahi hain.

## Interview: "yeh query slow hai, kya karoge?"

Ek structured jawab:

1. **Measure, guess nahi.** Slow query log / `pg_stat_statements` se kaunsi query, kitni baar, kitna time. Ek 50 ms ki query jo 10,000 baar/min chalti hai, ek 5 s ki query (din mein ek baar) se zyada important ho sakti hai.
2. **`EXPLAIN ANALYZE`** (production jaisa data aur parameters ke saath). Dhoondho: badi table pe `Seq Scan` / `type = ALL`, `Rows Removed by Filter` bahut zyada, estimate vs actual ka bada farak, `Using filesort` / `Using temporary`, nested loop with huge `loops`.
3. **Index sahi hai?** WHERE + JOIN + ORDER BY ke columns dekho. Composite banao ESR order mein. Covering banao agar hot query hai.
4. **Index use kyun nahi ho raha?** Function on column, implicit cast, leading wildcard, OR, stale stats (`ANALYZE`).
5. **Query rewrite**: `SELECT *` hatao, correlated subquery ko JOIN, OFFSET ko keyset, `NOT IN` (NULL trap bhi) ko `NOT EXISTS`, ek badi query ko CTE steps.
6. **App level**: N+1 queries (Hibernate lazy loading, [spring-08](#/topic/spring-08)), caching ([hld-13](#/topic/hld-13)), read replica pe reporting queries ([hld-10](#/topic/hld-10)), denormalized summary table.
7. **Verify**: dobara EXPLAIN ANALYZE, aur writes pe asar (naye index ka cost) bhi bolo.

::: interview
Interviewer aksar ek query aur table size deta hai: "orders (10 crore rows), query: `WHERE customer_id = ? AND status = 'delivered' ORDER BY created_at DESC LIMIT 10`. Index batao." Jawab: `(customer_id, status, created_at)`: do equalities, phir sort column, toh seek ke baad rows already sorted, LIMIT 10 pe ruk jaata hai, koi filesort nahi. Agar `SELECT` mein sirf 2–3 columns hain toh unhe `INCLUDE` karke covering bana do. Saath mein bolo: "yeh index har insert pe ek extra B-tree write hai; orders table write-heavy hai toh indexes ki ginti pe nazar rakhunga."
:::

## Quick recap

- Index = alag sorted structure (B+tree) jo full scan ki jagah O(log N) seek deta hai. B+tree chauda aur chhota hai (3–4 levels), data leaves mein, leaves linked (range scans tez).
- Clustered = data khud index order mein, ek hi. InnoDB: table PK pe clustered, secondary index mein PK value (double lookup), isliye PK chhota aur monotonic (random UUID v4 bura). Postgres: heap + saare indexes secondary (TID). SQLite: rowid pe clustered.
- Composite `(a, b, c)`: leftmost-prefix rule; range ke baad seek ruk jaata hai; order ESR: equality, sort, range. `(a)` redundant hai jab `(a, b)` hai.
- Covering index / index-only scan: query ke saare columns index mein, table touch nahi. Postgres `INCLUDE`, visibility map (VACUUM). `SELECT *` covering todta hai.
- Selectivity matter karti hai: zyada rows match hon toh full scan sasta. Stats stale = bad plans (`ANALYZE`).
- Index use nahi hota: function / arithmetic on column, leading `%`, implicit cast, OR, low selectivity, leftmost missing. Fix: expression index, range rewrite, type match, partial index.
- Har index writes ko mehenga karta hai. Unused indexes hatao. Production pe `CREATE INDEX CONCURRENTLY` / online DDL.
- Postgres `EXPLAIN (ANALYZE, BUFFERS)`: cost units, estimate vs actual rows, `Index Cond` vs `Filter`, loops. MySQL `EXPLAIN`: `type` (const > eq_ref > ref > range > index > ALL), `key`, `key_len`, `Extra` (`Using index`, `Using filesort`). SQLite `EXPLAIN QUERY PLAN`: `SCAN` vs `SEARCH`, `COVERING INDEX`, `TEMP B-TREE`.
- Joins: nested loop (chhota outer + indexed inner), hash join (bade unsorted, `=`), merge join (sorted inputs). OFFSET pagination ko keyset se badlo.

::: quiz
@q Index `(dept_id, salary)` hai. Kaunsi query is index se **seek** nahi kar sakti?
@options
- `WHERE dept_id = 3`
- `WHERE dept_id = 3 AND salary > 50000`
- `WHERE salary > 50000`
- `WHERE dept_id IN (1, 2) AND salary = 95000`
@answer 3
@explain Leftmost-prefix rule: index pehle `dept_id` se sorted hai. Sirf `salary` pe condition ho toh sorted order ka faida nahi; zyada se zyada poora index scan ho sakta hai, seek nahi.
:::

::: quiz
@q MySQL InnoDB mein secondary index ke leaf node mein row tak pahunchne ke liye kya stored hota hai?
@options
- Row ka physical disk address
- Primary key ki value
- Poori row
- Rowid jo InnoDB har row ko deta hai
@answer 2
@explain InnoDB table PK pe clustered hai, aur secondary index PK value store karta hai. Lookup: secondary index → PK → clustered index (double lookup). Isliye PK chhota rakhna zaroori hai, kyunki har secondary index mein copy hota hai.
:::

::: quiz
@q `users.email` pe index hai, par `WHERE LOWER(email) = 'a@x.com'` full scan kar raha hai. Sabse sahi fix?
@options
- Index drop karke dobara banao
- `lower(email)` pe expression index banao (ya email ko hamesha lowercase store karo)
- `LIKE` use karo
- `ANALYZE` chalao
@answer 2
@explain Index `email` ki sorted values pe hai, `LOWER(email)` pe nahi; column pe function lagte hi index bekaar. Expression index wahi expression index karta hai, ya data ko normalize karke store karo aur function hata do.
:::

::: quiz
@q Postgres plan mein `Index Only Scan ... Heap Fetches: 48000` dikh raha hai. Iska sabse likely matlab?
@options
- Index corrupt hai
- Visibility map up to date nahi hai (VACUUM pending), toh Postgres ko rows ki visibility check karne heap pe jaana pad raha hai
- Query covering nahi hai
- Hash join chal raha hai
@answer 2
@explain Index-only scan tabhi heap skip karta hai jab page visibility map mein all-visible ho. Heap fetches zyada = VACUUM pichhe hai. Autovacuum tune karo ya manual VACUUM.
:::

::: quiz
@q Query: `WHERE customer_id = ? AND status = ? ORDER BY created_at DESC LIMIT 20`. Best single index?
@options
- `(created_at, customer_id, status)`
- `(customer_id, status, created_at)`
- `(status)` aur `(customer_id)` alag alag
- `(created_at)`
@answer 2
@explain ESR: equality columns pehle (customer_id, status), phir sort column (created_at). Seek ke baad rows already sorted hain, toh koi sort nahi aur LIMIT 20 pe ruk jaata hai.
:::

::: quiz
@q MySQL EXPLAIN mein `type = ALL` aur `Extra = Using where` ek 5 crore rows wali table pe. Iska matlab?
@options
- Covering index use ho raha hai
- Full table scan ho raha hai aur rows padhne ke baad filter lag raha hai: likely missing / unusable index
- Query const time mein chal rahi hai
- Hash join
@answer 2
@explain `ALL` = full table scan, sabse bura access type. Badi table pe yeh red flag hai: index missing hai, ya function / cast / leading wildcard ki wajah se use nahi ho raha.
:::

::: quiz
@q `status` column mein 3 values hain aur 90% rows `'delivered'` hain. `WHERE status = 'delivered'` pe planner index ignore karke full scan chunta hai. Kyun?
@options
- Planner ka bug hai, force index lagao
- Low selectivity: 90% rows ke liye har row ka random fetch, ek sequential full scan se mehenga hai
- Index sirf unique columns pe kaam karta hai
- Status TEXT hai isliye
@answer 2
@explain Index thodi rows ke liye faida deta hai. Zyada tar rows chahiye toh sequential scan sasta hai. Yahi planner ka cost model hai. `'pending'` (rare) ke liye wahi index ya ek partial index kaam aayega.
:::

::: quiz
@q Postgres `EXPLAIN ANALYZE` mein ek node pe `rows=12` (estimate) aur `actual ... rows=480000 loops=1` dikhta hai, aur upar nested loop hai. Sabse pehle kya check karoge?
@options
- Server ki RAM badhao
- Statistics: `ANALYZE` chalao / correlated columns ke liye extended stats, kyunki galat estimate ne nested loop chunwaya
- Saare indexes drop karo
- Query ko `SELECT *` mein badlo
@answer 2
@explain Estimate aur actual mein 40,000x farak = planner ko data ka galat idea hai. Usne chhota outer side maan ke nested loop chuna. Stats theek hone pe woh hash join chunega.
:::

::: quiz
@q Random UUID v4 ko InnoDB table ka primary key banane ka main nuksaan kya hai?
@options
- UUID unique nahi hote
- Inserts clustered B+tree mein random jagah jaate hain (page splits, fragmentation, cache misses) aur bada PK har secondary index mein copy hota hai
- InnoDB UUID support nahi karta
- Foreign keys nahi ban sakti
@answer 2
@explain InnoDB mein table PK order mein stored hai. Monotonic PK right end pe append hota hai; random PK har insert ko random page pe bhejta hai. Fix: auto-increment / Snowflake / UUIDv7 (time-ordered), binary(16) mein.
:::

::: quiz
@q `LIMIT 20 OFFSET 200000` wali pagination page badhne ke saath slow kyun hoti hai, aur fix?
@options
- OFFSET index use nahi karta; fix: bada LIMIT
- Database ko 200020 rows padh ke 200000 phenkni padti hain; fix: keyset pagination (`WHERE id > last_seen_id ORDER BY id LIMIT 20`)
- Cache miss; fix: Redis
- Sorting ki wajah se; fix: ORDER BY hatao
@answer 2
@explain OFFSET skip ki hui rows bhi padhta hai. Keyset pagination index se seedha last seen key pe jump karta hai, har page O(log N + page size).
:::

::: card
@q Database index kya hai aur kaise kaam karta hai?
@a Ek alag sorted data structure (usually B+tree) jo column value → row ka pata map karta hai. Full table scan O(N) ki jagah O(log N) seek. B+tree chauda hota hai (har node ek page, sau-do sau keys), toh crores rows pe bhi 3–4 levels. Data leaves mein, leaves linked list mein, isliye range queries aur ORDER BY bhi tez.
:::

::: card
@q Clustered aur non-clustered index mein farak?
@a Clustered: table ka data khud index order mein stored, leaf mein poori row, ek table pe ek hi. Non-clustered / secondary: alag structure, leaf mein indexed columns + pointer, kai ho sakte hain. InnoDB mein PK clustered hai aur secondary PK value store karta hai (double lookup). Postgres mein table heap hai aur saare indexes secondary hain, TID point karte hain.
:::

::: card
@q InnoDB mein primary key choose karte waqt kya dhyan rakhoge?
@a Chhota (BIGINT, 8 bytes), kyunki har secondary index mein copy hota hai. Monotonic (auto-increment, Snowflake, UUIDv7), taaki inserts tree ke right end pe jaayein aur page splits kam hon. Random UUID v4 string PK sabse bura: bada aur random. UUID chahiye toh time-ordered aur BINARY(16).
:::

::: card
@q Composite index ka leftmost-prefix rule kya hai?
@a Index `(a, b, c)` pehle a, phir b, phir c se sorted hai. Isliye woh `(a)`, `(a, b)`, `(a, b, c)` wali conditions pe seek kar sakta hai, par sirf `b` ya sirf `c` pe nahi. Aur range condition ke baad wale columns seek mein use nahi hote, sirf filter ban jaate hain. `(a)` index redundant hai agar `(a, b)` hai.
:::

::: card
@q Composite index mein columns ka order kaise decide karoge?
@a ESR rule: pehle Equality columns (`=`, `IN`), phir Sort columns (ORDER BY), phir Range columns (`>`, `BETWEEN`). Isse seek exact slice pe pahunchta hai aur slice already sorted hoti hai, toh filesort nahi aur LIMIT jaldi ruk jaata hai. Saath mein dekho kaunsi queries sabse zyada chalti hain.
:::

::: card
@q Covering index aur index-only scan kya hai?
@a Jab query ke saare columns (WHERE, SELECT, ORDER BY) index mein hi hon, toh table pe jaane ki zaroorat nahi: sirf index padho. Random row fetches bach jaate hain. Postgres mein `INCLUDE (...)` se payload columns jodo; InnoDB secondary mein PK free mein hota hai. Plan mein: MySQL `Using index`, Postgres `Index Only Scan`, SQLite `COVERING INDEX`.
:::

::: card
@q Selectivity aur cardinality mein farak? Index pe asar?
@a Cardinality = column ki distinct values ki ginti. Selectivity = condition kitna fraction rows deti hai. Index tab faida deta hai jab condition selective ho (thodi rows). Zyada rows match hon toh har row ka random fetch full sequential scan se mehenga, aur planner scan chunta hai. Skewed data mein same column ek value pe selective, doosri pe nahi.
:::

::: card
@q Index hone ke bawajood query index use kyun nahi karti? Common reasons.
@a Column pe function ya arithmetic (`LOWER(email)`, `YEAR(date)`), leading wildcard (`LIKE '%x'`), implicit type cast (varchar column vs number), OR alag columns pe, leftmost column missing, low selectivity, stale stats, chhoti table. Fix: expression index, range rewrite, type match, UNION ya dono pe index, ANALYZE.
:::

::: card
@q Partial index aur expression index kya hain?
@a Partial: sirf un rows ka index jo condition match karein (`WHERE status = 'pending'`), chhota aur sasta, job queues aur soft delete unique ke liye best. Expression: column ki jagah expression index (`lower(email)`), tab use hota hai jab query mein wahi expression ho. Postgres aur SQLite dono support karte hain; MySQL 8 mein functional key parts hain, partial index nahi.
:::

::: card
@q Index ka cost kya hai? Zyada indexes kyun bura?
@a Har INSERT/DELETE har index ka B+tree update karta hai, UPDATE indexed columns pe bhi (Postgres mein non-HOT update har index ko). Storage aur buffer pool memory leta hai. Write-heavy tables pe kam indexes. Unused indexes `pg_stat_user_indexes` (idx_scan = 0) ya MySQL `sys.schema_unused_indexes` se dhoondh ke hatao.
:::

::: card
@q EXPLAIN aur EXPLAIN ANALYZE mein farak?
@a EXPLAIN sirf planner ka plan aur estimates dikhata hai, query chalti nahi. EXPLAIN ANALYZE query sach mein chalata hai aur actual time, actual rows, loops dikhata hai. Isliye DML pe ANALYZE ko `BEGIN ... ROLLBACK` mein lapeto. Sabse kaam ki cheez: estimate vs actual rows ka farak, jo stale stats pakadta hai.
:::

::: card
@q Postgres EXPLAIN output kaise padhte ho?
@a Tree neeche (sabse andar) se upar. `cost=start..total` abstract units hain, ms nahi. `rows` estimate. ANALYZE mein `actual time` (ms, per loop), actual rows, `loops`. `Index Cond` = seek, `Filter` + `Rows Removed by Filter` = padh ke phenki rows. Node types: Seq Scan, Index Scan, Index Only Scan, Bitmap Heap Scan, Nested Loop, Hash Join, Merge Join, Sort.
:::

::: card
@q MySQL EXPLAIN ke type column ki values, best se worst?
@a `system/const` (PK ya unique se ek row), `eq_ref` (join mein unique match), `ref` (non-unique equality), `range` (index range), `index` (poora index scan), `ALL` (full table scan). `key` = chuna hua index, `key_len` = composite ke kitne columns use hue. Extra mein `Using index` accha, `Using filesort` / `Using temporary` bade data pe bura.
:::

::: card
@q Bitmap heap scan kab aur kyun hota hai?
@a Beech ki selectivity pe (hazaaron rows). Postgres pehle index se saare matching TIDs ek bitmap mein page order mein jodta hai, phir heap pages ek ek baar order mein padhta hai. Index scan ke random I/O aur seq scan ke "sab padho" ke beech. BitmapAnd / BitmapOr se kai indexes combine bhi karta hai.
:::

::: card
@q Nested loop, hash aur merge join kab chune jaate hain?
@a Nested loop: outer side chhota aur inner pe index (har outer row ke liye ek seek). Hash join: bade unsorted inputs, sirf equality; chhoti side ka hash table, badi side probe karti hai. Merge join: dono inputs join key pe sorted (index se), saath chalte hain. Postgres teeno karta hai, MySQL 8 nested loop + hash, SQLite nested loop.
:::

::: card
@q Postgres mein table "clustered" kyun nahi hoti?
@a Postgres table heap hai, rows jahan jagah mile wahan. Saare indexes secondary hain aur TID (page, slot) point karte hain. `CLUSTER` command ek baar table ko index order mein rewrite karta hai, par aage ke inserts us order ko maintain nahi karte. MVCC update nayi row version (naya TID) banata hai; HOT update tabhi jab indexed column na badle aur same page mein jagah ho.
:::

::: card
@q OFFSET pagination slow kyun hai aur keyset pagination kya hai?
@a `OFFSET 100000` ko 100000 rows padh ke phenkni padti hain, toh har agla page slow. Keyset: client last seen key bhejta hai, query `WHERE id > :last ORDER BY id LIMIT 20`, index se seedha jump, har page O(log N). Multi-column sort pe row comparison `(created_at, id) < (?, ?)`. Trade-off: random page number pe jump nahi.
:::

::: card
@q Slow query debug karne ka tumhara process?
@a (1) Measure: slow query log / pg_stat_statements, frequency × time. (2) EXPLAIN ANALYZE real data pe: seq scans, estimate vs actual, filesort, huge loops. (3) Missing ya galat order wala index: ESR composite, covering. (4) Index kyun skip hua: function, cast, wildcard, OR, stats. (5) Rewrite: SELECT * hatao, keyset, NOT EXISTS. (6) App: N+1, cache, replica. (7) Verify aur write cost bhi batao.
:::

::: card
@q Production table pe index bina downtime ke kaise banaoge?
@a Postgres: `CREATE INDEX CONCURRENTLY` (writes block nahi hote, do table scans, transaction ke andar nahi chal sakta, fail ho toh INVALID index bachta hai jise drop karna padta hai). MySQL InnoDB: online DDL (`ALGORITHM=INPLACE, LOCK=NONE`) ya gh-ost / pt-online-schema-change. Off-peak pe, aur replication lag pe nazar.
:::
