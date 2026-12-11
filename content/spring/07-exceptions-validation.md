# @ControllerAdvice & validation

Kisi bhi team ki API ka quality test ek hi hai: **galat request bhejo aur dekho kya wapas aata hai.** Kahin `{"timestamp":..., "status":500, "error":"Internal Server Error"}`, kahin poora stack trace, kahin `"Cannot deserialize value of type com.acme.order.internal.OrderStatus"`, aur kahin 200 OK ke andar `{"success": false}`. Interview mein ye topic do tarah aata hai: "global exception handling kaise karte ho?" aur "validation ke kitne exceptions hain aur kab kaunsa aata hai?". Is chapter mein: exception `DispatcherServlet` ke andar kaise travel karta hai (`HandlerExceptionResolver` chain), `@ExceptionHandler` aur `@RestControllerAdvice` ka matching logic, `ResponseStatusException`, **`ProblemDetail` (RFC 9457)**, Bean Validation ki poori kahani (`@Valid` vs `@Validated`, groups, nested, custom constraints, service-level method validation), teen validation exceptions ka farak, aur production-grade error responses jo consistent hon, achhe se log hon, aur andar ki baatein leak na karein.

[Pichhle chapter](#/topic/spring-06) mein `doDispatch` ka step 6 tha: "handler fail hua toh `processDispatchResult` exception resolvers ko deta hai". Ab wahi step kholte hain.

## Exception ka safar: `HandlerExceptionResolver` chain

Controller (ya interceptor ka `preHandle`, ya argument resolver) ne exception phenka. `DispatcherServlet` use pakad ke apni **`HandlerExceptionResolver`** list ko ek-ek karke deta hai. Jo resolver `null` ke alawa kuch return kare (ek `ModelAndView`, chahe khaali), usne exception "resolve" kar diya, aur chain ruk jaati hai.

```mermaid
flowchart TD
    A["Controller throws"] --> B["DefaultErrorAttributes (Boot): records the exception, never resolves"]
    B --> C["ExceptionHandlerExceptionResolver: @ExceptionHandler methods"]
    C -->|"no handler"| D["ResponseStatusExceptionResolver: @ResponseStatus, ResponseStatusException"]
    D -->|"not applicable"| E["DefaultHandlerExceptionResolver: standard Spring MVC exceptions"]
    E -->|"still unresolved"| F["Exception goes to the servlet container"]
    F --> G["Container forwards to /error: BasicErrorController"]
    C -->|"handled"| H["Response written"]
    D -->|"handled"| H
    E -->|"handled"| H
```

| Resolver | Kya sambhalta hai | Response |
|---|---|---|
| `ExceptionHandlerExceptionResolver` | Tumhare `@ExceptionHandler` methods (controller ke andar ya `@ControllerAdvice` mein) | Jo tumhara method return kare |
| `ResponseStatusExceptionResolver` | Exception class pe `@ResponseStatus`, aur `ResponseStatusException` | `response.sendError(status, reason)` |
| `DefaultHandlerExceptionResolver` | Spring MVC ke apne exceptions: missing param, type mismatch, unreadable body, 405, 406, 415... | Sahi 4xx status, body khaali |
| Koi nahi | Baaki sab (tumhara `NullPointerException`, `DataAccessException`...) | Container → `/error` → Boot ka default |

Agar koi resolver nahi sambhalta, toh exception servlet container tak jaata hai. Boot ka setup container ko bolta hai ki error pe `/error` pe **ERROR dispatch** karo, jahan **`BasicErrorController`** baitha hai. Woh browser ko "Whitelabel Error Page" aur API client ko JSON deta hai:

```json
{ "timestamp": "2026-12-11T10:15:30.123+00:00", "status": 500, "error": "Internal Server Error", "path": "/api/orders/7" }
```

Ye body `ErrorAttributes` banata hai, aur sensitive cheezein default se **chhupi** rehti hain:

```properties
server.error.include-message=never          # exception message
server.error.include-binding-errors=never   # validation field errors
server.error.include-stacktrace=never       # NEVER turn this on in production
server.error.include-exception=false        # exception class name
```

::: warn
Dev mein debugging ke liye log `include-stacktrace=always` kar dete hain aur woh `application.yml` se production tak chala jaata hai. Stack trace mein class names, library versions, SQL, kabhi-kabhi file paths hote hain: attacker ke liye map. Ye config sirf `dev` profile mein rakho, ya bilkul mat rakho.
:::

Do important baatein is flow se:

1. **Filter ke exceptions is chain tak pahunchte hi nahi** ([spring-06](#/topic/spring-06) ka trap): woh seedha container → `/error`.
2. Exception resolve hone tak `@Transactional` proxy pehle hi rollback kar chuka hota hai (agar transaction service layer pe tha), kyunki exception service proxy se bahar nikal ke controller tak aaya. Advice sirf response banata hai.

## `@ExceptionHandler`: local aur global

Sabse simple: controller ke andar hi ek method.

```java nocheck
@RestController
@RequestMapping("/api/orders")
class OrderController {
    @GetMapping("/{id}")
    OrderDto get(@PathVariable long id) { return service.find(id); }

    @ExceptionHandler(OrderNotFoundException.class)          // only for THIS controller
    ResponseEntity<ProblemDetail> notFound(OrderNotFoundException ex) {
        return ResponseEntity.status(404).body(ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage()));
    }
}
```

Local handler sirf usi controller ke exceptions pakadta hai. Har controller mein copy-paste ki jagah **global** handler chahiye: `@ControllerAdvice`.

```java nocheck
@RestControllerAdvice                       // = @ControllerAdvice + @ResponseBody
class ApiExceptionHandler {

    @ExceptionHandler(OrderNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    ProblemDetail notFound(OrderNotFoundException ex) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
    }

    @ExceptionHandler({ InsufficientStockException.class, PaymentDeclinedException.class })
    ProblemDetail conflict(DomainException ex) {        // parameter type must fit ALL listed exceptions
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
        pd.setProperty("code", ex.code());
        return pd;
    }
}
```

`@ExceptionHandler` method kaafi flexible hai. Parameters mein exception, `HttpServletRequest`, `WebRequest`, `Locale`, `HandlerMethod` (kaunse controller method ne phenka) le sakta hai. Return type: `ProblemDetail`, `ResponseEntity<...>`, koi bhi object (body), ya `void` (agar response khud likha).

### Matching rules (interview yahan pakadta hai)

1. **Pehle local**: jis controller ne exception phenka, uske apne `@ExceptionHandler` methods pehle dekhe jaate hain.
2. **Phir advices, unke order mein**: `@ControllerAdvice` beans `@Order` / `Ordered` ke hisaab se sorted hote hain. Jo **pehli advice** koi bhi matching handler rakhti hai, wahi jeetti hai.
3. **Ek advice ke andar, closest match**: exception class hierarchy mein sabse paas wala handler. `OrderNotFoundException extends DomainException extends RuntimeException`: agar `DomainException` aur `RuntimeException` dono ke handlers hain, toh `DomainException` wala chalega.
4. Exception ka **cause** bhi match ho sakta hai (wrapped exceptions ke liye), par direct type match ko preference milti hai.

Rule 2 ka trap: ek shared library ki advice `@Order(Ordered.HIGHEST_PRECEDENCE)` ke saath `@ExceptionHandler(Exception.class)` rakhti hai. Tumhari advice mein `OrderNotFoundException` ka specific handler hai, par **kabhi nahi chalega**, kyunki pehli advice ne "koi bhi matching handler" rakh ke exception le liya. Closest-match sirf ek advice ke **andar** lagta hai, advices ke beech nahi. Isliye catch-all `Exception.class` handler hamesha **lowest precedence** wali advice mein rakho.

Scope bhi limit kar sakte ho:

```java nocheck
@RestControllerAdvice(basePackages = "com.acme.orders.api")       // only controllers in this package
class OrderApiExceptionHandler { /* ... */ }

@RestControllerAdvice(annotations = InternalApi.class)            // only controllers annotated @InternalApi
class InternalApiExceptionHandler { /* ... */ }
```

::: interview
"`@ControllerAdvice` andar se kaise kaam karti hai?" Jawab: ye AOP nahi hai. `ExceptionHandlerExceptionResolver` startup pe saare `@ControllerAdvice` beans aur unke `@ExceptionHandler` methods ki cache banata hai. Exception aane pe pehle controller ke local handlers, phir advices order mein, aur har jagah exception hierarchy ka closest match. Mila toh us method ko normal handler method ki tarah invoke karta hai (argument resolvers, return value handlers, message converters sab wahi), isliye `ProblemDetail` ya `ResponseEntity` return karna JSON ban jaata hai.
:::

`@ControllerAdvice` sirf exceptions ke liye nahi hai: `@InitBinder` (sab controllers ke liye binder config) aur `@ModelAttribute` (har model mein common attribute) bhi globally laga sakti hai, aur `ResponseBodyAdvice` implement karne wale beans bhi `@ControllerAdvice` se register hote hain.

## `@ResponseStatus` aur `ResponseStatusException`

Do shortcuts, jo `ResponseStatusExceptionResolver` sambhalta hai:

```java nocheck
// 1. Fixed status on the exception class
@ResponseStatus(HttpStatus.NOT_FOUND)
class CustomerNotFoundException extends RuntimeException { /* ... */ }

// 2. Throw a status inline, no custom class needed
throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Order belongs to another customer");
```

Dono jaldi kaam ke hain, par production mein limitations:

- `@ResponseStatus` exception class ko **HTTP se baandh deta hai**. Domain layer (`CustomerNotFoundException`) ko HTTP status ki khabar nahi honi chahiye; wahi exception Kafka consumer mein bhi aa sakta hai.
- `ResponseStatusException` controller mein theek hai, service mein phenka toh service HTTP-aware ho gayi.
- Body pe control kam hai (sirf reason). Ab `ResponseStatusException` `ErrorResponse` implement karta hai, toh `ProblemDetail` setup ke saath iska body bhi problem JSON ban sakta hai, par custom fields daalna advice jitna saaf nahi.

**Production pattern**: domain exceptions (HTTP-free) + ek `@RestControllerAdvice` jo unhe status codes aur `ProblemDetail` mein map kare. `ResponseStatusException` chhote, controller-only checks ke liye.

## `ProblemDetail` (RFC 9457)

Har team apna error format banati thi: `{error, message}`, `{code, msg, details}`, `{success:false}`. Client teams ko har service ke liye alag parsing likhni padti thi. **RFC 9457** ("Problem Details for HTTP APIs", jisne purane RFC 7807 ko replace kiya) ek standard JSON shape deta hai, content type `application/problem+json`:

```json
{
  "type": "https://api.acme.com/errors/insufficient-stock",
  "title": "Insufficient stock",
  "status": 409,
  "detail": "Only 2 units of SKU-9 left, 5 requested",
  "instance": "/api/orders",
  "code": "ORDER_STOCK_001",
  "traceId": "4bf92f3577b34da6"
}
```

| Field | Matlab |
|---|---|
| `type` | Problem type ki URI (docs page). Na ho toh `about:blank`, matlab "bas HTTP status hi kaafi hai" |
| `title` | Short, human-readable summary; same `type` ke liye hamesha same |
| `status` | HTTP status code (convenience copy) |
| `detail` | Is occurrence ki specific explanation |
| `instance` | Is occurrence ki URI (aksar request path) |
| Extensions | Koi bhi extra fields: `code`, `traceId`, `errors`... |

Spring 6+ mein ye first-class hai:

- **`ProblemDetail`** class: `ProblemDetail.forStatusAndDetail(status, detail)`, `setType(URI)`, `setTitle`, `setInstance`, aur `setProperty("code", ...)` extensions ke liye (Jackson inhe top-level fields ki tarah likhta hai).
- **`ErrorResponse`** interface: exceptions jo khud apna status + `ProblemDetail` jaante hain. Spring MVC ke apne saare exceptions (`MethodArgumentNotValidException`, `HttpRequestMethodNotSupportedException`...) aur `ResponseStatusException` ise implement karte hain. Apne exceptions ke liye `ErrorResponseException` extend kar sakte ho.
- **`ResponseEntityExceptionHandler`**: ek base `@ControllerAdvice` class jo Spring MVC ke saare standard exceptions ko `ProblemDetail` body ke saath handle karti hai, aur har ek ka `protected` hook deti hai override karne ke liye.

Boot mein switch:

```properties
spring.mvc.problemdetails.enabled=true
```

Ye Boot ko ek `ResponseEntityExceptionHandler`-based advice register karne ko bolta hai, taaki Spring MVC ke standard exceptions (400 for bad JSON, 405, 415...) problem JSON dein. Boot 3 mein iska default `false` tha; apne Boot version ka default check karo, ya explicitly set karo. Agar tumne khud `ResponseEntityExceptionHandler` extend kiya hua hai, toh ye property zaroori nahi, kyunki tumhari class wahi kaam kar rahi hai (aur Boot ki wali back off karti hai).

### Recommended setup

```java nocheck
@RestControllerAdvice
@Order(Ordered.LOWEST_PRECEDENCE)
class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    // 1. Domain exceptions -> 4xx with a stable machine-readable code
    @ExceptionHandler(DomainException.class)
    ProblemDetail domain(DomainException ex, HttpServletRequest req) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(ex.status(), ex.getMessage());
        pd.setType(URI.create("https://api.acme.com/errors/" + ex.slug()));
        pd.setTitle(ex.title());
        pd.setInstance(URI.create(req.getRequestURI()));
        pd.setProperty("code", ex.code());
        log.info("Domain error {} on {}: {}", ex.code(), req.getRequestURI(), ex.getMessage());   // no stack trace
        return pd;
    }

    // 2. Customise one of Spring's built-in handlers: add field errors to the body
    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException ex,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        ProblemDetail pd = ex.getBody();                         // already a 400 ProblemDetail
        pd.setTitle("Validation failed");
        pd.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> Map.of("field", fe.getField(), "message", String.valueOf(fe.getDefaultMessage())))
                .toList());
        return ResponseEntity.badRequest().body(pd);
    }

    // 3. Catch-all: log everything, return nothing internal
    @ExceptionHandler(Exception.class)
    ProblemDetail unexpected(Exception ex, HttpServletRequest req) {
        log.error("Unhandled error on {} {}", req.getMethod(), req.getRequestURI(), ex);           // stack trace ONCE, here
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR,
                "Unexpected error. Quote the traceId when contacting support.");
        pd.setProperty("traceId", MDC.get("traceId"));
        return pd;
    }
}
```

::: note
`ProblemDetail` ke `title`/`detail` ko `MessageSource` se i18n bhi kar sakte ho: Spring standard exceptions ke liye message codes ki ek convention follow karta hai (exception ke fully qualified naam pe based). Agar tumhari API multiple languages mein errors deti hai toh `ResponseEntityExceptionHandler` ke docs mein exact keys dekho.
:::

## Bean Validation basics

Bean Validation ek Jakarta spec hai (Jakarta EE 11 mein **Bean Validation 3.1**); Spring ki default implementation **Hibernate Validator** hai. Boot mein ye **alag starter** se aata hai: `spring-boot-starter-validation`. Web starter ke saath ye automatically nahi aata (Boot 2.3 se), toh annotations laga diye aur starter nahi hai toh validation **chupchaap chalegi hi nahi**. Ye classic "validation kaam nahi kar rahi" bug hai.

Common constraints:

| Annotation | Matlab | `null` pe |
|---|---|---|
| `@NotNull` | null nahi | ✗ fail |
| `@NotEmpty` | null nahi, aur length/size > 0 (String, Collection, Map, array) | ✗ fail |
| `@NotBlank` | null nahi, aur kam se kam ek non-whitespace char (sirf CharSequence) | ✗ fail |
| `@Size(min, max)` | length/size range | ✓ valid |
| `@Min`, `@Max`, `@Positive`, `@PositiveOrZero`, `@DecimalMin` | Number range | ✓ valid |
| `@Email`, `@Pattern(regexp)` | Format | ✓ valid |
| `@Past`, `@Future`, `@PastOrPresent` | Date/time | ✓ valid |
| `@AssertTrue` | boolean true hona chahiye (aksar cross-field getter pe) | ✓ valid |

Last column important hai: **zyada tar constraints `null` ko valid maante hain.** `@Email String email` pe `null` bheja toh pass. Field required hai toh `@NotNull`/`@NotBlank` bhi saath lagao. Ye design choice hai: "required" aur "format" do alag concerns hain.

```java nocheck
public record CreateOrderRequest(
        @NotNull Long customerId,
        @NotEmpty @Size(max = 50) List<@Valid OrderLineRequest> lines,     // container element + cascade
        @Valid @NotNull AddressRequest shippingAddress,
        @Size(max = 500) String note) {}

public record OrderLineRequest(
        @NotBlank @Pattern(regexp = "SKU-\\d+") String sku,
        @Positive @Max(100) int quantity) {}
```

Records pe bhi constraints kaam karte hain (component pe annotation field aur accessor tak propagate hota hai). DTOs ke liye records best fit hain: immutable, compact.

### Message customisation

```java nocheck
@NotBlank(message = "{order.sku.required}")         // key from ValidationMessages.properties
String sku;

@Size(min = 2, max = 50, message = "name must be {min}-{max} characters")   // attributes interpolated
String name;
```

Boot `LocalValidatorFactoryBean` ko Spring ke `MessageSource` (`messages.properties`) se jodta hai, toh keys wahan bhi rakh sakte ho.

## `@Valid` vs `@Validated`

| | `@Valid` (`jakarta.validation`) | `@Validated` (`org.springframework.validation.annotation`) |
|---|---|---|
| Kahan se | Bean Validation spec | Spring |
| Controller parameter pe | `@Valid @RequestBody dto` → validate | Same, **plus groups**: `@Validated(OnCreate.class) @RequestBody dto` |
| Field pe (cascade) | ✓ nested object/collection validate karo | ✗ cascade ke liye `@Valid` hi lagta hai |
| Class pe | Kuch nahi karta | AOP proxy se **method validation** on (services pe) |
| Groups | ✗ | ✓ |

Short mein: **cascade ke liye `@Valid`, groups aur class-level method validation ke liye `@Validated`.** Request body ke liye dono chalte hain.

### Nested validation: `@Valid` bhoolna mat

```java nocheck
public record CreateUserRequest(
        @NotBlank String name,
        AddressRequest address) {}          // NO @Valid: AddressRequest's constraints are IGNORED

public record AddressRequest(@NotBlank String city, @Pattern(regexp = "\\d{6}") String pin) {}
```

Upar `address.city` khaali bhejo, request pass ho jaayegi. Validation **sirf tab andar jaati hai jab `@Valid` cascade bole**. Collections ke liye `List<@Valid LineRequest>` (container element constraint) likho. Aur `@Valid` ke saath `@NotNull` bhi, warna `address: null` pass ho jaayega (null object cascade mein skip hota hai).

### Groups: create vs update

Same DTO, alag rules. Create pe `id` null hona chahiye, update pe zaroori:

```java nocheck
public interface OnCreate {}
public interface OnUpdate {}

public record ProductRequest(
        @Null(groups = OnCreate.class) @NotNull(groups = OnUpdate.class) Long id,
        @NotBlank String name,                                   // no groups = Default group
        @Positive BigDecimal price) {}

@PostMapping
ProductDto create(@Validated({OnCreate.class, Default.class}) @RequestBody ProductRequest req) { ... }

@PutMapping("/{id}")
ProductDto update(@Validated({OnUpdate.class, Default.class}) @RequestBody ProductRequest req) { ... }
```

Trap: `@Validated(OnCreate.class)` sirf `OnCreate` group validate karta hai. Bina group wale constraints (`name`, `price`) **`Default`** group mein hain aur skip ho jaayenge, jab tak `Default.class` bhi na do ya `interface OnCreate extends Default {}` na banao. Groups jaldi complex ho jaate hain; bahut se teams create aur update ke liye **alag DTOs** banana pasand karti hain. Interview mein dono options bolna achha lagta hai.

## Custom constraint

Do types: single-field (jaise valid GSTIN) aur cross-field (class-level, jaise `endDate > startDate`).

```java nocheck
// 1. The annotation
@Target({ ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT })
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = IndianPinCodeValidator.class)
public @interface IndianPinCode {
    String message() default "must be a valid 6-digit PIN code";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};     // these three members are mandatory by spec
}

// 2. The validator
public class IndianPinCodeValidator implements ConstraintValidator<IndianPinCode, String> {
    private static final Pattern PIN = Pattern.compile("[1-9]\\d{5}");

    @Override
    public boolean isValid(String value, ConstraintValidatorContext ctx) {
        if (value == null) return true;                  // convention: let @NotNull decide about null
        return PIN.matcher(value).matches();
    }
}
```

Cross-field, class level pe:

```java nocheck
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = DateRangeValidator.class)
public @interface ValidDateRange {
    String message() default "endDate must be after startDate";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}

public class DateRangeValidator implements ConstraintValidator<ValidDateRange, BookingRequest> {
    @Override
    public boolean isValid(BookingRequest r, ConstraintValidatorContext ctx) {
        if (r.startDate() == null || r.endDate() == null) return true;
        if (r.endDate().isAfter(r.startDate())) return true;
        ctx.disableDefaultConstraintViolation();                         // attach the error to a field
        ctx.buildConstraintViolationWithTemplate("must be after startDate")
           .addPropertyNode("endDate").addConstraintViolation();
        return false;
    }
}

@ValidDateRange
public record BookingRequest(@NotNull LocalDate startDate, @NotNull LocalDate endDate) {}
```

Spring mein validators **Spring beans jaise inject** ho sakte hain (constructor mein repository le sakte ho), kyunki Spring ki validator factory unhe container se banati hai. Par dhyaan: "email already exists" jaisa DB check validator mein karna **race-prone** hai (do requests ek saath check pass kar sakti hain). Asli guarantee DB ka unique constraint hai; validator sirf friendly early error hai, aur `DataIntegrityViolationException` ko bhi 409 mein map karna padega.

## Method validation: services pe validation

Validation sirf controllers ke liye nahi. Service method ke parameters aur return value bhi validate ho sakte hain:

```java nocheck
@Service
@Validated                                             // class-level: enables method validation via AOP proxy
public class TransferService {
    public Receipt transfer(@NotBlank String fromAccount,
                            @NotBlank String toAccount,
                            @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount) {
        // ...
        return receipt;
    }

    public @NotNull Account find(@Positive long id) { /* ... */ return null; }   // return value checked too
}
```

Kaise kaam karta hai: Boot `MethodValidationPostProcessor` auto-configure karta hai, jo `@Validated` classes ke around ek **AOP proxy** banata hai ([spring-05](#/topic/spring-05)). Call aane pe proxy parameters validate karta hai, method chalata hai, phir return value. Fail → **`ConstraintViolationException`** (jakarta).

Is proxy-based setup ke saare proxy traps yahan bhi hain:

- **Self-invocation**: same class ke andar `this.transfer(...)` validation skip karta hai.
- Bina class-level `@Validated` ke parameter annotations sirf documentation hain.
- Interface + implementation mein constraints alag-alag laga diye toh startup/validation error (Liskov rule: subclass constraints tighten nahi kar sakti). Constraints interface pe rakho.
- `ConstraintViolationException` ka **default mapping 500 hai** (koi standard resolver ise 400 nahi banata). Agar service validation fail client input ki wajah se hai, toh advice mein ise 400 mein map karo. Agar ye internal bug hai (service ne doosri service ko galat data diya) toh 500 sahi hai. Dono ko alag rakhna hai toh controller layer pe hi validate karo.

`@ConfigurationProperties` classes pe `@Validated` lagao toh **startup pe hi** galat config fail ho jaata hai (missing URL, negative timeout), production mein 3 baje nahi. Bahut useful, aur [spring-03](#/topic/spring-03) se juda.

## Teen validation exceptions: kab kaunsa?

Ye interview ka favourite confusion hai. Framework 6.1 ke baad teen important exceptions hain:

| Exception | Kab aata hai | Default status |
|---|---|---|
| `MethodArgumentNotValidException` | `@Valid`/`@Validated` `@RequestBody` (ya `@ModelAttribute`) object fail, aur method pe koi direct parameter constraints nahi | 400 |
| `HandlerMethodValidationException` | Controller method ke **parameters pe seedhe constraints** (`@RequestParam @Min(1) int page`, `@PathVariable @Pattern(...) String sku`), Spring MVC ki **built-in** method validation (6.1+), bina class-level `@Validated` ke | 400 (return value validation fail ho toh 500) |
| `ConstraintViolationException` (jakarta) | **AOP-based** method validation fail: `@Validated` class (service, ya purane style mein controller) | 500 (koi default mapping nahi) |

Built-in validation ka nuance: agar controller method pe parameter constraints hain aur saath mein `@Valid @RequestBody` bhi, toh Framework 6.1+ saare errors ek saath **`HandlerMethodValidationException`** mein deta hai (sirf `MethodArgumentNotValidException` nahi). Aur agar controller class pe `@Validated` bhi laga hai, toh AOP wali validation chalti hai aur built-in validation us controller ke liye nahi chalti, toh tumhe phir `ConstraintViolationException` milega. Upgrade ke baad "pehle 500 aata tha, ab 400 aata hai" (ya ulta) ka reason aksar yahi hota hai.

```java nocheck
@RestController
@RequestMapping("/api/products")
class ProductController {
    @GetMapping
    Page<ProductDto> list(@RequestParam @Min(0) int page,
                          @RequestParam @Min(1) @Max(100) int size) { ... }   // -> HandlerMethodValidationException

    @PostMapping
    ProductDto create(@Valid @RequestBody ProductRequest req) { ... }         // -> MethodArgumentNotValidException
}
```

Inke alawa "validation jaise" exceptions jo client error hain:

| Exception | Kab | Status |
|---|---|---|
| `HttpMessageNotReadableException` | JSON malformed, ya type galat (`"age": "abc"`), ya enum value unknown | 400 |
| `MethodArgumentTypeMismatchException` | `/orders/abc` jab `Long id` chahiye | 400 |
| `MissingServletRequestParameterException` | Required `@RequestParam` missing | 400 |
| `HttpRequestMethodNotSupportedException` | GET endpoint pe POST | 405 |
| `NoResourceFoundException` | Koi handler/static resource nahi | 404 |

::: warn
`HttpMessageNotReadableException` ka message Jackson ka raw message hota hai, jaise `JSON parse error: Cannot deserialize value of type 'com.acme.orders.domain.OrderStatus' from String "SHIPPPED"`. Ise seedha `detail` mein daala toh tumhare internal package names aur class names leak. Generic message do ("Request body is malformed or has wrong types") aur raw message sirf log mein.
:::

## Simulation: validation + advice, plain Java mein

Neeche ek chhota model hai jo teen cheezein dikhata hai: (1) annotation-based validator reflection se constraints padhta hai aur `@Valid` pe nested object mein cascade karta hai (Hibernate Validator bhi basically yahi karta hai, bahut zyada features ke saath), (2) ek "advice" jo exception type ki hierarchy mein upar chalte hue **closest handler** dhoondhti hai (`OrderNotFoundException` ko `DomainException` wala nahi, apna specific handler milta hai), aur (3) catch-all jo details **log** karta hai par client ko sirf generic message + `errorId` deta hai.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;
import java.util.function.*;

// --- toy Bean Validation annotations (Jakarta's are the same idea) ---
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.FIELD) @interface NotBlank {}
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.FIELD) @interface Min { long value(); }
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.FIELD) @interface Email {}
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.FIELD) @interface Valid {}   // cascade into nested object

record Address(@NotBlank String city, @NotBlank String pin) {}
record CreateUserRequest(@NotBlank String name, @Email String email, @Min(18) int age, @Valid Address address) {}

record FieldError(String field, String message) {}

class Validator {
    static List<FieldError> validate(Object bean) {
        List<FieldError> errors = new ArrayList<>();
        validate(bean, "", errors);
        errors.sort(Comparator.comparing(FieldError::field));   // stable order for the response
        return errors;
    }

    private static void validate(Object bean, String prefix, List<FieldError> errors) {
        for (Field f : bean.getClass().getDeclaredFields()) {
            f.setAccessible(true);
            Object v;
            try { v = f.get(bean); } catch (IllegalAccessException e) { throw new IllegalStateException(e); }
            String path = prefix + f.getName();
            if (f.isAnnotationPresent(NotBlank.class) && (v == null || v.toString().isBlank()))
                errors.add(new FieldError(path, "must not be blank"));
            if (f.isAnnotationPresent(Email.class) && v != null && !v.toString().matches("[^@\\s]+@[^@\\s]+\\.[a-z]+"))
                errors.add(new FieldError(path, "must be a well-formed email address"));
            Min min = f.getAnnotation(Min.class);
            if (min != null && ((Number) v).longValue() < min.value())
                errors.add(new FieldError(path, "must be greater than or equal to " + min.value()));
            if (f.isAnnotationPresent(Valid.class) && v != null) validate(v, path + ".", errors);
        }
    }
}

// --- exceptions ---
class MethodArgumentNotValidException extends RuntimeException {
    final List<FieldError> errors;
    MethodArgumentNotValidException(List<FieldError> errors) { this.errors = errors; }
}
class DomainException extends RuntimeException { DomainException(String m) { super(m); } }
class OrderNotFoundException extends DomainException { OrderNotFoundException(long id) { super("Order " + id + " not found"); } }
class InsufficientStockException extends DomainException { InsufficientStockException(String sku) { super("Not enough stock for " + sku); } }

record Response(int status, Map<String, Object> body) {}

// --- a toy @RestControllerAdvice: handlers keyed by exception type, closest type in the hierarchy wins ---
class Advice {
    private final Map<Class<?>, Function<Throwable, Response>> handlers = new LinkedHashMap<>();
    private int errorSeq = 0;

    Advice() {
        handlers.put(MethodArgumentNotValidException.class, ex -> {
            var p = problem(400, "Validation failed", "One or more fields are invalid");
            p.put("errors", ((MethodArgumentNotValidException) ex).errors.stream()
                    .map(e -> e.field() + ": " + e.message()).toList());
            return new Response(400, p);
        });
        handlers.put(OrderNotFoundException.class, ex -> new Response(404, problem(404, "Not Found", ex.getMessage())));
        handlers.put(DomainException.class, ex -> new Response(409, problem(409, "Conflict", ex.getMessage())));
        handlers.put(Exception.class, ex -> {                    // catch-all: log details, return nothing internal
            String errorId = "ERR-" + (++errorSeq);
            System.out.println("  [log] " + errorId + " " + ex.getClass().getSimpleName() + ": " + ex.getMessage());
            var p = problem(500, "Internal Server Error", "Something went wrong");
            p.put("errorId", errorId);
            return new Response(500, p);
        });
    }

    Response resolve(Throwable ex) {
        for (Class<?> c = ex.getClass(); c != null; c = c.getSuperclass()) {   // walk up: most specific first
            var h = handlers.get(c);
            if (h != null) return h.apply(ex);
        }
        throw new IllegalStateException("unhandled", ex);
    }

    private static Map<String, Object> problem(int status, String title, String detail) {
        Map<String, Object> p = new LinkedHashMap<>();                         // RFC 9457 style fields
        p.put("type", "about:blank");
        p.put("title", title);
        p.put("status", status);
        p.put("detail", detail);
        return p;
    }
}

public class Main {
    static final Advice ADVICE = new Advice();

    static void dispatch(String call, Supplier<Response> controller) {
        System.out.println(call);
        Response r;
        try {
            r = controller.get();
        } catch (RuntimeException ex) {
            r = ADVICE.resolve(ex);
        }
        System.out.println("  -> " + r.status() + " " + r.body());
    }

    static Response createUser(CreateUserRequest req) {
        List<FieldError> errors = Validator.validate(req);                // what @Valid @RequestBody triggers
        if (!errors.isEmpty()) throw new MethodArgumentNotValidException(errors);
        return new Response(201, Map.of("name", req.name()));
    }

    static Response getOrder(long id) {
        if (id == 42) return new Response(200, Map.of("id", 42L));
        throw new OrderNotFoundException(id);
    }

    public static void main(String[] args) {
        dispatch("POST /users (valid)", () ->
                createUser(new CreateUserRequest("Asha", "asha@mail.com", 29, new Address("Pune", "411001"))));
        dispatch("POST /users (invalid)", () ->
                createUser(new CreateUserRequest(" ", "asha-at-mail", 16, new Address("Pune", ""))));
        dispatch("GET /orders/7", () -> getOrder(7));
        dispatch("POST /orders (stock)", () -> { throw new InsufficientStockException("SKU-9"); });
        dispatch("GET /reports", () -> { throw new IllegalStateException("JDBC connection to db-primary:5432 refused"); });
    }
}
```

```output
POST /users (valid)
  -> 201 {name=Asha}
POST /users (invalid)
  -> 400 {type=about:blank, title=Validation failed, status=400, detail=One or more fields are invalid, errors=[address.pin: must not be blank, age: must be greater than or equal to 18, email: must be a well-formed email address, name: must not be blank]}
GET /orders/7
  -> 404 {type=about:blank, title=Not Found, status=404, detail=Order 7 not found}
POST /orders (stock)
  -> 409 {type=about:blank, title=Conflict, status=409, detail=Not enough stock for SKU-9}
GET /reports
  [log] ERR-1 IllegalStateException: JDBC connection to db-primary:5432 refused
  -> 500 {type=about:blank, title=Internal Server Error, status=500, detail=Something went wrong, errorId=ERR-1}
```

Dhyaan do:

- Invalid request mein **saare** errors ek saath aaye (fail-fast nahi), sorted, aur nested path `address.pin` ke saath. Client ek hi round trip mein form theek kar sakta hai.
- `InsufficientStockException` ka apna handler nahi tha, toh hierarchy mein upar `DomainException` wala mila (409). `OrderNotFoundException` ko apna specific 404 mila.
- 500 wale case mein `db-primary:5432` sirf **log** mein gaya; client ko `errorId` mila jisse support log dhoondh sake.

## Consistent error responses: production checklist

Microservices mein 20 services hain toh 20 error formats nahi hone chahiye. Ek **shared library** (ya platform starter) mein base advice rakho jo sab services use karein:

1. **Ek shape**: `ProblemDetail` + fixed extensions: `code` (machine-readable, stable, jaise `ORDER_STOCK_001`), `traceId`, aur validation ke liye `errors: [{field, message}]`. Client `code` pe logic likhe, `detail` text pe kabhi nahi (text badal sakta hai, translate ho sakta hai).
2. **Status codes sahi**: 400 (input galat), 401 (kaun ho pata nahi), 403 (pata hai, par permission nahi), 404, 409 (state conflict: duplicate, version mismatch, stock), 422 (kuch teams semantically invalid input ke liye; ek rule chuno aur sab jagah wahi), 429 (rate limit), 500 (humari galti), 503 (dependency down, retry karo). **Error kabhi 200 ke andar mat bhejo.**
3. **`traceId` har error mein**: Micrometer Tracing MDC mein `traceId` daalta hai ([spring-14](#/topic/spring-14)); usse response mein daalo. Customer support ticket se seedha logs tak.
4. **Retry hint**: 503/429 pe `Retry-After` header. Client ko pata chale kya retry-safe hai ([hld-21](#/topic/hld-21)).
5. **Security ke errors bhi same shape mein**: `AuthenticationEntryPoint` aur `AccessDeniedHandler` (filter level, advice tak nahi aate) se bhi `ProblemDetail` likho.
6. **`/error` fallback bhi**: jo kuch advice tak na pahunche (filter exceptions), uske liye `ErrorAttributes` customise karo ya `server.error.*` defaults pe bharosa karo, par shape same rakhne ki koshish karo.

## Logging aur internals leak na karna

Error handling ka aadha kaam client ke liye hai, aadha on-call engineer ke liye.

| Error type | Log level | Stack trace? | Client ko kya |
|---|---|---|---|
| Validation / 4xx client errors | `INFO` ya `DEBUG` (ya bilkul nahi; metrics kaafi) | ✗ | Specific field errors |
| Domain conflicts (409) | `INFO`/`WARN` | ✗ | Specific message + code |
| Unexpected 5xx | `ERROR` | ✓, **ek hi baar**, advice mein | Generic message + traceId |
| Downstream failure (503) | `WARN` | Shayad (sirf cause) | "Service temporarily unavailable" |

Rules jo production mein bachate hain:

- **Log once**: service layer pe catch-log-rethrow mat karo; ek hi exception ka stack trace 4 baar log mein (repository, service, controller, advice) noise hai. Advice central jagah hai.
- **4xx pe stack trace mat chhaapo**: har bot ka malformed request ERROR + stack trace bana toh asli errors kho jaate hain, aur alert fatigue.
- **PII aur secrets log mat karo**: request body log karte waqt passwords, card numbers, Aadhaar/PAN, tokens mask karo. Validation error mein `rejectedValue` client ko wapas bhejte waqt bhi dhyaan (password field ki rejected value echo mat karo).
- **Client ko kabhi mat bhejo**: stack traces, SQL/constraint names (`duplicate key value violates unique constraint "uk_users_email"`), class/package names, hostnames/IPs, library versions, `ex.getMessage()` of unexpected exceptions.
- **User enumeration**: login/forgot-password pe "user not found" vs "wrong password" alag mat batao. Doosre user ka resource maanga toh 403 ki jagah 404 dena (resource ka existence chhupaana) bhi common choice hai.
- **Metrics**: Actuator/Micrometer ka `http.server.requests` metric status aur `exception` tag ke saath aata hai ([spring-04](#/topic/spring-04)); 5xx rate pe alert lagao, logs pe grep karke nahi.

## Production traps: "kya hoga?"

**Trap 1: annotations lagaye, validation chal hi nahi rahi.** `spring-boot-starter-validation` dependency missing. Koi error nahi, bas sab pass. Ya `@Valid` `@RequestBody` ke saath lagana bhool gaye.

**Trap 2: nested object ke constraints ignore.** Parent DTO ke field pe `@Valid` nahi laga. Cascade explicit hai.

**Trap 3: `@Email` laga hai par `null` email accept ho gaya.** Zyada tar constraints null ko valid maante hain. `@NotBlank` saath lagao.

**Trap 4: specific handler kabhi nahi chalta.** Ek aur advice (higher precedence) mein `@ExceptionHandler(Exception.class)` hai. Advice order pehle, closest-match baad mein. Catch-all ko lowest precedence pe rakho, ya ek hi advice mein sab rakho.

**Trap 5: service validation pe client ko 500.** `@Validated` service ne `ConstraintViolationException` phenka, aur advice mein uska handler nahi. Default 500. Map karo (ya controller pe validate karo).

**Trap 6: groups use kiye aur baaki constraints gayab.** `@Validated(OnCreate.class)` ne `Default` group skip kar diya. `Default.class` saath do ya group ko `Default` se extend karo.

**Trap 7: JWT filter ka exception advice nahi pakadti.** Filter `DispatcherServlet` se pehle hai. Security ka `AuthenticationEntryPoint` use karo.

**Trap 8: `ex.getMessage()` 500 response mein.** `PSQLException: ERROR: duplicate key value violates unique constraint "uk_users_email" Detail: Key (email)=(a@b.com) already exists.` Client ko schema, constraint name aur doosre user ka email, sab mil gaya. Catch-all hamesha generic message de; `DataIntegrityViolationException` ke liye alag 409 handler banao jo safe message de.

## Quick recap

- Exception `DispatcherServlet` ke andar `HandlerExceptionResolver` chain se guzarta hai: `ExceptionHandlerExceptionResolver` (`@ExceptionHandler`) → `ResponseStatusExceptionResolver` (`@ResponseStatus`, `ResponseStatusException`) → `DefaultHandlerExceptionResolver` (Spring MVC standard exceptions). Koi nahi sambhale toh container → `/error` → `BasicErrorController`.
- `@ExceptionHandler` matching: pehle controller ke local handlers, phir `@ControllerAdvice` beans **order mein** (pehli matching advice jeetti hai), aur ek advice ke andar exception hierarchy ka closest match. Catch-all ko lowest precedence pe rakho.
- `@RestControllerAdvice` = `@ControllerAdvice` + `@ResponseBody`. Scope `basePackages`/`annotations` se limit kar sakte ho. Ye AOP nahi hai.
- `ProblemDetail` (RFC 9457, `application/problem+json`): `type`, `title`, `status`, `detail`, `instance` + extensions. `ErrorResponse` exceptions, `ResponseEntityExceptionHandler` base class, `spring.mvc.problemdetails.enabled`.
- Domain exceptions HTTP-free rakho, advice mein map karo. `ResponseStatusException` controller-only shortcuts ke liye.
- Validation ke liye `spring-boot-starter-validation` chahiye. Zyada tar constraints null ko valid maante hain. `@Valid` cascade ke liye (fields, `List<@Valid T>`), `@Validated` groups aur class-level method validation ke liye.
- Custom constraint: annotation (`message`, `groups`, `payload`) + `ConstraintValidator`; null pe `true`; cross-field ke liye class-level. DB uniqueness validator mein racy hai: DB constraint asli guard.
- `MethodArgumentNotValidException` (`@Valid` body) → 400; `HandlerMethodValidationException` (controller params pe direct constraints, built-in, 6.1+) → 400; `ConstraintViolationException` (`@Validated` AOP proxy) → default 500, map karna padta hai.
- Errors: ek shape, stable `code`, `traceId`, sahi status codes, kabhi 200 mein error nahi. 5xx ka stack trace ek baar advice mein log; client ko generic message. Stack trace, SQL, class names, PII kabhi response mein nahi.

::: card
@q Spring MVC mein exception handle kaise hota hai, andar se?
@a `DispatcherServlet` exception pakad ke `HandlerExceptionResolver` chain ko deta hai: `ExceptionHandlerExceptionResolver` (`@ExceptionHandler`, local + `@ControllerAdvice`), phir `ResponseStatusExceptionResolver` (`@ResponseStatus`, `ResponseStatusException`), phir `DefaultHandlerExceptionResolver` (Spring ke standard exceptions → 4xx). Koi resolve na kare toh exception container tak jaata hai, jo `/error` pe forward karta hai aur Boot ka `BasicErrorController` default JSON deta hai.
:::

::: card
@q `@ControllerAdvice` aur `@RestControllerAdvice` mein kya farak hai?
@a `@RestControllerAdvice` = `@ControllerAdvice` + `@ResponseBody`, toh handler ka return value view name nahi, response body (JSON) banta hai. REST APIs ke liye wahi use karo. Dono global hain: saare controllers (ya `basePackages`/`annotations` se filtered) ke `@ExceptionHandler`, `@InitBinder`, `@ModelAttribute` methods.
:::

::: card
@q Kai `@ExceptionHandler` match karein toh kaunsa chalega?
@a Pehle jis controller ne phenka uske local handlers. Phir `@ControllerAdvice` beans `@Order` ke hisaab se, aur **pehli advice jisme koi bhi matching handler ho** wahi jeetti hai. Ek advice ke andar exception hierarchy ka closest match. Isliye higher-precedence advice mein `Exception.class` handler baaki sab specific handlers ko chhupa deta hai.
:::

::: card
@q `ProblemDetail` kya hai?
@a RFC 9457 (purana RFC 7807) ka standard error body, content type `application/problem+json`: `type` (URI), `title`, `status`, `detail`, `instance` aur custom extensions (`code`, `traceId`, `errors`). Spring 6+ mein `ProblemDetail` class, `ErrorResponse` interface aur `ResponseEntityExceptionHandler` se first-class support; Boot mein `spring.mvc.problemdetails.enabled=true` standard MVC exceptions ke liye isse on karta hai.
:::

::: card
@q `ResponseEntityExceptionHandler` kyun extend karte hain?
@a Ye base advice Spring MVC ke saare standard exceptions (`MethodArgumentNotValidException`, 405, 415, unreadable body...) ko `ProblemDetail` ke saath handle karti hai, aur har ek ka `protected` hook deti hai. Extend karke tum sirf woh override karte ho jo badalna hai (jaise validation errors ko `errors` array mein daalna), aur apne domain handlers usi class mein jodte ho. Ek hi jagah, consistent format.
:::

::: card
@q `@ResponseStatus` / `ResponseStatusException` vs custom exception + advice: production mein kya chunoge?
@a Domain exceptions + advice. `@ResponseStatus` exception class ko HTTP se baandh deta hai, aur `ResponseStatusException` service mein phenka toh service HTTP-aware ho jaati hai, jabki wahi service Kafka consumer se bhi call ho sakti hai. Advice mapping ek jagah rakhti hai aur body (code, traceId) pe poora control deti hai. `ResponseStatusException` chhote controller-only checks ke liye theek hai.
:::

::: card
@q `@Valid` aur `@Validated` mein kya farak hai?
@a `@Valid` Jakarta ka hai: request body validate karta hai aur fields/collections pe lagao toh nested cascade karta hai. `@Validated` Spring ka hai: groups support karta hai, aur class pe lagao toh AOP proxy se method validation (service params/return) on karta hai. Cascade ke liye hamesha `@Valid`, groups/method validation ke liye `@Validated`.
:::

::: card
@q Nested DTO ke constraints check kyun nahi ho rahe?
@a Bean Validation cascade explicit hai: parent ke field pe `@Valid` chahiye (`@Valid AddressRequest address`), aur list ke liye `List<@Valid LineRequest>`. Saath mein `@NotNull` bhi, kyunki null nested object cascade mein skip hota hai. Aur check karo `spring-boot-starter-validation` classpath pe hai.
:::

::: card
@q `@Email String email` pe `null` kyun pass ho jaata hai?
@a Spec ke hisaab se zyada tar constraints (`@Email`, `@Size`, `@Pattern`, `@Min`...) null ko valid maante hain; "required" ek alag concern hai. Required field pe `@NotNull` ya String ke liye `@NotBlank` saath lagao. Custom validators bhi isi convention ko follow karte hain: null pe `true` return.
:::

::: card
@q Validation groups kab use karte hain aur trap kya hai?
@a Same DTO ke create aur update pe alag rules ke liye: `@Null(groups = OnCreate.class) @NotNull(groups = OnUpdate.class) Long id`, aur controller mein `@Validated(OnCreate.class)`. Trap: sirf diya hua group validate hota hai; bina group wale constraints `Default` group mein hain aur skip ho jaate hain, jab tak `Default.class` bhi na do ya group `Default` extend na kare. Complex ho toh alag DTOs behtar.
:::

::: card
@q Custom constraint kaise banate ho?
@a Annotation banao `@Constraint(validatedBy = X.class)` ke saath, aur teen mandatory members `message`, `groups`, `payload`. Phir `ConstraintValidator<Annotation, Type>` implement karo, `isValid` mein null pe `true` (null `@NotNull` ka kaam hai). Cross-field rules (endDate > startDate) ke liye class-level constraint, aur `ConstraintValidatorContext` se error ko specific field pe attach karo.
:::

::: card
@q "Email already exists" check validator mein karna theek hai?
@a Sirf friendly early error ke liye. Ye check-then-act race hai: do requests ek saath check pass karke dono insert kar sakti hain. Asli guarantee DB ka unique constraint hai, aur uska `DataIntegrityViolationException` advice mein 409 + safe message mein map karna padega (constraint name leak kiye bina).
:::

::: card
@q Service methods pe validation kaise lagate ho, aur pitfalls?
@a Class pe `@Validated`, parameters/return pe constraints. Boot ka `MethodValidationPostProcessor` AOP proxy banata hai jo call pe validate karta hai, fail pe `ConstraintViolationException`. Pitfalls: self-invocation validation skip karta hai, constraints interface pe rakho (implementation tighten nahi kar sakti), aur `ConstraintViolationException` default 500 deta hai, toh agar client input hai toh advice mein 400 map karo.
:::

::: card
@q `MethodArgumentNotValidException`, `HandlerMethodValidationException` aur `ConstraintViolationException` mein farak?
@a `MethodArgumentNotValidException`: `@Valid @RequestBody` object fail, 400. `HandlerMethodValidationException`: Framework 6.1+ ki built-in controller method validation, jab parameters pe seedhe constraints hon (`@RequestParam @Min(1)`), 400. `ConstraintViolationException`: `@Validated` AOP proxy wali method validation (services, ya class-level `@Validated` controller), default 500. Controller pe class-level `@Validated` laga ho toh built-in nahi, AOP wali chalti hai.
:::

::: card
@q `@ConfigurationProperties` pe `@Validated` kyun lagate hain?
@a Taaki galat ya missing config (khaali URL, negative timeout, pool size 0) app **startup pe hi** fail kare, clear error ke saath, na ki production mein pehli request pe. Fail-fast config ek cheap reliability win hai.
:::

::: card
@q Error response mein kya kabhi nahi bhejna chahiye?
@a Stack traces, SQL aur constraint names, internal class/package names (Jackson ke parse errors mein aate hain), hostnames/IPs, library versions, aur unexpected exceptions ka `getMessage()`. Password jaise fields ki rejected value bhi echo nahi. Inki jagah generic message + `traceId`; details sirf logs mein. `server.error.include-stacktrace` production mein `never`.
:::

::: card
@q Errors ko log kaise karna chahiye?
@a 4xx client errors INFO/DEBUG pe bina stack trace (ya sirf metrics), domain conflicts INFO/WARN, unexpected 5xx ERROR pe stack trace ke saath **ek hi baar**, central advice mein. Catch-log-rethrow har layer pe nahi. Har log mein traceId, aur PII/secrets mask. Alerts 5xx rate metric pe, log grep pe nahi.
:::

::: card
@q Microservices mein consistent error format kaise maintain karte ho?
@a Shared library/starter mein base `@RestControllerAdvice` (`ResponseEntityExceptionHandler` extend karke) jo `ProblemDetail` + fixed extensions de: stable machine-readable `code`, `traceId`, validation ke liye `errors[]`. Security ke `AuthenticationEntryPoint`/`AccessDeniedHandler` bhi same shape likhein. Clients `code` pe logic likhein, `detail` text pe nahi. Status codes ke rules documented, aur error kabhi 200 mein nahi.
:::

::: quiz
@q Advice A (`@Order(1)`) mein sirf `@ExceptionHandler(Exception.class)` hai. Advice B (`@Order(2)`) mein `@ExceptionHandler(OrderNotFoundException.class)` hai. Controller `OrderNotFoundException` phenkta hai. Kaunsa handler chalega?
@options
- B ka, kyunki woh zyada specific hai
- A ka, kyunki advices order mein check hoti hain aur A mein matching handler hai
- Dono chalenge
- Koi nahi, ambiguity error
@answer 2
@explain Closest-match sirf ek advice ke andar lagta hai. Advices order mein try hoti hain, aur pehli advice jisme koi bhi matching handler ho (yahan `Exception.class`) jeet jaati hai. Catch-all ko lowest precedence pe rakho.
:::

::: quiz
@q `CreateUserRequest` mein field `AddressRequest address;` hai (koi annotation nahi), aur `AddressRequest.city` pe `@NotBlank`. Controller mein `@Valid @RequestBody CreateUserRequest`. Client `address.city = ""` bhejta hai. Kya hoga?
@options
- 400, `address.city` must not be blank
- Request pass ho jaayegi, nested constraints check nahi honge
- 500, `ConstraintViolationException`
- Startup pe error
@answer 2
@explain Cascade explicit hai: parent field pe `@Valid` lage bina nested object ke constraints validate nahi hote.
:::

::: quiz
@q `@Service @Validated class PaymentService` ka method `pay(@Positive BigDecimal amount)` negative amount ke saath call hua, aur advice mein koi matching handler nahi. Client ko kya milega?
@options
- 400 Bad Request
- 422 Unprocessable Entity
- 500, kyunki `ConstraintViolationException` ki koi default 4xx mapping nahi
- 200, validation sirf controllers pe chalti hai
@answer 3
@explain AOP-based method validation `ConstraintViolationException` phenkta hai, jise koi standard resolver 4xx nahi banata, toh default 500. Advice mein map karna padta hai.
:::

::: quiz
@q Framework 6.1+ mein, controller class pe `@Validated` NAHI hai, aur method `list(@RequestParam @Max(100) int size)` hai. `size=500` bheja. Kaunsa exception aayega?
@options
- `MethodArgumentNotValidException`
- `HandlerMethodValidationException`
- `ConstraintViolationException`
- `MethodArgumentTypeMismatchException`
@answer 2
@explain Parameter pe seedhe constraint hai aur class-level `@Validated` nahi, toh Spring MVC ki built-in method validation chalti hai, jo `HandlerMethodValidationException` (400) deti hai.
:::

::: quiz
@q JSON body mein `"status": "SHIPPPED"` (typo) bheja, enum mein aisa value nahi. Sabse sahi production response?
@options
- 500 with Jackson ka poora message
- 400 with generic "malformed body / invalid value for field status", raw message sirf log mein
- 200, unknown value null ban jaayega
- 404
@answer 2
@explain Ye `HttpMessageNotReadableException` hai: client error, toh 400. Jackson ka raw message internal class/package names leak karta hai, isliye client ko safe message aur details sirf logs mein.
:::

::: quiz
@q `@Validated(OnCreate.class) @RequestBody ProductRequest req` likha. `name` pe sirf `@NotBlank` hai (koi group nahi). Khaali `name` bheja toh?
@options
- 400, `name` must not be blank
- Pass ho jaayega, kyunki `name` ka constraint `Default` group mein hai aur sirf `OnCreate` validate hua
- Startup error
- 500
@answer 2
@explain Groups diye toh sirf wahi groups validate hote hain. Bina group wale constraints `Default` mein hain; `Default.class` bhi pass karo ya `OnCreate extends Default` banao.
:::

::: quiz
@q Kaunsa statement Bean Validation constraints ke baare mein sahi hai?
@options
- `@Email` null ko invalid maanta hai
- `@Size(min = 1)` null ko invalid maanta hai
- Zyada tar constraints null ko valid maante hain; required ke liye `@NotNull`/`@NotBlank` chahiye
- `@NotEmpty` whitespace-only string ko reject karta hai
@answer 3
@explain Null ko valid maanna spec ka convention hai. `@NotEmpty` sirf empty check karta hai; whitespace-only `"  "` reject karne ke liye `@NotBlank` chahiye.
:::

::: quiz
@q Agar koi bhi `HandlerExceptionResolver` exception resolve nahi karta, toh Spring Boot app mein kya hota hai?
@options
- App crash ho jaata hai
- Exception container tak jaata hai, jo `/error` pe forward karta hai aur `BasicErrorController` default error body deta hai
- Client ko khaali 200 milta hai
- `@ControllerAdvice` dobara try hoti hai
@answer 2
@explain Unresolved exception servlet container tak pahunchta hai; Boot ne `/error` error page register kiya hota hai, jahan `BasicErrorController` `ErrorAttributes` se JSON (ya whitelabel page) banata hai. Message aur stack trace default se hidden.
:::

::: quiz
@q Unexpected 500 errors ke liye sabse achhi practice kaunsi hai?
@options
- `ex.getMessage()` client ko bhejo taaki woh debug kar sake
- Har layer pe catch karke stack trace log karo, phir rethrow
- Central advice mein stack trace ek baar log karo, client ko generic message + traceId do
- `server.error.include-stacktrace=always` rakho
@answer 3
@explain Details logs mein, ek baar, central jagah. Client ko sirf generic message aur traceId, jisse support logs tak pahunch sake. Message/stack trace bhejna internals leak karta hai, aur har layer pe logging noise.
:::
