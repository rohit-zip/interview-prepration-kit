# @Transactional: propagation & isolation

`@Transactional` Spring ka sabse zyada use hone wala aur sabse zyada galat samjha jaane wala annotation hai. Method pe laga diya aur maan liya ki "ab sab atomic hai". Phir production mein: method ke andar checked exception aaya aur aadha data commit ho gaya; audit log ke liye `REQUIRES_NEW` lagaya aur woh chala hi nahi (self-invocation); outer method ne inner ka exception catch kiya aur `UnexpectedRollbackException` aa gaya; payment gateway ki 8 second ki HTTP call transaction ke andar thi aur poora connection pool khatam. Is chapter mein: proxy method ko kaise wrap karta hai, `PlatformTransactionManager`, **saare saat propagation levels** real use cases ke saath, isolation levels aur DB anomalies, rollback rules, `readOnly`, timeouts, saare classic pitfalls, `TransactionTemplate`, aur `@TransactionalEventListener` + outbox.

Base knowledge: [AOP & proxies](#/topic/spring-05) (proxy kaise banta hai, self-invocation kyun fail hota hai), [JPA persistence context](#/topic/spring-08), aur DB side ke liye [transactions & isolation](#/topic/sql-14).

## Proxy method ko kaise wrap karta hai

Boot mein transaction management auto-configured hai (`@EnableTransactionManagement` khud lag jaata hai). Jis bean ke kisi method pe `@Transactional` hai, uske liye Spring ek **proxy** banata hai (Boot mein default CGLIB subclass). Bahar se aane wali call pehle proxy pe aati hai, aur proxy `TransactionInterceptor` chalata hai. Uska core logic (`TransactionAspectSupport.invokeWithinTransaction`) simplify karke:

```java nocheck
Object invokeWithinTransaction(Method method, Class<?> targetClass, InvocationCallback invocation) throws Throwable {
    TransactionAttribute attr = attributeSource.getTransactionAttribute(method, targetClass);  // parsed @Transactional
    PlatformTransactionManager tm = determineTransactionManager(attr);

    TransactionStatus status = tm.getTransaction(attr);          // begin, join, suspend... per propagation
    Object result;
    try {
        result = invocation.proceedWithInvocation();             // YOUR method runs here
    } catch (Throwable ex) {
        if (attr.rollbackOn(ex)) tm.rollback(status);            // RuntimeException / Error by default
        else tm.commit(status);                                  // checked exception: COMMIT (!)
        throw ex;
    }
    tm.commit(status);                                           // may still roll back if rollback-only
    return result;
}
```

```mermaid
sequenceDiagram
    participant C as Caller
    participant P as Proxy with TransactionInterceptor
    participant TM as PlatformTransactionManager
    participant S as OrderService target
    C->>P: placeOrder()
    P->>TM: getTransaction(definition)
    TM-->>P: status (connection bound to thread)
    P->>S: placeOrder()
    S-->>P: return or throw
    P->>TM: commit(status) or rollback(status)
    P-->>C: result or exception
```

Teen baatein jo is code se seedhi nikalti hain:

1. **Transaction proxy ke andar shuru hoti hai.** Agar call proxy se nahi guzri (same class ke andar `this.method()`), toh koi transaction nahi. Ye self-invocation hai.
2. **Rollback decision exception type pe hai**, aur sirf us exception pe jo proxy tak **pahuncha**. Method ke andar catch kar liya toh proxy ke liye sab theek hai: commit.
3. **Checked exception pe commit** hota hai (default). Ye EJB se aayi purani convention hai: checked exceptions "business outcomes" maane gaye the.

## `PlatformTransactionManager` aur thread binding

`PlatformTransactionManager` Spring ka abstraction hai, teen methods:

```java nocheck
public interface PlatformTransactionManager extends TransactionManager {
    TransactionStatus getTransaction(@Nullable TransactionDefinition definition) throws TransactionException;
    void commit(TransactionStatus status) throws TransactionException;
    void rollback(TransactionStatus status) throws TransactionException;
}
```

| Implementation | Kab |
|---|---|
| `JpaTransactionManager` | JPA/Hibernate (Boot ka default jab Data JPA classpath pe ho). JDBC code (`JdbcTemplate`) bhi same transaction mein join kar sakta hai, same `DataSource` pe |
| `DataSourceTransactionManager` / `JdbcTransactionManager` | Sirf JDBC / `JdbcTemplate` / MyBatis |
| `JtaTransactionManager` | Distributed XA transactions (kai resources), aaj kal rare |
| `KafkaTransactionManager` | Kafka producer transactions ([spring-15](#/topic/spring-15)) |
| `ReactiveTransactionManager` (alag interface) | WebFlux / R2DBC |

Isi abstraction ki wajah se tumhara `@Transactional` code JPA, JDBC ya JTA pe bina badle chal sakta hai.

`JpaTransactionManager` naya transaction shuru karte waqt: `EntityManager` banata hai, uske through JDBC connection leta hai (**pool se ek connection**, [spring-10](#/topic/spring-10)), `autoCommit = false` karta hai, isolation/read-only set karta hai, aur ye sab **`TransactionSynchronizationManager`** ke `ThreadLocal` maps mein current thread se bind kar deta hai. Ab is thread pe koi bhi repository/`JdbcTemplate` call wahi `EntityManager` aur wahi connection uthayegi. Commit/rollback ke baad sab unbind, connection pool ko wapas.

Iske consequences:

- **Transaction thread se bandha hai.** `@Async`, `CompletableFuture.supplyAsync`, parallel stream, ya `new Thread` ke andar ka code us transaction mein **nahi** hai. Wahan ke DB calls ya toh apni transaction chalayenge ya bina transaction ke.
- Ek transaction = (aam taur pe) ek connection, shuru se commit tak pakda hua. Transaction jitni lambi, connection utni der pool se bahar.

## Propagation: saat levels

Propagation batata hai: **jab ye method call hua aur pehle se transaction chal rahi hai (ya nahi), tab kya karna hai.** Distinction yaad rakho: **logical transaction** (har `@Transactional` method ka scope) vs **physical transaction** (DB connection pe asli `BEGIN ... COMMIT`). `REQUIRED` mein kai logical scopes ek hi physical transaction share karte hain.

| Propagation | Transaction pehle se hai | Transaction nahi hai | Real use case |
|---|---|---|---|
| `REQUIRED` (default) | **Join** karo (same physical tx) | Naya shuru karo | 95% service methods |
| `REQUIRES_NEW` | **Suspend** karo, naya physical tx (naya connection), apna commit/rollback | Naya shuru karo | Audit/failure log jo outer rollback ke baad bhi bacha rahe; ID block allocation |
| `NESTED` | Same physical tx mein **savepoint**; inner fail = savepoint tak rollback | Naya (REQUIRED jaisa) | Batch mein "ek item fail ho toh sirf woh undo, baaki chalu" (JDBC) |
| `SUPPORTS` | Join karo | Bina transaction ke chalao | Read helpers jo dono contexts se call hote hain |
| `MANDATORY` | Join karo | **Exception** (`IllegalTransactionStateException`) | Repository/internal methods jo kabhi akele nahi chalne chahiye (jaise `debit`) |
| `NOT_SUPPORTED` | **Suspend** karo, bina transaction chalao | Bina transaction | Lambi non-DB processing, report generation jise tx mein nahi hona chahiye |
| `NEVER` | **Exception** | Bina transaction | Assert: "ye method kabhi transaction ke andar call na ho" (jaise remote call wrappers) |

### `REQUIRED`: join aur rollback-only ka jaal

`REQUIRED` mein inner method ne exception phenka aur woh `RuntimeException` proxy ke through nikla. Inner logical scope physical transaction ko akele rollback nahi kar sakta (woh outer ki bhi hai), isliye woh transaction ko **rollback-only mark** kar deta hai. Ab agar outer method ne exception catch karke normal return kiya, toh outer proxy commit karne jaata hai, dekhta hai rollback-only flag laga hai, rollback karta hai, aur **`UnexpectedRollbackException`** phenkta hai ("Transaction silently rolled back because it has been marked as rollback-only"). Ye exception isliye hai taaki caller ko lage nahi ki commit hua.

### `REQUIRES_NEW`: independent, par mehnga

Outer transaction suspend (uske resources thread se unbind) hoti hai, aur inner ke liye **naya connection** aata hai. Inner commit ho gaya toh outer ke rollback ka us pe koi asar nahi, aur inner fail hua toh outer ko sirf exception milta hai (catch kar lo toh outer commit ho sakta hai).

Teen production dangers:

1. **Connection double**: har request ab 2 connections pakadti hai. Pool 10, aur 10 concurrent requests ne outer connection le liya; ab sab inner ke liye 11th connection ka wait kar rahe hain jo kabhi free nahi hoga. **Pool deadlock**, `connectionTimeout` ke baad sab fail. Pool size ≥ concurrent threads × (1 + nesting depth) chahiye, ya `REQUIRES_NEW` kam se kam.
2. **Row lock self-deadlock**: outer ne `order#7` row update ki (row lock liya, commit nahi hua). Inner `REQUIRES_NEW` same row update karne jaata hai: doosri transaction hai, toh outer ke lock ka wait. Outer inner ke khatam hone ka wait kar raha hai. Dono atak gaye, lock timeout tak.
3. **Visibility**: inner transaction outer ke uncommitted changes nahi dekh sakti (alag transaction, READ COMMITTED).

### `NESTED`: savepoints

Same physical transaction aur same connection; inner shuru hone pe JDBC **savepoint** banta hai. Inner fail → sirf savepoint tak rollback, outer chalu reh sakta hai. Inner success → kuch commit nahi hota, outer ke saath hi commit/rollback.

Limitations: ye JDBC savepoints pe based hai, toh `DataSourceTransactionManager`/`JdbcTransactionManager` ke saath seedha kaam karta hai. JPA ke saath DB level pe savepoint ban jaata hai, par Hibernate ka **persistence context savepoint tak rollback nahi hota**: memory mein entities inner ke changes ke saath rehti hain aur baad mein flush ho sakti hain. Isliye JPA code mein `NESTED` se bacho, ya inner ke baad context ko carefully handle karo. JTA ke saath bhi aam taur pe support nahi.

## Simulation: REQUIRED vs REQUIRES_NEW vs NESTED

Neeche ek toy transaction manager hai jo `TransactionSynchronizationManager` ki tarah current transaction ko `ThreadLocal` mein rakhta hai. Har physical transaction ka apna "connection" hai aur pending writes; commit pe woh "DB" mein jaate hain. Outer `placeOrder` hamesha `REQUIRED` hai, inner `audit` ka propagation badalte hain, aur inner failure ko outer catch karta hai.

```java run
import java.util.*;
import java.util.function.*;

enum Propagation { REQUIRED, REQUIRES_NEW, NESTED, MANDATORY }

class UnexpectedRollbackException extends RuntimeException {
    UnexpectedRollbackException(String m) { super(m); }
}

// One physical transaction = one JDBC connection with its own pending writes
class Tx {
    final int conn;
    final List<String> pending = new ArrayList<>();
    boolean rollbackOnly;
    Tx(int conn) { this.conn = conn; }
}

// A toy PlatformTransactionManager: thread-bound current transaction, like TransactionSynchronizationManager
class TxManager {
    final List<String> db = new ArrayList<>();               // committed rows
    private final ThreadLocal<Tx> current = new ThreadLocal<>();
    private int nextConn = 1, open = 0, peak = 0;

    void write(String row) { current.get().pending.add(row); }

    void execute(String name, Propagation p, Runnable body) {
        Tx outer = current.get();
        if (p == Propagation.MANDATORY && outer == null)
            throw new IllegalStateException("No existing transaction found for MANDATORY " + name);
        boolean participate = outer != null && (p == Propagation.REQUIRED || p == Propagation.MANDATORY);
        boolean savepoint = outer != null && p == Propagation.NESTED;

        if (participate || savepoint) {
            int mark = outer.pending.size();
            System.out.println("  " + name + ": " + (savepoint ? "savepoint in" : "joins") + " tx on conn#" + outer.conn);
            try {
                body.run();
            } catch (RuntimeException e) {
                if (savepoint) {                                  // undo only the inner part
                    outer.pending.subList(mark, outer.pending.size()).clear();
                    System.out.println("  " + name + ": failed -> rollback to savepoint");
                } else {                                          // cannot roll back a shared tx alone
                    outer.rollbackOnly = true;
                    System.out.println("  " + name + ": failed -> tx marked rollback-only");
                }
                throw e;
            }
            return;
        }

        if (outer != null) System.out.println("  " + name + ": suspends tx on conn#" + outer.conn);
        Tx tx = new Tx(nextConn++);
        open++;
        peak = Math.max(peak, open);
        current.set(tx);
        System.out.println("  " + name + ": begin new tx on conn#" + tx.conn);
        try {
            body.run();
            if (tx.rollbackOnly) {
                System.out.println("  " + name + ": rollback (was marked rollback-only)");
                throw new UnexpectedRollbackException("Transaction silently rolled back because it has been marked as rollback-only");
            }
            db.addAll(tx.pending);
            System.out.println("  " + name + ": commit " + tx.pending);
        } catch (UnexpectedRollbackException e) {
            throw e;
        } catch (RuntimeException e) {
            System.out.println("  " + name + ": rollback because of " + e.getMessage());
            throw e;
        } finally {
            open--;
            current.set(outer);                                   // resume the suspended tx (if any)
            if (outer != null) System.out.println("  " + name + ": resumes tx on conn#" + outer.conn);
        }
    }

    int peakConnections() { return peak; }
}

public class Main {
    static void scenario(String title, Propagation inner, boolean innerFails, boolean outerFailsAfter) {
        TxManager tm = new TxManager();
        System.out.println("== " + title);
        try {
            tm.execute("placeOrder", Propagation.REQUIRED, () -> {
                tm.write("order#1");
                try {
                    tm.execute("audit", inner, () -> {
                        tm.write("audit#1");
                        if (innerFails) throw new IllegalStateException("audit failed");
                    });
                } catch (IllegalStateException e) {
                    System.out.println("  placeOrder: caught '" + e.getMessage() + "' and continues");
                }
                if (outerFailsAfter) throw new IllegalStateException("payment declined");
            });
        } catch (RuntimeException e) {
            System.out.println("  caller sees " + e.getClass().getSimpleName());
        }
        System.out.println("  committed rows: " + tm.db + ", peak connections: " + tm.peakConnections());
    }

    public static void main(String[] args) {
        scenario("REQUIRED inner fails, outer catches", Propagation.REQUIRED, true, false);
        scenario("REQUIRES_NEW inner fails, outer catches", Propagation.REQUIRES_NEW, true, false);
        scenario("REQUIRES_NEW inner ok, outer fails later", Propagation.REQUIRES_NEW, false, true);
        scenario("NESTED inner fails, outer catches", Propagation.NESTED, true, false);

        System.out.println("== MANDATORY without a transaction");
        try {
            new TxManager().execute("debit", Propagation.MANDATORY, () -> {});
        } catch (IllegalStateException e) {
            System.out.println("  " + e.getMessage());
        }
    }
}
```

```output
== REQUIRED inner fails, outer catches
  placeOrder: begin new tx on conn#1
  audit: joins tx on conn#1
  audit: failed -> tx marked rollback-only
  placeOrder: caught 'audit failed' and continues
  placeOrder: rollback (was marked rollback-only)
  caller sees UnexpectedRollbackException
  committed rows: [], peak connections: 1
== REQUIRES_NEW inner fails, outer catches
  placeOrder: begin new tx on conn#1
  audit: suspends tx on conn#1
  audit: begin new tx on conn#2
  audit: rollback because of audit failed
  audit: resumes tx on conn#1
  placeOrder: caught 'audit failed' and continues
  placeOrder: commit [order#1]
  committed rows: [order#1], peak connections: 2
== REQUIRES_NEW inner ok, outer fails later
  placeOrder: begin new tx on conn#1
  audit: suspends tx on conn#1
  audit: begin new tx on conn#2
  audit: commit [audit#1]
  audit: resumes tx on conn#1
  placeOrder: rollback because of payment declined
  caller sees IllegalStateException
  committed rows: [audit#1], peak connections: 2
== NESTED inner fails, outer catches
  placeOrder: begin new tx on conn#1
  audit: savepoint in tx on conn#1
  audit: failed -> rollback to savepoint
  placeOrder: caught 'audit failed' and continues
  placeOrder: commit [order#1]
  committed rows: [order#1], peak connections: 1
== MANDATORY without a transaction
  No existing transaction found for MANDATORY debit
```

Har scenario ka sabak:

1. **REQUIRED + inner fail + outer catch**: catch karne se kuch nahi bacha. Inner ne shared transaction ko rollback-only mark kiya, outer ka commit rollback bana, aur caller ko `UnexpectedRollbackException`. `order#1` bhi gaya. Ek connection.
2. **REQUIRES_NEW + inner fail**: inner apne connection pe akela rollback hua, outer resume hoke commit hua. Peak 2 connections.
3. **REQUIRES_NEW + outer fail baad mein**: audit pehle hi commit ho chuka tha, toh outer ke rollback ke baad bhi bacha. Audit/failure logs ke liye yahi chahiye.
4. **NESTED**: sirf savepoint tak rollback, outer commit, aur ek hi connection.
5. **MANDATORY** bina transaction: turant exception.

### Code mein kaisa dikhta hai

```java nocheck
@Service
class CheckoutService {
    private final OrderRepository orders;
    private final AuditService audit;            // a DIFFERENT bean: calls go through its proxy

    CheckoutService(OrderRepository orders, AuditService audit) {
        this.orders = orders;
        this.audit = audit;
    }

    @Transactional
    public Order checkout(Cart cart) {
        try {
            Order order = orders.save(Order.from(cart));
            charge(order);                       // may throw PaymentDeclinedException (runtime)
            return order;
        } catch (PaymentDeclinedException e) {
            audit.recordFailure(cart.id(), e.getMessage());   // must survive the rollback below
            throw e;                                          // rethrow: checkout's tx rolls back
        }
    }
}

@Service
class AuditService {
    private final AuditRepository repo;
    AuditService(AuditRepository repo) { this.repo = repo; }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordFailure(long cartId, String reason) {
        repo.save(new AuditEntry(cartId, reason));            // commits on its own connection
    }
}

@Service
class LedgerService {
    @Transactional(propagation = Propagation.MANDATORY)       // must be part of a caller's transaction
    public void debit(long accountId, BigDecimal amount) { /* ... */ }
}
```

::: interview
"Inner method fail hua, outer ne catch kiya, phir bhi rollback kyun?" Jawab: dono `REQUIRED` hain toh ek hi physical transaction hai. Inner ka runtime exception proxy se nikla toh Spring ne transaction ko rollback-only mark kar diya. Outer ne catch kiya par flag nahi hata, toh commit pe rollback aur `UnexpectedRollbackException`. Agar inner ka failure tolerate karna hai toh inner ko `REQUIRES_NEW` (alag tx) ya `NESTED` (savepoint) do, ya inner mein `noRollbackFor`, ya failure ko exception ke bajaye return value se batao.
:::

## Isolation levels aur DB anomalies

Isolation batata hai ki concurrent transactions ek doosre ke changes kitna dekh sakti hain. Poori theory (MVCC, locks) [sql-14](#/topic/sql-14) mein hai; yahan Spring ka angle.

| Anomaly | Kya hota hai |
|---|---|
| **Dirty read** | T1 ne T2 ka **uncommitted** change padha; T2 rollback ho gaya, T1 ke paas kabhi exist na karne wala data |
| **Non-repeatable read** | T1 ne row do baar padhi, beech mein T2 ne update commit kiya, dono reads alag |
| **Phantom read** | T1 ne `WHERE status = 'OPEN'` do baar chalaya, beech mein T2 ne nayi matching row insert ki, count badal gaya |
| **Lost update** | T1 aur T2 dono ne balance 100 padha, dono ne +10 likha, final 110 (120 hona chahiye tha) |
| **Write skew** | Dono ne constraint check kiya ("kam se kam ek doctor on-call"), dono ne alag rows badli, constraint toot gaya |

| `Isolation` | Dirty read | Non-repeatable | Phantom | Notes |
|---|---|---|---|---|
| `READ_UNCOMMITTED` | possible | possible | possible | PostgreSQL ise READ COMMITTED jaisa treat karta hai |
| `READ_COMMITTED` | ✗ | possible | possible | **PostgreSQL, Oracle, SQL Server ka default** |
| `REPEATABLE_READ` | ✗ | ✗ | standard mein possible | **MySQL InnoDB ka default**. PostgreSQL mein ye snapshot isolation hai (phantoms bhi nahi, par concurrent update pe serialization error) |
| `SERIALIZABLE` | ✗ | ✗ | ✗ | Sabse safe, sabse slow; conflicts pe errors/retries |
| `DEFAULT` | | | | **Spring default**: jo DB/connection ka default ho |

```java nocheck
@Transactional(isolation = Isolation.REPEATABLE_READ)
public Report monthlyReport(YearMonth month) { /* several queries that must see one consistent snapshot */ }
```

Spring-specific points:

- Isolation sirf **naya physical transaction shuru karte waqt** lagti hai. `REQUIRED` se join karne wale inner method ka alag isolation **ignore** hota hai (by default chupchaap; `validateExistingTransaction = true` se mismatch pe error).
- Isolation set karna connection pe hota hai (`Connection.setTransactionIsolation`), aur Spring commit ke baad connection ko pool mein wapas dene se pehle purana level restore karta hai.
- **Lost update** READ COMMITTED pe hota hai, aur zyada tar apps READ COMMITTED pe hain. Iska standard fix isolation badhana nahi, **locking** hai: optimistic `@Version` ya `SELECT ... FOR UPDATE` ([spring-10](#/topic/spring-10)). Isolation level badhana poore transaction pe lagta hai, locking sirf us row pe.
- `SERIALIZABLE`/PostgreSQL `REPEATABLE_READ` pe conflicts **errors** dete hain (serialization failure), jinhe **retry** karna padta hai. Retry poore transaction ka hona chahiye (proxy ke bahar se), andar se nahi.

## Rollback rules

Default: **`RuntimeException` aur `Error` pe rollback, checked exceptions pe commit.**

```java nocheck
@Transactional
public void importFile(Path file) throws IOException {
    repo.saveAll(parseHeader(file));
    Files.readAllLines(file);           // IOException (checked) -> header rows are COMMITTED
}
```

Upar `IOException` aaya, aur header rows commit ho gayi: half-imported data. Fixes:

```java nocheck
@Transactional(rollbackFor = Exception.class)                    // roll back on checked exceptions too
public void importFile(Path file) throws IOException { /* ... */ }

@Transactional(noRollbackFor = DuplicateEntryIgnoredException.class)   // a runtime exception that should NOT roll back
public void sync() { /* ... */ }
```

Bahut se teams checked exceptions ko service layer pe hi runtime exceptions mein wrap kar deti hain, ya har jagah `rollbackFor = Exception.class` lagati hain. Spring Framework 6.2 se global level pe bhi ye behaviour set karne ka option aaya hai (`@EnableTransactionManagement` pe rollback-on-all-exceptions jaisa setting); apne version ke docs mein exact attribute dekho.

Rollback rules **exception type ki hierarchy** pe match hote hain: `rollbackFor = BusinessException.class` uske subclasses pe bhi lagta hai.

::: warn
Rollback sirf DB ka hota hai. Transaction ke andar bheja gaya email, Kafka message (bina Kafka transaction ke), Redis write, ya REST call **rollback nahi hota.** Order ka rollback hua par "order confirmed" email chala gaya. Isliye side effects commit ke **baad** karo (`@TransactionalEventListener`) ya outbox pattern use karo (neeche).
:::

## `readOnly` aur `timeout`

### `readOnly = true`

```java nocheck
@Service
@Transactional(readOnly = true)                  // class default: every method read-only ...
class ProductQueryService {
    public ProductDto find(long id) { /* ... */ return null; }

    @Transactional                               // ... except where overridden
    public void updatePrice(long id, BigDecimal price) { /* ... */ }
}
```

Ye ek **hint** hai jo kai layers pe kaam karta hai:

- **Hibernate**: session flush mode MANUAL aur read-only, toh snapshots nahi bante aur dirty checking nahi hoti ([spring-08](#/topic/spring-08)). Bade result sets pe memory aur CPU bachte hain.
- **JDBC**: `Connection.setReadOnly(true)`. Kuch drivers/DBs isse optimisation karte hain, aur PostgreSQL jaise DB read-only transaction mein write reject karte hain ("cannot execute UPDATE in a read-only transaction").
- **Replica routing**: `AbstractRoutingDataSource` + `LazyConnectionDataSourceProxy` setup mein, `TransactionSynchronizationManager.isCurrentTransactionReadOnly()` dekh ke read-only transactions ko replica pe bheja ja sakta hai ([hld-10](#/topic/hld-10)). Replication lag ka dhyaan: abhi likha data replica pe turant na dikhe.

Join karne wale (`REQUIRED`) inner method ka `readOnly` bhi isolation ki tarah ignore hota hai: outer write transaction ke andar `readOnly` method sirf ek label hai.

### `timeout`

```java nocheck
@Transactional(timeout = 5)                      // seconds
public void settle(long batchId) { /* ... */ }
```

Timeout thread ko interrupt **nahi** karta. Spring baaki bacha time JDBC statements pe **query timeout** ki tarah lagata hai (aur deadline ke baad naya statement shuru karne pe `TransactionTimedOutException`). Matlab: DB queries timeout ho sakti hain, par transaction ke andar 30 second ki HTTP call ya `Thread.sleep` ko ye nahi rokega. Aur ye bhi sirf naye physical transaction pe lagta hai. Global default: `spring.transaction.default-timeout`.

## Pitfalls: jahan `@Transactional` chupchaap kaam nahi karta

### 1. Self-invocation

```java nocheck
@Service
class ReportService {
    public void generateAll(List<Long> ids) {
        for (long id : ids) {
            try { generate(id); }                       // this.generate(): NOT through the proxy
            catch (RuntimeException e) { log.warn("report {} failed", id, e); }
        }
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { /* ... */ }         // the annotation is silently ignored here
}
```

`generate` ki call `this` pe hai, proxy pe nahi, toh koi transaction nahi (ya caller ki transaction, agar thi). Har report ka apna transaction mana tha, mila nahi. Fixes, preference order mein:

1. Method ko **doosre bean** mein le jao (`ReportGenerator.generate`), aur use inject karo. Sabse saaf.
2. **`TransactionTemplate`** se programmatic transaction (neeche).
3. Self-injection (`@Lazy` ke saath apna hi proxy inject karna) ya `AopContext.currentProxy()`. Kaam karta hai, par code smell.
4. AspectJ weaving mode (`@EnableTransactionManagement(mode = AdviceMode.ASPECTJ)`): proxy ki jagah bytecode weaving, self-invocation bhi pakda jaata hai. Setup heavy hai, rare.

### 2. Method visibility aur `final`

Proxy sirf un methods ko intercept kar sakta hai jinhe override kar sake. `private` methods kabhi nahi. Spring 6 se CGLIB proxies `protected` aur package-private methods pe bhi `@Transactional` honour karte hain, par `public` rakho toh doubt hi nahi. `final` method (ya `final` class, jaise Kotlin ki default classes bina plugin ke) CGLIB override nahi kar sakta: annotation **chupchaap ignore**. `static` methods pe bhi kuch nahi.

### 3. Exception catch karke nigal jaana

```java nocheck
@Transactional
public void transfer(long from, long to, BigDecimal amount) {
    try {
        accounts.debit(from, amount);
        accounts.credit(to, amount);          // throws
    } catch (Exception e) {
        log.error("transfer failed", e);      // swallowed: proxy sees a normal return -> COMMIT
    }
}
```

`debit` commit ho gaya, `credit` nahi: paisa gayab. Proxy ko exception dikha hi nahi. Catch karna hai toh rethrow karo, ya `TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()` call karo (programmatic, kam saaf). Aur agar `debit`/`credit` alag `@Transactional` (REQUIRED) beans hain jinhone exception phenka, toh rollback-only flag lag chuka hoga aur commit pe `UnexpectedRollbackException` aayega: confusing par kam se kam data safe.

### 4. `@Transactional` controllers pe

Technically chalta hai (controller bhi bean hai), par:

- Transaction (aur connection) request ke bade hisse tak khula: argument binding ke baad se response serialization tak (lazy loading Jackson mein bhi, OSIV jaisa effect).
- Business boundary HTTP layer mein aa gayi; wahi logic Kafka consumer ya scheduler se call karoge toh transaction nahi milega.
- Controller mein kai service calls ek transaction mein jodne ka matlab hai ki use case ka owner koi service nahi hai.

Rule: **transaction boundary service layer pe, ek use case = ek transactional service method.**

### 5. Lambi transactions connection pakde rehti hain

Transaction shuru hote hi connection pool se nikla, aur commit tak wapas nahi aata. Agar method ke andar CSV parsing, PDF generation, image resize ya `Thread.sleep(retryBackoff)` hai, toh connection beech ke saare time ke liye bandha hai. Pool 10 connections, 10 requests aisi aayi toh baaki sab `connectionTimeout` pe fail. Plus DB side pe locks aur MVCC snapshots lambe khule (PostgreSQL mein vacuum ruk jaata hai, long-running transaction ke peeche dead rows jamte hain).

Fix: **transaction chhoti rakho.** Pehle non-DB kaam (parsing, validation, computation) transaction ke bahar, phir ek chhota transactional method jo sirf DB writes kare.

### 6. Transaction ke andar remote API call

```java nocheck
@Transactional
public Order placeOrder(Cart cart) {
    Order order = orders.save(Order.pending(cart));
    PaymentResult r = paymentClient.charge(cart.total());     // 200 ms usually, 30 s when the gateway struggles
    order.markPaid(r.id());
    return order;
}
```

Problems:

- Gateway slow hua toh har request ka connection 30 s pakda: pool khatam, **jo endpoints payment se juda bhi nahi, woh bhi fail** (cascading failure).
- Charge **ho gaya**, phir commit fail hua (constraint, deadlock, timeout): customer ka paisa kata, order rollback. DB rollback remote charge ko undo nahi karta.
- Charge ka response timeout hua par charge asal mein ho gaya: retry pe double charge (idempotency key chahiye, [hld-17](#/topic/hld-17)).

Better structure: (1) chhota tx: order `PENDING` save karo, commit. (2) Bina tx: payment call (timeout + idempotency key ke saath, [hld-21](#/topic/hld-21)). (3) Chhota tx: order `PAID`/`FAILED` mark karo. Beech ke crash ke liye reconciliation job ya Saga ([hld-16](#/topic/hld-16)).

### 7. Doosra thread

`@Async`, `CompletableFuture`, `parallelStream()` ke andar DB call caller ki transaction mein nahi hai (ThreadLocal binding). Aur `@Async` method pe `@Transactional` lagao toh woh **naye thread pe naya transaction** chalata hai, caller ke rollback se independent.

### 8. Kai transaction managers

Do `DataSource` hain toh do transaction managers. `@Transactional` bina qualifier ke primary wala use karega. Doosre DB ke liye `@Transactional("ordersTxManager")` (ya `transactionManager = ...`). Do databases pe ek atomic transaction `@Transactional` se nahi milti; uske liye JTA/XA (rare, slow) ya Saga/outbox.

## `TransactionTemplate`: programmatic transactions

Jab transaction boundary method se chhoti chahiye, ya self-invocation se bachna hai, ya loop mein har item ka alag transaction chahiye:

```java nocheck
@Service
class ReportService {
    private final TransactionTemplate tx;
    private final TransactionTemplate newTx;

    ReportService(PlatformTransactionManager tm) {
        this.tx = new TransactionTemplate(tm);
        this.newTx = new TransactionTemplate(tm);
        this.newTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.newTx.setTimeout(10);
    }

    public void generateAll(List<Long> ids) {
        for (long id : ids) {
            try {
                newTx.executeWithoutResult(status -> generate(id));    // one transaction per report, no proxy needed
            } catch (RuntimeException e) {
                log.warn("report {} failed", id, e);                   // others continue
            }
        }
    }

    public Order placeOrder(Cart cart) {
        Order order = tx.execute(status -> orders.save(Order.pending(cart)));   // short tx 1
        PaymentResult r = paymentClient.charge(cart.total());                    // NO transaction
        return tx.execute(status -> {                                             // short tx 2
            Order o = orders.findById(order.getId()).orElseThrow();
            if (!r.ok()) { status.setRollbackOnly(); return o; }                  // explicit rollback
            o.markPaid(r.id());
            return o;
        });
    }
}
```

`TransactionTemplate` thread-safe hai (configuration immutable-ish rakho), ek bean bana ke reuse karo. Callback ke andar runtime exception = rollback; `status.setRollbackOnly()` se bina exception ke rollback.

## `@TransactionalEventListener` aur outbox

Common requirement: "order commit ho jaaye **tab** email bhejo / Kafka event publish karo." Normal `@EventListener` event publish hote hi (transaction ke beech) chalta hai: email chala gaya aur baad mein order rollback ho gaya. Iske liye:

```java nocheck
public record OrderPlaced(long orderId, String email) {}

@Service
class OrderService {
    private final ApplicationEventPublisher events;
    // ...
    @Transactional
    public Order place(Cart cart) {
        Order order = orders.save(Order.from(cart));
        events.publishEvent(new OrderPlaced(order.getId(), cart.email()));   // held until the tx completes
        return order;
    }
}

@Component
class OrderNotifications {
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)       // AFTER_COMMIT is the default
    public void onPlaced(OrderPlaced e) {
        mailer.sendConfirmation(e.email(), e.orderId());                      // runs only if the commit succeeded
    }
}
```

Phases: `BEFORE_COMMIT`, `AFTER_COMMIT` (default), `AFTER_ROLLBACK`, `AFTER_COMPLETION`. Agar publish ke waqt koi transaction active nahi hai, toh listener **chalega hi nahi** (event drop), jab tak `fallbackExecution = true` na ho.

Do gotchas:

- `AFTER_COMMIT` listener ke andar DB write karoge toh woh commit nahi hoga (original transaction commit ho chuki, resources abhi bhi bound hain par commit dobara nahi hota). Listener mein DB write chahiye toh `@Transactional(propagation = REQUIRES_NEW)` lagao. Spring 6.1+ isse enforce karta hai: `@TransactionalEventListener` pe `@Transactional` sirf `REQUIRES_NEW` ya `NOT_SUPPORTED` ke saath allowed hai.
- **Commit ke baad crash**: order commit hua, aur listener chalne se pehle pod restart ho gaya (ya Kafka down tha). Event hamesha ke liye gaya. Ye **dual-write problem** hai: DB aur broker do alag systems, ek atomic step mein dono nahi likh sakte.

Iska standard jawab **transactional outbox** hai ([hld-19](#/topic/hld-19)): event ko **usi DB transaction mein** ek `outbox` table mein row ki tarah likho. Order aur outbox row ek saath commit ya ek saath rollback. Phir ek alag relay process (scheduled poller jo `SELECT ... FOR UPDATE SKIP LOCKED` se rows uthata hai, [spring-10](#/topic/spring-10), ya CDC tool jaise Debezium) outbox se Kafka pe publish karta hai, at-least-once. Consumers idempotent hone chahiye. (Spring Modulith ka event publication registry isi idea ka ek ready-made version hai: listeners ki pending publications DB mein track karta hai.)

```java nocheck
@Transactional
public Order place(Cart cart) {
    Order order = orders.save(Order.from(cart));
    outbox.save(OutboxEvent.of("OrderPlaced", order.getId(), toJson(order)));   // same transaction, same commit
    return order;
}
```

## Production traps: "kya hoga?"

**Trap 1**: `@Transactional` method `IOException` phenkta hai, pehle 3 inserts ho chuke the. **Commit**: checked exception. `rollbackFor = Exception.class`.

**Trap 2**: Same class mein `REQUIRES_NEW` method call kiya. **Annotation ignore**, caller ki transaction mein chala. Alag bean ya `TransactionTemplate`.

**Trap 3**: Inner `REQUIRED` fail, outer ne catch karke return kiya. **`UnexpectedRollbackException`**, sab rollback.

**Trap 4**: Pool size 10, load pe har request outer + `REQUIRES_NEW` inner. **Pool deadlock**: sab outer connections pakad ke inner ka wait. Pool size ya design badlo.

**Trap 5**: Outer ne row update ki, inner `REQUIRES_NEW` same row update karta hai. **Lock wait**: inner outer ke lock pe atka, outer inner pe. Lock timeout tak hang.

**Trap 6**: `@Transactional(readOnly = true)` service method ke andar `entity.setX()` kiya. Hibernate flush MANUAL hai: **change DB mein nahi jaata** (aur PostgreSQL pe explicit write error deta). Read-only ka matlab read-only.

**Trap 7**: `@Transactional(timeout = 2)` ke andar 10 s ki HTTP call. **Timeout kuch nahi karta** jab tak koi JDBC statement deadline ke baad na chale. HTTP client pe apna timeout lagao.

**Trap 8**: Email `@EventListener` se bheja, transaction baad mein rollback. Customer ko confirmation mila, order exist nahi karta. `@TransactionalEventListener(AFTER_COMMIT)` ya outbox.

## Quick recap

- `@Transactional` = proxy + `TransactionInterceptor`: `getTransaction` → method → exception type dekh ke rollback/commit. Proxy se nahi guzra toh transaction nahi (self-invocation, private/final methods).
- `PlatformTransactionManager` (JPA, JDBC, JTA, Kafka) abstraction hai; transaction + `EntityManager` + connection `TransactionSynchronizationManager` ke ThreadLocals se thread pe bind. Doosre thread mein transaction nahi.
- Propagation: `REQUIRED` (join/create, default), `REQUIRES_NEW` (suspend + naya physical tx + naya connection), `NESTED` (savepoint, JDBC pe; JPA persistence context rollback nahi hota), `SUPPORTS`, `MANDATORY` (bina tx exception), `NOT_SUPPORTED` (suspend, bina tx), `NEVER` (tx ho toh exception).
- `REQUIRED` inner fail → rollback-only → outer commit pe `UnexpectedRollbackException`. `REQUIRES_NEW` ke dangers: pool deadlock, row-lock self-deadlock, outer ke uncommitted changes invisible.
- Isolation: anomalies dirty / non-repeatable / phantom / lost update / write skew. Spring `DEFAULT` = DB default (PostgreSQL READ COMMITTED, MySQL REPEATABLE READ). Isolation, `readOnly`, `timeout` sirf naye physical tx pe lagte hain; join karne wale inner ke ignore. Lost update ka fix locking hai.
- Rollback: runtime + Error pe; checked pe commit. `rollbackFor`/`noRollbackFor`. Catch karke nigla = commit. DB ke bahar ke side effects (email, Kafka, REST) rollback nahi hote.
- `readOnly`: Hibernate no dirty checking, JDBC read-only hint, replica routing possible. `timeout`: JDBC query timeout, thread interrupt nahi.
- Transactions chhoti: service layer pe, controllers pe nahi, remote calls aur heavy processing bahar. `TransactionTemplate` se fine-grained boundaries.
- `@TransactionalEventListener(AFTER_COMMIT)` side effects ko commit ke baad chalata hai, par crash pe event kho sakta hai: reliable publishing ke liye outbox ([hld-19](#/topic/hld-19)).

::: card
@q `@Transactional` andar se kaise kaam karta hai?
@a Spring bean ke around proxy banata hai jo `TransactionInterceptor` chalata hai. Call aane pe annotation ke attributes padhke `PlatformTransactionManager.getTransaction()` (propagation ke hisaab se begin/join/suspend), phir asli method, phir exception ho toh rollback rules dekh ke rollback ya commit, warna commit. Connection aur `EntityManager` ThreadLocal ke through thread se bind hote hain.
:::

::: card
@q `PlatformTransactionManager` kya hai aur kaunse implementations hain?
@a Spring ka transaction abstraction: `getTransaction`, `commit`, `rollback`. Implementations: `JpaTransactionManager` (JPA, Boot default), `DataSourceTransactionManager`/`JdbcTransactionManager` (JDBC), `JtaTransactionManager` (XA), `KafkaTransactionManager`; reactive ke liye `ReactiveTransactionManager`. Isse business code transaction technology se independent rehta hai.
:::

::: card
@q `REQUIRED` aur `REQUIRES_NEW` mein farak?
@a `REQUIRED` (default) existing transaction join karta hai, na ho toh naya; sab ek physical transaction share karte hain, toh ek fail = sab rollback. `REQUIRES_NEW` existing ko suspend karke naya physical transaction naye connection pe chalata hai, jo independently commit/rollback hota hai. Audit/failure log jo outer rollback ke baad bhi bache, uske liye `REQUIRES_NEW`.
:::

::: card
@q `UnexpectedRollbackException` kab aata hai?
@a Jab inner `REQUIRED` method ka runtime exception proxy se nikla aur usne shared transaction ko rollback-only mark kar diya, par outer ne exception catch karke normally return kiya. Outer commit karne jaata hai, flag dekh ke rollback karta hai, aur ye exception phenkta hai taaki caller ko commit ka bhram na ho.
:::

::: card
@q `REQUIRES_NEW` ke production risks kya hain?
@a (1) Har call ek extra connection leta hai: load pe saare threads outer connection pakad ke inner ka wait karein toh pool deadlock. (2) Outer ne jo row lock ki, inner use update kare toh inner outer ka wait, outer inner ka: self-deadlock lock timeout tak. (3) Inner ko outer ke uncommitted changes nahi dikhte. Kam use karo, pool size dhyaan se.
:::

::: card
@q `NESTED` propagation kya hai, aur JPA ke saath kya limitation hai?
@a Same physical transaction mein JDBC savepoint: inner fail → sirf savepoint tak rollback, outer chalu; inner success outer ke saath commit. Ek hi connection. JDBC transaction managers ke saath seedha chalta hai; JPA ke saath DB savepoint banta hai par Hibernate ka persistence context rollback nahi hota, toh memory mein stale changes reh jaate hain. JPA code mein bacho.
:::

::: card
@q `MANDATORY`, `NEVER`, `SUPPORTS`, `NOT_SUPPORTED` kab use karoge?
@a `MANDATORY`: method kabhi akele na chale, caller ki transaction zaroori (jaise `debit`), warna exception. `NEVER`: tx ke andar call hua toh exception (assertion, jaise remote-call wrappers). `SUPPORTS`: tx ho toh join, na ho toh bina tx (flexible read helpers). `NOT_SUPPORTED`: existing tx suspend karke bina tx chalao (lambi non-DB processing).
:::

::: card
@q Self-invocation mein `@Transactional` kyun kaam nahi karta, aur fix?
@a Transaction proxy ke andar shuru hoti hai; same class se `this.method()` call proxy ko bypass karke seedha target object pe jaati hai, toh annotation ignore. Fix: method ko alag bean mein le jao (best), `TransactionTemplate` use karo, self-injected proxy (`@Lazy`), ya AspectJ weaving mode.
:::

::: card
@q Default rollback rules kya hain?
@a `RuntimeException` aur `Error` pe rollback, checked exceptions pe commit. Checked pe bhi rollback chahiye toh `rollbackFor = Exception.class`; kisi runtime exception pe rollback nahi chahiye toh `noRollbackFor`. Rules exception hierarchy pe match hote hain. Aur sirf woh exception count hota hai jo proxy tak pahuncha; andar catch kiya toh commit.
:::

::: card
@q Isolation levels kaunse anomalies rokte hain?
@a READ UNCOMMITTED: kuch nahi. READ COMMITTED: dirty reads. REPEATABLE READ: dirty + non-repeatable reads (standard mein phantoms possible; MySQL/PostgreSQL MVCC mein practically snapshot). SERIALIZABLE: sab, write skew bhi. Spring `Isolation.DEFAULT` = DB default: PostgreSQL/Oracle READ COMMITTED, MySQL InnoDB REPEATABLE READ.
:::

::: card
@q Lost update kya hai aur kaise rokoge?
@a Do transactions ek hi value padhti hain, dono apne hisaab se naya value likhti hain, ek ka update gum. READ COMMITTED pe ye hota hai. Fix isolation badhana nahi, locking hai: optimistic `@Version` (conflict pe exception + retry) ya pessimistic `SELECT ... FOR UPDATE`, ya atomic SQL update (`set balance = balance + ?`).
:::

::: card
@q Inner method pe alag isolation ya `readOnly` diya, outer `REQUIRED` transaction mein call hua. Kya hoga?
@a Ignore. Isolation, read-only aur timeout sirf naya physical transaction shuru karte waqt apply hote hain; join karne wala inner outer ki settings mein chalta hai. `validateExistingTransaction = true` se mismatch pe error milta hai, warna chupchaap.
:::

::: card
@q `@Transactional(readOnly = true)` ke kya fayde hain?
@a Hibernate session flush mode MANUAL + read-only: snapshots nahi, dirty checking nahi, accidental writes flush nahi. JDBC connection read-only hint, jisse kuch DBs optimise karte hain aur PostgreSQL writes reject karta hai. Routing DataSource ke saath replica pe bhejna possible. Class pe `readOnly = true` aur write methods pe override common pattern hai.
:::

::: card
@q `@Transactional(timeout = 5)` exactly kya karta hai?
@a Naye transaction ki deadline set karta hai; Spring bacha hua time JDBC statements pe query timeout ki tarah lagata hai, aur deadline ke baad statement chalane pe `TransactionTimedOutException`. Thread interrupt nahi karta, toh transaction ke andar slow HTTP call ya sleep ko nahi rokta. HTTP clients pe alag timeouts chahiye.
:::

::: card
@q Transaction ke andar remote API call karna kyun bura hai?
@a Connection poori call tak pakda rehta hai: downstream slow hua toh pool khatam aur unrelated endpoints bhi fail. Remote side effect DB rollback se undo nahi hota: charge ho gaya, commit fail. Timeout pe retry double charge kar sakta hai. Structure: chhota tx (PENDING save) → bina tx remote call (timeout + idempotency key) → chhota tx (status update), aur reconciliation/Saga.
:::

::: card
@q `@Transactional` controller pe lagana theek hai?
@a Avoid. Transaction aur connection request ke bade hisse tak khule rehte hain (serialization mein lazy loading bhi), business boundary HTTP layer mein aa jaati hai, aur wahi logic Kafka/scheduler se chalega toh transaction nahi milega. Boundary service layer pe: ek use case = ek transactional service method.
:::

::: card
@q `TransactionTemplate` kab use karte ho?
@a Jab boundary method se chhoti chahiye (remote call ke pehle aur baad do chhote transactions), loop mein har item ka alag transaction, self-invocation se bachna, ya runtime pe propagation/timeout decide karna ho. `execute(status -> ...)`, exception pe rollback, ya `status.setRollbackOnly()`. Thread-safe hai, bean bana ke reuse karo.
:::

::: card
@q `@TransactionalEventListener` kya hai aur iski limitation kya hai?
@a Event ko transaction phase se baandhta hai; default `AFTER_COMMIT`, toh email/Kafka publish sirf successful commit ke baad. Active transaction na ho toh event drop (jab tak `fallbackExecution = true`). Listener mein DB write ke liye `REQUIRES_NEW` chahiye. Limitation: commit ke baad aur listener se pehle crash hua toh event hamesha ke liye gaya (dual write); reliable publishing ke liye transactional outbox.
:::

::: card
@q Transactional outbox pattern Spring app mein kaise lagaoge?
@a Business change aur ek `outbox` row (event payload) **same** `@Transactional` method mein save karo, toh dono atomic. Alag relay (scheduled poller `FOR UPDATE SKIP LOCKED` ke saath, ya Debezium jaisa CDC) outbox rows Kafka pe publish karke mark/delete karta hai. Delivery at-least-once hai, toh consumers idempotent. Dual-write problem solve.
:::

::: quiz
@q `placeOrder` (`REQUIRED`) ne `audit` (`REQUIRED`, alag bean) call kiya; `audit` ne `RuntimeException` phenka, `placeOrder` ne catch karke normally return kiya. Kya hoga?
@options
- Order commit, audit rollback
- Sab commit
- Sab rollback, aur caller ko `UnexpectedRollbackException`
- Sirf audit commit
@answer 3
@explain Dono ek physical transaction share karte hain. Inner ke exception ne use rollback-only mark kiya; outer ke commit pe rollback hota hai aur `UnexpectedRollbackException` phenka jaata hai.
:::

::: quiz
@q Upar wale case mein `audit` ko `REQUIRES_NEW` kar diya (alag bean). Ab kya hoga?
@options
- Audit apne transaction mein rollback, order commit
- Dono rollback
- Dono commit
- Audit commit, order rollback
@answer 1
@explain `REQUIRES_NEW` outer ko suspend karke alag physical transaction chalata hai. Inner fail hoke akela rollback hota hai; outer ne exception catch kiya, toh outer commit hota hai.
:::

::: quiz
@q Same class ke andar `public void runAll()` (koi annotation nahi) `this.generate(id)` call karta hai, jis pe `@Transactional(propagation = REQUIRES_NEW)` hai. Kya hoga?
@options
- Har `generate` ka naya transaction
- Annotation ignore, `generate` bina transaction ke chalega
- Startup error
- Ek transaction saare `generate` calls ke liye
@answer 2
@explain Self-invocation proxy ko bypass karti hai; `TransactionInterceptor` chalta hi nahi. `runAll` pe bhi transaction nahi hai, toh `generate` bina transaction ke chalta hai.
:::

::: quiz
@q `@Transactional` method mein 3 rows insert hui, phir `IOException` (checked) phenka gaya aur method se bahar nikla. Default behaviour?
@options
- Rollback
- Commit, kyunki default rollback sirf `RuntimeException`/`Error` pe hai
- Transaction open reh jaati hai
- `UnexpectedRollbackException`
@answer 2
@explain Default rollback rule checked exceptions pe commit karta hai. Checked pe rollback ke liye `rollbackFor = Exception.class` chahiye.
:::

::: quiz
@q Pool size 10 hai. Har request ek `REQUIRED` outer transaction mein ek `REQUIRES_NEW` inner method call karti hai. 10+ concurrent requests aane pe kya risk hai?
@options
- Koi risk nahi, inner outer ka connection reuse karta hai
- Pool deadlock: saare 10 connections outer transactions ke paas, inner ke liye connection kabhi free nahi, timeout
- Inner transactions automatically NESTED ban jaati hain
- Sirf isolation level gir jaata hai
@answer 2
@explain `REQUIRES_NEW` naya connection maangta hai jabki outer ka connection held hai. Sab threads outer pakad ke inner ka wait karein toh koi aage nahi badhta, `connectionTimeout` pe fail.
:::

::: quiz
@q Outer transaction `READ_COMMITTED` pe hai, aur woh inner method call karta hai jis pe `@Transactional(isolation = SERIALIZABLE)` (propagation `REQUIRED`). Inner kis isolation pe chalega?
@options
- SERIALIZABLE
- READ_COMMITTED, kyunki inner existing transaction join karta hai aur uski settings ignore hoti hain
- Spring error deta hai hamesha
- DB default
@answer 2
@explain Isolation sirf naye physical transaction pe lagti hai. Join karne wale inner ki isolation by default chupchaap ignore hoti hai (`validateExistingTransaction` on ho toh error).
:::

::: quiz
@q `@Transactional(timeout = 3)` method ke andar ek 10 second ki REST call hai aur uske baad koi DB call nahi. Kya hoga?
@options
- 3 second pe thread interrupt hoke exception
- REST call poore 10 second chalegi; Spring ka timeout JDBC statements pe lagta hai, thread interrupt nahi karta
- REST client ka timeout 3 second ho jaata hai
- Transaction 3 second pe commit ho jaati hai
@answer 2
@explain Transaction timeout JDBC query timeouts aur deadline checks se kaam karta hai. Non-JDBC kaam ko nahi rokta. HTTP client pe apna timeout lagao, aur remote calls transaction ke bahar rakho.
:::

::: quiz
@q Order save hone ke baad confirmation email sirf successful commit pe bhejna hai, aur event loss tolerate nahi hai. Sabse robust approach?
@options
- Transaction ke andar seedha email bhejo
- `@EventListener` se email
- Same transaction mein outbox row likho, alag relay process email/event bheje
- `@Async` method se email
@answer 3
@explain `@TransactionalEventListener(AFTER_COMMIT)` commit ke baad chalata hai par crash pe event kho sakta hai. Outbox row business data ke saath atomically commit hoti hai, aur relay at-least-once deliver karta hai.
:::

::: quiz
@q Kaunsa method `@Transactional` hone ke bawajood (CGLIB proxy, bahar se call) transaction mein NAHI chalega?
@options
- `public` method
- `protected` method (Spring 6+)
- `private` method
- Package-private method (Spring 6+)
@answer 3
@explain Proxy sirf override ho sakne wale methods intercept karta hai. `private` (aur `final`, `static`) kabhi nahi. Spring 6+ mein CGLIB proxies `protected` aur package-private methods bhi handle karte hain.
:::

::: quiz
@q `@Transactional(readOnly = true)` service method mein managed entity pe `setName("x")` kiya, koi exception nahi. Hibernate + Spring setup mein kya hoga?
@options
- UPDATE commit pe chalega
- Change flush nahi hoga, DB mein nahi jaayega
- Turant exception
- Sirf second-level cache update hoga
@answer 2
@explain Read-only transaction mein Spring Hibernate session ko flush mode MANUAL aur read-only kar deta hai, toh dirty checking/flush nahi hota. Write karna hai toh write transaction use karo.
:::
