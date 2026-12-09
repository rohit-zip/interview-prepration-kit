# Spring annotations cheat sheet

> Spring ka 80% magic **proxies** se aata hai: `@Transactional`, `@Async`, `@Cacheable`, `@PreAuthorize`, `@Retryable` sab ek proxy wrap karta hai. Proxy ke bahar se call aayi toh magic chalega, andar se (`this.method()`) aayi toh nahi. Ye ek line yaad rakho, aadhe gotchas khud samajh aa jayenge.

## 1. Core DI & stereotypes

| Annotation | What it does | Gotcha |
|---|---|---|
| `@Component` | Class becomes a bean via component scan | Only found under the main class's package (and sub-packages) |
| `@Service`, `@Controller` | Specialised `@Component` names | `@Controller` is needed for handler detection; `@Service` is just semantics |
| `@Repository` | DAO bean + exception translation to `DataAccessException` | Not needed on Spring Data repository interfaces |
| `@Autowired` | Inject by type | Single constructor → annotation optional. Avoid field injection |
| `@Qualifier("name")` | Pick one bean when several match the type | Default bean name = class name in camelCase; beats `@Primary` |
| `@Primary` | Default choice among candidates | Only one `@Primary` per type, else startup error |
| `@Value("${app.x:default}")` | Inject one property or SpEL | Doesn't work on `static` fields; for groups use `@ConfigurationProperties` |
| `@Bean` | Method in a config class returns a bean | Bean name = method name |
| `@Configuration` | Class of `@Bean` methods; CGLIB proxy so inter-bean calls return the same singleton | `proxyBeanMethods = false` ("lite mode") → each call makes a new object |
| `@Scope("prototype")` | Scopes: singleton (default), prototype, request, session, application | Prototype injected into a singleton is created only once → use `ObjectProvider` / `@Lookup` |
| `@Lazy` | Create bean on first use | Hides wiring errors until runtime |
| `@PostConstruct` / `@PreDestroy` | Init / cleanup callbacks (`jakarta.annotation`) | `@PreDestroy` is not called for prototype beans |
| `@Order` | Order of beans in an injected `List`, filters, advices | Does not control singleton creation order (`@DependsOn` does) |

**Injection styles**

| | Constructor | Field (`@Autowired` on field) | Setter |
|---|---|---|---|
| `final` / immutable | yes | no | no |
| Unit test without Spring | `new Service(mock)` | needs reflection / Mockito magic | ok |
| Mandatory deps visible | yes | hidden | for optional deps |
| Circular dependency | fails fast at startup | hidden until runtime | possible |

Constructor injection hi default rakho. Circular references Boot 2.6+ mein default se band hain (`spring.main.allow-circular-references=false`), aur ye achhi baat hai: cycle = design smell.

```java nocheck
@Service
@RequiredArgsConstructor                     // Lombok: constructor for all final fields
class OrderService {
    private final OrderRepository repo;      // final → mandatory + immutable
    private final PaymentClient payments;
}
```

## 2. Configuration & properties

| Annotation | What it does | Gotcha |
|---|---|---|
| `@SpringBootApplication` | `@SpringBootConfiguration` + `@EnableAutoConfiguration` + `@ComponentScan` | Keep it in the root package |
| `@ConfigurationProperties(prefix = "app")` | Bind a property group to a typed class or record | Register with `@ConfigurationPropertiesScan` / `@EnableConfigurationProperties`; add `@Validated` to fail at startup |
| `@PropertySource("classpath:x.properties")` | Add a properties file | Does not load YAML out of the box |
| `@Profile("dev")` / `@Profile("!prod")` | Bean only when the profile is (not) active | Activate with `spring.profiles.active=dev` |
| `@Import(X.class)` | Pull in config classes explicitly | |

Property precedence (high → low, short list): command-line args → Java system properties → OS env vars → `application-{profile}.yml` → `application.yml` → `@PropertySource`.

## 3. Conditionals & auto-configuration

| Annotation | What it does | Gotcha |
|---|---|---|
| `@EnableAutoConfiguration(exclude = ...)` | Turn auto-config on / exclude classes | Or `spring.autoconfigure.exclude=...` |
| `@AutoConfiguration` | Marks an auto-config class | Listed in `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`, not component-scanned |
| `@ConditionalOnClass` / `@ConditionalOnMissingClass` | Load only if a class is (not) on the classpath | This is why adding a starter "switches a feature on" |
| `@ConditionalOnBean` / `@ConditionalOnMissingBean` | Load only if a bean exists / is missing | Define your own bean → auto-config **backs off**. Order-sensitive: reliable inside auto-config classes |
| `@ConditionalOnProperty(name = "x.enabled", havingValue = "true")` | Feature flags | `matchIfMissing` decides behaviour when the property is absent |
| `@ConditionalOnWebApplication` | Only in web apps | |
| `@Conditional(MyCondition.class)` | Custom `Condition` logic | |

Kaunsa auto-config laga, kaunsa nahi: `--debug` flag ya Actuator `/actuator/conditions` (conditions evaluation report).

## 4. Web MVC

| Annotation | What it does | Gotcha |
|---|---|---|
| `@RestController` | `@Controller` + `@ResponseBody`: return value → JSON body | |
| `@RequestMapping` | Map URL / method at class or method level | |
| `@GetMapping` `@PostMapping` `@PutMapping` `@PatchMapping` `@DeleteMapping` | Shortcut mappings | |
| `@PathVariable` | `/users/{id}` → method param | Without an explicit name, needs the `-parameters` compiler flag (Boot build plugins add it) |
| `@RequestParam` | Query / form param (`?page=2`) | Required by default → 400 if missing; use `required = false` or `defaultValue` |
| `@RequestBody` | JSON body → object via Jackson | Only one per method; add `@Valid` |
| `@RequestHeader`, `@CookieValue` | Header / cookie value | |
| `@ResponseStatus(HttpStatus.CREATED)` | Fixed status for a method or exception class | Dynamic status → return `ResponseEntity` |
| `@ModelAttribute` | Bind query / form params to an object | |
| `@CrossOrigin` | CORS for a controller / method | With Spring Security, enable CORS in the filter chain too, else preflight fails |

Flow yaad rakho: **Filter** (servlet level, Security yahin) → `DispatcherServlet` → **HandlerInterceptor** (`preHandle`/`postHandle`/`afterCompletion`) → controller.

## 5. Validation & exception handling

| Annotation | What it does | Gotcha |
|---|---|---|
| `@Valid` (Jakarta) | Validate `@RequestBody` and cascade into nested objects | Failure → `MethodArgumentNotValidException` → 400 |
| `@Validated` (Spring) | Supports validation groups; on a class enables method-param validation via proxy | Proxy rules apply; failure → `ConstraintViolationException` |
| `@NotNull` / `@NotEmpty` / `@NotBlank` | not null / + not empty / + not only whitespace | `@NotBlank` is for strings only |
| `@Size`, `@Min`, `@Max`, `@Positive`, `@Email`, `@Pattern`, `@Past`, `@Future` | Field constraints | Most treat `null` as valid → combine with `@NotNull` |
| `@ExceptionHandler(X.class)` | Handle an exception | Inside a controller → only for that controller |
| `@ControllerAdvice` / `@RestControllerAdvice` | Global handlers (`Rest...` adds `@ResponseBody`) | Cannot catch exceptions thrown in servlet filters (they happen before `DispatcherServlet`) |
| `ProblemDetail` | Standard error body (RFC 9457) | `spring.mvc.problemdetails.enabled=true` or extend `ResponseEntityExceptionHandler` |
| `ResponseStatusException` | Throw with a status inline | Fine for quick cases; prefer domain exceptions + advice |

## 6. Data JPA & transactions

| Annotation | What it does | Gotcha |
|---|---|---|
| `@Entity`, `@Table`, `@Id` | Map class to table | Needs a no-arg constructor; must not be `final` (so records can't be entities) |
| `@GeneratedValue(strategy = ...)` | `IDENTITY` / `SEQUENCE` keys | `IDENTITY` stops Hibernate from batching inserts; prefer `SEQUENCE` on PostgreSQL |
| `@Enumerated(EnumType.STRING)` | Store enum name | Default `ORDINAL` breaks when you reorder the enum |
| `@ManyToOne`, `@OneToMany(mappedBy = ...)`, `@OneToOne`, `@ManyToMany` | Relationships | Default fetch: `*ToOne` = EAGER, `*ToMany` = LAZY → set `@ManyToOne(fetch = FetchType.LAZY)` |
| `@JoinColumn` | Foreign key column (owning side) | `mappedBy` side is inverse: changes there are not saved |
| `@Version` | Optimistic locking | Conflict → `ObjectOptimisticLockingFailureException` |
| `@Lock(LockModeType.PESSIMISTIC_WRITE)` | On a repo method → `SELECT ... FOR UPDATE` | Needs an active transaction |
| `@Query` | JPQL, or SQL with `nativeQuery = true` | |
| `@Modifying` | For UPDATE / DELETE queries | Needs a transaction; bypasses the persistence context → `clearAutomatically = true` |
| `@EntityGraph(attributePaths = "items")` | Fetch an association in the same query | N+1 fix (or `JOIN FETCH`) |
| `@Transactional` | Run method inside a transaction (proxy) | See the box below |
| `@Transactional(readOnly = true)` | Read-only hint | Hibernate skips dirty checking + flush → faster reads; driver may optimise / route to replica |
| `propagation = ...` | `REQUIRED` (default: join or create), `REQUIRES_NEW` (suspend outer, new tx), `NESTED` (savepoint), `SUPPORTS`, `MANDATORY`, `NOT_SUPPORTED`, `NEVER` | `REQUIRES_NEW` takes a 2nd DB connection → pool exhaustion under load |
| `isolation = ...` | `DEFAULT` = DB default (PostgreSQL: READ COMMITTED, MySQL InnoDB: REPEATABLE READ) | |
| `rollbackFor = Exception.class` | Roll back for checked exceptions too | Default: rollback only on `RuntimeException` and `Error`; checked exceptions **commit** |

::: warn
**@Transactional gotchas (interview favourite)**
1. **Self-invocation:** same class ke andar `this.save()` proxy ko bypass karta hai → koi transaction nahi / REQUIRES_NEW ignore. Fix: method ko doosre bean mein le jao, ya `TransactionTemplate` use karo.
2. **Visibility:** `private`, `final`, `static` methods kabhi proxy nahi hote. `public` hamesha chalega; Spring 6+ mein CGLIB proxies `protected` / package-private bhi handle karte hain.
3. **Checked exception = commit** (default). `rollbackFor = Exception.class` lagao.
4. Exception catch karke nigal liya → commit. Inner `REQUIRED` method ne fail karke tx ko rollback-only mark kiya aur outer ne catch kiya → commit pe `UnexpectedRollbackException`.
5. Transaction thread se bound hai (ThreadLocal): `@Async` / naya thread / `CompletableFuture` andar se tx ke bahar chalta hai.
6. Tx ke andar HTTP calls mat karo: DB connection pakde rehte ho (HikariCP default pool = 10).
7. `spring.jpa.open-in-view` default `true` hai (startup pe warning) → `false` karo, aur service layer mein hi zaroori data fetch karo.
:::

```java nocheck
@Service
class ReportService {
    public void runAll(List<Long> ids) {
        for (long id : ids) generate(id);     // this.generate() → skips the proxy → NO new transaction
    }
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { /* ... */ }
}
```

## 7. Security

| Annotation | What it does | Gotcha |
|---|---|---|
| `@EnableWebSecurity` | Custom security via a `SecurityFilterChain` bean | `WebSecurityConfigurerAdapter` is gone (removed in Security 6) |
| `@EnableMethodSecurity` | Enables `@PreAuthorize` / `@PostAuthorize` | Replaces `@EnableGlobalMethodSecurity`; proxy-based → self-invocation skips checks |
| `@PreAuthorize("hasRole('ADMIN')")` | SpEL check before the method | `hasRole('ADMIN')` checks authority `ROLE_ADMIN`; `hasAuthority` matches exactly |
| `@PostAuthorize("returnObject.owner == authentication.name")` | Check after the method returns | Method already ran (side effects happened) |
| `@Secured("ROLE_ADMIN")` / `@RolesAllowed` | Simple role lists | Need `securedEnabled = true` / `jsr250Enabled = true` |
| `@AuthenticationPrincipal` | Inject the current user into a controller param | |
| `@WithMockUser` (test) | Run a test as a fake user | From `spring-security-test` |

## 8. Scheduling & async

| Annotation | What it does | Gotcha |
|---|---|---|
| `@EnableScheduling` + `@Scheduled(fixedRate = 5000)` | Periodic jobs; `fixedRate` = start-to-start, `fixedDelay` = end-to-start | Default scheduler has **1 thread** → one slow job delays others (`spring.task.scheduling.pool.size`) |
| `@Scheduled(cron = "0 0 * * * *")` | Cron (here: every hour) | Spring cron has **6 fields** (seconds first). Runs on **every instance** → ShedLock / leader election in a cluster |
| `@EnableAsync` + `@Async` | Run on a `TaskExecutor`; return `void` or `CompletableFuture<T>` | Proxy-based: self-invocation runs synchronously; exceptions from `void` methods only reach `AsyncUncaughtExceptionHandler` (logged) |
| `@Async("ioExecutor")` | Pick a named executor | Configure your own bounded `ThreadPoolTaskExecutor`. Boot's default `applicationTaskExecutor` = 8 core threads + unbounded queue. Plain Spring without an executor bean → `SimpleAsyncTaskExecutor` (new thread per task) |

`spring.threads.virtual.enabled=true` (Boot 3.2+, Java 21+) → Tomcat, `@Async` and scheduling virtual threads pe chalte hain.

## 9. Caching

| Annotation | What it does | Gotcha |
|---|---|---|
| `@EnableCaching` | Turn on the cache abstraction | Without a provider → `ConcurrentMapCacheManager`: no TTL, no size limit. Use Caffeine / Redis |
| `@Cacheable(value = "users", key = "#id")` | Return cached value, else call method and store | Proxy → self-invocation bypass; `null` results cached unless `unless = "#result == null"` |
| `@CachePut` | Always call the method, update the cache | Don't put it with `@Cacheable` on the same method |
| `@CacheEvict(value = "users", allEntries = true)` | Remove entries | Default runs after the method; if the method throws, nothing is evicted |
| `@Caching`, `@CacheConfig` | Group several ops / class-level defaults | |

## 10. Testing

| Annotation | What it does | Gotcha |
|---|---|---|
| `@SpringBootTest` | Full application context | Slow; `webEnvironment = RANDOM_PORT` for a real server |
| `@WebMvcTest(UserController.class)` | MVC slice (controllers, advice, filters, converters) + `MockMvc` | Services not loaded → mock them with `@MockitoBean` |
| `@DataJpaTest` | JPA slice; each test rolls back | Can swap your DataSource for an embedded DB; with Testcontainers / a real DB add `@AutoConfigureTestDatabase(replace = Replace.NONE)` |
| `@MockitoBean` / `@MockitoSpyBean` | Replace / spy a bean in the context (Spring Framework 6.2+) | `@MockBean` / `@SpyBean` deprecated in Boot 3.4, **removed in Boot 4**. Each new mock combination = new context (slow) |
| `@ServiceConnection` | Boot 3.1+: wire a Testcontainers container's URL/credentials automatically | Replaces most `@DynamicPropertySource` boilerplate |
| `@Testcontainers` + `@Container` | Testcontainers JUnit 5 lifecycle | `static` container = shared for the class |
| `@TestConfiguration`, `@ActiveProfiles("test")`, `@DynamicPropertySource` | Test-only beans / profile / runtime properties | |
| `@Transactional` on a test | Roll back after each test | Not with `RANDOM_PORT`: the server thread has its own tx |
| `@DirtiesContext` | Throw away the cached context | Kills context caching → slow suite |
| `@ExtendWith(MockitoExtension.class)` + `@Mock` + `@InjectMocks` | Pure unit test, no Spring | Fastest; easy with constructor injection |

## 11. Spring Boot 4 / Framework 7 (new)

| What | Use | Gotcha |
|---|---|---|
| Jackson 3 | Default JSON library; packages `tools.jackson.*`; Boot auto-configures a `JsonMapper` | Annotations stay `com.fasterxml.jackson.annotation`; custom `ObjectMapper` config / Jackson 2 modules need migration |
| JSpecify null-safety | Spring APIs use `@Nullable` / `@NullMarked` from `org.jspecify.annotations` | `org.springframework.lang.Nullable` is deprecated; tools like NullAway and Kotlin read it |
| `@Retryable` | Retry a method on exceptions, with delay, backoff multiplier, jitter (works for reactive returns too) | Enable with `@EnableResilientMethods`; proxy-based; only retry idempotent operations |
| `@ConcurrencyLimit(10)` | Cap concurrent calls of a method | Handy with virtual threads to protect a slow downstream |
| `RetryTemplate` | Programmatic retry, now in `spring-core` | No separate Spring Retry dependency needed for basic cases |
| API versioning | `@GetMapping(path = "/accounts/{id}", version = "1.1")` | Configure how the version is read (header, query param, path, media type) via `ApiVersionConfigurer` or `spring.mvc.apiversion.*` |
| HTTP service clients | `@HttpExchange` interfaces registered in groups with `@ImportHttpServices` | Boot auto-configures the clients |
| `BeanRegistrar` | Programmatic bean registration (import it with `@Import`) | AOT / native friendly |
| Modular auto-configuration | Boot split into small per-technology modules and starters | Smaller apps; auto-config class packages moved → fix `exclude` imports when upgrading |
| Baselines | Java 17+ (Java 25 recommended), Jakarta EE 11 (Servlet 6.1), Hibernate 7 / JPA 3.2 | `javax.*` is long gone; everything is `jakarta.*` |

::: interview
"Spring Boot 4 mein naya kya hai?" → teen cheezein bolo: **Jackson 3 + JSpecify null-safety**, **built-in resilience (`@Retryable`, `@ConcurrencyLimit`) + API versioning**, aur **modular auto-configuration**. Phir `@MockitoBean` migration mention karo.
:::
