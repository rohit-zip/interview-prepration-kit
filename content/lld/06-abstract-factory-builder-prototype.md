# Creational II: Abstract Factory, Builder, Prototype

[Singleton aur Factory Method](#/topic/lld-05) ne do sawaal solve kiye: "poori app mein ek hi instance kaise rakhein" aur "kaunsi concrete class banegi, ye decision ek jagah kaise rakhein". Is chapter ke teen creational patterns object creation ke teen aur dard solve karte hain:

- **Abstract Factory**: ek saath use hone wale objects ki poori **family** consistent banana (Razorpay ka charge client + refund client + webhook verifier, kabhi Stripe ke saath mix nahi).
- **Builder**: bahut saare optional fields wala object padhne layak tarike se banana, aur `build()` pe validate karke **immutable** object dena.
- **Prototype**: naya object scratch se banane ki jagah ek **pre-configured object ko copy** karna.

Teeno ke liye same structure: intent → problem (code jo dukhta hai) → structure → runnable Java → JDK/Spring examples → kab use karein → pitfalls → machine-coding round. Interview mein asli sawaal pattern ka naam nahi hota, ye hota hai: "ye pattern yahan kyun, aur iska cost kya hai?"

::: note
Pattern "lagana" goal nahi hai. Machine-coding round mein 60–90 minute hote hain ([approach](#/topic/lld-04)). Pattern tab lo jab problem ka dard saamne ho, aur interviewer ko ek line mein bolo kyun liya.
:::

## Abstract Factory

### Intent

**Related objects ki poori family ek interface ke through banao, concrete classes bataye bina, taaki ek family ke objects hamesha saath use hon.**

### Problem: family ka decision bikhra hua

Maan lo tumhari app do payment gateways support karti hai, Razorpay aur Stripe. Har gateway ke teen objects chahiye: payment charge karne wala client, refund client, aur webhook ka signature verify karne wala verifier. Ye teeno **ek hi provider ke** hone chahiye. Razorpay ka payment id Stripe ke refund API ko samajh nahi aayega, aur Razorpay ka webhook Stripe ke secret se verify nahi hoga.

Bina pattern ke code aksar aisa dikhta hai:

```java
public class PaymentsBefore {
    interface ChargeClient { String charge(String orderId, long paise); }
    interface RefundClient { String refund(String paymentId); }

    static final class RazorpayCharges implements ChargeClient {
        public String charge(String orderId, long paise) { return "rzp_pay_" + orderId; }
    }
    static final class StripeCharges implements ChargeClient {
        public String charge(String orderId, long paise) { return "pi_" + orderId; }
    }
    static final class RazorpayRefunds implements RefundClient {
        public String refund(String paymentId) {
            if (!paymentId.startsWith("rzp_pay_")) throw new IllegalArgumentException("Razorpay: unknown payment " + paymentId);
            return "rzp_rfnd_" + paymentId.substring(8);
        }
    }
    static final class StripeRefunds implements RefundClient {
        public String refund(String paymentId) {
            if (!paymentId.startsWith("pi_")) throw new IllegalArgumentException("Stripe: unknown payment " + paymentId);
            return "re_" + paymentId.substring(3);
        }
    }

    // CheckoutService.java
    static ChargeClient chargeClient(String provider) {
        return provider.equals("razorpay") ? new RazorpayCharges() : new StripeCharges();
    }

    // RefundService.java: another developer's copy of the same decision
    static RefundClient refundClient(String provider) {
        return provider.equals("RAZORPAY") ? new RazorpayRefunds() : new StripeRefunds();   // compares with an enum name
    }

    public static void main(String[] args) {
        String provider = "razorpay";                               // from application.yml
        String paymentId = chargeClient(provider).charge("order42", 49_900);
        System.out.println("charged: " + paymentId);
        try {
            refundClient(provider).refund(paymentId);
        } catch (IllegalArgumentException e) {
            System.out.println("refund failed: " + e.getMessage());
        }
        // charged: rzp_pay_order42
        // refund failed: Stripe: unknown payment rzp_pay_order42
    }
}
```

Dono methods ne "kaunsa provider" ka decision **alag alag** liya, aur dono ki condition alag nikli. Result: charge Razorpay se, refund Stripe se. Compiler khush, production mein refund fail. Teen problems:

1. Family ka decision har us jagah duplicate hai jahan object banta hai. Ek jagah bhi condition alag hui toh families mix.
2. Naya provider (PayU) aaya toh har aisa `if/else` dhoondh ke badlo.
3. Services concrete classes (`RazorpayRefunds`) jaanti hain, toh test mein fake lagana bhi mushkil.

### Structure

```mermaid
classDiagram
    class PaymentProvider {
        <<interface>>
        +charges() ChargeClient
        +refunds() RefundClient
        +webhooks() WebhookVerifier
    }
    class ChargeClient
    <<interface>> ChargeClient
    class RefundClient
    <<interface>> RefundClient
    PaymentProvider <|.. RazorpayProvider
    PaymentProvider <|.. StripeProvider
    ChargeClient <|.. RazorpayCharges
    ChargeClient <|.. StripeCharges
    RefundClient <|.. RazorpayRefunds
    RefundClient <|.. StripeRefunds
    RazorpayProvider ..> RazorpayCharges : creates
    RazorpayProvider ..> RazorpayRefunds : creates
    StripeProvider ..> StripeCharges : creates
    StripeProvider ..> StripeRefunds : creates
    PaymentService --> PaymentProvider
```

Roles: **AbstractFactory** (`PaymentProvider`: har product ke liye ek create method), **ConcreteFactory** (`RazorpayProvider`, `StripeProvider`: ek factory = ek family), **AbstractProduct** (`ChargeClient`, `RefundClient`, `WebhookVerifier`), **ConcreteProduct** (`RazorpayCharges` waghera) aur **Client** (`PaymentService`) jo sirf interfaces jaanta hai. Diagram chhota rakhne ke liye `WebhookVerifier` ke products chhod diye hain; shape wahi hai.

### Java implementation

```java
import java.util.*;

public class AbstractFactoryDemo {
    // ---------- abstract products: one interface per kind of object ----------
    interface ChargeClient    { String charge(String orderId, long paise); }
    interface RefundClient    { String refund(String paymentId); }
    interface WebhookVerifier { boolean verify(String payload, String signature); }

    // ---------- the abstract factory: one creation method per product ----------
    interface PaymentProvider {
        ChargeClient charges();
        RefundClient refunds();
        WebhookVerifier webhooks();
    }

    // ---------- family 1: Razorpay ----------
    static final class RazorpayCharges implements ChargeClient {
        public String charge(String orderId, long paise) { return "rzp_pay_" + orderId; }   // real code: HTTP call
    }
    static final class RazorpayRefunds implements RefundClient {
        public String refund(String paymentId) { return "rzp_rfnd_" + stripPrefix(paymentId, "rzp_pay_", "Razorpay"); }
    }
    static final class RazorpayWebhooks implements WebhookVerifier {
        private final String secret;
        RazorpayWebhooks(String secret) { this.secret = secret; }
        public boolean verify(String payload, String signature) { return signature.equals(sign(payload, secret)); }
    }
    static final class RazorpayProvider implements PaymentProvider {
        private final String secret;
        RazorpayProvider(String secret) { this.secret = Objects.requireNonNull(secret, "razorpay secret"); }
        @Override public ChargeClient charges()       { return new RazorpayCharges(); }
        @Override public RefundClient refunds()       { return new RazorpayRefunds(); }
        @Override public WebhookVerifier webhooks()   { return new RazorpayWebhooks(secret); }
    }

    // ---------- family 2: Stripe ----------
    static final class StripeCharges implements ChargeClient {
        public String charge(String orderId, long paise) { return "pi_" + orderId; }
    }
    static final class StripeRefunds implements RefundClient {
        public String refund(String paymentId) { return "re_" + stripPrefix(paymentId, "pi_", "Stripe"); }
    }
    static final class StripeWebhooks implements WebhookVerifier {
        private final String secret;
        StripeWebhooks(String secret) { this.secret = secret; }
        public boolean verify(String payload, String signature) { return signature.equals(sign(payload, secret)); }
    }
    static final class StripeProvider implements PaymentProvider {
        private final String secret;
        StripeProvider(String secret) { this.secret = Objects.requireNonNull(secret, "stripe secret"); }
        @Override public ChargeClient charges()       { return new StripeCharges(); }
        @Override public RefundClient refunds()       { return new StripeRefunds(); }
        @Override public WebhookVerifier webhooks()   { return new StripeWebhooks(secret); }
    }

    // ---------- client: knows only the interfaces ----------
    static final class PaymentService {
        private final ChargeClient charges;
        private final RefundClient refunds;
        private final WebhookVerifier webhooks;

        PaymentService(PaymentProvider provider) {                  // all three come from ONE family
            this.charges = provider.charges();
            this.refunds = provider.refunds();
            this.webhooks = provider.webhooks();
        }

        String pay(String orderId, long paise)       { return charges.charge(orderId, paise); }
        String refund(String paymentId)              { return refunds.refund(paymentId); }
        boolean onWebhook(String body, String sig)   { return webhooks.verify(body, sig); }
    }

    // ---------- the only place that names concrete families (composition root) ----------
    static PaymentProvider providerFor(String name, Map<String, String> secrets) {
        return switch (name) {
            case "razorpay" -> new RazorpayProvider(secrets.get("razorpay"));
            case "stripe"   -> new StripeProvider(secrets.get("stripe"));
            default -> throw new IllegalArgumentException("unknown payment provider: " + name);
        };
    }

    static String stripPrefix(String id, String prefix, String who) {
        if (!id.startsWith(prefix)) throw new IllegalArgumentException(who + ": unknown payment " + id);
        return id.substring(prefix.length());
    }

    static String sign(String payload, String secret) {               // stand-in for HMAC-SHA256
        return Integer.toHexString((secret + ":" + payload).hashCode());
    }

    public static void main(String[] args) {
        Map<String, String> secrets = Map.of("razorpay", "rzp-secret", "stripe", "whsec-demo");
        String body = "{\"event\":\"refund.processed\"}";
        for (String name : List.of("razorpay", "stripe")) {
            PaymentService payments = new PaymentService(providerFor(name, secrets));
            String paymentId = payments.pay("order42", 49_900);
            String refundId = payments.refund(paymentId);
            boolean ok = payments.onWebhook(body, sign(body, secrets.get(name)));
            System.out.println(name + ": " + paymentId + " -> " + refundId + ", webhook ok=" + ok);
        }
    }
}
```

Output:

```text
razorpay: rzp_pay_order42 -> rzp_rfnd_order42, webhook ok=true
stripe: pi_order42 -> re_order42, webhook ok=true
```

Kya badla:

- `PaymentService` ko ek hi object milta hai (`PaymentProvider`), aur teeno clients usi se aate hain. Ab mix karna galti se possible nahi; koi jaan-boojh ke do factories na mila de.
- Concrete class ke naam sirf `providerFor` mein hain. Ise **composition root** kehte hain: app start pe ek baar decide hota hai, baaki code interfaces pe chalta hai. Spring mein ye kaam DI container karta hai (neeche dekhenge).
- Concrete factories stateless hain (sirf config rakhti hain), toh ek family ki ek factory poori app share kar sakti hai. GoF book bhi kehti hai ki concrete factory aksar singleton hoti hai.

### Factory Method se farak

[lld-05](#/topic/lld-05) ka Factory Method aur Abstract Factory naam se milte hain, par shape alag hai:

| | Factory Method | Abstract Factory |
|---|---|---|
| Kitne products | Ek product, ek method | Related products ki family, kai methods |
| Mechanism | **Inheritance**: subclass method override karke decide karti hai | **Object composition**: client ko factory object diya jaata hai |
| Variation kaise badle | Doosri subclass use karo | Runtime pe doosra factory object pass karo |
| Typical shape | Creator class mein `abstract Notification create()` | `interface PaymentProvider { charges(); refunds(); webhooks(); }` |

Dono ka rishta bhi hai: abstract factory ke methods (`charges()`, `refunds()`) khud aksar factory methods hi hote hain. Interview line: "Factory Method ek product ka creation subclass ko deta hai. Abstract Factory ek object hai jo poori family banata hai; family badalni ho toh object badal do."

### Nayi family vs naya product type

Abstract Factory ka trade-off do axes pe hai:

- **Nayi family** (PayU aa gaya): ek nayi `PayuProvider` aur uske products. `PaymentService` aur baaki code untouched. Open/Closed ke hisaab se perfect.
- **Naya product type** (ab har provider ko `PayoutClient` bhi chahiye): `PaymentProvider` interface mein naya method, aur **har** concrete factory badlo. Is axis pe pattern mehenga hai.

Matlab pattern tab fit hai jab families badhengi par product list stable rahegi. Agar naya product sirf kuch providers support karte hain, toh `default` method se `UnsupportedOperationException` mat phenko (caller ko surprise, Liskov toota). Us capability ka alag chhota interface banao (`PayoutCapable`) jo sirf supporting providers implement karein. Ye Interface Segregation hai ([SOLID](#/topic/lld-02)).

### Real examples: JDK aur Spring

- **`javax.xml.parsers.DocumentBuilderFactory`**: abstract class. `DocumentBuilderFactory.newInstance()` JAXP lookup mechanism (system property, config file, `ServiceLoader`, phir JDK ka built-in default) se concrete factory chunta hai. Stock JDK 25 pe ye `com.sun.org.apache.xerces.internal.jaxp.DocumentBuilderFactoryImpl` nikalta hai, par tumhara code sirf abstract types dekhta hai. `TransformerFactory` aur `XPathFactory` same style ke hain.
- **`org.w3c.dom.Document`** khud ek abstract factory hai: `createElement`, `createTextNode`, `createComment`, `createAttribute` us implementation ki node family banate hain. Aur family mix karo toh DOM khud rokta hai:

```java
import javax.xml.parsers.*;
import org.w3c.dom.*;

public class DomFamilies {
    public static void main(String[] args) throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();   // concrete factory picked at runtime
        System.out.println(factory.getClass().getName());

        DocumentBuilder builder = factory.newDocumentBuilder();
        Document invoice = builder.newDocument();
        Document receipt = builder.newDocument();

        Element line = receipt.createElement("line");                          // a product of the 'receipt' factory
        try {
            invoice.appendChild(line);
        } catch (DOMException e) {
            System.out.println(e.getMessage());
        }
        invoice.appendChild(invoice.adoptNode(line));                           // move it into the right family first
        System.out.println(invoice.getDocumentElement().getTagName());
    }
}
```

```text
com.sun.org.apache.xerces.internal.jaxp.DocumentBuilderFactoryImpl
WRONG_DOCUMENT_ERR: A node is used in a different document than the one that created it.
line
```

- **`java.sql.Connection`**: `createStatement()`, `prepareStatement()`, `prepareCall()`, `createBlob()`, `createClob()`, `createArrayOf()`. Har JDBC driver apni family deta hai (MySQL ka connection MySQL ke statements banata hai), aur tumhara code sirf `java.sql` interfaces jaanta hai.
- **`java.nio.file.FileSystem`**: `getPath()`, `getPathMatcher()`, `newWatchService()`. Default filesystem aur zip filesystem (`FileSystems.newFileSystem(zipPath)`) alag families hain. Default `Path` pe zip wala `Path` `resolve` karo toh `ProviderMismatchException`.
- **Spring**: Spring apps mein Abstract Factory aksar haath se likhna nahi padta, kyunki DI container hi factory hai. Ek family = ek `@Configuration` class jo related beans saath banati hai, aur poori family ek property se on/off hoti hai:

```java nocheck
@Configuration
@ConditionalOnProperty(name = "payments.provider", havingValue = "razorpay")
class RazorpayConfig {                                    // one family = one configuration class
    @Bean ChargeClient charges()                          { return new RazorpayCharges(); }
    @Bean RefundClient refunds()                          { return new RazorpayRefunds(); }
    @Bean WebhookVerifier webhooks(RazorpayProps props)   { return new RazorpayWebhooks(props.secret()); }
}
// StripeConfig: same three beans, havingValue = "stripe". Services just inject ChargeClient, RefundClient...
```

Ek property, ek decision, teeno beans consistent. Idea wahi hai, bas wiring framework ke haath mein. `@Profile("razorpay")` se bhi yahi hota hai.

### Kab use karein, kab nahi

Use karo jab:

- Do ya zyada families hain (payment providers, UI themes, cloud providers, OS/platform) aur ek family ke objects **saath hi** chalne chahiye.
- Family config ya runtime pe ek baar chuni jaati hai, aur client ko concrete classes se door rakhna hai.
- Tests mein poori family ek fake se badalni hai (`FakePaymentProvider` jo teeno in-memory fakes de).

Mat use karo jab:

- Sirf ek product type hai. Wo Factory Method ya simple static factory hai.
- Sirf ek family hai aur doosri ka koi plan nahi. Interface + factory bas ceremony hai (YAGNI).
- Product types baar baar badalte hain. Har baar saari factories touch hongi.

### Pitfalls

- **Interface bloat**: factory mein 10 create methods, aur har naye product pe har family badlo.
- **"Kuch bhi do" factory**: `<T> T create(Class<T> type)` type safety aur family guarantee dono kho deta hai. Ye factory nahi, service locator ban gaya.
- **Family-specific types leak**: `charges()` ne `RazorpayOrder` return kiya, toh client phir Razorpay se bandh gaya.
- **Decision phir bikhar gaya**: factory bana di, par teen services mein alag alag `new RazorpayProvider()` likh diya. Family ka selection ek hi jagah (composition root ya config) hona chahiye.
- **Stateful products share karna**: factory ek hi product instance baar baar de aur usme per-request state ho, toh thread-safety ka sawaal khada hota hai. Products stateless rakho, ya har call pe naya do.

### Machine-coding round mein

Seedha "Abstract Factory implement karo" kam poocha jaata hai. Ye requirement ke andar chhupa hota hai:

- "Payments ke liye do gateways, kal teesra bhi" → `PaymentProvider` family (charge, refund, status).
- "Notifications: ek region mein SMS vendor A + email vendor B, doosre region mein dono alag" → region-wise `NotificationFactory`.
- "Do UI themes" ya "storage: local disk vs S3" → same shape.

Practical tarika: interfaces aur ek family poori implement karo, doosri family stub ya fake rakho, aur interviewer ko bolo "naya provider = ek nayi class, service untouched". Demo mein fake family pass karke dikha do. Yahi extensibility ka signal hai jo [lld-01](#/topic/lld-01) ke rubric mein tha.

## Builder

### Intent

**Complex object ko step by step, naam wale methods se banao, aur `build()` pe ek hi baar validate karke immutable object do.**

### Problem: telescoping constructors aur JavaBeans setters

Food delivery ka order lo. Customer aur restaurant required, items required (kam se kam ek), baaki optional: payment mode, contactless delivery, coupon, tip. Do purane raaste hain, aur dono dukhte hain:

```java
import java.util.*;

public class BuilderBefore {
    // Telescoping constructors: every optional field adds one more constructor
    static final class FoodOrder {
        final String customerId, restaurantId;
        final List<String> items;
        final String coupon;
        final boolean contactless;
        final long tipPaise;

        FoodOrder(String customerId, String restaurantId, List<String> items) {
            this(customerId, restaurantId, items, null);
        }
        FoodOrder(String customerId, String restaurantId, List<String> items, String coupon) {
            this(customerId, restaurantId, items, coupon, false);
        }
        FoodOrder(String customerId, String restaurantId, List<String> items, String coupon, boolean contactless) {
            this(customerId, restaurantId, items, coupon, contactless, 0);
        }
        FoodOrder(String customerId, String restaurantId, List<String> items, String coupon,
                  boolean contactless, long tipPaise) {
            this.customerId = customerId;
            this.restaurantId = restaurantId;
            this.items = items;
            this.coupon = coupon;
            this.contactless = contactless;
            this.tipPaise = tipPaise;
        }
    }

    // JavaBeans: a no-arg constructor plus a setter for every field
    static final class FoodOrderBean {
        private String customerId, restaurantId;
        private List<String> items;
        public void setCustomerId(String v)   { customerId = v; }
        public void setRestaurantId(String v) { restaurantId = v; }
        public void setItems(List<String> v)  { items = v; }
        @Override public String toString() {
            return "customer=" + customerId + " restaurant=" + restaurantId + " items=" + items;
        }
    }

    public static void main(String[] args) {
        // What are null, true and 2000? And the two ids are swapped: it still compiles
        FoodOrder o = new FoodOrder("rest-9", "cust-1", List.of("biryani"), null, true, 2000);
        System.out.println("customer=" + o.customerId + " restaurant=" + o.restaurantId);

        FoodOrderBean bean = new FoodOrderBean();
        bean.setCustomerId("cust-1");
        // forgot setRestaurantId and setItems: nothing stops a half-built object from going out
        System.out.println(bean);
    }
}
```

```text
customer=rest-9 restaurant=cust-1
customer=cust-1 restaurant=null items=null
```

**Telescoping constructors**: har optional field pe ek aur constructor. Call site pe koi nahi bata sakta ki `true` kya hai aur `2000` kya; do `String` ids swap ho gaye aur compiler chup raha. Sirf tip set karni hai toh beech ke saare `null`/`false` bhi likho.

**JavaBeans** (no-arg constructor + setters) padhne mein achha hai, par:

- Object kai calls mein banta hai, toh beech mein **inconsistent state** mein rehta hai. Setter bhoole toh half-built object system mein chala gaya.
- Cross-field validation ("contactless sirf prepaid ke saath") ki koi ek jagah nahi.
- Setters hain toh object **immutable nahi** ho sakta. Threads ke beech share karna ya `HashMap` key banana risky ho jaata hai.

### Structure

```mermaid
classDiagram
    class FoodOrder {
        -String customerId
        -List~LineItem~ items
        -boolean contactless
        -FoodOrder(Builder b)
        +builder(customerId, restaurantId) Builder
    }
    class Builder {
        -List~LineItem~ items
        -PaymentMode paymentMode
        +item(name, qty) Builder
        +contactless(flag) Builder
        +tip(paise) Builder
        +build() FoodOrder
    }
    FoodOrder -- Builder : static nested
    Client ..> Builder : configures
    Builder ..> FoodOrder : build()
```

Product ka constructor `private` hai aur sirf `Builder` usse call karta hai. Har fluent method `this` (builder) return karta hai, isliye calls chain hoti hain. `build()` validate karke product banata hai.

### Java implementation: fluent builder, immutable product

```java
import java.util.*;

public class FoodOrderBuilderDemo {
    enum PaymentMode { PREPAID, CASH_ON_DELIVERY }

    record LineItem(String name, int qty) {
        LineItem {
            if (qty <= 0) throw new IllegalArgumentException("qty must be positive for " + name);
        }
    }

    static final class FoodOrder {
        // required
        private final String customerId;
        private final String restaurantId;
        private final List<LineItem> items;
        // optional
        private final PaymentMode paymentMode;
        private final boolean contactless;
        private final String coupon;                                   // null = no coupon
        private final long tipPaise;

        private FoodOrder(Builder b) {                                 // the only way in: through the builder
            this.customerId = b.customerId;
            this.restaurantId = b.restaurantId;
            this.items = List.copyOf(b.items);                         // snapshot: later builder changes cannot leak in
            this.paymentMode = b.paymentMode;
            this.contactless = b.contactless;
            this.coupon = b.coupon;
            this.tipPaise = b.tipPaise;
        }

        static Builder builder(String customerId, String restaurantId) {   // required fields up front
            return new Builder(customerId, restaurantId);
        }

        Optional<String> coupon() { return Optional.ofNullable(coupon); }

        @Override public String toString() {
            return customerId + "@" + restaurantId + " " + items + " " + paymentMode
                    + (contactless ? " contactless" : "") + " tip=" + tipPaise + " coupon=" + coupon().orElse("-");
        }

        static final class Builder {
            private final String customerId;
            private final String restaurantId;
            private final List<LineItem> items = new ArrayList<>();
            private PaymentMode paymentMode = PaymentMode.PREPAID;      // defaults live in one place
            private boolean contactless;
            private String coupon;
            private long tipPaise;

            private Builder(String customerId, String restaurantId) {
                this.customerId = requireText(customerId, "customerId");
                this.restaurantId = requireText(restaurantId, "restaurantId");
            }

            Builder item(String name, int qty)     { items.add(new LineItem(name, qty)); return this; }
            Builder paymentMode(PaymentMode mode)  { this.paymentMode = Objects.requireNonNull(mode); return this; }
            Builder contactless(boolean value)     { this.contactless = value; return this; }
            Builder coupon(String code)            { this.coupon = requireText(code, "coupon"); return this; }
            Builder tip(long paise)                { this.tipPaise = paise; return this; }

            FoodOrder build() {
                // cross-field rules: checked once, after every field is known
                if (items.isEmpty()) throw new IllegalStateException("order needs at least one item");
                if (tipPaise < 0) throw new IllegalStateException("tip cannot be negative");
                if (contactless && paymentMode == PaymentMode.CASH_ON_DELIVERY) {
                    throw new IllegalStateException("contactless delivery needs a prepaid order");
                }
                return new FoodOrder(this);
            }
        }
    }

    static String requireText(String s, String field) {
        if (s == null || s.isBlank()) throw new IllegalArgumentException(field + " is required");
        return s;
    }

    public static void main(String[] args) {
        FoodOrder order = FoodOrder.builder("cust-1", "rest-9")
                .item("biryani", 2)
                .item("raita", 1)
                .contactless(true)
                .tip(2_000)
                .build();
        System.out.println(order);

        try {
            FoodOrder.builder("cust-1", "rest-9")
                    .item("dosa", 1)
                    .contactless(true)
                    .paymentMode(PaymentMode.CASH_ON_DELIVERY)              // order of calls does not matter
                    .build();
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        try {
            FoodOrder.builder("cust-2", "rest-3").coupon("FEAST50").build();
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```text
cust-1@rest-9 [LineItem[name=biryani, qty=2], LineItem[name=raita, qty=1]] PREPAID contactless tip=2000 coupon=-
rejected: contactless delivery needs a prepaid order
rejected: order needs at least one item
```

Point by point:

- **Static nested class**: `Builder` ko `FoodOrder` ka instance nahi chahiye, wo toh abhi bana hi nahi (non-static inner class ko enclosing instance chahiye hota). Nested hone se builder `FoodOrder` ka `private` constructor call kar sakta hai, toh **builder ke bina object banane ka raasta hi nahi**.
- **Product immutable**: saare fields `private final`, koi setter nahi, `items` ki `List.copyOf` snapshot. Builder mutable hai, product nahi. Fields `final` hain, toh naya field jod ke constructor mein assign karna bhoole toh compile error milega.
- **Validation ki do layers**: single-field checks method mein turant fail karte hain (`coupon("")`, `qty = 0`). Cross-field rules sirf `build()` mein, kyunki tab saare fields pata hain aur call order matter nahi karta. Upar `contactless(true)` pehle aur `CASH_ON_DELIVERY` baad mein aaya, phir bhi pakda gaya.
- **Defaults aur naam**: `paymentMode = PREPAID` ek jagah, saare callers ke liye. `item("biryani", 2)` ek ek add karta hai, `items(List)` se zyada readable.

::: tip
`build()` ke baad builder reuse kar sakte ho? Agar product apni copy leta hai (`List.copyOf`), toh haan: same builder se doosra milta-julta order banana safe hai. Copy nahi li toh dono products ek hi list share karenge (Trap 1 dekho).
:::

### Required vs optional fields

Teen options, simple se strict:

1. **Required ko `builder(...)` ke parameters banao**, jaise upar `builder(customerId, restaurantId)`. 2–3 required fields tak best: compile time pe miss ho hi nahi sakte.
2. **`build()` mein check karo**: required fields zyada hon toh sab fluent methods se aayein, aur `build()` saaf message ke saath `IllegalStateException` de agar koi missing hai. Galti runtime pe pakdi jaati hai, par ek hi jagah.
3. **Step builder**: compiler khud required fields aur unka order enforce kare.

### Step builder (brief)

Har required step ek interface hai, aur har step sirf agla step return karta hai. Last step pe optional methods aur `build()`:

```java
public class StepBuilderDemo {
    record RideRequest(String riderId, String pickup, String drop, String vehicle, boolean shared) {}

    // One interface per mandatory step; each returns the next step
    interface RiderStep  { PickupStep rider(String riderId); }
    interface PickupStep { DropStep pickup(String location); }
    interface DropStep   { OptionsStep drop(String location); }
    interface OptionsStep {                                         // optional fields + build()
        OptionsStep vehicle(String type);
        OptionsStep shared(boolean value);
        RideRequest build();
    }

    static RiderStep rideRequest() { return new Steps(); }

    private static final class Steps implements RiderStep, PickupStep, DropStep, OptionsStep {
        private String riderId, pickup, drop, vehicle = "MINI";
        private boolean shared;

        public PickupStep rider(String id)       { this.riderId = id; return this; }
        public DropStep pickup(String location)  { this.pickup = location; return this; }
        public OptionsStep drop(String location) { this.drop = location; return this; }
        public OptionsStep vehicle(String type)  { this.vehicle = type; return this; }
        public OptionsStep shared(boolean value) { this.shared = value; return this; }
        public RideRequest build()               { return new RideRequest(riderId, pickup, drop, vehicle, shared); }
    }

    public static void main(String[] args) {
        RideRequest r = rideRequest().rider("u1").pickup("Koramangala").drop("Indiranagar").shared(true).build();
        System.out.println(r);
        // RideRequest[riderId=u1, pickup=Koramangala, drop=Indiranagar, vehicle=MINI, shared=true]
    }
}
```

`rideRequest().pickup("Koramangala")` likho toh compile hi nahi hoga, kyunki pehla step `RiderStep` hai aur usme `pickup` hai hi nahi:

```text
error: cannot find symbol
  symbol:   method pickup(String)
  location: interface RiderStep
```

Cost: har required field ka ek interface, aur order fixed. Public SDKs/libraries mein ye kaam ka hai jahan misuse mehenga padta hai. Machine-coding round mein normal builder + `build()` validation kaafi hai; step builder ka naam aur idea bata do, bas.

### Records ke saath builder

Records ([java-13](#/topic/java-13)) immutable value objects ke liye best hain, aur components kam hon toh `new Money(500)` hi kaafi hai. Components zyada aur zyaadatar optional hon (search filters), toh record ke andar nested builder rakho:

```java
import java.util.*;

public class RecordBuilderDemo {
    record ShowSearch(String city, String movie, Set<String> languages, Set<String> formats, int page, int size) {
        ShowSearch {                                                // runs for the builder AND for direct 'new' calls
            Objects.requireNonNull(city, "city");
            if (page < 0) throw new IllegalArgumentException("page must be >= 0");
            if (size < 1 || size > 50) throw new IllegalArgumentException("size must be 1..50, got " + size);
            languages = Set.copyOf(languages);                       // records are only shallowly immutable
            formats = Set.copyOf(formats);
        }

        static Builder builder(String city) { return new Builder(city); }

        ShowSearch withPage(int newPage) {                          // a small change: a new record ("wither")
            return new ShowSearch(city, movie, languages, formats, newPage, size);
        }

        static final class Builder {
            private final String city;
            private String movie;                                    // null = any movie
            private final Set<String> languages = new LinkedHashSet<>();
            private final Set<String> formats = new LinkedHashSet<>();
            private int page = 0, size = 20;

            private Builder(String city) { this.city = city; }
            Builder movie(String m)     { this.movie = m; return this; }
            Builder language(String l)  { languages.add(l); return this; }
            Builder format(String f)    { formats.add(f); return this; }
            Builder page(int p)         { this.page = p; return this; }
            Builder size(int s)         { this.size = s; return this; }
            ShowSearch build()          { return new ShowSearch(city, movie, languages, formats, page, size); }
        }
    }

    public static void main(String[] args) {
        ShowSearch q = ShowSearch.builder("Bengaluru").movie("Dune").language("Hindi").format("IMAX").build();
        System.out.println(q);
        System.out.println(q.withPage(1).page() + " " + q.page());
        try {
            new ShowSearch("Pune", null, Set.of(), Set.of(), 0, 500);   // bypassing the builder
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```text
ShowSearch[city=Bengaluru, movie=Dune, languages=[Hindi], formats=[IMAX], page=0, size=20]
1 0
rejected: size must be 1..50, got 500
```

Records ka ek rule yahan bahut matter karta hai: canonical constructor ko record se **kam accessible nahi** bana sakte. `private` compact constructor likho toh compile error aata hai (Trap 7). Matlab koi bhi builder bypass karke `new ShowSearch(...)` likh sakta hai. Isliye **validation aur defensive copies compact constructor mein, builder mein nahi**. Builder sirf convenience hai; guard constructor hai. Upar 500 size wala direct call isi wajah se pakda gaya. Ek-do field badalni hon toh `withPage()` jaisa "wither" method naya record de deta hai.

### Lombok `@Builder`

Spring codebases mein builder aksar Lombok se aata hai:

```java nocheck
import java.util.List;
import lombok.Builder;
import lombok.Getter;
import lombok.Singular;

@Getter
@Builder(toBuilder = true)
public class Coupon {
    private final String code;                       // "required"? Lombok does not enforce it
    private final long flatOffPaise;
    @Builder.Default
    private int maxUsesPerUser = 1;                  // without @Builder.Default the builder ignores "= 1"
    @Singular
    private final List<String> restaurantIds;        // restaurantId(x), restaurantIds(list), clearRestaurantIds()
}

// usage
Coupon c  = Coupon.builder().code("BIRYANI50").flatOffPaise(5_000).restaurantId("rest-9").build();
Coupon c2 = c.toBuilder().flatOffPaise(7_500).build();   // copy with one change
```

`@Builder` ek static `builder()` method, ek nested `CouponBuilder` class, aur (agar tumne koi constructor nahi likha) ek all-args constructor generate karta hai. `toBuilder = true` se `coupon.toBuilder()` milta hai, jo existing object ki values se builder bhar deta hai. `@Singular` collection ke liye ek-ek add karne wala method deta hai aur `build()` pe unmodifiable list banata hai. Lombok 1.18.48 pe ye traps confirm hote hain:

- **Field initializer ignore**: `private List<String> tags = new ArrayList<>();` builder se banao toh `tags` `null` milega. Lombok compile pe warning deta hai: "@Builder will ignore the initializing expression entirely. If you want the initializing expression to serve as default, add @Builder.Default." Default chahiye toh `@Builder.Default`.
- **Required ka koi concept nahi**: `Coupon.builder().build()` chal jaata hai aur `code = null`. Validation chahiye toh constructor khud likho, usme checks daalo, aur `@Builder` us constructor pe lagao.
- **JPA entity pe `@Builder` + `@NoArgsConstructor`**: compile error ("constructor Entity in class Entity cannot be applied to given types"), kyunki ab Lombok all-args constructor nahi banata. Saath mein `@AllArgsConstructor` lagana padta hai.
- **`@Data` + `@Builder`**: setters bhi aa gaye, toh immutability gayi. Builder ka aadha fayda khatam.

Inheritance ke liye plain `@Builder` parent ke fields builder mein nahi laata. Lombok ka `@SuperBuilder` iske liye hai.

### Real examples: JDK, Spring, libraries

| API | Kya banata hai | Note |
|---|---|---|
| `StringBuilder` | `String` | Builder mutable, product immutable. Thread-safe nahi; `StringBuffer` purana synchronized version |
| `HttpRequest.newBuilder()` (`java.net.http`) | Immutable `HttpRequest` | `.uri()`, `.header()`, `.timeout()`, `.GET()`, `.build()`. URI ke bina `build()` → `IllegalStateException: uri is null` |
| `HttpClient.newBuilder()` | `HttpClient` | Connect timeout, redirect policy, executor |
| `Stream.builder()` | `Stream` | `build()` ke baad `add()` → `IllegalStateException` (Trap 3) |
| `Locale.Builder` | `Locale` | Har setter turant validate karta hai: `setLanguage("hindi123")` → `IllformedLocaleException` |
| `Thread.ofVirtual()` / `Thread.ofPlatform()` | `Thread` | `Thread.Builder` (Java 21+): `.name("worker-", 0).start(task)` |
| `Calendar.Builder` | `Calendar` | Legacy API ke liye bhi builder |
| Spring | `ResponseEntity`, URIs, clients | `ResponseEntity.ok().header(...).body(x)`, `UriComponentsBuilder`, `RestClient.builder()`, `WebClient.builder()`, `MockMvcRequestBuilders.get(...)` |
| Libraries | Messages, requests | Protobuf (`newBuilder()`, `toBuilder()`), AWS SDK v2 (`S3Client.builder()`, `PutObjectRequest.builder()`), OkHttp `Request.Builder` |

Ek history note: original GoF Builder mein ek **Director** hota hai jo steps ka order chalata hai, aur alag ConcreteBuilders same steps se alag representations banate hain (GoF ka example: ek RTF document ko plain ASCII, TeX ya text widget mein convert karna). Java interviews mein "Builder" se matlab almost hamesha Joshua Bloch (Effective Java, Item 2) wala fluent builder hota hai, jisme director nahi hota. Interviewer GoF wala poochhe toh director ka role bata dena.

### Kab use karein, kab nahi

Use karo jab:

- 4+ parameters hain, khaaskar optional ya same type ke (do `String` ids, kai `boolean`).
- Immutable object chahiye aur cross-field validation hai.
- Object ek request/config/query represent karta hai jo log alag alag combinations mein banayenge.
- Tests mein readable test data chahiye (test data builders).

Mat use karo jab:

- 2–3 required fields hain. Constructor ya naam wala static factory (`Money.ofRupees(10)`) kaafi hai.
- Har entity pe aadatan Lombok `@Builder`. Builder tab, jab creation sach mein complex ho.
- Object waise bhi mutable hai aur builder sirf setters ki copy ban raha hai.

### Pitfalls

1. **`build()` mein validation nahi**: builder ne JavaBeans wali problem ko bas sundar bana diya.
2. **Builder ki mutable collection product ko de di**, copy nahi ki: product baad mein badal jaata hai (Trap 1).
3. **Cross-field validation setters mein**: result call order pe depend karta hai (Trap 2).
4. **Builder threads ke beech share kiya**: builder mutable hai aur thread-safe nahi. Share product karo, jo immutable hai.
5. **Maintenance cost**: naya field = product field + builder field + builder method + constructor assignment. Product fields `final` rakho, toh assignment bhoolna compile error dega.
6. **Inheritance**: parent/child builders ke liye generic self-type (`Builder<T extends Builder<T>>` + `self()`) lagta hai, jo jaldi complicated ho jaata hai. Composition prefer karo, ya Lombok ka `@SuperBuilder`.

### Machine-coding round mein

Machine-coding mein Builder sabse zyada use hone wala creational pattern hai:

- **Orders/bookings**: `Booking.builder(user, show).seats(...).coupon(...).build()` (BookMyShow, food delivery, hotel booking).
- **Search/filter queries**: city, language, price range, rating, sort, page.
- **Config objects**: rate limiter (`capacity`, `refillPerSecond`, algorithm), cache (`maxSize`, eviction policy), retry policy.
- **Demo data**: `main` mein 10 objects jaldi aur readable banana.

Rule of thumb: 1–2 central objects pe builder lagao, har class pe nahi. Pehle constructor se kaam chalao; params 4–5 se upar jaayein tab builder. Lombok use karna hai toh pehle interviewer se poochh lo ki allowed hai ya nahi.

## Prototype

### Intent

**Naya object ek ready, pre-configured object ko copy karke banao, uski concrete class jaane bina.**

### Problem: mehenga creation, aur share karne ka laalach

BookMyShow jaisa system lo. Har screen ka seat layout (rows, seat categories, prices) database ya JSON se load aur parse hota hai, jo mehenga hai. Har show ko apni seat map chahiye, kyunki booking status har show ka alag hai. Do naive raaste:

```java
import java.util.*;

public class SeatLayoutBefore {
    static int loads = 0;

    static final class SeatMap {
        final String screenId;
        final boolean[][] booked;                                   // [row][seat]

        SeatMap(String screenId, int rows, int seatsPerRow) {
            this.screenId = screenId;
            this.booked = new boolean[rows][seatsPerRow];
        }

        void book(int row, int seat) {
            if (booked[row][seat]) throw new IllegalStateException("seat " + row + "-" + seat + " already booked");
            booked[row][seat] = true;
        }
    }

    static SeatMap loadLayout(String screenId) {                    // imagine: DB call + parsing a layout JSON
        loads++;
        return new SeatMap(screenId, 10, 20);
    }

    public static void main(String[] args) {
        // Option A: rebuild for every show. Correct, but the expensive load runs again and again
        for (String time : List.of("10am", "1pm", "4pm", "7pm", "10pm")) loadLayout("audi-1");
        System.out.println("loads: " + loads);

        // Option B: share one object between shows. Cheap, but wrong
        SeatMap shared = loadLayout("audi-1");
        SeatMap show7pm = shared, show10pm = shared;
        show7pm.book(4, 7);
        try {
            show10pm.book(4, 7);
        } catch (IllegalStateException e) {
            System.out.println("10pm show: " + e.getMessage());
        }
    }
}
```

```text
loads: 5
10pm show: seat 4-7 already booked
```

Option A: har show pe dobara load. 100 screens × 5 shows roz = 500 mehenge loads, sirf ek hi layout ke liye. Option B: ek object share karo, toh 7pm ki booking 10pm show mein dikh rahi hai. Chahiye: **layout ek baar banao, phir har show ke liye uski independent copy.** Aur copy karne wale code ko concrete class pata nahi honi chahiye, kyunki kal concerts ke liye standing zones wala layout bhi aayega.

### Structure

```mermaid
classDiagram
    class VenueLayout {
        <<interface>>
        +copy() VenueLayout
        +book(spot)
        +free() int
    }
    VenueLayout <|.. SeatMap
    VenueLayout <|.. StandingZones
    SeatMap *-- Seat
    Seat --> Category : shared, immutable
    LayoutRegistry o-- VenueLayout : prototypes by key
    Client ..> LayoutRegistry : create(key)
```

Roles: **Prototype** (`VenueLayout` with `copy()`), **ConcretePrototype** (`SeatMap`, `StandingZones`: har ek apni copy khud banana jaanta hai), **Client** jo bas `copy()` bolta hai, aur optional **registry** jo configured prototypes key se rakhti hai.

### Java implementation: `copy()` + copy constructor

```java
import java.util.*;

public class PrototypeDemo {
    static int loads = 0;

    // ---------- the prototype interface ----------
    interface VenueLayout {
        VenueLayout copy();                                         // "make another one like me"
        void book(String spot);
        int free();
    }

    record Category(String name, long pricePaise) {}                // immutable: copies may share it

    static final class Seat {
        final String id;
        final Category category;
        boolean booked;                                             // mutable: every copy needs its own

        Seat(String id, Category category) { this.id = id; this.category = category; }
    }

    // ---------- concrete prototype 1: reserved seating ----------
    static final class SeatMap implements VenueLayout {
        private final String screenId;
        private final Map<String, Seat> seats = new LinkedHashMap<>();

        SeatMap(String screenId, int rows, int perRow) {           // the expensive path (DB + parsing in real life)
            this.screenId = screenId;
            Category regular = new Category("REGULAR", 25_000), recliner = new Category("RECLINER", 45_000);
            for (int r = 0; r < rows; r++) {
                for (int s = 1; s <= perRow; s++) {
                    String id = (char) ('A' + r) + String.valueOf(s);
                    seats.put(id, new Seat(id, r == rows - 1 ? recliner : regular));
                }
            }
            loads++;
        }

        private SeatMap(SeatMap src) {                             // copy constructor: deep where it matters
            this.screenId = src.screenId;
            for (Seat s : src.seats.values()) {
                Seat c = new Seat(s.id, s.category);                // a new Seat, the same immutable Category
                c.booked = s.booked;
                seats.put(c.id, c);
            }
        }

        @Override public SeatMap copy() { return new SeatMap(this); }   // covariant return type

        @Override public void book(String seatId) {
            Seat s = seats.get(seatId);
            if (s == null) throw new IllegalArgumentException("no seat " + seatId + " in " + screenId);
            if (s.booked) throw new IllegalStateException(seatId + " already booked");
            s.booked = true;
        }

        @Override public int free() { return (int) seats.values().stream().filter(s -> !s.booked).count(); }
    }

    // ---------- concrete prototype 2: standing zones for concerts ----------
    static final class StandingZones implements VenueLayout {
        private final Map<String, Integer> left;

        StandingZones(Map<String, Integer> capacity) { this.left = new HashMap<>(capacity); }

        @Override public StandingZones copy() { return new StandingZones(left); }   // Integer is immutable

        @Override public void book(String zone) {
            int n = left.getOrDefault(zone, 0);
            if (n == 0) throw new IllegalStateException(zone + " is full");
            left.put(zone, n - 1);
        }

        @Override public int free() { return left.values().stream().mapToInt(Integer::intValue).sum(); }
    }

    // ---------- registry: configured prototypes by key ----------
    static final class LayoutRegistry {
        private final Map<String, VenueLayout> prototypes = new HashMap<>();

        void register(String key, VenueLayout prototype) { prototypes.put(key, prototype); }

        VenueLayout create(String key) {                            // hands out copies, never the prototype
            VenueLayout p = prototypes.get(key);
            if (p == null) throw new IllegalArgumentException("no layout " + key);
            return p.copy();
        }
    }

    public static void main(String[] args) {
        LayoutRegistry registry = new LayoutRegistry();
        registry.register("audi-1", new SeatMap("audi-1", 5, 10));                    // loaded once
        registry.register("arena-ga", new StandingZones(Map.of("GA", 2, "FANPIT", 1)));

        VenueLayout show7pm = registry.create("audi-1");
        VenueLayout show10pm = registry.create("audi-1");
        show7pm.book("E7");
        show10pm.book("E7");                                        // fine: a different copy
        System.out.println("7pm free=" + show7pm.free() + ", 10pm free=" + show10pm.free() + ", loads=" + loads);

        VenueLayout concert = registry.create("arena-ga");
        concert.book("FANPIT");
        try {
            concert.book("FANPIT");
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());
        }
        System.out.println("next concert free=" + registry.create("arena-ga").free());
    }
}
```

```text
7pm free=49, 10pm free=49, loads=1
FANPIT is full
next concert free=3
```

Design ke faisle:

- **`copy()` interface method** polymorphic copy deta hai. Registry aur client ko `SeatMap` ya `StandingZones` pata hi nahi. Covariant return (`SeatMap copy()`) ki wajah se jisko `SeatMap` pata hai use cast bhi nahi karna padta.
- Andar **private copy constructor**: explicit hai, constructor chalta hai, aur `final` fields set ho jaati hain. `copy()` + copy constructor = Prototype ka modern Java version; `clone()` ki zaroorat nahi.
- **Deep sirf jahan zaroori**: `Seat` mutable hai (`booked`), toh har copy ko naye `Seat` objects. `Category` immutable record hai, toh share karna safe aur sasta. `StandingZones` mein values `Integer` (immutable) hain, toh `new HashMap<>(left)` hi poori deep copy hai.

### `clone()` vs copy constructor / copy factory

Java ka built-in prototype mechanism `Object.clone()` + `Cloneable` hai. Par [java-03](#/topic/java-03) mein dekha ki ye broken maana jaata hai: `Cloneable` mein `clone()` method hi nahi, copy default se shallow, constructor nahi chalta (validation, id assignment sab skip), `final` fields ke saath deep copy nahi ho sakti, aur checked `CloneNotSupportedException`. Effective Java (Item 13) bhi copy constructor ya copy factory (`SeatMap.copyOf(other)`) recommend karta hai.

Ek baat `clone()` ke favour mein jaati hai: **polymorphism**. `new SeatMap(other)` likhne ke liye class pata honi chahiye; `layout.clone()` runtime class ki copy deta hai. Isliye upar wala combination best hai:

| | `clone()` | Copy constructor / factory | `copy()` interface method (andar copy constructor) |
|---|---|---|---|
| Polymorphic (class jaane bina) | ✓ | ✗ | ✓ |
| Constructor aur validation chalta hai | ✗ | ✓ | ✓ |
| `final` fields ke saath deep copy | ✗ | ✓ | ✓ |
| Saaf API (no cast, no checked exception) | ✗ | ✓ | ✓ |
| Default depth | Shallow | Jo tum likho | Jo tum likho |

Exception yaad rakho: 1D arrays ka `arr.clone()` bilkul theek hai (public, sahi type, koi checked exception nahi). 2D array mein andar ke rows share hote hain (Trap 4).

### Shallow vs deep copy: shared mutable field bug

Ab wahi bug jo prototype ko sabse zyada maarta hai:

```java
import java.util.*;

public class ShallowCopyBug {
    static final class Seat {
        final String id;
        boolean booked;
        Seat(String id) { this.id = id; }
        Seat(Seat other) { this.id = other.id; this.booked = other.booked; }
    }

    static class SeatMap implements Cloneable {
        Map<String, Seat> seats = new LinkedHashMap<>();          // cannot be final: deepCopy() reassigns it

        SeatMap(int n) { for (int i = 1; i <= n; i++) seats.put("A" + i, new Seat("A" + i)); }

        @Override public SeatMap clone() {                          // shallow: copies the reference to 'seats'
            try {
                return (SeatMap) super.clone();
            } catch (CloneNotSupportedException e) {
                throw new AssertionError(e);
            }
        }

        SeatMap deepCopy() {                                        // a new map AND new Seat objects
            SeatMap copy = clone();
            copy.seats = new LinkedHashMap<>();
            for (Seat s : seats.values()) copy.seats.put(s.id, new Seat(s));
            return copy;
        }

        long free() { return seats.values().stream().filter(s -> !s.booked).count(); }
    }

    public static void main(String[] args) {
        SeatMap prototype = new SeatMap(3);
        SeatMap show1 = prototype.clone();
        show1.seats.get("A1").booked = true;
        System.out.println("shallow: prototype free=" + prototype.free() + ", same map? " + (show1.seats == prototype.seats));

        SeatMap p2 = new SeatMap(3);
        SeatMap halfCopy = p2.clone();
        halfCopy.seats = new LinkedHashMap<>(p2.seats);             // new map, same Seat objects
        halfCopy.seats.get("A2").booked = true;
        System.out.println("map copied, seats shared: prototype free=" + p2.free());

        SeatMap p3 = new SeatMap(3);
        SeatMap deep = p3.deepCopy();
        deep.seats.get("A3").booked = true;
        System.out.println("deep: prototype free=" + p3.free() + ", copy free=" + deep.free());
    }
}
```

```text
shallow: prototype free=2, same map? true
map copied, seats shared: prototype free=2
deep: prototype free=3, copy free=2
```

Teen levels, aur beech wala sabse dhokebaaz hai:

| Copy | Kya naya bana | Kya share hua | Result |
|---|---|---|---|
| Shallow (`super.clone()`) | Sirf `SeatMap` object | `seats` map aur saare `Seat` | Copy mein booking = prototype mein booking |
| Ek level (`new LinkedHashMap<>(map)`) | Map | `Seat` objects | Add/remove independent, par `booked` flag shared |
| Deep | Map + har `Seat` | Kuch bhi mutable nahi | Poori tarah independent |

Sabse khatarnak baat: shallow copy ne **prototype ko hi corrupt** kar diya. Registry wala prototype corrupt hua toh uske baad bani **har** copy mein A1 booked dikhega, sirf ek show mein nahi. Rule: copy ko tab tak deep le jao jab tak mutable state khatam na ho jaaye, aur immutable cheezein (`String`, enums, immutable records) share karo. Aur dekho, `deepCopy()` ko `seats` reassign karna pada, isliye wo field `final` nahi ho saki. `clone()` aur `final` ka jhagda yahi hai.

### Prototype registry

`PrototypeDemo` ki `LayoutRegistry` ek **prototype registry** (GoF ise prototype manager kehta hai) hai: key → configured prototype. Client bolta hai `create("audi-1")`, registry copy deti hai. Fayde:

- Naye variants **config se** aate hain, subclass se nahi. "audi-2: 8 rows, last 2 recliner" ek aur `register` call hai, nayi class nahi.
- Mehenga setup ek baar hota hai (startup pe), har copy sasti hai.

Rules:

- Registry prototype ko khud kabhi bahar mat do, sirf copy (`create`). Prototype leak hua aur kisi ne mutate kiya toh har future copy kharab.
- Register hone ke baad prototype ko mutate mat karo. Best hai ki use effectively immutable maano.
- Multi-threaded app mein map `ConcurrentHashMap` rakho. `copy()` prototype ko sirf padhta hai, toh prototype badle nahi tab tak parallel copies safe hain.

### Spring ka prototype scope: naam same, cheez alag

Spring mein `@Scope("prototype")` (ya `ConfigurableBeanFactory.SCOPE_PROTOTYPE`) ka matlab hai: container se jab bhi ye bean maango (`getBean()` ya kisi naye bean mein injection), **naya instance** milega. Default `singleton` scope mein poore container ka ek hi instance hota hai. Saare scopes ki poori kahani [spring-02](#/topic/spring-02) mein.

| | GoF Prototype pattern | Spring prototype scope |
|---|---|---|
| Naya object kaise | Ek existing live object ko **copy** karke | Bean definition (recipe: class, constructor args, dependencies) se **constructor ya `@Bean` method call karke** |
| Existing state | Prototype ka configured state copy mein aata hai | Kuch copy nahi hota; har instance fresh, dependencies inject hoti hain |
| Kaun banata hai | Tumhara `copy()` | Spring container |

Common sirf itna hai ki "har baar naya object". Interviewers ye confusion pakadne ke liye hi poochhte hain. (JavaScript ka `prototype` ek teesri cheez hai: wahan inheritance delegation chain se hoti hai, copy se nahi.)

Spring prototype ke do traps, Spring Framework 7.1 pe chala ke dekhe hue:

```java nocheck
@Component
@Scope(ConfigurableBeanFactory.SCOPE_PROTOTYPE)
class Counter {                                    // stateful helper: meant to be one per use
    private int n;
    int next() { return ++n; }
}

@Service                                           // singleton (default scope)
class ReportService {
    private final Counter counter;                 // injected ONCE, when ReportService is created
    private final ObjectProvider<Counter> counters;

    ReportService(Counter counter, ObjectProvider<Counter> counters) {
        this.counter = counter;
        this.counters = counters;
    }

    int run()   { return counter.next(); }                    // 1, 2, 3 ... the same Counter every time
    int fresh() { return counters.getObject().next(); }       // 1, 1, 1 ... a new Counter per call
}
```

- **Singleton mein inject kiya prototype ek hi baar banta hai.** Injection singleton banate waqt hoti hai, toh har call same instance use karti hai (`run()` 1, 2, 3 deta hai). Fresh chahiye toh `ObjectProvider<T>.getObject()`, `@Lookup` method injection, ya scoped proxy (`@Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)`). Proxy ke saath dhyan: prototype scope pe proxy ka **har method call** naya target instance laata hai, toh state ek call se doosri tak nahi bachti (`next()` hamesha 1).
- **Spring prototype beans ke destroy callbacks nahi chalata.** Container bean bana ke de deta hai aur uska lifecycle track nahi karta, toh context close hone pe bhi `@PreDestroy` / `DisposableBean.destroy()` nahi chalega (singleton ka chalta hai). Resources (connections, files) pakadne wale prototype beans ki cleanup tumhari zimmedari hai.

### Real examples

- **`Object.clone()` + `Cloneable`**: JDK ka built-in prototype hook. `ArrayList.clone()`, `HashMap.clone()`, `ArrayDeque.clone()`: ye sab **shallow** copies hain; structure naya, elements wahi.
- **Copy constructors / factories**: `new ArrayList<>(c)`, `new HashMap<>(m)`, `new TreeMap<>(sortedMap)` (comparator bhi saath aata hai), `List.copyOf`, `EnumSet.copyOf`. Ye bhi elements copy nahi karte (Trap 6).
- **Legacy mutable types**: `java.util.Date` aur `Calendar` ka `clone()` defensive copies ke liye use hota tha. `java.time` types immutable hain, toh wahan copy ki zaroorat hi nahi.
- **Copy-and-modify**: Protobuf ka `message.toBuilder()...build()`, Lombok ka `toBuilder()`, aur records ke withers. Ye Prototype aur Builder ka mel hai: existing object se shuru karo, thoda badlo, naya immutable object lo.

### Kab use karein, kab nahi

Use karo jab:

- Object banana mehenga hai (DB, network, parsing, heavy computation) aur variants thode thode alag hain.
- Copy chahiye par concrete class pata nahi (polymorphic list of layouts, shapes, documents).
- Bahut saare configured variants hain jo sirf data mein alag hain: subclass explosion ki jagah registry.
- Simulation ya undo: state ki copy pe "what if" try karna.

Mat use karo jab:

- Object immutable hai. Copy ki zaroorat hi nahi, same instance share karo (`String`, records, `Money`).
- Creation sasta hai. `new` hi theek hai.
- Object graph mein cycles ya external resources (connections, sockets, locks, threads) hain. Deep copy complicated ya galat ho jaati hai.

### Pitfalls

1. **Shallow copy jahan deep chahiye tha** (upar wala bug), ya beech wala "ek level" copy jo deep lagta hai par hai nahi.
2. **Identity bhi copy ho gayi**: id, version, createdAt copy ho gaye. Entity ki copy ko naya id do, warna `equals`/`HashSet` copies ko ek hi maanega (Trap 5).
3. **`copy()` maintain karna bhoolna**: class mein naya mutable field joda par copy constructor update nahi kiya, toh wo field chupchaap share hone lagi.
4. **Prototype leak ya mutate**: registry ne prototype hi de diya, ya kisi ne register ke baad badal diya.
5. **Serialization se deep copy** (`ObjectOutputStream` → `ObjectInputStream`): chalta hai, par slow hai, `Serializable` chahiye aur constructors bypass hote hain. Production code mein avoid karo.
6. **Cycles**: A → B → A ki naive deep copy infinite recursion mein jaati hai. Already-copied objects `IdentityHashMap` mein track karne padte hain.
7. **Resources copy karna**: lock, connection, thread copy hone ki cheezein nahi hain. Copy ko apna naya lock chahiye, ya resource share karna hai toh ye explicit decision ho.

### Machine-coding round mein

- **BookMyShow** ([lld-m05](#/topic/lld-m05)): screen layout template → har show ki seat map copy. Exactly upar wala design.
- **Chess / Tic-Tac-Toe** ([lld-m08](#/topic/lld-m08), [lld-m07](#/topic/lld-m07)): "kya ye move apne king ko check mein chhod deta hai?" dekhne ke liye board ki copy pe move try karo; minimax jaisi AI bhi copies pe chalti hai. Board `char[][]` hai toh row-by-row copy karo (Trap 4). Undo ke liye state snapshot bhi copy hi hai.
- **Task scheduler** ([lld-m19](#/topic/lld-m19)): recurring task ka template; har run ek copy, naye id aur run time ke saath.
- **Templates**: notification/document templates, "duplicate this" ya "save as copy" features.

Interview mein ek line bolo: "Layout ek baar load, har show ko `copy()`. `Seat` mutable hai isliye deep copy, `Category` immutable hai isliye share." Ye dikhata hai ki tum shallow/deep ko design decision ki tarah soch rahe ho, syntax ki tarah nahi.

## Paanchon creational patterns: ek table mein

| Pattern | Problem solved | Key idea | Typical sign ki ye chahiye |
|---|---|---|---|
| **Singleton** ([lld-05](#/topic/lld-05)) | Poori app mein ek hi instance chahiye (registry, config, in-memory store) | Private constructor + ek global access point (enum ya holder idiom) | "Iska doosra instance bana toh state bikhar jaayegi", aur DI container available nahi |
| **Factory Method** ([lld-05](#/topic/lld-05)) | Kaunsi concrete class bane, ye decision caller se alag karna | Ek creation method jo subclass ya implementation decide kare | `new ConcreteX()` ke saath `if/else`/`switch` kai jagah, input type pe depend |
| **Abstract Factory** | Related objects ki family consistent rakhna | Ek factory object, har product ke liye ek method; family badlo = factory object badlo | 2–3 objects hamesha saath badalte hain (provider, theme, cloud) aur mix hone ka darr hai |
| **Builder** | Bahut saare (optional) params wala object readable, validated aur immutable banana | Fluent steps, `build()` pe validation, product immutable | Constructor mein 5+ params, `null`/`true` pass ho rahe, ya setters se half-built objects |
| **Prototype** | Mehenga ya class-agnostic creation | Configured object ko `copy()` karo (mutable parts deep), registry se variants | Same mehenga setup baar baar, ya "isko duplicate karo" bina class jaane |

Yaad rakhne ka tarika: **kitne instances?** → Singleton. **Kaunsi class?** → Factory Method. **Kaunsi family?** → Abstract Factory. **Kaise assemble karein?** → Builder. **Kisse copy karein?** → Prototype.

::: interview
"Inme se tumne production mein kya use kiya hai?" ka achha jawab concrete hota hai: "Builder roz use karta hoon: `ResponseEntity`, `RestClient.builder()`, `HttpRequest.newBuilder()`, aur apne request/config objects ke liye. Abstract Factory jaisa setup humare payment module mein tha, jahan provider property se poori family (charge, refund, webhook beans) badalti thi. Prototype ka asli lesson shallow vs deep copy tha." Pattern ka naam + real code + trade-off, teeno ek saath.
:::

## Interview traps: "ye kya print karega?"

Pehle khud answer socho, phir neeche dekho.

### Trap 1: builder ne apni list de di

```java
import java.util.*;

public class BTrap1 {
    static final class Cart {
        private final List<String> items;
        private Cart(List<String> items) { this.items = items; }
        List<String> items() { return items; }

        static final class Builder {
            private final List<String> items = new ArrayList<>();
            Builder add(String item) { items.add(item); return this; }
            Cart build() { return new Cart(items); }                // hands over its own list
        }
    }

    public static void main(String[] args) {
        Cart.Builder b = new Cart.Builder().add("pen");
        Cart first = b.build();
        Cart second = b.add("book").build();
        System.out.println(first.items() + " " + second.items() + " " + (first.items() == second.items()));
    }
}
```

**Answer: `[pen, book] [pen, book] true`.** Dono carts builder ki **same** list pakde hue hain, toh `first` bina chhue badal gaya, aur "immutable" product ka vaada toot gaya. Fix: product ke constructor mein `this.items = List.copyOf(items)`. Tab output `[pen] [pen, book] false` hoga.

### Trap 2: setter mein cross-field validation

```java
public class BTrap2 {
    static final class PriceFilter {
        final long min, max;
        private PriceFilter(long min, long max) { this.min = min; this.max = max; }

        static final class Builder {
            private long min = 0, max = Long.MAX_VALUE;
            Builder min(long v) { min = v; return this; }
            Builder max(long v) {
                if (v < min) throw new IllegalArgumentException("max < min");
                max = v;
                return this;
            }
            PriceFilter build() { return new PriceFilter(min, max); }
        }
    }

    public static void main(String[] args) {
        try {
            new PriceFilter.Builder().min(500).max(300).build();
            System.out.println("first: built");
        } catch (IllegalArgumentException e) {
            System.out.println("first: " + e.getMessage());
        }
        PriceFilter f = new PriceFilter.Builder().max(300).min(500).build();
        System.out.println("second: min=" + f.min + " max=" + f.max);
    }
}
```

**Answer: `first: max < min`, phir `second: min=500 max=300`.** Check `max()` mein hai, toh wo sirf tab chalta hai jab `min` pehle set ho. Call order ulta karo aur invalid filter ban gaya. Cross-field rules `build()` mein rakho, jahan dono values pata hain.

### Trap 3: `Stream.builder()` dobara use kiya

```java
import java.util.stream.*;

public class BTrap3 {
    public static void main(String[] args) {
        Stream.Builder<String> b = Stream.builder();
        b.add("a").add("b");
        Stream<String> s = b.build();
        System.out.println(s.count());
        try {
            b.add("c");
            System.out.println("added");
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getSimpleName());
        }
    }
}
```

**Answer: `2`, phir `IllegalStateException`.** `Stream.Builder` ek-baar-use wala builder hai: `build()` ke baad wo "built" state mein chala jaata hai aur `add`/`accept` exception dete hain. Har builder aisa nahi hota (`HttpRequest.Builder` se kai requests ban sakti hain), isliye API ka contract padho.

### Trap 4: 2D board ka `clone()`

```java
public class PTrap4 {
    public static void main(String[] args) {
        char[][] board = { {'X', '.', '.'}, {'.', 'O', '.'}, {'.', '.', '.'} };
        char[][] trial = board.clone();                             // try a move on a "copy"
        trial[0][2] = 'X';
        System.out.println(board[0][2] + " " + (trial[0] == board[0]));
    }
}
```

**Answer: `X true`.** 2D array asal mein arrays ka array hai. `board.clone()` sirf outer array copy karta hai; rows wahi hain. Tic-tac-toe AI ne "trial" move kiya aur asli board badal gaya. Fix: row-by-row copy, `for (int r = 0; r < n; r++) copy[r] = board[r].clone();`.

### Trap 5: copy ne id bhi copy kar li

```java
import java.util.*;

public class PTrap5 {
    static final class Task {
        final String id;
        final String name;
        final String runAt;

        Task(String id, String name, String runAt) { this.id = id; this.name = name; this.runAt = runAt; }

        Task copyAt(String newTime) { return new Task(id, name, newTime); }   // copies the identity too

        @Override public boolean equals(Object o) { return o instanceof Task t && id.equals(t.id); }
        @Override public int hashCode() { return id.hashCode(); }
    }

    public static void main(String[] args) {
        Task template = new Task("T-1", "send-report", "09:00");
        Set<Task> scheduled = new HashSet<>();
        for (String time : List.of("09:00", "13:00", "18:00")) scheduled.add(template.copyAt(time));
        System.out.println(scheduled.size());
    }
}
```

**Answer: `1`.** `Task` ek entity hai jiski equality id pe hai ([lld-01](#/topic/lld-01)). Teeno copies ka id `T-1`, toh `HashSet` ne baaki do ko duplicate maan ke reject kar diya; scheduler 13:00 aur 18:00 wale runs chupchaap kho deta. Entity copy karte waqt identity (id, version, createdAt) **naya** do, sirf configuration copy karo.

### Trap 6: `new ArrayList<>(list)` toh copy hai na?

```java
import java.util.*;

public class PTrap6 {
    static final class Seat {
        boolean booked;
    }

    public static void main(String[] args) {
        List<Seat> template = List.of(new Seat(), new Seat());
        List<Seat> show = new ArrayList<>(template);                // "copy"
        show.get(0).booked = true;
        show.remove(1);
        System.out.println(template.size() + " " + template.get(0).booked);
    }
}
```

**Answer: `2 true`.** Copy constructor ne **list** copy ki (isliye `remove` ka asar template pe nahi), par elements wahi `Seat` objects hain (isliye `booked` dono taraf dikha). `ArrayList.clone()`, `List.copyOf`, `new HashMap<>(m)` sab isi tarah "ek level" copies hain. Mutable elements ho toh har element bhi copy karo.

### Trap 7: record ka constructor `private` karke builder force karna

```java nocheck
public class RTrap {
    record Money(long paise) {
        private Money {                                   // try to force everyone through a builder
            if (paise < 0) throw new IllegalArgumentException("negative");
        }
    }
}
```

**Answer: compile error.**

```text
error: invalid canonical constructor in record Money
        private Money {
                ^
  (attempting to assign stronger access privileges; was package)
```

Record ka canonical constructor record se kam accessible nahi ho sakta. Isliye records ke saath builder kabhi "only way in" nahi hota; validation compact constructor mein rakho taaki `new` aur builder dono raaste guarded rahein. Builder se hi creation force karna hai toh normal `final` class + private constructor use karo.

### Trap 8: singleton mein prototype bean

```java nocheck
@Component @Scope("prototype")
class Counter { private int n; int next() { return ++n; } }

@Service
class ReportService {
    private final Counter counter;
    ReportService(Counter counter) { this.counter = counter; }
    int run() { return counter.next(); }
}

// reportService.run(); reportService.run(); reportService.run();   -> ?
```

**Answer: `1`, `2`, `3`.** `ReportService` singleton hai aur sirf ek baar bana, toh `Counter` bhi ek hi baar inject hua; teeno calls usi instance pe. Prototype scope ka matlab "container se har baar maangne pe naya" hai, "har method call pe naya" nahi. Har call pe fresh chahiye toh `ObjectProvider<Counter>.getObject()` (1, 1, 1) ya `@Lookup`.

::: card
@q Abstract Factory pattern kya hai? Ek real example do.
@a Ek interface jisme related products ke create methods hain (`charges()`, `refunds()`, `webhooks()`), aur har family ki ek concrete factory (`RazorpayProvider`, `StripeProvider`). Client sirf interfaces jaanta hai aur ek factory object leta hai, toh ek family ke objects hamesha saath aate hain, mix nahi hote. Examples: payment providers, UI themes, cloud clients, JDBC `Connection` (statements, blobs ek hi driver ke), DOM `Document` (`createElement`, `createTextNode`).
:::

::: card
@q Abstract Factory aur Factory Method mein farak?
@a Factory Method ek product ka creation ek method mein rakhta hai jise subclass override karti hai: inheritance. Abstract Factory ek object hai jisme poori family ke create methods hain, aur client ko wo object diya jaata hai: composition. Family badalni ho toh runtime pe doosra factory object pass karo. Abstract factory ke methods khud aksar factory methods hi hote hain.
:::

::: card
@q Abstract Factory mein nayi family add karna aasaan hai ya naya product type?
@a Nayi family aasaan: ek nayi concrete factory + uske products, client untouched (Open/Closed). Naya product type mehenga: abstract factory interface mein method jodo aur har concrete factory badlo. Isliye pattern tab fit hai jab families badhein aur product list stable rahe. Koi capability sirf kuch families ki ho toh `UnsupportedOperationException` wale default method ki jagah alag chhota interface banao (ISP).
:::

::: card
@q Spring application mein Abstract Factory kaise dikhta hai?
@a Aksar haath se likhna nahi padta, DI container hi factory hai. Ek family = ek `@Configuration` class jo related beans (charge, refund, webhook client) saath banati hai, aur `@Profile` ya `@ConditionalOnProperty` se poori family ek property se on/off hoti hai. Services sirf interfaces inject karti hain. Concept wahi hai: family ka decision ek jagah.
:::

::: card
@q Telescoping constructors aur JavaBeans pattern mein kya problem hai?
@a Telescoping: har optional field pe naya constructor, call site pe `null, true, 2000` jaise args jinka matlab nahi dikhta, aur same type ke params swap ho jaayein toh bhi compile ho jaata hai. JavaBeans: object kai setter calls mein banta hai toh beech mein inconsistent rehta hai, cross-field validation ki jagah nahi, aur setters ki wajah se immutable nahi ho sakta. Builder dono solve karta hai: naam wale steps, `build()` pe validation, immutable product.
:::

::: card
@q Builder mein validation kahan rakhni chahiye aur kyun?
@a Single-field checks (blank coupon, zero qty) method mein turant fail kar sakte hain. Cross-field rules (contactless sirf prepaid ke saath, min <= max, kam se kam ek item) `build()` mein, kyunki tab saare fields pata hain aur caller ka call order matter nahi karta. Setter mein cross-field check order-dependent ho jaata hai. Records ke saath validation compact constructor mein, taaki builder bypass karne wale bhi pakde jaayein.
:::

::: card
@q Builder ko static nested class kyun banate hain?
@a Builder ko product ka instance nahi chahiye, wo toh abhi bana hi nahi; non-static inner class ko enclosing instance chahiye hota. Nested hone se builder product ka `private` constructor call kar sakta hai, toh object banane ka ek hi raasta bachta hai (builder). Naam bhi saaf rehta hai: `FoodOrder.builder()`, `FoodOrder.Builder`.
:::

::: card
@q Builder mein required aur optional fields kaise handle karte ho?
@a Required 2–3 hon toh `builder(customerId, restaurantId)` ke parameters, compile time pe miss nahi ho sakte. Zyada hon toh fluent methods + `build()` mein missing check aur saaf message. Strict compile-time guarantee chahiye toh step builder. Optional fields ke defaults builder ke fields mein, ek jagah.
:::

::: card
@q Step builder kya hai? Kab worth it hai?
@a Builder jisme har required field ek alag interface (step) hai aur har method sirf agla step return karta hai, toh compiler required fields aur unka order enforce karta hai; galat order mein method dikhega hi nahi ("cannot find symbol"). Cost: har step ka interface aur fixed order. Public SDK/library APIs ke liye theek; machine-coding round mein normal builder + `build()` validation kaafi.
:::

::: card
@q Records ke saath builder kaise use karte ho?
@a Record ke andar static nested `Builder` jo optional components ke defaults rakhe aur `build()` mein canonical constructor call kare. Validation aur defensive copies (`Set.copyOf`) compact constructor mein, kyunki canonical constructor record se kam accessible nahi ho sakta aur koi bhi builder bypass karke `new` kar sakta hai. Chhote change ke liye wither (`withPage(1)`) naya record de.
:::

::: card
@q Lombok `@Builder` ke common pitfalls?
@a (1) Field initializer ignore hota hai: `= new ArrayList<>()` ke bawajood builder se `null` milta hai; `@Builder.Default` lagao (Lombok warning bhi deta hai). (2) Required fields ka koi enforcement nahi, `builder().build()` chal jaata hai; validation ke liye apna constructor likho aur `@Builder` us pe lagao. (3) JPA entity pe `@NoArgsConstructor` ke saath `@AllArgsConstructor` bhi chahiye, warna compile error. (4) `@Data` saath lagaya toh setters aa gaye, immutability gayi. Inheritance ke liye `@SuperBuilder`.
:::

::: card
@q GoF ka Builder aur Effective Java ka Builder same hain?
@a Idea same (step by step construction), shape alag. GoF Builder mein ek Director steps ka order chalata hai aur alag ConcreteBuilders same steps se alag representations banate hain (RTF ko ASCII/TeX/text widget mein convert karna). Bloch ka fluent builder (Effective Java Item 2) ek class ko bahut saare optional params ke saath readable aur immutable banane ke liye hai; director nahi hota. Java interviews mein "Builder" se aksar Bloch wala matlab hota hai.
:::

::: card
@q JDK aur Spring mein Builder ke examples?
@a JDK: `StringBuilder`, `HttpRequest.newBuilder()` / `HttpClient.newBuilder()` (`java.net.http`), `Stream.builder()`, `Locale.Builder`, `Thread.ofVirtual()` / `Thread.ofPlatform()` (`Thread.Builder`), `Calendar.Builder`. Spring: `ResponseEntity.ok().header(...).body(...)`, `UriComponentsBuilder`, `RestClient.builder()`, `WebClient.builder()`, `MockMvcRequestBuilders`. Libraries: Protobuf (`newBuilder()`, `toBuilder()`), AWS SDK v2 request builders.
:::

::: card
@q Prototype pattern kya hai aur kab use karte ho?
@a Naya object ek pre-configured object ko copy karke banana, uski concrete class jaane bina (`layout.copy()`). Kab: creation mehenga hai (DB, parsing) aur variants thode alag; copy chahiye par class pata nahi (polymorphic); ya bahut saare configured variants jo sirf data mein alag hain (subclass ki jagah registry). Immutable objects pe zaroorat nahi, unhe seedha share karo.
:::

::: card
@q Shallow aur deep copy mein farak? Kitna deep jaana chahiye?
@a Shallow copy naya outer object banati hai par andar ke references (lists, maps, mutable objects) share karti hai, toh copy mein badlav original mein dikhta hai. Deep copy mutable andar wale objects bhi naye banati hai. Rule: tab tak deep jao jab tak mutable state khatam na ho; immutable cheezein (`String`, enums, immutable records) share karo. Resources (locks, connections) copy nahi hote, aur entity ki identity (id) naya do.
:::

::: card
@q Prototype implement karne ke liye `clone()` loge ya copy constructor?
@a Copy constructor, par ek interface method `copy()` ke peeche. `clone()` broken hai: `Cloneable` mein method nahi, default shallow, constructor nahi chalta, `final` fields ke saath deep copy nahi ho sakti, checked exception. Plain copy constructor polymorphic nahi hai (class pata honi chahiye). `copy()` jo andar `new SeatMap(this)` kare, dono ke fayde deta hai. 1D arrays ka `clone()` theek hai.
:::

::: card
@q Prototype registry kya hai? Kya dhyan rakhoge?
@a Key → configured prototype ka map; `create(key)` us prototype ki copy deta hai. Naye variants config se aate hain, nayi subclass se nahi, aur mehenga setup ek baar hota hai. Dhyan: prototype khud kabhi bahar mat do (sirf copies), register ke baad use mutate mat karo, deep copy sahi ho (warna ek copy ka badlav prototype ke through har future copy mein jaayega), aur concurrent use ke liye `ConcurrentHashMap`.
:::

::: card
@q Spring ka prototype scope aur GoF Prototype pattern same hain?
@a Nahi. Spring prototype scope ka matlab hai har `getBean()`/injection pe naya bean, jo container bean definition se constructor ya `@Bean` method call karke banata hai; kisi existing object ki copy nahi hoti. GoF Prototype mein ek live configured object copy hota hai aur uska state copy mein aata hai. Common sirf "har baar naya object" hai. Aur Spring prototype beans ke destroy callbacks nahi chalata.
:::

::: card
@q Singleton bean mein prototype bean inject kiya. Har call pe naya milega?
@a Nahi. Injection singleton banate waqt ek hi baar hoti hai, toh har call same prototype instance use karegi (counter 1, 2, 3 dega). Fresh chahiye toh `ObjectProvider<T>.getObject()`, `@Lookup` method injection, ya `proxyMode = ScopedProxyMode.TARGET_CLASS` wala scoped proxy. Proxy pe har method call naya instance laata hai, toh state calls ke beech nahi bachti.
:::

::: card
@q Paanch creational patterns mein se kaunsa kab, ek line mein?
@a Kitne instances: Singleton. Kaunsi class: Factory Method. Kaunsi family, consistent: Abstract Factory. Kaise assemble karein, bahut saare optional fields ke saath: Builder. Kisse copy karein, mehenga ya class-agnostic creation: Prototype. Machine-coding mein Builder sabse common hai, Abstract Factory provider/theme jaisi requirements mein, Prototype copies aur simulation mein.
:::

::: quiz
@q `PaymentProvider` (abstract factory) mein `charges()`, `refunds()`, `webhooks()` hain, aur Razorpay aur Stripe ki do concrete factories. Kaunsa change **saari** existing concrete factories ko touch karega?
@options
- PayU ki nayi family add karna
- Har provider ke liye naya product `payouts()` add karna
- `PaymentService` mein logging add karna
- Stripe ka webhook secret badalna
@answer 2
@explain Naya product type = abstract factory interface mein naya method = har concrete factory mein implementation. Nayi family sirf ek nayi class hai. Yahi Abstract Factory ka trade-off hai: families ke axis pe open, product types ke axis pe mehenga.
:::

::: quiz
@q Inme se kaunsa JDK type ek abstract factory ki tarah ek driver-specific family (statements, blobs, arrays) banata hai?
@options
- `java.sql.Connection`
- `java.lang.StringBuilder`
- `java.util.Collections`
- `java.lang.Runtime`
@answer 1
@explain `Connection` ke `createStatement()`, `prepareStatement()`, `createBlob()`, `createArrayOf()` us driver ke objects banate hain, aur tumhara code sirf `java.sql` interfaces dekhta hai. `StringBuilder` builder hai, `Collections` static utility methods ki class, aur `Runtime` singleton.
:::

::: quiz
@q Food order builder mein rule hai: "contactless delivery sirf prepaid order ke saath". Ye check kahan hona chahiye?
@options
- `contactless(boolean)` method mein
- `paymentMode(PaymentMode)` method mein
- `build()` mein
- Product ke getter `isContactless()` mein
@answer 3
@explain Ye cross-field rule hai. Kisi ek setter mein rakha toh result call order pe depend karega (dusri value shayad abhi set hi nahi hui). `build()` mein saare fields pata hain, toh check order-independent hai, aur invalid object kabhi banta hi nahi.
:::

::: quiz
@q Kya hoga?
```java
public class Q4 {
    record Page(int number, int size) {
        Page {
            if (size > 50) throw new IllegalArgumentException("size > 50");
        }

        static final class Builder {
            private int number, size = 20;
            Builder size(int s) { size = s; return this; }
            Page build() { return new Page(number, size); }
        }
    }

    public static void main(String[] args) {
        System.out.println(new Page(0, 500));
    }
}
```
@options
- `Page[number=0, size=500]` print hoga, kyunki builder bypass ho gaya
- `IllegalArgumentException: size > 50`, kyunki compact constructor har `new` pe chalta hai
- Compile error: record ka canonical constructor builder ke bahar call nahi ho sakta
- `size` chupchaap 50 pe clamp ho jaayega
@answer 2
@explain Builder bypass hua, par validation compact constructor mein hai, jo har creation pe chalta hai. Isiliye records ke saath guard constructor mein rakhte hain, builder mein nahi. Canonical constructor ko private bhi nahi kar sakte, toh `new` hamesha available hai.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class Q5 {
    public static void main(String[] args) {
        ArrayList<StringBuilder> a = new ArrayList<>(List.of(new StringBuilder("x")));
        @SuppressWarnings("unchecked")
        ArrayList<StringBuilder> b = (ArrayList<StringBuilder>) a.clone();
        b.get(0).append("y");
        b.add(new StringBuilder("z"));
        System.out.println(a);
    }
}
```
@options
- `[x]`
- `[xy]`
- `[xy, z]`
- `[x, z]`
@answer 2
@explain `ArrayList.clone()` shallow hai: nayi list, par elements wahi objects. Isliye `append("y")` original mein bhi dikha (same `StringBuilder`), jabki `add("z")` sirf nayi list mein gaya.
:::

::: quiz
@q Spring mein `@Scope("prototype") class Counter` ko constructor se singleton `ReportService` mein inject kiya. `run()` har baar `counter.next()` return karta hai (`++n`). `run()` teen baar call karo toh?
@options
- `1 1 1`
- `1 2 3`
- `3 3 3`
- Startup pe `BeanCreationException`, prototype singleton mein inject nahi hota
@answer 2
@explain Singleton ek baar bana, toh prototype bhi ek hi baar inject hua; teeno calls same `Counter` pe. Har call pe naya chahiye toh `ObjectProvider<Counter>.getObject()` ya `@Lookup` (tab `1 1 1`).
:::

::: quiz
@q Ye Lombok class hai. `Cart.builder().build().getItems()` kya return karega?
```java nocheck
@Getter
@Builder
public class Cart {
    private List<String> items = new ArrayList<>();
}
```
@options
- Ek khaali `ArrayList`
- `null`
- Compile error
- `UnsupportedOperationException`
@answer 2
@explain `@Builder` field initializer ko ignore karta hai (compile pe warning bhi deta hai), toh builder se bane object mein `items` `null` hai. Default chahiye toh field pe `@Builder.Default` lagao.
:::

::: quiz
@q Chess engine mein har candidate move ke liye check karna hai ki move ke baad apna king check mein toh nahi. Asli board ko chhue bina ye kaise karoge?
@options
- Board ko Singleton bana do
- Board ki deep copy (`copy()`) pe move apply karke check karo
- Har move ke liye naya `BoardBuilder` se khaali board banao
- Abstract Factory se pieces ki nayi family banao
@answer 2
@explain Ye Prototype ka idea hai: current (configured) state ki copy pe "what if" try karo. Copy deep honi chahiye (board ke rows ya pieces ki positions), warna trial move asli board badal dega. Khaali board banana current position kho deta hai.
:::

::: quiz
@q App ko Light aur Dark theme support karni hai. Har theme mein `Button`, `Checkbox` aur `Dialog` ka apna style hai, aur ek screen pe dono themes ke widgets kabhi mix nahi hone chahiye. Best fit?
@options
- Builder
- Prototype
- Abstract Factory
- Singleton
@answer 3
@explain Related products ki families (Light family, Dark family) jo saath hi use honi chahiye: Abstract Factory ka textbook case. `ThemeFactory` mein `button()`, `checkbox()`, `dialog()`, aur theme badalna = factory object badalna.
:::
