# Machine coding: Rate Limiter

Rate limiter do roop mein interview mein aata hai. HLD round mein sawaal hota hai "poore cluster ke liye rate limiter design karo" (Redis, gateway, multiple data centers): wo [hld-d02](#/topic/hld-d02) hai, aur algorithms ki theory [hld-20](#/topic/hld-20) mein. Machine-coding round mein sawaal chhota par zyada nukeela hota hai: **ek in-process library likho** jo har user aur har API ke liye limit lagaye, chaar algorithms pluggable hon, clock inject ho, aur sabse important, 20 threads ek saath maarein toh bhi **exactly utni hi requests pass hon jitni limit hai**, ek bhi zyada nahi.

Ye problem chhota dikhta hai par isme teen classic traps hain: algorithm ke andar check-then-act, per-key limiter banane mein race (ek key ke do limiters = double limit), aur time ko `System.currentTimeMillis()` se seedha padhna (jisse test aur demo flaky). Hum [lld-04](#/topic/lld-04) ka process follow karenge.

## Problem statement

> Hamari API service ke liye ek rate limiting library banao. Har request pe service poochegi "ye client is API ko abhi call kar sakta hai?" Limits API ke hisaab se alag hain (login pe sakht, search pe dheele), aur har client (user id ya API key) ka hisaab alag hai. Teams alag algorithms chahti hain: kahin burst allow karna hai, kahin exact sliding window. Library multi-threaded server mein chalegi.

### Must-haves

1. **`RateLimiter` interface**: `tryAcquire()` → allow ya reject. Non-blocking.
2. **Chaar algorithms as strategies**: token bucket, fixed window counter, sliding window log, sliding window counter.
3. **Per-key limiters**: key = rule + client. Ek client ka exhaustion doosre ko affect na kare.
4. **Rules config**: API → rule (algorithm, limit, window), plus ek default rule. Config reload ho sake.
5. **Injectable clock**: tests aur demo mein time haath se aage badhe.
6. **Thread safety**: ek hi key pe 20 threads ek saath, phir bhi limit exact.
7. **Decision**: allow/reject ke saath kaunsa rule laga aur kaunsi key.

### Good-to-haves

- Response headers ke liye remaining aur retry-after.
- Ek request pe kai rules (per-user aur global).
- Idle keys ki memory saaf karna.
- Weighted requests (ek call = 5 tokens).

### API shape

```text
RuleBook rules = new RuleBook(Map.of("POST /login", new Rule("login", SLIDING_LOG, 3, 1 min)), defaultRule);
RateLimiterService svc = new RateLimiterService(rules, new LimiterFactory(clock));
svc.check("asha", "POST /login")   -> Decision[allowed=true, rule=login, key=login:asha]
```

## Clarifying questions

- **In-process ya distributed?** In-process: har server instance ka apna hisaab. 4 instances pe effective limit 4x hai; cluster-wide limit HLD ka sawaal hai (Redis, [hld-d02](#/topic/hld-d02)). Ye boundary pehle hi bol do.
- **Reject pe kya?** Library sirf `Decision` lautati hai. HTTP layer `429 Too Many Requests` (aur `Retry-After`) bhejegi. Library request ko block/queue nahi karegi.
- **Key kya hai?** Rule naam + client id (`login:asha`). Client id caller deta hai: user id, API key ya IP. Alag APIs ke rules alag buckets mein, taaki search spam login ko block na kare.
- **Rule nahi mila toh?** Default rule. "No limit" default khatarnak hai.
- **Burst allowed?** Algorithm pe depend: token bucket capacity tak burst deta hai; sliding log bilkul nahi. Isliye algorithm per rule choose hota hai.
- **Window boundaries?** Fixed window aligned hai (`[k*W, (k+1)*W)`). Sliding log `(now - W, now]` rakhta hai: `W` ms purani request bahar.
- **Token bucket shuru mein full ya khaali?** Full, taaki naya client turant kaam kar sake. Capacity = limit, refill = limit per window.
- **Time resolution?** Milliseconds kaafi. Clock inject hoga; production mein `System::currentTimeMillis` (ya monotonic `nanoTime`, wall clock ke peeche jaane se bachne ke liye).
- **Memory?** Har active key ka ek limiter. Idle keys ki safai extension mein.

::: tip
"4 servers pe kya hoga?" ye sawaal interviewer pakka poochega. Pehle hi clarifying mein bol do ki ye per-instance limiter hai aur cluster-wide limit ke liye shared store chahiye. Isse dikhta hai ki tum LLD aur HLD ki boundary samajhte ho.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Clock` / `ManualClock` | Strategy | Abhi ka time; demo mein `AtomicLong` se haath se set |
| `RateLimiter` | Strategy interface | Ek key ka `tryAcquire()` |
| `TokenBucketLimiter` | Strategy | Tokens + lazy refill; burst capacity tak |
| `FixedWindowLimiter` | Strategy | Aligned window ka counter |
| `SlidingWindowLogLimiter` | Strategy | Accepted timestamps ki deque; exact |
| `SlidingWindowCounterLimiter` | Strategy | Previous + current counters, weighted estimate |
| `Algorithm` | Enum | Chaar algorithms ka closed set |
| `Rule` | Value object (record) | name, algorithm, limit, window; validated |
| `Decision` | Value object (record) | allowed, rule, key |
| `RuleBook` | Config holder | API → rule, default; atomic reload |
| `LimiterFactory` | Factory | Rule se sahi limiter banaye |
| `RateLimiterService` | Service / facade | Rule dhoondho, key banao, per-key limiter lo, decide karo, stats |

```mermaid
classDiagram
    class RateLimiter
    <<interface>> RateLimiter
    class Clock
    <<interface>> Clock
    RateLimiterService --> RuleBook
    RateLimiterService --> LimiterFactory
    RateLimiterService o-- RateLimiter : one per key
    LimiterFactory ..> RateLimiter : creates
    LimiterFactory --> Clock
    RuleBook o-- Rule
    RateLimiter <|.. TokenBucketLimiter
    RateLimiter <|.. FixedWindowLimiter
    RateLimiter <|.. SlidingWindowLogLimiter
    RateLimiter <|.. SlidingWindowCounterLimiter
    RateLimiterService ..> Decision : returns
```

Ek baat dhyan se: **ek `RateLimiter` object ek key ka state hai**. Interface mein key parameter nahi hai (`tryAcquire()`, `tryAcquire(key)` nahi). Key → limiter mapping service ka kaam hai. Isse har algorithm class chhoti rehti hai (sirf apna counter/bucket), aur har key ka apna lock free mein mil jaata hai.

## Design decisions and patterns

### Strategy: chaar algorithms

"Kaise gino" hi wo cheez hai jo rule ke hisaab se badalti hai, toh [Strategy](#/topic/lld-09). Teeno sawaalon pe algorithms ki tulna:

| Algorithm | State per key | Accuracy | Burst | Kab use |
|---|---|---|---|---|
| Token bucket | tokens (double) + last refill time | Average rate exact, burst capacity tak | Haan, capacity tak | Public APIs jahan chhote bursts theek hain (bahut gateways ka default) |
| Fixed window | window start + count | Boundary pe 2x tak | Haan, boundary pe | Sabse sasta; daily/monthly quotas |
| Sliding window log | har accepted request ka timestamp | Exact | Nahi | Login, OTP, payments: chhoti limits jahan exactness chahiye |
| Sliding window counter | do counters | Approx (previous window uniform maan ke) | Thoda | Badi limits, kam memory, fixed window ki boundary problem ke bina |

Demo ki pehli table yahi dikhati hai (limit 5 per 1000 ms, 5-5 requests ke bursts):

- **t=900**: sab algorithms 5 dete hain (fresh state).
- **t=1000**: fixed window ne naya window shuru kiya aur phir 5 de diye: 100 ms mein 10 requests, limit ka double. Yahi boundary problem hai. Sliding log ko pichhle 1000 ms mein 5 dikhe, 0 diye. Sliding counter ne previous window ko poora weight (elapsed 0) diya: 0. Token bucket mein 100 ms mein 0.5 token aaya: 0.
- **t=1500**: token bucket mein 0.5 + 2.5 = 3 tokens: 3. Sliding counter estimate = 5 × 0.5 = 2.5, toh 2 aur fit hote hain. Sliding log ab bhi 900 wale 5 dekh raha hai: 0. Fixed window ka current window [1000, 2000) already 5 se bhara: 0.
- **t=2600**: log ke 900 wale bahar, 5. Counter: previous window [1000, 2000) mein 2 the, weight 0.4 → 0.8, toh 4 fit. Token bucket full (capacity 5).

### Factory: rule → limiter

`LimiterFactory.create(rule)` ek `switch` expression hai jo enum pe exhaustive hai ([lld-05](#/topic/lld-05)). Naya algorithm = ek enum constant + ek class + ek case, aur compiler bata deta hai agar case chhoot gaya. Clock factory ke paas hai, toh har limiter ko same injected clock milta hai.

### Per-key limiters: `ConcurrentHashMap.computeIfAbsent`

Service ke paas `ConcurrentHashMap<String, RateLimiter>`. `computeIfAbsent(key, k -> factory.create(rule))` guarantee karta hai ki ek key ka ek hi limiter banega, chahe 20 threads pehli request ek saath bhejein. Har limiter apne `synchronized` methods se apna state guard karta hai, toh alag keys ek doosre ka wait nahi karti. Ye free ka **lock striping** hai: lock ka granularity = ek client ka ek rule.

### Config: immutable map, volatile swap

`RuleBook` ke paas `volatile Map<String, Rule>` hai jo `Map.copyOf` se immutable hai. Reload naya map banake reference swap karta hai; readers ko ya purana poora map dikhta hai ya naya poora map, aadha-adhoora kabhi nahi ([mt-03](#/topic/mt-03)). Locking ki zaroorat nahi. (Dhyan do: rule badalne pe purane keys ke limiters purane rule pe chal rahe hain, kyunki key mein rule ka naam hai par limit nahi. Extension mein iska fix.)

### Jo humne jaan-boojh ke nahi kiya

- **Timer thread jo har second tokens bhare**: 1 lakh keys pe 1 lakh updates per second, bina kisi request ke. Lazy refill (request aaye tab elapsed time se tokens jodo) O(1) aur bina thread ke.
- **Global lock on service**: sab clients ek line mein. Per-key lock kaafi hai kyunki keys ka state independent hai.
- **`Thread.sleep` se demo**: flaky aur slow. Clock haath se set karte hain.
- **`tryAcquire(String key)` har algorithm pe**: har algorithm class ke andar apna map aur concurrency logic dohrana padta. Key mapping ek jagah (service) mein.

### SOLID quick notes

- **S**: algorithm classes sirf ginti; service sirf routing; factory sirf creation; RuleBook sirf config.
- **O**: naya algorithm service ko nahi chhoota.
- **L**: koi bhi `RateLimiter` kahin bhi chal jaata hai; sabka contract "true = allowed, aur allowed count limit se zyada nahi".
- **D**: limiters `Clock` interface pe depend karte hain, `System` pe nahi.

## Java code

Ek file, seedha run. Project mein: `api/` (RateLimiter, Decision), `algorithms/` (chaar limiters), `config/` (Rule, RuleBook, Algorithm), `core/` (LimiterFactory, RateLimiterService), `time/` (Clock).

```java run
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== time ==========
interface Clock { long nowMillis(); }                                   // prod: System::currentTimeMillis (or nanoTime)

final class ManualClock implements Clock {
    private final AtomicLong now = new AtomicLong();
    @Override public long nowMillis() { return now.get(); }
    void set(long millis) { now.set(millis); }
}

// ========== strategy: one limiter instance guards ONE key ==========
interface RateLimiter {
    boolean tryAcquire();                                               // true = let the request through
}

// Bucket holds up to `capacity` tokens and refills continuously; each request spends one.
final class TokenBucketLimiter implements RateLimiter {
    private final long capacity;
    private final double refillPerMilli;
    private final Clock clock;
    private double tokens;                                              // guarded by this
    private long lastRefill;                                            // guarded by this

    TokenBucketLimiter(long capacity, Duration refillPeriod, Clock clock) {
        this.capacity = capacity;
        this.refillPerMilli = (double) capacity / refillPeriod.toMillis();
        this.clock = clock;
        this.tokens = capacity;                                         // start full: allows an initial burst
        this.lastRefill = clock.nowMillis();
    }

    @Override public synchronized boolean tryAcquire() {
        long now = clock.nowMillis();
        tokens = Math.min(capacity, tokens + (now - lastRefill) * refillPerMilli);   // lazy refill, no timer thread
        lastRefill = now;
        if (tokens < 1) return false;
        tokens -= 1;
        return true;
    }
}

// Counter per aligned window [k*W, (k+1)*W). Cheap, but allows 2x limit around a boundary.
final class FixedWindowLimiter implements RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Clock clock;
    private long windowStart = Long.MIN_VALUE;                         // guarded by this
    private int count;                                                  // guarded by this

    FixedWindowLimiter(int limit, Duration window, Clock clock) {
        this.limit = limit; this.windowMillis = window.toMillis(); this.clock = clock;
    }

    @Override public synchronized boolean tryAcquire() {
        long now = clock.nowMillis();
        long start = now - Math.floorMod(now, windowMillis);
        if (start != windowStart) { windowStart = start; count = 0; }
        if (count >= limit) return false;
        count++;
        return true;
    }
}

// Exact: remembers the timestamp of every accepted request in the last W ms. Memory O(limit) per key.
final class SlidingWindowLogLimiter implements RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Clock clock;
    private final ArrayDeque<Long> accepted = new ArrayDeque<>();      // guarded by this

    SlidingWindowLogLimiter(int limit, Duration window, Clock clock) {
        this.limit = limit; this.windowMillis = window.toMillis(); this.clock = clock;
    }

    @Override public synchronized boolean tryAcquire() {
        long now = clock.nowMillis();
        while (!accepted.isEmpty() && accepted.peekFirst() <= now - windowMillis) accepted.pollFirst();
        if (accepted.size() >= limit) return false;
        accepted.addLast(now);
        return true;
    }
}

// Approximation: previous window's count, weighted by how much of it still overlaps, plus the current count.
final class SlidingWindowCounterLimiter implements RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Clock clock;
    private long currentStart = Long.MIN_VALUE;                        // guarded by this
    private long previousCount, currentCount;                           // guarded by this

    SlidingWindowCounterLimiter(int limit, Duration window, Clock clock) {
        this.limit = limit; this.windowMillis = window.toMillis(); this.clock = clock;
    }

    @Override public synchronized boolean tryAcquire() {
        long now = clock.nowMillis();
        long start = now - Math.floorMod(now, windowMillis);
        if (start != currentStart) {
            previousCount = (start - currentStart == windowMillis) ? currentCount : 0;   // gap of 2+ windows: nothing
            currentCount = 0;
            currentStart = start;
        }
        long elapsed = now - start;
        // estimate = previous * (W - elapsed) / W + current; compare without floating point
        if (previousCount * (windowMillis - elapsed) + (currentCount + 1) * windowMillis > (long) limit * windowMillis)
            return false;
        currentCount++;
        return true;
    }
}

// ========== config ==========
enum Algorithm { TOKEN_BUCKET, FIXED_WINDOW, SLIDING_LOG, SLIDING_COUNTER }

record Rule(String name, Algorithm algorithm, int limit, Duration window) {
    Rule {
        if (limit < 1) throw new IllegalArgumentException("limit must be >= 1");
        if (window.isZero() || window.isNegative()) throw new IllegalArgumentException("window must be positive");
    }
}

record Decision(boolean allowed, String rule, String key) {}

// Which rule applies to which API, plus a default; swapped atomically when config reloads.
final class RuleBook {
    private volatile Map<String, Rule> byApi;
    private volatile Rule fallback;
    RuleBook(Map<String, Rule> byApi, Rule fallback) { reload(byApi, fallback); }
    void reload(Map<String, Rule> byApi, Rule fallback) { this.byApi = Map.copyOf(byApi); this.fallback = fallback; }
    Rule ruleFor(String api) { return byApi.getOrDefault(api, fallback); }
}

// Factory: rule -> concrete strategy. A new algorithm is one enum constant + one case here.
final class LimiterFactory {
    private final Clock clock;
    LimiterFactory(Clock clock) { this.clock = clock; }
    RateLimiter create(Rule r) {
        return switch (r.algorithm()) {
            case TOKEN_BUCKET -> new TokenBucketLimiter(r.limit(), r.window(), clock);
            case FIXED_WINDOW -> new FixedWindowLimiter(r.limit(), r.window(), clock);
            case SLIDING_LOG -> new SlidingWindowLogLimiter(r.limit(), r.window(), clock);
            case SLIDING_COUNTER -> new SlidingWindowCounterLimiter(r.limit(), r.window(), clock);
        };
    }
}

// ========== service: one limiter per (rule, client) key ==========
final class RateLimiterService {
    private final RuleBook rules;
    private final LimiterFactory factory;
    private final ConcurrentHashMap<String, RateLimiter> limiters = new ConcurrentHashMap<>();
    private final LongAdder allowed = new LongAdder(), rejected = new LongAdder();

    RateLimiterService(RuleBook rules, LimiterFactory factory) { this.rules = rules; this.factory = factory; }

    Decision check(String clientId, String api) {
        if (clientId == null || clientId.isBlank()) throw new IllegalArgumentException("clientId is required");
        Rule rule = rules.ruleFor(api);
        String key = rule.name() + ":" + clientId;
        RateLimiter limiter = limiters.computeIfAbsent(key, k -> factory.create(rule));   // exactly one per key
        boolean ok = limiter.tryAcquire();
        (ok ? allowed : rejected).increment();
        return new Decision(ok, rule.name(), key);
    }

    int trackedKeys() { return limiters.size(); }
    long allowed() { return allowed.sum(); }
    long rejected() { return rejected.sum(); }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock();

        System.out.println("-- four algorithms, limit 5 per 1000 ms, bursts of 5 requests");
        long[] burstTimes = {900, 1000, 1500, 2600};
        for (Algorithm a : Algorithm.values()) {
            RateLimiter rl = new LimiterFactory(clock).create(new Rule("demo", a, 5, Duration.ofMillis(1000)));
            StringBuilder line = new StringBuilder(String.format("%-15s", a));
            for (long t : burstTimes) {
                clock.set(t);
                int ok = 0;
                for (int i = 0; i < 5; i++) if (rl.tryAcquire()) ok++;
                line.append(" t=").append(t).append(":").append(ok);
            }
            System.out.println(line);
        }

        System.out.println("-- rules per API, one limiter per client");
        clock.set(10_000);
        RuleBook rules = new RuleBook(Map.of(
                "POST /orders", new Rule("orders", Algorithm.TOKEN_BUCKET, 2, Duration.ofSeconds(1)),
                "POST /login", new Rule("login", Algorithm.SLIDING_LOG, 3, Duration.ofMinutes(1))),
                new Rule("default", Algorithm.SLIDING_COUNTER, 100, Duration.ofSeconds(1)));
        RateLimiterService service = new RateLimiterService(rules, new LimiterFactory(clock));
        for (int i = 1; i <= 3; i++) System.out.println("asha orders #" + i + " -> " + service.check("asha", "POST /orders"));
        System.out.println("ravi orders #1 -> " + service.check("ravi", "POST /orders").allowed() + " (own bucket)");
        clock.set(10_500);
        System.out.println("asha orders after 500 ms -> " + service.check("asha", "POST /orders").allowed() + " (1 token refilled)");
        for (int i = 1; i <= 4; i++) System.out.print("login#" + i + "=" + service.check("asha", "POST /login").allowed() + " ");
        System.out.println();
        System.out.println("unknown API uses -> " + service.check("asha", "GET /products").rule());
        System.out.println("tracked keys: " + service.trackedKeys());

        System.out.println("-- edge cases");
        attempt(() -> new Rule("bad", Algorithm.FIXED_WINDOW, 0, Duration.ofSeconds(1)));
        attempt(() -> service.check(" ", "POST /orders"));

        System.out.println("-- concurrency: 20 threads x 100 requests, limit 500, clock frozen");
        for (Algorithm a : Algorithm.values()) {
            RuleBook book = new RuleBook(Map.of(), new Rule("api", a, 500, Duration.ofMinutes(1)));
            RateLimiterService svc = new RateLimiterService(book, new LimiterFactory(clock));
            fire(svc, 20, 100);
            System.out.printf("%-15s allowed=%d rejected=%d limiters=%d%n", a, svc.allowed(), svc.rejected(), svc.trackedKeys());
        }
    }

    // all threads hit the same client key at the same time
    static void fire(RateLimiterService svc, int threads, int perThread) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            for (int t = 0; t < threads; t++) {
                pool.submit(() -> {
                    start.await();
                    for (int i = 0; i < perThread; i++) svc.check("tenant-42", "GET /search");
                    return null;
                });
            }
            start.countDown();
        }                                                                // close() waits for every task
    }

    static void attempt(Runnable r) {
        try { r.run(); System.out.println("ok"); }
        catch (IllegalArgumentException e) { System.out.println("rejected: " + e.getMessage()); }
    }
}
```

```output
-- four algorithms, limit 5 per 1000 ms, bursts of 5 requests
TOKEN_BUCKET    t=900:5 t=1000:0 t=1500:3 t=2600:5
FIXED_WINDOW    t=900:5 t=1000:5 t=1500:0 t=2600:5
SLIDING_LOG     t=900:5 t=1000:0 t=1500:0 t=2600:5
SLIDING_COUNTER t=900:5 t=1000:0 t=1500:2 t=2600:4
-- rules per API, one limiter per client
asha orders #1 -> Decision[allowed=true, rule=orders, key=orders:asha]
asha orders #2 -> Decision[allowed=true, rule=orders, key=orders:asha]
asha orders #3 -> Decision[allowed=false, rule=orders, key=orders:asha]
ravi orders #1 -> true (own bucket)
asha orders after 500 ms -> true (1 token refilled)
login#1=true login#2=true login#3=true login#4=false 
unknown API uses -> default
tracked keys: 4
-- edge cases
rejected: limit must be >= 1
rejected: clientId is required
-- concurrency: 20 threads x 100 requests, limit 500, clock frozen
TOKEN_BUCKET    allowed=500 rejected=1500 limiters=1
FIXED_WINDOW    allowed=500 rejected=1500 limiters=1
SLIDING_LOG     allowed=500 rejected=1500 limiters=1
SLIDING_COUNTER allowed=500 rejected=1500 limiters=1
```

## Walkthrough

### `service.check("asha", "POST /orders")`

1. `clientId` validate. `rules.ruleFor("POST /orders")` → `orders` rule (token bucket, 2 per second).
2. Key `orders:asha`. `computeIfAbsent` pehli baar `TokenBucketLimiter(2, 1s)` banata hai (full: 2 tokens).
3. `tryAcquire()` (synchronized): elapsed time se refill, phir token ho toh ek kam karo. Pehli do calls true, teesri false.
4. `ravi` ki key `orders:ravi` alag, apna full bucket: true.
5. Clock 500 ms aage: refill = 500 × (2 / 1000) = 1 token. Asha ki agli request pass.

Login rule sliding log (3 per minute): 3 true, chautha false. `GET /products` ka rule nahi hai, toh `default` (sliding counter). Tracked keys 4: `orders:asha`, `orders:ravi`, `login:asha`, `default:asha`.

### Algorithms ke andar

- **Token bucket**: `tokens = min(capacity, tokens + elapsed × rate)`. Double tokens fractional refill ke liye (500 ms mein aadha token bhi count hota hai). Production mein precision ke liye tokens ko long "micro-tokens" mein bhi rakh sakte ho.
- **Fixed window**: `start = now - floorMod(now, W)`. Start badla toh count reset. `floorMod` negative time pe bhi sahi.
- **Sliding log**: deque ke aage se `<= now - W` timestamps nikalo, phir size check. Memory O(limit) per key, isliye 10,000/min jaisi badi limits pe mehenga.
- **Sliding counter**: window badli toh current → previous (agar exactly agla window hai; do+ window ka gap ho toh previous 0). Estimate check bina floating point ke: `prev × (W − elapsed) + (curr + 1) × W ≤ limit × W`.

### Kyun har class

- **`ManualClock`** mein `AtomicLong`, kyunki concurrency demo mein 20 threads clock padhte hain.
- **`Rule`** compact constructor mein validation: `limit 0` construction pe hi fail (edge case demo).
- **`Decision`** record, taaki HTTP layer ko boolean ke saath context bhi mile (logs, headers).
- **`RateLimiterService`** ke `LongAdder` counters: har request pe increment, high contention pe `AtomicLong` se sasta ([mt-05](#/topic/mt-05)).

## Concurrency

### Race 1: algorithm ke andar check-then-act

Fixed window ka dil: `if (count >= limit) return false; count++;`. Do threads dono `count = 499` padhein, dono `499 < 500` dekhein, dono `count++`. 501 requests pass. Token bucket mein same: dono `tokens >= 1` dekhein, dono ek token kharchein, tokens negative. Fix: poora read-compute-write ek critical section mein. Humare limiters ka `tryAcquire` `synchronized` hai, aur lock ka scope ek limiter (ek key) hai.

### Race 2: ek key ke do limiters

```java nocheck
RateLimiter limiter = limiters.get(key);
if (limiter == null) {
    limiter = factory.create(rule);          // two threads can both get here
    limiters.put(key, limiter);              // the second put replaces the first
}
```

Do threads pehli request pe dono `null` dekhte hain, dono naya limiter banate hain. Thread A pehle limiter pe token kharchta hai, thread B doosre pe, aur map mein ek hi bachta hai. Jitni requests us dauraan aayi, unhe **double limit** mil gaya. `ConcurrentHashMap` hone se bhi ye nahi bachta, kyunki ye do alag calls hain ([lld-04](#/topic/lld-04) ka check-then-act). Fix: `computeIfAbsent`, jo per-key atomic hai.

### Race 3: time

`ManualClock` `AtomicLong` hai, toh sab threads ko latest value dikhti hai. Production mein `System.currentTimeMillis()` wall clock hai jo NTP adjust pe peeche jaa sakti hai; token bucket mein negative elapsed tokens kam kar dega. Monotonic source (`System.nanoTime()`) behtar, ya `elapsed = max(0, now - last)`.

### Demo: 20 threads × 100 requests, limit 500

Clock frozen hai, toh koi window nahi badalti aur koi token refill nahi hota. Isliye har algorithm ke liye sahi jawab exactly 500 allowed, 1500 rejected hai, aur `limiters=1` (20 threads ki pehli request ek saath aayi, phir bhi ek hi limiter bana). Agar `tryAcquire` se `synchronized` hata do, toh fixed window aur token bucket mein allowed 500 se zyada aane lagenge (run to run alag), aur sliding log ki `ArrayDeque` corrupt bhi ho sakti hai.

::: note
Clock freeze karna "cheating" nahi hai, ye isolation hai. Concurrency test ka sawaal hai "parallel calls limit todti hain kya?", aur time aage badhta toh token bucket kuch tokens refill kar deta aur expected number timing pe depend karta. Time-based behaviour pehle wale (single-threaded) scenario mein alag se test hua.
:::

### Lock-free alternative: CAS token bucket

`synchronized` per key kaafi tez hai, kyunki critical section kuch nanoseconds ka hai aur contention sirf same key pe hota hai. Phir bhi interviewer "bina lock ke?" pooche toh: state ko ek immutable object mein rakho aur `AtomicReference.compareAndSet` loop ([mt-05](#/topic/mt-05)):

```java
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;

final class CasTokenBucket {
    private record State(double tokens, long lastRefill) {}

    private final long capacity;
    private final double refillPerMilli;
    private final LongSupplier clock;
    private final AtomicReference<State> state;

    CasTokenBucket(long capacity, long periodMillis, LongSupplier clock) {
        this.capacity = capacity;
        this.refillPerMilli = (double) capacity / periodMillis;
        this.clock = clock;
        this.state = new AtomicReference<>(new State(capacity, clock.getAsLong()));
    }

    boolean tryAcquire() {
        while (true) {
            State cur = state.get();
            long now = clock.getAsLong();
            double tokens = Math.min(capacity, cur.tokens() + Math.max(0, now - cur.lastRefill()) * refillPerMilli);
            if (tokens < 1) return false;                                   // nothing to change: just reject
            State next = new State(tokens - 1, Math.max(now, cur.lastRefill()));
            if (state.compareAndSet(cur, next)) return true;                // lost the race? read again and retry
        }
    }
}
```

Trade-off: har attempt pe ek naya object (garbage), aur bahut contention pe CAS retries. Sliding log jaisi bade state wale algorithm ke liye CAS practical nahi. Interview mein bolo: "per-key `synchronized` default, CAS tab jab profiling bole."

### Ek process se aage

Ye library per instance hai. 4 instances pe har client ko 4x milta hai. Cluster-wide ke liye state shared store mein: Redis mein fixed window = `INCR` + `EXPIRE`; token bucket ya sliding window = Lua script (atomic read-modify-write server pe). Latency aur Redis down hone pe "fail open ya fail closed" ka faisla [hld-d02](#/topic/hld-d02) mein. Hybrid bhi common hai: local limiter pehli line, global limiter mehenge APIs ke liye.

## Extensions the interviewer will ask for

### 1. "Response mein remaining aur Retry-After chahiye"

`tryAcquire()` boolean ki jagah ek `Permit` lautaye. Har algorithm jaanta hai uska jawab: token bucket ke liye `retryAfter = (1 - tokens) / rate`, fixed window ke liye `windowStart + W - now`, sliding log ke liye `oldest + W - now`.

```java
record Permit(boolean allowed, long remaining, long retryAfterMillis) {
    static Permit allow(long remaining) { return new Permit(true, remaining, 0); }
    static Permit deny(long retryAfterMillis) { return new Permit(false, 0, retryAfterMillis); }
}

interface MeteredRateLimiter {
    Permit acquire();
}
```

Badlav: interface + chaar classes ka return, aur `Decision` mein naye fields. HTTP layer `X-RateLimit-Remaining` aur `Retry-After` headers bhare. Purane callers ke liye `default boolean tryAcquire() { return acquire().allowed(); }`.

### 2. "Ek request pe do limits: per-user 10/s AND global 1000/s"

`CompositeRateLimiter` jo kai limiters rakhe. Naive "sab pe `tryAcquire`, koi fail ho toh reject" galat hai: user wala pass hua (token kharch), global fail hua, ab user ka token bekaar gaya. Sahi: do-phase. Pehle sab pe `canAcquire()` (peek), phir sab pe `consume()`, aur ye dono steps sab limiters ke locks ke andar, **hamesha same order mein** lene chahiye (deadlock se bachne ke liye, [mt-11](#/topic/mt-11)). Simple alternative: fail hone pe pehle walon ko `refund()`. Badlav: `RateLimiter` mein peek/consume/refund methods, ek nayi composite class, service mein rules ki list.

### 3. "Lakhon users, memory badhti ja rahi hai"

Har key ka limiter map mein hamesha reh jaata hai. Fix: idle keys hatao. Har limiter `lastAccess` rakhe, aur ek sweeper har minute `limiters.entrySet().removeIf(e -> idle > window)` chalaye (`ConcurrentHashMap` pe ye safe hai). Hata hua limiter dobara banega toh full state se shuru hoga, jo theek hai kyunki idle key ka window nikal chuka hai. Caffeine jaisi library `expireAfterAccess` se yahi free mein deti hai.

### 4. "Rule badla toh naya limit turant lage"

Abhi key = `rule.name + clientId` hai, toh limit badalne pe purane limiters purani limit pe chalte rahenge. Fix: key mein rule ka version jodo (`orders:v2:asha`), ya reload pe map ke matching limiters hata do. Pehla wala safe hai (purane limiters idle hoke sweeper se jaayenge), doosre mein users ka count reset ho jaata hai (ek free burst). Badlav: `Rule` mein `version`, service ka key format.

### 5. "Ek API call 5 tokens ki hai (bulk export)"

`tryAcquire(int permits)`: token bucket `tokens >= permits`, windows `count + permits <= limit`, sliding log mein `permits` entries (ya `(timestamp, permits)` pairs aur running sum). `permits > capacity` ho toh hamesha reject (warna request kabhi pass nahi hogi aur caller retry karta rahega), ye edge case clearly bolo.

### 6. "Outbound calls ke liye: reject nahi, wait karo"

Third-party API ko 100 calls/s se zyada nahi bhejna. Yahan blocking `acquire()` chahiye jo agla token aane tak ruke (Guava ka `RateLimiter.acquire()` yahi karta hai). Token bucket se `waitMillis` nikalo aur `Thread.sleep`, ya scheduler pe delay. Clock inject ho toh sleep bhi inject karo (`Sleeper` interface), warna test phir flaky.

## Common mistakes

- **`synchronized` bhool jaana** ya sirf counter ko `AtomicInteger` banana jabki window reset + check + increment teen alag steps hain.
- **`get` + `put` se per-key limiter banana**: ek key ke do limiters, double limit. `computeIfAbsent` use karo.
- **Global lock on the service**: correct par ek client ka traffic sabko slow karta hai.
- **Token refill ke liye timer thread** per key: lakhon threads/tasks. Lazy refill karo.
- **Fixed window ko "sliding" samajhna**: boundary pe 2x burst ka zikr na karna interviewer ko red flag lagta hai.
- **`%` se window start** negative numbers pe galat; `Math.floorMod`.
- **Sliding log ko badi limits pe use karna**: 10,000/min per user × lakhon users = memory khatam. Sliding counter ya token bucket.
- **Wall clock pe bharosa**: NTP jump pe negative elapsed. Monotonic clock ya `max(0, ...)`.
- **Distributed hone ka sawaal ignore karna**: "4 servers pe 4x limit" pehle hi bolo.
- **Demo mein real time**: `Thread.sleep(1000)` wale tests flaky hote hain, clock inject karo.

## Quick recap

- Ek `RateLimiter` = ek key ka state; key → limiter mapping service mein, `ConcurrentHashMap.computeIfAbsent` se (ek key, ek limiter).
- Chaar strategies: token bucket (burst + average rate), fixed window (sasta, boundary pe 2x), sliding log (exact, O(limit) memory), sliding counter (approx, do counters).
- Factory rule se limiter banati hai; RuleBook immutable map + volatile swap se reload.
- `tryAcquire` poora read-compute-write ek lock mein; lock per key = free lock striping. CAS alternative token bucket ke liye.
- Clock inject karo; demo mein frozen clock + 20 threads × 100 = exactly 500 allowed har algorithm pe.
- In-process limiter per instance hai; cluster-wide = Redis + Lua ([hld-d02](#/topic/hld-d02)), theory [hld-20](#/topic/hld-20).

::: card
@q Rate limiter ke chaar common algorithms aur unka ek-line farak?
@a Token bucket: tokens refill hote hain, capacity tak burst allow, average rate exact. Fixed window: aligned window ka counter, sasta par boundary pe 2x burst. Sliding window log: har request ka timestamp, exact par O(limit) memory. Sliding window counter: previous aur current counter ka weighted estimate, kam memory, approx.
:::

::: card
@q Fixed window ki boundary problem kya hai?
@a Limit 5 per second, window [0, 1000) aur [1000, 2000). Client 900 ms pe 5 aur 1000 ms pe 5 bheje, toh 100 ms mein 10 requests pass: limit ka double. Kyunki counter window badalte hi reset hota hai. Sliding log ya sliding counter isse bachate hain.
:::

::: card
@q Token bucket mein refill ke liye timer thread kyun nahi lagate?
@a Lakhon keys pe har second update bina request ke, aur lakhon timers. Lazy refill: request aaye tab `elapsed × rate` tokens jodo, capacity pe cap karo. O(1), koi thread nahi, aur result same.
:::

::: card
@q Per-key limiter map banate waqt kya race hai?
@a `get` null → create → `put` do alag steps hain. Do threads ek saath pehli request bhejein toh dono naya limiter banayenge, dono pe token kharch hoga, aur ek limiter map se gayab ho jaayega: us key ko double limit. Fix: `ConcurrentHashMap.computeIfAbsent`, jo per key atomic hai.
:::

::: card
@q Limiter ke andar thread safety kaise di aur lock ka scope kya hai?
@a `tryAcquire` ka read-compute-write (window reset, check, increment) ek `synchronized` method mein. Lock limiter object pe hai, aur ek limiter ek key ka hai, toh alag clients parallel chalte hain. Ye free lock striping hai. Global lock correct par bekaar slow.
:::

::: card
@q Clock inject kyun kiya aur concurrency demo mein clock frozen kyun hai?
@a Inject se time-based behaviour (refill, window change) bina `sleep` ke deterministic test hota hai. Concurrency demo ka sawaal sirf "parallel calls limit todti hain kya?" hai; clock chalta toh token bucket refill karta aur expected count timing pe depend karta. Frozen clock pe exactly 500 of 2000 pass hone chahiye.
:::

::: card
@q Sliding window counter ka estimate kaise nikalta hai?
@a `estimate = previousCount × (W − elapsed) / W + currentCount`, jahan elapsed = current window mein kitna time beeta. Request tab allow jab estimate + 1 ≤ limit. Ye maanta hai ki previous window ki requests uniform thi, isliye approx hai. Integer math mein: `prev × (W − elapsed) + (curr + 1) × W ≤ limit × W`.
:::

::: card
@q Ye in-process limiter 4 servers pe chale toh?
@a Har server apna hisaab rakhta hai, toh client ko effectively 4x limit milti hai (ya load balancer ke hisaab se uneven). Cluster-wide limit ke liye shared state: Redis `INCR` + `EXPIRE` (fixed window) ya Lua script (token bucket / sliding window) jo atomic hai. Redis down ho toh fail-open ya fail-closed ka faisla.
:::

::: card
@q Ek request pe per-user aur global dono limits lagani hon toh kya dhyan rakhna hai?
@a Naive "dono pe tryAcquire" mein user ka token kharch ho jaata hai aur global reject kar de toh wo token bekaar gaya. Do-phase karo: sab limiters ke locks fixed order mein lo, pehle sab pe check, phir sab pe consume. Ya fail pe pehle walon ko refund. Fixed lock order deadlock se bachata hai.
:::

::: card
@q Lock-free token bucket kaise likhoge?
@a State (tokens, lastRefill) ek immutable record mein, `AtomicReference` mein. Loop: current padho, naya state compute karo, `compareAndSet(current, next)`; fail ho toh retry. Kam tokens pe bina CAS ke reject. Trade-off: har attempt pe naya object, high contention pe retries. Default per-key `synchronized` kaafi hai.
:::

::: card
@q Lakhon users ke saath memory kaise control karoge?
@a Har limiter `lastAccess` rakhe, aur sweeper idle keys (window se zyada idle) ko `removeIf` se hataye. Dobara aaye toh fresh limiter banega, jo theek hai kyunki purana window beet chuka. Caffeine ka `expireAfterAccess` yahi deta hai. Badi limits pe sliding log se bacho kyunki uski memory O(limit) per key hai.
:::

::: quiz
@q Limit 5 per 1000 ms. Client 900 ms pe 5 aur 1000 ms pe 5 requests bhejta hai. Fixed window aur sliding window log kitni allow karenge (total)?
@options
- Fixed 5, log 5
- Fixed 10, log 5
- Fixed 10, log 10
- Fixed 5, log 10
@answer 2
@explain Fixed window 1000 ms pe naya window shuru karke counter reset karta hai, toh dono bursts pass: 10. Sliding log 1000 ms pe pichhle 1000 ms dekhta hai, jisme 900 wale 5 hain, toh 0 aur. Yahi fixed window ki boundary problem hai.
:::

::: quiz
@q Token bucket: capacity 5, refill 5 per second, shuru mein full. 900 ms pe 5 requests (sab pass). 1500 ms pe 5 requests. Kitni pass hongi?
@options
- 0
- 2
- 3
- 5
@answer 3
@explain 900 ms ke baad 0 tokens. 600 ms mein refill = 600 × 5/1000 = 3 tokens. Toh 3 pass, 2 reject. (Beech mein 1000 ms pe koi request aaye toh bhi total refill same rehta hai, kyunki refill elapsed time se hota hai.)
:::

::: quiz
@q Service per-key limiter aise banati hai: `l = map.get(k); if (l == null) { l = create(); map.put(k, l); }` (map `ConcurrentHashMap` hai). 20 threads ek naye key pe ek saath pehli request bhejte hain. Kya risk hai?
@options
- Koi risk nahi, ConcurrentHashMap thread-safe hai
- Ek key ke kai limiters ban sakte hain, aur us dauraan limit se zyada requests pass ho sakti hain
- Deadlock
- `ConcurrentModificationException`
@answer 2
@explain Map ke individual calls atomic hain, par get-create-put ka sequence nahi. Kai threads null dekh ke apna-apna limiter banate hain aur har ek pe token kharch karte hain. `computeIfAbsent` ek key ka ek hi limiter guarantee karta hai.
:::

::: quiz
@q Fixed window limiter ka `tryAcquire` aisa hai: `count` ek `AtomicInteger` hai; `if (count.get() >= limit) return false; count.incrementAndGet(); return true;`. Kya galat hai?
@options
- Kuch nahi, AtomicInteger thread-safe hai
- Check aur increment do alag steps hain; kai threads `limit - 1` dekh ke sab increment kar sakte hain, limit tootegi
- `incrementAndGet` slow hai
- AtomicInteger negative ho jaata hai
@answer 2
@explain Atomic variable ka har operation atomic hai, unka combination nahi. Fix: poora check+increment ek lock mein, ya CAS loop (`compareAndSet(c, c + 1)` sirf jab `c < limit`), aur window reset bhi isi atomic step mein.
:::

::: quiz
@q Login API pe 5 attempts per 15 minutes, exactly. Kaunsa algorithm sabse sahi hai?
@options
- Fixed window
- Sliding window log
- Token bucket with capacity 100
- Koi limit nahi, captcha kaafi hai
@answer 2
@explain Chhoti limit aur exactness chahiye (security), aur boundary pe 2x burst manzoor nahi. Sliding log exact hai aur 5 timestamps per user ki memory na ke barabar hai. Fixed window boundary pe 10 attempts de sakta hai; badi capacity wala token bucket bada burst deta hai.
:::

::: quiz
@q Concurrency demo mein clock ko frozen kyun rakha?
@options
- Taaki threads tez chalein
- Taaki expected allowed count (500) timing pe depend na kare; warna token bucket refill kar deta ya window badal jaati
- Kyunki ManualClock thread-safe nahi hai
- Frozen clock se limiter lock-free ho jaata hai
@answer 2
@explain Test ka sawaal sirf ye hai ki parallel calls limit todti hain ya nahi. Time chalta toh run ke dauraan kuch tokens refill hote aur correct answer har run alag hota. Time-based behaviour alag single-threaded scenario mein test hua. ManualClock `AtomicLong` pe hai, thread-safe hai.
:::

::: quiz
@q Hamari library 4 app servers pe deploy hai, har server pe limit 100/min per user. Load balancer requests barabar baantata hai. Ek user ko effectively kitni requests/min mil sakti hain?
@options
- 25
- 100
- Lagbhag 400
- Unlimited
@answer 3
@explain Har instance apna alag hisaab rakhta hai, toh user har server pe 100 tak le sakta hai: kul lagbhag 400. Cluster-wide limit ke liye shared store (Redis + atomic script) chahiye, ya per-instance limit ko instances se divide karo (scaling pe badalna padega).
:::
