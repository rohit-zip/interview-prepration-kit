# Locking & HikariCP

Do users ne ek hi second mein last bachi seat book ki, aur dono ko confirmation mil gaya. Wallet mein ₹1000 the, do parallel ₹800 ke debits dono pass ho gaye. Inventory count -3 ho gaya. Ye sab ek hi bug ke roop hain: **lost update / check-then-act race**, aur `@Transactional` akela inhe nahi rokta ([spring-09](#/topic/spring-09) mein dekha, READ COMMITTED pe lost update hota hai). Is chapter ke pehle hisse mein locking: **optimistic** (`@Version`, conflict pe retry), **pessimistic** (`SELECT ... FOR UPDATE`, lock timeouts, `SKIP LOCKED` job queues), dono mein se kaise chunein, aur distributed locks (Redis, ShedLock) ke saath fencing ka caveat. Doosre hisse mein **HikariCP**: pooling kyun, har important setting ka matlab, pool sizing (aur bada pool behtar kyun nahi), connection starvation ke symptoms, metrics, aur virtual threads ke saath chhote pool ka jaal.

DB level ki theory (lock types, deadlocks, MVCC) [sql-15](#/topic/sql-15) aur [sql-14](#/topic/sql-14) mein hai. Yahan focus Spring/JPA ka hai.

## Problem: read-modify-write race

```java nocheck
@Transactional
public void withdraw(long accountId, long amount) {
    Account acc = accounts.findById(accountId).orElseThrow();   // T1 and T2 both read balance = 1000
    if (acc.getBalance() < amount) throw new InsufficientFundsException();
    acc.setBalance(acc.getBalance() - amount);                  // both compute 200
}                                                               // both commit: one withdrawal is lost
```

| Time | T1 | T2 | DB balance |
|---|---|---|---|
| t1 | read 1000 | | 1000 |
| t2 | | read 1000 | 1000 |
| t3 | check ok, set 200 | | 1000 |
| t4 | | check ok, set 200 | 1000 |
| t5 | commit (UPDATE balance = 200) | | 200 |
| t6 | | commit (UPDATE balance = 200) | 200 |

₹1600 nikal gaye, balance 200. READ COMMITTED (PostgreSQL default) pe ye bilkul allowed hai: koi dirty read nahi hua, sab committed data tha. Teen raaste hain:

1. **Atomic conditional UPDATE**: check aur write ek hi statement mein.
2. **Optimistic locking**: likhte waqt check karo ki beech mein kisi ne badla toh nahi; badla toh fail + retry.
3. **Pessimistic locking**: padhte waqt hi row lock kar lo, doosra wait kare.

### Pehle sabse simple: atomic UPDATE

Agar logic ek SQL statement mein aa sakta hai, toh lock ki zaroorat hi nahi; DB khud row-level atomicity deta hai:

```java nocheck
public interface AccountRepository extends JpaRepository<Account, Long> {
    @Modifying
    @Query("update Account a set a.balance = a.balance - :amt where a.id = :id and a.balance >= :amt")
    int debit(@Param("id") long id, @Param("amt") long amount);     // 0 rows = insufficient funds (or no account)
}
```

Counters, inventory decrement (`stock = stock - 1 where stock > 0`), seat counts, likes: sab ke liye ye fastest aur safest hai. Limitation: complex business logic (kai entities, rules, Java mein calculation) ek statement mein nahi aata, aur bulk JPQL persistence context bypass karta hai ([spring-08](#/topic/spring-08)). Tab locking chahiye.

## Optimistic locking: `@Version`

Idea: "conflicts rare hain, toh lock mat lo. Likhte waqt verify karo ki jo version padha tha woh abhi bhi wahi hai."

```java nocheck
@Entity
public class Account {
    @Id private Long id;
    private long balance;

    @Version                      // int/Integer/long/Long/short (or a timestamp type); managed by Hibernate
    private Long version;
}
```

Ab Hibernate har update aise likhta hai:

```sql
update account set balance = 200, version = 8 where id = 1 and version = 7;
```

Agar beech mein kisi aur ne commit karke version 8 kar diya, toh `where version = 7` **0 rows** update karega. Hibernate 0 rows dekh ke exception phenkta hai: JPA ka `OptimisticLockException` (Hibernate ka `StaleObjectStateException`), jise Spring **`ObjectOptimisticLockingFailureException`** (ek `OptimisticLockingFailureException`) mein translate karta hai. Transaction rollback.

Kuch details:

- Version field ko khud set/increment mat karo; Hibernate karta hai. DTO se aaye version ko entity pe copy karna (neeche, HTTP flow) ek exception hai.
- Version tab bhi badhta hai jab entity ka koi bhi column badle. Child collection badalne pe parent ka version by default nahi badhta (owning side pe depend karta hai); aggregate root ka version force karna ho toh `LockModeType.OPTIMISTIC_FORCE_INCREMENT`.
- Bulk `@Modifying` queries version check nahi karti; khud `version = version + 1` likho.
- Koi DB lock hold nahi hota (UPDATE ke chhote moment ke alawa), toh reads/throughput pe koi asar nahi. Conflict ki keemat sirf losing transaction deta hai: retry.

### Retry: poora transaction, naye data ke saath

Conflict ke baad same entity object ke saath retry bekaar hai (stale version). Retry ka matlab: **naya transaction, fresh read, logic dobara, write.** Isliye retry `@Transactional` proxy ke **bahar** hona chahiye:

```java nocheck
@Service
class WalletService {
    private final WalletTxService tx;       // separate bean: each call is a NEW transaction through its proxy
    WalletService(WalletTxService tx) { this.tx = tx; }

    public void deposit(long accountId, long amount) {
        for (int attempt = 1; ; attempt++) {
            try {
                tx.deposit(accountId, amount);
                return;
            } catch (OptimisticLockingFailureException e) {
                if (attempt == 3) throw e;                                  // -> 409 Conflict in the advice
                sleepQuietly(ThreadLocalRandom.current().nextLong(10, 50));  // small jittered backoff
            }
        }
    }
}

@Service
class WalletTxService {
    private final AccountRepository accounts;
    WalletTxService(AccountRepository accounts) { this.accounts = accounts; }

    @Transactional
    public void deposit(long accountId, long amount) {
        Account acc = accounts.findById(accountId).orElseThrow();
        acc.setBalance(acc.getBalance() + amount);                         // version checked at flush/commit
    }
}
```

Spring Framework 7 mein core resilience annotations aa gaye hain (`@Retryable`, `@EnableResilientMethods` se on), toh ye loop annotation ban sakta hai; Spring Retry library purane projects mein yahi kaam karti hai. Dono cases mein rule same hai: **retry advice transaction advice ke bahar** ho (alag bean, ya advice order aisa ki retry pehle wrap kare), warna retry ek hi (rollback-only) transaction ke andar ghoomega. Framework 7 mein `maxRetries` pehli call ke baad ki retries ginta hai (Resilience4j ka `maxAttempts` pehli call samet ginta hai):

```java nocheck
@Service
class WalletService {
    private final WalletTxService tx;
    WalletService(WalletTxService tx) { this.tx = tx; }

    @Retryable(includes = OptimisticLockingFailureException.class, maxRetries = 2, delay = 20, jitter = 10) // 1 call + 2 retries
    public void deposit(long accountId, long amount) {
        tx.deposit(accountId, amount);          // @Transactional on the other bean: one new tx per attempt
    }
}
```

Retries **bounded** rakho (3-5) aur jitter ke saath. Bahut hot row pe (ek flash-sale item pe 1,000 concurrent writes) optimistic locking **livelock** jaisa ban jaata hai: zyada tar attempts fail, CPU aur DB round trips barbaad. Wahan atomic UPDATE, pessimistic lock, ya design change (queue mein serialize karna, counter shard karna) chahiye.

### HTTP ke paar optimistic locking: lambi "conversations"

User A ne product edit form khola (version 7), chai peene gaya. User B ne price badal di (version 8). User A ne purane form se save dabaya. Agar server `findById` karke A ke fields copy kar de, toh version 8 pe likhega aur **B ka change chupchaap overwrite** ho jaayega: lost update, bas minutes ke gap pe.

Fix: version client tak bhejo aur wapas lo:

- Response mein `version` field (ya `ETag: "7"` header).
- Update request mein woh version (ya `If-Match: "7"`).
- Server compare kare: entity ka current version ≠ client ka version → **409 Conflict** (ya `If-Match` ke saath **412 Precondition Failed**). Client user ko "kisi ne ye record badla hai, refresh karo" dikhaye.

```java nocheck
@Transactional
public ProductDto update(long id, UpdateProductRequest req) {
    Product p = products.findById(id).orElseThrow();
    if (!p.getVersion().equals(req.version()))
        throw new ConcurrentModificationConflict(id, req.version(), p.getVersion());   // advice -> 409
    p.setPrice(req.price());
    return ProductDto.from(p);          // the commit still checks version at the DB level for races in between
}
```

## Simulation: version field + concurrent updaters

Neeche `@Version` ka mechanism plain Java mein hai. `update()` exactly `UPDATE ... WHERE id = ? AND version = ?` ki tarah behave karta hai: version match nahi hua toh 0 rows, aur `save()` exception phenkta hai. Teen parts: (1) do transactions same version padhti hain, ek jeetti hai, doosri fail hoke fresh data pe retry karti hai; (2) 8 threads × 250 deposits, har ek retry loop ke saath: final balance exactly sahi aata hai, chahe beech mein kitne bhi conflicts hue (conflict count har run pe alag hota hai, isliye print nahi kiya); (3) ek "hot row" jahan har attempt se pehle koi aur commit kar deta hai, aur bounded retry 3 attempts ke baad haar maan leta hai.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

record Account(long id, long balance, long version) {}

class OptimisticLockException extends RuntimeException {
    OptimisticLockException(String m) { super(m); }
}

// The "database row". update() mimics:
//   UPDATE account SET balance = ?, version = version + 1 WHERE id = ? AND version = ?
class AccountTable {
    private Account row = new Account(1, 1000, 0);
    Runnable beforeUpdate = () -> {};                     // test hook: lets a "competitor" sneak in

    synchronized Account read() { return row; }

    synchronized int update(long newBalance, long expectedVersion) {
        if (row.version() != expectedVersion) return 0;   // someone committed in between: 0 rows updated
        row = new Account(row.id(), newBalance, row.version() + 1);
        return 1;
    }

    void save(Account seen, long newBalance) {            // what Hibernate does at flush for a @Version entity
        beforeUpdate.run();
        if (update(newBalance, seen.version()) == 0)
            throw new OptimisticLockException("Row was updated by another transaction (expected version " + seen.version() + ")");
    }
}

public class Main {
    // read -> compute -> conditional write, retried a bounded number of times
    static long addWithRetry(AccountTable t, long delta, int maxAttempts, AtomicInteger conflicts) {
        for (int attempt = 1; ; attempt++) {
            Account seen = t.read();                       // a fresh transaction re-reads the row
            try {
                t.save(seen, seen.balance() + delta);
                return attempt;
            } catch (OptimisticLockException e) {
                conflicts.incrementAndGet();
                if (attempt == maxAttempts) throw e;      // give up: caller maps this to 409
            }
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("1) two transactions read the same version");
        AccountTable t = new AccountTable();
        Account a = t.read(), b = t.read();
        System.out.println("  A and B read " + a);
        t.save(a, a.balance() - 200);
        System.out.println("  A commits -> " + t.read());
        try {
            t.save(b, b.balance() + 500);                  // B still holds version 0
        } catch (OptimisticLockException e) {
            System.out.println("  B fails: " + e.getMessage());
        }
        Account fresh = t.read();
        t.save(fresh, fresh.balance() + 500);
        System.out.println("  B retries on fresh data -> " + t.read());

        System.out.println("2) 8 threads x 250 deposits of 1, with retry");
        AccountTable shared = new AccountTable();
        AtomicInteger conflicts = new AtomicInteger();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < 8; i++)
                pool.submit(() -> { for (int k = 0; k < 250; k++) addWithRetry(shared, 1, 1_000, conflicts); });
        }                                                  // close() waits for all tasks
        Account end = shared.read();
        System.out.println("  final balance = " + end.balance() + " (expected " + (1000 + 8 * 250) + ")");
        System.out.println("  final version = " + end.version() + ", lost updates = " + (1000 + 2000 - end.balance()));

        System.out.println("3) hot row: a competitor wins every time, max 3 attempts");
        AccountTable hot = new AccountTable();
        hot.beforeUpdate = () -> { Account r = hot.read(); hot.update(r.balance() + 1, r.version()); };
        AtomicInteger hotConflicts = new AtomicInteger();
        try {
            addWithRetry(hot, 100, 3, hotConflicts);
        } catch (OptimisticLockException e) {
            System.out.println("  gave up after " + hotConflicts.get() + " conflicts -> HTTP 409, row now " + hot.read());
        }
    }
}
```

```output
1) two transactions read the same version
  A and B read Account[id=1, balance=1000, version=0]
  A commits -> Account[id=1, balance=800, version=1]
  B fails: Row was updated by another transaction (expected version 0)
  B retries on fresh data -> Account[id=1, balance=1300, version=2]
2) 8 threads x 250 deposits of 1, with retry
  final balance = 3000 (expected 3000)
  final version = 2000, lost updates = 0
3) hot row: a competitor wins every time, max 3 attempts
  gave up after 3 conflicts -> HTTP 409, row now Account[id=1, balance=1003, version=3]
```

Part 2 mein koi lock nahi tha (sirf `update()` ka chhota atomic compare-and-set, jo DB ka single-row UPDATE karta hai), phir bhi **lost updates = 0** aur version exactly 2000 (har successful write ne ek baar badhaya). Ye wahi CAS idea hai jo [mt-05](#/topic/mt-05) mein `AtomicInteger` ke saath dekha tha, bas DB row pe. Part 3 batata hai ki retry ki limit kyun zaroori hai: bina limit ke hot row pe thread hamesha ghoomta rehta.

## Pessimistic locking: `SELECT ... FOR UPDATE`

Idea: "conflict expected hai, toh padhte waqt hi row lock kar lo." Doosri transaction jo same row lock karna chahe, **wait** karegi jab tak pehli commit/rollback na kare.

```java nocheck
public interface SeatRepository extends JpaRepository<Seat, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)                       // -> select ... for update
    @Query("select s from Seat s where s.id = :id")
    Optional<Seat> findByIdForUpdate(@Param("id") long id);
}

@Service
class BookingService {
    private final SeatRepository seats;
    BookingService(SeatRepository seats) { this.seats = seats; }

    @Transactional                                              // the lock lives until commit/rollback
    public Booking book(long seatId, long userId) {
        Seat seat = seats.findByIdForUpdate(seatId).orElseThrow();   // T2 blocks here while T1 holds the lock
        if (seat.isBooked()) throw new SeatTakenException(seatId);   // T2 sees T1's committed result
        seat.bookFor(userId);
        return Booking.of(seat, userId);
    }
}
```

| `LockModeType` | SQL (PostgreSQL jaisa) | Matlab |
|---|---|---|
| `PESSIMISTIC_WRITE` | `select ... for update` | Exclusive row lock: doosre `FOR UPDATE`/writes wait karenge (plain MVCC reads nahi rukte) |
| `PESSIMISTIC_READ` | `select ... for share` | Shared lock: dusre bhi share le sakte hain, par koi update nahi kar sakta |
| `PESSIMISTIC_FORCE_INCREMENT` | `for update` + version bump | Lock + optimistic version bhi badhao |
| `OPTIMISTIC` / `OPTIMISTIC_FORCE_INCREMENT` | (no DB lock) | Commit pe version verify / force increment |

Zaroori rules:

- **Active transaction chahiye.** Bina transaction ke lock query `TransactionRequiredException` deti hai (aur agar auto-commit mein chal bhi jaaye toh lock statement ke saath hi chhoot jaata, bekaar). Lock commit/rollback pe release hota hai, isliye transaction **chhoti** rakho: lock ke andar remote calls bilkul nahi.
- **Normal reads nahi rukte**: PostgreSQL/MySQL InnoDB mein plain `SELECT` MVCC snapshot padhta hai, `FOR UPDATE` lock ka wait nahi karta. Isliye **saare writers ko same locking path** se jaana hoga; ek code path ne bina lock ke padh ke likh diya toh race wapas.
- **Deadlocks**: T1 ne seat 5 lock ki, phir seat 6 maangi; T2 ne 6 lock ki, phir 5 maangi. DB ek ko victim chun ke abort karta hai (Spring mein `CannotAcquireLockException` / `PessimisticLockingFailureException` jaisa). Fix: **hamesha same order** mein lock lo (ids sort karke), aur deadlock pe poore transaction ka retry. Detail [sql-15](#/topic/sql-15).

### Lock timeouts

Default mein `FOR UPDATE` lock milne tak **wait** karta hai, potentially bahut der. Request thread aur uska DB connection dono atke. Timeout lagao:

```java nocheck
@Lock(LockModeType.PESSIMISTIC_WRITE)
@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "0"))      // 0 -> NOWAIT: fail fast
@Query("select s from Seat s where s.id = :id")
Optional<Seat> tryLock(@Param("id") long id);
```

- `0` ka matlab **`NOWAIT`**: lock nahi mila toh turant error (`LockTimeoutException`/`PessimisticLockException`, Spring mein lock-failure exceptions). UI ko "seat abhi koi aur book kar raha hai" dikhao.
- Positive milliseconds ka support DB pe depend karta hai: kuch DBs `FOR UPDATE WAIT n` syntax dete hain, PostgreSQL nahi deta. PostgreSQL pe reliable tareeka transaction ke andar `SET LOCAL lock_timeout = '3s'` ya DB/role level pe `lock_timeout` setting hai. Apne Hibernate version + DB ke saath test karo ki hint sach mein SQL mein aa raha hai.
- Global safety net: DB ka `lock_timeout` aur `statement_timeout` (PostgreSQL) ya `innodb_lock_wait_timeout` (MySQL, default ~50 s).

### `SKIP LOCKED`: DB-backed job queue

Ek table `jobs` (ya outbox), aur 5 worker instances jo pending rows uthate hain. `FOR UPDATE` se sab workers same pehli row pe wait karenge (serial). **`FOR UPDATE SKIP LOCKED`** locked rows ko chhod ke aage badhta hai, toh har worker ko alag rows milti hain, bina wait ke:

```java nocheck
public interface JobRepository extends JpaRepository<Job, Long> {
    @Query(value = """
            select * from jobs
            where status = 'PENDING'
            order by id
            limit :batch
            for update skip locked
            """, nativeQuery = true)
    List<Job> claimBatch(@Param("batch") int batch);
}

@Service
class JobWorker {
    private final JobRepository jobs;
    JobWorker(JobRepository jobs) { this.jobs = jobs; }

    @Transactional
    public int claimAndMark() {
        List<Job> batch = jobs.claimBatch(20);                 // rows locked by other workers are skipped
        batch.forEach(j -> j.setStatus(JobStatus.IN_PROGRESS)); // committed with the claim; lock released
        return batch.size();
    }
}
```

PostgreSQL (9.5+), MySQL (8.0+) aur Oracle `SKIP LOCKED` support karte hain. Pattern: chhote transaction mein claim (status `IN_PROGRESS` + `claimed_at`), commit, phir bahar processing, phir doosre chhote transaction mein `DONE`. Worker crash ho jaaye toh `IN_PROGRESS` + purana `claimed_at` wali rows ko ek sweeper wapas `PENDING` kare. Outbox relay ([hld-19](#/topic/hld-19), [spring-09](#/topic/spring-09)) ka yahi standard implementation hai. Hibernate mein lock timeout hint ki ek special value bhi SKIP LOCKED map karti hai, par native query zyada explicit aur portable-to-read hai.

## Optimistic vs pessimistic: kaise chunein

| | Optimistic (`@Version`) | Pessimistic (`FOR UPDATE`) | Atomic UPDATE |
|---|---|---|---|
| Conflict frequency | Kam (zyada tar writes alag rows pe) | Zyada (hot rows) | Koi bhi |
| Lock hold | Koi nahi | Commit tak row lock | Statement ke dauraan |
| Conflict pe | Exception → retry (ya 409) | Wait (ya NOWAIT error) | 0 rows → business error |
| Throughput (low contention) | Best | Locking overhead, waits | Best |
| Throughput (high contention) | Retries barbaad, livelock risk | Serialized par predictable | Best |
| HTTP ke paar (user edit forms) | ✓ (version client ke saath) | ✗ (lock request ke bahar nahi rakh sakte) | ✗ |
| Deadlock risk | Nahi | Haan (lock ordering chahiye) | Kam |
| Typical use | Profile/product edits, admin panels, most entities | Seat booking, wallet debit, inventory reserve at peak | Counters, stock decrement, balances |

Practical defaults:

1. Ek statement mein ho sake → **atomic UPDATE**.
2. Baaki saari entities pe `@Version` by default rakho: **optimistic** sasta safety net hai.
3. Jahan conflicts common aur retries mehnge hain (flash sale, popular seat, shared wallet) → **pessimistic** lock, chhoti transaction, lock timeout, consistent lock order.
4. Bahut extreme hot-spots (ek counter pe hazaaron writes/s) → locking se aage: queue mein serialize, counter sharding, Redis atomic ops, ya reservation tokens.

::: interview
"BookMyShow mein do log same seat book karein toh?" Accha jawab layered hota hai: DB mein `(show_id, seat_id)` pe unique constraint (final guard), booking transaction mein `SELECT ... FOR UPDATE` ya `UPDATE seats SET status = 'HELD', held_by = ?, hold_until = ? WHERE id = ? AND status = 'AVAILABLE'` (atomic, 0 rows = taken), hold expiry ke saath, aur payment ke baad confirm. Kaunsa lock aur kyun, conflicts pe UX kya, aur hold expire kaise hota hai: teeno batao. Design detail [hld-d10](#/topic/hld-d10) mein.
:::

## Distributed locks (briefly) aur fencing

DB row locks ek DB ke andar ke data ke liye hain. Kabhi lock ka scope **kai instances ke beech ek kaam** hota hai: "ye scheduled report 5 pods mein se sirf ek chalaye", "ye external API ek time pe ek hi caller hit kare".

**ShedLock** (`@Scheduled` jobs ke liye common library): ek shared store (DB table, Redis, Mongo...) mein lock row; jo pod pehle lock le, wahi job chalata hai.

```java nocheck
@Scheduled(cron = "0 0 2 * * *")
@SchedulerLock(name = "nightlyReport", lockAtMostFor = "30m", lockAtLeastFor = "1m")
public void nightlyReport() { /* runs on one instance only */ }
```

`lockAtMostFor` safety TTL hai (pod mar gaya toh lock khud chhoote), `lockAtLeastFor` clock skew ke chalte doosre pods ko turant dobara chalane se rokta hai.

**Redis lock** (Redisson, ya khud): `SET lock:report <random-token> NX PX 30000`, aur release pe Lua script se "token match ho tabhi delete".

**Fencing ka caveat** (Martin Kleppmann ka mashhoor argument): TTL-based locks **mutual exclusion guarantee nahi karte.** Process A ne lock liya, phir lambi GC pause / network partition mein atak gaya, TTL expire hua, process B ne lock le liya. A jaagta hai, use lagta hai lock abhi bhi uska hai, aur dono likhte hain. Fix: **fencing token**: lock service har grant pe ek monotonically badhta number de, aur jis resource pe likh rahe ho woh purane token wale writes reject kare (jaise DB mein `UPDATE ... WHERE fence_token < :token`). Redis ke basic locks aur Redlock fencing token nahi dete.

Practical takeaway:

- Lock sirf **efficiency** ke liye hai (duplicate kaam bachana, jaise report do baar ban gayi toh bas thoda waste)? Redis/ShedLock theek hai.
- Lock **correctness** ke liye hai (double payment, double booking)? Final guard hamesha **DB mein** rakho: unique constraints, conditional updates, `@Version`, idempotency keys ([hld-17](#/topic/hld-17)). Distributed lock ko sirf ek extra layer maano.

## HikariCP: connection pooling kyun

Ek naya DB connection banana sasta nahi hai:

1. TCP handshake (aur cloud mein aksar cross-AZ hop).
2. TLS handshake (production mein hona chahiye).
3. DB authentication (SCRAM jaise protocols, kai round trips).
4. DB server side setup: **PostgreSQL har connection ke liye ek alag OS process fork karta hai** (har ek kuch MB memory), MySQL ek thread.

Sab milake kuch milliseconds se lekar tens of milliseconds (approx, network aur TLS pe depend), jabki ek simple indexed query ~1 ms ki hai. Har request pe naya connection = latency ka bada hissa sirf setup mein, aur DB pe connection churn. Plus DB ki **`max_connections` limit** hoti hai (PostgreSQL default 100).

Pool ka idea: kuch connections pehle se khol ke rakho, request ko ek **udhaar** do, kaam ke baad wapas lo. `connection.close()` pool mein asal mein connection band nahi karta, wapas pool mein rakhta hai. **HikariCP** Boot ka default pool hai (classpath pe ho toh Boot use chunta hai): chhota, fast, aur sensible defaults.

```properties
spring.datasource.url=jdbc:postgresql://db:5432/orders
spring.datasource.username=orders_app
spring.datasource.hikari.pool-name=orders-pool
spring.datasource.hikari.maximum-pool-size=10
spring.datasource.hikari.minimum-idle=10
spring.datasource.hikari.connection-timeout=3000
spring.datasource.hikari.max-lifetime=1740000
spring.datasource.hikari.leak-detection-threshold=20000
```

## Key settings

| Setting (`spring.datasource.hikari.*`) | Default | Matlab | Practical advice |
|---|---|---|---|
| `maximum-pool-size` | 10 | Pool kitne connections tak badh sakta hai (idle + in-use) | Sizing neeche; bada hamesha behtar nahi |
| `minimum-idle` | = `maximum-pool-size` | Kam se kam kitne idle connections ready rahein | Hikari **fixed-size pool** recommend karta hai (default hi rehne do): spikes pe naye connections ka wait nahi |
| `connection-timeout` | 30000 ms | `getConnection()` connection ke liye kitna wait kare, phir `SQLTransientConnectionException` | 30 s user-facing API ke liye bahut lamba hai; 1-5 s karo taaki fail fast ho aur threads jam na hon |
| `idle-timeout` | 600000 ms (10 min) | Extra idle connections kab band hon | Sirf tab lagta hai jab `minimum-idle < maximum-pool-size` |
| `max-lifetime` | 1800000 ms (30 min) | Connection ki maximum umar; idle hone pe retire karke naya | DB/proxy/firewall ke idle-kill timeouts se **kuch seconds/minute kam** rakho, warna mare hue connections milenge |
| `keepalive-time` | Recent versions mein ~2 min | Idle connections ko periodically ping karta hai | Firewalls/NAT idle TCP connections na kaatein, isliye on rakho |
| `leak-detection-threshold` | 0 (off) | Connection itni der se zyada udhaar rahe toh stack trace ke saath WARN log | Staging/prod mein on karo (jaise 20-60 s), longest legit transaction se zyada |
| `validation-timeout` | 5000 ms | Connection alive check ka timeout | Default theek |

Kuch aur cheezein: `auto-commit` (default `true`; Spring transactions khud `false` karti hain), `transaction-isolation`, aur `data-source-properties.*` driver-specific settings ke liye (jaise PostgreSQL ka `reWriteBatchedInserts=true`, MySQL ka `cachePrepStmts`).

::: warn
`max-lifetime` ko infra se lamba rakha (jaise AWS NLB ka idle timeout ~350 s, ya DB proxy/firewall jo idle connections kaat de) toh pool aise connections dega jo doosri side pe pehle hi mar chuke hain: random `Connection reset` / `This connection has been closed` errors, sirf kabhi-kabhi. Pool ke lifetimes aur keepalive ko network path ke sabse chhote idle timeout ke hisaab se set karo.
:::

## Simulation: pool exhaustion, leak detection, maxLifetime

Neeche ek toy pool hai jisme HikariCP ke chaar main knobs hain (`maximumPoolSize`, `connectionTimeout`, `maxLifetime`, `leakDetectionThreshold`). Time ek manual clock se aata hai, toh output deterministic hai. Real pool mein teesri request 30 s tak **park** hoti; yahan seedha timeout message dikhaya hai.

```java run
import java.util.*;

// A toy connection pool with HikariCP's main knobs. Time comes from a manual clock, so the run is deterministic.
class Clock {
    long nowMs = 0;
    void advance(long ms) { nowMs += ms; }
}

class PooledConnection {
    final int id;
    final long createdAt;
    long borrowedAt;
    String borrower;
    PooledConnection(int id, long createdAt) { this.id = id; this.createdAt = createdAt; }
}

class ToyPool {
    final int maximumPoolSize;
    final long connectionTimeoutMs, maxLifetimeMs, leakDetectionThresholdMs;
    private final Clock clock;
    private final Deque<PooledConnection> idle = new ArrayDeque<>();
    private final List<PooledConnection> active = new ArrayList<>();
    private int created = 0;

    ToyPool(Clock clock, int max, long connTimeout, long maxLifetime, long leakThreshold) {
        this.clock = clock;
        this.maximumPoolSize = max;
        this.connectionTimeoutMs = connTimeout;
        this.maxLifetimeMs = maxLifetime;
        this.leakDetectionThresholdMs = leakThreshold;
    }

    PooledConnection getConnection(String borrower) {
        while (!idle.isEmpty()) {
            PooledConnection c = idle.pop();
            if (clock.nowMs - c.createdAt >= maxLifetimeMs) {          // too old: close it, never hand it out
                System.out.println("  retire conn#" + c.id + " (maxLifetime reached)");
                continue;
            }
            return borrow(c, borrower);
        }
        if (active.size() < maximumPoolSize) {
            PooledConnection c = new PooledConnection(++created, clock.nowMs);
            System.out.println("  open conn#" + c.id);
            return borrow(c, borrower);
        }
        // the real pool parks the thread up to connectionTimeout waiting for a return
        throw new IllegalStateException("Connection is not available, request timed out after "
                + connectionTimeoutMs + "ms (total=" + active.size() + ", active=" + active.size() + ", idle=0)");
    }

    void close(PooledConnection c) {                                // returning to the pool, not a real close
        active.remove(c);
        idle.push(c);
    }

    void housekeeping() {                                           // leak detection
        for (PooledConnection c : active)
            if (clock.nowMs - c.borrowedAt >= leakDetectionThresholdMs)
                System.out.println("  WARN possible leak: conn#" + c.id + " held by " + c.borrower + " for "
                        + (clock.nowMs - c.borrowedAt) + "ms");
    }

    String stats() { return "active=" + active.size() + ", idle=" + idle.size(); }

    private PooledConnection borrow(PooledConnection c, String borrower) {
        c.borrowedAt = clock.nowMs;
        c.borrower = borrower;
        active.add(c);
        return c;
    }
}

public class Main {
    public static void main(String[] args) {
        Clock clock = new Clock();
        ToyPool pool = new ToyPool(clock, 2, 30_000, 1_800_000, 2_000);

        System.out.println("1) two requests borrow, a third one starves");
        PooledConnection a = pool.getConnection("GET /orders");
        PooledConnection b = pool.getConnection("POST /checkout (calls payment API inside tx)");
        System.out.println("  " + pool.stats());
        try {
            pool.getConnection("GET /health/db");
        } catch (IllegalStateException e) {
            System.out.println("  " + e.getMessage());
        }

        System.out.println("2) 5 seconds later, housekeeping");
        clock.advance(5_000);
        pool.close(a);
        pool.housekeeping();
        System.out.println("  " + pool.stats());

        System.out.println("3) reuse vs maxLifetime");
        PooledConnection c = pool.getConnection("GET /orders");
        System.out.println("  got conn#" + c.id + " again, no new TCP/TLS/auth handshake");
        pool.close(c);
        pool.close(b);
        clock.advance(1_800_000);                                     // 30 minutes later
        PooledConnection d = pool.getConnection("GET /orders");
        System.out.println("  got conn#" + d.id + ", " + pool.stats());
    }
}
```

```output
1) two requests borrow, a third one starves
  open conn#1
  open conn#2
  active=2, idle=0
  Connection is not available, request timed out after 30000ms (total=2, active=2, idle=0)
2) 5 seconds later, housekeeping
  WARN possible leak: conn#2 held by POST /checkout (calls payment API inside tx) for 5000ms
  active=1, idle=1
3) reuse vs maxLifetime
  got conn#1 again, no new TCP/TLS/auth handshake
  retire conn#2 (maxLifetime reached)
  retire conn#1 (maxLifetime reached)
  open conn#3
  got conn#3, active=1, idle=0
```

Teen sabak: (1) pool size 2 hai toh teesri request **health check** jaisi sasti cheez ho tab bhi fail hoti hai; pool sab requests ke beech shared bottleneck hai. (2) Leak detector ne bataya ki kaunsa code path connection pakde baitha hai: yahan checkout jo transaction ke andar payment API call karta hai ([spring-09](#/topic/spring-09) ka pitfall). Real Hikari WARN ke saath **woh stack trace** deta hai jahan connection liya gaya tha. (3) Connection reuse hi pool ka fayda hai, aur `maxLifetime` purane connections ko chupchaap naye se badalta hai.

## Pool sizing: bada pool behtar kyun nahi

Intuition kehta hai "200 Tomcat threads hain, toh pool bhi 200 karo". Galat. Ek DB server ke paas limited CPU cores aur disk/IO hai. Agar DB ke paas 8 cores hain, toh ek waqt pe asal mein ~8 queries hi CPU pe chal sakti hain. 200 connections ek saath queries bhejein toh:

- DB CPU context switching mein time barbaad karta hai.
- Same rows/indexes pe lock contention aur latch contention badhta hai.
- Har connection memory leta hai (PostgreSQL mein process per connection), jo cache (shared buffers/OS page cache) se aata hai.
- Har query slow hoti hai, toh connections aur der tak busy, toh aur connections chahiye: ulti spiral.

HikariCP ki wiki (aur PostgreSQL community) ka starting formula:

```text
connections = (core_count * 2) + effective_spindle_count
```

`core_count` = **DB server** ke cores (app ke nahi), aur spindles = disks jo parallel IO kar sakti hain (SSD/cloud storage pe ise chhota maano). 8-core DB → roughly 16-20 connections **poore DB ke liye**, sab app instances milake. Ye ek starting point hai, final number load test se aata hai.

Doosra lens **Little's law**: busy connections (average) = throughput × har request ka connection hold time. 1,000 req/s × 5 ms per transaction = **5 connections** average busy. 10 ka pool bahut hai. Agar hold time 100 ms hai (lambi transaction, remote call andar), toh 100 connections chahiye: problem pool size nahi, **hold time** hai. Pool badhane se pehle transaction chhoti karo.

### Fleet math

Har pod ka pool × pods ≤ DB ki `max_connections` (admin/replication/migrations ke liye headroom chhod ke):

| Pods | Pool per pod | Total | PostgreSQL `max_connections = 100` |
|---|---|---|---|
| 4 | 10 | 40 | ✓ |
| 12 | 10 | 120 | ✗ connections refused |
| 30 (autoscale peak) | 10 | 300 | ✗ |

Autoscaling ke saath ye silently tootta hai: traffic badha, pods badhe, DB ne naye connections refuse kar diye. Fixes: per-pod pool chhota karo (aksar 5-10 kaafi), **connection proxy/pooler** lagao (PgBouncer transaction pooling, RDS Proxy) jo hazaaron client connections ko kuch DB connections pe multiplex kare, ya read traffic replicas pe bhejo.

## Connection starvation: symptoms aur causes

Symptoms jo production mein dikhte hain:

- Logs: `SQLTransientConnectionException: orders-pool - Connection is not available, request timed out after 30000ms (total=10, active=10, idle=0, waiting=37)`.
- p99 latency aasmaan pe, par **DB CPU kam** (DB busy nahi, app wait kar raha hai).
- Thread dump mein bahut threads `HikariPool.getConnection` / `ConcurrentBag.borrow` pe parked.
- Metrics: `hikaricp.connections.pending` > 0 lagatar, `active` = `max`.
- Health checks (`/actuator/health` jo DB ping karta hai) fail → Kubernetes pods restart karta hai → baaki pods pe aur load → cascading failure.

Causes (aksar ek se zyada):

| Cause | Kaise pehchaano | Fix |
|---|---|---|
| Lambi transactions (heavy processing, remote calls andar) | `hikaricp.connections.usage` timer high, leak detector WARNs | Transactions chhoti, remote calls bahar ([spring-09](#/topic/spring-09)) |
| Open-in-view on | Connections serialization tak held | `spring.jpa.open-in-view=false` ([spring-08](#/topic/spring-08)) |
| `REQUIRES_NEW` nesting | Har request 2 connections | Design badlo, ya pool ≥ threads × 2 |
| Connection leak (manual JDBC bina close) | Leak detection WARN, `active` kabhi neeche nahi aata | try-with-resources, `JdbcTemplate` |
| Slow queries / missing index | DB slow query log, `usage` high | Index, query fix ([sql-12](#/topic/sql-12)) |
| Lock waits | DB mein blocked sessions | Lock timeouts, chhoti transactions |
| Concurrency >> pool (virtual threads, bade Tomcat pools) | `pending` bahut high, DB theek | Concurrency limit at entry (neeche) |

Ek aur protective step: `connection-timeout` chhota (1-5 s). 30 s tak wait karti requests threads aur memory pakde rehti hain; jaldi fail hokar 503 dena aur client ka retry/backoff (ya circuit breaker, [spring-14](#/topic/spring-14)) system ko recover hone deta hai.

## Metrics

Boot + Micrometer Hikari ke metrics automatically expose karta hai (Actuator `/actuator/metrics`, Prometheus endpoint):

| Metric | Matlab | Alert idea |
|---|---|---|
| `hikaricp.connections.active` | Abhi udhaar diye connections | `active == max` kai minute tak |
| `hikaricp.connections.idle` | Pool mein khaali | |
| `hikaricp.connections.pending` | Connection ka wait kar rahe threads | > 0 lagatar: starvation |
| `hikaricp.connections.max` / `min` | Configured limits | |
| `hikaricp.connections.acquire` (timer) | Connection milne mein kitna time laga | p99 badh raha hai |
| `hikaricp.connections.usage` (timer) | Connection kitni der udhaar raha (≈ transaction length) | p99 > expected transaction time |
| `hikaricp.connections.creation` (timer) | Naya connection banane ka time | Network/TLS/DB issues |
| `hikaricp.connections.timeout` (counter) | `connectionTimeout` hit hua | > 0: page karo |

Dashboard pe `active`, `pending` aur `usage` p99 saath mein dekho: pending badh raha hai aur usage bhi, toh transactions lambi ho gayi hain; pending badh raha hai par usage normal, toh concurrency badh gayi hai.

## Virtual threads + chhota pool

[spring-06](#/topic/spring-06) mein dekha: `spring.threads.virtual.enabled=true` se Tomcat har request ko virtual thread deta hai, toh 200-thread limit hat jaati hai. Pehle 200 platform threads ek **natural throttle** the: max 200 requests ek saath DB tak pahunch sakti thi. Ab 5,000 concurrent requests aayin toh 5,000 virtual threads 10 connections ke liye line mein:

- Har request `connectionTimeout` tak wait karegi; queue lambi toh timeouts.
- Throughput wahi rahega jitna DB de sakta hai (pool size × 1/hold time), sirf wait ki jagah badli: Tomcat queue se Hikari queue mein.
- Pool ko 5,000 kar diya toh DB mar jaayega (sizing section).

Sahi approach: **concurrency ko DB capacity ke hisaab se entry pe limit karo**, aur baaki ko jaldi reject/queue karo.

```java nocheck
@Service
class ReportQueryService {
    private final Semaphore dbPermits = new Semaphore(20);      // a bit above the pool size, below "thousands"

    public Report run(ReportRequest req) throws InterruptedException {
        if (!dbPermits.tryAcquire(200, TimeUnit.MILLISECONDS))
            throw new TooBusyException();                       // -> 503 + Retry-After, quickly
        try {
            return doRun(req);                                  // @Transactional bean call inside
        } finally {
            dbPermits.release();
        }
    }
}
```

Framework 7 ka `@ConcurrencyLimit` (with `@EnableResilientMethods`) yahi cheez annotation se deta hai, aur Resilience4j ka bulkhead bhi ([spring-14](#/topic/spring-14)). Dhyaan rahe: virtual threads ke saath bhi pool ke andar blocking JDBC hi hai. JDK 24+ mein `synchronized` ke andar blocking pe pinning theek ho gaya (JEP 491, [mt-13](#/topic/mt-13)), toh purane drivers/pool code pe pinning ka darr kam hai; JDK 21 pe ho toh driver/pool versions aur pinning dhyaan se check karo.

## Production traps: "kya hoga?"

**Trap 1: `@Version` lagaya, par retry `@Transactional` method ke andar loop mein.** Pehla conflict transaction ko rollback-only bana deta hai aur persistence context mein stale entity hai; loop ka har attempt fail. Retry proxy ke bahar, har attempt naya transaction.

**Trap 2: `FOR UPDATE` wali query bina transaction ke.** `TransactionRequiredException`, ya auto-commit mein lock turant chhoot gaya. `@Transactional` service method ke andar chalao.

**Trap 3: ek code path lock leta hai, doosra admin endpoint bina lock ke same row update karta hai.** Plain reads lock ka wait nahi karte; race wapas. Saare writers same locking strategy (ya `@Version` hamesha on).

**Trap 4: seat lock karke payment API call.** Row lock aur connection payment ke 8 seconds tak held; doosre users usi seat (aur pool) pe atke. Hold status + expiry use karo, lock sirf status badalne ke milliseconds tak.

**Trap 5: do accounts transfer: T1 (A→B) aur T2 (B→A) ek saath.** Ulte order mein locks = deadlock. Hamesha chhoti id pehle lock karo.

**Trap 6: traffic spike pe pool 10 se 100 kiya, latency aur badh gayi.** DB cores utne hi hain; contention badha. Pool wapas chhota, transactions chhoti, slow queries theek.

**Trap 7: autoscaling ne pods 8 se 25 kiye, DB ne "too many connections" diya.** Fleet math. Per-pod pool chhota ya PgBouncer/RDS Proxy.

**Trap 8: ShedLock ke saath job chal raha hai, phir bhi kabhi-kabhi do baar payout.** TTL locks GC pause/partition mein overlap kar sakte hain. Correctness DB pe: payout table pe unique `(batch_id, account_id)` aur idempotency.

## Quick recap

- READ COMMITTED pe read-modify-write race (lost update) hoti hai. Options: atomic conditional UPDATE, optimistic, pessimistic.
- Atomic `UPDATE ... SET x = x - ? WHERE id = ? AND x >= ?` counters/stock ke liye sabse simple aur fast; 0 rows = business failure.
- `@Version`: `UPDATE ... WHERE id = ? AND version = ?`, 0 rows → `OptimisticLockException` → Spring `ObjectOptimisticLockingFailureException`. Koi lock hold nahi.
- Retry poore transaction ka, fresh read ke saath, proxy ke bahar (alag bean / Framework 7 `@Retryable` / Spring Retry), bounded + jitter. Hot rows pe optimistic livelock karta hai.
- HTTP ke paar lost updates: version/ETag client ko do, `If-Match`/version wapas lo, mismatch → 409/412.
- `@Lock(PESSIMISTIC_WRITE)` → `SELECT ... FOR UPDATE`, commit tak lock; transaction zaroori; plain MVCC reads nahi rukte; deadlocks se bachne ko consistent lock order + retry.
- Lock timeout: `jakarta.persistence.lock.timeout` (0 = NOWAIT), DB-specific support; PostgreSQL pe `lock_timeout`. `FOR UPDATE SKIP LOCKED` = DB-backed job queues / outbox relays, workers ek doosre ka wait nahi karte.
- Chunav: ek statement → atomic UPDATE; default `@Version`; high contention + short critical section → pessimistic; extreme hot spots → queue/sharding.
- Distributed locks (ShedLock, Redis `SET NX PX`) TTL-based hain, GC pause mein do holders possible; fencing tokens chahiye. Correctness ka final guard DB constraints/conditional writes.
- HikariCP: connection banana mehnga (TCP, TLS, auth, DB process). Defaults: max 10, minIdle = max (fixed pool), `connectionTimeout` 30 s (chhota karo), `idleTimeout` 10 min, `maxLifetime` 30 min (infra timeouts se kam), leak detection default off.
- Sizing: `(DB cores × 2) + spindles` poore DB ke liye; Little's law: busy connections = throughput × hold time. Bada pool = contention. Pods × pool ≤ `max_connections`; warna PgBouncer/RDS Proxy.
- Starvation: "Connection is not available, request timed out", pending > 0, DB CPU low. Causes: lambi transactions, OSIV, `REQUIRES_NEW`, leaks, slow queries. Metrics: `active`, `pending`, `acquire`, `usage`, `timeout`.
- Virtual threads natural throttle hata dete hain: pool bada mat karo, entry pe concurrency limit (semaphore, `@ConcurrencyLimit`, bulkhead).

::: card
@q Lost update kya hai aur `@Transactional` use kyun nahi rokta?
@a Do transactions same row padhti hain, dono purane value pe calculation karke likhti hain, aur pehle ka update gum ho jaata hai. READ COMMITTED (PostgreSQL default) pe ye allowed hai kyunki dono ne committed data hi padha tha. `@Transactional` sirf atomicity deta hai, concurrent read-modify-write se protection nahi. Fix: atomic UPDATE, `@Version`, ya `SELECT ... FOR UPDATE`.
:::

::: card
@q `@Version` optimistic locking andar se kaise kaam karta hai?
@a Hibernate har UPDATE mein `version = version + 1` set karta hai aur `WHERE id = ? AND version = <jo padha tha>` lagata hai. Beech mein kisi ne commit kiya toh 0 rows update hoti hain, Hibernate `OptimisticLockException` phenkta hai, Spring use `ObjectOptimisticLockingFailureException` mein translate karta hai, aur transaction rollback. Koi DB lock hold nahi hota.
:::

::: card
@q Optimistic lock failure pe retry kaise karna chahiye?
@a Poora transaction dobara: naya transaction, fresh read, logic dobara, write. Isliye retry `@Transactional` proxy ke bahar hona chahiye (alag bean, ya retry advice transaction advice ko wrap kare). Attempts bounded (3-5), jitter ke saath backoff, aur aakhir mein 409 Conflict. Same transaction ke andar loop bekaar hai: rollback-only aur stale persistence context.
:::

::: card
@q User edit forms mein (HTTP requests ke paar) lost update kaise rokoge?
@a Entity ka version response mein (field ya `ETag`) client ko bhejo, update request mein wapas lo (`If-Match` ya field), aur server pe compare karo: mismatch → 409 (ya 412 Precondition Failed). Bina iske server `findById` karke latest version pe likhega aur doosre user ka change chupchaap overwrite. Commit pe DB level ka version check beech ki races pakadta hai.
:::

::: card
@q `@Lock(PESSIMISTIC_WRITE)` kya karta hai aur iske rules kya hain?
@a Query ko `SELECT ... FOR UPDATE` banata hai: row pe exclusive lock jo commit/rollback tak rehta hai; doosre `FOR UPDATE`/writers wait karte hain. Active transaction zaroori hai. Plain MVCC reads nahi rukte, toh saare writers ko same locking path chahiye. Transaction chhoti rakho, lock timeout lagao, aur deadlocks se bachne ke liye locks hamesha same order mein lo.
:::

::: card
@q Lock timeout kaise set karte ho?
@a JPA hint `jakarta.persistence.lock.timeout` (ms) query pe; `0` ka matlab NOWAIT (turant fail), jo widely supported hai. Positive timeouts ka support DB pe depend karta hai: PostgreSQL `FOR UPDATE` mein wait syntax nahi deta, wahan transaction/role level `lock_timeout` reliable hai. Global safety net: DB ka `lock_timeout`/`statement_timeout` ya MySQL `innodb_lock_wait_timeout`.
:::

::: card
@q `SKIP LOCKED` kya hai aur kahan use hota hai?
@a `SELECT ... FOR UPDATE SKIP LOCKED` doosri transactions ki locked rows ko wait karne ke bajaye skip kar deta hai. Kai workers ek `jobs`/`outbox` table se parallel mein alag-alag rows claim kar sakte hain bina ek doosre ke peeche line lagaye. PostgreSQL 9.5+, MySQL 8.0+, Oracle support karte hain. Pattern: chhote tx mein claim + status update, bahar processing, crashed claims ke liye sweeper.
:::

::: card
@q Optimistic vs pessimistic locking kab?
@a Optimistic: conflicts kam, throughput important, HTTP ke paar edits; koi lock hold nahi, conflict pe retry. Pessimistic: conflicts zyada (hot rows: seat, wallet), retries mehnge; lock commit tak, waits aur deadlock risk. Agar logic ek statement mein aa jaaye toh atomic conditional UPDATE dono se behtar. Default: har entity pe `@Version`, hot paths pe pessimistic.
:::

::: card
@q Bahut hot row pe optimistic locking kyun fail hota hai?
@a Hazaaron concurrent writers mein se har round mein sirf ek jeetta hai; baaki sab rollback + retry karte hain, jisse DB round trips aur CPU barbaad aur latency explode (livelock jaisa). Wahan pessimistic lock (serialize), atomic UPDATE, queue mein serialize karna, ya counter sharding behtar hai.
:::

::: card
@q Distributed lock (Redis/ShedLock) mein fencing problem kya hai?
@a TTL-based lock: holder lambi GC pause ya partition mein atak gaya, TTL expire hua, doosre ne lock le liya, aur pehla jaag ke bhi likhta hai: do holders. Fix fencing token: har lock grant pe badhta number, aur resource purane token wale writes reject kare. Redis basic locks/Redlock ye nahi dete, isliye correctness DB constraints/conditional writes se lo; distributed lock sirf efficiency layer.
:::

::: card
@q ShedLock kya karta hai?
@a Multiple instances mein `@Scheduled` job ko ek hi instance pe chalane ke liye shared store (DB table, Redis...) mein lock leta hai. `lockAtMostFor` crash pe lock khud chhodne ki TTL hai, `lockAtLeastFor` clock skew ke kaaran doosre pods ko turant dobara chalane se rokta hai. TTL-based hai, toh idempotent job + DB constraints phir bhi chahiye.
:::

::: card
@q Connection pooling kyun zaroori hai?
@a Naya DB connection = TCP + TLS + authentication + DB server pe process/thread setup: kai ms, jabki query ~1 ms. DB ki `max_connections` limit bhi hai. Pool connections pehle se khol ke rakhta hai, requests ko udhaar deta hai aur `close()` pe wapas leta hai. Latency kam, DB pe churn kam, aur concurrent DB access ek controlled number tak limited.
:::

::: card
@q HikariCP ke important settings aur unke defaults?
@a `maximumPoolSize` 10, `minimumIdle` = max (fixed pool recommended), `connectionTimeout` 30 s (user-facing ke liye 1-5 s karo), `idleTimeout` 10 min (sirf minIdle < max pe), `maxLifetime` 30 min (DB/LB/firewall idle timeouts se kam rakho), `keepaliveTime` idle connections ping karta hai, `leakDetectionThreshold` default off (on karo, longest legit tx se zyada).
:::

::: card
@q Pool size kaise decide karte ho, aur bada pool behtar kyun nahi?
@a Starting point `(DB cores × 2) + spindles` poore DB ke liye, aur Little's law: busy connections = throughput × hold time. DB ek waqt pe cores jitni queries hi chala sakta hai; zyada connections se context switching, lock contention aur memory pressure badhte hain, har query slow. Pehle hold time (transaction length) kam karo, phir load test se tune. Fleet total ≤ `max_connections`.
:::

::: card
@q Connection pool starvation ke symptoms kya hain?
@a `SQLTransientConnectionException: Connection is not available, request timed out after Nms`, p99 latency high par DB CPU low, thread dumps mein threads `HikariPool.getConnection` pe parked, `hikaricp.connections.pending` > 0 aur `active == max`, health checks fail hoke pod restarts (cascading). Causes: lambi transactions, remote calls in tx, OSIV, `REQUIRES_NEW`, leaks, slow queries.
:::

::: card
@q Hikari ke kaunse metrics monitor karoge?
@a `hikaricp.connections.active`, `idle`, `pending` (starvation ka sabse direct signal), `max`, `acquire` timer (connection milne ka wait), `usage` timer (connection kitni der held, transaction length), `creation` timer, aur `timeout` counter. Alerts: pending lagatar > 0, timeouts > 0, usage p99 badhna.
:::

::: card
@q Kubernetes autoscaling ke saath connection pool ka kya risk hai?
@a Total connections = pods × pool size. Pods 8 se 30 hue toh 10 ke pool pe 300 connections, PostgreSQL default `max_connections` 100: naye pods ko "too many connections". Per-pod pool chhota rakho, max pods ke hisaab se math karo, aur zarurat ho toh PgBouncer/RDS Proxy jaisa pooler lagao jo client connections multiplex kare.
:::

::: card
@q Virtual threads on karne ke baad Hikari pool ka kya karna chahiye?
@a Pool ko thousands tak mat badhao: DB capacity utni hi hai. Virtual threads ne 200-thread throttle hata diya, toh concurrency ko entry pe limit karo (semaphore, Framework 7 `@ConcurrencyLimit`, Resilience4j bulkhead), `connectionTimeout` chhota rakho aur excess ko jaldi 503 + Retry-After do. JDK 24+ pe `synchronized` pinning theek ho gaya, purane JDK pe drivers check karo.
:::

::: quiz
@q Account balance 1000, `@Version` laga hai. T1 aur T2 dono version 3 padhte hain. T1 commit karta hai (version 4). T2 apna update flush karta hai. Kya hoga?
@options
- T2 ka update T1 ko overwrite karega
- T2 ka UPDATE 0 rows affect karega aur optimistic lock exception aayega
- T2 T1 ke commit ka wait karega
- Dono updates merge ho jaayenge
@answer 2
@explain T2 ka `UPDATE ... WHERE id = ? AND version = 3` ab kisi row se match nahi karta (version 4 hai), toh 0 rows; Hibernate `OptimisticLockException` phenkta hai, Spring `ObjectOptimisticLockingFailureException`.
:::

::: quiz
@q Optimistic lock conflict ke liye retry kahan lagana chahiye?
@options
- `@Transactional` method ke andar loop mein
- Proxy ke bahar, taaki har attempt naye transaction mein fresh data padhe
- Hibernate config mein
- Retry ki zaroorat nahi, Hibernate khud karta hai
@answer 2
@explain Conflict ke baad current transaction rollback-only hai aur persistence context stale. Har attempt naya transaction hona chahiye, isliye retry transactional proxy ko bahar se wrap kare.
:::

::: quiz
@q `@Lock(PESSIMISTIC_WRITE)` wali repository query ke baare mein kaunsa sahi hai?
@options
- Ye plain `SELECT` reads ko bhi block karti hai PostgreSQL/MySQL mein
- Lock statement ke turant baad release ho jaata hai
- Active transaction zaroori hai, aur lock commit/rollback tak rehta hai
- Ye optimistic version check karti hai
@answer 3
@explain `FOR UPDATE` lock transaction ke end tak rehta hai, aur bina transaction ke `TransactionRequiredException`. MVCC databases mein plain reads lock ka wait nahi karte.
:::

::: quiz
@q 5 worker pods ek `jobs` table se pending jobs uthate hain. Workers ek doosre ka wait na karein, iske liye kya use karoge?
@options
- `SELECT ... FOR UPDATE`
- `SELECT ... FOR UPDATE SKIP LOCKED`
- `SERIALIZABLE` isolation
- Har worker ko poori table lock karni chahiye
@answer 2
@explain `SKIP LOCKED` doosre workers ki locked rows skip karta hai, toh har worker ko alag rows milti hain bina wait ke. Plain `FOR UPDATE` mein sab ek hi pehli row pe line lagayenge.
:::

::: quiz
@q Flash sale mein ek product ke stock pe 2,000 concurrent "buy" requests aati hain. Sabse sahi approach?
@options
- Sirf `@Version` aur unlimited retries
- Atomic `UPDATE product SET stock = stock - 1 WHERE id = ? AND stock > 0` aur 0 rows = sold out
- `READ_UNCOMMITTED` isolation
- Distributed Redis lock har request ke liye, bina DB check ke
@answer 2
@explain Itne hot row pe optimistic retries livelock karte hain. Atomic conditional UPDATE ek statement mein check + decrement karta hai, row-level atomicity DB deta hai, aur oversell impossible.
:::

::: quiz
@q Redis TTL lock se protected payout job do baar chal gaya ek GC pause ke baad. Root cause aur sahi fix?
@options
- Redis slow tha; Redis cluster badhao
- TTL lock do holders allow kar sakta hai jab holder pause ho; fencing token ya DB unique constraint/idempotency se correctness lo
- Lock ki TTL hata do
- `synchronized` lagao
@answer 2
@explain TTL expire hone pe doosra holder aa jaata hai jabki pehla pause mein hai. Fencing token ya DB-level guarantee (unique constraint, conditional write) hi correctness deta hai; TTL hatana crash pe deadlock deta hai.
:::

::: quiz
@q App logs: "Connection is not available, request timed out after 30000ms (total=10, active=10, idle=0, waiting=40)". DB CPU 15% hai. Sabse likely cause?
@options
- DB overloaded hai
- Connections lambe time tak held hain (lambi transactions, remote calls in tx, OSIV) ya leak hai
- Pool bahut bada hai
- Network bandwidth khatam
@answer 2
@explain DB idle hai, toh bottleneck app ka connection hold time ya leak hai. `usage` timer aur leak detection se path dhoondho; pool badhana symptom chhupata hai.
:::

::: quiz
@q 8-core DB server, 6 app pods. HikariCP wiki formula se roughly poore DB ke liye kitne connections ka starting point?
@options
- ~16-20 total, yaani har pod pe ~3
- 200 per pod
- 8 per pod
- 1000 total
@answer 1
@explain `(cores × 2) + spindles` ≈ 16 + kuch, poore DB ke liye (app ke cores nahi). 6 pods mein baante toh har pod pe ~3. Final number load test se tune hota hai.
:::

::: quiz
@q `spring.threads.virtual.enabled=true` ke baad DB pool timeouts badh gaye. Sabse sahi fix?
@options
- `maximum-pool-size` 5000 kar do
- Entry pe concurrency limit (semaphore / `@ConcurrencyLimit` / bulkhead), chhota `connectionTimeout`, excess ko jaldi reject
- Virtual threads ke saath JDBC kaam nahi karta, JPA hata do
- `minimum-idle` 0 kar do
@answer 2
@explain DB capacity fixed hai; pool bada karna DB ko overload karega. Virtual threads ne throttle hataya, toh concurrency explicitly limit karo aur overload pe fast fail karo.
:::

::: quiz
@q `max-lifetime` 30 min hai, par network path mein ek firewall 5 min idle TCP connections kaat deta hai, aur keepalive band hai. Kya symptom dikhega?
@options
- Kuch nahi
- Kabhi-kabhi random "connection reset / connection closed" errors jab pool mara hua idle connection deta hai
- Pool size double ho jaayega
- Saari queries slow ho jaayengi
@answer 2
@explain Firewall ne idle connection kaat diya par pool ko khabar nahi; agli baar woh connection udhaar diya toh I/O error. `keepalive-time` on karo aur lifetimes ko path ke sabse chhote idle timeout se kam rakho.
:::
