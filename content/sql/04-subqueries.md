# Subqueries

Pichhle do chapters mein do kaam adhoore chhode the. Chapter 2 mein: "har department ki highest salary **aur us employee ka naam**" plain GROUP BY se nahi hota. Chapter 3 mein: fan-out ka fix "pehle aggregate karo, phir join karo", jisme FROM ke andar ek poori query baithi thi. Dono ka tool ek hi hai: **subquery**, yaani query ke andar ek aur query.

Subquery syntax mein naya kuch nahi hai, bas brackets ke andar ek normal SELECT. Asli skill yeh samajhna hai ki andar wali query **kya shape lautati hai** (ek number, ek list, ya poori table), aur woh **kitni baar** chalti hai (ek baar, ya outer ki har row ke liye). Yeh do cheezein pakki ho gayi toh baaki chapter apne aap khulta hai: IN vs EXISTS, NOT IN ka NULL trap, correlated subqueries, "Nth highest salary" aur "har ek product khareeda" jaise interview classics.

::: note
Playground abhi bhi **SQLite** hai. Subqueries mein teen jagah SQLite baaki DBs se alag hai: (1) `ANY` / `ALL` operators nahi hain, (2) scalar subquery ek se zyada rows de toh error ki jagah chupchaap pehli row utha leta hai, (3) FROM wali subquery pe alias optional hai. Teeno neeche detail mein hain. CTEs (`WITH`) aur window functions abhi nahi; woh [chapter 7](#/topic/sql-07) aur [chapter 8](#/topic/sql-08) mein aayenge.
:::

## Ek sawaal jo ek query mein nahi hota

"Kaun-kaun company ki average salary se zyada kamaata hai?" Pehli koshish:

```sql
SELECT first_name, salary
FROM employees
WHERE salary > AVG(salary);
-- Error: misuse of aggregate function AVG()
```

[Chapter 1](#/topic/sql-01) ka execution order yaad karo: WHERE row-by-row chalta hai, aur aggregates GROUP BY ke baad bante hain. Ek row check karte waqt DB ke paas "saari rows ka average" hota hi nahi.

Manual tareeka: pehle `SELECT AVG(salary) FROM employees;` chalao, 120357.14 aaya, phir `WHERE salary > 120357.14` likho. Chalta hai, lekin number hardcoded hai. Kal kisi ka increment hua, query chupchaap purani ho gayi.

Subquery yahi do steps ek query mein karti hai. Pehli query ko brackets mein daal ke wahan rakh do jahan number chahiye tha:

```sql
SELECT emp_id, first_name, salary
FROM employees
WHERE salary > (SELECT AVG(salary) FROM employees)
ORDER BY salary DESC;
```

10 rows aati hain, Rajesh (350000) se Karan (130000) tak. Sahil 120000 pe bas thoda sa reh gaya. Andar wali query (**inner query**) pehle ek baar chalti hai, ek number deti hai, aur woh number bahar wali query (**outer query**) mein plug ho jaata hai. Java mein bilkul aisa:

```java nocheck
double avg = employees.stream().mapToInt(Employee::salary).average().orElse(0); // inner query, runs once
List<Employee> rich = employees.stream()
        .filter(e -> e.salary() > avg)                                         // outer query
        .toList();
```

::: tip
Subquery debug karne ka tareeka: **andar se bahar**. Pehle inner query ko select karke akele chalao aur dekho woh kya lauta rahi hai: ek number, ek list, ya table? Inner sahi hai tabhi outer pe jao. Nested subqueries mein bhi yahi: sabse andar wali pehle.
:::

## Subquery kahan-kahan likh sakte ho

| Jagah | Example | Kya karti hai |
|---|---|---|
| WHERE | `WHERE salary > (SELECT AVG(salary) FROM employees)` | rows filter karti hai |
| SELECT | `SELECT salary, (SELECT AVG(salary) FROM employees) AS avg` | har row ke saath ek extra value |
| FROM / JOIN | `FROM (SELECT dept_id, COUNT(*) AS n FROM employees GROUP BY dept_id) AS t` | ek temporary table (derived table) |
| HAVING | `HAVING AVG(salary) > (SELECT AVG(salary) FROM employees)` | groups filter karti hai |

Iske alawa ORDER BY mein bhi chal jaati hai (rare), aur INSERT / UPDATE / DELETE mein bahut common hai ([chapter 11](#/topic/sql-11)). Rule sirf ek: subquery hamesha **brackets** mein.

## Shape decide karti hai ki subquery kahan jaayegi

Is chapter ka sabse important idea. Har SELECT ek table lautata hai, aur us table ki **shape** decide karti hai ki tum use kahan use kar sakte ho:

| Shape | Size | Naam | Kahan chalegi | Example |
|---|---|---|---|---|
| Ek value | 1 row × 1 column | scalar | jahan bhi ek value chalti hai: `=`, `>`, SELECT list, arithmetic | `(SELECT MAX(salary) FROM employees)` |
| Ek list | n rows × 1 column | column subquery | `IN`, `NOT IN`, `ANY`, `ALL` | `(SELECT dept_id FROM departments WHERE location = 'Mumbai')` |
| Poori table | n rows × m columns | table subquery | FROM / JOIN (derived table) | `(SELECT dept_id, COUNT(*) AS n FROM employees GROUP BY dept_id)` |

`EXISTS` in teeno se alag hai: use shape se matlab hi nahi, sirf yeh dekhta hai ki koi row aayi ya nahi.

Subquery likhne se pehle khud se poochho: **"Yahan mujhe ek number chahiye, ek list, ya ek table?"** Phir inner query ko exactly woh shape lautane do. Shape galat hui toh do tarah ki problem hoti hai:

- **Ek column chahiye tha, do diye**: `WHERE salary > (SELECT salary, bonus FROM employees WHERE emp_id = 1)`. SQLite: `row value misused`, MySQL: `Operand should contain 1 column(s)`, Postgres: `subquery must return only one column`. Yeh toh error deta hai, pakadna aasaan.
- **Ek row chahiye thi, kai di**: yeh khatarnaak wala hai, agle section mein.

## Scalar subquery: ek value

### WHERE mein, aur ties ka sach

"Sahil (emp_id 16) ki team mein sabse zyada kaun kamaata hai?"

```sql
SELECT emp_id, first_name, salary
FROM employees
WHERE manager_id = 16
  AND salary = (SELECT MAX(salary) FROM employees WHERE manager_id = 16);
```

| emp_id | first_name | salary |
|---|---|---|
| 17 | Pooja | 75000 |
| 18 | Nikhil | 75000 |

`ORDER BY salary DESC LIMIT 1` likhte toh sirf Pooja aati, aur Nikhil, jo utna hi kamaata hai, bina kisi warning ke gayab. "Sabse zyada kaun" ka honest answer `= (SELECT MAX ...)` deta hai, kyunki woh **value** dhoondhta hai, phir us value wale **saare** log.

Ek aur baat dhyan se dekho: `manager_id = 16` **dono** jagah likha hai. Inner query ek alag, complete query hai; use outer ki WHERE dikhti hi nahi. Andar se filter hataya toh MAX poori company ka (350000) ho jaata, aur Sahil ki team mein koi 350000 nahi kamaata: 0 rows.

### SELECT mein: har row ke saath ek value

Marketing ke har employee ki salary, company average ke saath:

```sql
SELECT first_name,
       salary,
       ROUND((SELECT AVG(salary) FROM employees), 2)          AS company_avg,
       ROUND(salary - (SELECT AVG(salary) FROM employees), 2) AS diff
FROM employees
WHERE dept_id = 4;
```

| first_name | salary | company_avg | diff |
|---|---|---|---|
| Rahul | 115000 | 120357.14 | -5357.14 |
| Aisha | 70000 | 120357.14 | -50357.14 |
| Manish | 65000 | 120357.14 | -55357.14 |

- Har row pe same `company_avg`. Outer ka `WHERE dept_id = 4` inner ko affect nahi karta, isliye yeh **poori company** ka average hai, Marketing ka (83333.33) nahi.
- Inner query outer pe depend nahi karti, toh DB use **ek hi baar** chalata hai aur result reuse karta hai.
- Seedha `SELECT first_name, salary, AVG(salary)` kyun nahi? Chapter 2: bina GROUP BY ke aggregate saari rows ko **ek row** mein daba deta hai. Har row ke saath aggregate chahiye toh subquery, ya chapter 8 ka `AVG(salary) OVER ()`.

### Zero rows → NULL

Scalar subquery ko ek row nahi mili toh woh error nahi deti, **NULL** ban jaati hai:

```sql
SELECT (SELECT MAX(salary) FROM employees WHERE dept_id = 7) AS legal_top,
       (SELECT salary FROM employees WHERE emp_id = 999)      AS ghost,
       (SELECT COUNT(*) FROM employees WHERE dept_id = 7)     AS legal_headcount;
```

| legal_top | ghost | legal_headcount |
|---|---|---|
| NULL | NULL | 0 |

- `legal_top`: `MAX` bina GROUP BY ke hamesha **ek row** deta hai; khaali set pe us row mein NULL.
- `ghost`: inner ne **zero rows** di, aur scalar subquery zero rows ko NULL bana deti hai.
- `legal_headcount`: `COUNT` akela aggregate hai jo khaali set pe 0 deta hai. SUM, AVG, MIN, MAX sab NULL.

Yeh NULL aage bina error ke result kha jaata hai: `WHERE salary > (NULL)` har row ke liye UNKNOWN, toh 0 rows.

### Ek se zyada rows: baaki DB error dete hain, SQLite chup rehta hai

```sql
SELECT first_name
FROM employees
WHERE salary > (SELECT salary FROM employees WHERE dept_id = 1);
```

Inner query Engineering ki 10 salaries lautati hai, aur `>` ko ek value chahiye. MySQL: `ERROR 1242: Subquery returns more than 1 row`. Postgres: `more than one row returned by a subquery used as an expression`. **SQLite koi error nahi deta**: inner ki jo pehli row aayi (yahan Priya ki 220000), wahi use kar leta hai, aur result mein sirf Rajesh aata hai. Answer believable dikhta hai, matlab kuch nahi.

::: warn
Playground mein yeh galti **chhup jaati hai**. Har scalar subquery ke liye khud se poochho: "kya yeh guaranteed ek row degi?" Guarantee ke teen tareeke: (1) bina GROUP BY ka aggregate (`MAX`, `AVG`, `COUNT`), (2) PK ya UNIQUE column pe `=` filter, (3) `ORDER BY ... LIMIT 1`. Agar asal mein list chahiye thi, toh `>` ki jagah `IN` (ya `> ALL`, neeche) socho.
:::

## IN subquery: ek list

```sql
SELECT emp_id, first_name, dept_id
FROM employees
WHERE dept_id IN (SELECT dept_id FROM departments WHERE location = 'Mumbai')
ORDER BY emp_id;
```

Inner query `(3, 4)` lautati hai (Sales, Marketing), toh outer effectively `WHERE dept_id IN (3, 4)` hai: 8 employees. Chapter 1 ka literal list wala IN, bas list ab hardcoded nahi, data se aa rahi hai. Kal Mumbai mein naya department khula toh query khud update.

### IN vs JOIN: duplicates ka farak

"Kaun log kam se kam ek project pe kaam kar rahe hain?" Do tareeke:

```sql
-- JOIN: 21 rows
SELECT e.first_name
FROM employees e
JOIN employee_projects ep ON ep.emp_id = e.emp_id;

-- IN: 19 rows, each employee exactly once
SELECT first_name
FROM employees
WHERE emp_id IN (SELECT emp_id FROM employee_projects);
```

Rohan aur Sneha do-do projects pe hain, toh JOIN mein (har match ek output row) dono do baar aaye. IN sirf yes/no poochta hai: "kya yeh emp_id list mein hai?" Outer ki har row **zyada se zyada ek baar** aati hai. Is pattern ko **semi-join** kehte hain. JOIN + `DISTINCT first_name` bhi 19 deta, lekin woh fan-out ko dhakna hai, aur do alag employees ka naam same hua toh unhe ek kar dega.

**Rule: doosri table ke columns output mein chahiye toh JOIN; sirf "match hai ya nahi" chahiye toh IN / EXISTS.**

## EXISTS: "kam se kam ek row hai?"

"Kaunse departments ka koi project abhi chal raha hai (`end_date IS NULL`)?"

```sql
SELECT d.dept_id, d.dept_name
FROM departments d
WHERE EXISTS (
  SELECT 1
  FROM projects p
  WHERE p.dept_id = d.dept_id      -- link to the current outer row
    AND p.end_date IS NULL          -- a running project
);
```

| dept_id | dept_name |
|---|---|
| 1 | Engineering |
| 2 | Product |
| 5 | HR |
| 6 | Finance |

EXISTS ke teen rules:

1. `EXISTS (subquery)` **TRUE** hai agar subquery ne kam se kam ek row di, warna **FALSE**. Kabhi UNKNOWN nahi hota.
2. Inner ki SELECT list ignore hoti hai. `SELECT 1`, `SELECT *`, `SELECT NULL`, sab same. Convention `SELECT 1` hai.
3. Inner mein `d.dept_id` **outer** query ka column hai, toh har department ke liye inner query us department ki id ke saath chalti hai (yeh **correlated** subquery hai, detail neeche). Pehla match milte hi DB ruk jaata hai.

Java mein EXISTS = `anyMatch`:

```java nocheck
List<Department> active = departments.stream()
        .filter(d -> projects.stream()
                .anyMatch(p -> Objects.equals(p.deptId(), d.deptId()) && p.endDate() == null))
        .toList();
```

### IN vs EXISTS: kab kaunsa?

| | `IN (subquery)` | `EXISTS (subquery)` |
|---|---|---|
| Sawaal | "Yeh value list mein hai?" | "Koi matching row hai?" |
| Inner kya lautaye | ek column | kuch bhi (columns ignore) |
| Correlated? | usually nahi | almost hamesha |
| Multi-column match | `(a, b) IN (SELECT x, y ...)` (SQLite 3.15+, MySQL, Postgres) | WHERE mein jitni chaho conditions |
| Inner mein NULL | positive case mein koi farak nahi | koi farak nahi |
| Outer rows duplicate? | nahi | nahi |

Performance pe purani advice milegi: "badi subquery ho toh EXISTS, chhoti ho toh IN". Yeh MySQL 5.5 zamane ki baat hai, jab `IN (subquery)` har outer row ke liye dobara chalta tha. Aaj Postgres aur MySQL 8 dono IN aur EXISTS ko **same semi-join plan** mein badal dete hain. Positive case mein jo padhne mein saaf lage woh likho. Asli farak **negative** case (NOT IN vs NOT EXISTS) mein hai.

## NOT IN vs NOT EXISTS vs LEFT JOIN: NULL trap, real data pe

`shop` mein `customers.referred_by` batata hai ki kisne kisko refer kiya. Sawaal: "Kaunse customers ne abhi tak **kisi ko refer nahi kiya**?" Sabse seedha likha:

```sql
SELECT customer_id, name
FROM customers
WHERE customer_id NOT IN (SELECT referred_by FROM customers);
-- 0 rows!
```

Zero rows, jabki answer 8 customers hai. Inner list dekho: `(NULL, 1, NULL, 2, NULL, 1, NULL, NULL, 6, NULL, NULL, 7)`. Jinhe kisi ne refer nahi kiya, unka `referred_by` NULL hai, aur woh NULL list mein aa gaye. Ab Chirag (id 3) ke liye:

`3 NOT IN (NULL, 1, 2, ...)` = `3 <> NULL AND 3 <> 1 AND 3 <> 2 AND ...` = `UNKNOWN AND TRUE AND ...` = **UNKNOWN**

WHERE sirf TRUE rakhta hai, toh Chirag gaya. Har customer ke saath yahi: match mila toh FALSE, nahi mila toh UNKNOWN, TRUE kabhi nahi. Yeh wahi [chapter 1 wala trap](#/topic/sql-01) hai jo [chapter 3](#/topic/sql-03) mein departments pe dikha tha. Poori truth table:

| Expression | Result | Row bachegi? |
|---|---|---|
| `3 NOT IN (1, 2)` | TRUE | ✓ |
| `1 NOT IN (1, 2)` | FALSE | ✗ |
| `3 NOT IN (1, 2, NULL)` | UNKNOWN | ✗ |
| `1 NOT IN (1, 2, NULL)` | FALSE | ✗ |
| `NULL NOT IN (1, 2)` | UNKNOWN | ✗ |
| `3 IN (1, 2, NULL)` | UNKNOWN | ✗ (sahi bhi yahi hai, 3 list mein nahi) |
| `1 IN (1, 2, NULL)` | TRUE | ✓ |

Neeche ki do rows batati hain ki **positive IN pe NULL ka koi nuksaan nahi**: "nahi mila" UNKNOWN banta hai, jo WHERE mein FALSE jaisa hi hai. Problem sirf NOT IN mein hai, kyunki wahan "nahi mila" ko TRUE banna tha.

Teen fixes:

```sql
-- Fix 1: remove NULLs from the list
SELECT customer_id, name
FROM customers
WHERE customer_id NOT IN (SELECT referred_by FROM customers WHERE referred_by IS NOT NULL);

-- Fix 2: NOT EXISTS (preferred)
SELECT c.customer_id, c.name
FROM customers c
WHERE NOT EXISTS (
  SELECT 1 FROM customers r WHERE r.referred_by = c.customer_id
);

-- Fix 3: LEFT JOIN anti-join (chapter 3)
SELECT c.customer_id, c.name
FROM customers c
LEFT JOIN customers r ON r.referred_by = c.customer_id
WHERE r.customer_id IS NULL;
```

Teeno 8 customers dete hain: Chirag, Deepika, Esha, Harsh, Isha, Jay, Kiran, Lata. NOT EXISTS kyun safe hai? NULL wali inner rows ke liye `r.referred_by = c.customer_id` UNKNOWN hai, toh woh "match" nahi gini jaati, bas ignore. EXISTS sirf poochta hai "koi row TRUE hui?"

**Outer side ka NULL bhi alag behave karta hai.** "Jinka department Mumbai mein nahi": `dept_id NOT IN (SELECT dept_id FROM departments WHERE location = 'Mumbai')` 18 rows deta hai, kyunki Rajesh aur Farhan ke liye `NULL NOT IN (3, 4)` UNKNOWN hai. Same sawaal NOT EXISTS se 20 rows deta hai: unka koi Mumbai department match nahi hua, toh NOT EXISTS TRUE. Sahi kaunsa, yeh requirement batayegi; point yeh hai ki dono **ek jaise nahi**, chahe list mein koi NULL na ho.

| | `NOT IN (subquery)` | `NOT EXISTS` | `LEFT JOIN ... IS NULL` |
|---|---|---|---|
| Inner list mein NULL | poora result khaali ✗ | safe ✓ | safe ✓ |
| Outer column NULL | row drop | row bachti hai | row bachti hai |
| Optimizer | Postgres ise anti-join nahi bana sakta (NULL rules ki wajah se) | anti-join | anti-join |
| Kab use karo | sirf jab inner column NOT NULL ho | default choice | default choice |

::: interview
"NOT IN aur NOT EXISTS mein kya farak hai?" Teen lines mein: (1) inner mein ek bhi NULL ho toh NOT IN kuch nahi lautata, NOT EXISTS sahi answer deta hai; (2) outer column NULL ho toh NOT IN row gira deta hai, NOT EXISTS rakhta hai; (3) isi NULL logic ki wajah se kuch optimizers NOT IN ko efficient anti-join mein nahi badal paate. Isliye anti-join ke liye NOT EXISTS ya LEFT JOIN + IS NULL.
:::

## ANY aur ALL (MySQL / Postgres)

Kabhi ek value ko poori list ke saath `>` / `<` se compare karna hota hai. MySQL aur Postgres mein iske operators hain:

- `x > ALL (subquery)`: x list ki **har** value se bada, yaani MAX se bada.
- `x > ANY (subquery)`: x list ki **kam se kam ek** value se bada, yaani MIN se bada. (`SOME` = `ANY`.)

"Kaun Sales ke **har** employee se zyada kamaata hai?"

```sql
-- MySQL / PostgreSQL
SELECT first_name, salary
FROM employees
WHERE salary > ALL (SELECT salary FROM employees WHERE dept_id = 3);

-- SQLite (and everywhere else): same idea with MAX
SELECT first_name, salary
FROM employees
WHERE salary > (SELECT MAX(salary) FROM employees WHERE dept_id = 3);
```

Sales ka max Amit ka 180000 hai, toh 4 log: Rajesh, Priya, Neha, Vikram. SQLite mein `ALL` likhoge toh `near "ALL": syntax error`. Rewrite cheat sheet:

| ANY / ALL | Rewrite (har DB mein chalega) |
|---|---|
| `x > ALL (S)` | `x > (SELECT MAX(...) ...)` |
| `x < ALL (S)` | `x < (SELECT MIN(...) ...)` |
| `x > ANY (S)` | `x > (SELECT MIN(...) ...)` |
| `x < ANY (S)` | `x < (SELECT MAX(...) ...)` |
| `x = ANY (S)` | `x IN (S)` |
| `x <> ALL (S)` | `x NOT IN (S)`, same NULL trap ke saath |

::: warn
Rewrite 99% cases mein same hai, do edge cases chhod ke. (1) **S khaali hai**: `x > ALL (khaali)` har row ke liye TRUE hai (jab compare karne ko koi hai hi nahi, toh tum "sabse bade" ho), lekin `MAX` khaali set pe NULL deta hai, toh rewrite 0 rows deta hai. (2) **S mein NULL hai**: `> ALL` kabhi TRUE nahi ho sakta (NULL se comparison UNKNOWN), lekin `MAX` NULL ignore karta hai, toh rewrite normal kaam karta hai. Interview mein yeh ek line bol di toh strong signal hai.
:::

## Correlated subqueries: outer ki har row ke liye dobara

Zyada tar subqueries ab tak **independent** thi: akele chal sakti thi, ek baar chalti thi. EXISTS wale example ki inner query akele chalao toh `no such column: d.dept_id`, kyunki woh outer ka column use karti hai. Aisi subquery **correlated subquery** hai.

Ab chapter 2 ka adhoora sawaal: "Har department ka top earner, naam ke saath."

```sql
SELECT e.emp_id, e.first_name, e.dept_id, e.salary
FROM employees e
WHERE e.salary = (
  SELECT MAX(e2.salary)
  FROM employees e2
  WHERE e2.dept_id = e.dept_id     -- correlation: "same department as the outer row"
)
ORDER BY e.dept_id;
```

| emp_id | first_name | dept_id | salary |
|---|---|---|---|
| 2 | Priya | 1 | 220000 |
| 4 | Neha | 2 | 190000 |
| 3 | Amit | 3 | 180000 |
| 20 | Rahul | 4 | 115000 |
| 23 | Swati | 5 | 105000 |
| 5 | Vikram | 6 | 200000 |

Mental model, ek line mein:

> **Outer query ki har row ke liye inner query dobara chalti hai, us row ki values ke saath.**

Trace karke dekho:

| Outer row (e) | e.dept_id | Inner query ban jaati hai | Inner result | `e.salary = result`? |
|---|---|---|---|---|
| Rajesh, 350000 | NULL | `MAX(salary) WHERE dept_id = NULL` | NULL (koi match nahi) | UNKNOWN ✗ |
| Priya, 220000 | 1 | `MAX(salary) WHERE dept_id = 1` | 220000 | ✓ |
| Amit, 180000 | 3 | `MAX(salary) WHERE dept_id = 3` | 180000 | ✓ |
| Neha, 190000 | 2 | `MAX(salary) WHERE dept_id = 2` | 190000 | ✓ |
| Ananya, 160000 | 1 | `MAX(salary) WHERE dept_id = 1` | 220000 | ✗ |
| Karan, 130000 | 2 | `MAX(salary) WHERE dept_id = 2` | 190000 | ✗ |
| Sahil, 120000 | 3 | `MAX(salary) WHERE dept_id = 3` | 180000 | ✗ |

28 outer rows, toh logically 28 baar inner query. Dept 1 ka MAX baar-baar nikal raha hai. Java mein:

```java nocheck
for (Employee e : employees) {                        // outer query
    Integer max = null;
    for (Employee e2 : employees) {                   // inner query, re-run for every e
        if (e.deptId() != null && e.deptId().equals(e2.deptId())) {
            max = (max == null) ? e2.salary() : Math.max(max, e2.salary());
        }
    }
    if (max != null && e.salary() == max) result.add(e);
}
```

Dept mein tie hota (do log 220000 pe), toh dono aate. Chapter 2 ka SQLite "bare column" jugaad sirf ek naam deta, aur Postgres mein chalta hi nahi.

::: warn
**Aliases zaroori hain.** Same table do baar hai, toh outer ko `e`, inner ko `e2` do. Bina alias ke `WHERE dept_id = dept_id` likha toh DB pehle **nearest** scope (inner table) mein naam dhoondhta hai: yeh `e2.dept_id = e2.dept_id` ban jaata hai, jo har non-NULL row ke liye TRUE hai. Correlation khatam, MAX poori company ka, aur result mein sirf Priya. Koi error nahi.
:::

### Performance: kya yeh slow hai?

Logically haan: n outer rows × har baar inner scan = O(n × m). 28 × 28 kuch nahi, 10 lakh × 10 lakh production gira dega. Practice mein:

- **Correlated EXISTS / IN** ki tension mat lo. Postgres aur MySQL 8 inhe semi-join / anti-join mein badal dete hain.
- **Correlated scalar aggregate** (har row ke liye `MAX` / `AVG`) ko Postgres aksar sach mein har row ke liye chalata hai (EXPLAIN mein `SubPlan`). Correlation column pe index (`employees(dept_id)`) ho toh har run ek chhota index lookup hai. Kuch DBs (SQL Server, Oracle) aise patterns khud rewrite ya cache karte hain, lekin bharosa mat karo: badi tables pe **decorrelate** karo.

### Decorrelation: JOIN + GROUP BY mein badlo

Idea: har department ka MAX baar-baar nikaalne ki jagah **ek baar saare departments ka** nikaalo (GROUP BY), phir join karo:

```sql
SELECT e.emp_id, e.first_name, e.dept_id, e.salary
FROM employees e
JOIN (SELECT dept_id, MAX(salary) AS max_sal
      FROM employees
      GROUP BY dept_id) AS m
  ON  m.dept_id = e.dept_id
  AND e.salary  = m.max_sal
ORDER BY e.dept_id;
```

Same 6 rows. Derived table `m` ek baar chalti hai (6 departments + NULL group = 7 rows); NULL group JOIN mein kisi se match nahi karta, toh Rajesh aur Farhan pehle jaise bahar. Compact variant: `WHERE (dept_id, salary) IN (SELECT dept_id, MAX(salary) FROM employees GROUP BY dept_id)`, jo SQLite, MySQL, Postgres teeno mein chalta hai.

| Correlated pattern | Decorrelated version |
|---|---|
| `x = (SELECT MAX(..) ... WHERE i.k = o.k)` | `JOIN (... GROUP BY k) m ON m.k = o.k AND x = m.max` |
| `x > (SELECT AVG(..) ... WHERE i.k = o.k)` | `JOIN (... GROUP BY k) m ON m.k = o.k WHERE x > m.avg` |
| SELECT mein `(SELECT COUNT(*) ... WHERE i.k = o.k)` | `LEFT JOIN (... GROUP BY k) m` + `COALESCE(m.cnt, 0)` |
| `EXISTS (... WHERE i.k = o.k)` | waise hi chhod do, DB khud semi-join banata hai |

### SELECT mein correlated subquery: COUNT ka bonus

```sql
SELECT d.dept_name,
       (SELECT COUNT(*)     FROM employees e WHERE e.dept_id = d.dept_id) AS headcount,
       (SELECT MAX(e.salary) FROM employees e WHERE e.dept_id = d.dept_id) AS top_salary
FROM departments d;
```

Legal ke liye `headcount = 0`, `top_salary = NULL`. Chapter 3 ka "LEFT JOIN ke baad `COUNT(*)` 1" wala trap yahan hota hi nahi. Kami: har subquery har row ke liye alag run hai, toh 5 aise columns chahiye toh `LEFT JOIN` + `GROUP BY` behtar.

## Derived tables: FROM mein subquery

FROM ke andar subquery ek temporary, naam wali table hai jo sirf is query ke liye bani. Isse **derived table** (ya inline view) kehte hain. Teen kaam isi se hote hain.

**1. Aggregate ka aggregate.** "Average order value (AOV) kitni hai?" `AVG(SUM(...))` likhoge toh `misuse of aggregate function SUM()`: aggregates nest nahi hote. Pehle har order ka total banao, phir un totals ka average:

```sql
SELECT COUNT(*)                   AS orders,
       ROUND(AVG(order_total), 2) AS avg_order_value
FROM (
  SELECT o.order_id,
         SUM(oi.quantity * oi.unit_price) AS order_total
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  WHERE o.status <> 'cancelled'
  GROUP BY o.order_id
) AS t;
```

| orders | avg_order_value |
|---|---|
| 27 | 24999.63 |

Seedha `AVG(oi.quantity * oi.unit_price)` 15340.68 deta hai: average **line item** (44 lines), average **order** nahi. Grain thinking: inner ka grain "ek order", outer ka "poora summary".

**2. Pehle aggregate, phir join.** Chapter 3 ka fan-out fix yahi tha: many side ko pehle "har key ki ek row" mein collapse karo, phir join.

**3. SELECT ka alias WHERE mein.** Standard SQL mein WHERE alias nahi dekh sakta (chapter 1). Derived table mein alias banao, outer WHERE mein woh normal column hai:

```sql
SELECT *
FROM (SELECT first_name, salary + COALESCE(bonus, 0) AS total_comp
      FROM employees) AS t
WHERE total_comp > 200000;
```

Rajesh, Priya, Amit, Neha. Derived table ke rules:

- **Alias do.** MySQL: `ERROR 1248: Every derived table must have its own alias`. Postgres 15 tak bhi error (16 se optional), SQLite mein optional. Interview mein hamesha `AS t`.
- **Computed columns ko naam do** (`SUM(...) AS order_total`), warna outer query unhe refer kaise karegi?
- Derived table outer ke columns nahi dekh sakti (correlated nahi ho sakti). Uske liye `LATERAL` hai (Postgres, MySQL 8.0.14+), jo advanced hai.

## HAVING mein subquery

HAVING mein bhi scalar subquery wahi kaam karti hai jo WHERE mein, bas groups pe. "Kaunse departments ka headcount, average department headcount se zyada hai?"

```sql
SELECT d.dept_name, COUNT(*) AS headcount
FROM employees e
JOIN departments d ON d.dept_id = e.dept_id
GROUP BY d.dept_id, d.dept_name
HAVING COUNT(*) > (
  SELECT AVG(n)
  FROM (SELECT COUNT(*) AS n
        FROM employees
        WHERE dept_id IS NOT NULL
        GROUP BY dept_id) AS sizes
);
```

| dept_name | headcount |
|---|---|
| Engineering | 10 |
| Sales | 5 |

Average headcount 26 / 6 = 4.33. Andar se bahar padho: `sizes` har department ki ginti (derived table), uske upar `AVG` (scalar), woh number HAVING mein. Teen levels ki nesting chalti hai, lekin padhne mein mehnat lagti hai; yahi CTEs solve karte hain (neeche preview). `WHERE dept_id IS NOT NULL` isliye ki NULL bhi ek group banata hai (chapter 2), aur CEO-contractor ka "NULL department" average mein nahi ginna.

## Nth highest salary: teen patterns

Interviews ka sabse common subquery sawaal. Teen tareeke, teeno ke trade-offs ke saath.

### 1. MAX with `<`

```sql
SELECT MAX(salary) AS second_highest
FROM employees
WHERE salary < (SELECT MAX(salary) FROM employees);
```

220000. Top value hatao, jo bacha uska top. Ties apne aap handle ho jaate hain, lekin third highest ke liye ek aur level nest karna padega: N ke liye scale nahi karta.

### 2. DISTINCT + LIMIT / OFFSET

```sql
SELECT (
  SELECT DISTINCT salary
  FROM employees
  ORDER BY salary DESC
  LIMIT 1 OFFSET 1          -- OFFSET = N - 1
) AS second_highest;
```

Do cheezein dhyan se:

- **DISTINCT zaroori hai.** Sahil ki team: 75000, 75000, 50000. Bina DISTINCT ke `OFFSET 1` doosri **row** deta hai (phir se 75000), jabki second highest **salary** 50000 hai.
- **Bahar wala `SELECT ( ... )` wrapper** isliye ki second salary na ho toh inner zero rows deti hai, aur scalar subquery use NULL bana deti hai: "ek row, NULL", jo LeetCode jaise judges expect karte hain. Wrapper ke bina result khaali.

MySQL mein `LIMIT` ke andar expression (`OFFSET N - 1`) nahi chalta; pehle `SET N = N - 1;` karte hain.

### 3. Correlated: "mujhse upar exactly N-1 distinct salaries"

```sql
SELECT MAX(e1.salary) AS third_highest
FROM employees e1
WHERE 2 = (                                   -- N - 1, for N = 3
  SELECT COUNT(DISTINCT e2.salary)
  FROM employees e2
  WHERE e2.salary > e1.salary
);
```

200000 (Vikram). Third highest ki pehchaan: usse upar exactly 2 alag salaries hain. Har outer row ke liye inner ginti hai "mujhse zyada kitni distinct salaries". N generic hai, LIMIT nahi chahiye, lekin O(n²). Bahar `MAX()` isliye ki kai log same salary pe hon toh ek value aaye, aur N bahut bada ho toh NULL.

### Missing ho toh NULL

HR mein Swati ki team (`manager_id = 23`) mein sirf Varun hai:

```sql
SELECT MAX(salary) AS second_highest
FROM employees
WHERE manager_id = 23
  AND salary < (SELECT MAX(salary) FROM employees WHERE manager_id = 23);
```

Result: ek row, `second_highest = NULL`. Team ka MAX Varun ki 55000 hai, `salary < 55000` wala koi nahi, aur MAX khaali set pe NULL deta hai.

| Pattern | Kisi bhi N ke liye? | Missing pe | Ties / duplicates |
|---|---|---|---|
| MAX with `<` | ✗ (har level ek nesting) | NULL row ✓ | ✓ apne aap |
| DISTINCT + LIMIT/OFFSET, wrapper mein | ✓ | NULL row ✓ | DISTINCT bhoole toh ✗ |
| Correlated COUNT(DISTINCT), MAX mein | ✓ | NULL row ✓ | ✓, lekin O(n²) |
| `DENSE_RANK()` ([chapter 8](#/topic/sql-08)) | ✓ | wrapper chahiye | ✓ |

## Relational division: "har ek" wale sawaal

"Kaunse students ne Mathematics ke **saare** courses liye?" (`school`: courses 104 aur 105.) SQL ke filters "kam se kam ek" (EXISTS, IN, JOIN) aaram se bolte hain; "**har ek**" ke liye trick chahiye. Is shape ko **relational division** kehte hain: "customers who bought every product in X", "students who took all courses of Z".

### Tareeka 1: double NOT EXISTS

Sawaal ko ulta bolo: "Student ne har Math course liya" = "**aisa koi Math course nahi hai jo usne na liya ho**."

```sql
SELECT s.student_id, s.name
FROM students s
WHERE NOT EXISTS (                       -- there is no ...
  SELECT 1
  FROM courses c
  WHERE c.department = 'Mathematics'     -- ... Math course ...
    AND NOT EXISTS (                     -- ... that this student has NOT taken
      SELECT 1
      FROM enrollments e
      WHERE e.student_id = s.student_id
        AND e.course_id  = c.course_id
    )
);
```

| student_id | name |
|---|---|
| 7 | Gauri Kulkarni |
| 12 | Lakshay Bhatt |

Aditi ne 104 liya, 105 nahi: 105 ke liye andar wala NOT EXISTS TRUE, beech wali query ek row lautati hai, bahar wala NOT EXISTS FALSE, Aditi bahar. Gauri ne dono liye: beech wali query khaali, Gauri andar.

### Tareeka 2: GROUP BY + HAVING COUNT(DISTINCT)

"Student ke **alag** Math courses ki ginti = kul Math courses ki ginti."

```sql
SELECT s.student_id, s.name
FROM students s
JOIN enrollments e ON e.student_id = s.student_id
WHERE e.course_id IN (SELECT course_id FROM courses WHERE department = 'Mathematics')
GROUP BY s.student_id, s.name
HAVING COUNT(DISTINCT e.course_id) =
       (SELECT COUNT(*) FROM courses WHERE department = 'Mathematics');
```

Same 2 students. Teen common galtiyan:

1. **WHERE mein divisor ka filter bhoolna**: phir koi bhi 2 courses wala student pass.
2. **`COUNT(DISTINCT)` ki jagah `COUNT(*)`**: yahan `enrollments` ka PK repeat rokta hai, lekin shop mein same product do orders mein khareeda toh woh do baar gina jaayega.
3. **Number hardcode karna** (`= 2`): kal teesra Math course aaya, query galat. Divisor ki ginti bhi subquery se.

::: warn
**Khaali divisor pe dono tareeke alag answer dete hain.** `department = 'Biology'` (aisa koi course nahi) pe double NOT EXISTS **saare 15** students deta hai (vacuous truth: "aisa koi Biology course nahi jo unhone na liya ho"), COUNT wala **0**. Sahi kaunsa, business decide karega; interview mein yeh edge case khud bolo.
:::

Interview mein tareeka 2 likho (aasaan, ek GROUP BY), aur tareeka 1 ka naam lo.

## CTE ka chhota preview

HAVING wali teen-level query yaad hai? [Chapter 7](#/topic/sql-07) ke CTEs (`WITH`) se woh aise dikhti hai:

```sql
WITH dept_sizes AS (
  SELECT dept_id, COUNT(*) AS n
  FROM employees
  WHERE dept_id IS NOT NULL
  GROUP BY dept_id
)
SELECT d.dept_name, s.n AS headcount
FROM dept_sizes s
JOIN departments d ON d.dept_id = s.dept_id
WHERE s.n > (SELECT AVG(n) FROM dept_sizes);
```

Same result, lekin upar se neeche padhi jaati hai aur `dept_sizes` do baar use hua bina copy-paste ke. CTE bas ek **naam wali subquery** hai. Is chapter ke exercises subqueries se karo.

## Subquery vs JOIN vs CTE: kab kya

| Situation | Best choice | Kyun |
|---|---|---|
| Ek aggregate se compare (avg, max) | scalar subquery | simple, ek baar chalti hai |
| "Kam se kam ek match ho", columns nahi chahiye | `EXISTS` / `IN` | duplicates nahi (semi-join) |
| "Koi match na ho" | `NOT EXISTS` / `LEFT JOIN ... IS NULL` | NULL safe; nullable column pe NOT IN kabhi nahi |
| Doosri table ke columns output mein chahiye | `JOIN` | WHERE wali subquery columns nahi laati |
| Apne group ki value se compare (dept avg) | correlated subquery (chhota data) ya derived table JOIN (bada data) | correlated padhne mein aasaan, JOIN scale karta hai |
| Aggregate ka aggregate, ya join se pehle aggregate | derived table | grain control |
| Same subquery 2+ baar, ya 3+ levels nesting | CTE (chapter 7) | readability |
| "Har ek" (for all) | `GROUP BY ... HAVING COUNT(DISTINCT)` ya double `NOT EXISTS` | relational division |

## Interview angle

**1. Second highest salary, NULL ke saath.** Pattern 1 ya wrapper wala pattern 2, aur khud bolo: "sirf ek distinct salary ho toh yeh NULL lautayega, khaali result nahi."

**2. Duplicates.** Chapter 2 ke `GROUP BY ... HAVING COUNT(*) > 1` se duplicate **values** mili thi. Unki **poori rows** chahiye toh woh query IN ke andar:

```sql
SELECT emp_id, first_name, salary
FROM employees
WHERE salary IN (SELECT salary FROM employees GROUP BY salary HAVING COUNT(*) > 1)
ORDER BY salary DESC, emp_id;
```

8 rows: Rohan/Sneha, Arjun/Kavya, Pooja/Nikhil, Diya/Gaurav. Follow-up: "duplicates delete karo, sabse chhoti id rakh ke". Socho ek `users(id, email)` table hai:

```sql
DELETE FROM users
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY email);
```

NOT IN yahan safe hai: `MIN(id)` PK se aata hai, kabhi NULL nahi. Postgres aur SQLite mein chalta hai; MySQL `ERROR 1093: You can't specify target table 'users' for update in FROM clause` deta hai. Workaround: derived table mein lapeto, `WHERE id NOT IN (SELECT id FROM (SELECT MIN(id) AS id FROM users GROUP BY email) AS keep_ids)`; MySQL use pehle materialize kar leta hai. DELETE details [chapter 11](#/topic/sql-11) mein.

**3. Latest record per group.** "Har employee ki current salary, `salary_history` se" = har `emp_id` ki latest `effective_from` wali row:

```sql
SELECT sh.emp_id, sh.salary, sh.effective_from
FROM salary_history sh
WHERE sh.effective_from = (
  SELECT MAX(sh2.effective_from)
  FROM salary_history sh2
  WHERE sh2.emp_id = sh.emp_id
)
ORDER BY sh.emp_id;
```

8 employees, har ek ki ek row: "top earner per department" wala pattern, bas MAX date pe. Same date pe do rows hon toh dono aayengi; exactly ek chahiye toh [chapter 8](#/topic/sql-08) ka `ROW_NUMBER()`. Badi table pe decorrelated (derived table JOIN) version likho.

::: interview
Subquery likhne se pehle zor se bolo: "inner query **kya shape** lautayegi (ek value, list ya table), aur **kitni baar** chalegi (ek baar ya har row ke liye)?" Pehla sawaal shape errors aur SQLite ka chupchaap pehli-row wala bug pakadta hai, doosra performance discussion khud shuru kar deta hai.
:::

Exercises ke baad [LeetCode SQL 50](#/topic/sql-lc50) ka "Subqueries" group shuru kar sakte ho.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
**Playground = SQLite. Interviews = usually MySQL ya PostgreSQL.** Subqueries mein yeh differences yaad rakho:

| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| Scalar subquery 1 se zyada rows de | chupchaap pehli row | error 1242 | error |
| `ANY` / `ALL` / `SOME` | ✗ (MAX/MIN rewrite) | ✓ | ✓ |
| Derived table bina alias | chalta hai | error 1248 | 15 tak error, 16 se chalta hai |
| `IN (SELECT ... LIMIT n)` | ✓ | ✗ (error 1235; derived table mein lapeto) | ✓ |
| Row values `(a, b) IN (SELECT x, y ...)` | ✓ (3.15+) | ✓ | ✓ |
| DELETE/UPDATE mein same table ki subquery | ✓ | error 1093 (derived table workaround) | ✓ |
| `LATERAL` | ✗ | ✓ (8.0.14+) | ✓ |

NOT IN ka NULL trap, correlated subquery ka logic aur EXISTS ka TRUE/FALSE behaviour SQL standard hai: har DB mein same.
:::

## Quick recap

- Subquery = brackets mein ek poori SELECT. WHERE, SELECT, FROM / JOIN aur HAVING mein aa sakti hai. Debug andar se bahar.
- Shape decide karti hai jagah: scalar (1×1) comparison aur SELECT mein, column (n×1) IN / ANY / ALL ke saath, table (n×m) FROM mein. EXISTS shape nahi dekhta.
- Scalar subquery zero rows pe NULL deti hai. Zyada rows pe MySQL / Postgres error, SQLite chupchaap pehli row.
- Outer ki WHERE inner ko nahi dikhti: filter chahiye toh dono jagah likho.
- `IN` / `EXISTS` = semi-join: outer row ek hi baar aati hai, JOIN jaisa fan-out nahi.
- `NOT IN` + inner mein ek NULL = khaali result. Anti-join ke liye `NOT EXISTS` ya `LEFT JOIN ... IS NULL`.
- `> ALL` = `> MAX`, `> ANY` = `> MIN` (SQLite mein sirf rewrite). Khaali set aur NULL pe edge cases.
- Correlated subquery outer ki har row ke liye dobara chalti hai. Badi tables pe JOIN + GROUP BY derived table mein decorrelate karo. Same table ho toh aliases zaroori.
- Derived table: aggregate ka aggregate, join se pehle aggregate, alias ko WHERE mein use karna. Hamesha alias do.
- Nth highest: MAX with `<`, DISTINCT + LIMIT/OFFSET (wrapper ke saath NULL), ya correlated COUNT(DISTINCT). Window functions chapter 8 mein.
- Relational division: double NOT EXISTS ya `HAVING COUNT(DISTINCT) = (SELECT COUNT ...)`.

Ab neeche ke 14 exercises: 1–5 `company`, 6–7 `shop`, 8–9 phir `company`, 10 `shop`, 11–12 `company`, 13 `school`, aur aakhri `shop` pe. Har baar likhne se pehle bolo: inner query kya shape lautayegi, aur kitni baar chalegi?

::: sql sql-04-01
@schema company
@prompt
Kaun-kaun company ki **average salary** se zyada kamaata hai? Average saare 28 employees pe hai.

Number hardcode mat karo (pehle `AVG` chala ke `120357.14` copy-paste karna mana hai). Salary badli toh query khud sahi rehni chahiye.

Columns, isi order mein: `emp_id`, `first_name`, `salary`.

Sort: `salary` descending, tie ho toh `emp_id` ascending.
@hint
WHERE mein `salary > (SELECT AVG(salary) FROM employees)`. Inner query pehle akele chala ke dekho kya deti hai.
@solution
SELECT emp_id, first_name, salary
FROM employees
WHERE salary > (SELECT AVG(salary) FROM employees)
ORDER BY salary DESC, emp_id ASC;
:::

::: sql sql-04-02
@schema company
@prompt
Product department (`dept_id = 2`) ke har employee ki salary ke saath **poori company** ki average salary dikhao, aur dono ka farak bhi.

Columns, isi order mein:

1. `emp_id`
2. `first_name`
3. `salary`
4. `company_avg`: saare 28 employees ka average, `ROUND(..., 2)`
5. `diff_from_avg`: `salary` minus company average, `ROUND(..., 2)` (average se kam ho toh negative)

Sort: `emp_id` ascending.

Dhyan do: `company_avg` Product ka average nahi hai. Kya outer query ka `WHERE` inner query ko affect karta hai?
@hint
SELECT list mein scalar subquery: `(SELECT AVG(salary) FROM employees)`. Farak ke liye `salary - (same subquery)`.
@solution
SELECT emp_id,
       first_name,
       salary,
       ROUND((SELECT AVG(salary) FROM employees), 2)          AS company_avg,
       ROUND(salary - (SELECT AVG(salary) FROM employees), 2) AS diff_from_avg
FROM employees
WHERE dept_id = 2
ORDER BY emp_id;
:::

::: sql sql-04-03
@schema company
@prompt
Un employees mein jinhone **2019 ya uske baad** join kiya (`hire_date >= '2019-01-01'`), sabse zyada salary kiski hai? Agar ek se zyada log us top salary pe hain, toh **sab** dikhao.

Columns, isi order mein: `emp_id`, `first_name`, `job_title`, `salary`.

Sort: `emp_id` ascending.

Pehle `ORDER BY salary DESC LIMIT 1` try karo: kaun chhoot gaya? Phir socho, `hire_date` wala filter kahan-kahan chahiye.
@hint
`salary = (SELECT MAX(salary) FROM employees WHERE ...)`. Inner query ko outer ki WHERE nahi dikhti, toh hire date ka filter **dono** jagah lagega.
@solution
SELECT emp_id, first_name, job_title, salary
FROM employees
WHERE hire_date >= '2019-01-01'
  AND salary = (SELECT MAX(salary)
                FROM employees
                WHERE hire_date >= '2019-01-01')
ORDER BY emp_id;
:::

::: sql sql-04-04
@schema company
@prompt
Ananya (emp_id 6) ki team, yaani woh employees jinka `manager_id = 6` hai: unme **second highest distinct salary** kitni hai?

Output: ek hi column `second_highest_salary`, aur exactly **ek row**.

Pehle `ORDER BY salary DESC LIMIT 1 OFFSET 1` bina DISTINCT ke chala ke dekho. Jo aaya, kya woh sach mein "second highest" hai?
@hint
"Top value hatao, bache hue ka MAX": `MAX(salary)` jahan `salary < (team ka MAX)`. Team wala filter dono jagah. LIMIT/OFFSET wala raasta lo toh DISTINCT mat bhoolna.
@solution
SELECT MAX(salary) AS second_highest_salary
FROM employees
WHERE manager_id = 6
  AND salary < (SELECT MAX(salary) FROM employees WHERE manager_id = 6);
:::

::: sql sql-04-05
@schema company
@prompt
Facilities team ko un employees ki list chahiye jinka **department Bengaluru mein based** hai (`departments.location = 'Bengaluru'`). Employee khud kis city mein baithta hai (`employees.city`), usse farak nahi padta.

Is baar JOIN mat karo: `IN` + subquery se likho.

Columns, isi order mein: `emp_id`, `first_name`, `city`.

Sort: `emp_id` ascending.

Rajesh aur Farhan Bengaluru mein baithte hain. Woh list mein aane chahiye ya nahi?
@hint
Inner query: `SELECT dept_id FROM departments WHERE location = 'Bengaluru'`. Outer: `WHERE dept_id IN (...)`.
@solution
SELECT emp_id, first_name, city
FROM employees
WHERE dept_id IN (SELECT dept_id
                  FROM departments
                  WHERE location = 'Bengaluru')
ORDER BY emp_id;
:::

::: sql sql-04-06
@schema shop
@prompt
Ab `shop` database. UPI cashback campaign ke liye un customers ki list chahiye jinka **kam se kam ek order** aisa hai jo `delivered` hai **aur** `UPI` se pay hua tha. Dono conditions **same order** pe honi chahiye. Har customer list mein **ek hi baar**.

`EXISTS` se likho.

Columns: `customer_id`, `name`. Sort: `customer_id` ascending.

Baad mein `customers JOIN orders` se likh ke dekho: kitni rows aayi, aur kyun?
@hint
`WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id AND ...)`. Status aur payment, dono conditions inner query mein.
@solution
SELECT c.customer_id, c.name
FROM customers c
WHERE EXISTS (
  SELECT 1
  FROM orders o
  WHERE o.customer_id    = c.customer_id
    AND o.status         = 'delivered'
    AND o.payment_method = 'UPI'
)
ORDER BY c.customer_id;
:::

::: sql sql-04-07
@schema shop
@prompt
Catalog team un products pe kaam karna chahti hai jinka **ek bhi review nahi** aaya.

`NOT EXISTS` se likho.

Columns: `product_id`, `product_name`. Sort: `product_id` ascending.
@hint
`products p` outer mein. `WHERE NOT EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.product_id)`.
@solution
SELECT p.product_id, p.product_name
FROM products p
WHERE NOT EXISTS (
  SELECT 1
  FROM reviews r
  WHERE r.product_id = p.product_id
)
ORDER BY p.product_id;
:::

::: sql sql-04-08
@schema company
@prompt
Wapas `company`. HR ko **individual contributors** ki list chahiye: woh employees jo **kisi ke manager nahi** hain, yaani koi bhi employee unhe report nahi karta.

Pehle yeh likh ke chalao:

`SELECT emp_id, first_name, job_title FROM employees WHERE emp_id NOT IN (SELECT manager_id FROM employees);`

Kitni rows aayi? Inner list mein kya hai jo sab kuch kha gaya? Ab sahi query likho.

Columns, isi order mein: `emp_id`, `first_name`, `job_title`.

Sort: `emp_id` ascending.
@hint
CEO ka `manager_id` NULL hai, aur woh list mein chala gaya. `NOT EXISTS (SELECT 1 FROM employees r WHERE r.manager_id = e.emp_id)` NULL se nahi darta.
@solution
SELECT e.emp_id, e.first_name, e.job_title
FROM employees e
WHERE NOT EXISTS (
  SELECT 1
  FROM employees r
  WHERE r.manager_id = e.emp_id
)
ORDER BY e.emp_id;
:::

::: sql sql-04-09
@schema company
@prompt
Woh employees jo **apne department** ki average salary se zyada kamaate hain (company average se nahi). Jinka `dept_id` NULL hai, woh kisi department mein nahi hain, toh result mein nahi aayenge.

Columns, isi order mein:

1. `emp_id`
2. `first_name`
3. `dept_id`
4. `salary`
5. `dept_avg`: us employee ke department ki average salary, `ROUND(..., 2)`

Sort: `dept_id` ascending, phir `salary` descending, phir `emp_id` ascending.

Exercise 1 se compare karo: Karan wahan tha, yahan nahi. Sahil wahan nahi tha, yahan hai. Kyun?
@hint
Correlated subquery: `e.salary > (SELECT AVG(e2.salary) FROM employees e2 WHERE e2.dept_id = e.dept_id)`. Outer aur inner ke alag aliases. `dept_avg` ke liye wahi subquery SELECT mein (ya ek derived table JOIN karo).
@solution
SELECT e.emp_id,
       e.first_name,
       e.dept_id,
       e.salary,
       ROUND((SELECT AVG(e2.salary)
              FROM employees e2
              WHERE e2.dept_id = e.dept_id), 2) AS dept_avg
FROM employees e
WHERE e.salary > (SELECT AVG(e2.salary)
                  FROM employees e2
                  WHERE e2.dept_id = e.dept_id)
ORDER BY e.dept_id ASC, e.salary DESC, e.emp_id ASC;
:::

::: sql sql-04-10
@schema shop
@prompt
Customer support dashboard ke liye har customer ka **sabse latest order** chahiye. **Cancelled orders ko ignore karo**: cancelled order kabhi "latest" nahi maana jaayega.

Jinhone kabhi (non-cancelled) order nahi kiya, woh result mein nahi aayenge.

Columns, isi order mein: `customer_id`, `name`, `order_id`, `order_date`, `status`.

Sort: `customer_id` ascending.

Check: Bhavna (customer 2) ka sabse naya order cancelled hai, toh uski row mein usse pehle wala order aana chahiye.
@hint
Correlated subquery: `o.order_date = (SELECT MAX(o2.order_date) FROM orders o2 WHERE o2.customer_id = o.customer_id AND ...)`. Cancelled wala filter inner query mein bhi chahiye, outer mein bhi.
@solution
SELECT c.customer_id, c.name, o.order_id, o.order_date, o.status
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status <> 'cancelled'
  AND o.order_date = (
    SELECT MAX(o2.order_date)
    FROM orders o2
    WHERE o2.customer_id = o.customer_id
      AND o2.status <> 'cancelled'
  )
ORDER BY c.customer_id;
:::

::: sql sql-04-11
@schema company
@prompt
Kaunse departments ki **average salary** poori company ki average salary se zyada hai?

Company average = **saare 28 employees** ka average, CEO aur contractor (jinka `dept_id` NULL hai) bhi shaamil.

Columns, isi order mein:

1. `dept_name`
2. `headcount`: department mein kitne employees
3. `avg_salary`: department ki average salary, `ROUND(..., 2)`

Sort: `avg_salary` descending, tie ho toh `dept_name` ascending.

Agar tumhe Finance bhi dikh raha hai, toh check karo company average kin rows pe nikla.
@hint
`employees JOIN departments`, `GROUP BY d.dept_id, d.dept_name`, phir `HAVING AVG(e.salary) > (SELECT AVG(salary) FROM employees)`. Inner query mein JOIN mat karo, warna NULL dept wale log average se bahar ho jaayenge.
@solution
SELECT d.dept_name,
       COUNT(*)                 AS headcount,
       ROUND(AVG(e.salary), 2)  AS avg_salary
FROM employees e
JOIN departments d ON d.dept_id = e.dept_id
GROUP BY d.dept_id, d.dept_name
HAVING AVG(e.salary) > (SELECT AVG(salary) FROM employees)
ORDER BY avg_salary DESC, d.dept_name ASC;
:::

::: sql sql-04-12
@schema company
@prompt
Finance team ko department payroll ka summary chahiye. Do steps:

1. Har department ka **total payroll** (`SUM(salary)`). Sirf woh employees gino jinka `dept_id` NULL **nahi** hai. Jis department mein koi employee nahi (Legal), woh is list mein nahi aayega.
2. Un totals ke upar summary.

Output: exactly **ek row**, columns isi order mein:

1. `departments`: kitne departments ke totals bane
2. `avg_payroll`: totals ka average, `ROUND(..., 2)`
3. `max_payroll`: sabse bada total
4. `min_payroll`: sabse chhota total

Agar `departments` 7 aa raha hai, toh chapter 2 ka "NULL bhi ek group banata hai" yaad karo.
@hint
Step 1 ko FROM ke andar derived table banao: `FROM (SELECT dept_id, SUM(salary) AS payroll FROM employees WHERE ... GROUP BY dept_id) AS t`. Outer query `t.payroll` pe COUNT, AVG, MAX, MIN.
@solution
SELECT COUNT(*)                AS departments,
       ROUND(AVG(payroll), 2)  AS avg_payroll,
       MAX(payroll)            AS max_payroll,
       MIN(payroll)            AS min_payroll
FROM (
  SELECT dept_id, SUM(salary) AS payroll
  FROM employees
  WHERE dept_id IS NOT NULL
  GROUP BY dept_id
) AS t;
:::

::: sql sql-04-13
@schema school
@prompt
Ab `school` database. Har woh enrollment dikhao jisme student ka `score` **usi course** ke average score se zyada hai.

Course average sirf graded enrollments pe hai (`AVG` NULL scores khud skip karta hai). Jinka score NULL hai, woh result mein nahi aayenge.

Columns, isi order mein:

1. `student_name`: `students.name`
2. `course_title`: `courses.title`
3. `score`
4. `course_avg`: us course ka average score, `ROUND(..., 2)`

Sort: `course_title` ascending, phir `score` descending, phir `student_name` ascending.
@hint
`enrollments e` ko `students` aur `courses` se JOIN karo. Filter: `e.score > (SELECT AVG(e2.score) FROM enrollments e2 WHERE e2.course_id = e.course_id)`. Wahi subquery SELECT mein `course_avg` ke liye.
@solution
SELECT s.name  AS student_name,
       c.title AS course_title,
       e.score,
       ROUND((SELECT AVG(e2.score)
              FROM enrollments e2
              WHERE e2.course_id = e.course_id), 2) AS course_avg
FROM enrollments e
JOIN students s ON s.student_id = e.student_id
JOIN courses c  ON c.course_id  = e.course_id
WHERE e.score > (SELECT AVG(e2.score)
                 FROM enrollments e2
                 WHERE e2.course_id = e.course_id)
ORDER BY course_title ASC, e.score DESC, student_name ASC;
:::

::: sql sql-04-14
@schema shop
@prompt
Marketing ek **"budget Electronics" bundle** launch kar rahi hai. Bundle mein Electronics family ke **woh saare products** hain jinki `price` 2000 se kam hai **aur** jo abhi stock mein hain (`stock > 0`).

Electronics family = woh categories jinka `category_id = 1` (Electronics khud) **ya** `parent_id = 1` (uski sub-categories: Mobiles, Laptops, Accessories).

Un customers ko dhoondho jinhone is bundle ka **har ek product** pehle hi khareed liya hai, taaki unhe bundle ka offer na bheja jaaye. Khareeda matlab: product kisi bhi **non-cancelled** order mein aaya ho. Alag-alag orders mein khareeda ho toh bhi chalega.

Bundle ke products ya unki ginti **hardcode mat karo**; dono subquery se aane chahiye, taaki kal price ya stock badle toh query sahi rahe.

Columns: `customer_id`, `name`. Sort: `customer_id` ascending.
@hint
Relational division. Tareeka 1: `HAVING COUNT(DISTINCT oi.product_id) = (SELECT COUNT(*) FROM products WHERE <bundle condition>)`, aur WHERE mein sirf bundle ke products rakho. `COUNT(*)` nahi: ek customer ne same product do orders mein liya hai. Tareeka 2: double `NOT EXISTS` ("aisa koi bundle product nahi jo usne na khareeda ho").
@solution
SELECT c.customer_id, c.name
FROM customers c
JOIN orders o       ON o.customer_id = c.customer_id
JOIN order_items oi ON oi.order_id   = o.order_id
WHERE o.status <> 'cancelled'
  AND oi.product_id IN (
    SELECT product_id
    FROM products
    WHERE price < 2000
      AND stock > 0
      AND category_id IN (SELECT category_id
                          FROM categories
                          WHERE category_id = 1 OR parent_id = 1)
  )
GROUP BY c.customer_id, c.name
HAVING COUNT(DISTINCT oi.product_id) = (
  SELECT COUNT(*)
  FROM products
  WHERE price < 2000
    AND stock > 0
    AND category_id IN (SELECT category_id
                        FROM categories
                        WHERE category_id = 1 OR parent_id = 1)
)
ORDER BY c.customer_id;
:::

::: quiz
@q `SELECT (SELECT salary FROM employees WHERE emp_id = 999) AS s;` chalaya, aur `emp_id = 999` exist nahi karta. Result kya hoga?
@options
- Error: subquery returned no rows
- Zero rows
- Ek row, `s` = NULL
- Ek row, `s` = 0
@answer 3
@explain Scalar subquery ko koi row nahi mili toh woh NULL ban jaati hai, error nahi. Bahar ki SELECT ke paas FROM nahi hai, toh woh hamesha ek row deti hai. Isi wajah se "second highest salary" ko `SELECT ( ... )` wrapper mein lapetne se missing case mein NULL aata hai.
:::

::: quiz
@q Inner query `(1, 2, NULL)` lautati hai. `WHERE 5 NOT IN (subquery)` us row ke liye kya karega?
@options
- TRUE, row aayegi
- FALSE, row nahi aayegi
- UNKNOWN, row nahi aayegi
- Error
@answer 3
@explain `5 NOT IN (1, 2, NULL)` = `5 <> 1 AND 5 <> 2 AND 5 <> NULL` = `TRUE AND TRUE AND UNKNOWN` = UNKNOWN. WHERE sirf TRUE rakhta hai. Inner mein ek NULL aur NOT IN kabhi TRUE nahi deta, isliye anti-join ke liye NOT EXISTS.
:::

::: quiz
@q Inner query ek row lautati hai jisme sirf NULL hai (jaise `SELECT NULL FROM orders WHERE order_id = 1`). `EXISTS (us subquery)` kya dega?
@options
- NULL
- FALSE
- UNKNOWN
- TRUE
@answer 4
@explain EXISTS values nahi dekhta, sirf yeh ki koi row aayi ya nahi. Ek row aayi, chahe usme NULL ho, toh TRUE. EXISTS kabhi UNKNOWN nahi deta.
:::

::: quiz
@q Inme se kaunsi subquery **correlated** hai?
@options
- `WHERE salary > (SELECT AVG(salary) FROM employees)`
- `WHERE dept_id IN (SELECT dept_id FROM departments WHERE location = 'Pune')`
- `WHERE salary > (SELECT AVG(e2.salary) FROM employees e2 WHERE e2.dept_id = e.dept_id)`
- `FROM (SELECT dept_id, COUNT(*) AS n FROM employees GROUP BY dept_id) AS t`
@answer 3
@explain Teesri subquery outer query ke column `e.dept_id` ko use karti hai, toh use akele nahi chala sakte aur logically woh outer ki har row ke liye dobara chalti hai. Baaki teeno independent hain, ek baar chalti hain.
:::

::: quiz
@q `customers` mein 12 customers hain. Aarav ke 5 orders hain. `SELECT name FROM customers WHERE customer_id IN (SELECT customer_id FROM orders)` ke result mein Aarav kitni baar aayega?
@options
- 5
- 1
- 0
- 12
@answer 2
@explain IN semi-join hai: outer ki har row sirf ek baar check hoti hai, "kya yeh id list mein hai?" List mein id 5 baar ho toh bhi Aarav ek baar aata hai. `customers JOIN orders` mein 5 baar aata.
:::

::: quiz
@q Ek team ki salaries hain 90000, 90000, 70000. `SELECT salary FROM team ORDER BY salary DESC LIMIT 1 OFFSET 1` kya dega?
@options
- 70000
- 90000
- NULL
- Zero rows
@answer 2
@explain OFFSET 1 doosri **row** deta hai, aur sorted rows mein doosri row bhi 90000 hai. Second highest **salary** (70000) ke liye `SELECT DISTINCT salary ...` chahiye, ya `MAX(salary) WHERE salary < (SELECT MAX(salary) ...)`.
:::

::: quiz
@q MySQL mein `SELECT AVG(n) FROM (SELECT dept_id, COUNT(*) AS n FROM employees GROUP BY dept_id);` chalaya. Kya hoga?
@options
- Sahi average aayega
- Error: Every derived table must have its own alias
- Error: misuse of aggregate function
- NULL aayega
@answer 2
@explain MySQL mein FROM ke andar har subquery (derived table) ko alias chahiye: `... GROUP BY dept_id) AS t`. SQLite aur Postgres 16+ bina alias ke chala dete hain, lekin portable code mein hamesha alias do.
:::

::: quiz
@q `x > ALL (subquery)` ko SQLite mein kaise likhoge (subquery khaali nahi hai aur usme NULL nahi hai)?
@options
- `x > (SELECT MIN(...) ...)`
- `x IN (subquery)`
- `x > (SELECT MAX(...) ...)`
- `x NOT IN (subquery)`
@answer 3
@explain "Sabse bada" = MAX se bhi bada. `> ANY` hota toh MIN. Dhyan rahe: khaali subquery pe `> ALL` TRUE deta hai jabki MAX NULL deta hai, toh edge case mein dono alag hain.
:::

::: card
@q Subquery kya hai, aur query mein kahan-kahan aa sakti hai?
@a Brackets ke andar ek poori SELECT, jo kisi doosri query ka hissa hai. WHERE mein (filter ke liye), SELECT list mein (har row ke saath ek value), FROM / JOIN mein (derived table) aur HAVING mein (groups filter). INSERT / UPDATE / DELETE mein bhi. Inner query ka result jis **shape** ka hai, wahi decide karta hai ki use kahan rakh sakte ho.
:::

::: card
@q Scalar, column aur table subquery mein kya farak hai?
@a Scalar = 1 row × 1 column; jahan ek value chalti hai wahan chalegi (`=`, `>`, SELECT list). Column = n rows × 1 column; `IN`, `NOT IN`, `ANY`, `ALL` ke saath. Table = n × m; FROM / JOIN mein derived table banti hai. EXISTS ko shape se farak nahi padta, woh sirf "koi row hai ya nahi" dekhta hai.
:::

::: card
@q Scalar subquery zero rows ya multiple rows lautaye toh kya hota hai?
@a Zero rows: NULL ban jaati hai, error nahi, aur aage comparison UNKNOWN hoke rows chupchaap gayab. Multiple rows: MySQL error 1242, Postgres "more than one row returned by a subquery", lekin SQLite koi error nahi deta, pehli row utha leta hai. Isliye har scalar subquery mein guarantee rakho: bina GROUP BY ka aggregate, PK pe filter, ya ORDER BY + LIMIT 1.
:::

::: card
@q IN aur EXISTS mein kya farak hai? Kab kaunsa use karoge?
@a IN poochta hai "value list mein hai?", inner ek column lautata hai, usually non-correlated. EXISTS poochta hai "koi matching row hai?", select list ignore, almost hamesha correlated, aur pehle match pe ruk jaata hai. Dono semi-join hain, outer row ek hi baar aati hai. Aaj Postgres aur MySQL 8 dono ko same plan mein badal dete hain, toh positive case mein readability se chuno. Negative case mein NOT EXISTS, NOT IN nahi.
:::

::: card
@q NOT IN aur NOT EXISTS mein kya farak hai?
@a Inner list mein ek bhi NULL ho toh `x NOT IN (...)` kabhi TRUE nahi hota (`x <> NULL` UNKNOWN), aur result khaali aata hai. NOT EXISTS mein NULL wali inner rows bas match nahi karti, answer sahi aata hai. Outer column NULL ho toh NOT IN row gira deta hai, NOT EXISTS rakhta hai. Aur Postgres NOT IN ko anti-join mein nahi badal sakta. Anti-join ke liye NOT EXISTS ya LEFT JOIN + IS NULL.
:::

::: card
@q Correlated subquery kya hai? Performance pe kya asar hai?
@a Jo subquery outer query ke column ko refer kare (`WHERE e2.dept_id = e.dept_id`). Logically outer ki har row ke liye dobara chalti hai: O(n × m). Correlated EXISTS / IN ko modern optimizers semi-join / anti-join bana dete hain. Correlated scalar aggregate (har row ke liye AVG / MAX) Postgres mein aksar har row pe chalta hai (EXPLAIN mein SubPlan); correlation column pe index madad karta hai, badi tables pe JOIN + GROUP BY mein decorrelate karo.
:::

::: card
@q Correlated subquery ko JOIN mein kaise badloge? Example do.
@a Har row ke liye group ka aggregate nikaalne ki jagah sab groups ka ek baar nikaalo aur join karo. `WHERE e.salary = (SELECT MAX(salary) FROM employees e2 WHERE e2.dept_id = e.dept_id)` ban jaata hai `JOIN (SELECT dept_id, MAX(salary) AS m FROM employees GROUP BY dept_id) t ON t.dept_id = e.dept_id AND e.salary = t.m`. COUNT wale case mein LEFT JOIN + COALESCE(cnt, 0) lagao, kyunki correlated COUNT khaali group pe 0 deta tha.
:::

::: card
@q Derived table kya hai? Alias kyun chahiye?
@a FROM / JOIN ke andar ki subquery, jo is query ke liye ek temporary table ban jaati hai. Use: aggregate ka aggregate (average order value), join se pehle aggregate (fan-out fix), aur computed alias pe WHERE lagana. MySQL mein alias compulsory hai (error 1248), Postgres 15 tak bhi; SQLite aur Postgres 16+ mein optional. Computed columns ko bhi naam do taaki outer query refer kar sake.
:::

::: card
@q Nth highest salary nikalne ke tareeke batao.
@a (1) `MAX(salary) WHERE salary < (SELECT MAX(salary) ...)`: second highest ke liye best, har extra level pe ek nesting. (2) `SELECT (SELECT DISTINCT salary ... ORDER BY salary DESC LIMIT 1 OFFSET N-1)`: DISTINCT zaroori, wrapper missing case mein NULL deta hai; MySQL mein LIMIT mein expression nahi chalta. (3) Correlated: `N-1 = (SELECT COUNT(DISTINCT e2.salary) ... WHERE e2.salary > e1.salary)`, generic lekin O(n²). (4) `DENSE_RANK()` window function, sabse clean.
:::

::: card
@q ANY aur ALL kya hain? SQLite mein kaise likhoge?
@a `x > ALL (S)` = S ki har value se bada = `x > MAX`. `x > ANY (S)` = kam se kam ek se bada = `x > MIN`. `= ANY` = IN, `<> ALL` = NOT IN (wahi NULL trap). MySQL / Postgres mein hain, SQLite mein nahi, toh MAX / MIN rewrite. Edge cases: khaali S pe `> ALL` TRUE deta hai jabki MAX NULL; S mein NULL ho toh `> ALL` kabhi TRUE nahi hota, MAX NULL ignore karta hai.
:::

::: card
@q "Customers who bought every product in a category" kaise likhoge?
@a Relational division. Tareeka 1: `GROUP BY customer HAVING COUNT(DISTINCT product_id) = (SELECT COUNT(*) FROM products WHERE category = X)`, aur WHERE mein sirf category X ke products. DISTINCT zaroori (repeat purchases), count hardcode nahi. Tareeka 2: double NOT EXISTS, "aisa koi X product nahi jo usne na khareeda ho". Category khaali ho toh tareeka 2 saare customers deta hai (vacuous truth), tareeka 1 koi nahi; yeh edge case bolo.
:::

::: card
@q Subquery, JOIN aur CTE mein kab kya choose karoge?
@a Doosri table ke columns output mein chahiye: JOIN. Sirf "match hai / nahi hai" chahiye: EXISTS / IN, aur negative ke liye NOT EXISTS (no fan-out, NULL safe). Ek aggregate se compare: scalar subquery. Aggregate ka aggregate ya join se pehle aggregate: derived table. Same subquery do baar ya 3+ level nesting: CTE, readability ke liye. Performance mein modern optimizers aksar sabko same plan bana dete hain; pehle sahi aur readable likho, phir EXPLAIN dekho.
:::

::: card
@q Har group ka latest record (jaise har customer ka latest order) kaise nikaaloge?
@a Teen tareeke: (1) correlated: `WHERE o.order_date = (SELECT MAX(o2.order_date) FROM orders o2 WHERE o2.customer_id = o.customer_id)`; (2) decorrelated: `JOIN (SELECT customer_id, MAX(order_date) AS d ... GROUP BY customer_id)` on dono columns; (3) `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date DESC)` = 1. Pehle do mein same date pe do rows hon toh dono aati hain; exactly ek chahiye toh ROW_NUMBER tiebreaker ke saath. Filters (jaise cancelled hatana) inner aur outer dono mein lagao.
:::

::: card
@q Duplicate rows delete karni hain, har email ki sabse chhoti id rakh ke. Query likho. MySQL mein kya dikkat aati hai?
@a `DELETE FROM users WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY email)`. Yahan NOT IN safe hai kyunki MIN(id) kabhi NULL nahi. MySQL error 1093 deta hai: jis table ko modify kar rahe ho usi ko subquery mein nahi padh sakte. Fix: subquery ko derived table mein lapeto, `SELECT id FROM (SELECT MIN(id) AS id FROM users GROUP BY email) AS keep_ids`, MySQL use pehle materialize kar leta hai.
:::
