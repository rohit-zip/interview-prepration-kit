# Theory: Locks & deadlocks

[Chapter 14](#/topic/sql-14) mein MVCC dekha: readers aur writers ek doosre ko block nahi karte. Par do **writers** same row pe? Do log ek hi seat book karein, do workers ek hi job uthayein, do transfers ek hi wallet se? Wahan database **locks** use karta hai, aur jahan locks hain wahan **deadlocks** bhi hain.

Yeh chapter woh practical cheezein sikhata hai jo backend engineer roz use karta hai, chahe use pata ho ya nahi:

- Kaunse locks hote hain (shared / exclusive, row / table, intention, InnoDB ke gap aur next-key locks).
- `SELECT ... FOR UPDATE`, `NOWAIT`, `SKIP LOCKED`, aur unse bana **job queue pattern**.
- **Optimistic vs pessimistic locking**: `version` column vs `FOR UPDATE`, aur JPA mein dono.
- **Deadlocks**: kaise bante hain, database kaise pakadta hai, aur unse kaise bachte hain.
- Production mein lock problems **debug** kaise karte hain.

Java side pe tumne [mt-04](#/topic/mt-04) mein `ReentrantLock` aur [mt-11](#/topic/mt-11) mein deadlocks dekhe the. Database locks wahi concepts hain, bas lock rows pe hai aur "threads" ki jagah transactions hain.

## Shared vs exclusive locks

Do buniyaadi lock modes:

- **Shared (S)** lock: "main padh raha hoon, koi badle nahi." Kai transactions ek saath S lock le sakti hain.
- **Exclusive (X)** lock: "main badal raha hoon, koi aur na padhe-likhe (locking read se)." Ek waqt pe sirf ek.

Compatibility matrix (kya doosri transaction lock le sakti hai jab pehli ke paas already hai):

| Pehle se hai → / Maanga ↓ | S | X |
|---|---|---|
| **S** | ✓ | ✗ wait |
| **X** | ✗ wait | ✗ wait |

MVCC databases mein ek important detail: **plain `SELECT` koi lock nahi leta** (snapshot se padhta hai). Isliye X lock wali row bhi plain SELECT padh leta hai (purani version). Locks sirf **writes** (`UPDATE`, `DELETE`, `INSERT`) aur **locking reads** (`SELECT ... FOR UPDATE / FOR SHARE`) pe lagte hain. Saare row locks **transaction ke end** (COMMIT / ROLLBACK) tak pakde rehte hain; beech mein release nahi hote. Isi ko two-phase locking ka "strict" version kehte hain: pehle locks lete jao, commit pe sab ek saath chhodo.

## Lock granularity: row, page, table

| Granularity | Fayda | Nuksaan | Kahan |
|---|---|---|---|
| **Row** | Bahut concurrency (alag rows pe alag transactions) | Har lock ka overhead | InnoDB, Postgres, Oracle |
| **Page** | Beech ka raasta | Alag rows bhi ek page pe hon toh takraati hain | SQL Server (kuch cases) |
| **Table** | Sasta, simple | Ek writer poori table rok deta hai | MySQL MyISAM, DDL, explicit `LOCK TABLE` |

SQL Server **lock escalation** karta hai: ek transaction ne bahut saare row locks le liye toh unhe ek table lock mein badal deta hai (memory bachane ke liye), aur achanak baaki sab block. Postgres row locks ko memory mein nahi, row ke header mein (`xmax`) rakhta hai, isliye wahan escalation nahi hota. InnoDB bhi escalate nahi karta.

::: warn
**InnoDB row locks asal mein index records pe lagte hain.** `UPDATE orders SET status = 'X' WHERE customer_email = 'a@x.com'` agar `customer_email` pe index nahi hai, toh InnoDB ko poori table scan karni padti hai aur REPEATABLE READ mein woh **scan ki har row (aur gaps)** lock kar leta hai. Practically poori table lock. Isliye "UPDATE / DELETE ke WHERE pe index" sirf speed nahi, **concurrency** ka bhi sawaal hai.
:::

### Table locks aur DDL ka chhupa khatra

Postgres mein `ALTER TABLE` (zyada tar forms) **ACCESS EXCLUSIVE** lock leta hai, jo plain SELECT ko bhi rokta hai. Problem sirf ALTER ki speed nahi:

1. Ek lambi report query `orders` pe chal rahi hai (ACCESS SHARE lock).
2. Migration `ALTER TABLE orders ADD COLUMN ...` aaya. Woh report ke khatam hone ka **wait** karta hai.
3. Ab har nayi `SELECT * FROM orders` ALTER ke **peeche queue** mein lag jaati hai (lock queue FIFO hai).
4. Ek 1 ms ka ALTER poori site ko minutes tak rok deta hai.

Fix: migrations mein `SET lock_timeout = '3s';` lagao, ALTER fail ho toh retry karo; aur pehle lambi queries check karo. MySQL mein bhi online DDL ke start aur end pe ek chhota **metadata lock** chahiye, aur wahan bhi same queue problem hota hai.

## Intention locks

Sawaal: Transaction T1 ne `orders` ki row 5 pe X lock liya. Ab T2 poori table pe S lock chahta hai (`LOCK TABLE orders IN SHARE MODE`). T2 ko kaise pata chale ki koi row locked hai? Har row check karna crores rows pe pagalpan hai.

**Intention locks** table level pe ek "board" hai: row lock lene se **pehle** transaction table pe intention lock leti hai.

- **IS (intention shared)**: "main is table ki kuch rows pe S lock lunga."
- **IX (intention exclusive)**: "main kuch rows pe X lock lunga."

Ab T2 ko sirf table level dekhna hai: IX laga hai toh table S lock nahi milega. Compatibility (table level):

| Hai → / Maanga ↓ | IS | IX | S | X |
|---|---|---|---|---|
| **IS** | ✓ | ✓ | ✓ | ✗ |
| **IX** | ✓ | ✓ | ✗ | ✗ |
| **S** | ✓ | ✗ | ✓ | ✗ |
| **X** | ✗ | ✗ | ✗ | ✗ |

Note: **IX aur IX compatible hain**: do transactions alag rows update kar sakti hain, table level pe koi takraav nahi. Intention locks sirf table-level locks ke saath conflict karte hain. InnoDB yahi naam use karta hai; Postgres mein same idea alag naamon se hai (`ROW EXCLUSIVE` table lock jo har UPDATE leta hai, `SHARE`, `ACCESS EXCLUSIVE` etc.).

## InnoDB: record, gap aur next-key locks

MySQL InnoDB REPEATABLE READ mein phantoms (locking reads ke liye) aise rokta hai: sirf rows nahi, rows ke **beech ki jagah (gaps)** bhi lock karta hai.

Maan lo `orders` pe `amount` ka index hai aur values hain: 10, 20, 30.

| Lock type | Kya lock hota hai | Example |
|---|---|---|
| **Record lock** | Ek index record | `WHERE id = 20 FOR UPDATE` (unique index, row exists): sirf row 20 |
| **Gap lock** | Do records ke beech ka gap (record khud nahi) | Gap (20, 30): is beech koi INSERT nahi kar sakta |
| **Next-key lock** | Record + uske pehle ka gap: `(10, 20]` | Range scans ka default lock RR mein |
| **Insert intention lock** | Ek khaas gap-type lock jo INSERT leta hai | Alag positions pe inserts ek doosre ko nahi rokte, par gap lock unhe rokta hai |

```sql
-- Session A (REPEATABLE READ)
BEGIN;
SELECT * FROM orders WHERE amount BETWEEN 15 AND 25 FOR UPDATE;
-- locks record 20 plus the gaps around it, roughly (10, 30)

-- Session B
INSERT INTO orders (amount) VALUES (18);   -- blocks until A commits: no phantom for A
INSERT INTO orders (amount) VALUES (40);   -- goes through, outside the locked range
```

Kuch rules jo yaad rakhne layak hain:

- **Unique index pe exact match** jo row exist karti hai: sirf record lock (gap nahi).
- Match **nahi** mila (`WHERE id = 25 FOR UPDATE`, row hai hi nahi): gap lock lagta hai.
- **Gap locks aapas mein conflict nahi karte** (do transactions same gap lock rakh sakti hain); woh sirf INSERT ko rokte hain.
- **READ COMMITTED** mein InnoDB gap locks (zyada tar) band kar deta hai, sirf record locks: kam blocking, kam deadlocks, par locking reads mein phantoms possible. Kai high-traffic MySQL setups isliye RC chalaate hain.

Postgres mein gap locks nahi hain. Woh row locks (tuple header mein) aur SERIALIZABLE pe SSI ke predicate locks ([chapter 14](#/topic/sql-14)) use karta hai.

## SELECT ... FOR UPDATE / FOR SHARE: pessimistic locking

Plain SELECT lock nahi leta. Agar tum ek row padh ke uske hisaab se faisla lena chahte ho aur chahte ho ki commit tak koi use na badle, toh **locking read**:

```sql
BEGIN;
SELECT balance FROM wallets WHERE user_id = 1 FOR UPDATE;   -- X lock on the row
-- app checks: balance >= 500 ?
UPDATE wallets SET balance = balance - 500 WHERE user_id = 1;
COMMIT;                                                      -- lock released
```

Doosri transaction jo isi row pe `FOR UPDATE` ya `UPDATE` kare, woh COMMIT tak **wait** karegi. Lost update aur write skew ([chapter 14](#/topic/sql-14)) dono isse ruk jaate hain, kyunki read aur write ke beech koi aur ghus nahi sakta.

| Clause | Lock | Kab |
|---|---|---|
| `FOR UPDATE` | Exclusive | Row padh ke update karni hai |
| `FOR SHARE` (MySQL 8; purana `LOCK IN SHARE MODE`) | Shared | Row badalni nahi, par commit tak koi aur bhi na badle (jaise parent row exist kare jab child insert ho) |
| Postgres `FOR NO KEY UPDATE` | Kamzor exclusive | Non-key columns update; FK checks (`FOR KEY SHARE`) ko block nahi karta. Postgres plain UPDATE yahi leta hai jab key column nahi badalta |
| Postgres `FOR KEY SHARE` | Sabse kamzor | FK checks andar se yahi lete hain |

**Write skew ka fix** (doctors on-call): condition wali rows lock karo.

```sql
BEGIN;
SELECT id FROM doctors WHERE on_call = true FOR UPDATE;   -- lock everyone on call
-- count in the app; if >= 2 then:
UPDATE doctors SET on_call = false WHERE id = 7;
COMMIT;
```

Doosri transaction pehli ke commit tak wait karegi, phir updated data dekhegi (READ COMMITTED mein) ya Postgres RR mein serialization error paayegi. Dhyan: phantom (koi naya doctor on-call **insert** ho) FOR UPDATE se nahi rukta, kyunki nayi row abhi exist nahi karti; uske liye InnoDB gap locks, SERIALIZABLE, ya ek parent row (jaise `hospitals` row) lock karna.

JPA mein: `@Lock(LockModeType.PESSIMISTIC_WRITE)` repository method pe = `FOR UPDATE`.

```java nocheck
public interface WalletRepository extends JpaRepository<Wallet, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from Wallet w where w.userId = :userId")
    Optional<Wallet> findForUpdate(@Param("userId") long userId);
}
```

## NOWAIT aur SKIP LOCKED

Default mein locked row pe transaction **wait** karti hai. Do alternatives:

- `FOR UPDATE NOWAIT`: row locked hai toh **turant error** (wait nahi). UI mein "Someone else is editing this, try again" dikhane ke liye.
- `FOR UPDATE SKIP LOCKED`: locked rows ko **chupchaap skip** karo, jo free hain woh do. Postgres 9.5+ aur MySQL 8.0+ dono mein.

### Job queue pattern (SKIP LOCKED)

Tumhare paas `jobs` table hai aur 10 worker instances. Har worker ko alag jobs chahiye, ek job do workers ko nahi milni chahiye, aur workers ek doosre ka wait na karein.

```sql
CREATE TABLE jobs (
  job_id      BIGINT PRIMARY KEY,
  status      TEXT NOT NULL DEFAULT 'PENDING',     -- PENDING | RUNNING | DONE | FAILED
  payload     TEXT NOT NULL,
  run_after   TIMESTAMP NOT NULL,
  picked_by   TEXT,
  picked_at   TIMESTAMP
);
CREATE INDEX idx_jobs_pending ON jobs (run_after) WHERE status = 'PENDING';   -- partial index

-- each worker, in a short transaction (PostgreSQL)
UPDATE jobs
SET status = 'RUNNING', picked_by = 'worker-3', picked_at = now()
WHERE job_id IN (
  SELECT job_id FROM jobs
  WHERE status = 'PENDING' AND run_after <= now()
  ORDER BY run_after
  LIMIT 10
  FOR UPDATE SKIP LOCKED
)
RETURNING job_id, payload;
```

Kya hota hai: worker 1 ne pehli 10 pending rows lock kin. Worker 2 same query chalata hai, un 10 locked rows ko **skip** karke agli 10 uthata hai. Koi wait nahi, koi duplicate nahi. Job claim karke transaction turant commit karo (status `RUNNING`), phir job **transaction ke bahar** chalao, phir `DONE` mark karo. Worker beech mein mar gaya? Ek sweeper job `RUNNING` + purane `picked_at` wali jobs ko wapas `PENDING` kar de (lease / visibility timeout, SQS jaisa).

Yeh pattern chhote-medium scale pe Kafka / RabbitMQ ke bina reliable queue de deta hai, aur outbox relay ([hld-19](#/topic/hld-19)) aur scheduler designs mein bahut use hota hai. Bade scale pe dedicated queue ([hld-18](#/topic/hld-18)).

## Optimistic vs pessimistic locking

**Pessimistic**: "conflict hoga, pehle se lock le lo." `SELECT ... FOR UPDATE`. Doosre wait karte hain.

**Optimistic**: "conflict rarely hoga, lock mat lo; likhte waqt check karo ki beech mein kisi ne badla toh nahi." Ek `version` column:

```sql
-- read (no lock)
SELECT order_id, status, version FROM orders WHERE order_id = 42;   -- version = 7

-- write only if nobody changed it since we read it
UPDATE orders
SET status = 'CANCELLED', version = version + 1
WHERE order_id = 42 AND version = 7;
-- affected rows = 1 -> success
-- affected rows = 0 -> someone else updated it: reload and retry, or tell the user
```

UPDATE apne aap mein atomic hai (row lock milliseconds ke liye), toh do log ek saath `version = 7` wala update bhejein toh sirf ek jeetega; doosre ko 0 rows milengi.

JPA mein yeh built-in hai:

```java nocheck
@Entity
public class Order {
    @Id
    private Long id;
    private String status;

    @Version
    private int version;   // Hibernate adds "AND version = ?" to every UPDATE and bumps it
}
// a concurrent change makes save()/flush throw ObjectOptimisticLockingFailureException (Spring)
```

| | Optimistic (version column) | Pessimistic (FOR UPDATE) |
|---|---|---|
| Lock kab | Kabhi nahi (sirf UPDATE ke pal bhar) | Read se commit tak |
| Conflict pe | Write fail (0 rows), app retry / user ko batao | Doosra wait karta hai |
| Best jab | Conflicts rare, read-heavy, lambe "user think time" wale flows (form edit) | Conflicts frequent, hot rows, retry mehenga |
| Risk | High contention pe retries ka toofan | Waits, deadlocks, connection hold |
| HTTP mapping | `ETag` / `If-Match`, conflict pe 409 / 412 | Rare: user ke beech request ke beech lock mat pakdo |

Rule of thumb: **default optimistic** (JPA `@Version` har mutable entity pe), aur pessimistic sirf woh chhote, hot sections jahan conflicts asal mein aate hain. User ke "edit page khula hai" ke dauraan kabhi DB lock mat pakdo: woh minutes ho sakte hain.

## Lost update ka sabse simple fix: atomic UPDATE

Zyada tar "read, calculate, write" ko ek hi statement bana sakte ho:

```sql
-- instead of: SELECT stock ...; (app) stock - 1; UPDATE ... SET stock = 9
UPDATE products
SET stock = stock - 1
WHERE product_id = 7 AND stock > 0;
-- affected rows = 1 -> reserved one unit
-- affected rows = 0 -> out of stock
```

Kyun kaam karta hai: UPDATE row pe X lock leke **latest committed** value pe `stock - 1` calculate karta hai. Doosra concurrent UPDATE pehle ke commit ka wait karega aur phir **nayi** value (9) pe chalega. `stock > 0` condition oversell rokti hai, aur woh bhi latest value pe check hoti hai. Koi version column nahi, koi FOR UPDATE nahi, ek round trip. Wallet: `SET balance = balance - 500 WHERE user_id = 1 AND balance >= 500`. Seat: `SET status = 'BOOKED' WHERE seat_id = ? AND status = 'AVAILABLE'`.

::: tip
Hot row problem: flash sale mein ek hi product row pe 10,000 requests/second. Har UPDATE us row ka X lock leta hai, toh sab line mein lagte hain (serialized), chahe query kitni bhi tez ho. Fixes: stock ko N "buckets" rows mein todo (har request random bucket se ghatao), ya counter Redis mein `DECR` se aur DB async update, ya requests ko queue mein daal ke single consumer se process. Interview mein flash sale / ticket booking pe yeh line bahut kaam ki hai.
:::

## Deadlocks: kaise bante hain

Deadlock = do (ya zyada) transactions ek doosre ke pakde lock ka wait kar rahi hain, ek cycle mein. Koi aage nahi badh sakta.

Classic transfer deadlock: A 1 se 2 ko paisa bhej raha hai, B 2 se 1 ko, same waqt.

| Time | Transaction A (1 → 2) | Transaction B (2 → 1) |
|---|---|---|
| t1 | `BEGIN;` | `BEGIN;` |
| t2 | `UPDATE wallets SET balance = balance - 100 WHERE user_id = 1;` → row 1 ka X lock | |
| t3 | | `UPDATE wallets SET balance = balance - 50 WHERE user_id = 2;` → row 2 ka X lock |
| t4 | `UPDATE wallets SET balance = balance + 100 WHERE user_id = 2;` → **wait** (row 2 B ke paas) | |
| t5 | | `UPDATE wallets SET balance = balance + 50 WHERE user_id = 1;` → **wait** (row 1 A ke paas) |
| t6 | **Deadlock**: A → B → A ka cycle. Database ek ko victim chunke rollback karta hai. | |

Java ke deadlock jaisa hi hai: chaar Coffman conditions (mutual exclusion, hold and wait, no preemption, circular wait), aur hum aksar **circular wait** todte hain.

Deadlocks ke common real-world sources:

1. **Same rows, alag order mein**: upar wala transfer; ya batch update jo ids ko alag order mein chhoota hai (`WHERE id IN (5, 3, 9)` ka order engine ke scan pe depend karta hai).
2. **MySQL gap lock + insert**: dono sessions `SELECT ... WHERE id = 25 FOR UPDATE` karte hain (row nahi hai, dono ko gap lock mil jaata hai kyunki gap locks compatible hain), phir dono `INSERT id = 25`: dono ka insert intention lock doosre ke gap lock pe ruka. Deadlock. Fix: seedha `INSERT ... ON DUPLICATE KEY UPDATE` / `ON CONFLICT`, "check then insert" mat karo.
3. **FK checks**: child insert parent row pe shared lock leta hai; doosri transaction parent update kar rahi hai aur child ko chhoo rahi hai.
4. **Missing index**: UPDATE ne table scan karke zaroorat se kahin zyada rows lock kar li, aur overlap badh gaya.
5. **Lock upgrade**: dono ne `FOR SHARE` liya, phir dono ne same row UPDATE ki (S → X): dono ek doosre ke S lock ka wait.

## Detection aur victim selection

Databases deadlock ko **wait-for graph** se pakadte hain: node = transaction, edge "A B ka wait kar raha hai". Graph mein **cycle** = deadlock.

| | MySQL InnoDB | PostgreSQL |
|---|---|---|
| Kab check | Lock wait shuru hote hi (`innodb_deadlock_detect = ON`, default) | Lock ka wait `deadlock_timeout` (default 1 second) se lamba ho tab |
| Victim | Usually woh transaction jo "chhoti" hai (kam rows insert / update / delete ki, yaani rollback sasta) | Woh process jo check chala raha hai (usually jo aakhri mein wait mein aaya) |
| Error | `ERROR 1213 (40001): Deadlock found when trying to get lock; try restarting transaction` | `ERROR: deadlock detected` SQLSTATE `40P01` |
| Details | `SHOW ENGINE INNODB STATUS` ka "LATEST DETECTED DEADLOCK" | Server log mein dono queries ke saath |

Victim transaction **poori rollback** hoti hai (InnoDB kuch cases mein sirf statement; app ke liye safe yahi maanna hai ki transaction gayi). Doosri aage badh jaati hai. App ka kaam: error code pakdo aur **poori transaction retry** karo.

Bahut high concurrency pe kuch log InnoDB ka deadlock detection band karke (`innodb_deadlock_detect = OFF`) sirf `innodb_lock_wait_timeout` pe chhod dete hain, kyunki detection khud CPU kha raha hota hai. Yeh advanced tuning hai, default ON rakho.

## Deadlocks se bachna

1. **Consistent lock ordering**: sabse effective. Har code path rows ko **same order** mein lock kare (jaise chhota id pehle). Transfer mein: dono wallets ko `ORDER BY user_id FOR UPDATE` se ek saath lock karo, phir update.

   ```sql
   BEGIN;
   SELECT user_id FROM wallets WHERE user_id IN (1, 2) ORDER BY user_id FOR UPDATE;
   UPDATE wallets SET balance = balance - 100 WHERE user_id = 1;
   UPDATE wallets SET balance = balance + 100 WHERE user_id = 2;
   COMMIT;
   ```

   Batch updates mein bhi ids sort karke process karo.
2. **Transactions chhoti rakho**: lock kam der pakde = cycle banne ka mauka kam. Transaction ke andar HTTP calls nahi ([chapter 14](#/topic/sql-14)).
3. **Sahi indexes**: UPDATE / DELETE / FOR UPDATE ke WHERE pe index, taaki sirf zaroori rows lock hon.
4. **Saare locks pehle le lo**, beech mein upgrade mat karo (S lo phir X, yeh bura). Jo update karni hai use seedha `FOR UPDATE` se padho.
5. **READ COMMITTED** (MySQL mein) gap locks hata ke ek poori category ke deadlocks khatam karta hai.
6. **Retry**: phir bhi deadlock ho sakte hain; yeh normal hai. Har write path deadlock (MySQL 1213 / SQLSTATE 40001, Postgres 40P01) pe poori transaction 2–3 baar retry kare, thode backoff ke saath. Spring mein retry ko `@Transactional` ke **bahar** lagao.

### Java demo: lock ordering aur tryLock

Neeche ka program database ke bina wahi teen ideas dikhata hai, do `ReentrantLock` ke saath (har account ka ek lock, jaise har row ka):

1. Do threads **ulte order** mein locks lete hain. Latches se interleaving fix ki hai taaki har baar deadlock wali situation bane. `lock()` hota toh dono hamesha ke liye atak jaate; `tryLock(timeout)` dono ko batata hai ki doosra lock nahi mila (jaise database ka lock timeout).
2. **Lock ordering**: dono threads pehle chhote id wala lock lete hain. 20,000 transfers, koi deadlock nahi.
3. **tryLock + back off + retry**: order ulta hi hai, par doosra lock busy ho toh sab chhodo aur dobara try karo (jaise app deadlock error pe transaction retry karti hai).

```java run
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

class Account {
    final int id;
    final ReentrantLock lock = new ReentrantLock();
    long balance; // guarded by lock

    Account(int id, long balance) {
        this.id = id;
        this.balance = balance;
    }
}

class Main {

    // 1) Two threads take the same two locks in OPPOSITE order.
    //    Latches force the bad interleaving every time: both hold their first lock,
    //    then both try the second one. With lock() they would wait forever;
    //    tryLock(timeout) lets them notice it (like a database lock timeout).
    static boolean[] oppositeOrder(Account a, Account b) throws InterruptedException {
        CountDownLatch bothHoldFirst = new CountDownLatch(2);
        CountDownLatch bothTried = new CountDownLatch(2);
        boolean[] gotBoth = new boolean[2];
        Thread t1 = new Thread(() -> grab(a, b, bothHoldFirst, bothTried, gotBoth, 0));
        Thread t2 = new Thread(() -> grab(b, a, bothHoldFirst, bothTried, gotBoth, 1));
        t1.start();
        t2.start();
        t1.join();
        t2.join();
        return gotBoth;
    }

    static void grab(Account first, Account second, CountDownLatch bothHoldFirst,
                     CountDownLatch bothTried, boolean[] gotBoth, int slot) {
        first.lock.lock();
        try {
            bothHoldFirst.countDown();
            await(bothHoldFirst);
            boolean ok = false;
            try {
                ok = second.lock.tryLock(50, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            gotBoth[slot] = ok;
            bothTried.countDown();
            await(bothTried); // nobody lets go until both have tried
            if (ok) {
                second.lock.unlock();
            }
        } finally {
            first.lock.unlock();
        }
    }

    // 2) Fix: every thread locks the account with the LOWER id first.
    static void transferOrdered(Account from, Account to, long amount) {
        Account first = from.id < to.id ? from : to;
        Account second = first == from ? to : from;
        first.lock.lock();
        try {
            second.lock.lock();
            try {
                from.balance -= amount;
                to.balance += amount;
            } finally {
                second.lock.unlock();
            }
        } finally {
            first.lock.unlock();
        }
    }

    // 3) Other fix: keep any order, but never wait forever. If the second lock is busy,
    //    release everything, back off and retry (what an app does after a deadlock error).
    static void transferWithRetry(Account from, Account to, long amount) {
        while (true) {
            from.lock.lock();
            try {
                if (to.lock.tryLock()) {
                    try {
                        from.balance -= amount;
                        to.balance += amount;
                        return;
                    } finally {
                        to.lock.unlock();
                    }
                }
            } finally {
                from.lock.unlock();
            }
            Thread.yield(); // back off before the next attempt
        }
    }

    static void await(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    static void runBoth(Runnable r1, Runnable r2) throws InterruptedException {
        Thread t1 = new Thread(r1);
        Thread t2 = new Thread(r2);
        t1.start();
        t2.start();
        t1.join();
        t2.join();
    }

    public static void main(String[] args) throws InterruptedException {
        Account a = new Account(1, 100_000);
        Account b = new Account(2, 100_000);
        boolean[] got = oppositeOrder(a, b);
        System.out.println("1) Opposite lock order, tryLock with timeout");
        System.out.println("   T1 got both locks: " + got[0] + ", T2 got both locks: " + got[1]);
        System.out.println("   with plain lock() both would wait forever: deadlock");

        int n = 10_000;
        runBoth(() -> { for (int i = 0; i < n; i++) transferOrdered(a, b, 3); },
                () -> { for (int i = 0; i < n; i++) transferOrdered(b, a, 1); });
        System.out.println("2) Lock ordering (lower id first): " + (2 * n) + " transfers done");
        System.out.println("   A=" + a.balance + ", B=" + b.balance + ", total=" + (a.balance + b.balance));

        Account c = new Account(3, 100_000);
        Account d = new Account(4, 100_000);
        runBoth(() -> { for (int i = 0; i < n; i++) transferWithRetry(c, d, 3); },
                () -> { for (int i = 0; i < n; i++) transferWithRetry(d, c, 1); });
        System.out.println("3) Opposite order + tryLock + back off and retry: " + (2 * n) + " transfers done");
        System.out.println("   C=" + c.balance + ", D=" + d.balance + ", total=" + (c.balance + d.balance));
    }
}
```

```output
1) Opposite lock order, tryLock with timeout
   T1 got both locks: false, T2 got both locks: false
   with plain lock() both would wait forever: deadlock
2) Lock ordering (lower id first): 20000 transfers done
   A=80000, B=120000, total=200000
3) Opposite order + tryLock + back off and retry: 20000 transfers done
   C=80000, D=120000, total=200000
```

Database mapping: `ReentrantLock` = row lock, `tryLock(timeout)` = `lock_timeout` / `innodb_lock_wait_timeout`, `tryLock()` bina wait = `NOWAIT`, "chhota id pehle" = `ORDER BY id FOR UPDATE`, aur part 3 ka loop = deadlock error pe transaction retry. Ek farak: Java JVM deadlock ko khud detect karke kisi thread ko nahi maarta (thread dump mein "Found one Java-level deadlock" dikhta hai, bas); database karta hai.

## Lock timeouts

Deadlock nahi, par ek transaction bahut der se lock pakde baithi hai (lambi report, atki hui app). Kitna wait karein?

| | MySQL InnoDB | PostgreSQL |
|---|---|---|
| Setting | `innodb_lock_wait_timeout` (default **50 seconds**) | `lock_timeout` (default **0 = hamesha wait**) |
| Error | `ERROR 1205: Lock wait timeout exceeded; try restarting transaction` | `ERROR: canceling statement due to lock timeout` (SQLSTATE `55P03`) |
| Saath mein | `innodb_rollback_on_timeout` (default OFF: sirf statement rollback) | `statement_timeout`, `idle_in_transaction_session_timeout` |

50 second ya "infinite" web requests ke liye bahut zyada hai: request ka HTTP timeout pehle aa jaayega, aur connection pakda rahega. Per-session ya per-transaction chhota timeout set karo (`SET LOCAL lock_timeout = '2s'` Postgres mein; MySQL mein `SET SESSION innodb_lock_wait_timeout = 5`), aur migrations mein hamesha. Dhyan: MySQL mein timeout pe by default sirf statement rollback hota hai, transaction khuli rehti hai; app ko khud ROLLBACK karna chahiye.

## Advisory locks

Kabhi lock kisi **row** pe nahi, kisi **idea** pe chahiye: "yeh nightly billing job ek waqt pe sirf ek instance chalaye", "is user ka KYC flow ek waqt pe ek hi process chalaye". Iske liye **advisory locks**: database ek named / numbered lock deta hai jiska matlab sirf tumhari app jaanti hai.

```sql
-- PostgreSQL: lock on an arbitrary 64-bit key
SELECT pg_try_advisory_lock(42);       -- true if we got it, false if someone else holds it
-- ... run the nightly job ...
SELECT pg_advisory_unlock(42);

-- transaction-scoped variant: released automatically at COMMIT / ROLLBACK
SELECT pg_advisory_xact_lock(hashtext('kyc:user:1042'));

-- MySQL: named lock with a timeout in seconds
SELECT GET_LOCK('nightly-billing', 0);   -- 1 = got it, 0 = busy
SELECT RELEASE_LOCK('nightly-billing');
```

- Flyway Postgres pe migrations ke dauraan advisory lock leta hai, taaki do app instances ek saath migrate na karein. ShedLock jaisi libraries (scheduled jobs ka single-run) bhi DB pe lock rakhti hain.
- **Session-level** advisory lock connection ke saath bandha hai. Connection pool ke saath dhyan: lock liya, connection pool mein wapas gaya bina unlock ke, toh lock kisi aur request ke paas "chala gaya". Transaction-level variant (`_xact_`) zyada safe hai.
- Yeh sirf **ek database** ke clients ke beech kaam karta hai. Distributed lock (Redis, ZooKeeper, etcd) ke apne traps hain: process pause ho gaya, lease expire hui, aur ab do holders. **Fencing token** (har lock pe badhta number jise storage check kare) ke bina unpe correctness mat chhodo ([hld-15](#/topic/hld-15)).

## Debugging: kaun kisko block kar raha hai

### PostgreSQL

```sql
-- who is blocked, and by whom
SELECT a.pid,
       a.state,
       now() - a.xact_start   AS xact_age,
       pg_blocking_pids(a.pid) AS blocked_by,
       left(a.query, 80)      AS query
FROM pg_stat_activity a
WHERE cardinality(pg_blocking_pids(a.pid)) > 0;

-- raw lock table: which relation / row each backend holds or waits for
SELECT l.pid, l.locktype, l.relation::regclass AS rel, l.mode, l.granted
FROM pg_locks l
WHERE NOT l.granted;
```

- `pg_stat_activity` mein `state = 'idle in transaction'` aur purana `xact_start` = woh connection jo locks pakde baithi hai. `SELECT pg_terminate_backend(pid);` aakhri hathiyaar.
- `log_lock_waits = on` se `deadlock_timeout` se lambe waits log mein aate hain. Deadlocks hamesha server log mein dono statements ke saath.

### MySQL InnoDB

```sql
SHOW ENGINE INNODB STATUS;                  -- see the "LATEST DETECTED DEADLOCK" section
SELECT * FROM sys.innodb_lock_waits;        -- who waits for whom, with the blocking query
SELECT * FROM performance_schema.data_locks;       -- every lock currently held (MySQL 8)
SELECT * FROM performance_schema.data_lock_waits;
```

`SHOW ENGINE INNODB STATUS` ka deadlock section kuch aisa dikhta hai (shortened, illustrative):

```text
------------------------
LATEST DETECTED DEADLOCK
------------------------
*** (1) TRANSACTION:
TRANSACTION 4211, ACTIVE 3 sec starting index read
UPDATE wallets SET balance = balance + 100 WHERE user_id = 2
*** (1) HOLDS THE LOCK(S):
RECORD LOCKS ... index PRIMARY of table `pay`.`wallets` ... lock_mode X locks rec but not gap
*** (1) WAITING FOR THIS LOCK TO BE GRANTED:
RECORD LOCKS ... index PRIMARY of table `pay`.`wallets` ... lock_mode X locks rec but not gap
*** (2) TRANSACTION:
TRANSACTION 4212, ACTIVE 3 sec starting index read
UPDATE wallets SET balance = balance + 50 WHERE user_id = 1
...
*** WE ROLL BACK TRANSACTION (2)
```

Padho: dono transactions ke "HOLDS" aur "WAITING FOR" dekho, kaunsa index aur lock mode (`X`, `locks rec but not gap`, `locks gap before rec`, `insert intention`). Isse pata chalta hai ki cycle row order ka hai ya gap lock ka. Status sirf **aakhri** deadlock dikhata hai; saare log mein chahiye toh `innodb_print_all_deadlocks = ON`.

::: interview
"Production mein deadlocks aa rahe hain, kya karoge?" Jawab: (1) Data lo: MySQL `innodb_print_all_deadlocks` / `SHOW ENGINE INNODB STATUS`, Postgres server log. Kaunsi do queries, kaunse index, kaunsa lock mode. (2) Pattern pehchaano: same rows ulte order mein? Gap lock + insert? Missing index se zyada rows lock? (3) Fix: consistent order (ids sort karke, `ORDER BY id FOR UPDATE`), check-then-insert ko UPSERT, index add, transaction chhoti, MySQL mein RC consider. (4) Har write path pe deadlock retry rakho, kyunki zero deadlocks guarantee nahi hote. (5) Metric lagao (deadlocks/min) taaki regression pakda jaaye.
:::

## Quick recap

- S lock (padh raha hoon) S ke saath compatible; X lock (badal raha hoon) kisi ke saath nahi. MVCC mein plain SELECT lock nahi leta; writes aur locking reads lete hain, aur locks commit tak rehte hain.
- Row locks concurrency dete hain, table locks sasta par blocking. InnoDB row locks index records pe hain: WHERE pe index nahi toh scan ki saari rows lock. Postgres mein ALTER ka ACCESS EXCLUSIVE lock queue bana ke sab rok sakta hai: migrations mein `lock_timeout`.
- Intention locks (IS, IX) table level pe batate hain ki andar row locks hain; IX-IX compatible.
- InnoDB RR: record, gap, next-key (record + pehle ka gap), insert intention locks. Gap locks phantom inserts rokte hain, aapas mein conflict nahi karte. RC mein zyada tar gap locks nahi.
- `FOR UPDATE` (X) / `FOR SHARE` (S) = pessimistic locking. `NOWAIT` turant error, `SKIP LOCKED` locked rows chhodo: job queue pattern (claim chhoti transaction mein, kaam bahar).
- Optimistic: `version` column, `UPDATE ... WHERE id = ? AND version = ?`, 0 rows = conflict (JPA `@Version`). Pessimistic: `FOR UPDATE` (JPA `PESSIMISTIC_WRITE`). Rare conflicts → optimistic; hot rows → pessimistic ya atomic UPDATE.
- Atomic `UPDATE ... SET x = x - 1 WHERE id = ? AND x > 0` lost update ka sabse simple fix hai; affected rows check karo. Hot rows ke liye buckets / Redis / queue.
- Deadlock = wait-for graph mein cycle. InnoDB turant detect karke chhoti transaction rollback karta hai (1213 / 40001); Postgres `deadlock_timeout` ke baad (40P01). App poori transaction retry kare.
- Bachao: consistent lock order, chhoti transactions, indexes, upar-front locks, UPSERT instead of check-then-insert, retry. Timeouts: `innodb_lock_wait_timeout` (50s), Postgres `lock_timeout` (0 = infinite): chhota set karo.
- Advisory locks app-defined names / numbers pe (jobs, migrations); session vs transaction scope. Debug: `pg_stat_activity` + `pg_blocking_pids` + `pg_locks`; MySQL `SHOW ENGINE INNODB STATUS`, `sys.innodb_lock_waits`, `performance_schema.data_locks`.

::: quiz
@q Transaction A ke paas ek row ka **shared (S)** lock hai. Transaction B usi row pe kya le sakti hai bina wait kiye?
@options
- Exclusive (X) lock
- Shared (S) lock
- Kuch nahi
- Dono S aur X
@answer 2
@explain S-S compatible hain (kai readers ek saath). X kisi bhi lock ke saath compatible nahi, toh B ko X ke liye A ke commit ka wait karna padega.
:::

::: quiz
@q MySQL InnoDB (REPEATABLE READ) mein `UPDATE orders SET status = 'X' WHERE note = 'abc'` chala, aur `note` pe koi index nahi hai. Locking pe kya asar?
@options
- Sirf matching rows lock hongi
- InnoDB ko table scan karna padega aur scan ki gayi lagbhag saari rows (aur gaps) lock ho jaayengi, practically poori table
- Koi lock nahi lagega
- Sirf table pe IX lock lagega, rows pe nahi
@answer 2
@explain InnoDB row locks index records pe lagta hai. Index nahi toh clustered index ka full scan, aur RR mein scan ki har row lock. Isliye UPDATE / DELETE ke WHERE pe index concurrency ke liye bhi zaroori hai.
:::

::: quiz
@q Intention locks (IS / IX) ka main purpose kya hai?
@options
- Row level pe deadlock rokna
- Table level pe sasta signal dena ki andar kuch rows locked hain, taaki table lock maangne wale ko har row check na karni pade
- Gap locks ko replace karna
- Optimistic locking implement karna
@answer 2
@explain Row lock se pehle table pe IS/IX lagta hai. Table-level S/X lock maangne wala sirf table level dekh ke conflict jaan leta hai. IX-IX compatible hain, toh alag rows ke updates ek doosre ko nahi rokte.
:::

::: quiz
@q 10 worker instances ek `jobs` table se pending jobs uthate hain. Har job ek hi worker ko mile aur workers ek doosre ka wait na karein. Best clause?
@options
- `FOR UPDATE`
- `FOR UPDATE NOWAIT`
- `FOR UPDATE SKIP LOCKED`
- `FOR SHARE`
@answer 3
@explain SKIP LOCKED doosre workers ki locked rows ko chhod ke agli free rows deta hai: no duplicates, no waiting. FOR UPDATE wait karata, NOWAIT error deta.
:::

::: quiz
@q Optimistic locking mein `UPDATE orders SET status = ?, version = version + 1 WHERE id = 42 AND version = 7` ne **0 rows** affect kin. Iska matlab?
@options
- Order exist nahi karta, ya kisi aur ne read ke baad order update kar diya (version badal gaya); reload karke retry karo ya user ko conflict batao
- Database mein error hai
- Update successful tha
- Deadlock hua
@answer 1
@explain Version mismatch = concurrent modification. JPA `@Version` yahi check karta hai aur OptimisticLockException / ObjectOptimisticLockingFailureException deta hai.
:::

::: quiz
@q Flash sale mein stock oversell rokne ka sabse simple aur race-free SQL kaunsa hai?
@options
- `SELECT stock ...` phir app mein check, phir `UPDATE products SET stock = <new value>`
- `UPDATE products SET stock = stock - 1 WHERE product_id = ? AND stock > 0` aur affected rows check
- `SELECT stock ... FOR SHARE` phir UPDATE
- READ UNCOMMITTED isolation
@answer 2
@explain Atomic UPDATE latest committed value pe calculate aur check karta hai, row lock ke saath. 0 rows = stock khatam. Read-then-write lost update deta hai; FOR SHARE ke baad dono ka UPDATE deadlock tak ja sakta hai.
:::

::: quiz
@q Transaction A row 1 lock karke row 2 maangti hai, aur B row 2 lock karke row 1. Database kya karega?
@options
- Dono hamesha ke liye wait karengi
- Wait-for graph mein cycle detect karke ek transaction ko victim chunke rollback karega; doosri aage badhegi
- Dono ko commit kar dega
- Dono rollback
@answer 2
@explain InnoDB turant detect karta hai (error 1213), Postgres `deadlock_timeout` ke baad (40P01). Victim app ko error milta hai aur use poori transaction retry karni chahiye.
:::

::: quiz
@q Deadlocks se bachne ka sabse effective design rule kaunsa hai?
@options
- Hamesha SERIALIZABLE isolation use karo
- Saare code paths rows ko ek consistent order mein lock karein (jaise chhota id pehle), aur transactions chhoti rakho
- Indexes hata do
- Lock timeout infinite rakho
@answer 2
@explain Consistent ordering circular wait ko hi khatam kar deta hai. Chhoti transactions, sahi indexes aur retry ise complete karte hain. SERIALIZABLE aksar zyada aborts / deadlocks laata hai.
:::

::: quiz
@q MySQL mein do sessions `SELECT * FROM t WHERE id = 25 FOR UPDATE` chalate hain (row exist nahi karti), phir dono `INSERT ... id = 25`. Kya hota hai aur fix?
@options
- Dono insert ho jaate hain
- Dono ko compatible gap locks mile, phir dono ke insert intention locks ek doosre ke gap lock pe atak gaye: deadlock. Fix: check-then-insert ki jagah seedha `INSERT ... ON DUPLICATE KEY UPDATE` / unique constraint pe bharosa
- Pehla insert fail hota hai
- Koi lock nahi lagta kyunki row nahi hai
@answer 2
@explain Gap locks aapas mein conflict nahi karte par INSERT ko rokte hain. Classic InnoDB deadlock. UPSERT ya unique constraint race ko database pe chhod deta hai.
:::

::: quiz
@q Postgres mein ek 1 ms ka `ALTER TABLE orders ADD COLUMN ...` deploy ke dauraan poori site ko minutes tak kyun rok sakta hai?
@options
- ALTER hamesha poori table rewrite karta hai
- ALTER ko ACCESS EXCLUSIVE lock chahiye; woh ek lambi chalti query ke peeche wait karta hai, aur uske peeche har nayi SELECT bhi queue mein lag jaati hai
- Postgres DDL transactional nahi hai
- Autovacuum ki wajah se
@answer 2
@explain Lock queue FIFO hai. Fix: migration mein `SET lock_timeout = '3s'` aur retry, aur pehle lambi queries / idle-in-transaction sessions check karo.
:::

::: card
@q Shared aur exclusive lock mein farak?
@a Shared (S): padhne ke liye, kai transactions ek saath le sakti hain. Exclusive (X): likhne ke liye, ek waqt pe ek, aur S ke saath bhi compatible nahi. MVCC mein plain SELECT koi lock nahi leta; UPDATE/DELETE/INSERT aur FOR UPDATE/FOR SHARE lete hain, aur locks commit tak rehte hain.
:::

::: card
@q Row lock vs table lock? Lock escalation kya hai?
@a Row lock: alag rows pe alag transactions, zyada concurrency, har lock ka overhead. Table lock: sasta par ek writer sab rok deta hai (MyISAM, DDL, LOCK TABLE). Escalation (SQL Server): bahut saare row locks ko ek table lock mein badalna, memory bachane ke liye, jo achanak blocking laata hai. InnoDB aur Postgres escalate nahi karte.
:::

::: card
@q InnoDB mein UPDATE ke WHERE pe index na ho toh locking pe kya asar?
@a InnoDB index records lock karta hai. Index nahi toh full scan, aur REPEATABLE READ mein scan ki har row aur gaps lock: practically table lock. Isliye UPDATE/DELETE/FOR UPDATE ke WHERE columns pe index speed ke saath concurrency ke liye bhi zaroori hai.
:::

::: card
@q Intention locks kya hain?
@a Table level ke locks (IS, IX) jo row lock lene se pehle lagte hain, yeh batane ke liye ki andar kuch rows S ya X locked hain. Table-level S/X maangne wala har row check kiye bina conflict jaan leta hai. IX-IX compatible hai, toh alag rows ke writers ek doosre ko nahi rokte; IX table S/X ke saath conflict karta hai.
:::

::: card
@q InnoDB ke record, gap aur next-key locks?
@a Record: ek index record. Gap: do records ke beech ki jagah, taaki koi wahan INSERT na kare (phantoms rokne ke liye). Next-key: record + uske pehle ka gap, RR mein range scans ka default. Gap locks aapas mein compatible hain, sirf inserts (insert intention lock) ko rokte hain. Unique index pe existing row ka exact match sirf record lock leta hai. RC mein zyada tar gap locks nahi.
:::

::: card
@q SELECT ... FOR UPDATE kab use karoge?
@a Jab row padh ke uske hisaab se faisla lena ho aur commit tak koi aur use na badle: balance check karke debit, seat status check karke book, write skew rokna. Row pe X lock commit tak, doosre wait karte hain. Transaction chhoti rakho. JPA mein `@Lock(PESSIMISTIC_WRITE)`. Nayi rows (phantoms) yeh nahi rokta.
:::

::: card
@q NOWAIT aur SKIP LOCKED mein farak?
@a NOWAIT: row locked hai toh wait karne ki jagah turant error, UI mein "koi aur edit kar raha hai" ke liye. SKIP LOCKED: locked rows ko chhod ke baaki free rows do, worker queues ke liye. Dono Postgres 9.5+ aur MySQL 8+ mein.
:::

::: card
@q Database table ko job queue kaise banaoge?
@a `jobs(status, run_after, ...)` + partial index on pending. Worker chhoti transaction mein `UPDATE jobs SET status='RUNNING', picked_by=?, picked_at=now() WHERE job_id IN (SELECT ... WHERE status='PENDING' ORDER BY run_after LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING ...`, commit, phir kaam transaction ke bahar, phir DONE. Mare hue workers ke liye sweeper jo purane RUNNING ko wapas PENDING kare.
:::

::: card
@q Optimistic locking kaise kaam karta hai?
@a Row mein `version` column. Read bina lock ke, write `UPDATE ... SET ..., version = version + 1 WHERE id = ? AND version = ?`. 1 row = success, 0 rows = kisi ne beech mein badla: reload + retry ya user ko 409. JPA `@Version` yeh automatic karta hai. HTTP mein ETag / If-Match isi ka roop hai.
:::

::: card
@q Optimistic vs pessimistic locking: kab kaunsa?
@a Optimistic: conflicts rare, read-heavy, lamba user think time (form edit); koi lock hold nahi, conflict pe retry. Pessimistic: conflicts frequent, hot rows, retry mehenga; FOR UPDATE se doosre wait karte hain, deadlock risk. Default optimistic, hot short sections pe pessimistic ya atomic UPDATE. User ke think time mein kabhi DB lock mat pakdo.
:::

::: card
@q Lost update ko bina version column aur bina FOR UPDATE ke kaise rokoge?
@a Read-modify-write ko ek atomic statement banao: `UPDATE products SET stock = stock - 1 WHERE id = ? AND stock > 0`. UPDATE latest committed value pe row lock ke saath chalta hai, toh concurrent updates serialize hote hain aur condition oversell rokti hai. Affected rows 0 = fail. Wallet aur seat booking mein bhi yahi.
:::

::: card
@q Hot row contention kya hai aur fix?
@a Ek hi row (flash sale product, global counter) pe hazaaron writes/sec: har UPDATE X lock leta hai, toh sab line mein. Fixes: counter ko N bucket rows mein todo aur sum karo, Redis `DECR` + async DB sync, ya requests ko queue mein daal ke single consumer. Isolation level badalne se yeh theek nahi hota.
:::

::: card
@q Database deadlock kaise banta hai? Example?
@a Do transactions ek doosre ke pakde lock ka wait karein, cycle mein. A row 1 lock karke row 2 maange, B row 2 lock karke row 1 maange (ulte direction ke transfers). Doosre sources: MySQL gap lock + insert, FK shared locks, missing index se zyada rows lock, S se X upgrade.
:::

::: card
@q Database deadlock detect kaise karta hai aur victim kaun?
@a Wait-for graph mein cycle dhoondh ke. InnoDB har lock wait pe turant check karta hai aur usually chhoti transaction (kam rows badli, rollback sasta) ko rollback karta hai: error 1213, SQLSTATE 40001. Postgres `deadlock_timeout` (1s) ke baad check karta hai aur checking process ko abort: 40P01. App poori transaction retry kare.
:::

::: card
@q Deadlocks avoid karne ke tareeke?
@a Consistent lock order (ids sort karke, `ORDER BY id FOR UPDATE`), chhoti transactions, WHERE pe sahi index, saare zaroori locks shuru mein (S se X upgrade nahi), check-then-insert ki jagah UPSERT, MySQL mein RC se gap locks kam. Aur phir bhi deadlock aaye toh retry with backoff, kyunki zero deadlocks ki guarantee nahi.
:::

::: card
@q Lock wait timeouts ke defaults aur kya set karna chahiye?
@a MySQL `innodb_lock_wait_timeout` 50 second (error 1205; default mein sirf statement rollback, transaction khuli). Postgres `lock_timeout` 0 = hamesha wait. Web requests ke liye bahut lamba: session/transaction level pe chhota timeout (Postgres `SET LOCAL lock_timeout = '2s'`), migrations mein hamesha, saath mein `statement_timeout` aur `idle_in_transaction_session_timeout`.
:::

::: card
@q Advisory lock kya hai aur kab use karoge?
@a Database ka app-defined lock kisi number/naam pe, kisi row pe nahi. Postgres `pg_try_advisory_lock(key)` / `pg_advisory_xact_lock`, MySQL `GET_LOCK(name, timeout)`. Use: scheduled job ek hi instance chalaye, migrations (Flyway), per-user flow serialize. Session-level lock pooled connection ke saath leak ho sakta hai, transaction-level safer. Sirf ek DB ke clients ke beech kaam karta hai.
:::

::: card
@q Production mein lock waits ya deadlocks kaise debug karoge?
@a Postgres: `pg_stat_activity` + `pg_blocking_pids(pid)` (kaun kisko rok raha hai, idle in transaction sessions), `pg_locks`, `log_lock_waits`, server log mein deadlock details. MySQL: `SHOW ENGINE INNODB STATUS` (LATEST DETECTED DEADLOCK: holds / waiting for, index, lock mode), `sys.innodb_lock_waits`, `performance_schema.data_locks`, `innodb_print_all_deadlocks = ON`. Phir pattern (order, gap, index) pehchaan ke fix.
:::
