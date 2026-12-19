# The Java AI stack: Spring AI vs LangChain4j

Ab tak ke chapters mein har mechanism haath se banaya: [aie-05](#/topic/aie-05) mein raw API call, SSE parser aur retries; [aie-07](#/topic/aie-07) aur [aie-14](#/topic/aie-14) mein history aur memory; [aie-09](#/topic/aie-09)/[aie-10](#/topic/aie-10) mein RAG; [aie-11](#/topic/aie-11) mein tool loop; [aie-18](#/topic/aie-18) mein guardrails; [aie-19](#/topic/aie-19) mein tracing aur caching. Production Java mein ye sab tum shayad zero se nahi likhoge: ya toh vendor ka SDK + apni patli wrapper, ya **Spring AI**, ya **LangChain4j**. Interview mein seedha sawaal aata hai: "Java mein LLM feature kaise banaya? Spring AI kyun, LangChain4j kyun nahi? Framework ne kya diya aur kya tumhe phir bhi khud karna pada?" Is chapter mein: teeno raaston ka farak, **Spring AI** ka shape (`ChatClient` + ordered **advisor chain**: memory, RAG, tools, structured output, streaming, observability, retry, guardrails, cache), **LangChain4j** ka shape (`AiServices`: ek annotated interface jo proxy ban jaata hai, plus memory, RAG, tools, streaming, guardrails, listeners, agentic module), Spring Boot aur Quarkus integration, ek comparison table, kaise chunein, testing, aur upgrade ka dard. Teen plain-JDK demos mechanism dikhate hain: (1) ek advisor chain fake model ke around, (2) `java.lang.reflect.Proxy` se bana ek AiServices-style interface, (3) `@Tool`-style annotated methods ki reflection se discovery aur argument conversion. Framework ka asli code `java nocheck` hai, aur class names official docs se liye gaye hain (versions note boxes mein).

## Teen raaste: SDK, Spring AI, LangChain4j

### Har layer kya chhupati hai

Ek LLM feature mein kaam ki layers lagbhag hamesha yahi hoti hain: HTTP call aur streaming, retries, prompt templates, conversation history, retrieval, tool loop, structured output ka parse, guardrails, tracing aur metrics. Sawaal sirf ye hai ki kaunsi layer kaun likhega.

```mermaid
flowchart TB
    APP["Your business code"] --> FW["Framework layer: templates, memory, RAG, tool loop, output mapping"]
    FW --> SDK["Vendor SDK or HttpClient: auth, HTTP, SSE parsing, SDK retries"]
    SDK --> API["LLM provider API"]
```

| Raasta | Tum kya likhte ho | Framework kya deta hai | Kab theek |
|---|---|---|---|
| Vendor SDK (ya plain `HttpClient`) + apna `LlmClient` port | Templates, history, tool loop, output parse, tracing: sab | Sirf auth, typed request/response, SSE parsing, SDK retries | Ek-do simple calls (classify, extract), ek hi vendor, full control chahiye |
| **Spring AI** | Business logic, advisors ki ordering, apne advisors | `ChatClient` fluent API, advisor chain (memory, RAG, tool loop, validation, guardrail, cache), `VectorStore` abstraction, Boot auto-configuration, Micrometer observations, MCP | App pehle se Spring Boot pe hai, kai vendors ya vector stores ke beech portability chahiye, ops team Micrometer/Actuator pe hai |
| **LangChain4j** | Interfaces + annotations, components wire karna | `AiServices` proxy (template → call → return type), `ChatMemory`, `EmbeddingStore` + `RetrievalAugmentor`, `@Tool`, guardrails, listeners, agentic module | Framework-agnostic chahiye (plain Java, Spring Boot, Quarkus), "interface declare karo, implementation mil jaaye" style pasand hai |

Teeno ke neeche wahi hai jo [aie-05](#/topic/aie-05) mein dekha: ek stateless HTTP call jismein poori history jaati hai, SSE stream, `usage` aur `stop_reason`. Framework ye nahi badalta; woh bas boilerplate ko ek jagah rakh deta hai. Isliye interview mein framework ka naam lene se pehle mechanism bolo ("memory advisor har call pe conversation id se history load karke prompt mein jodta hai"), phir framework ("Spring AI mein ye `SessionMemoryAdvisor` hai").

::: tip
Framework chuno ya na chuno, apne business code ko ek chhote port ke peeche rakho ([aie-05](#/topic/aie-05) ka `LlmClient` idea): `TicketTriage.classify(text)` jaisa domain interface, jiske andar Spring AI ya LangChain4j. Frameworks tezi se badal rahe hain (neeche "Upgrade ka dard" dekho); port ki wajah se ek major upgrade ek adapter ka kaam rehta hai, poori codebase ka nahi.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md J1, J5, J6, J7, U14, U23): Spring AI latest **2.1.1** aur 2.0 line ka patch **2.0.4** (dono 17 Dec 2026); 2.1.0 19 Nov 2026 ko aaya, 2.0.0 GA 12 Jun 2026. Docs ke mutabik "Spring AI 2.1 is built on Spring Boot 4.2, and Spring AI 2.0 on Spring Boot 4.1": Spring AI 2.1 ke saath Boot 4.2 pe jaana hai. LangChain4j core `dev.langchain4j:langchain4j` **1.25.0** (aur `langchain4j-open-ai` jaise kuch integrations bhi 1.25.0); Spring Boot starters, agentic aur kai integration modules beta suffix ke saath (`1.25.0-beta35`). Official SDKs: `com.anthropic:anthropic-java` 3.22.0, `com.openai:openai-java` 5.6.0. Is chapter mein "Spring AI 2.x" bolte hain; exact version Maven Central pe dekho.
:::

## Spring AI: `ChatClient` aur advisor chain

### `ChatClient` fluent API

Spring AI mein do levels hain: `ChatModel` (ek provider ka low-level model, jaise `OpenAiChatModel`, `AnthropicChatModel`) aur uske upar **`ChatClient`**, jo user-facing API hai. Spring Boot ek prototype-scoped `ChatClient.Builder` auto-configure karta hai, toh har bean apna client bana sakta hai:

```java nocheck
// Sketch: Spring AI 2.x. Names from the Spring AI 2.1 reference docs.
@Configuration
class AiConfig {
    @Bean
    ChatClient supportClient(ChatClient.Builder builder) {          // auto-configured, prototype-scoped builder
        return builder
                .defaultSystem("You are the ExampleShop support assistant. Answer only from the given context.")
                .build();
    }
}

@Service
class SupportService {
    private final ChatClient chatClient;
    SupportService(ChatClient supportClient) { this.chatClient = supportClient; }

    String answer(String question) {
        return chatClient.prompt()
                .user(question)
                .call()                // nothing is sent yet: call() only picks the synchronous mode
                .content();            // the model is called here; returns the text
    }

    ChatResponse answerWithMetadata(String question) {
        return chatClient.prompt().user(question).call().chatResponse();   // generations, usage, finish reason
    }
}
```

Teen choti baatein jo docs saaf likhte hain aur log miss karte hain:

- `.call()` model ko call **nahi** karta; woh sirf synchronous mode chunta hai. Asli call `content()`, `chatResponse()`, `entity()` jaise terminal method pe hoti hai.
- `chatResponse()` mein `ChatResponse` milta hai: generations, token usage, aur finish reason. 2.1 mein `getFinishReason()` provider ka raw naam deta hai (`end_turn`, `stop`, `SAFETY` ...), aur `getFinishReasonCategory()` ek common `FinishReasonCategory` (`COMPLETED`, `TRUNCATED`, `TOOL_CALL`, `FILTERED`, `OTHER`, `UNSPECIFIED`). [aie-05](#/topic/aie-05) wala `stop_reason` check yahi hai, vendor-neutral form mein.
- Kai model beans hon (OpenAI + Anthropic) toh `ChatClient.create(chatModel)` ya `ChatClient.builder(chatModel)` seedha banane se auto-configured builder bypass ho jaata hai, aur docs ke mutabik **observability aur `ChatClientBuilderCustomizer` beans ignore** ho jaate hain. Docs ka raasta: `ChatClientBuilderConfigurer` inject karke builders banao, ek client `@Primary`, baaki `@Qualifier` se.

### Advisor chain: Spring AI ka dil

Spring AI ki docs ka ek line ka summary: "Advisors are to ChatClient what filters are to a servlet container." Har `ChatClient` call ek **advisor chain** se guzarti hai. Memory, RAG, tool loop, schema validation, guardrails, logging, semantic cache: sab advisors hain, aur model ko call karna bhi ek advisor hai (chain ka aakhri, `ChatModelCallAdvisor` ya streaming ke liye `ChatModelStreamAdvisor`).

Chaar rules jo docs deti hain, apne shabdon mein:

1. **Chain ek sorted stack hai.** Advisors `getOrder()` se sort hote hain, register karne ke order se nahi. Sabse chhota order sabse pehle chalta hai (model ki taraf jaate hue) aur sabse baad mein (wapas aate hue). Same order wale do advisors ka order **undefined** hai.
2. **Har advisor baaki chain ke around chalta hai**: kuch code next advisor se pehle (request badlo), kuch baad (response badlo). Request `ChatClientRequest` (prompt + context map) ke roop mein neeche jaati hai, response `ChatClientResponse` ke roop mein upar aata hai.
3. **Advisor baaki chain ka faisla karta hai**: aage bhejo, kai baar chalao, ya bina chalaye jawab de do. `SafeGuardAdvisor` blocked word pe refusal lautata hai, `SemanticCacheAdvisor` cached jawab.
4. **Recursive advisor apne baad wale sab ko multiply karta hai.** `ToolCallingAdvisor` har tool round pe baaki chain dobara chalata hai, `StructuredOutputValidationAdvisor` schema fail hone pe. Jo advisor tool loop se pehle hai woh ek call mein ek baar chalta hai; jo baad mein hai woh **har round** chalta hai.

Built-in advisors ke default orders (2.1 docs):

| Advisor | Default order | Chain mein jagah |
|---|---|---|
| `SessionTurnAdvisor`, `MessageChatMemoryAdvisor` (deprecated), `VectorStoreChatMemoryAdvisor`, `SemanticCacheAdvisor` | `HIGHEST_PRECEDENCE + 200` | Tool loop se pehle (ek call mein ek baar) |
| `ToolCallingAdvisor`, `ToolSearchToolCallingAdvisor` | `HIGHEST_PRECEDENCE + 300` | Tool loop khud |
| `SessionMemoryAdvisor` | `HIGHEST_PRECEDENCE + 1000` | Loop ke andar (har round) |
| `QuestionAnswerAdvisor`, `RetrievalAugmentationAdvisor`, `SafeGuardAdvisor`, `SimpleLoggerAdvisor` | `0` | Loop ke andar |
| `StructuredOutputValidationAdvisor` | `LOWEST_PRECEDENCE - 2000` | Model ke paas, taaki retry sirf model call dohraaye |
| `ChatModelCallAdvisor`, `ChatModelStreamAdvisor` | `LOWEST_PRECEDENCE` | Aakhri: model call |

`ChatClient` ek `ToolCallingAdvisor` **khud jod deta hai** (call mein tools na hon tab bhi, kyunki koi doosra advisor run ke beech tools jod sakta hai), jab tak chain mein pehle se koi `ToolAdvisor` na ho ya auto-registration band na ho (`spring.ai.chat.client.tool-calling.enabled=false`, ya ek call ke liye `AdvisorParams.toolCallingAdvisorAutoRegister(false)`).

```mermaid
flowchart LR
    REQ["prompt().call()"] --> TURN["Turn / memory / cache (HIGHEST+200)"]
    TURN --> LOOP["ToolCallingAdvisor (HIGHEST+300)"]
    LOOP --> IN["Session memory (HIGHEST+1000), then RAG, SafeGuard, logger (0)"]
    IN --> VAL["Schema validation (LOWEST-2000)"]
    VAL --> MODEL["ChatModelCallAdvisor (LOWEST)"]
    MODEL -->|"tool call: next round"| LOOP
```

Ek nateeja jo docs zor se bolti hain: **advisor repeatable hona chahiye.** Woh ek user request mein kai baar chal sakta hai: har tool round pe (agar loop ke baad hai), retry pe (poori chain dobara), aur tool-call confirmation ke baad resume pe. Jo advisor notification bhejta hai ya charge karta hai, woh ek durable store mein pehle check kare ki ye ho chuka hai ya nahi; memory mein rakha flag retry pe nahi bachega. Ye wahi idempotency soch hai jo [aie-11](#/topic/aie-11) mein tools ke liye thi.

::: interview
"Spring AI mein advisor kya hai, aur order kyun matter karta hai?" Strong answer: "Advisor servlet filter jaisa hai: `ChatClient` ki har call ek sorted advisor chain se guzarti hai, aur memory, RAG, tool loop, validation, guardrail, logging, cache sab advisors hain; aakhri advisor model call karta hai. Order se tay hota hai ki advisor tool loop ke bahar hai ya andar. `ToolCallingAdvisor` recursive hai: uske baad wale advisors har tool round pe dobara chalte hain. Isliye turn record karne wala advisor loop ke bahar, aur har round history dene wala memory advisor loop ke andar rehta hai. Same order wale advisors ka order undefined hai, toh apne advisors ko explicit order deta hoon, aur unhe repeatable rakhta hoon kyunki retry aur tool rounds unhe dobara chalate hain."
:::

### Demo: advisor chain ek fake model ke around

Neeche Spring AI ka **mechanism** plain JDK mein hai, apne toy interfaces ke saath (class names Spring ke nahi, kaam wahi). Advisors jaan-boojh ke galat order mein register kiye gaye hain; chain unhe order se sort karti hai. Memory advisor legacy style ka hai (loop ke bahar, isliye sirf user message aur final answer store karta hai), tool loop recursive hai, safeguard har message (system aur history samet) check karta hai, aur RAG ek tiny keyword store se context jodta hai. Fake model scripted hai: na network, na key.

```java run
import java.util.*;
import java.util.function.*;

public class Main {
    // ----- toy versions of ChatClientRequest / ChatClientResponse -----
    record Msg(String role, String text) {}
    record Request(List<Msg> messages, Map<String, Object> context) {
        Request withMessages(List<Msg> m) { return new Request(List.copyOf(m), context); }
        String lastUserText() {
            for (int i = messages.size() - 1; i >= 0; i--) if (messages.get(i).role().equals("user")) return messages.get(i).text();
            return "";
        }
    }
    record Response(String text, String finish, String toolCall) {}

    static final int HIGHEST = Integer.MIN_VALUE, LOWEST = Integer.MAX_VALUE;
    static String label(int order) {
        if (order == LOWEST) return "LOWEST";
        if (order < -1_000_000) return "HIGHEST+" + (order - HIGHEST);
        return String.valueOf(order);
    }

    interface Advisor { String name(); int order(); Response advise(Request req, Chain chain); }

    // An immutable position in the sorted list: next() can be called more than once (the tool loop does).
    record Chain(List<Advisor> sorted, int index) {
        Response next(Request req) { return sorted.get(index).advise(req, new Chain(sorted, index + 1)); }
    }

    static final List<String> log = new ArrayList<>();
    static int modelCalls = 0, retrievals = 0;

    // ----- advisors -----
    static class MemoryAdvisor implements Advisor {          // like the legacy chat memory advisor: outside the loop
        final Map<String, List<Msg>> store = new TreeMap<>();
        public String name() { return "memory"; }
        public int order() { return HIGHEST + 200; }
        public Response advise(Request req, Chain chain) {
            Object id = req.context().get("conversationId");
            if (id == null) throw new IllegalStateException("no conversation id on the request");
            List<Msg> history = store.computeIfAbsent((String) id, k -> new ArrayList<>());
            List<Msg> withHistory = new ArrayList<>();
            withHistory.add(req.messages().get(0));                        // system message first
            withHistory.addAll(history);
            withHistory.addAll(req.messages().subList(1, req.messages().size()));
            Response r = chain.next(req.withMessages(withHistory));
            history.add(new Msg("user", req.lastUserText()));              // user message + FINAL answer only
            history.add(new Msg("assistant", r.text()));
            return r;
        }
    }

    static class ToolLoopAdvisor implements Advisor {         // recursive: runs the rest of the chain once per round
        final Map<String, Function<String, String>> tools;
        ToolLoopAdvisor(Map<String, Function<String, String>> tools) { this.tools = tools; }
        public String name() { return "toolLoop"; }
        public int order() { return HIGHEST + 300; }
        public Response advise(Request req, Chain chain) {
            Request current = req;
            for (int round = 1; round <= 5; round++) {
                Response r = chain.next(current);
                if (r.toolCall() == null) return r;
                String[] call = r.toolCall().split(":", 2);
                String result = tools.get(call[0]).apply(call[1]);
                List<Msg> m = new ArrayList<>(current.messages());
                m.add(new Msg("assistant", "[tool call " + r.toolCall() + "]"));
                m.add(new Msg("tool", result));
                current = current.withMessages(m);
            }
            return new Response("Stopped: too many tool rounds.", "TRUNCATED", null);
        }
    }

    static class SafeGuardAdvisor implements Advisor {        // checks EVERY message, system and history included
        final List<String> words;
        SafeGuardAdvisor(List<String> words) { this.words = words; }
        public String name() { return "safeGuard"; }
        public int order() { return 0; }
        public Response advise(Request req, Chain chain) {
            for (Msg m : req.messages())
                for (String w : words)
                    if (m.text().toLowerCase(Locale.ROOT).contains(w))
                        return new Response("I can't help with that.", "GUARDRAIL_REFUSAL", null); // model never called
            return chain.next(req);
        }
    }

    static class RagAdvisor implements Advisor {
        final Map<String, String> docs;
        RagAdvisor(Map<String, String> docs) { this.docs = docs; }
        public String name() { return "rag"; }
        public int order() { return 10; }
        public Response advise(Request req, Chain chain) {
            retrievals++;
            String q = req.lastUserText().toLowerCase(Locale.ROOT);
            List<String> hits = new ArrayList<>();
            docs.forEach((k, v) -> { if (q.contains(k)) hits.add(v); });
            if (hits.isEmpty()) return chain.next(req);
            List<Msg> m = new ArrayList<>(req.messages());
            int last = m.size() - 1;
            while (!m.get(last).role().equals("user")) last--;
            m.set(last, new Msg("user", m.get(last).text() + "\nContext: " + String.join(" ", hits)));
            return chain.next(req.withMessages(m));
        }
    }

    static class LoggerAdvisor implements Advisor {
        public String name() { return "logger"; }
        public int order() { return 20; }
        public Response advise(Request req, Chain chain) {
            Response r = chain.next(req);
            log.add("  logger: " + req.messages().size() + " messages in, finish=" + r.finish());
            return r;
        }
    }

    static class ModelCallAdvisor implements Advisor {         // always last: calls the (fake) model
        public String name() { return "modelCall"; }
        public int order() { return LOWEST; }
        public Response advise(Request req, Chain chain) { modelCalls++; return fakeModel(req.messages()); }
    }

    // Scripted fake model: deterministic replies, no network.
    static Response fakeModel(List<Msg> m) {
        Msg last = m.get(m.size() - 1);
        if (last.role().equals("tool")) return new Response("Your order is " + last.text() + ".", "COMPLETED", null);
        String q = last.text();
        if (q.contains("status of order ES-1042")) return new Response("", "TOOL_CALL", "orderStatus:ES-1042");
        if (q.contains("refund")) return q.contains("Context:")
                ? new Response("Refunds take 5 working days after pickup.", "COMPLETED", null)
                : new Response("I don't know.", "COMPLETED", null);
        return new Response("How can I help?", "COMPLETED", null);
    }

    record Client(String system, List<Advisor> advisors) {
        String call(String conversationId, String user) {
            List<Advisor> sorted = new ArrayList<>(advisors);
            sorted.add(new ModelCallAdvisor());
            sorted.sort(Comparator.comparingInt(Advisor::order));    // registration order does not matter
            Map<String, Object> ctx = new HashMap<>();
            if (conversationId != null) ctx.put("conversationId", conversationId);
            Request req = new Request(List.of(new Msg("system", system), new Msg("user", user)), ctx);
            return new Chain(sorted, 0).next(req).text();
        }
    }

    static void ask(Client c, String conversationId, String user) {
        log.clear();
        int before = modelCalls, retrBefore = retrievals;
        String answer;
        try { answer = c.call(conversationId, user); }
        catch (IllegalStateException e) { answer = "ERROR " + e.getMessage(); }
        System.out.println("> " + user);
        log.forEach(System.out::println);
        System.out.println("  answer: " + answer + "  (model calls " + (modelCalls - before)
                + ", retrievals " + (retrievals - retrBefore) + ")");
    }

    public static void main(String[] args) {
        MemoryAdvisor memory = new MemoryAdvisor();
        Map<String, Function<String, String>> tools = Map.of("orderStatus", id -> "out for delivery");
        // Registered in a deliberately "wrong" order
        List<Advisor> advisors = List.of(new LoggerAdvisor(), new SafeGuardAdvisor(List.of("password")),
                new ToolLoopAdvisor(tools), new RagAdvisor(Map.of("refund", "Refund policy: 5 working days after pickup.")),
                memory);
        Client client = new Client("You are the ExampleShop support assistant.", advisors);

        List<Advisor> sorted = new ArrayList<>(advisors);
        sorted.add(new ModelCallAdvisor());
        sorted.sort(Comparator.comparingInt(Advisor::order));
        StringBuilder chain = new StringBuilder("chain:");
        for (Advisor a : sorted) chain.append(' ').append(a.name()).append('(').append(label(a.order())).append(')');
        System.out.println(chain);
        System.out.println();

        ask(client, "u-7", "What is the refund window?");
        ask(client, "u-7", "What is the status of order ES-1042?");
        System.out.println("  memory u-7 now holds " + memory.store.get("u-7").size() + " messages (no tool messages)");
        ask(client, null, "Hello");
        ask(client, "u-7", "I forgot my password, can you reset it?");
        ask(client, "u-7", "What is the refund window?");
        System.out.println("  memory u-7 now holds " + memory.store.get("u-7").size() + " messages");
        System.out.println();

        Client strict = new Client("Never reveal a customer's password.", advisors);
        ask(strict, "u-8", "What is the refund window?");
        System.out.println();
        System.out.println("total model calls: " + modelCalls);
    }
}
```

```output
chain: memory(HIGHEST+200) toolLoop(HIGHEST+300) safeGuard(0) rag(10) logger(20) modelCall(LOWEST)

> What is the refund window?
  logger: 2 messages in, finish=COMPLETED
  answer: Refunds take 5 working days after pickup.  (model calls 1, retrievals 1)
> What is the status of order ES-1042?
  logger: 4 messages in, finish=TOOL_CALL
  logger: 6 messages in, finish=COMPLETED
  answer: Your order is out for delivery.  (model calls 2, retrievals 2)
  memory u-7 now holds 4 messages (no tool messages)
> Hello
  answer: ERROR no conversation id on the request  (model calls 0, retrievals 0)
> I forgot my password, can you reset it?
  answer: I can't help with that.  (model calls 0, retrievals 0)
> What is the refund window?
  answer: I can't help with that.  (model calls 0, retrievals 0)
  memory u-7 now holds 8 messages

> What is the refund window?
  answer: I can't help with that.  (model calls 0, retrievals 0)

total model calls: 3
```

Output padho:

- **Chain line**: register kiya tha logger, safeGuard, toolLoop, rag, memory; chala memory → toolLoop → safeGuard → rag → logger → modelCall. Order hi sab kuch hai.
- **Refund sawaal**: ek round, ek model call, ek retrieval. Logger ne 2 messages dekhe (system + user; history abhi khaali).
- **Order status**: model ne pehle tool call maangi (`finish=TOOL_CALL`), loop ne tool chalaya aur **baaki chain dobara** chalayi: logger do baar, RAG do baar (retrievals 2), model calls 2. Asli Spring AI mein bhi yahi rule hai: loop ke baad wala har advisor har round chalta hai. RAG advisor har round pe vector store hit kare, ye latency aur cost hai; isliye order soch ke rakho.
- **Memory mein 4 messages, tool messages nahi**: legacy memory advisor loop ke bahar hai, toh tool call aur tool result store nahi hue. Docs bhi yahi kehti hain: default position pe memory advisors "store the user message and the final answer, not the intermediate tool call and tool response messages". Session memory (neeche) ka `SessionMemoryAdvisor` isi wajah se loop ke andar baithta hai.
- **Bina conversation id**: error, model call 0. Spring AI mein bhi koi default conversation/session id nahi hai: legacy memory advisors `IllegalArgumentException` dete hain, session advisors `IllegalStateException`. Default id hoti toh alag users ki history mix ho jaati.
- **Password wala sawaal**: safeguard ne model call se pehle refusal de diya. Phir agla normal sawaal ("refund window") bhi block hua, kyunki refusal aur "password" wala user message **history mein store ho gaye** aur safeguard history bhi padhta hai. Docs ki warning bilkul yahi hai: "A sensitive word in your own system prompt, or in an earlier turn of the conversation, therefore blocks every following call."
- **Strict client**: system prompt mein "password" shabd ("Never reveal a customer's password") hai, toh naye user ka pehla sawaal bhi block. Substring guardrail ka sabse common production bug.

### Memory: legacy `ChatMemory` vs naya session memory

Yahan sabse bada 2026 change hai, aur interview ya code review mein dono APIs dikhenge, isliye dono pehchano.

**Legacy (deprecated since 2.1.0, removal 3.0.0):** `ChatMemory` interface, `MessageWindowChatMemory` (sliding window, default 20 messages, `SystemMessage` hamesha rakhta hai, poore turns evict karta hai), `ChatMemoryRepository` implementations (`InMemoryChatMemoryRepository`, `JdbcChatMemoryRepository`, Cassandra, Neo4j, MongoDB, Redis ...), aur `MessageChatMemoryAdvisor`. 2024–25 ke blogs aur aaj ki zyaadatar codebases mein yahi milega:

```java nocheck
// LEGACY: Spring AI ChatMemory API. Deprecated since 2.1.0, removed in 3.0.0. Shown so you can read existing code.
ChatMemory chatMemory = MessageWindowChatMemory.builder()
        .maxMessages(20)                                   // sliding window; system messages are kept
        .build();

ChatClient chatClient = ChatClient.builder(chatModel)
        .defaultAdvisors(MessageChatMemoryAdvisor.builder(chatMemory).build())
        .build();

String conversationId = currentUser.getId() + ":" + httpSession.getId();   // derived on the SERVER, per user
String answer = chatClient.prompt()
        .user(userInput)
        .advisors(a -> a.param(MemoryAdvisor.CONVERSATION_ID, conversationId))   // required, no default
        .call()
        .content();
```

**Naya (2.1 se): session memory.** Conversation ek **append-only event log** hai: `Session` (id, `createdAt`, `expiresAt`, metadata; service jo session banaye woh default 60 din mein expire), immutable `SessionEvent`s (`MESSAGE`, `COMPACTION`, ya apne custom types), aur **compaction** jo purane turns ko summary ya window se "cover" karta hai bina log badle. Tool calls aur tool results bhi store hote hain. `SessionAdvisors` do advisors banata hai: `SessionTurnAdvisor` loop ke bahar (turn ek baar record, session create, compaction trigger) aur `SessionMemoryAdvisor` loop ke andar (har round history load aur us round ke messages store):

```java nocheck
// CURRENT: Spring AI 2.1 session memory (module spring-ai-session-advisor).
ChatClient chatClient = ChatClient.builder(chatModel)
        .defaultAdvisors(SessionAdvisors.builder(sessionService)
                .compaction(new TurnCountTrigger(20),                          // when to compact
                            WindowCompactionStrategy.builder().lastTurns(10).build())  // how
                .asyncCompaction(true)                                         // compact after the reply is returned
                .build())
        .build();

String answer = chatClient.prompt()
        .user(userInput)
        .advisors(SessionAdvisors.session(sessionId))     // required on every call; no default session
        .call()
        .content();
```

| Legacy (deprecated) | Session memory (2.1+) |
|---|---|
| `ChatMemory` + `MessageWindowChatMemory` | `SessionService` + `Session` + `SessionEvent` log |
| Window evict karta hai: purane messages chale gaye | Log append-only; compaction ek `COMPACTION` event jodta hai jo "active view" tay karta hai |
| `MessageChatMemoryAdvisor`, default loop ke bahar: tool messages store nahi | `SessionTurnAdvisor` bahar + `SessionMemoryAdvisor` andar: tool calls aur results bhi |
| `MemoryAdvisor.CONVERSATION_ID` param | `SessionAdvisors.session(id)` (same key value, isliye migration ke beech dono ko request mil jaati hai) |
| `JdbcChatMemoryRepository` tool call messages support nahi karta | JDBC session repository saare message types persist karta hai |

Session memory ki docs teen limits saaf likhti hain, jo design interview mein kaam aati hain: (1) **ek session pe ek waqt mein ek call**: log ko pata nahi ki turn abhi chal raha hai, do concurrent calls messages interleave kar dengi, toh application ek session ki calls serialize kare; (2) naya message aa gaya toh pending confirmation band (us call ka purana tool result baad mein bhejoge toh woh doosra jawab ban jaayega); (3) "all or nothing": resume request agar pending tool calls mein se sirf kuch ke results laaye, toh use poora waise hi chhod diya jaata hai aur read guard woh reply aur results prompt se hata deta hai, kyunki tool call bina apne result ke har provider reject karta hai; saare decisions ek saath bhejo. Concepts (history vs long-term memory, compaction) [aie-07](#/topic/aie-07) aur [aie-14](#/topic/aie-14) mein hain.

::: warn
Naya code likh rahe ho toh `MessageChatMemoryAdvisor` mat likho: 2.1 se deprecated hai aur 3.0.0 mein hat jaayega. Session memory ke stores abhi JDBC ke paas hain; Cassandra, Neo4j, MongoDB aur Redis session stores docs ke mutabik "planned before 3.0.0". Agar tumhara store abhi sirf legacy repository mein hai, migration plan likh lo. `VectorStoreChatMemoryAdvisor` deprecated **nahi** hai.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md U16, U20, J3): ChatMemory API, uske repositories, `MessageChatMemoryAdvisor` aur unke auto-configurations "deprecated since 2.1.0 and will be removed in 3.0.0. Use Session Memory instead". Session memory 2.1.0 mein aaya (2.1.0-RC1 se). Docs mein "Migrating to Session Memory" naam ka mapping page hai. Upgrade notes ke mutabik deprecated types 3.0.0 tak runtime pe kaam karte rahenge.
:::

### RAG: `VectorStore` aur do advisors

Spring AI vector databases ko `VectorStore` interface ke peeche rakhta hai (PGvector, Qdrant, Milvus, Redis, Elasticsearch, OpenSearch, Pinecone, Weaviate ... lambi list), aur RAG ke do advisors deta hai:

```java nocheck
// Spring AI 2.x RAG. QuestionAnswerAdvisor: module spring-ai-vector-store-advisor.
var qaAdvisor = QuestionAnswerAdvisor.builder(vectorStore)
        .searchRequest(SearchRequest.builder().similarityThreshold(0.8d).topK(6).build())
        .build();

String answer = chatClient.prompt()
        .advisors(qaAdvisor)
        .advisors(a -> a.param(QuestionAnswerAdvisor.FILTER_EXPRESSION,
                               "tenant == '" + tenantId + "'"))   // runtime metadata filter: permission filtering
        .user(question)
        .call()
        .content();

// Modular RAG (module spring-ai-rag): retriever, query transformers, augmenter as separate parts.
Advisor rag = RetrievalAugmentationAdvisor.builder()
        .documentRetriever(VectorStoreDocumentRetriever.builder()
                .similarityThreshold(0.50)
                .vectorStore(vectorStore)
                .build())
        .build();
```

Kya dhyaan rakhna: `RetrievalAugmentationAdvisor` default mein **khaali context allow nahi karta**: kuch na mile toh model ko jawab na dene ka instruction jaata hai (chahiye toh `ContextualQueryAugmenter.builder().allowEmptyContext(true)`). Ye "I don't know" behaviour hallucination ke khilaaf achha default hai ([aie-18](#/topic/aie-18)). Filter expression mein user input seedha string concat mat karo (upar ka `tenantId` server-side identity se aaye, user se nahi). Chunking, hybrid search, reranking aur permission filtering ka asli kaam [aie-09](#/topic/aie-09) aur [aie-10](#/topic/aie-10) mein hai; framework bas pipeline ke dabbe deta hai, quality ka kaam tumhara hai.

### Tools: `@Tool`, loop advisor, confirmation

Spring AI mein tool ek method hai jis pe `@Tool(description = ...)` laga ho; `.tools(...)` (ya builder pe `.defaultTools(...)`) se register, aur loop auto-registered `ToolCallingAdvisor` chalata hai. 2.1 ne **tool call confirmation** joda: tool `requiresConfirmation = true` ho toh loop **ruk jaata hai**, us reply ki koi call nahi chalti, aur reply tumhari app ko lautta hai.

```java nocheck
// Spring AI 2.1: tool call confirmation (names from the 2.1 reference docs).
class BookingTools {
    @Tool(description = "Book a flight", requiresConfirmation = true)
    String bookFlight(String flightNumber) { return bookingService.book(flightNumber); }

    @Tool(description = "Get the status of a flight")
    String flightStatus(String flightNumber) { return bookingService.status(flightNumber); }
}

ChatResponse reply = chatClient.prompt()
        .user("Book flight VX205 for tomorrow")
        .tools(new BookingTools())
        .call()
        .chatResponse();                                   // not content(): content() hides the pause

List<String> awaiting = ToolCallDecisions.awaitingDecision(reply);
if (!awaiting.isEmpty()) {
    // show reply.getResult().getOutput().getToolCalls() to a person, collect one ToolCallDecision per call,
    // then run them with toolCallingManager.executeToolCalls(prompt, reply, decisions) and continue
}
```

Design ki khoobi: "The loop keeps nothing while it waits": pause ek normal response hai aur resume ek normal request, toh server restart ke baad bhi chalta hai, bas conversation tumhari app rakhe. Policy `ToolCallConfirmationPolicy` se: default `fromToolMetadata()`, ya `forTools("deleteFile")` un tools ke liye jinhe tum annotate nahi kar sakte (MCP tools), ya arguments dekh ke apna lambda ("`transferMoney` 1,000 se upar"). Boot mein `spring.ai.tools.confirmation.tools=...` aur policy beans sab `or` se judte hain: property ya bean confirmation **jod** sakte hain, hata nahi sakte. Human approval ka concept [aie-12](#/topic/aie-12), MCP server ka Spring AI side [aie-13](#/topic/aie-13).

### Structured output: `entity()`

```java nocheck
record OrderIssue(String orderId, String category, boolean refundRequested) {}

OrderIssue issue = chatClient.prompt()
        .user(ticketText)
        .call()
        .entity(OrderIssue.class, spec -> spec
                .useProviderStructuredOutput()   // send the schema as an API-level constraint
                .validateSchema());              // validate, and retry with the error on failure

List<OrderIssue> issues = chatClient.prompt().user(batchText).call()
        .entity(new ParameterizedTypeReference<List<OrderIssue>>() {});
```

Teen traps: (1) **`stream()` pe `entity()` nahi hai**: stream aggregate karo, phir `BeanOutputConverter` se convert. (2) 2.1 se agar generation `FILTERED` category mein khatam hua (safety filter ya refusal) aur convert nahi hota, `entity()` **`ContentFilteredException`** phenkta hai (pehle parse error aata tha); `SafeGuardAdvisor` ka refusal `GuardrailRefusalException` deta hai jo usi ka subclass hai. Ek `catch (ContentFilteredException e)` dono pakadta hai. (3) Schema-valid matlab sahi nahi: validation aur evals phir bhi chahiye ([aie-05](#/topic/aie-05), [aie-15](#/topic/aie-15)).

### Streaming

```java nocheck
@GetMapping(value = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
Flux<String> stream(@RequestParam String q) {
    return chatClient.prompt().user(q).stream().content();     // Flux<String> of text deltas
}
```

`stream().chatResponse()` se `Flux<ChatResponse>` (metadata ke saath) milta hai. Do implementation notes jo production mein kaam aate hain: vendor-SDK wale providers (OpenAI, Anthropic, Google GenAI) call aur stream dono **SDK ke apne HTTP client** se karte hain, `RestClient`/`WebClient` se nahi (toh proxy/timeout config SDK level pe); aur streaming call mein tools Reactor ke **bounded-elastic** scheduler pe blocking chalte hain. Browser tak stream, cancel aur partial output ka UX [aie-20](#/topic/aie-20) mein hai; SSE parser [aie-05](#/topic/aie-05) mein.

### Observability

Spring AI Micrometer observations deta hai: `spring.ai.chat.client` (poori `ChatClient` call), `spring.ai.advisor` (har advisor, chain ki tarah nested, toh trace mein advisor chain nested spans dikhti hai), `gen_ai.client.operation` (model calls), `spring.ai.tool` (tool calls), `db.vector.client.operation` (vector store). Prompts, completions aur tool arguments **default mein record nahi hote**; `spring.ai.chat.client.observations.log-prompt`, `spring.ai.chat.observations.log-completion`, `spring.ai.tools.observations.include-content` jaise switches (sab default `false`) se on hote hain, aur on karne se pehle PII policy socho ([aie-19](#/topic/aie-19)). Ek production gotcha: Spring Boot default mein traces ka **10%** sample karta hai, toh "trace nahi mila" ka matlab bug nahi bhi ho sakta.

LangChain4j mein same kaam `ChatModelListener` karta hai (neeche).

::: note
**Current as of Dec 2026** (docs/ai-facts.md U13, U18, U12): Spring AI 2.1 abhi bhi `gen_ai.client.operation` timer aur `gen_ai.client.token.usage` counter (tag `gen_ai_token_type` = `input`/`output`/`total`; docs: "Sum either input and output or total, not all three") emit karta hai, provider `gen_ai_system` tag mein. OpenTelemetry GenAI conventions (v0.1.0, sab "Development" status) ab `gen_ai.client.inference.*` metrics aur `gen_ai.provider.name` use karte hain. Matlab spec ke naye naamon pe bana dashboard Spring AI ki series se bina mapping match nahi karega. Percentiles ke liye `management.metrics.distribution.percentiles-histogram.gen_ai.client.operation=true`.
:::

### Retry aur fallback: kya milta hai, kya nahi

Ye do traps senior interviews mein seedhe poochhe jaate hain:

1. **`spring.ai.retry.*` har provider pe nahi lagta.** Ye Spring Framework ke `RetryTemplate` pe chalta hai aur sirf kuch integrations (DeepSeek, ElevenLabs, Google GenAI, Mistral AI, Ollama chat, Vertex AI embeddings) pe apply hota hai. OpenAI aur Anthropic models **apne SDK ki retry** use karte hain (`spring.ai.openai.max-retries`, `spring.ai.anthropic.max-retries`), aur Bedrock AWS SDK ki. Toh `spring.ai.retry.max-attempts=2` likh ke socha "OpenAI calls 2 attempts tak", galat: woh setting un calls ko chhooti hi nahi.
2. **Model fallback built-in nahi hai.** "Provider down hai, doosre vendor pe jao" ke liye docs kai `ChatClient` banane ka raasta batati hain (ek `@Primary`, baaki `@Qualifier`), aur switching ka code tumhara hai. Ya ye kaam ek gateway ko do ([gsd-d05](#/topic/gsd-d05)): routing, fallbacks, retry budgets aur circuit breakers ek jagah, har service mein dobara nahi. App-level chhota version [aie-19](#/topic/aie-19) mein hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U19): `spring.ai.retry.*` defaults: `max-attempts` 10 ("a call is made at most 11 times"), `backoff.initial-interval` 2 s, `multiplier` 5, `max-interval` 3 min, `on-client-errors` false. Retried: `TransientAiException`, `ResourceAccessException`; `NonTransientAiException` call khatam karta hai. OpenAI SDK retries default 3, Anthropic SDK default 2. User-facing request ke liye 11 attempts aur 3-minute backoff bahut lamba hai: apni deadline rakho ([aie-05](#/topic/aie-05)), aur retry sirf ek layer pe.
:::

### Guardrails aur semantic cache

**`SafeGuardAdvisor`** ek "simple case-insensitive substring match" hai, prompt ke **har** message pe (system aur history samet). Homoglyphs, fullwidth ya zero-width characters handle nahi karta. Docs khud ise "starting point" kehti hain. Uska refusal `GuardrailRefusal` mark hota hai: `SemanticCacheAdvisor` use cache nahi karta, validation advisor retry nahi karta, memory advisors use normal reply ki tarah store karte hain (demo mein dekha kya hota hai). Stronger checks ke liye 2.1 ka **`DecisionModel`** API (yes/no, category ya scale jawab probability ke saath, jaise "kya message instructions override karna chahta hai?" 0.8 threshold pe) aur moderation models. Guardrail layers ka poora design [aie-18](#/topic/aie-18), prompt injection [aie-17](#/topic/aie-17).

```java nocheck
ChatClient chatClient = ChatClient.builder(chatModel)
        .defaultAdvisors(SafeGuardAdvisor.builder()
                .sensitiveWords(List.of("password", "credit card"))
                .failureResponse("I can't help with that.")
                .build())
        .build();
```

**`SemanticCacheAdvisor`** (Redis vector search, module `spring-ai-redis-semantic-cache`, starter nahi hai) milte-julte sawaal ka cached jawab deta hai. Docs ke do points design review mein yaad rakhna: cache ka **scope hi akela isolation boundary** hai ("requests with different system prompts share cached responses within a scope"), toh tenant ya user ko `scopeResolver` se scope banao; aur TTL set nahi kiya toh "Cached responses never expire". False hits ka khatra ("cancel my order" vs "do not cancel my order") aur threshold ka trade-off [aie-19](#/topic/aie-19) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U21, U22, U15): `SemanticCacheAdvisor` default similarity threshold **0.95** (`spring.ai.vectorstore.redis.semantic-cache.similarity-threshold`), default embedding model `redis/langcache-embed-v1`, Jedis chahiye. Docs ka apna example "What is the capital of France?" aur "Tell me France's capital city" ko same sawaal maanta hai. `SafeGuardAdvisor` default order 0, `SemanticCacheAdvisor` `HIGHEST_PRECEDENCE + 200`.
:::

### MCP aur agents

Spring AI MCP client aur server dono deta hai (`@McpTool`, `@McpResource`, `@McpPrompt` annotations, Streamable HTTP default, aur 2.1 mein opt-in "modern" 2026-07-28 server). Ye sab [aie-13](#/topic/aie-13) mein detail mein hai; yahan sirf itna: MCP tools bhi isi advisor chain ke tool loop mein aate hain, toh confirmation policy (`forTools(...)`) unpe bhi lagao. 2.1 docs mein ek "Agents" section bhi hai (`Agent<I, O>` **Incubating** mark hai, subagents, graph): production mein incubating API pe bharosa soch samajh ke.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U20, J2, J8): 2.1.0 mein naya: session memory, tool call confirmation, `OpenAiResponsesChatModel` (Responses API, `OpenAiChatModel` ke saath), `DecisionModel` API, `VectorStore.upsert(...)` apne embeddings ke saath, `AssistantMessage`/`UserMessage` ka content ordered `MessagePart`s (`TextPart`, `ReasoningPart`, `ToolCallPart` ...), streaming mein partial tool-call parts. Anthropic module Java SDK 3.8.0 aur API `2026-10-21` pe: `temperature`/`topP`/`topK` ab **WARN log ke saath discard** hote hain, aur key `Authorization: Bearer` header mein jaati hai (proxies/allowlists update karo).
:::

## LangChain4j: `AiServices` aur annotated interfaces

### Interface likho, proxy pao

LangChain4j ka core idea Spring Data repositories jaisa hai: tum ek Java **interface** declare karte ho, annotations se prompt batate ho, aur `AiServices` uska ek **proxy** bana deta hai jo input ko messages mein badalta hai, `ChatModel` call karta hai, aur reply ko tumhare return type mein map karta hai. Docs khud kehti hain: "AiServices creates a proxy object implementing this interface. Currently, it uses reflection."

```java nocheck
// Sketch: LangChain4j AI Services (names from the LangChain4j docs).
enum Priority { LOW, MEDIUM, HIGH }

interface SupportAssistant {
    @SystemMessage("You are the ExampleShop support assistant. Answer in one sentence.")
    String chat(@MemoryId String userId, @UserMessage String message);

    @SystemMessage("Classify the ticket. Reply with one word: LOW, MEDIUM or HIGH.")
    @UserMessage("Ticket: {{text}}")
    Priority classify(@V("text") String text);            // enum return type: the proxy maps the reply

    @UserMessage("Extract the order issue from: {{it}}")
    OrderIssue extract(String text);                      // POJO/record: JSON from the model, parsed for you
}

ChatModel model = OpenAiChatModel.builder()
        .apiKey(System.getenv("OPENAI_API_KEY"))             // from the environment / secret store
        .modelName(config.modelName())
        .build();

SupportAssistant assistant = AiServices.builder(SupportAssistant.class)
        .chatModel(model)
        .chatMemoryProvider(memoryId -> MessageWindowChatMemory.withMaxMessages(10))   // one memory per @MemoryId
        .tools(new OrderTools())
        .build();
```

Annotations ka chhota map:

| Annotation / API | Kaam |
|---|---|
| `@SystemMessage("...")` ya `@SystemMessage(fromResource = "...")` | System prompt. Method pe ho toh interface wale ko override karta hai; parent interface ka child ko inherit nahi hota |
| `@UserMessage("... {{it}} ...")` | User prompt template; `{{it}}` single argument ke liye, ya named `{{var}}` |
| `@V("name")` | Parameter ko template variable se jodta hai (Spring Boot ya Quarkus ke saath zaroori nahi, kyunki wahan parameter names mil jaate hain) |
| `@MemoryId` | Kis conversation ki memory use ho (per user / per chat) |
| Return types | `String`, enum, `boolean`, POJO/record, `List<...>`, `Result<T>` (content + metadata jaise token usage aur RAG sources), `TokenStream` (streaming) |
| `.tools(...)`, `.contentRetriever(...)`, `.retrievalAugmentor(...)`, `.moderationModel(...)` | Tools, RAG, aur auto-moderation (flag hone pe `ModerationException`) |

### Demo: `java.lang.reflect.Proxy` se apna AiServices

Proxy ke andar kya hota hai, ye JDK ka `Proxy` + annotations + reflection hai, wahi trick jo Spring AOP mein dekhi thi ([spring-05](#/topic/spring-05)). Neeche apne annotations (`@SystemMsg`, `@UserMsg`, `@V`, `@MemoryId`, naam jaan-boojh ke alag) ke saath ek mini version: template fill, memory per id, fake model call, aur reply ko `String`, enum ya record mein map karna. Ek method mein bug hai (template ka `{{language}}` kisi parameter se nahi juda) taaki failure dikhe.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.regex.*;

public class Main {
    // ----- our own annotations, shaped like an AI-services library -----
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface SystemMsg { String value(); }
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface UserMsg { String value(); }
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.PARAMETER) @interface V { String value(); }
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.PARAMETER) @interface MemoryId { }

    enum Priority { LOW, MEDIUM, HIGH }
    record TicketSummary(String customer, String orderId, Priority priority, int items) {}

    interface SupportAssistant {
        @SystemMsg("You are the ExampleShop support assistant. Answer in one sentence.")
        @UserMsg("{{question}}")
        String chat(@MemoryId String userId, @V("question") String question);

        @SystemMsg("Classify the ticket. Reply with one word: LOW, MEDIUM or HIGH.")
        @UserMsg("Ticket: {{text}}")
        Priority classify(@V("text") String text);

        @UserMsg("Extract customer, orderId, priority and items as JSON from: {{text}}")
        TicketSummary extract(@V("text") String text);

        @UserMsg("Translate to {{language}}: {{text}}")
        String translate(@V("text") String text);              // bug: no value for {{language}}
    }

    record Msg(String role, String text) {}

    // Scripted fake model: canned replies chosen by the rendered prompt.
    static int modelCalls = 0;
    static String fakeModel(List<Msg> messages) {
        modelCalls++;
        String last = messages.get(messages.size() - 1).text();
        boolean knowsName = messages.stream().anyMatch(m -> m.text().contains("My name is Asha"));
        if (last.startsWith("My name is")) return "Nice to meet you, Asha.";
        if (last.equals("What is my name?")) return knowsName ? "Your name is Asha." : "I don't know your name yet.";
        if (last.contains("charged twice")) return "HIGH";
        if (last.contains("password reset link")) return "Urgent!";
        if (last.startsWith("Extract")) return "{\"customer\": \"Ravi\", \"orderId\": \"ES-2001\", \"priority\": \"medium\", \"items\": 3}";
        return "OK";
    }

    // The proxy: annotations -> messages -> fake model -> return type.
    static class AiServiceHandler implements InvocationHandler {
        final Map<String, List<Msg>> memories = new TreeMap<>();
        final boolean echoPrompt;
        AiServiceHandler(boolean echoPrompt) { this.echoPrompt = echoPrompt; }

        public Object invoke(Object proxy, Method method, Object[] args) {
            if (method.getDeclaringClass() == Object.class) return switch (method.getName()) {
                case "toString" -> "AiService proxy";
                case "hashCode" -> System.identityHashCode(proxy);   // never return null for a primitive
                default -> proxy == args[0];                         // equals
            };
            Map<String, Object> vars = new HashMap<>();
            String memoryId = null;
            Parameter[] params = method.getParameters();
            for (int i = 0; i < params.length; i++) {
                if (params[i].isAnnotationPresent(MemoryId.class)) memoryId = String.valueOf(args[i]);
                V v = params[i].getAnnotation(V.class);
                if (v != null) vars.put(v.value(), args[i]);
            }
            List<Msg> messages = new ArrayList<>();
            SystemMsg sys = method.getAnnotation(SystemMsg.class);
            if (sys != null) messages.add(new Msg("system", render(sys.value(), vars)));
            List<Msg> history = memoryId == null ? List.of() : memories.computeIfAbsent(memoryId, k -> new ArrayList<>());
            messages.addAll(history);
            Msg user = new Msg("user", render(method.getAnnotation(UserMsg.class).value(), vars));
            messages.add(user);
            if (echoPrompt) messages.forEach(m -> System.out.println("    sent " + m.role() + ": " + m.text()));
            String reply = fakeModel(messages);
            if (memoryId != null) { history.add(user); history.add(new Msg("assistant", reply)); }
            return convert(reply, method.getReturnType());
        }
    }

    static final Pattern VAR = Pattern.compile("\\{\\{(\\w+)}}");
    static String render(String template, Map<String, Object> vars) {
        Matcher m = VAR.matcher(template);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            if (!vars.containsKey(m.group(1)))
                throw new IllegalArgumentException("template variable '" + m.group(1) + "' has no value");
            m.appendReplacement(out, Matcher.quoteReplacement(String.valueOf(vars.get(m.group(1)))));
        }
        return m.appendTail(out).toString();
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    static Object convert(String reply, Class<?> type) {
        if (type == String.class) return reply;
        if (type == int.class || type == Integer.class) return Integer.parseInt(reply.trim());
        if (type.isEnum()) {
            String word = reply.trim().toUpperCase(Locale.ROOT);
            try { return Enum.valueOf((Class<Enum>) type, word); }
            catch (IllegalArgumentException e) {
                throw new IllegalStateException("cannot map reply '" + reply + "' to " + type.getSimpleName());
            }
        }
        if (type.isRecord()) {                               // flat JSON object -> canonical constructor
            Map<String, String> json = new HashMap<>();
            Matcher m = Pattern.compile("\"(\\w+)\"\\s*:\\s*(\"([^\"]*)\"|(-?\\d+))").matcher(reply);
            while (m.find()) json.put(m.group(1), m.group(3) != null ? m.group(3) : m.group(4));
            RecordComponent[] rc = type.getRecordComponents();
            Object[] values = new Object[rc.length];
            Class<?>[] types = new Class<?>[rc.length];
            for (int i = 0; i < rc.length; i++) {
                types[i] = rc[i].getType();
                String raw = json.get(rc[i].getName());
                if (raw == null) throw new IllegalStateException("reply has no field '" + rc[i].getName() + "'");
                values[i] = convert(raw, types[i]);
            }
            try { return type.getDeclaredConstructor(types).newInstance(values); }
            catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
        }
        throw new IllegalStateException("unsupported return type " + type.getSimpleName());
    }

    static <T> T create(Class<T> api, boolean echoPrompt) {
        return api.cast(Proxy.newProxyInstance(api.getClassLoader(), new Class<?>[]{api}, new AiServiceHandler(echoPrompt)));
    }

    public static void main(String[] args) {
        SupportAssistant debug = create(SupportAssistant.class, true);
        System.out.println("proxy class implements SupportAssistant: " + (debug instanceof SupportAssistant));
        System.out.println("1) classify, with the prompt the proxy built:");
        System.out.println("    -> " + debug.classify("I was charged twice for order ES-1042"));

        SupportAssistant assistant = create(SupportAssistant.class, false);
        System.out.println("2) memory per @MemoryId:");
        System.out.println("    u-1: " + assistant.chat("u-1", "My name is Asha"));
        System.out.println("    u-1: " + assistant.chat("u-1", "What is my name?"));
        System.out.println("    u-2: " + assistant.chat("u-2", "What is my name?"));
        System.out.println("3) record mapping (enum read case-insensitively, int parsed):");
        System.out.println("    -> " + assistant.extract("Ravi says order ES-2001 with 3 items arrived broken"));
        System.out.println("4) failures:");
        try { assistant.classify("Please send me a password reset link"); }
        catch (IllegalStateException e) { System.out.println("    classify: " + e.getMessage()); }
        int before = modelCalls;
        try { assistant.translate("Thank you"); }
        catch (IllegalArgumentException e) { System.out.println("    translate: " + e.getMessage() + " (model calls: " + (modelCalls - before) + ")"); }
        System.out.println("total model calls: " + modelCalls);
    }
}
```

```output
proxy class implements SupportAssistant: true
1) classify, with the prompt the proxy built:
    sent system: Classify the ticket. Reply with one word: LOW, MEDIUM or HIGH.
    sent user: Ticket: I was charged twice for order ES-1042
    -> HIGH
2) memory per @MemoryId:
    u-1: Nice to meet you, Asha.
    u-1: Your name is Asha.
    u-2: I don't know your name yet.
3) record mapping (enum read case-insensitively, int parsed):
    -> TicketSummary[customer=Ravi, orderId=ES-2001, priority=MEDIUM, items=3]
4) failures:
    classify: cannot map reply 'Urgent!' to Priority
    translate: template variable 'language' has no value (model calls: 0)
total model calls: 6
```

Output padho:

- Proxy ne interface implement kiya, koi class nahi likhi. Pehli call mein dikha ki annotations se **kaunsa prompt** bana: system + rendered user template. Debugging mein yahi sabse kaam ki cheez hai: "model ko asal mein kya gaya?"
- **Memory per `@MemoryId`**: `u-1` ka doosra sawaal history ke saath gaya, toh naam yaad raha; `u-2` ki memory alag hai. Ye isolation id se aati hai, isliye id server-side identity se banao, client se aayi string se nahi.
- **Record mapping**: model ne `"priority": "medium"` lowercase mein diya, converter ne enum mein badla aur `"items": 3` ko `int` banaya. Asli LangChain4j JSON ko POJO mein parse karta hai aur docs JSON mode / structured outputs on karne ki salah deti hain taaki model valid JSON hi de.
- **Failures**: model ne `Urgent!` bola jo `Priority` ka value nahi, toh mapping fail. Ye wahi "almost right" output hai jiske liye validation + bounded retry chahiye ([aie-05](#/topic/aie-05)); LangChain4j mein output guardrail ka `retry`/`reprompt` yahi kaam karta hai (neeche). Template variable missing tha toh error **model call se pehle** aaya (model calls 0): config bug pe paisa mat jalao.
- Total model calls 6: classify 1, chat 3, extract 1, failed classify 1. Translate ne model call kiya hi nahi.

### Memory

`MessageWindowChatMemory` (last N messages; docs: "mostly useful for fast prototyping") aur `TokenWindowChatMemory` (last N tokens tak; `TokenCountEstimator` chahiye; "Messages are indivisible": jo message fit na ho woh poora nikalta hai). `SystemMessage` khaas hai: hamesha rakha jaata hai aur naya aaye toh replace. Persistence ke liye apna `ChatMemoryStore` likho (`getMessages`, `updateMessages`, `deleteMessages`); window se nikla message store se bhi nikal jaata hai, toh poori chat history audit ke liye chahiye toh woh alag table mein rakho.

```java nocheck
class JdbcChatMemoryStore implements ChatMemoryStore {
    public List<ChatMessage> getMessages(Object memoryId) { return repo.load(memoryId); }
    public void updateMessages(Object memoryId, List<ChatMessage> messages) { repo.replace(memoryId, messages); }
    public void deleteMessages(Object memoryId) { repo.delete(memoryId); }
}

ChatMemoryProvider provider = memoryId -> MessageWindowChatMemory.builder()
        .id(memoryId)
        .maxMessages(20)
        .chatMemoryStore(new JdbcChatMemoryStore())
        .build();
```

Interface `ChatMemoryAccess` extend kare toh `getChatMemory(id)` aur `evictChatMemory(id)` milte hain: khatam conversations ki memory evict karo, warna `chatMemoryProvider` wali in-process memories leak hoti rahengi.

::: warn
LangChain4j docs: "AI Service should not be called concurrently for the same @MemoryId, as it can lead to corrupted ChatMemory", aur library ise rokne ka koi mechanism nahi deti. Ek user ne do tabs se ek saath message bheja toh history kharab. Ek conversation ki calls serialize karo (per-id lock ya queue), ya concurrent request ko 409 do. Spring AI session memory ki bhi yahi limit hai ("one call per session at a time"). Ye interview mein "framework ne kya **nahi** diya" ka sabse achha example hai.
:::

### Tools

```java nocheck
class OrderTools {
    @Tool("Look up the delivery status of one order of the signed-in customer. Order ids look like ES-1042.")
    String orderStatus(String orderId) {
        return orders.statusFor(currentUser.id(), orderId);     // ownership check in OUR code
    }
}
```

LangChain4j method signature se tool ka schema banata hai, model ki tool call pe arguments convert karke method chalata hai, aur loop tab tak chalata hai jab tak model final jawab na de. Tool calls ke approval ke liye `ToolCallPolicy` (jaise `ToolCallPolicy.requireApprovalFor("transferMoney")`) aur `ToolCallApprover` hain, jo `AiServices.builder(...).toolCallPolicy(...)` / `.toolCallApprover(...)` pe lagte hain. Spring Boot starter inhe **kabhi automatic wiring mein nahi jodta**: docs ke mutabik starters `1.26.0-beta36` se `@AiService` ke explicit wiring mode mein inhe jod sakte ho; 1.25.0-beta35 starter ke `@AiService` mein ye attributes nahi hain, toh tab service builder se banao. Ab dekhte hain ki "schema banana aur arguments convert karna" andar kaise hota hai.

### Demo: `@Tool` discovery aur argument conversion

Dono frameworks ka tool layer yahi karta hai: object ke methods scan karo, `@Tool` wale chuno, har parameter ke Java type se JSON Schema banao (int → integer, enum → string + allowed values, `LocalDate` → string with date format), aur model ke JSON arguments ko wapas Java types mein badal ke method chalao. Galat argument pe **exception nahi, ek error tool result** lautao taaki model khud sudhaar sake ([aie-11](#/topic/aie-11)). Confirmation wala tool chalta hi nahi.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.*;

public class Main {
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD)
    @interface Tool { String value(); boolean requiresConfirmation() default false; }
    @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.PARAMETER)
    @interface Param { String name(); String desc(); }

    enum Warehouse { BLR, DEL, PUN }

    static class ShopTools {
        int runs = 0;

        @Tool("Look up the delivery status of one order of the signed-in customer. Order ids look like ES-1042.")
        String orderStatus(@Param(name = "orderId", desc = "Order id, e.g. ES-1042") String orderId) {
            runs++;
            if (!orderId.matches("ES-\\d{4}")) throw new IllegalArgumentException("order id must look like ES-1042");
            return orderId + " is out for delivery";
        }

        @Tool("Check whether a warehouse can ship a quantity of one SKU on a date.")
        String stock(@Param(name = "sku", desc = "Product SKU") String sku,
                     @Param(name = "quantity", desc = "Units wanted, 1 to 50") int quantity,
                     @Param(name = "warehouse", desc = "Warehouse code") Warehouse warehouse,
                     @Param(name = "date", desc = "Ship date, ISO yyyy-MM-dd") LocalDate date) {
            runs++;
            return quantity + " x " + sku + " can ship from " + warehouse + " on " + date + " (" + date.getDayOfWeek() + ")";
        }

        @Tool(value = "Cancel an order. Irreversible.", requiresConfirmation = true)
        String cancelOrder(@Param(name = "orderId", desc = "Order id") String orderId) {
            runs++;
            return "cancelled " + orderId;
        }

        String internalRefundRules() { return "never exposed: no @Tool"; }
    }

    record ToolSpec(String name, String description, Method method, Object target, boolean confirm) {}

    // 1) Discovery: scan methods, build a JSON schema per tool from the Java signature.
    static Map<String, ToolSpec> discover(Object target) {
        Map<String, ToolSpec> tools = new TreeMap<>();
        for (Method m : target.getClass().getDeclaredMethods()) {
            Tool t = m.getAnnotation(Tool.class);
            if (t == null) continue;
            m.setAccessible(true);
            tools.put(m.getName(), new ToolSpec(m.getName(), t.value(), m, target, t.requiresConfirmation()));
        }
        return tools;
    }

    static String jsonType(Class<?> c) {
        if (c == int.class || c == long.class || c == Integer.class) return "\"type\":\"integer\"";
        if (c == double.class || c == Double.class) return "\"type\":\"number\"";
        if (c == boolean.class) return "\"type\":\"boolean\"";
        if (c.isEnum()) {
            StringJoiner j = new StringJoiner(",", "\"type\":\"string\",\"enum\":[", "]");
            for (Object e : c.getEnumConstants()) j.add("\"" + e + "\"");
            return j.toString();
        }
        if (c == LocalDate.class) return "\"type\":\"string\",\"format\":\"date\"";
        return "\"type\":\"string\"";
    }

    static String schema(ToolSpec s) {
        StringJoiner props = new StringJoiner(",");
        StringJoiner required = new StringJoiner(",");
        for (Parameter p : s.method().getParameters()) {
            Param a = p.getAnnotation(Param.class);
            props.add("\"" + a.name() + "\":{" + jsonType(p.getType()) + ",\"description\":\"" + a.desc() + "\"}");
            required.add("\"" + a.name() + "\"");
        }
        return "{\"name\":\"" + s.name() + "\",\"input_schema\":{\"type\":\"object\",\"properties\":{" + props
                + "},\"required\":[" + required + "]}}";
    }

    // 2) Execution: model's JSON arguments -> Java values -> method call. Errors become tool results, not crashes.
    static String execute(Map<String, ToolSpec> tools, String name, String argsJson) {
        ToolSpec spec = tools.get(name);
        if (spec == null) return "ERROR unknown tool '" + name + "'. Available: " + tools.keySet();
        if (spec.confirm()) return "PENDING_CONFIRMATION " + name + " " + argsJson + " (not run)";
        Map<String, String> raw = new HashMap<>();
        Matcher m = Pattern.compile("\"(\\w+)\"\\s*:\\s*(\"([^\"]*)\"|(-?[\\d.]+))").matcher(argsJson);
        while (m.find()) raw.put(m.group(1), m.group(3) != null ? m.group(3) : m.group(4));
        Parameter[] params = spec.method().getParameters();
        Object[] values = new Object[params.length];
        for (int i = 0; i < params.length; i++) {
            String pname = params[i].getAnnotation(Param.class).name();
            String v = raw.get(pname);
            if (v == null) return "ERROR missing argument '" + pname + "'";
            try {
                values[i] = convert(v, params[i].getType());
            } catch (RuntimeException e) {
                return "ERROR argument '" + pname + "': " + e.getMessage();
            }
        }
        try {
            return "OK " + spec.method().invoke(spec.target(), values);
        } catch (InvocationTargetException e) {             // the tool itself threw
            return "ERROR " + name + " failed: " + e.getCause().getMessage();
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    static Object convert(String v, Class<?> type) {
        if (type == String.class) return v;
        if (type == int.class) {
            try { return Integer.parseInt(v); }
            catch (NumberFormatException e) { throw new IllegalArgumentException("expected integer, got \"" + v + "\""); }
        }
        if (type.isEnum()) {
            try { return Enum.valueOf((Class<Enum>) type, v); }
            catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("expected one of " + Arrays.toString(type.getEnumConstants()) + ", got \"" + v + "\"");
            }
        }
        if (type == LocalDate.class) {
            try { return LocalDate.parse(v); }
            catch (DateTimeParseException e) { throw new IllegalArgumentException("expected yyyy-MM-dd, got \"" + v + "\""); }
        }
        throw new IllegalArgumentException("unsupported type " + type.getSimpleName());
    }

    public static void main(String[] args) {
        ShopTools shop = new ShopTools();
        Map<String, ToolSpec> tools = discover(shop);
        System.out.println("tools sent to the model:");
        tools.values().forEach(s -> System.out.println("  " + schema(s)));
        System.out.println();

        String[][] calls = {
                {"orderStatus", "{\"orderId\": \"ES-1042\"}"},
                {"stock", "{\"sku\": \"KB-77\", \"quantity\": 4, \"warehouse\": \"PUN\", \"date\": \"2026-12-21\"}"},
                {"stock", "{\"sku\": \"KB-77\", \"quantity\": \"two\", \"warehouse\": \"PUN\", \"date\": \"2026-12-21\"}"},
                {"stock", "{\"sku\": \"KB-77\", \"quantity\": 4, \"warehouse\": \"Pune\", \"date\": \"2026-12-21\"}"},
                {"stock", "{\"sku\": \"KB-77\", \"quantity\": 4, \"warehouse\": \"PUN\", \"date\": \"21/12/2026\"}"},
                {"orderStatus", "{}"},
                {"orderStatus", "{\"orderId\": \"1042\"}"},
                {"cancelOrder", "{\"orderId\": \"ES-1042\"}"},
                {"internalRefundRules", "{}"},
        };
        for (String[] c : calls) System.out.println(c[0] + " -> " + execute(tools, c[0], c[1]));
        System.out.println();
        System.out.println("tool methods actually run: " + shop.runs);
    }
}
```

```output
tools sent to the model:
  {"name":"cancelOrder","input_schema":{"type":"object","properties":{"orderId":{"type":"string","description":"Order id"}},"required":["orderId"]}}
  {"name":"orderStatus","input_schema":{"type":"object","properties":{"orderId":{"type":"string","description":"Order id, e.g. ES-1042"}},"required":["orderId"]}}
  {"name":"stock","input_schema":{"type":"object","properties":{"sku":{"type":"string","description":"Product SKU"},"quantity":{"type":"integer","description":"Units wanted, 1 to 50"},"warehouse":{"type":"string","enum":["BLR","DEL","PUN"],"description":"Warehouse code"},"date":{"type":"string","format":"date","description":"Ship date, ISO yyyy-MM-dd"}},"required":["sku","quantity","warehouse","date"]}}

orderStatus -> OK ES-1042 is out for delivery
stock -> OK 4 x KB-77 can ship from PUN on 2026-12-21 (MONDAY)
stock -> ERROR argument 'quantity': expected integer, got "two"
stock -> ERROR argument 'warehouse': expected one of [BLR, DEL, PUN], got "Pune"
stock -> ERROR argument 'date': expected yyyy-MM-dd, got "21/12/2026"
orderStatus -> ERROR missing argument 'orderId'
orderStatus -> ERROR orderStatus failed: order id must look like ES-1042
cancelOrder -> PENDING_CONFIRMATION cancelOrder {"orderId": "ES-1042"} (not run)
internalRefundRules -> ERROR unknown tool 'internalRefundRules'. Available: [cancelOrder, orderStatus, stock]

tool methods actually run: 3
```

Output padho:

- **Schemas**: `internalRefundRules` mein `@Tool` nahi, toh model ko dikha hi nahi. `warehouse` enum se `"enum":["BLR","DEL","PUN"]` bana, `date` ko `"format":"date"`. Tool descriptions aur parameter descriptions hi model ka manual hain ([aie-11](#/topic/aie-11)).
- **Parameter names**: humne `@Param(name = ...)` likha. Reflection se Java parameter ka naam tabhi milta hai jab code `-parameters` flag ke saath compile ho, warna `arg0`, `arg1`. Isi wajah se frameworks ya toh annotation maangte hain ya build mein ye flag (Spring Boot ka Gradle/Maven setup aam taur pe on rakhta hai). Schema mein `arg0` dikhe toh pehli cheez yahi check karo.
- **Conversion errors**: `"two"` integer nahi, `"Pune"` enum value nahi, `21/12/2026` ISO date nahi. Teeno pe method nahi chala, aur model ko saaf message gaya jismein allowed values hain, taaki agle round mein sahi arguments de.
- **Description validation nahi hai**: `quantity` ki description "1 to 50" kehti hai, par code ye check nahi karta; 500 bhi chal jaata. Business validation, ownership aur limits tool ke andar tumhara code karta hai, schema nahi.
- **Tool ke andar exception** (`1042` galat format) bhi error result bana, crash nahi. **`cancelOrder`** confirmation wala hai, isliye `PENDING_CONFIRMATION` aur run count nahi badha: 3 methods hi chale.

### RAG

LangChain4j mein "Easy RAG" (`langchain4j-easy-rag`) sabse chhota raasta hai: documents load karo, `EmbeddingStoreIngestor.ingest(documents, embeddingStore)` se split + embed + store, aur AI service pe `.contentRetriever(EmbeddingStoreContentRetriever.from(embeddingStore))`. Iska splitter aur embedding model SPI se aate hain, aur embedding model **in-process** chalta hai (ONNX Runtime), bina kisi external service ke. Advanced RAG `RetrievalAugmentor` se: `DefaultRetrievalAugmentor` = query transformer → query router → content retrievers → content aggregator → content injector, aur default aggregator kai retrievers ke results **Reciprocal Rank Fusion** se jodta hai (RRF [aie-10](#/topic/aie-10) mein). `EmbeddingStore` ke integrations bahut hain (pgvector, Qdrant, Milvus ...). Docs ek "RAG as a tool" pattern bhi dikhati hain: retriever ko `@Tool` mein lapeto taaki model tabhi search kare jab zaroorat ho ("Hello" pe retrieval ka kharcha nahi).

```java nocheck
List<Document> documents = FileSystemDocumentLoader.loadDocuments("/srv/exampleshop/policies");
InMemoryEmbeddingStore<TextSegment> embeddingStore = new InMemoryEmbeddingStore<>();
EmbeddingStoreIngestor.ingest(documents, embeddingStore);          // Easy RAG: split + embed + store

PolicyAssistant assistant = AiServices.builder(PolicyAssistant.class)
        .chatModel(model)
        .contentRetriever(EmbeddingStoreContentRetriever.from(embeddingStore))
        .build();
```

::: note
**Current as of Dec 2026** (docs/ai-facts.md U26): Easy RAG ka default in-process embedding model **bge-small-en-v1.5** hai (docs ke mutabik quantized version ~24 MB). Easy RAG prototype ke liye hai; production mein chunking, embedding model aur store khud chuno ([aie-09](#/topic/aie-09)).
:::

### Streaming aur cancellation

Low level pe `StreamingChatModel.chat(request, handler)` with `onPartialResponse`, `onCompleteResponse`, `onError`. AI service level pe return type `TokenStream`:

```java nocheck
interface StreamingAssistant { TokenStream chat(String message); }

// LangChain4j 1.25.0 (latest release)
TokenStream tokenStream = assistant.chat(question);     // an input guardrail failure is thrown HERE, synchronously
tokenStream
        .onPartialResponseWithContext((partial, ctx) -> {
            if (stopRequested.get()) ctx.streamingHandle().cancel();   // 1.25.0: cancel from inside a callback
            else sse.send(partial.text());
        })
        .onCompleteResponse(response -> sse.complete())
        .onError(error -> sse.completeWithError(error))   // model-call failures arrive HERE, not as an exception
        .start();
```

Do baatein jo bugs banati hain: (1) `onError` lagaya toh **model call ki failure** (invalid request, provider 5xx) `start()` se throw nahi hoti, `onError` mein aati hai; try/catch use nahi pakdega, aur agar `onError` mein client ko error forward nahi kiya toh browser timeout tak latka rahega. (2) Cancel: 1.25.0 mein `TokenStream` pe `cancel()` method nahi hai; callback ke `context.streamingHandle().cancel()` se rokte ho. Cancel ke baad billing ka sach vendor pe hai ([aie-20](#/topic/aie-20)). Reactor chahiye toh `langchain4j-reactor` se `Flux<String>`.

::: warn
**Current as of Dec 2026**: LangChain4j ki docs site abhi agle release ka behaviour dikhati hai (woh starters `1.26.0-beta36` ka zikr karti hai), jabki Maven Central pe latest 1.25.0 hai. Docs mein `tokenStream.cancel()` "from any thread" aur `onCancelled(...)` callback hai (cancel ke baad koi aur callback nahi), aur input guardrail ya retriever ki failure bhi `onError` mein jaati hai. **1.25.0 jar mein ye nahi hai**: `TokenStream` ka `cancel()`/`onCancelled` exist nahi karta, aur input guardrail ka `InputGuardrailException` AI service method call (`assistant.chat(q)`) se hi throw hota hai, `onError` mein nahi. Isliye streaming endpoint dono raaste handle kare: method call ke around try/catch (guardrail) **aur** `onError` (model failure). Upgrade pe ye behaviour badlega: contract test likho.
:::

### Guardrails

LangChain4j core mein input aur output guardrails built-in hain:

```java nocheck
class NoOrderIdLeak implements OutputGuardrail {
    @Override
    public OutputGuardrailResult validate(AiMessage responseFromLLM) {
        if (responseFromLLM.text().matches("(?s).*ES-\\d{4}.*") && !allowedToShowOrders())
            return reprompt("Order id in answer", "Answer again without any order ids.");
        return success();
    }
}

interface SupportAssistant {
    @OutputGuardrails(value = NoOrderIdLeak.class, maxRetries = 3)
    String chat(String question);
}
```

| Input guardrail outcome | Matlab |
|---|---|
| `success()` | Aage badho |
| `successWith(text)` | User message rewrite karke aage (redaction) |
| `failure(...)` | Invalid, par baaki guardrails bhi chalao (saari problems jama karo); LLM call nahi |
| `fatal(...)` | Wahin ruko, `InputGuardrailException` |

Output guardrails mein do aur outcomes: `retry(...)` (same prompt se LLM dobara) aur `reprompt(..., newPrompt)` (ek extra instruction jod ke). Trap: `maxRetries` **pehle response ko bhi ginta hai** ("at most maxRetries - 1 retries or reprompts"), default 2 matlab sirf ek retry; ye chat model ke `maxRetries` se ulta hai jo sirf pehli call ke baad ki retries ginta hai. Builder pe set guardrails method annotation se jeette hain, method wale class wale se, aur alag jagah ke guardrails **combine nahi** hote. Guardrails ka design [aie-18](#/topic/aie-18) mein.

### Observability: listeners

```java nocheck
ChatModelListener listener = new ChatModelListener() {
    @Override
    public void onResponse(ChatModelResponseContext ctx) {
        TokenUsage usage = ctx.chatResponse().tokenUsage();
        metrics.recordTokens(ctx.invocationId(), usage);     // feed Micrometer / OTel yourself
    }
};

ChatModel model = OpenAiChatModel.builder()
        .apiKey(System.getenv("OPENAI_API_KEY"))
        .modelName(config.modelName())
        .listeners(List.of(listener))
        .build();
```

`ChatModelListener` (`onRequest`, `onResponse`, `onError`) har model call pe chalta hai aur events mein OTel GenAI conventions wale attributes hote hain (model, token usage, finish reason ...). AI service level ke events (`AiServiceListener`: invocation complete, tool executed ...) se `invocationId` aur `chatMemoryId` jod ke per-conversation cost nikaal sakte ho. Farak Spring AI se: wahan observations auto-configured aate hain; LangChain4j core mein tum listener se khud Micrometer/OTel tak pahunchaate ho (Spring Boot / Quarkus integrations kuch wiring dete hain). Trace ka design [aie-19](#/topic/aie-19).

### Agentic module

`langchain4j-agentic` agents ko bhi interfaces banata hai: `@Agent(description, outputKey)` wala method, `AgenticServices.agentBuilder(...)` se build, aur agents ek shared `AgenticScope` ke through data dete-lete hain. Workflow builders: `sequenceBuilder`, `loopBuilder`, `parallelBuilder`, `conditionalBuilder`, plus `supervisorBuilder`, `plannerBuilder`, `humanInTheLoopBuilder`.

```java nocheck
UntypedAgent triage = AgenticServices.sequenceBuilder()
        .subAgents(classifier, policyLookup, replyWriter)    // each built with agentBuilder(...)
        .outputKey("reply")
        .build();
String reply = (String) triage.invoke(Map.of("ticket", ticketText));
```

`langchain4j-agentic-patterns` mein ek **confidence cascade** (`ConfidenceCascadePlanner`) hai: sasta model pehle, ek decision model jawab ko threshold pe grade karta hai, kam ho toh bada model, phir insaan. Docs ki honest line: "an escalated request pays for every tier it went through, plus one decision call for each graded answer". Router vs cascade ka cost hisaab [aie-19](#/topic/aie-19), workflow vs agent [aie-12](#/topic/aie-12).

::: note
**Current as of Dec 2026** (docs/ai-facts.md U30, M8, U28, U29): `langchain4j-agentic` abhi **beta** hai ("-beta version: their API can still change"), version 1.25.0-beta35. Confidence cascade experimental `DecisionModel` API pe bana hai. Guardrails aur listeners core mein hain.
:::

### Spring Boot aur Quarkus ke saath

**Spring Boot**: starter interfaces pe `@AiService` dhoondhta hai aur unka bean bana deta hai, context ke components (`ChatModel`, `StreamingChatModel`, `ChatMemory`/`ChatMemoryProvider`, `ContentRetriever`, `RetrievalAugmentor`, `ToolProvider`, aur `@Component` classes ke `@Tool` methods) auto-wire karke. Ek type ke do components hon (OpenAI aur Ollama dono) toh app **start nahi hoti**: tab `@AiService(wiringMode = EXPLICIT, chatModel = "openAiChatModel")`.

```java nocheck
@AiService
interface Assistant {
    @SystemMessage("You are a polite assistant")
    String chat(String userMessage);
}

@RestController
class AssistantController {
    private final Assistant assistant;
    AssistantController(Assistant assistant) { this.assistant = assistant; }

    @GetMapping("/chat")
    String chat(@RequestParam String message) { return assistant.chat(message); }
}
```

```properties
langchain4j.open-ai.chat-model.api-key=${OPENAI_API_KEY}
langchain4j.open-ai.chat-model.model-name=${ASSISTANT_MODEL}
langchain4j.open-ai.chat-model.log-requests=false
```

**Quarkus** (`io.quarkiverse.langchain4j`): interface pe `@RegisterAiService` (jaise `@RegisterAiService(tools = OrderTools.class)`), aur AI service default mein **request-scoped** hai. Docs: "Memory is request-scoped by default", matlab ek HTTP request khatam, uski chat memory khatam; multi-turn chat ke liye memory provider configure karna padta hai. Spring developer ke liye ye surprise hai, kyunki wahan bean singleton hota hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U23): Spring Boot 4 ke liye starters ka naam alag hai: `langchain4j-spring-boot4-starter` aur `langchain4j-{integration}-spring-boot4-starter` (jaise `langchain4j-open-ai-spring-boot4-starter`); Spring Boot 3 ke liye `...-spring-boot-starter`. Starters 1.25.0-beta35 hain. Quarkus LangChain4j 2.0.0 (2.1.0.CR1 13 Dec 2026). Galat starter (Boot 3 wala Boot 4 app mein) startup pe ajeeb errors deta hai: pehle artifact naam check karo.
:::

## Spring AI vs LangChain4j: side by side

| Concern | Spring AI 2.x | LangChain4j |
|---|---|---|
| Main abstraction | `ChatClient` fluent API + ordered advisor chain | `AiServices`: annotated interface → proxy |
| Programming style | Imperative call chain; Reactor `Flux` for streaming | Declarative interface; `TokenStream` (ya `Flux` via `langchain4j-reactor`) |
| Framework tie | Spring Boot 4 ke saath bana (auto-config, Micrometer, Actuator) | Plain Java; Spring Boot aur Quarkus integrations alag modules |
| Memory | Session memory (2.1+, event log + compaction); legacy `ChatMemory` deprecated | `MessageWindowChatMemory`, `TokenWindowChatMemory`, `ChatMemoryStore`, `@MemoryId` |
| RAG | `VectorStore` + `QuestionAnswerAdvisor` / modular `RetrievalAugmentationAdvisor` | `EmbeddingStore` + `ContentRetriever` / `RetrievalAugmentor` (RRF aggregator); Easy RAG |
| Tools | `@Tool`, `ToolCallingAdvisor` loop, confirmation policy (2.1) | `@Tool`, built-in loop, `ToolCallPolicy` / `ToolCallApprover` |
| Structured output | `entity(...)` + `validateSchema()` / `useProviderStructuredOutput()` | Return type = POJO/enum/record; JSON mode model pe |
| Guardrails | `SafeGuardAdvisor` (substring), `DecisionModel`, moderation; apne advisors | `InputGuardrail` / `OutputGuardrail` with retry/reprompt |
| Observability | Micrometer observations auto-configured (advisors as nested spans) | `ChatModelListener`, `AiServiceListener`; wiring tumhari |
| Retry | `spring.ai.retry.*` sirf kuch providers; OpenAI/Anthropic = SDK retries | Model builder ka `maxRetries` |
| Fallback to another vendor | Built-in nahi: kai `ChatClient`s ya gateway | Built-in nahi: apna code, gateway, ya cascade pattern (agentic) |
| MCP | Client + server, `@McpTool` annotations ([aie-13](#/topic/aie-13)) | MCP support (docs mein MCP client aur "Building a Java MCP server" sections) |
| Agents | "Agents" docs section, `Agent<I, O>` incubating | `langchain4j-agentic` (beta): workflows, supervisor, planner, cascade |

Dono mein **common** kya hai, aur interview mein yahi asli point hai: dono ke paas default conversation id nahi, dono ek conversation pe concurrent calls se nahi bachaate, dono vendor-level fallback nahi dete, dono ka schema tumhari business validation nahi hai, aur dono mein prompt/response content default mein log nahi hota (ya tum listener se khud karte ho). Framework plumbing deta hai; correctness, security aur cost control tumhare design mein hai.

## Kaise chunein

Ek seedhi decision list:

1. **App already Spring Boot 4 pe hai, team Spring jaanti hai, Actuator/Micrometer se monitor hota hai** → Spring AI. Advisors Spring ke filter/interceptor jaisa mental model hai, observability free milti hai, aur `VectorStore` abstraction kai DBs pe chalti hai.
2. **Quarkus app, ya plain Java library/CLI, ya Spring Boot ka version pin hai (Boot 3 pe atke ho)** → LangChain4j. Spring AI 2.x Boot 4 maangta hai; LangChain4j ke Boot 3 aur Boot 4 dono starters hain.
3. **Sirf ek-do calls hain (classify, extract, summarise), ek vendor** → vendor SDK + apna chhota port. Framework ka dependency weight aur upgrade churn us kaam ke liye zyada hai.
4. **Agent-heavy workflows** → LangChain4j agentic module ya ek dedicated agent framework; Spring AI ka `Agent<I, O>` abhi incubating hai. Par pehle socho, workflow kaafi hai kya ([aie-12](#/topic/aie-12)).
5. **Platform team, kai services, kai vendors** → framework jo bhi ho, vendor keys, routing, quotas aur fallback ek **gateway** mein ([gsd-d05](#/topic/gsd-d05)); services gateway ko ek OpenAI-compatible endpoint ki tarah dekhti hain.

Teen chhote scenarios jo interview mein aate hain:

- *"Banking app, Spring Boot 4, support assistant jo RAG + 3 read-only tools + ek 'block card' tool use kare."* Spring AI: `QuestionAnswerAdvisor` with tenant filter, `@Tool` methods jinme ownership check, "block card" pe `requiresConfirmation = true`, session memory JDBC pe, `SafeGuardAdvisor` sirf pehli layer aur asli check `DecisionModel`/moderation, observations Prometheus mein, aur fallback gateway pe.
- *"Quarkus microservice jo har incoming email ko 5 categories mein classify kare."* LangChain4j `@RegisterAiService` with enum return type; memory ki zaroorat nahi (request-scoped default theek hai); output guardrail jo category set ke bahar wala jawab `retry` kare; har call ka token usage `ChatModelListener` se.
- *"Ek batch job, raat ko 2 lakh product descriptions rewrite."* Framework nahi chahiye: vendor SDK ka batch API ([aie-05](#/topic/aie-05)), `custom_id` per row, ek eval sample ([aie-15](#/topic/aie-15)).

::: interview
"Tumne Spring AI kyun chuna, LangChain4j kyun nahi?" Strong answer: "Hamari services Spring Boot 4 pe thi aur ops Micrometer/Prometheus pe. Spring AI ka advisor chain hamare filter-chain mental model se match karta tha, observations bina code ke mil gaye, aur `VectorStore` ke peeche pgvector rakh ke baad mein switch ki aazadi thi. LangChain4j ka interface style mujhe pasand hai aur Quarkus ya non-Spring code mein main wahi lunga. Dono mein jo nahi milta woh maine khud banaya: per-conversation call serialization, ownership checks tools ke andar, vendor fallback gateway pe, aur evals CI mein. Aur business code ek port ke peeche hai, toh 2.1 ke memory deprecation jaisa change ek adapter tak simit raha."
:::

## Testing

Teen layers, sasti se mehngi:

1. **Unit tests bina model ke.** Business logic aur tools normal Java hain: ownership checks, validators, argument conversion, idempotency ([aie-11](#/topic/aie-11)). Domain port (`TicketTriage`) ka ek fake implementation banao jo canned jawab de, jaise is chapter ke saare demos. Advisors bhi isi tarah test hote hain: ek fake next step do aur dekho ki advisor ne request/response mein kya badla, ya chain ko short-circuit kiya.
2. **Contract tests.** Real provider ke response shapes (tool call, refusal, truncation, empty text) ko recorded fixtures ki tarah rakho aur check karo ki tumhara code unhe sahi handle karta hai: `FinishReasonCategory.FILTERED` pe kya hota hai, `ContentFilteredException` pakda gaya ya nahi, tool call bina result ke history mein toh nahi gaya. Vendor ya framework upgrade pe yahi tests sabse pehle toot-te hain, aur yahi chahiye.
3. **Evals in CI.** Ek golden dataset pe asli model chalao (kam frequency pe, budget ke saath), aur prompt/model/framework change pe regression gate ([aie-15](#/topic/aie-15), [aie-16](#/topic/aie-16)). Ye "kya jawab sahi hai" napta hai; unit tests sirf "code sahi chala" napte hain.

Spring AI docs mein "Evaluation and Testing" section hai (evaluators, LLM-as-a-judge, Testcontainers, Docker Compose dev services); Spring AI 2.1 ka `OpenAiConnectionDetails` OpenAI models ko container mein chal rahe ek OpenAI-compatible server pe point karne ka hook hai (docs: "for example via Testcontainers or Docker Compose"), toh integration test bina vendor key ke chal sakta hai. Testcontainers ka basic [spring-17](#/topic/spring-17) mein. Ek rule: CI ka koi test asli vendor API key ke bina fail na ho; real-model evals alag, labelled job mein.

## Upgrade ka dard aur migration tips

AI frameworks normal Spring libraries se bahut tez badalte hain. Pichhle ek saal ki list hi dekh lo:

| Change | Kya tootega | Kya karo |
|---|---|---|
| Spring AI 2.x ko Spring Boot 4 chahiye (2.1 → Boot 4.2), Jackson 3 | Boot 3 app seedha upgrade nahi kar sakta | Pehle Boot 4 migration ([spring-18](#/topic/spring-18)), phir Spring AI |
| `ChatMemory` + `MessageChatMemoryAdvisor` deprecated (2.1), removal 3.0 | Abhi kuch nahi; 3.0 pe compile error | Naya code session memory pe; mapping page follow karo; store availability check karo |
| Anthropic module SDK 3.x + API `2026-10-21` | `temperature`/`topP`/`topK` chupchaap discard (sirf WARN log); auth header badla | Config se sampling hatao, effort pe jao; proxy allowlists update |
| `entity()` filtered response pe `ContentFilteredException` (2.1) | Purana parse-error handling naya exception nahi pakdega | `ContentFilteredException` catch karo |
| Message content ab ordered `MessagePart`s (2.1) | Reasoning/tool-call metadata keys deprecated; purane chat memory se replay pe thinking blocks khote hain | `getReasoning()` aur parts padho, custom `ChatModel` complete `ToolCallPart` emit kare |
| LangChain4j Boot 4 starters ka naya naam (`-spring-boot4-starter`) | Galat starter, startup errors | Artifact naam match karo |
| LangChain4j integration/agentic modules `-beta` | Minor version pe API badal sakti hai | Beta APIs ko apne adapter ke peeche rakho |

Migration tips jo kaam aate hain:

- **BOM pin karo** (`spring-ai-bom`, LangChain4j BOM) aur ek hi upgrade PR mein framework + Boot + vendor SDK mat badlo; ek-ek karke, har step pe contract tests + eval gate.
- **Upgrade notes padho, sirf changelog nahi.** Spring AI ke "Upgrading to 2.1" page mein woh silent changes hain (jaise discarded sampling params) jo compile error nahi dete.
- **Deprecation warnings ko CI mein dikhao** (`-Xlint:deprecation`), taaki 3.0 aane se pehle list taiyaar ho.
- **Behaviour diff naapo**: framework upgrade prompt assembly badal sakta hai (memory order, system message placement, retrieval template). Same golden set pe pehle aur baad ka output aur token count compare karo.
- **Port ke peeche raho**: business code `ChatClient` ya `AiServices` ko seedha na chhue; framework-specific cheezein (advisors, guardrails, listeners) ek infrastructure package mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md U31, M8): JVM pe aur agent frameworks bhi hain: Google **ADK for Java** (`com.google.adk:google-adk` 2.0.1, Apache-2.0), JetBrains **Koog** (`ai.koog:koog-agents-jvm` 1.4.0, Apache-2.0, Java aur Kotlin), **Embabel** (`com.embabel.agent:embabel-agent-api` 1.5.5, Apache-2.0, Kotlin mein, Rod Johnson ka, GOAP planning), aur **Semantic Kernel for Java** 1.5.0 (MIT; Microsoft ka naya Agent Framework sirf Python aur .NET hai). Interview ke liye itna kaafi hai ki options hain; depth Spring AI aur LangChain4j ki chahiye.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: retry config jo kuch nahi karta

Team ne OpenAI model ke liye `spring.ai.retry.max-attempts=2` set kiya taaki user-facing latency bounded rahe. Load test mein 429 pe calls phir bhi alag pattern se retry ho rahi hain. Kyun?

**Answer**: `spring.ai.retry.*` sirf kuch integrations (DeepSeek, Google GenAI, Mistral, Ollama ...) pe lagta hai. OpenAI aur Anthropic models apne SDK ki retry use karte hain, jo `spring.ai.openai.max-retries` / `spring.ai.anthropic.max-retries` se set hoti hai. Sahi property set karo, aur apni overall deadline alag rakho.

### Trap 2: system prompt mein "password"

`SafeGuardAdvisor` mein `"password"` blocked word hai. System prompt mein likha: "Never ask the customer for their password." Kya hoga?

**Answer**: Har call block. SafeGuard ka check prompt ke saare messages pe substring match hai, system message aur history samet. Blocked words ko apne prompts se mel khaate na rakho, aur asli guardrail decision/moderation model pe banao.

### Trap 3: tool loop aur mehenga advisor

Ek custom advisor jo har call pe ek external compliance API (paid, per request) call karta hai, order `0` pe register hua. Tool-heavy conversations mein bill 3-4 guna. Kyun?

**Answer**: Order 0 `ToolCallingAdvisor` (`HIGHEST_PRECEDENCE + 300`) ke **baad** hai, matlab tool loop ke andar: har tool round pe chalta hai. Jo kaam ek call mein ek baar chahiye, use loop se pehle wala order do (`HIGHEST_PRECEDENCE + 300` se chhota, aur doosre advisors ke order se alag, kyunki same order = undefined), aur advisor ko repeatable/idempotent banao kyunki retries poori chain dobara chalati hain.

### Trap 4: do tabs, ek conversation

User ne do browser tabs se ek hi chat mein ek saath do messages bheje. Backend LangChain4j AI service with `@MemoryId` hai. Kya hoga?

**Answer**: Docs ke mutabik same `@MemoryId` pe concurrent calls `ChatMemory` corrupt kar sakti hain, aur library ise rokti nahi. History mein messages interleave ya kho sakte hain. Per-conversation lock/queue lagao ya doosri request ko reject karo. Spring AI session memory ki bhi yahi limit hai.

### Trap 5: `content()` aur paused tool call

Spring AI 2.1 mein ek tool `requiresConfirmation = true` hai. Code `chatClient.prompt()...call().content()` use karta hai. Model ne woh tool maanga. User ko kya dikhega?

**Answer**: Loop ruk gaya, tool nahi chala, aur `content()` paused reply ka text deta hai jo aksar khaali hota hai, bina kisi sign ke ki confirmation pending hai. `chatResponse()` padho aur `ToolCallDecisions.awaitingDecision(reply)` check karo, phir decisions ke saath `executeToolCalls(...)`.

### Trap 6: Anthropic temperature

Spring AI 2.1 upgrade ke baad Anthropic model ke jawab zyada "creative" lag rahe hain, jabki config mein `temperature: 0.1` hai. Koi error nahi. Kyun?

**Answer**: Spring AI 2.1 ka Anthropic module API `2026-10-21` pe hai jahan sampling params hata diye gaye; module `temperature`/`topP`/`topK` ko WARN log ke saath **discard** karta hai. Config ab kuch nahi kar raha. Behaviour prompt aur effort se control karo, aur upgrade notes + WARN logs padho.

### Trap 7: LangChain4j `TokenStream` aur try/catch

Streaming endpoint pe `try { assistant.chat(q).onPartialResponse(...).onError(e -> log.warn(...)).start(); } catch (Exception e) { return error(); }`. Provider ne 503 lautaya (model call fail). Browser ko kya mila?

**Answer**: Kuch nahi; request timeout tak latki. `onError` diya hai toh model call ki failure `start()` se throw nahi hoti, `onError` mein aati hai; wahan sirf log hua, client ko error forward nahi hua. `onError` mein SSE emitter ko error/complete karo. (1.25.0 mein input guardrail ki failure ulta method call se throw hoti hai aur ye try/catch use pakad leta; docs ka agla release use bhi `onError` mein bhejta hai. Dono raaste handle karo.)

### Trap 8: legacy memory aur tool calls

Spring AI app `JdbcChatMemoryRepository` + `MessageChatMemoryAdvisor` pe hai, tools bhi use karta hai. Ek user poochta hai "tumne abhi kaunsa order check kiya?" aur model ko yaad nahi. Kyun?

**Answer**: Default position pe memory advisor tool loop ke bahar hai, toh sirf user message aur final answer store hote hain, tool call/result nahi; aur `JdbcChatMemoryRepository` tool call messages support hi nahi karta. Session memory (JDBC session repository saare message types persist karta hai) pe jao, ya final answer mein zaroori facts rakho.

## Quick recap

- Teen raaste: vendor SDK + apna port (kam calls, full control), Spring AI (Boot 4 apps, advisor chain, auto observability), LangChain4j (annotated interfaces, framework-agnostic, Quarkus/Boot 3/Boot 4). Business code hamesha ek port ke peeche.
- Spring AI: `ChatClient` fluent API; `.call()` sirf mode chunta hai, terminal method model call karta hai. `FinishReasonCategory` vendor-neutral stop reason.
- Advisor chain = sorted stack (`getOrder()`), har advisor baaki chain ke around; recursive advisors (`ToolCallingAdvisor` `HIGHEST_PRECEDENCE + 300`, validation) baad wale advisors ko har round chalate hain. Advisors repeatable/idempotent hon. Same order = undefined.
- Memory: legacy `ChatMemory`/`MessageWindowChatMemory`/`MessageChatMemoryAdvisor` 2.1 se **deprecated** (3.0 mein removal); naya **session memory** = append-only event log + compaction, `SessionTurnAdvisor` loop ke bahar, `SessionMemoryAdvisor` andar, tool messages bhi. Conversation/session id required, ek session pe ek call at a time.
- RAG: `QuestionAnswerAdvisor` (filter expression per request) ya `RetrievalAugmentationAdvisor` (empty context default mein allowed nahi). Tools: `@Tool`, 2.1 confirmation (`requiresConfirmation`, `ToolCallDecisions`, stateless pause). `entity()` + `validateSchema()`; stream pe `entity()` nahi; `ContentFilteredException`.
- Observability: Micrometer observations, content default off, Boot 10% sampling, OTel naam purane. Retry: `spring.ai.retry.*` OpenAI/Anthropic pe nahi lagta (SDK retries). Vendor fallback built-in nahi.
- `SafeGuardAdvisor` = substring match sab messages pe (system + history), sirf pehli layer. `SemanticCacheAdvisor`: scope hi isolation, TTL nahi toh kabhi expire nahi.
- LangChain4j: `AiServices` proxy; `@SystemMessage`, `@UserMessage` (`{{it}}`, `{{var}}`), `@V`, `@MemoryId`; return types enum/record/`Result<T>`/`TokenStream`. Memory window/token window + `ChatMemoryStore`; same `@MemoryId` pe concurrent calls unsafe.
- LangChain4j RAG: Easy RAG (in-process embeddings), `RetrievalAugmentor` with RRF; streaming `TokenStream` (model errors `onError` mein; 1.25.0 mein guardrail error method call se throw, cancel `streamingHandle()` se; docs ka `cancel()`/`onCancelled` agla release); guardrails input/output with `retry`/`reprompt` (`maxRetries` pehla response bhi ginta hai); `ChatModelListener`; agentic module beta.
- Spring Boot: `@AiService`, ek type ke do components = startup fail → `wiringMode = EXPLICIT`; Boot 4 ke `-spring-boot4-starter`. Quarkus: `@RegisterAiService`, request-scoped memory default.
- Testing: unit (fakes) → contract (recorded shapes) → evals in CI. Upgrades: BOM pin, upgrade notes, ek-ek karke, behaviour diff naapo.

::: card
@q Java mein LLM feature banane ke teen raaste kaunse hain, aur har ek kab?
@a Vendor SDK (ya plain `HttpClient`) + apna port: ek-do simple calls, ek vendor, full control. Spring AI: app Spring Boot 4 pe hai, advisor chain, auto-configured observability, `VectorStore` portability chahiye. LangChain4j: annotated interfaces, framework-agnostic (plain Java, Quarkus, Boot 3 ya 4). Teeno mein business code ek domain port ke peeche, taaki framework badalna ek adapter ka kaam rahe.
:::

::: card
@q Spring AI mein `ChatModel` aur `ChatClient` mein kya farak hai?
@a `ChatModel` ek provider ka low-level model hai (`OpenAiChatModel`, `AnthropicChatModel` ...). `ChatClient` uske upar user-facing fluent API hai: prompt banao, advisors lagao, `call()` ya `stream()`, phir `content()`, `chatResponse()` ya `entity()`. `.call()` khud model call nahi karta; terminal method karta hai. Boot ek prototype-scoped `ChatClient.Builder` deta hai.
:::

::: card
@q Spring AI advisor chain kaise kaam karti hai?
@a Har `ChatClient` call ek chain se guzarti hai jo `getOrder()` se sorted hai (register order se nahi). Chhota order pehle chalta hai jaate waqt aur aakhri aate waqt, stack ki tarah. Har advisor baaki chain ke around chalta hai: request badlo, response badlo, kai baar chalao, ya short-circuit karo. Aakhri advisor `ChatModelCallAdvisor`/`ChatModelStreamAdvisor` model call karta hai. Memory, RAG, tool loop, validation, guardrail, cache, logging sab advisors hain.
:::

::: card
@q Recursive advisor kya hai aur iska order pe kya asar?
@a Jo advisor baaki chain ko ek call mein kai baar chalata hai: `ToolCallingAdvisor` (har tool round) aur `StructuredOutputValidationAdvisor` (schema fail pe). Uske baad wale advisors har round chalte hain, pehle wale ek baar. Isliye `SessionTurnAdvisor` loop ke bahar (`HIGHEST_PRECEDENCE + 200`) aur `SessionMemoryAdvisor` andar (`+ 1000`). Mehenga advisor galti se loop ke andar ho toh har round pe kharcha.
:::

::: card
@q Spring AI advisor ko "repeatable" kyun hona chahiye?
@a Kyunki ek user request mein advisor kai baar chal sakta hai: tool loop ke har round pe (agar loop ke baad hai), retry pe (poori chain dobara), aur tool-call confirmation ke baad resume pe. Jo advisor sirf request/response badalta hai woh naturally repeatable hai. Jo side effect karta hai (notification, charge) woh ek durable store mein pehle check kare; memory ka flag retry pe nahi bachta.
:::

::: card
@q Spring AI 2.1 mein memory ka kya badla?
@a `ChatMemory` API, `MessageWindowChatMemory`, repositories aur `MessageChatMemoryAdvisor` 2.1.0 se deprecated hain, 3.0.0 mein hatenge. Naya **session memory**: conversation ek append-only event log (`Session`, immutable `SessionEvent`s), compaction ek `COMPACTION` event jodta hai, tool calls aur results bhi store hote hain. `SessionAdvisors` do advisors banata hai: `SessionTurnAdvisor` loop ke bahar, `SessionMemoryAdvisor` andar. `VectorStoreChatMemoryAdvisor` deprecated nahi.
:::

::: card
@q Spring AI memory mein conversation id ke rules kya hain?
@a Har call pe id dena zaroori hai (`MemoryAdvisor.CONVERSATION_ID` param ya `SessionAdvisors.session(id)`); koi default nahi, warna exception. Default hota toh alag users ki history mix ho jaati. Id server pe current user/session se banao, client ki di hui string se nahi. Aur ek session pe ek waqt mein ek call: concurrent calls messages interleave kar deti hain, toh application serialize kare.
:::

::: card
@q Legacy Spring AI memory ke saath tool-using app mein kya problem aati hai?
@a `MessageChatMemoryAdvisor` default mein tool loop ke bahar hai, toh sirf user message aur final answer store hote hain, beech ke tool call/result nahi. Aur `JdbcChatMemoryRepository` tool call messages support nahi karta. Model ko baad mein yaad nahi rehta ki kaunsa tool kis argument ke saath chala. Session memory (JDBC session repository) saare message types rakhta hai.
:::

::: card
@q Spring AI 2.1 ka tool call confirmation kaise kaam karta hai?
@a Tool pe `@Tool(..., requiresConfirmation = true)` (ya `ToolCallConfirmationPolicy`). Model woh tool maange toh `ToolCallingManager` us reply ki koi call nahi chalata, `ToolCallingAdvisor` reply app ko lautata hai. App `ToolCallDecisions.awaitingDecision(reply)` se pending calls dekhti hai, insaan se har call ka `ToolCallDecision` leti hai, aur `executeToolCalls(prompt, reply, decisions)` se chalati hai. Loop wait mein kuch nahi rakhta, toh restart ke baad bhi chalta hai. `content()` pause chhupa deta hai: `chatResponse()` padho.
:::

::: card
@q Spring AI `entity()` ke saath kya-kya dhyaan rakhna hai?
@a `entity(Record.class)` ya `ParameterizedTypeReference` for lists; `spec.useProviderStructuredOutput()` schema ko API-level constraint banata hai, `validateSchema()` validate karke error ke saath retry. `stream()` pe `entity()` nahi hai: aggregate karke `BeanOutputConverter`. 2.1 se filtered/refused response jo convert na ho, `ContentFilteredException` deta hai (guardrail refusal `GuardrailRefusalException`, uska subclass). Schema-valid ka matlab sahi nahi.
:::

::: card
@q `spring.ai.retry.*` kab kaam nahi karta, aur fallback ka kya?
@a Ye `RetryTemplate` wali retry sirf kuch integrations (DeepSeek, ElevenLabs, Google GenAI, Mistral, Ollama chat, Vertex embeddings) pe lagti hai. OpenAI aur Anthropic apne SDK ki retry use karte hain (`spring.ai.openai.max-retries`, `spring.ai.anthropic.max-retries`), Bedrock AWS SDK ki. Vendor fallback built-in nahi: kai `ChatClient` banao aur switching khud likho, ya gateway pe rakho.
:::

::: card
@q `SafeGuardAdvisor` ki limits kya hain?
@a Ye prompt ke saare messages pe (system aur history samet) case-insensitive substring match hai. Homoglyphs, fullwidth ya zero-width characters nahi pakadta. System prompt ya pichhli turn mein blocked word ho toh har agli call block. Refusal memory mein store hota hai, cache nahi hota. Ise pehli sasti layer maano; asli check decision model, moderation model ya apna advisor.
:::

::: card
@q Spring AI observability default mein kya deta hai aur kya nahi?
@a Micrometer observations: `spring.ai.chat.client`, har advisor ka `spring.ai.advisor` (nested spans), `gen_ai.client.operation` (model calls), `spring.ai.tool`, `db.vector.client.operation`. Prompt, completion aur tool arguments default mein record nahi hote (switches default false). Boot default 10% traces sample karta hai. Metric naam (`gen_ai.client.token.usage`, `gen_ai_system`) OTel ke naye naamon se peeche hain, dashboard mein mapping chahiye.
:::

::: card
@q LangChain4j `AiServices` kya karta hai?
@a Tum ek interface declare karte ho, annotations (`@SystemMessage`, `@UserMessage` with `{{it}}`/`{{var}}`, `@V`, `@MemoryId`) se prompt batate ho, aur `AiServices.create(...)` ya `AiServices.builder(...)` reflection se ek proxy banata hai. Proxy arguments se messages banata hai, memory jodta hai, RAG/tools chalata hai, `ChatModel` call karta hai, aur reply ko return type (String, enum, POJO, `Result<T>`, `TokenStream`) mein map karta hai.
:::

::: card
@q LangChain4j memory ke options aur sabse bada trap?
@a `MessageWindowChatMemory` (last N messages, prototyping ke liye) aur `TokenWindowChatMemory` (last N tokens, `TokenCountEstimator` chahiye, message poora nikalta hai). Per user `chatMemoryProvider` + `@MemoryId`; persistence `ChatMemoryStore`; `ChatMemoryAccess` se evict. Trap: same `@MemoryId` pe concurrent calls `ChatMemory` corrupt kar sakti hain aur library ise nahi rokti: serialize karo.
:::

::: card
@q LangChain4j guardrails ke outcomes kya hain?
@a Input: `success()`, `successWith(text)` (rewrite), `failure(...)` (baaki guardrails chalao, LLM call nahi), `fatal(...)` (turant `InputGuardrailException`). Output mein ye plus `retry(...)` (same prompt dobara) aur `reprompt(..., newPrompt)` (extra instruction ke saath). `maxRetries` pehla response bhi ginta hai, default 2 = ek retry. Builder > method annotation > class annotation, aur ye combine nahi hote.
:::

::: card
@q LangChain4j `TokenStream` mein errors aur cancel kaise handle hote hain?
@a `onError` diya ho toh model call ki failure `start()` se throw nahi hoti, `onError` mein aati hai; try/catch use nahi pakdega, toh client ko error wahin forward karo. 1.25.0 mein input guardrail ki failure AI service method call se hi throw hoti hai (docs ka agla release use bhi `onError` mein bhejta hai), toh dono raaste handle karo. Cancel 1.25.0 mein callback ke `context.streamingHandle().cancel()` se; docs ka `tokenStream.cancel()` + `onCancelled` agle release ka API hai.
:::

::: card
@q LangChain4j ko Spring Boot aur Quarkus mein kaise use karte hain?
@a Spring Boot: starter `@AiService` interfaces dhoondh ke beans banata hai aur `ChatModel`, memory, retriever, `@Tool` methods auto-wire karta hai; ek type ke do components hon toh startup fail, tab `wiringMode = EXPLICIT`. Boot 4 ke liye `-spring-boot4-starter` artifacts. `ToolCallPolicy`/`ToolCallApprover` automatic wiring mein kabhi nahi aate (docs: explicit mode, starters 1.26.0-beta36 se). Quarkus: `@RegisterAiService`, AI service aur memory default request-scoped.
:::

::: card
@q AI framework upgrade safely kaise karoge?
@a BOM pin, ek baar mein ek cheez (Boot, phir framework, phir vendor SDK), upgrade notes padho (silent changes jaise Anthropic sampling params discard), deprecation warnings CI mein, contract tests (recorded response shapes) aur golden-set eval pehle aur baad, prompt assembly aur token count ka diff. Business code port ke peeche, framework-specific cheezein ek infrastructure package mein.
:::

::: quiz
@q Spring AI app mein ek custom advisor order `0` pe hai aur woh har run pe ek paid compliance API call karta hai. Ek call mein model ne do baar tools maange (teen model rounds). Compliance API kitni baar call hogi?
@options
- Ek baar, kyunki advisor ek `ChatClient` call pe ek baar chalta hai
- Do baar, sirf tool rounds pe
- Teen baar, kyunki order 0 `ToolCallingAdvisor` ke baad hai aur loop ke andar har round chalta hai
- Zero, kyunki order 0 wale advisors sirf streaming mein chalte hain
@answer 3
@explain `ToolCallingAdvisor` `HIGHEST_PRECEDENCE + 300` pe hai, aur order 0 usse baad hai, toh loop ke andar: har model round (yahan teen) pe advisor chalta hai. Ek-baar wala kaam loop se pehle ke order pe rakho. Order 0 ka streaming se koi lena-dena nahi.
:::

::: quiz
@q Spring AI 2.1 mein naya multi-turn chatbot likh rahe ho jo tools bhi use karta hai. Memory ke liye kya chunoge?
@options
- Session memory (`SessionAdvisors` with a session service), jo event log rakhta hai aur tool calls/results bhi store karta hai
- `MessageChatMemoryAdvisor` with `JdbcChatMemoryRepository`, kyunki ye sabse zyada docs mein hai
- Koi memory nahi, kyunki model ko pichhli calls yaad rehti hain
- `SafeGuardAdvisor`, kyunki woh history rakhta hai
@answer 1
@explain ChatMemory API aur `MessageChatMemoryAdvisor` 2.1 se deprecated hain (3.0 mein removal), aur `JdbcChatMemoryRepository` tool call messages support nahi karta. API stateless hai, toh memory chahiye hi. `SafeGuardAdvisor` guardrail hai, memory nahi.
:::

::: quiz
@q Team ne OpenAI model wale Spring AI app mein `spring.ai.retry.max-attempts=0` set kiya taaki retries band hon. Kya hoga?
@options
- OpenAI calls pe retries band ho jaayengi
- App start nahi hogi kyunki 0 invalid value hai
- Sirf streaming calls pe asar padega
- OpenAI calls pe asar nahi, kyunki OpenAI model SDK ki retry use karta hai (`spring.ai.openai.max-retries`)
@answer 4
@explain `spring.ai.retry.*` sirf kuch integrations (DeepSeek, Google GenAI, Mistral, Ollama ...) pe lagta hai. OpenAI aur Anthropic SDK-based models apni SDK retry use karte hain, jo alag property se set hoti hai. Value invalid nahi hai, aur streaming se iska koi alag rishta nahi.
:::

::: quiz
@q `SafeGuardAdvisor` ki sensitive words list mein "refund" hai (abuse ke liye). System prompt: "Explain the refund policy clearly." Kya hoga?
@options
- Sirf woh user messages block honge jinme "refund" likha ho
- Har call block hogi, kyunki check system message aur history samet saare messages pe substring match hai
- Advisor system prompt ko ignore karta hai, toh kuch block nahi hoga
- Model khud decide karega ki block karna hai ya nahi
@answer 2
@explain Docs ke mutabik SafeGuard prompt ke har message ka text check karta hai, system message aur history bhi. System prompt mein word hai toh har call model tak pahunchne se pehle refusal. Model ka is check mein koi role nahi.
:::

::: quiz
@q LangChain4j AI service mein output guardrail `@OutputGuardrails(value = JsonCheck.class)` hai, `maxRetries` set nahi. Model har baar invalid JSON deta hai aur `JsonCheck` har baar `reprompt(...)` lautata hai. Model kitni baar call hoga?
@options
- Ek baar
- Do baar: pehla response + ek retry, kyunki default `maxRetries` 2 pehle response ko bhi ginta hai
- Teen baar: pehla + do retries
- Jab tak valid JSON na aaye
@answer 2
@explain Output guardrails ka `maxRetries` "including the first one" hai, default 2, matlab ek retry ya reprompt. Phir `OutputGuardrailException`. Chat model ka `maxRetries` ulta sirf baad ki retries ginta hai, isliye ye confusion common hai. Unlimited retries kabhi nahi hoti.
:::

::: quiz
@q LangChain4j `TokenStream` pe `onError(e -> log.warn(...))` laga hai aur call ke around try/catch hai jo client ko 500 deta hai. Stream shuru hone pe provider 503 lautata hai. Client ko kya milega?
@options
- 500, kyunki try/catch provider ki exception pakad lega
- Error ka message stream ke pehle token ki tarah
- LangChain4j khud doosre model pe chala jaayega aur normal jawab aayega
- Kuch nahi (request latki rahegi), kyunki failure `onError` mein gayi aur wahan sirf log hua
@answer 4
@explain `onError` diya hai toh model call ki failure `start()` se throw nahi hoti, `onError` mein aati hai. Wahan client ko error forward nahi kiya toh woh timeout tak intezaar karega. Error text token ki tarah stream nahi hota, aur vendor fallback LangChain4j mein built-in nahi.
:::

::: quiz
@q Spring AI 2.1 mein ek tool `requiresConfirmation = true` hai. Model ne woh tool maanga. Kya hota hai?
@options
- Us reply ki koi tool call nahi chalti; reply app ko lautta hai aur `ToolCallDecisions.awaitingDecision(reply)` pending keys deta hai
- Tool chal jaata hai aur baad mein user se poochha jaata hai
- Sirf woh ek call rukti hai, us reply ki baaki calls chal jaati hain
- Framework session mein loop ki state rakh ke 5 minute wait karta hai
@answer 1
@explain Confirmation wala koi call ho toh poora reply rukta hai (docs: reply "pauses as a whole"). Loop wait mein kuch nahi rakhta: pause ek normal response, resume ek normal request, isliye restart ke baad bhi kaam karta hai. Tool pehle chalana confirmation ka matlab hi khatam kar deta.
:::

::: quiz
@q Spring Boot app mein LangChain4j starter hai, aur context mein do `ChatModel` beans hain (OpenAI aur Ollama). Ek `@AiService` interface bina extra config ke hai. Kya hoga?
@options
- Pehla registered `ChatModel` use hoga
- Har call pe random model chuna jaayega
- Application start nahi hogi; `@AiService(wiringMode = EXPLICIT, chatModel = "...")` se model batana padega
- Dono models se jawab aayega aur jod diya jaayega
@answer 3
@explain Automatic wiring mein ek type ke kai components ambiguous hain, toh docs ke mutabik app start pe fail hoti hai. Explicit wiring mode mein bean ka naam do. Framework koi random ya merge behaviour nahi karta.
:::

::: quiz
@q Spring AI 2.1 Anthropic module pe upgrade ke baad config ka `temperature: 0.0` kya karta hai?
@options
- Jawab poori tarah deterministic kar deta hai
- Startup pe validation error deta hai
- API 400 lautata hai har call pe
- Kuch nahi: value WARN log ke saath discard hoti hai, kyunki API `2026-10-21` pe sampling params hata diye gaye
@answer 4
@explain 2.1 ka Anthropic module Java SDK 3.x aur API `2026-10-21` pe hai; upgrade notes kehte hain sampling values "are discarded and a WARN message is logged". Isliye na error, na 400, aur na koi determinism: steering prompt aur effort se hoti hai.
:::

::: quiz
@q LangChain4j AI service ka ek method `Priority classify(@V("text") String text)` hai (enum `LOW, MEDIUM, HIGH`). Model "Urgent!" lautata hai. Sabse sahi production handling kya hai?
@options
- Return type `String` kar do taaki error kabhi na aaye
- Output guardrail jo allowed set ke bahar wale jawab pe `reprompt` kare (allowed values ke saath), bounded retries, phir ek safe default ya human review
- Model ko bada kar do, woh hamesha sahi enum dega
- Exception ko ignore karke `MEDIUM` maan lo bina log kiye
@answer 2
@explain Mapping failure "almost right" output hai: allowed values ke saath bounded reprompt aksar theek kar deta hai, aur limit ke baad explicit, logged fallback. String return type problem ko aage dhakel deta hai, bada model guarantee nahi deta, aur bina log ke default chupke se data kharab karta hai.
:::
