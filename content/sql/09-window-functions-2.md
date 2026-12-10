# Window Functions II: LAG/LEAD, running totals, frames

[Chapter 8](#/topic/sql-08) mein window functions ka pehla roop dekha: `OVER (PARTITION BY ...)` se har row ke saath uske group ki value (total, average, rank). Wahan window ek **fixed group** thi. Is chapter mein window **row ke saath chalti hai**: pichli row, agli row, "shuru se ab tak", "pichle 7 din". Time-series wale saare interview sawaal isi pe hain: day-over-day change, month-over-month growth, running total, wallet balance, moving average, login streak, sessions.

Teen hathiyaar hain:

1. **Offset functions**: `LAG` / `LEAD` (pichli / agli row ki value), aur `FIRST_VALUE` / `LAST_VALUE` / `NTH_VALUE`.
2. **Running aggregates**: `SUM / COUNT / AVG ... OVER (ORDER BY ...)`.
3. **Frame clause**: `ROWS / RANGE / GROUPS BETWEEN ... AND ...`, jo batata hai ki window mein exactly kaunsi rows hain.

::: note
Playground **SQLite** hai. `LAG`, `LEAD`, `FIRST_VALUE`, `LAST_VALUE`, `NTH_VALUE`, aur `ROWS` / `RANGE` / `GROUPS` frames, sab chalte hain. Do jagah dhyan: dates yahan **text** hain (`'2025-01-05'`), toh date difference `julianday()` se nikalta hai, aur `RANGE` ka "2 din pehle tak" wala offset sirf **number** pe kaam karta hai (neeche detail). Ranking functions aur `PARTITION BY` [chapter 8](#/topic/sql-08) mein ho chuke hain; yahan seedha use karenge.
:::

## LAG aur LEAD: pichli aur agli row

`activity` database ki `daily_sales` mein do stores ki daily sale hai. Koramangala ka har din, pichle din ke saath:

```sql
SELECT sale_date,
       amount,
       LAG(amount) OVER (ORDER BY sale_date)          AS prev_amount,
       amount - LAG(amount) OVER (ORDER BY sale_date) AS change
FROM daily_sales
WHERE store = 'Koramangala'
ORDER BY sale_date;
```

| sale_date | amount | prev_amount | change |
|---|---|---|---|
| 2025-01-01 | 42000 | NULL | NULL |
| 2025-01-02 | 38500 | 42000 | -3500 |
| 2025-01-03 | 40100 | 38500 | 1600 |
| 2025-01-04 | 55200 | 40100 | 15100 |
| 2025-01-05 | 61000 | 55200 | 5800 |

(pehli 5 rows.) `LAG(amount)` = "`ORDER BY` ke hisaab se **ek row pehle** wali amount". Pehli row ke pehle kuch nahi, toh NULL, aur NULL se kuch bhi minus karo toh NULL. `LEAD` bilkul ulta: ek row **baad** wali value. Chapter 7 mein yahi kaam CTE ke self-join se kiya tha (`prev.sale_date = date(cur.sale_date, '-1 day')`); LAG ek line mein karta hai aur table ko ek hi baar padhta hai.

Poora signature: `LAG(expr, offset, default)`.

```sql
SELECT sale_date, amount,
       LAG(amount, 1, 0) OVER w AS prev_or_zero,   -- default instead of NULL
       LAG(amount, 7)    OVER w AS week_ago,       -- 7 rows back
       LEAD(amount)      OVER w AS next_amount
FROM daily_sales
WHERE store = 'Koramangala'
WINDOW w AS (ORDER BY sale_date)
ORDER BY sale_date;
```

| sale_date | amount | prev_or_zero | week_ago | next_amount |
|---|---|---|---|---|
| 2025-01-01 | 42000 | 0 | NULL | 38500 |
| 2025-01-02 | 38500 | 42000 | NULL | 40100 |
| … | | | | |
| 2025-01-08 | 39900 | 36800 | 42000 | 41500 |
| 2025-01-14 | 38000 | 37200 | 36800 | NULL |

- `offset` default 1 hai. `LAG(amount, 7)` = 7 rows pehle; har din ki row hai toh yeh "pichle hafte ka same din" hai.
- Teesra argument NULL ki jagah aata hai, **sirf tab jab woh row exist hi na kare** (partition ke bahar). Row hai aur uski value NULL hai, toh NULL hi milega.
- `WINDOW w AS (...)` chapter 8 wala named window hai; teen baar same `OVER` likhne se bachata hai.

### PARTITION BY bhoole toh stores mix

Dono stores ek saath, lekin `PARTITION BY` ke bina:

```sql
SELECT store, sale_date, amount,
       LAG(amount) OVER (ORDER BY sale_date, store) AS prev_amount
FROM daily_sales
ORDER BY sale_date, store;
```

| store | sale_date | amount | prev_amount |
|---|---|---|---|
| Indiranagar | 2025-01-01 | 51000 | NULL |
| Koramangala | 2025-01-01 | 42000 | 51000 |
| Indiranagar | 2025-01-02 | 47000 | 42000 |
| Koramangala | 2025-01-02 | 38500 | 47000 |

Koramangala ka "pichla din" Indiranagar ka aaj ban gaya. Fix: `LAG(amount) OVER (PARTITION BY store ORDER BY sale_date)`. Rule yaad rakho: **"per user / per store / per employee" wala koi bhi LAG, LEAD ya running total = PARTITION BY.** Har partition ki pehli row pe LAG NULL deta hai, doosre partition mein nahi jhaankta.

### LAG pichli row deta hai, pichla din nahi

Indiranagar ke saath `PARTITION BY` sahi lagaya:

| sale_date | amount | prev_amount | prev_date |
|---|---|---|---|
| 2025-01-03 | 47000 | 47000 | 2025-01-02 |
| 2025-01-05 | 72000 | 47000 | 2025-01-03 |
| 2025-01-06 | 43000 | 72000 | 2025-01-05 |
| 2025-01-11 | 69000 | 46000 | 2025-01-08 |

4 January ki row hai hi nahi, toh 5 January ka "pichla" 3 January ban gaya. Agar sawaal "kal se kitna badha" hai, toh yeh galat answer hai. Do fixes:

1. LAG ke saath **pichli date bhi lo** aur check karo: `CASE WHEN LAG(sale_date) OVER (...) = date(sale_date, '-1 day') THEN ... END`. LeetCode ka *Rising Temperature* exactly isi trap pe bana hai.
2. Pehle [chapter 7](#/topic/sql-07) wala **calendar CTE** banao aur LEFT JOIN karo, taaki har din ki row ho; phir LAG.

::: warn
**WHERE pehle chalta hai, window baad mein.** `... WHERE store = 'Koramangala' AND sale_date >= '2025-01-03'` ke saath `LAG(amount, 1, 0)` lagao toh 3 January ka prev **0** aata hai, 40100 nahi, kyunki 2 January ki row WHERE ne pehle hi hata di. Window function sirf wahi rows dekhta hai jo WHERE ke baad bachi. Pichla data chahiye toh WHERE mein range thodi badi rakho, ya LAG ek CTE mein lagao aur date filter bahar wali query mein. Isi wajah se window ka result WHERE mein bhi use nahi hota (`WHERE LAG(...) > 0` SQLite mein "misuse of window function" error hai); CTE mein wrap karo, jaise chapter 8 mein dekha.
:::

## Period-over-period growth

Growth % ka formula: `100.0 * (current - previous) / previous`. Koramangala, day-over-day:

```sql
SELECT sale_date, amount,
       ROUND(100.0 * (amount - LAG(amount) OVER (ORDER BY sale_date))
             / LAG(amount) OVER (ORDER BY sale_date), 1) AS growth_pct
FROM daily_sales
WHERE store = 'Koramangala'
ORDER BY sale_date;
```

| sale_date | amount | growth_pct |
|---|---|---|
| 2025-01-01 | 42000 | NULL |
| 2025-01-02 | 38500 | -8.3 |
| 2025-01-03 | 40100 | 4.2 |
| 2025-01-04 | 55200 | 37.7 |

Teen cheezein jo har growth query mein dhyan rakhni hain:

- **`100.0`**, `100` nahi: integer division se bacho (MySQL bacha leta hai, SQLite aur Postgres nahi).
- **Previous zero ho sakta hai** toh `NULLIF(prev, 0)` se divide karo, warna Postgres mein division-by-zero error.
- **Month-over-month = pehle GROUP BY, phir LAG.** Window function GROUP BY ke **baad** chalta hai, toh ek hi query mein `LAG(SUM(x)) OVER (ORDER BY month)` bhi likh sakte ho, lekin CTE mein monthly totals nikaal ke phir LAG lagana padhne mein kaafi saaf hai.

Monthly wale mein wahi "pichli row ≠ pichla period" trap hai. `shop` ki delivered revenue pe LAG lagao: July 2024 mein ek bhi delivered order nahi, toh August 2024 ka `prev_month` June 2024 aata hai, aur growth -90.8% dikhti hai. Chapter 7 ke exercise 5 (calendar month se self-join) mein August aaya hi nahi tha. Dono answer "sahi" hain, sawaal alag hain: "pichle active month se" vs "pichle calendar month se". Interview mein yeh farak khud bolo.

## Do events ke beech ka time

"Har customer ka pichla order kitne din pehle tha?" = LAG + PARTITION BY customer + date difference.

```sql
SELECT customer_id, order_id, order_date,
       LAG(order_date) OVER (PARTITION BY customer_id ORDER BY order_date, order_id) AS prev_date,
       CAST(julianday(order_date)
            - julianday(LAG(order_date) OVER (PARTITION BY customer_id
                                              ORDER BY order_date, order_id)) AS INTEGER) AS days_gap
FROM orders
WHERE customer_id IN (1, 2)
ORDER BY customer_id, order_date;
```

| customer_id | order_id | order_date | prev_date | days_gap |
|---|---|---|---|---|
| 1 | 1 | 2024-01-15 | NULL | NULL |
| 1 | 3 | 2024-02-02 | 2024-01-15 | 18 |
| 1 | 10 | 2024-05-28 | 2024-02-02 | 116 |
| 1 | 18 | 2024-10-28 | 2024-05-28 | 153 |
| 1 | 25 | 2025-02-10 | 2024-10-28 | 105 |
| 2 | 2 | 2024-01-20 | NULL | NULL |
| 2 | 7 | 2024-04-01 | 2024-01-20 | 72 |

`order_id` OVER ke ORDER BY mein **tie-breaker** hai: ek customer ke do orders same din hon toh "pehla kaun" order_id decide karega, warna DB apni marzi se chunega aur har run alag answer aa sakta hai. Is chapter ke har window mein yeh aadat rakho: OVER ka ORDER BY **unique** ho.

Upar se `AVG(days_gap)` per customer lo toh "average purchase gap" milta hai, jo churn prediction ka classic feature hai. MySQL mein `DATEDIFF(order_date, prev_date)`, Postgres mein date minus date seedha integer deta hai.

## FIRST_VALUE, LAST_VALUE, NTH_VALUE

"Har row ke saath partition ki pehli / aakhri / N-th value." Koramangala ke har din ke saath opening day ki sale:

```sql
SELECT sale_date, amount,
       FIRST_VALUE(amount) OVER (ORDER BY sale_date) AS first_day,
       LAST_VALUE(amount)  OVER (ORDER BY sale_date) AS last_day_wrong,
       LAST_VALUE(amount)  OVER (ORDER BY sale_date
                                 ROWS BETWEEN UNBOUNDED PRECEDING
                                          AND UNBOUNDED FOLLOWING) AS last_day,
       NTH_VALUE(amount, 2) OVER (ORDER BY sale_date) AS second_day
FROM daily_sales
WHERE store = 'Koramangala'
ORDER BY sale_date;
```

| sale_date | amount | first_day | last_day_wrong | last_day | second_day |
|---|---|---|---|---|---|
| 2025-01-01 | 42000 | 42000 | 42000 | 38000 | NULL |
| 2025-01-02 | 38500 | 42000 | 38500 | 38000 | 38500 |
| 2025-01-03 | 40100 | 42000 | 40100 | 38000 | 38500 |
| 2025-01-04 | 55200 | 42000 | 55200 | 38000 | 38500 |

`last_day_wrong` har row pe **apni hi amount** de raha hai. Yeh is chapter ka sabse famous trap hai, aur iska reason agla section hai: `ORDER BY` likhte hi default frame "partition ki shuruaat se **current row tak**" ban jaata hai. Us frame ki aakhri row current row khud hai. `FIRST_VALUE` ko farak nahi padta (shuruaat sab frames mein same), `LAST_VALUE` aur `NTH_VALUE` ko padta hai: 1 January pe `NTH_VALUE(amount, 2)` NULL hai kyunki us frame mein abhi doosri row aayi hi nahi.

Fix do tarah se:

1. Frame poora partition karo: `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.
2. Ya order ulta karke `FIRST_VALUE`: `FIRST_VALUE(amount) OVER (ORDER BY sale_date DESC)`. Kam typing, koi frame yaad nahi rakhna.

"Har group ki ek row" chahiye (jaise har employee ki starting aur current salary) toh window values har row pe repeat hoti hain; `SELECT DISTINCT` ya `ROW_NUMBER() = 1` wala filter (chapter 8) lagao.

## Running totals

`SUM(...) OVER (ORDER BY ...)` = shuru se ab tak ka total. Group nahi banta, har row bachi rehti hai:

```sql
SELECT sale_date, amount,
       SUM(amount)        OVER (ORDER BY sale_date) AS running_total,
       COUNT(*)           OVER (ORDER BY sale_date) AS days_so_far,
       ROUND(AVG(amount)  OVER (ORDER BY sale_date)) AS running_avg
FROM daily_sales
WHERE store = 'Koramangala'
ORDER BY sale_date;
```

| sale_date | amount | running_total | days_so_far | running_avg |
|---|---|---|---|---|
| 2025-01-01 | 42000 | 42000 | 1 | 42000.0 |
| 2025-01-02 | 38500 | 80500 | 2 | 40250.0 |
| 2025-01-03 | 40100 | 120600 | 3 | 40200.0 |
| 2025-01-04 | 55200 | 175800 | 4 | 43950.0 |
| 2025-01-05 | 61000 | 236800 | 5 | 47360.0 |

Chapter 8 se farak ek line ka hai: **OVER mein ORDER BY nahi** toh `SUM` poore partition ka total deta hai (har row pe same number). **ORDER BY hai** toh running total. `PARTITION BY` jodo toh har partition ka total alag se shuru hota hai: "har store ka month-to-date", "har user ka wallet balance".

Java mein socho:

```java nocheck
long running = 0;
for (Sale s : salesSortedByDate) {      // ORDER BY sale_date
    running += s.amount();              // SUM(amount) OVER (ORDER BY sale_date)
    out.add(new Row(s, running));       // every row survives, unlike GROUP BY
}
```

Balance jaise sawaal mein debit ko minus karna hai: `SUM(CASE WHEN txn_type = 'credit' THEN amount ELSE -amount END) OVER (PARTITION BY user_id ORDER BY txn_date, txn_id)`. Exercise 10 yahi hai.

## Default frame aur ties ka trap

Ab woh rule jo `last_day_wrong` ke peeche tha. Jab OVER mein ORDER BY ho aur frame na likho, toh SQL standard ka default hai:

```sql
RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
```

`RANGE` ka matlab: "current row tak" mein current row ke **peers** bhi shaamil hain, yaani woh saari rows jinki ORDER BY value same hai. Dono stores ka combined running total, sirf `sale_date` se ordered:

```sql
SELECT sale_date, store, amount,
       SUM(amount) OVER (ORDER BY sale_date) AS range_total,
       SUM(amount) OVER (ORDER BY sale_date, store
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS rows_total
FROM daily_sales
ORDER BY sale_date, store;
```

| sale_date | store | amount | range_total | rows_total |
|---|---|---|---|---|
| 2025-01-01 | Indiranagar | 51000 | 93000 | 51000 |
| 2025-01-01 | Koramangala | 42000 | 93000 | 93000 |
| 2025-01-02 | Indiranagar | 47000 | 178500 | 140000 |
| 2025-01-02 | Koramangala | 38500 | 178500 | 178500 |

`range_total` mein 1 January ki dono rows 93000 dikha rahi hain: Indiranagar ki row ne Koramangala ki 42000 bhi jod li, kyunki dono ki `sale_date` same hai (peers). `rows_total` row-by-row chalta hai.

Kaunsa sahi? Sawaal pe depend karta hai:

- "Us **din** ke end tak total kitna tha?" → RANGE wala sahi hai; same din ki saari rows ek saath judni chahiye.
- "Har **transaction** ke baad balance" → ROWS + unique ORDER BY (`txn_date, txn_id`). Warna same din ke do transactions dono ek hi (final) balance dikhayenge.

::: tip
Do aadatein jo is trap ko khatam kar deti hain: (1) OVER ka ORDER BY unique rakho (tie-breaker id), (2) running total mein frame **khud likho**: `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. Bonus: bade data pe ROWS frame RANGE se tez bhi ho sakta hai, kyunki engine ko peers dhoondhne nahi padte.
:::

## Frame clause: ROWS vs RANGE vs GROUPS

Poora syntax:

```sql
func(...) OVER (
  PARTITION BY ...
  ORDER BY ...
  { ROWS | RANGE | GROUPS } BETWEEN <start> AND <end>
)
-- start / end: UNBOUNDED PRECEDING | n PRECEDING | CURRENT ROW | n FOLLOWING | UNBOUNDED FOLLOWING
```

Teeno units ka farak ek chhote example pe (`VALUES` se banayi table, `x` mein 2 do baar hai):

```sql
WITH t(id, x, v) AS (
  VALUES ('a', 1, 10), ('b', 2, 20), ('c', 2, 30), ('d', 3, 40), ('e', 5, 50)
)
SELECT id, x, v,
       SUM(v) OVER (ORDER BY x, id ROWS   BETWEEN 1 PRECEDING AND CURRENT ROW) AS rows_1,
       SUM(v) OVER (ORDER BY x     RANGE  BETWEEN 1 PRECEDING AND CURRENT ROW) AS range_1,
       SUM(v) OVER (ORDER BY x     GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW) AS groups_1
FROM t
ORDER BY x, id;
```

| id | x | v | rows_1 | range_1 | groups_1 |
|---|---|---|---|---|---|
| a | 1 | 10 | 10 | 10 | 10 |
| b | 2 | 20 | 30 | 60 | 60 |
| c | 2 | 30 | 50 | 60 | 60 |
| d | 3 | 40 | 70 | 90 | 90 |
| e | 5 | 50 | 90 | 50 | 90 |

| Unit | "1 PRECEDING" ka matlab | Row `e` (x = 5) pe |
|---|---|---|
| `ROWS` | physically ek row pehle | `d` + `e` = 90 |
| `RANGE` | **value** mein 1 kam tak, yaani x 4 se 5 | sirf `e` = 50 (x = 4 wali koi row nahi) |
| `GROUPS` | ek **peer group** pehle (x ki pichli distinct value) | x = 3 group + x = 5 group = 90 |

Row `b` pe `ROWS` 30 deta hai (a + b) jabki `RANGE` aur `GROUPS` 60 (a + b + c), kyunki `c` uska peer hai. `ROWS` sabse zyada use hota hai, `RANGE` time windows ke liye ("pichle 7 din"), `GROUPS` rarely.

`EXCLUDE` frame mein se kuch rows hata deta hai: `EXCLUDE CURRENT ROW`, `EXCLUDE GROUP` (current row + peers), `EXCLUDE TIES` (sirf peers), `EXCLUDE NO OTHERS` (default). Jaise "aas paas ke 6 dino ka average, aaj ko chhod ke": `AVG(amount) OVER (ORDER BY sale_date ROWS BETWEEN 3 PRECEDING AND 3 FOLLOWING EXCLUDE CURRENT ROW)`. SQLite aur Postgres mein hai, MySQL 8 mein nahi.

## Moving averages

"Pichle 3 din ka average" = frame `ROWS BETWEEN 2 PRECEDING AND CURRENT ROW` (2 pichli + aaj = 3 rows):

```sql
SELECT sale_date, amount,
       ROUND(AVG(amount) OVER (ORDER BY sale_date
                               ROWS BETWEEN 2 PRECEDING AND CURRENT ROW)) AS moving_avg_3,
       COUNT(*)          OVER (ORDER BY sale_date
                               ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) AS days_in_window
FROM daily_sales
WHERE store = 'Koramangala'
ORDER BY sale_date;
```

| sale_date | amount | moving_avg_3 | days_in_window |
|---|---|---|---|
| 2025-01-01 | 42000 | 42000.0 | 1 |
| 2025-01-02 | 38500 | 40250.0 | 2 |
| 2025-01-03 | 40100 | 40200.0 | 3 |
| 2025-01-04 | 55200 | 44600.0 | 3 |
| 2025-01-05 | 61000 | 52100.0 | 3 |

Pehle do din ka "3-day average" asal mein 1 aur 2 din ka hai (**partial window**). Report mein yeh misleading hai, aur LeetCode ka *Restaurant Growth* explicitly bolta hai ki pehle 6 din output mein nahi aane chahiye. Fix: same frame pe `COUNT(*)` nikaalo, query ko CTE mein lapeto, aur bahar `WHERE days_in_window = 3`. Exercise 11 yahi hai (7 din ke saath).

### Missing dates: ROWS din nahi ginta

Koramangala ke saare 14 din hain, toh "3 rows" = "3 din". Indiranagar mein 4, 9 aur 10 January missing hain. Wahan `ROWS BETWEEN 2 PRECEDING` 5 January pe 2, 3 aur 5 January utha lega: 4 calendar din ka data, "3 din" ke naam pe. 11 January pe 7, 8 aur 11 January: 5 din ka span!

Do sahi raaste:

1. **Calendar CTE** ([chapter 7](#/topic/sql-07)): pehle har din ki row banao (missing din pe 0 ya NULL), phir `ROWS` frame. Ab har row sach mein ek din hai.
2. **`RANGE` ek number pe**: `ORDER BY julianday(sale_date) RANGE BETWEEN 2 PRECEDING AND CURRENT ROW`. `julianday()` date ko din-number bana deta hai, toh "2 PRECEDING" ka matlab ho jaata hai "2 din pehle tak", chahe beech mein rows ho ya na hon. Exercise 12 isi pe hai.

::: warn
SQLite mein `RANGE` ka number offset sirf tab sahi chalta hai jab ORDER BY mein **ek hi numeric expression** ho. `ORDER BY sale_date RANGE BETWEEN 2 PRECEDING AND CURRENT ROW` (text date) pe SQLite error nahi deta: har row ka frame sirf uske peers ban jaate hain aur "moving sum" chupchaap har din ki apni amount ban jaata hai. Postgres aur MySQL mein date column pe seedha interval likhte hain: Postgres `RANGE BETWEEN INTERVAL '2 days' PRECEDING AND CURRENT ROW`, MySQL `RANGE BETWEEN INTERVAL 2 DAY PRECEDING AND CURRENT ROW`.
:::

## Gaps and islands: consecutive days

"Kis user ne lagaatar sabse zyada din login kiya?" Classic **gaps and islands** problem: lagaatar dino ke group "islands" hain, beech ke missing din "gaps". Trick ek line ki hai:

> Lagaatar dates mein date bhi 1 se badhti hai aur `ROW_NUMBER()` bhi 1 se. Toh **date minus row number** poore island mein same rehta hai, aur gap aate hi badal jaata hai.

Aman (`user_id = 1`) ke login dates:

```sql
WITH days AS (
  SELECT DISTINCT user_id, DATE(login_time) AS day   -- one row per user per day
  FROM logins
  WHERE user_id = 1
)
SELECT day,
       ROW_NUMBER() OVER (ORDER BY day) AS rn,
       DATE(day, '-' || ROW_NUMBER() OVER (ORDER BY day) || ' days') AS grp
FROM days
ORDER BY day;
```

| day | rn | grp |
|---|---|---|
| 2025-01-01 | 1 | 2024-12-31 |
| 2025-01-02 | 2 | 2024-12-31 |
| 2025-01-03 | 3 | 2024-12-31 |
| 2025-01-04 | 4 | 2024-12-31 |
| 2025-01-06 | 5 | 2025-01-01 |
| 2025-01-07 | 6 | 2025-01-01 |
| 2025-01-10 | 7 | 2025-01-03 |
| 2025-01-11 | 8 | 2025-01-03 |
| 2025-01-12 | 9 | 2025-01-03 |
| 2025-01-13 | 10 | 2025-01-03 |
| 2025-01-14 | 11 | 2025-01-03 |

`grp` ki teen values = teen islands. `grp` ki date ka koi matlab nahi, woh bas ek label hai. Ab `GROUP BY grp` karke `MIN(day)`, `MAX(day)`, `COUNT(*)`:

| streak_start | streak_end | streak_days |
|---|---|---|
| 2025-01-01 | 2025-01-04 | 4 |
| 2025-01-06 | 2025-01-07 | 2 |
| 2025-01-10 | 2025-01-14 | 5 |

::: warn
`DISTINCT` bhoole toh poora logic toot jaata hai. Aman ne 3 January ko do baar login kiya; duplicate row ki wajah se `ROW_NUMBER` ek aage nikal jaata hai aur islands galat bante hain: bina DISTINCT ke yahi query "1–7 January, 5 din" aur "3–4 January, 2 din" jaisa bekaar output deti hai. Islands se pehle hamesha **ek entity, ek din, ek row** banao.
:::

Doosra tareeka bhi yaad rakho, kyunki wahi sessions mein kaam aata hai: `LAG(day)` se pichla din lo, `CASE WHEN day = DATE(prev_day, '+1 day') THEN 0 ELSE 1 END` se "naya island shuru" flag banao, aur us flag ka running `SUM` island number hai. Numbers ke sequence (jaise LeetCode *Consecutive Numbers*: ek hi value lagaatar 3 baar) mein `id - ROW_NUMBER() OVER (PARTITION BY num ORDER BY id)` wahi trick hai, ya seedha `LAG(num, 1)` aur `LAG(num, 2)` compare karo.

## Sessionization: gap se naya session

Product analytics ka favourite: "Ek user ke events ko sessions mein todo; **30 minute se zyada ka gap** = naya session." Teen steps:

1. `LAG(event_time)` se pichle event ka time.
2. Flag: pehla event, ya gap > 30 minute → `new_session = 1`, warna 0.
3. Flag ka running `SUM` = session number.

```sql
WITH gaps AS (
  SELECT user_id, event_id, event_time,
         LAG(event_time) OVER (PARTITION BY user_id ORDER BY event_time, event_id) AS prev_time
  FROM events
),
flagged AS (
  SELECT *,
         CASE WHEN prev_time IS NULL
                OR (julianday(event_time) - julianday(prev_time)) * 24 * 60 > 30
              THEN 1 ELSE 0 END AS new_session
  FROM gaps
)
SELECT event_id, event_time, new_session,
       SUM(new_session) OVER (PARTITION BY user_id ORDER BY event_time, event_id
                              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS session_no
FROM flagged
WHERE user_id = 3
ORDER BY event_time;
```

| event_id | event_time | new_session | session_no |
|---|---|---|---|
| 7 | 2025-01-02 12:11:00 | 1 | 1 |
| 8 | 2025-01-04 13:02:00 | 1 | 2 |
| 9 | 2025-01-04 13:05:00 | 0 | 2 |
| 10 | 2025-01-04 13:09:00 | 0 | 2 |

`julianday` ka difference din mein aata hai, `* 24 * 60` se minute. Chen ke 4 events, 2 sessions. Yeh "flag + running SUM" pattern bahut jagah lagta hai: islands, sessions, "status badla toh naya group", ya "har NULL ko pichli non-NULL value se bharo" (forward fill: non-NULL rows ka running `COUNT(col)` group number deta hai, phir har group ka `MAX(col)`). Session ki ek row chahiye toh `GROUP BY user_id, session_no` (exercise 14).

## Interview angle

**1. Previous row se compare.** Day-over-day, MoM growth, "salary raise kitne percent", "pichle order se kitne din". LAG + PARTITION BY + unique ORDER BY. Khud bolo: "previous **row** chahiye ya previous **calendar** period? Gaps ho sakte hain toh date check ya calendar CTE."

**2. Running totals aur balances.** Frame `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` khud likho aur RANGE ke peers wala trap naam se bolo. LeetCode *Last Person to Fit in the Bus*: weight ka running total, phir limit ke andar aakhri insaan.

**3. Moving averages.** `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW`, partial windows ka filter, aur missing dates ka sawaal. *Restaurant Growth* teeno cheezein test karta hai (pehle din-wise SUM, phir 7-day window, phir pehle 6 din hatao).

**4. Streaks aur sessions.** Date minus ROW_NUMBER, ya LAG flag + running SUM. "Longest streak", "3 lagaatar din active users", "average session length".

::: interview
"LAST_VALUE galat kyun aa raha hai?" ka 20-second answer: "ORDER BY ke saath default frame `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` hota hai, toh frame current row pe khatam hota hai aur LAST_VALUE current row hi lautata hai. Frame ko `UNBOUNDED FOLLOWING` tak badhao, ya DESC order mein FIRST_VALUE lo." Follow-up mein yahi default frame running total mein ties ko ek saath jodta hai; isliye main ROWS frame aur unique ORDER BY likhta hoon.
:::

[LeetCode SQL 50](#/topic/sql-lc50) mein is chapter ke seedhe sawaal: *Consecutive Numbers*, *Last Person to Fit in the Bus*, *Restaurant Growth*, aur *Rising Temperature* (LAG wala tareeka, date check ke saath). *Game Play Analysis IV* (first login ke agle din wapas aaye?) aur *Exchange Seats* bhi LEAD / LAG se saaf likhe jaate hain.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
| Cheez | SQLite (playground) | MySQL 8 | PostgreSQL |
|---|---|---|---|
| `LAG` / `LEAD` (offset, default) | ✓ | ✓ | ✓ |
| `FIRST_VALUE` / `LAST_VALUE` / `NTH_VALUE` | ✓ | ✓ | ✓ |
| `ROWS` aur `RANGE` frames | ✓ | ✓ | ✓ |
| `GROUPS` frame | ✓ | ✗ | ✓ (11+) |
| `EXCLUDE` clause | ✓ | ✗ | ✓ (11+) |
| `RANGE` with offset | sirf numeric, ek ORDER BY expression | numeric aur `INTERVAL n DAY` | numeric aur `INTERVAL '2 days'` (11+) |
| Default frame (ORDER BY ke saath) | `RANGE UNBOUNDED PRECEDING` to `CURRENT ROW` | same | same |
| `IGNORE NULLS` | ✗ | ✗ (parse hota hai, support nahi) | purane versions mein ✗; version check karo |
| Date difference (days) | `julianday(a) - julianday(b)` | `DATEDIFF(a, b)` | `a - b` (date type) |
| Named `WINDOW w AS (...)` | ✓ | ✓ | ✓ |

MySQL 5.7 mein window functions hain hi nahi; wahan yahi kaam self-join ya user variables se hota tha. Oracle, SQL Server, Snowflake, BigQuery jaise DBs `IGNORE NULLS` (forward fill ke liye) dete hain; jahan nahi hai wahan "running COUNT se group, phir MAX" wali trick.
:::

## Quick recap

- `LAG(x, n, default)` / `LEAD(...)` = n rows pehle / baad ki value. Default sirf tab lagta hai jab row exist na kare. "Per entity" ho toh `PARTITION BY`, aur OVER ka ORDER BY unique rakho.
- LAG pichli **row** deta hai, pichla **din** nahi. Gaps ho sakte hain toh date check ya calendar CTE.
- WHERE window se pehle chalta hai; filter ki wajah se pichli row gayab ho sakti hai. Window result pe filter = CTE / subquery.
- Growth % = `100.0 * (cur - prev) / NULLIF(prev, 0)`. Monthly = pehle GROUP BY (CTE), phir LAG.
- ORDER BY ke saath default frame `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`: running total mein ties (peers) ek saath judte hain, aur `LAST_VALUE` current row deta hai. Fix: `ROWS` frame khud likho, ya `UNBOUNDED FOLLOWING`.
- `ROWS` = physical rows, `RANGE` = ORDER BY ki value, `GROUPS` = peer groups. `EXCLUDE` se frame mein se rows hatao.
- Moving average: `ROWS BETWEEN n-1 PRECEDING AND CURRENT ROW`; partial windows `COUNT(*)` se filter; missing dates ke liye calendar CTE ya numeric `RANGE`.
- Islands: distinct dates, `date - ROW_NUMBER()` = group key. Sessions: LAG gap → flag → running SUM.

Ab 14 exercises: 1–7 LAG / LEAD aur value functions, 8–14 running totals, frames, islands aur sessions. Har window likhne se pehle teen sawaal: "partition kya hai, order kya hai (unique?), aur frame mein exactly kaunsi rows chahiye?"

::: sql sql-09-01
@schema activity
@prompt
Indiranagar store ka manager har din ki sale ko pichli entry se compare karna chahta hai.

`daily_sales` mein sirf Indiranagar ki rows, aur har row ke saath:

- `prev_amount` = isi store ki pichli row (date order mein) ki `amount`. Pehli row pe NULL.
- `change` = `amount - prev_amount`.

Columns, isi order mein: `sale_date`, `amount`, `prev_amount`, `change`.

Sort: `sale_date` ascending.

Check: 2025-01-05 ka `prev_amount` 47000 hai (3 January wala), kyunki 4 January ki row hai hi nahi.
@hint
`LAG(amount) OVER (ORDER BY sale_date)`. Sirf ek store hai (WHERE mein), toh PARTITION BY ki zaroorat nahi. `change` ke liye wahi LAG dobara likho: `amount - LAG(amount) OVER (...)`.
@solution
SELECT sale_date,
       amount,
       LAG(amount) OVER (ORDER BY sale_date)          AS prev_amount,
       amount - LAG(amount) OVER (ORDER BY sale_date) AS change
FROM daily_sales
WHERE store = 'Indiranagar'
ORDER BY sale_date;
:::

::: sql sql-09-02
@schema shop
@prompt
`shop` database. Retention team ko **har order** ke saath yeh chahiye ki usi customer ka pichla order kab tha, aur beech mein kitne din gaye. Saare orders lo, status chahe kuch bhi ho.

- `prev_order_date` = usi customer ka pichla order (date order mein; same date ho toh chhota `order_id` pehle). Customer ka pehla order ho toh NULL.
- `days_since_prev` = `order_date` aur `prev_order_date` ke beech poore din (integer). Pehle order pe NULL.

Columns, isi order mein: `order_id`, `customer_id`, `order_date`, `prev_order_date`, `days_since_prev`.

Sort: `customer_id` ascending, phir `order_date` ascending, phir `order_id` ascending.

Check: Aarav (customer 1) ka doosra order (order 3) pehle order ke 18 din baad tha.
@hint
`LAG(order_date) OVER (PARTITION BY customer_id ORDER BY order_date, order_id)`. Din ke liye `julianday(order_date) - julianday(<wahi LAG>)`, aur `CAST(... AS INTEGER)`.
@solution
SELECT order_id,
       customer_id,
       order_date,
       LAG(order_date) OVER (PARTITION BY customer_id ORDER BY order_date, order_id) AS prev_order_date,
       CAST(julianday(order_date)
            - julianday(LAG(order_date) OVER (PARTITION BY customer_id
                                              ORDER BY order_date, order_id)) AS INTEGER) AS days_since_prev
FROM orders
ORDER BY customer_id, order_date, order_id;
:::

::: sql sql-09-03
@schema company
@prompt
`company` ki `salary_history` mein har salary revision ki row hai (`effective_from` se nayi salary lagi). HR ko har revision pe **raise percent** chahiye.

- `prev_salary` = usi employee ki pichli revision ki salary. Pehli entry pe NULL.
- `raise_pct` = `100 * (salary - prev_salary) / prev_salary`, **1 decimal** tak. Pehli entry pe NULL.
- Employee ka `first_name` `employees` se.

Columns, isi order mein: `emp_id`, `first_name`, `effective_from`, `salary`, `prev_salary`, `raise_pct`.

Sort: `emp_id` ascending, phir `effective_from` ascending.

Check: Rohan (7) ka 2021 wala raise 27.8% tha.
@hint
`LAG(sh.salary) OVER (PARTITION BY sh.emp_id ORDER BY sh.effective_from)`. Percent ke liye `100.0 *` (integer division se bacho) aur `ROUND(..., 1)`.
@solution
SELECT sh.emp_id,
       e.first_name,
       sh.effective_from,
       sh.salary,
       LAG(sh.salary) OVER (PARTITION BY sh.emp_id ORDER BY sh.effective_from) AS prev_salary,
       ROUND(100.0 * (sh.salary - LAG(sh.salary) OVER (PARTITION BY sh.emp_id ORDER BY sh.effective_from))
             / LAG(sh.salary) OVER (PARTITION BY sh.emp_id ORDER BY sh.effective_from), 1) AS raise_pct
FROM salary_history sh
JOIN employees e ON e.emp_id = sh.emp_id
ORDER BY sh.emp_id, sh.effective_from;
:::

::: sql sql-09-04
@schema shop
@prompt
`shop` mein har month (`'YYYY-MM'`) ke **orders** gino, `cancelled` ko chhod ke. Phir woh months nikaalo jinme orders **pichle active month se kam** hue. "Pichla active month" = list mein pichli row, yaani pichla aisa month jisme kam se kam ek non-cancelled order tha (beech ka khaali month skip hota hai).

- `prev_month`, `prev_orders` = us pichle active month ka naam aur orders.
- `change_pct` = `100 * (orders - prev_orders) / prev_orders`, 1 decimal tak.

Columns, isi order mein: `month`, `orders`, `prev_month`, `prev_orders`, `change_pct`.

Sort: `month` ascending.

Check: 2024-09 mein 1 order tha aur uska `prev_month` 2024-08 hai (2 orders), toh -50.0.
@hint
Teen steps: (1) CTE mein monthly count (`GROUP BY strftime('%Y-%m', order_date)`), (2) doosre CTE mein `LAG(month)` aur `LAG(orders)` over `ORDER BY month`, (3) bahar `WHERE orders < prev_orders`. Window ka result seedha WHERE mein use nahi hota, isliye beech wala CTE.
@solution
WITH monthly AS (
  SELECT strftime('%Y-%m', order_date) AS month,
         COUNT(*) AS orders
  FROM orders
  WHERE status <> 'cancelled'
  GROUP BY strftime('%Y-%m', order_date)
),
compared AS (
  SELECT month,
         orders,
         LAG(month)  OVER (ORDER BY month) AS prev_month,
         LAG(orders) OVER (ORDER BY month) AS prev_orders
  FROM monthly
)
SELECT month,
       orders,
       prev_month,
       prev_orders,
       ROUND(100.0 * (orders - prev_orders) / prev_orders, 1) AS change_pct
FROM compared
WHERE orders < prev_orders
ORDER BY month;
:::

::: sql sql-09-05
@schema activity
@prompt
Growth team **day-1 retention** dekh rahi hai: kya user apne pehle login wale din ke **agle hi calendar din** phir se aaya?

Har us user ke liye jisne kam se kam ek baar login kiya:

- `first_login_date` = pehle login ki date (`DATE(login_time)`).
- `next_login_date` = us ke baad wali **alag** login date (us din ke baad ka koi bhi din). Aur koi login nahi toh NULL.
- `came_back_next_day` = 1 agar `next_login_date` exactly `first_login_date` + 1 din hai, warna 0.

Ek din mein kai logins ek hi din gine jaayenge.

Columns, isi order mein: `user_id`, `name`, `first_login_date`, `next_login_date`, `came_back_next_day`.

Sort: `user_id` ascending.

Check: Divya (4) pehli baar 3 January ko aayi aur agli baar 10 January ko, toh 0.
@hint
Pehle CTE mein `SELECT DISTINCT user_id, DATE(login_time) AS day`. Phir `LEAD(day) OVER (PARTITION BY user_id ORDER BY day)` aur `ROW_NUMBER()` (same window), aur bahar `rn = 1`. Comparison: `next_day = DATE(day, '+1 day')`.
@solution
WITH days AS (
  SELECT DISTINCT user_id, DATE(login_time) AS day
  FROM logins
),
nxt AS (
  SELECT user_id,
         day,
         LEAD(day)    OVER (PARTITION BY user_id ORDER BY day) AS next_day,
         ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day) AS rn
  FROM days
)
SELECT n.user_id,
       u.name,
       n.day      AS first_login_date,
       n.next_day AS next_login_date,
       CASE WHEN n.next_day = DATE(n.day, '+1 day') THEN 1 ELSE 0 END AS came_back_next_day
FROM nxt n
JOIN users u ON u.user_id = n.user_id
WHERE n.rn = 1
ORDER BY n.user_id;
:::

::: sql sql-09-06
@schema company
@prompt
`salary_history` waale har employee ke liye ek summary row:

- `starting_salary` = sabse pehli revision ki salary.
- `second_salary` = doosri revision ki salary (sirf ek revision ho toh NULL).
- `current_salary` = sabse aakhri revision ki salary.
- `first_name` `employees` se.

Har employee ki **ek hi row**. Window functions use karo (`FIRST_VALUE`, `NTH_VALUE`, `LAST_VALUE`), GROUP BY + MIN/MAX nahi.

Columns, isi order mein: `emp_id`, `first_name`, `starting_salary`, `second_salary`, `current_salary`.

Sort: `emp_id` ascending.

Check: Ananya (6) ki `current_salary` 160000 aani chahiye. Har revision pe alag current salary aa rahi hai toh frame dekho.
@hint
Ek named window: `WINDOW w AS (PARTITION BY sh.emp_id ORDER BY sh.effective_from ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)`. Frame poora partition na ho toh `LAST_VALUE` current row deta hai aur `NTH_VALUE` pehli row pe NULL. Ek row per employee ke liye `SELECT DISTINCT`.
@solution
SELECT DISTINCT
       sh.emp_id,
       e.first_name,
       FIRST_VALUE(sh.salary)  OVER w AS starting_salary,
       NTH_VALUE(sh.salary, 2) OVER w AS second_salary,
       LAST_VALUE(sh.salary)   OVER w AS current_salary
FROM salary_history sh
JOIN employees e ON e.emp_id = sh.emp_id
WINDOW w AS (PARTITION BY sh.emp_id
             ORDER BY sh.effective_from
             ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
ORDER BY sh.emp_id;
:::

::: sql sql-09-07
@schema shop
@prompt
Personalisation team ko har customer ka **pehla khareeda product** aur **sabse latest khareeda product** chahiye.

- Sirf non-cancelled orders gino (`status <> 'cancelled'`).
- Order: `order_date`, phir `order_id`. Ek hi order mein kai products hon toh chhota `product_id` pehle maano.
- Har customer (jiska kam se kam ek non-cancelled order hai) ki **ek row**.

Columns, isi order mein: `customer_id`, `name`, `first_product`, `latest_product` (dono `product_name`).

Sort: `customer_id` ascending.

Check: Bhavna (2) ka `latest_product` Airdopes 141 hona chahiye, iPhone 15 nahi, kyunki 2025 wala iPhone order cancelled tha.
@hint
CTE mein `orders JOIN order_items JOIN products`, cancelled hata ke. Phir `FIRST_VALUE(product_name)` aur `LAST_VALUE(product_name)` ek named window pe: `PARTITION BY customer_id ORDER BY order_date, order_id, product_id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`. Ek row ke liye `DISTINCT`.
@solution
WITH lines AS (
  SELECT o.customer_id, o.order_date, o.order_id, p.product_id, p.product_name
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.order_id
  JOIN products p     ON p.product_id = oi.product_id
  WHERE o.status <> 'cancelled'
)
SELECT DISTINCT
       l.customer_id,
       c.name,
       FIRST_VALUE(l.product_name) OVER w AS first_product,
       LAST_VALUE(l.product_name)  OVER w AS latest_product
FROM lines l
JOIN customers c ON c.customer_id = l.customer_id
WINDOW w AS (PARTITION BY l.customer_id
             ORDER BY l.order_date, l.order_id, l.product_id
             ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
ORDER BY l.customer_id;
:::

::: sql sql-09-08
@schema activity
@prompt
Dono stores ka **running total** (month-to-date sale): har store ki har row ke saath, us store ki shuru se us din tak ki total sale.

Columns, isi order mein: `store`, `sale_date`, `amount`, `running_total`.

Sort: `store` ascending, phir `sale_date` ascending.

Check: Koramangala ka 2 January tak ka total 80500 hai, aur Indiranagar ka running total Koramangala ki rows se bilkul alag chalna chahiye.
@hint
`SUM(amount) OVER (PARTITION BY store ORDER BY sale_date)`. PARTITION BY ke bina dono stores ek hi total mein mil jaayenge.
@solution
SELECT store,
       sale_date,
       amount,
       SUM(amount) OVER (PARTITION BY store ORDER BY sale_date) AS running_total
FROM daily_sales
ORDER BY store, sale_date;
:::

::: sql sql-09-09
@schema company
@prompt
HR ek "joining timeline" bana raha hai. Har employee ke saath do numbers chahiye:

- `hired_by_that_day` = us employee ki `hire_date` tak (us din samet) **kul kitne** log join kar chuke the. Same din join karne wale dono ka number **same** hoga.
- `joining_order` = strict sequence number: `hire_date` se, aur same din ho toh chhota `emp_id` pehle. Har employee ka alag number.

Dono **running count** se nikaalo (`COUNT(*) OVER ...`), aur dono ke liye sahi frame socho.

Columns, isi order mein: `emp_id`, `first_name`, `hire_date`, `hired_by_that_day`, `joining_order`.

Sort: `hire_date` ascending, phir `emp_id` ascending.

Check: Arjun (9) aur Anjali (28) dono 2021-08-02 ko aaye: dono ka `hired_by_that_day` 19, lekin `joining_order` 18 aur 19.
@hint
`COUNT(*) OVER (ORDER BY hire_date)` default RANGE frame use karta hai, jisme same date wale peers ek saath gine jaate hain. Strict count ke liye `ORDER BY hire_date, emp_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`.
@solution
SELECT emp_id,
       first_name,
       hire_date,
       COUNT(*) OVER (ORDER BY hire_date) AS hired_by_that_day,
       COUNT(*) OVER (ORDER BY hire_date, emp_id
                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS joining_order
FROM employees
ORDER BY hire_date, emp_id;
:::

::: sql sql-09-10
@schema activity
@prompt
`transactions` ek wallet ledger hai: `credit` = paise aaye, `debit` = paise gaye. Har user ka **running balance** chahiye: har transaction ke baad wallet mein kitna bacha. Balance 0 se shuru hota hai.

Same user ke transactions `txn_date` se, aur same date ho toh `txn_id` se order karo, taaki har transaction ke baad ka balance alag dikhe.

Columns, isi order mein: `user_id`, `txn_id`, `txn_date`, `txn_type`, `amount`, `balance`.

Sort: `user_id` ascending, phir `txn_date` ascending, phir `txn_id` ascending.

Check: Bella (2) ka balance 14 February ke debit ke baad 300 hai, aur Hana (8) ka 14 January ke baad sirf 100.
@hint
Debit ko minus karo: `SUM(CASE WHEN txn_type = 'credit' THEN amount ELSE -amount END) OVER (PARTITION BY user_id ORDER BY txn_date, txn_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`.
@solution
SELECT user_id,
       txn_id,
       txn_date,
       txn_type,
       amount,
       SUM(CASE WHEN txn_type = 'credit' THEN amount ELSE -amount END)
         OVER (PARTITION BY user_id
               ORDER BY txn_date, txn_id
               ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
FROM transactions
ORDER BY user_id, txn_date, txn_id;
:::

::: sql sql-09-11
@schema activity
@prompt
Koramangala store ka **7-day moving average**: har din ke liye us din aur pichle 6 din ki `amount` ka average. Koramangala ke saare 14 din data mein hain, toh yahan 7 rows = 7 din.

Sirf woh din dikhao jinke liye **poore 7 din** ka data hai (yaani pehle 6 din output mein nahi aayenge).

Columns, isi order mein: `sale_date`, `amount`, `moving_avg_7d` (**2 decimals** tak).

Sort: `sale_date` ascending.

Check: pehli row 2025-01-07 honi chahiye, aur 8 rows aani chahiye.
@hint
CTE mein do windows same frame ke saath: `AVG(amount) OVER (ORDER BY sale_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)` aur `COUNT(*) OVER (...same...)`. Bahar `WHERE days_in_window = 7`. Window result ko WHERE mein filter karne ke liye CTE zaroori hai.
@solution
WITH w AS (
  SELECT sale_date,
         amount,
         AVG(amount) OVER (ORDER BY sale_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS avg_7,
         COUNT(*)    OVER (ORDER BY sale_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS days_in_window
  FROM daily_sales
  WHERE store = 'Koramangala'
)
SELECT sale_date,
       amount,
       ROUND(avg_7, 2) AS moving_avg_7d
FROM w
WHERE days_in_window = 7
ORDER BY sale_date;
:::

::: sql sql-09-12
@schema activity
@prompt
Ab Indiranagar, jahan 4, 9 aur 10 January ka data missing hai. Har existing row ke liye **pichle 3 calendar din** (aaj + 2 din pehle tak) ki total sale chahiye. Missing din ka matlab us din sale 0 thi.

- `sales_3_days` = `sale_date - 2 din` se `sale_date` tak ki saari amounts ka sum.
- `days_with_data` = un 3 calendar dino mein se kitne din ki row data mein hai.

Output mein sirf woh dates jinki row `daily_sales` mein hai (11 rows).

Columns, isi order mein: `sale_date`, `amount`, `sales_3_days`, `days_with_data`.

Sort: `sale_date` ascending.

Check: 2025-01-05 ka `sales_3_days` 119000 hai (3 aur 5 January), 166000 nahi. 166000 aaya toh tumhara frame 3 **rows** gin raha hai, 3 din nahi.
@hint
`ROWS BETWEEN 2 PRECEDING` 3 rows lega, din nahi. Date ko number banao: `ORDER BY julianday(sale_date) RANGE BETWEEN 2 PRECEDING AND CURRENT ROW`, aur `SUM` aur `COUNT(*)` dono usi window pe. (Doosra raasta: chapter 7 ka calendar CTE + LEFT JOIN, phir ROWS frame.)
@solution
SELECT sale_date,
       amount,
       SUM(amount) OVER w AS sales_3_days,
       COUNT(*)    OVER w AS days_with_data
FROM daily_sales
WHERE store = 'Indiranagar'
WINDOW w AS (ORDER BY julianday(sale_date)
             RANGE BETWEEN 2 PRECEDING AND CURRENT ROW)
ORDER BY sale_date;
:::

::: sql sql-09-13
@schema activity
@prompt
Gamification feature ke liye har user ki **sabse lambi login streak** chahiye: lagaatar kitne calendar din usne kam se kam ek baar login kiya.

- Ek din mein kai logins = ek din.
- Har user (jisne kam se kam ek baar login kiya) ki ek row. Do streaks barabar lambi hon toh **pehle wali** (jo pehle shuru hui).

Columns, isi order mein: `user_id`, `name`, `longest_streak`, `streak_start`, `streak_end`.

Sort: `longest_streak` descending, tie ho toh `user_id` ascending.

Check: Chen (3) ki streak 7 din ki hai (1 se 7 January). Chen ne 7 January ko do baar login kiya; streak 7 hi rehni chahiye, toot ke ya badh ke nahi.
@hint
(1) `SELECT DISTINCT user_id, DATE(login_time) AS day`. (2) Island key: `DATE(day, '-' || ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day) || ' days')`. (3) `GROUP BY user_id, grp` se har streak ka MIN, MAX, COUNT. (4) `ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY streak_days DESC, streak_start)` aur `rn = 1`.
@solution
WITH days AS (
  SELECT DISTINCT user_id, DATE(login_time) AS day
  FROM logins
),
islands AS (
  SELECT user_id,
         day,
         DATE(day, '-' || ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day) || ' days') AS grp
  FROM days
),
streaks AS (
  SELECT user_id,
         MIN(day) AS streak_start,
         MAX(day) AS streak_end,
         COUNT(*) AS streak_days
  FROM islands
  GROUP BY user_id, grp
),
ranked AS (
  SELECT *,
         ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY streak_days DESC, streak_start) AS rn
  FROM streaks
)
SELECT r.user_id,
       u.name,
       r.streak_days AS longest_streak,
       r.streak_start,
       r.streak_end
FROM ranked r
JOIN users u ON u.user_id = r.user_id
WHERE r.rn = 1
ORDER BY longest_streak DESC, r.user_id;
:::

::: sql sql-09-14
@schema activity
@prompt
`events` table mein har user ke product events hain (view, add_to_cart, checkout, purchase). Analytics ko **sessions** chahiye: ek user ke do lagaatar events ke beech **30 minute se zyada** ka gap ho toh naya session shuru hota hai. User ka pehla event hamesha naya session hai.

Har session ki ek row:

- `session_no` = user ke andar session ka number: 1, 2, 3...
- `session_start`, `session_end` = session ke pehle aur aakhri event ka `event_time`.
- `events` = session mein kitne events.
- `purchased` = 1 agar session mein kam se kam ek `purchase` event hai, warna 0.

Same time ke do events hon toh chhota `event_id` pehle.

Columns, isi order mein: `user_id`, `session_no`, `session_start`, `session_end`, `events`, `purchased`.

Sort: `user_id` ascending, phir `session_no` ascending.

Check: Hana (8) ke 2 sessions hain (13 aur 14 January), aur purchase doosre mein hai.
@hint
(1) `LAG(event_time) OVER (PARTITION BY user_id ORDER BY event_time, event_id)`. (2) Flag: `prev_time IS NULL` ya gap `(julianday(event_time) - julianday(prev_time)) * 24 * 60 > 30` → 1, warna 0. (3) Flag ka running `SUM` (ROWS frame) = `session_no`. (4) `GROUP BY user_id, session_no`, aur purchase ke liye `MAX(CASE WHEN event_type = 'purchase' THEN 1 ELSE 0 END)`.
@solution
WITH gaps AS (
  SELECT user_id,
         event_id,
         event_type,
         event_time,
         LAG(event_time) OVER (PARTITION BY user_id ORDER BY event_time, event_id) AS prev_time
  FROM events
),
flagged AS (
  SELECT *,
         CASE WHEN prev_time IS NULL
                OR (julianday(event_time) - julianday(prev_time)) * 24 * 60 > 30
              THEN 1 ELSE 0 END AS new_session
  FROM gaps
),
numbered AS (
  SELECT *,
         SUM(new_session) OVER (PARTITION BY user_id
                                ORDER BY event_time, event_id
                                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS session_no
  FROM flagged
)
SELECT user_id,
       session_no,
       MIN(event_time) AS session_start,
       MAX(event_time) AS session_end,
       COUNT(*)        AS events,
       MAX(CASE WHEN event_type = 'purchase' THEN 1 ELSE 0 END) AS purchased
FROM numbered
GROUP BY user_id, session_no
ORDER BY user_id, session_no;
:::

::: quiz
@q `LAG(amount, 1, 0) OVER (ORDER BY sale_date)` mein `0` kab return hota hai?
@options
- Jab pichli row ki `amount` NULL ho
- Jab pichli row exist hi na kare (partition ki pehli row)
- Jab amount 0 ho
- Hamesha jab ORDER BY mein ties hon
@answer 2
@explain Teesra argument sirf tab lagta hai jab offset partition ke bahar chala jaaye. Pichli row hai aur uski value NULL hai, toh NULL hi milta hai.
:::

::: quiz
@q Indiranagar ki `daily_sales` mein 4 January ki row nahi hai. `LAG(sale_date) OVER (ORDER BY sale_date)` 5 January ki row pe kya dega?
@options
- 2025-01-04
- NULL
- 2025-01-03
- Error
@answer 3
@explain LAG pichli **row** deta hai, pichla calendar din nahi. "Kal se compare" chahiye toh LAG ke saath date check karo ya pehle calendar CTE se missing din bharo.
:::

::: quiz
@q `LAST_VALUE(amount) OVER (ORDER BY sale_date)` har row pe apni hi `amount` kyun deta hai?
@options
- LAST_VALUE sirf PARTITION BY ke saath kaam karta hai
- ORDER BY ke saath default frame current row pe khatam hota hai
- SQLite ka bug hai
- ORDER BY DESC hona chahiye tha
@answer 2
@explain Default frame `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` hai, toh frame ki aakhri row current row (ya uske peers) hoti hai. `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING` likho, ya ulte order mein `FIRST_VALUE` lo.
:::

::: quiz
@q Do transactions same `txn_date` pe hain. `SUM(amount) OVER (ORDER BY txn_date)` dono rows pe kya dikhayega?
@options
- Har row ke baad ka alag balance
- Dono pe same total, jisme dono transactions jud chuke hain
- Sirf pehli row pe total, doosri pe NULL
- Error, kyunki ORDER BY unique nahi
@answer 2
@explain Default RANGE frame mein same ORDER BY value wali rows peers hain aur ek saath frame mein aati hain. Row-by-row balance ke liye `ORDER BY txn_date, txn_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`.
:::

::: quiz
@q `x` values 1, 2, 2, 3, 5 hain. x = 5 wali row pe `SUM(v) OVER (ORDER BY x RANGE BETWEEN 1 PRECEDING AND CURRENT ROW)` mein kaunsi rows aayengi?
@options
- x = 3 aur x = 5 wali
- Sirf x = 5 wali
- Pichli do rows aur current
- Saari rows
@answer 2
@explain RANGE value pe chalta hai: frame mein woh rows jinka x 4 se 5 ke beech hai. x = 4 koi nahi, toh sirf current row. ROWS hota toh pichli physical row (x = 3) bhi aati, GROUPS hota toh pichla peer group (x = 3).
:::

::: quiz
@q Kisi user ki login dates 10, 11, 12 aur 15 January hain. `date - ROW_NUMBER()` se kitne islands banenge?
@options
- 1
- 2
- 3
- 4
@answer 2
@explain 10, 11, 12 ke row numbers 1, 2, 3: teeno ka `date - rn` = 9 January. 15 ka rn 4, toh `date - rn` = 11 January, alag group. Do islands: 3 din aur 1 din.
:::

::: quiz
@q `SELECT ... FROM daily_sales WHERE sale_date >= '2025-01-03'` mein `LAG(amount) OVER (ORDER BY sale_date)` 3 January wali pehli row pe kya dega?
@options
- 2 January ki amount
- NULL, kyunki 2 January ki row WHERE ne pehle hi hata di
- 3 January ki amount
- Error
@answer 2
@explain Logical order mein WHERE pehle, window functions baad mein chalte hain. Window sirf bachi hui rows dekhta hai. Pichla data chahiye toh LAG CTE mein lagao aur date filter bahar.
:::

::: quiz
@q LeetCode *Restaurant Growth* jaisa 7-day moving average chahiye, lekin pehle 6 din output mein nahi aane chahiye. Sabse saaf tareeka?
@options
- `LIMIT 6 OFFSET` lagana
- Same frame pe `COUNT(*)` nikaal ke CTE ke bahar `WHERE cnt = 7`
- `ROWS BETWEEN 7 PRECEDING AND CURRENT ROW`
- `RANGE` ki jagah `GROUPS`
@answer 2
@explain Frame ke andar kitni rows aayi, yeh `COUNT(*) OVER (same frame)` batata hai. Partial windows (1 se 6 rows) ko CTE ke bahar filter karo. `7 PRECEDING` toh 8 rows ka frame banata hai.
:::

::: card
@q LAG aur LEAD kya karte hain? Signature batao.
@a `LAG(expr, offset, default)` partition mein `offset` rows pehle ki value deta hai, `LEAD` utni rows baad ki. Offset default 1; default value sirf tab lagti hai jab woh row exist hi na kare. Per-entity comparison ke liye `PARTITION BY` zaroori, aur OVER ka ORDER BY unique hona chahiye (tie-breaker id), warna "pichli row" non-deterministic. Self-join ke comparison mein table ek baar padhi jaati hai.
:::

::: card
@q LAG "previous row" deta hai ya "previous day"? Farak kab matter karta hai?
@a Previous row. Data mein din missing hon (koi sale nahi, koi login nahi) toh LAG pichla available din deta hai, kal nahi. "Kal se compare" chahiye toh LAG ke saath pichli date bhi lo aur `prev_date = date - 1` check karo (LeetCode Rising Temperature ka trap), ya pehle calendar CTE + LEFT JOIN se har din ki row banao. Monthly growth mein bhi same: khaali month skip ho jaata hai.
:::

::: card
@q Month-over-month growth % SQL mein kaise nikaaloge?
@a Pehle CTE mein monthly total (`GROUP BY` month), phir `LAG(total) OVER (ORDER BY month)`, phir `ROUND(100.0 * (total - prev) / NULLIF(prev, 0), 1)`. `100.0` integer division se bachata hai, `NULLIF` zero se divide se. Khaali months ka dhyan: "pichla active month" chahiye ya "pichla calendar month", yeh clarify karo.
:::

::: card
@q LAST_VALUE ka famous trap kya hai?
@a OVER mein ORDER BY hai aur frame nahi likha, toh default frame `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` hota hai. Frame current row pe khatam, toh LAST_VALUE current row (ya uske last peer) ki value deta hai, partition ki aakhri nahi. Fix: `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`, ya `FIRST_VALUE(...) OVER (ORDER BY ... DESC)`. NTH_VALUE bhi isi frame se affected hai.
:::

::: card
@q OVER mein ORDER BY ho aur frame na likha ho, toh default frame kya hai? Isse kya problem aati hai?
@a `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. RANGE mein current row ke saare peers (same ORDER BY value) bhi frame mein aate hain. Running total mein same date ki saari rows ek hi total dikhati hain, aur LAST_VALUE current row deta hai. ORDER BY hi na ho toh frame poora partition hai. Running totals ke liye frame khud likho: `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` aur unique ORDER BY.
:::

::: card
@q ROWS, RANGE aur GROUPS mein kya farak hai?
@a ROWS physical rows ginta hai ("2 rows pehle"). RANGE ORDER BY ki value pe chalta hai ("value 2 kam tak", jaise 2 din pehle tak) aur peers ko saath rakhta hai. GROUPS peer groups ginta hai ("pichli 2 distinct values"). Running totals aur N-row moving averages ke liye ROWS, time-based windows ke liye RANGE (date/number pe). GROUPS aur EXCLUDE Postgres aur SQLite mein hain, MySQL mein nahi.
:::

::: card
@q Running total aur running balance kaise likhoge?
@a `SUM(amount) OVER (PARTITION BY user_id ORDER BY txn_date, txn_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`. Balance mein debit ko minus karo: `SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END) OVER (...)`. GROUP BY ki tarah rows collapse nahi hoti, har row ke saath "ab tak" ka total aata hai. PARTITION BY har user ka total alag shuru karta hai.
:::

::: card
@q 7-day moving average kaise nikaaloge, aur kya galat ho sakta hai?
@a `AVG(x) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)`. Teen traps: (1) pehle 6 din partial window hain; same frame pe `COUNT(*)` nikaal ke CTE ke bahar `cnt = 7` filter karo. (2) Missing dates hon toh 7 rows 7 din nahi; calendar CTE se din bharo, ya date-based `RANGE` frame (Postgres `INTERVAL '6 days'`, SQLite mein `julianday()` pe numeric RANGE). (3) Ek din ki kai rows hon toh pehle din-wise SUM karo, phir window.
:::

::: card
@q Gaps and islands problem kya hai, aur consecutive days kaise nikaaloge?
@a Lagaatar values (din, ids) ke groups "islands" hain, beech ke missing "gaps". Trick: pehle har entity ke liye distinct dates, phir `date - ROW_NUMBER() OVER (PARTITION BY user ORDER BY date)`. Lagaatar dates mein yeh value same rehti hai, gap pe badal jaati hai. Usi pe `GROUP BY` karke `MIN`, `MAX`, `COUNT` = streak start, end, length. DISTINCT bhoole (ek din do logins) toh row numbers khisak jaate hain aur islands toot jaate hain.
:::

::: card
@q Events ko sessions mein kaise todoge (30 minute inactivity rule)?
@a (1) `LAG(event_time) OVER (PARTITION BY user ORDER BY event_time, event_id)` se pichla event. (2) Flag: pehla event ya gap > 30 min → 1, warna 0. (3) Flag ka running `SUM ... ROWS UNBOUNDED PRECEDING` = session number. (4) `GROUP BY user, session_no` se start, end, event count. Yahi "flag + running SUM" pattern islands, status changes aur forward-fill mein bhi lagta hai.
:::

::: card
@q Window function ka result WHERE mein kyun use nahi kar sakte? Kya karoge?
@a Logical order: FROM → WHERE → GROUP BY → HAVING → window functions → SELECT → ORDER BY. WHERE ke time window ka result bana hi nahi hota, isliye `WHERE LAG(x) OVER (...) > 0` error hai. Query ko CTE ya derived table mein lapeto aur bahar filter karo (kuch DBs jaise Snowflake, BigQuery, DuckDB mein `QUALIFY` hai). Ulta asar bhi yaad rakho: WHERE se hataayi row LAG ko bhi nahi dikhti.
:::

::: card
@q Day-1 retention (pehle din ke agle din wapas aaya?) SQL mein kaise?
@a Har user ke distinct activity dates lo. `ROW_NUMBER()` se pehla din aur `LEAD(day)` se agla active din, dono same window `PARTITION BY user ORDER BY day` pe. `rn = 1` wali row pe `next_day = first_day + 1` check karo. Retention rate = un users ka count / total users. LeetCode Game Play Analysis IV isi shape ka hai.
:::

::: card
@q LAG/LEAD ke bina "pichli row se compare" kaise karte the, aur ab kya better hai?
@a Self-join: row number ya date pe table ko khud se join (`cur.rn = prev.rn + 1` ya `prev.date = cur.date - 1`), ya correlated subquery (`SELECT MAX(date) ... WHERE date < cur.date`). Dono table ko do baar padhte hain aur ties pe galat ho sakte hain. LAG ek pass mein kaam karta hai aur intent saaf dikhata hai. Self-join tab bhi useful hai jab exactly "pichla calendar din" chahiye ho, row nahi.
:::
