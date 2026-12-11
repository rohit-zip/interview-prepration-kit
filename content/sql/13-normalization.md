# Theory: Normalization & schema design

Ab tak humne bani-banayi tables pe queries likhi: `employees`, `orders`, `enrollments`. Kisi ne socha tha ki `order_items` alag table hogi, `customers` alag, aur price `order_items` mein bhi copy hogi. Is chapter mein tum woh "kisi" ho. Sawaal: **data ko kitni tables mein, kaise todna hai?**

Yeh interview mein do tarah se aata hai:

1. Theory: "Normalization kya hai? 2NF aur 3NF mein farak? BCNF?" (Service companies aur kuch product companies mein seedha.)
2. Practical (zyada common SDE-2 pe): "Food delivery app ke liye tables design karo." Yahan normalization ke rules **intuition** ki tarah kaam aate hain, aur interviewer dekhta hai ki tum kab **denormalize** karne ka faisla lete ho aur kyun.

Is chapter ka plan: ek ganda spreadsheet lo, dekho usme kya toot-ta hai (anomalies), phir use step by step 1NF → 2NF → 3NF → BCNF tak le jao. Phir ulta: kab jaan-bujh ke denormalize karte hain. Aur aakhir mein ek poora schema design walkthrough.

## Problem: ek badi spreadsheet

Ek college ka registration data kisi ne ek hi sheet mein rakha hai:

| student_id | student_name | phones | course_id | course_title | instructor | instructor_dept | grade |
|---|---|---|---|---|---|---|---|
| 1 | Aditi | 98111, 98222 | C101 | Data Structures | Dr. Rao | CS | A |
| 1 | Aditi | 98111, 98222 | C104 | Discrete Maths | Dr. Nair | Maths | B |
| 2 | Bhuvan | 99333 | C101 | Data Structures | Dr. Rao | CS | C |
| 3 | Charu | 97444 | C101 | Data Structures | Dr. Rao | CS | A |

Dikhne mein simple hai, Excel mein filter bhi lag jaata hai. Par isme teen tarah ki bimaariyan hain, jinhe **anomalies** kehte hain:

| Anomaly | Is sheet mein example |
|---|---|
| **Update anomaly** | Dr. Rao ka department CS se AI ho gaya. Teen rows update karni padengi. Ek bhool gaye toh data apne aap se contradict karega: "Dr. Rao kis department mein hai?" ke do jawab. |
| **Insert anomaly** | Naya course C110 "Compilers" launch hua par abhi koi student enrolled nahi. Course ki row daal hi nahi sakte, kyunki har row ko ek student chahiye (student_id key ka hissa hai). |
| **Delete anomaly** | Bhuvan ne college chhoda, uski rows delete kin. Agar woh kisi course ka akela student tha, toh course ka title aur instructor ki jaankaari bhi gayab. |

Teeno ki jad ek hai: **ek hi fact kai jagah likha hai**, ya **do alag cheezon ke facts ek hi row mein bandhe hain**. Normalization ka poora funda: **har fact ek hi jagah, us cheez ki apni table mein.**

## Functional dependency: normalization ki bhasha

**Functional dependency (FD)** `X → Y` ka matlab: agar do rows mein `X` same hai, toh `Y` bhi same hoga. "X jaano toh Y pata hai."

Is sheet ke FDs (business rules se aate hain, data dekh ke guess nahi karte):

- `student_id → student_name` (ek id, ek naam)
- `course_id → course_title, instructor` (abhi ke liye maan lo har course ka ek instructor)
- `instructor → instructor_dept`
- `(student_id, course_id) → grade` (grade ek student ka ek course mein)

Kuch terms jo aage chahiye:

| Term | Matlab | Example |
|---|---|---|
| **Superkey** | Columns ka set jo har row ko uniquely pehchaane | `(student_id, course_id)`, `(student_id, course_id, grade)` |
| **Candidate key** | Minimal superkey (ek column bhi hatao toh unique nahi raha) | `(student_id, course_id)` |
| **Primary key** | Candidate keys mein se chuna hua ek | `(student_id, course_id)` |
| **Prime attribute** | Jo kisi candidate key ka hissa ho | `student_id`, `course_id` |
| **Partial dependency** | Non-prime column key ke **sirf ek hisse** pe depend kare | `student_id → student_name` |
| **Transitive dependency** | Non-prime column doosre non-prime column ke through key pe depend kare | `course_id → instructor → instructor_dept` |

::: tip
Normal forms ko ek line mein yaad karne ka purana tareeka: har non-key column "**the key, the whole key, and nothing but the key**" pe depend kare. "The key" = 1NF (key ho, values atomic), "the whole key" = 2NF (partial nahi), "nothing but the key" = 3NF (transitive nahi).
:::

## 1NF: atomic values, koi repeating group nahi

**Rule:** har cell mein ek hi value (atomic), koi list nahi, koi `phone1, phone2, phone3` jaise repeating columns nahi, aur table ki ek key ho.

`phones = '98111, 98222'` 1NF todta hai. Kyun bura hai? "Kis student ka phone 98222 hai?" ke liye `LIKE '%98222%'` likhna padega (index bekaar, aur `198222` bhi match). Ek phone hatana = string parsing. Do log same number share karein, toh koi constraint nahi.

Fix: multi-valued attribute ki **alag table**:

```sql
CREATE TABLE student_phones (
  student_id  INTEGER NOT NULL,
  phone       TEXT    NOT NULL,
  PRIMARY KEY (student_id, phone)
);
```

Ab main sheet (bina phones ke) 1NF mein hai, key `(student_id, course_id)`:

`registrations(student_id, student_name, course_id, course_title, instructor, instructor_dept, grade)`

::: note
"Atomic" context pe depend karta hai. `address` ek string hai, atomic hai ya nahi? Agar tum kabhi city se filter / group nahi karte toh ek column theek hai; agar "Pune ke saare orders" chahiye toh `city` alag column. Isi tarah Postgres ka `JSONB` ya array column technically 1NF ke khilaaf hai, par jab data sach mein ek unit ki tarah padha-likha jaata hai (user preferences, flexible attributes) toh pragmatic choice hai. Rule ka maqsad yaad rakho: jis cheez pe query / constraint chahiye, woh alag column ya table ho.
:::

## 2NF: poori key pe dependency (no partial dependency)

**Rule:** 1NF + koi non-prime column composite key ke **sirf ek hisse** pe depend na kare. (Key single column ho toh 2NF free mein mil jaata hai.)

`registrations` ki key `(student_id, course_id)` hai. Dekho:

- `student_name` sirf `student_id` pe depend karta hai: **partial**.
- `course_title`, `instructor`, `instructor_dept` sirf `course_id` pe: **partial**.
- `grade` poori key pe: theek.

Fix: har partial dependency ko uski apni table mein nikaalo:

```text
students(student_id PK, student_name)
courses(course_id PK, course_title, instructor, instructor_dept)
enrollments(student_id, course_id, grade)   PK (student_id, course_id)
```

Insert anomaly gaya: naya course `courses` mein bina student ke daal sakte ho. Delete anomaly gaya: Bhuvan ke enrollments hatao, course safe hai. Student ka naam ek jagah.

## 3NF: koi transitive dependency nahi

**Rule:** 2NF + koi non-prime column doosre **non-prime** column pe depend na kare.

`courses(course_id, course_title, instructor, instructor_dept)` mein `course_id → instructor → instructor_dept`. Department instructor ka fact hai, course ka nahi. Dr. Rao do courses padhata hai, toh uska department do rows mein: update anomaly abhi bhi zinda hai.

Fix:

```text
instructors(instructor PK, instructor_dept)
courses(course_id PK, course_title, instructor FK -> instructors)
```

Formal definition (interview mein kaam aati hai): table 3NF mein hai agar har non-trivial FD `X → A` ke liye **ya toh** `X` superkey hai, **ya** `A` prime attribute hai. Doosra "ya" hi BCNF se farak hai.

Practical duniya mein **3NF target hai**. Zyada tar OLTP schemas 3NF (ya BCNF) mein design hote hain, aur phir soch samajh ke thoda denormalize kiye jaate hain.

## BCNF: har determinant ek superkey

**Rule (Boyce-Codd Normal Form):** har non-trivial FD `X → Y` mein `X` superkey ho. 3NF ka "ya A prime ho" wala chhoot hata do.

3NF aur BCNF ka farak tab dikhta hai jab table mein **overlapping candidate keys** hon. Hamari college mein ab rule badla: ek course ke kai sections hain, har section ka alag instructor. Business rules:

1. Har instructor **sirf ek course** padhata hai: `instructor → course_id`.
2. Student ek course ek hi instructor (section) se leta hai: `(student_id, course_id) → instructor`.

Table:

| student_id | course_id | instructor |
|---|---|---|
| 1 | C101 | Dr. Rao |
| 2 | C101 | Prof. Mehra |
| 3 | C101 | Dr. Rao |
| 1 | C104 | Dr. Nair |

Candidate keys: `(student_id, course_id)` aur `(student_id, instructor)` (instructor se course pata chal jaata hai). Teeno columns prime hain, toh 3NF ka "A prime hai" wala chhoot lag jaata hai: table **3NF mein hai**. Par `instructor → course_id` mein `instructor` superkey nahi: **BCNF toot gaya**. Anomaly: "Dr. Rao C101 padhata hai" har us row mein likha hai jisme uska student hai. Dr. Rao C103 pe shift hua toh saari rows update; aur jab tak koi student nahi, yeh fact store hi nahi ho sakta.

Fix (decompose on the violating FD):

```text
instructor_courses(instructor PK, course_id)
student_sections(student_id, instructor)   PK (student_id, instructor)
```

### BCNF ki keemat: dependency preservation

Decomposition do cheezein guarantee kar sakta hai:

- **Lossless join**: tod ke wapas JOIN karo toh exactly original data aaye, koi nakli (spurious) row nahi. Yeh **compulsory** hai. Rule: common column(s) kam se kam ek table ki key hon. Yahan `instructor` `instructor_courses` ki key hai, toh lossless.
- **Dependency preservation**: har FD kisi ek table ke andar check ho sake.

BCNF ke baad `(student_id, course_id) → instructor` kisi ek table mein nahi bacha: "ek student ek course mein do sections nahi le sakta" ab simple UNIQUE constraint se enforce nahi hota, JOIN karke check karna padega (trigger ya app logic). 3NF hamesha lossless **aur** dependency-preserving decomposition de sakta hai; BCNF hamesha nahi. Isliye kai baar practical choice 3NF pe rukna hai. Interview mein yeh trade-off bolna strong signal hai.

## 4NF: multi-valued dependencies (briefly)

Ek student ke kai phones hain aur kai clubs, aur dono **independent** hain. Kisi ne ek hi table bana di:

| student_id | phone | club |
|---|---|---|
| 1 | 98111 | Coding |
| 1 | 98111 | Music |
| 1 | 98222 | Coding |
| 1 | 98222 | Music |

Har phone × har club: cartesian explosion. Naya club join kiya toh har phone ke saath ek row. Yeh **multi-valued dependency** (`student_id ->> phone`, `student_id ->> club`) hai. Koi FD nahi tootti (teeno columns key hain, BCNF theek), par redundancy hai. **4NF**: independent multi-valued facts alag tables mein: `student_phones(student_id, phone)` aur `student_clubs(student_id, club)`.

5NF (join dependencies) bhi hota hai, par interview mein shayad hi aata hai. Itna bolna kaafi: "5NF tab relevant hai jab teen-way relationship ko teen pairwise tables mein lossless tod sakein."

## Summary table: normal forms ek nazar mein

| NF | Rule | Kya todta hai | Fix |
|---|---|---|---|
| 1NF | Atomic values, koi repeating group nahi, key ho | `phones = '981, 982'`, `phone1, phone2` | Multi-valued ko alag table |
| 2NF | Koi partial dependency nahi | Composite key ka ek hissa → non-key column | Us hisse ki apni table |
| 3NF | Koi transitive dependency nahi | Non-key → non-key | Beech wale determinant ki table |
| BCNF | Har determinant superkey | Overlapping candidate keys, non-key → key ka hissa | Violating FD pe decompose (dependency preservation kho sakte ho) |
| 4NF | Koi non-trivial MVD nahi | Do independent lists ek table mein | Har list alag table |

## Denormalization: jaan-bujh ke rules todna

Normalized schema writes ke liye best hai: har fact ek jagah, update ek jagah, anomalies nahi. Par reads pe JOINs lagte hain, aur bahut bade scale pe ya bahut hot queries pe yeh mehenga ho sakta hai. **Denormalization** = read speed ke liye redundancy wapas laana, **soch samajh ke aur consistency ka plan ke saath**.

Common, achhe denormalizations:

| Pattern | Example | Consistency kaise rakhoge |
|---|---|---|
| **Counter / aggregate column** | `posts.likes_count`, `orders.total_amount` | Same transaction mein update, ya async + periodic reconcile |
| **Copy a parent attribute** | `order_items.restaurant_id` taaki restaurant-wise report bina join | Parent rarely badalta hai; badle toh backfill job |
| **Summary / rollup table** | `daily_sales(store, day, amount)` | Nightly job ya streaming aggregation |
| **Materialized view** | Postgres `CREATE MATERIALIZED VIEW ... ; REFRESH ...` | Refresh schedule (stale data accept) |
| **Read model / search index** | Elasticsearch mein product document, Redis mein feed | Events / CDC / outbox se sync ([hld-19](#/topic/hld-19)) |
| **NoSQL document** | Order document mein items embedded | Access pattern ke hisaab se design ([hld-08](#/topic/hld-08)) |

::: warn
**Snapshot denormalization nahi hai.** `order_items.unit_price` (jo price customer ne us din diya) `products.price` (aaj ki price) ki copy lagta hai, par yeh alag **fact** hai: historical price. Price kal badle toh purane order ka bill nahi badalna chahiye. Isi tarah order pe delivery address ki copy, invoice pe GST rate. `shop` schema mein `order_items.unit_price` aur `products.price` alag hain, isi wajah se. Interview mein yeh farak bolna (aur ise "normalize" karke JOIN se current price mat nikaalna) bahut accha signal hai.
:::

Denormalize karne se pehle poochho:

1. Kya sach mein JOIN slow hai? Index ke saath JOINs bahut tez hote hain. Pehle EXPLAIN ([chapter 12](#/topic/sql-12)).
2. Read:write ratio kya hai? 1000:1 ho toh copy maintain karna sasta.
3. Stale data kitna chalega? Like count 2 second purana chalega; bank balance nahi.
4. Source of truth kaun hai? Copy hamesha source se rebuild ho sake.

## OLTP vs OLAP: star schema

Ab tak ka sab **OLTP** (Online Transaction Processing) tha: app ka live database, chhoti transactions, ek row padhna/likhna, highly normalized. Analytics ke liye **OLAP** (Online Analytical Processing) ka duniya alag hai: crores rows pe aggregates, kam users, mostly reads.

| | OLTP | OLAP / data warehouse |
|---|---|---|
| Kaam | Order place karo, balance update | "Pichle saal har city ka monthly revenue" |
| Query | Ek ya kuch rows, index se | Lakhon-crores rows scan + aggregate |
| Schema | Normalized (3NF) | Denormalized **star schema** |
| Storage | Row-oriented (Postgres, MySQL) | Column-oriented (BigQuery, Redshift, Snowflake, ClickHouse) |
| Writes | Lagataar, chhote | Batch / streaming loads (ETL / ELT) |

**Star schema**: beech mein ek **fact table** (events / measurements, bahut saari rows, numbers), uske charon taraf **dimension tables** (descriptive attributes, kam rows).

```mermaid
flowchart LR
  F["fact_sales: date_key, product_key, customer_key, store_key, quantity, amount"]
  D1["dim_date: day, month, quarter, is_festival"] --- F
  D2["dim_product: name, brand, category"] --- F
  D3["dim_customer: city, segment"] --- F
  D4["dim_store: city, region"] --- F
```

- Dimensions jaan-bujh ke denormalized hain: `dim_product` mein category aur parent category dono columns mein, taaki analyst ek hi JOIN se "Electronics ki Diwali sales" nikaal le.
- Dimension ko aur normalize karo (category alag table) toh woh **snowflake schema** ban jaata hai: kam redundancy, zyada joins.
- `dim_date` table (har din ki ek row, saath mein month, quarter, festival flag) sunne mein ajeeb hai par analytics mein bahut kaam ki hai.
- Dimension ka attribute badle (customer ne city badli) aur history chahiye, toh **SCD Type 2**: nayi row `valid_from / valid_to` ke saath ([chapter 10](#/topic/sql-10) ka as-of lookup).

Interview mein: "Analytics queries production DB pe mat chalao. CDC ya ETL se warehouse mein le jao, star schema mein, columnar store pe."

## Relationships model karna: 1:1, 1:N, M:N

| Relationship | Example | Kaise model karo |
|---|---|---|
| **1:N** | Ek customer, kai orders | Child (`orders`) mein FK `customer_id`. Hamesha "many" side pe FK. |
| **M:N** | Employees ↔ projects, students ↔ courses | **Junction table** `employee_projects(emp_id, project_id, ...)`, composite PK. Relationship ke apne attributes (role, hours) yahin. |
| **1:1** | User ↔ user_profile, order ↔ payment | Doosri table mein FK + `UNIQUE` (ya dono ka PK same). Alag table tab: optional data, bahut bade / rarely padhe columns, alag security (KYC docs). Warna ek hi table. |
| **Self-referencing** | Employee → manager, category → parent category, customer → referred_by | Same table mein FK (`manager_id REFERENCES employees`). Hierarchy padhne ke liye recursive CTE ([chapter 7](#/topic/sql-07)). |

```sql
-- M:N with attributes on the relationship
CREATE TABLE employee_projects (
  emp_id          INTEGER NOT NULL REFERENCES employees(emp_id),
  project_id      INTEGER NOT NULL REFERENCES projects(project_id),
  role            TEXT,
  hours_per_week  INTEGER CHECK (hours_per_week BETWEEN 0 AND 60),
  PRIMARY KEY (emp_id, project_id)
);

-- 1:1: the UNIQUE on the FK is what makes it one-to-one
CREATE TABLE user_kyc (
  user_id     INTEGER PRIMARY KEY REFERENCES users(user_id),
  pan_number  TEXT NOT NULL UNIQUE,
  verified_at TEXT
);
```

Junction table pe ek detail: PK `(emp_id, project_id)` "kis employee ke projects" ke liye index deta hai. "Kis project pe kaun" bhi tez chahiye toh ulta index `(project_id, emp_id)` bhi banao.

### Anti-patterns jo interviewer pakadta hai

- **Comma-separated ids** (`tags = '3,7,12'`): 1NF violation, join nahi ho sakta, FK nahi. Junction table banao.
- **EAV (Entity-Attribute-Value)**: `attributes(entity_id, attr_name, attr_value)` har cheez ke liye. Flexible lagta hai, par types nahi, constraints nahi, har query pivot. Flexible attributes chahiye toh `JSONB` column behtar.
- **Polymorphic FK**: `comments(commentable_type, commentable_id)` jo kabhi post, kabhi photo ko point kare. Real FK nahi ban sakta. Alternatives: har parent ki alag FK column (nullable, CHECK ki exactly ek set ho), ya alag tables.
- **Ek "god table"** jisme 80 nullable columns, har type ki entity ke liye kuch. Tod do.

## Keys: surrogate vs natural

| | Natural key | Surrogate key |
|---|---|---|
| Kya | Business data se: email, PAN, ISBN, `(order_id, line_no)` | Meaning-less generated id: `BIGINT` identity, UUID |
| Fayda | Extra column nahi, duplicates naturally rukte hain | Kabhi nahi badalta, chhota, joins sasta, business rule badle toh PK safe |
| Nuksaan | Badal sakta hai (email change, phone port), bada ho sakta hai, privacy (PAN har FK mein copy) | Duplicates rokne ke liye natural column pe alag `UNIQUE` chahiye |

Practical rule: **surrogate PK + natural columns pe UNIQUE constraint.** `users(user_id BIGINT PK, email TEXT UNIQUE NOT NULL)`. Email badle toh sirf ek row update; FKs `user_id` pe hain. Junction tables mein natural composite PK (`(emp_id, project_id)`) bilkul theek hai.

Surrogate kaunsa? Auto-increment BIGINT (simple, chhota, InnoDB ke liye monotonic), ya distributed systems mein Snowflake / UUIDv7 ([hld-17](#/topic/hld-17)). Public APIs mein sequential ids expose karna (`/orders/1042`) competitors ko tumhara volume bata deta hai aur enumeration attacks khol deta hai; wahan alag random public id rakho.

## Audit columns, history aur soft deletes

Har serious table mein yeh columns lagbhag standard hain:

```sql
CREATE TABLE orders (
  order_id     BIGINT PRIMARY KEY,
  -- business columns ...
  status       TEXT NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by   BIGINT,          -- user or service that created it
  updated_by   BIGINT,
  version      INTEGER NOT NULL DEFAULT 0,   -- optimistic locking (chapter 15)
  deleted_at   TIMESTAMP                     -- soft delete, NULL = active
);
```

- `created_at` / `updated_at`: debugging, "pichle 1 ghante mein kya badla" (incremental sync / CDC ke liye bhi). `updated_at` app ya trigger set kare (MySQL mein `ON UPDATE CURRENT_TIMESTAMP`). Spring Data mein `@CreatedDate`, `@LastModifiedDate`.
- `version`: optimistic locking ([chapter 15](#/topic/sql-15)), JPA `@Version`.
- `deleted_at`: soft delete ([chapter 11](#/topic/sql-11)), partial unique index ke saath.
- Timestamps **UTC** mein store karo (Postgres `TIMESTAMPTZ`), display pe convert.

`updated_at` sirf **aakhri** change batata hai. Poori history chahiye (compliance, "status kab kab badla") toh **history / audit table**: `order_status_history(order_id, old_status, new_status, changed_at, changed_by)`, ya generic audit log (trigger ya CDC se). Payments / ledger mein toh rows update hi mat karo: **append-only** entries, balance = sum. Yeh event sourcing ke kareeb hai ([hld-19](#/topic/hld-19)).

## Schema design walkthrough: food delivery app

Interview ka sawaal: "Swiggy / Zomato jaisa food delivery: tables design karo." Process woh hai jo [hld-26](#/topic/hld-26) mein HLD ke liye hai, bas database level pe:

### Step 1: entities aur relationships nikalo

Use cases bolo: user restaurant dhoondhta hai, menu dekhta hai, cart → order, payment, delivery agent assign, live status, rating. Isse nouns:

- `users`, `addresses` (1:N, ek user ke kai addresses)
- `restaurants`, `menu_items` (1:N)
- `orders` (user 1:N orders, restaurant 1:N orders), `order_items` (order 1:N items, item ka reference menu_item)
- `delivery_agents`, `deliveries` (order 1:1 delivery)
- `payments` (order 1:N payments: retry, partial refund)
- `order_status_history`, `ratings`

```mermaid
flowchart LR
  U["users"] -->|"1:N"| A["addresses"]
  U -->|"1:N"| O["orders"]
  R["restaurants"] -->|"1:N"| M["menu_items"]
  R -->|"1:N"| O
  O -->|"1:N"| OI["order_items"]
  M -->|"1:N"| OI
  O -->|"1:1"| D["deliveries"]
  DA["delivery_agents"] -->|"1:N"| D
  O -->|"1:N"| P["payments"]
```

### Step 2: core tables (3NF), phir snapshots

```sql
CREATE TABLE users (
  user_id     BIGINT PRIMARY KEY,
  phone       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE restaurants (
  restaurant_id  BIGINT PRIMARY KEY,
  name           TEXT NOT NULL,
  city           TEXT NOT NULL,
  lat            NUMERIC(9,6) NOT NULL,
  lng            NUMERIC(9,6) NOT NULL,
  is_open        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE menu_items (
  item_id        BIGINT PRIMARY KEY,
  restaurant_id  BIGINT NOT NULL REFERENCES restaurants(restaurant_id),
  name           TEXT NOT NULL,
  price_paise    BIGINT NOT NULL CHECK (price_paise > 0),
  is_available   BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (restaurant_id, name)
);

CREATE TABLE orders (
  order_id          BIGINT PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(user_id),
  restaurant_id     BIGINT NOT NULL REFERENCES restaurants(restaurant_id),
  status            TEXT NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING',
                                                    'PICKED_UP','DELIVERED','CANCELLED')),
  delivery_address  TEXT NOT NULL,          -- snapshot, not a FK to addresses
  item_total_paise  BIGINT NOT NULL,        -- denormalized: sum of order_items
  delivery_fee_paise BIGINT NOT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  version           INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE order_items (
  order_id          BIGINT NOT NULL REFERENCES orders(order_id),
  item_id           BIGINT NOT NULL REFERENCES menu_items(item_id),
  item_name         TEXT   NOT NULL,        -- snapshot
  unit_price_paise  BIGINT NOT NULL,        -- snapshot
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, item_id)
);
```

### Step 3: faisle aur unki wajah bolo

Yahi hissa interviewer sunna chahta hai:

1. **Snapshots**: `order_items.unit_price_paise`, `item_name` aur `orders.delivery_address` copies hain kyunki order ek **historical document** hai. Restaurant kal price badle ya user address edit kare, toh purana bill nahi badalna chahiye.
2. **`item_total_paise` denormalized** hai: order list screen pe har order ka total chahiye, har baar `SUM` over items nahi. Same transaction mein likha jaata hai jisme items, toh consistent.
3. **Money integer paise mein**, float kabhi nahi.
4. **Status**: CHECK constraint (ya lookup table `order_statuses`). Status transitions ka audit `order_status_history` mein. Concurrent updates (restaurant "accept" kare aur user "cancel" kare ek saath) ke liye `version` column se optimistic locking, ya `UPDATE ... WHERE status = 'PLACED'` ([chapter 15](#/topic/sql-15)).
5. **Indexes** access patterns se: `orders(user_id, created_at DESC)` ("meri orders" screen), `orders(restaurant_id, status)` (restaurant dashboard ke live orders), `menu_items(restaurant_id)`, deliveries pe `(agent_id, status)`. Geo search (paas ke restaurants) ke liye geohash / PostGIS index ([hld-24](#/topic/hld-24)).
6. **Payments alag table**, order 1:N, kyunki retries aur refunds hote hain; har payment attempt ki apni row aur gateway ka idempotency key unique ([hld-17](#/topic/hld-17)).
7. **Scale ka ek line**: orders sabse badi table hogi; `user_id` pe shard karna "meri orders" ko single-shard rakhta hai, par restaurant dashboard cross-shard ho jaata hai, toh uske liye alag read model ([hld-11](#/topic/hld-11)). Live agent location DB mein nahi, Redis / in-memory geo store mein.

::: interview
Schema design round mein interviewer ka checklist kuch aisa hota hai: entities sahi nikle? Relationships ki cardinality sahi? M:N ke liye junction table? PK / FK / UNIQUE / NOT NULL soche? Money ka type? Historical snapshots (price, address)? Indexes access patterns se? Kahan denormalize kiya aur consistency kaise rakhi? Soft delete / audit? Pehle 2–3 core queries bolo ("user ki last 10 orders", "restaurant ke live orders"), phir schema unke hisaab se justify karo.
:::

## Quick recap

- Anomalies (update, insert, delete) tab aate hain jab ek fact kai jagah likha ho ya alag cheezon ke facts ek row mein bandhe hon. Normalization = har fact ek jagah.
- FD `X → Y`: X same toh Y same. Candidate key = minimal superkey. Prime attribute = kisi candidate key ka hissa.
- 1NF: atomic values, koi list ya repeating columns nahi. 2NF: koi partial dependency nahi (composite key ka ek hissa → non-key). 3NF: koi transitive dependency nahi (non-key → non-key). "The key, the whole key, nothing but the key."
- BCNF: har determinant superkey. 3NF se farak overlapping candidate keys mein dikhta hai. BCNF dependency preservation kho sakta hai; 3NF lossless + dependency-preserving hamesha possible. Lossless join compulsory hai.
- 4NF: independent multi-valued facts alag tables mein.
- Denormalization = reads ke liye soch samajh ke redundancy (counters, rollups, materialized views, read models), consistency ka plan ke saath. Historical snapshots (order ki price, address) denormalization nahi, alag facts hain.
- OLTP normalized + row store; OLAP star schema (fact + dimensions) + columnar store. Snowflake = normalized dimensions. SCD Type 2 history ke liye.
- 1:N = many side pe FK. M:N = junction table (composite PK + relationship attributes). 1:1 = FK + UNIQUE. Self-reference = same table FK + recursive CTE.
- Surrogate PK + natural columns pe UNIQUE. Audit columns (`created_at`, `updated_at`, `version`, `deleted_at`), history tables, UTC timestamps.

::: quiz
@q `registrations(student_id, course_id, student_name, grade)` ki key `(student_id, course_id)` hai. Kaunsa normal form toot raha hai?
@options
- 1NF
- 2NF, kyunki `student_name` key ke sirf ek hisse (`student_id`) pe depend karta hai
- 3NF, kyunki grade transitive hai
- Koi nahi
@answer 2
@explain Partial dependency = composite key ke ek hisse pe non-key column ki dependency. Yeh 2NF violation hai. Fix: `students(student_id, student_name)` alag.
:::

::: quiz
@q `courses(course_id PK, title, instructor_id, instructor_phone)` mein kya problem hai?
@options
- 2NF violation
- 3NF violation: `instructor_phone` key pe `instructor_id` ke through (transitively) depend karta hai
- BCNF theek hai, 3NF bhi theek
- 1NF violation
@answer 2
@explain `course_id → instructor_id → instructor_phone`: non-key column doosre non-key column pe depend kar raha hai. Instructor ke phone ka fact `instructors` table mein jaana chahiye.
:::

::: quiz
@q Naya course launch karna hai par abhi koi student enrolled nahi, aur data ek hi `student × course` sheet mein hai jisme student_id key ka hissa hai. Isko kya kehte hain?
@options
- Update anomaly
- Insert anomaly
- Delete anomaly
- Phantom read
@answer 2
@explain Ek cheez (course) ka fact doosri cheez (student) ke bina store nahi ho sakta. Normalize karke `courses` alag table banane se fix.
:::

::: quiz
@q Kaunsi situation mein table 3NF mein hoti hai par BCNF mein nahi?
@options
- Jab koi non-key column composite key ke ek hisse pe depend kare
- Jab ek FD `X → A` ho jahan X superkey nahi par A prime attribute hai (overlapping candidate keys)
- Jab column mein comma-separated values hon
- Jab table ka sirf ek column ho
@answer 2
@explain 3NF "A prime hai" ki chhoot deta hai, BCNF nahi. Example: `(student, course) → instructor` aur `instructor → course`: instructor superkey nahi, course prime hai.
:::

::: quiz
@q BCNF decomposition ka ek known nuksaan kya ho sakta hai?
@options
- Join lossy ho jaata hai
- Kuch functional dependencies kisi ek table mein nahi bachti, toh unhe simple constraint se enforce nahi kar sakte (dependency preservation lost)
- Tables 1NF tod deti hain
- Foreign keys nahi ban sakti
@answer 2
@explain Lossless join hamesha mil sakta hai. Par BCNF hamesha dependency-preserving nahi hota; 3NF hota hai. Isliye kabhi kabhi practical choice 3NF pe rukna hai.
:::

::: quiz
@q `order_items.unit_price` aur `products.price` dono store karna kya hai?
@options
- Galat denormalization, unit_price hata ke JOIN se price lo
- Sahi: unit_price us waqt ki (historical) price hai, alag fact; product ki price badle toh purana order nahi badalna chahiye
- 2NF violation
- Sirf performance ke liye cache
@answer 2
@explain Order ek historical document hai. Price, discount, address ke snapshots alag facts hain. Current price se JOIN karoge toh purane bills badal jaayenge.
:::

::: quiz
@q Students aur courses ke beech many-to-many relationship hai aur har enrollment ka grade bhi chahiye. Sahi model?
@options
- `students` mein `course_ids` comma-separated column
- `courses` mein `student_id` FK
- Junction table `enrollments(student_id, course_id, grade)` with PK `(student_id, course_id)`
- Ek hi badi table jisme sab
@answer 3
@explain M:N hamesha junction table se. Relationship ke apne attributes (grade, semester) bhi wahi rehte hain. Comma-separated ids 1NF todte hain aur FK / join nahi ho sakta.
:::

::: quiz
@q Star schema ke baare mein kaunsa sahi hai?
@options
- Yeh OLTP ke liye fully normalized schema hai
- Beech mein ek fact table (measurements, bahut rows) aur uske around denormalized dimension tables; analytics / warehouses ke liye
- Isme sirf ek table hoti hai
- Dimension tables mein numbers aur fact table mein descriptions hote hain
@answer 2
@explain Fact = events / numbers (sales amount, quantity) with dimension keys. Dimensions = descriptive attributes, jaan-bujh ke denormalized taaki ek join mein slice-dice ho. Dimensions normalize karo toh snowflake schema.
:::

::: quiz
@q `users` table ke PK ke liye best practical choice?
@options
- Email as PK, kyunki unique hai
- Surrogate BIGINT (ya UUIDv7) PK, aur email pe alag UNIQUE NOT NULL constraint
- Phone number as PK
- Koi PK nahi, sirf UNIQUE email
@answer 2
@explain Natural keys badal sakte hain (email change) aur har FK mein copy hote hain. Surrogate PK kabhi nahi badalta; natural column pe UNIQUE duplicates rokta hai.
:::

::: card
@q Normalization kya hai aur kyun karte hain?
@a Data ko tables mein aise todna ki har fact ek hi jagah ho. Isse update, insert aur delete anomalies hat jaati hain: ek jagah update, bina doosri cheez ke insert, delete pe extra info nahi khoti. Practical target 3NF/BCNF, phir hot read paths ke liye soch samajh ke denormalize.
:::

::: card
@q Update, insert aur delete anomaly example ke saath?
@a Ek sheet mein student + course + instructor. Update: instructor ka department teen rows mein, ek bhoole toh contradiction. Insert: naya course bina student ke daal nahi sakte. Delete: course ka akela student hata toh course ki info bhi gayi. Jad: ek fact kai jagah, ya alag entities ek row mein.
:::

::: card
@q Functional dependency kya hai? Candidate key aur prime attribute?
@a `X → Y`: do rows mein X same toh Y same. Business rules se aati hai, data se guess nahi. Candidate key = minimal set jo har row uniquely pehchaane. Prime attribute = jo kisi candidate key ka hissa ho. Normal forms inhi definitions pe based hain.
:::

::: card
@q 1NF kya hai?
@a Har cell mein ek atomic value, koi list ya `phone1, phone2` jaise repeating columns nahi, aur table ki key ho. Multi-valued attribute ko alag table mein: `student_phones(student_id, phone)`. JSON / array columns technically 1NF ke khilaaf hain par jab data ek unit ki tarah use ho toh pragmatic hain.
:::

::: card
@q 2NF aur 3NF mein farak?
@a 2NF: koi non-key column composite key ke sirf ek hisse pe depend na kare (partial dependency nahi). 3NF: koi non-key column doosre non-key column pe depend na kare (transitive nahi). Single-column key wali table automatically 2NF mein hai (agar 1NF hai). "The key, the whole key, and nothing but the key."
:::

::: card
@q BCNF kya hai aur 3NF se kaise alag hai?
@a BCNF: har non-trivial FD `X → Y` mein X superkey ho. 3NF ek chhoot deta hai: agar Y prime attribute hai toh chalega. Farak overlapping candidate keys mein dikhta hai, jaise `(student, course) → instructor` aur `instructor → course`. BCNF ke liye `instructor → course` ko alag table mein todo.
:::

::: card
@q Lossless join aur dependency preservation kya hain?
@a Lossless: tod ke wapas join karo toh exactly original rows aayein, koi spurious row nahi; compulsory hai (common columns ek side ki key hon). Dependency preservation: har FD kisi ek table mein check ho sake. 3NF dono hamesha de sakta hai, BCNF sirf lossless guarantee karta hai.
:::

::: card
@q 4NF kya hai?
@a Multi-valued dependency hatao: ek entity ki do independent lists (student ke phones aur clubs) ek table mein rakhoge toh har phone × har club ki rows banengi. 4NF: har independent list alag table mein. BCNF wali table bhi 4NF tod sakti hai.
:::

::: card
@q Denormalization kab aur kaise karoge?
@a Jab measured read bottleneck ho, read:write ratio high ho, aur thoda stale data chal jaaye. Examples: counter columns, order total, summary tables, materialized views, search index / Redis read models. Hamesha source of truth clear rakho aur consistency ka plan: same transaction, ya events / CDC / outbox se sync, aur periodic reconcile.
:::

::: card
@q Order mein product ki price copy karna denormalization hai?
@a Nahi. Order ke waqt ki price ek alag historical fact hai. Product ki current price badle toh purana bill nahi badalna chahiye. Isi tarah delivery address aur tax rate ka snapshot order pe. Current price se JOIN karna yahan bug hai.
:::

::: card
@q OLTP aur OLAP schema design mein farak?
@a OLTP: live app, chhoti transactions, normalized (3NF), row-store, index se ek-do rows. OLAP: analytics, crores rows pe aggregates, star schema (fact + denormalized dimensions), columnar store (BigQuery, Redshift, Snowflake, ClickHouse), batch ya streaming loads. Analytics production OLTP DB pe mat chalao.
:::

::: card
@q Star schema vs snowflake schema?
@a Star: ek fact table (keys + measures) aur uske around denormalized dimension tables, ek join se slice-dice. Snowflake: dimensions ko aur normalize kiya (product → category → department alag tables), kam redundancy par zyada joins. Warehouses mein usually star prefer hota hai kyunki queries simple aur tez.
:::

::: card
@q 1:1, 1:N aur M:N relationships kaise model karte ho?
@a 1:N: many side pe FK (orders.customer_id). M:N: junction table with composite PK aur relationship ke attributes (employee_projects with role, hours). 1:1: FK + UNIQUE, ya shared PK; alag table tab jab data optional, bada ya sensitive ho. Self-reference: same table mein FK (manager_id), recursive CTE se padho.
:::

::: card
@q Surrogate key vs natural key?
@a Natural: business data se (email, PAN), extra column nahi par badal sakta hai aur har FK mein copy hota hai. Surrogate: generated id (BIGINT, UUIDv7), kabhi nahi badalta, chhota, joins sasta. Practical: surrogate PK + natural column pe UNIQUE. Public APIs mein sequential id expose mat karo, alag random public id rakho.
:::

::: card
@q Har table mein kaunse audit columns rakhoge?
@a `created_at`, `updated_at` (UTC), `created_by`, `updated_by`, `version` (optimistic locking, JPA `@Version`), aur zaroorat ho toh `deleted_at` (soft delete). Poori history chahiye toh alag history table (status changes) ya CDC-based audit log. Ledger jaise data mein update nahi, append-only.
:::

::: card
@q Schema design ke common anti-patterns?
@a Comma-separated ids (1NF todta hai, join/FK nahi), EAV (types aur constraints gayab, har query pivot), polymorphic FK (type + id, real FK nahi ban sakti), god table with dozens of nullable columns, money float mein, timestamps bina timezone. Har ek ka fix: junction table, JSONB ya proper columns, alag FKs, split tables, DECIMAL/paise, UTC.
:::

::: card
@q Food delivery app ke schema mein sabse important design decisions?
@a Entities: users, addresses, restaurants, menu_items, orders, order_items, deliveries, delivery_agents, payments, status history. Order pe price, item name aur address ke snapshots. Money paise mein. Status CHECK + history table + optimistic locking. Indexes access patterns se: `orders(user_id, created_at)`, `orders(restaurant_id, status)`. Payments 1:N with idempotency key. Live location Redis mein, DB mein nahi.
:::

::: card
@q JSON column kab theek hai aur kab nahi?
@a Theek: jab data ek unit ki tarah padha-likha jaata hai aur schema flexible hai (user preferences, product ke category-specific attributes, raw webhook payload). Postgres JSONB pe GIN index bhi ban sakta hai. Galat: jab us pe joins, FKs, constraints ya frequent filters chahiye; tab proper columns ya tables banao.
:::
