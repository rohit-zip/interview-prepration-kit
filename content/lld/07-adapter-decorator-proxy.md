# Structural I: Adapter, Decorator, Proxy

Creational patterns ([lld-05](#/topic/lld-05), [lld-06](#/topic/lld-06)) ka sawaal tha "object banaun kaise?". **Structural patterns** ka sawaal hai "bane hue objects aur classes ko jod ke bada structure kaise banaun, bina unka code chhede?". Gang of Four ki list mein saat structural patterns hain: Adapter, Bridge, Composite, Decorator, Facade, Flyweight aur Proxy. Interviews mein sabse zyada Adapter, Decorator, Proxy, Facade aur Composite aate hain. Facade aur Composite [lld-08](#/topic/lld-08) mein.

Is chapter ke teeno patterns ek hi trick pe chalte hain: **ek object ko doosre object ke andar lapeto (wrap), aur calls aage forward karo.** Ye [composition over inheritance](#/topic/lld-03) ka seedha istemaal hai. Code mein teeno lagbhag ek jaise dikhte hain: ek class jo koi interface implement karti hai aur field mein ek doosra object rakhti hai. Farak sirf **intent** ka hai:

| Pattern | Ek line mein |
|---|---|
| Adapter | Jo interface hai, use us interface mein **fit** karo jo tumhe chahiye |
| Decorator | Interface wahi, upar se **naya behaviour** jodo (aur layers stack karo) |
| Proxy | Interface wahi, real object tak **access control** karo |

"Decorator aur Proxy mein farak?" interview mein lagbhag pakka aata hai, aur code dikha ke jawab nahi milta, kyunki code same hai. Jawab intent mein hai.

## Adapter: jo hai, use jo chahiye mein fit karo

> **Intent:** ek class ke interface ko us interface mein convert karo jo client expect karta hai, taaki incompatible classes saath kaam kar sakein.

Real duniya mein travel adapter: laptop ka plug Indian hai, socket UK ka. Na plug badloge na socket, beech mein adapter lagaoge.

### Problem

Tumhari checkout service ek `PaymentGateway` interface pe chalti hai ([OOP chapter](#/topic/lld-01) wala "program to an interface"). Ab business ne ek naye vendor se deal ki, aur uska SDK ek jar mein aata hai jise tum badal nahi sakte. Uski API bilkul alag hai:

- method ka naam `doTxn`, `charge` nahi;
- amount paise (`long`) mein nahi, rupee **string** (`"499.00"`) mein;
- result ek `Map` jisme status codes (`"00"`, `"51"`), hamara `PaymentResult` nahi;
- failure pe vendor ka apna **checked** exception.

Seedha raasta: checkout, refund, reconciliation, teeno jagah vendor SDK call karo. Nateeja: vendor ke types aur status codes poore codebase mein phail gaye, har caller ko `"00"` ka matlab pata hai, aur vendor badalna = har caller badalna. Tests mein bhi asli SDK chahiye. SMS provider (ek vendor `sendSms(to, body)` deta hai, doosra JSON wala REST call) ya legacy SOAP inventory service ke saath bhi yahi hota hai.

Adapter ka fix: **ek class** jo hamara interface implement kare aur andar vendor ka object rakhe. Saara translation (units, naam, codes, exceptions) usi ek class mein.

### Structure

```mermaid
classDiagram
    class PaymentGateway
    <<interface>> PaymentGateway
    PaymentGateway : +charge(orderId, paise) PaymentResult
    class LegacyPayClient
    LegacyPayClient : +doTxn(txnId, rupees) Map
    Checkout --> PaymentGateway : uses
    PaymentGateway <|.. LegacyPayAdapter
    LegacyPayAdapter --> LegacyPayClient : wraps
```

GoF ke naam: **Target** (`PaymentGateway`, jo client chahta hai), **Adaptee** (`LegacyPayClient`, jo pehle se hai), **Adapter** (`LegacyPayAdapter`, beech ka converter), **Client** (`Checkout`).

### Implementation

```java
import java.util.*;

public class PaymentAdapterDemo {
    // ---------- our side: the Target interface that checkout code depends on ----------
    interface PaymentGateway {
        PaymentResult charge(String orderId, long paise);
    }

    record PaymentResult(boolean success, String reference, String failureReason) {
        static PaymentResult ok(String reference)  { return new PaymentResult(true, reference, null); }
        static PaymentResult failed(String reason) { return new PaymentResult(false, null, reason); }
    }

    // ---------- their side: a vendor SDK we cannot change (imagine it ships as a jar) ----------
    static final class LegacyPayException extends Exception {
        LegacyPayException(String message) { super(message); }
    }

    static final class LegacyPayClient {
        private final Set<String> seenTxnIds = new HashSet<>();

        // amount is a rupee string like "499.00"; status "00" = success, anything else = failure
        Map<String, String> doTxn(String merchantTxnId, String amountInRupees) throws LegacyPayException {
            if (!seenTxnIds.add(merchantTxnId)) throw new LegacyPayException("E102 duplicate txn id");
            if (Double.parseDouble(amountInRupees) > 50_000) return Map.of("status", "51");
            return Map.of("status", "00", "bankRef", "LP-" + merchantTxnId);
        }
    }

    // ---------- the Adapter: implements OUR interface, wraps THEIR object ----------
    static final class LegacyPayAdapter implements PaymentGateway {
        private final LegacyPayClient client;                       // composition = object adapter

        LegacyPayAdapter(LegacyPayClient client) { this.client = Objects.requireNonNull(client); }

        @Override public PaymentResult charge(String orderId, long paise) {
            String rupees = String.format("%d.%02d", paise / 100, paise % 100);   // 49900 -> "499.00"
            try {
                Map<String, String> response = client.doTxn(orderId, rupees);
                return switch (response.getOrDefault("status", "")) {
                    case "00" -> PaymentResult.ok(response.get("bankRef"));
                    case "51" -> PaymentResult.failed("insufficient funds");
                    default   -> PaymentResult.failed("gateway status " + response.get("status"));  // unknown is never success
                };
            } catch (LegacyPayException e) {                        // the vendor's checked exception stays in here
                return PaymentResult.failed("gateway rejected: " + e.getMessage());
            }
        }
    }

    // ---------- client: knows only PaymentGateway ----------
    static final class Checkout {
        private final PaymentGateway gateway;

        Checkout(PaymentGateway gateway) { this.gateway = Objects.requireNonNull(gateway); }

        String pay(String orderId, long paise) {
            PaymentResult r = gateway.charge(orderId, paise);
            return orderId + " -> " + (r.success() ? "PAID " + r.reference() : "FAILED (" + r.failureReason() + ")");
        }
    }

    public static void main(String[] args) {
        Checkout checkout = new Checkout(new LegacyPayAdapter(new LegacyPayClient()));
        System.out.println(checkout.pay("o1", 49_900));        // o1 -> PAID LP-o1
        System.out.println(checkout.pay("o2", 6_000_000));     // o2 -> FAILED (insufficient funds)
        System.out.println(checkout.pay("o1", 49_900));        // o1 -> FAILED (gateway rejected: E102 duplicate txn id)

        Checkout inTests = new Checkout((orderId, paise) -> PaymentResult.ok("TEST-" + orderId));  // a fake, no vendor
        System.out.println(inTests.pay("o3", 100));            // o3 -> PAID TEST-o3
    }
}
```

Dhyan do:

- `Checkout` ko vendor ka naam tak nahi pata. Doosra vendor aaye toh `NewPayAdapter implements PaymentGateway`, aur `Checkout` untouched. Tests mein ek lambda fake kaafi hai.
- Adapter sirf **translate** karta hai: paise → `"499.00"`, `"51"` → "insufficient funds", vendor ka exception → failed result. Koi business rule (discount, retry policy) yahan nahi.
- Unknown status code → **failure**, kabhi success nahi. Payment mein "pata nahi" ko "ho gaya" maan lena sabse mehenga bug hai.

Jab ye translation poore bounded context ki boundary pe hota hai (kai adapters, apne models), toh DDD mein usko **anti-corruption layer** kehte hain: bahar ka model andar ghusne nahi dena.

### Object adapter vs class adapter

GoF do variants deta hai. **Object adapter** (upar wala) adaptee ko **field** mein rakhta hai. **Class adapter** adaptee ko **extend** karta hai aur target implement karta hai:

```java nocheck
// Class adapter: IS-A LegacyPayClient and also implements our interface
static class LegacyPayClassAdapter extends LegacyPayClient implements PaymentGateway {
    @Override public PaymentResult charge(String orderId, long paise) {
        // same translation, but calls the inherited this.doTxn(...) instead of client.doTxn(...)
    }
}
```

Upar `LegacyPayClient` `final` hai, toh ye compile hi nahi hoga: `error: cannot inherit from final LegacyPayClient`. Vendor SDKs mein final classes aam hain. Java mein object adapter hi default kyun hai:

| | Object adapter (composition) | Class adapter (inheritance) |
|---|---|---|
| Adaptee `final` hai | Chalta hai | Compile error |
| Adaptee ke subclasses / alag instances | Koi bhi instance constructor/DI se do | Ek fixed class se bandha |
| Vendor ke methods leak | Nahi, sirf `charge` dikhta hai | Haan, `adapter.doTxn(...)` bhi public hai |
| Do adaptees ek saath | Do fields rakh lo | Java mein single inheritance |
| Testing | Fake adaptee inject karo | Mushkil |
| Iska fayda | | Adaptee ke `protected` methods override kar sakte ho, ek object kam |

Interview line: "Object adapter, kyunki composition flexible hai, adaptee final ho sakta hai, aur vendor ka API meri class se leak nahi hota."

### JDK aur Spring mein

- **`InputStreamReader`**: `InputStream` bytes deta hai, code ko `Reader` (chars) chahiye. `InputStreamReader` ek `InputStream` wrap karke charset se bytes ko chars mein decode karta hai aur `Reader` ka interface deta hai. `OutputStreamWriter` ulti direction.
- **`Arrays.asList(array)`**: array ko `List` interface mein fit karta hai, bina copy kiye. Ye array ke upar **view** hai: `set()` seedha array mein likhta hai, aur size fixed hai, toh `add`/`remove` pe `UnsupportedOperationException` (Trap 1).
- **`Executors.callable(runnable)`**: `Runnable` ko `Callable` bana deta hai. JDK source mein class ka naam hi `RunnableAdapter` hai.
- **`Collections.enumeration(collection)`** aur Java 9 ka `enumeration.asIterator()`: naye `Iterator` aur purane `Enumeration` ke beech dono taraf ke adapters.
- **Spring MVC `HandlerAdapter`**: `DispatcherServlet` ko alag tarah ke handlers chalane hain (`@RequestMapping` methods, `HttpRequestHandler`, functional endpoints). Har type ka ek adapter (jaise `RequestMappingHandlerAdapter`), taaki dispatcher sirf `handle(request, response, handler)` jaane ([spring-06](#/topic/spring-06)).
- **`MessageListenerAdapter`** (Spring JMS / AMQP): tumhare plain POJO method ko message listener interface mein fit karta hai.

### Kab use karein, kab nahi

Use karo jab:

- Third-party SDK, legacy system ya doosri team ka API tumhare interface se match nahi karta, aur use badal nahi sakte.
- Ek interface ke peeche kai vendors rakhne hain (do payment gateways, teen SMS providers), taaki failover ya switch config se ho.
- Bahar ka model andar nahi aane dena (anti-corruption layer).

Mat karo jab:

- Dono side tumhare control mein hain. Interface hi theek kar do; apne hi code ke liye adapter ek bekaar layer hai.
- Farak shape ka nahi, **semantics** ka hai. Vendor async hai (result webhook se aata hai) aur tumhara interface sync, toh adapter ke andar polling chhupane se latency aur timeout ki problem gayab nahi hoti. Wahan interface redesign karo.

### Pitfalls

1. **Leaky adapter**: `charge()` vendor ka `Map`, `LegacyPayException` ya raw status code bahar de de, toh adapter sirf naam ka hai. Adapter ka output poori tarah tumhare domain types mein ho.
2. **Lossy translation**: paise ↔ rupees mein `double`, timezone, currency, enum mapping.
3. **Fat adapter**: retry, caching, logging, business rules sab adapter mein. Retry/caching decorator ka kaam hai (agla section), aur kai calls ko orchestrate karna facade ka.

### Machine-coding round mein

Payment wala har problem: [BookMyShow](#/topic/lld-m05), [Hotel Booking](#/topic/lld-m17), [Food Delivery](#/topic/lld-m15), [BNPL](#/topic/lld-m18); aur notifications (SMS/email vendors). Bolo: "`PaymentGateway` mera interface hai, har vendor ke liye ek adapter. Naya vendor = nayi adapter class, booking flow untouched." Time kam ho toh adapter mat likho; interface + ek fake implementation likho aur ye line bol do. Signal mil jaata hai.

## Decorator: wrap karke behaviour jodo

> **Intent:** object ko runtime pe nayi responsibilities do, usko wrap karke. Decorator ka interface wahi hota hai jo wrapped object ka, isliye decorators ek ke upar ek stack ho sakte hain.

### Problem

Ek `PriceSource` remote pricing service se price laata hai. Teen extra cheezein chahiye: **retry** (service kabhi kabhi timeout deti hai), **caching** (same SKU baar baar aata hai) aur **logging**. Aur har jagah teeno nahi: checkout ko retry + cache chahiye, admin panel ko sirf logging, batch job ko sirf retry.

Inheritance se socho: `RetryingRemotePriceSource extends RemotePriceSource`, `CachingRemotePriceSource`, `LoggingRemotePriceSource`, phir combos `CachingRetryingRemotePriceSource`... 3 features ke 2³ − 1 = 7 combinations, aur order bhi matter karta hai. Chautha feature (metrics) jodo toh 15. Upar se ye saari classes ek concrete parent se bandhi hain; kal `DbPriceSource` aaya toh poora set dobara. Isko **class explosion** kehte hain.

Decorator ka fix: har feature **ek** class jo `PriceSource` implement kare aur andar ek `PriceSource` rakhe. Combos runtime pe jaise chaho waise banao.

### Structure

```mermaid
classDiagram
    class PriceSource
    <<interface>> PriceSource
    PriceSource : +priceOf(sku) long
    PriceSource <|.. RemotePriceSource
    PriceSource <|.. RetryingPriceSource
    PriceSource <|.. CachingPriceSource
    PriceSource <|.. LoggingPriceSource
    RetryingPriceSource o-- PriceSource : inner
    CachingPriceSource o-- PriceSource : inner
    LoggingPriceSource o-- PriceSource : inner
```

Decorator ki pehchaan: wo **IS-A** `PriceSource` bhi hai aur **HAS-A** `PriceSource` bhi. Isi wajah se decorator ke upar decorator lag sakta hai, aur client ko farak nahi padta ki haath mein asli object hai ya chaar layer ka wrapper. Interface mein bahut methods hon toh ek abstract forwarding base class rakho jo sab forward kare, aur concrete decorators sirf wahi override karein jo badalna hai. JDK mein `FilterInputStream` yahi role nibhata hai.

### Implementation

```java
import java.util.*;
import java.util.concurrent.*;

public class PriceDecorators {
    interface PriceSource {
        long priceOf(String sku);                                    // price in paise
    }

    // Concrete component: a remote pricing service that times out on its 1st, 4th, 7th... call
    static final class RemotePriceSource implements PriceSource {
        private int calls = 0;

        @Override public long priceOf(String sku) {
            calls++;
            if (calls % 3 == 1) throw new IllegalStateException("timeout for " + sku);
            return 100L * sku.length();                              // fake price
        }

        int calls() { return calls; }
    }

    // Decorator 1: retry. IS-A PriceSource and HAS-A PriceSource
    static final class RetryingPriceSource implements PriceSource {
        private final PriceSource inner;
        private final int maxAttempts;

        RetryingPriceSource(PriceSource inner, int maxAttempts) {
            this.inner = Objects.requireNonNull(inner);
            this.maxAttempts = maxAttempts;
        }

        @Override public long priceOf(String sku) {
            RuntimeException last = null;
            for (int attempt = 1; attempt <= maxAttempts; attempt++) {
                try {
                    return inner.priceOf(sku);
                } catch (RuntimeException e) {
                    last = e;
                    System.out.println("  [retry] attempt " + attempt + " failed: " + e.getMessage());
                }
            }
            throw last;
        }
    }

    // Decorator 2: cache
    static final class CachingPriceSource implements PriceSource {
        private final PriceSource inner;
        private final Map<String, Long> cache = new ConcurrentHashMap<>();

        CachingPriceSource(PriceSource inner) { this.inner = Objects.requireNonNull(inner); }

        @Override public long priceOf(String sku) {
            Long hit = cache.get(sku);
            if (hit != null) return hit;
            long price = inner.priceOf(sku);                         // the slow call happens outside any lock
            cache.putIfAbsent(sku, price);
            return price;
        }
    }

    // Decorator 3: logging
    static final class LoggingPriceSource implements PriceSource {
        private final PriceSource inner;

        LoggingPriceSource(PriceSource inner) { this.inner = Objects.requireNonNull(inner); }

        @Override public long priceOf(String sku) {
            long price = inner.priceOf(sku);
            System.out.println("[log] priceOf(" + sku + ") = " + price);
            return price;
        }
    }

    public static void main(String[] args) {
        RemotePriceSource remote = new RemotePriceSource();
        PriceSource prices = new LoggingPriceSource(                 // read it inside-out:
                new CachingPriceSource(                              // remote -> retry -> cache -> log
                        new RetryingPriceSource(remote, 3)));

        long total = prices.priceOf("pen") + prices.priceOf("pen") + prices.priceOf("notebook");
        System.out.println("total = " + total + ", remote calls = " + remote.calls());
    }
}
```

Output:

```text
  [retry] attempt 1 failed: timeout for pen
[log] priceOf(pen) = 300
[log] priceOf(pen) = 300
[log] priceOf(notebook) = 800
total = 1400, remote calls = 3
```

Pehli `pen` call: cache miss, retry ke andar remote fail hua, doosri attempt pe 300 aaya, cache mein gaya, phir log hua. Doosri `pen` cache se aayi, remote tak gayi hi nahi, par **log hui**, kyunki logging sabse bahar hai. Client ke code mein ek bhi retry loop ya `if (cached)` nahi.

Order badlo toh behaviour badalta hai: `new CachingPriceSource(new LoggingPriceSource(...))` mein sirf cache misses log honge (Trap 4). Interview mein stacking order khud bolo: "Retry andar, taaki cache mein sirf successful values jaayein; logging bahar, taaki har request dikhe." Chain lambi ho toh ek factory/config method mein assemble karo, har caller khud na jode.

::: note
Thread-safety: `CachingPriceSource` `ConcurrentHashMap` use karta hai aur remote call kisi lock ke andar nahi hoti. Do threads ek saath same SKU pe miss karein toh dono remote call kar lenge (duplicate fetch, par data sahi). Ek hi fetch chahiye toh `computeIfAbsent` lo, par yaad rakho ki uske andar slow call chalne tak map ke us hisse pe doosre updates ruk sakte hain.
:::

### java.io: decorator ka textbook example

`java.io` poora decorator pe bana hai. `InputStream` component hai, `FileInputStream`/`ByteArrayInputStream` concrete components, aur `FilterInputStream` abstract decorator, jisme `protected volatile InputStream in` field hai jahan saari calls forward hoti hain. Uske subclasses ek ek feature jodte hain: `BufferedInputStream` (buffering), `DataInputStream` (`readInt`, `readUTF`), `GZIPInputStream` (decompression), `CheckedInputStream` (checksum). Output side pe same mirror.

```java
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.zip.*;

public class StreamDecorators {
    public static void main(String[] args) throws IOException {
        ByteArrayOutputStream sink = new ByteArrayOutputStream();     // concrete component (could be a file)
        try (DataOutputStream out = new DataOutputStream(             // + writeInt / writeUTF
                new BufferedOutputStream(                             // + buffering
                        new GZIPOutputStream(sink)))) {               // + compression
            out.writeInt(42);
            out.writeUTF("hello decorator");
        }                                                             // closing the outermost closes every layer

        try (DataInputStream in = new DataInputStream(
                new BufferedInputStream(
                        new GZIPInputStream(new ByteArrayInputStream(sink.toByteArray()))))) {
            System.out.println(in.readInt() + " " + in.readUTF());   // 42 hello decorator
        }

        // Adapter + decorator together: bytes -> chars (adapter), then line reading (decorator)
        InputStream raw = new ByteArrayInputStream("line one\nline two".getBytes(StandardCharsets.UTF_8));
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(raw, StandardCharsets.UTF_8))) {
            reader.lines().forEach(System.out::println);              // line one / line two
        }
    }
}
```

Interview mein kaam ki baatein:

- **Closing**: sirf sabse bahar wala close karo, har layer `close()` andar forward karti hai. Andar wala pehle band kiya aur bahar wale ke buffer mein data pada reh gaya, toh wo data gaya (Trap 2).
- `BufferedReader(new InputStreamReader(...))` mein andar **adapter** hai (bytes → chars, interface badla) aur bahar **decorator** (`Reader` hi raha, `readLine()`/`lines()` jud gaye). Ek line mein dono patterns.

### Collections wrappers aur Spring

`Collections` ke static wrappers bhi decorators hain: interface `List` hi rehta hai, behaviour judta hai.

```java
import java.util.*;

public class CollectionWrappers {
    @SuppressWarnings({"unchecked", "rawtypes"})
    public static void main(String[] args) {
        List<String> base = new ArrayList<>(List.of("a", "b"));
        List<String> synced = Collections.synchronizedList(base);         // + a lock around every call
        List<String> readOnly = Collections.unmodifiableList(synced);     // + rejects writes
        System.out.println(readOnly.getClass().getSimpleName() + " -> " + synced.getClass().getSimpleName());
        // UnmodifiableRandomAccessList -> SynchronizedRandomAccessList

        base.add("c");                                                    // a write to the wrapped object
        System.out.println(readOnly);                                     // [a, b, c]: wrappers are views

        List raw = Collections.checkedList(new ArrayList<String>(), String.class);   // + runtime type check
        try {
            raw.add(42);
        } catch (ClassCastException e) {
            System.out.println(e.getMessage());
            // Attempt to insert class java.lang.Integer element into collection with element type class java.lang.String
        }

        synchronized (synced) {                                           // iteration is NOT covered by the wrapper
            for (String s : synced) System.out.print(s + " ");            // a b c
        }
        System.out.println();
    }
}
```

`synchronizedList` har method ko `synchronized (mutex)` mein chalata hai, par iteration kai calls ka sequence hai, isliye javadoc kehta hai ki iterate karte waqt khud `synchronized (list)` lo. `List.of`/`List.copyOf` wrapper nahi hain, wo naye immutable objects hain.

Spring/Servlet mein:

- **`HttpServletRequestWrapper`** (Servlet API) request ka decorator base hai. Spring ka `ContentCachingRequestWrapper` isse extend karke jo body padhi jaati hai use cache karta hai, taaki request complete hone ke baad filter `getContentAsByteArray()` se body log kar sake.
- **`TaskDecorator`** (Spring): `ThreadPoolTaskExecutor` pe set karo, aur har submitted `Runnable` wrap hota hai, aksar MDC ya security context ko async thread tak le jaane ke liye.

### Decorator vs inheritance

| | Subclassing | Decorator |
|---|---|---|
| Feature kab judta hai | Compile time, class mein fix | Runtime, object pe |
| 3 optional features | 7 classes (har combo), order fixed | 3 classes, koi bhi combo aur order |
| Kis pe lagta hai | Sirf ek concrete parent class pe | Interface ki har implementation pe |
| Feature hatana | Doosri class ka object banao | Bas wo wrapper mat lagao |
| Fragile base class ([lld-01](#/topic/lld-01)) | Haan, parent ke internals se coupling | Nahi, sirf public interface use hota hai |
| Kimat | Kam objects | Bahut chhote objects, lamba stack trace |

### Kab use karein, kab nahi

Use karo:

- Mix-and-match cross-cutting add-ons: retry, caching, logging, metrics, rate limiting, compression, encryption.
- Feature kuch hi objects pe lagana hai, saare pe nahi, ya config se on/off karna hai.
- Class `final` hai ya third-party hai, extend nahi kar sakte.

Mat karo:

- Sirf ek fixed combination hai jo kabhi nahi badlega. Ek seedhi class kaafi hai.
- Feature **data** hai, behaviour nahi. Pizza toppings decorator ka textbook example hai (`new Cheese(new Olives(new Margherita()))`), par real food delivery app mein add-ons ek `List<AddOn>` hain jo menu DB se aate hain, aur price unka sum. Har topping ki class overkill hai. Decorator tab jab har layer kuch *karti* hai.
- Interface mein 20 methods hain aur ek badalna hai. Forwarding boilerplate bhaari hoga; abstract forwarding base banao, ya socho interface itna bada kyun hai.

### Pitfalls

1. **Order bugs**: cache ko auth check ke bahar rakha toh cached response bina permission check ke mil jaayega. Order design decision hai, sochke rakho.
2. **Default methods ka jaal**: interface mein baad mein naya `default` method aaya aur decorator ne override nahi kiya, toh default implementation decorator pe hi chalti hai aur inner object ka optimized version skip ho jaata hai (Trap 3). JDK ke apne wrappers isi wajah se default methods bhi override karte hain: `Collections.synchronizedCollection` ka `removeIf` andar `synchronized (mutex)` leta hai. (Apache Commons wali kahani [java-04](#/topic/java-04) mein.)
3. **Identity aur type checks**: decorated object asli object ke `==` nahi, aur `instanceof RemotePriceSource` false. Concrete type pe `instanceof` karne wala code decorate hote hi toot-ta hai. Interface pe program karo.
4. **Self-calls bypass**: inner object ke andar `this.priceOf(...)` decorator tak nahi aati, kyunki inner ko pata hi nahi ki wo wrapped hai. Proxy section mein yahi Spring ka self-invocation bug banega.

### Machine-coding round mein

- [Logger](#/topic/lld-m10): timestamp, JSON format, async write jaise features decorators ki tarah.
- [Rate Limiter](#/topic/lld-m12): `RateLimitedService implements Service` jo `tryAcquire()` ke baad hi forward kare.
- [LRU Cache](#/topic/lld-m09) ko slow repository ke aage caching layer ki tarah lagao.
- Notifications: `new RetryingNotifier(new LoggingNotifier(new SmsNotifier()))`.

## Proxy: real object ka stand-in

> **Intent:** kisi object ki jagah ek surrogate (stand-in) do jo usi interface se us object tak access control kare.

Structure decorator jaisa hi hai. Farak: decorator *naya behaviour jodta* hai aur client khud layers stack karta hai; proxy *access control* karta hai (real object kab bane, kaun call kar sake, call kahan jaaye), aur aksar client ko pata hi nahi hota ki uske haath mein proxy hai. Kai baar proxy real object ki **lifecycle** bhi sambhalta hai: khud banata hai, lazily.

### Proxy ke types

| Type | Kya control karta hai | Example |
|---|---|---|
| **Virtual** | Kab bane: mehenga object pehli zaroorat pe | Hibernate lazy entity, Spring `@Lazy` injection point |
| **Protection** | Kaun call kare: permission check | Spring Security `@PreAuthorize`, `Collections.unmodifiableList` |
| **Remote** | Call kahan jaaye: local call → network call | Feign client, Spring `@HttpExchange` client, gRPC/RMI stubs |
| **Caching** | Repeat call real tak jaaye ya nahi | Spring `@Cacheable` |
| **Logging / smart reference** | Call ke aas paas kuch karna: log, metrics, transaction | `@Transactional`, timing proxy |

### Problem

`PdfReportService` banna mehenga hai (fonts, templates, connections), aur aadhe requests mein use hi nahi hota. Upar se reports sirf FINANCE role wale dekh sakte hain. Dono rules `PdfReportService` mein daale toh class ka asli kaam (PDF banana) security aur lifecycle se mix ho gaya. Proxy: client ko ek `ReportService` do jo andar ye dono control kare, aur `PdfReportService` sirf PDF banaye.

### Structure

```mermaid
classDiagram
    class ReportService
    <<interface>> ReportService
    ReportService : +monthly(month) String
    ReportService <|.. PdfReportService
    ReportService <|.. LazyReportService
    ReportService <|.. SecuredReportService
    LazyReportService --> PdfReportService : creates on first call
    SecuredReportService --> ReportService : checks then forwards
```

### Implementation: static proxies

```java
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

public class ReportProxies {
    interface ReportService {
        String monthly(String month);
    }

    // Real subject: expensive to create (fonts, templates, a DB connection...)
    static final class PdfReportService implements ReportService {
        PdfReportService() { System.out.println("  (heavy init: loading fonts and templates)"); }

        @Override public String monthly(String month) { return "report-" + month + ".pdf"; }
    }

    // Virtual proxy: creates the real object on first use, exactly once, thread-safe
    static final class LazyReportService implements ReportService {
        private final Supplier<? extends ReportService> factory;
        private volatile ReportService real;                          // volatile: safe publication (see mt-03)

        LazyReportService(Supplier<? extends ReportService> factory) { this.factory = Objects.requireNonNull(factory); }

        @Override public String monthly(String month) {
            ReportService r = real;
            if (r == null) {                                          // double-checked locking
                synchronized (this) {
                    r = real;
                    if (r == null) real = r = factory.get();
                }
            }
            return r.monthly(month);
        }
    }

    record User(String name, Set<String> roles) {}

    // Protection proxy: checks who is calling before forwarding
    static final class SecuredReportService implements ReportService {
        private final ReportService target;
        private final Supplier<User> currentUser;                     // like Spring's SecurityContextHolder

        SecuredReportService(ReportService target, Supplier<User> currentUser) {
            this.target = Objects.requireNonNull(target);
            this.currentUser = Objects.requireNonNull(currentUser);
        }

        @Override public String monthly(String month) {
            User user = currentUser.get();
            if (!user.roles().contains("FINANCE")) {
                throw new SecurityException(user.name() + " cannot read finance reports");
            }
            return target.monthly(month);
        }
    }

    public static void main(String[] args) {
        AtomicReference<User> session = new AtomicReference<>(new User("ravi", Set.of("SALES")));
        ReportService reports = new SecuredReportService(new LazyReportService(PdfReportService::new), session::get);
        System.out.println("proxies ready, nothing heavy created yet");

        try {
            reports.monthly("2026-11");
        } catch (SecurityException e) {
            System.out.println("denied: " + e.getMessage());
        }

        session.set(new User("asha", Set.of("FINANCE")));
        System.out.println(reports.monthly("2026-11"));
        System.out.println(reports.monthly("2026-12"));               // no second heavy init
    }
}
```

Output:

```text
proxies ready, nothing heavy created yet
denied: ravi cannot read finance reports
  (heavy init: loading fonts and templates)
report-2026-11.pdf
report-2026-12.pdf
```

Protection proxy bahar hai, isliye `ravi` ki request pe heavy object bana hi nahi; order yahan bhi matter karta hai. Virtual proxy ka lazy init thread-safe hai: double-checked locking + `volatile` (`volatile` kyun zaroori hai, [mt-03](#/topic/mt-03) mein). Machine coding mein ye line khud bolna plus point hai.

Dikkat: har interface ke liye har proxy type ki class haath se likhni padti hai. 30 services pe timing chahiye toh 30 classes. Yahan **dynamic proxy** aata hai.

### JDK dynamic proxy

`Proxy.newProxyInstance(loader, interfaces, handler)` runtime pe ek nayi class generate karta hai jo diye gaye interfaces implement karti hai. Us proxy pe koi bhi interface method call karo, wo ek hi jagah pahunchta hai: `InvocationHandler.invoke(proxy, method, args)`. Ek handler, koi bhi interface:

```java
import java.lang.reflect.*;
import java.util.*;

public class TimingProxyDemo {
    interface InventoryService {
        int stockOf(String sku);
        void reserve(String sku, int qty);
    }

    interface PricingService {
        long priceOf(String sku);
    }

    static final class InMemoryInventory implements InventoryService {
        private final Map<String, Integer> stock = new HashMap<>();

        InMemoryInventory(Map<String, Integer> initial) { stock.putAll(initial); }

        @Override public int stockOf(String sku) { return stock.getOrDefault(sku, 0); }

        @Override public void reserve(String sku, int qty) {
            if (stockOf(sku) < qty) throw new IllegalStateException("only " + stockOf(sku) + " " + sku + " left");
            stock.merge(sku, -qty, Integer::sum);
        }
    }

    static final class SlowPricing implements PricingService {
        @Override public long priceOf(String sku) {
            try {
                Thread.sleep(30);                                    // pretend this is a network call
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return 1_000;
        }
    }

    // ONE handler for ANY interface: logs the call, times it, rethrows the real exception
    static final class TimingHandler implements InvocationHandler {
        private final Object target;

        TimingHandler(Object target) { this.target = Objects.requireNonNull(target); }

        @Override public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            if (method.getDeclaringClass() == Object.class) {        // equals/hashCode/toString land here too
                return switch (method.getName()) {
                    case "equals"   -> proxy == args[0];
                    case "hashCode" -> System.identityHashCode(proxy);
                    default         -> "Timed(" + target.getClass().getSimpleName() + ")";
                };
            }
            long start = System.nanoTime();
            String outcome = "ok";
            try {
                return method.invoke(target, args);
            } catch (InvocationTargetException e) {
                outcome = "threw " + e.getCause().getClass().getSimpleName();
                throw e.getCause();                                  // unwrap: the caller sees the original exception
            } finally {
                long ms = (System.nanoTime() - start) / 1_000_000;
                System.out.printf("[timing] %s.%s%s %s in %d ms%n", method.getDeclaringClass().getSimpleName(),
                        method.getName(), Arrays.toString(args), outcome, ms);
            }
        }
    }

    @SuppressWarnings("unchecked")
    static <T> T timed(Class<T> iface, T target) {
        return (T) Proxy.newProxyInstance(iface.getClassLoader(), new Class<?>[] { iface }, new TimingHandler(target));
    }

    public static void main(String[] args) {
        InventoryService inventory = timed(InventoryService.class, new InMemoryInventory(Map.of("pen", 5)));
        PricingService pricing = timed(PricingService.class, new SlowPricing());

        inventory.reserve("pen", 2);
        System.out.println("stock left: " + inventory.stockOf("pen"));
        System.out.println("price: " + pricing.priceOf("pen"));
        try {
            inventory.reserve("pen", 10);
        } catch (IllegalStateException e) {                          // the real exception, not a wrapper
            System.out.println("caught: " + e.getMessage());
        }

        System.out.println(inventory + " " + inventory.getClass().getSimpleName()
                + " isProxy=" + Proxy.isProxyClass(inventory.getClass())
                + " isInMemoryInventory=" + (inventory instanceof InMemoryInventory));
    }
}
```

Sample output (ms values machine aur JVM warm-up pe depend karte hain):

```text
[timing] InventoryService.reserve[pen, 2] ok in 2 ms
[timing] InventoryService.stockOf[pen] ok in 0 ms
stock left: 3
[timing] PricingService.priceOf[pen] ok in 31 ms
price: 1000
[timing] InventoryService.reserve[pen, 10] threw IllegalStateException in 0 ms
caught: only 3 pen left
Timed(InMemoryInventory) $Proxy0 isProxy=true isInMemoryInventory=false
```

Is code ki chaar details interview mein poochhi jaati hain:

1. **`InvocationTargetException` unwrap karo.** `method.invoke` target ke exception ko `InvocationTargetException` mein lapet deta hai. Wahi bahar phenka toh wo checked exception interface method ke `throws` mein nahi hai, toh proxy use `UndeclaredThrowableException` mein lapet deta hai, aur caller ka `catch (IllegalStateException e)` kabhi nahi chalta (Trap 5).
2. **`equals`/`hashCode`/`toString` bhi handler mein aate hain**, `method.getDeclaringClass() == Object.class` ke saath. Inhe aankh band karke target pe forward kiya toh `proxy.equals(proxy)` false ho jaata hai, kyunki target proxy ke barabar nahi. Aur handler ke andar `"" + proxy` likha toh `toString` phir handler mein: infinite recursion (Trap 6).
3. **Sirf interfaces.** Proxy class `java.lang.reflect.Proxy` extend karti hai aur interfaces implement karti hai, isliye `instanceof InMemoryInventory` false. Bina interface wali concrete class ka proxy JDK nahi bana sakta; uske liye subclass banane wali libraries (CGLIB, ByteBuddy) chahiye.
4. **Default methods** bhi handler mein aate hain. Interface ki apni default implementation chalani ho toh Java 16+ mein `InvocationHandler.invokeDefault(proxy, method, args)`.

### Spring AOP: tum roz proxies use karte ho

`@Transactional`, `@Cacheable`, `@Async`, `@PreAuthorize` koi magic nahi hain. Spring startup pe tumhare bean ke aage ek proxy banata hai aur doosre beans mein real object ki jagah **proxy** inject karta hai. Proxy call pakadta hai, advice chalata hai (transaction begin, cache check, permission check, thread pool pe submit), phir real bean ko call karta hai. Do tareeke hain (poori table [java-04](#/topic/java-04) mein):

- **JDK dynamic proxy**: bean ke interfaces implement karta hai, upar wala mechanism.
- **CGLIB proxy**: runtime pe bean class ki **subclass**, methods override karke. Spring Boot ka default yahi hai (`spring.aop.proxy-target-class=true`), interface ho tab bhi. Isliye `final` class/method aur `private` methods pe advice nahi lagti.

**Self-invocation pitfall.** Proxy sirf un calls ko pakad sakta hai jo **proxy ke through** aati hain. Bean ke andar `this.place(...)` seedha target object pe chalta hai; proxy beech mein hai hi nahi. Bina Spring ke dekho:

```java
import java.lang.reflect.*;
import java.util.*;

public class SelfInvocationDemo {
    interface OrderService {
        void placeAll(List<String> items);
        void place(String item);                                  // imagine @Transactional(REQUIRES_NEW) here
    }

    static final class OrderServiceImpl implements OrderService {
        @Override public void placeAll(List<String> items) {
            for (String item : items) place(item);                // this.place(...): a plain call, no proxy involved
        }

        @Override public void place(String item) { System.out.println("  placing " + item); }
    }

    public static void main(String[] args) {
        OrderService target = new OrderServiceImpl();
        InvocationHandler txAdvice = (proxy, method, methodArgs) -> {
            System.out.println("BEGIN tx (" + method.getName() + ")");
            try {
                return method.invoke(target, methodArgs);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            } finally {
                System.out.println("COMMIT tx (" + method.getName() + ")");
            }
        };
        OrderService service = (OrderService) Proxy.newProxyInstance(
                OrderService.class.getClassLoader(), new Class<?>[] { OrderService.class }, txAdvice);

        service.placeAll(List.of("pen", "book"));                 // one tx, the inner place() calls get none
        service.place("lamp");                                    // called through the proxy: its own tx
    }
}
```

Output:

```text
BEGIN tx (placeAll)
  placing pen
  placing book
COMMIT tx (placeAll)
BEGIN tx (place)
  placing lamp
COMMIT tx (place)
```

```mermaid
sequenceDiagram
    participant C as Controller
    participant P as Proxy
    participant T as OrderServiceImpl
    C->>P: placeAll(items)
    P->>P: begin transaction
    P->>T: placeAll(items)
    T->>T: this.place(item), proxy bypassed
    T-->>P: return
    P->>P: commit
    P-->>C: return
```

`placeAll` ka transaction bana, par andar ki `place` calls ko apna transaction nahi mila. Spring mein yahi hota hai jab `@Transactional(propagation = REQUIRES_NEW)`, `@Cacheable` ya `@Async` wala method usi class ke doosre method se call ho: annotation chupchaap ignore. Fixes, preference ke order mein:

1. Method ko **alag bean** mein le jao. Sabse clean, aur interviewer yahi sunna chahta hai.
2. Bean mein apna hi proxy inject karo (`@Lazy` self-injection ya `ObjectProvider<OrderService>`) aur `self.place(...)` call karo.
3. `@EnableAspectJAutoProxy(exposeProxy = true)` + `AopContext.currentProxy()`. Kaam karta hai, par business code Spring AOP se bandh jaata hai.
4. AspectJ weaving (compile/load time): proxy hota hi nahi, bytecode hi badal jaata hai.

Poori kahani [spring-05](#/topic/spring-05) mein.

### Hibernate lazy loading: virtual proxy

`getReferenceById(42L)` ya `@ManyToOne(fetch = FetchType.LAZY)` real `Book` ki jagah runtime pe bani `Book` ki **subclass** ka object de sakte hain. Uske paas bas id hoti hai; pehli baar real data maanga tab SELECT chalti hai. Lazy collections bhi Hibernate ke apne wrappers hain (`PersistentBag`, `PersistentSet`).

```java nocheck
Book ref = bookRepository.getReferenceById(42L);   // no SELECT yet: a generated Book subclass (the proxy)
System.out.println(ref.getClass());                 // not Book.class
String title = ref.getTitle();                      // first real data access: SELECT runs now
// After the session/transaction is closed, initializing the proxy throws LazyInitializationException
```

Side effects jo interview mein aate hain: session band hone ke baad initialize kiya toh `LazyInitializationException`; `getClass()` wala `equals` proxy ko real object ke barabar kabhi nahi maanega, aur proxy ke apne fields khaali hote hain, isliye entity `equals` mein `instanceof` + getters ([java-03](#/topic/java-03)); loop mein har proxy initialize = N+1 queries ([spring-08](#/topic/spring-08)).

### Remote proxy: ye local call nahi hai

Feign client (`@FeignClient interface UserClient`), Spring 6+ ke `@HttpExchange` interface clients, gRPC stubs: tum interface ka method call karte ho, andar network call hoti hai. Feign aur Spring ke HTTP interface clients interface ka dynamic proxy banate hain. Khatra ye ki call **local jaisi dikhti** hai, par network fail hota hai, slow hota hai, aur retry pe request duplicate ho sakti hai. Timeouts, retries, idempotency aur circuit breaker sochna tumhara kaam hai ([spring-14](#/topic/spring-14)).

### Kab use karein, kab nahi

Use karo:

- Object mehenga hai aur shayad use hi na ho (virtual).
- Access rules business logic se alag rakhne hain (protection).
- Bahut saari classes pe ek jaisa cross-cutting kaam (logging, metrics, transactions): dynamic proxy / AOP.

Mat karo:

- Object sasta hai aur hamesha use hota hai; lazy proxy sirf complexity jodega.
- Business logic advice mein chhupana; padhne wale ko dikhta hi nahi ki call pe asal mein kya hota hai.
- Caller ko latency/failure jaanna zaroori hai aur proxy use chhupa raha hai.

### Pitfalls

1. **Self-invocation** aur **CGLIB limits** (`final`/`private` methods pe advice nahi, `final` class pe proxy nahi).
2. **Exception wrapping**: handler ne unwrap nahi kiya toh caller ko `UndeclaredThrowableException`.
3. **Identity**: `proxy.getClass()` real class nahi, JDK proxy pe `instanceof ConcreteClass` false, `getClass()` wala `equals` fail.
4. **Hidden cost**: loop mein lazy proxies (N+1) ya remote proxies (N network calls), jo code mein simple getter jaise dikhte hain.

### Machine-coding round mein

- [ATM](#/topic/lld-m13): protection proxy jo PIN verify hone tak account operations block kare.
- [LRU Cache](#/topic/lld-m09): caching proxy slow storage ke aage.
- [Rate Limiter](#/topic/lld-m12): limiter ek proxy ki tarah API ke aage.
- [Library Management](#/topic/lld-m16): member vs librarian permissions ke liye protection proxy.

Bolne layak line: "Authorization ko service se alag rakhne ke liye protection proxy lagaya; Spring mein yahi `@PreAuthorize` karta."

## Adapter vs Decorator vs Proxy (aur Facade)

Teeno "ek object ko wrap karo aur forward karo" hain. Farak intent, interface aur wrapper banane wale mein hai. Saath mein Facade ka preview ([lld-08](#/topic/lld-08)):

| | Adapter | Decorator | Proxy | Facade (preview) |
|---|---|---|---|---|
| Intent | Interface convert karna | Behaviour jodna | Access control karna | Subsystem simple banana |
| Interface badla? | Haan: andar ek, bahar doosra | Nahi, same in/out | Nahi, same | Haan: naya, chhota interface |
| Kitne objects wrap | Ek (adaptee) | Ek, par chain mein kai layers | Ek | Kai (poora subsystem) |
| Wrapper kaun banata hai | Integration code / DI config | Client ya config, jaan-boojh ke stack karta hai | Framework/factory, client ko aksar pata nahi | Subsystem ka author |
| Real object ki lifecycle | Bahar se milta hai | Bahar se milta hai | Aksar proxy khud banata/sambhalta hai | Subsystem ke objects khud sambhalta hai |
| Typical example | `InputStreamReader`, `Arrays.asList`, vendor adapter | `BufferedInputStream`, `synchronizedList`, retry wrapper | Spring AOP proxy, Hibernate lazy proxy, Feign client | SLF4J, `OrderFacade.placeOrder()` |

Teen sawaal jo confusion khatam karte hain:

1. **Interface badla?** Haan → Adapter (ek object) ya Facade (kai objects). Nahi → Decorator ya Proxy.
2. **Naya kaam jud raha hai ya access control ho raha hai?** Stack hone wala naya feature → Decorator. Kab bane / kaun call kare / call kahan jaaye → Proxy.
3. **Client ko pata hai?** Decorator client jaan-boojh ke lagata hai; proxy aksar framework chupke se de deta hai.

Grey zone bhi hai: caching wrapper ko decorator bhi kehte hain aur proxy bhi; `Collections.unmodifiableList` decorator bhi hai aur protection proxy bhi. Code same, naam intent se. Interview mein naam pe mat atko, reasoning bolo: "Ye caching proxy hai kyunki real service tak calls control karta hai; agar ise retry aur logging ke saath mix-and-match karna ho toh decorator ki tarah stack karunga."

::: interview
"Decorator aur Proxy ka code toh same hai, phir alag patterns kyun?" Achha jawab: "Structure same, intent alag. Decorator responsibilities **jodta** hai, client usko jaan-boojh ke compose karta hai, aur layers stack hoti hain (`BufferedInputStream(GZIPInputStream(...))`). Proxy real object tak **access control** karta hai (lazy creation, permission, remote call), aksar framework banata hai aur client ko pata nahi hota, jaise Spring AOP ya Hibernate lazy proxy."
:::

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `Arrays.asList` adapter hai, copy nahi

```java
import java.util.*;

public class SpTrap1 {
    public static void main(String[] args) {
        String[] seats = {"A1", "A2", "A3"};
        List<String> list = Arrays.asList(seats);
        list.set(0, "Z9");
        System.out.println(seats[0] + " " + list.size());
        try {
            list.add("A4");
        } catch (UnsupportedOperationException e) {
            System.out.println("add failed");
        }
        System.out.println(Arrays.asList(new int[] {1, 2, 3}).size());
    }
}
```

**Answer: `Z9 3`, `add failed`, `1`.** `Arrays.asList` array ke upar `List` ka view hai: `set` seedha array mein likhta hai, aur size array se fixed hai, toh `add` pe `UnsupportedOperationException`. Aakhri line: `int[]` primitive array hai, `T...` varargs mein `T` sirf reference type ho sakta hai, toh poora array ek element ban gaya (`List<int[]>`, size 1). Badalne wali list chahiye toh `new ArrayList<>(Arrays.asList(...))`.

### Trap 2: decorator ka buffer

```java
import java.io.*;

public class SpTrap2 {
    public static void main(String[] args) throws IOException {
        ByteArrayOutputStream sink = new ByteArrayOutputStream();
        BufferedOutputStream buffered = new BufferedOutputStream(sink);
        buffered.write("hello".getBytes());
        System.out.println(sink.size());
        sink.close();                                  // closing the inner stream
        System.out.println(sink.size());
        buffered.close();                              // closing the outer decorator
        System.out.println(sink.size());
    }
}
```

**Answer: `0`, `0`, `5`.** Data decorator ke buffer mein baitha hai; andar wala stream band karne se bahar ka buffer flush nahi hota. Bahar wala `close()` pehle flush karta hai, phir andar close forward karta hai. Yahan `ByteArrayOutputStream.close()` kuch nahi karta, isliye aakhir mein 5 bytes aa gaye; `FileOutputStream` hota toh andar wala pehle band hone ke baad flush `IOException` deta aur data kho jaata. Rule: sirf sabse bahar wala close karo (try-with-resources mein).

### Trap 3: naya default method, purana decorator

```java
import java.util.*;

public class SpTrap3 {
    interface PriceSource {
        long priceOf(String sku);

        default Map<String, Long> pricesOf(List<String> skus) {   // added to the interface later
            Map<String, Long> out = new LinkedHashMap<>();
            for (String sku : skus) out.put(sku, priceOf(sku));
            return out;
        }
    }

    static final class RemotePriceSource implements PriceSource {
        int calls = 0;

        @Override public long priceOf(String sku) { calls++; return 100; }

        @Override public Map<String, Long> pricesOf(List<String> skus) {   // one batch HTTP call
            calls++;
            Map<String, Long> out = new LinkedHashMap<>();
            for (String sku : skus) out.put(sku, 100L);
            return out;
        }
    }

    static final class LoggingPriceSource implements PriceSource {      // written before pricesOf existed
        private final PriceSource inner;

        LoggingPriceSource(PriceSource inner) { this.inner = inner; }

        @Override public long priceOf(String sku) {
            System.out.println("log " + sku);
            return inner.priceOf(sku);
        }
    }

    public static void main(String[] args) {
        RemotePriceSource remote = new RemotePriceSource();
        PriceSource prices = new LoggingPriceSource(remote);
        prices.pricesOf(List.of("a", "b", "c"));
        System.out.println("remote calls = " + remote.calls);
    }
}
```

**Answer: `log a`, `log b`, `log c`, `remote calls = 3`.** Decorator ne `pricesOf` override nahi kiya, toh interface ka default **decorator pe** chala, jo har SKU ke liye `this.priceOf()` bulata hai. Remote ka batch version (1 call) kabhi chala hi nahi. Koi compile error nahi, bas production mein 3x calls. Fix: decorator har method forward kare (defaults bhi), ya ek abstract forwarding base class jo sab forward kare.

### Trap 4: stacking order

```java
import java.util.*;

public class SpTrap4 {
    interface PriceSource { long priceOf(String sku); }

    static final class Caching implements PriceSource {
        private final PriceSource inner;
        private final Map<String, Long> cache = new HashMap<>();
        Caching(PriceSource inner) { this.inner = inner; }
        @Override public long priceOf(String sku) { return cache.computeIfAbsent(sku, inner::priceOf); }
    }

    static final class Logging implements PriceSource {
        private final PriceSource inner;
        private final String tag;
        Logging(String tag, PriceSource inner) { this.tag = tag; this.inner = inner; }
        @Override public long priceOf(String sku) {
            System.out.println(tag + " " + sku);
            return inner.priceOf(sku);
        }
    }

    public static void main(String[] args) {
        PriceSource remote = sku -> 500;
        PriceSource a = new Logging("A", new Caching(remote));
        PriceSource b = new Caching(new Logging("B", remote));
        for (int i = 0; i < 3; i++) {
            a.priceOf("pen");
            b.priceOf("pen");
        }
    }
}
```

**Answer: `A pen`, `B pen`, `A pen`, `A pen`.** `a` mein logging cache ke bahar hai, toh har call log hoti hai (3 baar). `b` mein logging cache ke andar hai, toh sirf pehli miss log hui; baaki calls cache ne hi lauta di. Same classes, alag order, alag behaviour. Request count chahiye toh logging bahar; backend load dekhna hai toh andar.

### Trap 5: proxy ne exception unwrap nahi kiya

```java
import java.lang.reflect.*;

public class SpTrap5 {
    interface Greeter { String greet(String name); }

    public static void main(String[] args) {
        Greeter real = name -> {
            if (name.isEmpty()) throw new IllegalArgumentException("empty name");
            return "hi " + name;
        };
        Greeter proxy = (Greeter) Proxy.newProxyInstance(Greeter.class.getClassLoader(),
                new Class<?>[] { Greeter.class },
                (p, method, methodArgs) -> method.invoke(real, methodArgs));   // no unwrapping

        System.out.println(proxy.greet("asha"));
        try {
            proxy.greet("");
        } catch (IllegalArgumentException e) {
            System.out.println("IAE: " + e.getMessage());
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getSimpleName() + " <- " + e.getCause().getClass().getSimpleName());
        }
    }
}
```

**Answer: `hi asha`, phir `UndeclaredThrowableException <- InvocationTargetException`.** `method.invoke` ne `IllegalArgumentException` ko `InvocationTargetException` (checked) mein lapeta. `greet` koi checked exception declare nahi karta, toh proxy ne use `UndeclaredThrowableException` mein lapet diya. Caller ka `catch (IllegalArgumentException)` miss ho gaya. Fix: handler mein `catch (InvocationTargetException e) { throw e.getCause(); }`.

### Trap 6: handler mein proxy print kiya

```java
import java.lang.reflect.*;

public class SpTrap6 {
    interface Greeter { String greet(String name); }

    public static void main(String[] args) {
        Greeter real = name -> "hi " + name;
        InvocationHandler logging = (proxy, method, methodArgs) -> {
            System.out.println("calling " + method.getName() + " on " + proxy);
            return method.invoke(real, methodArgs);
        };
        Greeter g = (Greeter) Proxy.newProxyInstance(Greeter.class.getClassLoader(),
                new Class<?>[] { Greeter.class }, logging);
        try {
            System.out.println(g.greet("asha"));
        } catch (StackOverflowError e) {
            System.out.println("StackOverflowError");
        }
    }
}
```

**Answer: sirf `StackOverflowError`, ek bhi "calling" line nahi.** `" on " + proxy` proxy ka `toString()` call karta hai, jo khud handler mein aata hai, jo phir `toString()` maangta hai... String banne se pehle hi recursion, isliye kuch print nahi hota. Fix: handler mein `proxy` ko kabhi print/compare mat karo; `method.getDeclaringClass() == Object.class` ko alag handle karo, aur log mein target ka naam likho.

### Trap 7: kya galat hai? (Spring)

```java nocheck
@Service
public class PriceService {
    public List<Long> prices(List<String> skus) {
        return skus.stream().map(this::price).toList();
    }

    @Cacheable("prices")
    public long price(String sku) {
        return pricingClient.fetch(sku);              // slow remote call
    }
}
```

**Answer:** controller `priceService.prices(...)` call karta hai toh cache kabhi use nahi hota. `this::price` target object pe seedha call hai, proxy bypass, toh `@Cacheable` ignore; har SKU pe remote call. Sirf bahar se `priceService.price(sku)` call karne pe cache lagta hai. Fix: `price()` ko alag bean (`PriceLookup`) mein le jao, ya self-proxy inject karo. Same bug `@Transactional`, `@Async`, `@PreAuthorize` ke saath bhi.

::: card
@q Structural patterns kya hain, aur Adapter, Decorator, Proxy mein common kya hai?
@a Structural patterns classes aur objects ko jod ke bade structures banane ke baare mein hain, bina existing code badle. Adapter, Decorator aur Proxy teeno wrapper hain: ek class jo interface implement karti hai, andar ek object rakhti hai aur calls forward karti hai (composition over inheritance). Code lagbhag same; farak intent ka: Adapter interface convert karta hai, Decorator behaviour jodta hai, Proxy access control karta hai.
:::

::: card
@q Adapter pattern kya hai? Real example do.
@a Ek existing class ke interface ko us interface mein convert karna jo client expect karta hai. Example: third-party payment SDK (`doTxn(id, "499.00")` jo status code `Map` deta hai) ko apne `PaymentGateway.charge(orderId, paise)` ke peeche rakhna. Adapter units, naam, status codes aur vendor exceptions translate karta hai, aur vendor badalne pe sirf nayi adapter class aati hai.
:::

::: card
@q Object adapter vs class adapter? Java mein kaunsa aur kyun?
@a Object adapter adaptee ko field mein rakhta hai (composition); class adapter adaptee ko extend karke target implement karta hai. Java mein object adapter preferred: adaptee `final` ho toh bhi chalta hai, koi bhi instance ya subclass inject kar sakte ho, vendor ke methods adapter ke API se leak nahi hote, aur testing aasaan. Class adapter ka fayda bas itna ki adaptee ke protected methods override ho sakte hain.
:::

::: card
@q JDK mein Adapter pattern ke examples?
@a `InputStreamReader`/`OutputStreamWriter` (byte streams ↔ char streams), `Arrays.asList` (array ko `List` view mein fit karta hai, write-through aur fixed size), `Executors.callable(Runnable)` (andar class ka naam hi `RunnableAdapter`), `Collections.enumeration` aur `Enumeration.asIterator()`. Spring mein `HandlerAdapter` (DispatcherServlet alag handler types ko ek tarah call karta hai) aur `MessageListenerAdapter`.
:::

::: card
@q Achhe adapter mein kya hona chahiye aur kya nahi?
@a Sirf translation: units, naam, data shapes, status codes, exceptions ko apne domain types mein badalna. Output mein vendor ka koi type ya exception leak na ho, aur unknown codes ka default failure ho, success kabhi nahi. Business rules, retry, caching adapter mein nahi; retry/caching decorator ka kaam hai, multi-step orchestration facade ka. Boundary pe aise adapters ka poora layer DDD mein anti-corruption layer kehlata hai.
:::

::: card
@q Decorator pattern kya hai, aur inheritance se behtar kyun?
@a Object ko wrap karke runtime pe nayi responsibility jodna; decorator wahi interface implement karta hai aur andar wahi interface rakhta hai (IS-A + HAS-A), isliye layers stack hoti hain. Inheritance mein har combination ki class banani padti (3 features = 7 classes, order fixed, ek concrete parent se bandhi). Decorator mein 3 classes, koi bhi combo aur order, interface ki har implementation pe, aur fragile base class problem nahi.
:::

::: card
@q java.io mein Decorator kaise dikhta hai?
@a `InputStream` component hai, `FileInputStream`/`ByteArrayInputStream` concrete components, `FilterInputStream` abstract decorator (andar `protected volatile InputStream in`). `BufferedInputStream`, `DataInputStream`, `GZIPInputStream` ek ek feature jodte hain, jaise `new DataInputStream(new BufferedInputStream(new FileInputStream(f)))`. Sirf bahar wala close karo; wo flush karke andar close forward karta hai.
:::

::: card
@q `new BufferedReader(new InputStreamReader(System.in))` mein kaunse patterns hain?
@a Do. `InputStreamReader` adapter hai: `InputStream` (bytes) ko `Reader` (chars) interface mein badalta hai, charset decode karke. `BufferedReader` decorator hai: `Reader` hi rehta hai, upar se buffering aur `readLine()`/`lines()` jodta hai. Interface badla toh adapter, same raha aur feature juda toh decorator.
:::

::: card
@q `Collections.unmodifiableList` aur `synchronizedList` kis pattern ke examples hain? Dhyan kya rakhna hai?
@a Decorator (ya protection proxy bhi keh sakte ho): interface `List` hi rehta hai, behaviour judta hai: writes reject, ya har method `synchronized (mutex)` mein. Dono **views** hain, copy nahi: andar ki list badli toh dikhega. `synchronizedList` pe iteration kai calls ka sequence hai, toh iterate karte waqt khud `synchronized (list)` lena padta hai. `checkedList` runtime type check jodta hai.
:::

::: card
@q Decorators ka order kyun matter karta hai? Example do.
@a Har layer apne andar wali poori chain ko wrap karti hai. `Logging(Caching(remote))` har request log karta hai; `Caching(Logging(remote))` sirf cache misses. Retry cache ke andar ho toh sirf successful values cache hoti hain. Cache auth check ke bahar ho toh cached data bina permission check ke mil sakta hai. Order design decision hai; chain ek factory/config method mein assemble karo.
:::

::: card
@q Decorator ke common pitfalls?
@a (1) Interface mein naya `default` method aaya aur decorator ne override nahi kiya, toh default decorator pe chalta hai aur inner ka optimized version skip (JDK wrappers isi liye defaults bhi override karte hain). (2) Identity: decorated object `==` original nahi, `instanceof ConcreteClass` false. (3) Inner object ke self-calls decorator se nahi guzarte. (4) Galat stacking order. (5) Stateful decorators (cache, counters) thread-safe hone chahiye.
:::

::: card
@q Proxy pattern kya hai? Types batao.
@a Real object ki jagah ek stand-in jo same interface se access control kare. Virtual (mehenga object lazily banao: Hibernate lazy entity), protection (permission check: `@PreAuthorize`), remote (local call ko network call banao: Feign, gRPC stubs), caching (`@Cacheable`), aur logging/smart reference (`@Transactional`, metrics). Proxy aksar real object ki lifecycle bhi sambhalta hai aur client ko pata nahi hota.
:::

::: card
@q Thread-safe virtual proxy kaise likhoge?
@a Real object ka field `volatile`, aur double-checked locking: pehle bina lock ke padho, null ho toh `synchronized` block mein dobara check karke factory se banao. `volatile` ke bina doosra thread aadha-bana object dekh sakta hai. Simpler options: `synchronized` getter (har call pe lock), ya static singleton ho toh holder class idiom. Factory `Supplier` se lo taaki proxy real class se hardcode na ho.
:::

::: card
@q JDK dynamic proxy kaise kaam karta hai? Limitations?
@a `Proxy.newProxyInstance(classLoader, interfaces, handler)` runtime pe ek class banata hai jo `Proxy` extend karke diye gaye interfaces implement karti hai; har method call `InvocationHandler.invoke(proxy, method, args)` pe jaati hai. Limitations: sirf interfaces (concrete class ka proxy nahi, uske liye CGLIB/ByteBuddy subclassing), proxy concrete class ka `instanceof` nahi, `equals`/`hashCode`/`toString` bhi handler mein aate hain, aur reflection ka thoda overhead.
:::

::: card
@q Dynamic proxy handler mein `method.invoke` ke exceptions ka kya karna chahiye?
@a `method.invoke` target ka exception `InvocationTargetException` mein lapet deta hai. Wahi throw kiya toh, kyunki wo interface method ke `throws` mein nahi, proxy use `UndeclaredThrowableException` mein lapet deta hai aur caller ke specific catch blocks miss ho jaate hain. Sahi: `catch (InvocationTargetException e) { throw e.getCause(); }`.
:::

::: card
@q Spring AOP proxy kaise banata hai? JDK vs CGLIB?
@a Bean ke aage proxy banake container mein wahi inject karta hai; proxy advice (transaction, cache, security, async) chalake real bean call karta hai. JDK proxy bean ke interfaces implement karta hai; CGLIB bean class ki subclass banata hai. Spring Boot ka default CGLIB hai (`spring.aop.proxy-target-class=true`), isliye `final` class pe proxy nahi banta, aur `final`/`private` methods pe advice nahi lagti.
:::

::: card
@q Self-invocation problem kya hai? Fix?
@a Proxy sirf wahi calls pakadta hai jo proxy ke through aayein. Bean ke andar `this.method()` seedha target pe chalta hai, toh us method ka `@Transactional`, `@Cacheable`, `@Async` chupchaap ignore. Fix: method alag bean mein le jao (best), self-proxy inject karo (`@Lazy` ya `ObjectProvider`), `exposeProxy = true` + `AopContext.currentProxy()`, ya AspectJ weaving.
:::

::: card
@q Hibernate lazy loading mein proxy kahan hai, aur kya problems aati hain?
@a `getReferenceById()` aur LAZY `@ManyToOne` real entity ki jagah runtime-generated subclass (virtual proxy) dete hain, jo pehli real data access pe SELECT chalata hai. Problems: session band hone ke baad access pe `LazyInitializationException`; `getClass()` based `equals` fail aur proxy ke fields khaali (getters use karo); loop mein proxies initialize = N+1 queries.
:::

::: card
@q Decorator vs Proxy, aur Adapter vs Facade?
@a Decorator aur Proxy dono same interface rakhte hain: decorator behaviour jodta hai, client compose karta hai aur layers stack hoti hain; proxy access control karta hai (lazy, permission, remote, cache), aksar framework banata hai aur real object ki lifecycle sambhal sakta hai. Adapter aur Facade dono interface badalte hain: adapter ek object ko existing interface mein fit karta hai, facade kai objects wale subsystem ko ek naye simple interface ke peeche rakhta hai (SLF4J, `OrderFacade`).
:::

::: quiz
@q `new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))` mein `InputStreamReader` aur `BufferedReader` kaunse patterns hain?
@options
- Dono decorators
- `InputStreamReader` adapter, `BufferedReader` decorator
- `InputStreamReader` proxy, `BufferedReader` adapter
- Dono adapters
@answer 2
@explain `InputStreamReader` interface badalta hai: `InputStream` (bytes) andar, `Reader` (chars) bahar, isliye adapter. `BufferedReader` `Reader` ko wrap karke `Reader` hi rehta hai aur buffering + `readLine()` jodta hai, isliye decorator.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class QAsList {
    public static void main(String[] args) {
        Integer[] boxed = {1, 2, 3};
        int[] primitive = {1, 2, 3};
        System.out.println(Arrays.asList(boxed).size() + " " + Arrays.asList(primitive).size());
    }
}
```
@options
- 3 3
- 3 1
- 1 1
- Compile error
@answer 2
@explain `asList(T... a)` mein `T` reference type hona chahiye. `Integer[]` seedha `T[]` ban jaata hai (size 3), par `int[]` khud ek object hai, toh wo ek akela element ban jaata hai: `List<int[]>` size 1.
:::

::: quiz
@q Vendor ki SDK class `final` hai aur tumhe use apne `PaymentGateway` interface ke peeche rakhna hai. Kaunsa approach chalega?
@options
- Class adapter: `extends VendorClient implements PaymentGateway`
- Object adapter: `implements PaymentGateway`, andar `VendorClient` field
- Dono chalenge
- Koi nahi; final class adapt nahi ho sakti
@answer 2
@explain `final` class extend nahi hoti, toh class adapter compile error deta hai ("cannot inherit from final"). Object adapter composition use karta hai, use sirf ek instance chahiye. Isliye Java mein object adapter default hai.
:::

::: quiz
@q `PriceSource p = new Logging(new Caching(new Remote()));` pe `p.priceOf("pen")` 3 baar call hota hai. Kitni log lines aur kitni remote calls?
@options
- 1 log, 1 remote call
- 3 log, 1 remote call
- 3 log, 3 remote calls
- 1 log, 3 remote calls
@answer 2
@explain Logging sabse bahar hai, toh har call pehle wahan se guzarti hai: 3 log lines. Caching uske andar hai, toh sirf pehli call remote tak gayi, baaki 2 cache se aayi. Order ulta (`Caching(Logging(remote))`) hota toh 1 log line hoti.
:::

::: quiz
@q JDK dynamic proxy (`java.lang.reflect.Proxy`) ki sabse badi requirement kya hai?
@options
- Target class `final` na ho
- Target kam se kam ek interface implement kare, aur proxy usi interface ke type se use ho
- Target ke saare methods `public` aur `synchronized` hon
- Target `Serializable` ho
@answer 2
@explain JDK proxy runtime pe ek class banata hai jo `Proxy` extend karti hai aur diye gaye interfaces implement karti hai. Concrete class ka proxy ye nahi bana sakta; uske liye subclass banane wali library (CGLIB, ByteBuddy) chahiye, jaisa Spring Boot default mein karta hai.
:::

::: quiz
@q Spring bean `OrderService` ke `placeAll()` (no annotation) se andar `this.place(item)` call hota hai, aur `place()` pe `@Transactional(propagation = REQUIRES_NEW)` hai. Controller `placeAll()` call karta hai. Kya hoga?
@options
- Har `place()` call ko naya transaction milega
- `place()` ka `@Transactional` ignore hoga, koi naya transaction nahi banega
- Startup pe `BeanCreationException`
- Runtime pe `IllegalTransactionStateException`
@answer 2
@explain `this.place()` target object pe seedha call hai, proxy beech mein nahi, toh transaction advice chalti hi nahi. Ye self-invocation pitfall hai. Fix: `place()` ko alag bean mein le jao, ya self-proxy inject karke `self.place()` call karo.
:::

::: quiz
@q InvocationHandler mein `return method.invoke(target, args);` likha, bina try/catch ke. Target ne `IllegalStateException` phenka. Caller ko kya milega?
@options
- `IllegalStateException`
- `InvocationTargetException`
- `UndeclaredThrowableException` (cause: `InvocationTargetException`)
- Kuch nahi, exception nigal liya jaayega
@answer 3
@explain `method.invoke` original exception ko checked `InvocationTargetException` mein lapet deta hai. Interface method use declare nahi karta, toh proxy use `UndeclaredThrowableException` mein lapet deta hai. Isliye handler mein `catch (InvocationTargetException e) { throw e.getCause(); }` likhte hain.
:::

::: quiz
@q Inme se kaunsa pattern client ko milne wala **interface badal** deta hai?
@options
- Decorator
- Proxy
- Adapter
- Teeno mein se koi nahi
@answer 3
@explain Adapter ka kaam hi interface convert karna hai: andar adaptee ka interface, bahar target ka. Decorator aur proxy wahi interface dete hain jo wrapped object ka hai, isliye client ko farak nahi padta (aur decorators stack ho paate hain).
:::

::: quiz
@q Hibernate mein `bookRepository.getReferenceById(42L)` turant kya deta hai?
@options
- Database se loaded `Book` object
- `Optional<Book>`
- `Book` ki runtime-generated subclass ka proxy, jo pehli real data access pe load hota hai
- `null` jab tak transaction commit na ho
@answer 3
@explain Ye virtual proxy hai: abhi sirf id hai, SELECT tab chalti hai jab real data (jaise `getTitle()`) maanga jaaye. Session band hone ke baad access kiya toh `LazyInitializationException`, aur `getClass()` real `Book.class` nahi hota.
:::
