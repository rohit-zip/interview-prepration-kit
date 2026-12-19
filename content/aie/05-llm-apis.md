# LLM APIs: messages, streaming, structured output

Ab tak model ko andar se dekha: tokens aur next-token prediction [aie-01](#/topic/aie-01) mein, sampling aur reasoning [aie-02](#/topic/aie-02) mein, model kaise chunein [aie-03](#/topic/aie-03) mein, embeddings [aie-04](#/topic/aie-04) mein. Ye chapter wahan hai jahan ek backend engineer roz kaam karta hai: **API call**. Interview mein "maine OpenAI/Claude API integrate kiya" bolte hi follow-ups aate hain: "chat history kahan rakhi?", "streaming browser tak kaise pahunchayi?", "JSON hamesha valid kaise aaya?", "429 pe kya kiya?", "ek request ka cost kitna tha?". Is chapter mein: request aur response ki anatomy (Anthropic Messages API ka shape, OpenAI ka short note), **API stateless hai** aur history ka hisaab (10-turn chat ka token bill, caching ke saath aur bina), **SSE streaming** (wire format, event sequence, ek incremental parser jo chunk boundaries aur mid-stream error sambhalta hai), **structured output** (JSON schema modes, phir bhi validate karna, error feed karke retry), **errors aur retries** (kya retry karna, kya kabhi nahi, full jitter, `retry-after`, deadline), **tokens aur cost** (`usage` fields, count-tokens endpoint, chars/4 kab dhoka deta hai), **timeouts aur cancellation**, aur Java mein official SDK + plain `HttpClient`. Prompt likhne ka craft [aie-06](#/topic/aie-06) mein, context window mein kya daalna hai [aie-07](#/topic/aie-07) mein, aur tool calling [aie-11](#/topic/aie-11) mein aayega. Saare demos ek scripted fake model ya canned stream pe chalte hain: na network, na API key.

## Ek API call ki anatomy

### Request: model, system, messages, max_tokens

LLM API ka core ek hi endpoint hai: tum ek JSON bhejte ho, model ek JSON (ya ek stream) lautata hai. Anthropic ka Messages API (`POST /v1/messages`) ek clean example hai, aur baaki vendors ka concept bhi yahi hai:

```json
{
  "model": "example-model",
  "max_tokens": 1024,
  "system": "You are the support assistant for ExampleShop. Answer only from the policy text you are given. If the answer is not there, say you do not know.",
  "messages": [
    { "role": "user", "content": "Where is my order ES-1042?" }
  ]
}
```

| Field | Matlab |
|---|---|
| `model` | Kaunsa model. Production mein ye config se aata hai, code mein hard-code nahi ([aie-03](#/topic/aie-03)) |
| `max_tokens` | Output ki upper limit (required). Ye "kitna likhna hai" nahi, "isse zyada mat likhna" hai. Reasoning models pe thinking tokens bhi isi mein gine jaate hain |
| `system` | Top-level instruction: role, rules, format. Anthropic mein ye ek **alag field** hai, messages ke andar ka role nahi |
| `messages` | Conversation: `user` aur `assistant` turns, baari-baari. Last message aam taur pe `user` ka |
| `stream` | `true` ho toh jawab SSE stream mein aata hai (neeche) |
| `stop_sequences` | Ye string dikhte hi generation roko |
| `output_config` | Structured output ka format (neeche) aur reasoning effort jaise knobs |
| `tools` | Model ko dikhaye gaye functions ([aie-11](#/topic/aie-11)) |

`content` ek plain string ho sakta hai, ya **typed blocks** ki list. Blocks se ek hi message mein text, image aur PDF saath ja sakte hain, aur tool calls bhi isi tarah blocks hi hain:

```json
{
  "role": "user",
  "content": [
    { "type": "text", "text": "Summarise the attached invoice in three bullet points." },
    { "type": "document", "source": { "type": "base64", "media_type": "application/pdf", "data": "JVBERi0xLjcK..." } }
  ]
}
```

Headers mein teen cheezein jaati hain: API key, API version, aur `content-type: application/json`:

```text
POST /v1/messages HTTP/1.1
Host: api.anthropic.com
Authorization: Bearer <your-api-key>
anthropic-version: 2026-10-21
content-type: application/json
```

Version header kyun? Vendor response shape ya defaults badalta hai toh purane clients na toote: tum ek version pin karte ho aur jab chaho tab migrate karte ho. Ye wahi idea hai jo REST API versioning mein padha tha.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F1, F11, C1, C3): Anthropic Messages API = `POST /v1/messages`, required fields `model`, `max_tokens`, `messages`; `system` top-level field hai. `anthropic-version` header `2023-06-01` se `2026-10-21` pe move ho raha hai; naye SDK majors (Java `anthropic-java` 3.x) key `Authorization: Bearer <key>` mein bhejte hain, aur API purana `X-Api-Key` header bhi accept karta hai. Version `2026-10-21` pe `temperature`, `top_p`, `top_k` **hata diye gaye** hain: bhejo toh 400, default value bhi. Steering ab prompt aur `output_config.effort` (`low` ... `max`, model pe depend) se hoti hai. Sampling ka concept [aie-02](#/topic/aie-02) mein hai; kaunsa vendor kya expose karta hai, docs mein dekho.
:::

### Response: content blocks, stop_reason, usage

Non-streaming response:

```json
{
  "id": "msg_01DEMO",
  "type": "message",
  "role": "assistant",
  "model": "example-model",
  "content": [
    { "type": "text", "text": "Order ES-1042 was shipped yesterday and should reach you by Friday." }
  ],
  "stop_reason": "end_turn",
  "stop_sequence": null,
  "usage": {
    "input_tokens": 412,
    "output_tokens": 19,
    "cache_creation_input_tokens": 0,
    "cache_read_input_tokens": 0
  }
}
```

Teen cheezein har response pe check karni hain:

1. **`content` ek list hai.** Pehla block hamesha text nahi hota: reasoning model pe pehle `thinking` block aa sakta hai, tool call pe `tool_use` block. `content[0].text` seedha padhne wala code ek din toot-ta hai. Type dekh ke blocks filter karo.
2. **`stop_reason`** batata hai model *kyun* ruka. Ye field ignore karna sabse common production bug hai.
3. **`usage`** se bill banta hai: isse log karo, har request pe.

| `stop_reason` | Matlab | Tumhara code kya kare |
|---|---|---|
| `end_turn` | Model ne apni marzi se jawab poora kiya | Normal path |
| `max_tokens` | `max_tokens` limit pe kat gaya | Output **adhoora** hai. JSON ho toh parse mat karo; badi limit se retry, ya "continue" maango, ya user ko batao |
| `stop_sequence` | Tumhari di hui stop string mili (`stop_sequence` field mein kaunsi) | Expected ho toh normal |
| `tool_use` | Model ek tool chalwana chahta hai | Tool chalao, result wapas bhejo ([aie-11](#/topic/aie-11)) |
| `pause_turn` | Server ne lambi turn beech mein roki | Response waise hi wapas bhejo taaki model continue kare |
| `refusal` | Model ne safety wajah se mana kiya | Output use mat karo; user ko saaf message, log karo |
| `model_context_window_exceeded` | Generation context window ki limit pe ruk gaya | Output adhoora hai; context chhota karo ([aie-07](#/topic/aie-07)), same request dobara bhejna bekaar |

::: note
**Current as of Dec 2026** (docs/ai-facts.md F2, F9, F8): Anthropic `stop_reason` values upar wali table jaisi hain. **OpenAI** ke liye naye projects mein Responses API recommended hai (Chat Completions supported hai; Assistants API 26 Aug 2026 ko sunset hua; kuch GPT-6 models function calling sirf Responses pe dete hain). Shape ka concept same hai (model, instructions, input items, output items, usage), field names alag. Structured output wahan `text.format` (Responses) ya `response_format` (Chat) mein `type: "json_schema"`, `strict: true` se. Ek vendor-neutral interface (neeche `LlmClient`) rakho taaki ye farak ek adapter class mein band rahe.
:::

## API stateless hai: history tumhari zimmedari

### Har turn pe poori conversation dobara

Sabse important mental model: **model ko pichhli request yaad nahi hai.** Har call independent hai. Chat jaisa feel isliye aata hai kyunki app har turn pe *poori* history dobara bhejta hai:

```json
{
  "model": "example-model",
  "max_tokens": 1024,
  "system": "You are the support assistant for ExampleShop.",
  "messages": [
    { "role": "user", "content": "Where is my order ES-1042?" },
    { "role": "assistant", "content": "It was shipped yesterday and should reach you by Friday." },
    { "role": "user", "content": "Can I change the delivery address?" }
  ]
}
```

Teesre message mein "delivery address" kis order ka hai, ye model ko sirf isliye pata hai kyunki pehle do messages saath bheje. Matlab **app conversation ka owner hai**: DB mein messages store karo (conversation id, turn number, role, content, tokens), har turn pe load karo, naya message jodo, bhejo, reply save karo.

```mermaid
sequenceDiagram
    participant U as Browser
    participant A as Your backend
    participant D as Conversation store
    participant L as LLM API
    U->>A: new message (conversation 77)
    A->>D: load turns of conversation 77
    D-->>A: system + 6 earlier messages
    A->>L: system + 6 earlier + new message
    L-->>A: reply + usage
    A->>D: save new message + reply + usage
    A-->>U: reply
```

Iska ek seedha nateeja: **input tokens har turn badhte hain**, aur poori chat ka total input lagbhag turns ke square ke hisaab se badhta hai (turn n pe n turns ki history). Neeche ek 10-turn support chat hai: 1,500 token ka system prompt, chhote user messages, 150–300 token ke replies. Pehle bina caching, phir **prompt caching** ke saath: har request mein pichhli request ka poora prefix (system + purane turns) cache se padha jaata hai, aur sirf naya hissa (pichhla reply + naya user message) cache mein likha jaata hai.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices, see the note box for current ones (USD per million tokens)
    static final BigDecimal INPUT_PER_MTOK = new BigDecimal("3.00");
    static final BigDecimal OUTPUT_PER_MTOK = new BigDecimal("15.00");
    static final BigDecimal CACHE_WRITE_MULT = new BigDecimal("1.25");  // illustrative multiplier
    static final BigDecimal CACHE_READ_MULT = new BigDecimal("0.10");   // illustrative multiplier
    static final BigDecimal MILLION = new BigDecimal(1_000_000);

    record Turn(int userTokens, int replyTokens) {}

    static BigDecimal price(long tokens, BigDecimal perMTok, BigDecimal mult) {
        return perMTok.multiply(mult).multiply(BigDecimal.valueOf(tokens)).divide(MILLION, 8, RoundingMode.HALF_UP);
    }

    public static void main(String[] args) {
        int systemTokens = 1_500;                      // system prompt + policies, sent every turn
        List<Turn> chat = List.of(
                new Turn(40, 220), new Turn(55, 180), new Turn(30, 250), new Turn(80, 300), new Turn(45, 150),
                new Turn(60, 210), new Turn(35, 190), new Turn(70, 260), new Turn(50, 170), new Turn(65, 230));

        System.out.println("turn | input sent | cumulative input | with cache: read  write");
        long history = 0;                              // tokens of all earlier user + assistant messages
        long cumulative = 0, outputTotal = 0;
        long prevPrefix = 0;                           // what the previous request already wrote to the cache
        List<Long> inputs = new ArrayList<>();
        BigDecimal noCache = BigDecimal.ZERO, withCache = BigDecimal.ZERO;
        for (int i = 0; i < chat.size(); i++) {
            Turn t = chat.get(i);
            long input = systemTokens + history + t.userTokens();   // the WHOLE conversation is resent
            cumulative += input;
            outputTotal += t.replyTokens();

            // With a cache breakpoint on the last message: the previous request's prefix is read
            // from the cache, and the new tail (last reply + new user message) is written.
            long read = prevPrefix;
            long write = input - read;
            noCache = noCache.add(price(input, INPUT_PER_MTOK, BigDecimal.ONE));
            withCache = withCache.add(price(read, INPUT_PER_MTOK, CACHE_READ_MULT))
                                 .add(price(write, INPUT_PER_MTOK, CACHE_WRITE_MULT));
            System.out.printf("%4d | %10d | %16d | %16d %6d%n", i + 1, input, cumulative, read, write);
            inputs.add(input);

            prevPrefix = input;
            history += t.userTokens() + t.replyTokens();
        }
        BigDecimal output = price(outputTotal, OUTPUT_PER_MTOK, BigDecimal.ONE);
        System.out.println();
        System.out.println("output tokens over 10 turns: " + outputTotal + "  cost $" + output.setScale(4, RoundingMode.HALF_UP));
        System.out.println("input cost without caching : $" + noCache.setScale(4, RoundingMode.HALF_UP));
        System.out.println("input cost with caching    : $" + withCache.setScale(4, RoundingMode.HALF_UP));
        System.out.println("whole chat without caching : $" + noCache.add(output).setScale(4, RoundingMode.HALF_UP));
        System.out.println("whole chat with caching    : $" + withCache.add(output).setScale(4, RoundingMode.HALF_UP));
        System.out.println("turn 10 input vs turn 1    : " + String.format(Locale.ROOT, "%.1fx", (double) inputs.get(9) / inputs.get(0)));
    }
}
```

```output
turn | input sent | cumulative input | with cache: read  write
   1 |       1540 |             1540 |                0   1540
   2 |       1815 |             3355 |             1540    275
   3 |       2025 |             5380 |             1815    210
   4 |       2355 |             7735 |             2025    330
   5 |       2700 |            10435 |             2355    345
   6 |       2910 |            13345 |             2700    210
   7 |       3155 |            16500 |             2910    245
   8 |       3415 |            19915 |             3155    260
   9 |       3725 |            23640 |             3415    310
  10 |       3960 |            27600 |             3725    235

output tokens over 10 turns: 2160  cost $0.0324
input cost without caching : $0.0828
input cost with caching    : $0.0219
whole chat without caching : $0.1152
whole chat with caching    : $0.0543
turn 10 input vs turn 1    : 2.6x
```

Output padho:

- Turn 1 pe 1,540 input tokens, turn 10 pe 3,960: **2.6x**, jabki user ka naya message har baar 30–80 tokens ka hi tha. Das turns mein 27,600 input tokens gaye, jabki output sirf 2,160. Chat apps mein bill ka bada hissa input hota hai, aur woh history ki wajah se.
- Caching ke saath har turn ka "read" column pichhle turn ka poora input hai (turn 3 ka read 1,815 = turn 2 ka input). Read sasta hai (yahan 0.1x), write thoda mehenga (1.25x). Input cost $0.0828 se $0.0219, poori chat $0.1152 se $0.0543.
- Ye simplified hai: asli cache ka minimum size, TTL aur breakpoints hote hain, aur cache sirf tab hit hota hai jab prefix **byte-for-byte same** ho. History mein beech mein kuch badla (timestamp, reordering) toh cache miss. Detail [aie-07](#/topic/aie-07) mein.

### Lambi chat ka kya?

Har turn pe sab kuch bhejna hamesha nahi chal sakta: context window bhar jaayega aur cost badhta rahega. Options (detail [aie-07](#/topic/aie-07) aur [aie-14](#/topic/aie-14) mein):

| Strategy | Kaise | Kya khota hai |
|---|---|---|
| Sliding window | Sirf last N turns bhejo | Purani baatein (user ka naam, order id) bhool jaata hai |
| Summarise | Purane turns ka summary ek message mein | Detail; summary galat ho toh galti aage chalti hai |
| Pinned facts | Zaroori facts (order id, plan) alag store karke har baar system mein | Kaunse facts pin karne hain, ye logic tumhe likhna hai |
| Retrieval | Purane turns embed karo, relevant wale wapas lao ([aie-04](#/topic/aie-04)) | Complexity, aur retrieval miss ho sakta hai |

::: interview
"Tum ek support chatbot bana rahe ho. LLM API stateless hai. Conversation history kahan aur kaise manage karoge?" Strong answer: "History meri app ki hai, model ki nahi. Har message DB mein store karta hoon (conversation id, turn, role, content, token count). Har turn pe system prompt + history + naya message bhejta hoon. Cost aur latency turns ke saath badhte hain, isliye stable prefix (system prompt, tools, purane turns) pehle rakhta hoon taaki prompt caching hit ho, aur jab history ek token budget cross kare toh purane turns summarise karta hoon, important facts (order id, user plan) pinned rakhta hoon. Har call ka `usage` log karta hoon taaki per-conversation cost dikhe. Server-side thread features ek latency optimisation hain, source of truth mera DB hi rehta hai."
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md F12, F13): (1) **Mid-conversation system messages** (stable, Opus 4.8+ aur 5.x family): `messages` ke beech `role: "system"` wala message jod sakte ho jahan se nayi instruction lagni hai, taaki top-level `system` badalna na pade aur us se pehle ka cached prefix valid rahe. (2) **Message threads** (beta, header `message-threads-2026-08-12`): pehli request poori conversation ke saath `"thread": {"type": "create"}`, baad ki turns sirf naye messages + `previous_message_id`. Server thread best-effort memory mein rakhta hai (plan karo 5 minute, max 1 ghanta); thread na mile toh 404 `thread_not_found` aur tumhe poori conversation **replay** karni hai. Isliye app apni copy hamesha rakhe. Pricing aur rate limits same; batches aur token counting mein supported nahi.
:::

## Streaming: Server-Sent Events

### Streaming kyun

Non-streaming call mein user tab tak khaali screen dekhta hai jab tak poora jawab generate na ho jaaye. 500 token ka jawab, maan lo 50 tokens/sec pe, 10 second leta hai. Streaming mein pehla token aksar ek-do second mein dikh jaata hai (time to first token, TTFT, [aie-01](#/topic/aie-01)), aur baaki text likhta hua aata hai. Total time utna hi hai, par **perceived latency** bahut kam. Do aur fayde: lamba jawab ek hi connection pe events bhejta rehta hai, toh beech ke proxies "idle connection" samajh ke nahi kaatte; aur user beech mein cancel kar sake toh tum tokens (paisa) bachate ho.

Wire pe ye **SSE** (Server-Sent Events) hai, jo [hld-03](#/topic/hld-03) mein dekha tha: ek normal HTTP response (`content-type: text/event-stream`) jo band nahi hota, aur jismein text lines aati rehti hain.

### SSE wire format

```text
: this line is a comment (often a keep-alive)
event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}

event: note
data: first line
data: second line

```

Rules, jo parser ko pata hone chahiye:

- Har line `field: value` hai. Kaam ke fields: `event` (event ka naam), `data` (payload), `id`, `retry`. Colon ke baad ek space ho toh woh hata do.
- `:` se shuru line **comment** hai: ignore. Proxies aur servers keep-alive ke liye bhejte hain.
- **Blank line = event poora.** Tab tak jo `data` lines aayi, unhe `\n` se jodke ek event dispatch karo. Ek event mein kai `data` lines ho sakti hain.
- `event` na ho toh naam `message` maana jaata hai.
- Line endings `\n`, `\r\n` ya `\r` ho sakti hain.
- Sabse important: **network chunks lines se align nahi hote.** Ek TCP read mein aadhi line aa sakti hai, ya teen events ek saath. Parser ko buffer rakhna hai aur sirf poori lines process karni hain.

Browser ka built-in `EventSource` sirf GET karta hai aur custom headers nahi bhej sakta, isliye LLM streams browser mein aam taur pe `fetch` + `ReadableStream` se padhe jaate hain. Aur **API key kabhi browser mein nahi**: browser tumhare backend ko call karta hai, backend LLM ko, aur backend stream ko aage relay karta hai.

### Messages API ka event sequence

Streaming request (`"stream": true`) pe events is order mein aate hain:

```mermaid
flowchart LR
    MS["message_start (empty content, input usage)"] --> CBS["content_block_start"]
    CBS --> CBD["content_block_delta (repeats)"]
    CBD --> CBE["content_block_stop"]
    CBE -->|next block| CBS
    CBE --> MD["message_delta (stop_reason, cumulative usage)"]
    MD --> MST["message_stop"]
```

| Event | Kya laata hai |
|---|---|
| `message_start` | Message ka skeleton (id, model), content khaali, `usage` mein input tokens |
| `content_block_start` | Naya block shuru (index, type: text, tool_use, thinking ...) |
| `content_block_delta` | Block ka tukda: `text_delta` mein `text`, tool input ke liye `input_json_delta` mein `partial_json` |
| `content_block_stop` | Block khatam. Tool ka JSON ab poora hai, ab parse karo |
| `message_delta` | Top-level changes: `stop_reason`, aur `usage` (counts **cumulative** hain: jodo mat, replace karo) |
| `message_stop` | Stream khatam |
| `ping` | Kabhi bhi aa sakta hai, ignore |
| `error` | Stream ke **beech mein** bhi aa sakta hai (jaise `overloaded_error`), HTTP status 200 hone ke baad bhi |

Do baatein jo log miss karte hain: (1) HTTP 200 aa gaya matlab request successful nahi: stream ke beech mein `error` event aa sakta hai, aur tab tak ka partial text adhoora hai. (2) `message_delta` ka `usage.output_tokens` ab tak ka total hai; har delta pe jodoge toh bill double-triple dikhega.

### Demo: ek incremental SSE parser

Neeche do layers hain. `SseParser` sirf SSE format jaanta hai: buffer, poori lines, comments, multi-line `data`, blank line pe dispatch. `Assembler` Messages API ke events samajhta hai: text deltas jodta hai, `ping` ginta hai, `message_delta` se stop reason aur final usage leta hai, aur `error` pakadta hai. Ek hi canned stream ko poora, 7-character aur 50-character chunks mein feed karke dikhaya hai ki chunk boundaries se result nahi badalta. JSON fields regex se nikale hain sirf demo ke liye; asli code mein Jackson.

```java run
import java.util.*;
import java.util.function.Consumer;
import java.util.regex.*;

public class Main {
    record SseEvent(String event, String data) {}

    // Incremental SSE parser: feed it chunks of any size; it emits an event at every blank line.
    static class SseParser {
        private final StringBuilder buffer = new StringBuilder();
        private final Consumer<SseEvent> sink;
        private String event = "message";              // the SSE default event name
        private final List<String> dataLines = new ArrayList<>();

        SseParser(Consumer<SseEvent> sink) { this.sink = sink; }

        void feed(String chunk) {
            buffer.append(chunk);
            int nl;
            while ((nl = buffer.indexOf("\n")) >= 0) {           // only complete lines are parsed
                String line = buffer.substring(0, nl);
                buffer.delete(0, nl + 1);
                if (line.endsWith("\r")) line = line.substring(0, line.length() - 1);
                handleLine(line);
            }
        }

        private void handleLine(String line) {
            if (line.isEmpty()) {                                // blank line = dispatch the event
                if (!dataLines.isEmpty()) sink.accept(new SseEvent(event, String.join("\n", dataLines)));
                event = "message";
                dataLines.clear();
                return;
            }
            if (line.startsWith(":")) return;                    // comment / keep-alive
            int colon = line.indexOf(':');
            String field = colon < 0 ? line : line.substring(0, colon);
            String value = colon < 0 ? "" : line.substring(colon + 1);
            if (value.startsWith(" ")) value = value.substring(1);
            switch (field) {
                case "event" -> event = value;
                case "data" -> dataLines.add(value);
                default -> { }                                   // id, retry: ignored in this demo
            }
        }
    }

    // Demo-only field readers. Real code parses the JSON with Jackson; this regex is NOT a JSON parser.
    static String str(String json, String key) {
        Matcher m = Pattern.compile("\"" + key + "\":\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(json);
        return m.find() ? m.group(1).replace("\\n", "\n").replace("\\\"", "\"") : null;
    }
    static String errorType(String json) {
        Matcher m = Pattern.compile("\"error\":\\{\"type\":\"([a-z_]+)\"").matcher(json);
        return m.find() ? m.group(1) : "unknown_error";
    }
    static Integer num(String json, String key) {
        Matcher m = Pattern.compile("\"" + key + "\":(\\d+)").matcher(json);
        return m.find() ? Integer.parseInt(m.group(1)) : null;
    }

    // Turns Messages-API stream events into the final answer.
    static class Assembler implements Consumer<SseEvent> {
        final StringBuilder text = new StringBuilder();
        String stopReason, error;
        int inputTokens, outputTokens, pings, deltas;
        boolean done;

        public void accept(SseEvent e) {
            switch (e.event()) {
                case "message_start" -> { inputTokens = num(e.data(), "input_tokens"); outputTokens = num(e.data(), "output_tokens"); }
                case "content_block_delta" -> { text.append(str(e.data(), "text")); deltas++; }
                case "message_delta" -> {
                    stopReason = str(e.data(), "stop_reason");
                    outputTokens = num(e.data(), "output_tokens");   // cumulative: replace, never add
                }
                case "message_stop" -> done = true;
                case "ping" -> pings++;
                case "error" -> error = errorType(e.data());
                default -> { }                                       // content_block_start/stop: nothing to do for text
            }
        }
    }

    static Assembler run(String stream, int chunkSize) {
        Assembler a = new Assembler();
        SseParser p = new SseParser(a);
        for (int i = 0; i < stream.length(); i += chunkSize) p.feed(stream.substring(i, Math.min(stream.length(), i + chunkSize)));
        return a;
    }

    static final String OK_STREAM = """
            event: message_start
            data: {"type":"message_start","message":{"id":"msg_demo_01","role":"assistant","content":[],"stop_reason":null,"usage":{"input_tokens":412,"output_tokens":1}}}

            event: content_block_start
            data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

            event: ping
            data: {"type":"ping"}

            event: content_block_delta
            data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Your refund for order"}}

            : proxy keep-alive

            event: content_block_delta
            data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" ES-1042 was approved.\\nIt reaches your card in 5-7 days."}}

            event: content_block_stop
            data: {"type":"content_block_stop","index":0}

            event: message_delta
            data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":19}}

            event: message_stop
            data: {"type":"message_stop"}

            """;

    static final String ERROR_STREAM = """
            event: message_start
            data: {"type":"message_start","message":{"id":"msg_demo_02","role":"assistant","content":[],"stop_reason":null,"usage":{"input_tokens":388,"output_tokens":1}}}

            event: content_block_delta
            data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"The three steps are: first"}}

            event: error
            data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}

            """;

    public static void main(String[] args) {
        // 1. Wire format: comment, multi-line data, CRLF line endings, default event name
        List<SseEvent> raw = new ArrayList<>();
        SseParser p = new SseParser(raw::add);
        p.feed(": hello\r\nevent: note\r\ndata: line one\r\ndata: line two\r\n\r\ndata: no event name\n\n");
        raw.forEach(e -> System.out.println("event=" + e.event() + " data=" + e.data().replace("\n", "\\n")));

        // 2. The same stream fed whole and in awkward 7-char and 50-char chunks gives the same result
        for (int size : new int[] {OK_STREAM.length(), 7, 50}) {
            Assembler a = run(OK_STREAM, size);
            System.out.printf("chunk %5s: deltas=%d pings=%d stop=%s usage in=%d out=%d done=%b%n",
                    size == OK_STREAM.length() ? "whole" : String.valueOf(size), a.deltas, a.pings, a.stopReason, a.inputTokens, a.outputTokens, a.done);
        }
        System.out.println("text: " + run(OK_STREAM, 7).text.toString().replace("\n", " | "));

        // 3. An error event in the middle of a 200 OK stream
        Assembler bad = run(ERROR_STREAM, 13);
        System.out.println("error stream: error=" + bad.error + " done=" + bad.done + " stop=" + bad.stopReason
                + " partial=\"" + bad.text + "\"");
        if (bad.error != null) System.out.println("caller: discard partial text, retry with backoff (overloaded is retryable)");
    }
}
```

```output
event=note data=line one\nline two
event=message data=no event name
chunk whole: deltas=2 pings=1 stop=end_turn usage in=412 out=19 done=true
chunk     7: deltas=2 pings=1 stop=end_turn usage in=412 out=19 done=true
chunk    50: deltas=2 pings=1 stop=end_turn usage in=412 out=19 done=true
text: Your refund for order ES-1042 was approved. | It reaches your card in 5-7 days.
error stream: error=overloaded_error done=false stop=null partial="The three steps are: first"
caller: discard partial text, retry with backoff (overloaded is retryable)
```

Kya dikha:

- Pehli do lines raw SSE format ki hain: comment gaya, do `data` lines `\n` se judi (`line one\nline two`), CRLF handle hua, aur bina `event:` wala event `message` kehlaya (Demo parser `\n` aur `\r\n` sambhalta hai; akela `\r` bhi spec mein valid hai, production parser use bhi sambhale.)
- 7-character chunks mein ek line kai reads mein aati hai, par buffer sirf poori lines process karta hai, toh teeno runs mein deltas 2, ping 1, stop `end_turn`, usage `in=412 out=19`. Agar parser har chunk ko seedha line maanta toh 7-char run mein kachra aata.
- Usage ka `out=19` `message_delta` ka cumulative number hai. `message_start` mein `output_tokens: 1` tha; jodte toh 20 aata.
- Error stream: HTTP level pe sab theek tha, par beech mein `overloaded_error` aaya. `done=false`, `stop=null`: caller ko pata hai ki ye jawab poora nahi. Partial text ("The three steps are: first") user ko final jawab ki tarah save nahi karna.

::: tip
Mid-stream error pe kya karein, ye product decision hai. Chat UI mein partial text dikha ke "Response interrupted, retry?" button theek hai. Backend job (jaise JSON extraction) mein partial ko phenko aur poori request retry karo. Dono cases mein partial ko "complete" mark karke DB mein mat likho.
:::

### Backend se browser tak

Typical setup: Spring Boot backend LLM ka stream padhta hai aur apne client ko apna SSE (ya WebSocket) stream bhejta hai. Relay karte waqt:

- Har text delta ko turant flush karo (buffering proxy ho toh streaming ka fayda khatam; nginx jaise proxies pe response buffering band karni padti hai).
- Apna event format simple rakho (`delta`, `done`, `error`), vendor ke events seedha browser tak mat bhejo, taaki vendor badalne pe frontend na badle.
- Stream poora hone pe (ya error pe) final text + usage DB mein save karo.
- Browser tab band hua toh upstream LLM stream bhi cancel karo (neeche timeouts section).

React side pe streaming text render karna [aie-20](#/topic/aie-20) mein aayega.

::: interview
"LLM ka response user ko word-by-word dikhana hai. End to end kaise banaoge?" Strong answer: "Backend LLM API ko `stream: true` ke saath call karta hai; response SSE hai. Main ek incremental parser rakhta hoon jo bytes buffer karke sirf poori lines parse kare, kyunki network chunks lines se align nahi hote. Text deltas ko apne SSE endpoint se browser ko relay karta hoon, har delta flush karke; browser `fetch` ke ReadableStream se padhta hai kyunki POST aur auth header chahiye. `message_delta` se stop reason aur cumulative usage leta hoon, aur mid-stream `error` event ko handle karta hoon, kyunki 200 ke baad bhi stream fail ho sakti hai. Timeouts teen: first token, idle (events ke beech) aur total. User tab band kare toh upstream connection close karta hoon taaki generation ruke. Key sirf backend pe."
:::

## Structured output: JSON jo sach mein parse ho

### "Reply in JSON" kaafi kyun nahi

Ticket triage, invoice extraction, intent classification: in sab mein model ka output code padhta hai, insaan nahi. Prompt mein "Respond in JSON" likhne se zyaadatar baar JSON aata hai, par production mein "zyaadatar" kaafi nahi. Real failures:

- JSON se pehle ya baad mein text: "Sure! Here is the JSON:" ya code fence.
- Field missing ya naam alag (`needsHuman` vs `needs_human`).
- Enum se bahar value: `"priority": "urgent"` jabki allowed P1/P2/P3 hain.
- Type galat: `"needs_human": "yes"` boolean ki jagah.
- `max_tokens` pe kata hua adhoora JSON.
- Schema sahi, par business rule galat (summary 400 characters ki).

### Teen tareeke, kamzor se mazboot

| Tareeka | Guarantee | Kab |
|---|---|---|
| Prompt mein "reply in JSON" + example | Kuch nahi | Prototype |
| **JSON mode** | Valid JSON, par schema follow karega ye nahi | Purane models / APIs |
| **JSON schema / strict structured output** | Output diye gaye schema (JSON Schema ka ek subset) se match karega | Default choice jab vendor de |
| **Tool-based extraction** | Ek "tool" define karo jiska input schema tumhara output hai; model use "call" karta hai, tum arguments padhte ho. Strict tool mode mein arguments schema-valid | Jab already tool calling use kar rahe ho, ya schema mode na ho |

Schema mode ka request kuch aisa dikhta hai:

```json
{
  "model": "example-model",
  "max_tokens": 300,
  "system": "You triage support tickets for ExampleShop.",
  "messages": [
    { "role": "user", "content": "Ticket T-1: I was charged twice for order ES-1042." }
  ],
  "output_config": {
    "format": {
      "type": "json_schema",
      "schema": {
        "type": "object",
        "properties": {
          "category": { "type": "string", "enum": ["billing", "shipping", "account", "other"] },
          "priority": { "type": "string", "enum": ["P1", "P2", "P3"] },
          "summary": { "type": "string" },
          "needs_human": { "type": "boolean" }
        },
        "required": ["category", "priority", "summary", "needs_human"],
        "additionalProperties": false
      }
    }
  }
}
```

::: note
**Current as of Dec 2026** (docs/ai-facts.md F8): Anthropic structured outputs (stable) = `output_config.format = {type: "json_schema", schema}` (JSON Schema ka subset), aur tool pe `strict: true` wala "strict tool use". OpenAI = Structured Outputs `text.format` (Responses) ya `response_format` (Chat) mein `type: "json_schema"` + `strict: true`. Purana JSON mode valid JSON deta hai, schema adherence nahi. Kaunse JSON Schema keywords supported hain, ye har vendor ki docs mein list hai: usse bahar ke constraints (jaise `maxLength`) apne validator mein lagao.
:::

### Schema mode ke baad bhi validate karo

Schema mode ke saath bhi apna validator rakho, kyunki:

1. Schema subset mein har rule express nahi hota (string length, cross-field rules jaise "P1 hai toh needs_human true").
2. `stop_reason` `max_tokens` ya `refusal` ho sakta hai: tab output schema-valid nahi hoga.
3. Model, prompt ya vendor badlega; validator wahi rehta hai. Ye tumhara contract hai.
4. Schema valid hai matlab sahi nahi: "billing" sahi category hai ya nahi, ye evals batate hain ([aie-15](#/topic/aie-15)).

Pattern: **parse → validate → fail ho toh exact error model ko wapas bhejo aur retry (limited) → phir bhi fail toh fallback** (human queue, default value, ya user ko error). Neeche ek fake model teen tickets pe: T-1 pehle text + JSON, phir missing fields, phir sahi; T-2 `max_tokens` pe kata; T-3 baar-baar galat enum. Parser jaan-boojh ke chhota hai: sirf ek flat object, values string/number/boolean/null, nesting nahi. Asli code Jackson + schema validator use karega; yahan dikhana hai ki *kya* check karna hai.

```java run
import java.util.*;

public class Main {
    record Reply(String text, String stopReason) {}
    record Triage(String category, String priority, String summary, boolean needsHuman) {}

    // Scripted fake model: canned replies per (ticket, attempt). No network.
    static class FakeModel {
        final Map<String, List<Reply>> script = new HashMap<>();
        final Map<String, Integer> calls = new HashMap<>();
        void add(String ticket, Reply... replies) { script.put(ticket, List.of(replies)); }
        Reply complete(String ticket, String prompt, int maxTokens) {
            int n = calls.merge(ticket, 1, Integer::sum);
            return script.get(ticket).get(n - 1);
        }
    }

    // A deliberately small parser: ONE flat JSON object whose values are strings, numbers, true/false/null.
    // No nesting, no arrays, no unicode escapes. Real code uses Jackson; this only shows the checks.
    static Map<String, Object> parseFlatObject(String s) {
        Map<String, Object> out = new LinkedHashMap<>();
        int[] i = {skip(s, 0)};
        if (i[0] >= s.length() || s.charAt(i[0]) != '{') throw new IllegalArgumentException("reply must start with '{' (found text before the JSON)");
        i[0] = skip(s, i[0] + 1);
        while (s.charAt(i[0]) != '}') {
            String key = readString(s, i);
            i[0] = skip(s, i[0]);
            if (s.charAt(i[0]) != ':') throw new IllegalArgumentException("expected ':' after \"" + key + "\"");
            i[0] = skip(s, i[0] + 1);
            Object value;
            if (s.charAt(i[0]) == '"') value = readString(s, i);
            else {
                int start = i[0];
                while (i[0] < s.length() && ",} \n".indexOf(s.charAt(i[0])) < 0) i[0]++;
                String lit = s.substring(start, i[0]);
                value = switch (lit) {
                    case "true" -> true; case "false" -> false; case "null" -> null;
                    default -> { try { yield Double.parseDouble(lit); }
                                 catch (NumberFormatException e) { throw new IllegalArgumentException("bad value '" + lit + "'"); } }
                };
            }
            out.put(key, value);
            i[0] = skip(s, i[0]);
            if (s.charAt(i[0]) == ',') i[0] = skip(s, i[0] + 1);
        }
        if (skip(s, i[0] + 1) != s.length()) throw new IllegalArgumentException("text after the closing '}'");
        return out;
    }
    static int skip(String s, int i) { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; return i; }
    static String readString(String s, int[] i) {
        if (s.charAt(i[0]) != '"') throw new IllegalArgumentException("expected a string at position " + i[0]);
        StringBuilder b = new StringBuilder();
        for (i[0]++; s.charAt(i[0]) != '"'; i[0]++) {
            char c = s.charAt(i[0]);
            if (c == '\\') { c = s.charAt(++i[0]); b.append(c == 'n' ? '\n' : c); } else b.append(c);
        }
        i[0]++;
        return b.toString();
    }

    static final Set<String> CATEGORIES = Set.of("billing", "shipping", "account", "other");
    static final Set<String> PRIORITIES = Set.of("P1", "P2", "P3");

    // Schema + business rules. Returns a list of errors; empty means valid.
    static List<String> validate(Map<String, Object> o) {
        List<String> errors = new ArrayList<>();
        for (String f : List.of("category", "priority", "summary", "needs_human"))
            if (!o.containsKey(f)) errors.add("missing field \"" + f + "\"");
        if (o.containsKey("category") && !CATEGORIES.contains(o.get("category"))) errors.add("category must be account, billing, other or shipping, got " + o.get("category"));
        if (o.containsKey("priority") && !PRIORITIES.contains(o.get("priority"))) errors.add("priority must be P1, P2 or P3, got " + o.get("priority"));
        if (o.get("summary") instanceof String sm && sm.length() > 80) errors.add("summary longer than 80 chars");
        if (o.containsKey("needs_human") && !(o.get("needs_human") instanceof Boolean)) errors.add("needs_human must be a boolean");
        return errors;
    }

    static Optional<Triage> triage(FakeModel model, String ticket) {
        String prompt = "Classify ticket " + ticket + ". Reply with ONLY a JSON object ...";
        int maxTokens = 120;
        for (int attempt = 1; attempt <= 3; attempt++) {
            Reply r = model.complete(ticket, prompt, maxTokens);
            List<String> errors;
            if (r.stopReason().equals("max_tokens")) {                 // truncated: never parse half an answer
                errors = List.of("reply was cut off at max_tokens");
                maxTokens *= 2;
            } else {
                try {
                    Map<String, Object> o = parseFlatObject(r.text());
                    errors = validate(o);
                    if (errors.isEmpty()) {
                        System.out.println("  attempt " + attempt + ": valid");
                        return Optional.of(new Triage((String) o.get("category"), (String) o.get("priority"),
                                (String) o.get("summary"), (Boolean) o.get("needs_human")));
                    }
                } catch (RuntimeException e) {
                    errors = List.of("not valid JSON: " + e.getMessage());
                }
            }
            System.out.println("  attempt " + attempt + ": " + String.join("; ", errors));
            // Feed the exact errors back so the next attempt can fix them
            prompt = prompt + "\nYour previous reply was rejected: " + String.join("; ", errors) + ". Return the corrected JSON only.";
        }
        return Optional.empty();
    }

    public static void main(String[] args) {
        FakeModel m = new FakeModel();
        m.add("T-1",
                new Reply("Sure! Here is the JSON:\n{\"category\":\"billing\",\"priority\":\"P2\"}", "end_turn"),
                new Reply("{\"category\":\"billing\",\"summary\":\"Charged twice for order ES-1042\"}", "end_turn"),
                new Reply("{\"category\":\"billing\",\"priority\":\"P2\",\"summary\":\"Charged twice for order ES-1042\",\"needs_human\":false}", "end_turn"));
        m.add("T-2",
                new Reply("{\"category\":\"shipping\",\"priority\":\"P1\",\"summary\":\"Parcel marked delivered but", "max_tokens"),
                new Reply("{\"category\":\"shipping\",\"priority\":\"P1\",\"summary\":\"Parcel marked delivered but not received\",\"needs_human\":true}", "end_turn"));
        m.add("T-3",
                new Reply("{\"category\":\"login\",\"priority\":\"urgent\",\"summary\":\"Cannot log in\",\"needs_human\":\"yes\"}", "end_turn"),
                new Reply("{\"category\":\"account\",\"priority\":\"urgent\",\"summary\":\"Cannot log in\",\"needs_human\":true}", "end_turn"),
                new Reply("{\"category\":\"account\",\"priority\":\"high\",\"summary\":\"Cannot log in\",\"needs_human\":true}", "end_turn"));

        for (String t : List.of("T-1", "T-2", "T-3")) {
            System.out.println(t + ":");
            Optional<Triage> result = triage(m, t);
            System.out.println("  => " + result.map(Object::toString).orElse("FALLBACK: send to the human triage queue"));
        }
    }
}
```

```output
T-1:
  attempt 1: not valid JSON: reply must start with '{' (found text before the JSON)
  attempt 2: missing field "priority"; missing field "needs_human"
  attempt 3: valid
  => Triage[category=billing, priority=P2, summary=Charged twice for order ES-1042, needsHuman=false]
T-2:
  attempt 1: reply was cut off at max_tokens
  attempt 2: valid
  => Triage[category=shipping, priority=P1, summary=Parcel marked delivered but not received, needsHuman=true]
T-3:
  attempt 1: category must be account, billing, other or shipping, got login; priority must be P1, P2 or P3, got urgent; needs_human must be a boolean
  attempt 2: priority must be P1, P2 or P3, got urgent
  attempt 3: priority must be P1, P2 or P3, got high
  => FALLBACK: send to the human triage queue
```

Output padho:

- T-1 attempt 1: "Sure! Here is the JSON:" se shuru, toh parser ne reject kiya. Humne JSON "dhoondh ke nikalne" ki koshish nahi ki; woh fragile hai (text mein do `{` ho toh?). Attempt 2 parse hua par `priority` aur `needs_human` missing. Har retry ke prompt mein pichhla exact error gaya ("Your previous reply was rejected: missing field ..."), toh attempt 3 sahi.
- T-2: `stop_reason` `max_tokens` tha, toh parse kiya hi nahi, aur retry pe `max_tokens` double kiya. Truncation ka ilaaj "dobara same request" nahi, "zyada jagah" ya "chhota output" hai.
- T-3: teen attempts mein bhi priority enum se bahar. Retry loop **bounded** hai, aur fallback (human triage queue) defined hai. Bina limit ka retry loop = bina limit ka bill.
- Har retry ek nayi paid call hai. Agar 10% requests ko retry chahiye toh cost ~10% badhti hai; schema mode is rate ko bahut kam karta hai, isliye pehle wahi use karo, validator safety net hai.

::: interview
"LLM se reliable JSON kaise loge? Production mein ek bhi galat JSON downstream service ko crash kar deta hai." Strong answer: "Pehle vendor ka JSON schema / strict structured output mode, `additionalProperties: false` aur enums ke saath, kyunki prompt-only JSON ki koi guarantee nahi. Phir bhi apna validator: schema ke bahar ke rules (lengths, cross-field) aur `stop_reason` check, kyunki `max_tokens` ya `refusal` pe output adhoora hoga. Validation fail ho toh exact error message ke saath ek-do retry, phir fallback jaise human queue. Parsed object ko ek typed record mein map karta hoon, raw string aage nahi jaata. Aur failure rate metric pe rakhta hoon: retries badhe toh prompt ya model change ka signal hai."
:::

## Errors, rate limits aur retries

### Kaunsi error retry karni hai

LLM APIs normal HTTP APIs ki tarah fail hote hain, bas zyada baar: GPU capacity limited hai, load spiky hai. Pehla sawaal hamesha: **retry karne se kuch badlega?**

| Status | Type | Retry? | Kyun |
|---|---|---|---|
| 400 | `invalid_request_error` | Nahi | Request hi galat hai (field, schema, context too long). Same request same error |
| 401 / 403 | `authentication_error` / `permission_error` | Nahi | Key ya permission theek karo; alert |
| 402 | `billing_error` | Nahi | Billing issue; alert |
| 404 | `not_found_error` | Nahi | Galat model id / resource |
| 413 | `request_too_large` | Nahi | Request chhoti karo |
| 429 | `rate_limit_error` | Haan, `retry-after` ke baad | Tumne limit cross ki; thoda ruk ke |
| 500 | `api_error` | Haan (agar `x-should-retry: false` na ho) | Server side transient |
| 504 | `timeout_error` | Haan | Transient |
| 529 | `overloaded_error` | Haan, backoff ke saath | Vendor overloaded; turant retry se aur load |
| Network error / timeout | - | Haan | Connection gaya; request shayad pahunchi bhi nahi |

Error body ka shape:

```json
{
  "type": "error",
  "error": { "type": "rate_limit_error", "message": "Number of request tokens has exceeded your per-minute rate limit." },
  "request_id": "req_01DEMO"
}
```

`request_id` hamesha log karo: vendor support ko yahi chahiye, aur tumhe apne logs mein ek failed call dhoondhne ke liye bhi.

### Rate limits: requests bhi, tokens bhi

LLM rate limits sirf requests per minute (RPM) mein nahi, **tokens per minute** mein bhi hote hain, aksar input aur output alag. Matlab 10 chhoti requests chal jaayengi par ek 150k-token request akeli limit kha sakti hai. Limits aam taur pe token bucket se lagte hain ([hld-20](#/topic/hld-20)): bucket continuously refill hota hai, toh "minute ke shuru mein sab bhejo" wala burst bhi 429 deta hai.

Response headers batate hain kitna bacha hai (`...-remaining`, `...-reset`). Achha client inhe padh ke **khud** dheema hota hai, 429 ka intezaar nahi karta: ek client-side token bucket ya concurrency limit (maan lo max 20 in-flight requests) lagao, aur zyada requests ko queue karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md F4, F5): Anthropic limits RPM, ITPM (input tokens/min) aur OTPM (output tokens/min) per model class hain, token bucket se (continuous refill). 429 pe `retry-after` (seconds) aa sakta hai, par spend-cap wale 429 pe kabhi nahi. Headers: `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` (reset RFC 3339 time). ITPM sirf **uncached** input ginta hai, toh prompt caching rate limit headroom bhi badhata hai. 500 pe `x-should-retry: false` ho toh retry mat karo. Error codes upar wali table jaise.
:::

### Backoff with full jitter

Retry ke teen rules:

1. **Exponential backoff**: har attempt pe wait double (1 s, 2 s, 4 s, ...) ek cap tak.
2. **Full jitter**: wait = random(0, ceiling). Bina jitter ke, ek outage ke baad hazaar clients *same* moment pe retry karte hain (thundering herd) aur vendor ko phir gira dete hain. Random wait unhe faila deta hai.
3. **`retry-after` mila toh wahi maano**: server ko pata hai kab capacity aayegi, tumhara guess nahi.

Aur do limits: **max attempts** (maan lo 5) aur **total deadline** (user 30 second se zyada wait nahi karega; batch job zyada wait kar sakta hai). Agla wait deadline cross kare toh abhi fail karo, sone ka fayda nahi. Neeche ek fake transport scripted responses deta hai aur ek manual clock sleep ko sirf "time aage badhao" banata hai, toh output deterministic hai. Jitter `new Random(42)` se.

```java run
import java.util.*;

public class Main {
    // What the transport returns: HTTP status, error type, retry-after seconds (or -1), x-should-retry header (or null)
    record Response(int status, String errorType, int retryAfterSec, String shouldRetry) {
        static Response ok() { return new Response(200, null, -1, null); }
        static Response err(int s, String t) { return new Response(s, t, -1, null); }
    }

    static class FakeClock {                       // manual clock: sleeping just moves time forward
        long nowMs = 0;
        void sleep(long ms) { nowMs += ms; }
    }

    static class FakeTransport {                    // scripted responses, one per call
        final Deque<Response> script;
        FakeTransport(Response... rs) { script = new ArrayDeque<>(List.of(rs)); }
        Response send() { return script.isEmpty() ? Response.ok() : script.poll(); }
    }

    static final int MAX_ATTEMPTS = 5;
    static final long BASE_MS = 1_000, CAP_MS = 16_000;

    static boolean retryable(Response r) {
        if ("false".equals(r.shouldRetry())) return false;     // the server says: do not retry this one
        return r.status() == 429 || r.status() >= 500;           // 429, 500, 504, 529 ...; never other 4xx
    }

    static String call(String name, FakeTransport t, FakeClock clock, Random rnd, long deadlineMs) {
        System.out.println(name + " (deadline " + deadlineMs + " ms)");
        long start = clock.nowMs;
        for (int attempt = 1; ; attempt++) {
            Response r = t.send();
            String at = String.format("  t=%6d ms attempt %d -> %d", clock.nowMs - start, attempt, r.status());
            if (r.status() == 200) { System.out.println(at + " OK"); return "success after " + attempt + " attempt(s)"; }
            if (!retryable(r)) { System.out.println(at + " " + r.errorType() + ", not retryable"); return "failed fast: " + r.errorType(); }
            if (attempt == MAX_ATTEMPTS) { System.out.println(at + " " + r.errorType()); return "gave up: max attempts"; }

            long wait;
            String why;
            if (r.retryAfterSec() >= 0) {                        // the server told us how long: obey it
                wait = r.retryAfterSec() * 1000L;
                why = "retry-after " + r.retryAfterSec() + " s";
            } else {                                             // full jitter: random in [0, min(cap, base * 2^(n-1))]
                long ceiling = Math.min(CAP_MS, BASE_MS << (attempt - 1));
                wait = (long) (rnd.nextDouble() * ceiling);
                why = "full jitter, ceiling " + ceiling + " ms";
            }
            if (clock.nowMs - start + wait > deadlineMs) {
                System.out.println(at + " " + r.errorType() + ", wait " + wait + " ms would pass the deadline");
                return "gave up: deadline";
            }
            System.out.println(at + " " + r.errorType() + ", wait " + wait + " ms (" + why + ")");
            clock.sleep(wait);
        }
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);                             // seeded, so the jitter is repeatable
        FakeClock clock = new FakeClock();

        System.out.println(call("A: overloaded, then rate limited, then OK",
                new FakeTransport(Response.err(529, "overloaded_error"),
                        new Response(429, "rate_limit_error", 3, null), Response.ok()), clock, rnd, 30_000));
        System.out.println(call("B: bad request",
                new FakeTransport(Response.err(400, "invalid_request_error")), clock, rnd, 30_000));
        System.out.println(call("C: 500 with x-should-retry: false",
                new FakeTransport(new Response(500, "api_error", -1, "false")), clock, rnd, 30_000));
        System.out.println(call("D: keeps failing",
                new FakeTransport(Response.err(529, "overloaded_error"), Response.err(529, "overloaded_error"),
                        Response.err(500, "api_error"), Response.err(529, "overloaded_error"),
                        Response.err(529, "overloaded_error")), clock, rnd, 30_000));
        System.out.println(call("E: long retry-after vs a short deadline",
                new FakeTransport(new Response(429, "rate_limit_error", 20, null)), clock, rnd, 10_000));
    }
}
```

```output
A: overloaded, then rate limited, then OK (deadline 30000 ms)
  t=     0 ms attempt 1 -> 529 overloaded_error, wait 727 ms (full jitter, ceiling 1000 ms)
  t=   727 ms attempt 2 -> 429 rate_limit_error, wait 3000 ms (retry-after 3 s)
  t=  3727 ms attempt 3 -> 200 OK
success after 3 attempt(s)
B: bad request (deadline 30000 ms)
  t=     0 ms attempt 1 -> 400 invalid_request_error, not retryable
failed fast: invalid_request_error
C: 500 with x-should-retry: false (deadline 30000 ms)
  t=     0 ms attempt 1 -> 500 api_error, not retryable
failed fast: api_error
D: keeps failing (deadline 30000 ms)
  t=     0 ms attempt 1 -> 529 overloaded_error, wait 683 ms (full jitter, ceiling 1000 ms)
  t=   683 ms attempt 2 -> 529 overloaded_error, wait 617 ms (full jitter, ceiling 2000 ms)
  t=  1300 ms attempt 3 -> 500 api_error, wait 1108 ms (full jitter, ceiling 4000 ms)
  t=  2408 ms attempt 4 -> 529 overloaded_error, wait 5324 ms (full jitter, ceiling 8000 ms)
  t=  7732 ms attempt 5 -> 529 overloaded_error
gave up: max attempts
E: long retry-after vs a short deadline (deadline 10000 ms)
  t=     0 ms attempt 1 -> 429 rate_limit_error, wait 20000 ms would pass the deadline
gave up: deadline
```

Kya dikha:

- A: 529 pe full jitter (ceiling 1,000 ms ke andar 727 ms), phir 429 pe `retry-after 3 s` maana (jitter nahi), teesri baar OK. Total 3.7 s.
- B aur C: 400 aur `x-should-retry: false` wala 500 **turant** fail. Inhe retry karna sirf paisa aur rate limit jalana hai.
- D: ceilings 1, 2, 4, 8 s, par actual waits random (683, 617, 1,108, 5,324 ms): yahi jitter hai. Paanchvi baar ke baad haar maani, total ~7.7 s. Jitter ki wajah se doosre clients ke retries alag moments pe padte.
- E: server ne 20 s ruko bola, deadline 10 s thi. Sone se kuch nahi milta, toh turant fail: caller fallback chala sakta hai (chhota model, cached jawab, "try again later").

```mermaid
flowchart TD
    R["response"] --> OK{"2xx?"}
    OK -->|yes| DONE["return"]
    OK -->|no| RT{"429, 5xx, 529 or network error?"}
    RT -->|no| FAIL["fail fast, log request_id"]
    RT -->|yes| SR{"x-should-retry false?"}
    SR -->|yes| FAIL
    SR -->|no| MA{"attempts left and wait fits the deadline?"}
    MA -->|no| GIVEUP["give up, fallback"]
    MA -->|yes| W["wait: retry-after, else full jitter"]
    W --> SEND["send again"]
```

### Retries ke side effects

LLM call khud retry karna aam taur pe safe hai: plain message request server pe kuch "change" nahi karta, bas ek aur bill. Khatra **tumhare** side effects mein hai:

- Response aane ke baad tumne email bheja, credits kaate, ticket close kiya, aur phir code ne "timeout" samajh ke poora flow retry kiya → do emails. In actions ko idempotency key se protect karo ([hld-17](#/topic/hld-17)): `conversationId + turn` jaisi key pe "already done?" check.
- Tool calling mein model ne `refund_order` maanga ([aie-11](#/topic/aie-11)): tool execution ko idempotent banao, LLM retry se tool dobara na chale.
- **Retry amplification**: tumhara service har call ko 3 attempts tak deta hai, uske upar API gateway 3 attempts, uske upar client 3 attempts: ek user request = 27 LLM calls jab vendor pehle se overloaded hai. Retry sirf ek layer pe, retry budget (maan lo total traffic ka max 10% retries), aur lagatar failures pe circuit breaker ([hld-21](#/topic/hld-21)).

::: interview
"Tumhari service ko LLM API se 429 aur 529 mil rahe hain. Kya karoge?" Strong answer: "Pehle dono ko alag samjho: 429 matlab maine apni limit cross ki, 529 matlab vendor overloaded hai. Dono retryable hain, par bounded: exponential backoff with full jitter, `retry-after` ho toh wahi, max attempts aur ek total deadline jo user-facing path pe chhoti ho. 400 jaisi errors kabhi retry nahi. 429 ka asli ilaaj retry nahi, client-side rate limiting hai: rate-limit headers padh ke ek token bucket aur concurrency limit, aur traffic ko priority queues mein, taaki background jobs user traffic ko starve na karein. Offline kaam batch API pe bhejta hoon. Prompt caching se uncached input tokens kam hote hain, jo input-token limit mein headroom deta hai. Lagatar 529 pe circuit breaker aur fallback model. Aur side effects idempotent, taaki retry se double action na ho."
:::

## Tokens aur cost

### `usage` se bill

Har response ke `usage` mein bill ke saare numbers hain. Anthropic ke chaar fields ka relation yaad rakho:

```text
total input tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens
```

`input_tokens` sirf woh hissa hai jo last cache breakpoint ke **baad** aaya (uncached). Agar tum sirf `input_tokens` ko "input" maan ke dashboards banaoge toh caching on hote hi input achanak gayab dikhega. Cost formula:

```text
cost = input_tokens x input_price
     + cache_creation_input_tokens x input_price x write_multiplier
     + cache_read_input_tokens x input_price x read_multiplier
     + output_tokens x output_price
```

Reasoning models pe thinking tokens **output** mein bill hote hain, aur output aam taur pe input se kaafi mehenga hai. Neeche ek calculator hai, illustrative prices ke saath, plus ek monthly projection aur ek pre-flight context check.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices, see the note box for current ones (USD per million tokens)
    static final BigDecimal IN = new BigDecimal("3.00"), OUT = new BigDecimal("15.00");
    static final BigDecimal CACHE_WRITE = new BigDecimal("1.25"), CACHE_READ = new BigDecimal("0.10"); // x base input
    static final BigDecimal BATCH = new BigDecimal("0.50");                                             // x everything
    static final BigDecimal M = new BigDecimal(1_000_000);

    // Same field names as the Messages API usage object
    record Usage(long inputTokens, long cacheCreationInputTokens, long cacheReadInputTokens, long outputTokens) {
        long totalInput() { return inputTokens + cacheCreationInputTokens + cacheReadInputTokens; }
    }

    static BigDecimal cost(Usage u, boolean batch) {
        BigDecimal c = IN.multiply(BigDecimal.valueOf(u.inputTokens()))
                .add(IN.multiply(CACHE_WRITE).multiply(BigDecimal.valueOf(u.cacheCreationInputTokens())))
                .add(IN.multiply(CACHE_READ).multiply(BigDecimal.valueOf(u.cacheReadInputTokens())))
                .add(OUT.multiply(BigDecimal.valueOf(u.outputTokens())))
                .divide(M, 10, RoundingMode.HALF_UP);
        return batch ? c.multiply(BATCH) : c;
    }

    static String usd(BigDecimal d) { return "$" + d.setScale(5, RoundingMode.HALF_UP); }

    // Pre-flight: input + max_tokens must fit in the context window
    static void preflight(String name, long chars, long countedTokens, long maxTokens, long window) {
        long estimate = chars / 4;                          // the "1 token ~ 4 chars of English" rule of thumb
        System.out.printf("%-22s chars/4=%7d -> %s | counted=%7d -> %s%n", name, estimate,
                estimate + maxTokens <= window ? "fits" : "TOO BIG",
                countedTokens, countedTokens + maxTokens <= window ? "fits" : "TOO BIG");
    }

    public static void main(String[] args) {
        Map<String, Usage> calls = new LinkedHashMap<>();
        calls.put("plain chat turn", new Usage(1_200, 0, 0, 350));
        calls.put("docs, first call", new Usage(150, 20_000, 0, 400));    // writes the cache
        calls.put("docs, next call", new Usage(180, 0, 20_000, 380));     // reads the cache
        calls.put("reasoning call", new Usage(900, 0, 0, 2_400));         // thinking is billed as output

        for (var e : calls.entrySet()) {
            Usage u = e.getValue();
            System.out.printf("%-17s total input %6d (uncached %5d, write %6d, read %6d), output %5d -> %s%n",
                    e.getKey(), u.totalInput(), u.inputTokens(), u.cacheCreationInputTokens(),
                    u.cacheReadInputTokens(), u.outputTokens(), usd(cost(u, false)));
        }
        Usage docsNoCache = new Usage(20_180, 0, 0, 380);
        System.out.println("docs call with no caching at all      -> " + usd(cost(docsNoCache, false)));
        System.out.println("plain chat turn through the batch API -> " + usd(cost(calls.get("plain chat turn"), true)));

        // Monthly projection: 50,000 "docs, next call" requests a day for 30 days
        BigDecimal perDay = cost(calls.get("docs, next call"), false).multiply(BigDecimal.valueOf(50_000));
        BigDecimal perDayNoCache = cost(docsNoCache, false).multiply(BigDecimal.valueOf(50_000));
        System.out.println("30 days x 50k/day, cached    : $" + perDay.multiply(BigDecimal.valueOf(30)).setScale(2, RoundingMode.HALF_UP));
        System.out.println("30 days x 50k/day, no caching: $" + perDayNoCache.multiply(BigDecimal.valueOf(30)).setScale(2, RoundingMode.HALF_UP));

        System.out.println();
        long window = 200_000, maxTokens = 16_000;           // illustrative window
        // counted = what the token-counting endpoint returned (canned numbers for this demo)
        preflight("English support FAQ", 520_000, 128_000, maxTokens, window);
        preflight("Java source files", 680_000, 196_000, maxTokens, window);
        preflight("JSON logs", 600_000, 231_000, maxTokens, window);
    }
}
```

```output
plain chat turn   total input   1200 (uncached  1200, write      0, read      0), output   350 -> $0.00885
docs, first call  total input  20150 (uncached   150, write  20000, read      0), output   400 -> $0.08145
docs, next call   total input  20180 (uncached   180, write      0, read  20000), output   380 -> $0.01224
reasoning call    total input    900 (uncached   900, write      0, read      0), output  2400 -> $0.03870
docs call with no caching at all      -> $0.06624
plain chat turn through the batch API -> $0.00443
30 days x 50k/day, cached    : $18360.00
30 days x 50k/day, no caching: $99360.00

English support FAQ    chars/4= 130000 -> fits | counted= 128000 -> fits
Java source files      chars/4= 170000 -> fits | counted= 196000 -> TOO BIG
JSON logs              chars/4= 150000 -> fits | counted= 231000 -> TOO BIG
```

Output padho:

- "docs, first call": 20,000 tokens ka document cache mein likha, toh pehli call *mehengi* ($0.08145, bina caching ke $0.06624 se bhi zyada, kyunki write 1.25x hai). Agli call jo cache padhti hai: $0.01224. Caching tab fayda deta hai jab same prefix TTL ke andar kai baar padha jaaye.
- 50k requests/day ke 30 din: cache-hit path pe $18,360, bina caching ke $99,360. Assumption: cache hamesha warm hai. Asli mein kuch requests write karengi; [aie-07](#/topic/aie-07) mein hit rate ke saath hisaab.
- "reasoning call" ka input chhota hai par 2,400 output tokens (thinking samet) ki wajah se plain chat turn se 4x se zyada mehenga.
- Batch API pe same request aadhe daam pe ($0.00443), bas jawab turant nahi aata.

### Pehle se token count: chars/4 kab dhoka deta hai

Request bhejne se pehle jaanna zaroori hai ki woh context window mein fit hogi ya nahi, aur user ka "monthly token budget" kitna khayegi. Do tareeke:

1. **Heuristic**: English mein lagbhag 4 characters = 1 token. Sasta, offline, par sirf English prose ke liye theek. Code (symbols, indentation, camelCase), JSON, logs, numbers, aur non-English text kaafi zyada tokens lete hain ([aie-01](#/topic/aie-01)). Demo ke last teen lines: English FAQ ke liye estimate (130k) aur count (128k) paas hain; Java files aur JSON logs pe heuristic ne "fits" bola jabki asli count window cross kar raha tha.
2. **Token-counting endpoint**: wahi request (system, tools, images, PDFs samet) count endpoint ko bhejo, exact `input_tokens` milta hai. Ek extra call hai, toh har request pe nahi: bade/unknown inputs pe (user ne file upload ki), ya heuristic "border" pe ho tab.

Practical rule: heuristic ko **conservative** rakho (maan lo chars/3), border cases pe count karo, aur `model_context_window_exceeded` / 400 ko gracefully handle karo (input trim karke dobara, ya user ko "file badi hai").

::: note
**Current as of Dec 2026** (docs/ai-facts.md B5, B6, B7, B8, F6, F7): Anthropic koi tokenizer library publish nahi karta; count ke liye `POST /v1/messages/count_tokens` (message jaise inputs, `input_tokens` lautata hai). Naye tokenizer (Claude Opus 4.7 se) pe 1M tokens lagbhag 555k English words hain, pehle ke models pe ~750k: **same text ab zyada tokens**, toh model badalne pe budgets dobara napo. OpenAI ka rule of thumb: 1 token ≈ 4 characters ≈ 3/4 word (English). Languages ke beech same text ka token count 15x tak alag ho sakta hai (Petrov et al., NeurIPS 2023); hamare ek sentence ke measurement mein romanised Hinglish ne English se zyada tokens liye. OpenAI `usage` mein `input_tokens_details.cached_tokens`, `cache_write_tokens` aur `output_tokens_details.reasoning_tokens` hain.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, G1, G2, G3, G4, F10): Demo ke prices illustrative hain. Ek asli example: `claude-sonnet-5-5` $2 input / $10 output per million tokens, aur us model pe cache read 0.05x, 5-minute cache write 1.25x (1-hour write 2x). "docs, next call" (180 uncached + 20,000 cache read + 380 output) = 180×2 + 20,000×2×0.05 + 380×10 = 6,160 per million = **$0.00616**. Is family pe minimum cacheable prompt 512 tokens; chhota prompt chupchaap cache nahi hota (dono cache fields 0). Cache writes ab teeno bade vendors pe extra hain: OpenAI GPT-5.6+ pe 1.25x (30m) ya 2.5x (12h), aur Gemini 4 pe 12 Jan 2027 se 1.25x; "caching ke writes free hain" wali purani baat out of date hai. Message Batches: 50% off, max 100,000 requests ya 256 MB per batch, zyaadatar 1 ghante mein, 24 ghante pe expire, results 29 din. OpenAI aur Gemini batch bhi 50% off.
:::

## Timeouts, cancellation aur logging

### Teen timeouts, ek nahi

Normal REST call pe ek timeout kaafi hai. LLM stream pe teen chahiye, kyunki "slow" ke teen alag matlab hain:

| Timeout | Kya pakadta hai | Typical soch |
|---|---|---|
| Connect | DNS/TCP/TLS hi nahi hua | Kuch seconds |
| **First token** | Connection hai, `message_start` bhi aaya, par text nahi aa raha (overloaded queue, lamba thinking) | Reasoning models pe zyada rakho |
| **Idle** (events ke beech) | Stream beech mein atak gayi: na delta, na ping | `ping` events idle timer reset karte hain, text timer nahi |
| Total deadline | Poora jawab kab tak chahiye | User-facing chhota, batch lamba |

Non-streaming call pe sirf ek "read timeout" hota hai jo poore generation tak chalta hai: 2,000 output tokens wale jawab ke liye woh bahut lamba rakhna padta hai, aur beech ke load balancers lamba idle connection kaat dete hain. Lambe outputs ke liye streaming isliye bhi better hai.

Neeche ek virtual clock pe chaar scripted streams hain: healthy, beech mein atki, sirf pings (text kabhi nahi), aur user ne page chhod diya.

```java run
import java.util.*;

public class Main {
    record Ev(long atMs, String kind, String text) {}       // kind: start, ping, delta, stop

    static final long FIRST_TOKEN_TIMEOUT = 15_000;         // no text at all after this: give up
    static final long IDLE_TIMEOUT = 10_000;                // no bytes (not even a ping) for this long: dead stream
    static final long TOTAL_DEADLINE = 60_000;              // the whole answer must finish by then

    // Replays a scripted stream on a virtual clock and applies the three timers + a user cancel.
    static void watch(String name, List<Ev> stream, long userCancelAt) {
        long lastByteAt = 0, firstTextAt = -1;
        StringBuilder text = new StringBuilder();
        String outcome = null;
        long endAt = 0;
        for (Ev e : stream) {
            long idleAt = lastByteAt + IDLE_TIMEOUT;
            long firstAt = firstTextAt < 0 ? FIRST_TOKEN_TIMEOUT : Long.MAX_VALUE;
            long fireAt = Math.min(Math.min(idleAt, firstAt), Math.min(TOTAL_DEADLINE, userCancelAt));
            if (fireAt < e.atMs()) {                         // a timer fires before this event arrives
                endAt = fireAt;
                outcome = fireAt == userCancelAt ? "user left the page: cancel (close the connection)"
                        : fireAt == firstAt ? "first-token timeout: cancel and retry"
                        : fireAt == idleAt ? "idle timeout: stream is stuck, cancel and retry"
                        : "total deadline: cancel, show what we have";
                break;
            }
            lastByteAt = e.atMs();
            if (e.kind().equals("delta")) {
                if (firstTextAt < 0) firstTextAt = e.atMs();
                text.append(e.text());
            }
            if (e.kind().equals("stop")) { endAt = e.atMs(); outcome = "completed"; break; }
        }
        System.out.println(name);
        System.out.println("  t=" + endAt + " ms: " + outcome);
        System.out.println("  TTFT    : " + (firstTextAt < 0 ? "none" : firstTextAt + " ms"));
        System.out.println("  text    : \"" + text + "\"");
    }

    static List<Ev> evs(Object... parts) {                  // helper: (at, kind, text) triples
        List<Ev> out = new ArrayList<>();
        for (int i = 0; i < parts.length; i += 3) out.add(new Ev((Integer) parts[i], (String) parts[i + 1], (String) parts[i + 2]));
        return out;
    }

    public static void main(String[] args) {
        long never = Long.MAX_VALUE;
        watch("A: healthy stream", evs(
                400, "start", "", 900, "ping", "", 1_200, "delta", "Order ES-1042 ",
                1_500, "delta", "ships today ", 1_800, "delta", "from Pune.", 1_950, "stop", ""), never);
        watch("B: stalls in the middle", evs(
                500, "start", "", 1_100, "delta", "Step 1: open ", 1_400, "delta", "Settings, ",
                31_000, "delta", "then ...", 31_200, "stop", ""), never);
        watch("C: pings but never any text", evs(
                500, "start", "", 5_500, "ping", "", 10_500, "ping", "", 15_500, "ping", "",
                20_500, "ping", "", 25_000, "delta", "late", 25_100, "stop", ""), never);
        watch("D: user navigates away", evs(
                300, "start", "", 800, "delta", "Here is a long ", 1_600, "delta", "essay about ",
                2_400, "delta", "refund rules ", 3_200, "delta", "and more ...", 9_000, "stop", ""), 2_500);
    }
}
```

```output
A: healthy stream
  t=1950 ms: completed
  TTFT    : 1200 ms
  text    : "Order ES-1042 ships today from Pune."
B: stalls in the middle
  t=11400 ms: idle timeout: stream is stuck, cancel and retry
  TTFT    : 1100 ms
  text    : "Step 1: open Settings, "
C: pings but never any text
  t=15000 ms: first-token timeout: cancel and retry
  TTFT    : none
  text    : ""
D: user navigates away
  t=2500 ms: user left the page: cancel (close the connection)
  TTFT    : 800 ms
  text    : "Here is a long essay about refund rules "
```

- A: TTFT 1,200 ms (pehla text delta), poora 1,950 ms pe.
- B: 1,400 ms ke baad kuch nahi aaya; idle timer (10 s) 11,400 ms pe fire hua. Asli stream 31 s pe wapas aati, par user tab tak chala jaata. Cancel + retry better.
- C: pings har 5 s aa rahe the, toh idle timer kabhi fire nahi hua (connection zinda hai). Par text 15 s tak nahi aaya, toh first-token timeout ne pakda. Sirf idle timeout hota toh ye request 25 s latki rehti.
- D: user 2,500 ms pe chala gaya. Tab tak ka text mil chuka tha; aage ka generation rokne ke liye **connection close** karo. Generation jitna jaldi ruke, utne kam output tokens bante hain (already generate hue tokens ka bill kaise lagta hai, vendor docs mein dekho).

### Cancellation Java mein

`java.net.http.HttpClient` pe streaming body `BodyHandlers.ofInputStream()` ya `ofLines()` se padho; beech mein ruk na ho toh stream `close()` karo, jo underlying connection band kar deta hai. Spring WebFlux / Reactor mein subscription cancel karo. Browser side pe `AbortController`. Teeno jagah ek hi rule: **user gaya toh upstream bhi band**, warna tum aise jawab ke paise de rahe ho jo koi padhega nahi.

### Har call pe kya log karna hai

LLM calls ka observability normal HTTP calls se zyada maangta hai ([hld-22](#/topic/hld-22), aur LLM tracing [aie-19](#/topic/aie-19) mein):

- Response `id` aur error body ka `request_id`.
- Model, prompt/template version ([aie-06](#/topic/aie-06)), feature name, tenant/user id (PII nahi).
- `usage` ke saare fields aur computed cost.
- Latency: TTFT, total, output tokens/sec.
- `stop_reason`, retry count, final outcome (ok, fallback, failed).
- Prompt aur response text? Debugging ke liye kaam ka, par privacy aur retention policy ke saath: PII redact karo, access limited rakho ([aie-18](#/topic/aie-18)).

## Java mein: SDK aur plain HttpClient

### Official SDK

Production mein vendor ka official Java SDK use karo: retries, timeouts, streaming parser, typed models aur auth sab built-in. Shape kuch aisa hai (sketch: API shape as of Dec 2026, exact method names SDK docs mein check karo):

```java nocheck
// Sketch only: com.anthropic:anthropic-java 3.x. Check the SDK docs for exact names.
AnthropicClient client = AnthropicOkHttpClient.fromEnv();        // reads the API key from the environment

MessageCreateParams params = MessageCreateParams.builder()
        .model(config.modelId())                                 // from config, not hard-coded
        .maxTokens(1024)
        .system("You are the support assistant for ExampleShop.")
        .addUserMessage("Where is my order ES-1042?")
        .build();

Message reply = client.messages().create(params);
reply.content().stream()
        .flatMap(block -> block.text().stream())                 // keep text blocks only
        .forEach(text -> System.out.println(text.text()));
log.info("id={} stop={} usage={}", reply.id(), reply.stopReason(), reply.usage());

// Streaming: the SDK parses SSE for you; you still handle stop reason, usage and errors.
try (StreamResponse<RawMessageStreamEvent> stream = client.messages().createStreaming(params)) {
    stream.stream().forEach(event -> relayToBrowser(event));
}
```

Spring AI aur LangChain4j isi ke upar ek abstraction dete hain (`ChatClient` waghera); woh comparison [aie-21](#/topic/aie-21) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md J6, J7, F11): `com.anthropic:anthropic-java` 3.22.0 (3.0.0 pehla major tha jo API `2026-10-21` pe chalta hai), `com.openai:openai-java` 5.6.0, dono Apache-2.0. Versions jaldi badalte hain: Maven Central pe latest dekho.
:::

### Plain `HttpClient`: SDK ke neeche kya hai

SDK ke andar kya hota hai, ye samajhna interview ke liye zaroori hai, aur kabhi SDK na ho (naya vendor, internal gateway) tab kaam aata hai. JDK ka `HttpClient` kaafi hai:

```java nocheck
// Sketch only: a raw Messages API call with the JDK HttpClient (no SDK).
HttpClient http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(5))                   // connect timeout
        .build();

String body = mapper.writeValueAsString(request);                // Jackson: never build JSON by string concat
HttpRequest req = HttpRequest.newBuilder(URI.create("https://api.anthropic.com/v1/messages"))
        .timeout(Duration.ofSeconds(60))                         // the response (headers) must start in time
        .header("Authorization", "Bearer " + apiKey)             // from a secret store, never from code
        .header("anthropic-version", "2026-10-21")
        .header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body))
        .build();

// Streaming: read lines as they arrive and feed them to an incremental SSE parser.
HttpResponse<Stream<String>> resp = http.send(req, HttpResponse.BodyHandlers.ofLines());
if (resp.statusCode() != 200) throw toApiException(resp);       // 429/5xx -> retry policy above
try (Stream<String> lines = resp.body()) {                      // close() = cancel the upstream stream
    lines.forEach(line -> sseParser.feed(line + "\n"));
}
```

Is sketch ke baad bhi poori list baaki hai: retry policy, `retry-after` parsing, idle aur first-token timers, request id logging, usage accounting. Isi liye production mein SDK + ek patli wrapper class.

### Apna `LlmClient` interface rakho

Business code ko vendor SDK se seedha mat jodo. Ek chhota interface rakho, jaise `LlmClient.complete(LlmRequest) -> LlmResult` (text, stopReason, usage, requestId). Fayde: tests mein fake model (is chapter ke har demo ki tarah), vendor ya model badalna ek adapter ka kaam, aur retries / logging / cost accounting ek jagah. Ye wahi ports-and-adapters soch hai jo LLD mein padhi thi.

### Batch APIs: offline kaam aadhe daam pe

Har kaam real-time nahi hota: raat ko 2 lakh purane tickets classify karna, catalogue ke descriptions rewrite karna, eval set chalana. Batch API mein tum bahut saari requests ek file/list mein bhejte ho, vendor apni capacity ke hisaab se process karta hai (minutes se ghante), aur tum results baad mein uthate ho. Discount bada hai aur tumhari real-time rate limits pe asar nahi. Har request ko ek `custom_id` do taaki result apni row se jod sako, aur failed items ko retry karo. User-facing path pe batch nahi.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: `content[0].text`

Code `response.content[0].text` padhta hai. Model badla, reasoning on hua. Kya hoga?

**Answer**: Pehla block ab `thinking` ho sakta hai (ya tool call pe `tool_use`), toh text ki jagah null/exception ya galat cheez. Hamesha blocks ko type se filter karo aur saare `text` blocks jodo.

### Trap 2: usage jodna

Streaming mein har `message_delta` ka `usage.output_tokens` total mein jod diya. Dashboard pe kya dikhega?

**Answer**: Output tokens (aur cost) zyada dikhenge, kyunki `message_delta` ke counts **cumulative** hain. Last value lo, jodo mat. Aur `message_start` ka input usage alag se lo.

### Trap 3: 200 OK matlab success?

Streaming request pe HTTP 200 aaya, code ne response "successful" mark kiya aur jo text aaya save kar liya. Kya galat ho sakta hai?

**Answer**: Stream ke beech `error` event (jaise overloaded) aa sakta hai, ya connection toot sakta hai. Success tabhi jab `message_stop` mile aur `stop_reason` expected ho. Warna partial text ko adhoora mark karo.

### Trap 4: `max_tokens` aur JSON

Extraction ke liye `max_tokens: 200` rakha, schema mode on hai. Kabhi-kabhi parse error aata hai. Schema mode toh guarantee deta hai na?

**Answer**: Guarantee tab hai jab model poora jawab likhe. `stop_reason: max_tokens` pe output beech mein kata hai, toh JSON adhoora. `stop_reason` pehle check karo, `max_tokens` output ke size ke hisaab se rakho, aur truncation pe badi limit se retry.

### Trap 5: sab kuch retry

Ek generic retry wrapper har non-200 pe 3 baar retry karta hai. Context bahut lamba tha, 400 aaya. Kya hoga?

**Answer**: Teen extra calls, teeno same 400, bas latency aur logs badhe (aur kuch errors pe bill/rate limit bhi). 4xx (429 chhod ke) retry mat karo; context-too-long ka ilaaj input chhota karna hai. Aur `retry-after` aur `x-should-retry` headers maano.

### Trap 6: chars/4 pe budget

Code review tool ne PR ka diff chars/4 se gina, "fits" bola, request bheji, 400 aaya. Kyun?

**Answer**: Code aur JSON mein symbols, indentation aur identifiers ki wajah se chars-per-token 4 se kaafi kam hota hai, toh asli tokens estimate se zyada. Bade ya non-prose inputs ke liye count-tokens endpoint, ya conservative heuristic + graceful handling. Model (tokenizer) badalne pe numbers dobara napo.

### Trap 7: retry har layer pe

Mobile app, API gateway aur backend service, teeno har call ko 3 attempts tak dete hain (pehli try samet). Vendor 5 minute ke liye overloaded hua. Kya hoga?

**Answer**: Ek user action = 3 × 3 × 3 = 27 tak LLM calls, sab overloaded vendor pe: retry storm, aur jab vendor recover kare tab bhi tumhara backlog use phir gira de. Retry sirf ek layer (LLM ke sabse paas wali) pe, jitter ke saath, retry budget aur circuit breaker ke saath.

### Trap 8: API key frontend mein

"Latency kam karne ke liye" React app seedha LLM API call karta hai, key environment variable se bundle mein. Kya hoga?

**Answer**: Bundle public hai, key public hai: koi bhi use nikaal ke tumhare bill pe model chala sakta hai, aur tum per-user limits, logging, prompt protection kuch nahi laga sakte. LLM calls hamesha backend se; browser tumhare backend ko call kare (apne auth ke saath), backend stream relay kare.

## Quick recap

- Request: `model`, `max_tokens` (output ki upper limit), top-level `system`, `messages` (user/assistant, content = string ya typed blocks), optional `stream`, `stop_sequences`, `output_config`, `tools`. Version header pin karo.
- Response: `content` blocks ki list (type se filter karo), `stop_reason` (har baar check), `usage` (har baar log).
- API **stateless** hai: app history ka owner hai aur har turn pe bhejta hai. Input tokens turns ke saath badhte hain; stable prefix + prompt caching se read sasta, write thoda mehenga. Server-side threads sirf optimisation, replay ke saath.
- Streaming = SSE: `event`/`data` lines, blank line pe dispatch, comments ignore, chunks lines se align nahi hote (buffer). Sequence: `message_start` → block start/delta/stop → `message_delta` (cumulative usage) → `message_stop`; `ping` kabhi bhi, `error` 200 ke baad bhi.
- Structured output: schema/strict mode > JSON mode > "reply in JSON". Phir bhi validate (stop reason, schema ke bahar ke rules), error feed karke bounded retry, phir fallback.
- Retry sirf 429, 5xx, 529, network errors; 4xx kabhi nahi; `x-should-retry: false` maano. Exponential backoff + full jitter, `retry-after` pehle, max attempts + total deadline. Retry ek hi layer pe.
- Rate limits requests **aur** tokens per minute mein; client-side token bucket + concurrency limit; batch API offline kaam ke liye.
- Cost = uncached input + cache writes (x multiplier) + cache reads (x chhota multiplier) + output; thinking output mein bill. Total input = read + creation + input_tokens.
- chars/4 sirf English prose ke liye; code/JSON/non-English pe count endpoint ya conservative estimate.
- Timeouts: connect, first token, idle, total. User gaya toh upstream connection close. Key kabhi browser mein nahi. Apna `LlmClient` interface, SDK uske peeche.

::: card
@q LLM API "stateless" hai, iska kya matlab hai aur chat app pe kya asar?
@a Model ko pichhli requests yaad nahi rehtin; har call mein jo bheja wahi uska poora context hai. Chat app har turn pe system prompt + poori history + naya message bhejta hai, aur history DB mein app hi rakhta hai. Asar: input tokens har turn badhte hain, toh cost aur latency badhte hain, aur lambi chat pe context window bhar sakti hai. Isliye caching, summarising aur trimming chahiye.
:::

::: card
@q Anthropic Messages API request ke required fields kya hain, aur `system` kahan jaata hai?
@a Required: `model`, `max_tokens`, `messages`. `system` ek top-level field hai (string ya text blocks), messages ke andar ka role nahi; messages mein `user` aur `assistant` turns hote hain. Content plain string ya typed blocks (text, image, document, tool_use, tool_result ...) ki list ho sakta hai. Recent models pe beech mein `system` role wala message bhi jod sakte ho.
:::

::: card
@q `max_tokens` kya control karta hai?
@a Output ki upper limit, target length nahi. Model is limit tak pahunche toh beech mein kat jaata hai aur `stop_reason` `max_tokens` aata hai. Reasoning models pe thinking tokens bhi isi limit mein aate hain. Input + `max_tokens` context window mein fit hona chahiye, isliye bahut bada `max_tokens` bhi kabhi problem banta hai.
:::

::: card
@q `stop_reason` ki important values aur har ek pe code kya kare?
@a `end_turn` normal. `max_tokens` = output adhoora: JSON parse mat karo, badi limit se retry ya continue. `stop_sequence` = tumhari stop string mili. `tool_use` = tool chalao aur result bhejo. `pause_turn` = response wapas bhejo taaki continue ho. `refusal` = output use mat karo, user ko saaf message. `model_context_window_exceeded` = context chhota karo, same retry bekaar.
:::

::: card
@q Response ka `content[0].text` padhna kyun galat hai?
@a `content` typed blocks ki list hai. Reasoning on ho toh pehla block `thinking` ho sakta hai, tool call pe `tool_use`, aur text kai blocks mein bata ho sakta hai. Type se filter karke saare text blocks jodo. Warna model ya setting badalte hi code toot-ta hai.
:::

::: card
@q 10-turn chat mein input tokens kaise badhte hain, aur prompt caching kya badalta hai?
@a Turn n pe system + pichhle n-1 turns + naya message jaata hai, toh har turn input badhta hai aur poori chat ka total input lagbhag turns ke square jaisa badhta hai. Caching mein stable prefix (system, tools, purane turns) cache se padha jaata hai jo base input ka chhota hissa costs karta hai, aur naya hissa cache mein likha jaata hai jo thoda mehenga hai. Prefix byte-for-byte same hona chahiye, warna miss.
:::

::: card
@q SSE format ke rules kya hain jo parser ko pata hone chahiye?
@a Lines `field: value` hain: `event`, `data`, `id`, `retry`. `:` se shuru line comment hai. Blank line pe event dispatch hota hai, aur us event ki saari `data` lines `\n` se judti hain. `event` na ho toh naam `message`. Line endings `\n`/`\r\n`/`\r`. Aur network chunks lines se align nahi hote, toh buffer karke sirf poori lines parse karo.
:::

::: card
@q Messages API streaming ka event order kya hai?
@a `message_start` (khaali content, input usage) → har content block ke liye `content_block_start`, kai `content_block_delta` (text ke liye `text_delta`, tool input ke liye `input_json_delta` ka `partial_json`), `content_block_stop` → `message_delta` (stop_reason aur cumulative usage) → `message_stop`. `ping` kabhi bhi aa sakta hai, aur `error` event stream ke beech mein bhi.
:::

::: card
@q Streaming mein usage ka hisaab kaise rakhoge?
@a Input tokens `message_start` ke usage se, output tokens `message_delta` ke usage se. `message_delta` ke counts cumulative hain, toh last value lo, jodo mat; jodoge toh bill kai guna dikhega. Stream poori ho tab final usage log karo, aur error pe jitna aaya utna "partial" mark karo.
:::

::: card
@q Streaming request pe HTTP 200 aaya. Kya request successful hai?
@a Zaroori nahi. Headers ke baad stream ke beech mein `error` event (jaise overloaded) aa sakta hai, ya connection toot sakta hai. Success tabhi maano jab `message_stop` aaye aur `stop_reason` expected ho. Partial text ko complete maan ke save mat karo; UI pe "interrupted" dikhao ya backend mein retry karo.
:::

::: card
@q Browser tak LLM streaming ka architecture kya hoga?
@a Browser apne backend ko call karta hai (`fetch` + ReadableStream, kyunki POST aur auth header chahiye; `EventSource` sirf GET hai). Backend vendor ko `stream: true` ke saath call karta hai, incremental SSE parser se deltas nikaal ke apne simple events (`delta`, `done`, `error`) browser ko flush karta hai, aur end mein text + usage save karta hai. API key sirf backend pe. User tab band kare toh backend upstream connection close kare.
:::

::: card
@q LLM se reliable JSON lene ke tareeke, kamzor se mazboot?
@a Prompt mein "reply in JSON": koi guarantee nahi. JSON mode: valid JSON, par schema nahi. JSON schema / strict structured output: output schema subset follow karta hai. Tool-based extraction: output ko ek tool ke input schema ki tarah define karo, strict mode mein arguments valid. Kisi bhi case mein apna validator aur bounded retry rakho.
:::

::: card
@q Structured output mode on hai, phir bhi validate kyun karna?
@a `max_tokens` ya `refusal` pe output adhoora ya alag hoga. Schema subset mein har rule nahi aata (lengths, cross-field rules). Model, prompt ya vendor badalne pe validator hi tumhara stable contract hai. Aur schema-valid matlab sahi nahi; correctness evals se napi jaati hai. Pattern: parse → validate → exact error ke saath bounded retry → fallback.
:::

::: card
@q Kaunsi LLM API errors retry karoge aur kaunsi nahi?
@a Retry: 429 (rate limit, `retry-after` ke baad), 500, 504, 529 overloaded, aur network errors/timeouts. Kabhi nahi: 400 invalid request (context too long samet), 401/403, 402 billing, 404, 413. 500 pe bhi `x-should-retry: false` ho toh nahi. Har failure pe error body ka `request_id` log karo.
:::

::: card
@q Exponential backoff with full jitter kya hai aur jitter kyun?
@a Har attempt pe wait ki ceiling double hoti hai (1, 2, 4, 8 s, ek cap tak), aur actual wait random(0, ceiling) hota hai. Jitter ke bina outage ke baad saare clients ek hi moment pe retry karte hain aur vendor ko phir gira dete hain (thundering herd). Server `retry-after` de toh wahi maano. Saath mein max attempts aur ek total deadline, aur agla wait deadline cross kare toh abhi fail karo.
:::

::: card
@q LLM rate limits normal API rate limits se kaise alag hain?
@a Requests per minute ke saath tokens per minute bhi, aksar input aur output alag, toh ek badi request akeli limit kha sakti hai. Token bucket se lagte hain, toh bursts bhi 429 dete hain. Client ko rate-limit headers padh ke khud dheema hona chahiye: client-side token bucket, concurrency limit, priority queues, aur offline kaam batch API pe. Caching uncached input kam karke headroom badhata hai.
:::

::: card
@q Ek LLM request ka cost `usage` se kaise nikaaloge?
@a Uncached `input_tokens` × input price + `cache_creation_input_tokens` × input price × write multiplier + `cache_read_input_tokens` × input price × read multiplier + `output_tokens` × output price. Total input = cache read + cache creation + input_tokens. Thinking tokens output mein bill hote hain. Batch API pe discount. Har call ka cost feature aur tenant ke saath log karo.
:::

::: card
@q chars/4 token estimate kab galat hota hai aur kya karoge?
@a Ye English prose ka rule of thumb hai. Code, JSON, logs, numbers aur non-English text mein ek token mein kam characters aate hain, toh asli tokens zyada hote hain, aur model ka tokenizer badalne pe bhi count badalta hai. Bade ya unknown inputs ke liye vendor ka token-counting endpoint use karo, heuristic conservative rakho, aur context-exceeded errors ko gracefully handle karo.
:::

::: card
@q LLM streaming call pe kaunse timeouts lagaoge?
@a Connect timeout (kuch seconds), first-token timeout (connection hai par text nahi aa raha; reasoning models pe lamba), idle timeout (events ke beech gap; pings ise reset karte hain), aur total deadline (user-facing chhota, batch lamba). Ek single read timeout lambe generation aur atki stream mein farak nahi kar paata. Aur user chala jaaye toh connection close karke generation roko.
:::

::: quiz
@q Ek chat app har turn pe sirf naya user message LLM API ko bhejta hai, history nahi. Kya hoga?
@options
- Model server-side history se pichhli baatein yaad rakhega
- Sirf pehle turn ka system prompt yaad rahega
- API error dega kyunki history required hai
- Model ko pichhli baatein pata nahi hongi, kyunki API stateless hai aur har request mein jo bheja wahi context hai
@answer 4
@explain Messages-style APIs stateless hain: app ko har turn pe history bhejni padti hai. Server-side "thread" jaise beta features bhi best-effort hain aur replay maangte hain, toh source of truth app hi hai. Request bina history ke bhi valid hai, error nahi aata, bas model bhool jaata hai. System prompt bhi har request mein bhejna padta hai.
:::

::: quiz
@q Streaming response mein `message_delta` events ke `usage.output_tokens` ke baare mein kya sahi hai?
@options
- Counts cumulative hain, toh last value hi final output count hai
- Ye sirf input tokens batata hai
- Har event sirf naye tokens ginta hai, toh sab jodo
- Usage streaming mein nahi milta, alag API call karni padti hai
@answer 1
@explain `message_delta` ka usage ab tak ka total hai. Jodoge toh output aur cost kai guna dikhega. Input tokens `message_start` mein aate hain, aur streaming mein bhi usage stream ke andar hi milta hai.
:::

::: quiz
@q SSE parser ek TCP read mein `data: {"type":"content_blo` aur agle read mein `ck_delta",...}` paata hai. Sahi parser kya karega?
@options
- Pehle tukde ko ek event maan ke JSON parse karega aur fail hoga
- Connection band karke dobara request karega
- Har read ko alag event maanega
- Bytes buffer karega aur sirf newline pe poori line process karega, blank line pe event dispatch
@answer 4
@explain Network chunks SSE lines ya events se align nahi hote. Parser buffer rakhta hai, poori lines nikalta hai, aur blank line pe event dispatch karta hai. Har read ko event ya line maanna exactly woh bug hai jo chhote chunks pe kachra deta hai; reconnect ki zaroorat nahi.
:::

::: quiz
@q Extraction call ka `stop_reason` `max_tokens` aaya, aur schema mode on tha. Kya karna chahiye?
@options
- Output parse karo, schema mode hai toh valid hi hoga
- Output adhoora maano: parse mat karo, badi `max_tokens` se retry karo ya output chhota karwao
- `stop_reason` ignore karo, sirf HTTP status dekho
- Same request same settings ke saath turant retry karo
@answer 2
@explain `max_tokens` pe model beech mein kata, toh JSON adhoora hai; schema guarantee poore jawab pe hai. Same settings ke saath retry same jagah katega. HTTP status 200 hi hota hai, isliye `stop_reason` dekhna zaroori hai.
:::

::: quiz
@q Kaunsi error ko retry karna sahi NAHI hai?
@options
- 429 `rate_limit_error` with `retry-after: 3`
- 529 `overloaded_error`
- 400 `invalid_request_error` (prompt context window se bada hai)
- Connection reset before response headers
@answer 3
@explain 400 matlab request hi galat hai; same request same error dega. Context bada hai toh input chhota karo. 429 `retry-after` ke baad, 529 backoff ke saath, aur network error retry karna theek hai.
:::

::: quiz
@q Full jitter backoff mein attempt 3 ki ceiling 4 s hai. Wait kitna hoga?
@options
- 0 aur 4 s ke beech ek random value
- Exactly 4 s
- 4 s plus 0 se 1 s random
- Hamesha 1 s, jitter sirf pehle attempt pe
@answer 1
@explain Full jitter = random(0, ceiling). Isse clients ke retries time mein fail jaate hain aur thundering herd nahi banta. Fixed 4 s ya "4 s + chhota jitter" mein retries phir bhi ek saath clump hote hain. Server `retry-after` de toh jitter ki jagah woh maano.
:::

::: quiz
@q Response ka usage: `input_tokens` 180, `cache_creation_input_tokens` 0, `cache_read_input_tokens` 20,000, `output_tokens` 380. Is request ke kul input tokens kitne the?
@options
- 180
- 20,000
- 20,180
- 20,560
@answer 3
@explain Total input = cache read + cache creation + input_tokens = 20,000 + 0 + 180. `input_tokens` sirf last cache breakpoint ke baad ka uncached hissa hai. 20,560 mein output (380) bhi jud gaya, jo input nahi hai.
:::

::: quiz
@q 600,000 characters ke JSON logs bhejne hain. chars/4 se 150,000 tokens aata hai, window 200,000 hai, `max_tokens` 16,000. Sabse sahi kadam?
@options
- Bhej do, estimate ke hisaab se fit hai
- Token-counting endpoint se exact count lo (ya conservative estimate), kyunki JSON mein chars-per-token 4 se kaafi kam hota hai
- `max_tokens` 0 kar do taaki fit ho
- Logs ko kisi doosri language mein translate karo
@answer 2
@explain chars/4 English prose ka rule hai; JSON, code aur logs pe asli tokens zyada hote hain, toh "fits" galat ho sakta hai. Count endpoint exact batata hai. `max_tokens` required aur positive hai, aur translation token count ka ilaaj nahi.
:::

::: quiz
@q Ek streaming call pe `ping` events har 5 s aa rahe hain par 20 s se koi text nahi aaya. Kaunsa timeout ise pakdega?
@options
- Connect timeout
- Idle timeout (events ke beech ka gap)
- First-token timeout
- Koi nahi, pings aa rahe hain toh sab theek hai
@answer 3
@explain Pings idle timer ko reset karte rehte hain, toh idle timeout fire nahi hoga, aur connection toh ban chuka hai. First-token timeout "text kab tak aana chahiye" napta hai, isliye wahi pakdega. Pings sirf connection ke zinda hone ka sabot hain, progress ka nahi.
:::

::: quiz
@q Mobile app, API gateway aur backend teeno har call ko max 3 attempts dete hain (pehli try samet). LLM vendor overloaded hai. Ek user action se worst case mein kitni LLM calls ho sakti hain?
@options
- 3
- 9
- 1, kyunki vendor duplicates hata deta hai
- 27
@answer 4
@explain Har layer apne neeche wali layer ko 3 baar call karti hai: 3 × 3 × 3 = 27. Ye retry amplification overloaded vendor ko aur giraata hai. Fix: retry sirf ek layer pe, jitter, retry budget aur circuit breaker. Vendor plain message requests ko dedupe nahi karta.
:::
