# Choosing a model: cost, latency, quality

[aie-01](#/topic/aie-01) mein dekha ki LLM tokens mein sochta, bill karta aur limit lagata hai, aur [aie-02](#/topic/aie-02) mein ki sampling aur reasoning se behaviour kaise badalta hai. Ab engineering ka sabse common design sawaal: **kaunsa model?** Interview mein ye seedha bhi aata hai ("is feature ke liye kaunsa model lagaoge, aur kyun?") aur design round ke andar bhi ("2M requests/month pe ye kitne ka padega?", "p95 latency kitni hogi?", "self-host kyun nahi kiya?"). Jawab kabhi "jo sabse achha hai" nahi hota. Is chapter mein: model ki categories aur unme asal farak, cost / latency / quality ka triangle, **cost maths** (per request, per month, output length, caching, batch) aur **latency maths** (TTFT, throughput, p50 vs p95) runnable demos ke saath, **routing aur cascades** (chhota model pehle, zaroorat pe bada), open-weight self-hosting ka break-even, **benchmarks kyun dhoka dete hain** aur uska ilaaj (apna chhota eval set), ek decision checklist, aur ek poora worked interview answer. API ke andar ki details (`usage`, caching fields, batch API) [aie-05](#/topic/aie-05) mein hain; asli eval pipelines [aie-15](#/topic/aie-15) mein. Saare demos fake models aur illustrative prices pe chalte hain; asli naam aur daam sirf dated note boxes mein.

## Model ke type: kya kharid rahe ho

### Chaar categories

| Category | Kya hai | Kab |
|---|---|---|
| **Frontier** | Har vendor ka sabse capable model: mushkil reasoning, lamba code, agents | Quality sabse upar ho, volume kam ya value per request zyada |
| **Small / fast** | Usi family ka sasta, tez model; aksar frontier se kai guna sasta | High volume, simple kaam: classification, extraction, routing, short answers |
| **Open-weight** | Weights download ho sakte hain: khud host karo ya kisi inference provider pe | Data control, fine-tuning, steady high volume, offline/edge, vendor lock-in se bachna |
| **Specialised** | Embedding, reranking, speech-to-text, text-to-speech, moderation models | Ye chat models nahi hain; RAG ([aie-04](#/topic/aie-04), [aie-10](#/topic/aie-10)), voice, safety pipelines ke parts |

Beech mein "mid" tier bhi hota hai (frontier se thoda kam capable, kaafi sasta), aur aajkal har tier pe **reasoning / effort** ka knob bhi ([aie-02](#/topic/aie-02)): ek hi model ko kam ya zyada sochne do, aur quality, latency, cost teeno saath badlo.

### Specialised models: chat model har kaam ke liye nahi

Ek LLM product mein aksar chat model ke saath chhote specialised models bhi hote hain, aur unka choice bhi isi tarah hota hai (quality on your data, cost, latency):

| Model type | Kaam | Kahan aata hai |
|---|---|---|
| Embedding | Text → vector, similarity ke liye | Semantic search, RAG retrieval, dedupe ([aie-04](#/topic/aie-04)) |
| Reranker | Query + candidate documents → relevance score | RAG mein top-50 se top-5 chunna ([aie-10](#/topic/aie-10)) |
| Speech-to-text / text-to-speech | Audio ↔ text | Voice agents, call-centre analytics |
| Moderation / safety classifier | Content policy check | Input/output guardrails ([aie-18](#/topic/aie-18)) |
| Small classifier (fine-tuned ya classic ML) | Ek fixed label set | Kabhi-kabhi LLM se sasta aur tez, jab labels stable hon aur data bahut ho |

Interview point: "har step pe LLM" zaroori nahi. Ek fine-tuned chhota classifier ya ek embedding + nearest-neighbour lookup kai kaamon mein LLM call se sasta, tez aur zyada predictable hota hai.

### Asal mein kya farak padta hai

Sirf "smart kitna hai" nahi. Model chunte waqt ye columns dekho:

| Dimension | Sawaal |
|---|---|
| Quality on *your* task | Tumhare data pe, tumhare format mein kitna sahi? (Benchmark nahi, neeche) |
| Price | Input aur output per million tokens, cache read/write, batch discount |
| Speed | Time to first token, output tokens/sec, aur load pe tail latency |
| Context window aur max output | Kitna input ek saath, kitna lamba jawab |
| Modalities | Image, PDF, audio input? ([aie-02](#/topic/aie-02)) |
| Features | Structured output, tool calling, prompt caching, batch, streaming |
| Rate limits | Tumhare tier pe RPM / tokens per minute kitne ([aie-05](#/topic/aie-05)) |
| Data aur compliance | Data kahan process hota hai (region / residency), retention, training pe use hota hai ya nahi, enterprise terms |
| Licence (open-weight) | Commercial use allowed? Shartein? |
| Lifecycle | Kab deprecate hoga, version pin ho sakta hai? |

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2, D3), per million tokens, input / output:
- **Anthropic**: `claude-fable-5-2` $8 / $40, `claude-opus-5-5` $4 / $20, `claude-sonnet-5-5` $2 / $10, `claude-haiku-5-5` $0.10 / $0.50 (100K tokens tak ke prompts; usse upar $0.50 / $2.50). Sab 1M context, 128K max output. Batch 50% off. Mythos models limited availability.
- **OpenAI**: `gpt-6.3-astra` (flagship) $8 / $40, `gpt-6.2-sol` $2 / $10, `gpt-6.1-terra` $1 / $5, `gpt-6-luna` (most efficient) $0.10 / $0.50. Sab 1.05M context, 128K max output; 272K input tokens se upar "Long" rates (input lagbhag 2x; Astra pe poori request). Batch 50% off.
- **Google**: `gemini-4-carbon` $4 / $20 (strongest), `gemini-4-neon` $3 / $15, `gemini-4-hydrogen` $1.50 / $7.50 (free tier bhi). 1M context. `gemini-4-argon` deprecated: 15 Dec 2026 se existing projects Carbon pe route. Batch 50% off.

Spread dekho: ek hi vendor ke andar sabse sasta aur sabse mehenga model input pe ~80x alag hai. Ye numbers har kuch mahine badalte hain; decision ka *tareeka* nahi badalta.
:::

### Context window: bada hamesha behtar nahi

Aaj kai models ka context window bahut bada hai, toh lagta hai "sab kuch daal do, model khud dhoondh lega". Teen wajah se ye default nahi hona chahiye:

- **Cost aur latency input ke saath badhte hain**: har request mein 200k tokens bhejoge toh har request ka input bill aur prefill time bhi utna. Kuch vendors ek limit ke upar "long context" ka alag, mehenga rate bhi lagate hain.
- **Quality bhi girti hai**: models lambe context ke beech mein rakhi information ko kam achhi tarah use karte hain, aur bahut lamba input khud ek distraction hai ([aie-07](#/topic/aie-07) mein "lost in the middle" aur "context rot").
- **Max output alag limit hai**: input window 1M ho sakta hai par ek jawab ki max length kaafi chhoti. Lambi report chahiye toh sections mein generate karo.

Model choice ke liye sawaal "kitna bada window?" nahi, "mere task ka typical aur worst-case input kitna hai, aur kya retrieval ([aie-09](#/topic/aie-09)) se use chhota kar sakta hoon?" hai.

### Data, privacy aur compliance

Enterprise interviews mein ye column aksar quality se pehle aata hai:

| Sawaal | Kyun matter karta hai |
|---|---|
| Data kis region mein process hota hai? | Data residency laws, customer contracts (jaise "EU data EU mein") |
| Vendor prompts/outputs kitne din rakhta hai, training pe use karta hai? | PII, trade secrets; enterprise terms aur retention settings check karo |
| Same model kisi cloud provider ke through mil sakta hai? | Existing cloud contract, VPC networking, billing, compliance certifications ek jagah |
| PII model tak jaana zaroori hai? | Aksar redaction/pseudonymisation pehle ho sakta hai ([aie-18](#/topic/aie-18)) |
| Audit: kaunsa prompt, kaunsa model version, kab? | Regulated domains mein har decision trace karna padta hai ([aie-19](#/topic/aie-19)) |

Agar inme se koi hard constraint hai ("data hamare network se bahar nahi jaayega"), toh shortlist wahin chhoti ho jaati hai: open-weight self-host, ya cloud provider ke private endpoint pe model. Pehle constraints, phir quality.

## Cost, latency, quality: triangle

Teeno ek saath maximum nahi milte. Bada model = zyada quality, zyada cost, zyada latency. Chhota = ulta. Reasoning effort badhao toh quality upar, cost aur latency bhi upar. Isliye sawaal hamesha **task se shuru** hota hai:

| Task | Sabse zyada kya matter karta hai | Typical pick |
|---|---|---|
| 2M tickets/month classify karna | Cost (volume), phir quality bar | Small model + cascade |
| Chat UI pe live jawab | Latency (TTFT, streaming), phir quality | Mid ya small, streaming |
| Contract ka risk analysis | Quality (galti mehengi), latency kam matter | Frontier, reasoning on |
| Coding agent | Quality + lamba context + tool calling | Frontier |
| Raat ko 5 lakh product descriptions rewrite | Cost; latency bilkul nahi | Small/mid via batch API |
| On-device / air-gapped | Data control | Open-weight, chhota |

Kaam ka tareeka: (1) **quality bar** define karo (jaise "90% tickets sahi category, P1 kabhi miss nahi"), (2) **latency SLO** (jaise "p95 < 2 s first token"), (3) jo models dono pass karein unme **sabse sasta** chuno. "Best model" ki jagah "sabse sasta model jo bar clear kare".

### Quality ka matlab: ek number nahi

"Model A achha hai" bolne se pehle poochho: kis cheez mein? Ek LLM feature ki quality kai dimensions ka jod hai, aur alag models alag dimensions pe jeet-te hain:

| Dimension | Example check |
|---|---|
| Task accuracy | Category sahi? Extracted amount sahi? |
| Format adherence | JSON schema-valid? Enum ke andar? ([aie-05](#/topic/aie-05)) |
| Instruction following | "Max 3 sentences", "sirf context se jawab do" maana? |
| Groundedness | Jawab diye gaye documents se supported hai, ya hallucination? |
| Refusals | Galat jagah mana to nahi kiya (over-refusal)? |
| Language aur tone | Hinglish/regional input samjha? Brand ki tone mein? |
| Robustness | Typos, lamba input, ajeeb formatting pe bhi theek? |

Aur **slices** pe dekho, sirf overall pe nahi: overall 92% ho sakta hai jabki "account takeover" tickets pe 60%, jo sabse mehenga slice hai. Isliye eval set mein critical slices ke enough examples rakho aur unke liye alag bar ("P1 recall ≥ 99%").

## Cost maths

### Per request se per month tak

Formula seedha hai, aur [hld-07](#/topic/hld-07) ka back-of-the-envelope style yahan bhi chalta hai:

```text
cost per request = input_tokens x input_price + output_tokens x output_price   (prices per token)
cost per month   = cost per request x requests per day x 30
```

Neeche ek feature hai: "is order ka status summarise karo". 1,500 token ka system prompt (rules, format) + 500 token order data input, ~300 token output, 50,000 requests/day. Prices illustrative hain (frontier $6 / $30, mid $3 / $15, small $0.20 / $1.00 per million).

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices, see the note box for current ones (USD per million tokens)
    record Tier(String name, BigDecimal inPerMTok, BigDecimal outPerMTok) {}
    static final List<Tier> TIERS = List.of(
            new Tier("frontier", new BigDecimal("6.00"), new BigDecimal("30.00")),
            new Tier("mid", new BigDecimal("3.00"), new BigDecimal("15.00")),
            new Tier("small", new BigDecimal("0.20"), new BigDecimal("1.00")));
    static final BigDecimal CACHE_READ = new BigDecimal("0.10");   // illustrative multiplier on input price
    static final BigDecimal BATCH = new BigDecimal("0.50");        // illustrative batch discount
    static final BigDecimal M = new BigDecimal(1_000_000);
    static final long PER_DAY = 50_000, DAYS = 30;

    static BigDecimal cost(Tier t, long uncachedIn, long cachedIn, long out) {
        return t.inPerMTok().multiply(BigDecimal.valueOf(uncachedIn))
                .add(t.inPerMTok().multiply(CACHE_READ).multiply(BigDecimal.valueOf(cachedIn)))
                .add(t.outPerMTok().multiply(BigDecimal.valueOf(out)))
                .divide(M, 10, RoundingMode.HALF_UP);
    }

    static void row(String label, BigDecimal perRequest) {
        BigDecimal month = perRequest.multiply(BigDecimal.valueOf(PER_DAY * DAYS));
        System.out.printf(Locale.ROOT, "%-34s $%s per request   $%,12.2f per month%n", label,
                perRequest.setScale(6, RoundingMode.HALF_UP), month.setScale(2, RoundingMode.HALF_UP));
    }

    public static void main(String[] args) {
        // Feature: "summarise this order's status" - 1,500-token system prompt + 500 tokens of order data in,
        // ~300 tokens out, 50,000 requests a day.
        long system = 1_500, data = 500, out = 300;
        System.out.println("1) Same feature, three tiers (no caching):");
        for (Tier t : TIERS) row("   " + t.name(), cost(t, system + data, 0, out));

        Tier mid = TIERS.get(1);
        System.out.println("2) Output length matters (mid tier):");
        BigDecimal in = cost(mid, system + data, 0, 0);
        BigDecimal outCost = cost(mid, 0, 0, out);
        System.out.println("   input share of the bill: " + in.multiply(BigDecimal.valueOf(100))
                .divide(in.add(outCost), 1, RoundingMode.HALF_UP) + "%  (2,000 in vs 300 out)");
        row("   300 output tokens", cost(mid, system + data, 0, 300));
        row("   900 output tokens (chatty)", cost(mid, system + data, 0, 900));
        row("   120 output tokens (\"be brief\")", cost(mid, system + data, 0, 120));

        System.out.println("3) Cache the 1,500-token system prompt (mid tier, cache always warm):");
        row("   with cache reads", cost(mid, data, system, out));

        System.out.println("4) Nobody waits for it? Batch API (mid tier):");
        row("   batch, no cache", cost(mid, system + data, 0, out).multiply(BATCH));
    }
}
```

```output
1) Same feature, three tiers (no caching):
   frontier                        $0.021000 per request   $   31,500.00 per month
   mid                             $0.010500 per request   $   15,750.00 per month
   small                           $0.000700 per request   $    1,050.00 per month
2) Output length matters (mid tier):
   input share of the bill: 57.1%  (2,000 in vs 300 out)
   300 output tokens               $0.010500 per request   $   15,750.00 per month
   900 output tokens (chatty)      $0.019500 per request   $   29,250.00 per month
   120 output tokens ("be brief")  $0.007800 per request   $   11,700.00 per month
3) Cache the 1,500-token system prompt (mid tier, cache always warm):
   with cache reads                $0.006450 per request   $    9,675.00 per month
4) Nobody waits for it? Batch API (mid tier):
   batch, no cache                 $0.005250 per request   $    7,875.00 per month
```

Output padho:

- **Tier ka farak sabse bada lever hai**: same feature frontier pe $31,500/month, small pe $1,050. 30x. Agar small model quality bar clear karta hai, toh baaki optimisations iske saamne chhoti hain.
- **Output mehenga hai**: yahan output token input se 5x mehenga hai. 2,000 input tokens bill ka 57% hain, aur sirf 300 output tokens baaki 43%. Chatty model (900 tokens) bill ko lagbhag double kar deta hai; "be brief, max 3 sentences" aur chhota `max_tokens` 26% bachata hai. Output length prompt engineering se control hoti hai ([aie-06](#/topic/aie-06)).
- **Caching**: har request mein same 1,500-token prefix hai. Cache read 0.1x pe padha toh $15,750 se $9,675. Shart: prefix byte-for-byte same aur cache warm (traffic itna ho ki TTL ke andar repeat ho). Cache writes ka extra cost aur hit rate [aie-07](#/topic/aie-07) mein.
- **Batch**: koi turant jawab ka intezaar nahi kar raha (nightly reports, backfills) toh batch API pe aadha. Caching aur batch saath bhi lag sakte hain jahan vendor allow kare.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2): wahi feature (2,000 in, 300 out, 50k/day) asli prices pe, bina caching: `claude-haiku-5-5` ($0.10 / $0.50): 2,000×0.10 + 300×0.50 = 350 per million = $0.00035/request ≈ **$525/month**. `gpt-6.3-astra` ($8 / $40): 2,000×8 + 300×40 = 28,000 per million = $0.028/request ≈ **$42,000/month**. Same kaam, 80x farak: isliye "kaunsa model" pehla cost decision hai.
:::

### Chhupe hue costs

Per-call price ke alawa bill mein ye bhi aata hai, aur interview mein inhe bolna maturity dikhata hai:

- **Thinking tokens** output mein bill hote hain ([aie-02](#/topic/aie-02)): reasoning on karne se ek chhota jawab bhi hazaaron output tokens ka ho sakta hai.
- **Retries**: structured-output validation fail, 529 overloaded, timeouts ([aie-05](#/topic/aie-05)). 5% retry rate = 5% zyada bill.
- **Extra calls per task**: RAG mein embedding + rerank + generation; agents mein ek task = 10–50 calls ([aie-12](#/topic/aie-12)); guardrail/moderation calls.
- **Evals**: har prompt change pe eval set chalana bhi calls hain.
- **Tokenizer**: alag models same text ko alag tokens mein todte hain, toh "per token sasta" model per *request* mehenga ho sakta hai. Price sheet nahi, **apne prompts pe measured tokens** se compare karo.

Isliye metric "cost per call" nahi, **"cost per successful task"** rakho: total spend / kitne kaam sahi hue.

Neeche do candidates hain. A per token 20% sasta hai, par usi prompt ko uska tokenizer 25% zyada tokens mein todta hai, woh zyada bolta hai, aur uske 12% jawab validation fail karke dobara bhejne padte hain. Numbers illustrative hain; asli mein ye sab tumhare eval set pe measure hote hain:

```java run
import java.util.*;

public class Main {
    // illustrative prices and behaviour, measured on an eval set in real life
    record Candidate(String name, double inPerMTok, double outPerMTok,
                     int inputTokens,       // same prompt, counted with THIS model's tokenizer
                     int outputTokens,      // how verbose it is on this task
                     double retryRate,      // share of calls that fail validation and are re-sent
                     double successRate) {} // share of tasks correct after retries

    public static void main(String[] args) {
        int tasks = 1_000;
        List<Candidate> cs = List.of(
                new Candidate("A (cheaper per token)", 0.80, 4.00, 2_500, 450, 0.12, 0.88),
                new Candidate("B (pricier per token)", 1.00, 5.00, 2_000, 250, 0.03, 0.95));

        System.out.println("model                  $/call    calls  spend    correct  $/correct task");
        for (Candidate c : cs) {
            double perCall = (c.inputTokens() * c.inPerMTok() + c.outputTokens() * c.outPerMTok()) / 1e6;
            double calls = tasks * (1 + c.retryRate());
            double spend = calls * perCall;
            double correct = tasks * c.successRate();
            System.out.printf(Locale.ROOT, "%-22s %.5f  %5.0f  $%.3f  %5.0f    $%.6f%n",
                    c.name(), perCall, calls, spend, correct, spend / correct);
        }
    }
}
```

```output
model                  $/call    calls  spend    correct  $/correct task
A (cheaper per token)  0.00380   1120  $4.256    880    $0.004836
B (pricier per token)  0.00325   1030  $3.347    950    $0.003524
```

Price sheet A ko jitata, par **A ki per-call cost hi zyada hai** ($0.0038 vs $0.00325): 25% zyada input tokens aur 450 vs 250 output tokens ne 20% saste rate ko kha liya. Upar se 12% retries aur kam success rate: ek sahi task A pe $0.0048, B pe $0.0035, yaani A 37% mehenga. Isliye model compare karte waqt teen numbers apne data pe napo: tokens per request (us model ke tokenizer se), retry/validation-fail rate, aur success rate.

## Latency maths

### TTFT + output / speed

Ek LLM call ki latency ka simple model ([aie-01](#/topic/aie-01) ka prefill vs decode):

```text
total latency  ~= TTFT + thinking_tokens / tokens_per_sec + output_tokens / tokens_per_sec
```

TTFT (time to first token) mein network, queueing aur prefill (poora input padhna) aata hai; uske baad tokens ek steady rate pe aate hain. Neeche illustrative profiles (kisi asli model ka measurement nahi), plus ek endpoint ke 20 canned latencies se percentiles:

```java run
import java.util.*;

public class Main {
    // illustrative speeds, not measurements of any real model
    record Profile(String name, int ttftMs, int tokensPerSec, int hiddenThinkingTokens) {}

    static long latencyMs(Profile p, int outputTokens) {
        // thinking tokens are generated (at the same speed) before the first visible token
        long thinkingMs = p.hiddenThinkingTokens() * 1000L / p.tokensPerSec();
        return p.ttftMs() + thinkingMs + outputTokens * 1000L / p.tokensPerSec();
    }

    static long firstVisibleMs(Profile p) {
        return p.ttftMs() + p.hiddenThinkingTokens() * 1000L / p.tokensPerSec();
    }

    static long percentile(List<Long> sorted, int pct) {          // nearest-rank method
        int rank = (int) Math.ceil(pct / 100.0 * sorted.size());
        return sorted.get(Math.max(0, rank - 1));
    }

    public static void main(String[] args) {
        List<Profile> ps = List.of(
                new Profile("frontier", 1_200, 60, 0),
                new Profile("frontier+thinking", 1_200, 60, 600),
                new Profile("mid", 700, 90, 0),
                new Profile("small", 350, 180, 0));

        System.out.println("model               first visible token | total for  50 / 300 / 1000 output tokens");
        for (Profile p : ps) {
            System.out.printf("%-19s %10d ms         | %6d / %6d / %6d ms%n", p.name(), firstVisibleMs(p),
                    latencyMs(p, 50), latencyMs(p, 300), latencyMs(p, 1_000));
        }

        // 20 canned latencies (ms) of one endpoint: most calls are quick, a few are slow
        List<Long> samples = new ArrayList<>(List.of(
                1_850L, 1_920L, 2_010L, 1_780L, 2_100L, 1_950L, 2_040L, 1_890L, 2_200L, 1_990L,
                2_060L, 1_930L, 2_150L, 1_870L, 2_020L, 6_400L, 1_960L, 2_080L, 9_800L, 2_000L));
        double mean = samples.stream().mapToLong(Long::longValue).average().orElse(0);
        Collections.sort(samples);
        System.out.println();
        System.out.printf(Locale.ROOT, "mean %.0f ms, p50 %d ms, p95 %d ms, p99 %d ms, max %d ms%n", mean,
                percentile(samples, 50), percentile(samples, 95), percentile(samples, 99), samples.get(samples.size() - 1));
        long withinSla = samples.stream().filter(ms -> ms <= 3_000).count();
        System.out.println("calls within a 3 s SLA: " + withinSla + "/" + samples.size());
    }
}
```

```output
model               first visible token | total for  50 / 300 / 1000 output tokens
frontier                  1200 ms         |   2033 /   6200 /  17866 ms
frontier+thinking        11200 ms         |  12033 /  16200 /  27866 ms
mid                        700 ms         |   1255 /   4033 /  11811 ms
small                      350 ms         |    627 /   2016 /   5905 ms

mean 2600 ms, p50 2000 ms, p95 6400 ms, p99 9800 ms, max 9800 ms
calls within a 3 s SLA: 18/20
```

Kya dikha:

- **Output length latency pe haavi hai**: frontier pe 50 tokens 2 s, 1,000 tokens ~18 s. Same model, same prompt. Latency kam karni ho toh pehla sawaal: "kya jawab chhota ho sakta hai?"
- **Thinking ka asar**: 600 hidden thinking tokens se pehla *dikhne wala* token 1.2 s se 11.2 s pe chala gaya. Chat UI pe ye "app hang ho gaya" jaisa lagta hai; isliye user-facing paths pe effort kam, ya thinking ke dauraan progress dikhao.
- **Small model sirf sasta nahi, tez bhi**: 1,000 tokens 5.9 s vs frontier 17.9 s.
- **Average jhooth bolta hai**: mean 2,600 ms lagta hai "theek hai", par median 2,000 ms hai aur p95 6,400 ms. Do slow calls (6.4 s, 9.8 s) ne mean ko kheencha. SLO **percentile** pe likho (p95/p99), mean pe nahi. Aur 20 samples pe p99 = max: tail napne ke liye bahut saare samples chahiye ([hld-22](#/topic/hld-22)).

### Latency ke levers

| Lever | Kya badalta hai |
|---|---|
| Streaming ([aie-05](#/topic/aie-05)) | Total same, par user pehla token ~TTFT pe dekhta hai: perceived latency bahut kam |
| Chhota output | Decode time seedha kam |
| Chhota / tez model | TTFT aur tokens/sec dono behtar |
| Kam reasoning effort | Hidden thinking time kam |
| Chhota input / prompt caching | Prefill kam; cached prefix ka kaam dobara nahi hota |
| Parallel calls | Independent sub-tasks ek saath (jaise 3 documents alag-alag summarise) |
| Region | User aur endpoint paas ho toh network RTT kam |

### Capacity: concurrency aur rate limits

Latency sirf user experience nahi, capacity bhi hai. **Little's law**: system mein ek waqt pe requests = arrival rate × har request ka time. 4 requests/sec aur 2 s latency = ~8 requests in flight; 12 s latency = ~48. Ye number tumhare HTTP connection pool, thread pool (ya virtual threads), aur vendor ke concurrency limits ko size karta hai. Slow model = zyada in-flight = zyada memory aur connections, same traffic pe.

Aur rate limits ([aie-05](#/topic/aie-05)) requests ke saath tokens per minute mein bhi hote hain. Neeche ek illustrative account tier (1,000 RPM, 400k input tokens/min, 80k output tokens/min) pe 4 req/s ka peak:

```java run
import java.util.*;

public class Main {
    // illustrative limits for one account tier, see the note box for how real limits work
    static final long RPM_LIMIT = 1_000, ITPM_LIMIT = 400_000, OTPM_LIMIT = 80_000;

    record Option(String name, double p95LatencySec, long inputTokens, long uncachedInputTokens, long outputTokens) {}

    static String pct(double used, long limit) { return String.format(Locale.ROOT, "%5.1f%%", 100.0 * used / limit); }

    public static void main(String[] args) {
        double peakPerSec = 4.0;                              // from the traffic estimate
        List<Option> options = List.of(
                new Option("small, no caching", 2.0, 1_600, 1_600, 15),
                new Option("small, cached prefix", 2.0, 1_600, 400, 15),
                new Option("frontier, cached prefix", 12.0, 1_600, 400, 15),
                new Option("frontier, chatty answer", 12.0, 1_600, 400, 600));

        System.out.println("option                    in-flight at peak | RPM used | ITPM used | OTPM used");
        for (Option o : options) {
            double inFlight = peakPerSec * o.p95LatencySec();          // Little's law: L = arrival rate x time in system
            double rpm = peakPerSec * 60;
            double itpm = rpm * o.uncachedInputTokens();               // only uncached input counts here (see note)
            double otpm = rpm * o.outputTokens();
            System.out.printf(Locale.ROOT, "%-25s %10.0f        |  %s  |  %s   |  %s%n", o.name(), inFlight,
                    pct(rpm, RPM_LIMIT), pct(itpm, ITPM_LIMIT), pct(otpm, OTPM_LIMIT));
        }
    }
}
```

```output
option                    in-flight at peak | RPM used | ITPM used | OTPM used
small, no caching                  8        |   24.0%  |   96.0%   |    4.5%
small, cached prefix               8        |   24.0%  |   24.0%   |    4.5%
frontier, cached prefix           48        |   24.0%  |   24.0%   |    4.5%
frontier, chatty answer           48        |   24.0%  |   24.0%   |  180.0%
```

- Requests ki limit (24%) aaram se hai, par **bina caching input-token limit 96%** pe: thoda bhi spike aur 429. Is example mein input-token limit sirf uncached input ginti hai, toh cached prefix ne usage 24% pe la diya. Caching sirf paisa nahi, **headroom** bhi bachata hai.
- Frontier model same traffic pe 48 requests in flight rakhta hai (small pe 8): pools aur timeouts usi hisaab se.
- Chatty frontier jawab (600 output tokens) output-token limit ka **180%** maangta hai: ye design is tier pe chal hi nahi sakta. Limit badhwao, output chhota karo, ya model badlo. Interview mein ye check karna dikhata hai ki tumne sirf price nahi, quota bhi socha.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F5): Anthropic ke limits RPM, ITPM aur OTPM per model class hain (token bucket, continuous refill), aur ITPM sirf uncached input ginta hai, jaisa demo mein maana. Tumhare account ke asli numbers console aur `anthropic-ratelimit-*` response headers mein dikhte hain; doosre vendors ke rules alag ho sakte hain.
:::

## Routing aur cascades

Har request ko ek hi model pe bhejna zaroori nahi. Do patterns:

- **Router**: request dekh ke pehle hi model chuno. Rules ("ticket mein attachment hai → bada model", "free tier user → small") ya ek sasta classifier.
- **Cascade**: pehle small model; uske jawab pe ek sasta **check** chalao; check fail ho toh bada model. Zyaadatar requests sasti pe khatam, mushkil wali hi mehngi.

```mermaid
flowchart LR
    Q["request"] --> S["small model"]
    S --> C{"cheap check passes?"}
    C -->|yes| A["answer"]
    C -->|no| B["frontier model"]
    B --> A
```

Check kya ho sakta hai: schema validation ([aie-05](#/topic/aie-05)), business rules, code ke liye tests compile/pass, do samples agree karein (self-consistency), ya ek judge model (yeh khud ek call hai). Model se "apna confidence 0–1 batao" poochh ke uspe bharosa mat karo: self-reported confidence aam taur pe calibrated nahi hota ([aie-06](#/topic/aie-06)).

Neeche 10 tickets, do fake models, aur ek keyword + label-validity check:

```java run
import java.util.*;

public class Main {
    record Ticket(String id, String text, String truth) {}
    record Answer(String label, int latencyMs) {}

    // Two scripted fake models: canned labels and latencies per ticket. No network.
    static class FakeModel {
        final String name;
        final long microUsdPerCall;                    // illustrative cost of one call, in micro-dollars
        final Map<String, Answer> canned = new HashMap<>();
        FakeModel(String name, long microUsdPerCall) { this.name = name; this.microUsdPerCall = microUsdPerCall; }
        Answer classify(Ticket t) { return canned.get(t.id()); }
    }

    static final Set<String> LABELS = Set.of("billing", "shipping", "account", "other");

    // Cheap verifier: the label must be valid, and obvious keywords must not contradict it.
    static String check(Ticket t, String label) {
        if (!LABELS.contains(label)) return "invalid label '" + label + "'";
        String s = t.text().toLowerCase(Locale.ROOT);
        if ((s.contains("charged") || s.contains("refund")) && !label.equals("billing")) return "money words but not billing";
        if ((s.contains("password") || s.contains("log in")) && !label.equals("account")) return "login words but not account";
        return null;                                   // passed
    }

    public static void main(String[] args) {
        List<Ticket> tickets = List.of(
                new Ticket("T-01", "I was charged twice for my order", "billing"),
                new Ticket("T-02", "Parcel shows delivered but it is not here", "shipping"),
                new Ticket("T-03", "Cannot log in after the update", "account"),
                new Ticket("T-04", "Where is my refund for the returned shoes?", "billing"),
                new Ticket("T-05", "Courier was rude at the door", "shipping"),
                new Ticket("T-06", "Please delete my account and all my data", "account"),
                new Ticket("T-07", "Do you sell gift cards?", "other"),
                new Ticket("T-08", "Reset password link never arrives", "account"),
                new Ticket("T-09", "The app shows another person's address on my order", "account"),
                new Ticket("T-10", "Box arrived crushed, item broken", "shipping"));

        FakeModel small = new FakeModel("small", 70);   // illustrative: ~$0.00007 per call
        FakeModel big = new FakeModel("frontier", 2_100); // illustrative: ~$0.0021 per call
        String[] smallLabels = {"billing", "shipping", "account", "shipping", "shipping", "account", "other", "unsure", "shipping", "shipping"};
        String[] bigLabels = {"billing", "shipping", "account", "billing", "shipping", "account", "other", "account", "account", "shipping"};
        for (int i = 0; i < tickets.size(); i++) {
            small.canned.put(tickets.get(i).id(), new Answer(smallLabels[i], 300 + 20 * i));
            big.canned.put(tickets.get(i).id(), new Answer(bigLabels[i], 1_400 + 50 * i));
        }

        int cascadeCorrect = 0, bigCorrect = 0, escalated = 0;
        long cascadeCost = 0, bigCost = 0, cascadeLatency = 0, bigLatency = 0;
        for (Ticket t : tickets) {
            Answer a = small.classify(t);
            long cost = small.microUsdPerCall, latency = a.latencyMs();
            String label = a.label(), route = "small";
            String problem = check(t, label);
            if (problem != null) {                     // escalate: pay for both calls, wait for both
                Answer b = big.classify(t);
                cost += big.microUsdPerCall;
                latency += b.latencyMs();
                label = b.label();
                route = "small -> frontier (" + problem + ")";
                escalated++;
            }
            boolean ok = label.equals(t.truth());
            if (ok) cascadeCorrect++;
            cascadeCost += cost;
            cascadeLatency += latency;
            System.out.printf("%s %-9s %-4s %s%n", t.id(), label, ok ? "ok" : "WRONG", route);

            Answer onlyBig = big.classify(t);          // baseline: always call the big model
            if (onlyBig.label().equals(t.truth())) bigCorrect++;
            bigCost += big.microUsdPerCall;
            bigLatency += onlyBig.latencyMs();
        }
        System.out.println();
        System.out.printf(Locale.ROOT, "cascade     : accuracy %d/10, escalated %d/10, cost $%.6f, avg latency %d ms%n",
                cascadeCorrect, escalated, cascadeCost / 1e6, cascadeLatency / tickets.size());
        System.out.printf(Locale.ROOT, "always big  : accuracy %d/10, cost $%.6f, avg latency %d ms%n",
                bigCorrect, bigCost / 1e6, bigLatency / tickets.size());
        System.out.printf(Locale.ROOT, "cascade cost is %.0f%% of always-big%n", 100.0 * cascadeCost / bigCost);
    }
}
```

```output
T-01 billing   ok   small
T-02 shipping  ok   small
T-03 account   ok   small
T-04 billing   ok   small -> frontier (money words but not billing)
T-05 shipping  ok   small
T-06 account   ok   small
T-07 other     ok   small
T-08 account   ok   small -> frontier (invalid label 'unsure')
T-09 shipping  WRONG small
T-10 shipping  ok   small

cascade     : accuracy 9/10, escalated 2/10, cost $0.004900, avg latency 720 ms
always big  : accuracy 10/10, cost $0.021000, avg latency 1625 ms
cascade cost is 23% of always-big
```

Kya dikha:

- 10 mein se 2 escalate hue: T-04 (refund ki baat, small ne "shipping" bola, keyword check ne pakda) aur T-08 (small ne "unsure" diya, invalid label).
- **T-09 slip ho gaya**: small ne galat "shipping" bola aur check ke paas koi rule nahi tha jo pakde. Cascade ki quality = check ki quality. Accuracy 9/10 vs always-big 10/10.
- Cost 23% (small har request pe + bada sirf 2 pe), aur average latency bhi kam (720 vs 1,625 ms). Par escalated requests ki latency *dono* calls ka jod hai (T-04: small + frontier).
- Escalation rate cost ko control karta hai: cascade per request = small + escalation rate × big. Yahan small big ka 1/30 hai, toh 60% escalation pe bhi cascade always-big ka ~63% padta hai, aur break-even ~97% pe aata hai; par agar pehla stage itna sasta nahi (jaise mid tier) ya check khud ek LLM call hai, toh cascade kaafi jaldi always-big se mehenga ho jaata hai. Escalation rate ko metric pe rakho.

::: interview
"Hamare paas ek frontier model hai jo bahut achha kaam karta hai par bill bahut zyada aa raha hai. Kya karoge?" Strong answer: "Pehle measure: per feature cost, input vs output split, aur cost per successful task. Phir levers order mein: (1) ek chhota eval set banao aur dekho kaunse tasks pe small model quality bar clear karta hai, (2) jahan nahi karta wahan cascade: small pehle, sasta check (schema, rules, tests), fail pe frontier, aur escalation rate monitor, (3) output chhota karo kyunki output mehenga hai, (4) stable prefix pe prompt caching, (5) jo kaam real-time nahi hai woh batch API pe. Har change ke baad wahi eval set dobara, taaki quality chupchaap na gire. Model self-reported confidence pe routing nahi karunga, woh calibrated nahi hota."
:::

Routing ka ek aur use: **availability**. Primary vendor down ya overloaded ho toh doosre model/vendor pe fallback. Iske liye apna `LlmClient` interface ([aie-05](#/topic/aie-05)) aur har fallback model pe bhi eval chalana zaroori hai; gateway-level routing [aie-19](#/topic/aie-19) mein.

### Fallbacks: jab primary model na mile

| Situation | Fallback | Dhyan rakho |
|---|---|---|
| Vendor 529 / outage | Same tier ka doosre vendor ka model | Uska bhi eval pass hona chahiye; prompt shayad thoda alag chahiye |
| Rate limit (429) lagatar | Same vendor ka chhota model, ya request queue | User ko batao ki jawab "basic mode" mein hai, agar quality kam hai |
| Latency SLO toot raha hai | Chhota, tez model; ya effort kam | Quality drop accept karna ek product decision hai |
| Sab fail | Cached jawab, rule-based default, ya "baad mein try karo" | Kabhi bhi silently galat data nahi |

Fallback model ko kabhi-kabhi asli traffic ka chhota hissa do (ya regular evals), warna jis din zaroorat padegi us din pata chalega ki woh prompt pe kaam hi nahi karta.

## Open-weight models: kab khud host karein

### Fayde aur keemat

| Fayde | Keemat |
|---|---|
| Data tumhare VPC se bahar nahi jaata (compliance, sensitive data) | GPUs: mehenge, aur kabhi milte bhi nahi |
| Fine-tuning aur weights pe poora control ([aie-22](#/topic/aie-22)) | Serving stack, batching, autoscaling, upgrades khud ([aie-23](#/topic/aie-23)) |
| Vendor deprecation ya price change ka risk nahi | On-call, monitoring, security patches |
| Steady high volume pe predictable cost | Low ya spiky traffic pe GPUs khaali baithe, phir bhi bill |
| Offline / edge / air-gapped | Quality ceiling aam taur pe best frontier models se neeche |
| Latency/hardware tumhare control mein | Evals, safety tuning, guardrails sab tumhari zimmedari |

Beech ka raasta bhi hai: open-weight model ko kisi **hosted inference provider** ya cloud ke model catalogue pe per-token chalana. Ops kam, model choice open-weight, par data phir bhi third party ke paas.

### Break-even: utilisation sab kuch hai

API mein tum *use* ka paisa dete ho; self-host mein *capacity* ka, chahe use ho ya na ho. Neeche illustrative maths (kisi asli GPU ya cloud ka quote nahi): ek node $6/hour, 3,000 tokens/sec good batching pe, kam se kam 2 nodes (ek gira toh service chale), $4,000/month ops, aur traffic ka peak average ka 3x.

```java run
import java.util.*;

public class Main {
    // All numbers are illustrative assumptions, not quotes for any real GPU, cloud or model.
    static final double MID_API_USD_PER_MTOK = 3.00;       // blended (input + output) price, mid-tier hosted API
    static final double SMALL_API_USD_PER_MTOK = 0.30;     // blended price, small hosted model
    static final double NODE_USD_PER_HOUR = 6.00;          // one GPU node that can serve the open-weight model
    static final double NODE_TOKENS_PER_SEC = 3_000;       // sustained throughput with good batching
    static final int MIN_NODES = 2;                        // never run production on one node
    static final double OPS_USD_PER_MONTH = 4_000;         // on-call, upgrades, monitoring: part of an engineer
    static final double HOURS_PER_MONTH = 730;
    static final double PEAK_TO_AVERAGE = 3.0;             // traffic is not flat: size for the peak

    public static void main(String[] args) {
        double nodeCapacityPerMonth = NODE_TOKENS_PER_SEC * 3600 * HOURS_PER_MONTH;   // tokens
        System.out.printf(Locale.ROOT, "one node at 100%% busy serves %.2f B tokens/month%n", nodeCapacityPerMonth / 1e9);
        System.out.println();
        System.out.println("tokens/mo | nodes | utilisation | self-host | mid API ($3) | small API ($0.30)");
        for (double billions : new double[] {0.5, 2, 5, 10, 20, 40}) {
            double tokens = billions * 1e9;
            double avgTokensPerSec = tokens / (HOURS_PER_MONTH * 3600);
            int nodes = Math.max(MIN_NODES, (int) Math.ceil(avgTokensPerSec * PEAK_TO_AVERAGE / NODE_TOKENS_PER_SEC));
            double self = nodes * NODE_USD_PER_HOUR * HOURS_PER_MONTH + OPS_USD_PER_MONTH;
            double utilisation = avgTokensPerSec / (nodes * NODE_TOKENS_PER_SEC);
            double mid = tokens / 1e6 * MID_API_USD_PER_MTOK, small = tokens / 1e6 * SMALL_API_USD_PER_MTOK;
            System.out.printf(Locale.ROOT, "%7.1f B | %5d | %10.1f%% | $%8.0f | $%7.0f %-4s | $%7.0f %s%n",
                    billions, nodes, utilisation * 100, self,
                    mid, self < mid ? "self" : "API", small, self < small ? "self" : "API");
        }
        double breakEven = (MIN_NODES * NODE_USD_PER_HOUR * HOURS_PER_MONTH + OPS_USD_PER_MONTH) / MID_API_USD_PER_MTOK;
        System.out.printf(Locale.ROOT, "%nbreak-even vs the mid API on the minimum 2 nodes: %.2f B tokens/month%n", breakEven / 1e3);
    }
}
```

```output
one node at 100% busy serves 7.88 B tokens/month

tokens/mo | nodes | utilisation | self-host | mid API ($3) | small API ($0.30)
    0.5 B |     2 |        3.2% | $   12760 | $   1500 API  | $    150 API
    2.0 B |     2 |       12.7% | $   12760 | $   6000 API  | $    600 API
    5.0 B |     2 |       31.7% | $   12760 | $  15000 self | $   1500 API
   10.0 B |     4 |       31.7% | $   21520 | $  30000 self | $   3000 API
   20.0 B |     8 |       31.7% | $   39040 | $  60000 self | $   6000 API
   40.0 B |    16 |       31.7% | $   74080 | $ 120000 self | $  12000 API

break-even vs the mid API on the minimum 2 nodes: 4.25 B tokens/month
```

Kya dikha:

- Ek node full busy 7.88B tokens/month serve kar sakta hai, par **utilisation 32% se upar nahi jaata**: peak ke liye size kiya, toh average pe do-tihai capacity khaali. 0.5B tokens pe sirf 3%.
- Mid-tier API ($3 blended, illustrative) ke against break-even ~4.25B tokens/month. Usse kam volume pe API sasta, zyada pe self-host.
- Small API ($0.30) ke against self-host is table mein **kabhi** nahi jeeta. Sasta hosted small model hai toh self-hosting ka cost argument lagbhag khatam; tab sirf data control / fine-tuning / offline jaise reasons bachte hain.
- Asli calculation mein aur cheezein: input aur output tokens ka alag throughput, reserved/spot pricing, multiple models ek GPU pe, aur engineers ka time jo ops ki jagah product pe lag sakta tha.

::: interview
"Hum har mahine API pe kaafi paisa de rahe hain. Open-weight model self-host kyun na karein?" Strong answer: "Pehle sawaal: reason kya hai, cost ya control? Agar cost hai, toh break-even nikaalta hoon: monthly tokens, peak-to-average ratio, nodes chahiye HA ke saath, GPU cost, aur ops ka engineer time. Peak ke liye size karne se utilisation aksar 30–40% rehta hai, toh effective per-token cost brochure wale number se kaafi zyada; aur agar ek sasta hosted small model kaam kar deta hai toh break-even aksar aata hi nahi. Agar reason control hai (data VPC se bahar nahi jaa sakta, fine-tuning, offline) toh self-host ya private endpoint justified hai. Dono cases mein open-weight candidate ko usi eval set pe chalaunga jis pe current model hai, licence legal se check karwaunga, aur serving (batching, autoscaling, monitoring) ka plan banaunga. Beech ka option bhi hai: open-weight model ek hosted inference provider pe per-token."
:::

### Licence padho

"Open-weight" ka matlab "kuch bhi karo" nahi. Kuch models permissive licences (Apache-2.0, MIT) pe hain, kuch custom licences pe jinme shartein hoti hain (use cases, user count, attribution, naming). Ship karne se pehle licence legal ke saath padho, aur weights ka source (official org) verify karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D4, D5): Hugging Face metadata ke hisaab se: gpt-oss-20b/120b Apache-2.0 (Aug 2025); Qwen4-35B-A3B Apache-2.0 (3 Dec 2026; Qwen3 bhi Apache-2.0); DeepSeek V4 Pro / V4.1 Flash MIT; Gemma 4 Apache-2.0 (Mar 2026; Gemma 3 Gemma terms pe tha); Mistral Large 4 (lagbhag 1T total, 52B active) licence "other"; Llama 4 (Apr 2025) Llama 4 Community License. Meta ke 2026 models aur unki licence terms sirf secondary roundups mein reported hain (unconfirmed).
:::

## Benchmarks kyun dhoka dete hain

Vendor launch post mein table hoti hai: "hamara model X benchmark pe #1". Ye kyun kaafi nahi:

1. **Contamination**: benchmark ke questions (ya unke answers) internet pe hain, aur training data mein aa gaye. Model ne "solve" nahi kiya, yaad kiya.
2. **Saturation**: jab saare top models 90%+ score karte hain, toh 1–2 points ka farak noise hai, capability nahi.
3. **Benchmark ≠ tumhara task**: maths olympiad ya competitive coding score se ye nahi pata chalta ki tumhare Hinglish support tickets kaun sahi classify karega, tumhare JSON format mein.
4. **Arena / voting bias**: insaani votes lambe, formatted, confident jawabon ko pasand karte hain (style), aur leaderboard pe kaun kitne private variants test karke sirf best dikhata hai, ye bhi score badalta hai.
5. **Vendor-reported numbers**: alag prompts, alag harness, best-of-N, selected settings. Doosre ke number se seedha compare nahi hota.
6. **Benchmark khud galat ho sakta hai**: test cases sahi jawab ko reject karein toh score kuch aur hi napta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D6, D7), do real examples: (1) "The Leaderboard Illusion" (Singh et al., arXiv 2504.20879, Apr 2025): Chatbot Arena / LMArena pe undisclosed private testing aur selective disclosure scores ko bias karte hain (Meta ne Llama 4 se pehle 27 private variants test kiye); Google aur OpenAI ko saare Arena data ka lagbhag 19.2% aur 20.4% mila, jabki 83 open-weight models ko milake 29.7%. (2) OpenAI ne 23 Feb 2026 ko SWE-bench Verified report karna band kiya: audited problems mein kam se kam 59.4% ke test cases functionally correct submissions ko reject karte the, aur saare tested frontier models original human-written bug fix reproduce kar paaye (contamination). Unhone SWE-bench Pro recommend kiya.
:::

### Ilaaj: apna chhota eval set

Benchmark se shortlist banao, decision apne data pe lo. Pehle din ka eval set chhota ho sakta hai: 30–100 real (anonymised) examples, har ek ka expected answer, aur ek script jo har candidate model pe chale aur **accuracy, cost, latency** teeno print kare. Decision rule pehle likho, numbers baad mein dekho, taaki apni pasand ke model ke liye rule na mod do. Neeche 12 cases ka mini harness (asli set isse bada hona chahiye):

```java run
import java.util.*;

public class Main {
    record Case(String id, String input, String expected) {}
    record Reply(String label, int latencyMs, int inTokens, int outTokens) {}

    // Scripted fake model: canned replies for the eval set. No network.
    record FakeModel(String name, double inPerMTok, double outPerMTok, Map<String, Reply> canned) {
        Reply run(Case c) { return canned.get(c.id()); }   // illustrative prices, see the note box
    }

    record Result(String name, double accuracy, double costPer1k, long p95) {}

    static long percentile(List<Long> sorted, int pct) {    // nearest-rank method
        return sorted.get((int) Math.ceil(pct / 100.0 * sorted.size()) - 1);
    }

    static FakeModel model(String name, double in, double out, List<Case> cases, String[] labels, int[] latencies) {
        Map<String, Reply> m = new HashMap<>();
        for (int i = 0; i < cases.size(); i++) m.put(cases.get(i).id(), new Reply(labels[i], latencies[i], 700, 12));
        return new FakeModel(name, in, out, m);
    }

    public static void main(String[] args) {
        List<Case> cases = List.of(
                new Case("E01", "charged twice for one order", "billing"),
                new Case("E02", "parcel stuck in transit for 9 days", "shipping"),
                new Case("E03", "cannot reset my password", "account"),
                new Case("E04", "refund still not received after return", "billing"),
                new Case("E05", "wrong size delivered", "shipping"),
                new Case("E06", "change the email on my profile", "account"),
                new Case("E07", "do you ship to Sri Lanka?", "shipping"),
                new Case("E08", "invoice shows wrong GST number", "billing"),
                new Case("E09", "someone else logged into my account", "account"),
                new Case("E10", "coupon EXTRA10 did not apply", "billing"),
                new Case("E11", "can I order by phone?", "other"),
                new Case("E12", "my order was cancelled and I was still charged", "billing"));

        FakeModel big = model("frontier", 6.00, 30.00, cases,
                new String[] {"billing", "shipping", "account", "billing", "shipping", "account",
                              "shipping", "billing", "account", "billing", "other", "billing"},
                new int[] {1500, 1620, 1480, 1710, 1550, 1590, 1660, 1530, 1600, 1580, 1490, 3900});
        FakeModel small = model("small", 0.20, 1.00, cases,
                new String[] {"billing", "shipping", "account", "billing", "shipping", "account",
                              "other", "billing", "account", "other", "other", "billing"},
                new int[] {380, 410, 360, 420, 390, 400, 370, 430, 395, 405, 365, 1200});

        List<Result> results = new ArrayList<>();
        for (FakeModel m : List.of(big, small)) {
            int correct = 0;
            List<String> misses = new ArrayList<>();
            List<Long> lat = new ArrayList<>();
            double cost = 0;
            for (Case c : cases) {
                Reply r = m.run(c);
                if (r.label().equals(c.expected())) correct++;
                else misses.add(c.id() + " expected " + c.expected() + " got " + r.label());
                lat.add((long) r.latencyMs());
                cost += (r.inTokens() * m.inPerMTok() + r.outTokens() * m.outPerMTok()) / 1e6;
            }
            Collections.sort(lat);
            System.out.printf(Locale.ROOT, "%-8s accuracy %2d/12 = %5.1f%%  cost per 1k requests $%.2f  p50 %d ms  p95 %d ms%n",
                    m.name(), correct, 100.0 * correct / cases.size(), cost / cases.size() * 1000,
                    percentile(lat, 50), percentile(lat, 95));
            misses.forEach(s -> System.out.println("         miss: " + s));
            results.add(new Result(m.name(), 100.0 * correct / cases.size(), cost / cases.size() * 1000, percentile(lat, 95)));
        }
        System.out.println();
        System.out.printf(Locale.ROOT, "one case = %.1f accuracy points: 12 cases can only show big differences%n", 100.0 / cases.size());
        // Decision rule, written down BEFORE looking at the numbers: cheapest model with >= 90% and p95 <= 4 s
        Optional<Result> pick = results.stream().filter(r -> r.accuracy() >= 90 && r.p95() <= 4_000)
                .min(Comparator.comparingDouble(Result::costPer1k));
        System.out.println("rule: cheapest model with accuracy >= 90% and p95 <= 4000 ms");
        System.out.println("decision: " + pick.map(Result::name).orElse("none passes, change the prompt or the rule"));
    }
}
```

```output
frontier accuracy 12/12 = 100.0%  cost per 1k requests $4.56  p50 1580 ms  p95 3900 ms
small    accuracy 10/12 =  83.3%  cost per 1k requests $0.15  p50 395 ms  p95 1200 ms
         miss: E07 expected shipping got other
         miss: E10 expected billing got other

one case = 8.3 accuracy points: 12 cases can only show big differences
rule: cheapest model with accuracy >= 90% and p95 <= 4000 ms
decision: frontier
```

Kya dikha:

- Small model 30x sasta hai ($0.15 vs $4.56 per 1k requests) aur 4x tez (p50), par 83.3% pe 90% bar fail. Misses dekho: dono mein usne real category ki jagah "other" bola. Ye ek **pattern** hai, random noise nahi: prompt mein "other sirf tab jab koi category fit na ho" + do examples daal ke small ko dobara test karna next step hai.
- **Ek case = 8.3 points**. 12 cases pe 92% vs 83% ka farak ek case hai. Chhote set pe sirf bade farak pe bharosa karo; close decisions ke liye zyada cases ([aie-15](#/topic/aie-15) mein confidence ki baat).
- Frontier ka p95 3,900 ms ek slow case (E12) se aaya. Latency bhi eval ka hissa hai.
- Decision rule code mein likha hai aur numbers se pehle fix tha: "cheapest model with ≥ 90% and p95 ≤ 4 s". Abhi frontier jeeta; prompt fix ke baad small jeet sakta hai, aur yahi script batayegi.

::: interview
"Naya model aaya hai jo leaderboard pe top pe hai. Kya hum switch kar lein?" Strong answer: "Leaderboard shortlist ke liye theek hai, decision ke liye nahi: contamination, saturated benchmarks, voting mein style bias, aur vendor ke apne settings. Hamare paas real examples ka eval set hai: naya model usi pe chalaunga, accuracy ke saath cost per 1k requests aur p95 latency bhi, aur misses padhunga. Tokenizer alag ho toh same prompts ka token count bhi badlega, toh cost measured tokens se nikaalunga. Pass kare toh pehle shadow traffic ya chhota percentage rollout, phir switch. Model id config mein hai, toh rollback ek config change hai."
:::

### Upgrade se pehle: chhote model ko behtar banao

Small model bar se thoda neeche hai toh seedha frontier pe mat bhaago. Sasti seedhi, upar se neeche:

1. **Prompt fix**: misses ka pattern padho (upar "other" wala), us pattern ke liye clear rule + 1–2 examples ([aie-06](#/topic/aie-06)).
2. **Structured output**: enum aur schema se format errors khatam ([aie-05](#/topic/aie-05)).
3. **Better context**: sahi documents/definitions retrieval se ([aie-09](#/topic/aie-09)); galat ya zyada context bhi quality girata hai.
4. **Effort badhao**: same small model pe thoda reasoning, agar task multi-step hai.
5. **Cascade**: sirf mushkil requests bade model pe.
6. **Fine-tuning**: jab hazaaron labelled examples hon aur task stable ho ([aie-22](#/topic/aie-22)).
7. Tab bhi na ho, toh bada model, aur woh decision bhi eval set ke numbers ke saath.

Har step ke baad wahi eval set: kaunsa step kitna laaya, ye number ke saath bolna interview mein bahut strong signal hai.

### Hinglish aur Indian languages: alag se napo

Indian products mein input aksar English, Hinglish (romanised) aur regional scripts ka mix hota hai. Model choice pe do asar:

- **Tokens zyada**: same baat non-English ya romanised Hindi mein aksar zyada tokens leti hai, toh cost aur latency English estimates se upar. Har candidate ke tokenizer se apne real messages gino ([aie-01](#/topic/aie-01)).
- **Quality alag**: koi model English pe 95% aur code-mixed Hinglish pe 80% de sakta hai. Eval set mein in languages ka **apna slice** rakho, aur bar slice pe lagao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B7, B8): research mein same translated text ka token count languages ke beech 15x tak alag paya gaya (Petrov et al., NeurIPS 2023). Ek sentence ke hamare measurement mein (tiktoken, illustrative) English 19 tokens, romanised Hinglish 29 tokens (o200k vocabulary); Devanagari Hindi ka penalty naye vocabularies mein kaafi kam hua hai par khatam nahi.
:::

## Model lifecycle: versions, deprecation, pinning

Model bhi ek dependency hai, aur dependencies badalti hain:

- **Exact version pin karo** jahan vendor de (snapshot/dated id), alias nahi, taaki chupchaap behaviour na badle. Alias ("latest") sirf prototypes mein.
- **Deprecation schedule track karo**: purane models retire hote hain, kabhi automatic route ho jaate hain naye pe. Retirement se pehle naye model pe evals chalao.
- **Model id config mein**, code mein nahi: per feature, per environment. Switch aur rollback deploy ke bina.
- **Model change = prompt change**: naya model same prompt pe alag behave karega (format, length, refusals). Eval set dobara chalao, prompt version ke saath log karo ([aie-06](#/topic/aie-06)).
- **Tokenizer change = cost change**: naye model pe same text zyada ya kam tokens ho sakta hai, toh budgets aur cost estimates dobara napo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D3, B5): lifecycle ke do live examples: `gemini-4-argon` deprecated hai aur 15 Dec 2026 se existing projects `gemini-4-carbon` pe route ho rahe hain. Anthropic ka naya tokenizer (Claude Opus 4.7 se) 1M tokens mein lagbhag 555k English words fit karta hai, pehle ke models ~750k: same text, zyada tokens, toh per-token price same hone pe bhi bill badh sakta hai.
:::

## Model choice ko document karo

Design doc ya interview whiteboard pe model decision ek chhote record ki tarah likho. Isse review aasaan hota hai aur chhe mahine baad "ye model kyun chuna tha?" ka jawab milta hai:

```text
MODEL DECISION: ticket-classifier (v3)
Task          : 4-way ticket category, JSON output, English + Hinglish
Quality bar   : >= 90% overall on eval set v2 (400 tickets); account-takeover recall >= 99%
Latency SLO   : p95 < 3 s end to end (not user-facing in real time)
Volume        : 2M/month, peak ~4/s, ~1,600 input + ~15 output tokens per call
Constraints   : no raw card numbers to the model (redacted upstream); region as per contract
Candidates    : small-A, small-B, frontier-A (eval results in evals/ticket-v2/)
Chosen        : small-A + cascade to frontier-A on failed checks (escalation 12%)
Expected cost : ~$1.1k/month at illustrative prices; dashboard: llm-cost/ticket-classifier
Pinned        : exact model versions in config llm.ticket.primary / llm.ticket.escalation
Fallback      : frontier-B on primary outage (eval: 93%)
Re-evaluate   : on any model, prompt or schema change; quarterly otherwise
```

## Decision checklist

Interview mein ya design doc mein, isi order mein socho:

1. **Task aur failure cost**: galat jawab ka nuksaan kya hai? (Tag galat = chhota; refund galat = bada.)
2. **Quality bar**: measurable ("≥ 90% category sahi, P1 recall ≥ 99%").
3. **Latency SLO**: user wait kar raha hai? TTFT ya total? p95 kitna?
4. **Volume**: requests/day, tokens per request (input aur output alag), peak vs average.
5. **Constraints**: data residency, PII, compliance, context size, modalities, structured output/tool calling chahiye?
6. **Shortlist**: har tier se 1–2 models (benchmarks + docs se).
7. **Apna eval set**: accuracy + cost per 1k + p50/p95 latency, decision rule pehle likha hua.
8. **Optimise**: cascade/router, output chhota, caching, batch for offline.
9. **Operate**: model id config mein, version pinned, fallback model, cost aur quality dashboards, har change pe evals.

```mermaid
flowchart TD
    T["task + failure cost"] --> H{"hard constraint on data?"}
    H -->|yes| OW["open-weight self-host or private endpoint"]
    H -->|no| BAR["define quality bar + latency SLO"]
    OW --> EV
    BAR --> SL["shortlist: one or two models per tier"]
    SL --> EV["run your eval set: accuracy, cost, p95"]
    EV --> P{"cheapest passing model?"}
    P -->|found| OPT["optimise: cascade, short output, caching, batch"]
    P -->|none| FIX["prompt, context, effort, then bigger model"]
    FIX --> EV
    OPT --> OPS["pin version, fallback, dashboards, re-eval on change"]
```

## Worked answer: 2M tickets/month ka classifier

::: interview
"Hum ek support-ticket classifier bana rahe hain: har ticket ko billing / shipping / account / other mein daalna hai, 2M tickets ek mahine mein. Kaunsa model use karoge?"
:::

Jawab ka structure (bolte hue, 3–4 minute):

1. **Clarify**: kitni der mein label chahiye (seconds mein, ya batch theek)? Galat label ka cost? Koi category zyada critical (jaise account takeover → P1)? Languages (English + Hinglish)? Data kahan process ho sakta hai?
2. **Shape of the request**: input = label definitions + kuch few-shot examples (har call pe same, ~1,200 tokens, cacheable) + ticket (~400 tokens). Output = chhota JSON (`{"category":"billing"}`, ~15 tokens). Ye **input-heavy, output-tiny** kaam hai: small model ka sweet spot.
3. **Load**: neeche demo ki pehli line. Average ~0.8 tickets/s, peak (5x maana) ~4/s, ~370k input tokens/min peak pe: rate limits ke andar, par limits check karo aur client-side limiter rakho.
4. **Cost options** (illustrative prices):

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices, see the note box for current ones (USD per million tokens)
    record Tier(String name, String inPerMTok, String outPerMTok) {}
    static final Tier FRONTIER = new Tier("frontier", "6.00", "30.00");
    static final Tier SMALL = new Tier("small", "0.20", "1.00");
    static final BigDecimal CACHE_READ = new BigDecimal("0.10");   // illustrative multiplier
    static final BigDecimal M = new BigDecimal(1_000_000);

    static final long TICKETS_PER_MONTH = 2_000_000;
    static final long PREFIX = 1_200;   // label definitions + 6 few-shot examples: identical on every call
    static final long TICKET = 400;     // average ticket text
    static final long OUT = 15;         // {"category":"billing"} is tiny

    static BigDecimal perCall(Tier t, boolean cached) {
        BigDecimal in = new BigDecimal(t.inPerMTok()), out = new BigDecimal(t.outPerMTok());
        BigDecimal prefix = in.multiply(BigDecimal.valueOf(PREFIX)).multiply(cached ? CACHE_READ : BigDecimal.ONE);
        return prefix.add(in.multiply(BigDecimal.valueOf(TICKET))).add(out.multiply(BigDecimal.valueOf(OUT)))
                .divide(M, 10, RoundingMode.HALF_UP);
    }

    static void line(String option, BigDecimal perTicket) {
        BigDecimal month = perTicket.multiply(BigDecimal.valueOf(TICKETS_PER_MONTH)).setScale(0, RoundingMode.HALF_UP);
        System.out.printf(Locale.ROOT, "%-44s $%,8d / month%n", option, month.longValueExact());
    }

    public static void main(String[] args) {
        double avgPerSec = TICKETS_PER_MONTH / (30.0 * 86_400);
        double peakPerSec = avgPerSec * 5;                     // assume peak hour = 5x the average
        System.out.printf(Locale.ROOT, "load: %.2f tickets/s average, %.1f/s at peak, %,.0f input tokens/min at peak%n",
                avgPerSec, peakPerSec, peakPerSec * 60 * (PREFIX + TICKET));
        System.out.println();
        line("A. frontier, no caching", perCall(FRONTIER, false));
        line("B. frontier, cached prefix", perCall(FRONTIER, true));
        line("C. small, cached prefix", perCall(SMALL, true));
        BigDecimal escalation = new BigDecimal("0.12");        // measured on the eval set, not guessed
        line("D. small + 12% escalated to frontier", perCall(SMALL, true).add(perCall(FRONTIER, true).multiply(escalation)));
        line("E. C via batch (50% off), e.g. for a backlog", perCall(SMALL, true).multiply(new BigDecimal("0.50")));
    }
}
```

```output
load: 0.77 tickets/s average, 3.9/s at peak, 370,370 input tokens/min at peak

A. frontier, no caching                      $  20,100 / month
B. frontier, cached prefix                   $   7,140 / month
C. small, cached prefix                      $     238 / month
D. small + 12% escalated to frontier         $   1,095 / month
E. C via batch (50% off), e.g. for a backlog $     119 / month
```

5. **Recommendation**: "Option D. Small model, cached prefix, structured output (enum schema), aur ek sasta check: label valid ho, aur kuch rules (jaise 'charged/refund' words aur label billing nahi → escalate). Fail pe frontier. Eval set pe escalation rate ~12% napa, toh ~$1,100/month vs frontier ke $7,100 (cached) ya $20,100 (bina cache). Pehle 200–500 labelled tickets ka eval set banaunga; decision rule: overall accuracy ≥ 90% aur account-takeover wale tickets pe recall ≈ 100%; cheapest option jo dono pass kare. Old tickets ka backfill batch API pe (option E). Model id config mein, pinned version, aur weekly sample pe human review taaki drift dikhe."
6. **Trade-offs bolo**: cascade se escalated tickets ki latency badhti hai (dono calls); agar real-time nahi chahiye toh sab kuch batch pe aur aadha. Self-host? 2M × ~1,600 tokens = ~3.2B tokens/month, par itne sasta small API ke against GPUs ka break-even nahi banta (upar ka table), jab tak data VPC se bahar na jaane ka hard rule na ho.

Numbers check karo: option A = 2M × (1,600 × $6 + 15 × $30) / 1M = 2M × $0.01005 = $20,100. Option C mein prefix 1,200 × $0.20 × 0.1 = 24, ticket 400 × $0.20 = 80, output 15 × $1 = 15, kul 119 per million = $0.000119 per ticket = $238/month. Option D = 238 + 12% × 7,140 = $1,095. Interview mein exact rupee-paisa nahi, **order of magnitude aur reasoning** dikhani hai: "frontier ~$20k, small ~$250, cascade ~$1k".

### Follow-ups jo interviewer pooch sakta hai

| Follow-up | Achha jawab kis taraf jaata hai |
|---|---|
| "Accuracy kaise napoge?" | Labelled eval set, slices (critical categories), weekly human review sample; LLM-as-judge sirf jahan labels mehenge hon ([aie-15](#/topic/aie-15)) |
| "Vendor down ho gaya toh?" | Fallback model (eval passed), queue + retry with backoff, tickets ko "unclassified" queue mein daalna, kabhi drop nahi |
| "Naye categories aayein toh?" | Prompt + schema enum update, eval set mein naye examples, version bump, staged rollout |
| "Cost 3x ho gaya achanak?" | Dashboards per feature: input/output split, cache hit rate, escalation rate, retries; kaunsa badla woh dhoondho |
| "Prompt injection ka risk?" | Ticket text untrusted data hai: tags mein band, output sirf enum, model ke paas koi tool nahi ([aie-17](#/topic/aie-17)) |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "sabse achha model lagao, safe rahega"

Har feature pe frontier model, reasoning max. Kya galat hai?

**Answer**: Cost 30–80x, latency kai guna, aur simple kaam (classification, extraction) pe quality ka farak aksar zero. "Safe" ka matlab hai bar define karna aur sabse sasta model chunna jo use clear kare. Frontier wahan jahan eval dikhaye ki chhota fail hota hai.

### Trap 2: per-token sasta = sasta

Model A ka price model B se 20% kam hai. Switch kiya, bill badh gaya. Kaise?

**Answer**: Cost = tokens × price. A ka tokenizer tumhare text ko zyada tokens mein todta ho, A zyada verbose ho, ya reasoning tokens zyada banaye, ya zyada retries chahiye (validation fail). Compare **apne prompts pe measured cost per successful task** se, price sheet se nahi.

### Trap 3: open-weight = free

"Model ke weights free hain, toh self-host karke API ka bill zero." Sahi?

**Answer**: Weights free hain, GPUs, ops aur khaali capacity nahi. Peak ke liye size karna padta hai, toh average utilisation kam rehta hai; kam volume pe per-token cost API se kaafi zyada. Self-host ke strong reasons aam taur pe data control, fine-tuning ya bahut steady high volume hote hain, aur licence padhna zaroori hai.

### Trap 4: leaderboard #1

"Ye model leaderboard pe #1 hai, isliye humare legal-document extraction ke liye best hoga." Kya kami hai?

**Answer**: Benchmarks contaminated ya saturated ho sakte hain, voting style ko reward karti hai, vendor numbers apne settings pe hain, aur benchmark tumhara task nahi hai. Apne labelled documents pe accuracy, cost aur latency napo; leaderboard sirf shortlist ke liye.

### Trap 5: average latency theek hai

Dashboard pe average latency 2.6 s, SLO 3 s. Sab theek?

**Answer**: Zaroori nahi. Average tail ko chhupata hai: upar ke demo mein p95 6.4 s aur 10% calls SLO se bahar thi. SLO p95/p99 pe rakho, aur tail ke reasons dekho (lambe outputs, thinking, retries, vendor queueing).

### Trap 6: cascade hamesha sasta

Cascade lagaya: small pehle, fail pe frontier. Bill pehle se zyada aaya. Kaise?

**Answer**: Escalated requests pe dono models ka paisa lagta hai: cascade per request = pehla stage + escalation rate × big. Agar pehla stage sach mein sasta nahi (jaise mid tier, big ka aadha) aur 50–60% requests escalate hoti hain, ya check khud ek LLM judge call hai, toh cascade always-big se mehenga. (Bahut saste small model pe, jaise demo mein 1/30, break-even lagbhag saari requests escalate hone pe aata hai.) Escalation rate napo; small ko prompt se behtar karo ya router se mushkil requests seedha bade pe bhejo.

### Trap 7: model ka confidence

"Small model se label ke saath confidence 0–1 maangenge, 0.8 se kam pe escalate." Kya risk hai?

**Answer**: Model ka self-reported confidence generated text hai, calibrated probability nahi: woh galat jawab pe bhi 0.95 likh sakta hai. Escalation ke liye verifiable checks (schema, rules, tests, do samples ka agreement) use karo, aur agar kisi score pe route karna hai toh pehle eval set pe dekho ki woh score sach mein errors ko alag karta hai.

### Trap 8: 12 cases pe ek case ka farak

Naye prompt ne eval set pe 83% se 92% kiya (12 cases). Ship kar dein?

**Answer**: 12 cases pe ek case = 8.3 points, toh ye farak ek ticket hai: noise ho sakta hai. Misses padho, set bada karo (aur realistic), aur close decisions pe zyada data. Saath mein cost aur latency bhi compare karo.

## Quick recap

- Categories: frontier, small/fast, open-weight, specialised (embedding, rerank, speech). Farak sirf "smartness" ka nahi: price, speed, context, modalities, features, rate limits, data terms, licence, lifecycle.
- Triangle: cost / latency / quality ek saath maximum nahi. Task se shuru: quality bar + latency SLO, phir **sabse sasta model jo dono clear kare**.
- Cost = input × price + output × price; month = × requests/day × 30. Tier sabse bada lever (30–80x), output mehenga, caching stable prefix pe, batch offline ke liye. Metric: cost per successful task.
- Latency ≈ TTFT + (thinking + output tokens) / tokens-per-sec. Output length aur thinking haavi. Streaming perceived latency ghataata hai. SLO percentiles pe, mean pe nahi.
- Cascade: small pehle, sasta check, fail pe bada. Quality = check ki quality; cost escalation rate pe depend. Self-reported confidence pe route mat karo.
- Self-host: utilisation sab kuch hai; data control/fine-tuning/steady high volume pe hi socho. Licence padho.
- Benchmarks: contamination, saturation, task mismatch, voting style bias, vendor settings, flawed tests. Ilaaj: apna eval set (accuracy + cost + p95), rule pehle.
- Lifecycle: version pin, deprecation track, model id config mein, model change = eval dobara, tokenizer change = cost dobara.

::: card
@q Frontier, small aur open-weight models mein kya farak hai, aur kab kaunsa?
@a Frontier sabse capable aur mehenga, mushkil reasoning, lamba code aur agents ke liye. Small/fast kai guna sasta aur tez, high-volume simple kaam jaise classification ya extraction ke liye. Open-weight ke weights tumhare paas, toh self-host ya hosted provider; data control, fine-tuning ya offline ke liye. Specialised models (embedding, rerank, speech) chat models nahi, pipelines ke parts hain.
:::

::: card
@q Model choose karte waqt quality ke alawa kya dekhoge?
@a Input/output price, cache aur batch discount, TTFT aur tokens/sec, context window aur max output, modalities, structured output aur tool calling support, rate limits, data residency aur retention terms, open-weight ho toh licence, aur lifecycle (version pin, deprecation). Aur sabse upar: apne data pe measured quality.
:::

::: card
@q Cost / latency / quality triangle mein decision kaise lete ho?
@a Task se shuru: pehle measurable quality bar (jaise 90% sahi, critical class pe high recall) aur latency SLO (jaise p95 TTFT < 2 s). Phir shortlist ke models ko apne eval set pe chalao, aur jo dono pass karein unme sabse sasta chuno. "Best model" nahi, "sabse sasta model jo bar clear kare".
:::

::: card
@q Ek LLM feature ka monthly cost kaise estimate karoge?
@a Per request: input tokens × input price + output tokens × output price (per-million prices ko per token mein). Phir × requests per day × 30. Input aur output alag gino, kyunki output aam taur pe kai guna mehenga. Saath mein caching (stable prefix ka read sasta), batch discount, retries, thinking tokens aur extra calls (RAG, guardrails) jodo. Order of magnitude sahi hona exact number se zyada important hai.
:::

::: card
@q Output tokens cost pe itna asar kyun daalte hain?
@a Output per token input se aam taur pe kai guna mehenga hai, aur har output token ek decode step hai toh latency bhi badhata hai. Chatty model bill aur latency dono double kar sakta hai. Prompt se length control karo ("max 3 sentences", chhota JSON), `max_tokens` sensible rakho, aur reasoning effort sirf zaroorat pe, kyunki thinking bhi output mein bill hoti hai.
:::

::: card
@q "Cost per call" ki jagah kaunsa metric rakhna chahiye aur kyun?
@a Cost per successful task: total spend / kitne kaam sahi hue. Per-call price retries, validation failures, agents ke multiple calls, RAG ke embedding/rerank calls aur thinking tokens ko chhupa deta hai. Sasta-per-call model agar zyada retries ya zyada calls maange toh per task mehenga pad sakta hai.
:::

::: card
@q LLM call ki latency ka simple model kya hai?
@a Total ≈ TTFT + (thinking tokens + output tokens) / tokens per second. TTFT mein network, queueing aur prefill aata hai; uske baad decode steady rate pe. Isliye output length aur hidden thinking latency pe haavi hain. Streaming total nahi badalta, par user pehla token TTFT pe dekh leta hai.
:::

::: card
@q LLM latency SLO average pe kyun nahi, percentile pe kyun?
@a Average kuch bahut slow calls ko chhupa deta hai ya unse kheencha jaata hai; users tail feel karte hain. p50 typical experience batata hai, p95/p99 worst common experience. SLO p95/p99 pe likho, aur dhyan rakho ki p99 ke liye bahut saare samples chahiye: 20 samples pe p99 bas max hai.
:::

::: card
@q Model cascade kya hai aur kab fayda deta hai?
@a Pehle small model, uske output pe ek sasta check (schema, business rules, tests, ya do samples ka agreement), aur check fail ho toh frontier model. Fayda tab jab zyaadatar requests small pe hi pass ho jaayein: cost kaafi kam, average latency bhi kam. Escalated requests pe dono calls ka cost aur latency lagta hai, aur cascade ki quality utni hi hai jitna achha check.
:::

::: card
@q Cascade mein escalation ke liye model ka self-reported confidence kyun nahi?
@a Model jo "confidence: 0.95" likhta hai woh generated text hai, calibrated probability nahi; galat jawab pe bhi high likh sakta hai. Verifiable checks better hain: output schema, rules, tests, ya multiple samples ka agreement. Kisi score pe route karna ho toh pehle eval set pe prove karo ki woh errors ko sach mein alag karta hai.
:::

::: card
@q Router aur cascade mein kya farak hai?
@a Router request dekh ke pehle hi model chunta hai: rules (attachment hai, premium user) ya ek sasta classifier. Cascade sab ko pehle small pe bhejta hai aur jawab check karke zaroorat pe escalate karta hai. Router ek hi call karta hai par galat routing ka risk hai; cascade jawab dekh ke decide karta hai par escalated requests pe do calls. Dono saath bhi lagte hain.
:::

::: card
@q Open-weight model self-host karna kab samajhdaari hai?
@a Jab data VPC se bahar nahi ja sakta, fine-tuning ya weights pe control chahiye, offline/edge chahiye, ya volume itna steady aur bada hai ki GPUs zyaadatar busy rahein. Keemat: GPUs, serving stack, on-call, upgrades, apne evals aur safety, aur aam taur pe best frontier se neeche quality ceiling. Low ya spiky traffic pe hosted API aksar sasta hai. Licence pehle padho.
:::

::: card
@q Self-hosting ke cost maths mein utilisation itna important kyun hai?
@a API mein tum use ka paisa dete ho, self-host mein capacity ka. Peak traffic ke liye nodes size karne padte hain aur HA ke liye minimum do, toh average utilisation kaafi kam rehta hai (peak average ka 3x ho toh ~33% se upar nahi). Khaali GPU ka bhi bill aata hai, toh effective per-token cost full-utilisation wale number se kai guna hota hai. Break-even volume nikaalo, sasta small API ho toh aksar break-even aata hi nahi.
:::

::: card
@q Public benchmarks model choose karne ke liye kyun kaafi nahi?
@a Contamination (test data training mein aa gaya), saturation (top models sab 90%+, farak noise), benchmark tumhara task nahi, arena voting mein style bias aur selective disclosure, vendor-reported numbers alag settings pe, aur kabhi benchmark ke tests hi flawed. Benchmarks se shortlist banao, decision apne labelled data pe accuracy, cost aur latency se.
:::

::: card
@q Model selection ke liye chhota eval harness kaise banaoge?
@a 30–100 real, anonymised examples aur har ek ka expected answer. Script jo har candidate model pe chale aur accuracy, cost per 1k requests aur p50/p95 latency print kare, aur misses bhi dikhaye. Decision rule pehle likho (jaise "sabse sasta jo ≥ 90% aur p95 ≤ 2 s"). Chhote set pe ek case kai points ka hota hai, toh close decisions ke liye set bada karo. Har model ya prompt change pe dobara chalao.
:::

::: card
@q Naya model aaya hai jo leaderboard pe top hai. Switch karne ka process kya hoga?
@a Pehle apne eval set pe chalao: accuracy, measured token cost (tokenizer alag ho sakta hai), p95 latency, aur misses padho. Prompt ko naye model ke liye thoda adjust karna pad sakta hai. Pass ho toh shadow traffic ya chhota percentage rollout, quality aur cost dashboards dekho, phir switch. Model id config mein ho toh rollback ek config change.
:::

::: card
@q Model versions aur deprecation ko production mein kaise handle karte ho?
@a Exact version/snapshot pin karo, "latest" alias nahi, taaki behaviour chupchaap na badle. Model id config mein per feature. Vendor ka deprecation schedule track karo aur retirement se pehle naye model pe evals chalao. Model change ko prompt change ki tarah treat karo (eval, staged rollout, version logging), aur tokenizer badle toh cost estimates dobara napo.
:::

::: card
@q Ek high-volume classifier (2M tickets/month) ke liye model choice ka reasoning kya hoga?
@a Kaam input-heavy aur output-tiny hai (label JSON), toh small model ka sweet spot. Same label definitions aur few-shot prefix har call pe, toh prompt caching. Structured output enum ke saath, aur sasta check pe frontier escalation (cascade). Eval set pe accuracy bar aur critical class ka recall decide karo, escalation rate napo. Illustrative maths mein frontier ~$20k/month vs cascade ~$1k. Backfill batch API pe.
:::

::: card
@q Thinking/reasoning effort model choice ko kaise badalta hai?
@a Ek hi model ko zyada effort do toh mushkil tasks pe quality badhti hai, par hidden thinking tokens output mein bill hote hain aur pehla dikhne wala token der se aata hai. Isliye effort bhi ek tier jaisa knob hai: simple extraction pe low ya off, multi-step reasoning pe high. Isse bhi eval set pe napo, guess mat karo.
:::

::: card
@q Model ka context window bahut bada hai. Phir bhi sab kuch prompt mein kyun nahi daalte?
@a Har request ka input cost aur prefill latency input ke saath badhta hai, kuch vendors ek limit ke upar long-context ka mehenga rate lagate hain, aur models lambe context ke beech ki information kam achhi tarah use karte hain. Max output bhi alag, chhoti limit hai. Isliye typical aur worst-case input napo, aur retrieval se sirf relevant hissa bhejo.
:::

::: quiz
@q Ek feature mein har request 2,000 input aur 300 output tokens ki hai. Illustrative price $3 input aur $15 output per million tokens. Ek request ka cost kitna hai?
@options
- $0.0060
- $0.0105
- $0.0309
- $0.0045
@answer 2
@explain 2,000 × $3 / 1M = $0.006 aur 300 × $15 / 1M = $0.0045, jod = $0.0105. $0.0060 sirf input hai, $0.0045 sirf output, aur $0.0309 input aur output ke prices ulte lagane se aata hai (2,000 × $15 + 300 × $3).
:::

::: quiz
@q Ek model input token ke liye $1 aur output token ke liye $5 per million leta hai. Kaunsa change usually cost pe sabse kam asar daalega?
@options
- Average output 900 se 300 tokens karna
- Sasta tier ka model jo quality bar clear karta hai
- System prompt mein ek extra line jo 20 input tokens jodti hai
- Stable prefix pe prompt caching
@answer 3
@explain 20 input tokens per request bahut chhota hai. Output 600 tokens kam karna (jo 5x mehenga hai), tier badalna (aksar 10x+), aur bade stable prefix ki caching sab badi bachat dete hain.
:::

::: quiz
@q Ek endpoint ke 20 latency samples ka mean 2.6 s hai, par p95 6.4 s. SLO "p95 < 3 s" hai. Kya conclusion hai?
@options
- SLO pass hai kyunki mean 3 s se kam hai
- p95 hamesha mean ka double hota hai, toh ye normal hai
- 20 samples pe percentile nahi nikal sakte, toh kuch nahi keh sakte
- SLO fail hai; tail slow calls ki wajah dhoondhni chahiye
@answer 4
@explain SLO p95 pe hai, aur p95 6.4 s hai, toh fail. Mean tail ko chhupata hai. 20 samples pe p95 nikal sakte ho (p99 ke liye zyada chahiye), aur p95 aur mean ka koi fixed ratio nahi.
:::

::: quiz
@q Illustrative model: TTFT 1.2 s, 60 tokens/sec, aur model jawab se pehle 600 hidden thinking tokens banata hai. User ko pehla dikhne wala token kab dikhega?
@options
- 11.2 s
- 10 s
- 1.2 s
- 0.6 s
@answer 1
@explain Thinking tokens bhi generate hote hain: 600 / 60 = 10 s, plus TTFT 1.2 s = 11.2 s. 1.2 s tab hota jab thinking na ho. Isi wajah se user-facing chat pe reasoning effort sochke rakhte hain.
:::

::: quiz
@q Cascade (small pehle, check fail pe frontier) ka total cost kis cheez pe sabse zyada depend karta hai?
@options
- Frontier model ka context window
- Escalation rate: kitni requests check fail karke frontier tak jaati hain
- Small model ka tokenizer vocabulary size
- Streaming on hai ya off
@answer 2
@explain Har request small ka cost deti hai, aur escalated requests frontier ka bhi. Escalation rate zyada ho toh cascade always-big se bhi mehenga ho sakta hai. Context window, vocab size aur streaming cost ka main driver nahi.
:::

::: quiz
@q Cascade mein escalation ke liye sabse bharosemand signal kaunsa hai?
@options
- Model ka apna likha "confidence: 0.0–1.0"
- Jawab ki length
- Verifiable check: output schema, business rules, ya code ke tests
- Request kis time aayi
@answer 3
@explain Verifiable checks seedha batate hain ki output galat ya invalid hai. Self-reported confidence generated text hai aur calibrated nahi hota. Length aur time ka correctness se direct relation nahi.
:::

::: quiz
@q Self-hosted open-weight model ke liye nodes peak traffic ke hisaab se size kiye, peak average ka 3x hai, aur minimum 2 nodes hain. Kya expect karna chahiye?
@options
- Average utilisation lagbhag 33% ya usse kam, toh effective per-token cost full-utilisation number se kaafi zyada
- GPUs hamesha 100% busy rahenge, toh per-token cost sabse kam
- Self-host hamesha API se sasta padega kyunki weights free hain
- Peak ka traffic pe koi asar nahi
@answer 1
@explain Peak ke liye size karne pe average pe zyaadatar capacity khaali rehti hai, aur khaali GPU ka bhi bill aata hai. Weights free hain par GPUs aur ops nahi, aur kam volume pe hosted API aksar sasta hota hai.
:::

::: quiz
@q Ek coding benchmark ke baare mein pata chala ki models original human-written fix reproduce kar dete hain aur kai test cases sahi solutions ko reject karte hain. Iska model selection pe kya matlab hai?
@options
- Benchmark score capability ka bharosemand measure hai
- Benchmark tabhi galat hai jab model chhota ho
- Sirf open-weight models ke scores galat hain
- Score contamination aur flawed tests se bigad sakta hai; apne task pe eval karo
@answer 4
@explain Fix yaad hona contamination ka sign hai, aur galat test cases score ko kuch aur hi napwate hain. Ye har tarah ke model pe lagta hai, size ya licence se farak nahi padta. Isliye decision apne labelled data pe lo.
:::

::: quiz
@q 12-case eval set pe naya prompt 83.3% se 91.7% le gaya. Sabse sahi interpretation?
@options
- Ye bada, statistically pakka improvement hai, ship karo
- 12 cases kaafi hain agar unme sab categories hon
- Eval sets pe percentages ka matlab nahi hota
- Ye ek hi case ka farak hai (har case 8.3 points); misses padho aur set bada karke dobara check karo
@answer 4
@explain 12 cases pe ek case = 8.3 points, toh ye farak noise ho sakta hai. Misses ka pattern dekho aur close decision ke liye zyada (realistic) cases lo. Percentages kaam ke hain, bas chhote sets pe sirf bade farak pe bharosa karo.
:::

::: quiz
@q Production mein model id kahan aur kaise rakhna chahiye?
@options
- Config mein exact pinned version per feature, aur change se pehle evals
- Code mein hard-coded "latest" alias, taaki hamesha naya model mile
- Har request pe random model, taaki load bate
- User ke browser mein, taaki user khud chune
@answer 1
@explain Pinned version behaviour ko chupchaap badalne se rokta hai, config switch aur rollback ko deploy-free banata hai, aur evals change ko safe banate hain. "latest" alias bina eval ke behaviour badal deta hai, random model quality unpredictable karta hai, aur browser mein model choice/keys rakhna security aur cost dono ka risk hai.
:::
