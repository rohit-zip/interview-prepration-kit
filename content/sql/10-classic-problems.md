# Classic interview problems

Ab tak har chapter ek **tool** sikhata tha: JOIN, GROUP BY, subquery, CTE, window function. Interview mein ulta hota hai: tumhe ek **sawaal** milta hai, aur tool khud chunna padta hai. Yeh chapter woh bridge hai. SQL rounds mein jo 15–20 problem shapes baar baar aate hain, unko yahan **pattern** ki tarah rakha hai: sawaal mein kya dikhe toh kaunsa pattern, uska template, aur woh trap jahan log fail hote hain.

Kuch patterns pichle chapters mein poore ho chuke hain (top-N per group, Nth highest, streaks, sessions, running totals). Unke liye yahan sirf ek line aur link hai. Baaki naye hain: median, as-of lookup, funnels, rolling distinct counts, overlapping intervals, market basket, histogram with zero buckets, "all / none / only" conditions.

::: note
Playground **SQLite** hai. Is chapter mein do jagah dialect matter karta hai: (1) **median**: SQLite aur MySQL mein `MEDIAN()` ya `PERCENTILE_CONT` nahi hai, isliye window functions se banate hain; Postgres mein built-in hai. (2) **ordered string aggregation**: SQLite (3.44+) `group_concat(x, ', ' ORDER BY x)`, MySQL `GROUP_CONCAT(x ORDER BY x SEPARATOR ', ')`, Postgres `STRING_AGG(x, ', ' ORDER BY x)`. Neeche dono detail mein.
:::

## Pehle tareeka: 5 steps jo har sawaal pe lagao

Interviewer query se zyada **process** dekhta hai. Seedha typing shuru mat karo.

1. **Output ka shape pakdo.** Kaunse columns, kis naam se, ek row kis cheez ki (customer? din? department?). Isko **grain** kehte hain. "Har department ki ek row" aur "har employee ki ek row" bilkul alag queries hain.
2. **Edge cases poochho.** Ties? NULLs? Zero wale groups (department jisme koi nahi, din jisme sale nahi)? Duplicates? Cancelled orders gine jaayenge?
3. **Steps mein todo, CTEs mein likho.** "Pehle har customer ka spend, phir unka rank, phir top 20% ka total." Har step ek CTE ([chapter 7](#/topic/sql-07)).
4. **Chhote data pe dimaag mein chalao.** Do-teen rows lo aur trace karo, khaas kar edge case wali.
5. **Performance ek line mein.** "Is pe `(customer_id, order_date)` index help karega", "yeh scatter karega, window function ek pass mein karega".

::: interview
Sabse strong signal: query likhne se **pehle** edge cases bolna. "Do log same salary pe hon toh dono chahiye? Jis department mein koi nahi woh aayega? Cancelled orders exclude karun?" Yeh 30 seconds interviewer ko batate hain ki tumne production mein SQL likha hai.
:::

## Pattern map: sawaal mein kya dikhe, kya socho

| Sawaal mein dikhe | Pattern | Tool | Kahan seekha |
|---|---|---|---|
| "top 3 per", "highest in each" | Top-N per group | `ROW_NUMBER` / `DENSE_RANK` + CTE | [ch 8](#/topic/sql-08) |
| "second / Nth highest" | Nth value | `DENSE_RANK = N` + bahar `MAX()` | [ch 4](#/topic/sql-04), [ch 8](#/topic/sql-08) |
| "duplicate", "appears more than once" | Duplicates | `GROUP BY ... HAVING COUNT(*) > 1` | ch 2, neeche |
| "never", "did not", "without" | Anti-join | `NOT EXISTS` / `LEFT JOIN ... IS NULL` | [ch 3](#/topic/sql-03), ch 4 |
| "only", "all of their", "every" | All / none / only | `HAVING` + conditional aggregate | ch 4, neeche |
| "bought all products", "took every course" | Relational division | `HAVING COUNT(DISTINCT) = (SELECT COUNT ...)` | ch 4 |
| "previous", "growth", "change since" | Compare with previous row | `LAG` | [ch 9](#/topic/sql-09) |
| "consecutive", "streak", "in a row" | Gaps & islands | date − `ROW_NUMBER` | ch 9 |
| "running", "cumulative", "until total reaches" | Running total / threshold | `SUM() OVER (... ROWS ...)` | ch 9, neeche |
| "median", "percentile" | Median | `ROW_NUMBER` + `COUNT` (ya `PERCENTILE_CONT`) | neeche |
| "as of date X", "price on that day" | Point-in-time lookup | latest row with date ≤ X | neeche |
| "including zero", "every bucket / day" | Fill missing groups | calendar / bucket list + LEFT JOIN | ch 7, neeche |
| "funnel", "conversion", "retention" | Funnel / cohort | step list + `COUNT(DISTINCT)` | neeche |
| "last 7 days active", "WAU / MAU" | Rolling distinct count | calendar self-join | neeche |
| "overlap", "at the same time", "clash" | Interval overlap | `a.start <= b.end AND b.start <= a.end` | neeche |
| "bought together", "pairs" | Self-join pairs | `a.id < b.id` | ch 3, neeche |
| "top 20% contribute", "Pareto" | Share of top fraction | `CUME_DIST` / `NTILE` + total | ch 8, neeche |
| "swap", "reorder ids" | Row arithmetic | `CASE` + `%` | neeche |

Yeh table yaad karne ki cheez hai. Neeche sirf naye patterns ki detail hai.

## Duplicates: dhoondhna, dikhana, hatana

Teen alag sawaal hote hain, teen alag queries:

| Sawaal | Query ka shape |
|---|---|
| Kaunsi **values** duplicate hain? | `GROUP BY col HAVING COUNT(*) > 1` |
| Duplicate wali **poori rows** dikhao | upar wali query ko `WHERE col IN (...)` mein, ya `COUNT(*) OVER (PARTITION BY col) > 1` |
| Ek rakh ke baaki **delete** karo | `ROW_NUMBER() OVER (PARTITION BY col ORDER BY id)`, `rn > 1` wali ids delete ([ch 8](#/topic/sql-08)) |

Kabhi output mein ek hi row mein naam bhi chahiye hote hain: "75000 pe kaun kaun hai". Iske liye **string aggregation**:

```sql
SELECT dept_id,
       group_concat(first_name, ', ' ORDER BY first_name) AS team
FROM employees
WHERE dept_id IN (5, 6)
GROUP BY dept_id;
```

| dept_id | team |
|---|---|
| 5 | Swati, Varun |
| 6 | Gaurav, Ritu, Vikram |

Andar wala `ORDER BY` zaroori hai. Uske bina order engine ki marzi pe hai, aur test case mein "Ritu, Gaurav, Vikram" aa gaya toh fail. MySQL: `GROUP_CONCAT(first_name ORDER BY first_name SEPARATOR ', ')`; Postgres: `STRING_AGG(first_name, ', ' ORDER BY first_name)`. LeetCode ka *Group Sold Products By The Date* isi pe hai.

## All / none / only: HAVING mein conditional aggregate

"Woh customers jinhone **sirf** UPI se pay kiya", "students jinka **koi bhi** score 40 se kam nahi", "departments jahan **sab** log Bengaluru mein hain". Teeno ek hi shape hain: group banao, aur HAVING mein ginti karo ki kitni rows condition **todti** hain.

```sql
-- departments where every employee lives in Bengaluru
SELECT dept_id
FROM employees
WHERE dept_id IS NOT NULL
GROUP BY dept_id
HAVING SUM(CASE WHEN city <> 'Bengaluru' THEN 1 ELSE 0 END) = 0;
```

Result: sirf Product (2). Engineering mein Sneha (Hyderabad) aur Pune wale hain, toh bahar.

Teen common galtiyan:

1. **WHERE mein condition daal dena**: `WHERE city = 'Bengaluru' GROUP BY dept_id` har us department ko dega jisme **kam se kam ek** Bengaluru wala hai. "Only" ka sawaal "at least one" ban gaya.
2. **NULL bhoolna**: `city` NULL ho toh `city <> 'Bengaluru'` UNKNOWN hai, CASE ELSE mein jaata hai aur 0 ginta hai, yaani NULL wala chupchaap "pass" ho gaya. Sahi: `CASE WHEN city = 'Bengaluru' THEN 0 ELSE 1 END`, jo NULL ko violation ginta hai.
3. **Shortcut jo kaam karta hai**: ek hi value allowed hai toh `HAVING MIN(city) = 'Bengaluru' AND MAX(city) = 'Bengaluru'`. Saaf hai, par NULL ko MIN/MAX ignore karte hain, wahi dhyan rakho.

"None" = violations ki ginti 0. "All" = violations 0. "At least two" = `SUM(CASE ...) >= 2`. Ek template, kai sawaal.

## Point-in-time ("as of") lookup

`salary_history` jaisi tables mein har change ek nayi row hai (`effective_from` ke saath). Sawaal: "31 March 2022 ko har employee ki salary kya thi?" Rule: **us date ya usse pehle ki sabse latest row.**

```sql
SELECT e.emp_id,
       e.first_name,
       (SELECT h.salary
        FROM salary_history h
        WHERE h.emp_id = e.emp_id
          AND h.effective_from <= '2021-06-30'
        ORDER BY h.effective_from DESC
        LIMIT 1) AS salary_then
FROM employees e
WHERE e.emp_id IN (6, 7, 9);
```

| emp_id | first_name | salary_then |
|---|---|---|
| 6 | Ananya | 150000 |
| 7 | Rohan | 115000 |
| 9 | Arjun | NULL |

Arjun August 2021 mein join hua, toh June 2021 ko uski koi salary thi hi nahi: NULL sahi jawab hai. Yeh correlated version ek employee ke liye theek hai; poori table ke liye `WHERE effective_from <= date` + `ROW_NUMBER() OVER (PARTITION BY emp_id ORDER BY effective_from DESC) = 1` ek pass mein karta hai (exercise 3). Galti jo sab karte hain: `effective_from <= date` filter bhool ke seedha latest row le lena, yaani aaj ki salary.

Real systems mein yeh **SCD Type 2** (slowly changing dimension) kehlata hai: `valid_from`, `valid_to` columns, aur lookup `date >= valid_from AND date < valid_to`. LeetCode ka *Product Price at a Given Date* yahi hai, ek twist ke saath: jinka koi change date se pehle nahi hua, unka default price 10.

## Median aur percentiles

`AVG` outliers se kheench jaata hai (CEO ki salary poori company ka average utha deti hai). Median beech wali value hai. SQLite aur MySQL mein `MEDIAN()` nahi hai, toh banate hain:

```sql
WITH ranked AS (
  SELECT salary,
         ROW_NUMBER() OVER (ORDER BY salary, emp_id) AS rn,
         COUNT(*)     OVER ()                        AS cnt
  FROM employees
)
SELECT AVG(salary) AS median_salary
FROM ranked
WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2);
```

Result **102500.0**. 28 employees hain (even), toh beech ke do: 14th (100000) aur 15th (105000), unka average. Trick `(cnt + 1) / 2` aur `(cnt + 2) / 2` mein hai (integer division):

| cnt | (cnt + 1) / 2 | (cnt + 2) / 2 | Beech ki rows |
|---|---|---|---|
| 5 (odd) | 3 | 3 | sirf 3rd |
| 28 (even) | 14 | 15 | 14th aur 15th, AVG |

Odd pe dono same row, even pe do rows. Bahar `AVG` dono cases sambhal leta hai. Per group median ke liye `PARTITION BY` aur bahar `GROUP BY` (exercise 5).

Postgres mein seedha: `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY salary)` (interpolated median) ya `PERCENTILE_DISC(0.5)` (asli row ki value). p90 / p99 ke liye 0.9, 0.99. HLD mein jo latency percentiles padhe the ([hld-04](#/topic/hld-04)), unka SQL yahi hai.

## Missing groups: zero wali rows bhi chahiye

GROUP BY sirf un groups ki row deta hai jinka data hai. "Har salary band mein kitne log, **zero wale band bhi**" ke liye pehle bands ki list banao, phir LEFT JOIN:

```sql
WITH bands(band, lo, hi) AS (
  VALUES ('<50K',   0,      49999),
         ('50K-1L', 50000,  99999),
         ('1L-2L',  100000, 199999),
         ('2L-3L',  200000, 299999),
         ('3L+',    300000, 999999999)
)
SELECT b.band, COUNT(e.emp_id) AS employees
FROM bands b
LEFT JOIN employees e ON e.salary BETWEEN b.lo AND b.hi
GROUP BY b.band, b.lo
ORDER BY b.lo;
```

| band | employees |
|---|---|
| <50K | 0 |
| 50K-1L | 13 |
| 1L-2L | 12 |
| 2L-3L | 2 |
| 3L+ | 1 |

`<50K` ki row 0 ke saath aayi, kyunki list `bands` se aa rahi hai. Wahi teen cheezein jo chapter 7 ke calendar mein thi: list CTE, LEFT JOIN, `COUNT(column)` (COUNT(*) yahan 1 deta). Bands lagataar numbers hon (0, 1, 2, ... orders) toh `VALUES` ki jagah recursive CTE (exercise 4). LeetCode ka *Count Salary Categories* yahi pattern hai.

## Funnels aur retention

Product analytics ke do sabse common sawaal.

**Funnel**: "view → add to cart → checkout → purchase, har step pe kitne users pahunche aur pichle step ka kitna percent." Recipe: steps ki ordered list (VALUES), har step ke distinct users, phir `LAG` se pichle step ka ratio (exercise 6). Do follow-ups jinke jawab tayyar rakho:

- "User ne bina cart ke seedha purchase kar diya toh?" Strict funnel mein har step pe condition lagti hai ki pichla step pehle hua: har user ke liye har step ka `MIN(event_time)` nikaalo aur `t_cart > t_view` check karo.
- "Conversion kis window mein?" Usually "pehle view ke 7 din ke andar purchase". Time condition JOIN ya CASE mein.

**Retention**: "Jo user pehli baar aaya, kya woh agle din wapas aaya?" `activity` pe:

```sql
SELECT COUNT(*) AS first_time_users,
       SUM(CASE WHEN EXISTS (
             SELECT 1 FROM logins l2
             WHERE l2.user_id = f.user_id
               AND DATE(l2.login_time) = date(f.first_day, '+1 day'))
           THEN 1 ELSE 0 END) AS came_back_next_day
FROM (SELECT user_id, MIN(DATE(login_time)) AS first_day
      FROM logins
      GROUP BY user_id) AS f;
```

7 users mein se 5 agle din wapas aaye: day-1 retention ~71%. LeetCode ka *Game Play Analysis IV* exactly yeh hai. Cohort retention ("January signups ka week 1, week 2, week 3 retention") isi ka bada version hai: cohort = signup ka week, column = signup ke baad kitne hafte, value = distinct active users.

## Rolling distinct count: DAU, WAU, MAU

"Har din ke liye, pichle 7 din mein kitne **alag** users active the?" Pehla khayal: `COUNT(DISTINCT user_id) OVER (ORDER BY day ROWS 6 PRECEDING)`. Yeh **nahi chalta**: SQLite, Postgres, MySQL teeno mein window aggregate ke andar `DISTINCT` allowed nahi.

Aur daily counts ko jodna galat hai: Aman 7 din roz aaya toh "sum of DAU" use 7 baar ginega, jabki WAU mein woh ek user hai. **WAU ≠ sum of DAU.**

Sahi tareeka: calendar ke har din ko us 7-day window ke saare logins se join karo, phir distinct gino:

```sql
-- shape only; exercise 8 builds it fully
FROM days
LEFT JOIN logins l
  ON DATE(l.login_time) BETWEEN date(days.d, '-6 days') AND days.d
GROUP BY days.d
```

Har login ~7 dino ki window mein judta hai, toh yeh join data ko ~7 guna karta hai. Bade scale pe isliye pehle `(user, day)` distinct karo, ya HyperLogLog jaise approximate counters use karo ([hld-23](#/topic/hld-23)). Interview mein yeh line bolna bonus hai.

## Interval overlap

"Kaunse do bookings ek saath chal rahe the?", "kaunse projects ka time clash hua?", "meeting rooms double-booked". Do intervals `[a_start, a_end]` aur `[b_start, b_end]` overlap karte hain **agar aur sirf agar**:

```text
a_start <= b_end  AND  b_start <= a_end
```

Ulta socho toh yaad rehta hai: overlap **nahi** hai tab jab ek doosre ke khatam hone ke baad shuru ho (`a_start > b_end` ya `b_start > a_end`). Uska NOT upar wala condition hai. Log char cases (andar, bahar, left overlap, right overlap) alag alag likhne baith jaate hain; ek line kaafi hai.

Teen details:

- **Pairs ek baar**: self-join mein `a.id < b.id`, warna (A, B) aur (B, A) dono aayenge aur A apne aap se bhi overlap karega.
- **Open-ended intervals**: `end_date` NULL = abhi chal raha hai. `COALESCE(end_date, '9999-12-31')` se door ki date bana do.
- **Overlap ka hissa**: `MAX(a_start, b_start)` se `MIN(a_end, b_end)` tak. SQLite mein multi-argument `MAX(x, y)` / `MIN(x, y)` scalar functions hain; MySQL aur Postgres mein `GREATEST` / `LEAST`.

Boundary ka sawaal bhi poochho: ek meeting 10:00 pe khatam aur doosri 10:00 pe shuru, overlap hai? Half-open intervals (`[start, end)`) mein nahi, toh `<` likho, `<=` nahi.

## Self-join pairs: "bought together"

Market basket analysis: "kaunse do products ek hi order mein saath kharide gaye?" `order_items` ko khud se join karo, same order, alag product, aur `a.product_id < b.product_id` taaki har pair ek baar aaye:

```sql
SELECT a.product_id AS p1,
       b.product_id AS p2,
       COUNT(*)     AS together
FROM order_items a
JOIN order_items b
  ON b.order_id = a.order_id
 AND a.product_id < b.product_id
GROUP BY a.product_id, b.product_id
ORDER BY together DESC, p1, p2
LIMIT 3;
```

| p1 | p2 | together |
|---|---|---|
| 6 | 8 | 2 |
| 1 | 6 | 1 |
| 2 | 7 | 1 |

Airdopes (6) aur USB-C cable (8) do orders mein saath gaye. "Customers who bought this also bought" (exercise 7) isi ka ek-product version hai, jahan `<` ki jagah `<>` aata hai kyunki ek side fix hai. Har order mein k items hon toh k² pairs bante hain; bade carts pe yeh join mehenga hai.

## Running total ka threshold

"Projects start date ke order mein fund karo jab tak total budget 1.3 crore cross na kare", "bus mein log weight limit tak chadhte hain, aakhri kaun chadha?" (LeetCode *Last Person to Fit in the Bus*). Shape:

1. `SUM(x) OVER (ORDER BY ... ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)` = running total ([ch 9](#/topic/sql-09)).
2. CTE mein wrap, bahar `WHERE running <= limit`.
3. "Aakhri kaun" chahiye toh usme se `ORDER BY running DESC LIMIT 1`.

Trap: NULL. `SUM` NULL ko ignore karta hai, toh NULL budget wala project running total badhaye bina "fit" ho jaata hai, jabki usko fund karna hi nahi tha. Pehle WHERE mein hatao (exercise 16).

## Pareto: top X% ka hissa

"Top 20% customers kitna revenue laate hain?" Do steps: har customer ka total, phir unme top 20% pehchano (`CUME_DIST() OVER (ORDER BY total DESC) <= 0.2` [ch 8](#/topic/sql-08) se, ya `NTILE(5) = 1`), phir unka sum / sabka sum. Exercise 13. CUME_DIST ties ko same value deta hai, toh boundary pe do barabar spend wale customers dono andar ya dono bahar rahenge; NTILE unhe tod sakta hai. Interview mein yeh farak bolo.

## Row arithmetic: swap aur reorder

LeetCode ka *Exchange Seats*: "har do lagaatar students ki seat badlo (1↔2, 3↔4), aakhri akela odd wahi rahe." Join ki zaroorat nahi, id pe arithmetic:

```sql
CASE
  WHEN id % 2 = 1 AND id = (SELECT MAX(id) FROM seat) THEN id   -- last odd seat stays
  WHEN id % 2 = 1 THEN id + 1                                     -- odd moves forward
  ELSE id - 1                                                     -- even moves back
END AS new_id
```

Pehli condition ka order matter karta hai: odd wali generic condition pehle likhi toh aakhri student `MAX + 1` pe chala jaayega. Ids mein gaps ho sakte hain toh id ki jagah `ROW_NUMBER()` pe yahi karo. `LAG` / `LEAD` wala tareeka bhi chalta hai (odd row ko `LEAD` ka naam, even ko `LAG` ka).

## Sorting traps

Kuch data text mein hota hai jo sahi sort nahi hota:

| Data | Text sort | Sahi order | Fix |
|---|---|---|---|
| `'2024-Fall'`, `'2024-Spring'` | Fall pehle (F < S) | Spring, phir Fall | CASE se key: year × 10 + (Spring 1, Fall 2) |
| `'Jan'`, `'Feb'`, `'Mar'` | Feb, Jan, Mar | Jan, Feb, Mar | month number column ya CASE |
| `'9'`, `'10'` (numbers as text) | `'10'` pehle | 9, 10 | `CAST(x AS INTEGER)` |
| `'1/2/2025'` (DD/MM ya MM/DD?) | kachra | date order | ISO `YYYY-MM-DD` mein convert |

`school.enrollments.semester` isi trap ka example hai: `ORDER BY semester` deta hai 2023-Fall, 2024-Fall, 2024-Spring, 2025-Spring. 2024-Fall asal mein 2024-Spring ke **baad** aata hai. "Pehla / aakhri semester" wale kisi bhi sawaal mein text sort chupchaap galat answer deta hai (exercise 15).

## Bade naam wale problems jo isi chapter se nikalte hain

LeetCode ke yeh mashhoor Hard SQL problems naye patterns nahi hain, upar wale ka combination hain:

- *Human Traffic of Stadium* (601): gaps & islands on ids + filter on island size.
- *Trips and Users* (262): JOIN ke saath anti-condition (banned users dono side), phir date-wise cancellation ratio (conditional aggregate).
- *Median Employee Salary* (569, Premium): per group median.
- *Department Highest Salary* (184): max per group, ties ke saath.
- *Find the Quiet Students in All Exams* (1412, Premium): "never top, never bottom" = window MAX / MIN + HAVING violations = 0 (exercise 11).

[LeetCode SQL 50](#/topic/sql-lc50) mein is chapter ke patterns: *Product Price at a Given Date* (as-of), *Count Salary Categories* (zero buckets), *Last Person to Fit in the Bus* (running threshold), *Exchange Seats* (row arithmetic), *Investments in 2016* (duplicate values + unique values ek saath), *Friend Requests II* (UNION ALL + count), *Customers Who Bought All Products* (division), *Group Sold Products By The Date* (ordered string aggregation).

## Interview angle

**1. Pattern bolo, phir likho.** "Yeh top-N per group hai, ties ke saath, toh DENSE_RANK." Naam bolne se interviewer ko turant pata chalta hai ki tum kahan ja rahe ho, aur woh beech mein hint dena band kar deta hai.

**2. Ek se zyada tareeke.** Har medium ke liye do raaste tayyar rakho: subquery vs window, NOT IN vs NOT EXISTS, self-join vs LAG. Follow-up "bina window function ke karo" bahut common hai (MySQL 5.7 wale purane systems ki wajah se).

**3. Edge cases khud test karo.** Ties, NULL, khaali group, duplicates, ek hi row wala group (median, Nth), open-ended interval.

**4. Performance.** Kaunsa index (`(partition_col, order_col)`), kaunsa join data ko guna karega (rolling window, market basket), aur kab approximate chalega (HyperLogLog).

::: interview
Median ka sawaal aaye toh pehle poochho: "Even count pe do beech ki values ka average chahiye, ya lower wali?" Phir bolo: "Postgres mein `PERCENTILE_CONT(0.5)`. MySQL ya SQLite mein ROW_NUMBER aur COUNT se: rows `(n+1)/2` aur `(n+2)/2` ka average, jo odd aur even dono sambhalta hai." Dialect jaanna senior signal hai.
:::

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
| Cheez | SQLite (playground) | MySQL 8 | PostgreSQL |
|---|---|---|---|
| Median / percentile | window functions se | window functions se | `PERCENTILE_CONT` / `PERCENTILE_DISC ... WITHIN GROUP` |
| Ordered string aggregation | `group_concat(x, ', ' ORDER BY x)` (3.44+) | `GROUP_CONCAT(x ORDER BY x SEPARATOR ', ')` | `STRING_AGG(x, ', ' ORDER BY x)` |
| Do values ka bada / chhota | `MAX(a, b)` / `MIN(a, b)` | `GREATEST` / `LEAST` | `GREATEST` / `LEAST` |
| `COUNT(DISTINCT x) OVER (...)` | ✗ | ✗ | ✗ |
| Date + days | `date(d, '+1 day')` | `d + INTERVAL 1 DAY` | `d + 1` (date type) |
| Days between | `julianday(a) - julianday(b)` | `DATEDIFF(a, b)` | `a - b` |
| Series / calendar | recursive CTE | recursive CTE | `generate_series()` |
| Inline table | `VALUES (...)` in CTE | `VALUES ROW(...)` (8.0.19+) ya `SELECT ... UNION ALL` | `VALUES (...)` |
| Boolean ka SUM | `SUM(x > 5)` chalta hai | chalta hai | ✗ (`SUM(CASE ...)` ya `COUNT(*) FILTER (WHERE ...)`) |

Postgres ka `FILTER` clause conditional aggregation ka sabse saaf roop hai: `COUNT(*) FILTER (WHERE status = 'delivered')`. SQLite bhi `FILTER` support karta hai (3.30+); MySQL nahi.
:::

## Quick recap

- Process: output ka grain → edge cases → CTE steps → chhote data pe trace → performance line.
- Pattern pehchano, naam bolo. Upar wala "sawaal mein kya dikhe" table revision ki cheez hai.
- Duplicates: values (`HAVING COUNT > 1`), rows (`IN` ya `COUNT() OVER`), delete (`ROW_NUMBER > 1`). String aggregation mein andar ORDER BY.
- All / none / only: GROUP BY + `HAVING SUM(CASE WHEN violation THEN 1 ELSE 0 END) = 0`. NULL ko violation gino.
- As-of lookup: `date <= X` filter + latest row (`ROW_NUMBER = 1`). Pehle ki history nahi toh NULL.
- Median: `ROW_NUMBER` + `COUNT`, rows `(n+1)/2` aur `(n+2)/2` ka AVG. Postgres mein `PERCENTILE_CONT`.
- Zero groups: list (VALUES / recursive) + LEFT JOIN + `COUNT(column)`.
- Funnel: steps list + `COUNT(DISTINCT)` + `LAG`. Retention: first day + "agle din aaya?" EXISTS.
- Rolling distinct: `COUNT(DISTINCT) OVER` nahi chalta; calendar + range join. WAU ≠ sum of DAU.
- Overlap: `a_start <= b_end AND b_start <= a_end`, pairs `a.id < b.id`, NULL end ko door ki date.
- Threshold: running SUM + `WHERE running <= limit`, NULL pehle hatao.
- Text sort traps: semesters, month names, numbers as text. Sort key CASE se banao.

Ab 16 exercises, har ek ek alag pattern. Prompt padhte hi pehle pattern ka naam socho, phir likho.

::: sql sql-10-01
@schema company
@prompt
Payroll audit: woh salaries jo **ek se zyada employees** ki hain, kitne logon ki, aur kaun kaun.

- `names` = un employees ke `first_name`, alphabetical order mein, `', '` (comma, space) se jude. Jaise `'Arjun, Kavya'`.

Columns, isi order mein: `salary`, `employees`, `names`.

Sort: `salary` descending.
@hint
`GROUP BY salary HAVING COUNT(*) > 1`, aur naam ke liye `group_concat(first_name, ', ' ORDER BY first_name)`. Andar ka ORDER BY bhoole toh naam kisi bhi order mein aa sakte hain.
@solution
SELECT salary,
       COUNT(*) AS employees,
       group_concat(first_name, ', ' ORDER BY first_name) AS names
FROM employees
GROUP BY salary
HAVING COUNT(*) > 1
ORDER BY salary DESC;
:::

::: sql sql-10-02
@schema school
@prompt
`school` mein exam ke liye seating plan banana hai: har do lagaatar students ki seat badal do. Student 1 seat 2 pe, student 2 seat 1 pe, 3 ↔ 4, waise hi aage. Students ki ginti odd ho toh aakhri student apni seat pe hi rahega. (`student_id` 1 se lagaatar hai.)

Columns, isi order mein: `seat_id` (nayi seat), `name`.

Sort: `seat_id` ascending.

Check: seat 1 pe Bhuvan Rao, seat 2 pe Aditi Sharma, aur 15 students hain toh seat 15 pe Ojas Pandey (15) hi rahega.
@hint
JOIN nahi chahiye, `student_id` pe CASE: odd aur aakhri = wahi id, odd = id + 1, even = id − 1. "Aakhri" ke liye `(SELECT MAX(student_id) FROM students)`. CASE mein aakhri wali condition sabse pehle likho.
@solution
SELECT CASE
         WHEN student_id % 2 = 1
              AND student_id = (SELECT MAX(student_id) FROM students) THEN student_id
         WHEN student_id % 2 = 1 THEN student_id + 1
         ELSE student_id - 1
       END AS seat_id,
       name
FROM students
ORDER BY seat_id;
:::

::: sql sql-10-03
@schema company
@prompt
Ek purane audit ke liye har employee ki salary **31 December 2022 ko** kya thi, `salary_history` se. Us din jo salary chal rahi thi = us date ya usse pehle ki sabse latest `effective_from` wali row.

- Sirf woh employees jinki us date tak koi history row hai.
- `since` = woh `effective_from` jisse woh salary chal rahi thi.

Columns, isi order mein: `emp_id`, `first_name`, `salary_on_2022_12_31`, `since`.

Sort: `emp_id` ascending.

Check: Sneha (8) ki salary aaj 140000 hai, lekin 2022 ke end mein 120000 thi (April 2022 se). Tanvi (19) ki history 2023 mein shuru hoti hai, toh woh nahi aayegi.
@hint
CTE mein pehle `WHERE effective_from <= '2022-12-31'`, phir `ROW_NUMBER() OVER (PARTITION BY emp_id ORDER BY effective_from DESC)`. Bahar `rn = 1` aur `employees` se naam. Filter ko ROW_NUMBER ke baad lagaya toh aaj ki salary aayegi.
@solution
WITH asof AS (
  SELECT emp_id,
         salary,
         effective_from,
         ROW_NUMBER() OVER (PARTITION BY emp_id
                            ORDER BY effective_from DESC) AS rn
  FROM salary_history
  WHERE effective_from <= '2022-12-31'
)
SELECT e.emp_id,
       e.first_name,
       a.salary         AS salary_on_2022_12_31,
       a.effective_from AS since
FROM asof a
JOIN employees e ON e.emp_id = a.emp_id
WHERE a.rn = 1
ORDER BY e.emp_id;
:::

::: sql sql-10-04
@schema shop
@prompt
Loyalty team ko **order frequency distribution** chahiye: kitne customers ne 0 orders kiye, kitno ne 1, kitno ne 2, ... sabse zyada orders wale customer tak.

- Order = `cancelled` nahi (baaki saare statuses gino).
- Jin customers ka ek bhi order nahi, woh 0 wale bucket mein.
- **Har** bucket 0 se lekar max tak aana chahiye, chahe usme 0 customers hon.

Columns, isi order mein: `orders_placed`, `customers`.

Sort: `orders_placed` ascending.

Check: kisi customer ke exactly 1 ya exactly 4 orders nahi hain, phir bhi `orders_placed` = 1 aur 4 ki rows 0 ke saath aani chahiye.
@hint
CTE 1: har customer ke orders, `customers LEFT JOIN orders` with `status <> 'cancelled'` **ON mein**, aur `COUNT(o.order_id)`. CTE 2 (recursive): buckets 0 se `(SELECT MAX(orders) FROM ...)` tak. Bahar `buckets LEFT JOIN` CTE 1 aur `COUNT(customer_id)`.
@solution
WITH RECURSIVE per_customer AS (
  SELECT c.customer_id,
         COUNT(o.order_id) AS orders
  FROM customers c
  LEFT JOIN orders o
    ON o.customer_id = c.customer_id
   AND o.status <> 'cancelled'
  GROUP BY c.customer_id
),
buckets(n) AS (
  SELECT 0
  UNION ALL
  SELECT n + 1
  FROM buckets
  WHERE n < (SELECT MAX(orders) FROM per_customer)
)
SELECT b.n AS orders_placed,
       COUNT(p.customer_id) AS customers
FROM buckets b
LEFT JOIN per_customer p ON p.orders = b.n
GROUP BY b.n
ORDER BY b.n;
:::

::: sql sql-10-05
@schema company
@prompt
Har department ki **median salary**. Even number of employees ho toh beech ki do salaries ka average.

- Sirf woh employees jinka department hai. Legal (koi nahi) nahi aayega.
- `employees` = department ki headcount.

Columns, isi order mein: `dept_name`, `employees`, `median_salary`.

Sort: `median_salary` descending, tie ho toh `dept_name` ascending.

Check: Engineering mein 10 log hain; 5th aur 6th salary 100000 aur 140000 hai, toh median 120000. HR ke 2 logon ka median 80000.
@hint
CTE mein `ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary, emp_id) AS rn` aur `COUNT(*) OVER (PARTITION BY dept_id) AS cnt`. Bahar `WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)`, `GROUP BY` department, `AVG(salary)`.
@solution
WITH ranked AS (
  SELECT dept_id,
         salary,
         ROW_NUMBER() OVER (PARTITION BY dept_id ORDER BY salary, emp_id) AS rn,
         COUNT(*)     OVER (PARTITION BY dept_id)                         AS cnt
  FROM employees
  WHERE dept_id IS NOT NULL
)
SELECT d.dept_name,
       r.cnt        AS employees,
       AVG(r.salary) AS median_salary
FROM ranked r
JOIN departments d ON d.dept_id = r.dept_id
WHERE r.rn IN ((r.cnt + 1) / 2, (r.cnt + 2) / 2)
GROUP BY d.dept_name, r.cnt
ORDER BY median_salary DESC, d.dept_name;
:::

::: sql sql-10-06
@schema activity
@prompt
`activity.events` ka **purchase funnel**: `view` → `add_to_cart` → `checkout` → `purchase`.

- Har step pe kitne **alag users** us event tak pahunche (`users`).
- `pct_of_prev_step` = is step ke users, pichle step ke users ka kitna percent, 1 decimal. Pehle step pe NULL.
- `pct_of_top` = is step ke users, `view` wale users ka kitna percent, 1 decimal.
- Steps hamesha isi order mein aane chahiye (alphabetical nahi), aur koi step khaali ho toh bhi uski row aaye.

Columns, isi order mein: `step_no` (1 se 4), `step`, `users`, `pct_of_prev_step`, `pct_of_top`.

Sort: `step_no` ascending.
@hint
Steps ki list inline: `WITH steps(step_no, event_type) AS (VALUES (1, 'view'), (2, 'add_to_cart'), ...)`. Phir `steps LEFT JOIN events` aur `COUNT(DISTINCT e.user_id)`. Ratios ke liye grouped result pe `LAG(users) OVER (ORDER BY step_no)` aur `FIRST_VALUE(users) OVER (ORDER BY step_no)`.
@solution
WITH steps(step_no, event_type) AS (
  VALUES (1, 'view'), (2, 'add_to_cart'), (3, 'checkout'), (4, 'purchase')
),
reached AS (
  SELECT s.step_no,
         s.event_type,
         COUNT(DISTINCT e.user_id) AS users
  FROM steps s
  LEFT JOIN events e ON e.event_type = s.event_type
  GROUP BY s.step_no, s.event_type
)
SELECT step_no,
       event_type AS step,
       users,
       ROUND(100.0 * users / LAG(users)         OVER (ORDER BY step_no), 1) AS pct_of_prev_step,
       ROUND(100.0 * users / FIRST_VALUE(users) OVER (ORDER BY step_no), 1) AS pct_of_top
FROM reached
ORDER BY step_no;
:::

::: sql sql-10-07
@schema shop
@prompt
Product page pe "**customers who bought this also bought**" section banana hai **Airdopes 141** (`product_id = 6`) ke liye.

- Woh doosre products jo kisi order mein Airdopes ke **saath** the.
- `cancelled` orders mat gino.
- `orders_together` = kitne alag orders mein dono saath the.

Columns, isi order mein: `product_id`, `product_name`, `orders_together`.

Sort: `orders_together` descending, tie ho toh `product_id` ascending.
@hint
`order_items` ka self-join: `a` mein Airdopes wali line, `b` mein **same order** ki doosri lines (`b.order_id = a.order_id AND b.product_id <> a.product_id`). `orders` se status filter, `products` se `b` ka naam, `COUNT(DISTINCT a.order_id)`.
@solution
SELECT p.product_id,
       p.product_name,
       COUNT(DISTINCT a.order_id) AS orders_together
FROM order_items a
JOIN order_items b
  ON b.order_id = a.order_id
 AND b.product_id <> a.product_id
JOIN orders o   ON o.order_id = a.order_id
JOIN products p ON p.product_id = b.product_id
WHERE a.product_id = 6
  AND o.status <> 'cancelled'
GROUP BY p.product_id, p.product_name
ORDER BY orders_together DESC, p.product_id;
:::

::: sql sql-10-08
@schema activity
@prompt
Growth dashboard: **2025-01-07 se 2025-01-14** tak har din ke liye do numbers:

- `dau` = us din kitne alag users ne login kiya.
- `active_7d` = us din ko milake **pichle 7 din** (din − 6 se din tak) mein kitne **alag** users ne kam se kam ek baar login kiya.

Columns, isi order mein: `day`, `dau`, `active_7d`.

Sort: `day` ascending.

Check: 2025-01-07 ko `active_7d` 6 hai (1–7 January mein users 1, 2, 3, 4, 5, 6), jabki un 7 dino ke DAU ka sum 23 hai. WAU sum of DAU nahi hota.
@hint
Recursive calendar `days` (7 se 14 January). Phir `days LEFT JOIN logins l ON DATE(l.login_time) BETWEEN date(days.d, '-6 days') AND days.d`, `GROUP BY days.d`. `active_7d` = `COUNT(DISTINCT l.user_id)`; `dau` ke liye usi join pe `COUNT(DISTINCT CASE WHEN DATE(l.login_time) = days.d THEN l.user_id END)`.
@solution
WITH RECURSIVE days(d) AS (
  SELECT '2025-01-07'
  UNION ALL
  SELECT date(d, '+1 day')
  FROM days
  WHERE d < '2025-01-14'
)
SELECT days.d AS day,
       COUNT(DISTINCT CASE WHEN DATE(l.login_time) = days.d THEN l.user_id END) AS dau,
       COUNT(DISTINCT l.user_id) AS active_7d
FROM days
LEFT JOIN logins l
  ON DATE(l.login_time) BETWEEN date(days.d, '-6 days') AND days.d
GROUP BY days.d
ORDER BY days.d;
:::

::: sql sql-10-09
@schema activity
@prompt
User growth chart: har us din ke liye jis din kam se kam ek **naya** user aaya:

- `new_users` = jin users ka **pehla login** us din hua.
- `total_users` = us din tak kitne alag users kabhi na kabhi login kar chuke (running total).

User 7 ne kabhi login nahi kiya, woh kahin nahi aayega.

Columns, isi order mein: `day`, `new_users`, `total_users`.

Sort: `day` ascending.
@hint
CTE: har user ka `MIN(DATE(login_time)) AS first_day`. Phir `GROUP BY first_day` se `COUNT(*)`, aur usi grouped result pe running total: `SUM(COUNT(*)) OVER (ORDER BY first_day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`.
@solution
WITH first_seen AS (
  SELECT user_id,
         MIN(DATE(login_time)) AS first_day
  FROM logins
  GROUP BY user_id
)
SELECT first_day AS day,
       COUNT(*) AS new_users,
       SUM(COUNT(*)) OVER (ORDER BY first_day
                           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS total_users
FROM first_seen
GROUP BY first_day
ORDER BY first_day;
:::

::: sql sql-10-10
@schema company
@prompt
Resource planning: **same department** ke woh project pairs jinki timelines **overlap** karti hain (dono ek hi waqt pe chal rahe the). `end_date` NULL = project abhi bhi chal raha hai.

- Har pair ek hi baar: `project_a` ka `project_id` chhota ho.
- `overlap_from` = dono mein se jo baad mein shuru hua uski `start_date`.
- `overlap_to` = dono mein se jo pehle khatam hua uski `end_date`; agar dono abhi chal rahe hain toh `NULL`.

Columns, isi order mein: `dept_name`, `project_a`, `project_b`, `overlap_from`, `overlap_to`.

Sort: `dept_name` ascending, phir `overlap_from` ascending, phir `project_a` ascending.

Check: Mobile App v2 (2024-03-31 ko khatam) aur Data Platform (2025 mein shuru) overlap **nahi** karte, toh woh pair nahi aayega.
@hint
`projects p1 JOIN projects p2 ON p2.dept_id = p1.dept_id AND p1.project_id < p2.project_id`. Overlap: `p1.start_date <= COALESCE(p2.end_date, '9999-12-31') AND p2.start_date <= COALESCE(p1.end_date, '9999-12-31')`. SQLite mein do values ka bada / chhota `MAX(x, y)` / `MIN(x, y)`; door wali date ko wapas NULL banane ke liye `NULLIF(..., '9999-12-31')`.
@solution
SELECT d.dept_name,
       p1.project_name AS project_a,
       p2.project_name AS project_b,
       MAX(p1.start_date, p2.start_date) AS overlap_from,
       NULLIF(MIN(COALESCE(p1.end_date, '9999-12-31'),
                  COALESCE(p2.end_date, '9999-12-31')), '9999-12-31') AS overlap_to
FROM projects p1
JOIN projects p2
  ON p2.dept_id = p1.dept_id
 AND p1.project_id < p2.project_id
JOIN departments d ON d.dept_id = p1.dept_id
WHERE p1.start_date <= COALESCE(p2.end_date, '9999-12-31')
  AND p2.start_date <= COALESCE(p1.end_date, '9999-12-31')
ORDER BY d.dept_name, overlap_from, project_a;
:::

::: sql sql-10-11
@schema school
@prompt
"**Quiet students**": woh students jo apne liye gaye kisi bhi course mein na kabhi **top scorer** the, na kabhi **bottom scorer**. (Top / bottom = us course ke graded scores ka maximum / minimum; tie ho toh sab top / bottom gine jaayenge.)

- Sirf graded scores (NULL ignore).
- Jiska ek bhi graded score nahi, woh list mein nahi aayega.

Columns, isi order mein: `student_id`, `name`.

Sort: `student_id` ascending.
@hint
CTE mein har graded enrollment ke saath `MAX(score) OVER (PARTITION BY course_id)` aur `MIN(...)`. Phir student pe `GROUP BY` aur `HAVING SUM(CASE WHEN score = top OR score = bottom THEN 1 ELSE 0 END) = 0` ("violations zero").
@solution
WITH ranked AS (
  SELECT student_id,
         course_id,
         score,
         MAX(score) OVER (PARTITION BY course_id) AS top_score,
         MIN(score) OVER (PARTITION BY course_id) AS bottom_score
  FROM enrollments
  WHERE score IS NOT NULL
)
SELECT s.student_id,
       s.name
FROM ranked r
JOIN students s ON s.student_id = r.student_id
GROUP BY s.student_id, s.name
HAVING SUM(CASE WHEN r.score = r.top_score
                  OR r.score = r.bottom_score THEN 1 ELSE 0 END) = 0
ORDER BY s.student_id;
:::

::: sql sql-10-12
@schema shop
@prompt
Kis **city** mein sabse zyada customers hain? Tie ho toh saari tied cities dikhao.

Columns, isi order mein: `city`, `customers`.

Sort: `city` ascending.

Check: teen cities tie mein hain. `ORDER BY customers DESC LIMIT 1` sirf ek dega, aur woh bhi koi bhi.
@hint
CTE mein `GROUP BY city` se counts, phir `WHERE customers = (SELECT MAX(customers) FROM city_counts)`. Ya `RANK() OVER (ORDER BY COUNT(*) DESC) = 1`.
@solution
WITH city_counts AS (
  SELECT city, COUNT(*) AS customers
  FROM customers
  GROUP BY city
)
SELECT city, customers
FROM city_counts
WHERE customers = (SELECT MAX(customers) FROM city_counts)
ORDER BY city;
:::

::: sql sql-10-13
@schema shop
@prompt
**Pareto check**: delivered revenue ke hisaab se top 20% customers poore revenue ka kitna hissa laate hain?

- Har customer ka spend = `delivered` orders ki line items ka `quantity * unit_price` total. Sirf woh customers jinka spend hai.
- Top 20% = `CUME_DIST() OVER (ORDER BY spend DESC) <= 0.2`.
- Ek hi row: kitne top customers, unka revenue, sabka revenue, aur top ka percent (1 decimal).

Columns, isi order mein: `top_customers`, `top_revenue`, `all_revenue`, `pct_of_revenue`.
@hint
CTE 1 `spend` (GROUP BY customer). CTE 2 usi pe `CUME_DIST()`. Bahar `WHERE cd <= 0.2` ke saath `COUNT(*)`, `SUM(total)`, aur sabka total ek scalar subquery `(SELECT SUM(total) FROM spend)` se.
@solution
WITH spend AS (
  SELECT o.customer_id,
         SUM(oi.quantity * oi.unit_price) AS total
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  WHERE o.status = 'delivered'
  GROUP BY o.customer_id
),
ranked AS (
  SELECT customer_id,
         total,
         CUME_DIST() OVER (ORDER BY total DESC) AS cd
  FROM spend
)
SELECT COUNT(*)   AS top_customers,
       SUM(total) AS top_revenue,
       (SELECT SUM(total) FROM spend) AS all_revenue,
       ROUND(100.0 * SUM(total) / (SELECT SUM(total) FROM spend), 1) AS pct_of_revenue
FROM ranked
WHERE cd <= 0.2;
:::

::: sql sql-10-14
@schema shop
@prompt
UPI cashback campaign ke liye woh customers jinhone **sirf UPI** se pay kiya hai: unke **saare** orders (kisi bhi status ke) `payment_method = 'UPI'` wale hain.

Columns, isi order mein: `customer_id`, `name`, `orders` (unke kul orders).

Sort: `customer_id` ascending.

Check: Aarav (1) ke zyada tar orders UPI hain, lekin ek Card bhi hai, toh woh nahi aayega.
@hint
`WHERE payment_method = 'UPI'` lagaya toh har woh customer aa jaayega jisne **kabhi** UPI use kiya. Saare orders pe GROUP BY karo aur HAVING mein violations gino: `SUM(CASE WHEN payment_method = 'UPI' THEN 0 ELSE 1 END) = 0` (yeh NULL payment ko bhi violation maanta hai).
@solution
SELECT c.customer_id,
       c.name,
       COUNT(*) AS orders
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
GROUP BY c.customer_id, c.name
HAVING SUM(CASE WHEN o.payment_method = 'UPI' THEN 0 ELSE 1 END) = 0
ORDER BY c.customer_id;
:::

::: sql sql-10-15
@schema school
@prompt
Har student (jiske kam se kam **2 alag semesters** mein graded scores hain) ka pehle semester ka average vs aakhri semester ka average, aur trend.

- Semester ka average = us semester ke graded scores ka AVG.
- Semesters ka asli order: saal, aur ek saal ke andar **Spring pehle, Fall baad mein**. Dhyan: `'2024-Fall'` text mein `'2024-Spring'` se pehle sort hota hai.
- `trend` = `'improved'` (aakhri > pehla), `'dropped'` (aakhri < pehla), ya `'same'`.
- Averages output mein 1 decimal tak round.

Columns, isi order mein: `name`, `first_sem_avg`, `last_sem_avg`, `trend`.

Sort: `name` ascending.

Check: Naveen Kumar ke semesters 2023-Fall (88), 2024-Spring (77), 2024-Fall (90) hain. Sahi order mein aakhri 90 hai, toh `'improved'`. Text sort mein aakhri 2024-Spring (77) ban jaata aur `'dropped'` aata.
@hint
CTE 1: `GROUP BY student_id, semester` se AVG, aur sort key: `CAST(substr(semester, 1, 4) AS INTEGER) * 10 + CASE substr(semester, 6) WHEN 'Spring' THEN 1 WHEN 'Fall' THEN 2 END`. CTE 2: `FIRST_VALUE` / `LAST_VALUE` with frame `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING` aur `COUNT(*)` usi window pe (ya do ROW_NUMBER: asc aur desc). Bahar `semesters >= 2`, aur har student ek row (`DISTINCT` ya `rn = 1`).
@solution
WITH sem AS (
  SELECT student_id,
         semester,
         CAST(substr(semester, 1, 4) AS INTEGER) * 10
           + CASE substr(semester, 6) WHEN 'Spring' THEN 1 WHEN 'Fall' THEN 2 END AS sem_key,
         AVG(score) AS sem_avg
  FROM enrollments
  WHERE score IS NOT NULL
  GROUP BY student_id, semester
),
ends AS (
  SELECT student_id,
         FIRST_VALUE(sem_avg) OVER w AS first_avg,
         LAST_VALUE(sem_avg)  OVER w AS last_avg,
         COUNT(*)             OVER w AS semesters
  FROM sem
  WINDOW w AS (PARTITION BY student_id ORDER BY sem_key
               ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
)
SELECT DISTINCT
       s.name,
       ROUND(e.first_avg, 1) AS first_sem_avg,
       ROUND(e.last_avg, 1)  AS last_sem_avg,
       CASE WHEN e.last_avg > e.first_avg THEN 'improved'
            WHEN e.last_avg < e.first_avg THEN 'dropped'
            ELSE 'same' END  AS trend
FROM ends e
JOIN students s ON s.student_id = e.student_id
WHERE e.semesters >= 2
ORDER BY s.name;
:::

::: sql sql-10-16
@schema company
@prompt
Finance ke paas naye projects ke liye **1.3 crore (13,000,000)** ka budget tha. Projects `start_date` ke order mein fund hue (same date pe chhota `project_id` pehle), aur tab tak jab tak cumulative budget 1.3 crore ke andar raha. Jin projects ka `budget` NULL hai (abhi approve nahi hua), unhe fund nahi kiya jaata aur woh cumulative mein bhi nahi gine jaate.

Kaunse projects fund hue?

Columns, isi order mein: `project_name`, `start_date`, `budget`, `cumulative_budget`.

Sort: `start_date` ascending.

Check: Annual Audit (budget NULL) list mein **nahi** aana chahiye. NULL filter bhoole toh woh 12,600,000 cumulative ke saath "fit" dikhega.
@hint
CTE mein `WHERE budget IS NOT NULL`, phir `SUM(budget) OVER (ORDER BY start_date, project_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`. Bahar `WHERE cumulative_budget <= 13000000`.
@solution
WITH running AS (
  SELECT project_id,
         project_name,
         start_date,
         budget,
         SUM(budget) OVER (ORDER BY start_date, project_id
                           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulative_budget
  FROM projects
  WHERE budget IS NOT NULL
)
SELECT project_name, start_date, budget, cumulative_budget
FROM running
WHERE cumulative_budget <= 13000000
ORDER BY start_date, project_id;
:::

::: quiz
@q "Woh customers jinhone **sirf** UPI se pay kiya." Kaunsi query galat hai?
@options
- `GROUP BY customer_id HAVING SUM(CASE WHEN payment_method = 'UPI' THEN 0 ELSE 1 END) = 0`
- `WHERE payment_method = 'UPI' GROUP BY customer_id`
- `GROUP BY customer_id HAVING MIN(payment_method) = 'UPI' AND MAX(payment_method) = 'UPI'`
- `WHERE customer_id NOT IN (SELECT customer_id FROM orders WHERE payment_method <> 'UPI')`
@answer 2
@explain WHERE pehle non-UPI rows hata deta hai, toh har woh customer bachta hai jisne kabhi bhi UPI use kiya. "Only" ke liye saare orders dekhne padte hain aur violations gine jaate hain. (NULL payment ho toh option 3 aur 4 bhi dhyan maangte hain.)
:::

::: quiz
@q 6 rows ka median nikaalna hai `ROW_NUMBER` (rn) aur `COUNT` (cnt = 6) se. Kaunsi rows lenge?
@options
- Sirf rn = 3
- rn = 3 aur rn = 4, unka AVG
- rn = 4 aur rn = 5
- Sirf rn = 4
@answer 2
@explain `(cnt + 1) / 2 = 3` aur `(cnt + 2) / 2 = 4` (integer division). Even count pe beech ki do rows ka average median hai. Odd count (jaise 5) pe dono formulas 3 dete hain, toh ek hi row.
:::

::: quiz
@q Interval A = [10, 20], B = [15, 30]. Kaunsi condition sahi overlap check hai?
@options
- `A.start >= B.start AND A.end <= B.end`
- `A.start <= B.end AND B.start <= A.end`
- `A.start BETWEEN B.start AND B.end`
- `A.end >= B.end`
@answer 2
@explain Do intervals tab overlap karte hain jab har ek doosre ke khatam hone se pehle shuru ho. Option 1 sirf "A poora B ke andar" pakadta hai, option 3 woh case miss karta hai jab B, A ke andar shuru ho.
:::

::: quiz
@q Pichle 7 din ke distinct active users (WAU) har din ke liye chahiye. Kaunsa tareeka sahi hai?
@options
- Pichle 7 din ke DAU ka SUM
- `COUNT(DISTINCT user_id) OVER (ORDER BY day ROWS 6 PRECEDING)`
- Calendar ke har din ko `[din − 6, din]` ke logins se join karke `COUNT(DISTINCT user_id)`
- `MAX(dau) OVER (ORDER BY day ROWS 6 PRECEDING)`
@answer 3
@explain DAU ka sum ek user ko har din alag ginta hai. Window aggregates mein DISTINCT SQLite, MySQL aur Postgres teeno mein allowed nahi. Range join + COUNT(DISTINCT) sahi hai; bahut bade data pe HyperLogLog jaise approximate counters.
:::

::: quiz
@q `SELECT DISTINCT semester FROM enrollments ORDER BY semester;` kya order dega?
@options
- 2023-Fall, 2024-Spring, 2024-Fall, 2025-Spring
- 2023-Fall, 2024-Fall, 2024-Spring, 2025-Spring
- 2025-Spring, 2024-Spring, 2024-Fall, 2023-Fall
- Error, text pe ORDER BY nahi hota
@answer 2
@explain Text comparison character by character hota hai, aur 'F' 'S' se pehle aata hai, toh 2024-Fall 2024-Spring se pehle aa gaya. Asli order ke liye year aur season se numeric sort key banao.
:::

::: quiz
@q Budget threshold wali query mein ek project ka budget NULL hai. `SUM(budget) OVER (ORDER BY start_date ...)` us row pe kya dega?
@options
- NULL
- 0
- Pichli row ka cumulative hi (NULL ignore hua)
- Error
@answer 3
@explain SUM NULL ko ignore karta hai, toh running total wahi rehta hai jo pichli row tak tha. Isliye NULL budget wala project `<= limit` filter pass kar leta hai. Fund nahi karna toh pehle `WHERE budget IS NOT NULL`.
:::

::: quiz
@q "Kis city mein sabse zyada customers hain?" Teen cities tie mein hain. `ORDER BY customers DESC LIMIT 1` ka problem kya hai?
@options
- Koi problem nahi
- Sirf ek city aayegi, aur kaunsi aayegi yeh guaranteed nahi
- Error aayega
- Saari cities aayengi
@answer 2
@explain LIMIT 1 ties ko kaat deta hai aur tie mein kaunsi row pehle aayegi, iski guarantee nahi. "Max with ties" ke liye `= (SELECT MAX(...))` ya `RANK() = 1`.
:::

::: quiz
@q Market basket query mein `JOIN order_items b ON b.order_id = a.order_id AND a.product_id < b.product_id` mein `<` kyun hai, `<>` kyun nahi?
@options
- `<` tez chalta hai
- Har pair ek hi baar aaye: (6, 8) aaye, (8, 6) nahi, aur product khud se pair na bane
- `<>` SQL mein allowed nahi
- Product ids sorted chahiye
@answer 2
@explain `<>` har pair do baar deta (A, B aur B, A). `<` ek canonical order force karta hai. Jab ek side fix ho ("Airdopes ke saath kya bika"), tab `<>` sahi hai, kyunki wahan pair ek hi direction mein ginna hai.
:::

::: card
@q SQL interview problem ko approach kaise karte ho?
@a Paanch steps: (1) output ka grain aur columns pakdo (ek row kis cheez ki), (2) edge cases poochho: ties, NULL, zero wale groups, duplicates, kaunse statuses gine jaayenge, (3) steps mein todo aur CTEs mein likho, (4) 2–3 rows pe dimaag mein trace karo, khaas kar edge case, (5) performance ek line mein: index, join ka size. Pattern ka naam pehle bolo ("yeh top-N per group hai").
:::

::: card
@q "Only / all / none" type conditions SQL mein kaise likhte ho?
@a GROUP BY entity, phir HAVING mein violations gino: `HAVING SUM(CASE WHEN <condition sahi> THEN 0 ELSE 1 END) = 0`. Is form mein NULL bhi violation ginta hai. WHERE mein condition daalna "at least one" bana deta hai. Ek allowed value ho toh `MIN(col) = MAX(col) = value` shortcut, par MIN/MAX NULL ignore karte hain. NOT EXISTS (violation wali row exist na kare) bhi sahi hai.
:::

::: card
@q Median SQL mein kaise nikaaloge (MySQL / SQLite mein MEDIAN nahi hai)?
@a `ROW_NUMBER() OVER (PARTITION BY g ORDER BY x) AS rn` aur `COUNT(*) OVER (PARTITION BY g) AS cnt`, phir `WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)` aur `AVG(x)`. Integer division se odd pe ek row, even pe do beech wali rows. Postgres mein `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x)` (interpolated) ya `PERCENTILE_DISC` (actual value).
:::

::: card
@q Point-in-time ("as of date") lookup kaise karoge?
@a History table mein `WHERE effective_from <= X`, phir `ROW_NUMBER() OVER (PARTITION BY id ORDER BY effective_from DESC) = 1`. Filter ranking se pehle lagna chahiye, warna aaj ki value aayegi. Us date se pehle koi row nahi toh NULL (ya business default). SCD Type 2 tables mein `X >= valid_from AND X < valid_to` seedha ek row deta hai.
:::

::: card
@q Report mein zero wale groups (empty buckets, din jab kuch nahi hua) kaise dikhaoge?
@a GROUP BY sirf existing data ke groups deta hai, toh pehle saare groups ki list banao: VALUES (fixed bands), recursive CTE (numbers / dates), ya dimension table (saare departments). Phir `list LEFT JOIN data`, filters ON mein, aur `COUNT(data.col)` ya `COALESCE(SUM(...), 0)`. COUNT(*) khaali group ko 1 ginega.
:::

::: card
@q Funnel conversion SQL mein kaise nikaaloge?
@a Steps ki ordered list (VALUES with step_no), `LEFT JOIN events` aur har step ke `COUNT(DISTINCT user_id)`. Grouped result pe `LAG(users) OVER (ORDER BY step_no)` se pichle step ka ratio aur `FIRST_VALUE` se top ka. Strict funnel (order matter karta hai, time window) ke liye har user ke har step ka `MIN(event_time)` nikaal ke `t2 > t1` aur `t_last - t1 <= 7 days` jaisi conditions.
:::

::: card
@q Rolling 7-day distinct users (WAU) kaise nikaaloge? Window function kyun nahi chalta?
@a `COUNT(DISTINCT x) OVER (...)` SQLite, MySQL aur Postgres mein allowed nahi, aur DAU ka sum ek user ko kai baar ginta hai. Calendar CTE ke har din ko `activity_date BETWEEN day - 6 AND day` wale rows se join karo aur `COUNT(DISTINCT user_id)`. Join data ko ~7x karta hai, toh pehle (user, day) distinct karo; bahut bade scale pe HyperLogLog sketches.
:::

::: card
@q Do intervals overlap karte hain, yeh kaise check karoge?
@a `a.start <= b.end AND b.start <= a.end`. Ulta socho: overlap nahi tab jab ek doosre ke khatam hone ke baad shuru ho. Self-join mein `a.id < b.id` (pair ek baar, khud se nahi). NULL end (abhi chal raha) ko `COALESCE(end, '9999-12-31')`. Overlap ka hissa `GREATEST(starts)` se `LEAST(ends)`. Boundaries clarify karo: half-open `[start, end)` mein `<` likho.
:::

::: card
@q "Max with ties" (sabse zyada wala, tie ho toh sab) kaise?
@a `WHERE metric = (SELECT MAX(metric) FROM ...)` (CTE mein metric ek baar compute karke), ya `RANK() OVER (ORDER BY metric DESC) = 1`. `ORDER BY metric DESC LIMIT 1` ties kaat deta hai aur tie mein kaunsi row aayegi iski guarantee nahi.
:::

::: card
@q "Frequently bought together" / pairs kaise nikaaloge?
@a Line items ka self-join same order pe: `JOIN items b ON b.order_id = a.order_id AND a.product_id < b.product_id`, phir `GROUP BY a.product_id, b.product_id` aur COUNT. `<` se har pair ek baar. Ek product fix ho ("X ke saath kya bika") toh `a.product_id = X AND b.product_id <> X`. Cost: k items wale order se ~k² pairs, bade carts pe mehenga.
:::

::: card
@q Running total ke threshold wala sawaal ("jab tak total limit ke andar") kaise?
@a CTE mein `SUM(x) OVER (ORDER BY seq, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running`, bahar `WHERE running <= limit`. "Aakhri jo fit hua" chahiye toh `ORDER BY running DESC LIMIT 1`. ORDER BY unique rakho (tie-breaker) aur ROWS frame likho. NULL values running SUM mein ignore hoti hain, toh unhe pehle WHERE se hatao agar woh eligible hi nahi.
:::

::: card
@q Text columns ke sorting traps kaunse hain?
@a Season / month names ('2024-Fall' < '2024-Spring', 'Feb' < 'Jan'), numbers as text ('10' < '9'), non-ISO dates ('1/2/2025'). Fix: CASE ya CAST se numeric sort key banao (year × 10 + season number), month number column rakho, dates ISO `YYYY-MM-DD` mein store karo. "Pehla / aakhri" wale har sawaal mein ORDER BY ka column check karo.
:::

::: card
@q Duplicates ke teen sawaal kaunse hain aur unke tareeke?
@a (1) Kaunsi values duplicate: `GROUP BY col HAVING COUNT(*) > 1`. (2) Duplicate wali poori rows: `WHERE col IN (upar wali query)` ya `COUNT(*) OVER (PARTITION BY col) > 1`. (3) Ek rakh ke baaki delete: `ROW_NUMBER() OVER (PARTITION BY col ORDER BY id) > 1` wali ids delete (MySQL mein extra derived table). Naam ek row mein chahiye toh ordered string aggregation: `group_concat(x, ', ' ORDER BY x)` / `STRING_AGG`.
:::
