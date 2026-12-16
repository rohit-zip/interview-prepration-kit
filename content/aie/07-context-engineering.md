# Context engineering

[aie-06](#/topic/aie-06) mein prompt **kaise likhna hai** dekha: saaf instructions, tags, examples, output format. Par ek baar prompt theek-thaak ho gaya, toh quality ka sabse bada lever badal jaata hai: **context window mein kya jaata hai, kis order mein, aur kya kaata jaata hai**. Model sirf wahi jaanta hai jo us ek request mein hai ([aie-01](#/topic/aie-01): API stateless hai). Galat document daala toh galat jawab, sahi document beech mein dab gaya toh bhi galat jawab, aur sab kuch daal diya toh paisa, latency aur quality teeno ka nuksaan. Is chapter mein: window ke liye kaun-kaun ladta hai, ek token budget allocator, lambe context ki asli keemat ("lost in the middle", "context rot"), documents ki placement, conversation history (sliding window, summary, pinned facts), prompt caching ka layout aur pricing aur kya cache todta hai, aur agents ke liye context (tool results trim karna, compaction, sub-agents, just-in-time retrieval, notes files). Retrieval khud (chunking, hybrid search, reranking) [aie-09](#/topic/aie-09) aur [aie-10](#/topic/aie-10) mein hai; agent loop [aie-12](#/topic/aie-12) mein; durable memory [aie-14](#/topic/aie-14) mein. Saare `java run` demos canned token counts aur illustrative prices pe chalte hain: network nahi, API key nahi.

## Idea: model sirf wahi jaanta hai jo window mein hai

Har LLM request ke peeche tumhara code ek **context** jodta hai: system prompt, tool definitions, kuch retrieved documents, pichli conversation, pichle tool results, user ka sawaal. Model ke liye yahi poori duniya hai. Use tumhare database, tumhari pichli request ya kal ki chat ka kuch nahi pata, jab tak tum use is request mein na daalo.

**Context engineering** = har step pe ye decide karna ki model ko kaam theek se karne ke liye **kya chahiye**, aur use sahi shape, sahi order aur sahi size mein dena. Prompt engineering is ka ek hissa hai:

| | Prompt engineering ([aie-06](#/topic/aie-06)) | Context engineering (ye chapter) |
|---|---|---|
| Sawaal | Instructions kaise likhoon? | Window mein kya daaloon, kya chhodoon, kis order mein? |
| Unit | Ek prompt template | Har request pe dynamically bana poora context |
| Lever | Clarity, examples, format | Retrieval, history, tool results, memory, caching layout, budgets |
| Kab bada problem | Shuru mein, har feature | Lambi conversations, RAG, agents, jab window bharne lage |

```mermaid
flowchart LR
    S["System prompt + tools"] --> A["Context assembler (your code)"]
    R["Retrieved documents"] --> A
    H["Conversation history"] --> A
    M["Memory and pinned facts"] --> A
    T["Tool results"] --> A
    Q["User question"] --> A
    A -->|"budget, order, trimming"| W["Context window"]
    W --> L["LLM"]
```

Diagram ka beech wala box, **context assembler**, tumhara code hai. Wahi is chapter ka hero hai: model badalne se pehle, aksar yahi badalne se quality sabse zyada sudharti hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md G7, G8): "context engineering" term June 2025 mein popular hua: Tobi Lütke ne ise "the art of providing all the context for the task to be plausibly solvable by the LLM" kaha aur Andrej Karpathy ne ise aage badhaya (Simon Willison ka write-up, 27 Jun 2025; exact tweet dates verify nahi kiye). Anthropic Engineering ke post "Effective context engineering for AI agents" (29 Sep 2025) ne context ko ek finite **"attention budget"** kaha aur compaction, structured note-taking (jaise `NOTES.md`), sub-agents aur just-in-time retrieval recommend kiye. In sab pe neeche baat hogi.
:::

## Window ke liye kaun ladta hai

Context window ek fixed size ka dabba hai (tokens mein), aur ye sab usmein jagah maangte hain:

| Hissa | Typical size (illustrative) | Har request pe badalta hai? | Notes |
|---|---|---|---|
| System prompt | 500 – 5,000 | Nahi | Rules, role, format, examples ([aie-06](#/topic/aie-06)) |
| Tool definitions | 200 – 1,000 per tool | Nahi (aam taur pe) | Har tool ka naam, description, JSON schema. 30 tools = kaafi tokens ([aie-11](#/topic/aie-11)) |
| Retrieved documents | 500 – 2,000 per chunk | Haan | RAG ka output ([aie-09](#/topic/aie-09)) |
| Conversation history | Har turn ke saath badhti hai | Haan, badhti jaati hai | API stateless hai, toh har turn pe poori bhejni padti hai ([aie-05](#/topic/aie-05)) |
| Memory / pinned facts | 100 – 1,000 | Kabhi-kabhi | User preferences, important IDs ([aie-14](#/topic/aie-14)) |
| Tool results | 10 se 100,000+ | Haan | Sabse khatarnak: ek search ya log dump poora window kha sakta hai |
| User question | 10 – 500 | Haan | Hamesha jaana chahiye |
| **Output room** | `max_tokens` | | Input + output ek hi window share karte hain |

Aakhri row bhool jaana common galti hai. Window 100k ka hai aur input 99k ka, toh jawab ke liye sirf 1k bacha, aur jawab beech mein kat jaayega. Reasoning models pe thinking tokens bhi output budget mein gine jaate hain, toh output room aur zyada chahiye.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2, D3, C3, B5, F6): Anthropic, OpenAI aur Google ke current frontier models ka context window lagbhag 1M tokens hai (OpenAI 1.05M), max output 64K–128K. Anthropic pe `max_tokens` thinking + text dono cover karta hai, aur thinking output ki tarah bill hota hai. Claude ka naya tokenizer (Opus 4.7 se) same text ke liye zyada tokens banata hai: 1M tokens lagbhag 555k English words, jabki pehle ke models pe lagbhag 750k. Anthropic koi tokenizer library publish nahi karta; count ke liye `POST /v1/messages/count_tokens`. Isliye budget code mein provider ke counter se count karo, chars/4 jaise andaaze se nahi.
:::

## Token budget allocator

Jab sab kuch fit nahi hota (aur production mein aksar nahi hota), toh kisi ko decide karna padta hai ki kya rahega. Ye decision **code mein, explicitly** hona chahiye, "jo pehle aaya woh baitha" ke bharose nahi. Ek simple allocator:

1. Budget = window − output reserve.
2. **Must-haves** pehle: system prompt, tool definitions, user ka sawaal, aur latest tool result (agent ko uska jawab chahiye). Inke bina request ka matlab nahi.
3. Phir **retrieved documents** rank order mein. Jo fit nahi hota woh poora drop (aadha document aksar galat jawab deta hai, kyunki uska conclusion kat jaata hai).
4. Phir **history**, newest first. Jo turn fit nahi hua wahan ruk jao, taaki rakhi hui history mein gap na ho.
5. Har tool result pe pehle se ek **cap**: koi bhi ek result budget ka bada hissa na kha sake.

```java run
import java.util.*;

public class Main {
    enum Kind { SYSTEM, TOOLS, QUESTION, TOOL_RESULT, DOC, HISTORY }

    // Token counts are canned here; a real system counts with the provider's tokenizer or count endpoint.
    record Item(String name, Kind kind, int tokens) {}

    static final int WINDOW = 14_000;           // illustrative context window
    static final int OUTPUT_RESERVE = 2_000;    // room for the answer (max_tokens)
    static final int TOOL_RESULT_CAP = 1_500;   // no single tool result may take more than this

    static Item capToolResult(Item it) {
        if (it.kind() != Kind.TOOL_RESULT || it.tokens() <= TOOL_RESULT_CAP) return it;
        // keep the head and the tail, replace the middle with a marker the model can read
        return new Item(it.name() + " (head+tail)", it.kind(), TOOL_RESULT_CAP);
    }

    static void allocate(String title, List<Item> items, boolean capTools) {
        System.out.println("== " + title + " ==");
        int budget = WINDOW - OUTPUT_RESERVE, used = 0;
        List<Item> work = items.stream().map(i -> capTools ? capToolResult(i) : i).toList();

        // 1. must-haves: system prompt, tool definitions, the question, the latest tool result
        for (Item it : work) {
            if (it.kind() == Kind.DOC || it.kind() == Kind.HISTORY) continue;
            used += it.tokens();
            System.out.printf("  %-8s %-38s %6d  total %6d%n", "MUST", it.name(), it.tokens(), used);
        }
        if (used > budget) {
            System.out.println("  must-haves alone need " + used + " > budget " + budget + ": request fails or truncates blindly");
            System.out.println();
            return;
        }
        // 2. retrieved documents in rank order; a document that does not fit is dropped whole
        for (Item it : work) {
            if (it.kind() != Kind.DOC) continue;
            boolean fits = used + it.tokens() <= budget;
            if (fits) used += it.tokens();
            System.out.printf("  %-8s %-38s %6d  total %6d%n", fits ? "KEEP" : "DROP", it.name(), it.tokens(), used);
        }
        // 3. history newest first; stop at the first turn that does not fit, so the kept part has no gap
        boolean full = false;
        for (Item it : work) {
            if (it.kind() != Kind.HISTORY) continue;
            boolean fits = !full && used + it.tokens() <= budget;
            if (fits) used += it.tokens(); else full = true;
            System.out.printf("  %-8s %-38s %6d  total %6d%n", fits ? "KEEP" : "DROP", it.name(), it.tokens(), used);
        }
        System.out.printf("  input %d of budget %d (window %d, %d reserved for output)%n%n", used, budget, WINDOW, OUTPUT_RESERVE);
    }

    public static void main(String[] args) {
        List<Item> base = List.of(
                new Item("system prompt", Kind.SYSTEM, 900),
                new Item("tool definitions (6 tools)", Kind.TOOLS, 1_400),
                new Item("user question", Kind.QUESTION, 150),
                new Item("doc rank 1: refund-policy.md#3", Kind.DOC, 1_800),
                new Item("doc rank 2: refund-policy.md#4", Kind.DOC, 1_600),
                new Item("doc rank 3: shipping-faq.md#1", Kind.DOC, 3_400),
                new Item("doc rank 4: cod-rules.md#2", Kind.DOC, 2_900),
                new Item("doc rank 5: gift-cards.md#1", Kind.DOC, 1_200),
                new Item("history turn 9 (newest)", Kind.HISTORY, 700),
                new Item("history turn 8", Kind.HISTORY, 900),
                new Item("history turn 7", Kind.HISTORY, 1_300),
                new Item("history turn 6", Kind.HISTORY, 600));

        allocate("normal request", base, true);

        List<Item> withHugeTool = new ArrayList<>(base);
        withHugeTool.add(3, new Item("tool result: order_search", Kind.TOOL_RESULT, 30_000));
        allocate("huge tool result, no cap", withHugeTool, false);
        allocate("huge tool result, capped", withHugeTool, true);
    }
}
```

```output
== normal request ==
  MUST     system prompt                             900  total    900
  MUST     tool definitions (6 tools)               1400  total   2300
  MUST     user question                             150  total   2450
  KEEP     doc rank 1: refund-policy.md#3           1800  total   4250
  KEEP     doc rank 2: refund-policy.md#4           1600  total   5850
  KEEP     doc rank 3: shipping-faq.md#1            3400  total   9250
  DROP     doc rank 4: cod-rules.md#2               2900  total   9250
  KEEP     doc rank 5: gift-cards.md#1              1200  total  10450
  KEEP     history turn 9 (newest)                   700  total  11150
  DROP     history turn 8                            900  total  11150
  DROP     history turn 7                           1300  total  11150
  DROP     history turn 6                            600  total  11150
  input 11150 of budget 12000 (window 14000, 2000 reserved for output)

== huge tool result, no cap ==
  MUST     system prompt                             900  total    900
  MUST     tool definitions (6 tools)               1400  total   2300
  MUST     user question                             150  total   2450
  MUST     tool result: order_search               30000  total  32450
  must-haves alone need 32450 > budget 12000: request fails or truncates blindly

== huge tool result, capped ==
  MUST     system prompt                             900  total    900
  MUST     tool definitions (6 tools)               1400  total   2300
  MUST     user question                             150  total   2450
  MUST     tool result: order_search (head+tail)    1500  total   3950
  KEEP     doc rank 1: refund-policy.md#3           1800  total   5750
  KEEP     doc rank 2: refund-policy.md#4           1600  total   7350
  KEEP     doc rank 3: shipping-faq.md#1            3400  total  10750
  DROP     doc rank 4: cod-rules.md#2               2900  total  10750
  KEEP     doc rank 5: gift-cards.md#1              1200  total  11950
  DROP     history turn 9 (newest)                   700  total  11950
  DROP     history turn 8                            900  total  11950
  DROP     history turn 7                           1300  total  11950
  DROP     history turn 6                            600  total  11950
  input 11950 of budget 12000 (window 14000, 2000 reserved for output)
```

Output padho:

- **Normal request**: must-haves 2,450 tokens. Docs rank 1–3 fit hue (9,250). Rank 4 (2,900) fit nahi hua, toh **poora drop**, par rank 5 (1,200) phir bhi fit ho gaya: greedy allocator chhote documents se khaali jagah bhar leta hai. History mein sirf newest turn 9 aaya; turn 8 (900) fit nahi hua toh allocator ruk gaya, aur turn 6 (600) fit ho sakta tha phir bhi nahi liya, kyunki turn 9 ke baad seedha turn 6 dikhana conversation ko confusing bana deta.
- **Huge tool result, no cap**: ek `order_search` ne 30,000 tokens lautaye. Must-haves hi 32,450 ho gaye, budget 12,000. Ab do hi raaste: request fail (context window exceeded) ya koi "blind" truncation jo pata nahi kya kaat de. Ye agents mein bahut common bug hai.
- **Capped**: wahi result 1,500 tokens pe cap (head + tail rakha, beech mein marker). Ab docs pehle jaise fit hue (rank 4 phir drop), par is baar history ke liye jagah nahi bachi: newest turn 9 bhi drop. Ye ek product decision hai: shayad history ke liye ek **minimum reserve** chahiye (jaise last 2 turns hamesha). Allocator explicit ho toh aisi baatein dikhti hain aur tum unhe consciously tune kar sakte ho.

Real allocator mein kuch aur baatein:

- Token counts provider ke tokenizer ya count endpoint se lo, aur thoda safety margin rakho.
- Har drop ko **log** karo ("dropped doc rank 4, 2,900 tokens"). Galat jawab debug karte waqt pehla sawaal yahi hota hai: kya sahi document context mein tha?
- Priority order ek config hai: support bot ke liye history important hai, document Q&A ke liye docs.
- Documents ko drop karne ke bajaye kabhi **chhota version** (summary ya sirf relevant paragraphs) daal sakte ho. Ye retrieval ka kaam hai ([aie-10](#/topic/aie-10)).

## Long context is not free

Naye models ke windows bahut bade hain. Toh "sab kuch daal do, model khud dhoondh lega" kyun nahi? Teen wajah: **cost, latency aur quality**.

### Cost aur latency

Input tokens ka paisa lagta hai, aur prefill ([aie-01](#/topic/aie-01)) input ke saath badhta hai: lamba input = zyada time to first token. Neeche ek illustrative comparison: poora knowledge base (380k tokens) har request mein vs top 20 ya top 6 retrieved chunks, 20,000 requests per day.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative price, see the note box for current ones
    static final BigDecimal INPUT_PER_MTOK = new BigDecimal("3.00");
    // illustrative price, see the note box for current ones
    static final BigDecimal OUTPUT_PER_MTOK = new BigDecimal("15.00");
    static final BigDecimal MILLION = new BigDecimal("1000000");

    // Illustrative latency model: fixed overhead + prefill (parallel over the input) + decode (one token at a time).
    static final double OVERHEAD_S = 0.4;
    static final double PREFILL_TOKENS_PER_S = 20_000;
    static final double DECODE_TOKENS_PER_S = 60;

    record Strategy(String name, int inputTokens, int outputTokens) {}

    static BigDecimal cost(Strategy s) {
        BigDecimal in = INPUT_PER_MTOK.multiply(BigDecimal.valueOf(s.inputTokens())).divide(MILLION);
        BigDecimal out = OUTPUT_PER_MTOK.multiply(BigDecimal.valueOf(s.outputTokens())).divide(MILLION);
        return in.add(out);
    }

    public static void main(String[] args) {
        int requestsPerDay = 20_000;
        List<Strategy> strategies = List.of(
                new Strategy("whole knowledge base in the prompt", 380_000, 400),
                new Strategy("top 20 retrieved chunks", 16_000, 400),
                new Strategy("top 6 retrieved chunks", 5_000, 400));

        System.out.printf("%-36s %8s %10s %7s %8s %12s%n", "strategy", "input", "cost/req", "TTFT", "total", "cost/day");
        for (Strategy s : strategies) {
            BigDecimal perReq = cost(s);
            BigDecimal perDay = perReq.multiply(BigDecimal.valueOf(requestsPerDay)).setScale(2, RoundingMode.HALF_UP);
            double ttft = OVERHEAD_S + s.inputTokens() / PREFILL_TOKENS_PER_S;
            double total = ttft + s.outputTokens() / DECODE_TOKENS_PER_S;
            System.out.printf(Locale.ROOT, "%-36s %8d %10s %6.2fs %7.2fs %12s%n", s.name(), s.inputTokens(),
                    "$" + perReq.setScale(4, RoundingMode.HALF_UP), ttft, total, "$" + perDay);
        }
        BigDecimal ratio = cost(strategies.get(0)).divide(cost(strategies.get(2)), 1, RoundingMode.HALF_UP);
        System.out.println();
        System.out.println("stuffing everything costs " + ratio + "x the top-6 version per request,");
        System.out.println("and the answer still depends on the model finding one paragraph in 380k tokens");
    }
}
```

```output
strategy                                input   cost/req    TTFT    total     cost/day
whole knowledge base in the prompt     380000    $1.1460  19.40s   26.07s    $22920.00
top 20 retrieved chunks                 16000    $0.0540   1.20s    7.87s     $1080.00
top 6 retrieved chunks                   5000    $0.0210   0.65s    7.32s      $420.00

stuffing everything costs 54.6x the top-6 version per request,
and the answer still depends on the model finding one paragraph in 380k tokens
```

Output padho:

- Per request: $1.1460 vs $0.0210, yaani lagbhag **55 guna**. Per day $22,920 vs $420. Ek mahine mein ye farak ek team ki salary jitna hai.
- TTFT 19.4 s vs 0.65 s (illustrative prefill rate pe). User ke liye 19 second ka khaali screen matlab feature fail.
- Total latency mein decode (400 output tokens) teeno mein same 6.67 s hai: output length alag lever hai ([aie-03](#/topic/aie-03)).
- Agar knowledge base static hai, toh prompt caching (neeche) stuffed version ka input cost aur prefill time kaafi kam kar sakti hai. Par quality wala problem, jo agla section hai, caching se nahi jaata.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2): kuch providers lambe prompts pe zyada rate lete hain. OpenAI pe 272K input tokens ke upar "Long" rates lagte hain (lagbhag 2x input; Astra pe poori request pe). Anthropic ka `claude-haiku-5-5` 100K tokens tak $0.10/$0.50 per MTok aur usse upar $0.50/$2.50. Matlab "sab daal do" ka bill linear se bhi tez badh sakta hai.
:::

### Quality: lost in the middle aur context rot

Do research results jo har AI engineer ko pata hone chahiye:

- **Lost in the middle**: jab relevant jaankari ek lambe context ke **shuru ya end** mein hoti hai toh models use sabse achha use karte hain, aur **beech mein** ho toh sabse bura. Matlab position maayne rakhti hai.
- **Context rot**: input lamba hone ke saath models ki performance **zyada unreliable** hoti jaati hai, chahe task wahi ho. Model context ko uniformly use nahi karta; jitna zyada shor, utna zyada mauka ki sahi line miss ho ya galat line pakdi jaaye.

Isliye "1M token window" ka matlab "1M tokens bharo" nahi hai. Window ek **upper limit** hai, target nahi. Anthropic ki "attention budget" wali baat yahi hai: har extra token model ke dhyaan ka thoda hissa leta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md G5, G6): "Lost in the Middle" (Liu et al., arXiv 2307.03172, Jul 2023; TACL 2024): models long context ke start ya end ki jaankari best use karte hain, middle ki worst. Chroma, "Context Rot: How Increasing Input Tokens Impacts LLM Performance" (14 Jul 2025, 18 LLMs): "models do not use their context uniformly; instead, their performance grows increasingly unreliable as input length grows."
:::

### Placement: important cheezein edges pe

Agar kai documents daalne hi hain, toh unka **order** tumhare haath mein hai. Ek simple trick: rank 1 sabse pehle, rank 2 sabse aakhir, rank 3 doosre slot mein, rank 4 second-last, aur aise hi; sabse kamzor documents beech mein. Aur user ka sawaal documents ke **baad**, prompt ke end mein, taaki woh bhi edge pe ho.

```java run
import java.util.*;

public class Main {
    record Doc(int rank, String id) {}

    // Put the strongest documents at the two edges of the context and the weakest in the middle:
    // rank 1 first, rank 2 last, rank 3 second, rank 4 second-to-last, and so on.
    static List<Doc> edgesFirst(List<Doc> ranked) {
        Deque<Doc> front = new ArrayDeque<>(), back = new ArrayDeque<>();
        for (int i = 0; i < ranked.size(); i++) {
            if (i % 2 == 0) front.addLast(ranked.get(i));
            else back.addFirst(ranked.get(i));
        }
        List<Doc> out = new ArrayList<>(front);
        out.addAll(back);
        return out;
    }

    static void show(String title, List<Doc> order) {
        System.out.println(title);
        int n = order.size();
        List<Integer> middle = new ArrayList<>();
        for (int pos = 0; pos < n; pos++) {
            // "edge distance" = how far the slot is from the nearer end of the context
            int edge = Math.min(pos, n - 1 - pos);
            String zone = edge == 0 ? "edge" : edge >= n / 3 ? "middle" : "";
            if (zone.equals("middle")) middle.add(order.get(pos).rank());
            String line = String.format("  slot %d  rank %d  %-22s %s", pos + 1, order.get(pos).rank(), order.get(pos).id(), zone);
            System.out.println(line.stripTrailing());
        }
        System.out.println("  ranks in the middle zone: " + middle);
    }

    public static void main(String[] args) {
        List<Doc> ranked = List.of(
                new Doc(1, "refund-policy.md#3"), new Doc(2, "refund-policy.md#4"), new Doc(3, "cod-rules.md#2"),
                new Doc(4, "shipping-faq.md#1"), new Doc(5, "returns-faq.md#7"), new Doc(6, "gift-cards.md#1"),
                new Doc(7, "careers.md#2"));
        show("rank order: rank 3 lands in the middle, and the weakest (rank 7) gets the last slot", ranked);
        System.out.println();
        show("edges first: the two best at the two ends, the weakest in the middle", edgesFirst(ranked));
        System.out.println();
        System.out.println("the question goes after the documents, so it is also at an edge");
    }
}
```

```output
rank order: rank 3 lands in the middle, and the weakest (rank 7) gets the last slot
  slot 1  rank 1  refund-policy.md#3     edge
  slot 2  rank 2  refund-policy.md#4
  slot 3  rank 3  cod-rules.md#2         middle
  slot 4  rank 4  shipping-faq.md#1      middle
  slot 5  rank 5  returns-faq.md#7       middle
  slot 6  rank 6  gift-cards.md#1
  slot 7  rank 7  careers.md#2           edge
  ranks in the middle zone: [3, 4, 5]

edges first: the two best at the two ends, the weakest in the middle
  slot 1  rank 1  refund-policy.md#3     edge
  slot 2  rank 3  cod-rules.md#2
  slot 3  rank 5  returns-faq.md#7       middle
  slot 4  rank 7  careers.md#2           middle
  slot 5  rank 6  gift-cards.md#1        middle
  slot 6  rank 4  shipping-faq.md#1
  slot 7  rank 2  refund-policy.md#4     edge
  ranks in the middle zone: [5, 7, 6]

the question goes after the documents, so it is also at an edge
```

Output padho:

- Seedhe rank order mein rank 3, 4 aur 5 beech wale "middle" zone mein hain, aur sabse kamzor rank 7 ko aakhri (edge) slot mil gaya: sabse achhi jagah sabse bekaar document ko.
- "Edges first" mein rank 1 aur 2 dono ends pe, aur middle zone mein 5, 7, 6: woh documents jinke miss hone ka nuksaan sabse kam hai.
- Ye ek heuristic hai, guarantee nahi. Kya iska fayda tumhare model aur data pe hai, ye eval se naapo (neeche checklist). Aur sabse bada fayda placement se nahi, **kam aur behtar documents** se aata hai.

### Kam, par behtar documents

Retrieval ka goal "zyada se zyada related text" nahi, **"jawab ke liye zaroori text, aur kuch nahi"** hai. Top 20 mein se 14 irrelevant chunks model ko confuse karte hain (context rot), paisa lete hain aur sahi chunk ko beech mein dhakel dete hain. Practical rules:

- Reranker se top-k chhota rakho (jaise 20 retrieve, rerank, 5 rakho; [aie-10](#/topic/aie-10)).
- Duplicates aur near-duplicates hatao (same paragraph do versions mein).
- Har chunk ke saath source aur date (metadata) do, taaki model purana vs naya pehchaan sake aur cite kar sake.
- Ek threshold rakho: koi chunk relevance score se neeche hai toh mat daalo, chahe slot khaali ho. Khaali slot galat chunk se behtar hai.

::: interview
"Model ka context window 1M tokens ka hai. Toh RAG ki zaroorat hi kyun? Saare documents daal do." Strong jawab: "Teen wajah se nahi. Cost: har request pe poora corpus bhejna input tokens mein dozens guna mehenga hai, aur kuch providers lambe prompts pe higher rate lete hain. Latency: prefill input ke saath badhta hai, toh time to first token seconds mein chala jaata hai. Quality: research dikhati hai ki models lambe context ke beech ki jaankari kam use karte hain (lost in the middle) aur input badhne pe unreliable hote hain (context rot). Aur corpus window se bada ho sakta hai, permissions per user alag hote hain, aur data roz badalta hai. Toh main retrieve karke kam, relevant chunks deta hoon, important cheezein edges pe, aur static hissa caching ke liye prefix mein. Long context tab use karta hoon jab ek bada document poora padhna zaroori ho, jaise ek contract review."
:::

## Conversation history

Chat app mein har turn pe poori history dobara bhejte ho, toh lambi conversation mein history hi sabse bada hissa ban jaati hai. Strategies:

| Strategy | Kaise | Fayda | Nuksaan |
|---|---|---|---|
| Full history | Sab kuch har baar | Kuch nahi khota | Cost aur latency har turn badhti hai, window bhar jaata hai |
| Sliding window | Sirf last N turns (ya last N tokens) | Simple, bounded | Purani baatein (order ID, user ki shart) gayab |
| Summary + window | Purane turns ka summary + last N verbatim | Bounded, story bachi rehti hai | Summary details kho deta hai; summariser ka cost |
| Pinned facts | IDs, amounts, decisions, preferences alag structured list mein | Exact details bachte hain | Kya pin karna hai, ye decide karna padta hai |
| Retrieval over history | Purane turns ko index karke relevant turns wapas laana | Bahut lambi history ke liye | Zyada complex ([aie-14](#/topic/aie-14)) |

Neeche ek 12-turn support chat hai, aur 13th turn pe user poochta hai: "What was the refund amount and the order number again?" Summary ek **fake summariser** se aata hai (canned text, jaisa ek sasta model call deta), aur pinned facts regex se chat ke saath-saath nikalte hain, newest value jeetti hai.

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    record Turn(int n, String role, String text) {}

    static final List<Turn> CHAT = List.of(
            new Turn(1, "user", "Hi, order A-1042 arrived with a broken mixer jar."),
            new Turn(2, "assistant", "Sorry about that! Can you share a photo of the jar?"),
            new Turn(3, "user", "Sent the photo just now."),
            new Turn(4, "assistant", "Thanks. Would you like a replacement or a refund?"),
            new Turn(5, "user", "Refund please, to my UPI."),
            new Turn(6, "assistant", "Done: refund of Rs 2,499 approved, 5-7 working days."),
            new Turn(7, "user", "Can I return the lid separately?"),
            new Turn(8, "assistant", "The lid is part of the same item, so no separate return."),
            new Turn(9, "user", "OK. When is the pickup?"),
            new Turn(10, "assistant", "Pickup is booked for Friday 10am-1pm."),
            new Turn(11, "user", "Can you move it to Saturday?"),
            new Turn(12, "assistant", "Moved: pickup is now Saturday 10am-1pm."));

    // Fake summariser: returns a canned summary, the way a cheap model call would.
    // Like a real summary, it keeps the story and drops exact details.
    static String summarise(List<Turn> turns) {
        return "Summary of turns 1-" + turns.size() + ": broken mixer jar, photo sent; customer chose a UPI refund,"
                + " which was approved; the lid cannot be returned separately.";
    }

    static final String QUESTION = "What was the refund amount and the order number again?";
    static final int KEEP_LAST = 4;

    // chars/4 is only an illustrative estimate; real code counts with the provider's tokenizer
    static int tokens(String s) { return (s.length() + 3) / 4; }

    // Pinned facts: extracted as the chat goes, newest value wins.
    static final Map<String, Pattern> FACTS = new LinkedHashMap<>();
    static {
        FACTS.put("order_id", Pattern.compile("\\bA-\\d{4}\\b"));
        FACTS.put("refund_amount", Pattern.compile("Rs [\\d,]+"));
        FACTS.put("pickup_slot", Pattern.compile("(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \\d+am-\\d+pm"));
    }

    static Map<String, String> pin(List<Turn> turns) {
        Map<String, String> pinned = new LinkedHashMap<>();
        for (Turn t : turns) {
            for (var f : FACTS.entrySet()) {
                Matcher m = f.getValue().matcher(t.text());
                if (m.find()) pinned.put(f.getKey(), m.group());
            }
        }
        return pinned;
    }

    static void report(String name, List<String> context) {
        String all = String.join("\n", context);
        int tok = context.stream().mapToInt(Main::tokens).sum();
        System.out.println("== " + name + " (" + tok + " tokens) ==");
        context.forEach(line -> System.out.println("  " + line));
        System.out.println("  -> order id in context: " + all.contains("A-1042") + ", amount in context: " + all.contains("Rs 2,499"));
        System.out.println();
    }

    public static void main(String[] args) {
        List<Turn> old = CHAT.subList(0, CHAT.size() - KEEP_LAST);
        List<Turn> recent = CHAT.subList(CHAT.size() - KEEP_LAST, CHAT.size());
        List<String> recentLines = recent.stream().map(t -> t.role() + ": " + t.text()).toList();

        List<String> full = new ArrayList<>(CHAT.stream().map(t -> t.role() + ": " + t.text()).toList());
        full.add("user: " + QUESTION);
        report("full history", full);

        List<String> window = new ArrayList<>(recentLines);
        window.add("user: " + QUESTION);
        report("sliding window, last " + KEEP_LAST + " turns", window);

        String summary = summarise(old);
        List<String> summarised = new ArrayList<>(List.of(summary));
        summarised.addAll(window);
        report("summary + window", summarised);

        List<String> pinned = new ArrayList<>(List.of("Pinned facts: " + pin(CHAT)));
        pinned.addAll(summarised);
        report("pinned facts + summary + window", pinned);
    }
}
```

```output
== full history (161 tokens) ==
  user: Hi, order A-1042 arrived with a broken mixer jar.
  assistant: Sorry about that! Can you share a photo of the jar?
  user: Sent the photo just now.
  assistant: Thanks. Would you like a replacement or a refund?
  user: Refund please, to my UPI.
  assistant: Done: refund of Rs 2,499 approved, 5-7 working days.
  user: Can I return the lid separately?
  assistant: The lid is part of the same item, so no separate return.
  user: OK. When is the pickup?
  assistant: Pickup is booked for Friday 10am-1pm.
  user: Can you move it to Saturday?
  assistant: Moved: pickup is now Saturday 10am-1pm.
  user: What was the refund amount and the order number again?
  -> order id in context: true, amount in context: true

== sliding window, last 4 turns (57 tokens) ==
  user: OK. When is the pickup?
  assistant: Pickup is booked for Friday 10am-1pm.
  user: Can you move it to Saturday?
  assistant: Moved: pickup is now Saturday 10am-1pm.
  user: What was the refund amount and the order number again?
  -> order id in context: false, amount in context: false

== summary + window (92 tokens) ==
  Summary of turns 1-8: broken mixer jar, photo sent; customer chose a UPI refund, which was approved; the lid cannot be returned separately.
  user: OK. When is the pickup?
  assistant: Pickup is booked for Friday 10am-1pm.
  user: Can you move it to Saturday?
  assistant: Moved: pickup is now Saturday 10am-1pm.
  user: What was the refund amount and the order number again?
  -> order id in context: false, amount in context: false

== pinned facts + summary + window (114 tokens) ==
  Pinned facts: {order_id=A-1042, refund_amount=Rs 2,499, pickup_slot=Saturday 10am-1pm}
  Summary of turns 1-8: broken mixer jar, photo sent; customer chose a UPI refund, which was approved; the lid cannot be returned separately.
  user: OK. When is the pickup?
  assistant: Pickup is booked for Friday 10am-1pm.
  user: Can you move it to Saturday?
  assistant: Moved: pickup is now Saturday 10am-1pm.
  user: What was the refund amount and the order number again?
  -> order id in context: true, amount in context: true
```

Output padho:

- **Sliding window** (57 tokens): order ID aur amount turns 1 aur 6 mein the, dono window se bahar. Model ya toh "mujhe nahi pata" bolega ya, worse, ek ID gadh dega.
- **Summary + window** (92 tokens): summary ne kahani bacha li (broken jar, UPI refund approved) par **exact details** chhod diye: na `A-1042`, na `Rs 2,499`. Summaries aisi hi hoti hain: woh "gist" rakhti hain, numbers aur IDs aksar gira deti hain.
- **Pinned facts + summary + window** (114 tokens): dono jawab context mein. Aur `pickup_slot` Saturday hai, Friday nahi: fact badla toh pinned value update hui. Pinned facts ko "latest wins" ya explicit update ke saath rakhna zaroori hai, warna purana fact naye ko contradict karega.
- Full history 161 tokens ki thi. Is chhoti chat mein farak chhota hai, par 200-turn conversation mein full history hazaron tokens ki hogi aur pinned + summary + window lagbhag fixed size pe rahega.

Summaries ke saath practical baatein:

- Summary **kab** banao: har N turns pe, ya jab history ek token threshold cross kare. Har turn pe summarise karna paisa barbaad karta hai.
- Summariser ko batao kya **zaroor** rakhna hai: "Keep every order ID, amount, date, and every promise the agent made." Ya behtar, structured summary maango (decisions, open questions, facts) aur pinned facts alag rakho.
- Summary ko bhi version aur eval karo: summary ki galti aage har turn mein jaati hai.
- **Full history app ke database mein** rehni chahiye (source of truth), chahe model ko sirf summary jaaye. Audit, disputes aur debugging ke liye original chahiye.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F13): Anthropic ka "message threads" beta (header `message-threads-2026-08-12`) server pe thread kuch der (plan for 5 minutes after the last response, at most 1 hour) best-effort rakhta hai, taaki later turns sirf naye messages bhejein. Thread na mile toh 404 `thread_not_found` aata hai aur tumhe poori conversation replay karni padti hai. Pricing aur rate limits same. Isliye ye latency optimisation hai, memory nahi: **application hi history ka source of truth rehti hai**.
:::

## Prompt caching

### Kaise kaam karta hai

Har request pe model ko poora input prefill karna padta hai ([aie-01](#/topic/aie-01): har token ke key/value vectors, yaani KV cache). Agar do requests ka **shuruati hissa (prefix) bilkul same** hai, toh provider pichli baar ka computed KV cache reuse kar sakta hai. Isse do fayde: cached tokens **sasti rate** pe bill hote hain, aur prefill chhota hone se **TTFT kam** hota hai.

Key word hai **prefix**. Cache tabhi hit hota hai jab request shuru se lekar ek point tak **byte-for-byte same** ho. Beech mein ek character badla, toh us point ke baad sab kuch miss. Isliye layout ka rule:

```text
[ tool definitions ]       stable for days      <- cached
[ system prompt     ]      stable for days      <- cached
[ big documents     ]      stable per session   <- cached
[ conversation so far ]    grows, never edited  <- cached up to the last turn
[ new user message  ]      changes every turn   <- not cached yet
```

**Stable cheezein pehle, badalne wali aakhir mein.** Aur history ko sirf **append** karo, purane turns edit mat karo.

### Pricing: read sasta, write mehenga

Cache mein pehli baar likhne (write) ka thoda **extra** paisa lagta hai, aur baad mein padhne (read) ka base input price ka chhota hissa. Toh caching tab fayda deta hai jab prefix **baar-baar** reuse ho. Neeche ek 20-turn chat: stable prefix 6,000 tokens (system + tools), har turn mein user 200 tokens aur reply 300 tokens. Teen cases: no caching, sahi caching (har request pichli request ka poora prefix padhti hai), aur "broken" caching jahan system prompt ke top pe timestamp hai, toh har baar sab kuch naye sire se write hota hai. Multipliers illustrative hain: write 1.25x, read 0.10x.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative price, see the note box for current ones
    static final BigDecimal INPUT_PER_MTOK = new BigDecimal("3.00");
    // illustrative price, see the note box for current ones
    static final BigDecimal OUTPUT_PER_MTOK = new BigDecimal("15.00");
    // illustrative multipliers on the input price, see the note box for current ones
    static final BigDecimal WRITE_MULT = new BigDecimal("1.25");
    static final BigDecimal READ_MULT = new BigDecimal("0.10");
    static final BigDecimal MILLION = new BigDecimal("1000000");

    static final int PREFIX = 6_000;      // system prompt + tool definitions, identical every turn
    static final int USER_TURN = 200;     // tokens per user message
    static final int REPLY = 300;         // tokens per assistant reply (billed as output)
    static final int TURNS = 20;

    static BigDecimal usd(long tokens, BigDecimal perMtok, BigDecimal mult) {
        return perMtok.multiply(mult).multiply(BigDecimal.valueOf(tokens)).divide(MILLION);
    }

    static String fmt(BigDecimal d) { return "$" + d.setScale(4, RoundingMode.HALF_UP); }

    public static void main(String[] args) {
        BigDecimal none = BigDecimal.ZERO, cached = BigDecimal.ZERO, broken = BigDecimal.ZERO;
        long prevInput = 0, totalInput = 0, totalRead = 0, totalWrite = 0;
        Set<Integer> show = Set.of(1, 2, 3, 10, 20);
        System.out.println("turn   input   cache read  cache write   no cache    cached   broken");
        for (int n = 1; n <= TURNS; n++) {
            long input = PREFIX + (long) (n - 1) * (USER_TURN + REPLY) + USER_TURN;   // whole history is resent
            long read = prevInput;                 // everything sent last time is a cached prefix now
            long write = input - read;             // the new tail gets written to the cache
            BigDecimal out = usd(REPLY, OUTPUT_PER_MTOK, BigDecimal.ONE);

            BigDecimal cNone = usd(input, INPUT_PER_MTOK, BigDecimal.ONE).add(out);
            BigDecimal cCached = usd(read, INPUT_PER_MTOK, READ_MULT).add(usd(write, INPUT_PER_MTOK, WRITE_MULT)).add(out);
            // a timestamp at the top of the system prompt changes every turn: nothing ever matches
            BigDecimal cBroken = usd(input, INPUT_PER_MTOK, WRITE_MULT).add(out);

            none = none.add(cNone); cached = cached.add(cCached); broken = broken.add(cBroken);
            totalInput += input; totalRead += read; totalWrite += write;
            if (show.contains(n)) {
                System.out.printf("%4d %7d %12d %12d %10s %9s %8s%n", n, input, read, write, fmt(cNone), fmt(cCached), fmt(cBroken));
            }
            prevInput = input;
        }
        System.out.println();
        System.out.println("20 turns: input " + totalInput + " tokens = " + totalRead + " read + " + totalWrite + " written");
        System.out.println("  no cache      " + fmt(none));
        System.out.println("  cached        " + fmt(cached) + "  (" + cached.multiply(new BigDecimal("100")).divide(none, 1, RoundingMode.HALF_UP) + "% of no cache)");
        System.out.println("  broken cache  " + fmt(broken) + "  (" + broken.multiply(new BigDecimal("100")).divide(none, 1, RoundingMode.HALF_UP) + "% of no cache: you pay the write premium for nothing)");
    }
}
```

```output
turn   input   cache read  cache write   no cache    cached   broken
   1    6200            0         6200    $0.0231   $0.0278  $0.0278
   2    6700         6200          500    $0.0246   $0.0082  $0.0296
   3    7200         6700          500    $0.0261   $0.0084  $0.0315
  10   10700        10200          500    $0.0366   $0.0094  $0.0446
  20   15700        15200          500    $0.0516   $0.0109  $0.0634

20 turns: input 219000 tokens = 203300 read + 15700 written
  no cache      $0.7470
  cached        $0.2099  (28.1% of no cache)
  broken cache  $0.9113  (122.0% of no cache: you pay the write premium for nothing)
```

Output padho:

- **Turn 1** pe cached version mehenga hai ($0.0278 vs $0.0231): poora prefix write hua, 1.25x pe. Caching ka fayda doosre turn se shuru hota hai.
- **Turn 2** se har request ka 6,200+ tokens ka hissa 0.10x pe padha gaya aur sirf naye 500 tokens (pichla reply + naya user message) write hue. Turn 20 pe $0.0516 vs $0.0109.
- 20 turns mein 219,000 input tokens bheje, jinmein se 203,300 cache se padhe gaye. Total **28.1%** cost. Ab output ($0.09 total) bill ka bada hissa hai.
- **Broken cache** sabse bura: **122%** of no-cache. Har turn write premium diya aur ek bhi read nahi mila. Matlab caching on karke prefix stable na rakha toh paisa bachne ke bajaye badhta hai. Isliye `usage` ke cache fields monitor karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md G1, G2, G3, G4, F5, F7):
- **Anthropic**: `cache_control: {type: "ephemeral"}` with `ttl` `"5m"` (default) ya `"1h"`, ya ek top-level `cache_control` se automatic caching; max 4 breakpoints, 20-block lookback. Writes 1.25x base input (5m) ya 2x (1h); reads 0.1x by default (Opus 5.5 / Sonnet 5.5 pe 0.05x, Fable 5.1/5.2 pe 0.025x). Minimum cacheable length model pe depend karti hai (512 se 4,096 tokens); chhota prompt **chupchaap** cache nahi hota (dono cache fields 0). `usage` mein `cache_creation_input_tokens` aur `cache_read_input_tokens`; total input = cache read + cache creation + `input_tokens`. ITPM rate limit sirf uncached input ginta hai, toh caching rate-limit headroom bhi deti hai.
- **OpenAI** (GPT-5.6 aur baad): minimum 1,024 tokens; lifetime `"30m"` (default) ya `"12h"`; writes 1.25x (30m) ya 2.5x (12h). Purane models pe automatic caching bina write charge ke thi. `usage` mein `cached_tokens` aur `cache_write_tokens`.
- **Gemini 4**: sirf implicit caching, 4,096-token minimum, 95% discount (0.05x); 12 Jan 2027 se cache writes 1.25x.
- Teeno bade vendors pe ab **writes ka extra paisa** hai: "caching free hai" wali purani soch outdated hai.
:::

### Cache kya todta hai

Neeche ek toy prefix cache: request blocks ki list hai (is toy mein order tools → system → messages), har block boundary tak ka hash cache ki key hai, aur lookup sabse lamba matching prefix dhoondhta hai. Simplification: asli APIs sirf breakpoints pe (aur ek lookback window ke andar) cache karti hain; yahan har boundary cache hoti hai. Minimum cacheable length 1,024 (illustrative). Apne provider ke docs mein dekho ki prefix kis order mein banta hai.

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    record Block(String text, int tokens) {}

    // Toy prefix cache. Simplification: every block boundary of a request is cached,
    // keyed by a hash of everything up to it. Real APIs cache at breakpoints with a lookback.
    static class PrefixCache {
        static final int MIN_CACHEABLE = 1_024;     // illustrative minimum, see the note box
        private final Map<String, Integer> entries = new TreeMap<>();   // prefix hash -> prefix tokens

        static String hash(String prev, Block b) {
            try {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                md.update(prev.getBytes(StandardCharsets.UTF_8));
                md.update(b.text().getBytes(StandardCharsets.UTF_8));
                return HexFormat.of().formatHex(md.digest());
            } catch (Exception e) { throw new IllegalStateException(e); }
        }

        // Returns {cached tokens read, tokens written}.
        int[] send(List<Block> request) {
            String h = "";
            int prefixTokens = 0, hit = 0;
            List<String> hashes = new ArrayList<>();
            List<Integer> sizes = new ArrayList<>();
            boolean matching = true;
            for (Block b : request) {
                h = hash(h, b);
                prefixTokens += b.tokens();
                hashes.add(h);
                sizes.add(prefixTokens);
                if (matching && entries.containsKey(h)) hit = prefixTokens; else matching = false;
            }
            int total = prefixTokens, written = 0;
            if (total >= MIN_CACHEABLE) {
                for (int i = 0; i < hashes.size(); i++) entries.put(hashes.get(i), sizes.get(i));
                written = total - hit;
            }
            return new int[] {hit, written};
        }
    }

    static final Block TOOLS = new Block("tools: search_orders, issue_refund, track_parcel", 2_400);
    static final Block TOOLS_REORDERED = new Block("tools: issue_refund, search_orders, track_parcel", 2_400);
    static final Block SYSTEM = new Block("system: You are ExampleShop's support assistant...", 1_800);
    static final Block U1 = new Block("user: Where is my parcel?", 120);
    static final Block A1 = new Block("assistant: It is at the Pune hub.", 260);
    static final Block U2 = new Block("user: Can it come on Saturday?", 90);

    static void run(PrefixCache cache, String name, List<Block> req) {
        int total = req.stream().mapToInt(Block::tokens).sum();
        int[] r = cache.send(req);
        System.out.printf("%-48s input %5d  read %5d  written %5d%n", name, total, r[0], r[1]);
    }

    static List<Block> list(Block... b) { return List.of(b); }

    public static void main(String[] args) {
        PrefixCache cache = new PrefixCache();
        run(cache, "tiny prompt (under the minimum)", list(new Block("system: Say hi.", 40), U1));
        run(cache, "turn 1: tools + system + user", list(TOOLS, SYSTEM, U1));
        run(cache, "turn 2: same prefix + reply + new user msg", list(TOOLS, SYSTEM, U1, A1, U2));
        run(cache, "timestamp added to the system prompt", list(TOOLS,
                new Block("system: Now 2026-12-16T10:41:07Z. You are ExampleShop's...", 1_810), U1, A1, U2));
        run(cache, "tools listed in a different order", list(TOOLS_REORDERED, SYSTEM, U1, A1, U2));
        run(cache, "new rule edited into the system prompt", list(TOOLS,
                new Block("system: You are ExampleShop's support assistant... Offer COD.", 1_830), U1, A1, U2));
        run(cache, "new rule appended as a system message at the end", list(TOOLS, SYSTEM, U1, A1, U2,
                new Block("system: From now on, also offer COD.", 30)));
    }
}
```

```output
tiny prompt (under the minimum)                  input   160  read     0  written     0
turn 1: tools + system + user                    input  4320  read     0  written  4320
turn 2: same prefix + reply + new user msg       input  4670  read  4320  written   350
timestamp added to the system prompt             input  4680  read  2400  written  2280
tools listed in a different order                input  4670  read     0  written  4670
new rule edited into the system prompt           input  4700  read  2400  written  2300
new rule appended as a system message at the end input  4700  read  4670  written    30
```

Output padho:

- **Tiny prompt** (160 tokens) minimum se chhota: kuch write nahi hua, koi error bhi nahi. Ye "caching on kiya par fayda nahi" ka sabse chupa hua kaaran hai.
- **Turn 2**: pichla poora prefix (4,320) read, sirf naya tail (350) write. Yahi healthy pattern hai.
- **Timestamp** system prompt mein: tools (2,400) tak match, system block badla toh aage sab miss. "Current time: ..." har request pe badalta hai. Agar time chahiye hi, toh use prompt ke **end** mein (naye user message ke saath) daalo, ya minute/day tak round karo.
- **Tools ka order** badla: 0 read. Ye tab hota hai jab tool list `HashMap`/`HashSet` se banti hai, ya har request pe tools filter/shuffle hote hain. Tools ko ek **fixed, sorted order** mein bhejo.
- **System prompt edit** karke naya rule joda: sirf tools cached. Wahi rule **end mein system message** ki tarah append kiya: 4,670 read, sirf 30 write. Conversation ke beech naya instruction dena ho toh edit nahi, append.

Cache todne wali aur cheezein:

- System prompt mein user ka naam, request ID, random example order, ya A/B variant jo har request badle.
- Tool definitions mein dynamic text (jaise "today's date" description mein).
- Purani history edit karna (jaise purane tool results ko baad mein trim karna): trim karna hai toh ek baar karo aur phir usi trimmed version pe tike raho.
- JSON serialization ka order unstable hona (map keys ka order). Same object, alag bytes = miss.
- Model badalna: cache per model hota hai.
- TTL khatam hona: user 10 minute ruk ke wapas aaya toh 5-minute cache gaya.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F12): recent Claude models (Opus 4.8 aur baad, 5.x family) `messages` mein `role: "system"` wala message accept karte hain, us point pe jahan se naya instruction lagu hona hai. Top-level `system` field edit karne ki zaroorat nahi, aur pehle ka cached prefix valid rehta hai. Upar toy ka aakhri case yahi hai.
:::

::: interview
"Hamara chat feature mehenga hai. Prompt caching se cost kaise kam karoge?" Strong jawab: "Pehle prompt ka layout dekhunga: tools aur system prompt sabse pehle, fixed order mein, bina timestamps ya per-user values ke; phir stable documents; phir append-only history; naya message aakhir mein. Breakpoints stable hisson ke end pe. Phir `usage` ke cache read aur cache write fields se hit rate monitor karunga, kyunki prefix mein ek badalta byte poora cache tod deta hai, aur broken caching no-caching se bhi mehengi hai, kyunki writes ka extra paisa lagta hai. Minimum cacheable length aur TTL check karunga: chhote prompts cache hi nahi hote, aur 5-minute TTL wale cache ke liye users ka gap dekhna padta hai. Iske saath history ko summary aur pinned facts se bounded rakhunga, aur output length bhi kam karunga, kyunki caching ke baad output hi bill ka bada hissa hota hai."
:::

## Agents ke liye context

Agent ek loop hai: model tool call karta hai, tool result context mein jaata hai, model phir sochta hai, phir agla call ([aie-12](#/topic/aie-12)). Har step pe context **badhta** hai, aur har step pe **poora context dobara bill** hota hai. 30 steps ka agent jo har step 5k tokens jodta hai, aakhri steps pe 150k tokens bhej raha hota hai, aur kul input tokens steps ke **square** ke hisaab se badhte hain.

Neeche ek 12-step agent jiske tool results 1,200 se 9,000 tokens ke hain (canned). Teen strategies: sab kuch rakho; har result ko 800 tokens pe trim karo (summary line + pehli rows + file reference); aur trim ke saath **compaction**: jab context window ke 70% se upar jaaye, toh last 2 steps chhod ke baaki sab ek 600-token summary mein badal do. Window illustrative 16,000.

```java run
import java.util.*;

public class Main {
    static final int WINDOW = 16_000;          // illustrative context window
    static final int BASE = 3_000;             // system prompt + tool definitions + task
    static final int CALL = 80;                // tokens for each tool call the model writes
    static final int TRIM_CAP = 800;           // trimmed tool result: summary line + first rows + a file reference
    static final int COMPACT_AT = WINDOW * 70 / 100;
    static final int SUMMARY = 600;            // a compaction summary of the older steps
    static final int KEEP_RECENT = 2;          // steps kept verbatim after compaction

    // Raw tool-result sizes for 12 agent steps (canned): searches, file reads, a log dump.
    static final int[] RESULTS = {2_000, 4_500, 1_200, 9_000, 3_000, 6_500, 2_500, 8_000, 1_500, 5_000, 2_200, 7_000};

    interface Strategy {
        String name();
        int contextAt(int step);   // tokens in the context the model sees at this step (before the call)
    }

    // Keep every call and every full result.
    static class KeepAll implements Strategy {
        public String name() { return "keep everything"; }
        public int contextAt(int step) {
            int t = BASE;
            for (int i = 0; i < step; i++) t += CALL + RESULTS[i];
            return t;
        }
    }

    // Each result is cut to TRIM_CAP; the full result is saved to a file the agent can re-read.
    static class Trim implements Strategy {
        public String name() { return "trim tool results"; }
        public int contextAt(int step) {
            int t = BASE;
            for (int i = 0; i < step; i++) t += CALL + Math.min(RESULTS[i], TRIM_CAP);
            return t;
        }
    }

    // Trim, and when the context crosses COMPACT_AT, replace all but the last steps with a summary.
    static class TrimAndCompact implements Strategy {
        final List<Integer> compactions = new ArrayList<>();
        int summarisedUpTo = 0;    // steps [0, summarisedUpTo) live only inside the summary
        public String name() { return "trim + compact"; }
        int size(int step) {
            int t = BASE + (summarisedUpTo > 0 ? SUMMARY : 0);
            for (int i = summarisedUpTo; i < step; i++) t += CALL + Math.min(RESULTS[i], TRIM_CAP);
            return t;
        }
        public int contextAt(int step) {
            int t = size(step);
            if (t > COMPACT_AT && step - KEEP_RECENT > summarisedUpTo) {
                summarisedUpTo = step - KEEP_RECENT;
                compactions.add(step + 1);
                t = size(step);
            }
            return t;
        }
    }

    public static void main(String[] args) {
        List<Strategy> strategies = List.of(new KeepAll(), new Trim(), new TrimAndCompact());
        int[] billed = new int[strategies.size()];
        int[] firstOver = new int[strategies.size()];
        System.out.printf("step  new result  %16s  %17s  %14s%n", "keep everything", "trim tool results", "trim + compact");
        for (int step = 0; step < RESULTS.length; step++) {
            StringBuilder row = new StringBuilder(String.format("%4d  %10d", step + 1, RESULTS[step]));
            for (int s = 0; s < strategies.size(); s++) {
                int ctx = strategies.get(s).contextAt(step);
                billed[s] += ctx;
                if (ctx > WINDOW && firstOver[s] == 0) firstOver[s] = step + 1;
                String cell = ctx > WINDOW ? ctx + " OVER" : String.valueOf(ctx);
                row.append(String.format("  %" + (s == 0 ? 16 : s == 1 ? 17 : 14) + "s", cell));
            }
            System.out.println(row);
        }
        System.out.println();
        for (int s = 0; s < strategies.size(); s++) {
            String name = strategies.get(s).name();
            if (firstOver[s] > 0) System.out.printf("%-18s does not fit the window from step %d on%n", name, firstOver[s]);
            else System.out.printf("%-18s fits; input tokens billed over 12 steps: %,d%n", name, billed[s]);
        }
        System.out.println("compaction ran before step(s) " + ((TrimAndCompact) strategies.get(2)).compactions);
    }
}
```

```output
step  new result   keep everything  trim tool results  trim + compact
   1        2000              3000               3000            3000
   2        4500              5080               3880            3880
   3        1200              9660               4760            4760
   4        9000             10940               5640            5640
   5        3000        20020 OVER               6520            6520
   6        6500        23100 OVER               7400            7400
   7        2500        29680 OVER               8280            8280
   8        8000        32260 OVER               9160            9160
   9        1500        40340 OVER              10040           10040
  10        5000        41920 OVER              10920           10920
  11        2200        47000 OVER              11800            5360
  12        7000        49280 OVER              12680            6240

keep everything    does not fit the window from step 5 on
trim tool results  fits; input tokens billed over 12 steps: 94,080
trim + compact     fits; input tokens billed over 12 steps: 81,200
compaction ran before step(s) [11]
```

Output padho:

- **Keep everything** step 5 pe hi window se bahar (20,020 > 16,000): ek 9,000-token result ne kaam khatam kar diya. Agar window bada hota toh bhi har step pe hazaron tokens ka bill aur context rot.
- **Trim** har step sirf 880 tokens jodta hai (80 call + 800 result): 12 steps mein 12,680 pe pahuncha. Fit hai, par line seedhi upar ja rahi hai: kuch aur steps mein ye bhi window paar karega (lagbhag step 16 pe).
- **Trim + compact**: step 11 se pehle context 11,800 tha (70% = 11,200 se upar), toh steps 1–8 ek summary mein gaye aur context 5,360 pe aa gaya. Kul billed input 94,080 se 81,200, aur ab agent bina limit ke chal sakta hai.
- Compaction ka nuksaan: summary mein details kho sakti hain (conversation history jaisa hi). Isliye compaction se pehle important cheezein **notes file** mein likhwa lo (neeche).

### Tool results trim karo, reference ke saath

Tool ka poora output context mein daalne ke bajaye ek **chhota, kaam ka view** do, aur poora result kahin save karke uska reference do, taaki agent zaroorat pe dobara padh sake:

```text
<tool_result name="search_orders" id="r7">
1,240 orders matched status=DELAYED (showing 5, newest first).
A-2091 | 2026-12-14 | Pune hub     | delayed 3 days
A-2088 | 2026-12-14 | Pune hub     | delayed 2 days
A-2077 | 2026-12-13 | Nagpur hub   | delayed 4 days
A-2070 | 2026-12-13 | Pune hub     | delayed 1 day
A-2069 | 2026-12-12 | Indore hub   | delayed 5 days
Full result saved as results/r7.json. Use read_result(id, offset, limit) to page through it.
By hub: Pune 812, Nagpur 301, Indore 127.
</tool_result>
```

Rules: tool khud ek summary line aur counts de; sirf zaroori fields (har order ke 30 fields mein se 4); pagination ka tareeka; aur errors chhote aur actionable ("`status` must be one of DELAYED, SHIPPED"), poora stack trace nahi. Tool design pe aur [aie-11](#/topic/aie-11) mein.

### Compaction

Jab context ek threshold (jaise window ka 70–80%) cross kare, toh purane steps ko ek summary mein badlo: kya task tha, kya ho chuka, kya pata chala, kya baaki hai, kaunsi files/IDs important hain. Last kuch steps verbatim rakho, kyunki model abhi unhi pe kaam kar raha hai. Compaction ka summary bhi ek LLM call hai, toh uska prompt bhi tune aur eval karo.

### Sub-agents: saaf context mein kaam

Ek bada task (jaise "is repo mein saare places dhoondho jahan payment retry hota hai") main agent ke context ko hazaron lines se bhar dega. Iske bajaye main agent ek **sub-agent** ko ye kaam deta hai; sub-agent apne **khud ke, saaf context** mein search karta hai, 40 files padhta hai, aur main agent ko sirf ek chhota result lautata hai ("6 places, list with file:line and one-line reason"). Main agent ka context saaf rehta hai. Kharcha: sub-agent ke tokens bhi bill hote hain, aur sub-agent ko task saaf samjhana padta hai (woh main agent ki history nahi dekhta).

### Just-in-time retrieval

Agent ko shuru mein sab kuch dene ke bajaye **halke references** do: file paths, document IDs, table names, URLs. Agent jab zaroorat ho tab tool se use load kare ("read_file src/payment/Retry.java"). Isse context mein sirf wahi aata hai jo is task ke liye chahiye. Coding agents aise hi kaam karte hain: poora repo prompt mein nahi, sirf directory listing aur search tools. Trade-off: zyada tool calls (latency), aur agent ko pata hona chahiye ki kya dhoondhna hai.

### Notes files: context ke bahar memory

Lambe tasks mein agent ko ek **notes file** (jaise `NOTES.md` ya ek scratchpad tool) do jismein woh progress, decisions, open questions aur important IDs likhe. Compaction ya naye session ke baad agent notes padh ke wahin se shuru kar sakta hai. Ye context window ke bahar ki memory hai, aur structured hai, toh summary jaisa "gist" problem kam. Durable state aur crash ke baad resume [aie-14](#/topic/aie-14) mein.

::: interview
"Hamara agent 40–50 steps ke baad bhatakne lagta hai, purani instructions bhool jaata hai, aur mehenga bhi hai. Kya karoge?" Strong jawab: "Ye context problem hai. Pehle per-step context size aur kya bhar raha hai, ye naapunga: aam taur pe tool results. Har tool result ko cap karunga, ek summary + kaam ke fields + file reference ke saath, taaki agent zaroorat pe page kar sake. Context ek threshold cross kare toh compaction: purane steps ka structured summary, last kuch steps verbatim. Important decisions aur IDs notes file mein, jo compaction ke baad bhi bachti hai. Bade search jaise kaam sub-agents ko, jo apne saaf context mein kaam karke chhota result lautate hain. Shuru mein sab kuch dene ke bajaye just-in-time retrieval. Stable prefix (tools, system) cache ke liye. Aur har change ko ek fixed task set pe naapunga: success rate, steps, tokens aur cost."
:::

## Context strategy ko naapo: checklist

Context engineering ke faisle (kitne documents, kaunsa order, kab summarise, kitna trim) **gut feeling** se nahi, ek fixed eval set pe lo. Ek strategy badlo, baaki sab (prompt, model, set) same rakho, aur naapo: answer accuracy, faithfulness (jawab context se aaya ya gadha), tokens per request, cost, TTFT, aur cache hit rate. Evals ka tareeka [aie-15](#/topic/aie-15) mein.

**Kya daalna hai:**

- Task ke liye zaroori instructions aur tools: sirf woh tools jo is task mein kaam aa sakte hain.
- Sabse relevant, deduplicated documents, source aur date ke saath.
- History: last kuch turns verbatim + summary + pinned facts (IDs, amounts, decisions, user ki preferences).
- Latest tool result, trimmed, reference ke saath.
- Output ke liye kaafi room (`max_tokens`, thinking ke saath).

**Kya chhodna hai:**

- Irrelevant ya low-score chunks, chahe slot khaali ho.
- Purane, poore tool results jo kaam ho chuke.
- Duplicate content (same document do baar, history mein bhi aur retrieved bhi).
- Prefix mein badalne wali cheezein (timestamps, request IDs).
- Secrets aur doosre users ka data ([aie-06](#/topic/aie-06), [aie-17](#/topic/aie-17)).

**Kaise arrange karna hai:**

- Stable prefix pehle (tools, system, static documents), badalne wala tail aakhir mein.
- Lambe documents upar, sawaal neeche.
- Sabse important cheezein edges pe, kamzor beech mein.
- History sirf append.

**Kya monitor karna hai:**

- Per-request token breakdown (system / tools / docs / history / tool results).
- Drops ka log (kya kata aur kyun).
- Cache read/write tokens aur hit rate.
- Context size ka p50/p95, aur window-exceeded errors.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "window 1M hai, sab daal do"

Model ka window 1M tokens ka hai aur knowledge base 400k ka. Har request mein poora daal do, RAG hatao. Sahi?

**Answer**: Nahi. Har request ka input cost dozens guna (aur kuch providers lambe prompts pe higher rate), TTFT seconds mein, aur quality lambe context mein girti hai (lost in the middle, context rot). Kam, relevant chunks behtar hain; static corpus ko caching se sasta kar sakte ho, par quality problem rehta hai.

### Trap 2: caching on kiya, bill badh gaya

Prompt caching enable ki, par bill pehle se zyada aaya. Kya hua?

**Answer**: Prefix stable nahi hai: system prompt mein timestamp, tools ka badalta order, ya history edit. Har request write premium deti hai aur read kabhi nahi milta; demo mein ye 122% of no-cache tha. `usage` ke cache read/write fields dekho. Ya prompt minimum cacheable length se chhota hai (tab write bhi nahi hota, bas fayda zero).

### Trap 3: summary ne order ID kha liya

Lambi chat ko summarise karke bhejte ho. User poochta hai "mera order number kya tha?" aur model galat number bata deta hai. Kyun?

**Answer**: Summaries gist rakhti hain, exact IDs aur amounts aksar gira deti hain, aur model gap ko plausible guess se bhar deta hai. Fix: pinned facts (IDs, amounts, decisions) alag structured list mein, summariser ko batao kya zaroor rakhna hai, aur full history database mein source of truth.

### Trap 4: input aur output ka window

Window 200k, input 199k, `max_tokens` 8k. Kya hoga?

**Answer**: Input aur output ek hi window share karte hain, toh jawab ke liye jagah nahi bachi: request reject hogi ya jawab jaldi kat jaayega (stop reason dekho, [aie-02](#/topic/aie-02)). Reasoning model pe thinking bhi output budget leti hai. Budget = window − output reserve, aur allocator input ko usi mein fit kare.

### Trap 5: ek tool result ne agent maar diya

Agent ka `search_logs` tool ek baar 60k tokens lautata hai aur uske baad har request fail hoti hai. Fix?

**Answer**: Har tool result pe cap: summary line, counts, kuch rows, aur poore result ka reference + pagination tool. Errors chhote. Aur allocator mein "must-haves alone exceed budget" ka explicit handling, blind truncation nahi.

### Trap 6: naya rule ke liye system prompt edit

Conversation ke beech ek naya instruction lagu karna hai. System prompt edit kar do?

**Answer**: Kaam karega, par system prompt ke baad ka saara cache tootega (demo: 4,670 ki jagah sirf 2,400 read). Jahan supported ho, naya instruction conversation ke end mein system message ki tarah append karo; prefix valid rehta hai.

### Trap 7: zyada documents = zyada accuracy?

Top 5 se top 30 chunks kiye taaki "kuch miss na ho". Accuracy giri. Kyun?

**Answer**: Irrelevant chunks shor hain: sahi chunk beech mein dab jaata hai, model galat chunk pakad sakta hai, aur context rot. Retrieval recall aur context mein jaane wale chunks alag baatein hain: zyada retrieve karo, rerank karo, kam rakho, aur edges pe placement.

### Trap 8: sub-agent ko sab pata hai?

Main agent ne sub-agent ko bola "ab woh payment wala issue fix karo". Sub-agent galat jagah kaam karne laga. Kyun?

**Answer**: Sub-agent ka apna saaf context hai: main agent ki history usne dekhi hi nahi. Use self-contained brief do: goal, kya pata hai, kaunsi files, kya nahi karna, aur kis format mein result lautana hai. Saaf context sub-agent ki taakat hai, par isi wajah se brief poora hona chahiye.

## Quick recap

- Model sirf wahi jaanta hai jo request ke context mein hai. Context engineering = kya daalna, kis order mein, kya kaatna; context assembler tumhara code hai.
- Window ke liye ladte hain: system prompt, tool definitions, documents, history, memory, tool results, sawaal, aur **output room** (thinking bhi).
- Explicit allocator: budget = window − output reserve; must-haves pehle, phir ranked docs (poora drop), phir history newest first bina gap; har tool result pe cap; drops log karo.
- Long context mehenga (input cost, prefill latency) aur kam reliable (lost in the middle, context rot). Window upper limit hai, target nahi.
- Placement: sawaal end mein, best documents edges pe, kamzor beech mein. Sabse bada fayda kam aur behtar documents se.
- History: sliding window details khota hai, summary gist rakhti hai par IDs/amounts girati hai; pinned facts exact details bachate hain; full history DB mein source of truth.
- Prompt caching: prefix match, stable pehle aur badalne wala aakhir mein, history append-only. Read sasta, write ka extra paisa; broken cache no-cache se mehenga.
- Cache todne wale: timestamps/IDs prefix mein, tools ka order, history edit, unstable JSON, model change, TTL, minimum length se chhota prompt.
- Agents: tool results trim + reference, threshold pe compaction, sub-agents saaf context ke saath, just-in-time retrieval, notes files.
- Har context strategy fixed eval set pe naapo: accuracy, faithfulness, tokens, cost, TTFT, cache hit rate.

::: card
@q Context engineering kya hai aur prompt engineering se kaise alag hai?
@a Prompt engineering ye hai ki instructions kaise likhein. Context engineering ye hai ki har request pe window mein kya jaaye, kis order mein, aur kya kaata jaaye: retrieved documents, history, memory, tool results, caching layout, budgets. Model sirf wahi jaanta hai jo context mein hai, toh prompt theek hone ke baad yahi quality ka sabse bada lever hai, khaas kar RAG aur agents mein.
:::

::: card
@q Context window ke liye kaun-kaun ladta hai?
@a System prompt, tool definitions, retrieved documents, conversation history, memory ya pinned facts, tool results, user ka sawaal, aur output ke liye room. Input aur output ek hi window share karte hain, aur reasoning models pe thinking tokens bhi output budget mein aate hain. Sabse khatarnak aksar tool results hote hain, kyunki ek result hi poora window kha sakta hai.
:::

::: card
@q Ek token budget allocator kaise design karoge?
@a Budget = window − output reserve. Pehle must-haves (system, tools, sawaal, latest tool result), phir retrieved documents rank order mein (jo fit na ho woh poora drop), phir history newest first aur pehle na fit hone wale turn pe ruk jao taaki gap na ho. Har tool result pe pehle se cap. Tokens provider ke counter se, thoda margin, aur har drop ka log. Priority order product ke hisaab se config.
:::

::: card
@q "1M token window hai, toh sab kuch daal do" kyun galat hai?
@a Cost: input tokens ka paisa, aur kuch providers lambe prompts pe higher rate lete hain. Latency: prefill input ke saath badhta hai, toh TTFT seconds mein. Quality: models lambe context ke beech ki jaankari kam use karte hain (lost in the middle) aur input badhne pe unreliable hote hain (context rot). Window upper limit hai, target nahi.
:::

::: card
@q "Lost in the middle" kya hai aur iske hisaab se context kaise arrange karoge?
@a Research (Liu et al., 2023) ne dikhaya ki models lambe context ke shuru ya end ki jaankari best use karte hain aur beech ki worst. Isliye sawaal end mein, sabse relevant documents edges pe (rank 1 pehle, rank 2 aakhir), kamzor beech mein. Par sabse bada fayda kam aur behtar documents se aata hai, placement ek heuristic hai jise eval se check karo.
:::

::: card
@q Context rot kya hai?
@a Chroma ki 2025 research (18 models): input lamba hone ke saath model ki performance zyada unreliable hoti jaati hai, kyunki model context ko uniformly use nahi karta. Matlab irrelevant tokens bhi nuksaan karte hain. Isliye irrelevant chunks, purane tool results aur duplicates hatao, chahe window mein jagah ho.
:::

::: card
@q Lambi conversation ki history kaise manage karoge?
@a Last kuch turns verbatim, purane turns ka summary, aur ek pinned facts list jismein IDs, amounts, decisions aur preferences exact rahein, newest value jeetti hui. Summary har N turns ya token threshold pe, aur summariser ko batao kya zaroor rakhna hai. Full history app ke database mein source of truth. Bahut lambi history ke liye relevant purane turns retrieve karo.
:::

::: card
@q Conversation summarise karne mein kya kho jaata hai aur kaise bachaoge?
@a Summaries gist rakhti hain par exact details (order IDs, amounts, dates, agent ke promises) aksar gira deti hain, aur model gap ko plausible guess se bharta hai. Bachane ke liye pinned facts structured list mein alag, summariser prompt mein "keep every ID, amount and promise", structured summary format, aur summary prompt ka bhi eval.
:::

::: card
@q Prompt caching kaise kaam karti hai?
@a Agar do requests ka shuruati hissa byte-for-byte same hai, toh provider pichli baar ka computed KV cache reuse karta hai. Cached tokens sasti rate pe bill hote hain aur prefill chhota hone se TTFT kam hota hai. Match prefix pe hota hai: kisi point pe ek byte badla toh uske baad sab miss. Pehli baar cache write ka extra paisa lagta hai.
:::

::: card
@q Caching ke liye prompt ka layout kaisa hona chahiye?
@a Stable cheezein pehle, badalne wali aakhir mein: tool definitions (fixed order), system prompt, static documents, phir append-only conversation history, aur naya user message sabse aakhir. Breakpoints stable hisson ke end pe. Timestamps, request IDs, user-specific values prefix mein nahi; zaroori hon toh end mein.
:::

::: card
@q Prompt cache kya-kya todta hai?
@a Prefix mein koi bhi badlav: system prompt mein timestamp ya request ID, tools ka badalta order (HashMap se bani list), tool descriptions mein dynamic text, purani history edit karna, unstable JSON key order, model badalna, TTL khatam hona. Aur prompt minimum cacheable length se chhota ho toh cache bina error ke hota hi nahi.
:::

::: card
@q Caching on karne se bill kaise badh sakta hai?
@a Cache writes ka base input se zyada price hota hai (jaise 1.25x) aur reads ka bahut kam (jaise 0.1x). Agar prefix har request pe badalta hai, toh har request write premium deti hai aur read kabhi nahi milta: demo mein ye 122% of no-cache tha. Isliye `usage` ke cache read aur write tokens monitor karo aur hit rate pe alert lagao.
:::

::: card
@q Conversation ke beech naya instruction dena ho toh system prompt edit karoge?
@a Edit karne se system prompt ke baad ka saara cached prefix toot jaata hai. Jahan provider support kare, naya instruction conversation ke end mein system message ki tarah append karo, toh pehle ka prefix valid rehta hai aur sirf naya hissa write hota hai. Purani history ko bhi edit nahi, append karo.
:::

::: card
@q Agent ka context har step pe kyun problem banta hai?
@a Har step pe tool call aur uska result context mein judte hain aur har step pe poora context dobara bill hota hai, toh kul input tokens steps ke saath tezi se (lagbhag square) badhte hain. Ek bada tool result hi window paar kar sakta hai, aur lambe context mein agent purani instructions bhoolne lagta hai. Fix: trimming, compaction, sub-agents, just-in-time retrieval, notes.
:::

::: card
@q Tool results ko context ke liye kaise trim karoge?
@a Tool khud ek summary line aur counts de, sirf zaroori fields, kuch top rows, aur poore result ka reference (file ya ID) ek pagination tool ke saath, taaki agent zaroorat pe aage padh sake. Har result pe hard token cap. Errors chhote aur actionable, poora stack trace nahi. Ek baar trim kiya toh usi version pe tike raho, warna cache tootega.
:::

::: card
@q Compaction kya hai?
@a Jab agent ka context ek threshold (jaise window ka 70–80%) cross kare, toh purane steps ko ek structured summary mein badal dena: task, kya ho chuka, kya pata chala, kya baaki hai, important IDs. Last kuch steps verbatim rehte hain. Isse agent bina limit ke chal sakta hai aur billed tokens kam hote hain. Nuksaan: details kho sakti hain, isliye important baatein pehle notes file mein.
:::

::: card
@q Sub-agents context engineering mein kaise madad karte hain?
@a Bada, noisy kaam (jaise poore repo mein search) ek sub-agent ko dete ho jo apne khud ke saaf context mein kaam karta hai aur main agent ko sirf chhota, structured result lautata hai. Main agent ka context saaf rehta hai. Kharcha: sub-agent ke tokens bhi bill hote hain, aur use self-contained brief dena padta hai kyunki woh main agent ki history nahi dekhta.
:::

::: card
@q Just-in-time retrieval kya hai?
@a Shuru mein sab kuch context mein dene ke bajaye agent ko halke references do (file paths, document IDs, table names) aur tools jinse woh zaroorat padne pe content load kare. Coding agents isi tarah poora repo prompt mein nahi daalte. Fayda: context mein sirf zaroori cheez; trade-off: zyada tool calls aur latency.
:::

::: card
@q Context strategy ka change kaise evaluate karoge?
@a Ek fixed eval set, same prompt aur model, aur sirf ek strategy badlo (top-k, order, summary threshold, trim cap). Naapo: answer accuracy, faithfulness (jawab context se aaya ya gadha), tokens per request, cost, TTFT aur cache hit rate. Production mein per-request token breakdown, drops ka log aur window-exceeded errors monitor karo.
:::

::: quiz
@q Context window 200k tokens ka hai. Input 199k aur `max_tokens` 8k. Kya hoga?
@options
- Kuch nahi, input aur output ke alag windows hote hain
- Request reject hogi ya jawab jaldi kat jaayega, kyunki input aur output ek hi window share karte hain
- Model input ka aakhri hissa khud summarise kar dega
- Provider automatically window 400k kar dega
@answer 2
@explain Input + output ek window mein aate hain, toh 1k hi bacha. Isliye budget = window − output reserve. Model ya provider chupke se summarise ya window nahi badhate.
:::

::: quiz
@q Prompt caching enable karne ke baad bill badh gaya. Sabse sambhav wajah?
@options
- Caching hamesha mehengi hoti hai
- Prefix har request pe badal raha hai (jaise system prompt mein timestamp), toh har baar cache write ka premium lagta hai aur read nahi milta
- Output tokens cache ho gaye
- Cache read base input se mehenga hota hai
@answer 2
@explain Writes ka extra paisa hai aur reads sasti hain; fayda tabhi jab prefix reuse ho. Badalta prefix har request ko write bana deta hai. Output tokens cache nahi hote, aur cache read base input se sasta hota hai.
:::

::: quiz
@q Lambe context mein ek important document kahan rakhna sabse kam achha hai?
@options
- Context ke bilkul shuru mein
- Context ke beech mein
- Sawaal se thik pehle, end ke paas
- Koi farak nahi padta, model poora context barabar padhta hai
@answer 2
@explain "Lost in the middle" research ke mutabik models start aur end ki jaankari best use karte hain aur middle ki worst. Models context ko uniformly use nahi karte (context rot bhi yahi kehta hai).
:::

::: quiz
@q Support chat mein purane turns ka summary bhejte ho. User purana order number poochta hai aur model galat number bolta hai. Sabse achha fix?
@options
- Summary hata ke hamesha poori history bhejo, chahe kitni lambi ho
- IDs, amounts aur decisions ko ek pinned facts list mein alag rakho aur har request mein bhejo
- Temperature 0 kar do
- Model ko bolo ki "galat number mat batana"
@answer 2
@explain Summaries exact details girati hain; pinned facts unhe chhoti structured jagah mein bachate hain. Poori history bounded nahi hai, temperature se missing data wapas nahi aata, aur negative instruction se model ko number nahi mil jaata.
:::

::: quiz
@q Agent ke tools har request pe ek `HashSet` se list banake bheje jaate hain. Caching pe kya asar?
@options
- Koi asar nahi, tools cache nahi hote
- Tools ka order badal sakta hai, prefix badalta hai, toh cache miss hota hai
- Cache hit rate badh jaata hai
- Sirf output cost badhti hai
@answer 2
@explain Tool definitions prefix ka hissa hain. Unstable order ka matlab alag bytes, toh pehle hi block pe miss. Tools fixed, sorted order mein bhejo.
:::

::: quiz
@q Conversation ke beech ek naya rule lagu karna hai aur cache bachana hai. Kya karoge (jahan provider support kare)?
@options
- Top-level system prompt edit karo
- Poori history dobara likh ke rule shuru mein daalo
- Naya rule conversation ke end mein ek system message ki tarah append karo
- Naya model use karo
@answer 3
@explain Append karne se pehle ka prefix same rehta hai aur sirf naya hissa write hota hai. System prompt edit karne se uske baad ka saara cache tootta hai, aur history dobara likhne se bhi.
:::

::: quiz
@q Agent ka ek tool 60k tokens ka result lautata hai aur uske baad har request window se bahar ho jaati hai. Sabse achha design fix?
@options
- Bada context window wala model, aur kuch nahi
- Tool result pe cap: summary line, counts, kuch rows, aur poore result ka reference + pagination tool
- Tool result ko context ke beech mein rakho
- Tool ko hata do
@answer 2
@explain Cap + reference context ko bounded rakhta hai aur agent zaroorat pe aage padh sakta hai. Bada window sirf problem ko aage khiskata hai (aur cost, context rot badhte hain). Position se size ka problem nahi jaata.
:::

::: quiz
@q Agent ka context window ke 80% tak pahunch gaya hai aur task abhi baaki hai. Compaction kya karega?
@options
- Saari history delete karke task dobara shuru karega
- Purane steps ko ek structured summary mein badlega aur last kuch steps verbatim rakhega
- Output tokens kam karega
- Model ko bada window dega
@answer 2
@explain Compaction purane steps ko summary mein badal ke context chhota karta hai, recent steps rakh ke. Isse agent chalta rehta hai; details khone ka risk hai, isliye important cheezein notes file mein.
:::

::: quiz
@q Retrieval top-k 5 se 30 kiya taaki "kuch miss na ho". Accuracy giri. Sabse sahi explanation?
@options
- 30 chunks window se bade hain
- Irrelevant chunks shor badhate hain, sahi chunk beech mein dab jaata hai, aur lambe input pe model kam reliable hota hai
- Model sirf pehle 5 chunks padhta hai
- Zyada chunks se temperature badh jaata hai
@answer 2
@explain Zyada context free nahi: context rot aur lost in the middle dono lagte hain. Zyada retrieve karke rerank karo aur kam rakho. Model pehle 5 tak limited nahi hota, aur chunks ka temperature se koi lena-dena nahi.
:::

::: quiz
@q Main agent sub-agent ko bolta hai "ab woh wala bug fix karo". Sub-agent galat file pe kaam karta hai. Kyun?
@options
- Sub-agents hamesha galat hote hain
- Sub-agent ka apna saaf context hai, usne main agent ki history nahi dekhi, toh "woh wala bug" ka matlab use pata hi nahi
- Sub-agent ka model chhota hai
- Prompt caching ne sub-agent ka context bigaad diya
@answer 2
@explain Saaf context sub-agent ki taakat hai, par isi wajah se use self-contained brief chahiye: goal, files, constraints aur result ka format. Model size ya caching yahan wajah nahi hai.
:::
