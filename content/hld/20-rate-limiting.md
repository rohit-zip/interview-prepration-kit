# Rate limiting

Socho tumhari public API hai aur ek din ek client ki script mein bug aa gaya: woh loop mein har second 50,000 requests bhej rahi hai. Ya koi attacker login endpoint pe password guess kar raha hai. Ya ek bada enterprise customer itna traffic bhej raha hai ki baaki saare chhote customers ki API slow ho gayi. Teeno cases ka pehla defence ek hi hai: **rate limiting**, yaani "ek client ek time window mein itni hi requests kar sakta hai, usse zyada pe 429". Is chapter mein concept level pe rate limiting poori seekhenge: kyun, kahan, kis key pe, paanch algorithms aur unke trade-offs, Redis ke saath distributed rate limiting (Lua aur race conditions), HTTP headers, aur fail-open vs fail-closed. Poora "Design a rate limiter" interview problem alag se [hld-d02](#/topic/hld-d02) mein hai, aur machine-coding version [lld-m12](#/topic/lld-m12) mein; yeh chapter unki neev hai.

## Rate limiting kyun?

Rate limiter ek bouncer hai jo darwaze pe khada hai aur ginta hai. Paanch wajah:

| Wajah | Example |
|---|---|
| **Abuse aur attacks se bachaav** | Login pe brute force (per IP / per username 5 attempts per minute), scraping, credential stuffing, application-layer DDoS |
| **Fairness (noisy neighbour)** | Multi-tenant SaaS mein ek tenant ka bulk import baaki tenants ko slow na kare |
| **Downstream ko bachana** | Service 2,000 RPS tak healthy hai; usse zyada pe latency phatti hai aur cascading failure ([hld-21](#/topic/hld-21)) |
| **Cost control** | Har request ek paid third-party API (SMS, maps, LLM) call karti hai; bug wala client bill phula sakta hai |
| **Business tiers / monetisation** | Free plan 100 req/min, Pro 1,000 req/min, Enterprise custom; LLM APIs requests aur tokens dono per minute limit karte hain |

### Milte julte terms, fark samjho

- **Rate limit**: short window mein request rate (100 req/min). Zyada hua toh reject (429).
- **Quota**: lambi period ka total (10,000 calls/month). Billing jaisa.
- **Throttling**: aksar same meaning mein bola jaata hai, par kabhi kabhi iska matlab hota hai reject karne ke bajaye **slow karna / queue mein daalna**.
- **Load shedding**: server khud overload hai toh kuch requests giraana, client kaun hai isse farak nahi padta ([hld-21](#/topic/hld-21)). Rate limiting per-client fairness hai; load shedding apni jaan bachana hai.
- **Concurrency limit**: ek waqt pe kitni requests **in-flight** (jaise max 50 parallel). Rate limit "kitni per second" hai; concurrency limit "kitni ek saath". Slow requests ke against concurrency limit zyada effective hai.

## Kahan lagaayein: layers

Rate limiting ek jagah nahi, kai layers pe hoti hai, har layer ka kaam alag:

```mermaid
flowchart LR
    C["Client / SDK (self-throttle)"] --> E["CDN / WAF (per IP, coarse)"]
    E --> G["API gateway (per API key / user / plan)"]
    G --> S["Service (per endpoint, per tenant)"]
    S --> D["Outbound limiter (calls to SMS / payment APIs)"]
```

| Layer | Kya limit karta hai | Example tools | Note |
|---|---|---|---|
| Client side | Apni hi requests (SDK retry/backoff, debounce) | Official SDKs, mobile app | Friendly clients ke liye; attackers isse bypass karte hain, isliye kabhi akela defence nahi |
| Edge (CDN / WAF) | Per IP, bahut bade volumes, bots | Cloudflare rate limiting rules, AWS WAF rate-based rules | Attack traffic origin tak pahunchne se pehle hi rukta hai |
| API gateway | Per API key / user / plan, per route | Kong, AWS API Gateway usage plans, Envoy, Spring Cloud Gateway, NGINX | Sabse common jagah; auth ke baad identity pata hoti hai ([hld-05](#/topic/hld-05)) |
| Service level | Per endpoint, per tenant, business rules ("5 OTP per hour per phone") | Bucket4j, Resilience4j, custom Redis | Business context sirf service ko pata hota hai |
| Outbound | Hum doosron ko kitna call karein | Token bucket in front of a third-party client | SMS provider ne tumhe 100 msg/s diye hain; usse zyada bhejoge toh woh tumhe block karega |

::: tip
Interview mein default: "Coarse per-IP limits edge/WAF pe, per-API-key aur per-plan limits gateway pe (Redis-backed), aur business limits (OTP, password reset) service mein." Teen layers, har ek ka kaam ek line mein. Aur outbound limiter bhi mention karo jab design kisi third-party API ko call kare.
:::

## Kis cheez pe limit: key choose karo

Rate limiter basically ek `Map<key, counter>` hai. **Key** decide karti hai ki fairness kiske beech hai.

- **User id / API key**: authenticated APIs ke liye best. Har customer ka apna bucket. Plan ke hisaab se limit (free vs pro).
- **IP address**: unauthenticated endpoints (login, signup, public search) ke liye. Dikkatein: ek office ya college ke saikdon users ek hi public IP ke peeche (NAT), mobile carriers ka **CGNAT** (hazaron users ek IP pe), aur attackers ke paas hazaron IPs (botnets, proxies). IPv6 mein ek user ke paas poora /64 block hota hai, toh per-IP ki jagah per-/64 prefix limit karo. Proxy ke peeche ho toh asli client IP `X-Forwarded-For` se, par sirf trusted proxies ka header maano, warna client fake IP bhej dega.
- **Endpoint / route**: `POST /login` pe 5/min, `GET /products` pe 1,000/min. Mehenge endpoints pe sakht limit.
- **Tenant / organisation**: B2B SaaS mein poori company ka combined limit.
- **Global**: poori service ka total (downstream capacity ke hisaab se), jaise "SMS bhejna total 500/s".
- **Combination**: aksar ek request kai limits check karti hai: per-user 100/min **aur** per-IP 1,000/min **aur** global 50k/s. Sab pass hon tabhi allow.

### Weighted (cost-based) limits

Har request barabar mehengi nahi. `GET /user/42` sasti hai, `POST /reports/generate` mehengi. Token bucket mein har request ko alag **cost** do: simple read = 1 token, export = 50 tokens. GraphQL APIs aksar query complexity ke hisaab se points charge karti hain, aur LLM APIs **tokens per minute** limit karti hain, requests per minute ke saath. Interview mein yeh bolna achha signal hai.

## Algorithms

Paanch classic algorithms. Har ek ko teen sawaal se judge karo: **accuracy** (limit kitni sakhti se maani), **burst handling**, aur **memory per key**.

### 1. Fixed window counter

Time ko fixed windows mein kaato (jaise har minute 10:00:00–10:00:59). Har key + window ka ek counter. Request aayi → counter++; counter > limit → reject. Naya minute → naya counter.

```text
key = "rl:user42:" + (now / 60)      // one counter per minute
count = INCR key ; EXPIRE key 60
allow if count <= 100
```

- Fayde: sabse simple, ek counter per key (bahut kam memory), Redis mein ek `INCR`.
- **Boundary problem**: limit 100/min. User ne 10:00:59 pe 100 requests bheji (window 1 mein allowed) aur 10:01:00 pe 100 aur (window 2 mein allowed). **2 second mein 200 requests**, limit ka double. Windows ke edge pe burst 2x tak ja sakta hai.
- Saath mein: window shuru hote hi sab clients ek saath reset hote hain, toh har minute ke shuru mein thundering herd.

### 2. Sliding window log

Har key ke liye har request ka **timestamp** store karo (Redis sorted set). Nayi request aayi → window se purane timestamps hatao → bache hue count karo → count < limit toh allow aur timestamp add.

- Fayde: **bilkul exact**. Koi bhi 60 second ka window lo, 100 se zyada kabhi nahi.
- Nuksaan: **memory = limit jitne timestamps per key**. 1,000 req/hour ki limit aur 10 lakh users = potentially 100 crore entries. Bade limits ke liye bahut mehenga. Aur rejected requests ko log mein daalo ya nahi, yeh bhi decide karna padta hai (daaloge toh spammer kabhi unblock nahi hoga).

### 3. Sliding window counter (the practical favourite)

Fixed window ki saste memory aur sliding log ki smoothness ka jugaad. Sirf **do counters** rakho: previous window aur current window. Estimate karo ki sliding window mein kitni requests hongi, previous window ko us hisse se weight karke jitna woh abhi bhi sliding window ke andar hai:

```text
estimated = previous_count × (1 − elapsed_in_current / window) + current_count
allow if estimated < limit
```

Example: limit 100/min. Previous minute mein 80 requests, current minute ke 15 second beet chuke (25%) aur 30 requests aayi. Estimated = 80 × 0.75 + 30 = 90 → allow.

- Fayde: do counters per key (sasta), boundary burst lagbhag khatam.
- Nuksaan: **approximation** hai; maan leta hai ki previous window ki requests evenly spread thi. Cloudflare ne apne production traffic pe is approximation ka error bahut kam (fraction of a percent) report kiya tha, isliye bade platforms ise pasand karte hain.

### 4. Token bucket

Ek bucket socho jisme max **capacity** C tokens aa sakte hain. Bucket **rate** R tokens/second se bharta hai (full ho toh extra tokens gir jaate hain). Har request ek token (ya cost jitne) leti hai; token nahi hai toh reject.

```mermaid
flowchart LR
    R["Refill: R tokens/s"] --> B[("Bucket: max C tokens")]
    Q[Request] -->|"take 1 token"| B
    B -->|"token available"| A[Allow]
    B -->|"empty"| X["Reject 429"]
```

- **Do parameters, do meanings**: R = long-term average rate, C = kitna burst allowed. "10 req/s with burst 50" = R 10, C 50. Ek idle user 50 requests ek saath bhej sakta hai, phir 10/s.
- Implementation mein timer se tokens nahi daalte. **Lazy refill**: har request pe `tokens = min(C, tokens + (now − last) × R)`. Bas do numbers per key: tokens aur last refill time.
- Fayde: bursts naturally allow (real users bursty hote hain: page load pe 20 API calls ek saath), memory kam, smooth. Cost-based limits aasaan (ek request 5 tokens le).
- Nuksaan: do parameters tune karne padte hain; burst ke waqt downstream pe C tak ka spike aata hai.
- Kahan: AWS API Gateway (rate + burst), Stripe-style APIs, Spring Cloud Gateway ka Redis limiter, Bucket4j, Envoy local rate limit. **Sabse common choice.**

### 5. Leaky bucket

Bucket mein neeche ek chhed hai jisse paani **constant rate** se tapakta hai. Requests bucket (queue) mein aati hain aur fixed rate se process hoti hain. Bucket bhar gaya → nayi request reject.

- **As a queue**: requests ek FIFO queue (size = bucket capacity) mein, worker unhe fixed rate se nikalta hai. Output **perfectly smooth**: downstream ko kabhi burst nahi dikhta. Nuksaan: bursts ko delay milta hai (latency), aur queue mein purani requests ki wajah se nayi requests ruk jaati hain.
- **As a meter**: queue ke bina, sirf "bucket level" ginna: request aayi → level += 1 (level waqt ke saath R rate se ghat-ta hai); level > capacity → reject. Yeh token bucket ka hi mirror image hai. **GCRA** (Generic Cell Rate Algorithm) isi ka elegant version hai jo per key sirf ek timestamp ("theoretical arrival time") store karta hai; Redis ka `redis-cell` module aur kuch libraries isse use karti hain.
- Kahan: NGINX ka `limit_req` leaky bucket hai (`burst` parameter queue size, `nodelay` se burst ko turant serve karta hai). Outbound traffic shaping (SMS provider ko exactly 100/s bhejna) ke liye natural.

### Comparison table

| Algorithm | Memory per key | Accuracy | Bursts | Kab |
|---|---|---|---|---|
| Fixed window | 1 counter | Edge pe 2x tak burst | Window edge pe galat burst | Simple internal limits, quotas (per day) |
| Sliding window log | Limit jitne timestamps | Exact | Strict, no burst beyond limit | Chhoti limits jahan exactness zaroori (login: 5/15 min) |
| Sliding window counter | 2 counters | Approx, bahut close | Smooth | General API limits at scale |
| Token bucket | tokens + timestamp | Average R, burst C | Controlled bursts allowed | Default for APIs, per-user/plan limits |
| Leaky bucket (queue) | Queue | Exact output rate | Bursts queued (delay) | Traffic shaping, outbound calls to strict partners |

::: interview
"Kaunsa algorithm chunoge?" ka jawab ek line + reason: **"Token bucket, kyunki real clients bursty hote hain aur do parameters (rate aur burst) business ko samjhaana aasaan hai; state sirf do numbers per key hai, Redis mein Lua se atomic. Agar burst bilkul nahi chahiye aur limit chhoti hai (login attempts) toh sliding window log; bahut keys aur smooth limit ke liye sliding window counter."**
:::

### Java: thread-safe token bucket aur sliding window counter

Neeche dono algorithms ki compiled, thread-safe implementation hai. Time ek injectable `TimeSource` se aata hai, taaki demo (aur unit tests) mein time haath se aage badha sakein: production mein `System::nanoTime` pass karo. Dono `synchronized` hain: per-key bucket pe lock bahut chhota hai, aur alag keys ke alag buckets alag locks hain, isliye contention kam. `KeyedLimiter` per key ek limiter `ConcurrentHashMap.computeIfAbsent` se exactly ek baar banata hai.

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// Injectable time source: tests and demos move time by hand, production uses System.nanoTime().
interface TimeSource {
    long nanos();
}

final class ManualTime implements TimeSource {
    private final AtomicLong now = new AtomicLong();
    public long nanos() { return now.get(); }
    void advanceMillis(long ms) { now.addAndGet(TimeUnit.MILLISECONDS.toNanos(ms)); }
}

interface RateLimiter {
    boolean tryAcquire();
}

// Token bucket: up to `capacity` tokens, refilled continuously at `tokensPerSecond`.
// Allows bursts up to capacity, long-run average = refill rate.
final class TokenBucket implements RateLimiter {
    private final long capacity;
    private final double tokensPerNano;
    private final TimeSource time;
    private double tokens;          // guarded by this
    private long lastRefillNanos;   // guarded by this

    TokenBucket(long capacity, double tokensPerSecond, TimeSource time) {
        this.capacity = capacity;
        this.tokensPerNano = tokensPerSecond / 1_000_000_000.0;
        this.time = time;
        this.tokens = capacity;                       // start full
        this.lastRefillNanos = time.nanos();
    }

    @Override
    public synchronized boolean tryAcquire() {
        long now = time.nanos();
        tokens = Math.min(capacity, tokens + (now - lastRefillNanos) * tokensPerNano); // lazy refill
        lastRefillNanos = now;
        if (tokens >= 1.0) {
            tokens -= 1.0;
            return true;
        }
        return false;
    }
}

// Sliding window counter: keeps only two counters (previous and current fixed window)
// and weights the previous one by how much of it still overlaps the sliding window.
final class SlidingWindowCounter implements RateLimiter {
    private final long limit;
    private final long windowNanos;
    private final TimeSource time;
    private long currentWindowStart;  // guarded by this
    private long currentCount;        // guarded by this
    private long previousCount;       // guarded by this

    SlidingWindowCounter(long limit, long windowMillis, TimeSource time) {
        this.limit = limit;
        this.windowNanos = TimeUnit.MILLISECONDS.toNanos(windowMillis);
        this.time = time;
        this.currentWindowStart = alignedStart(time.nanos());
    }

    private long alignedStart(long now) {
        return now - Math.floorMod(now, windowNanos);
    }

    @Override
    public synchronized boolean tryAcquire() {
        long now = time.nanos();
        long start = alignedStart(now);
        if (start != currentWindowStart) {            // roll the windows forward
            previousCount = (start - currentWindowStart == windowNanos) ? currentCount : 0;
            currentCount = 0;
            currentWindowStart = start;
        }
        double overlap = 1.0 - (double) (now - start) / windowNanos;   // share of previous window still inside
        double estimated = previousCount * overlap + currentCount;
        if (estimated < limit) {
            currentCount++;
            return true;
        }
        return false;
    }
}

// One limiter per key (user id, API key, IP). computeIfAbsent creates it exactly once per key.
final class KeyedLimiter {
    private final ConcurrentHashMap<String, RateLimiter> limiters = new ConcurrentHashMap<>();
    private final java.util.function.Supplier<RateLimiter> factory;

    KeyedLimiter(java.util.function.Supplier<RateLimiter> factory) { this.factory = factory; }

    boolean tryAcquire(String key) {
        return limiters.computeIfAbsent(key, k -> factory.get()).tryAcquire();
    }
}

class Main {
    static String fire(RateLimiter limiter, int n) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add(limiter.tryAcquire() ? "ok" : "429");
        return String.join(" ", out);
    }

    public static void main(String[] args) throws InterruptedException {
        ManualTime time = new ManualTime();

        System.out.println("== Token bucket: capacity 5, refill 1 token/s ==");
        TokenBucket bucket = new TokenBucket(5, 1.0, time);
        System.out.println("t=0.0s  burst of 7: " + fire(bucket, 7));
        time.advanceMillis(2_500);
        System.out.println("t=2.5s  3 requests: " + fire(bucket, 3));
        time.advanceMillis(10_000);
        System.out.println("t=12.5s 6 requests: " + fire(bucket, 6) + "  (refill capped at 5)");

        System.out.println("== Sliding window counter: 5 per 60 s ==");
        ManualTime t2 = new ManualTime();
        SlidingWindowCounter sw = new SlidingWindowCounter(5, 60_000, t2);
        t2.advanceMillis(59_000);
        System.out.println("t=0:59  5 requests: " + fire(sw, 5));
        t2.advanceMillis(1_000);
        System.out.println("t=1:00  5 requests: " + fire(sw, 5) + "  (fixed window would allow all 5)");
        t2.advanceMillis(30_000);
        System.out.println("t=1:30  5 requests: " + fire(sw, 5) + "  (previous window weighted 50%)");
        t2.advanceMillis(90_000);
        System.out.println("t=3:00  5 requests: " + fire(sw, 5) + "  (old windows forgotten)");

        System.out.println("== Per-key limits ==");
        ManualTime t3 = new ManualTime();
        KeyedLimiter perUser = new KeyedLimiter(() -> new TokenBucket(2, 1.0, t3));
        System.out.println("alice x3: " + perUser.tryAcquire("alice") + " " + perUser.tryAcquire("alice") + " " + perUser.tryAcquire("alice"));
        System.out.println("bob   x1: " + perUser.tryAcquire("bob"));

        System.out.println("== Thread safety: 8 threads x 1000 calls, capacity 100, time frozen ==");
        TokenBucket shared = new TokenBucket(100, 1.0, new ManualTime());
        AtomicInteger allowed = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        for (int t = 0; t < 8; t++) {
            pool.submit(() -> {
                for (int i = 0; i < 1000; i++) if (shared.tryAcquire()) allowed.incrementAndGet();
            });
        }
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("allowed = " + allowed.get() + " of 8000");
    }
}
```

```output
== Token bucket: capacity 5, refill 1 token/s ==
t=0.0s  burst of 7: ok ok ok ok ok 429 429
t=2.5s  3 requests: ok ok 429
t=12.5s 6 requests: ok ok ok ok ok 429  (refill capped at 5)
== Sliding window counter: 5 per 60 s ==
t=0:59  5 requests: ok ok ok ok ok
t=1:00  5 requests: 429 429 429 429 429  (fixed window would allow all 5)
t=1:30  5 requests: ok ok ok 429 429  (previous window weighted 50%)
t=3:00  5 requests: ok ok ok ok ok  (old windows forgotten)
== Per-key limits ==
alice x3: true true false
bob   x1: true
== Thread safety: 8 threads x 1000 calls, capacity 100, time frozen ==
allowed = 100 of 8000
```

Output padho:

- **Token bucket**: 5 ka burst turant allowed, 6th aur 7th reject. 2.5 s mein 2.5 tokens bane → 2 allowed. 10 s idle ke baad bhi bucket sirf 5 tak bhara (capacity cap), 6th reject.
- **Sliding window counter**: 0:59 pe 5 requests. 1:00 pe naya fixed window shuru hua, par previous window ka weight lagbhag 100% hai, toh sab reject: **boundary burst nahi hua**. Fixed window yahan 5 aur allow karke 2 second mein 10 de deta. 1:30 pe previous ka weight 50% (2.5), toh sirf 3 aur. 3:00 pe purane windows bhool gaye.
- **Per-key**: alice ka bucket khaali hone se bob pe koi asar nahi.
- **Thread safety**: 8 threads ne 8,000 baar try kiya, time frozen hai, toh exactly 100 (capacity) allowed. Bina `synchronized` ke check-then-act race se 100 se zyada nikal sakte the.

Production mein yeh khud mat likho: **Bucket4j** (token bucket, local ya Redis/JCache backed), **Resilience4j RateLimiter** (fixed refresh period mein N permits), ya **Guava RateLimiter** (smooth rate, request ko wait karata hai) use karo. Par interview aur machine-coding ([lld-m12](#/topic/lld-m12)) mein yahi code likhna padta hai.

## Distributed rate limiting

Upar wala code ek JVM ke andar hai. Production mein gateway ke 10 instances hain aur load balancer requests unme baant-ta hai ([hld-05](#/topic/hld-05)). Agar har instance apna local bucket rakhe:

- Limit 100/min hai, 10 instances, toh user effectively **1,000/min** tak kar sakta hai (har instance pe 100).
- "Har instance pe limit/N rakh do" (10/min each) tab tak kaam karta hai jab tak LB perfectly even ho; par ek user ki requests uneven jaati hain, toh kabhi galat reject, kabhi galat allow. Instances scale up/down hone pe N badalta rehta hai.
- Sticky routing (user hamesha ek hi instance pe) se local counting chal sakti hai, par hot users aur instance failure pe dikkat.

Standard jawab: **counters ek shared, tez store mein: Redis.** Har gateway instance har request pe Redis se poochta hai.

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway instance 3
    participant R as Redis
    participant S as Backend service
    C->>G: GET /orders (API key k1)
    G->>R: EVALSHA token_bucket, key rl:k1 (cap 100, rate 10, cost 1)
    R-->>G: allowed=1, remaining=57
    G->>S: forward request
    S-->>G: 200
    G-->>C: 200 + RateLimit headers
```

### Race condition: check-then-act

Naive code:

```java nocheck
long count = redis.get(key);          // gateway A reads 99, gateway B also reads 99
if (count < 100) {
    redis.incr(key);                  // both increment -> 101, both requests allowed
    allow();
}
```

Do instances ne ek saath 99 padha, dono ne allow kiya. Classic **check-then-act race** (Java mein bhi yahi race thi jise `synchronized` ne roka). Distributed duniya mein fix: **check aur update ek atomic operation** hona chahiye.

- **Atomic commands**: `INCR` khud atomic hai aur naya value lautaata hai. "Pehle INCR, phir compare" pattern: increment karo, result > limit toh reject. Race nahi.
- **Lua scripts**: Redis ek script ko **atomically** chalata hai (script ke beech koi aur command nahi chalti, kyunki Redis commands ek single thread pe execute karta hai). Multi-step logic (read tokens, refill, compare, write) Lua mein daalo. Redis 7+ mein "functions" bhi hain (same idea, server pe registered).

### Fixed window in Redis: chhota sa trap

```text
INCR rl:k1:28401234          -> 1
EXPIRE rl:k1:28401234 60
```

Do alag commands hain. INCR ke baad aur EXPIRE se pehle client crash hua → key **bina TTL ke** hamesha ke liye reh gayi, aur woh user permanently blocked (ya memory leak). Fix: dono ek Lua script mein:

```lua
-- KEYS[1] = counter key for this window, ARGV[1] = window seconds
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return current
```

### Sliding window log in Redis (sorted set)

```lua
-- KEYS[1] = log key, ARGV[1] = now (ms), ARGV[2] = window (ms), ARGV[3] = limit, ARGV[4] = unique request id
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])   -- drop timestamps outside the window
local count = redis.call('ZCARD', KEYS[1])
if count < tonumber(ARGV[3]) then
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  return 1
end
return 0
```

Exact, par memory limit ke proportional. Member unique hona chahiye (same millisecond ki do requests ek doosre ko overwrite na karein), isliye request id.

### Token bucket in Redis

```lua
-- KEYS[1] = bucket key, ARGV[1] = capacity, ARGV[2] = refill tokens per second, ARGV[3] = cost
local capacity  = tonumber(ARGV[1])
local rate      = tonumber(ARGV[2])
local cost      = tonumber(ARGV[3])
local t   = redis.call('TIME')                               -- Redis server clock: no app-server skew
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local state  = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(state[1]) or capacity               -- new key starts full
local ts     = tonumber(state[2]) or now

tokens = math.min(capacity, tokens + (now - ts) / 1000 * rate)   -- lazy refill
local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity / rate * 1000) * 2)  -- idle buckets disappear
return {allowed, math.floor(tokens)}
```

Teen details jo interview mein senior lagti hain:

1. **Clock**: time kahan se aaye? Agar har gateway apna `now` bheje toh servers ki clock skew se refill galat hoga. Redis ka `TIME` use karo (ek hi clock), ya clocks NTP se sync aur chhota skew accept karo.
2. **TTL**: har key pe expiry, warna har kabhi-aaya user ka bucket hamesha memory mein. Bucket full hone ke time ke baad key delete ho sakti hai, kyunki missing key = full bucket.
3. **Redis Cluster**: script ki saari keys ek hi hash slot mein honi chahiye. Ek request kai keys check kare (per-user aur per-tenant) toh hash tags use karo: `rl:{tenant42}:user7`, `rl:{tenant42}:all`. Hash tags ki detail [hld-11](#/topic/hld-11) / [hld-12](#/topic/hld-12) ke slots wale concept se judi hai.

App side (Spring Data Redis), script ek baar load hota hai aur `EVALSHA` se chalta hai:

```java nocheck
@Component
class RedisTokenBucket {
    private final StringRedisTemplate redis;
    private final RedisScript<List<Long>> script =
            RedisScript.of(new ClassPathResource("token_bucket.lua"), (Class<List<Long>>) (Class<?>) List.class);

    RedisTokenBucket(StringRedisTemplate redis) { this.redis = redis; }

    boolean tryAcquire(String apiKey, int capacity, double perSecond, int cost) {
        List<Long> r = redis.execute(script, List.of("rl:{" + apiKey + "}"),
                String.valueOf(capacity), String.valueOf(perSecond), String.valueOf(cost));
        return r != null && r.get(0) == 1L;
    }
}
```

### Scale aur latency: har request pe Redis?

Har request pe ek Redis round trip (~0.3–1 ms same AZ mein, approx) zyada tar APIs ke liye theek hai. Bahut high QPS pe options:

- **Redis Cluster** se keys shards mein baanto; per-key limits naturally spread hote hain.
- **Hot key**: ek bahut bada customer jiska ek hi bucket ek hi shard pe saara load daalta hai. Uske liye local pre-check ya token batching.
- **Token batching / leasing**: gateway Redis se ek saath 10 tokens le aata hai aur locally kharch karta hai. Redis calls 10x kam, accuracy thodi kam.
- **Local + global (two-tier)**: har instance pe local in-memory limiter (generous) jo obvious floods ko Redis tak pahunchne hi nahi deta, aur exact limit Redis pe. Envoy ka "local rate limit" + "global rate limit service" yahi pattern hai.
- **Async sync**: local counters aur har 100 ms–1 s mein Redis se sync. Thoda over-limit allow ho sakta hai; soft limits ke liye theek.

## Response: 429, Retry-After aur RateLimit headers

Limit cross hui toh client ko **saaf** batao, taaki achha client khud ruk jaaye.

- **Status `429 Too Many Requests`** (RFC 6585). `503 Service Unavailable` tab jab server khud overloaded hai (load shedding), client ki galti nahi.
- **`Retry-After`** header: kitne seconds baad try karo (ya HTTP date). Client ko andaaza nahi lagana padta.
- **Quota headers**: bahut APIs de-facto `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` bhejti hain (GitHub jaisi APIs inka variant). IETF mein standard `RateLimit-Policy` aur `RateLimit` header fields ka draft chal raha hai; draft ke versions ke saath format badla hai, toh exact syntax current draft se check karo. Concept same: limit kya hai, kitna bacha, kab reset.

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 17
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1765440017

{"error":"rate_limited","message":"Limit of 100 requests per minute exceeded. Retry after 17 seconds."}
```

Successful responses pe bhi remaining headers bhejo, taaki client limit se pehle hi dheema ho jaaye.

**Client side discipline**: 429 aaye toh `Retry-After` maano; woh nahi hai toh exponential backoff with jitter ([hld-21](#/topic/hld-21)). Bina jitter ke saare clients ek saath retry karenge aur dobara 429 (thundering herd).

### Kuch policy decisions

- **Rejected requests count hon ya nahi?** Token bucket mein reject pe token nahi kat-ta, toh client ruk gaya toh jaldi recover. Sliding log mein rejected bhi log kiye toh lagatar spam karne wala kabhi unblock nahi hoga (kabhi yahi chahiye, jaise brute-force pe).
- **Hard vs soft limits**: soft limit cross pe sirf log / alert / header warning, hard pe 429. Naya limit lagaate waqt pehle **shadow mode** (sirf log karo, block mat karo) chalao, dekho kaun kaun se legit customers atkenge, phir enforce.
- **Allowlist**: internal services, health checks, aur payment webhooks ko public limits se alag rakho.
- **Reject vs queue**: user-facing sync APIs mein reject (429) better; background jobs mein queue karke delay karna (leaky bucket) better.

## Fail-open vs fail-closed

Redis (ya rate limit service) down ho gaya. Ab kya? Do philosophies:

| | Fail-open | Fail-closed |
|---|---|---|
| Matlab | Limiter fail → request **allow** | Limiter fail → request **reject** |
| Risk | Us dauraan koi protection nahi; abuse ya overload ho sakta hai | Limiter ki problem poori API ka outage ban jaati hai |
| Kab | Zyada tar general API limits (fairness, plans): availability zyada important | Security-critical limits: login brute force, OTP send (paisa + abuse), paid third-party calls jinka bill phat sakta hai |

Practical middle path:

- **Fallback to local limiter**: Redis down hai toh har instance ek conservative local token bucket pe chale (limit/N). Na poora khula, na poora band.
- **Tight timeout** on the Redis call (jaise 5–20 ms). Rate limiter khud latency ka source nahi banna chahiye. Timeout pe policy (open/closed/local) lagao.
- **Circuit breaker** Redis call ke around ([hld-21](#/topic/hld-21)), taaki down Redis pe har request timeout ka wait na kare.
- Metrics: kitni baar fail-open hua, alert lagao.

::: warn
Rate limiter tumhare har request ke critical path pe hai. Agar woh ek Redis pe depend karta hai aur Redis ki latency badhi, toh **poori API** slow. Isliye: Redis HA (replicas, failover), chhote timeouts, explicit fail-open/closed policy, aur limiter ki apni latency ka dashboard. "Rate limiter ki wajah se outage" ek real incident category hai.
:::

## Java / Spring ecosystem mein

| Tool | Algorithm | Scope | Note |
|---|---|---|---|
| Bucket4j | Token bucket | Local ya distributed (Redis, Hazelcast, JCache) | Java mein sabse popular dedicated library |
| Resilience4j RateLimiter | N permits per refresh period (fixed-window jaisa) | Local (per JVM) | Calls ko wait bhi kara sakta hai (`timeoutDuration`); [spring-14](#/topic/spring-14) |
| Guava RateLimiter | Smooth token-bucket style | Local | `acquire()` block karta hai; outbound throttling ke liye handy |
| Spring Cloud Gateway `RequestRateLimiter` | Token bucket in Redis (Lua) | Distributed | `replenishRate`, `burstCapacity`, `requestedTokens`, key resolver per user/IP |
| NGINX `limit_req` | Leaky bucket | Per NGINX instance (zone shared across workers) | `burst`, `nodelay` |
| Envoy | Local token bucket + external global rate limit service | Both | Service mesh mein common |
| Cloud gateways (AWS API Gateway, Kong, Apigee) | Mostly token bucket / windows | Managed | Usage plans, per API key quotas |

Spring Cloud Gateway config ka shape:

```yaml
spring:
  cloud:
    gateway:
      routes:
        - id: orders
          uri: lb://order-service
          predicates:
            - Path=/api/orders/**
          filters:
            - name: RequestRateLimiter
              args:
                redis-rate-limiter.replenishRate: 10     # tokens per second (R)
                redis-rate-limiter.burstCapacity: 20     # bucket size (C)
                redis-rate-limiter.requestedTokens: 1    # cost per request
                key-resolver: "#{@apiKeyResolver}"       # bean that extracts the API key
```

(Spring Boot ke naye versions mein gateway ke property prefixes thode badle hain; exact keys apne version ki docs se lo. Concept wahi rehta hai.)

## Interview angle

Rate limiting do tarah aata hai: (1) kisi bade design mein ek component ki tarah ("API gateway pe rate limiting"), aur (2) poora problem "Design a rate limiter" ([hld-d02](#/topic/hld-d02)). Component ke roop mein yeh checklist bolo:

1. **Kahan**: edge (per IP), gateway (per API key/plan), service (business limits), outbound.
2. **Key**: user id / API key; unauthenticated pe IP (NAT/CGNAT caveat); combination limits.
3. **Algorithm**: token bucket (rate + burst) default; reason ke saath.
4. **Distributed**: Redis, Lua for atomicity, TTL on keys, hash tags in cluster, server time.
5. **Response**: 429 + Retry-After + remaining headers; client backoff with jitter.
6. **Failure**: fail-open vs fail-closed per limit type; local fallback; tight timeouts.
7. **Ops**: shadow mode before enforcing, per-plan configs dynamic (config service, bina deploy ke), metrics: allowed/rejected per key, top offenders.

Common follow-ups:

- **"Fixed window mein problem kya hai?"** → Window boundary pe 2x burst; fix sliding window counter ya token bucket.
- **"Distributed mein race condition?"** → GET-then-SET race; atomic INCR ya Lua script.
- **"Redis down?"** → Policy batao: general limits fail-open with local fallback, login/OTP fail-closed.
- **"Limit change karni hai bina deploy?"** → Limits config store mein (DB / config service), gateway cache kare short TTL ke saath.
- **"Ek customer ko zyada limit chahiye?"** → Per-plan / per-key override table.
- **"Rate limiter khud bottleneck ban gaya?"** → Redis cluster sharding, local pre-check, token batching, two-tier limits.

::: interview
Achha closing: "Main token bucket per API key lagaunga, state Redis mein ek Lua script se atomic update, Redis server time ke saath, aur har key pe TTL. Gateway 429 ke saath Retry-After aur remaining headers bhejega. Redis ki call pe 10 ms timeout; general limits fail-open with local per-instance fallback, lekin login aur OTP limits fail-closed. Naye limits pehle shadow mode mein." Yeh ek paragraph poori depth dikhata hai.
:::

## Quick recap

- Rate limiting = per-client request rate control: abuse/brute force, fairness, downstream protection, cost, business tiers. Quota (monthly), throttling (slow down), load shedding (server overload), concurrency limit (in-flight) alag concepts hain.
- Layers: client SDK, edge/WAF (per IP), API gateway (per key/plan), service (business rules), outbound (third-party).
- Key: user/API key best; IP ke saath NAT/CGNAT aur IPv6 /64 dhyan; endpoint, tenant, global; combinations; weighted cost.
- **Fixed window**: simple, 1 counter, boundary pe 2x burst. **Sliding log**: exact, memory heavy. **Sliding window counter**: 2 counters, approx, smooth. **Token bucket**: rate R + burst C, lazy refill, default choice. **Leaky bucket**: constant output rate (queue), NGINX; GCRA meter variant.
- Distributed: local limits × N instances galat; Redis shared counters. Check-then-act race → atomic INCR / **Lua script**. INCR+EXPIRE ko Lua mein jodo. Redis `TIME`, key TTL, cluster hash tags.
- Scale: Redis Cluster, token batching, local + global two-tier.
- Response: **429**, `Retry-After`, limit/remaining/reset headers (IETF RateLimit headers abhi draft). Client: backoff + jitter. Shadow mode before enforcing.
- Fail-open (availability) vs fail-closed (security-critical); local fallback, tight timeout, circuit breaker.
- Java: Bucket4j, Resilience4j, Guava, Spring Cloud Gateway RequestRateLimiter; NGINX limit_req, Envoy.

::: card
@q Rate limiting kyun karte hain? Paanch wajah.
@a (1) Abuse aur attacks: brute force login, scraping, app-layer DDoS. (2) Fairness: ek noisy tenant baaki sabko slow na kare. (3) Downstream protection: service ki capacity se zyada traffic cascading failure laata hai. (4) Cost control: paid third-party / LLM calls. (5) Business tiers: free vs pro plans ki alag limits.
:::

::: card
@q Rate limiting, quota, throttling aur load shedding mein kya fark hai?
@a Rate limit: short window mein per-client request rate (100/min), zyada pe 429. Quota: lambi period ka total (10k/month). Throttling: aksar same, par kabhi reject ki jagah slow/queue karna. Load shedding: server khud overloaded hai toh requests giraana, client kaun hai isse farak nahi; rate limiting fairness hai, shedding self-protection.
:::

::: card
@q Rate limiting kin layers pe lagti hai?
@a Client SDK (self-throttle, sirf friendly clients), edge/CDN/WAF (per IP, bade floods origin se pehle roko), API gateway (per API key / user / plan, sabse common), service level (business rules jaise 5 OTP per hour per phone), aur outbound (third-party API ko apni allowed rate se zyada na bhejo).
:::

::: card
@q Per-IP rate limiting ki dikkatein kya hain?
@a NAT aur mobile CGNAT ke peeche saikdon-hazaron legit users ek IP share karte hain, toh galat block. Attackers ke paas botnets/proxies ke hazaron IPs, toh per-IP limit bypass. IPv6 mein ek user ke paas poora /64, toh prefix pe limit karo. Proxy ke peeche X-Forwarded-For sirf trusted proxies se maano. Isliye authenticated APIs pe user/API key better key hai.
:::

::: card
@q Fixed window counter ka boundary problem samjhao.
@a Limit 100/min. User 10:00:59 pe 100 requests bheje (pehli window mein allowed) aur 10:01:00 pe 100 aur (nayi window, counter reset, allowed). Do second mein 200, yaani limit ka 2x. Saath mein har window ke shuru mein sab clients ek saath reset hote hain. Fix: sliding window counter ya token bucket.
:::

::: card
@q Sliding window log aur sliding window counter mein trade-off?
@a Log har request ka timestamp rakhta hai (Redis sorted set): bilkul exact, par memory = limit jitne entries per key, bade limits aur bahut users pe mehenga. Counter sirf previous aur current window ke do counters rakhta hai aur estimate = previous × overlap fraction + current; memory sasti, boundary burst lagbhag khatam, par approximation (previous window ko evenly spread maanta hai). Scale pe counter, chhoti exact limits (login) pe log.
:::

::: card
@q Token bucket kaise kaam karta hai? Capacity aur refill rate ka matlab?
@a Bucket max C tokens rakhta hai aur R tokens/second se bharta hai; har request ek (ya cost jitne) token leti hai, token nahi toh reject. R = long-term average rate, C = max burst. Implementation lazy refill: har request pe tokens = min(C, tokens + elapsed × R); state sirf tokens aur last timestamp. Real clients bursty hote hain isliye yeh API limits ka default hai.
:::

::: card
@q Token bucket aur leaky bucket mein kya fark hai?
@a Token bucket bursts allow karta hai (C tak) aur average rate R enforce karta hai; requests turant serve hoti hain. Leaky bucket (queue form) requests ko queue mein rakhta hai aur constant rate se nikalta hai: output perfectly smooth, bursts ko delay milta hai, queue full pe reject. Meter form (GCRA) token bucket ka mirror hai. NGINX limit_req leaky bucket hai; API gateways aksar token bucket.
:::

::: card
@q Distributed rate limiting mein har instance ka local counter kyun kaafi nahi?
@a N gateway instances pe local limit L ho toh user effectively N × L tak kar sakta hai, kyunki LB requests baant-ta hai. L/N per instance tabhi sahi jab load perfectly even ho, aur instances scale hone pe N badalta hai. Isliye shared store (Redis) mein counter, ya local + global two-tier approach.
:::

::: card
@q Redis-based rate limiter mein race condition kya hai aur fix?
@a Check-then-act: do gateways ne ek saath GET kiya (99), dono ne limit se kam dekh ke allow kiya aur INCR kiya, 101 ho gaya. Fix: check aur update atomic karo: INCR pehle aur result compare karo, ya poora logic (refill, compare, write) Lua script mein, jise Redis atomically chalata hai. INCR + EXPIRE bhi alag commands hain; beech mein crash = key bina TTL ke, isliye dono Lua mein.
:::

::: card
@q Redis Lua token bucket mein clock aur TTL ka dhyan kyun?
@a Clock: har app server apna `now` bheje toh clock skew se refill galat; Redis ka TIME use karo taaki ek hi clock ho. TTL: har kabhi-aaye user ka bucket hamesha memory mein na rahe; bucket refill hone ke time ke baad key expire kar do, kyunki missing key = full bucket. Redis Cluster mein script ki saari keys ek slot mein honi chahiye, hash tags se.
:::

::: card
@q Rate limit hit hone pe API kya response de?
@a 429 Too Many Requests, Retry-After header (seconds ya date), aur limit/remaining/reset batane wale headers (de-facto X-RateLimit-*; IETF RateLimit header fields abhi draft hain). Body mein clear message. Successful responses pe bhi remaining headers taaki client pehle hi dheema ho. Server khud overloaded ho toh 503, 429 nahi.
:::

::: card
@q Fail-open vs fail-closed: rate limiter ka store down ho toh?
@a Fail-open: request allow; availability bachti hai par us dauraan protection nahi. Fail-closed: reject; protection bachti hai par limiter ki problem poori API ka outage ban jaati hai. General fairness/plan limits fail-open (local per-instance fallback ke saath), security/cost-critical limits (login brute force, OTP, paid APIs) fail-closed. Redis call pe tight timeout aur circuit breaker.
:::

::: card
@q Rate limiter khud bottleneck ban jaaye toh kya karoge?
@a Redis Cluster se keys shard karo; hot customer ke liye local pre-check ya token batching (ek baar mein 10 tokens lease karke locally kharch); two-tier: har instance pe generous local limiter jo floods Redis tak na jaane de, exact limit Redis pe; soft limits ke liye local counters ka periodic async sync. Tight timeouts aur limiter latency monitoring.
:::

::: card
@q Weighted / cost-based rate limiting kya hai?
@a Har request ko barabar ginne ke bajaye uski cost ke hisaab se tokens kaato: simple GET = 1, report export = 50, GraphQL query = complexity points, LLM API = tokens per minute. Token bucket mein yeh natural hai (tryAcquire(cost)). Isse mehenge endpoints ka abuse ruk-ta hai bina sasti calls ko block kiye.
:::

::: card
@q Naya rate limit production mein safely kaise roll out karoge?
@a Pehle shadow mode: limit evaluate karo, metrics/logs mein "would have rejected" likho, block mat karo. Dekho kaun se legit customers limit cross karte hain, limits ya per-customer overrides adjust karo, phir enforce. Limits config store mein rakho taaki bina deploy ke badal sakein, aur allowlist (internal services, webhooks) alag rakho.
:::

::: card
@q Rate limit aur concurrency limit mein kya fark hai? Kab concurrency limit better?
@a Rate limit requests per time ginta hai (100/s); concurrency limit ek waqt pe in-flight requests ginta hai (max 50). Agar downstream slow ho gaya toh 100/s ki rate pe bhi in-flight requests (aur threads, connections) badhte jaate hain; concurrency limit seedha resource exhaustion rokta hai. Slow/variable latency wale calls ke liye concurrency limit (bulkhead) zyada effective hai.
:::

::: card
@q Java mein rate limiting ke liye kaunse tools?
@a Bucket4j (token bucket, local ya Redis/JCache distributed), Resilience4j RateLimiter (per refresh period N permits, local), Guava RateLimiter (smooth, acquire() wait karata hai, outbound throttling), Spring Cloud Gateway RequestRateLimiter (Redis Lua token bucket with replenishRate, burstCapacity, requestedTokens aur key resolver). Infra level pe NGINX limit_req aur Envoy local/global rate limiting.
:::

::: quiz
@q Limit 100 requests/minute, fixed window counter. Worst case mein ek client 2 second mein kitni requests successfully bhej sakta hai?
@options
- 100
- 150
- 200
- 101
@answer 3
@explain Window ke aakhri second mein 100 aur agli window ke pehle second mein 100: dono windows mein limit ke andar, total 200. Yahi boundary problem hai.
:::

::: quiz
@q Token bucket: capacity 5, refill 1 token/second, bucket full hai. t=0 pe 7 requests aati hain, phir t=3s pe 4 requests. Kitni allow hongi total?
@options
- 5
- 8
- 9
- 11
@answer 2
@explain t=0 pe 5 allowed (bucket khaali), 2 reject. 3 second mein 3 tokens bane, toh t=3 pe 4 mein se 3 allowed. Total 5 + 3 = 8.
:::

::: quiz
@q Kaunsa algorithm per key sabse zyada memory leta hai?
@options
- Fixed window counter
- Sliding window counter
- Sliding window log
- Token bucket
@answer 3
@explain Sliding window log har request ka timestamp store karta hai, toh memory limit ke proportional hai. Baaki sab 1–2 numbers per key rakhte hain.
:::

::: quiz
@q Do gateway instances Redis se GET karte hain (count 99, limit 100), dono allow karke INCR karte hain. Is bug ka sahi fix?
@options
- Gateway instances ki sankhya 1 kar do
- Check aur update ko atomic banao: INCR ka result compare karo ya Lua script
- Redis ka TTL badha do
- Client side rate limiting lagao
@answer 2
@explain Yeh check-then-act race hai. Redis INCR atomic hai aur naya value lautaata hai; multi-step logic Lua script mein atomically chalta hai.
:::

::: quiz
@q Redis mein INCR aur phir alag EXPIRE command chalane mein kya risk hai?
@options
- INCR atomic nahi hai
- Beech mein client crash hua toh key bina TTL ke reh sakti hai aur user hamesha blocked
- EXPIRE counter ko reset kar deta hai
- Koi risk nahi
@answer 2
@explain Do alag commands ke beech failure se key ko expiry kabhi nahi milegi. Dono ko ek Lua script mein rakho.
:::

::: quiz
@q Real users page load pe 20 API calls ek saath bhejte hain, phir shaant rehte hain. Average limit 5 req/s chahiye. Sabse suitable algorithm?
@options
- Fixed window, 5 per second
- Token bucket with rate 5/s aur burst capacity ~20–30
- Leaky bucket queue with rate 5/s
- Sliding window log, 5 per second
@answer 2
@explain Token bucket controlled bursts allow karta hai aur average rate enforce karta hai. Leaky bucket burst ko delay karega (page slow), strict windows burst reject karenge.
:::

::: quiz
@q Rate limit exceed hone pe sabse sahi HTTP response kaunsa hai?
@options
- 403 Forbidden
- 429 Too Many Requests with Retry-After header
- 500 Internal Server Error
- 200 OK with error in body
@answer 2
@explain 429 specifically rate limiting ke liye hai, aur Retry-After client ko batata hai kab dobara try kare. 403 permission ke liye hai.
:::

::: quiz
@q Login brute-force protection wala rate limiter Redis down hone pe kaise behave kare?
@options
- Fail-open: sab login attempts allow
- Fail-closed ya conservative local fallback, kyunki yeh security-critical limit hai
- Server restart karo
- Limit hata do jab tak Redis wapas na aaye
@answer 2
@explain Security-critical limits pe fail-open matlab attacker ko khula maidan. Fail-closed ya strict local limiter better; general fairness limits fail-open ho sakte hain.
:::

::: quiz
@q 10 gateway instances hain, har ek pe local in-memory limiter 100 req/min per user. User ki effective limit kya hogi?
@options
- 100 req/min
- 10 req/min
- Lagbhag 1,000 req/min tak
- 0
@answer 3
@explain LB requests instances mein baant-ta hai aur har instance alag count karta hai, toh user har instance pe 100 tak, total ~1,000. Isliye shared Redis counter ya two-tier design.
:::

::: quiz
@q NGINX ka `limit_req` kaunsa algorithm use karta hai?
@options
- Sliding window log
- Leaky bucket
- Fixed window counter
- Random early drop
@answer 2
@explain NGINX limit_req leaky bucket hai; `burst` queue size hai aur `nodelay` burst ko turant serve karne deta hai.
:::
