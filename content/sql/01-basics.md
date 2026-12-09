# SELECT Basics

SQL ka 80% kaam ek hi cheez hai: **ek table se sahi rows aur sahi columns nikalna**. JOIN, GROUP BY, window functions, sab isi foundation pe khade hain. Agar yeh chapter solid ho gaya, toh aage ke chapters bas naye tools add karenge.

Is chapter mein hum seekhenge: SELECT, WHERE, AND/OR, IN, BETWEEN, LIKE, NULL, ORDER BY, LIMIT/OFFSET, DISTINCT, computed columns, aur sabse important, **query andar se kis order mein chalti hai**. End mein 20 hands-on queries hain jo tum isi page pe playground mein chala sakte ho.

::: note
Playground **SQLite** chalata hai (browser ke andar, sql.js ke through). Interviews mein zyada tar MySQL ya PostgreSQL bola jaata hai. Is level pe 95% syntax same hai. Jo differences matter karte hain, woh har section mein aur end ke "Dialects" section mein clearly likhe hain.
:::

## Table, row, column, primary key: seedhi bhasha mein

Database ko ek Excel workbook samjho:

- **Table** = ek sheet. Jaise `employees` sheet, `departments` sheet.
- **Row** (record) = sheet ki ek line. Ek employee = ek row.
- **Column** (field) = ek heading, jiska ek fixed type hota hai. `salary` integer hai, `first_name` text hai.
- **Primary key (PK)** = woh column (ya columns ka combination) jo har row ko uniquely identify karta hai. Kabhi NULL nahi hota, kabhi repeat nahi hota. Jaise har insaan ka Aadhaar number. `employees` mein `emp_id` PK hai.
- **Foreign key (FK)** = ek column jo doosri table ke PK ko point karta hai. `employees.dept_id` point karta hai `departments.dept_id` ko. Iska asli use JOIN chapter mein aayega.

Chhota sa example:

| emp_id (PK) | first_name | dept_id (FK) | salary |
|---|---|---|---|
| 1 | Rajesh | NULL | 350000 |
| 2 | Priya | 1 | 220000 |
| 3 | Amit | 3 | 180000 |

Yahan Rajesh (CEO) ka `dept_id` NULL hai, matlab "koi department assign nahi". NULL ka matlab hai "value maloom nahi / hai hi nahi". Yeh 0 ya empty string nahi hai. NULL pe poora section aage hai, kyunki interviews mein sabse zyada log yahin phisalte hain.

## Hamare practice databases: company aur shop

Saare exercises do sample databases pe chalte hain. Ek baar inhe dhyan se dekh lo, aage kaam aayega.

### company (exercises 1 to 17)

| Table | Key columns | Kya hai |
|---|---|---|
| `departments` | `dept_id` (PK), `dept_name`, `location` | 7 departments. Legal mein koi employee nahi hai. |
| `employees` | `emp_id` (PK), `first_name`, `last_name`, `email`, `gender`, `dept_id`, `manager_id`, `job_title`, `salary`, `bonus`, `hire_date`, `city` | 28 employees. Main table. |
| `projects` | `project_id` (PK), `project_name`, `dept_id`, `start_date`, `end_date`, `budget` | `end_date` NULL = project abhi chal raha hai. |
| `employee_projects` | `(emp_id, project_id)` (PK), `role`, `hours_per_week` | Kaun kis project pe hai. |
| `salary_history` | `(emp_id, effective_from)` (PK), `salary` | Salary revisions ka record. |

`employees` ke tricky columns, jo exercises mein bahut kaam aayenge:

| Column | Type | Dhyan rakhne wali baat |
|---|---|---|
| `dept_id` | INTEGER | CEO (emp 1) aur contractor (emp 27) ka NULL hai |
| `manager_id` | INTEGER | CEO ka NULL (uska koi manager nahi) |
| `email` | TEXT | 2 logon ka NULL hai |
| `bonus` | INTEGER | Kaafi logon ka NULL hai (bonus nahi mila) |
| `salary` | INTEGER | Ties hain: 140000, 95000, 75000, 60000 do-do logon ki |
| `hire_date` | TEXT | Format `'YYYY-MM-DD'`, jaise `'2021-08-02'` |

### shop (exercises 18 to 20)

| Table | Key columns | Kya hai |
|---|---|---|
| `categories` | `category_id` (PK), `category_name`, `parent_id` | Electronics → Mobiles, Laptops, Accessories, etc. |
| `products` | `product_id` (PK), `product_name`, `category_id`, `brand`, `price`, `stock`, `launched_on` | 20 products. Yoga Mat ka `category_id` NULL hai. Kuch ka `stock` 0 hai. |
| `customers` | `customer_id` (PK), `name`, `email`, `city`, `signup_date`, `referred_by` | 12 customers. |
| `orders` | `order_id` (PK), `customer_id`, `order_date`, `status`, `payment_method` | `status` = delivered / shipped / pending / cancelled / returned |
| `order_items` | `(order_id, product_id)` (PK), `quantity`, `unit_price` | Har order mein kaunse products. |
| `reviews` | `review_id` (PK), `product_id`, `customer_id`, `rating`, `review_date` | Rating 1 se 5. |

::: tip
Koi bhi exercise shuru karne se pehle playground mein `SELECT * FROM employees LIMIT 5;` chala ke data ka "feel" le lo. Real kaam mein bhi pehla step yahi hota hai: data dekho, phir query likho.
:::

## SELECT aur column list

Sabse basic query:

```sql
SELECT first_name, last_name, salary
FROM employees;
```

Padho aise: "`employees` table se `first_name`, `last_name` aur `salary` columns do." Har row aayegi, kyunki koi filter nahi lagaya.

Kuch basic rules:

- Keywords (`SELECT`, `FROM`) case-insensitive hain. Convention hai ki keywords CAPITAL mein likho, column names small mein. Readability ke liye.
- Columns comma se alag karo. Aakhri column ke baad comma **nahi** (yeh sabse common syntax error hai).
- Semicolon `;` query khatam karta hai. Ek query ho toh optional hai, lekin aadat daal lo.
- Columns jis order mein likhoge, output mein usi order mein aayenge.

### `SELECT *` kab theek hai, kab nahi

`SELECT * FROM employees;` saare columns de deta hai. Data explore karne ke liye perfect hai. Lekin **production code mein avoid karo**:

1. **Zyada data**: 30 columns mein se 3 chahiye the, baaki 27 bhi disk se padhe gaye aur network pe bheje gaye.
2. **Index ka fayda nahi milta**: agar query ke saare columns ek index mein hain (covering index), DB table ko touch hi nahi karta. `*` se yeh optimization khatam. (Index chapter mein detail.)
3. **Code fragile ho jaata hai**: kal kisi ne table mein naya column add kiya ya order badla, toh column position pe depend karne wala code toot jaata hai.

::: interview
"Production mein `SELECT *` kyun nahi?" Yeh ek favourite warm-up question hai. Upar ke teen points (extra I/O + network, covering index loss, schema change pe fragile code) bol do, kaafi hai.
:::

## Aliases: columns aur tables ko naya naam

`AS` se kisi column ko output mein naya naam de sakte ho:

```sql
SELECT first_name AS name,
       salary     AS ctc,
       job_title  AS "Job Title"   -- space wala naam double quotes mein
FROM employees;
```

- `AS` optional hai: `salary ctc` bhi chalega, lekin `AS` likhna zyada readable hai.
- Alias mein space ya special character ho toh double quotes (standard, Postgres, SQLite) ya backticks (MySQL) use karo.
- Table ka bhi alias hota hai: `FROM employees AS e` aur phir `e.salary`. Abhi faltu lagega, JOIN chapter mein iske bina kaam nahi chalega.

::: warn
**Strings ke liye hamesha single quotes** `'Pune'`. Double quotes `"Pune"` standard SQL mein identifier (column/table ka naam) hote hain. Postgres mein `WHERE city = "Pune"` error dega ("column Pune does not exist"). SQLite aur MySQL isse kabhi-kabhi string maan lete hain, isliye galti chhup jaati hai aur interview mein pakdi jaati hai.
:::

## WHERE: rows filter karna

`WHERE` har row pe ek condition check karta hai. Condition TRUE hui toh row rakhi, warna phenk di.

```sql
SELECT emp_id, first_name, salary
FROM employees
WHERE salary > 150000;
```

Comparison operators:

| Operator | Matlab | Example |
|---|---|---|
| `=` | barabar | `city = 'Pune'` |
| `!=` ya `<>` | barabar nahi (dono same hain) | `dept_id <> 1` |
| `>` / `<` | bada / chhota | `salary > 100000` |
| `>=` / `<=` | bada-ya-barabar / chhota-ya-barabar | `hire_date >= '2022-01-01'` |

Text dates (`'YYYY-MM-DD'`) ko seedha `<`, `>` se compare kar sakte ho, kyunki is format mein alphabetical order aur date order same hota hai: `'2021-12-01' < '2022-01-17'` sahi nikalta hai. Isiliye dates hamesha ISO format mein store karo, `'01-12-2021'` jaise format mein nahi.

## AND, OR aur parentheses

Multiple conditions jodne ke liye `AND` (dono sach) aur `OR` (koi ek sach). `NOT` condition ko ulta karta hai.

Ab trap: **`AND` ki precedence `OR` se zyada hai**, bilkul jaise maths mein `*` ki `+` se. Order hai: `NOT` → `AND` → `OR`.

Maan lo requirement hai: "Engineering (dept 1) ke woh log jo Pune mein hain ya jinki salary 150000 se zyada hai."

```sql
-- WRONG: AND pehle bind hota hai
WHERE dept_id = 1 AND city = 'Pune' OR salary > 150000
-- DB isse aise padhta hai:
WHERE (dept_id = 1 AND city = 'Pune') OR salary > 150000
```

Is galat query mein CEO, VP Sales, Head of Product aur CFO bhi aa jaayenge, kyunki unki salary 150000 se zyada hai, bhale woh Engineering mein na hon. Sahi version:

```sql
WHERE dept_id = 1 AND (city = 'Pune' OR salary > 150000)
```

::: tip
Simple rule: jab bhi ek hi WHERE mein `AND` aur `OR` dono aayein, **brackets lagao**. Chahe precedence se sahi chal raha ho, brackets se reader (aur interviewer) ko intent clear dikhta hai.
:::

## IN aur NOT IN

Bahut saare `OR` likhne ki jagah `IN`:

```sql
-- yeh dono same hain
WHERE city = 'Pune' OR city = 'Delhi' OR city = 'Hyderabad'
WHERE city IN ('Pune', 'Delhi', 'Hyderabad')
```

`NOT IN` ulta karta hai: list mein jo **nahi** hai woh do.

### NOT IN + NULL trap (interview favourite)

`x NOT IN (1, 2)` andar se banta hai `x != 1 AND x != 2`. Ab do cheezein ho sakti hain:

1. **Column ki value NULL hai**: `NULL != 1` ka result TRUE nahi, UNKNOWN hai. Toh woh row chupchaap gayab. `products` mein Yoga Mat ka `category_id` NULL hai, toh `WHERE category_id NOT IN (2, 3)` usse kabhi nahi dega.
2. **List mein NULL hai**: `5 NOT IN (1, NULL)` banta hai `5 != 1 AND 5 != NULL` = `TRUE AND UNKNOWN` = UNKNOWN. Matlab **ek bhi row nahi aayegi**. Literal list mein koi NULL nahi likhta, lekin jab list ek subquery se aati hai (`NOT IN (SELECT manager_id FROM ...)`) aur usme ek bhi NULL hai, toh poori query khaali aati hai. Subqueries chapter mein yeh dobara dekhenge, aur wahan `NOT EXISTS` safer option hoga.

## BETWEEN: range, dono ends inclusive

```sql
WHERE salary BETWEEN 60000 AND 90000
-- exactly same as:
WHERE salary >= 60000 AND salary <= 90000
```

- **Dono ends included** hain. 60000 aur 90000 wale bhi aayenge.
- Pehle chhoti value, phir badi. `BETWEEN 90000 AND 60000` kuch nahi dega (koi error bhi nahi dega!).
- Text dates pe bhi chalta hai: `hire_date BETWEEN '2021-01-01' AND '2022-12-31'` = 2021 aur 2022 mein join karne wale.
- `NOT BETWEEN` bhi hota hai.

::: warn
**Timestamp trap**: agar column mein `'2024-12-31 18:30:00'` jaisi datetime hai, toh `BETWEEN '2024-01-01' AND '2024-12-31'` 31 December ke saare events chhod dega, kyunki `'2024-12-31 18:30:00'` > `'2024-12-31'`. Safe pattern: `col >= '2024-01-01' AND col < '2025-01-01'` (half-open range). Yeh pattern production mein hamesha use karo.
:::

## LIKE: pattern matching

`LIKE` text ko pattern se match karta hai. Do wildcards hain:

| Wildcard | Matlab | Example | Match karega |
|---|---|---|---|
| `%` | koi bhi characters, zero ya zyada | `'A%'` | Amit, Ananya, A |
| `_` | exactly ek character | `'_a%'` | Rahul, Kavya, Karan (doosra letter 'a') |
| dono | | `'%@gmail.com'` | koi bhi gmail address |

```sql
SELECT first_name, email
FROM employees
WHERE email LIKE '%@gmail.com';
```

Case sensitivity har DB mein alag hai, dhyan rakhna:

- **SQLite**: `LIKE` ASCII letters ke liye case-insensitive. `'abc' LIKE 'ABC'` TRUE hai.
- **MySQL**: collation pe depend karta hai. Default collation case-insensitive hai, toh practically insensitive.
- **PostgreSQL**: `LIKE` case-sensitive hai. Insensitive chahiye toh `ILIKE` use karo, ya `LOWER(email) LIKE '%gmail%'`.

Aur ek performance point: `LIKE 'Ra%'` (prefix) index use kar sakta hai, lekin `LIKE '%gmail.com'` (leading `%`) index use nahi kar sakta, poori table scan hogi. Agar literally `%` ya `_` dhoondhna hai toh `ESCAPE` use karo: `LIKE '%\_%' ESCAPE '\'`.

## NULL aur three-valued logic

Yeh chapter ka sabse important section hai. Dhyan se padho.

NULL ka matlab hai **"value maloom nahi"**. NULL ≠ 0, NULL ≠ `''` (empty string). Aur sabse ajeeb baat: **NULL kisi ke barabar nahi, khud NULL ke bhi nahi**.

SQL mein condition ke teen results ho sakte hain: **TRUE, FALSE, UNKNOWN**. NULL ke saath koi bhi comparison (`=`, `!=`, `>`, ...) UNKNOWN deta hai. Aur `WHERE` sirf TRUE wali rows rakhta hai. FALSE aur UNKNOWN dono phenk diye jaate hain.

| Expression | Result |
|---|---|
| `NULL = NULL` | UNKNOWN |
| `NULL != 5` | UNKNOWN |
| `TRUE AND UNKNOWN` | UNKNOWN |
| `FALSE AND UNKNOWN` | FALSE |
| `TRUE OR UNKNOWN` | TRUE |
| `FALSE OR UNKNOWN` | UNKNOWN |
| `NOT UNKNOWN` | UNKNOWN |

Isliye:

```sql
-- WRONG: zero rows aayengi, kyunki email = NULL hamesha UNKNOWN hai
SELECT * FROM employees WHERE email = NULL;

-- RIGHT
SELECT * FROM employees WHERE email IS NULL;
SELECT * FROM employees WHERE email IS NOT NULL;
```

### `!=` NULL rows ko chupchaap gira deta hai

Requirement: "Engineering (dept 1) ke bahar ke saare log." Tum likhoge `WHERE dept_id != 1`. Result mein 16 log aayenge, lekin company mein Engineering ke bahar 18 log hain! CEO aur contractor ka `dept_id` NULL hai, `NULL != 1` UNKNOWN hai, toh woh dono gayab. Koi error nahi, koi warning nahi. Yahi cheez production reports mein galat numbers deti hai.

Fix:

```sql
WHERE dept_id != 1 OR dept_id IS NULL
```

NULL-safe comparison ke dialect-specific shortcuts bhi hain: Postgres mein `dept_id IS DISTINCT FROM 1`, MySQL mein `NOT (dept_id <=> 1)`, SQLite mein `dept_id IS NOT 1`. Interview mein `OR ... IS NULL` wala version likho, woh har jagah chalta hai.

### Arithmetic mein NULL

`salary + bonus` mein agar `bonus` NULL hai toh poora result NULL. `NULL + 100 = NULL`. Chapter 5 mein `COALESCE(bonus, 0)` se iska fix seekhenge. Abhi ke liye bas yaad rakho: **NULL kisi bhi expression mein ghusa toh result usually NULL**.

::: interview
"`WHERE col = NULL` kyun kaam nahi karta?" Answer: SQL three-valued logic use karta hai. NULL ka matlab unknown hai, aur unknown ko kisi se compare karo toh result bhi UNKNOWN aata hai, TRUE nahi. WHERE sirf TRUE rows rakhta hai, isliye `IS NULL` use karna padta hai. Bonus point: `!=` aur `NOT IN` bhi NULL rows ko silently drop karte hain.
:::

## ORDER BY: sorting

```sql
SELECT emp_id, first_name, salary
FROM employees
ORDER BY salary DESC, emp_id ASC;
```

- `ASC` (chhote se bada) default hai, `DESC` ulta.
- **Multiple columns**: pehle column se sort, uspe tie ho toh doosre column se, and so on. Upar wali query mein Rohan aur Sneha dono ki salary 140000 hai, toh `emp_id` decide karega kaun pehle aayega.
- Jo column SELECT mein nahi hai, uspe bhi sort kar sakte ho.
- ORDER BY mein SELECT ka alias use kar sakte ho (kyun? execution order section mein dekhoge).
- `ORDER BY 2` (column position) bhi chalta hai, lekin avoid karo. Column list badli toh sort chupchaap badal jaayega.

::: warn
**ORDER BY ke bina rows ka koi guaranteed order nahi hota.** Aaj insertion order mein aa rahi hain, kal index ya parallel scan ki wajah se badal sakti hain. Order chahiye toh likho. Aur jab top-N ya pagination karo, toh ek unique **tiebreaker** column (jaise `emp_id`) hamesha add karo, warna ties ka order random hoga.
:::

### NULL kahan aata hai?

| DB | `ORDER BY col ASC` mein NULL | `DESC` mein NULL | Control kaise karein |
|---|---|---|---|
| SQLite, MySQL | sabse pehle (NULL = sabse chhota) | sabse last | SQLite 3.30+: `NULLS FIRST/LAST`. MySQL: `ORDER BY col IS NULL, col` |
| PostgreSQL, Oracle | sabse last (NULL = sabse bada) | sabse pehle | `ORDER BY col ASC NULLS FIRST` |

## LIMIT aur OFFSET: top-N aur pagination

```sql
-- top 5 earners
SELECT first_name, salary
FROM employees
ORDER BY salary DESC, emp_id
LIMIT 5;

-- page 3, page size 10  =>  pehli 20 rows skip, agli 10 do
SELECT emp_id, first_name
FROM employees
ORDER BY emp_id
LIMIT 10 OFFSET 20;
```

Pagination formula: **`OFFSET = (page_number - 1) * page_size`**.

Har DB ka syntax alag hai, interview mein yeh table kaam aayegi:

| DB | Top 5 | Skip 20, phir 10 |
|---|---|---|
| SQLite, PostgreSQL | `LIMIT 5` | `LIMIT 10 OFFSET 20` |
| MySQL | `LIMIT 5` | `LIMIT 10 OFFSET 20` ya `LIMIT 20, 10` (**pehle offset, phir count!**) |
| SQL Server | `SELECT TOP 5 ...` | `OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY` (ORDER BY zaroori) |
| Standard SQL (Postgres, Oracle 12c+) | `FETCH FIRST 5 ROWS ONLY` | `OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY` |

::: interview
SDE-2 level pe follow-up aata hai: "Page 10,000 pe `OFFSET` slow kyun hai?" Kyunki DB ko 1 lakh rows padh ke phenkni padti hain. Better hai **keyset (seek) pagination**: last page ki aakhri row yaad rakho aur `WHERE (salary, emp_id) < (last_salary, last_emp_id) ORDER BY salary DESC, emp_id DESC LIMIT 10` likho. Index pe seedha jump hota hai. Infinite scroll feeds aise hi kaam karti hain.
:::

## DISTINCT: duplicates hatao

```sql
SELECT DISTINCT city FROM employees;
```

28 employees, lekin sirf 7 unique cities. Kuch zaroori points:

- **Multiple columns**: `SELECT DISTINCT dept_id, city` poori **combination** ko unique karta hai, sirf `dept_id` ko nahi. `(1, Pune)` aur `(1, Bengaluru)` dono alag rows hain.
- `DISTINCT` hamesha poori row pe lagta hai. `SELECT DISTINCT(dept_id), city` likhne se kuch alag nahi hota, brackets sirf decoration hain. Yeh common misconception hai.
- DISTINCT ke liye **NULLs ko barabar maana jaata hai**. Do employees ka `dept_id` NULL aur city Bengaluru hai, toh `(NULL, Bengaluru)` ek hi baar aayega. (Haan, comparison mein `NULL = NULL` UNKNOWN tha, lekin DISTINCT aur GROUP BY mein NULLs ek group bante hain. SQL ki consistency ka yahi haal hai.)
- DISTINCT free nahi hai. DB ko sort ya hash karna padta hai. Har query mein "safety ke liye" DISTINCT mat lagao. Agar duplicates aa rahe hain toh pehle samjho kyun aa rahe hain (usually galat JOIN).

## Computed columns aur string concatenation

SELECT mein sirf columns nahi, **expressions** bhi likh sakte ho:

```sql
SELECT first_name,
       salary,
       salary * 1.10       AS after_hike,
       salary + bonus      AS total_comp,      -- NULL agar bonus NULL hai
       'active'            AS status           -- constant column
FROM employees;
```

Operators: `+  -  *  /  %` (modulo).

::: warn
**Integer division trap**: SQLite aur PostgreSQL mein `7 / 2 = 3` (dono integers hain toh result bhi integer). MySQL mein `7 / 2 = 3.5000`. Percentage ya average nikalte waqt SQLite/Postgres mein `* 1.0` ya `/ 2.0` lagao: `salary / 12.0`. LeetCode MySQL pe chalta hai, isliye wahan yeh bug nahi dikhta, lekin Postgres interview mein dikh jaayega.
:::

String jodne (concatenation) ke liye:

| DB | Syntax | NULL ke saath |
|---|---|---|
| SQLite, PostgreSQL, Oracle | `first_name \|\| ' ' \|\| last_name` | koi bhi part NULL toh result NULL |
| MySQL | `CONCAT(first_name, ' ', last_name)` | koi bhi part NULL toh result NULL |
| PostgreSQL | `CONCAT(...)` bhi hai | NULL ko ignore karta hai (empty maan leta hai) |

MySQL mein `||` by default **logical OR** hai, concatenation nahi. `'a' || 'b'` MySQL mein 0 dega. Isliye MySQL mein hamesha `CONCAT()`.

## Logical order of execution

Yeh concept samajh gaye toh aadhe SQL errors khud samajh aa jaayenge. Hum query is order mein **likhte** hain:

`SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY → LIMIT`

Lekin DB usse logically is order mein **chalata** hai:

| Step | Clause | Kya hota hai |
|---|---|---|
| 1 | `FROM` (+ JOINs) | Kaunsi table(s) se rows aayengi |
| 2 | `WHERE` | Row-by-row filter |
| 3 | `GROUP BY` | Rows ko groups mein baanto |
| 4 | `HAVING` | Groups ko filter karo |
| 5 | `SELECT` | Columns aur expressions compute karo, aliases yahin bante hain |
| 6 | `DISTINCT` | Duplicate rows hatao |
| 7 | `ORDER BY` | Sort karo |
| 8 | `LIMIT` / `OFFSET` | Top-N ya page kaato |

```mermaid
flowchart LR
  A[FROM] --> B[WHERE] --> C[GROUP BY] --> D[HAVING] --> E[SELECT] --> F[DISTINCT] --> G[ORDER BY] --> H[LIMIT]
```

Isse teen cheezein seedhe samajh aati hain:

1. **WHERE mein SELECT ka alias use nahi kar sakte.** `SELECT salary * 1.1 AS new_sal ... WHERE new_sal > 100000` fail hoga, kyunki WHERE (step 2) ke time pe `new_sal` bana hi nahi (step 5). Fix: expression dobara likho (`WHERE salary * 1.1 > 100000`) ya subquery/CTE use karo.
2. **ORDER BY mein alias chalta hai**, kyunki ORDER BY (step 7) SELECT (step 5) ke baad aata hai.
3. **WHERE mein `SUM()`, `COUNT()` jaise aggregates nahi chalte**, kyunki groups step 3 mein bante hain. Group pe filter ke liye `HAVING` hai (next chapter).

::: warn
SQLite ek non-standard shortcut deta hai: WHERE mein SELECT alias use karne de deta hai. Playground mein `WHERE new_sal > 100000` chal jaayega, lekin MySQL ("Unknown column") aur Postgres ("column does not exist") mein error aayega. Interview mein hamesha standard tareeka likho.
:::

Note: yeh **logical** order hai. Optimizer physically kuch bhi reorder kar sakta hai (jaise filter ko pehle push karna), lekin result hamesha aisa hi hoga jaise is order mein chala ho.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
**Playground = SQLite. Interviews = usually MySQL ya PostgreSQL.** Is chapter ke level pe yeh differences yaad rakho:

| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| String concat | `a \|\| b` | `CONCAT(a, b)` (`\|\|` = OR) | `a \|\| b` ya `CONCAT` |
| LIKE case | ASCII ke liye insensitive | collation se, default insensitive | sensitive, `ILIKE` for insensitive |
| `=` on text case | sensitive | default insensitive | sensitive |
| NULL in `ORDER BY ASC` | pehle | pehle | last |
| `NULLS FIRST/LAST` | 3.30+ mein hai | nahi hai | hai |
| `7 / 2` | `3` | `3.5000` | `3` |
| Offset syntax | `LIMIT n OFFSET m` (aur `LIMIT m, n`) | `LIMIT n OFFSET m` ya `LIMIT m, n` | `LIMIT n OFFSET m` ya `FETCH FIRST` |
| Alias in WHERE | chal jaata hai (non-standard) | error | error |
| String literal in `"double quotes"` | kabhi string maan leta hai | string maan leta hai | identifier (error) |
| Date type | koi date type nahi, `'YYYY-MM-DD'` TEXT | `DATE`, `DATETIME` | `DATE`, `TIMESTAMP` |

Safe habits jo har DB mein chalengi: strings single quotes mein, `IS NULL` for NULL checks, AND/OR mix pe brackets, ORDER BY mein unique tiebreaker, aur division mein `* 1.0`.
:::

## Quick recap

- `SELECT cols FROM table WHERE condition ORDER BY cols LIMIT n;` yahi skeleton hai.
- Production mein explicit columns, `*` nahi.
- `AND` ki precedence `OR` se zyada. Mix karo toh brackets.
- `IN` = multiple OR. `NOT IN` NULL ke saath khatarnaak.
- `BETWEEN` dono ends inclusive. Timestamps ke liye half-open range (`>=` aur `<`).
- `LIKE`: `%` = kuch bhi, `_` = ek character. Postgres case-sensitive.
- NULL ke saath comparison UNKNOWN. `IS NULL` use karo. `!=` NULL rows drop karta hai.
- ORDER BY ke bina order guaranteed nahi. Tiebreaker hamesha.
- `OFFSET = (page - 1) * size`. MySQL ka `LIMIT offset, count` ulta hai.
- Logical order: FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT.

Ab neeche ke 20 exercises karo. Pehle khud likho, run karo, phir hint dekho. Solution sirf tab dekho jab 10 minute se zyada atak jao.

::: sql sql-01-01
@schema company
@prompt
`employees` table ki **saari rows aur saare columns** nikalo. Koi filter nahi, koi sorting nahi.
@hint
Saare columns ke liye ek shortcut symbol hota hai.
@solution
SELECT * FROM employees;
:::

::: sql sql-01-02
@schema company
@prompt
Har employee ka `first_name`, `last_name`, `job_title` aur `city` nikalo, **isi order mein**. Saari 28 rows chahiye.
@hint
`SELECT` ke baad columns comma se alag karke likho. Aakhri column ke baad comma nahi.
@solution
SELECT first_name, last_name, job_title, city
FROM employees;
:::

::: sql sql-01-03
@schema company
@prompt
`departments` table se do columns do: `dept_name` ko `department` naam se aur `location` ko `office_city` naam se. Saari rows chahiye.

(Checker sirf values compare karta hai, naam nahi. Lekin aliases likhne ki practice zaroor karo.)
@hint
`column AS new_name`.
@solution
SELECT dept_name AS department,
       location  AS office_city
FROM departments;
:::

::: sql sql-01-04
@schema company
@prompt
Un employees ka `emp_id`, `first_name`, `job_title` aur `salary` nikalo jinki salary **160000 ya usse zyada** hai.
@hint
"Ya usse zyada" ka matlab `>=` hai, `>` nahi. Ananya ki salary exactly 160000 hai — `>` lagaoge toh wo chhoot jaayegi.
@solution
SELECT emp_id, first_name, job_title, salary
FROM employees
WHERE salary >= 160000;
:::

::: sql sql-01-05
@schema company
@prompt
Engineering department (`dept_id = 1`) ke woh employees nikalo jo **ya toh** Pune mein based hain **ya** jinki salary 150000 se zyada hai.

Columns: `emp_id`, `first_name`, `city`, `salary`.

Sahi answer mein sirf Engineering ke log hone chahiye. Agar CEO ya CFO dikh rahe hain toh precedence pe dobara socho.
@hint
`AND` pehle bind hota hai, `OR` baad mein. `OR` wale part ko brackets mein band karo.
@solution
SELECT emp_id, first_name, city, salary
FROM employees
WHERE dept_id = 1
  AND (city = 'Pune' OR salary > 150000);
:::

::: sql sql-01-06
@schema company
@prompt
Company Pune, Hyderabad aur Delhi mein ek offsite plan kar rahi hai. Un employees ka `emp_id`, `first_name` aur `city` nikalo jinki `city` in teen mein se koi ek hai.
@hint
Teen `OR` likhne ki jagah ek `IN (...)` list.
@solution
SELECT emp_id, first_name, city
FROM employees
WHERE city IN ('Pune', 'Hyderabad', 'Delhi');
:::

::: sql sql-01-07
@schema company
@prompt
Woh employees nikalo jo **2021 ya 2022** mein join hue (1 Jan 2021 se 31 Dec 2022 tak, dono din included).

Columns: `emp_id`, `first_name`, `hire_date`.
@hint
`hire_date` `'YYYY-MM-DD'` text hai, aur `BETWEEN` dono ends include karta hai.
@solution
SELECT emp_id, first_name, hire_date
FROM employees
WHERE hire_date BETWEEN '2021-01-01' AND '2022-12-31';
:::

::: sql sql-01-08
@schema company
@prompt
Kuch employees ne company email ki jagah personal email de rakhi hai. Woh employees nikalo jinki email **`gmail.com` ya `yahoo.com`** pe khatam hoti hai.

Columns: `emp_id`, `first_name`, `email`.
@hint
Do `LIKE` conditions, `OR` se jodo. "Khatam hoti hai" = pattern ke shuru mein `%`.
@solution
SELECT emp_id, first_name, email
FROM employees
WHERE email LIKE '%@gmail.com'
   OR email LIKE '%@yahoo.com';
:::

::: sql sql-01-09
@schema company
@prompt
HR ko un employees ki list chahiye jinka **email record mein hai hi nahi** (NULL hai), taaki unse email le sakein.

Columns: `emp_id`, `first_name`, `last_name`.

Pehle `WHERE email = NULL` try karke dekho kya hota hai, phir sahi tareeka likho.
@hint
NULL ke liye `=` kaam nahi karta. Ek special operator hai.
@solution
SELECT emp_id, first_name, last_name
FROM employees
WHERE email IS NULL;
:::

::: sql sql-01-10
@schema company
@prompt
Engineering team (`dept_id = 1`) ek survey bhej rahi hai **baaki sab** ko. Har woh employee nikalo jo Engineering mein **nahi** hai, aur isme woh log bhi shamil hain jinka koi department hi nahi hai (`dept_id` NULL).

Columns: `emp_id`, `first_name`, `dept_id`. Expected: 18 rows.

Pehle sirf `dept_id != 1` chala ke rows gino. Kitne log gayab hue, aur kyun?
@hint
`NULL != 1` TRUE nahi, UNKNOWN hai. NULL waalon ko alag se `OR ... IS NULL` se wapas lao.
@solution
SELECT emp_id, first_name, dept_id
FROM employees
WHERE dept_id != 1
   OR dept_id IS NULL;
:::

::: sql sql-01-11
@schema company
@prompt
Saare employees ko **salary ke ascending order** (sabse kam pehle) mein list karo. Jinki salary same hai, unme chhota `emp_id` pehle aaye.

Columns: `emp_id`, `first_name`, `salary`.
@hint
`ORDER BY` mein do columns: pehla main sort, doosra tiebreaker. Diya aur Gaurav dono ki salary 60000 hai.
@solution
SELECT emp_id, first_name, salary
FROM employees
ORDER BY salary ASC, emp_id ASC;
:::

::: sql sql-01-12
@schema company
@prompt
Department-wise salary report banao. Sort ka order:

1. `dept_id` ascending (SQLite mein NULL sabse pehle aata hai, use waise hi rehne do)
2. Same department ke andar `salary` descending (sabse zyada pehle)
3. Salary bhi same ho toh `emp_id` ascending

Columns: `dept_id`, `emp_id`, `first_name`, `salary`.
@hint
`ORDER BY` mein teen columns, har ek ki apni direction (`ASC` / `DESC`).
@solution
SELECT dept_id, emp_id, first_name, salary
FROM employees
ORDER BY dept_id ASC, salary DESC, emp_id ASC;
:::

::: sql sql-01-13
@schema company
@prompt
Company ke **top 5 highest-paid** employees nikalo, sabse zyada salary wala pehle. Tie ho toh chhota `emp_id` pehle.

Columns: `first_name`, `last_name`, `salary`.
@hint
Pehle sort karo (`DESC`), phir `LIMIT` se kaato.
@solution
SELECT first_name, last_name, salary
FROM employees
ORDER BY salary DESC, emp_id ASC
LIMIT 5;
@ordered true
:::

::: sql sql-01-14
@schema company
@prompt
Ek admin dashboard employees ko **salary descending, phir `emp_id` ascending** order mein dikhata hai, **har page pe 4 log**. **Page 3** ki rows nikalo.

Columns: `emp_id`, `first_name`, `salary`.

Socho: Rohan (emp 7) aur Sneha (emp 8) dono ki salary 140000 hai aur dono page boundary pe hain. Tiebreaker na ho toh kya ho sakta hai?
@hint
`OFFSET = (page - 1) * page_size`. Pehle ORDER BY, phir `LIMIT ... OFFSET ...`.
@solution
SELECT emp_id, first_name, salary
FROM employees
ORDER BY salary DESC, emp_id ASC
LIMIT 4 OFFSET 8;
@ordered true
:::

::: sql sql-01-15
@schema company
@prompt
Company ke employees kin-kin **cities** mein hain? Har city sirf ek baar, **alphabetical order** (A se Z) mein.

Column: `city`.
@hint
`DISTINCT` duplicates hatata hai, `ORDER BY` sort karta hai.
@solution
SELECT DISTINCT city
FROM employees
ORDER BY city;
:::

::: sql sql-01-16
@schema company
@prompt
Har department kin cities mein spread hai? `dept_id` aur `city` ki har **unique combination** ek baar nikalo. NULL `dept_id` wali combination bhi rakho.

Sort: `dept_id` ascending, phir `city` ascending.

Columns: `dept_id`, `city`.

Observe karo: do employees ka `dept_id` NULL hai aur dono Bengaluru mein hain. Output mein woh kitni baar aate hain?
@hint
`SELECT DISTINCT col1, col2` poori combination ko unique karta hai.
@solution
SELECT DISTINCT dept_id, city
FROM employees
ORDER BY dept_id, city;
:::

::: sql sql-01-17
@schema company
@prompt
Engineering (`dept_id = 1`) ke un employees ki total compensation nikalo **jinka bonus hai** (bonus NULL nahi).

Columns, isi order mein:
1. `emp_id`
2. `full_name`: first name, ek space, last name (jaise `Priya Sharma`)
3. `salary`
4. `bonus`
5. `total_comp` = salary + bonus

Sort: `total_comp` descending, tie ho toh `emp_id` ascending.

Bonus filter hata ke dekho: jinka bonus NULL hai unka `total_comp` kya aata hai?
@hint
SQLite mein string jodne ke liye `||`. Alias ORDER BY mein use ho sakta hai.
@solution
SELECT emp_id,
       first_name || ' ' || last_name AS full_name,
       salary,
       bonus,
       salary + bonus AS total_comp
FROM employees
WHERE dept_id = 1
  AND bonus IS NOT NULL
ORDER BY total_comp DESC, emp_id ASC;
:::

::: sql sql-01-18
@schema shop
@prompt
Ek customer ka budget ₹500 se ₹7000 ke beech hai (dono included). `products` table se woh products nikalo jinki `price` is range mein hai **aur** jo stock mein hain (`stock > 0`).

Columns: `product_name`, `brand`, `price`, `stock`.

Sort: `price` ascending, tie ho toh `product_id` ascending.
@hint
`BETWEEN` + `AND stock > 0`. Running Shoes aur Wireless Mouse range mein hain lekin out of stock, woh nahi aane chahiye.
@solution
SELECT product_name, brand, price, stock
FROM products
WHERE price BETWEEN 500 AND 7000
  AND stock > 0
ORDER BY price ASC, product_id ASC;
:::

::: sql sql-01-19
@schema shop
@prompt
Ek "non-gadget sale" ke liye woh saare products chahiye jo **Mobiles (`category_id` 2) ya Laptops (`category_id` 3) nahi hain**. Jis product ki category hi set nahi hai (`category_id` NULL), woh bhi clearly mobile/laptop nahi hai, toh use bhi include karo.

Columns: `product_id`, `product_name`, `category_id`. Expected: 15 rows.

Pehle sirf `NOT IN (2, 3)` chala ke dekho: Yoga Mat kahan gaya?
@hint
`NOT IN` NULL value pe UNKNOWN deta hai. NULL wale ko `OR ... IS NULL` se wapas lao.
@solution
SELECT product_id, product_name, category_id
FROM products
WHERE category_id NOT IN (2, 3)
   OR category_id IS NULL;
:::

::: sql sql-01-20
@schema shop
@prompt
Ops team ko **2025 ke 5 sabse recent orders** chahiye (`order_date` 1 Jan 2025 ya uske baad) jo **cancelled nahi** hain.

Columns: `order_id`, `order_date`, `status`, `payment_method`.

Sort: `order_date` descending (latest pehle), tie ho toh `order_id` descending. Sirf 5 rows.
@hint
Order yaad rakho: WHERE (date + status filter) → ORDER BY → LIMIT. Filter pehle lagana zaroori hai, warna cancelled order bhi top 5 mein ghus jaayega.
@solution
SELECT order_id, order_date, status, payment_method
FROM orders
WHERE order_date >= '2025-01-01'
  AND status != 'cancelled'
ORDER BY order_date DESC, order_id DESC
LIMIT 5;
@ordered true
:::

::: quiz
@q `SELECT * FROM employees WHERE email = NULL;` kitni rows dega, agar 2 employees ka email NULL hai?
@options
- 2
- 0
- 28
- Error aayega
@answer 2
@explain `email = NULL` har row ke liye UNKNOWN deta hai (TRUE kabhi nahi), aur WHERE sirf TRUE rows rakhta hai. Isliye 0 rows. Sahi tareeka `email IS NULL` hai.
:::

::: quiz
@q `WHERE a = 1 OR b = 2 AND c = 3` ko DB kaise padhta hai?
@options
- `(a = 1 OR b = 2) AND c = 3`
- `a = 1 OR (b = 2 AND c = 3)`
- Left se right, bina kisi precedence ke
- Syntax error, brackets zaroori hain
@answer 2
@explain `AND` ki precedence `OR` se zyada hai, toh `b = 2 AND c = 3` pehle judta hai. Mix karte waqt hamesha brackets lagao.
:::

::: quiz
@q `WHERE salary BETWEEN 60000 AND 90000` kin salaries ko include karega?
@options
- 60000 se zyada aur 90000 se kam (dono ends excluded)
- 60000 included, 90000 excluded
- 60000 aur 90000 dono included
- Database pe depend karta hai
@answer 3
@explain `BETWEEN` dono ends inclusive hai: `salary >= 60000 AND salary <= 90000`. Yeh har major DB mein same hai.
:::

::: quiz
@q `first_name LIKE '_a%'` inme se kisse match karega?
@options
- Arjun
- Rahul
- Priya
- Neha
@answer 2
@explain `_` exactly ek character hai aur `%` kuch bhi. Toh pattern ka matlab hai "doosra letter 'a' ho". Rahul mein R ke baad 'a' hai.
:::

::: quiz
@q `x` ki value 5 hai. `x NOT IN (1, 2, NULL)` ka result kya hai?
@options
- TRUE
- FALSE
- UNKNOWN, isliye row filter ho jaayegi
- Error
@answer 3
@explain Yeh banta hai `5 != 1 AND 5 != 2 AND 5 != NULL` = `TRUE AND TRUE AND UNKNOWN` = UNKNOWN. List mein ek bhi NULL ho toh `NOT IN` kabhi TRUE nahi deta.
:::

::: quiz
@q Logical execution order mein inme se sabse pehle kaunsa clause chalta hai?
@options
- SELECT
- ORDER BY
- WHERE
- LIMIT
@answer 3
@explain Order hai FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT. WHERE, SELECT se pehle chalta hai, isliye WHERE mein SELECT ka alias use nahi ho sakta.
:::

::: quiz
@q Standard `LIMIT 10 OFFSET 20` ko MySQL ke short syntax mein kaise likhoge?
@options
- `LIMIT 10, 20`
- `LIMIT 20, 10`
- `TOP 10 OFFSET 20`
- `FETCH 10 SKIP 20`
@answer 2
@explain MySQL ke `LIMIT a, b` mein pehla number offset hai aur doosra count. Ulta likhna bahut common bug hai.
:::

::: quiz
@q PostgreSQL mein `ORDER BY bonus ASC` karne par NULL bonus wali rows kahan aayengi?
@options
- Sabse pehle
- Sabse last
- Random jagah
- Result mein aayengi hi nahi
@answer 2
@explain Postgres (aur Oracle) NULL ko sabse bada maante hain, toh ASC mein woh last aata hai. SQLite aur MySQL mein ulta hai: ASC mein NULL pehle. Control ke liye Postgres mein `NULLS FIRST` / `NULLS LAST`.
:::

::: card
@q SELECT query ka logical order of execution kya hai?
@a FROM (+ JOINs) → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT/OFFSET. Isi wajah se WHERE mein SELECT alias ya aggregate use nahi hota, lekin ORDER BY mein alias chal jaata hai. Optimizer physically reorder kar sakta hai, lekin result isi order jaisa hota hai.
:::

::: card
@q `WHERE col = NULL` kaam kyun nahi karta?
@a SQL three-valued logic use karta hai: TRUE, FALSE, UNKNOWN. NULL matlab "unknown", aur unknown se koi bhi comparison UNKNOWN deta hai. WHERE sirf TRUE rows rakhta hai, toh zero rows aati hain. `IS NULL` / `IS NOT NULL` use karo.
:::

::: card
@q `!=` aur `NOT IN` NULL values ke saath kya karte hain?
@a Dono NULL rows ko chupchaap drop kar dete hain, kyunki `NULL != 1` UNKNOWN hai. Aur agar `NOT IN` ki list (ya subquery) mein ek bhi NULL hai toh koi row nahi aati. Fix: `OR col IS NULL` add karo, subquery ke liye `NOT EXISTS` use karo.
:::

::: card
@q WHERE aur HAVING mein kya farq hai?
@a WHERE grouping se pehle individual rows filter karta hai. HAVING GROUP BY ke baad groups ko filter karta hai, isliye usme aggregates (`COUNT(*) > 5`) chalte hain. Jo filter row-level pe ho sakta hai woh WHERE mein daalo, kyunki usse grouping ke liye kam rows bachti hain aur query fast hoti hai.
:::

::: card
@q DELETE, TRUNCATE aur DROP mein kya farq hai?
@a DELETE (DML) rows hatata hai, WHERE le sakta hai, row-by-row log hota hai, triggers chalte hain, rollback ho sakta hai. TRUNCATE (DDL) saari rows ek saath hatata hai, WHERE nahi, row triggers nahi chalte, bahut fast. MySQL mein auto-increment reset karta hai aur implicit commit karta hai (rollback nahi). Postgres mein transaction ke andar rollback ho sakta hai, aur identity reset ke liye `RESTART IDENTITY` likhna padta hai. DROP poori table (structure, indexes, data) hi mita deta hai.
:::

::: card
@q Production code mein `SELECT *` kyun avoid karte hain?
@a Teen reasons. (1) Zaroorat se zyada data disk se padha aur network pe bheja jaata hai. (2) Covering index ka fayda nahi milta, DB ko table rows padhni padti hain. (3) Schema change (naya column, column order) hone pe code ya mapping toot sakti hai. Explicit columns likho.
:::

::: card
@q Primary key aur unique key mein kya farq hai?
@a Primary key har row ko uniquely identify karti hai, NULL allowed nahi, aur ek table mein sirf ek hoti hai. InnoDB mein yahi clustered index hoti hai. Unique key bhi duplicates rokti hai, lekin ek table mein kai ho sakti hain aur usually NULL allowed hota hai (MySQL/Postgres mein multiple NULLs bhi chalte hain, kyunki NULL kisi ke barabar nahi).
:::

::: card
@q Kya WHERE clause mein SELECT ka column alias use kar sakte hain?
@a Standard SQL mein nahi, kyunki WHERE, SELECT se pehle chalta hai, toh alias tab tak bana hi nahi hota. MySQL aur Postgres error dete hain. Fix: expression WHERE mein dobara likho, ya subquery/CTE mein wrap karke bahar filter karo. ORDER BY mein alias chalta hai. (SQLite non-standard tareeke se WHERE mein bhi allow kar deta hai.)
:::

::: card
@q LIMIT/OFFSET pagination ki problem kya hai aur alternative kya hai?
@a Badi OFFSET pe DB ko skip ki jaane wali saari rows padh ke phenkni padti hain, toh deep pages slow ho jaate hain. Aur beech mein naya data insert hua toh rows duplicate ya miss ho sakti hain. Alternative keyset (seek) pagination hai: `WHERE (sort_col, id) < (last_val, last_id) ORDER BY sort_col DESC, id DESC LIMIT n`. Yeh index pe seedha jump karta hai.
:::

::: card
@q SQL commands ki categories kaunsi hain: DDL, DML, DCL, TCL?
@a DDL (structure): CREATE, ALTER, DROP, TRUNCATE. DML (data): SELECT, INSERT, UPDATE, DELETE (kuch log SELECT ko alag DQL bolte hain). DCL (permissions): GRANT, REVOKE. TCL (transactions): COMMIT, ROLLBACK, SAVEPOINT.
:::

::: card
@q DISTINCT aur GROUP BY mein kya farq hai?
@a Sirf duplicates hatane ke liye dono same result dete hain, aur optimizer aksar same plan banata hai. Farq intent ka hai. DISTINCT poori selected row ko unique karta hai. GROUP BY groups banata hai jinpe aggregates (COUNT, SUM) lag sakte hain. Aggregate chahiye toh GROUP BY, sirf unique values chahiye toh DISTINCT.
:::

::: card
@q NULL-safe equality kaise check karte hain?
@a Normal `=` NULL pe UNKNOWN deta hai. Standard SQL (Postgres) mein `a IS NOT DISTINCT FROM b` (NULL = NULL ko TRUE maanta hai). MySQL mein `a <=> b`. SQLite mein `a IS b`. Portable tareeka: `(a = b OR (a IS NULL AND b IS NULL))`.
:::
