# Modifying data: INSERT, UPDATE, DELETE, constraints

Ab tak ke 10 chapters mein humne sirf **padha**: SELECT, JOIN, window functions. Production mein aadha kaam **likhna** hai: naya order insert karo, stock ghatao, purane logs hatao, duplicate saaf karo. Aur yahi woh jagah hai jahan ek galat query sach mein nuksaan karti hai. Galat SELECT se galat report aati hai; galat `UPDATE` bina `WHERE` ke poori table ki salary ek jaisi kar deta hai.

Is chapter mein do hisse hain:

1. **DDL** (Data Definition Language): table banana aur badalna. `CREATE TABLE`, types, constraints (`PRIMARY KEY`, `NOT NULL`, `UNIQUE`, `CHECK`, `DEFAULT`, `FOREIGN KEY`), `ALTER TABLE`, `DROP`.
2. **DML** (Data Manipulation Language): data badalna. `INSERT`, `UPDATE`, `DELETE`, UPSERT, `RETURNING`, soft delete, aur woh **safety habits** jo tumhe production incident se bachaati hain.

::: note
Playground **SQLite** hai, aur har Run pe database **fresh** banta hai. Matlab tum befikar `DELETE FROM employees` chala sakte ho: agli baar sab wapas. Exercises ka grading `RETURNING` clause pe hai: tumhara `INSERT / UPDATE / DELETE` jo rows badalta hai, woh `RETURNING` se wapas aati hain aur expected rows se match hoti hain. Chaaho toh statement ke baad ek `SELECT` bhi likh sakte ho; grader **aakhri** result set dekhta hai.
:::

## DDL vs DML: kaun kya karta hai

| Category | Commands | Kya badalta hai |
|---|---|---|
| DDL | `CREATE`, `ALTER`, `DROP`, `TRUNCATE` | Table ka **structure** (columns, constraints, indexes) |
| DML | `INSERT`, `UPDATE`, `DELETE`, `MERGE` / UPSERT | Table ka **data** (rows) |
| DQL | `SELECT` | Kuch nahi, sirf padhta hai |
| DCL | `GRANT`, `REVOKE` | Permissions |
| TCL | `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT` | Transactions ([chapter 14](#/topic/sql-14)) |

Interview mein ek follow-up aata hai: "DDL transactional hai kya?" Jawab database pe depend karta hai. **Postgres** aur **SQLite** mein DDL transaction ke andar chalta hai aur rollback ho sakta hai (`BEGIN; DROP TABLE x; ROLLBACK;` table wapas). **MySQL** mein zyada tar DDL **implicit commit** karta hai: `ALTER TABLE` chalate hi pichla transaction commit ho jaata hai, aur DDL ko rollback nahi kar sakte. Migration scripts likhte waqt yeh farak bahut matter karta hai.

## CREATE TABLE: types aur constraints

Ek table jo almost saare constraints dikhati hai: ek food delivery app ke restaurants aur menu items.

```sql
CREATE TABLE restaurants (
  restaurant_id  INTEGER PRIMARY KEY,                 -- auto-assigned in SQLite
  name           TEXT    NOT NULL,
  fssai_license  TEXT    NOT NULL UNIQUE,             -- no two restaurants share a licence
  city           TEXT    NOT NULL DEFAULT 'Bengaluru',
  rating         REAL    CHECK (rating BETWEEN 0 AND 5),
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at     TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE menu_items (
  item_id        INTEGER PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL
                 REFERENCES restaurants(restaurant_id) ON DELETE CASCADE,
  name           TEXT    NOT NULL,
  price          INTEGER NOT NULL CHECK (price > 0),   -- paise or rupees, never floats for money
  is_veg         INTEGER NOT NULL,
  UNIQUE (restaurant_id, name)                          -- table-level, composite
);
```

Har constraint ka kaam ek line mein:

| Constraint | Kya guarantee deta hai | Kab lagao |
|---|---|---|
| `PRIMARY KEY` | Har row ki unique, non-null pehchaan. Ek table mein ek hi. | Hamesha. Har table ka PK ho. |
| `NOT NULL` | Value dena compulsory | Jo column business ke liye zaroori hai |
| `UNIQUE` | Do rows mein same value nahi (NULL allowed, aur kai NULL bhi chalte hain) | Email, phone, licence, natural keys |
| `CHECK (...)` | Har row pe ek boolean condition true (ya NULL) honi chahiye | Range, enum jaisi values, `end_date >= start_date` |
| `DEFAULT x` | Value na do toh yeh lag jaaye | Flags, timestamps, status |
| `FOREIGN KEY` / `REFERENCES` | Value parent table mein exist karni chahiye | Har relationship column |

### Data types: thoda dialect ka khel

| Kya store karna hai | Postgres | MySQL | SQLite |
|---|---|---|---|
| Integer id | `BIGINT GENERATED ALWAYS AS IDENTITY` / `BIGSERIAL` | `BIGINT AUTO_INCREMENT` | `INTEGER PRIMARY KEY` |
| Text | `TEXT`, `VARCHAR(n)` | `VARCHAR(n)`, `TEXT` | `TEXT` |
| Paisa (money) | `NUMERIC(12,2)` ya paise mein `BIGINT` | `DECIMAL(12,2)` | `INTEGER` (paise) |
| Date / time | `DATE`, `TIMESTAMPTZ` | `DATE`, `DATETIME`, `TIMESTAMP` | `TEXT` ('YYYY-MM-DD') ya `INTEGER` epoch |
| Boolean | `BOOLEAN` | `TINYINT(1)` / `BOOLEAN` | `INTEGER` 0/1 |
| JSON | `JSONB` | `JSON` | `TEXT` + JSON functions |

SQLite ka type system **flexible** hai: column ka type sirf ek "affinity" (suggestion) hai, aur `INTEGER` column mein bhi text chala jaata hai. Strict checking chahiye toh table ke end mein `STRICT` likho (`CREATE TABLE t (...) STRICT;`, naye SQLite versions mein). Postgres aur MySQL (strict mode mein) galat type pe error dete hain.

::: warn
**Paisa kabhi `FLOAT` / `DOUBLE` mein mat rakho.** `0.1 + 0.2` binary floating point mein `0.30000000000000004` hai. Rupees ke liye `DECIMAL(12,2)` / `NUMERIC`, ya poore paise integer mein (`price_paise BIGINT`). Payments wale interview mein yeh line zaroor bolna.
:::

### PRIMARY KEY aur auto-increment

SQLite mein `INTEGER PRIMARY KEY` column table ke internal **rowid** ka alias hota hai. Insert mein value nahi doge toh SQLite khud `max(rowid) + 1` de deta hai. `AUTOINCREMENT` keyword lagao toh SQLite guarantee karta hai ki delete hui id dobara use nahi hogi (thoda extra cost ke saath). Postgres mein `GENERATED ... AS IDENTITY` (ya purana `SERIAL`) ek **sequence** se number leta hai; MySQL `AUTO_INCREMENT` counter se. Teeno mein ek baat common: **ids mein gaps normal hain** (rollback hua insert bhi number kha jaata hai). "Ids continuous honi chahiye" maan ke logic mat likho.

Composite primary key bhi hoti hai: `employee_projects` ka PK `(emp_id, project_id)` hai, yaani ek employee ek project pe ek hi baar.

### NULL aur UNIQUE ka twist

`UNIQUE(email)` ke saath do rows mein `email = NULL` allowed hai, kyunki SQL mein NULL kisi ke barabar nahi (khud ke bhi nahi). Postgres, MySQL, SQLite teeno yahi karte hain. Postgres 15+ mein `UNIQUE NULLS NOT DISTINCT` likh ke ise band kar sakte ho. Interview mein pooche "email unique hai par optional bhi" toh yahi behaviour chahiye.

### CHECK constraints

`CHECK` row-level rule hai. Woh sirf **usi row** ke columns dekh sakta hai, doosri table ya doosri rows nahi (uske liye trigger ya application logic). Ek gotcha: CHECK **NULL ko pass** kar deta hai, kyunki `NULL BETWEEN 0 AND 5` UNKNOWN hai, FALSE nahi. Isliye `rating` NULL ho sakta hai; compulsory chahiye toh saath mein `NOT NULL` bhi lagao.

MySQL mein CHECK sirf **8.0.16 se enforce** hota hai; usse pehle woh parse karke chupchaap ignore kar deta tha. Purane MySQL codebase mein CHECK dekh ke bharosa mat karna.

## Foreign keys aur ON DELETE

Foreign key kehta hai: `menu_items.restaurant_id` ki har value `restaurants` mein honi chahiye. Ab sawaal: parent (restaurant) delete ho toh children (menu items) ka kya?

| Option | Parent delete hone pe child ka kya | Kab use karo |
|---|---|---|
| `NO ACTION` / `RESTRICT` (default) | Delete **fail** ho jaata hai jab tak children hain | Orders, payments: jo data kabhi chupchaap gayab nahi hona chahiye |
| `CASCADE` | Children bhi delete | Parent ke bina child ka koi matlab nahi: menu items, order items, cart items |
| `SET NULL` | Child ka FK column NULL | Optional relationship: employee ka manager chala gaya, employee rehta hai |
| `SET DEFAULT` | Child ka FK column default value | Rare |

`ON UPDATE CASCADE` bhi hota hai (parent ka PK badle toh children mein bhi badle), par PK badalna khud ek smell hai.

```sql
-- employees.manager_id should become NULL when the manager row is deleted
CREATE TABLE staff (
  emp_id      INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  manager_id  INTEGER REFERENCES staff(emp_id) ON DELETE SET NULL
);
```

::: warn
**SQLite mein foreign keys default OFF hain** (purani compatibility ke liye). Har connection pe `PRAGMA foreign_keys = ON;` chalana padta hai, tabhi FK check hota hai aur `ON DELETE CASCADE` kaam karta hai. Playground (sql.js) mein bhi default OFF hai: `DELETE FROM departments WHERE dept_id = 1;` chal jaayega aur Engineering ke employees ka `dept_id` ek aisi department ko point karega jo hai hi nahi (orphan rows). Ek baar khud try karo: pehle bina PRAGMA, phir `PRAGMA foreign_keys = ON;` ke saath: doosri baar "FOREIGN KEY constraint failed" aayega. Postgres aur MySQL InnoDB mein FK hamesha ON hain.
:::

### CASCADE ka khatra

`ON DELETE CASCADE` convenient hai par ek `DELETE FROM customers WHERE id = 5` chupchaap uske orders, order items, reviews, sab uda sakta hai, chain mein. Isliye:

- Money / audit wale data (orders, payments, ledger) pe CASCADE mat lagao. `RESTRICT` rakho, aur customer ko **soft delete** karo (neeche).
- CASCADE wahan jahan child sach mein parent ka hissa hai (composition): order → order_items, post → post_likes.
- Har FK column pe **index** banao. Postgres FK column pe khud index nahi banata; bina index ke parent ka delete har child table ko **full scan** karta hai, aur locks bhi lambe chalte hain. MySQL InnoDB FK ke liye index khud bana deta hai agar nahi hai.

## ALTER TABLE: structure badalna

```sql
ALTER TABLE restaurants ADD COLUMN phone TEXT;              -- new nullable column
ALTER TABLE restaurants RENAME COLUMN phone TO contact_no;
ALTER TABLE restaurants DROP COLUMN contact_no;
ALTER TABLE restaurants RENAME TO outlets;
```

Postgres / MySQL mein aur bhi bahut kuch:

```sql
-- PostgreSQL
ALTER TABLE orders ALTER COLUMN status SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT chk_amount CHECK (amount >= 0);
ALTER TABLE orders ALTER COLUMN amount TYPE NUMERIC(12,2);

-- MySQL
ALTER TABLE orders MODIFY COLUMN status VARCHAR(20) NOT NULL;
```

SQLite ka `ALTER TABLE` limited hai: rename table, rename column, add column, drop column. Column ka type badalna ya baad mein constraint jodna ho toh "naya table banao, data copy karo, purana drop, naye ko rename" wala rebuild karna padta hai.

### Production mein ALTER: online migrations

Bade table pe ALTER sirf syntax ka sawaal nahi, **locking** ka hai. Kuch rules jo senior engineers follow karte hain:

- **Nullable column add karna sasta hai** (Postgres 11+ mein `DEFAULT` ke saath bhi, metadata change hi hota hai). `NOT NULL` column ko default ke bina add karna existing rows pe fail hoga.
- **Column ka type badalna** aksar poori table rewrite karta hai, aur us dauraan writes block ho sakte hain. MySQL mein `pt-online-schema-change` / `gh-ost` jaise tools shadow table bana ke copy karte hain.
- **Expand → migrate → contract**: column rename karna hai toh pehle naya column add karo (expand), app dono mein likhe, data backfill karo (batches mein), app naye se padhe, phir purana drop karo (contract). Har step alag deploy. Isse zero-downtime migration hota hai. Flyway / Liquibase scripts isi order mein likho.
- Postgres mein index bina writes block kiye banana ho toh `CREATE INDEX CONCURRENTLY` ([chapter 12](#/topic/sql-12)).

## DROP vs TRUNCATE vs DELETE

Interview ka favourite comparison:

| | `DELETE FROM t [WHERE ...]` | `TRUNCATE TABLE t` | `DROP TABLE t` |
|---|---|---|---|
| Kya hatata hai | Rows (WHERE ke hisaab se, ya saari) | Saari rows | Poori table: data + structure + indexes |
| WHERE | ✓ | ✗ | ✗ |
| Kaise | Row by row, har row log hoti hai | Data pages / file hi chhod deta hai | Table ka definition bhi hat jaata hai |
| Speed bade table pe | Slow | Bahut fast | Fast |
| Triggers | Row triggers chalte hain | Row triggers nahi chalte | Nahi |
| Auto-increment | Reset nahi hota | Usually reset (MySQL; Postgres mein `RESTART IDENTITY` likhna padta hai) | Table hi nahi rahi |
| Rollback | ✓ (transaction mein) | Postgres: ✓. MySQL: ✗ (DDL, implicit commit) | Postgres/SQLite: ✓. MySQL: ✗ |
| FK se referenced table | Row-wise check | MySQL mein error; Postgres mein `CASCADE` chahiye | Pehle FK hatana padta hai (ya `CASCADE`) |

**SQLite mein `TRUNCATE` command hai hi nahi.** Wahan `DELETE FROM t;` (bina WHERE) likhte hain, aur SQLite andar se ise "truncate optimization" se fast kar deta hai (jab triggers na hon).

::: interview
"DELETE aur TRUNCATE mein farak?" Teen points bolo: (1) DELETE row-level hai, WHERE leta hai, har row log karta hai, triggers chalata hai; TRUNCATE poori table ek jhatke mein khaali karta hai, minimal logging. (2) TRUNCATE usually identity reset karta hai. (3) MySQL mein TRUNCATE DDL hai (implicit commit, rollback nahi), Postgres mein transactional hai. Bonus: bade table se "thodi" rows hatani hon toh DELETE ko batches mein chalao.
:::

## INSERT: single, multi-row, INSERT ... SELECT

### Single row

```sql
INSERT INTO departments (dept_id, dept_name, location)
VALUES (8, 'Data Science', 'Hyderabad');
```

**Hamesha column list likho.** `INSERT INTO departments VALUES (8, 'Data Science', 'Hyderabad')` bhi chalta hai, par kal kisi ne table mein naya column joda ya order badla, toh yeh query ya toh fail hogi ya galat column mein data daalegi. Column list likhne se jo column chhoda, usme `DEFAULT` (ya NULL) lagta hai.

### Multi-row

```sql
INSERT INTO projects (project_name, dept_id, start_date, budget)
VALUES ('Fraud Detection', 1, '2025-04-01', 2500000),
       ('Brand Refresh',   4, '2025-04-15',  900000);
```

Ek statement, kai rows. Network round trips kam, aur poora statement **atomic** hai: ek row constraint todti hai toh koi row insert nahi hoti. Java mein yahi kaam JDBC batch (`addBatch` / `executeBatch`) ya Hibernate batching se hota hai; MySQL driver mein `rewriteBatchedStatements=true` batch ko multi-row INSERT bana deta hai.

### INSERT ... SELECT

Doosri query ka result seedha table mein:

```sql
-- archive all cancelled orders into an archive table with the same columns
INSERT INTO orders_archive (order_id, customer_id, order_date, status, payment_method)
SELECT order_id, customer_id, order_date, status, payment_method
FROM orders
WHERE status = 'cancelled';
```

Data kabhi application tak aata hi nahi, database ke andar hi copy hota hai. Backfill, archival, summary tables (daily aggregates) sab isi se. `VALUES` ki jagah `SELECT` aata hai; column count aur order match hona chahiye.

Ek related shortcut: `CREATE TABLE new_t AS SELECT ...` (CTAS) query se naya table bana deta hai. Par dhyan: CTAS constraints, PK aur indexes copy **nahi** karta, sirf columns aur data.

## UPDATE: simple, subquery wala, UPDATE ... FROM

### Simple

```sql
UPDATE employees
SET salary = salary + 5000,
    bonus  = COALESCE(bonus, 0) + 1000
WHERE emp_id = 13;
```

`SET` mein right side **purani** values dekhta hai. `SET a = b, b = a` standard SQL mein (aur Postgres, SQLite mein) dono ko **swap** karta hai, kyunki dono expressions purani row pe evaluate hote hain. MySQL yahan alag hai: woh left se right assign karta hai, toh wahan dono same ho jaate hain. Chhota sa trivia, par interviewer ko pasand aata hai.

### WHERE mein subquery

Department ka naam pata hai, id nahi:

```sql
UPDATE employees
SET salary = salary * 105 / 100
WHERE dept_id = (SELECT dept_id FROM departments WHERE dept_name = 'Marketing');
```

Scalar subquery ek value deta hai. Woh **zero** rows de (naam galat likha) toh `dept_id = NULL` kisi row pe true nahi, koi update nahi. Do rows de toh Postgres/MySQL error dete hain ("more than one row returned"); SQLite chupchaap pehli value le leta hai. Safe pattern: `WHERE dept_id IN (SELECT ...)`.

Integer arithmetic dhyan se: `salary * 105 / 100` integers mein exact hai jab tak divide ka result poora ho. `salary * 1.05` decimal deta hai; integer column mein wapas daaloge toh rounding ka sawaal aayega. Paise ke liye hamesha socho: round kab aur kaise?

### Correlated subquery se SET

Har row ke liye alag value, doosri table se:

```sql
-- set each project's budget to 1 lakh per hour/week committed by its team
UPDATE projects
SET budget = (SELECT SUM(ep.hours_per_week) * 100000
              FROM employee_projects ep
              WHERE ep.project_id = projects.project_id)
WHERE EXISTS (SELECT 1 FROM employee_projects ep
              WHERE ep.project_id = projects.project_id);
```

Do cheezein note karo:

1. Subquery andar `projects.project_id` (bahar wali table) use karta hai: yahi **correlated** hai, har row ke liye ek baar chalta hai.
2. `WHERE EXISTS (...)` **zaroori** hai. Uske bina jin projects ka koi employee nahi, unka subquery NULL dega aur `budget` NULL ho jaayega. Column `NOT NULL` hota toh poora statement fail. Yeh correlated UPDATE ka sabse common bug hai (exercise 6 isi pe hai).

### UPDATE ... FROM (join wala update)

Wahi kaam join se, jo bade data pe aksar tez aur padhne mein saaf hota hai:

```sql
-- PostgreSQL and SQLite 3.33+
UPDATE projects
SET budget = t.total_hours * 100000
FROM (SELECT project_id, SUM(hours_per_week) AS total_hours
      FROM employee_projects
      GROUP BY project_id) AS t
WHERE t.project_id = projects.project_id;

-- MySQL: join directly in the UPDATE
UPDATE projects p
JOIN (SELECT project_id, SUM(hours_per_week) AS total_hours
      FROM employee_projects
      GROUP BY project_id) t ON t.project_id = p.project_id
SET p.budget = t.total_hours * 100000;
```

Inner join hai, toh jin projects ka match nahi woh touch hi nahi hote: `WHERE EXISTS` ki zaroorat nahi. Ek trap: agar FROM wali side ek target row se **kai rows** match kare, toh kaunsi value lagegi yeh undefined hai. Isliye pehle `GROUP BY` karke ek row per key banao, jaise upar.

::: warn
**MySQL ka error 1093**: `UPDATE employees SET ... WHERE salary < (SELECT AVG(salary) FROM employees)` MySQL mein fail hota hai ("You can't specify target table for update in FROM clause"), kyunki subquery usi table ko padh raha hai jo update ho rahi hai. Workaround: subquery ko ek aur derived table mein lapeto (`SELECT avg_sal FROM (SELECT AVG(salary) AS avg_sal FROM employees) x`) ya JOIN wala UPDATE. Postgres aur SQLite ise allow karte hain.
:::

## DELETE: WHERE, subquery, duplicates

```sql
DELETE FROM reviews WHERE rating <= 2;

-- delete customers who never placed an order
DELETE FROM customers
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = customers.customer_id);
```

**Duplicate rows hatana** ek classic interview sawaal hai ("keep the earliest, delete the rest"). Do tareeke:

```sql
-- 1) correlated: delete a row if an "earlier twin" exists
DELETE FROM logins
WHERE EXISTS (SELECT 1 FROM logins l2
              WHERE l2.user_id = logins.user_id
                AND DATE(l2.login_time) = DATE(logins.login_time)
                AND l2.login_id < logins.login_id);

-- 2) window function: number each group, delete everything after the first
DELETE FROM logins
WHERE login_id IN (
  SELECT login_id FROM (
    SELECT login_id,
           ROW_NUMBER() OVER (PARTITION BY user_id, DATE(login_time)
                              ORDER BY login_time, login_id) AS rn
    FROM logins) AS x
  WHERE rn > 1);
```

Dusra tareeka [chapter 8](#/topic/sql-08) ka `ROW_NUMBER` hai, aur "kaunsa rakhna hai" ka rule (`ORDER BY login_time`) saaf dikhta hai. LeetCode ka *Delete Duplicate Emails* yahi hai. Fir dobara hone se rokna ho toh `UNIQUE` constraint lagao; cleanup ke baad hi lagega, kyunki existing duplicates ke saath unique index ban hi nahi paata.

**Bade table se bulk delete** (jaise 90 din purane logs) ek hi `DELETE` mein mat karo: ek lamba transaction, bahut saare locks, replication lag, aur rollback ho toh utna hi lamba. Batches mein karo:

```sql
-- PostgreSQL: repeat until 0 rows affected
DELETE FROM app_logs
WHERE id IN (SELECT id FROM app_logs
             WHERE created_at < now() - interval '90 days'
             LIMIT 5000);
```

Aur agar har din aisa karna hai, toh table ko date se **partition** karo aur purana partition `DROP` karo: millions rows ka delete ek metadata operation ban jaata hai.

## UPSERT: insert karo, ya ho toh update karo

Sawaal: "Product ka daily view count badhao; aaj ki row nahi hai toh 1 se banao." Naive tareeka: pehle SELECT, phir INSERT ya UPDATE. Isme **race condition** hai: do requests ek saath SELECT karein, dono ko row nahi mili, dono INSERT karein, ek unique constraint pe fail. UPSERT yeh ek **atomic statement** mein karta hai.

### SQLite aur Postgres: ON CONFLICT

```sql
CREATE TABLE page_views (
  page   TEXT NOT NULL,
  day    TEXT NOT NULL,
  views  INTEGER NOT NULL,
  PRIMARY KEY (page, day)
);

INSERT INTO page_views (page, day, views)
VALUES ('/home', '2025-03-01', 1)
ON CONFLICT (page, day) DO UPDATE SET views = views + excluded.views;
```

- `ON CONFLICT (page, day)` = conflict target. Ispe ek **unique constraint ya PK** hona zaroori hai; UPSERT usi se pehchaanta hai ki row "already hai".
- `excluded` = woh row jo insert hone wali thi (naya data). `views` akela = existing row ki value. Postgres mein `page_views.views + EXCLUDED.views` likhna padta hai agar ambiguity ho.
- `DO UPDATE ... WHERE ...` se conditional update bhi hota hai: "sirf tab update karo jab naya version purane se bada ho".
- `ON CONFLICT DO NOTHING`: duplicate aaye toh chupchaap ignore. **Idempotent consumers** ka favourite: Kafka message dobara aaya, `INSERT INTO processed_events (event_id) VALUES (?) ON CONFLICT DO NOTHING`, aur affected rows 0 hai toh skip ([hld-17](#/topic/hld-17)).

SQLite mein ek purana shortcut bhi hai: `INSERT OR REPLACE` / `REPLACE INTO`. Dhyan: yeh conflict pe purani row **delete karke nayi insert** karta hai, update nahi. Jo columns tumne nahi diye woh default pe reset, aur FK `ON DELETE CASCADE` ho toh children bhi ud sakte hain. `ON CONFLICT DO UPDATE` safer hai. `INSERT OR IGNORE` = `DO NOTHING`.

### MySQL: ON DUPLICATE KEY UPDATE

```sql
INSERT INTO page_views (page, day, views)
VALUES ('/home', '2025-03-01', 1) AS new
ON DUPLICATE KEY UPDATE views = page_views.views + new.views;
```

Purane MySQL code mein `VALUES(views)` dikhega (`views = views + VALUES(views)`); woh 8.0.20 se deprecated hai, naya tareeka row alias (`AS new`) hai. MySQL conflict target nahi leta: **koi bhi** unique key toote toh update chalta hai. Table pe do unique keys hon toh yeh surprise de sakta hai. Affected rows: insert pe 1, update pe 2, no change pe 0.

### MERGE

Standard SQL ka `MERGE` (Postgres 15+, SQL Server, Oracle) zyada general hai: source table ko target se match karo, `WHEN MATCHED THEN UPDATE`, `WHEN NOT MATCHED THEN INSERT`, `WHEN MATCHED AND ... THEN DELETE`. Batch sync jobs (staging table → main table) ke liye accha hai. Concurrency ke liye `ON CONFLICT` zyada safe hai, kyunki MERGE ka match check unique constraint ki tarah race-proof nahi hai.

## RETURNING: jo badla, woh wapas lo

Insert ke baad naya id chahiye, update ke baad nayi value, delete ke baad kya hata: sab ek hi round trip mein.

```sql
INSERT INTO departments (dept_name, location)
VALUES ('Data Science', 'Hyderabad')
RETURNING dept_id;

UPDATE products SET stock = stock - 1
WHERE product_id = 3 AND stock > 0
RETURNING product_id, stock;

DELETE FROM reviews WHERE rating = 2
RETURNING review_id, product_id;
```

| Database | Support |
|---|---|
| PostgreSQL | `RETURNING` (INSERT / UPDATE / DELETE; MERGE mein Postgres 17 se) |
| SQLite | `RETURNING` (3.35+) |
| MySQL | Nahi. Insert ke baad `LAST_INSERT_ID()`; JDBC mein `getGeneratedKeys()`. (MariaDB mein INSERT/DELETE ke saath RETURNING hai) |
| SQL Server | `OUTPUT inserted.*, deleted.*` |

Kuch SQLite-specific details: RETURNING ki rows ka **order guaranteed nahi** (isliye exercises `@ordered false` hain), aur `UPDATE ... FROM` mein RETURNING sirf target table ke columns dekh sakta hai, FROM wali table ke nahi. RETURNING mein top-level aggregate (`SUM(...)`) bhi nahi chalta.

Java side pe: Spring Data JPA `save()` ke baad entity mein id khud aa jaati hai (Hibernate `IDENTITY` strategy andar se generated keys use karti hai). Plain JDBC mein `prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)`.

## Soft delete

Row ko sach mein hatane ki jagah ek flag lagao:

```sql
ALTER TABLE customers ADD COLUMN deleted_at TEXT;   -- NULL = active

-- "delete"
UPDATE customers SET deleted_at = CURRENT_TIMESTAMP WHERE customer_id = 8;

-- every normal query now filters
SELECT * FROM customers WHERE deleted_at IS NULL;
```

| Fayde | Nuksaan |
|---|---|
| Undo possible ("account restore") | **Har** query mein `deleted_at IS NULL` yaad rakhna padta hai; ek bhooli toh deleted data UI mein |
| Audit / history bachi rehti hai | `UNIQUE(email)` toot jaata hai: deleted user ka email naya user use nahi kar paata |
| FK wale children (orders) safe rehte hain | Table badhti rehti hai, indexes mein dead rows |

UNIQUE wala problem ka fix: **partial unique index** (Postgres, SQLite): `CREATE UNIQUE INDEX uq_active_email ON customers(email) WHERE deleted_at IS NULL;` sirf active rows pe uniqueness. MySQL mein partial index nahi hai; wahan generated column ya `(email, deleted_marker)` jaisi tricks lagti hain. Hibernate mein `@SQLDelete` + `@SQLRestriction` (purana `@Where`) se soft delete automatic hota hai. GDPR / "right to be forgotten" mein soft delete kaafi nahi: personal data sach mein hatana ya anonymize karna padta hai.

## Safety habits: production DB pe likhne se pehle

Yeh section chapter ka sabse kaam ka hissa hai. Har senior engineer ki ek kahani hoti hai "jab maine bina WHERE ke UPDATE chala diya".

1. **Pehle SELECT chalao.** `UPDATE employees SET ... WHERE <cond>` likhne se pehle `SELECT COUNT(*), MIN(...), MAX(...) FROM employees WHERE <cond>`. Expected 5 rows thi aur 50000 aayi? Ruk jao. Phir SELECT ko UPDATE mein badlo, **WHERE ko touch kiye bina**.
2. **Transaction mein lapeto.** `BEGIN;` → statement → affected rows dekho → `SELECT` se verify → tab `COMMIT;`, warna `ROLLBACK;`. (MySQL / Postgres clients mein autocommit default ON hai, matlab har statement turant permanent. [Chapter 14](#/topic/sql-14) mein detail.)
3. **Affected row count padho.** Client batata hai "UPDATE 5". `RETURNING` se exact rows bhi dikh jaati hain.
4. **Safe-update mode.** MySQL mein `SET sql_safe_updates = 1;` bina key-wale WHERE ya LIMIT ke UPDATE/DELETE ko mana kar deta hai (MySQL Workbench mein default ON hai).
5. **Bade changes batches mein**, off-peak, aur pehle staging pe. Ek `UPDATE` jo 2 crore rows chhuta hai, ek lamba lock aur replication lag hai.
6. **Backup / point-in-time recovery** pata ho kaise kaam karta hai, *pehle se*. Aur prod access read-only by default.

```sql
BEGIN;
UPDATE employees SET salary = salary * 110 / 100 WHERE dept_id = 3;
-- client says: 5 rows affected. Expected 5? Check:
SELECT emp_id, salary FROM employees WHERE dept_id = 3;
COMMIT;      -- or ROLLBACK; if anything looks wrong
```

::: interview
"Tumne galti se prod pe galat UPDATE chala diya. Ab?" Achha jawab: (1) agar transaction abhi open hai toh `ROLLBACK`. (2) Commit ho gaya toh turant team ko batao, writes rok do agar data aur bigad raha hai. (3) Point-in-time recovery se ek alag instance pe us second se pehle ka snapshot restore karo, wahan se sahi values nikaal ke `UPDATE ... FROM` se wapas bharo. (4) Post-mortem: safe-update mode, review wali migration process, read-only default access. Interviewer yahan honesty aur process dekhta hai.
:::

## Dialect cheat table

| Feature | PostgreSQL | MySQL 8 | SQLite |
|---|---|---|---|
| Auto id | `GENERATED ... AS IDENTITY` / `SERIAL` | `AUTO_INCREMENT` | `INTEGER PRIMARY KEY` |
| Upsert | `ON CONFLICT (cols) DO UPDATE / NOTHING`, `MERGE` | `ON DUPLICATE KEY UPDATE`, `INSERT IGNORE` | `ON CONFLICT ... DO UPDATE / NOTHING`, `INSERT OR IGNORE / REPLACE` |
| Returning rows | `RETURNING` | ✗ (`LAST_INSERT_ID()`) | `RETURNING` |
| Join in UPDATE | `UPDATE t SET ... FROM s WHERE ...` | `UPDATE t JOIN s ON ... SET ...` | `UPDATE t SET ... FROM s WHERE ...` |
| Join in DELETE | `DELETE FROM t USING s WHERE ...` | `DELETE t FROM t JOIN s ON ...` | subquery (`WHERE id IN (...)`) |
| TRUNCATE | ✓ transactional | ✓ DDL, implicit commit | ✗ (`DELETE FROM t`) |
| Transactional DDL | ✓ | ✗ | ✓ |
| FK enforcement | Always | InnoDB: always | `PRAGMA foreign_keys = ON` |
| CHECK enforced | ✓ | 8.0.16+ | ✓ |

## Quick recap

- DDL structure badalta hai (`CREATE / ALTER / DROP / TRUNCATE`), DML data (`INSERT / UPDATE / DELETE / UPSERT`). MySQL mein DDL implicit commit karta hai; Postgres aur SQLite mein DDL rollback ho sakta hai.
- Constraints database ki aakhri line of defence hain: `PRIMARY KEY`, `NOT NULL`, `UNIQUE` (NULLs allowed), `CHECK` (NULL pass karta hai), `DEFAULT`, `FOREIGN KEY` (`ON DELETE CASCADE / SET NULL / RESTRICT`). SQLite mein FK ke liye `PRAGMA foreign_keys = ON`.
- Paisa `DECIMAL` ya integer paise mein, kabhi float nahi. Ids mein gaps normal hain.
- INSERT mein column list hamesha. Multi-row INSERT atomic hai. `INSERT ... SELECT` data ko database ke andar copy karta hai.
- Correlated `UPDATE ... SET col = (subquery)` ke saath `WHERE EXISTS` lagao, warna unmatched rows NULL ho jaati hain. `UPDATE ... FROM` (Postgres/SQLite) aur `UPDATE ... JOIN` (MySQL) join wale updates hain; FROM side ek row per key ho.
- DELETE row-wise aur rollback-able hai; TRUNCATE poori table ek saath; DROP structure bhi. SQLite mein TRUNCATE nahi hai. Bade deletes batches mein, ya partitions drop karo.
- UPSERT = `INSERT ... ON CONFLICT (key) DO UPDATE SET col = excluded.col` (MySQL: `ON DUPLICATE KEY UPDATE`). SELECT-then-INSERT race-prone hai. `REPLACE` delete + insert hai, update nahi.
- `RETURNING` (Postgres, SQLite) badli hui rows wapas deta hai; MySQL mein `LAST_INSERT_ID()` / `getGeneratedKeys()`.
- Soft delete = `deleted_at` column + har query mein filter + partial unique index.
- Safety: pehle SELECT, phir transaction, affected rows check, batches, safe-update mode.

Ab 6 exercises. Har ek ek **single statement** hai jo `RETURNING` se badli hui rows wapas deta hai. Pehle us WHERE ko `SELECT` bana ke chalao, dekho kaunsi rows aa rahi hain, tab DML likho: wahi habit jo production mein bachaati hai.

::: sql sql-11-01
@schema company
@prompt
Company ne Hyderabad mein ek nayi **Data Science** team khadi ki hai. `departments` table mein iski row insert karo:

- `dept_name` = `'Data Science'`, `location` = `'Hyderabad'`.
- `dept_id` **khud mat do**. `dept_id INTEGER PRIMARY KEY` hai, toh SQLite agla number khud dega.

Statement ke end mein `RETURNING dept_id, dept_name, location` lagao, taaki naya id dikh jaaye.

Columns, isi order mein: `dept_id`, `dept_name`, `location`.

Check: naya `dept_id` 8 aana chahiye (abhi 1 se 7 tak hain).
@hint
`INSERT INTO departments (dept_name, location) VALUES (...)`. Column list mein `dept_id` mat likho. `RETURNING` statement ke bilkul end mein, semicolon se pehle.
@solution
INSERT INTO departments (dept_name, location)
VALUES ('Data Science', 'Hyderabad')
RETURNING dept_id, dept_name, location;
@ordered false
:::

::: sql sql-11-02
@schema company
@prompt
Sales team ne target tod diya. **Sales department** ke har employee ki salary **10%** badhao.

- Department ka id hardcode mat karo: `departments` table se `dept_name = 'Sales'` ke through dhoondho.
- Nayi salary integer rehni chahiye (sabki salary 10 se divisible hai, toh integer arithmetic exact hai).
- Badli hui rows `RETURNING` se wapas do.

Columns, isi order mein: `emp_id`, `first_name`, `salary` (nayi salary).

Check: 5 rows aani chahiye, aur Sahil (16) ki nayi salary 132000 honi chahiye.
@hint
`UPDATE employees SET salary = salary * 110 / 100 WHERE dept_id = (SELECT dept_id FROM departments WHERE ...)`. Pehle `SELECT emp_id, first_name, salary FROM employees WHERE dept_id = (...)` chala ke dekho 5 rows aati hain ya nahi.
@solution
UPDATE employees
SET salary = salary * 110 / 100
WHERE dept_id = (SELECT dept_id FROM departments WHERE dept_name = 'Sales')
RETURNING emp_id, first_name, salary;
@ordered false
:::

::: sql sql-11-03
@schema activity
@prompt
Analytics team ko "daily active" ginne ke liye har user ka **ek din mein ek hi login** chahiye. `logins` mein kuch users ne ek hi din do baar login kiya hai.

**Duplicate same-day logins delete karo**: har `(user_id, din)` ke liye sabse **pehla** login (sabse chhota `login_time`) rakho, baaki us din ke saare logins hata do.

- Din = `DATE(login_time)`.
- Deleted rows `RETURNING` se wapas do.

Columns, isi order mein: `login_id`, `user_id`, `login_time` (deleted rows ke).

Check: 2 rows delete honi chahiye, dono raat wale logins (Aman ka 3 January ka 21:05 wala, aur Chen ka 7 January ka 22:40 wala).
@hint
Ek row tab delete karo jab **usi user ka, usi din ka, usse pehle ka** koi login exist kare: `DELETE FROM logins WHERE EXISTS (SELECT 1 FROM logins l2 WHERE l2.user_id = logins.user_id AND DATE(l2.login_time) = DATE(logins.login_time) AND l2.login_time < logins.login_time)`. Alias andar wali table ko do, bahar wali ko naam se refer karo.
@solution
DELETE FROM logins
WHERE EXISTS (SELECT 1
              FROM logins l2
              WHERE l2.user_id = logins.user_id
                AND DATE(l2.login_time) = DATE(logins.login_time)
                AND l2.login_time < logins.login_time)
RETURNING login_id, user_id, login_time;
@ordered false
:::

::: sql sql-11-04
@schema company
@prompt
`salary_history` mein sirf kuch employees ki history hai. HR chahta hai ki **Engineering** (`dept_id = 1`) ke har employee ki kam se kam ek entry ho.

Engineering ke jin employees ki `salary_history` mein **ek bhi row nahi** hai, unke liye ek row insert karo:

- `emp_id` = employee ka id
- `salary` = unki current salary (`employees.salary`)
- `effective_from` = unki `hire_date`

Ek hi `INSERT ... SELECT` statement, aur `RETURNING emp_id, salary, effective_from`.

Columns, isi order mein: `emp_id`, `salary`, `effective_from`.

Check: 5 rows insert honi chahiye; Priya (2) ki row `(2, 220000, '2016-06-15')` hai.
@hint
`INSERT INTO salary_history (emp_id, salary, effective_from) SELECT e.emp_id, e.salary, e.hire_date FROM employees e WHERE e.dept_id = 1 AND NOT EXISTS (...)`. `NOT EXISTS` mein `salary_history` ko `emp_id` pe match karo. `VALUES` ki jagah `SELECT` aata hai.
@solution
INSERT INTO salary_history (emp_id, salary, effective_from)
SELECT e.emp_id, e.salary, e.hire_date
FROM employees e
WHERE e.dept_id = 1
  AND NOT EXISTS (SELECT 1 FROM salary_history h WHERE h.emp_id = e.emp_id)
RETURNING emp_id, salary, effective_from;
@ordered false
:::

::: sql sql-11-05
@schema activity
@prompt
Indiranagar store ka POS system der se sync hua aur do entries bheji:

| sale_date | store | amount |
|---|---|---|
| 2025-01-04 | Indiranagar | 52000 |
| 2025-01-14 | Indiranagar | 3000 |

`daily_sales` ka primary key `(sale_date, store)` hai. 4 January ki row abhi **nahi** hai, toh woh nayi banni chahiye. 14 January ki row **already** hai (45800), toh nayi row banane ki jagah `3000` **existing amount mein jod do**.

Ek hi UPSERT statement likho (`INSERT ... ON CONFLICT ... DO UPDATE`), aur `RETURNING sale_date, store, amount`.

Columns, isi order mein: `sale_date`, `store`, `amount`.

Check: 14 January ka amount 48800 ho jaana chahiye.
@hint
`INSERT INTO daily_sales (sale_date, store, amount) VALUES (...), (...) ON CONFLICT (sale_date, store) DO UPDATE SET amount = amount + excluded.amount`. `excluded.amount` = jo value insert hone wali thi.
@solution
INSERT INTO daily_sales (sale_date, store, amount)
VALUES ('2025-01-04', 'Indiranagar', 52000),
       ('2025-01-14', 'Indiranagar', 3000)
ON CONFLICT (sale_date, store) DO UPDATE SET amount = amount + excluded.amount
RETURNING sale_date, store, amount;
@ordered false
:::

::: sql sql-11-06
@schema shop
@prompt
`shop` mein kuch orders `status = 'pending'` hain. Warehouse chahta hai ki pending orders ka maal abhi se **reserve** ho jaaye: har product ka `stock` utna ghatao jitni uski total `quantity` pending orders mein hai.

- Sirf woh products update hon jo kam se kam ek pending order mein hain. Baaki products ko chhoona bhi nahi.
- Ek hi `UPDATE` statement, correlated subquery (ya `UPDATE ... FROM`) se.
- `RETURNING product_id, product_name, stock` (nayi stock).

Columns, isi order mein: `product_id`, `product_name`, `stock`.

Check: 3 products update hone chahiye; Pressure Cooker (13) ka stock 25 se 24 ho jaata hai.

Trap: agar `WHERE` bhool gaye toh jin products ka pending order nahi hai, unka subquery NULL dega, aur `stock` `NOT NULL` hai: poora statement fail ho jaayega. Ek baar jaan bujh ke try karke error dekh lo.
@hint
`SET stock = stock - (SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.order_id = oi.order_id WHERE o.status = 'pending' AND oi.product_id = products.product_id)`. Phir `WHERE product_id IN (pending orders ke product_ids)` (ya wahi condition `EXISTS` mein).
@solution
UPDATE products
SET stock = stock - (SELECT SUM(oi.quantity)
                     FROM order_items oi
                     JOIN orders o ON o.order_id = oi.order_id
                     WHERE o.status = 'pending'
                       AND oi.product_id = products.product_id)
WHERE product_id IN (SELECT oi.product_id
                     FROM order_items oi
                     JOIN orders o ON o.order_id = oi.order_id
                     WHERE o.status = 'pending')
RETURNING product_id, product_name, stock;
@ordered false
:::

::: quiz
@q `UNIQUE(email)` wale column mein do rows ki `email` NULL hai. Postgres / MySQL / SQLite mein kya hoga?
@options
- Doosri row ka insert fail hoga
- Dono rows allowed hain, kyunki NULL kisi doosre NULL ke barabar nahi maana jaata
- NULL apne aap empty string ban jaata hai
- Sirf SQLite allow karta hai
@answer 2
@explain UNIQUE NULLs ko distinct maanta hai, toh kai NULLs chalte hain. Optional-but-unique columns ke liye yahi chahiye. Postgres 15+ mein `NULLS NOT DISTINCT` se ise band kar sakte ho.
:::

::: quiz
@q `CHECK (rating BETWEEN 0 AND 5)` wale column mein `rating = NULL` insert kiya. Kya hoga?
@options
- Insert ho jaayega, kyunki CHECK UNKNOWN (NULL) result ko pass karta hai
- CHECK violation error
- NULL ki jagah 0 store hoga
- Sirf MySQL mein error aayega
@answer 1
@explain CHECK tab hi fail hota hai jab condition FALSE ho. NULL ke saath condition UNKNOWN hai, toh row pass. NULL rokna hai toh saath mein `NOT NULL` lagao.
:::

::: quiz
@q SQLite mein `menu_items.restaurant_id REFERENCES restaurants ON DELETE CASCADE` hai, par restaurant delete karne pe menu items nahi hate. Sabse likely wajah?
@options
- CASCADE sirf Postgres mein kaam karta hai
- FK column pe index nahi hai
- Connection pe `PRAGMA foreign_keys = ON` nahi chalaya
- ON DELETE CASCADE ki jagah ON UPDATE CASCADE likhna tha
@answer 3
@explain SQLite mein foreign key enforcement default OFF hai aur har connection pe PRAGMA se ON karna padta hai. OFF hone pe na check hota hai na CASCADE.
:::

::: quiz
@q Yeh query kya karegi? `UPDATE projects SET budget = (SELECT SUM(hours_per_week) * 100000 FROM employee_projects ep WHERE ep.project_id = projects.project_id);` (koi WHERE nahi)
@options
- Sirf un projects ko update karegi jinke employees hain
- Jin projects ka koi employee nahi, unka budget NULL ho jaayega
- Syntax error, correlated subquery SET mein allowed nahi
- Har project ko same budget milega
@answer 2
@explain WHERE nahi hai toh har row update hoti hai. Unmatched project ka subquery NULL deta hai, toh budget NULL. `WHERE EXISTS (...)` lagao, ya `UPDATE ... FROM` (inner join) use karo.
:::

::: quiz
@q DELETE aur TRUNCATE ke baare mein kaunsa statement sahi hai?
@options
- TRUNCATE WHERE clause leta hai
- MySQL mein TRUNCATE transaction ke andar rollback ho sakta hai
- DELETE row-by-row chalta hai aur row triggers fire karta hai; TRUNCATE saari rows ek saath hatata hai aur usually identity reset karta hai
- SQLite mein TRUNCATE DELETE se tez hai
@answer 3
@explain TRUNCATE mein WHERE nahi hota, MySQL mein woh DDL hai (implicit commit, no rollback), aur SQLite mein TRUNCATE command hi nahi hai (`DELETE FROM t` hi optimize hota hai).
:::

::: quiz
@q Do concurrent requests "row ho toh counter badhao, warna 1 se banao" ko SELECT, phir INSERT/UPDATE se kar rahi hain. Problem kya hai aur fix?
@options
- Koi problem nahi, SELECT hamesha latest data dikhata hai
- Dono ko row nahi milti, dono INSERT karte hain, ek unique key pe fail. Fix: atomic UPSERT (`ON CONFLICT DO UPDATE`)
- Deadlock hoga. Fix: index hatao
- Problem sirf SQLite mein hai
@answer 2
@explain Check-then-act race hai. UPSERT unique constraint ke saath ek atomic statement mein insert ya update karta hai. Isliye conflict target pe unique index hona zaroori hai.
:::

::: quiz
@q SQLite mein `INSERT OR REPLACE` aur `INSERT ... ON CONFLICT DO UPDATE` mein important farak kya hai?
@options
- Koi farak nahi, dono same hain
- REPLACE conflict wali row ko delete karke nayi insert karta hai, toh na diye gaye columns default pe aa jaate hain aur CASCADE se children bhi ud sakte hain
- REPLACE sirf PRIMARY KEY pe kaam karta hai, UNIQUE pe nahi
- ON CONFLICT sirf Postgres mein hai
@answer 2
@explain REPLACE = delete + insert. Partial update chahiye toh `ON CONFLICT (...) DO UPDATE SET ...` use karo, jo existing row ko update karta hai.
:::

::: quiz
@q Production pe ek DELETE chalana hai jo ~5 crore purani log rows hatayega. Sabse sahi approach?
@options
- Ek hi `DELETE ... WHERE created_at < ...` chala do, database sambhal lega
- `DROP TABLE` karke dobara banao
- Batches mein delete karo (jaise 5000 rows per statement), ya table ko date se partition karke purane partitions drop karo
- Pehle saare indexes drop karo
@answer 3
@explain Ek giant DELETE lamba transaction, bahut saare locks, bhaari logging aur replication lag deta hai. Batching load ko chhote, independent transactions mein todta hai; partitioning use metadata operation bana deta hai.
:::

::: card
@q DDL aur DML mein farak? Kya DDL rollback ho sakta hai?
@a DDL structure badalta hai (`CREATE, ALTER, DROP, TRUNCATE`), DML data (`INSERT, UPDATE, DELETE, MERGE`). Postgres aur SQLite mein DDL transactional hai, rollback ho jaata hai. MySQL mein zyada tar DDL implicit commit karta hai, toh pichla transaction bhi commit ho jaata hai aur DDL rollback nahi hota. Migrations likhte waqt yeh matter karta hai.
:::

::: card
@q Table pe kaunse constraints hote hain aur har ek kya guarantee karta hai?
@a `PRIMARY KEY`: unique + not null pehchaan. `NOT NULL`: value compulsory. `UNIQUE`: duplicate nahi (NULLs allowed). `CHECK`: har row pe boolean rule (NULL pass). `DEFAULT`: value na do toh yeh. `FOREIGN KEY`: value parent mein exist kare, saath mein `ON DELETE` action. Constraints database ki aakhri defence hain: app mein bug ho tab bhi data galat nahi hota.
:::

::: card
@q ON DELETE CASCADE, SET NULL aur RESTRICT kab use karoge?
@a CASCADE jab child parent ka hissa ho (order → order_items, post → likes). SET NULL jab relationship optional ho (manager chala gaya, employee rehta hai). RESTRICT / NO ACTION money aur audit data pe (orders, payments) taaki koi chupchaap gayab na ho; wahan parent ko soft delete karo. Har FK column pe index banao, warna parent delete child table scan karta hai.
:::

::: card
@q SQLite mein foreign keys ka gotcha?
@a Default OFF hain. Har connection pe `PRAGMA foreign_keys = ON;` chalana padta hai, warna orphan rows ban jaati hain aur CASCADE bhi nahi chalta. Postgres aur MySQL InnoDB mein FK hamesha enforce hote hain.
:::

::: card
@q DELETE vs TRUNCATE vs DROP?
@a DELETE: row-by-row, WHERE leta hai, triggers chalte hain, har row log hoti hai, rollback ho sakta hai. TRUNCATE: poori table ek saath khaali, minimal logging, usually identity reset; MySQL mein DDL (implicit commit), Postgres mein transactional. DROP: table ka structure, data, indexes sab gayab. SQLite mein TRUNCATE nahi hai, `DELETE FROM t` optimized hai.
:::

::: card
@q INSERT mein column list likhna kyun zaroori hai?
@a `INSERT INTO t VALUES (...)` table ke column order pe depend karta hai. Kal koi naya column jode ya order badle toh query fail hogi ya galat column mein data jaayega. Column list ke saath chhode gaye columns ko DEFAULT milta hai aur query schema changes se safe rehti hai.
:::

::: card
@q Correlated UPDATE ka sabse common bug kya hai?
@a `SET col = (SELECT ... WHERE child.id = parent.id)` bina `WHERE EXISTS` ke. Jin rows ka match nahi, unka subquery NULL deta hai aur column NULL ho jaata hai (ya NOT NULL pe poora statement fail). Fix: `WHERE EXISTS (same condition)`, ya `UPDATE ... FROM` / MySQL `UPDATE ... JOIN` jo inner join hai.
:::

::: card
@q MySQL mein "You can't specify target table for update in FROM clause" error kyun aata hai?
@a Error 1093: UPDATE/DELETE ke subquery mein wahi table padh rahe ho jo modify ho rahi hai. MySQL ise allow nahi karta. Fix: subquery ko ek extra derived table mein wrap karo (MySQL use materialize kar deta hai), ya JOIN wala UPDATE likho. Postgres aur SQLite yeh allow karte hain.
:::

::: card
@q UPSERT kya hai aur har database mein kaise likhte hain?
@a Insert karo, ya key already ho toh update, ek atomic statement mein. Postgres/SQLite: `INSERT ... ON CONFLICT (key) DO UPDATE SET col = excluded.col` (ya `DO NOTHING`). MySQL: `INSERT ... ON DUPLICATE KEY UPDATE col = new.col` (row alias; purana `VALUES(col)` deprecated). Conflict target pe unique index chahiye. SELECT-then-INSERT race-prone hai, isliye UPSERT.
:::

::: card
@q Idempotent Kafka consumer database mein kaise banaoge?
@a `processed_events(event_id PRIMARY KEY)` table. Message aaye toh usi transaction mein `INSERT INTO processed_events VALUES (?) ON CONFLICT DO NOTHING` aur business update. Affected rows 0 hai toh message duplicate tha, skip. Unique constraint race-proof dedupe deta hai, app-level `if exists` nahi.
:::

::: card
@q RETURNING kya deta hai, aur MySQL mein iska alternative?
@a INSERT/UPDATE/DELETE ki affected rows ki values usi statement mein wapas, ek round trip. Naya id, nayi stock, deleted rows. Postgres aur SQLite (3.35+) mein hai. MySQL mein nahi: `LAST_INSERT_ID()` ya JDBC `getGeneratedKeys()`. SQL Server mein `OUTPUT`. RETURNING ki row order guaranteed nahi.
:::

::: card
@q Soft delete ke trade-offs?
@a `deleted_at` column, delete = UPDATE. Fayda: undo, audit, children safe. Nuksaan: har query mein `deleted_at IS NULL` filter (bhoole toh data leak), UNIQUE toot jaata hai (fix: partial unique index `WHERE deleted_at IS NULL`), table aur indexes badhte rehte hain. GDPR deletion ke liye soft delete kaafi nahi, data hatana ya anonymize karna padta hai.
:::

::: card
@q Production DB pe UPDATE/DELETE chalane se pehle kya habits?
@a (1) Wahi WHERE pehle SELECT mein chala ke count dekho. (2) `BEGIN` mein chalao, affected rows aur result verify karke `COMMIT`, warna `ROLLBACK`. (3) Bade changes batches mein, off-peak. (4) MySQL mein `sql_safe_updates`. (5) PITR backup ka pata ho. (6) Migration review ke through, ad-hoc prod writes nahi.
:::

::: card
@q Bade table pe column rename zero downtime ke saath kaise karoge?
@a Expand → migrate → contract. Naya column add karo, app dono columns mein likhe, purana data batches mein backfill, app naye se padhne lage, phir purana column drop. Har step alag deploy, taaki purana aur naya app version dono chal sakein. Index ke liye Postgres mein `CREATE INDEX CONCURRENTLY`, MySQL mein online DDL ya gh-ost / pt-osc.
:::
