# IoC & dependency injection

Tum roz `@Service` lagate ho, constructor mein repository maangte ho, aur Spring chupchaap sab jod deta hai. Kaam chal jaata hai, isliye kabhi andar jhaankne ki zaroorat nahi padi. SDE-2 interview mein yahi "chupchaap" wala hissa poochha jaata hai: "BeanFactory aur ApplicationContext mein kya farak hai?", "do beans same type ke hain toh Spring kaunsa uthata hai?", "`@Configuration` class ko CGLIB proxy kyun banaya jaata hai?", "field injection kyun bura hai?", "circular dependency Spring kaise solve karta tha aur Boot ne use band kyun kiya?". Is chapter mein Spring ke container ko andar se kholenge: IoC ka idea, bean definitions, component scanning, `@Bean` ka full vs lite mode, injection ke teen tareeke, `@Autowired` ka resolution algorithm, collections aur `ObjectProvider`, circular dependencies, aur Framework 7 ka `BeanRegistrar`. Aakhir mein ek 100 line ka reflection-based DI container khud likhenge, taaki "magic" sirf reflection aur ek `Map` reh jaaye.

Versions: Spring Framework 7.0 aur Spring Boot 4.0 (dono November 2025 mein GA hue). Jo baatein purane versions se alag hain, unpe version mention kiya hai.

## IoC ka asli matlab: control kiska hai?

Pehle bina Spring ka code dekho:

```java
class JdbcOrderRepository {
    void save(String order) { System.out.println("saved " + order); }
}

class RazorpayClient {
    RazorpayClient(String apiKey) { }
    void charge(int amount) { System.out.println("charged " + amount); }
}

class OrderServiceWithoutDi {
    // The service builds its own collaborators: it "controls" them.
    private final JdbcOrderRepository repo = new JdbcOrderRepository();
    private final RazorpayClient payments = new RazorpayClient(System.getenv("RZP_KEY"));

    void place(String order, int amount) {
        payments.charge(amount);
        repo.save(order);
    }
}
```

Isme kya dikkat hai?

- **Test kaise karoge?** `OrderServiceWithoutDi` khud real `RazorpayClient` bana raha hai. Unit test mein mock daalne ka koi raasta nahi, test sach mein payment gateway ko call karega.
- **Badalna mehnga hai.** Kal Stripe pe shift karna hai toh har us class ko kholna padega jo `new RazorpayClient(...)` karti hai.
- **Config bikhra hua hai.** API key, timeout, pool size: sab class ke andar hardcoded ya `getenv` se.
- **Lifecycle kisi ka nahi.** Connection pool kab banega, kab band hoga, kitne instances honge: har class apna-apna decide kar rahi hai.

Ab ulta karo: class apni dependencies **banaye nahi, maange**.

```java
interface OrderRepository { void save(String order); }
interface PaymentClient { void charge(int amount); }

class OrderService {
    private final OrderRepository repo;
    private final PaymentClient payments;

    // Dependencies come IN through the constructor. Whoever builds OrderService decides which ones.
    OrderService(OrderRepository repo, PaymentClient payments) {
        this.repo = repo;
        this.payments = payments;
    }

    void place(String order, int amount) {
        payments.charge(amount);
        repo.save(order);
    }
}
```

Ab `OrderService` ko nahi pata ki repository JDBC hai ya JPA, payment Razorpay hai ya test fake. Objects banane aur jodne ka control class se nikal ke **bahar** chala gaya. Isi ko **Inversion of Control (IoC)** kehte hain. Jo "bahar" wala hai, woh tum khud `main()` mein bhi ho sakte ho (manual wiring), ya ek framework: Spring ka **IoC container**.

Do terms alag rakhna, interview mein ye farak poochha jaata hai:

| Term | Matlab | Example |
|---|---|---|
| **IoC** (principle) | Flow ka control framework ke paas: "don't call us, we'll call you" (Hollywood principle) | Servlet container tumhara `doGet` call karta hai, JUnit tumhara `@Test` method, Spring tumhara `@PostConstruct` |
| **DI** (technique) | IoC ka ek roop: object ki dependencies bahar se di jaati hain (constructor/setter/field) | Spring `OrderService` ko `OrderRepository` pass karta hai |
| **Service Locator** (alternative) | Object khud registry se maangta hai: `registry.get(PaymentClient.class)` | `ApplicationContext.getBean(...)` business code se call karna |

Service locator bhi IoC hai, par dependency class ke andar chhupi rehti hai: constructor dekh ke pata nahi chalta ki class ko kya chahiye. DI mein constructor hi poori "shopping list" hai. Isliye business code mein `context.getBean()` likhna smell maana jaata hai.

::: interview
**"IoC aur DI mein farak?"** IoC ek principle hai: control (object creation, flow) framework ko de do. DI uska ek concrete tareeka hai jisme dependencies constructor/setter/field se inject hoti hain. Spring container IoC container hai jo DI karta hai. Event listeners, template method, servlet lifecycle bhi IoC ke examples hain, par woh DI nahi hain.
:::

## Container: BeanFactory vs ApplicationContext

Spring mein "container" do interfaces ke roop mein dikhta hai.

**`BeanFactory`** sabse basic contract hai: `getBean(name)`, `getBean(Class)`, `containsBean`, `isSingleton`, `getType`. Ye bas beans bana ke de sakta hai. Plain `BeanFactory` beans ko **lazily** banata hai (pehle `getBean` pe), aur `BeanPostProcessor`s ko khud se register nahi karta: tumhe manually `addBeanPostProcessor` karna padta hai.

**`ApplicationContext`** `BeanFactory` ko extend karta hai (`ListableBeanFactory` aur `HierarchicalBeanFactory` ke through) aur enterprise wali cheezein jodta hai:

| Feature | `BeanFactory` | `ApplicationContext` |
|---|---|---|
| Bean create + DI | ✓ | ✓ |
| Singletons kab bante hain | Pehle `getBean` pe (lazy) | **Startup pe eager** (`refresh()` ke andar), wiring errors turant |
| `BeanPostProcessor` / `BeanFactoryPostProcessor` auto-detect | ✗ (manual) | ✓ (isliye `@Autowired`, `@PostConstruct`, AOP chalte hain) |
| Events (`ApplicationEventPublisher`, `@EventListener`) | ✗ | ✓ |
| i18n (`MessageSource`) | ✗ | ✓ |
| Resources (`classpath:`, `file:` patterns) | ✗ | ✓ (`ResourcePatternResolver`) |
| `Environment` (profiles, properties) | ✗ | ✓ |
| Parent-child hierarchy | ✓ (`HierarchicalBeanFactory`) | ✓ |

Andar ka sach: `ApplicationContext` khud beans nahi banata. Har context ke andar ek **`DefaultListableBeanFactory`** baitha hota hai, aur context saara asli kaam usi ko delegate karta hai. Context = BeanFactory + extra services + ek startup algorithm (`refresh()`).

Tum practically kabhi plain `BeanFactory` use nahi karoge. Boot ek web app ke liye servlet-web-server wala `ApplicationContext` banata hai (annotation-config + embedded server), non-web app ke liye plain annotation-config wala.

### `refresh()`: startup ke andar kya hota hai

`AbstractApplicationContext.refresh()` Spring ki sabse important method hai. Isko yaad rakhne se aadhe lifecycle questions khud solve ho jaate hain:

| Step | Kya hota hai |
|---|---|
| `prepareRefresh` | Environment, property sources ready |
| `obtainFreshBeanFactory` | Andar ka `DefaultListableBeanFactory` milta hai |
| `prepareBeanFactory` | Standard beans register: `Environment`, kuch built-in post-processors, "resolvable dependencies" (`ApplicationContext`, `BeanFactory` khud inject ho sakein) |
| `invokeBeanFactoryPostProcessors` | **Bean definitions banti/badalti hain.** `ConfigurationClassPostProcessor` yahin `@Configuration`, `@ComponentScan`, `@Import`, `@Bean` parse karta hai, aur Boot ki auto-configuration bhi yahin load hoti hai |
| `registerBeanPostProcessors` | Saare `BeanPostProcessor` beans pehle ban ke register ho jaate hain |
| `initMessageSource`, `initApplicationEventMulticaster` | i18n aur events ka infra |
| `onRefresh` | Subclass hook. Boot ka web context yahin embedded web server (Tomcat/Jetty) **create** karta hai |
| `registerListeners` | `ApplicationListener`s attach |
| `finishBeanFactoryInitialization` | **Saare non-lazy singletons ban jaate hain** (yahin DI hota hai) |
| `finishRefresh` | `SmartLifecycle` beans start (web server yahin port pe listen shuru karta hai), `ContextRefreshedEvent` publish |

Do baatein yahin se nikalti hain. Pehli: pehle **definitions** (recipe) process hoti hain, objects baad mein bante hain. Isliye `BeanFactoryPostProcessor` recipe badal sakta hai, `BeanPostProcessor` object. (Lifecycle ka detail [agle chapter](#/topic/spring-02) mein.) Doosri: ApplicationContext singletons eager banata hai, isliye missing bean ya ambiguous bean jaisi galti **startup pe hi fail** hoti hai, pehli request pe nahi. Ye feature hai, bug nahi.

## Bean definitions: recipe pehle, object baad mein

Container ke paas har bean ke liye ek **`BeanDefinition`** hota hai: object kaise banana hai, uski recipe. Ye metadata hai, object nahi.

| `BeanDefinition` property | Matlab |
|---|---|
| bean class name / factory method | Kaunsi class, ya kaunsa `@Bean` method (factory bean + factory method name) |
| scope | `singleton` (default), `prototype`, `request`... |
| lazy-init | Startup pe banao ya pehle use pe |
| depends-on | Ye beans pehle bana do (`@DependsOn`) |
| constructor args / property values | Kya inject karna hai |
| primary, autowire-candidate | Resolution mein priority, ya candidate hi mat maano |
| init / destroy method names | Lifecycle callbacks (`@Bean(initMethod=..., destroyMethod=...)`) |
| role, description | Metadata (infrastructure vs application bean) |

Definitions kahan se aati hain:

```mermaid
flowchart LR
    A["@ComponentScan"] --> R["BeanDefinitionRegistry"]
    B["@Bean methods"] --> R
    C["@Import / auto-config"] --> R
    D["BeanRegistrar / registerBean"] --> R
    R --> F["DefaultListableBeanFactory"]
    F --> O["Bean objects"]
```

Sab ek hi jagah pahunchte hain: **`BeanDefinitionRegistry`** (jo `DefaultListableBeanFactory` implement karta hai). Isi wajah se Spring ko farak nahi padta ki bean XML se aaya, annotation se ya code se.

### Bean names

- Component scan: class ka simple name, pehla letter chhota: `OrderService` → `orderService`. Ek trap: naming `java.beans.Introspector.decapitalize` ke rule follow karti hai, toh agar pehle **do** letters capital hain toh name waisa hi rehta hai: `URLShortener` → `URLShortener`, `uRLShortener` nahi.
- `@Bean` method: method ka naam. `@Bean("fastMapper")` ya `@Bean(name = {"a", "b"})` se override/aliases.
- `@Component("customName")` se explicit naam.

### Bean overriding

Do definitions ka same naam ho gaya (do `@Bean` methods ya do configs) toh plain Spring purani definition ko silently replace kar deta hai. Boot ise default se **band** rakhta hai (`spring.main.allow-bean-definition-overriding=false`), aur startup `BeanDefinitionOverrideException` ke saath fail hota hai. Ise `true` karna aksar ek asli galti chhupata hai; behtar hai naam alag karo ya `@ConditionalOnMissingBean` use karo ([auto-configuration chapter](#/topic/spring-03)).

## Component scanning

`@ComponentScan` (jo `@SpringBootApplication` ke andar hai) ek base package lekar uske neeche ki saari classes dekhta hai aur jinpe `@Component` (ya koi annotation jo `@Component` se meta-annotated ho) laga hai, unki `BeanDefinition` bana deta hai.

Kuch details jo production mein kaam aati hain:

- **Base package** default mein us class ka package hai jispe annotation laga hai. Boot app mein ye tumhari main class hai, isliye main class ko **root package** mein rakhna: `com.acme.shop.ShopApplication`, aur baaki sab `com.acme.shop.*` ke neeche. `com.acme.common` mein rakhi class scan nahi hogi, aur result hota hai: `Parameter 0 of constructor in OrderService required a bean of type 'com.acme.common.Clock' that could not be found.`
- Scanner classes ko **load nahi karta**: woh `.class` files ka bytecode metadata padhta hai (annotations, interfaces) aur sirf matching classes ke liye definition banata hai. Isse startup sasta rehta hai.
- Filters: `@ComponentScan(includeFilters = ..., excludeFilters = ...)` type, annotation, regex ya custom filter se. Boot ka default `@SpringBootApplication` do exclude filters lagata hai (`TypeExcludeFilter`, `AutoConfigurationExcludeFilter`), taaki auto-configuration classes scan se na aayein.
- **Meta-annotations**: `@Service`, `@Repository`, `@Controller`, `@RestController`, `@Configuration` sab andar se `@Component` hain. Tum apna stereotype bhi bana sakte ho:

```java nocheck
import java.lang.annotation.*;
import org.springframework.stereotype.Component;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Component                       // makes every @UseCase class a scanned bean
public @interface UseCase { }

@UseCase
class PlaceOrderUseCase { /* ... */ }
```

## Stereotypes: `@Component`, `@Service`, `@Repository`, `@Controller`

Technically chaaron bean banate hain. Farak semantic aur kuch extra behaviour ka hai:

| Annotation | Extra behaviour |
|---|---|
| `@Component` | Kuch nahi. Generic bean |
| `@Service` | Kuch nahi (abhi tak). Sirf intent: business logic |
| `@Repository` | **Exception translation**: `PersistenceExceptionTranslationPostProcessor` is bean ke around proxy banata hai jo JDBC/JPA ke vendor-specific exceptions ko Spring ki `DataAccessException` hierarchy mein badalta hai (jaise `DuplicateKeyException`) |
| `@Controller` / `@RestController` | Spring MVC inhe handler ke roop mein detect karta hai (`@RequestMapping` methods). `@RestController` = `@Controller` + `@ResponseBody` |
| `@Configuration` | `@Bean` methods ka ghar, aur default mein CGLIB-enhanced (agla section) |

Spring Data ke repository interfaces (`interface OrderRepo extends JpaRepository<...>`) pe `@Repository` lagane ki zaroorat nahi: unka proxy Spring Data khud register karta hai aur translation bhi lagata hai.

## `@Configuration` + `@Bean`: full mode vs lite mode

`@Bean` tab use hota hai jab class tumhari nahi hai (third-party: `ObjectMapper`, `RestClient`, `DataSource`), ya object banane mein logic chahiye, ya same type ke kai beans chahiye.

```java nocheck
@Configuration
public class HttpConfig {

    @Bean
    public ConnectionPool pool() {
        return new ConnectionPool(50);
    }

    @Bean
    public PaymentClient paymentClient() {
        return new PaymentClient(pool());          // inter-bean method call
    }

    @Bean
    public InventoryClient inventoryClient() {
        return new InventoryClient(pool());        // another call to pool()
    }
}
```

Plain Java ke hisaab se `pool()` do baar call hua, toh do `ConnectionPool` banne chahiye. Par Spring mein dono clients ko **same** singleton pool milta hai. Kaise?

**Full mode**: `@Configuration` class (default `proxyBeanMethods = true`) startup pe ek **CGLIB subclass** mein badal di jaati hai (class name kuch aisa: `HttpConfig$$SpringCGLIB$$0`). Ye subclass har `@Bean` method override karti hai: call aane pe pehle container se poochhti hai "is naam ka singleton bana hua hai?", hai toh wahi lauta deti hai, nahi toh asli method chala ke result register karti hai. Isliye `pool()` ki doosri call naya object nahi banati.

**Lite mode**: `@Configuration(proxyBeanMethods = false)`, ya `@Bean` methods kisi `@Component` class (ya bina annotation wali class) mein. Yahan koi CGLIB nahi: `pool()` ek plain Java call hai aur **har baar naya `ConnectionPool`** banta hai, jo container ke bahar hai (na lifecycle, na proxies). Lite mode mein inter-bean dependency ka sahi tareeka hai **method parameters**:

```java nocheck
@Configuration(proxyBeanMethods = false)
public class HttpConfig {

    @Bean
    public ConnectionPool pool() {
        return new ConnectionPool(50);
    }

    @Bean
    public PaymentClient paymentClient(ConnectionPool pool) {     // container injects the singleton
        return new PaymentClient(pool);
    }

    @Bean
    public InventoryClient inventoryClient(ConnectionPool pool) {
        return new InventoryClient(pool);
    }
}
```

| | Full (`proxyBeanMethods = true`) | Lite (`false` / `@Component`) |
|---|---|---|
| CGLIB subclass | ✓ | ✗ |
| `pool()` call returns | container ka singleton | naya object (bug ho sakta hai) |
| Class `final` ho sakti hai? | ✗ (subclass banana hai) | ✓ |
| Startup cost | thoda zyada (bytecode generation) | kam |
| Native image / AOT friendly | chalta hai, par extra kaam | zyada simple |

Boot ki apni saari auto-configuration classes lite mode mein hain (`@AutoConfiguration` khud `proxyBeanMethods = false` set karta hai) aur dependencies parameters se leti hain. Achhi practice: apne configs mein bhi parameter style likho; tab full ya lite se farak hi nahi padta.

::: warn
**Static `@Bean` for post-processors.** `BeanFactoryPostProcessor` type ke beans (jaise `PropertySourcesPlaceholderConfigurer`) bahut jaldi chahiye hote hain, us waqt jab baaki beans ke liye `@Value` processing ready nahi hoti. Inke `@Bean` method ko `static` banao, warna Spring ko poori config class jaldi instantiate karni padti hai aur us class ke `@Value`/`@Autowired` kaam nahi karte (Spring log mein warning bhi deta hai). Static method pe CGLIB interception nahi hota, toh usse inter-bean call mat karna.
:::

## Injection ke teen tareeke

### Constructor injection

```java nocheck
@Service
public class OrderService {
    private final OrderRepository repo;
    private final PaymentClient payments;

    // Only one constructor: @Autowired is optional (since Spring 4.3)
    public OrderService(OrderRepository repo, PaymentClient payments) {
        this.repo = repo;
        this.payments = payments;
    }
}
```

Lombok wale `@RequiredArgsConstructor` se yahi constructor generate karwa lete hain (saare `final` fields ka).

Ek se zyada constructors hain toh Spring ko batana padta hai kaunsa use kare: ek pe `@Autowired` lagao. Agar kisi pe nahi laga aur no-arg constructor hai, toh Spring wahi use karega (aur tumhari dependencies `null` reh jayengi); no-arg bhi nahi hai toh startup error.

### Setter injection

```java nocheck
@Service
public class ReportService {
    private AuditSink audit = AuditSink.NO_OP;     // sensible default

    @Autowired(required = false)                   // optional collaborator
    public void setAuditSink(AuditSink audit) {
        this.audit = audit;
    }
}
```

Setter tab theek hai jab dependency **optional** ho (default ke saath), ya runtime pe badalni ho (rare). Mandatory dependency setter se doge toh object ek "aadhe bane" state mein exist kar sakta hai.

### Field injection

```java nocheck
@Service
public class OrderService {
    @Autowired private OrderRepository repo;       // injected by reflection after construction
    @Autowired private PaymentClient payments;
}
```

Short hai, isliye tutorials mein bahut dikhta hai. Par:

- Field `final` nahi ho sakta: object construct hone ke **baad** reflection se value set hoti hai. Immutability gayi.
- Dependencies chhupi hain. Constructor 8 parameters ka ho toh chubhta hai aur tum class todte ho; 8 `@Autowired` fields aaraam se chhup jaate hain. Constructor ek natural "class bahut kuch kar rahi hai" alarm hai.
- Unit test mein `new OrderService()` karoge toh fields `null`: ya Spring context chalao, ya Mockito `@InjectMocks` jaisa reflection jugaad. Constructor injection mein bas `new OrderService(mockRepo, mockPayments)`.
- Class Spring ke bina usable nahi rehti.
- IntelliJ bhi "Field injection is not recommended" warning deta hai.

| | Constructor | Setter | Field |
|---|---|---|---|
| `final` fields / immutability | ✓ | ✗ | ✗ |
| Mandatory deps clearly visible | ✓ | ✗ | ✗ |
| Plain unit test (`new`) | ✓ | ✓ (setter call) | ✗ (reflection) |
| Optional deps | `Optional`/`ObjectProvider` param | ✓ natural | ✓ (`required=false`) |
| Constructor cycle | Startup pe fail (achha) | Chhup jaata hai | Chhup jaata hai |
| Kab use karo | **Default, hamesha** | Optional/reconfigurable deps | Tests (`@Autowired` in test class), kuch framework hooks |

::: interview
**"Constructor injection kyun prefer karte ho?"** Teen line ka jawab: (1) dependencies `final` ho jaati hain aur object hamesha fully initialized hota hai; (2) class Spring ke bina `new` karke test ho jaati hai; (3) zyada dependencies ya circular dependency turant dikhti hain. Spring team ka official recommendation bhi yahi hai: mandatory ke liye constructor, optional ke liye setter.
:::

## `@Autowired` kaise resolve hota hai

Injection point (constructor parameter, field, setter) ke paas ek **type** hai, aur shayad ek **naam** (parameter/field ka naam) aur qualifiers. Spring ka resolution, simplified:

```mermaid
flowchart TD
    A["Injection point: type T"] --> B["Find all beans assignable to T (generics included)"]
    B --> C{"@Qualifier present?"}
    C -->|haan| D["Keep only matching qualifier"]
    C -->|nahi| E{"How many candidates?"}
    D --> E
    E -->|"0"| F["Required? fail: NoSuchBeanDefinitionException"]
    E -->|"1"| G["Inject it"]
    E -->|"more than 1"| H["@Primary, then name match, then @Priority"]
    H -->|"one winner"| G
    H -->|"still tied"| I["NoUniqueBeanDefinitionException"]
```

Step by step:

1. **Type se candidates**: saare beans jo `T` ko assign ho sakte hain. Generics bhi dekhe jaate hain: `Repository<User>` aur `Repository<Order>` alag maane jaate hain, toh generic type khud ek qualifier ki tarah kaam karta hai.
2. **`@Qualifier`** laga hai toh sirf woh candidates bachte hain jinka qualifier (ya bean name) match kare. Qualifier sabse strong signal hai, `@Primary` ko bhi beat karta hai.
3. Ek bacha → inject. Zero bache → agar dependency required hai toh failure.
4. Kai bache → tie-breakers: **`@Primary`** wala bean; phir injection point ka **naam** (field/parameter name) kisi bean name se match kare toh woh; `@Priority` (Jakarta) bhi ek tie-breaker hai. Framework 6.2 se **`@Fallback`** bhi hai, `@Primary` ka ulta: "mujhe tabhi lo jab koi aur candidate na ho".
5. Phir bhi tie → `NoUniqueBeanDefinitionException`.

```java nocheck
public interface PaymentGateway { PaymentResult charge(Money amount); }

@Component @Primary
class RazorpayGateway implements PaymentGateway { /* ... */ }

@Component
class StripeGateway implements PaymentGateway { /* ... */ }

@Service
class CheckoutService {
    private final PaymentGateway gateway;         // @Primary -> razorpayGateway
    private final PaymentGateway international;   // @Qualifier wins over @Primary

    CheckoutService(PaymentGateway gateway,
                    @Qualifier("stripeGateway") PaymentGateway international) {
        this.gateway = gateway;
        this.international = international;
    }
}
```

::: note
**Parameter names aur `-parameters`.** Name-based matching (aur `@PathVariable`, `@RequestParam` bina naam ke) ke liye compiled class mein parameter names hone chahiye. Spring Framework 6.1 se purana "debug info se naam padho" wala fallback hata diya gaya, ab `javac -parameters` flag zaroori hai. Boot ke Maven/Gradle plugins ye flag khud lagate hain; plain IntelliJ build ya custom build mein naam ka resolution toot sakta hai. Explicit `@Qualifier("...")` safe hai.
:::

### Startup failure messages jo pehchaanne chahiye

Boot ke failure analyzers error ko readable bana dete hain:

```text
***************************
APPLICATION FAILED TO START
***************************

Description:

Parameter 1 of constructor in com.acme.shop.CheckoutService required a single bean, but 2 were found:
	- razorpayGateway: defined in file [.../RazorpayGateway.class]
	- stripeGateway: defined in file [.../StripeGateway.class]

Action:

Consider marking one of the beans as @Primary, updating the consumer to accept multiple beans,
or using @Qualifier to identify the bean that should be consumed
```

Zero candidates wala message: `required a bean of type '...' that could not be found.` Aksar wajah: class scan package ke bahar hai, `@Component` lagana bhool gaye, ya bean kisi `@Profile`/`@Conditional...` ki wajah se bana hi nahi.

## Collections, `Map`, `Optional` aur `ObjectProvider`

### Saare beans ek saath: `List` aur `Map`

Ek interface ke kai implementations ho aur tumhe **sab** chahiye (rules engine, validators, strategy pattern):

```java nocheck
public interface DiscountRule {
    Optional<Money> apply(Cart cart);
}

@Component @Order(1) class FestiveSaleRule implements DiscountRule { /* ... */ }
@Component @Order(2) class FirstOrderRule implements DiscountRule { /* ... */ }
@Component @Order(3) class BankOfferRule implements DiscountRule { /* ... */ }

@Service
class PricingService {
    private final List<DiscountRule> rules;                  // all three, sorted by @Order
    private final Map<String, PaymentGateway> gatewaysByName; // key = bean name

    PricingService(List<DiscountRule> rules, Map<String, PaymentGateway> gatewaysByName) {
        this.rules = rules;
        this.gatewaysByName = gatewaysByName;
    }

    PaymentGateway gatewayFor(String code) {                  // "razorpayGateway", "stripeGateway"
        return gatewaysByName.get(code);
    }
}
```

- `List<T>` / `T[]`: saare matching beans. Order `@Order`, `Ordered` ya `@Priority` se; bina order ke registration order.
- `Map<String, T>`: key bean name. Strategy pattern ka sabse saaf Spring version: naya gateway = nayi class, `PricingService` ko chhoona bhi nahi (Open/Closed, [SOLID chapter](#/topic/lld-02)).
- `@Order` sirf **collection ke andar ka order** tay karta hai. Singletons kis order mein **banenge**, woh `@Order` se nahi, dependencies aur `@DependsOn` se tay hota hai. Ye common confusion hai.

### Optional dependencies

```java nocheck
@Service
class NotificationService {
    private final ObjectProvider<SmsSender> sms;      // resolved lazily, may be absent
    private final Optional<EmailSender> email;        // resolved now, may be empty

    NotificationService(ObjectProvider<SmsSender> sms, Optional<EmailSender> email) {
        this.sms = sms;
        this.email = email;
    }

    void notify(User u, String text) {
        email.ifPresent(e -> e.send(u.email(), text));
        sms.ifAvailable(s -> s.send(u.phone(), text)); // no bean -> silently skipped
    }
}
```

| Option | Kab |
|---|---|
| `@Autowired(required = false)` | Setter/field: bean nahi toh injection skip |
| `Optional<T>` | Constructor param: bean ho toh `Optional.of`, warna `empty()` |
| `@Nullable T` | Constructor param: bean nahi toh `null` |
| **`ObjectProvider<T>`** | Sabse flexible: `getObject()`, `getIfAvailable(...)`, `getIfUnique(...)`, `ifAvailable(...)`, `stream()`, `orderedStream()`. **Lazy** hai: bean tab resolve hota hai jab tum call karo |

`ObjectProvider` teen aur jagah kaam aata hai: prototype bean ko singleton mein har baar naya lena ([agla chapter](#/topic/spring-02)), circular dependency todna, aur "agar unique bean hai toh lo, warna default" wala logic (`getIfUnique(Default::new)`). Boot ki auto-configurations isse bahut use karti hain: "user ne customizers diye hon toh `orderedStream()` se sab laga do".

## Circular dependencies

`A` ko `B` chahiye aur `B` ko `A`. Kya hoga, ye injection style pe depend karta hai.

```mermaid
flowchart LR
    A["OrderService"] -->|needs| B["InventoryService"]
    B -->|needs| A
```

### Constructor cycle: impossible

`new OrderService(inventory)` ke liye pehle `InventoryService` chahiye, jiske liye `new InventoryService(orderService)` mein pehle `OrderService` chahiye. Murgi-anda. Spring track karta hai ki kaunse beans "currently in creation" hain; doosri baar same bean ki request aate hi `BeanCurrentlyInCreationException` aata hai. Isse koi container solve nahi kar sakta, plain Java mein bhi nahi.

### Field/setter cycle: Spring ka "early reference" trick

Field injection mein object pehle constructor se ban jaata hai, dependencies baad mein. Spring iska fayda uthata tha **three-level singleton cache** se (`DefaultSingletonBeanRegistry` mein):

| Cache | Kya rakhta hai |
|---|---|
| `singletonObjects` | Fully ready singletons |
| `earlySingletonObjects` | Bane hue par abhi adhoore (fields set nahi hue) objects ke early references |
| `singletonFactories` | Factories jo zaroorat padne pe early reference banati hain (yahin proxy bhi pehle ban sakta hai) |

Flow: `A` construct hua → uski ek factory `singletonFactories` mein daal di → `A` ke fields populate karte waqt `B` chahiye → `B` construct → `B` ko `A` chahiye → cache mein adhoora `A` mil gaya, woh inject → `B` complete → `A` complete.

Ye kaam toh karta hai, par problems hain:

- `B` ke paas ek **adhoora `A`** pahuncha. `B` ke `@PostConstruct` ne `A` ka koi method call kiya toh `A` ke fields `null` mil sakte hain.
- Proxies ke saath gadbad: agar `A` ko baad mein proxy mein wrap hona tha (`@Transactional`, `@Async`), toh `B` ke paas raw object ya alag proxy reh sakta hai. `@Async` wale beans ke saath famous error: `Bean with name 'a' has been injected into other beans [b] in its raw version as part of a circular reference, but has eventually been wrapped.`
- Design smell: do classes ek doosre ko jaanti hain = responsibilities galat bati hain.

### Boot ne default se band kiya

Spring Boot 2.6 se `spring.main.allow-circular-references=false` default hai. Field/setter cycle bhi ab startup pe fail hota hai:

```text
The dependencies of some of the beans in the application context form a cycle:

┌─────┐
|  orderService defined in file [.../OrderService.class]
↑     ↓
|  inventoryService defined in file [.../InventoryService.class]
└─────┘

Action:

Relying upon circular references is discouraged and they are prohibited by default.
```

Fixes, achhe se bure ki taraf:

1. **Redesign**: jo logic dono ko chahiye use ek teesri class mein nikalo (`StockReservationService`), dono usko use karein. Ya ek direction ko **event** bana do: `OrderService` `OrderPlacedEvent` publish kare, `InventoryService` `@EventListener` se sune. Ab `OrderService` ko inventory ka pata hi nahi.
2. **`@Lazy` injection point pe**: `OrderService(@Lazy InventoryService inventory)`. Spring ek lazy-resolution proxy inject karta hai; asli bean pehli method call pe resolve hota hai. Cycle startup pe toot jaata hai, design smell wahin rehta hai.
3. **`ObjectProvider<InventoryService>`**: same idea, explicit.
4. `spring.main.allow-circular-references=true`: last resort, purane codebase ko migrate karte waqt. Naye code mein nahi.

::: interview
**"Spring circular dependency kaise handle karta hai?"** Constructor cycle kabhi solve nahi hota (`BeanCurrentlyInCreationException`). Field/setter cycle ko Spring three-level singleton cache se early reference dekar solve karta tha, par Boot 2.6 se ye default band hai aur app fail-fast hoti hai. Sahi fix design ka hai: common logic teesri class mein, ya events; quick fix `@Lazy`/`ObjectProvider`.
:::

## Programmatic registration: `BeanRegistrar` (Framework 7)

Kabhi beans ko annotation se declare karna kaafi nahi: config file mein jitne tenants hain utne `DataSource` beans chahiye, ya ek loop mein 10 clients register karne hain. Purane tareeke:

- `GenericApplicationContext.registerBean(Class, Supplier, customizers...)` (Framework 5 se): context pe seedha.
- `ImportBeanDefinitionRegistrar`: `@Import` se, `BeanDefinition` objects ke level pe.
- `BeanDefinitionRegistryPostProcessor`: sabse low-level, poore registry pe control.

Ye sab kaam karte hain par verbose hain aur `BeanDefinition` API pe chalte hain. Spring Framework 7 ne ek naya, first-class contract diya: **`BeanRegistrar`**. Isme tum bean ka naam, type aur ek supplier dete ho, aur scope/lazy jaise options ek chhote builder se set karte ho:

```java nocheck
import org.springframework.beans.factory.BeanRegistrar;
import org.springframework.beans.factory.BeanRegistry;
import org.springframework.core.env.Environment;

class PaymentClientsRegistrar implements BeanRegistrar {

    @Override
    public void register(BeanRegistry registry, Environment env) {
        registry.registerBean("auditLog", AuditLog.class);

        registry.registerBean("razorpayClient", PaymentClient.class, spec -> spec
                .description("Razorpay client built from properties")
                .supplier(ctx -> new PaymentClient(
                        env.getProperty("payments.razorpay.url"),
                        ctx.bean(AuditLog.class))));

        if (env.matchesProfiles("dev")) {                           // conditional registration in plain code
            registry.registerBean("fakeGateway", FakeGateway.class);
        }
    }
}

@Configuration
@Import(PaymentClientsRegistrar.class)                             // how a registrar is activated
class PaymentConfig { }
```

Kyun accha hai: plain code hai (if/for loops chalte hain), type-safe supplier hai (reflection kam), aur AOT/GraalVM native image processing ke saath achhe se chalta hai. Kotlin users ke liye isi ka ek DSL version bhi hai. Interview mein itna bolna kaafi hai: "Framework 7 mein `BeanRegistrar` aaya jo programmatic, conditional, multi-bean registration ka recommended tareeka hai, `@Import` se activate hota hai."

## Demo: 100 line ka DI container

"Spring magic hai" wali feeling hatane ke liye, wahi idea plain JDK mein. Ye container:

- apne `@Component` annotation se "scan" karta hai (yahan ek fixed list of classes),
- har bean ka naam class name se banata hai,
- constructor parameters ko **type** se resolve karta hai, `@Qualifier` aur `@Primary` ke saath,
- singletons cache mein rakhta hai,
- aur "currently in creation" set se constructor cycle pakadta hai.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

// --- our own "annotations" (Spring's are the same idea) ---
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.TYPE) @interface Component {}
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.TYPE) @interface Primary {}
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.PARAMETER) @interface Qualifier { String value(); }

// --- application classes: they know NOTHING about the container ---
interface PaymentGateway { String pay(int amount); }

@Component @Primary
class RazorpayGateway implements PaymentGateway {
    public String pay(int amount) { return "razorpay charged " + amount; }
}

@Component
class StripeGateway implements PaymentGateway {
    public String pay(int amount) { return "stripe charged " + amount; }
}

@Component
class PaypalGateway implements PaymentGateway {
    public String pay(int amount) { return "paypal charged " + amount; }
}

@Component
class OrderRepository {
    private int saved = 0;
    void save() { saved++; }
    int count() { return saved; }
}

@Component
class OrderService {
    private final OrderRepository repo;
    private final PaymentGateway gateway;      // resolved by type -> @Primary wins
    private final PaymentGateway fallback;     // resolved by name via @Qualifier

    OrderService(OrderRepository repo, PaymentGateway gateway,
                 @Qualifier("stripeGateway") PaymentGateway fallback) {
        this.repo = repo;
        this.gateway = gateway;
        this.fallback = fallback;
    }

    String place(int amount) {
        repo.save();
        return gateway.pay(amount) + " | fallback ready: " + fallback.pay(0);
    }
}

@Component class Alpha { Alpha(Beta b) {} }   // a constructor cycle: Alpha -> Beta -> Alpha
@Component class Beta { Beta(Alpha a) {} }

// --- the container: definitions + singleton cache + constructor injection ---
class MiniContainer {
    private final Map<String, Class<?>> definitions = new LinkedHashMap<>(); // bean name -> class
    private final Map<String, Object> singletons = new LinkedHashMap<>();    // the singleton cache
    private final Set<String> inCreation = new LinkedHashSet<>();            // for cycle detection

    MiniContainer(Class<?>... candidates) {                // "component scan" over a fixed list
        for (Class<?> c : candidates)
            if (c.isAnnotationPresent(Component.class)) definitions.put(beanName(c), c);
    }

    static String beanName(Class<?> c) {                   // RazorpayGateway -> razorpayGateway
        String s = c.getSimpleName();
        return Character.toLowerCase(s.charAt(0)) + s.substring(1);
    }

    void refresh() {                                       // eager singletons, like ApplicationContext
        for (String name : definitions.keySet()) getBean(name);
    }

    <T> T getBean(Class<T> type) { return type.cast(getBean(resolve(type, null))); }

    Object getBean(String name) {
        Object cached = singletons.get(name);
        if (cached != null) return cached;
        if (!inCreation.add(name))
            throw new IllegalStateException("cycle: " + String.join(" -> ", inCreation) + " -> " + name);
        try {
            Constructor<?> ctor = definitions.get(name).getDeclaredConstructors()[0];
            Parameter[] params = ctor.getParameters();
            Object[] args = new Object[params.length];
            for (int i = 0; i < params.length; i++) {      // resolve every constructor argument first
                Qualifier q = params[i].getAnnotation(Qualifier.class);
                args[i] = getBean(resolve(params[i].getType(), q == null ? null : q.value()));
            }
            Object bean = ctor.newInstance(args);
            singletons.put(name, bean);
            System.out.println("created " + name);
            return bean;
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        } finally {
            inCreation.remove(name);
        }
    }

    private String resolve(Class<?> type, String qualifier) {
        if (qualifier != null) return qualifier;           // @Qualifier: pick by bean name
        List<String> candidates = new ArrayList<>();
        for (var e : definitions.entrySet())
            if (type.isAssignableFrom(e.getValue())) candidates.add(e.getKey());
        if (candidates.isEmpty()) throw new IllegalStateException("no bean of type " + type.getSimpleName());
        if (candidates.size() == 1) return candidates.get(0);
        List<String> primary = candidates.stream()
                .filter(n -> definitions.get(n).isAnnotationPresent(Primary.class)).toList();
        if (primary.size() == 1) return primary.get(0);
        throw new IllegalStateException("expected 1 " + type.getSimpleName() + " but found " + candidates);
    }
}

class Main {
    public static void main(String[] args) {
        MiniContainer ctx = new MiniContainer(
                OrderService.class, OrderRepository.class, RazorpayGateway.class, StripeGateway.class);
        ctx.refresh();
        OrderService service = ctx.getBean(OrderService.class);
        System.out.println(service.place(500));
        System.out.println("same singleton? " + (service == ctx.getBean(OrderService.class)));
        System.out.println("orders saved: " + ctx.getBean(OrderRepository.class).count());

        try {
            new MiniContainer(Alpha.class, Beta.class).refresh();
        } catch (IllegalStateException e) {
            System.out.println("startup failed, " + e.getMessage());
        }
        try {
            new MiniContainer(StripeGateway.class, PaypalGateway.class).getBean(PaymentGateway.class);
        } catch (IllegalStateException e) {
            System.out.println("startup failed, " + e.getMessage());
        }
    }
}
```

```output
created orderRepository
created razorpayGateway
created stripeGateway
created orderService
razorpay charged 500 | fallback ready: stripe charged 0
same singleton? true
orders saved: 1
startup failed, cycle: alpha -> beta -> alpha
startup failed, expected 1 PaymentGateway but found [stripeGateway, paypalGateway]
```

Output ko Spring se map karo:

- `refresh()` ne `orderService` se shuru kiya, par **pehle uski dependencies** bani (`orderRepository`, `razorpayGateway`, `stripeGateway`), phir `orderService`. Spring bhi dependency graph ke hisaab se depth-first banata hai; isiliye "creation order" `@Order` se nahi aata.
- `PaymentGateway` type ke do candidates the, `@Primary` ne Razorpay chuna; `@Qualifier("stripeGateway")` ne seedha naam se Stripe. Wahi rules jo upar flowchart mein the.
- `same singleton? true`: `singletons` map hi Spring ka `singletonObjects` hai.
- Constructor cycle `inCreation` set ne pakda, bilkul `BeanCurrentlyInCreationException` jaisa.
- Do gateways bina `@Primary` ke: `NoUniqueBeanDefinitionException` ka toy version.

Asli Spring isme kya jodta hai? `BeanDefinition` (scope, lazy, init methods), post-processors (jo `@Autowired` fields, `@PostConstruct` aur AOP proxies sambhalte hain), generics-aware type matching, `ObjectProvider`, events, aur production-grade error messages. Par core yahi hai: **definitions ka map, singletons ka map, aur reflection se constructor call**.

## Interview traps

1. **"`@Service` aur `@Component` mein kya farak hai?"** Behaviour mein kuch nahi; `@Service` meta-annotated `@Component` hai. Farak sirf intent ka. `@Repository` alag hai: exception translation. `@Controller` MVC handler detection ke liye zaroori.
2. **"`new` se bana object Spring bean hai?"** Nahi. `new OrderService(...)` container ke bahar hai: uspe `@Transactional`, `@Autowired` fields, `@PostConstruct` kuch nahi chalega. Bean sirf woh hai jo container ne banaya.
3. **`@Configuration` vs `@Component` mein `@Bean`**: full mode mein inter-bean method call singleton lautata hai, lite mode mein naya object. Parameters se inject karo toh dono mein sahi.
4. **Field injection + `final`**: possible nahi. Lombok `@RequiredArgsConstructor` + `final` fields standard pattern hai.
5. **`@Qualifier` beats `@Primary`**: primary sirf "default" hai, qualifier explicit choice.
6. **`@Order` creation order tay nahi karta**: sirf injected `List` ka order. Creation order dependencies + `@DependsOn` se.
7. **Interface pe `@Component` lagana bekaar hai**: scanner concrete classes chahta hai (Spring Data repositories alag mechanism hai).
8. **Main class galat package mein**: sibling packages scan nahi hote. `scanBasePackages` se fix ho jaata hai, par root package mein rakhna saaf hai.
9. **Circular dependency ka jawab "`allow-circular-references=true`" mat dena.** Pehle redesign/events bolo, phir `@Lazy`.
10. **`ApplicationContext` ko business code mein inject karke `getBean` karna** = service locator. Chahiye toh `ObjectProvider` ya `Map<String, T>` use karo.

## Quick recap

- **IoC** = control framework ke paas; **DI** = dependencies bahar se aana. Constructor hi class ki "shopping list" hai.
- `ApplicationContext` = `BeanFactory` + events, i18n, resources, `Environment`, auto-detected post-processors, aur **eager singletons** (wiring errors startup pe).
- Andar ek `DefaultListableBeanFactory` hai; `refresh()` pehle definitions process karta hai (`ConfigurationClassPostProcessor`), phir post-processors register, phir singletons banata hai, phir lifecycle start.
- `BeanDefinition` = recipe (class/factory method, scope, lazy, depends-on, init/destroy). Scan, `@Bean`, `@Import`, registrars sab registry mein jaate hain.
- Main class root package mein; scanner bytecode metadata padhta hai, classes load nahi karta.
- `@Repository` = exception translation; `@Controller` = MVC handler; `@Service` = sirf semantics.
- `@Configuration` full mode = CGLIB subclass, inter-bean calls singleton dete hain. Lite mode (`proxyBeanMethods = false`, Boot auto-configs) mein dependencies method parameters se lo. BFPP `@Bean` methods `static`.
- Constructor injection default: `final`, testable, cycles fail-fast. Setter optional ke liye. Field injection avoid.
- Resolution: type (generics bhi) → `@Qualifier` → `@Primary` → name match / `@Priority` (6.2+: `@Fallback`) → `NoUniqueBeanDefinitionException`.
- `List<T>`/`Map<String, T>` se saare beans (strategy pattern); `@Order` sirf collection order. Optional deps: `Optional`, `@Nullable`, `ObjectProvider` (lazy, sabse flexible).
- Constructor cycle impossible; field cycle three-level cache se solve hota tha, par Boot 2.6+ mein default band. Fix: redesign/events, phir `@Lazy`/`ObjectProvider`.
- Framework 7 `BeanRegistrar`: programmatic, conditional, loop-friendly registration, `@Import` se activate, AOT-friendly.

::: card
@q IoC aur DI mein kya farak hai?
@a IoC ek principle hai: object creation aur flow ka control framework ko de do ("don't call us, we'll call you"). DI uska ek tareeka hai jisme dependencies constructor/setter/field se bahar se di jaati hain. Servlet lifecycle ya event listeners bhi IoC hain par DI nahi. Spring container IoC container hai jo DI karta hai.
:::

::: card
@q BeanFactory aur ApplicationContext mein kya farak hai?
@a `BeanFactory` basic container hai: getBean, lazy creation, post-processors manually register. `ApplicationContext` use extend karta hai aur events, MessageSource, resource loading, Environment/profiles, post-processors ka auto-detection, aur startup pe eager singleton creation deta hai. Andar har context ek `DefaultListableBeanFactory` ko delegate karta hai. Practically hamesha ApplicationContext.
:::

::: card
@q ApplicationContext singletons ko eagerly kyun banata hai?
@a Taaki wiring ki galtiyan (missing bean, ambiguous bean, cycle, bad config) startup pe hi fail ho jaayein, pehli production request pe nahi. Cost: startup thoda slow. `@Lazy` ya `spring.main.lazy-initialization=true` se badal sakte ho, par phir errors runtime pe aate hain.
:::

::: card
@q BeanDefinition kya hai?
@a Bean ki recipe, object nahi: class ya factory method, scope, lazy-init, depends-on, constructor args/properties, primary, init/destroy method names. Component scan, `@Bean`, `@Import`, registrars sab `BeanDefinitionRegistry` mein definitions daalte hain; objects baad mein bante hain. `BeanFactoryPostProcessor` isi recipe ko badal sakta hai.
:::

::: card
@q `refresh()` ke main steps kya hain?
@a Environment prepare → BeanFactory lo → `invokeBeanFactoryPostProcessors` (yahin `@Configuration`, scan, `@Bean`, auto-config parse hote hain) → `registerBeanPostProcessors` → MessageSource, event multicaster → `onRefresh` (Boot web server create) → listeners → `finishBeanFactoryInitialization` (saare non-lazy singletons) → `finishRefresh` (SmartLifecycle start, web server listen, ContextRefreshedEvent).
:::

::: card
@q `@Component`, `@Service`, `@Repository`, `@Controller` mein farak?
@a Chaaron bean banate hain (sab `@Component` se meta-annotated). `@Service` sirf intent batata hai. `@Repository` pe exception translation lagta hai: vendor exceptions `DataAccessException` hierarchy mein badalte hain. `@Controller`/`@RestController` MVC handler detection ke liye zaroori hain. `@Configuration` `@Bean` methods rakhta hai aur default CGLIB-enhanced hota hai.
:::

::: card
@q `@Configuration` class ko CGLIB proxy kyun banaya jaata hai?
@a Full mode mein (`proxyBeanMethods = true`) Spring config class ka subclass banata hai jo har `@Bean` method intercept karta hai. Isliye ek `@Bean` method se doosre ko call karne pe naya object nahi, container ka singleton milta hai. Lite mode (`proxyBeanMethods = false` ya `@Bean` in `@Component`) mein ye nahi hota, har call naya object; wahan dependencies method parameters se lo.
:::

::: card
@q Boot ki auto-configuration classes `proxyBeanMethods = false` kyun use karti hain?
@a CGLIB subclass banana startup time aur memory khaata hai, aur AOT/native image mein extra kaam hai. Auto-configs inter-bean method calls karti hi nahi, dependencies `@Bean` method parameters se leti hain, toh proxy ki zaroorat nahi. `@AutoConfiguration` khud `proxyBeanMethods = false` set karta hai.
:::

::: card
@q Constructor injection field injection se behtar kyun hai?
@a Fields `final` ho sakte hain, object kabhi adhoora nahi hota; class bina Spring ke `new` karke test hoti hai; mandatory dependencies constructor mein saaf dikhti hain aur zyada dependencies chubhti hain; constructor cycle startup pe fail hota hai. Field injection reflection se construction ke baad hota hai, dependencies chhupata hai aur unit test mein null fields deta hai.
:::

::: card
@q Ek class ke do constructors hain. Spring kaunsa use karega?
@a Single constructor ho toh wahi, `@Autowired` optional (4.3+). Kai hon toh jispe `@Autowired` laga hai woh. Kisi pe nahi laga toh no-arg constructor use hota hai (dependencies null reh jaati hain); no-arg bhi nahi toh startup error. Isliye ek hi constructor rakhna saaf hai.
:::

::: card
@q Ek interface ke do beans hain. `@Autowired` kaunsa inject karega?
@a Pehle type se saare candidates (generics bhi dekhe jaate hain), phir `@Qualifier` filter karta hai. Ek se zyada bachein toh `@Primary`, phir field/parameter name ka bean name se match, aur `@Priority` bhi tie-breaker hai; 6.2+ mein `@Fallback` ulta kaam karta hai. Phir bhi tie toh `NoUniqueBeanDefinitionException`. `@Qualifier` `@Primary` ko beat karta hai.
:::

::: card
@q Ek interface ke saare implementations kaise inject karoge?
@a `List<T>` (ya array) se saare beans milte hain, order `@Order`/`Ordered`/`@Priority` se. `Map<String, T>` mein key bean name hoti hai, jo strategy pattern ke liye perfect hai: code se gateway/handler chuno, naya implementation = nayi class, consumer unchanged. `@Order` sirf collection ka order tay karta hai, creation order nahi.
:::

::: card
@q `ObjectProvider` kya hai aur kab use karte ho?
@a Ek lazy handle jo bean ko tab resolve karta hai jab tum maango: `getObject`, `getIfAvailable`, `getIfUnique`, `ifAvailable`, `orderedStream`. Use: optional dependency, prototype bean har baar naya lena, circular dependency todna, aur "unique bean ho toh woh warna default". Boot auto-configs customizers ke liye ise bahut use karti hain.
:::

::: card
@q Constructor circular dependency Spring solve kyun nahi kar sakta?
@a `A` banane ke liye `B` ka object chahiye aur `B` banane ke liye `A` ka: dono constructor ek doosre ke complete hone ka wait karenge. Spring "currently in creation" beans track karta hai aur `BeanCurrentlyInCreationException` deta hai. Plain Java mein bhi ye impossible hai, isliye ise fail-fast design signal maano.
:::

::: card
@q Field/setter circular dependency Spring kaise solve karta tha?
@a Three-level singleton cache se: `singletonObjects` (ready), `earlySingletonObjects` (adhoore early references), `singletonFactories` (early reference banane wali factories, proxy bhi yahin ban sakta hai). `A` construct hote hi uska early reference expose hota hai, `B` ko wahi adhoora `A` mil jaata hai. Risk: adhoora object use hona aur proxy mismatch (`@Async` ka "raw version" error).
:::

::: card
@q Spring Boot circular dependencies ko default mein kyun reject karta hai?
@a Boot 2.6 se `spring.main.allow-circular-references=false` default hai, kyunki cycle design smell hai aur early-reference trick adhoore objects aur proxy bugs laati hai. Fix order: logic teesri class mein nikalo ya events use karo, phir `@Lazy`/`ObjectProvider` injection point pe; property ko `true` karna sirf migration ka last resort.
:::

::: card
@q Bean overriding kya hai aur Boot mein kya hota hai?
@a Do bean definitions ka same naam ho toh plain Spring baad wali se purani replace kar deta hai. Boot ise default se band rakhta hai (`spring.main.allow-bean-definition-overriding=false`) aur startup `BeanDefinitionOverrideException` se fail hota hai, kyunki silent replace aksar bug hota hai. Default replace karna ho toh `@ConditionalOnMissingBean` pattern use karo.
:::

::: card
@q Framework 7 ka `BeanRegistrar` kya hai?
@a Programmatic bean registration ka naya first-class contract: `register(BeanRegistry registry, Environment env)` mein naam, type aur supplier se beans register karo, scope/lazy/description builder se. Plain code hai toh loops aur conditions chalte hain, `@Import` se activate hota hai, aur AOT/native ke saath achhe se chalta hai. Purane `ImportBeanDefinitionRegistrar`/`registerBean` se simpler.
:::

::: card
@q Service Locator aur DI mein kya farak hai, aur `getBean()` business code mein kyun avoid karte hain?
@a Service locator mein class khud registry se dependency maangti hai (`context.getBean(X.class)`), toh dependency chhupi rehti hai, class container se coupled hoti hai aur test mushkil. DI mein dependency constructor se aati hai, saaf dikhti hai. Dynamic choice chahiye toh `Map<String, T>` ya `ObjectProvider` inject karo.
:::

::: quiz
@q `@Configuration(proxyBeanMethods = false)` class mein `@Bean PaymentClient client() { return new PaymentClient(pool()); }` likha hai aur `pool()` bhi ek `@Bean` method hai. Kya hoga?
@options
- `client` ko container ka singleton `pool` milega
- `pool()` ek plain Java call hai, ek naya `ConnectionPool` banega jo container ke bahar hai
- Startup error aayega
- `pool` prototype ban jaayega
@answer 2
@explain Lite mode mein koi CGLIB interception nahi, toh method call normal Java call hai aur har baar naya object. Fix: `client(ConnectionPool pool)` parameter se lo.
:::

::: quiz
@q `PaymentGateway` ke do beans hain: `razorpayGateway` (`@Primary`) aur `stripeGateway`. Constructor parameter `@Qualifier("stripeGateway") PaymentGateway gw` ko kya milega?
@options
- `razorpayGateway`, kyunki `@Primary` sabse strong hai
- `stripeGateway`
- `NoUniqueBeanDefinitionException`
- Dono ka `List`
@answer 2
@explain `@Qualifier` candidates ko pehle hi filter kar deta hai, `@Primary` sirf tab kaam aata hai jab filter ke baad bhi kai candidates bachein.
:::

::: quiz
@q Boot app ki main class `com.acme.shop.ShopApplication` mein hai. Kaunsi class component scan mein **nahi** milegi?
@options
- `com.acme.shop.order.OrderService`
- `com.acme.shop.ShopController`
- `com.acme.common.ClockConfig`
- `com.acme.shop.payment.razorpay.RazorpayClient`
@answer 3
@explain Default base package main class ka package hai (`com.acme.shop`) aur uske sub-packages. `com.acme.common` sibling package hai, scan nahi hota.
:::

::: quiz
@q Field injection ke baare mein kaunsi baat **galat** hai?
@options
- Field `final` nahi ho sakta
- Dependencies construction ke baad reflection se set hoti hain
- Field injection mein constructor cycle jaisa koi cycle kabhi possible nahi
- Bina Spring ke unit test mein fields `null` rehte hain
@answer 3
@explain Field injection mein bhi cycle possible hai (A field B, B field A). Pehle Spring ise early references se solve kar deta tha; Boot 2.6+ mein ye default se startup failure hai.
:::

::: quiz
@q `List<DiscountRule>` inject kiya, teen beans pe `@Order(3)`, `@Order(1)`, `@Order(2)` lage hain. `@Order` kya control karta hai?
@options
- Beans kis order mein create honge
- Sirf injected list ke andar ka order
- Beans kis order mein destroy honge
- Kaunsa bean `@Primary` hai
@answer 2
@explain `@Order` collection injection (aur filters/advices) ka order tay karta hai. Singleton creation order dependencies aur `@DependsOn` se aata hai.
:::

::: quiz
@q Boot 4 app mein `OrderService` constructor se `InventoryService` leta hai aur `InventoryService` constructor se `OrderService`. Startup pe kya hoga?
@options
- Spring early reference se dono jod dega
- Ek bean null inject hoga
- Startup fail, cycle report ke saath
- Dono prototype ban jaayenge
@answer 3
@explain Constructor cycle kabhi solve nahi ho sakta, aur Boot circular references ko waise bhi default se reject karta hai. Fix: redesign/events, ya `@Lazy`/`ObjectProvider` ek injection point pe.
:::

::: quiz
@q `ApplicationContext` aur plain `BeanFactory` mein sabse practical farak kya hai?
@options
- `BeanFactory` singletons support nahi karta
- `ApplicationContext` post-processors auto-detect karta hai aur singletons startup pe eagerly banata hai
- `ApplicationContext` DI nahi karta, sirf events deta hai
- `BeanFactory` sirf XML config padhta hai
@answer 2
@explain Plain `BeanFactory` lazy hai aur `BeanPostProcessor`s manually register karne padte hain (warna `@Autowired`/AOP nahi chalte). Context eager singletons, events, i18n, resources aur Environment deta hai.
:::

::: quiz
@q `@Configuration` classes ko `@Bean` methods ke beech singleton guarantee kaise milti hai?
@options
- Java compiler `@Bean` methods ko cache karta hai
- Spring config class ka CGLIB subclass banata hai jo `@Bean` method calls intercept karke container se bean lauta deta hai
- Har `@Bean` method `synchronized` ho jaata hai
- `@Bean` methods ko static bana diya jaata hai
@answer 2
@explain Full mode mein enhanced subclass pehle container mein existing singleton dhoondhta hai. Isliye full mode config class `final` nahi ho sakti.
:::

::: quiz
@q Ek optional `SmsSender` dependency constructor se leni hai, aur bean na ho toh kuch skip karna hai, plus resolution lazy chahiye. Best choice?
@options
- `@Autowired SmsSender sms` field
- `ObjectProvider<SmsSender>` constructor parameter
- `context.getBean(SmsSender.class)` method ke andar
- `@Primary SmsSender`
@answer 2
@explain `ObjectProvider` lazy hai aur `ifAvailable`/`getIfAvailable` deta hai. `getBean` service locator hai aur bean na ho toh exception.
:::

::: quiz
@q Framework 7 ke `BeanRegistrar` ko activate karne ka standard tareeka kya hai?
@options
- Class pe `@Component` lagao
- `@Configuration` class pe `@Import(MyRegistrar.class)`
- `META-INF/spring.factories` mein likho
- `@EnableBeanRegistrar` annotation
@answer 2
@explain `BeanRegistrar` implementation ko `@Import` kiya jaata hai; uska `register(BeanRegistry, Environment)` programmatically beans register karta hai.
:::
