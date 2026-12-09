# Set operations: UNION, INTERSECT, EXCEPT

Ab tak JOIN ne tables ko side by side joda: left ki row ke **aage** right ki row, columns badhte gaye. Is chapter mein doosri direction hai: do queries ke results ko **ek ke neeche ek** rakhna, aur set wale sawaal poochhna. "Dono lists mein kaun?", "Pehli mein hai, doosri mein nahi?", "Sab milake kya?"

Operators hain `UNION` (aur `UNION ALL`), `INTERSECT` aur `EXCEPT`. Syntax do minute ka hai; asli kaam rules, duplicates aur NULL ka behaviour pakka karna hai.

::: note
Playground **SQLite** hai, jo yahan teen jagah alag hai: part ke around brackets (`(SELECT ...) UNION (SELECT ...)`) syntax error hain, saare operators left se right chalte hain, aur number + text ek column mein mix karne pe error nahi aata. Teeno neeche detail mein. CTEs abhi bhi nahi; woh [chapter 7](#/topic/sql-07) mein.
:::

## Rows ko set ki tarah dekho

Poore chapter ka running example `company` se hai: Sales (`dept_id = 3`) aur Marketing (`dept_id = 4`) ke log kin cities mein rehte hain.

| Team | Kaun kahan |
|---|---|
| Sales (query A) | Amit, Sahil, Pooja, Tanvi: Mumbai. Nikhil: Ahmedabad |
| Marketing (query B) | Rahul, Manish: Mumbai. Aisha: Delhi |

Query A (`SELECT city FROM employees WHERE dept_id = 3`) 5 rows deti hai, query B 3. Ab saare operators ek saath:

| Operator | Matlab | Result |
|---|---|---|
| `A UNION ALL B` | saari rows, duplicates ke saath | 8 rows (6 baar Mumbai, ek Ahmedabad, ek Delhi) |
| `A UNION B` | saari rows, har distinct row ek baar | Ahmedabad, Delhi, Mumbai |
| `A INTERSECT B` | jo dono mein hai | Mumbai |
| `A EXCEPT B` | jo A mein hai, B mein nahi | Ahmedabad |
| `B EXCEPT A` | jo B mein hai, A mein nahi | Delhi |

Syntax bas itna: do poori SELECT queries, beech mein operator.

```sql
SELECT city FROM employees WHERE dept_id = 3   -- A: Sales
UNION
SELECT city FROM employees WHERE dept_id = 4;  -- B: Marketing
```

JOIN se farak ek picture mein:

```text
JOIN: columns badhte hain              UNION ALL: rows badhti hain

employees    departments                query A         query B
+--------+   +-------+                  +-----------+   +--------+
| Nikhil | + | Sales |                  | Mumbai    |   | Mumbai |
+--------+   +-------+                  | Ahmedabad |   | Delhi  |
                                        +-----------+   +--------+
result: 1 row, 2 columns                result: 4 rows, 1 column
+--------+-------+                      +-----------+
| Nikhil | Sales |                      | Mumbai    |
+--------+-------+                      | Ahmedabad |
                                        | Mumbai    |
                                        | Delhi     |
                                        +-----------+
```

Set operation mein ON clause nahi hota: match **poori row** compare karke hota hai, yaani do rows tab "same" hain jab unke saare columns same hon. Java mein yeh Collections ke chaar methods hain:

```java nocheck
List<String> unionAll = new ArrayList<>(a); unionAll.addAll(b);   // UNION ALL
Set<String>  union    = new HashSet<>(a);   union.addAll(b);      // UNION
Set<String>  both     = new HashSet<>(a);   both.retainAll(b);    // INTERSECT
Set<String>  onlyA    = new HashSet<>(a);   onlyA.removeAll(b);   // EXCEPT
```

Teen `Set`, ek `List`: UNION, INTERSECT aur EXCEPT ka result distinct hota hai, sirf UNION ALL duplicates rakhta hai.

## Rules: kab do queries stack ho sakti hain

**1. Columns ki ginti same.** Warna seedha error, jaise SQLite ka `SELECTs to the left and right of UNION do not have the same number of result columns`.

**2. Match position se hota hai, naam se nahi.** Pehla column pehle se, doosra doosre se judta hai. Naam ka koi role nahi, isliye yeh query bina error ke kachra deti hai:

```sql
SELECT first_name, city      FROM employees   WHERE emp_id = 18
UNION ALL
SELECT location,   dept_name FROM departments WHERE dept_id = 3;   -- columns swapped!
```

| first_name | city |
|---|---|
| Nikhil | Ahmedabad |
| Mumbai | Sales |

"Mumbai" naam wale column mein, "Sales" city wale mein, aur DB chup raha kyunki dono text hain.

**3. Types compatible hon.** `SELECT salary ... UNION SELECT city ...` SQLite chupchaap chala deta hai, MySQL sabko string bana deta hai, aur Postgres error deta hai: `UNION types integer and text cannot be matched`. Mix karna hi hai toh `CAST(salary AS TEXT)`.

**4. Column names pehli query se.** `SELECT city AS place ... UNION SELECT location AS office ...` ka column `place` hai; doosri query ke aliases ignore hote hain.

**5. ORDER BY aur LIMIT sirf ek baar, sabse end mein, aur poore result pe lagte hain.**

```sql
SELECT first_name, salary FROM employees WHERE dept_id = 3
UNION ALL
SELECT first_name, salary FROM employees WHERE dept_id = 4
ORDER BY salary DESC      -- sorts all 8 combined rows
LIMIT 3;                  -- top 3 of the combined result
```

Amit, Sahil, Rahul: dono teams milake top 3. ORDER BY dikhta doosri query ka hissa hai, lekin lagta poore result pe hai. Pehli query ke andar likha toh SQLite bolta hai: `ORDER BY clause should come after UNION ALL not before` (LIMIT pe bhi yahi).

Final ORDER BY mein pehli query ke column naam ya position (`ORDER BY 2 DESC`) likho. Expression (`ORDER BY LENGTH(city)`) SQLite aur Postgres dono mein error hai, aur `e.salary` jaisa table-alias wala naam MySQL mein. SQLite doosri query ke naam bhi chupchaap maan leta hai, Postgres nahi.

### Ek part ko sort ya limit karna

"Sales ke top 2 earners aur Marketing ke top 2, ek list mein." Yahan LIMIT har part pe chahiye, poore result pe nahi. Postgres aur MySQL mein part ko brackets mein band kar sakte ho:

```sql
-- PostgreSQL / MySQL only
(SELECT first_name, salary FROM employees WHERE dept_id = 3 ORDER BY salary DESC LIMIT 2)
UNION ALL
(SELECT first_name, salary FROM employees WHERE dept_id = 4 ORDER BY salary DESC LIMIT 2);
```

SQLite mein yeh `near "(": syntax error` hai. Wahan har part ko derived table ([chapter 4](#/topic/sql-04)) mein lapeto. LIMIT andar rehta hai, aur bahar ek normal SELECT bachta hai:

```sql
SELECT first_name, salary
FROM (SELECT first_name, salary FROM employees WHERE dept_id = 3
      ORDER BY salary DESC, emp_id LIMIT 2) AS s
UNION ALL
SELECT first_name, salary
FROM (SELECT first_name, salary FROM employees WHERE dept_id = 4
      ORDER BY salary DESC, emp_id LIMIT 2) AS m
ORDER BY salary DESC;
```

Amit, Sahil, Rahul, Aisha, aur yeh version har DB mein chalta hai. Andar ka ORDER BY sirf decide karta hai ki **kaunsi** 2 rows chuni jaayein; combined result ke order ki guarantee nahi, uske liye bahar alag ORDER BY.

## UNION vs UNION ALL

`UNION ALL` bas rows jodta hai. `UNION` uske baad **poore result pe DISTINCT** lagata hai, yaani A ke andar ke duplicates bhi hat jaate hain: query A akele 4 baar Mumbai deti hai, `A UNION B` mein Mumbai ek baar.

### Duplicates kab matlab rakhte hain

Jab rows ko **ginna ya jodna** hai. Sales aur Marketing ka combined salary bill:

```sql
SELECT SUM(salary) AS payroll
FROM (SELECT salary FROM employees WHERE dept_id = 3
      UNION
      SELECT salary FROM employees WHERE dept_id = 4) AS t;
```

Answer 675000 aaya, jabki sahi 750000 hai. Pooja aur Nikhil dono ki salary 75000 hai; row mein sirf salary thi, toh UNION ne doosri 75000 ko duplicate maan ke hata diya. `UNION ALL` se 750000. Rule: **set operation ke upar COUNT / SUM / AVG lagana hai, toh UNION ALL.** Exercise 2 mein yahi trap milega. UNION tab sahi hai jab sawaal hi distinct list ka ho ("kin cities mein hamare log hain?").

### Performance: UNION ALL sasta hai

Duplicates dhoondhne ke liye UNION ko poora result sort ya hash karna padta hai: extra CPU, memory, aur bade result pe temp disk. UNION ALL rows seedha aage bhej deta hai. Toh duplicates chahiye, ya aa hi nahi sakte (filters overlap nahi karte, ya har part ka label alag hai), dono cases mein UNION ALL. UNION sirf tab jab duplicates aa sakte hain aur hatane hain.

::: tip
Default UNION ALL rakho. Code review mein `UNION` dikhe toh poochho: "Yahan duplicate aa sakta hai? Aaye toh hatana hai?" Aur SQLite mein UNION ka output aksar sorted dikhta hai, kyunki dedup ke liye andar sort hua. Is pe bharosa mat karo; order chahiye toh ORDER BY likho.
:::

## INTERSECT aur EXCEPT

`INTERSECT` = jo dono mein hai, `EXCEPT` = jo pehle mein hai, doosre mein nahi. EXCEPT mein order matter karta hai: `A EXCEPT B` = Ahmedabad, `B EXCEPT A` = Delhi. Dono operators **distinct** rows dete hain: Sales ki cities (4 Mumbai, 1 Ahmedabad) `EXCEPT` Finance ka office (Gurugram) = 2 rows, 5 nahi. Duplicates rakhne wale `INTERSECT ALL` / `EXCEPT ALL` Postgres aur naye MySQL mein hain, SQLite mein nahi.

Oracle mein EXCEPT ka naam `MINUS` hai. MySQL mein INTERSECT aur EXCEPT **8.0.31** mein aaye; usse pehle yahi kaam IN / NOT EXISTS / LEFT JOIN se hota tha, isliye LeetCode ke MySQL solutions mein yeh kam dikhenge.

## NULL: yahan NULL = NULL hai

[Chapter 1](#/topic/sql-01) ka rule `NULL = NULL` UNKNOWN deta hai, aur JOIN / WHERE isi pe chalte hain. Set operations nahi: woh do NULLs ko **same** maante hain, DISTINCT aur GROUP BY ki tarah ([chapter 2](#/topic/sql-02)).

`company` mein CEO Rajesh aur contractor Farhan dono ka `dept_id` NULL hai, aur dono Bengaluru mein rehte hain:

```sql
SELECT dept_id, city FROM employees WHERE emp_id = 1    -- Rajesh: (NULL, Bengaluru)
INTERSECT
SELECT dept_id, city FROM employees WHERE emp_id = 27;  -- Farhan: (NULL, Bengaluru)
```

| dept_id | city |
|---|---|
| NULL | Bengaluru |

INTERSECT ne dono rows ko match maana. Yahi check JOIN se (`ON a.dept_id = b.dept_id AND a.city = b.city`) **0 rows** deta hai. Set operations andar se [chapter 5](#/topic/sql-05) wali NULL-safe equality (`IS NOT DISTINCT FROM`) use karte hain. Fayda: EXCEPT mein NOT IN wala NULL trap ([chapter 4](#/topic/sql-04)) nahi hai; doosri query mein NULL ho toh bhi baaki rows sahi aati hain. Aur `SELECT dept_id FROM employees EXCEPT SELECT dept_id FROM departments` ek row deta hai, NULL, kyunki NULL bhi ek "value" ki tarah compare hua.

## INTERSECT vs JOIN / IN, EXCEPT vs NOT EXISTS

Har set operation JOIN ya subquery se bhi likh sakte ho. Farak teen jagah aata hai: duplicates, NULL, aur kaunse columns wapas milte hain. Sawaal: "Sales ki woh cities jahan koi Marketing wala bhi rehta hai."

```sql
-- 1. INTERSECT: distinct rows
SELECT city FROM employees WHERE dept_id = 3
INTERSECT
SELECT city FROM employees WHERE dept_id = 4;                 -- 1 row: Mumbai

-- 2. IN (semi-join): every left row once
SELECT city FROM employees
WHERE dept_id = 3
  AND city IN (SELECT city FROM employees WHERE dept_id = 4); -- 4 rows of Mumbai

-- 3. INNER JOIN: fan-out
SELECT s.city
FROM employees s
JOIN employees m ON m.city = s.city AND m.dept_id = 4
WHERE s.dept_id = 3;                                          -- 8 rows of Mumbai
```

1, 4 aur 8 rows. JOIN mein Sales ke 4 Mumbai wale × Marketing ke 2 = 8 (chapter 3 ka fan-out), IN mein har Sales row ek baar, INTERSECT mein har distinct city ek baar.

| | INTERSECT | IN / EXISTS | INNER JOIN |
|---|---|---|---|
| Duplicates | hat jaate hain | left ki har row ek baar | fan-out ho sakta hai |
| NULL ko match maana | ✓ | ✗ | ✗ |
| Output columns | sirf compared columns | left ke saare columns | dono taraf ke columns |
| Multi-column match | seedha | `(a, b) IN (SELECT x, y ...)` ya EXISTS | ON mein AND |

Ab EXCEPT. "Sales ke woh log jinki city mein koi Marketing wala nahi rehta":

```sql
-- EXCEPT: only the compared column comes back
SELECT city FROM employees WHERE dept_id = 3
EXCEPT
SELECT city FROM employees WHERE dept_id = 4;                 -- Ahmedabad

-- NOT EXISTS: full rows of the left side
SELECT s.emp_id, s.first_name, s.city
FROM employees s
WHERE s.dept_id = 3
  AND NOT EXISTS (SELECT 1 FROM employees m
                  WHERE m.dept_id = 4 AND m.city = s.city);   -- 18, Nikhil, Ahmedabad
```

EXCEPT ne city di, naam nahi. Naam bhi SELECT mein daala toh comparison `(first_name, city)` pe hone lagega aur sawaal badal jaayega. Poori row chahiye toh NOT EXISTS / LEFT JOIN anti-join ([chapter 3](#/topic/sql-03)), ya EXCEPT ko IN ke andar rakho: `WHERE city IN (SELECT ... EXCEPT SELECT ...)` (exercise 7).

Kab kya: **EXCEPT / INTERSECT** jab dono taraf same shape ki list ho aur sawaal set wala ho ("2024 ke customers minus 2025 ke"), khaas kar multi-column mein. **NOT EXISTS** jab left ke extra columns ya duplicates chahiye, ya match `=` se zyada ho (date range, `>`). **NOT IN** sirf tab jab inner column NOT NULL ho.

## Operators mix karna: precedence

Ek query mein kai operators ho sakte hain: `A UNION B INTERSECT C`. Pehle kaunsa chalega? Yahan DBs alag hain:

- **SQL standard, Postgres, MySQL, SQL Server**: INTERSECT pehle (jaise math mein `*`, `+` se pehle). UNION aur EXCEPT barabar hain, left se right.
- **SQLite** (aur Oracle): saare barabar, seedha left se right.

C = Finance (`dept_id = 6`) ki cities: Gurugram, Gurugram, Delhi.

```sql
SELECT city FROM employees WHERE dept_id = 3     -- A: Mumbai, Ahmedabad
UNION
SELECT city FROM employees WHERE dept_id = 4     -- B: Mumbai, Delhi
INTERSECT
SELECT city FROM employees WHERE dept_id = 6;    -- C: Gurugram, Delhi
```

Playground (SQLite) pe chalao: result sirf **Delhi**. SQLite ne `(A UNION B) INTERSECT C` kiya: {Ahmedabad, Delhi, Mumbai} ∩ {Gurugram, Delhi}. Postgres yahi text `A UNION (B INTERSECT C)` padhta hai: {Mumbai, Ahmedabad} ∪ {Delhi}, yaani teen rows. Same SQL, do DB, do answer.

Fix: precedence pe depend mat karo, grouping khud likho. Postgres / MySQL mein brackets, SQLite mein derived table:

```sql
SELECT city FROM employees WHERE dept_id = 3
UNION
SELECT * FROM (SELECT city FROM employees WHERE dept_id = 4
               INTERSECT
               SELECT city FROM employees WHERE dept_id = 6) AS b_and_c;
```

Ahmedabad, Delhi, Mumbai. Ab har DB mein ek hi answer.

## Label column: kaunsi row kahan se aayi

UNION ALL ke baad pata nahi chalta ki kaunsi row kis query se aayi. Fix: har part mein ek **literal** column jodo.

```sql
SELECT 'Sales' AS team, first_name, city
FROM employees WHERE dept_id = 3 AND city <> 'Mumbai'
UNION ALL
SELECT 'Marketing', first_name, city
FROM employees WHERE dept_id = 4 AND city <> 'Mumbai'
ORDER BY team, first_name;
```

| team | first_name | city |
|---|---|---|
| Marketing | Aisha | Delhi |
| Sales | Nikhil | Ahmedabad |

Alias (`AS team`) sirf pehli query mein. Label se source dikhta hai, bahar `GROUP BY team` se per-source count milta hai, aur alag label wali rows kabhi duplicate nahi bantin, toh UNION ALL hi kaafi hai.

### Report stitching: neeche ek TOTAL row

Har city ka headcount, aur sabse neeche TOTAL: grouped aur ungrouped query, UNION ALL se jodi.

```sql
SELECT city, headcount
FROM (
  SELECT 1 AS grp, city, COUNT(*) AS headcount FROM employees GROUP BY city
  UNION ALL
  SELECT 2, 'TOTAL', COUNT(*) FROM employees
) AS t
ORDER BY grp, headcount DESC, city;
```

Saat cities (Bengaluru 10 se Hyderabad 1 tak), phir TOTAL 28. `grp` ek **sort key** hai jo TOTAL ko neeche rakhta hai (warna `headcount DESC` use sabse upar le jaata), aur derived table use output se chhupa deta hai. MySQL ka `WITH ROLLUP` aur Postgres ka `ROLLUP` yahi built-in karte hain; SQLite mein nahi hai.

### Unpivot: columns ko rows mein badalna

[Chapter 5](#/topic/sql-05) ke pivot (rows → columns) ka ulta UNION ALL se hota hai: har column ke liye ek SELECT.

```sql
SELECT emp_id, 'salary' AS component, salary AS amount FROM employees WHERE emp_id IN (1, 5)
UNION ALL
SELECT emp_id, 'bonus', bonus FROM employees WHERE emp_id IN (1, 5)
ORDER BY emp_id, component DESC;
```

| emp_id | component | amount |
|---|---|---|
| 1 | salary | 350000 |
| 1 | bonus | 50000 |
| 5 | salary | 200000 |
| 5 | bonus | NULL |

Vikram ka bonus NULL hai; woh row nahi chahiye toh bonus wale part mein `AND bonus IS NOT NULL`.

## MySQL mein FULL OUTER JOIN, UNION se

[Chapter 3](#/topic/sql-03) ka workaround yaad karo: LEFT JOIN + UNION ALL + doosri direction ka anti-join. Ab saaf hai ki wahan plain `UNION` kyun risky tha: woh genuine duplicate rows bhi kha jaata.

Reconciliation ke liye doosra pattern: pehle dono taraf ki **keys** ka UNION, phir us list se dono tables pe LEFT JOIN. Socho `ledger(txn_id, amount)` hamara record hai aur `bank(txn_id, amount)` bank statement, dono mein `txn_id` unique:

```sql
SELECT k.txn_id, l.amount AS ledger_amount, b.amount AS bank_amount
FROM (SELECT txn_id FROM ledger
      UNION
      SELECT txn_id FROM bank) AS k
LEFT JOIN ledger l ON l.txn_id = k.txn_id
LEFT JOIN bank   b ON b.txn_id = k.txn_id;
```

| txn_id | ledger_amount | bank_amount |
|---|---|---|
| 101 | 500 | 500 |
| 102 | 750 | 700 |
| 103 | 300 | NULL |
| 104 | NULL | 1200 |

Yahan UNION (ALL nahi) jaan-boojh ke hai: har key ek hi baar chahiye. Sirf "kya gadbad hai" chahiye toh EXCEPT kaafi hai: `SELECT txn_id, amount FROM ledger EXCEPT SELECT txn_id, amount FROM bank` 102 (amount alag) aur 103 (bank mein nahi) dono pakad leta hai, kyunki poori row compare hoti hai.

## Symmetric difference: "sirf ek taraf"

"Jo A ya B mein se **sirf ek** mein hai" = `(A EXCEPT B) UNION (B EXCEPT A)`. Sales vs Marketing pe: Ahmedabad aur Delhi.

Brackets ke bina `A EXCEPT B UNION B EXCEPT A` SQLite pe chalao: sirf **Delhi**. Left se right yeh `((A EXCEPT B) UNION B) EXCEPT A` bana, aur aakhri EXCEPT ne Ahmedabad bhi hata diya. Postgres mein bhi yahi galat answer, kyunki UNION aur EXCEPT wahan bhi barabar precedence pe left se right chalte hain. Grouping khud karo:

```sql
SELECT 'only_sales' AS side, city
FROM (SELECT city FROM employees WHERE dept_id = 3
      EXCEPT
      SELECT city FROM employees WHERE dept_id = 4) AS a
UNION ALL
SELECT 'only_marketing', city
FROM (SELECT city FROM employees WHERE dept_id = 4
      EXCEPT
      SELECT city FROM employees WHERE dept_id = 3) AS b
ORDER BY side, city;
```

| side | city |
|---|---|
| only_marketing | Delhi |
| only_sales | Ahmedabad |

Label ne side bhi bata di, aur halves disjoint hain, isliye UNION ALL. Doosra formula `(A UNION B) EXCEPT (A INTERSECT B)` bhi hai, lekin usme side ka label nahi milta. Exercise 8 isi shape ka hai.

## Interview angle

**1. Do tables ke logs ek timeline mein.** "Logins aur purchases ek activity feed mein, time ke order mein" = har table se same shape `(user_id, event_time, 'login' AS event_type)`, UNION ALL, bahar ORDER BY time (exercise 6).

**2. "A mein hai, B mein nahi."** Churn, "products jo kabhi review nahi hue", "users jinhone signup ke baad login nahi kiya". Pehle EXCEPT bolo, phir khud poochho: extra columns chahiye? duplicates? NULL? Zaroorat ho toh NOT EXISTS.

**3. Report stitching.** TOTAL row, unpivot, reconciliation: UNION ALL + label / sort key column.

::: interview
"UNION vs UNION ALL" ka 20-second answer: "UNION ALL saari rows jodta hai; UNION uske baad poore result pe DISTINCT lagata hai, jo ek extra sort ya hash step hai. Counts aur sums ke liye, ya jahan duplicates aa hi nahi sakte, UNION ALL. Aur set ops mein NULL ko NULL ke barabar maana jaata hai." Precedence ka follow-up aaye toh: "Standard mein INTERSECT pehle chalta hai, SQLite aur Oracle mein left se right, isliye main grouping explicit likhta hoon."
:::

Exercises ke baad [LeetCode SQL 50](#/topic/sql-lc50) ke do questions seedha is chapter ke hain: *Count Salary Categories* (har category ki labelled row, count zero ho tab bhi) aur *Movie Rating* (do alag answers ek column mein, har part ka apna ORDER BY + LIMIT). Movie Rating mein UNION ALL hi likhna: user ka naam aur movie ka title same nikla toh UNION ek row kha jaayega.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| `UNION` / `UNION ALL` | ✓ | ✓ | ✓ |
| `UNION DISTINCT` (explicit) | ✗ | ✓ | ✓ |
| `INTERSECT` / `EXCEPT` | ✓ | 8.0.31+ | ✓ |
| `INTERSECT ALL` / `EXCEPT ALL` | ✗ | 8.0.31+ | ✓ |
| Part ke around brackets `(SELECT ... LIMIT 2) UNION ...` | ✗ (derived table) | ✓ | ✓ |
| Precedence | sab left se right | INTERSECT pehle | INTERSECT pehle |
| Number + text ek column mein | chalta hai | string ban jaata hai | error |
| Final ORDER BY mein doosri query ke naam | chalta hai | ✗ | ✗ |
| FULL OUTER JOIN | ✓ (3.39+) | ✗ (UNION workaround) | ✓ |

Oracle mein EXCEPT = `MINUS`. SQL Server mein `INTERSECT ALL` / `EXCEPT ALL` nahi hain. NULL = NULL aur "position se match" sab jagah same.
:::

## Quick recap

- Set operations rows ko **ek ke neeche ek** jodte hain; JOIN side by side. Match poori row pe hota hai.
- Rules: columns ki ginti same, match **position** se, types compatible, naam pehli query se. ORDER BY / LIMIT sirf end mein, poore result pe; ek part limit karna ho toh derived table.
- `UNION` = `UNION ALL` + poore result pe DISTINCT. Counts aur sums ke liye UNION ALL; default bhi wahi.
- `INTERSECT` = dono mein, `EXCEPT` = pehle mein, doosre mein nahi. Dono distinct dete hain. Oracle mein `MINUS`, MySQL mein 8.0.31 se.
- Set operations mein NULL = NULL, isliye EXCEPT mein NOT IN wala trap nahi.
- EXCEPT sirf compared columns deta hai; poori row ke liye NOT EXISTS ya `IN (... EXCEPT ...)`.
- Precedence: standard mein INTERSECT pehle, SQLite mein left se right. Grouping khud likho.
- Label column se source, sort key se TOTAL row neeche; symmetric difference = `(A EXCEPT B) UNION (B EXCEPT A)`.

Ab neeche ke 8 exercises: 1–6 `company` pe, 7–8 `shop` pe. Har baar likhne se pehle bolo: "Duplicates chahiye ya nahi? Aur dono parts ke columns same order mein hain?"

::: sql sql-06-01
@schema company
@prompt
Company ka "presence map" banana hai: woh saari cities jahan ya toh koi employee rehta hai (`employees.city`), ya kisi department ka office hai (`departments.location`). Har city **ek hi baar** aani chahiye.

Columns: `city`.

Sort: `city` ascending.
@hint
`SELECT city FROM employees UNION SELECT location FROM departments`, aur ORDER BY sabse end mein, poore result pe. Column ka naam pehli query se aata hai.
@solution
SELECT city FROM employees
UNION
SELECT location FROM departments
ORDER BY city;
:::

::: sql sql-06-02
@schema company
@prompt
Facilities team ko har city ka **footprint** chahiye: us city mein kitne employees rehte hain, plus kitne department offices wahan hain, ek hi number mein. Jaise kisi city mein 4 employees aur 1 office hai, toh footprint 5.

Do lists (employees ki cities aur departments ki locations) ko set operation se ek column mein jodo, phir har city ki rows gino.

Columns, isi order mein: `city`, `footprint`.

Sort: `footprint` descending, tie ho toh `city` ascending.

Pehle andar `UNION` likh ke chalao: har city ka footprint 1 kyun aa gaya?
@hint
Derived table: `FROM (SELECT city FROM employees UNION ALL SELECT location FROM departments) AS t`, bahar `GROUP BY city` aur `COUNT(*)`. UNION ne har city ki duplicate rows hata di thi, isliye count 1.
@solution
SELECT city,
       COUNT(*) AS footprint
FROM (
  SELECT city FROM employees
  UNION ALL
  SELECT location FROM departments
) AS t
GROUP BY city
ORDER BY footprint DESC, city ASC;
:::

::: sql sql-06-03
@schema company
@prompt
Woh cities nikaalo jahan **dono** cheezein hain: kam se kam ek employee rehta hai (`employees.city`) **aur** kam se kam ek department office hai (`departments.location`). Har city ek baar.

Columns: `city`.

Sort: `city` ascending.
@hint
`SELECT city FROM employees INTERSECT SELECT location FROM departments`. INTERSECT khud distinct deta hai, DISTINCT likhne ki zaroorat nahi.
@solution
SELECT city FROM employees
INTERSECT
SELECT location FROM departments
ORDER BY city;
:::

::: sql sql-06-04
@schema company
@prompt
Har department ka office ek city mein hai (`departments.location`). Facilities team woh offices dhoondh rahi hai jahan **us department ka** ek bhi employee us city mein nahi rehta, taaki unhe chhote co-working space mein shift kar sakein.

Pehle seedha cities pe try karo: `SELECT location FROM departments EXCEPT SELECT city FROM employees`. 0 rows, kyunki har office city mein koi na koi employee rehta hai (Delhi mein bhi Aisha aur Gaurav hain). Lekin sawaal "koi bhi employee" ka nahi, "us department ka employee" ka hai.

Columns, isi order mein: `dept_id`, `location`.

Sort: `dept_id` ascending.
@hint
Set operations **poori row** compare karte hain. Dono taraf do columns lo: `(dept_id, location)` departments se, `(dept_id, city)` employees se, aur beech mein EXCEPT.
@solution
SELECT dept_id, location FROM departments
EXCEPT
SELECT dept_id, city FROM employees
ORDER BY dept_id;
:::

::: sql sql-06-05
@schema company
@prompt
Engineering (`dept_id = 1`) mein ek mentorship program shuru ho raha hai. Ek hi list chahiye jisme ho:

- Engineering ke **3 sabse senior** log (sabse purani `hire_date`), aur
- Engineering ke **3 sabse junior** log (sabse nayi `hire_date`).

Same `hire_date` ho toh chhota `emp_id` zyada senior maano.

Columns, isi order mein: `emp_id`, `first_name`, `hire_date`.

Sort (poori list): `hire_date` ascending, tie ho toh `emp_id` ascending.

Pehle pehli query ke andar `ORDER BY ... LIMIT 3` likh ke uske baad `UNION ALL` try karo: SQLite kya bolta hai?
@hint
Har part ko derived table mein lapeto: `SELECT ... FROM (SELECT ... WHERE dept_id = 1 ORDER BY hire_date ASC, emp_id ASC LIMIT 3) AS senior`, doosre mein `hire_date DESC, emp_id DESC`. Beech mein UNION ALL, aur poori list ka ORDER BY sabse end mein.
@solution
SELECT emp_id, first_name, hire_date
FROM (
  SELECT emp_id, first_name, hire_date
  FROM employees
  WHERE dept_id = 1
  ORDER BY hire_date ASC, emp_id ASC
  LIMIT 3
) AS senior
UNION ALL
SELECT emp_id, first_name, hire_date
FROM (
  SELECT emp_id, first_name, hire_date
  FROM employees
  WHERE dept_id = 1
  ORDER BY hire_date DESC, emp_id DESC
  LIMIT 3
) AS junior
ORDER BY hire_date ASC, emp_id ASC;
:::

::: sql sql-06-06
@schema company
@prompt
Annual newsletter ke liye **2024 ki company timeline** chahiye (2024-01-01 se 2024-12-31 tak), do sources se:

- Har **hire**: `employees.hire_date` 2024 mein. `event_type` = `'hire'`, `detail` = poora naam (`first_name`, ek space, `last_name`).
- Har **project start**: `projects.start_date` 2024 mein. `event_type` = `'project_start'`, `detail` = `project_name`.

Columns, isi order mein: `event_date`, `event_type`, `detail`.

Sort: `event_date` ascending, tie ho toh `event_type` ascending, phir `detail` ascending.
@hint
Har part mein ek literal label: `SELECT hire_date AS event_date, 'hire' AS event_type, first_name || ' ' || last_name AS detail FROM employees WHERE ...`, phir `UNION ALL` aur projects wala part same column order mein. Aliases sirf pehli query mein chahiye.
@solution
SELECT hire_date                     AS event_date,
       'hire'                        AS event_type,
       first_name || ' ' || last_name AS detail
FROM employees
WHERE hire_date >= '2024-01-01' AND hire_date < '2025-01-01'
UNION ALL
SELECT start_date,
       'project_start',
       project_name
FROM projects
WHERE start_date >= '2024-01-01' AND start_date < '2025-01-01'
ORDER BY event_date, event_type, detail;
:::

::: sql sql-06-07
@schema shop
@prompt
Ab `shop` database. Retention team ko **churned customers** chahiye: jinhone 2024 mein order kiya, lekin 2025 mein ek bhi nahi.

- 2024 = `order_date` 2024-01-01 se 2024-12-31 tak, 2025 = 2025-01-01 se 2025-12-31 tak.
- `cancelled` orders ko order **mat** maano, dono saal mein.

Columns, isi order mein: `customer_id`, `name`.

Sort: `customer_id` ascending.

Check: Bhavna (customer 2) ka 2025 wala ek hi order cancelled hai, toh woh is list mein aani chahiye.
@hint
`orders` pe 2024 ke `customer_id` EXCEPT 2025 ke `customer_id` (dono mein `status <> 'cancelled'`). EXCEPT sirf ids deta hai; naam ke liye `customers` se `WHERE customer_id IN (... EXCEPT ...)`.
@solution
SELECT customer_id, name
FROM customers
WHERE customer_id IN (
  SELECT customer_id
  FROM orders
  WHERE order_date >= '2024-01-01' AND order_date < '2025-01-01'
    AND status <> 'cancelled'
  EXCEPT
  SELECT customer_id
  FROM orders
  WHERE order_date >= '2025-01-01' AND order_date < '2026-01-01'
    AND status <> 'cancelled'
)
ORDER BY customer_id;
:::

::: sql sql-06-08
@schema shop
@prompt
Marketing 2025 ka review campaign plan kar rahi hai aur do lists chahti hai, ek hi result mein:

1. `'ordered_not_reviewed'`: products jo 2025 mein (`order_date >= '2025-01-01'`) kisi non-cancelled order mein bike, lekin jinka **kabhi** koi review nahi aaya. In buyers se review maangna hai.
2. `'reviewed_not_ordered'`: products jinka kam se kam ek review hai (kabhi bhi), lekin 2025 mein unka koi non-cancelled order nahi aaya. Inhe promote karna hai.

"Order" = `orders` + `order_items`, aur `cancelled` status wala order order nahi gina jaayega.

Columns, isi order mein: `product_id`, `product_name`, `issue` (upar wale do labels mein se ek).

Sort: `issue` ascending, tie ho toh `product_id` ascending.

Check: iPhone 15 (product 2) ka 2025 wala ek hi order cancelled hai, toh woh `'reviewed_not_ordered'` mein aana chahiye.
@hint
Symmetric difference, label ke saath: `(ordered EXCEPT reviewed)` ek derived table mein, `(reviewed EXCEPT ordered)` doosre mein, har ek pe literal label, beech mein UNION ALL. SQLite mein `A EXCEPT B UNION ALL B EXCEPT A` bina grouping ke left se right chalega aur galat answer dega. Naam ke liye bahar `products` se JOIN.
@solution
SELECT p.product_id,
       p.product_name,
       g.issue
FROM (
  SELECT product_id, 'ordered_not_reviewed' AS issue
  FROM (
    SELECT oi.product_id
    FROM order_items oi
    JOIN orders o ON o.order_id = oi.order_id
    WHERE o.order_date >= '2025-01-01'
      AND o.status <> 'cancelled'
    EXCEPT
    SELECT product_id FROM reviews
  ) AS a
  UNION ALL
  SELECT product_id, 'reviewed_not_ordered'
  FROM (
    SELECT product_id FROM reviews
    EXCEPT
    SELECT oi.product_id
    FROM order_items oi
    JOIN orders o ON o.order_id = oi.order_id
    WHERE o.order_date >= '2025-01-01'
      AND o.status <> 'cancelled'
  ) AS b
) AS g
JOIN products p ON p.product_id = g.product_id
ORDER BY g.issue, p.product_id;
:::

::: quiz
@q Sales ki cities: Mumbai, Mumbai, Mumbai, Mumbai, Ahmedabad. Marketing ki: Mumbai, Mumbai, Delhi. `Sales UNION Marketing` kitni rows dega?
@options
- 8
- 6
- 3
- 1
@answer 3
@explain UNION poore result pe DISTINCT lagata hai, ek hi side ke duplicates pe bhi. Bachte hain Ahmedabad, Delhi, Mumbai. `UNION ALL` 8 rows deta.
:::

::: quiz
@q `SELECT city AS place FROM employees UNION SELECT location AS office FROM departments;` ke result column ka naam kya hoga?
@options
- `place`
- `office`
- `city`
- Error, kyunki aliases alag hain
@answer 1
@explain Compound query ke column names pehli query se aate hain; baaki parts ke aliases ignore ho jaate hain. Isliye labels aur aliases pehli query mein likho, aur final ORDER BY mein bhi wahi naam use karo.
:::

::: quiz
@q `SELECT NULL INTERSECT SELECT NULL;` kya dega?
@options
- 0 rows, kyunki `NULL = NULL` UNKNOWN hai
- 1 row, jisme NULL hai
- 2 rows
- Error
@answer 2
@explain Set operations NULL ko NULL ke barabar maante hain, DISTINCT aur GROUP BY ki tarah. `=` wala UNKNOWN rule yahan nahi lagta. Isi wajah se EXCEPT mein NOT IN wala NULL trap nahi hai.
:::

::: quiz
@q Sales + Marketing ka salary bill `SUM` over `(... UNION ...)` se 675000 aaya, jabki asli 750000 hai. Kyun?
@options
- UNION ne NULL salaries ko 0 maan liya
- UNION ne do alag employees ki same salary (75000) ko duplicate samajh ke ek hata di
- SUM integer overflow ho gaya
- UNION ne Marketing ki rows ignore kar di
@answer 2
@explain Row mein sirf salary thi, toh Pooja aur Nikhil ki do 75000 wali rows UNION ke liye "same" thi. Jab rows ko ginna ya jodna ho, `UNION ALL` likho.
:::

::: quiz
@q PostgreSQL mein `A UNION B INTERSECT C` kaise evaluate hota hai?
@options
- `(A UNION B) INTERSECT C`
- `A UNION (B INTERSECT C)`
- Error, brackets zaroori hain
- Random order mein
@answer 2
@explain Standard SQL, Postgres, MySQL aur SQL Server mein INTERSECT pehle chalta hai. SQLite (aur Oracle) seedha left se right chalate hain, toh wahan `(A UNION B) INTERSECT C` banta hai. Grouping hamesha khud likho.
:::

::: quiz
@q SQLite mein `SELECT first_name FROM employees WHERE dept_id = 3 ORDER BY salary DESC LIMIT 2 UNION ALL SELECT first_name FROM employees WHERE dept_id = 4;` chalane pe kya hoga?
@options
- Sales ke top 2 aur saare Marketing wale aayenge
- Poore result pe ORDER BY aur LIMIT lagega
- Error: ORDER BY clause UNION ALL ke baad aana chahiye
- ORDER BY ignore ho jaayega, baaki chalega
@answer 3
@explain Compound query mein ORDER BY / LIMIT sirf end mein, poore result pe. Ek part ko limit karna ho toh SQLite mein use derived table mein lapeto: `SELECT ... FROM (SELECT ... ORDER BY ... LIMIT 2) AS s UNION ALL ...`.
:::

::: quiz
@q Sales ki cities (Mumbai × 4, Ahmedabad) `EXCEPT` Finance ka office (Gurugram). Kitni rows?
@options
- 5
- 4
- 2
- 0
@answer 3
@explain Gurugram Sales mein hai hi nahi, toh kuch nahi hata, lekin EXCEPT ka result distinct hota hai: Ahmedabad aur Mumbai. Left ki har row (duplicates ke saath) chahiye toh NOT EXISTS likho.
:::

::: card
@q UNION aur UNION ALL mein kya farak hai? Kab kaunsa use karoge?
@a UNION ALL dono results ki saari rows jodta hai. UNION uske baad poore result pe DISTINCT lagata hai (ek hi side ke duplicates bhi hatate hue), jo ek extra sort ya hash step hai. Default UNION ALL: jab duplicates chahiye (COUNT / SUM upar se lagana hai) ya aa hi nahi sakte (filters disjoint, alag labels). UNION sirf tab jab distinct list hi sawaal hai. Trap: SUM over UNION do alag logon ki same salary ko ek bana deta hai.
:::

::: card
@q Set operation chalane ke liye queries ke beech kya rules follow hone chahiye?
@a Columns ki ginti same; match position se hota hai, naam se nahi (order galat hua toh bina error ke kachra); types compatible (Postgres strict, SQLite kuch bhi chala deta hai); result ke column names pehli query se. ORDER BY aur LIMIT sirf ek baar, sabse end mein, poore result pe, aur ORDER BY mein pehli query ke column naam ya position, expression nahi.
:::

::: card
@q JOIN aur set operation mein kya farak hai?
@a JOIN side by side jodta hai: ek row ke aage doosri table ke columns, ON condition se match, output ke columns badhte hain. Set operation ek ke neeche ek jodta hai: same shape ke do results, rows badhti hain, aur match poori row compare karke hota hai, ON clause nahi. JOIN "employee ke saath uska department" ke liye, set ops "dono lists mein kaun / A mein hai B mein nahi / sab milake" ke liye.
:::

::: card
@q INTERSECT, IN aur INNER JOIN mein kya farak hai, jab sawaal "dono mein kaun" ka ho?
@a INTERSECT distinct rows deta hai, sirf compared columns, aur NULL ko NULL se match maanta hai. IN / EXISTS semi-join hai: left ki har row ek baar, left ke saare columns, NULL match nahi. INNER JOIN fan-out kar sakta hai (Sales ke 4 Mumbai × Marketing ke 2 = 8 rows) aur dono taraf ke columns deta hai. Sales vs Marketing cities pe teeno 1, 4 aur 8 rows dete hain.
:::

::: card
@q EXCEPT, NOT EXISTS aur NOT IN mein se "A mein hai, B mein nahi" ke liye kaunsa likhoge?
@a EXCEPT jab dono taraf same shape ki list ho, khaas kar multi-column; NULL-safe hai aur distinct deta hai, lekin sirf compared columns lautata hai. NOT EXISTS (ya LEFT JOIN + IS NULL) jab left ke extra columns ya duplicates chahiye, ya condition `=` se zyada ho. Poori row EXCEPT ke saath chahiye toh `WHERE id IN (... EXCEPT ...)`. NOT IN sirf tab jab inner column NOT NULL ho, warna ek NULL poora result khaali kar deta hai.
:::

::: card
@q Set operations mein NULL kaise treat hota hai?
@a Do NULLs ko barabar maana jaata hai, jaise DISTINCT aur GROUP BY mein (andar se `IS NOT DISTINCT FROM` wali equality). `SELECT NULL INTERSECT SELECT NULL` ek row deta hai, jabki JOIN mein `NULL = NULL` UNKNOWN hai aur match nahi hota. Fayda: EXCEPT mein NOT IN wala trap nahi; dhyan: (NULL, Bengaluru) jaisi rows INTERSECT mein match ho jaati hain.
:::

::: card
@q Ek query mein UNION, INTERSECT aur EXCEPT mix karo toh precedence kya hai?
@a SQL standard, Postgres, MySQL aur SQL Server mein INTERSECT pehle chalta hai; UNION aur EXCEPT barabar hain, left se right. SQLite aur Oracle mein sab barabar, left se right. Toh `A UNION B INTERSECT C` SQLite aur Postgres mein alag answer de sakta hai. Precedence pe depend mat karo: Postgres / MySQL mein brackets, SQLite mein derived table (`SELECT * FROM (B INTERSECT C)`).
:::

::: card
@q UNION ke har part ko alag sort ya limit kaise karoge? Jaise "Sales ke top 2 aur Marketing ke top 2."
@a ORDER BY / LIMIT part ke andar seedha nahi likh sakte; woh poore result pe lagte hain. Postgres / MySQL mein part ko brackets mein band karo: `(SELECT ... ORDER BY salary DESC LIMIT 2) UNION ALL (...)`. SQLite mein brackets syntax error hain, wahan derived table: `SELECT ... FROM (SELECT ... ORDER BY ... LIMIT 2) AS s UNION ALL ...`. Andar ka ORDER BY sirf rows chunta hai; final order ke liye bahar alag ORDER BY.
:::

::: card
@q MySQL mein FULL OUTER JOIN nahi hai. Kaise likhoge?
@a Tareeka 1: `A LEFT JOIN B` UNION ALL `B LEFT JOIN A WHERE A.key IS NULL` (doosri direction ka sirf anti-join). Plain UNION se do LEFT JOINs jodna genuine duplicate rows kha sakta hai. Tareeka 2 (reconciliation mein badhiya): dono taraf ki keys ka UNION ek derived table mein, phir us se dono tables pe LEFT JOIN; yahan UNION sahi hai kyunki har key ek baar chahiye.
:::

::: card
@q Symmetric difference (sirf ek taraf wale) SQL mein kaise nikaaloge?
@a `(A EXCEPT B) UNION (B EXCEPT A)`, ya `(A UNION B) EXCEPT (A INTERSECT B)`. Grouping explicit likho: bina brackets ke `A EXCEPT B UNION B EXCEPT A` left se right `((A EXCEPT B) UNION B) EXCEPT A` banta hai aur A-only rows gayab ho jaati hain. Side batani ho toh har half pe literal label (`'only_a'`, `'only_b'`) aur UNION ALL, kyunki halves disjoint hain.
:::

::: card
@q Do alag tables ke events (jaise logins aur purchases) ek timeline mein kaise dikhaoge?
@a Har table se same shape ki query: `(user_id, event_time, 'login' AS event_type, detail)`, phir UNION ALL, aur bahar `ORDER BY event_time`. Columns ka order aur type har part mein same, label ka alias pehli query mein. UNION ALL kyunki labels alag hain, duplicates aa hi nahi sakte. Upar `GROUP BY event_type` se per-source counts bhi mil jaate hain.
:::

::: card
@q Report ke neeche TOTAL row kaise jodoge, aur woh hamesha neeche kaise rahegi?
@a Grouped query (har city ka count) UNION ALL ungrouped query (`'TOTAL', COUNT(*)`). Order ke liye har part mein ek sort key column (`1 AS grp`, `2`), poori query ko derived table mein lapeto, aur `ORDER BY grp, ...`, taaki sort key output mein na dikhe. MySQL mein `WITH ROLLUP`, Postgres mein `ROLLUP` yahi built-in karte hain; SQLite mein yeh trick.
:::
