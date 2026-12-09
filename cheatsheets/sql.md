# SQL cheat sheet

Examples `company` / `shop` / `activity` schemas pe chalte hain (playground = SQLite). MySQL / Postgres differences tables mein hain.

## Query skeleton and execution order

```sql
SELECT   [DISTINCT] col, expr AS alias, AGG(col)      -- 5. compute, 6. dedupe
FROM     t1 JOIN t2 ON t1.k = t2.k                    -- 1. rows source
WHERE    row_condition                                -- 2. row filter (no aggregates, no SELECT aliases)
GROUP BY col                                          -- 3. make groups
HAVING   AGG(col) > x                                 -- 4. group filter
ORDER BY alias DESC, id                               -- 7. sort (aliases OK)
LIMIT    n OFFSET m;                                  -- 8. cut
```

**Logical order:** FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT (window functions yahin) → DISTINCT → ORDER BY → LIMIT.
Isliye: WHERE mein alias/aggregate nahi; window function ka result filter karna ho toh subquery/CTE mein wrap karo.

| Rule | Yaad rakho |
|---|---|
| NULL comparison | `= NULL` hamesha UNKNOWN. Use `IS NULL` / `IS NOT NULL` |
| `!=`, `NOT IN` | NULL rows chupchaap drop. `NOT IN (subquery with NULL)` = 0 rows → `NOT EXISTS` |
| AND / OR | `AND` pehle bind hota hai. Mix karo toh brackets |
| BETWEEN | dono ends inclusive. Timestamps ke liye `>= start AND < next_day` |
| LIKE | `%` = 0+ chars, `_` = 1 char. Postgres case-sensitive (`ILIKE`) |
| ORDER BY | bina iske order guaranteed nahi. Top-N/pagination mein unique tiebreaker |
| NULL sort | SQLite/MySQL: ASC mein pehle. Postgres/Oracle: ASC mein last (`NULLS FIRST/LAST`) |
| Offset | MySQL `LIMIT offset, count` (ulta!). SQL Server `TOP n` / `OFFSET m ROWS FETCH NEXT n ROWS ONLY` |
| Division | SQLite/Postgres `7/2 = 3`, MySQL `3.5000`. Use `* 1.0` |

## JOIN types

| JOIN | Result | Note |
|---|---|---|
| `INNER JOIN` | sirf matching rows | default `JOIN` |
| `LEFT JOIN` | left ki saari + match (warna NULLs) | right table ki condition `ON` mein rakho, `WHERE` mein nahi (warna INNER ban jaata hai) |
| `RIGHT JOIN` | right ki saari + match | tables swap karke LEFT likhna zyada readable |
| `FULL OUTER JOIN` | dono ki saari | MySQL mein nahi: `LEFT JOIN ... UNION ... RIGHT JOIN`. SQLite 3.39+ |
| `CROSS JOIN` | har combination (m × n) | "saari combinations, zero count bhi" ka base |
| Self join | same table, do aliases | manager/employee, consecutive rows |
| Anti-join | `LEFT JOIN r ... WHERE r.key IS NULL` | "jo kabhi nahi hua"; ya `NOT EXISTS` |
| Semi-join | `WHERE EXISTS (SELECT 1 ...)` | duplicates nahi badhata (JOIN badha sakta hai) |

## Aggregates, GROUP BY, HAVING

| Function | NULL behaviour | Empty set |
|---|---|---|
| `COUNT(*)` | har row ginta hai | 0 |
| `COUNT(col)` | NULL skip | 0 |
| `COUNT(DISTINCT col)` | NULL skip, unique values | 0 |
| `SUM(col)` / `AVG(col)` | NULL ignore (`AVG(bonus)` ≠ `SUM(bonus)/COUNT(*)`) | NULL |
| `MIN(col)` / `MAX(col)` | NULL ignore, text/dates pe bhi chalta | NULL |
| String agg | SQLite `GROUP_CONCAT(x, ',')`, MySQL `GROUP_CONCAT(x ORDER BY x SEPARATOR ',')`, Postgres `STRING_AGG(x, ',' ORDER BY x)` | NULL |

- SELECT ka har non-aggregated column GROUP BY mein hona chahiye (MySQL `ONLY_FULL_GROUP_BY`, Postgres strict; SQLite chup-chaap koi bhi row utha leta hai).
- WHERE = group se pehle rows filter. HAVING = groups filter (aggregates allowed). Jo WHERE mein ho sakta hai, WHERE mein daalo.
- GROUP BY mein saare NULLs ek group bante hain.
- LEFT JOIN ke baad gin rahe ho toh `COUNT(r.id)`, `COUNT(*)` nahi (no-match row bhi 1 ginegi).
- Conditional aggregation: `SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END)`, ratio: `AVG(CASE WHEN ... THEN 1.0 ELSE 0 END)`.

## Subquery vs CTE

| Type | Example | Kab |
|---|---|---|
| Scalar subquery | `WHERE salary > (SELECT AVG(salary) FROM employees)` | ek value chahiye. Empty → NULL |
| `IN` subquery | `WHERE dept_id IN (SELECT dept_id FROM departments WHERE location = 'Mumbai')` | list match |
| `EXISTS` / `NOT EXISTS` | `WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id)` | existence check, NULL-safe |
| Correlated | inner query outer row ko refer karti hai | har outer row ke liye chalti hai (optimizer often rewrite karta hai) |
| Derived table | `FROM (SELECT ...) AS t` | window result filter karna, pre-aggregate |
| CTE | `WITH t AS (SELECT ...) SELECT ... FROM t` | readable, ek query mein multiple baar use, recursion. MySQL 8+ chahiye. Postgres 12+ simple CTE ko inline karta hai (`AS MATERIALIZED` se force) |

## Recursive CTE template

```sql
WITH RECURSIVE chain AS (
  SELECT emp_id, first_name, manager_id, 0 AS lvl          -- anchor: root rows
  FROM employees WHERE manager_id IS NULL
  UNION ALL
  SELECT e.emp_id, e.first_name, e.manager_id, c.lvl + 1   -- recursive step
  FROM employees e JOIN chain c ON e.manager_id = c.emp_id
)
SELECT * FROM chain ORDER BY lvl, emp_id;

-- date series (gaps fill karne ke liye)
WITH RECURSIVE days(d) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(d, '+1 day') FROM days WHERE d < '2025-01-14'   -- MySQL: d + INTERVAL 1 DAY
)
SELECT d FROM days;
```

Termination condition zaroori (warna infinite loop). Cycle ho sakta hai toh visited path track karo ya depth limit lagao.

## Window functions

```sql
func(args) OVER (
  PARTITION BY col          -- optional: groups, lekin rows collapse NAHI hoti
  ORDER BY col              -- order within partition
  ROWS BETWEEN 6 PRECEDING AND CURRENT ROW   -- optional frame
)
```

| Frame | Matlab |
|---|---|
| koi `ORDER BY` nahi | frame = poora partition (`SUM() OVER (PARTITION BY d)` = group total har row pe) |
| `ORDER BY` hai, frame nahi | default `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`: running total, **ties (peers) ek saath** add hote hain |
| `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` | strict row-by-row running total |
| `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW` | 7-row moving window (missing dates ko count nahi karta) |
| `RANGE BETWEEN INTERVAL '6' DAY PRECEDING AND CURRENT ROW` | value-based 7-day window, missing dates handle karta hai (Postgres 11+, MySQL 8; SQLite mein sirf numeric offset) |
| `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING` | poora partition, `LAST_VALUE` ke liye zaroori |

`ROWS` = physical rows gino. `RANGE` = ORDER BY value ke hisaab se (same value wale sab ek saath).

### ROW_NUMBER vs RANK vs DENSE_RANK (`ORDER BY salary DESC`)

| salary | `ROW_NUMBER()` | `RANK()` | `DENSE_RANK()` | default `SUM(salary) OVER (ORDER BY salary DESC)` |
|---|---|---|---|---|
| 160000 | 1 | 1 | 1 | 160000 |
| 155000 | 2 | 2 | 2 | 315000 |
| 140000 | 3 | 3 | 3 | 595000 |
| 140000 | 4 | 3 | 3 | 595000 (tie: RANGE peers) |
| 130000 | 5 | 5 | 4 | 725000 |

ROW_NUMBER = hamesha unique (dedupe, "exactly one per group"). RANK = ties ke baad gap (Olympic). DENSE_RANK = no gap ("Nth highest distinct", "top 3 salaries").

| Function | Kya deta hai |
|---|---|
| `LAG(col, n, default)` / `LEAD(...)` | n rows pehle / baad ki value (default n = 1, missing → NULL ya default) |
| `FIRST_VALUE(col)` | frame ki pehli value |
| `LAST_VALUE(col)` | frame ki last value. Default frame current row pe khatam hota hai, isliye `UNBOUNDED FOLLOWING` do |
| `NTH_VALUE(col, n)` | frame ki n-th value |
| `NTILE(n)` | rows ko n lagbhag-barabar buckets mein (quartiles: `NTILE(4)`) |
| `PERCENT_RANK()` / `CUME_DIST()` | relative position 0..1 |
| `SUM/AVG/COUNT/MIN/MAX() OVER (...)` | running / moving / group-level aggregates bina collapse |

```sql
-- day-over-day change per store
SELECT store, sale_date, amount,
       amount - LAG(amount) OVER (PARTITION BY store ORDER BY sale_date) AS change
FROM daily_sales;
```

## CASE and NULL functions

```sql
CASE WHEN salary >= 150000 THEN 'senior'      -- searched CASE: pehla TRUE branch jeetta hai
     WHEN salary >= 80000  THEN 'mid'
     ELSE 'junior' END                         -- ELSE nahi diya toh NULL

CASE status WHEN 'delivered' THEN 1 ELSE 0 END -- simple CASE (equality only, NULL match nahi hota)

ORDER BY CASE status WHEN 'pending' THEN 1 WHEN 'shipped' THEN 2 ELSE 3 END   -- custom sort
```

| Function | Kaam | Dialect |
|---|---|---|
| `COALESCE(a, b, c)` | pehla non-NULL | standard, sab jagah |
| `NULLIF(a, b)` | `a = b` toh NULL, warna a | divide-by-zero guard: `x / NULLIF(y, 0)` |
| `IFNULL(a, b)` | 2-arg COALESCE | MySQL, SQLite. SQL Server `ISNULL(a,b)`, Oracle `NVL(a,b)`. MySQL ka `ISNULL(x)` 0/1 deta hai! |
| `IF(c, a, b)` / `IIF(c, a, b)` | inline if | MySQL `IF`, SQLite/SQL Server `IIF`. Portable: CASE |
| `a IS NOT DISTINCT FROM b` | NULL-safe equality | Postgres. MySQL `a <=> b`, SQLite `a IS b` |

## String and date functions

| Kaam | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| Concat | `a \|\| b` | `CONCAT(a, b)`, `CONCAT_WS(',', a, b)` | `a \|\| b`, `CONCAT(a, b)` (NULL ignore) |
| Length | `LENGTH(s)` | `CHAR_LENGTH(s)` (`LENGTH` = bytes) | `LENGTH(s)` |
| Upper / lower | `UPPER`, `LOWER` | same | same, plus `INITCAP` |
| Substring | `SUBSTR(s, start, len)` (1-based) | `SUBSTRING(s, start, len)`, `LEFT`, `RIGHT` | `SUBSTRING(s FROM start FOR len)`, `LEFT`, `RIGHT` |
| Position | `INSTR(s, sub)` | `INSTR(s, sub)`, `LOCATE(sub, s)` | `POSITION(sub IN s)`, `STRPOS(s, sub)` |
| Trim / replace | `TRIM`, `REPLACE(s, a, b)` | same | same |
| Regex | built-in nahi | `REGEXP`, `REGEXP_LIKE(s, p, 'c')` | `s ~ p`, `s ~* p` (insensitive) |
| Today / now | `date('now')`, `datetime('now')` | `CURDATE()`, `NOW()` | `CURRENT_DATE`, `NOW()` |
| Year | `strftime('%Y', d)` (text) | `YEAR(d)` | `EXTRACT(YEAR FROM d)` |
| Month bucket | `strftime('%Y-%m', d)` | `DATE_FORMAT(d, '%Y-%m')` | `TO_CHAR(d, 'YYYY-MM')`, `DATE_TRUNC('month', d)` |
| Add days | `date(d, '+7 days')` | `DATE_ADD(d, INTERVAL 7 DAY)` | `d + INTERVAL '7 days'` |
| Diff in days | `julianday(a) - julianday(b)` | `DATEDIFF(a, b)` | `a::date - b::date` |
| Cast | `CAST(x AS REAL)` | `CAST(x AS DECIMAL(10,2))` | `x::numeric`, `CAST(x AS NUMERIC)` |
| Round | `ROUND(x, 2)` | `ROUND(x, 2)` | `ROUND(x::numeric, 2)` (double pe 2-arg ROUND nahi) |

## Classic interview patterns

**1. Nth highest salary** (N = 3; distinct values; nahi mila toh NULL)

```sql
SELECT (SELECT DISTINCT salary FROM employees
        ORDER BY salary DESC LIMIT 1 OFFSET 2) AS third_highest;   -- outer SELECT: empty → NULL

SELECT DISTINCT salary FROM (
  SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS dr FROM employees
) t WHERE dr = 3;
```

**2. Duplicates**

```sql
SELECT salary, COUNT(*) AS cnt
FROM employees GROUP BY salary HAVING COUNT(*) > 1;
```

**3. Top-N per group** (har department ke top 2 salaries; ties ko DENSE_RANK rakhega, exactly 2 chahiye toh ROW_NUMBER)

```sql
SELECT dept_id, first_name, salary FROM (
  SELECT e.*, DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) AS rnk
  FROM employees e
) t
WHERE rnk <= 2;
```

**4. Running total**

```sql
SELECT store, sale_date, amount,
       SUM(amount) OVER (PARTITION BY store ORDER BY sale_date
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total
FROM daily_sales;
```

**5. Consecutive days / gaps & islands** (date − row_number = same value for a streak)

```sql
WITH d AS (SELECT DISTINCT user_id, date(login_time) AS day FROM logins),
g AS (
  SELECT user_id, day,
         date(day, '-' || ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day) || ' days') AS grp
         -- MySQL: DATE_SUB(day, INTERVAL ROW_NUMBER() OVER (...) DAY); Postgres: day - ROW_NUMBER() OVER (...)::int
  FROM d
)
SELECT user_id, MIN(day) AS start_day, MAX(day) AS end_day, COUNT(*) AS streak
FROM g GROUP BY user_id, grp HAVING COUNT(*) >= 3;
```

Simple version ("3 consecutive rows same value"): `LAG(x, 1)` aur `LAG(x, 2)` compare karo, ya teen self joins on `id`, `id+1`, `id+2`.

**6. Pivot with CASE** (rows → columns)

```sql
SELECT customer_id,
       SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN status IN ('pending', 'shipped') THEN 1 ELSE 0 END) AS in_transit
FROM orders GROUP BY customer_id;
```

**7. Delete duplicates, keep one** (smallest id)

```sql
DELETE FROM people
WHERE id NOT IN (SELECT MIN(id) FROM people GROUP BY email);       -- SQLite, Postgres

-- MySQL (error 1093: same table subquery mein nahi padh sakte) → self-join DELETE
DELETE p1 FROM people p1 JOIN people p2
  ON p1.email = p2.email AND p1.id > p2.id;
```

**8. Customers with no orders** (anti-join)

```sql
SELECT c.customer_id, c.name
FROM customers c LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
-- or: WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id)
```

**More one-liners**

| Pattern | Trick |
|---|---|
| Salary > dept average | correlated subquery `WHERE salary > (SELECT AVG(salary) FROM employees x WHERE x.dept_id = e.dept_id)` ya `AVG() OVER (PARTITION BY dept_id)` |
| Employee earns more than manager | self join `e.manager_id = m.emp_id WHERE e.salary > m.salary` |
| First order per customer | `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date, order_id) = 1` |
| Month-over-month growth | monthly `SUM` CTE + `LAG` |
| % of total | `100.0 * amount / SUM(amount) OVER ()` |
| Median | `ROW_NUMBER` + `COUNT() OVER ()`, middle row(s) ka AVG. Postgres: `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x)` |
| Funnel / retention | `COUNT(DISTINCT CASE WHEN event_type = 'purchase' THEN user_id END)` per step |
