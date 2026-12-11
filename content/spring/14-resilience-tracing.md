# Resilience4j & distributed tracing

Microservices mein ek baat pakki hai: **kuch na kuch hamesha toota hua hoga.** `inventory-service` slow hai, payment gateway 503 de raha hai, ek pod GC pause mein hai. Sawaal ye nahi ki failure aayega ya nahi, sawaal ye hai ki tumhari service usse **phail jaati hai** ya **sambhal leti hai**. [HLD resilience chapter](#/topic/hld-21) mein timeouts, retries, circuit breaker aur bulkhead ka "kyun" dekha tha; yahan unka Spring/Java "kaise" hai: Resilience4j ke modules andar se, unka order, config, metrics, aur Framework 7 ke naye built-in `@Retryable` / `@ConcurrencyLimit`. Doosra half: jab request 6 services se guzar ke slow ho, toh **kahan** slow hui? Uska jawab distributed tracing hai: Micrometer Tracing + OpenTelemetry, traceId/spanId, W3C propagation, logs mein correlation, sampling, aur export ([observability chapter](#/topic/hld-22) ka Spring version).

## Failure kaise phailta hai

Ek scene: `checkout-service` har request pe `inventory-service` call karta hai, Tomcat ke 200 threads hain. Inventory normally 50 ms leta hai. Achanak uski DB slow hui aur calls 30 s lene lagi, bina timeout ke.

- 200 RPS × 30 s = 6000 concurrent calls chahiye, threads sirf 200. Kuch hi seconds mein saare threads inventory ke intezaar mein latke hain.
- Ab checkout ke **woh endpoints bhi** jawab nahi dete jo inventory use hi nahi karte (koi thread free nahi). Checkout down.
- Jo checkout ko call karte hain (gateway, cart) unke threads bhi latakne lage. **Cascading failure.**
- Aur upar se sab retry kar rahe hain, toh struggling inventory pe load teen guna. **Retry storm.**

Har resilience pattern is chain ki ek kadi todta hai:

| Pattern | Kaunsi problem | Resilience4j module |
|---|---|---|
| Timeout | Ek slow call thread ko hamesha ke liye na pakde | `TimeLimiter` (+ HTTP client timeouts) |
| Retry | Transient failures (network blip, 503 during deploy) | `Retry` |
| Circuit breaker | Jo service down hai usse baar-baar mat maaro, fail fast | `CircuitBreaker` |
| Bulkhead | Ek dependency saare threads na kha jaaye | `Bulkhead` / `ThreadPoolBulkhead` |
| Rate limiter | Apne aap ko (ya downstream ko) zyada calls se bachao | `RateLimiter` |
| Fallback | Fail hone pe kuch kaam ka jawab (cache, default) | `fallbackMethod` |

## Resilience4j overview

Resilience4j ek lightweight, functional library hai (Hystrix ki jagah aayi). Har module ek **decorator** hai: tumhare `Supplier`/`Callable`/`Function`/`CompletionStage` ko wrap karke naya function deta hai. Koi thread pool zabardasti nahi (Hystrix har command ko alag pool mein chalata tha), modules alag-alag jars hain, aur registries (`CircuitBreakerRegistry`, `RetryRegistry`...) named instances ko config ke saath manage karti hain.

Spring Boot ke saath do raaste:

1. **Resilience4j ka Spring Boot starter** (Boot 3 ke liye `resilience4j-spring-boot3`): annotations (`@CircuitBreaker`, `@Retry`, `@Bulkhead`, `@RateLimiter`, `@TimeLimiter`), YAML config, Actuator endpoints, Micrometer metrics. Annotations AOP se chalti hain, toh AOP starter bhi chahiye. Boot 4 ke saath kaunsa artifact/version chahiye, ye Resilience4j ki current release notes mein check karo.
2. **Spring Cloud Circuit Breaker** (`spring-cloud-starter-circuitbreaker-resilience4j`): ek abstraction (`CircuitBreakerFactory`) jiske neeche Resilience4j hai. Gateway ka `CircuitBreaker` filter aur Feign ka circuit breaker support isi pe chalte hain.

Annotations proxy-based hain: wahi [self-invocation pitfall](#/topic/spring-05). Same class ke andar `this.callInventory()` = koi circuit breaker nahi.

## CircuitBreaker

Bijli ke fuse jaisa: zyada current (failures) aaya toh circuit "trip" ho jaata hai aur kuch der tak calls jaati hi nahi.

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN: failure or slow-call rate >= threshold (after minimum calls)
    OPEN --> HALF_OPEN: waitDurationInOpenState elapsed
    HALF_OPEN --> CLOSED: trial calls below threshold
    HALF_OPEN --> OPEN: trial calls still failing
```

| State | Calls ka kya hota hai |
|---|---|
| **CLOSED** | Normal. Har call ka result sliding window mein record hota hai |
| **OPEN** | Calls downstream tak jaati hi nahi: turant `CallNotPermittedException` (fallback chalta hai). Downstream ko saans lene ka time milta hai, aur caller ke threads bachte hain |
| **HALF_OPEN** | Sirf limited trial calls (`permittedNumberOfCallsInHalfOpenState`) jaati hain. Unke result se decide: CLOSED ya wapas OPEN |

Teen special states bhi hain: `DISABLED` (hamesha allow), `FORCED_OPEN` (hamesha reject, manual kill switch), `METRICS_ONLY` (sirf naapo, trip mat karo). Ye Actuator ya registry API se manually set hote hain.

### Sliding windows: count-based vs time-based

Failure rate kis data pe nikle?

- **COUNT_BASED**: last N calls ka ring buffer. `slidingWindowSize: 100` = last 100 calls. Simple, low-traffic services ke liye predictable.
- **TIME_BASED**: last N seconds ki calls. Andar N buckets (har second ka ek partial aggregation) hote hain; purana bucket slide hote hi hat jaata hai. High-traffic services ke liye behtar, kyunki "last 10 seconds" ka matlab traffic ke saath nahi badalta.

Do thresholds trip kar sakte hain: **failure rate** (`failureRateThreshold`, default 50%) aur **slow call rate** (`slowCallRateThreshold` with `slowCallDurationThreshold`): jo calls fail nahi hui par bahut slow hain, woh bhi "bimaar downstream" ka signal hain. Aur **`minimumNumberOfCalls`**: itni calls se pehle rate calculate hi nahi hota, warna pehli 2 mein se 1 fail = 50% = trip.

Neeche ek count-based circuit breaker plain Java mein, manual clock ke saath (real time nahi, taaki output deterministic rahe). Window 5, minimum 5 calls, 50% pe trip, OPEN mein 10 s wait, HALF_OPEN mein 2 trial calls:

```java run
import java.util.*;
import java.util.function.*;

enum State { CLOSED, OPEN, HALF_OPEN }

class ManualClock {
    private long seconds;
    long now() { return seconds; }
    void set(long s) { seconds = s; }
}

class CallNotPermittedException extends RuntimeException {
    CallNotPermittedException() { super("circuit is OPEN, call not permitted"); }
}

// A count-based circuit breaker in the spirit of Resilience4j's COUNT_BASED sliding window.
class CircuitBreaker {
    private final int windowSize, minimumCalls, halfOpenPermitted;
    private final double failureRateThreshold;
    private final long waitInOpenSeconds;
    private final ManualClock clock;

    private State state = State.CLOSED;
    private final Deque<Boolean> window = new ArrayDeque<>();   // true = failure
    private long openedAt;
    private int halfOpenCalls, halfOpenFailures;

    CircuitBreaker(int windowSize, int minimumCalls, double failureRateThreshold,
                   long waitInOpenSeconds, int halfOpenPermitted, ManualClock clock) {
        this.windowSize = windowSize;
        this.minimumCalls = minimumCalls;
        this.failureRateThreshold = failureRateThreshold;
        this.waitInOpenSeconds = waitInOpenSeconds;
        this.halfOpenPermitted = halfOpenPermitted;
        this.clock = clock;
    }

    State state() { return state; }

    <T> T call(Supplier<T> action) {
        if (state == State.OPEN && clock.now() - openedAt >= waitInOpenSeconds) transition(State.HALF_OPEN);
        if (state == State.OPEN) throw new CallNotPermittedException();
        if (state == State.HALF_OPEN && halfOpenCalls >= halfOpenPermitted) throw new CallNotPermittedException();
        try {
            T result = action.get();
            record(false);
            return result;
        } catch (RuntimeException e) {
            record(true);
            throw e;
        }
    }

    private void record(boolean failed) {
        if (state == State.HALF_OPEN) {
            halfOpenCalls++;
            if (failed) halfOpenFailures++;
            if (halfOpenCalls == halfOpenPermitted) {
                double rate = 100.0 * halfOpenFailures / halfOpenCalls;
                transition(rate >= failureRateThreshold ? State.OPEN : State.CLOSED);
            }
            return;
        }
        window.addLast(failed);
        if (window.size() > windowSize) window.removeFirst();   // ring buffer of the last N calls
        if (window.size() >= minimumCalls && failureRate() >= failureRateThreshold) transition(State.OPEN);
    }

    double failureRate() {
        long failures = window.stream().filter(f -> f).count();
        return 100.0 * failures / window.size();
    }

    String window() {
        StringBuilder sb = new StringBuilder();
        for (boolean f : window) sb.append(f ? 'F' : 'S');
        return sb.toString();
    }

    private void transition(State to) {
        System.out.println("    >> " + state + " -> " + to + " at t=" + clock.now() + "s");
        state = to;
        window.clear();
        halfOpenCalls = 0;
        halfOpenFailures = 0;
        if (to == State.OPEN) openedAt = clock.now();
    }
}

class Main {
    public static void main(String[] args) {
        ManualClock clock = new ManualClock();
        // window 5, minimum 5 calls, open at >= 50% failures, wait 10 s, 2 trial calls in HALF_OPEN
        CircuitBreaker cb = new CircuitBreaker(5, 5, 50.0, 10, 2, clock);

        long[] times =     {0, 1, 2, 3, 4, 5, 6, 8, 15, 15, 16, 30, 31};
        boolean[] fails =  {false, false, true, false, true, true, false, false, false, true, false, false, false};

        for (int i = 0; i < times.length; i++) {
            clock.set(times[i]);
            boolean downstreamFails = fails[i];
            String outcome;
            try {
                outcome = cb.call(() -> {
                    if (downstreamFails) throw new IllegalStateException("503 from inventory-service");
                    return "200 OK";
                });
            } catch (CallNotPermittedException e) {
                outcome = "rejected fast -> fallback";
            } catch (IllegalStateException e) {
                outcome = "failed (" + e.getMessage() + ")";
            }
            String w = "";
            if (cb.state() == State.CLOSED && !cb.window().isEmpty())
                w = " window=" + cb.window() + (cb.window().length() < 5 ? " rate=n/a (<5 calls)"
                        : String.format(" rate=%.0f%%", cb.failureRate()));
            System.out.printf("t=%2ds call %2d: %-36s state=%s%s%n", times[i], i + 1, outcome, cb.state(), w);
        }
    }
}
```

```output
t= 0s call  1: 200 OK                               state=CLOSED window=S rate=n/a (<5 calls)
t= 1s call  2: 200 OK                               state=CLOSED window=SS rate=n/a (<5 calls)
t= 2s call  3: failed (503 from inventory-service)  state=CLOSED window=SSF rate=n/a (<5 calls)
t= 3s call  4: 200 OK                               state=CLOSED window=SSFS rate=n/a (<5 calls)
t= 4s call  5: failed (503 from inventory-service)  state=CLOSED window=SSFSF rate=40%
    >> CLOSED -> OPEN at t=5s
t= 5s call  6: failed (503 from inventory-service)  state=OPEN
t= 6s call  7: rejected fast -> fallback            state=OPEN
t= 8s call  8: rejected fast -> fallback            state=OPEN
    >> OPEN -> HALF_OPEN at t=15s
t=15s call  9: 200 OK                               state=HALF_OPEN
    >> HALF_OPEN -> OPEN at t=15s
t=15s call 10: failed (503 from inventory-service)  state=OPEN
t=16s call 11: rejected fast -> fallback            state=OPEN
    >> OPEN -> HALF_OPEN at t=30s
t=30s call 12: 200 OK                               state=HALF_OPEN
    >> HALF_OPEN -> CLOSED at t=31s
t=31s call 13: 200 OK                               state=CLOSED
```

Trace padho:

- Calls 1–4: window chhota hai, rate calculate hi nahi hota (`minimumNumberOfCalls`). Call 5 ke baad 2/5 = 40%: abhi theek.
- Call 6 fail: window `SFSFF` (purana `S` ring buffer se bahar), 3/5 = 60% ≥ 50% → **OPEN**.
- t=6, t=8: downstream ko call gayi hi nahi, turant fallback. Yahi caller ke threads bachata hai.
- t=15: 10 s ho gaye → HALF_OPEN. Do trial calls: ek pass, ek fail = 50% ≥ threshold → wapas OPEN (naya 10 s timer).
- t=30: phir HALF_OPEN, dono trials pass → **CLOSED**, window reset.

Ek baat Resilience4j mein alag hai: OPEN → HALF_OPEN transition default mein **agli call aane pe** hota hai (jaise humare demo mein), background timer se nahi. `automaticTransitionFromOpenToHalfOpenEnabled: true` karo toh ek scheduler wait khatam hote hi transition kar deta hai.

### Kya "failure" count hota hai?

Default mein har exception failure hai. Ye galat ho sakta hai: `404 SkuNotFound` ya validation error ka matlab downstream healthy hai, bas data nahi mila. Inhe count kiya toh "bahut saare invalid SKUs" circuit khol denge aur valid requests bhi rukengi.

- `recordExceptions`: sirf ye failures hain (timeouts, connection errors, 5xx).
- `ignoreExceptions`: ye na success na failure, count hi nahi (business exceptions).
- `recordResult` predicate: response object dekh ke failure decide karo (jaise status 503 return hua).

## Retry with backoff + jitter

Retry transient failures ke liye hai: network blip, deploy ke dauraan ek pod ka 503, leader election. **Permanent failures** (400, 401, 404, validation) pe retry bekaar hai, aur **non-idempotent** operations (payment charge) pe retry khatarnaak: pehli call shayad succeed hui thi, sirf response kho gaya. Wahan idempotency key chahiye ([hld-17](#/topic/hld-17)).

Teen rules:
1. **Kam attempts**: 2–3 total. Zyada retries = downstream pe load multiply.
2. **Exponential backoff**: har attempt ke beech intezaar badhao (100 ms, 200 ms, 400 ms...) ek cap tak, taaki downstream ko recover hone ka time mile.
3. **Jitter**: 1000 clients ek saath fail hue aur sab ne exactly 100 ms baad retry kiya = phir ek saath spike (thundering herd). Random jitter unhe faila deta hai. "Full jitter" = `random(0, backoff)`.

```java run
import java.util.*;
import java.util.function.*;

class Main {
    // Exponential backoff: base * multiplier^(attempt-1), capped. Jitter spreads retries of many clients apart.
    static long backoffMillis(int attempt, long base, double multiplier, long cap) {
        return Math.min(cap, (long) (base * Math.pow(multiplier, attempt - 1)));
    }

    static <T> T retry(Supplier<T> call, int maxAttempts, Random rnd, List<String> log) {
        for (int attempt = 1; ; attempt++) {
            try {
                return call.get();
            } catch (RuntimeException e) {
                if (attempt == maxAttempts) {
                    log.add("attempt " + attempt + " failed, giving up");
                    throw e;
                }
                long exp = backoffMillis(attempt, 100, 2.0, 1000);
                long jittered = (long) (rnd.nextDouble() * exp);         // "full jitter": uniform in [0, exp)
                log.add("attempt " + attempt + " failed (" + e.getMessage() + "), backoff=" + exp
                        + " ms, with full jitter=" + jittered + " ms");
                // a real client would sleep here (or schedule the retry without blocking a thread)
            }
        }
    }

    public static void main(String[] args) {
        Random rnd = new Random(7);                                     // fixed seed => deterministic demo
        int[] calls = {0};
        List<String> log = new ArrayList<>();
        String result = retry(() -> {
            calls[0]++;
            if (calls[0] < 4) throw new IllegalStateException("timeout");
            return "200 OK on call " + calls[0];
        }, 5, rnd, log);
        log.forEach(System.out::println);
        System.out.println("result: " + result);

        log.clear();
        try {
            retry(() -> { throw new IllegalStateException("503"); }, 3, rnd, log);
        } catch (IllegalStateException e) {
            log.forEach(System.out::println);
            System.out.println("caller sees: " + e.getMessage());
        }
        System.out.println("backoff without jitter for attempts 1..6: "
                + java.util.stream.IntStream.rangeClosed(1, 6).mapToObj(a -> backoffMillis(a, 100, 2.0, 1000)).toList());
    }
}
```

```output
attempt 1 failed (timeout), backoff=100 ms, with full jitter=73 ms
attempt 2 failed (timeout), backoff=200 ms, with full jitter=149 ms
attempt 3 failed (timeout), backoff=400 ms, with full jitter=139 ms
result: 200 OK on call 4
attempt 1 failed (503), backoff=100 ms, with full jitter=89 ms
attempt 2 failed (503), backoff=200 ms, with full jitter=141 ms
attempt 3 failed, giving up
caller sees: 503
backoff without jitter for attempts 1..6: [100, 200, 400, 800, 1000, 1000]
```

Fixed seed (`new Random(7)`) sirf demo ko deterministic banane ke liye hai; real code mein seed nahi. Aur real client is delay ke liye sleep karega (ya non-blocking scheduler pe agla attempt schedule karega).

Resilience4j mein `maxAttempts` **pehli call ko bhi count karta hai** (`maxAttempts: 3` = 1 call + 2 retries). `enableExponentialBackoff`, `exponentialBackoffMultiplier`, `enableRandomizedWait` / `randomizedWaitFactor` se backoff aur jitter config hote hain, ya programmatically `IntervalFunction.ofExponentialRandomBackoff(...)`. `retryExceptions` / `ignoreExceptions` se decide karo kis pe retry ho.

## RateLimiter, Bulkhead, TimeLimiter

### RateLimiter

Ek period mein kitni calls allowed: `limitForPeriod` calls har `limitRefreshPeriod` mein. Permit na mile toh `timeoutDuration` tak wait, phir `RequestNotPermitted`. Use: kisi third-party API ka quota (jaise "100 calls/second, warna ban") respect karna, ya apne expensive endpoint ko protect karna. Ye **ek instance ke andar** limit hai: 5 pods = 5 guna total. Distributed limit chahiye toh Redis-based limiter (gateway level, [spring-13](#/topic/spring-13)).

### Bulkhead: semaphore vs thread pool

Jahaz ke compartments: ek mein paani bhara toh poora jahaz nahi doobta. Ek dependency ke liye concurrent calls ki limit, taaki woh saare threads na kha jaaye.

| | `SemaphoreBulkhead` (default) | `ThreadPoolBulkhead` |
|---|---|---|
| Kaise | Caller ke hi thread pe chalta hai; ek semaphore concurrent calls gin-ta hai | Call alag bounded thread pool + queue pe chalti hai |
| Config | `maxConcurrentCalls`, `maxWaitDuration` | `coreThreadPoolSize`, `maxThreadPoolSize`, `queueCapacity`, `keepAliveDuration` |
| Return type | Kuch bhi (sync) | Sirf `CompletionStage` / `CompletableFuture` |
| Overhead | Bahut kam | Thread hand-off, context (MDC, security, tracing) propagate karna padta hai |
| Kab | Default choice; virtual threads ke saath especially | Caller thread ko isolate karna ho aur async model chal raha ho |

Full hone pe `BulkheadFullException`. Virtual threads ke zamane mein threads sasta hai, par **downstream ki capacity** nahi: 10,000 virtual threads ek saath DB ko 10,000 queries bhejenge. Isliye semaphore-style limit (ya Framework 7 ka `@ConcurrencyLimit`) aur bhi important ho gaya hai.

### TimeLimiter

Async call (`CompletableFuture`/`CompletionStage`) pe time limit: `timeoutDuration` (default 1 s) ke baad `TimeoutException`, aur `cancelRunningFuture: true` ho toh future cancel. Sync calls ke liye TimeLimiter kaam ka nahi: wahan **HTTP client ke connect/read timeouts** hi asli timeout hain (`RestClient` request factory, Feign config). Yaad rakho: `future.cancel(true)` thread ko interrupt kar sakta hai par blocking socket read interrupt pe hamesha nahi rukta, toh socket timeout zaroori hai.

## Annotations ka order aur decorators kaise stack hote hain

Ek method pe kai annotations:

```java nocheck
@Service
class InventoryGateway {
    private final InventoryClient client;
    private final StockCache cache;

    InventoryGateway(InventoryClient client, StockCache cache) {
        this.client = client;
        this.cache = cache;
    }

    @Retry(name = "inventory")
    @CircuitBreaker(name = "inventory", fallbackMethod = "cachedStock")
    @Bulkhead(name = "inventory")
    public Stock stock(String sku) {
        return client.stock(sku);
    }

    // same params + the exception; must be in the same class
    private Stock cachedStock(String sku, CallNotPermittedException e) {
        return cache.get(sku).orElse(Stock.unknown(sku));       // circuit open: serve stale data
    }

    private Stock cachedStock(String sku, Exception e) {
        return Stock.unknown(sku);                                // any other failure
    }
}
```

Annotations kis order mein likhi hain, isse farak **nahi** padta. Resilience4j ke Spring aspects ka default order fixed hai:

```text
Retry ( CircuitBreaker ( RateLimiter ( TimeLimiter ( Bulkhead ( yourMethod ) ) ) ) )
```

Matlab **Retry sabse bahar** hai. Iske consequences:

- Har retry attempt circuit breaker se guzarta hai, toh har attempt CB ki window mein count hota hai. Circuit OPEN hua toh agla retry attempt turant `CallNotPermittedException` paayega. Isliye `CallNotPermittedException` ko `ignoreExceptions` (Retry config) mein daalo, warna open circuit pe bhi retry loop chalega.
- Bulkhead sabse andar: ek attempt ek permit leta hai aur attempt ke baad chhod deta hai, backoff wait ke dauraan permit nahi pakadta.
- Order badalna ho toh har aspect ka order property hai (`resilience4j.retry.retryAspectOrder`, `resilience4j.circuitbreaker.circuitBreakerAspectOrder`...): **bada number = pehle chalta hai (bahar)**.

Programmatic API mein order explicit hai. `Decorators` mein jo `with...` pehle likha, woh **andar** hai:

```java nocheck
Supplier<Stock> decorated = Decorators.ofSupplier(() -> client.stock(sku))
    .withBulkhead(bulkhead)            // innermost
    .withCircuitBreaker(circuitBreaker)
    .withRetry(retry)                  // outermost
    .withFallback(List.of(CallNotPermittedException.class, BulkheadFullException.class),
                  ex -> Stock.unknown(sku))
    .decorate();
Stock s = decorated.get();
```

### Fallbacks: kya wapas karein?

Fallback method same class mein, same return type, same parameters + last parameter exception ka. Kai fallbacks hon toh **sabse specific exception type** wala chunna jaata hai. Achhe fallbacks:

- Cache se stale data ("stock: shayad available").
- Default / degraded response (recommendations ki jagah "bestsellers" static list).
- Kaam queue mein daal ke "accepted, baad mein process hoga" (202).
- Clear error jaldi (fail fast bhi ek valid fallback hai).

Bura fallback: exception nigal ke `null` ya galat data wapas karna (payment "success" maan lena). Fallback business decision hai, technical nahi: product owner se poochho ki inventory down ho toh checkout allow karein ya nahi.

## Config in YAML aur metrics via Actuator

```yaml
resilience4j:
  circuitbreaker:
    configs:
      default:
        sliding-window-type: COUNT_BASED
        sliding-window-size: 50
        minimum-number-of-calls: 20
        failure-rate-threshold: 50
        slow-call-duration-threshold: 2s
        slow-call-rate-threshold: 80
        wait-duration-in-open-state: 30s
        permitted-number-of-calls-in-half-open-state: 5
        automatic-transition-from-open-to-half-open-enabled: true
        register-health-indicator: true
        record-exceptions:
          - java.io.IOException
          - java.util.concurrent.TimeoutException
          - org.springframework.web.client.HttpServerErrorException
        ignore-exceptions:
          - com.shop.inventory.SkuNotFoundException
    instances:
      inventory:
        base-config: default
      payments:
        base-config: default
        sliding-window-type: TIME_BASED
        sliding-window-size: 10            # seconds
  retry:
    instances:
      inventory:
        max-attempts: 3                    # includes the first call
        wait-duration: 200ms
        enable-exponential-backoff: true
        exponential-backoff-multiplier: 2
        enable-randomized-wait: true       # jitter; with exponential backoff = exponential random backoff
        retry-exceptions:
          - java.io.IOException
        ignore-exceptions:
          - io.github.resilience4j.circuitbreaker.CallNotPermittedException
  bulkhead:
    instances:
      inventory:
        max-concurrent-calls: 20
        max-wait-duration: 10ms
  ratelimiter:
    instances:
      sms-provider:
        limit-for-period: 100
        limit-refresh-period: 1s
        timeout-duration: 0

management:
  endpoints:
    web:
      exposure:
        include: health, metrics, prometheus, circuitbreakers, circuitbreakerevents, retries
  health:
    circuitbreakers:
      enabled: true
```

Resilience4j ke defaults (window 100, minimum 100 calls, open mein 60 s wait) kaafi conservative hain: low-traffic service mein 100 calls aane mein hi minutes lag jaate hain. Apne traffic ke hisaab se tune karo.

**Observability**:
- `/actuator/circuitbreakers`: har breaker ki state aur failure rate. `/actuator/circuitbreakerevents`: recent events (state transitions, errors, not-permitted calls).
- `/actuator/health`: `register-health-indicator: true` ho toh breakers health mein dikhte hain. Dhyaan: OPEN circuit pe poori app ka health DOWN dikhana kabhi theek nahi; Kubernetes liveness probe us pe pod restart kar dega jabki problem downstream mein hai. Breaker health ko liveness mein mat jodo.
- Micrometer metrics (Prometheus): `resilience4j_circuitbreaker_state`, `resilience4j_circuitbreaker_calls_seconds` (kind = successful/failed/not_permitted/ignored), `resilience4j_circuitbreaker_failure_rate`, `resilience4j_retry_calls` (successful_without_retry, successful_with_retry, failed_with_retry...), `resilience4j_bulkhead_available_concurrent_calls`. Alert lagao: "circuit OPEN for > 2 min" aur "retry rate badh gaya".

## Framework 7 built-in: `@Retryable` aur `@ConcurrencyLimit` vs Resilience4j

Spring Framework 7 ne core mein do basic resilience features daale (pehle Spring Retry alag project tha):

```java nocheck
@Configuration
@EnableResilientMethods
class ResilienceConfig { }

@Service
class NotificationClient {
    @Retryable(includes = IOException.class, maxRetries = 3, delay = 200, multiplier = 2, jitter = 50, maxDelay = 2000)
    public void send(Notification n) throws IOException { ... }

    @ConcurrencyLimit(10)                  // at most 10 concurrent executions of this method
    public Report generate(ReportRequest r) { ... }
}
```

- `@Retryable` (package `org.springframework.resilience.annotation`): default mein **3 retries pehli call ke baad**, 1 s delay. `delay`, `multiplier`, `maxDelay`, `jitter`, `includes`/`excludes` se tune. Reactive return types (`Mono`/`Flux`) pe bhi chalta hai. Note karo naming: Framework ka `maxRetries` retries gin-ta hai, Resilience4j ka `maxAttempts` pehli call samet.
- `@ConcurrencyLimit`: ek method ke concurrent executions ki limit (semaphore-bulkhead jaisa). Virtual threads ke saath downstream ko protect karne ke liye khaas useful.
- Programmatic: `RetryTemplate` ab `spring-core` mein hai.
- Proxy-based hain: self-invocation pitfall yahan bhi.

| Need | Framework 7 built-in | Resilience4j |
|---|---|---|
| Simple retry with backoff + jitter | ✓ `@Retryable` | ✓ `@Retry` |
| Concurrency limit | ✓ `@ConcurrencyLimit` | ✓ `@Bulkhead` (+ thread-pool variant) |
| Circuit breaker | ✗ | ✓ |
| Rate limiter, time limiter | ✗ | ✓ |
| Fallback methods | ✗ (exception caller tak jaata hai) | ✓ `fallbackMethod` |
| Per-instance YAML config, Actuator endpoints, rich metrics | Limited | ✓ |
| Extra dependency | Nahi | Haan |

Rule of thumb: sirf retry ya concurrency limit chahiye → Framework built-ins (ek dependency kam). Circuit breaker, fallbacks, ya operational visibility (dashboards, events) chahiye → Resilience4j. Dono ko **ek hi method pe** mat milao: do retry layers = multiplied attempts.

::: interview
"Circuit breaker aur retry ek saath kaise configure karoge?" → "Retry bahar, circuit breaker andar (Resilience4j ka default order yahi hai). Retry max 3 attempts with exponential backoff + jitter, sirf idempotent calls aur transient exceptions (IO, timeout, 5xx) pe. `CallNotPermittedException` retry se ignore, taaki open circuit pe retry na ho. Business exceptions (404, validation) CB se bhi ignore. Har call pe client-level read timeout, aur fallback stale cache ya clear error. Metrics se circuit state pe alert." Ye jawab sirf annotations ke naam se kaafi aage hai.
:::

## Distributed tracing: kyun

Ek checkout request: gateway → checkout → (cart, inventory, pricing → promotions, payment → fraud) → Kafka → notification. User bolta hai "checkout 4 second le raha hai". Har service ke logs alag-alag pods pe, alag files mein. Kaunsa hop slow hai?

**Distributed tracing** har request ko ek **trace id** deta hai jo har hop ke saath aage jaata hai. Har unit of work (ek HTTP call, ek DB query, ek Kafka publish) ek **span** hai:

| Concept | Kya hai |
|---|---|
| **Trace** | Ek request ki poori journey; spans ka tree. Id 128-bit (32 hex chars) |
| **Span** | Ek operation: naam, start/end time, parent span id, attributes/tags (`http.method`, `db.system`), events, status. Id 64-bit (16 hex chars) |
| **Parent/child** | Checkout ka "call inventory" span inventory ke server span ka parent hai |
| **Context propagation** | Trace id + parent span id ko process boundary ke paar bhejna (HTTP headers, Kafka headers) |
| **Baggage** | Trace ke saath chalne wale custom key-values (jaise `tenant-id`), har hop pe available |

Result: ek waterfall chart (Zipkin/Jaeger/Tempo UI) jo seedha dikhata hai: pricing → promotions ka span 3.2 s le raha hai, aur andar ek DB query 3.1 s ki.

## Micrometer Tracing + OpenTelemetry

Spring Cloud Sleuth Boot 2.x ke saath tracing deta tha. **Sleuth Boot 3 se supported nahi hai**: uska core **Micrometer Tracing** mein chala gaya, aur Spring ka instrumentation **Micrometer Observation API** pe aa gaya. Boot 4 mein bhi yahi model hai.

Layers samjho:

```mermaid
flowchart TB
    A["Your code and Spring instrumentation (Observation API)"] --> B["Micrometer Tracing (facade)"]
    B --> C["Bridge: OpenTelemetry or Brave"]
    C --> D["Exporter: OTLP or Zipkin"]
    D --> E["OTel Collector (optional)"]
    E --> F["Backend: Tempo / Jaeger / Zipkin"]
```

- **Observation API**: Spring khud apne components ko instrument karta hai: incoming HTTP requests, `RestClient`/`WebClient`/`RestTemplate` (Boot ke diye builders se bane hon tab), `@Scheduled`, Kafka/RabbitMQ templates aur listeners (observation enable karna padta hai), JDBC (extra library se). Ek observation se **metric aur span dono** bante hain.
- **Micrometer Tracing**: vendor-neutral facade (`Tracer`, `Span`), jaise SLF4J logging ke liye.
- **Bridge**: `micrometer-tracing-bridge-otel` (OpenTelemetry SDK) ya `micrometer-tracing-bridge-brave` (Zipkin ka Brave). Aaj ka default choice OTel hai.
- **Exporter**: OTLP (OpenTelemetry protocol) ya Zipkin format. Boot 4 ke saath OpenTelemetry ke liye ek dedicated starter bhi aaya hai; exact dependency apne Boot version ki docs se lo.

Config (Boot 3.x property names; Boot 4 ne kuch OpenTelemetry properties ka namespace badla hai, upgrade pe properties migrator ya docs dekho):

```yaml
spring:
  application:
    name: checkout-service               # becomes service.name on every span
management:
  tracing:
    sampling:
      probability: 0.1                    # default 0.1 = 10% of new traces; 1.0 in dev
    propagation:
      type: w3c                           # w3c (default) or b3 for old Zipkin/Brave services
    baggage:
      remote-fields: tenant-id            # propagated over the wire
      correlation:
        fields: tenant-id                 # also put into MDC for logs
  otlp:
    tracing:
      endpoint: http://otel-collector:4318/v1/traces
```

Custom spans, jab framework ka instrumentation kaafi na ho:

```java nocheck
@Service
class PricingService {
    private final ObservationRegistry registry;
    PricingService(ObservationRegistry registry) { this.registry = registry; }

    Price price(Cart cart) {
        return Observation.createNotStarted("pricing.calculate", registry)
            .lowCardinalityKeyValue("cart.type", cart.type())          // metric tag + span attribute
            .highCardinalityKeyValue("cart.id", cart.id())             // span only (never a metric tag)
            .observe(() -> rules.apply(cart));                         // timer + span around the work
    }
}
```

Ya `@Observed(name = "pricing.calculate")` annotation (observation aspect bean ke saath). **Low vs high cardinality**: low-cardinality values (status, type) metrics tags banti hain; high-cardinality values (user id, cart id) sirf span pe, warna Prometheus mein lakhon time series ban jaayengi.

### Alternative: OpenTelemetry Java agent

`-javaagent:opentelemetry-javaagent.jar` bina code change ke bytecode instrumentation karta hai (JDBC, Kafka client, HTTP clients, bahut saari libraries). Fayda: zero code, broad coverage. Nuksan: startup overhead, agent aur Micrometer dono chalein toh duplicate spans, aur Spring-specific observations ka control kam. Team ek hi raasta chune.

## traceId/spanId aur W3C propagation

Process ke andar current span ek thread-local/context mein rehta hai. Process ke bahar **headers** mein jaata hai. Standard: **W3C Trace Context**.

```text
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             |  |                                |                |
             |  trace-id (32 hex)                 parent span id   flags (01 = sampled)
             version
tracestate: vendor-specific extra data (optional)
baggage: tenant-id=acme
```

- Upstream ne `traceparent` bheja → server naya span banata hai usi trace id ke saath, parent = header ka span id.
- Header nahi aaya → naya trace shuru (root span) aur sampling decision yahin hota hai.
- Purane Zipkin ecosystem ka format **B3** hai (`X-B3-TraceId`, `X-B3-SpanId`, `X-B3-Sampled`, ya single `b3` header). Mixed fleet mein dono propagation types enable kar sakte ho.

Propagation tabhi chalti hai jab outgoing call **instrumented client** se jaaye. Classic bugs:
- `new RestTemplate()` ya `RestClient.create()` khud banaya → koi observation nahi → trace yahin toot gaya. Hamesha Boot ka auto-configured `RestClient.Builder` / `WebClient.Builder` inject karke client banao.
- Kafka: producer/consumer pe observation enable karo, warna async hop pe trace tootega.
- `@Async`, `CompletableFuture.supplyAsync`, custom executors: context thread-local hai, naye thread pe nahi jaata ([spring-11](#/topic/spring-11) wala `SecurityContext` jaisa problem). Fix: executor pe `ContextPropagatingTaskDecorator` (Micrometer ki context-propagation library), aur Reactor mein automatic context propagation (`spring.reactor.context-propagation=auto` / `Hooks.enableAutomaticContextPropagation()`).

## MDC log correlation

Trace ka asli jaadu logs ke saath milta hai. Micrometer Tracing current `traceId` aur `spanId` ko SLF4J **MDC** mein daalta hai, aur Boot 3.2+ ka default log pattern unhe har line mein likhta hai (tracing on ho tab):

```text
2026-12-11T10:15:02.114Z  INFO 1 --- [checkout-service] [nio-8080-exec-7] [4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7] c.s.checkout.CheckoutService : reserving stock for cart c-981
```

Ab Loki/Elasticsearch mein `traceId` se search karo aur 6 services ki saari log lines ek saath, order mein. Grafana jaisi tools mein trace se logs aur logs se trace pe ek click mein jaa sakte ho. Structured JSON logging (Boot 3.4+ mein built-in `logging.structured.format.console=ecs` / `logstash` jaise formats) ke saath trace id ek proper field ban jaata hai.

Metrics ke saath bhi link: **exemplars**. Prometheus histogram ke ek slow bucket ke saath ek sample trace id attach hota hai: dashboard pe p99 spike pe click → us slow request ka trace.

## Sampling

Har request ka trace store karna mehenga hai (storage, network, CPU). **Sampling** decide karta hai kaunse traces rakhne hain.

| | Head-based | Tail-based |
|---|---|---|
| Decision kab | Trace ke **shuru** mein (root span pe) | Trace **poora hone ke baad** |
| Kaun karta hai | App (Micrometer/OTel SDK), `traceparent` flags se downstream ko pata chalta hai | OTel Collector (tail sampling processor) jo saare spans buffer karta hai |
| Fayda | Sasta, simple; downstream parent ka decision follow karte hain (consistent traces) | "Saare errors aur saari slow requests rakho, baaki 1%" jaisi smart policies |
| Nuksan | Random 10% mein rare error wala trace shayad na mile | Collector pe memory/complexity, saare spans ek collector instance tak pahunchne chahiye |

Spring ka `management.tracing.sampling.probability` head-based hai, **default 0.1** (10%). Local/dev mein 1.0 karo, warna "trace dikh hi nahi raha" ka confusion hoga. Production mein aksar: apps 100% export karein → Collector tail sampling kare. Ya apps 5–10% head sampling, agar volume bahut hai.

Pipeline: app → **OTLP** → **OpenTelemetry Collector** (batching, sampling, attributes redact karna, multiple backends) → **Grafana Tempo** / **Jaeger** / **Zipkin**. Jaeger aur Tempo OTLP natively lete hain. Collector beech mein rakhne se backend badalna app redeploy kiye bina ho jaata hai.

## Common mistakes

| Mistake | Asar | Fix |
|---|---|---|
| Timeout nahi, sirf circuit breaker | CB tab trip hota hai jab calls fail hon; 60 s latki calls fail hi nahi hoti, threads phir bhi khatam | HTTP client read timeout + slow-call threshold |
| Retry har layer pe | Failures multiply (3 × 3 × 3) | Ek layer, budget ke saath |
| Non-idempotent POST pe retry | Double charge, duplicate order | Idempotency key, ya retry sirf GET/PUT |
| Business exceptions CB mein count | 404s circuit khol dete hain | `ignoreExceptions` |
| CB health ko liveness probe se joda | Downstream down = saare pods restart loop | Liveness sirf apni health |
| Self-invocation | Annotation silently skip | Alag bean se call |
| `new RestTemplate()` / `RestClient.create()` | Trace toot jaata hai, metrics nahi | Boot ke builders inject karo |
| Sampling 0.1 pe dev mein debug | "Trace nahi mila" | Dev mein 1.0 |
| User id jaisi values metric tags mein | Cardinality explosion | High-cardinality sirf span pe |
| Sleuth dependency Boot 3/4 pe | Kaam nahi karti | Micrometer Tracing + OTel bridge |

## Quick recap

- Failure cascade: slow dependency → threads latke → poori service down → retry storm. Timeout, retry, circuit breaker, bulkhead, rate limiter, fallback har ek kadi todte hain.
- CircuitBreaker: CLOSED → OPEN (failure/slow-call rate ≥ threshold, `minimumNumberOfCalls` ke baad) → wait → HALF_OPEN (limited trials) → CLOSED ya OPEN. Count-based (last N calls) vs time-based (last N seconds). Business exceptions ignore karo.
- Retry: 2–3 attempts, exponential backoff + jitter, sirf transient + idempotent. Resilience4j `maxAttempts` pehli call samet.
- Bulkhead: semaphore (default, caller thread) vs thread-pool (async only). RateLimiter per-instance hai. TimeLimiter async ke liye; sync ke liye client timeouts.
- Aspect order: Retry ( CircuitBreaker ( RateLimiter ( TimeLimiter ( Bulkhead ( method ) ) ) ) ). Retry se `CallNotPermittedException` ignore karo. `Decorators` mein pehla `with` = andar.
- Fallback: same class, same signature + exception; sabse specific type jeetta hai; business decision hai.
- Actuator: `/actuator/circuitbreakers`, events, Prometheus metrics; CB health ko liveness se mat jodo.
- Framework 7: `@EnableResilientMethods` + `@Retryable` (default 3 retries, 1 s) + `@ConcurrencyLimit`. Circuit breaker/fallback/rate limiter ke liye Resilience4j.
- Tracing: Sleuth gaya → Micrometer Observation + Micrometer Tracing + OTel bridge + OTLP exporter → Collector → Tempo/Jaeger/Zipkin.
- W3C `traceparent` = version-traceId(32 hex)-spanId(16 hex)-flags. Boot ke builders se bane clients hi propagate karte hain; async ke liye context propagation.
- MDC mein traceId/spanId → logs correlate. Sampling default 0.1 (head-based); tail-based Collector mein.

::: card
@q Cascading failure kaise hota hai aur kaunse patterns use rokte hain?
@a Ek slow dependency pe bina timeout calls latakti hain, caller ke saare threads usi mein phas jaate hain, toh caller ke baaki endpoints bhi mar jaate hain aur upar wale callers bhi. Retries load aur badhate hain. Timeouts, circuit breaker (fail fast), bulkhead (threads isolate), bounded retries with backoff, aur fallbacks ise rokte hain.
:::

::: card
@q Circuit breaker ki states aur transitions batao.
@a CLOSED: normal, results window mein record. Failure ya slow-call rate threshold cross (minimum calls ke baad) → OPEN: calls turant reject (`CallNotPermittedException`), fallback chalta hai. `waitDurationInOpenState` ke baad → HALF_OPEN: limited trial calls; unka rate theek → CLOSED, warna wapas OPEN. Special: DISABLED, FORCED_OPEN, METRICS_ONLY.
:::

::: card
@q Count-based aur time-based sliding window mein farak?
@a Count-based last N calls ka ring buffer dekhta hai: low traffic pe predictable. Time-based last N seconds ki calls dekhta hai (per-second buckets): high traffic pe behtar kyunki window ka matlab traffic ke saath nahi badalta. `minimumNumberOfCalls` se pehle rate calculate hi nahi hota.
:::

::: card
@q Circuit breaker mein 404 ya validation errors ko failure kyun nahi ginna chahiye?
@a Woh batate hain downstream healthy hai, bas data invalid tha. Unhe count kiya toh bahut saare invalid requests circuit khol denge aur valid requests bhi reject hongi. `ignoreExceptions` mein daalo, aur `recordExceptions` mein sirf IO, timeout, 5xx jaise infra failures.
:::

::: card
@q Retry ke rules kya hain?
@a Sirf transient failures (timeout, connection reset, 503) pe, sirf idempotent operations pe (ya idempotency key ke saath), 2–3 attempts max, exponential backoff + jitter, aur sirf ek layer pe. Permanent errors (400, 401, 404) pe kabhi retry nahi.
:::

::: card
@q Backoff mein jitter kyun chahiye?
@a Bina jitter ke hazaaron clients jo ek saath fail hue, exactly same delay ke baad ek saath retry karte hain: thundering herd, downstream pe phir spike. Jitter (jaise full jitter = random(0, backoff)) retries ko time pe faila deta hai.
:::

::: card
@q Semaphore bulkhead aur thread-pool bulkhead mein farak?
@a Semaphore caller ke thread pe chalta hai aur sirf concurrent calls gin-ta hai: kam overhead, kisi bhi return type pe, default choice. Thread-pool bulkhead call ko alag bounded pool + queue pe chalata hai: caller isolate hota hai par sirf `CompletionStage` ke saath, aur context (MDC, security, trace) propagate karna padta hai.
:::

::: card
@q Resilience4j RateLimiter aur gateway ke Redis rate limiter mein farak?
@a Resilience4j RateLimiter ek JVM instance ke andar limit karta hai: 5 pods = 5 guna total. Mostly third-party quota respect karne ya apne method ko protect karne ke liye. Redis rate limiter (gateway pe) saare instances mein shared, distributed limit deta hai.
:::

::: card
@q Sync REST call ke liye TimeLimiter kaafi hai?
@a Nahi. TimeLimiter `CompletableFuture`/`CompletionStage` ke liye hai. Sync calls ke liye HTTP client ke connect aur read timeouts hi asli protection hain; future cancel karne se blocking socket read hamesha nahi rukta.
:::

::: card
@q Resilience4j annotations ka default execution order kya hai?
@a `Retry ( CircuitBreaker ( RateLimiter ( TimeLimiter ( Bulkhead ( method ) ) ) ) )`: Retry sabse bahar, Bulkhead sabse andar. Annotations kis order mein likhi hain usse farak nahi padta; badalna ho toh aspect order properties (bada number = bahar).
:::

::: card
@q Retry circuit breaker ke bahar hai toh `CallNotPermittedException` ka kya karna chahiye?
@a Retry config mein `ignoreExceptions` mein daalo. Warna circuit OPEN hone pe bhi retry har attempt pe turant reject paayega aur bekaar loop + backoff time waste karega. Open circuit ka matlab hi hai "abhi mat try karo".
:::

::: card
@q `Decorators` API mein order kaise decide hota hai?
@a Jo `with...` pehle call hota hai woh andar wrap hota hai. `ofSupplier(s).withBulkhead(b).withCircuitBreaker(cb).withRetry(r)` = Retry bahar, Bulkhead andar. Fallback aksar last mein, taaki saare failures (CB open, bulkhead full) pakde.
:::

::: card
@q Fallback method ke rules aur achhe fallback kya hain?
@a Same class, same return type, same parameters + last param exception; kai hon toh sabse specific exception type wala chunta hai. Achhe fallbacks: stale cache, degraded default response, queue karke 202, ya jaldi clear error. Galat data (jaise payment success maan lena) kabhi nahi.
:::

::: card
@q Framework 7 ka `@Retryable` aur `@ConcurrencyLimit` kya hai, aur Resilience4j se kaise alag?
@a `@EnableResilientMethods` ke saath core Spring mein retry (default 3 retries after first call, 1 s delay, multiplier, jitter, maxDelay, includes/excludes; reactive bhi) aur method concurrency limit. Circuit breaker, rate limiter, time limiter, fallbacks aur rich Actuator metrics nahi hain; unke liye Resilience4j. Simple retry/limit ke liye built-ins kaafi.
:::

::: card
@q Circuit breaker ko Kubernetes liveness probe se kyun nahi jodna chahiye?
@a OPEN circuit ka matlab downstream bimaar hai, ye pod nahi. Liveness fail hone pe K8s saare pods restart karega, jo kuch theek nahi karta aur capacity aur ghata deta hai. Liveness sirf process ki apni health dekhe; dependencies readiness ya alerts mein.
:::

::: card
@q Trace, span aur context propagation kya hain?
@a Trace ek request ki poori journey hai (128-bit trace id), span ek operation (64-bit span id, parent id, timing, attributes). Context propagation trace id + parent span id ko HTTP/Kafka headers mein agli service tak bhejta hai, taaki saare spans ek tree mein jud jaayein.
:::

::: card
@q Spring Cloud Sleuth ka kya hua?
@a Sleuth Boot 3 se supported nahi hai. Uska core Micrometer Tracing ban gaya. Ab Spring instrumentation Micrometer Observation API se hota hai, Micrometer Tracing facade hai, neeche OpenTelemetry (ya Brave) bridge, aur OTLP/Zipkin exporter.
:::

::: card
@q W3C `traceparent` header ka format kya hai?
@a `version-traceId-parentSpanId-flags`, jaise `00-<32 hex trace id>-<16 hex span id>-01`, jahan flags `01` = sampled. Saath mein optional `tracestate` (vendor data) aur `baggage` (custom key-values). Purana Zipkin format B3 hai.
:::

::: card
@q Trace ek service ke baad toot jaata hai. Common wajah?
@a Outgoing call uninstrumented client se gayi: `new RestTemplate()` ya `RestClient.create()` jisme observation nahi, toh `traceparent` header gaya hi nahi. Ya async hop (`@Async`, custom executor, Kafka bina observation) pe context propagate nahi hua. Fix: Boot ke builders inject karo, `ContextPropagatingTaskDecorator`, Kafka observation on.
:::

::: card
@q Head-based aur tail-based sampling mein farak, aur Spring ka default?
@a Head-based trace ke shuru mein decide karta hai (sasta, downstream `traceparent` flag follow karte hain), par rare errors miss ho sakte hain. Tail-based OTel Collector poora trace dekh ke decide karta hai (errors aur slow traces hamesha rakho), par complex hai. Spring ka `management.tracing.sampling.probability` head-based hai, default 0.1.
:::

::: quiz
@q Resilience4j circuit breaker: window COUNT_BASED size 10, `minimumNumberOfCalls` 10, threshold 50%. Pehli 4 calls mein 3 fail hoti hain. State kya hai?
@options
- OPEN, kyunki 75% failures
- CLOSED, kyunki minimum 10 calls abhi hui hi nahi
- HALF_OPEN
- FORCED_OPEN
@answer 2
@explain `minimumNumberOfCalls` se pehle failure rate calculate hi nahi hota, isliye chhote sample pe circuit nahi khulta. 10 calls ke baad rate dekha jaayega.
:::

::: quiz
@q Circuit OPEN hai. Ek nayi call aati hai aur `waitDurationInOpenState` abhi khatam nahi hua. Kya hoga?
@options
- Call downstream jaayegi aur result record hoga
- Call turant `CallNotPermittedException` ke saath reject, fallback chalega
- Call queue mein wait karegi
- Circuit CLOSED ho jaayega
@answer 2
@explain OPEN state ka poora point fail fast hai: downstream ko load nahi aur caller ke threads free. Wait khatam hone ke baad HALF_OPEN mein limited trial calls jaati hain.
:::

::: quiz
@q Method pe `@CircuitBreaker` upar aur `@Retry` neeche likha hai. Resilience4j Spring aspects ke default order mein kaun bahar hai?
@options
- CircuitBreaker, kyunki woh upar likha hai
- Retry; likhne ka order farak nahi karta, default order mein Retry sabse bahar hai
- Dono ek hi level pe chalte hain
- Jo pehle bean mein register hua
@answer 2
@explain Default order fixed hai: Retry ( CircuitBreaker ( RateLimiter ( TimeLimiter ( Bulkhead ( method ) ) ) ) ). Badalna ho toh aspect order properties set karo.
:::

::: quiz
@q Resilience4j Retry mein `maxAttempts: 3`. Downstream hamesha fail hota hai. Downstream ko kitni calls jaayengi?
@options
- 3
- 4
- 2
- 1
@answer 1
@explain Resilience4j ka `maxAttempts` pehli call ko bhi count karta hai: 1 original + 2 retries = 3. (Framework 7 ka `@Retryable` `maxRetries` alag hai: woh pehli call ke baad ke retries gin-ta hai.)
:::

::: quiz
@q Payment charge (`POST /charges`) pe read timeout hua. Retry pe sabse badi problem kya hai?
@options
- Retry bahut slow hai
- Pehli call shayad succeed ho chuki thi; bina idempotency key ke retry double charge kar sakta hai
- Circuit breaker khul jaayega
- Timeout pe retry allowed hi nahi hai
@answer 2
@explain Timeout ka matlab "jawab nahi mila", ye nahi ki "kaam nahi hua". Non-idempotent operation pe retry ke liye idempotency key chahiye jisse server duplicate pehchaan sake.
:::

::: quiz
@q Virtual threads on hain. Ek report method har call pe ek heavy DB query chalata hai aur traffic spike pe DB connections khatam ho jaate hain. Framework 7 mein sabse seedha fix?
@options
- `@Retryable`
- `@ConcurrencyLimit` se method ke concurrent executions limit karo
- Sampling probability kam karo
- Thread pool bada karo
@answer 2
@explain Virtual threads sasta hai par DB ki capacity nahi. `@ConcurrencyLimit` (semaphore-bulkhead jaisa) ek waqt mein chalne wale executions cap karta hai. Retry load aur badhayega.
:::

::: quiz
@q Spring Boot 3/4 app mein tracing ke liye kaunsa combination sahi hai?
@options
- Spring Cloud Sleuth + Zipkin
- Micrometer Tracing + OpenTelemetry bridge + OTLP exporter
- Sirf MDC mein manual UUID
- Hystrix dashboard
@answer 2
@explain Sleuth Boot 3 se supported nahi; uska core Micrometer Tracing hai. OTel bridge + OTLP exporter se spans Collector / Tempo / Jaeger tak jaate hain (Brave bridge + Zipkin bhi option hai).
:::

::: quiz
@q `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01` mein `00f067aa0ba902b7` kya hai?
@options
- Trace id
- Caller ka (parent) span id
- Sampling probability
- Tenant id
@answer 2
@explain Format `version-traceId-parentSpanId-flags` hai. 32 hex chars trace id, 16 hex chars parent span id, aur last `01` = sampled flag.
:::

::: quiz
@q Local dev mein tracing on hai, Zipkin chal raha hai, par zyadatar requests ke traces nahi dikh rahe. Sabse likely wajah?
@options
- W3C propagation galat hai
- Default sampling probability 0.1 hai, toh sirf ~10% traces export ho rahe hain
- MDC configured nahi hai
- Circuit breaker open hai
@answer 2
@explain `management.tracing.sampling.probability` ka default 0.1 hai. Dev mein 1.0 set karo. Production mein head sampling ya Collector ka tail sampling.
:::

::: quiz
@q Service A ka trace service B tak pahunchta hai par B se C ki call pe toot jaata hai. B mein C ke liye `RestClient.create("http://c")` likha hai. Fix?
@options
- C mein sampling 1.0 karo
- B mein Boot ka auto-configured `RestClient.Builder` inject karke client banao, taaki observation aur `traceparent` propagation lage
- C ka log level DEBUG karo
- B mein circuit breaker lagao
@answer 2
@explain `RestClient.create()` Boot ki observation config ke bina client banata hai, toh outgoing request instrumented nahi aur `traceparent` header nahi jaata. Auto-configured builder ObservationRegistry ke saath aata hai.
:::
