# Spring Security: filter chain & JWT

Roz ke kaam mein tumne `SecurityFilterChain` ka bean copy-paste kiya hoga, ek JWT filter likha hoga, aur kabhi na kabhi "403 aa raha hai par kyun?" pe do ghante lagaye honge. Interview mein Spring Security ka sawaal kabhi "annotation ka naam batao" nahi hota. Poochte hain: "request controller tak pahunchne se pehle kya-kya hota hai?", "`SecurityContextHolder` `@Async` mein khaali kyun mila?", "JWT stateless hai toh logout kaise karoge?", "CSRF kab disable karna safe hai?". Is chapter mein poori machinery andar se kholenge: `DelegatingFilterProxy` se `FilterChainProxy` tak, filters ka order, authentication aur authorization ka flow, lambda DSL, CSRF aur CORS, phir JWT ko byte level tak (signing, validation, refresh, revocation), aur end mein woh galtiyan jo production mein security hole banti hain. Versions: Spring Boot 4 / Spring Security 7, par 95% baatein Security 6 pe bhi same hain.

## Badi picture: Security ek servlet filter hai

Pehle ek cheez dimaag mein bitha lo: **Spring Security koi jaadu nahi, servlet filters ki ek chain hai** jo `DispatcherServlet` se *pehle* chalti hai. [Spring MVC chapter](#/topic/spring-06) mein dekha tha ki request pehle servlet container ke filters se guzarti hai, phir `DispatcherServlet`, phir interceptors, phir controller. Security filter level pe baithta hai, isliye woh controller, interceptor, `@ControllerAdvice` sabse pehle request ko rok sakta hai.

```mermaid
flowchart LR
    C["Client"] --> T["Tomcat filter chain"]
    T --> D["DelegatingFilterProxy (springSecurityFilterChain)"]
    D --> F["FilterChainProxy (Spring bean)"]
    F --> S1["SecurityFilterChain #1: /api/**"]
    F --> S2["SecurityFilterChain #2: everything else"]
    S1 --> DS["DispatcherServlet -> controller"]
```

Teen layers hain, aur interview mein teeno ke naam aur kaam aane chahiye:

| Layer | Kya hai | Kaam |
|---|---|---|
| `DelegatingFilterProxy` | Ek normal servlet `Filter`, container mein registered (naam `springSecurityFilterChain`) | Servlet container Spring beans ko nahi jaanta. Ye proxy container aur Spring `ApplicationContext` ke beech pul hai: request aate hi woh bean dhoondhta hai aur kaam use de deta hai. Bean lazily lookup hota hai, toh filter container pehle start ho sakta hai |
| `FilterChainProxy` | Ek Spring bean (`springSecurityFilterChain` naam se) | Saari `SecurityFilterChain`s ki list rakhta hai. Har request pe **pehli matching chain** chunta hai aur sirf usi ke filters chalata hai. Firewall (`HttpFirewall`, jaise path traversal / encoded slash rokna) bhi yahin lagta hai, aur request ke end mein `SecurityContextHolder` clear bhi yahi karta hai |
| `SecurityFilterChain` | Tumhara `@Bean` (ek `RequestMatcher` + filters ki ordered list) | Asli security filters: CSRF, authentication, authorization... |

Spring Boot mein ye wiring auto-configuration karta hai (`DelegatingFilterProxyRegistrationBean`), tumhe `web.xml` ya registration nahi likhna padta. Par jab debug karna ho toh yaad rakho: **`FilterChainProxy.doFilterInternal` pe breakpoint** lagao, wahan se saari chains aur filters dikh jaate hain. Ya `logging.level.org.springframework.security=TRACE` karo: har request pe log batata hai kaunsi chain match hui aur kaunsa filter kya kar raha hai.

### Multiple `SecurityFilterChain`s

Ek app mein aksar do alag duniya hoti hain: `/api/**` stateless JWT wala, aur `/admin/**` ya Actuator form login / basic auth wala. Iske liye do chains banao:

```java nocheck
@Configuration
@EnableWebSecurity
class SecurityConfig {

    @Bean
    @Order(1)                                     // checked first
    SecurityFilterChain apiChain(HttpSecurity http) throws Exception {
        http.securityMatcher("/api/**")           // this chain only handles /api/**
            .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
            .oauth2ResourceServer(rs -> rs.jwt(Customizer.withDefaults()))
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .csrf(csrf -> csrf.disable());
        return http.build();
    }

    @Bean
    @Order(2)                                     // no securityMatcher = matches everything left
    SecurityFilterChain webChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(auth -> auth
                .requestMatchers("/", "/login", "/css/**").permitAll()
                .anyRequest().authenticated())
            .formLogin(Customizer.withDefaults());
        return http.build();
    }
}
```

Rule simple hai: `FilterChainProxy` chains ko order mein check karta hai, **pehli match jeet jaati hai**, baaki ignore. Isliye catch-all chain (bina `securityMatcher` ke) hamesha last order pe. Galat order rakha toh catch-all chain `/api/**` ko bhi kha jaayegi aur tumhara JWT config kabhi chalega hi nahi. Ye ek classic "mera config apply kyun nahi ho raha" bug hai.

::: note
`securityMatcher` ye decide karta hai ki **chain** kis request pe lagegi. `authorizeHttpRequests(...).requestMatchers(...)` ye decide karta hai ki chain ke andar **kaunse URL pe kaunsa rule** lagega. Dono ko mix mat karo.
:::

## Filters ka order

Ek typical chain mein 15+ filters hote hain. Sab yaad karne ki zaroorat nahi, par order ka logic samajhna zaroori hai, kyunki apna custom filter sahi jagah lagana isi pe depend karta hai. Lagbhag order (Security 6/7, jo enable ho unhi ke saath):

| # | Filter | Kya karta hai |
|---|---|---|
| 1 | `DisableEncodeUrlFilter` | URL mein session id (`;jsessionid=`) encode hone se rokta hai |
| 2 | `WebAsyncManagerIntegrationFilter` | Async requests (`Callable`) mein `SecurityContext` le jaata hai |
| 3 | `SecurityContextHolderFilter` | `SecurityContextRepository` (jaise HTTP session) se context load karke `SecurityContextHolder` mein rakhta hai |
| 4 | `HeaderWriterFilter` | Security headers: `X-Content-Type-Options`, `X-Frame-Options`, HSTS, cache-control... |
| 5 | `CorsFilter` | CORS preflight aur headers, **authentication se pehle** |
| 6 | `CsrfFilter` | State-changing requests pe CSRF token check |
| 7 | `LogoutFilter` | `/logout` handle karta hai |
| 8 | `OAuth2AuthorizationRequestRedirectFilter` | OAuth2 login: provider pe redirect ([next chapter](#/topic/spring-12)) |
| 9 | `UsernamePasswordAuthenticationFilter` | Form login ka `POST /login` |
| 10 | `BearerTokenAuthenticationFilter` | `Authorization: Bearer ...` (resource server) |
| 11 | `BasicAuthenticationFilter` | HTTP Basic |
| 12 | `RequestCacheAwareFilter` | Login ke baad original request pe wapas le jaata hai |
| 13 | `SecurityContextHolderAwareRequestFilter` | `request.isUserInRole()` jaise servlet API methods ko Spring Security se jodta hai |
| 14 | `AnonymousAuthenticationFilter` | Koi authenticate nahi hua toh `AnonymousAuthenticationToken` daal deta hai |
| 15 | `ExceptionTranslationFilter` | Neeche se aaye `AuthenticationException` → 401 / login redirect, `AccessDeniedException` → 403 |
| 16 | `AuthorizationFilter` | Last: `authorizeHttpRequests` ke rules check karta hai |

Pattern dekho: **pehle context setup aur protective headers, phir CORS/CSRF, phir authentication filters (koi ek kaamyaab hoga), phir anonymous fallback, phir exception translation, aur sabse last authorization.** Authorization last isliye ki tab tak pata chal chuka hai ki user kaun hai. `ExceptionTranslationFilter` authorization se theek pehle isliye ki `AuthorizationFilter` ka phenka `AccessDeniedException` wahi pakad ke sahi response (401 ya 403) banata hai.

::: interview
"401 aur 403 mein farak, aur Spring Security mein kaun decide karta hai?" → **401 Unauthorized = tum kaun ho pata nahi** (authentication missing ya invalid), **403 Forbidden = pata hai tum kaun ho, par permission nahi**. Dono `ExceptionTranslationFilter` decide karta hai: `AuthenticationException` (ya anonymous user pe access denied) → `AuthenticationEntryPoint` (401, ya form login mein `/login` redirect); authenticated user pe `AccessDeniedException` → `AccessDeniedHandler` (403).
:::

Apna filter lagana ho toh relative position do: `http.addFilterBefore(myFilter, UsernamePasswordAuthenticationFilter.class)` ya `addFilterAfter(...)`. Kaunsa filter chain mein hai, ye startup log mein bhi dikhta hai (Security har chain ke filters ki list log karta hai, DEBUG pe).

## `SecurityContextHolder` aur thread-local strategy

Authentication ke baad user ki details kahan rakhi jaati hain? `SecurityContextHolder` → `SecurityContext` → `Authentication`:

```java nocheck
Authentication auth = SecurityContextHolder.getContext().getAuthentication();
String username = auth.getName();
Collection<? extends GrantedAuthority> authorities = auth.getAuthorities();
Object principal = auth.getPrincipal();          // UserDetails, Jwt, OidcUser... depends on the mechanism
```

`Authentication` mein chaar cheezein hoti hain: **principal** (user kaun hai), **credentials** (password, authentication ke baad aksar erase ho jaata hai), **authorities** (`ROLE_ADMIN`, `SCOPE_orders.read`...), aur `isAuthenticated()` flag. Controller mein seedha inject bhi kar sakte ho: `@AuthenticationPrincipal Jwt jwt` ya `Authentication auth` method parameter.

`SecurityContextHolder` ek static class hai, par andar ek **strategy** hai jo decide karti hai context kahan store ho:

| Strategy | Matlab | Kab |
|---|---|---|
| `MODE_THREADLOCAL` (default) | Har thread ka apna context ([`ThreadLocal`](#/topic/mt-12)) | Request-per-thread servlet apps |
| `MODE_INHERITABLETHREADLOCAL` | Child thread *create hote waqt* parent ka context copy karta hai | Sirf naye threads ke liye; thread pools mein bekaar (threads reuse hote hain, aur purana copy reh jaata hai, jo leak hai) |
| `MODE_GLOBAL` | Poori JVM mein ek context | Desktop/Swing app; server mein kabhi nahi |

Strategy `SecurityContextHolder.setStrategyName(...)` ya system property `spring.security.strategy` se badalti hai. WebFlux mein `ThreadLocal` kaam nahi karta (ek request kai threads pe hop karti hai), isliye wahan `ReactiveSecurityContextHolder` hai jo Reactor `Context` mein rehta hai.

### Do classic gotchas

**1. `@Async` / thread pool mein context gayab.** Request thread pe context set hai, par `@Async` method pool ke dusre thread pe chalta hai jahan `ThreadLocal` khaali hai. Fix: executor ko `DelegatingSecurityContextAsyncTaskExecutor` (ya `DelegatingSecurityContextExecutorService`) se wrap karo. Ye har task submit hote waqt caller ka context capture karta hai, worker pe set karta hai, aur task ke baad saaf karta hai. Neeche wahi mechanism plain Java mein:

```java run
import java.util.concurrent.*;

record Authentication(String name, String authorities) {}

// A toy SecurityContextHolder: one ThreadLocal slot per thread, like MODE_THREADLOCAL.
final class ContextHolder {
    private static final ThreadLocal<Authentication> CONTEXT = new ThreadLocal<>();
    static void set(Authentication a) { CONTEXT.set(a); }
    static Authentication get() { return CONTEXT.get(); }
    static void clear() { CONTEXT.remove(); }
}

// Like DelegatingSecurityContextRunnable: capture the caller's context, install it on the worker, then clean up.
final class ContextRunnable implements Runnable {
    private final Runnable delegate;
    private final Authentication captured = ContextHolder.get();
    ContextRunnable(Runnable delegate) { this.delegate = delegate; }

    public void run() {
        Authentication previous = ContextHolder.get();
        ContextHolder.set(captured);
        try {
            delegate.run();
        } finally {
            if (previous == null) ContextHolder.clear(); else ContextHolder.set(previous);
        }
    }
}

class Main {
    static String who() {
        Authentication a = ContextHolder.get();
        return a == null ? "null (anonymous!)" : a.name() + " " + a.authorities();
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();

        // What the security filter does for this request thread
        ContextHolder.set(new Authentication("aman", "[ROLE_USER]"));
        System.out.println("request thread         : " + who());

        Future<String> plain = pool.submit(Main::who);
        System.out.println("@Async-style pool task : " + plain.get());

        CompletableFuture<String> wrapped = new CompletableFuture<>();
        pool.submit(new ContextRunnable(() -> wrapped.complete(who())));
        System.out.println("wrapped pool task      : " + wrapped.get());

        Future<String> after = pool.submit(Main::who);
        System.out.println("next task, same worker : " + after.get() + "  <- context was cleaned up");

        ContextHolder.clear();   // the filter clears it in a finally block when the request ends
        System.out.println("request thread, after  : " + who());
        pool.shutdown();
    }
}
```

```output
request thread         : aman [ROLE_USER]
@Async-style pool task : null (anonymous!)
wrapped pool task      : aman [ROLE_USER]
next task, same worker : null (anonymous!)  <- context was cleaned up
request thread, after  : null (anonymous!)
```

Teesri line pe dhyaan do: wrapper ne `finally` mein context hata diya, toh agla task (same worker thread) kisi aur user ka context nahi dekhta. `InheritableThreadLocal` ye cleanup nahi karta, isliye pools mein woh dusre user ka data leak kar sakta hai: ye ek asli security bug hai, sirf performance issue nahi.

**2. Request ke end mein clear.** Tomcat threads reuse hote hain. Agar context clear na ho toh agla request purane user ke naam se chal jaaye. `FilterChainProxy` ye `finally` mein khud karta hai. Par agar tum apna thread-local based auth (custom filter) bana rahe ho jo Spring ki chain ke bahar chalta hai, toh clear karna tumhari zimmedari hai.

::: note
Security 6 se `SecurityContextHolderFilter` ne purane `SecurityContextPersistenceFilter` ki jagah li. Farak: purana filter request ke end mein context ko automatically session mein save karta tha; naya sirf **load** karta hai. Agar tum manually login karte ho (custom login endpoint), toh context ko `SecurityContextRepository.saveContext(...)` se khud save karna padta hai, warna agle request pe user logged-out dikhega. Stateless JWT mein ye sawaal hi nahi, kyunki har request token se dobara authenticate hoti hai.
:::

## Authentication flow

Form login ho, Basic ho ya JWT: andar ka dhaancha same hai.

```mermaid
sequenceDiagram
    participant F as "Auth filter"
    participant M as "ProviderManager"
    participant P as "DaoAuthenticationProvider"
    participant U as "UserDetailsService"
    participant E as "PasswordEncoder"
    F->>M: authenticate(unauthenticated token)
    M->>P: supports(token)? then authenticate
    P->>U: loadUserByUsername("aman")
    U-->>P: UserDetails (hash, authorities, flags)
    P->>E: matches(rawPassword, storedHash)
    E-->>P: true
    P-->>M: authenticated token
    M-->>F: Authentication
    F->>F: SecurityContextHolder set + save
```

| Piece | Interface / class | Kaam |
|---|---|---|
| Entry point | `AuthenticationManager` | Ek hi method: `Authentication authenticate(Authentication)`. Success pe authenticated object, fail pe `AuthenticationException` |
| Default implementation | `ProviderManager` | `AuthenticationProvider`s ki list. Har provider se poochta hai "`supports(tokenType)`?" aur pehle supporting provider ko kaam deta hai. Koi nahi sambhal paaya toh `parent` manager pe jaata hai |
| Ek mechanism | `AuthenticationProvider` | `DaoAuthenticationProvider` (username/password), `JwtAuthenticationProvider` (bearer JWT), LDAP, custom OTP... |
| User lookup | `UserDetailsService` | `loadUserByUsername` → `UserDetails` (username, password hash, authorities, enabled/locked/expired flags) |
| Password check | `PasswordEncoder` | `matches(raw, encoded)`; hashing ke liye `encode(raw)` |

Ek production-jaisa setup:

```java nocheck
@Service
class DbUserDetailsService implements UserDetailsService {
    private final UserRepository users;
    DbUserDetailsService(UserRepository users) { this.users = users; }

    @Override
    public UserDetails loadUserByUsername(String username) {
        AppUser u = users.findByEmail(username)
            .orElseThrow(() -> new UsernameNotFoundException("not found"));   // message never reaches the client
        return User.withUsername(u.getEmail())
            .password(u.getPasswordHash())          // e.g. "{bcrypt}$2a$10$..."
            .roles(u.getRoles().toArray(String[]::new))   // adds the ROLE_ prefix
            .accountLocked(u.isLocked())
            .build();
    }
}

@Bean
PasswordEncoder passwordEncoder() {
    return PasswordEncoderFactories.createDelegatingPasswordEncoder();   // bcrypt by default, reads {id} prefixes
}
```

Boot ko agar ek `UserDetailsService` aur `PasswordEncoder` bean mil jaaye, toh woh `DaoAuthenticationProvider` khud wire kar deta hai. Custom login endpoint (JWT issue karne wala) mein `AuthenticationManager` chahiye toh bean expose karo:

```java nocheck
@Bean
AuthenticationManager authenticationManager(UserDetailsService uds, PasswordEncoder encoder) {
    DaoAuthenticationProvider provider = new DaoAuthenticationProvider(uds);
    provider.setPasswordEncoder(encoder);
    return new ProviderManager(provider);
}
```

::: warn
`UsernameNotFoundException` aur `BadCredentialsException` client ko ek hi message do ("invalid username or password"). Alag messages dene se attacker valid emails enumerate kar leta hai. `DaoAuthenticationProvider` default mein yahi karta hai (`hideUserNotFoundExceptions = true`), aur user na mile tab bhi ek dummy hash pe `matches` chala ke timing bhi barabar rakhta hai. Custom provider likho toh ye dono baatein mat bhoolna.
:::

### `PasswordEncoder` aur bcrypt

Password kabhi plain ya reversible encryption mein store nahi hota. Hash bhi **slow** hona chahiye, taaki leak hui DB pe brute force mehenga pade. SHA-256 tez hai (GPU pe arbon per second), isliye password ke liye galat hai.

- **bcrypt**: salt har hash ke andar embedded (`$2a$10$<22-char salt><31-char hash>`), `10` = cost factor = 2^10 rounds. Cost +1 karo toh time double. Ek hash ko sau-do sau milliseconds lagne chahiye (cost 10–12 common hai, apne hardware pe measure karo). Limit: bcrypt sirf pehle 72 bytes dekhta hai.
- **Argon2id / scrypt**: memory-hard, GPU attacks pe aur mazboot. Spring mein `Argon2PasswordEncoder` / `SCryptPasswordEncoder` hain (Bouncy Castle chahiye).
- **`DelegatingPasswordEncoder`**: hash ke aage `{bcrypt}`, `{argon2}`, `{noop}` prefix. Matlab algorithm migrate karna aasaan: purane hashes `{sha256}...` padhte raho, naye users `{bcrypt}` pe, aur login pe `upgradeEncoding()` true ho toh re-hash kar do.

Login request ka cost bhi socho: bcrypt jaan-boojh ke CPU khaata hai, toh `/login` pe rate limiting zaroori hai, warna login hi DoS ka raasta ban jaata hai.

## Authorization: URL rules aur method security

### `authorizeHttpRequests`

```java nocheck
http.authorizeHttpRequests(auth -> auth
    .requestMatchers(HttpMethod.GET, "/api/products/**").permitAll()
    .requestMatchers("/api/admin/**").hasRole("ADMIN")                // authority ROLE_ADMIN
    .requestMatchers(HttpMethod.POST, "/api/orders").hasAuthority("SCOPE_orders.write")
    .requestMatchers("/actuator/health/**").permitAll()
    .requestMatchers("/actuator/**").hasRole("OPS")
    .anyRequest().authenticated());                                   // always last
```

Teen rules jo interview aur production dono mein kaam aate hain:

1. **Order matters, pehla match jeetta hai.** `anyRequest()` ko beech mein rakha toh neeche ke rules kabhi nahi chalenge (Spring ab is pe startup pe error deta hai, par `permitAll` ko broad pattern ke baad rakhna jaise mistakes chupchaap chalti hain).
2. **`hasRole("ADMIN")` = `hasAuthority("ROLE_ADMIN")`.** Role sirf ek authority hai jiske aage `ROLE_` prefix hai. JWT se authorities `SCOPE_` prefix ke saath aati hain, toh `hasRole("ADMIN")` wahan fail hoga jab tak converter na badlo (JWT section mein).
3. **Deny by default.** Last rule `authenticated()` ya `denyAll()` rakho. `permitAll()` last pe rakhna matlab naya endpoint bina security ke live.

`authorizeHttpRequests` (`AuthorizationFilter` + `AuthorizationManager`) naya API hai. Purana `authorizeRequests` (`FilterSecurityInterceptor`), `antMatchers`, `mvcMatchers` Security 6 mein hi hat gaye/deprecated ho gaye the; naye code mein `requestMatchers` hi likho.

### Method security: `@PreAuthorize`

URL rules coarse hain. "User sirf apna order dekh sake" jaisa rule method level pe lagta hai:

```java nocheck
@Configuration
@EnableMethodSecurity            // prePostEnabled is on by default
class MethodSecurityConfig { }

@Service
class OrderService {
    @PreAuthorize("hasRole('ADMIN') or #userId == authentication.name")
    public List<Order> ordersOf(String userId) { ... }

    @PostAuthorize("returnObject.ownerId == authentication.name")
    public Order find(long id) { ... }              // runs first, then the check on the result

    @PreAuthorize("@orderGuard.canCancel(#id, authentication)")   // delegate to a bean for complex logic
    public void cancel(long id) { ... }
}
```

- `@PreAuthorize` method se **pehle** SpEL check karta hai. `@PostAuthorize` **baad mein** return value pe: method chal chuka hai, toh side effects (DB write) ho chuke. Read operations ke liye hi use karo.
- `@EnableMethodSecurity` purane `@EnableGlobalMethodSecurity` ki jagah hai. `@Secured` / `@RolesAllowed` ke liye `securedEnabled = true` / `jsr250Enabled = true`.
- Ye **AOP proxy** se kaam karta hai ([AOP chapter](#/topic/spring-05)). Matlab wahi self-invocation pitfall: same class ke andar `this.cancel(id)` call kiya toh check skip. Aur `private` method pe annotation kuch nahi karta.
- Method security service layer pe lagao, sirf controller pe nahi: kal koi Kafka listener ya scheduled job wahi service call karega aur controller ki security bypass ho jaayegi.

## Lambda DSL `SecurityFilterChain` bean

Purana tareeka `WebSecurityConfigurerAdapter` extend karna tha. Woh Security 5.7 mein deprecated hua aur **6.0 mein hata diya gaya**. Aaj ka tareeka: `SecurityFilterChain` `@Bean` + lambda DSL. Non-lambda chaining (`.and()`) 6.1 mein deprecated hui aur Security 7 mein hata di gayi, toh har section ek `Customizer` lambda leta hai.

Ek complete stateless API config, jo neeche ke sections ka base hai:

```java nocheck
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
class ApiSecurityConfig {

    @Bean
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        http
            .securityMatcher("/api/**")
            .cors(Customizer.withDefaults())                         // uses the CorsConfigurationSource bean
            .csrf(csrf -> csrf.disable())                            // bearer tokens in a header, no cookies
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/auth/login", "/api/auth/refresh").permitAll()
                .requestMatchers("/api/admin/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .oauth2ResourceServer(rs -> rs.jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthConverter())))
            .exceptionHandling(e -> e
                .authenticationEntryPoint(new BearerTokenAuthenticationEntryPoint())   // 401 + WWW-Authenticate
                .accessDeniedHandler(new BearerTokenAccessDeniedHandler()));           // 403
        return http.build();
    }

    @Bean
    JwtAuthenticationConverter jwtAuthConverter() {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName("roles");     // read our own "roles" claim instead of "scope"
        roles.setAuthorityPrefix("ROLE_");          // so hasRole("ADMIN") works
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);
        return converter;
    }
}
```

Kuch baatein jo is config ke bare mein samjhani chahiye:

- **Koi custom `SecurityFilterChain` bean nahi hai toh** Boot ka default lagta hai: har request authenticated, form login + HTTP Basic, aur ek in-memory user `user` jiska random password startup log mein print hota hai. Tumhara bean milte hi woh default hat jaata hai (`@ConditionalOnMissingBean`, [auto-config chapter](#/topic/spring-03)).
- `SessionCreationPolicy.STATELESS` ka matlab: Security khud `HttpSession` nahi banayega aur session se context nahi padhega. Har request ko token se authenticate hona padega.
- `WebSecurityCustomizer` se `web.ignoring()` (static resources) ab discouraged hai, kyunki ignored paths pe security headers bhi nahi lagte. Behtar: `permitAll()`.

## CSRF: kya hai aur kab disable karna safe hai

**CSRF (Cross-Site Request Forgery)**: user `bank.com` pe logged in hai, browser mein session cookie hai. Woh `evil.com` kholta hai jahan ek hidden form `POST bank.com/transfer` submit karta hai. Browser cookie **automatically** bhej deta hai, toh bank ko lagta hai user ne khud request ki. Attacker response padh nahi sakta, par state badal sakta hai.

Problem ki jad: **browser jo credential khud se attach karta hai** (cookies, HTTP Basic, client certs). Spring Security ka bachao: har state-changing request (`POST/PUT/PATCH/DELETE`) mein ek **CSRF token** chahiye jo cookie ke alawa kisi aur jagah se aaye (form field ya `X-XSRF-TOKEN` header). `evil.com` woh token padh nahi sakta (same-origin policy), toh forge nahi kar sakta. Safe methods (`GET`, `HEAD`, `OPTIONS`) pe check nahi hota, isliye **GET se kabhi state mat badlo**.

| Setup | CSRF protection? | Kyun |
|---|---|---|
| Server-rendered app, session cookie | **Haan** (default rehne do) | Browser cookie khud bhejta hai |
| SPA + session cookie (BFF pattern) | **Haan**: `CookieCsrfTokenRepository.withHttpOnlyFalse()` se token cookie mein, SPA use header mein wapas bheje | Cookie auth = CSRF risk |
| JWT in `Authorization: Bearer` header | Disable kar sakte ho | Browser header khud nahi lagata; attacker ke page ko token pata hi nahi |
| JWT in cookie | **Haan**, chahiye | Cookie mein rakha toh wapas wahi CSRF problem; `SameSite=Lax/Strict` madad karta hai par akela kaafi nahi maana jaata |
| Server-to-server API (no browser) | Disable | Koi browser nahi |

Security 6 mein CSRF token **deferred** load hota hai (sirf zaroorat pe) aur BREACH attack se bachne ke liye har response mein token XOR-mask hokar jaata hai (`XorCsrfTokenRequestAttributeHandler`). SPA ke saath ye kabhi-kabhi "token mismatch" deta hai; SPAs ke liye Security docs ka recommended config dekho, blindly disable mat karo.

::: interview
"Aapne CSRF disable kyun kiya?" ka sahi jawab: "Kyunki hamara API cookies se authenticate nahi hota. Token `Authorization` header mein aata hai jo browser kabhi automatically nahi lagata, toh cross-site request mein credential hota hi nahi. Agar hum token cookie mein rakhte, toh CSRF on rakhte." Sirf "JWT use karte hain isliye" kehna adhoora jawab hai.
:::

## CORS

**CORS (Cross-Origin Resource Sharing)** ulta kaam karta hai: ye browser ki same-origin policy ko **dheela** karta hai. SPA `https://app.shop.com` pe hai, API `https://api.shop.com` pe. Browser cross-origin `fetch` ka response JS ko tabhi dega jab server `Access-Control-Allow-Origin` header se haan bole. "Non-simple" requests (JSON body, `Authorization` header, `PUT/DELETE`) se pehle browser ek **preflight** `OPTIONS` bhejta hai.

CORS security mechanism nahi hai server ke liye: `curl` ya Postman CORS ki parwah nahi karte. Ye browser mein user ko bachata hai.

Spring Security ke saath classic bug: tumne controller pe `@CrossOrigin` lagaya, par preflight `OPTIONS` request mein `Authorization` header nahi hota, toh Security usse 401 de deta hai **controller tak pahunchne se pehle**. Fix: CORS ko Security chain mein enable karo (`http.cors(...)`), taaki `CorsFilter` authentication se pehle preflight ka jawab de de.

```java nocheck
@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration cfg = new CorsConfiguration();
    cfg.setAllowedOrigins(List.of("https://app.shop.com"));          // exact origins, never "*" with credentials
    cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE"));
    cfg.setAllowedHeaders(List.of("Authorization", "Content-Type"));
    cfg.setAllowCredentials(true);
    cfg.setMaxAge(3600L);                                              // cache preflight for an hour
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", cfg);
    return source;
}
```

`allowedOrigins("*")` ke saath `allowCredentials(true)` allowed nahi hai (spec bhi mana karta hai, Spring error deta hai). Origin ko request se reflect karke wapas bhejna (`Access-Control-Allow-Origin: <jo bhi aaya>`) bhi wahi galti hai, bas chhupi hui.

## JWT: structure aur signing

**JWT (JSON Web Token)** teen Base64URL parts hain, dots se jude: `header.payload.signature`.

| Part | Example content | Notes |
|---|---|---|
| Header | `{"alg":"HS256","typ":"JWT","kid":"2026-12"}` | Algorithm aur key id (`kid`, key rotation ke liye) |
| Payload (claims) | `{"iss":"https://auth.shop.com","sub":"u-42","aud":"orders-api","exp":1765400900,"iat":1765400000,"jti":"8f3c...","roles":["USER"]}` | Registered claims: `iss` issuer, `sub` subject, `aud` audience, `exp` expiry, `nbf` not before, `iat` issued at, `jti` unique id. Baaki custom |
| Signature | `HMACSHA256(base64url(header) + "." + base64url(payload), key)` | Integrity: koi ek byte badle toh signature match nahi karega |

Sabse important baat: **JWT encrypted nahi hota, sirf signed hota hai.** Payload Base64URL hai, koi bhi decode kar sakta hai (jwt.io pe paste karke dekh lo). Isliye payload mein password, PAN, Aadhaar, ya koi secret kabhi mat daalo. Encryption chahiye toh JWE alag standard hai, par aksar zaroorat nahi hoti.

Neeche plain JDK se ek mini HS256 JWT: sign karna, verify karna, aur chaar attacks jo reject hone chahiye.

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

class MiniJwt {
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64D = Base64.getUrlDecoder();
    private final byte[] secret;

    MiniJwt(String secret) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    private byte[] hmac(String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // header.payload.signature, each part Base64URL without padding
    String sign(String payloadJson) {
        String header = B64.encodeToString("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
        String payload = B64.encodeToString(payloadJson.getBytes(StandardCharsets.UTF_8));
        String signingInput = header + "." + payload;
        return signingInput + "." + B64.encodeToString(hmac(signingInput));
    }

    // Returns the payload JSON if valid, otherwise throws with the reason.
    String verify(String token, long nowEpochSeconds) {
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) throw new SecurityException("malformed token");
        String header = new String(B64D.decode(parts[0]), StandardCharsets.UTF_8);
        if (!header.contains("\"alg\":\"HS256\"")) throw new SecurityException("unexpected alg in " + header);
        byte[] expected = hmac(parts[0] + "." + parts[1]);
        byte[] actual = B64D.decode(parts[2]);
        if (!MessageDigest.isEqual(expected, actual)) throw new SecurityException("bad signature");
        String payload = new String(B64D.decode(parts[1]), StandardCharsets.UTF_8);
        long exp = Long.parseLong(payload.replaceAll(".*\"exp\":(\\d+).*", "$1"));
        if (nowEpochSeconds >= exp) throw new SecurityException("token expired at " + exp);
        return payload;
    }
}

class Main {
    static void check(String label, MiniJwt jwt, String token, long now) {
        try {
            System.out.println(label + " -> OK " + jwt.verify(token, now));
        } catch (SecurityException e) {
            System.out.println(label + " -> REJECTED (" + e.getMessage() + ")");
        }
    }

    public static void main(String[] args) {
        MiniJwt server = new MiniJwt("a-32-byte-demo-secret-for-hs256!");
        String payload = "{\"sub\":\"aman\",\"roles\":[\"USER\"],\"iat\":1765400000,\"exp\":1765400900}";
        String token = server.sign(payload);
        String[] p = token.split("\\.");
        System.out.println("header    = " + p[0]);
        System.out.println("payload   = " + p[1]);
        System.out.println("signature = " + p[2]);
        System.out.println("decoded payload (anyone can read it): "
                + new String(Base64.getUrlDecoder().decode(p[1]), StandardCharsets.UTF_8));

        check("valid token, t=+60s     ", server, token, 1765400060L);

        String forged = Base64.getUrlEncoder().withoutPadding().encodeToString(
                payload.replace("USER", "ADMIN").getBytes(StandardCharsets.UTF_8));
        check("roles changed to ADMIN  ", server, p[0] + "." + forged + "." + p[2], 1765400060L);

        check("verified with wrong key ", new MiniJwt("some-other-secret-32-bytes-long!"), token, 1765400060L);
        check("after expiry, t=+901s   ", server, token, 1765400901L);

        String noneHeader = Base64.getUrlEncoder().withoutPadding().encodeToString(
                "{\"alg\":\"none\"}".getBytes(StandardCharsets.UTF_8));
        check("alg=none, no signature  ", server, noneHeader + "." + p[1] + ".", 1765400060L);
    }
}
```

```output
header    = eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9
payload   = eyJzdWIiOiJhbWFuIiwicm9sZXMiOlsiVVNFUiJdLCJpYXQiOjE3NjU0MDAwMDAsImV4cCI6MTc2NTQwMDkwMH0
signature = vQd4JAL7WmJgQZkZDQEZHuDeX_M6bcwv1kfVm-pVeJA
decoded payload (anyone can read it): {"sub":"aman","roles":["USER"],"iat":1765400000,"exp":1765400900}
valid token, t=+60s      -> OK {"sub":"aman","roles":["USER"],"iat":1765400000,"exp":1765400900}
roles changed to ADMIN   -> REJECTED (bad signature)
verified with wrong key  -> REJECTED (bad signature)
after expiry, t=+901s    -> REJECTED (token expired at 1765400900)
alg=none, no signature   -> REJECTED (unexpected alg in {"alg":"none"})
```

Code mein dekhne layak cheezein:

- **Base64URL without padding**: `+` `/` ki jagah `-` `_`, aur `=` hata do, taaki token URL aur header mein safe ho.
- Signature **`header.payload` string** pe banta hai, decoded JSON pe nahi. Verify karte waqt bhi wahi received bytes use karo, re-serialize mat karo.
- `MessageDigest.isEqual` constant-time comparison hai. `Arrays.equals` ya `String.equals` pehle mismatch pe ruk jaata hai, aur timing se attacker byte-by-byte signature guess kar sakta hai.
- **`alg` header pe bharosa mat karo.** Verifier ko pehle se pata hona chahiye ki kaunsa algorithm allowed hai. `alg: none` attack (signature hi nahi) purani libraries mein sach mein chalta tha.

### HS256 vs RS256 (aur ES256)

| | HS256 (HMAC) | RS256 / ES256 (asymmetric) |
|---|---|---|
| Key | Ek shared secret, sign aur verify dono ke liye | Private key se sign, public key se verify |
| Kaun verify kar sakta hai | Jiske paas secret hai, woh **sign bhi kar sakta hai** | Koi bhi public key se verify kar sakta hai, sign sirf issuer |
| Key distribution | Har verifying service ko secret dena padega (leak ka risk badhta hai) | Public keys **JWKS endpoint** (`/.well-known/jwks.json`) pe publish; services khud fetch aur cache karti hain |
| Rotation | Sab services pe ek saath secret badalna | Naya key pair, naya `kid`, JWKS mein dono rakho jab tak purane tokens expire na ho jaayein |
| Speed / size | Sabse tez, chhota signature | RSA verify tez hai par signature bada (~256 bytes for 2048-bit); ES256 chhota signature |
| Kab | Ek hi service jo khud issue aur verify kare (monolith) | Microservices, third-party verifiers, OAuth2/OIDC (default) |

HS256 ke saath secret kam se kam 256 bits (32 bytes) random hona chahiye. "secret" ya "mySecretKey" jaise secrets offline brute force se tod diye jaate hain, kyunki attacker ke paas token (plaintext + HMAC) hai aur woh bina tumhare server ko chhue guess kar sakta hai.

**Algorithm confusion attack**: server RS256 expect karta hai par library header ka `alg` padhti hai. Attacker `alg: HS256` likh ke **public key ko HMAC secret** bana ke sign kar deta hai (public key toh public hai). Naive library public key se HMAC verify karegi aur pass! Bachaav: verifier mein algorithm fix karo. Spring ka `NimbusJwtDecoder` JWK set ke saath expected algorithm(s) pe hi chalta hai.

## JWT validation, expiry aur refresh tokens

Signature sahi hona kaafi nahi. Har request pe ye sab check hona chahiye:

1. **Signature** sahi key aur **expected algorithm** se.
2. **`exp`** (aur `nbf` ho toh): current time window ke andar. Server clocks thode alag hote hain, isliye chhota clock skew allow karte hain (Spring ka `JwtTimestampValidator` default 60 seconds).
3. **`iss`**: hamare trusted issuer ka hai?
4. **`aud`**: ye token *mere* liye bana tha? Bina audience check ke, `payments-api` ke liye bana token `orders-api` pe bhi chal jaayega.
5. Optional: `typ`, required claims, custom checks (tenant id).

### Access token + refresh token

Stateless JWT ka sabse bada trade-off: **issue hone ke baad server usse wapas nahi le sakta** (koi session nahi jise delete karo). Isliye design aisa hota hai:

| | Access token | Refresh token |
|---|---|---|
| Lifetime | Chhota: 5–15 minutes | Lamba: days/weeks |
| Format | JWT (self-contained, har service verify kare) | Aksar opaque random string, DB mein **hash** karke stored |
| Kahan jaata hai | Har API request ke `Authorization` header mein | Sirf `/auth/refresh` endpoint pe |
| Revoke | Mushkil, expire hone ka wait | Aasaan: DB row delete/mark |

**Refresh token rotation**: har refresh pe naya refresh token do aur purana invalid karo. Agar kabhi ek **purana (already used) refresh token** dobara aaye, toh matlab woh chori hua hai (ya client bug): us poori token family ko revoke karo aur user ko dobara login karwao. Ye "reuse detection" hai.

```java nocheck
@PostMapping("/api/auth/refresh")
TokenPair refresh(@RequestBody RefreshRequest req) {
    String hash = sha256(req.refreshToken());
    RefreshToken stored = refreshTokens.findByHash(hash)
        .orElseThrow(() -> new BadCredentialsException("invalid refresh token"));
    if (stored.isUsed()) {                                     // reuse => likely stolen
        refreshTokens.revokeFamily(stored.getFamilyId());
        throw new BadCredentialsException("refresh token reuse detected");
    }
    if (stored.getExpiresAt().isBefore(clock.instant())) throw new BadCredentialsException("expired");
    stored.markUsed();
    String newRefresh = randomToken();                         // 32 bytes from SecureRandom, Base64URL
    refreshTokens.save(RefreshToken.next(stored, sha256(newRefresh), clock.instant().plus(14, DAYS)));
    return new TokenPair(jwtIssuer.accessTokenFor(stored.getUserId()), newRefresh);
}
```

### Revocation strategies (logout, password change, account ban)

| Strategy | Kaise | Cost |
|---|---|---|
| Short expiry | Access token 5–15 min; logout pe sirf refresh token revoke | Worst case kuch minutes tak purana token chalega. Aksar acceptable |
| Denylist by `jti` | Logout pe `jti` Redis mein daalo, TTL = token ka bacha hua `exp`. Har request pe Redis lookup | Har request pe network call: stateless ka fayda aadha gaya, par list chhoti rehti hai |
| Token version / `iat` cutoff | User row mein `tokenVersion` ya "tokens issued before T invalid". Token mein version claim; mismatch = reject | User lookup (cache karo); "logout everywhere" ke liye badhiya |
| Key rotation | Signing key hi badal do | Sabke tokens jaayenge: sirf emergency (key leak) |
| Opaque tokens + introspection | Token random string, har request pe auth server se "active hai?" poochho ([next chapter](#/topic/spring-12)) | Revocation instant, par auth server hot path pe |

::: interview
"JWT stateless hai toh logout kaise?" → "Teen layers: access token chhota rakhte hain (10 min), logout pe refresh token DB se revoke karte hain, aur jahan instant revocation zaroori ho (admin ban, password change) wahan `jti` denylist Redis mein TTL ke saath, ya user ka token version bump. Pure stateless aur instant revocation dono ek saath nahi milte: ye trade-off hai." Ye balanced jawab SDE-2 level dikhata hai.
:::

### Token kahan store karein (browser)?

- **`localStorage`**: koi bhi XSS script token padh ke bhej sakta hai. Simple hai, par XSS = account takeover.
- **Memory (JS variable)**: page refresh pe gaya; refresh token se wapas lao.
- **`HttpOnly; Secure; SameSite` cookie**: JS nahi padh sakta (XSS se chori mushkil), par CSRF protection wapas chahiye.
- **BFF pattern** (aajkal recommended for SPAs): browser ke paas sirf session cookie, tokens server pe ([OAuth2 chapter](#/topic/spring-12)).

## Resource server support vs hand-written JWT filter

Internet pe har dusra tutorial `JwtAuthFilter extends OncePerRequestFilter` likhta hai. Spring Security mein JWT validation **built-in** hai: `oauth2ResourceServer().jwt()`. Pehle built-in dekho:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://auth.shop.com          # discovers jwks_uri, validates iss
          audiences: orders-api                       # validates aud
```

Bas itna aur RS256 tokens validate ho jaate hain: `BearerTokenAuthenticationFilter` header se token nikalta hai, `JwtAuthenticationProvider` `JwtDecoder` (Nimbus) se signature, `exp`/`nbf`, `iss` check karta hai, JWKS fetch aur cache karta hai (naya `kid` aaye toh refresh), aur claims ko `JwtAuthenticationToken` bana ke context mein rakh deta hai. Errors pe RFC 6750 style `WWW-Authenticate: Bearer error="invalid_token"` response bhi.

Apna HS256 (single service jo khud token issue kare):

```java nocheck
@Bean
JwtDecoder jwtDecoder(@Value("${app.jwt.secret}") String secret) {
    SecretKey key = new SecretKeySpec(Base64.getDecoder().decode(secret), "HmacSHA256");
    NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key)
        .macAlgorithm(MacAlgorithm.HS256)
        .build();
    decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer("https://shop.com"));
    return decoder;
}

@Bean
JwtEncoder jwtEncoder(@Value("${app.jwt.secret}") String secret) {
    SecretKey key = new SecretKeySpec(Base64.getDecoder().decode(secret), "HmacSHA256");
    return new NimbusJwtEncoder(new ImmutableSecret<>(key));
}

// issuing a token after AuthenticationManager succeeded
String issue(Authentication auth) {
    Instant now = clock.instant();
    JwtClaimsSet claims = JwtClaimsSet.builder()
        .issuer("https://shop.com")
        .subject(auth.getName())
        .audience(List.of("shop-api"))
        .issuedAt(now)
        .expiresAt(now.plus(Duration.ofMinutes(10)))
        .id(UUID.randomUUID().toString())
        .claim("roles", auth.getAuthorities().stream()
            .map(GrantedAuthority::getAuthority).map(a -> a.replaceFirst("^ROLE_", "")).toList())
        .build();
    JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
    return jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
}
```

Dependency: `spring-boot-starter-oauth2-resource-server` (Boot 4 ne kuch starters ke naam security-specific prefix ke saath badle hain; apne Boot version ki starter list check karo). Andar Nimbus JOSE + JWT library hai, toh alag jjwt dependency ki zaroorat nahi.

### Hand-written filter: kab aur kaise

Kabhi custom zaroorat hoti hai: token custom header mein aata hai, legacy format hai, ya API key auth chahiye. Tab bhi filter **chhota** rakho aur validation proven library pe chhodo:

```java nocheck
class ApiKeyAuthFilter extends OncePerRequestFilter {
    private final ApiKeyService keys;
    ApiKeyAuthFilter(ApiKeyService keys) { this.keys = keys; }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String key = req.getHeader("X-API-Key");
        if (key != null) {
            keys.lookup(key).ifPresent(client -> {               // constant-time hash comparison inside
                var auth = UsernamePasswordAuthenticationToken.authenticated(
                    client.id(), null, List.of(new SimpleGrantedAuthority("ROLE_PARTNER")));
                SecurityContext ctx = SecurityContextHolder.createEmptyContext();
                ctx.setAuthentication(auth);
                SecurityContextHolder.setContext(ctx);
            });
        }
        chain.doFilter(req, res);   // no key or bad key: continue; AuthorizationFilter decides 401/403
    }
}

// in the SecurityFilterChain:
http.addFilterBefore(new ApiKeyAuthFilter(keys), UsernamePasswordAuthenticationFilter.class);
```

| | Resource server (`oauth2ResourceServer`) | Hand-written filter |
|---|---|---|
| Signature, alg pinning, `exp`/`nbf`/`iss`/`aud` | Built-in, tested | Tumhe khud yaad rakhna hai |
| JWKS fetch, caching, key rotation | Built-in | Khud likho |
| Error responses (401 + `WWW-Authenticate`) | Standard | Aksar galat (500 ya 403) |
| Custom claim → authorities | `JwtAuthenticationConverter` | Khud |
| Kab | Default choice for JWT | Non-JWT schemes (API keys, HMAC-signed webhooks) ya bahut custom formats |

::: warn
Do classic filter bugs: (1) Filter ko `@Component` bana diya toh Boot usse **servlet container mein bhi** register kar deta hai, aur woh Security chain ke bahar ek baar aur chalta hai. Fix: `@Component` mat lagao, ya `FilterRegistrationBean` se `setEnabled(false)`. (2) Invalid token pe filter khud exception phenk de ya 500 de de. Sahi: context khaali chhodo aur chain continue karo, ya `AuthenticationEntryPoint` se 401.
:::

## Common security mistakes

| Mistake | Kya hota hai | Fix |
|---|---|---|
| Weak / hardcoded HS256 secret (`application.yml` mein commit) | Offline brute force ya repo leak = koi bhi admin token bana le | 256-bit random secret vault/env se; ya RS256 + JWKS |
| `aud` check nahi | Ek service ka token dusri service pe chal jaata hai | `audiences` configure karo |
| Long-lived access tokens (24h, 30 days) | Chori hua token din bhar valid | 5–15 min + refresh rotation |
| Payload mein sensitive data | Koi bhi Base64 decode karke padh le | Sirf ids aur roles; PII nahi |
| `permitAll()` broad pattern pehle, ya last rule `permitAll` | Naye endpoints khule | Deny by default, specific rules pehle |
| `hasRole` vs `hasAuthority` mix | Sab 403, ya galat match | Ek convention: `ROLE_` prefix ya scopes |
| CORS `*` + credentials, ya origin reflect karna | Koi bhi site user ke naam se API padh le | Exact origin allow-list |
| CSRF disable with cookie-based auth | Classic CSRF | Cookie = CSRF on |
| Actuator expose (`management.endpoints.web.exposure.include=*`) public | `/actuator/env`, `/heapdump` se secrets leak | Sirf `health` public, baaki internal port/role ke peeche ([Actuator chapter](#/topic/spring-04)) |
| Tokens/passwords logs mein (`Authorization` header log) | Logs padhne wala sab ka token le le | Header masking, request logging filter mein redact |
| `@PreAuthorize` sirf controller pe, ya self-invocation | Doosre raaste se bypass | Service layer pe, aur proxy rules yaad rakho |
| `@Async` / custom pool mein `SecurityContext` ki ummeed | null user ya dusre user ka context | `DelegatingSecurityContext*` wrappers |
| Sequential ids pe sirf authentication, ownership check nahi (IDOR) | `/orders/1001` badal ke kisi aur ka order | Har resource pe ownership check (`@PostAuthorize` ya query mein `owner = :me`) |
| `/login` pe rate limit nahi | Credential stuffing, bcrypt se CPU DoS | Rate limit + lockout/captcha |

Spring Security 7 ne bahut saare purane deprecated APIs hata diye, aur multi-factor authentication ke liye framework-level support bhi jod diya hai. Upgrade karte waqt pehle Security 6.5 pe saari deprecation warnings saaf karo, phir 7 pe jao.

## Interview traps

1. **"`WebSecurityConfigurerAdapter` kyun extend kar rahe ho?"** Woh 6.0 mein remove ho chuka. Jawab: `SecurityFilterChain` bean + lambda DSL.
2. **"Filter mein security lagate ho ya interceptor mein?"** Filter: woh `DispatcherServlet` se pehle chalta hai, static resources, error pages aur non-MVC servlets ko bhi cover karta hai. Interceptor sirf MVC handlers ke liye hai.
3. **"JWT encrypted hota hai?"** Nahi, signed hota hai. Payload koi bhi padh sakta hai.
4. **"HS256 aur RS256 mein kya choose karoge microservices mein?"** RS256/ES256: services ko sirf public key chahiye, sign sirf auth server kar sakta hai, aur JWKS se rotation aasaan.
5. **"Logout with JWT?"** Short expiry + refresh revoke + denylist/token version. Pure stateless + instant revocation dono nahi milte.
6. **"CSRF kab disable?"** Jab auth browser ke khud-attach hone wale credential (cookie, Basic) pe nahi hai. Header mein bearer token = safe; cookie mein JWT = CSRF chahiye.
7. **"`@Async` mein user null kyun?"** `SecurityContextHolder` default `ThreadLocal` hai; executor ko `DelegatingSecurityContextAsyncTaskExecutor` se wrap karo. `InheritableThreadLocal` pools ke saath galat hai.
8. **"Do `SecurityFilterChain` beans hain, ek apply hi nahi ho raha."** `@Order` aur `securityMatcher` check karo: pehli matching chain jeetti hai, catch-all last.

## Quick recap

- Request → `DelegatingFilterProxy` (servlet filter) → `FilterChainProxy` (bean) → pehli matching `SecurityFilterChain` → `DispatcherServlet`.
- Filter order ka logic: context load → headers → CORS → CSRF → authentication filters → anonymous → `ExceptionTranslationFilter` (401/403) → `AuthorizationFilter` (last).
- `SecurityContextHolder` default `MODE_THREADLOCAL`; async/pools mein `DelegatingSecurityContext*` wrappers; request end pe context clear hota hai.
- Authentication: `AuthenticationManager` → `ProviderManager` → `AuthenticationProvider` (`DaoAuthenticationProvider` = `UserDetailsService` + `PasswordEncoder`). Passwords bcrypt/argon2 se, `DelegatingPasswordEncoder` ke `{id}` prefix ke saath.
- Authorization: `authorizeHttpRequests` (order matters, deny by default), `@PreAuthorize` with `@EnableMethodSecurity` (proxy-based). `hasRole('X')` = `hasAuthority('ROLE_X')`.
- Config: `SecurityFilterChain` bean + lambda DSL; `WebSecurityConfigurerAdapter` aur `.and()` gaye.
- CSRF cookie-based auth ke liye zaroori; header bearer tokens ke saath disable safe. CORS Security chain mein enable karo taaki preflight pass ho.
- JWT = signed, not encrypted. Validate signature (pinned alg), `exp`/`nbf`, `iss`, `aud`. HS256 = shared secret; RS256/ES256 + JWKS microservices ke liye.
- Short access token + rotating refresh token (reuse detection) + denylist/token version for revocation.
- Default choice: `oauth2ResourceServer().jwt()`; custom `OncePerRequestFilter` sirf non-JWT schemes ke liye, aur use `@Component` mat banao.

::: card
@q Spring Security request ko controller tak pahunchne se pehle kaise intercept karta hai?
@a Servlet filters se. Container mein `DelegatingFilterProxy` registered hai jo kaam Spring bean `FilterChainProxy` ko deta hai. `FilterChainProxy` apni `SecurityFilterChain`s mein se pehli matching chain chunta hai aur uske filters (CSRF, authentication, authorization...) chalata hai. Ye sab `DispatcherServlet` se pehle hota hai.
:::

::: card
@q `DelegatingFilterProxy` ki zaroorat kyun hai?
@a Servlet container Spring ke `ApplicationContext` ko nahi jaanta, woh sirf apne registered filters chalata hai. `DelegatingFilterProxy` ek normal servlet filter hai jo request aane pe Spring context se `springSecurityFilterChain` bean dhoondh ke kaam use de deta hai. Bean lazily lookup hota hai, toh container aur Spring ka startup order problem nahi banta.
:::

::: card
@q Ek app mein do `SecurityFilterChain` beans hain. Request ke liye kaunsi chain chalegi?
@a `FilterChainProxy` chains ko `@Order` ke hisaab se check karta hai aur pehli chain jiska `securityMatcher` match kare, sirf wahi chalti hai. Isliye specific chains (jaise `/api/**`) pehle aur catch-all chain (bina matcher) last order pe.
:::

::: card
@q Security filters ka rough order kya hai aur `AuthorizationFilter` last kyun hai?
@a Context load (`SecurityContextHolderFilter`) → headers → CORS → CSRF → logout → authentication filters (form, bearer, basic) → anonymous → `ExceptionTranslationFilter` → `AuthorizationFilter`. Authorization last isliye ki tab tak user identify ho chuka hota hai, aur theek pehle wala `ExceptionTranslationFilter` uske exceptions ko 401/403 mein badalta hai.
:::

::: card
@q 401 aur 403 mein farak, aur Spring Security mein kaun decide karta hai?
@a 401 = authentication missing/invalid ("tum kaun ho pata nahi"), 403 = authenticated ho par permission nahi. `ExceptionTranslationFilter` decide karta hai: `AuthenticationException` ya anonymous user pe denial → `AuthenticationEntryPoint` (401 ya login redirect), authenticated user pe `AccessDeniedException` → `AccessDeniedHandler` (403).
:::

::: card
@q `SecurityContextHolder` ki strategies kya hain aur default kya hai?
@a `MODE_THREADLOCAL` (default, har thread ka apna context), `MODE_INHERITABLETHREADLOCAL` (naya thread banate waqt parent ka copy), `MODE_GLOBAL` (poori JVM mein ek). Servlet apps mein ThreadLocal sahi hai; WebFlux mein `ReactiveSecurityContextHolder` jo Reactor Context use karta hai.
:::

::: card
@q `@Async` method mein `SecurityContextHolder.getContext().getAuthentication()` null kyun aata hai, aur fix kya hai?
@a Context request thread ke `ThreadLocal` mein hai; `@Async` pool ke dusre thread pe chalta hai. Fix: executor ko `DelegatingSecurityContextAsyncTaskExecutor` se wrap karo, jo submit ke waqt caller ka context capture karke worker pe set karta hai aur baad mein clear karta hai. `InheritableThreadLocal` pools mein galat hai: threads reuse hote hain toh purane user ka context leak hota hai.
:::

::: card
@q Username/password authentication ka flow batao.
@a Filter unauthenticated token banata hai → `AuthenticationManager` (`ProviderManager`) → jo `AuthenticationProvider` us token ko support kare (`DaoAuthenticationProvider`) → `UserDetailsService.loadUserByUsername` → `PasswordEncoder.matches(raw, hash)` → authenticated token wapas → filter use `SecurityContextHolder` mein set karke repository mein save karta hai.
:::

::: card
@q Passwords ke liye SHA-256 kyun nahi, bcrypt kyun?
@a SHA-256 tez hai, GPU pe arbon guesses per second, toh leak hui DB jaldi toot jaati hai. bcrypt jaan-boojh ke slow hai (cost factor, har +1 pe double), har hash mein random salt embedded hai. Argon2id memory-hard hai, aur mazboot. `DelegatingPasswordEncoder` `{bcrypt}` jaise prefix se algorithm migration aasaan banata hai.
:::

::: card
@q `hasRole('ADMIN')` aur `hasAuthority('ADMIN')` mein kya farak hai?
@a `hasRole('ADMIN')` asal mein authority `ROLE_ADMIN` check karta hai (prefix khud lagata hai). `hasAuthority` exact string match karta hai. JWT se authorities by default `SCOPE_` prefix ke saath aati hain, isliye roles ke liye `JwtGrantedAuthoritiesConverter` mein claim name aur `ROLE_` prefix set karna padta hai.
:::

::: card
@q `@PreAuthorize` kaise kaam karta hai aur iske pitfalls kya hain?
@a `@EnableMethodSecurity` ke baad ek AOP proxy method se pehle SpEL expression evaluate karta hai. Proxy-based hai, toh same class ke andar `this.method()` call pe check skip hota hai aur private methods pe kaam nahi karta. `@PostAuthorize` method chalne ke baad check karta hai, toh side effects ho chuke hote hain.
:::

::: card
@q CSRF attack kya hai aur Spring Security kaise rokta hai?
@a Logged-in user ka browser kisi aur site se aayi request ke saath bhi cookie khud bhej deta hai, toh attacker user ke naam se state badal sakta hai. Spring state-changing requests pe ek CSRF token maangta hai jo cookie ke alawa form field ya header se aaye; attacker ka page woh token padh nahi sakta.
:::

::: card
@q CSRF protection disable karna kab safe hai?
@a Jab authentication browser ke khud-attach hone wale credential pe depend nahi karta: jaise `Authorization: Bearer` header (browser khud nahi lagata) ya server-to-server API. Agar JWT cookie mein hai ya session cookie hai, toh CSRF on rehna chahiye.
:::

::: card
@q Spring Security ke saath CORS preflight 401 kyun deta hai?
@a Preflight `OPTIONS` request mein `Authorization` header nahi hota, toh agar CORS sirf MVC level (`@CrossOrigin`) pe hai, Security usse authenticate na hone ki wajah se rok deta hai. Fix: `http.cors(...)` se `CorsFilter` ko chain mein authentication se pehle lagao, ek `CorsConfigurationSource` bean ke saath.
:::

::: card
@q JWT ke teen parts kya hain, aur kya JWT encrypted hota hai?
@a `header.payload.signature`, teeno Base64URL. Header mein `alg`/`kid`, payload mein claims (`iss`, `sub`, `aud`, `exp`, `iat`, `jti` + custom), signature = `header.payload` pe HMAC ya RSA/EC signature. JWT (JWS) signed hai, encrypted nahi: koi bhi payload decode kar sakta hai, isliye sensitive data nahi daalte.
:::

::: card
@q HS256 vs RS256: microservices mein kya choose karoge?
@a RS256/ES256. HS256 mein ek shared secret se sign aur verify dono hote hain, toh har verifying service sign bhi kar sakti hai aur secret har jagah baantna padta hai. RS256 mein auth server private key se sign karta hai, services JWKS endpoint se public key leke sirf verify karti hain, aur `kid` ke saath key rotation aasaan hai.
:::

::: card
@q JWT validate karte waqt kya-kya check karte ho?
@a Signature (expected algorithm pinned, header ke `alg` pe bharosa nahi), `exp` aur `nbf` (chhote clock skew ke saath), `iss` (trusted issuer), `aud` (token mere liye bana), aur zaroori custom claims. Comparison constant-time.
:::

::: card
@q Stateless JWT ke saath logout / revocation kaise karoge?
@a Access token short-lived (5–15 min), refresh token server-side (hashed) store karke logout pe revoke. Instant revocation chahiye toh `jti` denylist Redis mein (TTL = bacha hua exp) ya user ka token version bump. Refresh token rotation + reuse detection se chori hue tokens pakde jaate hain.
:::

::: card
@q Spring ka resource server support use karoge ya apna JWT filter likhoge?
@a Default resource server (`oauth2ResourceServer().jwt()`): signature, alg pinning, exp/iss/aud validation, JWKS fetch + caching + rotation, aur sahi 401 responses sab built-in. Apna `OncePerRequestFilter` sirf non-JWT schemes (API key, custom header) ke liye, aur use `@Component` nahi banate warna woh servlet container mein dobara register hoke chain ke bahar bhi chalta hai.
:::

::: card
@q JWT browser mein kahan store karna chahiye?
@a `localStorage` XSS mein chori ho jaata hai. `HttpOnly; Secure; SameSite` cookie JS se safe hai par CSRF protection chahiye. SPAs ke liye best practice BFF pattern hai: tokens server pe, browser ke paas sirf HttpOnly session cookie.
:::

::: quiz
@q Ek app mein `@Order(1)` wali chain ka `securityMatcher("/api/**")` hai aur `@Order(2)` wali chain bina matcher ke. `GET /api/orders` aaya. Kya hoga?
@options
- Dono chains ke filters ek ke baad ek chalenge
- Sirf `@Order(1)` wali chain chalegi
- Sirf `@Order(2)` wali chain chalegi, kyunki woh sab match karti hai
- Startup pe error aayega, ek app mein ek hi chain ho sakti hai
@answer 2
@explain `FilterChainProxy` order mein chains check karta hai aur pehli matching chain ke filters hi chalata hai. `/api/orders` pehli chain se match ho gaya, toh catch-all chain ignore.
:::

::: quiz
@q Spring Security ke filters mein `AuthorizationFilter` kahan aata hai?
@options
- Sabse pehle, taaki unauthorized request jaldi ruk jaaye
- `CsrfFilter` se pehle
- Authentication filters se pehle
- Last mein, `ExceptionTranslationFilter` ke baad
@answer 4
@explain Authorization ke liye pehle pata hona chahiye ki user kaun hai, isliye woh authentication filters ke baad aur last mein hai. Theek pehle `ExceptionTranslationFilter` hai jo uske `AccessDeniedException` ko 401/403 mein badalta hai.
:::

::: quiz
@q Controller mein `SecurityContextHolder` se user mil raha hai, par usi request se call hue `@Async` method mein `getAuthentication()` null hai. Sabse sahi fix?
@options
- `SecurityContextHolder` strategy `MODE_GLOBAL` kar do
- Async executor ko `DelegatingSecurityContextAsyncTaskExecutor` se wrap karo
- `@Async` method pe `@PreAuthorize` lagao
- Strategy `MODE_INHERITABLETHREADLOCAL` kar do, pools ke saath ye perfect hai
@answer 2
@explain Delegating wrapper submit ke waqt context capture karke worker thread pe set karta hai aur baad mein clear karta hai. `MODE_GLOBAL` sab users ko ek context deta hai, aur inheritable mode reused pool threads pe purana context chhod deta hai.
:::

::: quiz
@q JWT ke liye `.requestMatchers("/api/admin/**").hasRole("ADMIN")` lagaya, token mein `"scope": "admin"` hai, aur default `oauth2ResourceServer().jwt()` config hai. Result?
@options
- 200, kyunki scope aur role same cheez hain
- 403, kyunki authority `SCOPE_admin` banti hai jabki rule `ROLE_ADMIN` maangta hai
- 401, kyunki token invalid hai
- 500, converter missing hai
@answer 2
@explain Default `JwtGrantedAuthoritiesConverter` `scope`/`scp` claim ko `SCOPE_` prefix ke saath authorities banata hai. `hasRole("ADMIN")` `ROLE_ADMIN` dhoondhta hai. User authenticated hai par permission nahi, toh 403.
:::

::: quiz
@q Kis setup mein CSRF protection disable karna **galat** hai?
@options
- Mobile app jo `Authorization: Bearer` header bhejta hai
- Server-to-server API with client credentials token
- SPA jiska JWT `HttpOnly` cookie mein store hai
- Internal batch job jo API key header bhejta hai
@answer 3
@explain Cookie browser automatically har request ke saath bhejta hai, chahe request kisi aur site ne trigger ki ho. Isliye cookie-based auth (JWT cookie mein ho tab bhi) ke saath CSRF protection chahiye. Headers browser khud nahi lagata.
:::

::: quiz
@q JWT payload ke baare mein kaunsi baat sahi hai?
@options
- Payload encrypted hota hai, sirf server padh sakta hai
- Payload Base64URL encoded hai; koi bhi padh sakta hai, par badla toh signature fail hoga
- Payload ko badlo toh signature automatically update hota hai
- Payload mein password rakhna safe hai agar HS256 use ho
@answer 2
@explain JWS sirf integrity deta hai, confidentiality nahi. Decode karna trivial hai; badalne pe `header.payload` ka signature match nahi karega.
:::

::: quiz
@q Microservices mein 12 services JWT verify karti hain, aur token sirf auth server issue karta hai. Best choice?
@options
- HS256, ek secret sab services mein environment variable se
- RS256/ES256 with JWKS endpoint, services public key se verify karein
- Koi signature nahi, sirf HTTPS kaafi hai
- Har service apna alag HS256 secret, auth server sab se sign kare
@answer 2
@explain Asymmetric signing mein services sirf verify kar sakti hain, sign nahi. Public keys JWKS se fetch hoti hain aur `kid` ke saath rotation aasaan hai. Shared HS256 secret har service ko token forge karne ki taakat deta hai.
:::

::: quiz
@q Refresh token rotation mein ek already-used refresh token dobara aata hai. Kya karna chahiye?
@options
- Naya access token de do, shayad network retry hai
- Ignore karke purana response cache se de do
- Us token family ko revoke karo aur user ko dobara login karwao
- Sirf us request ko 429 do
@answer 3
@explain Used token ka dobara aana chori ka signal hai (attacker ya user, koi ek purana copy use kar raha hai). Reuse detection poori family revoke karta hai taaki attacker ke paas valid token na bache.
:::

::: quiz
@q Custom JWT filter ko `@Component` laga ke `addFilterBefore(...)` se chain mein bhi joda. Kya problem aayegi?
@options
- Koi problem nahi, Spring duplicate detect karta hai
- Filter do baar chalega: Boot usse servlet container mein bhi register karta hai, Security chain ke bahar
- Filter kabhi nahi chalega
- Application start hi nahi hogi
@answer 2
@explain Boot har `Filter` bean ko container mein auto-register karta hai. Security chain mein bhi joda toh do baar chalta hai, ek baar un paths pe bhi jinhe chain ignore karti. Fix: `@Component` hatao ya `FilterRegistrationBean.setEnabled(false)`.
:::

::: quiz
@q `MessageDigest.isEqual` ko signature compare karne ke liye kyun use kiya jaata hai, `Arrays.equals` ki jagah?
@options
- Ye tez hai
- Ye constant-time hai, toh timing se attacker signature byte-by-byte guess nahi kar sakta
- `Arrays.equals` byte arrays compare nahi kar sakta
- Ye Base64 decoding bhi karta hai
@answer 2
@explain `Arrays.equals` pehle mismatch pe return kar deta hai; response time ka farak naap ke attacker sahi prefix dhoondh sakta hai. `MessageDigest.isEqual` poora array compare karta hai, chahe mismatch kahin bhi ho.
:::
