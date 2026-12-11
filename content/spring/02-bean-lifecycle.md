# Bean lifecycle & scopes

[Pichle chapter](#/topic/spring-01) mein container ne beans banaye aur jode. Par "bana diya" ek line nahi hai: constructor aur "bean ready" ke beech Spring kam se kam aath kaam karta hai, aur shutdown pe teen aur. Interview mein ye sawal seedha bhi aata hai ("bean lifecycle explain karo") aur chhupke bhi: "`@PostConstruct` mein `@Transactional` method call kiya, transaction kyun nahi laga?", "prototype bean singleton mein inject kiya, har baar naya kyun nahi mila?", "pod band hote waqt in-flight requests fail kyun ho rahi thi?", "singleton bean thread-safe hai?". Is chapter mein: lifecycle ka har step aur uska asli Spring class, `BeanFactoryPostProcessor` vs `BeanPostProcessor`, saare scopes, prototype-into-singleton problem ke teen fixes, lazy init, `SmartLifecycle` aur graceful shutdown, aur singletons ki thread safety. Beech mein ek runnable simulation hai jo callbacks ka exact order print karta hai.

## Bada picture

Do lifecycles hain, inhe mix mat karna:

1. **Container ka lifecycle**: `refresh()` se startup, `close()` se shutdown ([spring-01](#/topic/spring-01) mein `refresh()` ke steps dekhe the).
2. **Ek bean ka lifecycle**: `refresh()` ke `finishBeanFactoryInitialization` step ke andar har singleton ke saath jo hota hai.

Ek singleton bean ka poora safar:

```mermaid
flowchart TD
    A["BeanDefinition ready (BFPPs already ran)"] --> B["1. Instantiate: constructor or factory method"]
    B --> C["2. Populate: @Autowired fields/setters, @Value"]
    C --> D["3. Aware callbacks: BeanName, BeanClassLoader, BeanFactory"]
    D --> E["4. BPP before-init: ApplicationContextAware, @PostConstruct"]
    E --> F["5. InitializingBean.afterPropertiesSet"]
    F --> G["6. Custom init-method"]
    G --> H["7. BPP after-init: AOP proxy created here"]
    H --> I["8. Ready: stored in singleton cache, injected everywhere"]
    I --> J["Shutdown: @PreDestroy, DisposableBean.destroy, destroy-method"]
```

Is chain ko ek line mein yaad rakho: **construct → inject → aware → (BPP before + @PostConstruct) → afterPropertiesSet → init-method → (BPP after = proxy) → use → @PreDestroy → destroy → destroy-method.**

## Phase 0: `BeanFactoryPostProcessor` (recipe badalna)

Koi bhi bean object banne se pehle, `refresh()` saare **`BeanFactoryPostProcessor`** (BFPP) chalata hai. BFPP objects ko nahi, **bean definitions** ko dekhta aur badalta hai.

```java nocheck
public interface BeanFactoryPostProcessor {
    void postProcessBeanFactory(ConfigurableListableBeanFactory beanFactory) throws BeansException;
}

// A sub-interface that runs even earlier and may ADD new definitions
public interface BeanDefinitionRegistryPostProcessor extends BeanFactoryPostProcessor {
    void postProcessBeanDefinitionRegistry(BeanDefinitionRegistry registry) throws BeansException;
}
```

Asli examples jo har Boot app mein chalte hain:

| BFPP | Kaam |
|---|---|
| `ConfigurationClassPostProcessor` (registry post-processor) | `@Configuration`, `@ComponentScan`, `@Import`, `@Bean` parse karke definitions register karta hai. Boot auto-config bhi isi raste aati hai |
| `PropertySourcesPlaceholderConfigurer` | Definitions mein `${...}` placeholders resolve karta hai |
| Spring Data ka repositories registrar | Repository interfaces ke liye definitions banata hai |

Ek custom BFPP example: kisi package ke saare beans lazy kar do.

```java nocheck
@Configuration
class LazyAdminBeansConfig {

    @Bean
    static BeanFactoryPostProcessor lazyAdminBeans() {         // static: needed very early
        return beanFactory -> {
            for (String name : beanFactory.getBeanDefinitionNames()) {
                BeanDefinition bd = beanFactory.getBeanDefinition(name);
                String cls = bd.getBeanClassName();
                if (cls != null && cls.startsWith("com.acme.shop.admin.")) {
                    bd.setLazyInit(true);                       // changes the recipe, no object exists yet
                }
            }
        };
    }
}
```

::: warn
BFPP ke andar kabhi `beanFactory.getBean(...)` mat karna. Us waqt baaki BFPPs aur saare BPPs ready nahi hain, toh jo bean tum bana doge woh `@Autowired`, placeholders aur proxies ke bina adhoora ban sakta hai. BFPP sirf definitions ke saath khele.
:::

## Ek singleton ka janam, step by step

### 1. Instantiation

Container constructor (ya `@Bean` factory method) call karta hai. **Constructor injection yahin hota hai**: arguments resolve karke `new`. Is step se pehle ek special hook bhi hai (`InstantiationAwareBeanPostProcessor.postProcessBeforeInstantiation`) jo chahe toh khud object lauta ke normal creation skip kar de, par tum ise kabhi likhoge nahi; framework internals ke liye hai.

Field-injected cycles ke liye isi waqt Spring adhoore object ka "early reference" expose karta hai ([spring-01 circular dependencies](#/topic/spring-01)).

### 2. Populate properties

Ab `@Autowired` fields aur setters, aur `@Value` fields bharte hain. Ye kaam `AutowiredAnnotationBeanPostProcessor` karta hai: woh bhi ek BPP hai, bas iska hook "properties set karne" wala hai. Isliye constructor ke andar tum field-injected dependency use nahi kar sakte: woh abhi `null` hai.

```java nocheck
@Service
class ReportService {
    @Autowired private ReportRepository repo;

    ReportService() {
        repo.count();          // NullPointerException: fields are injected AFTER the constructor
    }
}
```

### 3. Aware callbacks

Agar bean kuch "infrastructure" jaanna chahta hai, toh `*Aware` interfaces implement karta hai:

| Interface | Kya milta hai | Kaun call karta hai |
|---|---|---|
| `BeanNameAware` | apna bean name | factory khud, direct |
| `BeanClassLoaderAware` | class loader | factory khud, direct |
| `BeanFactoryAware` | `BeanFactory` | factory khud, direct |
| `EnvironmentAware`, `ResourceLoaderAware`, `ApplicationEventPublisherAware`, `MessageSourceAware`, `ApplicationContextAware` | context ki services | `ApplicationContextAwareProcessor` (ek BPP, step 4 mein) |

Pehle teen seedhe factory call karti hai, baaki ek BPP ke through. Practically aaj kal ye sab cheezein constructor se inject karna behtar hai (`ApplicationEventPublisher`, `Environment` sab injectable hain); `*Aware` framework-style code mein milta hai.

### 4. `BeanPostProcessor` before-init + `@PostConstruct`

Har registered BPP ka `postProcessBeforeInitialization(bean, name)` chalta hai. Do important cheezein isi step mein hoti hain:

- `ApplicationContextAwareProcessor` context-wale Aware callbacks deta hai.
- `CommonAnnotationBeanPostProcessor` **`@PostConstruct`** methods call karta hai. Haan, `@PostConstruct` ek BPP ke andar se chalta hai, koi alag magic nahi.

### 5 & 6. `afterPropertiesSet` aur custom init-method

Phir `InitializingBean.afterPropertiesSet()` (agar bean ne implement kiya), aur uske baad `@Bean(initMethod = "start")` wala custom method.

Teen init hooks kyun? History. Kaunsa kab:

| Hook | Kab use karo |
|---|---|
| `@PostConstruct` (`jakarta.annotation`) | **Default choice** for your own classes. Standard annotation, Spring interface se coupling nahi |
| `InitializingBean` | Framework/library code jo annotations pe depend nahi karna chahta |
| `@Bean(initMethod = "...")` | Third-party class jisme tum annotation nahi laga sakte |

Teeno ek bean pe hon toh order fixed hai: `@PostConstruct` → `afterPropertiesSet` → init-method.

### 7. `BeanPostProcessor` after-init: proxies yahin bante hain

Har BPP ka `postProcessAfterInitialization(bean, name)` chalta hai, aur ye method **doosra object lauta sakta hai**. Spring AOP ka auto-proxy creator (`AnnotationAwareAspectJAutoProxyCreator`, `AbstractAutoProxyCreator` ka subclass) yahin dekhta hai ki bean pe koi advice lagti hai ya nahi (`@Transactional`, `@Cacheable`, tumhare `@Aspect`), aur lagti hai toh bean ko proxy mein wrap karke **proxy** lauta deta hai. Container cache mein proxy rakhta hai, aur baaki beans ko proxy hi inject hota hai. ([AOP chapter](#/topic/spring-05) mein proxies ka poora detail.)

Iska ek bahut practical nateeja:

::: warn
**`@PostConstruct` mein proxy nahi hota.** Step 4 mein tum raw object ke andar ho, proxy step 7 mein banega. `@PostConstruct` se `this.loadCache()` call kiya jo `@Transactional` hai, toh koi transaction nahi lagega (aur `@Async` method sync chalega). Fix: startup ka kaam `ApplicationReadyEvent` listener mein karo (tab tak sab proxies ready hain aur app traffic ke liye ready hai), ya `TransactionTemplate` use karo.
:::

### 8. Ready, aur "sab singletons ke baad" wale hooks

Bean singleton cache mein chala gaya. Jab **saare** non-lazy singletons ban jaate hain, tab:

1. `SmartInitializingSingleton.afterSingletonsInstantiated()`: un beans ke liye jo "baaki sab ready hon tab kuch karna hai" (jaise saare `@EventListener` methods ko register karna).
2. `SmartLifecycle.start()` phase order mein (web server yahin listen shuru karta hai).
3. `ContextRefreshedEvent`.
4. Boot ke apne events: `ApplicationStartedEvent`, phir `ApplicationRunner`/`CommandLineRunner` beans, phir **`ApplicationReadyEvent`**.

Startup pe cache warm-up ya "ek baar chalao" jaisa kaam `ApplicationReadyEvent` ya `ApplicationRunner` mein rakho, `@PostConstruct` mein nahi: `@PostConstruct` mein bhaari kaam startup block karta hai aur proxies bhi nahi hote.

### Destruction

`context.close()` (ya JVM shutdown hook, jo `SpringApplication` khud register karta hai) pe:

1. `ContextClosedEvent` publish.
2. `SmartLifecycle.stop()` **ulte** phase order mein (graceful shutdown yahin).
3. Singletons destroy, **creation ke ulte order** mein (jo bean doosre pe depend karta hai, woh pehle destroy hota hai, taaki uski dependency abhi zinda ho). Har bean pe: `@PreDestroy` → `DisposableBean.destroy()` → custom destroy-method.

`@Bean` methods ke liye destroy-method **inferred** hota hai: agar returned object ka public no-arg `close()` ya `shutdown()` method hai (jaise `HikariDataSource.close()`, `ExecutorService.shutdown()`), Spring use khud call kar deta hai. Kabhi ye nahi chahiye (object kisi aur ka hai) toh `@Bean(destroyMethod = "")`.

::: note
**Prototype beans ke destroy callbacks kabhi nahi chalte.** Container prototype bana ke de deta hai aur bhool jaata hai; uska `@PreDestroy` call nahi hoga. Prototype mein koi resource (file, connection) hai toh clean-up ki zimmedari tumhari.
:::

## Demo: lifecycle order simulation

Ye toy container Spring ke wahi contracts (apne chhote versions) use karta hai: ek BPP `@PostConstruct` chalata hai (jaise `CommonAnnotationBeanPostProcessor`), doosra after-init mein JDK proxy banata hai (jaise auto-proxy creator). Neeche prototype-into-singleton problem bhi hai, jo agle sections mein samjhenge.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.function.*;

// Toy versions of Spring's callback contracts
@Retention(RetentionPolicy.RUNTIME) @interface PostConstruct {}
@Retention(RetentionPolicy.RUNTIME) @interface PreDestroy {}
interface BeanNameAware { void setBeanName(String name); }
interface InitializingBean { void afterPropertiesSet(); }
interface DisposableBean { void destroy(); }
interface BeanPostProcessor {
    default Object before(Object bean, String name) { return bean; }
    default Object after(Object bean, String name) { return bean; }
}

interface PaymentClient { String charge(int amount); }

class RazorpayClient implements PaymentClient, BeanNameAware, InitializingBean, DisposableBean {
    private int timeoutMs;
    RazorpayClient() { System.out.println(" 1. constructor (instantiate)"); }
    void setTimeoutMs(int t) { timeoutMs = t; System.out.println(" 2. setter injection (populate), timeout=" + t); }
    public void setBeanName(String name) { System.out.println(" 3. BeanNameAware -> " + name); }
    @PostConstruct void warmUp() { System.out.println(" 5. @PostConstruct"); }
    public void afterPropertiesSet() { System.out.println(" 6. InitializingBean.afterPropertiesSet"); }
    void customInit() { System.out.println(" 7. @Bean(initMethod) customInit"); }
    public String charge(int amount) { return "charged " + amount + " (timeout " + timeoutMs + " ms)"; }
    @PreDestroy void flush() { System.out.println(" a. @PreDestroy"); }
    public void destroy() { System.out.println(" b. DisposableBean.destroy"); }
    void customClose() { System.out.println(" c. @Bean(destroyMethod) customClose"); }
}

// Plays the part of CommonAnnotationBeanPostProcessor (@PostConstruct runs inside "before")
class AnnotationCallbacks implements BeanPostProcessor {
    public Object before(Object bean, String name) {
        System.out.println(" 4. BeanPostProcessor.before");
        for (Method m : bean.getClass().getDeclaredMethods())
            if (m.isAnnotationPresent(PostConstruct.class)) invoke(m, bean);
        return bean;
    }
    static void invoke(Method m, Object bean) {
        try { m.invoke(bean); } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }
}

// Plays the part of the auto-proxy creator: wraps the bean AFTER init
class LoggingProxyCreator implements BeanPostProcessor {
    public Object after(Object bean, String name) {
        System.out.println(" 8. BeanPostProcessor.after -> wrap in proxy");
        InvocationHandler h = (proxy, method, args) -> {
            System.out.println("    [proxy] before " + method.getName());
            return method.invoke(bean, args);
        };
        return Proxy.newProxyInstance(bean.getClass().getClassLoader(), bean.getClass().getInterfaces(), h);
    }
}

class Main {
    static RazorpayClient raw;                              // the container keeps the target for destroy

    static Object createBean(String name, List<BeanPostProcessor> bpps) {
        raw = new RazorpayClient();                         // instantiate
        raw.setTimeoutMs(2000);                             // populate properties
        raw.setBeanName(name);                              // Aware callbacks
        Object bean = raw;
        for (BeanPostProcessor p : bpps) bean = p.before(bean, name);
        raw.afterPropertiesSet();                           // InitializingBean
        raw.customInit();                                   // init-method
        for (BeanPostProcessor p : bpps) bean = p.after(bean, name);
        return bean;                                        // what the container stores and injects
    }

    static void destroyBean(RazorpayClient raw) {
        for (Method m : raw.getClass().getDeclaredMethods())
            if (m.isAnnotationPresent(PreDestroy.class)) AnnotationCallbacks.invoke(m, raw);
        raw.destroy();
        raw.customClose();
    }

    // --- prototype into singleton ---
    static int created = 0;
    static class Cart { final int id = ++created; }
    static class CheckoutService {                          // a singleton
        private final Cart injectedOnce;                    // like @Autowired Cart (prototype)
        private final Supplier<Cart> provider;              // like ObjectProvider<Cart>
        CheckoutService(Cart cart, Supplier<Cart> provider) { this.injectedOnce = cart; this.provider = provider; }
        String handle() { return "injected cart #" + injectedOnce.id + ", provider cart #" + provider.get().id; }
    }

    public static void main(String[] args) {
        System.out.println("startup:");
        List<BeanPostProcessor> bpps = List.of(new AnnotationCallbacks(), new LoggingProxyCreator());
        PaymentClient client = (PaymentClient) createBean("razorpayClient", bpps);
        System.out.println(" 9. ready, injected object is a proxy: " + Proxy.isProxyClass(client.getClass()));
        System.out.println(client.charge(499));
        System.out.println("shutdown (context.close):");
        destroyBean(raw);

        System.out.println("prototype into singleton:");
        CheckoutService checkout = new CheckoutService(new Cart(), Cart::new);
        for (int request = 1; request <= 3; request++)
            System.out.println(" request " + request + ": " + checkout.handle());
    }
}
```

```output
startup:
 1. constructor (instantiate)
 2. setter injection (populate), timeout=2000
 3. BeanNameAware -> razorpayClient
 4. BeanPostProcessor.before
 5. @PostConstruct
 6. InitializingBean.afterPropertiesSet
 7. @Bean(initMethod) customInit
 8. BeanPostProcessor.after -> wrap in proxy
 9. ready, injected object is a proxy: true
    [proxy] before charge
charged 499 (timeout 2000 ms)
shutdown (context.close):
 a. @PreDestroy
 b. DisposableBean.destroy
 c. @Bean(destroyMethod) customClose
prototype into singleton:
 request 1: injected cart #1, provider cart #2
 request 2: injected cart #1, provider cart #3
 request 3: injected cart #1, provider cart #4
```

Teen cheezein dekho:

- Step 5 (`@PostConstruct`) step 4 ke **andar** se chala, kyunki woh BPP ka kaam hai.
- Step 8 ke baad container ke paas jo object hai woh proxy hai, raw `RazorpayClient` nahi. `client.charge()` pehle proxy se guzarta hai. Steps 5–7 ke dauraan proxy exist hi nahi karta tha.
- Destroy raw target pe chalta hai, `@PreDestroy` → `destroy` → destroy-method order mein.

## `BeanPostProcessor` deep dive

```java nocheck
public interface BeanPostProcessor {
    default Object postProcessBeforeInitialization(Object bean, String beanName) throws BeansException {
        return bean;
    }
    default Object postProcessAfterInitialization(Object bean, String beanName) throws BeansException {
        return bean;
    }
}
```

Spring ki lagbhag har annotation-driven feature ek BPP hai:

| BPP | Kya karta hai |
|---|---|
| `AutowiredAnnotationBeanPostProcessor` | `@Autowired`, `@Value`, `@Inject` fields/methods inject |
| `CommonAnnotationBeanPostProcessor` | `@PostConstruct`, `@PreDestroy`, `@Resource` |
| `ApplicationContextAwareProcessor` | context-wale `*Aware` callbacks |
| `AnnotationAwareAspectJAutoProxyCreator` | AOP proxies (`@Aspect`, `@Transactional`, `@Cacheable`...) |
| `AsyncAnnotationBeanPostProcessor` | `@Async` ke liye proxy |
| `ScheduledAnnotationBeanPostProcessor` | `@Scheduled` methods ko scheduler mein register |
| `PersistenceExceptionTranslationPostProcessor` | `@Repository` exception translation proxy |
| `ConfigurationPropertiesBindingPostProcessor` (Boot) | `@ConfigurationProperties` beans mein properties bind |

Custom BPP ka ek realistic use: apne annotation wale beans ko wrap karna ya validate karna.

```java nocheck
@Component
class SlowInitReporter implements BeanPostProcessor {
    private final Map<String, Long> started = new ConcurrentHashMap<>();

    @Override
    public Object postProcessBeforeInitialization(Object bean, String name) {
        started.put(name, System.nanoTime());
        return bean;
    }

    @Override
    public Object postProcessAfterInitialization(Object bean, String name) {
        Long t0 = started.remove(name);
        if (t0 != null) {
            long ms = (System.nanoTime() - t0) / 1_000_000;
            if (ms > 500) log.warn("bean {} took {} ms to initialise", name, ms);   // measures init callbacks only
        }
        return bean;
    }
}
```

### "not eligible for getting processed by all BeanPostProcessors"

Log mein ye warning dekhi hai?

```text
Bean 'auditRepository' of type [com.acme.AuditRepository] is not eligible for getting processed by all
BeanPostProcessors (for example: not eligible for auto-proxying)
```

Wajah: BPPs baaki beans se **pehle** bante hain (`registerBeanPostProcessors` step). Agar tumhare BPP ne constructor mein `AuditRepository` maanga, toh `AuditRepository` ko bhi us jaldi waqt banna pada, jab auto-proxy creator jaise BPPs abhi registered nahi the. Nateeja: `AuditRepository` pe `@Transactional` chupchaap kaam nahi karega. Fix: BPP mein dependencies kam se kam rakho, aur zaroori ho toh `ObjectProvider`/`@Lazy` se lo; BPP ko `@Bean` se register kar rahe ho toh method `static` rakho.

### BFPP vs BPP

| | `BeanFactoryPostProcessor` | `BeanPostProcessor` |
|---|---|---|
| Kis pe kaam karta hai | Bean **definitions** (recipe) | Bean **instances** (objects) |
| Kab chalta hai | Koi bhi normal bean banne se pehle, ek baar | Har bean ke init ke aas-paas, har bean ke liye |
| Object badal sakta hai? | Nahi (objects hain hi nahi) | Haan, after-init mein proxy/wrapper lauta sakta hai |
| Examples | `ConfigurationClassPostProcessor`, placeholder configurer | `@Autowired`, `@PostConstruct`, AOP proxies, `@Async` |
| `@Bean` method | `static` rakho | Dependencies kam rakho |

::: interview
**"BeanPostProcessor aur BeanFactoryPostProcessor mein farak?"** BFPP recipe badalta hai, BPP bana hua object. BFPP startup pe ek baar sab definitions ke upar chalta hai (jaise `@Configuration` parsing, `${}` placeholders). BPP har bean ke initialization ke pehle aur baad chalta hai, aur after-init mein bean ko proxy se replace kar sakta hai: `@Transactional` aur `@Async` isi tarah kaam karte hain.
:::

## Scopes

Scope tay karta hai ki ek bean definition se **kitne objects** banenge aur kab tak jiyenge.

| Scope | Kitne instances | Kahan valid | Destroy callbacks |
|---|---|---|---|
| `singleton` (default) | Ek per container (per bean definition) | Har jagah | ✓ (context close pe) |
| `prototype` | Har injection / `getBean` pe naya | Har jagah | ✗ |
| `request` | Ek per HTTP request | Web app | ✓ (request end pe) |
| `session` | Ek per HTTP session | Web app | ✓ (session end pe) |
| `application` | Ek per `ServletContext` | Web app | ✓ |
| `websocket` | Ek per WebSocket session | STOMP/WebSocket | ✓ |

### Spring singleton ≠ GoF Singleton

GoF Singleton pattern (`private` constructor + `static getInstance()`) poore classloader mein ek instance guarantee karta hai. Spring singleton sirf itna kehta hai: **is container mein, is bean definition ka ek instance**. Toh:

- Same class ke do `@Bean` methods = do "singletons".
- Do application contexts (parent-child, ya tests mein alag contexts) = alag instances.
- Tum `new` karke us class ka aur object bhi bana sakte ho.

### Request aur session scope

```java nocheck
@Component
@RequestScope                       // = @Scope(value = "request", proxyMode = ScopedProxyMode.TARGET_CLASS)
class RequestContext {
    private String tenantId;
    private String correlationId;
    // getters/setters
}

@Service
class InvoiceService {              // singleton
    private final RequestContext ctx;   // actually a proxy: each call goes to THIS request's instance

    InvoiceService(RequestContext ctx) { this.ctx = ctx; }

    Invoice create(Order o) {
        return new Invoice(o, ctx.getTenantId());
    }
}
```

Singleton `InvoiceService` startup pe ek baar bana, tab koi HTTP request thi hi nahi. Toh use asli `RequestContext` kaise mile? `@RequestScope` default mein **scoped proxy** inject karta hai: ek CGLIB proxy jo har method call pe current request (thread-bound `RequestAttributes`) se sahi instance dhoondhta hai. Same trick `@SessionScope` aur `@ApplicationScope` mein.

Kuch practical baatein:

- Request scope ko request thread ke bahar (jaise `@Async` method ya naye thread mein) access karoge toh `IllegalStateException: No thread-bound request found` aata hai. Request data chahiye toh explicitly pass karo.
- Session scope + kai server instances: session ek server ki memory mein hai. Load balancer doosre pod pe bhej de toh session gayab. Ya sticky sessions, ya Spring Session (Redis/JDBC) se externalize karo. Stateless JWT ([security chapter](#/topic/spring-11)) isi wajah se popular hai.
- `application` scope vs singleton: application scope `ServletContext` ka attribute hai (ek web app ke saare contexts mein shared), singleton sirf ek `ApplicationContext` ka. Practically almost same.

## Prototype-into-singleton problem

Ye classic interview question hai. `ShoppingCart` prototype hai (har user ka alag chahiye), aur singleton `CheckoutService` mein inject kiya:

```java nocheck
@Component
@Scope("prototype")
class ShoppingCart {
    private final List<Item> items = new ArrayList<>();
    void add(Item i) { items.add(i); }
}

@Service
class CheckoutService {
    private final ShoppingCart cart;          // injected ONCE, when CheckoutService was created

    CheckoutService(ShoppingCart cart) { this.cart = cart; }

    void addToCart(Item i) { cart.add(i); }   // every user writes into the SAME cart!
}
```

Prototype ka matlab hai "jab bhi container se maango, naya do". Par singleton container se **ek hi baar** maangta hai: apni creation ke waqt. Uske baad woh ek hi cart pakad ke baitha hai. Demo output mein yahi dikha: `injected cart #1` teeno requests mein same.

Teen fixes:

**Fix 1: `ObjectProvider` (sabse saaf)**

```java nocheck
@Service
class CheckoutService {
    private final ObjectProvider<ShoppingCart> carts;

    CheckoutService(ObjectProvider<ShoppingCart> carts) { this.carts = carts; }

    Order checkout(List<Item> items) {
        ShoppingCart cart = carts.getObject();     // a NEW prototype instance on every call
        items.forEach(cart::add);
        return cart.toOrder();
    }
}
```

`jakarta.inject.Provider<T>` bhi same kaam karta hai (`get()`), agar Spring-specific type se bachna ho.

**Fix 2: `@Lookup` method injection**

```java nocheck
@Service
abstract class CheckoutService {

    @Lookup
    protected abstract ShoppingCart newCart();     // Spring's CGLIB subclass implements this: getBean(ShoppingCart)

    Order checkout(List<Item> items) {
        ShoppingCart cart = newCart();
        items.forEach(cart::add);
        return cart.toOrder();
    }
}
```

Spring is class ka CGLIB subclass banata hai jo `newCart()` ko override karke har call pe container se naya bean laata hai. Limitation: sirf component-scanned classes pe kaam karta hai, `@Bean` factory methods se bane beans pe nahi (wahan object tum khud `new` karte ho). Class aur method `final`/`private` nahi ho sakte.

**Fix 3: scoped proxy**

```java nocheck
@Component
@Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)
class ShoppingCart { /* ... */ }
```

Ab singleton ko proxy milta hai jo **har method call** pe naya target banata hai. Ye trap hai: `cart.add(a); cart.add(b); cart.total()` teen **alag** carts pe chalenge. Prototype ke saath scoped proxy shayad hi kabhi sahi hota hai; request/session scope ke saath hi natural hai.

| Fix | Kaise kaam karta hai | Kab |
|---|---|---|
| `ObjectProvider<T>` / `Provider<T>` | Tum jab `getObject()` bolo, tab naya | **Default choice** |
| `@Lookup` | Container method override karta hai | Abstract-method style pasand ho, component-scanned class |
| Scoped proxy | Har method call pe target resolve | Request/session scope; prototype ke saath avoid |
| `context.getBean()` | Service locator | Avoid |

Aur ek honest sawal khud se poochho: kya `ShoppingCart` ko Spring bean hona bhi chahiye? Agar uski koi dependency nahi, toh `new ShoppingCart()` bilkul theek hai. Prototype bean tab banao jab us object ko khud injected dependencies chahiye.

## Lazy initialization

Default mein singletons startup pe bante hain. `@Lazy` se pehle use tak taal sakte ho:

```java nocheck
@Component
@Lazy                                   // created on first getBean / first injection use
class PdfReportEngine { /* heavy: loads fonts, templates */ }

@Service
class ReportController {
    ReportController(@Lazy PdfReportEngine engine) { ... }   // injects a lazy-resolution proxy
}
```

Do levels:

- **Class/`@Bean` pe `@Lazy`**: definition lazy. Par agar koi eager singleton ise constructor mein maange, toh ye phir bhi startup pe ban jaayega. Isliye injection point pe bhi `@Lazy` lagana padta hai, jo ek proxy inject karta hai.
- **Global**: `spring.main.lazy-initialization=true` sab beans lazy kar deta hai.

```yaml
spring:
  main:
    lazy-initialization: true      # faster startup; errors move to first use
```

| Lazy init ke fayde | Nuksaan |
|---|---|
| Startup tez (dev loop, tests, serverless cold start) | Wiring/config errors startup ki jagah **pehli request** pe |
| Kabhi use na hone wale beans memory nahi khaate | Pehli request slow (beans ab ban rahe hain) |
| | Memory sizing ka surprise: container startup pe "chhota" dikhta hai, baad mein badhta hai |

Production mein global lazy init aam taur pe off rakhte hain; fail-fast startup zyada keemti hai. Kuch beans ko global lazy se bahar rakhna ho toh `@Lazy(false)`.

## `SmartLifecycle` aur graceful shutdown

### `Lifecycle` vs `SmartLifecycle`

Kuch beans ko sirf "bana do" nahi, **start/stop** bhi chahiye: message consumers, schedulers, embedded server, background pollers. Iske liye:

```java nocheck
public interface SmartLifecycle extends Lifecycle, Phased {
    default boolean isAutoStartup() { return true; }      // start automatically on refresh
    default void stop(Runnable callback) { stop(); callback.run(); }  // async stop support
    default int getPhase() { return DEFAULT_PHASE; }      // DEFAULT_PHASE = Integer.MAX_VALUE
    // from Lifecycle: start(), stop(), isRunning()
}
```

- Start **phase ke badhte order** mein (chhota phase pehle start), stop **ghat-te order** mein (jo baad mein start hua woh pehle stop). Toh `DEFAULT_PHASE` (`Integer.MAX_VALUE`) wale beans sabse aakhir mein start aur sabse pehle stop hote hain.
- `stop(Runnable callback)`: bean background mein dheere-dheere band ho sakta hai aur kaam khatam hone pe `callback.run()` karta hai. Container har phase ke liye ek timeout tak wait karta hai (`spring.lifecycle.timeout-per-shutdown-phase`, default 30 s).
- Plain `Lifecycle` beans tabhi start hote hain jab koi explicitly `context.start()` bole; refresh pe auto-start sirf `SmartLifecycle` ka hota hai.

Kafka listener containers, embedded web server ka graceful shutdown, aur Spring ke schedulers sab `SmartLifecycle` hain. Custom example: ek queue poller jo shutdown pe naye messages lena band kare aur current batch poora kare.

```java nocheck
@Component
class OutboxPoller implements SmartLifecycle {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean running;

    @Override
    public void start() {
        running = true;
        worker.submit(() -> {
            while (running) {
                publishNextBatch();               // reads outbox rows, sends to Kafka
            }
        });
    }

    @Override
    public void stop(Runnable callback) {
        running = false;                          // stop taking new batches
        worker.shutdown();
        CompletableFuture.runAsync(() -> {
            try {
                worker.awaitTermination(20, TimeUnit.SECONDS);   // let the current batch finish
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                callback.run();                   // tell Spring this bean is done
            }
        });
    }

    @Override public void stop() { stop(() -> { }); }
    @Override public boolean isRunning() { return running; }
    @Override public int getPhase() { return 100; }  // start early, stop late (after the web server)
}
```

### Graceful shutdown ka poora flow

Kubernetes pod ko band karta hai toh process ko `SIGTERM` milta hai. Spring Boot mein (Boot 3.4 se embedded servers ke liye graceful shutdown default on hai; purane versions mein `server.shutdown=graceful` set karna padta tha):

```mermaid
sequenceDiagram
    participant K as Kubernetes
    participant J as JVM
    participant C as ApplicationContext
    participant W as Web server
    K->>J: SIGTERM
    J->>C: shutdown hook calls close()
    C->>C: ContextClosedEvent, readiness = REFUSING_TRAFFIC
    C->>W: SmartLifecycle stop (graceful)
    W->>W: stop accepting, finish in-flight requests (up to timeout)
    C->>C: other SmartLifecycle beans stop (reverse phase)
    C->>C: destroy singletons (@PreDestroy, close pools)
    J->>K: process exits
```

```yaml
server:
  shutdown: graceful                       # default since Boot 3.4; "immediate" to opt out
spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s        # max wait per SmartLifecycle phase
```

Kubernetes side ki do baatein (detail [Actuator chapter](#/topic/spring-04) mein): `terminationGracePeriodSeconds` Spring ke timeout se bada rakho (warna `SIGKILL`), aur ek chhota `preStop` sleep do taaki load balancer/endpoints se pod hatne tak naye requests aana band ho jaayein.

## Singleton beans aur thread safety

Spring singleton beans ko thread-safe **nahi** banata. Ek hi `OrderService` object Tomcat ke 200 request threads (ya hazaaron virtual threads) share karte hain. Thread safety tumhari zimmedari hai.

```java nocheck
@Service
class BadInvoiceService {
    private Invoice current;                               // shared by ALL request threads
    private final SimpleDateFormat fmt = new SimpleDateFormat("dd-MM-yyyy");  // not thread-safe
    private int generated;                                 // lost updates under load

    Invoice generate(Order o) {
        current = new Invoice(o);                          // thread B overwrites thread A's invoice
        current.setDate(fmt.format(new Date()));           // corrupted output under concurrency
        generated++;
        return current;
    }
}
```

Rules:

| Problem | Fix |
|---|---|
| Request ka data instance field mein | Local variable ya method parameter; request data ko method se pass karo |
| Mutable, non-thread-safe helper (`SimpleDateFormat`) | Immutable alternative (`DateTimeFormatter`) |
| Counter / shared cache | `AtomicLong`/`LongAdder` ([atomics](#/topic/mt-05)), `ConcurrentHashMap` ([concurrent collections](#/topic/mt-09)) |
| Per-thread state chahiye | `ThreadLocal`, par `finally` mein `remove()` (thread pools threads reuse karte hain, [ThreadLocal leaks](#/topic/mt-12)) |
| Per-request state chahiye | `@RequestScope` bean |

Achha Spring service **stateless** hota hai: uske fields sirf `final` injected dependencies aur immutable config hote hain. Aisa bean bina locks ke thread-safe hai, kyunki saara mutable data stack pe (local variables) rehta hai jo har thread ka apna hai.

::: interview
**"Kya Spring singleton beans thread-safe hain?"** Nahi, Spring sirf ek instance banata hai, synchronization nahi deta. Bean thread-safe tab hai jab woh stateless ho: fields sirf final injected dependencies aur immutable config. Mutable state chahiye toh concurrent structures, atomics, ya request scope; `ThreadLocal` ho toh clean-up zaroori.
:::

## Interview traps

1. **"`@PostConstruct` mein `@Transactional` method call kiya"**: proxy abhi bana hi nahi, aur self-call proxy bypass bhi karta hai. Transaction nahi lagega. `ApplicationReadyEvent` ya `TransactionTemplate`.
2. **Constructor mein `@Autowired` field use karna**: abhi `null` hai; populate step constructor ke baad aata hai.
3. **Prototype ka `@PreDestroy` nahi chalta**: container prototype ko track nahi karta.
4. **Prototype into singleton**: ek hi baar inject hota hai. `ObjectProvider`/`@Lookup`.
5. **Prototype + scoped proxy**: har method call naya object. Mostly galat.
6. **`@Lazy` class pe lagaya, par eager singleton ne constructor mein maanga**: phir bhi startup pe bana. Injection point pe bhi `@Lazy`.
7. **Destroy order**: creation ka ulta; jis bean ki dependency hai woh pehle destroy hota hai.
8. **`@Bean` returning an `ExecutorService`**: inferred destroy method `shutdown()` khud call hoga. Shared object ho toh `destroyMethod = ""`.
9. **Singleton = thread-safe?** Nahi.
10. **"Not eligible for auto-proxying" warning**: BPP ki dependency jaldi ban gayi, uske `@Transactional` gayab. Ignore mat karo.

## Quick recap

- Bean lifecycle: **instantiate → populate → Aware → BPP before (`@PostConstruct` yahin) → `afterPropertiesSet` → init-method → BPP after (AOP proxy yahin) → ready → `@PreDestroy` → `destroy()` → destroy-method.**
- BFPP definitions badalta hai (pehle, ek baar): `ConfigurationClassPostProcessor`, placeholders. BPP objects badalta hai (har bean): `@Autowired`, `@PostConstruct`, proxies. BFPP `@Bean` methods `static`, BFPP mein `getBean` nahi.
- `@PostConstruct` raw object pe chalta hai, proxy ke bina. Startup ka kaam `ApplicationReadyEvent`/`ApplicationRunner` mein.
- Sab singletons ke baad: `SmartInitializingSingleton` → `SmartLifecycle.start` → `ContextRefreshedEvent` → Boot ka `ApplicationStartedEvent` → runners → `ApplicationReadyEvent`.
- Destroy creation ke ulte order mein; `@Bean` ka `close()`/`shutdown()` inferred; prototypes ka destroy nahi.
- Scopes: singleton (per container, GoF singleton nahi), prototype, request, session, application, websocket. Web scopes scoped proxy se singletons mein inject hote hain.
- Prototype-into-singleton: ek hi baar inject. Fix: `ObjectProvider` (best), `@Lookup`, scoped proxy (prototype ke saath trap).
- Lazy init: startup tez par errors pehli request pe; injection point pe bhi `@Lazy` chahiye.
- `SmartLifecycle`: phase order mein start, ulte mein stop, `stop(callback)` async; timeout per phase default 30 s.
- Graceful shutdown (Boot 3.4+ default): SIGTERM → close → readiness REFUSING_TRAFFIC → server in-flight requests poori karta hai → baaki lifecycle stop → destroy.
- Singleton beans thread-safe nahi hote; stateless rakho.

::: card
@q Spring bean lifecycle ke steps order mein batao.
@a Instantiate (constructor, constructor injection) → populate (`@Autowired` fields/setters, `@Value`) → `BeanNameAware`/`BeanClassLoaderAware`/`BeanFactoryAware` → BPP `postProcessBeforeInitialization` (context Aware + `@PostConstruct`) → `afterPropertiesSet` → custom init-method → BPP `postProcessAfterInitialization` (AOP proxy) → ready. Shutdown: `@PreDestroy` → `DisposableBean.destroy` → destroy-method.
:::

::: card
@q `@PostConstruct` actually kaun call karta hai?
@a `CommonAnnotationBeanPostProcessor`, ek BeanPostProcessor, apne `postProcessBeforeInitialization` hook mein. Isliye `@PostConstruct` dependencies inject hone ke baad, par `afterPropertiesSet`, init-method aur proxy creation se pehle chalta hai.
:::

::: card
@q `@PostConstruct` ke andar `@Transactional` ya `@Async` kyun kaam nahi karta?
@a Proxy BPP ke after-init step mein banta hai, jo `@PostConstruct` ke baad hai. `@PostConstruct` raw object pe chalta hai aur `this.method()` call proxy se guzarta hi nahi. Fix: kaam `ApplicationReadyEvent` listener ya `ApplicationRunner` mein karo, ya `TransactionTemplate` use karo.
:::

::: card
@q BeanFactoryPostProcessor aur BeanPostProcessor mein farak?
@a BFPP bean definitions (recipe) pe kaam karta hai, objects banne se pehle ek baar: jaise `ConfigurationClassPostProcessor` aur placeholder resolution. BPP har bean object ke init ke pehle/baad chalta hai aur after-init mein proxy lauta sakta hai: `@Autowired`, `@PostConstruct`, AOP, `@Async` sab BPPs hain.
:::

::: card
@q AOP proxy lifecycle mein kab banta hai?
@a `postProcessAfterInitialization` mein, auto-proxy creator (`AbstractAutoProxyCreator` family) ke through. Woh check karta hai ki koi advisor bean pe apply hota hai ya nahi; hota hai toh proxy lauta deta hai aur container wahi proxy store aur inject karta hai. Circular reference ke case mein early reference ke waqt bhi proxy ban sakta hai.
:::

::: card
@q "Bean X is not eligible for getting processed by all BeanPostProcessors" warning ka kya matlab hai?
@a Ye bean BPPs registration ke dauraan hi ban gaya, aksar kyunki kisi BPP ne use dependency ke roop mein maanga. Us waqt auto-proxy creator jaise BPPs ready nahi the, toh is bean pe `@Transactional`/AOP chupchaap nahi lagega. Fix: BPP ki dependencies `ObjectProvider`/`@Lazy` se lo, BPP `@Bean` methods static rakho.
:::

::: card
@q Teen init hooks (`@PostConstruct`, `afterPropertiesSet`, init-method) kab kaunsa use karein, aur order kya hai?
@a Order: `@PostConstruct` → `afterPropertiesSet` → init-method. Apni classes ke liye `@PostConstruct` (standard, Spring coupling nahi). `InitializingBean` framework code ke liye. `@Bean(initMethod)` third-party classes ke liye jinme annotation nahi laga sakte. Destroy side pe bhi same pattern: `@PreDestroy` → `destroy()` → destroy-method.
:::

::: card
@q `@Bean` ka inferred destroy method kya hai?
@a `@Bean` ka default `destroyMethod` "inferred" hai: returned object mein public no-arg `close()` ya `shutdown()` ho toh context close pe Spring use call karta hai (jaise `HikariDataSource`, `ExecutorService`). Agar object shared hai aur Spring ko band nahi karna chahiye, toh `@Bean(destroyMethod = "")`.
:::

::: card
@q Spring singleton aur GoF Singleton mein kya farak hai?
@a GoF Singleton poore classloader mein ek instance (private constructor, static getInstance). Spring singleton sirf "is container mein, is bean definition ka ek instance". Same class ke do `@Bean` = do instances; do contexts = alag instances; `new` se aur bhi ban sakte hain.
:::

::: card
@q Prototype scope ke baare mein do important baatein?
@a Har injection ya `getBean` pe naya instance banta hai, aur container use track nahi karta, toh `@PreDestroy`/destroy callbacks kabhi nahi chalte. Init callbacks chalte hain. Resources clean karna caller ki zimmedari hai.
:::

::: card
@q Prototype bean singleton mein inject kiya, har baar naya kyun nahi milta? Fix?
@a Singleton container se dependency sirf apni creation ke waqt ek baar leta hai, toh prototype ka ek hi instance pakad ke rakhta hai. Fix: `ObjectProvider<T>.getObject()` (best) ya `Provider<T>`, `@Lookup` abstract method (CGLIB override), ya scoped proxy. Prototype ke saath scoped proxy har method call pe naya object deta hai, jo aksar galat hai.
:::

::: card
@q Request-scoped bean singleton mein kaise inject ho jaata hai?
@a `@RequestScope` default mein scoped proxy (CGLIB, `TARGET_CLASS`) inject karta hai. Singleton ke paas proxy hai; har method call pe proxy current thread se bound request ka asli instance dhoondhta hai. Request thread ke bahar (jaise `@Async`) access karo toh "No thread-bound request found" error.
:::

::: card
@q Session scope horizontally scaled app mein kya problem deta hai?
@a Session object ek server ki memory mein rehta hai; load balancer agli request doosre instance pe bhej de toh session nahi milega. Fix: sticky sessions (fragile), Spring Session se Redis/JDBC mein externalize karna, ya stateless auth (JWT) se server-side session hi hatana.
:::

::: card
@q Lazy initialization ke trade-offs kya hain?
@a Fayda: startup tez, unused beans memory nahi lete (dev, tests, serverless). Nuksaan: wiring/config errors pehli request pe aate hain, pehli request slow hoti hai, memory sizing ka surprise. `@Lazy` class pe lagane ke baad bhi eager bean constructor mein maange toh ban jaata hai; injection point pe `@Lazy` proxy deta hai.
:::

::: card
@q `SmartLifecycle` kya hai aur phases kaise kaam karte hain?
@a Start/stop wale beans ke liye contract: `isAutoStartup`, `getPhase`, `stop(Runnable callback)`. Refresh pe chhote phase se bade ki taraf start, shutdown pe ulta. Default phase `Integer.MAX_VALUE`, yaani sabse last start, sabse pehle stop. `stop(callback)` async band hone deta hai; container har phase ke liye timeout tak wait karta hai (default 30 s).
:::

::: card
@q Spring Boot mein graceful shutdown kaise hota hai?
@a SIGTERM → JVM shutdown hook → `context.close()` → `ContextClosedEvent`, readiness REFUSING_TRAFFIC → web server ka SmartLifecycle naye requests lena band karke in-flight requests timeout tak poori karta hai → baaki SmartLifecycle beans ulte phase order mein stop → singletons destroy. Boot 3.4 se embedded servers pe default graceful; timeout `spring.lifecycle.timeout-per-shutdown-phase`.
:::

::: card
@q Kya Spring singleton beans thread-safe hote hain?
@a Nahi. Ek instance saare request threads share karte hain, Spring koi locking nahi deta. Bean ko stateless rakho: fields sirf final dependencies aur immutable config, request data local variables mein. Shared mutable state ho toh atomics/concurrent collections; `ThreadLocal` ho toh `finally` mein `remove()`.
:::

::: card
@q Startup pe ek baar cache warm-up karna hai. Kahan karoge?
@a `ApplicationReadyEvent` listener ya `ApplicationRunner` mein, `@PostConstruct` mein nahi. Tab tak saare beans aur proxies ready hain (`@Transactional` chalega), aur `@PostConstruct` ki tarah bhaari kaam context refresh ko block nahi karta. Readiness probe bhi tab tak traffic nahi bhejta jab tak app ready na ho.
:::

::: card
@q Destroy callbacks kis order mein chalte hain jab context band hota hai?
@a Pehle `ContextClosedEvent`, phir `SmartLifecycle` beans ulte phase order mein stop, phir singletons creation ke ulte order mein destroy (dependent bean pehle, dependency baad mein, taaki destroy ke waqt dependency zinda ho). Har bean pe `@PreDestroy` → `destroy()` → destroy-method.
:::

::: quiz
@q Ek bean pe `@PostConstruct`, `InitializingBean.afterPropertiesSet` aur `@Bean(initMethod = "init")` teeno hain. Order kya hoga?
@options
- init → afterPropertiesSet → @PostConstruct
- @PostConstruct → afterPropertiesSet → init
- afterPropertiesSet → @PostConstruct → init
- Order undefined hai
@answer 2
@explain `@PostConstruct` BPP ke before-init hook mein chalta hai, phir `invokeInitMethods` pehle `afterPropertiesSet` aur phir custom init-method chalata hai.
:::

::: quiz
@q `@Transactional` bean ka proxy lifecycle ke kis step mein banta hai?
@options
- Constructor ke andar
- `BeanFactoryPostProcessor` mein
- `BeanPostProcessor.postProcessAfterInitialization` mein
- `@PreDestroy` se pehle
@answer 3
@explain Auto-proxy creator after-init hook mein bean ko proxy se replace karta hai. Isi liye `@PostConstruct` (pehle ka step) raw object pe chalta hai.
:::

::: quiz
@q `ShoppingCart` prototype hai aur singleton `CheckoutService` ke constructor mein inject hua. 1000 requests ke baad kitne `ShoppingCart` objects bane (sirf is injection se)?
@options
- 1000
- 1
- 0, prototype inject nahi ho sakta
- Har thread ka ek
@answer 2
@explain Singleton ek hi baar bana, us waqt ek prototype instance inject hua. Har request ke liye naya chahiye toh `ObjectProvider.getObject()` ya `@Lookup`.
:::

::: quiz
@q Kaunsa kaam `BeanFactoryPostProcessor` ka hai?
@options
- `@Autowired` fields inject karna
- `@PostConstruct` call karna
- Bean definitions mein `${...}` placeholders resolve karna ya definitions badalna
- `@Async` ke liye proxy banana
@answer 3
@explain BFPP definitions pe kaam karta hai (jaise `PropertySourcesPlaceholderConfigurer`, `ConfigurationClassPostProcessor`). Baaki teeno BPPs ke kaam hain.
:::

::: quiz
@q Prototype bean ka `@PreDestroy` method kab call hota hai?
@options
- Context close hone pe
- Jab bean garbage collect ho
- Kabhi nahi, container prototype ko track nahi karta
- Har request ke end pe
@answer 3
@explain Container prototype bana ke de deta hai aur bhool jaata hai. Clean-up caller ka kaam hai.
:::

::: quiz
@q `@Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)` wale `Cart` pe singleton ne `cart.add(a); cart.add(b); cart.size()` call kiya. `size()` kya dega?
@options
- 2
- 0, kyunki har method call naye prototype instance pe gayi
- 1
- Exception
@answer 2
@explain Prototype ka scoped proxy har method call pe naya target resolve karta hai, toh teeno calls teen alag carts pe gayi. Isliye prototype ke saath `ObjectProvider` behtar hai.
:::

::: quiz
@q Pod ko SIGTERM mila. Graceful shutdown mein web server in-flight requests ko kitni der tak poora karne deta hai?
@options
- Hamesha 5 second
- `spring.lifecycle.timeout-per-shutdown-phase` tak (default 30 s)
- Jab tak saari requests khatam na ho, bina limit
- Bilkul nahi, turant band
@answer 2
@explain Web server ka graceful shutdown ek SmartLifecycle phase hai, aur har phase ka timeout ye property hai. Kubernetes `terminationGracePeriodSeconds` isse bada hona chahiye.
:::

::: quiz
@q `@Lazy` sirf `PdfEngine` class pe laga hai, par eager singleton `ReportService` constructor mein `PdfEngine` leta hai. `PdfEngine` kab banega?
@options
- Pehli method call pe
- Startup pe, kyunki `ReportService` ko constructor mein chahiye
- Kabhi nahi
- Context close pe
@answer 2
@explain Eager bean ki dependency resolve karne ke liye lazy bean bhi startup pe banana padta hai. Injection point pe bhi `@Lazy` lagao taaki proxy inject ho.
:::

::: quiz
@q Singleton `@Service` mein `private int counter;` hai jo har request pe `counter++` hota hai. Load test mein count kam aata hai. Sabse sahi fix?
@options
- Bean ko `@Scope("prototype")` bana do
- `counter` ko `AtomicLong`/`LongAdder` bana do
- Field ko `volatile` kar do
- `@PostConstruct` mein counter reset karo
@answer 2
@explain Singleton saare threads share karte hain; `counter++` atomic nahi hai. `volatile` visibility deta hai, atomicity nahi. Prototype bana dene se counter hi bekaar ho jaayega.
:::

::: quiz
@q Do `SmartLifecycle` beans hain: `A` ka phase 100, `B` ka `Integer.MAX_VALUE`. Shutdown pe pehle kaun stop hoga?
@options
- A
- B
- Dono parallel, order undefined
- Jo pehle bana
@answer 2
@explain Start chhote phase se, stop bade phase se. B sabse last start hua tha, toh sabse pehle stop hoga.
:::
