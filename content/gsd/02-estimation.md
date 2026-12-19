# Token and GPU estimation

[hld-07](#/topic/hld-07) ne estimation ka toolkit diya: units, per-day se per-second, peak factor, storage, aur "har number ke baad ek isliye". [aie-03](#/topic/aie-03) ne ek LLM call ka cost aur latency maths sikhaya, routing aur open-weight self-hosting ka break-even bhi. [aie-01](#/topic/aie-01) ne prefill vs decode aur KV cache ka formula. GenAI design round mein ye sab **ek saath, 3–5 minute mein, whiteboard pe** chahiye: "50 lakh DAU wale fintech app mein assistant daalna hai. Kitne tokens, kitna bill, provider ki rate limit bachegi, aur khud host karein toh kitne GPUs?" Ye chapter wahi interview-speed method hai, plus self-hosting ka **GPU maths** jo aie-03 ne sirf chhua tha: weights kitni memory lete hain, KV cache kitne sequences ek saath chalne deta hai, decode speed memory bandwidth se kyun bandhi hai, prefill FLOPs se, aur ek target load ke liye kitne GPUs.

Har [gsd-01](#/topic/gsd-01) design ka "Back-of-the-envelope estimates" section isi method se banta hai, aur gsd-01 ke paanch sawaalon mein se **Cost** aur **Latency** ke numbers yahin se aate hain. Order: request ke tokens ki anatomy → tokens se bill → rate limits aur concurrency → latency budget → self-hosting maths → GPUs for a target load → non-LLM parts (embeddings, vectors, traces) → ek poora worked example → interview traps. Saare demos illustrative numbers pe chalte hain: prices frontier $6 / $30, mid $3 / $15, small $0.20 / $1.00 per million input/output tokens (aie-03 wale hi), cache read 0.1x, batch 0.5x, embeddings $0.10 per million; aur ek illustrative **"80 GB, ~3.35 TB/s, ~1,000 dense BF16 TFLOPS (~2,000 dense FP8)" H100-class GPU, $6 per GPU-hour**. Asli specs aur daam sirf dated note boxes mein.

## Estimation ka flow: paanch numbers

Classic HLD mein QPS, storage aur bandwidth nikaalte the. GenAI design mein paanch numbers chahiye, aur har ek koi decision chalata hai:

| Number | Kaise nikalta hai | Kaunsa decision badalta hai |
|---|---|---|
| Tokens per request (input aur output alag) | Request ki anatomy (agla section) | Context budget, caching layout, model tier |
| Cost per month, aur per user per month | Tokens × price × volume | Feature viable hai ya nahi; routing, caching, free tier ki limits |
| Peak tokens per minute | Peak req/s × 60 × tokens | Provider tier, provisioned throughput, multi-provider gateway ([gsd-d05](#/topic/gsd-d05)) |
| Concurrency (open streams, agent runs) | Little's law | Connection handling, SSE infra, durable state |
| GPUs (sirf self-host pe) | Peak tokens/s ÷ ek replica ki capacity | Self-host vs API, GPU budget |

```mermaid
flowchart LR
    U["DAU x adoption x messages"] --> R["calls per day"]
    A["tokens per call, in and out"] --> T["tokens per day"]
    R --> T
    T --> C["cost per month"]
    C --> V["cost per user vs ARPU"]
    R --> P["peak calls per second"]
    P --> L["peak TPM vs rate limits"]
    P --> S["open streams, Little's law"]
    P --> G["GPUs if self-hosted"]
```

Whiteboard ke ek corner mein ye block banao aur poore interview mein usi ko refer karo ([hld-07](#/topic/hld-07) ka style):

```text
Assumptions : DAU, adoption %, messages/user/day, LLM calls per message, peak = 3x average
Per call    : input = cacheable prefix + variable part; output; reasoning tokens?
Per day     : calls/day; input and output tokens/day
Cost        : $/call -> $/day -> $/month -> $/user/month vs ARPU
Limits      : peak calls/s -> RPM, input TPM (uncached), output TPM vs the account tier
Concurrency : peak req/s x seconds per request = requests in flight, open streams
Self-host?  : peak tokens/s -> replicas -> GPUs -> $/month at a real utilisation
=> one decision line: "API + caching + routing; self-host only if ..."
```

Conventions wahi jo hld-07 mein the: **per second = per day / 10^5** (1 din ≈ 1 lakh seconds), **peak = 3x average** jab tak product kuch aur na kahe, aggressively round karo, aur ranges bolo ("~2–3 lakh dollars a month", "~200 open streams").

## Ek request ke tokens: anatomy

Cost aur latency dono tokens se chalte hain, toh pehla kaam: ek request mein jaata kya hai? Interviewer "tokens per request?" poochhe toh ek number mat bolo, **components** bolo. Har component ka size alag tarah se badhta hai, aur kuch cache ho sakte hain:

| Component | Typical size (illustrative) | Har call pe? | Cacheable? | Dhyan rakho |
|---|---|---|---|---|
| System prompt (rules, persona, format) | 500–2,000 | Haan | Haan, stable prefix | Lamba prompt har call pe paisa leta hai, cache ho toh 0.1x |
| Tool schemas | 100–300 per tool; 10 tools ≈ 1k–3k | Jab tools on hon | Haan | Provider ka apna hidden tool prompt bhi judta hai (note box) |
| Few-shot examples | 200–1,500 | Haan | Haan | Stable rakho, prefix ke andar |
| Conversation history | Har turn ke saath badhti hai | Haan | Prefix ka hissa ho toh | Lambi chat ka sabse bada hissa (neeche "quadratic") |
| Retrieved context (RAG chunks) | 5–10 chunks × 300–500 | RAG mein | Nahi, har query alag | Kam par behtar chunks ([aie-10](#/topic/aie-10)) |
| Tool results | 100–5,000 per result | Agent steps mein | Nahi | Trim karo ([aie-07](#/topic/aie-07)) |
| User message | 20–200 | Haan | Nahi | Hinglish mein zyada tokens (neeche) |
| Visible output | 15 (ek label) se 2,000 (report) | Haan | Nahi | Illustrative price input ka 5x |
| Reasoning ("thinking") tokens | 0 se hazaaron | Reasoning models pe | Nahi | Output rate pe bill, user ko dikhte nahi |
| Images, PDF pages, audio | Pixels, pages, seconds se | Multimodal | Kabhi-kabhi | Formulas neeche |

### Workload ke hisaab se typical sizes

Interview mein har baar zero se mat gino. Ye planning defaults yaad rakho (illustrative; asli numbers apne prompts pe count karke):

| Workload | Input per call | Output per call | Calls per user action |
|---|---|---|---|
| Classification / routing | 500–2,000 (aie-03 ka classifier: ~1,600) | 5–20 | 1 |
| Chat turn (consumer) | 1,000–4,000, turns ke saath badhta | 200–500 | 1 |
| RAG answer | 3,000–6,000 (system + 5–10 chunks + question) | 200–400 | 1, plus ek embedding call |
| Agent task | 3,000–20,000 per step, trajectory ke saath badhta | 50–300 (tool calls chhote) | 10–50 steps ([aie-12](#/topic/aie-12)) |
| Document extraction | per page ~500–4,500 (text + page image; vendor aur detail level pe depend) × pages | 300–1,000 (JSON) | 1–2 (extract, phir validate) |
| Voice turn | Transcript + poori history har turn pe | 50–150 (bola hua jawab chhota) | 1 per turn ([gsd-d11](#/topic/gsd-d11)) |

Do baatein yahin se nikalti hain. Pehli, **agent task ek request nahi, 10–50 requests hai**: per-task tokens 50k–500k tak jaate hain, isliye agents ka estimate per *task* karo ([gsd-d12](#/topic/gsd-d12)). Doosri, ek user message ke peeche aksar **ek se zyada LLM calls** hote hain (tool chunna, phir jawab; guardrail check; query rewrite). Estimate mein "calls per message" ek alag line rakho, warna bill 1.5–3x kam aayega.

### Reasoning tokens: chhupa hua output

Reasoning models jawab se pehle "sochte" hain, aur ye thinking tokens **output ke rate pe** bill hote hain, chahe user unhe dekhe ya nahi. Mid tier pe ek request: 2,000 input + 300 output = 2,000 × $3/M + 300 × $15/M = **$0.0105**. Wahi jawab 2,000 thinking tokens ke saath: output ab 2,300 tokens, cost $0.006 + $0.0345 = **$0.0405, yaani 3.9x**. Latency bhi: 90 tokens/s pe 2,000 thinking tokens ≈ 22 s, pehle dikhne wale token se pehle ([aie-02](#/topic/aie-02), [aie-03](#/topic/aie-03)). Isliye estimate mein output ko do hisson mein likho: `visible + reasoning`, aur reasoning effort ko ek design knob ki tarah treat karo: user-facing hot path pe low, offline ya mushkil kaam pe high.

### Language: Hinglish aur Indian languages

English ke liye rule of thumb: **1 token ≈ 4 characters ≈ 0.75 words**. Hinglish (romanised Hindi) aur Indian scripts aksar zyada tokens lete hain, aur kitne zyada ye tokenizer pe depend karta hai. Indian product ke estimate mein do kaam karo: (1) Hinglish/regional share ke liye ek buffer lagao (jaise 1.5x; note box mein ek-sentence measurement), aur (2) launch se pehle apne asli messages ko har candidate model ke tokenizer se gino ([aie-01](#/topic/aie-01)). Tokenizer badla toh same text ke tokens badle, toh model change ke saath cost estimate bhi dobara.

### Images, PDFs aur audio

Text ke alawa input ka hisaab bhi seedha hai, bas unit alag hai:

- **Image**: model image ko chhote square patches mein todta hai, toh tokens ≈ (width / patch) × (height / patch), yaani **pixel area ke saath badhte hain**. Badi image pehle ek max size tak downscale hoti hai, toh ek cap bhi hai. Estimate: "kitne pixels bhej raha hoon, aur kya utne chahiye?" OCR ko high detail chahiye, "photo mein kya hai" ko nahi.
- **PDF page**: aksar do cheezein ek saath jaati hain: page ka extracted text **aur** page ki image. Toh per page = text tokens + image tokens, × pages. Dense 30-page contract ek hi request mein bada ho jaata hai ([gsd-d10](#/topic/gsd-d10)).
- **Audio**: tokens per second of audio, aur input/output ke rates alag ho sakte hain. Speech-to-speech session mein har turn pe poori conversation dobara jaati hai, toh voice ki history bhi text jaisi hi badhti hai ([gsd-d11](#/topic/gsd-d11)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md B6, B7, B8, T44, T45, T46, T47, T5, L8):
- **Language**: OpenAI ka English rule: 1 token ≈ 4 characters ≈ 3/4 word. Research (Petrov et al., NeurIPS 2023) mein same translated text ka token count languages ke beech **15x tak** alag mila. Hamara ek-sentence measurement (tiktoken, illustrative): English 19 tokens, romanised Hinglish 29 (o200k vocabulary, ~1.5x); Devanagari Hindi o200k pe 24 par purane cl100k pe 82. Naye vocabularies ne Devanagari ka penalty bahut kam kiya hai, romanised Hindi ka thoda hi (cl100k pe 34, o200k pe 29).
- **Claude images**: 28×28-pixel patches, tokens = ⌈width/28⌉ × ⌈height/28⌉, toh 1000×1000 = 1,296 tokens; standard tier pe badi images long edge 1,568 px / 1,568 tokens tak downscale (high-resolution tier, Claude 4.7 aur baad: 2,576 px / 4,784 tokens). **Claude PDF**: har page ka text (typically 1,500–3,000 tokens) + page image (max 1,568 visual tokens); toh 10 pages ≈ 31k–46k input tokens (hamara arithmetic).
- **OpenAI images** (naye models): 32×32 patches × model factor (1.2, jaise gpt-6-astra aur GPT-5.x): 1024×1024 `high` = 1,024 patches → 1,229 tokens. **Gemini**: PDF page ~560 tokens default (`medium`; `low` 280, `high` 1,120), audio 32 tokens/s, video 263 tokens/s.
- **OpenAI Realtime audio**: user audio 1 token per 100 ms (1 minute ≈ 600 tokens), assistant audio 1 token per 50 ms (≈ 1,200 per minute); har response pe poori conversation jaati hai, aur docs truncation ke liye `retention_ratio` < 1 suggest karte hain taaki har turn pe cache na toote (neeche ka "trim in chunks" idea).
- **Tool overhead**: `tools` set karte hi Anthropic API ek hidden tool-use system prompt jodta hai (current models pe 286 tokens, `auto`/`none` ke saath), aur tool names, descriptions, schemas aur har `tool_use`/`tool_result` block normal input tokens mein bill hote hain.
:::

## Request se bill tak

### Formula, poora

Base formula [aie-03](#/topic/aie-03) mein hai (input × price + output × price, × requests). Design estimate ke liye usme teen cheezein jodo: cache reads/writes, reasoning tokens, aur **calls** (messages nahi):

```text
cost per call  = uncached_in x p_in + cache_read x (0.1 x p_in) + cache_write x (1.25 x p_in)
               + (visible_out + reasoning_out) x p_out
cost per day   = cost per call x LLM calls per day      (calls, not messages: tool loops add calls)
cost per month = cost per day x 30
cost per user  = cost per call x calls per user per active day x active days per month
```

Cache write ka 1.25x aur read ka 0.1x illustrative multipliers hain ([aie-07](#/topic/aie-07) mein detail). Jab ek bada prefix (system prompt + tools) saare users share karte hain aur traffic lagataar hai, toh cache hamesha warm rehta hai aur writes ka hissa negligible: estimate mein sirf reads gino. Per-user conversation history ka cache sirf us user ke agle turn pe hit hota hai, toh wahan writes bhi gino (neeche ka demo).

### Per user per month vs revenue

Finance ka pehla sawaal: "ek user humein kitne ka padta hai?" Yahi **unit economics** hai. Per-user cost ko ARPU (average revenue per user) ya plan price se compare karo:

- Feature sab users ke liye free hai, toh cost **har DAU pe** baant ke dekho, sirf feature users pe nahi.
- Average pe mat ruko: kuch heavy users (lambe chats, lambe documents, agents) bill ka bada hissa ho sakte hain. Distribution napo, aur per-user quotas / fair-use limits rakho ([gsd-d01](#/topic/gsd-d01)).
- "Active days per month" asli usage se lo: har user roz nahi aata.

### Das guna wale levers

Bill kam karna ho toh in levers ko **is order mein** socho. Model tier akela 10x se zyada ka farak la sakta hai; baaki levers 1.5–4x ke hain, par jud ke bade ho jaate hain:

| Lever | Typical asar (illustrative) | Kahan detail |
|---|---|---|
| Model tier: small model jahan eval pass kare | Frontier vs small ~30x per call | [aie-03](#/topic/aie-03) |
| Routing / cascade: aasaan calls small pe | Worked example mein ~2.3x | [aie-03](#/topic/aie-03), [gsd-d05](#/topic/gsd-d05) |
| Output length: "be brief", chhota JSON, `max_tokens` | Output input se 5x mehenga; chatty jawab bill double kar deta hai | [aie-06](#/topic/aie-06) |
| Context size: kam chunks, history trim | Input aadha toh input bill aadha | [aie-07](#/topic/aie-07), [aie-10](#/topic/aie-10) |
| Prompt caching: stable prefix pehle | Prefix ka input 0.1x pe | [aie-07](#/topic/aie-07) |
| Batch API: jo real-time nahi hai | 0.5x | [aie-05](#/topic/aie-05) |
| Reasoning effort | Thinking tokens output rate pe; low effort = kam bill | [aie-02](#/topic/aie-02) |

### Chat history: chhupa hua quadratic

API stateless hai, toh har turn pe poori history dobara jaati hai ([aie-05](#/topic/aie-05)). aie-05 ke demo mein 10 turns pe input 2.6x hua tha. Estimation ke liye iska closed form yaad rakho:

```text
input at turn k      = S + (k - 1) x t + u       S = system + tools, u = user message, t = u + reply
total over N turns   = N x (S + u) + t x N(N - 1) / 2        -> grows with N squared
```

Matlab conversation 4x lambi hui toh input tokens ~10x. Neeche ek 40-turn chat: 2,000-token prefix (system + tools), 60-token user messages, 300-token replies, mid tier prices, aur chaar strategies:

- **A**: poori history, koi cache nahi.
- **B**: poori history, cache warm (user TTL ke andar reply karta hai): har turn pichhli poori request cache se padhta hai aur naya tail likhta hai.
- **C**: sliding window: sirf utne pichhle turns jo 3,000 tokens mein aayein. Window har turn khisakti hai, toh history ka prefix har turn badalta hai aur sirf system prompt cache hota hai.
- **D**: trim in chunks: history ko 6,000 tokens tak badhne do, phir ek jhatke mein 3,000 tak kaato. Do cuts ke beech prefix stable rehta hai, toh cache chalta rehta hai.

```java run
import java.util.*;

public class Main {
    // illustrative mid-tier prices (USD per million tokens) and cache multipliers, not any vendor's real price list
    static final double IN = 3.00, OUT = 15.00, CACHE_READ = 0.10, CACHE_WRITE = 1.25;
    static final int SYSTEM = 2_000;            // system prompt + tool schemas: identical on every turn
    static final int USER = 60, REPLY = 300;    // one user message, one assistant reply
    static final int PAIR = USER + REPLY;       // history grows by this much per turn
    static final int TURNS = 40;
    static final int LOW = 3_000, HIGH = 6_000; // history budgets used by the trimming strategies

    // What one request sends: tokens read from the cache, tokens written to it, plain uncached tokens.
    record Call(int read, int write, int plain) {
        int sent() { return read + write + plain; }
        double usd() { return (read * CACHE_READ * IN + write * CACHE_WRITE * IN + plain * IN + REPLY * OUT) / 1e6; }
    }

    interface Strategy { Call turn(int k); }    // k = 1..TURNS

    public static void main(String[] args) {
        Map<String, Strategy> strategies = new LinkedHashMap<>();

        // A: send everything, no cache
        strategies.put("A full history", k -> new Call(0, 0, SYSTEM + (k - 1) * PAIR + USER));

        // B: send everything, cache warm: this turn reads the whole previous request, writes the new tail
        strategies.put("B full + cache", k -> {
            int sent = SYSTEM + (k - 1) * PAIR + USER;
            int prev = k == 1 ? 0 : SYSTEM + (k - 2) * PAIR + USER;
            return new Call(prev, sent - prev, 0);
        });

        // C: sliding window, last turns that fit in LOW; the window shifts every turn, so only SYSTEM is cacheable
        strategies.put("C sliding window", k -> {
            int kept = Math.min(k - 1, LOW / PAIR);
            int rest = kept * PAIR + USER;
            return k == 1 ? new Call(0, SYSTEM, rest) : new Call(SYSTEM, 0, rest);
        });

        // D: let history grow to HIGH, then cut back to LOW in one go; between cuts the prefix is stable
        int[] kept = new int[TURNS + 1];
        boolean[] cut = new boolean[TURNS + 1];
        for (int k = 2; k <= TURNS; k++) {
            kept[k] = kept[k - 1] + 1;
            if (kept[k] * PAIR > HIGH) { kept[k] = LOW / PAIR; cut[k] = true; }
        }
        strategies.put("D trim in chunks", k -> {
            int sent = SYSTEM + kept[k] * PAIR + USER;
            if (k == 1) return new Call(0, sent, 0);
            if (cut[k]) return new Call(SYSTEM, sent - SYSTEM, 0);       // prefix changed: rebuild the cache once
            int prev = SYSTEM + kept[k - 1] * PAIR + USER;
            return new Call(prev, sent - prev, 0);
        });

        System.out.println("input tokens sent per request");
        System.out.printf("%-18s", "turn");
        for (int k : new int[] {1, 10, 20, 30, 40}) System.out.printf("%8d", k);
        System.out.println();
        for (var e : strategies.entrySet()) {
            System.out.printf("%-18s", e.getKey());
            for (int k : new int[] {1, 10, 20, 30, 40}) System.out.printf("%8d", e.getValue().turn(k).sent());
            System.out.println();
        }

        System.out.println();
        System.out.printf("%-18s %14s %13s %12s %20s%n", "whole 40-turn chat", "input sent", "cache reads", "$ per chat", "$/month, 1 lakh/day");
        for (var e : strategies.entrySet()) {
            long sent = 0, read = 0;
            double usd = 0;
            for (int k = 1; k <= TURNS; k++) {
                Call c = e.getValue().turn(k);
                sent += c.sent();
                read += c.read();
                usd += c.usd();
            }
            System.out.printf(Locale.ROOT, "%-18s %14d %13d %12.4f %,20.0f%n", e.getKey(), sent, read, usd, usd * 100_000 * 30);
        }

        System.out.println();
        for (int n : new int[] {10, 20, 40}) {        // closed form for A: N x (S + u) + t x N(N-1)/2
            long total = (long) n * (SYSTEM + USER) + (long) PAIR * n * (n - 1) / 2;
            System.out.printf("A, %2d turns: %,9d input tokens (closed form)%n", n, total);
        }
        System.out.println("output tokens per chat: " + TURNS * REPLY + ", same for every strategy");
        System.out.print("D cuts history at turns:");
        for (int k = 1; k <= TURNS; k++) if (cut[k]) System.out.print(" " + k);
        System.out.println();
    }
}
```

```output
input tokens sent per request
turn                     1      10      20      30      40
A full history        2060    5300    8900   12500   16100
B full + cache        2060    5300    8900   12500   16100
C sliding window      2060    4940    4940    4940    4940
D trim in chunks      2060    5300    5660    6020    6380

whole 40-turn chat     input sent   cache reads   $ per chat  $/month, 1 lakh/day
A full history             363200             0       1.2696            3,808,800
B full + cache             363200        347100       0.3445            1,033,515
C sliding window           184640         78000       0.5248            1,574,460
D trim in chunks           227120        203280       0.3304              991,152

A, 10 turns:    36,800 input tokens (closed form)
A, 20 turns:   109,600 input tokens (closed form)
A, 40 turns:   363,200 input tokens (closed form)
output tokens per chat: 12000, same for every strategy
D cuts history at turns: 18 27 36
```

Output padho:

- **Quadratic dikh gaya**: A mein 10 turns = 36,800 input tokens, 40 turns = 363,200. Turns 4x, tokens ~10x. Turn 40 pe ek request 16,100 tokens ki hai, jabki user ne sirf 60 tokens likhe. Output (12,000 tokens) bill ka chhota hissa hai: $0.18 out of $1.27.
- **Caching sabse bada single lever (B)**: same tokens bheje, par $1.27 se $0.34, yaani 73% kam, kyunki 347,100 tokens cache se 0.1x pe padhe gaye.
- **Sliding window ka ulta asar (C)**: B se aadhe tokens bheje (184,640 vs 363,200), phir bhi **B se mehenga** ($0.52 vs $0.34). Window har turn khisakti hai, toh prefix har turn naya, aur sirf 2,000-token system prompt cache hua. Trimming tokens kam karta hai, par galat tareeke se kiya toh cache tod deta hai. (Demo saadgi ke liye turns 2–9 pe bhi, jab window abhi bhari nahi, history cache nahi karta; unhe cache karo toh bhi C ~$0.50 per chat, B se mehenga.)
- **D dono ka fayda leta hai**: ek request kabhi ~7.8k tokens se upar nahi gayi (history 6,000 tak, plus prefix), cuts sirf turn 18, 27, 36 pe (wahan ek baar cache dobara banta hai), aur cost sabse kam: $0.33. Rule: **trim in chunks, not every turn**.
- Scale pe: 1 lakh aisi 40-turn chats roz = A pe ~$38 lakh (3.8 million) a month, D pe ~$10 lakh (1 million). Par zyaadatar chats chhoti hoti hain: turns ka distribution napo, sab chats ko 40-turn mat maano.
- Quality ka hisaab alag: trimming purane facts (order id, user ka naam) gira sakta hai. Pinned facts aur summaries [aie-07](#/topic/aie-07), [aie-14](#/topic/aie-14) aur [mc-f14](#/topic/mc-f14) mein.

## Rate limits aur concurrency

### Peak tokens per minute vs provider limits

Provider limits requests ke saath **tokens per minute** pe bhi hote hain, aur input aur output ke alag ([aie-05](#/topic/aie-05)). Peak pe gino, average pe nahi:

```text
RPM        = peak requests/s x 60
input TPM  = RPM x input tokens per request      (some providers count only uncached input)
output TPM = RPM x output tokens per request
```

Example: ek RAG app ka peak 150 req/s, 5,000 input aur 400 output tokens per request. RPM = 9,000, input TPM = **4.5 crore (45 million)**, output TPM = **36 lakh (3.6 million)**. Ye kisi bhi default account tier se kaafi upar ho sakta hai. Jab limit kam pade, options is order mein:

1. **Caching**: agar provider sirf uncached input ginta hai, toh cached prefix limit ka headroom bhi bachata hai (aie-03 ke demo mein 96% se 24%).
2. **Chhota output aur routing**: small model ki limits aksar alag hoti hain, aur chhota output OTPM bachata hai.
3. **Higher tier ya provisioned throughput**: fixed capacity kharido (note box).
4. **Multiple regions/providers ek LLM gateway ke peeche**, per-feature quotas ke saath, taaki ek feature saari company ki limit na kha jaaye ([gsd-d05](#/topic/gsd-d05)).
5. **Jo real-time nahi, use queue + batch** pe daalo ([hld-18](#/topic/hld-18)).

Launch day ka ek aur sawaal: kuch providers limit ke saath **ramp rate** bhi lagate hain (traffic kitni tezi se badh sakta hai). Big-bang launch se pehle provider se baat karo, ya traffic dheere badhao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F5, S34, S38): Anthropic ke limits RPM, ITPM aur OTPM per model class hain (token bucket, continuous refill), aur ITPM sirf uncached input ginta hai. OpenAI ka Fast mode (pehle "Priority processing", 30 Jul 2026 ko rename) 1M input TPM se upar traffic ko har 15 minute mein 50% se zyada badhne nahi deta; zyada hua toh request standard speed aur price pe downgrade ho jaati hai. Provisioned throughput: Azure Foundry PTUs, Amazon Bedrock Model Units (tokens per minute per MU, hourly billing), Google Vertex AI ka fixed-term subscription. Asli numbers apne account ke console aur rate-limit headers se lo.
:::

### Little's law: open streams aur agent runs

Little's law ([hld-04](#/topic/hld-04)): **system mein ek saath items = arrival rate × har item ka time**. LLM products mein ye do jagah lagta hai:

- **Open streams**: stream ka time = TTFT + output tokens × time per token. 150 req/s aur 10 s ka stream = **1,500 open SSE streams** peak pe. Har stream load balancer, gateway aur app server pe ek khula HTTP connection hai: idle timeouts badhao, heartbeat bhejo (SSE spec khud har ~15 s pe ek comment line ki salah deta hai), aur Java mein blocking per-stream threads ki jagah virtual threads ya reactive stack ([hld-03](#/topic/hld-03), [gsd-d01](#/topic/gsd-d01)).
- **Agent runs**: ek task 90 s chalta hai aur 2 tasks/s aate hain = **180 runs ek saath**. Har run 15 calls karta hai toh LLM pe 2 × 15 = 30 calls/s. Har run ka state minutes tak zinda rehna chahiye, toh threads mein nahi, durable store mein ([aie-14](#/topic/aie-14)); aur lambe tasks async job (202 + status) ki tarah ([gsd-d12](#/topic/gsd-d12)).

Little's law ulta bhi kaam karta hai: provider ki concurrency limit ya GPUs ki capacity fixed hai, toh **slow model = kam throughput** same concurrency pe.

### Capacity se zyada load: queue phatti hai

Jab arrival rate capacity se zyada ho (rate limit, GPUs, ya downstream tool), queue lagataar badhti hai aur latency bina limit ke. Utilisation 100% ke paas pahunche toh chhota spike bhi lambi queue banata hai. Isliye: capacity peak ke liye size karo plus headroom (neeche 30% maana hai), aur overload pe **degrade** karo: chhota model, chhota jawab, cached answer, ya async ([hld-20](#/topic/hld-20), [hld-21](#/topic/hld-21), gsd-01 ki degradation ladder).

## Latency estimate

### Per-stage budget

User ke liye latency do numbers hain: **pehla token kab** (TTFT) aur **poora jawab kab** (end to end). Dono ko stages mein todo. Ek RAG chat answer ka illustrative p95 budget (5,000-token prompt, mid model, 300 output tokens at 60 tokens/s):

| Stage | p95 budget (illustrative) |
|---|---|
| API gateway + auth | 20 ms |
| Input guardrail (small classifier) | 100 ms |
| Query embedding | 30 ms |
| Vector + keyword search | 50 ms |
| Rerank | 150 ms |
| LLM TTFT (queue + prefill) | 800 ms |
| **Pehla token, sequential** | **1,150 ms** |
| Decode: 300 tokens / 60 tokens per s | 5,000 ms |
| **End to end** | **6,150 ms** |

Isse teen design moves nikalte hain:

- **Parallel karo jo independent hai**: input guardrail ko retrieval (embed + search + rerank = 230 ms) ke saath parallel chalao. Path ab 20 + max(100, 230) + 800 = **1,050 ms**: 100 ms bacha, bina kuch hataye.
- **Decode haavi hai**: end to end ka 81% decode hai. Streaming se perceived latency TTFT ban jaati hai ([hld-03](#/topic/hld-03)); total kam karna ho toh output chhota karo ya tez model.
- **Prompt length TTFT mein dikhta hai**: prefill input ke saath badhta hai (self-hosting section mein formula). 20 chunks ki jagah 5 chunks sirf cost nahi, TTFT bhi bachate hain.

### p95, average nahi

Budget **p95 pe** banao ([aie-03](#/topic/aie-03) ka demo: mean 2.6 s, p95 6.4 s). Stage-wise p95 ko jodna conservative hai (sab stages ek saath apne worst pe kam hi hote hain), jo planning ke liye theek hai. Tail ke usual sources: lambe outputs, retries, provider queueing, reasoning tokens, cache miss, aur cold starts. Har stage ka asli p95 traces se napo ([hld-22](#/topic/hld-22)).

### Model ki speed ka number kahan se

Hosted models ke liye apne prompts pe khud napo: TTFT aur output tokens/s, p50 aur p95, alag-alag load pe. Self-hosted model ke liye neeche ka decode maths upper bound deta hai. Do conversion yaad rakho: **TPOT** (time per output token) 25 ms = 40 tokens/s per user, 100 ms = 10 tokens/s; aur reasoning model ka TTFT uski thinking ko bhi shaamil karta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S31, S15, S36, S39): MLPerf Inference ke latency bounds design answers ke liye achhe default SLOs hain (99th percentile pe, TTFT / TPOT; pehla pair Server/conversational, doosra Interactive): Llama3.1-8B 2,000 / 100 ms (conversational) aur 500 / 30 ms (interactive); Llama2-70B 2,000 / 200 aur 450 / 40; GPT-OSS-120B 3,000 / 80 aur 2,000 / 20. Databricks: TPOT 100 ms = 10 tokens/s per user. Anthropic ka fast mode (`speed: "fast"`) output tokens/s "up to 2.5x" karta hai premium price pe, TTFT nahi. Reported (aggregator, unverified): frontier models ke vendors absolute tokens/s publish nahi karte, aur maximum reasoning effort pe "first answer token" minutes le sakta hai.
:::

## Self-hosting maths: GPU ke andar ka hisaab

API pe tum tokens kharidte ho; self-host pe **GPU-hours**. Toh sawaal ulta ho jaata hai: ek GPU ek ghante mein kitne tokens bana sakta hai? Iske chaar building blocks hain: weights ki memory, KV cache per token, decode speed (memory bandwidth se) aur prefill speed (FLOPs se). Formulas stable hain; GPU illustrative hai (80 GB, 3.35 TB/s, ~1,000 dense BF16 TFLOPS, ~2,000 dense FP8).

### Weights: parameters × bytes

```text
weights memory = parameters x bytes per parameter     BF16/FP16 = 2, FP8 = 1, FP4 ~ 0.5 (+ small scale overhead)
```

| Model | BF16 (2 B) | FP8 (1 B) | FP4 (~0.5 B) |
|---|---|---|---|
| 8B dense | 16 GB | 8 GB | ~4 GB |
| 70B dense | 140 GB | 70 GB | ~35 GB |
| MoE, 117B total / 5.1B active | 234 GB | 117 GB | ~59 GB |

GPU ki poori memory weights aur KV ko nahi milti: activations, runtime aur fragmentation ke liye kuch chhodna padta hai. Neeche ke demos **~90% usable** maante hain (assumption; apne serving stack pe check karo). 70B BF16 = 140 GB, ek 80 GB GPU pe aata hi nahi; do GPUs (144 GB usable) pe weights "fit" ho jaate hain, par KV ke liye sirf 4 GB bachta hai. Ye trap demo mein dikhega.

### KV cache per token

Formula [aie-01](#/topic/aie-01) mein derive hua tha; yahan published configs pe lagao:

```text
KV bytes per token = 2 (K and V) x layers x KV heads x head_dim x bytes per value
```

- **Llama 3.1 8B** (config.json: 32 layers, 32 query heads, 8 KV heads, head_dim 128): 2 × 32 × 8 × 128 × 2 = **131,072 bytes = 128 KiB per token** (BF16).
- **Llama 3.1 70B** (80 layers, 64 query heads, 8 KV heads, head_dim 128): 2 × 80 × 8 × 128 × 2 = **327,680 bytes = 320 KiB per token**. 32k-token context pe ek sequence ka KV **10 GiB**.
- **GQA ka asar**: agar 70B mein har query head ka apna KV head hota (64, yaani MHA), toh 2.5 MiB per token, **8x zyada**. GQA cache ko query heads / KV heads guna chhota karta hai, quality pe chhote asar ke saath.
- **MLA** (DeepSeek-V2 style): K/V ko ek chhote latent vector mein compress karta hai; ye per-head formula wahan lagta hi nahi. Paper ne apne pichhle 67B model ke against KV cache 93.3% kam report kiya.
- **Sliding-window layers**: kuch models aadhi layers mein sirf pichhle kuch tokens dekhte hain. Unka KV context ke saath nahi badhta, toh upar wala formula (har layer × poora context) unhe overcount karta hai. Example note box mein: ek MoE model jiska KV 32k context pe ~1.1 GiB hai, jabki Llama 3.1 70B ka 10 GiB.
- **FP8 KV cache**: bytes per value 1, toh KV aadha.

Sabak: KV per token **architecture** pe depend karta hai, parameter count pe nahi. Self-hosting estimate se pehle model ka `config.json` padho.

### Memory se concurrency

```text
KV space      = GPUs x HBM x 0.9 - weights
max sequences = KV space / (KV bytes per token x tokens per sequence)
```

PagedAttention (vLLM) KV ko fixed-size blocks mein rakhta hai, toh memory **asli tokens** ki lagti hai, max context ki nahi ([aie-01](#/topic/aie-01)). Isliye plan average tokens in flight pe karo, par lambi requests ke liye headroom rakho: KV khatam hua toh engine requests ko preempt karta hai, aur latency uchhalti hai.

### Decode: memory bandwidth ka khel

Har decode step mein GPU **poore weights ek baar** memory se padhta hai (batch ke saare sequences unhe share karte hain), aur **har sequence ka apna KV cache**. Kaam (FLOPs) chhota, padhna bada: isliye decode memory-bandwidth-bound hai.

```text
step time        ~ (weight bytes + batch x tokens per sequence x KV bytes per token) / (HBM bandwidth x efficiency)
per-user tok/s   = 1 / step time
aggregate tok/s  = batch / step time
```

Upper bound, batch 1, 8B BF16: 16 GB / 3.35 TB/s = 4.8 ms per token, yaani **~209 tokens/s se tez kabhi nahi**, chahe GPU ke FLOPs kitne bhi hon. (Ye bound "har token ke liye weights ek baar padhe" maanta hai; speculative decoding ek pass mein kai guessed tokens verify karke ise kuch had tak todta hai, [aie-01](#/topic/aie-01).) Ise **MBU** (model bandwidth utilisation) se napte hain: achieved bandwidth / peak.

Compute kab bottleneck banega? GPU har byte padhne ke time mein ~300 FLOPs kar sakta hai (1,000 TFLOPS / 3.35 TB/s ≈ 300). BF16 decode har parameter (2 bytes) pe har sequence ke liye 2 FLOPs karta hai, yaani batch B pe ~B FLOPs per byte. Compute-bound hone ke liye batch ~300 chahiye, aur tab tak KV reads bhi batch ke saath badh chuke hote hain. Practically, **decode bandwidth-bound hi rehta hai**.

### Prefill: FLOPs ka khel

Prefill saare input tokens ek saath process karta hai (bade matrix multiplications), toh ye compute-bound hai. Forward pass ≈ **2 × parameters FLOPs per token** (MoE mein active parameters):

```text
prefill time ~ 2 x active params x prompt tokens / (GPUs x peak FLOPS x efficiency)
```

8B BF16, 2,000-token prompt, 50% efficiency: 2 × 8e9 × 2,000 / (1,000 TFLOPS × 0.5) = **0.064 s**. 70B FP8 do GPUs pe: **0.14 s**. Wahi 70B, 32k-token prompt: 2N se **~2.3 s**, attention term jodo toh **~3 s** sirf prefill. Lambe prompts TTFT khaate hain, isliye **prefix caching** (shared system prompt ka KV dobara use karna) self-hosted stack pe bhi utna hi zaroori hai jitna API pe. Kaplan et al. (scaling laws paper) ka poora formula 2N + 2 × layers × context × d_model hai. Doosre (attention) term ka hissa ≈ layers × context × d_model / params: 8B (d_model 4,096) pe 2k-token prompt pe ~3%, 8k pe ~13%, par 32k pe ~54%; 70B (d_model 8,192) pe 32k pe ~31%. Toh chhote prompts pe 2N rule kaafi hai; lambe prompts (jaise 32k) pe prefill estimate ko 1.3–1.5x upar round karo.

TTFT = queue + prefill. Isliye load pe TTFT badhta hai: prefill ko GPU ka time chahiye, aur wahi GPU decode bhi kar raha hai.

### Batching: aggregate throughput badhta hai, per-user speed nahi

Continuous batching (Orca, "iteration-level scheduling"): har decode step pe naye requests batch mein judte hain aur khatam hue nikal jaate hain, poore batch ka intezaar nahi. Batch bada = weights ek baar padhe, zyada sequences ke kaam aaye = **aggregate tokens/s upar**. Par har step mein KV reads bhi badhte hain, toh **har user ki speed neeche**. Isliye batch size sirf memory se nahi, **TPOT SLO** se bhi bandha hai (dono mein jo limit pehle aaye): "har user ko kam se kam 25 tokens/s chahiye" ek hard limit hai.

Neeche ka demo ye sab jodta hai: chaar deployments ki memory, 8B pe batch sweep, aur ek reference request (2,000 in / 300 out) ke liye per-replica capacity aur 50 req/s ke peak ke liye GPUs. Assumptions code ke upar comments mein hain: 90% usable memory, peak bandwidth aur FLOPS ka 50%, TPOT ≤ 40 ms, $6 per GPU-hour.

```java run
import java.util.*;

public class Main {
    // Illustrative H100-class GPU (dense FLOPS, not the sparse headline figure). Real specs: see the note box.
    static final double GPU_MEM_GB = 80, GPU_BW_TBS = 3.35, BF16_TFLOPS = 1_000, FP8_TFLOPS = 2_000;
    static final double USABLE = 0.90;      // assumption: ~10% of HBM goes to activations, runtime, fragmentation
    static final double EFF = 0.50;         // assumption: we reach 50% of peak bandwidth and of peak FLOPS
    static final double TPOT_SLO = 0.040;   // target: at most 40 ms per output token for every user
    static final int IN = 2_000, OUT = 300; // reference request shape
    static final int CTX = IN + OUT / 2;    // average tokens a sequence holds in KV while it decodes

    record Model(String name, double params, int layers, int kvHeads, int headDim) {}
    record Deployment(String label, Model m, double weightBytes, int kvBytes, int gpus, double tflopsPerGpu) {
        double weightsB() { return m.params() * weightBytes; }
        long kvPerToken() { return 2L * m.layers() * m.kvHeads() * m.headDim() * kvBytes; }   // 2 x layers x KV heads x head_dim x bytes
        double kvSpaceB() { return gpus * GPU_MEM_GB * 1e9 * USABLE - weightsB(); }
        int maxSeqs(int ctx) { return (int) Math.max(0, Math.floor(kvSpaceB() / (kvPerToken() * (double) ctx))); }
        // one decode step: read all weights once (shared by the batch) + every sequence's KV, or do the FLOPs
        double memMs(int batch) { return (weightsB() + batch * (double) CTX * kvPerToken()) / (gpus * GPU_BW_TBS * 1e12 * EFF) * 1e3; }
        double flopMs(int batch) { return 2 * m.params() * batch / (gpus * tflopsPerGpu * 1e12 * EFF) * 1e3; }
        double stepMs(int batch) { return Math.max(memMs(batch), flopMs(batch)); }
        double prefillS(int tokens) { return 2 * m.params() * tokens / (gpus * tflopsPerGpu * 1e12 * EFF); }
        int sloBatch() {                     // largest batch that fits in memory and still meets the TPOT target
            int b = 0;
            while (b < maxSeqs(CTX) && stepMs(b + 1) <= TPOT_SLO * 1e3) b++;
            return b;
        }
    }

    public static void main(String[] args) {
        Model llama8 = new Model("Llama 3.1 8B", 8e9, 32, 8, 128);     // published config.json shapes
        Model llama70 = new Model("Llama 3.1 70B", 70e9, 80, 8, 128);
        List<Deployment> ds = List.of(
                new Deployment("8B BF16 x1", llama8, 2, 2, 1, BF16_TFLOPS),
                new Deployment("70B BF16 x2", llama70, 2, 2, 2, BF16_TFLOPS),
                new Deployment("70B BF16 x4", llama70, 2, 2, 4, BF16_TFLOPS),
                new Deployment("70B FP8 x2", llama70, 1, 1, 2, FP8_TFLOPS));

        System.out.printf("%-21s %9s %9s %9s %11s %9s%n", "1) memory", "weights", "KV/token", "KV space", "seqs@2,150", "seqs@32k");
        for (Deployment d : ds)
            System.out.printf(Locale.ROOT, "   %-18s %6.0f GB %5d KiB %6.0f GB %11d %9d%n", d.label(), d.weightsB() / 1e9,
                    d.kvPerToken() / 1024, d.kvSpaceB() / 1e9, d.maxSeqs(CTX), d.maxSeqs(32_768));

        Deployment small = ds.get(0);
        System.out.printf(Locale.ROOT, "%n2) decode, %s, %,d tokens in KV per sequence (50%% of peak bandwidth)%n", small.label(), CTX);
        System.out.printf(Locale.ROOT, "   roofline at batch 1: %.0f GB / %.2f TB/s = %.1f ms per token -> %.0f tokens/s at best%n",
                small.weightsB() / 1e9, GPU_BW_TBS, small.weightsB() / (GPU_BW_TBS * 1e12) * 1e3, GPU_BW_TBS * 1e12 / small.weightsB());
        System.out.println("   batch   memory ms  compute ms   per user tok/s   aggregate tok/s");
        for (int b : new int[] {1, 16, 64, 128, small.maxSeqs(CTX)})
            System.out.printf(Locale.ROOT, "   %5d %11.1f %11.1f %16.1f %17.0f%n", b, small.memMs(b), small.flopMs(b),
                    1000 / small.stepMs(b), b * 1000 / small.stepMs(b));

        System.out.printf(Locale.ROOT, "%n3) per replica, %,d in / %d out, TPOT <= %.0f ms%n", IN, OUT, TPOT_SLO * 1e3);
        System.out.println("   deployment         prefill 2k  batch@SLO  decode tok/s  GPU-s/request  req/s per GPU");
        Map<String, Double> gpuSecs = new LinkedHashMap<>();
        for (Deployment d : ds) {
            int b = d.sloBatch();
            if (b == 0) {
                System.out.printf(Locale.ROOT, "   %-18s %8.2f s  none: one step at batch 1 takes %.1f ms%n",
                        d.label(), d.prefillS(IN), d.stepMs(1));
                continue;
            }
            double decodeTps = b * 1000 / d.stepMs(b);
            double replicaS = d.prefillS(IN) + OUT / decodeTps;     // conservative: prefill and decode do not overlap
            gpuSecs.put(d.label(), replicaS * d.gpus());
            System.out.printf(Locale.ROOT, "   %-18s %8.3f s %10d %13.0f %14.4f %14.2f%n", d.label(), d.prefillS(IN), b,
                    decodeTps, replicaS * d.gpus(), 1 / (replicaS * d.gpus()));
        }

        double peakRps = 50, headroom = 1.3;
        System.out.printf(Locale.ROOT, "%n4) GPUs for %.0f requests/s at peak (+30%% headroom), $6 per GPU-hour%n", peakRps);
        for (Deployment d : ds) {
            Double g = gpuSecs.get(d.label());
            if (g == null) continue;
            int replicas = (int) Math.ceil(peakRps * g * headroom / d.gpus());
            int gpus = replicas * d.gpus();
            System.out.printf(Locale.ROOT, "   %-18s busy %5.1f GPUs -> %2d replicas = %2d GPUs  $%,8.0f per month%n",
                    d.label(), peakRps * g, replicas, gpus, gpus * 6.0 * 730);
        }
    }
}
```

```output
1) memory               weights  KV/token  KV space  seqs@2,150  seqs@32k
   8B BF16 x1             16 GB   128 KiB     56 GB         198        13
   70B BF16 x2           140 GB   320 KiB      4 GB           5         0
   70B BF16 x4           140 GB   320 KiB    148 GB         210        13
   70B FP8 x2             70 GB   160 KiB     74 GB         210        13

2) decode, 8B BF16 x1, 2,150 tokens in KV per sequence (50% of peak bandwidth)
   roofline at batch 1: 16 GB / 3.35 TB/s = 4.8 ms per token -> 209 tokens/s at best
   batch   memory ms  compute ms   per user tok/s   aggregate tok/s
       1         9.7         0.0            102.9               103
      16        12.2         0.5             81.7              1307
      64        20.3         2.0             49.2              3150
     128        31.1         4.1             32.2              4117
     198        42.9         6.3             23.3              4619

3) per replica, 2,000 in / 300 out, TPOT <= 40 ms
   deployment         prefill 2k  batch@SLO  decode tok/s  GPU-s/request  req/s per GPU
   8B BF16 x1            0.064 s        180          4519         0.1304           7.67
   70B BF16 x2            0.28 s  none: one step at batch 1 takes 42.0 ms
   70B BF16 x4           0.140 s        181          4533         0.8247           1.21
   70B FP8 x2            0.140 s        181          4533         0.4124           2.43

4) GPUs for 50 requests/s at peak (+30% headroom), $6 per GPU-hour
   8B BF16 x1         busy   6.5 GPUs ->  9 replicas =  9 GPUs  $  39,420 per month
   70B BF16 x4        busy  41.2 GPUs -> 14 replicas = 56 GPUs  $ 245,280 per month
   70B FP8 x2         busy  20.6 GPUs -> 14 replicas = 28 GPUs  $ 122,640 per month
```

Kaise padhein:

- **Memory (1)**: "70B BF16 x2" ke weights fit hain (140 GB < 144 GB usable), par KV ke liye sirf 4 GB: 2,150 tokens pe 5 sequences, 32k pe ek bhi nahi. Ye deployment kaam ka nahi. 4 GPUs pe ya FP8 mein 2 GPUs pe 210 sequences aate hain (FP8 deployment mein KV cache bhi FP8 maana, isliye 160 KiB per token). Aur 32k context pe har deployment sirf ~13 sequences le paata hai: **lamba context concurrency maarta hai**.
- **Decode sweep (2)**: batch 1 pe ek user ko 103 tokens/s (roofline 209 ka lagbhag aadha, kyunki 50% efficiency maani aur KV bhi padhna hai). Batch 198 pe har user ko sirf 23 tokens/s, par aggregate 4,619 tokens/s: **45x zyada throughput, 4.4x slow per user**. Compute time (6.3 ms) memory time (42.9 ms) ke saamne chhota: bandwidth-bound.
- **Full GPU ka shortcut**: jab KV memory bhari ho, har step lagbhag poori usable HBM padhta hai: 72 GB / (3.35 TB/s × 0.5) ≈ 43 ms, model koi bhi ho. Matlab full batch pe per-user speed ~23 tokens/s fix hai, aur aggregate throughput sirf is pe depend karta hai ki **kitne sequences fit hue**. Isliye GQA, FP8 KV aur chhote contexts seedha throughput hain.
- **SLO batch decide karta hai (3)**: TPOT ≤ 40 ms ne 8B ka batch 180 pe roka, memory ki limit 198 se pehle. 70B BF16 x2 pe batch 1 ka step hi 42 ms hai: SLO kabhi meet nahi hoga.
- **Per replica**: 8B ek request pe 0.13 GPU-seconds kharch karta hai (7.67 req/s per GPU); 70B FP8 x2 0.41 GPU-s (2.43 req/s per GPU); 70B BF16 x4 0.82 GPU-s. Same model, FP8 ne **GPUs aadhe** kar diye, agar quality bar pass ho (quantisation neeche).
- **50 req/s ke peak ke liye (4)**: 8B pe 9 GPUs (~$39k/month), 70B FP8 pe 28 (~$1.2 lakh dollars), 70B BF16 pe 56 (~$2.5 lakh dollars). Model size aur precision ka choice hi GPU budget hai.

Ye numbers jaan-boojh ke **conservative** hain: prefill aur decode ka time joda gaya (asli engines chunked prefill se dono ko overlap karte hain), tensor parallelism ko ideal maana, aur shared prefix ka KV share hona nahi gina. Asli number load test se aata hai; interview mein method aur order of magnitude chahiye.

### Tensor parallelism: jab weights ek GPU mein na aayein

Model ek GPU mein na aaye toh har layer ke matrices GPUs ke beech baant do (**tensor parallelism**, TP). Memory aur bandwidth dono jud jaate hain: TP=2 pe 160 GB HBM aur ~6.7 TB/s, toh per-user decode bhi tez. Keemat: har layer ke baad GPUs ko results milane padte hain (all-reduce), toh speedup linear se kam, aur ye tez interconnect (ek node ke andar NVLink) pe hi achha chalta hai. Bahut bade models jo ek node mein na aayein, unke liye layers ko nodes ke beech baantna (pipeline parallelism) padta hai. Interview line: "TP utna hi jitna weights + useful KV ke liye zaroori; usse zyada sirf per-user speed ke liye."

### MoE: memory total ki, compute active ki

Mixture-of-Experts model mein har token ke liye sirf kuch experts chalte hain. Ek published example (note box): **117B total, 5.1B active**:

- **Compute**: 2 × 5.1B ≈ **10 GFLOPs per token**, jabki dense 70B ke 140 GFLOPs: ~14x kam. Prefill sasta.
- **Memory**: saare 117B parameters GPU pe rehne chahiye, kyunki agla token koi bhi expert chun sakta hai. ~4-bit pe ~59 GB: ek 80 GB GPU pe fit.
- **Decode bandwidth**: batch 1 pe sirf active experts padhne padte hain, toh ek user ke liye tez. Bade batch mein alag tokens alag experts chunte hain, toh har step mein lagbhag saare experts padhe jaate hain, aur bytes per step full weights ki taraf jaate hain.

Interview trap: "MoE 5B active hai, toh 5B model jitni memory" galat hai. **MoE = dense jaisa memory bill, chhote model jaisa compute bill.**

### Quantisation: sasta, par eval ke saath

FP8 weights memory aur bandwidth aadhe karte hain, FP4 lagbhag chauthai. Fayda teen jagah: kam GPUs (TP chhota), zyada KV space (zyada sequences), tez decode (kam bytes per step). Risk: quality girna, aur kitna girega ye model aur task pe depend karta hai, pehle se pata nahi hota. KV cache bhi FP8 mein rakh sakte ho (aadhi memory). Rule: quantised model ko **apne eval set** pe chalao, vendor ka "1% drop" tumhare task ka guarantee nahi ([aie-15](#/topic/aie-15)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md S1, S2, S3, S9, S10, S11, S16, S17, S18, S27): **H100 SXM**: 80 GB HBM3, 3.35 TB/s; datasheet FP8 3,958 aur BF16 1,979 TFLOPS dono "with sparsity" hain, toh dense ~1,979 FP8 / ~989 BF16 (isi se illustrative "~1,000 / ~2,000"). **H200**: 141 GB, 4.8 TB/s, same FLOPS: decode aur KV-heavy serving mein madad, prefill mein nahi. **B200** (per GPU, hamara arithmetic): ~180 GB, 8 TB/s, ~4.5 PFLOPS dense FP8, ~9 dense FP4. **Prices**: AWS on-demand (US East) H100 ~$6.88 per GPU-hour (June 2025 mein P5 44% sasta hua), H200 ~$7.91, B200 ~$14.24; CoreWeave H100 ~$8.07, Lambda H100 $4.59: same GPU pe clouds ke beech ~2x farak. **GQA** paper: KV cache query heads / KV heads guna chhota. **MLA** (DeepSeek-V2, 236B total / 21B active): 67B ke against KV 93.3% kam. **gpt-oss-120b**: 117B parameters, 5.1B active, MXFP4 MoE weights ke saath ek 80 GB GPU pe fit; 36 layers, 8 KV heads, head_dim 64, layers alternate sliding (128 tokens) aur full attention; BF16 KV sirf 18 full layers ka = 36 KiB per token, plus sliding layers ka fixed ~4.5 MiB per sequence (hamara arithmetic). **NVFP4**: memory FP16 se ~3.5x aur FP8 se ~1.8x kam; NVIDIA ek model family pe "1% or less" drop report karta hai, par apni hi table mein plain FP4/MXFP4 pe "noticeable accuracy drop" ka risk likhta hai. Llama 3.1 8B/70B ke shapes unke published `config.json` se hain.
:::

## GPUs for a target load

### Method

Upar ke building blocks se GPU count ka seedha recipe:

```text
GPU-seconds per request = GPUs per replica x (prefill time + output tokens / decode tok/s per replica at the SLO batch)
busy GPUs at peak       = peak requests/s x GPU-seconds per request
GPUs                    = busy GPUs x 1.3 headroom, rounded up to whole replicas, at least 2 replicas (HA)
cost per month          = GPUs x $ per GPU-hour x 730
```

Ek baat dhyan rakho: GPU-hours ka bill **har ghante** aata hai, chahe traffic ho ya na ho. Peak ke liye size kiya aur peak average ka 3x hai, toh average utilisation 33% se upar nahi jaata ([aie-03](#/topic/aie-03) ka break-even demo). Isliye cost per token **utilisation** pe depend karta hai.

::: interview
"Agar ye model hum khud host karein toh kitne GPUs lagenge?" Strong answer: "Pehle model aur precision: 70B FP8 maan raha hoon, weights 70 GB, toh 2 GPUs per replica, KV ke liye ~74 GB. Request shape 2,000 in / 300 out: prefill ~0.14 s per replica, decode TPOT ≤ 40 ms ke batch pe ~4,500 tokens/s, toh ~0.41 GPU-seconds per request. Peak 50 req/s × 0.41 = ~21 busy GPUs, 30% headroom ke saath 28 GPUs, ~$1.2 lakh dollars a month at $6 per GPU-hour. Average utilisation peak ka ek-tihai, toh per-token cost uske hisaab se. Ye roofline-based hai; asli number apne prompts ke load test se, aur pehle confirm karunga ki open model hamara eval bar pass karta hai."
:::

### Cost per million tokens aur utilisation

```text
self-hosted $ per request = GPU-seconds per request x ($ per GPU-hour / 3,600) / utilisation
```

Neeche wahi reference request (2,000 in / 300 out), upar ke estimator se nikle GPU-seconds, aur illustrative API prices ke saath:

```java run
import java.util.*;

public class Main {
    // Illustrative numbers only. GPU-seconds per request come from the capacity estimator above
    // (2,000 in / 300 out, TPOT <= 40 ms, 50% of peak), the API prices are the chapter's illustrative tiers.
    static final double USD_PER_GPU_HOUR = 6.00;
    static final int IN = 2_000, OUT = 300;

    record SelfHosted(String name, double gpuSecondsPerRequest) {
        double usdPerRequest(double utilisation) {          // idle GPU time is paid for too
            return gpuSecondsPerRequest * USD_PER_GPU_HOUR / 3600 / utilisation;
        }
    }

    record Api(String name, double inPerMTok, double outPerMTok) {
        double usdPerRequest() { return (IN * inPerMTok + OUT * outPerMTok) / 1e6; }
    }

    static double perMTok(double usdPerRequest) { return usdPerRequest / (IN + OUT) * 1e6; }

    public static void main(String[] args) {
        List<SelfHosted> self = List.of(new SelfHosted("8B BF16 x1", 0.1304), new SelfHosted("70B FP8 x2", 0.4124));
        List<Api> apis = List.of(new Api("small API", 0.20, 1.00), new Api("mid API", 3.00, 15.00));

        System.out.println("utilisation | 8B BF16 x1: $/request  $/M tokens | 70B FP8 x2: $/request  $/M tokens");
        for (double u : new double[] {1.00, 0.60, 0.30, 0.10}) {
            System.out.printf(Locale.ROOT, "%10.0f%%  | %21.6f %11.3f | %21.6f %11.3f%n", u * 100,
                    self.get(0).usdPerRequest(u), perMTok(self.get(0).usdPerRequest(u)),
                    self.get(1).usdPerRequest(u), perMTok(self.get(1).usdPerRequest(u)));
        }

        System.out.println();
        for (Api a : apis)
            System.out.printf(Locale.ROOT, "%-9s  $%.6f per request = $%.3f per M tokens (blended)%n",
                    a.name(), a.usdPerRequest(), perMTok(a.usdPerRequest()));

        System.out.println();
        System.out.println("break-even utilisation (self-hosted GPU cost = API price):");
        for (SelfHosted s : self)
            for (Api a : apis) {
                double u = s.usdPerRequest(1.0) / a.usdPerRequest();   // below this utilisation the API is cheaper
                System.out.printf(Locale.ROOT, "  %-11s vs %-9s %6.1f%%%s%n", s.name(), a.name(), u * 100,
                        u > 0.7 ? "  (unrealistic: peak sizing keeps real utilisation far lower)" : "");
            }
    }
}
```

```output
utilisation | 8B BF16 x1: $/request  $/M tokens | 70B FP8 x2: $/request  $/M tokens
       100%  |              0.000217       0.094 |              0.000687       0.299
        60%  |              0.000362       0.157 |              0.001146       0.498
        30%  |              0.000724       0.315 |              0.002291       0.996
        10%  |              0.002173       0.945 |              0.006873       2.988

small API  $0.000700 per request = $0.304 per M tokens (blended)
mid API    $0.010500 per request = $4.565 per M tokens (blended)

break-even utilisation (self-hosted GPU cost = API price):
  8B BF16 x1  vs small API   31.0%
  8B BF16 x1  vs mid API      2.1%
  70B FP8 x2  vs small API   98.2%  (unrealistic: peak sizing keeps real utilisation far lower)
  70B FP8 x2  vs mid API      6.5%
```

Kya dikha:

- **8B ek GPU pe**: 100% busy pe $0.094 per million tokens, 30% pe $0.315, jo small API ($0.304) ke barabar hai. Break-even ~31% utilisation. Peak-sized fleet ka average utilisation itna hi hota hai, toh **8B self-host vs small API lagbhag barabar**: cost argument kamzor, decision data control ya fine-tuning pe. [aie-03](#/topic/aie-03) ke break-even table mein generic node (~3,000 tokens/s) small API se kabhi nahi jeetta tha; yahan 8B ka roofline-based throughput (~17,600 tokens/s per GPU) zyada hai, isliye break-even dikhta hai. Conclusion dono jagah same: small hosted API ke against self-host ka cost argument kamzor hai.
- **70B FP8 vs small API**: 98% utilisation chahiye: asli mein kabhi nahi. Small hosted API ke against bada open model cost pe nahi jeetta.
- **70B FP8 vs mid API**: sirf 6.5% utilisation pe break-even, matlab GPU cost ke hisaab se 70B self-host mid API se kaafi sasta. Par ye tabhi matter karta hai jab woh 70B tumhare eval pe mid model wala quality bar pass kare, aur isme ops, on-call, minimum 2 replicas (HA) aur engineers ka time nahi juda. Poora monthly break-even [aie-03](#/topic/aie-03) ke method se karo.
- Per million tokens ka number utilisation ke saath ulta chalta hai: 100% se 10% pe **10x mehenga**. Self-hosting ke har estimate mein utilisation ek explicit assumption ho, "GPU 100% busy" kabhi nahi.

### Asli throughput roofline se neeche kyun

Upar ka maths **upper bound** hai (50% efficiency ke saath bhi). Production mein ye cheezein aur kaatti hain:

- Peak bandwidth/FLOPS kabhi poore nahi milte (MBU, MFU), aur kernels, model aur engine ke hisaab se alag.
- **Prefill aur decode ek doosre ko rokte hain**: ek lamba prefill chal raha hai toh decode steps ruk jaate hain. DistServe aur Splitwise papers isi liye prefill aur decode ko alag GPUs pe chalate hain (disaggregation), aur engines chunked prefill se dono ko milate hain.
- Requests ki lengths alag, KV fragmentation, KV khatam hone pe preemption, scheduler aur CPU overhead, TP ka communication.
- Aur sabse bada: traffic peak ke liye size kiya, average pe GPUs khaali.

Rule: interview mein roofline se order of magnitude bolo, aur kaho "asli number apne prompts ke saath load test se nikalunga, aur usi pe 30% headroom".

::: note
**Current as of Dec 2026** (docs/ai-facts.md S30, S32, S12, S19, S20, S23, S24): MLPerf Inference v6.1 (16 Sep 2026) closed results, per GPU hamara arithmetic: Llama2-70B Server 8x B200 ≈ 12,800 tokens/s per GPU, 8x GB300 ≈ 16,000; gpt-oss-120b Server 8x B200 ≈ 11,300 vs 8x MI300X (vLLM, FP8) ≈ 3,100; DeepSeek-R1 Interactive (TPOT 15 ms) GB300 NVL72 ≈ 3,500. Ye **bahut saare concurrent streams ka aggregate** hai, tuned submissions, newer GPUs aur FP4 weights ke saath: ek user ki speed nahi, aur tighter TPOT per-GPU throughput lagbhag aadha kar deta hai. NVIDIA ka product FAQ H100 pe gpt-oss-120b ke liye "~$0.09 per million tokens" quote karta hai (third-party benchmark, ek chhota MoE model, full utilisation): planning number nahi, vendor marketing. Papers: Orca (continuous batching), vLLM chunked prefill (V1 mein default), DistServe aur Splitwise (prefill/decode disaggregation).
:::

## Non-LLM parts: embeddings, vectors, traces

GenAI system mein sirf model ka bill nahi hota. Teen aur cheezein estimate mein aati hain, aur inka maths chhota hai:

| Part | Formula | Typical conclusion |
|---|---|---|
| Ingestion embeddings | corpus tokens × embedding price; time = tokens / (rate limit ya embedder throughput) | Paisa chhota ($0.10 per million pe 1B tokens = $100), **time aur rate limit** asli constraint ([aie-09](#/topic/aie-09)) |
| Re-embedding | Embedding model badla toh poora corpus dobara | Har vector pe `embed_model` rakho; migration ka time plan karo |
| Vector storage | vectors × dims × bytes + index graph (HNSW: lagbhag M × 8–10 bytes per vector) + metadata + chunk text | float32 1,024 dims = 4 KB per vector; crores vectors pe sharding ya int8/PQ ([aie-08](#/topic/aie-08)) |
| Query-time retrieval | Har query pe ek embedding call + search + rerank | Cost chhota, latency budget mein 100–250 ms |
| Conversation history | messages × tokens × ~4 bytes × replication | Saalon ka data, par text chhota: GBs per day, TBs per year |
| Traces and logs | calls × (input + output tokens) × ~4 bytes × retention | Sabse bada surprise: har call ka poora prompt log karo toh GBs per day. Shared prefix ki jagah uska hash/version, PII redaction, sampling ([hld-22](#/topic/hld-22), [aie-15](#/topic/aie-15)) |

Traces ka hisaab pehle se karo: evals ke liye production traffic ke samples chahiye ([aie-16](#/topic/aie-16)), aur unki retention, access control aur PII handling day one ke decisions hain.

## Worked example: fintech app mein assistant, 50 lakh DAU

::: interview
"ExamplePay ek payments aur personal-finance app hai, 50 lakh (5 million) DAU. Hum ek in-app assistant daalna chahte hain: 'is mahine food delivery pe kitna kharch hua?', 'ye ₹499 ka charge kya hai?', 'mera UPI payment kyun fail hua?'. Estimate karo: tokens, cost, rate limits, concurrency, aur khud host karein toh GPUs."
:::

Pehle 30 second clarify: kitne users assistant use karenge, Hinglish kitna hai, kya assistant sirf padhta hai ya actions bhi leta hai (abhi sirf read-only tools: transaction search, bill details), aur data kahan process ho sakta hai. Phir assumptions bolo aur likho:

| Assumption | Value | Kyun |
|---|---|---|
| Assistant adoption | DAU ka 10% roz = 5 lakh users | Naya feature, sab nahi use karenge |
| Messages per user per day | 4 | Chhote sessions |
| LLM calls per message | 1.5 | Aadhe messages ko ek tool call chahiye: pehle tool chuno, phir jawab |
| Input per call | 4,000 = 2,500 stable prefix (system 1,000 + tool schemas 1,500) + 1,500 variable (history, tool result, Hinglish message) | Prefix sab users ka same, toh cache warm |
| Output per call | 200 average (tool call ~40, jawab ~280) | Har message pe 280 + 0.5 × 40 = 300, per call 200 |
| Peak | 3x average | Salary day, shaam ka rush |
| Routing | 60% calls small model pe (tool chunna + simple FAQs), 40% mid | Eval set pe measured, guess nahi |

```java run
import java.util.*;

public class Main {
    // Every number is an assumption or an illustrative price, said out loud in the interview.
    static final double DAU = 5_000_000, ADOPTION = 0.10, MSGS_PER_USER = 4, CALLS_PER_MSG = 1.5, PEAK = 3.0;
    static final int PREFIX = 2_500, VARIABLE = 1_500, OUT = 200;  // per call: cached system+tools, the rest, output
    static final double SMALL_SHARE = 0.60;                         // calls a small model handles (measured on evals)
    record Tier(String name, double in, double out) {}             // USD per million tokens, illustrative
    static final Tier FRONTIER = new Tier("frontier", 6, 30), MID = new Tier("mid", 3, 15), SMALL = new Tier("small", 0.20, 1.00);
    static final double CACHE_READ = 0.10;                          // writes ignored: the shared prefix is always warm

    static double perCall(Tier t, boolean cached) {
        double in = cached ? VARIABLE * t.in() + PREFIX * t.in() * CACHE_READ : (PREFIX + VARIABLE) * t.in();
        return (in + OUT * t.out()) / 1e6;
    }

    // Self-hosted 70B-class model, FP8 weights and KV, two 80 GB GPUs per replica (same maths as the estimator above).
    static final double WEIGHTS = 70e9, KV_PER_TOKEN = 163_840, KV_SPACE = 2 * 80e9 * 0.9 - WEIGHTS;
    static final double BW = 2 * 3.35e12 * 0.5, FLOPS = 2 * 2_000e12 * 0.5, TPOT = 0.040, USD_GPU_HOUR = 6;

    public static void main(String[] args) {
        double callsPerDay = DAU * ADOPTION * MSGS_PER_USER * CALLS_PER_MSG;
        double avgCps = callsPerDay / 1e5, peakCps = avgCps * PEAK;             // 1 day ~ 10^5 seconds
        System.out.printf(Locale.ROOT, "traffic : %,.0f calls/day -> %.0f/s average, %.0f/s peak%n", callsPerDay, avgCps, peakCps);
        System.out.printf(Locale.ROOT, "tokens  : %.1f B input + %.2f B output per day%n",
                callsPerDay * (PREFIX + VARIABLE) / 1e9, callsPerDay * OUT / 1e9);

        System.out.println();
        System.out.printf("%-30s %8s %9s %12s %14s%n", "API option", "$/call", "$/day", "$/month", "$/user/month");
        double routed = SMALL_SHARE * perCall(SMALL, true) + (1 - SMALL_SHARE) * perCall(MID, true);
        double[] options = {perCall(FRONTIER, false), perCall(MID, false), perCall(MID, true), routed};
        String[] names = {"frontier, no cache", "mid, no cache", "mid, cached prefix", "60% small + 40% mid, cached"};
        for (int i = 0; i < options.length; i++) {
            double perUserMonth = options[i] * MSGS_PER_USER * CALLS_PER_MSG * 30;
            System.out.printf(Locale.ROOT, "%-30s %8.5f %,9.0f %,12.0f %14.2f%n", names[i], options[i],
                    options[i] * callsPerDay, options[i] * callsPerDay * 30, perUserMonth);
        }

        System.out.println();
        System.out.printf("%-28s %7s %22s %12s%n", "rate limits at peak (routed)", "RPM", "uncached input TPM", "output TPM");
        String[] roles = {"small model", "mid model"};
        double[] shares = {SMALL_SHARE, 1 - SMALL_SHARE};
        for (int i = 0; i < roles.length; i++) {
            double cpm = peakCps * shares[i] * 60;                      // calls per minute for this model
            System.out.printf(Locale.ROOT, "  %-26s %,7.0f %,22.0f %,12.0f%n", roles[i], cpm, cpm * VARIABLE, cpm * OUT);
        }

        // Little's law: in flight = arrival rate x time in system. Tool path: small picks a tool, the tool runs, then the answer.
        double toolPick = 0.35 + 40 / 180.0, toolRun = 0.30;                  // small: 350 ms TTFT, 180 tok/s
        double smallAnswer = 0.35 + 280 / 180.0, midAnswer = 0.70 + 280 / 90.0; // mid: 700 ms TTFT, 90 tok/s
        double answer = 0.4 * smallAnswer + 0.6 * midAnswer;                  // 40% of answers are simple enough for small
        double msgSeconds = 0.5 * (toolPick + toolRun) + answer;             // half the messages need a tool
        double peakMsgs = peakCps / CALLS_PER_MSG;
        System.out.println();
        System.out.printf(Locale.ROOT, "latency : mid answer %.2f s, small answer %.2f s, message average %.2f s%n", midAnswer, smallAnswer, msgSeconds);
        System.out.printf(Locale.ROOT, "streams : %.0f messages/s x %.2f s = %.0f open SSE streams at peak%n", peakMsgs, msgSeconds, peakMsgs * msgSeconds);

        // Self-hosted alternative: every call on the 70B replicas, prefix caching skips the shared 2,500-token prefill.
        double ctx = PREFIX + VARIABLE + OUT / 2.0, kvPerSeq = ctx * KV_PER_TOKEN;
        int maxSeqs = (int) (KV_SPACE / kvPerSeq), batch = 0;
        while (batch < maxSeqs && (WEIGHTS + (batch + 1) * kvPerSeq) / BW <= TPOT) batch++;
        double step = (WEIGHTS + batch * kvPerSeq) / BW, decodeTps = batch / step;
        double replicaSeconds = 2 * WEIGHTS * VARIABLE / FLOPS + OUT / decodeTps;
        int replicas = (int) Math.ceil(peakCps * replicaSeconds * 1.3);
        double gpuMonth = replicas * 2 * USD_GPU_HOUR * 730;
        System.out.println();
        System.out.printf(Locale.ROOT, "self-host: %d seqs fit, batch %d meets TPOT, %.0f decode tok/s, %.4f replica-s per call%n",
                maxSeqs, batch, decodeTps, replicaSeconds);
        System.out.printf(Locale.ROOT, "self-host: %.1f replicas busy at peak -> %d replicas (+30%%) = %d GPUs, $%,.0f per month, %.0f%% average utilisation%n",
                peakCps * replicaSeconds, replicas, replicas * 2, gpuMonth, 100 * avgCps * replicaSeconds / replicas);

        // history: per message one user message (~100 tokens, Hinglish) + one answer (~280); ~4 bytes of text per token
        double historyGbDay = DAU * ADOPTION * MSGS_PER_USER * (100 + 280) * 4 / 1e9;
        double tracesGbDay = callsPerDay * (PREFIX + VARIABLE + OUT) * 4 / 1e9;
        System.out.println();
        System.out.printf(Locale.ROOT, "storage : history %.1f GB/day (%.1f TB/year), raw traces %.0f GB/day (%.1f TB for 30 days)%n",
                historyGbDay, historyGbDay * 365 / 1e3, tracesGbDay, tracesGbDay * 30 / 1e3);
        System.out.printf(Locale.ROOT, "help centre: 20,000 articles x 1,500 tokens = %.0f M tokens -> $%.2f to embed at $0.10/M%n",
                20_000 * 1_500 / 1e6, 20_000 * 1_500 / 1e6 * 0.10);
    }
}
```

```output
traffic : 3,000,000 calls/day -> 30/s average, 90/s peak
tokens  : 12.0 B input + 0.60 B output per day

API option                       $/call     $/day      $/month   $/user/month
frontier, no cache              0.03000    90,000    2,700,000           5.40
mid, no cache                   0.01500    45,000    1,350,000           2.70
mid, cached prefix              0.00825    24,750      742,500           1.49
60% small + 40% mid, cached     0.00363    10,890      326,700           0.65

rate limits at peak (routed)     RPM     uncached input TPM   output TPM
  small model                  3,240              4,860,000      648,000
  mid model                    2,160              3,240,000      432,000

latency : mid answer 3.81 s, small answer 1.91 s, message average 3.49 s
streams : 60 messages/s x 3.49 s = 209 open SSE streams at peak

self-host: 110 seqs fit, batch 95 meets TPOT, 2378 decode tok/s, 0.1891 replica-s per call
self-host: 17.0 replicas busy at peak -> 23 replicas (+30%) = 46 GPUs, $201,480 per month, 25% average utilisation

storage : history 3.0 GB/day (1.1 TB/year), raw traces 50 GB/day (1.5 TB for 30 days)
help centre: 20,000 articles x 1,500 tokens = 30 M tokens -> $3.00 to embed at $0.10/M
```

Line by line:

- **Traffic**: 50 lakh × 10% × 4 × 1.5 = 30 lakh calls/day, 30/s average, 90/s peak. QPS chhota hai; asli number **tokens** hain: 1,200 crore (12 billion) input tokens roz.
- **Cost**: frontier bina cache ~$27 lakh (2.7 million) a month, mid bina cache $13.5 lakh, mid + cached prefix $7.4 lakh, aur routing + cache **~$3.3 lakh (327k) a month**. Bina model badle, sirf caching ne 45% bachaya; routing ne aur 2.3x. (Saadgi: 200 output tokens har tier pe maane; asal mein mid saare lambe jawab (~280) deta hai aur small zyaadatar chhote tool calls, toh routed bill ~12% zyada, ~$3.7 lakh: order of magnitude wahi.) Per assistant user ~$0.65 a month agar woh roz use kare; per app DAU ~$0.07. Ye number ARPU ke saamne rakho: free feature ke liye ye accept hai ya nahi, product decision hai.
- **Rate limits**: peak pe small model ke liye ~49 lakh uncached input TPM, mid ke liye ~32 lakh, plus 4–6.5 lakh output TPM. Ye default tiers se upar ho sakta hai: provider se limits pehle hi badhwao, ya provisioned throughput, aur gateway pe per-feature quota ([gsd-d05](#/topic/gsd-d05)).
- **Concurrency**: mid jawab 3.8 s, small 1.9 s, ek message average 3.5 s. Peak pe 60 messages/s × 3.49 s = **~209 open SSE streams**. Chhota number: streaming infra yahan problem nahi, token volume hai.
- **Self-host alternative**: saari calls ek 70B-class model pe (FP8, 2 GPUs per replica, prefix caching on). Context 4,100 tokens average hai, toh sirf 110 sequences fit aur TPOT ≤ 40 ms pe batch 95. Peak pe 17 replicas busy, 30% headroom ke saath 23 replicas = **46 GPUs, ~$2 lakh (201k) a month**, average utilisation sirf ~25%. Paper pe routed API ($327k) se ~38% sasta. Dhyaan: ye like-for-like nahi hai: API side small/mid routing use karti hai, self-host side har call 70B pe (conservative choice; ek 8B replica pool pe routing self-host ko aur sasta karegi).
- **Storage**: history 3 GB/day (~1.1 TB/year), raw traces 50 GB/day: 30 din ki retention pe 1.5 TB. Help-centre articles embed karne ka kharcha $3: embeddings yahan rounding error hain.

**Conclusion jo bolni hai**: "Launch API pe: mid model, cached prefix, small model pe routing, ~$3.3 lakh dollars a month, ~$0.65 per active user. Self-hosting paper pe ~40% sasta dikhta hai, par sirf GPU cost hai: 46 GPUs, on-call, 25% utilisation, aur sabse bada sawaal: kya open 70B model hamare Hinglish finance evals pe mid model ka bar pass karta hai? Pehle usse eval karunga; data residency ka hard rule ho toh self-host ya private endpoint pehle din se. Bill ka 90% mid model ka hai, toh agla lever: aur traffic small pe, aur mid ka output chhota."

Whiteboard pe ye block:

```text
ExamplePay assistant (illustrative prices)
Traffic : 50L DAU x 10% x 4 msgs x 1.5 calls = 30L calls/day -> 30/s avg, 90/s peak
Tokens  : 4,000 in (2,500 cached prefix) + 200 out per call -> 12B in + 0.6B out per day
Cost    : mid no cache $1.35M/mo | mid + cache $0.74M | 60% small + cache ~$0.33M (~$0.65/user/mo)
Limits  : peak ~3.2M + 4.9M uncached input TPM, ~1M output TPM -> raise limits, gateway quotas
Streams : 60 msgs/s x 3.5 s = ~210 open SSE streams (not the bottleneck)
Self    : 70B FP8 x2: 17 busy -> 23 replicas = 46 GPUs ~$0.2M/mo at ~25% util (GPU cost only)
=> API + caching + routing now; eval an open 70B on Hinglish finance before any self-host talk
```

### Teen minute mein bolna

1. (20 s) "Assumptions: 10% adoption, 4 messages, 1.5 calls per message, 4k input of which 2.5k is a cacheable prefix, 200 output, peak 3x."
2. (40 s) "30 lakh calls a day, 90 per second at peak, 12 billion input tokens a day. QPS chhota hai, tokens bade."
3. (60 s) "Mid model bina caching $1.35M a month; cached prefix $0.74M; 60% small routing ke saath ~$0.33M, yaani ~$0.65 per active user. Ye ARPU ke saamne rakhna padega."
4. (30 s) "Peak pe millions of input TPM: limits pehle se badhwani hain, gateway pe quotas. Streams sirf ~200, wo problem nahi."
5. (30 s) "Self-host 70B: 46 GPUs, ~$0.2M, 25% utilisation, plus ops. Tabhi jab open model hamare evals pass kare; pehle API, evals, phir decide."

Ye structure har GenAI design ke estimates mein chalta hai: chat ([gsd-d01](#/topic/gsd-d01)), gateway ([gsd-d05](#/topic/gsd-d05)), extraction ([gsd-d10](#/topic/gsd-d10)), voice ([gsd-d11](#/topic/gsd-d11)). Sirf "tokens per call" ki anatomy badalti hai.

::: interview
"Tumne 4,000 input tokens per call maana. Agar asli mein 8,000 nikle toh?" Strong answer: "Depend karta hai ki extra 4,000 tokens kahan se aaye. Agar uncached variable part mein (history, tool results), toh mid ka cached call 8,250 se 20,250 dollars per million calls, yaani ~2.5x, aur TTFT bhi prefill ke saath badhega. Agar cached prefix mein (lamba system prompt), toh sirf ~1.15x. Self-host pe dono cases mein KV per sequence double hota hai, toh SLO batch 95 se 48; GPUs uncached case mein ~2.9x, prefix case mein ~1.4x. Isliye pehle dekhunga 8,000 kahan se aaye: history (trim in chunks, summary), tool results (trim), retrieval (kam chunks). Aur estimate ke saath ek sensitivity line bolta hoon: kaunsa assumption 2x hua toh kaunsa number kitna hilega."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: average pe sizing

"30 calls/s average hai, toh rate limit aur GPUs 30/s ke liye." Kya galat hai?

**Answer**: Traffic din bhar barabar nahi aata. Rate limits aur GPUs **peak** pe tootte hain (yahan 90/s), aur peak ke upar headroom chahiye. Average sirf monthly cost ke liye; capacity peak se.

### Trap 2: output sasta maan liya

"Output tokens kam hain (200 vs 4,000), toh unhe ignore karo." Theek?

**Answer**: Output per token input se kai guna mehenga hai (illustrative 5x), aur har output token ek decode step hai, toh latency bhi wahi chalata hai. 4,000 input vs 200 output pe bhi output mid model ke bill ka bada hissa ho sakta hai (worked example mein mid ke cached call ka 36%), aur chatty model use double kar deta hai.

### Trap 3: history growth bhool gaye

"Ek turn 2,000 tokens ka hai, toh 40 turns = 80,000 tokens." Kya chhoota?

**Answer**: Har turn pe poori history jaati hai: total input N × (S + u) + t × N(N − 1)/2 hai, quadratic. Demo mein 40 turns = 363,200 input tokens, 80,000 nahi. Caching aur "trim in chunks" se ise control karo, aur sliding window har turn khisakaoge toh cache tootega.

### Trap 4: reasoning tokens

"Jawab 300 tokens ka hai, toh output cost 300 × price." Reasoning model pe kya missing hai?

**Answer**: Thinking tokens bhi output rate pe bill hote hain aur dikhte nahi. 2,000 thinking tokens ne demo mein cost 3.9x kiya aur pehla visible token ~22 s der se aaya. Estimate mein `visible + reasoning` likho, aur effort ko design knob banao.

### Trap 5: sirf weights gine

"70B BF16 = 140 GB, do 80 GB GPUs = 160 GB, fit ho gaya." Kya galat hai?

**Answer**: Usable memory ~144 GB, toh KV ke liye 4 GB bachta hai: 2k-token ke sirf 5 sequences, 32k ka ek bhi nahi, aur TPOT SLO bhi nahi milta. KV cache (aur runtime overhead) gino: 4 GPUs ya FP8.

### Trap 6: GPU 100% busy

"Ek GPU 4,500 tokens/s deta hai, toh per million tokens itna sasta." Kya assumption chhupa hai?

**Answer**: Ye roofline-type number hai aur 100% utilisation maanta hai. Peak sizing ke saath average 25–33% rehta hai, aur bill khaali ghanton ka bhi aata hai: per-token cost 3–4x. Upar se ops aur HA ke minimum replicas.

### Trap 7: benchmark ka tokens/s ko user ki speed maan liya

"MLPerf mein ek GPU 12,000 tokens/s deta hai, toh hamare users ko tez jawab milega." Kya galat hai?

**Answer**: Woh bahut saare concurrent streams ka **aggregate** hai, ek user ki speed nahi; per-user speed TPOT se aati hai (40 ms = 25 tokens/s). Aur NVIDIA ki headline FLOPS aksar **sparse** hoti hain: dense ke liye aadha karo.

### Trap 8: MoE ko chhota model samajh liya

"Model 117B hai par sirf 5B active, toh 5B jitni memory chahiye." Theek?

**Answer**: Nahi. Compute active parameters ka (~10 GFLOPs per token), memory total ki: saare experts GPU pe chahiye, aur bade batch mein lagbhag saare padhe jaate hain. MoE = sasta compute, dense jaisi memory.

### Trap 9: prices permanent

"Mid model $3/$15 hai, toh 3 saal ka TCO isi se." Kya risk hai?

**Answer**: Prices, models aur GPU rates har kuch mahine badalte hain. Estimate mein prices ek config ki tarah likho ("illustrative, as of"), method ko stable rakho, aur har quarter dobara chalao. Long-term decisions (GPUs kharidna, multi-year commit) mein price drop ka risk bhi gino.

## Quick recap

- Paanch numbers: tokens per request (input/output alag), cost per month aur per user, peak TPM vs limits, concurrency (Little's law), GPUs agar self-host. Har number ke baad "isliye".
- Request ki anatomy: system + tools + few-shot (cacheable prefix), history, retrieved context, tool results, user message, visible output, reasoning tokens, aur images/PDF pages/audio (pixels, pages, seconds se). Hinglish pe buffer, tokenizer se gino.
- Bill: calls (messages nahi) × (uncached input + 0.1x cache reads + 1.25x writes + output incl. reasoning) × 30; per user vs ARPU. Levers: tier, routing, output length, context size, caching, batch, effort.
- Chat history quadratic: N × (S + u) + t × N(N − 1)/2. Caching sabse bada lever; per-turn sliding window cache todti hai; **trim in chunks**.
- Rate limits peak pe: RPM, input TPM (aksar sirf uncached), output TPM. Concurrency = rate × time: 150 req/s × 10 s = 1,500 streams; agent runs durable state mein.
- Latency: per-stage p95 budget, independent stages parallel, decode haavi, prompt length TTFT mein.
- Self-host: weights = params × bytes; KV per token = 2 × layers × KV heads × head_dim × bytes (8B: 128 KiB, 70B: 320 KiB); decode bandwidth-bound (step ≈ bytes read / bandwidth), prefill compute-bound (2 × active params × tokens / FLOPS). Batch aggregate badhata hai, per-user speed nahi; batch ki limit memory aur TPOT SLO mein jo pehle aaye.
- GPUs = peak req/s × GPU-seconds per request × headroom; cost per token utilisation ke ulte chalta hai. Small API ke against bada self-hosted model aam taur pe nahi jeetta; ops aur HA alag.
- MoE: memory total, compute active. Quantisation: GPUs aadhe, par eval ke saath. NVIDIA headline FLOPS sparse; MLPerf tokens/s aggregate.

::: card
@q GenAI design ke estimates section mein kaunse paanch numbers chahiye?
@a Tokens per request (input aur output alag), cost per month aur per user per month, peak tokens per minute vs provider limits, concurrency (open streams ya agent runs, Little's law se), aur self-host ho toh GPUs. Har number ke baad ek decision bolo: caching, routing, limits badhwana, SSE infra, self-host ya nahi.
:::

::: card
@q Ek LLM request ke input tokens kin hisson se bante hain?
@a System prompt, tool schemas, few-shot examples (ye teen stable prefix, cacheable), conversation history, retrieved chunks, tool results aur user message. Output mein visible jawab aur reasoning tokens. Multimodal mein images, PDF pages aur audio bhi. Ek number nahi, components bolo, kyunki har ek alag tarah se badhta hai.
:::

::: card
@q Estimate mein "messages" ki jagah "LLM calls" kyun gino?
@a Ek user message ke peeche aksar kai calls hote hain: tool chunna, tool result ke saath jawab, guardrail, query rewrite. Agent task mein 10–50. Bill aur rate limits calls pe lagte hain, toh calls per message ek alag assumption rakho, warna estimate 1.5–3x kam aayega.
:::

::: card
@q Reasoning tokens cost aur latency estimate ko kaise badalte hain?
@a Thinking tokens output rate pe bill hote hain aur user ko dikhte nahi. Mid tier pe 2,000 in + 300 out $0.0105 hai; 2,000 thinking tokens jodo toh $0.0405, ~3.9x. Aur pehla visible token thinking ke baad aata hai, 90 tokens/s pe ~22 s. Estimate mein output = visible + reasoning, aur effort ko knob ki tarah use karo.
:::

::: card
@q Image, PDF aur audio inputs ke tokens kaise estimate karte ho?
@a Image: patches mein tootti hai, toh tokens pixel area ke saath badhte hain, ek max size tak downscale ke baad. PDF page: page ka text plus page ki image, dono, × pages. Audio: tokens per second, input aur output ke rates alag ho sakte hain. Exact patch size aur rates vendor ke docs se, aur sirf zaroori resolution bhejo.
:::

::: card
@q Lambi chat ka input cost quadratic kyun hota hai, aur kaise control karoge?
@a API stateless hai, har turn poori history bhejta hai: total input = N × (S + u) + t × N(N − 1)/2. 40 turns pe 10 turns ka ~10x. Control: stable prefix aur history pe prompt caching, aur history ko budget pe trim karna, par chunks mein: 6k tak badhne do, phir 3k tak kaato, taaki cuts ke beech cache chalta rahe. Purane facts pin ya summarise karo.
:::

::: card
@q Sliding window se tokens aadhe ho gaye, phir bhi bill badh gaya. Kaise?
@a Har turn window khisakti hai, toh system prompt ke baad ka prefix har request mein badal jaata hai aur sirf system prompt cache hota hai. Poori history + warm cache mein zyada tokens jaate hain par zyaadatar 0.1x pe padhe jaate hain. Demo mein sliding window $0.52 aur full + cache $0.34 per chat. Fix: trim in chunks, har turn nahi.
:::

::: card
@q Peak pe provider ki rate limit kaise check karoge, aur kam pade toh kya karoge?
@a RPM = peak req/s × 60; input TPM = RPM × input tokens (kuch providers sirf uncached ginte hain); output TPM = RPM × output tokens. Account tier se compare karo. Kam pade toh: caching, chhota output, small model routing, higher tier ya provisioned throughput, gateway ke peeche multiple regions/providers aur per-feature quotas, aur non-real-time kaam queue + batch pe.
:::

::: card
@q LLM product mein Little's law kahan lagta hai?
@a Concurrency = arrival rate × time in system. Streams: 150 req/s × 10 s = 1,500 open SSE connections, jo LB, gateway aur app server size karte hain. Agents: 2 tasks/s × 90 s = 180 runs ek saath, jinka state durable store mein chahiye. Aur ulta: concurrency limit fixed ho toh slow model throughput ghata deta hai.
:::

::: card
@q RAG chat ka latency budget kaise banaoge?
@a Stages mein todo, har stage ka p95: gateway, input guardrail, embedding, search, rerank, LLM TTFT, phir decode = output tokens / speed. Pehla token aur end to end dono likho. Independent stages (guardrail aur retrieval) parallel chalao. Decode aksar sabse bada hissa hai, toh streaming aur chhota output; lamba prompt TTFT badhata hai.
:::

::: card
@q Self-hosted model ki GPU memory ka hisaab kaise karte ho?
@a Weights = parameters × bytes (BF16 2, FP8 1, FP4 ~0.5). Usable memory ~90% maano. Bachi hui memory KV cache ki: KV per token = 2 × layers × KV heads × head_dim × bytes. Max sequences = KV space / (KV per token × tokens per sequence). 70B BF16 do 80 GB GPUs pe weights fit karta hai par KV ke liye sirf ~4 GB: kaam ka nahi.
:::

::: card
@q Llama 3.1 8B aur 70B ka KV cache per token kitna hai, aur GQA ka kya role hai?
@a 8B: 32 layers, 8 KV heads, head_dim 128, BF16 → 2 × 32 × 8 × 128 × 2 = 131,072 bytes (128 KiB). 70B: 80 layers → 327,680 bytes (320 KiB), 32k context pe ~10 GiB per sequence. GQA mein kai query heads ek KV head share karte hain; 70B mein 64 query heads aur 8 KV heads, toh MHA ke muqable KV 8x chhota.
:::

::: card
@q Decode memory-bandwidth-bound kyun hai, aur isse speed ka upper bound kaise nikalta hai?
@a Har decode step poore weights ek baar padhta hai aur har sequence ka KV, par FLOPs chhote hain. Step time ≈ bytes read / bandwidth. 8B BF16 = 16 GB / 3.35 TB/s ≈ 4.8 ms, toh ek user ke liye ~209 tokens/s se zyada nahi. GPU ~300 FLOPs per byte kar sakta hai, decode batch B pe ~B FLOPs per byte, toh compute-bound hone ke liye batch ~300 chahiye.
:::

::: card
@q Prefill ka time kaise estimate karte ho?
@a Forward pass ≈ 2 × active parameters FLOPs per token, toh prefill ≈ 2 × params × prompt tokens / (GPUs × peak FLOPS × efficiency). 8B, 2,000 tokens, 1,000 TFLOPS, 50%: 0.064 s. 70B FP8 do GPUs pe 32k prompt: 2N se ~2.3 s, attention term ke saath ~3 s. TTFT = queue + prefill, isliye lambe prompts aur load dono TTFT badhate hain; prefix caching shared prefix ka prefill bachata hai.
:::

::: card
@q Batch size badhane se kya badalta hai, aur batch kaun decide karta hai?
@a Weights ek baar padhe jaate hain aur zyada sequences ke kaam aate hain, toh aggregate tokens/s badhta hai; par har step mein KV reads badhte hain, toh har user ki speed girti hai. Demo mein batch 1 se 198: aggregate 45x, per-user 4.4x slow. Batch ko memory bharne tak mat badhao: limit memory aur TPOT SLO (jaise TPOT ≤ 40 ms) mein jo pehle aaye; 2k-token requests pe SLO pehle aata hai, 32k pe memory.
:::

::: card
@q Target load ke liye kitne GPUs chahiye, ye kaise nikaaloge?
@a Per replica: prefill time + output tokens / decode tokens/s (SLO batch pe) = replica-seconds per request; × GPUs per replica = GPU-seconds. Busy GPUs = peak req/s × GPU-seconds. Phir 30% headroom, whole replicas mein round up, HA ke liye kam se kam 2 replicas. Cost = GPUs × $/GPU-hour × 730. Asli number load test se, roofline sirf order of magnitude.
:::

::: card
@q Self-hosted cost per million tokens utilisation pe kaise depend karta hai?
@a GPU ka bill har ghante aata hai, toh cost per request = GPU-seconds × $/GPU-second / utilisation. 100% se 10% pe cost 10x. Peak ke liye size karne pe average 25–33% rehta hai. Illustrative demo mein 8B ek GPU pe small API se ~31% utilisation pe barabar hota hai, aur 70B FP8 small API ko practically kabhi nahi harata.
:::

::: card
@q MoE model ki memory aur compute ka estimate kaise alag hai?
@a Compute active parameters ka: 117B total / 5.1B active model ~10 GFLOPs per token, dense 70B ka ~1/14. Memory total ki: saare experts GPU pe chahiye (~4-bit pe ~59 GB). Batch 1 pe sirf active experts padhte hain, par bade batch mein lagbhag saare. MoE = sasta compute, dense jaisi memory.
:::

::: card
@q Benchmarks aur datasheets ke numbers estimate mein use karte waqt kya dhyan rakhoge?
@a NVIDIA ki headline FLOPS aksar sparse hoti hain: dense ke liye aadha karo. MLPerf ke tokens/s bahut saare streams ka aggregate hai, tuned setup aur naye GPUs pe: ek user ki speed nahi, aur tight TPOT pe kam. Vendor ka cost per million full utilisation pe hota hai. In se sirf range lo, planning apne load test se.
:::

::: card
@q Embeddings, vector storage aur traces ka estimate kaise karte ho?
@a Embeddings: corpus tokens × price (paisa chhota) aur time = tokens / rate limit (asli constraint); model badla toh re-embed. Vectors: count × dims × bytes + HNSW graph (~M × 8–10 bytes) + metadata + text. Traces: calls × tokens × ~4 bytes × retention, aksar GBs per day; prefix ka hash rakho, PII redact karo, sample karo.
:::

::: quiz
@q Ek chat mein system prompt 2,000 tokens, user message 60 aur reply 300 tokens hai, poori history har turn bheji jaati hai. 40 turns mein kul kitne input tokens jaate hain?
@options
- 82,400
- 363,200
- 96,000
- 16,100
@answer 2
@explain Closed form: N × (S + u) + t × N(N − 1)/2 = 40 × 2,060 + 360 × 780 = 82,400 + 280,800 = 363,200. 82,400 sirf prefix aur user messages hain (history bhool gaye), aur 16,100 sirf aakhri turn ki request hai. History quadratic badhti hai.
:::

::: quiz
@q Upar wali 40-turn chat mein team ne cost kam karne ke liye har turn pe sliding window lagaya (history max 3,000 tokens). Tokens aadhe ho gaye par bill pehle wale "full history + warm cache" setup se zyada aaya. Sabse sahi wajah?
@options
- Sliding window output tokens badha deta hai
- Rate limit ki wajah se retries badh gaye
- Window har turn khisakti hai, toh prefix badalta hai aur sirf system prompt cache hota hai; baaki sab full price pe
- Sliding window mein system prompt bhejna band ho jaata hai
@answer 3
@explain Cache prefix match pe chalta hai. Har turn sabse purana turn hatane se system prompt ke baad sab kuch badal jaata hai, toh history har baar full price pe jaati hai. Full history + warm cache mein zyada tokens jaate hain par zyaadatar 0.1x pe. Fix: trim in chunks. Output tokens aur system prompt dono strategies mein same hain.
:::

::: quiz
@q Ek app ka peak 150 req/s hai, har request 5,000 input aur 400 output tokens ki. Peak pe input tokens per minute kitne hain?
@options
- 4.5 crore (45 million)
- 7.5 lakh (750,000)
- 36 lakh (3.6 million)
- 45 crore (450 million)
@answer 1
@explain RPM = 150 × 60 = 9,000; input TPM = 9,000 × 5,000 = 45,000,000 = 4.5 crore. 36 lakh output TPM hai (9,000 × 400), aur 7.5 lakh per second ka number hai (150 × 5,000), minute ka nahi.
:::

::: quiz
@q Ek research agent ka task average 90 s chalta hai aur peak pe 2 tasks per second shuru hote hain. Kis cheez ka design isse sabse zyada badlega?
@options
- Embedding model ke dimensions
- Har run ka state: ~180 runs ek saath, minutes tak, toh durable store aur async job API
- Output ka JSON format
- Model ka tokenizer
@answer 2
@explain Little's law: 2 × 90 = 180 runs ek saath, har ek minutes tak zinda. Unka state threads mein nahi, durable store mein chahiye (crash ke baad resume), aur client ko 202 + status wala async API. Baaki options is number se seedha nahi badalte.
:::

::: quiz
@q Illustrative GPU: 80 GB, 3.35 TB/s. Ek 8B model BF16 mein (16 GB weights), batch 1. Ek user ke liye decode speed ka upper bound kya hai?
@options
- ~60,000 tokens/s, kyunki GPU 1,000 TFLOPS deta hai aur ek token ~16 GFLOPs ka hai
- ~20 tokens/s
- ~10,000 tokens/s
- ~209 tokens/s, kyunki har token pe 16 GB padhna padta hai
@answer 4
@explain Decode bandwidth-bound hai: har step poore weights padhta hai. 16 GB / 3.35 TB/s ≈ 4.8 ms per token ≈ 209 tokens/s, chahe FLOPs kitne bhi hon. FLOPs se nikla ~60,000 galat roofline hai (compute yahan bottleneck nahi); asli mein KV reads aur efficiency se aur kam milega.
:::

::: quiz
@q Team kehti hai: "70B BF16 model (140 GB weights) do 80 GB GPUs pe fit ho jaata hai, isi pe production chalayenge." Sabse badi problem?
@options
- Usable memory ~144 GB hai, toh KV cache ke liye ~4 GB bachta hai: bahut kam sequences, aur TPOT SLO bhi nahi milega
- BF16 GPUs pe chal hi nahi sakta
- Do GPUs pe tensor parallelism possible nahi
- Weights 70 GB hi hain, toh 90 GB bachega
@answer 1
@explain Weights fit hona kaafi nahi: KV cache bhi chahiye. ~4 GB mein 2k tokens ke sirf ~5 sequences aate hain aur 32k ka ek bhi nahi, aur do GPUs ki bandwidth pe (50% efficiency) 140 GB padhne mein hi ~42 ms per step lagta hai. 70 GB FP8 ka size hai, BF16 ka nahi; TP do GPUs pe bilkul possible hai.
:::

::: quiz
@q Decode batch 1 se 198 kiya (memory full). Kya expect karna chahiye?
@options
- Har user ki speed bhi badhegi aur aggregate bhi
- Kuch nahi badlega, decode compute-bound hai
- Aggregate tokens/s kai guna badhega, par har user ki speed giregi; batch TPOT SLO se chuno
- Aggregate girega kyunki KV cache bhar gaya
@answer 3
@explain Weights har step ek baar padhe jaate hain aur zyada sequences ke kaam aate hain, toh aggregate badhta hai (demo mein ~45x), par KV reads badhne se step lamba hota hai aur per-user speed girti hai (~4.4x). Decode bandwidth-bound hai, compute-bound nahi. Isliye batch ki limit TPOT SLO deta hai.
:::

::: quiz
@q Self-hosted 8B model 100% busy pe $0.094 per million tokens padta hai. Fleet peak ke liye size hui hai aur average utilisation 25% hai. Effective cost kitna?
@options
- ~$0.38 per million: utilisation ke ulte chalta hai
- $0.094 per million: per token cost utilisation pe depend nahi karta
- ~$0.024 per million
- ~$0.12 per million
@answer 1
@explain GPU ka bill har ghante aata hai, toh cost per token = full-utilisation cost / utilisation = 0.094 / 0.25 ≈ $0.38. Yahi wajah hai ki self-hosting ke estimate mein utilisation ek explicit assumption hona chahiye, aur small hosted API ke against break-even aksar nahi aata.
:::

::: quiz
@q Ek MoE model ke 117B total aur 5.1B active parameters hain. Self-hosting estimate ka kaunsa statement sahi hai?
@options
- Memory aur compute dono 5.1B model jaise
- Memory aur compute dono 117B dense model jaise
- Memory 5.1B jaisi, compute 117B jaisa
- Compute ~5.1B jaisa (~10 GFLOPs per token), memory saare 117B ki
@answer 4
@explain Har token ke liye sirf kuch experts chalte hain, toh FLOPs active parameters ke hisaab se: 2 × 5.1B ≈ 10 GFLOPs. Par agla token koi bhi expert chun sakta hai, toh saare 117B GPU memory mein chahiye, aur bade batch mein lagbhag saare padhe bhi jaate hain.
:::

::: quiz
@q MLPerf result mein ek GPU 12,800 tokens/s deta hai. Iska sahi use kya hai?
@options
- Har user ko 12,800 tokens/s milenge
- Ise apne GPU count ka exact input bana do
- Ye number sparse FLOPS pe hai, isliye double karo
- Ye bahut saare concurrent streams ka aggregate hai, tuned setup pe; per-user speed TPOT se aati hai, aur planning apne load test se
@answer 4
@explain MLPerf Server/Interactive numbers poore system ka aggregate throughput hain, latency bounds ke andar, tuned submissions mein. Ek user ki speed TPOT pe depend karti hai (40 ms = 25 tokens/s). Range samajhne ke liye useful, exact planning ke liye apna load test. Sparse wali baat FLOPS datasheets ki hai, tokens/s ki nahi.
:::
