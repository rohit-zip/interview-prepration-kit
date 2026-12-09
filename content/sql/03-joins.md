# JOINs

Ab tak har query ek hi table pe chali. Lekin chapter 2 ke end mein ek kami dikhi thi: report mein `dept_id = 4` aa raha tha, "Marketing" nahi, kyunki naam doosri table mein rehta hai. Real sawaalon ka answer lagbhag kabhi ek table mein nahi milta. "Kis customer ne kitna kharcha kiya?" ke liye `customers`, `orders` aur `order_items` teeno chahiye. Tables ko jodne ka tool hai **JOIN**.

SQL interviews mein JOIN sabse bada filter hai. Syntax 5 minute ka kaam hai, lekin galat join type, row multiplication aur ON vs WHERE jaise traps mein experienced log bhi phaste hain. Pehle chhoti toy tables pe mental model pakka karenge, phir real data pe har trap dekhenge.

::: note
Playground abhi bhi **SQLite** hai. RIGHT JOIN aur FULL OUTER JOIN SQLite mein 3.39 (2022) se hain, aur playground usse naya hai, toh har join chalega. MySQL mein FULL OUTER JOIN aaj bhi nahi hai, workaround neeche hai. Chapter 1 ke table aliases (`FROM employees AS e`) ab har query mein lagenge.
:::

## Data alag-alag tables mein kyun hota hai

Socho `employees` ki har row mein department ka naam aur location bhi likha hota:

| emp_id | first_name | dept_name | dept_location |
|---|---|---|---|
| 23 | Swati | HR | Pune |
| 24 | Varun | HR | Pune |

Ab HR ka naam "People" ho gaya. Har HR employee ki row update karni padegi, aur ek bhi chhooti toh ek department ke do naam ho gaye. Isliye relational design ka basic rule hai: **ek fact, ek jagah**. Department ka naam sirf `departments` mein, ek baar; `employees` mein bas `dept_id`, jo `departments.dept_id` ko point karta hai (foreign key). Is idea ko **normalization** kehte hain, poora [chapter 13](#/topic/sql-13) uspe hai.

Iski keemat yeh hai ki padhte waqt data wapas jodna padta hai. JOIN do tables ki rows ko ek condition ke basis pe pair karke ek nayi, chaudi (wide) result table banata hai. Hamare practice databases ke rishte:

| Database | Rishta | Kis column se |
|---|---|---|
| company | employee → department | `employees.dept_id = departments.dept_id` |
| company | employee → manager (same table) | `employees.manager_id = employees.emp_id` |
| company | employee ↔ project (many-to-many) | bridge table `employee_projects` |
| shop | order → customer | `orders.customer_id = customers.customer_id` |
| shop | order ↔ product (many-to-many) | bridge table `order_items` |
| shop | customer → referrer (same table) | `customers.referred_by = customers.customer_id` |
| school | course → teacher | `courses.teacher_id = teachers.teacher_id` |
| school | student ↔ course (many-to-many) | bridge table `enrollments` |

## JOIN ka mental model

Ek line yaad kar lo, baaki chapter isi se nikalta hai:

> **Left table ki har row ke liye, right table ki woh saari rows dhoondho jinke saath ON condition TRUE hai. Har match ek output row hai.**

"Saari" pe dhyan do. Ek left row ke 3 matches hain toh output mein 3 rows. Zero matches hain toh join type decide karta hai ki woh row bachegi ya jaayegi.

Java mein yeh literally ek nested loop hai:

```java nocheck
for (Employee e : employees) {                                  // left table
    for (Department d : departments) {                          // right table
        if (e.deptId != null && e.deptId.equals(d.deptId)) {    // ON condition
            result.add(new Row(e, d));                          // every match = one output row
        }
    }
}
```

`e.deptId != null` wala check dhyan se dekho. SQL mein `NULL = NULL` TRUE nahi, UNKNOWN hota hai (chapter 1), toh **NULL key wali row kabhi kisi se match nahi karti**.

Poore chapter ke liye do chhoti toy tables. Yeh playground mein nahi hain, sirf samajhne ke liye:

**emp**

| emp_id | name | dept_id |
|---|---|---|
| 1 | Asha | 10 |
| 2 | Bala | 10 |
| 3 | Chetan | 20 |
| 4 | Dev | NULL |

**dept**

| dept_id | dept_name |
|---|---|
| 10 | Engineering |
| 20 | Sales |
| 30 | Legal |

Teen cheezein note karo: Engineering ke do employees hain (one-to-many), Dev ka department NULL hai, aur Legal mein koi nahi. Yahi teen cases har join type ka behaviour decide karte hain.

## INNER JOIN: sirf matching pairs

```sql
SELECT e.name, d.dept_name
FROM emp e
INNER JOIN dept d ON e.dept_id = d.dept_id;
```

| name | dept_name |
|---|---|
| Asha | Engineering |
| Bala | Engineering |
| Chetan | Sales |

- Asha aur Bala dono ko Engineering mila, toh **Engineering do baar** aaya. Right side ki row ka repeat hona bilkul normal hai.
- Dev gayab: NULL kisi se match nahi karta.
- Legal gayab: kisi left row ne usse match nahi kiya.

INNER JOIN = sirf woh pairs jo dono taraf match hue. `INNER` keyword optional hai; akela `JOIN` likho toh bhi INNER hi hai.

Real data pe, Pune mein baithne wale employees aur unke departments:

```sql
SELECT e.first_name, d.dept_name, d.location
FROM employees e
JOIN departments d ON e.dept_id = d.dept_id
WHERE e.city = 'Pune'
ORDER BY e.first_name;
```

| first_name | dept_name | location |
|---|---|---|
| Aditya | Engineering | Bengaluru |
| Diya | Engineering | Bengaluru |
| Ishaan | Engineering | Bengaluru |
| Kavya | Engineering | Bengaluru |
| Swati | HR | Pune |
| Varun | HR | Pune |

Teen habits abhi se daal lo:

1. **Har table ko chhota alias do aur har column qualify karo** (`e.first_name`, `d.dept_name`). `dept_id` dono tables mein hai, toh bina prefix ke SQLite `ambiguous column name: dept_id` deta hai (MySQL, Postgres bhi).
2. **Rishta ON mein, filter WHERE mein.** INNER JOIN mein dono jagah result same hai, outer joins mein nahi (section neeche hai).
3. **Purana comma syntax** (`FROM employees e, departments d WHERE e.dept_id = d.dept_id`) bhi INNER JOIN hai. Khud mat likho: WHERE wali condition bhooli toh chupchaap cross join ban jaata hai.

## LEFT JOIN: left ki har row bachegi

LEFT JOIN = INNER JOIN ke saare pairs **plus** left table ki woh rows jinka koi match nahi mila. Aisi rows mein right table ke saare columns NULL se bhar diye jaate hain.

```sql
SELECT e.name, d.dept_name
FROM emp e
LEFT JOIN dept d ON e.dept_id = d.dept_id;
```

| name | dept_name |
|---|---|
| Asha | Engineering |
| Bala | Engineering |
| Chetan | Sales |
| Dev | NULL |

Dev wapas aa gaya, `dept_name` NULL ke saath. Legal ab bhi nahi hai, kyunki LEFT JOIN sirf left side ko bachata hai. Guarantee: **LEFT JOIN ka output kam se kam utni rows ka hota hai jitni left table mein hain**; multiple matches se zyada ho sakti hain, kam kabhi nahi. `LEFT OUTER JOIN` same cheez hai.

Real data pe, 1.5 lakh ya zyada kamaane wale log aur unke departments:

```sql
SELECT e.first_name, d.dept_name
FROM employees e
LEFT JOIN departments d ON e.dept_id = d.dept_id
WHERE e.salary >= 150000
ORDER BY e.salary DESC;
```

| first_name | dept_name |
|---|---|
| Rajesh | NULL |
| Priya | Engineering |
| Vikram | Finance |
| Neha | Product |
| Amit | Sales |
| Ananya | Engineering |
| Aditya | Engineering |

INNER JOIN hota toh CEO Rajesh gayab ho jaata, aur "top earners" report se company ka sabse bada earner hi missing hota. Yeh WHERE **left** table (`e.salary`) pe hai, isliye safe hai. Right table pe WHERE lagane se kya hota hai, woh "ON vs WHERE" section mein.

::: tip
Kaunsa join? Khud se poochho: **"Kya mujhe har X chahiye, chahe uska Y ho ya na ho?"** Haan, toh X ko left (FROM) mein rakho aur LEFT JOIN karo. "Har customer aur uske orders" mein woh customer bhi chahiye jisne kuch nahi khareeda? Toh `customers LEFT JOIN orders`.
:::

### LEFT JOIN + COUNT: `COUNT(*)` galat, `COUNT(right.col)` sahi

Chapter 2 ke end mein yeh trap preview kiya tha. Har department ke projects gino, zero wale bhi:

```sql
SELECT d.dept_name,
       COUNT(*)            AS wrong_count,
       COUNT(p.project_id) AS projects
FROM departments d
LEFT JOIN projects p ON p.dept_id = d.dept_id
GROUP BY d.dept_id, d.dept_name;
```

| dept_name | wrong_count | projects |
|---|---|---|
| Engineering | 3 | 3 |
| Product | 1 | 1 |
| Sales | 1 | 1 |
| Marketing | 1 | 1 |
| HR | 1 | 1 |
| Finance | 1 | 1 |
| Legal | 1 | 0 |

Legal ka koi project nahi, phir bhi LEFT JOIN ne uski ek row rakhi (project wale columns NULL). `COUNT(*)` rows ginta hai, toh 1. `COUNT(p.project_id)` NULL skip karta hai, toh 0. **LEFT JOIN ke baad hamesha right table ka koi NOT NULL column gino**, PK sabse safe hai.

GROUP BY mein `d.dept_id, d.dept_name` dono kyun? `dept_name` SELECT mein hai, toh golden rule ke hisaab se GROUP BY mein chahiye. `dept_id` isliye ki agar kabhi do departments ka naam same ho, toh woh ek group mein merge na ho jaayein.

## Anti-join: "jinka koi match nahi"

"Kaunse customers ne kabhi order nahi kiya?", "Kaunse products kabhi nahi bike?", "Kis project pe koi kaam nahi kar raha?" Teeno ek hi shape ke sawaal hain, aur is shape ko **anti-join** kehte hain. Teen tareeke hain.

### 1. LEFT JOIN + IS NULL

```sql
SELECT p.project_id, p.project_name
FROM projects p
LEFT JOIN employee_projects ep ON ep.project_id = p.project_id
WHERE ep.project_id IS NULL;
```

| project_id | project_name |
|---|---|
| 8 | Annual Audit |

LEFT JOIN ne har project rakha. Jiska koi match nahi tha, uski `ep` wali columns NULL hain, aur WHERE ne sirf wahi rows rakhi. Bas itna hi.

::: warn
`IS NULL` check **right table ke aise column pe karo jo kabhi NULL nahi hota**: uska PK, ya ON wala join column (matched row mein woh NULL ho hi nahi sakta, warna `=` TRUE kaise hota). Agar kisi nullable column pe check kiya, jaise `ep.hours_per_week IS NULL`, toh woh matched rows bhi aa jaayengi jinme hours bas khaali hain. Answer galat, aur koi error nahi.
:::

### 2. NOT EXISTS (chapter 4 ka preview)

```sql
SELECT p.project_id, p.project_name
FROM projects p
WHERE NOT EXISTS (
  SELECT 1 FROM employee_projects ep WHERE ep.project_id = p.project_id
);
```

Padhne mein seedhi English hai: "woh projects jinke liye koi assignment exist nahi karta". Aise correlated subqueries [chapter 4](#/topic/sql-04) mein detail se hain.

### 3. NOT IN, aur uska NULL trap

```sql
-- Departments with no employees? Looks right...
SELECT dept_name
FROM departments
WHERE dept_id NOT IN (SELECT dept_id FROM employees);
-- Returns 0 rows. Legal should be there.
```

Yeh wahi [chapter 1 wala NOT IN + NULL trap](#/topic/sql-01) hai, ab asli data pe. Subquery ki list mein Rajesh aur Farhan ki wajah se NULL hai. `7 NOT IN (1, 2, ..., NULL)` banta hai `7 <> 1 AND ... AND 7 <> NULL`, aur aakhri hissa UNKNOWN hai, toh poori condition UNKNOWN. Ek NULL ne poora result kha liya. Fix: subquery mein `WHERE dept_id IS NOT NULL` lagao, ya behtar, pehle do tareekon mein se koi use karo.

| Tareeka | NULL safe? | Kab use karo |
|---|---|---|
| `LEFT JOIN ... WHERE right.key IS NULL` | ✓ | Default choice; har DB mein chalta hai, readable hai |
| `NOT EXISTS (...)` | ✓ | Utna hi achha; Postgres aur MySQL 8 dono ko andar anti-join plan mein badal dete hain |
| `NOT IN (subquery)` | ✗ | Sirf tab jab subquery ka column NOT NULL ho |

::: interview
"Customers who never ordered" ke baad interviewer aksar poochta hai "koi aur tareeka?" LEFT JOIN + IS NULL likho, phir NOT EXISTS bolo, aur NOT IN ka NULL trap **khud se** mention karo. Yeh teesri line hi tumhe baaki candidates se alag karti hai.
:::

## RIGHT JOIN: ulta LEFT JOIN

RIGHT JOIN right table ki har row bachata hai:

```sql
SELECT e.name, d.dept_name
FROM emp e
RIGHT JOIN dept d ON e.dept_id = d.dept_id;
```

| name | dept_name |
|---|---|
| Asha | Engineering |
| Bala | Engineering |
| Chetan | Sales |
| NULL | Legal |

Ab Legal aaya aur Dev gaya. `A RIGHT JOIN B` exactly `B LEFT JOIN A` hai, bas columns ka order alag. Isliye zyada tar teams RIGHT JOIN likhti hi nahi: "jo table poori chahiye woh FROM mein, phir LEFT JOIN" ek consistent rule hai, aur padhne wale ko direction flip nahi karni padti. Interview mein bhi tables swap karke LEFT likho.

## FULL OUTER JOIN: dono taraf ke bache hue

FULL OUTER JOIN = saare matched pairs, plus left ke unmatched, plus right ke unmatched.

```sql
SELECT e.name, d.dept_name
FROM emp e
FULL OUTER JOIN dept d ON e.dept_id = d.dept_id;
```

| name | dept_name |
|---|---|
| Asha | Engineering |
| Bala | Engineering |
| Chetan | Sales |
| Dev | NULL |
| NULL | Legal |

Iska main use case hai **reconciliation**: do systems ka data milaana, jaise bank statement vs ledger, ya teachers vs courses. Kaun kisi se match nahi hua, dono taraf se? `WHERE left.key IS NULL OR right.key IS NULL` lagao toh sirf mismatches bachte hain.

### MySQL mein FULL JOIN nahi hai

MySQL aaj bhi FULL OUTER JOIN support nahi karta. Workaround: ek LEFT JOIN, plus doosri direction ka anti-join, dono `UNION ALL` se jode hue (UNION chapter 6 mein detail se):

```sql
SELECT e.first_name, d.dept_name
FROM employees e
LEFT JOIN departments d ON e.dept_id = d.dept_id
UNION ALL
SELECT e.first_name, d.dept_name
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
WHERE e.emp_id IS NULL;
```

Pehla hissa saare 28 employees deta hai, doosra sirf unmatched department (Legal): total 29, bilkul FULL JOIN jitna. Internet pe aksar do LEFT JOINs ke beech `UNION` milta hai. Woh duplicate rows bhi hata deta hai, toh do genuinely same rows (same naam, same department) mein se ek chupchaap gayab ho jaayegi. `UNION ALL` + anti-join exact hai.

### Chaaron ek nazar mein

| Join | emp ka unmatched (Dev) | dept ka unmatched (Legal) | Toy output rows |
|---|---|---|---|
| INNER | ✗ | ✗ | 3 |
| LEFT | ✓ | ✗ | 4 |
| RIGHT | ✗ | ✓ | 4 |
| FULL OUTER | ✓ | ✓ | 5 |

## SELF JOIN: ek table, do roles

`employees.manager_id` usi table ke `emp_id` ko point karta hai. "Har employee aur uske manager ka naam" ke liye same table ko FROM mein do baar laao, do alag aliases ke saath, jaise woh do alag tables hon:

```sql
SELECT e.emp_id,
       e.first_name AS employee,
       m.first_name AS manager
FROM employees e                                  -- e = the employee
LEFT JOIN employees m ON e.manager_id = m.emp_id  -- m = same table, playing "manager"
WHERE e.emp_id IN (1, 2, 6, 9, 27)
ORDER BY e.emp_id;
```

| emp_id | employee | manager |
|---|---|---|
| 1 | Rajesh | NULL |
| 2 | Priya | Rajesh |
| 6 | Ananya | Priya |
| 9 | Arjun | Ananya |
| 27 | Farhan | Priya |

Self join mein koi naya syntax nahi hai. Bas teen baatein:

- **Aliases zaroori hain**, warna DB ko pata hi nahi ki `first_name` kaunsi copy ka hai.
- **ON ki direction dhyan se.** `e.manager_id = m.emp_id` = "e ka manager m hai". Ulta likha toh m, e ka **report** ban jaayega. Meaningful aliases (`e`/`m`, `emp`/`mgr`) rakho, `a`/`b` nahi.
- CEO ka `manager_id` NULL hai, isliye LEFT JOIN. INNER hota toh Rajesh gayab.

### Do levels: skip-level manager

Teesri copy jodo toh manager ka manager mil jaata hai:

```sql
SELECT e.first_name  AS employee,
       m.first_name  AS manager,
       mm.first_name AS skip_level
FROM employees e
JOIN employees m  ON e.manager_id = m.emp_id
JOIN employees mm ON m.manager_id = mm.emp_id
WHERE e.dept_id = 1;
```

Isse Arjun → Ananya → Priya aur Ishaan → Aditya → Priya jaisi rows milti hain. Har level ek aur self join hai. Lekin "poori chain, chahe 10 level gehri ho" fixed number ke joins se nahi hoti, uske liye recursive CTE chahiye ([chapter 7](#/topic/sql-07)).

### Pairs: `<` wali trick

Same salary wale employees ke pairs:

```sql
SELECT e1.first_name, e2.first_name, e1.salary
FROM employees e1
JOIN employees e2 ON e1.salary = e2.salary
                 AND e1.emp_id < e2.emp_id;
```

| first_name | first_name | salary |
|---|---|---|
| Rohan | Sneha | 140000 |
| Arjun | Kavya | 95000 |
| Pooja | Nikhil | 75000 |
| Diya | Gaurav | 60000 |

`e1.emp_id < e2.emp_id` hata ke chalao: **36 rows**. Har employee khud se match karta hai (28 "Rohan-Rohan" rows), aur har asli pair do baar aata hai (Rohan-Sneha, Sneha-Rohan). `<>` sirf self-pairs hatata hai (8 rows). `<` dono problems hata deta hai: har pair exactly ek baar.

## CROSS JOIN: har row × har row

CROSS JOIN koi condition nahi leta. Left ki har row right ki har row ke saath pair hoti hai: **m × n rows**. Ise Cartesian product kehte hain.

```sql
SELECT s.size, c.color
FROM sizes s
CROSS JOIN colors c;     -- 3 sizes x 2 colors = 6 rows
```

| size | color |
|---|---|
| S | Red |
| S | Black |
| M | Red |
| M | Black |
| L | Red |
| L | Black |

(`sizes` aur `colors` bhi toy tables hain.) Real data pe `departments CROSS JOIN projects` 7 × 8 = 56 rows deta hai.

Kab kaam ka hai:

- **Saari combinations**: T-shirt ke saare variants, ya har student × har course (exercise 17).
- **Zero-fill reports**: "har din × har product ki sales, jis din kuch nahi bika wahan 0". Calendar × products ka CROSS JOIN se poora grid banao, phir actual sales us grid pe LEFT JOIN karo, `COALESCE(SUM(...), 0)` ke saath. GROUP BY khud missing combinations nahi banata (chapter 2 ka "missing months" trap). LeetCode SQL 50 ka "Students and Examinations" isi shape ka hai.

::: warn
Accidental cross join production ka classic incident hai: comma syntax mein join condition bhool gaye, aur 1 lakh × 1 lakh = 1000 crore rows. Join ke baad row count achanak bahut bada dikhe toh pehle ON check karo. SQLite aur MySQL mein bina ON ka `JOIN` bhi chupchaap cross join ban jaata hai; Postgres syntax error deta hai.
:::

## 3 ya zyada tables: join path padhna

3-4 tables jodna normal hai. Likhne se pehle **join path** socho: jo columns chahiye woh kin tables mein hain, aur unke beech kaunsa raasta hai.

```mermaid
flowchart LR
  departments -- dept_id --> employees
  departments -- dept_id --> projects
  employees -- emp_id --> employee_projects
  projects -- project_id --> employee_projects
```

"Kaun kis project pe kaam karta hai" ke liye `employees` aur `projects` chahiye, lekin dono ke beech koi direct column nahi: ek employee kai projects pe, ek project pe kai employees (**many-to-many**). Aise rishte ke beech ek **bridge** (junction) table hoti hai, yahan `employee_projects`. Path: `employees → employee_projects → projects`.

```sql
SELECT e.first_name, p.project_name, ep.role
FROM employees e
JOIN employee_projects ep ON ep.emp_id = e.emp_id
JOIN projects p           ON p.project_id = ep.project_id
ORDER BY p.project_name, e.first_name;
```

Step by step padho: pehle `e` aur `ep` jude, phir us result ke saath `p`. Har naye JOIN ka ON pichhli kisi table se link hona chahiye, warna woh table effectively cross join ho gayi.

::: warn
**LEFT JOIN ki chain INNER JOIN se toot jaati hai.** `departments d LEFT JOIN projects p ON ... JOIN employee_projects ep ON ep.project_id = p.project_id` mein Legal (koi project nahi) ka `p.project_id` NULL hai, toh agla INNER JOIN Legal ko gira dega. Rule: **jis table ko LEFT JOIN se bachaya, uske aage ki tables bhi LEFT JOIN se jodo.**
:::

## Row multiplication (fan-out): JOIN + SUM ka sabse mehenga bug

Mental model ka "har match ek output row" wala hissa yahan kaatta hai. Sawaal: "Har department ke projects ka total budget, aur un projects pe har hafte kitne ghante lag rahe hain." Seedha likha:

```sql
-- WRONG: budget gets multiplied
SELECT d.dept_name,
       SUM(p.budget)          AS total_budget,
       SUM(ep.hours_per_week) AS total_hours
FROM departments d
JOIN projects p           ON p.dept_id = d.dept_id
JOIN employee_projects ep ON ep.project_id = p.project_id
GROUP BY d.dept_id, d.dept_name;
```

Engineering ka `total_budget` aaya **425 lakh**. Asli budget hai 50 + 35 + 40 = **125 lakh**. Kya hua? Join ke baad Engineering ki rows dekho:

| project_name | budget | emp_id (from ep) |
|---|---|---|
| Payments Revamp | 5000000 | 7 |
| Payments Revamp | 5000000 | 8 |
| Payments Revamp | 5000000 | 9 |
| Payments Revamp | 5000000 | 28 |
| Mobile App v2 | 3500000 | 7 |
| Mobile App v2 | 3500000 | 10 |
| Mobile App v2 | 3500000 | 12 |
| Data Platform | 4000000 | 6 |
| Data Platform | 4000000 | 13 |
| Data Platform | 4000000 | 27 |

Payments Revamp pe 4 log hain, toh uska budget 4 baar aaya: 50 × 4 + 35 × 3 + 40 × 3 = 425 lakh. Hours sahi hain (hours assignment ki property hai), budget galat (budget project ki property hai). Isko **fan-out** kehte hain: one-to-many join ke baad "one" side ki values utni baar repeat hoti hain jitne "many" hain. Koi error nahi aata, aur bade numbers believable lagte hain. Yahi isse khatarnaak banata hai.

Isliye har join ke baad pehle bolo ki **ek row kis cheez ko represent karti hai** (result ka *grain*). Yahan grain = "ek assignment": hours SUM karna safe hai, budget nahi.

Teen fixes:

1. **Pehle aggregate, phir join.** Many side ko pehle "har key ki ek row" mein collapse karo, phir jodo. Isme subquery lagti hai (chapter 4), abhi sirf preview:

```sql
SELECT d.dept_name,
       SUM(p.budget) AS total_budget,
       SUM(h.hours)  AS total_hours
FROM departments d
JOIN projects p ON p.dept_id = d.dept_id
LEFT JOIN (SELECT project_id, SUM(hours_per_week) AS hours
           FROM employee_projects
           GROUP BY project_id) h ON h.project_id = p.project_id
GROUP BY d.dept_id, d.dept_name;
```

`h` mein har project ki ek hi row hai, toh project ki row multiply nahi hoti. Engineering: 12500000 aur 320, dono sahi.

2. **Counts ke liye `COUNT(DISTINCT ...)`.** "Kitne projects" chahiye toh fan-out ke baad bhi `COUNT(DISTINCT p.project_id)` sahi deta hai (Engineering ke 3). `COUNT(*)` ya `COUNT(p.project_id)` assignments gin lega (10).

3. **Jo table zaroori nahi, use join mat karo.** Sirf budget chahiye tha toh `employee_projects` jodne ki zaroorat hi nahi thi.

::: warn
`SUM(DISTINCT p.budget)` wala jugaad mat karo. Yeh unique budget *values* jodta hai, unique projects nahi. Kal do projects ka budget 40 lakh hua toh ek gayab. DISTINCT COUNT ke saath id pe theek hai, SUM ke saath nahi.
:::

::: interview
"Report mein revenue double aa raha hai, kya check karoge?" Answer: join ke baad grain. Aggregate hata ke ek key ki raw rows dekhunga ki ek order kitni baar aa raha hai. Fan-out mila toh many side pehle aggregate karunga, ya counts ke liye COUNT(DISTINCT). `SELECT DISTINCT` laga dena fix nahi, bug ko dhakna hai.
:::

## ON vs WHERE: outer join ka sabse bada trap

INNER JOIN mein filter ON mein likho ya WHERE mein, result same. **LEFT JOIN mein nahi.** Sawaal: "Har department mein kitne log 1.5 lakh ya zyada kamaate hain? Jahan koi nahi, wahan 0 dikhao."

```sql
-- Version A: filter in ON
SELECT d.dept_name, COUNT(e.emp_id) AS high_earners
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
                     AND e.salary >= 150000
GROUP BY d.dept_id, d.dept_name;

-- Version B: filter in WHERE
SELECT d.dept_name, COUNT(e.emp_id) AS high_earners
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
WHERE e.salary >= 150000
GROUP BY d.dept_id, d.dept_name;
```

| dept_name | A (ON) | B (WHERE) |
|---|---|---|
| Engineering | 3 | 3 |
| Product | 1 | 1 |
| Sales | 1 | 1 |
| Marketing | 0 | row hi nahi |
| HR | 0 | row hi nahi |
| Finance | 1 | 1 |
| Legal | 0 | row hi nahi |

Version A: 7 rows. Version B: sirf 4. Kyun? Execution order yaad karo: **FROM aur JOIN pehle, WHERE baad mein.**

- **A**: ON condition matching ke waqt lagti hai. Marketing mein kisi ki salary 1.5 lakh nahi, toh koi match nahi mila, aur LEFT JOIN ne Marketing ko NULL ke saath bacha liya. `COUNT(e.emp_id)` = 0.
- **B**: Pehle normal LEFT JOIN hua (Marketing ki 3 rows, Legal ki ek NULL row). Phir WHERE ne har row pe `e.salary >= 150000` check kiya. Marketing ki teeno rows fail. Legal ki row mein `e.salary` NULL hai, `NULL >= 150000` UNKNOWN, row gayi. Jo LEFT JOIN ne bachaya tha, WHERE ne maar diya: result bilkul INNER JOIN jaisa.

Rule:

> **LEFT JOIN mein right table ki condition ON mein likho. WHERE mein right table ki condition LEFT JOIN ko INNER JOIN bana deti hai.** Ek hi exception: `WHERE right.key IS NULL`, jo jaan-boojh ke likha gaya anti-join hai.

Left table ki condition ke saath ulta hota hai. `WHERE d.location = 'Mumbai'` departments ko theek se filter karta hai. Wahi condition ON mein daali (`... ON e.dept_id = d.dept_id AND d.location = 'Mumbai'`) toh **koi department filter nahi hoga**: saare 7 aayenge, bas non-Mumbai walon ke employee columns NULL. LEFT JOIN left ki har row bachata hai, ON chahe kuch bhi bole. Short mein: **left table ka filter WHERE mein, right table ka ON mein.**

::: tip
Postgres aur MySQL ka optimizer yeh pehchaan ke plan mein LEFT JOIN ko INNER JOIN bana deta hai; EXPLAIN mein LEFT dikhega hi nahi. Optimizer ne bug nahi kiya, tumhari query ka matlab hi INNER tha.
:::

## Multiple columns aur non-equi joins

### ON mein ek se zyada condition

ON mein conditions `AND` se jod sakte ho: jab rishta ek column se define nahi hota (composite key), ya "match" ka matlab hi do cheezein ho. Example: kaun employees apne department ke HQ city mein baithte hain?

```sql
SELECT e.first_name, e.city, d.dept_name
FROM employees e
JOIN departments d ON e.dept_id = d.dept_id
                  AND e.city = d.location;
```

18 rows. Baaki 8 log remote hain (jaise Sneha Hyderabad mein, Engineering Bengaluru mein). Composite keys ka classic case bridge tables hain: `enrollments` ka PK `(student_id, course_id)` hai, toh ek (student, course) pair match karna ho toh **dono** columns ON mein chahiye. Ek bhoole toh rows multiply.

### Non-equi join: `=` ke alawa

ON mein `=` zaroori nahi. `<`, `>`, `BETWEEN`, kuch bhi jo TRUE/FALSE de. Classic use hai **ranges**. Socho ek `salary_bands` table hai:

| band | min_salary | max_salary |
|---|---|---|
| L1 | 0 | 79999 |
| L2 | 80000 | 149999 |
| L3 | 150000 | 999999 |

```sql
SELECT e.first_name, e.salary, b.band
FROM employees e
JOIN salary_bands b ON e.salary BETWEEN b.min_salary AND b.max_salary;
```

Har employee ka band, bina CASE ke; bands badle toh query nahi, table badlo. Tax slabs, discount tiers, "us date pe kaunsa price valid tha" (`o.order_date BETWEEN pr.valid_from AND pr.valid_to`), sab isi shape ke hain. Ranges overlap na karein, warna ek row do bands se match karegi aur fan-out.

Self join ke saath bhi non-equi chalta hai. "Har employee se zyada kamaane wale kitne log hain?":

```sql
SELECT e1.first_name, e1.salary, COUNT(e2.emp_id) AS earn_more
FROM employees e1
LEFT JOIN employees e2 ON e2.salary > e1.salary
GROUP BY e1.emp_id, e1.first_name, e1.salary
ORDER BY e1.salary DESC;
```

Rajesh 0, Priya 1, Vikram 2, Neha 3... Window functions se pehle "rank" aise hi nikalte the, aur "Nth highest salary" ka ek purana solution isi pe hai. Lekin har row har row se compare hoti hai, O(n²). [Chapter 8](#/topic/sql-08) ka `DENSE_RANK()` behtar hai.

## USING aur NATURAL JOIN

Jab dono tables mein join column ka **naam same** ho, toh `USING` short hai:

```sql
SELECT first_name, dept_name, dept_id
FROM employees
JOIN departments USING (dept_id);
```

Yeh `ON employees.dept_id = departments.dept_id` jaisa hi hai, bas output mein `dept_id` ek hi column banta hai, bina prefix ke. Multiple columns: `USING (student_id, course_id)`.

`NATURAL JOIN` ek kadam aage jaata hai: **dono tables ke saare same-naam wale columns** pe khud equality laga deta hai. Sunne mein convenient, practice mein time bomb:

```sql
SELECT COUNT(*) FROM employees NATURAL JOIN salary_history;          -- 8
SELECT COUNT(*) FROM employees JOIN salary_history USING (emp_id);   -- 21
```

Dono tables mein `emp_id` ke saath `salary` bhi hai. NATURAL JOIN ne `emp_id = emp_id AND salary = salary` laga diya: sirf woh history rows bachi jinki salary current salary ke barabar hai. Koi error nahi, bas 13 rows gayab. Aur kal koi dono tables mein `created_at` jod de, toh har NATURAL JOIN query ka matlab chupchaap badal jaayega. **NATURAL JOIN production mein mat likho.** USING theek hai, ON sabse explicit hai.

## Database JOIN andar se kaise chalata hai

Result logically wahi hai jo nested loop deta, lekin DB teen main algorithms mein se chunta hai:

| Algorithm | Idea | Kab best | Java analogy |
|---|---|---|---|
| Nested loop | Har outer row ke liye inner table scan karo. Inner ke join column pe index ho toh scan ki jagah index lookup | Chhota outer side + inner pe index; non-equi conditions | Do `for` loops (index ho toh andar `TreeMap.get`) |
| Hash join | Chhoti table ka join key pe hash table banao (build), phir badi table ki har row se lookup (probe) | Badi tables, `=` condition, index nahi | Pehle `Map<Key, List<Row>>`, phir `map.get(key)` |
| Merge join | Dono inputs join key pe sorted hon toh do pointers saath-saath chalao | Dono already sorted (index ya pichhle sort se) | Merge sort ka merge step |

- Bina index ke nested loop O(n × m) hai, isliye join columns (foreign keys) pe index standard practice hai. Indexes aur EXPLAIN [chapter 12](#/topic/sql-12) mein.
- Hash join sirf equality pe chalta hai. Range join (`BETWEEN`) ke liye nested loop ya merge.
- INNER JOIN mein tables ka order result nahi badalta, optimizer khud best order chunta hai. Outer join mein order matter karta hai, kyunki "kaunsi side bachegi" usi pe depend hai.

::: note
SQLite sirf nested loop karta hai, lekin zaroorat pade toh temporary (automatic) index bana leta hai. MySQL 8.0.18 se hash join bhi karta hai, PostgreSQL teeno. Interview mein "hash join vs nested loop" ka trade-off bol paana SDE-2 level pe achha signal hai.
:::

## Interview angle

| Sawaal kaisa dikhta hai | Pattern |
|---|---|
| "X ke saath uske Y ka naam dikhao" | INNER JOIN |
| "Har X dikhao, Y ho ya na ho" / "missing ho toh NULL" | LEFT JOIN |
| "X jinka koi Y nahi" / "kabhi nahi kiya" | Anti-join: LEFT JOIN + `IS NULL`, ya NOT EXISTS |
| "Har X ka count, zero wale bhi" | LEFT JOIN + `COUNT(right.pk)` |
| "Employee aur uska manager" / "manager se zyada salary" | Self join |
| "Same X wale pairs" | Self join + `a.id < b.id` |
| "Har A × har B ka record, missing ho toh 0" | CROSS JOIN + LEFT JOIN |
| "Dono taraf ke mismatches" | FULL OUTER JOIN (MySQL mein UNION ALL workaround) |
| "Value kis range/slab mein hai" | Non-equi join, `BETWEEN` |

Teen classics jo baar-baar aate hain:

**1. Customers who never ordered.** Anti-join. NOT IN ka trap khud se bolna mat bhoolna.

**2. Employees earning more than their manager.**

```sql
SELECT e.first_name
FROM employees e
JOIN employees m ON e.manager_id = m.emp_id
WHERE e.salary > m.salary;
```

Self join ka fayda: ek hi row mein employee aur manager dono ki salary aa gayi, ab compare ek normal WHERE hai. Hamari company mein yeh 0 rows deta hai (pay hierarchy clean hai), toh exercise 6 mein iska twist hai.

**3. Second-degree relations.** Skip-level manager upar dekha. Doosra roop "friends of friends" hai. Socho ek `friends(user_id, friend_id)` table hai, har dosti dono directions mein stored:

```sql
SELECT DISTINCT f1.user_id, f2.friend_id AS suggestion
FROM friends f1
JOIN friends f2 ON f2.user_id = f1.friend_id          -- my friends' friends
LEFT JOIN friends f3 ON f3.user_id = f1.user_id
                    AND f3.friend_id = f2.friend_id   -- already my friend?
WHERE f2.friend_id <> f1.user_id                      -- not me
  AND f3.user_id IS NULL;                             -- not already a friend
```

Is ek query mein aadha chapter hai: self join (teen copies), multi-column anti-join, aur DISTINCT, kyunki do common friends hon toh same suggestion do raaston se aayega. "People you may know" ka SQL version yahi hai.

::: interview
Har JOIN sawaal mein likhne se pehle zor se bolo: "Driving table kaunsi, join type kaunsa, aur join ke baad ek row kya represent karti hai?" Teesra sawaal fan-out bugs pakadta hai, aur dikhata hai ki tum result ka shape soch ke likhte ho.
:::

Exercises ke baad [LeetCode SQL 50](#/topic/sql-lc50) ka "Basic Joins" group shuru kar sakte ho.

## Dialects: SQLite vs MySQL vs PostgreSQL

::: note
**Playground = SQLite. Interviews = usually MySQL ya PostgreSQL.** JOINs mein farq kam hai, lekin yeh yaad rakho:

| Cheez | SQLite (playground) | MySQL | PostgreSQL |
|---|---|---|---|
| INNER / LEFT JOIN | ✓ | ✓ | ✓ |
| RIGHT JOIN | ✓ (3.39+) | ✓ | ✓ |
| FULL OUTER JOIN | ✓ (3.39+) | ✗ (LEFT JOIN + UNION ALL anti-join) | ✓ |
| `JOIN` bina ON ke | cross join ban jaata hai | cross join ban jaata hai | syntax error |
| `USING`, `NATURAL JOIN` | ✓ | ✓ | ✓ |
| Join algorithms | nested loop (+ automatic index) | nested loop, hash join (8.0.18+) | nested loop, hash, merge |
| LEFT JOIN + right table filter in WHERE | INNER jaisa | INNER jaisa | INNER jaisa |

Aakhri row: ON vs WHERE wala trap kisi DB ka bug nahi, SQL ka logic hai, har jagah same.
:::

## Quick recap

- JOIN = left ki har row ke liye right ki saari matching rows; har match ek output row. NULL key kabhi match nahi karti.
- INNER: sirf matches. LEFT: left ki har row, unmatched pe right columns NULL. RIGHT: LEFT ka mirror. FULL: dono taraf ke unmatched bhi.
- Anti-join: `LEFT JOIN ... WHERE right.pk IS NULL` ya `NOT EXISTS`. `NOT IN (subquery)` ek NULL se khaali result deta hai.
- LEFT JOIN ke baad `COUNT(right.pk)`, `COUNT(*)` nahi.
- Self join = same table, do aliases. Pairs ke liye `a.id < b.id`.
- CROSS JOIN = m × n rows; combinations aur zero-fill grids ke liye.
- 3+ tables: pehle join path. Many-to-many ke beech bridge table. LEFT JOIN ke aage bhi LEFT JOIN.
- Fan-out: grain socho; pehle aggregate karo, ya counts ke liye COUNT(DISTINCT).
- LEFT JOIN mein right table ka filter ON mein, left table ka WHERE mein.
- ON mein multiple conditions aur non-equi (`BETWEEN`) chalte hain. USING theek, NATURAL JOIN nahi.
- DB nested loop, hash ya merge join chalata hai; join columns pe index.

Ab neeche ke 18 exercises karo: 1–8 `company`, 9–13 `shop`, 14–17 `school`, aur aakhri wapas `shop` pe. Likhne se pehle har baar socho: driving table kaunsi, join type kaunsa, aur ek output row kya hai.

::: sql sql-03-01
@schema company
@prompt
Har employee ke saath uske department ka **naam** dikhao. Sirf woh employees chahiye jinka department `departments` table mein match karta hai.

Columns, isi order mein: `emp_id`, `first_name`, `dept_name`.

Sort: `emp_id` ascending.

Output mein kitni rows aayi, 28 ya kam? Kaun gayab hua, aur kyun?
@hint
`employees e JOIN departments d ON e.dept_id = d.dept_id`. Har column ko alias se qualify karo.
@solution
SELECT e.emp_id, e.first_name, d.dept_name
FROM employees e
INNER JOIN departments d ON e.dept_id = d.dept_id
ORDER BY e.emp_id;
:::

::: sql sql-03-02
@schema company
@prompt
Pichhli report mein CEO (Rajesh) aur contractor (Farhan) gayab the, kyunki unka `dept_id` NULL hai. HR ko **saare 28 employees** chahiye. Jinka department nahi hai, unke `dept_name` mein NULL aana chahiye.

Columns, isi order mein: `emp_id`, `first_name`, `dept_name`.

Sort: `emp_id` ascending.
@hint
Jis table ki har row chahiye, woh FROM mein (left) rahe. Ab sirf join type badlo.
@solution
SELECT e.emp_id, e.first_name, d.dept_name
FROM employees e
LEFT JOIN departments d ON e.dept_id = d.dept_id
ORDER BY e.emp_id;
:::

::: sql sql-03-03
@schema company
@prompt
Kaunse departments mein **ek bhi employee nahi** hai?

Columns: `dept_id`, `dept_name`. Sort: `dept_id` ascending.

LEFT JOIN + `IS NULL` (anti-join) se karo. Phir ek baar `WHERE dept_id NOT IN (SELECT dept_id FROM employees)` bhi chala ke dekho: answer kahan gaya?
@hint
`departments` left mein, `employees` right mein. WHERE mein right table ke PK (`e.emp_id`) pe `IS NULL`.
@solution
SELECT d.dept_id, d.dept_name
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
WHERE e.emp_id IS NULL
ORDER BY d.dept_id;
:::

::: sql sql-03-04
@schema company
@prompt
Har department ka headcount chahiye, **saare 7 departments** ke saath. Jis department mein koi nahi hai, uska headcount `0` aana chahiye (1 nahi).

Columns, isi order mein: `dept_name`, `headcount`.

Sort: `headcount` descending, tie ho toh `dept_name` ascending.
@hint
`departments LEFT JOIN employees`, phir `GROUP BY d.dept_id, d.dept_name`. `COUNT(*)` NULL wali row ko bhi gin lega; right table ka column gino.
@solution
SELECT d.dept_name, COUNT(e.emp_id) AS headcount
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.dept_id
GROUP BY d.dept_id, d.dept_name
ORDER BY headcount DESC, d.dept_name ASC;
:::

::: sql sql-03-05
@schema company
@prompt
Org chart ke liye har employee ke saath uske manager ka naam aur job title chahiye. **Saare 28 employees** aane chahiye. CEO ka koi manager nahi hai, toh uske manager wale columns NULL.

Columns, isi order mein:

1. `emp_id`
2. `employee`: employee ka `first_name`
3. `manager`: manager ka `first_name`
4. `manager_title`: manager ka `job_title`

Sort: `emp_id` ascending.
@hint
`employees` ko do baar lo: `e` (employee) aur `m` (manager), condition `e.manager_id = m.emp_id`. CEO ko bachane ke liye join type socho.
@solution
SELECT e.emp_id,
       e.first_name AS employee,
       m.first_name AS manager,
       m.job_title  AS manager_title
FROM employees e
LEFT JOIN employees m ON e.manager_id = m.emp_id
ORDER BY e.emp_id;
:::

::: sql sql-03-06
@schema company
@prompt
"Employees who earn more than their manager" interviews ka classic hai. Pehle wahi likh ke chalao: self join, phir `WHERE e.salary > m.salary`. Hamari company mein yeh **0 rows** dega, kyunki yahan har manager apni team se zyada salary leta hai.

Ab HR ka asli sawaal: bonus season ke baad shikayat aayi ki kisi ko **apne manager se zyada bonus** mila. Woh employees nikalo jinka bonus unke manager ke bonus se zyada hai. Jiska `bonus` NULL hai, uska bonus **0 maano**, employee aur manager dono ke liye.

Columns, isi order mein:

1. `employee`: employee ka `first_name`
2. `employee_bonus`: NULL ho toh 0
3. `manager`: manager ka `first_name`
4. `manager_bonus`: NULL ho toh 0

Sort: employee ke `emp_id` ascending.

Pehle bina COALESCE ke `e.bonus > m.bonus` try karo. Kitni rows aayi, aur kyun?
@hint
Same self join (`e.manager_id = m.emp_id`). WHERE mein dono taraf `COALESCE(x.bonus, 0)`, kyunki NULL se comparison UNKNOWN hota hai aur row gayab ho jaati hai.
@solution
SELECT e.first_name          AS employee,
       COALESCE(e.bonus, 0)  AS employee_bonus,
       m.first_name          AS manager,
       COALESCE(m.bonus, 0)  AS manager_bonus
FROM employees e
JOIN employees m ON e.manager_id = m.emp_id
WHERE COALESCE(e.bonus, 0) > COALESCE(m.bonus, 0)
ORDER BY e.emp_id;
:::

::: sql sql-03-07
@schema company
@prompt
Abhi **chal rahe projects** (jinka `end_date` NULL hai) pe kaun kaam kar raha hai, aur kis role mein?

Columns, isi order mein: `project_name`, `first_name`, `role`.

Sort: `project_name` ascending, phir `first_name` ascending.

`employees` aur `projects` ke beech koi direct column nahi hai. Join path socho.
@hint
`employees → employee_projects → projects`. Do JOINs, aur `p.end_date IS NULL` WHERE mein.
@solution
SELECT p.project_name, e.first_name, ep.role
FROM employees e
JOIN employee_projects ep ON ep.emp_id = e.emp_id
JOIN projects p           ON p.project_id = ep.project_id
WHERE p.end_date IS NULL
ORDER BY p.project_name, e.first_name;
:::

::: sql sql-03-08
@schema company
@prompt
Har department apne projects pe har hafte kitne ghante laga raha hai? Department ka matlab yahan **project ka department** (`projects.dept_id`) hai, employee ka nahi. Hours `employee_projects.hours_per_week` se aate hain.

**Saare 7 departments** chahiye: jinke koi project nahi, aur jinke project pe koi assigned nahi, woh bhi.

Columns, isi order mein:

1. `dept_name`
2. `projects`: department ke kitne projects hain
3. `total_hours`: un projects ke saare assignments ke `hours_per_week` ka jod; kuch nahi ho toh `0` (NULL nahi)

Sort: `total_hours` descending, tie ho toh `dept_name` ascending.

Engineering ke 3 projects hain. Agar tumhe `projects` mein 10 aa raha hai, toh socho join ke baad ek row kya represent karti hai.
@hint
`departments LEFT JOIN projects LEFT JOIN employee_projects` (chain mein dono LEFT). Projects ke liye `COUNT(DISTINCT p.project_id)`, hours ke liye `COALESCE(SUM(...), 0)`.
@solution
SELECT d.dept_name,
       COUNT(DISTINCT p.project_id)        AS projects,
       COALESCE(SUM(ep.hours_per_week), 0) AS total_hours
FROM departments d
LEFT JOIN projects p           ON p.dept_id = d.dept_id
LEFT JOIN employee_projects ep ON ep.project_id = p.project_id
GROUP BY d.dept_id, d.dept_name
ORDER BY total_hours DESC, d.dept_name ASC;
:::

::: sql sql-03-09
@schema shop
@prompt
Ab `shop` database. Marketing team un customers ko welcome coupon bhejna chahti hai jinhone **aaj tak ek bhi order nahi kiya**.

Columns: `customer_id`, `name`. Sort: `customer_id` ascending.
@hint
Anti-join: `customers LEFT JOIN orders`, phir `WHERE o.order_id IS NULL`.
@solution
SELECT c.customer_id, c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL
ORDER BY c.customer_id;
:::

::: sql sql-03-10
@schema shop
@prompt
Har order ki total value, customer ke naam ke saath. Order ki value `order_items` se banti hai (har line ka `quantity * unit_price`, sabka jod, chapter 2 jaisa). Cancelled orders chhod do, aur sirf woh orders dikhao jinki value **10000 ya usse zyada** hai.

Columns, isi order mein:

1. `order_id`
2. `customer_name`: `customers.name`
3. `status`
4. `order_total`

Sort: `order_total` descending, tie ho toh `order_id` ascending.
@hint
Teen tables: `orders`, `customers`, `order_items`. `GROUP BY o.order_id, c.name, o.status`. Status wala filter WHERE mein (row-level), total wala HAVING mein (group-level).
@solution
SELECT o.order_id,
       c.name                           AS customer_name,
       o.status,
       SUM(oi.quantity * oi.unit_price) AS order_total
FROM orders o
JOIN customers c    ON c.customer_id = o.customer_id
JOIN order_items oi ON oi.order_id = o.order_id
WHERE o.status <> 'cancelled'
GROUP BY o.order_id, c.name, o.status
HAVING SUM(oi.quantity * oi.unit_price) >= 10000
ORDER BY order_total DESC, o.order_id ASC;
:::

::: sql sql-03-11
@schema shop
@prompt
Category-wise sales report banao. Sirf **delivered** orders gino. Revenue ke liye woh price lo jo customer ne **actually pay** kiya (`order_items.unit_price`), `products.price` nahi; woh aaj ki list price hai.

Category matlab product ki apni category (jaise Mobiles, Laptops), parent category (Electronics) nahi.

Columns, isi order mein:

1. `category_name`
2. `units_sold`: quantities ka jod
3. `revenue`: `quantity * unit_price` ka jod

Sort: `revenue` descending, tie ho toh `category_name` ascending.
@hint
Path: `order_items → orders` (status ke liye) aur `order_items → products → categories`. Chaar tables, teen JOINs.
@solution
SELECT cat.category_name,
       SUM(oi.quantity)                 AS units_sold,
       SUM(oi.quantity * oi.unit_price) AS revenue
FROM order_items oi
JOIN orders o       ON o.order_id = oi.order_id
JOIN products p     ON p.product_id = oi.product_id
JOIN categories cat ON cat.category_id = p.category_id
WHERE o.status = 'delivered'
GROUP BY cat.category_id, cat.category_name
ORDER BY revenue DESC, cat.category_name ASC;
:::

::: sql sql-03-12
@schema shop
@prompt
Inventory team ko woh products chahiye jo **kabhi kisi order mein nahi aaye** (kisi bhi status ke order mein nahi), taaki unpe clearance plan ho sake.

Columns: `product_id`, `product_name`, `stock`. Sort: `product_id` ascending.
@hint
Kaunsi table batati hai ki product kis order mein gaya? Usse anti-join karo.
@solution
SELECT p.product_id, p.product_name, p.stock
FROM products p
LEFT JOIN order_items oi ON oi.product_id = p.product_id
WHERE oi.product_id IS NULL
ORDER BY p.product_id;
:::

::: sql sql-03-13
@schema shop
@prompt
`customers.referred_by` batata hai ki kis customer ko kisne refer kiya (usi table ka `customer_id`). Referral program ka report banao: har referral ki ek row.

Columns, isi order mein:

1. `referrer`: jisne refer kiya, uska `name`
2. `referred`: jise refer kiya gaya, uska `name`
3. `referred_signup`: referred customer ki `signup_date`

Sirf woh customers jinhe kisi ne refer kiya. Sort: `referrer` ascending, phir `referred_signup` ascending.
@hint
Self join: `customers c JOIN customers r ON c.referred_by = r.customer_id`. Ab `r` referrer hai aur `c` referred.
@solution
SELECT r.name        AS referrer,
       c.name        AS referred,
       c.signup_date AS referred_signup
FROM customers c
JOIN customers r ON c.referred_by = r.customer_id
ORDER BY referrer ASC, referred_signup ASC;
:::

::: sql sql-03-14
@schema school
@prompt
Ab `school` database. **'2024-Fall'** semester mein kaunsa student kaunsa course le raha tha, aur score kya aaya?

Columns, isi order mein:

1. `student_name`: `students.name`
2. `course_title`: `courses.title`
3. `score`

Sort: `student_name` ascending, phir `course_title` ascending.
@hint
`enrollments` bridge table hai: `students → enrollments → courses`. Semester ka filter `enrollments` pe lagega.
@solution
SELECT s.name  AS student_name,
       c.title AS course_title,
       e.score
FROM students s
JOIN enrollments e ON e.student_id = s.student_id
JOIN courses c     ON c.course_id = e.course_id
WHERE e.semester = '2024-Fall'
ORDER BY student_name, course_title;
:::

::: sql sql-03-15
@schema school
@prompt
Academic office ek data check chala raha hai. Do cheezein dhoondhni hain, **ek hi result mein**: koi teacher jo koi course nahi padhata, aur koi course jiska koi teacher assigned nahi.

Columns, isi order mein:

1. `teacher_name`: `teachers.name` (teacher ke bina wale course ki row mein NULL)
2. `course_title`: `courses.title` (course ke bina wale teacher ki row mein NULL)

Sirf mismatched rows chahiye; jo teacher-course pairs theek se match hue, woh nahi. Row order matter nahi karta.
@hint
`teachers FULL OUTER JOIN courses ON ...`, phir `WHERE t.teacher_id IS NULL OR c.course_id IS NULL`.
@solution
SELECT t.name  AS teacher_name,
       c.title AS course_title
FROM teachers t
FULL OUTER JOIN courses c ON c.teacher_id = t.teacher_id
WHERE t.teacher_id IS NULL
   OR c.course_id IS NULL;
:::

::: sql sql-03-16
@schema school
@prompt
Har teacher ke courses mein students ka **average score** kitna hai? Sirf graded enrollments (jinka `score` NULL nahi) ginti mein aane chahiye. Jo teacher koi course nahi padhata, woh report mein nahi chahiye.

Columns, isi order mein:

1. `teacher_name`
2. `graded`: kitne graded enrollments (score NULL nahi)
3. `avg_score`: `ROUND(AVG(score), 2)`

Sort: `avg_score` descending, tie ho toh `teacher_name` ascending.

Dr. Sunita Rao do courses padhati hain; unka average dono courses ke saare graded students pe hoga.
@hint
`teachers → courses → enrollments`, INNER JOINs. `AVG` NULL khud skip karta hai, lekin `graded` ke liye `COUNT(*)` nahi, `COUNT(e.score)` chahiye.
@solution
SELECT t.name                  AS teacher_name,
       COUNT(e.score)          AS graded,
       ROUND(AVG(e.score), 2)  AS avg_score
FROM teachers t
JOIN courses c     ON c.teacher_id = t.teacher_id
JOIN enrollments e ON e.course_id = c.course_id
GROUP BY t.teacher_id, t.name
ORDER BY avg_score DESC, teacher_name ASC;
:::

::: sql sql-03-17
@schema school
@prompt
Advisor **2022 batch** ke students ko suggest karna chahta hai ki **Computer Science** ke kaunse courses unhone abhi tak nahi liye. Har aisa (student, course) pair jo `enrollments` mein nahi hai, ek row.

Sirf `students.enrollment_year = 2022` wale students, aur sirf `courses.department = 'Computer Science'` wale courses.

Columns: `student_name`, `course_title`.

Sort: `student_name` ascending, phir `course_title` ascending.
@hint
Pehle CROSS JOIN se saare (student, course) pairs banao. Phir `enrollments` ko LEFT JOIN karo **dono** columns pe (`student_id` aur `course_id`), aur sirf unmatched pairs rakho.
@solution
SELECT s.name  AS student_name,
       c.title AS course_title
FROM students s
CROSS JOIN courses c
LEFT JOIN enrollments e ON e.student_id = s.student_id
                       AND e.course_id  = c.course_id
WHERE s.enrollment_year = 2022
  AND c.department = 'Computer Science'
  AND e.student_id IS NULL
ORDER BY student_name, course_title;
:::

::: sql sql-03-18
@schema shop
@prompt
Wapas `shop` pe. Retention team ko **saare 12 customers** ki list chahiye, saal **2025** ki activity ke saath. Sirf woh orders gino jo 2025 ke hain (`order_date >= '2025-01-01'`) **aur** cancelled nahi hain. Jinka aisa koi order nahi, unke liye 0.

Columns, isi order mein:

1. `customer_id`
2. `name`
3. `orders_2025`: aise orders ki ginti
4. `spend_2025`: un orders ki value (`quantity * unit_price` ka jod), kuch nahi toh `0`

Sort: `spend_2025` descending, tie ho toh `customer_id` ascending.

Date aur status wali conditions pehle WHERE mein likh ke dekho: kitne customers aaye? Phir socho unhe kahan hona chahiye. Aur kisi ka `orders_2025` 1 ki jagah 2 aa raha ho, toh fan-out yaad karo.
@hint
`customers LEFT JOIN orders`, date aur status ki conditions **ON mein**. Phir `LEFT JOIN order_items`. Count ke liye `COUNT(DISTINCT o.order_id)`, spend ke liye `COALESCE(SUM(...), 0)`.
@solution
SELECT c.customer_id,
       c.name,
       COUNT(DISTINCT o.order_id)                    AS orders_2025,
       COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS spend_2025
FROM customers c
LEFT JOIN orders o       ON o.customer_id = c.customer_id
                        AND o.order_date >= '2025-01-01'
                        AND o.status <> 'cancelled'
LEFT JOIN order_items oi ON oi.order_id = o.order_id
GROUP BY c.customer_id, c.name
ORDER BY spend_2025 DESC, c.customer_id ASC;
:::

::: quiz
@q `emp` table mein 4 rows hain aur `dept` mein 3. `emp CROSS JOIN dept` kitni rows dega?
@options
- 7
- 4
- 12
- 3
@answer 3
@explain CROSS JOIN mein koi condition nahi hoti: left ki har row right ki har row ke saath pair hoti hai. 4 × 3 = 12.
:::

::: quiz
@q Table `A` mein 5 rows hain. `A LEFT JOIN B ON ...` ka output **kam se kam** kitni rows ka hoga?
@options
- 0
- Jitni `B` mein rows hain
- 5
- 5 × (B ki rows)
@answer 3
@explain LEFT JOIN left table ki har row bachata hai: match na mile toh NULL ke saath. Kisi row ke multiple matches hon toh output 5 se zyada ho sakta hai, kam kabhi nahi.
:::

::: quiz
@q `departments d LEFT JOIN employees e ON e.dept_id = d.dept_id WHERE e.salary > 100000` effectively kaisa behave karta hai?
@options
- LEFT JOIN, saare departments aayenge
- INNER JOIN, bina matching employee wale departments gayab
- RIGHT JOIN
- CROSS JOIN
@answer 2
@explain Unmatched departments ki row mein `e.salary` NULL hai. `NULL > 100000` UNKNOWN hai, toh WHERE use hata deta hai. Right table pe WHERE filter LEFT JOIN ko INNER bana deta hai. Saare departments chahiye toh condition ON mein likho.
:::

::: quiz
@q `employees.dept_id` mein kuch values NULL hain. `SELECT dept_name FROM departments WHERE dept_id NOT IN (SELECT dept_id FROM employees)` kya dega?
@options
- Sirf woh departments jinme koi employee nahi
- Zero rows
- Saare departments
- Error
@answer 2
@explain List mein NULL hai, toh `x NOT IN (..., NULL)` mein `x <> NULL` UNKNOWN banta hai, aur poori condition kabhi TRUE nahi hoti. Isliye anti-join ke liye LEFT JOIN + IS NULL ya NOT EXISTS use karo.
:::

::: quiz
@q `departments LEFT JOIN employees` ke baad Legal ka koi employee nahi hai. Legal ke group mein `COUNT(*)` aur `COUNT(e.emp_id)` kya denge?
@options
- 0 aur 0
- 1 aur 0
- 1 aur 1
- 0 aur 1
@answer 2
@explain LEFT JOIN ne Legal ki ek row rakhi jisme employee columns NULL hain. `COUNT(*)` row ginta hai (1), `COUNT(e.emp_id)` NULL skip karta hai (0). Zero-count reports mein right table ka column gino.
:::

::: quiz
@q Ek customer ke 3 orders hain, aur har order mein 2 line items. `customers JOIN orders JOIN order_items` ke baad us customer ke liye `COUNT(o.order_id)` kya aayega?
@options
- 3
- 2
- 6
- 5
@answer 3
@explain Fan-out: har order ki row uske 2 items ki wajah se 2 baar aati hai, toh 3 × 2 = 6. Orders ginne ke liye `COUNT(DISTINCT o.order_id)` = 3.
:::

::: quiz
@q Same salary wale employees ke pairs nikalne ke self join mein `e1.emp_id < e2.emp_id` kyun lagate hain?
@options
- Query fast karne ke liye
- Self-pairs (Rohan-Rohan) aur ulte duplicates (Sneha-Rohan) dono hatane ke liye
- NULL salaries hatane ke liye
- Result ko sort karne ke liye
@answer 2
@explain Bina condition ke har employee khud se match karta hai aur har pair do baar aata hai. `<>` sirf self-pairs hatata hai; `<` har pair ko exactly ek baar rakhta hai.
:::

::: quiz
@q `employees NATURAL JOIN salary_history` sirf 8 rows deta hai, jabki `employees JOIN salary_history USING (emp_id)` 21. Kyun?
@options
- NATURAL JOIN asal mein LEFT JOIN hota hai
- Dono tables mein `salary` column bhi hai, toh NATURAL JOIN usko bhi match karta hai
- NATURAL JOIN duplicate rows hata deta hai
- `salary_history` mein NULL values hain
@answer 2
@explain NATURAL JOIN saare same-naam wale columns pe equality lagata hai: `emp_id` aur `salary` dono. Sirf woh history rows bachi jinki salary current salary ke barabar hai. Isliye production mein NATURAL JOIN avoid karo.
:::

::: card
@q INNER, LEFT, RIGHT aur FULL OUTER JOIN mein kya farq hai?
@a INNER sirf matching pairs deta hai. LEFT saare matches plus left table ki unmatched rows (right columns NULL). RIGHT uska mirror hai: right ki unmatched rows bachata hai. FULL OUTER dono taraf ki unmatched rows rakhta hai. Har join mein ek left row ke jitne matches, utni output rows. Practice mein RIGHT avoid karo, tables swap karke LEFT likho.
:::

::: card
@q "Customers who never ordered" kitne tareekon se likhoge? Kaunsa safest hai?
@a Teen: (1) `customers LEFT JOIN orders ... WHERE o.order_id IS NULL`, (2) `WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id)`, (3) `WHERE customer_id NOT IN (SELECT customer_id FROM orders)`. Pehle do NULL-safe hain aur modern optimizers dono ko anti-join plan banate hain. NOT IN tab toot-ta hai jab subquery mein ek bhi NULL ho: result khaali aata hai.
:::

::: card
@q LEFT JOIN mein filter ON mein likhne aur WHERE mein likhne mein kya farq hai?
@a ON wali condition matching ke waqt lagti hai: match na mile toh bhi left row NULL ke saath bachti hai. WHERE join ke baad chalta hai: right table pe condition NULL rows ko UNKNOWN bana ke hata deti hai, toh LEFT JOIN effectively INNER ban jaata hai. Rule: right table ka filter ON mein, left table ka WHERE mein. Exception: `WHERE right.pk IS NULL` (anti-join).
:::

::: card
@q Fan-out (row multiplication) kya hai aur kaise fix karte ho?
@a One-to-many join ke baad "one" side ki row har match ke liye repeat hoti hai, toh uske columns ka SUM/COUNT inflate ho jaata hai (project budget × assignments). Koi error nahi aata. Fix: join ke baad grain pehchano; many side ko pehle aggregate karke join karo (subquery/CTE); counts ke liye `COUNT(DISTINCT id)`; ya unnecessary table join hi mat karo. `SUM(DISTINCT)` aur `SELECT DISTINCT` fix nahi hain.
:::

::: card
@q Self join kya hai? Do real examples do.
@a Same table ko do aliases ke saath do baar FROM mein lena, jaise do alag tables hon. Examples: employee aur uska manager (`e.manager_id = m.emp_id`), employees jo manager se zyada kamaate hain, same salary wale pairs (`e1.id < e2.id`), skip-level manager (teen copies), referrals. Root rows (CEO) bachane ke liye LEFT JOIN.
:::

::: card
@q CROSS JOIN kab useful hai? Iska khatra kya hai?
@a Har combination chahiye tab: product variants, har student × har course, ya calendar × products ka grid jispe actual data LEFT JOIN karke zero-fill report bane. Khatra: m × n rows. Comma syntax mein join condition bhoolna, ya MySQL/SQLite mein bina ON ka JOIN, chupchaap cross join ban jaata hai aur badi tables pe crore rows.
:::

::: card
@q MySQL mein FULL OUTER JOIN nahi hai. Kaise karoge?
@a `A LEFT JOIN B` ko `UNION ALL` se jodo `B LEFT JOIN A ... WHERE A.key IS NULL` ke saath. Pehla hissa saare A (matched + unmatched), doosra sirf B ke unmatched. Do LEFT JOINs ke beech plain `UNION` bhi chalta hai, lekin woh genuine duplicate rows bhi hata deta hai, isliye UNION ALL + anti-join exact hai.
:::

::: card
@q ON, USING aur NATURAL JOIN mein kya farq hai?
@a ON explicit condition hai, koi bhi expression chalta hai. USING (col) shortcut hai jab dono tables mein column ka naam same ho; output mein woh column ek baar aata hai. NATURAL JOIN saare same-naam wale columns pe khud equality lagata hai; schema mein naya common column aaya toh query ka matlab chupchaap badal jaata hai. Production mein NATURAL avoid karo.
:::

::: card
@q Database JOIN andar kaise execute karta hai? Nested loop, hash aur merge join kab?
@a Nested loop: har outer row ke liye inner scan ya index lookup; chhote outer + indexed inner ya non-equi joins ke liye. Hash join: chhoti table ka hash table banao, badi se probe karo; badi tables aur `=` ke liye, index ki zaroorat nahi. Merge join: dono inputs join key pe sorted hon toh do pointers. Postgres teeno karta hai, MySQL 8.0.18+ hash join, SQLite nested loop + automatic index. Join columns (FKs) pe index lagao.
:::

::: card
@q Kya JOIN mein tables ka order matter karta hai?
@a INNER JOIN mein result pe koi farak nahi, aur optimizer khud best order chunta hai. Outer joins mein farak padta hai: `A LEFT JOIN B` aur `B LEFT JOIN A` alag results hain, kyunki order decide karta hai kaunsi side bachegi. Chain mein bhi: LEFT JOIN ke baad INNER JOIN, bachai hui NULL rows ko phir gira deta hai.
:::

::: card
@q Join key mein NULL ho toh kya hota hai?
@a NULL kisi se match nahi karta, doosre NULL se bhi nahi, kyunki `NULL = NULL` UNKNOWN hai. INNER JOIN mein aisi rows gayab ho jaati hain (jaise `dept_id` NULL wala CEO). Unhe rakhna hai toh LEFT JOIN. NULL ko NULL se match karwana ho toh Postgres mein `IS NOT DISTINCT FROM`, SQLite mein `IS`, MySQL mein `<=>` operator.
:::

::: card
@q Join ke baad duplicate rows aa rahi hain. `SELECT DISTINCT` laga doon?
@a Pehle samjho duplicates kyun aaye. Usually ek one-to-many ya many-to-many join hai jiska grain tumne expect nahi kiya, ya ON mein koi column missing hai (composite key ka aadha hissa). DISTINCT symptom chhupata hai, aur aggregates (SUM) phir bhi galat rehte hain, plus extra sort/hash ka cost. Join condition ya grain theek karo, ya pehle aggregate karo.
:::

::: card
@q Non-equi join kya hota hai? Example do.
@a Jisme ON condition `=` nahi, range ya comparison ho. Example: `employees e JOIN salary_bands b ON e.salary BETWEEN b.min_salary AND b.max_salary` (har employee ka band), price validity (`order_date BETWEEN valid_from AND valid_to`), ya self join `e2.salary > e1.salary` se rank. Ranges overlap karein toh fan-out hota hai. Hash join yahan kaam nahi karta, toh badi tables pe slow ho sakta hai.
:::
