# JPA/Hibernate: persistence context, lazy/eager, N+1

Spring Data JPA itna aasaan bana deta hai ki `orderRepository.findAll()` likho aur kaam ho jaata hai. Problem tab aati hai jab production mein ek endpoint 1 query ki jagah 201 queries chalata hai, ya `LazyInitializationException` aata hai, ya entity change kiya aur `save()` call nahi kiya phir bhi DB update ho gaya, ya `save()` call kiya aur INSERT se pehle ek fazool SELECT chal gaya. In sabka jawab ek hi concept mein hai: **persistence context**. Is chapter mein: entity ke chaar states, persistence context as first-level cache, dirty checking aur flush, `persist` vs `merge` vs Spring Data ka `save`, LAZY vs EAGER defaults, `LazyInitializationException` aur open-in-view (aur use band kyun karna chahiye), **N+1 ko pakadna aur theek karna** (JOIN FETCH, `@EntityGraph`, batch fetching, DTO projections), fetch join ke saath pagination ka trap, second-level cache, entities ke `equals`/`hashCode`, ID generation (aur `IDENTITY` batching kyun tod deta hai), aur Hibernate 7 ke notes.

Boot 4 Jakarta EE 11 pe hai, matlab **Jakarta Persistence 3.2** aur default provider **Hibernate ORM 7.x**. Annotations `jakarta.persistence.*` package mein hain (`javax.*` Boot 3 se hi gaya).

## Persistence context: ek map jo sab kuch samjhata hai

JPA ka `EntityManager` (Hibernate mein `Session`) apne andar ek **persistence context** rakhta hai. Simple model: ek map `(entity type, id) → Java object`, plus har object ka "load hote waqt ka snapshot".

Isse teen guarantees milti hain:

1. **First-level cache**: ek persistence context mein `find(Order.class, 1)` doosri baar DB nahi jaata.
2. **Identity guarantee**: ek DB row ke liye ek hi Java instance. `find(1) == find(1)` → `true`. Isliye ek transaction ke andar do jagah se same order load karo aur ek jagah change karo, doosri jagah bhi dikhega.
3. **Dirty checking**: transaction commit hone se pehle Hibernate har managed entity ko uske snapshot se compare karta hai, aur jo badla uska `UPDATE` khud likhta hai. **`save()` call karne ki zaroorat nahi.**

Spring mein persistence context ka scope: by default **transaction-scoped**. `@Transactional` method shuru → naya persistence context (aur DB connection) current thread se bind; method khatam → flush, commit, persistence context band. Tumhare repository mein inject hua `EntityManager` asal mein ek **shared proxy** hai jo har call pe current thread ka persistence context dhoondhta hai. (Open-in-view on ho toh scope poori HTTP request ho jaata hai; neeche detail.)

::: interview
"First-level cache aur second-level cache mein farak?" First-level = persistence context, ek `EntityManager`/transaction tak, hamesha on, band nahi kar sakte, identity guarantee deta hai. Second-level = `EntityManagerFactory`/`SessionFactory` level, saari transactions ke beech shared, optional, provider chahiye (JCache/Ehcache, Infinispan...), aur sirf entity data (dehydrated state) cache karta hai, objects nahi.
:::

### First-level cache ki limits

- **Sirf `find()`/`getReferenceById()` id se** cache use karte hain. JPQL/Criteria query (`findByStatus(...)`, `findAll()`) **hamesha DB jaati hai**. Par result rows ko phir persistence context ke against resolve kiya jaata hai: agar wo entity pehle se managed hai, toh **purana in-memory instance** milta hai, DB ki nayi values nahi (unflushed local changes bachane ke liye). Matlab ek lambi transaction mein doosri transaction ke changes tumhe dikhenge nahi, jab tak `refresh()` na karo.
- **Memory**: batch job mein ek transaction ke andar 10 lakh rows load ki toh sab persistence context mein rahenge (plus snapshots): `OutOfMemoryError` aur har flush pe 10 lakh entities ka dirty check. Fix: chunks mein process karo, har chunk ke baad `flush()` + `clear()`, ya `StatelessSession`, ya plain JDBC.

## Entity ke chaar states

```mermaid
stateDiagram-v2
    [*] --> Transient: new Order()
    Transient --> Managed: persist()
    Managed --> Detached: close() / clear() / detach() / tx ends
    Detached --> Managed: merge() returns a managed copy
    Managed --> Removed: remove()
    Removed --> Managed: persist()
    Removed --> [*]: flush deletes the row
    Managed --> Managed: find() / query result
```

| State | Matlab | Changes ka kya hota hai |
|---|---|---|
| **Transient** (new) | `new Order()`, persistence context ko pata hi nahi, DB mein row nahi | Kuch nahi |
| **Managed** (persistent) | Persistence context mein hai, snapshot ke saath | Flush pe auto `UPDATE` (dirty checking) |
| **Detached** | Pehle managed tha, ab context band ho gaya (transaction khatam, `clear`, `detach`) | **Ignore**. `merge()` karna padega |
| **Removed** | `remove()` kiya, abhi bhi context mein, flush pe `DELETE` | Flush pe row delete |

Spring app mein sabse common detached entity: service method (transaction) ne entity return ki, ab controller ke paas hai. Controller mein `order.setStatus(...)` kiya toh DB tak kabhi nahi jaayega. Aur lazy field touch kiya toh `LazyInitializationException`.

## Dirty checking aur flush

**Flush** = persistence context ke pending changes ko SQL statements bana ke DB ko bhejna (transaction abhi commit nahi hoti). Hibernate flush pe roughly ye order follow karta hai: **inserts → updates → collection changes → deletes**. Isliye ek hi transaction mein "unique email wala user delete karo, phir same email se naya insert karo" unique constraint violation de sakta hai: INSERT pehle chala. (Fix: beech mein explicit `flush()`.)

Flush kab hota hai (`FlushModeType.AUTO`, default):

1. **Commit se pehle**, hamesha.
2. **Query se pehle**, jab pending changes us query ke result ko affect kar sakte hon (Hibernate tables dekh ke decide karta hai; native SQL queries pe woh conservative hota hai). Taaki tumhari query tumhare apne unflushed changes dekh sake.
3. Explicit `entityManager.flush()` / `repository.saveAndFlush()`.

`FlushModeType.COMMIT` sirf commit pe flush karta hai. Hibernate ke apne modes mein `MANUAL` bhi hai (sirf explicit flush pe), jo Spring `@Transactional(readOnly = true)` ke saath Hibernate session pe lagata hai, aur saath mein session ko read-only mark karta hai: **snapshots nahi bante, dirty checking nahi hoti**. Read-heavy endpoints pe ye memory aur CPU dono bachata hai ([spring-09](#/topic/spring-09)).

Dirty checking kaise hota hai: load ke waqt Hibernate har entity ki state ka ek array copy rakhta hai (`loadedState`). Flush pe har managed entity ki current values us array se compare hoti hain. Badla toh `UPDATE`. Default `UPDATE` **saare columns** set karta hai (statement pehle se bana ke cache hota hai, JDBC batching ke liye achha); sirf badle columns chahiye toh entity pe Hibernate ka `@DynamicUpdate`. Bytecode enhancement se Hibernate setters pe hi dirty fields track kar sakta hai, compare ki zaroorat nahi, par ye build plugin se aata hai aur zyada teams default hi use karti hain.

::: warn
Dirty checking ka ulta asar: transaction ke andar kisi entity ko **sirf display ke liye** badla (jaise `user.setEmail(mask(user.getEmail()))` response se pehle), toh commit pe masked email DB mein save ho jaayega. Managed entity pe "temporary" change jaisa kuch nahi hota. DTO mein map karke wahan badlo.
:::

## Simulation: identity map + dirty checking

Neeche plain Java mein ek toy persistence context hai: identity map (first-level cache), har entity ka snapshot, `persist` jo SEQUENCE se id leta hai par INSERT flush tak rokta hai, flush pe dirty checking, detached entity jiska change ignore hota hai, aur `merge` jo **naya managed copy** lautata hai. Har "SQL" print hota hai, toh dekh sakte ho kaunsa call DB tak gaya.

```java run
import java.util.*;

// A toy JPA-style entity: mutable, with an id and a state snapshot for dirty checking
class Order {
    Long id;
    String status;
    int total;

    Order(Long id, String status, int total) { this.id = id; this.status = status; this.total = total; }

    Map<String, Object> state() {                       // column -> value, in a fixed order
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", status);
        m.put("total", total);
        return m;
    }
}

// The "database": one table, and a log of every SQL statement sent to it
class Database {
    final Map<Long, Map<String, Object>> orders = new TreeMap<>();
    int statements = 0;
    private long sequence = 100;

    void sql(String s) { statements++; System.out.println("  SQL> " + s); }
    long nextId() { sql("select nextval('orders_seq')"); return ++sequence; }
}

// A toy persistence context (the heart of an EntityManager / Hibernate Session)
class PersistenceContext {
    private final Database db;
    private final Map<Long, Order> identityMap = new LinkedHashMap<>();          // first-level cache
    private final Map<Long, Map<String, Object>> snapshots = new HashMap<>();   // state as loaded
    private final List<Order> toInsert = new ArrayList<>();
    private final List<Order> toDelete = new ArrayList<>();

    PersistenceContext(Database db) { this.db = db; }

    Order find(long id) {
        Order cached = identityMap.get(id);
        if (cached != null) return cached;                                      // no SQL: same instance
        db.sql("select * from orders where id = " + id);
        Map<String, Object> row = db.orders.get(id);
        if (row == null) return null;
        Order o = new Order(id, (String) row.get("status"), (Integer) row.get("total"));
        manage(o);
        return o;
    }

    void persist(Order o) {
        o.id = db.nextId();                         // SEQUENCE: id known now, INSERT can wait for flush
        identityMap.put(o.id, o);
        toInsert.add(o);
    }

    void remove(Order o) { toDelete.add(o); }

    Order merge(Order detached) {
        Order managed = find(detached.id);          // load (or reuse) the managed copy ...
        managed.status = detached.status;           // ... and copy the detached state onto it
        managed.total = detached.total;
        return managed;                             // the argument itself stays detached
    }

    boolean contains(Order o) { return identityMap.get(o.id) == o; }

    void flush() {                                  // Hibernate order: inserts, updates, deletes
        for (Order o : toInsert) {
            db.sql("insert into orders (id, status, total) values (" + o.id + ", '" + o.status + "', " + o.total + ")");
            db.orders.put(o.id, o.state());
            snapshots.put(o.id, o.state());
        }
        toInsert.clear();
        for (Order o : identityMap.values()) {      // dirty checking: compare with the snapshot
            if (toDelete.contains(o) || !snapshots.containsKey(o.id)) continue;
            Map<String, Object> before = snapshots.get(o.id), now = o.state();
            if (!before.equals(now)) {
                db.sql("update orders set status = '" + o.status + "', total = " + o.total + " where id = " + o.id);
                db.orders.put(o.id, now);
                snapshots.put(o.id, now);
            }
        }
        for (Order o : toDelete) {
            db.sql("delete from orders where id = " + o.id);
            db.orders.remove(o.id);
            identityMap.remove(o.id);
        }
        toDelete.clear();
    }

    void close() { identityMap.clear(); snapshots.clear(); }   // every managed entity becomes detached

    private void manage(Order o) {
        identityMap.put(o.id, o);
        snapshots.put(o.id, o.state());
    }
}

public class Main {
    public static void main(String[] args) {
        Database db = new Database();
        db.orders.put(1L, new Order(1L, "PLACED", 500).state());
        db.orders.put(2L, new Order(2L, "PLACED", 900).state());

        System.out.println("1) find twice in one persistence context");
        PersistenceContext pc = new PersistenceContext(db);
        Order a = pc.find(1);
        Order b = pc.find(1);
        System.out.println("  same instance? " + (a == b));

        System.out.println("2) change a managed entity, never call save()");
        a.status = "PAID";
        pc.find(2);                                  // loaded but not changed
        pc.flush();                                  // what commit does first
        pc.close();

        System.out.println("3) persist a new order");
        pc = new PersistenceContext(db);
        Order fresh = new Order(null, "PLACED", 250);
        pc.persist(fresh);
        System.out.println("  id after persist = " + fresh.id + ", rows in table = " + db.orders.size());
        pc.flush();
        System.out.println("  rows after flush = " + db.orders.size());
        pc.close();

        System.out.println("4) detached entity: changes are ignored until merge");
        Order detached = fresh;                      // its persistence context is closed
        detached.total = 300;
        pc = new PersistenceContext(db);
        pc.flush();
        System.out.println("  db total for " + detached.id + " = " + db.orders.get(detached.id).get("total"));
        Order merged = pc.merge(detached);
        System.out.println("  merged == detached? " + (merged == detached) + ", detached managed? " + pc.contains(detached));
        pc.flush();
        System.out.println("  db total for " + detached.id + " = " + db.orders.get(detached.id).get("total"));

        System.out.println("5) remove");
        pc.remove(pc.find(2));
        pc.flush();
        System.out.println("  rows = " + db.orders.keySet());
        System.out.println("total SQL statements: " + db.statements);
    }
}
```

```output
1) find twice in one persistence context
  SQL> select * from orders where id = 1
  same instance? true
2) change a managed entity, never call save()
  SQL> select * from orders where id = 2
  SQL> update orders set status = 'PAID', total = 500 where id = 1
3) persist a new order
  SQL> select nextval('orders_seq')
  id after persist = 101, rows in table = 2
  SQL> insert into orders (id, status, total) values (101, 'PLACED', 250)
  rows after flush = 3
4) detached entity: changes are ignored until merge
  db total for 101 = 250
  SQL> select * from orders where id = 101
  merged == detached? false, detached managed? false
  SQL> update orders set status = 'PLACED', total = 300 where id = 101
  db total for 101 = 300
5) remove
  SQL> select * from orders where id = 2
  SQL> delete from orders where id = 2
  rows = [1, 101]
total SQL statements: 9
```

Output padho:

- Step 1: do `find(1)`, SQL ek. Doosra cache se, same instance.
- Step 2: `a.status = "PAID"` ke baad koi `save()` nahi, phir bhi flush pe `UPDATE`. Order 2 load hua par badla nahi, toh uska koi UPDATE nahi. Real Hibernate bhi saare columns set karta hai (default), isliye `total = 500` bhi statement mein hai.
- Step 3: SEQUENCE se id **persist pe hi** mil gayi (`101`), par row flush pe gayi. Isi delay ki wajah se Hibernate inserts ko JDBC batch kar sakta hai. `IDENTITY` mein ye possible nahi (aage dekhenge).
- Step 4: detached instance badla, naye context ka flush kuch nahi karta. `merge` ne SELECT karke managed copy banayi, state copy ki, aur **wahi copy** return ki; argument detached hi raha.

## `persist` vs `merge` vs Spring Data `save`

| Method | Input | Kya karta hai | Return |
|---|---|---|---|
| `persist(e)` | Transient entity | `e` ko managed banata hai; INSERT flush pe (ya turant, IDENTITY mein) | `void`, `e` khud managed |
| `merge(e)` | Detached (ya transient) | Managed copy dhoondhta/load karta hai (SELECT), `e` ki state copy karta hai; transient ho toh naya managed copy | **Managed copy**; `e` detached hi rehta hai |
| `remove(e)` | Managed entity | Removed mark; DELETE flush pe | `void` |
| `find(Class, id)` | id | Cache, warna SELECT | Managed entity ya `null` |
| `getReference(Class, id)` | id | **Proxy, bina SELECT** (pehli non-id access pe load) | Proxy |

`persist` detached entity pe → `EntityExistsException` / "detached entity passed to persist". `merge` ka sabse common bug:

```java nocheck
Order detached = ...;
entityManager.merge(detached);
detached.setStatus(PAID);          // BUG: changing the detached copy, not the managed one
// fix: Order managed = entityManager.merge(detached); managed.setStatus(PAID);
```

**Spring Data `save()`** (`SimpleJpaRepository`) basically ye hai:

```java nocheck
@Transactional
public <S extends T> S save(S entity) {
    if (entityInformation.isNew(entity)) {
        entityManager.persist(entity);
        return entity;
    } else {
        return entityManager.merge(entity);
    }
}
```

`isNew()` default: agar wrapper type (`Long`/`Integer`) ka `@Version` field hai toh uska `null` hona; warna id ka `null` hona (primitive id ho toh `0`). Isse do classic traps:

1. **Assigned ids** (UUID constructor mein khud set, ya business key id): id kabhi null nahi, toh `isNew()` false, toh `merge`, toh **INSERT se pehle ek SELECT** (merge ko pata karna hai row hai ya nahi). Bulk inserts mein queries double. Fix: entity mein `Persistable<ID>` implement karo (`isNew()` khud batao, jaise `@PostPersist`/`@PostLoad` pe flag), ya ek `@Version` field rakho (new entity pe null).
2. **Managed entity pe `save()`** (transaction ke andar `find` kiya, badla, phir `save`): kaam chal jaata hai, par faltu hai. Managed entity pe `merge` lagbhag no-op hai; dirty checking waise bhi karega. Code readers ko ye galat signal deta hai ki "save nahi kiya toh update nahi hoga".

`saveAll` bhi loop mein `save` hi hai; batching chahiye toh `hibernate.jdbc.batch_size` set karo (aur IDs IDENTITY nahi honi chahiye).

### Owning side: kaunsa side save hota hai?

Bidirectional relation mein sirf **owning side** (jis side `@JoinColumn` hai, aam taur pe `@ManyToOne`) DB mein foreign key likhta hai. `@OneToMany(mappedBy = "order")` inverse side hai: sirf `order.getItems().add(item)` kiya aur `item.setOrder(order)` nahi, toh FK null jaayega. Dono sides sync rakhne ke liye helper methods banao:

```java nocheck
@Entity
public class PurchaseOrder {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE)
    private Long id;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderItem> items = new ArrayList<>();

    public void addItem(OrderItem item) {          // keep both sides in sync
        items.add(item);
        item.setOrder(this);
    }

    public void removeItem(OrderItem item) {
        items.remove(item);
        item.setOrder(null);                       // orphanRemoval -> DELETE on flush
    }
}
```

`cascade = ALL` sirf parent-child (composition) pe lagao, jahan child ka parent ke bina koi matlab nahi. `@ManyToOne` pe cascade (jaise `OrderItem → Product` pe `CascadeType.REMOVE`) disaster hai: ek item delete hua toh product bhi.

## LAZY vs EAGER

Har association ka fetch type batata hai ki related entity **kab** load ho. JPA ke defaults:

| Mapping | Default fetch | Recommended |
|---|---|---|
| `@ManyToOne` | **EAGER** | `fetch = FetchType.LAZY` |
| `@OneToOne` | **EAGER** | `LAZY` (inverse side pe lazy hamesha kaam nahi karta, neeche note) |
| `@OneToMany` | LAZY | LAZY |
| `@ManyToMany` | LAZY | LAZY |
| `@ElementCollection` | LAZY | LAZY |
| `@Basic` fields | EAGER | EAGER |

Rule: **sab associations LAZY rakho, aur har use case pe query level pe decide karo ki kya chahiye** (JOIN FETCH, entity graph). EAGER mapping level pe ek global decision hai jo har query pe lagta hai, aur baad mein query level pe "lazy kar do" bolne ka koi raasta nahi. Aur EAGER se N+1 jaata nahi (neeche dekhenge).

LAZY kaise kaam karta hai:

- **`*ToOne`**: Hibernate field mein real `Customer` ki jagah ek **proxy** (runtime-generated subclass) daalta hai, jisme sirf id hai. Pehli baar `customer.getName()` call hua toh proxy SELECT chala ke khud ko initialize karta hai. (Isliye entity class `final` nahi ho sakti.)
- **Collections**: Hibernate apni collection wrapper class (`PersistentBag`, `PersistentSet`) daalta hai. Pehli `size()`/iteration pe SELECT.
- Dono ko initialize karne ke liye **open persistence context** chahiye. Wo band ho gaya toh exception.

::: note
`@OneToOne` ke inverse (`mappedBy`) side pe Hibernate lazy proxy nahi bana sakta (bina bytecode enhancement ke), kyunki use pata hi nahi ki related row hai ya nahi, toh null ya proxy decide karne ke liye query karni padti hai. Isliye one-to-one ke liye `@MapsId` (child ka primary key = parent ka id) common recommendation hai: child ko parent ke id se seedha `find` kar sakte ho, aur association owning side pe hi rehta hai.
:::

`getReferenceById(id)` (Spring Data) / `getReference` ka use: sirf foreign key set karna hai toh pura entity load mat karo.

```java nocheck
OrderItem item = new OrderItem();
item.setProduct(productRepository.getReferenceById(productId));   // proxy, no SELECT
item.setOrder(order);
itemRepository.save(item);                                        // INSERT uses product_id directly
```

## `LazyInitializationException` aur open-in-view

```text
org.hibernate.LazyInitializationException: could not initialize proxy [com.acme.Customer#7] - no Session
```

Matlab: lazy proxy/collection ko us waqt touch kiya jab uska persistence context band ho chuka tha. Typical jagahein:

- Controller mein service se entity li (transaction khatam), phir `order.getCustomer().getName()`.
- Jackson entity serialize kar raha hai aur lazy collection pe pahuncha.
- `@Async` / doosre thread mein entity pass ki.
- Entity ko cache (Redis/Caffeine) mein daala aur baad mein lazy field padha.

Galat fixes jo log karte hain: association ko EAGER kar dena (har query pe extra data, N+1 badhega), `hibernate.enable_lazy_load_no_trans=true` (har lazy access pe naya temporary session aur connection: chupa hua N+1, anti-pattern), ya OSIV pe bharosa.

**Sahi fix**: service layer (transaction ke andar) use-case ke liye zaroori data fetch karo (JOIN FETCH / entity graph), aur bahar **DTO** bhejo. Controller tak entity aaye hi nahi.

### Open Session In View (OSIV)

Boot mein `spring.jpa.open-in-view` ka default **`true`** hai. Ye ek web interceptor (`OpenEntityManagerInViewInterceptor`) register karta hai jo **request ke shuru mein** `EntityManager` khol deta hai aur **response ke baad** band karta hai. Isliye controller/Jackson mein lazy loading "kaam karti hai", aur isi wajah se Boot startup pe warning deta hai:

```text
spring.jpa.open-in-view is enabled by default. Therefore, database queries may be performed during view rendering.
Explicitly configure spring.jpa.open-in-view to disable this warning
```

Band kyun karna chahiye:

| Problem | Detail |
|---|---|
| **Connection hold** | Pehli DB access ke baad JDBC connection aam taur pe request ke end tak pakda rehta hai: slow downstream HTTP call, JSON serialization, sab ke dauraan. Pool (default 10) jaldi khatam |
| **Chhupa hua N+1** | Jackson serialization ke dauraan lazy loads: queries controller/view layer mein, service ko pata hi nahi |
| **Transaction ke bahar queries** | Ye lazy loads kisi transaction mein nahi hote (auto-commit mode), alag-alag statements, consistency guarantee nahi |
| **Layering tootna** | Data access ka decision service se nikal ke serialization tak pahunch gaya |

```properties
spring.jpa.open-in-view=false
```

Band karne ke baad jo `LazyInitializationException` aayein, woh asal mein **pehle se maujood design bugs** hain jo ab dikh rahe hain. Har ek ko service layer mein sahi fetch se theek karo.

## N+1: pehchaano aur theek karo

N+1 sabse mehnga aur sabse common JPA bug hai. Setup:

```java nocheck
@Entity
public class PurchaseOrder {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE) Long id;
    @ManyToOne(fetch = FetchType.LAZY) Customer customer;
    @OneToMany(mappedBy = "order") List<OrderItem> items = new ArrayList<>();
    // ...
}

// service
List<PurchaseOrder> orders = orderRepository.findByStatus(Status.PLACED);   // 1 query: 200 orders
for (PurchaseOrder o : orders) {
    dto.add(new OrderRow(o.getId(), o.getCustomer().getName()));             // +1 query PER order
}
```

```sql
select o.* from purchase_order o where o.status = 'PLACED';     -- 1
select c.* from customer c where c.id = 17;                     -- N times, one per distinct customer
select c.* from customer c where c.id = 23;
...
```

200 orders = 201 queries (jitne distinct customers, utne). Local pe 5 orders ke saath 6 queries, koi notice nahi karta; production mein har query ~1 ms network round trip, toh 200 ms sirf round trips mein. Aur items bhi touch kiye toh 401.

### EAGER se N+1 nahi jaata

Log sochte hain `@ManyToOne(fetch = EAGER)` se ek JOIN ho jaayega. `find(id)` pe Hibernate join karta bhi hai. Par **JPQL query** (`findByStatus` jaisi Spring Data derived queries bhi JPQL hain) apni JPQL follow karti hai, aur EAGER association ko query ke **baad** alag secondary SELECTs se load karta hai: N+1 phir bhi, bas ab hamesha hoga, chahe customer chahiye ya nahi.

### Pakadna kaise

| Tareeka | Kaise |
|---|---|
| SQL log (dev) | `logging.level.org.hibernate.SQL=DEBUG` (+ `org.hibernate.orm.jdbc.bind=TRACE` bind values ke liye). `spring.jpa.show-sql` stdout pe likhta hai, logger se behtar nahi |
| Hibernate statistics | `spring.jpa.properties.hibernate.generate_statistics=true` → har session ke end pe "N JDBC statements executed" |
| Tests mein query count assert | `datasource-proxy` ya similar libraries se "is endpoint pe max 3 queries" assert karo: N+1 regression CI mein pakda jaata hai |
| Production | APM / distributed tracing (har JDBC call ek span, [spring-14](#/topic/spring-14)), DB ke slow/top query stats (same query hazaaron baar) |

### Fix 1: JOIN FETCH

```java nocheck
public interface OrderRepository extends JpaRepository<PurchaseOrder, Long> {
    @Query("select o from PurchaseOrder o join fetch o.customer where o.status = :status")
    List<PurchaseOrder> findWithCustomerByStatus(@Param("status") Status status);
}
```

Ek SQL join, customers usi query mein initialize. `*ToOne` ke liye ye seedha aur best hai. Collections (`join fetch o.items`) ke liye bhi chalta hai, par har order har item ke saath repeat hoga (row multiplication). Hibernate 6+ root entities ko automatically de-duplicate kar deta hai, toh purana `select distinct` trick ab zaroori nahi.

**Do bags ek saath fetch nahi**: `join fetch o.items join fetch o.payments` jahan dono `List` hain → `MultipleBagFetchException`. Aur `Set` bana ke chala bhi diya toh **Cartesian product**: 50 items × 20 payments = 1,000 rows per order. Fix: ek collection JOIN FETCH se, doosri alag query ya batch fetching se.

### Fix 2: `@EntityGraph`

Same kaam, bina JPQL likhe, derived queries ke saath:

```java nocheck
public interface OrderRepository extends JpaRepository<PurchaseOrder, Long> {
    @EntityGraph(attributePaths = { "customer", "items" })
    List<PurchaseOrder> findByStatus(Status status);

    @EntityGraph(attributePaths = "customer")
    Optional<PurchaseOrder> findWithCustomerById(Long id);
}
```

`attributePaths` waale associations is query mein fetch (join) ho jaate hain. Entity class pe `@NamedEntityGraph` bhi define kar sakte ho. Fayda: ek hi repository method ke variants bina JPQL duplicate kiye. JOIN FETCH ke saare caveats (collections + pagination, multiple bags) yahan bhi lagte hain.

### Fix 3: batch fetching

Lazy rakho, par N queries ki jagah `IN` queries:

```properties
spring.jpa.properties.hibernate.default_batch_fetch_size=50
```

Ab pehli baar jab kisi uninitialized customer proxy ko touch karoge, Hibernate persistence context mein pade **baaki uninitialized customers** bhi ek saath laata hai:

```sql
select c.* from customer c where c.id in (17, 23, 31, ...);     -- up to 50 ids at a time
```

200 orders → 1 + 4 queries (200/50). Per-association `@BatchSize(size = 50)` bhi laga sakte ho. Ye ek **global safety net** hai: code change kiye bina saare N+1 "N/50 + 1" ban jaate hain. Bahut se experienced teams isse har project mein default on rakhti hain, aur hot paths pe phir bhi explicit fetch karti hain. (`@Fetch(FetchMode.SUBSELECT)` collections ke liye ek aur option hai: original query ko subquery bana ke saare collections ek query mein.)

### Fix 4: DTO projections

Agar data sirf **padhna** hai (list page, report, API response), toh entity load hi mat karo:

```java nocheck
public record OrderRow(Long id, String customerName, BigDecimal total) {}

public interface OrderRepository extends JpaRepository<PurchaseOrder, Long> {
    @Query("""
           select new com.acme.orders.OrderRow(o.id, c.name, o.total)
           from PurchaseOrder o join o.customer c
           where o.status = :status
           """)
    List<OrderRow> findRows(@Param("status") Status status);

    // interface-based projection: Spring Data selects only these columns
    interface OrderSummary { Long getId(); BigDecimal getTotal(); }
    List<OrderSummary> findSummariesByStatus(Status status);
}
```

Fayde: sirf zaroori columns, koi persistence context entry nahi, koi snapshot nahi, koi dirty checking nahi, koi lazy proxy nahi (`LazyInitializationException` impossible). Read-heavy APIs ke liye ye sabse fast option hai. Rule of thumb: **entity tab load karo jab use modify karna hai; sirf dikhana hai toh projection.**

| Fix | Queries | Kab |
|---|---|---|
| JOIN FETCH | 1 | Use case fixed hai, `*ToOne` ya ek collection |
| `@EntityGraph` | 1 | Same, derived queries ke saath, bina JPQL |
| Batch fetching | 1 + N/batch | Global safety net, kai lazy paths, pagination ke saath safe |
| DTO projection | 1 | Read-only views, reports, lists |

## Fetch join + pagination: chupa hua memory bomb

```java nocheck
@Query("select o from PurchaseOrder o join fetch o.items where o.status = :status")
Page<PurchaseOrder> findPage(@Param("status") Status status, Pageable pageable);    // DANGER
```

Collection ke saath fetch join karne pe har order kai rows mein aata hai (ek per item). SQL `LIMIT 20` lagaya toh 20 **rows** milengi, 20 orders nahi, aur aakhri order ke aadhe items kat jaayenge. Isliye Hibernate SQL mein limit **lagata hi nahi**: saari matching rows memory mein laata hai, aur pagination **Java mein** karta hai, bas ek warning ke saath:

```text
HHH90003004: firstResult/maxResults specified with collection fetch; applying in memory
```

10 lakh orders ki table pe ye ek page ke liye poori table memory mein. Hibernate ko is case mein exception phenkne ko bol sakte ho (`hibernate.query.fail_on_pagination_over_collection_fetch=true`), jo safe default hai.

Fixes:

1. **Do queries**: pehle sirf IDs ka page (`select o.id from PurchaseOrder o where ... order by ...` with `Pageable`), phir `select o from PurchaseOrder o join fetch o.items where o.id in :ids`. Phir IDs ke order mein sort.
2. **Page entities bina fetch join + batch fetching**: page query normal (`LIMIT` DB mein), items lazy, `default_batch_fetch_size` unhe ek-do `IN` queries mein laayega.
3. **DTO projection** agar items ki summary chahiye (count, total).

`*ToOne` fetch join ke saath pagination theek hai (rows multiply nahi hoti). Aur `@Query` + `Page` ke saath Spring Data ko count query bhi chahiye; fetch join wali query se count derive nahi ho sakti, toh `countQuery` alag do.

## Second-level cache (briefly)

First-level cache ek transaction tak. **Second-level cache (L2)** `EntityManagerFactory` ke level pe hai: saari transactions aur threads ke beech shared.

```java nocheck
@Entity
@Cacheable                                                       // jakarta.persistence
@org.hibernate.annotations.Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
public class Country { @Id String code; String name; }
```

```properties
spring.jpa.properties.hibernate.cache.use_second_level_cache=true
spring.jpa.properties.hibernate.cache.region.factory_class=jcache
# plus a JCache provider (Ehcache 3, Caffeine's JCache module, ...) on the classpath
```

- Entity ki **dehydrated state** (values ka array) cache hoti hai, objects nahi. `find(id)` pehle L1, phir L2, phir DB.
- **Query cache** alag cheez hai (query + params → result IDs), aur kisi bhi related table mein write hone pe invalidate hota hai. Zyada tar cases mein fayda kam, nuksaan zyada.
- Fit: **read-mostly reference data** (countries, currencies, config, product categories). Bura fit: frequently updated data (invalidation overhead), aur multi-instance deployment mein local (in-JVM) cache, kyunki doosre instance ka update tumhe nahi dikhega (stale reads). Distributed provider ya short TTL chahiye.
- Bulk `UPDATE`/native queries L2 (aur L1) ko bypass karte hain.

Interview mein: aksar behtar answer **application-level cache** (`@Cacheable` Spring Cache + Redis, DTOs pe) hai, jahan TTL aur invalidation tumhare control mein hai ([spring-16](#/topic/spring-16), [hld-13](#/topic/hld-13)). L2 tab jab Hibernate ke andar hi read-mostly entities ko cheap banana ho.

## Entities ke liye `equals` aur `hashCode`

[java-03](#/topic/java-03) ka contract yaad hai: equal objects ka same hashCode, aur `HashSet` mein daalne ke baad hashCode badalna nahi chahiye. Entities pe ye mushkil hai, kyunki:

- **Generated id** persist/flush ke waqt aati hai. `new` entity ko `Set` mein daala (id null), phir persist kiya (id = 101): agar hashCode id pe tha toh ab entity galat bucket mein hai, `set.contains(e)` false.
- **Proxies**: lazy proxy ki class `Customer$HibernateProxy$...` hai, `getClass() != other.getClass()` toh real entity aur proxy kabhi equal nahi.
- **Lombok `@Data` / `@EqualsAndHashCode`** saare fields use karta hai, lazy collections bhi: `equals` call karte hi lazy loading (ya `LazyInitializationException`), aur bidirectional relations pe infinite recursion → `StackOverflowError`. `@ToString` ka bhi yahi haal. **Entities pe `@Data` kabhi nahi.**

Do safe patterns:

```java nocheck
// 1. Natural / business key (immutable, unique): best when it exists
@Entity
public class Book {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE) private Long id;
    @NaturalId @Column(nullable = false, unique = true, updatable = false) private String isbn;

    @Override public boolean equals(Object o) {
        return this == o || (o instanceof Book b && isbn.equals(b.getIsbn()));    // getter: works on proxies
    }
    @Override public int hashCode() { return Objects.hash(isbn); }
}

// 2. Generated id only: equal only when both have the same non-null id, constant hashCode
@Entity
public class PurchaseOrder {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE) private Long id;

    @Override public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof PurchaseOrder other)) return false;      // instanceof, not getClass(): proxy-safe
        return id != null && id.equals(other.getId());
    }
    @Override public int hashCode() { return getClass().hashCode(); }   // same before and after persist
}
```

Pattern 2 ka constant hashCode sunne mein ajeeb hai (saare orders ek bucket mein), par entity sets chhote hote hain (ek order ke items), aur correctness > micro-performance. Proxy ke saath `getClass()` bhi subclass deta hai; strict ho toh `Hibernate.getClass(o)` use karo. Agar entity class `final` nahi aur proxies hain, toh fields ke bajaye **getters** se compare karo (proxy ke fields khaali hote hain, getter initialization trigger karta hai).

Side note: Java **records entities nahi ban sakte** (JPA ko no-arg constructor, non-final class aur mutable state chahiye), par DTOs/projections ke liye perfect hain, aur Hibernate 6.2+ mein `@Embeddable` ke roop mein bhi use ho sakte hain.

## ID generation strategies

| Strategy | Kaise | Batching | Kab |
|---|---|---|---|
| `IDENTITY` | DB auto-increment column (MySQL `AUTO_INCREMENT`, PostgreSQL `GENERATED ... AS IDENTITY`) | ✗ **INSERT batching off** | MySQL pe default choice, chhote write volumes |
| `SEQUENCE` | DB sequence se id, insert se pehle | ✓ | PostgreSQL, Oracle, SQL Server: default choice |
| `TABLE` | Ek alag table mein counter, row lock ke saath | ✓ par slow | Avoid (lock contention) |
| `UUID` (`GenerationType.UUID`, JPA 3.1+) | App mein UUID generate | ✓ | Distributed ids, merge across DBs, ids expose karne ho |
| `AUTO` | Provider decide kare | depends | Explicit raho, `AUTO` pe mat chhodo |

### `IDENTITY` batching kyun tod deta hai

Persistence context ko har managed entity ka id **turant** chahiye (identity map ka key). `IDENTITY` mein id tabhi pata chalti hai jab row insert ho jaaye. Isliye Hibernate `persist()` pe hi **INSERT turant execute** kar deta hai (flush ka wait nahi), aur generated key wapas padhta hai. Jab har insert turant jaana hai, toh 1,000 inserts ko ek JDBC batch mein bundle karne ka mauka hi nahi: 1,000 round trips.

`SEQUENCE` mein id insert se **pehle** aa jaati hai, toh inserts flush tak ruk sakte hain aur `hibernate.jdbc.batch_size` ke hisaab se batch ho sakte hain:

```java nocheck
@Id
@GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "order_seq")
@SequenceGenerator(name = "order_seq", sequenceName = "order_seq", allocationSize = 50)
private Long id;
```

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.jpa.properties.hibernate.order_updates=true
```

`allocationSize = 50` (default bhi 50) ka matlab Hibernate ka **pooled optimizer**: ek `nextval` call se 50 ids ka block reserve, toh har insert pe sequence call nahi. Sharta: DB sequence ka `INCREMENT BY` bhi 50 ho, warna ids clash ya schema validation error. Isi wajah se ids mein gaps aate hain (restart pe bacha block gaya): **ids gapless nahi hote, aur hone bhi nahi chahiye.**

Aur jo statement ek-ek row chalata hai, woh round trips ka khel hai: 10,000 rows ka insert 10,000 × ~1 ms ≈ 10 s, batch 50 ke saath ~200 round trips ≈ 0.2 s (approximate, network pe depend). PostgreSQL driver mein `reWriteBatchedInserts=true` se aur fayda.

::: tip
UUID primary keys chahiye toh **random UUIDv4** ki jagah **time-ordered UUID (v7)** prefer karo. Random UUIDs B-tree index mein random jagah insert hote hain (page splits, cache misses, [hld-09](#/topic/hld-09)); time-ordered almost append-only hote hain. Naye Hibernate versions time-based UUID generation support karte hain (`@UuidGenerator` ke style options); apne version ka exact option docs mein dekho. Distributed ID generation ka poora topic [hld-17](#/topic/hld-17) mein.
:::

## Bulk updates persistence context ko bypass karte hain

```java nocheck
@Modifying(clearAutomatically = true, flushAutomatically = true)
@Query("update PurchaseOrder o set o.status = :to where o.status = :from and o.createdAt < :cutoff")
int expire(@Param("from") Status from, @Param("to") Status to, @Param("cutoff") Instant cutoff);
```

Bulk JPQL/native `UPDATE`/`DELETE` seedha DB pe chalta hai. Persistence context mein pade managed entities ko pata nahi chalta: unki purani values memory mein, aur agar woh dirty hue toh flush pe **purani values se overwrite** kar sakte hain. `flushAutomatically` pehle pending changes bhejta hai, `clearAutomatically` baad mein context saaf karta hai. Lifecycle callbacks (`@PreUpdate`), `@Version` increment aur L2 cache bhi bypass hote hain; versioned entity ka bulk update karna hai toh version khud badhao (`set o.version = o.version + 1`).

## Hibernate 7 notes (Boot 4)

Boot 4 Hibernate ORM 7.x ke saath aata hai, jo Jakarta Persistence 3.2 implement karta hai. Interview/upgrade ke liye kaam ki baatein (detail ke liye Hibernate 7 migration guide padho):

- Hibernate ki purani native `Session` methods jaise `save()`, `update()`, `saveOrUpdate()`, `delete()` Hibernate 6 mein deprecate hue the, aur 7 mein in mein se zyada tar hata diye gaye hain. **JPA standard `persist`/`merge`/`remove`** use karo (Spring Data ka `save` waise bhi inhi pe hai).
- Hibernate 6 wala naya SQM query engine aur type system hi aage badha hai: JPQL zyada strict hai, aur purane implicit behaviours (jaise kuch implicit joins/casts) pe errors aa sakte hain. Upgrade pe saari `@Query` strings tests se chalao.
- Jakarta Persistence 3.2 ke chhote conveniences aaye hain (jaise `EntityManagerFactory` pe transaction-scoped helper methods, `getSingleResultOrNull` jaisi query methods), aur Hibernate ka project license bhi badla hai (Apache 2.0 ki taraf). Ye trivia hai; asli kaam ki cheez Spring Data JPA ka Hibernate 7 ke saath tested combination use karna hai, jo Boot ka dependency management deta hai.
- Records ko `@Embeddable` aur projections mein use karna, aur `StatelessSession` (bulk/batch kaam ke liye, bina persistence context) recent versions mein kaafi better hue hain.

## Production traps: "kya hoga?"

**Trap 1: controller mein entity badli, DB mein nahi gayi.** Service se lautne ke baad entity detached hai. Changes service ke andar (transaction mein) karo.

**Trap 2: response banane ke liye entity ka field mask kiya, DB mein masked value save.** Managed entity + dirty checking. DTO pe kaam karo.

**Trap 3: `findAll()` ke baad loop mein `getCustomer()`: 1 + N queries.** JOIN FETCH / `@EntityGraph` / batch fetching / projection.

**Trap 4: EAGER kar diya toh N+1 aur badh gaya.** JPQL queries EAGER associations ko secondary selects se laati hain, har query pe.

**Trap 5: `Page<Order>` + `join fetch o.items`: production pe OOM.** In-memory pagination. Do-query approach ya batch fetching.

**Trap 6: 10,000 inserts mein 30 seconds.** `IDENTITY` ids (batching off), ya `batch_size` set nahi, ya assigned ids ki wajah se har `save` pehle SELECT (merge). SEQUENCE + `batch_size` + `Persistable`.

**Trap 7: `@Data` entity pe `StackOverflowError`.** Bidirectional relation ka `toString`/`hashCode` ek doosre ko call karte rehte hain. Entities pe `@Data` nahi; `equals`/`hashCode` khud likho, `@ToString.Exclude` relations pe.

**Trap 8: OSIV on, pool exhaustion.** Har request pehli query ke baad connection pakde baithi hai, slow downstream call ke dauraan bhi. `spring.jpa.open-in-view=false` + sahi fetching.

## Quick recap

- Persistence context = `(type, id) → instance` map + snapshots. First-level cache, identity guarantee, dirty checking. Spring mein default transaction-scoped; `EntityManager` ek shared proxy hai.
- `find` cache use karta hai, JPQL queries hamesha DB jaati hain (par already-managed instances lautate hain).
- States: transient → (`persist`) managed → (tx end / `clear` / `detach`) detached → (`merge` copy) managed; `remove` → removed → DELETE on flush. Detached ke changes ignore.
- Flush: commit se pehle, related query se pehle (AUTO), ya explicit. Order: inserts, updates, deletes. `readOnly = true` → Hibernate flush MANUAL + read-only session: no snapshots, no dirty checking.
- `merge` managed **copy** lautata hai; argument detached rehta hai. Spring Data `save` = `isNew` ? `persist` : `merge`; assigned ids pe extra SELECT (fix: `Persistable` / `@Version`). Managed entity pe `save` faltu.
- Defaults: `*ToOne` EAGER, `*ToMany` LAZY. Sab LAZY karo, query level pe fetch decide karo. LAZY = proxies / persistent collections, open context chahiye.
- `LazyInitializationException` ka fix: service mein sahi fetch + DTO. EAGER ya `enable_lazy_load_no_trans` nahi. `spring.jpa.open-in-view=false` (connection hold, hidden N+1, queries outside tx).
- N+1 fixes: JOIN FETCH, `@EntityGraph`, `default_batch_fetch_size` (IN queries, safety net), DTO projections (reads ke liye best). Do bags fetch → `MultipleBagFetchException` / Cartesian product.
- Collection fetch join + pagination = in-memory pagination (HHH90003004). Do queries (IDs page, phir fetch) ya batch fetching.
- L2 cache: factory-level, read-mostly reference data, multi-instance mein staleness. Aksar Spring Cache + Redis behtar.
- Entity `equals`/`hashCode`: natural key, ya id-based equals + constant hashCode; `instanceof`, getters; `@Data` kabhi nahi.
- `IDENTITY` → INSERT persist pe turant, JDBC batching off. `SEQUENCE` + pooled `allocationSize` + `jdbc.batch_size` = fast inserts. UUID ho toh time-ordered (v7).
- Bulk `@Modifying` queries persistence context, callbacks, version aur L2 ko bypass karti hain: `clearAutomatically`/`flushAutomatically`.
- Boot 4 = Jakarta Persistence 3.2 + Hibernate 7.x: native `save/update/saveOrUpdate` gaye, JPA methods use karo, upgrade pe saari queries test karo.

::: card
@q Persistence context kya hai?
@a `EntityManager`/Hibernate `Session` ke andar ka map: `(entity type, id) → managed instance`, saath mein har entity ka load-time snapshot. Isse first-level cache (same id dobara `find` → no SQL), identity guarantee (ek row = ek Java object) aur dirty checking (flush pe changes ka auto UPDATE) milte hain. Spring mein by default ek transaction tak rehta hai.
:::

::: card
@q Entity ke chaar states kaunse hain?
@a Transient (`new`, context ko pata nahi), Managed (context mein, changes flush pe auto save), Detached (pehle managed tha, context band; changes ignore, `merge` chahiye), Removed (`remove` kiya, flush pe DELETE). Spring app mein service se controller tak aayi entity detached hoti hai.
:::

::: card
@q Dirty checking kaise kaam karta hai?
@a Load pe Hibernate entity ki state ka snapshot rakhta hai. Flush pe (commit se pehle, related query se pehle, ya explicit) har managed entity ki current state snapshot se compare hoti hai; badli toh UPDATE, by default saare columns ke saath (`@DynamicUpdate` sirf changed columns). Isliye managed entity pe setter call karna kaafi hai, `save()` nahi chahiye.
:::

::: card
@q Flush aur commit mein kya farak hai?
@a Flush pending changes ko SQL bana ke DB ko bhejta hai, par transaction open rehti hai, rollback ab bhi possible. Commit transaction ko permanent karta hai (aur usse pehle flush hota hai). AUTO flush mode mein Hibernate related query se pehle bhi flush karta hai taaki query tumhare unflushed changes dekhe. Order: inserts, updates, deletes.
:::

::: card
@q `persist` aur `merge` mein kya farak hai?
@a `persist` transient entity ko hi managed banata hai, return `void`, aur detached pe exception. `merge` detached/transient entity ki state ko ek managed copy pe copy karta hai (zarurat ho toh SELECT karke) aur **woh copy return karta hai**; argument detached hi rehta hai. Merge ke baad argument ko modify karna common bug hai.
:::

::: card
@q Spring Data `save()` andar kya karta hai, aur assigned ID ke saath kya problem hai?
@a `isNew(entity)` ? `persist` : `merge`. `isNew` wrapper `@Version` ke null hone se, warna id ke null hone se decide hota hai. Assigned id (khud set kiya UUID) pe id kabhi null nahi, toh `merge` chalta hai, jo INSERT se pehle SELECT karta hai: bulk inserts mein queries double. Fix: `Persistable` implement karo ya `@Version` field rakho.
:::

::: card
@q JPA ke default fetch types kya hain aur kya recommend karoge?
@a `@ManyToOne` aur `@OneToOne` EAGER; `@OneToMany`, `@ManyToMany`, `@ElementCollection` LAZY. Recommend: sab LAZY, aur har use case pe query level pe JOIN FETCH / entity graph se jo chahiye woh lao. EAGER global decision hai jo har query pe lagta hai aur query level pe override nahi hota, aur JPQL ke saath N+1 bhi deta hai.
:::

::: card
@q `LazyInitializationException` kyun aata hai aur sahi fix kya hai?
@a Lazy proxy ya collection ko tab touch kiya jab uska persistence context band ho chuka tha: controller mein, Jackson serialization mein, doosre thread mein. Sahi fix: service ke andar (transaction mein) use case ke liye zaroori data JOIN FETCH / entity graph / projection se lao aur DTO return karo. EAGER karna, OSIV pe bharosa, ya `enable_lazy_load_no_trans` galat fixes hain.
:::

::: card
@q Open Session In View kya hai aur use band kyun karte hain?
@a `spring.jpa.open-in-view` (Boot mein default true) request ke shuru se end tak `EntityManager` khula rakhta hai, taaki controller/serialization mein lazy loading chale. Nuksaan: pehli query ke baad DB connection aam taur pe poori request tak pakda rehta hai (slow calls ke dauraan bhi, pool exhaustion), N+1 serialization layer mein chhup jaata hai, aur woh queries transaction ke bahar chalti hain. `false` karo aur service mein sahi fetch karo.
:::

::: card
@q N+1 problem kya hai aur kaise pakadoge?
@a Ek query list laati hai (1), phir har row ke lazy association ke liye ek aur query (N). Dev mein `org.hibernate.SQL` DEBUG logs ya `generate_statistics`, tests mein query-count assertions (datasource-proxy jaisi library), production mein APM traces aur DB ke top queries stats se pakdo.
:::

::: card
@q N+1 ke fixes kaunse hain aur kab kaunsa?
@a JOIN FETCH (fixed use case, ToOne ya ek collection), `@EntityGraph` (same, derived queries ke saath bina JPQL), batch fetching `default_batch_fetch_size` (lazy rehte hue IN queries, global safety net, pagination-safe), aur DTO projections (read-only views ke liye best, no entities, no proxies). EAGER fix nahi hai.
:::

::: card
@q Collection fetch join ke saath pagination mein kya problem hai?
@a Fetch join se har parent kai rows mein aata hai, toh SQL LIMIT parents ko kaat deta. Hibernate isliye LIMIT lagata hi nahi, saari rows memory mein laata hai aur Java mein paginate karta hai (warning HHH90003004): badi table pe OOM. Fix: pehle IDs ka page, phir un IDs ke liye fetch join; ya bina fetch join ke page + batch fetching. `fail_on_pagination_over_collection_fetch=true` se ise error bana sakte ho.
:::

::: card
@q `MultipleBagFetchException` kya hai?
@a Ek query mein do `List` (bag) collections JOIN FETCH karne pe Hibernate ye phenkta hai, kyunki result Cartesian product hota hai aur bags ke duplicates ka pata nahi chal sakta. `Set` karne se exception jaata hai par Cartesian product (items × payments rows) reh jaata hai. Fix: ek collection fetch join se, doosri alag query ya batch fetching se.
:::

::: card
@q Second-level cache kab use karoge?
@a Read-mostly reference data (countries, currencies, categories) ke liye, `@Cacheable` + `READ_WRITE`/`READ_ONLY` strategy aur ek provider (JCache) ke saath. Frequently updated data pe nahi, aur multi-instance deployment mein local L2 stale reads deta hai. Bulk updates use bypass karte hain. Zyada tar cases mein Spring Cache + Redis jaisa application-level cache zyada control deta hai.
:::

::: card
@q JPA entity ke liye `equals`/`hashCode` kaise likhoge?
@a Natural key (ISBN, email) ho toh uspe. Warna id-based `equals` (dono ki id non-null aur equal) aur constant `hashCode` (jaise `getClass().hashCode()`), taaki persist ke baad id aane pe bhi hash na badle. `instanceof` aur getters use karo taaki Hibernate proxies ke saath kaam kare. Lombok `@Data`/`@EqualsAndHashCode` kabhi nahi: lazy loading trigger aur bidirectional relations pe StackOverflow.
:::

::: card
@q `GenerationType.IDENTITY` JDBC batching kyun disable karta hai?
@a Persistence context ko har managed entity ki id turant chahiye, aur IDENTITY mein id row insert hone ke baad hi milti hai. Isliye Hibernate `persist` pe hi INSERT execute kar deta hai, flush tak wait nahi, toh inserts batch nahi ho sakte. SEQUENCE mein id pehle aa jaati hai (pooled optimizer, `allocationSize` 50), aur `hibernate.jdbc.batch_size` se inserts batch hote hain.
:::

::: card
@q `@Modifying` bulk update ke saath kya dhyaan rakhna hai?
@a Bulk UPDATE/DELETE seedha DB pe jaata hai aur persistence context, lifecycle callbacks, `@Version` aur L2 cache ko bypass karta hai. Context mein padi purani entities stale ho jaati hain aur flush pe purani values likh sakti hain. `flushAutomatically = true` (pehle pending changes bhejo) aur `clearAutomatically = true` (baad mein context saaf) lagao, aur version khud increment karo.
:::

::: card
@q `@Transactional(readOnly = true)` JPA ke saath kya fayda deta hai?
@a Spring Hibernate session ka flush mode MANUAL aur session read-only kar deta hai: entities ke snapshots nahi bante, dirty checking nahi hoti, accidental changes flush nahi hote. Bade reads pe memory aur CPU bachte hain. Saath mein JDBC connection pe read-only hint, jo kuch drivers/routing setups replica pe bhejne ke liye use karte hain.
:::

::: quiz
@q Ek `@Transactional` method mein `Order o = repo.findById(1).get(); o.setStatus(PAID);` likha, `save()` call nahi kiya. Commit pe kya hoga?
@options
- Kuch nahi, `save()` ke bina update nahi hota
- Dirty checking se UPDATE chalega
- Exception, entity unsaved hai
- Sirf second-level cache update hoga
@answer 2
@explain `findById` ne managed entity di. Commit se pehle flush hota hai aur dirty checking snapshot se compare karke UPDATE likhta hai.
:::

::: quiz
@q `Order managed = em.merge(detached); detached.setTotal(999);` ke baad commit. DB mein `total` kya hoga?
@options
- 999
- Merge ke waqt detached mein jo value thi
- null
- Exception
@answer 2
@explain `merge` detached ki state ek managed copy pe copy karke wahi copy lautata hai. Baad mein detached instance badalne ka managed copy pe koi asar nahi. `managed.setTotal(999)` karna chahiye tha.
:::

::: quiz
@q `repo.findByStatus(PLACED)` 100 orders laata hai, `customer` `@ManyToOne(fetch = EAGER)` hai. Kitni queries (approximately, har order ka alag customer)?
@options
- 1, kyunki EAGER join karta hai
- 2
- Lagbhag 101: JPQL query ke baad EAGER association secondary selects se load hota hai
- 100
@answer 3
@explain EAGER `find()` pe join karta hai, par JPQL/derived query apni JPQL follow karti hai aur EAGER associations ko baad mein alag SELECTs se laati hai: N+1. Fix JOIN FETCH / entity graph / batch fetching hai.
:::

::: quiz
@q `@Query("select o from Order o join fetch o.items")` ke saath `Page<Order>` (page size 20) maanga. Hibernate kya karega?
@options
- SQL mein LIMIT 20 lagayega
- Saari matching rows laake memory mein paginate karega, warning ke saath
- Compile error
- Pehle 20 items laayega
@answer 2
@explain Collection fetch join rows multiply karta hai, toh SQL LIMIT parents kaat deta. Hibernate in-memory pagination karta hai (HHH90003004). Do-query approach ya batch fetching use karo.
:::

::: quiz
@q `spring.jpa.open-in-view=true` (default) ka sabse bada production risk kaunsa hai?
@options
- Queries slow compile hoti hain
- DB connection request ke end tak pakda reh sakta hai, aur lazy loading serialization layer mein N+1 chhupa deti hai
- Transactions commit nahi hoti
- Second-level cache disable ho jaata hai
@answer 2
@explain OSIV persistence context poori request tak khula rakhta hai; pehli access ke baad connection held, slow calls ke dauraan pool exhaust, aur Jackson ke dauraan lazy loads (transaction ke bahar) chhupa N+1 banate hain.
:::

::: quiz
@q MySQL pe `GenerationType.IDENTITY` ke saath `saveAll` se 10,000 rows insert karni hain, `hibernate.jdbc.batch_size=50` set hai. Kya hoga?
@options
- 200 batched statements
- Batching kaam nahi karegi: har `persist` pe INSERT turant execute hoga
- Sirf ek multi-row INSERT
- Hibernate error dega
@answer 2
@explain IDENTITY mein id insert ke baad milti hai, aur persistence context ko turant id chahiye, isliye INSERT persist pe hi chalta hai aur JDBC insert batching disable ho jaati hai.
:::

::: quiz
@q Entity mein UUID id constructor mein khud assign hoti hai (koi `@Version` nahi). `repository.save(new Product(...))` pe kya hota hai?
@options
- Seedha INSERT
- `isNew()` false aata hai, toh `merge`: pehle SELECT, phir INSERT
- Exception, id pehle se set hai
- UPDATE chalega aur 0 rows affect hongi
@answer 2
@explain Spring Data id null na hone pe entity ko existing maanta hai aur `merge` karta hai, jo row dhoondhne ke liye SELECT karta hai. `Persistable` ya `@Version` se fix.
:::

::: quiz
@q Entity ke `hashCode` ke liye kaunsa approach sabse safe hai jab id DB generate karta hai?
@options
- Lombok `@EqualsAndHashCode` saare fields pe
- `Objects.hash(id)`
- Constant hashCode (jaise `getClass().hashCode()`) aur equals non-null id pe
- `System.identityHashCode(this)`
@answer 3
@explain `Objects.hash(id)` persist ke baad badal jaata hai (null se 101), toh Set mein entity kho jaati hai. Lombok wala lazy fields touch karta hai. Constant hashCode + id-based equals persist ke pehle-baad consistent hai.
:::

::: quiz
@q `@Modifying @Query("update Order o set o.status = 'EXPIRED' where ...")` chalaya, aur usi transaction mein pehle se loaded `Order` entity ka status padha. Kya milega?
@options
- Naya status `EXPIRED`, kyunki query ne update kar diya
- Purana in-memory status, kyunki bulk update persistence context bypass karta hai
- Exception
- null
@answer 2
@explain Bulk queries seedha DB pe chalti hain; managed entities ko khabar nahi hoti. `clearAutomatically = true` ya `refresh()` se nayi value milegi.
:::
