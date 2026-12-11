# Actuator

Code deploy ho gaya. Ab teen sawal hain jinka jawab code nahi deta: **app zinda hai?** (health), **app kaisa chal raha hai?** (metrics), aur **app ke andar abhi kya ho raha hai?** (threads, config, loggers). Spring Boot Actuator yahi production window hai: `/actuator/health` jise Kubernetes har kuch second mein poochhta hai, `/actuator/prometheus` jise Prometheus scrape karta hai, `/actuator/loggers` jisse incident ke beech bina restart log level badal sakte ho. Aur yahi window galat khuli reh jaaye toh sabse bada security hole ban jaati hai: public `/actuator/heapdump` matlab memory mein pade passwords aur tokens kisi ke bhi haath mein. Interview mein Actuator SDE-2 ke "production readiness" sawalon mein aata hai: "liveness aur readiness probe mein kya farak hai?", "DB down ho toh liveness fail karni chahiye?", "custom metric kaise banaoge, tag mein userId kyun nahi?", "Actuator ko secure kaise karoge?". Is chapter mein endpoints, exposure aur security, health groups aur Kubernetes probes, custom health indicators aur endpoints, Micrometer metrics aur cardinality, aur ek production hardening checklist. Beech mein ek runnable demo hai jo health aggregation aur tag cardinality ka asar dikhata hai.

## Setup aur endpoints ka nakshaa

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

Bas itna. Endpoints `/actuator/{id}` pe milte hain (base path `management.endpoints.web.base-path` se badal sakte ho). Important endpoints:

| Endpoint | Kya deta hai | Sensitive? |
|---|---|---|
| `health` | App aur dependencies ka status (UP/DOWN), probes | Details sensitive, status nahi |
| `info` | Build version, git commit, custom info | Kam |
| `metrics` | Metric names aur unki values (drill-down by tags) | Medium |
| `prometheus` | Saare metrics Prometheus text format mein | Medium (internal scrape) |
| `env` | Saare property sources aur values | **High** (values default masked) |
| `configprops` | `@ConfigurationProperties` beans ki bound values | **High** |
| `loggers` | Log levels dekhna **aur badalna** (POST) | **High** (write operation) |
| `threaddump` | Saare threads ke stack traces | **High** |
| `heapdump` | Poori heap ki `.hprof` file download | **Critical** |
| `mappings` | Saare `@RequestMapping` routes | Medium (attack surface map) |
| `beans` | Saare beans aur unki dependencies | Medium |
| `conditions` | Auto-config conditions report ([spring-03](#/topic/spring-03)) | Medium |
| `scheduledtasks`, `caches`, `flyway`/`liquibase` | Scheduled jobs, caches, migrations | Medium |
| `startup` | Startup steps ki timing (needs `BufferingApplicationStartup`) | Kam |
| `httpexchanges` | Recent HTTP requests (needs an `HttpExchangeRepository` bean) | Medium |
| `shutdown` | POST se app band | **Critical**, default access off |

## Exposure aur access: do alag knobs

Endpoint tab hi HTTP pe milta hai jab do cheezein sach hon:

1. **Access**: endpoint ka bean bana hai aur uske operations allowed hain.
2. **Exposure**: endpoint web (HTTP) ya JMX technology pe exposed hai.

**Default HTTP exposure sirf `health` hai.** Baaki sab tumhe explicitly kholne padte hain. (JMX bhi Boot mein default band hai, `spring.jmx.enabled=false`.)

```yaml
management:
  endpoints:
    web:
      exposure:
        include: "health,info,prometheus"   # comma list; "*" must be quoted in YAML
        exclude: "env,heapdump"             # exclude always beats include
```

Access ka control Boot 3.4 se ek naye model mein hai: har endpoint ka `access` level hota hai, `none`, `read-only` ya `unrestricted`. Purani `management.endpoint.<id>.enabled=true/false` properties iski jagah deprecated hain.

```yaml
management:
  endpoints:
    access:
      default: none                 # start from "nothing", then allow what you need
  endpoint:
    health:
      access: read-only
    info:
      access: read-only
    prometheus:
      access: read-only
    loggers:
      access: read-only             # can read levels, cannot POST to change them
```

`read-only` ka matlab sirf `@ReadOperation` (GET) chalega; `loggers` ka level badalna ya `shutdown` jaisi write operations block. `shutdown` endpoint ka default access `none` hai, aur aam taur pe use aise hi rehne do: graceful shutdown SIGTERM se hota hai ([spring-02](#/topic/spring-02)), HTTP se nahi.

::: interview
**"Actuator endpoint expose karne ke liye kya karna padta hai?"** Do cheezein: endpoint ka access allowed ho (Boot 3.4+ mein `access` property, default zyada tar endpoints ke liye allowed, `shutdown` ke liye nahi), aur woh web exposure list mein ho (`management.endpoints.web.exposure.include`), jiska default sirf `health` hai. Phir Spring Security se protect karo.
:::

## Security: Actuator ek data leak bhi hai

Har sensitive endpoint ka khatra concrete hai:

| Endpoint | Leak/attack |
|---|---|
| `heapdump` | Heap mein jo kuch hai: DB passwords (decrypt ho chuke), API keys, JWTs, session data, users ka PII. Masking yahan kuch nahi karta, ye raw memory hai |
| `env`, `configprops` | Property values. Boot 3 se values default mein `******` masked hain (`show-values: never`), par galti se `always` kiya toh secrets plain text |
| `threaddump` | Internal class names, libraries ke versions, kya chal raha hai |
| `loggers` (write) | Attacker root ko DEBUG/TRACE kar de: disk/log pipeline flood (DoS), aur debug logs mein request bodies/headers leak |
| `mappings`, `beans` | Poori API surface aur internals ka nakshaa, attack planning ke liye |
| `shutdown` | Ek POST, app band |

Publicly exposed actuator endpoints se credentials leak hona ek well-known real-world incident pattern hai; security scanners `/actuator/env` aur `/actuator/heapdump` sabse pehle try karte hain.

Values ki visibility:

```yaml
management:
  endpoint:
    env:
      show-values: when-authorized          # never (default) | when-authorized | always
      roles: "ACTUATOR_ADMIN"
    configprops:
      show-values: when-authorized
      roles: "ACTUATOR_ADMIN"
    health:
      show-details: when-authorized          # never (default) | when-authorized | always
      roles: "ACTUATOR_ADMIN"
```

Spring Security ke saath (Boot ka `EndpointRequest` matcher actuator paths ko management base path ke hisaab se khud match karta hai):

```java nocheck
@Configuration
class ActuatorSecurityConfig {

    @Bean
    @Order(1)                                                 // evaluated before the app's main chain
    SecurityFilterChain actuatorChain(HttpSecurity http) throws Exception {
        http.securityMatcher(EndpointRequest.toAnyEndpoint())
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(EndpointRequest.to("health", "info")).permitAll()
                .requestMatchers(EndpointRequest.to("prometheus")).hasRole("METRICS")
                .anyRequest().hasRole("ACTUATOR_ADMIN"))
            .httpBasic(Customizer.withDefaults());
        return http.build();
    }
}
```

(Security filter chain ka detail [Security chapter](#/topic/spring-11) mein.) Sirf base path badal dena (`/actuator` se `/internal-xyz`) security nahi hai, obscurity hai.

## Health endpoint

```json
{
  "status": "DOWN",
  "components": {
    "db": { "status": "UP", "details": { "database": "PostgreSQL", "validationQuery": "isValid()" } },
    "diskSpace": { "status": "UP", "details": { "total": 107374182400, "free": 52428800000, "threshold": 10485760 } },
    "livenessState": { "status": "UP" },
    "ping": { "status": "UP" },
    "readinessState": { "status": "UP" },
    "redis": { "status": "DOWN", "details": { "error": "RedisConnectionFailureException: Unable to connect" } }
  },
  "groups": [ "liveness", "readiness" ]
}
```

- Har **`HealthIndicator`** bean ek component hai. Boot classpath ke hisaab se khud indicators lagata hai: `db` (`DataSource` hai toh), `diskSpace`, `ping`, `redis`, `mongo`, `rabbit`, `elasticsearch`, `mail` waghera. Kisi ko band karna ho: `management.health.redis.enabled=false`.
- Overall status ek **aggregator** tay karta hai: default severity order `DOWN` > `OUT_OF_SERVICE` > `UP` > `UNKNOWN`, sabse severe jeetta hai. Ek component DOWN = poora DOWN.
- HTTP status mapping: `DOWN` aur `OUT_OF_SERVICE` → **503**, `UP`/`UNKNOWN` → 200. Load balancers aur Kubernetes isi status code ko dekhte hain, body ko nahi.
- `show-details: never` (default) pe bahar walon ko sirf `{"status":"UP"}` dikhta hai. Components ke naam dikhane ho par details nahi: `show-components`.

Upar wala JSON ek important design sawal kholta hai: Redis down hai, toh kya poori app "DOWN" hai? Agar yahi endpoint Kubernetes liveness probe ho, toh Redis ki ek blip pe **har pod restart** hoga. Iska jawab health groups hain.

## Health groups aur Kubernetes probes

### Liveness vs readiness

| | Liveness | Readiness |
|---|---|---|
| Sawal | "Kya process itni buri haalat mein hai ki restart hi ilaaj hai?" | "Kya abhi is pod ko traffic bhejein?" |
| Fail hone pe Kubernetes | Container **restart** karta hai | Pod ko Service endpoints se **hata** deta hai (restart nahi) |
| Kya check karo | Sirf app ki apni internal state (deadlock, corrupted state) | App ready hai + zaroori dependencies (soch samajh ke) |
| External deps (DB, Redis)? | **Kabhi nahi** | Sirf critical, aur cascading ka dhyan rakh ke |

Boot iske liye **availability states** rakhta hai: `LivenessState` (`CORRECT`, `BROKEN`) aur `ReadinessState` (`ACCEPTING_TRAFFIC`, `REFUSING_TRAFFIC`). Inke health indicators hain `livenessState` aur `readinessState`. Kubernetes pe chalte hi (Boot environment se detect karta hai) do health groups ban jaate hain:

```text
/actuator/health/liveness    -> livenessState
/actuator/health/readiness   -> readinessState
```

Kubernetes ke bahar bhi chahiye toh `management.endpoint.health.probes.enabled=true`.

State khud kab badalti hai:

- Startup: readiness `REFUSING_TRAFFIC` rehti hai jab tak app poori ready na ho (runners chal chuke hon), phir `ACCEPTING_TRAFFIC`. Isliye warm-up ka kaam `ApplicationRunner` mein rakhoge toh readiness uske baad hi green hogi.
- Shutdown: context close shuru hote hi readiness `REFUSING_TRAFFIC` (health mein `OUT_OF_SERVICE`, HTTP 503), taaki Kubernetes naya traffic bhejna band kare jab tak in-flight requests khatam hon.
- Tum khud bhi badal sakte ho:

```java nocheck
@Component
class PoisonedCacheDetector {
    private final ApplicationEventPublisher publisher;

    PoisonedCacheDetector(ApplicationEventPublisher publisher) { this.publisher = publisher; }

    void onUnrecoverableState() {
        // Only a restart can fix this: let the liveness probe fail
        AvailabilityChangeEvent.publish(publisher, this, LivenessState.BROKEN);
    }
}
```

### Groups customise karna

```yaml
management:
  endpoint:
    health:
      probes:
        enabled: true
        add-additional-paths: true          # also serve /livez and /readyz on the MAIN server port
      group:
        liveness:
          include: "livenessState"          # nothing external, ever
        readiness:
          include: "readinessState,db"      # db only if the app is useless without it
        deep:
          include: "db,redis,diskSpace"     # a group for humans and dashboards
          show-details: when-authorized
```

Readiness mein DB daalna ek trade-off hai. Agar DB sab pods ke liye down hai, toh saare pods readiness fail karenge aur Service ke peeche **zero pods** bachenge: users ko ek saaf 503 ki jagah connection errors milenge. Kuch teams isliye readiness mein shared dependencies nahi daalti aur errors ko app ke andar circuit breaker/fallback se sambhalti hain ([resilience chapter](#/topic/hld-21)). Jo bhi chuno, **liveness mein kabhi external dependency nahi**: DB blip pe saare pods ka restart = cascading outage, aur restart se DB theek nahi hota.

```mermaid
flowchart LR
    K["Kubernetes kubelet"] -->|"every few s"| L["/livez"]
    K -->|"every few s"| R["/readyz"]
    L --> LS["livenessState only"]
    R --> RS["readinessState (+ maybe db)"]
    LS -->|"DOWN"| RESTART["restart container"]
    RS -->|"OUT_OF_SERVICE"| OUT["remove pod from Service"]
```

Kubernetes side:

```yaml
# deployment.yaml (container spec)
livenessProbe:
  httpGet: { path: /livez, port: 8080 }
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:
  httpGet: { path: /readyz, port: 8080 }
  periodSeconds: 5
  failureThreshold: 3
startupProbe:                                 # slow-starting app: liveness waits until this passes
  httpGet: { path: /livez, port: 8080 }
  periodSeconds: 5
  failureThreshold: 30                        # allows ~150 s for startup
lifecycle:
  preStop:
    exec: { command: ["sh", "-c", "sleep 10"] }  # let endpoints/LB stop routing before SIGTERM work starts
terminationGracePeriodSeconds: 45             # > preStop + Spring's shutdown phase timeout
```

`add-additional-paths` kyun? Agar actuator alag management port pe hai (hardening section) aur probes us port ko hit karein, toh probe ye check karega ki management server zinda hai, ye nahi ki **asli app port** traffic le sakta hai. `/livez` aur `/readyz` main port pe serve karke probe asli serving path test karta hai.

## Custom `HealthIndicator`

```java nocheck
@Component
class PaymentGatewayHealthIndicator implements HealthIndicator {    // component name: "paymentGateway"
    private final PaymentGatewayClient client;

    PaymentGatewayHealthIndicator(PaymentGatewayClient client) { this.client = client; }

    @Override
    public Health health() {
        try {
            Duration latency = client.ping(Duration.ofMillis(500));   // ALWAYS a short timeout
            return Health.up()
                    .withDetail("latencyMs", latency.toMillis())
                    .build();
        } catch (Exception e) {
            return Health.down(e).build();                             // adds the error to details
        }
    }
}
```

- Component ka naam bean name se banta hai, `HealthIndicator` suffix hata ke: `paymentGatewayHealthIndicator` → `paymentGateway`.
- Health checks **sasti aur time-bound** honi chahiye. Load balancer aur kubelet har pod ko har kuch second mein hit karte hain; har call pe 3 downstream services ko slow ping kiya toh health endpoint khud load aur latency ka source ban jaayega. Slow check ho toh result cache karo ya background mein refresh karo.
- Kai related checks ko ek naam ke neeche group karna ho (jaise har tenant ka DB): `CompositeHealthContributor`. Reactive apps ke liye `ReactiveHealthIndicator`.
- Boot 4 mein health APIs ek alag module mein move hui hain aur unke packages badle hain, toh imports IDE se lo. Concept (`HealthIndicator`, `Health.up()/down()`, groups) wahi hai.

## `info` endpoint

`/actuator/info` incident ke waqt pehla sawal answer karta hai: "is pod pe **kaunsa version/commit** chal raha hai?"

```yaml
management:
  info:
    env:
      enabled: true          # off by default; exposes info.* properties
    java:
      enabled: true
    os:
      enabled: true
info:
  team: checkout
  oncall: "#checkout-oncall"
```

- `build` info: Spring Boot Maven/Gradle plugin ka `build-info` goal `META-INF/build-info.properties` banata hai (artifact, version, build time).
- `git` info: git commit id plugin `git.properties` banata hai (branch, commit id, commit time).
- `java`, `os`, `process` contributors bhi hain, default off.

## Metrics: Micrometer

Actuator metrics ke liye **Micrometer** use karta hai, jo metrics ka SLF4J hai: code ek facade (`MeterRegistry`) pe likho, backend (Prometheus, Datadog, CloudWatch, OTLP...) dependency se chuno.

```xml
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
</dependency>
```

Ye jodte hi `/actuator/prometheus` endpoint ban jaata hai (expose karna mat bhoolna), aur Prometheus ise scrape karta hai (pull model).

### Built-in metrics

Boot bina code ke bahut kuch record karta hai:

| Metric | Kya batata hai |
|---|---|
| `http.server.requests` | Har endpoint ki latency aur count, tags: `method`, `uri` (template, jaise `/orders/{id}`), `status`, `outcome`, `exception` |
| `http.client.requests` | `RestClient`/`WebClient`/`RestTemplate` (Boot-built) ki outgoing calls |
| `jvm.memory.used`, `jvm.gc.pause`, `jvm.threads.live` | JVM health |
| `process.cpu.usage`, `system.cpu.usage` | CPU |
| `hikaricp.connections.active` / `.pending` | DB pool saturation ([HikariCP chapter](#/topic/spring-10)) |
| `tomcat.threads.busy`, `executor.*` | Thread pools |
| `logback.events` | Level-wise log counts (ERROR spike alert) |
| `cache.gets`, `cache.puts` | Cache hit ratio |

`/actuator/metrics` saare names deta hai, aur `/actuator/metrics/http.server.requests?tag=uri:/orders/{id}&tag=status:500` drill-down.

### Apne metrics: meter types

```java nocheck
@Service
class CheckoutMetrics {
    private final MeterRegistry registry;
    private final Timer checkoutTimer;
    private final AtomicInteger pendingPayments = new AtomicInteger();   // strong reference kept here

    CheckoutMetrics(MeterRegistry registry) {
        this.registry = registry;
        this.checkoutTimer = Timer.builder("checkout.duration")
                .description("End-to-end checkout latency")
                .publishPercentileHistogram()                             // buckets -> p95/p99 in Prometheus
                .register(registry);
        Gauge.builder("payments.pending", pendingPayments, AtomicInteger::get)
                .description("Payments waiting for gateway callback")
                .register(registry);
    }

    void orderPlaced(String paymentMethod) {                              // bounded values: UPI, CARD, COD
        registry.counter("orders.placed", "payment_method", paymentMethod).increment();
    }

    Order checkout(Cart cart, Supplier<Order> work) {
        return checkoutTimer.record(work);                                // records duration, returns result
    }

    void paymentStarted() { pendingPayments.incrementAndGet(); }
    void paymentSettled() { pendingPayments.decrementAndGet(); }
}
```

| Meter | Kya | Example | Prometheus mein |
|---|---|---|---|
| `Counter` | Sirf badhta hai | orders placed, errors | `orders_placed_total` |
| `Timer` | Count + total time + max (+ histogram) | checkout latency | `checkout_duration_seconds_count/_sum/_max/_bucket` |
| `Gauge` | Abhi ki value, upar-neeche | queue size, pending payments | `payments_pending` |
| `DistributionSummary` | Timer jaisa par non-time values | payload size, order amount | `..._count/_sum/_max` |
| `LongTaskTimer` | Abhi chal rahe long tasks ki duration | nightly batch | active tasks + duration |

Do gotchas:

- **Gauge weak reference rakhta hai.** `registry.gauge("queue.size", new ArrayList<>(), List::size)` likha aur list ka reference kahin aur nahi rakha, toh GC ke baad gauge `NaN` dikhayega. Jis object ko gauge observe karta hai, uska strong reference apne bean mein rakho (upar `pendingPayments` field).
- **Counter ko gauge mat banao aur gauge ko counter.** "Kitne orders ab tak" counter hai (rate nikalte ho: `rate(orders_placed_total[5m])`); "abhi kitne pending" gauge.

### Percentiles: histogram vs client-side

p99 latency do tareeke se nikalti hai:

- **Client-side percentiles** (`publishPercentiles(0.95, 0.99)`): app khud p99 calculate karke bhejti hai. Problem: 10 pods ke p99 ka average **p99 nahi hota**. Aggregate nahi ho sakta.
- **Histogram buckets** (`publishPercentileHistogram()`): app bucket counts bhejti hai, Prometheus `histogram_quantile(0.99, sum by (le) (rate(..._bucket[5m])))` se **saare pods ka combined** p99 nikalta hai. Distributed systems mein yahi sahi hai.

Built-in HTTP metrics ke liye property se:

```yaml
management:
  metrics:
    distribution:
      percentiles-histogram:
        http.server.requests: true
      slo:
        http.server.requests: "100ms,300ms,1s"     # extra buckets at your SLO boundaries
```

### Tags aur cardinality

Har **unique tag combination ek alag time series** hai. Time series app ki memory, network aur Prometheus ki storage/query cost sab mein paisa hai. Isliye:

- **Tags mein bounded values hi daalo**: `method` (5–6 values), `status` (kuch dozen), `uri` **template** (`/orders/{id}`, raw `/orders/98213` nahi), `payment_method` (UPI/CARD/COD), `region`.
- **Kabhi nahi**: `userId`, `orderId`, `sessionId`, raw URL, email, exception message, timestamps. Ye unbounded hain: har naya user ek naya series banata hai, aur Prometheus memory phat jaati hai.
- Per-user/per-order detail chahiye toh woh **logs ya traces** ka kaam hai, metrics ka nahi.
- Safety net: `MeterFilter.maximumAllowableTags(...)` kisi metric ke ek tag ke distinct values pe cap laga deta hai.

Common tags (har metric pe `application`, `region`) code se lagao:

```java nocheck
@Bean
MeterRegistryCustomizer<MeterRegistry> commonTags(@Value("${spring.application.name}") String app) {
    return registry -> registry.config().commonTags("application", app, "region", "ap-south-1");
}
```

### Demo: health aggregation + cardinality

Ye demo do cheezein dikhata hai: Boot ka "sabse severe status jeetta hai" aggregation aur uska HTTP mapping (groups ke saath), aur same 10,000 requests ko do tareeke se tag karne pe kitni time series banti hain.

```java run
import java.util.*;

enum Status { DOWN, OUT_OF_SERVICE, UP, UNKNOWN }        // declared in Boot's default severity order

class HealthAggregator {
    // Boot's SimpleStatusAggregator idea: the most severe component status wins
    static Status aggregate(Collection<Status> statuses) {
        return statuses.stream().min(Comparator.naturalOrder()).orElse(Status.UNKNOWN);
    }
    static int httpStatus(Status s) {                       // default HTTP mapping of the health endpoint
        return (s == Status.DOWN || s == Status.OUT_OF_SERVICE) ? 503 : 200;
    }
    static void report(String path, Map<String, Status> components) {
        Status overall = aggregate(components.values());
        System.out.println(path + " -> " + overall + " (HTTP " + httpStatus(overall) + ") " + components);
    }
}

class ToyMeterRegistry {
    // one time series = name + the full set of tag key/values
    private final Map<String, Long> series = new TreeMap<>();
    void increment(String name, Map<String, String> tags) {
        series.merge(name + new TreeMap<>(tags), 1L, Long::sum);
    }
    int seriesCount() { return series.size(); }
    void print() { series.forEach((k, v) -> System.out.println("  " + k + " = " + v)); }
}

class Main {
    public static void main(String[] args) {
        Map<String, Status> all = new TreeMap<>();
        all.put("db", Status.UP);
        all.put("diskSpace", Status.UP);
        all.put("livenessState", Status.UP);
        all.put("readinessState", Status.UP);
        all.put("redis", Status.DOWN);
        HealthAggregator.report("/actuator/health", all);

        // health groups: liveness must not depend on external systems
        HealthAggregator.report("/actuator/health/liveness", Map.of("livenessState", Status.UP));
        Map<String, Status> readiness = new TreeMap<>(Map.of("readinessState", Status.UP, "db", Status.UP));
        HealthAggregator.report("/actuator/health/readiness", readiness);
        readiness.put("readinessState", Status.OUT_OF_SERVICE);  // e.g. graceful shutdown started
        HealthAggregator.report("/actuator/health/readiness", readiness);

        // tag cardinality: same 10,000 requests, two tagging choices
        ToyMeterRegistry good = new ToyMeterRegistry(), bad = new ToyMeterRegistry();
        for (int i = 0; i < 10_000; i++) {
            String status = (i % 50 == 0) ? "500" : "200";
            good.increment("http.server.requests", Map.of("uri", "/orders/{id}", "status", status));
            bad.increment("http.server.requests",
                    Map.of("uri", "/orders/" + (i % 2_500), "status", status, "userId", "u" + (i % 1_000)));
        }
        System.out.println("time series with uri template: " + good.seriesCount());
        good.print();
        System.out.println("time series with raw uri + userId: " + bad.seriesCount());
    }
}
```

```output
/actuator/health -> DOWN (HTTP 503) {db=UP, diskSpace=UP, livenessState=UP, readinessState=UP, redis=DOWN}
/actuator/health/liveness -> UP (HTTP 200) {livenessState=UP}
/actuator/health/readiness -> UP (HTTP 200) {db=UP, readinessState=UP}
/actuator/health/readiness -> OUT_OF_SERVICE (HTTP 503) {db=UP, readinessState=OUT_OF_SERVICE}
time series with uri template: 2
  http.server.requests{status=200, uri=/orders/{id}} = 9800
  http.server.requests{status=500, uri=/orders/{id}} = 200
time series with raw uri + userId: 5000
```

Padho:

- Sirf Redis DOWN tha aur poora `/actuator/health` 503 ho gaya. Agar yahi liveness probe hota, har pod restart. Liveness group (sirf `livenessState`) 200 deta raha: groups ka poora point yahi hai.
- Shutdown pe readiness `OUT_OF_SERVICE` (503) hui jabki DB theek tha: Kubernetes traffic bhejna band karega, pod restart nahi hoga.
- Template tag ke saath 10,000 requests = **2** series. Raw URI + `userId` ke saath = **5000** series, sirf ek metric ke liye ek pod pe. Production mein users lakhon hain aur metrics dozens; Prometheus ko yahi maarta hai.

### Observation API (ek baar instrument, metrics + traces)

Boot 3 se Micrometer ka **Observation API** aaya: code ko ek baar "observe" karo, aur registered handlers usse metrics (Timer) **aur** traces (spans) dono bana dete hain. Spring MVC, `RestClient`, JDBC/Kafka integrations isi se instrumented hain.

```java nocheck
@Service
class FraudCheckService {
    private final ObservationRegistry observations;

    FraudCheckService(ObservationRegistry observations) { this.observations = observations; }

    Verdict check(Order o) {
        return Observation.createNotStarted("fraud.check", observations)
                .lowCardinalityKeyValue("channel", o.channel())        // becomes a metric tag AND a span tag
                .highCardinalityKeyValue("order.id", o.id())           // span only, never a metric tag
                .observe(() -> rules.evaluate(o));
    }
}
```

Low-cardinality key-values metric tags bhi bante hain; high-cardinality sirf traces mein jaate hain. Cardinality wali problem ka API-level solution yahi hai. Distributed tracing (Micrometer Tracing + OpenTelemetry, jo Sleuth ki jagah hai) ka detail [Resilience & tracing chapter](#/topic/spring-14) mein, aur observability ka bada picture [HLD observability](#/topic/hld-22) mein.

## Custom endpoint

Kabhi ops ke liye apna endpoint chahiye: feature flags dekhna/badalna, cache stats, tenant info.

```java nocheck
@Component
@Endpoint(id = "features")                                      // served at /actuator/features
class FeatureFlagsEndpoint {
    private final Map<String, Boolean> flags = new ConcurrentHashMap<>(Map.of("newCheckout", false));

    @ReadOperation                                              // GET /actuator/features
    public Map<String, Boolean> all() {
        return new TreeMap<>(flags);
    }

    @ReadOperation                                              // GET /actuator/features/newCheckout
    public Boolean one(@Selector String name) {
        return flags.get(name);
    }

    @WriteOperation                                             // POST /actuator/features/newCheckout {"enabled": true}
    public void set(@Selector String name, boolean enabled) {
        flags.put(name, enabled);
    }
}
```

- `@ReadOperation` → GET, `@WriteOperation` → POST, `@DeleteOperation` → DELETE. `@Selector` path segment banata hai; baaki params JSON body/query se.
- `@Endpoint` technology-neutral hai (HTTP aur JMX dono). Sirf HTTP ke liye `@WebEndpoint`; kisi existing endpoint mein web-specific behaviour jodna ho toh `@EndpointWebExtension`.
- Normal endpoints ki tarah exposure list mein daalna aur security rules lagana padega. Write operation hai, toh `read-only` access se block bhi ho sakta hai.

Kyun `@RestController` nahi? Endpoint actuator ke saare rules free mein le leta hai: management port, base path, exposure/access config, security matchers, JMX.

## Incident mein kaam aane wale endpoints

| Situation | Endpoint | Kaise |
|---|---|---|
| Ek package ka debug log chahiye, restart nahi kar sakte | `loggers` | `POST /actuator/loggers/com.acme.payments` body `{"configuredLevel":"DEBUG"}`, kaam hone pe `null` bhej ke reset |
| Requests atak gayi, threads kya kar rahe hain? | `threaddump` | 2–3 dumps kuch second ke gap pe lo; same stack pe atke threads = lock/IO wait ([deadlock chapter](#/topic/mt-11)) |
| Memory badhti ja rahi hai | `heapdump` | Sirf secure internal access se; bada file, dump ke dauraan JVM pause hota hai; analysis Eclipse MAT jaise tool mein ([memory leaks](#/topic/java-17)) |
| "Ye property kahan se aa rahi hai?" | `env`, `configprops` | Property source ka naam dikhta hai (CLI, env var, kaunsi file) |
| Bean bana kyun nahi? | `conditions`, `beans` | Auto-config report |
| Kaunsa route kis method pe? | `mappings` | Handler mapping list |
| Startup slow hai | `startup` | `BufferingApplicationStartup` set karke steps ki timing |

Ek warning: **loggers ka change sirf us ek pod pe hota hai**, aur restart pe chala jaata hai. 10 pods hain toh ya sab pe karo, ya central config se.

## Production hardening checklist

```yaml
management:
  server:
    port: 8081                         # separate port: not routed by the public ingress/LB
  endpoints:
    access:
      default: none
    web:
      exposure:
        include: "health,info,prometheus"
  endpoint:
    health:
      access: read-only
      show-details: when-authorized
      roles: "ACTUATOR_ADMIN"
      probes:
        enabled: true
        add-additional-paths: true     # /livez and /readyz on the main port for kubelet
    info:
      access: read-only
    prometheus:
      access: read-only
```

1. **Alag management port** (`management.server.port`). Public ingress/load balancer sirf app port route kare; Prometheus aur ops internal network se 8081 pe aayein. Zaroorat ho toh `management.server.address=127.0.0.1` (sidecar ke saath).
2. **Minimum exposure**: `health`, `info`, `prometheus`. Baaki sirf zaroorat pe, aur authenticated.
3. **`env`, `configprops`, `heapdump`, `threaddump`, `shutdown` kabhi public nahi.** `heapdump` ko production mein band hi rakhna sabse safe hai; zaroorat pe `jcmd` se dump lo.
4. **Spring Security** se actuator chain alag; `health`/`info` permit, baaki role-based.
5. **`show-values`/`show-details`** `never` ya `when-authorized`. Custom secret keys ko mask karna ho toh `SanitizingFunction` bean.
6. **Probes main port pe** (`add-additional-paths`), liveness mein koi external dependency nahi.
7. **Health checks saste aur time-bound**: har indicator pe timeout, slow ho toh cache.
8. **Metrics cardinality review**: naye tags code review mein check karo.
9. **Base path badalna security nahi hai.**

## Interview traps

1. **"Actuator add karte hi saare endpoints khul jaate hain"**: nahi, HTTP pe default sirf `health`.
2. **Liveness mein DB check**: DB blip pe saare pods restart. Liveness sirf app ki internal state.
3. **`/actuator/health` hi liveness probe bana diya**: woh saare components aggregate karta hai; groups use karo.
4. **Health endpoint 200 ya 503**: `DOWN`/`OUT_OF_SERVICE` → 503. LB status code dekhte hain.
5. **`env` masked hai toh safe hai**: `heapdump` raw memory deta hai, masking bekaar. Aur `show-values: always` sab khol deta hai.
6. **Tag mein `userId`/raw URL**: cardinality explosion. Logs/traces ka kaam.
7. **Pods ka p99 average karna**: galat. Histogram buckets aggregate karo.
8. **Gauge `NaN` dikha raha hai**: observed object GC ho gaya (weak reference).
9. **Management port alag kiya aur probes usi pe**: probe asli app port test nahi karta. `/livez`, `/readyz` main port pe.
10. **Loggers POST se level badla**: sirf ek pod, restart pe reset.

## Quick recap

- Actuator = production window: health, info, metrics, prometheus, env, configprops, loggers, threaddump, heapdump, mappings, beans, conditions, startup, shutdown.
- Do knobs: **access** (Boot 3.4+: `none`/`read-only`/`unrestricted`, `shutdown` default off) aur **exposure** (HTTP default sirf `health`; exclude > include).
- Sensitive: `heapdump` (raw memory, masking bekaar), `env`/`configprops` (default masked), `threaddump`, `loggers` write, `shutdown`. Security chain alag, roles se.
- Health: indicators ka aggregate, sabse severe status jeetta hai; `DOWN`/`OUT_OF_SERVICE` → 503; details default hidden.
- Liveness = restart chahiye? (sirf internal state). Readiness = traffic bhejein? (startup/shutdown pe `REFUSING_TRAFFIC`). Groups se customise; Kubernetes pe auto; `/livez` `/readyz` main port pe.
- Custom `HealthIndicator`: naam = bean name minus suffix; sasta, time-bound. `AvailabilityChangeEvent` se state badlo.
- `info`: build, git, env (opt-in) contributors: kaunsa version chal raha hai.
- Micrometer = metrics ka SLF4J. Counter, Timer, Gauge (weak ref), DistributionSummary, LongTaskTimer. Prometheus naming: `_total`, `_seconds_*`.
- Percentiles: histogram buckets aggregate hote hain, client-side percentiles nahi.
- Cardinality: bounded tags only; IDs logs/traces mein. Observation API: low-cardinality → metrics, high → sirf traces.
- Custom `@Endpoint` + `@ReadOperation`/`@WriteOperation`/`@Selector`.
- Hardening: alag management port, minimum exposure, secured, heapdump band, probes main port pe.

::: card
@q Actuator add karne ke baad kaunse endpoints HTTP pe exposed hote hain?
@a Default sirf `health`. Baaki ke liye `management.endpoints.web.exposure.include` mein naam daalne padte hain (`exclude` include ko beat karta hai), aur endpoint ka access allowed hona chahiye. Boot 3.4+ mein access `none`/`read-only`/`unrestricted` model se control hota hai; `shutdown` ka default access off hai.
:::

::: card
@q Kaunse Actuator endpoints sabse dangerous hain aur kyun?
@a `heapdump` (raw memory: decrypted passwords, tokens, PII; masking kaam nahi karta), `env`/`configprops` (property values, agar `show-values` khula ho), `threaddump` (internals), `loggers` write (DEBUG flood/DoS aur data leak), `shutdown`. `mappings`/`beans` attack surface ka nakshaa dete hain. Ye kabhi public nahi hone chahiye.
:::

::: card
@q Health endpoint overall status kaise decide karta hai aur HTTP code kya deta hai?
@a Saare `HealthIndicator` components ka aggregate: severity order DOWN > OUT_OF_SERVICE > UP > UNKNOWN, sabse severe jeetta hai. DOWN aur OUT_OF_SERVICE pe HTTP 503, UP/UNKNOWN pe 200. Load balancers aur Kubernetes status code dekhte hain.
:::

::: card
@q Liveness aur readiness probe mein kya farak hai?
@a Liveness: "kya restart hi ilaaj hai?" Fail hone pe Kubernetes container restart karta hai, isliye sirf app ki internal state check karo. Readiness: "kya abhi traffic bhejein?" Fail hone pe pod Service se hatta hai, restart nahi hota; startup aur graceful shutdown ke dauraan ye REFUSING_TRAFFIC hoti hai.
:::

::: card
@q Liveness probe mein database check kyun nahi daalna chahiye?
@a DB blip ya slowdown pe saare pods ka liveness fail hoga aur Kubernetes sab restart kar dega: cascading outage, cold starts, aur DB pe reconnect storm. Restart se DB theek nahi hota. DB jaisi external dependency readiness (soch samajh ke) ya app ke andar circuit breaker/fallback ka kaam hai.
:::

::: card
@q Spring Boot liveness/readiness state ko kaise manage karta hai?
@a `ApplicationAvailability` mein `LivenessState` (CORRECT/BROKEN) aur `ReadinessState` (ACCEPTING_TRAFFIC/REFUSING_TRAFFIC). Startup complete hone pe readiness accepting, context close shuru hote hi refusing. Code se `AvailabilityChangeEvent.publish(...)` se badal sakte ho. Kubernetes pe `/actuator/health/liveness` aur `/readiness` groups auto ban jaate hain.
:::

::: card
@q Health groups kya hain?
@a Health indicators ke named subsets, apne path pe: `management.endpoint.health.group.<name>.include=...`. Liveness group sirf `livenessState`, readiness `readinessState` (+ shayad db), aur ek "deep" group dashboards ke liye. Har group ka apna `show-details` aur status mapping ho sakta hai.
:::

::: card
@q `management.endpoint.health.probes.add-additional-paths` kyun use karte hain?
@a Ye `/livez` aur `/readyz` ko main server port pe bhi serve karta hai. Jab actuator alag management port pe ho, tab probe ko main port hit karna chahiye taaki woh test kare ki asli app port traffic le sakta hai, sirf management server nahi.
:::

::: card
@q Custom HealthIndicator likhte waqt kya dhyan rakhoge?
@a `HealthIndicator.health()` se `Health.up()/down()` with details lautao; naam bean name se `HealthIndicator` suffix hata ke banta hai. Check sasta aur short timeout wala ho, kyunki LB aur kubelet ise har kuch second hit karte hain; slow ho toh result cache karo. Liveness group mein external checks mat daalo.
:::

::: card
@q Micrometer kya hai aur meter types kaunse hain?
@a Metrics ka facade (metrics ka SLF4J): code `MeterRegistry` pe, backend (Prometheus, Datadog, OTLP) dependency se. Types: Counter (sirf badhta), Timer (count, total, max, histogram), Gauge (current value), DistributionSummary (non-time distribution), LongTaskTimer (running tasks).
:::

::: card
@q Gauge `NaN` kyun dikhata hai kabhi-kabhi?
@a Gauge observed object ka weak reference rakhta hai taaki memory leak na ho. Agar tumne object ka strong reference kahin nahi rakha (jaise `registry.gauge("x", new ArrayList<>(), List::size)`), GC use le jaata hai aur gauge NaN dikhata hai. Observed object ko bean field mein rakho.
:::

::: card
@q Metrics mein tag cardinality kya hai aur `userId` tag kyun bura hai?
@a Har unique tag combination ek alag time series hai, jo app memory aur Prometheus storage/query cost khaati hai. `userId`, `orderId`, raw URL unbounded hain: har naya value naya series, memory explosion. Tags bounded rakho (method, status, uri template); per-entity detail logs/traces mein. `MeterFilter.maximumAllowableTags` safety net hai.
:::

::: card
@q p99 latency kai pods ke across kaise nikaloge?
@a Histogram buckets publish karo (`publishPercentileHistogram` ya `percentiles-histogram` property), aur Prometheus mein `histogram_quantile(0.99, sum by (le)(rate(..._bucket[5m])))`. Client-side percentiles (app ka khud calculate kiya p99) aggregate nahi hote: pods ke p99 ka average p99 nahi hota.
:::

::: card
@q Micrometer Observation API kya deta hai?
@a Ek baar code observe karo, handlers usse metrics (Timer) aur traces (spans) dono banate hain. Low-cardinality key-values metric tags bhi bante hain, high-cardinality sirf span attributes. Boot 3+ mein MVC, HTTP clients aur kai integrations isi se instrumented hain; tracing Micrometer Tracing + OpenTelemetry se, Sleuth ki jagah.
:::

::: card
@q Custom actuator endpoint kaise banaoge?
@a `@Endpoint(id = "features")` bean, methods pe `@ReadOperation` (GET), `@WriteOperation` (POST), `@DeleteOperation`; `@Selector` path variable banata hai. Phir exposure list mein daalo aur secure karo. Fayda `@RestController` pe: management port, base path, access/exposure config, security matchers aur JMX free mein milte hain.
:::

::: card
@q Production incident mein log level bina restart kaise badloge, aur limitation?
@a `POST /actuator/loggers/com.acme.payments` with `{"configuredLevel":"DEBUG"}`, kaam ke baad `null` bhej ke reset. Limitation: sirf us ek pod pe lagta hai aur restart pe chala jaata hai; endpoint write access maangta hai, toh ise secure rakhna zaroori hai.
:::

::: card
@q Actuator ko production ke liye harden kaise karoge?
@a Alag `management.server.port` jo public ingress route na kare; exposure sirf health, info, prometheus; access default none aur zaroori endpoints read-only; Spring Security chain with roles; env/configprops/heapdump/threaddump/shutdown kabhi public nahi; show-details when-authorized; probes main port pe additional paths se; base path badalna security nahi.
:::

::: card
@q `info` endpoint kis kaam aata hai?
@a Incident mein "is pod pe kaunsa version/commit chal raha hai" batata hai: build-info (Boot plugin ka `build-info` goal), git commit (git-commit-id plugin), aur opt-in env/java/os/process contributors. `info.*` properties ke liye `management.info.env.enabled=true` chahiye.
:::

::: card
@q Graceful shutdown ke dauraan readiness aur Kubernetes kaise saath kaam karte hain?
@a SIGTERM aane pe context close shuru hota hai aur readiness REFUSING_TRAFFIC (503) ho jaati hai, toh Kubernetes pod ko endpoints se hatata hai, jabki server in-flight requests poori karta hai. Ek chhota `preStop` sleep routing band hone ka time deta hai, aur `terminationGracePeriodSeconds` preStop + Spring shutdown timeout se bada hona chahiye.
:::

::: quiz
@q Fresh Boot app mein `spring-boot-starter-actuator` joda, koi config nahi. `GET /actuator/env` kya dega?
@options
- Saari properties plain text mein
- Saari properties masked values ke saath
- 404, kyunki HTTP pe default sirf `health` exposed hai
- 401, kyunki actuator default secured hai
@answer 3
@explain Default web exposure sirf `health` hai. `env` expose karne ke baad bhi Boot 3+ mein values default masked hoti hain.
:::

::: quiz
@q Readiness group mein `readinessState` aur `db` hain. Graceful shutdown shuru hua, DB UP hai. `/actuator/health/readiness` kya lautayega?
@options
- UP, HTTP 200
- OUT_OF_SERVICE, HTTP 503
- DOWN, HTTP 500
- UNKNOWN, HTTP 200
@answer 2
@explain Shutdown pe readiness REFUSING_TRAFFIC hoti hai jo OUT_OF_SERVICE map hoti hai, aur woh UP se zyada severe hai. OUT_OF_SERVICE ka HTTP code 503 hai.
:::

::: quiz
@q Team ne liveness probe `/actuator/health` pe lagaya jisme `db` aur `redis` indicators hain. Redis 30 second ke liye down hua. Sabse likely nateeja?
@options
- Kuch nahi, liveness sirf JVM dekhta hai
- Saare pods ka liveness fail, Kubernetes sab containers restart karta hai
- Sirf ek pod restart hota hai
- Readiness fail hota hai, liveness nahi
@answer 2
@explain Poora health endpoint sab components aggregate karta hai, toh Redis DOWN = health DOWN = har pod ka liveness fail. Liveness group mein sirf `livenessState` rakho.
:::

::: quiz
@q `http.server.requests` metric pe team `userId` tag jodna chahti hai taaki per-user latency dikhe. Sahi response?
@options
- Theek hai, Prometheus sab handle kar leta hai
- Nahi, unbounded tag har user ke liye nayi time series banayega; per-user detail traces/logs mein lo
- Theek hai agar `userId` hash kar diya jaaye
- Sirf staging mein theek hai
@answer 2
@explain Hash karne se bhi distinct values utni hi rehti hain. Cardinality explosion se app aur Prometheus dono ki memory phatti hai.
:::

::: quiz
@q 10 pods hain, har pod client-side p99 publish karta hai. Dashboard un 10 values ka average dikhata hai. Ye kya hai?
@options
- Sahi global p99
- Global p99 ka upper bound
- Statistically meaningful global p99 nahi; histogram buckets aggregate karne chahiye
- Global p50
@answer 3
@explain Percentiles average nahi hote. Histogram buckets ko sum karke `histogram_quantile` se combined percentile nikalta hai.
:::

::: quiz
@q `registry.gauge("cache.size", new ConcurrentHashMap<>(), Map::size)` likha, map ka koi aur reference nahi rakha. Kuch der baad gauge kya dikhayega?
@options
- Hamesha 0
- `NaN`, kyunki gauge weak reference rakhta hai aur map GC ho gaya
- Exception
- Sahi size
@answer 2
@explain Gauge observed object ko weakly reference karta hai. Strong reference apne bean ke field mein rakho.
:::

::: quiz
@q Actuator management port 8081 pe hai, app 8080 pe. Kubernetes probes ke liye best setup?
@options
- Probes 8081 pe `/actuator/health/liveness` hit karein
- `add-additional-paths: true` se `/livez` `/readyz` 8080 pe, probes wahan
- Probes `/actuator/heapdump` pe
- Probes ki zaroorat nahi, Kubernetes khud detect karta hai
@answer 2
@explain Probe ko asli serving port test karna chahiye. Management port zinda ho aur app port atka ho, toh 8081 wala probe galat green dega.
:::

::: quiz
@q `env` endpoint values masked dikhata hai. Phir bhi `heapdump` ko public rakhna kyun khatarnak hai?
@options
- Heap dump bada hota hai bas
- Heap dump raw memory hai: decrypted passwords, tokens aur PII usme plain mil sakte hain, masking wahan apply nahi hoti
- Heap dump sirf class names deta hai
- Heap dump se app band ho jaati hai
@answer 2
@explain Masking sirf `env`/`configprops` ke responses pe hai. Heap mein jo objects hain woh as-is dump hote hain. Production mein heapdump band ya strictly internal rakho.
:::

::: quiz
@q Custom actuator endpoint mein `@WriteOperation` method hai. Access `read-only` set hai. `POST` request ka kya hoga?
@options
- Chal jaayega
- Write operation block rahega, sirf `@ReadOperation` chalenge
- Endpoint gayab ho jaayega
- POST GET mein convert ho jaayega
@answer 2
@explain `read-only` access sirf read operations allow karta hai; write ke liye `unrestricted` chahiye.
:::

::: quiz
@q Incident mein `POST /actuator/loggers/com.acme` se DEBUG kiya, 8 pods hain aur load balancer round-robin hai. Kya hoga?
@options
- Saare pods DEBUG ho jaayenge
- Sirf us ek pod pe DEBUG hoga jisne request li; restart pe reset bhi
- Level permanently config mein save ho jaata hai
- Request reject hogi
@answer 2
@explain Loggers endpoint in-memory, per-instance change karta hai. Sab pods pe chahiye toh har pod pe ya central config se karo.
:::
