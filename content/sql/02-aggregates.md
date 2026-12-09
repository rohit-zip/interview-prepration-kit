# Aggregates, GROUP BY & HAVING

Chapter 1 mein har query row-by-row kaam karti thi: 28 employees mein se kuch rows filter ki, kuch columns chune, sort kiya. Lekin real duniya ke zyada tar sawaal aise hote hain: "har department mein kitne log hain?", "pichle mahine kitne orders aaye?", "kaunse customers ne ek se zyada payment method use kiya?". Yeh sab **summary** ke sawaal hain, aur inke liye SQL ke paas teen tools hain: **aggregate functions** (COUNT, SUM, AVG, MIN, MAX), **GROUP BY** aur **HAVING**.

SQL interview rounds ka sabse bada hissa isi chapter pe khada hai, aur aage JOIN, subqueries, window functions, sab mein GROUP BY baar-baar aayega.

::: note
Chapter 1 ka logical execution order yaad hai? FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT. Is chapter mein uske beech wale do steps, GROUP BY aur HAVING, khulte hain. Bhool gaye ho toh ek baar [chapter 1 ka "Logical order of execution" section](#/topic/sql-01) dekh lo. Playground abhi bhi **SQLite** hai, aur jahan MySQL ya PostgreSQL alag behave karte hain, wahan clearly likha hai.
:::

## Aggregate kya karta hai: bahut saari rows, ek value

Aggregate function ek column ki bahut saari values leta hai aur unhe **ek value mein squeeze** kar deta hai. Java mein socho toh `list.stream().mapToInt(Employee::getSalary).sum()`: poori list andar gayi, ek number bahar aaya.

Marketing (`dept_id = 4`) ke 3 employees:

| first_name | salary |
|---|---|
| Rahul | 115000 |
| Aisha | 70000 |
| Manish | 65000 |

```sql
SELECT COUNT(*)    AS headcount,
       SUM(salary) AS total_salary,
       MAX(salary) AS top_salary
FROM employees
WHERE dept_id = 4;
```

| headcount | total_salary | top_salary |
|---|---|---|
| 3 | 250000 | 115000 |

3 rows andar gayi, **1 row** bahar aayi. Yahi aggregate ka kaam hai. Paanch main aggregates:

| Function | Kya deta hai | NULL ke saath kya karta hai |
|---|---|---|
| `COUNT(*)` | rows ki ginti | koi farak nahi, har row gini jaati hai |
| `COUNT(col)` | jin rows mein `col` NULL nahi, unki ginti | NULL skip |
| `SUM(col)` | total | NULL skip |
| `AVG(col)` | SUM / (non-NULL values ki ginti) | NULL skip (sabse bada trap yahin hai) |
| `MIN(col)` / `MAX(col)` | sabse chhoti / sabse badi value | NULL skip |

`MIN` aur `MAX` sirf numbers pe nahi, text aur dates pe bhi chalte hain. `MIN(hire_date)` sabse purani joining date deta hai, `MAX(first_name)` alphabetically aakhri naam.

::: warn
GROUP BY ke bina aggregate lagaya toh **poori table ek group** ban jaati hai aur output mein exactly ek row aayegi. Ab us SELECT mein `first_name` jaisa normal column likhna galat hai: 28 naamon mein se ek row mein kaunsa dikhaye? Yeh "golden rule" neeche detail mein hai.
:::

## COUNT ke teen roop

`COUNT` sunne mein sabse simple hai, lekin iske teen roop ka farak interview mein lagbhag hamesha poocha jaata hai:

```sql
SELECT COUNT(*)                AS all_rows,       -- 28
       COUNT(email)            AS with_email,     -- 26
       COUNT(bonus)            AS with_bonus,     -- 18
       COUNT(DISTINCT city)    AS unique_cities,  -- 7
       COUNT(DISTINCT dept_id) AS unique_depts    -- 6
FROM employees;
```

- **`COUNT(*)`**: "kitni rows hain?" Yeh kisi column ki value dekhta hi nahi, isliye NULL se koi farak nahi. Answer 28.
- **`COUNT(col)`**: "kitni rows mein `col` ki value maujood hai?" 2 logon ka email NULL hai, toh 26. 10 logon ka bonus NULL hai, toh 18.
- **`COUNT(DISTINCT col)`**: "`col` ki kitni alag-alag non-NULL values hain?" 26 employees ke paas `dept_id` hai, lekin unique values sirf 6 (1 se 6, Legal mein koi nahi). Aur do logon ka NULL dept_id koi 7th value nahi banata, kyunki COUNT NULL ko value maanta hi nahi.

Aggregates ko normal arithmetic mein bhi use kar sakte ho: `COUNT(*) - COUNT(bonus)` = jinka bonus NULL hai = 10. Ek query, bina WHERE ke.

::: interview
"`COUNT(*)` aur `COUNT(1)` mein kaunsa fast hai?" Practically koi farak nahi. `1` ek constant hai jo kabhi NULL nahi hota, toh dono har row ginte hain, aur MySQL/Postgres ke optimizers inhe same (ya `COUNT(*)` ko thoda better) treat karte hain. `COUNT(*)` likho, intent clear hai.
:::

## SUM, AVG, MIN, MAX aur NULL

"NULL skip" wala rule zyada tar kaam ka hai, lekin `AVG` mein yeh chupchaap answer badal deta hai. Finance (`dept_id = 6`) dekho:

| first_name | salary | bonus |
|---|---|---|
| Vikram | 200000 | NULL |
| Ritu | 85000 | 6000 |
| Gaurav | 60000 | NULL |

Sawaal: "Finance ka average bonus kitna hai?"

```sql
SELECT AVG(bonus)              AS avg_ignore_null,   -- 6000.0
       AVG(COALESCE(bonus, 0)) AS avg_null_as_zero   -- 2000.0
FROM employees
WHERE dept_id = 6;
```

- `AVG(bonus)` = 6000 / **1** = **6000**. NULL wale dono log calculation se poori tarah gayab: na upar (numerator) mein, na neeche (denominator) mein.
- `AVG(COALESCE(bonus, 0))` = (0 + 6000 + 0) / **3** = **2000**. `COALESCE(bonus, 0)` ka matlab hai "bonus NULL ho toh 0 maano" (chapter 5 mein detail se).

Dono answer "sahi" hain, bas sawaal alag hain. Pehla: "jinko bonus mila, unhe average kitna mila?" Doosra: "har employee ko average kitna bonus mila?" Poori company pe yeh farak aur bada hai: `AVG(bonus)` = 15388.89, jabki `AVG(COALESCE(bonus, 0))` = 9892.86.

::: interview
Jab bhi kisi nullable column ka average maanga jaaye, pehle poochho: **"NULL ko 0 maanu ya ignore karu?"** Yeh ek clarifying question interviewer ko signal deta hai ki tum data ko samajhte ho, sirf syntax nahi.
:::

### Khaali set pe aggregate

Legal (`dept_id = 7`) mein ek bhi employee nahi hai:

```sql
SELECT COUNT(*), SUM(salary), AVG(salary), MAX(salary)
FROM employees
WHERE dept_id = 7;
```

| COUNT(*) | SUM(salary) | AVG(salary) | MAX(salary) |
|---|---|---|---|
| 0 | NULL | NULL | NULL |

Do baatein note karo. Pehli: bina GROUP BY ki aggregate query **hamesha exactly ek row** deti hai, chahe input mein zero rows hon. Doosri: `COUNT` 0 deta hai, lekin `SUM` **NULL** deta hai, 0 nahi. Agar app code "total" ko hamesha number maan ke chal raha hai toh bug ready hai. Fix: `COALESCE(SUM(salary), 0)`.

::: tip
Spring Data JPA mein yeh roz ka bug hai. `@Query("select sum(o.amount) from Order o where ...")` ka return type `long` (primitive) rakha aur koi row match nahi hui, toh `AopInvocationException: Null return value from advice does not match primitive return type` aata hai. Return type `Long` rakho aur null handle karo, ya query mein hi `COALESCE(SUM(...), 0)` likho.
:::

## Integer division, AVG aur ROUND

Chapter 1 ka integer division trap yahan aur khatarnaak hai, kyunki percentages aur ratios aggregates se hi bante hain. Sawaal: "Kitne percent employees ko bonus mila?"

```sql
SELECT COUNT(bonus) / COUNT(*) * 100             AS wrong_1,  -- 0
       100 * COUNT(bonus) / COUNT(*)             AS wrong_2,  -- 64
       ROUND(100.0 * COUNT(bonus) / COUNT(*), 2) AS correct   -- 64.29
FROM employees;
```

- `wrong_1`: `18 / 28` integer division mein **0** hai, phir `0 * 100` = 0. Report mein "0% ko bonus mila" chala gaya.
- `wrong_2`: `1800 / 28` = 64. Decimal part chupchaap kat gaya.
- `correct`: `100.0` ek real number hai, toh poori calculation decimal mein hui. Phir `ROUND(x, 2)` ne 2 decimal places tak round kiya.

`AVG` ka return type bhi dhyan rakhne layak hai. SQLite mein `AVG` hamesha real (decimal) deta hai, integer column pe bhi. MySQL DECIMAL aur Postgres `numeric` deta hai, toh wahan bhi safe. Lekin **SQL Server** mein `AVG(int_column)` integer deta hai, decimal kaat ke. Wahan `AVG(salary * 1.0)` likhna padta hai.

`ROUND(value, n)` value ko n decimal places tak round karta hai: `ROUND(AVG(salary), 2)` = 120357.14. Is chapter ke exercises mein jahan average maanga hai, wahan prompt batayega kitna round karna hai.

::: warn
PostgreSQL mein `ROUND(double_value, 2)` error deta hai: `function round(double precision, integer) does not exist`. Do-argument wala ROUND wahan sirf `numeric` type pe chalta hai, toh `ROUND(AVG(score)::numeric, 2)` likhna padta hai. `AVG(integer_col)` already numeric deta hai isliye woh chal jaata hai, lekin float columns pe yeh error bahut logon ko interview mein pakadta hai.
:::

## GROUP BY: pehle buckets, phir har bucket pe aggregate

Ab tak poori table ek group thi. GROUP BY kehta hai: **"ek column ki value ke hisaab se rows ko alag-alag buckets mein daalo, phir har bucket pe aggregate alag se chalao."** Output mein har bucket ki exactly ek row aati hai.

Java developer ke liye yeh seedha `Collectors.groupingBy` hai:

```java nocheck
Map<Integer, Long> headcount = employees.stream()
    .collect(Collectors.groupingBy(Employee::getDeptId, Collectors.counting()));
```

Bas ek farak: Java ka `groupingBy` null key pe NullPointerException phenk deta hai, jabki SQL NULL ka alag bucket bana deta hai. Uspe thodi der mein aate hain. Pehle ek chhota visual, 7 employees pe.

**Step 1: input rows (WHERE ke baad)**

| first_name | dept_id | salary |
|---|---|---|
| Rajesh | NULL | 350000 |
| Rahul | 4 | 115000 |
| Aisha | 4 | 70000 |
| Manish | 4 | 65000 |
| Swati | 5 | 105000 |
| Varun | 5 | 55000 |
| Farhan | NULL | 80000 |

**Step 2: `GROUP BY dept_id` buckets banata hai**

| Bucket `dept_id = 4` | Bucket `dept_id = 5` | Bucket `dept_id = NULL` |
|---|---|---|
| Rahul, 115000 | Swati, 105000 | Rajesh, 350000 |
| Aisha, 70000 | Varun, 55000 | Farhan, 80000 |
| Manish, 65000 | | |

**Step 3: har bucket pe aggregate, har bucket ki ek row**

```sql
SELECT dept_id,
       COUNT(*)    AS headcount,
       SUM(salary) AS total_salary
FROM employees
WHERE dept_id IN (4, 5) OR dept_id IS NULL
GROUP BY dept_id;
```

| dept_id | headcount | total_salary |
|---|---|---|
| NULL | 2 | 430000 |
| 4 | 3 | 250000 |
| 5 | 2 | 160000 |

Ek cheez notice karo: output mein `dept_id` isliye likh paaye kyunki woh **grouping key** hai. Bucket 4 ki har row mein dept_id 4 hi hai, toh output row mein "4" likhna 100% safe hai. Yahi soch agle section ka rule banati hai.

## Golden rule: SELECT ka har non-aggregated column GROUP BY mein ho

Yeh query dekho:

```sql
SELECT dept_id, first_name, COUNT(*)
FROM employees
GROUP BY dept_id;
```

Bucket 4 mein Rahul, Aisha aur Manish teeno hain, lekin output mein bucket 4 ki sirf ek row aani hai. Us row ke `first_name` mein kaunsa naam likhe? Iska koi sahi answer nahi hai. Isliye SQL standard ka rule hai:

> SELECT (aur HAVING, ORDER BY) mein jo bhi column hai, woh **ya toh GROUP BY mein ho, ya kisi aggregate function ke andar.**

Databases is rule pe alag-alag behave karte hain:

| DB | Upar wali query ka kya hota hai |
|---|---|
| PostgreSQL | Error: `column "employees.first_name" must appear in the GROUP BY clause or be used in an aggregate function` |
| MySQL 5.7.5+ / 8 (`ONLY_FULL_GROUP_BY` default on) | Error: `... contains nonaggregated column ... incompatible with sql_mode=only_full_group_by` |
| Purana MySQL, ya mode off | Chal jaata hai, bucket ki kisi bhi row ka naam utha leta hai |
| SQLite (playground) | Chal jaata hai, har bucket se koi ek naam de deta hai |

SQLite aur purane MySQL ka error na dena koi favour nahi hai: query chal jaati hai, result theek-thaak dikhta hai, aur bug production tak pahunch jaata hai. **Playground accept kare tab bhi standard tareeka likho.**

::: warn
Classic trap: "Har department ki highest salary **aur us employee ka naam**." Log likhte hain `SELECT dept_id, first_name, MAX(salary) FROM employees GROUP BY dept_id`. SQLite ka ek special rule hai ki MAX/MIN ke saath bare column usi row se aata hai, toh playground mein sahi naam dikh bhi jaayega. Lekin Postgres error dega aur purana MySQL koi random naam. Plain GROUP BY se "max wali row ki baaki details" nahi milti. Sahi tareeka subquery (chapter 4) ya window function (chapter 8) hai.
:::

Ek exception jo SDE-2 level pe achha impression deta hai: agar tum kisi table ki **primary key** pe group karte ho, toh us table ke baaki columns "functionally dependent" hain, kyunki ek PK value se ek hi row aati hai. Postgres aur MySQL 5.7+ yeh samajhte hain, aur `GROUP BY emp_id` ke saath `first_name` select karne dete hain. Phir bhi, jo column output mein chahiye, use GROUP BY mein daal dena sabse safe hai.

## NULL bhi ek group banata hai

Chapter 1 mein dekha tha ki `NULL = NULL` UNKNOWN hai. Toh kya GROUP BY mein do NULL `dept_id` wale log alag-alag group banayenge? **Nahi.** DISTINCT ki tarah GROUP BY bhi saare NULLs ko **ek hi group** mein daal deta hai. Upar ke visual mein Rajesh aur Farhan ek "NULL bucket" mein the.

Is bucket ke baare mein teen baatein:

1. **Yeh gayab nahi hota.** Report mein ek row aayegi jiski key NULL hai. Kai log bina label ki row dekh ke sochte hain bug hai. Business ko woh nahi chahiye toh `WHERE dept_id IS NOT NULL` se pehle hi hata do. Chahiye toh rehne do, ya chapter 5 mein `COALESCE` se usko "Unassigned" jaisa label dena seekhoge.
2. **Is bucket mein `COUNT(*)` aur `COUNT(dept_id)` alag aate hain.** NULL bucket mein `COUNT(*)` = 2, lekin `COUNT(dept_id)` = **0**, kyunki bucket ki har row mein dept_id NULL hai aur `COUNT(col)` NULL skip karta hai.
3. **Sort mein iski jagah DB pe depend karti hai.** SQLite aur MySQL ASC mein NULL group sabse upar rakhte hain, Postgres sabse neeche. Har jagah NULL last chahiye toh `ORDER BY dept_id IS NULL, dept_id` likho (SQLite, MySQL, Postgres teeno mein chalta hai): `dept_id IS NULL` normal rows ke liye 0 aur NULL row ke liye 1 hai, toh NULL wali row neeche chali jaati hai.

## Multiple columns aur expressions pe GROUP BY

### Do ya zyada columns

`GROUP BY dept_id, city` ka matlab hai: **har unique combination** ka ek bucket. Bilkul chapter 1 ke `SELECT DISTINCT dept_id, city` jaisa, bas ab har combination ke saath uska count bhi milega:

```sql
SELECT dept_id, city, COUNT(*) AS headcount
FROM employees
GROUP BY dept_id, city
ORDER BY dept_id, city;
```

Engineering (dept 1) ke teen buckets banenge: Bengaluru (5), Hyderabad (1), Pune (4). GROUP BY mein columns ka order buckets nahi badalta (`GROUP BY city, dept_id` se bhi wahi buckets banenge), lekin output kis order mein dikhe, woh sirf ORDER BY decide karta hai.

### Expressions pe group

Grouping key koi seedha column hona zaroori nahi, koi bhi expression ho sakta hai. Sabse common use hai **dates ko year ya month mein todna**:

```sql
-- How many people joined each year
SELECT strftime('%Y', hire_date) AS hire_year,
       COUNT(*)                  AS hires
FROM employees
GROUP BY strftime('%Y', hire_date)
ORDER BY hire_year;
```

| hire_year | hires |
|---|---|
| 2015 | 1 |
| 2016 | 2 |
| 2017 | 2 |
| 2018 | 4 |
| ... | ... |

`'2021-08-02'` se `strftime('%Y', ...)` `'2021'` banata hai, aur `strftime('%Y-%m', ...)` `'2021-08'`. Date functions har DB mein alag hain (chapter 5 mein poora section hai), abhi yeh table kaafi hai:

| Kaam | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| Year | `strftime('%Y', d)` | `YEAR(d)` | `EXTRACT(YEAR FROM d)` |
| `'2024-07'` jaisa month | `strftime('%Y-%m', d)` | `DATE_FORMAT(d, '%Y-%m')` | `TO_CHAR(d, 'YYYY-MM')` |
| Month ki pehli date | `date(d, 'start of month')` | `DATE_FORMAT(d, '%Y-%m-01')` | `DATE_TRUNC('month', d)` |

::: tip
GROUP BY mein SELECT ka alias (`GROUP BY hire_year`) SQLite, MySQL aur Postgres teeno mein chal jaata hai, lekin SQL Server aur purane Oracle mein nahi. Interview mein safest hai expression ko GROUP BY mein dobara likhna, jaise upar kiya.
:::

::: warn
**Missing months trap**: GROUP BY sirf un buckets ki row deta hai jinme kam se kam ek row hai. Agar July mein ek bhi order nahi aaya, toh output mein July **0 ke saath nahi aayega, aayega hi nahi**. Chart pe 12 ki jagah 11 bars dikhenge. "Zero wale months bhi dikhao" ke liye pehle ek calendar table ya recursive CTE (chapter 7) se saare months banao, phir LEFT JOIN karo.
:::

## HAVING: groups ko filter karna

WHERE rows ko filter karta hai. **HAVING groups ko filter karta hai**, aggregate ke result pe. Sawaal: "Woh departments jahan 3 ya zyada log hain."

```sql
-- WRONG
SELECT dept_id, COUNT(*) AS headcount
FROM employees
WHERE COUNT(*) >= 3
GROUP BY dept_id;
-- SQLite:   misuse of aggregate: COUNT()
-- MySQL:    Invalid use of group function
-- Postgres: aggregate functions are not allowed in WHERE
```

```sql
-- RIGHT
SELECT dept_id, COUNT(*) AS headcount
FROM employees
GROUP BY dept_id
HAVING COUNT(*) >= 3;
```

### WHERE mein aggregate kyun nahi chalta: execution order

Wahi chapter 1 wali table, ab GROUP BY aur HAVING pe focus ke saath:

| Step | Clause | Is waqt kya available hai |
|---|---|---|
| 1 | `FROM` | Table ki saari rows |
| 2 | `WHERE` | Ek-ek row, akeli. Groups abhi bane hi nahi, toh `COUNT(*)` kiska gine? |
| 3 | `GROUP BY` | Buckets ban gaye |
| 4 | `HAVING` | Har bucket ka aggregate ab maloom hai, toh `COUNT(*) >= 3` check ho sakta hai |
| 5 | `SELECT` | Har bucket ki ek output row; aliases yahan bante hain |
| 6 | `ORDER BY` | Sort, aggregate ya alias pe bhi |
| 7 | `LIMIT` | Top-N groups |

WHERE step 2 pe chalta hai, jab har row akeli hai. Aggregate ko poora bucket chahiye, jo step 3 ke baad banta hai. Isliye WHERE mein aggregate logically impossible hai, syntax ki koi zid nahi.

::: warn
`HAVING headcount >= 3` (SELECT ka alias use karke) SQLite aur MySQL mein chal jaata hai, lekin **Postgres mein error** deta hai (`column "headcount" does not exist`), kyunki HAVING step 4 hai aur alias step 5 mein banta hai. Standard tareeka: HAVING mein aggregate dobara likho, `HAVING COUNT(*) >= 3`. ORDER BY mein alias har DB mein theek hai.
:::

### WHERE aur HAVING ek saath

Dono ek hi query mein aa sakte hain, aur aksar aate hain. Sawaal: "2019 ya uske baad join karne wale employees mein se, kaunse departments mein aise 3+ log hain?"

```sql
SELECT dept_id, COUNT(*) AS new_hires
FROM employees
WHERE hire_date >= '2019-01-01'   -- row-level: checked on each employee
GROUP BY dept_id
HAVING COUNT(*) >= 3;             -- group-level: checked on each department
```

Decide karne ka simple test: **"Kya yeh condition ek akeli row dekh ke check ho sakti hai?"** Haan, toh WHERE. Nahi, poore group ka count/sum/avg chahiye, toh HAVING.

### Filter pehle, group baad mein (performance)

HAVING mein non-aggregate condition bhi likh sakte ho, aur result same aayega:

```sql
-- Works, but wasteful
SELECT dept_id, COUNT(*) FROM employees GROUP BY dept_id HAVING dept_id <> 1;

-- Better
SELECT dept_id, COUNT(*) FROM employees WHERE dept_id <> 1 GROUP BY dept_id;
```

Pehle version mein DB saari 28 rows group karta hai, phir Engineering ka poora group phenk deta hai. Doosre mein Engineering ki 10 rows grouping tak pahunchti hi nahi. 10 crore rows pe yeh farak bahut bada hai: kam rows matlab chhoti hash table, kam memory, kam CPU, aur WHERE wala filter index bhi use kar sakta hai. Postgres jaise optimizers aisi simple HAVING condition khud WHERE mein shift kar dete hain, lekin us pe depend mat karo. Rule: **row-level filter hamesha WHERE mein.**

## Aggregate pe ORDER BY aur top-N groups

ORDER BY step 6 pe chalta hai, toh aggregate se bhi sort kar sakte ho aur uske alias se bhi:

```sql
-- The 3 biggest teams
SELECT dept_id, COUNT(*) AS headcount
FROM employees
GROUP BY dept_id
ORDER BY headcount DESC, dept_id
LIMIT 3;
```

| dept_id | headcount |
|---|---|
| 1 | 10 |
| 3 | 5 |
| 2 | 3 |

Is output ko dhyan se dekho. Dept 2, 4 aur 6, teeno ki headcount 3 hai. LIMIT 3 ne sirf dept 2 rakha, aur woh bhi sirf tiebreaker (`dept_id`) ki wajah se. Tiebreaker na hota toh 2, 4 ya 6 mein se koi bhi aa sakta tha, aur har run pe alag. Do lessons:

1. GROUP BY + ORDER BY + LIMIT mein bhi **tiebreaker** do, bilkul chapter 1 jaisa.
2. Agar requirement hai "top 3 team sizes, ties ke saath" (yaani 1, 3, 2, 4, 6 sab), toh LIMIT se nahi hoga. Uske liye `DENSE_RANK()` window function hai (chapter 8). Interview mein clarifying question zaroor poochho: "ties ho toh sab chahiye ya exactly N rows?"

::: note
GROUP BY ka output **sorted aane ki koi guarantee nahi** hai. MySQL 5.7 tak GROUP BY chupke se sort karta tha, log uspe depend karne lage, aur MySQL 8 mein woh behaviour hata diya gaya. Kai purane reports achanak "random order" mein aane lage. Sort chahiye toh ORDER BY likho.
:::

## Conditional aggregation: ek preview

Ek hi report mein alag-alag conditions ke counts chahiye? Jaise har department mein total log, unme se kitni women, aur kitno ko bonus mila. Teen alag WHERE wali queries? Nahi. Trick yeh hai: **condition ko aggregate ke andar daalo.**

```sql
SELECT dept_id,
       COUNT(*)                                           AS headcount,
       SUM(CASE WHEN gender = 'F' THEN 1 ELSE 0 END)      AS women,
       SUM(CASE WHEN bonus IS NOT NULL THEN 1 ELSE 0 END) AS got_bonus
FROM employees
GROUP BY dept_id;
```

`CASE WHEN condition THEN 1 ELSE 0 END` har row ke liye 1 ya 0 banata hai, bilkul Java ke ternary `cond ? 1 : 0` jaisa. Unka SUM = kitni rows mein condition sach thi. Engineering ke liye: headcount 10, women 6, got_bonus 6.

Is pattern ko **conditional aggregation** kehte hain. Pivot-style reports (rows ko columns mein badalna) isi se bante hain, aur LeetCode ka "Monthly Transactions I" jaisa question bhi. `CASE` ka poora chapter 5 mein hai, abhi bas yeh template yaad kar lo. Kuch variations jo code mein dikhenge:

- `COUNT(CASE WHEN gender = 'F' THEN 1 END)`: ELSE nahi hai toh baaki rows NULL banti hain, aur COUNT NULL skip karta hai. Result same.
- `SUM(gender = 'F')`: MySQL aur SQLite mein condition khud 1/0 hoti hai, toh chal jaata hai. Postgres mein nahi chalta.
- `COUNT(*) FILTER (WHERE gender = 'F')`: SQL standard hai, Postgres aur SQLite 3.30+ mein chalta hai, MySQL mein nahi.

Interview mein `SUM(CASE WHEN ... THEN 1 ELSE 0 END)` likho, woh har DB mein chalta hai.

## Aage kya: JOIN ke saath aggregate

Abhi tak har output mein `dept_id` aaya, department ka naam nahi, kyunki naam `departments` table mein hai. Chapter 3 (JOINs) ke baad tum dono tables jod ke `GROUP BY d.dept_name` karoge. Wahan ek naya trap milega: Legal jaisa khaali department INNER JOIN mein gayab ho jaata hai, aur LEFT JOIN ke saath `COUNT(*)` use galti se 1 dikhata hai (sahi answer `COUNT(e.emp_id)` = 0). Yeh isi chapter ke COUNT(*) vs COUNT(col) ka extension hai, toh woh farak abhi pakka kar lo.

## Interview angle

SQL rounds mein is chapter se yeh shapes baar-baar aate hain:

| Sawaal kaisa dikhta hai | Pattern |
|---|---|
| "Har X ke liye kitne / kul / average Y" | `GROUP BY x` + `COUNT` / `SUM` / `AVG` |
| "Woh X jinke paas N se zyada Y hain" | `GROUP BY x HAVING COUNT(*) > N` |
| "Duplicate emails / records dhoondho" | `GROUP BY col HAVING COUNT(*) > 1` |
| "Jinhone ek se zyada tarah ke Z kiye" | `HAVING COUNT(DISTINCT z) > 1` |
| "Har mahine / saal ke orders" | GROUP BY date expression |
| "Har X mein kitne A aur kitne B" | Conditional aggregation `SUM(CASE ...)` |
| "Percentage / ratio" | `ROUND(100.0 * part / total, 2)` |

### Find duplicates: sabse common question

```sql
SELECT salary, COUNT(*) AS people
FROM employees
GROUP BY salary
HAVING COUNT(*) > 1;
```

| salary | people |
|---|---|
| 140000 | 2 |
| 95000 | 2 |
| 75000 | 2 |
| 60000 | 2 |

Isi pattern ko kisi bhi column pe lagao: `GROUP BY email HAVING COUNT(*) > 1` = duplicate emails (LeetCode ka "Duplicate Emails" bilkul yahi hai). Multiple columns pe duplicate chahiye toh `GROUP BY first_name, last_name, dob HAVING COUNT(*) > 1`. Iska follow-up aksar hota hai: "ab duplicates delete karo, ek copy rakh ke". Uske liye subquery ya `ROW_NUMBER()` chahiye, jo chapter 4 aur 8 mein hai.

::: interview
Ek aur favourite: "Kya HAVING bina GROUP BY ke chal sakta hai?" Haan. Tab poori table ek group hoti hai, toh `SELECT COUNT(*) FROM employees HAVING COUNT(*) > 100` ya toh ek row dega ya zero rows. Rare hai, lekin answer pata hona depth dikhata hai.
:::

Exercises ke baad [LeetCode SQL 50](#/topic/sql-lc50) ke "Basic Aggregate Functions" aur "Sorting and Grouping" groups shuru kar sakte ho.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
**Playground = SQLite. Interviews = usually MySQL ya PostgreSQL.** Is chapter ke level pe yeh differences yaad rakho:

| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| Non-aggregated column jo GROUP BY mein nahi | chal jaata hai (koi bhi row) | error (`ONLY_FULL_GROUP_BY` default on) | error |
| GROUP BY mein SELECT alias | ✓ | ✓ | ✓ |
| HAVING mein SELECT alias | ✓ | ✓ | ✗ |
| `AVG(int_col)` ka type | real | DECIMAL | numeric |
| `ROUND(float_value, 2)` | ✓ | ✓ | ✗ (`::numeric` cast karo) |
| `SUM(condition)` shortcut | ✓ | ✓ | ✗ |
| `COUNT(*) FILTER (WHERE ...)` | ✓ (3.30+) | ✗ | ✓ |
| Month key | `strftime('%Y-%m', d)` | `DATE_FORMAT(d, '%Y-%m')` | `TO_CHAR(d, 'YYYY-MM')` |
| Group ki values ek string mein | `GROUP_CONCAT(x, ',')` | `GROUP_CONCAT(x SEPARATOR ',')` | `STRING_AGG(x, ',')` |
| GROUP BY output sorted? | guarantee nahi | guarantee nahi (5.7 tak implicit sort tha) | guarantee nahi |

Safe habits jo har DB mein chalengi: har non-aggregated column GROUP BY mein, HAVING mein aggregate dobara likho (alias nahi), percentages mein `100.0 *`, aur conditional counts ke liye `SUM(CASE ...)`.
:::

## Quick recap

- Aggregate = bahut rows, ek value. `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`.
- `COUNT(*)` rows ginta hai, `COUNT(col)` non-NULL values, `COUNT(DISTINCT col)` unique non-NULL values.
- `SUM`, `AVG`, `MIN`, `MAX` NULL skip karte hain. `AVG(col)` aur `AVG(COALESCE(col, 0))` alag sawaalon ke answer hain.
- Khaali set pe `COUNT` = 0, baaki sab NULL. `COALESCE(SUM(x), 0)`.
- Percentages mein `100.0 *` likho, phir `ROUND(x, 2)`.
- GROUP BY = buckets banao, har bucket pe aggregate, har bucket ki ek row.
- Golden rule: SELECT ka har non-aggregated column GROUP BY mein. SQLite maaf kar deta hai, Postgres aur modern MySQL nahi.
- Saare NULLs ek group banate hain, aur us group mein `COUNT(col)` = 0.
- Multiple columns = har combination ka bucket. Expressions pe bhi group kar sakte ho (`strftime('%Y-%m', d)`).
- WHERE rows filter karta hai (grouping se pehle), HAVING groups (grouping ke baad). Aggregate WHERE mein nahi chalta.
- Top-N groups = ORDER BY aggregate + tiebreaker + LIMIT. Ties chahiye toh window functions.
- Conditional aggregation: `SUM(CASE WHEN cond THEN 1 ELSE 0 END)`.
- Duplicates: `GROUP BY col HAVING COUNT(*) > 1`.

Ab neeche ke 15 exercises karo. Pehle 10 `company` pe hain, aakhri 5 `shop` pe. Pehle khud likho, run karo, phir hint dekho.

::: sql sql-02-01
@schema company
@prompt
Company mein **kul kitne employees** hain?

Ek row, ek column: `total_employees`.
@hint
Rows ginne wala aggregate, `*` ke saath.
@solution
SELECT COUNT(*) AS total_employees
FROM employees;
:::

::: sql sql-02-02
@schema company
@prompt
HR jaanna chahta hai ki bonus kitne logon ko mila. Ek hi row mein teen columns do, isi order mein:

1. `total_employees`: kul employees
2. `with_bonus`: jinka `bonus` NULL nahi hai
3. `without_bonus`: jinka `bonus` NULL hai

`WHERE` use kiye bina, sirf aggregates se karo. Pehle do numbers alag aane chahiye. Agar dono 28 aa rahe hain toh socho `COUNT` ke andar kya likha hai.
@hint
`COUNT(*)` NULL ki parwaah nahi karta, `COUNT(bonus)` NULL skip karta hai. Teesra column pehle do ka difference hai.
@solution
SELECT COUNT(*)                AS total_employees,
       COUNT(bonus)            AS with_bonus,
       COUNT(*) - COUNT(bonus) AS without_bonus
FROM employees;
:::

::: sql sql-02-03
@schema company
@prompt
Poori company ki salary ka ek summary row banao. Columns, isi order mein:

1. `total_salary`: saari salaries ka jod
2. `avg_salary`: average salary, **2 decimal tak round** (`ROUND(..., 2)`)
3. `min_salary`: sabse kam salary
4. `max_salary`: sabse zyada salary
@hint
Chaaron aggregates ek hi SELECT mein, comma se alag. GROUP BY ki zaroorat nahi, poori table ek group hai.
@solution
SELECT SUM(salary)           AS total_salary,
       ROUND(AVG(salary), 2) AS avg_salary,
       MIN(salary)           AS min_salary,
       MAX(salary)           AS max_salary
FROM employees;
:::

::: sql sql-02-04
@schema company
@prompt
Har department mein kitne log hain? Sirf un employees ko gino jinka department assigned hai (`dept_id` NULL nahi). CEO aur contractor ko is report se bahar rakho.

Columns: `dept_id`, `headcount`.

Sort: `headcount` descending (sabse badi team pehle), tie ho toh `dept_id` ascending.
@hint
Pehle `WHERE dept_id IS NOT NULL`, phir `GROUP BY dept_id` ke saath `COUNT(*)`. ORDER BY mein alias chalta hai.
@solution
SELECT dept_id, COUNT(*) AS headcount
FROM employees
WHERE dept_id IS NOT NULL
GROUP BY dept_id
ORDER BY headcount DESC, dept_id ASC;
:::

::: sql sql-02-05
@schema company
@prompt
Har department ka salary band nikalo. Sirf assigned departments (`dept_id` NULL wale employees nahi).

Columns, isi order mein:

1. `dept_id`
2. `avg_salary`: `ROUND(AVG(salary), 2)`
3. `min_salary`
4. `max_salary`

Sort: `avg_salary` descending, tie ho toh `dept_id` ascending.
@hint
Pichhle salary summary jaisa hi hai, bas ab har department ke bucket pe alag se: `GROUP BY dept_id`.
@solution
SELECT dept_id,
       ROUND(AVG(salary), 2) AS avg_salary,
       MIN(salary)           AS min_salary,
       MAX(salary)           AS max_salary
FROM employees
WHERE dept_id IS NOT NULL
GROUP BY dept_id
ORDER BY avg_salary DESC, dept_id ASC;
:::

::: sql sql-02-06
@schema company
@prompt
Finance team ko har `dept_id` ka headcount aur salary bill chahiye, **un 2 logon ka bhi** jinka department NULL hai (CEO aur contractor). Woh ek alag "unassigned" bucket ki tarah dikhne chahiye.

Columns, isi order mein:

1. `dept_id`
2. `headcount`: `COUNT(*)`
3. `dept_id_count`: `COUNT(dept_id)`
4. `salary_bill`: salaries ka jod

Sort: `dept_id` ascending, lekin **NULL wala group sabse last** aana chahiye. (SQLite ASC mein NULL ko pehle rakhta hai, toh kuch extra karna padega.)

Output mein NULL group ki row dekho: uska `headcount` aur `dept_id_count` alag kyun hai?
@hint
WHERE mat lagao, NULL apna group khud banayega. NULL ko last bhejne ke liye: `ORDER BY dept_id IS NULL, dept_id` (SQLite mein `NULLS LAST` bhi chalta hai).
@solution
SELECT dept_id,
       COUNT(*)       AS headcount,
       COUNT(dept_id) AS dept_id_count,
       SUM(salary)    AS salary_bill
FROM employees
GROUP BY dept_id
ORDER BY dept_id IS NULL, dept_id;
:::

::: sql sql-02-07
@schema company
@prompt
Har department ke log kin cities mein baithe hain, aur har city mein kitne? `dept_id` aur `city` ki har combination ka headcount nikalo. NULL `dept_id` wale employees bhi rakho.

Columns: `dept_id`, `city`, `headcount`.

Sort: `dept_id` ascending (SQLite mein NULL pehle aayega, use waise hi rehne do), phir `city` ascending.
@hint
`GROUP BY` mein do columns, comma se. Chapter 1 ke `SELECT DISTINCT dept_id, city` jaisa, bas saath mein `COUNT(*)`.
@solution
SELECT dept_id, city, COUNT(*) AS headcount
FROM employees
GROUP BY dept_id, city
ORDER BY dept_id, city;
:::

::: sql sql-02-08
@schema company
@prompt
Woh departments nikalo jinme **3 ya zyada** employees hain.

Columns: `dept_id`, `headcount`.

Sort: `headcount` descending, tie ho toh `dept_id` ascending.
@hint
Group ki ginti pe filter WHERE mein nahi lag sakta. GROUP BY ke baad wala clause chahiye.
@solution
SELECT dept_id, COUNT(*) AS headcount
FROM employees
GROUP BY dept_id
HAVING COUNT(*) >= 3
ORDER BY headcount DESC, dept_id ASC;
:::

::: sql sql-02-09
@schema company
@prompt
Leadership dekhna chahti hai ki haal ki hiring kahan focus hui. Sirf un employees ko consider karo jo **1 Jan 2019 ya uske baad** join hue. Un departments ko nikalo jinme aise **kam se kam 3** log hain.

Columns, isi order mein:

1. `dept_id`
2. `new_hires`: aise employees ki ginti
3. `avg_salary`: sirf unhi employees ki average salary, `ROUND(..., 2)`

Sort: `new_hires` descending, tie ho toh `dept_id` ascending.

Socho: kaunsi condition ek akeli row dekh ke check ho sakti hai, aur kaunsi ke liye poora group chahiye?
@hint
Date wali condition WHERE mein (row-level), count wali HAVING mein (group-level).
@solution
SELECT dept_id,
       COUNT(*)              AS new_hires,
       ROUND(AVG(salary), 2) AS avg_salary
FROM employees
WHERE hire_date >= '2019-01-01'
GROUP BY dept_id
HAVING COUNT(*) >= 3
ORDER BY new_hires DESC, dept_id ASC;
:::

::: sql sql-02-10
@schema company
@prompt
Ek org-overview card ke liye teen numbers chahiye, ek hi row mein:

1. `departments_used`: employees kitne **alag-alag** departments mein hain
2. `cities`: employees kitni alag-alag cities mein hain
3. `people_managers`: kitne alag log kisi na kisi ke manager hain (`manager_id` ki unique values)

`departments` table mein 7 departments hain. Tumhara pehla number kya aaya, aur 7 kyun nahi? (Do wajah hain.)
@hint
`COUNT(DISTINCT col)`. Yaad rakho, yeh NULL ko value nahi maanta.
@solution
SELECT COUNT(DISTINCT dept_id)    AS departments_used,
       COUNT(DISTINCT city)       AS cities,
       COUNT(DISTINCT manager_id) AS people_managers
FROM employees;
:::

::: sql sql-02-11
@schema shop
@prompt
Ab `shop` database. Ops dashboard ke liye: har order `status` ke kitne orders hain?

Columns: `status`, `order_count`.

Sort: `order_count` descending, tie ho toh `status` alphabetical (A se Z).
@hint
`GROUP BY status`. Teen statuses ki ginti same hai, isliye tiebreaker zaroori hai.
@solution
SELECT status, COUNT(*) AS order_count
FROM orders
GROUP BY status
ORDER BY order_count DESC, status ASC;
:::

::: sql sql-02-12
@schema shop
@prompt
`orders` table mein order ki value store nahi hai. Value `order_items` se banti hai: har line item ki value `quantity * unit_price` hai, aur order ki value uske saare line items ka jod hai.

**Sabse zyada value wale top 5 orders** nikalo. Order ka status abhi ignore karo (woh `orders` table mein hai, aur do tables jodna chapter 3 ka kaam hai), sirf `order_items` se kaam chalao.

Columns, isi order mein:

1. `order_id`
2. `total_units`: order mein kul kitne units (quantities ka jod)
3. `order_value`

Sort: `order_value` descending, tie ho toh `order_id` ascending. Sirf 5 rows.

Socho: `SUM(quantity) * SUM(unit_price)` kyun galat hoga?
@hint
Aggregate ke andar expression chalta hai: `SUM(quantity * unit_price)`. Phir `GROUP BY order_id`, ORDER BY, LIMIT.
@solution
SELECT order_id,
       SUM(quantity)              AS total_units,
       SUM(quantity * unit_price) AS order_value
FROM order_items
GROUP BY order_id
ORDER BY order_value DESC, order_id ASC
LIMIT 5;
@ordered true
:::

::: sql sql-02-13
@schema shop
@prompt
**Saal 2024** ka month-wise order report banao. Har mahine ki ek row, columns isi order mein:

1. `month`: `'2024-01'` jaisa text (`YYYY-MM`)
2. `total_orders`: us mahine ke saare orders, kisi bhi status ke
3. `delivered_orders`: unme se kitne orders ka `status` `'delivered'` hai

Sort: `month` ascending.

Date filter ke liye half-open range use karo: `>= '2024-01-01'` aur `< '2025-01-01'`.
@hint
Month key: `strftime('%Y-%m', order_date)`. Delivered count ke liye conditional aggregation: `SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END)`.
@solution
SELECT strftime('%Y-%m', order_date)                         AS month,
       COUNT(*)                                              AS total_orders,
       SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_orders
FROM orders
WHERE order_date >= '2024-01-01'
  AND order_date <  '2025-01-01'
GROUP BY strftime('%Y-%m', order_date)
ORDER BY month;
:::

::: sql sql-02-14
@schema shop
@prompt
"Top rated" badge un products ko dena hai jinki average rating **4 ya usse zyada** hai. Lekin sirf ek review pe badge dena fair nahi (ek 5-star review se koi product top rated nahi ban jaata), isliye product ke **kam se kam 2 reviews** hone chahiye.

`reviews` table se columns, isi order mein:

1. `product_id`
2. `review_count`
3. `avg_rating`: `ROUND(AVG(rating), 2)`

Sort: `avg_rating` descending, tie ho toh `product_id` ascending.

Pehle sirf average wali condition laga ke dekho kitne products aate hain, phir review count wali jodo.
@hint
HAVING mein do conditions `AND` se jod sakte ho, dono aggregates pe.
@solution
SELECT product_id,
       COUNT(*)              AS review_count,
       ROUND(AVG(rating), 2) AS avg_rating
FROM reviews
GROUP BY product_id
HAVING COUNT(*) >= 2
   AND AVG(rating) >= 4
ORDER BY avg_rating DESC, product_id ASC;
:::

::: sql sql-02-15
@schema shop
@prompt
Payments team jaanna chahti hai ki kaunse customers **ek se zyada payment methods** use karte hain (jaise kabhi UPI, kabhi Card). Cancelled orders ignore karo, unme payment hua hi nahi.

Columns, isi order mein:

1. `customer_id`
2. `order_count`: customer ke non-cancelled orders ki ginti
3. `payment_methods`: kitne **alag** payment methods use kiye

Sirf woh customers jinke `payment_methods` 1 se zyada hain. Sort: `payment_methods` descending, tie ho toh `customer_id` ascending.
@hint
WHERE se cancelled hatao, `GROUP BY customer_id`, aur HAVING mein `COUNT(DISTINCT payment_method) > 1`. Sirf `COUNT(payment_method) > 1` likhoge toh kya galat hoga?
@solution
SELECT customer_id,
       COUNT(*)                       AS order_count,
       COUNT(DISTINCT payment_method) AS payment_methods
FROM orders
WHERE status <> 'cancelled'
GROUP BY customer_id
HAVING COUNT(DISTINCT payment_method) > 1
ORDER BY payment_methods DESC, customer_id ASC;
:::

::: quiz
@q Ek table mein 10 rows hain aur 4 rows ka `bonus` NULL hai. `SELECT COUNT(*), COUNT(bonus)` kya dega?
@options
- 10, 10
- 10, 6
- 6, 6
- 10, 4
@answer 2
@explain `COUNT(*)` har row ginta hai (10). `COUNT(bonus)` sirf non-NULL values ginta hai, toh 10 − 4 = 6.
:::

::: quiz
@q `bonus` column mein teen values hain: 100, NULL, 200. `AVG(bonus)` kya hai?
@options
- 100
- 150
- NULL
- 300
@answer 2
@explain AVG NULL ko poori tarah skip karta hai: (100 + 200) / 2 = 150. NULL ko 0 maanna hai toh `AVG(COALESCE(bonus, 0))` likho, tab answer 100 aayega.
:::

::: quiz
@q Inme se kaunsi query PostgreSQL mein error degi?
@options
- `SELECT dept_id, COUNT(*) FROM employees GROUP BY dept_id`
- `SELECT dept_id, city, COUNT(*) FROM employees GROUP BY dept_id`
- `SELECT dept_id, city, COUNT(*) FROM employees GROUP BY dept_id, city`
- `SELECT COUNT(*) FROM employees`
@answer 2
@explain `city` na GROUP BY mein hai, na kisi aggregate ke andar. Ek department ke bucket mein kai cities hain, toh DB ko pata nahi kaunsi dikhaye. Postgres aur `ONLY_FULL_GROUP_BY` wala MySQL error dete hain. SQLite chupchaap koi bhi city utha leta hai.
:::

::: quiz
@q "Woh departments jinme 5 se zyada employees hain." Kaunsa clause sahi hai?
@options
- `WHERE COUNT(*) > 5 GROUP BY dept_id`
- `GROUP BY dept_id HAVING COUNT(*) > 5`
- `GROUP BY dept_id WHERE COUNT(*) > 5`
- `WHERE dept_id > 5 GROUP BY dept_id`
@answer 2
@explain Group ki ginti pe filter HAVING karta hai, jo GROUP BY ke baad chalta hai. WHERE row-level hai aur grouping se pehle chalta hai, toh usme aggregate allowed nahi. Chautha option departments ki ginti nahi, `dept_id` ki value filter kar raha hai.
:::

::: quiz
@q `SELECT SUM(salary) FROM employees WHERE dept_id = 999;` (koi row match nahi karti) kya return karega?
@options
- Ek row jisme 0 hai
- Ek row jisme NULL hai
- Zero rows (empty result)
- Error
@answer 2
@explain Bina GROUP BY ki aggregate query hamesha ek row deti hai. Khaali set pe `COUNT` 0 deta hai, lekin `SUM`, `AVG`, `MIN`, `MAX` NULL dete hain. 0 chahiye toh `COALESCE(SUM(salary), 0)`.
:::

::: quiz
@q `dept_id` column mein values hain: 1, 1, 2, NULL, NULL. `GROUP BY dept_id` kitne groups banayega?
@options
- 2
- 3
- 4
- 5
@answer 2
@explain Groups: 1, 2 aur ek NULL group. GROUP BY saare NULLs ko ek hi group mein daalta hai, bhale hi `NULL = NULL` comparison UNKNOWN hota hai.
:::

::: quiz
@q Wahi values (1, 1, 2, NULL, NULL). `COUNT(DISTINCT dept_id)` kya dega?
@options
- 2
- 3
- 4
- 5
@answer 1
@explain Distinct non-NULL values sirf 1 aur 2 hain. COUNT NULL ko value nahi maanta, toh GROUP BY ke 3 groups ke bawajood `COUNT(DISTINCT)` 2 deta hai.
:::

::: quiz
@q SQLite (ya Postgres) mein 18 employees ko bonus mila, kul 28 hain. `SELECT COUNT(bonus) / COUNT(*) * 100` kya dega?
@options
- 64.29
- 64
- 0
- 0.64
@answer 3
@explain Dono integers hain, toh `18 / 28` integer division mein 0 hai, aur `0 * 100` = 0. Sahi tareeka: `ROUND(100.0 * COUNT(bonus) / COUNT(*), 2)` = 64.29.
:::

::: card
@q `COUNT(*)`, `COUNT(col)` aur `COUNT(DISTINCT col)` mein kya farq hai?
@a `COUNT(*)` rows ginta hai, NULL se koi farak nahi. `COUNT(col)` sirf woh rows ginta hai jahan `col` NULL nahi. `COUNT(DISTINCT col)` alag-alag non-NULL values ginta hai. Employees table pe: 28, `COUNT(bonus)` 18, `COUNT(DISTINCT dept_id)` 6.
:::

::: card
@q `COUNT(*)` vs `COUNT(1)`: kaunsa fast hai?
@a Practically koi farak nahi. `1` constant hai jo kabhi NULL nahi hota, toh dono har row ginte hain. MySQL InnoDB dono ko same handle karta hai, Postgres mein `COUNT(*)` special-cased hai toh woh marginally better hai. `COUNT(*)` likho, intent clear hai. Asli farak `COUNT(*)` vs `COUNT(col)` mein hai.
:::

::: card
@q Aggregate functions NULL ke saath kaise behave karte hain? AVG ka trap kya hai?
@a `COUNT(*)` ke alawa saare aggregates NULL skip karte hain. AVG mein NULL numerator aur denominator dono se hat jaata hai: (100, NULL, 200) ka AVG 150 hai, 100 nahi. Agar NULL ko 0 maanna hai toh `AVG(COALESCE(col, 0))`. Interview mein pehle clarify karo ki NULL ka business meaning kya hai.
:::

::: card
@q Khaali table (ya zero matching rows) pe `SUM` aur `COUNT` kya dete hain?
@a Bina GROUP BY ke query ek row deti hai: `COUNT` = 0, lekin `SUM`, `AVG`, `MIN`, `MAX` = NULL. App code mein NULL total se crash ho sakta hai (Spring Data mein primitive `long` return type pe `AopInvocationException`). Fix: `COALESCE(SUM(x), 0)` ya wrapper type.
:::

::: card
@q WHERE clause mein `COUNT(*)` ya `SUM()` kyun nahi likh sakte?
@a Logical order mein WHERE (step 2) GROUP BY (step 3) se pehle chalta hai. Us waqt har row akeli hai, groups bane hi nahi, toh aggregate ka matlab hi nahi banta. Group pe filter ke liye HAVING hai, jo grouping ke baad chalta hai.
:::

::: card
@q GROUP BY ka "golden rule" kya hai, aur `ONLY_FULL_GROUP_BY` kya hai?
@a SELECT, HAVING ya ORDER BY mein har column ya toh GROUP BY mein ho ya aggregate ke andar. Warna ek group ke liye kaunsi value dikhaye, yeh undefined hai. Postgres error deta hai, MySQL 5.7.5+ mein `ONLY_FULL_GROUP_BY` mode default on hai jo error deta hai. Purana MySQL aur SQLite random row ki value utha lete hain. Exception: PK pe group kiya ho toh us table ke columns functionally dependent hain, Postgres aur MySQL allow karte hain.
:::

::: card
@q GROUP BY NULL values ko kaise handle karta hai?
@a Saare NULLs ek hi group banate hain (DISTINCT jaisa), bhale `NULL = NULL` UNKNOWN ho. Output mein NULL key wali ek row aati hai. Us group mein `COUNT(*)` rows ginta hai lekin `COUNT(group_col)` 0 deta hai. Nahi chahiye toh `WHERE col IS NOT NULL` se pehle hi hata do.
:::

::: card
@q Duplicate records kaise dhoondhoge?
@a `SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1`. Multiple columns pe duplicate ho toh saare columns GROUP BY mein daalo. Duplicates delete karke ek copy rakhni ho toh `ROW_NUMBER() OVER (PARTITION BY email ORDER BY id)` se rn > 1 wali rows delete karo, ya `MIN(id)` wali subquery use karo.
:::

::: card
@q Kya HAVING bina GROUP BY ke chal sakta hai? Kya HAVING mein SELECT ka alias use kar sakte hain?
@a Haan, bina GROUP BY ke poori table ek group hoti hai, toh result ek row ya zero rows. Alias: MySQL aur SQLite allow karte hain, Postgres nahi (HAVING, SELECT se pehle chalta hai). Portable tareeka hai HAVING mein aggregate dobara likhna: `HAVING COUNT(*) > 3`.
:::

::: card
@q Conditional aggregation kya hai? Example do.
@a Aggregate ke andar condition daal ke ek hi pass mein kai counts nikalna. `SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END)` har group mein delivered orders ginta hai. Pivot reports aur "kitne A, kitne B" type questions isi se bante hain. Variations: `COUNT(CASE WHEN ... THEN 1 END)`, Postgres mein `COUNT(*) FILTER (WHERE ...)`.
:::

::: card
@q "Top 3 departments by headcount" mein ties kaise handle karoge?
@a `ORDER BY COUNT(*) DESC, dept_id LIMIT 3` exactly 3 rows deta hai, ties ko tiebreaker se kaat ke. Agar requirement hai ki tie wale saare aayen, toh `DENSE_RANK() OVER (ORDER BY COUNT(*) DESC)` se rank nikaal ke `rank <= 3` filter karo. Interview mein pehle poochho: ties chahiye ya exactly N?
:::

::: card
@q Database GROUP BY andar se kaise execute karta hai? Kya output sorted aata hai?
@a Do common tareeke: hash aggregate (har key ke liye hash table mein running count/sum) aur sort/stream aggregate (pehle key pe sort, phir lagaataar same keys ko combine). Grouping column pe index ho toh DB sorted order mein padh ke sort bacha sakta hai. Output sorted hone ki koi guarantee nahi; MySQL 8 ne GROUP BY ka implicit sort hata diya. Order chahiye toh ORDER BY likho. Aur WHERE se pehle rows kam karo, taaki hash table chhota rahe.
:::
