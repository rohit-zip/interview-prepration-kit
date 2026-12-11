# Resilience: timeouts, retries, circuit breaker

Monolith mein ek function call fail nahi hota; ya toh chalta hai ya exception. Microservices mein har "function call" ab network ke paar hai, aur network ke paar wali cheez **slow** ho sakti hai, **aadhi** chal sakti hai, ya chupchaap **gayab** ho sakti hai. Netflix, Amazon, Uber jaise systems ka ek seedha sa sach hai: **kuch na kuch hamesha toota hua hota hai.** Sawaal yeh nahi ki failure aayega ya nahi; sawaal yeh hai ki ek dependency ka failure **poore system ko** girata hai ya sirf ek chhota feature thoda kamzor hota hai. Is chapter mein woh tools hain jo failure ko failure ki jagah pe rokte hain: **timeouts, retries (backoff + jitter + budgets), circuit breakers, bulkheads, load shedding, graceful degradation aur hedged requests.** Spring/Resilience4j ka hands-on [spring-14](#/topic/spring-14) mein hai; yahan concepts aur unke peeche ka "kyun".

## Distributed systems kaise fail hote hain

Pehle failure ki shakal pehchano. Sab failures ek jaise nahi hote:

| Failure mode | Kaisa dikhta hai | Kitna khatarnaak |
|---|---|---|
| **Crash (fail-stop)** | Service down, connection refused turant | Kam: jaldi pata chalta hai, LB health check hata deta hai |
| **Slow (gray failure)** | Service zinda hai par p99 latency 50 ms se 8 s | **Sabse zyada**: health check pass, par callers ke threads atak jaate hain |
| **Partial** | 5% requests fail, ek shard ya ek AZ kharab | Medium: averages mein chhup jaata hai |
| **Network partition** | Kuch nodes ek doosre ko nahi dekh paate | Consistency vs availability ka sawaal ([hld-14](#/topic/hld-14)) |
| **Overload** | Zyada traffic, queues bhar rahi hain, sab slow | Khud ko feed karta hai: slow → retries → aur zyada load |
| **Resource exhaustion** | Thread pool, DB connection pool, file descriptors, memory khatam | Ek dependency ki dikkat poori service ko maar deti hai |

### Slow dependency poori service kaise girati hai: cascading failure

Ek real-type kahani. Product page service ke 200 request threads hain (Tomcat default max ke aas paas). Woh har request pe teen services ko call karta hai: catalog, pricing, recommendations. Recommendations service slow ho gayi: 50 ms se 10 second.

Little's law yaad karo: **in-flight requests = throughput × latency.** 1,000 RPS × 0.05 s = 50 threads busy, mazze mein. Ab recommendations 10 s le raha hai: 1,000 RPS × 10 s = 10,000 threads chahiye. 200 hain. Do second mein **saare 200 threads** recommendations ke wait mein phase hain. Ab catalog aur pricing jo bilkul theek hain, unke liye bhi koi thread nahi. Product page **poori tarah down**, sirf isliye ki ek "nice to have" widget slow tha. Upar ke services jo product page ko call karte hain, woh bhi isi tarah atakne lagte hain.

```mermaid
flowchart LR
    U[Users] --> G[API gateway]
    G --> P["Product page (200 threads, all stuck)"]
    P --> C["Catalog (healthy)"]
    P --> PR["Pricing (healthy)"]
    P --> R["Recommendations (10 s latency)"]
```

Is chapter ke har tool ka kaam is chain ko kahin na kahin todna hai:

- **Timeout**: 10 s wait hi mat karo, 300 ms pe chhod do.
- **Circuit breaker**: recommendations baar baar fail ho raha hai toh kuch der usse call hi mat karo.
- **Bulkhead**: recommendations ko max 20 threads do, baaki 180 catalog/pricing ke liye bache rahein.
- **Fallback / graceful degradation**: recommendations ke bina page dikhao ("popular products" ya khaali section).
- **Load shedding**: overload pe kuch requests jaldi reject karo, taaki baaki theek se serve hon.

::: interview
"Ek slow dependency poori service kaise gira deti hai?" Yeh sawaal bahut aata hai. Jawab Little's law se do: "In-flight = RPS × latency. Latency 50 ms se 10 s hui toh zaroori concurrency 200x badhi; thread pool aur connection pool khatam, aur healthy dependencies ke calls bhi atak gaye. Fix: aggressive timeouts, per-dependency bulkheads, circuit breaker, aur non-critical dependency ke liye fallback."
:::

## Timeouts: sabse basic, sabse zyada bhoola hua

Timeout ke bina network call ka matlab hai "main hamesha ke liye wait karne ko taiyaar hoon." Aur kai clients ka default yahi hai: Java ka purana `HttpURLConnection` default mein infinite (0) wait karta hai, aur kai HTTP / DB clients mein bhi default ya toh infinite hota hai ya bahut lamba. **Har network call pe explicit timeout**: yeh rule nambar ek hai.

### Kaunse timeouts?

| Timeout | Kya measure karta hai | Typical |
|---|---|---|
| **Connect timeout** | TCP (aur TLS) connection banne tak | Chhota: 100 ms – 1 s (same DC mein connect ms mein hota hai; zyada lage toh host down) |
| **Read / socket timeout** | Do bytes ke beech max chuppi | Downstream ki p99 latency se thoda upar |
| **Request / response timeout** | Poore response ka total time | Operation ke hisaab se |
| **Pool acquisition timeout** | Connection pool se connection milne ka wait (HikariCP `connectionTimeout`, default 30 s) | Chhota rakho (jaise 1–2 s); pool khaali hai matlab DB ya load ki problem |
| **Overall deadline** | User request ka poora budget, saare hops milake | Edge pe decide, neeche propagate |

Read timeout aur total timeout ka fark samjho: read timeout "do packets ke beech" ki chuppi naapta hai. Ek server jo har 25 second mein ek byte bhejta rahe, 30 s read timeout ko kabhi trigger nahi karega, par response kabhi poora nahi hoga. Isliye total/request timeout bhi chahiye.

### Timeout value kaise chunein

- **Average se nahi, tail se.** Downstream ka p99 80 ms hai aur p99.9 200 ms, toh timeout ~250–300 ms. Average (30 ms) pe set kiya toh normal slow requests bhi fail hongi.
- **Caller ke budget mein fit ho.** Agar tumhara caller tumhe 1 s deta hai aur tum andar 3 calls sequentially karte ho, toh har ek ko 2 s ka timeout dena bekaar hai.
- **Timeout + retries ka total** caller ke timeout se kam ho. 3 attempts × 1 s = 3 s, aur caller ka timeout 2 s hai? Tumhara teesra attempt kisi ke liye kaam nahi kar raha.

### Deadlines aur propagation

Ek user request gateway → order service → inventory → DB jaati hai. Har hop ka apna fixed timeout ho toh ajeeb cheezein hoti hain: gateway ne 2 s baad user ko error de diya, par neeche inventory abhi bhi kaam kar raha hai ek aise request ke liye jiska jawab koi nahi sunega. Yeh **wasted work** overload mein bahut nuksaan karta hai.

Better: **deadline** (absolute time) pass karo. Edge pe decide hua "is request ko 10:00:02.000 tak jawab chahiye". Har service remaining time nikalti hai, apna thoda margin rakhti hai, aur neeche wale ko chhoti deadline deti hai. Deadline nikal gayi toh call karo hi mat, seedha fail.

```mermaid
sequenceDiagram
    participant G as Gateway
    participant O as Order service
    participant I as Inventory
    G->>O: deadline = now + 2000 ms
    Note over O: own work 300 ms, 1700 ms left
    O->>I: deadline = now + 1650 ms (50 ms margin)
    Note over I: deadline passed? skip DB query and fail fast
    I-->>O: stock
    O-->>G: response within 2000 ms
```

**gRPC** mein yeh built-in hai: client deadline set karta hai, woh `grpc-timeout` header mein jaati hai aur server pe context ke saath propagate hoti hai; deadline nikalte hi call cancel. HTTP/REST mein yeh khud karna padta hai (header mein deadline ya remaining budget), aur service mesh (Envoy/Istio) bhi per-route timeouts deta hai.

Java 11+ ke `HttpClient` mein connect aur request timeout, aur ek simple deadline check:

```java
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;

final class InventoryClient {
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofMillis(200))          // TCP (+ TLS) connect must finish in 200 ms
            .build();

    // deadline = the absolute instant by which OUR caller needs an answer
    String fetchStock(String sku, Instant deadline) throws Exception {
        Duration remaining = Duration.between(Instant.now(), deadline).minusMillis(20); // margin for our own work
        if (remaining.isNegative() || remaining.isZero()) {
            throw new IllegalStateException("deadline already passed, not calling inventory");
        }
        Duration perCall = Duration.ofMillis(300);              // never wait longer than this per call
        Duration timeout = remaining.compareTo(perCall) < 0 ? remaining : perCall;
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://inventory/stock/" + sku))
                .timeout(timeout)                               // response must arrive within this
                .header("X-Request-Deadline", String.valueOf(deadline.toEpochMilli()))  // propagate downstream
                .GET()
                .build();
        return http.send(req, HttpResponse.BodyHandlers.ofString()).body();
    }
}
```

::: warn
**Timeout cancellation nahi hai.** Tumne 300 ms pe chhod diya, par downstream ne request receive karke shayad kaam **kar diya** (payment capture ho gaya, order ban gaya). Tumhare liye result "unknown" hai, "failed" nahi. Isliye non-idempotent operations ko retry karne se pehle **idempotency key** zaroori hai ([hld-17](#/topic/hld-17)), warna timeout + retry = double charge.
:::

## Retries: dost bhi, dushman bhi

Bahut saari failures **transient** hoti hain: ek pod restart ho raha tha, ek packet drop hua, DB failover mein 2 second laga. Ek retry aur sab theek. Par retries galat lagaye toh woh hi outage ka sabse bada kaaran ban jaate hain.

### Kab retry karo, kab nahi

| Retry karo ✓ | Retry mat karo ✗ |
|---|---|
| Connection refused / reset, DNS blip | 400 Bad Request, 422 validation (dobara bhi galat hi hoga) |
| 503 Service Unavailable, 502/504 from proxy | 401/403 auth errors |
| 429 Too Many Requests, **Retry-After ke baad** | 404 Not Found |
| Timeout, **agar operation idempotent hai** (ya idempotency key hai) | Non-idempotent POST bina idempotency key |
| DB deadlock / serialization failure (transaction dobara chalao) | Jab caller ki deadline already nikal chuki ho |
| Leader election / failover ke waqt "not leader" errors | Circuit breaker open hai (`CallNotPermitted`) |

### Exponential backoff

Turant retry karna ("retry in a tight loop") ek struggling service pe aur hathoda maarna hai. **Backoff**: har attempt ke baad wait badhao: 100 ms, 200 ms, 400 ms, 800 ms... ek **cap** tak (jaise 2–20 s). Aur **max attempts** (aksar total 3).

### Jitter: sabse important chhoti cheez

Socho DB 2 second ke liye down hua aur 10,000 clients ki requests fail hui. Sab exactly 100 ms, 200 ms, 400 ms pe retry karenge, toh DB pe **ek saath** 10,000 requests ki lehrein aayengi, har baar. Recover hote hi phir gir jaayega. Yeh **thundering herd** hai.

**Jitter** = wait time mein randomness, taaki retries time mein bikhar jaayein. AWS ke architecture blog/Builders' Library mein popular variants:

- **Full jitter**: `sleep = random(0, min(cap, base × 2^attempt))`. Simple aur bahut effective; aksar default recommendation.
- **Equal jitter**: `half = min(cap, base × 2^attempt) / 2; sleep = half + random(0, half)`. Kam se kam aadha wait guaranteed.
- **Decorrelated jitter**: `sleep = min(cap, random(base, previous_sleep × 3))`. Pichhle sleep pe based.

### Retry storms aur amplification

Retries **multiply** hote hain. Request path: gateway → A → B → C → DB. Har layer 3 attempts karti hai (1 + 2 retries). DB down hai. Ek user request DB pe kitni calls banayegi? C ke 3 × B ke 3 × A ke 3 × gateway ke 3 = **81 calls**. DB already struggle kar raha tha, ab 81x load. Yeh woh pattern hai jahan system recover hi nahi kar paata, chahe original trigger (2 second ka blip) kab ka khatam ho gaya ho. Research mein isse **metastable failure** kehte hain: trigger hat gaya par retries ka self-sustaining load system ko gira ke rakhta hai.

Rules:

- **Ek hi layer pe retry karo**, aam taur pe jo failure ke sabse paas hai (ya ek jagah clearly decide karo). Baaki layers fail fast karein.
- **Max attempts chhote** (total 2–3), aur deadline ke andar.
- **Retry budget**: per-client ya per-service limit ki retries normal traffic ka ek chhota fraction hi ho sakti hain (jaise 10%). Google SRE book bhi per-request retry cap aur per-client retry ratio (lagbhag 10%) recommend karti hai; Finagle aur Envoy jaise frameworks mein retry budgets built-in hain. Budget khatam = retry nahi, seedha fail. Normal din mein kuch farak nahi padta (failures kam hain); bure din mein yeh load amplification ko ~1.1x pe cap kar deta hai.
- Server **overloaded** signal de (503 + Retry-After, ya "don't retry" header) toh client sune.

### Demo: backoff with full jitter aur retry budget

Neeche fixed seed wale `Random` se full jitter delays, aur ek retry budget jo har request pe 0.1 token jama karta hai aur har retry pe 1 kharch. Dependency poori tarah down hai aur 1,000 requests aati hain:

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

// Exponential backoff with "full jitter": sleep = random(0, min(cap, base * 2^attempt)).
final class Backoff {
    private final long baseMillis, capMillis;
    private final Random random;

    Backoff(long baseMillis, long capMillis, Random random) {
        this.baseMillis = baseMillis;
        this.capMillis = capMillis;
        this.random = random;
    }

    long ceiling(int attempt) {                       // attempt = 0, 1, 2, ...
        long exp = baseMillis << Math.min(attempt, 30);  // avoid overflow
        return Math.min(capMillis, exp);
    }

    long fullJitter(int attempt) {
        return (long) (random.nextDouble() * ceiling(attempt));
    }
}

// Retry budget: every request deposits `ratio` tokens, every retry withdraws 1.
// So retries can never exceed ~ratio of normal traffic, even when everything fails.
final class RetryBudget {
    private final double ratio, maxTokens;
    private double tokens;

    RetryBudget(double ratio, double maxTokens) {
        this.ratio = ratio;
        this.maxTokens = maxTokens;
    }

    synchronized void onRequest() { tokens = Math.min(maxTokens, tokens + ratio); }

    synchronized boolean tryRetry() {
        if (tokens >= 1.0) { tokens -= 1.0; return true; }
        return false;
    }
}

class Main {
    public static void main(String[] args) {
        Backoff backoff = new Backoff(100, 2_000, new Random(42));   // fixed seed -> same output every run
        List<String> rows = new ArrayList<>();
        for (int attempt = 0; attempt < 6; attempt++) {
            rows.add("attempt " + attempt + ": ceiling " + backoff.ceiling(attempt)
                    + " ms, sleep " + backoff.fullJitter(attempt) + " ms");
        }
        rows.forEach(System.out::println);

        // Dependency is fully down. 1,000 incoming requests, each allowed up to 3 retries.
        int requests = 1_000, maxRetries = 3;
        int naiveCalls = requests * (1 + maxRetries);

        RetryBudget budget = new RetryBudget(0.1, 10);
        int budgetCalls = 0;
        for (int r = 0; r < requests; r++) {
            budget.onRequest();
            budgetCalls++;                                  // first attempt
            for (int i = 0; i < maxRetries && budget.tryRetry(); i++) budgetCalls++;
        }
        System.out.println("dependency down, 1000 requests:");
        System.out.println("  naive 3 retries -> " + naiveCalls + " calls (4.0x load)");
        System.out.println(String.format(Locale.ROOT, "  10%% retry budget -> %d calls (%.2fx load)", budgetCalls, budgetCalls / (double) requests));
    }
}
```

```output
attempt 0: ceiling 100 ms, sleep 72 ms
attempt 1: ceiling 200 ms, sleep 136 ms
attempt 2: ceiling 400 ms, sleep 123 ms
attempt 3: ceiling 800 ms, sleep 221 ms
attempt 4: ceiling 1600 ms, sleep 1064 ms
attempt 5: ceiling 2000 ms, sleep 1806 ms
dependency down, 1000 requests:
  naive 3 retries -> 4000 calls (4.0x load)
  10% retry budget -> 1099 calls (1.10x load)
```

Do baatein: (1) ceiling exponentially badhti hai aur cap (2,000 ms) pe ruk jaati hai, par asli sleep random hai, toh hazaron clients alag alag time pe retry karenge. (2) Dependency down hone pe naive "3 retries" ne load **4x** kar diya, jabki 10% retry budget ne sirf **~1.1x**. Bure din pe yahi fark recovery aur lambe outage ke beech ka hai.

::: tip
Retries aur idempotency hamesha saath bolo: "Retries sirf idempotent operations pe ya idempotency key ke saath; exponential backoff with full jitter, max 3 attempts, deadline ke andar, aur service-wide 10% retry budget. Retry sirf ek layer pe." Idempotency keys ka design [hld-17](#/topic/hld-17) mein.
:::

## Circuit breaker

Ghar ka electrical circuit breaker: short circuit hua toh trip ho jaata hai aur current rok deta hai, taaki wiring na jale. Software circuit breaker bhi yahi karta hai: **jab ek dependency lagatar fail ho rahi ho, toh kuch der usse call karna band kar do, aur turant fallback ya error do.**

Kyun? Do fayde:

1. **Caller ki raksha**: fail hone wali call pe 300 ms timeout ka wait bhi waste hai. Breaker open hai toh call microseconds mein fail (fail fast), threads free.
2. **Dependency ki raksha**: struggling service ko recover hone ka mauka; usse saans lene do, retries ka hathoda mat maaro.

### Teen states

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: failure rate >= threshold
    Open --> HalfOpen: wait duration elapsed
    HalfOpen --> Closed: trial calls succeed
    HalfOpen --> Open: a trial call fails
```

- **Closed** (normal): calls jaati hain. Breaker results ko ek sliding window mein record karta hai: last N calls (count-based) ya last N seconds (time-based). Failure rate threshold (jaise 50%) cross hua, aur window mein kam se kam minimum calls (jaise 20) hon, toh **Open**.
- **Open**: koi call dependency tak nahi jaati. Turant fallback ya `CallNotPermitted` error. Ek wait duration (jaise 30 s) ke baad **Half-open**.
- **Half-open**: thodi si trial calls (jaise 3–10) jaane do. Sab (ya threshold se zyada) success → **Closed** (dependency theek ho gayi). Fail → wapas **Open**, aur wait phir se.

Kuch details jo interview mein farak dikhati hain:

- **Kya failure maana jaaye**: timeouts, connection errors, 5xx: haan. 4xx (400, 404): **nahi**, woh client ki galti hai, dependency healthy hai. Galat config se ek bad request flood poore breaker ko open kar dega.
- **Slow calls bhi failure**: Resilience4j jaise libraries mein "slow call rate threshold" hota hai: calls jo X ms se zyada lein unhe bhi gino. Gray failure (slow but not failing) yahi pakadta hai.
- **Minimum calls**: 2 calls mein 1 fail = 50%, par isse open karna bewakoofi hai. Minimum volume chahiye.
- **Granularity**: breaker per dependency (per downstream service), kabhi per endpoint ya per host. Ek shard down hai toh poori service ka breaker kholna sab users ko saza dena hai.
- **Breaker open = fallback ka mauka**: cached value, default, degraded response (neeche).

### Demo: circuit breaker state machine with a manual clock

Neeche ek chhota, thread-safe, count-based circuit breaker hai. Clock ek `Supplier<Long>` hai, toh demo mein time haath se badhate hain, koi `sleep` nahi. Asli dependency call lock ke **bahar** chalti hai (lock sirf bookkeeping ke liye), warna ek slow call saare callers ko serialize kar degi.

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

enum State { CLOSED, OPEN, HALF_OPEN }

// Minimal count-based circuit breaker with an injectable millisecond clock.
// CLOSED: calls pass, outcomes go into a ring buffer of the last `windowSize` calls.
// OPEN: calls fail fast (fallback) until `openMillis` have passed.
// HALF_OPEN: only `trialCalls` probes are let through; all succeed -> CLOSED, any failure -> OPEN.
final class CircuitBreaker {
    private final int windowSize;
    private final int minCalls;
    private final double failureRateThreshold;
    private final long openMillis;
    private final int trialCalls;
    private final Supplier<Long> clock;
    private final List<String> transitions = new ArrayList<>();

    private State state = State.CLOSED;     // all fields below guarded by this
    private final boolean[] ring;
    private int ringPos, recorded, failures;
    private long openedAt;
    private int trialsStarted, trialsSucceeded;

    CircuitBreaker(int windowSize, int minCalls, double failureRateThreshold,
                   long openMillis, int trialCalls, Supplier<Long> clock) {
        this.windowSize = windowSize;
        this.minCalls = minCalls;
        this.failureRateThreshold = failureRateThreshold;
        this.openMillis = openMillis;
        this.trialCalls = trialCalls;
        this.clock = clock;
        this.ring = new boolean[windowSize];
    }

    <T> T call(Supplier<T> action, Supplier<T> fallback) {
        if (!permit()) return fallback.get();            // fail fast, dependency not touched
        try {
            T result = action.get();                    // the real call runs outside the lock
            onResult(true);
            return result;
        } catch (RuntimeException e) {
            onResult(false);
            return fallback.get();
        }
    }

    private synchronized boolean permit() {
        if (state == State.OPEN && clock.get() - openedAt >= openMillis) {
            moveTo(State.HALF_OPEN);
        }
        if (state == State.OPEN) return false;
        if (state == State.HALF_OPEN) {
            if (trialsStarted >= trialCalls) return false;
            trialsStarted++;
        }
        return true;
    }

    private synchronized void onResult(boolean success) {
        if (state == State.HALF_OPEN) {
            if (!success) { moveTo(State.OPEN); return; }
            if (++trialsSucceeded == trialCalls) moveTo(State.CLOSED);
            return;
        }
        if (state != State.CLOSED) return;              // late result after we already opened
        if (recorded == windowSize && !ring[ringPos]) failures--;  // evict oldest outcome
        ring[ringPos] = success;
        if (!success) failures++;
        ringPos = (ringPos + 1) % windowSize;
        recorded = Math.min(recorded + 1, windowSize);
        if (recorded >= minCalls && (double) failures / recorded >= failureRateThreshold) {
            moveTo(State.OPEN);
        }
    }

    private void moveTo(State next) {
        transitions.add(state + " -> " + next + " at t=" + clock.get() + "ms");
        state = next;
        if (next == State.OPEN) openedAt = clock.get();
        if (next == State.HALF_OPEN) { trialsStarted = 0; trialsSucceeded = 0; }
        if (next == State.CLOSED) { recorded = 0; failures = 0; ringPos = 0; }
    }

    synchronized State state() { return state; }
    synchronized List<String> transitions() { return List.copyOf(transitions); }
}

class Main {
    static long now = 0;          // manual clock in ms
    static boolean healthy = true;
    static int dependencyCalls = 0;

    static String inventory() {
        dependencyCalls++;
        if (!healthy) throw new IllegalStateException("timeout");
        return "fresh";
    }

    public static void main(String[] args) {
        CircuitBreaker cb = new CircuitBreaker(10, 10, 0.5, 30_000, 3, () -> now);
        Supplier<String> fallback = () -> "cached";

        for (int i = 0; i < 5; i++) { cb.call(Main::inventory, fallback); now += 100; }
        healthy = false;                                   // dependency starts timing out
        for (int i = 0; i < 5; i++) { cb.call(Main::inventory, fallback); now += 100; }
        System.out.println("after 5 ok + 5 failures: " + cb.state() + ", dependency calls = " + dependencyCalls);

        int before = dependencyCalls;
        List<String> answers = new ArrayList<>();
        for (int i = 0; i < 100; i++) answers.add(cb.call(Main::inventory, fallback));
        System.out.println("100 calls while OPEN: dependency calls = " + (dependencyCalls - before)
                + ", answers were '" + answers.get(0) + "'");

        now += 30_000;                                     // wait duration over, still unhealthy
        System.out.println("probe while still broken: " + cb.call(Main::inventory, fallback) + ", state " + cb.state());

        now += 30_000;
        healthy = true;                                    // dependency recovered
        for (int i = 0; i < 3; i++) System.out.println("probe " + (i + 1) + ": " + cb.call(Main::inventory, fallback));
        System.out.println("state now: " + cb.state());

        System.out.println("transitions:");
        cb.transitions().forEach(t -> System.out.println("  " + t));
    }
}
```

```output
after 5 ok + 5 failures: OPEN, dependency calls = 10
100 calls while OPEN: dependency calls = 0, answers were 'cached'
probe while still broken: cached, state OPEN
probe 1: fresh
probe 2: fresh
probe 3: fresh
state now: CLOSED
transitions:
  CLOSED -> OPEN at t=900ms
  OPEN -> HALF_OPEN at t=31000ms
  HALF_OPEN -> OPEN at t=31000ms
  OPEN -> HALF_OPEN at t=61000ms
  HALF_OPEN -> CLOSED at t=61000ms
```

Kahani output mein:

- 5 success + 5 failures = 50% failure rate, window 10 bhari → breaker **open** (t=900 ms). Dependency ko total 10 calls gayi.
- Open hone ke baad 100 calls aayi aur dependency tak **ek bhi nahi** gayi; sabko turant fallback ("cached"). Yahi fail-fast aur dependency ko saans lene dena hai.
- 30 s baad half-open; pehla trial call bhi fail → wapas open. Dependency abhi bhi bimaar thi, toh sirf ek probe gaya, 100 nahi.
- Agle 30 s baad dependency theek; 3 trial calls success → **closed**.

Production mein yeh khud mat likho: **Resilience4j** CircuitBreaker (count- ya time-based sliding window, failure rate aur slow call rate thresholds, half-open permitted calls, metrics aur events) use karo. Netflix ka **Hystrix**, jisne yeh pattern Java duniya mein popular kiya, kaafi saalon se maintenance mode mein hai; naye projects Resilience4j ya service mesh use karte hain.

## Bulkheads: ek leak poora jahaaz na duboye

Jahaaz ke andar ki deewarein (bulkheads) compartments banaati hain: ek compartment mein paani bhara toh baaki sukhe rehte hain. Software mein: **har dependency ko resources ka alag, limited hissa do**, taaki ek dependency ki dikkat baaki sab ke resources na kha jaaye.

```mermaid
flowchart LR
    P[Product page service] --> B1["Bulkhead: catalog (max 80 concurrent)"]
    P --> B2["Bulkhead: pricing (max 80 concurrent)"]
    P --> B3["Bulkhead: recommendations (max 20 concurrent)"]
    B1 --> C[Catalog]
    B2 --> PR[Pricing]
    B3 --> R[Recommendations]
```

Upar wali cascading kahani mein recommendations ko max 20 concurrent calls milti; 21st call turant fallback pe jaati, aur catalog/pricing ke liye threads bache rehte. Page recommendations ke bina, par **chalta**.

Implement kaise:

- **Semaphore bulkhead**: per dependency ek `Semaphore(20)`. Permit nahi mila (ya chhote wait ke baad nahi mila) toh reject/fallback. Halka, same thread pe chalta hai.
- **Thread pool bulkhead**: har dependency ka alag thread pool aur bounded queue. Isolation zyada strong (caller thread bhi free), par thread pools ka kharcha.
- **Connection pools**: per downstream alag HTTP connection pool limits; DB ke liye HikariCP pool size bhi ek bulkhead hai.
- **Infra level**: alag deployments / clusters critical aur non-critical traffic ke liye (jaise checkout ka alag cluster), per-tenant isolation, cell-based architecture.

::: note
**Virtual threads** ([mt-13](#/topic/mt-13)) ke saath thread pool ki natural limit gayab ho jaati hai: lakhon virtual threads ban sakte hain, toh slow dependency pe lakhon calls ek saath atak sakti hain aur downstream ko kuchal sakti hain. Isliye virtual threads ke saath **semaphore-based concurrency limits** aur bhi zaroori hain. Spring Framework 7 mein isi ke liye built-in `@ConcurrencyLimit` aaya hai ([spring-18](#/topic/spring-18)).
:::

## Load shedding: overload mein jaan bachao

Rate limiting ([hld-20](#/topic/hld-20)) per-client fairness hai. **Load shedding** server ki apni raksha hai: "main abhi itna hi sambhal sakta hoon, baaki ko jaldi aur sasta 'no' bolunga." Overload mein sab requests ko slow serve karne se behtar hai kuch ko turant reject karna aur baaki ko achhe se serve karna. Warna latency badhti hai, clients timeout karte hain, retry karte hain, aur load aur badhta hai (goodput zero ki taraf).

Techniques:

- **Concurrency / queue limits**: in-flight requests ya queue length ek limit se upar → naye ko turant 503 + Retry-After. Queue jitni lambi, utna zyada kaam un requests pe jinke clients already timeout kar chuke.
- **Deadline-aware dropping**: queue mein padi request jiski deadline nikal chuki, usse process hi mat karo.
- **Priority-based shedding**: critical traffic (checkout, payments, login) pehle, best-effort (recommendations, analytics beacons, prefetch) pehle giraao. Requests pe priority header ya route-based classes.
- **LIFO / CoDel style queues**: overload mein naye requests ko pehle serve karna (unke clients abhi bhi wait kar rahe hain), purane jo shayad timeout ho chuke unhe drop. Facebook ne apne systems mein adaptive LIFO aur CoDel-style queue management ke baare mein likha hai.
- **Adaptive concurrency limits**: fixed number ki jagah limit ko latency dekh ke auto-tune karo (TCP congestion control jaisa idea). Netflix ki `concurrency-limits` library yahi karti hai; Envoy mein bhi adaptive concurrency filter hai.

## Graceful degradation aur fallbacks

Har feature barabar zaroori nahi. Design karte waqt hi socho: **is dependency ke bina hum kya dikha sakte hain?**

- **Netflix**: personalized rows ki service down → generic "popular" rows dikhao. User ko shayad pata bhi na chale.
- **E-commerce product page**: reviews service down → reviews section chhupa do; recommendations down → khaali; **price aur add-to-cart** kabhi compromise nahi.
- **Search**: Elasticsearch slow → simplified search ya cached popular results.
- **Read-only mode**: DB primary down / migration → reads chalne do, writes ke liye "thodi der mein try karein".
- **Stale data**: cache se purana data, "last updated 5 min ago" label ke saath ([hld-13](#/topic/hld-13) stale-while-revalidate).
- **Defer**: email/notification service down → request accept karke queue mein daalo, baad mein bhejo ([hld-18](#/topic/hld-18)).
- **Kill switches / feature flags**: incident mein bhaari feature (jaise live recommendations) ek flag se band, deploy ke bina.

Fallback ke traps:

- **Fallback jo khud ek struggling system ko call kare**: primary DB down hua, fallback ne secondary DB pe saara load daal diya, woh bhi gira. Fallback sasta aur local hona chahiye (cache, static default).
- **Fallback jo kabhi test nahi hua**: incident ke din pata chala fallback code mein bug hai. Fallbacks ko regularly exercise karo (chaos testing, game days).
- **Galat fallback se behtar fail fast**: payment authorization ka "fallback = approve" kabhi nahi. Money, inventory, auth jaisi cheezon mein clear error dena hi sahi degradation hai.

## Hedged requests: tail latency ka ilaaj

Ek alag tarah ki problem: dependency fail nahi ho rahi, par kabhi kabhi **slow** hai (GC pause, noisy neighbour, ek kharab disk). p50 10 ms, p99 500 ms. Aur fan-out wali requests (ek page 50 backend calls) mein ek bhi slow call poore page ko slow karti hai: 50 calls mein se kam se kam ek ke p99 hit hone ki probability lagbhag 1 − 0.99^50 ≈ 40%.

**Hedged request** (Jeff Dean aur Luiz Barroso ke paper "The Tail at Scale" se mashhoor): request ek replica ko bhejo; agar woh ek chhote delay (jaise us call ki p95 latency) ke andar nahi aaya, toh **doosri copy** doosre replica ko bhej do. Jo pehle aaye, woh jeeta; doosre ko cancel. Kyunki sirf ~5% requests hedge hoti hain, extra load bhi lagbhag ~5% hota hai, aur tail latency kaafi gir jaati hai.

```java
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

final class Hedging {
    // Send the primary call; if it is not done after hedgeDelayMs, send ONE backup to another replica.
    // The first successful-or-failed answer wins. Use only for idempotent reads.
    static <T> CompletableFuture<T> hedged(Supplier<T> primary, Supplier<T> backup,
                                           long hedgeDelayMs, Executor pool) {
        CompletableFuture<T> first = CompletableFuture.supplyAsync(primary, pool);
        CompletableFuture<T> second = new CompletableFuture<>();
        Executor later = CompletableFuture.delayedExecutor(hedgeDelayMs, TimeUnit.MILLISECONDS, pool);
        later.execute(() -> {
            if (first.isDone()) return;                         // primary was fast enough: no hedge
            CompletableFuture.supplyAsync(backup, pool).whenComplete((v, e) -> {
                if (e == null) second.complete(v); else second.completeExceptionally(e);
            });
        });
        return first.applyToEither(second, v -> v);
    }
}
```

Rules: sirf **idempotent reads** pe; hedge delay fixed nahi, observed p95 ke aas paas; hedges ka bhi budget rakho (overload mein hedging band, warna yeh bhi retry storm jaisa load badhayega); haarne wali request ko cancel karo jahan possible ho. (`CompletableFuture` ki detail [mt-08](#/topic/mt-08) mein.)

## Sab ko saath jodna

Ek outbound call ke around layers, andar se bahar:

```mermaid
flowchart LR
    A["Caller"] --> RT["Retry (backoff + jitter, budget)"]
    RT --> CB["Circuit breaker"]
    CB --> BH["Bulkhead (concurrency limit)"]
    BH --> TO["Timeout"]
    TO --> D["Dependency"]
    CB -.->|"open"| FB["Fallback"]
```

- **Timeout** sabse andar: har attempt bounded.
- **Bulkhead**: ek dependency ke liye max concurrency.
- **Circuit breaker**: failures dekh ke fail fast.
- **Retry** sabse bahar: har attempt breaker aur bulkhead se guzarta hai. Retry ko configure karo ki breaker ke "open" error (`CallNotPermittedException`) pe retry na kare.
- Resilience4j ke Spring Boot annotations ka default order bhi aisa hi hai: Retry bahar, phir CircuitBreaker, RateLimiter, TimeLimiter, Bulkhead andar ([spring-14](#/topic/spring-14) mein exact config).

```yaml
resilience4j:
  circuitbreaker:
    instances:
      recommendations:
        sliding-window-type: COUNT_BASED
        sliding-window-size: 50
        minimum-number-of-calls: 20
        failure-rate-threshold: 50          # percent
        slow-call-duration-threshold: 500ms
        slow-call-rate-threshold: 80        # percent of calls slower than 500 ms
        wait-duration-in-open-state: 30s
        permitted-number-of-calls-in-half-open-state: 5
  retry:
    instances:
      recommendations:
        max-attempts: 3
        wait-duration: 100ms
        enable-exponential-backoff: true
        exponential-backoff-multiplier: 2
        enable-randomized-wait: true        # jitter
        ignore-exceptions:
          - io.github.resilience4j.circuitbreaker.CallNotPermittedException
  bulkhead:
    instances:
      recommendations:
        max-concurrent-calls: 20
        max-wait-duration: 0
  timelimiter:
    instances:
      recommendations:
        timeout-duration: 300ms
```

(Property names Resilience4j versions ke saath thode badal sakte hain; yeh shape samjhane ke liye hai.)

Doosre options:

- **Service mesh** (Istio / Envoy, Linkerd): timeouts, retries (with budgets), circuit breaking aur **outlier detection** (kharab pods ko LB pool se temporarily nikaalna) infra level pe, har language ke liye same. Dhyan: app aur mesh dono retry karein toh amplification double.
- **Spring Framework 7 / Spring Boot 4** mein core resilience features aaye hain: `@Retryable` aur `@ConcurrencyLimit` bina extra library ke ([spring-18](#/topic/spring-18)).
- **Chaos engineering**: Netflix Chaos Monkey jaisa idea: production-jaise environment mein jaan boojh ke instances maaro, latency inject karo, dependency band karo, aur dekho ki timeouts, breakers aur fallbacks sach mein kaam karte hain ya nahi. Game days pe on-call team bhi practice karti hai.

## Interview angle

Har design mein jab ek service doosri ko call kare (khaaskar third-party: payment gateway, SMS, maps), yeh checklist bolo:

1. **Timeouts**: har call pe connect + request timeout, p99 ke hisaab se; deadline propagation.
2. **Retries**: sirf transient errors aur idempotent ops (ya idempotency key); exponential backoff + full jitter; max 3; sirf ek layer pe; retry budget.
3. **Circuit breaker** per dependency, failure + slow call rate, half-open probes.
4. **Bulkhead**: non-critical dependency ko limited concurrency.
5. **Fallback / degradation**: kya dikhayenge jab yeh dependency down ho; money/auth mein fail fast.
6. **Load shedding**: overload pe priority-based 503 + Retry-After.
7. **Observability**: breaker state, retry counts, timeouts, p99 per dependency pe dashboards aur alerts ([hld-22](#/topic/hld-22)).

Common follow-ups:

- **"Payment gateway timeout de raha hai, retry karoge?"** → Sirf idempotency key ke saath; pehle status check API se poochho ki payment hua ya nahi; double charge ka risk batao.
- **"Retry storm kya hai, kaise rokoge?"** → Har layer ke retries multiply (3^4 = 81x); ek layer pe retry, jitter, retry budget, breakers, server-side load shedding.
- **"Circuit breaker aur retry ka order?"** → Retry bahar, breaker andar; breaker open ho toh retry mat karo.
- **"Downstream slow hai, fail nahi ho raha?"** → Timeouts + slow-call-rate breaker + bulkhead; tail latency ke liye hedged reads.
- **"Timeout kitna rakhoge?"** → Downstream ki p99/p99.9 + margin, caller ke budget ke andar; average pe kabhi nahi.

::: interview
Strong closing: "Har outbound call pe p99-based timeout aur propagated deadline; retries sirf idempotent calls pe, full jitter backoff, max 3, ek layer pe, 10% retry budget ke saath. Per-dependency circuit breaker (failure aur slow-call rate) aur bulkhead, taaki recommendations ka slow hona checkout ke threads na khaaye. Non-critical features ke liye cached/default fallback, payments pe fail fast. Overload pe priority-based load shedding. Aur yeh sab chaos tests se verify karenge." Yeh paragraph batata hai ki tum production mein system chala chuke ho.
:::

## Quick recap

- Distributed failures: crash, **slow (gray, sabse khatarnaak)**, partial, partition, overload, resource exhaustion. Little's law: in-flight = RPS × latency, slow dependency threads khaa jaati hai → cascading failure.
- **Timeouts**: har call pe explicit. Connect (chhota), read/socket, total request, pool acquisition. p99/p99.9 se chuno, average se nahi. **Deadline propagation** (gRPC built-in). Timeout ≠ cancellation, isliye idempotency.
- **Retries**: sirf transient errors + idempotent ops (ya idempotency key). Exponential backoff + **jitter** (full jitter default). Max ~3, deadline ke andar.
- **Retry storms**: layers multiply (3^4 = 81x), metastable failures. Ek layer pe retry, **retry budget** (~10%), server ka 503/Retry-After suno.
- **Circuit breaker**: Closed → (failure rate ≥ threshold, min calls) → Open (fail fast + fallback) → wait → Half-open (trial calls) → Closed ya Open. 4xx failure nahi; slow calls failure. Per dependency.
- **Bulkhead**: per dependency alag concurrency (semaphore / thread pool / connection pool); virtual threads ke saath semaphores zaroori.
- **Load shedding**: overload mein jaldi reject (503), priority-based, deadline-aware, adaptive concurrency limits.
- **Graceful degradation**: fallback (cache, default, hide section, defer via queue, read-only mode), kill switches. Fallback sasta, tested; money/auth mein fail fast.
- **Hedged requests**: p95 ke baad doosri copy, idempotent reads only, ~5% extra load, tail latency kam.
- Order: Retry(CircuitBreaker(Bulkhead(Timeout(call)))). Resilience4j, service mesh (outlier detection), Spring Framework 7 `@Retryable` / `@ConcurrencyLimit`, chaos engineering.

::: card
@q Distributed system mein slow dependency crash se zyada khatarnaak kyun hai?
@a Crash turant dikhta hai: connection refused, health check fail, LB hata deta hai. Slow (gray) failure mein service zinda dikhti hai par callers ke threads aur connections wait mein atak jaate hain. Little's law: in-flight = RPS × latency; latency 50 ms se 10 s hui toh 200x concurrency chahiye, pool khatam, aur healthy dependencies ke calls bhi atakte hain: cascading failure.
:::

::: card
@q Connect timeout, read timeout aur request timeout mein kya fark hai?
@a Connect timeout: TCP (+TLS) connection banne tak, chhota rakho (100 ms – 1 s). Read/socket timeout: do bytes ke beech max chuppi. Request/total timeout: poora response aane ka max time. Read timeout akela kaafi nahi, kyunki dheere dheere bytes bhejne wala server use kabhi trigger nahi karega. Saath mein pool acquisition timeout (HikariCP connectionTimeout) bhi chhota rakho.
:::

::: card
@q Timeout value kaise decide karoge?
@a Downstream ki tail latency (p99 / p99.9) + thoda margin se, average se kabhi nahi. Caller ke budget mein fit hona chahiye: timeout × attempts caller ke timeout se kam. Sequential calls ho toh har call ko poora budget mat do. Aur deadline propagate karo taaki neeche wale ko remaining time pata ho.
:::

::: card
@q Deadline propagation kya hai aur kyun zaroori hai?
@a Edge pe request ka absolute deadline decide hota hai aur har hop ko remaining time (margin ke saath) pass hota hai. Deadline nikal gayi toh service call hi nahi karti, fail fast. Isse wasted work rukta hai: gateway ne user ko error de diya ho toh neeche ki services us request pe kaam karke resources nahi jalaati. gRPC mein deadlines built-in propagate hoti hain; HTTP mein header se khud karna padta hai.
:::

::: card
@q Timeout hone ka matlab request fail hui? Retry safe hai?
@a Nahi. Timeout sirf itna batata hai ki tumne wait karna band kiya; downstream ne shayad kaam kar diya (payment capture, order create). Result unknown hai. Isliye non-idempotent operation ko retry sirf idempotency key ke saath karo, ya pehle status check karo. Warna timeout + retry = double charge.
:::

::: card
@q Kaunse errors retry karne chahiye aur kaunse nahi?
@a Retry: connection refused/reset, 502/503/504, 429 (Retry-After ke baad), timeouts agar operation idempotent hai, DB deadlock/serialization failures, failover ke "not leader" errors. Retry nahi: 400/422 validation, 401/403, 404, non-idempotent POST bina idempotency key, circuit breaker open, aur jab caller ki deadline nikal chuki ho.
:::

::: card
@q Exponential backoff ke saath jitter kyun zaroori hai?
@a Bina jitter ke saare clients jo ek saath fail hue the, exactly same intervals (100, 200, 400 ms) pe retry karte hain, toh recovering service pe synchronized lehrein aati hain (thundering herd) aur woh phir gir jaati hai. Jitter retries ko time mein bikhera deta hai. Full jitter: sleep = random(0, min(cap, base × 2^attempt)), simple aur effective.
:::

::: card
@q Retry storm / retry amplification kya hai?
@a Har layer apne retries karti hai aur woh multiply hote hain: 4 layers, har ek 3 attempts = 3^4 = 81 calls ek user request ke liye, ek already struggling dependency pe. Trigger khatam hone ke baad bhi retries ka load system ko gira ke rakh sakta hai (metastable failure). Fix: retry sirf ek layer pe, chhote max attempts, jitter, retry budget, circuit breakers aur server-side load shedding.
:::

::: card
@q Retry budget kya hai?
@a Ek limit ki retries normal traffic ka ek chhota fraction hi ho sakti hain, jaise 10%. Implementation: har request kuch token (0.1) jama karti hai, har retry 1 token kharch karti hai; token nahi toh retry nahi, fail fast. Normal din pe asar nahi, par dependency poori down ho toh load amplification ~1.1x pe cap ho jaata hai, 3–4x nahi. Finagle, Envoy jaise frameworks mein built-in.
:::

::: card
@q Circuit breaker ke teen states samjhao.
@a Closed: calls jaati hain, results sliding window (count ya time based) mein record; failure rate threshold cross (aur minimum calls poore) toh Open. Open: calls dependency tak nahi jaati, turant fallback/error (fail fast); wait duration ke baad Half-open. Half-open: kuch trial calls jaane do; success toh Closed, fail toh wapas Open. Isse caller ke threads bachte hain aur dependency ko recover hone ka time milta hai.
:::

::: card
@q Circuit breaker mein kya "failure" maana jaaye?
@a Timeouts, connection errors aur 5xx: haan, yeh dependency ki health batate hain. 4xx (400, 404, validation): nahi, woh client ki galti hai; inko gina toh ek kharab client breaker khol dega. Slow calls ko bhi gino (slow call rate threshold), taaki gray failure pakda jaaye. Aur minimum number of calls rakho taaki 2 mein se 1 failure pe breaker na khule.
:::

::: card
@q Bulkhead pattern kya hai?
@a Jahaaz ke compartments jaisa: har dependency ko resources ka alag, limited hissa (semaphore ya alag thread pool, alag connection pool) do, taaki ek slow dependency saare threads na kha jaaye. Jaise recommendations ko max 20 concurrent calls; 21st turant fallback, aur catalog/pricing ke liye threads bache rehte hain. Virtual threads ke saath semaphore-based limits aur bhi zaroori, kyunki thread pool ki natural limit nahi rehti.
:::

::: card
@q Load shedding aur rate limiting mein kya fark hai? Load shedding kaise karte hain?
@a Rate limiting per-client fairness hai; load shedding server ki apni raksha hai jab woh overloaded ho, client chahe koi bhi ho. Techniques: in-flight/queue limit cross pe turant 503 + Retry-After, deadline nikal chuki requests drop, priority-based (checkout pehle, analytics pehle giraao), LIFO/CoDel queues, adaptive concurrency limits (latency dekh ke auto-tune). Goal: kuch ko jaldi "no" bolo taaki baaki achhe se serve hon.
:::

::: card
@q Graceful degradation ke examples aur fallback ke traps?
@a Examples: personalization down to popular items, reviews down to section chhupa do, stale cache data label ke saath, notifications queue mein defer, read-only mode, kill switch se bhaari feature band. Traps: fallback jo khud kisi struggling system ko call kare (load shift), fallback jo kabhi test nahi hua, aur money/auth mein galat fallback (payment "approve" by default); wahan fail fast hi sahi hai.
:::

::: card
@q Hedged requests kya hain aur kab use karte hain?
@a Tail latency kam karne ke liye: request ek replica ko bhejo, agar p95 jitne delay mein jawab nahi aaya toh doosri copy doosre replica ko bhejo, jo pehle aaye use lo, doosre ko cancel. Sirf ~5% requests hedge hoti hain toh extra load ~5%. Sirf idempotent reads pe, hedges ka budget rakho, aur overload mein band karo. "The Tail at Scale" paper se popular.
:::

::: card
@q Retry, circuit breaker, bulkhead aur timeout ko kis order mein wrap karte hain?
@a Andar se bahar: Timeout (har attempt bounded) → Bulkhead (concurrency limit) → Circuit breaker (fail fast) → Retry (sabse bahar, har attempt breaker se guzarta hai). Retry ko configure karo ki breaker open error (CallNotPermitted) pe retry na kare. Resilience4j ka default aspect order bhi Retry bahar aur Bulkhead andar wala hai.
:::

::: card
@q Fan-out request mein tail latency kyun zyada matter karti hai?
@a Ek page 50 backend calls karta hai aur har call ka p99 slow hai, toh kam se kam ek call ke slow hone ki probability ≈ 1 − 0.99^50 ≈ 40%. Matlab rare slowness har doosre page ko slow kar deti hai. Fixes: hedged requests, timeouts with partial results (jo mila woh dikhao), aur slow replicas ko outlier detection se hatana.
:::

::: card
@q Resilience patterns ke liye Java/infra mein kya tools hain?
@a Resilience4j (CircuitBreaker, Retry, Bulkhead, RateLimiter, TimeLimiter, Spring Boot integration); Hystrix ab maintenance mode mein hai. Spring Framework 7 / Boot 4 mein built-in @Retryable aur @ConcurrencyLimit. Service mesh (Istio/Envoy, Linkerd) timeouts, retries with budgets, circuit breaking aur outlier detection infra level pe deta hai; dhyan rahe ki app aur mesh dono retry karein toh amplification double. Verify ke liye chaos engineering.
:::

::: quiz
@q Service 1,000 RPS leti hai aur ek dependency ki latency 50 ms se 5 s ho gayi. Little's law ke hisaab se us dependency ke liye in-flight calls kitni ho jaayengi?
@options
- 50
- 500
- 5,000
- 1,000
@answer 3
@explain In-flight = throughput × latency = 1,000 × 5 s = 5,000. Pehle 1,000 × 0.05 = 50 thi. Isi wajah se thread pools khatam hote hain aur cascading failure hota hai.
:::

::: quiz
@q Timeout value chunne ka sabse sahi base kya hai?
@options
- Downstream ki average latency
- Downstream ki p99/p99.9 latency + margin, caller ke budget ke andar
- Hamesha 30 seconds
- Koi timeout nahi, taaki request kabhi fail na ho
@answer 2
@explain Average pe set kiya toh normal slow requests fail hongi; bahut lamba ya infinite timeout threads atka deta hai. Tail latency + margin aur caller ka budget dono dekho.
:::

::: quiz
@q Payment capture API ne timeout diya. Sabse sahi next step?
@options
- Turant same request bina kisi key ke retry karo
- Same idempotency key ke saath retry karo ya pehle payment status check karo
- Maan lo payment fail hua aur user ko error do
- Circuit breaker hamesha ke liye open kar do
@answer 2
@explain Timeout ka matlab result unknown hai; payment shayad ho chuka. Idempotency key ke saath retry ya status check se double charge nahi hoga.
:::

::: quiz
@q Gateway → A → B → C, har layer 3 attempts (1 + 2 retries) karti hai. C ki dependency down hai. Ek user request uss dependency pe max kitni calls bana sakti hai?
@options
- 3
- 9
- 27
- 81
@answer 4
@explain Gateway ke 3 × A ke 3 × B ke 3 × C ke 3 = 81. Isliye retries sirf ek layer pe aur retry budgets ke saath.
:::

::: quiz
@q Exponential backoff mein jitter ka main purpose kya hai?
@options
- Total retry time kam karna
- Retries ko time mein bikhera ke synchronized thundering herd rokna
- Retries ki sankhya badhana
- Non-idempotent operations ko safe banana
@answer 2
@explain Bina jitter ke ek saath fail hue clients ek saath retry karte hain aur recovering service ko phir gira dete hain. Randomness unhe spread kar deti hai.
:::

::: quiz
@q Circuit breaker OPEN state mein kya karta hai?
@options
- Har call ko teen baar retry karta hai
- Calls ko dependency tak jaane hi nahi deta, turant fallback ya error deta hai
- Calls ko queue mein rakhta hai jab tak dependency theek na ho
- Sirf 4xx errors ko block karta hai
@answer 2
@explain Open state fail fast hai: caller ke threads bachte hain aur dependency ko recover hone ka time milta hai. Wait duration ke baad half-open mein trial calls jaati hain.
:::

::: quiz
@q Half-open state mein trial call fail ho gayi. Breaker kya karega?
@options
- Closed ho jaayega
- Wapas Open, aur wait duration phir se shuru
- Half-open mein hi rahega aur saari calls jaane dega
- Dependency ko restart karega
@answer 2
@explain Trial failure batata hai ki dependency abhi bhi bimaar hai, toh breaker wapas open hota hai aur kuch der baad dobara probe karta hai.
:::

::: quiz
@q Product page pe recommendations service slow hai aur checkout/pricing calls bhi atak rahi hain kyunki saare threads recommendations pe wait kar rahe hain. Kaunsa pattern seedha is resource exhaustion ko rokta hai?
@options
- Hedged requests
- Bulkhead (recommendations ke liye alag limited concurrency)
- Log compaction
- Sticky sessions
@answer 2
@explain Bulkhead har dependency ko limited resources deta hai, toh recommendations max apne hisse ke threads hi le sakta hai. Saath mein timeout aur circuit breaker bhi lagao.
:::

::: quiz
@q Hedged requests kis tarah ke operations ke liye safe hain?
@options
- Payment capture
- Idempotent reads, jaise product details fetch
- Email bhejna
- Order create karna
@answer 2
@explain Hedging mein same request do baar ja sakti hai. Reads pe koi side effect nahi, par payments, emails, order creation duplicate ho jaayenge.
:::

::: quiz
@q Retry aur circuit breaker saath use karte waqt sahi setup kya hai?
@options
- Circuit breaker bahar, retry andar, aur breaker open hone pe bhi retry karte raho
- Retry bahar, breaker andar; breaker open (CallNotPermitted) pe retry nahi
- Dono ko kabhi saath mat use karo
- Retry ke andar ek aur retry lagao
@answer 2
@explain Har retry attempt breaker se guzarna chahiye taaki failures record hon, aur breaker open ho toh retry karna bekaar load hai. Resilience4j ka default order bhi Retry bahar rakhta hai.
:::
