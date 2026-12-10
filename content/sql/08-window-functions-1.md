# Window Functions I: ROW_NUMBER, RANK, DENSE_RANK, NTILE

SQL interview ka sabse zyada poochha jaane wala topic yahi hai. "Har department ke top 3 earners", "second highest salary", "har customer ka pehla order", "duplicates hatao, latest wali row rakho": in sab ka modern jawab **window function** hai.

Problem jo yeh solve karta hai: [chapter 2](#/topic/sql-02) ka GROUP BY rows ko **collapse** kar deta hai. Department ka average chahiye toh har department ki ek row bachti hai, employees gayab. [Chapter 4](#/topic/sql-04) mein "har employee ke saath uske department ka average" ke liye correlated subquery ya derived table JOIN likhna pada tha. Window function wahi calculation karta hai, lekin **har row ko jaisa ka taisa rakh ke**: group ki value har row ke saath ek naye column mein.

::: note
Playground **SQLite** hai, jisme window functions 3.25 se hain (playground ka version kaafi naya hai). MySQL mein **8.0 se** hain, 5.7 mein bilkul nahi; PostgreSQL mein kaafi purane versions se. Yeh chapter `OVER`, `PARTITION BY`, ranking aur `NTILE` cover karta hai. `LAG` / `LEAD`, running totals aur frames [chapter 9](#/topic/sql-09) mein.
:::

## GROUP BY vs window: rows collapse nahi hoti

Sales (`dept_id = 3`) aur Marketing (`dept_id = 4`) ke log, aur har ek ke saath uske department ka average:

```sql
SELECT first_name, dept_id, salary,
       ROUND(AVG(salary) OVER (PARTITION BY dept_id), 2) AS dept_avg,
       ROUND(AVG(salary) OVER (), 2)                     AS overall_avg
FROM employees
WHERE dept_id IN (3, 4)
ORDER BY dept_id, salary DESC, emp_id;
```

| first_name | dept_id | salary | dept_avg | overall_avg |
|---|---|---|---|---|
| Amit | 3 | 180000 | 100000.0 | 93750.0 |
| Sahil | 3 | 120000 | 100000.0 | 93750.0 |
| Pooja | 3 | 75000 | 100000.0 | 93750.0 |
| Nikhil | 3 | 75000 | 100000.0 | 93750.0 |
| Tanvi | 3 | 50000 | 100000.0 | 93750.0 |
| Rahul | 4 | 115000 | 83333.33 | 93750.0 |
| Aisha | 4 | 70000 | 83333.33 | 93750.0 |
| Manish | 4 | 65000 | 83333.33 | 93750.0 |

8 rows andar gayi, 8 rows bahar aayi. `GROUP BY dept_id` hota toh 2 rows bachti. Ab har row pe `salary - dept_avg` ya `salary / dept_total` jaisa kuch bhi seedha likh sakte ho, bina JOIN ke.

Picture mein:

```text
GROUP BY dept_id                        AVG(salary) OVER (PARTITION BY dept_id)

+---------+----------+                  +--------+---------+--------+----------+
| dept_id | avg      |                  | name   | dept_id | salary | dept_avg |
+---------+----------+                  +--------+---------+--------+----------+
| 3       | 100000   |                  | Amit   | 3       | 180000 | 100000   |
| 4       | 83333.33 |                  | Sahil  | 3       | 120000 | 100000   |
+---------+----------+                  | ...    | ...     | ...    | ...      |
8 rows -> 2 rows                        | Manish | 4       | 65000  | 83333.33 |
                                        +--------+---------+--------+----------+
                                        8 rows -> 8 rows
```

## OVER() ki anatomy

```sql
function(args) OVER (
  PARTITION BY col1, col2     -- optional: split rows into groups ("windows")
  ORDER BY col3 DESC          -- optional: order inside each group
)
```

- **`OVER ()` khaali**: poora result ek hi window. Upar `overall_avg` 93750 hai, jo **sirf un 8 rows** ka average hai, poori company ke 28 ka nahi. Window function WHERE ke **baad** chalta hai, toh woh sirf bachi hui rows dekhta hai.
- **`PARTITION BY`**: GROUP BY jaisa grouping, bas rows collapse nahi hoti. Ek se zyada columns bhi chalte hain (`PARTITION BY dept_id, gender`). NULL bhi ek group banata hai: CEO Rajesh aur contractor Farhan dono `dept_id` NULL wale, toh `COUNT(*) OVER (PARTITION BY dept_id)` dono ke liye 2.
- **`ORDER BY` (OVER ke andar)**: ranking functions ke liye zaroori hai ("kis order mein number do"). Yeh **output ko sort nahi karta**; output ka order sirf query ka aakhri ORDER BY decide karta hai.

::: warn
Aggregate window (`SUM`, `AVG`, `COUNT`) ke andar `ORDER BY` daalte hi matlab badal jaata hai: woh **running total** ban jaata hai. Sales pe `SUM(salary) OVER (PARTITION BY dept_id)` har row pe 500000 deta hai, lekin `SUM(salary) OVER (PARTITION BY dept_id ORDER BY salary DESC)` deta hai 180000, 300000, 450000, 450000, 500000. Pooja aur Nikhil dono pe 450000 kyun? Same salary (75000) wali rows ek saath judti hain. Yeh "frame" ka khel hai, poori kahani [chapter 9](#/topic/sql-09) mein. Abhi ke liye rule: group total chahiye toh aggregate window mein ORDER BY mat likho.
:::

### Window function kab chalta hai: logical order

Query jis order mein likhte hain, us order mein chalti nahi. Logical order:

| Step | Clause | Window functions yahan? |
|---|---|---|
| 1 | `FROM` + `JOIN` | ✗ |
| 2 | `WHERE` | ✗ |
| 3 | `GROUP BY` | ✗ |
| 4 | `HAVING` | ✗ |
| 5 | **window functions** | yahan calculate hote hain |
| 6 | `SELECT` (aliases) | ✓ |
| 7 | `DISTINCT` | |
| 8 | `ORDER BY` | ✓ |
| 9 | `LIMIT` / `OFFSET` | |

Teen nateeje:

1. **WHERE mein window function nahi likh sakte.** `WHERE ROW_NUMBER() OVER (ORDER BY salary DESC) <= 3` pe SQLite bolta hai `misuse of window function ROW_NUMBER()`; Postgres bolta hai "window functions are not allowed in WHERE". WHERE step 2 pe chalta hai, number tab tak bana hi nahi.
2. **Fix: CTE ya derived table.** Andar number banao, bahar filter karo. Is chapter ka sabse common pattern yahi hai:

```sql
WITH ranked AS (
  SELECT first_name, salary,
         ROW_NUMBER() OVER (ORDER BY salary DESC, emp_id) AS rn
  FROM employees
)
SELECT first_name, salary
FROM ranked
WHERE rn <= 3;
```

3. **Window function GROUP BY ke baad chalta hai**, toh grouped result ke upar bhi lag sakta hai (neeche "Window over GROUP BY" mein).

Snowflake, BigQuery, Databricks aur DuckDB jaise engines mein `QUALIFY` clause hai (`... QUALIFY rn <= 3`), jo window result ko seedha filter karta hai. SQLite, MySQL aur Postgres mein nahi hai, toh interview mein CTE wala tareeka hi likho.

## Aggregate windows: group ki value har row pe

`SUM`, `AVG`, `COUNT`, `MIN`, `MAX` sab `OVER` ke saath chalte hain. Do common use: **group se compare** aur **group mein share**.

```sql
SELECT first_name, dept_id, salary,
       COUNT(*) OVER (PARTITION BY dept_id) AS team_size,
       CASE WHEN salary = MAX(salary) OVER (PARTITION BY dept_id)
            THEN 'top' ELSE '' END AS flag
FROM employees
WHERE dept_id IN (3, 4)
ORDER BY dept_id, salary DESC, emp_id;
```

| first_name | dept_id | salary | team_size | flag |
|---|---|---|---|---|
| Amit | 3 | 180000 | 5 | top |
| Sahil | 3 | 120000 | 5 | |
| Pooja | 3 | 75000 | 5 | |
| Nikhil | 3 | 75000 | 5 | |
| Tanvi | 3 | 50000 | 5 | |
| Rahul | 4 | 115000 | 3 | top |
| Aisha | 4 | 70000 | 3 | |
| Manish | 4 | 65000 | 3 | |

Chapter 2 ka classic trap yaad hai? "Har department ki highest salary **aur us employee ka naam**." GROUP BY se naam nahi milta tha. Yahan `salary = MAX(salary) OVER (PARTITION BY dept_id)` seedha batata hai kaun top pe hai, aur tie ho toh dono.

Share ka pattern: `100.0 * salary / SUM(salary) OVER (PARTITION BY dept_id)`. `100.0` isliye ki SQLite aur Postgres mein integer division 0 deta hai (exercise 2).

### Window over GROUP BY

Window function GROUP BY ke **baad** chalta hai, toh grouped rows pe bhi lagta hai. Har department ka payroll, uski rank, aur total mein share, ek hi query mein:

```sql
SELECT d.dept_name,
       SUM(e.salary) AS payroll,
       RANK() OVER (ORDER BY SUM(e.salary) DESC) AS payroll_rank,
       ROUND(100.0 * SUM(e.salary) / SUM(SUM(e.salary)) OVER (), 1) AS pct_of_total
FROM employees e
JOIN departments d ON d.dept_id = e.dept_id
GROUP BY d.dept_name
ORDER BY payroll_rank;
```

| dept_name | payroll | payroll_rank | pct_of_total |
|---|---|---|---|
| Engineering | 1255000 | 1 | 42.7 |
| Sales | 500000 | 2 | 17.0 |
| Product | 430000 | 3 | 14.6 |
| Finance | 345000 | 4 | 11.7 |
| Marketing | 250000 | 5 | 8.5 |
| HR | 160000 | 6 | 5.4 |

`SUM(SUM(e.salary)) OVER ()` pehli baar ajeeb lagta hai. Andar wala `SUM` GROUP BY ka aggregate hai (har department ka payroll), bahar wala `SUM ... OVER ()` un 6 grouped rows ka total. [Chapter 7](#/topic/sql-07) ke exercise 3 mein yahi do chained CTEs se kiya tha. (Wahan Legal 0 ke saath aaya tha; yahan INNER JOIN ki wajah se nahi aaya.)

## Ranking: ROW_NUMBER, RANK, DENSE_RANK

Teeno har row ko ek number dete hain, `OVER (ORDER BY ...)` ke order mein. Farak sirf **ties** pe hai. Sales + Marketing, salary ke order mein:

```sql
SELECT first_name, dept_id, salary,
       ROW_NUMBER() OVER (ORDER BY salary DESC, emp_id) AS row_num,
       RANK()       OVER (ORDER BY salary DESC)         AS rnk,
       DENSE_RANK() OVER (ORDER BY salary DESC)         AS dense_rnk,
       RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS rank_in_dept
FROM employees
WHERE dept_id IN (3, 4)
ORDER BY row_num;
```

| first_name | dept_id | salary | row_num | rnk | dense_rnk | rank_in_dept |
|---|---|---|---|---|---|---|
| Amit | 3 | 180000 | 1 | 1 | 1 | 1 |
| Sahil | 3 | 120000 | 2 | 2 | 2 | 2 |
| Rahul | 4 | 115000 | 3 | 3 | 3 | 1 |
| Pooja | 3 | 75000 | 4 | 4 | 4 | 3 |
| Nikhil | 3 | 75000 | 5 | 4 | 4 | 3 |
| Aisha | 4 | 70000 | 6 | **6** | **5** | 2 |
| Manish | 4 | 65000 | 7 | 7 | 6 | 3 |
| Tanvi | 3 | 50000 | 8 | 8 | 7 | 5 |

- **`ROW_NUMBER()`**: hamesha 1, 2, 3, ... unique. Tie pe bhi alag number, toh kaun pehle aayega yeh tumhara tie-breaker decide karta hai (`emp_id`).
- **`RANK()`**: tie wale ko same number, aur uske baad **gap**. Pooja aur Nikhil dono 4, agla seedha 6. Olympic medals jaisa: do gold, toh silver kisi ko nahi.
- **`DENSE_RANK()`**: tie wale ko same number, **gap nahi**. Aisha 5. "Kitni alag salary levels upar hain" ka jawab.
- **`rank_in_dept`**: `PARTITION BY dept_id` se har department mein ginti 1 se shuru. Rahul Marketing ka 1, Tanvi Sales ki 5.

| Chahiye | Function |
|---|---|
| Har group se **exactly** N rows (dedupe, pagination, "koi bhi ek") | `ROW_NUMBER` + pakka tie-breaker |
| Competition jaisi rank, ties same aur baad mein gap | `RANK` |
| "Nth highest **value**", "top 3 salaries" (ties ke saath, distinct values gino) | `DENSE_RANK` |

### Determinism: tie-breaker ka rule

`ROW_NUMBER() OVER (ORDER BY salary DESC)` mein Pooja 4 aur Nikhil 5 hoga ya ulta? **Koi guarantee nahi.** Aaj ek order, kal index ya data badla toh doosra. Interview mein bhi aur production mein bhi: ROW_NUMBER ke ORDER BY mein ek unique column (id) tie-breaker ke taur pe aakhir mein daalo.

::: warn
Ulta trap RANK / DENSE_RANK ke saath. Inke ORDER BY mein tie-breaker daala toh ties **toot jaati hain**. Course 101 mein Faizan aur Gauri dono ke 92 hain. `RANK() OVER (ORDER BY score DESC)` dono ko 2 deta hai, lekin `RANK() OVER (ORDER BY score DESC, name)` Faizan ko 2 aur Gauri ko 3. Ab RANK aur ROW_NUMBER mein koi farak nahi bacha. Shared `WINDOW` clause (neeche) mein yeh galti sabse zyada hoti hai. Rule: ROW_NUMBER mein tie-breaker zaroor, RANK / DENSE_RANK mein sirf woh columns jinke tie ko tie maanna hai.
:::

## Top-N per group

Interview ka number 1 window question. Pattern hamesha same:

```sql
WITH ranked AS (
  SELECT ...,
         <RANKING_FN>() OVER (PARTITION BY <group> ORDER BY <metric> DESC) AS r
  FROM ...
)
SELECT ... FROM ranked WHERE r <= N;
```

Asli sawaal: **ties ke saath kya karna hai?** Teeno functions alag answer dete hain. `school` mein course 101 ke graded students:

| name | score | ROW_NUMBER | RANK | DENSE_RANK |
|---|---|---|---|---|
| Charu Gupta | 95 | 1 | 1 | 1 |
| Faizan Ahmed | 92 | 2 | 2 | 2 |
| Gauri Kulkarni | 92 | 3 | 2 | 2 |
| Aditi Sharma | 88 | 4 | 4 | 3 |
| Naveen Kumar | 88 | 5 | 4 | 3 |
| Elina Thomas | 79 | 6 | 6 | 4 |
| ... | | | | |

(ROW_NUMBER ka tie-breaker `name` hai.) Ab "top 3" maango:

- `ROW_NUMBER <= 3`: Charu, Faizan, Gauri. **Exactly 3**, chahe tie kisi ko bhi kaat de.
- `RANK <= 3`: Charu, Faizan, Gauri. Lekin agar 3rd aur 4th position pe tie hota, toh 4 log aate. 3 se zyada aa sakte hain, kam bhi (agar ranks 1, 1, 1, 4 hon aur N = 2 maanga ho, toh teeno 1 wale).
- `DENSE_RANK <= 3`: Charu, Faizan, Gauri, Aditi, Naveen. **Top 3 alag scores** (95, 92, 88) wale sab log.

::: interview
"Top 3 per department" sunte hi poochho: "Tie ho toh? Exactly 3 log chahiye, ya top 3 salary levels ke saare log?" LeetCode ka *Department Top Three Salaries* doosra wala hai (DENSE_RANK). Yeh clarifying question khud poochhna strong signal hai; bina poochhe ROW_NUMBER likh diya toh ties wala hidden test fail hoga.
:::

Bade data pe ek performance note: window function poori table ko rank karta hai, phir filter. Har group se sirf top 3 chahiye aur group bahut saare hain, toh Postgres mein `LATERAL` join (har department ke liye index se seedha top 3) kabhi kabhi kaafi tez hota hai. Interview mein window wala answer default hai; LATERAL follow-up ke liye.

## Nth highest: DENSE_RANK + NULL

[Chapter 4](#/topic/sql-04) mein second highest teen tareekon se nikala tha. Window version sabse generic hai, kyunki N badalne pe query wahi rehti hai:

```sql
SELECT MAX(salary) AS nth_highest
FROM (
  SELECT salary,
         DENSE_RANK() OVER (ORDER BY salary DESC) AS dr
  FROM employees
) AS t
WHERE dr = 3;              -- N = 3
```

`DENSE_RANK` kyunki "3rd highest" ka matlab teesri **alag** salary hai: do log 350000 pe hon toh bhi agli salary 2nd hai. Bahar `MAX` do kaam karta hai: same salary ke do log hon toh ek hi value deta hai, aur **Nth exist na kare toh NULL** deta hai, khaali result nahi. HR mein sirf do log hain; wahan N = 3 pe yeh query ek row NULL ke saath deti hai. LeetCode ke *Second Highest Salary* aur *Nth Highest Salary* yahi edge case check karte hain. Per department chahiye toh `PARTITION BY dept_id` aur `GROUP BY dept_id` (exercise 7).

## Dedup aur "latest row per group"

Doosra sabse common pattern: har group ki **ek** row rakhni hai, baaki phenkni hain. `salary_history` mein har employee ki kai rows hain; current salary chahiye:

```sql
WITH ranked AS (
  SELECT emp_id, salary, effective_from,
         ROW_NUMBER() OVER (PARTITION BY emp_id
                            ORDER BY effective_from DESC) AS rn
  FROM salary_history
)
SELECT emp_id, salary, effective_from
FROM ranked
WHERE rn = 1
ORDER BY emp_id;
```

| emp_id | salary | effective_from |
|---|---|---|
| 6 | 160000 | 2023-04-01 |
| 7 | 140000 | 2023-04-01 |
| 8 | 140000 | 2024-04-01 |
| 9 | 95000 | 2023-04-01 |
| 17 | 75000 | 2024-04-01 |
| 19 | 50000 | 2023-05-22 |
| 25 | 85000 | 2024-04-01 |
| 28 | 100000 | 2024-04-01 |

Yahan `(emp_id, effective_from)` primary key hai, toh tie possible nahi. Real tables mein `ORDER BY updated_at DESC, id DESC` likho. Chapter 4 mein yahi kaam correlated `MAX` subquery se kiya tha; farak yeh hai ki MAX wale tareeke mein same timestamp ki do rows dono aa jaati hain, ROW_NUMBER exactly ek deta hai.

Wahi pattern **duplicate rows delete** karne mein. `users(id, email)` mein same email kai baar hai, sabse chhoti id rakhni hai:

```sql
DELETE FROM users
WHERE id IN (
  SELECT id
  FROM (SELECT id,
               ROW_NUMBER() OVER (PARTITION BY email ORDER BY id) AS rn
        FROM users) AS t
  WHERE rn > 1
);
```

Postgres aur SQLite mein seedha chalta hai. MySQL mein jis table se delete ho raha hai use subquery mein padhne pe error 1093 aata hai; upar wala extra derived table (`AS t`) hi uska workaround hai. DELETE ki detail [chapter 11](#/topic/sql-11) mein.

## NTILE, PERCENT_RANK, CUME_DIST

**`NTILE(n)`** rows ko order ke hisaab se n lagbhag barabar buckets mein baant deta hai: quartiles (`NTILE(4)`), deciles (`NTILE(10)`), "top 25% customers". Rows n se divide na hon toh **pehle buckets ko ek extra** milta hai. Engineering ke 10 log, `NTILE(3)`:

| first_name | salary | bucket |
|---|---|---|
| Priya | 220000 | 1 |
| Ananya | 160000 | 1 |
| Aditya | 155000 | 1 |
| Rohan | 140000 | 1 |
| Sneha | 140000 | 2 |
| Anjali | 100000 | 2 |
| Arjun | 95000 | 2 |
| Kavya | 95000 | 3 |
| Ishaan | 90000 | 3 |
| Diya | 60000 | 3 |

10 = 4 + 3 + 3. Aur dekho: Rohan aur Sneha ki salary same hai, phir bhi alag buckets mein. NTILE rows ginta hai, values nahi, toh **tie bucket ki boundary pe toot sakta hai**. "Same salary wale same band mein" chahiye toh NTILE nahi, CASE ya PERCENT_RANK pe threshold.

**`PERCENT_RANK()`** = `(rank − 1) / (rows − 1)`, 0 se 1 tak. **`CUME_DIST()`** = "kitne fraction rows meri value ya usse kam/barabar hain", `>0` se 1 tak. Sales, salary ascending:

| first_name | salary | RANK | PERCENT_RANK | CUME_DIST |
|---|---|---|---|---|
| Tanvi | 50000 | 1 | 0.0 | 0.2 |
| Nikhil | 75000 | 2 | 0.25 | 0.6 |
| Pooja | 75000 | 2 | 0.25 | 0.6 |
| Sahil | 120000 | 4 | 0.75 | 0.8 |
| Amit | 180000 | 5 | 1.0 | 1.0 |

Pooja aur Nikhil ka CUME_DIST 0.6 hai: 5 mein se 3 log (Tanvi, Nikhil, Pooja) 75000 ya kam pe hain. Ties yahan same value paate hain, NTILE ki tarah toot-te nahi. "Top 10% users" jaise sawaalon mein `CUME_DIST() OVER (ORDER BY metric DESC) <= 0.1` saaf aur tie-safe hai (exercise 13).

## WINDOW clause: ek baar naam do

Ek hi window kai functions mein chahiye toh baar baar likhne ki jagah naam do:

```sql
SELECT first_name,
       RANK()       OVER w AS r,
       DENSE_RANK() OVER w AS dr
FROM employees
WHERE dept_id = 3
WINDOW w AS (ORDER BY salary DESC)
ORDER BY r, first_name;
```

`WINDOW` clause WHERE / GROUP BY / HAVING ke baad aur ORDER BY se pehle aata hai. SQLite (3.28+), MySQL 8 aur Postgres teeno mein hai. Upar wali warning yaad rakho: shared window mein tie-breaker daala toh RANK ke ties bhi toot jaayenge.

### Performance ek line mein

Har distinct `OVER (...)` spec ke liye engine ko rows partition + order mein **sort** karni padti hai: O(n log n). Same spec wale saare functions ek hi sort share karte hain. `(dept_id, salary)` jaisa index ho toh sort bach sakta hai. Phir bhi yeh ek pass hai, jabki chapter 3 wala self-join rank (har row ke liye gino kitne usse upar hain) O(n²) tha. Isliye window function sirf saaf hi nahi, usually tez bhi hai.

## Interview angle

**1. Top N per group.** Pattern likho (CTE + rank + `WHERE r <= N`) aur pehle ties ka sawaal poochho. ROW_NUMBER = exactly N, DENSE_RANK = top N values.

**2. Nth highest salary.** `DENSE_RANK() = N`, bahar `MAX()` taaki missing pe NULL aaye. Follow-up: "per department" (PARTITION BY + GROUP BY), "bina window function ke" (chapter 4 ke tareeke).

**3. Dedup / latest per group.** `ROW_NUMBER() OVER (PARTITION BY key ORDER BY updated_at DESC, id DESC)` aur `rn = 1`. DELETE version bhi.

**4. Theory.** "GROUP BY vs window function": rows collapse vs har row bachi. "Window function WHERE mein kyun nahi?": logical order. "RANK vs DENSE_RANK vs ROW_NUMBER": ties.

::: interview
"RANK vs DENSE_RANK" ka 15-second answer: "Teeno order ke hisaab se number dete hain. ROW_NUMBER hamesha unique hai, tie ka faisla tie-breaker se. RANK ties ko same number deta hai aur baad mein gap chhodta hai: 1, 2, 2, 4. DENSE_RANK gap nahi chhodta: 1, 2, 2, 3. Nth highest value ke liye DENSE_RANK, exactly N rows ke liye ROW_NUMBER."
:::

[LeetCode SQL 50](#/topic/sql-lc50) mein is chapter ke seedhe questions: *Department Top Three Salaries* (DENSE_RANK, top 3 levels), *Second Highest Salary* (DENSE_RANK + NULL), *Immediate Food Delivery II* aur *Game Play Analysis IV* (har customer / player ki pehli row: ROW_NUMBER ya MIN), *Product Sales Analysis III* (har product ka pehla saal, us saal ki saari rows: RANK ya MIN + JOIN). Har ek ko dono tareekon se likh ke dekho.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| Window functions | 3.25+ | 8.0+ (5.7 mein nahi) | ✓ |
| `ROW_NUMBER` / `RANK` / `DENSE_RANK` / `NTILE` | ✓ | ✓ | ✓ |
| `PERCENT_RANK` / `CUME_DIST` | ✓ | ✓ | ✓ |
| Named `WINDOW w AS (...)` | ✓ (3.28+) | ✓ | ✓ |
| `QUALIFY` | ✗ | ✗ | ✗ |
| Window function WHERE / HAVING mein | ✗ | ✗ | ✗ |
| Top-N alternative | — | — | `LATERAL` join |
| DELETE mein usi table ki subquery | ✓ | ✗ (error 1093, derived table se bachao) | ✓ |

SQL Server aur Oracle mein bhi yeh saare ranking functions same naam se hain. MySQL 5.7 wale purane codebases mein ranking user variables (`@rn := @rn + 1`) se hoti thi; ab woh tareeka mat seekho, bas pehchaan lo.
:::

## Quick recap

- Window function = group ki calculation, rows collapse kiye bina. `func() OVER (PARTITION BY ... ORDER BY ...)`.
- `OVER ()` = poora result (WHERE ke baad wala). `PARTITION BY` = GROUP BY jaisa grouping. OVER ke andar ka ORDER BY output sort nahi karta.
- Aggregate window mein ORDER BY daala toh running total ban jaata hai (chapter 9). Group total ke liye ORDER BY mat likho.
- Logical order: FROM → WHERE → GROUP BY → HAVING → **window** → SELECT → ORDER BY → LIMIT. Isliye WHERE mein window nahi; CTE mein number banao, bahar filter karo.
- ROW_NUMBER = unique (tie-breaker zaroor). RANK = ties same, baad mein gap. DENSE_RANK = ties same, gap nahi. RANK / DENSE_RANK mein tie-breaker mat daalo.
- Top-N per group: CTE + rank + `WHERE r <= N`, aur pehle ties ka sawaal.
- Nth highest = `DENSE_RANK = N` + bahar `MAX()` (NULL safe). Dedup / latest = `ROW_NUMBER ... = 1`.
- NTILE rows ginta hai (pehle buckets bade, ties toot sakti hain). PERCENT_RANK / CUME_DIST ties ko same value dete hain.
- `SUM(SUM(x)) OVER ()` = grouped result ka grand total, share nikaalne ke liye.

Ab 14 exercises. Har ek se pehle khud se poochho: "Partition kis cheez se? Order kis cheez se? Ties ka kya karna hai?"

::: sql sql-08-01
@schema company
@prompt
Har employee (jiska department hai) ke saath uske **department ka average salary** aur uski salary us average se kitni upar/neeche hai.

- `dept_avg` = department ka average salary, poore rupees mein round (`ROUND(x)`).
- `diff_from_avg` = salary minus department average, poore rupees mein round. Neeche ho toh negative.
- CEO aur contractor (`dept_id` NULL) nahi chahiye.

GROUP BY ya JOIN nahi, window function se.

Columns, isi order mein: `emp_id`, `first_name`, `dept_id`, `salary`, `dept_avg`, `diff_from_avg`.

Sort: `dept_id` ascending, phir `salary` descending, phir `emp_id` ascending.
@hint
`AVG(salary) OVER (PARTITION BY dept_id)`. Isi expression ko `salary - ...` mein bhi use karo. `WHERE dept_id IS NOT NULL` window se pehle chalega.
@solution
SELECT emp_id,
       first_name,
       dept_id,
       salary,
       ROUND(AVG(salary) OVER (PARTITION BY dept_id))          AS dept_avg,
       ROUND(salary - AVG(salary) OVER (PARTITION BY dept_id)) AS diff_from_avg
FROM employees
WHERE dept_id IS NOT NULL
ORDER BY dept_id, salary DESC, emp_id;
:::

::: sql sql-08-02
@schema company
@prompt
Compensation review ke liye har employee ki salary uske **department ke total payroll ka kitna percent** hai, aur department mein kitne log hain.

- `dept_headcount` = us department ke employees ki ginti.
- `pct_of_dept` = `100 * salary / department ka total salary`, 1 decimal tak.
- Sirf woh employees jinka department hai; department ka naam `departments` se.

Columns, isi order mein: `first_name`, `dept_name`, `salary`, `dept_headcount`, `pct_of_dept`.

Sort: `dept_name` ascending, phir `pct_of_dept` descending, phir `first_name` ascending.
@hint
JOIN ke baad `COUNT(*) OVER (PARTITION BY e.dept_id)` aur `SUM(e.salary) OVER (PARTITION BY e.dept_id)`. Percent mein `100.0 *` likho, warna integer division 0 dega.
@solution
SELECT e.first_name,
       d.dept_name,
       e.salary,
       COUNT(*) OVER (PARTITION BY e.dept_id) AS dept_headcount,
       ROUND(100.0 * e.salary / SUM(e.salary) OVER (PARTITION BY e.dept_id), 1) AS pct_of_dept
FROM employees e
JOIN departments d ON d.dept_id = e.dept_id
ORDER BY d.dept_name, pct_of_dept DESC, e.first_name;
:::

::: sql sql-08-03
@schema company
@prompt
Engineering (`dept_id = 1`) ke saare employees, salary ke order mein (zyada pehle), teeno ranking functions side by side:

- `row_num`: `ROW_NUMBER()`. Same salary ho toh chhota `emp_id` pehle.
- `rnk`: `RANK()` salary pe.
- `dense_rnk`: `DENSE_RANK()` salary pe.

Columns, isi order mein: `first_name`, `salary`, `row_num`, `rnk`, `dense_rnk`.

Sort: `row_num` ascending.

Check: Rohan aur Sneha dono 140000 pe hain. Dono ka `rnk` 4 aana chahiye, aur Anjali (100000) ka `rnk` 6 lekin `dense_rnk` 5.
@hint
Teen alag `OVER` clauses. ROW_NUMBER ke ORDER BY mein `salary DESC, emp_id`; RANK aur DENSE_RANK mein sirf `salary DESC`, warna ties toot jaayengi.
@solution
SELECT first_name,
       salary,
       ROW_NUMBER() OVER (ORDER BY salary DESC, emp_id) AS row_num,
       RANK()       OVER (ORDER BY salary DESC)         AS rnk,
       DENSE_RANK() OVER (ORDER BY salary DESC)         AS dense_rnk
FROM employees
WHERE dept_id = 1
ORDER BY row_num;
:::

::: sql sql-08-04
@schema school
@prompt
`school` database. Har course mein students ko unke score ke hisaab se rank karo (sabse zyada score = 1). Same score wale same rank paayenge, aur unke baad gap (competition style).

- Sirf graded enrollments (`score` NULL nahi).
- Student ka naam `students` se.

Columns, isi order mein: `course_id`, `name`, `score`, `course_rank`.

Sort: `course_id` ascending, phir `course_rank` ascending, phir `name` ascending.
@hint
`RANK() OVER (PARTITION BY e.course_id ORDER BY e.score DESC)`. NULL scores WHERE mein hatao; window function WHERE ke baad chalta hai.
@solution
SELECT e.course_id,
       s.name,
       e.score,
       RANK() OVER (PARTITION BY e.course_id ORDER BY e.score DESC) AS course_rank
FROM enrollments e
JOIN students s ON s.student_id = e.student_id
WHERE e.score IS NOT NULL
ORDER BY e.course_id, course_rank, s.name;
:::

::: sql sql-08-05
@schema company
@prompt
Har department se ek interview panel ke liye **exactly 3 log** chahiye: department ke sabse zyada salary wale. Salary tie ho toh jo pehle join hua (purani `hire_date`), aur woh bhi same ho toh chhota `emp_id`. Kisi department mein 3 se kam log hon toh jitne hain utne.

Columns, isi order mein: `dept_name`, `first_name`, `salary`, `rn` (department ke andar 1, 2, 3).

Sort: `dept_name` ascending, phir `rn` ascending.

Check: Sales mein Pooja aur Nikhil dono 75000 pe hain. Pooja pehle join hui (2020), toh woh aayegi, Nikhil nahi.
@hint
CTE mein `ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary DESC, hire_date, emp_id) AS rn`, bahar `WHERE rn <= 3` aur `departments` se JOIN.
@solution
WITH ranked AS (
  SELECT dept_id,
         first_name,
         salary,
         ROW_NUMBER() OVER (PARTITION BY dept_id
                            ORDER BY salary DESC, hire_date, emp_id) AS rn
  FROM employees
  WHERE dept_id IS NOT NULL
)
SELECT d.dept_name, r.first_name, r.salary, r.rn
FROM ranked r
JOIN departments d ON d.dept_id = r.dept_id
WHERE r.rn <= 3
ORDER BY d.dept_name, r.rn;
:::

::: sql sql-08-06
@schema company
@prompt
Ab HR ko "top 3 salary **levels**" chahiye har department mein: department ki 3 sabse zyada **alag** salaries, aur un salaries pe jitne bhi log hain, sab. (LeetCode ke *Department Top Three Salaries* jaisa.)

Columns, isi order mein: `dept_name`, `first_name`, `salary`, `salary_level` (1 = sabse zyada salary).

Sort: `dept_name` ascending, phir `salary_level` ascending, phir `first_name` ascending.

Check: Sales ke 4 log aane chahiye, kyunki level 3 pe Pooja aur Nikhil dono hain. Pichle exercise se compare karo.
@hint
Exercise 5 jaisa hi, bas `DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC)` aur koi tie-breaker nahi.
@solution
WITH ranked AS (
  SELECT dept_id,
         first_name,
         salary,
         DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS salary_level
  FROM employees
  WHERE dept_id IS NOT NULL
)
SELECT d.dept_name, r.first_name, r.salary, r.salary_level
FROM ranked r
JOIN departments d ON d.dept_id = r.dept_id
WHERE r.salary_level <= 3
ORDER BY d.dept_name, r.salary_level, r.first_name;
:::

::: sql sql-08-07
@schema company
@prompt
Har department ki **second highest alag (distinct) salary**. Saare 7 departments aane chahiye; jis department mein second highest exist nahi karta (jaise Legal, jahan koi hai hi nahi), wahan `NULL`.

Columns, isi order mein: `dept_name`, `second_highest`.

Sort: `dept_name` ascending.
@hint
CTE mein `DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS lvl`. Phir `departments LEFT JOIN` us CTE pe, aur `lvl = 2` wali condition **ON mein** (WHERE mein daali toh Legal gayab). Same level pe do log ho sakte hain, toh `GROUP BY` department aur `MAX(salary)`.
@solution
WITH levels AS (
  SELECT dept_id,
         salary,
         DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS lvl
  FROM employees
  WHERE dept_id IS NOT NULL
)
SELECT d.dept_name,
       MAX(l.salary) AS second_highest
FROM departments d
LEFT JOIN levels l
  ON l.dept_id = d.dept_id
 AND l.lvl = 2
GROUP BY d.dept_id, d.dept_name
ORDER BY d.dept_name;
:::

::: sql sql-08-08
@schema shop
@prompt
`shop` database. Growth team jaanna chahti hai ki customers ne apna **pehla successful order** kis payment method se kiya.

- Successful = `cancelled` nahi (returned, pending, shipped, delivered sab chalega).
- Har customer ka sabse pehla aisa order (`order_date` sabse purani; same date pe chhota `order_id`).
- Jinka koi successful order nahi, woh nahi aayenge.

Columns, isi order mein: `customer_id`, `name`, `first_order_id`, `first_order_date`, `payment_method`.

Sort: `customer_id` ascending.

Check: Chirag (3) ka sabse pehla order (4) cancelled tha, toh uska first order 12 aana chahiye.
@hint
CTE mein `WHERE status <> 'cancelled'` aur `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date, order_id)`. WHERE window se pehle chalta hai, toh cancelled orders ginti mein hi nahi aayenge. Bahar `rn = 1`.
@solution
WITH ordered AS (
  SELECT customer_id,
         order_id,
         order_date,
         payment_method,
         ROW_NUMBER() OVER (PARTITION BY customer_id
                            ORDER BY order_date, order_id) AS rn
  FROM orders
  WHERE status <> 'cancelled'
)
SELECT c.customer_id,
       c.name,
       o.order_id   AS first_order_id,
       o.order_date AS first_order_date,
       o.payment_method
FROM ordered o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.rn = 1
ORDER BY c.customer_id;
:::

::: sql sql-08-09
@schema activity
@prompt
`activity` database. `logins` mein kuch users ne ek hi din mein do baar login kiya hai. Daily-active report ke liye har user ka **har din ka sirf pehla login** chahiye, poori row ke saath (`login_id` bhi, taaki baad mein join ho sake).

Columns, isi order mein: `user_id`, `login_id`, `login_time`.

Sort: `user_id` ascending, phir `login_time` ascending.

Check: User 1 ne 2025-01-03 ko do baar login kiya (09:20 aur 21:05); sirf `login_id` 3 aana chahiye. Total 35 rows.
@hint
Partition do cheezon se: user aur din. `ROW_NUMBER() OVER (PARTITION BY user_id, DATE(login_time) ORDER BY login_time, login_id)`. `GROUP BY` + `MIN(login_time)` se time mil jaata, lekin poori row (login_id) nahi.
@solution
WITH ranked AS (
  SELECT login_id,
         user_id,
         login_time,
         ROW_NUMBER() OVER (PARTITION BY user_id, DATE(login_time)
                            ORDER BY login_time, login_id) AS rn
  FROM logins
)
SELECT user_id, login_id, login_time
FROM ranked
WHERE rn = 1
ORDER BY user_id, login_time;
:::

::: sql sql-08-10
@schema company
@prompt
Saare 28 employees ko salary ke hisaab se **4 quartiles** mein baanto (`NTILE(4)`; quartile 1 = sabse zyada salary wale). Same salary ho toh chhota `emp_id` pehle. Phir har quartile ka summary:

Columns, isi order mein: `quartile`, `employees` (ginti), `min_salary`, `max_salary`.

Sort: `quartile` ascending.

Check: 28 / 4 = 7, toh har quartile mein 7. Aur dekho: quartile 3 ka `min_salary` aur quartile 4 ka `max_salary` dono 75000 hain. Pooja aur Nikhil ki salary same hai, lekin NTILE ne unhe alag buckets mein daala.
@hint
CTE mein `NTILE(4) OVER (ORDER BY salary DESC, emp_id) AS quartile`, bahar `GROUP BY quartile` se COUNT, MIN, MAX.
@solution
WITH q AS (
  SELECT salary,
         NTILE(4) OVER (ORDER BY salary DESC, emp_id) AS quartile
  FROM employees
)
SELECT quartile,
       COUNT(*)    AS employees,
       MIN(salary) AS min_salary,
       MAX(salary) AS max_salary
FROM q
GROUP BY quartile
ORDER BY quartile;
:::

::: sql sql-08-11
@schema shop
@prompt
Finance ko har **payment method** ka delivered revenue aur poore delivered revenue mein uska share chahiye, ek hi query mein.

- Sirf `delivered` orders. Revenue = `quantity * unit_price` ka total.
- `orders` = us payment method ke alag delivered orders ki ginti.
- `pct_of_total` = us method ka revenue, saare methods ke total ka percent, 1 decimal tak.

Columns, isi order mein: `payment_method`, `orders`, `revenue`, `pct_of_total`.

Sort: `revenue` descending.
@hint
Normal `GROUP BY o.payment_method` with `SUM(oi.quantity * oi.unit_price)`, aur total ke liye usi aggregate pe window: `SUM(SUM(oi.quantity * oi.unit_price)) OVER ()`. Andar wala SUM group ka, bahar wala grouped rows ka.
@solution
SELECT o.payment_method,
       COUNT(DISTINCT o.order_id)       AS orders,
       SUM(oi.quantity * oi.unit_price) AS revenue,
       ROUND(100.0 * SUM(oi.quantity * oi.unit_price)
             / SUM(SUM(oi.quantity * oi.unit_price)) OVER (), 1) AS pct_of_total
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
WHERE o.status = 'delivered'
GROUP BY o.payment_method
ORDER BY revenue DESC;
:::

::: sql sql-08-12
@schema shop
@prompt
Har category ka **best-selling product** (delivered orders mein sabse zyada units). Do products tie karein toh **dono** dikhao.

- Units = `order_items.quantity` ka total, sirf `delivered` orders.
- Category = product ki seedhi category (jaise Mobiles, Men), parent nahi.

Columns, isi order mein: `category_name`, `product_name`, `units`.

Sort: `category_name` ascending, phir `product_name` ascending.

Check: Accessories mein Airdopes 141 aur USB-C Cable 1m dono 7 units pe hain, aur Men mein 511 Slim Jeans aur Cotton Kurta dono 3 pe. Dono categories ki do-do rows aani chahiye.
@hint
Ek hi query mein GROUP BY aur window: `GROUP BY p.category_id, p.product_id, p.product_name`, aur `RANK() OVER (PARTITION BY p.category_id ORDER BY SUM(oi.quantity) DESC)`. Usko CTE mein rakho, bahar `WHERE rnk = 1` aur `categories` se naam. ROW_NUMBER tie ko kaat dega.
@solution
WITH sold AS (
  SELECT p.category_id,
         p.product_name,
         SUM(oi.quantity) AS units,
         RANK() OVER (PARTITION BY p.category_id
                      ORDER BY SUM(oi.quantity) DESC) AS rnk
  FROM order_items oi
  JOIN orders o   ON o.order_id = oi.order_id
  JOIN products p ON p.product_id = oi.product_id
  WHERE o.status = 'delivered'
  GROUP BY p.category_id, p.product_id, p.product_name
)
SELECT c.category_name, s.product_name, s.units
FROM sold s
JOIN categories c ON c.category_id = s.category_id
WHERE s.rnk = 1
ORDER BY c.category_name, s.product_name;
:::

::: sql sql-08-13
@schema school
@prompt
`school` mein scholarship committee ko woh students chahiye jinka **average score top 30%** mein hai.

- Average sirf graded scores ka (NULL score ignore). Jinka ek bhi graded score nahi, woh ginti mein nahi.
- `top_fraction` = `CUME_DIST()` jab students ko average ke **descending** order mein rakho, yaani "kitne fraction students mera average ya usse zyada rakhte hain". Top 30% = `top_fraction <= 0.3`.
- Output mein average 1 decimal tak aur `top_fraction` 2 decimals tak round.

Columns, isi order mein: `name`, `avg_score`, `top_fraction`.

Sort: `avg_score` descending, tie ho toh `name` ascending.
@hint
Pehla CTE: har student ka `AVG(score)` (GROUP BY, `WHERE score IS NOT NULL`). Doosra CTE: `CUME_DIST() OVER (ORDER BY avg_score DESC)`. Bahar filter `<= 0.3`. Rank unrounded average pe karo, round sirf output mein.
@solution
WITH avg_scores AS (
  SELECT s.student_id,
         s.name,
         AVG(e.score) AS avg_score
  FROM students s
  JOIN enrollments e ON e.student_id = s.student_id
  WHERE e.score IS NOT NULL
  GROUP BY s.student_id, s.name
),
ranked AS (
  SELECT name,
         avg_score,
         CUME_DIST() OVER (ORDER BY avg_score DESC) AS cd
  FROM avg_scores
)
SELECT name,
       ROUND(avg_score, 1) AS avg_score,
       ROUND(cd, 2)        AS top_fraction
FROM ranked
WHERE cd <= 0.3
ORDER BY avg_score DESC, name;
:::

::: sql sql-08-14
@schema shop
@prompt
Har customer ke liye uska **sabse bada delivered order**, aur woh order uske kul delivered spend ka kitna hissa hai. Isse pata chalta hai kaun "ek bada purchase" wala customer hai aur kaun regular.

- Order value = us order ki line items ka `quantity * unit_price` total; sirf `delivered` orders.
- Sirf woh customers jinke **kam se kam 2** delivered orders hain.
- Do orders ki value same ho toh chhota `order_id`.
- `customer_total` = customer ke saare delivered orders ka total. `pct_of_spend` = `100 * order_value / customer_total`, 1 decimal.

Columns, isi order mein: `customer_id`, `name`, `order_id`, `order_value`, `customer_total`, `pct_of_spend`.

Sort: `pct_of_spend` descending, tie ho toh `customer_id` ascending.
@hint
CTE 1: har delivered order ki value (`GROUP BY customer_id, order_id`). CTE 2: usi pe teen windows, sab `PARTITION BY customer_id`: `SUM(order_value)` (total), `COUNT(*)` (orders), aur `ROW_NUMBER() ... ORDER BY order_value DESC, order_id`. Bahar `rn = 1 AND orders >= 2`.
@solution
WITH order_values AS (
  SELECT o.customer_id,
         o.order_id,
         SUM(oi.quantity * oi.unit_price) AS order_value
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  WHERE o.status = 'delivered'
  GROUP BY o.customer_id, o.order_id
),
ranked AS (
  SELECT customer_id,
         order_id,
         order_value,
         SUM(order_value) OVER (PARTITION BY customer_id) AS customer_total,
         COUNT(*)         OVER (PARTITION BY customer_id) AS delivered_orders,
         ROW_NUMBER() OVER (PARTITION BY customer_id
                            ORDER BY order_value DESC, order_id) AS rn
  FROM order_values
)
SELECT c.customer_id,
       c.name,
       r.order_id,
       r.order_value,
       r.customer_total,
       ROUND(100.0 * r.order_value / r.customer_total, 1) AS pct_of_spend
FROM ranked r
JOIN customers c ON c.customer_id = r.customer_id
WHERE r.rn = 1
  AND r.delivered_orders >= 2
ORDER BY pct_of_spend DESC, c.customer_id;
:::

::: quiz
@q `employees` mein 28 rows hain. `SELECT dept_id, AVG(salary) OVER (PARTITION BY dept_id) FROM employees;` kitni rows dega?
@options
- 8 (har department + NULL group ki ek)
- 7
- 28
- Error, GROUP BY chahiye
@answer 3
@explain Window function rows collapse nahi karta: jitni rows andar, utni bahar. Har row ke saath uske department ka average. GROUP BY dept_id hota toh har group ki ek row bachti.
:::

::: quiz
@q Salaries (desc): 500, 400, 400, 300. `RANK()` aur `DENSE_RANK()` ke values kya honge?
@options
- RANK: 1, 2, 2, 3 · DENSE_RANK: 1, 2, 2, 4
- RANK: 1, 2, 2, 4 · DENSE_RANK: 1, 2, 2, 3
- RANK: 1, 2, 3, 4 · DENSE_RANK: 1, 2, 2, 3
- Dono: 1, 2, 2, 3
@answer 2
@explain RANK tie ke baad gap chhodta hai (do log 2 pe, agla 4). DENSE_RANK gap nahi chhodta (agla 3). ROW_NUMBER hota toh 1, 2, 3, 4.
:::

::: quiz
@q `SELECT name FROM employees WHERE ROW_NUMBER() OVER (ORDER BY salary DESC) <= 3;` kya hoga?
@options
- Top 3 earners aayenge
- Error: window function WHERE mein allowed nahi
- Saari rows aayengi
- Sirf pehli row
@answer 2
@explain WHERE window functions se pehle chalta hai, toh row number tab tak bana hi nahi. Number CTE ya derived table mein banao aur bahar `WHERE rn <= 3` lagao. Kuch warehouses mein `QUALIFY` hai, SQLite / MySQL / Postgres mein nahi.
:::

::: quiz
@q "Har department ke top 3 salary levels ke saare log" (ties ke saath, 3 alag salaries tak). Kaunsa function?
@options
- `ROW_NUMBER()`
- `RANK()`
- `DENSE_RANK()`
- `NTILE(3)`
@answer 3
@explain DENSE_RANK alag values ko 1, 2, 3 deta hai bina gap ke, toh `<= 3` = top 3 distinct salaries ke saare log. ROW_NUMBER exactly 3 rows deta, ties kaat ke. RANK gaps ki wajah se teesri salary level miss kar sakta hai.
:::

::: quiz
@q `SELECT name, SUM(salary) OVER (ORDER BY salary DESC) FROM employees WHERE dept_id = 3;` mein har row pe kya aayega?
@options
- Poore department ka total, har row pe same
- Running total: ab tak ki rows ka sum (same salary wale ek saath)
- Error, PARTITION BY chahiye
- Har row ki apni salary
@answer 2
@explain Aggregate window mein ORDER BY daalte hi default frame "shuru se current row tak (aur uske peers)" ban jaata hai, yaani running total. Group total chahiye toh ORDER BY hatao. Frames ki detail chapter 9 mein.
:::

::: quiz
@q 10 rows pe `NTILE(4)` lagaya. Buckets ke size kya honge?
@options
- 3, 3, 2, 2
- 2, 2, 3, 3
- 2, 2, 2, 4
- 3, 2, 3, 2
@answer 1
@explain 10 / 4 = 2 remainder 2. Remainder pehle buckets mein ek ek extra ke roop mein jaata hai: 3, 3, 2, 2. NTILE rows ginta hai, toh same value wali rows alag buckets mein ja sakti hain.
:::

::: quiz
@q HR mein sirf 2 alag salaries hain. `SELECT MAX(salary) FROM (SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) dr FROM employees WHERE dept_id = 5) t WHERE dr = 3;` kya dega?
@options
- 0 rows
- Ek row, value NULL
- Ek row, sabse kam salary
- Error
@answer 2
@explain `dr = 3` wali koi row nahi, lekin bahar `MAX()` ek aggregate hai jo khaali input pe bhi ek row deta hai, value NULL. "Nth highest exist na kare toh NULL" wale LeetCode questions isi trick pe chalte hain.
:::

::: quiz
@q Course 101 mein Faizan aur Gauri dono ke 92 hain. `RANK() OVER (ORDER BY score DESC, name)` dono ko kya dega?
@options
- Dono ko 2
- Faizan 2, Gauri 3
- Dono ko 3
- Error, RANK mein do columns allowed nahi
@answer 2
@explain ORDER BY mein `name` jodne se dono rows ab tie nahi rahin, toh RANK unhe alag number deta hai. RANK / DENSE_RANK mein tie-breaker sirf tab daalo jab tie ko todna hi ho; ROW_NUMBER mein hamesha daalo.
:::

::: card
@q Window function aur GROUP BY mein kya farak hai?
@a GROUP BY rows ko collapse karta hai: har group ki ek row, baaki columns gayab. Window function (`func() OVER (PARTITION BY ...)`) wahi group-level calculation karta hai lekin har input row bachi rehti hai, result ek naye column mein. Isliye "har employee ke saath department average / total / rank" bina JOIN ke ek query mein ho jaata hai.
:::

::: card
@q ROW_NUMBER, RANK aur DENSE_RANK mein kya farak hai? Kab kaunsa?
@a Teeno OVER ke ORDER BY ke hisaab se number dete hain. ROW_NUMBER hamesha unique (1, 2, 3, 4), tie ka faisla tie-breaker se: exactly N rows, dedupe, latest per group. RANK tie ko same number aur baad mein gap (1, 2, 2, 4): competition style. DENSE_RANK tie ko same, gap nahi (1, 2, 2, 3): Nth highest value, top N salary levels.
:::

::: card
@q Window function WHERE mein kyun nahi likh sakte? Filter kaise karoge?
@a Logical order: FROM → WHERE → GROUP BY → HAVING → window functions → SELECT → ORDER BY → LIMIT. WHERE chalte waqt window ka result bana hi nahi. Fix: CTE ya derived table mein window column banao (`... AS rn`), bahar `WHERE rn <= N`. Snowflake / BigQuery / DuckDB mein `QUALIFY` hai, SQLite / MySQL / Postgres mein nahi.
:::

::: card
@q Top N per group kaise nikaaloge? Ties ka kya?
@a CTE mein `ROW_NUMBER/RANK/DENSE_RANK() OVER (PARTITION BY group ORDER BY metric DESC) AS r`, bahar `WHERE r <= N`. Pehle clarify karo: exactly N rows chahiye (ROW_NUMBER + pakka tie-breaker), ties ke saath competition rank (RANK, N se zyada rows aa sakti hain), ya top N distinct values ke saare log (DENSE_RANK). Bahut bade data pe Postgres mein LATERAL join + index alternative hai.
:::

::: card
@q Nth highest salary window function se kaise, aur exist na kare toh?
@a `SELECT MAX(salary) FROM (SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS dr FROM employees) t WHERE dr = N`. DENSE_RANK kyunki Nth distinct value chahiye. Bahar ka MAX duplicates ko ek value banata hai aur koi row na mile toh NULL deta hai (khaali result nahi). Per department: `PARTITION BY dept_id` + `GROUP BY dept_id`, aur saare departments chahiye toh LEFT JOIN with `dr = N` ON mein.
:::

::: card
@q Duplicates hatao, har group ki latest row rakho. Kaise?
@a `ROW_NUMBER() OVER (PARTITION BY key ORDER BY updated_at DESC, id DESC) AS rn` aur `rn = 1` rakho. Delete karna ho toh `DELETE FROM t WHERE id IN (SELECT id FROM (... rn ...) x WHERE rn > 1)`; MySQL mein extra derived table zaroori (error 1093). MAX(updated_at) wala purana tareeka same timestamp ki do rows dono rakh leta hai, ROW_NUMBER exactly ek.
:::

::: card
@q PARTITION BY aur OVER ke andar ka ORDER BY kya karte hain? Output sort hota hai?
@a PARTITION BY rows ko groups mein baantta hai (GROUP BY jaisa, collapse ke bina); har group mein function alag se chalta hai, NULL bhi ek group. OVER ka ORDER BY sirf function ke liye order tay karta hai (ranking, running total). Output ka order sirf query ka aakhri ORDER BY decide karta hai.
:::

::: card
@q Aggregate window mein ORDER BY daalne se kya badalta hai?
@a Bina ORDER BY: frame = poora partition, toh `SUM(x) OVER (PARTITION BY g)` har row pe group total. ORDER BY ke saath default frame "partition ki shuruaat se current row tak, peers samet" ban jaata hai, toh woh running total ho jaata hai, aur same value wali rows ek saath judti hain. Group total ke liye aggregate window mein ORDER BY mat likho; running totals aur frames chapter 9 mein.
:::

::: card
@q `SUM(SUM(x)) OVER ()` ka kya matlab hai?
@a Grouped query mein window function GROUP BY ke baad chalta hai. Andar wala `SUM(x)` har group ka aggregate hai, bahar wala `SUM(...) OVER ()` saare grouped rows ka grand total. Isse "har group ka share" (`100.0 * SUM(x) / SUM(SUM(x)) OVER ()`) aur "groups ki rank" (`RANK() OVER (ORDER BY SUM(x) DESC)`) ek hi query mein, bina CTE ke.
:::

::: card
@q NTILE kaise kaam karta hai, aur uska gotcha kya hai?
@a `NTILE(n)` ordered rows ko n lagbhag barabar buckets mein baantta hai; rows divide na hon toh pehle buckets ko ek extra (10 rows, NTILE(4) = 3, 3, 2, 2). Gotcha: woh rows ginta hai, values nahi, toh same value wali do rows alag buckets mein ja sakti hain. Tie-safe percentile chahiye toh PERCENT_RANK ya CUME_DIST pe threshold lagao.
:::

::: card
@q PERCENT_RANK aur CUME_DIST mein kya farak hai?
@a PERCENT_RANK = `(rank − 1) / (rows − 1)`, 0 se 1 tak; pehli row hamesha 0. CUME_DIST = (meri value tak ki rows, peers samet) / kul rows, `>0` se 1 tak. Dono ties ko same value dete hain. "Top 10%" ke liye `CUME_DIST() OVER (ORDER BY metric DESC) <= 0.1` natural hai.
:::

::: card
@q ROW_NUMBER ke ORDER BY mein tie-breaker kyun zaroori hai, aur RANK mein kyun nahi daalna?
@a Bina unique tie-breaker ke ROW_NUMBER same values ko kis order mein number dega, iski koi guarantee nahi; result run to run badal sakta hai (dedupe mein kabhi ek row, kabhi doosri). Isliye aakhir mein id jodo. RANK / DENSE_RANK ka maqsad hi ties ko same number dena hai; wahan tie-breaker daala toh ties toot jaati hain aur woh ROW_NUMBER ban jaata hai. Shared WINDOW clause mein yeh galti common hai.
:::

::: card
@q Window functions performance ke hisaab se kaise hain?
@a Har distinct OVER spec ke liye engine partition + order mein sort karta hai (O(n log n)); same spec wale functions ek sort share karte hain, aur `(partition_col, order_col)` index sort bacha sakta hai. Yeh ek pass hai, jabki self-join ya correlated subquery se rank nikaalna O(n²) tak ja sakta hai. Top-N mein window poori table rank karta hai phir filter; bahut saare groups aur chhota N ho toh Postgres LATERAL + index tez ho sakta hai.
:::
