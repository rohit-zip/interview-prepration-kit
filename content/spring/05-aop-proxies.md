# AOP & proxies (self-invocation pitfall)

Spring ka aadha "magic" ek hi trick pe chalta hai: **proxy**. `@Transactional`, `@Cacheable`, `@Async`, `@PreAuthorize`, `@Validated`, Framework 7 ka `@Retryable`: ye sab tumhare bean ke aage ek proxy khada karte hain jo method call ko beech mein pakad ke extra kaam karta hai. Jab tak call proxy se guzarti hai, sab chalta hai. Jab call proxy ko bypass karti hai (jaise class ke andar `this.save()`), annotation chupchaap kuch nahi karti: koi error nahi, koi warning nahi, bas transaction nahi laga, ya cache hit nahi hua, ya security check skip ho gaya. SDE-2 interview ka ye sabse pakka Spring sawal hai: "`@Transactional` kaam kyun nahi kar raha?". Is chapter mein AOP ki vocabulary, advice types aur pointcuts, Spring AOP vs AspectJ, JDK dynamic proxy vs CGLIB aur kab kaunsa, proxy ke andar interceptor chain, self-invocation pitfall aur uske paanch fixes, `final`/`private` methods ka sach, aspect ordering (retry vs transaction), aur ek custom timing aspect. Do runnable demos hain: ek JDK proxy jo self-invocation ko live dikhata hai, aur ek interceptor chain jo dikhata hai ki aspects ka order galat ho toh retry kaise toot-ta hai.

## Cross-cutting concerns: problem kya hai

Ek service method dekho jisme "business" sirf do line hai:

```java nocheck
public Order placeOrder(OrderRequest req) {
    long start = System.nanoTime();                                  // metrics
    log.info("placeOrder start user={}", req.userId());             // logging
    if (!auth.hasRole("CUSTOMER")) throw new AccessDeniedException(); // security
    TransactionStatus tx = txManager.getTransaction(definition);     // transactions
    try {
        Order o = orders.save(Order.from(req));                      // <-- the actual business
        payments.reserve(o);                                         // <-- the actual business
        txManager.commit(tx);
        return o;
    } catch (RuntimeException e) {
        txManager.rollback(tx);
        throw e;
    } finally {
        metrics.record("placeOrder", System.nanoTime() - start);
    }
}
```

Logging, security, transactions, metrics: ye **cross-cutting concerns** hain, har service ke har method mein chahiye. Bina AOP ke do bimariyan hoti hain: **tangling** (ek method mein paanch concerns uljhe hue) aur **scattering** (ek concern, jaise transaction, 300 methods mein bikhra hua). Transaction ka logic badalna ho toh 300 jagah.

**AOP (Aspect-Oriented Programming)** kehta hai: cross-cutting logic ek jagah likho (**aspect**), aur declare karo ki woh **kahan** lagna hai (**pointcut**). Framework use sahi jagah "weave" kar dega. Upar wala method phir se do line ka ho jaata hai, aur `@Transactional` ek annotation.

## AOP vocabulary

| Term | Matlab | Spring mein |
|---|---|---|
| **Aspect** | Ek cross-cutting concern ka module | `@Aspect` class |
| **Join point** | Program ka woh point jahan aspect lag sakta hai | Spring AOP mein **sirf method execution** (Spring bean ka) |
| **Advice** | Join point pe kya karna hai, aur kab (before/after/around) | `@Before`, `@Around`... methods |
| **Pointcut** | Kaunse join points match karne hain (predicate) | `execution(...)`, `@annotation(...)` expressions |
| **Advisor** | Ek pointcut + ek advice ki jodi | Spring-specific; `@Transactional` internally ek advisor hai |
| **Target object** | Asli object jispe advice lagti hai | Tumhara bean |
| **AOP proxy** | Target ke aage khada object jo advice chalata hai | JDK dynamic proxy ya CGLIB subclass |
| **Weaving** | Aspects ko code ke saath jodna | Spring: runtime pe proxy se. AspectJ: compile/load time pe bytecode se |
| **Introduction** | Existing class mein naya interface "jodna" | `@DeclareParents` (rare) |

### Advice types

```java nocheck
@Aspect
@Component
class AuditAspect {

    @Before("execution(* com.acme.shop.order.OrderService.*(..))")
    void before(JoinPoint jp) {                                   // runs before; cannot stop the call (except by throwing)
        log.info("calling {}", jp.getSignature().toShortString());
    }

    @AfterReturning(pointcut = "execution(* com.acme.shop.order.OrderService.place*(..))", returning = "order")
    void afterReturning(Order order) {                            // only on normal return; can read the result
        audit.record("ORDER_PLACED", order.id());
    }

    @AfterThrowing(pointcut = "within(com.acme.shop..*)", throwing = "ex")
    void afterThrowing(JoinPoint jp, DataAccessException ex) {    // only when this exception type is thrown
        alerts.dbError(jp.getSignature().getName(), ex);
    }

    @After("within(com.acme.shop.order..*)")
    void after() {                                                // like finally: return OR exception
        MDC.remove("orderId");
    }

    @Around("@annotation(com.acme.shop.support.Audited)")
    Object around(ProceedingJoinPoint pjp) throws Throwable {     // full control
        long t0 = System.nanoTime();
        try {
            return pjp.proceed();                                 // MUST call proceed() and RETURN its result
        } finally {
            log.info("{} took {} us", pjp.getSignature().getName(), (System.nanoTime() - t0) / 1_000);
        }
    }
}
```

| Advice | Kab chalta hai | Call rok/badal sakta hai? |
|---|---|---|
| `@Before` | Method se pehle | Sirf exception throw karke |
| `@AfterReturning` | Normal return ke baad | Result padh sakta hai (mutable object ho toh badal bhi sakta hai) |
| `@AfterThrowing` | Exception pe | Exception badal ke naya throw kar sakta hai, nigal nahi sakta |
| `@After` | Hamesha (finally jaisa) | Nahi |
| `@Around` | Pehle **aur** baad, call ko wrap karta hai | Haan: call skip, args badalna, result badalna, retry, exception nigalna |

`@Around` sabse powerful hai aur sabse zyada galtiyan bhi isi mein hoti hain: `proceed()` call karna bhool gaye toh method chala hi nahi; `proceed()` ka result return karna bhool gaye toh caller ko `null` mila (primitive return type ho toh exception). Rule: **jo kaam halke advice se ho sake, usse karo**; `@Around` tab jab sach mein wrap karna ho (timing, retry, transaction, caching).

### Pointcut expressions

```text
execution( modifiers?  return-type  declaring-type?.method-name(params)  throws? )
execution( public      *            com.acme..*Service.find*(..)                 )
```

| Pointcut | Kya match karta hai |
|---|---|
| `execution(* com.acme.shop.order.OrderService.*(..))` | `OrderService` ke saare methods |
| `execution(* com.acme..*Service.*(..))` | `com.acme` ke neeche har `*Service` class ka har method (`..` = sub-packages / koi bhi args) |
| `within(com.acme.shop.payment..*)` | Is package (aur sub-packages) ki saari classes ke methods |
| `@annotation(com.acme.Audited)` | Jin **methods** pe `@Audited` laga hai |
| `@within(org.springframework.stereotype.Service)` | Jin **classes** pe `@Service` laga hai, unke methods |
| `bean(*Controller)` | Bean name pattern (Spring-only designator) |
| `args(java.util.UUID, ..)` | Runtime pe pehla argument `UUID` hai |
| `this(com.acme.Auditable)` / `target(...)` | Proxy / target object ka type |

Named pointcuts se reuse aur combine karo:

```java nocheck
@Aspect
@Component
class Pointcuts {
    @Pointcut("within(com.acme.shop..*)")
    void inShop() { }

    @Pointcut("@within(org.springframework.stereotype.Service)")
    void serviceLayer() { }

    @Around("inShop() && serviceLayer() && !@annotation(com.acme.NoTiming)")
    Object time(ProceedingJoinPoint pjp) throws Throwable { return pjp.proceed(); }
}
```

Pointcut ko jitna ho sake **narrow** rakho (`within` ya annotation se). `execution(* *(..))` jaisa broad pointcut har bean ke har method pe proxy banwa dega, Spring ke apne infrastructure beans tak pe: startup slow, ajeeb bugs.

## Spring AOP vs AspectJ

Spring AOP AspectJ ki annotations (`@Aspect`, `@Around`) aur uski pointcut language use karta hai (isliye `aspectjweaver` jar chahiye), par **weaving AspectJ ki tarah nahi karta**. Spring sirf runtime proxies banata hai.

| | Spring AOP | AspectJ |
|---|---|---|
| Weaving kab | Runtime, proxy object banake | Compile time (`ajc`), post-compile (bytecode), ya load time (LTW agent) |
| Join points | Sirf **method execution**, sirf **Spring beans** pe | Method call/execution, constructors, field get/set, static init, exception handlers... |
| Self-invocation (`this.foo()`) | **Advise nahi hota** | Advise hota hai (code khud badal gaya hai) |
| `private`/`final`/`static` methods | Nahi | Haan |
| `new` se bane objects | Nahi | Haan |
| Setup | Zero (Boot auto-config) | Compiler plugin ya `-javaagent`, build complexity |
| Performance | Proxy + reflection overhead per call (chhota) | Lagbhag zero runtime overhead |
| Typical use | 95% enterprise needs | Domain objects pe aspects, extreme performance, self-invocation must work |

Interview line: "Spring AOP proxy-based hai, isliye sirf external method calls on Spring beans advise hote hain. AspectJ bytecode badalta hai, isliye wahan self-invocation aur private methods bhi kaam karte hain, par build complex hai."

## Proxies: JDK dynamic proxy vs CGLIB

Proxy do tareeke se banta hai.

**JDK dynamic proxy** (`java.lang.reflect.Proxy`): runtime pe ek nayi class banti hai jo target ke **interfaces implement** karti hai. Har method call ek `InvocationHandler.invoke(proxy, method, args)` mein jaati hai. Limitations: sirf interface methods; proxy target class ka subtype **nahi** hai.

**CGLIB** (Spring `spring-core` ke andar repackaged): runtime pe target class ka **subclass** generate hota hai jo non-final methods override karta hai. Interface ki zaroorat nahi. Limitations: `final` class proxy nahi ho sakti; `final`/`private`/`static` methods override nahi hote.

```mermaid
classDiagram
    class OrderService {
        <<interface>>
        +place(req)
    }
    class OrderServiceImpl {
        +place(req)
    }
    class JdkProxy {
        +place(req)
    }
    class CglibSubclass {
        +place(req)
    }
    OrderService <|.. OrderServiceImpl
    OrderService <|.. JdkProxy : JDK proxy
    OrderServiceImpl <|-- CglibSubclass : CGLIB
```

### Kab kaunsa?

Spring ka `ProxyFactory` rule:

1. `proxyTargetClass = true` → **CGLIB**.
2. Warna, target koi (useful) interface implement karta hai → **JDK proxy**.
3. Warna → CGLIB.

**Spring Boot `spring.aop.proxy-target-class=true` default rakhta hai** (Boot 2.0 se), toh Boot app mein practically **sab CGLIB** hai, interface ho ya na ho. Kyun? JDK proxy ke saath ye common bug tha:

```java nocheck
@Service
class OrderServiceImpl implements OrderService {
    @Transactional public Order place(OrderRequest r) { ... }
}

@RestController
class OrderController {
    OrderController(OrderServiceImpl service) { ... }   // inject by CLASS, not interface
}
// With JDK proxies: the bean is a $Proxy implementing OrderService, NOT an OrderServiceImpl
// -> BeanNotOfRequiredTypeException at startup
```

CGLIB proxy subclass hai, toh class se inject karna bhi chalta hai.

### CGLIB ke details jo bugs banate hain

- Spring CGLIB proxy object **Objenesis** se banata hai, constructor call kiye bina. Isliye target ka constructor sirf ek baar chalta hai (target ke liye), proxy ke liye nahi. Par iska matlab hai **proxy instance ke apne fields khaali (`null`/0) hain**.
- Proxy ke overridden methods target ko delegate karte hain. Par **`final` method override nahi hota**, toh `proxy.finalMethod()` proxy instance pe hi chalta hai, jiske fields `null` hain:

```java nocheck
@Service
class PricingService {
    private final TaxClient taxClient;                    // injected into the TARGET

    PricingService(TaxClient taxClient) { this.taxClient = taxClient; }

    @Transactional
    public final Money price(Cart c) {                    // final: CGLIB cannot override it
        return taxClient.apply(c.total());                // runs on the PROXY instance: taxClient is null -> NPE
    }
}
```

Na transaction laga, upar se NPE, aur error message kuch nahi batata ki wajah `final` hai. (Kotlin mein classes/methods default `final` hain; isliye `kotlin-spring` compiler plugin Spring-annotated classes ko open karta hai.)
- Records aur `final` classes ka CGLIB subclass nahi ban sakta, toh unpe proxy-based annotations (`@Transactional` waghera) mat lagao; Boot ke CGLIB default ke saath startup pe "cannot subclass final class" jaisa error aata hai.

### Kaunsa method advise ho sakta hai

| Method | JDK proxy | CGLIB proxy | AspectJ weaving |
|---|---|---|---|
| `public` interface method | ✓ | ✓ | ✓ |
| `public` non-interface method | ✗ | ✓ | ✓ |
| `protected` / package-private | ✗ | ✓ (Framework 6+ mein `@Transactional` bhi) | ✓ |
| `private` | ✗ | ✗ | ✓ |
| `final` | (interface mein final nahi hota) | ✗ (chupchaap) | ✓ |
| `static` | ✗ | ✗ | ✓ |
| Same class se `this.method()` | ✗ | ✗ | ✓ |

Debug karne ke liye: `AopUtils.isAopProxy(bean)`, `AopUtils.isCglibProxy(bean)`, `AopProxyUtils.ultimateTargetClass(bean)`, ya simply `bean.getClass().getName()` print karo: `$$SpringCGLIB$$` dikhe toh CGLIB proxy.

## Proxy ke andar: interceptor chain

Proxy pe method call aate hi Spring us method pe lagne wale saare **advisors** nikalta hai, unke `MethodInterceptor`s ki ek ordered list banata hai, aur ek `MethodInvocation` object (`ReflectiveMethodInvocation`) chain pe chalata hai. Har interceptor `invocation.proceed()` bolke agle ko call karta hai; aakhri `proceed()` asli target method chalata hai.

```mermaid
sequenceDiagram
    participant C as Caller
    participant P as Proxy
    participant S as Security interceptor
    participant T as Transaction interceptor
    participant O as Target bean
    C->>P: placeOrder(req)
    P->>S: invoke(invocation)
    S->>T: proceed()
    T->>T: begin tx
    T->>O: proceed() calls the real method
    O-->>T: result
    T->>T: commit
    T-->>S: result
    S-->>P: result
    P-->>C: result
```

Ek bean pe kitne bhi aspects hon, **proxy ek hi hota hai** jisme saare advisors ki chain hoti hai (proxy ke upar proxy nahi; `@Async` ka apna BPP thoda alag hai par woh bhi existing proxy mein advisor jod deta hai jab possible ho).

## `@Transactional`, `@Cacheable`, `@Async`: sab proxy pe

| Annotation | Interceptor | Enable kaise | Proxy na mile toh symptom |
|---|---|---|---|
| `@Transactional` | `TransactionInterceptor` | Boot auto (`@EnableTransactionManagement`) | Koi tx nahi / `REQUIRES_NEW` ignore / rollback nahi |
| `@Cacheable`, `@CacheEvict` | `CacheInterceptor` | `@EnableCaching` | Har baar method chalta hai, cache kabhi hit nahi |
| `@Async` | Async execution interceptor | `@EnableAsync` | Method **caller ke thread pe sync** chalta hai |
| `@PreAuthorize`, `@PostAuthorize` | Authorization method interceptors | `@EnableMethodSecurity` | **Security check skip** (security hole) |
| `@Validated` (class) + constraints on params | `MethodValidationInterceptor` | Boot auto | Validation nahi hoti |
| `@Retryable`, `@ConcurrencyLimit` (Framework 7) | Resilience interceptors | `@EnableResilientMethods` | Retry/limit nahi lagti |

Mechanism sabka same hai, toh pitfall bhi sabka same: **call proxy se guzri toh feature, warna kuch nahi.** `@Scheduled` aur `@EventListener` alag hain: unhe container khud register/call karta hai, unka self-invocation wala issue nahi hota (par `@Scheduled` method ke andar se `this.txMethod()` phir wahi problem).

## Self-invocation pitfall

```java nocheck
@Service
class ReportService {

    public void runAll(List<Long> ids) {
        for (long id : ids) {
            generate(id);                   // really this.generate(id): goes to the TARGET, not the proxy
        }
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) {         // expectation: each report in its own transaction
        ...
    }
}
```

Controller `reportService.runAll(ids)` call karta hai. `reportService` proxy hai, toh call proxy mein aayi; `runAll` pe koi advice nahi, proxy ne target ka `runAll` chala diya. Ab hum **target object ke andar** hain. Wahan `generate(id)` ka matlab `this.generate(id)`, aur `this` target hai, proxy nahi. Call seedha target method pe gayi, `TransactionInterceptor` ne kabhi dekha hi nahi. Har report "apne transaction" mein nahi, kisi transaction mein nahi (ya caller ke transaction mein) chali.

::: note
**CGLIB mein bhi `this` target hi kyun hai?** CGLIB subclass hai, toh lagta hai `this.generate()` overridden method pe jaana chahiye. Par Spring ka AOP proxy ek **alag object** hai jo apne andar target object ka reference rakhta hai aur call target ko forward karta hai. Target ek normal `ReportService` instance hai, uske andar `this` = target. (Iska ulta `@Configuration` classes mein hota hai: wahan enhanced subclass **khud** bean hai, isliye inter-bean method calls intercept hoti hain, [spring-01](#/topic/spring-01).)
:::

### Demo: JDK proxy se pitfall live

Ye demo ek JDK dynamic proxy banata hai jo `@Transactional` (apni annotation) dekh ke "BEGIN/COMMIT" karta hai, aur transaction status ek flag mein rakhta hai (Spring mein ye `ThreadLocal` hota hai).

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface Transactional {}

interface ReportService {
    void runAll(List<Integer> ids);
    @Transactional void generate(int id);
}

class ReportServiceImpl implements ReportService {
    ReportService self = this;                    // fix #2 replaces this with the proxy
    public void runAll(List<Integer> ids) {
        for (int id : ids) self.generate(id);     // by default: a plain this.generate(id)
    }
    public void generate(int id) {
        System.out.println("    generate(" + id + ") inTx=" + TxManager.active);
    }
}

class TxManager {
    static boolean active = false;                // stands in for the ThreadLocal transaction status
}

class TxHandler implements InvocationHandler {
    private final Object target;
    TxHandler(Object target) { this.target = target; }

    public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
        if (!method.isAnnotationPresent(Transactional.class)) {
            System.out.println("  [proxy] " + method.getName() + ": no advice, delegate");
            return method.invoke(target, args);
        }
        System.out.println("  [proxy] " + method.getName() + ": BEGIN tx");
        TxManager.active = true;
        try {
            Object result = method.invoke(target, args);
            System.out.println("  [proxy] " + method.getName() + ": COMMIT");
            return result;
        } finally {
            TxManager.active = false;
        }
    }
}

class Main {
    static ReportService proxyFor(ReportServiceImpl target) {
        return (ReportService) Proxy.newProxyInstance(
                ReportService.class.getClassLoader(), new Class<?>[]{ReportService.class}, new TxHandler(target));
    }

    public static void main(String[] args) {
        ReportServiceImpl target = new ReportServiceImpl();
        ReportService bean = proxyFor(target);    // what the container injects into callers

        System.out.println("1. controller calls bean.generate(7):");
        bean.generate(7);

        System.out.println("2. controller calls bean.runAll([1, 2]), which calls this.generate(...):");
        bean.runAll(List.of(1, 2));

        System.out.println("3. fix: the target calls itself through the proxy:");
        target.self = bean;                       // like injecting a @Lazy self reference
        bean.runAll(List.of(1, 2));

        System.out.println("proxy is a ReportServiceImpl? " + (bean instanceof ReportServiceImpl));
    }
}
```

```output
1. controller calls bean.generate(7):
  [proxy] generate: BEGIN tx
    generate(7) inTx=true
  [proxy] generate: COMMIT
2. controller calls bean.runAll([1, 2]), which calls this.generate(...):
  [proxy] runAll: no advice, delegate
    generate(1) inTx=false
    generate(2) inTx=false
3. fix: the target calls itself through the proxy:
  [proxy] runAll: no advice, delegate
  [proxy] generate: BEGIN tx
    generate(1) inTx=true
  [proxy] generate: COMMIT
  [proxy] generate: BEGIN tx
    generate(2) inTx=true
  [proxy] generate: COMMIT
proxy is a ReportServiceImpl? false
```

- Case 1: bahar se seedha `generate` → proxy ne pakda → transaction.
- Case 2: bahar se `runAll`, andar se `generate` → proxy ko pata hi nahi chala → `inTx=false`. Koi error nahi: yahi is bug ko khatarnak banata hai.
- Case 3: target ne khud ko proxy ke through call kiya → har `generate` apne transaction mein.
- Aakhri line: JDK proxy implementation class ka subtype nahi hai. Class se inject karte toh failure (isliye Boot CGLIB default rakhta hai).

### Real-world symptoms

| Annotation | Self-invocation pe kya hota hai |
|---|---|
| `@Transactional(REQUIRES_NEW)` | Naya transaction nahi; inner kaam outer ke saath rollback ho jaata hai (audit log gayab) |
| `@Transactional` (no outer tx) | Koi transaction nahi; lazy loading `LazyInitializationException`, partial writes |
| `@Async` | Method sync chalta hai, request thread block |
| `@Cacheable` | Cache kabhi hit nahi, DB pe pura load |
| `@PreAuthorize` | **Authorization skip**: user bina permission ke admin action chala leta hai |
| `@Retryable` | Retry nahi hoti |

## Fixes

### Fix 1: method ko doosre bean mein le jao (best)

```java nocheck
@Service
class ReportRunner {
    private final ReportGenerator generator;              // a DIFFERENT bean -> its proxy is injected

    ReportRunner(ReportGenerator generator) { this.generator = generator; }

    public void runAll(List<Long> ids) {
        ids.forEach(generator::generate);                 // goes through ReportGenerator's proxy
    }
}

@Service
class ReportGenerator {
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { ... }
}
```

Aksar self-invocation ek design hint bhi hai: class do kaam kar rahi thi (orchestration + unit of work). Alag karna saaf bhi hai aur test bhi aasaan.

### Fix 2: apna proxy inject karo (`@Lazy` self / `ObjectProvider`)

```java nocheck
@Service
class ReportService {
    private final ReportService self;                    // the proxy, not "this"

    ReportService(@Lazy ReportService self) { this.self = self; }   // @Lazy: a lazy proxy avoids a creation cycle

    public void runAll(List<Long> ids) {
        ids.forEach(self::generate);                     // through the proxy
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { ... }
}
```

`ObjectProvider<ReportService>` bhi chalta hai (`self.getObject().generate(id)`). Kaam karta hai, par padhne wale ko ajeeb lagta hai; comment zaroor likho.

### Fix 3: `AopContext.currentProxy()`

```java nocheck
@SpringBootApplication
@EnableAspectJAutoProxy(exposeProxy = true)              // proxy stored in a ThreadLocal during calls
class App { }

@Service
class ReportService {
    public void runAll(List<Long> ids) {
        ReportService proxy = (ReportService) AopContext.currentProxy();
        ids.forEach(proxy::generate);
    }
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { ... }
}
```

Business code Spring AOP API se coupled ho jaata hai, aur `exposeProxy` har call pe `ThreadLocal` ka thoda kaam jodta hai. Kam pasand kiya jaane wala fix.

### Fix 4: programmatic API (transactions ke liye)

```java nocheck
@Service
class ReportService {
    private final TransactionTemplate requiresNew;

    ReportService(PlatformTransactionManager tm) {
        this.requiresNew = new TransactionTemplate(tm);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public void runAll(List<Long> ids) {
        for (long id : ids) {
            requiresNew.executeWithoutResult(status -> generate(id));   // explicit, no proxy needed
        }
    }

    private void generate(long id) { ... }
}
```

Transaction boundaries jab loop ke andar ya conditional hon, toh ye sabse explicit aur readable hai. Caching ke liye `CacheManager`, async ke liye seedha `Executor`: har proxy feature ka ek programmatic counterpart hai.

### Fix 5: AspectJ weaving

```java nocheck
@EnableTransactionManagement(mode = AdviceMode.ASPECTJ)    // + compile-time weaving or a load-time weaving agent
```

Ab transaction logic bytecode mein weave hota hai, toh self-invocation, `private` methods sab kaam karte hain. Keemat: build plugin ya `-javaagent`, aur team ko samajhna padta hai ki kya ho raha hai. Bahut kam teams ye karti hain.

| Fix | Pros | Cons | Kab |
|---|---|---|---|
| Doosra bean | Saaf design, testable | Ek class aur | **Default** |
| `@Lazy` self / `ObjectProvider` | Chhota change | Ajeeb lagta hai | Quick fix, legacy |
| `AopContext.currentProxy()` | Koi naya field nahi | Spring coupling, `exposeProxy` | Rare |
| `TransactionTemplate` etc. | Explicit, loops mein best | Annotation jitna declarative nahi | Fine-grained boundaries |
| AspectJ weaving | Sab cases | Build complexity | Special needs |

::: interview
**"`@Transactional` method same class se call kiya, transaction kyun nahi laga?"** Spring AOP proxy-based hai. Bahar ka caller proxy ko call karta hai, par class ke andar `this.method()` seedha target object pe jaata hai aur proxy ka `TransactionInterceptor` bypass ho jaata hai. Fix: method ko doosre bean mein le jao (best), apna proxy `@Lazy` se inject karo, `TransactionTemplate` use karo, ya AspectJ weaving. Same problem `@Async`, `@Cacheable`, `@PreAuthorize` mein bhi.
:::

## Aspect ordering

Ek method pe kai aspects hon toh kaunsa bahar, kaunsa andar? Spring mein `@Order` (ya `Ordered` interface) aspect **class** pe:

- **Kam value = zyada precedence = bahar wala.** Andar jaate waqt pehle chalta hai, bahar aate waqt aakhir mein.
- Order nahi diya toh undefined (practically `LOWEST_PRECEDENCE`).
- **Ek hi aspect class** ke andar advice types ka order fixed hai (Framework 5.2.7 se): `@Around`, `@Before`, `@After`, `@AfterReturning`, `@AfterThrowing`. (`@After` AspectJ semantics ke hisaab se `@AfterReturning`/`@AfterThrowing` ke baad effectively chalta hai.) Same type ke do advices ek aspect mein hon toh unka order undefined hai: alag aspects mein todo.
- Transaction advisor ka default order `LOWEST_PRECEDENCE` hai, yaani default mein woh **sabse andar** hota hai. `@EnableTransactionManagement(order = ...)` se badal sakte ho.

Ye order kab matter karta hai? Sabse classic: **retry aur transaction**. Deadlock ya optimistic lock failure pe DB poora transaction abort kar deta hai. Retry ko **naye transaction** mein hona chahiye, toh retry bahar aur transaction andar hona chahiye.

```java run
import java.util.*;

// A minimal version of Spring's MethodInterceptor chain (ReflectiveMethodInvocation)
interface MethodInterceptor { Object invoke(Invocation inv) throws Exception; }

class Invocation {
    private final List<MethodInterceptor> chain;  // already sorted by order
    private final Callable target;
    private int index = 0;
    interface Callable { Object call() throws Exception; }
    Invocation(List<MethodInterceptor> chain, Callable target) { this.chain = chain; this.target = target; }
    Object proceed() throws Exception {
        if (index == chain.size()) return target.call();   // end of chain: the real method
        return chain.get(index++).invoke(this);
    }
    void reset(int to) { index = to; }                     // lets retry re-run the rest of the chain
    int position() { return index; }
}

record Advisor(int order, String name, MethodInterceptor interceptor) {}

class Main {
    static int calls = 0;
    static boolean dbAborted = false;             // the DB kills the whole tx on a deadlock

    static MethodInterceptor retry(int maxAttempts) {
        return inv -> {
            int restartAt = inv.position();
            for (int attempt = 1; ; attempt++) {
                try {
                    System.out.println("retry: attempt " + attempt);
                    inv.reset(restartAt);
                    return inv.proceed();
                } catch (IllegalStateException e) {
                    if (attempt == maxAttempts) throw e;
                }
            }
        };
    }

    static MethodInterceptor tx() {
        return inv -> {
            System.out.println("  tx: begin");
            dbAborted = false;
            try {
                Object r = inv.proceed();
                if (dbAborted) {
                    System.out.println("  tx: cannot commit, DB already rolled this tx back");
                    throw new IllegalStateException("transaction was aborted earlier");
                }
                System.out.println("  tx: commit");
                return r;
            } catch (IllegalStateException e) {
                System.out.println("  tx: rollback (" + e.getMessage() + ")");
                throw e;
            }
        };
    }

    static Object run(List<Advisor> advisors) throws Exception {
        calls = 0;
        List<Advisor> sorted = new ArrayList<>(advisors);
        sorted.sort(Comparator.comparingInt(Advisor::order));   // lower order = outer = runs first
        System.out.println("chain: " + sorted.stream().map(Advisor::name).toList());
        Invocation inv = new Invocation(sorted.stream().map(Advisor::interceptor).toList(), () -> {
            calls++;
            if (calls < 3) { dbAborted = true; throw new IllegalStateException("deadlock victim"); }
            System.out.println("    target: debit wallet");
            return "ok after " + calls + " calls";
        });
        return inv.proceed();
    }

    public static void main(String[] args) throws Exception {
        System.out.println(run(List.of(new Advisor(2, "tx", tx()), new Advisor(1, "retry", retry(3)))));
        System.out.println();
        try {
            run(List.of(new Advisor(1, "tx", tx()), new Advisor(2, "retry", retry(3))));
        } catch (IllegalStateException e) {
            System.out.println("caller sees: " + e.getMessage());
        }
    }
}
```

```output
chain: [retry, tx]
retry: attempt 1
  tx: begin
  tx: rollback (deadlock victim)
retry: attempt 2
  tx: begin
  tx: rollback (deadlock victim)
retry: attempt 3
  tx: begin
    target: debit wallet
  tx: commit
ok after 3 calls

chain: [tx, retry]
  tx: begin
retry: attempt 1
retry: attempt 2
retry: attempt 3
    target: debit wallet
  tx: cannot commit, DB already rolled this tx back
  tx: rollback (transaction was aborted earlier)
caller sees: transaction was aborted earlier
```

- `[retry, tx]`: har attempt ek **fresh transaction**. Teesri koshish commit ho gayi.
- `[tx, retry]`: teeno attempts **ek hi transaction** ke andar. Pehle deadlock pe DB ne woh transaction pehle hi maar diya tha, toh "successful" teesri koshish ke baad bhi commit nahi ho sakta. Spring mein yahi `UnexpectedRollbackException` ya "transaction is aborted" jaise errors ke roop mein dikhta hai.

Spring mein retry aspect (ya Framework 7 ka `@Retryable`, ya Resilience4j, [spring-14](#/topic/spring-14)) ko transaction se **zyada precedence** (kam order value) do, ya retry ko service ke bahar wale bean pe lagao jo transactional bean ko call kare. Isi reasoning se: security/authorization sabse bahar (unauthorized call ke liye transaction kholna bhi kyun), phir retry, phir transaction, phir caching/timing apni zaroorat ke hisaab se.

## Custom aspect: method timing

Micrometer khud `@Timed` (with `TimedAspect` bean) aur `@Observed` (with `ObservedAspect`) deta hai, toh production mein pehle wahi use karo ([Actuator chapter](#/topic/spring-04)). Seekhne ke liye apna likhte hain, kyunki ye pattern (annotation + `@Around`) har custom cross-cutting concern ka template hai: audit, idempotency key check, tenant context, feature flag guard.

```java nocheck
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)                     // RUNTIME: the aspect must see it via reflection
public @interface TrackTime {
    String value();                                     // metric name, e.g. "checkout.place"
}
```

```java nocheck
@Aspect
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)                 // outside transactions: measure the full cost incl. commit
class TrackTimeAspect {
    private final MeterRegistry registry;

    TrackTimeAspect(MeterRegistry registry) { this.registry = registry; }

    @Around("@annotation(trackTime)")                   // binds the annotation instance to the parameter
    public Object time(ProceedingJoinPoint pjp, TrackTime trackTime) throws Throwable {
        Timer.Sample sample = Timer.start(registry);
        String outcome = "success";
        try {
            return pjp.proceed();                       // call through and RETURN the result
        } catch (Throwable t) {
            outcome = "error";                          // record, never swallow
            throw t;
        } finally {
            sample.stop(Timer.builder(trackTime.value())
                    .tag("class", pjp.getSignature().getDeclaringType().getSimpleName())
                    .tag("outcome", outcome)            // bounded tag values only
                    .register(registry));
        }
    }
}
```

```java nocheck
@Service
class CheckoutService {
    @TrackTime("checkout.place")
    @Transactional
    public Order place(Cart cart) { ... }               // must be called from ANOTHER bean to be timed
}
```

Setup: Boot mein aspects ke liye AspectJ weaver dependency chahiye. Boot 3 mein ye `spring-boot-starter-aop` tha; Boot 4 mein is starter ka naam AspectJ ke hisaab se badla gaya hai (`spring-boot-starter-aspectj`), toh upgrade ke waqt migration guide check karna. Weaver classpath pe hote hi Boot `@EnableAspectJAutoProxy` khud laga deta hai.

Aspect likhte waqt anti-patterns:

- **Business logic aspect mein**: "order place hone pe email bhejo" aspect nahi, event hai. Aspect sirf technical cross-cutting concerns ke liye.
- **Exception nigalna** `@Around` mein (`catch` karke `null` return): caller ko success lagta hai.
- **Args chupchaap badalna**: debugging nightmare.
- **Bahut broad pointcut**: har bean proxy, startup slow, infra beans pe advice.
- **Aspect ke andar same aspect wale methods call karna**: recursion/ordering surprises.

## Interview traps

1. **Self-invocation**: `this.txMethod()` proxy bypass. Doosra bean, `@Lazy` self, `TransactionTemplate`, AspectJ.
2. **`private` method pe `@Transactional`**: kabhi kaam nahi karega (proxy override nahi kar sakta). Koi error bhi nahi.
3. **`final` method + CGLIB**: advice nahi lagti, aur method proxy instance pe chalta hai jahan injected fields `null` hain: NPE.
4. **JDK proxy + class se injection**: `BeanNotOfRequiredTypeException`. Boot CGLIB default isi liye.
5. **`new` se bana object**: koi proxy nahi, koi annotation kaam nahi karti.
6. **`@Async` ya `@Cacheable` same class se**: sync chalta hai / cache miss.
7. **`@Around` mein `proceed()` ka result return nahi kiya**: caller ko `null`.
8. **Retry transaction ke andar**: aborted transaction mein retry bekaar. Retry bahar (zyada precedence).
9. **`@Order` value**: chhota number = bahar = pehle chalta hai.
10. **`@PostConstruct` se advised method call**: proxy abhi bana hi nahi aur self-call bhi hai ([spring-02](#/topic/spring-02)).

## Quick recap

- Cross-cutting concerns (tx, security, logging, metrics, caching) → AOP: aspect + pointcut + advice. Tangling aur scattering khatam.
- Terms: aspect, join point (Spring: method execution only), advice, pointcut, advisor, target, proxy, weaving.
- Advice: `@Before`, `@AfterReturning`, `@AfterThrowing`, `@After` (finally), `@Around` (full control; `proceed()` call karo aur result return karo).
- Pointcuts: `execution`, `within`, `@annotation`, `@within`, `bean`, `args`; narrow rakho, `&&`/`||`/`!` se combine.
- Spring AOP = runtime proxies, sirf Spring beans ke external method calls. AspectJ = bytecode weaving, sab join points, self-invocation bhi.
- JDK proxy: interfaces implement karta hai, class ka subtype nahi. CGLIB: subclass, `final` class/method nahi. Boot default `proxy-target-class=true` → CGLIB.
- CGLIB proxy Objenesis se banta hai (fields khaali); `final` method proxy pe chalta hai → NPE + no advice.
- Proxy ke andar ordered interceptor chain; ek bean ka ek proxy, saare advisors usi mein.
- `@Transactional`, `@Cacheable`, `@Async`, `@PreAuthorize`, `@Validated`, `@Retryable` sab proxy-based → sabka same pitfall.
- Self-invocation: `this` target hai, proxy nahi (CGLIB mein bhi). Fixes: doosra bean > `@Lazy` self/`ObjectProvider` > `TransactionTemplate` > `AopContext` > AspectJ.
- Ordering: `@Order` kam = bahar. Tx default sabse andar. Retry tx ke bahar, security sabse bahar.
- Custom aspect: RUNTIME annotation + `@Around("@annotation(x)")`; exception nigalna nahi, tags bounded; Micrometer ke `@Timed`/`@Observed` pehle.

::: card
@q AOP kya hai aur kaunsi problem solve karta hai?
@a Cross-cutting concerns (transactions, security, logging, metrics, caching) ko business code se alag ek module (aspect) mein likhne ka tareeka. Bina AOP ke ye har method mein uljhe (tangling) aur hazaar jagah bikhre (scattering) hote hain. Aspect + pointcut se ek jagah likho, framework sahi methods pe laga deta hai.
:::

::: card
@q Aspect, join point, pointcut, advice aur advisor mein farak?
@a Aspect = concern ka module (`@Aspect` class). Join point = jahan lag sakta hai (Spring mein sirf bean method execution). Pointcut = kaunse join points (expression). Advice = kya aur kab karna hai (`@Before`, `@Around`...). Advisor = Spring ka ek pointcut + ek advice; `@Transactional` internally ek advisor hai.
:::

::: card
@q `@Around` advice ki do sabse common galtiyan?
@a `proceed()` call karna bhool jaana (asli method chalega hi nahi), aur `proceed()` ka result return na karna (caller ko null milta hai, primitive return pe exception). Teesri: exception catch karke nigal jaana, jisse caller ko success lagta hai.
:::

::: card
@q Spring AOP aur AspectJ mein kya farak hai?
@a Spring AOP runtime proxies banata hai: sirf Spring beans ke method executions, sirf proxy se guzarne wali calls; self-invocation, private, final, static advise nahi hote. AspectJ compile/load time pe bytecode weave karta hai: constructors, fields, private methods, self-invocation sab, par build complex. Spring sirf AspectJ ki annotations aur pointcut language use karta hai.
:::

::: card
@q JDK dynamic proxy aur CGLIB proxy mein farak?
@a JDK proxy target ke interfaces implement karta hai, sirf interface methods intercept karta hai, aur implementation class ka subtype nahi hota (class se inject karo toh failure). CGLIB runtime pe target class ka subclass banata hai, interface ki zaroorat nahi, par final class proxy nahi hoti aur final/private/static methods override nahi hote.
:::

::: card
@q Spring kab JDK proxy aur kab CGLIB use karta hai? Boot mein kya hota hai?
@a `proxyTargetClass = true` ho toh CGLIB; warna target interface implement karta ho toh JDK proxy; warna CGLIB. Spring Boot `spring.aop.proxy-target-class=true` default rakhta hai, toh Boot apps mein practically sab CGLIB proxies hain, jisse class-type injection bhi kaam karta hai.
:::

::: card
@q `final` method pe `@Transactional` lagaya aur NPE aaya. Kyun?
@a CGLIB final method override nahi kar sakta, toh call proxy instance pe hi chalti hai. Spring proxy Objenesis se banata hai, constructor ke bina, isliye proxy ke apne fields (injected dependencies) null hain. Advice nahi laga aur null field pe NPE. Fix: method se `final` hatao.
:::

::: card
@q Kaunse methods Spring AOP se advise nahi ho sakte?
@a `private`, `static`, `final` methods (CGLIB override nahi kar sakta), JDK proxy mein non-interface methods, aur same class ke andar se ki gayi calls (self-invocation). `new` se bane objects pe kuch bhi nahi. Framework 6+ mein CGLIB proxies protected/package-private methods ko advise kar sakti hain.
:::

::: card
@q Self-invocation pitfall kya hai?
@a Class ke andar `this.method()` call target object pe seedha jaati hai, proxy se nahi guzarti, toh us method ki `@Transactional`/`@Async`/`@Cacheable`/`@PreAuthorize` chupchaap kaam nahi karti. CGLIB mein bhi yahi hota hai, kyunki Spring ka proxy ek alag object hai jo target ko delegate karta hai; target ke andar `this` target hi hai.
:::

::: card
@q Self-invocation ke fixes kya hain, aur best kaunsa?
@a Best: method ko doosre bean mein le jao (saaf design). Phir: apna proxy `@Lazy` constructor param ya `ObjectProvider` se inject karke `self.method()`. Transactions ke liye `TransactionTemplate` (loops mein best). `AopContext.currentProxy()` with `exposeProxy = true` (Spring coupling). AspectJ weaving mode (build complexity).
:::

::: card
@q Self-invocation se `@PreAuthorize` bypass hona kyun serious hai?
@a Baaki annotations mein feature chupchaap nahi chalta (no tx, no cache), par yahan authorization check hi skip hota hai: public method bina check ke andar wale protected method ko call kare toh user bina permission ke action chala leta hai. Ye functional bug nahi, security vulnerability hai.
:::

::: card
@q `@Async` method same class se call kiya toh kya hoga?
@a Proxy bypass hota hai, toh method caller ke thread pe synchronously chalta hai: request thread block, koi parallelism nahi, aur `CompletableFuture` return type ho toh bhi already-completed future. Fix: `@Async` method ko alag bean mein rakho.
:::

::: card
@q `@Configuration` mein inter-bean method calls intercept hoti hain, par `@Service` mein self-invocation kyun nahi?
@a `@Configuration` class ka enhanced CGLIB subclass khud bean instance hai, toh `this.pool()` overridden method pe jaati hai. AOP proxy alag object hai jo target ko delegate karta hai; target ke andar `this` raw target hai, toh call proxy se nahi guzarti.
:::

::: card
@q Ek method pe kai aspects hon toh order kaise tay hota hai?
@a Aspect class pe `@Order`/`Ordered`: kam value = zyada precedence = bahar wala (andar jaate waqt pehle, bahar aate waqt last). Ek aspect class ke andar advice types: Around, Before, After, AfterReturning, AfterThrowing. Same type ke do advices ek aspect mein ho toh order undefined, alag aspects banao.
:::

::: card
@q Retry aur `@Transactional` ka order kya hona chahiye aur kyun?
@a Retry bahar, transaction andar, taaki har attempt fresh transaction mein ho. Deadlock/optimistic-lock failure pe DB transaction abort ho chuka hota hai; agar retry transaction ke andar ho toh baad wali successful attempt bhi commit nahi ho sakti. Transaction advisor default lowest precedence (sabse andar) hai, toh retry aspect ko kam order value do.
:::

::: card
@q Proxy ke andar advice chain kaise chalti hai?
@a Proxy method pe lagne wale advisors ke `MethodInterceptor`s ki ordered list banata hai aur ek `MethodInvocation` (ReflectiveMethodInvocation) chalata hai. Har interceptor `proceed()` se agle ko call karta hai, aakhri `proceed()` target method chalata hai, aur results ulte order mein wapas aate hain. Ek bean ka ek hi proxy, saare advisors usi chain mein.
:::

::: card
@q Kaise check karoge ki bean proxy hai ya nahi?
@a `AopUtils.isAopProxy(bean)`, `AopUtils.isCglibProxy(bean)`, `AopUtils.isJdkDynamicProxy(bean)`, aur asli class ke liye `AopProxyUtils.ultimateTargetClass(bean)`. Quick check: `bean.getClass().getName()` mein `$$SpringCGLIB$$` ya `$Proxy` dikhe toh proxy hai.
:::

::: card
@q Custom annotation-based aspect kaise likhoge?
@a `@Retention(RUNTIME)` annotation banao, `@Aspect @Component` class mein `@Around("@annotation(myAnno)")` advice jisme annotation parameter bind ho, `pjp.proceed()` call karke result return karo, exception record karke rethrow karo. `@Order` se transaction ke relative position tay karo. Production timing ke liye pehle Micrometer ka `@Timed`/`@Observed` dekho.
:::

::: card
@q Kaunse Spring features proxy-based hain?
@a `@Transactional` (TransactionInterceptor), `@Cacheable`/`@CacheEvict` (CacheInterceptor, `@EnableCaching`), `@Async` (`@EnableAsync`), `@PreAuthorize`/`@PostAuthorize` (`@EnableMethodSecurity`), class-level `@Validated` method validation, `@Repository` exception translation, aur Framework 7 ke `@Retryable`/`@ConcurrencyLimit` (`@EnableResilientMethods`). Sabka self-invocation pitfall same hai.
:::

::: quiz
@q `OrderService.place()` (bina annotation) andar se `this.audit()` call karta hai, aur `audit()` pe `@Transactional(propagation = REQUIRES_NEW)` hai. Controller `orderService.place()` call karta hai. `audit()` kis transaction mein chalega?
@options
- Apne naye transaction mein
- Bina transaction ke (ya caller ke transaction mein, agar koi ho), kyunki self-invocation proxy bypass karta hai
- Startup error
- `place()` ka transaction automatically ban jaayega
@answer 2
@explain `this.audit()` target pe seedhi call hai, `TransactionInterceptor` kabhi nahi chalta. REQUIRES_NEW ignore ho jaata hai.
:::

::: quiz
@q Plain Spring (Boot nahi, `proxyTargetClass` default false) mein `OrderServiceImpl implements OrderService` pe `@Transactional` hai. Controller constructor `OrderServiceImpl` type maangta hai. Kya hoga?
@options
- Sab theek chalega
- Startup pe error, kyunki JDK proxy sirf `OrderService` interface implement karta hai, `OrderServiceImpl` ka subtype nahi
- Transaction nahi lagega par app chalegi
- Spring automatically CGLIB pe switch karega
@answer 2
@explain Interface hai toh plain Spring JDK proxy banata hai, aur woh implementation class ka instance nahi. Boot `proxy-target-class=true` default rakh ke isse bachata hai.
:::

::: quiz
@q CGLIB proxied bean ka `public final` method `@Transactional` hai aur ek injected field use karta hai. Bahar se call karne pe kya hoga?
@options
- Transaction ke saath normal chalega
- Transaction nahi lagega aur injected field null milega (NPE), kyunki method proxy instance pe chalta hai
- Startup error
- Method do baar chalega
@answer 2
@explain CGLIB final method override nahi kar sakta. Proxy instance Objenesis se bina constructor ke bana, toh uske fields null hain.
:::

::: quiz
@q Ek aspect pe `@Order(1)` aur doosre pe `@Order(10)` hai. Method call pe sabse pehle kiski advice chalegi?
@options
- `@Order(10)` wale ki
- `@Order(1)` wale ki, kyunki kam value = zyada precedence = bahar
- Random
- Jo aspect pehle load hua
@answer 2
@explain Kam order value bahar wali layer hai: andar jaate waqt pehle, bahar aate waqt last.
:::

::: quiz
@q Deadlock pe retry karna hai. `@Retryable` aspect transaction ke **andar** laga hai (tx outer). Kya hoga?
@options
- Har attempt naye transaction mein, sab theek
- Saare attempts ek hi (pehle se aborted) transaction mein, toh baad ki attempt bhi commit nahi ho payegi
- Retry kabhi trigger nahi hoga
- Transaction do baar commit hoga
@answer 2
@explain Retry bahar hona chahiye taaki har attempt fresh transaction le. Tx advisor default sabse andar hota hai; retry ko zyada precedence do.
:::

::: quiz
@q Spring AOP mein kaunsa join point supported hai?
@options
- Field read/write
- Constructor execution
- Spring bean ke method ka execution (proxy ke through)
- Static initializer
@answer 3
@explain Spring AOP sirf method execution join points support karta hai. Fields, constructors, static init ke liye AspectJ weaving chahiye.
:::

::: quiz
@q `@Around` advice mein `pjp.proceed();` call kiya par uska result return nahi kiya, method `return null;` pe khatam. Method `Order` return karta hai. Caller ko kya milega?
@options
- Asli `Order`
- `null`
- Exception
- Proxy object
@answer 2
@explain Around advice ka return value hi caller ko milta hai. `proceed()` ka result return karna zaroori hai.
:::

::: quiz
@q Self-invocation ka sabse saaf design-level fix kya hai?
@options
- `AopContext.currentProxy()` har jagah
- Advised method ko ek alag bean mein le jaana aur us bean ko inject karna
- Method ko `private` bana dena
- `@Transactional` class level pe lagana
@answer 2
@explain Alag bean ka proxy inject hota hai, toh call proxy se guzarti hai. Class-level `@Transactional` bhi self-call ko proxy se nahi guzaarta.
:::

::: quiz
@q `@Transactional` private method pe laga hai aur public method use call karta hai (public method pe koi annotation nahi). Kya hoga?
@options
- Private method transactional hoga
- Koi transaction nahi: private method proxy override nahi kar sakta, aur call bhi andar se hai
- Compile error
- Spring startup pe warning deke private ko public bana dega
@answer 2
@explain Proxy-based AOP private methods ko kabhi advise nahi karta, aur self-invocation bhi hai. Koi error nahi aata, isliye bug chhupa rehta hai.
:::

::: quiz
@q Boot 4 app mein ek CGLIB proxied bean ka class name kaisa dikhega?
@options
- `OrderService$Proxy`
- `OrderService$$SpringCGLIB$$0` jaisa
- `com.sun.proxy.$Proxy12`
- `OrderService`
@answer 2
@explain Spring ke repackaged CGLIB proxies ke naam mein `$$SpringCGLIB$$` hota hai. `$Proxy` naam JDK dynamic proxies ke hote hain.
:::
