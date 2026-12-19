# Latency and streaming UX

LLM feature ka pehla user complaint quality ke baare mein kam, **"slow hai"** ke baare mein zyada aata hai. Aur interview mein bhi yahi follow-up: "pehla token 3 second mein aata hai, kya karoge?", "Stop button dabane pe bill rukta hai?", "React mein streaming text kaise render karoge bina jank ke?". Tokens, prefill aur decode [aie-01](#/topic/aie-01) mein dekhe, latency ka formula (TTFT + output / speed) [aie-03](#/topic/aie-03) mein, SSE parsing, teen timeouts aur basic cancellation [aie-05](#/topic/aie-05) mein. Ye chapter unke upar **product side** hai: latency ki anatomy aur use napna (TTFT, TPOT, p95, stutter), perceived vs total latency (Nielsen ki 0.1 / 1 / 10 second limits), latency ghataane ke techniques aur ek RAG request ka **latency budget**, React mein streaming (fetch + `ReadableStream` reader, ek `useChatStream` hook, renders ko batch karna, adhoora markdown, auto-scroll, Stop aur Retry), **cancellation end to end** (browser se vendor tak, aur bill ka kya), streaming structured output (partial JSON), aur Java server ka streaming relay. Resumable streams (`Last-Event-ID`) [gsd-d01](#/topic/gsd-d01) mein hain aur voice ka latency budget [gsd-d11](#/topic/gsd-d11) mein: yahan sirf link. Saare demos fake streams aur virtual clock pe chalte hain: na network, na API key, na sleep.

## Latency ki anatomy: time kahan jaata hai

### Ek request, kai hisse

User ne "Send" dabaya aur jawab ka aakhri word aaya, is beech time kai jagah jaata hai. Sab model ke andar nahi:

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Your backend
    participant R as Retrieval
    participant M as Model API
    B->>S: POST /api/chat
    S->>R: embed + search + rerank
    R-->>S: top chunks
    S->>M: prompt (stream on)
    Note over M: queue + prefill
    M-->>S: first token
    S-->>B: first token (TTFT seen by user)
    Note over M: decode, one token at a time
    M-->>S: last token + usage
    S-->>B: done
```

| Hissa | Kya hota hai | Kisse badhta hai |
|---|---|---|
| Network + TLS | Browser → backend → vendor, aur wapas | Door ka region, naya TLS connection har call pe |
| Auth, session, history | Tumhara apna backend kaam | DB round trips, N+1 queries |
| Queueing | Rate limiter, gateway queue, vendor ki apni queue | Burst, 429 ke baad retry, overloaded vendor |
| Retrieval | Embed query, vector + keyword search, rerank ([aie-10](#/topic/aie-10)) | Har step ek network call; query rewrite ek extra LLM call |
| Prefill | Model poora input padhta hai, KV cache banata hai | **Input length** (lamba system prompt, 20 chunks) |
| Thinking | Reasoning model jawab se pehle hidden tokens banata hai | Reasoning effort; ye tokens decode speed pe hi bante hain |
| Decode | Har output token ek forward pass | **Output length** × time per token |
| Tool calls | Model tool maange → tum chalao → model dobara | Har tool round trip = ek aur TTFT + tool ka apna time ([aie-11](#/topic/aie-11)) |
| Post-processing | Validation, moderation, save | Poore jawab ka intezaar karne wale checks |

Teen naam jo har dashboard pe chahiye:

- **TTFT** (time to first token): request bheji tab se **pehla dikhne wala text** aane tak. User ka "kuch hua" moment. Isme network, queue, retrieval, prefill aur thinking sab aata hai.
- **TPOT** (time per output token), ya inter-token latency: pehle token ke baad har agla token kitni der mein. `TPOT = (last token time − first token time) / (tokens − 1)`. Tokens per second = 1000 / TPOT (ms mein).
- **E2E** (end to end): request se `done` tak. `E2E ≈ TTFT + (output tokens − 1) × TPOT`.

Ek chauthi cheez jo log bhool jaate hain: **sabse bada gap** do tokens ke beech. Average TPOT 30 ms ho sakta hai aur phir bhi stream beech mein 2.5 second ke liye atak gayi ho. User ko ye "hang" lagta hai, average nahi.

### First byte vs first visible token

HTTP headers aur `message_start` event jaldi aa jaate hain, text nahi. Agar tumhara metric "first byte" napta hai toh reasoning model ka 8 second ka thinking phase dashboard pe 30 ms dikhega. **TTFT hamesha pehle visible text delta pe napo**, aur thinking ka status dikhao (neeche).

### Percentiles, mean nahi

Latency ka distribution lamba tail wala hota hai: zyaadatar requests theek, kuch bahut slow (queue mein phansi, lamba thinking, stall). Mean in outliers se khinch jaata hai aur kisi ek user ka experience nahi batata. **p50** (aadhe users isse tez), **p95/p99** (tail) aur max dekho, aur SLO p95 pe likho ([hld-22](#/topic/hld-22)).

### Demo: event timestamps se TTFT, TPOT, p95 aur stutter

Neeche 20 fake streams hain. `fakeStream` server ka behaviour hai (queue, prefill, hidden thinking, decode speed, ek stall); `measure` sirf event timestamps dekhta hai, bilkul jaise tumhara client ya gateway dekhega. 17 requests normal hain, teen outliers: #7 burst ke peeche queue mein (2.4 s), #14 reasoning model (400 hidden thinking tokens), #19 beech mein 2.5 s ke liye atki.

```java run
import java.util.*;

public class Main {
    // What the CLIENT sees on its own clock: when each event of the stream arrived (ms after send).
    record Ev(long atMs, String kind) {}                    // kind: start, delta, done (one delta = one token here)

    // Server-side behaviour of one fake request; the client never sees these numbers directly.
    record Profile(int queueMs, int prefillMs, int thinkingTokens, int outputTokens, int tpotMs, int stallAfter, int stallMs) {}

    static final int NETWORK_MS = 30;                         // one-way network + TLS reuse, fixed for the demo

    // Turns a profile into the event timeline a client would record. Deterministic, no real clock.
    static List<Ev> fakeStream(Profile p) {
        List<Ev> evs = new ArrayList<>();
        long t = NETWORK_MS + p.queueMs();
        evs.add(new Ev(t, "start"));                          // headers + message_start: the "first byte"
        t += p.prefillMs() + (long) p.thinkingTokens() * p.tpotMs();   // hidden thinking is generated too
        for (int i = 1; i <= p.outputTokens(); i++) {
            if (i > 1) t += p.tpotMs();
            if (i == p.stallAfter() + 1) t += p.stallMs();     // the stream stalls once
            evs.add(new Ev(t, "delta"));
        }
        evs.add(new Ev(t + 5, "done"));
        return evs;
    }

    record Metrics(long firstByte, long ttft, double tpot, long maxGap, long e2e, int tokens) {}

    // Everything below uses ONLY the event timestamps, exactly what a client or gateway can measure.
    static Metrics measure(List<Ev> evs) {
        long firstByte = evs.get(0).atMs(), first = -1, last = -1, prev = -1, maxGap = 0, e2e = 0;
        int tokens = 0;
        for (Ev e : evs) {
            switch (e.kind()) {
                case "delta" -> {
                    if (first < 0) first = e.atMs();
                    if (prev >= 0) maxGap = Math.max(maxGap, e.atMs() - prev);
                    prev = last = e.atMs();
                    tokens++;
                }
                case "done" -> e2e = e.atMs();
                default -> { }
            }
        }
        double tpot = tokens > 1 ? (double) (last - first) / (tokens - 1) : 0;   // decode speed after the first token
        return new Metrics(firstByte, first, tpot, maxGap, e2e, tokens);
    }

    static long percentile(List<Long> values, int p) {        // nearest-rank percentile
        List<Long> s = new ArrayList<>(values);
        Collections.sort(s);
        int rank = (int) Math.ceil(p / 100.0 * s.size());
        return s.get(rank - 1);
    }

    public static void main(String[] args) {
        List<Profile> load = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            Profile p = new Profile(0, 250 + (i * 37) % 200, 0, 120 + (i * 53) % 180, 18 + i % 5, -1, 0);
            if (i == 6) p = new Profile(2_400, 300, 0, 150, 20, -1, 0);          // queued behind a burst
            if (i == 13) p = new Profile(0, 280, 400, 160, 20, -1, 0);           // reasoning: 400 hidden tokens
            if (i == 18) p = new Profile(0, 260, 0, 200, 19, 40, 2_500);          // stalls after token 40
            load.add(p);
        }

        List<Long> ttfts = new ArrayList<>(), e2es = new ArrayList<>(), gaps = new ArrayList<>();
        System.out.println(" req | first byte |  TTFT | TPOT ms | tok/s | max gap |   E2E | tokens");
        for (int i = 0; i < load.size(); i++) {
            Metrics m = measure(fakeStream(load.get(i)));
            ttfts.add(m.ttft()); e2es.add(m.e2e()); gaps.add(m.maxGap());
            if (i == 0 || i == 1 || i == 6 || i == 13 || i == 18)
                System.out.printf(Locale.ROOT, "%4d | %10d | %5d | %7.1f | %5.1f | %7d | %5d | %d%n",
                        i + 1, m.firstByte(), m.ttft(), m.tpot(), 1000 / m.tpot(), m.maxGap(), m.e2e(), m.tokens());
        }
        double meanTtft = ttfts.stream().mapToLong(Long::longValue).average().orElse(0);
        System.out.println();
        System.out.printf(Locale.ROOT, "TTFT  mean %6.0f | p50 %5d | p95 %5d | max %5d%n", meanTtft,
                percentile(ttfts, 50), percentile(ttfts, 95), Collections.max(ttfts));
        System.out.printf(Locale.ROOT, "E2E   p50 %5d | p95 %5d%n", percentile(e2es, 50), percentile(e2es, 95));
        long stutters = gaps.stream().filter(g -> g > 1_000).count();
        System.out.println("streams with a gap over 1 s between tokens: " + stutters + " of " + gaps.size());
    }
}
```

```output
 req | first byte |  TTFT | TPOT ms | tok/s | max gap |   E2E | tokens
   1 |         30 |   280 |    18.0 |  55.6 |      18 |  2427 | 120
   2 |         30 |   317 |    19.0 |  52.6 |      19 |  3590 | 173
   7 |       2430 |  2730 |    20.0 |  50.0 |      20 |  5715 | 150
  14 |         30 |  8310 |    20.0 |  50.0 |      20 | 11495 | 160
  19 |         30 |   290 |    31.6 |  31.7 |    2519 |  6576 | 200

TTFT  mean    888 | p50   383 | p95  2730 | max  8310
E2E   p50  4224 | p95  6576
streams with a gap over 1 s between tokens: 1 of 20
```

Output padho:

- **#14**: first byte 30 ms pe aaya, par TTFT 8,310 ms. 400 thinking tokens × 20 ms = 8 s jo user ko kuch nahi dikhata. "First byte" wala dashboard ise healthy batata.
- **#19**: TPOT 31.6 ms (average theek-thaak), par max gap 2,519 ms. Average ne stall chhupa diya; "max gap > 1 s" wala counter use pakadta hai.
- **TTFT mean 888 ms**, par p50 sirf 383 ms: do outliers ne mean ko do guna se zyada khinch liya. Mean na typical user batata hai na worst.
- **p95 2,730 ms** (#7, queue wala) jabki max 8,310 (#14). 20 samples mein nearest-rank p95 = 19th value, yaani second-worst: chhote sample pe p95 bhi tail ko poora nahi dikhata. Production mein hazaron requests pe p95/p99 napo, aur reasoning requests ka TTFT alag series mein rakho, warna ek mix doosre ko chhupa deta hai.
- Teeno outliers ke ilaaj alag hain: queue ke liye capacity/admission control ([gsd-d05](#/topic/gsd-d05)), thinking ke liye effort kam ya status UI, stall ke liye idle timeout + retry ([aie-05](#/topic/aie-05)). Isliye ek "latency" number kaafi nahi: TTFT, TPOT, max gap aur E2E alag dekho.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S52, U12, S39): OpenTelemetry GenAI conventions (status: Development, naam abhi badal rahe hain) client metrics `gen_ai.client.inference.time_to_first_chunk` aur `gen_ai.client.inference.time_per_output_chunk` dete hain (pehle `gen_ai.client.operation.*` the), aur server side `gen_ai.server.time_to_first_token` / `gen_ai.server.time_per_output_token`. Spans pe `gen_ai.response.time_to_first_chunk`. Tracing ka poora setup [aie-19](#/topic/aie-19) mein. Third-party leaderboards (Artificial Analysis) ab "time to first answer token" dikhate hain; unke numbers ke hisaab se maximum reasoning effort pe pehla answer token **minutes** le sakta hai (aggregator data, commonly reported): reasoning model ka TTFT uske thinking ko include karta hai.
:::

## Perceived vs total latency

### Nielsen ki teen limits

Usability research ka ek purana, stable rule (Jakob Nielsen, 1993):

| Limit | Matlab | LLM UI mein kya chahiye |
|---|---|---|
| **0.1 s** | Isse kam: user ko lagta hai system ne turant react kiya | Send dabate hi user ka message list mein dikhe, button disable ho, "typing" indicator aaye. Ye sab **bina server ke** |
| **1 s** | Isse kam: soch ka flow nahi tootta, bas delay mehsoos hota hai | Pehla token, ya ek honest status ("Searching your orders...") ~1 s ke andar |
| **10 s** | Isse zyada: attention chali jaati hai | Lambe kaam pe progress (step-by-step status), Stop button, ya background job + notification |

::: note
**Current as of Dec 2026** (docs/ai-facts.md U32): Nielsen ka source "Response Times: The 3 Important Limits" (*Usability Engineering*, 1993, ch. 5): 0.1 s "instantaneously", 1.0 s "flow of thought to stay uninterrupted", 10 s "keeping the user's attention". Sheet ka use-note: 8 s ka poora jawab bhi responsive lagta hai agar pehle tokens (ya thinking indicator) ~1 s mein dikh jaayein.
:::

### Streaming perceived latency badalta hai, total nahi

Streaming se model tez nahi hota: E2E utna hi rehta hai (thoda zyada bhi, kyunki har chunk flush hota hai). Par user 8 second khaali screen ki jagah 0.4 second pe padhna shuru kar deta hai, aur decode aam taur pe insaan ke padhne se tez chalta hai, toh woh "intezaar" mehsoos hi nahi karta. Isliye chat UI mein **TTFT sabse important number** hai, aur TPOT tab tak theek hai jab tak text padhne ki speed se peeche na ho.

Streaming kab kaam ki nahi:

| Case | Kyun | Kya karo |
|---|---|---|
| Output code padhta hai (classification, extraction JSON, tool arguments) | Adhoore JSON se kuch nahi kar sakte (partial JSON wala section dekho) | Non-streaming, ya stream sirf UX progress ke liye |
| Output ko pehle check karna zaroori hai (high-risk domain) | Stream hua text user padh chuka hota hai | Sentence holdback ya stream off ([aie-18](#/topic/aie-18)) |
| Background / batch kaam | Koi dekh nahi raha | Batch API, notification ([aie-05](#/topic/aie-05)) |
| Agent jiska final jawab 10 tool calls baad aayega | Tokens nahi, steps lambe hain | Step-level progress events stream karo, tokens nahi |

## Latency ghataane ke tareeke

Pehle ye pucho: **kaunsa number** ghataana hai? TTFT, total (E2E), ya sirf perceived? Har technique alag number pe chalti hai.

| Technique | Kya ghatata hai | Keemat / risk |
|---|---|---|
| **Stream everything** | Perceived (TTFT dikhta hai) | Moderation mushkil, partial state handle karna |
| **Progress events** (tool calls, thinking, retrieval) | Perceived | Status honest ho: "Searching orders..." tab bolo jab sach mein search chal rahi ho |
| **Skeleton / placeholder** | Perceived (0.1 s wali feel) | Layout shift na ho |
| **Optimistic UI**: user ka message turant list mein ([react-08](#/topic/react-08) `useOptimistic`) | Perceived | Fail pe rollback + error dikhana |
| **Kaam jaldi shuru karo**: retrieval, history load, permission check parallel mein | TTFT | Code complexity; galat path pe wasted kaam |
| **Kam LLM calls** before the main one (query rewrite skip, rules se routing) | TTFT | Quality: eval se check karo ([aie-15](#/topic/aie-15)) |
| **Chhota input**: kam par better chunks, chhota system prompt | TTFT (prefill) | Context kam = quality risk |
| **Prompt caching** ([aie-07](#/topic/aie-07)) | TTFT (cached prefix ka prefill bachta hai) | Stable prefix design karna |
| **Chhota output**: concise instruction, `max_tokens`, format | Total (decode haavi hai) | Kam detail |
| **Kam reasoning effort** interactive path pe | TTFT (thinking) | Mushkil sawaalon pe quality |
| **Chhota / tez model** (pehle jawab ke liye, ya router se easy queries) | TTFT + TPOT | Quality; routing ka logic ([aie-19](#/topic/aie-19)) |
| **Parallel tool calls** ([aie-11](#/topic/aie-11)) | Agent ka total | Dependent calls parallel nahi ho sakte |
| **Paas ka region, warm connections** (keep-alive, HTTP/2, connection pool) | Har call ka network overhead | Data residency rules |
| **Answer cache** (exact / semantic, [aie-19](#/topic/aie-19)) | Sab kuch, hit pe | Stale ya galat hit |
| **Fast / priority tiers** | Tier pe depend (neeche note) | Premium price, alag rate limits |

::: note
**Current as of Dec 2026** (docs/ai-facts.md S34, S35, S36): "Fast" tiers ka matlab har vendor pe alag hai, toh naapne se pehle docs padho. **Anthropic** fast mode (`speed: "fast"`): "up to 2.5x" output tokens per second, premium price, same model ("no change to intelligence"), aur ye **TTFT nahi**, output speed badhata hai; kuch hi models pe, apni rate limits ke saath. Anthropic Priority Tier ab naye customers ko nahi bikta. **OpenAI** ne "Priority processing" ka naam 30 Jul 2026 ko **Fast mode** kiya (`service_tier: "fast"`, per-token premium, Standard rate limit share), ek alag Ultrafast tier hai (kuch models, WebSockets recommended), aur Enterprise ke liye Reserved Tier. Lesson: agar dikkat TTFT hai (lamba prompt, queue, thinking) toh "fast" tier shayad kuch na kare; pehle napo ki time kahan ja raha hai.
:::

::: tip
Sabse sasta aur sabse bada lever aksar **output length** hai. 600 token ka jawab 20 ms per token pe 12 s; 200 token ka 4 s. "Answer in at most 5 bullet points" jaisa instruction aur sahi `max_tokens` ek naye model se zyada fayda de sakte hain. Doosra lever: user ke sawaal ka jawab pehle, background aur caveats baad mein, taaki pehle 2 second mein kaam ki baat aa jaaye.
:::

## Latency budget: ek RAG request

Design round mein "latency kaise ghataoge?" ka achha jawab ek **budget table** se shuru hota hai: har step ka time, kaunse steps ek doosre pe depend karte hain, aur **critical path** (sabse lamba dependent chain) kya hai. Parallelism sirf critical path ke bahar wale steps ko chhupata hai; critical path ghataane ke liye steps hatane ya chhote karne padte hain.

Neeche ek support bot ka RAG request: illustrative numbers (kisi vendor ka measurement nahi), 300 token ka jawab 20 ms per token pe. Teen plans: (A) naive code jo har step ke baad `await` karta hai, (B) wahi steps par independent steps parallel, (C) query rewrite hatao (self-contained sawaalon pe), cached prompt prefix se prefill chhota, aur 150 token ka concise jawab.

```java run
import java.util.*;

public class Main {
    record Step(String name, int ms, List<String> after) {}

    // Earliest start/finish of every step when steps run as soon as their inputs are ready (a DAG).
    // sequential = true runs them one by one in list order, like naive code with one await after another.
    static Map<String, long[]> schedule(List<Step> steps, boolean sequential) {
        Map<String, long[]> at = new LinkedHashMap<>();        // name -> {start, end}
        long clock = 0;
        for (Step s : steps) {
            long start = sequential ? clock : 0;
            for (String dep : s.after()) start = Math.max(start, at.get(dep)[1]);
            long end = start + s.ms();
            at.put(s.name(), new long[] {start, end});
            clock = end;
        }
        return at;
    }

    static void report(String title, List<Step> steps, boolean sequential, boolean showSteps) {
        Map<String, long[]> at = schedule(steps, sequential);
        System.out.println(title);
        if (showSteps)
            at.forEach((name, se) -> System.out.printf(Locale.ROOT, "  %-18s %5d -> %5d ms%n", name, se[0], se[1]));
        System.out.printf(Locale.ROOT, "  first status event : %5d ms%n", at.get("auth + session")[1]);
        System.out.printf(Locale.ROOT, "  first answer token : %5d ms%n", at.get("model TTFT")[1]);
        System.out.printf(Locale.ROOT, "  last answer token  : %5d ms%n", at.get("decode")[1]);
    }

    public static void main(String[] args) {
        int tpotMs = 20;                                        // illustrative decode speed: 50 tokens/s
        List<Step> naive = List.of(
                new Step("auth + session", 20, List.of()),
                new Step("load history", 30, List.of("auth + session")),
                new Step("query rewrite", 400, List.of("load history")),   // a small-model call
                new Step("embed query", 50, List.of("query rewrite")),
                new Step("vector search", 60, List.of("embed query")),
                new Step("BM25 search", 40, List.of("query rewrite")),
                new Step("rerank", 150, List.of("vector search", "BM25 search")),
                new Step("build prompt", 5, List.of("rerank", "load history")),
                new Step("model TTFT", 700, List.of("build prompt")),     // queue + prefill of ~6k tokens
                new Step("decode", (300 - 1) * tpotMs, List.of("model TTFT")));   // 300 output tokens

        report("A. one await after another", naive, true, false);
        report("B. same steps, independent ones in parallel", naive, false, true);

        // C: skip the rewrite for self-contained questions, cached prompt prefix, concise answer (150 tokens)
        List<Step> tuned = List.of(
                new Step("auth + session", 20, List.of()),
                new Step("load history", 30, List.of("auth + session")),
                new Step("embed query", 50, List.of("auth + session")),
                new Step("vector search", 60, List.of("embed query")),
                new Step("BM25 search", 40, List.of("auth + session")),
                new Step("rerank", 150, List.of("vector search", "BM25 search")),
                new Step("build prompt", 5, List.of("rerank", "load history")),
                new Step("model TTFT", 400, List.of("build prompt")),
                new Step("decode", (150 - 1) * tpotMs, List.of("model TTFT")));
        report("C. no rewrite, cached prefix, 150-token answer", tuned, false, false);
    }
}
```

```output
A. one await after another
  first status event :    20 ms
  first answer token :  1455 ms
  last answer token  :  7435 ms
B. same steps, independent ones in parallel
  auth + session         0 ->    20 ms
  load history          20 ->    50 ms
  query rewrite         50 ->   450 ms
  embed query          450 ->   500 ms
  vector search        500 ->   560 ms
  BM25 search          450 ->   490 ms
  rerank               560 ->   710 ms
  build prompt         710 ->   715 ms
  model TTFT           715 ->  1415 ms
  decode              1415 ->  7395 ms
  first status event :    20 ms
  first answer token :  1415 ms
  last answer token  :  7395 ms
C. no rewrite, cached prefix, 150-token answer
  first status event :    20 ms
  first answer token :   685 ms
  last answer token  :  3665 ms
```

Kya seekha:

- **B ne sirf 40 ms bachaaye** (1,455 → 1,415). BM25 search vector search ke saath parallel chali, par critical path `auth → history → rewrite → embed → vector → rerank → prompt → TTFT → decode` waisa hi raha. "Sab parallel kar do" interview mein achha sunta hai, par critical path pe kuch nahi karta.
- **C mein TTFT 685 ms aur E2E 3,665 ms**: rewrite (400 ms ki ek poori LLM call) critical path se hata, prefix cache se TTFT 700 → 400, aur output aadha. Teeno changes critical path pe the.
- **First status event 20 ms pe** teeno plans mein: auth ke turant baad "Searching your orders..." bhej do, toh 0.1 s / 1 s wali limits retrieval ke dauraan bhi poori hoti hain.
- Decode abhi bhi sabse bada hissa hai (C mein 2,980 ms of 3,665). Total ghataana hai toh output chhota karo ya tez model/tier; perceived ke liye streaming kaafi hai.

Budget table aise likho (C ke numbers):

| Step | Budget (p95 target) | Critical path? | Agar budget toote |
|---|---|---|---|
| Auth + session | 20 ms | Haan | Cache session, DB index |
| History load | 30 ms | Nahi (rerank ke saath parallel khatam) | Last N turns hi lo |
| Embed + vector search | 110 ms | Haan | Embedding cache, chhota index ([aie-08](#/topic/aie-08)) |
| BM25 | 40 ms | Nahi | - |
| Rerank | 150 ms | Haan | Kam candidates, chhota reranker, timeout pe skip |
| Model TTFT | 400 ms | Haan | Chhota prompt, prefix cache, kam effort |
| Decode | ~3 s (150 tokens) | Haan | Concise output, tez tier |
| **Pehla status** | **< 100 ms** | | |
| **TTFT (user)** | **< 1 s** | | |

Har step pe ek **timeout aur fallback** bhi likho: reranker 300 ms mein na aaye toh bina rerank ke aage badho (thodi quality kam, jawab time pe), query rewrite ka model slow ho toh original query use karo. Ye "degrade, don't wait" soch [gsd-01](#/topic/gsd-01) ki degradation ladder jaisi hai.

::: interview
"Tumhare RAG chatbot ka p95 TTFT 4 second hai. Kaise ghataoge?" Strong answer: "Pehle napunga ki time kahan ja raha hai: har step ka span (auth, history, rewrite, embed, search, rerank, model queue + prefill) aur TTFT pehle visible token pe, p50 aur p95 dono, reasoning aur normal requests alag. Phir critical path dekhunga. Independent steps (BM25, vector search, history) parallel, par asli fayda critical path ke steps hatane se: query rewrite sirf follow-up sawaalon pe, chunks kam par better, stable prefix pe prompt caching, interactive path pe kam reasoning effort. Har step pe timeout + fallback, jaise reranker slow ho toh skip. Aur perceived latency ke liye 100 ms ke andar status event, phir streaming. Har change ke baad quality eval, kyunki kam context aur chhota model quality gira sakte hain."
:::

## Streaming into React

### Architecture recap

[aie-05](#/topic/aie-05) ka rule yaad karo: **API key kabhi browser mein nahi**. Browser tumhare backend ko POST karta hai, backend vendor ko stream karta hai, aur apna **simple event format** browser ko relay karta hai (vendor ke events seedha nahi, taaki vendor badle toh frontend na badle). Is chapter ka format SSE hai, chaar events ke saath:

```text
event: status
data: {"text":"Searching your orders..."}

event: delta
data: {"text":"Refund of Rs 499 "}

event: done
data: {"finish":"complete","outputTokens":12}

event: error
data: {"message":"model overloaded","retryable":true}
```

`EventSource` sirf GET karta hai aur custom headers nahi bhej sakta, isliye browser `fetch` (POST, auth header, `AbortSignal`) karke `response.body` (ek `ReadableStream<Uint8Array>`) khud padhta hai.

### Reader: bytes → text → lines → events

Teen layers, teeno incremental: bytes ko text mein decode karo, text ko poori lines mein todo (network chunks lines se align nahi hote, [aie-05](#/topic/aie-05) ka Java parser yahi karta hai), aur blank line pe event dispatch karo. Ek extra trap jo Java parser mein nahi dikha: **UTF-8 ka ek character kai bytes ka hota hai** (`₹` teen bytes), aur network use do chunks mein kaat sakta hai. Har chunk ko alag decode karoge toh kata hua character `�` (replacement character) ban jaata hai. `TextDecoder.decode(chunk, { stream: true })` adhoore bytes ko agle chunk tak rok ke rakhta hai.

Demo mein ek fake body hai jo har 5 bytes pe kat-ti hai, toh lines bhi kat-ti hain aur `₹` bhi.

```ts run
// Our backend's own event format (not the vendor's): SSE with event names delta, status, done, error.
type ChatEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; finish: string; outputTokens: number }
  | { type: 'error'; message: string; retryable: boolean };

// Reads a fetch() body and yields complete events. Bytes -> text -> lines -> events, each step incremental.
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let name = 'message';
  let data: string[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      // stream: true keeps a half-received multi-byte character until its other bytes arrive
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (line === '') {                                    // blank line: dispatch
          if (data.length > 0) yield { type: name, ...JSON.parse(data.join('\n')) } as ChatEvent;
          name = 'message';
          data = [];
        } else if (line.startsWith(':')) {
          // comment / heartbeat
        } else if (line.startsWith('event:')) {
          name = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (done) return;
    }
  } finally {
    // Left early (consumer stopped after `done`, an error event, bad JSON): cancel the body so the
    // connection closes and the server stops sending. A no-op if the stream already ended.
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// A fake response body: we decide exactly where the network splits the bytes.
function bodyFrom(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

const wire =
  'event: status\ndata: {"text":"Searching your orders..."}\n\n' +
  ': heartbeat\n\n' +
  'event: delta\ndata: {"text":"Refund of ₹499 for ES-1042 "}\n\n' +
  'event: delta\ndata: {"text":"is approved."}\n\n' +
  'event: done\ndata: {"finish":"complete","outputTokens":12}\n\n';
const bytes = new TextEncoder().encode(wire);

// Split every 5 bytes: lines AND the 3-byte rupee sign get cut across chunks.
const chunks: Uint8Array[] = [];
for (let i = 0; i < bytes.length; i += 5) chunks.push(bytes.slice(i, i + 5));
const rupeeAt = bytes.indexOf(0xe2);
console.log(`bytes: ${bytes.length}, chunks: ${chunks.length}, rupee sign bytes at ${rupeeAt}..${rupeeAt + 2} (chunk ${Math.floor(rupeeAt / 5)} and ${Math.floor((rupeeAt + 2) / 5)})`);

let answer = '';
for await (const ev of readEvents(bodyFrom(chunks))) {
  if (ev.type === 'delta') answer += ev.text;
  console.log(ev.type.padEnd(6), JSON.stringify(ev));
}
console.log('answer:', answer);

// The classic bug: decoding each chunk on its own
const naive = chunks.map(c => new TextDecoder().decode(c)).join('');
const line = naive.split('\n').find(l => l.includes('Refund')) ?? '';
const shown = line.slice(line.indexOf('Refund'), line.indexOf(' for')).replace(/\ufffd/g, '\\ufffd');
console.log('naive decode:', shown, '| broken:', naive.includes('\ufffd'));
```

```output
bytes: 234, chunks: 47, rupee sign bytes at 108..110 (chunk 21 and 22)
status {"type":"status","text":"Searching your orders..."}
delta  {"type":"delta","text":"Refund of ₹499 for ES-1042 "}
delta  {"type":"delta","text":"is approved."}
done   {"type":"done","finish":"complete","outputTokens":12}
answer: Refund of ₹499 for ES-1042 is approved.
naive decode: Refund of \ufffd\ufffd499 | broken: true
```

- 47 chunks mein bhi chaar events saaf nikle; heartbeat comment (`: heartbeat`) ignore hua.
- `₹` ke teen bytes chunk 21 aur 22 mein bat gaye the. Stream mode decoder ne sahi jod diya; naive decode ne do `�` bana diye. Hindi ya kisi bhi non-ASCII text ke saath ye bug production mein "kabhi-kabhi garbage characters" ki tarah dikhta hai, kyunki chunk boundary har baar alag jagah girti hai.
- Browser mein `response.body.pipeThrough(new TextDecoderStream())` bhi yahi karta hai (MDN: Baseline widely available). Generator ka `finally` pehle `reader.cancel()` karta hai, phir lock chhodta hai, chahe loop beech mein `break` ho, error event aaye ya `JSON.parse` fail ho. Sirf `releaseLock()` kaafi nahi: body padhna band ho jaata hai par connection khula rehta hai, aur server (aur vendor) generate karte rehte hain, jiska bill tumhe aata hai. Stream pehle hi khatam ho chuki ho toh `cancel()` kuch nahi karta.

### `useChatStream`: state machine, Stop, Retry

UI ko ek chhoti state machine chahiye. Booleans (`isLoading`, `isError`, `isStopped`) mat banao, ek `status` rakho ([react-03](#/topic/react-03) ka discriminated-union funda):

| Status | Matlab | UI |
|---|---|---|
| `idle` | Kuch nahi bheja | Send enabled |
| `submitted` | Request gayi, abhi koi text nahi | Typing indicator ya status line, Stop |
| `streaming` | Deltas aa rahe hain | Text badhta hua, Stop |
| `done` | `done` event mila | Copy, feedback buttons |
| `stopped` | User ne Stop dabaya | Partial text "stopped" label ke saath, Regenerate |
| `error` | Error event, HTTP error, ya stream `done` ke bina band | Partial text + "Response interrupted", Retry |

Hook ke design points: (1) har request ka apna `AbortController`, ref mein; (2) purani request ke late updates ignore (`controllerRef.current === controller`), wahi race fix jo `useFetch` mein tha; (3) **abort error nahi hai**: Stop pe status `stopped`, aur use kabhi auto-retry mat karo; (4) stream `done` ke bina khatam hui toh success nahi, error; (5) `done` aate hi turn khatam (status `done`, controller ref saaf, loop `break`), taaki baad ka Stop/unmount poore jawab ko `stopped` na bana de; (6) jab bhi loop jaldi chhoote (`done`, `error` event, kharab JSON), reader ka `finally` body ko `cancel()` karta hai, taaki connection band ho aur server generate karna roke.

Demo mein fake backend test ke control mein hai: test khud decide karta hai kaunsa byte kab aaye. `settle()` ek macrotask turn hai (`setTimeout(0)` ko `act` mein lapeta), sleep nahi: isse pehle ke saare pending promises (fetch, `reader.read()`) poore ho jaate hain, toh output timing pe depend nahi karta.

```tsx run dom
import { useCallback, useEffect, useRef, useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';

type ChatEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; finish: string }
  | { type: 'error'; message: string };

// The same incremental reader as above, shortened: bytes -> text -> lines -> events.
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', name = 'message', data: string[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (line === '') {
          if (data.length) {
            let fields: object;
            try { fields = JSON.parse(data.join('\n')); } catch { throw new Error('bad event data'); }
            yield { type: name, ...fields } as ChatEvent;
          }
          name = 'message';
          data = [];
        } else if (line.startsWith('event:')) name = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});   // left early (done handled, error, bad JSON): close the body
    reader.releaseLock();
  }
}

type Status = 'idle' | 'submitted' | 'streaming' | 'done' | 'stopped' | 'error';
type ChatState = { status: Status; text: string; note: string; error: string };
type Fetcher = (url: string, init: { method: 'POST'; body: string; signal: AbortSignal }) => Promise<Response>;

function useChatStream(fetcher: Fetcher) {
  const [state, setState] = useState<ChatState>({ status: 'idle', text: '', note: '', error: '' });
  const controllerRef = useRef<AbortController | null>(null);
  const lastPromptRef = useRef('');

  const send = useCallback(async (prompt: string) => {
    controllerRef.current?.abort();                       // only one answer streams at a time
    const controller = new AbortController();
    controllerRef.current = controller;
    lastPromptRef.current = prompt;
    // Ignore late updates from an older request (same idea as the useFetch race fix in react-03)
    const update = (fn: (s: ChatState) => ChatState) => { if (controllerRef.current === controller) setState(fn); };
    update(() => ({ status: 'submitted', text: '', note: '', error: '' }));
    try {
      const res = await fetcher('/api/chat', { method: 'POST', body: JSON.stringify({ prompt }), signal: controller.signal });
      if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error(`HTTP ${res.status}`); }
      let finished = false;
      for await (const ev of readEvents(res.body)) {
        if (ev.type === 'status') update(s => ({ ...s, note: ev.text }));
        else if (ev.type === 'delta') update(s => ({ ...s, status: 'streaming', note: '', text: s.text + ev.text }));
        else if (ev.type === 'error') throw new Error(ev.message);   // leaving the loop cancels the body
        else if (ev.type === 'done') {
          finished = true;
          update(s => ({ ...s, status: 'done' }));
          // The turn is over: a later stop() or unmount must not relabel it (only clear our own controller)
          if (controllerRef.current === controller) controllerRef.current = null;
          break;                           // and the reader's finally cancels the body
        }
      }
      if (!finished) throw new Error('stream ended before done');   // a closed connection is not success
    } catch (err) {
      if (controller.signal.aborted) {                     // the user pressed Stop: not an error, never retried
        update(s => ({ ...s, status: 'stopped' }));
        return;
      }
      update(s => ({ ...s, status: 'error', error: err instanceof Error ? err.message : String(err) }));
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;   // finished: nothing left to abort
    }
  }, [fetcher]);

  const stop = useCallback(() => controllerRef.current?.abort(), []);
  const retry = useCallback(() => { void send(lastPromptRef.current); }, [send]);
  useEffect(() => () => controllerRef.current?.abort(), []);     // unmount = stop
  return { ...state, send, stop, retry };
}

function Chat({ fetcher }: { fetcher: Fetcher }) {
  const chat = useChatStream(fetcher);
  const busy = chat.status === 'submitted' || chat.status === 'streaming';
  return (
    <div>
      <button onClick={() => void chat.send('Where is my refund?')} disabled={busy}>Send</button>
      {busy && <button onClick={chat.stop}>Stop</button>}
      {chat.status === 'error' && <button onClick={chat.retry}>Retry</button>}
      <p data-testid="note">{chat.note}</p>
      <p data-testid="answer" aria-busy={busy}>{chat.text}</p>
      <p data-testid="status">{chat.status}{chat.error && `: ${chat.error}`}</p>
    </div>
  );
}

// A fake backend: the test decides when each byte arrives. No timers, no network.
const log: string[] = [];
let stream: ReadableStreamDefaultController<Uint8Array> | null = null;
let requests = 0;
const fetcher: Fetcher = async (url, init) => {
  const n = ++requests;
  log.push(`request ${n}`);
  let mine: ReadableStreamDefaultController<Uint8Array> | null = null;
  const body = new ReadableStream<Uint8Array>({
    start(c) { mine = stream = c; },
    cancel() { log.push(`request ${n} body cancelled -> server stops the model call`); },   // client hung up
  });
  init.signal.addEventListener('abort', () => {
    log.push(`request ${n} aborted -> server cancels the model call`);
    mine?.error(new DOMException('Aborted', 'AbortError'));    // what a real fetch body does on abort
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
};
const emit = (event: string, data: object) =>
  stream!.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

// Let pending promises (fetch, reader.read) settle inside act(): one macrotask turn, not a sleep
const settle = () => act(() => new Promise<void>(r => setTimeout(r, 0)));
const show = (step: string) => {
  const status = screen.getByTestId('status').textContent;
  const buttons = screen.getAllByRole('button').map(b => b.textContent + ((b as HTMLButtonElement).disabled ? '(off)' : '')).join(',');
  console.log(`${step.padEnd(22)} ${status!.padEnd(31)} [${buttons}] note="${screen.getByTestId('note').textContent}" answer="${screen.getByTestId('answer').textContent}"`);
};

render(<Chat fetcher={fetcher} />);
fireEvent.click(screen.getByText('Send')); await settle(); show('1 sent');
emit('status', { text: 'Searching your orders...' }); await settle(); show('2 status event');
emit('delta', { text: 'Refund of Rs 499 ' }); await settle();
emit('delta', { text: 'was approved on ' }); await settle(); show('3 two deltas');
fireEvent.click(screen.getByText('Stop')); await settle(); show('4 Stop pressed');

fireEvent.click(screen.getByText('Send')); await settle();
emit('delta', { text: 'Your refund ' }); await settle();
emit('error', { message: 'model overloaded' }); await settle(); show('5 error mid-stream');
fireEvent.click(screen.getByText('Retry')); await settle();
emit('delta', { text: 'Refund approved, ' }); await settle();
stream!.close(); await settle(); show('6 closed, no done');
fireEvent.click(screen.getByText('Retry')); await settle();
emit('delta', { text: 'Refund approved.' }); emit('done', { finish: 'complete' }); await settle(); show('7 done');
fireEvent.click(screen.getByText('Send')); await settle();
stream!.enqueue(new TextEncoder().encode('event: delta\ndata: {"text":"Ref\n\n')); await settle(); show('8 bad JSON');
console.log(log.join('\n'));
```

```output
1 sent                 submitted                       [Send(off),Stop] note="" answer=""
2 status event         submitted                       [Send(off),Stop] note="Searching your orders..." answer=""
3 two deltas           streaming                       [Send(off),Stop] note="" answer="Refund of Rs 499 was approved on "
4 Stop pressed         stopped                         [Send] note="" answer="Refund of Rs 499 was approved on "
5 error mid-stream     error: model overloaded         [Send,Retry] note="" answer="Your refund "
6 closed, no done      error: stream ended before done [Send,Retry] note="" answer="Refund approved, "
7 done                 done                            [Send] note="" answer="Refund approved."
8 bad JSON             error: bad event data           [Send,Retry] note="" answer=""
request 1
request 1 aborted -> server cancels the model call
request 2
request 2 body cancelled -> server stops the model call
request 3
request 4
request 4 body cancelled -> server stops the model call
request 5
request 5 body cancelled -> server stops the model call
```

Line by line:

- **1–3**: Send ke baad `submitted`, Send disabled aur Stop dikha. Status event ne note dikhaya ("Searching your orders...") bina answer ke; pehle delta pe status `streaming` aur note saaf.
- **4**: Stop dabate hi `AbortController.abort()`: fake server ne abort dekha (log: "request 1 aborted -> server cancels the model call"), body error hui, hook ne ise **error nahi, `stopped`** maana, aur partial text rakha. Stop button gaya, Send wapas.
- **5**: Doosri request mein mid-stream `error` event: status `error: model overloaded`, partial "Your refund " dikh raha hai (UI ise "interrupted" label ke saath dikhaye), Retry button aaya. Log mein "request 2 body cancelled": loop se `throw` hote hi reader ke `finally` ne body cancel ki, toh connection band hua aur server ko pata chala ki ab koi nahi padh raha. Sirf `releaseLock()` hota toh connection khula rehta aur server (aur vendor) aage generate karte rehte.
- **6**: Retry ne nayi request bheji (purana partial text saaf hua); server ne `done` bheje bina connection band kiya. Hook ne ise success nahi maana: "stream ended before done". Ye wahi [aie-05](#/topic/aie-05) wala trap hai: 200 OK aur band connection ka matlab poora jawab nahi.
- **7**: Teesri koshish `done` tak pahunchi. `done` aate hi hook turn ko khatam maanta hai: status `done`, Stop button gaya, controller ref saaf, aur loop `break` (server ne connection abhi band nahi kiya tha, toh reader ne body cancel ki: "request 4 body cancelled"). Ab baad mein `stop()`, unmount ya naya Send request 4 ko abort karke poore jawab ko `stopped` nahi bana sakta; log mein "request 4 aborted" kahin nahi hai. Abort sirf request 1 ka hua; request 2 aur 3 pehle hi khatam the (`finally` mein controller saaf hota hai).
- **8**: Naye Send pe server ne toota hua `data` bheja (`{"text":"Ref`). `JSON.parse` fail hua, reader ne `bad event data` throw kiya aur usi `finally` se body cancel ki ("request 5 body cancelled"). Client-side parse error pe bhi upstream band karna zaroori hai, warna UI error dikhata hai aur server poora jawab generate karke bill karta rehta hai.

::: warn
Hook ka `useEffect` cleanup unmount pe `abort()` karta hai. Iska matlab: user ne chat page chhoda toh stream band, aur (agar backend cancel propagate kare) generation band. Agar product chahta hai ki jawab background mein poora ho aur history mein mile, toh generation ko connection se decouple karna padega: worker + per-message buffer + resume ([gsd-d01](#/topic/gsd-d01)). Ye product decision hai, accident nahi hona chahiye.
:::

### Har token pe render mat karo

Fast stream pe deltas 10–20 ms ke gap pe aate hain. Har delta pe `setState` = har delta pe ek render. Chhote `<p>` ke liye theek hai, par asli answer component markdown parse karta hai, code highlight karta hai, aur jawab jitna lamba hota hai har render utna mehenga. Screen waise bhi ~16 ms mein ek hi baar paint hoti hai, toh frame se zyada renders bekaar hain.

Fix: deltas ek ref mein jama karo aur **ek frame mein ek hi baar** state update karo (browser mein `requestAnimationFrame`). Demo mein frame clock haath se chalaya hai, taaki output deterministic rahe: 60 deltas, har 10 deltas pe ek "frame".

```tsx run dom
import { useCallback, useEffect, useRef, useState } from 'react';
import { render, screen, act } from '@testing-library/react';

type Schedule = (flush: () => void) => void;

// Naive: one setState per delta -> one render per delta (each delta arrives in its own network read)
function useNaiveText() {
  const [text, setText] = useState('');
  const append = useCallback((delta: string) => setText(t => t + delta), []);
  return [text, append] as const;
}

// Buffered: deltas collect in a ref; at most one render per frame.
// In the browser, schedule = requestAnimationFrame. Here the test drives the frames by hand.
function useBufferedText(schedule: Schedule) {
  const [text, setText] = useState('');
  const pending = useRef('');
  const scheduled = useRef(false);
  const append = useCallback((delta: string) => {
    pending.current += delta;
    if (scheduled.current) return;
    scheduled.current = true;
    schedule(() => {
      scheduled.current = false;
      const chunk = pending.current;
      pending.current = '';
      setText(t => t + chunk);
    });
  }, [schedule]);
  return [text, append] as const;
}

let renders = 0;
function Answer({ text }: { text: string }) {
  renders++;                                   // stands for an expensive markdown + highlight render
  return <p data-testid="answer">{text}</p>;
}

// A manual frame clock: frames.run() plays the role of one requestAnimationFrame tick
const queue: Array<() => void> = [];
const frames = { schedule: ((f: () => void) => { queue.push(f); }) as Schedule, run: () => queue.splice(0).forEach(f => f()) };

let appendFn: (d: string) => void = () => {};
function NaiveChat() { const [t, a] = useNaiveText(); appendFn = a; return <Answer text={t} />; }
function BufferedChat() { const [t, a] = useBufferedText(frames.schedule); appendFn = a; return <Answer text={t} />; }

const words = Array.from({ length: 60 }, (_, i) => `w${i + 1} `);
for (const [name, Comp] of [['naive', NaiveChat], ['buffered', BufferedChat]] as const) {
  renders = 0;
  const { unmount } = render(<Comp />);
  for (let i = 0; i < words.length; i++) {
    act(() => appendFn(words[i]));            // one delta per network read
    if (i % 10 === 9) act(() => frames.run()); // ~10 deltas arrive per 16 ms frame at a fast stream
  }
  const text = screen.getByTestId('answer').textContent!;
  console.log(`${name.padEnd(8)} renders=${renders} words=${text.trim().split(' ').length} last="${text.trim().split(' ').pop()}"`);
  unmount();
}
```

```output
naive    renders=61 words=60 last="w60"
buffered renders=7 words=60 last="w60"
```

61 renders (1 initial + 60 deltas) vs 7 (1 + 6 frames), text dono mein same. Do baatein:

- React 18+ ka automatic batching ek hi task ke andar ke `setState` calls ko jodta hai. Par streaming mein har delta alag network read (alag task) mein aata hai, toh automatic batching yahan madad nahi karti. Frame-level buffering tumhe khud karni hai (ya library ka throttle option).
- Alternative: `useDeferredValue(text)` se mehenga markdown render "peeche chalne" do ([react-04](#/topic/react-04)). Woh fixed frame rate nahi, React ki scheduling hai; heavy child `memo` ho tabhi fayda.

### Adhoora markdown: open code fence mid-stream

Model markdown likhta hai, aur stream ke beech text aksar **adhoora markdown** hota hai: ```` ```java ```` khula par band nahi, `**two st` bold shuru par band nahi, `[refund policy](https://exa` aadha link. Markdown renderer ise jaisa hai waise render karega toh screen pe flicker: poora code block ek paragraph ki tarah dikhega, phir achanak code block ban jaayega; aadha link galat URL pe clickable ho jaayega.

Do kaam karo:

1. **Render se pehle "repair"**: khula code fence temporarily band karo, khula inline code / bold band karo, aadha link roko jab tak `)` na aa jaaye. Asli text nahi badalta; sirf render wala version.
2. **Finished blocks ek baar render karo**: jo paragraph ya code block blank line ke baad khatam ho chuka, woh ab kabhi nahi badlega. Use `memo` component mein ek baar render karo; har delta pe sirf aakhri "tail" block dobara render ho. Warna har chunk pe poora markdown dobara parse hota hai: lambe jawab pe O(n²).

```ts run
// Fences are ``` or ~~~ (3+ chars, up to 3 spaces of indent). Only the same char, at least as long and with
// nothing after it, closes an open fence. Returns the fence still open after this line, or null.
function nextFence(open: string | null, line: string): string | null {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return open;
  if (open === null) return m[1];
  return m[1][0] === open[0] && m[1].length >= open.length && m[2].trim() === '' ? null : open;
}

// Make a half-streamed markdown string safe to render, without changing the real text.
function renderable(raw: string): { text: string; fixes: string[] } {
  const fixes: string[] = [];
  let text = raw;
  const fence = text.split('\n').reduce<string | null>(nextFence, null);
  if (fence !== null) {                                     // inside a code block: close it for now
    text += (text.endsWith('\n') ? '' : '\n') + fence;
    fixes.push('close code fence');
    return { text, fixes };                                 // inline rules do not apply inside code
  }
  const lastPara = text.slice(text.lastIndexOf('\n\n') + 1);
  const link = lastPara.match(/\[[^\]\n]*(\]\([^)\s]*)?$/);  // "[text" or "[text](http..." without ")"
  if (link) {
    text = text.slice(0, text.length - link[0].length);
    fixes.push('hold back half link');
  }
  const para = text.slice(text.lastIndexOf('\n\n') + 1);
  if ((para.match(/`/g) ?? []).length % 2 === 1) { text += '`'; fixes.push('close inline code'); }
  if ((para.match(/\*\*/g) ?? []).length % 2 === 1) { text += '**'; fixes.push('close bold'); }
  return { text, fixes };
}

// Blocks that end with a blank line (outside a code fence) will never change again: render them once.
function splitBlocks(raw: string): { done: string[]; tail: string } {
  const done: string[] = [];
  let start = 0, fence: string | null = null;
  const lines = raw.split('\n');
  let pos = 0;
  for (let i = 0; i < lines.length - 1; i++) {              // the last line may still be growing
    fence = nextFence(fence, lines[i]);
    pos += lines[i].length + 1;
    if (fence === null && lines[i] === '' && pos - start > 1) {
      done.push(raw.slice(start, pos));
      start = pos;
    }
  }
  return { done, tail: raw.slice(start) };
}

const answer = [
  'Check the refund in **two steps**:',
  '',
  '1. Find the order id',
  '2. Call the `status` API',
  '',
  '```java',
  'long id = 1042L;',
  'refundService.status(id);',
  '```',
  '',
  'Details are in the [refund policy](https://example.test/refunds).',
  '',
].join('\n');

const esc = (s: string) => JSON.stringify(s.slice(-24));
for (const cut of [27, 73, 103, 172, 185, answer.length]) {
  const raw = answer.slice(0, cut);
  const r = renderable(raw);
  console.log(`cut ${String(cut).padStart(3)}: raw ends ${esc(raw).padEnd(28)} fixes: ${r.fixes.join(', ') || 'none'}`);
}

// Cost of re-rendering on every 4-character chunk: whole text each time vs finished blocks once + tail
let whole = 0, memo = 0, rendered = 0;
for (let cut = 4; cut < answer.length + 4; cut += 4) {
  const raw = answer.slice(0, Math.min(cut, answer.length));
  whole += raw.length;
  const { done, tail } = splitBlocks(raw);
  for (; rendered < done.length; rendered++) memo += done[rendered].length;   // each finished block once
  memo += tail.length;
}
const final = splitBlocks(answer);
console.log(`blocks: ${final.done.length} finished + tail ${JSON.stringify(final.tail)}`);
console.log(`chars parsed: whole text every chunk = ${whole}, finished blocks once + tail = ${memo}`);
```

```output
cut  27: raw ends "ck the refund in **two s"   fixes: close bold
cut  73: raw ends "rder id\n2. Call the `sta"  fixes: close inline code
cut 103: raw ends "PI\n\n```java\nlong id = 10" fixes: close code fence
cut 172: raw ends "re in the [refund policy"   fixes: hold back half link
cut 185: raw ends "fund policy](https://exa"   fixes: hold back half link
cut 205: raw ends "/example.test/refunds).\n"  fixes: none
blocks: 3 finished + tail "Details are in the [refund policy](https://example.test/refunds).\n"
chars parsed: whole text every chunk = 5509, finished blocks once + tail = 1552
```

- Cut 103 pe text code block ke andar hai: renderer ko closing fence mila, toh woh shuru se hi code block dikhayega (syntax highlight ke saath), paragraph nahi. Code block ke andar inline rules (backtick, bold) apply nahi hote, isliye function wahin return karta hai.
- Cut 172 aur 185 pe aadha link roka gaya: user ko `[refund policy` ya ek clickable `https://exa` nahi dikhta; poora link `)` aane pe ek saath aata hai.
- 205 characters ke jawab ko 4-character chunks mein render karne pe poora text har baar parse karna 5,509 characters ka kaam hai, aur finished blocks ek baar + tail sirf 1,552. Jawab jitna lamba, farak utna bada (quadratic vs lagbhag linear).

React side pe ye aisa dikhta hai (type-checked; `renderMarkdownSafely` tumhara markdown → HTML → **sanitize** step hai, kyunki model ka output untrusted hai aur usme `<img onerror=...>` jaisa HTML ho sakta hai, [aie-17](#/topic/aie-17)):

```tsx
import { memo } from 'react';

declare function renderMarkdownSafely(markdown: string): string;   // markdown -> HTML -> sanitizer
declare function splitBlocks(raw: string): { done: string[]; tail: string };
declare function renderable(raw: string): { text: string; fixes: string[] };

// A finished block never changes, so memo means it renders exactly once.
const Block = memo(function Block({ source }: { source: string }) {
  return <div dangerouslySetInnerHTML={{ __html: renderMarkdownSafely(source) }} />;
});

export function StreamingMarkdown({ text }: { text: string }) {
  const { done, tail } = splitBlocks(text);
  return (
    <div className="answer">
      {done.map((block, i) => <Block key={i} source={block} />)}
      <Block source={renderable(tail).text} />
    </div>
  );
}
```

`key={i}` yahan theek hai kyunki finished blocks sirf end mein judte hain, kabhi reorder ya delete nahi hote ([react-01](#/topic/react-01) keys).

### Auto-scroll jo user ko pareshaan na kare

Streaming text neeche badhta hai, toh view ko neeche follow karna chahiye. Par agar user upar scroll karke pichhla paragraph padh raha hai aur har token pe view neeche khinch jaaye, toh woh padh hi nahi sakta. Rule: **user bottom pe hai tabhi follow karo**; upar gaya toh ruko aur "Jump to latest" button dikhao.

```tsx
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// Follow new content only while the user is (nearly) at the bottom.
export function useStickToBottom<T extends HTMLElement>(content: string, threshold = 48) {
  const ref = useRef<T>(null);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= threshold);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [threshold]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;     // before paint, so there is no visible jump
  }, [content, atBottom]);

  const jumpToLatest = () => {
    const el = ref.current;
    if (el) { el.scrollTop = el.scrollHeight; setAtBottom(true); }
  };
  return { ref, atBottom, jumpToLatest };
}

export function AnswerPane({ text, streaming }: { text: string; streaming: boolean }) {
  const { ref, atBottom, jumpToLatest } = useStickToBottom<HTMLDivElement>(text);
  return (
    <section>
      <div ref={ref} style={{ overflowY: 'auto', maxHeight: 480 }} aria-busy={streaming}>
        <p>{text}</p>
      </div>
      {streaming && !atBottom && <button onClick={jumpToLatest}>Jump to latest</button>}
      <p className="sr-only" aria-live="polite">{streaming ? '' : 'Answer complete'}</p>
    </section>
  );
}
```

Ye block sirf type-check hota hai: jsdom mein layout nahi hota (`scrollHeight` hamesha 0), toh scroll behaviour asli browser mein test karo (Playwright jaisa tool).

**Accessibility**: answer container pe `aria-live` lagaoge toh screen reader har token pe bolne ki koshish karega. Streaming ke dauraan `aria-busy="true"` rakho aur ek alag chhota live region mein sirf "Answer complete" (ya sentence-level updates) announce karo. Stop button keyboard se reachable ho, aur focus send ke baad input pe hi rahe.

### Libraries: kab khud likho, kab nahi

Interview mein upar wala hook khud likhna aana chahiye; production mein aksar ek library use hoti hai jo yahi kaam karti hai (status, stop, retry/regenerate, resume, throttle):

::: note
**Current as of Dec 2026** (docs/ai-facts.md U34, U35): Vercel AI SDK (npm `ai` 7.x, `@ai-sdk/react`): `useChat` transport-based hai (default endpoint `/api/chat`), aur `status` (`'submitted' | 'streaming' | 'ready' | 'error'`), `sendMessage`, `regenerate`, `stop`, `resumeStream` deta hai; `throttle` option re-renders limit karta hai. Default "UI message stream protocol" SSE pe hai (parts jaise `text-delta`, `reasoning-delta`, `tool-input-delta`, `finish`, `error`, `abort`; custom backend header `x-vercel-ai-ui-message-stream: v1` bheje; end mein `data: [DONE]`). Docs ke mutabiq `stop()` sirf client ki HTTP request abort karta hai; server pe model request rokne ke liye server runtime ko disconnect `AbortSignal` tak pahunchana hoga aur route ko woh signal aage forward karna hoga. Aur "stream abort functionality is not compatible with stream resumption". Next.js 16.5 route handler ka streamed response `maxDuration` pe khatam hota hai; lambe agents background job mein chalao.
:::

Library ke saath bhi wahi sawaal bache rehte hain: Stop server tak pahuncha? Partial answer save hua? Resume aur abort mein se kya chahiye? Next section yahi hai.

## Cancellation end to end

### Stop button ka poora safar

Stop dabana UI mein ek line ka kaam hai. Par paisa aur GPU tab bachte hain jab cancel **vendor tak** pahunche. Beech mein chaar hops hain, aur har hop pe cancel kho sakta hai:

```mermaid
flowchart LR
    U["Stop click"] --> A["AbortController.abort()"]
    A --> F["fetch body closed, connection reset"]
    F --> S["Backend sees disconnect"]
    S --> C["Backend closes upstream stream"]
    C --> V["Vendor stops generating"]
```

| Hop | Kya hona chahiye | Kahan toot-ta hai |
|---|---|---|
| Browser | `controller.abort()`; fetch aur body reader dono ruk jaate hain | Abort ko error samajh ke auto-retry (naya request, naya bill) |
| Proxy / LB | Client ka connection close aage pahunche | Response buffering on: proxy apna buffer bharta rehta hai, backend ko kuch pata nahi |
| Backend | Disconnect ka callback ya agle write pe failure → upstream cancel | Code sirf vendor stream padhta hai, client ki taraf dekhta hi nahi; ya disconnect sirf **next write** pe pata chalta hai, aur thinking/tool call ke dauraan koi write hota hi nahi |
| Vendor call | Upstream HTTP stream `close()` / subscription cancel / SDK ka cancel | Wrapper stream close karna bhool gaya; retry layer ne cancel ko "failure" maan ke dobara call kar di |

Decoupled design mein (generation worker + buffer, [gsd-d01](#/topic/gsd-d01)) client ka disconnect generation ko nahi rokta, by design. Wahan Stop ek **explicit** `POST /cancel` hai jo cancel flag set karta hai, aur worker har chunk ke beech flag dekhta hai.

### Bill ka kya: kya pata hai, kya nahi

Ye sawaal interview mein aata hai, aur iska honest jawab "it depends, napo" hai:

- **Input tokens** request ke saath hi process ho chuke hote hain: cancel se nahi bachte.
- **Output**: maan ke chalo ki tum un tokens ke paise doge jo vendor ne **cancel uske paas pahunchne tak** generate kiye. Jitni jaldi cancel pahunche, utne kam tokens.
- **Reasoning tokens** output mein bill hote hain, chahe user ko ek bhi visible token na dikha ho ([aie-02](#/topic/aie-02)).
- Cancelled stream pe aksar **final usage event aata hi nahi** (wo stream ke end mein hota hai, jahan tak tum pahunche hi nahi). Toh tumhara accounting estimate hai: `message_start` ka input usage + jitne deltas tumne padhe + kuch in-flight. Mahine ke end mein vendor ke usage/cost API se reconcile karo ([aie-19](#/topic/aie-19)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md U39, U38, U35; U39 UNCERTAIN): Client ke stream close karne ke baad billing kaise hoti hai, is pe na Anthropic ka na OpenAI ka koi official statement mila. Community answers (OpenAI) kehte hain ki connection close karne se generation kuch tokens ke overage ke saath ruk jaati hai aur input poora bill hota hai; ek gateway vendor ki docs OpenAI ke liye ulta claim karti hain ("bills the full completion anyway"). Anthropic stream mein input usage `message_start` mein aata hai aur final output usage sirf aakhri `message_delta` mein, jo cancelled stream ko kabhi nahi milta. Isliye: **assume karo ki tum input + cancel pahunchne tak generate hua output pay karoge, jo last usage dikha use record karo, cancel upstream tak propagate karo, aur apne vendor ki docs/invoice se check karo.** Ek documented contrast: Anthropic ka refusal fallback (beta) mid-stream refusal pe "the input tokens and the output already streamed" bill karta hai.
:::

### Demo: cancel kahan tak pahuncha, kitna bana

Virtual clock pe ek jawab: pehla token 400 ms pe, phir har 20 ms ek token, har network hop 30 ms. Do jawab: (1) 500 text tokens, user 2,000 ms pe Stop dabata hai; (2) reasoning jawab, 300 thinking + 200 text tokens, user 3,000 ms pe Stop dabata hai (abhi thinking chal rahi hai). Teen backend setups: sirf browser abort karta hai; backend disconnect tab dekhta hai jab agla write fail ho; backend ka disconnect callback turant upstream cancel karta hai. Cost illustrative $3 / $15 per million input/output tokens pe, is assumption ke saath ki bill = vendor ne jitne tokens banaye.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // Virtual clock in ms. Illustrative numbers, not a vendor measurement.
    static final int FIRST_MS = 400, TPOT_MS = 20, NET_MS = 30;   // vendor -> backend -> browser: one NET_MS per hop
    static final int INPUT_TOKENS = 6_000;
    static final BigDecimal IN_PER_MTOK = new BigDecimal("3.00"), OUT_PER_MTOK = new BigDecimal("15.00");

    // thinking tokens are generated (and billed as output) before the first visible text token
    record Answer(String name, int thinking, int text) {
        int total() { return thinking + text; }
        long genAt(int k) { return FIRST_MS + (long) (k - 1) * TPOT_MS; }            // vendor makes token k
        int generatedBy(long t) { return t < FIRST_MS ? 0 : (int) Math.min(total(), (t - FIRST_MS) / TPOT_MS + 1); }
        int textShownBy(long t) { return Math.max(0, generatedBy(t - 2L * NET_MS) - thinking); }   // two hops later
    }

    enum Setup { BROWSER_ONLY, NEXT_WRITE, DISCONNECT_CALLBACK }

    static void run(Answer a, Setup s, long stopAt) {
        long disconnectSeen = stopAt + NET_MS;                 // the closed connection reaches our backend
        long closeUpstreamAt = switch (s) {
            case BROWSER_ONLY -> Long.MAX_VALUE;                // backend keeps reading to the end
            case DISCONNECT_CALLBACK -> disconnectSeen;         // onCompletion / doOnCancel / req.signal fires
            case NEXT_WRITE -> {                                // a write to the dead socket fails
                int k = a.thinking() + 1;                       // only visible text is written to the browser
                while (k <= a.total() && a.genAt(k) + NET_MS <= disconnectSeen) k++;
                yield k <= a.total() ? a.genAt(k) + NET_MS : Long.MAX_VALUE;
            }
        };
        int generated = closeUpstreamAt == Long.MAX_VALUE ? a.total() : a.generatedBy(closeUpstreamAt + NET_MS);
        int shown = a.textShownBy(stopAt);
        BigDecimal cost = IN_PER_MTOK.multiply(BigDecimal.valueOf(INPUT_TOKENS))
                .add(OUT_PER_MTOK.multiply(BigDecimal.valueOf(generated)))
                .divide(BigDecimal.valueOf(1_000_000), 6, RoundingMode.HALF_UP);
        System.out.printf(Locale.ROOT, "  %-20s text shown %3d | vendor generated %3d of %d | est. cost $%s%n",
                s, shown, generated, a.total(), cost.toPlainString());
    }

    public static void main(String[] args) {
        Answer chat = new Answer("plain answer", 0, 500);
        Answer reasoning = new Answer("reasoning answer", 300, 200);
        System.out.println(chat.name() + ": 500 text tokens, Stop at t=2000 ms");
        for (Setup s : Setup.values()) run(chat, s, 2_000);
        System.out.println(reasoning.name() + ": 300 thinking + 200 text tokens, Stop at t=3000 ms (still thinking)");
        for (Setup s : Setup.values()) run(reasoning, s, 3_000);
    }
}
```

```output
plain answer: 500 text tokens, Stop at t=2000 ms
  BROWSER_ONLY         text shown  78 | vendor generated 500 of 500 | est. cost $0.025500
  NEXT_WRITE           text shown  78 | vendor generated  85 of 500 | est. cost $0.019275
  DISCONNECT_CALLBACK  text shown  78 | vendor generated  84 of 500 | est. cost $0.019260
reasoning answer: 300 thinking + 200 text tokens, Stop at t=3000 ms (still thinking)
  BROWSER_ONLY         text shown   0 | vendor generated 500 of 500 | est. cost $0.025500
  NEXT_WRITE           text shown   0 | vendor generated 304 of 500 | est. cost $0.022560
  DISCONNECT_CALLBACK  text shown   0 | vendor generated 134 of 500 | est. cost $0.020010
```

- **BROWSER_ONLY**: user ko 78 tokens dikhe, vendor ne poore 500 banaye. 422 tokens kisi ne nahi padhe, par (hamare assumption mein) bill hue. Chat app mein agar 20% jawab Stop hote hain toh ye seedha bill pe dikhta hai.
- **Plain answer pe NEXT_WRITE aur DISCONNECT_CALLBACK lagbhag barabar** (85 vs 84): tokens lagataar aa rahe the, toh agla write 20 ms mein hua aur fail ho gaya.
- **Reasoning answer pe farak bada**: thinking ke dauraan backend browser ko kuch likhta hi nahi, toh NEXT_WRITE ne disconnect tab dekha jab pehla text token aaya (304 tokens bane). Callback wale setup ne 134 pe rok diya. Agar callback na mile (kuch servlet setups mein disconnect sirf write pe pata chalta hai), toh thinking ke dauraan har kuch second pe ek **heartbeat / status event** likho: woh write fail hoke disconnect jaldi pakad leta hai, aur user ko progress bhi dikhti hai.
- Is example mein input cost ($0.018) output se bada hai, toh per-request bachat chhoti dikhti hai. Lambe outputs, reasoning models aur lakhon requests pe yahi farak bill ka bada hissa ban jaata hai.

### Java server: streaming relay in brief

Server side ka kaam: vendor ka stream padho (SDK ya [aie-05](#/topic/aie-05) ka parser), har delta apne format mein **turant flush** karo, heartbeat bhejo, aur client gaya toh upstream band karo. Spring mein do raaste ([hld-03](#/topic/hld-03), [spring-06](#/topic/spring-06)):

**Spring MVC + `SseEmitter`** (ek virtual thread per stream theek hai):

```java nocheck
// Sketch: Spring MVC relay. LlmClient / LlmStream are our own thin wrapper over the vendor SDK (aie-05).
@PostMapping(path = "/api/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
SseEmitter chat(@RequestBody ChatRequest req) {
    SseEmitter emitter = new SseEmitter(Duration.ofMinutes(2).toMillis());   // total deadline
    LlmStream upstream = llm.stream(req.toLlmRequest());
    emitter.onCompletion(upstream::close);          // also runs after a timeout or an async error
    emitter.onTimeout(upstream::close);
    emitter.onError(e -> upstream.close());
    executor.submit(() -> {                         // e.g. Executors.newVirtualThreadPerTaskExecutor()
        try {
            emitter.send(SseEmitter.event().name("status").data("{\"text\":\"Searching your orders...\"}"));
            for (LlmEvent ev : upstream) {          // blocks on the vendor stream
                emitter.send(SseEmitter.event().name(ev.type()).data(ev.json()));   // IOException if the client left
            }
            emitter.complete();
        } catch (IOException clientGone) {
            upstream.close();                       // the browser is gone: stop the vendor generation
        } catch (RuntimeException e) {
            emitter.completeWithError(e);
        } finally {
            usageLog.record(req, upstream.lastUsageSeen());   // partial usage too, for reconciliation
        }
    });
    return emitter;
}
```

**WebFlux + Spring AI**: `ChatClient` ka `.stream().content()` ek `Flux<String>` deta hai. Client disconnect pe WebFlux subscription **cancel** karta hai, aur cancel upstream Flux tak jaata hai:

```java nocheck
// Sketch: WebFlux relay with Spring AI 2.x. Verify that your model integration closes the vendor
// HTTP call on cancel (vendor-SDK based providers stream through the SDK's own HTTP client).
@PostMapping(path = "/api/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
Flux<ServerSentEvent<String>> chat(@RequestBody ChatRequest req) {
    return chatClient.prompt()
            .user(req.question())
            .stream()
            .content()                                              // Flux<String> of text deltas
            .map(text -> ServerSentEvent.builder(text).event("delta").build())
            .concatWith(Mono.just(ServerSentEvent.builder("{}").event("done").build()))
            .doOnCancel(() -> metrics.counter("chat.cancelled").increment());   // client left
}
```

LangChain4j mein streaming AI service `TokenStream` return karti hai: `.onPartialResponse(...)`, `.onCompleteResponse(...)`, `.onError(...)`, `.start()`, aur cancel: 1.25.0 mein `TokenStream` pe `cancel()` method nahi hai, toh streaming callback ke andar `context.streamingHandle().cancel()` (jaise `.onPartialResponseWithContext((partial, ctx) -> { if (stopRequested.get()) ctx.streamingHandle().cancel(); })`, jahan `stopRequested` client disconnect pe set hota hai). Framework comparison [aie-21](#/topic/aie-21) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U17, U27): Spring AI `ChatClient`: `.stream().content()` → `Flux<String>`, `.stream().chatResponse()` metadata ke saath; "The `stream()` method has no `entity()` method" (structured output ke liye pehle aggregate karo, phir convert). Vendor-SDK providers (OpenAI, Anthropic, Google GenAI) SDK ke apne HTTP client se stream karte hain. LangChain4j 1.25.0 (Maven Central pe latest): cancel sirf callback ke andar `context.streamingHandle().cancel()` se: "LangChain4j will close the connection and stop the streaming". Docs site agle release ka behaviour dikhati hai: wahan `tokenStream.cancel()` "from any thread" aur `onCancelled(...)` callback hain, par **1.25.0 jar mein ye exist nahi karte** ([aie-21](#/topic/aie-21)); experimental `Flow.Publisher` API pe cancel sirf "best-effort attempt to abort the in-flight HTTP call". Exact names docs se milao.
:::

Production checklist (detail [hld-03](#/topic/hld-03), [gsd-d01](#/topic/gsd-d01)):

- **Proxy buffering band**: nginx jaise reverse proxy pe `proxy_buffering off` (ya response header `X-Accel-Buffering: no`), warna saare tokens end mein ek saath pahunchte hain aur tumhara server-side TTFT dashboard jhooth bolta hai.
- **Heartbeat**: har ~15 s ek SSE comment line (`: keep-alive`), taaki proxies idle connection na kaatein (WHATWG SSE spec ki authoring advice); thinking ya lambe tool calls ke dauraan status events bhi.
- **Compression**: gzip jaisa compression chhote chunks ko buffer kar sakta hai; `text/event-stream` pe compression ka behaviour check karo.
- **Timeouts**: LB idle timeout > heartbeat interval; first-token, idle aur total timeouts upstream pe ([aie-05](#/topic/aie-05)).
- **Save on end**: `done`, `error` ya cancel, teeno pe message ka status (`complete` / `cancelled` / `failed`, [gsd-d01](#/topic/gsd-d01) jaisa) aur jitna usage pata hai, save karo.

## Streaming structured output: partial JSON

Kabhi UI ko structured data stream karna hota hai: ek form jo model bhar raha hai, ek "steps" list, ek tool call jiske arguments `input_json_delta` ke `partial_json` tukdon mein aate hain ([aie-05](#/topic/aie-05)). Adhoore JSON pe `JSON.parse` fail hoga. Teen raaste:

| Approach | Kaise | Kab |
|---|---|---|
| Wait for the end | Pura JSON aane do, phir parse + validate | Output code padhta hai, UI ko progress nahi chahiye |
| **Partial JSON parser** | Prefix ko jitna ho sake parse karo, khule brackets/strings "band" karke snapshot dikhao | Form ya card jo bharta hua dikhe |
| **NDJSON / ek item per line** | Model se ek line mein ek complete object maango; har newline pe ek item final | Lists (search results, steps, suggestions): sabse simple aur robust |

Partial parser ke rules: string ko adhoora dikha sakte ho (user ko "Refund for E" bharta hua dikhe), par **number ya literal ko tab tak mat dikhao jab tak uske baad delimiter na aaye**: `5` aage `50` ban sakta hai, `fa` aage `false`. Aadha key (`"needs_human`) chhod do. Aur har field ko "final" tabhi maano jab uski value poori band ho.

```ts run
// A partial JSON reader: parses as much of a prefix as it can and says which values are finished.
// Strings show partially; a half number or literal ("5" may become "50", "fa" may become "false") is left out.
type Parsed = { value: unknown; done: boolean };
const NOTHING = null;                                        // nothing usable yet

function parsePartial(src: string): { value: unknown; finalKeys: string[] } {
  let i = 0;
  const finalKeys: string[] = [];
  const ws = () => { while (i < src.length && ' \n\r\t'.includes(src[i])) i++; };

  function str(): Parsed {                                   // src[i] is the opening quote
    let j = i + 1, raw = '';
    while (j < src.length && src[j] !== '"') {
      if (src[j] === '\\') {
        const len = src[j + 1] === 'u' ? 6 : 2;             // \uXXXX or a two-character escape like \"
        if (j + len > src.length) break;                     // half escape: leave it out until the rest arrives
        raw += src.slice(j, j + len); j += len;
      } else raw += src[j++];
    }
    const done = src[j] === '"';                             // closed only by a real, unescaped quote
    i = done ? j + 1 : src.length;
    return { value: JSON.parse('"' + raw + '"'), done };
  }

  function value(depth: number): Parsed | null {
    ws();
    if (i >= src.length) return NOTHING;
    const c = src[i];
    if (c === '"') return str();
    if (c === '{' || c === '[') return container(c, depth);
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(src.slice(i));
    // may still grow ("1." -> "1.5", "1e" -> "1e5"): only a delimiter after it makes it final
    if (!m || !/[\s,\]}]/.test(src[i + m[0].length] ?? '')) return NOTHING;
    i += m[0].length;
    return { value: JSON.parse(m[0]), done: true };
  }

  function container(open: string, depth: number): Parsed {
    const isObj = open === '{';
    const out: any = isObj ? {} : [];
    i++;
    while (true) {
      ws();
      if (i >= src.length) return { value: out, done: false };
      if (src[i] === (isObj ? '}' : ']')) { i++; return { value: out, done: true }; }
      if (src[i] === ',') { i++; continue; }
      let key = '';
      if (isObj) {
        const k = str();
        if (!k.done) return { value: out, done: false };     // half key: show nothing for it
        key = k.value as string;
        ws();
        if (i >= src.length || src[i] !== ':') return { value: out, done: false };
        i++;
      }
      const v = value(depth + 1);
      if (v === NOTHING) return { value: out, done: false };
      if (isObj) out[key] = v.value; else out.push(v.value);
      if (isObj && depth === 0 && v.done) finalKeys.push(key);
      if (!v.done) return { value: out, done: false };
    }
  }

  const top = value(0);
  return { value: top === NOTHING ? undefined : top.value, finalKeys };
}

const full = '{"title":"Refund for ES-1042","steps":["Open Orders","Pick the order","Tap Refund"],"eta_days":5,"needs_human":false}';
for (const cut of [10, 22, 40, 62, 85, 96, 109, full.length]) {
  const { value, finalKeys } = parsePartial(full.slice(0, cut));
  console.log(`${String(cut).padStart(3)} | ${JSON.stringify(value)} | final: ${finalKeys.join(', ') || '-'}`);
}
```

```output
 10 | {"title":""} | final: -
 22 | {"title":"Refund for E"} | final: -
 40 | {"title":"Refund for ES-1042","steps":[""]} | final: title
 62 | {"title":"Refund for ES-1042","steps":["Open Orders","Pick the"]} | final: title
 85 | {"title":"Refund for ES-1042","steps":["Open Orders","Pick the order","Tap Refund"]} | final: title, steps
 96 | {"title":"Refund for ES-1042","steps":["Open Orders","Pick the order","Tap Refund"]} | final: title, steps
109 | {"title":"Refund for ES-1042","steps":["Open Orders","Pick the order","Tap Refund"],"eta_days":5} | final: title, steps, eta_days
117 | {"title":"Refund for ES-1042","steps":["Open Orders","Pick the order","Tap Refund"],"eta_days":5,"needs_human":false} | final: title, steps, eta_days, needs_human
```

- 96 characters pe text `"eta_days":5` pe khatam hai, par snapshot mein `eta_days` nahi: `5` ke baad abhi koi delimiter nahi aaya. 109 pe comma aa chuka tha, tab `5` final hua.
- 109 pe `"needs_human` aadha key tha: snapshot mein nahi.
- `title` 40 characters pe "final" bana (closing quote aa gaya), `steps` 85 pe (closing `]`). UI final fields ko "locked" style mein dikha sakta hai aur baaki ko "typing" style mein.
- Snapshot sirf **dikhane** ke liye hai. Business logic (refund trigger karna, form submit) sirf **poore** JSON pe chalao, aur us pe wahi schema validation + bounded retry jo [aie-05](#/topic/aie-05) mein tha. Streaming ke beech ka snapshot schema-valid nahi hota (required fields missing).

::: note
**Current as of Dec 2026** (docs/ai-facts.md U36, U17): OpenAI Responses API streaming typed events deta hai (`response.output_text.delta`, `response.function_call_arguments.delta` ... `response.completed`) aur docs ki salah hai "Keep streamed text provisional until you receive response.completed"; iterator unfinished response pe bhi bina exception ke return ho sakta hai. Spring AI ka `stream()` `entity()` nahi deta: structured output stream karna hai toh khud aggregate karo.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: TTFT dashboard green, users naraz

Dashboard pe "TTFT p95 = 120 ms" hai, jo gateway pe response headers aane tak ka time hai. Naya reasoning model laga, users "slow" bol rahe hain. Kya ho raha hai?

**Answer**: Headers aur `message_start` turant aate hain, par visible text thinking ke baad. Metric first byte napta hai, first visible token nahi. TTFT pehle text delta pe napo, reasoning requests alag series mein, aur thinking ke dauraan status UI dikhao.

### Trap 2: Stop dabaya, bill nahi ruka

Frontend `AbortController` lagata hai; Stop pe text rukta hai. Mahine ke bill mein output tokens expected se kaafi zyada. Kyun?

**Answer**: Abort sirf browser ka fetch band karta hai. Backend disconnect pe dhyaan nahi deta aur vendor stream end tak padhta rehta hai, toh vendor poora jawab generate karta hai. Disconnect callback / cancel signal se upstream stream close karo, thinking ke dauraan heartbeats bhejo, aur cancelled requests ka partial usage log karo.

### Trap 3: Stop = retry

Hook ka generic `catch` har error pe "Retry with backoff" chala deta hai. User Stop dabata hai. Kya hoga?

**Answer**: `AbortError` bhi catch mein aata hai, toh hook dobara request bhej deta hai: user ne roka, app ne naya jawab (aur naya bill) shuru kar diya. Abort ko `controller.signal.aborted` se pehchano aur status `stopped` karo; user-initiated abort kabhi retry nahi.

### Trap 4: Kabhi-kabhi garbage characters

Hindi aur `₹` wale jawabon mein kabhi-kabhi `�` (replacement character) dikhte hain, har baar alag jagah. English mein kabhi nahi. Kyun?

**Answer**: Har chunk alag `TextDecoder().decode(chunk)` se decode ho raha hai. Multi-byte UTF-8 character chunk boundary pe kat-ta hai aur dono tukde invalid bante hain. Ek hi decoder `{ stream: true }` ke saath (ya `TextDecoderStream`) use karo.

### Trap 5: Local pe streaming, production mein ek saath

Local pe text word-by-word aata hai. Production mein (nginx ke peeche) poora jawab 8 second baad ek saath aata hai, jabki server logs mein TTFT 400 ms hai. Kyun?

**Answer**: Reverse proxy response buffer kar raha hai (ya compression chhote chunks jama kar raha hai). Server ne time pe flush kiya, par proxy ne aage nahi bheja. Stream endpoint pe proxy buffering band karo (`X-Accel-Buffering: no` / `proxy_buffering off`), aur TTFT client side pe bhi napo.

### Trap 6: Lamba jawab, laggy page

Chhote jawab smooth hain, 2,000-token jawab pe typing aur scroll atakne lagte hain. Kyun?

**Answer**: Har delta pe `setState`, aur har render pe poora markdown parse + highlight: kaam har token ke saath badhta hai (O(n²)). Frame mein ek baar flush karo, finished blocks `memo` karke ek baar render karo, sirf tail dobara.

### Trap 7: Screen reader har token bolta hai

Accessibility audit: screen reader users ne kaha jawab "toot-toot ke" padha jaata hai. Answer `div` pe `aria-live="polite"` hai. Kya badloge?

**Answer**: Live region har text change announce karta hai, toh har token pe announcement. Streaming ke dauraan `aria-busy="true"`, aur completion ya sentence-level updates ek alag chhote live region se announce karo.

### Trap 8: "Fast mode" on, TTFT same

TTFT 3 s hai (lamba RAG prompt). Team ne vendor ka premium "fast" tier on kiya. TTFT nahi badla, bill badh gaya. Kyun?

**Answer**: Kuch vendors ka fast mode output tokens/sec badhata hai, TTFT nahi. TTFT yahan prefill (lamba prompt) aur retrieval se aa raha tha. Pehle breakdown napo: chhota prompt, prefix caching, kam chunks. Tier wahi khareedo jo tumhare bottleneck pe kaam kare.

### Trap 9: `done` ke bina khatam

Mobile pe network switch hua, stream bina `done` ke band hui. Hook ne `status = 'done'` kar diya kyunki loop khatam ho gaya. Kya galat hai?

**Answer**: Loop ka khatam hona success nahi; sirf `done` event success hai. Bina `done` ke band stream = interrupted: partial text "interrupted" label ke saath, aur Retry ya resume (`Last-Event-ID`, [gsd-d01](#/topic/gsd-d01)). Warna adhoora jawab complete dikh ke save ho jaata hai.

## Quick recap

- Latency ke hisse: network, apna backend, queue, retrieval, prefill (input length), thinking, decode (output length × TPOT), tool round trips, post-processing. Pehle napo, phir ghatao.
- **TTFT** = pehla **visible** text (first byte nahi). **TPOT** = (last − first) / (tokens − 1). **E2E** ≈ TTFT + (tokens − 1) × TPOT. **Max gap** stutter pakadta hai. p50/p95/p99, mean nahi; reasoning requests alag series.
- Nielsen: 0.1 s (turant feedback, bina server), 1 s (pehla token ya honest status), 10 s (progress, Stop, ya background job).
- Streaming perceived latency ghataata hai, total nahi. Code jo output padhe, ya high-risk output, wahan stream ka fayda kam.
- Levers: output chhota (sabse bada), input chhota + prefix caching (TTFT), critical path se LLM calls hatao (query rewrite), parallel sirf off-path steps, kam reasoning effort, chhota model / router, status events, optimistic UI. "Fast" tiers ka matlab vendor pe depend.
- Latency budget = har step ka time + dependencies + critical path + har step ka timeout/fallback.
- Browser: `fetch` + `body.getReader()`, `TextDecoder` `{ stream: true }`, poori lines, blank line pe event. Hook: ek `status` state machine, request-wise `AbortController`, late updates ignore, abort ≠ error, `done` ke bina = interrupted.
- Render: frame mein ek flush, finished markdown blocks `memo`, tail ko repair (code fence, inline code, bold, aadha link), sanitize HTML. Auto-scroll sirf bottom pe ho tab; `aria-busy` + completion announce.
- Cancel end to end: browser abort → proxy → backend disconnect callback (ya heartbeat write) → upstream close → vendor. Billing ka documented rule nahi: input + cancel tak bana output maan ke chalo, last usage record karo, invoice se reconcile.
- Partial JSON: strings partial dikhao, numbers/literals delimiter ke baad, aadha key chhodo; business logic sirf poore, validated JSON pe. Lists ke liye NDJSON.

::: card
@q TTFT, TPOT aur E2E kya hain, aur TTFT kaise napoge?
@a TTFT = request bhejne se pehla **visible** text token aane tak (network, queue, retrieval, prefill, thinking sab isme). TPOT = pehle token ke baad har token ka average time: (last − first) / (tokens − 1); tokens/sec = 1000 / TPOT ms. E2E ≈ TTFT + (tokens − 1) × TPOT. TTFT first byte ya `message_start` pe nahi, pehle text delta pe napo, warna reasoning model ka thinking time chhup jaata hai.
:::

::: card
@q Latency pe mean ki jagah percentiles kyun, aur max gap kyun?
@a Latency ka distribution long-tail hota hai: kuch requests queue, thinking ya stall se bahut slow. Mean in outliers se khinchta hai aur kisi user ka experience nahi batata. p50 typical, p95/p99 tail dikhate hain; SLO p95 pe. Average TPOT theek ho tab bhi stream beech mein seconds ke liye atak sakti hai, isliye do tokens ke beech ka max gap alag metric hai (stutter).
:::

::: card
@q Nielsen ki 0.1 / 1 / 10 second limits LLM UI pe kaise lagate ho?
@a 0.1 s: click ka turant feedback, bina server ke (user ka message list mein, button disable, typing indicator). 1 s: pehla token ya ek honest status ("Searching your orders..."). 10 s: isse lamba kaam ho toh step-wise progress, Stop button, ya background job + notification. Pura jawab 8 s le, par 1 s mein kuch dikhe toh responsive lagta hai.
:::

::: card
@q Streaming se kya ghatta hai aur kya nahi?
@a Perceived latency ghatti hai: user TTFT pe padhna shuru kar deta hai. Total (E2E) utna hi rehta hai, model tez nahi hota. Isliye jahan output code padhta hai (JSON extraction, classification, tool args) wahan streaming se UX ka fayda nahi; aur high-risk output pe stream hua text user padh chuka hota hai, toh holdback ya non-streaming.
:::

::: card
@q LLM latency ghataane ke main levers kaunse hain, kis number pe?
@a Output chhota (total ka sabse bada lever: decode = tokens × TPOT). Input chhota aur prefix caching (TTFT, prefill). Critical path se extra LLM calls hatao (query rewrite sirf jab zaroori). Kam reasoning effort (TTFT). Chhota/tez model ya router. Off-path steps parallel. Paas ka region, warm connections. Perceived ke liye streaming, status events, skeleton, optimistic UI. Har change ke baad quality eval.
:::

::: card
@q Latency budget table mein kya likhte ho aur critical path kyun?
@a Har step (auth, history, embed, search, rerank, model TTFT, decode) ka p95 target, dependencies, aur har step ka timeout + fallback (reranker slow → skip). Critical path sabse lamba dependent chain hai: parallelism sirf off-path steps chhupata hai; TTFT ghataane ke liye critical path ke steps hatane ya chhote karne padte hain. Plus "pehla status < 100 ms" aur "TTFT < 1 s" jaise user-facing targets.
:::

::: card
@q Vendor ke "fast" tiers se TTFT kyun nahi sudhar sakta?
@a Kuch fast modes output tokens/sec badhate hain, TTFT nahi (same model, faster inference config). Agar TTFT lamba prompt (prefill), queue, retrieval ya thinking ki wajah se hai, toh fast tier se kuch nahi badlega, sirf bill badhega. Pehle breakdown napo, phir wahi lever lo jo bottleneck pe kaam kare. Tiers ke naam aur rules vendor pe aur time ke saath badalte hain.
:::

::: card
@q Browser mein LLM stream kaise padhoge, `EventSource` kyun nahi?
@a `EventSource` sirf GET karta hai aur custom headers nahi bhej sakta, aur LLM chat ko POST body + auth chahiye. Isliye `fetch(url, { method: 'POST', signal })`, phir `response.body.getReader()`: bytes → `TextDecoder` (`stream: true`) → buffer se poori lines → blank line pe event dispatch. Backend apna simple format (status, delta, done, error) bhejta hai, vendor ke events nahi.
:::

::: card
@q `TextDecoder` mein `{ stream: true }` kyun zaroori hai?
@a UTF-8 mein ek character 1–4 bytes ka hota hai (`₹` teen bytes). Network chunk boundary character ke beech gir sakti hai. Har chunk alag decode karoge toh dono tukde invalid hoke `�` ban jaate hain. Stream mode adhoore bytes agle chunk tak rokta hai. `TextDecoderStream` + `pipeThrough` yahi karta hai. Bug non-ASCII text pe random jagah dikhta hai, isliye miss hota hai.
:::

::: card
@q Streaming chat hook ki state kaise model karoge?
@a Ek `status`: idle → submitted → streaming → done / stopped / error, booleans nahi (impossible combinations bante hain). Har request ka apna `AbortController` ref mein; purani request ke late updates ignore. Abort = `stopped`, error nahi, kabhi auto-retry nahi. `done` event ke bina stream band = interrupted/error; `done` aate hi turn khatam (ref saaf), taaki baad ka Stop use `stopped` na bana de. Error event ya kharab JSON pe body `cancel()` karo, warna server generate karta rehta hai. Partial text rakho aur label karo. Unmount pe abort, jab tak product background completion na chahe.
:::

::: card
@q Streaming text har token pe render karna kyun problem hai, aur fix kya hai?
@a Deltas alag network reads mein aate hain, toh React ka automatic batching har delta ko alag render banata hai. Har render markdown parse + highlight karta hai aur jawab lamba hone pe kaam O(n²) ho jaata hai. Fix: deltas ref mein jama karke `requestAnimationFrame` pe ek frame mein ek update; finished markdown blocks `memo` karke ek baar render; sirf aakhri block dobara. Ya `useDeferredValue` + memo child.
:::

::: card
@q Adhoora markdown stream mein kya problems deta hai?
@a Khula code fence poore code ko paragraph jaisa dikhata hai aur fence band hote hi layout kood-ta hai; khula bold/inline code baaki text ko format kar deta hai; aadha link galat URL pe clickable ban jaata hai. Fix: render se pehle temporary repair (fence/backtick/bold band karo, aadha link roko), asli text nahi badalna. Aur model ka HTML untrusted hai: markdown → HTML ke baad sanitize.
:::

::: card
@q Streaming answer pe auto-scroll aur accessibility kaise handle karoge?
@a Follow tabhi jab user bottom ke paas ho (threshold); user upar scroll kare toh ruko aur "Jump to latest" dikhao; scroll layout effect mein taaki jump na dikhe. Accessibility: answer pe har token wala `aria-live` nahi (screen reader har token bolega); streaming ke dauraan `aria-busy`, completion ya sentence-level updates alag chhote live region se. Stop button keyboard se reachable.
:::

::: card
@q Stop button se vendor ki generation tak cancel kaise pahunchata hai?
@a Browser `AbortController.abort()` → connection close → proxy aage pahunchaye (buffering band) → backend disconnect pakde (WebFlux cancel, `req.signal`, servlet mein write failure) → upstream vendor stream `close()` / subscription cancel / LangChain4j callback mein `streamingHandle().cancel()` → vendor generation roke. Har hop pe toot sakta hai: abort ko retry samajhna, proxy buffering, backend ka client ko na dekhna. Decoupled worker design mein explicit cancel endpoint + flag.
:::

::: card
@q Cancelled stream ka bill kaise sochoge?
@a Vendors ne officially document nahi kiya (sheet pe UNCERTAIN). Safe assumption: input poora bill, output utna jitna vendor ne cancel pahunchne tak banaya, reasoning tokens samet. Cancelled stream pe final usage event aksar nahi aata, toh `message_start` ka input + padhe gaye deltas se estimate log karo aur usage/cost API ya invoice se reconcile karo. Cancel jitna jaldi upstream pahunche, utna kam waste.
:::

::: card
@q Thinking ke dauraan user ne Stop dabaya. Backend ko disconnect der se kyun pata chal sakta hai?
@a Kai server setups client ka disconnect sirf tab pakadte hain jab agla write fail ho. Thinking ya lambe tool call ke dauraan backend browser ko kuch likhta hi nahi, toh disconnect pehle text token tak chhupa rehta hai aur vendor tab tak tokens (bill) banata rehta hai. Fix: disconnect callback / cancel signal use karo, aur har kuch second pe heartbeat ya status event likho, jo progress bhi dikhata hai.
:::

::: card
@q Streaming relay ke production gotchas kya hain?
@a Proxy buffering band (`X-Accel-Buffering: no` / `proxy_buffering off`), warna sab end mein ek saath. Har ~15 s heartbeat comment taaki idle connection na kate; LB idle timeout usse bada. Compression chunks buffer kar sakta hai. Har delta turant flush. Upstream pe first-token, idle aur total timeouts. End, error aur cancel teeno pe message status aur usage save. Apna event format, vendor ka nahi.
:::

::: card
@q Partial JSON stream ko UI mein kaise dikhaoge?
@a Partial parser prefix ko jitna ho sake parse kare: strings adhoori dikha sakte ho, numbers aur `true/false/null` sirf delimiter ke baad (5 aage 50 ban sakta hai), aadha key chhodo, khule brackets band karke snapshot. Field final tab jab uski value band ho. Business logic sirf poore JSON pe, schema validation ke baad. Lists ke liye NDJSON (ek line ek object) aur bhi simple hai.
:::

::: card
@q Streaming aur resumable streams mein Stop ka kya rishta hai?
@a Resume (`Last-Event-ID`) ke liye generation ko connection se decouple karna padta hai: worker buffer mein likhta hai, client kabhi bhi reconnect kare. Tab client ka disconnect generation nahi rokta, isliye Stop ek explicit cancel request/flag chahiye. Kuch libraries mein abort aur resumption saath kaam nahi karte. Product decide kare: disconnect pe jawab background mein poora ho (history mein mile) ya bill bachane ke liye cancel.
:::

::: quiz
@q Ek reasoning model pe dashboard dikhata hai "first byte p95 = 150 ms", par users "slow" bolte hain. Sabse sahi metric kya hai?
@options
- First byte hi sahi hai, users galat hain
- TTFT pehle visible text delta pe napo, aur reasoning requests ka TTFT alag series mein dekho
- Sirf average E2E dekho
- Tokens per second hi napo, TTFT bekaar hai
@answer 2
@explain Headers aur `message_start` thinking se pehle aa jaate hain, toh first byte reasoning ka wait chhupata hai. User ko text dikhne ka time hi uska experience hai. Average E2E tail aur pehle-token ka wait dono chhupata hai, aur tokens/sec decode speed hai, wait nahi.
:::

::: quiz
@q Ek stream ke 101 tokens: pehla 400 ms pe, aakhri 2,400 ms pe. TPOT kitna hai?
@options
- 24 ms
- 23.8 ms
- 20 ms
- 2,000 ms
@answer 3
@explain TPOT = (last − first) / (tokens − 1) = (2,400 − 400) / 100 = 20 ms, yaani 50 tokens/s. 2,400 / 101 ≈ 23.8 mein TTFT bhi ghus gaya; 24 bhi isi galti ka round number hai; 2,000 ms poora decode time hai, per token nahi.
:::

::: quiz
@q RAG pipeline: rewrite (400 ms) → embed (50) → vector search (60) → rerank (150), aur BM25 (40) rewrite ke baad vector search ke saath parallel. TTFT ghataane ke liye sabse asardaar badlaav?
@options
- BM25 ko embed ke saath bhi parallel kar do
- Self-contained sawaalon pe query rewrite hata do (critical path se 400 ms)
- Rerank ke baad ek aur LLM call jodo jo chunks summarise kare
- Load history ko rewrite se pehle sequential kar do
@answer 2
@explain BM25 already critical path se bahar hai, use aur parallel karne se kuch nahi bachta. Rewrite critical path pe sabse bada step hai, hatane se seedha 400 ms. Extra summarise call critical path pe naya time jodti hai, aur history ko sequential karna ulta time badhata hai.
:::

::: quiz
@q Hook ka `catch` har error pe exponential backoff ke saath retry karta hai. User Stop dabata hai. Kya hoga?
@options
- Kuch nahi, abort catch mein aata hi nahi
- Stream ruk jaayegi aur status `stopped` ho jaayega
- Browser automatically vendor ka bill cancel kar dega
- Abort bhi catch mein aata hai, toh hook nayi request bhej dega: user ne roka, app ne naya jawab aur naya bill shuru kiya
@answer 4
@explain Abort se fetch aur body reader `AbortError` ke saath reject hote hain, toh generic catch use retry kar deta hai. Fix: `signal.aborted` check karke status `stopped`, kabhi retry nahi. `stopped` tabhi hota jab code abort ko alag pehchanta, aur billing browser decide nahi karta.
:::

::: quiz
@q Hindi jawabon mein kabhi-kabhi random jagah `�` dikhte hain, English mein kabhi nahi. Sabse likely wajah?
@options
- Har network chunk alag `TextDecoder().decode()` se decode ho raha hai, toh chunk boundary pe kata multi-byte character toot-ta hai
- Model Hindi galat generate karta hai
- SSE Hindi support nahi karta
- JSON.parse Unicode nahi samajhta
@answer 1
@explain Multi-byte UTF-8 character do chunks mein bat sakta hai; alag-alag decode karne pe dono tukde invalid. Ek decoder `{ stream: true }` ke saath ya `TextDecoderStream` use karo. SSE aur JSON UTF-8/Unicode theek handle karte hain, aur model ka text sahi hai, galti decode mein hai.
:::

::: quiz
@q 2,000-token jawab pe page laggy hota hai. Har delta pe `setState` hota hai aur har render poora markdown parse karta hai. Sabse achha fix?
@options
- Streaming band kar do
- Har delta pe `flushSync` lagao
- Deltas ref mein jama karke frame mein ek baar update, aur finished markdown blocks memo karke sirf tail dobara render
- `key` ko har render pe random kar do
@answer 3
@explain Kaam har token ke saath poore text pe ho raha hai (O(n²)). Frame-level batching renders ghatata hai aur block memo har render ka kaam. Streaming band karna perceived latency kharab karta hai, `flushSync` aur zyada sync renders karwata hai, aur random key har baar poora subtree remount karti hai.
:::

::: quiz
@q Plain servlet backend client ka disconnect sirf agle write ke fail hone pe pakadta hai. User ne reasoning model ke thinking phase (6 s) mein Stop dabaya. Kya hoga, aur sabse sasta fix?
@options
- Vendor turant rukega, kuch nahi karna
- Thinking ke dauraan koi write nahi hota, toh disconnect pehle text token tak nahi pakda jaata aur vendor tokens banata rehta hai; har kuch second pe heartbeat/status event likho
- Thinking tokens bill nahi hote, toh farak nahi padta
- Client side pe retry badha do
@answer 2
@explain Write-based detection ko ek write chahiye. Heartbeat ya status events disconnect jaldi pakadte hain aur user ko progress bhi dikhate hain; behtar hai disconnect callback ho toh woh. Thinking tokens output mein bill hote hain, aur retry badhane se waste aur badhta hai.
:::

::: quiz
@q Cancelled stream ke billing ke baare mein sabse safe engineering assumption kya hai?
@options
- Cancel kiya toh kuch bill nahi hota
- Hamesha poora `max_tokens` bill hota hai
- Sirf jo tokens user ko dikhe wahi bill hote hain
- Input poora, aur output utna jitna vendor ne cancel pahunchne tak banaya; last usage record karke invoice se reconcile karo
@answer 4
@explain Vendors ne ise clearly document nahi kiya, toh "free" ya "poora max_tokens" dono maan lena risky hai. Vendor screen nahi dekhta, toh "jo dikhe wahi bill" bhi galat: tokens cancel pahunchne tak bante rehte hain. Isliye cancel jaldi propagate karo, partial usage log karo aur reconcile karo.
:::

::: quiz
@q Partial JSON prefix `{"title":"Refund","eta_days":5` aaya hai. Best-effort snapshot mein kya dikhana chahiye?
@options
- `{"title":"Refund"}`: `5` abhi final nahi, `50` ban sakta hai
- `{"title":"Refund","eta_days":5}`: jo aaya woh dikhao
- Kuch nahi, JSON invalid hai
- `{"title":"Refund","eta_days":null}`
@answer 1
@explain Number ke baad delimiter (`,` ya `}`) aaye bina woh final nahi: aage digits aa sakte hain. String band ho chuki hai toh `title` dikha sakte ho. Kuch na dikhana streaming ka fayda kho deta hai, aur `null` ek galat value dikhata hai jo model ne kabhi nahi bheji.
:::

::: quiz
@q TTFT 3 s hai, breakdown mein 2.4 s prefill (25k-token RAG prompt). Team ek premium tier lena chahti hai jo "up to 2.5x output tokens per second" deta hai. Kya kahoge?
@options
- Le lo, TTFT 2.5x kam ho jaayega
- Tier se pehle region badlo
- Ye tier decode speed badhata hai, prefill/TTFT nahi; pehle prompt chhota karo, chunks kam/better karo, stable prefix pe prompt caching
- Streaming band karke dekho
@answer 3
@explain Output tokens/sec decode ka number hai; TTFT yahan prefill se aa raha hai. Prompt length aur prefix caching TTFT pe seedha kaam karte hain. Region network ka chhota hissa badlega, prefill ka nahi, aur streaming band karna perceived latency aur kharab karega.
:::
