# Theory: Transactions, ACID & isolation levels

Paytm se 500 rupaye bheje. Database mein do kaam hue: tumhare wallet se 500 ghate, dost ke wallet mein 500 bade. Agar pehla hua aur doosre se pehle server crash ho gaya? 500 rupaye hawa mein. Agar do requests ek saath tumhara balance padh ke dono ne 500 ghataya? Balance 1000 tha, do transfer hue, par balance 500 dikh raha hai.

Yeh do alag problems hain, aur **transactions** dono ka jawab hain:

1. **Failure ke saath sahi rehna**: ya toh poora kaam ho, ya kuch bhi nahi (atomicity, durability).
2. **Concurrency ke saath sahi rehna**: ek saath chalti transactions ek doosre ko kitna dekh sakti hain (isolation).

SDE-2 interviews mein yeh topic backend rounds, system design (payments, booking) aur Spring `@Transactional` sawaalon mein baar baar aata hai. Is chapter ke baad tumhe ACID ka har letter "kaise implement hota hai" ke saath bolna aana chahiye, har anomaly ki timeline banani aani chahiye, aur Postgres vs MySQL ke default behaviour ka farak pata hona chahiye.

## Transaction kya hai

Ek ya zyada SQL statements ka group jo **ek unit** ki tarah chalta hai.

```sql
BEGIN;
UPDATE wallets SET balance = balance - 500 WHERE user_id = 1;
UPDATE wallets SET balance = balance + 500 WHERE user_id = 2;
INSERT INTO ledger (from_user, to_user, amount) VALUES (1, 2, 500);
COMMIT;
```

- `BEGIN` (ya `START TRANSACTION`) transaction shuru karta hai.
- `COMMIT` saare changes permanent karta hai, ek saath.
- `ROLLBACK` saare changes undo karta hai, jaise kuch hua hi nahi.
- Beech mein error aaye (constraint violation, crash, deadlock) toh database transaction ko rollback kar deta hai (Postgres mein transaction "aborted" state mein chala jaata hai, aage ke statements tab tak fail jab tak ROLLBACK na karo).

## ACID: har letter aur use kaun implement karta hai

| Letter | Guarantee | Kaun implement karta hai |
|---|---|---|
| **A**tomicity | Sab ya kuch nahi | Undo information (InnoDB undo log; Postgres mein purani row versions + commit status) aur rollback |
| **C**onsistency | Transaction database ko ek valid state se doosri valid state mein le jaaye | Constraints (PK, FK, CHECK, UNIQUE) + **application** ke invariants |
| **I**solation | Concurrent transactions ek doosre ke adhoore kaam se bache rahein | Locks aur/ya MVCC snapshots, isolation level ke hisaab se |
| **D**urability | Commit ke baad data crash mein bhi nahi khoyega | Write-ahead log (WAL / redo log) jo commit pe disk pe `fsync` hota hai |

### Atomicity

Transfer ka pehla UPDATE ho gaya, doosra fail hua. Atomicity kehti hai pehle wala bhi undo hoga. InnoDB har change se pehle purani value **undo log** mein likhta hai; rollback pe wahan se wapas. Postgres alag tareeke se karta hai: update **nayi row version** likhta hai aur purani wahin rehti hai; transaction abort hua toh nayi version "aborted transaction ki" maan ke ignore hoti hai (baad mein VACUUM saaf karta hai). Crash ke baad recovery bhi adhoori transactions ko undo / ignore karti hai.

Atomicity ka matlab "ek saath sab ko dikhe" nahi hai, woh isolation ka kaam hai. Atomicity sirf "abort hua toh koi nishaan nahi" hai.

### Consistency

Yeh letter thoda odd hai: iska bada hissa **tumhari** zimmedari hai. Database sirf woh invariants enforce karta hai jo tumne constraints mein likhe (balance `CHECK (balance >= 0)`, FK, UNIQUE). "Total paisa system mein constant rahe" jaisa rule app logic sahi likhne se aata hai. Interview mein yeh bolna accha hai: "A, I, D database ki properties hain; C application aur database dono milke dete hain."

(Distributed systems ka CAP wala "consistency" bilkul alag cheez hai: woh replicas ke beech linearizability hai. [hld-14](#/topic/hld-14) dekho. Naam same, matlab alag.)

### Durability aur WAL

Commit ho gaya, "Payment successful" dikha, aur agle second power chali gayi. Data bachna chahiye. Seedha tareeka: commit pe har badla hua data page disk pe likho. Problem: ek transaction 20 alag pages chhoota hai, sab random jagah: 20 random writes, slow.

**Write-ahead logging (WAL)** ka funda:

1. Har change pehle ek **log record** ki tarah ek append-only file mein likho ("page 812 pe row 4 ki balance 1000 → 500").
2. Commit pe sirf **log** ko disk pe `fsync` karo. Log sequential append hai, toh tez.
3. Asli data pages memory (buffer pool) mein badle rehte hain aur baad mein aaram se disk pe jaate hain (**checkpoint**).
4. Crash hua? Restart pe log padho: committed transactions ke changes jo pages tak nahi pahunche, unhe **redo** karo; jo commit nahi hui, unhe **undo** / ignore karo.

Rule: "log pehle, data baad mein", isliye **write-ahead**.

| Database | Naam |
|---|---|
| PostgreSQL | WAL (`pg_wal` directory) |
| MySQL InnoDB | **Redo log** (durability) + **undo log** (rollback aur MVCC) + binlog (replication ke liye, server level) |
| SQLite | Rollback journal (default) ya WAL mode |

Kai transactions ek saath commit hon toh database unke log ko ek hi `fsync` mein likh deta hai (**group commit**), throughput ke liye. Durability ko relax karne ke knobs bhi hain: Postgres `synchronous_commit = off`, MySQL `innodb_flush_log_at_trx_commit = 2`: tez commits, par crash pe aakhri kuch milliseconds ke commits kho sakte ho. Payments pe kabhi nahi; analytics events pe shayad. Aur yahi WAL replication ki bhi buniyaad hai: replicas WAL stream padh ke apply karti hain ([hld-10](#/topic/hld-10)).

::: interview
"ACID explain karo" pe sirf full forms mat bolo. Har letter ke saath mechanism bolo: "Atomicity undo log / rollback se, Durability WAL ke fsync-on-commit se, Isolation locks aur MVCC se, aur Consistency constraints plus application invariants se." Phir ek line: "Isolation ek spectrum hai, aur production databases default mein full serializability nahi dete." Yahi agla sawaal khulwata hai.
:::

## Isolation: problem kya hai

Perfect isolation = **serializable**: concurrent transactions ka result aisa ho jaise woh ek ke baad ek (kisi order mein) chali hon. Yeh mehenga hai (zyada locks ya zyada aborts), isliye databases kamzor levels dete hain jo kuch **anomalies** allow karte hain. Pehle anomalies samjho, phir levels.

Har timeline mein do sessions hain, A aur B, aur time upar se neeche chalta hai.

### 1. Dirty read

Doosri transaction ka **uncommitted** data padh lena.

| Time | Session A | Session B |
|---|---|---|
| t1 | `BEGIN;` | |
| t2 | `UPDATE accounts SET balance = 0 WHERE id = 1;` (pehle 1000) | |
| t3 | | `SELECT balance FROM accounts WHERE id = 1;` → **0** |
| t4 | `ROLLBACK;` | |
| t5 | | B ne 0 dekh ke user ko "insufficient funds" bol diya. Balance kabhi 0 tha hi nahi. |

B ne aisa data dekha jo kabhi exist hi nahi kiya.

### 2. Non-repeatable read

Ek hi transaction mein **wahi row** do baar padhi, aur beech mein kisi aur ne commit kar diya, toh alag value.

| Time | Session A | Session B |
|---|---|---|
| t1 | `BEGIN;` | |
| t2 | `SELECT balance FROM accounts WHERE id = 1;` → 1000 | |
| t3 | | `UPDATE accounts SET balance = 700 WHERE id = 1; COMMIT;` |
| t4 | `SELECT balance FROM accounts WHERE id = 1;` → **700** | |
| t5 | `COMMIT;` | |

A ki report mein ek hi account ke do alag balance. Report / audit queries ke liye yeh bura hai.

### 3. Phantom read

Ek hi **condition** se do baar query ki, aur doosri baar **nayi rows** aa gayi (ya kuch gayab), kyunki kisi ne beech mein insert / delete commit kiya.

| Time | Session A | Session B |
|---|---|---|
| t1 | `BEGIN;` | |
| t2 | `SELECT COUNT(*) FROM bookings WHERE room = 101 AND day = '2025-03-01';` → 0 | |
| t3 | | `INSERT INTO bookings (room, day) VALUES (101, '2025-03-01'); COMMIT;` |
| t4 | `SELECT COUNT(*) FROM bookings WHERE room = 101 AND day = '2025-03-01';` → **1** | |

Non-repeatable read **existing row** ke badalne ke baare mein hai; phantom **condition ke set** ke badalne (nayi rows) ke baare mein. Row locks phantom nahi rok sakte, kyunki jo row abhi exist hi nahi karti use lock kaise karoge? Iske liye range / gap / predicate locks chahiye ([chapter 15](#/topic/sql-15)).

### 4. Lost update

Dono transactions ne same value padhi, apne hisaab se nayi value calculate ki, aur likh di. Ek ka update doosre ne **overwrite** kar diya.

| Time | Session A | Session B |
|---|---|---|
| t1 | `BEGIN;` | `BEGIN;` |
| t2 | `SELECT stock FROM products WHERE id = 7;` → 10 | |
| t3 | | `SELECT stock FROM products WHERE id = 7;` → 10 |
| t4 | app: 10 − 1 = 9. `UPDATE products SET stock = 9 WHERE id = 7;` | |
| t5 | `COMMIT;` | |
| t6 | | app: 10 − 1 = 9. `UPDATE products SET stock = 9 WHERE id = 7;` |
| t7 | | `COMMIT;` → stock = **9**, jabki 2 items bik gaye (sahi: 8) |

Yeh **read-modify-write** pattern ka bug hai, aur yeh production mein sabse common concurrency bug hai (JPA mein `entity = findById(); entity.setStock(entity.getStock() - 1); save();` exactly yahi hai). Fix: atomic `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock > 0`, ya `SELECT ... FOR UPDATE`, ya optimistic locking (`version` column). Teeno [chapter 15](#/topic/sql-15) mein.

### 5. Write skew

Sabse subtle anomaly. Do transactions **alag alag rows** update karti hain, isliye koi direct conflict nahi, par dono ne ek **shared condition** padh ke faisla liya tha, aur dono ke baad woh condition toot jaati hai.

Classic example: hospital mein rule hai ki **kam se kam ek doctor on-call** rahe. Abhi Alice aur Bob dono on-call hain. Dono ek saath chhutti lene ki koshish karte hain:

| Time | Session A (Alice) | Session B (Bob) |
|---|---|---|
| t1 | `BEGIN;` | `BEGIN;` |
| t2 | `SELECT COUNT(*) FROM doctors WHERE on_call;` → 2 | |
| t3 | | `SELECT COUNT(*) FROM doctors WHERE on_call;` → 2 |
| t4 | 2 ≥ 2, theek. `UPDATE doctors SET on_call = false WHERE name = 'Alice';` | |
| t5 | | 2 ≥ 2, theek. `UPDATE doctors SET on_call = false WHERE name = 'Bob';` |
| t6 | `COMMIT;` | `COMMIT;` → **0 doctors on-call** |

Dono ne alag rows likhi, toh row locks ka koi clash nahi, aur snapshot isolation dono ko commit karne deta hai. Real-life versions: do log same meeting room same time pe book karein (jab booking ek nayi row hai aur check "is time pe koi booking hai?" hai), username uniqueness app mein check karna, account ke do linked wallets se ek saath kharch karna jab rule "total ≥ 0" ho.

Fix: SERIALIZABLE isolation, ya jis condition pe faisla liya uski rows ko `FOR UPDATE` se lock karo, ya condition ko ek constraint bana do (UNIQUE / exclusion constraint), ya conflict ko ek row pe materialize karo (jaise ek `rooms` row ko lock karo).

## Chaar SQL isolation levels

SQL standard chaar levels define karta hai, is hisaab se ki woh kaunsi anomalies **rokte** hain:

| Level | Dirty read | Non-repeatable read | Phantom |
|---|---|---|---|
| READ UNCOMMITTED | possible | possible | possible |
| READ COMMITTED | ✓ prevented | possible | possible |
| REPEATABLE READ | ✓ | ✓ prevented | possible (standard ke hisaab se) |
| SERIALIZABLE | ✓ | ✓ | ✓ prevented |

Standard sirf teen anomalies mein define karta hai, par real databases mein lost update aur write skew bhi matter karte hain. Aur real implementations standard se **alag** hain. Yeh table interview mein bahut kaam ki hai:

| | PostgreSQL | MySQL InnoDB |
|---|---|---|
| **Default** | **READ COMMITTED** | **REPEATABLE READ** |
| READ UNCOMMITTED | READ COMMITTED jaisa hi chalta hai (dirty read kabhi nahi) | Sach mein dirty reads |
| READ COMMITTED | Har **statement** ko naya snapshot | Har **statement** (consistent read) ko naya snapshot |
| REPEATABLE READ | **Snapshot isolation**: poori transaction ek snapshot. Phantoms bhi nahi dikhte. Lost update pe doosri transaction ko **serialization error** milta hai. Write skew possible. | Plain `SELECT` ek snapshot dekhta hai. Par `UPDATE` / `DELETE` / `SELECT ... FOR UPDATE` **latest committed** data pe kaam karte hain ("current read"), next-key locks ke saath. Read-modify-write wala lost update **hota hai** (plain SELECT ke saath). Write skew possible. |
| SERIALIZABLE | **SSI** (Serializable Snapshot Isolation): conflicts detect karke ek transaction abort (`40001`), retry karo | Locking: plain SELECT bhi shared lock leta hai (jab autocommit off ho). Zyada blocking aur deadlocks. |

Oracle aur SQL Server ka default bhi READ COMMITTED hai. SQL Server ka RC by default locking se chalta hai; `READ_COMMITTED_SNAPSHOT` ON karne pe MVCC wala.

::: warn
"MySQL REPEATABLE READ mein lost update nahi hota" ek common galatfehmi hai. Plain `SELECT stock` snapshot se 10 deta hai, phir `UPDATE ... SET stock = 9` latest row pe likhta hai (B ka update A ke commit ke baad apply hota hai, A ka kaam overwrite). MySQL error nahi deta. Postgres REPEATABLE READ mein yahi scenario B ko "could not serialize access due to concurrent update" deta hai. Dono mein asli fix wahi hai: atomic UPDATE, `FOR UPDATE`, ya version column.
:::

### Kaunsa level kab?

- **READ COMMITTED** (Postgres default): zyada tar OLTP kaam ke liye theek, **agar** tum read-modify-write ko atomic UPDATE / locks se karte ho. Kam aborts, kam blocking.
- **REPEATABLE READ / snapshot**: reports, exports, backups (`pg_dump` aur `mysqldump --single-transaction` isi ka use karte hain), jahan poori transaction ek consistent tasveer dekhe.
- **SERIALIZABLE**: jab invariants complex hon aur har jagah locks sochna mushkil (write skew wale cases). Shart: app **retry** karna jaane.
- **READ UNCOMMITTED**: practically kabhi nahi.

Spring mein `@Transactional(isolation = Isolation.REPEATABLE_READ)` se per-method set hota hai; default `Isolation.DEFAULT` = database ka default ([spring-09](#/topic/spring-09)).

## MVCC: readers writers ko block nahi karte

Purane databases isolation sirf **locks** se dete the: padhne ke liye shared lock, likhne ke liye exclusive. Isme reader writer ko rokta hai aur writer reader ko. Lambi report chal rahi hai toh saare updates ruk gaye.

**MVCC (Multi-Version Concurrency Control)** ka idea: row ki **kai versions** rakho. Har transaction ek **snapshot** dekhti hai: "is moment tak jo committed tha." Writer nayi version banata hai; reader purani version padhta rehta hai. Nateeja:

- **Readers writers ko block nahi karte, writers readers ko block nahi karte.**
- Writers abhi bhi writers ko block karte hain (same row pe do UPDATE: doosra pehle ke commit / rollback ka wait karega).

Postgres, MySQL InnoDB, Oracle, SQL Server (snapshot modes), SQLite WAL mode, sab kisi na kisi form mein MVCC use karte hain.

### Snapshot kya hota hai

Snapshot basically yeh list hai: "kaunsi transactions mere shuru hone se pehle commit ho chuki thi." Ek row version visible hai agar usse banane wali transaction snapshot ke hisaab se committed thi, aur use delete / replace karne wali (agar koi hai) committed **nahi** thi.

- **READ COMMITTED**: har statement naya snapshot leta hai. Isliye do SELECT ke beech kisi ka commit dikh jaata hai (non-repeatable read).
- **REPEATABLE READ** (snapshot isolation): transaction ke pehle statement pe ek snapshot, poori transaction wahi use karti hai.

### PostgreSQL ka tareeka

- Har row version (tuple) ke header mein `xmin` (kis transaction ne banaya) aur `xmax` (kisne delete / replace kiya) hota hai.
- `UPDATE` = purani tuple pe `xmax` set + **nayi tuple** heap mein kahin aur likho. DELETE = sirf `xmax` set.
- Purani versions table mein hi padi rehti hain (**dead tuples**). **VACUUM** (autovacuum) unhe saaf karta hai jab koi bhi chalti transaction unhe dekh nahi sakti.
- Nateeja: update-heavy tables mein **bloat** hota hai agar vacuum peeche reh jaaye. Aur ek purani open transaction vacuum ko rok deti hai (neeche).
- Transaction ids 32-bit hain, toh Postgres ko unhe periodically "freeze" karna padta hai (wraparound se bachne ke liye); yeh bhi vacuum ka kaam hai.

### MySQL InnoDB ka tareeka

- Row **in place** update hoti hai (clustered index mein). Har row mein hidden columns: `DB_TRX_ID` (aakhri baar kis transaction ne badla) aur `DB_ROLL_PTR` (undo log mein purani version ka pointer).
- Purani versions **undo log** mein chain ki tarah. Reader ko purani version chahiye toh chain pe peeche chal ke reconstruct karta hai.
- Transaction ka snapshot **read view** kehlata hai.
- **Purge** thread purane undo records saaf karta hai jab koi read view unhe nahi dekh sakta. Lambi transactions hon toh undo badhta jaata hai ("history list length" metric badhta hai) aur purani versions tak pahunchna slow hota jaata hai.

| | PostgreSQL | InnoDB |
|---|---|---|
| Purani versions kahan | Heap mein hi (dead tuples) | Undo log mein |
| Update | Nayi tuple, sab indexes update (jab tak HOT nahi) | In place + undo record |
| Cleanup | VACUUM | Purge thread |
| Lambi transaction ka asar | Vacuum ruka → table / index bloat | Undo / history list badhta → reads slow |

## PostgreSQL SERIALIZABLE: SSI

Postgres ka SERIALIZABLE **locks se block nahi karta**, balki snapshot isolation ke upar ek detector lagata hai: **Serializable Snapshot Isolation (SSI)**.

- Transactions normal snapshot pe chalti hain.
- Postgres track karta hai ki kisne kya padha (predicate "SIREAD" locks, jo kisi ko block nahi karte, bas note karte hain) aur kisne kya likha.
- Agar read-write dependencies ka aisa pattern banta hai jo kisi bhi serial order se match nahi ho sakta (do consecutive rw-conflicts ka "dangerous structure"), toh ek transaction ko abort karta hai: `ERROR: could not serialize access due to read/write dependencies among transactions`, SQLSTATE **40001**.
- Doctors wala write skew: SERIALIZABLE mein ek commit hoga, doosra 40001 se fail. Retry pe woh dekhega ki ab sirf 1 doctor on-call hai, aur rule fail karke mana kar dega.

Iska matlab: SERIALIZABLE use karna = **retry logic compulsory**. Kabhi kabhi false positives bhi hote hain (conflict nahi tha par abort hua), toh retry cheap hona chahiye: transaction chhoti, side-effects (email, HTTP call) commit ke **baad**.

```java
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import javax.sql.DataSource;

class LeaveService {
    private static final String SERIALIZATION_FAILURE = "40001";
    private static final String DEADLOCK_DETECTED = "40P01";
    private final DataSource dataSource;

    LeaveService(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    /** Takes a doctor off call only if at least one other doctor stays on call. */
    boolean goOffCall(long doctorId) throws SQLException {
        for (int attempt = 1; ; attempt++) {
            try (Connection con = dataSource.getConnection()) {
                con.setAutoCommit(false);
                con.setTransactionIsolation(Connection.TRANSACTION_SERIALIZABLE);
                try {
                    boolean ok = tryGoOffCall(con, doctorId);
                    con.commit();
                    return ok;
                } catch (SQLException e) {
                    con.rollback();
                    String state = e.getSQLState();
                    boolean retryable = SERIALIZATION_FAILURE.equals(state) || DEADLOCK_DETECTED.equals(state);
                    if (!retryable || attempt == 3) {
                        throw e;
                    }
                    // retry the whole transaction from the start, with a fresh snapshot
                }
            }
        }
    }

    private boolean tryGoOffCall(Connection con, long doctorId) throws SQLException {
        int onCall;
        try (PreparedStatement ps = con.prepareStatement("SELECT COUNT(*) FROM doctors WHERE on_call");
             var rs = ps.executeQuery()) {
            rs.next();
            onCall = rs.getInt(1);
        }
        if (onCall < 2) {
            return false;
        }
        try (PreparedStatement ps = con.prepareStatement("UPDATE doctors SET on_call = false WHERE id = ?")) {
            ps.setLong(1, doctorId);
            ps.executeUpdate();
        }
        return true;
    }
}
```

Note karo: retry **poori transaction** ka hota hai (naye snapshot ke saath, SELECT dobara), sirf aakhri statement ka nahi. Spring mein yahi kaam `@Retryable` (Spring Retry, ya Spring Framework 7 ka built-in) ko `@Transactional` method ke **bahar** lagake hota hai, taaki har retry nayi transaction ho.

## Savepoints

Transaction ke andar ek "checkpoint", jahan tak partial rollback kar sakte ho, poori transaction khoye bina.

```sql
BEGIN;
INSERT INTO orders (order_id, user_id, status) VALUES (501, 7, 'PLACED');
SAVEPOINT before_coupon;
UPDATE coupons SET used = used + 1 WHERE code = 'DIWALI50';   -- fails a CHECK (limit reached)
ROLLBACK TO SAVEPOINT before_coupon;                           -- undo only the coupon part
UPDATE orders SET note = 'coupon not applied' WHERE order_id = 501;
COMMIT;                                                        -- the order is still saved
```

- `SAVEPOINT name`, `ROLLBACK TO SAVEPOINT name`, `RELEASE SAVEPOINT name`.
- Postgres mein yeh khaas kaam ka hai: transaction mein ek error aaya toh poori transaction aborted ho jaati hai; savepoint pe rollback karke aage badh sakte ho.
- Spring ka `Propagation.NESTED` andar se JDBC savepoint hi use karta hai. `REQUIRES_NEW` alag cheez hai: woh ek bilkul nayi physical transaction (alag connection) kholta hai.
- Savepoints free nahi: Postgres mein har savepoint ek subtransaction hai, aur ek transaction mein hazaaron savepoints performance problems de sakte hain. Loop ke andar har row pe savepoint mat banao.

## Autocommit

Jab tum `BEGIN` nahi likhte, toh har statement **apni alag transaction** hai jo turant commit hoti hai. Isko autocommit kehte hain, aur yeh **default** hai: `psql`, `mysql` client, JDBC (`Connection.getAutoCommit()` = true), HikariCP (default `autoCommit = true`).

Nateeje:

- Ek script jisme 3 UPDATE hain aur beech mein ek fail hua: pehle wala **commit ho chuka**. Atomicity chahiye toh explicit `BEGIN ... COMMIT`.
- JDBC mein multi-statement kaam: `con.setAutoCommit(false)`, kaam, `commit()` / `rollback()` (jaise upar ka code). Spring `@Transactional` yahi tumhare liye karta hai.
- Lakhs rows ka import autocommit mein = lakhs commits = lakhs fsync, bahut slow. Batches mein commit karo (har 1000–5000 rows).
- MySQL mein DDL (`ALTER`, `CREATE`) implicit commit karta hai, chahe autocommit off ho ([chapter 11](#/topic/sql-11)).

## Lambi transactions: chupke se nuksaan

"Transaction khol ke rakhi hai, kya farak padta hai?" Bahut padta hai:

1. **Locks pakde rehte hain.** Jo rows update kin, unke row locks commit tak. Doosri requests wait karti hain, timeouts, aur deadlocks ki sambhavna badhti hai.
2. **MVCC cleanup ruk jaata hai.** Postgres mein sabse purani open transaction ka snapshot decide karta hai ki VACUUM kya saaf kar sakta hai. Ek 6 ghante purani "idle in transaction" connection = 6 ghante ke dead tuples saari tables mein = bloat aur slow queries. InnoDB mein undo history badhti hai.
3. **Connection pool khatam.** Har open transaction ek connection pakde hai. HikariCP pool 10 ka hai aur 10 transactions slow HTTP call ka wait kar rahi hain = poori service ruk gayi.
4. **Replication lag aur failover**: bahut badi transaction replica pe bhi utni hi badi apply hoti hai.
5. **Retry mehenga**: SERIALIZABLE / deadlock abort pe poora lamba kaam dobara.

Rules of thumb:

- Transaction mein **sirf database ka kaam**. Payment gateway call, email, Kafka publish, file upload: transaction ke **bahar** (pehle ya commit ke baad). Kafka publish ko DB ke saath atomic chahiye toh **outbox pattern** ([hld-19](#/topic/hld-19)).
- Spring: `@Transactional` ko service method pe lagao jo sirf DB kaam kare; controller pe ya poori request pe nahi. Open Session In View (`spring.jpa.open-in-view`) ko off karna aksar recommend kiya jaata hai.
- Postgres: `idle_in_transaction_session_timeout` aur `statement_timeout` set karo; `pg_stat_activity` mein `state = 'idle in transaction'` aur `xact_start` purana ho toh alarm.
- Bade batch jobs ko chhoti transactions mein todo.
- Multiple services / databases ke beech ek transaction chahiye? 2PC ya Saga ([hld-16](#/topic/hld-16)), single DB transaction nahi.

::: interview
"Ek ticket booking system mein do log same seat ek saath book na kar paayein, kaise?" Achha jawab layers mein: (1) sabse simple aur strong: `UNIQUE(show_id, seat_no)` on bookings, doosra insert constraint pe fail. (2) Agar seat ek row hai: `UPDATE seats SET status = 'BOOKED', user_id = ? WHERE seat_id = ? AND status = 'AVAILABLE'`, affected rows 0 toh "already booked". (3) Multi-step flow ho toh `SELECT ... FOR UPDATE` se seat row lock ([chapter 15](#/topic/sql-15)). (4) Complex invariants ke liye SERIALIZABLE + retry. Saath mein bolo ki isolation level badalne se pehle constraint ya atomic UPDATE try karunga, kyunki woh simple aur race-proof hain.
:::

## Quick recap

- Transaction = statements ka atomic group: `BEGIN` / `COMMIT` / `ROLLBACK`. Default autocommit mein har statement apni transaction hai.
- Atomicity: undo log / purani versions + rollback. Consistency: constraints + app invariants (CAP wala consistency alag hai). Isolation: locks + MVCC. Durability: WAL / redo log, commit pe fsync; crash recovery redo + undo.
- Anomalies: dirty read (uncommitted padha), non-repeatable read (same row badli), phantom (condition ke set mein nayi rows), lost update (read-modify-write overwrite), write skew (alag rows likhi par shared condition tooti).
- Standard levels: RU < RC < RR < SERIALIZABLE. Postgres default RC, MySQL InnoDB default RR. Postgres RR = snapshot isolation (lost update pe error, write skew possible). MySQL RR: snapshot reads + locking current reads; lost update aur write skew possible.
- MVCC: kai versions, har transaction snapshot dekhti hai; readers aur writers ek doosre ko block nahi karte. Postgres: `xmin/xmax`, dead tuples, VACUUM. InnoDB: in-place + undo log chain, read view, purge.
- Postgres SERIALIZABLE = SSI: conflicts detect karke abort (40001); app ko poori transaction retry karni padti hai.
- Savepoints se partial rollback (Spring NESTED). Lambi transactions locks pakadti hain, vacuum / purge rokti hain, pool khaati hain: transaction mein sirf DB kaam, HTTP calls bahar.

::: quiz
@q Transaction B ne transaction A ka **uncommitted** change padh liya, aur baad mein A rollback ho gayi. Yeh kaunsi anomaly hai?
@options
- Non-repeatable read
- Phantom read
- Dirty read
- Write skew
@answer 3
@explain Dirty read = uncommitted data padhna. READ COMMITTED aur usse upar ke levels ise rokte hain. Postgres mein READ UNCOMMITTED bhi dirty read allow nahi karta.
:::

::: quiz
@q PostgreSQL aur MySQL InnoDB ke **default** isolation levels kya hain?
@options
- Dono SERIALIZABLE
- Postgres READ COMMITTED, MySQL REPEATABLE READ
- Postgres REPEATABLE READ, MySQL READ COMMITTED
- Dono READ COMMITTED
@answer 2
@explain Postgres (aur Oracle, SQL Server) ka default READ COMMITTED hai; MySQL InnoDB ka REPEATABLE READ. Spring ka `Isolation.DEFAULT` database ka default hi use karta hai.
:::

::: quiz
@q Durability (commit ke baad crash mein data na khoye) mainly kaise implement hoti hai?
@options
- Har commit pe saare data pages disk pe likh ke
- Write-ahead log: changes pehle log mein, commit pe log ka fsync; data pages baad mein, crash ke baad log se redo
- Data ko replica pe bhej ke
- Undo log se
@answer 2
@explain WAL sequential append hai, toh commit tez. Data pages checkpoint pe baad mein jaate hain. Crash recovery log se committed changes redo karti hai. Undo log atomicity / MVCC ke liye hai.
:::

::: quiz
@q Do doctors on-call hain. Dono transactions `COUNT(*) WHERE on_call` = 2 padhti hain aur apni apni row `on_call = false` karti hain. Snapshot isolation mein dono commit ho jaati hain. Yeh kya hai?
@options
- Lost update
- Dirty read
- Write skew
- Phantom read
@answer 3
@explain Alag rows likhi, toh row-level conflict nahi, par dono ka faisla ek shared condition pe tha jo ab toot gayi. Fix: SERIALIZABLE (SSI ek ko abort karega), ya condition wali rows `FOR UPDATE` se lock, ya constraint.
:::

::: quiz
@q Non-repeatable read aur phantom read mein farak?
@options
- Koi farak nahi
- Non-repeatable read mein ek existing row ki value badli; phantom mein ek condition ke result set mein nayi rows aayi ya gayab hui
- Phantom sirf DELETE se hota hai
- Non-repeatable read sirf SERIALIZABLE mein hota hai
@answer 2
@explain Isliye existing rows ke locks non-repeatable read rok sakte hain, par phantom ke liye range / gap / predicate locks ya snapshot chahiye.
:::

::: quiz
@q MVCC ka sabse bada fayda kya hai?
@options
- Writes ko block nahi karna padta kabhi bhi
- Readers writers ko aur writers readers ko block nahi karte, kyunki reader apne snapshot ki purani version padhta hai
- Disk space bachata hai
- Deadlocks impossible ho jaate hain
@answer 2
@explain Row ki kai versions rehti hain. Writers abhi bhi same row ke doosre writers ko block karte hain, aur purani versions ki cleanup (VACUUM / purge) ka kharcha hai.
:::

::: quiz
@q PostgreSQL SERIALIZABLE level pe app ko kya handle karna hi padega?
@options
- Kuch nahi, database sab sambhal leta hai
- Serialization failure (SQLSTATE 40001) pe poori transaction ko retry karna
- Har table ko manually lock karna
- Autocommit on rakhna
@answer 2
@explain SSI conflicts detect karke ek transaction abort karta hai. Retry poori transaction ka hona chahiye (naya snapshot, reads dobara), aur side effects commit ke baad.
:::

::: quiz
@q Postgres mein ek connection 5 ghante se "idle in transaction" hai. Kya problem ho sakti hai?
@options
- Koi problem nahi, idle hai toh kuch nahi kar rahi
- Uske locks pakde hain aur uska purana snapshot VACUUM ko dead tuples saaf karne se rok raha hai, toh tables bloat hoti hain
- Sirf ek connection waste hua
- Database restart ho jaayega
@answer 2
@explain Sabse purani open transaction decide karti hai ki kaunsi row versions abhi bhi "dikh sakti" hain. Use band karo, aur `idle_in_transaction_session_timeout` set karo.
:::

::: quiz
@q Spring mein `@Transactional` method ke andar payment gateway ko HTTP call (3 second) karna kyun bura hai?
@options
- HTTP calls transaction mein allowed nahi
- Transaction 3+ second khuli rehti hai: locks aur DB connection pakde rehte hain, pool khatam ho sakta hai, aur rollback se HTTP call undo nahi hoti
- Spring error deta hai
- Isolation level badal jaata hai
@answer 2
@explain Transaction mein sirf DB kaam. External calls pehle ya commit ke baad, aur DB + message ko atomic chahiye toh outbox pattern.
:::

::: quiz
@q Ek transaction mein `SAVEPOINT s1` ke baad ek UPDATE fail hua aur `ROLLBACK TO SAVEPOINT s1` kiya. Ab kya hoga?
@options
- Poori transaction rollback ho gayi
- Sirf savepoint ke baad ke changes undo hue; pehle ke changes abhi bhi transaction mein hain aur COMMIT kar sakte ho
- Transaction commit ho gayi
- Savepoint ke pehle ke changes undo hue
@answer 2
@explain Savepoint partial rollback deta hai. Spring ka `Propagation.NESTED` yahi use karta hai, jabki `REQUIRES_NEW` alag physical transaction kholta hai.
:::

::: card
@q Transaction kya hai? BEGIN, COMMIT, ROLLBACK?
@a Statements ka group jo ek unit ki tarah chale: ya sab, ya kuch nahi. `BEGIN` shuru, `COMMIT` sab permanent ek saath, `ROLLBACK` sab undo. Error / crash pe database rollback karta hai. Bina BEGIN ke autocommit mode mein har statement apni transaction hai.
:::

::: card
@q ACID ka har letter aur uska mechanism?
@a Atomicity: undo log (InnoDB) / aborted versions ignore (Postgres) + rollback. Consistency: constraints + application invariants. Isolation: locks aur MVCC, isolation level ke hisaab se. Durability: WAL / redo log jo commit pe fsync hota hai, crash ke baad redo. A, I, D database deta hai; C database aur app milke.
:::

::: card
@q Write-ahead logging kya hai aur kyun?
@a Data page badalne se pehle change ka log record append-only log mein likho; commit pe sirf log fsync karo. Sequential writes tez hain, data pages baad mein checkpoint pe. Crash ke baad log se committed changes redo, uncommitted undo/ignore. Yahi log replication (Postgres WAL streaming, MySQL binlog alag) ki bhi buniyaad hai. Group commit kai commits ko ek fsync mein karta hai.
:::

::: card
@q Dirty read, non-repeatable read aur phantom read?
@a Dirty: doosre ka uncommitted data padhna. Non-repeatable: same row do baar padhi, beech mein kisi ne commit kiya, value alag. Phantom: same condition ki query do baar, beech mein insert/delete commit hua, rows ka set alag. RC dirty rokta hai, RR non-repeatable, SERIALIZABLE sab.
:::

::: card
@q Lost update kya hai aur kaise rokte ho?
@a Do transactions same value padhti hain, app mein nayi value banati hain, aur likhti hain; doosri pehli ka kaam overwrite kar deti hai. JPA ka find → set → save isi ka shikaar hai. Fix: atomic `UPDATE ... SET x = x - 1 WHERE ...`, `SELECT ... FOR UPDATE`, ya optimistic locking with version column. Postgres RR ise error se pakadta hai, MySQL RR nahi.
:::

::: card
@q Write skew kya hai? Example?
@a Do transactions ek shared condition padhti hain (on-call doctors ≥ 2), phir alag alag rows update karti hain, aur dono ke commit ke baad condition toot jaati hai (0 on-call). Row conflict nahi, isliye snapshot isolation nahi pakadta. Fix: SERIALIZABLE (SSI), condition ki rows FOR UPDATE se lock, constraint, ya conflict ko ek row pe materialize karna.
:::

::: card
@q Chaar isolation levels aur woh kya rokte hain?
@a READ UNCOMMITTED: kuch nahi. READ COMMITTED: dirty reads. REPEATABLE READ: dirty + non-repeatable. SERIALIZABLE: sab, result kisi serial order jaisa. Real databases standard se alag hain: Postgres RR snapshot isolation hai aur phantoms bhi rokta hai; RU Postgres mein RC jaisa hai.
:::

::: card
@q Postgres aur MySQL ke default isolation aur unka behaviour?
@a Postgres: READ COMMITTED, har statement naya snapshot. MySQL InnoDB: REPEATABLE READ, plain SELECT transaction-level snapshot, par UPDATE/DELETE/FOR UPDATE latest committed row pe chalte hain next-key locks ke saath. Isliye MySQL RR mein read-modify-write lost update aur write skew dono possible hain.
:::

::: card
@q MVCC kya hai?
@a Multi-Version Concurrency Control: row ki kai versions rakho, har transaction ek snapshot dekhe (us waqt tak committed data). Writer nayi version banata hai, reader purani padhta hai, toh readers aur writers ek doosre ko block nahi karte. Writers same row pe abhi bhi ek doosre ka wait karte hain. Purani versions ki cleanup chahiye.
:::

::: card
@q Postgres aur InnoDB MVCC kaise implement karte hain?
@a Postgres: har tuple mein xmin/xmax; UPDATE nayi tuple heap mein likhta hai, purani dead tuple VACUUM saaf karta hai; bloat ka risk. InnoDB: row in place update, purani version undo log mein, row ka roll pointer chain banata hai; read view se visibility; purge thread cleanup. Lambi transactions dono mein cleanup rokti hain.
:::

::: card
@q READ COMMITTED aur REPEATABLE READ mein snapshot kab liya jaata hai?
@a READ COMMITTED: har statement ke shuru mein naya snapshot, isliye beech ke commits agli query mein dikhte hain. REPEATABLE READ: transaction ke pehle statement pe ek snapshot, poori transaction wahi dekhti hai. Reports aur exports (pg_dump, mysqldump --single-transaction) isi liye snapshot level use karte hain.
:::

::: card
@q Postgres SERIALIZABLE (SSI) kaise kaam karta hai?
@a Snapshot isolation ke upar rw-dependencies track karta hai (SIREAD predicate locks jo block nahi karte). Agar dependencies ka aisa cycle-prone pattern bane jo kisi serial order se match na ho, toh ek transaction ko 40001 se abort karta hai. Blocking kam, par app ko poori transaction retry karni padti hai; false positives bhi possible.
:::

::: card
@q SERIALIZABLE use karte waqt app mein kya dhyan rakhoge?
@a SQLSTATE 40001 (aur deadlock 40P01) pe poori transaction retry, limited attempts aur backoff ke saath. Transactions chhoti rakho taaki retry sasta ho. Side effects (email, Kafka, HTTP) commit ke baad. Spring mein retry ko @Transactional ke bahar lagao taaki har attempt nayi transaction ho.
:::

::: card
@q Savepoint kya hai?
@a Transaction ke andar ek marker jahan tak partial rollback ho sake: `SAVEPOINT s`, `ROLLBACK TO SAVEPOINT s`, `RELEASE SAVEPOINT s`. Postgres mein error ke baad transaction aborted ho jaati hai, savepoint se bacha sakte ho. Spring NESTED propagation savepoints use karta hai; REQUIRES_NEW alag transaction kholta hai. Bahut saare savepoints performance bigaadte hain.
:::

::: card
@q Autocommit kya hai aur kab off karte ho?
@a Default mein har statement apni transaction mein turant commit hota hai (JDBC, psql, mysql client, HikariCP). Multi-statement atomic kaam ke liye off karo (`setAutoCommit(false)` ya Spring @Transactional), aur bulk imports mein batches mein commit karo taaki har row pe fsync na ho.
:::

::: card
@q Lambi transactions ke nuksaan?
@a Row locks der tak pakde rehte hain (waits, timeouts, deadlocks). Postgres mein purana snapshot VACUUM rokta hai (bloat), InnoDB mein undo history badhti hai. Connection pool khatam hota hai. Replication lag. Retry mehenga. Fix: transaction mein sirf DB kaam, external calls bahar, timeouts (`idle_in_transaction_session_timeout`), chhote batches.
:::

::: card
@q Durability ko relax karne ke knobs kya hain aur kab use karoge?
@a Postgres `synchronous_commit = off`, MySQL `innodb_flush_log_at_trx_commit = 2` (ya 0): commit pe fsync ka wait nahi, tez writes, par crash pe aakhri kuch commits kho sakte ho (data corrupt nahi hota). Analytics events, logs jaisi cheezon pe theek; payments, orders, ledger pe kabhi nahi.
:::

::: card
@q Ek hi seat do log book na kar paayein: database level pe options?
@a (1) `UNIQUE(show_id, seat_no)` on bookings: doosra insert fail. (2) Conditional atomic UPDATE: `... SET status='BOOKED' WHERE seat_id=? AND status='AVAILABLE'`, affected rows 0 = already booked. (3) `SELECT ... FOR UPDATE` se seat row lock karke multi-step flow. (4) SERIALIZABLE + retry. Pehle constraint ya atomic UPDATE, kyunki simple aur race-proof.
:::
