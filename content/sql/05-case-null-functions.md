# CASE, NULL handling, string & date functions

Ab tak tumne data ko chuna (WHERE), gina (GROUP BY), joda (JOIN) aur query ke andar query likhi. Lekin har value jaisi table mein thi, waisi hi output mein gayi. Real reports mein values ko **badalna** padta hai: salary ko band mein, NULL bonus ko 0 mein, email ko domain mein, `'2024-07-15'` ko "July 2024" ya "Monday" mein.

Yeh chapter row ke andar ka kaam hai, teen hisson mein: **CASE** (SQL ka if-else), **NULL functions** (COALESCE, NULLIF aur dost), aur **string & date functions**. Pehle do hisse har DB mein lagbhag same hain. Teesra dialects ka jungle hai: concept same, function ka naam har DB mein alag.

::: note
Playground **SQLite** hai, aur yeh chapter dialect differences se bhara hai. Rule: **concept yaad karo, naam table se lo.** "Date se month nikaalna" ek concept hai; SQLite mein `strftime('%m', d)`, MySQL mein `MONTH(d)`, Postgres mein `EXTRACT(MONTH FROM d)`. Exercises mein "aaj ki date" kabhi nahi aayegi; har jagah fixed date `'2025-03-31'` hai, taaki answer kal bhi wahi rahe.
:::

## CASE: SQL ka if-else

[Chapter 2](#/topic/sql-02) mein `SUM(CASE WHEN ... THEN 1 ELSE 0 END)` ka template dekha tha. Ab CASE ko poora kholte hain. Sawaal: "Har employee ko salary band do: 150000 ya zyada High, 80000 ya zyada Mid, baaki Low."

```sql
SELECT first_name,
       salary,
       CASE
         WHEN salary >= 150000 THEN 'High'
         WHEN salary >= 80000  THEN 'Mid'
         ELSE 'Low'
       END AS band
FROM employees;
```

| first_name | salary | band |
|---|---|---|
| Rajesh | 350000 | High |
| Rohan | 140000 | Mid |
| Farhan | 80000 | Mid |
| Pooja | 75000 | Low |

(28 mein se 4 rows.) CASE ek **expression** hai, statement nahi. Har row ke liye ek value lautata hai, aur jahan bhi ek value likh sakte ho, wahan CASE likh sakte ho. Java mein yeh if-else chain hai:

```java nocheck
String band;
if (salary >= 150000)      band = "High";   // first WHEN
else if (salary >= 80000)  band = "Mid";    // second WHEN
else                       band = "Low";    // ELSE
```

Is form ko **searched CASE** kehte hain: har WHEN ke baad ek poori condition.

### Pehla match jeetta hai

CASE upar se neeche padhta hai aur **pehli TRUE condition pe ruk jaata hai**. Baaki WHEN check hi nahi hote. Isliye order matter karta hai. Galti dekho:

```sql
SELECT CASE
         WHEN salary >= 80000  THEN 'Mid'     -- wrong: broad condition first
         WHEN salary >= 150000 THEN 'High'
         ELSE 'Low'
       END      AS band,
       COUNT(*) AS employees
FROM employees
GROUP BY band;
```

| band | employees |
|---|---|
| Low | 8 |
| Mid | 20 |

High band gayab! Rajesh ki 350000 salary pehle WHEN (`>= 80000`) pe hi TRUE ho gayi, toh use 'Mid' mila; doosra WHEN uske liye kabhi chala hi nahi. Sahi order (High pehle) se 7 High, 13 Mid, 8 Low aata hai. Rule: **range wale buckets mein sabse strict condition pehle.** Ya har WHEN mein poori range likho (`salary >= 80000 AND salary < 150000`); lamba hai, lekin order pe depend nahi karta.

Boundaries pe bhi dhyan do. Farhan ki salary exactly 80000 hai: `>= 80000` mein woh Mid hai, `> 80000` mein Low. Interview mein "boundary wala kis band mein jaayega?" khud clarify karo.

### ELSE nahi likha toh NULL

Koi WHEN match nahi hua aur ELSE nahi hai, toh CASE **NULL** deta hai. Na error, na warning.

```sql
SELECT first_name,
       CASE WHEN salary >= 150000 THEN 'High' END AS band
FROM employees;
-- everyone below 150000 gets NULL in band
```

Kabhi yahi chahiye hota hai. Chapter 2 ka `COUNT(CASE WHEN ... THEN 1 END)` isi pe chalta hai: non-match NULL bana, aur COUNT NULL skip karta hai. Lekin `SUM(CASE WHEN ... THEN 1 END)` mein agar kisi group mein ek bhi match nahi hua, toh answer 0 nahi, **NULL** aayega. Counts ke liye `ELSE 0` likhne ki aadat daalo.

### Simple CASE: ek column, kai fixed values

Jab ek hi column ko alag-alag fixed values se compare karna ho, toh chhota form chalta hai:

```sql
SELECT dept_name,
       location,
       CASE location
         WHEN 'Bengaluru' THEN 'South'
         WHEN 'Mumbai'    THEN 'West'
         WHEN 'Pune'      THEN 'West'
         ELSE 'North'
       END AS region
FROM departments;
```

Engineering aur Product 'South', Sales, Marketing aur HR 'West', Finance (Gurugram) aur Legal (Delhi) 'North'. Yeh Java ke `switch` jaisa hai: `CASE location WHEN 'Mumbai'` ka matlab hai `location = 'Mumbai'`. Isme sirf equality chalti hai. `>`, `BETWEEN`, `LIKE` ya `IS NULL` ke liye searched CASE likho.

### CASE aur NULL: `WHEN NULL` kabhi match nahi karta

Simple CASE andar se `=` use karta hai, aur [chapter 1](#/topic/sql-01) se yaad hai ki `NULL = NULL` UNKNOWN hai, TRUE nahi:

```sql
SELECT first_name,
       CASE dept_id
         WHEN NULL THEN 'No department'      -- never matches!
         ELSE 'Has department'
       END AS wrong,
       CASE
         WHEN dept_id IS NULL THEN 'No department'
         ELSE 'Has department'
       END AS right_way
FROM employees
WHERE emp_id IN (1, 2);
```

| first_name | wrong | right_way |
|---|---|---|
| Rajesh | Has department | No department |
| Priya | Has department | Has department |

Rajesh ka `dept_id` NULL hai, phir bhi 'Has department'. NULL ka check hamesha searched CASE mein, `IS NULL` se.

Doosra NULL trap zyada chupa hua hai. Searched CASE mein NULL value **kisi bhi comparison ko pass nahi karti**, toh seedha ELSE mein girti hai. `CASE WHEN bonus >= 20000 THEN 'big' ELSE 'small' END` mein Vikram (bonus NULL) ko 'small' milega, jabki sach mein uska bonus "pata nahi" hai. NULL ka alag meaning hai toh uske liye **sabse pehla** WHEN likho: `WHEN bonus IS NULL THEN 'no bonus'`. Exercise 14 mein yahi trap milega.

### Ek CASE, ek type

Saare THEN / ELSE ek hi type ke hone chahiye. `CASE WHEN bonus IS NULL THEN 'none' ELSE bonus END` ko SQLite chupchaap chala dega (ek hi column mein text aur number), MySQL sabko string bana dega, aur Postgres error dega kyunki `'none'` integer nahi ban sakta. Mix karna hi hai toh khud cast karo: `ELSE CAST(bonus AS TEXT)`.

### CASE kahan-kahan chalta hai

**SELECT mein**, labels banane ke liye. Upar dekha.

**ORDER BY mein**, custom sort ke liye, jab alphabetical ya numeric order kaam ka nahi, business order chahiye. "Projects dikhao: chal rahe wale (`end_date` NULL) pehle, phir khatam hue, sabse recent pehle":

```sql
SELECT project_id, project_name, end_date
FROM projects
ORDER BY CASE WHEN end_date IS NULL THEN 0 ELSE 1 END,   -- running first
         end_date DESC,
         project_id;
```

Running wale 5 projects (1, 3, 6, 7, 8) upar, phir Diwali Campaign (2024-11-15), CRM Migration, Mobile App v2. CASE har row ko ek **sort key** (0 ya 1) deta hai, aur DB pehle us key se sort karta hai. Order status ka business order (pending → shipped → delivered) bhi aise hi banta hai: `CASE status WHEN 'pending' THEN 1 WHEN 'shipped' THEN 2 ... END`.

**GROUP BY mein**, buckets banane ke liye:

```sql
SELECT CASE
         WHEN salary >= 150000 THEN 'High'
         WHEN salary >= 80000  THEN 'Mid'
         ELSE 'Low'
       END      AS band,
       COUNT(*) AS employees
FROM employees
GROUP BY CASE
           WHEN salary >= 150000 THEN 'High'
           WHEN salary >= 80000  THEN 'Mid'
           ELSE 'Low'
         END;
```

High 7, Mid 13, Low 8. Poora CASE GROUP BY mein dobara likha, kyunki standard SQL mein GROUP BY, SELECT ka alias nahi dekhta. SQLite, MySQL aur Postgres teeno `GROUP BY band` chala dete hain (chapter 2 ka tip), lekin SQL Server nahi.

**Aggregates ke andar**: conditional aggregation, aur uska sabse bada use, **pivot**.

### IIF aur IF: chhote shortcuts

Do-branch if-else ke liye shortcuts hain: SQLite mein `IIF(cond, a, b)`, MySQL mein `IF(cond, a, b)`, SQL Server mein `IIF`. Postgres mein dono nahi. CASE har jagah chalta hai, toh interview mein CASE likho.

## Pivot: rows ko columns mein badalna

GROUP BY ka output "lamba" hota hai: har (department, band) combination ki ek row. Manager ko "chauda" report chahiye: har department ki **ek** row, aur har band ka ek **column**. Isse **pivot** kehte hain, aur chapter 2 ka conditional aggregation yahi karta hai:

```sql
SELECT COALESCE(d.dept_name, 'Unassigned')                                     AS dept,
       SUM(CASE WHEN e.salary < 80000 THEN 1 ELSE 0 END)                        AS low,
       SUM(CASE WHEN e.salary >= 80000 AND e.salary < 150000 THEN 1 ELSE 0 END) AS mid,
       SUM(CASE WHEN e.salary >= 150000 THEN 1 ELSE 0 END)                      AS high,
       COUNT(*)                                                                 AS total
FROM employees e
LEFT JOIN departments d ON d.dept_id = e.dept_id
GROUP BY e.dept_id, d.dept_name
ORDER BY dept;
```

| dept | low | mid | high | total |
|---|---|---|---|---|
| Engineering | 1 | 6 | 3 | 10 |
| Finance | 1 | 1 | 1 | 3 |
| HR | 1 | 1 | 0 | 2 |
| Marketing | 2 | 1 | 0 | 3 |
| Product | 0 | 2 | 1 | 3 |
| Sales | 3 | 1 | 1 | 5 |
| Unassigned | 0 | 1 | 1 | 2 |

Mental model: har row teen "switches" se guzarti hai. Diya (Engineering, 60000) ke liye low = 1, mid = 0, high = 0; Priya (220000) ke liye 0, 0, 1. Phir har department ke andar un 1/0 ka SUM. Teen alag queries ki jagah **ek pass**.

- Counts ki jagah amounts chahiye toh THEN mein column do: `SUM(CASE WHEN e.salary >= 150000 THEN e.salary ELSE 0 END) AS high_payroll`.
- `COALESCE(d.dept_name, 'Unassigned')`: CEO aur contractor ka department NULL hai. Chapter 2 mein yeh NULL group bina label ke aaya tha; yahan use naam mil gaya (COALESCE agle section mein).
- Pivot ke columns **query mein hardcoded** hain. Naya band aaya toh query badlo. Dynamic columns plain SQL mein nahi hote; uske liye app code mein query banate hain, ya Postgres ka `crosstab` extension. Interview mein yeh limitation khud bolna plus point hai.

::: tip
Pivot ka ulta, yaani columns ko wapas rows mein (**unpivot**), `UNION ALL` se hota hai: har column ke liye ek SELECT, sab ek ke neeche ek. Set operations [chapter 6](#/topic/sql-06) mein.
:::

## NULL handling: poora toolkit

Teen lines ka recap ([chapter 1](#/topic/sql-01)): NULL = "pata nahi". NULL ke saath har comparison UNKNOWN deta hai, aur WHERE sirf TRUE rakhta hai. Arithmetic mein NULL ghusa toh result NULL. `COUNT(*)` ke alawa saare aggregates NULL skip karte hain. Ab dekhte hain NULL ko **handle** kaise karte hain.

### COALESCE: pehli non-NULL value

`COALESCE(a, b, c, ...)` left se right chalta hai aur **pehli non-NULL value** lauta deta hai. Sab NULL hon toh NULL. Arguments kitne bhi ho sakte hain.

```sql
SELECT first_name,
       bonus,
       COALESCE(bonus, 0)                   AS bonus_or_zero,
       salary + bonus                       AS total_wrong,
       salary + COALESCE(bonus, 0)          AS total_comp,
       COALESCE(email, 'no email on file')  AS contact
FROM employees
WHERE emp_id IN (5, 9, 10);
```

| first_name | bonus | bonus_or_zero | total_wrong | total_comp | contact |
|---|---|---|---|---|---|
| Vikram | NULL | 0 | NULL | 200000 | vikram.singh@acme.in |
| Arjun | 5000 | 5000 | 100000 | 100000 | arjun.nair@acme.in |
| Kavya | NULL | 0 | NULL | 95000 | no email on file |

CFO ka `total_wrong` NULL ho gaya. "Top earners" report mein woh sort mein galat jagah pahunchega (SQLite mein sabse neeche), ya kisi `WHERE total > 150000` filter se gayab ho jaayega (exercise 7 mein dekhoge). Fallback chain bhi bana sakte ho: `COALESCE(work_phone, mobile, email, 'no contact')`, jo pehle mile.

Java mein two-argument COALESCE = `Objects.requireNonNullElse(bonus, 0)` ya `Optional.ofNullable(bonus).orElse(0)`.

Teen practical rules:

1. **Type same rakho.** `COALESCE(bonus, 'none')` mein number aur text mix hai: SQLite chala dega, Postgres error dega.
2. **NULL ka business meaning poochho.** NULL bonus = "bonus nahi mila" (0 sahi) ya "abhi decide nahi hua" (0 galat)?
3. **Totals pe COALESCE bahar.** Bina GROUP BY ki query mein koi row match na ho, toh `SUM(COALESCE(x, 0))` phir bhi NULL deta hai (SUM ke paas row hi nahi), jabki `COALESCE(SUM(x), 0)` 0.

### IFNULL, ISNULL, NVL: same kaam, alag naam

| Function | Kahan | Note |
|---|---|---|
| `COALESCE(a, b, ...)` | har DB (SQL standard) | kitne bhi arguments |
| `IFNULL(a, b)` | SQLite, MySQL | sirf 2 arguments |
| `ISNULL(a, b)` | SQL Server | MySQL ka `ISNULL(a)` alag cheez hai: 1 ya 0 lautata hai ("kya a NULL hai?") |
| `NVL(a, b)` | Oracle | `NVL2(a, x, y)`: a non-NULL ho toh x, warna y |
| (kuch nahi) | PostgreSQL | sirf `COALESCE`; `IFNULL` likha toh `function ifnull(...) does not exist` |

Interview mein `COALESCE` likho: har DB mein chalta hai aur do se zyada fallbacks le sakta hai. LeetCode ke MySQL solutions mein `IFNULL` bahut dikhega, toh padh ke samajhna aana chahiye.

### NULLIF: value ko NULL banana

`NULLIF(a, b)`: agar `a = b` toh NULL, warna `a`. Yeh COALESCE ka ulta hai: COALESCE NULL ko value banata hai, NULLIF ek value ko NULL.

Sabse famous use: **divide by zero**. Socho ek `daily_stats(day, visits, orders)` table hai aur conversion rate chahiye:

```sql
SELECT day,
       visits,
       orders,
       ROUND(100.0 * orders / NULLIF(visits, 0), 2) AS conversion_pct
FROM daily_stats;
```

| day | visits | orders | conversion_pct |
|---|---|---|---|
| 2025-03-01 | 200 | 9 | 4.5 |
| 2025-03-02 | 0 | 0 | NULL |
| 2025-03-03 | 150 | 6 | 4.0 |

2 March ko site down thi, visits 0. `NULLIF(visits, 0)` us din denominator ko NULL bana deta hai, aur kuch bhi `/ NULL` = NULL. Bina NULLIF ke kya hota, yeh DB pe depend karta hai:

| `orders / 0` | Result |
|---|---|
| SQLite | NULL, chupchaap |
| MySQL | NULL, ek warning ke saath (SELECT mein; strict mode mein INSERT / UPDATE fail ho sakte hain) |
| PostgreSQL | `ERROR: division by zero`, poori query fail |
| SQL Server | `Divide by zero error encountered`, query fail |

Playground mein yeh bug **dikhega hi nahi**, kyunki SQLite NULL de deta hai. Wahi query Postgres pe poori report gira degi, sirf ek din ke zero ki wajah se. Isliye jahan bhi denominator 0 ho sakta hai, wahan `/ NULLIF(denominator, 0)` likho. NULL ki jagah 0 chahiye toh bahar COALESCE: `COALESCE(100.0 * orders / NULLIF(visits, 0), 0)`.

NULLIF ke do aur kaam:

- **Blank ko NULL banana.** Forms se aksar `''` ya `'   '` aata hai. `COALESCE(NULLIF(TRIM(phone), ''), 'not given')` NULL aur blank dono ko ek tarah handle karta hai. (SQLite, MySQL, Postgres mein `''` NULL nahi hai; Oracle mein hai.)
- **Sentinel values.** Purane systems "missing" ke liye `-1` store karte hain. `AVG(NULLIF(rating, -1))` un rows ko average se bahar kar deta hai.

### NULL aur string jodna

Chapter 1 mein dekha tha ki `||` mein ek NULL poori string ko NULL bana deta hai:

```sql
SELECT name,
       name || ' <' || email || '>'                       AS label,
       name || ' <' || COALESCE(email, 'no email') || '>' AS label_fixed
FROM customers
WHERE customer_id IN (3, 4);
```

| name | label | label_fixed |
|---|---|---|
| Chirag Patel | Chirag Patel <chirag@example.com> | Chirag Patel <chirag@example.com> |
| Deepika Rao | NULL | Deepika Rao <no email> |

Deepika ka poora label gayab, sirf isliye ki email NULL tha. Har DB ka behaviour:

| Expression | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| `'a' \|\| NULL` | NULL | `\|\|` yahan logical OR hai, concat nahi | NULL |
| `CONCAT('a', NULL, 'b')` | `'ab'` (naye versions) | **NULL** | `'ab'` |
| `CONCAT_WS('-', 'a', NULL, 'b')` | `'a-b'` (naye versions) | `'a-b'` | `'a-b'` |

Yaad rakhne ka tareeka: **MySQL ka CONCAT strict hai, Postgres ka lenient.** `CONCAT_WS` (with separator) teeno mein NULL skip karta hai, isliye full name jaise kaam ke liye best hai: `CONCAT_WS(' ', first_name, middle_name, last_name)` middle name NULL ho toh na NULL deta hai, na double space.

### NULL aur ORDER BY

NULL sort mein kahan jaayega, yeh bhi DB pe depend karta hai:

| | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| `ORDER BY bonus` (ASC) | NULL pehle | NULL pehle | NULL **aakhir** mein |
| `ORDER BY bonus DESC` | NULL aakhir mein | NULL aakhir mein | NULL **pehle** |
| `NULLS FIRST` / `NULLS LAST` | ✓ | ✗ | ✓ |

SQLite aur MySQL NULL ko "sabse chhota" maante hain, Postgres (aur Oracle) "sabse bada". Postgres mein "top bonus" report `ORDER BY bonus DESC` se likhi toh sabse upar NULL wale aayenge! Fix jo har DB mein chalta hai:

```sql
SELECT first_name, bonus
FROM employees
ORDER BY CASE WHEN bonus IS NULL THEN 1 ELSE 0 END,   -- NULLs last, in every DB
         bonus DESC;
```

Rajesh (50000), Amit (40000), Priya (30000) upar, NULL wale sabse neeche. Postgres mein seedha `ORDER BY bonus DESC NULLS LAST` bhi likh sakte ho. MySQL ka chhota roop `ORDER BY bonus IS NULL, bonus DESC` hai (FALSE = 0 pehle sort hota hai).

### NULL-safe equality

`a = b` mein ek bhi side NULL ho toh UNKNOWN. Zyada tar yahi chahiye, lekin do jagah yeh dikkat deta hai. Pehli, **change detection**: sync job mein "kaunsi rows ka email badla?" `WHERE old.email <> new.email` un rows ko miss kar dega jahan email NULL se value bana, ya value se NULL. Doosri, **nullable column pe match** karna, jahan NULL aur NULL ko "same" maanna hai.

| a | b | `a = b` | null-safe equal |
|---|---|---|---|
| 5 | 5 | TRUE | TRUE |
| 5 | NULL | UNKNOWN | FALSE |
| NULL | NULL | UNKNOWN | TRUE |

| | Null-safe "barabar" | Null-safe "alag" |
|---|---|---|
| SQL standard, PostgreSQL | `a IS NOT DISTINCT FROM b` | `a IS DISTINCT FROM b` |
| SQLite | `a IS b` (standard wala bhi chalta hai) | `a IS NOT b` |
| MySQL | `a <=> b` | `NOT (a <=> b)` |

Har DB mein chalne wala "alag hai" check thoda lamba hai:

```sql
WHERE old.email <> new.email
   OR (old.email IS NULL AND new.email IS NOT NULL)
   OR (old.email IS NOT NULL AND new.email IS NULL)
```

## String functions

Strings pe do kaam sabse common hain: data **saaf karna** (spaces, case) aur string ko **todna-jodna** (email se domain, naam se initials). Pehle basic toolkit, `company` pe:

```sql
SELECT first_name,
       LENGTH(first_name)                           AS len,
       UPPER(last_name)                             AS last_upper,
       LOWER(job_title)                             AS title_lower,
       SUBSTR(last_name, 1, 3)                      AS first3,
       SUBSTR(last_name, -3)                        AS last3,
       INSTR(email, '@')                            AS at_pos,
       REPLACE(job_title, 'Engineer', 'Developer')  AS new_title
FROM employees
WHERE emp_id IN (7, 12, 27);
```

| first_name | len | last_upper | title_lower | first3 | last3 | at_pos | new_title |
|---|---|---|---|---|---|---|---|
| Rohan | 5 | MEHTA | senior engineer | Meh | hta | 12 | Senior Developer |
| Ishaan | 6 | MALHOTRA | software engineer | Mal | tra | 9 | Software Developer |
| Farhan | 6 | ALI | contractor | Ali | Ali | NULL | Contractor |

- **`SUBSTR(s, start, length)`** 1-based hai (Java ka `substring` 0-based hai), aur teesra argument **length** hai, end index nahi. Negative start ka matlab end se gino: `SUBSTR(last_name, -3)` aakhri 3 characters. Length chhod do toh end tak.
- **`INSTR(s, sub)`** `sub` ki position deta hai (1-based). Na mile toh **0**; Java ka `indexOf` -1 deta hai.
- **NULL in, NULL out.** Farhan ka email NULL hai, toh `INSTR` bhi NULL. Lagbhag har string function NULL pe NULL deta hai.
- **`TRIM(s)`** dono taraf ke spaces hatata hai, `LTRIM` / `RTRIM` sirf ek taraf ke. SQLite mein doosra argument hatane wale characters ka set hai: `TRIM('--abc--', '-')` = `'abc'`.
- **`REPLACE(s, from, to)`** saare occurrences badalta hai. Data cleaning ka workhorse: `REPLACE(phone, '-', '')`.

### Data cleaning: compare karne se pehle normalize karo

`' Rohan.Mehta@Gmail.com '` aur `'rohan.mehta@gmail.com'` ek hi insaan hai, lekin `=` ke liye do alag strings. Dedupe ya join se pehle dono taraf ek shape mein lao: `LOWER(TRIM(email))`. Production mein yeh kaam data aate waqt (insert pe) karna behtar hai, har query mein nahi. Wajah: `WHERE LOWER(email) = ...` pe `email` ka normal index kaam nahi aata, jab tak expression index na banao ([chapter 12](#/topic/sql-12)).

### Email ko user aur domain mein todna

Interview favourite. Idea: `@` ki position dhoondho; uske pehle ka hissa user, baad ka domain.

```sql
SELECT email,
       SUBSTR(email, 1, INSTR(email, '@') - 1) AS user_part,
       SUBSTR(email, INSTR(email, '@') + 1)    AS domain
FROM employees
WHERE emp_id IN (7, 12, 27);
```

| email | user_part | domain |
|---|---|---|
| rohan.mehta@gmail.com | rohan.mehta | gmail.com |
| ishaan.m@yahoo.com | ishaan.m | yahoo.com |
| NULL | NULL | NULL |

Rohan ke email mein `@` position 12 pe hai: user = pehle 11 characters, domain = position 13 se end tak. MySQL aur Postgres mein iske seedhe functions hain:

| | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| user part | `SUBSTR(email, 1, INSTR(email, '@') - 1)` | `SUBSTRING_INDEX(email, '@', 1)` | `SPLIT_PART(email, '@', 1)` |
| domain | `SUBSTR(email, INSTR(email, '@') + 1)` | `SUBSTRING_INDEX(email, '@', -1)` | `SPLIT_PART(email, '@', 2)` |

`SUBSTRING_INDEX(s, delim, n)`: n positive ho toh n-th delimiter se **pehle** ka sab, negative ho toh end se gin ke us delimiter ke **baad** ka sab. Edge case bhi socho: email mein `@` hi nahi hai (`'bad-data'`). SQLite mein `INSTR` 0 deta hai, toh domain wala SUBSTR poori string lauta dega aur user part khaali string. Interview mein bolo: "pehle `WHERE email LIKE '%_@_%'` se valid rows rakhunga."

### Padding

Invoice number `42` ko `INV-00042` banana hai. MySQL aur Postgres mein `LPAD('42', 5, '0')`. SQLite mein LPAD nahi hai, do jugaad hain: `printf('%05d', 42)`, ya `SUBSTR('00000' || 42, -5)` (aage zeros chipkao, phir aakhri 5 characters lo).

### Pattern matching: LIKE, GLOB, REGEXP

| | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| `LIKE` (`%`, `_`) | ASCII pe case-insensitive | collation pe, default insensitive | case-**sensitive**; insensitive ke liye `ILIKE` |
| Shell-style wildcards | `GLOB` (`*`, `?`, `[0-9]`), case-sensitive | ✗ | ✗ |
| Regex | syntax hai, function nahi: playground mein `no such function: REGEXP` | `REGEXP` / `RLIKE`, `REGEXP_LIKE()`, `REGEXP_REPLACE()` | `~` (sensitive), `~*` (insensitive), `REGEXP_REPLACE()` |

Playground mein regex ki jagah `GLOB` ya `LIKE` + string functions se kaam chalao. "Email mein koi digit hai?" = `email GLOB '*[0-9]*'`.

### String functions: dialect table

| Kaam | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| Length (characters) | `LENGTH(s)` | `CHAR_LENGTH(s)` (`LENGTH` = **bytes**) | `LENGTH(s)`, `CHAR_LENGTH(s)` |
| Upper / lower | `UPPER`, `LOWER` (sirf ASCII letters) | `UPPER`, `LOWER` | `UPPER`, `LOWER`, `INITCAP` |
| Substring | `SUBSTR(s, i, n)` | `SUBSTRING(s, i, n)`, `SUBSTR` | `SUBSTRING(s FROM i FOR n)`, `SUBSTR` |
| Pehle / aakhri n chars | `SUBSTR(s, 1, n)`, `SUBSTR(s, -n)` | `LEFT(s, n)`, `RIGHT(s, n)` | `LEFT(s, n)`, `RIGHT(s, n)` |
| Position | `INSTR(s, sub)` | `INSTR(s, sub)`, `LOCATE(sub, s)` | `POSITION(sub IN s)`, `STRPOS(s, sub)` |
| Replace | `REPLACE` | `REPLACE` | `REPLACE` |
| Jodna | `a \|\| b`, `CONCAT` (naye versions) | `CONCAT(a, b)` | `a \|\| b`, `CONCAT` |
| Delimiter pe todna | `SUBSTR` + `INSTR` | `SUBSTRING_INDEX` | `SPLIT_PART` |
| Pad | `printf('%05d', x)` | `LPAD`, `RPAD` | `LPAD`, `RPAD` |
| Ulta karna | ✗ | `REVERSE` | `REVERSE` |

`INSTR(s, sub)` aur `LOCATE(sub, s)` mein arguments **ulte order** mein hain. Ek MySQL query mein dono dikh jaayein toh confuse mat hona.

::: warn
**MySQL ka `LENGTH` bytes ginta hai, characters nahi.** UTF-8 mein `LENGTH('José')` = 5 (é do bytes ka hai), `CHAR_LENGTH('José')` = 4. Hindi ya Tamil naam ho toh farak aur bada hai, kyunki un scripts ka har character 3 bytes ka hai. "Naam 50 characters se lamba nahi hona chahiye" jaisa validation MySQL mein `CHAR_LENGTH` se karo. SQLite aur Postgres ka `LENGTH` characters ginta hai; bytes ke liye `OCTET_LENGTH`.
:::

## Date & time

### SQLite mein date sirf TEXT hai

MySQL aur Postgres mein `DATE` aur `TIMESTAMP` asli types hain. SQLite mein **koi date type nahi**: hamare schemas mein `hire_date TEXT` hai aur value `'2019-07-01'`. Date functions is text ko date ki tarah padhte hain.

Yeh chalta isliye hai kyunki ISO format `YYYY-MM-DD` zero-padded hai aur saal → month → din order mein hai, toh text ka order aur date ka order same ho jaata hai. Chapter 1 se `hire_date >= '2021-01-01'` isi wajah se chal raha hai. Data `'15/03/2021'` (DD/MM/YYYY) mein hota toh `'15/03/2021' > '01/12/2024'` TRUE aata, aur sorting, BETWEEN, date functions sab toot jaate. Aisa data mile toh pehle ISO mein badlo: SQLite mein `SUBSTR` se tukde jod ke, MySQL mein `STR_TO_DATE(s, '%d/%m/%Y')`, Postgres mein `TO_DATE(s, 'DD/MM/YYYY')`.

SQLite ke date functions: `date(value, modifiers...)` → `'YYYY-MM-DD'`, `datetime(...)` → `'YYYY-MM-DD HH:MM:SS'`, `strftime(format, value, ...)` → jo format chahiye, `julianday(value)` → din ka number (decimal).

### strftime: date ke parts nikaalna

```sql
SELECT hire_date,
       strftime('%Y', hire_date)    AS yr,
       strftime('%m', hire_date)    AS mon,
       strftime('%d', hire_date)    AS dy,
       strftime('%w', hire_date)    AS weekday_num,
       strftime('%j', hire_date)    AS day_of_year,
       strftime('%Y-%m', hire_date) AS year_month
FROM employees
WHERE emp_id = 7;
```

| hire_date | yr | mon | dy | weekday_num | day_of_year | year_month |
|---|---|---|---|---|---|---|
| 2019-07-01 | 2019 | 07 | 01 | 1 | 182 | 2019-07 |

Format codes: `%Y` saal, `%m` month (01–12), `%d` din, `%w` hafte ka din (0 = Sunday ... 6 = Saturday), `%u` (1 = Monday ... 7 = Sunday, naye versions mein), `%j` saal ka kaunsa din, `%H:%M:%S` time.

::: warn
**strftime TEXT lautata hai.** `WHERE strftime('%Y', hire_date) = 2021` SQLite mein **0 rows** deta hai, jabki 2021 mein 4 log join hue the: text `'2021'` aur number `2021` barabar nahi maane jaate. Ya toh text se compare karo (`= '2021'`), ya number banao: `CAST(strftime('%Y', hire_date) AS INTEGER) = 2021`. Month pe aur dhyan: `strftime('%m', ...)` `'07'` deta hai, `'7'` nahi. MySQL ka `YEAR(d)` aur Postgres ka `EXTRACT` number dete hain, wahan yeh trap nahi hai.
:::

### Date arithmetic: modifiers

SQLite mein date pe din-mahine jodna ya ghataana **modifiers** se hota hai, jo left se right lagte hain:

```sql
SELECT first_name,
       hire_date,
       date(hire_date, '+6 months')                            AS probation_end,
       date(hire_date, 'start of month')                       AS month_start,
       date(hire_date, 'start of month', '+1 month', '-1 day') AS month_end
FROM employees
WHERE hire_date >= '2024-01-01'
ORDER BY hire_date;
```

| first_name | hire_date | probation_end | month_start | month_end |
|---|---|---|---|---|
| Farhan | 2024-01-08 | 2024-07-08 | 2024-01-01 | 2024-01-31 |
| Diya | 2024-07-15 | 2025-01-15 | 2024-07-01 | 2024-07-31 |

`month_end` ki recipe padho: month ki pehli date pe jao, ek month aage, ek din peeche. Leap year apne aap handle hota hai: `date('2024-02-10', 'start of month', '+1 month', '-1 day')` = `'2024-02-29'`. Common modifiers: `'+N days'`, `'-N months'`, `'+N years'`, `'start of month'`, `'start of year'`.

::: warn
**Month-end overflow.** `date('2025-01-31', '+1 month')` SQLite mein `'2025-03-03'` deta hai: 31 February exist nahi karta, toh extra din March mein chale gaye. MySQL (`DATE_ADD('2025-01-31', INTERVAL 1 MONTH)`) aur Postgres (`DATE '2025-01-31' + INTERVAL '1 month'`) dono 28 February dete hain, month ke last din pe rok ke. Naye SQLite mein `'floor'` modifier MySQL jaisa result deta hai: `date('2025-01-31', '+1 month', 'floor')` = `'2025-02-28'`. Billing cycle aur subscription renewal mein yeh bug asli paisa kha jaata hai.
:::

### Do dates ke beech kitne din

SQLite ka `julianday()` har date ko ek continuous din-number mein badalta hai. Do julianday ka farak = beech ke din.

```sql
SELECT project_name,
       start_date,
       end_date,
       CAST(julianday(COALESCE(end_date, '2025-03-31')) - julianday(start_date) AS INTEGER) AS days_run
FROM projects
WHERE project_id IN (2, 4, 7);
```

| project_name | start_date | end_date | days_run |
|---|---|---|---|
| Mobile App v2 | 2023-06-01 | 2024-03-31 | 304 |
| Diwali Campaign | 2024-09-01 | 2024-11-15 | 75 |
| Data Platform | 2025-01-10 | NULL | 80 |

Ek query mein teen lessons. `julianday` ka farak REAL hota hai (`304.0`), isliye `CAST(... AS INTEGER)`. Data Platform abhi chal raha hai (`end_date` NULL), toh COALESCE ne use reference date de di; bina COALESCE ke `days_run` NULL hota. Aur reference date fixed hai, `date('now')` nahi, taaki answer kal bhi same aaye. Real query mein wahan `CURRENT_DATE` hoga. Timestamps pe `(julianday(t2) - julianday(t1)) * 24` ghante deta hai.

Baaki DBs mein:

- **MySQL**: `DATEDIFF(later, earlier)`. Order yaad rakho: badi date pehle.
- **SQL Server**: `DATEDIFF(day, earlier, later)`. Unit pehle, aur dates ka order MySQL ka ulta. Interview mein yeh mix-up bahut common hai.
- **PostgreSQL**: `end_date - start_date` seedha integer din deta hai (jab dono `DATE` type hon).

### Poore saal: age aur tenure

"Kitne saal se company mein hai?" Naive tareeka: `days / 365`. Rajesh ki hire date `2015-04-01` hai, reference `2025-03-31`: 3652 din, aur `3652 / 365` = **10**. Lekin uski 10th anniversary agle din (1 April) hai; abhi sirf **9** poore saal hue hain. Beech ke leap days (2016, 2020, 2024) ne extra din jod diye. Doosra naive tareeka, sirf saal ghataana (2025 − 2015 = 10), bhi galat hai: anniversary aayi ya nahi, yeh check hi nahi kiya.

Sahi logic wahi hai jo age nikaalne mein lagta hai: saalon ka farak, aur agar is saal anniversary abhi nahi aayi toh 1 kam.

```sql
SELECT first_name,
       hire_date,
       CAST(strftime('%Y', '2025-03-31') AS INTEGER)
         - CAST(strftime('%Y', hire_date) AS INTEGER)
         - CASE WHEN strftime('%m-%d', hire_date) > strftime('%m-%d', '2025-03-31')
                THEN 1 ELSE 0 END AS full_years
FROM employees
WHERE emp_id IN (1, 2);
```

Rajesh: 2025 − 2015 = 10, aur `'04-01' > '03-31'`, yaani anniversary baaki hai, toh 9. Priya (`2016-06-15`): 9 − 1 = 8. `'MM-DD'` ka text comparison isliye sahi chalta hai kyunki dono zero-padded hain.

MySQL mein `TIMESTAMPDIFF(YEAR, hire_date, '2025-03-31')` yahi karta hai: sirf poore saal ginta hai. Postgres mein `EXTRACT(YEAR FROM AGE(DATE '2025-03-31', hire_date))`, jahan `AGE` ek interval deta hai jaise `9 years 11 mons 30 days`.

### Month buckets aur month-over-month reports

MoM report ka pehla step: har date ko uske month ki ek key mein badlo, phir GROUP BY.

```sql
SELECT date(o.order_date, 'start of month')  AS month_start,
       COUNT(DISTINCT o.order_id)            AS orders,
       SUM(oi.quantity * oi.unit_price)      AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id = o.order_id
WHERE o.status <> 'cancelled'
  AND o.order_date >= '2024-10-01'
GROUP BY date(o.order_date, 'start of month')
ORDER BY month_start;
```

| month_start | orders | revenue |
|---|---|---|
| 2024-10-01 | 3 | 261196 |
| 2024-11-01 | 2 | 6494 |
| 2024-12-01 | 1 | 3297 |
| 2025-01-01 | 2 | 23497 |
| 2025-02-01 | 3 | 79095 |
| 2025-03-01 | 2 | 12096 |

- `strftime('%Y-%m', d)` (`'2024-10'`) label ke liye achha hai. `date(d, 'start of month')` (`'2024-10-01'`) ek **asli date** rehti hai, toh aage date arithmetic aur joins mein kaam aati hai. Postgres ka `DATE_TRUNC('month', d)` yahi karta hai.
- Sirf `strftime('%m', d)` pe group mat karo: January 2024 aur January 2025 ek hi bucket mein mil jaayenge. Month key mein **saal hamesha** ho.
- Jis month mein ek bhi order nahi, uski row aayegi hi nahi (chapter 2 ka missing months trap). Pichhle month se compare karna (`LAG`) [chapter 9](#/topic/sql-09) mein.

### Hafte ka din: har DB ki apni ginti

| Expression | Sunday | Monday | Saturday |
|---|---|---|---|
| SQLite `strftime('%w', d)` (text) | `'0'` | `'1'` | `'6'` |
| SQLite `strftime('%u', d)` (text) | `'7'` | `'1'` | `'6'` |
| MySQL `DAYOFWEEK(d)` | 1 | 2 | 7 |
| MySQL `WEEKDAY(d)` | 6 | 0 | 5 |
| PostgreSQL `EXTRACT(DOW FROM d)` | 0 | 1 | 6 |
| PostgreSQL `EXTRACT(ISODOW FROM d)` | 7 | 1 | 6 |

"Day 1" teen DBs mein teen alag din hai. Isliye number pe bharosa mat karo, ho sake toh naam se kaam lo: MySQL `DAYNAME(d)` (`'Monday'`), Postgres `TO_CHAR(d, 'Dy')` (`'Mon'`). SQLite mein naam ka function nahi hai, toh simple CASE: `CASE strftime('%w', d) WHEN '0' THEN 'Sun' WHEN '1' THEN 'Mon' ... END`. `'0'` quotes mein hai, kyunki strftime text deta hai.

India aur ISO reports mein hafta Monday se shuru hota hai. Sunday = 0 wale numbering mein Monday-first sort ki trick: `(day_num + 6) % 7`. Monday (1) → 0, Sunday (0) → 6.

### Date functions: dialect table

| Kaam | SQLite | MySQL | PostgreSQL |
|---|---|---|---|
| Aaj ki date | `date('now')` (UTC) | `CURDATE()` | `CURRENT_DATE` |
| Year (number) | `CAST(strftime('%Y', d) AS INTEGER)` | `YEAR(d)` | `EXTRACT(YEAR FROM d)` |
| Month (number) | `CAST(strftime('%m', d) AS INTEGER)` | `MONTH(d)` | `EXTRACT(MONTH FROM d)` |
| `'2024-07'` label | `strftime('%Y-%m', d)` | `DATE_FORMAT(d, '%Y-%m')` | `TO_CHAR(d, 'YYYY-MM')` |
| Month ki pehli date | `date(d, 'start of month')` | `DATE_FORMAT(d, '%Y-%m-01')` | `DATE_TRUNC('month', d)` (timestamp deta hai) |
| Month ki aakhri date | `date(d, 'start of month', '+1 month', '-1 day')` | `LAST_DAY(d)` | `(DATE_TRUNC('month', d) + INTERVAL '1 month - 1 day')::date` |
| 7 din baad | `date(d, '+7 days')` | `DATE_ADD(d, INTERVAL 7 DAY)` | `d + 7` ya `d + INTERVAL '7 days'` |
| 1 month baad | `date(d, '+1 month')` (overflow!) | `d + INTERVAL 1 MONTH` | `d + INTERVAL '1 month'` |
| Din ka farak | `julianday(b) - julianday(a)` | `DATEDIFF(b, a)` | `b - a` |
| Poore saal | year diff − anniversary check | `TIMESTAMPDIFF(YEAR, a, b)` | `EXTRACT(YEAR FROM AGE(b, a))` |
| Hafte ka din | `strftime('%w', d)` (0 = Sun) | `DAYOFWEEK(d)` (1 = Sun) | `EXTRACT(DOW FROM d)` (0 = Sun) |
| Text se date | ISO text hi date hai | `STR_TO_DATE(s, '%d/%m/%Y')` | `TO_DATE(s, 'DD/MM/YYYY')` |

::: tip
SQLite ka `date('now')` **UTC** date deta hai. IST mein raat 12 se subah 5:30 tak yeh "kal" ki date hogi. Local time ke liye `date('now', 'localtime')`. "Aaj ke orders" jaisi report mein timezone ki galti orders ko galat din mein daal deti hai; interview mein yeh ek line bolna maturity dikhata hai.
:::

## Type casting aur division

`CAST(value AS type)` se type badalte hain (SQLite types: `INTEGER`, `REAL`, `TEXT`, `NUMERIC`).

- **Integer division** ([chapter 1](#/topic/sql-01)): SQLite aur Postgres mein `7 / 2` = 3, MySQL mein `3.5000` (integer division ke liye `DIV`). Fix: `* 1.0` ya `CAST(x AS REAL)`. Kabhi yeh kaam ka bhi hai: quarter = `(month + 2) / 3` (month 7 → 9 / 3 = 3).
- **Integer mein CAST**: SQLite decimal kaat deta hai (`CAST(3.9 AS INTEGER)` = 3), Postgres round karta hai (`3.9::int` = 4), MySQL bhi (`CAST(3.9 AS SIGNED)` = 4). "Neeche ki taraf" chahiye toh MySQL / Postgres mein `FLOOR(x)`.
- **Text vs number**: SQLite mein `'1' = 1` FALSE hai (wahi strftime wala trap). Compare se pehle dono taraf same type lao.

## Interview angle

**1. Salary bands, tiers, slabs.** Strict condition pehle, boundaries (`>=` vs `>`) clarify karo, ELSE mat bhoolo. Follow-up "bands baar-baar badalte hain": [chapter 3](#/topic/sql-03) wali `salary_bands` table + non-equi join, taaki band badalna data change ho, code change nahi.

**2. Pivot reports.** "Har month aur country ke liye kitne transactions approve hue, kitna amount" (LeetCode ka *Monthly Transactions I* isi shape ka hai) = month key se GROUP BY + har column ke liye `SUM(CASE ...)`.

**3. Data cleaning.** `LOWER(TRIM(email))` se normalize, `NULLIF(TRIM(x), '')` se blank ko NULL, `COALESCE` se default. "Duplicate customers" mein pehle normalize, phir GROUP BY.

**4. Days between events.** "Signup se pehle order tak kitne din" = LEFT JOIN + `MIN(order_date)` + date difference, aur "kabhi order nahi kiya" ka NULL alag bucket mein (exercise 14). "Consecutive days" aur "logins ke beech gap" window functions se ([chapter 9](#/topic/sql-09)).

**5. Month-over-month aur ratios.** Month key mein saal zaroor ho; har division mein `NULLIF(denominator, 0)` aur `* 1.0`.

::: interview
Is chapter ke kisi bhi sawaal mein pehle poochho: **"Kaunsa database?"** CASE, COALESCE aur NULLIF har jagah same hain, lekin dates aur strings mein MySQL, Postgres aur SQL Server teeno alag hain. Function ka exact naam yaad na aaye toh logic bolo: "MySQL mein iske liye DATEDIFF hai, argument order main confirm kar lunga; logic yeh hai..." Interviewer function ke naam se zyada NULL, divide-by-zero aur boundary cases pe dhyan deta hai.
:::

Exercises ke baad [LeetCode SQL 50](#/topic/sql-lc50) ka "Advanced String Functions / Regex / Clause" group shuru kar sakte ho. "Basic Joins" aur "Basic Aggregate Functions" ke jo questions dates ya CASE ki wajah se ruke the, woh bhi ab ho jaayenge.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
Ek jagah saare differences (string aur date ki detailed tables upar hain):

| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| Do-branch if | `IIF(c, a, b)` | `IF(c, a, b)` | sirf `CASE` |
| NULL default | `COALESCE`, `IFNULL` | `COALESCE`, `IFNULL` | sirf `COALESCE` |
| `x / 0` | NULL | NULL + warning | error |
| `'a' \|\| NULL` | NULL | `\|\|` = OR | NULL |
| `CONCAT('a', NULL)` | `'a'` | NULL | `'a'` |
| ORDER BY ASC mein NULL | pehle | pehle | aakhir mein |
| `NULLS FIRST / LAST` | ✓ | ✗ | ✓ |
| Null-safe equal | `IS`, `IS NOT DISTINCT FROM` | `<=>` | `IS NOT DISTINCT FROM` |
| `LENGTH('é')` | 1 (characters) | 2 (bytes) | 1 (characters) |
| Regex | ✗ (playground mein) | `REGEXP` | `~`, `~*` |
| Date type | TEXT (`'YYYY-MM-DD'`) | `DATE`, `DATETIME` | `DATE`, `TIMESTAMP` |
| `7 / 2` | 3 | 3.5000 | 3 |
| Decimal → integer cast | truncate (3.9 → 3) | round (→ 4) | round (→ 4) |

CASE ka logic, COALESCE, NULLIF aur three-valued logic SQL standard hain: har DB mein same.
:::

## Quick recap

- CASE ek expression hai: SELECT, ORDER BY, GROUP BY, aggregates ke andar, kahin bhi. Pehla TRUE WHEN jeetta hai (strict conditions pehle), ELSE nahi toh NULL, aur `CASE x WHEN NULL` kabhi match nahi karta.
- Pivot = GROUP BY + har column ke liye `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`.
- `COALESCE(a, b, ...)` pehli non-NULL deta hai; IFNULL / ISNULL / NVL ki jagah yahi. `NULLIF(a, b)` barabar ho toh NULL; har division mein `/ NULLIF(d, 0)`.
- `||` aur MySQL `CONCAT` NULL pe NULL, `CONCAT_WS` NULL skip karta hai. NULL ka sort order DB pe depend karta hai. Null-safe equality: `IS NOT DISTINCT FROM` / `IS` / `<=>`.
- Strings: `SUBSTR` 1-based, `INSTR` na mile toh 0, NULL in → NULL out. Email split: `SUBSTR` + `INSTR` / `SUBSTRING_INDEX` / `SPLIT_PART`. MySQL `LENGTH` bytes ginta hai.
- SQLite dates ISO TEXT hain, `strftime` text deta hai. Modifiers se arithmetic, `julianday` se din, month-end overflow pe dhyan. Poore saal = saalon ka farak − (anniversary baaki ho toh 1).
- Hafte ke din ki numbering har DB mein alag; Monday-first ke liye `(w + 6) % 7`.

Ab neeche ke 14 exercises: 1, 3, 5 aur 7–12 `company` pe, aur 2, 4, 6, 13, 14 `shop` pe. Har query likhne se pehle ek sawaal: "Yahan NULL aaya toh kya hoga?"

::: sql sql-05-01
@schema company
@prompt
Engineering (`dept_id = 1`) ke har employee ko salary band do:

- `'L3'`: salary 150000 ya usse zyada
- `'L2'`: salary 100000 ya zyada, lekin 150000 se kam
- `'L1'`: baaki sab (100000 se kam)

Columns, isi order mein: `emp_id`, `first_name`, `salary`, `band`.

Sort: `salary` descending, tie ho toh `emp_id` ascending.

Anjali ki salary exactly 100000 hai: woh kis band mein jaayegi? Likhne ke baad WHENs ka order ulta karke bhi chala ke dekho.
@hint
Searched CASE: `CASE WHEN salary >= 150000 THEN 'L3' WHEN ... ELSE 'L1' END AS band`. Sabse strict condition pehle.
@solution
SELECT emp_id,
       first_name,
       salary,
       CASE
         WHEN salary >= 150000 THEN 'L3'
         WHEN salary >= 100000 THEN 'L2'
         ELSE 'L1'
       END AS band
FROM employees
WHERE dept_id = 1
ORDER BY salary DESC, emp_id ASC;
:::

::: sql sql-05-02
@schema shop
@prompt
Ab `shop` database. Support team ka dashboard 1 October 2024 se aaye orders dikhata hai (`order_date >= '2024-10-01'`). Unhe alphabetical order nahi, **kaam ka order** chahiye:

1. `pending` (sabse upar, inpe action chahiye)
2. `shipped`
3. `delivered`
4. `returned`
5. `cancelled` (sabse neeche)

Same status ke andar purana order pehle (`order_date` ascending), phir bhi tie ho toh `order_id` ascending.

Columns, isi order mein: `order_id`, `customer_id`, `order_date`, `status`.

Pehle seedha `ORDER BY status` try karo: `cancelled` sabse upar kyun aa gaya?
@hint
ORDER BY mein CASE har status ko ek number deta hai: `CASE status WHEN 'pending' THEN 1 WHEN 'shipped' THEN 2 ... END`. Uske baad `order_date`, phir `order_id`.
@solution
SELECT order_id, customer_id, order_date, status
FROM orders
WHERE order_date >= '2024-10-01'
ORDER BY CASE status
           WHEN 'pending'   THEN 1
           WHEN 'shipped'   THEN 2
           WHEN 'delivered' THEN 3
           WHEN 'returned'  THEN 4
           WHEN 'cancelled' THEN 5
           ELSE 6
         END,
         order_date ASC,
         order_id ASC;
:::

::: sql sql-05-03
@schema company
@prompt
Wapas `company`. HR ko har department ka summary chahiye, **ek hi query** mein. **Saare 7 departments** aane chahiye, Legal bhi (jisme koi employee nahi).

Columns, isi order mein:

1. `dept_name`
2. `headcount`: department mein kitne employees
3. `women`: kitne employees ka `gender = 'F'`
4. `with_bonus`: kitno ka `bonus` NULL nahi hai
5. `recent_hires`: kitne log `2021-01-01` ya uske baad join hue

Legal ki row mein saare counts **0** hone chahiye: na NULL, na 1.

Sort: `dept_name` ascending.
@hint
`departments LEFT JOIN employees`, `GROUP BY d.dept_id, d.dept_name`. Har count ke liye `SUM(CASE WHEN ... THEN 1 ELSE 0 END)`. `headcount` ke liye `COUNT(*)` nahi, `COUNT(e.emp_id)` (chapter 3 ka trap). ELSE bhoole toh Legal pe kya aayega?
@solution
SELECT d.dept_name,
       COUNT(e.emp_id)                                              AS headcount,
       SUM(CASE WHEN e.gender = 'F' THEN 1 ELSE 0 END)              AS women,
       SUM(CASE WHEN e.bonus IS NOT NULL THEN 1 ELSE 0 END)         AS with_bonus,
       SUM(CASE WHEN e.hire_date >= '2021-01-01' THEN 1 ELSE 0 END) AS recent_hires
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
GROUP BY d.dept_id, d.dept_name
ORDER BY d.dept_name;
:::

::: sql sql-05-04
@schema shop
@prompt
`shop` pe wapas. Finance ko payment method ke hisaab se orders ka **pivot** chahiye: har payment method ki ek row, aur har status ka ek column.

Columns, isi order mein:

1. `payment_method`
2. `total_orders`: us method ke saare orders (har status ke)
3. `delivered`
4. `shipped`
5. `pending`
6. `returned`
7. `cancelled`

Columns 3–7 us status wale orders ki ginti hain. Jis status ka koi order nahi, wahan 0.

Sort: `total_orders` descending, tie ho toh `payment_method` ascending.
@hint
`GROUP BY payment_method`, aur har status ke liye ek `SUM(CASE WHEN status = '...' THEN 1 ELSE 0 END)`. Self-check: har row mein columns 3–7 ka jod `total_orders` ke barabar hona chahiye.
@solution
SELECT payment_method,
       COUNT(*)                                               AS total_orders,
       SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END)  AS delivered,
       SUM(CASE WHEN status = 'shipped'   THEN 1 ELSE 0 END)  AS shipped,
       SUM(CASE WHEN status = 'pending'   THEN 1 ELSE 0 END)  AS pending,
       SUM(CASE WHEN status = 'returned'  THEN 1 ELSE 0 END)  AS returned,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END)  AS cancelled
FROM orders
GROUP BY payment_method
ORDER BY total_orders DESC, payment_method ASC;
:::

::: sql sql-05-05
@schema company
@prompt
`company` pe. Engineering (`dept_id = 1`) ki bonus list payroll software mein upload honi hai, aur software NULL accept nahi karta. Jinka `bonus` NULL hai, unke liye **0** dikhao.

Columns, isi order mein: `emp_id`, `first_name`, `bonus` (NULL ki jagah 0).

Sort: `bonus` descending (0 wale sabse neeche), tie ho toh `emp_id` ascending.
@hint
`COALESCE(bonus, 0) AS bonus`. Sort mein bhi wahi expression (ya alias).
@ordered true
@solution
SELECT emp_id,
       first_name,
       COALESCE(bonus, 0) AS bonus
FROM employees
WHERE dept_id = 1
ORDER BY COALESCE(bonus, 0) DESC, emp_id ASC;
:::

::: sql sql-05-06
@schema shop
@prompt
`shop` pe. Inventory team **restock** ki priority decide kar rahi hai. Har product ke liye ek ratio chahiye: ab tak kitne units bike, abhi ke stock ke mukaable.

`sold_per_stock` = units sold ÷ current `stock`.

- Units sold = `order_items.quantity` ka total, sirf un orders se jinka `status` `'cancelled'` **nahi** hai.
- Sirf Fashion ki sub-categories: Men aur Women (`category_id` 6 aur 7). Jo product kabhi (non-cancelled order mein) bika nahi, woh nahi aayega.
- Ratio decimal mein, `ROUND(..., 2)`. Integer division se sab 0 aayega, dhyan rakhna.
- Jis product ka stock 0 hai, uska ratio **NULL** aana chahiye. SQLite `x / 0` pe chupchaap NULL de deta hai, lekin Postgres poori query error se gira deta hai. Query aisi likho jo Postgres pe bhi chale.

Columns, isi order mein: `product_id`, `product_name`, `stock`, `units_sold`, `sold_per_stock`.

Sort: `product_id` ascending.
@hint
`products JOIN order_items JOIN orders`, `GROUP BY p.product_id, p.product_name, p.stock`. Ratio: `ROUND(SUM(oi.quantity) * 1.0 / NULLIF(p.stock, 0), 2)`.
@solution
SELECT p.product_id,
       p.product_name,
       p.stock,
       SUM(oi.quantity)                                        AS units_sold,
       ROUND(SUM(oi.quantity) * 1.0 / NULLIF(p.stock, 0), 2)  AS sold_per_stock
FROM products p
JOIN order_items oi ON oi.product_id = p.product_id
JOIN orders o       ON o.order_id    = oi.order_id
WHERE o.status <> 'cancelled'
  AND p.category_id IN (6, 7)
GROUP BY p.product_id, p.product_name, p.stock
ORDER BY p.product_id;
:::

::: sql sql-05-07
@schema company
@prompt
Wapas `company`, aur ab yahan se exercise 12 tak yahi database. Leadership ko **total compensation** (`salary + bonus`) ke hisaab se top 5 employees chahiye. Jinka bonus NULL hai, unka bonus 0 maano (unki total compensation sirf salary hai).

Columns, isi order mein:

1. `emp_id`
2. `first_name`
3. `salary`
4. `bonus`: jaisa table mein hai (NULL ho toh NULL hi dikhao)
5. `total_comp`: salary + bonus, NULL bonus = 0

Sort: `total_comp` descending, tie ho toh `emp_id` ascending. Sirf pehli 5 rows.

Pehle seedha `salary + bonus` se likh ke chalao: CFO (Vikram, salary 200000) kahan gaya?
@hint
`salary + COALESCE(bonus, 0) AS total_comp`, phir `ORDER BY total_comp DESC, emp_id LIMIT 5`. Chauthe column mein `bonus` raw chahiye, use COALESCE mat karna.
@solution
SELECT emp_id,
       first_name,
       salary,
       bonus,
       salary + COALESCE(bonus, 0) AS total_comp
FROM employees
ORDER BY total_comp DESC, emp_id ASC
LIMIT 5;
:::

::: sql sql-05-08
@schema company
@prompt
Naye ID-card printer pe ek line mein sirf 12 characters fit hote hain. Un employees ki list nikaalo jinka poora naam (`first_name`, ek space, `last_name`) **12 characters se lamba** hai, taaki unke cards alag format mein chhapein.

Columns, isi order mein:

1. `emp_id`
2. `badge_name`: last name CAPITAL mein, phir comma aur space, phir first name jaisa hai. Jaise `'KUMAR, Rajesh'`
3. `login`: first name, dot, last name, sab small letters mein. Jaise `'rajesh.kumar'`
4. `name_length`: `first_name || ' ' || last_name` ki length

Sort: `name_length` descending, tie ho toh `emp_id` ascending.
@hint
`UPPER(last_name) || ', ' || first_name`, `LOWER(first_name || '.' || last_name)`, `LENGTH(first_name || ' ' || last_name)`. WHERE mein wahi LENGTH expression `> 12`.
@solution
SELECT emp_id,
       UPPER(last_name) || ', ' || first_name  AS badge_name,
       LOWER(first_name || '.' || last_name)   AS login,
       LENGTH(first_name || ' ' || last_name)  AS name_length
FROM employees
WHERE LENGTH(first_name || ' ' || last_name) > 12
ORDER BY name_length DESC, emp_id ASC;
:::

::: sql sql-05-09
@schema company
@prompt
IT team jaanna chahti hai ki employees kaunse email providers use kar rahe hain. Har email **domain** (`@` ke baad ka hissa, jaise `acme.in`) pe kitne employees hain?

Jinka email NULL hai, unhe bhi gino: domain ki jagah text `'(no email)'` dikhao.

Columns, isi order mein: `domain`, `employees`.

Sort: `employees` descending, tie ho toh `domain` ascending.
@hint
Domain: `SUBSTR(email, INSTR(email, '@') + 1)`. NULL email pe yeh NULL deta hai, toh bahar `COALESCE(..., '(no email)')`. GROUP BY mein poora expression.
@solution
SELECT COALESCE(SUBSTR(email, INSTR(email, '@') + 1), '(no email)') AS domain,
       COUNT(*)                                                     AS employees
FROM employees
GROUP BY COALESCE(SUBSTR(email, INSTR(email, '@') + 1), '(no email)')
ORDER BY employees DESC, domain ASC;
:::

::: sql sql-05-10
@schema company
@prompt
Pune office ke naye seating chart pe har employee ke naam ke do short forms chahiye. Sirf `city = 'Pune'` wale employees.

Columns, isi order mein:

1. `emp_id`
2. `initials`: first name aur last name ka pehla letter, CAPITAL mein, bina space ya dot ke. Jaise Rajesh Kumar → `'RK'`
3. `short_name`: first name, space, last name ka pehla letter, aur ek dot. Jaise `'Rajesh K.'`

Sort: `emp_id` ascending.
@hint
Pehla letter: `SUBSTR(first_name, 1, 1)`. Jodne ke liye `||`. Initials ko `UPPER(...)` mein lapeto, taaki data mein naam small letters mein ho tab bhi sahi aaye.
@solution
SELECT emp_id,
       UPPER(SUBSTR(first_name, 1, 1) || SUBSTR(last_name, 1, 1)) AS initials,
       first_name || ' ' || SUBSTR(last_name, 1, 1) || '.'        AS short_name
FROM employees
WHERE city = 'Pune'
ORDER BY emp_id;
:::

::: sql sql-05-11
@schema company
@prompt
HR ka hiring dashboard 2022 ya uske baad join karne walon (`hire_date >= '2022-01-01'`) ko year, month aur quarter mein todta hai.

Columns, isi order mein:

1. `emp_id`
2. `first_name`
3. `hire_year`: number, jaise `2022`
4. `hire_month`: number 1 se 12, jaise `6`
5. `hire_quarter`: number 1 se 4 (Jan–Mar = 1, Apr–Jun = 2, Jul–Sep = 3, Oct–Dec = 4)

Sort: `hire_date` ascending, tie ho toh `emp_id` ascending.
@hint
`CAST(strftime('%Y', hire_date) AS INTEGER)`, aur `%m` ke saath bhi wahi. Quarter: `(month + 2) / 3`; yahan integer division hi chahiye.
@solution
SELECT emp_id,
       first_name,
       CAST(strftime('%Y', hire_date) AS INTEGER)           AS hire_year,
       CAST(strftime('%m', hire_date) AS INTEGER)           AS hire_month,
       (CAST(strftime('%m', hire_date) AS INTEGER) + 2) / 3 AS hire_quarter
FROM employees
WHERE hire_date >= '2022-01-01'
ORDER BY hire_date ASC, emp_id ASC;
:::

::: sql sql-05-12
@schema company
@prompt
Long-service awards ke liye HR ko 2019 se **pehle** join karne walon (`hire_date < '2019-01-01'`) ka tenure chahiye, **31 March 2025** (`'2025-03-31'`) ke hisaab se. `date('now')` mat use karo, warna answer roz badlega.

Columns, isi order mein:

1. `emp_id`
2. `first_name`
3. `hire_date`
4. `tenure_days`: hire date se 2025-03-31 tak kitne din (integer)
5. `tenure_years`: kitne **poore** saal hue. Saal tabhi poora maano jab us saal ki anniversary (same month-day) 2025-03-31 tak aa chuki ho.

Sort: `tenure_days` descending, tie ho toh `emp_id` ascending.

Check: Rajesh (`2015-04-01`) ke 3652 din hue hain, lekin uski 10th anniversary 1 April ko hai, toh `tenure_years` = 9. `tenure_days / 365` kya deta hai?
@hint
Din: `CAST(julianday('2025-03-31') - julianday(hire_date) AS INTEGER)`. Saal: saalon ka farak, minus 1 agar `strftime('%m-%d', hire_date)` reference ke `'03-31'` se bada hai (CASE se).
@solution
SELECT emp_id,
       first_name,
       hire_date,
       CAST(julianday('2025-03-31') - julianday(hire_date) AS INTEGER) AS tenure_days,
       CAST(strftime('%Y', '2025-03-31') AS INTEGER)
         - CAST(strftime('%Y', hire_date) AS INTEGER)
         - CASE WHEN strftime('%m-%d', hire_date) > strftime('%m-%d', '2025-03-31')
                THEN 1 ELSE 0 END                                     AS tenure_years
FROM employees
WHERE hire_date < '2019-01-01'
ORDER BY tenure_days DESC, emp_id ASC;
:::

::: sql sql-05-13
@schema shop
@prompt
Aakhri do exercises `shop` pe. Marketing jaanna chahti hai ki log **hafte ke kis din** zyada order karte hain. Cancelled orders mat gino.

Columns, isi order mein:

1. `day_name`: 3-letter English naam: `'Mon'`, `'Tue'`, `'Wed'`, `'Thu'`, `'Fri'`, `'Sat'`, `'Sun'`
2. `orders`: us din ke non-cancelled orders

Sort: **Monday se Sunday** (Mon pehle, Sun aakhir mein). Jis din ka koi order nahi, uski row nahi aayegi.

SQLite ka `strftime('%w', d)` Sunday ko 0 deta hai, toh seedha uspe sort kiya toh Sunday sabse upar aayega.
@hint
`strftime('%w', order_date)` text deta hai: `'0'` = Sunday ... `'6'` = Saturday. Naam ke liye simple CASE. Monday-first sort: day number `n` ho toh `(n + 6) % 7`. Ek derived table mein pehle `CAST(strftime('%w', order_date) AS INTEGER) AS dow` bana lo, phir bahar `GROUP BY dow`.
@ordered true
@solution
SELECT CASE dow
         WHEN 0 THEN 'Sun'
         WHEN 1 THEN 'Mon'
         WHEN 2 THEN 'Tue'
         WHEN 3 THEN 'Wed'
         WHEN 4 THEN 'Thu'
         WHEN 5 THEN 'Fri'
         WHEN 6 THEN 'Sat'
       END      AS day_name,
       COUNT(*) AS orders
FROM (
  SELECT CAST(strftime('%w', order_date) AS INTEGER) AS dow
  FROM orders
  WHERE status <> 'cancelled'
) AS t
GROUP BY dow
ORDER BY (dow + 6) % 7;
:::

::: sql sql-05-14
@schema shop
@prompt
Growth team samajhna chahti hai ki customers signup ke **kitne din baad** pehla order karte hain.

Har customer (saare 12) ke liye:

- **First order** = uska sabse pehla order jo `cancelled` **nahi** hai. Cancelled order ko order nahi maana jaayega.
- `days_to_first_order` = first order ki date − `signup_date`, integer din mein. Kabhi (non-cancelled) order nahi kiya toh NULL.
- `bucket`, in rules se:
  - `'never'`: koi non-cancelled order nahi
  - `'0-30'`: 30 din ya kam
  - `'31-180'`: 31 se 180 din
  - `'181-365'`: 181 se 365 din
  - `'366+'`: 365 din se zyada

Columns, isi order mein: `customer_id`, `name`, `days_to_first_order`, `bucket`.

Sort: `customer_id` ascending.

Do checks: Chirag (customer 3) ka sabse pehla order cancelled hai, toh uska first order 2024-06-30 wala hai. Harsh (8) aur Jay (10) ne kabhi order nahi kiya, phir bhi result mein hain.
@hint
`customers LEFT JOIN orders`, aur cancelled wali condition **ON** mein (WHERE mein daali toh bina order wale customers gayab). `MIN(o.order_date)` se first order, `julianday` se din. Bucket ke CASE mein NULL wala WHEN **sabse pehle**, warna NULL saare comparisons fail karke ELSE (`'366+'`) mein gir jaayega. Derived table mein din ek baar nikaal lo, bahar CASE.
@solution
SELECT customer_id,
       name,
       days_to_first_order,
       CASE
         WHEN days_to_first_order IS NULL THEN 'never'
         WHEN days_to_first_order <= 30   THEN '0-30'
         WHEN days_to_first_order <= 180  THEN '31-180'
         WHEN days_to_first_order <= 365  THEN '181-365'
         ELSE '366+'
       END AS bucket
FROM (
  SELECT c.customer_id,
         c.name,
         CAST(julianday(MIN(o.order_date)) - julianday(c.signup_date) AS INTEGER) AS days_to_first_order
  FROM customers c
  LEFT JOIN orders o
         ON o.customer_id = c.customer_id
        AND o.status <> 'cancelled'
  GROUP BY c.customer_id, c.name, c.signup_date
) AS t
ORDER BY customer_id;
:::

::: quiz
@q `score = 95` ke liye yeh CASE kya dega? `CASE WHEN score >= 40 THEN 'Pass' WHEN score >= 90 THEN 'Distinction' ELSE 'Fail' END`
@options
- `'Distinction'`
- `'Pass'`
- `'Fail'`
- NULL
@answer 2
@explain CASE pehli TRUE condition pe ruk jaata hai. 95 >= 40 TRUE hai, toh `'Pass'` mil gaya aur `>= 90` wala WHEN kabhi check hi nahi hua. Range buckets mein sabse strict condition pehle likho.
:::

::: quiz
@q Rajesh ka `dept_id` NULL hai. `CASE dept_id WHEN NULL THEN 'none' ELSE 'assigned' END` uske liye kya dega?
@options
- `'none'`
- `'assigned'`
- NULL
- Error
@answer 2
@explain Simple CASE andar se `dept_id = NULL` check karta hai, jo UNKNOWN hai, TRUE nahi. Koi WHEN match nahi hua, toh ELSE. NULL check ke liye searched CASE: `CASE WHEN dept_id IS NULL THEN 'none' ... END`.
:::

::: quiz
@q `departments LEFT JOIN employees ... GROUP BY dept_id` mein Legal ka koi employee nahi hai. Legal ki row mein `SUM(CASE WHEN e.gender = 'F' THEN 1 END)` kya dega?
@options
- 0
- 1
- NULL
- Error
@answer 3
@explain Legal ki ek hi (NULL-extended) row hai, `e.gender` NULL hai, condition TRUE nahi hui, aur ELSE nahi hai toh CASE NULL deta hai. Sirf NULLs ka SUM = NULL. `ELSE 0` likhte toh 0 aata.
:::

::: quiz
@q `SELECT COALESCE(NULL, NULLIF(5, 5), 0, 7);` ka result?
@options
- NULL
- 5
- 0
- 7
@answer 3
@explain `NULLIF(5, 5)` = NULL (dono barabar hain). COALESCE left se pehli non-NULL dhoondhta hai: NULL, NULL, phir 0. Wahin ruk gaya, 7 tak gaya hi nahi.
:::

::: quiz
@q PostgreSQL mein `SELECT day, orders / visits FROM daily_stats;` chalaya, aur ek din `visits = 0` hai. Kya hoga?
@options
- Us row mein NULL aayega
- Us row mein 0 aayega
- Poori query `division by zero` error se fail hogi
- Woh row result se hat jaayegi
@answer 3
@explain Postgres (aur SQL Server) divide by zero pe error deta hai. SQLite aur MySQL NULL de dete hain, isliye playground mein yeh bug dikhta nahi. Fix: `orders * 1.0 / NULLIF(visits, 0)`.
:::

::: quiz
@q MySQL mein `SELECT CONCAT('Kavya', ' ', NULL);` kya dega?
@options
- `'Kavya '`
- `'Kavya'`
- NULL
- Error
@answer 3
@explain MySQL ka CONCAT kisi bhi NULL argument pe poora NULL deta hai. Postgres ka CONCAT NULL ko ignore karta hai (`'Kavya '`). NULL skip karna hai toh `CONCAT_WS(' ', 'Kavya', NULL)` ya `COALESCE`.
:::

::: quiz
@q `company` mein 2021 mein 4 log join hue. SQLite mein `SELECT COUNT(*) FROM employees WHERE strftime('%Y', hire_date) = 2021;` kya dega?
@options
- 4
- 0
- 28
- Error
@answer 2
@explain `strftime` TEXT lautata hai (`'2021'`), aur SQLite text `'2021'` ko number `2021` ke barabar nahi maanta. Isliye 0 rows. `= '2021'` likho, ya `CAST(strftime('%Y', hire_date) AS INTEGER) = 2021`.
:::

::: quiz
@q `2025-03-31` Monday tha. MySQL mein `DAYOFWEEK('2025-03-31')` kya dega?
@options
- 0
- 1
- 2
- 7
@answer 3
@explain MySQL ka DAYOFWEEK Sunday = 1 se shuru hota hai, toh Monday = 2. SQLite `strftime('%w')` aur Postgres `EXTRACT(DOW)` Monday ko 1 dete hain, aur MySQL ka `WEEKDAY()` 0. Har DB ki numbering alag hai, isliye naam (`DAYNAME`) zyada safe hai.
:::

::: card
@q Searched CASE aur simple CASE mein kya farak hai? Kab kaunsa use karoge?
@a Searched: `CASE WHEN condition THEN ...`, har WHEN mein poori condition (`>`, `BETWEEN`, `LIKE`, `IS NULL`, AND/OR sab chalta hai). Simple: `CASE col WHEN value THEN ...`, sirf equality, ek hi column ke against. Fixed values ki mapping (status code → label) ke liye simple, ranges aur NULL checks ke liye searched. `CASE col WHEN NULL` kabhi match nahi karta, kyunki andar `col = NULL` hai.
:::

::: card
@q CASE evaluate kaise hota hai? ELSE na likhne pe kya hota hai?
@a Upar se neeche, aur pehli TRUE condition pe ruk jaata hai; baaki WHEN check nahi hote. Isliye range buckets mein strict condition pehle (`>= 150000` phir `>= 80000`). Koi match na ho aur ELSE na ho toh NULL milta hai, error nahi. NULL value comparisons fail karke ELSE mein girti hai, toh NULL ka alag bucket chahiye toh `WHEN x IS NULL` sabse pehle likho. Saare branches ek type ke rakho, warna Postgres error deta hai.
:::

::: card
@q Pivot kya hai? SQL mein rows ko columns mein kaise badloge?
@a Pivot = "lamba" GROUP BY output (har group-value combination ki ek row) ko "chauda" banana (har group ki ek row, har value ka ek column). Conditional aggregation se: `GROUP BY dept` + har column ke liye `SUM(CASE WHEN status = 'x' THEN 1 ELSE 0 END)`. Amounts ke liye THEN mein column. Limitation: columns query mein hardcoded hote hain; dynamic columns ke liye app code mein SQL banate hain ya Postgres ka crosstab. Postgres / SQLite mein `COUNT(*) FILTER (WHERE ...)` bhi chalta hai.
:::

::: card
@q COALESCE, IFNULL, ISNULL aur NVL mein kya farak hai?
@a Kaam ek hi: NULL ki jagah default. COALESCE SQL standard hai, har DB mein chalta hai aur kitne bhi arguments leta hai (pehli non-NULL value). IFNULL(a, b) SQLite aur MySQL mein, ISNULL(a, b) SQL Server mein, NVL(a, b) Oracle mein, sab sirf 2 arguments. Postgres mein sirf COALESCE hai. Trap: MySQL ka ISNULL(a) ek test hai jo 1/0 deta hai. Interview mein COALESCE likho.
:::

::: card
@q NULLIF kya karta hai? Divide by zero kaise handle karoge?
@a `NULLIF(a, b)`: a = b ho toh NULL, warna a. Ratio mein `x / NULLIF(y, 0)`: y zero ho toh denominator NULL ban jaata hai aur result NULL, crash nahi. Bina iske Postgres aur SQL Server error dete hain, MySQL aur SQLite chupchaap NULL. 0 chahiye toh bahar `COALESCE(..., 0)`. Integer division se bachne ke liye `* 1.0` bhi lagao. NULLIF blank strings (`NULLIF(TRIM(x), '')`) aur sentinel values (`-1`) ko NULL banane mein bhi kaam aata hai.
:::

::: card
@q String jodte waqt NULL ka kya hota hai, alag-alag DBs mein?
@a `||` (SQLite, Postgres) mein ek NULL poori string NULL bana deta hai. MySQL mein `||` by default logical OR hai, wahan CONCAT likhte hain, aur MySQL ka CONCAT bhi kisi NULL pe NULL deta hai. Postgres (aur naye SQLite) ka CONCAT NULL ko ignore karta hai. CONCAT_WS teeno mein NULL skip karta hai. Safe tareeka: har nullable part pe COALESCE, ya CONCAT_WS.
:::

::: card
@q ORDER BY mein NULL kahan aata hai? Har DB mein "NULLs last" kaise karoge?
@a SQLite aur MySQL NULL ko sabse chhota maante hain: ASC mein pehle, DESC mein aakhir mein. Postgres aur Oracle sabse bada: ASC mein aakhir, DESC mein pehle. Postgres aur SQLite mein `NULLS FIRST / NULLS LAST` hai, MySQL mein nahi. Portable: `ORDER BY CASE WHEN col IS NULL THEN 1 ELSE 0 END, col DESC`. MySQL shortcut: `ORDER BY col IS NULL, col DESC`.
:::

::: card
@q NULL-safe comparison kya hai, aur kab chahiye?
@a `a = b` mein koi side NULL ho toh UNKNOWN aata hai. NULL-safe comparison NULL = NULL ko TRUE aur NULL vs value ko FALSE maanta hai. Standard / Postgres: `IS NOT DISTINCT FROM` / `IS DISTINCT FROM`; SQLite: `IS` / `IS NOT`; MySQL: `<=>`. Use: change detection (`WHERE old.email IS DISTINCT FROM new.email`, warna NULL se value wale changes miss honge) aur nullable keys match karna.
:::

::: card
@q Email se domain kaise nikaaloge? SQLite, MySQL aur Postgres mein.
@a SQLite: `SUBSTR(email, INSTR(email, '@') + 1)`, user part `SUBSTR(email, 1, INSTR(email, '@') - 1)`. MySQL: `SUBSTRING_INDEX(email, '@', -1)` (aur user ke liye `1`). Postgres: `SPLIT_PART(email, '@', 2)`. Edge cases bolo: NULL email pe NULL aata hai (COALESCE se label do), `@` na ho toh INSTR 0 deta hai, aur case normalize karne ke liye `LOWER(TRIM(email))`.
:::

::: card
@q MySQL mein LENGTH aur CHAR_LENGTH mein kya farak hai?
@a `LENGTH` bytes ginta hai, `CHAR_LENGTH` characters. UTF-8 mein `'José'` ka LENGTH 5, CHAR_LENGTH 4; Hindi jaise scripts mein har character 3 bytes ka. Character limit validate karni ho toh CHAR_LENGTH. Postgres aur SQLite ka LENGTH characters ginta hai, bytes ke liye OCTET_LENGTH. SQLite ka UPPER / LOWER bhi sirf ASCII letters badalta hai.
:::

::: card
@q SQLite mein date type nahi hai, phir dates ka comparison aur sorting kaise kaam karta hai?
@a Dates TEXT mein ISO format (`'YYYY-MM-DD'`) mein store hoti hain. Yeh format zero-padded hai aur saal → month → din order mein hai, isliye text ka order = date ka order, aur `>=`, BETWEEN, ORDER BY sahi chalte hain. `date()`, `strftime()`, `julianday()` isi text ko padhte hain. `'DD/MM/YYYY'` jaisa format sab tod deta hai. Gotcha: `strftime` text deta hai, toh `strftime('%Y', d) = 2021` false hai; `'2021'` ya CAST use karo.
:::

::: card
@q Do dates ke beech din kaise nikaaloge? Date mein N din / 1 month kaise jodoge?
@a Din: SQLite `julianday(b) - julianday(a)` (REAL, CAST karo), MySQL `DATEDIFF(b, a)` (badi date pehle), Postgres `b - a`, SQL Server `DATEDIFF(day, a, b)` (unit pehle, order ulta). Jodna: SQLite `date(d, '+7 days')`, MySQL `DATE_ADD(d, INTERVAL 7 DAY)`, Postgres `d + 7` ya `d + INTERVAL '7 days'`. Month jodne mein trap: 31 Jan + 1 month SQLite mein 3 March deta hai, MySQL / Postgres 28 Feb.
:::

::: card
@q Kisi ki age ya tenure poore saalon mein kaise nikaaloge? `days / 365` mein kya galat hai?
@a `days / 365` leap days ki wajah se anniversary se pehle hi saal badha deta hai (2015-04-01 se 2025-03-31 = 3652 din, /365 = 10, jabki poore saal 9). Sirf saal ghataana bhi galat. Sahi: saalon ka farak, minus 1 agar reference date ka month-day hire date ke month-day se pehle hai. MySQL `TIMESTAMPDIFF(YEAR, a, b)`, Postgres `EXTRACT(YEAR FROM AGE(b, a))` yahi karte hain. Reference date fixed rakho, `now()` nahi, taaki results reproducible hon.
:::

::: card
@q Day-of-week numbering alag-alag DBs mein kaisi hai? Report Monday se kaise sort karoge?
@a SQLite `strftime('%w')`: 0 = Sunday ... 6 = Saturday (text). MySQL `DAYOFWEEK`: 1 = Sunday ... 7 = Saturday, `WEEKDAY`: 0 = Monday. Postgres `EXTRACT(DOW)`: 0 = Sunday, `ISODOW`: 1 = Monday ... 7 = Sunday. Naam ke liye MySQL `DAYNAME`, Postgres `TO_CHAR(d, 'Dy')`, SQLite mein CASE. Sunday = 0 numbering mein Monday-first sort: `ORDER BY (dow + 6) % 7`.
:::
