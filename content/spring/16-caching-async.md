# Caching & @Async

Is chapter ke do topics ek hi parivaar ke hain: `@Cacheable` aur `@Async` dono **proxy** se chalte hain ([AOP & proxies](#/topic/spring-05)), dono production mein chupchaap galat ho jaate hain, aur dono interview mein "ye annotation laga diya, kaam kyun nahi kar raha?" wale sawaalon ka adda hain. Caching ka system design side (cache-aside, write-through, eviction, stampede, Redis vs Memcached) [HLD chapter 13](#/topic/hld-13) mein hai. Yahan Spring ka angle: cache abstraction andar se kaise kaam karta hai, keys kaise bante hain, kaunsa `CacheManager` kab, transactions ke saath cache kaise stale hota hai, phir `@Async` ka default executor (jo tumhe dhokha deta hai), exceptions kahan jaati hain, MDC/SecurityContext/trace id async thread tak kaise pahunchate hain, virtual threads, aur thoda `@Scheduled`.

## Cache abstraction ka model

Spring ka cache abstraction ek simple idea hai: **method ka result, uske arguments ke hisaab se, kahin store kar do; agli baar same arguments aaye toh method mat chalao.** Teen pieces:

| Piece | Kaam |
|---|---|
| `Cache` | Ek naam wala key-value store: `get(key)`, `put(key, value)`, `evict(key)`, `clear()`, `get(key, Callable)` |
| `CacheManager` | Naam se `Cache` deta hai (`getCache("products")`). Provider-specific: Caffeine, Redis, JCache, ConcurrentMap... |
| `CacheInterceptor` | AOP advice jo `@Cacheable`/`@CachePut`/`@CacheEvict` padh ke method ke around cache logic chalata hai |

`@EnableCaching` ek advisor register karta hai. Jis bean pe caching annotations hain, uska proxy banta hai. Caller proxy ko call karta hai, proxy `CacheInterceptor` chalata hai:

```mermaid
flowchart LR
    C["Caller"] --> P["Proxy (CacheInterceptor)"]
    P -->|"build key from args"| K{"Cache hit?"}
    K -->|yes| R["return cached value"]
    K -->|no| M["real method (DB call)"]
    M --> S["cache.put(key, result)"]
    S --> R2["return result"]
```

Boot mein `@EnableCaching` lagao aur classpath dekh ke `CacheManager` auto-configure ho jaata hai: Redis starter hai toh Redis, Caffeine hai toh Caffeine, JCache provider hai toh JCache, aur kuch nahi mila toh **simple** (`ConcurrentMapCacheManager`). `spring.cache.type=caffeine` se force kar sakte ho.

::: warn
Default `ConcurrentMapCacheManager` ek plain `ConcurrentHashMap` hai: **na TTL, na size limit**. Dev mein theek, production mein ye slow memory leak hai (har naye key ke saath heap badhta hai) aur stale data hamesha ke liye. Production mein hamesha Caffeine ya Redis jaisa provider do.
:::

## Annotations, ek-ek karke

### `@Cacheable`: cache-aside read

```java nocheck
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
class ProductService {

    private final ProductRepository repo;

    ProductService(ProductRepository repo) { this.repo = repo; }

    @Cacheable(cacheNames = "products", key = "#id", unless = "#result == null")
    public ProductDto findById(long id) {
        return repo.findById(id).map(ProductDto::from).orElse(null);
    }
}
```

Flow: key banao → cache mein dekho → hit toh method **chalta hi nahi** → miss toh method chalao, result store karo, return karo. Return type `Optional<T>` ho toh Spring andar ki value cache karta hai (empty = `null`), aur wapas dete waqt phir `Optional` mein wrap karta hai.

### Keys: default `SimpleKeyGenerator` aur SpEL

`key` na do toh `SimpleKeyGenerator` chalta hai:

| Method params | Key |
|---|---|
| Koi nahi | `SimpleKey.EMPTY` |
| Ek param | Wahi param (`42L`) |
| Kai params | `SimpleKey(params...)` (equals/hashCode sab params pe) |

Isme **method ka naam nahi hota**. Agar ek hi cache `"products"` do methods share karein, `findById(long id)` aur `findStockById(long id)`, toh dono ka key `42L` hai aur ek doosre ka result return kar denge (`ClassCastException` ya galat data). Har method ka apna cache naam rakho, ya key mein method naam daalo.

SpEL keys:

| Expression | Matlab |
|---|---|
| `#id`, `#user.email` | Param naam se (compiler `-parameters` flag chahiye; Boot ke Maven/Gradle plugins lagate hain) |
| `#p0`, `#a0` | Param index se (flag ke bina bhi kaam karta hai) |
| `#root.methodName` | Method naam |
| `#root.args[1]` | Raw args |
| `#result` | Return value (sirf `unless`, `@CachePut` key aur `@CacheEvict` ke after-invocation context mein) |
| `T(java.util.Objects).hash(#a, #b)` | Static method call |

Complex logic ho toh `KeyGenerator` bean likho aur `keyGenerator = "tenantKeyGen"` do. Multi-tenant app mein key mein tenant id bhoolna = ek tenant ka data doosre ko dikhega, ye security bug hai.

::: tip
Key mein mutable object (jaise poora `SearchRequest`) daalna hai toh woh record ya immutable class ho jiska `equals/hashCode` sahi ho. Mutable key pe put ke baad field badla toh entry kabhi nahi milegi (wahi HashMap wala mutable key problem, [java-07](#/topic/java-07)).
:::

### `condition` vs `unless`

| | Kab evaluate | Kya decide karta hai | `#result` milta hai? |
|---|---|---|---|
| `condition` | Method call se **pehle** | Cache ko chhoona hi hai ya nahi (lookup + put dono) | Nahi |
| `unless` | Method call ke **baad** | Result ko store karna hai ya nahi (veto) | Haan |

```java nocheck
@Cacheable(cacheNames = "quotes",
           condition = "#qty <= 1000",              // huge bulk quotes: skip the cache entirely
           unless = "#result == null or #result.price() == 0")
public Quote quote(String sku, int qty) { ... }
```

`null` by default cache hota hai (Redis mein `spring.cache.redis.cache-null-values` default `true`). Kabhi ye chahiye bhi (negative caching: "user 99 exist nahi karta" baar baar DB se mat poochho), par chhoti TTL ke saath.

### `@CachePut` aur `@CacheEvict`

```java nocheck
@CachePut(cacheNames = "products", key = "#result.id()")    // always runs the method, then writes the cache
@Transactional
public ProductDto update(UpdateProduct cmd) { ... }

@CacheEvict(cacheNames = "products", key = "#id")           // after the method returns normally
@Transactional
public void delete(long id) { ... }

@CacheEvict(cacheNames = "catalog", allEntries = true)      // clear the whole cache
public void reindex() { ... }
```

- `@CachePut` method ko **hamesha** chalata hai aur result cache mein daalta hai. Same method pe `@Cacheable` aur `@CachePut` saath mat lagao: ek "skip karo" bolta hai, doosra "chalao", behaviour confusing.
- `@CacheEvict` default **method ke successful return ke baad** chalta hai. Method ne exception phenka toh evict nahi hota (achha hai: DB change nahi hua). `beforeInvocation = true` pehle evict karta hai, chahe method fail ho.
- `allEntries = true` poora cache khaali. Redis pe ye prefix ke saare keys delete karna hai (scan + delete), bade cache pe mehenga.
- Update ke liye evict ya put? Aam taur pe **evict** behtar hai: agla read fresh value laayega. Put mein race hai: do concurrent updates ke results ulte order mein cache mein pahunch sakte hain (DB mein B, cache mein A).

`@Caching(evict = {...}, put = {...})` ek method pe kai operations jodta hai, aur `@CacheConfig(cacheNames = "products")` class level default deta hai.

## `sync = true` aur cache stampede

Hot key expire hui aur 500 requests ek saath aayi. Sab miss dekhenge, sab DB maarenge. Ye **stampede** (thundering herd) hai. `sync = true` ek instance ke andar ek key ke liye sirf ek thread ko method chalane deta hai, baaki usi ka result ka wait karte hain:

```java nocheck
@Cacheable(cacheNames = "products", key = "#id", sync = true)
public ProductDto findById(long id) { ... }
```

Andar ye `Cache.get(key, Callable)` use karta hai. Caffeine isko natively per-key atomic karta hai; Redis cache isko per-instance lock se karta hai.

Limitations (yaad rakho, interview mein poochha jaata hai):

- Sirf **ek** cache naam.
- Same method pe doosre cache operations (`@CachePut`, `@CacheEvict`) combine nahi hote.
- `unless` support nahi hai (`condition` chalta hai).
- Lock **per JVM** hai. 20 pods hain toh worst case 20 DB calls, 500 nahi. Usually kaafi hai. Isse zyada chahiye toh distributed lock ya refresh-ahead.

Caffeine ka `refreshAfterWrite` ek aur hathiyar hai: entry expire hone se pehle background mein refresh, purani value tab tak serve. Hot keys kabhi "miss" hi nahi dikhte. Iske liye `CacheLoader` chahiye, jo `CaffeineCacheManager.setCacheLoader(...)` se diya jaata hai.

## `CacheManager` choices

### Caffeine: local, in-process

```yaml
spring:
  cache:
    type: caffeine
    cache-names: products,users
    caffeine:
      spec: maximumSize=10000,expireAfterWrite=10m,recordStats
```

Ek spec saare caches pe lagta hai. Har cache ki alag TTL chahiye toh `CacheManager` bean khud banao:

```java nocheck
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCacheManager;

@Configuration
@EnableCaching
class CacheConfig {

    @Bean
    CacheManager cacheManager() {
        var mgr = new CaffeineCacheManager();
        mgr.registerCustomCache("products",
                Caffeine.newBuilder().maximumSize(10_000).expireAfterWrite(Duration.ofMinutes(10)).recordStats().build());
        mgr.registerCustomCache("fx-rates",
                Caffeine.newBuilder().maximumSize(500).expireAfterWrite(Duration.ofSeconds(30)).build());
        return mgr;
    }
}
```

`recordStats()` + Actuator `/actuator/caches` aur Micrometer metrics (`cache.gets{result=hit|miss}`, `cache.evictions`) se hit ratio dashboard pe aata hai. Hit ratio 50% se kam hai toh cache shayad kaam ka nahi.

### Redis: distributed, shared

```yaml
spring:
  cache:
    type: redis
    redis:
      time-to-live: 10m
      cache-null-values: false
      key-prefix: "catalog:v3:"
  data:
    redis:
      host: redis.internal
      port: 6379
```

Per-cache TTL:

```java nocheck
import org.springframework.boot.autoconfigure.cache.RedisCacheManagerBuilderCustomizer;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;
import org.springframework.data.redis.serializer.RedisSerializer;

@Bean
RedisCacheManagerBuilderCustomizer redisCaches() {
    var json = SerializationPair.fromSerializer(RedisSerializer.json());   // JSON instead of JDK serialization
    return builder -> builder
            .withCacheConfiguration("products",
                    RedisCacheConfiguration.defaultCacheConfig().entryTtl(Duration.ofMinutes(10)).serializeValuesWith(json))
            .withCacheConfiguration("sessions-meta",
                    RedisCacheConfiguration.defaultCacheConfig().entryTtl(Duration.ofMinutes(1)).serializeValuesWith(json));
}
```

(Boot 4 ke modular packages mein customizer ka package badal sakta hai, aur Spring Data Redis ke naye versions Jackson 3 based JSON serializers dete hain. Import apne version se check karo; idea same hai.)

Redis cache ke production gotchas:

- **Serialization**: default value serializer JDK serialization hai: class ko `Serializable` hona padega, bytes bade hote hain, aur class badli (field add/remove) toh purani entries deserialize nahi hongi, deploy ke baad `SerializationException`. JSON serializer + DTOs use karo, entities nahi.
- **Version prefix**: DTO ka shape badla toh `key-prefix` mein version bump karo (`v3` → `v4`), purane keys TTL se khud mar jaayenge.
- **Network hop**: har hit ek round trip (~0.3-1 ms same AZ, approx). Local Caffeine ka hit nanoseconds mein hai.
- **Redis down** = har `@Cacheable` exception phenkega aur request fail hogi. `CacheErrorHandler` implement karo (`CachingConfigurer.errorHandler()`) jo cache errors log karke method ko DB se chalne de. Cache ek optimisation hai, single point of failure nahi.

### Kaunsa kab?

| | Caffeine (local) | Redis (distributed) |
|---|---|---|
| Hit latency | ~nanoseconds-microseconds | ~sub-ms to 1 ms (network) |
| Instances ke beech consistent | ✗ (har pod ki apni copy) | ✓ (ek copy) |
| Invalidation | Har pod pe alag (pub/sub ya short TTL) | Ek jagah evict |
| Memory | Heap (GC pressure) | Alag server |
| Object identity | **Same reference** return hota hai | Har baar nayi copy (deserialize) |
| Best for | Reference data, config, hot small sets, short TTLs | Shared data, sessions, bade datasets, cross-service |

Bahut traffic wale systems do-level karte hain: L1 Caffeine (seconds TTL) + L2 Redis (minutes). Spring mein ye built-in nahi hai. `CompositeCacheManager` sirf "pehle manager mein cache naam na mile toh doosre mein dhoondho" karta hai, two-level read-through nahi. Two-level ke liye custom `Cache` implementation ya koi library chahiye.

::: warn
Caffeine **object reference** store karta hai. Caller ne cached `ProductDto` (mutable) mila aur uska price badal diya, toh cache ke andar wala object hi badal gaya: agle saare callers ko galat price. Cached values immutable rakho (records, unmodifiable lists). Redis mein ye problem nahi kyunki har read nayi copy deta hai, isliye ye bug tab dikhta hai jab koi Redis se Caffeine pe switch kare.
:::

## Proxy pitfalls

Caching AOP hai, toh [spring-05](#/topic/spring-05) ke saare proxy rules yahan bhi lagte hain. Sabse bada: **self-invocation**. Same class ke andar `this.findById(id)` proxy se nahi guzarta, toh cache bypass. Neeche JDK dynamic proxy se ek mini `CacheInterceptor` hai: hit/miss count, `@CacheEvict` method ke baad, aur `findTwice()` ke andar ke `this.find()` calls jo proxy ko dikhte hi nahi.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
@interface Cacheable { String value(); }

@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
@interface CacheEvict { String value(); }

interface ProductService {
    @Cacheable("products") String find(long id);
    @CacheEvict("products") void rename(long id, String name);
    String findTwice(long id);                       // calls this.find() internally
}

class ProductServiceImpl implements ProductService {
    final Map<Long, String> db = new TreeMap<>(Map.of(1L, "Pen", 2L, "Book"));
    int dbReads = 0;

    public String find(long id) { dbReads++; return db.get(id); }
    public void rename(long id, String name) { db.put(id, name); }
    public String findTwice(long id) { return find(id) + "/" + find(id); }   // self-invocation
}

// A tiny "CacheInterceptor": cache-aside around the target, keyed by the first argument
class CacheProxy implements InvocationHandler {
    private final Object target;
    private final Map<String, Map<Object, Object>> caches = new TreeMap<>();
    int hits = 0, misses = 0, evictions = 0;

    CacheProxy(Object target) { this.target = target; }

    @Override
    public Object invoke(Object proxy, Method m, Object[] args) throws Throwable {
        Cacheable c = m.getAnnotation(Cacheable.class);
        CacheEvict e = m.getAnnotation(CacheEvict.class);
        if (c != null) {
            Map<Object, Object> cache = caches.computeIfAbsent(c.value(), k -> new HashMap<>());
            Object key = args[0];
            if (cache.containsKey(key)) { hits++; return cache.get(key); }
            misses++;
            Object result = m.invoke(target, args);  // miss: call the real method, then store
            cache.put(key, result);
            return result;
        }
        Object result = m.invoke(target, args);
        if (e != null) {                              // evict AFTER the method succeeded
            Map<Object, Object> cache = caches.get(e.value());
            if (cache != null && cache.remove(args[0]) != null) evictions++;
        }
        return result;
    }
}

public class Main {
    public static void main(String[] args) {
        ProductServiceImpl target = new ProductServiceImpl();
        CacheProxy handler = new CacheProxy(target);
        ProductService service = (ProductService) Proxy.newProxyInstance(
                ProductService.class.getClassLoader(), new Class<?>[] { ProductService.class }, handler);

        System.out.println("find(1) -> " + service.find(1));
        System.out.println("find(1) -> " + service.find(1));
        System.out.println("find(2) -> " + service.find(2));
        service.rename(1, "Gel Pen");
        System.out.println("find(1) after rename -> " + service.find(1));
        System.out.println("hits=" + handler.hits + " misses=" + handler.misses
                + " evictions=" + handler.evictions + " dbReads=" + target.dbReads);

        System.out.println("findTwice(2) -> " + service.findTwice(2));
        System.out.println("hits=" + handler.hits + " misses=" + handler.misses
                + " dbReads=" + target.dbReads + "  (inner this.find() calls skipped the proxy)");
    }
}
```

```output
find(1) -> Pen
find(1) -> Pen
find(2) -> Book
find(1) after rename -> Gel Pen
hits=1 misses=3 evictions=1 dbReads=3
findTwice(2) -> Book/Book
hits=1 misses=3 dbReads=5  (inner this.find() calls skipped the proxy)
```

`find(2)` cache mein tha, phir bhi `findTwice(2)` ne DB do baar maara (`dbReads` 3 se 5) aur hit/miss counters hile hi nahi. Spring mein bhi bilkul yahi hota hai, chahe proxy JDK ho ya CGLIB: proxy sirf bahar se aane wali calls intercept karta hai.

Fixes: method ko doosre bean mein le jao (sabse saaf), ya `ObjectProvider<Self>` / self-injection se proxy ke through call karo (kaam karta hai par smell hai), ya programmatic `cacheManager.getCache("products")` use karo.

Baaki pitfalls ek table mein:

| Pitfall | Kya hota hai | Fix |
|---|---|---|
| `private` / `final` / `static` method pe `@Cacheable` | Proxy override nahi kar sakta, annotation ignore | Public method, alag bean |
| Same cache, do methods, same param | Key collision, galat type return | Alag cache names ya key mein method naam |
| JPA entity cache kiya | Lazy association baad mein access → `LazyInitializationException`; detached entity | DTO cache karo |
| Mutable value Caffeine mein | Caller ne badla, cache corrupt | Immutable DTOs |
| Exception ko cache kar diya (method ne error object return kiya) | Error TTL tak dikhega | Error pe throw karo, `unless` lagao |
| User-specific data, key mein user/tenant nahi | Data leak | Key mein principal/tenant |
| `@Cacheable` controller pe aur response mein per-user data | Same leak | Service layer pe, sahi key ke saath |

## Cache consistency aur transactions

Ye wahi jagah hai jahan "cache kabhi kabhi purana data dikhata hai" wale bugs paida hote hain.

### Evict-before-commit race

```java nocheck
@CacheEvict(cacheNames = "products", key = "#id")
@Transactional
public void changePrice(long id, BigDecimal price) {
    repo.updatePrice(id, price);
}
```

Dono proxies hain. Agar cache interceptor transaction interceptor ke **andar** chal raha hai (order configurable hai, aur default pe bharosa mat karo), toh evict method return hote hi ho jaata hai, **commit se pehle**. Beech ka gap:

```mermaid
sequenceDiagram
    participant W as Writer thread
    participant C as Cache
    participant DB as DB
    participant R as Reader thread
    W->>DB: UPDATE price = 120 (uncommitted)
    W->>C: evict product 7
    R->>C: get product 7 (miss)
    R->>DB: SELECT (still sees old price 100)
    R->>C: put product 7 = 100
    W->>DB: COMMIT (price = 120)
    Note over C: cache holds 100 until TTL expires
```

Ab cache mein TTL tak purani value. Fixes:

1. **Transaction-aware cache**: `TransactionAwareCacheManagerProxy` (ya `RedisCacheManager.builder(...).transactionAware()`). Isme `put` aur `evict` transaction ke **successful commit ke baad** tak defer hote hain; rollback pe hote hi nahi. `get` turant hota hai.
2. **Evict after commit explicitly**: `@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)` mein evict.
3. **TTL hamesha lagao**: koi bhi race ho, nuksaan TTL tak limited. Consistency ka last safety net TTL hi hai.
4. Kuch teams **delayed double delete** karti hain: commit ke baad evict, phir ~1 s baad dobara evict, taaki beech mein ghusi stale put bhi saaf ho jaaye.

```java nocheck
import org.springframework.cache.transaction.TransactionAwareCacheManagerProxy;

@Bean
CacheManager cacheManager(CaffeineCacheManager caffeine) {
    return new TransactionAwareCacheManagerProxy(caffeine);   // puts/evicts happen after commit
}
```

::: note
Commit ke baad evict karne ke baad bhi ek chhoti window bachti hai: reader ne commit se pehle DB padha, writer ne commit karke evict kiya, aur reader ka put **evict ke baad** pahuncha. Ye rare hai par possible. Isliye bilkul strict consistency chahiye (balance, inventory count) toh wo data cache hi mat karo, ya DB se versioned read karo. Cache wahan lagao jahan seconds ki staleness chalti hai.
:::

### Multi-instance local cache

10 pods, har ek pe Caffeine. Pod 3 pe update aaya aur usne apna cache evict kiya, par baaki 9 pods ke paas purani value TTL tak. Options: bahut chhoti TTL (5-30 s) local cache pe, Redis pub/sub ya Kafka topic pe "evict products:7" broadcast (har pod sun ke apna evict kare), ya ye data Redis mein hi rakho.

## `@Async`: basics

`@Async` method ko caller ke thread se hata ke ek executor pe chalata hai. Caller turant laut aata hai.

```java nocheck
import java.util.concurrent.CompletableFuture;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.EnableAsync;

@Configuration
@EnableAsync
class AsyncConfig { }

@Service
class NotificationService {

    @Async                                                 // fire and forget
    public void sendWelcomeEmail(String userId) {
        emailClient.send(userId, "welcome");
    }

    @Async("ioExecutor")                                   // a specific executor bean
    public CompletableFuture<CreditScore> fetchScore(String pan) {
        return CompletableFuture.completedFuture(bureauClient.score(pan));
    }
}
```

Return types:

| Return type | Caller ko kya milta hai | Exception kahan jaata hai |
|---|---|---|
| `void` | Kuch nahi | `AsyncUncaughtExceptionHandler` (default: sirf log) |
| `CompletableFuture<T>` | Future jo method ke result se complete hota hai | Future exceptionally complete hota hai |
| `Future<T>` | Purana `Future` (sirf `get()`) | `get()` pe `ExecutionException` |
| Koi aur type (`String`) | `null`! | Method chalta hai, result kho jaata hai |

`ListenableFuture` Spring 6.0 mein deprecate hua tha aur Spring 7 mein hata diya gaya; ab `CompletableFuture` hi standard hai. Method ke andar `CompletableFuture.completedFuture(value)` return karte ho; Spring ka proxy ise asli future se jod deta hai.

### Kaunse proxy rules yahan bhi lagte hain

- Self-invocation: `this.sendWelcomeEmail()` **synchronous** chalega, caller ke thread pe. Koi warning nahi.
- `@Async` method `public` hona chahiye aur class ka proxy banna chahiye (bean ho, `final` na ho).
- `@Async` + `@Transactional` same method pe: transaction naye thread pe shuru hota hai (theek). Par **caller ka** transaction async method ko nahi milta, kyunki transaction ThreadLocal pe bound hai. Caller ne abhi commit nahi kiya aur async method ne woh row padhni chahi, toh mil hi nahi sakti.
- Request-scoped beans aur `RequestContextHolder` async thread pe available nahi (request khatam bhi ho chuki ho sakti hai).

## Default executor: Boot ka sach

Ye interview ka favourite trap hai, kyunki defaults version ke saath badle hain.

| Setup | `@Async` kis pe chalta hai |
|---|---|
| Plain Spring, koi executor bean nahi | `SimpleAsyncTaskExecutor`: **har task pe naya thread**, koi limit nahi |
| Spring Boot (platform threads) | Auto-configured `applicationTaskExecutor`: `ThreadPoolTaskExecutor`, core size 8, **queue unbounded**, thread naam `task-N` |
| Boot + `spring.threads.virtual.enabled=true` | `SimpleAsyncTaskExecutor` jo har task ke liye ek **virtual thread** banata hai |

Boot ke default pool ka trap: queue unbounded hai, toh `max-size` kabhi kaam hi nahi aata. `ThreadPoolExecutor` naye threads core ke upar tabhi banata hai jab queue full ho ([executors chapter](#/topic/mt-06)), aur unbounded queue kabhi full nahi hoti. Matlab: **8 threads, aur infinite line**. Load spike pe tasks queue mein jama, memory badhti hai, aur emails 20 minute late jaati hain. Koi error nahi, koi rejection nahi.

```yaml
spring:
  task:
    execution:
      thread-name-prefix: async-
      pool:
        core-size: 16
        max-size: 64
        queue-capacity: 500          # bounded: now max-size matters and overload is visible
        keep-alive: 60s
      shutdown:
        await-termination: true
        await-termination-period: 30s
```

Alag kaam ke liye alag executors (bulkhead): email bhejna aur report banana ek hi pool share karein toh ek slow report saare emails rok degi.

```java nocheck
import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration
@EnableAsync
class Executors {

    @Bean("ioExecutor")
    ThreadPoolTaskExecutor ioExecutor(TaskDecorator mdcDecorator) {
        var ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(20);
        ex.setMaxPoolSize(50);
        ex.setQueueCapacity(200);
        ex.setThreadNamePrefix("io-");
        ex.setTaskDecorator(mdcDecorator);                                   // context propagation (below)
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy()); // backpressure, not data loss
        ex.setWaitForTasksToCompleteOnShutdown(true);
        ex.setAwaitTerminationSeconds(30);
        return ex;
    }
}
```

::: warn
Apna `Executor` bean define karne pe Boot ka auto-configured executor back off kar sakta hai, aur tab bina naam ke `@Async` kis pe chalega, ye Boot version aur bean naamon pe depend karta hai. Confusion se bachne ke liye production code mein hamesha `@Async("beanName")` likho, ya `AsyncConfigurer.getAsyncExecutor()` se default explicitly set karo.
:::

`CallerRunsPolicy` ka matlab: pool aur queue dono full hain toh task caller ke thread pe chalega. Caller slow hoga (natural backpressure), task khoyega nahi. Default `AbortPolicy` `TaskRejectedException` phenkta hai, jo `void` `@Async` mein caller ko dikhega (submit caller thread pe hota hai).

## Exceptions in `@Async`

`void` method ka exception kahin return nahi ho sakta. Spring use `AsyncUncaughtExceptionHandler` ko deta hai, jiska default (`SimpleAsyncUncaughtExceptionHandler`) bas ERROR log karta hai. Production mein metric aur context ke saath handle karo:

```java nocheck
import org.springframework.aop.interceptor.AsyncUncaughtExceptionHandler;
import org.springframework.scheduling.annotation.AsyncConfigurer;

@Configuration
@EnableAsync
class AsyncErrorConfig implements AsyncConfigurer {

    private final MeterRegistry meters;

    AsyncErrorConfig(MeterRegistry meters) { this.meters = meters; }

    @Override
    public AsyncUncaughtExceptionHandler getAsyncUncaughtExceptionHandler() {
        return (ex, method, params) -> {
            meters.counter("async.failures", "method", method.getName()).increment();
            log.error("@Async {} failed with params {}", method.getName(), params, ex);
        };
    }
}
```

`CompletableFuture` return karne wale methods ka exception future mein jaata hai, handler mein nahi. Caller ne `exceptionally`/`handle`/`join` kuch nahi kiya toh woh bhi chupchaap gaya. Rule: **har async kaam ka failure path kisi ke paas hona chahiye** (handler, future ka consumer, ya retry/outbox).

Retry chahiye toh Spring 7 ka `@Retryable` ([Boot 4 chapter](#/topic/spring-18)) ya Resilience4j ([spring-14](#/topic/spring-14)) use karo. Par "email bhejna zaroori hai, crash pe khona nahi chahiye" wale kaam ke liye `@Async` galat tool hai: in-memory queue hai, pod restart = saare pending tasks gaye. Wahan outbox / Kafka / job table chahiye.

## Context propagation: MDC, SecurityContext, traces

MDC (log correlation), `SecurityContextHolder`, trace context, locale: sab **ThreadLocal** pe rehte hain. `@Async` task doosre thread pe chalta hai, toh ye sab wahan **khaali** milta hai. Logs mein trace id gayab, `SecurityContextHolder.getContext().getAuthentication()` `null`. Pool threads reuse hote hain, toh agar kisi ne context set karke saaf nahi kiya toh ulta problem: **pichhle task ka context** agle task mein leak (doosre user ka data!).

Fix Spring ka `TaskDecorator` hai: submit karne wale thread pe context capture karo, pool thread pe set karo, `finally` mein wapas saaf. Plain Java mein wahi mechanism:

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;

// Stand-in for SLF4J's MDC: a ThreadLocal map of diagnostic context
final class Mdc {
    private static final ThreadLocal<Map<String, String>> CTX = ThreadLocal.withInitial(TreeMap::new);
    static void put(String k, String v) { CTX.get().put(k, v); }
    static String get(String k) { return CTX.get().get(k); }
    static Map<String, String> copy() { return new TreeMap<>(CTX.get()); }
    static void set(Map<String, String> m) { CTX.get().clear(); CTX.get().putAll(m); }
    static void clear() { CTX.get().clear(); }
}

// Same shape as Spring's TaskDecorator: wrap the Runnable on the submitting thread
interface TaskDecorator extends UnaryOperator<Runnable> {}

class MdcTaskDecorator implements TaskDecorator {
    public Runnable apply(Runnable task) {
        Map<String, String> captured = Mdc.copy();          // runs on the caller (request) thread
        return () -> {
            Map<String, String> previous = Mdc.copy();
            Mdc.set(captured);                               // runs on the pool thread
            try {
                task.run();
            } finally {
                Mdc.set(previous);                           // never leak into the next task
            }
        };
    }
}

class DecoratingExecutor implements Executor {
    private final Executor delegate;
    private final TaskDecorator decorator;
    DecoratingExecutor(Executor delegate, TaskDecorator decorator) {
        this.delegate = delegate;
        this.decorator = decorator;
    }
    public void execute(Runnable r) { delegate.execute(decorator.apply(r)); }
}

public class Main {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        Executor plain = pool;
        Executor decorated = new DecoratingExecutor(pool, new MdcTaskDecorator());

        Mdc.put("traceId", "a1b2c3");
        Mdc.put("user", "aman");

        List<String> seen = new CopyOnWriteArrayList<>();
        CompletableFuture.runAsync(() -> seen.add("plain executor     -> traceId=" + Mdc.get("traceId")), plain).get();
        CompletableFuture.runAsync(() -> seen.add("decorated executor -> traceId=" + Mdc.get("traceId")
                + ", user=" + Mdc.get("user")), decorated).get();
        CompletableFuture.runAsync(() -> seen.add("next plain task    -> traceId=" + Mdc.get("traceId")
                + " (restored, no leak)"), plain).get();

        pool.shutdown();
        pool.awaitTermination(1, TimeUnit.SECONDS);
        seen.forEach(System.out::println);
        System.out.println("caller thread still has traceId=" + Mdc.get("traceId"));
    }
}
```

```output
plain executor     -> traceId=null
decorated executor -> traceId=a1b2c3, user=aman
next plain task    -> traceId=null (restored, no leak)
caller thread still has traceId=a1b2c3
```

Teeno lines ka sabak: plain executor pe context gayab; decorator ke saath pahunch gaya; aur `finally` restore ki wajah se usi pool thread ka agla task saaf mila. `finally` bhoolna = ThreadLocal leak ([mt-12](#/topic/mt-12)).

Spring mein:

| Context | Kaise propagate karein |
|---|---|
| MDC (custom keys) | Apna `TaskDecorator` (upar jaisa, `MDC.getCopyOfContextMap()` / `MDC.setContextMap()`) |
| Micrometer trace/observation + MDC | `ContextPropagatingTaskDecorator` (Framework 6.1+), jo Micrometer ki context-propagation library se registered ThreadLocals copy karta hai |
| `SecurityContext` | `DelegatingSecurityContextAsyncTaskExecutor` se executor wrap karo (ya decorator mein copy). `MODE_INHERITABLETHREADLOCAL` pools ke saath mat use karo: thread banate waqt ka context hamesha ke liye chipak jaata hai |
| Transaction | Propagate **nahi** hota, aur karna bhi nahi chahiye |

Boot mein ek `TaskDecorator` bean define karo toh auto-configured `applicationTaskExecutor` use khud laga leta hai. Apne custom executors pe `setTaskDecorator(...)` khud karna padta hai. Ek se zyada decorators chahiye (MDC + security) toh ek composite decorator banao.

```java nocheck
import org.springframework.core.task.support.ContextPropagatingTaskDecorator;

@Bean
TaskDecorator contextPropagatingTaskDecorator() {
    return new ContextPropagatingTaskDecorator();   // traces + MDC via Micrometer context-propagation
}
```

## Virtual threads aur `@Async`

```yaml
spring:
  threads:
    virtual:
      enabled: true          # Boot 3.2+, Java 21+
```

Isse Tomcat request handling, `applicationTaskExecutor` (`@Async`) aur scheduler virtual threads pe aa jaate hain. `@Async` ke liye ab koi pool nahi: har task ek naya virtual thread ([mt-13](#/topic/mt-13)). Kya badalta hai:

- **Queue aur pool size ka sawaal khatam**, par **limit bhi khatam**. 10,000 async tasks = 10,000 concurrent downstream calls. Downstream (DB pool, partner API) ko bachane ke liye concurrency limit lagao: `spring.task.execution.simple.concurrency-limit`, ya Spring 7 ka `@ConcurrencyLimit` method pe, ya semaphore.
- Pinning: Java 21-23 mein `synchronized` ke andar blocking I/O carrier thread pin karta tha. JEP 491 (Java 24) ke baad `synchronized` se pinning lagbhag khatam hai; native calls ab bhi pin karte hain.
- ThreadLocal-heavy context (MDC) har virtual thread pe naya hota hai, toh `TaskDecorator` ab bhi chahiye.
- CPU-bound kaam (image resize, PDF generation) ke liye virtual threads kuch nahi dete. Wahan bounded platform pool hi theek hai.

## `@Scheduled` (thoda sa)

```java nocheck
@Configuration
@EnableScheduling
class Jobs {

    @Scheduled(fixedDelay = 30_000)                                   // 30 s after the previous run ENDS
    void relayOutbox() { ... }

    @Scheduled(fixedRate = 60_000, initialDelay = 10_000)             // every 60 s from START to START
    void pushMetrics() { ... }

    @Scheduled(cron = "0 0 2 * * *", zone = "Asia/Kolkata")           // 02:00 IST daily; 6 fields, seconds first
    void nightlyReconciliation() { ... }
}
```

| Trap | Detail |
|---|---|
| Default scheduler = **1 thread** | Ek slow job baaki sab jobs ko late kar deta hai. `spring.task.scheduling.pool.size` badhao (ya virtual threads) |
| Har instance pe chalta hai | 5 pods = nightly job 5 baar. ShedLock (DB/Redis lock) ya leader election, ya Kubernetes CronJob |
| `fixedRate` aur slow job | Same task overlap nahi karta (agla run pichhle ke khatam hone ka wait karta hai), par runs pile up hoke back-to-back chalte hain |
| Exception | Log hoke agla run normal schedule pe. Alerting khud lagao |
| Spring cron 6 fields | Unix cron 5 fields ka hai; `"0 */5 * * * *"` = har 5 minute |

## Interview traps

### Trap 1: "Cache kaam nahi kar raha"

Controller `productService.getDetails(id)` call karta hai, jo andar `this.findById(id)` (`@Cacheable`) call karta hai. Har request DB maarti hai. **Kyun?** Self-invocation, proxy bypass. Fix: `@Cacheable` ko us method pe lagao jo bahar se call hota hai, ya `findById` ko alag bean mein le jao.

### Trap 2: `@Async` method jo `String` return karta hai

```java nocheck
@Async
public String generateReport(long id) { return "done-" + id; }

String r = reportService.generateReport(7);   // r == null
```

Proxy method ko executor pe bhejta hai aur turant return karta hai. `void`/`Future`/`CompletableFuture` ke alawa koi type ho toh caller ko `null` milta hai. Fix: `CompletableFuture<String>`.

### Trap 3: "Emails 20 minute late jaa rahi hain, CPU idle hai"

Boot default executor: 8 core threads + unbounded queue. Sab threads ek slow SMTP call pe blocked, baaki tasks queue mein. `max-size` set kiya tha par queue unbounded hone se kabhi use nahi hua. Fix: bounded queue, sahi pool size, alag executor, SMTP timeout.

### Trap 4: Logs mein trace id async part mein gayab

ThreadLocal context naye thread pe nahi jaata. `TaskDecorator` / `ContextPropagatingTaskDecorator`.

### Trap 5: Update ke baad bhi purani value

Evict commit se pehle hua, beech mein reader ne purani value dobara cache kar di. Transaction-aware cache manager ya after-commit evict, plus TTL.

### Trap 6: Deploy ke baad cache errors

Redis mein JDK-serialized purani class ke objects pade hain, nayi class ka `serialVersionUID` / fields alag. JSON serializer + DTO, aur shape badle toh key prefix version bump.

::: interview
"Ek slow product API hai, cache lagaoge?" ka achha jawab ek checklist hai: (1) data kitna stale chal sakta hai → TTL; (2) read/write ratio aur hit ratio ka andaaza; (3) local (Caffeine) ya shared (Redis), kitne instances; (4) key design (tenant, locale, version); (5) invalidation path: write pe evict, after commit; (6) stampede: `sync = true` / refresh-ahead; (7) Redis down ho toh `CacheErrorHandler` se DB pe fallback; (8) metrics: hit ratio, evictions, latency.
:::

## Quick recap

- Spring cache = `CacheInterceptor` proxy + `CacheManager` + `Cache`. Proxy rules lagte hain: self-invocation, private/final methods pe kuch nahi hota.
- `@Cacheable` hit pe method chalta hi nahi; `@CachePut` hamesha chalta hai aur cache update karta hai; `@CacheEvict` default method ke baad, exception pe nahi.
- Default key: params se (`SimpleKeyGenerator`), method naam nahi. Shared cache names pe collision. SpEL: `#id`, `#p0`, `#result`.
- `condition` call se pehle (cache use karna hai?), `unless` call ke baad (`#result` dekh ke store veto).
- `sync = true`: per-instance per-key ek loader; ek cache, `unless` nahi, doosre operations ke saath nahi.
- Default `ConcurrentMapCacheManager` mein TTL/size nahi. Caffeine = local, tez, per-pod copy, same reference. Redis = shared, network hop, serialization aur versioning ka dhyan.
- Evict-before-commit race → transaction-aware cache / after-commit evict, aur TTL hamesha.
- `@Async`: return `void` (exception → `AsyncUncaughtExceptionHandler`) ya `CompletableFuture`. Baaki types pe caller ko `null`.
- Boot default executor: core 8 + unbounded queue (max-size bekaar). Bounded queue, named executors, `CallerRunsPolicy`.
- ThreadLocal context (MDC, security, traces) async thread pe nahi jaata: `TaskDecorator`, `ContextPropagatingTaskDecorator`, `DelegatingSecurityContextAsyncTaskExecutor`. Transaction kabhi propagate nahi hota.
- Virtual threads: pool/queue nahi, toh concurrency limit khud lagao.
- `@Scheduled`: default 1 thread, har instance pe chalta hai (ShedLock), cron 6 fields.

::: card
@q Spring cache abstraction andar se kaise kaam karta hai?
@a `@EnableCaching` ek advisor register karta hai; caching annotations wale bean ka proxy banta hai. Proxy mein `CacheInterceptor` annotation padh ke key banata hai, `CacheManager.getCache(name)` se cache leta hai, hit pe method skip karke value return karta hai, miss pe method chala ke result `put` karta hai. Provider (Caffeine, Redis) `Cache`/`CacheManager` interfaces ke peeche hai.
:::

::: card
@q `@Cacheable`, `@CachePut` aur `@CacheEvict` mein farak?
@a `@Cacheable`: hit pe method nahi chalta, miss pe chala ke store. `@CachePut`: method hamesha chalta hai, result cache mein likhta hai. `@CacheEvict`: entry (ya `allEntries`) hatata hai, default method ke successful return ke baad. Updates ke liye aam taur pe evict behtar hai, kyunki put mein concurrent updates ka race hai.
:::

::: card
@q Default cache key kaise banta hai aur isme kya trap hai?
@a `SimpleKeyGenerator`: koi param nahi → `SimpleKey.EMPTY`, ek param → wahi param, kai → `SimpleKey(params)`. Method naam key mein nahi hota, toh do methods same cache aur same params share karein toh ek doosre ka result de denge. Alag cache names ya explicit SpEL key.
:::

::: card
@q `condition` aur `unless` mein kya farak hai?
@a `condition` method call se pehle evaluate hota hai aur decide karta hai ki cache use karna hai ya nahi (lookup aur put dono); `#result` available nahi. `unless` call ke baad chalta hai aur result dekh ke store karne se mana kar sakta hai, jaise `unless = "#result == null"`.
:::

::: card
@q `@Cacheable(sync = true)` kya karta hai aur iski limits?
@a Ek key pe concurrent misses mein sirf ek thread method chalata hai, baaki uske result ka wait karte hain (stampede protection). Limits: sirf ek cache naam, same method pe doosre cache operations nahi, `unless` support nahi, aur lock per JVM hai, toh N pods pe worst case N loads.
:::

::: card
@q Boot mein koi cache provider na ho toh kaunsa `CacheManager` milta hai, aur problem kya hai?
@a `ConcurrentMapCacheManager` (simple), jo plain `ConcurrentHashMap` hai: na TTL, na size limit, na eviction. Production mein memory leak aur hamesha-stale data. Caffeine (local) ya Redis (shared) configure karo.
:::

::: card
@q Caffeine aur Redis cache mein kab kya choose karoge?
@a Caffeine: in-process, nanosecond hits, par har pod ki alag copy aur same object reference. Reference data, hot small sets, short TTL ke liye. Redis: shared, sab pods consistent, ek jagah evict, par network hop aur serialization. Shared/bada data, cross-service. High scale pe dono: L1 Caffeine + L2 Redis.
:::

::: card
@q Redis cache mein JDK serialization se kya problem hoti hai?
@a Class ko `Serializable` hona padta hai, bytes bade hote hain, aur class ka shape badla toh purani entries deploy ke baad deserialize nahi hoti (`SerializationException`). JSON serializer + DTOs use karo aur shape badalne pe key prefix ka version bump karo.
:::

::: card
@q Cache mein JPA entity rakhna kyun bura idea hai?
@a Entity detached ho jaati hai; baad mein lazy association access → `LazyInitializationException`. Hibernate proxies serialize karna mushkil, aur entity mutable hai (Caffeine mein caller badle toh cache corrupt). DTO/record cache karo.
:::

::: card
@q `@CacheEvict` + `@Transactional` se stale data kaise aata hai?
@a Evict commit se pehle ho gaya; beech mein ek reader ne miss dekha, DB se purani (abhi committed nahi hui nayi value ke pehle wali) value padhi aur cache mein daal di. Commit ke baad bhi cache TTL tak stale. Fix: `TransactionAwareCacheManagerProxy` / `transactionAware()` (put/evict after commit), ya `@TransactionalEventListener(AFTER_COMMIT)` mein evict, aur hamesha TTL.
:::

::: card
@q Multiple pods pe local Caffeine cache ko consistent kaise rakhoge?
@a Pura consistent nahi rakh sakte, sirf staleness limit kar sakte ho: chhoti TTL (seconds), write pe Redis pub/sub ya Kafka se "evict key" broadcast jise har pod sune, ya wo data Redis (shared) mein rakho. Strict consistency wala data (balance) cache hi mat karo.
:::

::: card
@q `@Async` method kaunse return types le sakta hai?
@a `void` (exception `AsyncUncaughtExceptionHandler` ko), `CompletableFuture<T>` (exception future mein), ya `Future<T>`. `ListenableFuture` Spring 7 mein hat gaya. Koi aur type (jaise `String`) ho toh caller ko `null` milta hai kyunki proxy turant return karta hai.
:::

::: card
@q Spring Boot ka default `@Async` executor kya hai aur uska trap?
@a Boot `applicationTaskExecutor` deta hai: `ThreadPoolTaskExecutor`, core 8 threads, unbounded queue. Unbounded queue ki wajah se pool kabhi core se bada nahi hota, `max-size` bekaar; load pe tasks chupchaap queue mein jama hote hain. Plain Spring (bina Boot) mein `SimpleAsyncTaskExecutor` = har task naya thread. Virtual threads on → har task ek virtual thread.
:::

::: card
@q `void` `@Async` method ka exception kahan jaata hai?
@a Caller tak kabhi nahi. Spring use `AsyncUncaughtExceptionHandler` ko deta hai; default `SimpleAsyncUncaughtExceptionHandler` sirf log karta hai. `AsyncConfigurer.getAsyncUncaughtExceptionHandler()` override karke metric/alert lagao, ya `CompletableFuture` return karo taaki caller handle kare.
:::

::: card
@q `@Async` method mein MDC trace id ya `SecurityContext` kyun gayab ho jaata hai, aur fix?
@a Dono ThreadLocal pe hain aur task doosre thread pe chalta hai. Fix: `TaskDecorator` jo submit karne wale thread pe context capture kare, pool thread pe set kare aur `finally` mein restore kare. Traces ke liye `ContextPropagatingTaskDecorator`, security ke liye `DelegatingSecurityContextAsyncTaskExecutor`. Boot ek `TaskDecorator` bean ko auto-configured executor pe khud lagata hai.
:::

::: card
@q Caller ka `@Transactional` context `@Async` method ko milta hai?
@a Nahi. Transaction ThreadLocal pe bound hai, async method naye thread pe chalta hai. Woh apna naya transaction khol sakta hai (`@Transactional` lagao), par caller ka uncommitted data use nahi dikhega. Caller ke commit ke baad hi kaam shuru karna ho toh `@TransactionalEventListener(AFTER_COMMIT)` + async.
:::

::: card
@q Virtual threads on karne se `@Async` pe kya fark padta hai?
@a `applicationTaskExecutor` ek `SimpleAsyncTaskExecutor` ban jaata hai jo har task ke liye virtual thread banata hai: koi pool, koi queue nahi. Blocking I/O sasta ho jaata hai, par concurrency ki koi limit nahi bachti, toh downstream ko bachane ke liye concurrency limit (`spring.task.execution.simple.concurrency-limit`, `@ConcurrencyLimit`, semaphore) lagao. CPU-bound kaam ko koi fayda nahi.
:::

::: card
@q `@Scheduled` ke production traps kya hain?
@a Default scheduler mein 1 thread, toh ek slow job baaki ko late karta hai (`spring.task.scheduling.pool.size`). Har instance pe chalta hai, toh cluster mein duplicate runs: ShedLock ya leader election. Spring cron 6 fields ka hai (seconds pehle). `fixedRate` start-to-start, `fixedDelay` end-to-start. Exceptions sirf log hote hain.
:::

::: card
@q Redis down ho jaaye toh `@Cacheable` wali APIs ka kya hoga, aur kaise bachaoge?
@a By default cache exceptions propagate hote hain, toh har request fail. `CachingConfigurer` mein custom `CacheErrorHandler` do jo get/put/evict errors log kare aur ignore kare, taaki method DB se chal jaaye. Saath mein Redis client timeouts chhote rakho, warna har request timeout tak latki rahegi.
:::

::: quiz
@q `ProductService.getPage()` andar `this.findById(id)` call karta hai, aur `findById` pe `@Cacheable("products")` hai. Controller sirf `getPage()` call karta hai. Kya hoga?
@options
- `findById` ka result cache hoga aur dusri call pe hit hoga
- Cache kabhi use nahi hoga, har baar DB call hogi
- Spring startup pe error dega
- Sirf CGLIB proxy ke saath cache kaam karega
@answer 2
@explain Self-invocation: `this.findById()` proxy se nahi guzarta, toh `CacheInterceptor` chalta hi nahi. JDK aur CGLIB dono proxies ke saath yahi hota hai. Fix: annotation bahar se call hone wale method pe, ya `findById` alag bean mein.
:::

::: quiz
@q Ek hi cache `"items"` do methods use karte hain: `findPrice(long id)` aur `findStock(long id)`, dono bina explicit `key` ke. Kya risk hai?
@options
- Koi risk nahi, Spring method naam key mein daalta hai
- Dono ka key sirf `id` hai, toh ek method doosre ka cached result return kar sakta hai
- Spring dono ke liye alag caches automatically bana deta hai
- Compile error
@answer 2
@explain `SimpleKeyGenerator` ek param pe key = wahi param, method naam nahi. `findPrice(7)` ke baad `findStock(7)` ko price wala object mil sakta hai. Alag cache names ya explicit key do.
:::

::: quiz
@q `@Cacheable(cacheNames = "users", sync = true, unless = "#result == null")` mein kya galat hai?
@options
- Kuch nahi, ye valid combination hai
- `sync = true` ke saath `unless` support nahi hota
- `sync = true` sirf Redis ke saath chalta hai
- `unless` mein `#result` use nahi kar sakte
@answer 2
@explain `sync = true` ki limits: ek hi cache, same method pe aur cache operations nahi, aur `unless` support nahi. `condition` chal sakta hai. `#result` normal `unless` mein valid hai.
:::

::: quiz
@q `@CacheEvict(key = "#id")` + `@Transactional` update method hai. Kabhi kabhi update ke baad bhi purani value TTL tak dikhti hai. Sabse sahi explanation?
@options
- Redis eviction policy LRU hai
- Evict commit se pehle ho gaya, beech mein ek reader ne DB se purani value padh ke cache mein daal di
- `@CacheEvict` exception pe chalta hai
- Spring cache keys case-insensitive hain
@answer 2
@explain Evict-before-commit race. Reader ko uncommitted nayi value nahi dikhti, woh purani value cache kar deta hai. Transaction-aware cache manager (put/evict after commit) ya after-commit evict, plus TTL.
:::

::: quiz
@q Spring Boot app (virtual threads off) mein `spring.task.execution.pool.max-size=50` set kiya, baaki defaults. Load pe kitne `@Async` threads chalenge?
@options
- 50
- 8, kyunki queue unbounded hai aur max size tabhi kaam aata hai jab queue full ho
- Unlimited, har task naya thread
- 1
@answer 2
@explain Boot default: core 8, queue capacity unbounded. `ThreadPoolExecutor` core ke upar threads sirf queue full hone pe banata hai, aur unbounded queue kabhi full nahi hoti. `queue-capacity` bhi set karo tab max-size matter karega.
:::

::: quiz
@q `@Async public String build(long id)` ko call kiya. Caller ko kya milta hai?
@options
- Method ka result, async chalke
- `null`
- `CompletableFuture<String>`
- Compile error
@answer 2
@explain Proxy method ko executor pe submit karke turant return karta hai. `void`, `Future` ya `CompletableFuture` ke alawa kisi return type pe caller ko `null` milta hai. Result chahiye toh `CompletableFuture<String>` return karo.
:::

::: quiz
@q `void` `@Async` method ne `RuntimeException` phenka. Default behaviour?
@options
- Caller ke thread pe exception rethrow hota hai
- Exception `AsyncUncaughtExceptionHandler` ko jaata hai, jo default mein bas log karta hai
- Spring method ko 3 baar retry karta hai
- Application crash ho jaati hai
@answer 2
@explain `void` method ke paas exception wapas bhejne ka raasta nahi. Spring `SimpleAsyncUncaughtExceptionHandler` se log karta hai. Custom handler `AsyncConfigurer` se do, ya `CompletableFuture` return karo.
:::

::: quiz
@q Async task ke logs mein trace id nahi aa raha. Sabse sahi fix?
@options
- `@Async` method ko `synchronized` bana do
- Executor pe `TaskDecorator` (jaise `ContextPropagatingTaskDecorator`) lagao jo context capture karke pool thread pe set aur restore kare
- `InheritableThreadLocal` mode pool ke saath use karo
- Log level DEBUG kar do
@answer 2
@explain MDC/trace context ThreadLocal hai. `TaskDecorator` submit time pe capture aur execution time pe set/restore karta hai. Inheritable mode pool threads ke saath galat hai: context thread banate waqt chipak jaata hai aur baad ke tasks mein leak hota hai.
:::

::: quiz
@q Caffeine cache se mila `ProductDto` (mutable) ek controller ne response banate waqt modify kar diya (discount apply). Kya hoga?
@options
- Kuch nahi, Caffeine har get pe copy deta hai
- Cache ke andar ka object hi badal gaya, agle saare callers ko modified value milegi
- Caffeine `UnsupportedOperationException` phenkega
- Agla get miss hoga
@answer 2
@explain Caffeine reference store karta hai, copy nahi. Caller ka mutation cached object ko corrupt karta hai. Redis har read pe deserialize karke nayi copy deta hai, isliye wahan ye bug nahi dikhta. Cached values immutable rakho.
:::

::: quiz
@q 4 pods pe `@Scheduled(cron = "0 0 1 * * *")` wala billing job hai. Kya hoga, aur fix?
@options
- Spring khud ek pod choose karta hai, koi problem nahi
- Job har pod pe chalega (4 baar); ShedLock jaisa distributed lock ya leader election lagao
- Cron 5 fields ka hona chahiye, isliye job nahi chalega
- Job sirf pehle start hue pod pe chalega
@answer 2
@explain `@Scheduled` har JVM mein independently chalta hai. Cluster mein ek hi run chahiye toh ShedLock (DB/Redis lock), leader election, ya Kubernetes CronJob. Spring cron mein 6 fields hain (seconds first), toh ye expression valid hai: roz 01:00.
:::
