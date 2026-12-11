# What's new in Spring Boot 4 / Framework 7

Spring Framework 7.0 aur Spring Boot 4.0 November 2025 mein GA hue. Ye "major" release hai, matlab kuch cheezein toot-ti hain: baselines upar gaye, Jackson 3 aaya, Boot ka auto-configuration tukdon mein bata, kuch purani APIs hat gayi. Saath mein kuch kaam ke naye features aaye jo pehle libraries se aate the: built-in retry aur concurrency limits, first-class API versioning, HTTP service clients ka auto-config, programmatic bean registration, aur `RestTestClient`. Is chapter mein har change ka **kya, kyun, aur upgrade pe kya tootega**, phir Boot 3.x se migration checklist, aur interview mein kya poochha ja sakta hai.

Ek disclaimer: major releases ke baad bhi patch/minor versions (4.0.x, 4.1...) mein details badalti rehti hain. Jahan exact property ya class naam version pe depend kar sakta hai, wahan bataya hai. Upgrade ke waqt hamesha official migration guide aur release notes saath mein kholo.

## Baselines: Java, Jakarta EE, servers

| Cheez | Boot 3.x | Boot 4.x |
|---|---|---|
| Java minimum | 17 | 17 (unchanged) |
| Java recommended | 21 | **25** (latest LTS); 21 bhi poori tarah chalta hai |
| Jakarta EE | 10 (Servlet 6.0, JPA 3.1, Validation 3.0) | **11** (Servlet 6.1, Persistence 3.2, Bean Validation 3.1) |
| Hibernate ORM | 6.x | **7.x** ([spring-08](#/topic/spring-08)) |
| Embedded servers | Tomcat, Jetty, Undertow | Tomcat 11, Jetty 12.1. **Undertow hata diya** (Servlet 6.1 support nahi tha) |
| JSON default | Jackson 2 | **Jackson 3** |
| Kotlin | 1.9+ | 2.x baseline |

Java 17 minimum rehna achhi khabar hai: Boot 3 se upgrade ke liye JDK badalna zaroori nahi. Par Java 25 recommend karne ki wajah hai: virtual threads ki pinning problem (JEP 491, Java 24) solve ho chuki hai ([mt-13](#/topic/mt-13)), aur naye JDK ke startup/AOT improvements milte hain.

::: warn
Undertow use kar rahe ho toh Boot 4 pe seedha upgrade nahi hoga: Tomcat ya Jetty pe switch karna padega. Agar Undertow-specific config (buffer sizes, XNIO workers, handlers) hai, toh uska equivalent dhundo aur load test dobara chalao.
:::

## Jackson 3

Boot 4 ka sabse zyada code chhoone wala change. Jackson 3 ek naya major version hai, aur Boot 4 use default banata hai.

### Kya badla

| | Jackson 2 | Jackson 3 |
|---|---|---|
| Maven group / Java package | `com.fasterxml.jackson.core` / `com.fasterxml.jackson.databind` | **`tools.jackson.core`** / **`tools.jackson.databind`** |
| Annotations (`@JsonProperty`, `@JsonIgnore`...) | `com.fasterxml.jackson.annotation` | **Same package** (jackson-annotations Jackson 2 line se shared) |
| Mapper | `ObjectMapper` mutable, `configure()` se badlo | Immutable mappers, **builder** se banao (`JsonMapper.builder()...build()`) |
| Exceptions | `JsonProcessingException` checked (`IOException`) | `JacksonException` **unchecked** |
| `java.time` support | Alag module (`jackson-datatype-jsr310`) register karna padta tha | Built-in |
| Kuch defaults | Dates timestamps (numbers) the, etc. | Kuch defaults badle hain (jaise dates ISO strings) |

```java nocheck
// Jackson 2 style
import com.fasterxml.jackson.databind.ObjectMapper;
ObjectMapper om = new ObjectMapper();
om.configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);   // mutating a shared mapper
String json = om.writeValueAsString(order);                               // throws JsonProcessingException (checked)

// Jackson 3 style
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.DeserializationFeature;
JsonMapper mapper = JsonMapper.builder()
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
        .build();                                                          // immutable, thread-safe to share
String json = mapper.writeValueAsString(order);                           // JacksonException is unchecked
```

### Boot mein kya badla

- Boot ab Jackson 3 ka `JsonMapper` bean auto-configure karta hai. Customization ke liye Jackson 3 wale builder customizers (`JsonMapperBuilderCustomizer`) aate hain; purana `Jackson2ObjectMapperBuilderCustomizer` Jackson 2 world ka hai.
- `spring.jackson.*` properties ka idea wahi hai, par kuch keys Jackson 3 ke features ke hisaab se reorganize hui hain. Properties migrator (neeche) chalao.
- Boot ke Jackson helpers (jaise custom serializers register karne wala component annotation) ke bhi Jackson 3 wale naye naam aaye hain. Compile errors tumhe bata denge.
- **Jackson 2 support deprecated hai, hataya nahi gaya**: ek alag compatibility module se Jackson 2 auto-config abhi bhi le sakte ho, taaki upgrade do steps mein ho (pehle Boot 4, phir Jackson 3). Ye temporary raasta hai.
- Boot ek option bhi deta hai jisse Jackson 3 ke kuch naye defaults Jackson 2 jaise rakhe ja sakein, taaki API ka JSON shape achanak na badle. Exact property naam apne version ke docs mein dekho.

### Upgrade pe kya tootega (aur kaise pakdoge)

1. **Imports**: `com.fasterxml.jackson.databind.*` → `tools.jackson.databind.*`. Annotations ke imports **nahi** badalte, isliye entity/DTO classes mostly bach jaati hain; custom serializers, deserializers, modules aur mapper config code badlega.
2. **Checked exception handling**: `catch (JsonProcessingException e)` wale blocks ab compile ya behave alag karenge, kyunki Jackson 3 exceptions unchecked hain.
3. **JSON shape**: defaults badalne se dates, property order, ya empty values ka output badal sakta hai. Ye **silent API break** hai: tumhara code compile hoga, client ka parser tootega. `@JsonTest` snapshot tests ([spring-17](#/topic/spring-17)) is upgrade ke liye sabse kaam ki cheez hain.
4. **Third-party libraries**: koi library Jackson 2 pe depend karti hai (purane SDKs, kuch serializers) toh classpath pe dono versions aayenge. Dono alag packages mein hain toh conflict nahi, par config do jagah hoga.
5. Redis/Kafka JSON serializers bhi Jackson 3 wale variants mein aaye hain ([spring-15](#/topic/spring-15), [spring-16](#/topic/spring-16)); purane Jackson 2 wale deprecated.

::: interview
"Jackson 3 migration mein sabse bada risk kya hai?" Compile errors aasaan hain, IDE bata deta hai. Asli risk **silent JSON contract change** hai: default serialization badalne se API ka output thoda alag, aur mobile app ya partner integration toot jaata hai. Isliye: JSON contract tests/snapshots pehle likho, phir upgrade, phir diff dekho; zaroorat ho toh compatibility defaults on rakho aur dheere-dheere hatao.
:::

## Modular auto-configuration aur starters

Boot 3 tak saari auto-configurations ek bade `spring-boot-autoconfigure` jar mein thi (detail [spring-03](#/topic/spring-03) mein). Boot 4 ne ise **per-technology modules** mein tod diya: web MVC, JDBC, JPA, Kafka, Redis, security... har ek ka apna module, apna auto-config, aur apna starter.

Kyun:

- Classpath pe sirf wahi code jo tum use karte ho: chhota footprint, kam condition evaluation, behtar startup aur native image size.
- Har module ki clear ownership aur dependencies.
- AOT/native ke liye kam "kya pata classpath pe ho" wali uncertainty.

Upgrade pe kya badalta hai:

| Area | Kya hua | Kya karna hai |
|---|---|---|
| Auto-config class packages | Naye modules ke packages mein gayi (jaise JDBC wali `org.springframework.boot.jdbc.autoconfigure` jaise package mein) | `exclude = ...` aur `spring.autoconfigure.exclude` ke fully-qualified naam update karo |
| Starters | Kai starters ke naam zyada specific hue (jaise web MVC ke liye "webmvc" wala starter), purane naam deprecated aliases ke roop mein | Naye starter naam pe aao |
| Test support | Test slices bhi technology modules mein, technology-wise test starters | `@WebMvcTest`/`@DataJpaTest` ke imports aur test dependencies fix |
| "Classic" starters | Migration ke liye aise starters jo purana "sab kuch ek saath" classpath la dete hain | Pehle classic se upgrade karo, phir granular starters pe shift |

```xml
<!-- Step 1 of a migration: keep the old "everything" classpath -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-classic</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test-classic</artifactId>
    <scope>test</scope>
</dependency>
```

Classic starters ek bridge hain: app chal jaaye, phir dheere-dheere granular starters pe aao. Unhe permanent mat banao, warna modularization ka fayda hi nahi mila.

::: tip
Upgrade ke baad koi feature "achanak band" lag raha hai (jaise koi auto-configured bean nahi bana)? Pehla shak: uska module/starter ab classpath pe nahi hai, kyunki pehle woh monolithic jar ke saath free mein aa jaata tha. `--debug` ya `/actuator/conditions` se condition report dekho.
:::

## JSpecify null-safety

Spring ke apne `@Nullable`/`@NonNull`/`@NonNullApi` (package `org.springframework.lang`) ki jagah ab poora Spring portfolio **JSpecify** annotations use karta hai (`org.jspecify.annotations`): `@NullMarked` (is scope mein sab non-null by default) aur `@Nullable` (ye null ho sakta hai). Purane Spring annotations deprecated hain.

```java nocheck
// package-info.java
@NullMarked
package com.acme.orders;

import org.jspecify.annotations.NullMarked;
```

```java nocheck
import org.jspecify.annotations.Nullable;

@Service
class CouponService {
    // inside a @NullMarked package: parameters and returns are non-null unless marked
    @Nullable Coupon find(String code) { ... }          // callers must handle null
    Money apply(Money total, @Nullable Coupon coupon) { ... }
}
```

Fayda kya hai:

- **Ek standard**: pehle har library ka apna `@Nullable` tha (Spring, JetBrains, JSR-305, Checker...). JSpecify ek common spec hai jise kai tools aur libraries adopt kar rahe hain.
- **Kotlin interop**: Kotlin Spring APIs ko sahi nullable/non-null types ke roop mein dekhta hai (`String?` vs `String`), platform types kam.
- **Build-time checks**: NullAway jaisa tool (Error Prone plugin) `@NullMarked` code mein potential NPEs ko compile time pe pakad sakta hai. IntelliJ bhi in annotations ko samajhta hai.
- Runtime pe koi check nahi hota. Ye documentation + static analysis hai, `Optional` ka replacement nahi.

Upgrade impact: agar tumhare code mein `org.springframework.lang.Nullable` import hai toh deprecation warnings; JSpecify pe shift karo. Kotlin code mein kuch Spring APIs ki nullability zyada precise hone se naye compile errors aa sakte hain (achhe wale).

## Built-in resilience: `@Retryable` aur `@ConcurrencyLimit`

Pehle retry ke liye Spring Retry library ya Resilience4j chahiye tha ([spring-14](#/topic/spring-14)). Framework 7 ne basic resilience **core** mein daal di (package `org.springframework.resilience.annotation`):

```java nocheck
import org.springframework.resilience.annotation.ConcurrencyLimit;
import org.springframework.resilience.annotation.EnableResilientMethods;
import org.springframework.resilience.annotation.Retryable;

@Configuration
@EnableResilientMethods                        // turns on the proxies for @Retryable and @ConcurrencyLimit
class ResilienceConfig { }

@Service
class InventoryClient {

    @Retryable(includes = RemoteServiceException.class,
               maxRetries = 3, delay = 200, multiplier = 2.0, maxDelay = 2000, jitter = 50)
    public int stock(String sku) {
        return restClient.get().uri("/stock/{sku}", sku).retrieve().body(Integer.class);
    }

    @ConcurrencyLimit(10)                      // at most 10 concurrent executions of this method
    public Report heavyReport(long id) { ... }
}
```

- `@Retryable`: exception aaye toh method dobara chalao. Attributes: kaunse exceptions (`includes`/`excludes`), `maxRetries` (default 3, matlab total 4 attempts), `delay` (default 1 s), `multiplier` (exponential backoff), `maxDelay`, `jitter`. Reactive return types (`Mono`/`Flux`) pe ye Reactor ke retry operators ke saath kaam karta hai.
- `@ConcurrencyLimit(n)`: ek method ke concurrent executions ko `n` tak limit karta hai; extra callers wait karte hain. Virtual threads ke saath bahut kaam ka: virtual threads ka koi pool limit nahi hota, toh slow downstream (DB, partner API) ko yahi bachata hai.
- Programmatic version: `RetryTemplate` + `RetryPolicy` ab `spring-core` (`org.springframework.core.retry`) mein. Retries khatam hone pe ye ek `RetryException` phenkta hai jisme last failure cause ke roop mein hota hai.
- Dono **proxy-based** hain: self-invocation pe kaam nahi karte, `private` methods pe nahi ([spring-05](#/topic/spring-05)).

Plain Java mein ek chhota look-alike, taaki dikhe interceptor andar kya karta hai: retryable exception pe backoff ke saath dobara (delays sirf log hote hain, sleep nahi), non-retryable pe turant fail, aur ek `Semaphore` jo concurrency limit karta hai.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// Simplified look-alikes of Framework 7's @Retryable and @ConcurrencyLimit
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
@interface Retryable {
    int maxRetries() default 3;
    long delay() default 1000;
    double multiplier() default 1.0;
    long maxDelay() default Long.MAX_VALUE;
    Class<? extends Throwable>[] includes() default { RuntimeException.class };
}

@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
@interface ConcurrencyLimit { int value(); }

class RemoteException extends RuntimeException {
    RemoteException(String m) { super(m); }
}

interface StockClient {
    @Retryable(maxRetries = 3, delay = 200, multiplier = 2.0, includes = RemoteException.class)
    int stock(String sku);

    @ConcurrencyLimit(2)
    void slowCall();
}

class FlakyStockClient implements StockClient {
    private final Map<String, Integer> calls = new TreeMap<>();
    final AtomicInteger inFlight = new AtomicInteger();
    final AtomicInteger maxInFlight = new AtomicInteger();

    public int stock(String sku) {
        int n = calls.merge(sku, 1, Integer::sum);
        if (sku.equals("sku-1") && n <= 2) throw new RemoteException("503 from inventory");
        if (sku.equals("sku-2")) throw new RemoteException("connection reset");
        if (sku.equals("sku-3")) throw new IllegalArgumentException("unknown sku");
        return 42;
    }

    public void slowCall() {
        int now = inFlight.incrementAndGet();
        maxInFlight.accumulateAndGet(now, Math::max);
        try { Thread.sleep(5); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        inFlight.decrementAndGet();
    }
}

// What the resilience interceptor does, minus the sleeping (delays are only logged)
class ResilienceProxy implements InvocationHandler {
    private final Object target;
    private final Map<Method, Semaphore> limits = new ConcurrentHashMap<>();
    final List<String> log = Collections.synchronizedList(new ArrayList<>());

    ResilienceProxy(Object target) { this.target = target; }

    public Object invoke(Object proxy, Method m, Object[] args) throws Throwable {
        ConcurrencyLimit limit = m.getAnnotation(ConcurrencyLimit.class);
        if (limit != null) {
            Semaphore s = limits.computeIfAbsent(m, k -> new Semaphore(limit.value()));
            s.acquire();                                     // extra callers wait (blocking)
            try { return call(m, args); } finally { s.release(); }
        }
        return call(m, args);
    }

    private Object call(Method m, Object[] args) throws Throwable {
        Retryable r = m.getAnnotation(Retryable.class);
        String call = m.getName() + (args == null ? "()" : "(" + args[0] + ")");
        long delay = r == null ? 0 : r.delay();
        for (int attempt = 1; ; attempt++) {
            try {
                return m.invoke(target, args);
            } catch (InvocationTargetException e) {
                Throwable cause = e.getCause();
                boolean retryable = r != null && Arrays.stream(r.includes()).anyMatch(c -> c.isInstance(cause));
                if (!retryable || attempt > r.maxRetries()) {
                    log.add(call + " gave up after " + attempt + " attempt(s): " + cause.getMessage());
                    throw cause;
                }
                log.add(call + " attempt " + attempt + " failed, next try in " + delay + " ms");
                delay = Math.min((long) (delay * r.multiplier()), r.maxDelay());
            }
        }
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        FlakyStockClient real = new FlakyStockClient();
        ResilienceProxy handler = new ResilienceProxy(real);
        StockClient client = (StockClient) Proxy.newProxyInstance(
                StockClient.class.getClassLoader(), new Class<?>[] { StockClient.class }, handler);

        for (String sku : List.of("sku-1", "sku-2", "sku-3")) {
            try {
                System.out.println(sku + " -> " + client.stock(sku));
            } catch (RuntimeException e) {
                System.out.println(sku + " -> failed: " + e.getClass().getSimpleName());
            }
        }
        handler.log.forEach(line -> System.out.println("  " + line));

        try (ExecutorService vt = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 20; i++) vt.submit(client::slowCall);
        }
        System.out.println("20 calls done, max concurrent <= 2: " + (real.maxInFlight.get() <= 2));
    }
}
```

```output
sku-1 -> 42
sku-2 -> failed: RemoteException
sku-3 -> failed: IllegalArgumentException
  stock(sku-1) attempt 1 failed, next try in 200 ms
  stock(sku-1) attempt 2 failed, next try in 400 ms
  stock(sku-2) attempt 1 failed, next try in 200 ms
  stock(sku-2) attempt 2 failed, next try in 400 ms
  stock(sku-2) attempt 3 failed, next try in 800 ms
  stock(sku-2) gave up after 4 attempt(s): connection reset
  stock(sku-3) gave up after 1 attempt(s): unknown sku
20 calls done, max concurrent <= 2: true
```

`sku-1` teesri attempt pe chal gaya, `sku-2` ne 3 retries (4 attempts) ke baad haar maani, aur `sku-3` ka `IllegalArgumentException` retry list mein nahi tha toh pehli baar mein hi fail. 20 virtual threads ne `slowCall` maara, par ek waqt mein 2 se zyada kabhi andar nahi gaye.

### Kab core resilience, kab Resilience4j?

| Zaroorat | Framework 7 core | Resilience4j |
|---|---|---|
| Simple retry with backoff + jitter | ✓ | ✓ |
| Concurrency limit (bulkhead jaisa) | ✓ (`@ConcurrencyLimit`) | ✓ (Bulkhead) |
| Circuit breaker | ✗ | ✓ |
| Rate limiter, time limiter | ✗ | ✓ |
| Metrics, events, per-instance config via properties | Basic | Rich (Micrometer, Actuator) |
| Extra dependency | Nahi | Haan |

Rule of thumb: ek-do methods pe retry chahiye toh core kaafi hai. Downstream ke saath circuit breaker, rate limiting, aur per-service config chahiye toh Resilience4j (ya Spring Cloud Circuit Breaker). Aur retry sirf **idempotent** operations pe lagao: payment POST ko bina idempotency key ke retry kiya toh double charge ([hld-17](#/topic/hld-17)).

## API versioning

Framework 7 mein API versioning first-class hai. Pehle log URL mein `/v1/`, `/v2/` daal ke alag controllers ya custom `RequestCondition` likhte the. Ab mapping pe `version` attribute hai, aur version kahan se padhna hai woh ek jagah configure hota hai.

```java nocheck
@RestController
@RequestMapping("/accounts")
class AccountController {

    @GetMapping(path = "/{id}", version = "1.0")
    AccountV1 getV1(@PathVariable long id) { ... }

    @GetMapping(path = "/{id}", version = "1.1+")       // 1.1 and every later version, until a newer mapping exists
    AccountV2 get(@PathVariable long id) { ... }
}
```

```java nocheck
import org.springframework.web.servlet.config.annotation.ApiVersionConfigurer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
class ApiVersionConfig implements WebMvcConfigurer {
    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        configurer.useRequestHeader("API-Version");     // or a query param, a path segment, a media type parameter
    }
}
```

Boot mein yahi `spring.mvc.apiversion.*` properties se bhi configure hota hai (jaise header ka naam, default version, supported versions). Exact property keys apne Boot version ke docs mein dekho.

Concepts jo yaad rakhne layak hain:

- **Version source**: header (`API-Version: 1.1`), query param (`?version=1.1`), path segment (`/v1.1/accounts`), ya media type parameter (`Accept: application/json;version=1.1`). Ek hi strategy choose karo.
- **Fixed vs baseline**: `"1.0"` sirf us version pe match; `"1.1+"` 1.1 aur aage ke versions pe, jab tak koi naya mapping us version ko "override" na kare. Isse har naye version pe har endpoint copy nahi karna padta: sirf jo endpoints badle, unka naya mapping.
- **Validation**: request ka version supported list mein nahi hai toh framework 400 jaisa error deta hai, aur version required hai par nahi diya toh bhi; default version configure kar sakte ho.
- **Deprecation**: purane versions ke liye deprecation handler response headers (jaise `Deprecation`, `Sunset`, `Link`) bhej sakta hai taaki clients ko pata chale.
- Client side bhi support hai: `RestClient`/`WebClient` aur HTTP service clients request mein version daal sakte hain. `WebFlux` mein bhi same model hai.

::: interview
"API versioning kaise karoge?" Pehle strategies aur trade-offs bolo: URL path (visible, cache-friendly, par resource URI badalta hai), header (saaf URIs, par browser se test aur CDN caching ke liye `Vary` ka dhyan), media type (REST purist, complex). Phir bolo ki Spring 7 mein `@GetMapping(version = "1.1+")` aur `ApiVersionConfigurer` se ye built-in hai, baseline versions se endpoints copy nahi karne padte, aur deprecation headers se clients ko migrate karwate ho. Breaking change ki definition aur sunset policy bhi mention karo.
:::

## HTTP service clients aur `@ImportHttpServices`

Spring 6 ne declarative HTTP interfaces diye the: interface likho, `@HttpExchange` annotations lagao, aur Spring proxy bana ke `RestClient`/`WebClient` se call karta hai (Feign jaisa, par Spring ka apna; [spring-13](#/topic/spring-13)). Problem thi setup: har interface ke liye `HttpServiceProxyFactory` ka boilerplate. Framework 7 + Boot 4 ne ise **groups** aur auto-config se simple kar diya.

```java nocheck
import org.springframework.web.service.annotation.GetExchange;
import org.springframework.web.service.annotation.HttpExchange;
import org.springframework.web.service.annotation.PostExchange;

@HttpExchange("/repos")
interface RepoClient {
    @GetExchange("/{owner}/{repo}")
    RepoDto get(@PathVariable String owner, @PathVariable String repo);

    @PostExchange("/{owner}/{repo}/issues")
    IssueDto createIssue(@PathVariable String owner, @PathVariable String repo, @RequestBody NewIssue body);
}
```

```java nocheck
import org.springframework.web.service.registry.ImportHttpServices;

@Configuration
@ImportHttpServices(group = "github", types = { RepoClient.class, UserClient.class })
@ImportHttpServices(group = "payments", basePackages = "com.acme.clients.payments")
class HttpClientsConfig { }
```

```yaml
spring:
  http:
    serviceclient:          # Boot's per-group client settings; check the exact keys for your version
      github:
        base-url: https://api.github.com
      payments:
        base-url: https://payments.internal
        read-timeout: 2s
```

Ab `RepoClient` ek normal bean hai, inject karo aur call karo. Ek **group** ke saare interfaces ek hi configured `RestClient` share karte hain (base URL, timeouts, auth headers, interceptors). Group-level customization ke liye configurer beans hain. Fayda: Feign jaisi convenience, bina extra library, aur Spring ke apne `RestClient` (observability, error handling, API versioning) ke saath.

## Programmatic bean registration: `BeanRegistrar`

Kabhi beans conditionally ya loop mein register karne hote hain (har tenant ke liye ek client, config file ki har entry ke liye ek bean). Pehle iske liye `BeanDefinitionRegistryPostProcessor` likhna padta tha, jo low-level aur AOT/native ke liye unfriendly hai. Framework 7 ka `BeanRegistrar` ek saaf, first-class API hai:

```java nocheck
import org.springframework.beans.factory.BeanRegistrar;
import org.springframework.beans.factory.BeanRegistry;
import org.springframework.core.env.Environment;

class TenantClientsRegistrar implements BeanRegistrar {

    @Override
    public void register(BeanRegistry registry, Environment env) {
        registry.registerBean("auditLog", AuditLog.class);

        for (String tenant : env.getProperty("app.tenants", String[].class, new String[0])) {
            registry.registerBean("client-" + tenant, TenantClient.class, spec -> spec
                    .lazyInit()
                    .supplier(ctx -> new TenantClient(tenant, ctx.bean(AuditLog.class))));
        }

        if (env.matchesProfiles("dev")) {
            registry.registerBean(FakeSmsSender.class);
        }
    }
}

@Configuration
@Import(TenantClientsRegistrar.class)       // registrars are imported, not component-scanned
class AppConfig { }
```

Kotlin mein iska ek DSL version bhi hai. Interview angle: "`@Bean` methods static hain (compile time pe tay), `BeanRegistrar` dynamic registration ke liye hai jo phir bhi AOT-friendly hai."

## Testing changes (short)

Detail [testing chapter](#/topic/spring-17) mein hai; yahan sirf Boot 4 / Framework 7 ke points:

- `@MockBean`/`@SpyBean` **hata diye gaye**. `@MockitoBean`/`@MockitoSpyBean` (Framework 6.2+) use karo.
- **`RestTestClient`**: naya fluent test client, `RestClient` ke upar, `WebTestClient` jaisa API, WebFlux dependency ke bina. Controller, `MockMvc`, application context ya live server se bind hota hai.
- Test slices modular modules mein, imports aur test starters badle.
- JUnit 6 line ke saath alignment; JUnit 4 support (`SpringRunner`) deprecated.
- Test context caching mein improvements (jaise idle cached contexts ko pause karna).

```java nocheck
RestTestClient client = RestTestClient.bindToController(new AccountController(service)).build();

client.get().uri("/accounts/7")
      .header("API-Version", "1.1")
      .exchange()
      .expectStatus().isOk()
      .expectBody(AccountV2.class)
      .value(a -> assertThat(a.id()).isEqualTo(7));
```

## Removals aur deprecations

Major version ka matlab purana kachra saaf. Ye list exhaustive nahi, sirf woh jo aam apps ko lagti hai:

| Kya gaya / deprecated | Kya use karo |
|---|---|
| Undertow support (Boot) | Tomcat ya Jetty |
| `@MockBean` / `@SpyBean` (Boot) | `@MockitoBean` / `@MockitoSpyBean` |
| `ListenableFuture` (Framework) | `CompletableFuture` |
| `javax.annotation.*` (`@PostConstruct` ka javax version) aur `javax.inject.*` support (Framework) | `jakarta.annotation.*`, `jakarta.inject.*` |
| Spring ka apna `spring-jcl` logging bridge | Apache Commons Logging 1.3 (seedha) |
| `org.springframework.lang.Nullable` & co. (deprecated) | JSpecify `@Nullable` / `@NullMarked` |
| Jackson 2 auto-config (deprecated, compat module mein) | Jackson 3 |
| Purane path matching options (suffix patterns jaise) aur `AntPathMatcher` ka web usage | `PathPatternParser` (Spring 6 se default) |
| JUnit 4 support (deprecated) | JUnit Jupiter |
| Kuch starters ke purane naam (deprecated aliases) | Naye modular starters |
| Executable jar ke embedded launch scripts (Boot) | systemd/container entrypoint |

Upgrade ke waqt pehle Boot 3.5 pe saare deprecation warnings saaf karo: 3.x mein jo deprecated tha, wahi zyada tar 4.0 mein gaya hai.

## Spring Security 7 notes

Spring Security 7 Boot 4 ke saath aata hai ([spring-11](#/topic/spring-11), [spring-12](#/topic/spring-12)). Kaam ki baatein:

- **Lambda DSL hi ek raasta**: purana `.and()` chaining wala style hata diya gaya. `http.authorizeHttpRequests(auth -> auth...)` jaisa lambda config hi chalega. Security 6.x pe hi isme shift ho jao.
- **`AuthorizationManager` everywhere**: purane `AccessDecisionManager`/voters wale APIs hat gaye hain. Custom authorization logic `AuthorizationManager` se.
- **Request matchers**: Spring MVC ke path pattern parser pe based `PathPatternRequestMatcher` default hai; purane Ant/MVC request matchers deprecated/removed. Purane custom matchers wale code ko update karna padega.
- **Spring Authorization Server** ab Spring Security project ke andar aa gaya hai (alag project nahi raha), toh uske versions Security ke saath chalte hain.
- **Multi-factor authentication** ke liye framework-level support aaya hai (jaise ek user ke liye kai authentication factors require karna). Exact API apne version ke docs mein dekho.
- Spring Cloud ka naya release train Boot 4 ke saath compatible hai; Boot 4 upgrade karte waqt Spring Cloud BOM bhi matching train pe le jao, warna `NoSuchMethodError` jaisi runtime errors.

## Aur kya naya hai (short list)

- **Observability**: Micrometer + OpenTelemetry ka better integration, aur Boot 4 mein OpenTelemetry ke liye ek dedicated starter. Sleuth Boot 3 se hi gone hai ([spring-14](#/topic/spring-14)).
- **Virtual threads**: `spring.threads.virtual.enabled=true` pehle jaisa; Java 25 pe pinning ki tension kam.
- **Hibernate 7 / Persistence 3.2**: Hibernate ke native `save/update/saveOrUpdate` gaye, JPA methods hi ([spring-08](#/topic/spring-08)).
- **Ecosystem**: Spring Data, Spring Kafka, Spring Batch, Micrometer sab ke naye major/minor versions Boot 4 BOM mein aaye. Spring Retry library ka basic kaam ab Framework 7 core mein hai, aur ecosystem projects (jaise Spring Kafka 4) bhi us taraf shift ho rahe hain.
- **Native images / AOT**: modular auto-config aur `BeanRegistrar` dono AOT-friendliness badhate hain; GraalVM ke naye version ki zaroorat ho sakti hai.

## Boot 3.x se migration checklist

```mermaid
flowchart TD
    A["Boot 3.x app"] --> B["Upgrade to latest 3.5.x, fix every deprecation warning"]
    B --> C["JDK 17+ (ideally 21 or 25), build plugins updated"]
    C --> D["Bump to Boot 4.0 + matching Spring Cloud train (use classic starters first)"]
    D --> E["Run properties migrator, fix compile errors (Jackson 3, tests, removed APIs)"]
    E --> F["JSON contract tests, full test suite, load test"]
    F --> G["Move to modular starters, drop compat modules"]
```

1. **Pehle Boot 3.5.x pe aao** aur saari deprecation warnings saaf karo (`@MockBean`, purani Security DSL, deprecated properties). 3.x ka deprecated hi 4.0 ka removed hai.
2. **JDK**: 17 kaafi hai, par 21/25 pe jao toh virtual threads aur performance ka fayda. Maven/Gradle plugins (compiler, surefire, Boot plugin) update karo.
3. **BOMs**: Boot 4 parent/BOM, aur Spring Cloud ka matching release train. Third-party starters (Resilience4j, ShedLock, Springdoc, Testcontainers) ke Boot 4 compatible versions.
4. **Classic starters se shuru karo** agar app bada hai, taaki pehla step sirf "compile aur chalao" ho.
5. **`spring-boot-properties-migrator`** dependency runtime pe add karo: startup pe renamed/removed properties ki report deta hai aur temporarily purane naam map karta hai. Fix karke hata do.
6. **Jackson 3**: imports (`tools.jackson`), custom serializers/modules, mapper customizers, checked exception handling. JSON snapshot tests chalao; zaroorat ho toh compat defaults/Jackson 2 module temporarily.
7. **Server**: Undertow → Tomcat/Jetty.
8. **Tests**: `@MockitoBean`, test slice imports, test starters, JUnit 4 leftovers.
9. **Security 7**: lambda DSL, `AuthorizationManager`, request matchers.
10. **Persistence**: Hibernate 7 migration guide padho; native queries aur custom types test karo.
11. **Auto-config excludes**: naye packages.
12. **Automation**: OpenRewrite jaise tools ke Spring Boot 4 migration recipes mechanical kaam (imports, renamed APIs, properties) kar dete hain. Output review karo, andhe hoke merge mat karo.
13. **Verify**: full test suite, contract tests, staging pe load test, startup time aur memory compare. Rollout canary se.

::: tip
Microservices ke fleet mein ek-ek service upgrade karo, sabse simple (kam dependencies) se shuru. Shared internal libraries (common-security, common-logging) ko pehle dono versions ke saath compatible banao, warna saari services ek saath upgrade karni padengi.
:::

## Interview mein kya poochha ja sakta hai

| Sawaal | Jawab ka skeleton |
|---|---|
| "Boot 4 mein naya kya hai?" | Baselines (Java 17, 25 recommended, Jakarta EE 11), Jackson 3, modular auto-config, JSpecify, core `@Retryable`/`@ConcurrencyLimit`, API versioning, HTTP service client groups, `BeanRegistrar`, `RestTestClient` |
| "Upgrade kaise plan karoge?" | 3.5 pe deprecations saaf → JDK/BOMs → classic starters → properties migrator → Jackson + tests + security fixes → contract/load tests → modular starters |
| "Jackson 3 ka risk?" | Package rename compile errors (aasaan), silent JSON shape change (khatarnaak) → snapshot tests |
| "Resilience4j abhi bhi chahiye?" | Retry/concurrency limit core mein hain; circuit breaker, rate limiter, rich metrics ke liye Resilience4j |
| "API versioning Spring 7 mein?" | `version` attribute, `ApiVersionConfigurer`/properties, header/param/path/media type, baseline `1.1+`, deprecation headers |
| "JSpecify kyun?" | Ek standard null-safety annotation set, Kotlin interop, NullAway se compile-time NPE checks; runtime check nahi |
| "`@MockBean` kahan gaya?" | Boot 4 mein removed; `@MockitoBean` (Framework 6.2+) |

::: interview
Ek strong jawab mein "kya" ke saath "kyun" aur "risk" bhi hota hai. Jaise: "Boot 4 ne auto-configuration ko modules mein toda taaki classpath aur startup halka ho aur AOT/native behtar chale; iska cost ye hai ki upgrade pe auto-config packages aur starter names badalte hain, isliye humne classic starters se migrate kiya aur phir granular starters pe gaye."
:::

## Quick recap

- Boot 4.0 + Framework 7.0: November 2025 GA. Java 17 minimum, Java 25 recommended; Jakarta EE 11 (Servlet 6.1, Persistence 3.2, Validation 3.1); Hibernate 7; Tomcat 11 / Jetty 12.1; Undertow gone.
- Jackson 3 default: `tools.jackson` packages, annotations same package, immutable builder-based mappers, unchecked exceptions, kuch defaults badle. Jackson 2 support deprecated (compat module). Silent JSON changes ke liye snapshot tests.
- Auto-configuration per-technology modules + starters mein; packages aur starter names badle; migration ke liye classic starters.
- JSpecify `@NullMarked`/`@Nullable` poore portfolio mein; Spring ke purane nullness annotations deprecated; Kotlin aur NullAway ko fayda.
- Core resilience: `@Retryable` (backoff, jitter, includes/excludes) aur `@ConcurrencyLimit`, `@EnableResilientMethods` se on; `RetryTemplate` `spring-core` mein. Proxy rules lagte hain. Circuit breaker ke liye ab bhi Resilience4j.
- API versioning: `@GetMapping(version = "1.1+")`, `ApiVersionConfigurer` / `spring.mvc.apiversion.*`, header/param/path/media type, deprecation headers.
- HTTP service clients: `@HttpExchange` interfaces, `@ImportHttpServices` groups, Boot se per-group config.
- `BeanRegistrar`: programmatic, AOT-friendly bean registration, `@Import` se.
- Testing: `@MockBean` removed → `@MockitoBean`; `RestTestClient` naya.
- Removed: `ListenableFuture`, javax annotation/inject support, `spring-jcl`, Undertow; Security 7 mein `.and()` DSL gaya, `AuthorizationManager` everywhere.
- Migration: 3.5 pe deprecations → BOMs/JDK → classic starters → properties migrator → Jackson/tests/security → verify → modular starters.

::: card
@q Spring Boot 4 / Framework 7 ke baselines kya hain?
@a Java 17 minimum (Java 25 recommended), Jakarta EE 11: Servlet 6.1, Jakarta Persistence 3.2, Bean Validation 3.1. Hibernate ORM 7.x, Tomcat 11 / Jetty 12.1. Undertow support hata diya gaya. Dono November 2025 mein GA hue.
:::

::: card
@q Jackson 3 mein main changes kya hain?
@a Maven group aur Java packages `tools.jackson.*` ho gaye, par annotations `com.fasterxml.jackson.annotation` mein hi hain. Mappers immutable hain aur builder (`JsonMapper.builder()`) se bante hain, exceptions unchecked (`JacksonException`) hain, `java.time` support built-in hai, aur kuch default serialization settings badle hain.
:::

::: card
@q Jackson 3 upgrade ka sabse bada risk kya hai?
@a Compile errors nahi (woh IDE bata deta hai), balki silent JSON contract change: badle defaults se API output thoda alag ho jaata hai aur clients toot jaate hain. Pehle JSON snapshot/contract tests (`@JsonTest`) likho, phir upgrade karke diff dekho. Zaroorat ho toh Boot ke compatibility defaults ya Jackson 2 compat module temporarily use karo.
:::

::: card
@q Boot 4 ka modular auto-configuration kya hai aur upgrade pe kya tootega?
@a Ek bade `spring-boot-autoconfigure` jar ki jagah har technology ka apna module aur starter, toh classpath pe sirf use hui technologies. Upgrade pe auto-config classes ke packages badle (excludes fix karo), kai starters ke naam badle, test slices ke imports badle. Migration ke liye "classic" starters purana sab-kuch-ek-saath classpath dete hain.
:::

::: card
@q JSpecify kya hai aur Spring ne ise kyun adopt kiya?
@a Null-safety annotations ka ek common standard: `@NullMarked` (scope mein sab non-null by default) aur `@Nullable`. Spring ke apne `org.springframework.lang` annotations deprecated hain. Fayde: ek standard, Kotlin ko sahi nullable types, NullAway jaise tools se compile-time NPE detection. Runtime pe koi check nahi.
:::

::: card
@q Framework 7 mein `@Retryable` kaise use karte ho?
@a `@EnableResilientMethods` se on karo, phir method pe `@Retryable(includes = X.class, maxRetries = 3, delay = ..., multiplier = ..., maxDelay = ..., jitter = ...)`. Proxy-based hai, toh self-invocation aur private methods pe nahi chalta. Programmatic ke liye `RetryTemplate` + `RetryPolicy` (`spring-core`). Sirf idempotent operations retry karo.
:::

::: card
@q `@ConcurrencyLimit` kis kaam ka hai, khaaskar virtual threads ke saath?
@a Ek method ke concurrent executions ko N tak limit karta hai; extra callers wait karte hain. Virtual threads ke saath koi pool size limit nahi bachta, toh hazaaron threads ek saath slow DB ya partner API maar sakte hain. `@ConcurrencyLimit` us downstream ko bachata hai, bulkhead jaisa.
:::

::: card
@q Framework 7 ki core resilience ke baad Resilience4j kab chahiye?
@a Core mein retry aur concurrency limit hai. Circuit breaker, rate limiter, time limiter, rich metrics/events aur per-instance property config ke liye Resilience4j (ya Spring Cloud Circuit Breaker) chahiye. Simple retry ke liye core kaafi hai, extra dependency nahi.
:::

::: card
@q Spring 7 mein API versioning kaise kaam karti hai?
@a Mapping pe `version` attribute: `@GetMapping(path = "/{id}", version = "1.0")`, ya baseline `"1.1+"` (1.1 aur aage, jab tak naya mapping na aaye). Version kahan se padhna hai (header, query param, path segment, media type parameter) `ApiVersionConfigurer` ya Boot properties se. Unsupported/missing version pe error, default version configure ho sakta hai, aur deprecation headers se clients ko sunset bata sakte ho.
:::

::: card
@q Baseline version (`"1.1+"`) ka fayda kya hai?
@a Har naye API version pe saare endpoints copy nahi karne padte. Endpoint jo 1.1 mein badla tha woh 1.2, 1.3 pe bhi khud match hota hai; sirf jis endpoint ka behaviour naye version mein badla, uska naya mapping likho.
:::

::: card
@q `@ImportHttpServices` kya karta hai?
@a `@HttpExchange` interfaces ko groups mein register karke unke proxies beans bana deta hai. Ek group ke saare interfaces ek configured `RestClient` share karte hain (base URL, timeouts, auth), aur Boot per-group properties se config deta hai. Feign jaisi declarative convenience, bina extra library, `HttpServiceProxyFactory` boilerplate ke bina.
:::

::: card
@q `BeanRegistrar` kya hai aur `@Bean` se kaise alag hai?
@a Framework 7 ka programmatic bean registration API: `register(BeanRegistry registry, Environment env)` mein loop/conditions ke saath beans register karo (supplier, lazy, scope), aur class ko `@Import` karo. `@Bean` methods static declarations hain; `BeanRegistrar` dynamic registration ke liye hai, `BeanDefinitionRegistryPostProcessor` se saaf aur AOT-friendly.
:::

::: card
@q `RestTestClient` kya hai?
@a Framework 7 ka test client: `WebTestClient` jaisa fluent API (`exchange().expectStatus().isOk().expectBody(...)`), par `RestClient` pe based, toh WebFlux dependency nahi chahiye. Controller, `MockMvc`, application context ya live server (`RANDOM_PORT`) se bind ho sakta hai.
:::

::: card
@q Boot 4 / Framework 7 mein kya hataya gaya jo aam apps ko lagta hai?
@a Undertow, `@MockBean`/`@SpyBean`, `ListenableFuture`, `javax.annotation`/`javax.inject` support, `spring-jcl` (ab Commons Logging 1.3), purane path matching options. Deprecated: Jackson 2 auto-config, Spring ke nullness annotations, JUnit 4 support, kuch purane starter names.
:::

::: card
@q Spring Security 7 mein kya badla?
@a `.and()` wala chaining DSL gaya, sirf lambda DSL. `AccessDecisionManager`/voters ki jagah `AuthorizationManager`. `PathPatternRequestMatcher` default, purane Ant/MVC matchers deprecated/removed. Spring Authorization Server Security project mein merge hua, aur MFA ke liye framework support aaya.
:::

::: card
@q Boot 3 se 4 ka upgrade kaise plan karoge?
@a Pehle latest 3.5.x pe saari deprecations saaf. Phir JDK aur build plugins, Boot 4 BOM + matching Spring Cloud train, bade app mein classic starters se shuru. `spring-boot-properties-migrator` se properties fix. Jackson 3, test annotations, Security 7 DSL, Hibernate 7, auto-config excludes fix. OpenRewrite recipes mechanical kaam ke liye. Contract tests, full suite, load test, canary rollout. Last mein granular starters.
:::

::: card
@q `spring-boot-properties-migrator` kya karta hai?
@a Runtime dependency jo startup pe renamed/removed configuration properties ki report deta hai aur temporarily purane keys ko naye pe map karta hai, taaki app chal sake. Report padh ke properties fix karo, phir dependency hata do. Ye permanent solution nahi hai.
:::

::: card
@q Boot 4 pe Java 25 kyun recommend kiya jaata hai jab minimum 17 hai?
@a Java 25 latest LTS hai: virtual threads ki `synchronized` pinning problem JEP 491 (Java 24) se solve ho chuki hai, aur naye startup/AOT aur GC improvements milte hain. Boot 4 ke virtual threads aur `@ConcurrencyLimit` jaisi features ka poora fayda naye JDK pe milta hai. 17 pe bhi chalega.
:::

::: quiz
@q Boot 4 app mein Jackson annotations (`@JsonProperty`, `@JsonIgnore`) ka import kya hoga?
@options
- `tools.jackson.annotation.*`
- `com.fasterxml.jackson.annotation.*` (same as before)
- `org.springframework.json.*`
- `jakarta.json.bind.annotation.*`
@answer 2
@explain Jackson 3 mein databind/core `tools.jackson` mein gaye, par annotations wala package `com.fasterxml.jackson.annotation` hi raha, taaki DTOs/entities ko badalna na pade. Custom serializers, mapper config aur modules ka code badalta hai.
:::

::: quiz
@q Boot 3.5 app Undertow use karti hai. Boot 4.0 upgrade ke liye kya karna padega?
@options
- Kuch nahi, Undertow ab bhi supported hai
- Tomcat ya Jetty pe switch karna padega, kyunki Boot 4 ne Undertow support hata diya
- Undertow ka naya Jakarta EE 11 starter add karo
- Sirf `server.undertow.*` properties rename karni hain
@answer 2
@explain Boot 4 Servlet 6.1 (Jakarta EE 11) pe hai aur Undertow support hata diya gaya. Tomcat 11 ya Jetty 12.1 pe jaana padega, aur server-specific tuning dobara karni padegi.
:::

::: quiz
@q Framework 7 ka `@Retryable` kaam karne ke liye kya zaroori hai?
@options
- Spring Retry library aur `@EnableRetry`
- `@EnableResilientMethods` (ya equivalent config), aur method proxy ke through call ho
- Resilience4j starter
- Method `private` ho taaki proxy use wrap kar sake
@answer 2
@explain Framework 7 ka `@Retryable` core mein hai (`org.springframework.resilience.annotation`) aur `@EnableResilientMethods` se on hota hai. Proxy-based hai, toh self-invocation aur `private` methods pe nahi chalta. Spring Retry ka `@EnableRetry` alag (purani) library ka hai.
:::

::: quiz
@q Controller mein `@GetMapping(path = "/orders/{id}", version = "1.2+")` hai aur koi doosra mapping is path ke liye 1.2 ke baad nahi hai. Request version `1.4` (supported list mein) hai. Kya hoga?
@options
- 404, kyunki 1.4 ka exact mapping nahi hai
- Ye `1.2+` mapping match karega
- 400, kyunki baseline versions sirf ek version pe kaam karte hain
- Sabse purana mapping chalega
@answer 2
@explain `"1.2+"` baseline hai: 1.2 aur usse aage ke versions pe match karta hai jab tak koi naya mapping us version ke liye na ho. Isliye har version pe endpoints copy nahi karne padte.
:::

::: quiz
@q Boot 4 upgrade ke baad sab compile ho gaya aur tests pass, par ek mobile app ka JSON parsing toot gaya. Sabse sambhavit wajah?
@options
- Tomcat 11 ne HTTP/2 force kar diya
- Jackson 3 ke badle defaults se response JSON ka shape (jaise date format) badal gaya
- JSpecify ne runtime pe null fields hata diye
- `@ConcurrencyLimit` ne requests reject ki
@answer 2
@explain Jackson 3 kuch serialization defaults badalta hai. Code compile hota hai, par output alag: silent contract break. JSON snapshot tests ya Boot ke compatibility defaults isse bachate hain. JSpecify runtime pe kuch nahi karta.
:::

::: quiz
@q `BeanRegistrar` ko application context mein kaise laate hain?
@options
- Class pe `@Component` lagao, component scan utha lega
- `@Configuration` class pe `@Import(MyRegistrar.class)`
- `META-INF/spring.factories` mein likho
- `application.yml` mein class ka naam do
@answer 2
@explain `BeanRegistrar` implementations `@Import` se register hote hain. Ye `register(BeanRegistry, Environment)` mein programmatically beans register karte hain, loops aur conditions ke saath, AOT-friendly tareeke se.
:::

::: quiz
@q Boot 4 migration ka sabse sahi pehla step kya hai?
@options
- Seedha Boot 4.0 pe jump aur compile errors fix
- Latest Boot 3.5.x pe aao aur saari deprecation warnings saaf karo
- Saare starters ko turant granular modules mein todo
- Jackson 2 ko classpath se hatao
@answer 2
@explain Jo 3.x mein deprecated tha, wahi mostly 4.0 mein hataya gaya. 3.5 pe deprecations saaf karke upgrade chhota aur predictable ho jaata hai. Granular starters aur compat modules hatana baad ke steps hain.
:::

::: quiz
@q Spring Security 7 pe upgrade ke baad config compile nahi ho rahi: `http.csrf().disable().and().authorizeRequests()...`. Kya fix hai?
@options
- Spring Security 6 pe wapas jao
- Lambda DSL pe shift karo: `http.csrf(csrf -> csrf.disable()).authorizeHttpRequests(auth -> ...)`
- `@EnableWebSecurity(legacy = true)` lagao
- `WebSecurityConfigurerAdapter` extend karo
@answer 2
@explain Security 7 mein `.and()` chaining wala DSL hata diya gaya; sirf lambda DSL. `authorizeRequests` ki jagah `authorizeHttpRequests` (`AuthorizationManager` based). `WebSecurityConfigurerAdapter` toh Security 6 mein hi hat gaya tha.
:::

::: quiz
@q JSpecify `@NullMarked` package mein ek method `@Nullable` return type ke bina `null` return karta hai. Kya hoga?
@options
- Spring runtime pe `NullPointerException` phenkega
- Compile error by default `javac` mein
- Runtime pe kuch nahi; NullAway jaisa static analysis tool ya IDE ise flag karega
- Spring bean creation fail ho jaayega
@answer 3
@explain JSpecify annotations sirf contracts hain: runtime check nahi aur plain `javac` enforce nahi karta. NullAway (Error Prone), IntelliJ aur Kotlin compiler inhe padh ke warnings/errors dete hain.
:::
