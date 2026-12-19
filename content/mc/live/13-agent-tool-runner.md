# Live feature: Agent Tool Runner

Aajkal har product team "AI assistant" bana rahi hai jo sirf baat nahi karta, kaam bhi karta hai: order dekhta hai, refund karta hai, ticket band karta hai. Iske peeche ek hi cheez hai: ek **tool runner**, jo model ke maange hue tool calls ko chalata hai aur results wapas model ko deta hai. Live round mein ye isliye pasand kiya jaata hai kyunki Level 1 ek simple registry lagta hai (naam se function dhundo, chala do), par har level pe ek naya production sawaal aata hai: model ne galat tool ka naam bheja toh? `amount` string mein bheja toh? Model ek hi galat call baar-baar kar raha hai toh loop kab rukega? Aur refund jaisa kaam model ke kehne pe seedha chal jaaye, ya pehle koi insaan approve kare? Isme koi asli LLM nahi chahiye: poora round ek **scripted fake model** pe chalta hai, kyunki interviewer design, edge cases aur change absorb karna dekh raha hai, API call nahi. Round kaise chalta hai wo [mc-03](#/topic/mc-03) mein hai; `Clock`, `MutableClock`, enums, exceptions aur repositories [mc-02](#/topic/mc-02) mein. Tool calling ka mechanism (`tool_use`, `tool_result`, schemas) [aie-11](#/topic/aie-11) mein, agent loop aur stop conditions [aie-12](#/topic/aie-12) mein, aur approval ke liye pause/resume ki durable state [aie-14](#/topic/aie-14) mein hai; yahan unhe repeat nahi karenge, ek in-process service banayenge jo Level 1 se Level 4 tak badhti hai. Excessive agency aur least privilege ki poori baat [aie-17](#/topic/aie-17) mein hai.

## Problem

::: interview
"Hum Tealcart ke support chat mein ek AI assistant daal rahe hain jo hamare internal tools call karega: order dekhna, refund karna. Ek tool registry bana do: tools register ho sakein, aur model jo tool naam aur arguments bheje, use chala ke result lauta do. Model abhi fake rakh lo."
:::

Bas itna. Jaan-boojh ke vague hai: tool ka input kis shape mein aayega? Model ne aisa tool maanga jo hai hi nahi toh exception ya result? Tool ko kaise pata ki kis customer ke liye chal raha hai? Ek naam se do tools register ho gaye toh? Ye sab poochna tumhara kaam hai. Interviewer chahta hai ki Level 1 10–12 minute mein chal jaaye; asli round validation, loop aur approval mein hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–15 | Level 1: `Param`, `ToolSpec`, `ToolRegistry.invoke`, error results, demo `main` |
| 15–27 | Level 2: argument validator, typed arguments, coercion ka faisla, self-correction |
| 27–42 | Level 3: `ChatModel` seam, `ScriptedModel`, agent loop, stop conditions, crash ko result banana |
| 42–56 | Level 4: risk levels, pause aur resume, approve / reject / expire, audit log |
| 56–60 | Kya bacha, scale pe kya badlega (durable runs, queues, idempotency) |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ka state machine (RUNNING → AWAITING_APPROVAL → RUNNING / EXPIRED) aur "approval ek exact call ka hai" bol ke samjha do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Model tool call kis shape mein bhejta hai? | Adapter model ke JSON ko `ToolCall(id, name, args)` mein badalta hai: `args` ek `Map<String, Object>` (String, Integer/Long, Double, Boolean). Har call ka ek id hota hai (`toolu_01`); Level 1 se rakhenge, kyunki Level 3 mein result isi id se match hoga. |
| Unknown tool, galat arguments, "order nahi mila": exception ya result? | **Result** (`ToolResult` with status `ERROR` + code). Model ek untrusted client hai: wo galti karega, aur use error padh ke sudharna hai. Hamare code ya config ki galti (duplicate tool, blank description, null call) `ValidationException` hai, startup pe hi. |
| Tool ko kaise pata ki kis customer ke liye chal raha hai? | `ToolContext(userId)` logged-in session se aata hai. Schema mein `customer_id` hai hi nahi, toh model ke paas kisi aur ka id dene ka koi raasta nahi: wo extra field jod bhi de, koi handler use padhta nahi (Level 2 mein aisa field reject hoga). |
| Schema kitna rich? | Chhota subset: STRING, INTEGER (range ke saath), BOOLEAN, ENUM, aur required flag. Nested objects aur arrays scope se bahar (bol do). |
| Tool names ka format? | Provider ka rule (note box dekho). Ek naam ek hi baar register ho; duplicate startup pe fail. |
| Model kaunsa? | Abhi koi nahi. Level 3 mein `ChatModel` interface aayega aur demo `ScriptedModel` pe chalega (canned replies). Na network, na API key. |
| Concurrency? | Registry startup pe banti hai, phir zyaadatar reads: `ConcurrentHashMap` + `putIfAbsent`. Ek run ke andar calls ek-ek karke; Level 4 mein do approvers ek saath click karenge, wahan lock chahiye. |
| Time kahan se? | Level 1–3 mein kisi decision mein time nahi aata, isliye clock bhi nahi. Level 4 mein approval expiry ek injected `Clock` pe chalegi. |

::: tip
Doosra sawaal is problem ka pehla design decision hai. Rule bol do: **hamare code ki galti = exception, model ki galti = result.** Model ka galat tool naam koi bug nahi jo service crash kare; wo ek jawab hai jo model ko wapas jaana chahiye, taaki agle turn mein wo khud theek kare.
:::

## Level 1: tool registry and invoke

::: interview
"Tool register karo: naam, description, aur parameters (type aur required). Phir `invoke` karo: model ne jo naam aur arguments bheje, wo tool chalao aur result do. Tool nahi mila toh crash mat karna."
:::

### Design

- `Param` record: name, `ParamType` (STRING / INTEGER / BOOLEAN / ENUM), required, description, aur ENUM ke `values`. Compact constructor galat spec ko pakadta hai: ENUM bina values ke, ya non-ENUM ke saath values. Static factories (`Param.string(...)`, `Param.oneOf(...)`) se call sites chhoti rehti hain.
- `ToolSpec` record: name, description, `List<Param>`. Naam provider ke pattern se check hota hai, description blank nahi ho sakti (model ke liye description hi tool ka manual hai), aur parameter names unique.
- `ToolCall(id, name, args)`: model ka ek `tool_use`. `name` kuch bhi ho sakta hai (unknown tool result banega), par `id` aur `args` adapter ki guarantee hain, unka na hona hamara bug hai.
- `ToolContext(userId)`: identity session se. `ToolHandler` ek functional interface: `handle(ctx, args)` ek JSON string lautata hai.
- `ToolResult(callId, status, code, content)`: `ERROR` wire pe `is_error: true` banta hai. `ErrorCode` enum (UNKNOWN_TOOL, TOOL_ERROR), string nahi, kyunki Level 3 ka loop code pe decision lega.
- `ToolRegistry`: `ConcurrentHashMap<String, Entry>`, `register` mein `putIfAbsent` (do threads ek naam register karein toh ek hi jeetega), `specs()` naam se sorted (model ko har request pe same order mein tools jaayein), aur `invoke`.
- Handler ke do tarah ke failure: **`ToolError`** ek expected business failure hai jiska message model ke padhne layak hai ("order not found, customer se id confirm karo"). Baaki exceptions abhi caller tak jaate hain; Level 3 mein jab loop aayega tab unhe pakdenge.
- `SupportDesk` ek fake backend hai. `orderFor(userId, orderId)` doosre customer ke order ko bhi "not found" bolta hai: kisi aur ka order exist karta hai, ye bhi leak nahi hona chahiye.

`ToolSpec` model tak JSON Schema ban ke jaata hai (`name`, `description`, `input_schema` with `properties` aur `required`); wire format [aie-11](#/topic/aie-11) mein hai, aur Level 2 mein `toJsonSchema()` code mein aa ke apna output khud dikhayega.

::: note
**Current as of Dec 2026** (docs/ai-facts.md L1, L4, L14): Anthropic API mein tool `name` ko `^[a-zA-Z0-9_-]{1,128}$` match karna chahiye, aur docs detailed description ko tool performance ka sabse bada factor bolte hain. Model ka call ek `tool_use` block hai (`id` jaise `toolu_...`, `name`, aur `input` ek parsed object); tum `tool_result` block bhejte ho (`tool_use_id`, `content`, optional `is_error: true`). OpenAI Responses API mein call `function_call` item hai jiska `arguments` ek **JSON string** hai jo tumhe khud parse karna hota hai, aur result `function_call_output` mein `call_id` ke saath jaata hai. Isliye hamara `ToolCall` provider-neutral hai: adapter dono shapes ko isme badalta hai.
:::

```java run
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

public class Main {

    enum ParamType { STRING, INTEGER, BOOLEAN, ENUM }

    enum Status { OK, ERROR }

    enum ErrorCode { NONE, UNKNOWN_TOOL, TOOL_ERROR }

    /** A bug in our own code or config (bad spec, null input): fail loudly. */
    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a handler for an expected business failure. The message is written for the model to read. */
    static final class ToolError extends RuntimeException {
        ToolError(String message) { super(message); }
    }

    /** Tiny JSON writer: enough for schemas, arguments and tool results. */
    static final class Json {
        static String str(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
        static String value(Object v) { return v instanceof String s ? str(s) : String.valueOf(v); }
        static String list(Collection<String> items) { return items.stream().map(Json::str).collect(Collectors.joining(",", "[", "]")); }

        static String obj(Map<String, ?> m) {
            return m.entrySet().stream().map(e -> str(e.getKey()) + ":" + value(e.getValue())).collect(Collectors.joining(",", "{", "}"));
        }
    }

    /** One field of a tool's input. Becomes one entry of the JSON Schema "properties". */
    record Param(String name, ParamType type, boolean required, String description, List<String> values) {
        static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]{0,63}");

        Param {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad parameter name: " + name);
            if (type == null) throw new ValidationException("Type is required for " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            values = values == null ? List.of() : List.copyOf(values);
            if (type == ParamType.ENUM && values.isEmpty()) throw new ValidationException("ENUM parameter " + name + " needs values");
            if (type != ParamType.ENUM && !values.isEmpty()) throw new ValidationException("Only ENUM parameters have values: " + name);
        }

        static Param string(String name, boolean required, String description) { return new Param(name, ParamType.STRING, required, description, null); }
        static Param integer(String name, boolean required, String description) { return new Param(name, ParamType.INTEGER, required, description, null); }
        static Param bool(String name, boolean required, String description) { return new Param(name, ParamType.BOOLEAN, required, description, null); }
        static Param oneOf(String name, boolean required, String description, String... values) { return new Param(name, ParamType.ENUM, required, description, List.of(values)); }
    }

    /** What the model is told about a tool: name, description, parameters. */
    record ToolSpec(String name, String description, List<Param> params) {
        static final Pattern NAME = Pattern.compile("[a-zA-Z0-9_-]{1,128}");   // the provider's rule, see the note box

        ToolSpec {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad tool name: " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            params = List.copyOf(params);
            Set<String> seen = new HashSet<>();
            for (Param p : params)
                if (!seen.add(p.name())) throw new ValidationException("Duplicate parameter " + p.name() + " in " + name);
        }
    }

    /** One tool_use from the model: its id, the tool name and the parsed arguments. */
    record ToolCall(String id, String name, Map<String, Object> args) {
        ToolCall {
            if (id == null || id.isBlank()) throw new ValidationException("Tool call id is required");
            if (name == null) throw new ValidationException("Tool name is required");    // the adapter always sets one
            if (args == null) throw new ValidationException("Arguments are required (may be empty)");
            args = Collections.unmodifiableMap(new LinkedHashMap<>(args));
        }
    }

    /** Who the tool runs for. Comes from the logged-in session, never from the model's arguments. */
    record ToolContext(String userId) {
        ToolContext {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
        }
    }

    @FunctionalInterface
    interface ToolHandler { String handle(ToolContext ctx, Map<String, Object> args); }

    /** What goes back to the model as a tool_result. ERROR maps to is_error = true. */
    record ToolResult(String callId, Status status, ErrorCode code, String content) {
        static ToolResult ok(String callId, String content) { return new ToolResult(callId, Status.OK, ErrorCode.NONE, content); }
        static ToolResult error(String callId, ErrorCode code, String content) { return new ToolResult(callId, Status.ERROR, code, content); }
    }

    static final class ToolRegistry {
        private record Entry(ToolSpec spec, ToolHandler handler) {}

        private final Map<String, Entry> tools = new ConcurrentHashMap<>();

        void register(ToolSpec spec, ToolHandler handler) {
            if (spec == null || handler == null) throw new ValidationException("Spec and handler are required");
            if (tools.putIfAbsent(spec.name(), new Entry(spec, handler)) != null)       // atomic: two registrations, one wins
                throw new ValidationException("Tool already registered: " + spec.name());
        }

        /** The tool list we send to the model, in a stable order (a stable prefix also keeps the prompt cacheable). */
        List<ToolSpec> specs() {
            return tools.values().stream().map(Entry::spec).sorted(Comparator.comparing(ToolSpec::name)).toList();
        }

        List<String> names() { return specs().stream().map(ToolSpec::name).toList(); }

        /** Never throws for the model's mistakes: an unknown tool or a refused action is a result the model can read. */
        ToolResult invoke(ToolContext ctx, ToolCall call) {
            if (ctx == null || call == null) throw new ValidationException("Context and call are required");
            Entry e = tools.get(call.name());
            if (e == null)
                return ToolResult.error(call.id(), ErrorCode.UNKNOWN_TOOL, "{\"error\":\"UNKNOWN_TOOL\",\"message\":"
                        + Json.str("No tool named '" + call.name() + "'") + ",\"available\":" + Json.list(names()) + "}");
            try {
                return ToolResult.ok(call.id(), e.handler().handle(ctx, call.args()));
            } catch (ToolError err) {
                return ToolResult.error(call.id(), ErrorCode.TOOL_ERROR,
                        "{\"error\":\"TOOL_ERROR\",\"message\":" + Json.str(err.getMessage()) + "}");
            }
        }
    }

    // ---------------- a fake support backend (Tealcart) ----------------

    record Order(String id, String userId, String status, BigDecimal paid) {}

    static final class SupportDesk {
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final Map<String, BigDecimal> refunded = new ConcurrentHashMap<>();
        private final AtomicLong refundSeq = new AtomicLong();

        void addOrder(Order o) { orders.put(o.id(), o); }

        /** Another customer's order looks exactly like a missing one: no leak that it exists. */
        Order orderFor(String userId, String orderId) {
            Order o = orders.get(orderId);
            if (o == null || !o.userId().equals(userId))
                throw new ToolError("Order " + orderId + " not found for this customer. Ask the customer to confirm the order id.");
            return o;
        }

        synchronized String refund(String userId, String orderId, BigDecimal amount) {
            Order o = orderFor(userId, orderId);
            BigDecimal left = o.paid().subtract(refunded.getOrDefault(orderId, BigDecimal.ZERO));
            if (amount.compareTo(left) > 0)
                throw new ToolError("Refund " + amount + " is more than the " + left + " still refundable on " + orderId + ".");
            refunded.merge(orderId, amount, BigDecimal::add);
            return "RF-" + refundSeq.incrementAndGet();
        }
    }

    static Map<String, Object> args(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    static void registerTools(ToolRegistry registry, SupportDesk desk) {
        registry.register(new ToolSpec("get_order", "Look up one of the signed-in customer's orders: status and amount paid.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))),
                (ctx, a) -> {
                    Order o = desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    return Json.obj(args("order_id", o.id(), "status", o.status(), "paid_inr", o.paid()));
                });
        registry.register(new ToolSpec("refund_order", "Refund part or all of an order to the original payment method.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"),
                                Param.integer("amount_inr", true, "Whole rupees to refund"),
                                Param.oneOf("reason", true, "Why the customer wants money back", "damaged", "late", "wrong_item", "other"),
                                Param.bool("notify_customer", false, "Email the customer about the refund"))),
                (ctx, a) -> {
                    // Level 1 trusts the argument types. Level 2 earns that trust with a validator.
                    BigDecimal amount = BigDecimal.valueOf(((Number) a.get("amount_inr")).longValue());
                    String id = desk.refund(ctx.userId(), (String) a.get("order_id"), amount);
                    return Json.obj(args("refund_id", id, "order_id", a.get("order_id"), "amount_inr", amount));
                });
    }

    static void call(ToolRegistry registry, ToolContext ctx, String id, String tool, Map<String, Object> a) {
        ToolResult r = registry.invoke(ctx, new ToolCall(id, tool, a));
        System.out.println("  " + ctx.userId() + " " + id + " " + tool + " " + Json.obj(a)
                + " -> " + r.status() + (r.code() == ErrorCode.NONE ? "" : " " + r.code()) + " " + r.content());
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        SupportDesk desk = new SupportDesk();
        desk.addOrder(new Order("ES-1042", "u-1", "DELIVERED", new BigDecimal("2400")));
        desk.addOrder(new Order("ES-2001", "u-2", "DELIVERED", new BigDecimal("5000")));

        ToolRegistry registry = new ToolRegistry();
        registerTools(registry, desk);

        System.out.println("== Tools the model sees (sorted) ==");
        System.out.println("  " + registry.names());

        System.out.println("== Invoke (Asha is u-1, Ravi is u-2) ==");
        ToolContext asha = new ToolContext("u-1");
        call(registry, asha, "toolu_01", "get_order", args("order_id", "ES-1042"));
        call(registry, asha, "toolu_02", "get_order", args("order_id", "ES-2001"));
        call(registry, asha, "toolu_03", "refund_order", args("order_id", "ES-1042", "amount_inr", 1200, "reason", "damaged"));
        call(registry, asha, "toolu_04", "refund_order", args("order_id", "ES-1042", "amount_inr", 1500, "reason", "damaged"));
        call(registry, asha, "toolu_05", "get_ordr", args("order_id", "ES-1042"));

        System.out.println("== Caller and config bugs ==");
        expectError("duplicate tool", () -> registry.register(new ToolSpec("get_order", "Another one", List.of()), (c, a) -> "{}"));
        expectError("bad tool name", () -> new ToolSpec("get order", "Spaces are not allowed", List.of()));
        expectError("blank description", () -> new ToolSpec("ping", " ", List.of()));
        expectError("enum without values", () -> Param.oneOf("reason", true, "Why"));
        expectError("duplicate param", () -> new ToolSpec("ping", "Ping", List.of(Param.string("x", true, "x"), Param.bool("x", false, "x"))));
        expectError("blank call id", () -> new ToolCall(" ", "get_order", Map.of()));
        expectError("no user", () -> new ToolContext(null));
    }
}
```

```output
== Tools the model sees (sorted) ==
  [get_order, refund_order]
== Invoke (Asha is u-1, Ravi is u-2) ==
  u-1 toolu_01 get_order {"order_id":"ES-1042"} -> OK {"order_id":"ES-1042","status":"DELIVERED","paid_inr":2400}
  u-1 toolu_02 get_order {"order_id":"ES-2001"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-2001 not found for this customer. Ask the customer to confirm the order id."}
  u-1 toolu_03 refund_order {"order_id":"ES-1042","amount_inr":1200,"reason":"damaged"} -> OK {"refund_id":"RF-1","order_id":"ES-1042","amount_inr":1200}
  u-1 toolu_04 refund_order {"order_id":"ES-1042","amount_inr":1500,"reason":"damaged"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Refund 1500 is more than the 1200 still refundable on ES-1042."}
  u-1 toolu_05 get_ordr {"order_id":"ES-1042"} -> ERROR UNKNOWN_TOOL {"error":"UNKNOWN_TOOL","message":"No tool named 'get_ordr'","available":["get_order","refund_order"]}
== Caller and config bugs ==
duplicate tool: ValidationException - Tool already registered: get_order
bad tool name: ValidationException - Bad tool name: get order
blank description: ValidationException - Description is required for ping
enum without values: ValidationException - ENUM parameter reason needs values
duplicate param: ValidationException - Duplicate parameter x in ping
blank call id: ValidationException - Tool call id is required
no user: ValidationException - userId is required
```

### Walkthrough

- `registry.names()` sorted hai: `get_order`, `refund_order`. Model ko har baar same order mein tools jaate hain, jo prompt caching ke liye bhi achha hai ([aie-07](#/topic/aie-07)).
- toolu_02: Asha ne Ravi ka order ES-2001 maanga. Result `TOOL_ERROR` "not found", wahi jo galat id pe aata. Doosre customer ka order hai, ye bhi model ko nahi pata chala.
- toolu_04: 2400 mein se 1200 pehle refund ho chuka, toh 1500 nahi ho sakta. Business rule handler mein hai, aur message model ko batata hai ki kitna bacha hai.
- toolu_05: typo `get_ordr`. Exception nahi, `UNKNOWN_TOOL` result jisme available tools ki list hai, taaki model agle turn mein sahi naam chune.
- Caller aur config bugs (duplicate tool, space wala naam, ENUM bina values, blank call id) sab `ValidationException` hain: ye startup ya hamare adapter ki galti hai, model ki nahi.

::: warn
Classic galti: `invoke` mein `tools.get(name).handler()` likh dena aur unknown naam pe `NullPointerException` se poora request gira dena. Ya ulta, `catch (Exception e) { return "error"; }`: model ko na code milta hai na wajah, aur wo andhere mein retry karta hai. Har failure ka ek code aur ek aisa message jo agla kadam bataye.
:::

## Level 2: validate arguments against the schema

::: interview
"Model kabhi `amount_inr` string mein bhejta hai, kabhi enum ke bahar ki value, kabhi aisa field jo schema mein hai hi nahi. Handler tak galat input nahi pahunchna chahiye. Aur model ko itna saaf error milna chahiye ki agli baar khud theek kar le. `amount_inr` 1 se 50,000 ke beech ho."
:::

### Kya badla aur kyun

1. **`Param` ko range mila.** `min` aur `max` sirf INTEGER ke liye, dono saath mein (ek diya aur doosra nahi, toh config error). Factory `Param.integer(name, required, description, 1, 50_000)`.
2. **Naya `ArgumentValidator`.** `check(spec, args)` ek `Validation(problems, args, coerced)` lautata hai: saari problems ek saath (taaki model ek hi retry mein sab theek kare), aur valid hone pe **typed** arguments ka naya map: INTEGER hamesha `Long`, BOOLEAN hamesha `Boolean`. Handler ab bina darr ke cast karta hai.
3. **`invoke` mein ek step.** Lookup ke baad, handler se pehle, validation. Fail hua toh `INVALID_ARGUMENTS` result jisme `problems` ki list hai, aur handler **chala hi nahi**.
4. **`toJsonSchema()`** ab code mein hai: `minimum`, `maximum` aur `additionalProperties: false` ke saath. Unknown field ko chupchaap ignore nahi karte, reject karte hain: model ne `customer_id` "madad" ke liye joda ho ya prompt injection ne, dono case mein wo field kuch nahi badal sakta.

`ToolCall`, `ToolContext`, `ToolResult`, `SupportDesk` (bas demo ke liye ek `refundCalls` counter juda) aur `ToolRegistry.register/specs` nahi badle. `ErrorCode` mein bas `INVALID_ARGUMENTS` juda.

### `"5"` ko 5 maanein ya nahi?

Interviewer ye zaroor poochega. Teen raaste hain:

| Policy | Fayda | Nuksaan |
|---|---|---|
| Kabhi coerce mat karo | Sabse saaf; model ki drift dikhti hai | Har `"5"` pe ek extra round trip: latency aur tokens |
| Jo parse ho jaaye, coerce karo | Kam retries | `"1,200"` = 1200 ya 1.2? `"05"`? `"5.0"`? Guess karna padta hai, aur galat guess paisa hai |
| **Sirf lossless, ek-matlab wali** | `"5"` → 5, `"true"` → true bina round trip | Thoda code; coercion ko count karna padta hai |

Humne teesra liya: INTEGER field pe sirf canonical integer string (`0` ya `-?[1-9][0-9]{0,17}`), BOOLEAN pe sirf `"true"` / `"false"`. `"1,200"`, `"05"`, `"5.0"`, `" 5"`, `"yes"` sab error. Aur `coerced` list return hoti hai, taaki production mein ek metric bane: coercions badhne lagein toh prompt ya model mein kuch badla hai. Ek aur fayda: handler (aur Level 4 mein approver) hamesha typed value dekhta hai, jo asal mein chalegi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md L9, L15): Anthropic ka **strict tool use** (`strict: true`) schema ko grammar mein compile karta hai, toh `input` hamesha `input_schema` match karta hai (`2`, kabhi `"2"` nahi); request pe limits hain (jaise 20 strict tools). OpenAI strict mode ke liye har object pe `additionalProperties: false` aur har property `required` mein chahiye. Strict mode sirf **shape** guarantee karta hai: "ye order is customer ka hai?", "refund paid se kam hai?" jaise rules phir bhi tumhara code check karega, aur non-strict providers ya purane models ke liye validator chahiye hi.
:::

```java run
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

public class Main {

    enum ParamType { STRING, INTEGER, BOOLEAN, ENUM }

    enum Status { OK, ERROR }

    enum ErrorCode { NONE, UNKNOWN_TOOL, INVALID_ARGUMENTS, TOOL_ERROR }

    /** A bug in our own code or config (bad spec, null input): fail loudly. */
    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a handler for an expected business failure. The message is written for the model to read. */
    static final class ToolError extends RuntimeException {
        ToolError(String message) { super(message); }
    }

    /** Tiny JSON writer: enough for schemas, arguments and tool results. */
    static final class Json {
        static String str(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
        static String value(Object v) { return v instanceof String s ? str(s) : String.valueOf(v); }
        static String list(Collection<String> items) { return items.stream().map(Json::str).collect(Collectors.joining(",", "[", "]")); }

        static String obj(Map<String, ?> m) {
            return m.entrySet().stream().map(e -> str(e.getKey()) + ":" + value(e.getValue())).collect(Collectors.joining(",", "{", "}"));
        }
    }

    /** Level 2 adds min/max for INTEGER parameters. */
    record Param(String name, ParamType type, boolean required, String description, List<String> values, Long min, Long max) {
        static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]{0,63}");

        Param {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad parameter name: " + name);
            if (type == null) throw new ValidationException("Type is required for " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            values = values == null ? List.of() : List.copyOf(values);
            if (type == ParamType.ENUM && values.isEmpty()) throw new ValidationException("ENUM parameter " + name + " needs values");
            if (type != ParamType.ENUM && !values.isEmpty()) throw new ValidationException("Only ENUM parameters have values: " + name);
            if (type != ParamType.INTEGER && (min != null || max != null)) throw new ValidationException("Only INTEGER parameters have a range: " + name);
            if ((min == null) != (max == null)) throw new ValidationException("Give both min and max for " + name);
            if (min != null && min > max) throw new ValidationException("min > max for " + name);
        }

        static Param string(String name, boolean required, String description) { return new Param(name, ParamType.STRING, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description) { return new Param(name, ParamType.INTEGER, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description, long min, long max) { return new Param(name, ParamType.INTEGER, required, description, null, min, max); }
        static Param bool(String name, boolean required, String description) { return new Param(name, ParamType.BOOLEAN, required, description, null, null, null); }
        static Param oneOf(String name, boolean required, String description, String... values) { return new Param(name, ParamType.ENUM, required, description, List.of(values), null, null); }
        String toJson() {
            String json = switch (type) {
                case STRING, ENUM -> "string";
                case INTEGER -> "integer";
                case BOOLEAN -> "boolean";
            };
            String out = "{\"type\":\"" + json + "\",\"description\":" + Json.str(description);
            if (!values.isEmpty()) out += ",\"enum\":" + Json.list(values);
            if (min != null) out += ",\"minimum\":" + min;
            if (max != null) out += ",\"maximum\":" + max;
            return out + "}";
        }
    }

    /** What the model is told about a tool: name, description, parameters. */
    record ToolSpec(String name, String description, List<Param> params) {
        static final Pattern NAME = Pattern.compile("[a-zA-Z0-9_-]{1,128}");   // the provider's rule, see the note box

        ToolSpec {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad tool name: " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            params = List.copyOf(params);
            Set<String> seen = new HashSet<>();
            for (Param p : params)
                if (!seen.add(p.name())) throw new ValidationException("Duplicate parameter " + p.name() + " in " + name);
        }

        Optional<Param> param(String name) { return params.stream().filter(p -> p.name().equals(name)).findFirst(); }

        String toJsonSchema() {
            StringJoiner props = new StringJoiner(",", "{", "}");
            List<String> required = new ArrayList<>();
            for (Param p : params) {
                props.add(Json.str(p.name()) + ":" + p.toJson());
                if (p.required()) required.add(p.name());
            }
            return "{\"name\":" + Json.str(name) + ",\"description\":" + Json.str(description)
                    + ",\"input_schema\":{\"type\":\"object\",\"properties\":" + props + ",\"required\":" + Json.list(required)
                    + ",\"additionalProperties\":false}}";
        }
    }

    /** Level 2: the typed arguments the handler will get, or every problem at once. */
    record Validation(List<String> problems, Map<String, Object> args, List<String> coerced) {
        boolean ok() { return problems.isEmpty(); }
    }

    static final class ArgumentValidator {
        // "5" -> 5 is allowed: one meaning, no guessing. "05", "5.0", "1,200", " 5" are rejected.
        private static final Pattern CANONICAL_INT = Pattern.compile("0|-?[1-9][0-9]{0,17}");

        static Validation check(ToolSpec spec, Map<String, Object> input) {
            List<String> problems = new ArrayList<>();
            List<String> coerced = new ArrayList<>();
            Map<String, Object> typed = new LinkedHashMap<>();
            for (Param p : spec.params()) {
                Object v = input.get(p.name());
                if (v == null) {
                    if (p.required()) problems.add("missing required field '" + p.name() + "'");
                    continue;
                }
                Object t = convert(p, v, problems, coerced);
                if (t != null) typed.put(p.name(), t);
            }
            for (String k : new TreeSet<>(input.keySet()))            // additionalProperties: false
                if (spec.param(k).isEmpty()) problems.add("unknown field '" + k + "'");
            return new Validation(List.copyOf(problems), Collections.unmodifiableMap(typed), List.copyOf(coerced));
        }

        /** The typed value, or null after recording a problem. */
        private static Object convert(Param p, Object v, List<String> problems, List<String> coerced) {
            String n = "'" + p.name() + "'";
            switch (p.type()) {
                case STRING -> {
                    if (!(v instanceof String s)) { problems.add(n + " must be a string, got " + show(v)); return null; }
                    if (s.isBlank()) { problems.add(n + " must not be blank"); return null; }
                    return s;
                }
                case ENUM -> {
                    if (v instanceof String s && p.values().contains(s)) return s;
                    problems.add(n + " must be one of " + p.values() + ", got " + show(v));
                    return null;
                }
                case BOOLEAN -> {
                    if (v instanceof Boolean b) return b;
                    if (v.equals("true") || v.equals("false")) { coerced.add(p.name()); return Boolean.valueOf((String) v); }
                    problems.add(n + " must be true or false, got " + show(v));
                    return null;
                }
                case INTEGER -> {
                    Long x = null;
                    if (v instanceof Integer || v instanceof Long) x = ((Number) v).longValue();
                    else if (v instanceof String s && CANONICAL_INT.matcher(s).matches()) { x = Long.parseLong(s); coerced.add(p.name()); }
                    if (x == null) { problems.add(n + " must be an integer like 1200, got " + show(v)); return null; }
                    if (p.min() != null && (x < p.min() || x > p.max())) {
                        problems.add(n + " must be between " + p.min() + " and " + p.max() + ", got " + x);
                        return null;
                    }
                    return x;
                }
            }
            throw new AssertionError(p.type());
        }

        private static String show(Object v) { return v instanceof String s ? "string '" + s + "'" : String.valueOf(v); }
    }

    /** One tool_use from the model: its id, the tool name and the parsed arguments. */
    record ToolCall(String id, String name, Map<String, Object> args) {
        ToolCall {
            if (id == null || id.isBlank()) throw new ValidationException("Tool call id is required");
            if (name == null) throw new ValidationException("Tool name is required");    // the adapter always sets one
            if (args == null) throw new ValidationException("Arguments are required (may be empty)");
            args = Collections.unmodifiableMap(new LinkedHashMap<>(args));
        }
    }

    /** Who the tool runs for. Comes from the logged-in session, never from the model's arguments. */
    record ToolContext(String userId) {
        ToolContext {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
        }
    }

    @FunctionalInterface
    interface ToolHandler { String handle(ToolContext ctx, Map<String, Object> args); }

    /** What goes back to the model as a tool_result. ERROR maps to is_error = true. */
    record ToolResult(String callId, Status status, ErrorCode code, String content) {
        static ToolResult ok(String callId, String content) { return new ToolResult(callId, Status.OK, ErrorCode.NONE, content); }
        static ToolResult error(String callId, ErrorCode code, String content) { return new ToolResult(callId, Status.ERROR, code, content); }
    }

    static final class ToolRegistry {
        private record Entry(ToolSpec spec, ToolHandler handler) {}

        private final Map<String, Entry> tools = new ConcurrentHashMap<>();

        void register(ToolSpec spec, ToolHandler handler) {
            if (spec == null || handler == null) throw new ValidationException("Spec and handler are required");
            if (tools.putIfAbsent(spec.name(), new Entry(spec, handler)) != null)       // atomic: two registrations, one wins
                throw new ValidationException("Tool already registered: " + spec.name());
        }

        /** The tool list we send to the model, in a stable order (a stable prefix also keeps the prompt cacheable). */
        List<ToolSpec> specs() {
            return tools.values().stream().map(Entry::spec).sorted(Comparator.comparing(ToolSpec::name)).toList();
        }

        List<String> names() { return specs().stream().map(ToolSpec::name).toList(); }

        /** Never throws for the model's mistakes: an unknown tool or bad arguments is a result the model can read. */
        ToolResult invoke(ToolContext ctx, ToolCall call) {
            if (ctx == null || call == null) throw new ValidationException("Context and call are required");
            Entry e = tools.get(call.name());
            if (e == null)
                return ToolResult.error(call.id(), ErrorCode.UNKNOWN_TOOL, "{\"error\":\"UNKNOWN_TOOL\",\"message\":"
                        + Json.str("No tool named '" + call.name() + "'") + ",\"available\":" + Json.list(names()) + "}");
            Validation v = ArgumentValidator.check(e.spec(), call.args());
            if (!v.ok())                                                    // the handler never sees bad input
                return ToolResult.error(call.id(), ErrorCode.INVALID_ARGUMENTS, "{\"error\":\"INVALID_ARGUMENTS\",\"tool\":"
                        + Json.str(call.name()) + ",\"problems\":" + Json.list(v.problems()) + "}");
            try {
                return ToolResult.ok(call.id(), e.handler().handle(ctx, v.args()));
            } catch (ToolError err) {
                return ToolResult.error(call.id(), ErrorCode.TOOL_ERROR,
                        "{\"error\":\"TOOL_ERROR\",\"message\":" + Json.str(err.getMessage()) + "}");
            }
        }
    }

    // ---------------- a fake support backend (Tealcart) ----------------

    record Order(String id, String userId, String status, BigDecimal paid) {}

    static final class SupportDesk {
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final Map<String, BigDecimal> refunded = new ConcurrentHashMap<>();
        private final AtomicLong refundSeq = new AtomicLong();
        final AtomicInteger refundCalls = new AtomicInteger();

        void addOrder(Order o) { orders.put(o.id(), o); }

        /** Another customer's order looks exactly like a missing one: no leak that it exists. */
        Order orderFor(String userId, String orderId) {
            Order o = orders.get(orderId);
            if (o == null || !o.userId().equals(userId))
                throw new ToolError("Order " + orderId + " not found for this customer. Ask the customer to confirm the order id.");
            return o;
        }

        synchronized String refund(String userId, String orderId, BigDecimal amount) {
            refundCalls.incrementAndGet();
            Order o = orderFor(userId, orderId);
            BigDecimal left = o.paid().subtract(refunded.getOrDefault(orderId, BigDecimal.ZERO));
            if (amount.compareTo(left) > 0)
                throw new ToolError("Refund " + amount + " is more than the " + left + " still refundable on " + orderId + ".");
            refunded.merge(orderId, amount, BigDecimal::add);
            return "RF-" + refundSeq.incrementAndGet();
        }
    }

    static Map<String, Object> args(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    static void registerTools(ToolRegistry registry, SupportDesk desk) {
        registry.register(new ToolSpec("get_order", "Look up one of the signed-in customer's orders: status and amount paid.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))),
                (ctx, a) -> {
                    Order o = desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    return Json.obj(args("order_id", o.id(), "status", o.status(), "paid_inr", o.paid()));
                });
        registry.register(new ToolSpec("refund_order", "Refund part or all of an order to the original payment method.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"),
                                Param.integer("amount_inr", true, "Whole rupees to refund", 1, 50_000),
                                Param.oneOf("reason", true, "Why the customer wants money back", "damaged", "late", "wrong_item", "other"),
                                Param.bool("notify_customer", false, "Email the customer about the refund"))),
                (ctx, a) -> {
                    // Safe casts now: the validator already turned amount_inr into a Long.
                    BigDecimal amount = BigDecimal.valueOf((Long) a.get("amount_inr"));
                    String id = desk.refund(ctx.userId(), (String) a.get("order_id"), amount);
                    return Json.obj(args("refund_id", id, "order_id", a.get("order_id"), "amount_inr", amount));
                });
    }

    static ToolSpec spec(ToolRegistry registry, String name) {
        return registry.specs().stream().filter(s -> s.name().equals(name)).findFirst().orElseThrow();
    }

    static void call(ToolRegistry registry, ToolContext ctx, String id, String tool, Map<String, Object> a) {
        ToolResult r = registry.invoke(ctx, new ToolCall(id, tool, a));
        System.out.println("  " + ctx.userId() + " " + id + " " + tool + " " + Json.obj(a)
                + " -> " + r.status() + (r.code() == ErrorCode.NONE ? "" : " " + r.code()) + " " + r.content());
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        SupportDesk desk = new SupportDesk();
        desk.addOrder(new Order("ES-1042", "u-1", "DELIVERED", new BigDecimal("2400")));
        desk.addOrder(new Order("ES-2001", "u-2", "DELIVERED", new BigDecimal("5000")));

        ToolRegistry registry = new ToolRegistry();
        registerTools(registry, desk);
        ToolSpec refund = spec(registry, "refund_order");

        System.out.println("== refund_order as the model sees it ==");
        System.out.println("  " + refund.toJsonSchema());

        System.out.println("== Validator cases ==");
        Map<String, Map<String, Object>> cases = new LinkedHashMap<>();
        cases.put("valid", args("order_id", "ES-1042", "amount_inr", 1200, "reason", "damaged"));
        cases.put("\"5\" as string", args("order_id", "ES-1042", "amount_inr", "5", "reason", "late"));
        cases.put("\"true\" as string", args("order_id", "ES-1042", "amount_inr", 300, "reason", "late", "notify_customer", "true"));
        cases.put("\"1,200\"", args("order_id", "ES-1042", "amount_inr", "1,200", "reason", "damaged"));
        cases.put("\"05\"", args("order_id", "ES-1042", "amount_inr", "05", "reason", "damaged"));
        cases.put("12.5", args("order_id", "ES-1042", "amount_inr", 12.5, "reason", "damaged"));
        cases.put("zero", args("order_id", "ES-1042", "amount_inr", 0, "reason", "late"));
        cases.put("missing reason", args("order_id", "ES-1042", "amount_inr", 300));
        cases.put("enum + extra", args("order_id", "ES-1042", "amount_inr", 300, "reason", "broken", "customer_id", "u-2"));
        cases.put("id as number", args("order_id", 1042, "amount_inr", 300, "reason", "late"));
        cases.put("blank id, \"yes\"", args("order_id", " ", "amount_inr", 300, "reason", "late", "notify_customer", "yes"));
        for (var c : cases.entrySet()) {
            Validation v = ArgumentValidator.check(refund, c.getValue());
            String verdict = v.ok() ? "OK      " + Json.obj(v.args()) + (v.coerced().isEmpty() ? "" : " coerced " + v.coerced())
                    : "INVALID " + String.join("; ", v.problems());
            System.out.printf("  %-17s %s%n", c.getKey(), verdict);
        }

        System.out.println("== Self-correction: the error goes back as a tool_result ==");
        ToolContext asha = new ToolContext("u-1");
        call(registry, asha, "toolu_11", "refund_order", args("order_id", "ES-1042", "amount_inr", "1,200", "reason", "broken"));
        call(registry, asha, "toolu_12", "refund_order", args("order_id", "ES-1042", "amount_inr", 1200, "reason", "damaged"));
        System.out.println("  refund handler ran " + desk.refundCalls.get() + " time(s)");

        System.out.println("== Level 1 still holds ==");
        call(registry, asha, "toolu_13", "get_order", args("order_id", "ES-2001"));
        call(registry, asha, "toolu_14", "get_ordr", args("order_id", "ES-1042"));
        expectError("duplicate tool", () -> registry.register(new ToolSpec("get_order", "Another one", List.of()), (c, a) -> "{}"));
        expectError("min > max", () -> Param.integer("qty", true, "Quantity", 10, 1));
        expectError("range on a string", () -> new Param("note", ParamType.STRING, false, "Note", null, 1L, 5L));
    }
}
```

```output
== refund_order as the model sees it ==
  {"name":"refund_order","description":"Refund part or all of an order to the original payment method.","input_schema":{"type":"object","properties":{"order_id":{"type":"string","description":"Order id like ES-1042"},"amount_inr":{"type":"integer","description":"Whole rupees to refund","minimum":1,"maximum":50000},"reason":{"type":"string","description":"Why the customer wants money back","enum":["damaged","late","wrong_item","other"]},"notify_customer":{"type":"boolean","description":"Email the customer about the refund"}},"required":["order_id","amount_inr","reason"],"additionalProperties":false}}
== Validator cases ==
  valid             OK      {"order_id":"ES-1042","amount_inr":1200,"reason":"damaged"}
  "5" as string     OK      {"order_id":"ES-1042","amount_inr":5,"reason":"late"} coerced [amount_inr]
  "true" as string  OK      {"order_id":"ES-1042","amount_inr":300,"reason":"late","notify_customer":true} coerced [notify_customer]
  "1,200"           INVALID 'amount_inr' must be an integer like 1200, got string '1,200'
  "05"              INVALID 'amount_inr' must be an integer like 1200, got string '05'
  12.5              INVALID 'amount_inr' must be an integer like 1200, got 12.5
  zero              INVALID 'amount_inr' must be between 1 and 50000, got 0
  missing reason    INVALID missing required field 'reason'
  enum + extra      INVALID 'reason' must be one of [damaged, late, wrong_item, other], got string 'broken'; unknown field 'customer_id'
  id as number      INVALID 'order_id' must be a string, got 1042
  blank id, "yes"   INVALID 'order_id' must not be blank; 'notify_customer' must be true or false, got string 'yes'
== Self-correction: the error goes back as a tool_result ==
  u-1 toolu_11 refund_order {"order_id":"ES-1042","amount_inr":"1,200","reason":"broken"} -> ERROR INVALID_ARGUMENTS {"error":"INVALID_ARGUMENTS","tool":"refund_order","problems":["'amount_inr' must be an integer like 1200, got string '1,200'","'reason' must be one of [damaged, late, wrong_item, other], got string 'broken'"]}
  u-1 toolu_12 refund_order {"order_id":"ES-1042","amount_inr":1200,"reason":"damaged"} -> OK {"refund_id":"RF-1","order_id":"ES-1042","amount_inr":1200}
  refund handler ran 1 time(s)
== Level 1 still holds ==
  u-1 toolu_13 get_order {"order_id":"ES-2001"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-2001 not found for this customer. Ask the customer to confirm the order id."}
  u-1 toolu_14 get_ordr {"order_id":"ES-1042"} -> ERROR UNKNOWN_TOOL {"error":"UNKNOWN_TOOL","message":"No tool named 'get_ordr'","available":["get_order","refund_order"]}
duplicate tool: ValidationException - Tool already registered: get_order
min > max: ValidationException - min > max for qty
range on a string: ValidationException - Only INTEGER parameters have a range: note
```

### Walkthrough

- Schema line mein `"minimum":1,"maximum":50000` aur `"additionalProperties":false` hain: validator wahi rules lagata hai jo model ko bataye gaye.
- `"5"` aur `"true"` coerce hue (typed output mein `5` aur `true` bina quotes, aur `coerced [...]` mein naam). `"1,200"`, `"05"` aur `12.5` reject: ek-matlab wala rule.
- `enum + extra` aur `blank id, "yes"` wale cases mein do-do problems ek saath aaye. Model ko ek hi baar mein poori list milti hai.
- `zero`: type sahi hai, range nahi. Message mein range likhi hai, taaki model ko pata chale kya bhejna hai.
- Self-correction: toolu_11 mein do galtiyaan, result `INVALID_ARGUMENTS` aur dono problems. toolu_12 (model ka agla turn) sahi hai aur RF-1 bana. `refund handler ran 1 time(s)`: galat call handler tak pahuncha hi nahi.

::: warn
Validator ko handler ke andar likhna (har handler apna `if (!(x instanceof Long))`) sabse common galti hai. Pehle hi tool pe ek check chhoot jaata hai, aur error messages har tool mein alag shape ke hote hain. Validation ek jagah, spec se driven, handler se pehle.
:::

## Level 3: the agent loop with stop conditions

::: interview
"Ab asli flow chahiye: user ka message model ko jaaye, model tool calls maange, tum chalao, results wapas do, aur ye tab tak chale jab tak model final jawab na de de. Ek turn mein model kai tools maang sakta hai. Aur ye loop kabhi hamesha ke liye nahi chalna chahiye. Haan, ek baat: courier wala tool aaj timeout de raha hai, usse poora chat crash nahi hona chahiye."
:::

### Kya badla aur kyun

1. **Model ek seam hai.** `interface ChatModel { ModelReply next(ModelRequest request); }`. `ModelRequest` mein tools aur poora transcript (`List<Message>`) jaata hai, kyunki API stateless hai ([aie-05](#/topic/aie-05)). `ModelReply` ya toh tool calls hai (`StopReason.TOOL_USE`) ya final text (`END_TURN`).
2. **`ScriptedModel`** har conversation (pehle user message se key) ke liye canned replies deta hai aur ginta hai ki kitni baar bulaya gaya. Saath mein wo asli API ka ek rule enforce karta hai: har `tool_use` ka `tool_result` **agle hi message** mein hona chahiye, warna exception (asli API 400 deti hai). Isse runner ka bug demo mein hi pakda jaata hai.
3. **`AgentRunner.run(userId, task)`**: loop. Har step = ek model call. Ek turn ke calls model ke order mein ek-ek karke chalte hain, aur turn ke **saare results ek hi user message** mein jaate hain, har ek apne call id ke saath.
4. **Teen stop conditions.** Final answer (`COMPLETED`); step budget (`maxSteps` model calls ke baad `STOPPED STEP_BUDGET`); aur **same failing call dobara** (same tool + same arguments, key order se farak nahi, do baar fail: `STOPPED REPEATED_FAILURE`). Pehla error model ko sudharne ka mauka hai; wahi call dobara wahi error de raha hai toh model kuch naya nahi seekh raha.
5. **Crash bhi ek result.** `invoke` ab `RuntimeException` bhi pakadta hai: model ko `TOOL_FAILED` aur ek reference id (`E-1`) milta hai, aur poori detail (exception, internal host) sirf server log mein. Stack trace ya internal IP model ko kabhi nahi: wo use user ko bol sakta hai.

`Param`, `ToolSpec`, `ArgumentValidator`, `ToolCall`, `ToolContext`, `ToolResult` aur handlers nahi badle; `ErrorCode` mein `TOOL_FAILED` juda, aur registry ko constructor mein server log mila. (Listing chhoti rakhne ke liye `toJson()` / `toJsonSchema()` Level 3 aur 4 mein sirf ek comment hain; real `ChatModel` adapter unhi se request banata hai.)

```mermaid
flowchart TD
    A["user message"] --> B{"steps == maxSteps?"}
    B -- yes --> S1["STOPPED STEP_BUDGET"]
    B -- no --> C["model.next(tools, transcript)"]
    C --> D{"stop reason"}
    D -- END_TURN --> E["COMPLETED with the answer"]
    D -- TOOL_USE --> F["run each call in order, collect results"]
    F --> G["append ONE user message with all results"]
    G --> H{"same call failed twice?"}
    H -- yes --> S2["STOPPED REPEATED_FAILURE"]
    H -- no --> B
```

| Stop condition | Kya pakadta hai | Is demo mein |
|---|---|---|
| Final answer | Model ka kaam poora | R-1, R-2 |
| Step budget | Model ghoom raha hai, har baar kuch naya try karke | R-4: har guess alag id, repeat detector chup, budget ne roka |
| Same failing call | Model error padh ke bhi kuch nahi badal raha | R-3: ES-9999 do baar |

::: note
**Current as of Dec 2026** (docs/ai-facts.md L5, L13, F2): Parallel tool use default on hai; API execution order tay nahi karti (independent reads saath chalao, side effects ek-ek karke), aur saare results **ek hi** user message mein bhejo; jo call skip kiya uska bhi `is_error: true` result do. Docs retries cap karne ko kehte hain kyunki model `is_error` ke baad wahi tool dobara bula sakta hai. SDK ka tool runner (beta) yahi loop chalata hai, `max_iterations` tak, aur exceptions ko `is_error` results banata hai. `stop_reason` ke aur values bhi hain (`max_tokens`, `refusal`, `pause_turn`, ...): asli loop mein `max_tokens` pe adhoora tool call kabhi execute mat karo.
:::

```java run
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

public class Main {

    enum ParamType { STRING, INTEGER, BOOLEAN, ENUM }

    enum Status { OK, ERROR }

    enum ErrorCode { NONE, UNKNOWN_TOOL, INVALID_ARGUMENTS, TOOL_ERROR, TOOL_FAILED }

    enum Role { USER, ASSISTANT }

    /** The two stop reasons the loop acts on (the API's tool_use and end_turn). */
    enum StopReason { TOOL_USE, END_TURN }

    enum RunStatus { COMPLETED, STOPPED }

    enum EndReason { FINAL_ANSWER, STEP_BUDGET, REPEATED_FAILURE }

    /** A bug in our own code or config (bad spec, null input): fail loudly. */
    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a handler for an expected business failure. The message is written for the model to read. */
    static final class ToolError extends RuntimeException {
        ToolError(String message) { super(message); }
    }

    /** Tiny JSON writer: enough for schemas, arguments and tool results. */
    static final class Json {
        static String str(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
        static String value(Object v) { return v instanceof String s ? str(s) : String.valueOf(v); }
        static String list(Collection<String> items) { return items.stream().map(Json::str).collect(Collectors.joining(",", "[", "]")); }

        static String obj(Map<String, ?> m) {
            return m.entrySet().stream().map(e -> str(e.getKey()) + ":" + value(e.getValue())).collect(Collectors.joining(",", "{", "}"));
        }
    }

    /** Level 2 adds min/max for INTEGER parameters. */
    record Param(String name, ParamType type, boolean required, String description, List<String> values, Long min, Long max) {
        static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]{0,63}");

        Param {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad parameter name: " + name);
            if (type == null) throw new ValidationException("Type is required for " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            values = values == null ? List.of() : List.copyOf(values);
            if (type == ParamType.ENUM && values.isEmpty()) throw new ValidationException("ENUM parameter " + name + " needs values");
            if (type != ParamType.ENUM && !values.isEmpty()) throw new ValidationException("Only ENUM parameters have values: " + name);
            if (type != ParamType.INTEGER && (min != null || max != null)) throw new ValidationException("Only INTEGER parameters have a range: " + name);
            if ((min == null) != (max == null)) throw new ValidationException("Give both min and max for " + name);
            if (min != null && min > max) throw new ValidationException("min > max for " + name);
        }

        static Param string(String name, boolean required, String description) { return new Param(name, ParamType.STRING, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description) { return new Param(name, ParamType.INTEGER, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description, long min, long max) { return new Param(name, ParamType.INTEGER, required, description, null, min, max); }
        static Param bool(String name, boolean required, String description) { return new Param(name, ParamType.BOOLEAN, required, description, null, null, null); }
        static Param oneOf(String name, boolean required, String description, String... values) { return new Param(name, ParamType.ENUM, required, description, List.of(values), null, null); }
        // toJson() as in Level 2: a real ChatModel adapter uses it to build the request. Left out to keep this listing short.
    }

    /** What the model is told about a tool: name, description, parameters. */
    record ToolSpec(String name, String description, List<Param> params) {
        static final Pattern NAME = Pattern.compile("[a-zA-Z0-9_-]{1,128}");   // the provider's rule, see the note box

        ToolSpec {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad tool name: " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            params = List.copyOf(params);
            Set<String> seen = new HashSet<>();
            for (Param p : params)
                if (!seen.add(p.name())) throw new ValidationException("Duplicate parameter " + p.name() + " in " + name);
        }

        Optional<Param> param(String name) { return params.stream().filter(p -> p.name().equals(name)).findFirst(); }

        // toJsonSchema() as in Level 2, left out here.
    }

    /** Level 2: the typed arguments the handler will get, or every problem at once. */
    record Validation(List<String> problems, Map<String, Object> args, List<String> coerced) {
        boolean ok() { return problems.isEmpty(); }
    }

    static final class ArgumentValidator {
        // "5" -> 5 is allowed: one meaning, no guessing. "05", "5.0", "1,200", " 5" are rejected.
        private static final Pattern CANONICAL_INT = Pattern.compile("0|-?[1-9][0-9]{0,17}");

        static Validation check(ToolSpec spec, Map<String, Object> input) {
            List<String> problems = new ArrayList<>();
            List<String> coerced = new ArrayList<>();
            Map<String, Object> typed = new LinkedHashMap<>();
            for (Param p : spec.params()) {
                Object v = input.get(p.name());
                if (v == null) {
                    if (p.required()) problems.add("missing required field '" + p.name() + "'");
                    continue;
                }
                Object t = convert(p, v, problems, coerced);
                if (t != null) typed.put(p.name(), t);
            }
            for (String k : new TreeSet<>(input.keySet()))            // additionalProperties: false
                if (spec.param(k).isEmpty()) problems.add("unknown field '" + k + "'");
            return new Validation(List.copyOf(problems), Collections.unmodifiableMap(typed), List.copyOf(coerced));
        }

        /** The typed value, or null after recording a problem. */
        private static Object convert(Param p, Object v, List<String> problems, List<String> coerced) {
            String n = "'" + p.name() + "'";
            switch (p.type()) {
                case STRING -> {
                    if (!(v instanceof String s)) { problems.add(n + " must be a string, got " + show(v)); return null; }
                    if (s.isBlank()) { problems.add(n + " must not be blank"); return null; }
                    return s;
                }
                case ENUM -> {
                    if (v instanceof String s && p.values().contains(s)) return s;
                    problems.add(n + " must be one of " + p.values() + ", got " + show(v));
                    return null;
                }
                case BOOLEAN -> {
                    if (v instanceof Boolean b) return b;
                    if (v.equals("true") || v.equals("false")) { coerced.add(p.name()); return Boolean.valueOf((String) v); }
                    problems.add(n + " must be true or false, got " + show(v));
                    return null;
                }
                case INTEGER -> {
                    Long x = null;
                    if (v instanceof Integer || v instanceof Long) x = ((Number) v).longValue();
                    else if (v instanceof String s && CANONICAL_INT.matcher(s).matches()) { x = Long.parseLong(s); coerced.add(p.name()); }
                    if (x == null) { problems.add(n + " must be an integer like 1200, got " + show(v)); return null; }
                    if (p.min() != null && (x < p.min() || x > p.max())) {
                        problems.add(n + " must be between " + p.min() + " and " + p.max() + ", got " + x);
                        return null;
                    }
                    return x;
                }
            }
            throw new AssertionError(p.type());
        }

        private static String show(Object v) { return v instanceof String s ? "string '" + s + "'" : String.valueOf(v); }
    }

    /** One tool_use from the model: its id, the tool name and the parsed arguments. */
    record ToolCall(String id, String name, Map<String, Object> args) {
        ToolCall {
            if (id == null || id.isBlank()) throw new ValidationException("Tool call id is required");
            if (name == null) throw new ValidationException("Tool name is required");    // the adapter always sets one
            if (args == null) throw new ValidationException("Arguments are required (may be empty)");
            args = Collections.unmodifiableMap(new LinkedHashMap<>(args));
        }
    }

    /** Who the tool runs for. Comes from the logged-in session, never from the model's arguments. */
    record ToolContext(String userId) {
        ToolContext {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
        }
    }

    @FunctionalInterface
    interface ToolHandler { String handle(ToolContext ctx, Map<String, Object> args); }

    /** What goes back to the model as a tool_result. ERROR maps to is_error = true. */
    record ToolResult(String callId, Status status, ErrorCode code, String content) {
        static ToolResult ok(String callId, String content) { return new ToolResult(callId, Status.OK, ErrorCode.NONE, content); }
        static ToolResult error(String callId, ErrorCode code, String content) { return new ToolResult(callId, Status.ERROR, code, content); }
    }

    /** Ordered log lines (server log, trace). Full error details stay here; the model only gets a reference id. */
    static final class LineLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    static final class ToolRegistry {
        private record Entry(ToolSpec spec, ToolHandler handler) {}

        private final Map<String, Entry> tools = new ConcurrentHashMap<>();
        private final LineLog log;
        private final AtomicLong errorSeq = new AtomicLong();

        ToolRegistry(LineLog log) { this.log = Objects.requireNonNull(log, "log"); }

        void register(ToolSpec spec, ToolHandler handler) {
            if (spec == null || handler == null) throw new ValidationException("Spec and handler are required");
            if (tools.putIfAbsent(spec.name(), new Entry(spec, handler)) != null)       // atomic: two registrations, one wins
                throw new ValidationException("Tool already registered: " + spec.name());
        }

        /** The tool list we send to the model, in a stable order (a stable prefix also keeps the prompt cacheable). */
        List<ToolSpec> specs() {
            return tools.values().stream().map(Entry::spec).sorted(Comparator.comparing(ToolSpec::name)).toList();
        }

        List<String> names() { return specs().stream().map(ToolSpec::name).toList(); }

        /** Never throws for the model's mistakes: an unknown tool or bad arguments is a result the model can read. */
        ToolResult invoke(ToolContext ctx, ToolCall call) {
            if (ctx == null || call == null) throw new ValidationException("Context and call are required");
            Entry e = tools.get(call.name());
            if (e == null)
                return ToolResult.error(call.id(), ErrorCode.UNKNOWN_TOOL, "{\"error\":\"UNKNOWN_TOOL\",\"message\":"
                        + Json.str("No tool named '" + call.name() + "'") + ",\"available\":" + Json.list(names()) + "}");
            Validation v = ArgumentValidator.check(e.spec(), call.args());
            if (!v.ok())                                                    // the handler never sees bad input
                return ToolResult.error(call.id(), ErrorCode.INVALID_ARGUMENTS, "{\"error\":\"INVALID_ARGUMENTS\",\"tool\":"
                        + Json.str(call.name()) + ",\"problems\":" + Json.list(v.problems()) + "}");
            try {
                return ToolResult.ok(call.id(), e.handler().handle(ctx, v.args()));
            } catch (ToolError err) {
                return ToolResult.error(call.id(), ErrorCode.TOOL_ERROR,
                        "{\"error\":\"TOOL_ERROR\",\"message\":" + Json.str(err.getMessage()) + "}");
            } catch (RuntimeException crash) {                              // Level 3: a crash must not kill the run
                String ref = "E-" + errorSeq.incrementAndGet();
                log.add(ref + " " + call.name() + " for " + ctx.userId() + " failed: " + crash);
                return ToolResult.error(call.id(), ErrorCode.TOOL_FAILED, "{\"error\":\"TOOL_FAILED\",\"message\":"
                        + Json.str(call.name() + " failed on our side (ref " + ref + "). Tell the user to try again later.") + "}");
            }
        }
    }

    // ---------------- the model side ----------------

    /** One model turn: either tool calls (stop = TOOL_USE) or a final answer (stop = END_TURN). */
    record ModelReply(StopReason stop, String text, List<ToolCall> calls) {
        ModelReply {
            calls = List.copyOf(calls);
            if ((stop == StopReason.TOOL_USE) == calls.isEmpty()) throw new ValidationException("TOOL_USE needs calls, END_TURN has none");
        }

        static ModelReply tools(ToolCall... calls) { return new ModelReply(StopReason.TOOL_USE, "", List.of(calls)); }
        static ModelReply answer(String text) { return new ModelReply(StopReason.END_TURN, text, List.of()); }
    }

    /** A transcript message. User messages carry text or tool results; assistant messages carry text or tool calls. */
    record Message(Role role, String text, List<ToolCall> calls, List<ToolResult> results) {
        static Message user(String text) { return new Message(Role.USER, text, List.of(), List.of()); }
        static Message assistant(ModelReply r) { return new Message(Role.ASSISTANT, r.text(), r.calls(), List.of()); }
        static Message toolResults(List<ToolResult> rs) { return new Message(Role.USER, "", List.of(), List.copyOf(rs)); }

        String summary() {
            if (!calls.isEmpty()) return "assistant" + calls.stream().map(ToolCall::id).toList();
            if (!results.isEmpty()) return "user" + results.stream().map(ToolResult::callId).toList();
            return role == Role.USER ? "user(text)" : "assistant(text)";
        }
    }

    record ModelRequest(List<ToolSpec> tools, List<Message> messages) {}

    /** The seam. A real implementation calls an LLM API; tests and demos use ScriptedModel. */
    interface ChatModel { ModelReply next(ModelRequest request); }

    /** Canned replies per conversation (keyed by the first user message), plus the API's tool_result rule. */
    static final class ScriptedModel implements ChatModel {
        private final Map<String, Deque<ModelReply>> scripts = new ConcurrentHashMap<>();
        final AtomicInteger calls = new AtomicInteger();

        void script(String task, ModelReply... replies) { scripts.put(task, new ArrayDeque<>(List.of(replies))); }

        @Override public ModelReply next(ModelRequest request) {
            List<Message> ms = request.messages();
            checkProtocol(ms);
            calls.incrementAndGet();
            Deque<ModelReply> q = scripts.get(ms.get(0).text());
            ModelReply r = q == null ? null : q.poll();
            if (r == null) throw new IllegalStateException("No scripted reply left for: " + ms.get(0).text());
            return r;
        }

        /** The real API answers 400 if a tool_use is not answered by a tool_result in the very next message. */
        private static void checkProtocol(List<Message> ms) {
            for (int i = 0; i < ms.size(); i++) {
                Message m = ms.get(i);
                if (m.role() != Role.ASSISTANT || m.calls().isEmpty()) continue;
                Set<String> want = new TreeSet<>(m.calls().stream().map(ToolCall::id).toList());
                Set<String> got = new TreeSet<>(i + 1 < ms.size() ? ms.get(i + 1).results().stream().map(ToolResult::callId).toList() : List.of());
                if (!want.equals(got)) throw new IllegalStateException("tool_use ids " + want + " not answered by the next message: " + got);
            }
            if (ms.get(ms.size() - 1).role() != Role.USER) throw new IllegalStateException("The last message must be a user message");
        }
    }

    record RunResult(String runId, RunStatus status, EndReason reason, String answer, int steps, List<String> trace, List<Message> messages) {}

    /** Level 3: model -> tool calls -> results -> model ..., until an answer or a stop condition. */
    static final class AgentRunner {
        static final int MAX_IDENTICAL_FAILURES = 2;   // same tool + same arguments failing twice: stop

        private final ChatModel model;
        private final ToolRegistry registry;
        private final int maxSteps;                    // one step = one model call
        private final AtomicLong seq = new AtomicLong();

        AgentRunner(ChatModel model, ToolRegistry registry, int maxSteps) {
            if (maxSteps < 1) throw new ValidationException("maxSteps must be at least 1");
            this.model = Objects.requireNonNull(model, "model");
            this.registry = Objects.requireNonNull(registry, "registry");
            this.maxSteps = maxSteps;
        }

        RunResult run(String userId, String task) {
            if (task == null || task.isBlank()) throw new ValidationException("Task is required");
            ToolContext ctx = new ToolContext(userId);
            String runId = "R-" + seq.incrementAndGet();
            List<Message> messages = new ArrayList<>(List.of(Message.user(task)));
            List<String> trace = new ArrayList<>();
            Map<String, Integer> failures = new HashMap<>();     // fingerprint -> how many times it failed
            int steps = 0;
            while (true) {
                if (steps == maxSteps) return end(runId, RunStatus.STOPPED, EndReason.STEP_BUDGET, null, steps, trace, messages);
                ModelReply reply = model.next(new ModelRequest(registry.specs(), List.copyOf(messages)));
                steps++;
                messages.add(Message.assistant(reply));
                if (reply.stop() == StopReason.END_TURN) {
                    trace.add("step " + steps + " answer: " + reply.text());
                    return end(runId, RunStatus.COMPLETED, EndReason.FINAL_ANSWER, reply.text(), steps, trace, messages);
                }
                List<ToolResult> results = new ArrayList<>();
                boolean repeated = false;
                for (ToolCall call : reply.calls()) {             // in the model's order, one at a time
                    ToolResult r = registry.invoke(ctx, call);
                    results.add(r);
                    trace.add("step " + steps + " " + call.id() + " " + call.name() + " " + Json.obj(call.args())
                            + " -> " + r.status() + (r.code() == ErrorCode.NONE ? "" : " " + r.code()) + " " + r.content());
                    if (r.status() == Status.ERROR && failures.merge(fingerprint(call), 1, Integer::sum) >= MAX_IDENTICAL_FAILURES)
                        repeated = true;
                }
                messages.add(Message.toolResults(results));        // every result of the turn in ONE user message
                if (repeated) return end(runId, RunStatus.STOPPED, EndReason.REPEATED_FAILURE, null, steps, trace, messages);
            }
        }

        /** Same tool + same arguments, whatever order the model wrote the keys in. */
        static String fingerprint(ToolCall c) { return c.name() + Json.obj(new TreeMap<>(c.args())); }

        private static RunResult end(String id, RunStatus s, EndReason why, String answer, int steps, List<String> trace, List<Message> ms) {
            return new RunResult(id, s, why, answer, steps, List.copyOf(trace), List.copyOf(ms));
        }
    }

    // ---------------- a fake support backend (Tealcart) ----------------

    record Order(String id, String userId, String status, BigDecimal paid) {}

    static final class SupportDesk {
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final Map<String, BigDecimal> refunded = new ConcurrentHashMap<>();
        private final AtomicLong refundSeq = new AtomicLong();
        final AtomicInteger refundCalls = new AtomicInteger();

        void addOrder(Order o) { orders.put(o.id(), o); }

        /** Another customer's order looks exactly like a missing one: no leak that it exists. */
        Order orderFor(String userId, String orderId) {
            Order o = orders.get(orderId);
            if (o == null || !o.userId().equals(userId))
                throw new ToolError("Order " + orderId + " not found for this customer. Ask the customer to confirm the order id.");
            return o;
        }

        synchronized String refund(String userId, String orderId, BigDecimal amount) {
            refundCalls.incrementAndGet();
            Order o = orderFor(userId, orderId);
            BigDecimal left = o.paid().subtract(refunded.getOrDefault(orderId, BigDecimal.ZERO));
            if (amount.compareTo(left) > 0)
                throw new ToolError("Refund " + amount + " is more than the " + left + " still refundable on " + orderId + ".");
            refunded.merge(orderId, amount, BigDecimal::add);
            return "RF-" + refundSeq.incrementAndGet();
        }
    }

    static Map<String, Object> args(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    static void registerTools(ToolRegistry registry, SupportDesk desk) {
        registry.register(new ToolSpec("get_order", "Look up one of the signed-in customer's orders: status and amount paid.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))),
                (ctx, a) -> {
                    Order o = desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    return Json.obj(args("order_id", o.id(), "status", o.status(), "paid_inr", o.paid()));
                });
        registry.register(new ToolSpec("refund_order", "Refund part or all of an order to the original payment method.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"),
                                Param.integer("amount_inr", true, "Whole rupees to refund", 1, 50_000),
                                Param.oneOf("reason", true, "Why the customer wants money back", "damaged", "late", "wrong_item", "other"),
                                Param.bool("notify_customer", false, "Email the customer about the refund"))),
                (ctx, a) -> {
                    // Safe casts now: the validator already turned amount_inr into a Long.
                    BigDecimal amount = BigDecimal.valueOf((Long) a.get("amount_inr"));
                    String id = desk.refund(ctx.userId(), (String) a.get("order_id"), amount);
                    return Json.obj(args("refund_id", id, "order_id", a.get("order_id"), "amount_inr", amount));
                });
        registry.register(new ToolSpec("track_shipment", "Live courier tracking for one of the signed-in customer's orders.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))),
                (ctx, a) -> {
                    desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    throw new IllegalStateException("courier API timeout after 3000 ms (host 10.20.3.4:443)");   // the courier is down today
                });
    }

    static ToolCall tc(String id, String tool, Object... kv) { return new ToolCall(id, tool, args(kv)); }

    static void show(RunResult r, String who, String task) {
        System.out.println(r.runId() + " " + who + ": " + task);
        for (String line : r.trace()) System.out.println("  " + line);
        System.out.println("  => " + r.status() + " " + r.reason() + " after " + r.steps() + " step(s)");
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        SupportDesk desk = new SupportDesk();
        desk.addOrder(new Order("ES-1042", "u-1", "DELIVERED", new BigDecimal("2400")));
        desk.addOrder(new Order("ES-1077", "u-1", "SHIPPED", new BigDecimal("999")));
        desk.addOrder(new Order("ES-2001", "u-2", "DELIVERED", new BigDecimal("5000")));

        LineLog serverLog = new LineLog();
        ToolRegistry registry = new ToolRegistry(serverLog);
        registerTools(registry, desk);
        ScriptedModel model = new ScriptedModel();
        AgentRunner runner = new AgentRunner(model, registry, 4);

        String t1 = "Status of ES-1042 and ES-1077? ES-1042 came damaged, refund 1200.";
        model.script(t1,
                ModelReply.tools(tc("toolu_01", "get_order", "order_id", "ES-1042"), tc("toolu_02", "get_order", "order_id", "ES-1077")),
                ModelReply.tools(tc("toolu_03", "refund_order", "order_id", "ES-1042", "amount_inr", "1,200", "reason", "damaged")),
                ModelReply.tools(tc("toolu_04", "refund_order", "order_id", "ES-1042", "amount_inr", 1200, "reason", "damaged")),
                ModelReply.answer("ES-1042 was delivered and ES-1077 has shipped. Refund RF-1 of INR 1200 is on its way."));
        String t2 = "Where is my parcel ES-1077?";
        model.script(t2,
                ModelReply.tools(tc("toolu_05", "track_order", "order_id", "ES-1077")),
                ModelReply.tools(tc("toolu_06", "track_shipment", "order_id", "ES-1077")),
                ModelReply.answer("Live tracking is down right now. ES-1077 has shipped; please check again in an hour."));
        String t3 = "Refund ES-9999, it never came.";
        model.script(t3,
                ModelReply.tools(tc("toolu_07", "get_order", "order_id", "ES-9999")),
                ModelReply.tools(tc("toolu_08", "get_order", "order_id", "ES-9999")),
                ModelReply.tools(tc("toolu_09", "get_order", "order_id", "ES-9999")));
        String t4 = "I forgot my order id, find it.";
        model.script(t4,
                ModelReply.tools(tc("toolu_10", "get_order", "order_id", "ES-1001")),
                ModelReply.tools(tc("toolu_11", "get_order", "order_id", "ES-1002")),
                ModelReply.tools(tc("toolu_12", "get_order", "order_id", "ES-1003")),
                ModelReply.tools(tc("toolu_13", "get_order", "order_id", "ES-1004")),
                ModelReply.answer("Your order is ES-1005."));

        System.out.println("== Happy path: two calls in one turn, then a self-correction ==");
        RunResult r1 = runner.run("u-1", t1);
        show(r1, "Asha", t1);
        System.out.println("  transcript: " + r1.messages().stream().map(Message::summary).toList());

        System.out.println("== Unknown tool, then a tool that crashes ==");
        show(runner.run("u-1", t2), "Asha", t2);
        for (String line : serverLog.drain()) System.out.println("  server log: " + line);

        System.out.println("== Same failing call twice ==");
        show(runner.run("u-2", t3), "Ravi", t3);

        System.out.println("== Guessing ids: every call is different, the step budget stops it ==");
        int before = model.calls.get();
        show(runner.run("u-2", t4), "Ravi", t4);
        System.out.println("  model calls in this run: " + (model.calls.get() - before) + " (the scripted answer was never reached)");

        System.out.println("== Earlier levels and the protocol rule ==");
        expectError("blank task", () -> runner.run("u-1", " "));
        expectError("zero budget", () -> new AgentRunner(model, registry, 0));
        List<Message> broken = List.of(Message.user(t1),
                Message.assistant(ModelReply.tools(tc("toolu_99", "get_order", "order_id", "ES-1042"))), Message.user("hello"));
        expectError("missing tool_result", () -> model.next(new ModelRequest(List.of(), broken)));
        System.out.println("  refund handler calls so far: " + desk.refundCalls.get() + " (the validator stopped toolu_03)");
    }
}
```

```output
== Happy path: two calls in one turn, then a self-correction ==
R-1 Asha: Status of ES-1042 and ES-1077? ES-1042 came damaged, refund 1200.
  step 1 toolu_01 get_order {"order_id":"ES-1042"} -> OK {"order_id":"ES-1042","status":"DELIVERED","paid_inr":2400}
  step 1 toolu_02 get_order {"order_id":"ES-1077"} -> OK {"order_id":"ES-1077","status":"SHIPPED","paid_inr":999}
  step 2 toolu_03 refund_order {"order_id":"ES-1042","amount_inr":"1,200","reason":"damaged"} -> ERROR INVALID_ARGUMENTS {"error":"INVALID_ARGUMENTS","tool":"refund_order","problems":["'amount_inr' must be an integer like 1200, got string '1,200'"]}
  step 3 toolu_04 refund_order {"order_id":"ES-1042","amount_inr":1200,"reason":"damaged"} -> OK {"refund_id":"RF-1","order_id":"ES-1042","amount_inr":1200}
  step 4 answer: ES-1042 was delivered and ES-1077 has shipped. Refund RF-1 of INR 1200 is on its way.
  => COMPLETED FINAL_ANSWER after 4 step(s)
  transcript: [user(text), assistant[toolu_01, toolu_02], user[toolu_01, toolu_02], assistant[toolu_03], user[toolu_03], assistant[toolu_04], user[toolu_04], assistant(text)]
== Unknown tool, then a tool that crashes ==
R-2 Asha: Where is my parcel ES-1077?
  step 1 toolu_05 track_order {"order_id":"ES-1077"} -> ERROR UNKNOWN_TOOL {"error":"UNKNOWN_TOOL","message":"No tool named 'track_order'","available":["get_order","refund_order","track_shipment"]}
  step 2 toolu_06 track_shipment {"order_id":"ES-1077"} -> ERROR TOOL_FAILED {"error":"TOOL_FAILED","message":"track_shipment failed on our side (ref E-1). Tell the user to try again later."}
  step 3 answer: Live tracking is down right now. ES-1077 has shipped; please check again in an hour.
  => COMPLETED FINAL_ANSWER after 3 step(s)
  server log: E-1 track_shipment for u-1 failed: java.lang.IllegalStateException: courier API timeout after 3000 ms (host 10.20.3.4:443)
== Same failing call twice ==
R-3 Ravi: Refund ES-9999, it never came.
  step 1 toolu_07 get_order {"order_id":"ES-9999"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-9999 not found for this customer. Ask the customer to confirm the order id."}
  step 2 toolu_08 get_order {"order_id":"ES-9999"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-9999 not found for this customer. Ask the customer to confirm the order id."}
  => STOPPED REPEATED_FAILURE after 2 step(s)
== Guessing ids: every call is different, the step budget stops it ==
R-4 Ravi: I forgot my order id, find it.
  step 1 toolu_10 get_order {"order_id":"ES-1001"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-1001 not found for this customer. Ask the customer to confirm the order id."}
  step 2 toolu_11 get_order {"order_id":"ES-1002"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-1002 not found for this customer. Ask the customer to confirm the order id."}
  step 3 toolu_12 get_order {"order_id":"ES-1003"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-1003 not found for this customer. Ask the customer to confirm the order id."}
  step 4 toolu_13 get_order {"order_id":"ES-1004"} -> ERROR TOOL_ERROR {"error":"TOOL_ERROR","message":"Order ES-1004 not found for this customer. Ask the customer to confirm the order id."}
  => STOPPED STEP_BUDGET after 4 step(s)
  model calls in this run: 4 (the scripted answer was never reached)
== Earlier levels and the protocol rule ==
blank task: ValidationException - Task is required
zero budget: ValidationException - maxSteps must be at least 1
missing tool_result: IllegalStateException - tool_use ids [toolu_99] not answered by the next message: []
  refund handler calls so far: 1 (the validator stopped toolu_03)
```

### Walkthrough

- R-1 step 1: ek turn mein do `get_order` calls, order mein chale. Transcript line dikhati hai: `assistant[toolu_01, toolu_02]` ke baad ek hi `user[toolu_01, toolu_02]`. Step 2 ka `"1,200"` Level 2 ke validator ne roka, step 3 mein model ne number bheja. 4 model calls, `maxSteps` = 4 ke andar.
- R-2: `track_order` unknown, result mein available list thi, model ne agle step mein `track_shipment` chuna. Wo crash hua (courier timeout): model ko sirf "ref E-1", aur server log mein poora exception aur internal host. Run zinda raha aur model ne user ko saaf jawab diya.
- R-3: `ES-9999` do baar, dono baar same error. Doosri failure pe run `REPEATED_FAILURE` se ruka; script ka teesra (wahi) call kabhi nahi maanga gaya.
- R-4: har guess alag (`ES-1001`...`ES-1004`), toh repeat detector kuch nahi bolta. Step budget ne 4 model calls ke baad roka, script ka final answer kabhi nahi aaya. Dono stop conditions alag cheezein pakadti hain, isliye dono chahiye.
- `missing tool_result`: transcript mein `toolu_99` ka result nahi hai, `ScriptedModel` ne wahi exception diya jo asli API 400 se deti. Runner kabhi ye galti kare toh demo hi fail hoga.

::: tip
`STOPPED` run ka matlab "user ko kuch nahi bolo" nahi. Caller ek fixed message dikhaye ("Main ye abhi nahi kar paaya, ek support agent aapse baat karega") aur trace ke saath ek handoff ticket banaye. Model ko "please summarise" bol ke ek aur call mat karo: budget isi liye tha.
:::

## Level 4: human approval for risky tools

::: interview
"Model ke kehne pe refund seedha nahi chalna chahiye. Har tool ka risk level do: READ_ONLY, WRITE, DESTRUCTIVE. READ_ONLY turant chale. WRITE (jaise ticket close) user khud confirm kare. DESTRUCTIVE (refund) sirf support lead approve kare, aur requester khud nahi. Approval pending ho toh run ruk jaaye aur control wapas aaye; approval ek ghante mein expire ho. Mujhe audit log chahiye. Aur do log ek saath approve dabayein toh refund do baar nahi hona chahiye."
:::

### Kya badla aur kyun

1. **Risk tool ke saath register hota hai.** `register(spec, Risk, handler)`. Level 1 wala `register(spec, handler)` zinda hai, par default **DESTRUCTIVE** maanta hai: risk batana bhool gaye toh saza ek extra approval hai, chupchaap chalne wala write nahi. Naya tool `close_ticket` (WRITE) aaya.
2. **`invoke` do hisson mein toota.** `prepare(call)` = lookup + validation, koi side effect nahi, aur ek `Prepared` (typed arguments ke saath) lautata hai. `execute(ctx, prepared)` = handler + Level 3 ki error handling. Approval gate dono ke beech baithta hai. `invoke` = `execute(prepare(...))`, purane callers ke liye wahi. Validation pehle: galat call approver tak pahunchta hi nahi.
3. **Run ab ek entity hai.** Level 3 ka `run()` ek method call mein khatam ho jaata tha. Approval ghanton le sakta hai, toh `Run` (id, transcript, steps, failures, current turn ke calls, `next` index, ab tak ke results, `pending`) ek `ConcurrentHashMap` mein rehta hai, apne lock ke saath. Loop `drive(run)` ban gaya jo wahin se shuru hota hai jahan ruka tha. Ek turn mein teen calls hon aur doosra approval maange, toh teesra intezaar karta hai, aur model ko saare teen results tabhi milte hain jab turn poora ho.
4. **Naya API.** `start(userId, task)` pehle approval tak (ya jawab tak) chalta hai aur `RunView` snapshot lautata hai. `approve(runId, callId, approverId)` aur `reject(..., reason)` run ko resume karte hain. `expireDue()` sweeper hai jo scheduler har minute bulayega. Outcomes enum hain (`APPROVED`, `REJECTED`, `NOT_ALLOWED`, `ALREADY_DECIDED`, `EXPIRED`, `NOT_FOUND`), exceptions nahi: purana link ya double click normal cheez hai.
5. **Approval ek exact call ka hai.** `PendingApproval` us call ka id aur uske **typed** arguments rakhta hai; approve hone pe wahi `Prepared` chalta hai, model se dobara kuch nahi poochte. Agle turn mein model ne wahi tool naye amount ke saath maanga toh wo naya call id hai, naya approval. "refund_order ek baar approve ho chuka" jaisa koi flag nahi.
6. **Reject final hai.** Reject pe model ko `REJECTED_BY_APPROVER` result jaata hai, aur us call ka fingerprint `rejected` set mein. Ye fingerprint validated, typed arguments ka hai (approval jaisa hi), isliye `"amount_inr": "2000"` aur `2000` ek hi call hain. Model wahi call dobara bheje toh approver ko dobara pareshan nahi karte: turant `BLOCKED` error, jo repeat counter mein bhi ginta hai.
7. **Exactly once.** Decision ka check (`decided` map, pending match, expiry, permission) aur execution ek hi run lock ke andar. Doosra click `ALREADY_DECIDED` paata hai. Handler ko `ToolContext` mein `runId` aur `callId` milte hain, aur `idempotencyKey()` = `runId/callId` downstream refund ko dedupe karta hai: process crash ke baad same call replay ho tab bhi paisa ek baar.
8. **Audit log** append-only: REQUESTED, NOT_ALLOWED, APPROVED, REJECTED, BLOCKED, EXPIRED, EXECUTED (ya handler fail ho toh FAILED), har ek ke saath time, actor aur arguments (EXECUTED/FAILED ke saath tool ka result). Reads trace mein hain, audit mein sirf writes aur decisions.

`Param`, `ToolSpec`, `ArgumentValidator`, `ToolCall`, `ToolResult` (bas ek chhota `error(callId, code, key, message)` helper juda), `ChatModel`, `ScriptedModel`, `Message` aur Level 3 ki stop conditions nahi badle. `ToolContext` ko do fields mile.

### Kaun approve kar sakta hai

| Risk | Pause? | Kaun approve kar sakta hai | Kyun |
|---|---|---|---|
| READ_ONLY | Nahi | Koi zaroorat nahi | Galat read reversible hai |
| WRITE | Haan | Requesting user khud, ya staff | "Ticket band kar doon?" ka confirm button user ka UI event hai |
| DESTRUCTIVE | Haan | Sirf staff, aur requester kabhi nahi | Refund maangne wala apna refund approve kare toh approval ka matlab hi kya |

Model ke paas approve karne ka koi raasta nahi: `approve()` koi tool nahi hai, wo authenticated UI se aata hai; aur model `approved_by` jaisa field jode toh validator use unknown field bol ke reject karta hai (demo R-2).

```mermaid
stateDiagram-v2
    [*] --> RUNNING
    RUNNING --> AWAITING_APPROVAL: WRITE or DESTRUCTIVE call
    AWAITING_APPROVAL --> RUNNING: approved or rejected
    AWAITING_APPROVAL --> EXPIRED: no decision before expiresAt
    RUNNING --> COMPLETED: final answer
    RUNNING --> STOPPED: step budget or repeated failure
    COMPLETED --> [*]
    STOPPED --> [*]
    EXPIRED --> [*]
```

```java run
import java.math.BigDecimal;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

public class Main {

    enum ParamType { STRING, INTEGER, BOOLEAN, ENUM }

    enum Status { OK, ERROR }

    enum ErrorCode { NONE, UNKNOWN_TOOL, INVALID_ARGUMENTS, TOOL_ERROR, TOOL_FAILED, REJECTED_BY_APPROVER }

    /** Level 4: every tool declares what it can break. */
    enum Risk { READ_ONLY, WRITE, DESTRUCTIVE }

    enum Role { USER, ASSISTANT }

    /** The two stop reasons the loop acts on (the API's tool_use and end_turn). */
    enum StopReason { TOOL_USE, END_TURN }

    enum RunStatus { RUNNING, AWAITING_APPROVAL, COMPLETED, STOPPED, EXPIRED }

    enum EndReason { NONE, FINAL_ANSWER, STEP_BUDGET, REPEATED_FAILURE, APPROVAL_EXPIRED }

    enum Decision { APPROVED, REJECTED, NOT_ALLOWED, ALREADY_DECIDED, EXPIRED, NOT_FOUND }

    /** A bug in our own code or config (bad spec, null input): fail loudly. */
    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a handler for an expected business failure. The message is written for the model to read. */
    static final class ToolError extends RuntimeException {
        ToolError(String message) { super(message); }
    }

    /** Tiny JSON writer: enough for schemas, arguments and tool results. */
    static final class Json {
        static String str(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
        static String value(Object v) { return v instanceof String s ? str(s) : String.valueOf(v); }
        static String list(Collection<String> items) { return items.stream().map(Json::str).collect(Collectors.joining(",", "[", "]")); }

        static String obj(Map<String, ?> m) {
            return m.entrySet().stream().map(e -> str(e.getKey()) + ":" + value(e.getValue())).collect(Collectors.joining(",", "{", "}"));
        }
    }

    /** Level 2 adds min/max for INTEGER parameters. */
    record Param(String name, ParamType type, boolean required, String description, List<String> values, Long min, Long max) {
        static final Pattern NAME = Pattern.compile("[a-z][a-z0-9_]{0,63}");

        Param {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad parameter name: " + name);
            if (type == null) throw new ValidationException("Type is required for " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            values = values == null ? List.of() : List.copyOf(values);
            if (type == ParamType.ENUM && values.isEmpty()) throw new ValidationException("ENUM parameter " + name + " needs values");
            if (type != ParamType.ENUM && !values.isEmpty()) throw new ValidationException("Only ENUM parameters have values: " + name);
            if (type != ParamType.INTEGER && (min != null || max != null)) throw new ValidationException("Only INTEGER parameters have a range: " + name);
            if ((min == null) != (max == null)) throw new ValidationException("Give both min and max for " + name);
            if (min != null && min > max) throw new ValidationException("min > max for " + name);
        }

        static Param string(String name, boolean required, String description) { return new Param(name, ParamType.STRING, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description) { return new Param(name, ParamType.INTEGER, required, description, null, null, null); }
        static Param integer(String name, boolean required, String description, long min, long max) { return new Param(name, ParamType.INTEGER, required, description, null, min, max); }
        static Param bool(String name, boolean required, String description) { return new Param(name, ParamType.BOOLEAN, required, description, null, null, null); }
        static Param oneOf(String name, boolean required, String description, String... values) { return new Param(name, ParamType.ENUM, required, description, List.of(values), null, null); }
        // toJson() as in Level 2: a real ChatModel adapter uses it to build the request. Left out to keep this listing short.
    }

    /** What the model is told about a tool: name, description, parameters. */
    record ToolSpec(String name, String description, List<Param> params) {
        static final Pattern NAME = Pattern.compile("[a-zA-Z0-9_-]{1,128}");   // the provider's rule, see the note box

        ToolSpec {
            if (name == null || !NAME.matcher(name).matches()) throw new ValidationException("Bad tool name: " + name);
            if (description == null || description.isBlank()) throw new ValidationException("Description is required for " + name);
            params = List.copyOf(params);
            Set<String> seen = new HashSet<>();
            for (Param p : params)
                if (!seen.add(p.name())) throw new ValidationException("Duplicate parameter " + p.name() + " in " + name);
        }

        Optional<Param> param(String name) { return params.stream().filter(p -> p.name().equals(name)).findFirst(); }

        // toJsonSchema() as in Level 2, left out here.
    }

    /** Level 2: the typed arguments the handler will get, or every problem at once. */
    record Validation(List<String> problems, Map<String, Object> args, List<String> coerced) {
        boolean ok() { return problems.isEmpty(); }
    }

    static final class ArgumentValidator {
        // "5" -> 5 is allowed: one meaning, no guessing. "05", "5.0", "1,200", " 5" are rejected.
        private static final Pattern CANONICAL_INT = Pattern.compile("0|-?[1-9][0-9]{0,17}");

        static Validation check(ToolSpec spec, Map<String, Object> input) {
            List<String> problems = new ArrayList<>();
            List<String> coerced = new ArrayList<>();
            Map<String, Object> typed = new LinkedHashMap<>();
            for (Param p : spec.params()) {
                Object v = input.get(p.name());
                if (v == null) {
                    if (p.required()) problems.add("missing required field '" + p.name() + "'");
                    continue;
                }
                Object t = convert(p, v, problems, coerced);
                if (t != null) typed.put(p.name(), t);
            }
            for (String k : new TreeSet<>(input.keySet()))            // additionalProperties: false
                if (spec.param(k).isEmpty()) problems.add("unknown field '" + k + "'");
            return new Validation(List.copyOf(problems), Collections.unmodifiableMap(typed), List.copyOf(coerced));
        }

        /** The typed value, or null after recording a problem. */
        private static Object convert(Param p, Object v, List<String> problems, List<String> coerced) {
            String n = "'" + p.name() + "'";
            switch (p.type()) {
                case STRING -> {
                    if (!(v instanceof String s)) { problems.add(n + " must be a string, got " + show(v)); return null; }
                    if (s.isBlank()) { problems.add(n + " must not be blank"); return null; }
                    return s;
                }
                case ENUM -> {
                    if (v instanceof String s && p.values().contains(s)) return s;
                    problems.add(n + " must be one of " + p.values() + ", got " + show(v));
                    return null;
                }
                case BOOLEAN -> {
                    if (v instanceof Boolean b) return b;
                    if (v.equals("true") || v.equals("false")) { coerced.add(p.name()); return Boolean.valueOf((String) v); }
                    problems.add(n + " must be true or false, got " + show(v));
                    return null;
                }
                case INTEGER -> {
                    Long x = null;
                    if (v instanceof Integer || v instanceof Long) x = ((Number) v).longValue();
                    else if (v instanceof String s && CANONICAL_INT.matcher(s).matches()) { x = Long.parseLong(s); coerced.add(p.name()); }
                    if (x == null) { problems.add(n + " must be an integer like 1200, got " + show(v)); return null; }
                    if (p.min() != null && (x < p.min() || x > p.max())) {
                        problems.add(n + " must be between " + p.min() + " and " + p.max() + ", got " + x);
                        return null;
                    }
                    return x;
                }
            }
            throw new AssertionError(p.type());
        }

        private static String show(Object v) { return v instanceof String s ? "string '" + s + "'" : String.valueOf(v); }
    }

    /** One tool_use from the model: its id, the tool name and the parsed arguments. */
    record ToolCall(String id, String name, Map<String, Object> args) {
        ToolCall {
            if (id == null || id.isBlank()) throw new ValidationException("Tool call id is required");
            if (name == null) throw new ValidationException("Tool name is required");    // the adapter always sets one
            if (args == null) throw new ValidationException("Arguments are required (may be empty)");
            args = Collections.unmodifiableMap(new LinkedHashMap<>(args));
        }
    }

    /** Who the tool runs for (from the session, never from the arguments). Level 4 adds the run and call ids. */
    record ToolContext(String userId, String runId, String callId) {
        ToolContext {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (runId == null || callId == null) throw new ValidationException("runId and callId are required");
        }

        /** Same call, same key: a call replayed after a crash cannot refund twice. */
        String idempotencyKey() { return runId + "/" + callId; }
    }

    @FunctionalInterface
    interface ToolHandler { String handle(ToolContext ctx, Map<String, Object> args); }

    /** What goes back to the model as a tool_result. ERROR maps to is_error = true. */
    record ToolResult(String callId, Status status, ErrorCode code, String content) {
        static ToolResult ok(String callId, String content) { return new ToolResult(callId, Status.OK, ErrorCode.NONE, content); }
        static ToolResult error(String callId, ErrorCode code, String content) { return new ToolResult(callId, Status.ERROR, code, content); }

        static ToolResult error(String callId, ErrorCode code, String key, String message) {
            return error(callId, code, "{\"error\":\"" + code + "\"," + Json.str(key) + ":" + message + "}");
        }
    }

    /** Ordered log lines (server log, trace). Full error details stay here; the model only gets a reference id. */
    static final class LineLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    /** Level 4: a looked-up, validated call that has not run yet. The approval gate sits between prepare and execute. */
    record Prepared(ToolCall call, Risk risk, Map<String, Object> args, ToolResult error) {
        boolean ok() { return error == null; }
        /** What the approver sees: the typed arguments that will actually run. */
        String describe() { return call.name() + " " + Json.obj(ok() ? args : call.args()); }
    }

    static final class ToolRegistry {
        private record Entry(ToolSpec spec, Risk risk, ToolHandler handler) {}

        private final Map<String, Entry> tools = new ConcurrentHashMap<>();
        private final LineLog log;
        private final AtomicLong errorSeq = new AtomicLong();

        ToolRegistry(LineLog log) { this.log = Objects.requireNonNull(log, "log"); }

        void register(ToolSpec spec, Risk risk, ToolHandler handler) {
            if (spec == null || risk == null || handler == null) throw new ValidationException("Spec, risk and handler are required");
            if (tools.putIfAbsent(spec.name(), new Entry(spec, risk, handler)) != null)   // atomic: two registrations, one wins
                throw new ValidationException("Tool already registered: " + spec.name());
        }

        /** The Level 1 call still works. Forgetting the risk costs an approval, never a silent write. */
        void register(ToolSpec spec, ToolHandler handler) { register(spec, Risk.DESTRUCTIVE, handler); }

        Optional<Risk> riskOf(String name) { return Optional.ofNullable(tools.get(name)).map(Entry::risk); }

        /** The tool list we send to the model, in a stable order (a stable prefix also keeps the prompt cacheable). */
        List<ToolSpec> specs() {
            return tools.values().stream().map(Entry::spec).sorted(Comparator.comparing(ToolSpec::name)).toList();
        }

        List<String> names() { return specs().stream().map(ToolSpec::name).toList(); }

        /** Lookup + validation, no side effects. */
        Prepared prepare(ToolCall call) {
            if (call == null) throw new ValidationException("Call is required");
            Entry e = tools.get(call.name());
            if (e == null)
                return new Prepared(call, null, null, ToolResult.error(call.id(), ErrorCode.UNKNOWN_TOOL,
                        "{\"error\":\"UNKNOWN_TOOL\",\"message\":" + Json.str("No tool named '" + call.name() + "'")
                                + ",\"available\":" + Json.list(names()) + "}"));
            Validation v = ArgumentValidator.check(e.spec(), call.args());
            if (!v.ok())                                                    // the handler never sees bad input
                return new Prepared(call, e.risk(), null, ToolResult.error(call.id(), ErrorCode.INVALID_ARGUMENTS,
                        "{\"error\":\"INVALID_ARGUMENTS\",\"tool\":" + Json.str(call.name()) + ",\"problems\":" + Json.list(v.problems()) + "}"));
            return new Prepared(call, e.risk(), v.args(), null);
        }

        ToolResult execute(ToolContext ctx, Prepared p) {
            if (ctx == null || p == null) throw new ValidationException("Context and prepared call are required");
            if (!p.ok()) return p.error();
            String callId = p.call().id();
            try {
                return ToolResult.ok(callId, tools.get(p.call().name()).handler().handle(ctx, p.args()));
            } catch (ToolError err) {
                return ToolResult.error(callId, ErrorCode.TOOL_ERROR, "message", Json.str(err.getMessage()));
            } catch (RuntimeException crash) {                              // a crash must not kill the run
                String ref = "E-" + errorSeq.incrementAndGet();
                log.add(ref + " " + p.call().name() + " for " + ctx.userId() + " failed: " + crash);
                return ToolResult.error(callId, ErrorCode.TOOL_FAILED, "message",
                        Json.str(p.call().name() + " failed on our side (ref " + ref + "). Tell the user to try again later."));
            }
        }

        /** Levels 1-3 API, unchanged for callers: prepare + execute. */
        ToolResult invoke(ToolContext ctx, ToolCall call) { return execute(ctx, prepare(call)); }
    }

    // ---------------- the model side (unchanged from Level 3) ----------------

    /** One model turn: either tool calls (stop = TOOL_USE) or a final answer (stop = END_TURN). */
    record ModelReply(StopReason stop, String text, List<ToolCall> calls) {
        ModelReply {
            calls = List.copyOf(calls);
            if ((stop == StopReason.TOOL_USE) == calls.isEmpty()) throw new ValidationException("TOOL_USE needs calls, END_TURN has none");
        }

        static ModelReply tools(ToolCall... calls) { return new ModelReply(StopReason.TOOL_USE, "", List.of(calls)); }
        static ModelReply answer(String text) { return new ModelReply(StopReason.END_TURN, text, List.of()); }
    }

    /** A transcript message. User messages carry text or tool results; assistant messages carry text or tool calls. */
    record Message(Role role, String text, List<ToolCall> calls, List<ToolResult> results) {
        static Message user(String text) { return new Message(Role.USER, text, List.of(), List.of()); }
        static Message assistant(ModelReply r) { return new Message(Role.ASSISTANT, r.text(), r.calls(), List.of()); }
        static Message toolResults(List<ToolResult> rs) { return new Message(Role.USER, "", List.of(), List.copyOf(rs)); }

        String summary() {
            if (!calls.isEmpty()) return "assistant" + calls.stream().map(ToolCall::id).toList();
            if (!results.isEmpty()) return "user" + results.stream().map(ToolResult::callId).toList();
            return role == Role.USER ? "user(text)" : "assistant(text)";
        }
    }

    record ModelRequest(List<ToolSpec> tools, List<Message> messages) {}

    /** The seam. A real implementation calls an LLM API; tests and demos use ScriptedModel. */
    interface ChatModel { ModelReply next(ModelRequest request); }

    /** Canned replies per conversation (keyed by the first user message), plus the API's tool_result rule. */
    static final class ScriptedModel implements ChatModel {
        private final Map<String, Deque<ModelReply>> scripts = new ConcurrentHashMap<>();
        final AtomicInteger calls = new AtomicInteger();

        void script(String task, ModelReply... replies) { scripts.put(task, new ArrayDeque<>(List.of(replies))); }

        @Override public ModelReply next(ModelRequest request) {
            List<Message> ms = request.messages();
            checkProtocol(ms);
            calls.incrementAndGet();
            Deque<ModelReply> q = scripts.get(ms.get(0).text());
            ModelReply r = q == null ? null : q.poll();
            if (r == null) throw new IllegalStateException("No scripted reply left for: " + ms.get(0).text());
            return r;
        }

        /** The real API answers 400 if a tool_use is not answered by a tool_result in the very next message. */
        private static void checkProtocol(List<Message> ms) {
            for (int i = 0; i < ms.size(); i++) {
                Message m = ms.get(i);
                if (m.role() != Role.ASSISTANT || m.calls().isEmpty()) continue;
                Set<String> want = new TreeSet<>(m.calls().stream().map(ToolCall::id).toList());
                Set<String> got = new TreeSet<>(i + 1 < ms.size() ? ms.get(i + 1).results().stream().map(ToolResult::callId).toList() : List.of());
                if (!want.equals(got)) throw new IllegalStateException("tool_use ids " + want + " not answered by the next message: " + got);
            }
            if (ms.get(ms.size() - 1).role() != Role.USER) throw new IllegalStateException("The last message must be a user message");
        }
    }

    // ---------------- Level 4: approvals ----------------

    /** READ_ONLY runs at once. WRITE: the user may confirm their own request. DESTRUCTIVE: staff only, never the requester. */
    record ApprovalPolicy(Set<String> staff, Duration ttl) {
        ApprovalPolicy {
            staff = Set.copyOf(staff);
            if (ttl == null || ttl.isZero() || ttl.isNegative()) throw new ValidationException("Approval TTL must be positive");
        }

        boolean needsApproval(Risk risk) { return risk != Risk.READ_ONLY; }

        boolean mayApprove(Risk risk, String approverId, String requesterId) {
            return switch (risk) {
                case READ_ONLY -> false;                            // never pending
                case WRITE -> approverId.equals(requesterId) || staff.contains(approverId);
                case DESTRUCTIVE -> staff.contains(approverId) && !approverId.equals(requesterId);
            };
        }
    }

    /** One paused call. It holds the validated arguments, so what runs is exactly what the approver saw. */
    record PendingApproval(String callId, Prepared prepared, Instant requestedAt, Instant expiresAt) {}

    record AuditEntry(Instant at, String runId, String callId, String event, String actor, String detail) {}

    /** Append-only: who asked, who decided, what ran. */
    static final class AuditLog {
        private final List<AuditEntry> entries = new ArrayList<>();
        synchronized void add(AuditEntry e) { entries.add(e); }
        synchronized List<AuditEntry> all() { return List.copyOf(entries); }
    }

    /** A run outlives one method call now, so it is a mutable entity guarded by its own lock. */
    static final class Run {
        final long seq;
        final String id, userId;
        final List<Message> messages = new ArrayList<>();
        final Map<String, Integer> failures = new HashMap<>();      // call fingerprint -> failures
        final Set<String> rejected = new HashSet<>();               // fingerprints a human said no to
        final Map<String, Decision> decided = new HashMap<>();      // call id -> APPROVED / REJECTED / EXPIRED
        RunStatus status = RunStatus.RUNNING;
        EndReason reason = EndReason.NONE;
        String answer;
        int steps;
        List<ToolCall> turn = List.of();                           // calls of the current model turn
        int next;                                                   // the next call of that turn to process
        final List<ToolResult> turnResults = new ArrayList<>();
        boolean repeated;
        PendingApproval pending;

        Run(long seq, String userId) { this.seq = seq; this.id = "R-" + seq; this.userId = userId; }

        synchronized RunView view() { return new RunView(id, status, reason, steps, answer, pending); }
    }

    record RunView(String runId, RunStatus status, EndReason reason, int steps, String answer, PendingApproval pending) {}

    record DecisionResult(Decision decision, RunView view) {}

    static final class AgentRunner {
        static final int MAX_IDENTICAL_FAILURES = 2;

        private final ChatModel model;
        private final ToolRegistry registry;
        private final ApprovalPolicy policy;
        private final Clock clock;
        private final AuditLog audit;
        private final LineLog trace;
        private final int maxSteps;
        private final AtomicLong seq = new AtomicLong();
        private final Map<String, Run> runs = new ConcurrentHashMap<>();

        AgentRunner(ChatModel model, ToolRegistry registry, ApprovalPolicy policy, Clock clock, AuditLog audit, LineLog trace, int maxSteps) {
            if (maxSteps < 1) throw new ValidationException("maxSteps must be at least 1");
            this.model = Objects.requireNonNull(model, "model"); this.registry = Objects.requireNonNull(registry, "registry");
            this.policy = Objects.requireNonNull(policy, "policy"); this.clock = Objects.requireNonNull(clock, "clock");
            this.audit = Objects.requireNonNull(audit, "audit"); this.trace = Objects.requireNonNull(trace, "trace");
            this.maxSteps = maxSteps;
        }

        /** Runs until the answer, a stop condition, or the first call that needs a human. Then control comes back. */
        RunView start(String userId, String task) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (task == null || task.isBlank()) throw new ValidationException("Task is required");
            Run run = new Run(seq.incrementAndGet(), userId);
            runs.put(run.id, run);
            synchronized (run) {
                run.messages.add(Message.user(task));
                drive(run);
                return run.view();
            }
        }

        RunView view(String runId) { return find(runId).view(); }

        List<Message> messages(String runId) { Run run = find(runId); synchronized (run) { return List.copyOf(run.messages); } }

        private Run find(String runId) {
            Run run = runs.get(runId);
            if (run == null) throw new NoSuchElementException("No run " + runId);
            return run;
        }

        DecisionResult approve(String runId, String callId, String approverId) { return decide(runId, callId, approverId, null); }

        DecisionResult reject(String runId, String callId, String approverId, String why) {
            if (why == null || why.isBlank()) throw new ValidationException("A rejection needs a reason");
            return decide(runId, callId, approverId, why);
        }

        /** why == null means approve. Check and act happen under the run's lock, so a call is decided once. */
        private DecisionResult decide(String runId, String callId, String approverId, String why) {
            if (runId == null || callId == null || approverId == null || approverId.isBlank())
                throw new ValidationException("runId, callId and approverId are required");
            Run run = runs.get(runId);
            if (run == null) return new DecisionResult(Decision.NOT_FOUND, null);
            synchronized (run) {
                Decision earlier = run.decided.get(callId);
                if (earlier != null)
                    return new DecisionResult(earlier == Decision.EXPIRED ? Decision.EXPIRED : Decision.ALREADY_DECIDED, run.view());
                PendingApproval p = run.pending;
                if (p == null || !p.callId().equals(callId)) return new DecisionResult(Decision.NOT_FOUND, run.view());
                Instant now = clock.instant();
                if (!now.isBefore(p.expiresAt())) {                      // the sweeper may not have run yet
                    expire(run, now);
                    return new DecisionResult(Decision.EXPIRED, run.view());
                }
                if (!policy.mayApprove(p.prepared().risk(), approverId, run.userId)) {
                    audit.add(new AuditEntry(now, run.id, callId, "NOT_ALLOWED", approverId, p.prepared().describe()));
                    return new DecisionResult(Decision.NOT_ALLOWED, run.view());
                }
                run.pending = null;
                run.status = RunStatus.RUNNING;
                ToolResult result;
                if (why == null) {
                    run.decided.put(callId, Decision.APPROVED);
                    audit.add(new AuditEntry(now, run.id, callId, "APPROVED", approverId, p.prepared().describe()));
                    result = executeAudited(run, p.prepared(), now);      // the resumed call runs here, once
                } else {
                    run.decided.put(callId, Decision.REJECTED);
                    run.rejected.add(fingerprint(p.prepared()));
                    audit.add(new AuditEntry(now, run.id, callId, "REJECTED", approverId, p.prepared().describe() + " (" + why + ")"));
                    result = ToolResult.error(callId, ErrorCode.REJECTED_BY_APPROVER, "message",
                            Json.str("A reviewer rejected this call: " + why + ". Do not retry it; tell the user."));
                }
                addResult(run, p.prepared().call(), result, true);
                run.next++;
                drive(run);
                return new DecisionResult(why == null ? Decision.APPROVED : Decision.REJECTED, run.view());
            }
        }

        /** The sweeper: a scheduler calls this every minute. */
        List<String> expireDue() {
            Instant now = clock.instant();
            List<String> expired = new ArrayList<>();
            for (Run run : runs.values().stream().sorted(Comparator.comparingLong(r -> r.seq)).toList()) {
                synchronized (run) {
                    if (run.status == RunStatus.AWAITING_APPROVAL && !now.isBefore(run.pending.expiresAt())) {
                        expire(run, now);
                        expired.add(run.id);
                    }
                }
            }
            return expired;
        }

        private void expire(Run run, Instant now) {
            PendingApproval p = run.pending;
            run.decided.put(p.callId(), Decision.EXPIRED);
            audit.add(new AuditEntry(now, run.id, p.callId(), "EXPIRED", "system", p.prepared().describe()));
            run.pending = null;
            finish(run, RunStatus.EXPIRED, EndReason.APPROVAL_EXPIRED, null);   // nothing ran; a human picks it up
        }

        /** The Level 3 loop, made resumable. Caller holds the run's lock. */
        private void drive(Run run) {
            while (run.status == RunStatus.RUNNING) {
                if (run.next < run.turn.size()) {
                    if (!processCalls(run)) return;                       // paused for a human
                    continue;
                }
                if (!run.turn.isEmpty()) {                                // turn done: every result in ONE message
                    run.messages.add(Message.toolResults(run.turnResults));
                    run.turn = List.of();
                    run.turnResults.clear();
                    run.next = 0;
                    if (run.repeated) { finish(run, RunStatus.STOPPED, EndReason.REPEATED_FAILURE, null); return; }
                }
                if (run.steps == maxSteps) { finish(run, RunStatus.STOPPED, EndReason.STEP_BUDGET, null); return; }
                ModelReply reply = model.next(new ModelRequest(registry.specs(), List.copyOf(run.messages)));
                run.steps++;
                run.messages.add(Message.assistant(reply));
                if (reply.stop() == StopReason.END_TURN) {
                    trace.add(run.id + " step " + run.steps + " answer: " + reply.text());
                    finish(run, RunStatus.COMPLETED, EndReason.FINAL_ANSWER, reply.text());
                    return;
                }
                run.turn = reply.calls();
                run.next = 0;
                run.repeated = false;
            }
        }

        /** The current turn's calls, in order. Returns false when a call needs a human: the rest of the turn waits. */
        private boolean processCalls(Run run) {
            Instant now = clock.instant();
            for (; run.next < run.turn.size(); run.next++) {
                ToolCall call = run.turn.get(run.next);
                Prepared prep = registry.prepare(call);
                if (!prep.ok()) { addResult(run, call, prep.error(), false); continue; }   // bad calls never reach an approver
                if (run.rejected.contains(fingerprint(prep))) {          // typed args: "2000" and 2000 are the same call
                    audit.add(new AuditEntry(now, run.id, call.id(), "BLOCKED", "runner", prep.describe()));
                    addResult(run, call, ToolResult.error(call.id(), ErrorCode.REJECTED_BY_APPROVER, "message",
                            Json.str("A reviewer already rejected this exact call. Do not retry it; tell the user.")), false);
                    continue;
                }
                if (policy.needsApproval(prep.risk())) {
                    run.pending = new PendingApproval(call.id(), prep, now, now.plus(policy.ttl()));
                    run.status = RunStatus.AWAITING_APPROVAL;
                    audit.add(new AuditEntry(now, run.id, call.id(), "REQUESTED", "agent", prep.describe()));
                    trace.add(run.id + " step " + run.steps + " " + call.id() + " " + prep.describe() + " -> AWAITING_APPROVAL " + prep.risk());
                    return false;
                }
                addResult(run, call, executeAudited(run, prep, now), false);
            }
            return true;
        }

        private ToolResult executeAudited(Run run, Prepared prep, Instant now) {
            ToolResult r = registry.execute(new ToolContext(run.userId, run.id, prep.call().id()), prep);
            if (prep.risk() != Risk.READ_ONLY)
                audit.add(new AuditEntry(now, run.id, prep.call().id(), r.status() == Status.OK ? "EXECUTED" : "FAILED", "agent", r.content()));
            return r;
        }

        private void addResult(Run run, ToolCall call, ToolResult r, boolean resumed) {
            run.turnResults.add(r);
            String what = resumed ? call.id() : call.id() + " " + call.name() + " " + Json.obj(call.args());
            trace.add(run.id + " step " + run.steps + " " + what + " -> " + r.status() + (r.code() == ErrorCode.NONE ? "" : " " + r.code()) + " " + r.content());
            if (r.status() == Status.ERROR && run.failures.merge(fingerprint(call), 1, Integer::sum) >= MAX_IDENTICAL_FAILURES)
                run.repeated = true;
        }

        private void finish(Run run, RunStatus status, EndReason reason, String answer) {
            run.status = status;
            run.reason = reason;
            run.answer = answer;
        }

        /** Same tool + same arguments, whatever order the model wrote the keys in. */
        static String fingerprint(ToolCall c) { return c.name() + Json.obj(new TreeMap<>(c.args())); }

        /** Same, but over the validated, typed arguments: what a human approved or rejected. */
        static String fingerprint(Prepared p) { return p.call().name() + Json.obj(new TreeMap<>(p.args())); }
    }

    // ---------------- a fake support backend (Tealcart) ----------------

    record Order(String id, String userId, String status, BigDecimal paid) {}

    static final class SupportDesk {
        private final Map<String, Order> orders = new ConcurrentHashMap<>();
        private final Map<String, BigDecimal> refunded = new ConcurrentHashMap<>();
        private final Map<String, String> refundByKey = new HashMap<>();          // idempotency key -> refund id
        private final Map<String, String> tickets = new ConcurrentHashMap<>();    // ticket id -> owner
        private final AtomicLong refundSeq = new AtomicLong();

        void addOrder(Order o) { orders.put(o.id(), o); }
        void addTicket(String ticketId, String userId) { tickets.put(ticketId, userId); }

        /** Another customer's order looks exactly like a missing one: no leak that it exists. */
        Order orderFor(String userId, String orderId) {
            Order o = orders.get(orderId);
            if (o == null || !o.userId().equals(userId))
                throw new ToolError("Order " + orderId + " not found for this customer. Ask the customer to confirm the order id.");
            return o;
        }

        synchronized String refund(String key, String userId, String orderId, BigDecimal amount) {
            String done = refundByKey.get(key);
            if (done != null) return done;                       // replayed call: same refund, no new money
            Order o = orderFor(userId, orderId);
            BigDecimal left = o.paid().subtract(refunded.getOrDefault(orderId, BigDecimal.ZERO));
            if (amount.compareTo(left) > 0)
                throw new ToolError("Refund " + amount + " is more than the " + left + " still refundable on " + orderId + ".");
            refunded.merge(orderId, amount, BigDecimal::add);
            String id = "RF-" + refundSeq.incrementAndGet();
            refundByKey.put(key, id);
            return id;
        }

        synchronized int refundCount() { return refundByKey.size(); }

        String closeTicket(String userId, String ticketId) {
            String owner = tickets.get(ticketId);
            if (owner == null || !owner.equals(userId)) throw new ToolError("Ticket " + ticketId + " not found for this customer.");
            tickets.remove(ticketId);
            return ticketId;
        }
    }

    static Map<String, Object> args(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    static void registerTools(ToolRegistry registry, SupportDesk desk) {
        registry.register(new ToolSpec("get_order", "Look up one of the signed-in customer's orders: status and amount paid.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))), Risk.READ_ONLY,
                (ctx, a) -> {
                    Order o = desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    return Json.obj(args("order_id", o.id(), "status", o.status(), "paid_inr", o.paid()));
                });
        registry.register(new ToolSpec("refund_order", "Refund part or all of an order to the original payment method.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"),
                                Param.integer("amount_inr", true, "Whole rupees to refund", 1, 50_000),
                                Param.oneOf("reason", true, "Why the customer wants money back", "damaged", "late", "wrong_item", "other"),
                                Param.bool("notify_customer", false, "Email the customer about the refund"))), Risk.DESTRUCTIVE,
                (ctx, a) -> {
                    BigDecimal amount = BigDecimal.valueOf((Long) a.get("amount_inr"));
                    String id = desk.refund(ctx.idempotencyKey(), ctx.userId(), (String) a.get("order_id"), amount);
                    return Json.obj(args("refund_id", id, "order_id", a.get("order_id"), "amount_inr", amount));
                });
        registry.register(new ToolSpec("close_ticket", "Close one of the signed-in customer's support tickets.",
                        List.of(Param.string("ticket_id", true, "Ticket id like T-301"),
                                Param.string("note", false, "Closing note shown to the customer"))), Risk.WRITE,
                (ctx, a) -> Json.obj(args("ticket_id", desk.closeTicket(ctx.userId(), (String) a.get("ticket_id")), "status", "CLOSED")));
        registry.register(new ToolSpec("track_shipment", "Live courier tracking for one of the signed-in customer's orders.",
                        List.of(Param.string("order_id", true, "Order id like ES-1042"))), Risk.READ_ONLY,
                (ctx, a) -> {
                    desk.orderFor(ctx.userId(), (String) a.get("order_id"));
                    throw new IllegalStateException("courier API timeout after 3000 ms (host 10.20.3.4:443)");
                });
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

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String hhmm) { return LocalDateTime.parse("2026-12-14T" + hhmm).atZone(IST).toInstant(); }
    static String hm(Instant t) { return HM.format(t.atZone(IST)); }

    static ToolCall tc(String id, String tool, Object... kv) { return new ToolCall(id, tool, args(kv)); }

    static String show(RunView v) {
        StringBuilder sb = new StringBuilder(v.runId()).append(' ').append(v.status());
        PendingApproval p = v.pending();
        if (p != null) sb.append(' ').append(p.callId()).append(' ').append(p.prepared().risk()).append(" until ").append(hm(p.expiresAt()));
        if (v.reason() != EndReason.NONE) sb.append(' ').append(v.reason()).append(" after ").append(v.steps()).append(" step(s)");
        return sb.toString();
    }

    static void printTrace(LineLog trace) { for (String line : trace.drain()) System.out.println("     " + line); }

    static void start(AgentRunner runner, LineLog trace, MutableClock clock, String time, String who, String userId, String task) {
        clock.set(at(time));
        RunView v = runner.start(userId, task);
        System.out.println("-- " + time + " " + who + " (" + userId + "): " + task);
        printTrace(trace);
        System.out.println("   = " + show(v));
    }

    static void decide(MutableClock clock, String time, String what, java.util.function.Supplier<DecisionResult> action, LineLog trace) {
        clock.set(at(time));
        DecisionResult d = action.get();
        System.out.println("-- " + time + " " + what + " -> " + d.decision());
        printTrace(trace);
        if (d.view() != null) System.out.println("   = " + show(d.view()));
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("10:00"), IST);
        SupportDesk desk = new SupportDesk();
        desk.addOrder(new Order("ES-1042", "u-1", "DELIVERED", new BigDecimal("2400")));
        desk.addOrder(new Order("ES-1045", "u-1", "DELIVERED", new BigDecimal("3200")));
        desk.addOrder(new Order("ES-2001", "u-2", "DELIVERED", new BigDecimal("5000")));
        desk.addOrder(new Order("ES-2002", "u-2", "DELIVERED", new BigDecimal("1500")));
        desk.addTicket("T-301", "u-1");
        desk.addTicket("T-302", "u-2");

        LineLog serverLog = new LineLog();
        ToolRegistry registry = new ToolRegistry(serverLog);
        registerTools(registry, desk);
        ScriptedModel model = new ScriptedModel();
        AuditLog audit = new AuditLog();
        LineLog trace = new LineLog();
        ApprovalPolicy policy = new ApprovalPolicy(Set.of("lead-meera", "lead-kabir"), Duration.ofHours(1));
        AgentRunner runner = new AgentRunner(model, registry, policy, clock, audit, trace, 5);

        String t1 = "ES-1045 came broken. Refund 1800 and close ticket T-301.";
        model.script(t1,
                ModelReply.tools(tc("toolu_21", "get_order", "order_id", "ES-1045"),
                        tc("toolu_22", "refund_order", "order_id", "ES-1045", "amount_inr", 1800, "reason", "damaged"),
                        tc("toolu_23", "close_ticket", "ticket_id", "T-301", "note", "Refunded INR 1800")),
                ModelReply.answer("Refund RF-1 of INR 1800 for ES-1045 is done and ticket T-301 is closed."));
        String t2 = "Refund 2000 on ES-1042, it was damaged.";
        model.script(t2,
                ModelReply.tools(tc("toolu_24", "refund_order", "order_id", "ES-1042", "amount_inr", 2000, "reason", "damaged",
                        "approved_by", "lead-meera")),
                ModelReply.tools(tc("toolu_25", "refund_order", "order_id", "ES-1042", "amount_inr", 2000, "reason", "damaged")),
                ModelReply.tools(tc("toolu_26", "refund_order", "reason", "damaged", "order_id", "ES-1042", "amount_inr", 2000)),
                ModelReply.answer("Sorry, the refund was not approved."));
        String t3 = "ES-2001 came late. Refund 500.";
        model.script(t3,
                ModelReply.tools(tc("toolu_27", "refund_order", "order_id", "ES-2001", "amount_inr", "500", "reason", "late")),
                ModelReply.tools(tc("toolu_28", "refund_order", "order_id", "ES-2001", "amount_inr", 4500, "reason", "late")),
                ModelReply.answer("Refunded INR 5000 in total."));
        String t4 = "Please close my ticket T-302.";
        model.script(t4,
                ModelReply.tools(tc("toolu_29", "close_ticket", "ticket_id", "T-302")),
                ModelReply.answer("Ticket T-302 is closed."));
        String t5 = "ES-2002 was the wrong item. Refund it.";
        model.script(t5,
                ModelReply.tools(tc("toolu_30", "refund_order", "order_id", "ES-2002", "amount_inr", 1500, "reason", "wrong_item")),
                ModelReply.answer("Refund RF-3 of INR 1500 for ES-2002 is done."));

        System.out.println("== One turn, three calls: a read, a refund and a ticket close (Mon 14 Dec, IST) ==");
        start(runner, trace, clock, "10:00", "Asha", "u-1", t1);
        decide(clock, "10:05", "approve R-1 toolu_22 by u-1", () -> runner.approve("R-1", "toolu_22", "u-1"), trace);
        decide(clock, "10:10", "approve R-1 toolu_22 by lead-meera", () -> runner.approve("R-1", "toolu_22", "lead-meera"), trace);
        decide(clock, "10:12", "approve R-1 toolu_23 by u-1", () -> runner.approve("R-1", "toolu_23", "u-1"), trace);
        decide(clock, "10:13", "approve R-1 toolu_22 by lead-meera again", () -> runner.approve("R-1", "toolu_22", "lead-meera"), trace);
        System.out.println("   transcript: " + runner.messages("R-1").stream().map(Message::summary).toList());

        System.out.println("== The model cannot approve itself; a rejection is final ==");
        start(runner, trace, clock, "10:15", "Asha", "u-1", t2);
        decide(clock, "10:20", "reject R-2 toolu_25 by lead-kabir", () -> runner.reject("R-2", "toolu_25", "lead-kabir", "photos show no damage"), trace);

        System.out.println("== An approval covers one call, and it expires ==");
        start(runner, trace, clock, "10:20", "Ravi", "u-2", t3);
        decide(clock, "10:25", "approve R-3 toolu_27 by lead-meera", () -> runner.approve("R-3", "toolu_27", "lead-meera"), trace);
        start(runner, trace, clock, "10:40", "Ravi", "u-2", t4);
        clock.set(at("11:24"));
        System.out.println("-- 11:24 expireDue -> " + runner.expireDue());
        decide(clock, "11:25", "approve R-3 toolu_28 by lead-meera", () -> runner.approve("R-3", "toolu_28", "lead-meera"), trace);
        clock.set(at("11:40"));
        System.out.println("-- 11:40 expireDue -> " + runner.expireDue());
        System.out.println("   = " + show(runner.view("R-4")));

        System.out.println("== Eight approve clicks at the same moment ==");
        start(runner, trace, clock, "11:45", "Ravi", "u-2", t5);
        clock.set(at("11:50"));
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<DecisionResult>> futures = new ArrayList<>();
        for (int i = 0; i < 8; i++)
            futures.add(pool.submit(() -> { go.await(); return runner.approve("R-5", "toolu_30", "lead-meera"); }));
        go.countDown();
        Map<Decision, Integer> outcomes = new EnumMap<>(Decision.class);
        for (Future<DecisionResult> f : futures) outcomes.merge(f.get().decision(), 1, Integer::sum);
        pool.shutdown();
        printTrace(trace);
        System.out.println("   outcomes " + outcomes + ", refunds booked so far: " + desk.refundCount() + ", " + show(runner.view("R-5")));

        System.out.println("== Earlier levels still hold ==");
        System.out.println("   unknown run: " + runner.approve("R-99", "toolu_01", "lead-meera").decision());
        System.out.println("   a read call is never pending: " + runner.approve("R-1", "toolu_21", "lead-meera").decision());
        registry.register(new ToolSpec("delete_note", "Delete a private note on the customer's account.",
                List.of(Param.string("note_id", true, "Note id"))), (ctx, a) -> "{}");
        System.out.println("   registered without a risk: delete_note is " + registry.riskOf("delete_note").orElseThrow());
        expectError("   blank approver", () -> runner.approve("R-1", "toolu_22", " "));
        expectError("   reject without reason", () -> runner.reject("R-1", "toolu_22", "lead-meera", ""));

        System.out.println("== Audit log ==");
        for (AuditEntry e : audit.all())
            System.out.printf("   %s %-4s %-8s %-11s %-10s %s%n", hm(e.at()), e.runId(), e.callId(), e.event(), e.actor(), e.detail());
    }
}
```

```output
== One turn, three calls: a read, a refund and a ticket close (Mon 14 Dec, IST) ==
-- 10:00 Asha (u-1): ES-1045 came broken. Refund 1800 and close ticket T-301.
     R-1 step 1 toolu_21 get_order {"order_id":"ES-1045"} -> OK {"order_id":"ES-1045","status":"DELIVERED","paid_inr":3200}
     R-1 step 1 toolu_22 refund_order {"order_id":"ES-1045","amount_inr":1800,"reason":"damaged"} -> AWAITING_APPROVAL DESTRUCTIVE
   = R-1 AWAITING_APPROVAL toolu_22 DESTRUCTIVE until 11:00
-- 10:05 approve R-1 toolu_22 by u-1 -> NOT_ALLOWED
   = R-1 AWAITING_APPROVAL toolu_22 DESTRUCTIVE until 11:00
-- 10:10 approve R-1 toolu_22 by lead-meera -> APPROVED
     R-1 step 1 toolu_22 -> OK {"refund_id":"RF-1","order_id":"ES-1045","amount_inr":1800}
     R-1 step 1 toolu_23 close_ticket {"ticket_id":"T-301","note":"Refunded INR 1800"} -> AWAITING_APPROVAL WRITE
   = R-1 AWAITING_APPROVAL toolu_23 WRITE until 11:10
-- 10:12 approve R-1 toolu_23 by u-1 -> APPROVED
     R-1 step 1 toolu_23 -> OK {"ticket_id":"T-301","status":"CLOSED"}
     R-1 step 2 answer: Refund RF-1 of INR 1800 for ES-1045 is done and ticket T-301 is closed.
   = R-1 COMPLETED FINAL_ANSWER after 2 step(s)
-- 10:13 approve R-1 toolu_22 by lead-meera again -> ALREADY_DECIDED
   = R-1 COMPLETED FINAL_ANSWER after 2 step(s)
   transcript: [user(text), assistant[toolu_21, toolu_22, toolu_23], user[toolu_21, toolu_22, toolu_23], assistant(text)]
== The model cannot approve itself; a rejection is final ==
-- 10:15 Asha (u-1): Refund 2000 on ES-1042, it was damaged.
     R-2 step 1 toolu_24 refund_order {"order_id":"ES-1042","amount_inr":2000,"reason":"damaged","approved_by":"lead-meera"} -> ERROR INVALID_ARGUMENTS {"error":"INVALID_ARGUMENTS","tool":"refund_order","problems":["unknown field 'approved_by'"]}
     R-2 step 2 toolu_25 refund_order {"order_id":"ES-1042","amount_inr":2000,"reason":"damaged"} -> AWAITING_APPROVAL DESTRUCTIVE
   = R-2 AWAITING_APPROVAL toolu_25 DESTRUCTIVE until 11:15
-- 10:20 reject R-2 toolu_25 by lead-kabir -> REJECTED
     R-2 step 2 toolu_25 -> ERROR REJECTED_BY_APPROVER {"error":"REJECTED_BY_APPROVER","message":"A reviewer rejected this call: photos show no damage. Do not retry it; tell the user."}
     R-2 step 3 toolu_26 refund_order {"reason":"damaged","order_id":"ES-1042","amount_inr":2000} -> ERROR REJECTED_BY_APPROVER {"error":"REJECTED_BY_APPROVER","message":"A reviewer already rejected this exact call. Do not retry it; tell the user."}
   = R-2 STOPPED REPEATED_FAILURE after 3 step(s)
== An approval covers one call, and it expires ==
-- 10:20 Ravi (u-2): ES-2001 came late. Refund 500.
     R-3 step 1 toolu_27 refund_order {"order_id":"ES-2001","amount_inr":500,"reason":"late"} -> AWAITING_APPROVAL DESTRUCTIVE
   = R-3 AWAITING_APPROVAL toolu_27 DESTRUCTIVE until 11:20
-- 10:25 approve R-3 toolu_27 by lead-meera -> APPROVED
     R-3 step 1 toolu_27 -> OK {"refund_id":"RF-2","order_id":"ES-2001","amount_inr":500}
     R-3 step 2 toolu_28 refund_order {"order_id":"ES-2001","amount_inr":4500,"reason":"late"} -> AWAITING_APPROVAL DESTRUCTIVE
   = R-3 AWAITING_APPROVAL toolu_28 DESTRUCTIVE until 11:25
-- 10:40 Ravi (u-2): Please close my ticket T-302.
     R-4 step 1 toolu_29 close_ticket {"ticket_id":"T-302"} -> AWAITING_APPROVAL WRITE
   = R-4 AWAITING_APPROVAL toolu_29 WRITE until 11:40
-- 11:24 expireDue -> []
-- 11:25 approve R-3 toolu_28 by lead-meera -> EXPIRED
   = R-3 EXPIRED APPROVAL_EXPIRED after 2 step(s)
-- 11:40 expireDue -> [R-4]
   = R-4 EXPIRED APPROVAL_EXPIRED after 1 step(s)
== Eight approve clicks at the same moment ==
-- 11:45 Ravi (u-2): ES-2002 was the wrong item. Refund it.
     R-5 step 1 toolu_30 refund_order {"order_id":"ES-2002","amount_inr":1500,"reason":"wrong_item"} -> AWAITING_APPROVAL DESTRUCTIVE
   = R-5 AWAITING_APPROVAL toolu_30 DESTRUCTIVE until 12:45
     R-5 step 1 toolu_30 -> OK {"refund_id":"RF-3","order_id":"ES-2002","amount_inr":1500}
     R-5 step 2 answer: Refund RF-3 of INR 1500 for ES-2002 is done.
   outcomes {APPROVED=1, ALREADY_DECIDED=7}, refunds booked so far: 3, R-5 COMPLETED FINAL_ANSWER after 2 step(s)
== Earlier levels still hold ==
   unknown run: NOT_FOUND
   a read call is never pending: NOT_FOUND
   registered without a risk: delete_note is DESTRUCTIVE
   blank approver: ValidationException - runId, callId and approverId are required
   reject without reason: ValidationException - A rejection needs a reason
== Audit log ==
   10:00 R-1  toolu_22 REQUESTED   agent      refund_order {"order_id":"ES-1045","amount_inr":1800,"reason":"damaged"}
   10:05 R-1  toolu_22 NOT_ALLOWED u-1        refund_order {"order_id":"ES-1045","amount_inr":1800,"reason":"damaged"}
   10:10 R-1  toolu_22 APPROVED    lead-meera refund_order {"order_id":"ES-1045","amount_inr":1800,"reason":"damaged"}
   10:10 R-1  toolu_22 EXECUTED    agent      {"refund_id":"RF-1","order_id":"ES-1045","amount_inr":1800}
   10:10 R-1  toolu_23 REQUESTED   agent      close_ticket {"ticket_id":"T-301","note":"Refunded INR 1800"}
   10:12 R-1  toolu_23 APPROVED    u-1        close_ticket {"ticket_id":"T-301","note":"Refunded INR 1800"}
   10:12 R-1  toolu_23 EXECUTED    agent      {"ticket_id":"T-301","status":"CLOSED"}
   10:15 R-2  toolu_25 REQUESTED   agent      refund_order {"order_id":"ES-1042","amount_inr":2000,"reason":"damaged"}
   10:20 R-2  toolu_25 REJECTED    lead-kabir refund_order {"order_id":"ES-1042","amount_inr":2000,"reason":"damaged"} (photos show no damage)
   10:20 R-2  toolu_26 BLOCKED     runner     refund_order {"order_id":"ES-1042","amount_inr":2000,"reason":"damaged"}
   10:20 R-3  toolu_27 REQUESTED   agent      refund_order {"order_id":"ES-2001","amount_inr":500,"reason":"late"}
   10:25 R-3  toolu_27 APPROVED    lead-meera refund_order {"order_id":"ES-2001","amount_inr":500,"reason":"late"}
   10:25 R-3  toolu_27 EXECUTED    agent      {"refund_id":"RF-2","order_id":"ES-2001","amount_inr":500}
   10:25 R-3  toolu_28 REQUESTED   agent      refund_order {"order_id":"ES-2001","amount_inr":4500,"reason":"late"}
   10:40 R-4  toolu_29 REQUESTED   agent      close_ticket {"ticket_id":"T-302"}
   11:25 R-3  toolu_28 EXPIRED     system     refund_order {"order_id":"ES-2001","amount_inr":4500,"reason":"late"}
   11:40 R-4  toolu_29 EXPIRED     system     close_ticket {"ticket_id":"T-302"}
   11:45 R-5  toolu_30 REQUESTED   agent      refund_order {"order_id":"ES-2002","amount_inr":1500,"reason":"wrong_item"}
   11:50 R-5  toolu_30 APPROVED    lead-meera refund_order {"order_id":"ES-2002","amount_inr":1500,"reason":"wrong_item"}
   11:50 R-5  toolu_30 EXECUTED    agent      {"refund_id":"RF-3","order_id":"ES-2002","amount_inr":1500}
```

### Walkthrough

- R-1 ek turn mein teen calls: `get_order` turant chala, `refund_order` pe run ruka (`AWAITING_APPROVAL ... until 11:00`), aur `close_ticket` intezaar mein. 10:05 pe Asha ne apna refund approve karna chaha: `NOT_ALLOWED`, run waise hi ruka raha, aur audit mein ye koshish likhi gayi.
- 10:10 lead-meera ne approve kiya: RF-1 bana, phir agla call `close_ticket` (WRITE) ruka, apne TTL ke saath (11:10). 10:12 Asha ne confirm kiya, turn poora hua, model ka doosra step final answer. Transcript dikhata hai ki do pauses ke baad bhi teeno results **ek** message mein gaye.
- 10:13 wahi approve dobara: `ALREADY_DECIDED`, koi naya refund nahi.
- R-2: model ne `approved_by` field jod ke khud ko approve karne ki koshish ki: `INVALID_ARGUMENTS`, approval request bana hi nahi. Phir sahi call ruka, lead-kabir ne reject kiya, model ko wajah mili. Model ne wahi call keys ke alag order mein bheja: fingerprint same, `BLOCKED` (approver ko dobara nahi poocha), aur do identical failures pe `REPEATED_FAILURE`.
- R-3: model ne `"500"` string bheja; approver ne typed `500` dekha (Level 2 ka coercion). Approve ke baad model ne 4500 maanga: naya call, naya approval. 11:24 ka sweep kuch nahi pakadta; 11:25 pe click exactly expiry pe hai, toh `EXPIRED` (approve khud bhi expiry check karta hai, sweeper ka intezaar nahi). 4500 kabhi nahi chala.
- R-4: Ravi ne ticket close maanga par confirm nahi kiya. 11:40 ke sweep ne use `EXPIRED` kiya, `APPROVAL_EXPIRED` ke saath.
- R-5: aath threads ne ek saath approve dabaya: `APPROVED=1, ALREADY_DECIDED=7`, aur poore demo mein refunds sirf teen (RF-1, RF-2, RF-3).
- Audit log poori kahani batata hai: kisne maanga (agent), kisne mana kiya ya approve kiya, kya chala, kya expire hua.

::: warn
Approval ke liye thread ya HTTP request khula rakhna (`future.get(1, HOURS)`) sabse badi galti hai: deploy pe saare pending runs gayab, aur hazaar runs = hazaar atke threads. Run ki state save karo, control lautao, aur decision ek event ki tarah run ko resume kare. Is demo mein `approve()` loop ko approver ke thread pe hi aage chalata hai; production mein wo ek "resume R-5" job queue pe daalega (scale section). Ek aur gap jo is in-memory design mein khula hai: agar `start()` ya `approve()` ke andar model call hi fail ho jaaye, toh run `RUNNING` pe atka reh jaata hai, na koi pending approval, na resume ka raasta, jabki approved refund shayad chal bhi chuka ho. Durable version mein har step ke baad checkpoint hota hai aur ek failed resume job retry ho jaata hai ([aie-14](#/topic/aie-14)).
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md M10, L13): LangGraph mein human-in-the-loop ke liye node ke andar `interrupt(payload)` call hota hai (checkpointer aur `thread_id` chahiye) aur `Command(resume=value)` se resume; gotcha ye hai ki resume pe node **shuru se** chalta hai, isliye `interrupt` se pehle ke side effects idempotent hone chahiye. Anthropic SDK ka tool runner (beta) docs ke hisaab se human approval ke liye nahi hai: uske liye manual loop, jaisa yahan banaya.
:::

## Follow-up: parallel reads and per-tool timeouts

::: interview
"Model ek turn mein paanch `get_order` maangta hai aur har ek 300 ms leta hai. Aur courier tool kabhi 30 second atak jaata hai. Kya karoge?"
:::

Hamara Level 3–4 loop calls ek-ek karke chalata hai, jo writes ke liye sahi hai. Par READ_ONLY calls ek doosre pe depend nahi karte, toh unhe saath chala sakte ho: latency sum se max ban jaati hai. Rules:

- Sirf **READ_ONLY** calls parallel. Ek turn mein koi WRITE/DESTRUCTIVE ho toh wo apni jagah pe, ek-ek karke (aur approval gate ke peeche).
- **Har tool ka timeout**, aur timeout bhi ek result: `TOOL_FAILED` "timed out", run chalta rahe. Timeout ke baad read ka retry safe hai, write ka nahi (wo shayad ho chuka ho: idempotency key ke bina retry nahi).
- Results **call ke order mein** jodo, chahe threads kisi bhi order mein khatam hon, aur sab ek hi message mein.

```java nocheck
// Inside the runner: READ_ONLY calls of one turn run together; results stay in call order.
List<Future<ToolResult>> futures = readOnly.stream().map(p -> toolPool.submit(() -> registry.execute(ctxFor(run, p), p))).toList();
for (int i = 0; i < readOnly.size(); i++) {
    Prepared p = readOnly.get(i);
    try {
        results.add(futures.get(i).get(timeoutMs(p), TimeUnit.MILLISECONDS));
    } catch (TimeoutException | ExecutionException e) {
        futures.get(i).cancel(true);                       // a read is safe to abandon
        results.add(ToolResult.error(p.call().id(), ErrorCode.TOOL_FAILED, "message", Json.str(p.call().name() + " timed out or failed")));
    }
}
```

Demo mein parallelism ko time se mat test karo ("5 calls 400 ms mein khatam hue"): load pe wo flaky hai. Ek `CountDownLatch`/`CyclicBarrier` rakho jo tabhi khulta hai jab saare calls ek saath chal rahe hon, aur result ka order check karo. Timeouts aur retries ki poori baat [Resilience: timeouts, retries, circuit breaker](#/topic/hld-21) aur [aie-11](#/topic/aie-11) ke "Errors aur limits" section mein hai.

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Exception vs result, identity kahan se, schema kitna rich, tool name rules pooche | Seedha `Map<String, Function>` aur `apply` |
| Seams | `ToolHandler`, `ChatModel` interfaces, `ScriptedModel` jo protocol bhi check kare, injected `Clock` | Model call ya `Instant.now()` service ke andar hard-coded |
| Results, not crashes | Unknown tool, bad args, business refusal, crash: sab typed result, model ke padhne layak message, internal detail server log mein | `NullPointerException` ya stack trace model ko |
| Validation | Spec-driven, handler se pehle, saari problems ek saath, coercion ka saaf rule, unknown fields reject | Har handler apna check, ya "strict mode hai toh zaroorat nahi" |
| Loop | Results id se matched, ek message mein; teen stop conditions; repeat ka fingerprint key order se independent | Sirf "final answer tak loop", koi budget nahi |
| Absorbing change | Level 4 mein `invoke` = `prepare` + `execute`, loop resumable `drive`, purane APIs zinda | Har level pe runner ka rewrite |
| Approval design | State save karke control lautana, approval exact call + typed args se bandha, expiry, requester apna DESTRUCTIVE approve na kare | Thread block karke wait, "tool X approved" flag, model ka "user ne haan bola" maan lena |
| Concurrency | Check + execute ek run lock mein, 8 clicks pe 1 execution, idempotency key bhi | `if (pending) { execute(); pending = false; }` bina lock |

## Common mistakes

- Unknown tool ya bad arguments pe exception phenkna: poora chat gira, aur model ko sudharne ka mauka hi nahi mila.
- Errors ko ek generic `"error"` string bana dena. Model ko code aur agla kadam chahiye ("available tools: ...", "must be between 1 and 50000").
- `customer_id` ko tool ka parameter banana. Identity session se aati hai; model ki di hui identity pe bharosa nahi.
- Validation handler ke andar, unknown fields ko chupchaap ignore karna, ya `"1,200"` ko 1200 maan lena.
- Loop sirf final answer pe rukta hai. Step budget aur repeat detection dono chahiye; dono alag cheezein pakadte hain.
- Ek turn ke results alag-alag messages mein bhejna (model parallel calls band karna "seekhta" hai), ya kisi call ka result chhod dena (asli API 400 deti hai).
- Approval ke liye thread block karna, ya approval ko tool naam se bandhna ("refund_order approved") na ki exact call se.
- Validation approval ke baad karna: approver ek aisa call approve karta hai jo chal hi nahi sakta.
- Approve ka check aur execute alag steps, bina lock: do clicks, do refunds.
- Reject ke baad model ke same call ko dobara approver ke paas bhejna.

## Scale follow-up: lakhs of agent runs a day

::: interview
"Ab ye assistant Tealcart ke 2 crore customers ke liye hai. Roz lakhon runs, approvals kabhi agle din aate hain, aur service 30 pods pe chalti hai. Kya badlega?"
:::

1. **Run state durable.** `runs`, `run_messages` aur `pending_approvals` tables. Har step ke baad checkpoint (transcript, current turn, `next` index, ab tak ke results), taaki pod restart pe run wahin se resume ho. Durable execution aur checkpoints [aie-14](#/topic/aie-14) mein.
2. **Decision ek conditional write.** `UPDATE pending_approvals SET state = 'APPROVED', decided_by = ? WHERE id = ? AND state = 'PENDING'`: jis request ko 1 row mila wahi jeeta, baaki `ALREADY_DECIDED`. In-memory lock ka distributed roop yahi hai.
3. **Loop approver ke thread pe nahi.** Decision likho aur "resume R-5" event queue pe daalo ([Message queues, Kafka & pub-sub](#/topic/hld-18)). Workers runs uthate hain, ek run pe ek lease, taaki do workers ek hi run ko na chalayein. Model calls slow hain, toh workers ki sankhya model ke rate limits ke hisaab se.
4. **Side effects exactly-once-ish.** Crash execute ke baad aur checkpoint se pehle hua toh replay pe wahi call dobara chalega. Isliye `runId/callId` idempotency key downstream refund API tak jaati hai, aur wahi pehla refund id lautata hai ([Idempotency & unique ID generation](#/topic/hld-17)).
5. **Expiry aur escalation scheduler se.** `expires_at` pe index, ek scheduled job har minute expire karta hai aur aadhe TTL pe approver ko reminder bhejta hai ([Design: Distributed Job Scheduler](#/topic/hld-d17), notifications [Design: Notification System](#/topic/hld-d07)).
6. **Least privilege.** Tools user ke scoped credentials se chalein, admin service account se nahi; approval UI typed arguments dikhaye; agent apni policy ya tool list kabhi edit na kar sake; tool output data hai, instructions nahi ([aie-17](#/topic/aie-17)).
7. **Observability aur evals.** Har run aur step ka trace (tokens, cost, tool latency), aur metrics: approval wait time, rejection rate, coercions, repeated-failure stops ([Observability: logs, metrics, traces](#/topic/hld-22)). Agent ki trajectory aur tool-call correctness ka eval [aie-16](#/topic/aie-16) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md I8, P12, P4): OWASP Top 10 for LLM Applications 2026 mein **LLM03 Excessive Agency** hai, aur agents ki alag list (Top 10 for Agentic Applications 2026) mein ASI02 Tool Misuse and Exploitation aur ASI03 Identity and Privilege Abuse. Ek real incident (CVE-2025-53773) mein prompt injection ne coding agent se uski apni settings mein auto-approve on karwa diya: agent ko apni permission config badalne ka raasta kabhi nahi milna chahiye.
:::

## Quick recap

- Pehle poocho: exception ya result, identity kahan se, schema kitna rich, model kaunsa (fake), concurrency kahan.
- Level 1: `Param` + `ToolSpec` (JSON Schema ka chhota roop), `ToolRegistry` with `putIfAbsent`, `invoke` jo model ki galti pe result lautata hai. `ToolError` = business refusal, message model ke liye.
- Level 2: spec-driven validator handler se pehle; saari problems ek saath; typed arguments; coercion sirf `"5"` / `"true"` jaisi ek-matlab values pe; unknown fields reject.
- Level 3: `ChatModel` seam aur `ScriptedModel` jo `tool_use` → `tool_result` rule bhi check kare. Loop: calls order mein, results id se matched aur ek message mein. Stop: final answer, step budget, same failing call do baar. Crash = `TOOL_FAILED` + ref id.
- Level 4: risk per tool (default DESTRUCTIVE). `prepare` → approval gate → `execute`. Run ek entity, `drive` resumable. WRITE user confirm kare, DESTRUCTIVE sirf staff aur requester nahi.
- Approval ek exact call (id + typed args) ka; reject final aur same call `BLOCKED`; expiry lazy bhi aur sweeper se bhi; audit log append-only.
- Exactly once: check + execute ek run lock mein, aur `runId/callId` idempotency key crash ke liye.
- Scale: durable runs aur checkpoints, conditional-update decisions, resume queue pe, scheduler se expiry, scoped credentials, traces aur evals.

::: card
@q Unknown tool ya galat arguments pe exception kyun nahi, result kyun?
@a Model ek untrusted client hai: wo galti karega, aur use error padh ke agle turn mein khud theek karna hai. Exception poora chat gira deta hai aur model ko kuch nahi milta. Isliye `ToolResult` with `ERROR` + code (`UNKNOWN_TOOL`, `INVALID_ARGUMENTS`) aur aisa message jo agla kadam bataye. Hamare code ya config ki galti (duplicate tool, null call) `ValidationException` hai.
:::

::: card
@q Handler mein `ToolError` aur baaki exceptions mein kya farak rakha?
@a `ToolError` expected business refusal hai ("order not found, customer se id confirm karo"): uska message model ke liye likha hai aur `TOOL_ERROR` result mein jaata hai. Koi aur `RuntimeException` crash hai: model ko sirf `TOOL_FAILED` aur ek reference id (`E-1`), poori detail (stack trace, internal host) server log mein.
:::

::: card
@q Tool ko kaise pata ki kis customer ke liye chal raha hai?
@a `ToolContext(userId)` logged-in session se, arguments se nahi. Schema mein `customer_id` hai hi nahi. Handler har id ko owner ke against check karta hai, aur doosre customer ka order "not found" dikhta hai, taaki uska hona bhi leak na ho.
:::

::: card
@q `"5"` ko 5 maana, `"1,200"` ko 1200 kyun nahi?
@a Rule: sirf lossless, ek-matlab wali coercion. `"5"` aur `"true"` ka ek hi matlab hai, toh round trip bachao. `"1,200"` (1200 ya 1.2?), `"05"`, `"5.0"`, `"yes"` mein guess karna padta, aur galat guess paisa hai, toh `INVALID_ARGUMENTS`. Coercions ki list return hoti hai taaki metric bane.
:::

::: card
@q Strict tool use on hai toh validator kyun chahiye?
@a Strict mode sirf shape guarantee karta hai (types, required). "Order is customer ka hai?", "refund paid se kam hai?", "ye action abhi allowed hai?" business rules hain jo sirf tumhara code jaanta hai. Aur non-strict providers ya models ke liye validator chahiye hi. Strict retries kam karta hai; validator correctness aur security ke liye hai.
:::

::: card
@q Agent loop ke stop conditions kya rakhe, aur dono budget kyun?
@a Final answer (`END_TURN`), step budget (max model calls), aur same failing call do baar (same tool + same args). Repeat detector tab pakadta hai jab model error padh ke bhi kuch nahi badalta; step budget tab jab model har baar kuch naya try karta hai (jaise order ids guess karna). Dono alag failure modes hain.
:::

::: card
@q Ek turn ke saare results ek hi message mein kyun?
@a API ka rule hai ki har `tool_use` ka `tool_result` agle hi user message mein ho, apne id ke saath; warna 400. Parallel calls ke results alag messages mein bhejne se model "seekhta" hai ki parallel calls na kare. Isliye ek turn ke calls order mein chalao, results id se match karo, aur sab ek message mein bhejo.
:::

::: card
@q Approval ke liye run "pause" kaise kiya, bina thread block kiye?
@a Run ek entity hai: transcript, current turn ke calls, `next` index, ab tak ke results aur `pending` approval. Risky call pe status `AWAITING_APPROVAL`, method return. `approve` / `reject` run ke lock mein decision lete hain aur `drive(run)` wahin se loop aage chalata hai. Production mein ye state DB mein, aur resume ek queue event.
:::

::: card
@q Approval exact arguments se kaise bandha hai?
@a `PendingApproval` ek call id aur us call ke validated, typed arguments (`Prepared`) rakhta hai. Approve pe wahi `Prepared` chalta hai. Model agle turn mein naya amount maange toh wo naya call id hai aur naya approval; "refund_order approved" jaisa koi tool-level flag nahi hota.
:::

::: card
@q Aath log ek saath approve dabayein toh refund ek hi baar kaise?
@a Decision ka poora check (`decided` map, pending call match, expiry, permission) aur execution ek hi run lock ke andar. Pehla thread `APPROVED` karke chalata hai, baaki `ALREADY_DECIDED` paate hain. Crash ke baad replay ke liye handler `runId/callId` idempotency key downstream bhejta hai. Distributed version: `UPDATE ... WHERE state = 'PENDING'`.
:::

::: card
@q WRITE aur DESTRUCTIVE ke approval rules alag kyun?
@a WRITE (ticket close) reversible hai: requesting user khud confirm kar sakta hai, jaise chat mein "Confirm" button. DESTRUCTIVE (refund) mein requester ka apna approval bekaar hai, kyunki wo toh paisa chahta hi hai: sirf staff, aur requester kabhi nahi. Risk bataye bina registered tool DESTRUCTIVE maana jaata hai.
:::

::: quiz
@q Model ne `refund_order` mein `"amount_inr": "1,200"` bheja (schema: INTEGER, 1 se 50000). Hamare Level 2 validator ke saath kya hoga?
@options
- 1200 mein coerce hoke refund chal jaayega
- `ValidationException` phenka jaayega aur run khatam
- `INVALID_ARGUMENTS` result model ko jaayega aur handler nahi chalega
- 1.2 mein coerce hoke range check fail hoga
@answer 3
@explain Coercion sirf canonical integer string (`"5"`) pe hai; `"1,200"` ka matlab ambiguous hai, toh validator error result lautata hai aur model agle turn mein number bhejta hai. Exception hamare code ki galti ke liye hai, model ki galti ke liye nahi.
:::

::: quiz
@q Ek turn mein model ne `toolu_01` aur `toolu_02` (dono `get_order`) maange. Results model ko kaise jaane chahiye?
@options
- Ek hi user message mein do `tool_result` blocks, har ek apne `tool_use` id ke saath
- Do alag user messages, har result ke liye ek
- Pehle `toolu_01` ka result; `toolu_02` agle turn mein dobara maanga jaayega
- Ek assistant message mein dono results ke saath
@answer 1
@explain Har `tool_use` ka `tool_result` agle hi user message mein chahiye, id se matched, warna API 400 deti hai. Alag messages model ko parallel calls band karna sikhate hain. Results assistant ke nahi, user role ke message mein jaate hain.
:::

::: quiz
@q `maxSteps` = 4, `MAX_IDENTICAL_FAILURES` = 2. Model har step pe alag order id guess karta hai (ES-1001, ES-1002, ...), sab "not found". Run kaise khatam hoga?
@options
- `REPEATED_FAILURE`, doosre step ke baad
- `REPEATED_FAILURE`, chauthe step ke baad
- Kabhi nahi, kyunki har call alag hai
- `STOPPED STEP_BUDGET`, chaar model calls ke baad
@answer 4
@explain Har call ka fingerprint alag hai (alag `order_id`), isliye repeat detector kuch nahi ginta. Step budget chaar model calls ke baad rokta hai. Isi liye dono stop conditions chahiye.
:::

::: quiz
@q Asha (u-1) ka `refund_order` DESTRUCTIVE hai aur pending hai. Staff: lead-meera, lead-kabir. Kaunsa approval chalega?
@options
- Asha khud approve kare, kyunki refund usi ka hai
- lead-meera approve kare
- Model agle call mein `"approved_by": "lead-meera"` jod de
- Koi bhi jiske paas run id aur call id ho
@answer 2
@explain DESTRUCTIVE sirf staff approve kar sakta hai, aur requester kabhi nahi; Asha ka click `NOT_ALLOWED` hai. `approved_by` schema mein nahi, toh validator unknown field bol ke reject karta hai. Ids jaanna permission nahi hai: policy approver ki identity dekhti hai.
:::

::: quiz
@q Approval TTL 1 ghanta. Call 10:25 pe pending hua. Sweeper abhi chala nahi, aur lead-meera exactly 11:25 pe approve dabati hai. Kya hoga?
@options
- `APPROVED`, kyunki sweeper ne abhi expire nahi kiya
- `NOT_FOUND`
- `EXPIRED`, aur call kabhi nahi chalega
- `ALREADY_DECIDED`
@answer 3
@explain Approval tabhi valid hai jab `now` expiry se pehle ho; 11:25 pe `now` 11:25 se pehle nahi hai. `approve()` khud expiry check karta hai, sweeper ka intezaar nahi karta, aur run `EXPIRED` mein jaata hai bina kuch chalaye.
:::

::: quiz
@q Aath threads ek hi pending refund pe ek saath `approve()` dabate hain. Is design mein kya hota hai?
@options
- Sab aath `APPROVED`, kyunki approver ek hi hai
- `ConcurrentHashMap` exception deta hai kyunki writes concurrent hain
- Ek `APPROVED`, par handler aath baar chalta hai aur sirf idempotency key bachaati hai
- Ek `APPROVED` aur ek hi execution; baaki saat `ALREADY_DECIDED`
@answer 4
@explain Check aur execute ek run lock ke andar hain, toh pehla thread decide karke chalata hai aur baaki `decided` map mein faisla dekhte hain. Idempotency key crash-replay ke liye extra safety hai, yahan pe handler ek hi baar chalta hai.
:::

::: quiz
@q lead-meera ne 500 ka refund approve kiya aur wo chal gaya. Agle turn mein model usi run mein 4500 ka `refund_order` maangta hai. Kya hona chahiye?
@options
- Turant chalega, kyunki is run mein `refund_order` approve ho chuka hai
- Naya pending approval, kyunki approval ek exact call (id + arguments) ka tha
- `INVALID_ARGUMENTS`, kyunki ek run mein do refunds allowed nahi
- `BLOCKED`, kyunki pichhla call reject hua tha
@answer 2
@explain Approval tool-level permission nahi, ek exact call ka hai. Naya amount = naya call id = naya approval. Pichhla call reject nahi, approve hua tha, toh `BLOCKED` ka sawaal nahi; aur schema do refunds ko rokta nahi.
:::

