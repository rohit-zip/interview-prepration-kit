# Spring MVC: DispatcherServlet, filters vs interceptors

Roz `@RestController` likhte ho, `@GetMapping` lagate ho, JSON aa jaata hai. Par interview mein jab poochha jaata hai "ek HTTP request tumhare controller tak kaise pahunchti hai?", toh zyada tar log "DispatcherServlet controller call karta hai" bol ke ruk jaate hain. SDE-2 level pe expectation isse kaafi zyada hai: Tomcat ka thread, filter chain, `DispatcherServlet` ka `doDispatch`, `HandlerMapping` aur `HandlerAdapter`, argument resolvers, `HttpMessageConverter`, exception resolvers, aur interceptors ke teen hooks kab chalte hain (aur kab **nahi** chalte). Is chapter mein poora safar step by step: filters vs interceptors vs AOP ka farak, `OncePerRequestFilter`, ordering, content negotiation, Framework 7 ki native API versioning, thread-per-request model aur virtual threads, aur aakhir mein WebFlux kab chunna chahiye.

Pichhle chapter ([AOP & proxies](#/topic/spring-05)) ka proxy wala funda yahan bhi kaam aayega, kyunki "filter vs interceptor vs aspect" ka jawab basically ye hai ki **kaun kis layer pe wrap karta hai**.

## Badi picture: request ka safar

Pehle poora route ek nazar mein, phir har station pe rukenge:

```mermaid
sequenceDiagram
    participant C as Client
    participant T as Tomcat worker thread
    participant F as Filter chain
    participant D as DispatcherServlet
    participant H as HandlerMapping and Adapter
    participant K as Controller
    C->>T: HTTP request
    T->>F: doFilter()
    F->>D: service() after last filter
    D->>H: getHandler() then handle()
    H->>K: resolved arguments
    K-->>H: return value
    H-->>D: body written by HttpMessageConverter
    D-->>F: afterCompletion done
    F-->>T: filters unwind
    T-->>C: HTTP response
```

Step by step:

1. **Servlet container (Tomcat)**: connector socket se bytes padhta hai, HTTP parse karta hai, `HttpServletRequest`/`HttpServletResponse` objects banata hai, aur request ko apne **worker thread pool** ke ek thread ko de deta hai. Ab se response likhne tak (sync model mein) yahi ek thread saara kaam karega.
2. **Filter chain**: Servlet spec ke `jakarta.servlet.Filter`. Spring Security ka poora kaam yahin hota hai, plus encoding, CORS, logging, tracing filters.
3. **`DispatcherServlet`**: Spring MVC ka **front controller**. Ek hi servlet saari requests leta hai (`/` pe mapped) aur unhe sahi handler tak bhejta hai.
4. **`HandlerMapping`**: "is URL + method ke liye kaunsa handler?" Jawab ek `HandlerExecutionChain` hota hai: handler (tumhara controller method) + uske interceptors.
5. **`HandlerAdapter`**: handler ko actually call kaise karein. `@RequestMapping` methods ke liye `RequestMappingHandlerAdapter`.
6. **Argument resolvers**: `@PathVariable`, `@RequestParam`, `@RequestBody`, `Principal`... har parameter ki value kahan se aayegi.
7. **Controller**: tumhara code.
8. **Return value handlers + `HttpMessageConverter`**: return value ko response body mein badalna (JSON ke liye Jackson; Boot 4 mein **Jackson 3**).
9. **View** (sirf server-side rendering mein): `ViewResolver` naam se template dhoondhta hai (Thymeleaf etc.). REST APIs mein ye step hota hi nahi.
10. Wapas: interceptors ke `postHandle`/`afterCompletion`, phir filters unwind hote hain, aur container response flush karta hai.

::: interview
"Request controller tak kaise pahunchti hai?" ka 30-second jawab: **Tomcat thread → filter chain (Security yahin) → DispatcherServlet → HandlerMapping se handler + interceptors → interceptor preHandle → HandlerAdapter argument resolvers se params banata hai → controller → return value handler / HttpMessageConverter JSON likhta hai → postHandle → afterCompletion → filters unwind.** Exceptions `HandlerExceptionResolver` sambhalta hai (`@ControllerAdvice` isi ka hissa hai).
:::

## Servlet container aur thread-per-request model

Spring MVC **Servlet API** ke upar bana hai. Boot app mein Tomcat embedded hai (Boot 4 mein Tomcat default hai, Jetty alternative; Undertow support Boot 4 mein hata diya gaya). Tomcat ka NIO connector roughly aise kaam karta hai:

| Component | Kaam |
|---|---|
| Acceptor thread | Naye TCP connections accept karta hai |
| Poller thread(s) | NIO selector se dekhte hain kaunse sockets pe data ready hai |
| Worker threads (`http-nio-8080-exec-N`) | Request process karte hain: filters, servlet, tumhara controller, DB call, sab |

Default limits (Boot ke `server.tomcat.*` properties, approximate defaults):

| Property | Default | Matlab |
|---|---|---|
| `server.tomcat.threads.max` | 200 | Ek saath zyada se zyada 200 requests process ho sakti hain |
| `server.tomcat.threads.min-spare` | 10 | Hamesha zinda rehne wale threads |
| `server.tomcat.max-connections` | 8192 | Kitne connections open reh sakte hain (idle keep-alive bhi) |
| `server.tomcat.accept-count` | 100 | Saare threads busy aur connections full hone pe OS-level queue |

Ye **thread-per-request** model hai: ek request = ek worker thread, shuru se end tak. Isi model pe Spring ki kaafi saari "magic" tiki hai, kyunki bahut kuch **`ThreadLocal`** mein rakha jaata hai:

- `RequestContextHolder`: current request ke attributes (isliye kahin se bhi `HttpServletRequest` mil jaata hai).
- `SecurityContextHolder`: logged-in user ([spring-11](#/topic/spring-11)).
- `TransactionSynchronizationManager`: current transaction aur DB connection ([spring-09](#/topic/spring-09)).
- Logging ka `MDC` (traceId, userId).

Isi wajah se: agar controller ke andar `CompletableFuture.supplyAsync(...)` se naya thread chalaya, toh wahan na security context hai, na transaction, na MDC. Ye trap [MT chapter 12](#/topic/mt-12) mein ThreadLocal ke saath detail mein aaya tha.

### Problem: blocking I/O aur 200 threads

Typical SDE-2 service ka request time: 5 ms CPU, 80 ms DB aur downstream HTTP calls ka intezaar. Platform thread us 80 ms mein bas park pada rehta hai. 200 threads ka matlab roughly `200 / 0.085 s ≈ 2,350 req/s` ki upper limit (back-of-envelope, real number GC, pool aur downstream pe depend karega). Traffic isse zyada aaya toh requests `accept-count` queue mein wait karengi, latency badhegi, phir connection refused.

Do raste hain: threads badhao (har platform thread ~1 MB stack reserve aur context switching ka kharcha), ya **blocking hi hatao** (WebFlux) ya **threads sasti karo** (virtual threads). Dono pe aage aate hain.

## Filter chain

Filter Servlet spec ka concept hai, Spring ka nahi. Har filter ka ek method:

```java nocheck
public interface Filter {
    void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
            throws IOException, ServletException;
}
```

Filter ke paas **raw request/response** hote hain, aur `chain.doFilter(req, res)` call karna uski marzi hai. Ye "around" style hai: `chain.doFilter` se pehle ka code request pe, baad ka code response pe chalta hai. Call hi nahi kiya toh request wahin ruk gayi (jaise Security 401 bhej de). Filter request/response ko **wrap** bhi kar sakta hai (`HttpServletRequestWrapper`), jaise body ko do baar padhne ke liye `ContentCachingRequestWrapper`.

### Boot mein filter register karna

Teen tareeke:

```java nocheck
// 1. Any Filter bean is picked up automatically and mapped to /*
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class RequestIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String id = Optional.ofNullable(req.getHeader("X-Request-Id")).orElse(UUID.randomUUID().toString());
        MDC.put("requestId", id);
        res.setHeader("X-Request-Id", id);
        try {
            chain.doFilter(req, res);
        } finally {
            MDC.remove("requestId");           // the worker thread is reused: always clean up
        }
    }
}

// 2. FilterRegistrationBean: URL patterns, order, dispatcher types, enable/disable
@Configuration
class FilterConfig {
    @Bean
    FilterRegistrationBean<AuditFilter> auditFilter() {
        var reg = new FilterRegistrationBean<>(new AuditFilter());
        reg.addUrlPatterns("/api/*");
        reg.setOrder(5);
        return reg;
    }
}

// 3. @WebFilter + @ServletComponentScan (plain servlet style, rarely needed in Boot)
```

::: warn
Filter ko `@Component` banaya **aur** `FilterRegistrationBean` mein bhi daala toh woh do baar register ho sakta hai. Aur agar tum Spring Security ke andar custom filter (`http.addFilterBefore(...)`) daal rahe ho aur use `@Component` bhi bana diya, toh woh Security chain mein bhi chalega aur servlet chain mein bhi: do baar. Fix: `@Component` hatao, ya ek `FilterRegistrationBean` bana ke `setEnabled(false)` kar do.
:::

### `OncePerRequestFilter` kyun?

Servlet mein ek hi HTTP request ke andar ek se zyada **dispatch** ho sakte hain:

- `REQUEST`: normal pehla dispatch.
- `FORWARD` / `INCLUDE`: server-side forward (JSP era, ab kam).
- `ERROR`: exception container tak pahuncha toh container `/error` pe forward karta hai (Boot ka `BasicErrorController`).
- `ASYNC`: `DeferredResult`/`Callable` complete hone pe dobara dispatch.

Plain `Filter` ek request ke andar har applicable dispatch pe dobara chal sakta hai: auth do baar, logging do baar, metrics double count. Spring ka **`OncePerRequestFilter`** ek request attribute set karke guarantee deta hai ki `doFilterInternal` ek request mein ek hi baar chale. Extra hooks: `shouldNotFilter(request)` (jaise `/actuator/**` skip), `shouldNotFilterAsyncDispatch()`, `shouldNotFilterErrorDispatch()`. Practically: **custom filters hamesha `OncePerRequestFilter` se banao.**

### Ordering

Filters ka order `@Order` / `Ordered` / `FilterRegistrationBean.setOrder` se aata hai: **chhota number pehle** chalta hai (request ke raaste pe), aur response ke raaste pe sabse aakhir mein. Kuch reference points (approximate, versions ke saath badal sakte hain):

| Filter | Order | Kyun |
|---|---|---|
| `CharacterEncodingFilter` (Boot) | `HIGHEST_PRECEDENCE` | Body padhne se pehle encoding set honi chahiye |
| Observation / tracing filter | bahut pehle | Poori request ka time aur trace chahiye |
| Spring Security (`DelegatingFilterProxy` → `FilterChainProxy`) | `-100` (`spring.security.filter.order`) | Auth sabse pehle, par encoding ke baad |
| Tumhare custom filters (bina order) | `LOWEST_PRECEDENCE` | Security ke baad |

Matlab bina order diye tumhara logging filter Security ke **baad** chalega, aur 401 wali requests log hi nahi hongi. Request-id/MDC jaisa filter Security se pehle chahiye toh order `-101` ya usse kam do.

::: note
Spring Security khud ek **filter ke andar filter chain** hai. Servlet chain mein sirf ek filter dikhta hai (`DelegatingFilterProxy`), jo Spring ke `FilterChainProxy` bean ko delegate karta hai, aur woh andar apne 15-20 security filters (CORS, CSRF, authentication, authorization, exception translation...) chalata hai. Detail [spring-11](#/topic/spring-11) mein.
:::

## `DispatcherServlet` ke andar: `doDispatch`

`DispatcherServlet` ek normal `HttpServlet` hai. Boot use auto-configure karke `/` pe register kar deta hai (`DispatcherServletAutoConfiguration`). Startup pe ye Spring context se apne "strategy" beans utha leta hai: handler mappings, handler adapters, exception resolvers, view resolvers, message converters. Har request pe iska dil `doDispatch()` chalta hai. Simplified version (asli code mein async, multipart aur last-modified handling bhi hai):

```java nocheck
protected void doDispatch(HttpServletRequest request, HttpServletResponse response) throws Exception {
    HandlerExecutionChain mappedHandler = null;
    ModelAndView mv = null;
    Exception dispatchException = null;
    try {
        mappedHandler = getHandler(request);                  // 1. ask each HandlerMapping
        if (mappedHandler == null) { noHandlerFound(request, response); return; }   // 404

        HandlerAdapter ha = getHandlerAdapter(mappedHandler.getHandler());          // 2. who can invoke it?

        if (!mappedHandler.applyPreHandle(request, response)) return;               // 3. interceptors, in order

        mv = ha.handle(request, response, mappedHandler.getHandler());              // 4. resolve args, call, write body

        mappedHandler.applyPostHandle(request, response, mv);                       // 5. reverse order
    } catch (Exception ex) {
        dispatchException = ex;
    }
    processDispatchResult(request, response, mappedHandler, mv, dispatchException); // 6. exception resolvers or view render
    // inside processDispatchResult: mappedHandler.triggerAfterCompletion(...)       // 7. reverse order, always
}
```

### 1. `HandlerMapping`: kaun handle karega?

Context mein kai `HandlerMapping` beans hote hain, order mein try kiye jaate hain:

| HandlerMapping | Kya map karta hai |
|---|---|
| `RequestMappingHandlerMapping` | `@RequestMapping` / `@GetMapping`... wale controller methods (99% cases) |
| `RouterFunctionMapping` | Functional endpoints (`RouterFunction<ServerResponse>`) |
| `SimpleUrlHandlerMapping` | Static resources (`/static/**`, `/webjars/**`), view controllers |
| `BeanNameUrlHandlerMapping` | Bean ka naam hi URL (purana style) |

`RequestMappingHandlerMapping` startup pe saare `@Controller` beans scan karke ek registry banata hai: path pattern + HTTP method + `consumes` + `produces` + `params` + `headers` (+ Framework 7 mein **version**) → `HandlerMethod`. Request aane pe saare matching candidates mein se **sabse specific** chuna jaata hai (`/users/me` jeetega `/users/{id}` se). Do mappings barabar specific hain toh startup pe hi "Ambiguous mapping" error aata hai, jo achhi baat hai.

Path matching default se `PathPatternParser` se hota hai (Boot 2.6+ se). Do cheezein yaad rakho:

- **Trailing slash**: Framework 6 se `/users/` aur `/users` alag hain. Pehle dono match ho jaate the. Upgrade ke baad 404 aaye toh yahi suspect hai.
- **Suffix pattern matching** (`/users.json`) bhi hat chuka hai; format chahiye toh `Accept` header use karo.

Mila nahi toh `noHandlerFound`: Boot 3.2+ / Framework 6.1+ mein ye `NoResourceFoundException` / `NoHandlerFoundException` ke through 404 banta hai, jise `@ControllerAdvice` pakad sakta hai ([spring-07](#/topic/spring-07)).

### 2. `HandlerAdapter`: invoke kaise karein?

`DispatcherServlet` ko nahi pata handler kis type ka hai: annotated method, `HttpRequestHandler`, ya functional `HandlerFunction`. Isliye **adapter pattern** ([lld-07](#/topic/lld-07)): har handler type ka ek adapter, aur dispatcher bas `ha.handle(...)` bolta hai. `@RequestMapping` methods ke liye `RequestMappingHandlerAdapter` sabse important hai, kyunki asli kaam (argument resolution, invocation, return value handling) wahi karta hai.

### 3. Argument resolvers

Tumhare controller method ke har parameter ke liye adapter list of `HandlerMethodArgumentResolver` mein se pehla resolver dhoondhta hai jo `supportsParameter()` pe `true` bole:

| Parameter | Resolver (roughly) | Value kahan se |
|---|---|---|
| `@PathVariable Long id` | `PathVariableMethodArgumentResolver` | URI template variables |
| `@RequestParam int page` | `RequestParamMethodArgumentResolver` | Query string / form data |
| `@RequestBody OrderDto dto` | `RequestResponseBodyMethodProcessor` | Body, `HttpMessageConverter` se deserialize |
| `@RequestHeader`, `@CookieValue` | Header / cookie resolvers | Headers, cookies |
| `HttpServletRequest`, `Principal`, `Locale` | Servlet / principal resolvers | Current request |
| `@AuthenticationPrincipal` | Security ka resolver | `SecurityContextHolder` |
| `Pageable` | Spring Data ka resolver | `?page=0&size=20&sort=name,desc` |

String se `Long`, `LocalDate`, enum etc. mein conversion `ConversionService` / `WebDataBinder` karta hai. Conversion fail (`/users/abc` jab `Long id` chahiye) → `MethodArgumentTypeMismatchException` → 400. `@RequestBody` pe `@Valid` laga hai toh validation bhi yahin hoti hai ([spring-07](#/topic/spring-07)).

Apna resolver bhi bana sakte ho, jaise har controller mein `@CurrentTenant Tenant t`:

```java nocheck
public class CurrentTenantResolver implements HandlerMethodArgumentResolver {
    @Override
    public boolean supportsParameter(MethodParameter p) {
        return p.hasParameterAnnotation(CurrentTenant.class) && p.getParameterType() == Tenant.class;
    }

    @Override
    public Object resolveArgument(MethodParameter p, ModelAndViewContainer mav,
                                  NativeWebRequest req, WebDataBinderFactory binders) {
        String id = req.getHeader("X-Tenant-Id");
        if (id == null) throw new MissingRequestHeaderException("X-Tenant-Id", p);
        return new Tenant(id);
    }
}

@Configuration
class WebConfig implements WebMvcConfigurer {
    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new CurrentTenantResolver());
    }
}
```

### 4. Return value handlers aur `HttpMessageConverter`

Method return hua. Ab `HandlerMethodReturnValueHandler` decide karta hai uska kya karna hai:

| Return type | Handler | Result |
|---|---|---|
| `@ResponseBody` / `@RestController` method ka koi object | `RequestResponseBodyMethodProcessor` | Converter se body mein likha |
| `ResponseEntity<T>` | `HttpEntityMethodProcessor` | Status + headers + body |
| `String` (plain `@Controller`) | View name handler | `ViewResolver` se template |
| `DeferredResult`, `Callable`, `CompletableFuture`, `SseEmitter` | Async handlers | Async processing shuru |

Body likhne ke liye Spring ek **`HttpMessageConverter`** chunta hai, do cheezon pe: return ka Java type, aur client ka `Accept` header (content negotiation, neeche detail). Common converters: `StringHttpMessageConverter`, `ByteArrayHttpMessageConverter`, aur JSON ke liye Jackson wala.

::: note
**Boot 4 / Framework 7 aur Jackson 3**: Boot 4 mein default JSON library **Jackson 3** hai. Packages `com.fasterxml.jackson.*` se badal ke `tools.jackson.*` ho gaye (annotations jaise `@JsonProperty` purane `com.fasterxml.jackson.annotation` package mein hi hain), aur Framework 7 mein Jackson 3 ke liye naya converter hai (`JacksonJsonHttpMessageConverter`), jabki Jackson 2 wala `MappingJackson2HttpMessageConverter` deprecated hai. Jackson 3 mein `ObjectMapper` ki jagah immutable `JsonMapper` builder style preferred hai, aur kuch defaults badle hain (jaise dates ab default se timestamps ke bajaye ISO strings). Custom `ObjectMapper` beans aur `Jackson2ObjectMapperBuilderCustomizer` wala code migration mein dhyaan maangta hai: exact steps Boot 4 migration guide mein dekho.
:::

Ek important detail: `@ResponseBody` ke case mein body **`ha.handle()` ke andar hi** response mein likh di jaati hai. Iska matlab interceptor ka `postHandle` jab chalta hai, response aksar commit ho chuka hota hai: ab headers ya body badalna kaam nahi karega. Body ko wrap/modify karna hai (jaise har response ko `{data: ...}` envelope mein daalna) toh **`ResponseBodyAdvice`** use karo, jo converter likhne se theek pehle chalta hai. Request body ke liye `RequestBodyAdvice` hai.

### 5–7. `postHandle`, exception resolvers, `afterCompletion`

- Handler fail hua toh `processDispatchResult` exception ko `HandlerExceptionResolver` list ko deta hai. `@ExceptionHandler` / `@ControllerAdvice` waala resolver (`ExceptionHandlerExceptionResolver`) sabse pehle try hota hai. Resolve hua toh client ko proper error response (jaise `ProblemDetail`) jaata hai. Poori kahani [spring-07](#/topic/spring-07) mein.
- Server-side rendering mein `ModelAndView` ke view name ko `ViewResolver` asli `View` mein badalta hai aur render karta hai.
- Aakhir mein `afterCompletion` **hamesha** (un interceptors ke liye jinka `preHandle` `true` laut chuka tha).

## HandlerInterceptor

Interceptor Spring MVC ka concept hai: `DispatcherServlet` ke **andar**, handler mil jaane ke **baad** chalta hai. Isliye use pata hota hai ki kaunsa controller method chalne wala hai (`handler` parameter ek `HandlerMethod` hota hai, jis pe annotations padh sakte ho).

```java nocheck
public interface HandlerInterceptor {
    default boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
        return true;     // false = stop here: no controller call, no postHandle
    }
    default void postHandle(HttpServletRequest req, HttpServletResponse res, Object handler,
                            @Nullable ModelAndView mv) throws Exception {}
    default void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object handler,
                                 @Nullable Exception ex) throws Exception {}
}
```

| Hook | Kab | Order | Exception pe? |
|---|---|---|---|
| `preHandle` | Handler se pehle | Registration order | Agar `false` return kiya, toh chain yahin rukti hai |
| `postHandle` | Handler successful return ke baad, view render se pehle | **Ulta** order | ✗ handler ne exception phenka toh skip |
| `afterCompletion` | Sab kuch khatam hone ke baad (view render bhi) | **Ulta** order | ✓ hamesha, par sirf un interceptors ka jinka `preHandle` `true` tha |

`afterCompletion` ka `ex` parameter sirf tab non-null hota hai jab exception **resolve nahi** hua. `@ExceptionHandler` ne sambhal liya toh `ex` null aata hai: isliye "error metrics" ke liye `afterCompletion` ke `ex` pe bharosa mat karo, response status dekho.

Registration:

```java nocheck
@Configuration
class WebConfig implements WebMvcConfigurer {
    private final RateLimitInterceptor rateLimit;
    WebConfig(RateLimitInterceptor rateLimit) { this.rateLimit = rateLimit; }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(rateLimit)
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/health")
                .order(1);
    }
}

@Component
class RateLimitInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
        if (handler instanceof HandlerMethod hm && hm.hasMethodAnnotation(SkipRateLimit.class)) return true;
        if (!allow(req.getRemoteAddr())) {
            res.setStatus(429);
            return false;                 // controller never runs
        }
        return true;
    }
    private boolean allow(String ip) { return true; /* token bucket, see hld-20 */ }
}
```

::: tip
Interceptor **thread-safe** hona chahiye: ye ek singleton hai jo saari requests ke beech share hota hai. `preHandle` mein start time instance field mein mat rakho; `request.setAttribute("start", ...)` karo aur `afterCompletion` mein wahi se padho.
:::

## Simulation: filters aur interceptors ka order

Neeche plain JDK Java mein filter chain + `DispatcherServlet` + do interceptors ka chhota model hai. Ye Tomcat ke `ApplicationFilterChain` (position counter wali chain) aur `HandlerExecutionChain` (`applyPreHandle` / `applyPostHandle` / `triggerAfterCompletion`) ka logic copy karta hai. Chaar requests chalate hain: happy path, bina token (filter rok deta hai), interceptor `false` deta hai, aur controller exception phenkta hai. Indentation se nesting dikhti hai.

```java run
import java.util.*;

// Minimal stand-ins for the Servlet and Spring MVC contracts
record Request(String path, String token) {}

interface Filter {
    void doFilter(Request req, List<String> log, FilterChain chain);
}

class FilterChain {
    private final List<Filter> filters;
    private final DispatcherServlet servlet;
    private int pos = 0;                                   // like Tomcat's ApplicationFilterChain: one per request

    FilterChain(List<Filter> filters, DispatcherServlet servlet) {
        this.filters = filters;
        this.servlet = servlet;
    }

    void doFilter(Request req, List<String> log) {
        if (pos < filters.size()) filters.get(pos++).doFilter(req, log, this);
        else servlet.service(req, log);                    // end of the chain: the servlet itself
    }
}

interface HandlerInterceptor {
    default boolean preHandle(Request req, List<String> log) { return true; }
    default void postHandle(Request req, List<String> log) {}
    default void afterCompletion(Request req, List<String> log, Exception ex) {}
}

class DispatcherServlet {
    private final List<HandlerInterceptor> interceptors;

    DispatcherServlet(List<HandlerInterceptor> interceptors) { this.interceptors = interceptors; }

    void service(Request req, List<String> log) {
        log.add("  DispatcherServlet: handler found for " + req.path());
        int applied = -1;                                  // index of the last interceptor whose preHandle returned true
        try {
            for (int i = 0; i < interceptors.size(); i++) {
                if (!interceptors.get(i).preHandle(req, log)) {
                    triggerAfterCompletion(applied, req, log);
                    return;                                // request stops here, no controller call
                }
                applied = i;
            }
            handle(req, log);
            for (int i = interceptors.size() - 1; i >= 0; i--) interceptors.get(i).postHandle(req, log);
        } catch (RuntimeException e) {
            // a HandlerExceptionResolver (@ExceptionHandler) handles it: postHandle is skipped, and since
            // the exception was resolved, afterCompletion receives null (an unresolved one would be passed on)
            log.add("  resolver: '" + e.getMessage() + "' -> 500 ProblemDetail, postHandle skipped");
        }
        triggerAfterCompletion(applied, req, log);
    }

    private void triggerAfterCompletion(int applied, Request req, List<String> log) {
        for (int i = applied; i >= 0; i--) interceptors.get(i).afterCompletion(req, log, null);
    }

    private void handle(Request req, List<String> log) {
        if (req.path().equals("/boom")) throw new IllegalStateException("db down");
        log.add("      controller: OrderController.get()");
    }
}

class LoggingFilter implements Filter {
    public void doFilter(Request req, List<String> log, FilterChain chain) {
        log.add("LoggingFilter before");
        chain.doFilter(req, log);
        log.add("LoggingFilter after");
    }
}

class SecurityFilter implements Filter {
    public void doFilter(Request req, List<String> log, FilterChain chain) {
        log.add(" SecurityFilter before");
        if (req.token() == null) {
            log.add(" SecurityFilter: no token, 401, chain NOT continued");
            return;
        }
        chain.doFilter(req, log);
        log.add(" SecurityFilter after");
    }
}

class TimingInterceptor implements HandlerInterceptor {
    public boolean preHandle(Request r, List<String> log) { log.add("   Timing.preHandle"); return true; }
    public void postHandle(Request r, List<String> log) { log.add("   Timing.postHandle"); }
    public void afterCompletion(Request r, List<String> log, Exception ex) {
        log.add("   Timing.afterCompletion ex=" + (ex == null ? "none" : ex.getMessage()));
    }
}

class TenantInterceptor implements HandlerInterceptor {
    public boolean preHandle(Request r, List<String> log) {
        boolean ok = !r.path().startsWith("/admin");
        log.add("    Tenant.preHandle -> " + ok);
        return ok;
    }
    public void postHandle(Request r, List<String> log) { log.add("    Tenant.postHandle"); }
    public void afterCompletion(Request r, List<String> log, Exception ex) { log.add("    Tenant.afterCompletion"); }
}

public class Main {
    static void run(String title, Request req) {
        DispatcherServlet ds = new DispatcherServlet(List.of(new TimingInterceptor(), new TenantInterceptor()));
        List<String> log = new ArrayList<>();
        new FilterChain(List.of(new LoggingFilter(), new SecurityFilter()), ds).doFilter(req, log);
        System.out.println("== " + title);
        log.forEach(System.out::println);
    }

    public static void main(String[] args) {
        run("GET /orders/7 (happy path)", new Request("/orders/7", "t1"));
        run("GET /orders/7 without token", new Request("/orders/7", null));
        run("GET /admin/stats (interceptor says no)", new Request("/admin/stats", "t1"));
        run("GET /boom (controller throws)", new Request("/boom", "t1"));
    }
}
```

```output
== GET /orders/7 (happy path)
LoggingFilter before
 SecurityFilter before
  DispatcherServlet: handler found for /orders/7
   Timing.preHandle
    Tenant.preHandle -> true
      controller: OrderController.get()
    Tenant.postHandle
   Timing.postHandle
    Tenant.afterCompletion
   Timing.afterCompletion ex=none
 SecurityFilter after
LoggingFilter after
== GET /orders/7 without token
LoggingFilter before
 SecurityFilter before
 SecurityFilter: no token, 401, chain NOT continued
LoggingFilter after
== GET /admin/stats (interceptor says no)
LoggingFilter before
 SecurityFilter before
  DispatcherServlet: handler found for /admin/stats
   Timing.preHandle
    Tenant.preHandle -> false
   Timing.afterCompletion ex=none
 SecurityFilter after
LoggingFilter after
== GET /boom (controller throws)
LoggingFilter before
 SecurityFilter before
  DispatcherServlet: handler found for /boom
   Timing.preHandle
    Tenant.preHandle -> true
  resolver: 'db down' -> 500 ProblemDetail, postHandle skipped
    Tenant.afterCompletion
   Timing.afterCompletion ex=none
 SecurityFilter after
LoggingFilter after
```

Output se jo patterns nikalte hain, wahi interview mein bolne hain:

- **Filters onion ki tarah** hain: `before` order mein, `after` ulte order mein, kyunki har filter `chain.doFilter()` ke andar baaki sab ko wrap karta hai. Ye **Chain of Responsibility** pattern hai ([lld-10](#/topic/lld-10)).
- Bina token wali request mein `SecurityFilter` ne `chain.doFilter()` call hi nahi kiya, toh `DispatcherServlet` tak kuch pahuncha hi nahi: na interceptor, na controller. Par `LoggingFilter after` phir bhi chala, kyunki woh pehle se chain ke andar tha.
- Interceptor ne `false` diya toh sirf **pehle waale successful interceptors** ka `afterCompletion` chala (`Timing`), `Tenant` ka nahi, aur `postHandle` kisi ka nahi.
- Controller fail hua toh `postHandle` skip, `afterCompletion` dono ka chala, aur exception resolve ho gaya tha isliye `ex=none`. Filters ko exception dikha bhi nahi, unke liye ye ek normal 500 response tha.

## Filters vs interceptors vs AOP

Teeno "cross-cutting" kaam ke liye hain, par alag layers pe:

| | Servlet `Filter` | `HandlerInterceptor` | AOP aspect (`@Around`) |
|---|---|---|---|
| Kiska concept | Servlet spec (Tomcat chalata hai) | Spring MVC (`DispatcherServlet` chalata hai) | Spring AOP (proxy, [spring-05](#/topic/spring-05)) |
| Kab chalta hai | `DispatcherServlet` se **pehle** | Handler chunne ke baad, controller ke aas-paas | Kisi bhi Spring bean ke method call pe |
| Kya dikhta hai | Raw request/response, wrap kar sakta hai | Request/response + `HandlerMethod` (annotations) | Method arguments aur return value (typed objects) |
| Request rok sakta hai | ✓ (`chain.doFilter` mat bulao) | ✓ (`preHandle` → `false`) | ✓ (`proceed()` mat bulao / exception) |
| Request body/response replace karna | ✓ wrapper se | ✗ (body ke liye `RequestBodyAdvice`/`ResponseBodyAdvice`) | Return value badal sakta hai |
| Static resources, 404, Security pe chalta hai | ✓ sab requests pe | Sirf mapped handlers pe | ✗ (sirf proxied beans) |
| `@ControllerAdvice` iske exceptions pakadta hai | ✗ | ✓ (`preHandle` ke exceptions bhi) | ✓ agar controller ke andar phenka |
| Typical use | Security, CORS, encoding, request-id/MDC, tracing, gzip, request logging | Rate limiting per endpoint, tenant check, locale, handler-specific audit | `@Transactional`, `@Cacheable`, retry, service-level metrics, audit on domain methods |

Ek line ka rule: **HTTP level ka kaam jo har request pe chahiye → filter. Controller-aware kaam (kaunsa handler chal raha hai) → interceptor. Business method level ka kaam (HTTP se independent, Kafka listener ya scheduler se bhi chale) → AOP.**

::: warn
`@ControllerAdvice` **filter mein phenke gaye exceptions nahi pakad sakta**, kyunki filter `DispatcherServlet` ke bahar chalta hai. JWT filter ne expired token pe exception phenka toh woh container tak jaata hai, Boot ka `/error` page (ya default JSON) aata hai, tumhara sundar `ProblemDetail` nahi. Fix: filter ke andar hi `try/catch` karke response likho, ya Spring Security ke `AuthenticationEntryPoint` / `AccessDeniedHandler` use karo, ya `HandlerExceptionResolver` bean inject karke usse resolve karwao.
:::

## `@RestController` ki details

`@RestController` = `@Controller` + `@ResponseBody`. `@Controller` khud ek `@Component` hai, toh component scan use bean banata hai, aur `RequestMappingHandlerMapping` use handler ke roop mein pehchaanta hai. `@ResponseBody` class level pe hai toh har method ka return value view name nahi, body hai.

```java nocheck
@RestController
@RequestMapping("/api/orders")
class OrderController {
    private final OrderService service;
    OrderController(OrderService service) { this.service = service; }

    @GetMapping("/{id}")
    OrderDto get(@PathVariable long id) {                       // 200 + JSON
        return service.find(id);
    }

    @GetMapping
    Page<OrderDto> list(@RequestParam(defaultValue = "PLACED") Status status, Pageable pageable) {
        return service.list(status, pageable);
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<OrderDto> create(@Valid @RequestBody CreateOrderRequest req) {
        OrderDto created = service.create(req);
        URI location = URI.create("/api/orders/" + created.id());
        return ResponseEntity.created(location).body(created);   // 201 + Location header
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)                        // 204, fixed status
    void cancel(@PathVariable long id) {
        service.cancel(id);
    }
}
```

Kuch baatein jo interview mein ya production mein kaam aati hain:

- **Controller singleton hai**, request-per-thread model mein ek hi object pe 200 threads ek saath chalte hain. Controller mein mutable instance fields = race condition. State request/method ke andar rakho.
- **Status code control**: fixed status → `@ResponseStatus`; dynamic status/headers → `ResponseEntity`. Return `null` from `@ResponseBody` method → 200 aur empty body, 404 nahi. "Nahi mila" ke liye exception phenko ya `ResponseEntity.notFound()`.
- **`@RequestParam` default se required** hai: missing ho toh 400 (`MissingServletRequestParameterException`). `required = false` + `Optional<T>`, ya `defaultValue`.
- **`@PathVariable` bina naam**: compiler ka `-parameters` flag chahiye (Boot ke Maven/Gradle plugins lagate hain). Bina uske Framework 6.1+ mein startup/runtime error aata hai, kyunki purana bytecode-parsing fallback hata diya gaya.
- **Entity seedha return mat karo**: lazy relations serialize hote waqt `LazyInitializationException` ya extra queries ([spring-08](#/topic/spring-08)), aur internal fields leak. DTO / record return karo.
- **Bean `@Validated` / `@Valid`**: validation flow [spring-07](#/topic/spring-07) mein.

## Content negotiation

Ek hi endpoint JSON bhi de sakta hai aur XML/CSV bhi. Kaunsa dena hai, ye **content negotiation** tay karta hai:

1. Spring client ke **`Accept`** header se acceptable media types nikalta hai (default strategy header-based hai; query param `?format=json` opt-in hai, `spring.mvc.contentnegotiation.favor-parameter=true`).
2. Return type ko likh sakne wale converters ke producible media types nikalta hai (method pe `produces` diya ho toh wahi).
3. Dono ka intersection, quality (`q=`) aur specificity se sorted. Pehla match jeetta hai.

Request body ke liye ulta: **`Content-Type`** header se converter chuna jaata hai.

| Situation | Result |
|---|---|
| `Accept: application/xml`, par sirf Jackson JSON converter hai | **406 Not Acceptable** (`HttpMediaTypeNotAcceptableException`) |
| `Content-Type: text/plain` bheja, method `consumes = application/json` | **415 Unsupported Media Type** |
| `Accept` header hi nahi | `*/*` maana jaata hai, pehla capable converter (JSON) |
| `produces = "text/csv"` aur client JSON maange | 406 |

```java nocheck
@GetMapping(value = "/{id}", produces = { MediaType.APPLICATION_JSON_VALUE, "text/csv" })
OrderDto get(@PathVariable long id) { return service.find(id); }   // a custom CSV converter must be registered
```

::: tip
Interview mein 406 vs 415 confuse mat karna: **406 = main tumhe tumhara maanga format (`Accept`) nahi de sakta. 415 = tumne jo format bheja (`Content-Type`) woh main nahi padh sakta.**
:::

## API versioning (Spring Framework 7)

Pehle versioning khud karni padti thi: `/v1/orders` aur `/v2/orders` alag controllers, ya custom `RequestCondition`. Framework 7 mein API versioning **first-class** hai: `@RequestMapping` (aur `@GetMapping` etc.) pe ek `version` attribute, aur ek configurable strategy jo request se version nikaalti hai.

```java nocheck
@Configuration
class ApiVersionConfig implements WebMvcConfigurer {
    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        configurer.useRequestHeader("API-Version")     // or: path segment, query param, media type parameter
                  .addSupportedVersions("1.0", "1.1", "2.0")
                  .setDefaultVersion("1.0");
    }
}

@RestController
@RequestMapping("/api/accounts")
class AccountController {
    @GetMapping(path = "/{id}", version = "1.0")
    AccountV1 getV1(@PathVariable long id) { /* ... */ return null; }

    @GetMapping(path = "/{id}", version = "1.1+")      // 1.1 and every later version, until overridden
    AccountV2 getV2(@PathVariable long id) { /* ... */ return null; }
}
```

Kaise kaam karta hai:

- Version resolve hota hai request se (header, path segment jaise `/v2/...`, query param, ya `Accept: application/json;version=2` jaisa media type parameter), parse hota hai, aur supported versions ke against validate hota hai. Unsupported version → 400.
- Mapping mein version ek aur **condition** ban jaata hai, `produces`/`consumes` jaisa. `"1.1+"` ka matlab "baseline": 1.1 aur aage ke saare versions jab tak koi naya mapping na aaye. Isse har release pe har endpoint duplicate nahi karna padta.
- Deprecated versions ke liye response headers (`Deprecation`, `Sunset` jaise) bhejne ka support bhi hai, aur client side (`RestClient`, `WebClient`, HTTP interface clients) pe request mein version daalne ka bhi.
- Boot 4 mein ye `spring.mvc.apiversion.*` properties se bhi configure ho sakta hai (exact keys Boot reference docs mein check kar lena).

Interview angle: versioning **strategies** (URI path vs header vs media type) ka trade-off poochha jaata hai: path sabse visible aur cache-friendly hai, header URLs saaf rakhta hai par browser/curl se test karna thoda mushkil, media type sabse "RESTful" par sabse kam use hota hai. Framework 7 teeno support karta hai, chunna tumhe hai. Versioning ka HLD side [hld-02](#/topic/hld-02) mein hai.

## Async request handling (Servlet 3+)

Thread-per-request ka ek escape hatch Spring MVC mein pehle se hai: controller `Callable`, `DeferredResult`, `CompletableFuture`, `SseEmitter`, ya `StreamingResponseBody` return kare. Tab:

1. Controller turant return karta hai, `DispatcherServlet` `request.startAsync()` karta hai, aur **Tomcat ka worker thread free** ho jaata hai (connection open rehta hai).
2. Result baad mein kisi aur thread (task executor, Kafka listener, ...) se aata hai.
3. Container request ko dobara dispatch karta hai (**`ASYNC` dispatch**), aur response likha jaata hai.

`DeferredResult` long polling ke liye classic hai ([hld-03](#/topic/hld-03)): request khuli rakho, event aaye tab complete karo. `SseEmitter` server-sent events ke liye. Dhyaan rahe: async dispatch pe filters dobara chal sakte hain (isliye `OncePerRequestFilter`), aur interceptors ke liye `AsyncHandlerInterceptor` ka `afterConcurrentHandlingStarted` hook hai.

## Virtual threads: `spring.threads.virtual.enabled`

Java 21 ke virtual threads ([mt-13](#/topic/mt-13)) thread-per-request model ki sabse badi problem solve karte hain. Boot 3.2+ mein ek property:

```properties
spring.threads.virtual.enabled=true
```

Isse (Java 21+ pe) Tomcat har request ke liye **naya virtual thread** use karta hai, platform worker pool nahi. Saath mein Boot `@Async`, `@Scheduled`, Kafka/RabbitMQ listeners jaise components ke executors bhi virtual threads pe le aata hai (exact list Boot version pe depend karti hai). Code waisa hi blocking style rehta hai: `jdbcTemplate.query(...)`, `restClient.get()...`. Blocking call pe virtual thread apne carrier platform thread se **unmount** ho jaata hai, aur carrier doosre virtual thread ko chala leta hai.

| | Platform threads (default) | Virtual threads |
|---|---|---|
| Concurrent requests ki limit | `threads.max` (200) | Practically memory tak (lakhon) |
| Thread ka kharcha | ~1 MB stack reserve, OS thread | Kuch KB, heap pe |
| Code style | Blocking, simple | Wahi blocking, simple |
| ThreadLocal | Pool mein reuse, cleanup zaroori | Har request ka naya thread, par lakhon ThreadLocal copies = memory |
| Pinning | N/A | JDK 24+ mein `synchronized` pe pinning fix (JEP 491); native calls pe ab bhi |

::: warn
Virtual threads **concurrency** badhate hain, **capacity** nahi. Pehle 200 threads ek natural throttle the; ab 5,000 requests ek saath DB tak pahunch sakti hain, aur HikariCP pool 10 connections ka hai. Result: requests `connectionTimeout` (default 30 s) tak connection ka intezaar karengi aur fail hongi. Downstream ko bachane ke liye ab explicit limits chahiye: pool size sahi karo, Framework 7 ka `@ConcurrencyLimit` ya `Semaphore` lagao, rate limit karo. Detail [spring-10](#/topic/spring-10) mein.
:::

Kab virtual threads **mat** on karo (ya soch ke karo): CPU-bound endpoints (fayda zero, kyunki bottleneck CPU hai), purane JDBC drivers/libraries jo `synchronized` ke andar blocking I/O karte hain aur tum JDK 21-23 pe ho (pinning), aur jahan code ThreadLocal caches pe bahut nirbhar hai.

## WebFlux: ek alag stack, kab chunna chahiye

Spring WebFlux Spring MVC ka **reactive** bhai hai. Servlet API ke bajaye Reactor Netty (default) pe chalta hai, aur thread-per-request ke bajaye **event loop**: CPU cores jitne kuch threads, aur koi bhi code block nahi kar sakta. Har cheez `Mono<T>` (0-1 value) aur `Flux<T>` (0-N values) hai, jo non-blocking I/O complete hone pe aage badhti hai, saath mein **backpressure** (consumer bata sakta hai kitna data le sakta hai).

```java nocheck
@RestController
class PriceController {
    private final WebClient client;
    PriceController(WebClient client) { this.client = client; }

    @GetMapping("/prices/{sku}")
    Mono<PriceDto> price(@PathVariable String sku) {
        return client.get().uri("/inventory/{sku}", sku).retrieve().bodyToMono(PriceDto.class)
                .timeout(Duration.ofMillis(300))
                .onErrorResume(e -> Mono.just(PriceDto.unknown(sku)));
    }
}
```

| | Spring MVC (+ virtual threads) | Spring WebFlux |
|---|---|---|
| Model | Blocking, thread-per-request | Non-blocking, event loop |
| Code | Imperative, debug karna aasaan, stack traces saaf | `Mono`/`Flux` chains, steep learning curve, stack traces mushkil |
| DB access | JDBC/JPA (sab libraries) | R2DBC / reactive drivers chahiye; JPA nahi chalta |
| Streaming + backpressure | SSE/streaming possible par basic | First-class |
| Ek blocking call ka asar | Ek thread busy | **Event loop block** = poora server dheema |
| Best fit | Zyada tar CRUD/business services | Gateways, streaming, bahut saare concurrent slow connections, poora reactive stack |

Simple rule (2026 mein): **default Spring MVC rakho, I/O-heavy ho toh virtual threads on karo.** WebFlux tab chuno jab poora stack non-blocking ho sakta ho (reactive DB drivers, `WebClient`) **aur** tumhe streaming/backpressure chahiye, jaise API gateway (Spring Cloud Gateway ka classic version WebFlux pe hai, [spring-13](#/topic/spring-13)), live price feeds, ya hazaaron long-lived connections. Ek hi app mein dono mix karna (MVC app mein `WebClient` use karna) bilkul theek hai; MVC app mein `WebClient` ka `.block()` karna bhi chalta hai. WebFlux app mein blocking JDBC call karna **sabse bura combination** hai.

## Production traps: "kya hoga?"

**Trap 1: logging filter jo 401 log nahi karta.** Tumne `@Component class AccessLogFilter extends OncePerRequestFilter` likha, bina `@Order`. Unauthenticated requests ki access log entries gayab. Kyun? Default order `LOWEST_PRECEDENCE` hai, toh ye Security (`-100`) ke **baad** chalta hai, aur Security ne 401 bhej ke chain wahin rok di. Fix: order `-101` ya `Ordered.HIGHEST_PRECEDENCE + n`.

**Trap 2: `postHandle` mein header add kiya, client tak nahi pahuncha.** `@RestController` method ka body `ha.handle()` ke andar hi likha ja chuka tha, response commit ho gaya. Fix: header `preHandle` mein lagao, ya `ResponseBodyAdvice` mein, ya filter mein response wrapper se.

**Trap 3: request body filter mein padh li, controller ko khaali mili.** `request.getInputStream()` ek stream hai, ek hi baar padhi ja sakti hai. Filter ne logging ke liye padh li toh `@RequestBody` ko kuch nahi bacha (`HttpMessageNotReadableException`). Fix: `ContentCachingRequestWrapper` se wrap karo aur body chain ke **baad** padho, ya `RequestBodyAdvice` use karo.

**Trap 4: interceptor mein instance field.** `private long start;` `preHandle` mein set, `afterCompletion` mein padha. Load pe latencies ulti-seedhi, kyunki interceptor singleton hai aur saare threads ek hi field likh rahe hain. Fix: `request.setAttribute`.

**Trap 5: `@ControllerAdvice` JWT expiry nahi pakad raha.** Exception filter mein hai, `DispatcherServlet` se pehle. Advice wahan tak pahunchti hi nahi. Fix: Security ka `AuthenticationEntryPoint`, ya filter ke andar handle.

**Trap 6: upgrade ke baad 404 on `/api/users/`.** Framework 6 ne trailing slash matching default se band kar di. Client ko theek karo, ya ek filter/redirect lagao; global "sab match karo" wapas laana deprecated raasta hai.

**Trap 7: virtual threads on kiye, latency badh gayi.** Pool 10 connections, ab 3,000 virtual threads connection maang rahe hain; sab `getConnection()` pe queue mein. Throughput wahi ka wahi (DB ki capacity), bas wait threads ke bajaye pool queue mein shift ho gaya, aur timeouts aane lage. Fix: concurrency limit + sahi pool sizing ([spring-10](#/topic/spring-10)).

**Trap 8: `@Async` controller ke andar se aur `SecurityContextHolder` khaali.** Naya thread, naya ThreadLocal. Fix: `DelegatingSecurityContextExecutor`, context propagation (Micrometer `context-propagation`), ya simple: zaroori data parameter mein pass karo.

## Quick recap

- Request ka safar: **Tomcat worker thread → filter chain → `DispatcherServlet` → `HandlerMapping` (handler + interceptors) → `preHandle` → `HandlerAdapter` (argument resolvers → controller → return value handler + `HttpMessageConverter`) → `postHandle` → exception resolvers / view → `afterCompletion` → filters unwind.**
- `DispatcherServlet` front controller hai; `HandlerMapping` "kaun", `HandlerAdapter` "kaise" decide karta hai (adapter pattern). `RequestMappingHandlerMapping` startup pe saare `@RequestMapping` register karta hai, sabse specific match jeetta hai.
- Filter = Servlet spec, `DispatcherServlet` se pehle, raw request/response, chain rok ya wrap kar sakta hai. Custom filters `OncePerRequestFilter` se banao (ERROR/ASYNC dispatch pe double run se bachne ke liye). Chhota order pehle; Security `-100`, default custom filter uske baad.
- Interceptor = Spring MVC, handler pata hota hai. `preHandle` order mein, `postHandle` aur `afterCompletion` ulte order mein. `postHandle` exception pe skip; `afterCompletion` hamesha (sirf successful `preHandle` walon ka). `@ResponseBody` ke saath `postHandle` mein response badalna kaam nahi karta: `ResponseBodyAdvice` use karo.
- AOP bean methods ko wrap karta hai, HTTP se independent. Rule: HTTP-level har request → filter, handler-aware → interceptor, business method → aspect.
- `@ControllerAdvice` filter ke exceptions nahi pakadta.
- Content negotiation: `Accept` → response converter (fail = 406), `Content-Type` → request converter (fail = 415).
- Boot 4: Jackson 3 default (`tools.jackson`), Undertow gaya. Framework 7: `version` attribute + `ApiVersionConfigurer` (header/path/query/media type), baseline `"1.1+"`.
- Thread-per-request: 200 Tomcat threads default; ThreadLocals (security, transaction, MDC) isi pe tike hain. `spring.threads.virtual.enabled=true` → har request ka virtual thread; concurrency badhti hai, DB pool jaise downstream limits explicit karni padti hain.
- WebFlux: event loop, `Mono`/`Flux`, backpressure, poora stack non-blocking ho tab. Default choice MVC (+ virtual threads).

::: card
@q Spring MVC mein ek request controller tak kaise pahunchti hai?
@a Tomcat ek worker thread deta hai → servlet filter chain (Security, CORS, logging) → `DispatcherServlet.doDispatch` → `HandlerMapping` se `HandlerExecutionChain` (handler + interceptors) → interceptors ka `preHandle` → `HandlerAdapter` argument resolvers se params banata hai aur controller call karta hai → return value handler aur `HttpMessageConverter` JSON likhte hain → `postHandle` → exception resolvers / view render → `afterCompletion` → filters unwind.
:::

::: card
@q `DispatcherServlet` ko front controller kyun kehte hain?
@a Kyunki ek hi servlet saari requests leta hai aur unhe pluggable strategies se sahi handler tak bhejta hai: `HandlerMapping`, `HandlerAdapter`, `HandlerExceptionResolver`, `ViewResolver`, message converters. Isse routing, exception handling aur conversion ek jagah centralised hai, aur har strategy ko bean define karke customise kar sakte ho.
:::

::: card
@q `HandlerMapping` aur `HandlerAdapter` mein kya farak hai?
@a `HandlerMapping` batata hai **kaun** handle karega (URL, method, headers, version se `HandlerMethod` + interceptors). `HandlerAdapter` batata hai **kaise** invoke karna hai, kyunki handlers alag types ke ho sakte hain (annotated method, `HttpRequestHandler`, functional endpoint). Ye adapter pattern hai: dispatcher bas `ha.handle()` bolta hai.
:::

::: card
@q Filter aur HandlerInterceptor mein kya farak hai?
@a Filter Servlet spec ka hai, `DispatcherServlet` se pehle chalta hai, har request pe (static, 404, security), raw request/response ko wrap ya chain rok sakta hai. Interceptor Spring MVC ka hai, handler milne ke baad chalta hai, `HandlerMethod` dekh sakta hai, aur teen hooks deta hai. Security/CORS/request-id → filter; endpoint-aware checks (rate limit, tenant) → interceptor.
:::

::: card
@q Interceptor ke teen hooks kab aur kis order mein chalte hain?
@a `preHandle` handler se pehle, registration order mein; `false` diya toh chain ruk jaati hai. `postHandle` successful handler ke baad, view render se pehle, ulte order mein, exception pe skip. `afterCompletion` sab khatam hone ke baad, ulte order mein, hamesha, par sirf un interceptors ke liye jinka `preHandle` `true` tha.
:::

::: card
@q `postHandle` mein response header add kiya, client tak kyun nahi gaya?
@a `@ResponseBody`/`@RestController` mein body `HandlerAdapter.handle()` ke andar hi `HttpMessageConverter` likh deta hai, toh `postHandle` tak response commit ho chuka hota hai. Headers `preHandle` mein lagao, ya `ResponseBodyAdvice` use karo jo body likhne se theek pehle chalta hai.
:::

::: card
@q `OncePerRequestFilter` kyun use karte hain?
@a Ek HTTP request ke andar kai dispatches ho sakte hain: REQUEST, FORWARD, ERROR (`/error` pe), ASYNC. Plain filter har dispatch pe dobara chal sakta hai: double auth, double logging. `OncePerRequestFilter` request attribute se guarantee karta hai ki `doFilterInternal` ek baar chale, aur `shouldNotFilter`, async/error dispatch skip karne ke hooks deta hai.
:::

::: card
@q Filters ka order kaise control hota hai, aur custom filter Security ke pehle kaise chalaoge?
@a `@Order`, `Ordered` interface ya `FilterRegistrationBean.setOrder`; chhota number pehle. Spring Security ka filter default `-100` pe hai, aur bina order wala custom filter `LOWEST_PRECEDENCE` pe, yaani Security ke baad. Pehle chalana hai (request-id, access log) toh order `-101` ya usse kam do.
:::

::: card
@q `@ControllerAdvice` filter mein phenka exception kyun nahi pakadta?
@a Advice `HandlerExceptionResolver` ke through `DispatcherServlet` ke andar kaam karti hai. Filter `DispatcherServlet` se pehle chalta hai, toh uska exception seedha container tak jaata hai aur Boot ka `/error` handle karta hai. Fix: filter mein hi try/catch karke response likho, Security ka `AuthenticationEntryPoint` use karo, ya `HandlerExceptionResolver` inject karke delegate karo.
:::

::: card
@q Filter, interceptor aur AOP aspect mein se kab kya chunoge?
@a HTTP level ka kaam jo har request pe chahiye (security, CORS, encoding, tracing, request-id) → filter. Kaam jise pata hona chahiye kaunsa controller method chal raha hai (per-endpoint rate limit, tenant check, annotation-based audit) → interceptor. Business method level ka kaam jo HTTP ke bina bhi chale (Kafka listener, scheduler se bhi): transactions, caching, retry, metrics → AOP.
:::

::: card
@q Argument resolvers kya karte hain? Custom kab banaoge?
@a Har controller parameter ke liye `HandlerMethodArgumentResolver` value banata hai: `@PathVariable`, `@RequestParam`, `@RequestBody` (converter se), `Principal`, `Pageable`. Custom tab banao jab har controller mein ek hi cheez nikalni ho, jaise `@CurrentTenant Tenant` header se ya `@CurrentUser`. `WebMvcConfigurer.addArgumentResolvers` mein register karte hain.
:::

::: card
@q `HttpMessageConverter` kya hai aur kaunsa chuna jaata hai?
@a Java object aur HTTP body ke beech converter: `@RequestBody` padhne aur `@ResponseBody` likhne ke liye. Response ke liye return type + client ka `Accept` header (aur method ka `produces`) dekh ke pehla capable converter chuna jaata hai; request ke liye `Content-Type`. JSON ke liye Jackson; Boot 4 mein Jackson 3 default hai (`tools.jackson` packages).
:::

::: card
@q 406 aur 415 mein kya farak hai?
@a 406 Not Acceptable: client ne `Accept` mein jo format maanga, server woh produce nahi kar sakta (koi converter nahi ya `produces` match nahi). 415 Unsupported Media Type: client ne `Content-Type` mein jo format bheja, server use padh nahi sakta (`consumes` mismatch ya converter nahi).
:::

::: card
@q Spring Framework 7 mein API versioning kaise karte ho?
@a Mapping annotations pe `version` attribute, jaise `@GetMapping(path = "/{id}", version = "1.1+")`, aur `WebMvcConfigurer.configureApiVersioning` mein strategy: request header, path segment, query param ya media type parameter, supported versions aur default version. `"1.1+"` baseline hai, matlab 1.1 aur aage. Unsupported version pe 400, aur deprecation headers ka support bhi hai.
:::

::: card
@q Thread-per-request model kya hai aur Spring us pe kaise depend karta hai?
@a Tomcat ek request ko shuru se end tak ek worker thread pe chalata hai (default max 200). Spring us thread ke `ThreadLocal`s mein current request, `SecurityContext`, transaction + DB connection aur MDC rakhta hai. Isliye request ke andar naya thread (`@Async`, `CompletableFuture`) chalaya toh wahan security context aur transaction nahi milte, jab tak explicitly propagate na karo.
:::

::: card
@q `spring.threads.virtual.enabled=true` kya karta hai aur iska pitfall kya hai?
@a Java 21+ pe Tomcat har request ke liye virtual thread use karta hai (aur Boot ke kai executors bhi), toh blocking code ke saath bhi hazaaron concurrent requests sasti ho jaati hain. Pitfall: 200 threads wala natural throttle hat jaata hai, aur hazaaron requests 10-connection Hikari pool pe toot padti hain → connection timeouts. Downstream limits (pool size, `@ConcurrencyLimit`, semaphore) explicitly lagao. CPU-bound kaam ko koi fayda nahi.
:::

::: card
@q WebFlux kab chunoge, Spring MVC kab?
@a Default Spring MVC (I/O-heavy ho toh virtual threads ke saath): simple imperative code, JPA, saaf stack traces. WebFlux tab jab poora stack non-blocking ho sake (R2DBC, `WebClient`) aur streaming/backpressure ya hazaaron long-lived connections chahiye: API gateway, live feeds. WebFlux mein blocking call event loop ko jam kar deta hai, toh blocking JDBC ke saath WebFlux sabse bura combo hai.
:::

::: card
@q Controller mein instance variable rakhna safe hai kya?
@a Nahi. Controller (aur interceptor, filter) singleton bean hai aur saari requests ke threads ek hi object pe chalte hain. Mutable instance field race condition hai. State method ke local variables ya `request.setAttribute` mein rakho; shared state chahiye toh thread-safe structure ya external store.
:::

::: card
@q Filter mein request body log ki, controller ko body khaali mili. Kyun aur fix?
@a Servlet input stream ek hi baar padhi ja sakti hai. Filter ne padh li toh `@RequestBody` ke liye kuch nahi bacha. Fix: request ko `ContentCachingRequestWrapper` mein wrap karke chain aage bhejo aur `chain.doFilter` ke baad cached body padho, ya `RequestBodyAdvice` use karo.
:::

::: quiz
@q Do filters (order 1 aur 2) aur do interceptors (A pehle registered, phir B) hain. Happy path pe `afterCompletion` ka order kya hai, aur filters ka "after" code kis order mein chalega?
@options
- afterCompletion: A, B; filters after: 1, 2
- afterCompletion: B, A; filters after: 2, 1
- afterCompletion: A, B; filters after: 2, 1
- afterCompletion: B, A; filters after: 1, 2
@answer 2
@explain `postHandle` aur `afterCompletion` ulte registration order mein chalte hain (B phir A). Filters onion ki tarah unwind hote hain: andar wala (2) pehle khatam hota hai, phir bahar wala (1).
:::

::: quiz
@q Interceptor A ka `preHandle` `true` deta hai, interceptor B ka `false`. Kya chalega?
@options
- Controller, phir A aur B ka `postHandle`
- Sirf A ka `afterCompletion`; controller aur koi `postHandle` nahi
- A aur B dono ka `afterCompletion`
- Kuch nahi, aur 500 error
@answer 2
@explain `preHandle` `false` pe chain rukti hai. `triggerAfterCompletion` sirf un interceptors pe chalta hai jinka `preHandle` successfully `true` laut chuka tha, yaani A. B ka nahi, aur controller/`postHandle` kisi ka nahi.
:::

::: quiz
@q JWT filter (`OncePerRequestFilter`) expired token pe `TokenExpiredException` phenkta hai. Tumhari `@RestControllerAdvice` mein uska `@ExceptionHandler` hai. Client ko kya milega?
@options
- Tumhara custom `ProblemDetail` response
- Container/Boot ka default error response, advice nahi chalegi
- 200 OK, exception ignore ho jaayega
- Interceptor exception pakad lega
@answer 2
@explain Filter `DispatcherServlet` se pehle chalta hai; `@ControllerAdvice` `HandlerExceptionResolver` ka hissa hai jo sirf dispatcher ke andar kaam karta hai. Exception container tak jaata hai aur `/error` handle karta hai.
:::

::: quiz
@q `@RestController` method ke response mein header lagane ke liye interceptor ka `postHandle` use kiya, par header nahi aaya. Sabse sahi fix?
@options
- `afterCompletion` mein header lagao
- `ResponseBodyAdvice` ya `preHandle` mein header lagao
- Interceptor ka order badlo
- `@ResponseStatus` lagao
@answer 2
@explain `@ResponseBody` ke saath body (aur commit) `handle()` ke andar hi ho jaata hai, toh `postHandle`/`afterCompletion` tak der ho chuki hai. `ResponseBodyAdvice` converter likhne se pehle chalta hai; `preHandle` handler se pehle.
:::

::: quiz
@q Custom access-log filter `@Component` hai, koi `@Order` nahi. Unauthenticated (401) requests log mein nahi dikh rahi. Kyun?
@options
- `OncePerRequestFilter` 401 requests skip karta hai
- Default order lowest precedence hai, toh ye Spring Security (order -100) ke baad chalta hai, aur Security ne chain rok di
- Filters sirf successful requests pe chalte hain
- `@Component` filters register hi nahi hote
@answer 2
@explain Bina order ka filter `LOWEST_PRECEDENCE` pe aata hai. Security ka filter pehle chala, 401 likha, aur `chain.doFilter` call nahi kiya, toh access-log filter tak request pahunchi hi nahi.
:::

::: quiz
@q Client ne `Content-Type: text/plain` ke saath POST bheja; method `consumes = "application/json"` hai. Status code?
@options
- 400
- 405
- 406
- 415
@answer 4
@explain Server request body ka format padh nahi sakta: 415 Unsupported Media Type. 406 tab hota jab `Accept` wala format server produce na kar pata.
:::

::: quiz
@q `spring.threads.virtual.enabled=true` karne ke baad load test mein connection-timeout errors aane lage. Sabse likely wajah?
@options
- Virtual threads JDBC support nahi karte
- 200-thread ka natural limit hat gaya; bahut saare concurrent requests chhote HikariCP pool pe wait kar rahe hain
- Tomcat virtual threads ke saath HTTP/1.1 nahi chalata
- Virtual threads har request pe naya DB connection kholte hain
@answer 2
@explain Virtual threads concurrency badhate hain par DB capacity nahi. Pehle 200 platform threads throttle the; ab hazaaron requests ek saath pool se connection maangti hain aur `connectionTimeout` hit hota hai. Explicit concurrency limits aur pool sizing chahiye.
:::

::: quiz
@q Framework 7 mein `@GetMapping(path = "/{id}", version = "1.1+")` ka kya matlab hai?
@options
- Sirf version 1.1 ke liye
- Version 1.1 aur usse baad ke saare versions, jab tak koi aur specific mapping na ho
- Version 1.1 se pehle ke saare versions
- Ye syntax valid nahi hai
@answer 2
@explain `+` baseline batata hai: ye mapping 1.1 se shuru hoke aage ke versions bhi serve karti hai, jab tak kisi naye version ke liye alag mapping na ho. Isse har release pe har endpoint duplicate nahi karna padta.
:::

::: quiz
@q Kaunsa kaam AOP aspect ke liye sabse sahi hai, filter ya interceptor ke bajaye?
@options
- Har request pe CORS headers lagana
- Request-id generate karke MDC mein daalna
- Service methods pe audit log, jo REST controller aur Kafka listener dono se call hote hain
- Static resources ki gzip compression
@answer 3
@explain Audit business method level ka hai aur HTTP se independent hona chahiye (Kafka listener mein filter/interceptor nahi chalta). Baaki teeno HTTP-level, har request wale kaam hain: filter.
:::

::: quiz
@q WebFlux app mein ek handler ke andar blocking JDBC call (200 ms) hai. Load pe kya hoga?
@options
- Kuch nahi, Reactor use automatically background thread pe daal dega
- Event loop threads block honge, aur kuch hi concurrent requests poore server ko dheema kar dengi
- Sirf us request ki latency badhegi, baaki pe asar nahi
- Compile error aayega
@answer 2
@explain WebFlux mein CPU cores jitne event loop threads hote hain. Blocking call un mein se ek ko 200 ms rok deta hai; kuch aisi requests sab event loops jam kar deti hain. Blocking code ko `Schedulers.boundedElastic()` pe shift karna padta hai, ya MVC + virtual threads chuno.
:::
