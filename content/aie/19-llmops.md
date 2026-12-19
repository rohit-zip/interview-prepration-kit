# LLMOps: tracing, routing, caching, cost

Demo chal gaya, launch ho gaya, ab asli kaam shuru hota hai. Production mein ek LLM feature ke saath wo sawaal aate hain jo normal service pe kabhi nahi aate: "kal se bill 40% kyun badha?", "support bot ne ek customer ko galat refund policy kyun batayi, aur usne exactly kya dekha tha?", "naya prompt sabko de dein ya pehle 5% ko?", "vendor down hai, ab kya?", "cache ne kisi aur tenant ka jawab toh nahi de diya?". **LLMOps** inhi sawaalon ka engineering jawab hai: LLM app ka production lifecycle. Is chapter mein: **tracing** (ek request ko spans ke tree ki tarah record karna, tokens aur cost har span pe, content capture opt-in), **cost attribution** (har dollar kisi feature, tenant ya user ke naam; budgets, alerts, aur ek cost dashboard ke 6 numbers), **prompt registry** (immutable versions, movable labels, cached fetch, rollback), **release process** (offline eval gate → shadow → canary → full), **app-level routing aur fallbacks**, **caching** (exact-match key mein kya jaata hai, aur semantic cache ki khatarnak false hits), aur ek **incident playbook**. Basics pehle ho chuke hain, unhe dobara nahi padhayenge: API call, retries aur cost per call [aie-05](#/topic/aie-05) mein, prompt versioning ki neev [aie-06](#/topic/aie-06) mein, prompt caching [aie-07](#/topic/aie-07) mein, online evals aur A/B tests [aie-16](#/topic/aie-16) mein, aur platform-level gateway (routing, quotas, caching poori company ke liye) [gsd-d05](#/topic/gsd-d05) mein. Yahan wahi mechanisms **ek app ke andar** dikhte hain, aur ye bhi ki unhe jodke production kaise chalta hai. Saare demos scripted fake model, fake clock aur deterministic embedder pe chalte hain: na network, na API key.

## LLMOps kya hai, aur normal ops se alag kyun

Normal backend service mein tum latency, error rate aur throughput dekhte ho ([hld-22](#/topic/hld-22)), aur woh kaafi hai: agar 200 aaya aur fast aaya, toh kaam hua. LLM feature mein ye kaafi nahi, kyunki paanch cheezein alag hain:

| Normal service | LLM feature | Ops pe asar |
|---|---|---|
| Same input, same output | Output non-deterministic; same prompt alag jawab | "Bug reproduce karo" ke liye pura context record karna padta hai: prompt version, model version, retrieved docs, tool results |
| Har request ka cost lagbhag same | Cost tokens pe: ek request $0.0005, doosri $5 (agent loop) | Cost ek **per-request metric** hai, mahine ka bill nahi |
| Fail hua toh error | Quality chupchaap girti hai: 200 OK, galat jawab | Latency/errors ke saath quality signals bhi chahiye ([aie-16](#/topic/aie-16)) |
| Dependency ka version tum control karte ho | Model vendor ka hai; versions retire hote hain, behaviour drift | Exact model version pin karo, har trace pe likho |
| Logic code mein | Logic ka bada hissa **prompt** mein, jo config jaisa badalta hai | Prompts ka bhi version control, release process aur rollback |

LLMOps ka loop:

```mermaid
flowchart LR
    B["Build: prompt, model, tools, retrieval"] --> E["Evaluate offline"]
    E --> R["Release: shadow, canary, full"]
    R --> O["Observe: traces, cost, quality signals"]
    O --> I["Improve: failing traces become eval cases"]
    I --> B
```

Har step ka apna chapter hai; ye chapter "Release" aur "Observe" ka owner hai, aur un do ko chalane wali plumbing ka: traces, cost rollups, registry, routing, caching.

## Tracing: ek request ki poori kahani

### Trace = spans ka tree

Distributed tracing ka idea [hld-22](#/topic/hld-22) mein dekha tha: ek request ek **trace**, uske andar har kaam ek **span** (start, end, parent, attributes). LLM app mein bhi yahi, bas spans ke type aur attributes alag:

| Span | Kya record karna hai |
|---|---|
| Request / agent run (root) | tenant, feature, user (hashed id, raw nahi), conversation id, final outcome |
| Retrieval | index aur uska version, query (content capture ke rules se), returned doc ids, latency |
| Embeddings | model, input tokens, cost |
| Model call (inference) | requested aur actual model version, prompt name + version + hash, input / cache-read / cache-write / output / reasoning tokens, cost, TTFT, total time, finish (stop) reason, retries, fallback index |
| Tool call | tool name, status, latency, result size; arguments sirf opt-in aur redacted |
| Guardrail check | check ka naam, verdict, latency ([aie-18](#/topic/aie-18)) |

Kyun tree, ek flat log line kyun nahi? Kyunki agent run mein ek user request ke neeche kai model calls aur tool calls hote hain, aur sawaal hamesha "kaunsa **step**" hota hai: kaunsi call mehengi thi, kaunsa tool slow tha, kis step pe model ne galat tool chuna. Agents ke run trace ka format [aie-12](#/topic/aie-12) mein dekha tha; yahan dekhte hain ki ek tracer use banata kaise hai.

### Demo: ek RAG + tool request ka trace

Neeche ek chhota tracer hai: open spans ka ek stack, aur jo span khula hai wahi naye span ka parent. Fake app ek refund-status request chalata hai: retrieval (embeddings ke saath), model call jo `get_refund_status` tool maangta hai, tool, phir doosri model call jo jawab deti hai. Clock fake hai (sirf `advance` se aage badhta hai), prices illustrative (mid model $3 / $15 per million tokens, cache read 0.1x, embeddings $0.10). Teen sabak output mein hain: tree, **double counting**, aur content capture.

```java run
import java.util.*;

public class Main {
    // Illustrative prices, USD per million tokens (gsd-02 conventions). See the note box for real ones.
    static final double MID_IN = 3.00, MID_OUT = 15.00, CACHE_READ_MULT = 0.10, EMBED_IN = 0.10;

    static final class FakeClock {                        // time only moves when the demo says so
        long ms;
        void advance(long d) { ms += d; }
    }

    static final class Span {
        final String op, name;
        final long start;
        long end;
        final Map<String, Object> attrs = new LinkedHashMap<>();
        final List<Span> children = new ArrayList<>();
        Span(String op, String name, long start) { this.op = op; this.name = name; this.start = start; }
        long micros() { return (long) attrs.getOrDefault("cost_micros", 0L); }
        long in() { return (long) attrs.getOrDefault("in", 0L); }
        long out() { return (long) attrs.getOrDefault("out", 0L); }
    }

    /** A tiny tracer: a stack of open spans; a span's parent is whatever span was open when it started. */
    static final class Tracer {
        final FakeClock clock;
        final boolean captureContent;                    // off by default, like the conventions say
        final Deque<Span> open = new ArrayDeque<>();
        Span root;
        Tracer(FakeClock clock, boolean captureContent) { this.clock = clock; this.captureContent = captureContent; }

        Span start(String op, String name) {
            Span s = new Span(op, name, clock.ms);
            if (open.isEmpty()) root = s; else open.peek().children.add(s);
            open.push(s);
            return s;
        }
        void end() { open.pop().end = clock.ms; }
        void set(String k, Object v) { open.peek().attrs.put(k, v); }
        void content(String k, String text) {            // message text goes on a span only if opted in
            if (captureContent) set(k, redact(text));
        }
        static String redact(String s) {
            return s.replaceAll("[\\w.]+@[\\w.]+", "<email>").replaceAll("\\b\\d{10}\\b", "<phone>");
        }
    }

    // ---- the fake application: retrieval + model + tool, all scripted, no network ----
    record ModelReply(String finish, long uncachedIn, long cacheRead, long out, long ttftMs, long totalMs, String text) {}

    static long chatCost(ModelReply r) {                  // micro-dollars = tokens x (USD per MTok)
        return Math.round(r.uncachedIn() * MID_IN + r.cacheRead() * MID_IN * CACHE_READ_MULT + r.out() * MID_OUT);
    }

    static void chat(Tracer t, FakeClock c, String prompt, ModelReply r) {
        t.start("chat", "mid-2026-10");
        t.set("prompt", prompt);
        t.content("input", "Customer riya.k@mail.test (9876543210) asks: where is my refund for ES-1042?");
        c.advance(r.totalMs());
        t.set("ttft_ms", r.ttftMs());
        t.set("in", r.uncachedIn() + r.cacheRead());
        t.set("cache_read", r.cacheRead());
        t.set("out", r.out());
        t.set("finish", r.finish());
        t.set("cost_micros", chatCost(r));
        t.content("output", r.text());
        t.end();
    }

    static Tracer runRequest(boolean captureContent) {
        FakeClock c = new FakeClock();
        Tracer t = new Tracer(c, captureContent);
        t.start("invoke_agent", "support-bot");
        t.set("tenant", "acme");
        t.set("feature", "refund-status");
        t.set("user", "u#3f9a");                           // a hash, never the raw user id or email
        c.advance(40);                                      // auth, load conversation

        t.start("retrieval", "policy-index");
        t.start("embeddings", "embed-small");
        c.advance(30);
        t.set("in", 12L);
        t.set("cost_micros", Math.round(12 * EMBED_IN));
        t.end();
        c.advance(120);                                     // vector search
        t.set("docs", "policy-refunds#2,policy-refunds#5");
        t.end();

        ModelReply first = new ModelReply("tool_use", 350, 1_500, 40, 600, 900, "get_refund_status(ES-1042)");
        chat(t, c, "support-bot@v8 sha 3be1c0", first);

        t.start("execute_tool", "get_refund_status");
        c.advance(150);
        t.set("status", "ok");
        t.end();

        ModelReply second = new ModelReply("end_turn", 160, 1_850, 70, 500, 1_300,
                "Refund RF-88 was issued on 12 Dec; it reaches your card in 5-7 days.");
        chat(t, c, "support-bot@v8 sha 3be1c0", second);

        c.advance(60);                                      // save reply, write usage event
        // Agent spans may ALSO report the total usage of the run (the conventions allow it)
        long in = 0, out = 0, cost = 0;
        for (Span s : t.root.children) if (s.op.equals("chat")) { in += s.in(); out += s.out(); cost += s.micros(); }
        t.set("in", in);
        t.set("out", out);
        t.set("cost_micros", cost);
        t.end();
        return t;
    }

    static String usd(long micros) { return String.format(Locale.ROOT, "$%.6f", micros / 1e6); }

    static void print(Span s, int depth) {
        StringBuilder b = new StringBuilder("  ".repeat(depth)).append(s.op).append(' ').append(s.name);
        b.append(" ".repeat(Math.max(1, 38 - b.length())));
        b.append(String.format(Locale.ROOT, "%5d..%5d ms", s.start, s.end));
        for (var e : s.attrs.entrySet()) {
            if (e.getKey().equals("cost_micros")) b.append("  cost=").append(usd((long) e.getValue()));
            else if (!e.getKey().equals("input") && !e.getKey().equals("output")) b.append("  ").append(e.getKey()).append('=').append(e.getValue());
        }
        System.out.println(b);
        for (Span c : s.children) print(c, depth + 1);
    }

    static void walk(Span s, List<Span> all) { all.add(s); for (Span c : s.children) walk(c, all); }

    public static void main(String[] args) {
        Tracer t = runRequest(false);
        print(t.root, 0);

        List<Span> all = new ArrayList<>();
        walk(t.root, all);
        long naiveIn = 0, chatIn = 0, naiveCost = 0, chatCost = 0, embedCost = 0;
        for (Span s : all) {
            naiveIn += s.in();
            naiveCost += s.micros();
            if (s.op.equals("chat")) { chatIn += s.in(); chatCost += s.micros(); }
            if (s.op.equals("embeddings")) embedCost += s.micros();
        }
        System.out.println();
        System.out.println("request cost (chat + embeddings spans only): " + usd(chatCost + embedCost));
        System.out.println("naive sum over every span                  : " + usd(naiveCost) + "  <- agent span counted twice");
        System.out.println("chat input tokens: " + chatIn + "  naive sum: " + naiveIn);

        System.out.println();
        System.out.println("where the 2,600 ms went:");
        long total = t.root.end - t.root.start;
        long covered = 0;
        for (Span s : t.root.children) {
            long d = s.end - s.start;
            covered += d;
            System.out.printf(Locale.ROOT, "  %-31s %5d ms  %4.1f%%%n", s.op + " " + s.name, d, 100.0 * d / total);
        }
        System.out.printf(Locale.ROOT, "  %-31s %5d ms  %4.1f%%%n", "app code (no span)", total - covered, 100.0 * (total - covered) / total);

        System.out.println();
        Span firstChat = t.root.children.get(1);
        System.out.println("content capture off: input attr = " + firstChat.attrs.getOrDefault("input", "(not on the span)"));
        Span withContent = runRequest(true).root.children.get(1);
        System.out.println("content capture on : input attr = " + withContent.attrs.get("input"));
    }
}
```

```output
invoke_agent support-bot                  0.. 2600 ms  tenant=acme  feature=refund-status  user=u#3f9a  in=3860  out=110  cost=$0.004185
  retrieval policy-index                 40..  190 ms  docs=policy-refunds#2,policy-refunds#5
    embeddings embed-small               40..   70 ms  in=12  cost=$0.000001
  chat mid-2026-10                      190.. 1090 ms  prompt=support-bot@v8 sha 3be1c0  ttft_ms=600  in=1850  cache_read=1500  out=40  finish=tool_use  cost=$0.002100
  execute_tool get_refund_status       1090.. 1240 ms  status=ok
  chat mid-2026-10                     1240.. 2540 ms  prompt=support-bot@v8 sha 3be1c0  ttft_ms=500  in=2010  cache_read=1850  out=70  finish=end_turn  cost=$0.002085

request cost (chat + embeddings spans only): $0.004186
naive sum over every span                  : $0.008371  <- agent span counted twice
chat input tokens: 3860  naive sum: 7732

where the 2,600 ms went:
  retrieval policy-index            150 ms   5.8%
  chat mid-2026-10                  900 ms  34.6%
  execute_tool get_refund_status    150 ms   5.8%
  chat mid-2026-10                 1300 ms  50.0%
  app code (no span)                100 ms   3.8%

content capture off: input attr = (not on the span)
content capture on : input attr = Customer <email> (<phone>) asks: where is my refund for ES-1042?
```

Output padho:

- Tree mein har model call ka apna cost hai: pehli call `350 × 3 + 1,500 × 0.3 + 40 × 15 = 2,100` micro-dollars ($0.002100), doosri `160 × 3 + 1,850 × 0.3 + 70 × 15 = 2,085`. Dono mein `cache_read` bada hai: system prompt + policy ka prefix cache se aaya ([aie-07](#/topic/aie-07)). Dono calls milake 3,860 mein se 3,350 input tokens (~87%) cache se aaye; trace ke bina ye pata hi nahi chalta.
- **Double counting**: agent (root) span ne bhi poore run ka total usage likha (conventions iski ijazat dete hain). Agar dashboard "saare spans ka `in` jodo" kare toh cost $0.008371 dikhega, asli $0.004186 ka lagbhag dugna. Rule: tokens aur cost sirf **model call (aur embeddings) spans** se jodo, operation type pe filter karke; ya behtar, alag usage metric/event se (neeche).
- "Where the time went": 2,600 ms mein se 2,200 ms do model calls ke (84.6%), retrieval aur tool 150-150 ms. Latency incident mein pehla sawaal yahi hota hai: kaunsa span badha? Root aur bachchon ke beech ke 100 ms "app code" hai jiska koi span nahi; ye gap badhe toh apna code dekho.
- Content capture **off** pe model call span pe prompt text hai hi nahi. **On** karne pe bhi redaction ke baad: email aur phone `<email>`, `<phone>` ban gaye. Demo ka regex redactor sirf dikhane ke liye hai; asli PII detection [aie-18](#/topic/aie-18) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S52, U11, U12): OpenTelemetry ke GenAI semantic conventions ab apni repo `open-telemetry/semantic-conventions-genai` mein hain (v0.1.0, 21 Nov 2026) aur har signal abhi **Development** status mein hai, yaani naam badal sakte hain. Model call ka span `gen_ai.client.inference` hai, naam `{gen_ai.operation.name} {gen_ai.request.model}` (jaise `chat mid-2026-10`); agent aur tool spans `invoke_agent` aur `execute_tool`. Attributes jaise `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, `gen_ai.usage.cache_write.input_tokens` (pehle `cache_creation`), `gen_ai.usage.reasoning.output_tokens`, `gen_ai.response.time_to_first_chunk`. Conventions khud warn karti hain: `gen_ai.usage.*` ko saare spans pe operation name ke filter ke bina mat jodo, kyunki agent aur inference spans same tokens report kar sakte hain. v0.1.0 mein metrics bhi badle: purana `gen_ai.client.token.usage` histogram ab `gen_ai.client.inference.operation.input_tokens` / `.output_tokens` hai, aur `gen_ai.client.inference.duration`, `.time_to_first_chunk`, `.time_per_output_chunk` alag metrics hain. Token totals ke liye conventions khud `gen_ai.client.inference.usage.*` counters recommend karti hain, kyunki woh trace sampling se affect nahi hote (neeche "Sampling" dekho).
:::

### Content capture: default off, opt-in with care

Prompts aur jawab debugging ke liye sabse keemti hain ("model ne exactly kya dekha?"), aur privacy ke liye sabse khatarnak: unme naam, phone, address, order details, kabhi health ya payment data hota hai. Isliye industry ka default ye hai:

1. **Metadata hamesha** (tokens, latency, versions, ids, finish reason), **content kabhi by default nahi**.
2. Content chahiye toh **opt-in per feature/route**, redaction ke baad, encrypted, chhoti retention (jaise 30 din), aur access audited.
3. Ek achha middle path: content **alag store** mein (apni access control ke saath), span pe sirf uska reference. Trace dashboard sab dekh sakte hain; content sirf on-call aur reviewers.
4. User ka raw id nahi, hashed id (`u#3f9a`), taaki trace se user dhoondhna ho toh mapping table ke access se ho.
5. Deletion request aaye ("mera data hatao") toh traces aur content store bhi us list mein hain ([aie-18](#/topic/aie-18)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md U11, U18, U13): OTel GenAI conventions kehti hain instrumentations content "SHOULD NOT capture them by default"; switch env var `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` = `NO_CONTENT` (default) / `SPAN_ONLY` / `EVENT_ONLY` / `SPAN_AND_EVENT`, galat value pe `NO_CONTENT`; gated attributes mein `gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments`, `gen_ai.tool.call.result` hain, aur content external storage mein daal ke span pe sirf reference bhi rakh sakte ho. **Spring AI** bhi prompts, completions aur tool arguments by default record nahi karta (`spring.ai.chat.observations.log-prompt` jaise switches default `false`), aur Spring Boot traces ka default sampling 10% hai. Spring AI 2.1 abhi bhi purane metric names (`gen_ai.client.token.usage`, tag `gen_ai_token_type`, provider `gen_ai_system`) emit karta hai, toh naye spec ke naam pe bana dashboard bina mapping ke match nahi karega. Spring AI ki detail [aie-21](#/topic/aie-21) mein.
:::

### Sampling: traces kam, metrics poore

Har request ka poora trace rakhna mehenga hai (storage, aur content ho toh risk). Isliye traces **sample** hote hain:

- **Head sampling**: request ke shuru mein decide (jaise 10%), trace id ke hash se. Sasta, par jo request baad mein fail hui ya mehengi nikli, woh shayad sample mein na ho.
- **Tail sampling**: trace poora hone ke baad decide: saare errors, saare slow (p99 se upar), saare mehenge (cost > X), saare thumbs-down, plus baaki ka chhota random hissa. LLM apps ke liye yahi behtar hai, kyunki interesting requests rare hain.

Sabse important rule: **cost aur token totals sampled traces se mat nikalo.** 10% sampling pe trace-based dashboard bill ka 10% dikhayega (ya koi "×10" karke andaaza lagayega, jo mehenge outliers pe galat hoga). Cost ke liye har request ka ek chhota **usage event** ya counter metric, bina sampling ke ([gsd-d05](#/topic/gsd-d05) ka `usage_events` table yahi hai). Traces debugging ke liye, usage events hisaab ke liye.

::: interview
"Tumhare RAG chatbot ne ek customer ko purani refund policy batayi. Debug kaise karoge?" Strong answer: "Conversation id se trace kholunga. Root span pe tenant, feature aur prompt version hai; retrieval span pe index version aur returned doc ids; model span pe exact model version, prompt hash, tokens aur finish reason. Sabse pehle dekhunga ki retrieval ne kaunse docs diye: agar purani policy ka chunk aaya toh bug ingestion/index mein hai (delete ya update propagate nahi hua), model mein nahi. Agar sahi doc aaya aur model ne galat padha toh prompt/model ka issue, aur ye trace eval set mein ek naya case banega. Content capture is route pe opt-in aur redacted hai, toh restricted access se exact prompt bhi dekh sakta hoon. Fix ke baad wahi case regression suite mein jaata hai."
:::

## Cost attribution: har dollar kisi ke naam

### Tags jo har call ke saath chalte hain

Mahine ke end mein "$2 lakh ka bill aaya" kisi kaam ka nahi; kaam ka hai "research-agent feature ne globex tenant ke liye $41,000 kharch kiye, aur uska 60% ek din ke runaway loop se". Iske liye har model call ke saath ye tags chalne chahiye, request ke context se (Java mein request-scoped context ya OTel baggage), har developer ke haath se nahi:

- **feature** (support-chat, doc-summary, research-agent): sabse important. Budget aur ownership feature ki hoti hai.
- **tenant / customer**: B2B mein chargeback aur "kaunsa customer profitable hai".
- **user** (hashed): abuse aur per-user limits ([mc-f11](#/topic/mc-f11) Level 3).
- **prompt version, model version, route**: "cost kab badla" ka jawab.
- **outcome** (success, failed, fallback, cancelled): taaki "cost per successful task" nikle.

Cost = usage × **versioned price table** (model, tier, effective date). Prices badlein toh naya version; purane events purane rate pe ([gsd-d05](#/topic/gsd-d05) deep dive 7). Har call ka cost micro-dollars mein ek integer (`cost_micros`), float mein nahi.

### Demo: rollups, budgets aur alerts

Neeche do din ka synthetic usage (kal aur aaj), teen features: `support-chat` (mid model, 20 calls/hour, 10% calls fail), `doc-summary` (small model, batch-type), aur `research-agent` (frontier model, ghante mein 2 runs). Aaj do cheezein hui hain: 10:00 baje `support-chat` ka prompt v9 deploy hua jisne 2,000 tokens ka naya policy block **cached prefix ke baad** joda, aur 03:00 baje ek agent run loop mein phas gaya. Dashboard har feature ke liye 6 numbers nikalta hai.

```java run
import java.util.*;

public class Main {
    // Illustrative prices, USD per million tokens (gsd-02 conventions): {input, output}. Cache read = 0.1x input.
    static final Map<String, double[]> PRICE = Map.of(
            "small", new double[] {0.20, 1.00}, "mid", new double[] {3.00, 15.00}, "frontier", new double[] {6.00, 30.00});

    /** One row per model call, the same shape a gateway or tracer would emit (see gsd-d05 usage_events). */
    record UsageEvent(int day, int hour, String tenant, String feature, String model,
                      long uncachedIn, long cacheRead, long out, boolean success) {
        long costMicros() {                               // tokens x USD/MTok = micro-dollars
            double[] p = PRICE.get(model);
            return Math.round(uncachedIn * p[0] + cacheRead * p[0] * 0.10 + out * p[1]);
        }
        long input() { return uncachedIn + cacheRead; }
    }

    static final List<UsageEvent> events = new ArrayList<>();

    static void generate() {
        for (int day = 1; day <= 2; day++) {               // day 1 = yesterday, day 2 = today
            for (int h = 0; h < 24; h++) {
                for (int i = 0; i < 20; i++) {
                    String tenant = i % 4 == 0 ? "globex" : "acme";
                    boolean newPrompt = day == 2 && h >= 10;   // prompt v9 deployed today at 10:00
                    long uncached = newPrompt ? 2_500 : 500;   // v9 added a 2,000-token policy block AFTER the cached prefix
                    events.add(new UsageEvent(day, h, tenant, "support-chat", "mid", uncached, 1_500, 150, i % 10 != 0));
                }
                for (int i = 0; i < 10; i++)
                    events.add(new UsageEvent(day, h, "acme", "doc-summary", "small", 6_000, 0, 400, true));
                for (int i = 0; i < 2; i++) {
                    boolean runaway = day == 2 && h == 3 && i == 0;   // an agent loop that never stopped
                    events.add(new UsageEvent(day, h, "globex", "research-agent", "frontier",
                            runaway ? 900_000 : 30_000, runaway ? 600_000 : 10_000, runaway ? 40_000 : 2_000, !runaway));
                }
            }
        }
    }

    static String usd(long micros) { return String.format(Locale.ROOT, "$%,.2f", micros / 1e6); }

    public static void main(String[] args) {
        generate();
        Map<String, Long> dailyBudgetMicros = new TreeMap<>(Map.of(
                "support-chat", 5_000_000L, "doc-summary", 1_000_000L, "research-agent", 20_000_000L));

        for (String f : dailyBudgetMicros.keySet()) {
            List<UsageEvent> today = events.stream().filter(e -> e.feature().equals(f) && e.day() == 2).toList();
            List<UsageEvent> yday = events.stream().filter(e -> e.feature().equals(f) && e.day() == 1).toList();
            long spend = today.stream().mapToLong(UsageEvent::costMicros).sum();
            long successes = today.stream().filter(UsageEvent::success).count();
            long in = today.stream().mapToLong(UsageEvent::input).sum(), read = today.stream().mapToLong(UsageEvent::cacheRead).sum();
            long out = today.stream().mapToLong(UsageEvent::out).sum();
            long ydIn = yday.stream().mapToLong(UsageEvent::input).sum();
            double inPerReq = (double) in / today.size(), ydInPerReq = (double) ydIn / yday.size();
            long budget = dailyBudgetMicros.get(f);
            double used = 100.0 * spend / budget;

            System.out.println(f + " (today, " + today.size() + " calls)");
            System.out.printf(Locale.ROOT, "  1 spend vs budget     : %s of %s = %.0f%%%s%n", usd(spend), usd(budget), used,
                    used >= 100 ? "  ALERT: over budget" : used >= 80 ? "  ALERT: 80% of budget" : "");
            System.out.printf(Locale.ROOT, "  2 cost per call       : $%.5f%n", spend / 1e6 / today.size());
            System.out.printf(Locale.ROOT, "  3 cost per success    : $%.5f  (%d of %d calls succeeded)%n",
                    spend / 1e6 / successes, successes, today.size());
            System.out.printf(Locale.ROOT, "  4 tokens per call     : in %,.0f (yesterday %,.0f, %+.0f%%), out %,.0f%s%n", inPerReq, ydInPerReq,
                    100 * (inPerReq / ydInPerReq - 1), (double) out / today.size(),
                    inPerReq > 1.2 * ydInPerReq ? "  ALERT: input per call up >20%" : "");
            System.out.printf(Locale.ROOT, "  5 cache-read share    : %.0f%% of input tokens%n", 100.0 * read / in);

            // 6: hourly spend vs the same hour yesterday; flag anything above 5x
            List<String> spikes = new ArrayList<>();
            for (int h = 0; h < 24; h++) {
                final int hour = h;
                long now = today.stream().filter(e -> e.hour() == hour).mapToLong(UsageEvent::costMicros).sum();
                long base = yday.stream().filter(e -> e.hour() == hour).mapToLong(UsageEvent::costMicros).sum();
                if (now > 5 * base) spikes.add(String.format(Locale.ROOT, "%02d:00 %s vs %s (%.1fx)", h, usd(now), usd(base), (double) now / base));
            }
            System.out.println("  6 spend anomalies     : " + (spikes.isEmpty() ? "none" : "ALERT " + String.join(", ", spikes)));
        }

        System.out.println();
        Map<String, Long> byTenant = new TreeMap<>();
        for (UsageEvent e : events) if (e.day() == 2) byTenant.merge(e.tenant(), e.costMicros(), Long::sum);
        long all = byTenant.values().stream().mapToLong(Long::longValue).sum();
        byTenant.forEach((t, m) -> System.out.printf(Locale.ROOT, "chargeback today %-7s %s (%.0f%%)%n", t, usd(m), 100.0 * m / all));
    }
}
```

```output
doc-summary (today, 240 calls)
  1 spend vs budget     : $0.38 of $1.00 = 38%
  2 cost per call       : $0.00160
  3 cost per success    : $0.00160  (240 of 240 calls succeeded)
  4 tokens per call     : in 6,000 (yesterday 6,000, +0%), out 400
  5 cache-read share    : 0% of input tokens
  6 spend anomalies     : none
research-agent (today, 48 calls)
  1 spend vs budget     : $18.52 of $20.00 = 93%  ALERT: 80% of budget
  2 cost per call       : $0.38587
  3 cost per success    : $0.39409  (47 of 48 calls succeeded)
  4 tokens per call     : in 70,417 (yesterday 40,000, +76%), out 2,792  ALERT: input per call up >20%
  5 cache-read share    : 32% of input tokens
  6 spend anomalies     : ALERT 03:00 $7.21 vs $0.49 (14.6x)
support-chat (today, 480 calls)
  1 spend vs budget     : $3.70 of $5.00 = 74%
  2 cost per call       : $0.00770
  3 cost per success    : $0.00856  (432 of 480 calls succeeded)
  4 tokens per call     : in 3,167 (yesterday 2,000, +58%), out 150  ALERT: input per call up >20%
  5 cache-read share    : 47% of input tokens
  6 spend anomalies     : none

chargeback today acme    $3.16 (14%)
chargeback today globex  $19.45 (86%)
```

Ye 6 numbers kyun, aur kya pakde:

1. **Spend vs budget**: `research-agent` aaj 93% pe, alert. Ek din ke budget ka ~35% ($6.96) ek hi run ne khaya.
2. **Cost per call**: trend ke liye. Akela number bahut kuch nahi batata.
3. **Cost per successful task**: `support-chat` ki 10% calls fail hoti hain, toh asli unit cost $0.00770 nahi, $0.00856 hai. Feature ka business case isi pe banta hai, aur failures (retries, fallbacks) ka kharcha yahin dikhta hai.
4. **Tokens per call (input/output)**: `support-chat` ka input 2,000 se 3,167 (+58%) hua, kyunki v9 ne har call pe 2,000 uncached tokens jode (10:00 ke baad 4,000 per call). Ye alert **budget alert se pehle** aata hai: aaj spend 74% hai, par kal poore din v9 chala toh `10,200 µ$ × 480 = $4.90`, yaani 98%. Budget alert tab bajta jab paisa ja chuka hota.
5. **Cache-read share**: `support-chat` ka 47% input cache se. v9 se pehle ye 75% (1,500 / 2,000) tha. Naya block prefix ke **baad** joda gaya, isliye cache ne use nahi bachaya; agar woh stable tha toh use cached prefix ke andar rakhna sasta padta ([aie-07](#/topic/aie-07)).
6. **Anomalies**: hourly spend kal ke usi ghante se 5x zyada ho toh alert. 03:00 pe $7.21 vs $0.49 (14.6x): runaway agent. Iske saath agent ka per-run budget ([aie-12](#/topic/aie-12)) hona chahiye tha jo loop ko khud rokta; alert sirf doosri line of defence hai.

Neeche chargeback: aaj ka 86% `globex` ka, kyunki `research-agent` usi tenant ka feature hai, aur uske $18.52 mein se $6.96 us ek runaway run ke. B2B mein ye seedha billing ya "is customer pe usage cap lagao" ka sawaal hai.

### Budgets: alert aur hard limit alag cheezein hain

| Control | Kya karta hai | Kahan |
|---|---|---|
| Alert (80%, 100%, anomaly 5x) | Insaan ko batata hai | Tumhara dashboard + on-call |
| Soft action | Non-critical features ko sasta model / cache-only / queue | Tumhara app ya gateway |
| Hard limit per key / project / workspace | Requests reject (429) | Vendor console ya gateway ([gsd-d05](#/topic/gsd-d05) quotas) |
| Per-run budget (agent) | Loop ko tokens / steps / dollars pe rokta hai | Agent code ([aie-12](#/topic/aie-12)) |

Alert **cap nahi hai**: raat 2 baje alert baja aur kisi ne nahi dekha toh subah tak bill chalta raha. Isliye har layer pe ek hard limit bhi: agent run pe budget, feature ki key pe dollar limit, aur org level pe vendor ka spend cap.

Aur ek aakhri cheez: tumhara apna hisaab (usage events × price table) aur vendor ka invoice kabhi exactly match nahi karte (cache write premium, failed-but-billed requests, cancelled streams jinka usage estimate hua, rounding). Har din dono ka **reconciliation** karo aur farak ek threshold (jaise 1–2%) se upar jaaye toh alert.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U40, U41, U42, U43): **Anthropic** Usage and Cost API (Admin key): `GET /v1/organizations/usage_report/messages` (uncached input, cached input, cache creation, output tokens; `bucket_width` `1m`/`1h`/`1d`; group by model, workspace, API key, service tier ...) aur `GET /v1/organizations/cost_report` (USD, lowest units mein decimal strings); data "typically appears within about 30 minutes", toh ye real-time alerting ke liye nahi, reconciliation ke liye hai. Docs ab is API ko "legacy" kehti hain; naya Usage and Cost Analytics API beta mein hai. Anthropic tiers ab Start / Build / Scale / Custom hain (monthly spend caps $500 / $1,000 / $200,000 / none), aur workspaces ki apni spend limits. **OpenAI**: `GET /v1/organization/usage/completions` (aur embeddings, images ...) aur `GET /v1/organization/costs`; organisation, project aur **API key** level pe monthly hard limits, hit hone pe 429 `organization_spend_limit_exceeded` / `project_spend_limit_exceeded` / `api_key_spend_limit_exceeded`, aur docs saaf kehti hain "Spend alerts do not enforce a cap."
:::

## Prompt registry: versions, labels aur rollback

[aie-06](#/topic/aie-06) mein base dekha tha: har prompt version immutable, content hash, canary aur rollback config se. Production mein iske upar ek **registry** aur ek **client** chahiye, aur kuch rules jo outage mein kaam aate hain:

- **Labels** (`production`, `staging`, `canary`, kabhi tenant ya experiment ke naam) versions ki taraf point karte hain. App code `support-bot` ka `production` label maangta hai, version number nahi. **Deploy aur rollback = label move karna**, code deploy nahi.
- Label move ek **audited** event hai: kisne, kab, kyun, v kya se kya.
- Missing label pe **error**, chupchaap `latest` pe fallback nahi. Typo (`prod`) ko `latest` mil gaya toh ek untested draft production mein chala jaayega.
- Client har request pe registry ko call nahi karta: **cache with TTL**. TTL ke baad **stale-while-revalidate**: purana version turant do, background mein naya lao. Registry down ho toh stale hi chalta rahe.
- Naye pod ka cache khaali aur registry bhi down? Tab build ke andar **bundled fallback** prompt. Ye purana ho sakta hai, isliye trace pe `prompt.source=bundled-fallback` likho aur metric pe alert.
- Version **model ke saath** pinned hai (prompt + model + settings ek unit, [aie-06](#/topic/aie-06)). Label ko naye version pe le jaana model bhi badal sakta hai.

### Demo: labels, cached client, rollback aur outage

Teen versions: v1, v2 (mid-2026-10 pe) aur v3 (mid-2026-12 pe). `production` → v2, `canary` → v3. Phir canary pass hone pe production v3 pe jaata hai, escalations badhne pe rollback v2 pe, phir registry down hoti hai aur ek naya pod start hota hai. Client ka TTL 60 s hai, clock fake.

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    record PromptVersion(String name, int version, String model, String template) {
        String hash() {
            try {
                byte[] d = MessageDigest.getInstance("SHA-256").digest((model + "\n" + template).getBytes(StandardCharsets.UTF_8));
                return HexFormat.of().formatHex(d).substring(0, 8);
            } catch (Exception e) { throw new IllegalStateException(e); }
        }
        String id() { return name + "@v" + version + " (" + hash() + ")"; }
    }

    static final class FakeClock { long sec; }

    static class RegistryDownException extends RuntimeException { RegistryDownException() { super("registry unreachable"); } }

    /** Server side: immutable versions, movable labels, and an audit log of every label move. */
    static final class Registry {
        final Map<String, List<PromptVersion>> versions = new HashMap<>();
        final Map<String, Integer> labels = new HashMap<>();          // "name:label" -> version
        final List<String> audit = new ArrayList<>();
        final FakeClock clock;
        boolean down;
        Registry(FakeClock clock) { this.clock = clock; }

        void save(String name, String model, String template) {      // every save = a new number; nothing is edited
            List<PromptVersion> vs = versions.computeIfAbsent(name, k -> new ArrayList<>());
            vs.add(new PromptVersion(name, vs.size() + 1, model, template));
        }
        void moveLabel(String name, String label, int version, String who, String why) {
            Integer old = labels.put(name + ":" + label, version);
            audit.add(String.format(Locale.ROOT, "t=%3ds %s:%s v%s -> v%d by %s (%s)", clock.sec, name, label,
                    old == null ? "-" : old, version, who, why));
        }
        PromptVersion get(String name, String label) {
            if (down) throw new RegistryDownException();
            Integer v = labels.get(name + ":" + label);
            if (v == null) throw new NoSuchElementException("404: no label '" + label + "' on " + name);   // never guess
            return versions.get(name).get(v - 1);
        }
    }

    /** Client side, inside each app instance: cache with a TTL, stale-while-revalidate, and a bundled fallback. */
    static final class PromptClient {
        record Entry(PromptVersion prompt, long fetchedAt) {}
        static final long TTL_SEC = 60;
        final Registry registry;
        final FakeClock clock;
        final PromptVersion bundledFallback;                      // shipped inside the build, used only if nothing else works
        final Map<String, Entry> cache = new HashMap<>();
        PromptClient(Registry r, FakeClock c, PromptVersion fallback) { registry = r; clock = c; bundledFallback = fallback; }

        String get(String name, String label) {
            String key = name + ":" + label;
            Entry e = cache.get(key);
            if (e != null && clock.sec - e.fetchedAt() < TTL_SEC) return e.prompt().id() + "  source=cache";
            if (e != null) {                                      // stale: answer now, refresh "in the background"
                String served = e.prompt().id() + "  source=stale";
                try {
                    cache.put(key, new Entry(registry.get(name, label), clock.sec));
                    return served + ", refreshed to " + cache.get(key).prompt().id();
                } catch (RegistryDownException ex) {
                    return served + ", refresh failed: keep serving it";
                }
            }
            try {
                PromptVersion p = registry.get(name, label);
                cache.put(key, new Entry(p, clock.sec));
                return p.id() + "  source=registry";
            } catch (RegistryDownException ex) {
                return bundledFallback.id() + "  source=bundled-fallback (registry down, empty cache)";
            }
        }
    }

    public static void main(String[] args) {
        FakeClock clock = new FakeClock();
        Registry reg = new Registry(clock);
        reg.save("support-bot", "mid-2026-10", "You are the support assistant for ExampleShop. ...");          // v1
        reg.save("support-bot", "mid-2026-10", "You are the support assistant for ExampleShop. Cite the policy. ...");  // v2
        reg.save("support-bot", "mid-2026-12", "You are the support assistant for ExampleShop. Cite the policy id. ..."); // v3
        reg.moveLabel("support-bot", "production", 2, "release-bot", "initial");
        reg.moveLabel("support-bot", "canary", 3, "release-bot", "offline eval passed");

        PromptVersion bundled = reg.versions.get("support-bot").get(0);   // v1: what production was when this build was cut
        PromptClient podA = new PromptClient(reg, clock, bundled);

        String[][] steps = {
                {"0", "get", "production"}, {"20", "get", "canary"}, {"30", "get", "production"},
                {"40", "move", "production", "3", "canary metrics ok"},
                {"50", "get", "production"}, {"70", "get", "production"}, {"80", "get", "production"},
                {"90", "move", "production", "2", "ROLLBACK: escalations up 30%"},
                {"95", "get", "production"}, {"100", "get", "prod"}, {"140", "get", "production"},
                {"150", "down"}, {"205", "get", "production"}, {"210", "podB"}};
        PromptClient current = podA;
        String pod = "pod-a";
        for (String[] s : steps) {
            clock.sec = Long.parseLong(s[0]);
            switch (s[1]) {
                case "get" -> {
                    String result;
                    try { result = current.get("support-bot", s[2]); }
                    catch (NoSuchElementException e) { result = "ERROR " + e.getMessage(); }
                    System.out.printf(Locale.ROOT, "t=%3ds %s get %-10s -> %s%n", clock.sec, pod, s[2], result);
                }
                case "move" -> {
                    reg.moveLabel("support-bot", s[2], Integer.parseInt(s[3]), "release-bot", s[4]);
                    System.out.printf(Locale.ROOT, "t=%3ds label %s -> v%s (%s)%n", clock.sec, s[2], s[3], s[4]);
                }
                case "down" -> { reg.down = true; System.out.printf(Locale.ROOT, "t=%3ds registry goes down%n", clock.sec); }
                case "podB" -> {
                    current = new PromptClient(reg, clock, bundled);
                    pod = "pod-b";
                    System.out.printf(Locale.ROOT, "t=%3ds new pod-b starts with an empty cache%n", clock.sec);
                    System.out.printf(Locale.ROOT, "t=%3ds %s get %-10s -> %s%n", clock.sec, pod, "production",
                            current.get("support-bot", "production"));
                }
            }
        }
        System.out.println();
        System.out.println("audit log:");
        reg.audit.forEach(a -> System.out.println("  " + a));
    }
}
```

```output
t=  0s pod-a get production -> support-bot@v2 (d3fd57a0)  source=registry
t= 20s pod-a get canary     -> support-bot@v3 (b61bca5a)  source=registry
t= 30s pod-a get production -> support-bot@v2 (d3fd57a0)  source=cache
t= 40s label production -> v3 (canary metrics ok)
t= 50s pod-a get production -> support-bot@v2 (d3fd57a0)  source=cache
t= 70s pod-a get production -> support-bot@v2 (d3fd57a0)  source=stale, refreshed to support-bot@v3 (b61bca5a)
t= 80s pod-a get production -> support-bot@v3 (b61bca5a)  source=cache
t= 90s label production -> v2 (ROLLBACK: escalations up 30%)
t= 95s pod-a get production -> support-bot@v3 (b61bca5a)  source=cache
t=100s pod-a get prod       -> ERROR 404: no label 'prod' on support-bot
t=140s pod-a get production -> support-bot@v3 (b61bca5a)  source=stale, refreshed to support-bot@v2 (d3fd57a0)
t=150s registry goes down
t=205s pod-a get production -> support-bot@v2 (d3fd57a0)  source=stale, refresh failed: keep serving it
t=210s new pod-b starts with an empty cache
t=210s pod-b get production -> support-bot@v1 (45adf544)  source=bundled-fallback (registry down, empty cache)

audit log:
  t=  0s support-bot:production v- -> v2 by release-bot (initial)
  t=  0s support-bot:canary v- -> v3 by release-bot (offline eval passed)
  t= 40s support-bot:production v2 -> v3 by release-bot (canary metrics ok)
  t= 90s support-bot:production v3 -> v2 by release-bot (ROLLBACK: escalations up 30%)
```

Output padho:

- t=40 pe label v3 pe gaya, par pod-a ko t=70 tak v2 hi mila (cache fresh tha). t=70 pe stale v2 diya aur background mein v3 laaya; t=80 se v3. Matlab **label move ka asar TTL jitni der mein pahunchta hai**.
- Rollback ke saath bhi wahi: t=90 pe label v2 pe wapas, par pod-a t=140 tak v3 serve karta raha (50 s). Normal release ke liye theek hai; emergency rollback ke liye ya toh TTL chhota rakho, ya registry se pods ko "invalidate" push karo (pub-sub), aur incident ke dauraan ye delay yaad rakho.
- t=100 pe `prod` (typo): 404 error. Registry ne andaaza nahi lagaya.
- t=150 se registry down. pod-a ka cache stale hai, refresh fail hua, toh stale v2 chalta raha: **registry outage, app outage nahi bana**. Naya pod-b khaali cache ke saath aaya, toh build mein bundled **v1** mila, jo current production (v2) se purana hai. Yahi trade-off hai: kuch na dene se purana prompt behtar, par ye dikhna chahiye (source flag + alert), chhupna nahi.
- Audit log mein har label move "kisne aur kyun" ke saath. Incident review mein pehla sawaal: "10:00 baje kya badla?"

::: note
**Current as of Dec 2026** (docs/ai-facts.md U2, U10): Langfuse prompt management isi model pe hai: har save ek immutable numbered version, labels (`production`, `staging`, ...) versions pe point karte hain, `latest` apne aap; bina label ke fetch `production` deta hai; missing label pe 404 ("Langfuse never silently falls back to `production` or `latest`"); SDK client-side cache default TTL 60 seconds, stale prompt "immediately" serve karke background mein revalidate; aur ek `fallback` prompt empty cache + API outage ke liye. LangSmith Prompt Hub, MLflow Prompt Registry aur PromptLayer bhi milta-julta pattern dete hain: prompts code ke bahar, immutable versions, movable labels, client caching, trace pe prompt version.
:::

## Release process: eval gate → shadow → canary → full

Prompt, model, tools ya retrieval config: inme se kuch bhi badle, ek LLM feature ka behaviour badal jaata hai. Isliye ek **release unit** socho: `prompt version + model version + sampling settings + tool schemas + retrieval config (index version, top-k)`. Inme se koi bhi badle toh naya release, aur har release yahi raasta leta hai:

```mermaid
flowchart LR
    C["Change: prompt, model, tools or retrieval"] --> G{"Offline eval gate"}
    G -->|regression| X["Blocked, fix first"]
    G -->|pass| S["Shadow on real traffic"]
    S --> K["Canary 1% to 5% to 25%"]
    K -->|metrics worse| RB["Rollback: move the label back"]
    K -->|metrics ok| F["Full rollout, watch 24-48 h"]
```

| Stage | Kya hota hai | Pass rule | Kya pakadta hai |
|---|---|---|---|
| **Offline eval gate** | Golden set + regression cases CI mein ([aie-16](#/topic/aie-16)) | Koi important slice regress na ho; cost/tokens per case budget mein | Prompt/model ke obvious regressions, format breaks |
| **Shadow** | Real traffic ka sample naye release pe bhi, jawab user ko nahi; dono outputs ka comparison (judge, diffs, tokens) | Disagreement rate aur cost farak expected range mein | Real traffic ka distribution jo golden set mein nahi; tokenizer se badla cost |
| **Canary** | Users ka chhota hissa (stable bucket, user-id hash) naye release pe | Guardrail metrics (escalation, parse failures, thumbs-down, cost per task, p95 latency) baseline se kharab na hon | Asli user behaviour; statistically "behtar hai ya nahi" ke liye A/B ([gsd-d08](#/topic/gsd-d08)) |
| **Full** | Label move; purana release warm rakho | 24–48 ghante metrics stable | Slow-burn issues (din ke alag hisse, alag tenants) |

Kuch rules jo log bhool jaate hain:

- **Shadow ka bill lagta hai** (sample ke har request pe ek extra call), aur shadow mein side effects band: tool calls jo kuch likhte hain (refund, email) shadow mein **kabhi nahi** chalne chahiye. Read-only tools hi, ya recorded results.
- **Fallback chain bhi release ka hissa hai**: primary badla toh fallback model+prompt ki jodi bhi naye eval pe chalni chahiye ([gsd-d05](#/topic/gsd-d05) deep dive 8).
- **Vendor ka model change bhi release hai**: exact versions pin karo; deprecation notice aaya toh naya version isi pipeline se aata hai, "alias ne apne aap update kar diya" se nahi ([aie-03](#/topic/aie-03)).
- **Rollback ka button test karo**: pichhla release warm hai? Cache keys mein prompt version hai (neeche), toh rollback pe purane cached jawab phir valid ho jaate hain, galat nahi.

::: interview
"PM chahta hai naya prompt aaj hi sab users ko de do, kyunki demo mein achha lag raha tha. Kya karoge?" Strong answer: "Demo ke 5 examples evidence nahi hain. Naya prompt registry mein ek naya immutable version banega. Pehle offline gate: golden set aur purane failures ke regression cases, slice-wise, plus tokens per case, kyunki lamba prompt har call pe paisa hai. Phir thodi der shadow, taaki real traffic pe disagreement aur cost dikhe. Phir 5% canary, user-id bucket se, escalation rate, parse failures, thumbs-down, cost per successful task aur p95 latency pe. Theek raha toh label production pe move, aur 24 ghante nazar. Kharab hua toh label wapas, deploy nahi. Agar aaj hi zaroori hai toh feature flag se ek tenant ya internal users pe pehle."
:::

## Routing aur fallbacks: app ke andar

Router aur cascade ka basic [aie-03](#/topic/aie-03) mein hai: **router** call se pehle decide karta hai (rules ya chhota classifier), **cascade** pehle sasta model chalata hai aur uske jawab ko check karke zaroorat ho toh bada model. Platform level pe (40 teams, many providers) routing, quotas aur fallbacks gateway ka kaam hai ([gsd-d05](#/topic/gsd-d05)). Par ek akeli app ko bhi ek chhota version chahiye, aur uske rules wahi hain jo gateway ke:

1. **Error ko sahi naam do.** 400 (request galat) pe na retry, na fallback: doosra model bhi wahi galat request paayega. 529/overloaded pe same model pe turant retry nahi (load mat badhao). 429 `retry-after` ke saath ho toh woh target utni der sabke liye skip. Detail table [gsd-d05](#/topic/gsd-d05) deep dive 2 mein.
2. **Fallback = model + prompt ki evaluated jodi.** Prompt ek model pe tune hua hai; doosre vendor ke model ko wahi prompt dena "available" hai, "sahi" nahi. Jo jodi eval nahi hui woh chain mein nahi.
3. **Fallback sirf pehle byte se pehle.** Stream shuru ho chuka aur beech mein toota, toh chupchaap doosre model se naya jawab jodna mana: user ko do aadhe jawab milenge. "Interrupted, retry?" dikhao.
4. **Circuit breaker per target**: lagatar failures pe target ko kuch der skip karo, phir ek probe ([hld-21](#/topic/hld-21)).
5. **Har decision trace pe**: `fallback_index`, `degraded`, kaunsa model aur prompt version. Warna "quality kal kyun giri?" ka jawab nahi milega (aadha traffic chhote model pe tha).
6. **Retries ek hi layer pe**: SDK, app aur gateway teeno retry karein toh ek request 27 calls ([aie-05](#/topic/aie-05)). Gateway hai toh app retry nahi karta; is demo mein retries zero hain, sirf fallback.

### Demo: fallback chain with breaker

Chain mein teen steps: vendor-a ka mid model (primary), vendor-b ka mid model (apne tuned prompt ke saath), aur self-hosted small model (degraded mode). Breaker 3 lagatar failures pe 30 s ke liye OPEN.

```java run
import java.util.*;

public class Main {
    enum Outcome { OK, OVERLOADED, SERVER_ERROR, TIMEOUT, BAD_REQUEST, MID_STREAM_ERROR }

    /** A fallback step is a model AND the prompt version that was evaluated with it. */
    record Step(String model, String prompt, boolean degraded) {}

    static final class Breaker {                          // per model: 3 failures in a row -> OPEN for 30 s
        int failures;
        long openUntil = -1;
        boolean halfOpen;
        boolean allows(long now) {
            if (openUntil >= 0 && now >= openUntil) { openUntil = -1; halfOpen = true; }   // one probe
            return openUntil < 0;
        }
        String ok() { String n = halfOpen ? " (probe ok: CLOSED)" : ""; failures = 0; halfOpen = false; return n; }
        String fail(long now) {
            failures++;
            if (halfOpen || failures >= 3) { openUntil = now + 30; halfOpen = false; return " -> breaker OPEN until t=" + openUntil; }
            return " (" + failures + " in a row)";
        }
    }

    static final List<Step> CHAIN = List.of(
            new Step("vendor-a/mid-2026-10", "support-bot@v8", false),
            new Step("vendor-b/mid-2026-09", "support-bot-b@v3", false),
            new Step("self/small-2026-08", "support-bot-small@v2", true));
    static final Map<String, Breaker> breakers = new HashMap<>();
    static final Map<String, Integer> served = new TreeMap<>();

    /** script: what each model does for this request (models not listed are never called). */
    static void handle(String id, long now, Map<String, Outcome> script) {
        System.out.println(id + " t=" + now);
        for (int i = 0; i < CHAIN.size(); i++) {
            Step s = CHAIN.get(i);
            Breaker b = breakers.computeIfAbsent(s.model(), k -> new Breaker());
            if (!b.allows(now)) { System.out.printf(Locale.ROOT, "   %-22s skipped, breaker OPEN%n", s.model()); continue; }
            Outcome o = script.get(s.model());
            switch (o) {
                case OK -> {
                    System.out.printf(Locale.ROOT, "   %-22s ok%s%n", s.model(), b.ok());
                    System.out.printf(Locale.ROOT, "   => answer from %s with %s  [trace: fallback_index=%d degraded=%b]%n",
                            s.model(), s.prompt(), i, s.degraded());
                    served.merge(i == 0 ? "primary" : s.degraded() ? "degraded" : "fallback", 1, Integer::sum);
                    return;
                }
                case BAD_REQUEST -> {                          // our request is wrong: another model will not fix it
                    System.out.printf(Locale.ROOT, "   %-22s 400: no fallback, breaker untouched%n", s.model());
                    System.out.println("   => error to the caller (fix the request)");
                    served.merge("failed", 1, Integer::sum);
                    return;
                }
                case MID_STREAM_ERROR -> {                     // the user already saw half an answer
                    System.out.printf(Locale.ROOT, "   %-22s error after 120 streamed tokens%s%n", s.model(), b.fail(now));
                    System.out.println("   => no silent switch: show \"answer interrupted, retry?\"");
                    served.merge("failed", 1, Integer::sum);
                    return;
                }
                default -> System.out.printf(Locale.ROOT, "   %-22s %s before the first byte%s%n", s.model(),
                        o.name().toLowerCase(Locale.ROOT).replace('_', ' '), b.fail(now));
            }
        }
        System.out.println("   => every step failed: non-LLM path (\"try again in a minute\", human queue)");
        served.merge("failed", 1, Integer::sum);
    }

    public static void main(String[] args) {
        String a = "vendor-a/mid-2026-10", b = "vendor-b/mid-2026-09", c = "self/small-2026-08";
        handle("r1", 0, Map.of(a, Outcome.OK));
        handle("r2", 1, Map.of(a, Outcome.OVERLOADED, b, Outcome.OK));
        handle("r3", 2, Map.of(a, Outcome.SERVER_ERROR, b, Outcome.OK));
        handle("r4", 3, Map.of(a, Outcome.TIMEOUT, b, Outcome.OK));
        handle("r5", 4, Map.of(b, Outcome.OVERLOADED, c, Outcome.OK));
        handle("r6", 5, Map.of(b, Outcome.BAD_REQUEST));
        handle("r7", 6, Map.of(b, Outcome.MID_STREAM_ERROR));
        handle("r8", 40, Map.of(a, Outcome.OK));
        System.out.println("served: " + served);
    }
}
```

```output
r1 t=0
   vendor-a/mid-2026-10   ok
   => answer from vendor-a/mid-2026-10 with support-bot@v8  [trace: fallback_index=0 degraded=false]
r2 t=1
   vendor-a/mid-2026-10   overloaded before the first byte (1 in a row)
   vendor-b/mid-2026-09   ok
   => answer from vendor-b/mid-2026-09 with support-bot-b@v3  [trace: fallback_index=1 degraded=false]
r3 t=2
   vendor-a/mid-2026-10   server error before the first byte (2 in a row)
   vendor-b/mid-2026-09   ok
   => answer from vendor-b/mid-2026-09 with support-bot-b@v3  [trace: fallback_index=1 degraded=false]
r4 t=3
   vendor-a/mid-2026-10   timeout before the first byte -> breaker OPEN until t=33
   vendor-b/mid-2026-09   ok
   => answer from vendor-b/mid-2026-09 with support-bot-b@v3  [trace: fallback_index=1 degraded=false]
r5 t=4
   vendor-a/mid-2026-10   skipped, breaker OPEN
   vendor-b/mid-2026-09   overloaded before the first byte (1 in a row)
   self/small-2026-08     ok
   => answer from self/small-2026-08 with support-bot-small@v2  [trace: fallback_index=2 degraded=true]
r6 t=5
   vendor-a/mid-2026-10   skipped, breaker OPEN
   vendor-b/mid-2026-09   400: no fallback, breaker untouched
   => error to the caller (fix the request)
r7 t=6
   vendor-a/mid-2026-10   skipped, breaker OPEN
   vendor-b/mid-2026-09   error after 120 streamed tokens (2 in a row)
   => no silent switch: show "answer interrupted, retry?"
r8 t=40
   vendor-a/mid-2026-10   ok (probe ok: CLOSED)
   => answer from vendor-a/mid-2026-10 with support-bot@v8  [trace: fallback_index=0 degraded=false]
served: {degraded=1, failed=2, fallback=3, primary=2}
```

- r2–r4: vendor-a teen baar fail (overloaded, 500, timeout), har baar vendor-b ne bachaya, aur teesri failure pe breaker OPEN. Har fallback jawab vendor-b ke **apne prompt** `support-bot-b@v3` ke saath gaya, primary wale `@v8` ke saath nahi.
- r5: vendor-a skip (breaker), vendor-b overloaded, small model ne serve kiya: trace pe `degraded=true`. Product decide karta hai ki degraded mode mein UI kuch kahe ya nahi ("basic mode"), par dashboard pe ye **fallback rate** ki tarah dikhna chahiye.
- r6: 400 pe na fallback, na breaker count. r7: 120 tokens stream hone ke baad error: koi silent switch nahi.
- r8 (t=40): breaker ka waqt khatam, ek probe, pass, CLOSED.
- Summary: 8 mein se 2 primary pe, 4 fallback/degraded pe. Itna fallback rate apne aap mein ek incident hai (primary bimar hai), chahe user ko error kam dikhe.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U44, U45, U46, U19, U38): learned routers aur cascades ke research results: **RouteLLM** (2024) strong/weak model ke beech per-query router, "cost reductions of over 85% on MT Bench" while "achieving 95% of GPT-4's performance" (repo 2024 ke baad maintained nahi, research artefact); **FrugalGPT** (2023) cascade se "up to 98% cost reduction" (2023 ke models aur benchmarks pe). Commercial routers (jaise Not Diamond) bhi hain. Router call se pehle decide karta hai (ek call), cascade sasta jawab dekh ke (escalation pe dono calls ka bill). **Frameworks**: Spring AI ka `spring.ai.retry.*` sirf kuch integrations pe lagta hai (OpenAI aur Anthropic models apne SDK ke retries use karte hain), aur ek vendor se doosre vendor pe generic fallback built-in nahi: tum khud likho ya gateway use karo. Anthropic ka server-side fallback (beta) sirf **refusal** pe hai (safety classifier ne mana kiya toh doosra model), outage fallback nahi; output ke beech refusal ho toh woh same stream mein ek visible `fallback` block daal ke continue karta hai, yaani switch explicit hai, silent nahi.
:::

## Caching: teen layers, teen rules

| Layer | Kya cache hota hai | Risk | Kahan padha |
|---|---|---|---|
| **Provider prompt cache** | Prompt ka stable prefix (system, tools, purane turns) | Lagbhag zero: jawab har baar fresh banta hai, sirf input sasta aur TTFT kam | [aie-07](#/topic/aie-07) |
| **Exact response cache** | Poora jawab, same request ke liye | Key mein kuch chhoot gaya toh galat tenant/version ka jawab | Neeche, aur [gsd-d05](#/topic/gsd-d05) deep dive 4 |
| **Semantic cache** | Poora jawab, **milte-julte** sawaal ke liye | False hit = confident galat jawab | Neeche |

Pehli layer lagbhag free hai, par tum use khud tod sakte ho agar prompt ke shuru mein kuch badalne wala daala (timestamp, request id). Response cache ka faida bhi hamesha nahi: chat jaise personal, multi-turn traffic pe hit rate kam hota hai. FAQ bots, eval reruns, batch jobs ke duplicates, autocomplete jaise jagah pe zyada.

### Exact-match cache: key mein kya jaata hai

Rule: **jo bhi cheez jawab badal sakti hai, woh key mein.** Key "user ka sawaal" nahi, **final rendered request** se banti hai:

| Key ka hissa | Kyun | Chhoota toh |
|---|---|---|
| Scope: tenant; personal data ho toh user | Alag tenants ke alag system prompts/policies; personal jawab sirf usi user ke | Cross-tenant ya cross-user leak |
| Resolved model version (alias nahi) | Model badla toh jawab badla | Naya model, purane model ke jawab |
| Prompt name + version (+ hash) | Policy text prompt mein hai | v9 rollout ke baad v8 ke jawab; rollback pe purane phir valid (achha) |
| Tool definitions (schema hash) | Naya tool aaya toh model tool call kar sakta hai | "Contact support" jabki ab `start_return` tool hai |
| Sampling params, `max_tokens` | Chhota `max_tokens` = kata hua jawab | Kata jawab bade request ko |
| Normalised messages | Extra spaces/newlines se hit na toote | Bekaar misses (lowercase mat karo: "US" vs "us") |
| Retrieval context ya index version | RAG mein jawab docs pe depend karta hai | Doc update ke baad purana jawab |

Do aur rules: **temperature > 0 pe cache mat karo** (cache ek sample freeze kar dega), jab tak feature explicitly yahi na chahe; aur **TTL hamesha** (policy docs badalte hain). Neeche ek naive key (sirf sawaal ka text) vs poori key, ek hi request sequence pe:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    record Req(String id, String tenant, String user, boolean personal, String prompt, String model,
               String tools, double temperature, int maxTokens, String question, String truth) {}

    static String sha(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))).substring(0, 10);
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    static String norm(String s) { return s.strip().replaceAll("\\s+", " "); }   // no lowercasing

    /** The naive key most first versions ship: just the user's text. */
    static String naiveKey(Req r) { return sha(r.question()); }

    /** Everything that can change the answer goes into the key; null = do not cache this request. */
    static String fullKey(Req r) {
        if (r.temperature() > 0) return null;                              // a cache would freeze one sample
        String scope = r.personal() ? r.tenant() + "/user/" + r.user() : r.tenant();
        return sha(String.join("\u0000", "scope=" + scope, "model=" + r.model(), "prompt=" + r.prompt(),
                "tools=" + r.tools(), "t=" + r.temperature(), "max=" + r.maxTokens(), "q=" + norm(r.question())));
    }

    public static void main(String[] args) {
        String q = "What is your return window?";
        List<Req> reqs = List.of(
                new Req("c1", "acme", "u1", false, "faq@v8#3be1", "mid-2026-10", "tools#a1", 0, 300, q, "acme-v8: 10 days"),
                new Req("c2", "acme", "u2", false, "faq@v8#3be1", "mid-2026-10", "tools#a1", 0, 300, q, "acme-v8: 10 days"),
                new Req("c3", "globex", "u3", false, "faq-globex@v2#77c0", "mid-2026-10", "tools#a1", 0, 300, q, "globex: 15 days"),
                new Req("c4", "acme", "u4", false, "faq@v9#c41d", "mid-2026-10", "tools#a1", 0, 300, q, "acme-v9: 30 days"),
                new Req("c5", "acme", "u4", false, "faq@v9#c41d", "mid-2026-10", "tools#a1", 0, 300, "  What is your   return window? ", "acme-v9: 30 days"),
                new Req("c6", "acme", "u5", true, "faq@v9#c41d", "mid-2026-10", "tools#a1", 0, 300, "Where is my order?", "u5: ES-2001 ships today"),
                new Req("c7", "acme", "u6", true, "faq@v9#c41d", "mid-2026-10", "tools#a1", 0, 300, "Where is my order?", "u6: ES-3090 delivered"),
                new Req("c8", "acme", "u7", false, "faq@v9#c41d", "mid-2026-10", "tools#b2", 0, 300, q, "acme-v9 + start_return tool: offers to start a return"),
                new Req("c9", "acme", "u8", false, "promo@v1#90aa", "mid-2026-10", "tools#a1", 0.9, 60, "Write a tagline for the sale", "a fresh tagline"));

        Map<String, String> naive = new HashMap<>(), full = new HashMap<>();
        int naiveWrong = 0, fullWrong = 0, naiveHits = 0, fullHits = 0;
        System.out.println("id   naive key (question only)                    full key");
        for (Req r : reqs) {
            String nk = naiveKey(r), nRes;
            if (naive.containsKey(nk)) {
                naiveHits++;
                boolean ok = naive.get(nk).equals(r.truth());
                if (!ok) naiveWrong++;
                nRes = ok ? "HIT ok" : "HIT WRONG: got \"" + naive.get(nk) + "\"";
            } else { naive.put(nk, r.truth()); nRes = "miss"; }

            String fk = fullKey(r), fRes;
            if (fk == null) fRes = "not cached (temperature > 0)";
            else if (full.containsKey(fk)) {
                fullHits++;
                boolean ok = full.get(fk).equals(r.truth());
                if (!ok) fullWrong++;
                fRes = ok ? "HIT ok" : "HIT WRONG";
            } else { full.put(fk, r.truth()); fRes = "miss"; }
            System.out.printf(Locale.ROOT, "%-4s %-44s %s%n", r.id(), nRes, fRes);
        }
        System.out.println();
        System.out.println("naive key: " + naiveHits + " hits, " + naiveWrong + " wrong");
        System.out.println("full key : " + fullHits + " hits, " + fullWrong + " wrong");
    }
}
```

```output
id   naive key (question only)                    full key
c1   miss                                         miss
c2   HIT ok                                       HIT ok
c3   HIT WRONG: got "acme-v8: 10 days"            miss
c4   HIT WRONG: got "acme-v8: 10 days"            miss
c5   miss                                         HIT ok
c6   miss                                         miss
c7   HIT WRONG: got "u5: ES-2001 ships today"     miss
c8   HIT WRONG: got "acme-v8: 10 days"            miss
c9   miss                                         not cached (temperature > 0)

naive key: 5 hits, 4 wrong
full key : 2 hits, 0 wrong
```

- c3: globex ka apna prompt hai (15-day policy), naive key ne use acme ka "10 days" de diya. c4: acme ne v9 (30 days) release kiya, naive key ne v8 ka jawab diya. c7: **u6 ko u5 ke order ki details** mili: ye privacy incident hai, "galat jawab" nahi. c8: naya `start_return` tool aaya, naive key ne purana jawab diya jo tool ke bare mein jaanta hi nahi.
- c5: naive key **miss** hui kyunki spaces alag the, poori key **hit** (normalisation). Matlab poori key sirf safe nahi, kuch jagah zyada hits bhi deti hai.
- Naive: 5 hits, 4 galat. Poori key: 2 hits, 0 galat. Hit rate cache ka metric nahi hai; **correct** hit rate hai.
- Production mein canonical JSON (sorted keys) ka SHA-256 lo; demo mein fields `\u0000` se jode hain taaki ek field ka text doosre mein "khisak" ke same key na bana de.

### Semantic cache: "milta-julta" kitna milta-julta?

Semantic cache sawaal ka embedding banata hai, cache mein sabse paas wala purana sawaal dhoondhta hai, aur similarity threshold se upar ho toh uska jawab deta hai. Hit rate exact cache se zyada hota hai ("How can I cancel my order?" bhi hit), par embeddings matlab ke **saare** farak nahi pakadte: negation, numbers, country codes, product names. Neeche ek deterministic toy embedder (har shabd ke character trigrams, 256 buckets mein hash, normalised; [aie-04](#/topic/aie-04) ke hashing embedder jaisa) se teen cached sawaal aur aath naye sawaal, jinka "sahi jawab same hai ya nahi" humein pata hai:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    static final int DIM = 256;

    /** Deterministic toy embedder: character trigrams of each word, hashed into 256 buckets, L2-normalised. */
    static double[] embed(String text) {
        double[] v = new double[DIM];
        for (String w : text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9 ]", " ").trim().split("\\s+")) {
            String p = "#" + w + "#";
            for (int i = 0; i + 3 <= p.length(); i++) v[fnv(p.substring(i, i + 3)) % DIM] += 1;
        }
        double n = 0;
        for (double x : v) n += x * x;
        n = Math.sqrt(n);
        for (int i = 0; i < DIM; i++) v[i] /= n;
        return v;
    }

    static int fnv(String s) {                            // FNV-1a, 32-bit, non-negative
        int h = 0x811c9dc5;
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
        return h & 0x7fffffff;
    }

    static double cos(double[] a, double[] b) { double d = 0; for (int i = 0; i < DIM; i++) d += a[i] * b[i]; return d; }

    /** A cheap guard: the "must match exactly" words (negations, country codes, numbers) must be identical. */
    static Set<String> critical(String text) {
        Set<String> out = new TreeSet<>();
        for (String w : text.replaceAll("[^A-Za-z0-9 ]", " ").trim().split("\\s+")) {
            String lw = w.toLowerCase(Locale.ROOT);
            if (Set.of("not", "no", "never", "dont", "without").contains(lw) || w.matches("[A-Z]{2}|\\d+")) out.add(lw);
        }
        return out;
    }

    record Entry(String question, String intent) {}
    record Query(String text, String intent) {}

    public static void main(String[] args) {
        List<Entry> cache = List.of(
                new Entry("How do I cancel my order?", "cancel-how"),
                new Entry("What is the return window for shoes?", "return-shoes"),
                new Entry("Refund for orders shipped to the EU", "refund-eu"));
        List<Query> queries = List.of(
                new Query("how do i cancel my order", "cancel-how"),
                new Query("How can I cancel my order?", "cancel-how"),
                new Query("Cancel my order, how?", "cancel-how"),
                new Query("Return window for shoes?", "return-shoes"),
                new Query("Do not cancel my order", "dont-cancel"),
                new Query("How do I cancel my subscription?", "cancel-sub"),
                new Query("What is the return window for shirts?", "return-shirts"),
                new Query("Refund for orders shipped to the US", "refund-us"));

        double[][] cacheVecs = cache.stream().map(e -> embed(e.question())).toArray(double[][]::new);
        double[] best = new double[queries.size()];
        int[] bestIdx = new int[queries.size()];
        System.out.println("query                                   nearest cached question               cosine  same answer?");
        for (int q = 0; q < queries.size(); q++) {
            double[] v = embed(queries.get(q).text());
            for (int e = 0; e < cache.size(); e++) {
                double s = cos(v, cacheVecs[e]);
                if (s > best[q]) { best[q] = s; bestIdx[q] = e; }
            }
            Entry e = cache.get(bestIdx[q]);
            System.out.printf(Locale.ROOT, "%-39s %-37s %.3f   %s%n", queries.get(q).text(), e.question(), best[q],
                    e.intent().equals(queries.get(q).intent()) ? "yes" : "NO");
        }

        System.out.println();
        System.out.println("threshold  hits  correct  FALSE hits  missed paraphrases");
        for (double th : new double[] {0.95, 0.90, 0.85, 0.80, 0.65}) {
            int hits = 0, correct = 0, wrong = 0, missed = 0;
            for (int q = 0; q < queries.size(); q++) {
                boolean same = cache.get(bestIdx[q]).intent().equals(queries.get(q).intent());
                if (best[q] >= th) { hits++; if (same) correct++; else wrong++; }
                else if (same) missed++;
            }
            System.out.printf(Locale.ROOT, "  %.2f      %d      %d         %d            %d%n", th, hits, correct, wrong, missed);
        }
        int hits = 0, wrong = 0;
        List<String> blocked = new ArrayList<>();
        for (int q = 0; q < queries.size(); q++) {
            if (best[q] < 0.80) continue;
            Set<String> a = critical(queries.get(q).text()), b = critical(cache.get(bestIdx[q]).question());
            if (!a.equals(b)) { blocked.add(queries.get(q).text() + " " + a + " vs " + b); continue; }
            hits++;
            if (!cache.get(bestIdx[q]).intent().equals(queries.get(q).intent())) wrong++;
        }
        System.out.println();
        System.out.println("0.80 + critical-word guard: " + hits + " hits, " + wrong + " FALSE");
        blocked.forEach(x -> System.out.println("  guard blocked: " + x));
    }
}
```

```output
query                                   nearest cached question               cosine  same answer?
how do i cancel my order                How do I cancel my order?             1.000   yes
How can I cancel my order?              How do I cancel my order?             0.907   yes
Cancel my order, how?                   How do I cancel my order?             0.927   yes
Return window for shoes?                What is the return window for shoes?  0.843   yes
Do not cancel my order                  How do I cancel my order?             0.823   NO
How do I cancel my subscription?        How do I cancel my order?             0.656   NO
What is the return window for shirts?   What is the return window for shoes?  0.862   NO
Refund for orders shipped to the US     Refund for orders shipped to the EU   0.938   NO

threshold  hits  correct  FALSE hits  missed paraphrases
  0.95      1      1         0            3
  0.90      4      3         1            1
  0.85      5      3         2            1
  0.80      7      4         3            0
  0.65      8      4         4            0

0.80 + critical-word guard: 5 hits, 1 FALSE
  guard blocked: Do not cancel my order [not] vs []
  guard blocked: Refund for orders shipped to the US [us] vs [eu]
```

Output padho, ye is section ka sabse important table hai:

- "Refund for orders shipped to the **US**" ka EU wale se cosine **0.938** hai, jo asli paraphrase "How **can** I cancel my order?" (0.907) se bhi **zyada** hai. Matlab koi bhi ek threshold sahi paraphrases ko hit aur galat wale ko miss nahi kar sakta. 0.95 pe sirf exact jaisa sawaal hit hota hai (3 paraphrases miss), 0.90 pe hi ek false hit aa gaya.
- "**Do not** cancel my order" 0.823 pe "How do I cancel my order?" ke paas: 0.80 threshold pe user ko cancel karne ke steps milenge jab woh rokna chahta tha. "shirts" vs "shoes" 0.862: alag product ki return policy.
- 0.80 pe 7 hits mein 3 galat. Har galat hit ek **confident galat jawab** hai jo cache se aaya, model se nahi, toh na guardrail chala na citation.
- Critical-word guard (negation, country codes, numbers same hone chahiye) ne "not" aur "US vs EU" roke, par "shirts vs shoes" phir bhi nikal gaya. Guards madad karte hain, problem khatam nahi karte.

Asli embedding models is toy se kaafi behtar hain, par pattern wahi hai (research bhi yahi kehti hai, note box). Isliye semantic cache ke rules:

1. **Threshold ek product decision hai jo eval se nikalta hai**: real queries ka labelled set banao (same answer / different answer), aur false-hit rate vs hit rate ka curve dekho, jaise upar. Vendor ka default threshold "safe" nahi hai.
2. Sirf **low-risk, non-personal** routes pe (public FAQ). Account, payments, medical, legal, ya jahan negation/number matlab badle wahan nahi. Permissioned content pe nahi ([gsd-d02](#/topic/gsd-d02)).
3. **Scope per tenant** (aur prompt/model version), exact cache jaisa. TTL zaroori.
4. Har miss pe embedding call ka extra latency aur cost lagta hai; hit rate kam hai toh semantic cache ghaate ka sauda hai.
5. **Online napo**: cached jawabon ka ek sample judge karo ([aie-16](#/topic/aie-16)), aur cache-hit responses pe thumbs-down rate alag dekho.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U48, U47, U22, S43, S46): **vCache** (2025) dikhata hai ki saari requests ke liye ek static similarity threshold koi "formal correctness guarantees" nahi deta aur "unexpected error rates" deta hai; woh har cached prompt ka threshold online seekhta hai. **MeanCache** (2024) ki study mein repeated queries "about 31% of the total queries" thi, aur existing caches mein "unacceptable false hit-and-miss rates" the, khaaskar contextual follow-ups pe. **GPTCache** (MIT) sabse famous open-source semantic cache hai par uski last PyPI release Aug 2024 ki hai. **Spring AI** ka `SemanticCacheAdvisor` (Redis) default `similarity-threshold` **0.95** rakhta hai, aur TTL set na karo toh "Cached responses never expire". **Cloudflare AI Gateway** ka cache sirf exact match hai (default off), aur **Redis LangCache** managed semantic cache abhi preview mein hai.
:::

::: interview
"Hamare support bot ka bill bahut hai. Semantic cache laga dein? 40% sawaal toh milte-julte hote hain." Strong answer: "Pehle sasti aur safe cheezein: provider prompt caching sahi lagi hai ya nahi (cache-read share dekhunga), aur public FAQ jaise routes pe exact cache with full key: tenant scope, model version, prompt version, tools hash, params, normalised messages, TTL. Semantic cache sirf low-risk, non-personal routes pe, aur threshold real queries ke labelled set se chunoonga, kyunki negation, numbers aur 'US vs EU' jaise farak embeddings mein chhote dikhte hain: ek false hit ek confident galat jawab hai jo model ke guardrails se bhi nahi guzarta. Launch ke baad cache-hit responses ka judge sample aur thumbs-down rate alag track karunga. Aur 40% ka claim bhi pehle logs se napunga."
:::

## Incident playbook

LLM incidents chaar shakal mein aate hain. Har ek ka pehla signal, pehle 15 minute, aur aam wajah:

| Incident | Pehla signal | Pehle 15 minute | Aam wajahein |
|---|---|---|---|
| **Latency spike** | TTFT p95 / total p95 alert, timeouts badhe | Traces mein kaunsa span badha: model call, retrieval, tool, ya app gap? Vendor status page; fallback rate | Vendor slow/overloaded; prompt lamba hua (prefill time); cache-read share gira (prefix toota); naya reasoning effort; tool ka downstream slow; apne pool exhausted |
| **Cost spike** | Spend anomaly (5x/hour), tokens-per-call alert, budget 80% | Rollup by feature → tenant → user → prompt version; top expensive traces kholo | Runaway agent loop; naye prompt ne input badhaya; cache prefix toota; retry storm; model route badla (mehenga model ya naya tokenizer); abuse (ek user ka script) |
| **Quality drop** | Thumbs-down, escalations, parse failures, judge score gira (aksar ghanton baad) | "Kya badla?": prompt label moves, model version, index/ingestion job, tool API, fallback rate. Bure traces ko slice karo (tenant, language, intent) | Prompt/model release; vendor ne model behaviour badla (pin nahi tha); retrieval index stale ya toota; fallback/degraded traffic badha; cache se galat hits |
| **Provider outage** | 5xx/529/timeouts, breaker OPEN, fallback rate up | Fallbacks chal rahe hain? Degraded mode ki quality theek? Batch/background traffic roko taaki interactive ko capacity mile | Vendor incident; tumhari key/permission (401/403); spend cap hit (429 bina `retry-after`); region issue |

Har incident ke baad wahi teen kaam: (1) **timeline** audit log se (kaunsa label move, kaunsa deploy, kaunsa vendor event); (2) **detection gap**: alert pehle kyun nahi bola? (3) **eval case**: quality incident ke bure traces golden set mein, taaki agli baar CI pakde.

Kuch "chupe hue" incidents jo dashboards pe der se dikhte hain:

- **Tokenizer change**: naya model same text ko zyada tokens mein todta hai; "sasta model" ka cost per call badh gaya ([aie-05](#/topic/aie-05)). Tokens-per-call metric pakadta hai.
- **Cache-breaking change**: kisi ne system prompt ke shuru mein aaj ki date daal di; quality same, par cache-read share 70% se 0% aur TTFT up.
- **Silent fallback**: primary 30% time fail ho raha hai, fallback chal raha hai, errors zero, par quality aur cost dono badle. Fallback rate pe alert chahiye.
- **Max-tokens truncation**: `finish=max_tokens` ka rate badha (naye prompt ne lambe jawab maange), JSON parse failures ke peeche yahi.

::: tip
Har LLM feature ke dashboard pe ek "**what changed**" panel rakho: prompt label moves, model/route versions, index builds, deploys, aur vendor status events, ek hi timeline pe. Aadhe se zyada LLM incidents ka jawab is panel se aata hai.
:::

## Tools: build vs buy

Tracing, prompt registry, cost dashboards: sab khud likh sakte ho (is chapter ke demos ka production version), ya ek LLM observability platform le sakte ho. Socho:

- **Instrumentation standard pe rakho (OpenTelemetry)**, taaki backend badalna sirf exporter badalna ho. Vendor-specific SDK se poora code instrument kiya toh vendor badalna ek project ban jaata hai.
- **Data kahan jaayega?** Traces mein content ho (opt-in) toh woh customer data hai: self-hosted ya region/contract wala vendor.
- **Proxy vs SDK**: proxy-based logging (base URL badlo, sab log) adopt karna sabse aasaan, par proxy critical path pe aa jaata hai aur vendor gaya toh tum phase jaate ho. 2026 mein yahi hua (note box).
- **Gateway ya app?** 40 teams ke liye cost attribution, quotas aur routing gateway pe ([gsd-d05](#/topic/gsd-d05)); feature-level spans (retrieval, tools, agent steps) app ke andar hi bante hain. Dono saath chalte hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U1, U3, U4, U5, U6, U7, U8, U9, O14): 2026 mein LLM observability market tezi se badla. **Langfuse** (MIT outside `ee/`, self-hostable: Postgres + ClickHouse + Redis + S3) ab ClickHouse ka hissa hai, aur Nov 2026 mein usne ek **AI Gateway** (public beta) launch kiya. **LangSmith** (LangChain) hosted hai, self-hosting sirf Enterprise add-on. **Arize Phoenix** (Elastic-2.0, OpenInference conventions on OTel) ki company Arize ko **Dynatrace** ne khareed liya; Phoenix OSS jaari hai. **Traceloop / OpenLLMetry** (Apache-2.0, OTel extensions) **ServiceNow** mein gaya. **Helicone** (proxy-style) ko **Mintlify** ne khareeda aur woh "maintenance mode" mein hai (ek aur sale ki report unconfirmed). **MLflow Tracing** (Apache-2.0, OTel-compatible) aur **Datadog LLM Observability** (APM vendors bhi LLM tracing dete hain) aur options hain. Versions aur owners jaldi badalte hain: chunne se pehle licence, hosting aur OTel support check karo.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: saare spans ke tokens jodo

Dashboard trace ke har span ka `input_tokens` jodta hai. Agent framework root span pe bhi run ka total likhta hai. Kya dikhega?

**Answer**: Cost lagbhag dugna (demo mein $0.008371 vs asli $0.004186), aur agent jitna gehra, utna zyada over-count. Tokens sirf model call (inference) spans se, operation type pe filter karke; aur billing ke liye alag usage events/metrics.

### Trap 2: cost dashboard traces se

Traces 10% head-sampled hain, aur cost dashboard traces se banta hai. Kya galat hai?

**Answer**: Dashboard bill ka ~10% dikhayega, aur ×10 karke bhi mehenge outliers (runaway agent) ya toh poore miss honge ya 10 guna gine jaayenge. Cost har request ke usage event ya counter metric se, bina sampling ke. Traces debugging ke liye, tail sampling ke saath (saare errors, slow, mehenge).

### Trap 3: registry har request pe

App har request pe prompt registry se `production` prompt fetch karti hai, bina cache ke. Registry 10 minute down hui. Kya hoga?

**Answer**: Har LLM feature 10 minute down, jabki prompt badla bhi nahi tha. Client-side cache with TTL, stale-while-revalidate, aur empty cache + outage ke liye bundled fallback (trace pe flag ke saath). Aur missing label pe error, `latest` pe silent fallback nahi.

### Trap 4: label move = turant rollback?

Canary ne escalations badhaye, on-call ne label v8 se v7 pe move kiya aur incident band kar diya. Ek minute baad bhi bure jawab aa rahe hain. Kyun?

**Answer**: Clients ka prompt cache TTL tak purana version (v8) serve karta hai, aur stale-while-revalidate agli request tak. Rollback ka asar TTL + ek request ki der mein aata hai. Emergency ke liye invalidation push ya chhota TTL; aur incident tab band karo jab traces pe `prompt=...@v7` dikhe, label move pe nahi.

### Trap 5: cache key = user ka sawaal

FAQ bot ka response cache key `sha256(question)` hai. Kya galat ho sakta hai?

**Answer**: Ek tenant ka jawab doosre ko, ek user ka personal jawab doosre user ko (privacy incident), prompt ya model release ke baad purane jawab, naye tools ke baad bhi purane jawab. Key mein scope (tenant/user), resolved model version, prompt version, tools hash, params, normalised messages, retrieval/index version; temperature > 0 pe cache nahi; TTL.

### Trap 6: semantic cache threshold 0.8

"Paraphrases miss ho rahe the, toh threshold 0.95 se 0.8 kar diya, hit rate dugna." Kya poochoge?

**Answer**: False hits kitne badhe? Demo mein 0.80 pe 7 mein se 3 hits galat the ("do not cancel" ko cancel ke steps, US ko EU ki refund policy). Threshold labelled real queries pe false-hit rate se chuno, sirf low-risk routes pe, per tenant; aur cache-hit responses ka quality alag napo. Hit rate akela metric nahi.

### Trap 7: spend alert laga hai, toh safe

Feature pe $500/day ka alert hai. Raat ko ek agent loop phasa, subah tak $6,000 kharch. Alert toh bola tha?

**Answer**: Alert cap nahi hai; raat 2 baje kisi ne nahi dekha. Har layer pe hard limits: agent run pe token/step/dollar budget, feature key pe dollar limit (gateway ya vendor), aur org ka spend cap. Alert sirf insaan ko batane ke liye.

### Trap 8: "debugging ke liye sab log karo"

Ek naye feature mein developer ne full prompts aur responses default info logs mein daal diye, "debugging aasaan hogi". Kya hoga?

**Answer**: Customer ka PII (naam, phone, address, order details) general log store mein, lambi retention aur wide access ke saath: compliance incident, aur deletion requests poori karna mushkil. Default metadata only; content opt-in per route, redacted, alag store, chhoti retention, audited access.

## Quick recap

- LLMOps = build → offline eval → release (shadow, canary, full) → observe → failing traces se naye eval cases. Non-determinism, per-request cost, silent quality drops, vendor-owned model versions aur prompts-as-config isse normal ops se alag banate hain.
- **Trace** = spans ka tree: request/agent root, retrieval, embeddings, model calls, tools, guardrails. Model span pe exact model version, prompt version + hash, tokens (input, cache read/write, output, reasoning), cost, TTFT, finish reason, fallback index.
- Tokens/cost sirf model-call spans se jodo (agent span same tokens dobara report kar sakta hai). Billing ke liye unsampled usage events/metrics; traces tail sampling ke saath.
- Content capture default **off**; opt-in per route, redacted, alag store, chhoti retention, audited. User id hashed. OTel GenAI names Development status mein hain: note box dekho.
- Cost attribution: feature, tenant, user, prompt/model version, outcome har call pe tag; versioned price table; daily reconciliation with vendor usage APIs. Dashboard ke 6 numbers: spend vs budget, cost per call, cost per successful task, tokens per call, cache-read share, spend anomalies.
- Alerts cap nahi hain: agent run budget + key/project dollar limits + org spend cap.
- Prompt registry: immutable versions, labels (`production`, `canary`), deploy/rollback = label move (audited), missing label = error, client cache with TTL + stale-while-revalidate + bundled fallback. Rollback TTL jitni der mein pahunchta hai.
- Release unit = prompt + model + params + tools + retrieval config; offline gate → shadow (no side effects) → canary (stable buckets, guardrail metrics) → full; fallback chain bhi re-evaluate.
- App routing: error classification (400 no fallback, 529 no same-target retry), fallback = evaluated model+prompt pair, sirf pehle byte se pehle, breaker per target, decision trace pe, retries ek layer pe. Platform version [gsd-d05](#/topic/gsd-d05).
- Exact cache key = scope + resolved model version + prompt version + tools hash + params + normalised messages (+ index version); temperature > 0 pe nahi; TTL. Semantic cache: koi single threshold paraphrase aur negation/US-vs-EU ko alag nahi karta; low-risk routes, labelled-set threshold, per-tenant scope, online quality check.
- Incidents: latency (kaunsa span), cost (feature → tenant → prompt version), quality (kya badla), outage (fallbacks, degraded quality, batch roko); "what changed" timeline panel.

::: card
@q LLM app ke operations normal backend service se kaise alag hain?
@a Paanch farak: output non-deterministic hai (debug ke liye poora context record karna padta hai), cost har request pe tokens se badalta hai, quality chupchaap girti hai (200 OK par galat jawab), model version vendor ka hai jo retire ya drift hota hai, aur logic ka bada hissa prompt mein hai jo config jaisa badalta hai. Isliye latency/errors ke saath tokens, cost, quality signals aur prompt/model versions bhi track karne padte hain.
:::

::: card
@q LLM request ka trace kaisa dikhta hai, aur model call span pe kya attributes hone chahiye?
@a Spans ka tree: root (request ya agent run: tenant, feature, hashed user), uske neeche retrieval (index version, doc ids), embeddings, model calls aur tool calls, guardrail checks. Model span pe: requested aur actual model version, prompt name + version + hash, input / cache-read / cache-write / output / reasoning tokens, cost, TTFT, total time, finish reason, retries, fallback index. Content (prompt text) sirf opt-in.
:::

::: card
@q Trace ke saare spans ke tokens jodne mein kya problem hai?
@a Agent ya workflow spans aksar poore run ka total usage bhi report karte hain, aur kabhi do layers (app aur gateway) same call ke inference spans banate hain. Sab jodoge toh tokens aur cost do-teen guna dikhenge. Tokens sirf model-call (inference) spans se jodo, operation type pe filter karke, aur billing ke liye unsampled usage events ya metrics use karo.
:::

::: card
@q Traces mein prompts aur responses (content) capture karne ki policy kya honi chahiye?
@a Default off: sirf metadata (tokens, latency, versions, ids). Content opt-in per feature/route, PII redaction ke baad, encrypted, chhoti retention, audited access, ideally alag store mein jiska reference span pe ho. User ka raw id nahi, hash. Deletion requests mein traces aur content store bhi shamil. OTel GenAI conventions bhi kehti hain ki instrumentations by default content capture na karein.
:::

::: card
@q Head sampling aur tail sampling mein kya farak hai, aur LLM apps ke liye kaunsa?
@a Head sampling request ke shuru mein decide karta hai (jaise 10%, trace id hash se): sasta, par baad mein fail ya mehengi hui requests miss ho sakti hain. Tail sampling trace poora hone ke baad decide karta hai: saare errors, slow, mehenge, thumbs-down traces plus thoda random. LLM apps mein interesting requests rare hain, toh tail sampling behtar. Aur cost kabhi sampled traces se nahi.
:::

::: card
@q Cost attribution ke liye har LLM call pe kaunse tags chahiye?
@a Feature (budget aur ownership), tenant/customer (chargeback), hashed user (abuse aur per-user limits), prompt version, model version aur route ("cost kab badla"), aur outcome (success, failed, fallback, cancelled) taaki cost per successful task nikle. Tags request context se automatically aayein. Cost = usage × versioned price table, `cost_micros` jaise integer mein.
:::

::: card
@q Ek LLM feature ke cost dashboard ke 6 numbers kaunse hain?
@a (1) Spend vs budget (daily/monthly, 80% aur 100% alerts), (2) cost per call, (3) cost per successful task (failures aur retries ka asli kharcha), (4) tokens per call, input/output alag, trend ke saath (prompt bloat pakadta hai), (5) cache-read share of input (prefix toota toh girta hai), (6) spend anomalies (ghante ka spend baseline se 5x). Saath mein tenant/user-wise top spenders.
:::

::: card
@q "Tokens per call" ka alert budget alert se pehle kyun bajta hai?
@a Budget alert tab bajta hai jab paisa kharch ho chuka; tokens-per-call ek leading indicator hai. Naye prompt ne har call pe 2,000 tokens jode toh pehle ghante mein hi input per call dugna (2,000 se 4,000) dikhta hai, aur din ka average bhi +58%, jabki daily spend abhi budget ke andar hai. Isse deploy ke turant baad pakad lete ho, mahine ke bill pe nahi.
:::

::: card
@q Spend alert aur hard limit mein kya farak hai, aur runaway agent se kaise bachoge?
@a Alert sirf insaan ko batata hai; raat ko koi na dekhe toh bill chalta rehta hai. Hard limit requests reject karta hai. Layers: agent run pe token/step/dollar budget jo loop ko khud roke, feature ki key pe dollar limit (gateway ya vendor console), org ka spend cap, aur upar se anomaly alert. Vendor docs bhi saaf kehti hain ki spend alerts cap enforce nahi karte.
:::

::: card
@q Prompt registry mein labels kyun, aur missing label pe kya hona chahiye?
@a Labels (`production`, `canary`, `staging`) immutable versions ki taraf point karte hain. App label maangti hai, number nahi, toh deploy aur rollback sirf label move hai (audited: kisne, kab, kyun). Missing ya typo label pe error, `latest` pe silent fallback kabhi nahi, warna untested draft production mein chala jaayega.
:::

::: card
@q Prompt fetch karne wala client registry outage kaise jhelta hai?
@a Client-side cache with TTL: fresh ho toh cache se. Stale ho toh purana turant do aur background mein refresh (stale-while-revalidate); refresh fail ho toh stale hi chalao. Naye pod ka cache khaali aur registry down ho toh build mein bundled fallback prompt, jo purana ho sakta hai, isliye trace pe `source=bundled-fallback` aur alert. Trade-off: label move aur rollback ka asar TTL jitni der mein pahunchta hai.
:::

::: card
@q LLM feature ka "release unit" kya hai aur release ke stages kya hain?
@a Release unit = prompt version + model version + sampling settings + tool schemas + retrieval config (index version, top-k). Inme se kuch bhi badle toh release. Stages: offline eval gate (golden + regression set, slice-wise, tokens per case) → shadow (real traffic ka sample, jawab user ko nahi, side-effect tools band) → canary (stable user buckets, guardrail metrics vs baseline) → full (label move, purana warm, 24–48 h nazar). Fallback chain bhi re-evaluate.
:::

::: card
@q Shadow testing mein kya dhyan rakhna hai?
@a Shadow ka bill lagta hai (har sampled request pe extra call), toh sample cap karo. Side effects bilkul band: likhne wale tools (refund, email, ticket close) shadow mein nahi chalne chahiye; sirf read-only tools ya recorded results. Comparison judge, diffs aur tokens/cost pe karo, kyunki naya model ya tokenizer cost badal sakta hai.
:::

::: card
@q App-level fallback chain ke rules kya hain?
@a Error ko naam do: 400 pe na retry na fallback, 529 pe same target pe turant retry nahi, 429 `retry-after` tak target skip. Fallback = model + uske saath evaluated prompt ki jodi, "koi bhi available model" nahi. Fallback sirf pehle byte se pehle; mid-stream error pe "interrupted, retry?". Breaker per target. Har decision trace pe (`fallback_index`, `degraded`). Retries sirf ek layer pe.
:::

::: card
@q Router aur cascade mein kya farak hai?
@a Router call se pehle decide karta hai ki kaunsa model (rules ya chhota classifier): ek hi call ka bill. Cascade pehle sasta model chalata hai, uske jawab pe check (schema, rules, judge) aur fail ho toh bada model: zyaadatar requests sasti, par escalated requests pe dono calls ka bill aur latency. Cascade ki quality check ki quality jitni hi hai.
:::

::: card
@q Exact-match response cache ki key mein kya-kya hona chahiye?
@a Scope (tenant; personal data ho toh user), resolved model version (alias nahi), prompt name + version/hash, tool definitions ka hash, sampling params aur `max_tokens`, normalised messages (whitespace collapse, lowercase nahi), aur RAG mein retrieval context ya index version. Key final rendered request se banti hai, user ke sawaal se nahi. Temperature > 0 pe cache nahi, aur TTL hamesha.
:::

::: card
@q Semantic cache ka sabse bada risk kya hai, aur threshold kaise chunoge?
@a False hit: milta-julta par alag-matlab sawaal ("do not cancel my order" vs "cancel my order", US vs EU refund) ko purana jawab milta hai, confident aur galat, bina model ke guardrails ke. Koi single threshold paraphrases ko hit aur in farakon ko miss nahi karta. Threshold real queries ke labelled set pe false-hit vs hit-rate curve se chuno, sirf low-risk non-personal routes pe, per tenant scope, TTL, aur cache-hit responses ki quality online napo.
:::

::: card
@q LLM cost spike pe pehle 15 minute kya karoge?
@a Rollup kholo: feature → tenant → user → prompt/model version, aur sabse mehenge traces. Aam wajahein check karo: runaway agent loop, naye prompt ne tokens badhaye, cache-read share gira (prefix toota), retry storm, route ne mehenga model ya naya tokenizer liya, ek user ka abuse script. Turant rokne ke liye hard limit ya key throttle, phir root cause, phir alert gap aur per-run budgets theek karo.
:::

::: card
@q LLM feature ki quality achanak giri. Pehla sawaal kya hai?
@a "Kya badla?": prompt label moves, model version (pinned tha?), index/ingestion jobs, tool APIs, fallback ya degraded traffic ka share, cache hits. Ek "what changed" timeline panel aur audit logs isi ke liye. Phir bure traces ko slice karo (tenant, language, intent), root cause dhoondho, aur woh traces eval set mein daalo taaki CI agli baar pakde.
:::

::: quiz
@q Ek agent run ke trace mein root `invoke_agent` span bhi run ka total usage report karta hai. Billing dashboard ke liye tokens kaise jodne chahiye?
@options
- Sirf model-call (inference) spans ke tokens, operation type pe filter karke, ya alag unsampled usage events se
- Saare spans ke tokens jodo, kyunki har span alag kaam hai
- Sirf root span ka total lo aur use 10 se multiply karo kyunki sampling 10% hai
- Tool spans ke tokens jodo kyunki tools hi cost badhate hain
@answer 1
@explain Agent span aur inference spans same tokens report kar sakte hain, toh sab jodna double counting hai. Sampled traces ko multiply karna outliers pe galat hai; billing unsampled usage events/metrics se. Tool calls khud model tokens nahi khaate (unka result agli model call ke input mein aata hai).
:::

::: quiz
@q Traces 10% head-sampled hain. Team cost dashboard traces se bana rahi hai. Sabse sahi suggestion?
@options
- Sampling 100% kar do, traces se hi cost nikaalo
- Traces se nikaale cost ko 10 se multiply kar do
- Har request ka chhota usage event ya counter metric bina sampling ke emit karo, aur cost wahan se; traces debugging ke liye
- Cost sirf vendor invoice se mahine ke end mein dekho
@answer 3
@explain Billing har request pe chahiye aur sampling se aazaad. 100% traces mehenga aur content risk badhata hai; ×10 mehenge outliers ko ya miss karta hai ya 10 guna ginta hai; mahine ka invoice alerting ke liye bahut late hai, woh reconciliation ke liye hai.
:::

::: quiz
@q Ek naye prompt version ke baad `support-chat` ka input tokens per call 2,000 se 3,167 ho gaya, par daily spend abhi budget ka 74% hai. Kya karna chahiye?
@options
- Kuch nahi, budget alert nahi baja
- Budget badha do
- Model sasta kar do bina eval ke
- Ise leading indicator maano: dekho kya joda gaya, kya woh cached prefix mein ja sakta hai ya chhota ho sakta hai, warna poore din ke traffic pe budget toot jaayega
@answer 4
@explain Tokens-per-call alert budget se pehle bolta hai. Demo mein poore din v9 chale toh spend ~98% pahunchta. Budget badhana ya bina eval model badalna symptom chhupata hai; pehle dekho kya badla aur kya woh prefix cache mein aa sakta hai.
:::

::: quiz
@q App prompt registry se label `prod` maangti hai, jabki label ka naam `production` hai. Registry ko kya karna chahiye?
@options
- `latest` version de do taaki app chalti rahe
- Error (404) do; label ka andaaza kabhi mat lagao
- `production` de do kyunki naam milta-julta hai
- Bundled fallback prompt de do
@answer 2
@explain Silent fallback `latest` pe ek untested draft production mein bhej sakta hai, aur "milta-julta naam" guess karna bhi wahi galti hai. Bundled fallback outage ke liye hai, galat config ke liye nahi. Error se typo turant pakda jaata hai.
:::

::: quiz
@q Clients prompt ko 60 s TTL ke saath cache karte hain (stale-while-revalidate). On-call ne t=0 pe `production` label v8 se v7 pe rollback kiya. Kya expect karein?
@options
- Kuch pods ~60 s (plus ek request) tak v8 serve karte rahenge; traces pe `@v7` dikhe tab rollback poora maano
- Saare pods turant v7 pe aa jaayenge
- Pods ko restart kiye bina v7 kabhi nahi aayega
- Registry rollback ke baad saare cached prompts delete kar degi
@answer 1
@explain Label move registry mein turant hota hai, par clients ka cache TTL tak purana version deta hai, aur stale-while-revalidate mein refresh agli request pe hota hai. Restart zaroori nahi; registry clients ke cache delete nahi kar sakti jab tak koi invalidation push na ho.
:::

::: quiz
@q Shadow testing mein naye agent release ko real traffic ka sample diya ja raha hai. Kaunsi cheez galat hai?
@options
- Shadow ke jawab user ko nahi dikhte
- Shadow ka extra bill sample size se cap kiya gaya hai
- Shadow outputs ka judge aur token/cost comparison ho raha hai
- Shadow agent ke `create_refund` aur `send_email` tools asli systems pe chal rahe hain
@answer 4
@explain Shadow ka matlab user pe zero asar. Likhne wale tools asli systems pe chale toh duplicate refunds aur emails. Shadow mein sirf read-only tools ya recorded results. Baaki teeno sahi practices hain.
:::

::: quiz
@q Primary model ka stream 120 tokens bhejne ke baad toot gaya. App ke paas ek evaluated fallback model hai. Sahi behaviour?
@options
- Fallback model se naya jawab chupchaap stream mein jod do
- Primary pe wahi stream resume karo
- User ko "answer interrupted, retry?" dikhao; silent switch nahi, aur breaker failure gino
- Error ignore karo, jo 120 tokens aaye wahi final jawab hai
@answer 3
@explain Fallback sirf pehle byte se pehle. Beech mein switch karne se user ko do alag aadhe jawab milte hain. Adhoora jawab final maanna galat hai (stop reason nahi aaya). Normal model call ko "resume" karne ka generic tareeka nahi hota; retry user ke haath mein do.
:::

::: quiz
@q Response cache ki key `sha256(tenant + question)` hai. Kaunsi situation abhi bhi galat jawab degi?
@options
- Do users ne same tenant mein same public FAQ poochha
- Ek hi user ne same sawaal do baar poochha
- Sawaal mein extra spaces the
- Prompt v8 se v9 release hua (policy text badla), aur ek user ne wahi sawaal poochha
@answer 4
@explain Key mein prompt version nahi hai, toh v9 ke baad bhi v8 ka cached jawab milega. Same tenant ka public FAQ share karna theek hai, aur same user ka repeat bhi. Extra spaces se galat jawab nahi aata, bas ek bekaar miss hota hai (normalisation nahi hai).
:::

::: quiz
@q Semantic cache demo mein "Refund for orders shipped to the US" ka EU wale cached sawaal se cosine 0.938 tha, aur ek asli paraphrase ka 0.907. Isse kya seekh milti hai?
@options
- Threshold 0.92 rakh do, problem hal
- Ek single similarity threshold sahi paraphrases ko hit aur matlab-badalne wale farak ko miss nahi kar sakta; threshold labelled data se chuno aur semantic cache sirf low-risk routes pe
- Embedding dimension badha do, false hits khatam
- Semantic cache exact cache se hamesha safe hai
@answer 2
@explain 0.92 pe US/EU false hit (0.938) phir bhi hoga aur paraphrase (0.907) miss. Behtar embedder madad karta hai par negation, numbers, codes jaise farak phir bhi chhote dikhte hain. Exact cache kam hits deta hai par semantic se zyada safe hai.
:::

::: quiz
@q Raat ko ek agent run loop mein phas gaya aur $6,000 kharch ho gaye, jabki feature pe $500/day ka spend alert tha. Sabse important fix?
@options
- Hard limits har layer pe: agent run pe token/step/dollar budget, feature key pe dollar limit, aur org spend cap; alert unke upar
- Alert ko $400 pe kar do
- Agent ko chhote model pe chalao
- Alert ki email do logon ko bhejo
@answer 1
@explain Alert cap nahi hai: koi na dekhe toh kharch chalta rehta hai. Alert threshold ya recipients badalna wahi kamzori rakhta hai, aur chhota model loop nahi rokta, bas dheere jalata hai. Per-run budget loop ko khud rokta hai, aur key/org limits doosri deewar hain.
:::
