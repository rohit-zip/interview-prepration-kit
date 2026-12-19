# Design: LLM Gateway

Jab ek company mein do teams LLM use karti hain, toh har team apna client likh leti hai aur kaam chal jaata hai. Jab 40 teams ho jaati hain aur 200 features, toh wahi aazaadi bimari ban jaati hai: provider keys das repos mein, har team ne retries alag tareeke se likhe (kisi ne `retry-after` maana, kisi ne nahi), ek team ka batch job raat ko poori company ki provider rate limit kha jaata hai, mahine ke end mein lakhon dollar ka bill aata hai aur koi nahi bata sakta ki kis feature ne kitna kharcha kiya, aur provider down hua toh 200 features ek saath gire. **LLM gateway** iska ilaaj hai: ek internal platform jiske peeche saare providers aur models hain, aur aage ek hi API jise har feature bulata hai.

[mc-f11](#/topic/mc-f11) mein humne single-process LLM client banaya tha: error classification, retries with `retry-after`, per-user token budget, fallback model, response cache. Uska "scale follow-up" yahi tha. Yahan ek level upar jaate hain: **distributed, multi-tenant, many providers**. Mechanisms ka basic version wahan hai; yahan sawaal ye hai ki 10+ instances, Redis, 3 providers aur 200 tenants ke saath wahi cheezein kaise sahi rehti hain, aur gateway khud single point of failure na bane.

Ye design paanch cheezon ka owner hai: **routing, fallbacks, quotas, caching aur cost attribution** poori company ke liye. Baaki track ke designs (chat service [gsd-d01](#/topic/gsd-d01), support agent [gsd-d03](#/topic/gsd-d03), research assistant [gsd-d12](#/topic/gsd-d12)) apne HLD mein bas ek box banate hain: "LLM gateway". Wo box yahi hai.

## Problem and scope

**Tealcart** (invented, ek mid-size e-commerce company): 40 teams, ~200 AI features: support bot, review summaries, catalog enrichment (batch), seller tools, search query rewrites, internal coding tools. Teen hosted providers + ek self-hosted small-model pool.

Clarifying questions aur assumptions:

- **Kaun call karta hai?** Sirf internal services (server-side). Browser/mobile kabhi seedha nahi: keys aur policies gateway pe.
- **Traffic?** ~1 crore (10M) requests/day, interactive + batch. Average ~2,500 input / ~400 output tokens.
- **API shape?** Ek common shape: OpenAI-compatible chat API (industry ka de facto interface), plus provider-specific features ke liye ek "native pass-through" raasta.
- **Streaming?** Haan, pass-through, bina buffering ke.
- **Tenancy?** Har team/app/feature ki apni **virtual key**: budgets, allowed models, priority, logging policy usi pe.
- **Data?** Prompts mein customer data hai (orders, addresses). Logs redacted; kuch routes ka data India region se bahar nahi jaana chahiye.
- **Out of scope:** model training, prompt management UI (prompts feature teams ke code mein), guardrail models ka andar ka design ([gsd-d09](#/topic/gsd-d09)), self-hosted serving ka GPU design ([gsd-02](#/topic/gsd-02)).

**Kya gateway zaroori hai?** Do teams aur ek provider ho toh ek shared library ([mc-f11](#/topic/mc-f11) jaisi) kaafi hai: ek hop kam, ek service kam. Gateway tab jab: keys centralise karni hon, provider ki org-level rate limit teams mein baantni ho, cost team/feature tak attribute karni ho, aur provider/model badalna ek config change hona chahiye, 40 deploys nahi. **Risk tier:** platform. Gateway down = har AI feature down, aur har prompt (PII samet) isse guzarta hai. Human in the loop nahi; par route changes pe human review aur eval gate.

[gsd-01](#/topic/gsd-01) ke paanch sawaal, gateway ke nazariye se:

| Sawaal | Gateway mein matlab | Kahan |
|---|---|---|
| Quality | Gateway jawab judge nahi karta, par route/model switch ko safe banata hai: eval gate, shadow, canary | Deep dive 8 |
| Cost | Har dollar kisi team/feature ke naam; budgets; sasta route, caching, batch lane | Deep dives 3, 4, 7 |
| Latency | Gateway ka apna overhead p99 ~10–20 ms; streaming bina buffering; hedging sirf jahan sasta | Requirements, deep dives 2, 5 |
| Safety | Keys kabhi bahar nahi, egress control, redaction, data residency, guardrail hooks | Deep dive 6 |
| Fallbacks | Error classification, circuit breakers, retry budget, evaluated fallbacks | Deep dive 2 |

## Requirements

### Functional

1. **Ek API**, OpenAI-compatible request/response (chat, streaming, tools, JSON schema), kai providers ke peeche; adapters translation karte hain.
2. **Virtual keys** per team/app/feature: allowed aliases, budgets, priority class, logging policy; turant revoke.
3. **Routing by alias**: feature `chat-default` maangta hai, gateway tay karta hai ki kaunsa provider/model/version/region.
4. **Fallbacks aur retries**: `retry-after` ka respect, circuit breakers, sirf evaluated fallbacks.
5. **Quotas**: tokens per minute aur dollars per day/month per key; provider ki org-level limits ka global budget; priority classes (interactive > batch).
6. **Caching**: exact response cache (opt-in per route); provider prompt caching ko todna nahi.
7. **Streaming pass-through** with usage accounting; client disconnect pe upstream cancel.
8. **Observability + chargeback**: har request ka usage event (team, feature, model, tokens, cost, latency); dashboards; monthly chargeback; provider invoice se reconcile.
9. **Security**: provider keys secret manager mein, PII redaction in logs, audit log of admin changes, guardrail hooks (opt-in per route).

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Added latency | p99 ≤ ~10–20 ms (provider time ke alawa); pehla streamed byte bina delay | Gateway har AI feature ke raaste mein hai |
| Availability | ~99.95%, kisi bhi ek provider se zyada | Fallbacks ka poora point yahi hai; gateway khud SPOF na bane |
| Quota accuracy | Normal mein ek key apni limit se upar na jaaye (sirf galat input estimate ka chhota debt); Redis/partition failure mein overshoot bounded (≤ lease size × instances) | Provider org limit aur budget dono real paisa hain |
| Cost attribution | 100% spend kisi team/feature pe; monthly invoice se ~1% ke andar | Chargeback aur "kaunsa feature mehenga hai" |
| Quality safety | Har route change eval gate + gradual rollout se | Ek config change 200 features badal sakta hai |
| Security | Provider keys gateway ke bahar kabhi nahi; logs redacted; residency rules enforce | Saara customer data yahan se guzarta hai |
| Scalability | 10x traffic pe sirf instances badhein | Stateless design |

### Out of scope

- Feature teams ke prompts, evals ke datasets (eval platform [gsd-d08](#/topic/gsd-d08) ka kaam), guardrail models ka design.
- GPU capacity planning for the self-hosted pool ([gsd-02](#/topic/gsd-02)).

## Back-of-the-envelope estimates

Conventions [gsd-02](#/topic/gsd-02) wale: per second = per day / 10^5, peak 3x, illustrative prices (frontier $6 / $30, mid $3 / $15, small $0.20 / $1.00 per million input/output tokens).

| Quantity | Math | Result |
|---|---|---|
| Requests | 1 crore/day | **~100/s avg, ~300/s peak** (batch alag lane mein) |
| Tokens/day | 10^7 × (2,500 + 400) | **~2.9 × 10^10** (input 2.5 × 10^10, output 4 × 10^9) |
| Peak tokens/minute | 300 × 2,900 × 60 | **~5.2 crore (52M) TPM** (input ~45M, output ~7.2M) |
| Open upstream streams | 300/s × ~6 s (Little's law) | **~1,800** |
| Cost per request | small 2,500 × 0.2 + 400 × 1 = $0.0009; mid $0.0135; frontier $0.027 | blended (60/30/10 mix) **~$0.0073** |
| Cost/day | 10^7 × $0.0073 | **~$73,000/day, ~$2.2M/month** |
| Usage events | ~1 KB × 10^7 | ~10 GB/day (OLAP) |
| Logged bodies (opt-in routes, redacted) | ~30% × 10^7 × ~10 KB | ~30 GB/day; 30 din retention ≈ ~1 TB |
| Redis ops | ~5 per request (quota reserve + settle, rate check, cache get/set) × 300/s | ~1,500 ops/s peak |

Conclusions:

1. **QPS chhota hai** (300/s). Gateway ke instances load ke liye nahi, **availability** ke liye hain: 3 AZs × 2–3 instances. Ek instance hazaaron open streams rakh leta hai (async I/O ya virtual threads).
2. **Asli scarce resource tokens per minute hai**: 5.2 crore TPM teen providers ki org limits mein baantna hai. Isi liye quotas tokens mein, aur ek global per-provider budget.
3. **$2.2M/month** ka bill: agar 5% bhi galat team pe attribute hua toh $1 lakh/month ka jhagda. Cost attribution ek requirement hai, dashboard ki luxury nahi.
4. **Redis throughput koi issue nahi** (1,500 ops/s); issue latency aur availability hai: har request pe 2–3 Redis round trips p99 mein jud jaate hain, aur Redis down = sab down? Isliye local leases (deep dive 3).
5. Added latency budget: auth (local cache) ~0.1 ms, quota via local lease ~0.1 ms (lease refill pe Redis ~1 ms), cache lookup ~1–2 ms, translation ~0.5 ms, logging async (hot path se bahar). Guardrail hooks (50–300 ms) is budget mein nahi: woh route ke owner ka opt-in kharcha hai.

## API design

Callers ke liye OpenAI-compatible shape, model ki jagah **alias**:

```http
POST /v1/chat/completions
Authorization: Bearer vk_live_7Hq...          (virtual key: team, app, feature, budgets, allowed aliases)
X-Priority: interactive                        (interactive | batch)
X-Session-Id: conv_81                          (optional: sticky routing for prompt-cache hits)
Content-Type: application/json

{ "model": "chat-default", "stream": true, "max_tokens": 800,
  "messages": [{ "role": "system", "content": "You are Tealcart's help assistant." },
               { "role": "user", "content": "Mera order kab aayega?" }] }
```

Response (streaming) wahi SSE shape jo caller expect karta hai, plus gateway ke headers:

```text
HTTP/1.1 200 OK
content-type: text/event-stream
x-gateway-request-id: gw_9f12
x-gateway-route: chat-default@v14 -> prov-b/mid-2026-10 (fallback 1)
x-gateway-cache: MISS
x-ratelimit-remaining-tokens: 41200
```

Admin aur reporting APIs:

```http
POST /admin/keys                  { "team": "support", "feature": "order-bot", "aliases": ["chat-default"],
                                    "tpm": 200000, "monthlyUsd": 15000, "priority": "interactive" }
DELETE /admin/keys/{keyId}        -> revoked everywhere within seconds (config push)
PUT  /admin/routes/chat-default   { ...route v15... }  -> goes through review + eval gate, then canary
GET  /admin/usage?team=support&groupBy=feature,model&from=2026-12-01
POST /v1/batches                  -> provider batch APIs for offline jobs (cheaper, hours)
POST /native/{provider}/...       -> pass-through for provider-only features, same auth, quota, logging
```

Gateway ke apne errors typed hain, taaki caller sahi decision le:

| Status | `error.type` | Caller kya kare |
|---|---|---|
| 429 | `quota_exceeded` (key ki limit) + `retry-after` | Ruko, ya batch lane mein daalo |
| 503 | `no_healthy_target` + `retry-after` | Apna non-LLM raasta (degradation ladder ka aakhri rung) |
| 400 / 413 | provider ka ya gateway ka validation error | Bug fix karo; retry bekaar |
| 403 | `alias_not_allowed` / `key_revoked` | Config/permission theek karo |

::: note
**Current as of Dec 2026** (docs/ai-facts.md S45, F9, C1): OpenAI ka request shape de facto common interface hai aur saare popular gateways wahi bolte hain, par vendors ki apni compatibility layers second-class hain. Anthropic ki OpenAI-SDK layer "is primarily intended to test and compare model capabilities, and is not considered a long-term or production-ready solution" (function calling pe `strict` ignore hota hai, `reasoning_effort` ignore); Gemini ki layer abhi beta hai. OpenAI khud naye projects ke liye Chat Completions ki jagah Responses API recommend karta hai. Aur Anthropic API version `2026-10-21` ne `temperature`/`top_p`/`top_k` hata diye (bhejo toh 400). Isliye gateway ke **adapters native APIs** bolte hain aur translation (params drop/rename karna) gateway ki zimmedari hai, caller ki nahi.
:::

## Data model

| Store | Kya | Notes |
|---|---|---|
| Config store (Postgres + git) | virtual keys (hashed), routes (versioned), price table (versioned), guardrail policies | Instances ko push; instance "last known good" copy memory mein rakhta hai |
| Secrets manager | provider API keys | Runtime pe load, rotation; DB mein kabhi nahi |
| Redis (clustered, per region) | quota buckets, leases, open reservations, response cache, target cool-downs | Hot path; loss survive karna hai |
| Kafka | usage events, audit events | At-least-once; consumers `request_id` se dedupe |
| OLAP store (ClickHouse-type) | usage events for dashboards | Team/feature/model/day pe group-by |
| Ledger DB | daily cost per team/feature, invoice reconciliation | Finance ka source of truth |
| Log store | redacted bodies (opt-in routes), short retention, encrypted | Access audited |

```sql
CREATE TABLE virtual_keys (
  key_id        TEXT PRIMARY KEY,
  key_hash      TEXT NOT NULL,              -- store only a hash, like a password
  team          TEXT NOT NULL,
  app           TEXT NOT NULL,
  feature       TEXT NOT NULL,
  allowed_aliases TEXT[] NOT NULL,
  tpm_limit     BIGINT NOT NULL,            -- tokens per minute
  monthly_usd   NUMERIC(12,2),              -- budget, soft alert at 80%
  priority      TEXT NOT NULL,              -- interactive | batch
  log_bodies    BOOLEAN NOT NULL DEFAULT false,
  revoked_at    TIMESTAMPTZ
);

CREATE TABLE usage_events (                 -- one row per request, written via Kafka into OLAP
  request_id    TEXT, ts TIMESTAMPTZ, key_id TEXT, team TEXT, feature TEXT,
  alias         TEXT, route_version INT, target TEXT, model_version TEXT,
  input_tokens  INT, cached_input_tokens INT, cache_write_tokens INT,
  output_tokens INT, reasoning_tokens INT,
  cost_micros   BIGINT,                     -- exact money, from the versioned price table
  ttft_ms INT, duration_ms INT, status TEXT, error_kind TEXT,
  attempts INT, fallback_index INT, cache_hit BOOLEAN, usage_estimated BOOLEAN
);
```

Route ek versioned config document hai:

```jsonc
{
  "alias": "chat-default",
  "version": 14,
  "targets": [
    { "id": "prov-a/mid", "modelVersion": "mid-2026-10", "region": "in", "weight": 90 },
    { "id": "prov-a/mid-next", "modelVersion": "mid-2026-12", "region": "in", "weight": 10 } // canary
  ],
  "fallbacks": ["prov-b/mid", "self/small"],   // only targets evaluated for this alias
  "require": { "residency": "in", "capabilities": ["tools", "json_schema"], "maxInputTokens": 32000 },
  "retry": { "onSameTarget": 1, "on": ["5xx", "timeout"] },
  "cache": { "exact": false },
  "stickyBy": "X-Session-Id"
}
```

## High-level design

```mermaid
flowchart LR
    S["Feature services"] --> LB["Load balancer"]
    LB --> GW["Gateway instances: auth, quota, cache, router, adapters"]
    CFG[("Config: keys, routes, prices")] --> GW
    SEC[("Secrets manager")] --> GW
    GW --> R[("Redis: quotas, leases, cache")]
    GW --> HK["Guardrail hooks (opt-in)"]
    GW --> PA["Provider A"]
    GW --> PB["Provider B"]
    GW --> SH["Self-hosted small pool"]
    GW --> K[["Usage events (Kafka)"]]
    K --> OL[("OLAP dashboards")]
    K --> LD[("Cost ledger")]
    EV["Eval and shadow runner"] --> GW
```

**Request path (ek instance ke andar, sab in-memory jahan ho sake):**

1. **Auth**: virtual key ka hash local cache mein (config push se), revoked? alias allowed?
2. **Policy**: priority class, residency/capability rules se candidate targets.
3. **Quota**: key ki token bucket se worst case reserve (local lease se), dollar budget check, provider ka global budget.
4. **Cache** (sirf opt-in routes): exact key banao, hit pe seedha jawab (stream bhi kar sakte ho).
5. **Pre-hooks** (opt-in): PII/injection checks.
6. **Router**: alias → weighted target (canary), cool-down aur breaker wale targets skip, sticky routing.
7. **Adapter**: common shape → provider ka native request; stream ko wapas common shape mein, bytes aate hi forward.
8. **Fallback loop**: error classify → retry (budget mein) / next target / fail fast (deep dive 2).
9. **Settle**: final usage se quota settle, cost price table se, usage event Kafka pe (async), trace span.

Gateway **stateless** hai: har state Redis, config store ya Kafka mein, toh koi bhi instance koi bhi request le sakta hai, aur instance marna sirf uske in-flight streams ka nuksaan hai.

## Deep dives

### 1. Routing: aliases, rules, canaries, sticky routing

**Alias kyun:** feature code mein `model: "chat-default"` likha hai, `mid-2026-10` nahi. Model upgrade, provider switch, ya outage ke liye permanent fallback, sab ek route change hai, 40 teams ke deploys nahi. Alias hamesha ek **exact model version** pe resolve hota hai, provider ka "latest" kabhi nahi (warna provider chupchaap model badal de aur tumhare 200 features ka behaviour badal jaaye).

**Rules (filter, phir choose):**

| Rule | Example |
|---|---|
| Capability | tools, JSON schema, vision, context length: request mein tools hain toh sirf tool-capable targets |
| Residency / contract | `residency: in` routes ka data sirf India-region deployments pe; zero-retention contract wale providers sensitive features ke liye |
| Cost | Alias ke liye evaluated targets mein sabse sasta (quality bar pass karne wala) |
| Latency | Observed TTFT p95 ke hisaab se interactive routes ka order |
| Tenant policy | Kuch teams ko frontier models allowed hi nahi (budget) |

**Weighted / A-B routing:** canary ke liye 90/10 weights. Assignment `hash(session or request id)` se, taaki ek conversation beech mein model na badle.

**Sticky routing for prompt-cache hits:** provider ka prompt cache aam taur pe ek organization aur deployment/region ke andar hi kaam aata hai (exact scope har provider ke docs mein dekho). Ek conversation ke turns agar alag targets pe gaye toh har turn cache miss: input poore daam pe aur TTFT zyada. Isliye `X-Session-Id` (ya prefix ka hash) pe consistent hashing ([hld-12](#/topic/hld-12)) se same target, jab tak woh healthy hai. Self-hosted pool pe bhi yahi: request ko us replica pe bhejo jiske KV cache mein ye prefix pehle se hai (prefix-aware routing).

**Native pass-through:** kuch features ko provider-specific cheezein chahiye (citations blocks, thinking controls, cache breakpoints). Unhe `/native/{provider}` raasta do, jahan translation nahi hota, par auth, quota, logging, cost wahi. Common API ko lowest common denominator mat banao, aur na hi har provider feature uspe thopo.

### 2. Fallbacks aur health: error classification, breakers, retry budgets

Fallback ka pehla kadam **error ko sahi naam dena** hai ([aie-05](#/topic/aie-05), [mc-f11](#/topic/mc-f11)):

| Signal | Matlab | Gateway kya kare |
|---|---|---|
| 400 / 413 / 422 | Caller ki request galat ya bahut badi | Retry nahi, fallback nahi; caller ko as-is |
| 401 / 403 from provider | **Hamari** provider key ya permission tooti | Caller ki galti nahi: fallback provider, on-call ko page |
| 429 with `retry-after` | Provider rate limit | Target ko `retry-after` tak **sabke liye** cool-down, abhi evaluated fallback; quota team ko signal (humne oversubscribe kiya) |
| 429 without `retry-after` | Aksar org ka spend cap (woh kabhi `retry-after` nahi deta); error body se confirm karo | Lambi outage maano (lamba default cool-down); spend cap ho toh finance alert |
| 529 / 503 overloaded | Provider ke paas capacity nahi | Same target pe retry nahi (load mat badhao), fallback; breaker gine |
| 500 / 502 / 504, timeout before first byte | Transient | Ek retry (budget ho toh), phir fallback; breaker gine |
| Error mid-stream (bytes ja chuke) | Transparent retry possible nahi | Caller ko error event; chupke se naya stream jodna mana |

**Circuit breaker per target** ([hld-21](#/topic/hld-21)): lagatar health failures pe OPEN, waqt ke baad HALF_OPEN mein ek probe. 429 breaker ko nahi, **cool-down** ko feed karta hai: provider ne khud bata diya kab wapas aana hai. Breaker state per instance local rakhna theek hai (har instance khud seekh lega); cool-down Redis mein share karna achha hai, taaki 10 instances ek-ek karke 429 na khaayein.

**Retry budget:** retries ek multiplier hain. SDK 3 retry, gateway 3, caller 3 = ek request 27 calls, aur outage ke waqt provider pe hamla. Rules: gateway ke andar SDK retries band; gateway ke retries **total requests ke ~10–20%** tak (token bucket of retries, [hld-21](#/topic/hld-21)); callers ko bolo gateway ka 429/503 `retry-after` se pehle retry na karein.

**Hedged requests:** pehla byte p95 time tak na aaye toh doosre target pe doosri request, jo pehle jawab de woh jeete, doosri cancel. Tail latency girti hai, par hedged requests ka cost double (cancel karne se pehle input tokens bill ho chuke). Sirf chhoti, sasti, latency-critical calls pe (small model classification), aur hedge rate cap (~5%) ke saath.

**Fallback sirf evaluated targets pe.** `invoice-extract` ka output kisi aur model pe kabhi evaluate nahi hua, toh uska fallback chain mein small model nahi: galat extraction "available" hone se behtar hai ki feature apna non-LLM raasta le (manual queue). Fallback ka matlab "koi bhi model" nahi.

Neeche ek router demo: scripted fake targets (har call pe canned outcome), manual clock (seconds), per-target breaker (3 failures → 30 s OPEN), `retry-after` cool-down jo sab requests pe lagta hai, aur retry budget (har request +0.2, ek retry ka kharcha 1).

```java run
import java.util.*;

public class Main {
    enum Kind { OK, RATE_LIMITED, OVERLOADED, SERVER_ERROR, TIMEOUT, BAD_REQUEST }

    record Outcome(Kind kind, int retryAfterSec) {
        static Outcome of(Kind k) { return new Outcome(k, 0); }
        String label() {
            return switch (kind) {
                case OK -> "200 OK";
                case RATE_LIMITED -> retryAfterSec > 0 ? "429, retry-after " + retryAfterSec + "s" : "429, no retry-after";
                case OVERLOADED -> "529 overloaded";
                case SERVER_ERROR -> "500";
                case TIMEOUT -> "timeout";
                case BAD_REQUEST -> "400 invalid request";
            };
        }
    }

    /** Scripted fake provider deployment: returns canned outcomes in order. No network. */
    static final class FakeTarget {
        final String name;
        final Deque<Outcome> script;
        FakeTarget(String name, Outcome... outcomes) { this.name = name; this.script = new ArrayDeque<>(List.of(outcomes)); }
        Outcome call() { return script.poll(); }
    }

    enum State { CLOSED, OPEN, HALF_OPEN }

    /** Per-target breaker: opens after 3 health failures in a row, one probe after 30 s. */
    static final class Breaker {
        State state = State.CLOSED;
        int failures;
        long openUntil;
        boolean allows(long now) {
            if (state == State.OPEN && now >= openUntil) state = State.HALF_OPEN;   // let one probe through
            return state != State.OPEN;
        }
        String success() {
            String note = state == State.HALF_OPEN ? " (probe passed: breaker CLOSED)" : "";
            state = State.CLOSED;
            failures = 0;
            return note;
        }
        String failure(long now) {
            failures++;
            if (state == State.HALF_OPEN || failures >= 3) {
                state = State.OPEN;
                openUntil = now + 30;
                return " (breaker OPEN until t=" + openUntil + ")";
            }
            return " (failures in a row: " + failures + ")";
        }
    }

    static final Map<String, FakeTarget> targets = new LinkedHashMap<>();
    static final Map<String, Breaker> breakers = new HashMap<>();
    static final Map<String, Long> coolDownUntil = new HashMap<>();     // from retry-after, shared by all requests
    static final Map<String, List<String>> routes = new LinkedHashMap<>();
    static final Map<String, Integer> servedBy = new TreeMap<>();
    static double retryBudget = 0.5;                                     // +0.2 per request, a retry costs 1

    static void route(String id, long now, String alias) {
        retryBudget = Math.min(2.0, retryBudget + 0.2);
        System.out.printf(Locale.ROOT, "%s t=%d %s%n", id, now, alias);
        List<String> chain = routes.get(alias);
        for (int i = 0; i < chain.size(); i++) {
            String name = chain.get(i);
            Breaker br = breakers.get(name);
            if (coolDownUntil.getOrDefault(name, 0L) > now) {
                System.out.printf(Locale.ROOT, "   %-12s skipped: cooling down until t=%d%n", name, coolDownUntil.get(name));
                continue;
            }
            if (!br.allows(now)) {
                System.out.printf(Locale.ROOT, "   %-12s skipped: breaker OPEN%n", name);
                continue;
            }
            boolean retried = false;
            while (true) {
                Outcome o = targets.get(name).call();
                String note = "";
                switch (o.kind()) {
                    case OK -> {
                        System.out.printf(Locale.ROOT, "   %-12s %s%s%n", name, o.label(), br.success());
                        String how = i == 0 ? "" : " (fallback " + i + ")";
                        System.out.printf(Locale.ROOT, "   => served by %s%s%n", name, how);
                        servedBy.merge(name, 1, Integer::sum);
                        return;
                    }
                    case BAD_REQUEST -> {
                        System.out.printf(Locale.ROOT, "   %-12s %s: caller's bug, no retry, no fallback%n", name, o.label());
                        System.out.println("   => failed fast (400 returned to the caller)");
                        servedBy.merge("failed", 1, Integer::sum);
                        return;
                    }
                    case RATE_LIMITED -> {
                        // no retry-after (a spend cap never sends one): assume a long outage, not "try again now"
                        long until = now + (o.retryAfterSec() > 0 ? o.retryAfterSec() : 300);
                        coolDownUntil.put(name, until);
                        System.out.printf(Locale.ROOT, "   %-12s %s: skip this target for everyone until t=%d%n",
                                name, o.label(), until);
                    }
                    case OVERLOADED, SERVER_ERROR, TIMEOUT -> note = br.failure(now);
                }
                if (o.kind() == Kind.RATE_LIMITED) break;
                boolean canRetry = !retried && o.kind() != Kind.OVERLOADED && br.state == State.CLOSED && retryBudget >= 1.0;
                String next = canRetry ? "retry once, same target"
                        : o.kind() == Kind.OVERLOADED ? "overloaded, don't add load, move on"
                        : retried ? "retried once already, move on"
                        : br.state != State.CLOSED ? "breaker just opened, move on"
                        : "retry budget empty, move on";
                System.out.printf(Locale.ROOT, "   %-12s %s%s -> %s%n", name, o.label(), note, next);
                if (!canRetry) break;
                retryBudget -= 1.0;
                retried = true;
            }
        }
        System.out.println("   => failed: no target left (the feature uses its own non-LLM path)");
        servedBy.merge("failed", 1, Integer::sum);
    }

    public static void main(String[] args) {
        Outcome ok = Outcome.of(Kind.OK), e500 = Outcome.of(Kind.SERVER_ERROR);
        targets.put("prov-a/mid", new FakeTarget("prov-a/mid", ok, new Outcome(Kind.RATE_LIMITED, 20), e500, e500,
                Outcome.of(Kind.TIMEOUT), ok, Outcome.of(Kind.BAD_REQUEST)));
        targets.put("prov-b/mid", new FakeTarget("prov-b/mid", ok, ok, ok, ok, e500, Outcome.of(Kind.OVERLOADED)));
        targets.put("self/small", new FakeTarget("self/small", ok));
        for (String t : targets.keySet()) breakers.put(t, new Breaker());
        routes.put("chat-default", List.of("prov-a/mid", "prov-b/mid", "self/small"));
        routes.put("invoice-extract", List.of("prov-a/mid", "prov-b/mid"));   // no small model: not evaluated for it

        route("r1", 0, "chat-default");
        route("r2", 1, "chat-default");
        route("r3", 2, "chat-default");
        route("r4", 22, "chat-default");
        route("r5", 23, "chat-default");
        route("r6", 24, "chat-default");
        route("r7", 25, "invoice-extract");
        route("r8", 54, "chat-default");
        route("r9", 55, "chat-default");
        System.out.println("served by: " + servedBy);
    }
}
```

```output
r1 t=0 chat-default
   prov-a/mid   200 OK
   => served by prov-a/mid
r2 t=1 chat-default
   prov-a/mid   429, retry-after 20s: skip this target for everyone until t=21
   prov-b/mid   200 OK
   => served by prov-b/mid (fallback 1)
r3 t=2 chat-default
   prov-a/mid   skipped: cooling down until t=21
   prov-b/mid   200 OK
   => served by prov-b/mid (fallback 1)
r4 t=22 chat-default
   prov-a/mid   500 (failures in a row: 1) -> retry once, same target
   prov-a/mid   500 (failures in a row: 2) -> retried once already, move on
   prov-b/mid   200 OK
   => served by prov-b/mid (fallback 1)
r5 t=23 chat-default
   prov-a/mid   timeout (breaker OPEN until t=53) -> breaker just opened, move on
   prov-b/mid   200 OK
   => served by prov-b/mid (fallback 1)
r6 t=24 chat-default
   prov-a/mid   skipped: breaker OPEN
   prov-b/mid   500 (failures in a row: 1) -> retry budget empty, move on
   self/small   200 OK
   => served by self/small (fallback 2)
r7 t=25 invoice-extract
   prov-a/mid   skipped: breaker OPEN
   prov-b/mid   529 overloaded (failures in a row: 2) -> overloaded, don't add load, move on
   => failed: no target left (the feature uses its own non-LLM path)
r8 t=54 chat-default
   prov-a/mid   200 OK (probe passed: breaker CLOSED)
   => served by prov-a/mid
r9 t=55 chat-default
   prov-a/mid   400 invalid request: caller's bug, no retry, no fallback
   => failed fast (400 returned to the caller)
served by: {failed=2, prov-a/mid=2, prov-b/mid=4, self/small=1}
```

Output padho:

- **r2/r3**: prov-a ne 429 + `retry-after 20` diya. Gateway ne us ek request ke liye wait nahi kiya, seedha prov-b pe bheja, **aur** prov-a ko t=21 tak sabke liye cool-down mein daal diya: r3 ne prov-a ko call hi nahi kiya. 429 ka jawab "aur zor se try karo" nahi hai.
- **r4/r5**: do 500 (ek retry budget se) aur ek timeout = teen lagatar failures, breaker OPEN t=53 tak. r5 ka retry isliye nahi hua kyunki breaker abhi khula: khule breaker wale target pe retry matlab apni hi rule todna.
- **r6**: budget khatam (0.5 + 4 × 0.2 = 1.3, r4 ke retry ne 1 kharch kiya, phir r5, r6 ke +0.2 se 0.7): prov-b ka 500 retry nahi hua, chain aage badhi aur `self/small` ne serve kiya. Outage ke waqt retries limited rehte hain, yahi retry storm ka ilaaj hai.
- **r7**: `invoice-extract` ki chain mein small model hai hi nahi. prov-a OPEN, prov-b 529 (overloaded pe same target retry nahi): typed failure, aur feature apna non-LLM raasta leta hai. Ye bug nahi, design hai.
- **r8**: t=54 pe HALF_OPEN, ek probe pass, breaker CLOSED. **r9**: 400 pe na retry, na fallback, breaker bhi nahi gina: caller ki galti provider ki health nahi hai.

Production mein: HALF_OPEN mein sirf ek in-flight probe (flag; demo sequential hai isliye flag nahi), aur probe ka **har** outcome flag clear kare: 400, 429 ya client cancel bhi, warna breaker HALF_OPEN mein atak jaata hai aur target kabhi wapas nahi aata. Demo mein 400 wala probe breaker ko HALF_OPEN hi chhodta hai, toh agli request naya probe banti hai. `retry-after` ke bina 429 (spend cap kabhi nahi bhejta) pe demo 300 s ka cool-down lagata hai, "abhi phir try karo" nahi. Cool-downs Redis mein shared, aur har decision trace span mein (`attempts`, `fallback_index`).

::: note
**Current as of Dec 2026** (docs/ai-facts.md F4, F5): Anthropic ke error codes: 400 `invalid_request_error`, 401, 402 `billing_error`, 403, 404, 409, 413 `request_too_large`, 429 `rate_limit_error`, 500 `api_error`, 504 `timeout_error`, 529 `overloaded_error`; `x-should-retry: false` wala 500 retry mat karo. Rate limits RPM, ITPM (sirf uncached input) aur OTPM per model class, token bucket; 429 pe `retry-after` (seconds) aa sakta hai, par **spend-cap wala 429 kabhi `retry-after` nahi deta**. Headers `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` se gateway apna global budget sync kar sakta hai.
:::

### 3. Quotas: tokens, dollars, priority, distributed counters

**Kya limit hota hai:**

| Limit | Kiska | Kyun |
|---|---|---|
| Tokens per minute (token bucket) | har virtual key | Ek team ka spike baaki teams ki capacity na khaaye |
| Dollars per day/month | har key / team | Budget; 80% pe alert, 100% pe non-critical features block ya sasta alias |
| Concurrency (open streams) | har key | Slow streams connection pool na bharein |
| Global TPM per provider/model | poori company | Provider ki org limit humare 40 teams mein bant ti hai |
| Priority class | interactive vs batch | Batch ko bachi hui capacity aur batch API; crunch mein pehle batch rukta hai |

**Reserve, phir settle.** LLM request ka asli size end mein pata chalta hai (output tokens). Agar sirf "bacha hai?" check karke chhod do, toh 50 concurrent requests ek saath check pass karke limit 10x tod denge. Isliye admission pe **worst case reserve** (estimated input + `max_tokens`), stream ke end pe **asli usage se settle** (bacha refund, estimate kam tha toh extra charge), fail/cancel pe release. Single-process version [mc-f11](#/topic/mc-f11) Level 3 mein hai.

**Distributed:** 10 instances ek hi key ke liye. Seedha tareeka: har reserve/settle Redis mein ek Lua script (atomic check-and-decrement, [hld-d02](#/topic/hld-d02)). Do problems: har request pe Redis RTT, aur Redis down = sab down. Isliye **local leases**: instance Redis se key ki limit ka ek chhota tukda (jaise 5%) "lease" pe le leta hai, usse locally reserve/settle karta hai, kam ho toh aur leta hai, shutdown pe bacha lautata hai. Normal mein overshoot nahi hota (tukde Redis ke counter se ghat ke milte hain); keemat ye hai ki idle instance ke paas pada tukda doosre instance ke kaam nahi aata. Overshoot failure mein hota hai: Redis se kata hua instance apna tukda kharch karta rahe aur Redis use expire karke kisi aur ko de de. Isliye upper bound = lease size × instances, aur lease chhota rakho (hot keys ke liye adaptive). Lease ki expiry bhi hai: instance crash hua toh uska tukda kuch der mein wapas. Zinda instance apni lease heartbeat se renew karta rehta hai, taaki lambi stream ki reservation beech mein expire na ho; aur expiry ke baad koi late settle aaye toh refund nahi (tukda pehle hi wapas ja chuka), usage reconciliation mein.

**Redis down?** Interactive keys **fail-open** with conservative local limits (limit / instances), kuch minute tak, alert ke saath; dollar budgets mahine ke hain, kuch minute ka fail-open unhe nahi todta. Batch keys fail-closed (unhe rukna afford hai). Ye choice [hld-d02](#/topic/hld-d02) ke fail-open vs fail-closed wale reasoning se hi aati hai.

::: interview
"Support team ki key ki limit 2 lakh tokens/minute hai, aur 10 gateway instances hain. Limit sahi kaise lagaoge?" Strong answer: "Har request pe worst case reserve karunga, estimated input plus `max_tokens`, kyunki asli usage stream ke end pe pata chalta hai; settle pe bacha refund. Counter Redis mein hai, par har request pe Redis nahi: har instance limit ka chhota tukda lease pe leta hai aur locally kharch karta hai, toh overshoot lease size × instances tak bounded hai. Instance crash ho toh lease expire hoke wapas. Redis down ho toh interactive keys conservative local limits pe fail-open, batch fail-closed."
:::

Neeche ek virtual key ka quota demo: bucket tokens mein (capacity 10,000, refill 100 tokens/s), reserve worst case, settle with actual usage from the final streamed event, aur ek crashed instance ki lease expiry. Do keys hain taaki dikhe ki ek team ka batch burst doosri team ko nahi chhoota. Clock manual hai.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    /** Token bucket counted in LLM tokens, refilled continuously; time comes from a manual clock. */
    static final class TokenBucket {
        final long capacity, refillPerSec;
        long available, lastMs;
        TokenBucket(long capacity, long refillPerSec) {
            this.capacity = capacity; this.refillPerSec = refillPerSec; this.available = capacity;
        }
        void refill(long nowMs) {
            available = Math.min(capacity, available + (nowMs - lastMs) * refillPerSec / 1000);
            lastMs = nowMs;
        }
    }

    record VirtualKey(String name, String model, BigDecimal inPerMTok, BigDecimal outPerMTok, TokenBucket bucket) {}

    record Reservation(String requestId, VirtualKey key, long tokens, long leaseUntilMs) {}

    static final Map<String, Reservation> open = new LinkedHashMap<>();
    static final Map<String, BigDecimal> ledger = new TreeMap<>();     // key -> dollars, for chargeback
    static final BigDecimal MILLION = BigDecimal.valueOf(1_000_000);
    static final long LEASE_MS = 60_000;

    static void say(long nowMs, String text) { System.out.printf(Locale.ROOT, "t=%3ds  %s%n", nowMs / 1000, text); }

    /** Reserve the worst case up front: estimated input + max_tokens. */
    static void reserve(long now, String id, VirtualKey k, long estInput, long maxTokens) {
        TokenBucket b = k.bucket();
        b.refill(now);
        long need = estInput + maxTokens;
        if (need > b.capacity) {                               // can never fit: a retry-after would be a lie
            say(now, String.format(Locale.ROOT, "%s %-14s need %,6d > burst %,d -> 400, lower max_tokens", id, k.name(),
                    need, b.capacity));
            return;
        }
        if (b.available < need) {
            long retryAfter = (need - b.available + b.refillPerSec - 1) / b.refillPerSec;   // ceil
            say(now, String.format(Locale.ROOT, "%s %-14s need %,6d have %,6d -> 429, retry-after %ds", id, k.name(), need,
                    b.available, retryAfter));
            return;
        }
        b.available -= need;
        open.put(id, new Reservation(id, k, need, now + LEASE_MS));
        say(now, String.format(Locale.ROOT, "%s %-14s reserve %,6d -> left %,6d", id, k.name(), need, b.available));
    }

    /** Settle with the usage from the final streamed event: refund the unused part, or charge the overrun. */
    static void settle(long now, String id, long actualIn, long actualOut, String note) {
        Reservation r = open.remove(id);
        if (r == null) {                                       // duplicate, or the lease already gave it back
            say(now, id + " no open reservation: no refund (usage goes to reconciliation)");
            return;
        }
        TokenBucket b = r.key().bucket();
        b.refill(now);
        long diff = r.tokens() - (actualIn + actualOut);
        b.available = Math.min(b.capacity, b.available + diff);   // below zero = debt; never above capacity
        BigDecimal cost = r.key().inPerMTok().multiply(BigDecimal.valueOf(actualIn))
                .add(r.key().outPerMTok().multiply(BigDecimal.valueOf(actualOut)))
                .divide(MILLION, 6, RoundingMode.HALF_UP);
        ledger.merge(r.key().name(), cost, BigDecimal::add);
        say(now, String.format(Locale.ROOT, "%s %-14s used %,d+%,d (%s), %s %,d -> left %,d, cost $%s", id, r.key().name(),
                actualIn, actualOut, note, diff >= 0 ? "refund" : "charge extra", Math.abs(diff), b.available,
                cost.toPlainString()));
    }

    /** A gateway instance died mid-request: its lease runs out and the reservation goes back. */
    static void expireLeases(long now) {
        for (Iterator<Reservation> it = open.values().iterator(); it.hasNext(); ) {
            Reservation r = it.next();
            if (r.leaseUntilMs() > now) continue;
            it.remove();
            r.key().bucket().refill(now);
            r.key().bucket().available = Math.min(r.key().bucket().capacity, r.key().bucket().available + r.tokens());
            say(now, String.format(Locale.ROOT, "%s %-14s lease expired, released %,d -> left %,d (usage comes later from the "
                    + "provider log)", r.requestId(), r.key().name(), r.tokens(), r.key().bucket().available));
        }
    }

    public static void main(String[] args) {
        VirtualKey support = new VirtualKey("support-bot", "mid", new BigDecimal("3.00"), new BigDecimal("15.00"),
                new TokenBucket(10_000, 100));
        VirtualKey batch = new VirtualKey("catalog-batch", "small", new BigDecimal("0.20"), new BigDecimal("1.00"),
                new TokenBucket(50_000, 200));

        reserve(0, "r1", support, 1_200, 800);
        reserve(0, "r2", support, 3_000, 1_000);
        reserve(0, "r3", support, 4_500, 500);
        reserve(0, "r4", batch, 20_000, 2_000);              // another team's burst, separate bucket
        settle(2_000, "r1", 1_180, 230, "end_turn");
        reserve(3_000, "r3", support, 4_500, 500);            // retried too early
        settle(4_000, "r2", 3_000, 300, "client disconnected");
        reserve(5_000, "r3", support, 4_500, 500);
        settle(7_000, "r3", 4_700, 400, "input estimate was low");
        reserve(8_000, "r5", support, 600, 400);
        expireLeases(61_000);                                 // r4's gateway instance crashed at t=1s
        ledger.putIfAbsent(batch.name(), BigDecimal.ZERO.setScale(6));
        ledger.forEach((key, dollars) -> System.out.println("chargeback " + key + ": $" + dollars.toPlainString()));
    }
}
```

```output
t=  0s  r1 support-bot    reserve  2,000 -> left  8,000
t=  0s  r2 support-bot    reserve  4,000 -> left  4,000
t=  0s  r3 support-bot    need  5,000 have  4,000 -> 429, retry-after 10s
t=  0s  r4 catalog-batch  reserve 22,000 -> left 28,000
t=  2s  r1 support-bot    used 1,180+230 (end_turn), refund 590 -> left 4,790, cost $0.006990
t=  3s  r3 support-bot    need  5,000 have  4,890 -> 429, retry-after 2s
t=  4s  r2 support-bot    used 3,000+300 (client disconnected), refund 700 -> left 5,690, cost $0.013500
t=  5s  r3 support-bot    reserve  5,000 -> left    790
t=  7s  r3 support-bot    used 4,700+400 (input estimate was low), charge extra 100 -> left 890, cost $0.020100
t=  8s  r5 support-bot    need  1,000 have    990 -> 429, retry-after 1s
t= 61s  r4 catalog-batch  lease expired, released 22,000 -> left 50,000 (usage comes later from the provider log)
chargeback catalog-batch: $0.000000
chargeback support-bot: $0.040590
```

Numbers check karo:

- t=0: r1 aur r2 ne worst case (2,000 aur 4,000) reserve kiya, r3 ko 5,000 chahiye the par 4,000 bache: 429 with `retry-after` = ⌈1,000 / 100⌉ = 10 s. Usi second `catalog-batch` ka 22,000 ka burst apni bucket se gaya: support-bot pe asar zero.
- t=2: r1 ne asal mein 1,410 use kiye, 590 refund. Bucket: 4,000 + 200 (2 s refill) + 590 = 4,790. **Refund hi asli capacity wapas laata hai**: bina settle ke har request apna worst case hi ginti (r1: 2,000, jabki asli 1,410), toh key ki ~20–30% capacity bina wajah blocked rehti aur 429 jaldi aate.
- t=3: r3 jaldi retry kiya (10 s ki jagah 3 s): ab bhi 110 kam, `retry-after` 2 s. t=4 pe r2 ka client beech mein chala gaya: 300 output tokens hi bane, 700 refund.
- t=7: r3 ka input estimate 4,500 tha par asli 4,700 nikla: 100 **extra charge**. Estimate (chars/4 ya local tokenizer) galat ho sakta hai, provider ka usage final hai ([aie-05](#/topic/aie-05)).
- t=61: r4 wale instance ki 60 s lease khatam, 22,000 wapas (capacity pe cap). Asli usage, agar provider ne process kiya tha, provider ke usage logs/invoice se reconcile hoga.
- Chargeback BigDecimal mein: 0.006990 + 0.013500 + 0.020100 = $0.040590. Mid model ke rates pe: r1 = (1,180 × 3 + 230 × 15) / 10^6.
- Code mein teen guard aur hain jo is run mein trigger nahi hue: `need` bucket ki capacity se bada ho toh 400 (wahan `retry-after` jhooth hota, request kabhi fit nahi hogi); refund bucket ko capacity se upar nahi le jaata; aur jis request ki reservation open nahi (duplicate settle, ya lease pehle expire ho chuki) uspe refund nahi, warna wahi tokens do baar wapas milte.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S33, S34, S36, S37, S38, F10): priority classes ko provider ke service tiers pe map kar sakte ho, par tiers badal rahe hain. Batch APIs (Anthropic, OpenAI, Gemini) 50% off hain; OpenAI **Flex** wind down ho raha hai aur uski jagah Responses API background mode ki discounted windows (2 h window 30% off, 8 h window 40% off); "Priority processing" ka naam ab **Fast mode** hai (premium price); Anthropic Priority Tier ab nahi bechta, uska `speed: "fast"` output speed badhata hai, TTFT nahi; Gemini har model ko Standard / Batch / Flex / Priority mein price karta hai (Priority 1.8x). Guaranteed capacity ke liye provisioned throughput (Azure PTUs, Bedrock Model Units, Google ka fixed-term subscription).
:::

### 4. Caching: provider prompt cache, exact cache, semantic cache

Teen alag cheezein, teen alag rules:

**(a) Provider prompt caching ko mat todo.** Ye sabse bada aur sabse safe faida hai: cached input sasta aur TTFT kam ([aie-07](#/topic/aie-07)). Gateway isse teen tareekon se tod sakta hai: prompt ke shuru mein request id, timestamp ya "routed by gateway v3" jaisa text daalna; tool definitions ka order har request mein alag (map iteration); aur ek conversation ke turns alag targets pe bhejna. Ilaaj: prefix kabhi mutate nahi, tools deterministic order mein, sticky routing (deep dive 1), aur cost mein cache read/write tokens alag gino.

**(b) Exact response cache (gateway pe).** Same request → same stored jawab, model call hi nahi. Kab safe hai:

- Route ne **opt-in** kiya ho (FAQ bot, eval reruns, dev loops, batch jobs mein duplicate items).
- Sampling deterministic ho: temperature > 0 pe cache "ek sample freeze" kar deta hai. Aur temperature 0 bhi identical output ki guarantee nahi deta, toh cache "consistency" deta hai, "correctness" nahi.
- Key mein **scope** (tenant; personal data ho toh user, ya cache hi nahi), **resolved model version** (alias nahi: route badle toh purane jawab apne aap bekaar), sampling params, `max_tokens`, normalised system + messages + tools.
- TTL, aur prompt version key mein aa jaata hai kyunki system prompt key ka hissa hai.

**(c) Semantic cache** (milta-julta sawaal → purana jawab, embeddings se). Risky: "refund for EU orders" aur "refund for US orders" embedding mein paas hain par jawab alag; negation ("kab cancel **nahi** hota"), numbers, aur dates sab galat hit dete hain. Har miss pe embedding call ka extra latency + cost. Agar karo toh: per tenant scope, strict threshold, sirf low-risk routes, aur **false-hit rate eval** se napo ([hld-d30](#/topic/hld-d30) caching table).

Neeche exact-cache key ka demo: kaunsi requests ek entry share kar sakti hain aur kaunsi nahi.

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    record Msg(String role, String text) {}

    record ChatRequest(String id, String tenant, String userId, String modelVersion, double temperature,
                       int maxTokens, String system, List<Msg> messages, boolean personalData) {}

    record CachePolicy(boolean enabled, boolean allowSampled) {}

    static final Map<String, String> cache = new HashMap<>();   // key -> cached response (TTL omitted here)

    /** Collapse runs of whitespace and trim; do NOT lowercase, "US" and "us" can mean different things. */
    static String norm(String s) { return s.strip().replaceAll("\\s+", " "); }

    static String sha256(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d).substring(0, 12);    // shortened for printing
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    /** Returns the cache key, or a reason why this request must not use the shared cache. */
    static String keyOrReason(ChatRequest r, CachePolicy p) {
        if (!p.enabled()) return "no-cache: route did not opt in";
        if (r.temperature() > 0 && !p.allowSampled()) return "no-cache: sampled output, a cache would freeze one sample";
        String scope = r.personalData() ? r.tenant() + "/user/" + r.userId() : r.tenant();
        StringBuilder canonical = new StringBuilder()
                .append("scope=").append(scope)
                .append("|model=").append(r.modelVersion())          // the resolved version, never the alias
                .append("|t=").append(r.temperature())
                .append("|max=").append(r.maxTokens())
                .append("|sys=").append(norm(r.system()));
        for (Msg m : r.messages()) canonical.append("|").append(m.role()).append("=").append(norm(m.text()));
        return sha256(canonical.toString());
    }

    public static void main(String[] args) {
        String sys = "You are Tealcart's help assistant. Answer in 2 sentences.";
        CachePolicy faq = new CachePolicy(true, false);
        List<ChatRequest> reqs = List.of(
                new ChatRequest("q1", "help-faq", "u1", "mid-2026-10", 0, 200, sys,
                        List.of(new Msg("user", "How do I reset my UPI PIN?")), false),
                new ChatRequest("q2", "help-faq", "u2", "mid-2026-10", 0, 200, sys + "  ",
                        List.of(new Msg("user", "  How do I reset   my UPI PIN?\n")), false),
                new ChatRequest("q3", "help-faq", "u3", "mid-2026-12", 0, 200, sys,
                        List.of(new Msg("user", "How do I reset my UPI PIN?")), false),
                new ChatRequest("q4", "help-faq", "u4", "mid-2026-10", 0, 50, sys,
                        List.of(new Msg("user", "How do I reset my UPI PIN?")), false),
                new ChatRequest("q5", "help-faq", "u5", "mid-2026-10", 0.8, 200, sys,
                        List.of(new Msg("user", "Write a fun tagline for our sale")), false),
                new ChatRequest("q6", "help-faq", "u6", "mid-2026-10", 0, 200, sys,
                        List.of(new Msg("user", "Where is my order 4411?")), true),
                new ChatRequest("q7", "help-faq", "u7", "mid-2026-10", 0, 200, sys,
                        List.of(new Msg("user", "Where is my order 4411?")), true),
                new ChatRequest("q8", "seller-bot", "u8", "mid-2026-10", 0, 200, sys,
                        List.of(new Msg("user", "How do I reset my UPI PIN?")), false));

        for (ChatRequest r : reqs) {
            String k = keyOrReason(r, faq);
            if (k.startsWith("no-cache")) {
                System.out.printf(Locale.ROOT, "%s  %s%n", r.id(), k);
                continue;
            }
            boolean hit = cache.containsKey(k);
            if (!hit) cache.put(k, "answer for " + r.id());
            System.out.printf(Locale.ROOT, "%s  key %s  %s%n", r.id(), k, hit ? "HIT (" + cache.get(k) + ")" : "MISS -> call model, store");
        }
    }
}
```

```output
q1  key 758a30cfdf36  MISS -> call model, store
q2  key 758a30cfdf36  HIT (answer for q1)
q3  key d87a9a604356  MISS -> call model, store
q4  key 2074e2b45d41  MISS -> call model, store
q5  no-cache: sampled output, a cache would freeze one sample
q6  key f39ec80edfa2  MISS -> call model, store
q7  key 50c38ef96ba6  MISS -> call model, store
q8  key b37ebd1a4968  MISS -> call model, store
```

- **q2** mein extra spaces aur newline the, normalisation ke baad q1 jaisa: HIT. Lowercase nahi kiya, kyunki case kabhi kabhi matlab badalta hai.
- **q3** same sawaal, par route ab `mid-2026-12` pe resolve hota hai: naya key. Model badla toh purane jawab apne aap retire, koi manual invalidation nahi.
- **q4** mein `max_tokens` 50: jawab kat sakta hai, toh alag entry. **q5** temperature 0.8: cache mana (route ne sampled caching opt-in nahi kiya).
- **q6/q7**: same text "order 4411", par personal data, toh scope per user: u7 ko u6 ka cached jawab kabhi nahi milega. **q8** doosra tenant (seller-bot): alag key, chahe text same ho.

Demo mein canonical string `|` jod ke bani hai taaki padhna aasaan ho; production mein canonical JSON (sorted keys, tools samet) ka SHA-256 lo, taaki kisi message ke andar ka `|` do alag requests ko ek key na de de. Aur `personalData` yahan request ka flag hai; production mein ye route ki policy ho: default per-user scope, aur tenant-wide sharing sirf tab jab route owner declare kare ki prompt mein kisi user ka data nahi. Warna ek galat flag = cross-user leak, aur shared entry ka fast HIT bhi bata deta hai ki kisi aur ne wahi sawaal poochha tha (timing side channel).

::: note
**Current as of Dec 2026** (docs/ai-facts.md G1, G3, G4, S21, S43, S46, C2, C9): provider prompt caching ke rules alag hain (Anthropic writes 1.25x / 2x, reads 0.1x default; OpenAI GPT-5.6+ writes 1.25x / 2.5x, min 1,024 tokens; Gemini 4 implicit only, 4,096-token minimum, writes 1.25x from 12 Jan 2027). Cloudflare AI Gateway ka cache sirf **exact match** hai (default off, SHA-256 of the whole request, per-request `cf-aig-skip-cache` / `cf-aig-cache-ttl` headers); Redis LangCache semantic caching ka managed service hai par abhi **preview** mein. Self-hosted vLLM ka prefix cache per-request `cache_salt` leta hai taaki doosra tenant latency se andaza na laga sake ki kaunsa prefix cached hai (timing side channel). Aur determinism: Anthropic ke mutabiq temperature 0 ne kabhi identical output guarantee nahi kiya, aur Thinking Machines ke test mein 1,000 completions (temperature 0) se 80 alag outputs aaye (kernels batch-invariant nahi the: server load se batch size badalta hai aur numbers bhi).
:::

### 5. Streaming pass-through aur accounting

Rule: **bytes aate hi forward, side mein parse.** Gateway provider ka SSE stream padhta hai, har event caller ke shape mein translate karke turant flush karta hai (koi buffering nahi; proxies pe bhi response buffering band), aur saath saath parse karta hai: TTFT (pehla content event kab aaya), errors, aur **usage**.

- **Usage kahan se:** final events mein. Kuch providers ke `usage` counts **cumulative** hote hain (har update poora total), toh jodna galat hai, aakhri value lo ([aie-05](#/topic/aie-05)). Wahi number quota settle aur cost ke liye.
- **Client gaya:** caller ne connection kaata toh upstream bhi turant close (provider generation rokta hai). Final usage event shayad kabhi na aaye: tab forwarded output tokens ko gateway ke tokenizer se gino, usage event pe `usage_estimated = true`, aur invoice reconciliation mein yahi rows dekho.
- **Mid-stream error:** bytes ja chuke hain, toh doosre provider pe chupke se naya stream jodna mana (user ko do aadhe jawab ek saath). Caller ko error event, aur fallback sirf tab jab pehla byte nahi gaya.
- **Timeouts teen:** first byte (thinking models ke liye lamba), idle (events ke beech), total. Idle timeout heartbeat/comment events se reset hota hai; LB ka idle timeout gateway ke timeouts se bada.
- **Long connections aur deploys:** instance drain hone pe naye requests band, chalu streams ko khatam hone do (max drain time ke saath), phir band.

### 6. Security: keys, egress, redaction, residency, hooks

- **Provider keys** sirf secrets manager mein, gateway runtime pe padhe, rotation automated; repo, env files aur logs mein kabhi nahi. Teams ke paas sirf **virtual keys**: hashed storage, scoped (aliases, budgets, environment), turant revoke, per-key audit.
- **Egress control:** network policy se sirf gateway ke subnet ko provider endpoints tak raasta. Isse "shadow AI" (kisi team ne apni personal key se seedha call kar liya, bina logging/budget ke) technically band hota hai, sirf policy document se nahi.
- **Data residency aur retention:** route rules (`residency: in`) aur provider contracts (zero data retention jahan mile) per route; sensitive features ka traffic sirf unhi targets pe. Ye routing ka hard filter hai, preference nahi.
- **Logs:** default sirf metadata (tokens, latency, ids). Bodies sirf opt-in routes pe, PII redaction ke baad, encrypted, chhoti retention, access audited. Redaction tools sab nahi pakadte, toh "log hi mat karo" sabse safe default hai.
- **Guardrail hooks:** per route opt-in pre-hooks (PII detection, prompt-injection classifier) aur post-hooks (moderation) ([aie-18](#/topic/aie-18), [gsd-d09](#/topic/gsd-d09)). Gateway framework deta hai; policy aur latency budget route owner ka. Gateway ko "security boundary" mat samjho: injection ka asli ilaaj feature ke design mein hai ([aie-17](#/topic/aie-17)).
- **Audit:** har admin change (route v14 → v15, key create/revoke, budget change) kaun, kab, kyun; route changes PR se.
- **Supply chain:** gateway ke paas har provider ki key hai, toh woh sabse keemti target hai. Dependencies pin, artifacts verify, build pipeline ke tokens minimal ([ai-05](#/topic/ai-05) ka "config is code" lesson yahan bhi).

### 7. Observability aur cost attribution

Har request ek **usage event** (data model upar) aur ek trace span ([hld-22](#/topic/hld-22)): team, feature, key, alias, route version, target, exact model version, tokens (input, cached, cache write, output, reasoning), cost, TTFT, duration, attempts, fallback index, cache hit, status.

**Cost** = usage × **versioned price table** (provider/model/tier/effective date). Prices badlein toh naya version; purane events purane rate pe hi rehte hain. Daily ledger per team/feature; mahine ke end mein provider invoices se reconcile. Farak aksar yahan se: cache writes ka premium, failed-but-billed requests, estimated usage wale cancelled streams, rounding.

**Dashboards jo teams sach mein dekhti hain:** spend per day per feature, cost per request trend, **tokens per request trend** (ek deploy ne system prompt 2x kar diya, ye wahi pakadta hai), error rate by provider, fallback rate, cache hit ratio, TTFT p95 by alias.

**Alerts:** key ka spend 1 ghante mein normal se 5x (runaway agent loop, [aie-12](#/topic/aie-12)), budget 80%, provider error rate spike, fallback rate > X% (primary bimar hai), usage reconciliation gap.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S52): OpenTelemetry ke GenAI semantic conventions apni alag repo (`open-telemetry/semantic-conventions-genai`, v0.1.0, 21 Nov 2026) mein move ho gaye hain aur har signal abhi bhi **Status: Development** hai, toh naam badal sakte hain. Inference span `gen_ai.client.inference`, attributes jaise `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, `gen_ai.usage.reasoning.output_tokens`, `gen_ai.response.time_to_first_chunk`, `gen_ai.request.service_tier`; metrics `gen_ai.client.inference.duration`, `.time_to_first_chunk`. Gateway inhe emit kare toh har team ka observability tool same naam samjhega.
:::

### 8. Route switch karna: evals, shadow, canary

Ek route change = 200 features ka behaviour badalna. Isliye route config code ki tarah treat hota hai:

1. **PR + review**: route ka naya version git mein, owner team ka approval.
2. **Eval gate**: alias ke saath registered eval suites (feature teams ke golden sets, eval platform [gsd-d08](#/topic/gsd-d08) pe chalte hain) naye target pe; koi suite regress kare toh merge block. **Fallback targets bhi isi suite pe** evaluate hote hain: jo fallback eval nahi hua woh fallback nahi.
3. **Shadow**: gateway real traffic ka sample naye target pe bhi bhejta hai, jawab discard, sirf comparison log (extra cost: shadow sample ka bill; sampling se cap).
4. **Canary**: 1% → 10% → 100% weights, per-feature online metrics (error rate, latency, feature ke apne signals) ke saath; regression pe automatic rollback (pichhla route version ek click).
5. **Tokenizer check**: naya model same prompt ko zyada tokens mein tod sakta hai, toh "sasta model" ka claim usage events se verify.

::: interview
"Provider A ka naya model 30% sasta hai. Kal se `chat-default` us pe kar dein?" Strong answer: "Route change ek production change hai jo 60 features use karte hain. Main naya route version PR mein daalunga, `chat-default` ke saath registered eval suites naye model pe chalengi, aur kisi feature ka slice regress hua toh merge nahi hoga. Phir shadow traffic se cost aur tokens per request ka asli farak napunga, kyunki tokenizer alag ho sakta hai, phir 1% se canary, per-feature error rate aur latency pe automatic rollback. Fallback chain bhi re-evaluate karunga."
:::

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Where the logic lives | Shared library in each service ([mc-f11](#/topic/mc-f11)) | Central gateway service | **Gateway** at 40 teams: keys, global limits, attribution ek jagah; keemat ek hop + ek critical service |
| API shape | Har provider ka native API | OpenAI-compatible common API + native pass-through | **Common + pass-through**: zyada features portable, provider-only features phir bhi possible |
| Quota counters | Har request Redis Lua | Local leases from Redis | **Leases**: Redis RTT hot path se bahar, Redis outage survive; overshoot ≤ lease × instances |
| Redis down | Fail-closed | Fail-open with local limits | **Interactive fail-open (conservative), batch fail-closed** |
| Retries | Har layer retry kare | Sirf gateway, budget ke saath | **Gateway-only + retry budget**: retry storm se bachaav |
| Fallback chain | Koi bhi available model | Sirf evaluated targets per alias | **Evaluated only**: galat jawab dene wala "available" model outage se bura |
| Cache | Semantic cache sab pe | Exact cache opt-in, scoped | **Exact, opt-in**; semantic sirf low-risk + measured false hits |
| Hedging | Sab requests | Chhoti sasti latency-critical calls, capped | **Capped hedging**: cost double hota hai |
| Deployment | Ek global gateway | Per region, stateless, multi-AZ | **Per region**: residency, latency, blast radius |
| Build vs buy | Open-source/managed gateway (LiteLLM-type, Envoy-based, Kong, Portkey, Cloudflare) | Apna banana | **Buy/adopt pehle** agar requirements fit hon; khud banao jab residency, chargeback ya custom routing unme fit na ho. Dono mein supply-chain discipline zaroori |

::: note
**Current as of Dec 2026** (docs/ai-facts.md S40, S41, S42, S43, S44): **LiteLLM** (MIT outside `enterprise/`) OpenAI format mein 100+ LLMs, virtual keys, spend tracking aur load balancing deta hai, par 2026 mein do supply-chain compromises hue (24 Mar 2026: malicious 1.82.7 / 1.82.8 PyPI pe ~40 minute; 21 Oct 2026: chori hue GitHub token se release pipeline ne malicious 1.107.0 build, sign aur publish kiya). **Envoy AI Gateway ab "Agent Router"** hai (Agentic AI Foundation mein, 10 Sep; same code aur APIs, Apache-2.0), two-tier pattern ke saath. **Kong AI Gateway** (AI Proxy, AI Semantic Cache, AI Rate Limiting Advanced plugins), **Portkey** gateway (MIT; retries "up to 5 times", fallbacks on chosen error codes), **Cloudflare AI Gateway** (exact-match cache, fallbacks, analytics), aur **OpenRouter** (provider prices pe koi markup nahi, credit purchase pe 5.5% fee) managed/hosted options hain.
:::

## Failures, bottlenecks and scaling

**Gateway khud SPOF na bane:** stateless instances, har region mein 3 AZs, N+2 capacity; config "last known good" memory mein (config store down ho toh purane routes chalte rahein); Redis ke liye local leases + fail-open; LB health checks jo sirf "process zinda" nahi, "provider adapters + config loaded" dekhein; deploys canary + drain ke saath. Ek region gira toh callers doosre region ke gateway pe (residency allow kare tabhi).

| Failure | Impact | Recovery |
|---|---|---|
| Provider outage / 529 storm | Ek provider ke saare targets fail | Breakers open, evaluated fallbacks, retry budget se storm control |
| Provider 429 (humne oversubscribe kiya) | Rate-limited target | Cool-down by `retry-after`, global budget correct karo, batch lane pause |
| Provider key revoked/expired | 401 sab requests pe | Caller ki galti nahi: fallback provider, page on-call, key rotation runbook |
| Bad route config push | 200 features ka behaviour badla | Eval gate, canary, one-click rollback to pichhla version |
| Provider ne chupchaap model badla | Quality drift | Exact version pinning, per-alias eval runs on a schedule |
| Redis outage | Quotas/cache unavailable | Local leases, conservative fail-open, cache bypass |
| Runaway agent loop on a key | Spend spike | TPM + dollar budget per key, 5x spend anomaly alert, auto-throttle |
| Wrong price table | Cost misattribution | Versioned prices, invoice reconciliation alert |
| Gateway instance crash | Uske in-flight streams tootein | Callers ko error; leases expire; LB baaki instances pe |
| PII in logs | Compliance incident | Bodies off by default, redaction, retention, audited access |

**10x pe:** 3,000 req/s, 52 crore TPM: instances linear badhte hain; asli kaam provider capacity contracts (provisioned throughput), zyada regions, self-hosted pool ka share badhana, aur Redis cluster sharding by key. Usage events 100 GB/day: OLAP partitioning by day + team.

::: interview
"Gateway hi down ho gaya toh saare AI features gaye. Ye single point of failure nahi hai?" Strong answer: "Ho sakta hai, isliye ise sabse boring service banate hain: stateless instances, har region mein teen AZs, N+2; config aur routes ki last-known-good copy memory mein, toh config store gira toh bhi chalta hai; Redis gira toh local leases. Deploys canary ke saath aur streams drain karke. Phir bhi gaya, toh callers ka chhota timeout aur unka apna non-LLM raasta. Teams ko 'emergency' direct provider keys dena galat ilaaj hai: woh saare budgets, logging aur residency rules bypass kar deta hai."
:::

**Degradation ladder (gateway ke liye):**

1. Same target pe ek retry (sirf transient errors, budget ke andar, pehle byte se pehle).
2. Same model, doosri deployment/region.
3. Equivalent model, doosra provider (alias ke liye evaluated).
4. Chhota model, sirf un aliases pe jahan woh evaluated hai.
5. Cached response, sirf opt-in routes pe.
6. **Fail fast, typed** (`503 no_healthy_target` + `retry-after`): feature apna non-LLM raasta le (rule, template, "baad mein try karo", human queue). Aakhri rung feature ka hai; gateway ka kaam jaldi aur saaf fail karna hai, 30 s timeout tak latkana nahi.

**Monitoring:** gateway overhead p99 (provider time minus), fallback rate per alias, breaker state changes, retry budget usage, 429s by provider, quota rejections per key, cache hit ratio, spend per team vs budget, invoice reconciliation gap.

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: kitni teams/features, providers, interactive vs batch, residency, "library kaafi kyun nahi" |
| 5–9 | Estimates: req/s (chhota), peak TPM (asli constraint), cost/day aur kyun attribution zaroori, overhead budget |
| 9–13 | API: OpenAI-compatible + alias, virtual keys, typed gateway errors, admin/route APIs, native pass-through |
| 13–16 | Data model: keys (hashed), versioned routes aur prices, usage events |
| 16–21 | HLD: stateless instances, Redis, config push, adapters, Kafka → OLAP/ledger |
| 21–35 | Deep dives: error classification + breakers + retry budget; quotas (reserve/settle, leases, fail-open); caching (prompt cache preserve, exact cache key) |
| 35–40 | Security (keys, egress, residency, redaction) aur route switch safety (eval gate, shadow, canary) |
| 40–43 | Failures: gateway as SPOF, degradation ladder |
| 43–45 | Recap |

**L4 (SDE-2) answer mein zaroor ho:** ek API many providers, virtual keys, alias routing, retries with backoff + `retry-after`, fallback, token-based rate limits per key, logging of tokens/cost per team, stateless + horizontally scaled.

**L5 signal:** error classification table (400 vs 429 vs 529 vs mid-stream), cool-down from `retry-after` shared across requests, retry budgets aur hedging ka cost, reserve/settle with leases aur overshoot bound, fail-open vs fail-closed per class, evaluated-only fallbacks, prompt-cache-preserving gateway (sticky routing, no prefix mutation), exact cache key with model version + scope, usage from cumulative streamed events, versioned price table + invoice reconciliation, route changes as code with eval gates.

**Common follow-ups:**

- *"Provider ne 'same' model chupchaap update kiya aur ek feature ki quality giri?"* Aliases exact model versions pe pinned; per-alias eval suites schedule pe bhi chalti hain (sirf route change pe nahi), aur usage events mein `model_version` hai toh drift ka waqt pakad mein aata hai.
- *"Ek team ne bola hamein latency chahiye, gateway hatao."* Overhead numbers dikhao (p99 ~10–20 ms vs provider ke seconds), aur unke route pe hooks off karo; bypass nahi.
- *"Agent loop ne raat bhar mein $20,000 jala diye?"* Per-key TPM + dollar budget, spend anomaly alert (5x in an hour), auto-throttle; agents ke liye per-run budgets feature mein ([aie-12](#/topic/aie-12)).
- *"Self-hosted model kaise add karoge?"* Ek aur target with adapter; capacity tokens/s mein global budget mein; prefix-aware routing; GPU sizing [gsd-02](#/topic/gsd-02).

## Quick recap

- Gateway = ek API (OpenAI-compatible + native pass-through), many providers, **virtual keys** per team/feature; keys, limits, attribution, routing ek jagah. 2 teams pe library kaafi, 40 pe gateway.
- Estimates: 1 crore requests/day → ~300/s peak (chhota); **~5.2 crore TPM peak** asli constraint; ~$73K/day isliye attribution zaroori; overhead budget p99 ~10–20 ms.
- Routing: alias → exact model version; capability/residency/cost/latency rules; weighted canary; **sticky routing** for prompt-cache hits.
- Fallbacks: error classification (400 no retry; 429 → cool-down by `retry-after` for everyone; 529 no same-target retry; 5xx/timeout one retry; mid-stream no silent retry), per-target breakers, **retry budget**, hedging capped, **evaluated-only fallbacks**.
- Quotas: tokens per minute + dollars per key + global provider budget + priority classes; **reserve worst case → settle actual → release**; Redis + local leases; interactive fail-open, batch fail-closed.
- Caching: provider prompt cache ko mat todo; exact cache opt-in, key = scope + model version + params + normalised messages; semantic cache sirf low-risk, false hits measured.
- Streaming: forward bytes immediately, parse on the side; usage from final (cumulative) events; disconnect → cancel upstream, estimated usage flagged.
- Security: provider keys sirf secret manager, egress control, residency as hard filter, bodies off by default, audit, supply chain. Observability: usage events + OTel GenAI attributes, versioned prices, invoice reconciliation. Route changes: PR → eval gate → shadow → canary → rollback.

::: card
@q LLM gateway kab chahiye, aur shared library kab kaafi hai?
@a 1–2 teams aur ek provider pe shared client library kaafi hai: ek hop kam. Gateway tab jab bahut teams/features hon: provider keys centralise karni hon, org-level rate limits teams mein baantni hon, cost team/feature tak attribute karni ho, aur model/provider switch ek config change hona chahiye. Keemat: ek extra hop aur ek critical service jise multi-AZ, stateless banana padta hai.
:::

::: card
@q Virtual key kya hai aur kyun?
@a Har team/app/feature ko asli provider key ki jagah ek gateway key: hashed storage, allowed aliases, TPM aur dollar budgets, priority class, logging policy, turant revoke. Isse asli keys sirf secrets manager mein rehti hain, aur har request ka cost aur usage sahi team/feature pe attribute hota hai.
:::

::: card
@q Model alias aur sticky routing kya hain?
@a Feature `chat-default` maangta hai; route usse exact model version + provider + region pe resolve karta hai (latest kabhi nahi). Upgrade ya provider switch ek route change hai. Sticky routing: ek session/prefix ko consistent hashing se same target pe bhejna, kyunki provider ka prompt cache deployment/region tak hota hai; warna har turn cache miss.
:::

::: card
@q Gateway provider errors ko kaise classify karta hai?
@a 400/413: caller ki galti, no retry, no fallback. 401/403 from provider: hamari key tooti, fallback + page. 429 with retry-after: target ko sabke liye cool-down, abhi fallback. 429 bina retry-after (aksar spend cap): lambi outage maano. 529 overloaded: same target retry nahi, fallback. 5xx/timeout before first byte: ek retry budget se, phir fallback. Mid-stream error: chupke se retry nahi, caller ko error.
:::

::: card
@q Retry storm kaise rokte ho?
@a Retries multiply hote hain (SDK × gateway × caller). Gateway ke andar SDK retries band, gateway ke retries ek retry budget (total requests ka ~10–20%, token bucket) tak, overloaded target pe same-target retry nahi, breakers, aur callers ko bolo gateway ke 429/503 pe `retry-after` maanein. Hedging bhi capped, kyunki usse cost double hota hai.
:::

::: card
@q Distributed token quota with reserve/settle kaise kaam karta hai?
@a Admission pe worst case reserve (estimated input + max_tokens), warna concurrent requests ek saath check pass karke limit tod dete hain. Stream ke end pe provider ke usage se settle: bacha refund, estimate kam tha toh extra charge. Fail/cancel pe release. Distributed: Redis Lua atomic, ya behtar local leases (instance limit ka chhota tukda leke locally kharch kare); overshoot ≤ lease × instances; crashed instance ki lease expire.
:::

::: card
@q Gateway pe exact response cache kab safe hai aur key mein kya hota hai?
@a Sirf opt-in routes pe, deterministic settings ke saath (temperature > 0 pe ek sample freeze hota hai). Key = scope (tenant, aur personal data ho toh user) + resolved model version (alias nahi) + sampling params + max_tokens + normalised system/messages/tools. Model ya prompt badle toh key apne aap badal jaati hai. Semantic cache sirf low-risk, strict threshold aur measured false hits ke saath.
:::

::: card
@q Gateway provider ke prompt caching ko kaise tod sakta hai, aur kaise bachaoge?
@a Prompt ke shuru mein request id/timestamp daal ke, tools ka order har baar alag karke, ya ek conversation ke turns alag targets pe bhej ke. Ilaaj: prefix kabhi mutate nahi, tools deterministic order, session-based sticky routing, aur cache read/write tokens cost mein alag gino.
:::

::: card
@q Streaming pass-through mein usage aur cost kaise account karte ho?
@a Bytes turant forward, side mein parse. Usage final events se, aur kuch providers ke counts cumulative hote hain toh aakhri value lo, jodo mat. Client disconnect pe upstream cancel; final usage na aaye toh forwarded tokens gino aur `usage_estimated` mark karo. Cost = usage × versioned price table; monthly invoice reconciliation.
:::

::: card
@q LLM gateway ki security ke main points?
@a Provider keys sirf secrets manager mein; teams ko scoped, hashed virtual keys. Egress control taaki koi seedha provider ko call na kare. Residency aur zero-retention routing hard filter. Bodies log off by default, opt-in pe redacted + encrypted + short retention. Admin changes audited, route changes PR se. Guardrail hooks per route opt-in. Supply chain: dependencies pin, artifacts verify.
:::

::: card
@q Gateway khud single point of failure na bane, iske liye kya karoge?
@a Stateless instances, har region mein multi-AZ, N+2; config ka last-known-good copy memory mein; Redis ke liye local leases aur fail-open; deep health checks; canary deploys + stream draining. Gateway na mile toh callers ka chhota timeout aur apna non-LLM raasta. Teams ko direct provider keys dena galat ilaaj hai.
:::

::: quiz
@q Gateway admission pe "estimated input + max_tokens" reserve kyun karta hai?
@options
- Providers ise mandatory karte hain
- Asli usage stream ke end pe pata chalta hai; bina reservation ke concurrent requests ek saath check pass karke limit tod dete hain, aur bacha hua baad mein refund hota hai
- Isse requests tez chalti hain
- Isse response cache bharta hai
@answer 2
@explain Check-then-act race: 50 requests ek saath "bacha hai?" poochhenge aur sab haan sunenge. Worst case reserve karke settle pe refund karna limit ko sahi rakhta hai bina capacity barbaad kiye.
:::

::: quiz
@q Provider ne 429 ke saath `retry-after: 20` diya. Gateway ko kya karna chahiye?
@options
- Usi provider pe turant teen baar retry
- Hamesha caller ko 429 lautao
- Us provider ka breaker hamesha ke liye open kar do
- Us target ko 20 s tak sab requests ke liye cool-down mein daalo aur abhi evaluated fallback se serve karo
@answer 4
@explain Provider ne khud bata diya kab wapas aana hai. Har request ka alag se 429 khaana bekaar hai, toh cool-down shared; tab tak fallback. Turant retry load badhata hai, aur permanent breaker galat hai kyunki 429 health failure nahi.
:::

::: quiz
@q Provider ne ek request pe 400 `invalid_request_error` diya. Gateway kya kare?
@options
- Caller ko as-is lautao: na retry, na fallback, breaker bhi mat gino
- Backoff ke saath retry
- Doosre provider pe fallback
- Breaker open karo
@answer 1
@explain 400 caller ki request ki galti hai; kisi bhi provider pe retry wahi galti dohraayega aur paisa/capacity barbaad karega. Ye provider ki health ka signal bhi nahi, toh breaker nahi ginta.
:::

::: quiz
@q Exact response cache ki key mein kya hona chahiye?
@options
- Sirf user ka aakhri message
- Alias ka naam + messages
- Scope (tenant/user) + resolved model version + sampling params + max_tokens + normalised system aur messages
- Request id
@answer 3
@explain Alias pe key rakhoge toh route badalne ke baad bhi purane model ke jawab milenge; scope ke bina ek tenant/user ka jawab doosre ko; max_tokens alag ho toh jawab kat sakta hai. Request id har request mein alag hai, toh kabhi hit hi nahi hoga.
:::

::: quiz
@q Semantic cache ka sabse bada risk kya hai?
@options
- Ye exact cache se slow hai
- Providers ise allow nahi karte
- Ye bahut memory leta hai
- Milte-julte sawaalon ke alag sahi jawab hote hain (EU vs US refund, negation, numbers), toh galat cached jawab milta hai; scope na ho toh tenants ke beech leak
@answer 4
@explain Embedding similarity "same matlab" ki guarantee nahi. Isliye sirf low-risk routes, per-tenant scope, strict threshold, aur false-hit rate ka eval. Latency aur memory secondary concerns hain.
:::

::: quiz
@q Peak pe 300 requests/s, har request ~2,500 input + ~400 output tokens. Peak tokens per minute?
@options
- ~5.2 crore (52M)
- ~5.2 lakh
- ~8.7 lakh
- ~17,400
@answer 1
@explain 300 × 2,900 = 8.7 lakh tokens per second; × 60 = ~5.2 crore per minute. 8.7 lakh per-second figure hai, minute ka nahi; provider limits minute mein hoti hain, isliye ×60 bhoolna common galti hai.
:::

::: quiz
@q Inme se kaun si gateway behaviour provider ke prompt caching ko tod deta hai?
@options
- Session ke hisaab se sticky routing
- Tool definitions ko stable order mein bhejna
- System prompt ke sabse upar har request ka request id ya timestamp daalna
- Usage events async log karna
@answer 3
@explain Prompt cache prefix pe chalta hai: shuru mein ek bhi byte badla toh poora prefix miss. Sticky routing aur stable tool order cache ko bachate hain; async logging prompt ko chhoota hi nahi.
:::

::: quiz
@q Caller ne streaming response ke beech connection kaat diya. Gateway kya kare?
@options
- Upstream chalne do taaki jawab cache ho jaaye
- Upstream cancel karo, jitne tokens bane unse quota settle karo (final usage na aaye toh estimate karke `usage_estimated` mark), aur request cancelled log karo
- Poori reservation refund karo aur kuch bill mat karo
- Doosre provider pe request retry karo
@answer 2
@explain Upstream chalta raha toh koi na padhne wale jawab ka paisa lagega. Provider ne jo generate kiya uska bill aayega, toh "kuch bill mat karo" ledger ko galat karega; estimate karke reconcile karo. Retry ka koi matlab nahi, caller ja chuka hai.
:::
