# CTEs (incl. recursive)

[Chapter 4](#/topic/sql-04) mein subqueries ne bahut kaam kiya, lekin teen level nesting ke baad query andar se bahar padhni padti thi: pehle sabse andar wala bracket, phir uske bahar wala, phir aur bahar. **CTE (Common Table Expression)** isi ko seedha karta hai. Har step ko ek **naam** do, upar `WITH` mein likho, aur neeche final query un naamon ko table ki tarah use kare. Query upar se neeche padhi jaati hai, ek pipeline ki tarah.

Doosra hissa zyada powerful hai: **recursive CTE**, yaani aisi query jo khud ko refer karti hai. Plain SQL mein "poori reporting chain, chahe 10 level gehri ho", "category ka poora breadcrumb" ya "1 se 14 January tak har date, chahe data ho ya na ho" isi se nikalte hain. Interviews mein org chart wala sawaal iska sabse common roop hai.

::: note
Playground **SQLite** hai, aur `WITH` aur `WITH RECURSIVE` dono support karta hai. SQLite mein `RECURSIVE` keyword optional hai, lekin hum hamesha likhenge: MySQL aur Postgres mein recursive CTE ke liye zaroori hai (SQL Server mein ulta, wahan likhna error hai). Window functions abhi bhi nahi; woh [chapter 8](#/topic/sql-08) mein.
:::

## Subquery ko naam do: WITH

Sawaal: "Har department ka average **total compensation** (salary + bonus) nikaalo, aur sirf woh departments dikhao jinka average poori company ke average se upar hai." CEO aur contractor (NULL department) ko dono jagah bahar rakho.

Chapter 4 ke tareeke se, derived tables ke saath:

```sql
SELECT d.dept_name, ROUND(t.avg_comp) AS avg_comp
FROM (
  SELECT dept_id, AVG(comp) AS avg_comp
  FROM (
    SELECT dept_id, salary + COALESCE(bonus, 0) AS comp
    FROM employees
    WHERE dept_id IS NOT NULL
  ) AS c
  GROUP BY dept_id
) AS t
JOIN departments d ON d.dept_id = t.dept_id
WHERE t.avg_comp > (SELECT AVG(salary + COALESCE(bonus, 0))
                    FROM employees
                    WHERE dept_id IS NOT NULL)
ORDER BY t.avg_comp DESC;
```

Chalti hai, lekin padhne ke liye beech se shuru karna padta hai, aur `salary + COALESCE(bonus, 0)` do baar likha hai. Kal formula badla (bonus ka sirf aadha gino) toh do jagah badalna padega. Ab wahi query CTEs se:

```sql
WITH comp AS (                       -- step 1: one row per employee with total comp
  SELECT dept_id, salary + COALESCE(bonus, 0) AS comp
  FROM employees
  WHERE dept_id IS NOT NULL
),
dept_comp AS (                       -- step 2: average per department
  SELECT dept_id, AVG(comp) AS avg_comp
  FROM comp
  GROUP BY dept_id
)
SELECT d.dept_name, ROUND(dc.avg_comp) AS avg_comp
FROM dept_comp dc
JOIN departments d ON d.dept_id = dc.dept_id
WHERE dc.avg_comp > (SELECT AVG(comp) FROM comp)   -- comp reused, no copy-paste
ORDER BY dc.avg_comp DESC;
```

| dept_name | avg_comp |
|---|---|
| Product | 157667.0 |
| Engineering | 133200.0 |

Company average ~121808 hai; Sales (116000) aur Finance (117000) thode neeche reh gaye. Dono queries ka result same hai. Farak sirf padhne mein hai: CTE wali upar se neeche ek kahani hai: "pehle har employee ka comp, phir department ka average, phir filter."

### Anatomy

```sql
WITH cte_name AS (          -- a name, then the query in brackets
  SELECT ...
)
SELECT ... FROM cte_name;   -- the main query uses it like a table
```

- `WITH` ek baar likhte hain. Uske baad ek ya zyada CTEs, **comma** se alag.
- Har CTE ek poori SELECT hai, bracket mein. Andar JOIN, GROUP BY, subquery, UNION, sab chalta hai.
- Aakhri CTE ke baad **comma nahi**, seedha main query. CTE ki zindagi sirf us ek statement tak hai; agli query mein `comp` naam ki koi cheez nahi hai.
- Column ke naam CTE ke naam ke saath bhi de sakte ho: `WITH dept_comp(dept_id, avg_comp) AS (SELECT dept_id, AVG(comp) FROM comp GROUP BY dept_id)`. Andar alias likhna zyada common hai, lekin recursive CTEs mein yeh list bahut kaam aati hai.

Java mein socho: nested subquery aisa hai jaise ek hi line mein `report(filter(average(map(employees))))`. CTE wahi hai jo tum code review mein bologe: "beech ki values ko meaningful naam wale local variables mein nikaalo."

::: tip
Teen sabse common syntax errors: (1) har CTE ke aage `WITH` dobara likhna (`WITH a AS (...), WITH b AS (...)` galat hai, doosra `WITH` hatao), (2) aakhri CTE ke baad comma chhod dena, (3) CTE aur main query ke beech `;` laga dena. Semicolon ke baad CTE khatam ho jaata hai aur main query ko `comp` milta hi nahi.
:::

## Ek ke baad ek: CTE pipeline

Har CTE apne se **pehle** wale CTEs ko use kar sakta hai, toh lambi query chhote, test karne laayak steps mein toot jaati hai. Upar `dept_comp` ne `comp` use kiya. Debug karne ka tareeka bhi seedha hai: main query ki jagah `SELECT * FROM comp` likho, step 1 check karo, phir step 2.

Order ka rule: CTEs dependency order mein likho. Postgres aur MySQL mein ek normal (non-recursive) CTE sirf apne se **upar** wale CTEs ko dekh sakta hai; neeche wale ko refer kiya toh error. SQLite yahan lenient hai aur order ki parwah nahi karta, lekin us pe bharosa mat karo.

### Ek CTE, do baar

Derived table ki sabse badi kami: ek hi intermediate result do jagah chahiye toh query copy-paste karni padti hai. CTE ek baar define, jitni baar chaho use. "Kis manager ki team sabse badi hai (direct reports)?"

```sql
WITH team AS (
  SELECT manager_id, COUNT(*) AS reports
  FROM employees
  WHERE manager_id IS NOT NULL
  GROUP BY manager_id
)
SELECT e.first_name, t.reports
FROM team t
JOIN employees e ON e.emp_id = t.manager_id
WHERE t.reports = (SELECT MAX(reports) FROM team)    -- team used a second time
ORDER BY e.first_name;
```

| first_name | reports |
|---|---|
| Ananya | 5 |
| Rajesh | 5 |

`team` FROM mein bhi hai aur scalar subquery mein bhi. Tie aaya toh dono aaye, kyunki hum MAX se compare kar rahe hain, `LIMIT 1` nahi.

### CTE ka self-join: aaj vs kal

Doosra classic use: CTE ko **khud se** join karna. `activity` database mein "kaunse din total sales (dono stores milake) pichle din se 20% se zyada uchhli?"

```sql
WITH daily AS (
  SELECT sale_date, SUM(amount) AS total
  FROM daily_sales
  GROUP BY sale_date
)
SELECT cur.sale_date, cur.total, prev.total AS prev_total
FROM daily cur
JOIN daily prev ON prev.sale_date = date(cur.sale_date, '-1 day')
WHERE cur.total > prev.total * 1.2
ORDER BY cur.sale_date;
```

| sale_date | total | prev_total |
|---|---|---|
| 2025-01-05 | 133000 | 55200 |
| 2025-01-11 | 127800 | 44000 |

`daily` do aliases (`cur`, `prev`) ke saath do baar aaya, bilkul chapter 3 ke self join jaisa. Ab result dhyan se dekho: dono "jumps" fake hain. 4 aur 10 January ko Indiranagar ka data hai hi nahi, toh un dino ka total sirf Koramangala ka tha. Missing din data mein dikhte nahi, kyunki jo row hai hi nahi woh GROUP BY mein kaise aayegi? Unhe pakadne ke liye pehle "har din" ki list chahiye, aur woh recursive CTE se banti hai (neeche).

Real interviews mein "pichli row se compare" wale sawaal ab `LAG()` se hote hain ([chapter 9](#/topic/sql-09)). Lekin self-join wala tareeka zaroor aana chahiye: kabhi kabhi "pichla **calendar** din" chahiye, "pichli **row**" nahi, aur dono ka farak yahi missing din hain.

## CTE ke rules jo galti karwaate hain

- **Scope ek statement.** Do alag queries mein same CTE chahiye toh dono mein likho, ya view banao.
- **Naam table ko chhupa deta hai.** `WITH employees AS (SELECT 1 AS emp_id) SELECT COUNT(*) FROM employees` 1 deta hai, 28 nahi. CTE ka naam asli table jaisa mat rakho.
- **CTE ke andar ORDER BY bekaar hai** (jab tak saath mein LIMIT na ho). Final order ki guarantee sirf main query ka ORDER BY deta hai.
- **CTE sirf SELECT ke liye nahi.** `WITH ... DELETE`, `WITH ... UPDATE`, `WITH ... INSERT` bhi chalte hain:

```sql
WITH low_paid AS (
  SELECT emp_id FROM employees WHERE salary < 60000
)
DELETE FROM employee_projects
WHERE emp_id IN (SELECT emp_id FROM low_paid);
```

Postgres ek kadam aage hai: **data-modifying CTE**. CTE ke andar hi `DELETE ... RETURNING *` likho aur main query un deleted rows ko kahin aur `INSERT` kar de. "Purane orders archive table mein shift karo aur original se hatao" ek hi atomic statement mein ho jaata hai. MySQL aur SQLite mein yeh nahi hai.

## CTE vs subquery vs view vs temp table

| | Derived table / subquery | CTE | View | Temp table |
|---|---|---|---|---|
| Kitni der zinda | us query tak | us statement tak | permanent (jab tak DROP na karo) | session / transaction tak |
| Naam se reuse | nahi, copy-paste | haan, usi statement mein | haan, har query mein | haan, us session mein |
| Recursion | nahi | haan | recursive CTE ke andar se | nahi |
| Index bana sakte ho | nahi | nahi | nahi (materialized view pe haan) | haan |
| Kab | ek chhota step | ek query ke multi-step logic ke liye | shared, baar baar ka logic (reporting) | bada intermediate result, kai statements mein, index chahiye |

### Kya CTE fast hota hai?

Seedha jawab: **CTE readability ka tool hai, speed ka nahi.** Optimizer ke paas do raaste hain:

1. **Inline / merge**: CTE ka text main query mein ghol do, jaise derived table. Phir filters andar tak push hote hain aur indexes use hote hain.
2. **Materialize**: CTE ek baar chala ke result ek temporary table mein rakh lo, phir har reference wahan se padho. CTE mehenga hai aur 3 baar use hua toh achha; lekin outer query ka `WHERE id = 5` andar nahi jaata, toh shayad poori table scan hui.

DB ke hisaab se:

- **PostgreSQL 11 tak** har CTE materialize hota tha ("optimization fence"). Purane blog posts mein "CTE slow hai" isi wajah se likha milta hai. **Postgres 12 se** jo CTE ek hi baar use hua aur side-effect free hai, woh inline hota hai. Control chahiye toh `WITH x AS MATERIALIZED (...)` ya `AS NOT MATERIALIZED (...)`.
- **MySQL 8.0** (jahan CTEs pehli baar aaye) derived tables ki tarah merge ya materialize karta hai, cost dekh ke.
- **SQL Server** CTE ko inline hi karta hai. Teen baar refer kiya toh mehenga CTE teen baar chal sakta hai; wahan reuse ke liye temp table better hai.
- **SQLite** cost dekh ke decide karta hai, aur Postgres jaise `AS MATERIALIZED` / `AS NOT MATERIALIZED` hints leta hai.

::: interview
"CTE vs temp table" ka jawab: "CTE ek statement ke andar naam wala step hai. Engine use inline ya materialize kar sakta hai, toh performance subquery jaisi hi hoti hai. Temp table tab leta hoon jab intermediate result bada ho, kai statements mein chahiye, ya us pe index chahiye. Aur Postgres 12 se pehle CTE ek optimization fence tha, ab nahi."
:::

## Recursive CTE: query jo khud ko bulaaye

Ab asli magic. Ek recursive CTE ke teen hisse hote hain:

```sql
WITH RECURSIVE nums(n) AS (
  SELECT 1                 -- 1. anchor: the starting rows
  UNION ALL                -- 2. glue
  SELECT n + 1             -- 3. recursive member: builds new rows from the previous ones
  FROM nums                --    refers to itself
  WHERE n < 5              --    stop condition
)
SELECT n FROM nums;
```

Result: 1, 2, 3, 4, 5. Engine isse aise chalata hai:

| Round | Working table (pichle round ki nayi rows) | Recursive member ne kya banaya | Result ab tak |
|---|---|---|---|
| 0 | anchor chala: {1} | — | 1 |
| 1 | {1} | 1 + 1 = 2 | 1, 2 |
| 2 | {2} | 3 | 1, 2, 3 |
| 3 | {3} | 4 | 1 … 4 |
| 4 | {4} | 5 | 1 … 5 |
| 5 | {5} | `WHERE 5 < 5` false, **0 rows** | ruk gaya |

Do baatein pakdo:

- Recursive member har round mein **sirf pichle round ki nayi rows** dekhta hai, poora result nahi. "nums" ka matlab har round mein "abhi abhi bani rows" hai.
- Loop tab rukta hai jab ek round **zero** nayi rows de. Stop condition isliye hai.

DSA wali BFS yaad karo. Yeh bilkul queue wala loop hai:

```java nocheck
Deque<Row> work = new ArrayDeque<>(anchorRows());   // round 0
List<Row> result = new ArrayList<>(work);
while (!work.isEmpty()) {
    List<Row> fresh = recursiveMember(work);       // only uses last round's rows
    result.addAll(fresh);                          // UNION ALL: keep everything
    work = new ArrayDeque<>(fresh);                // empty round -> loop ends
}
```

### Recursive CTE ke rules

1. **Anchor pehle, phir `UNION ALL`, phir recursive member.** Anchor khud ko refer nahi karta.
2. Recursive member mein CTE ka naam **ek hi baar**, FROM/JOIN mein. Doosri tables aur doosre CTEs ke saath join bilkul theek hai.
3. Recursive member mein **aggregate, GROUP BY, DISTINCT** zyada tar DBs mein allowed nahi (SQLite, Postgres, MySQL teeno mana karte hain). Ginti aur sum bahar wali query mein karo.
4. **Column types anchor se tay hote hain.** Yeh string path banate waqt kaatta hai. MySQL mein anchor `first_name` (jaise `VARCHAR(20)`) se shuru hua toh lamba hota path strict mode mein "Data too long" error deta hai, aur non-strict mode mein chupchaap kat jaata hai. Postgres types mismatch ka error deta hai. Fix: anchor mein hi `CAST(first_name AS CHAR(1000))` (MySQL) ya `first_name::text` (Postgres). SQLite dynamic typing ki wajah se yahan nahi atakta.
5. `WITH RECURSIVE` poori WITH list pe lagta hai. Usi list mein normal CTEs bhi likh sakte ho (exercise 7 mein yahi hoga).

::: warn
**Stop condition bhoole toh infinite loop.** `WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM nums) SELECT n FROM nums;` SQLite mein kabhi khatam nahi hogi (tab ko band karna padega). Bahar `LIMIT 3` lagao toh SQLite 3 rows banake ruk jaata hai, lekin har DB aisa nahi karta. Safety nets: MySQL `cte_max_recursion_depth` (default **1000**) pe error deta hai, SQL Server `MAXRECURSION` (default **100**) pe, aur Postgres tab tak chalta hai jab tak memory ya `statement_timeout` na ruke. Hamesha recursive member mein stop condition likho (`WHERE n < 100`, `WHERE lvl < 10`), aur graph mein cycle ho sakta hai toh cycle check bhi (neeche).
:::

## Series banana: numbers aur dates

Recursive CTE ka pehla practical use: aisi list banana jo kisi table mein hai hi nahi. Upar wale fake jumps yaad hain? Missing din pakadne ke liye pehle "har din" chahiye.

```sql
WITH RECURSIVE days(d) AS (
  SELECT '2025-01-10'
  UNION ALL
  SELECT date(d, '+1 day') FROM days WHERE d < '2025-01-16'
)
SELECT days.d AS day,
       COUNT(DISTINCT l.user_id) AS active_users
FROM days
LEFT JOIN logins l ON DATE(l.login_time) = days.d
GROUP BY days.d
ORDER BY days.d;
```

| day | active_users |
|---|---|
| 2025-01-10 | 2 |
| 2025-01-11 | 2 |
| 2025-01-12 | 2 |
| 2025-01-13 | 2 |
| 2025-01-14 | 2 |
| 2025-01-15 | 0 |
| 2025-01-16 | 0 |

15 aur 16 January ko koi login nahi hua, phir bhi woh rows aayi, kyunki list `days` se aa rahi hai, `logins` se nahi. Yeh pattern yaad rakho: **"calendar" CTE + LEFT JOIN + COUNT(column) ya COALESCE.** Reports mein "zero wale din bhi dikhao" isi se hota hai. Dhyan do: `COUNT(DISTINCT l.user_id)`, `COUNT(*)` nahi, warna khaali din bhi 1 ginte (chapter 3 ka LEFT JOIN wala trap).

Dates SQLite mein text hain (`'YYYY-MM-DD'`), toh `d < '2025-01-16'` string comparison hai, jo is format mein sahi chalta hai. MySQL mein `d + INTERVAL 1 DAY`, Postgres mein `d + 1` (date type pe). Postgres mein seedha `generate_series('2025-01-10'::date, '2025-01-16', interval '1 day')` bhi hai; MySQL aur SQLite ke core mein aisa koi function nahi, wahan recursive CTE hi raasta hai.

Numbers ki series ke kaam: missing IDs (1 se MAX(id) tak, EXCEPT existing), "0 se N transactions wale kitne visits" jaise buckets jinme zero wale bhi chahiye, ya har row ko N baar repeat karna (quantity 3 wali order line ko 3 rows mein todna).

## Hierarchy mein neeche: org chart

`employees.manager_id` ek **adjacency list** hai: har row apne parent ki taraf point karti hai. Chapter 3 mein har level ke liye ek self join lagta tha. Recursive CTE kitne bhi levels utaar deta hai. Priya (VP Engineering, `emp_id = 2`) ki poori team, indentation ke saath:

```sql
WITH RECURSIVE org AS (
  SELECT emp_id, first_name, 0 AS lvl, first_name AS path
  FROM employees
  WHERE emp_id = 2                                  -- anchor: the root
  UNION ALL
  SELECT e.emp_id, e.first_name, o.lvl + 1,
         o.path || ' > ' || e.first_name           -- carry the path down
  FROM employees e
  JOIN org o ON e.manager_id = o.emp_id            -- children of last round's rows
)
SELECT substr('            ', 1, lvl * 4) || first_name AS org_chart, path
FROM org
ORDER BY path;
```

| org_chart | path |
|---|---|
| Priya | Priya |
| &nbsp;&nbsp;&nbsp;&nbsp;Aditya | Priya > Aditya |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Diya | Priya > Aditya > Diya |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Ishaan | Priya > Aditya > Ishaan |
| &nbsp;&nbsp;&nbsp;&nbsp;Ananya | Priya > Ananya |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Anjali | Priya > Ananya > Anjali |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Arjun | Priya > Ananya > Arjun |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Kavya | Priya > Ananya > Kavya |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Rohan | Priya > Ananya > Rohan |
| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Sneha | Priya > Ananya > Sneha |
| &nbsp;&nbsp;&nbsp;&nbsp;Farhan | Priya > Farhan |

Round 0 mein Priya, round 1 mein uske 3 direct reports (Ananya, Aditya, Farhan), round 2 mein unke reports, round 3 mein koi nahi, toh loop khatam. Teen tricks jo har hierarchy query mein kaam aati hain:

- **`lvl` column**: anchor mein 0, har round +1. Isse depth milti hai, aur "sirf 2 level tak" chahiye toh recursive member mein `WHERE o.lvl < 2`.
- **`path` column**: parent ka path + apna naam. Is path pe sort karo toh har manager ke turant neeche uski team aati hai (depth-first display). Real systems mein naam ki jagah zero-padded ids (`'0002/0011/0013'`) rakhte hain, kyunki naam repeat ho sakte hain aur "Ann" "Ann > ..." aur "Anna" ka order gadbad kar sakta hai.
- **Root ki info neeche carry karna**: anchor mein jo column daloge (root ka naam, root ki id), woh har descendant tak bina join ke pahunchega. Exercise 9 isi pe hai.

Poori company ka tree chahiye toh anchor `WHERE manager_id IS NULL` (sirf Rajesh); chaar levels (0 se 3) niklenge.

## Hierarchy mein upar: manager chain

Direction ulti karo: anchor mein employee, aur har round mein uske **manager** ki row lao. Diya ki reporting line:

```sql
WITH RECURSIVE up AS (
  SELECT emp_id, first_name, manager_id, 0 AS step, first_name AS chain
  FROM employees
  WHERE emp_id = 13
  UNION ALL
  SELECT m.emp_id, m.first_name, m.manager_id, u.step + 1,
         u.chain || ' > ' || m.first_name
  FROM employees m
  JOIN up u ON m.emp_id = u.manager_id          -- note the flipped join
)
SELECT step, emp_id, first_name, chain
FROM up
ORDER BY step;
```

| step | emp_id | first_name | chain |
|---|---|---|---|
| 0 | 13 | Diya | Diya |
| 1 | 11 | Aditya | Diya > Aditya |
| 2 | 2 | Priya | Diya > Aditya > Priya |
| 3 | 1 | Rajesh | Diya > Aditya > Priya > Rajesh |

Neeche jaane mein join tha `e.manager_id = o.emp_id` ("jinka manager main hoon"); upar jaane mein `m.emp_id = u.manager_id` ("jo mera manager hai"). Rajesh ka `manager_id` NULL hai, toh round 4 mein join kuch match nahi karta aur loop khud ruk jaata hai; alag stop condition ki zaroorat nahi padi. Sirf breadcrumb string chahiye toh aakhri row lo: `WHERE manager_id IS NULL`.

::: tip
Direction ka confusion ho toh ek line bolo: "Is round mein mujhe kiski row chahiye: bachchon ki ya parent ki?" Bachche chahiye toh naye table ka `manager_id` = CTE ka `emp_id`. Parent chahiye toh naye table ka `emp_id` = CTE ka `manager_id`.
:::

## Har node ke liye: ancestor–descendant pairs

Ab tak ek root (Priya) se shuru kiya. Sawaal "**har** manager ki total team size (saare levels)" ho toh har manager ke liye alag query nahi chalate. Trick: anchor mein **saare direct edges** daalo, `(manager_id, emp_id)`, aur har round mein descendant ke bachche jodo, manager wahi rakho:

```sql
WITH RECURSIVE reports(manager_id, emp_id) AS (
  SELECT manager_id, emp_id
  FROM employees
  WHERE manager_id IS NOT NULL             -- every direct edge
  UNION ALL
  SELECT r.manager_id, e.emp_id            -- same ancestor, one level deeper
  FROM reports r
  JOIN employees e ON e.manager_id = r.emp_id
)
SELECT manager_id, emp_id
FROM reports
WHERE emp_id IN (11, 12, 13)
ORDER BY emp_id, manager_id;
```

| manager_id | emp_id |
|---|---|
| 1 | 11 |
| 2 | 11 |
| 1 | 12 |
| 2 | 12 |
| 11 | 12 |
| 1 | 13 |
| 2 | 13 |
| 11 | 13 |

Ishaan (12) ke teen ancestors hain: Aditya, Priya, Rajesh. Poori company mein 27 direct edges se **61 pairs** bante hain. Ab yeh ek normal table hai: `GROUP BY manager_id` se har manager ki total team, `JOIN employees` se team ka payroll. Exercise 10 yahi hai.

Is pair-list ko permanently store kar lo toh use **closure table** kehte hain. Hierarchy store karne ke chaar classic tareeke, jo schema design interviews mein poochhe jaate hain:

| Model | Kya store hota hai | Subtree padhna | Node move karna |
|---|---|---|---|
| Adjacency list | har row mein `parent_id` | recursive CTE | ek row update |
| Closure table | har (ancestor, descendant, depth) pair | ek simple JOIN | bahut saari rows badalti hain |
| Materialized path | `'/1/2/11/'` jaisa path column | `LIKE '/1/2/%'` | poore subtree ke paths update |
| Nested sets | har node ke `lft`, `rgt` numbers | `BETWEEN` | aadhi table renumber |

Default adjacency list + recursive CTE rakho. Read-heavy, badi, kam badalne wali trees (product categories) mein closure table ya materialized path achhe hain.

## Cycles aur graphs

Org chart ek **tree** hai: har node ka ek parent, koi loop nahi. Lekin "kaun kisko follow karta hai", flight routes, ya galti se `A.manager = B` aur `B.manager = A` wala data graph hai, aur cycle mein recursive CTE kabhi nahi rukega. Chhota graph inline `VALUES` se banate hain (1 → 2 → 3 → 1 cycle hai, aur 3 → 4):

```sql
WITH RECURSIVE edges(src, dst) AS (
  VALUES (1, 2), (2, 3), (3, 1), (3, 4)
),
walk(node, path) AS (
  SELECT 1, ',1,'
  UNION ALL
  SELECT e.dst, w.path || e.dst || ','
  FROM walk w
  JOIN edges e ON e.src = w.node
  WHERE w.path NOT LIKE '%,' || e.dst || ',%'    -- skip nodes already on this path
)
SELECT node, path FROM walk;
```

| node | path |
|---|---|
| 1 | ,1, |
| 2 | ,1,2, |
| 3 | ,1,2,3, |
| 4 | ,1,2,3,4, |

Path mein visited nodes ki list hai; agla node pehle se path mein hai toh woh edge skip. Commas isliye hain taaki `,1,` aur `,11,` alag rahein. Yeh DSA ke DFS wale `visited` set jaisa hi hai, bas har path ka apna set.

Doosra tareeka: `UNION ALL` ki jagah **`UNION`**. UNION har nayi row ko ab tak ki saari rows se compare karta hai aur duplicate phenk deta hai. `reach(node)` CTE (sirf node column, `SELECT 1 UNION SELECT e.dst FROM reach r JOIN edges e ON e.src = r.node`) 1, 2, 3, 4 deke ruk jaata hai, kyunki round 3 mein phir se aaya `1` duplicate tha. **Lekin** jaise hi row mein `hops` jaisa badalta column aaya, `(1, 0)` aur `(1, 3)` alag rows hain, UNION kuch nahi rokta, aur loop phir infinite. Isliye hops wali query mein depth limit lagao (`WHERE r.hops < 6`), aur shortest hops ke liye bahar `GROUP BY node` + `MIN(hops)`: node 4 tak minimum 3 hops. Yeh BFS ka SQL version hai, bas mehenga, kyunki har path alag row hai.

Postgres 14 se standard ke do helper clauses hain: `CYCLE node SET is_cycle USING path` (cycle khud detect) aur `SEARCH DEPTH FIRST BY node SET ordercol` / `SEARCH BREADTH FIRST BY ...` (order khud). MySQL aur SQLite mein yeh nahi, wahan upar wali path trick.

## Interview angle

**1. "Iss nested query ko readable banao."** Har bracket ko ek naam wala CTE banao, dependency order mein. Saath mein bolo ki performance same rahegi (engine inline karega) aur debugging aasaan ho gayi.

**2. Org chart / "X ke neeche saare log".** Sabse common recursive sawaal. Pehle direction bolo (neeche ya upar), anchor bolo, phir join. Follow-ups: "level bhi do" (`lvl + 1`), "sirf 2 level tak" (`WHERE lvl < 2`), "har manager ki team size" (ancestor–descendant pairs), "data mein cycle ho toh?" (path check ya depth limit).

**3. Missing dates / missing IDs / zero wale din.** Calendar ya number series + LEFT JOIN (ya EXCEPT). "Report mein woh din bhi chahiye jab sale zero thi" ka yahi jawab hai.

**4. Theory.** CTE vs subquery vs temp table, materialization, Postgres 12 ka change, recursion limits (MySQL 1000, SQL Server 100).

::: interview
Recursive CTE whiteboard pe likhne ka template: "Anchor: starting rows. UNION ALL. Recursive member: CTE ko ek baar join karke agla level. Stop: jab koi naya level na mile, ya `lvl < N`. Cycle possible hai toh path mein visited ids." Pehle yeh 4 lines bolo, phir SQL likho. Interviewer ko dikhta hai ki tum mechanism samajhte ho, syntax ratta nahi.
:::

LeetCode pe recursive CTE ke seedhe questions, jaise *All People Report to the Given Manager* (1270) aur *Find the Missing IDs* (1613), Premium hain. [LeetCode SQL 50](#/topic/sql-lc50) mein koi recursive question nahi hai, lekin *Friend Requests II* aur *Investments in 2016* ko CTEs ke saath dobara likh ke dekho: logic wahi, padhne mein kaafi saaf.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| `WITH` (CTE) | ✓ | 8.0+ | ✓ |
| `WITH RECURSIVE` | ✓ (`RECURSIVE` optional) | ✓ (keyword zaroori) | ✓ (keyword zaroori) |
| CTE neeche wale CTE ko refer kare | chal jaata hai | ✗ | ✗ (sirf `RECURSIVE` ke saath) |
| `AS MATERIALIZED` / `NOT MATERIALIZED` | ✓ | ✗ (optimizer khud decide) | ✓ (12+) |
| Default recursion limit | koi nahi | `cte_max_recursion_depth` = 1000 | koi nahi |
| Recursive string column ka type | dynamic, koi dikkat nahi | anchor se; strict mode mein lamba path "Data too long" error | anchor se; mismatch pe error, `::text` cast karo |
| `SEARCH` / `CYCLE` clause | ✗ | ✗ | ✓ (14+) |
| Data-modifying CTE (`DELETE ... RETURNING` andar) | ✗ | ✗ | ✓ |
| Series function | ✗ (recursive CTE) | ✗ (recursive CTE) | `generate_series()` |

SQL Server mein `WITH` hai lekin `RECURSIVE` keyword likhna error hai, aur recursion limit `OPTION (MAXRECURSION n)` (default 100, `0` = unlimited). Oracle bhi `RECURSIVE` keyword nahi leta, aur purane `CONNECT BY` syntax se bhi hierarchy padhta hai.
:::

## Quick recap

- CTE = naam wali subquery: `WITH name AS (SELECT ...) SELECT ... FROM name`. Ek `WITH`, kai CTEs comma se, aakhri ke baad comma nahi.
- Fayda readability aur reuse: pipeline style, ek CTE kai baar (scalar subquery mein, self-join mein). Scope sirf us statement tak.
- CTE speed ka tool nahi. Engine inline ya materialize karta hai; Postgres 12 se inline default, `MATERIALIZED` se control. Bada, baar baar ka, index wala intermediate result = temp table.
- Recursive CTE = anchor + `UNION ALL` + recursive member (khud ko ek baar join). Har round sirf pichle round ki nayi rows dekhta hai; zero nayi rows pe ruk jaata hai.
- Stop condition aur cycle check tumhari zimmedari hai. MySQL 1000, SQL Server 100 pe rokte hain, SQLite aur Postgres nahi.
- Series: calendar / number CTE + LEFT JOIN se zero wale din aur missing IDs.
- Hierarchy: neeche (`e.manager_id = cte.emp_id`), upar (`m.emp_id = cte.manager_id`), `lvl` aur `path` columns carry karo. Har node ke liye: ancestor–descendant pairs, phir GROUP BY.
- Graph mein cycle: path mein visited ids, ya sirf node column ho toh `UNION`.

Ab 12 exercises. 1–5 normal CTEs hain, 6–12 recursive. Har recursive query likhne se pehle zor se bolo: "anchor kya hai, har round mein kaunsi rows judengi, aur loop kab rukega?"

::: sql sql-07-01
@schema company
@prompt
Resource planning team ko har project ka **load** chahiye: us pe kitne log kaam kar rahe hain, aur sab milake kitne hours per week de rahe hain.

Pehle ek CTE `project_load` banao jo `employee_projects` se har `project_id` ke liye log (`people`) aur `hours_per_week` ka total nikaale. Phir main query mein usko `projects` aur `departments` se JOIN karke naam lao. Sirf woh projects jinpe koi assigned hai (Annual Audit pe abhi koi nahi, woh nahi aayega).

Columns, isi order mein: `project_name`, `dept_name`, `people`, `total_hours`.

Sort: `total_hours` descending, tie ho toh `project_name` ascending.
@hint
`WITH project_load AS (SELECT project_id, COUNT(*) AS people, SUM(hours_per_week) AS total_hours FROM employee_projects GROUP BY project_id)`, phir `FROM project_load pl JOIN projects p ... JOIN departments d ...`.
@solution
WITH project_load AS (
  SELECT project_id,
         COUNT(*)            AS people,
         SUM(hours_per_week) AS total_hours
  FROM employee_projects
  GROUP BY project_id
)
SELECT p.project_name,
       d.dept_name,
       pl.people,
       pl.total_hours
FROM project_load pl
JOIN projects p    ON p.project_id = pl.project_id
JOIN departments d ON d.dept_id = p.dept_id
ORDER BY pl.total_hours DESC, p.project_name ASC;
:::

::: sql sql-07-02
@schema shop
@prompt
`shop` database. Har customer ka **spend** = uske `delivered` orders ki line items ka `quantity * unit_price` ka total. Woh customers nikaalo jinka spend, spend karne wale customers ke **average spend** se zyada hai. (Jinka ek bhi delivered order nahi, woh average mein nahi gine jaayenge.)

Spend ek CTE mein nikaalo aur usi CTE ko do baar use karo: ek baar FROM mein, ek baar average wali scalar subquery mein.

Columns, isi order mein: `customer_id`, `name`, `total_spend`.

Sort: `total_spend` descending.
@hint
`WITH spend AS (SELECT o.customer_id, SUM(oi.quantity * oi.unit_price) AS total_spend FROM orders o JOIN order_items oi ... WHERE o.status = 'delivered' GROUP BY o.customer_id)`. Filter: `WHERE s.total_spend > (SELECT AVG(total_spend) FROM spend)`.
@solution
WITH spend AS (
  SELECT o.customer_id,
         SUM(oi.quantity * oi.unit_price) AS total_spend
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  WHERE o.status = 'delivered'
  GROUP BY o.customer_id
)
SELECT c.customer_id,
       c.name,
       s.total_spend
FROM spend s
JOIN customers c ON c.customer_id = s.customer_id
WHERE s.total_spend > (SELECT AVG(total_spend) FROM spend)
ORDER BY s.total_spend DESC;
:::

::: sql sql-07-03
@schema company
@prompt
Finance ko har department ka **payroll share** chahiye:

- `headcount` aur `payroll` (salaries ka total) har department ke liye.
- `pct_of_total` = department ka payroll, saare departments ke payroll ke total ka kitna percent, **1 decimal** tak. Total mein sirf woh employees jinka department hai (CEO aur contractor ka `dept_id` NULL hai, woh na kisi department mein, na total mein).
- **Saare 7 departments** aane chahiye. Legal mein koi nahi hai, toh uske liye 0, 0 aur 0.0.

Do chained CTEs likho: pehla per-department numbers, doosra pehle wale se company total.

Columns, isi order mein: `dept_name`, `headcount`, `payroll`, `pct_of_total`.

Sort: `payroll` descending, tie ho toh `dept_name` ascending.
@hint
`dept_payroll` CTE (GROUP BY dept_id, `WHERE dept_id IS NOT NULL`), phir `company_total AS (SELECT SUM(payroll) AS total FROM dept_payroll)`. Main query `departments` se shuru karo, `LEFT JOIN dept_payroll`, `CROSS JOIN company_total`, aur NULL ko `COALESCE(..., 0)`. Percent ke liye `100.0 *` (integer division se bacho).
@solution
WITH dept_payroll AS (
  SELECT dept_id,
         COUNT(*)    AS headcount,
         SUM(salary) AS payroll
  FROM employees
  WHERE dept_id IS NOT NULL
  GROUP BY dept_id
),
company_total AS (
  SELECT SUM(payroll) AS total
  FROM dept_payroll
)
SELECT d.dept_name,
       COALESCE(dp.headcount, 0) AS headcount,
       COALESCE(dp.payroll, 0)   AS payroll,
       ROUND(100.0 * COALESCE(dp.payroll, 0) / ct.total, 1) AS pct_of_total
FROM departments d
LEFT JOIN dept_payroll dp ON dp.dept_id = d.dept_id
CROSS JOIN company_total ct
ORDER BY payroll DESC, d.dept_name ASC;
:::

::: sql sql-07-04
@schema activity
@prompt
`activity` database. Product team jaanna chahti hai ki kis country ke users kitne regular hain.

- Ek user ka **active day** = koi bhi calendar date jis din usne kam se kam ek baar login kiya. Ek din mein do login = ek hi active day.
- Har country ke liye: kitne users hain, aur unke active days ka **average** (2 decimals tak).
- Jis user ne kabhi login nahi kiya, woh bhi gina jaayega, **0 active days** ke saath.

Columns, isi order mein: `country`, `users`, `avg_active_days`.

Sort: `avg_active_days` descending, tie ho toh `country` ascending.

Check: India ka average 4.67 aana chahiye. 7.0 aaya toh socho Gopal kahan gaya.
@hint
Pehle CTE mein har user ke active days: `COUNT(DISTINCT DATE(login_time))`, `GROUP BY user_id`. Phir `users` se `LEFT JOIN` us CTE pe, aur `AVG(COALESCE(a.days, 0))`. COALESCE ke bina AVG NULL wale user ko ignore kar dega.
@solution
WITH active_days AS (
  SELECT user_id,
         COUNT(DISTINCT DATE(login_time)) AS days
  FROM logins
  GROUP BY user_id
)
SELECT u.country,
       COUNT(*) AS users,
       ROUND(AVG(COALESCE(a.days, 0)), 2) AS avg_active_days
FROM users u
LEFT JOIN active_days a ON a.user_id = u.user_id
GROUP BY u.country
ORDER BY avg_active_days DESC, u.country ASC;
:::

::: sql sql-07-05
@schema shop
@prompt
`shop` database. Har month ka **revenue** = us month ke `delivered` orders ki line items ka `quantity * unit_price` total. Woh months nikaalo jinka revenue **pichle calendar month** se zyada tha.

- Month `'YYYY-MM'` format mein.
- Pichle calendar month mein koi delivered revenue hi nahi tha, toh woh month compare nahi hoga (result mein nahi aayega).
- `growth_pct` = `100 * (revenue - prev_revenue) / prev_revenue`, 1 decimal tak.

Monthly revenue ek CTE mein nikaalo aur us CTE ka **self-join** karo. Window functions nahi (woh chapter 9 mein).

Columns, isi order mein: `month`, `revenue`, `prev_revenue`, `growth_pct`.

Sort: `month` ascending.

Check: 2024-08 nahi aana chahiye, kyunki July 2024 ka ek hi order cancelled tha.
@hint
`WITH monthly AS (SELECT strftime('%Y-%m', o.order_date) AS month, SUM(...) AS revenue ... GROUP BY ...)`. Phir `FROM monthly cur JOIN monthly prev ON prev.month = strftime('%Y-%m', date(cur.month || '-01', '-1 month'))`. `'2024-03' || '-01'` ek poori date ban jaati hai jisse ek month peeche ja sakte ho.
@solution
WITH monthly AS (
  SELECT strftime('%Y-%m', o.order_date) AS month,
         SUM(oi.quantity * oi.unit_price) AS revenue
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  WHERE o.status = 'delivered'
  GROUP BY strftime('%Y-%m', o.order_date)
)
SELECT cur.month,
       cur.revenue,
       prev.revenue AS prev_revenue,
       ROUND(100.0 * (cur.revenue - prev.revenue) / prev.revenue, 1) AS growth_pct
FROM monthly cur
JOIN monthly prev
  ON prev.month = strftime('%Y-%m', date(cur.month || '-01', '-1 month'))
WHERE cur.revenue > prev.revenue
ORDER BY cur.month;
:::

::: sql sql-07-06
@schema activity
@prompt
Ab recursive. `daily_sales` mein Indiranagar store ke kuch din missing hain, aur dashboard pe un dino ka bar gayab dikhta hai. Indiranagar ki **2025-01-01 se 2025-01-14 tak har date** ki sale chahiye; jis din row nahi hai wahan `amount` **0**.

Columns, isi order mein: `sale_date`, `amount`.

Sort: `sale_date` ascending. Result mein 14 rows honi chahiye.
@hint
Recursive calendar: anchor `SELECT '2025-01-01'`, recursive member `SELECT date(d, '+1 day') FROM days WHERE d < '2025-01-14'`. Phir `days LEFT JOIN daily_sales` with **dono** conditions ON mein: date match **aur** `store = 'Indiranagar'`. Store wali condition WHERE mein daali toh missing din phir gayab (chapter 3: ON vs WHERE).
@solution
WITH RECURSIVE days(d) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(d, '+1 day')
  FROM days
  WHERE d < '2025-01-14'
)
SELECT days.d AS sale_date,
       COALESCE(s.amount, 0) AS amount
FROM days
LEFT JOIN daily_sales s
  ON s.sale_date = days.d
 AND s.store = 'Indiranagar'
ORDER BY days.d;
:::

::: sql sql-07-07
@schema activity
@prompt
Data quality check: **har store** ke liye woh dates nikaalo jinki `daily_sales` mein row nahi hai.

- Date range = poori table ki sabse pehli `sale_date` se sabse aakhri tak. Dates **hardcode mat karo**; kal naya data aaye toh bhi query sahi rahe.
- Stores bhi table se hi lo (`daily_sales` mein jitne distinct stores hain).

Columns, isi order mein: `store`, `missing_date`.

Sort: `store` ascending, phir `missing_date` ascending.
@hint
Ek normal CTE `bounds` (MIN aur MAX `sale_date`) aur ek recursive `days` jo `bounds` ke saath join karke chale: `SELECT date(d, '+1 day') FROM days, bounds WHERE d < bounds.last_day`. Phir har (store, date) combination: `days CROSS JOIN (SELECT DISTINCT store FROM daily_sales)`. Usme se existing rows `EXCEPT` karo (chapter 6), ya LEFT JOIN + `IS NULL`.
@solution
WITH RECURSIVE bounds AS (
  SELECT MIN(sale_date) AS first_day,
         MAX(sale_date) AS last_day
  FROM daily_sales
),
days(d) AS (
  SELECT first_day FROM bounds
  UNION ALL
  SELECT date(d, '+1 day')
  FROM days, bounds
  WHERE d < bounds.last_day
)
SELECT st.store, days.d AS missing_date
FROM days
CROSS JOIN (SELECT DISTINCT store FROM daily_sales) AS st
EXCEPT
SELECT store, sale_date
FROM daily_sales
ORDER BY 1, 2;
:::

::: sql sql-07-08
@schema company
@prompt
Priya (`emp_id = 2`, VP Engineering) ka org review hai. Uski **poori team** chahiye: direct reports, unke reports, aur aage jitne bhi levels hon.

- Priya khud list mein **nahi** aayegi.
- `level` = Priya se kitne level neeche: direct report = 1, unke reports = 2, waise hi aage.

Columns, isi order mein: `emp_id`, `first_name`, `job_title`, `level`.

Sort: `level` ascending, tie ho toh `emp_id` ascending.
@hint
Anchor = Priya ke direct reports (`WHERE manager_id = 2`, level 1). Recursive member: `employees e JOIN team t ON e.manager_id = t.emp_id`, level `t.level + 1`. Join ki direction yaad rakho: naye employee ka manager woh hai jo pichle round mein aaya.
@solution
WITH RECURSIVE team AS (
  SELECT emp_id, first_name, job_title, 1 AS level
  FROM employees
  WHERE manager_id = 2
  UNION ALL
  SELECT e.emp_id, e.first_name, e.job_title, t.level + 1
  FROM employees e
  JOIN team t ON e.manager_id = t.emp_id
)
SELECT emp_id, first_name, job_title, level
FROM team
ORDER BY level, emp_id;
:::

::: sql sql-07-09
@schema shop
@prompt
`shop` mein `customers.referred_by` batata hai ki kisne kisko refer kiya. Referral chains lambi ho sakti hain: A ne B ko refer kiya, B ne C ko. Growth team har referral chain ka **original source** jaanna chahti hai.

Har **referred** customer (jiska `referred_by` NULL nahi) ke liye:

- `root_referrer` = chain ke sabse upar wale customer ka naam (jise kisi ne refer nahi kiya tha).
- `hops` = root se kitne step door: root ne seedha refer kiya toh 1, root ke referral ne refer kiya toh 2.

Columns, isi order mein: `customer_id`, `name`, `root_referrer`, `hops`.

Sort: `customer_id` ascending.

Check: Deepika (4) ko Bhavna ne refer kiya, aur Bhavna ko Aarav ne. Toh Deepika ka root Aarav Shah, hops 2.
@hint
Roots se shuru karo aur root ka naam **neeche carry** karo. Anchor: `SELECT customer_id, name AS root_referrer, 0 AS hops FROM customers WHERE referred_by IS NULL`. Recursive member: `customers c JOIN tree t ON c.referred_by = t.customer_id`, aur `t.root_referrer` jaisa ka taisa aage. Aakhir mein `hops > 0` wali rows (roots khud nahi chahiye).
@solution
WITH RECURSIVE tree AS (
  SELECT customer_id, name AS root_referrer, 0 AS hops
  FROM customers
  WHERE referred_by IS NULL
  UNION ALL
  SELECT c.customer_id, t.root_referrer, t.hops + 1
  FROM customers c
  JOIN tree t ON c.referred_by = t.customer_id
)
SELECT t.customer_id,
       c.name,
       t.root_referrer,
       t.hops
FROM tree t
JOIN customers c ON c.customer_id = t.customer_id
WHERE t.hops > 0
ORDER BY t.customer_id;
:::

::: sql sql-07-10
@schema company
@prompt
HR ko har manager ka **span of control** chahiye. Har us employee ke liye jiske neeche kam se kam ek insaan hai:

- `direct_reports` = jo seedha usko report karte hain.
- `total_reports` = uske neeche **saare levels** ke log.
- `team_payroll` = un saare (total_reports wale) logon ki salary ka total. Manager ki apni salary nahi.

Columns, isi order mein: `emp_id`, `first_name`, `direct_reports`, `total_reports`, `team_payroll`.

Sort: `total_reports` descending, tie ho toh `emp_id` ascending.

Check: Rajesh (CEO) ke `total_reports` 27 hone chahiye, yaani company ka har doosra insaan.
@hint
Har manager ke liye alag query nahi. Ancestor–descendant pairs banao: anchor = har direct edge `(manager_id, emp_id)`, recursive member = `reports r JOIN employees e ON e.manager_id = r.emp_id`, ancestor `r.manager_id` wahi rehta hai. Phir pairs ko employees se do baar join (manager ke naam ke liye, descendant ki salary ke liye) aur `GROUP BY` manager. Direct reports: `SUM(CASE WHEN descendant ka manager_id = manager ka emp_id THEN 1 ELSE 0 END)`.
@solution
WITH RECURSIVE reports(manager_id, emp_id) AS (
  SELECT manager_id, emp_id
  FROM employees
  WHERE manager_id IS NOT NULL
  UNION ALL
  SELECT r.manager_id, e.emp_id
  FROM reports r
  JOIN employees e ON e.manager_id = r.emp_id
)
SELECT m.emp_id,
       m.first_name,
       SUM(CASE WHEN e.manager_id = m.emp_id THEN 1 ELSE 0 END) AS direct_reports,
       COUNT(*)      AS total_reports,
       SUM(e.salary) AS team_payroll
FROM reports r
JOIN employees m ON m.emp_id = r.manager_id
JOIN employees e ON e.emp_id = r.emp_id
GROUP BY m.emp_id, m.first_name
ORDER BY total_reports DESC, m.emp_id ASC;
:::

::: sql sql-07-11
@schema shop
@prompt
Product page pe **breadcrumb** dikhana hai: jaise "Electronics > Mobiles". `categories` ek tree hai (`parent_id`), aur query **kitni bhi depth** ke liye kaam kare; 2 levels hardcode mat karo.

Har product ke liye `category_path` = root category se uski category tak ke naam, `' > '` (space, greater-than, space) se jude. Jis product ki category NULL hai uske liye `'Uncategorized'`.

Columns, isi order mein: `product_id`, `product_name`, `category_path`.

Sort: `category_path` ascending, tie ho toh `product_id` ascending.
@hint
Recursive CTE har **category** ka path banaye: anchor = roots (`parent_id IS NULL`, path = apna naam), recursive member = `categories c JOIN cat_path cp ON c.parent_id = cp.category_id`, path = `cp.path || ' > ' || c.category_name`. Phir `products LEFT JOIN cat_path` aur `COALESCE(cp.path, 'Uncategorized')`.
@solution
WITH RECURSIVE cat_path AS (
  SELECT category_id, category_name AS path
  FROM categories
  WHERE parent_id IS NULL
  UNION ALL
  SELECT c.category_id, cp.path || ' > ' || c.category_name
  FROM categories c
  JOIN cat_path cp ON c.parent_id = cp.category_id
)
SELECT p.product_id,
       p.product_name,
       COALESCE(cp.path, 'Uncategorized') AS category_path
FROM products p
LEFT JOIN cat_path cp ON cp.category_id = p.category_id
ORDER BY category_path, p.product_id;
:::

::: sql sql-07-12
@schema shop
@prompt
Leadership review ke liye **top-level category** wise revenue chahiye. Top-level = jiska `parent_id` NULL hai (Electronics, Fashion, Home & Kitchen, Books). Mobiles ki sale Electronics mein judegi, Fiction ki Books mein, chahe tree kitna bhi gehra ho.

- `revenue` = `delivered` orders ki line items ka `quantity * unit_price` total, us top-level category ke poore subtree ke products ke liye.
- `orders` = kitne alag delivered orders mein us subtree ka kam se kam ek product tha.
- Saari top-level categories aani chahiye; kisi ki sale na ho toh 0.

Columns, isi order mein: `root_category`, `orders`, `revenue`.

Sort: `revenue` descending, tie ho toh `root_category` ascending.
@hint
Recursive CTE `root_of(category_id, root_id)`: anchor = roots khud (`root_id = category_id`), recursive member mein bachcha apne parent ka `root_id` le leta hai. Ek normal CTE `sales` delivered line items ke liye. Main query: top-level `categories` se shuru karke `LEFT JOIN root_of → products → sales`, `GROUP BY` root, `COUNT(DISTINCT s.order_id)` aur `COALESCE(SUM(...), 0)`.
@solution
WITH RECURSIVE root_of AS (
  SELECT category_id, category_id AS root_id
  FROM categories
  WHERE parent_id IS NULL
  UNION ALL
  SELECT c.category_id, r.root_id
  FROM categories c
  JOIN root_of r ON c.parent_id = r.category_id
),
sales AS (
  SELECT oi.order_id,
         oi.product_id,
         oi.quantity * oi.unit_price AS amount
  FROM order_items oi
  JOIN orders o ON o.order_id = oi.order_id
  WHERE o.status = 'delivered'
)
SELECT rc.category_name AS root_category,
       COUNT(DISTINCT s.order_id) AS orders,
       COALESCE(SUM(s.amount), 0) AS revenue
FROM categories rc
LEFT JOIN root_of r  ON r.root_id = rc.category_id
LEFT JOIN products p ON p.category_id = r.category_id
LEFT JOIN sales s    ON s.product_id = p.product_id
WHERE rc.parent_id IS NULL
GROUP BY rc.category_id, rc.category_name
ORDER BY revenue DESC, root_category ASC;
:::

::: quiz
@q `WITH a AS (SELECT 1 AS x), WITH b AS (SELECT 2 AS y) SELECT * FROM a, b;` chalane pe kya hoga?
@options
- 1 row: x = 1, y = 2
- Syntax error, kyunki `WITH` sirf ek baar likha jaata hai
- 2 rows
- Sirf `a` chalega, `b` ignore hoga
@answer 2
@explain Ek statement mein `WITH` ek hi baar aata hai, aur uske baad saare CTEs comma se alag: `WITH a AS (...), b AS (...)`. Doosra `WITH` hatao toh 1 row milegi.
:::

::: quiz
@q Recursive CTE mein recursive member har round mein kaunsi rows dekhta hai?
@options
- Ab tak ka poora result
- Sirf anchor ki rows
- Sirf pichle round mein bani nayi rows
- Base table ki saari rows
@answer 3
@explain Har round ka input sirf pichle round ka output hai (working table). Isliye level by level aage badhta hai, aur jis round mein zero nayi rows banti hain wahin loop ruk jaata hai.
:::

::: quiz
@q `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT x FROM n;` MySQL 8 pe default settings ke saath kya karegi?
@options
- 1 row deke ruk jaayegi
- 1000 recursion ke baad error degi (`cte_max_recursion_depth`)
- Hamesha ke liye chalti rahegi
- Syntax error, kyunki stop condition zaroori hai
@answer 2
@explain Stop condition nahi hai, lekin MySQL ka `cte_max_recursion_depth` (default 1000) query ko error ke saath rok deta hai. SQLite aur Postgres mein aisa koi default limit nahi; wahan yeh query khatam nahi hogi.
:::

::: quiz
@q `employees(emp_id, manager_id)` mein kisi manager ki poori team (neeche ke saare levels) nikaalni hai. Recursive member ka sahi JOIN kaunsa hai, agar CTE ka naam `team` hai?
@options
- `JOIN team t ON e.emp_id = t.manager_id`
- `JOIN team t ON e.manager_id = t.emp_id`
- `JOIN team t ON e.emp_id = t.emp_id`
- `JOIN team t ON e.manager_id = t.manager_id`
@answer 2
@explain Neeche jaana hai, toh naye employee `e` ka manager woh hona chahiye jo pichle round mein aaya: `e.manager_id = t.emp_id`. Option 1 ulti direction hai: woh har round mein manager ka manager laata hai (chain upar).
:::

::: quiz
@q Ek graph mein cycle hai (1 → 2 → 1). `reach(node)` CTE (sirf ek column) mein `UNION ALL` ki jagah `UNION` likha. Kya hoga?
@options
- Ab bhi infinite loop
- Loop ruk jaayega, kyunki dobara aaya node 1 duplicate row hai aur phenk diya jaata hai
- Error, recursive CTE mein UNION allowed nahi
- Sirf node 1 aayega
@answer 2
@explain UNION har nayi row ko ab tak ki saari rows se compare karke duplicate hata deta hai, toh round 2 mein node 1 dobara nahi judta aur agla round khaali hai. Lekin row mein `hops` jaisa badalta column ho toh rows alag ho jaati hain aur UNION kuch nahi rokta.
:::

::: quiz
@q PostgreSQL 12+ mein ek CTE jo main query mein sirf ek baar use hua hai, usko engine by default kaise treat karta hai?
@options
- Hamesha pehle materialize karta hai (optimization fence)
- Main query mein inline kar deta hai, jab tak `MATERIALIZED` na likha ho
- Ek permanent view bana deta hai
- Har row ke liye dobara chalata hai
@answer 2
@explain Postgres 11 tak har CTE materialize hota tha. 12 se single-reference, side-effect free CTE inline hota hai, taaki outer filters andar push ho sakein. `AS MATERIALIZED` / `AS NOT MATERIALIZED` se control milta hai.
:::

::: quiz
@q Calendar CTE `days` se `LEFT JOIN logins l` karke har din ke active users gin rahe ho. Kis din koi login nahi hua, wahan 0 chahiye. Kaunsa expression sahi hai?
@options
- `COUNT(*)`
- `COUNT(DISTINCT l.user_id)`
- `SUM(1)`
- `COUNT(days.d)`
@answer 2
@explain LEFT JOIN ke baad khaali din ki ek row bachti hai jisme `l.user_id` NULL hai. `COUNT(column)` NULL nahi ginta, toh 0 aata hai. `COUNT(*)`, `SUM(1)` aur `COUNT(days.d)` us row ko 1 gin lete hain.
:::

::: quiz
@q MySQL mein recursive CTE se breadcrumb path bana rahe ho. Anchor mein `category_name AS path` likha (column `VARCHAR(30)` hai). Strict mode mein teesre level pe query "Data too long" error de rahi hai. Kyun?
@options
- MySQL recursive CTE mein string concat allow nahi karta
- Recursive CTE ke column ka type anchor se tay hota hai, toh `path` 30 characters ka ban gaya
- `' > '` separator invalid hai
- Recursion depth limit cross ho gayi
@answer 2
@explain MySQL mein recursive CTE ke column types sirf anchor (non-recursive part) se aate hain. Path lamba hua toh 30 characters mein fit nahi hota: strict mode mein error, non-strict mein chupchaap kat jaata hai. Fix: anchor mein `CAST(category_name AS CHAR(1000)) AS path`.
:::

::: card
@q CTE kya hai, aur subquery / derived table se kya better hai?
@a CTE ek naam wali subquery hai jo `WITH name AS (...)` se statement ke shuru mein define hoti hai aur sirf us statement tak zinda rehti hai. Fayde: query upar se neeche pipeline ki tarah padhi jaati hai, har step alag se test hota hai, aur ek hi intermediate result kai jagah use hota hai bina copy-paste ke (scalar subquery mein, self-join mein). Aur recursion sirf CTE se hoti hai. Performance usually derived table jaisi hi rehti hai.
:::

::: card
@q Kya CTE query ko fast banata hai? Materialization ka kya scene hai?
@a Nahi, CTE readability ka tool hai. Engine use ya toh main query mein inline karta hai (filters andar push hote hain, indexes use hote hain), ya ek baar chala ke materialize karta hai (mehenga CTE kai baar use ho toh achha, lekin outer filters andar nahi jaate). Postgres 11 tak har CTE materialize hota tha (optimization fence), 12 se single-use CTE inline hota hai; `MATERIALIZED` / `NOT MATERIALIZED` se control. SQL Server CTE inline karta hai, toh teen references = teen baar compute ho sakta hai.
:::

::: card
@q CTE, view aur temp table mein kab kya use karoge?
@a CTE: ek query ka multi-step logic, sirf us statement ke liye, ya recursion. View: wahi logic baar baar, kai queries aur logon ke liye (reporting layer); data store nahi karta (materialized view karta hai). Temp table: intermediate result bada hai, kai statements mein chahiye, ya us pe index lagana hai; session tak rehta hai.
:::

::: card
@q Recursive CTE kaise kaam karta hai? Parts batao.
@a Teen parts: anchor (starting rows), `UNION ALL`, aur recursive member jo CTE ko khud ek baar join karta hai. Engine pehle anchor chalata hai, phir har round mein recursive member ko sirf pichle round ki nayi rows deta hai, nayi rows result mein jodta hai, aur jis round mein zero nayi rows banti hain wahan ruk jaata hai. Yeh BFS ke queue loop jaisa hai: level by level.
:::

::: card
@q Recursive CTE infinite loop mein kab jaata hai, aur kaise bachoge?
@a Jab recursive member har baar nayi rows banata rahe: stop condition bhool gaye, ya data mein cycle hai (A ka manager B, B ka manager A). Bachaav: recursive member mein `WHERE lvl < N` jaisi depth limit; cycle ke liye path column mein visited ids rakho aur `path NOT LIKE '%,id,%'` check karo; sirf node column ho toh `UNION` duplicates rok deta hai. Safety nets: MySQL `cte_max_recursion_depth` (1000), SQL Server `MAXRECURSION` (100), Postgres 14+ `CYCLE` clause. SQLite aur Postgres ka koi default limit nahi.
:::

::: card
@q Ek manager ke neeche saare employees (kitne bhi levels) kaise nikaaloge?
@a Recursive CTE. Anchor: manager ke direct reports (`WHERE manager_id = X`, level 1). Recursive member: `employees e JOIN team t ON e.manager_id = t.emp_id`, level `t.level + 1`. Loop tab rukta hai jab kisi ke aur reports nahi. Follow-ups: level limit (`WHERE t.level < 2`), path (`t.path || ' > ' || e.name`), tree order (path pe sort).
:::

::: card
@q Kisi employee ki manager chain (CEO tak) kaise nikaaloge?
@a Ulti direction ka recursive CTE. Anchor: woh employee. Recursive member: `employees m JOIN up u ON m.emp_id = u.manager_id`, yaani har round mein pichli row ka manager. CEO ka manager_id NULL hai, toh join kuch match nahi karta aur loop khud ruk jaata hai. Breadcrumb ke liye path column carry karo aur aakhri row (`manager_id IS NULL`) lo.
:::

::: card
@q Har manager ki total team size (saare levels) ek query mein kaise?
@a Ancestor–descendant pairs banao. Anchor: saare direct edges `(manager_id, emp_id)`. Recursive member: `reports r JOIN employees e ON e.manager_id = r.emp_id`, select `(r.manager_id, e.emp_id)`, yaani ancestor wahi, descendant ek level neeche. Phir `GROUP BY manager_id` se `COUNT(*)` aur descendants ke salary ka SUM. Yahi pair-list permanently store karo toh closure table kehte hain.
:::

::: card
@q Report mein woh din bhi chahiye jab koi sale nahi hui. Kaise?
@a Recursive calendar CTE: anchor start date, recursive member `date(d, '+1 day')` (MySQL `d + INTERVAL 1 DAY`) jab tak end date na aaye. Phir `calendar LEFT JOIN sales` (filters ON mein, WHERE mein nahi) aur `COALESCE(amount, 0)` ya `COUNT(column)`. Postgres mein `generate_series()` bhi hai. Missing dates sirf chahiye toh calendar `EXCEPT` existing dates.
:::

::: card
@q Hierarchy ko database mein store karne ke tareeke kaunse hain?
@a (1) Adjacency list: har row mein `parent_id`; likhna aasaan, padhne ke liye recursive CTE. (2) Closure table: har (ancestor, descendant, depth) pair ek row; subtree ek JOIN mein, lekin move karna mehenga. (3) Materialized path: `'/1/2/11/'` jaisa column, subtree `LIKE '/1/2/%'` se; move pe poore subtree ke paths update. (4) Nested sets: `lft`/`rgt` numbers, reads fast, writes bahut mehenge. Default adjacency list; read-heavy, kam badalne wali trees (categories) ke liye closure table ya path.
:::

::: card
@q Recursive CTE ke andar kya allowed nahi hota, aur types ka kya gotcha hai?
@a Recursive member mein CTE ka naam sirf ek baar; aggregate, GROUP BY, DISTINCT zyada tar DBs mein mana hain (ginti bahar wali query mein karo). Column types anchor se tay hote hain: MySQL mein anchor ka chhota VARCHAR lamba path pe strict mode mein "Data too long" error deta hai (non-strict mein chupchaap kaat deta hai), Postgres type mismatch error deta hai. Fix: anchor mein hi `CAST(name AS CHAR(1000))` ya `name::text`.
:::

::: card
@q `WITH RECURSIVE` keyword kis DB mein zaroori hai?
@a MySQL aur PostgreSQL mein recursive CTE ke liye zaroori hai. SQLite mein optional hai. SQL Server aur Oracle mein yeh keyword hai hi nahi; wahan normal `WITH` hi recursive ho jaata hai (SQL Server mein `RECURSIVE` likhna error hai). `RECURSIVE` poori WITH list pe lagta hai, toh usi list mein normal CTEs bhi likh sakte ho.
:::
