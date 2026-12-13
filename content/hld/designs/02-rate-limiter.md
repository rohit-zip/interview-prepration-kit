# Design: Rate Limiter

"Design a rate limiter" do tarah se poocha jaata hai: kabhi algorithm pe focus (token bucket likho), kabhi **system** pe focus (hazaron gateway servers, ek shared limit, Redis down ho gaya toh?). Algorithms [hld-20](#/topic/hld-20) mein detail mein ho chuke hain: fixed window, sliding log, sliding window counter, token bucket, leaky bucket. Is chapter mein hum ek **distributed rate limiting service** banayenge jo API gateway pe baithti hai: rules kahan se aate hain, counters kahan rehte hain, 1 ms ke budget mein atomic check kaise hota hai, multiple regions mein limit kaise baant-te hain, aur jab limiter khud beemar ho toh API ko girne se kaise bachate hain.

## Problem and scope

Ek public API platform hai (socho ek payments ya messaging API, ya ek bada consumer app ka backend). Hume har client ke requests ko rules ke hisaab se limit karna hai, jaise "free tier: 100 requests/minute per API key", "login: 5 attempts/minute per IP", "OTP send: 3/hour per phone number". Limit cross hui toh `429 Too Many Requests` with headers jo client ko bataayein kab retry kare.

Clarifying questions (aur hamare assumed answers):

- **Kahan lagana hai: client, gateway, ya har service mein?** Server-side, API gateway layer pe, ek shared component. Services ke andar sirf concurrency limits / bulkheads ([hld-21](#/topic/hld-21)).
- **Client kaun hai: user id, API key, IP, tenant?** Rule pe depend karta hai. Ek request pe multiple rules lag sakte hain (per key + per IP + per endpoint).
- **Limit kitni accurate chahiye?** Approximate chalega (±5–10%), par abuse ko rokna pakka chahiye. Billing ke liye exact quota alag system hai.
- **Distributed?** Haan, gateway ke ~100+ instances, 3 regions. Limit global hai ("100/min" matlab sab instances milake).
- **Limiter down ho toh?** Default fail-open (API chalti rahe), sensitive endpoints pe fail-closed.
- **Rules kitni baar badalte hain?** Din mein kuch baar; badlaav 1 minute ke andar lagu ho jaaye.

## Requirements

### Functional

1. Har incoming request ke liye decide karo: allow ya reject (`429`).
2. Rules configurable: dimension (API key, user, IP, endpoint, tenant), limit, window, algorithm, action (reject, throttle, log-only).
3. Ek request pe multiple rules; koi bhi ek toota toh reject.
4. Response headers: limit, remaining, reset time, `Retry-After`.
5. Rules bina deploy ke update hon; "shadow mode" (sirf log, block nahi) naye rules test karne ke liye.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Added latency | p99 < 2–5 ms per request | Har API call pe lagta hai, budget tight |
| Throughput | ~10 lakh (1M) checks/s peak globally | Gateway ka poora traffic |
| Availability | Limiter ki failure API ko down na kare | Limiter protection hai, khud single point of failure nahi banna chahiye |
| Accuracy | Global limit ±10% ke andar | Exact counting ka cost (sync coordination) worth nahi |
| Rule propagation | < 1 minute | Abuse ke waqt turant rule lagana |
| Memory | Counters ka size active clients ke proportional | Crores keys ho sakti hain |

### Out of scope

- DDoS ka network-level (L3/L4) protection: wo CDN/WAF/scrubbing ka kaam hai, hum L7 pe hain.
- Billing-grade monthly quotas (exact, durable counters, ek alag metering pipeline).
- Algorithms ki derivation (dekho [hld-20](#/topic/hld-20)).

## Back-of-the-envelope estimates

| Quantity | Math / assumption | Result (approx) |
|---|---|---|
| Peak API traffic | assumption | 10 lakh (10^6) req/s globally |
| Rules checked per request | per key + per IP + per endpoint | ~3 |
| Redis round trips per request | saare rules ek Lua call mein | 1 |
| Redis ops/s | 10^6 | ~10 lakh script calls/s |
| One Redis shard capacity | chhote Lua scripts, pipelined | ~50K–100K calls/s (approx) |
| Shards needed (with headroom) | 10^6 / 50K × 1.5 | ~30 shards (+ replicas), 3 regions mein bant ke ~10 each |
| Active client keys (any minute) | assumption | ~1 crore (10^7) |
| Counter state per key per rule | key ~60 B + 2 counters + Redis overhead | ~150 B |
| Memory | 10^7 × 3 rules × 150 B | ~4.5 GB, replication ke saath ~9 GB |
| Rules | tiers × endpoints × overrides | thousands, < 10 MB, har gateway memory mein |

**Decisions**: memory chhota hai (GB), toh counters RAM mein (Redis) rahenge, disk-based DB ki zaroorat nahi. Bottleneck **ops/s aur latency** hai, memory nahi. Isliye: ek request = ek network round trip (Lua mein saare rules), Redis cluster sharded by client key, aur gateway pe local caching / batching jahan accuracy thodi kam karke round trips bachein. Rules itne chhote hain ki har gateway ke paas poori copy memory mein ho, check ke time rules service ko call nahi.

## API design

Limiter do shapes mein aa sakta hai: gateway ke andar **library/filter** (sabse kam latency), ya alag **rate-limit service** jise gateway gRPC se call kare (Envoy ka global rate limit service isi model pe hai). Hum library + shared Redis le rahe hain, par interface dono mein same hai.

**Internal check (agar alag service hai)**

```jsonc
// RPC: RateLimitService.Check
{
  "domain": "public-api",
  "descriptors": [
    { "apiKey": "ak_live_9f3e", "tier": "free" },
    { "ip": "203.0.113.24" },
    { "apiKey": "ak_live_9f3e", "endpoint": "POST /v1/messages" }
  ],
  "hitsAddend": 1
}
```

```json
{
  "overallCode": "OVER_LIMIT",
  "statuses": [
    { "code": "OK", "limit": 100, "remaining": 37, "resetSeconds": 23 },
    { "code": "OK", "limit": 1000, "remaining": 812, "resetSeconds": 23 },
    { "code": "OVER_LIMIT", "limit": 10, "remaining": 0, "resetSeconds": 41 }
  ]
}
```

**Client ko jo dikhta hai**

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 41
RateLimit-Policy: "per-endpoint";q=10;w=60
RateLimit: "per-endpoint";r=0;t=41

{ "error": "rate_limited", "message": "Too many requests to POST /v1/messages. Retry after 41 seconds." }
```

Successful responses pe bhi headers bhejo (`remaining`, `reset`) taaki achhe clients khud slow ho jaayein. Headers ke naam pe ek note: IETF HTTPAPI working group ek `RateLimit` / `RateLimit-Policy` header standard pe kaam kar raha hai (draft stage), jabki bahut si APIs abhi bhi purane `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` use karti hain. Interview mein dono ka zikr kaafi hai; `Retry-After` HTTP standard ka hissa hai.

**Rules admin API**

```http
PUT /admin/v1/rules/free-tier-per-key
Content-Type: application/json

{
  "match": { "tier": "free" },
  "key": ["apiKey"],
  "limit": 100,
  "windowSeconds": 60,
  "algorithm": "SLIDING_WINDOW_COUNTER",
  "mode": "ENFORCE",
  "failMode": "OPEN"
}
```

`mode: SHADOW` matlab sirf metric/log, block nahi. Har rule versioned hai; change audit log mein jaata hai.

## Data model

**Rules (source of truth)**: ek chhota relational DB (Postgres) ya Git-backed YAML config. Columns: `rule_id`, `version`, `match` (JSON: tier, endpoint pattern, method), `key_dimensions` (list), `limit`, `window_seconds`, `algorithm`, `mode`, `fail_mode`, `priority`, `updated_by`, `updated_at`. Volume chhota, consistency aur audit zaroori, isliye SQL.

**Counters (hot state)**: Redis Cluster, sab kuch in-memory, TTL ke saath.

| Algorithm | Redis key | Value | TTL |
|---|---|---|---|
| Sliding window counter | `rl:{ak_live_9f3e}:r17:29371820` (window index) | integer count | 2 × window |
| Token bucket | `rl:{ak_live_9f3e}:r21` | hash `{tokens, lastRefillMs}` | time to full refill |
| Sliding log (only for tiny limits like OTP) | `rl:{+9198xxxx}:r33` | sorted set of timestamps | window |

- `{...}` **hash tag** hai: Redis Cluster sirf curly braces ke andar wale part ko hash karta hai, toh ek client ki saari keys ek hi slot (ek hi shard) pe aati hain. Isi se ek Lua script us client ke saare rules ek saath atomically check kar sakti hai.
- Shard key = client identity: load apne aap clients mein bant jaata hai ([hld-11](#/topic/hld-11)). Ek bahut bada client (hot key) ka alag treatment neeche.
- Counters **durable nahi** hain. Redis restart pe counters reset = kuch seconds ke liye limits dheeli. Ye acceptable hai; isliye Redis persistence (AOF) bhi zaroori nahi.

## High-level design

```mermaid
flowchart LR
    C["Clients"] --> E["Edge: CDN / WAF"]
    E --> G["API gateway fleet (rate-limit filter + rules cache)"]
    G --> RC[("Redis Cluster: counters")]
    G --> S["Backend services"]
    RS["Rules service"] --> RDB[("Rules DB")]
    RS -->|"push / poll rules"| G
    G --> M["Metrics + decision logs"]
```

**Request path**

1. Request edge pe aati hai. WAF/CDN pehle hi IP-level volumetric attacks aur bad bots ko rok deta hai (sasta aur jaldi).
2. Gateway authenticate karta hai (API key → tenant, tier) aur in-memory rules table se **matching rules** nikalta hai (endpoint, tier, method).
3. Har rule ke liye key banti hai (`apiKey`, `ip`, `apiKey+endpoint`).
4. **Local pre-check** (optional): gateway ka in-memory limiter obvious abusers ko Redis tak jaane se pehle hi 429 de deta hai.
5. Ek **Lua script call** Redis ko: saare rules ke counters atomically check + increment. Script batata hai kaunsa rule tuta aur remaining/reset kya hai.
6. Sab OK → request backend ko forward, response mein `RateLimit` headers. Koi rule OVER_LIMIT → turant `429` with `Retry-After`; backend tak request jaati hi nahi.
7. Decision metrics async emit (rule id, allowed/blocked) dashboards aur alerts ke liye.

**Rules path**

1. Admin rule update karta hai (API ya Git PR) → rules DB mein naya version.
2. Rules service gateways ko push karta hai (long-poll / streaming, jaise xDS) ya gateways har 10–30 s poll karte hain (ETag ke saath, sirf change pe body).
3. Gateway naya rules table atomically swap karta hai (immutable snapshot, ek reference badla). Rules service down ho toh gateways last known rules pe chalte rahte hain.

## Deep dives

### 1. Algorithm choice: kaunsa aur kyun

[hld-20](#/topic/hld-20) ke algorithms ko system ki nazar se dekho: **memory per key, Redis ops per check, aur behaviour at boundaries**.

| Algorithm | State per key | Accuracy | Burst behaviour | Kab use karo |
|---|---|---|---|---|
| Fixed window counter | 1 integer | Window boundary pe 2x burst possible | Boundary pe double | Bahut sasta chahiye, rough limits |
| Sliding window log | Har request ka timestamp | Exact | Smooth | Chhoti limits (OTP 3/hour, login 5/min) |
| Sliding window counter | 2 integers | Approx (previous window ko evenly spread maanta hai) | Smooth | **Default general-purpose** |
| Token bucket | 2 numbers (tokens, last refill) | Exact for its model | Bucket size tak burst allowed | APIs jahan short bursts theek hain |
| Leaky bucket | Queue / rate | Output rate fixed | Burst ko queue/shape karta hai | Traffic shaping, background jobs |

**Choice**: default **sliding window counter** (memory 2 integers, simple INCR, boundary problem nahi), **token bucket** un tiers ke liye jahan "burst of 20, sustained 5/s" jaisa contract chahiye, aur **sliding log** sirf chhoti, security-sensitive limits (OTP, login) ke liye jahan exactness chahiye aur entries kam hain.

Sliding window counter ka formula: `estimated = prevCount × (1 − elapsedFractionOfCurrentWindow) + currCount`. Ek chhota in-memory version, manual clock ke saath (production mein yahi logic Redis Lua mein chalta hai):

```java run
import java.util.*;

// Sliding window counter: keeps only two counters per key (current and previous window)
// and weights the previous window by how much of it still overlaps the sliding window.
class SlidingWindowCounterLimiter {
    private final int limit;
    private final long windowMs;
    private final Map<String, long[]> state = new HashMap<>(); // key -> {windowStart, currCount, prevCount}

    SlidingWindowCounterLimiter(int limit, long windowMs) {
        this.limit = limit;
        this.windowMs = windowMs;
    }

    synchronized boolean tryAcquire(String key, long nowMs) {
        long windowStart = nowMs - (nowMs % windowMs);
        long[] s = state.computeIfAbsent(key, k -> new long[]{windowStart, 0, 0});
        if (s[0] != windowStart) {
            // Roll over: the old current window becomes previous only if it is the adjacent one.
            s[2] = (s[0] == windowStart - windowMs) ? s[1] : 0;
            s[1] = 0;
            s[0] = windowStart;
        }
        double elapsedFraction = (double) (nowMs - windowStart) / windowMs;
        double estimated = s[2] * (1.0 - elapsedFraction) + s[1];
        if (estimated + 1 > limit) return false;
        s[1]++;
        return true;
    }
}

class Main {
    public static void main(String[] args) {
        // 10 requests per 1000 ms window, driven by a manual clock.
        SlidingWindowCounterLimiter limiter = new SlidingWindowCounterLimiter(10, 1000);
        long[] times = {100, 200, 300, 400, 500, 600, 700, 800, 900, 950, 990,
                        1050, 1200, 1250, 1300, 1350, 1600, 2500, 3700};
        int allowed = 0, rejected = 0;
        StringBuilder trace = new StringBuilder();
        for (long t : times) {
            boolean ok = limiter.tryAcquire("user-42", t);
            if (ok) allowed++; else rejected++;
            trace.append(t).append(ok ? ":ok " : ":429 ");
        }
        System.out.println(trace.toString().trim());
        System.out.println("allowed=" + allowed + " rejected=" + rejected);
        // A different key has its own budget.
        System.out.println("user-7 at 990: " + limiter.tryAcquire("user-7", 990));
    }
}
```

```output
100:ok 200:ok 300:ok 400:ok 500:ok 600:ok 700:ok 800:ok 900:ok 950:ok 990:429 1050:429 1200:ok 1250:ok 1300:ok 1350:429 1600:ok 2500:ok 3700:ok
allowed=16 rejected=3
user-7 at 990: true
```

Trace padho: pehli window mein 10 requests ke baad 990 pe reject. Fixed window hota toh 1050 pe naya window shuru hote hi 10 aur allow ho jaate (boundary burst). Yahan 1050 pe previous window ka weight 0.95 × 10 = 9.5 hai, toh reject. 1200 pe weight 8 reh gaya, toh 2 slot khule. 3700 pe previous window (2000–2999) adjacent nahi thi, toh state saaf.

### 2. Redis + Lua: atomic check-and-increment

Naive tareeka: `GET count` → app mein compare → `INCR`. Do gateway instances same client ke liye ek saath `GET` karein (dono ko 99 dikhe), dono allow kar denge: limit 100 thi, 101 gaye. High concurrency pe ye leak bada ho jaata hai. Ye classic **check-then-act race** hai ([mt-05](#/topic/mt-05) wala check-then-act, bas distributed).

Options:

- **Sirf `INCR` + `EXPIRE`** (fixed window): `INCR` khud atomic hai, return value se decide karo. Simple, par fixed window ka boundary problem.
- **`MULTI/EXEC` transaction**: commands batch mein atomic chalte hain, par beech mein condition check nahi kar sakte (read ka result transaction ke andar use nahi hota).
- **Lua script (`EVAL` / `EVALSHA`)**: Redis script ko single-threaded, atomically chalata hai: script chalte waqt koi doosra command beech mein nahi aata. Read, compute, write sab ek step. **Ye choice hai.** Redis 7 se `FUNCTION` bhi hai (named, server pe stored scripts), same atomic guarantee.

Sliding window counter ka Lua sketch (ek rule; real script saare rules loop mein karti hai):

```lua
-- KEYS[1] = current window key, KEYS[2] = previous window key
-- ARGV[1] = limit, ARGV[2] = window ms, ARGV[3] = elapsed ms in current window
local curr = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local elapsed = tonumber(ARGV[3])
local estimated = prev * (1 - elapsed / window) + curr
if estimated + 1 > limit then
  return {0, math.floor(limit - estimated)}
end
redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], window * 2)
return {1, math.floor(limit - estimated - 1)}
```

Points jo interviewer sunna chahta hai:

- **Time kahan se?** Gateway clocks thode alag ho sakte hain. Script ke andar `redis.call('TIME')` use karo taaki ek shard pe ek hi clock ho (sab gateways ke liye consistent).
- **Redis Cluster**: script ki saari keys ek slot mein honi chahiye, warna `CROSSSLOT` error. Isliye keys mein hash tag `{clientId}`.
- **Script chhoti rakho**: Redis single-threaded hai; lambi script poore shard ko rok deti hai. Sliding log mein `ZREMRANGEBYSCORE` + `ZCARD` bhi chhote limits pe hi theek hai.
- **EVALSHA**: script ek baar load, phir sirf SHA bhejo, network bytes bachte hain.
- **Pipelining**: ek gateway instance ke concurrent checks ek connection pe pipeline karo; per-request alag TCP connection nahi.

::: interview
"Redis mein INCR karke check kar lenge" bolne ke baad interviewer poochhega: "Do servers ek saath check karein toh?" Jawab: INCR khud atomic hai, toh fixed window mein race nahi. Par sliding window / token bucket mein read-compute-write chahiye, toh Lua script, jo Redis mein atomically chalti hai. Saath mein hash tags bolo taaki Redis Cluster mein multi-key script chal sake.
:::

### 3. Rules configuration service

Rules ka kaam: "kis request pe kaunsi limits lagengi". Design points:

- **Matching**: rules ko gateway pe ek pre-compiled structure mein rakho: endpoint ke liye trie / map, tier ke liye map. Per request matching microseconds mein ho, regex loops nahi.
- **Precedence**: specific beats generic (API key override > tier rule > global default). Har rule ki `priority`.
- **Distribution**: push (streaming) ya poll with ETag. Gateways rules ka **last known good** snapshot disk pe bhi rakhein, taaki restart pe rules service down ho tab bhi limits lagein.
- **Safety**: naya rule pehle `SHADOW` mode mein ("kitne requests block hote?" metric dekho), phir `ENFORCE`. Galat rule (limit 0 by mistake) poori API band kar sakta hai, isliye validation (min limits, max blast radius) aur fast rollback (purana version).
- **Per-customer overrides**: enterprise customer ne 10x limit kharidi: override rule, API key match.
- **Hot reload without restart**: gateway mein rules ek immutable object hai; naya aaya toh ek `AtomicReference` swap ([mt-05](#/topic/mt-05)). In-flight requests purane snapshot se, naye naye se.

### 4. Multi-region aur local + global limits

Problem: limit "100/min per API key" global hai, par traffic 3 regions ke 100+ gateways pe aata hai. Har check pe ek central Redis (doosre continent mein) = 100–200 ms. Not acceptable.

Options:

| Approach | Kaise | Accuracy | Latency | Kab |
|---|---|---|---|---|
| Ek global Redis | Sab regions ek jagah check | Exact | Cross-region RTT har request pe | Kabhi nahi (latency) |
| Per-region Redis, limit split | Har region ko limit / N (ya traffic share ke hisaab se) | Client ek region mein ho toh achha; spread ho toh under-limit | Local | Simple default |
| Per-region Redis + async sync | Regions apne counts periodically (har 1–5 s) share karein, estimate = local + others' last known | ±sync interval ka error | Local | Global accuracy chahiye |
| Local in-memory + Redis | Gateway apni memory mein pehla filter, Redis second | Best latency | Local | Very high QPS |

**Choice**: per-region Redis Cluster. Client normally geo-DNS se ek hi region pe aata hai, toh us region ke counters lagbhag poori kahani hain. Global accuracy chahiye toh regions har kuch second mein apne per-key counts ek doosre ko bhejein (Kafka ya direct), aur check mein `local + remote_last_known` use ho. Error bounded hai (sync interval × rate).

**Local + global (two-tier) inside a region**: gateway ka local token bucket pehli line hai: koi client 10x limit pe hammer kar raha hai toh Redis tak bhi mat jaao. Aur extremely high-QPS clients ke liye **token leasing**: gateway Redis se ek baar mein 10–50 tokens "lease" kar leta hai aur unhe locally kharch karta hai. Redis calls 10–50x kam, cost ye ki limit ke paas thodi overshoot (har gateway ke paas bache lease tokens).

Ek aur trick: **consistent hashing se routing** (client key ko hamesha same gateway instance pe bhejo, [hld-12](#/topic/hld-12)). Tab local limiter hi lagbhag exact ho jaata hai. Cost: gateway instances ke beech load imbalance aur instance down hone pe remap.

### 5. Fail-open vs fail-closed, aur hot keys

Redis cluster slow ya down hai. Ab har request pe kya?

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant R as Redis
    participant S as Service
    C->>G: POST /v1/messages
    G->>R: EVALSHA check (timeout 5 ms)
    R--xG: timeout
    Note over G: Circuit breaker counts failure
    alt rule.failMode = OPEN
        G->>G: Local fallback limiter (coarse)
        G->>S: forward request
        S-->>C: 200 OK
    else rule.failMode = CLOSED (OTP, login)
        G-->>C: 503 or 429 with Retry-After
    end
```

- **Fail-open (default)**: limiter ek protection hai, product nahi. Redis ki dikkat ki wajah se poori API down karna = khud ka DoS. Fallback: gateway ka local limiter `limit / number_of_gateways` jaisa rough budget lagata hai, taaki full open bhi na ho.
- **Fail-closed**: jahan limit tootne ka nuksaan bada hai (OTP SMS ka paisa, brute-force login, payments). Wahan Redis na mile toh reject.
- **Tight timeout** (~5 ms) aur **circuit breaker** ([hld-21](#/topic/hld-21)): Redis slow hai toh har request 5 ms wait karke fallback pe na jaaye; breaker open hote hi seedha fallback, background mein health probe.
- **Hot keys**: ek bada customer 50K req/s bhej raha hai, uski saari keys ek shard pe (hash tag ki wajah se). Fixes: token leasing (upar), us customer ke counter ko N sub-keys mein split karo (`{ak}:0..{ak}:7`, har gateway ek random sub-key, limit / N each), ya usko local limiter + sticky routing se handle karo.

Aur limits ke bahar wale requests ko jaldi aur sasta reject karna bhi zaroori hai: 429 response chhota ho, logging sampled ho (har blocked request ka full log abuse ke waqt khud ek load ban jaata hai).

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Where to limit | Inside each service | At the API gateway (shared filter) | Gateway: ek jagah rules, backend tak abusive traffic jaata hi nahi; services mein sirf concurrency limits |
| Deployment | Separate rate-limit service (gRPC) | Library in gateway + shared Redis | Library: ek network hop kam; alag service tab jab many gateway types share karein |
| Default algorithm | Token bucket | Sliding window counter | Sliding window counter: 2 integers, no boundary burst; token bucket burst-friendly tiers ke liye |
| Atomicity | GET then SET from app | Lua script in Redis | Lua: read-compute-write atomic, ek round trip |
| Counter store | Durable DB | In-memory Redis, no persistence | Redis: sub-ms, counters ka loss sirf kuch seconds ki dheel |
| Multi-region | One global counter | Per-region counters (+ optional async sync) | Per-region: local latency, bounded error |
| On limiter failure | Fail-closed everywhere | Fail-open with local fallback, fail-closed per rule | Per-rule fail mode: API availability first, sensitive endpoints safe |
| Rule rollout | Directly enforce | Shadow mode first | Shadow: galat rule se poori API block hone ka risk khatam |

## Failures, bottlenecks and scaling

**10x pe (1 crore checks/s)**: Redis shards linearly badhao (client key se sharded hai, cross-shard kuch nahi). Usse pehle Redis calls ghatao: local first-tier limiter, token leasing, aur ek request ke saare rules ek script mein. Gateway CPU: rules matching precompiled rakho.

| Failure | Impact | Mitigation |
|---|---|---|
| Redis shard primary down | Us shard ke clients ke checks fail | Replica auto-failover (seconds); us dauraan fail-open with local limiter; counters ka thoda reset acceptable |
| Redis slow (big script, hot key) | Har request mein latency | 5 ms timeout + circuit breaker, slowlog alerts, hot key splitting |
| Rules service down | Rule updates ruk jaate hain | Gateways last known good snapshot pe chalte hain; disk pe cached rules |
| Bad rule pushed (limit 0) | Legit traffic block | Validation, shadow mode, blocked-rate alert per rule, one-click rollback |
| Clock skew between gateways | Window boundaries alag | Time Redis se (`TIME`), gateway clocks pe depend nahi |
| Region failover | Traffic doosre region mein, counters zero se | Ek window ke liye limits dheeli; acceptable, ya async-synced counters |
| Retry storms (clients 429 pe turant retry) | Load aur badhta hai | `Retry-After` header, docs mein exponential backoff with jitter, repeat offenders ko longer penalty |

**Monitoring** ([hld-22](#/topic/hld-22)): allowed vs blocked per rule (achanak spike = attack ya bad rule), limiter decision latency p99, Redis ops/s aur CPU per shard (hot shard detection), fail-open events count (kitni der limiter "andha" tha), rule propagation lag (rule version per gateway), top-N blocked clients.

## How to run this in a 45-minute interview

| Minutes | What you do |
|---|---|
| 0–5 | Clarify: kahan (gateway), kis cheez pe (key/IP/user), global ya local, accuracy, fail mode |
| 5–8 | Requirements + estimates: 1M checks/s, ~5 GB counters, latency budget few ms → Redis, one round trip |
| 8–14 | Algorithm choice table, ek choose karo (sliding window counter / token bucket), boundary problem explain |
| 14–20 | APIs: check interface, 429 + headers, rules admin. Data model: Redis keys with hash tags, rules DB |
| 20–27 | HLD: edge → gateway filter → Redis cluster, rules service push, request path walkthrough |
| 27–40 | Deep dives: Lua atomicity, multi-region / local + global, fail-open, hot keys |
| 40–45 | Failures, monitoring, follow-ups |

**L4 (SDE-2) answer**: algorithms ke trade-offs aur ek clear choice, Redis mein counters with TTL, race condition pehchaanna aur Lua / atomic INCR se solve karna, 429 + `Retry-After`, gateway pe placement.

**L5 answer**: per-rule fail-open/fail-closed with local fallback aur circuit breaker, multi-region accuracy vs latency ka explicit trade-off, token leasing / local tier se Redis load ghatana, hot key splitting, rules ka safe rollout (shadow mode, validation, rollback), aur limiter ko khud ka SPOF na banne dena.

**Common follow-ups**

- *"Ek user ke liye 'max 5 concurrent requests' kaise?"* Ye rate nahi, concurrency limit hai: Redis mein counter request start pe INCR, end pe DECR (TTL ke saath taaki crash pe leak na ho), ya per-instance semaphore.
- *"Limit cross karne pe reject ki jagah queue karna ho?"* Leaky bucket / queue-based throttling; sirf async ya background APIs ke liye, sync APIs pe latency badh jaati hai.
- *"Exact billing quota (1 lakh calls/month) bhi isi se?"* Nahi. Limiter approximate aur in-memory hai. Billing ke liye durable metering: gateway events → Kafka → aggregator → DB, aur limiter us aggregate se "quota exhausted" flag padhe.
- *"IP-based limits mein NAT ka kya?"* Ek office/mobile carrier ke hazaron users ek IP pe. IP limits generous rakho aur sirf unauthenticated endpoints pe; authenticated traffic pe user/API key se limit.
- *"DDoS se bachayega?"* Sirf L7 abuse se. Volumetric attacks CDN/WAF aur network layer pe rukte hain, gateway tak pahunchne se pehle.

## Quick recap

- Rate limiter ek system hai: rules (kya limit karna hai), counters (kitna hua), decision point (gateway), aur failure behaviour.
- Bottleneck memory nahi, ops/s aur latency hai: ek request = ek Redis round trip, saare rules ek Lua script mein.
- Default sliding window counter (2 integers, no boundary burst), token bucket for burst-friendly tiers, sliding log sirf chhoti security limits ke liye.
- Read-compute-write race ko Lua script atomically solve karti hai; Redis Cluster mein hash tags se ek client ki keys ek slot mein.
- Rules: SQL / Git source of truth, gateways ko push/poll, memory mein immutable snapshot, shadow mode pehle.
- Multi-region: per-region counters (optionally async-synced); local in-memory tier aur token leasing Redis load ghatate hain.
- Fail-open by default with local fallback, fail-closed for OTP/login/payments; tight timeouts + circuit breaker.
- 429 + `Retry-After` + remaining/reset headers; clients ko backoff with jitter sikhao.

::: card
@q Distributed rate limiter mein bottleneck kya hota hai: memory ya ops?
@a Ops/s aur latency. 1 crore active keys × ~150 B bhi sirf kuch GB hai. Par 10 lakh checks/s aur har check pe few-ms budget hai. Isliye ek request = ek Redis round trip (saare rules ek Lua script mein), Redis sharded by client key, aur local tier / token leasing se calls ghatao.
:::

::: card
@q Rate limiter mein GET-then-INCR race kya hai aur fix kya?
@a Do gateways same client ka count ek saath padhte hain (99), dono allow karte hain, limit 100 ki thi par 101 gaye. Fixed window mein sirf INCR ka return value use karo (INCR atomic hai). Sliding window / token bucket mein Lua script: Redis use single-threaded atomically chalata hai, read-compute-write ek step mein.
:::

::: card
@q Redis Cluster mein multi-key Lua script kaise chalate ho?
@a Script ki saari keys ek hi hash slot mein honi chahiye, warna CROSSSLOT error. Keys mein hash tag lagao, jaise rl:{apiKey}:rule17 aur rl:{apiKey}:rule21; Redis sirf {} ke andar wale part ko hash karta hai, toh ek client ki saari keys ek shard pe.
:::

::: card
@q Sliding window counter ka formula aur fayda?
@a estimated = prevCount × (1 − current window ka elapsed fraction) + currCount. Memory sirf 2 integers per key, fixed window jaisa boundary pe 2x burst nahi. Approximation: previous window ki requests ko evenly spread maanta hai, jo practically kaafi accurate hai.
:::

::: card
@q Limiter ka Redis down ho jaaye toh kya karoge?
@a Per-rule fail mode. Default fail-open: API chalti rahe, gateway ka local coarse limiter (limit / gateways) fallback. OTP, login, payments jaise endpoints fail-closed. Tight timeout (~5 ms) aur circuit breaker taaki har request wait na kare. Counters ka loss sirf kuch seconds ki dheel hai.
:::

::: card
@q Multi-region mein global limit kaise lagaoge?
@a Global single Redis har request pe cross-region latency deta hai, isliye nahi. Per-region Redis: limit regions mein split karo (traffic share ke hisaab se), ya regions har 1–5 s apne counts share karein aur check local + remote last-known pe ho. Error sync interval tak bounded hai, latency local.
:::

::: card
@q Token leasing kya hai?
@a Gateway har request pe Redis nahi jaata; ek baar mein 10–50 tokens lease karke locally kharch karta hai. Bahut high-QPS clients ke liye Redis calls 10–50x kam. Cost: limit ke paas thoda overshoot, kyunki har gateway ke paas bache tokens ho sakte hain.
:::

::: card
@q Rate limit rules ko safely kaise roll out karte ho?
@a Rules versioned DB / Git mein, gateways ko push ya ETag poll, memory mein immutable snapshot jo atomically swap hota hai. Naya rule pehle SHADOW mode (sirf metrics), phir ENFORCE. Validation (limit 0 jaise galat values block), per-rule blocked-rate alert aur one-click rollback.
:::

::: card
@q 429 response mein kya headers bhejoge?
@a Retry-After (HTTP standard, seconds ya date), aur limit/remaining/reset: purane X-RateLimit-Limit/Remaining/Reset, ya IETF draft ke RateLimit aur RateLimit-Policy headers. Success responses pe bhi remaining/reset bhejo taaki achhe clients khud slow hon, aur docs mein exponential backoff with jitter.
:::

::: card
@q Ek bada client hot key ban gaya hai (50K req/s ek shard pe). Kya karoge?
@a Uske counter ko N sub-keys mein split karo (har gateway random sub-key, limit / N each), token leasing se Redis calls kam karo, ya sticky routing + local limiter. Saath mein per-shard ops monitoring taaki hot shard jaldi pakda jaaye.
:::

::: card
@q Rate limiting aur DDoS protection mein kya fark hai?
@a Rate limiter L7 pe per-client fairness aur abuse control hai (API key, user, endpoint). Volumetric DDoS (L3/L4 floods) gateway tak aane se pehle CDN, WAF aur network scrubbing pe rukta hai. Gateway tak flood aa gaya toh limiter khud overload ho jaayega.
:::

::: quiz
@q Distributed rate limiter mein ek request pe 3 rules check karne hain. Sabse achha tareeka?
@options
- 3 alag Redis calls, sequentially
- Ek Lua script jo teeno rules atomically check aur increment kare (keys same hash slot mein)
- Teeno rules ke liye rules service ko call karo
- Counters app server ki local memory mein, koi sharing nahi
@answer 2
@explain Ek round trip, atomic decision. Hash tag se ek client ki saari keys ek slot mein rehti hain taaki Redis Cluster multi-key script chala sake. Sirf local memory se global limit lag hi nahi sakti.
:::

::: quiz
@q Fixed window counter ki main kamzori kya hai?
@options
- Memory bahut lagti hai
- Window boundary ke dono taraf burst se limit ka lagbhag double nikal sakta hai
- Atomic nahi ho sakta
- Redis mein implement nahi hota
@answer 2
@explain Window ke aakhri second mein 100 aur agle window ke pehle second mein 100: 2 second mein 200. Sliding window counter previous window ko weight deke ye boundary burst rokta hai.
:::

::: quiz
@q OTP-send endpoint pe limiter ka Redis down hai. Sahi behaviour?
@options
- Fail-open, saare requests allow
- Fail-closed: reject (429/503), kyunki limit tootne ka nuksaan (SMS cost, abuse) bada hai
- Request queue mein daal do jab tak Redis wapas na aaye
- Rules service se poochho
@answer 2
@explain Fail mode per rule hona chahiye. General API traffic pe fail-open (availability first), par OTP/login/payments jaise sensitive endpoints pe fail-closed.
:::

::: quiz
@q Redis Lua script use karne ka main reason kya hai?
@options
- Lua Java se tez hai
- Script atomically chalti hai, toh read-compute-write ke beech koi doosra client counter nahi badal sakta
- Isse Redis persistent ho jaata hai
- Isse cross-slot keys allow ho jaati hain
@answer 2
@explain Redis script ko ek unit ki tarah chalata hai, beech mein koi command interleave nahi hoti. Cross-slot keys tab bhi allowed nahi hain; hash tags chahiye.
:::

::: quiz
@q Global limit 100/min hai, traffic 3 regions mein. Low latency ke saath kaunsa approach sahi hai?
@options
- Har request pe ek central region ka Redis
- Per-region counters, limit split ya async-synced counts ke saath
- Har gateway apni memory mein 100/min
- Limit hata do
@answer 2
@explain Central Redis har request pe cross-region RTT deta hai. Har gateway ko poori limit dene se limit × gateways nikal jaayega. Per-region counters local latency dete hain aur error bounded rehta hai.
:::

::: quiz
@q Naya rate-limit rule production mein lagana hai, galat value se poori API band hone ka darr hai. Best practice?
@options
- Seedha ENFORCE karo, galat ho toh hotfix
- Pehle SHADOW mode mein chalao (sirf metrics), phir ENFORCE; validation aur rollback ready rakho
- Rules code mein hardcode karo
- Sirf weekend pe lagao
@answer 2
@explain Shadow mode batata hai kitna traffic block hota, bina kisi ko block kiye. Validation (jaise limit 0 reject) aur versioned rules se fast rollback.
:::

::: quiz
@q Mobile carrier ke NAT ki wajah se hazaron users ek IP se aa rahe hain. Rate limiting ka sahi design?
@options
- Sirf IP-based strict limits
- Authenticated traffic pe user/API key se limit, IP limits generous aur unauthenticated endpoints ke liye
- IP limits bilkul mat lagao
- Har IP ko alag region pe bhejo
@answer 2
@explain IP pe strict limit ek NAT ke peeche saare legit users ko block karegi. Identity (user, API key) behtar dimension hai; IP limits login/signup jaise unauthenticated paths ke liye generous rakho.
:::
