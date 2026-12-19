# Live feature: LLM Client

LLM ko call karna ek line ka kaam lagta hai: SDK ka ek method, prompt diya, jawab aa gaya. Par production mein har line ke peeche ek sawaal khada hai. Vendor ne 529 diya toh? 429 ke saath `retry-after` aaya toh kitna ruko, aur kab haar maano? Ek script ne raat bhar mein lakhon tokens jala diye toh bill kaun bharega? Primary model aadha ghanta down hai toh kya chhota model chalega, aur uska bill kis rate pe lagega? FAQ bot pe same sawaal din mein hazaar baar aaya toh hazaar baar paisa kyun? Isi wajah se "apna LLM client banao" AI-flavoured live rounds mein baar baar aata hai: chhota dikhta hai, par error classification, retries, budgets, cost aur caching, sab ek hi feature mein. Round kaise chalta hai wo [mc-03](#/topic/mc-03) mein hai; `Clock`, `MutableClock`, enums, exceptions aur `BigDecimal` [mc-02](#/topic/mc-02) mein. API ki asli shape (messages, `stop_reason`, `usage`, error codes, backoff with jitter) [LLM APIs](#/topic/aie-05) mein hai, fallback models aur cascades [Choosing a model](#/topic/aie-03) mein, prompt caching [Context engineering](#/topic/aie-07) mein. Yahan unhe dobara nahi padhayenge, bas istemaal karenge. Hum ek in-process client banayenge jo Level 1 se Level 4 tak badhta hai, poora ek scripted fake model ke against: na network, na API key, aur har output fixed. Distributed version (gateway, Redis mein quotas, shared cache) ke building blocks [Design: Rate Limiter](#/topic/hld-d02), [Design: Distributed Cache](#/topic/hld-d04) aur [Resilience: timeouts, retries, circuit breaker](#/topic/hld-21) mein hain; end mein unhe jodenge.

## Problem

::: interview
"Hamari support team ke tools ke liye ek internal LLM client chahiye. `complete(userId, request)`: request mein model ka naam, system prompt, user ka prompt aur `maxTokens`; jawab text ke saath wapas do. Vendor ka SDK abhi mat lagao, ek fake provider rakh lo. Haan, vendor kabhi kabhi errors bhi deta hai."
:::

Bas itna. Jaan-boojh ke vague hai: unknown model aaya toh? Prompt window mein fit hi nahi hota toh? Vendor ka 529 exception hai ya result? Response mein text ke alawa kya chahiye? Tokens kaun ginega, hum ya vendor? Ye sab poochna tumhara kaam hai. Level 1 15 minute mein chal jaana chahiye, kyunki asli maza retries, budgets aur fallback mein hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, "exception ya result" ka rule bol ke likh do |
| 5–17 | Level 1: `ModelProvider` interface, `ScriptedProvider`, catalog validation, error → `ErrorKind` mapping, demo `main` |
| 17–29 | Level 2: retry loop with `Sleeper`, backoff, `retry-after`, max attempts, deadline |
| 29–43 | Level 3: daily token budget per user, reserve / settle / release, thread safety |
| 43–57 | Level 4: fallback model, cost per model, response cache with TTL, single-flight |
| 57–60 | Kya bacha, scale pe kya badlega (gateway, Redis quotas, circuit breaker) |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ka fallback code kar do aur cache ka design bol do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Vendor ka SDK use karein? | Nahi. Client ek `ModelProvider` interface pe chalta hai; round mein `ScriptedProvider`, production mein ek adapter jo SDK bulata hai. Business code vendor se seedha nahi judta ([aie-05](#/topic/aie-05) ka "apna `LlmClient` interface rakho"). |
| Streaming chahiye? | Abhi nahi: synchronous `complete()`. Streaming follow-up mein. |
| Bad input aur vendor failure: exception ya result? | Caller ki galti (blank prompt, unknown model, `maxTokens` range ke bahar, request window mein fit nahi) = `ValidationException`, aur provider ko call hi nahi jaati. Vendor ki failure = `FAILED` result, ek typed `LlmError` ke saath. |
| Response mein kya chahiye? | Text, stop reason (`END_TURN` / `MAX_TOKENS`), usage (input aur output tokens), aur hamara request id `R-1`. |
| Tokens kaun ginta hai? | Bill ke liye vendor ka `usage`, jo response mein aata hai. Pre-flight checks ke liye apna deterministic `TokenCounter`, jaan-boojh ke pessimistic (chars/3). |
| Kaunse models chalenge? | Ek `ModelCatalog`: naam, context window, max output tokens. Isme jo nahi, wo unknown model. |
| Kitne threads? | Bahut saari request threads ek hi client share karti hain. Jo state per user hai (Level 3), wo thread-safe hogi. |
| Time kahan se? | Injected `Clock`, aur har wait ek `Sleeper` se (Level 2). Demo mein dono fake: koi asli `sleep` nahi. |

::: tip
Teesra sawaal is problem ka pehla design decision hai. Rule bol do: **caller ki galti = exception, vendor ki haalat = result.** Blank prompt ek bug hai; 529 ek jawab hai jiske saath caller ko kuch karna hai (retry, fallback, user ko "baad mein try karo"). Agar 529 bhi exception ho, toh har caller apna `try/catch` aur apna retry likhega.
:::

## Level 1: one call, typed errors

::: interview
"`complete(userId, request)` banao. Response mein text, stop reason aur kitne tokens lage. Aur agar vendor fail ho, toh caller ko saaf pata chalna chahiye ki dobara try karne ka koi fayda hai ya nahi."
:::

### Design

- `ModelProvider` ek **interface** hai: `ModelReply call(ChatRequest)`. Failure pe wo `ProviderException` phenkta hai, bilkul jaise SDK phenkta hai: HTTP status, message, `retry-after` (seconds, ho toh) aur `x-should-retry` header. Yahi pehli seam hai: production mein ek vendor adapter, round mein `ScriptedProvider`.
- `ScriptedProvider` fake vendor hai: prompt ke hisaab se canned answers, `failNext(model, times, status, ...)` se scripted failures ("529 do baar, phir success" ek line hai), aur ek `seen` log ki use kya bheja gaya. Usage wo apne "tokenizer" se ginta hai, aur `maxTokens` khatam ho toh text kaat ke `MAX_TOKENS` lautata hai.
- `ChatRequest` record apne compact constructor mein validate hota hai: model aur prompt blank nahi, `maxTokens >= 1`, `null` system prompt = `""`.
- `ModelCatalog` har model ka context window aur max output jaanta hai. `complete()` teen cheezein check karta hai, sab provider call se **pehle**: model catalog mein hai, `maxTokens` model ki limit ke andar hai, aur estimated input + `maxTokens` window mein fit hota hai. Output bhi usi window mein aata hai, isliye `maxTokens` ko jodna zaroori hai.
- `TokenCounter` interface aur `CharTokenCounter(n)` = ceil(chars / n). Client chars/3 se estimate karta hai, fake vendor chars/4 se "asli" count deta hai. Do alag counters jaan-boojh ke: asli duniya mein bhi tumhara estimate aur vendor ka count kabhi match nahi karte. Asli tokenizers model aur language ke hisaab se badalte hain ([aie-01](#/topic/aie-01)), aur bill hamesha response ke `usage` se banta hai ([aie-05](#/topic/aie-05)).
- `ErrorKind` enum with behaviour: `fromStatus(int)` aur `retryable` flag. `LlmError` record (kind, status, message, retry-after, `serverSaysNoRetry`) ka `retryable()` = kind retryable **aur** server ne mana nahi kiya. Caller `kind` aur `retryable()` pe branch karta hai, message text pe kabhi nahi.
- `LlmResult(id, status, reason, model, text, stopReason, usage, error)`. Ids `R-1`, `R-2` ek `AtomicLong` se, sirf un requests ko jo validation paar karti hain.

Client ko abhi `Clock` nahi chahiye, kyunki uske kisi decision mein time nahi aata. Level 2 mein retries aur deadline aate hi milega. "Clock wahan inject karo jahan time ka decision hai."

### Status se ErrorKind

| Status | `ErrorKind` | Retryable? | Kyun |
|---|---|---|---|
| 400, 404, 413 | `INVALID_REQUEST` | Nahi | Same request, same error. Ye hamara bug hai |
| 401, 403 | `AUTH` | Nahi | Key ya permission theek karo, alert bhejo |
| Baaki 4xx (jaise 402 billing) | `CLIENT_ERROR` | Nahi | Retry se kuch nahi badlega |
| 429 | `RATE_LIMITED` | Haan | Humne limit cross ki; `retry-after` mila toh wahi maano |
| 500, 503, 504, baaki 5xx | `SERVER_ERROR` | Haan, jab tak `x-should-retry: false` na ho | Server side, aksar transient |
| 529 | `OVERLOADED` | Haan | Vendor busy hai |

Mapping ek jagah enum mein hai, kisi `if (e.getMessage().contains("overloaded"))` mein nahi. Kal vendor naya status laaye toh ek `case` badlega.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F2, F4): Anthropic API ke error codes: 400 `invalid_request_error`, 401 `authentication_error`, 402 `billing_error`, 403 `permission_error`, 404 `not_found_error`, 409 `conflict_error`, 413 `request_too_large`, 429 `rate_limit_error`, 500 `api_error`, 504 `timeout_error`, 529 `overloaded_error`. Error body mein `request_id` hota hai, use log karo. 500 pe `x-should-retry: false` aaye toh retry mat karo. `stop_reason` ke values: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, `model_context_window_exceeded`. Hamara demo inme se sirf pehle do use karta hai.
:::

```java run
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status { OK, FAILED }

    enum Reason { NONE, PROVIDER_ERROR }

    enum StopReason { END_TURN, MAX_TOKENS }

    /** What kind of provider failure this is, and whether sending the same request again can help. */
    enum ErrorKind {
        INVALID_REQUEST(false), AUTH(false), CLIENT_ERROR(false),
        RATE_LIMITED(true), SERVER_ERROR(true), OVERLOADED(true);

        final boolean retryable;
        ErrorKind(boolean retryable) { this.retryable = retryable; }

        static ErrorKind fromStatus(int status) {
            return switch (status) {
                case 400, 404, 413 -> INVALID_REQUEST;
                case 401, 403 -> AUTH;
                case 429 -> RATE_LIMITED;
                case 529 -> OVERLOADED;
                default -> status >= 500 ? SERVER_ERROR : CLIENT_ERROR;
            };
        }
    }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** What a vendor SDK throws: HTTP status, message, optional retry-after, and the x-should-retry header. */
    static final class ProviderException extends RuntimeException {
        final int status;
        final Integer retryAfterSeconds;      // null when the header was absent
        final boolean serverSaysNoRetry;      // x-should-retry: false

        ProviderException(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
            super(message);
            this.status = status; this.retryAfterSeconds = retryAfterSeconds; this.serverSaysNoRetry = serverSaysNoRetry;
        }
    }

    /** The typed error our client returns. Callers branch on kind and retryable(), never on message text. */
    record LlmError(ErrorKind kind, int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
        static LlmError from(ProviderException e) {
            return new LlmError(ErrorKind.fromStatus(e.status), e.status, e.getMessage(), e.retryAfterSeconds, e.serverSaysNoRetry);
        }

        boolean retryable() { return kind.retryable && !serverSaysNoRetry; }
    }

    /** Deterministic stand-in for a tokenizer. Real tokenizers differ by model and language (aie-01). */
    interface TokenCounter { int count(String text); }

    /** ceil(chars / charsPerToken); 0 for empty text. */
    record CharTokenCounter(int charsPerToken) implements TokenCounter {
        public int count(String text) {
            return text == null || text.isEmpty() ? 0 : (text.length() + charsPerToken - 1) / charsPerToken;
        }
    }

    record ModelSpec(String name, int contextWindow, int maxOutputTokens) {}

    /** The models this client may call. Unknown model = caller bug, caught before any network call. */
    static final class ModelCatalog {
        private final Map<String, ModelSpec> specs = new LinkedHashMap<>();

        ModelCatalog(List<ModelSpec> list) {
            for (ModelSpec s : list)
                if (specs.put(s.name(), s) != null) throw new ValidationException("Model listed twice: " + s.name());
        }

        ModelSpec require(String model) {
            ModelSpec s = specs.get(model);
            if (s == null) throw new ValidationException("Unknown model: " + model);
            return s;
        }
    }

    record ChatRequest(String model, String system, String prompt, int maxTokens) {
        ChatRequest {
            if (model == null || model.isBlank()) throw new ValidationException("model is required");
            if (prompt == null || prompt.isBlank()) throw new ValidationException("prompt is required");
            if (maxTokens < 1) throw new ValidationException("maxTokens must be at least 1");
            system = system == null ? "" : system;
        }
    }

    record Usage(int inputTokens, int outputTokens) {}

    record ModelReply(String text, StopReason stopReason, Usage usage) {}

    /** The seam: a vendor adapter in production, a scripted fake in tests and in this round. */
    interface ModelProvider {
        ModelReply call(ChatRequest request);   // throws ProviderException
    }

    record Failure(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {}

    /** Fake vendor: canned answers, scripted failures per model, and a log of what it was sent. No network. */
    static final class ScriptedProvider implements ModelProvider {
        private final CharTokenCounter tokenizer;      // the vendor's own count: real usage comes back in the response (aie-05)
        private final Map<String, String> answers = new HashMap<>();
        private final Map<String, Deque<Failure>> failures = new HashMap<>();
        private final List<String> seen = new ArrayList<>();

        ScriptedProvider(CharTokenCounter tokenizer) { this.tokenizer = tokenizer; }

        synchronized void answer(String prompt, String text) { answers.put(prompt, text); }

        /** The next `times` calls to this model fail like this. */
        synchronized void failNext(String model, int times, int status, String message, Integer retryAfterSeconds, boolean noRetry) {
            Deque<Failure> q = failures.computeIfAbsent(model, m -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(new Failure(status, message, retryAfterSeconds, noRetry));
        }

        void failNext(String model, int times, int status, String message) { failNext(model, times, status, message, null, false); }

        @Override public synchronized ModelReply call(ChatRequest r) {
            seen.add(r.model() + " <- " + r.prompt());
            Failure f = failures.getOrDefault(r.model(), new ArrayDeque<>()).poll();
            if (f != null) throw new ProviderException(f.status(), f.message(), f.retryAfterSeconds(), f.serverSaysNoRetry());
            String text = answers.getOrDefault(r.prompt(), "Answer to: " + r.prompt());
            int in = tokenizer.count(r.system()) + tokenizer.count(r.prompt());
            int out = tokenizer.count(text);
            if (out <= r.maxTokens()) return new ModelReply(text, StopReason.END_TURN, new Usage(in, out));
            String cut = text.substring(0, r.maxTokens() * tokenizer.charsPerToken());   // ran out of maxTokens
            return new ModelReply(cut, StopReason.MAX_TOKENS, new Usage(in, r.maxTokens()));
        }

        synchronized List<String> drainSeen() { List<String> out = List.copyOf(seen); seen.clear(); return out; }
    }

    record LlmResult(String id, Status status, Reason reason, String model, String text, StopReason stopReason,
                     Usage usage, LlmError error) {}

    static final class LlmClient {
        private final ModelProvider provider;
        private final ModelCatalog catalog;
        private final TokenCounter estimator;      // our pre-flight estimate; deliberately pessimistic
        private final AtomicLong seq = new AtomicLong();

        LlmClient(ModelProvider provider, ModelCatalog catalog, TokenCounter estimator) {
            this.provider = Objects.requireNonNull(provider, "provider");
            this.catalog = Objects.requireNonNull(catalog, "catalog");
            this.estimator = Objects.requireNonNull(estimator, "estimator");
        }

        LlmResult complete(String userId, ChatRequest request) {
            // A bad request is a caller bug: throw, before any provider call.
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (request == null) throw new ValidationException("request is required");
            ModelSpec spec = catalog.require(request.model());
            if (request.maxTokens() > spec.maxOutputTokens())
                throw new ValidationException("maxTokens " + request.maxTokens() + " is above " + spec.name()
                        + "'s limit of " + spec.maxOutputTokens());
            int estimate = estimator.count(request.system()) + estimator.count(request.prompt());
            if (estimate + request.maxTokens() > spec.contextWindow())
                throw new ValidationException("Needs ~" + (estimate + request.maxTokens()) + " tokens, "
                        + spec.name() + "'s window is " + spec.contextWindow());
            String id = "R-" + seq.incrementAndGet();
            // A failing provider is a normal outcome: return it as a typed result.
            try {
                ModelReply reply = provider.call(request);
                return new LlmResult(id, Status.OK, Reason.NONE, request.model(), reply.text(), reply.stopReason(), reply.usage(), null);
            } catch (ProviderException e) {
                return new LlmResult(id, Status.FAILED, Reason.PROVIDER_ERROR, request.model(), "", null, null, LlmError.from(e));
            }
        }
    }

    static void print(LlmResult r) {
        if (r.status() == Status.OK) {
            System.out.printf("  %-4s OK     %-11s %-10s in=%-3d out=%-3d \"%s\"%n", r.id(), r.model(), r.stopReason(),
                    r.usage().inputTokens(), r.usage().outputTokens(), r.text());
        } else {
            LlmError e = r.error();
            String headers = (e.retryAfterSeconds() == null ? "" : " retry-after=" + e.retryAfterSeconds() + "s")
                    + (e.serverSaysNoRetry() ? " x-should-retry=false" : "");
            System.out.printf("  %-4s FAILED %-11s %d %-15s retryable=%-5s \"%s\"%s%n", r.id(), r.model(), e.status(), e.kind(),
                    e.retryable(), e.message(), headers);
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static final String SYSTEM = "You are Tealcart's support assistant.";

    static ChatRequest ask(String model, String prompt, int maxTokens) { return new ChatRequest(model, SYSTEM, prompt, maxTokens); }

    public static void main(String[] args) {
        ModelCatalog catalog = new ModelCatalog(List.of(
                new ModelSpec("model-large", 4_000, 1_000), new ModelSpec("model-small", 2_000, 500)));
        ScriptedProvider provider = new ScriptedProvider(new CharTokenCounter(4));
        provider.answer("What is an SLA?", "An SLA is the time we promise to reply to or fix a ticket.");
        provider.answer("Summarise ticket T-101", "Asha says the refund for order 42 is late and wants an update today.");
        LlmClient client = new LlmClient(provider, catalog, new CharTokenCounter(3));

        System.out.println("== Normal calls ==");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-small", "Summarise ticket T-101", 200)));
        print(client.complete("u-2", ask("model-small", "Summarise ticket T-101", 8)));
        for (String line : provider.drainSeen()) System.out.println("    provider got: " + line);

        System.out.println("== Provider errors are results, with retryable() ==");
        provider.failNext("model-large", 2, 529, "Overloaded");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        provider.failNext("model-large", 1, 429, "Rate limit exceeded", 3, false);
        provider.failNext("model-small", 1, 400, "Unsupported field: top_k");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-small", "What is an SLA?", 200)));
        provider.failNext("model-large", 1, 401, "Invalid API key");
        provider.failNext("model-large", 1, 500, "Internal error", null, true);
        provider.failNext("model-large", 1, 503, "Service unavailable");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 200)));

        System.out.println("  provider calls in this section: " + provider.drainSeen().size());

        System.out.println("== Invalid input never reaches the provider ==");
        expectError("blank prompt", () -> ask("model-large", "  ", 200));
        expectError("maxTokens 0", () -> ask("model-large", "Hi", 0));
        expectError("blank user", () -> client.complete(" ", ask("model-large", "Hi", 200)));
        expectError("unknown model", () -> client.complete("u-1", ask("model-xl", "Hi", 200)));
        expectError("maxTokens too big", () -> client.complete("u-1", ask("model-small", "Hi", 800)));
        String longPrompt = "word ".repeat(900);   // 4,500 chars: ~1,500 tokens by our estimate
        expectError("does not fit", () -> client.complete("u-1", ask("model-small", longPrompt, 500)));
        expectError("model twice", () -> new ModelCatalog(List.of(new ModelSpec("m", 10, 5), new ModelSpec("m", 10, 5))));
        System.out.println("provider calls after the invalid ones: " + provider.drainSeen().size());
    }
}
```

```output
== Normal calls ==
  R-1  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
  R-2  OK     model-small END_TURN   in=16  out=17  "Asha says the refund for order 42 is late and wants an update today."
  R-3  OK     model-small MAX_TOKENS in=16  out=8   "Asha says the refund for order 4"
    provider got: model-large <- What is an SLA?
    provider got: model-small <- Summarise ticket T-101
    provider got: model-small <- Summarise ticket T-101
== Provider errors are results, with retryable() ==
  R-4  FAILED model-large 529 OVERLOADED      retryable=true  "Overloaded"
  R-5  FAILED model-large 529 OVERLOADED      retryable=true  "Overloaded"
  R-6  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
  R-7  FAILED model-large 429 RATE_LIMITED    retryable=true  "Rate limit exceeded" retry-after=3s
  R-8  FAILED model-small 400 INVALID_REQUEST retryable=false "Unsupported field: top_k"
  R-9  FAILED model-large 401 AUTH            retryable=false "Invalid API key"
  R-10 FAILED model-large 500 SERVER_ERROR    retryable=false "Internal error" x-should-retry=false
  R-11 FAILED model-large 503 SERVER_ERROR    retryable=true  "Service unavailable"
  provider calls in this section: 8
== Invalid input never reaches the provider ==
blank prompt: ValidationException - prompt is required
maxTokens 0: ValidationException - maxTokens must be at least 1
blank user: ValidationException - userId is required
unknown model: ValidationException - Unknown model: model-xl
maxTokens too big: ValidationException - maxTokens 800 is above model-small's limit of 500
does not fit: ValidationException - Needs ~2013 tokens, model-small's window is 2000
model twice: ValidationException - Model listed twice: m
provider calls after the invalid ones: 0
```

### Walkthrough

- R-1 aur R-2 normal calls hain. `in` = system prompt (37 chars, vendor ke hisaab se 10 tokens) + prompt. "What is an SLA?" 15 chars = 4 tokens, toh `in=14`.
- R-3: `maxTokens` sirf 8, jawab 17 tokens ka tha. Vendor ne 8 tokens (32 chars) pe kaata aur `MAX_TOKENS` diya. Ye error nahi, `OK` hai, par caller ko stop reason dekhna hi chahiye: adhoora JSON ya adhoora sentence aage bhejna bug hai.
- R-4, R-5: 529 do baar, `retryable=true`. R-6 wahi request, chal gayi. Matlab retry se kaam ban jaata, aur Level 2 yahi karega.
- R-7: 429 ke saath `retry-after=3s`. Abhi hum sirf report karte hain; Level 2 isi number ko maanega.
- R-8: hamari validation paas ho gayi, phir bhi vendor ne 400 diya ("Unsupported field"). Vendor ke rules hamari validation se zyada hain, isliye 400 bhi ek result hai, aur `retryable=false`.
- R-9 (401) aur R-10 (500 + `x-should-retry: false`) retryable nahi. R-11 (503) retryable hai.
- Invalid input: saat `ValidationException`, aur provider calls **0**. "does not fit": 13 (system) + 1,500 (prompt) + 500 (`maxTokens`) = 2,013, window 2,000.

::: warn
Classic bug: `catch (Exception e) { return null; }` ya `return "Sorry, kuch galat ho gaya"`. Caller ko pata hi nahi chalta ki 400 tha (hamara bug, kabhi theek nahi hoga) ya 529 (2 second baad chal jaayega). Doosra bug: error ko message text se pehchaanna. Pehle din se typed error lautao: `kind`, `status`, `retryable()`.
:::

## Level 2: retries with backoff, retry-after and a deadline

::: interview
"Users ko 529 aur 429 dikh rahe hain. Retry karo, par samajhdaari se: exponential backoff, server `retry-after` bole toh wahi maano, 400 jaisi cheez kabhi retry mat karo, aur user 20 second se zyada wait nahi karega. Mujhe har attempt ka log bhi chahiye."
:::

### Kya badla aur kyun

1. **`RetryPolicy(maxAttempts, baseDelay, maxDelay, deadline)`**, ek validated record. `backoff(n)` = base × 2^(n−1), `maxDelay` pe cap. Demo: 4 attempts, 1 s, cap 8 s, deadline 20 s. Isliye waits 1, 2, 4 second.
2. **`Jitter` interface.** `Jitter.NONE` exact ceiling deta hai (demo, taaki numbers haath se check ho sakein); `Jitter.full(random)` 0 aur ceiling ke beech random deta hai (production). Inject kiya, kyunki deterministic test aur production ka thundering-herd bachav, dono chahiye ([hld-21](#/topic/hld-21)).
3. **`Sleeper` interface aur injected `Clock`.** Client khud kabhi `Thread.sleep` nahi bulata. Production mein `Sleeper` = `Thread.sleep`, demo mein `clock::advance`: "sona" bas fake clock ko aage badhana hai. Deadline = call shuru hone ka time + 20 s, isi clock pe.
4. **Ek private loop `callWithRetries(request, start, deadline, log)`.** Har failure pe checks is order mein: retryable nahi → ruko (`NOT_RETRYABLE`); attempts khatam → ruko (`RETRIES_EXHAUSTED`); wait = `retry-after` agar server ne diya, warna jittered backoff; wait deadline ke paar jaaye → **abhi** ruko (`DEADLINE_EXCEEDED`), sone se kuch nahi milega; warna log likho aur so jao.
5. **Result mein attempts.** `LlmResult` ko `List<Attempt>` mila (number, start se offset, model, kya hua, aage kya). `Reason.PROVIDER_ERROR` teen saaf reasons mein toot gaya, kyunki caller ka agla kadam alag hai: `NOT_RETRYABLE` pe alert, `DEADLINE_EXCEEDED` pe fallback.

`ModelProvider`, `ScriptedProvider`, `ChatRequest`, `ModelCatalog`, `ErrorKind`, `LlmError` aur `TokenCounter` bilkul nahi badle. Level 1 ki validation ek private `validate()` mein gayi, logic wahi.

### Yahan synchronous retry theek kyun hai

[Notification Sender](#/topic/mc-f07) mein humne kaha tha ki retry ek scheduled kaam hai, `send()` ke andar `sleep` nahi. Yahan ulta kyun? Kyunki yahan **user us jawab ka intezaar kar raha hai**, aur kul wait seconds mein hai, ek deadline ke andar. Minute bhar ke retries ya raat ke batch jobs hon toh wahi scheduled pattern lagao. Aur `sleep` bhi seedha nahi: `Sleeper` ke through, taaki test mein 30 second ka "wait" 0 ms mein ho.

Do aur baatein jo bolni chahiye. Ek, real call bhi time leti hai, isliye har attempt ka apna timeout = min(attempt timeout, deadline tak bacha time) ([aie-05](#/topic/aie-05) ke teen timeouts). Do, retry **ek hi layer** pe: agar SDK khud bhi retry karta hai aur upar gateway bhi, toh ek user request 3 × 3 × 3 calls ban sakti hai. SDK ki apni retry setting check karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F4, F5): Anthropic ke rate limits RPM, ITPM aur OTPM (input aur output tokens per minute) per model class hain, token bucket se (continuous refill). 429 pe `retry-after` header (seconds) aa sakta hai, par spend-cap wale 429 pe **kabhi nahi**: wahan retry se kuch nahi hoga jab tak limit nahi badhti. Headers `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` batate hain kitna bacha hai. 500 pe `x-should-retry: false` aaye toh retry mat karo.
:::

```java run
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status { OK, FAILED }

    enum Reason { NONE, NOT_RETRYABLE, RETRIES_EXHAUSTED, DEADLINE_EXCEEDED }

    enum StopReason { END_TURN, MAX_TOKENS }

    /** What kind of provider failure this is, and whether sending the same request again can help. */
    enum ErrorKind {
        INVALID_REQUEST(false), AUTH(false), CLIENT_ERROR(false),
        RATE_LIMITED(true), SERVER_ERROR(true), OVERLOADED(true);

        final boolean retryable;
        ErrorKind(boolean retryable) { this.retryable = retryable; }

        static ErrorKind fromStatus(int status) {
            return switch (status) {
                case 400, 404, 413 -> INVALID_REQUEST;
                case 401, 403 -> AUTH;
                case 429 -> RATE_LIMITED;
                case 529 -> OVERLOADED;
                default -> status >= 500 ? SERVER_ERROR : CLIENT_ERROR;
            };
        }
    }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** What a vendor SDK throws: HTTP status, message, optional retry-after, and the x-should-retry header. */
    static final class ProviderException extends RuntimeException {
        final int status;
        final Integer retryAfterSeconds;      // null when the header was absent
        final boolean serverSaysNoRetry;      // x-should-retry: false

        ProviderException(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
            super(message);
            this.status = status; this.retryAfterSeconds = retryAfterSeconds; this.serverSaysNoRetry = serverSaysNoRetry;
        }
    }

    /** The typed error our client returns. Callers branch on kind and retryable(), never on message text. */
    record LlmError(ErrorKind kind, int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
        static LlmError from(ProviderException e) {
            return new LlmError(ErrorKind.fromStatus(e.status), e.status, e.getMessage(), e.retryAfterSeconds, e.serverSaysNoRetry);
        }

        boolean retryable() { return kind.retryable && !serverSaysNoRetry; }
    }

    /** Deterministic stand-in for a tokenizer. Real tokenizers differ by model and language (aie-01). */
    interface TokenCounter { int count(String text); }

    /** ceil(chars / charsPerToken); 0 for empty text. */
    record CharTokenCounter(int charsPerToken) implements TokenCounter {
        public int count(String text) {
            return text == null || text.isEmpty() ? 0 : (text.length() + charsPerToken - 1) / charsPerToken;
        }
    }

    record ModelSpec(String name, int contextWindow, int maxOutputTokens) {}

    /** The models this client may call. Unknown model = caller bug, caught before any network call. */
    static final class ModelCatalog {
        private final Map<String, ModelSpec> specs = new LinkedHashMap<>();

        ModelCatalog(List<ModelSpec> list) {
            for (ModelSpec s : list)
                if (specs.put(s.name(), s) != null) throw new ValidationException("Model listed twice: " + s.name());
        }

        ModelSpec require(String model) {
            ModelSpec s = specs.get(model);
            if (s == null) throw new ValidationException("Unknown model: " + model);
            return s;
        }
    }

    record ChatRequest(String model, String system, String prompt, int maxTokens) {
        ChatRequest {
            if (model == null || model.isBlank()) throw new ValidationException("model is required");
            if (prompt == null || prompt.isBlank()) throw new ValidationException("prompt is required");
            if (maxTokens < 1) throw new ValidationException("maxTokens must be at least 1");
            system = system == null ? "" : system;
        }
    }

    record Usage(int inputTokens, int outputTokens) {}

    record ModelReply(String text, StopReason stopReason, Usage usage) {}

    /** The seam: a vendor adapter in production, a scripted fake in tests and in this round. */
    interface ModelProvider {
        ModelReply call(ChatRequest request);   // throws ProviderException
    }

    record Failure(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {}

    /** Fake vendor: canned answers, scripted failures per model, and a log of what it was sent. No network. */
    static final class ScriptedProvider implements ModelProvider {
        private final CharTokenCounter tokenizer;      // the vendor's own count: real usage comes back in the response (aie-05)
        private final Map<String, String> answers = new HashMap<>();
        private final Map<String, Deque<Failure>> failures = new HashMap<>();
        private final List<String> seen = new ArrayList<>();

        ScriptedProvider(CharTokenCounter tokenizer) { this.tokenizer = tokenizer; }

        synchronized void answer(String prompt, String text) { answers.put(prompt, text); }

        /** The next `times` calls to this model fail like this. */
        synchronized void failNext(String model, int times, int status, String message, Integer retryAfterSeconds, boolean noRetry) {
            Deque<Failure> q = failures.computeIfAbsent(model, m -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(new Failure(status, message, retryAfterSeconds, noRetry));
        }

        void failNext(String model, int times, int status, String message) { failNext(model, times, status, message, null, false); }

        @Override public synchronized ModelReply call(ChatRequest r) {
            seen.add(r.model() + " <- " + r.prompt());
            Failure f = failures.getOrDefault(r.model(), new ArrayDeque<>()).poll();
            if (f != null) throw new ProviderException(f.status(), f.message(), f.retryAfterSeconds(), f.serverSaysNoRetry());
            String text = answers.getOrDefault(r.prompt(), "Answer to: " + r.prompt());
            int in = tokenizer.count(r.system()) + tokenizer.count(r.prompt());
            int out = tokenizer.count(text);
            if (out <= r.maxTokens()) return new ModelReply(text, StopReason.END_TURN, new Usage(in, out));
            String cut = text.substring(0, r.maxTokens() * tokenizer.charsPerToken());   // ran out of maxTokens
            return new ModelReply(cut, StopReason.MAX_TOKENS, new Usage(in, r.maxTokens()));
        }

        synchronized List<String> drainSeen() { List<String> out = List.copyOf(seen); seen.clear(); return out; }
    }

    /** Level 2: exponential backoff with a cap, max attempts, and one overall deadline per complete() call. */
    record RetryPolicy(int maxAttempts, Duration baseDelay, Duration maxDelay, Duration deadline) {
        RetryPolicy {
            if (maxAttempts < 1) throw new ValidationException("maxAttempts must be at least 1");
            if (baseDelay == null || !baseDelay.isPositive()) throw new ValidationException("baseDelay must be positive");
            if (maxDelay == null || maxDelay.compareTo(baseDelay) < 0) throw new ValidationException("maxDelay must be at least baseDelay");
            if (deadline == null || !deadline.isPositive()) throw new ValidationException("deadline must be positive");
        }

        /** Ceiling of the wait after attempt n (1-based): base x 2^(n-1), never above maxDelay. */
        Duration backoff(int attempt) {
            Duration d = baseDelay.multipliedBy(1L << Math.min(attempt - 1, 20));
            return d.compareTo(maxDelay) > 0 ? maxDelay : d;
        }
    }

    /** Spreads retries out, so a thousand clients do not all come back at the same moment. */
    interface Jitter {
        Duration apply(Duration ceiling);

        Jitter NONE = ceiling -> ceiling;                     // demo: exact waits, easy to check by hand

        static Jitter full(Random random) {                   // production: uniform in [0, ceiling]
            return ceiling -> Duration.ofMillis((long) (random.nextDouble() * ceiling.toMillis()));
        }
    }

    /** The only way the client waits. Production: Thread.sleep. Demo: move the fake clock forward. */
    interface Sleeper { void sleep(Duration d); }

    /** One line of the attempt log: when (offset from the start of the call), which model, what happened, what next. */
    record Attempt(int number, Duration at, String model, String result, String next) {}

    /** What one model gave us after its retries: a reply, or the last error and why we stopped. */
    record Outcome(ModelReply reply, LlmError error, Reason reason) {}

    record LlmResult(String id, Status status, Reason reason, String model, String text, StopReason stopReason,
                     Usage usage, LlmError error, List<Attempt> attempts) {}

    static final class LlmClient {
        private final ModelProvider provider;
        private final ModelCatalog catalog;
        private final TokenCounter estimator;      // our pre-flight estimate; deliberately pessimistic
        private final RetryPolicy policy;
        private final Jitter jitter;
        private final Clock clock;
        private final Sleeper sleeper;
        private final AtomicLong seq = new AtomicLong();

        LlmClient(ModelProvider provider, ModelCatalog catalog, TokenCounter estimator,
                  RetryPolicy policy, Jitter jitter, Clock clock, Sleeper sleeper) {
            this.provider = provider; this.catalog = catalog; this.estimator = estimator;
            this.policy = policy; this.jitter = jitter; this.clock = clock; this.sleeper = sleeper;
        }

        LlmResult complete(String userId, ChatRequest request) {
            validate(userId, request);
            String id = "R-" + seq.incrementAndGet();
            List<Attempt> attempts = new ArrayList<>();
            Instant start = clock.instant();
            Outcome o = callWithRetries(request, start, start.plus(policy.deadline()), attempts);
            if (o.reply() != null)
                return new LlmResult(id, Status.OK, Reason.NONE, request.model(), o.reply().text(), o.reply().stopReason(),
                        o.reply().usage(), null, List.copyOf(attempts));
            return new LlmResult(id, Status.FAILED, o.reason(), request.model(), "", null, null, o.error(), List.copyOf(attempts));
        }

        /** Level 1 checks, unchanged: a bad request is a caller bug, thrown before any provider call. */
        private void validate(String userId, ChatRequest request) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (request == null) throw new ValidationException("request is required");
            ModelSpec spec = catalog.require(request.model());
            if (request.maxTokens() > spec.maxOutputTokens())
                throw new ValidationException("maxTokens " + request.maxTokens() + " is above " + spec.name()
                        + "'s limit of " + spec.maxOutputTokens());
            int estimate = estimator.count(request.system()) + estimator.count(request.prompt());
            if (estimate + request.maxTokens() > spec.contextWindow())
                throw new ValidationException("Needs ~" + (estimate + request.maxTokens()) + " tokens, "
                        + spec.name() + "'s window is " + spec.contextWindow());
        }

        /** Calls one model until it answers, fails for good, runs out of attempts, or would pass the deadline. */
        private Outcome callWithRetries(ChatRequest request, Instant start, Instant deadline, List<Attempt> log) {
            for (int n = 1; ; n++) {
                Duration at = Duration.between(start, clock.instant());
                LlmError err;
                try {
                    ModelReply reply = provider.call(request);
                    log.add(new Attempt(n, at, request.model(), "OK", ""));
                    return new Outcome(reply, null, Reason.NONE);
                } catch (ProviderException e) {
                    err = LlmError.from(e);
                }
                String result = err.status() + " " + err.kind();
                if (!err.retryable()) {
                    log.add(new Attempt(n, at, request.model(), result, "stop: not retryable"));
                    return new Outcome(null, err, Reason.NOT_RETRYABLE);
                }
                if (n == policy.maxAttempts()) {
                    log.add(new Attempt(n, at, request.model(), result, "stop: max attempts"));
                    return new Outcome(null, err, Reason.RETRIES_EXHAUSTED);
                }
                boolean serverSaid = err.retryAfterSeconds() != null;      // the server knows better than our guess
                Duration wait = serverSaid ? Duration.ofSeconds(err.retryAfterSeconds()) : jitter.apply(policy.backoff(n));
                String why = serverSaid ? "retry-after" : "backoff";
                if (clock.instant().plus(wait).isAfter(deadline)) {        // sleeping cannot help: fail now
                    log.add(new Attempt(n, at, request.model(), result, "stop: " + why + " " + secs(wait) + " passes the deadline"));
                    return new Outcome(null, err, Reason.DEADLINE_EXCEEDED);
                }
                log.add(new Attempt(n, at, request.model(), result, "wait " + secs(wait) + " (" + why + ")"));
                sleeper.sleep(wait);
            }
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        synchronized void advance(Duration d) { now = now.plus(d); }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static String secs(Duration d) {
        long ms = d.toMillis();
        return ms % 1000 == 0 ? (ms / 1000) + "s" : ms + "ms";
    }

    static void print(LlmResult r) {
        if (r.status() == Status.OK) {
            System.out.printf("  %-4s OK     %-11s %-10s in=%-3d out=%-3d \"%s\"%n", r.id(), r.model(), r.stopReason(),
                    r.usage().inputTokens(), r.usage().outputTokens(), r.text());
        } else {
            System.out.printf("  %-4s FAILED %-11s %s, last error %s%n", r.id(), r.model(), r.reason(), describe(r.error()));
        }
        if (r.attempts().size() > 1 || r.status() == Status.FAILED)       // the log only when something happened
            for (Attempt a : r.attempts())
                System.out.println(String.format("       #%d +%-4s %-20s %s", a.number(), secs(a.at()), a.result(), a.next()).stripTrailing());
    }

    static String describe(LlmError e) {
        return e.status() + " " + e.kind() + " \"" + e.message() + "\""
                + (e.retryAfterSeconds() == null ? "" : " retry-after=" + e.retryAfterSeconds() + "s")
                + (e.serverSaysNoRetry() ? " x-should-retry=false" : "");
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static final String SYSTEM = "You are Tealcart's support assistant.";

    static ChatRequest ask(String model, String prompt, int maxTokens) { return new ChatRequest(model, SYSTEM, prompt, maxTokens); }

    public static void main(String[] args) {
        ModelCatalog catalog = new ModelCatalog(List.of(
                new ModelSpec("model-large", 4_000, 1_000), new ModelSpec("model-small", 2_000, 500)));
        ScriptedProvider provider = new ScriptedProvider(new CharTokenCounter(4));
        provider.answer("What is an SLA?", "An SLA is the time we promise to reply to or fix a ticket.");
        MutableClock clock = new MutableClock(Instant.parse("2026-12-14T04:30:00Z"), ZoneId.of("Asia/Kolkata"));
        RetryPolicy policy = new RetryPolicy(4, Duration.ofSeconds(1), Duration.ofSeconds(8), Duration.ofSeconds(20));
        LlmClient client = new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE, clock, clock::advance);
        Instant began = clock.instant();
        ChatRequest sla = ask("model-large", "What is an SLA?", 200);

        System.out.println("== A: overloaded twice, then OK ==");
        provider.failNext("model-large", 2, 529, "Overloaded");
        print(client.complete("u-1", sla));

        System.out.println("== B: 429 with retry-after 3s ==");
        provider.failNext("model-large", 1, 429, "Rate limit exceeded", 3, false);
        print(client.complete("u-1", sla));

        System.out.println("== C: 400 and D: 500 with x-should-retry: false fail fast ==");
        provider.failNext("model-large", 1, 400, "Unsupported field: top_k");
        print(client.complete("u-1", sla));
        provider.failNext("model-large", 1, 500, "Internal error", null, true);
        print(client.complete("u-1", sla));

        System.out.println("== E: 503 every time ==");
        provider.failNext("model-large", 4, 503, "Service unavailable");
        print(client.complete("u-1", sla));

        System.out.println("== F: retry-after longer than the 20s deadline ==");
        provider.failNext("model-large", 1, 429, "Rate limit exceeded", 30, false);
        print(client.complete("u-1", sla));

        System.out.println("== G: the waits add up past the deadline ==");
        provider.failNext("model-large", 1, 429, "Rate limit exceeded", 15, false);
        provider.failNext("model-large", 2, 529, "Overloaded");
        print(client.complete("u-1", sla));

        System.out.println("Fake time passed: " + secs(Duration.between(began, clock.instant()))
                + ", provider calls: " + provider.drainSeen().size());

        System.out.println("== Full jitter with a seeded Random(42): wait = random share of the ceiling ==");
        Jitter full = Jitter.full(new Random(42));
        for (int n = 1; n <= 4; n++)
            System.out.println("  after attempt " + n + ": ceiling " + secs(policy.backoff(n)) + " -> wait " + secs(full.apply(policy.backoff(n))));

        System.out.println("== Level 1 still holds ==");
        expectError("blank prompt", () -> ask("model-large", "  ", 200));
        expectError("unknown model", () -> client.complete("u-1", ask("model-xl", "Hi", 200)));
        expectError("zero attempts", () -> new RetryPolicy(0, Duration.ofSeconds(1), Duration.ofSeconds(8), Duration.ofSeconds(20)));
        expectError("cap below base", () -> new RetryPolicy(3, Duration.ofSeconds(2), Duration.ofSeconds(1), Duration.ofSeconds(20)));
    }
}
```

```output
== A: overloaded twice, then OK ==
  R-1  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   529 OVERLOADED       wait 1s (backoff)
       #2 +1s   529 OVERLOADED       wait 2s (backoff)
       #3 +3s   OK
== B: 429 with retry-after 3s ==
  R-2  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   429 RATE_LIMITED     wait 3s (retry-after)
       #2 +3s   OK
== C: 400 and D: 500 with x-should-retry: false fail fast ==
  R-3  FAILED model-large NOT_RETRYABLE, last error 400 INVALID_REQUEST "Unsupported field: top_k"
       #1 +0s   400 INVALID_REQUEST  stop: not retryable
  R-4  FAILED model-large NOT_RETRYABLE, last error 500 SERVER_ERROR "Internal error" x-should-retry=false
       #1 +0s   500 SERVER_ERROR     stop: not retryable
== E: 503 every time ==
  R-5  FAILED model-large RETRIES_EXHAUSTED, last error 503 SERVER_ERROR "Service unavailable"
       #1 +0s   503 SERVER_ERROR     wait 1s (backoff)
       #2 +1s   503 SERVER_ERROR     wait 2s (backoff)
       #3 +3s   503 SERVER_ERROR     wait 4s (backoff)
       #4 +7s   503 SERVER_ERROR     stop: max attempts
== F: retry-after longer than the 20s deadline ==
  R-6  FAILED model-large DEADLINE_EXCEEDED, last error 429 RATE_LIMITED "Rate limit exceeded" retry-after=30s
       #1 +0s   429 RATE_LIMITED     stop: retry-after 30s passes the deadline
== G: the waits add up past the deadline ==
  R-7  FAILED model-large DEADLINE_EXCEEDED, last error 529 OVERLOADED "Overloaded"
       #1 +0s   429 RATE_LIMITED     wait 15s (retry-after)
       #2 +15s  529 OVERLOADED       wait 2s (backoff)
       #3 +17s  529 OVERLOADED       stop: backoff 4s passes the deadline
Fake time passed: 30s, provider calls: 15
== Full jitter with a seeded Random(42): wait = random share of the ceiling ==
  after attempt 1: ceiling 1s -> wait 727ms
  after attempt 2: ceiling 2s -> wait 1366ms
  after attempt 3: ceiling 4s -> wait 1234ms
  after attempt 4: ceiling 8s -> wait 2216ms
== Level 1 still holds ==
blank prompt: ValidationException - prompt is required
unknown model: ValidationException - Unknown model: model-xl
zero attempts: ValidationException - maxAttempts must be at least 1
cap below base: ValidationException - maxDelay must be at least baseDelay
```

### Walkthrough

- A: do baar 529, waits 1 s aur 2 s, teesri koshish `+3s` pe OK. Caller ko ek hi `OK` result mila, attempts ki kahani log mein.
- B: 429 ke saath `retry-after 3s`. Backoff 1 s hota, par server ne 3 bola, toh 3. Server ko pata hai capacity kab aayegi, hamara andaaza nahi.
- C aur D: 400 aur `x-should-retry: false` wala 500, dono ek hi attempt mein `NOT_RETRYABLE`. Inhe retry karna bas paisa aur rate limit jalana hai.
- E: har baar 503. Attempts `+0s`, `+1s`, `+3s`, `+7s`; chautha bhi fail toh `RETRIES_EXHAUSTED`.
- F: `retry-after` 30 s, deadline 20 s. Client 30 s sota nahi, turant `DEADLINE_EXCEEDED` lautata hai, taaki caller abhi kuch aur kar sake (Level 4 mein fallback).
- G: waits jud ke deadline paar karte hain. 15 s (`retry-after`) + 2 s = `+17s`; agla backoff 4 s, matlab `+21s`, jo 20 se zyada hai. Teesre attempt pe hi ruk gaya.
- "Fake time passed: 30s" = 3 (A) + 3 (B) + 7 (E) + 17 (G). Asli time lagbhag zero: yahi `Sleeper` ka fayda hai.
- Full jitter, seeded `Random(42)`: ceilings 1, 2, 4, 8 s, par waits 727, 1,366, 1,234, 2,216 ms. Hazaar clients ek saath fail hon, toh bhi wapas alag alag moments pe aayenge.

::: warn
Do common galtiyan: `retry-after` ko bhi jitter ya backoff se badal dena (server ki baat mat kaato), aur deadline sirf attempts pe lagana. "4 attempts" ka matlab 1 + 2 + 4 = 7 s bhi ho sakta hai aur ek 15 s ke `retry-after` ke saath 15 + 2 + 4 = 21 s bhi (G mein deadline ne yahi roka), ya do baar 15 s aaye toh 15 + 15 + 4 = 34 s. User ke liye limit time ki hai, attempts ki nahi.
:::

## Level 3: per-user daily token budget

::: interview
"Finance pareshan hai: ek internal script ne ek raat mein itne tokens jala diye jitne poori team ek hafte mein karti hai. Har user ka daily token budget lagao, plan ke hisaab se. Budget khatam toh model ko call hi mat karo. Aur yaad rakhna, ek hi user ki 20 requests ek saath aa sakti hain."
:::

### Kya badla aur kyun

1. **`TokenBudget` interface** (`tryReserve`, `settle`, `release`) aur uski implementation `DailyTokenBudget`. Interface isliye ki scale pe yahi Redis mein jaayega, aur client ko farak nahi padega.
2. **`UserPlan(dailyTokens, zone)`**: har user ka limit aur uska time zone; jo user map mein nahi, use default plan.
3. **`complete()` mein teen kadam jude.** Validation ke baad worst case reserve karo: estimated input + `maxTokens` (output `maxTokens` se zyada ho hi nahi sakta). Reserve na ho sake toh `REJECTED BUDGET_EXCEEDED`, provider ko call nahi. Jawab aaya toh `settle` asli usage se (vendor ka `usage.total()`), baaki wapas. Fail hua toh `finally` mein `release`.
4. **`Reservation` exactly ek baar close hota hai** (`AtomicBoolean`). Galti se do baar settle ya release kiya toh `IllegalStateException`: wo bug hai, chupchaap budget bigadna nahi.
5. `Status` mein `REJECTED`, `Reason` mein `BUDGET_EXCEEDED`, `Usage` mein `total()`. `validate()` ab estimate bhi lautata hai, taaki reserve ussi number pe ho.

Retry loop, `RetryPolicy`, `Jitter`, `Sleeper`, `ModelProvider`, `ScriptedProvider`, `ModelCatalog` aur errors bilkul nahi badle. Budget retry loop ke **bahar** hai: poori `complete()` ek reservation, chahe andar kitni bhi koshishein hon.

### Calendar day ya rolling 24 ghante?

| | Din, user ke zone mein | Rolling 24 ghante |
|---|---|---|
| State per user | Din, used, reserved: O(1) | Har request ka (time, tokens): O(requests) |
| User ko kya dikhta hai | "Aaj ka quota, raat 12 baje reset". Plans aur billing aise hi sochte hain | "Pichhle 24 ghante", reset ka time har request ke saath badalta hai |
| Boundary | 23:59 pe poora + 00:01 pe poora = 2 minute mein 2x | Nahi hota |
| Kis kaam ka | Cost control, plan quotas | Burst ya abuse control |

Humne din chuna, user ke zone mein. Is limit ka kaam roz ka kharcha bandhna hai, burst rokna nahi; burst ke liye alag rate limiter hota hai ([Rate limiting](#/topic/hld-20)). Midnight pe 2x ka risk bounded hai (ek din ka extra budget), aur ise interviewer ko khud bolo. Zone user ka, server ka nahi: IST user ka din London user ke din se saadhe paanch ghante pehle badalta hai (December mein; London ke summer time mein saadhe chaar).

### Reserve, settle, release: teen kadam kyun

Sirf "call se pehle check" kaafi nahi: 20 threads ek saath check karte hain, sabko budget dikhta hai, sab call karte hain. Sirf "call ke baad charge" bhi nahi: tab tak paisa jal chuka. Isliye:

- **Reserve worst case** check ke saath ek atomic step mein. Ab doosri thread ko wo tokens "used" dikhte hain, chahe call abhi chal rahi ho.
- **Settle** asli usage se. 218 reserve kiya, 29 laga, toh 29 charge aur 189 wapas.
- **Release** failure pe. Error response mein koi usage nahi, toh hum kuch charge nahi karte.

Do edge cases jo bolne chahiye. Ek: agar asli input estimate se zyada nikla (code, JSON, non-English text), toh settle phir bhi **asli** charge karta hai; used limit se thoda upar ja sakta hai aur agli request reject hogi. Isiliye estimator pessimistic hai. Do: call midnight ke aar-paar chali toh reservation naye din mein chala jaata hai aur settle naye din pe charge karta hai. Simple rule, bol ke tay karo.

### Thread safety: check aur reserve ek saath

Har user ka ek `Account` (`computeIfAbsent`), aur check + reserve `synchronized (account)` ke andar. Alag users ek doosre ko block nahi karte; ek user ki requests line mein lagti hain sirf us chhote hisaab ke liye, model call lock ke **bahar** hoti hai. Demo mein 20 threads ek saath u-9 ke liye chalte hain: har request 100 reserve karti hai aur 99 settle. 10 admit hone ke baad used + reserved kam se kam 990 hai, toh 11vi ke liye jagah kabhi nahi; aur jab tak 10 admit nahi hue, kisi ko reject karne ki wajah nahi. Isliye jawab har run mein exactly 10, chahe threads kisi bhi order mein chalein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B5, B6, F6, F7): OpenAI ka rule of thumb: English mein 1 token ≈ 4 characters ≈ 3/4 word; doosri languages mein zyada tokens. Anthropic koi tokenizer library publish nahi karta; pehle se count chahiye toh `POST /v1/messages/count_tokens`. Response ke `usage` mein `input_tokens`, `output_tokens`, `cache_creation_input_tokens` aur `cache_read_input_tokens` hain, aur kul input = cache read + cache creation + `input_tokens`. Prompt caching on hai toh budget kul input pe chalao, sirf `input_tokens` pe nahi, warna caching on hote hi users sasti dikhenge.
:::

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status { OK, FAILED, REJECTED }

    enum Reason { NONE, NOT_RETRYABLE, RETRIES_EXHAUSTED, DEADLINE_EXCEEDED, BUDGET_EXCEEDED }

    enum StopReason { END_TURN, MAX_TOKENS }

    /** What kind of provider failure this is, and whether sending the same request again can help. */
    enum ErrorKind {
        INVALID_REQUEST(false), AUTH(false), CLIENT_ERROR(false),
        RATE_LIMITED(true), SERVER_ERROR(true), OVERLOADED(true);

        final boolean retryable;
        ErrorKind(boolean retryable) { this.retryable = retryable; }

        static ErrorKind fromStatus(int status) {
            return switch (status) {
                case 400, 404, 413 -> INVALID_REQUEST;
                case 401, 403 -> AUTH;
                case 429 -> RATE_LIMITED;
                case 529 -> OVERLOADED;
                default -> status >= 500 ? SERVER_ERROR : CLIENT_ERROR;
            };
        }
    }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** What a vendor SDK throws: HTTP status, message, optional retry-after, and the x-should-retry header. */
    static final class ProviderException extends RuntimeException {
        final int status;
        final Integer retryAfterSeconds;      // null when the header was absent
        final boolean serverSaysNoRetry;      // x-should-retry: false

        ProviderException(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
            super(message);
            this.status = status; this.retryAfterSeconds = retryAfterSeconds; this.serverSaysNoRetry = serverSaysNoRetry;
        }
    }

    /** The typed error our client returns. Callers branch on kind and retryable(), never on message text. */
    record LlmError(ErrorKind kind, int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
        static LlmError from(ProviderException e) {
            return new LlmError(ErrorKind.fromStatus(e.status), e.status, e.getMessage(), e.retryAfterSeconds, e.serverSaysNoRetry);
        }

        boolean retryable() { return kind.retryable && !serverSaysNoRetry; }
    }

    /** Deterministic stand-in for a tokenizer. Real tokenizers differ by model and language (aie-01). */
    interface TokenCounter { int count(String text); }

    /** ceil(chars / charsPerToken); 0 for empty text. */
    record CharTokenCounter(int charsPerToken) implements TokenCounter {
        public int count(String text) {
            return text == null || text.isEmpty() ? 0 : (text.length() + charsPerToken - 1) / charsPerToken;
        }
    }

    record ModelSpec(String name, int contextWindow, int maxOutputTokens) {}

    /** The models this client may call. Unknown model = caller bug, caught before any network call. */
    static final class ModelCatalog {
        private final Map<String, ModelSpec> specs = new LinkedHashMap<>();

        ModelCatalog(List<ModelSpec> list) {
            for (ModelSpec s : list)
                if (specs.put(s.name(), s) != null) throw new ValidationException("Model listed twice: " + s.name());
        }

        ModelSpec require(String model) {
            ModelSpec s = specs.get(model);
            if (s == null) throw new ValidationException("Unknown model: " + model);
            return s;
        }
    }

    record ChatRequest(String model, String system, String prompt, int maxTokens) {
        ChatRequest {
            if (model == null || model.isBlank()) throw new ValidationException("model is required");
            if (prompt == null || prompt.isBlank()) throw new ValidationException("prompt is required");
            if (maxTokens < 1) throw new ValidationException("maxTokens must be at least 1");
            system = system == null ? "" : system;
        }
    }

    record Usage(int inputTokens, int outputTokens) {
        int total() { return inputTokens + outputTokens; }
    }

    record ModelReply(String text, StopReason stopReason, Usage usage) {}

    /** The seam: a vendor adapter in production, a scripted fake in tests and in this round. */
    interface ModelProvider {
        ModelReply call(ChatRequest request);   // throws ProviderException
    }

    record Failure(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {}

    /** Fake vendor: canned answers, scripted failures per model, and a log of what it was sent. No network. */
    static final class ScriptedProvider implements ModelProvider {
        private final CharTokenCounter tokenizer;      // the vendor's own count: real usage comes back in the response (aie-05)
        private final Map<String, String> answers = new HashMap<>();
        private final Map<String, Deque<Failure>> failures = new HashMap<>();
        private final List<String> seen = new ArrayList<>();

        ScriptedProvider(CharTokenCounter tokenizer) { this.tokenizer = tokenizer; }

        synchronized void answer(String prompt, String text) { answers.put(prompt, text); }

        /** The next `times` calls to this model fail like this. */
        synchronized void failNext(String model, int times, int status, String message, Integer retryAfterSeconds, boolean noRetry) {
            Deque<Failure> q = failures.computeIfAbsent(model, m -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(new Failure(status, message, retryAfterSeconds, noRetry));
        }

        void failNext(String model, int times, int status, String message) { failNext(model, times, status, message, null, false); }

        @Override public synchronized ModelReply call(ChatRequest r) {
            seen.add(r.model() + " <- " + r.prompt());
            Failure f = failures.getOrDefault(r.model(), new ArrayDeque<>()).poll();
            if (f != null) throw new ProviderException(f.status(), f.message(), f.retryAfterSeconds(), f.serverSaysNoRetry());
            String text = answers.getOrDefault(r.prompt(), "Answer to: " + r.prompt());
            int in = tokenizer.count(r.system()) + tokenizer.count(r.prompt());
            int out = tokenizer.count(text);
            if (out <= r.maxTokens()) return new ModelReply(text, StopReason.END_TURN, new Usage(in, out));
            String cut = text.substring(0, r.maxTokens() * tokenizer.charsPerToken());   // ran out of maxTokens
            return new ModelReply(cut, StopReason.MAX_TOKENS, new Usage(in, r.maxTokens()));
        }

        synchronized List<String> drainSeen() { List<String> out = List.copyOf(seen); seen.clear(); return out; }
    }

    /** Level 2: exponential backoff with a cap, max attempts, and one overall deadline per complete() call. */
    record RetryPolicy(int maxAttempts, Duration baseDelay, Duration maxDelay, Duration deadline) {
        RetryPolicy {
            if (maxAttempts < 1) throw new ValidationException("maxAttempts must be at least 1");
            if (baseDelay == null || !baseDelay.isPositive()) throw new ValidationException("baseDelay must be positive");
            if (maxDelay == null || maxDelay.compareTo(baseDelay) < 0) throw new ValidationException("maxDelay must be at least baseDelay");
            if (deadline == null || !deadline.isPositive()) throw new ValidationException("deadline must be positive");
        }

        /** Ceiling of the wait after attempt n (1-based): base x 2^(n-1), never above maxDelay. */
        Duration backoff(int attempt) {
            Duration d = baseDelay.multipliedBy(1L << Math.min(attempt - 1, 20));
            return d.compareTo(maxDelay) > 0 ? maxDelay : d;
        }
    }

    /** Spreads retries out, so a thousand clients do not all come back at the same moment. */
    interface Jitter {
        Duration apply(Duration ceiling);

        Jitter NONE = ceiling -> ceiling;                     // demo: exact waits, easy to check by hand

        static Jitter full(Random random) {                   // production: uniform in [0, ceiling]
            return ceiling -> Duration.ofMillis((long) (random.nextDouble() * ceiling.toMillis()));
        }
    }

    /** The only way the client waits. Production: Thread.sleep. Demo: move the fake clock forward. */
    interface Sleeper { void sleep(Duration d); }

    /** One line of the attempt log: when (offset from the start of the call), which model, what happened, what next. */
    record Attempt(int number, Duration at, String model, String result, String next) {}

    /** What one model gave us after its retries: a reply, or the last error and why we stopped. */
    record Outcome(ModelReply reply, LlmError error, Reason reason) {}

    record LlmResult(String id, Status status, Reason reason, String model, String text, StopReason stopReason,
                     Usage usage, LlmError error, List<Attempt> attempts) {}

    /** Level 3: a user's daily allowance, in the user's own time zone. */
    record UserPlan(long dailyTokens, ZoneId zone) {
        UserPlan {
            if (dailyTokens < 1) throw new ValidationException("dailyTokens must be at least 1");
            Objects.requireNonNull(zone, "zone");
        }
    }

    /** A hold on part of a user's budget. Closed exactly once: by settle() or by release(). */
    static final class Reservation {
        final String userId;
        final long tokens;
        private final AtomicBoolean closed = new AtomicBoolean();

        Reservation(String userId, long tokens) { this.userId = userId; this.tokens = tokens; }

        void close() { if (!closed.compareAndSet(false, true)) throw new IllegalStateException("Reservation already closed"); }
        boolean isClosed() { return closed.get(); }
    }

    interface TokenBudget {
        Optional<Reservation> tryReserve(String userId, long tokens);   // empty = would go over the limit
        void settle(Reservation r, long actualTokens);                  // success: charge what was really used
        void release(Reservation r);                                     // failure: give the hold back
    }

    record BudgetView(LocalDate day, ZoneId zone, long used, long reserved, long limit) {}

    /** Tokens per calendar day in the user's zone. Check and reserve happen under the user's own lock. */
    static final class DailyTokenBudget implements TokenBudget {
        private static final class Account {
            LocalDate day;
            long used;
            long reserved;
        }

        private final Clock clock;
        private final Map<String, UserPlan> plans;
        private final UserPlan defaultPlan;
        private final Map<String, Account> accounts = new ConcurrentHashMap<>();

        DailyTokenBudget(Clock clock, Map<String, UserPlan> plans, UserPlan defaultPlan) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.plans = Map.copyOf(plans);
            this.defaultPlan = Objects.requireNonNull(defaultPlan, "defaultPlan");
        }

        UserPlan planFor(String userId) { return plans.getOrDefault(userId, defaultPlan); }

        @Override public Optional<Reservation> tryReserve(String userId, long tokens) {
            UserPlan plan = planFor(userId);
            Account a = accounts.computeIfAbsent(userId, k -> new Account());
            synchronized (a) {                                    // one user's check and reserve are one step
                rollOver(a, plan);
                if (a.used + a.reserved + tokens > plan.dailyTokens()) return Optional.empty();
                a.reserved += tokens;
                return Optional.of(new Reservation(userId, tokens));
            }
        }

        @Override public void settle(Reservation r, long actualTokens) {
            r.close();                                            // a second settle/release throws, nothing changes
            Account a = accounts.get(r.userId);
            synchronized (a) {
                rollOver(a, planFor(r.userId));
                a.reserved -= r.tokens;
                a.used += actualTokens;                           // the real usage, even if it beats our estimate
            }
        }

        @Override public void release(Reservation r) {
            r.close();
            Account a = accounts.get(r.userId);
            synchronized (a) { a.reserved -= r.tokens; }
        }

        BudgetView view(String userId) {
            UserPlan plan = planFor(userId);
            Account a = accounts.computeIfAbsent(userId, k -> new Account());
            synchronized (a) {
                rollOver(a, plan);
                return new BudgetView(a.day, plan.zone(), a.used, a.reserved, plan.dailyTokens());
            }
        }

        /** A new day in the user's zone starts from zero. Holds of calls still in flight carry over. */
        private void rollOver(Account a, UserPlan plan) {
            LocalDate today = clock.instant().atZone(plan.zone()).toLocalDate();
            if (!today.equals(a.day)) { a.day = today; a.used = 0; }
        }
    }

    static final class LlmClient {
        private final ModelProvider provider;
        private final ModelCatalog catalog;
        private final TokenCounter estimator;      // our pre-flight estimate; deliberately pessimistic
        private final RetryPolicy policy;
        private final Jitter jitter;
        private final Clock clock;
        private final Sleeper sleeper;
        private final TokenBudget budget;
        private final AtomicLong seq = new AtomicLong();

        LlmClient(ModelProvider provider, ModelCatalog catalog, TokenCounter estimator,
                  RetryPolicy policy, Jitter jitter, Clock clock, Sleeper sleeper, TokenBudget budget) {
            this.provider = provider; this.catalog = catalog; this.estimator = estimator;
            this.policy = policy; this.jitter = jitter; this.clock = clock; this.sleeper = sleeper;
            this.budget = budget;
        }

        LlmResult complete(String userId, ChatRequest request) {
            int estimate = validate(userId, request);
            String id = "R-" + seq.incrementAndGet();
            // Level 3: hold the worst case before the call. Output can never exceed maxTokens.
            Optional<Reservation> held = budget.tryReserve(userId, estimate + request.maxTokens());
            if (held.isEmpty())
                return new LlmResult(id, Status.REJECTED, Reason.BUDGET_EXCEEDED, request.model(), "", null, null, null, List.of());
            Reservation reservation = held.get();
            try {
                List<Attempt> attempts = new ArrayList<>();
                Instant start = clock.instant();
                Outcome o = callWithRetries(request, start, start.plus(policy.deadline()), attempts);
                if (o.reply() == null)
                    return new LlmResult(id, Status.FAILED, o.reason(), request.model(), "", null, null, o.error(), List.copyOf(attempts));
                budget.settle(reservation, o.reply().usage().total());        // charge once, after all the retries
                return new LlmResult(id, Status.OK, Reason.NONE, request.model(), o.reply().text(), o.reply().stopReason(),
                        o.reply().usage(), null, List.copyOf(attempts));
            } finally {
                if (!reservation.isClosed()) budget.release(reservation);     // failed, or a bug threw: give it back
            }
        }

        /** Level 1 checks, unchanged. Returns our estimate of the input tokens. */
        private int validate(String userId, ChatRequest request) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (request == null) throw new ValidationException("request is required");
            ModelSpec spec = catalog.require(request.model());
            if (request.maxTokens() > spec.maxOutputTokens())
                throw new ValidationException("maxTokens " + request.maxTokens() + " is above " + spec.name()
                        + "'s limit of " + spec.maxOutputTokens());
            int estimate = estimator.count(request.system()) + estimator.count(request.prompt());
            if (estimate + request.maxTokens() > spec.contextWindow())
                throw new ValidationException("Needs ~" + (estimate + request.maxTokens()) + " tokens, "
                        + spec.name() + "'s window is " + spec.contextWindow());
            return estimate;
        }

        /** Calls one model until it answers, fails for good, runs out of attempts, or would pass the deadline. */
        private Outcome callWithRetries(ChatRequest request, Instant start, Instant deadline, List<Attempt> log) {
            for (int n = 1; ; n++) {
                Duration at = Duration.between(start, clock.instant());
                LlmError err;
                try {
                    ModelReply reply = provider.call(request);
                    log.add(new Attempt(n, at, request.model(), "OK", ""));
                    return new Outcome(reply, null, Reason.NONE);
                } catch (ProviderException e) {
                    err = LlmError.from(e);
                }
                String result = err.status() + " " + err.kind();
                if (!err.retryable()) {
                    log.add(new Attempt(n, at, request.model(), result, "stop: not retryable"));
                    return new Outcome(null, err, Reason.NOT_RETRYABLE);
                }
                if (n == policy.maxAttempts()) {
                    log.add(new Attempt(n, at, request.model(), result, "stop: max attempts"));
                    return new Outcome(null, err, Reason.RETRIES_EXHAUSTED);
                }
                boolean serverSaid = err.retryAfterSeconds() != null;      // the server knows better than our guess
                Duration wait = serverSaid ? Duration.ofSeconds(err.retryAfterSeconds()) : jitter.apply(policy.backoff(n));
                String why = serverSaid ? "retry-after" : "backoff";
                if (clock.instant().plus(wait).isAfter(deadline)) {        // sleeping cannot help: fail now
                    log.add(new Attempt(n, at, request.model(), result, "stop: " + why + " " + secs(wait) + " passes the deadline"));
                    return new Outcome(null, err, Reason.DEADLINE_EXCEEDED);
                }
                log.add(new Attempt(n, at, request.model(), result, "wait " + secs(wait) + " (" + why + ")"));
                sleeper.sleep(wait);
            }
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        synchronized void advance(Duration d) { now = now.plus(d); }
        void set(Instant t) { now = t; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static String secs(Duration d) {
        long ms = d.toMillis();
        return ms % 1000 == 0 ? (ms / 1000) + "s" : ms + "ms";
    }

    static void print(LlmResult r) {
        if (r.status() == Status.OK) {
            System.out.printf("  %-4s OK     %-11s %-10s in=%-3d out=%-3d \"%s\"%n", r.id(), r.model(), r.stopReason(),
                    r.usage().inputTokens(), r.usage().outputTokens(), r.text());
        } else if (r.status() == Status.REJECTED) {
            System.out.printf("  %-4s REJECTED %s%n", r.id(), r.reason());
        } else {
            System.out.printf("  %-4s FAILED %-11s %s, last error %s%n", r.id(), r.model(), r.reason(), describe(r.error()));
        }
        if (r.attempts().size() > 1 || r.status() == Status.FAILED)       // the log only when something happened
            for (Attempt a : r.attempts())
                System.out.println(String.format("       #%d +%-4s %-20s %s", a.number(), secs(a.at()), a.result(), a.next()).stripTrailing());
    }

    static String describe(LlmError e) {
        return e.status() + " " + e.kind() + " \"" + e.message() + "\""
                + (e.retryAfterSeconds() == null ? "" : " retry-after=" + e.retryAfterSeconds() + "s")
                + (e.serverSaysNoRetry() ? " x-should-retry=false" : "");
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static final String SYSTEM = "You are Tealcart's support assistant.";

    static ChatRequest ask(String model, String prompt, int maxTokens) { return new ChatRequest(model, SYSTEM, prompt, maxTokens); }

    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH);

    static void printBudget(DailyTokenBudget budget, String userId) {
        BudgetView v = budget.view(userId);
        System.out.printf("    budget %s: %s (%s) used %d / %d, reserved %d%n", userId, DAY.format(v.day()), v.zone(),
                v.used(), v.limit(), v.reserved());
    }

    public static void main(String[] args) throws Exception {
        ModelCatalog catalog = new ModelCatalog(List.of(
                new ModelSpec("model-large", 4_000, 1_000), new ModelSpec("model-small", 2_000, 500)));
        ScriptedProvider provider = new ScriptedProvider(new CharTokenCounter(4));
        provider.answer("What is an SLA?", "An SLA is the time we promise to reply to or fix a ticket.");
        provider.answer("Summarise ticket T-101", "Asha says the refund for order 42 is late and wants an update today.");
        provider.answer("Tag ticket T-9", "tags: " + "billing refund delay ".repeat(20));
        ZoneId ist = ZoneId.of("Asia/Kolkata"), london = ZoneId.of("Europe/London");
        MutableClock clock = new MutableClock(Instant.parse("2026-12-14T17:00:00Z"), ist);   // Mon 22:30 IST, 17:00 London
        RetryPolicy policy = new RetryPolicy(4, Duration.ofSeconds(1), Duration.ofSeconds(8), Duration.ofSeconds(20));
        DailyTokenBudget budget = new DailyTokenBudget(clock, Map.of(
                "u-1", new UserPlan(300, ist), "u-2", new UserPlan(300, london), "u-9", new UserPlan(1_000, ist)),
                new UserPlan(150, ist));
        LlmClient client = new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE, clock, clock::advance, budget);
        ChatRequest sla = ask("model-large", "What is an SLA?", 200);           // worst case 13 + 5 + 200 = 218

        System.out.println("== Reserve the worst case, settle to actual (u-1: 300 tokens/day) ==");
        print(client.complete("u-1", sla));
        printBudget(budget, "u-1");
        print(client.complete("u-1", ask("model-large", "Summarise ticket T-101", 60)));
        printBudget(budget, "u-1");

        System.out.println("== The worst case must fit, not the likely case ==");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 250)));   // 62 + 268 > 300
        print(client.complete("u-1", sla));                                            // 62 + 218 = 280
        printBudget(budget, "u-1");
        print(client.complete("u-3", ask("model-large", "What is an SLA?", 132)));    // default plan: 18 + 132 = 150, exactly
        print(client.complete("u-3", ask("model-large", "What is an SLA?", 132)));    // 29 + 150 > 150
        printBudget(budget, "u-3");

        System.out.println("== Retries are charged once, failures cost nothing ==");
        ChatRequest short100 = ask("model-large", "What is an SLA?", 100);       // worst case 118
        provider.failNext("model-large", 2, 529, "Overloaded");
        print(client.complete("u-1", short100));
        printBudget(budget, "u-1");
        provider.failNext("model-large", 1, 400, "Unsupported field: top_k");
        print(client.complete("u-1", short100));
        printBudget(budget, "u-1");

        System.out.println("== Midnight is per user zone ==");
        print(client.complete("u-2", sla));
        clock.set(Instant.parse("2026-12-14T18:30:00Z"));                      // Tue 00:00 IST, still Mon 18:30 in London
        printBudget(budget, "u-1");
        printBudget(budget, "u-2");
        clock.set(Instant.parse("2026-12-15T00:00:00Z"));                      // Tue 00:00 in London
        printBudget(budget, "u-2");
        System.out.println("  provider calls so far: " + provider.drainSeen().size());

        System.out.println("== Concurrency: 20 calls at once for u-9 (1000/day), worst case 100 each ==");
        ChatRequest tag = new ChatRequest("model-large", null, "Tag ticket T-9", 95);   // 5 + 95 = 100 reserved, 4 + 95 = 99 used
        ExecutorService pool = Executors.newFixedThreadPool(20);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<LlmResult>> futures = new ArrayList<>();
        for (int i = 0; i < 20; i++)
            futures.add(pool.submit(() -> { go.await(); return client.complete("u-9", tag); }));
        go.countDown();
        int ok = 0, rejected = 0;
        for (Future<LlmResult> f : futures) {
            LlmResult r = f.get();
            if (r.status() == Status.OK) ok++;
            else if (r.reason() == Reason.BUDGET_EXCEEDED) rejected++;
        }
        pool.shutdown();
        System.out.println("  " + ok + " OK, " + rejected + " BUDGET_EXCEEDED, provider calls: " + provider.drainSeen().size());
        printBudget(budget, "u-9");

        System.out.println("== Earlier levels still hold ==");
        expectError("blank prompt", () -> ask("model-large", "  ", 200));
        expectError("unknown model", () -> client.complete("u-1", ask("model-xl", "Hi", 200)));
        expectError("zero budget plan", () -> new UserPlan(0, ist));
        Reservation r = budget.tryReserve("u-3", 10).orElseThrow();
        budget.release(r);
        expectError("release twice", () -> budget.release(r));
        printBudget(budget, "u-3");
    }
}
```

```output
== Reserve the worst case, settle to actual (u-1: 300 tokens/day) ==
  R-1  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 29 / 300, reserved 0
  R-2  OK     model-large END_TURN   in=16  out=17  "Asha says the refund for order 42 is late and wants an update today."
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 62 / 300, reserved 0
== The worst case must fit, not the likely case ==
  R-3  REJECTED BUDGET_EXCEEDED
  R-4  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 91 / 300, reserved 0
  R-5  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
  R-6  REJECTED BUDGET_EXCEEDED
    budget u-3: Mon 14 Dec (Asia/Kolkata) used 29 / 150, reserved 0
== Retries are charged once, failures cost nothing ==
  R-7  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   529 OVERLOADED       wait 1s (backoff)
       #2 +1s   529 OVERLOADED       wait 2s (backoff)
       #3 +3s   OK
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 120 / 300, reserved 0
  R-8  FAILED model-large NOT_RETRYABLE, last error 400 INVALID_REQUEST "Unsupported field: top_k"
       #1 +0s   400 INVALID_REQUEST  stop: not retryable
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 120 / 300, reserved 0
== Midnight is per user zone ==
  R-9  OK     model-large END_TURN   in=14  out=15  "An SLA is the time we promise to reply to or fix a ticket."
    budget u-1: Tue 15 Dec (Asia/Kolkata) used 0 / 300, reserved 0
    budget u-2: Mon 14 Dec (Europe/London) used 29 / 300, reserved 0
    budget u-2: Tue 15 Dec (Europe/London) used 0 / 300, reserved 0
  provider calls so far: 9
== Concurrency: 20 calls at once for u-9 (1000/day), worst case 100 each ==
  10 OK, 10 BUDGET_EXCEEDED, provider calls: 10
    budget u-9: Tue 15 Dec (Asia/Kolkata) used 990 / 1000, reserved 0
== Earlier levels still hold ==
blank prompt: ValidationException - prompt is required
unknown model: ValidationException - Unknown model: model-xl
zero budget plan: ValidationException - dailyTokens must be at least 1
release twice: IllegalStateException - Reservation already closed
    budget u-3: Tue 15 Dec (Asia/Kolkata) used 0 / 150, reserved 0
```

### Walkthrough

- R-1: reserve 13 + 5 + 200 = 218, asli 14 + 15 = 29. Used 29, reserved 0. R-2: reserve 13 + 8 + 60 = 81, asli 33, used 62.
- R-3: `maxTokens` 250, worst case 268; 62 + 268 = 330 > 300, toh `REJECTED`, provider ko call nahi. Asli jawab shayad 29 ka hota, par hum worst case pe chalte hain. R-4 ka worst case 218: 62 + 218 = 280, chal gaya, used 91.
- R-5: u-3 default plan (150) pe hai, worst case exactly 150. `<=` hai, toh allowed (boundary). R-6: 29 + 150 = 179, `REJECTED`, jabki asli kharcha 58 hi hota.
- R-7: do baar 529, teesri baar OK. Charge ek hi baar, 29: used 91 → 120. R-8: 400, reservation (118) wapas, used 120 hi raha.
- Midnight: clock 18:30 UTC = IST mein Tue 00:00. u-1 ka naya din, used 0. u-2 London mein hai jahan abhi Mon 18:30 hai, uska 29 baaki. 00:00 UTC pe London ka bhi naya din.
- Concurrency: 20 parallel calls, exactly 10 OK, 10 `BUDGET_EXCEEDED`, provider calls 10, aur used 990 = 10 × 99. Limit kabhi paar nahi hui.
- "release twice": `IllegalStateException`, budget nahi bigda.

::: warn
Sabse common galti: `if (used + estimate <= limit) { call(); used += actual; }`. Do threads ek saath check paas karte hain aur dono call karte hain: overspend. Doosri: sirf input reserve karna (output aksar input se mehenga hai), ya failure pe release bhoolna: user ka budget "ghost" reservations se bhar jaata hai aur wo bina kuch kiye block.
:::

## Level 4: fallback model, cost, response cache

::: interview
"Teen cheezein. Ek: pichhle hafte primary model aadha ghanta overloaded tha aur saari requests fail hui. Ek sasta fallback model rakho. Do: finance ko har user ka kharcha dollars mein chahiye, model ke hisaab se. Teen: hamare FAQ bot pe same sawaal din mein hazaar baar aata hai; har baar model ko kyun bulana? Cache karo, par sirf jahan safe ho."
:::

### Kya badla aur kyun

1. **Fallback map** `model-large → model-small`, constructor mein validate: dono catalog mein hon, koi model khud ka fallback na ho. Config ki galti startup pe fail ho, pehle outage pe nahi.
2. **Fallback ke rules** `callModels()` mein (table neeche). Primary aur fallback ek hi deadline share karte hain, aur fallback pe jaane se pehle request us model pe bhi fit honi chahiye (`ModelSpec.fits`), warna `SKIPPED`. `callWithRetries` ko `hasFallback` flag mila: 529 aaye aur request fallback pe fit ho toh primary pe retries nahi, turant switch. Fit na ho toh switch ki jagah hi nahi, isliye primary ke normal retries chalte hain; warna ek akela 529 hi wo request maar deta jo Level 2 mein retry se chal jaati. Attempt numbering dono models pe chalti hai.
3. **`PriceTable` aur `CostLedger`.** Price `BigDecimal` mein, USD per million tokens. Cost = in × input price + out × output price, phir `movePointLeft(6)`: exact, koi rounding nahi (rounding sirf invoice pe). Charge us model ke rate pe jisne **jawab diya**. `CostLedger` user + model ke hisaab se `merge` karta hai, jo per key atomic hai. Startup check: catalog ke har model ka price ho.
4. **Budget tokens mein hi raha.** Settle asli usage se, model koi bhi ho. Agar product "rupees per day" bole, toh reserve worst case ki cost primary (sabse mehenge) ke rate pe karo; bol do, code mat karo.
5. **`ChatRequest` ko `cacheable` field mila**, default `false`, aur purana 4-argument constructor zinda hai: Level 1–3 ka har call bina badle compile hota hai. Sirf caller jaanta hai ki "same jawab sabke liye theek hai".
6. **`ResponseCache`**: key `CacheKey(model, normalised system, normalised prompt, maxTokens)`. Normalise = strip + whitespace collapse, taaki "What is   an SLA?" alag key na bane. TTL injected clock pe; entry `expiresAt` pe exactly expire. Cache **budget se pehle** dekha jaata hai: hit pe na tokens, na paisa, chahe user ka budget khatam ho. Cache mein sirf wo `OK` jawab jaata hai jo **maange gaye model** ne diya; fallback ka jawab nahi.
7. **Single-flight.** Cache miss pe 10 threads ek saath aaye toh model ko ek hi baar bulao (details neeche).

`ModelProvider`, `ScriptedProvider`, `DailyTokenBudget`, `Reservation`, `RetryPolicy`, `Jitter`, `Sleeper`, `ErrorKind` aur `LlmError` nahi badle. `ModelCatalog` ko bas `names()` aur `ModelSpec` ko `fits()` mila; `LlmResult` mein `cost`, `fallback` aur `fromCache` jude; `Reason` mein `OVERLOADED`, jo sirf andar ka signal hai ("primary chhodo, fallback pe jao") aur final result tak nahi pahunchta.

### Fallback kab, kab nahi

| Primary ka haal | Kya karte hain | Kyun |
|---|---|---|
| 529 overloaded, fallback configured aur request us pe fit | Turant fallback | Busy model pe retries uska load aur badhate hain |
| 429 ya 5xx | Pehle Level 2 ke retries, phir fallback | Aksar transient, aur primary ka jawab behtar hai |
| 400, 401, 403 | `FAILED`, fallback nahi | Request ya key ki galti; fallback pe bhi fail hogi, ya bug chhup jaayega |
| Request fallback pe fit nahi | Primary ke poore retries (529 pe bhi), phir fallback `SKIPPED`, `FAILED` | Fallback ki limits alag ho sakti hain; wahi validation dobara, aur primary call se pehle, taaki 529 pe retries na chhootein |
| Dono fail | `FAILED`, reservation wapas | Caller ko last error aur poora attempt log milta hai |

Do cases jo table mein nahi hain. Ek: 500 ke saath `x-should-retry: false` aaye toh primary pe retry nahi hota (server ne mana kiya), par fallback pe jaate hain, kyunki ye primary ki haalat hai, request ki galti nahi. Do: spend-cap wala 429 (`retry-after` ke bina) retry se kabhi theek nahi hota, par hamara code use baaki 429 se alag nahi pehchaanta aur poore retries chala deta hai. Production mein error body ka type/message dekh ke use non-retryable maano aur alert bhejo; interview mein ye bol dena kaafi hai.

Fallback model ka bhi eval chahiye, warna jis din zaroorat padegi us din pata chalega ki wo hamare prompt pe kaam hi nahi karta ([aie-03](#/topic/aie-03)). Aur jawab ke saath `fallback=true` lautao, taaki UI "basic mode" dikha sake aur metrics mein fallback rate dikhe.

### Response cache vs prompt caching

Interviewer zaroor poochega: "vendor ke paas prompt caching hai na, phir apna cache kyun?" Dono alag cheezein hain:

| | Response cache (hamara) | Prompt caching (vendor ka) |
|---|---|---|
| Kahan | Hamari service mein | Vendor ke servers pe |
| Hit pe | Model call hi nahi: $0, lagbhag 0 ms | Call hoti hai; cached prefix sasta padta hai aur TTFT kam |
| Kab hit | Poori request same (normalised) | Sirf shuru ka prefix same |
| Risk | Purana jawab, ya ek user ka jawab doosre ko | Write pe extra paisa; prefix badla toh miss |
| Kiske liye | FAQ, classification, "same input, same output" wale kaam | Lambe stable system prompts, documents, chat history |

Kya cache **nahi** karna: jisme user ka private data hai (hamari key mein user nahi, toh doosre user ko jawab mil jaayega), time-sensitive sawaal ("aaj ki date"), creative kaam jahan har baar naya jawab chahiye, aur tool calls ya side effects wali requests. Isliye `cacheable` default `false` aur caller ka faisla. Prompt caching ka layout aur cost [Context engineering](#/topic/aie-07) mein hai.

### Single-flight: ek miss, ek call

FAQ pe naya sawaal aaya aur 10 users ne ek saath poocha: sab ko miss, sab model bulaate, 10 guna paisa. Ye cache stampede hai ([Caching](#/topic/hld-13)). Fix: `inFlight` map mein key → `CompletableFuture`. Pehla thread (leader) `putIfAbsent` jeet ke model bulata hai; baaki uska future `join` karte hain aur jawab `fromCache` ki tarah lete hain, bina budget ke. Teen details jo isse sahi banati hain:

- Leader `putIfAbsent` ke baad cache **dobara** dekhta hai: ho sakta hai pichhla leader beech mein cache bhar ke nikal gaya ho.
- Leader cache mein `put` pehle karta hai, future complete baad mein, aur `inFlight` se hatata sabse baad mein. Isliye koi thread "na cache mein, na in-flight" wale gap mein nahi girta.
- Sirf `OK` jawab share hota hai. Leader ka `REJECTED` (uska apna budget) ya `FAILED` doosron pe nahi thopa jaata: wo apni call khud karte hain.
- Demo mein followers `join()` bina timeout ke karte hain. Leader atak jaaye toh followers bhi user ki 20 s deadline ke paar atke rahenge; production mein bachi hui deadline tak hi ruko (`orTimeout(remaining)`), phir timeout pe `FAILED`.

```mermaid
flowchart TD
    A["complete(userId, request)"] --> V{"valid?"}
    V -->|no| X["ValidationException"]
    V -->|yes| C{"cacheable and a hit?"}
    C -->|yes| H["OK from cache: no tokens, $0"]
    C -->|no| B{"reserve worst case?"}
    B -->|no| R["REJECTED BUDGET_EXCEEDED"]
    B -->|yes| P["primary, with retries"]
    P -->|OK| S["settle tokens, charge cost, cache put"]
    P -->|"429, 5xx, 529"| F["fallback, with retries"]
    P -->|"400, 401, 403"| E["FAILED, release"]
    F -->|OK| S
    F -->|fails| E
```

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, G1): demo ke prices illustrative hain. Ek asli primary/fallback jodi: `claude-sonnet-5-5` $2 input / $10 output aur `claude-haiku-5-5` $0.10 / $0.50 per million tokens (Haiku pe 100K tokens se bade prompts $0.50 / $2.50). Prompt caching mein 5-minute write 1.25x aur 1-hour write 2x base input, read default 0.1x (Opus 5.5 / Sonnet 5.5 pe 0.05x). Price table config mein rakho, code mein nahi: ye numbers badalte rehte hain.
:::

```java run
import java.math.BigDecimal;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status { OK, FAILED, REJECTED }

    enum Reason { NONE, NOT_RETRYABLE, RETRIES_EXHAUSTED, DEADLINE_EXCEEDED, OVERLOADED, BUDGET_EXCEEDED }

    enum StopReason { END_TURN, MAX_TOKENS }

    /** What kind of provider failure this is, and whether sending the same request again can help. */
    enum ErrorKind {
        INVALID_REQUEST(false), AUTH(false), CLIENT_ERROR(false),
        RATE_LIMITED(true), SERVER_ERROR(true), OVERLOADED(true);

        final boolean retryable;
        ErrorKind(boolean retryable) { this.retryable = retryable; }

        static ErrorKind fromStatus(int status) {
            return switch (status) {
                case 400, 404, 413 -> INVALID_REQUEST;
                case 401, 403 -> AUTH;
                case 429 -> RATE_LIMITED;
                case 529 -> OVERLOADED;
                default -> status >= 500 ? SERVER_ERROR : CLIENT_ERROR;
            };
        }
    }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** What a vendor SDK throws: HTTP status, message, optional retry-after, and the x-should-retry header. */
    static final class ProviderException extends RuntimeException {
        final int status;
        final Integer retryAfterSeconds;      // null when the header was absent
        final boolean serverSaysNoRetry;      // x-should-retry: false

        ProviderException(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
            super(message);
            this.status = status; this.retryAfterSeconds = retryAfterSeconds; this.serverSaysNoRetry = serverSaysNoRetry;
        }
    }

    /** The typed error our client returns. Callers branch on kind and retryable(), never on message text. */
    record LlmError(ErrorKind kind, int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {
        static LlmError from(ProviderException e) {
            return new LlmError(ErrorKind.fromStatus(e.status), e.status, e.getMessage(), e.retryAfterSeconds, e.serverSaysNoRetry);
        }

        boolean retryable() { return kind.retryable && !serverSaysNoRetry; }
    }

    /** Deterministic stand-in for a tokenizer. Real tokenizers differ by model and language (aie-01). */
    interface TokenCounter { int count(String text); }

    /** ceil(chars / charsPerToken); 0 for empty text. */
    record CharTokenCounter(int charsPerToken) implements TokenCounter {
        public int count(String text) {
            return text == null || text.isEmpty() ? 0 : (text.length() + charsPerToken - 1) / charsPerToken;
        }
    }

    record ModelSpec(String name, int contextWindow, int maxOutputTokens) {
        boolean fits(int estimatedInput, int maxTokens) {
            return maxTokens <= maxOutputTokens && estimatedInput + maxTokens <= contextWindow;
        }
    }

    /** The models this client may call. Unknown model = caller bug, caught before any network call. */
    static final class ModelCatalog {
        private final Map<String, ModelSpec> specs = new LinkedHashMap<>();

        ModelCatalog(List<ModelSpec> list) {
            for (ModelSpec s : list)
                if (specs.put(s.name(), s) != null) throw new ValidationException("Model listed twice: " + s.name());
        }

        ModelSpec require(String model) {
            ModelSpec s = specs.get(model);
            if (s == null) throw new ValidationException("Unknown model: " + model);
            return s;
        }

        Set<String> names() { return specs.keySet(); }
    }

    /** Level 4 adds `cacheable`: only the caller knows if the same answer is fine for everyone. */
    record ChatRequest(String model, String system, String prompt, int maxTokens, boolean cacheable) {
        ChatRequest {
            if (model == null || model.isBlank()) throw new ValidationException("model is required");
            if (prompt == null || prompt.isBlank()) throw new ValidationException("prompt is required");
            if (maxTokens < 1) throw new ValidationException("maxTokens must be at least 1");
            system = system == null ? "" : system;
        }

        ChatRequest(String model, String system, String prompt, int maxTokens) {    // Level 1-3 callers compile unchanged
            this(model, system, prompt, maxTokens, false);
        }

        ChatRequest withModel(String other) { return new ChatRequest(other, system, prompt, maxTokens, cacheable); }
    }

    record Usage(int inputTokens, int outputTokens) {
        int total() { return inputTokens + outputTokens; }
    }

    record ModelReply(String text, StopReason stopReason, Usage usage) {}

    /** The seam: a vendor adapter in production, a scripted fake in tests and in this round. */
    interface ModelProvider {
        ModelReply call(ChatRequest request);   // throws ProviderException
    }

    record Failure(int status, String message, Integer retryAfterSeconds, boolean serverSaysNoRetry) {}

    /** Fake vendor: canned answers, scripted failures per model, and a log of what it was sent. No network. */
    static final class ScriptedProvider implements ModelProvider {
        private final CharTokenCounter tokenizer;      // the vendor's own count: real usage comes back in the response (aie-05)
        private final Map<String, String> answers = new HashMap<>();
        private final Map<String, Deque<Failure>> failures = new HashMap<>();
        private final List<String> seen = new ArrayList<>();

        ScriptedProvider(CharTokenCounter tokenizer) { this.tokenizer = tokenizer; }

        synchronized void answer(String prompt, String text) { answers.put(prompt, text); }

        /** The next `times` calls to this model fail like this. */
        synchronized void failNext(String model, int times, int status, String message, Integer retryAfterSeconds, boolean noRetry) {
            Deque<Failure> q = failures.computeIfAbsent(model, m -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(new Failure(status, message, retryAfterSeconds, noRetry));
        }

        void failNext(String model, int times, int status, String message) { failNext(model, times, status, message, null, false); }

        @Override public synchronized ModelReply call(ChatRequest r) {
            seen.add(r.model() + " <- " + r.prompt());
            Failure f = failures.getOrDefault(r.model(), new ArrayDeque<>()).poll();
            if (f != null) throw new ProviderException(f.status(), f.message(), f.retryAfterSeconds(), f.serverSaysNoRetry());
            String text = answers.getOrDefault(r.prompt(), "Answer to: " + r.prompt());
            int in = tokenizer.count(r.system()) + tokenizer.count(r.prompt());
            int out = tokenizer.count(text);
            if (out <= r.maxTokens()) return new ModelReply(text, StopReason.END_TURN, new Usage(in, out));
            String cut = text.substring(0, r.maxTokens() * tokenizer.charsPerToken());   // ran out of maxTokens
            return new ModelReply(cut, StopReason.MAX_TOKENS, new Usage(in, r.maxTokens()));
        }

        synchronized List<String> drainSeen() { List<String> out = List.copyOf(seen); seen.clear(); return out; }
    }

    /** Level 2: exponential backoff with a cap, max attempts, and one overall deadline per complete() call. */
    record RetryPolicy(int maxAttempts, Duration baseDelay, Duration maxDelay, Duration deadline) {
        RetryPolicy {
            if (maxAttempts < 1) throw new ValidationException("maxAttempts must be at least 1");
            if (baseDelay == null || !baseDelay.isPositive()) throw new ValidationException("baseDelay must be positive");
            if (maxDelay == null || maxDelay.compareTo(baseDelay) < 0) throw new ValidationException("maxDelay must be at least baseDelay");
            if (deadline == null || !deadline.isPositive()) throw new ValidationException("deadline must be positive");
        }

        /** Ceiling of the wait after attempt n (1-based): base x 2^(n-1), never above maxDelay. */
        Duration backoff(int attempt) {
            Duration d = baseDelay.multipliedBy(1L << Math.min(attempt - 1, 20));
            return d.compareTo(maxDelay) > 0 ? maxDelay : d;
        }
    }

    /** Spreads retries out, so a thousand clients do not all come back at the same moment. */
    interface Jitter {
        Duration apply(Duration ceiling);

        Jitter NONE = ceiling -> ceiling;                     // demo: exact waits, easy to check by hand

        static Jitter full(Random random) {                   // production: uniform in [0, ceiling]
            return ceiling -> Duration.ofMillis((long) (random.nextDouble() * ceiling.toMillis()));
        }
    }

    /** The only way the client waits. Production: Thread.sleep. Demo: move the fake clock forward. */
    interface Sleeper { void sleep(Duration d); }

    /** One line of the attempt log: when (offset from the start of the call), which model, what happened, what next. */
    record Attempt(int number, Duration at, String model, String result, String next) {}

    /** What one model gave us after its retries: a reply, or the last error and why we stopped. */
    record Outcome(ModelReply reply, LlmError error, Reason reason) {}

    /** Level 4 adds what it cost, whether the fallback answered, and whether it came from the cache. */
    record LlmResult(String id, Status status, Reason reason, String model, String text, StopReason stopReason,
                     Usage usage, LlmError error, List<Attempt> attempts, BigDecimal cost, boolean fallback, boolean fromCache) {}

    /** Level 3: a user's daily allowance, in the user's own time zone. */
    record UserPlan(long dailyTokens, ZoneId zone) {
        UserPlan {
            if (dailyTokens < 1) throw new ValidationException("dailyTokens must be at least 1");
            Objects.requireNonNull(zone, "zone");
        }
    }

    /** A hold on part of a user's budget. Closed exactly once: by settle() or by release(). */
    static final class Reservation {
        final String userId;
        final long tokens;
        private final AtomicBoolean closed = new AtomicBoolean();

        Reservation(String userId, long tokens) { this.userId = userId; this.tokens = tokens; }

        void close() { if (!closed.compareAndSet(false, true)) throw new IllegalStateException("Reservation already closed"); }
        boolean isClosed() { return closed.get(); }
    }

    interface TokenBudget {
        Optional<Reservation> tryReserve(String userId, long tokens);   // empty = would go over the limit
        void settle(Reservation r, long actualTokens);                  // success: charge what was really used
        void release(Reservation r);                                     // failure: give the hold back
    }

    record BudgetView(LocalDate day, ZoneId zone, long used, long reserved, long limit) {}

    /** Tokens per calendar day in the user's zone. Check and reserve happen under the user's own lock. */
    static final class DailyTokenBudget implements TokenBudget {
        private static final class Account {
            LocalDate day;
            long used;
            long reserved;
        }

        private final Clock clock;
        private final Map<String, UserPlan> plans;
        private final UserPlan defaultPlan;
        private final Map<String, Account> accounts = new ConcurrentHashMap<>();

        DailyTokenBudget(Clock clock, Map<String, UserPlan> plans, UserPlan defaultPlan) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.plans = Map.copyOf(plans);
            this.defaultPlan = Objects.requireNonNull(defaultPlan, "defaultPlan");
        }

        UserPlan planFor(String userId) { return plans.getOrDefault(userId, defaultPlan); }

        @Override public Optional<Reservation> tryReserve(String userId, long tokens) {
            UserPlan plan = planFor(userId);
            Account a = accounts.computeIfAbsent(userId, k -> new Account());
            synchronized (a) {                                    // one user's check and reserve are one step
                rollOver(a, plan);
                if (a.used + a.reserved + tokens > plan.dailyTokens()) return Optional.empty();
                a.reserved += tokens;
                return Optional.of(new Reservation(userId, tokens));
            }
        }

        @Override public void settle(Reservation r, long actualTokens) {
            r.close();                                            // a second settle/release throws, nothing changes
            Account a = accounts.get(r.userId);
            synchronized (a) {
                rollOver(a, planFor(r.userId));
                a.reserved -= r.tokens;
                a.used += actualTokens;                           // the real usage, even if it beats our estimate
            }
        }

        @Override public void release(Reservation r) {
            r.close();
            Account a = accounts.get(r.userId);
            synchronized (a) { a.reserved -= r.tokens; }
        }

        BudgetView view(String userId) {
            UserPlan plan = planFor(userId);
            Account a = accounts.computeIfAbsent(userId, k -> new Account());
            synchronized (a) {
                rollOver(a, plan);
                return new BudgetView(a.day, plan.zone(), a.used, a.reserved, plan.dailyTokens());
            }
        }

        /** A new day in the user's zone starts from zero. Holds of calls still in flight carry over. */
        private void rollOver(Account a, UserPlan plan) {
            LocalDate today = clock.instant().atZone(plan.zone()).toLocalDate();
            if (!today.equals(a.day)) { a.day = today; a.used = 0; }
        }
    }

    /** USD per million tokens. Illustrative numbers; real prices change, see the note box. */
    record Price(BigDecimal inputPerMTok, BigDecimal outputPerMTok) {}

    static final class PriceTable {
        private final Map<String, Price> prices;

        PriceTable(Map<String, Price> prices) { this.prices = Map.copyOf(prices); }

        boolean has(String model) { return prices.containsKey(model); }

        /** Exact: tokens x price / 1,000,000 is a shift of the decimal point. Round only on the invoice. */
        BigDecimal cost(String model, Usage u) {
            Price p = prices.get(model);
            return p.inputPerMTok().multiply(BigDecimal.valueOf(u.inputTokens()))
                    .add(p.outputPerMTok().multiply(BigDecimal.valueOf(u.outputTokens())))
                    .movePointLeft(6);
        }
    }

    record Spend(long inputTokens, long outputTokens, BigDecimal cost) {
        Spend plus(Spend o) { return new Spend(inputTokens + o.inputTokens, outputTokens + o.outputTokens, cost.add(o.cost)); }
    }

    /** Who spent what on which model. merge() makes each update atomic per key. */
    static final class CostLedger {
        private final Map<String, Spend> byUserAndModel = new ConcurrentHashMap<>();

        void charge(String userId, String model, Usage u, BigDecimal cost) {
            byUserAndModel.merge(userId + " " + model, new Spend(u.inputTokens(), u.outputTokens(), cost), Spend::plus);
        }

        SortedMap<String, Spend> report() { return new TreeMap<>(byUserAndModel); }
    }

    /** Same model + same normalised request = same key. Whitespace noise must not cause a miss. */
    record CacheKey(String model, String system, String prompt, int maxTokens) {
        static CacheKey of(ChatRequest r) { return new CacheKey(r.model(), norm(r.system()), norm(r.prompt()), r.maxTokens()); }
        private static String norm(String s) { return s.strip().replaceAll("\\s+", " "); }
    }

    /** Exact-match response cache with a TTL on the injected clock. Unbounded here; production adds a max size + LRU. */
    static final class ResponseCache {
        private record Entry(ModelReply reply, Instant expiresAt) {}

        private final Clock clock;
        private final Duration ttl;
        private final Map<CacheKey, Entry> entries = new ConcurrentHashMap<>();

        ResponseCache(Clock clock, Duration ttl) {
            if (ttl == null || !ttl.isPositive()) throw new ValidationException("ttl must be positive");
            this.clock = clock; this.ttl = ttl;
        }

        Optional<ModelReply> get(CacheKey key) {
            Entry e = entries.get(key);
            if (e == null) return Optional.empty();
            if (!clock.instant().isBefore(e.expiresAt())) {      // expired at exactly expiresAt
                entries.remove(key, e);
                return Optional.empty();
            }
            return Optional.of(e.reply());
        }

        void put(CacheKey key, ModelReply reply) { entries.put(key, new Entry(reply, clock.instant().plus(ttl))); }
    }

    static final class LlmClient {
        private final ModelProvider provider;
        private final ModelCatalog catalog;
        private final TokenCounter estimator;      // our pre-flight estimate; deliberately pessimistic
        private final RetryPolicy policy;
        private final Jitter jitter;
        private final Clock clock;
        private final Sleeper sleeper;
        private final TokenBudget budget;
        private final Map<String, String> fallbacks;                     // Level 4: primary -> fallback
        private final PriceTable prices;
        private final ResponseCache cache;
        private final CostLedger ledger;
        private final Map<CacheKey, CompletableFuture<LlmResult>> inFlight = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        LlmClient(ModelProvider provider, ModelCatalog catalog, TokenCounter estimator, RetryPolicy policy, Jitter jitter,
                  Clock clock, Sleeper sleeper, TokenBudget budget, Map<String, String> fallbacks, PriceTable prices,
                  ResponseCache cache, CostLedger ledger) {
            this.provider = provider; this.catalog = catalog; this.estimator = estimator;
            this.policy = policy; this.jitter = jitter; this.clock = clock; this.sleeper = sleeper;
            this.budget = budget; this.prices = prices; this.cache = cache; this.ledger = ledger;
            // Config mistakes fail at startup, not on the first outage.
            for (String m : catalog.names()) if (!prices.has(m)) throw new ValidationException("No price for " + m);
            fallbacks.forEach((primary, fb) -> {
                catalog.require(primary);
                catalog.require(fb);
                if (primary.equals(fb)) throw new ValidationException("Fallback of " + primary + " is itself");
            });
            this.fallbacks = Map.copyOf(fallbacks);
        }

        LlmResult complete(String userId, ChatRequest request) {
            int estimate = validate(userId, request);
            String id = "R-" + seq.incrementAndGet();
            if (!request.cacheable()) return callModels(id, userId, request, estimate);
            CacheKey key = CacheKey.of(request);
            Optional<ModelReply> hit = cache.get(key);
            if (hit.isPresent()) return fromCache(id, request.model(), hit.get(), false);   // before the budget: a hit is free
            CompletableFuture<LlmResult> mine = new CompletableFuture<>();
            CompletableFuture<LlmResult> running = inFlight.putIfAbsent(key, mine);
            if (running != null) {                                       // single-flight: same request already at the model
                LlmResult first = running.handle((r, e) -> r).join();
                if (first != null && first.status() == Status.OK)
                    return fromCache(id, first.model(), new ModelReply(first.text(), first.stopReason(), first.usage()), first.fallback());
                return callModels(id, userId, request, estimate);        // its failure may be its own (budget): try ours
            }
            try {
                hit = cache.get(key);                                    // it may have landed just before we registered
                LlmResult r = hit.isPresent() ? fromCache(id, request.model(), hit.get(), false)
                                              : callModels(id, userId, request, estimate);
                mine.complete(r);
                return r;
            } catch (RuntimeException e) {
                mine.completeExceptionally(e);
                throw e;
            } finally {
                inFlight.remove(key, mine);                              // after the cache put, so nobody falls in a gap
            }
        }

        /** Level 1 checks, unchanged. Returns our estimate of the input tokens. */
        private int validate(String userId, ChatRequest request) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (request == null) throw new ValidationException("request is required");
            ModelSpec spec = catalog.require(request.model());
            if (request.maxTokens() > spec.maxOutputTokens())
                throw new ValidationException("maxTokens " + request.maxTokens() + " is above " + spec.name()
                        + "'s limit of " + spec.maxOutputTokens());
            int estimate = estimator.count(request.system()) + estimator.count(request.prompt());
            if (estimate + request.maxTokens() > spec.contextWindow())
                throw new ValidationException("Needs ~" + (estimate + request.maxTokens()) + " tokens, "
                        + spec.name() + "'s window is " + spec.contextWindow());
            return estimate;
        }

        /** Level 3 budget around Level 2 retries, plus the Level 4 fallback, cost and cache write. */
        private LlmResult callModels(String id, String userId, ChatRequest request, int estimate) {
            Optional<Reservation> held = budget.tryReserve(userId, estimate + request.maxTokens());
            if (held.isEmpty()) return notOk(id, Status.REJECTED, Reason.BUDGET_EXCEEDED, request.model(), null, List.of());
            Reservation reservation = held.get();
            try {
                List<Attempt> attempts = new ArrayList<>();
                Instant start = clock.instant();
                Instant deadline = start.plus(policy.deadline());
                String fb = fallbacks.get(request.model());
                // Skip the primary's 529 retries only if the fallback can really take this request.
                boolean canFallback = fb != null && catalog.require(fb).fits(estimate, request.maxTokens());
                ChatRequest served = request;
                Outcome o = callWithRetries(request, start, deadline, attempts, canFallback);
                // Fall back only when the primary is unavailable. A 400 would fail on the fallback too.
                if (o.reply() == null && fb != null && o.error().kind().retryable) {
                    if (canFallback) {
                        served = request.withModel(fb);
                        o = callWithRetries(served, start, deadline, attempts, false);
                    } else {
                        attempts.add(new Attempt(attempts.size() + 1, Duration.between(start, clock.instant()), fb,
                                "SKIPPED", "request does not fit this model"));
                    }
                }
                if (o.reply() == null)
                    return notOk(id, Status.FAILED, o.reason(), served.model(), o.error(), attempts);
                Usage u = o.reply().usage();
                budget.settle(reservation, u.total());                              // tokens, whichever model answered
                BigDecimal cost = prices.cost(served.model(), u);                    // money, at the price of the model that answered
                ledger.charge(userId, served.model(), u, cost);
                boolean fallback = served != request;
                if (request.cacheable() && !fallback) cache.put(CacheKey.of(request), o.reply());  // never cache a degraded answer
                return new LlmResult(id, Status.OK, Reason.NONE, served.model(), o.reply().text(), o.reply().stopReason(),
                        u, null, List.copyOf(attempts), cost, fallback, false);
            } finally {
                if (!reservation.isClosed()) budget.release(reservation);           // failed, or a bug threw: give it back
            }
        }

        private LlmResult fromCache(String id, String model, ModelReply reply, boolean fallback) {
            return new LlmResult(id, Status.OK, Reason.NONE, model, reply.text(), reply.stopReason(), new Usage(0, 0),
                    null, List.of(), BigDecimal.ZERO, fallback, true);
        }

        private LlmResult notOk(String id, Status status, Reason reason, String model, LlmError error, List<Attempt> attempts) {
            return new LlmResult(id, status, reason, model, "", null, null, error, List.copyOf(attempts), BigDecimal.ZERO, false, false);
        }

        /** Calls one model until it answers, fails for good, runs out of attempts, or would pass the deadline. */
        private Outcome callWithRetries(ChatRequest request, Instant start, Instant deadline, List<Attempt> log,
                                        boolean hasFallback) {
            for (int n = 1; ; n++) {
                Duration at = Duration.between(start, clock.instant());
                int no = log.size() + 1;                                             // numbering runs across models
                LlmError err;
                try {
                    ModelReply reply = provider.call(request);
                    log.add(new Attempt(no, at, request.model(), "OK", ""));
                    return new Outcome(reply, null, Reason.NONE);
                } catch (ProviderException e) {
                    err = LlmError.from(e);
                }
                String result = err.status() + " " + err.kind();
                if (!err.retryable()) {
                    log.add(new Attempt(no, at, request.model(), result, "stop: not retryable"));
                    return new Outcome(null, err, Reason.NOT_RETRYABLE);
                }
                if (err.kind() == ErrorKind.OVERLOADED && hasFallback) {             // do not hammer a busy model
                    log.add(new Attempt(no, at, request.model(), result, "stop: switch to fallback"));
                    return new Outcome(null, err, Reason.OVERLOADED);
                }
                if (n == policy.maxAttempts()) {
                    log.add(new Attempt(no, at, request.model(), result, "stop: max attempts"));
                    return new Outcome(null, err, Reason.RETRIES_EXHAUSTED);
                }
                boolean serverSaid = err.retryAfterSeconds() != null;      // the server knows better than our guess
                Duration wait = serverSaid ? Duration.ofSeconds(err.retryAfterSeconds()) : jitter.apply(policy.backoff(n));
                String why = serverSaid ? "retry-after" : "backoff";
                if (clock.instant().plus(wait).isAfter(deadline)) {        // sleeping cannot help: fail now
                    log.add(new Attempt(no, at, request.model(), result, "stop: " + why + " " + secs(wait) + " passes the deadline"));
                    return new Outcome(null, err, Reason.DEADLINE_EXCEEDED);
                }
                log.add(new Attempt(no, at, request.model(), result, "wait " + secs(wait) + " (" + why + ")"));
                sleeper.sleep(wait);
            }
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        synchronized void advance(Duration d) { now = now.plus(d); }
        void set(Instant t) { now = t; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static String secs(Duration d) {
        long ms = d.toMillis();
        return ms % 1000 == 0 ? (ms / 1000) + "s" : ms + "ms";
    }

    static void print(LlmResult r) {
        if (r.status() == Status.OK) {
            String tag = r.fromCache() ? " cache" : r.fallback() ? " fallback" : "";
            System.out.printf("  %-4s OK     %-11s %-10s in=%-3d out=%-3d %-12s%-9s \"%s\"%n", r.id(), r.model(), r.stopReason(),
                    r.usage().inputTokens(), r.usage().outputTokens(), usd(r.cost()), tag, r.text());
        } else if (r.status() == Status.REJECTED) {
            System.out.printf("  %-4s REJECTED %s%n", r.id(), r.reason());
        } else {
            System.out.printf("  %-4s FAILED %-11s %s, last error %s%n", r.id(), r.model(), r.reason(), describe(r.error()));
        }
        if (r.attempts().size() > 1 || r.status() == Status.FAILED)       // the log only when something happened
            for (Attempt a : r.attempts())
                System.out.println(String.format("       #%d +%-4s %-11s %-20s %s", a.number(), secs(a.at()), a.model(),
                        a.result(), a.next()).stripTrailing());
    }

    static String usd(BigDecimal d) { return "$" + (d.signum() == 0 ? "0" : d.stripTrailingZeros().toPlainString()); }

    static String describe(LlmError e) {
        return e.status() + " " + e.kind() + " \"" + e.message() + "\""
                + (e.retryAfterSeconds() == null ? "" : " retry-after=" + e.retryAfterSeconds() + "s")
                + (e.serverSaysNoRetry() ? " x-should-retry=false" : "");
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static final String SYSTEM = "You are Tealcart's support assistant.";

    static ChatRequest ask(String model, String prompt, int maxTokens) { return new ChatRequest(model, SYSTEM, prompt, maxTokens); }

    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH);

    static void printBudget(DailyTokenBudget budget, String userId) {
        BudgetView v = budget.view(userId);
        System.out.printf("    budget %s: %s (%s) used %d / %d, reserved %d%n", userId, DAY.format(v.day()), v.zone(),
                v.used(), v.limit(), v.reserved());
    }

    public static void main(String[] args) throws Exception {
        ModelCatalog catalog = new ModelCatalog(List.of(
                new ModelSpec("model-large", 4_000, 1_000), new ModelSpec("model-small", 2_000, 500)));
        ScriptedProvider provider = new ScriptedProvider(new CharTokenCounter(4));
        provider.answer("What is an SLA?", "An SLA is the time we promise to reply to or fix a ticket.");
        provider.answer("Summarise ticket T-101", "Asha says the refund for order 42 is late and wants an update today.");
        provider.answer("What is a refund?", "A refund returns the money for an order to the customer.");
        ZoneId ist = ZoneId.of("Asia/Kolkata");
        MutableClock clock = new MutableClock(Instant.parse("2026-12-14T04:30:00Z"), ist);   // Mon 10:00 IST
        RetryPolicy policy = new RetryPolicy(4, Duration.ofSeconds(1), Duration.ofSeconds(8), Duration.ofSeconds(20));
        DailyTokenBudget budget = new DailyTokenBudget(clock, Map.of(
                "u-1", new UserPlan(5_000, ist), "u-2", new UserPlan(100, ist), "u-9", new UserPlan(1_000, ist)),
                new UserPlan(500, ist));
        PriceTable prices = new PriceTable(Map.of(
                "model-large", new Price(new BigDecimal("3.00"), new BigDecimal("15.00")),
                "model-small", new Price(new BigDecimal("0.25"), new BigDecimal("1.25"))));
        ResponseCache cache = new ResponseCache(clock, Duration.ofMinutes(10));
        CostLedger ledger = new CostLedger();
        LlmClient client = new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE, clock, clock::advance,
                budget, Map.of("model-large", "model-small"), prices, cache, ledger);
        ChatRequest sla = ask("model-large", "What is an SLA?", 200);

        System.out.println("== Fallback: model-large -> model-small ==");
        provider.failNext("model-large", 1, 529, "Overloaded");
        print(client.complete("u-1", sla));                                      // overloaded: switch at once
        provider.failNext("model-large", 4, 503, "Service unavailable");
        print(client.complete("u-1", sla));                                      // retries first, then the fallback
        provider.failNext("model-large", 1, 429, "Rate limit exceeded", 2, false);
        print(client.complete("u-1", sla));                                      // recovers on the primary
        provider.failNext("model-large", 1, 400, "Unsupported field: top_k");
        print(client.complete("u-1", sla));                                      // never fall back on a bad request
        provider.failNext("model-large", 1, 529, "Overloaded");
        provider.failNext("model-small", 4, 529, "Overloaded");
        print(client.complete("u-1", sla));                                      // both down
        provider.failNext("model-large", 4, 529, "Overloaded");
        print(client.complete("u-1", ask("model-large", "What is an SLA?", 800)));   // model-small allows 500
        System.out.println("  provider calls: " + provider.drainSeen().size());
        printBudget(budget, "u-1");

        System.out.println("== Response cache (TTL 10 min) ==");
        clock.set(Instant.parse("2026-12-14T05:00:00Z"));                      // 10:30 IST
        ChatRequest slaCached = new ChatRequest("model-large", SYSTEM, "What is an SLA?", 200, true);
        print(client.complete("u-1", slaCached));                                // miss: stored until 10:40
        print(client.complete("u-1", new ChatRequest("model-large", SYSTEM, "  What is   an SLA? ", 200, true)));
        print(client.complete("u-1", new ChatRequest("model-large", SYSTEM, "What is an SLA?", 100, true)));
        print(client.complete("u-1", sla));                                      // same text, not cacheable: fresh call
        printBudget(budget, "u-1");
        print(client.complete("u-2", sla));                                      // u-2 has 100 tokens/day
        print(client.complete("u-2", slaCached));                                // a hit costs no budget
        printBudget(budget, "u-2");
        ChatRequest t101 = new ChatRequest("model-large", SYSTEM, "Summarise ticket T-101", 200, true);
        provider.failNext("model-large", 1, 529, "Overloaded");
        print(client.complete("u-1", t101));                                     // fallback answer: not cached
        print(client.complete("u-1", t101));                                     // so this asks model-large
        print(client.complete("u-1", t101));                                     // and this is a hit
        clock.set(Instant.parse("2026-12-14T05:09:59Z"));                      // 10:39:59
        print(client.complete("u-1", slaCached));
        clock.set(Instant.parse("2026-12-14T05:10:00Z"));                      // 10:40:00, exactly the TTL
        print(client.complete("u-1", slaCached));
        System.out.println("  provider calls: " + provider.drainSeen().size());

        System.out.println("== Single-flight: 10 identical cacheable calls at once ==");
        ChatRequest refund = new ChatRequest("model-large", SYSTEM, "What is a refund?", 200, true);
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<LlmResult>> futures = new ArrayList<>();
        for (int i = 0; i < 10; i++)
            futures.add(pool.submit(() -> { go.await(); return client.complete("u-9", refund); }));
        go.countDown();
        int ok = 0, shared = 0;
        for (Future<LlmResult> f : futures) {
            LlmResult r = f.get();
            if (r.status() == Status.OK) ok++;
            if (r.fromCache()) shared++;
        }
        pool.shutdown();
        System.out.println("  " + ok + " OK, " + shared + " served from the cache or the in-flight call, provider calls: "
                + provider.drainSeen().size());
        printBudget(budget, "u-9");

        System.out.println("== Spend by user and model ==");
        ledger.report().forEach((who, sp) -> System.out.printf("  %-15s in=%-4d out=%-4d %s%n", who, sp.inputTokens(),
                sp.outputTokens(), usd(sp.cost())));

        System.out.println("== Earlier levels and config checks ==");
        expectError("blank prompt", () -> ask("model-large", "  ", 200));
        expectError("unknown model", () -> client.complete("u-1", ask("model-xl", "Hi", 200)));
        expectError("fallback unknown", () -> new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE,
                clock, clock::advance, budget, Map.of("model-large", "model-xs"), prices, cache, ledger));
        expectError("fallback to itself", () -> new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE,
                clock, clock::advance, budget, Map.of("model-large", "model-large"), prices, cache, ledger));
        expectError("price missing", () -> new LlmClient(provider, catalog, new CharTokenCounter(3), policy, Jitter.NONE,
                clock, clock::advance, budget, Map.of(), new PriceTable(Map.of("model-large",
                new Price(new BigDecimal("3.00"), new BigDecimal("15.00")))), cache, ledger));
    }
}
```

```output
== Fallback: model-large -> model-small ==
  R-1  OK     model-small END_TURN   in=14  out=15  $0.00002225  fallback "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   model-large 529 OVERLOADED       stop: switch to fallback
       #2 +0s   model-small OK
  R-2  OK     model-small END_TURN   in=14  out=15  $0.00002225  fallback "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   model-large 503 SERVER_ERROR     wait 1s (backoff)
       #2 +1s   model-large 503 SERVER_ERROR     wait 2s (backoff)
       #3 +3s   model-large 503 SERVER_ERROR     wait 4s (backoff)
       #4 +7s   model-large 503 SERVER_ERROR     stop: max attempts
       #5 +7s   model-small OK
  R-3  OK     model-large END_TURN   in=14  out=15  $0.000267             "An SLA is the time we promise to reply to or fix a ticket."
       #1 +0s   model-large 429 RATE_LIMITED     wait 2s (retry-after)
       #2 +2s   model-large OK
  R-4  FAILED model-large NOT_RETRYABLE, last error 400 INVALID_REQUEST "Unsupported field: top_k"
       #1 +0s   model-large 400 INVALID_REQUEST  stop: not retryable
  R-5  FAILED model-small RETRIES_EXHAUSTED, last error 529 OVERLOADED "Overloaded"
       #1 +0s   model-large 529 OVERLOADED       stop: switch to fallback
       #2 +0s   model-small 529 OVERLOADED       wait 1s (backoff)
       #3 +1s   model-small 529 OVERLOADED       wait 2s (backoff)
       #4 +3s   model-small 529 OVERLOADED       wait 4s (backoff)
       #5 +7s   model-small 529 OVERLOADED       stop: max attempts
  R-6  FAILED model-large RETRIES_EXHAUSTED, last error 529 OVERLOADED "Overloaded"
       #1 +0s   model-large 529 OVERLOADED       wait 1s (backoff)
       #2 +1s   model-large 529 OVERLOADED       wait 2s (backoff)
       #3 +3s   model-large 529 OVERLOADED       wait 4s (backoff)
       #4 +7s   model-large 529 OVERLOADED       stop: max attempts
       #5 +7s   model-small SKIPPED              request does not fit this model
  provider calls: 19
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 87 / 5000, reserved 0
== Response cache (TTL 10 min) ==
  R-7  OK     model-large END_TURN   in=14  out=15  $0.000267             "An SLA is the time we promise to reply to or fix a ticket."
  R-8  OK     model-large END_TURN   in=0   out=0   $0           cache    "An SLA is the time we promise to reply to or fix a ticket."
  R-9  OK     model-large END_TURN   in=14  out=15  $0.000267             "An SLA is the time we promise to reply to or fix a ticket."
  R-10 OK     model-large END_TURN   in=14  out=15  $0.000267             "An SLA is the time we promise to reply to or fix a ticket."
    budget u-1: Mon 14 Dec (Asia/Kolkata) used 174 / 5000, reserved 0
  R-11 REJECTED BUDGET_EXCEEDED
  R-12 OK     model-large END_TURN   in=0   out=0   $0           cache    "An SLA is the time we promise to reply to or fix a ticket."
    budget u-2: Mon 14 Dec (Asia/Kolkata) used 0 / 100, reserved 0
  R-13 OK     model-small END_TURN   in=16  out=17  $0.00002525  fallback "Asha says the refund for order 42 is late and wants an update today."
       #1 +0s   model-large 529 OVERLOADED       stop: switch to fallback
       #2 +0s   model-small OK
  R-14 OK     model-large END_TURN   in=16  out=17  $0.000303             "Asha says the refund for order 42 is late and wants an update today."
  R-15 OK     model-large END_TURN   in=0   out=0   $0           cache    "Asha says the refund for order 42 is late and wants an update today."
  R-16 OK     model-large END_TURN   in=0   out=0   $0           cache    "An SLA is the time we promise to reply to or fix a ticket."
  R-17 OK     model-large END_TURN   in=14  out=15  $0.000267             "An SLA is the time we promise to reply to or fix a ticket."
  provider calls: 7
== Single-flight: 10 identical cacheable calls at once ==
  10 OK, 9 served from the cache or the in-flight call, provider calls: 1
    budget u-9: Mon 14 Dec (Asia/Kolkata) used 29 / 1000, reserved 0
== Spend by user and model ==
  u-1 model-large in=86   out=92   $0.001638
  u-1 model-small in=44   out=47   $0.00006975
  u-9 model-large in=15   out=14   $0.000255
== Earlier levels and config checks ==
blank prompt: ValidationException - prompt is required
unknown model: ValidationException - Unknown model: model-xl
fallback unknown: ValidationException - Unknown model: model-xs
fallback to itself: ValidationException - Fallback of model-large is itself
price missing: ValidationException - No price for model-small
```

### Walkthrough

- R-1: primary pe 529, fallback configured hai toh turant switch, `+0s` pe `model-small` OK. Cost small ke rate pe: 14 × 0.25 + 15 × 1.25 = 22.25 per million = $0.00002225.
- R-2: 503 retryable hai par "overloaded" nahi, toh pehle poore retries (`+0s`, `+1s`, `+3s`, `+7s`), phir `+7s` pe fallback. Deadline ek hi hai, fallback ko bacha hua time mila.
- R-3: 429 ke `retry-after 2s` ke baad primary hi chal gaya. Fallback ki zaroorat nahi, cost large ke rate pe: 14 × 3 + 15 × 15 = 267 per million = $0.000267.
- R-4: 400 pe fallback nahi, ek hi attempt.
- R-5: dono down. Primary se switch, phir `model-small` ke apne 4 attempts, `RETRIES_EXHAUSTED`. Budget wapas, cost $0.
- R-6: `maxTokens` 800, par `model-small` ki limit 500, toh fallback is request ke kaam ka nahi. Isliye 529 pe turant switch nahi: primary ke poore retries (`+0s`, `+1s`, `+3s`, `+7s`), phir fallback `SKIPPED`, result `FAILED RETRIES_EXHAUSTED`. Fit ka check pehle na hota, toh pehle hi 529 pe switch hota, fallback skip hota, aur request bina ek bhi retry ke fail.
- Pehle section ke 19 provider calls aur u-1 ka used 87 = teen successful jawab × 29; failures ne kuch nahi khaya.
- Cache: R-7 miss, call hui, 10:40 tak store. R-8 extra spaces ke saath bhi hit: `in=0 out=0 $0 cache`. R-9 ka `maxTokens` 100 hai, alag key, miss. R-10 `cacheable` nahi, toh cache mein jawab hote hue bhi fresh call.
- R-11: u-2 ka budget 100 hai, worst case 218, `REJECTED`. R-12 wahi sawaal cacheable: hit, OK, aur u-2 ka used 0 hi raha.
- R-13: T-101 pe primary 529, fallback ne jawab diya, par cache mein nahi gaya. Isliye R-14 ne `model-large` ko bulaya aur wahi cache hua; R-15 hit.
- TTL: R-7 10:30:00 pe store hua. 10:39:59 pe R-16 hit, 10:40:00 pe R-17 miss aur nayi call. Cache section mein provider calls 7.
- Single-flight: 10 threads, ek provider call, 9 jawab cache ya in-flight call se. u-9 ka used 29, sirf leader ki call ka.
- Ledger: u-1 `model-large` 6 jawab (R-3, R-7, R-9, R-10, R-14, R-17) = 5 × 267 + 303 = $0.001638. `model-small` 3 jawab (R-1, R-2, R-13) = 2 × 22.25 + 25.25 = $0.00006975. u-2 ledger mein hai hi nahi: cache hit muft tha.

::: warn
Teen galtiyan jo yahan aksar hoti hain. Fallback ka jawab primary ki key pe cache kar dena: primary theek hone ke baad bhi 10 minute tak sabko kamzor jawab. Fallback ka cost primary ke rate pe likhna: finance ki report galat. Aur cache key mein `maxTokens` ya model bhool jaana: 8 tokens pe kata hua jawab 500 tokens maangne wale ko mil jaata hai.
:::

## Follow-up: circuit breaker so a dead primary is skipped

::: interview
"Primary 20 minute se down hai. Har request pehle uspe 4 attempts aur 7 second barbaad karti hai, phir fallback pe jaati hai. Ise theek karo."
:::

Fallback sahi hai, par har request primary ko "dobara try" karke time aur vendor ka load dono barbaad kar rahi hai. Iska ilaaj **circuit breaker** hai, per model: lagatar `threshold` availability failures (429, 5xx, 529) ke baad breaker OPEN, aur `openFor` tak primary ko call hi nahi jaati, seedha fallback. Waqt poora hone pe HALF_OPEN: sirf **ek** probe request jaati hai. Wo chal gayi toh CLOSED, fail hui toh phir OPEN. State machine ki theory aur ek thread-safe breaker [Resilience: timeouts, retries, circuit breaker](#/topic/hld-21) mein hai; yahan sirf ye dikhate hain ki LLM client mein wo kahan baithta hai aur kya ginta hai. Retries is demo se hata diye taaki breaker saaf dikhe; asli client mein breaker `callWithRetries` se pehle check hota hai, aur OPEN hone pe primary ka attempt log mein `SKIPPED` likha jaata hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

public class Main {

    enum State { CLOSED, OPEN, HALF_OPEN }

    /** One per model. Opens after `threshold` availability failures in a row; one probe after `openFor`. */
    static final class CircuitBreaker {
        private final int threshold;
        private final Duration openFor;
        private final Clock clock;
        private State state = State.CLOSED;
        private int failures;
        private Instant openedAt;
        private boolean probeOut;

        CircuitBreaker(int threshold, Duration openFor, Clock clock) {
            this.threshold = threshold; this.openFor = openFor; this.clock = clock;
        }

        synchronized boolean allow() {
            if (state == State.OPEN && !clock.instant().isBefore(openedAt.plus(openFor))) { state = State.HALF_OPEN; probeOut = false; }
            if (state == State.CLOSED) return true;
            if (state == State.HALF_OPEN && !probeOut) { probeOut = true; return true; }   // exactly one probe at a time
            return false;
        }

        synchronized void onSuccess() { state = State.CLOSED; failures = 0; }

        synchronized void onFailure() {
            if (state == State.HALF_OPEN || ++failures >= threshold) { state = State.OPEN; openedAt = clock.instant(); failures = 0; }
        }

        /** A caller error (400) says nothing about the model's health: not counted, but a probe it used is freed. */
        synchronized void onIgnored() { if (state == State.HALF_OPEN) probeOut = false; }

        synchronized String describe() { return state == State.CLOSED ? "CLOSED, " + failures + " failure(s) in a row" : state.name(); }
    }

    /** Level 4 routing with a breaker in front of the primary. Retries left out so the breaker is easy to see. */
    static final class Router {
        private final CircuitBreaker breaker;
        int primaryStatus = 200;        // what the fake primary answers right now
        int primaryCalls, fallbackCalls;

        Router(CircuitBreaker breaker) { this.breaker = breaker; }

        String complete(String prompt) {
            if (!breaker.allow()) { fallbackCalls++; return "model-large skipped (open) -> model-small OK"; }
            primaryCalls++;
            if (primaryStatus == 200) { breaker.onSuccess(); return "model-large OK"; }
            boolean availability = primaryStatus == 429 || primaryStatus >= 500;
            if (!availability) { breaker.onIgnored(); return "model-large " + primaryStatus + ", no fallback"; }   // our bug, not an outage
            breaker.onFailure();
            fallbackCalls++;
            return "model-large " + primaryStatus + " -> model-small OK";
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        void set(Instant t) { now = t; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    public static void main(String[] args) {
        ZoneId ist = ZoneId.of("Asia/Kolkata");
        MutableClock clock = new MutableClock(Instant.parse("2026-12-14T04:30:00Z"), ist);
        CircuitBreaker breaker = new CircuitBreaker(3, Duration.ofSeconds(30), clock);
        Router router = new Router(breaker);
        DateTimeFormatter hms = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH);

        // time (IST), what the primary answers at that moment
        Object[][] plan = {
                {"10:00:00", 400}, {"10:00:01", 503}, {"10:00:02", 503}, {"10:00:03", 503},
                {"10:00:04", 503}, {"10:00:20", 200}, {"10:00:33", 529}, {"10:00:40", 200},
                {"10:01:03", 200}, {"10:01:04", 200}};
        for (Object[] p : plan) {
            clock.set(LocalDateTime.parse("2026-12-14T" + p[0]).atZone(ist).toInstant());
            router.primaryStatus = (Integer) p[1];
            String outcome = router.complete("What is an SLA?");
            System.out.printf("%s large=%d  %-44s breaker %s%n", hms.format(clock.instant().atZone(ist)),
                    router.primaryStatus, outcome, breaker.describe());
        }
        System.out.println("calls that reached model-large: " + router.primaryCalls + ", model-small: " + router.fallbackCalls);
    }
}
```

```output
10:00:00 large=400  model-large 400, no fallback                 breaker CLOSED, 0 failure(s) in a row
10:00:01 large=503  model-large 503 -> model-small OK            breaker CLOSED, 1 failure(s) in a row
10:00:02 large=503  model-large 503 -> model-small OK            breaker CLOSED, 2 failure(s) in a row
10:00:03 large=503  model-large 503 -> model-small OK            breaker OPEN
10:00:04 large=503  model-large skipped (open) -> model-small OK breaker OPEN
10:00:20 large=200  model-large skipped (open) -> model-small OK breaker OPEN
10:00:33 large=529  model-large 529 -> model-small OK            breaker OPEN
10:00:40 large=200  model-large skipped (open) -> model-small OK breaker OPEN
10:01:03 large=200  model-large OK                               breaker CLOSED, 0 failure(s) in a row
10:01:04 large=200  model-large OK                               breaker CLOSED, 0 failure(s) in a row
calls that reached model-large: 7, model-small: 7
```

- 10:00:00 ka 400 breaker mein gina hi nahi gaya (0 failures): request ki galti se primary "down" nahi maana jaata. Warna ek buggy caller sabke liye primary band kar deta. Par HALF_OPEN ke probe pe 400 aaye toh `onIgnored()` probe ka slot wapas kholta hai; ye bhool gaye toh `probeOut` hamesha `true` rehta aur breaker HALF_OPEN mein atak ke primary ko kabhi call nahi karta.
- 01, 02, 03 pe teen 503, teesre pe OPEN. 04 aur 20 pe primary ko call hi nahi gayi, jabki 20 pe wo theek ho chuka tha: breaker ko abhi pata nahi.
- 10:00:33 (03 + 30 s) pe HALF_OPEN, ek probe gaya, 529 mila, phir OPEN agle 30 s ke liye. 10:00:40 skip.
- 10:01:03 pe probe chal gaya, CLOSED, aur 04 pe sab normal. Primary tak sirf 7 calls pahunchi; breaker ke bina 10 jaati, aur asli client mein har ek 4 attempts ke saath.

## Follow-up: streaming

Interviewer streaming pe le jaaye toh teen baatein bolo, code ki zaroorat nahi ([aie-05](#/topic/aie-05) mein SSE parser hai):

- **Retry sirf pehle token se pehle.** User ko text dikhna shuru ho gaya toh poori request dobara bhejna duplicate text hai. Stream beech mein toote toh error dikhao, ya naye attempt ka jawab shuru se dikhao aur purana hatao; chupke se jodna nahi.
- **Budget aur cost stream ke end pe.** Final usage stream ke aakhir ke events mein aata hai; wahi settle karo. User ne beech mein cancel kiya toh jitna generate hua utna charge, baaki release.
- **Cache poora jawab hi.** Adhoori stream kabhi cache mat karo; cache hit ho toh use bhi stream ki tarah bhej sakte ho, taaki UI ek hi raasta jaane.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F3): Anthropic ke stream mein order `message_start` → har content block ke liye `content_block_start` / `content_block_delta` / `content_block_stop` → ek ya zyada `message_delta` (inke `usage` counts **cumulative** hain, jode nahi jaate) → `message_stop`. `event: error` stream ke beech mein bhi aa sakta hai.
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Exception vs result, tokens kaun ginta hai, streaming hai ya nahi, pooche | Seedha SDK ka code, error pe `null` |
| Seams | `ModelProvider`, `Clock`, `Sleeper`, `Jitter`, `TokenBudget` interfaces; fake provider se demo | Service ke andar SDK calls, `Thread.sleep`, `Instant.now()` |
| Error handling | `ErrorKind` enum with `retryable`, `x-should-retry` maana, message text pe branch nahi | `catch (Exception e)` aur string matching |
| Retry correctness | Backoff + cap + max attempts + time deadline, `retry-after` maana, 400 kabhi retry nahi | Infinite loop, har error retry, deadline nahi |
| Budget | Worst case reserve, actual settle, failure pe release, per-user lock, user ka zone | Call ke baad charge, global lock, server ka zone |
| Absorbing change | Har level ek class/field jodta hai; Level 1 ki validation aur purana constructor zinda | Har level pe `complete()` ka rewrite |
| Fallback aur cost | Sirf availability errors pe fallback, cost jawab dene wale model ke rate pe, `BigDecimal` | 400 pe fallback, `double` mein paisa, primary ka rate |
| Caching | Opt-in, normalised key, TTL clock pe, budget se pehle, fallback ka jawab nahi, single-flight | Sab kuch cache, raw string key, stampede pe 10 calls |

## Common mistakes

- Vendor failure pe exception phenkna, ya `null` / "Sorry" lautana; ya error ko message text se pehchaanna (`contains("overloaded")`). Typed result do: `kind`, `status`, `retryable()`.
- Sab kuch retry karna: 400, 401, aur `x-should-retry: false` wala 500 bhi. Ya retry ki koi limit na rakhna.
- `retry-after` ko ignore karna, ya use bhi jitter se badal dena. Aur production mein jitter hi na lagana: outage ke baad saare clients ek hi second pe wapas.
- Deadline attempts mein sochna, time mein nahi. Ek 15 s ka `retry-after` 4 attempts ko 21 s bana deta hai, 20 s ki deadline ke paar.
- Client ke andar seedha `Thread.sleep`: test 30 second chalta hai. Aur retry har layer pe: SDK, client, gateway, sab retry karein toh ek request 27 calls.
- Budget check-then-act: `if (used + cost <= limit)` phir call phir `used += actual`, bina reservation ke; 20 threads limit tod dete hain. Ya sirf input reserve karna, failure pe release bhoolna, har retry pe naya charge.
- Saare users ka din server ke time zone mein badalna.
- 400 pe fallback; fallback ka jawab primary ki key pe cache; fallback ka cost primary ke rate pe; paisa `double` mein.
- Cache key raw prompt string, bina normalisation, model ya `maxTokens` ke; user ke private data wale prompts shared cache mein; ya cache ko budget ke baad check karna, jisse hit pe bhi budget kat jaata hai.
- Concurrent miss pe har thread ka model bulana (stampede), ya single-flight mein leader ka `REJECTED` sabko de dena.

## Scale follow-up: an LLM gateway for 40 services

::: interview
"Ab ye client 40 internal services use karti hain, din mein 2 crore requests, 50 lakh users, teen vendors. Har service ki apni copy hai, sabke paas API keys hain. Kya badlega?"
:::

1. **Library se gateway.** Client logic ek **LLM gateway** service mein jaata hai: keys sirf wahan, retries, budgets, routing, caching aur logging ek jagah. Services ek simple internal API bulati hain. Keemat ek extra network hop aur ek naya critical dependency hai, toh gateway stateless aur horizontally scaled; state Redis/DB mein. [Design: LLM-backed App with RAG](#/topic/hld-d30) mein yahi "LLM gateway" box hai.
2. **Budgets Redis mein.** Key `budget:{userId}:{day}` jiska TTL din ke end tak. Reserve ek Lua script mein (check + `INCRBY reserved` ek atomic step), settle aur release bhi script se. Instance crash ho jaaye toh reservation latka reh jaata hai, isliye har reservation ek **lease** hai jo kuch minute baad khud expire ho. Atomic check-and-increment aur fail-open vs fail-closed [Design: Rate Limiter](#/topic/hld-d02) mein.
3. **Vendor ki limits bhi bandho.** Per model aur per vendor ek global token bucket (requests aur tokens per minute), taaki 40 services milke vendor ki limit na todein. Zyada traffic queue mein, priority ke saath: user-facing pehle, batch baad mein ([Rate limiting](#/topic/hld-20)).
4. **Shared response cache.** Redis mein, key = normalised request ka SHA-256, tenant aur prompt version samet (prompt badla toh purane jawab apne aap bekaar); TTL aur LRU se memory bounded. Single-flight ab per instance hai; cross-instance ke liye ek chhota Redis lock, ya maan lo ki kuch duplicate calls chalengi. Cache cluster ki sharding, eviction aur hot keys [Design: Distributed Cache](#/topic/hld-d04) mein. Semantic cache (milte julte sawaal → purana jawab, embeddings aur [vector search](#/topic/aie-08) se) sirf low-risk jagah aur strict threshold ke saath: "refund for EU" aur "refund for US" paas dikhte hain par jawab alag hain ([hld-d30](#/topic/hld-d30) ki caching layers table).
5. **Circuit breaker aur routing config.** Har instance pe per model breaker (local state theek hai), routing table aur fallbacks hot-reloadable config mein, aur fallback model pe bhi regular evals ([hld-21](#/topic/hld-21), [Evals I](#/topic/aie-15)).
6. **Metering aur billing.** Har call ka usage event (request id, vendor ka `request_id`, user, model, tokens, cost) ek queue pe; billing consumer ledger DB mein likhta hai aur mahine ke end mein vendor ke invoice se reconcile ([Message queues, Kafka & pub-sub](#/topic/hld-18)).
7. **Observability.** Har request ka trace: attempts, waits, fallback, cache hit, latency, tokens, cost. Dashboards: error rate by `ErrorKind`, fallback rate, cache hit ratio, cost per user aur per service, p95 latency ([Observability](#/topic/hld-22)).
8. **Side effects idempotent.** LLM call retry ho sakti hai, par uske baad ka email ya refund dobara nahi chalna chahiye: idempotency key ke saath ([Idempotency & unique ID generation](#/topic/hld-17)).

## Quick recap

- Pehle poocho: exception ya result, tokens kaun ginta hai, streaming hai ya nahi, kaunse models.
- Level 1: `ModelProvider` interface, `ScriptedProvider` fake, `ModelCatalog` validation (unknown model, `maxTokens`, window), `ErrorKind` enum with `retryable`. Caller ki galti = exception, vendor ki haalat = typed result.
- Level 2: backoff 1, 2, 4 s with cap, max attempts, ek time deadline, `retry-after` maano, `x-should-retry: false` maano, 400 kabhi nahi. `Sleeper` + `Clock` inject, jitter inject (demo mein band, production mein full).
- Level 3: daily budget user ke zone mein. Worst case (estimate + `maxTokens`) reserve, asli usage settle, failure pe release, `Reservation` ek hi baar close. Per-user lock mein check + reserve.
- Level 4: fallback sirf availability errors pe, 529 pe turant; cost `BigDecimal` mein jawab dene wale model ke rate pe; cache opt-in, normalised key, TTL, budget se pehle, fallback ka jawab nahi; single-flight se ek miss = ek call.
- Circuit breaker: lagatar availability failures pe primary skip, ek probe se wapsi; 400 gina nahi jaata.
- Scale: LLM gateway, Redis mein budgets with leases, vendor-level token buckets, shared cache, metering events, traces.

::: card
@q LLM client mein kya exception hai aur kya result?
@a Caller ki galti exception hai: blank prompt, unknown model, `maxTokens` range ke bahar, request window mein fit nahi. Ye provider tak jaati hi nahi. Vendor ki failure (429, 529, 500, 400 bhi) aur budget khatam hona result hai: `FAILED` ya `REJECTED` ek typed reason aur `LlmError` ke saath, taaki caller retry, fallback ya user message tay kare.
:::

::: card
@q Kaunsi provider errors retry karte ho?
@a 429, 5xx aur 529: haan, kyunki aksar transient hain. 400, 401, 403 aur baaki 4xx: kabhi nahi, same request same error. 500 ke saath `x-should-retry: false` aaye toh bhi nahi. Ye mapping ek `ErrorKind` enum mein hai jiska `retryable` flag hai.
:::

::: card
@q Retry loop ke rules ek line mein?
@a Wait = `retry-after` agar server ne diya, warna jittered backoff (base × 2^(n−1), cap ke saath); max attempts; aur ek time deadline: agla wait deadline paar kare toh abhi fail, sona nahi. Non-retryable pe turant ruko.
:::

::: card
@q Client mein `Thread.sleep` ki jagah `Sleeper` aur `Clock` kyun?
@a Test aur demo deterministic aur tez rehte hain: `Sleeper` = `clock::advance`, toh 30 second ka "wait" 0 ms mein. Deadline bhi usi clock pe. Production mein `Sleeper` = `Thread.sleep` aur system clock. Jitter bhi inject, taaki demo mein band aur production mein full ho.
:::

::: card
@q Token budget mein reserve, settle aur release kyun?
@a Sirf pehle check karo toh 20 parallel requests sab paas ho jaati hain; sirf baad mein charge karo toh paisa jal chuka. Isliye check ke saath worst case (estimated input + `maxTokens`) atomically reserve, jawab pe asli usage se settle aur baaki wapas, failure pe release. Retries ek hi reservation mein, toh charge ek baar.
:::

::: card
@q Daily budget server ke zone mein ya user ke?
@a User ke `ZoneId` mein: IST user ka din London user se pehle badalta hai (December mein saadhe paanch ghante, London ke summer time mein saadhe chaar). Calendar day isliye ki plans aur billing roz ke hisaab se sochte hain aur state O(1) hai. Midnight pe 2x ka risk bounded hai; burst control ek alag rate limiter ka kaam hai.
:::

::: card
@q Fallback model pe kab jaate ho, kab nahi?
@a Sirf availability problems pe: 529 pe turant (agar request fallback pe fit ho; warna pehle primary ke retries), 429/5xx pe primary ke retries khatam hone ke baad. 400/401/403 pe kabhi nahi: wahan galti request ya key ki hai. Request fallback pe bhi fit honi chahiye, deadline dono share karte hain, aur result mein `fallback=true`.
:::

::: card
@q Fallback ke jawab ka cost kis rate pe, aur paisa kis type mein?
@a Us model ke rate pe jisne jawab diya, primary ke nahi. `BigDecimal` mein: tokens × price per million, `movePointLeft(6)` se exact; rounding sirf invoice pe. `double` mein paisa kabhi nahi.
:::

::: card
@q Response cache aur prompt caching mein farak?
@a Response cache hamari service mein hai: poori normalised request same ho toh model call hi nahi, $0. Prompt caching vendor ke paas hai: call hoti hai, bas same prefix sasta aur TTFT kam. Response cache sirf opt-in requests ke liye (FAQ jaisi), kyunki user-specific ya time-sensitive jawab share karna galat hai.
:::

::: card
@q Single-flight kaise kaam karta hai aur kya galat ho sakta hai?
@a `inFlight` map mein key → `CompletableFuture`; `putIfAbsent` jeetne wala leader model bulata hai, baaki future join karte hain. Leader register karne ke baad cache dobara dekhta hai, aur cache put → future complete → map se remove is order mein karta hai, taaki koi gap na bane. Sirf `OK` share hota hai; leader ka budget reject doosron pe nahi.
:::

::: card
@q Circuit breaker fallback ke upar kya jodta hai?
@a Fallback har request pe pehle primary try karke time aur load barbaad karta hai. Breaker lagatar availability failures ke baad primary ko skip karta hai (OPEN), kuch der baad ek probe bhejta hai (HALF_OPEN), aur probe chalne pe CLOSED. 400 jaisi caller errors failure mein nahi gini jaatin.
:::

::: quiz
@q RetryPolicy: max 4 attempts, base 1 s, cap 8 s, deadline 20 s, koi jitter nahi. Har attempt pe 503 aata hai. Attempts kab hote hain aur final reason kya hai?
@options
- +0, +1, +2, +3 s; RETRIES_EXHAUSTED
- +0, +1, +3, +7 s; RETRIES_EXHAUSTED
- +0, +1, +3, +7, +15 s; DEADLINE_EXCEEDED
- +0, +1, +3, +7 s; DEADLINE_EXCEEDED
@answer 2
@explain Waits 1, 2, 4 s (base × 2^(n−1)), toh attempts 0, 1, 3, 7 pe. Chautha bhi fail aur attempts khatam, toh RETRIES_EXHAUSTED. 7 s deadline (20 s) se kaafi pehle hai, isliye deadline wala jawab galat hai; aur paanchva attempt policy mein hai hi nahi.
:::

::: quiz
@q In mein se kis response ko retry nahi karna chahiye?
@options
- 429 ke saath `retry-after: 2`
- 529 overloaded
- 503 service unavailable
- 500 ke saath `x-should-retry: false`
@answer 4
@explain 500 normally retryable hai, par server ne khud `x-should-retry: false` bola hai, toh retry bas paisa aur rate limit jalayega. 429 pe 2 s ruk ke, aur 529/503 pe backoff ke saath retry theek hai.
:::

::: quiz
@q u-1 ka daily limit 300, used 62, reserved 0. Nayi request ka estimated input 18 aur `maxTokens` 250 hai; pichhle jawab lagbhag 29 tokens ke the. Kya hoga?
@options
- REJECTED BUDGET_EXCEEDED, kyunki 62 + 268 > 300
- OK, kyunki asli jawab lagbhag 29 tokens ka hoga
- OK, aur used 330 ho jaayega
- FAILED, kyunki `maxTokens` model ki limit se zyada hai
@answer 1
@explain Reserve worst case hota hai: 18 + 250 = 268, aur 62 + 268 = 330 > 300. "Shayad 29 lagega" pe bharosa karna hi overspend ka raasta hai. Aur `maxTokens` 250 validation ki dikkat nahi (page ke models ki output limit 1,000 aur 500 hai, dono 250 se upar), toh `FAILED` ya `ValidationException` ka sawaal nahi.
:::

::: quiz
@q Ek user ka limit 1,000/day. 20 threads ek saath request bhejte hain; har request 100 reserve karti hai aur asli usage 99 nikalta hai. Kitni requests OK hongi?
@options
- 9
- 11
- 10
- 20, kyunki har settle 1 token wapas deta hai
@answer 3
@explain 10 admit hone ke baad used + reserved kam se kam 10 × 99 = 990 hai, toh 11vi ke 100 ke liye jagah nahi (1,090 > 1,000). Aur 10 se pehle reject karne ki wajah nahi. Refund sirf 10 tokens ka hai, ek poori request ke liye kaafi nahi.
:::

::: quiz
@q `model-large → model-small` fallback configured hai. Primary 400 "Unsupported field" lautata hai. Kya hona chahiye?
@options
- Turant `model-small` pe bhejo
- FAILED NOT_RETRYABLE, fallback nahi
- 1, 2, 4 s ke retries, phir fallback
- Request ko cache se serve karo
@answer 2
@explain 400 request ki galti hai: fallback pe bhi wahi field hai, toh wahan bhi fail hogi, ya bug chhup jaayega. Fallback sirf availability errors (429, 5xx, 529) pe. Cache sirf cacheable requests ke liye aur pehle hi check ho chuka hota.
:::

::: quiz
@q Response cache TTL 10 minute hai. Ek jawab 10:30:00 pe store hua. Same cacheable request 10:40:00 pe aati hai. Kya hoga?
@options
- Hit, kyunki 10 minute abhi poore nahi hue
- Hit, aur TTL phir se 10 minute badh jaata hai
- Miss, par purana jawab hi lautate hain
- Miss: entry 10:40:00 pe exactly expire ho chuki, model ko nayi call
@answer 4
@explain Entry `expiresAt = 10:40:00` tak valid hai, `now < expiresAt`. 10:40:00 pe ye false hai, toh expire aur nayi call. 10:39:59 pe hit hota. Read pe TTL badhana ek alag policy hai (sliding TTL), jo yahan nahi.
:::

::: quiz
@q Primary `model-large` ($3 / $15 per million) overloaded tha; jawab `model-small` ($0.25 / $1.25) ne diya: 16 input, 17 output tokens. Ledger mein kya charge hona chahiye?
@options
- $0.00002525, `model-small` ke naam pe
- $0.000303, `model-large` ke naam pe, kyunki request usi ki thi
- $0, kyunki fallback free hai
- $0.000303, `model-small` ke naam pe
@answer 1
@explain Cost us model ke rate pe jisne jawab diya: 16 × 0.25 + 17 × 1.25 = 4 + 21.25 = 25.25 per million = $0.00002525. $0.000303 large ka rate hai (16 × 3 + 17 × 15 = 303), jo fallback ke jawab pe galat hai.
:::
