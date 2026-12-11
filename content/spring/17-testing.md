# Testing: JUnit 5, Mockito, Testcontainers

Har Spring developer test likhta hai, par interview mein sawaal "test likhte ho?" nahi hota. Sawaal hota hai: "tumhara 2,000 tests ka suite 25 minute kyun leta hai?", "`@SpringBootTest` aur `@WebMvcTest` mein kab kya?", "mock aur fake mein kya farak hai?", "H2 pe test pass, PostgreSQL pe production fail, kyun?", "`@Transactional` test ne bug kaise chhupa diya?". Is chapter mein pehle ek 40-line ka homemade JUnit banayenge taaki pata chale test runner aur test doubles andar se kya hain, phir JUnit Jupiter, Mockito, Spring ke slice tests, `@MockitoBean`, MockMvc/`MockMvcTester`/`RestTestClient`, Testcontainers + `@ServiceConnection`, **context caching** (fast suite ka asli raaz), aur transactions/Kafka/async testing ke traps.

## Test pyramid: Spring app ke liye

| Layer | Kya | Spring context? | Speed (approx) | Kya pakadta hai |
|---|---|---|---|---|
| Unit | Ek class, dependencies mock/fake | Nahi | ~1-10 ms | Business logic, edge cases |
| Slice | Ek layer: web, JPA, JSON, REST client | Partial (sirf us layer ke beans) | ~1-5 s pehli baar, phir cached | Mappings, validation, JSON shape, queries |
| Integration | Poori app + asli DB/Kafka (Testcontainers) | Full | ~5-20 s pehli baar, phir cached | Wiring, transactions, SQL dialect, config |
| End-to-end / contract | Deployed services | - | Minutes | Cross-service contracts |

Shape pyramid jaisa hona chahiye: bahut saare unit tests, kaafi slice tests, kuch dozen integration tests, aur gine-chune e2e. Ulta pyramid (sab `@SpringBootTest`) slow aur flaky suite deta hai. Par "sab unit tests, koi integration nahi" bhi galat hai: Spring apps ke zyada bugs wiring, SQL, transactions aur serialization mein hote hain, jo mocks kabhi nahi pakadte.

::: tip
Constructor injection testing ka sabse bada dost hai: `new OrderService(fakeRepo, mockPayments)` likho aur test shuru, Spring ki zaroorat hi nahi. Field injection (`@Autowired private Repo repo;`) wali class ko bina Spring/reflection ke test karna mushkil hai.
:::

## Andar se: ek 40-line JUnit aur test doubles

JUnit jaadu nahi hai: annotations dhoondho, har test ke liye **nayi instance** banao, `@BeforeEach` chalao, test method invoke karo, `AssertionError` = fail, baaki exception = error. Neeche wahi, plain Java mein, saath mein do tarah ke test doubles: ek **fake** (`InMemoryUserRepository`, ek chalta-phirta simple implementation) aur ek hand-written **mock** (`MockEmailSender`, jo calls record karta hai aur fail karne ko bola ja sakta hai).

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

// ---------- a 40-line "JUnit" ----------
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface Test {}
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface BeforeEach {}

final class Assert {
    static void equal(Object expected, Object actual) {
        if (!Objects.equals(expected, actual))
            throw new AssertionError("expected <" + expected + "> but was <" + actual + ">");
    }
    static <T extends Throwable> T assertThrows(Class<T> type, Runnable code) {
        try { code.run(); }
        catch (Throwable t) {
            if (type.isInstance(t)) return type.cast(t);
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t.getClass().getSimpleName());
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}

final class Runner {
    static void run(Class<?> testClass) throws Exception {
        List<Method> tests = new ArrayList<>();
        Method before = null;
        for (Method m : testClass.getDeclaredMethods()) {
            if (m.isAnnotationPresent(Test.class)) tests.add(m);
            if (m.isAnnotationPresent(BeforeEach.class)) before = m;
        }
        tests.sort(Comparator.comparing(Method::getName));   // reflection order is unspecified
        int passed = 0;
        for (Method t : tests) {
            Object instance = testClass.getDeclaredConstructor().newInstance();   // fresh instance per test
            try {
                if (before != null) before.invoke(instance);
                t.invoke(instance);
                passed++;
                System.out.println("PASS  " + t.getName());
            } catch (InvocationTargetException e) {
                Throwable cause = e.getCause();
                String kind = cause instanceof AssertionError ? "FAIL " : "ERROR";
                System.out.println(kind + " " + t.getName() + ": " + cause.getMessage());
            }
        }
        System.out.println(tests.size() + " tests, " + passed + " passed, " + (tests.size() - passed) + " failed");
    }
}

// ---------- production code ----------
interface UserRepository {
    boolean existsByEmail(String email);
    void save(String email);
    int count();
}

interface EmailSender {
    void send(String to, String template);
}

class SignupService {
    private final UserRepository users;
    private final EmailSender email;

    SignupService(UserRepository users, EmailSender email) {   // constructor injection = easy to test
        this.users = users;
        this.email = email;
    }

    void signup(String address) {
        if (users.existsByEmail(address)) throw new IllegalStateException("email already registered");
        users.save(address);
        try {
            email.send(address, "welcome");
        } catch (RuntimeException e) {
            // the user is saved; the email will be retried by a job (not shown)
        }
    }
}

// ---------- test doubles ----------
// FAKE: a working, simplified implementation (state lives inside it)
class InMemoryUserRepository implements UserRepository {
    private final Set<String> emails = new TreeSet<>();
    public boolean existsByEmail(String e) { return emails.contains(e); }
    public void save(String e) { emails.add(e); }
    public int count() { return emails.size(); }
}

// MOCK (hand-rolled): records calls and can be told to fail
class MockEmailSender implements EmailSender {
    final List<String> calls = new ArrayList<>();
    RuntimeException toThrow;
    public void send(String to, String template) {
        calls.add(to + ":" + template);
        if (toThrow != null) throw toThrow;
    }
}

// ---------- the test class ----------
class SignupServiceTest {
    InMemoryUserRepository repo;
    MockEmailSender email;
    SignupService service;

    @BeforeEach void setUp() {
        repo = new InMemoryUserRepository();
        email = new MockEmailSender();
        service = new SignupService(repo, email);
    }

    @Test void savesNewUser() {                       // state verification (fake)
        service.signup("a@x.com");
        Assert.equal(1, repo.count());
    }

    @Test void sendsWelcomeEmailOnce() {              // interaction verification (mock)
        service.signup("a@x.com");
        Assert.equal(List.of("a@x.com:welcome"), email.calls);
    }

    @Test void rejectsDuplicateEmail() {
        service.signup("a@x.com");
        var ex = Assert.assertThrows(IllegalStateException.class, () -> service.signup("a@x.com"));
        Assert.equal("email already registered", ex.getMessage());
        Assert.equal(1, email.calls.size());          // no second email
    }

    @Test void keepsUserWhenEmailFails() {            // stubbing a failure
        email.toThrow = new RuntimeException("SMTP down");
        service.signup("b@x.com");
        Assert.equal(1, repo.count());
    }

    @Test void wrongExpectationOnPurpose() {          // shows what a failure report looks like
        service.signup("c@x.com");
        Assert.equal(2, repo.count());
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        Runner.run(SignupServiceTest.class);
    }
}
```

```output
PASS  keepsUserWhenEmailFails
PASS  rejectsDuplicateEmail
PASS  savesNewUser
PASS  sendsWelcomeEmailOnce
FAIL  wrongExpectationOnPurpose: expected <2> but was <1>
5 tests, 4 passed, 1 failed
```

Isse teen cheezein samajh aati hain jo asli JUnit pe bhi lagti hain:

- **Har test nayi instance pe chalta hai** (JUnit ka default `Lifecycle.PER_METHOD`). Isliye fields mein rakha state ek test se doosre mein leak nahi hota. Static fields pe ye guarantee nahi.
- **Order guaranteed nahi**: reflection ka method order unspecified hai, JUnit ka default order "deterministic par intentionally non-obvious" hai. Tests ek doosre pe depend karein (pehle `create`, phir `update`) toh kabhi bhi toot sakte hain.
- **Fake vs mock**: fake se **state** check karte ho ("repo mein 1 user hai"), mock se **interaction** ("send ek baar, in arguments ke saath call hua"). Dono ki jagah alag hai (neeche table).

## JUnit Jupiter essentials

### Lifecycle

```java nocheck
import org.junit.jupiter.api.*;

class LifecycleDemoTest {

    @BeforeAll static void startOnce() { }      // once per class; static unless PER_CLASS lifecycle
    @BeforeEach void setUp() { }                // before every test
    @Test void first() { }
    @Test void second() { }
    @AfterEach void tearDown() { }              // after every test, even if it failed
    @AfterAll static void stopOnce() { }
}
```

`@TestInstance(TestInstance.Lifecycle.PER_CLASS)` lagao toh poori class ke liye ek instance banta hai, aur `@BeforeAll` non-static ho sakta hai. Bhaari setup share karne ke liye kaam ka hai, par phir tests ke beech state leak ka risk tumhara.

### Assertions

```java nocheck
import static org.junit.jupiter.api.Assertions.*;
import static org.assertj.core.api.Assertions.assertThat;

@Test
void assertionsTour() {
    Order o = service.place(cmd);

    assertEquals(OrderStatus.PLACED, o.status());
    assertAll("order",                                   // reports ALL failures, not just the first
            () -> assertEquals(2, o.items().size()),
            () -> assertNotNull(o.id()),
            () -> assertTrue(o.total().signum() > 0));

    var ex = assertThrows(InsufficientStockException.class, () -> service.place(hugeCmd));
    assertEquals("sku-9", ex.sku());                     // assertThrows returns the exception

    assertTimeout(Duration.ofMillis(200), () -> service.quote(cmd));

    // AssertJ: fluent, better messages; Boot's test starter includes it
    assertThat(o.items()).extracting(Item::sku).containsExactly("sku-1", "sku-2");
}
```

`assertThrows` ka return value use karo aur message/fields check karo. Sirf type check karna weak test hai: galat jagah se aaya same type ka exception bhi pass ho jaayega.

### Parameterized tests

```java nocheck
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;

@ParameterizedTest(name = "{0} is valid = {1}")
@CsvSource({
        "ABCDE1234F, true",
        "abcde1234f, false",
        "ABCDE1234,  false"
})
void panValidation(String pan, boolean expected) {
    assertEquals(expected, PanValidator.isValid(pan));
}

@ParameterizedTest
@NullAndEmptySource
@ValueSource(strings = { " ", "\t" })
void blankNamesRejected(String name) {
    assertThrows(IllegalArgumentException.class, () -> new Customer(name));
}

@ParameterizedTest
@MethodSource("discountCases")                            // static method returning Stream<Arguments>
void discounts(Tier tier, int cartValue, int expected) {
    assertEquals(expected, pricing.discount(tier, cartValue));
}

static Stream<Arguments> discountCases() {
    return Stream.of(
            Arguments.of(Tier.GOLD, 1000, 100),
            Arguments.of(Tier.SILVER, 1000, 50),
            Arguments.of(Tier.NONE, 1000, 0));
}
```

`@EnumSource(OrderStatus.class)` har enum value pe chalata hai: naya enum constant add hua aur kisi `switch` ne handle nahi kiya toh test pakad leta hai.

### `@Nested`, `@DisplayName`, tags

```java nocheck
@DisplayName("Cart")
class CartTest {

    Cart cart = new Cart();

    @Nested
    @DisplayName("when empty")
    class WhenEmpty {
        @Test void totalIsZero() { assertEquals(0, cart.total()); }
        @Test void checkoutFails() { assertThrows(IllegalStateException.class, cart::checkout); }
    }

    @Nested
    @DisplayName("after adding an item")
    class AfterAdding {
        @BeforeEach void add() { cart.add("sku-1", 2, 500); }
        @Test void totalIncludesItem() { assertEquals(1000, cart.total()); }
    }
}
```

`@Nested` class non-static inner class hoti hai; outer ke `@BeforeEach` pehle chalte hain. Report ek readable spec ban jaati hai ("Cart > when empty > checkoutFails"). `@Tag("slow")` se build mein filter kar sakte ho (PR pe fast tests, nightly pe slow). `@TempDir Path dir` har test ko ek temp folder deta hai.

### Extension model

JUnit 4 ke runners/rules ki jagah Jupiter mein **extensions** hain: `@ExtendWith(X.class)`. `SpringExtension` (Spring context inject karta hai; `@SpringBootTest` aur saare slices isko khud lagate hain) aur `MockitoExtension` (`@Mock`, `@InjectMocks`, strict stubs) dono extensions hi hain.

::: note
JUnit 6 2025 mein aaya: Java 17 baseline, Platform/Jupiter ke versions ek kar diye gaye, JSpecify nullness annotations, aur purane deprecated APIs hataye gaye. Jupiter ka programming model (`org.junit.jupiter.api.*`, `@Test`, `@ParameterizedTest`) wahi hai, isliye is chapter ka code dono pe same hai. Spring Boot 4 / Framework 7 JUnit 6 line ke saath aate hain; JUnit 4 (`SpringRunner`) support deprecated hai, toh purane tests migrate karo. Exact versions apne Boot BOM mein dekho.
:::

## Mockito

### Mock, stub, spy, fake: farak

| Double | Kya hai | Kab |
|---|---|---|
| **Stub** | Fixed answers deta hai (`when(repo.find(1)).thenReturn(...)`) | Dependency ka output control karna |
| **Mock** | Stub + calls record karta hai, baad mein `verify` | Side effect check karna: email gaya? event publish hua? |
| **Spy** | Asli object, kuch methods override | Legacy code; aam taur pe design smell |
| **Fake** | Chalta-phirta simple implementation (in-memory repo) | Jab behaviour realistic chahiye aur bahut stubbing ho rahi ho |

Mockito ka `mock()` stub aur mock dono ka kaam karta hai.

### Stubbing aur verify

```java nocheck
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@ExtendWith(MockitoExtension.class)
class PaymentServiceTest {

    @Mock GatewayClient gateway;
    @Mock LedgerRepository ledger;
    @InjectMocks PaymentService service;          // constructor injection with the mocks above

    @Test
    void chargesAndRecordsLedgerEntry() {
        when(gateway.charge(eq("card-1"), any(Money.class))).thenReturn(new ChargeResult("txn-9", true));

        service.pay("order-1", "card-1", Money.inr(500));

        verify(gateway).charge("card-1", Money.inr(500));       // called exactly once (default times(1))
        verify(ledger).save(argThat(e -> e.txnId().equals("txn-9")));
        verifyNoMoreInteractions(gateway);
    }

    @Test
    void gatewayTimeoutIsWrapped() {
        when(gateway.charge(any(), any())).thenThrow(new GatewayTimeoutException());
        assertThrows(PaymentPendingException.class, () -> service.pay("order-1", "card-1", Money.inr(500)));
        verify(ledger, never()).save(any());
    }
}
```

Rules jo log bhoolte hain:

- **Matchers all-or-nothing**: ek argument pe matcher (`any()`) lagaya toh baaki sab pe bhi lagao (`eq("card-1")`), warna `InvalidUseOfMatchersException`.
- `void` methods ke liye `doThrow(...).when(mock).method(...)`. Spies ke liye `doReturn(x).when(spy).method()`, kyunki `when(spy.method())` asli method **chala deta hai**.
- `thenReturn(a, b, c)` consecutive calls pe alag answers deta hai (retry logic test karne ke liye badhiya). `thenAnswer(inv -> ...)` arguments se compute karta hai.
- `verifyNoMoreInteractions` har test mein mat lagao: test brittle ho jaate hain (koi harmless naya call add hua toh 50 tests laal). Sirf jahan "aur kuch nahi hona chahiye" business rule ho.

### `ArgumentCaptor`

Jab mock ko pass hua object andar se check karna ho:

```java nocheck
@Captor ArgumentCaptor<OrderPlacedEvent> eventCaptor;

@Test
void publishesEventWithTotals() {
    service.place(cmd);

    verify(publisher).publish(eventCaptor.capture());
    OrderPlacedEvent e = eventCaptor.getValue();
    assertThat(e.total()).isEqualTo(Money.inr(1500));
    assertThat(e.items()).hasSize(2);
}
```

Captor sirf `verify` ke saath use karo, `when` mein nahi (stubbing ke liye matcher sahi hai).

### Strict stubs

`MockitoExtension` default strictness `STRICT_STUBS` hai:

- Test mein koi stub laga jo kabhi use nahi hua → test fail with `UnnecessaryStubbingException`. Ye dead setup code pakadta hai (copy-paste se aaya stub jo kuch test nahi kar raha).
- Stub `find(1)` ke liye tha par code ne `find(2)` call kiya → `PotentialStubbingProblem` (warna silently `null` milta aur test kahin aur confusing tareeke se fail hota).
- Genuinely optional stub ho (shared `@BeforeEach` mein) toh `lenient().when(...)`.

### Mockito ki limits aur achhi aadatein

- Mockito 5 se default mock maker **inline** hai: `final` classes/methods bhi mock ho jaate hain, aur `mockStatic(Clock.class)` try-with-resources mein. Par static mock karna aam taur pe design smell hai; `Clock` ko inject karo.
- Naye JDKs (21+) runtime pe agent dynamically load karne pe warning dete hain, aur aage ye default se band ho sakta hai. Mockito ki recommendation hai ki build mein Mockito ko `-javaagent` ke roop mein configure karo. Apne Boot/Mockito version ke docs dekho.
- **"Don't mock what you don't own"**: `RestTemplate`, `JdbcTemplate`, Kafka client ko mock karke test likhoge toh tum apni *assumption* test kar rahe ho ki library kaise behave karti hai. Apna thin adapter banao aur use mock karo, aur adapter ka integration test asli cheez (WireMock, Testcontainers) ke saath likho.
- Value objects, DTOs, records ko mock mat karo, bas `new` karo.
- Mock ka over-use: test production code ki line-by-line copy ban jaata hai (har call `verify`). Refactor karte hi toot jaata hai bina behaviour badle. Output/state check karo jahan ho sake.

## Spring tests: `@SpringBootTest` vs slices

`@SpringBootTest` poori application context load karta hai. Slices sirf ek layer ke beans aur auto-configs load karte hain, baaki ko filter kar dete hain.

| Annotation | Kya load hota hai | Kya nahi | Typical use |
|---|---|---|---|
| `@WebMvcTest(UserController.class)` | Controller, `@ControllerAdvice`, filters, converters, validation, Security filter chain, `MockMvc` | `@Service`, `@Repository`, DB | Status codes, JSON, validation, auth rules |
| `@DataJpaTest` | Entities, repositories, `EntityManager`, `DataSource`, Flyway/Liquibase | Web, services | Queries, mappings, constraints |
| `@JsonTest` | Jackson config, `JacksonTester` | Baaki sab | DTO serialization shape, date formats |
| `@RestClientTest(Client.class)` | `RestClient`/`RestTemplate` builder + mock server | Baaki sab | HTTP client mapping, error handling |
| `@WebFluxTest` | WebFlux controllers + `WebTestClient` | Services | Reactive endpoints |
| `@JdbcTest`, `@DataRedisTest`, `@DataMongoTest`... | Us store ka slice | | |
| `@SpringBootTest` | Sab | - | Wiring, end-to-end flows, transactions |

::: note
Boot 4 ki modularization test side pe bhi aayi hai: test slices apne-apne technology modules mein chale gaye hain, unke packages badle hain, aur har technology ka alag test starter ho sakta hai. Upgrade pe `@WebMvcTest` / `@DataJpaTest` ke imports aur test dependencies fix karne pad sakte hain. Annotations ka kaam wahi hai.
:::

### `@WebMvcTest` + `MockMvc` + `@MockitoBean`

```java nocheck
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;   // package moved in Boot 4
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(UserController.class)
class UserControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean UserService users;                     // replaces/creates the bean in the test context

    @Test
    void returnsUser() throws Exception {
        when(users.find(7L)).thenReturn(new UserDto(7L, "Asha"));

        mvc.perform(get("/users/7").accept(MediaType.APPLICATION_JSON))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.name").value("Asha"));
    }

    @Test
    void rejectsInvalidBody() throws Exception {
        mvc.perform(post("/users").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"\"}"))
           .andExpect(status().isBadRequest());
        verifyNoInteractions(users);                    // validation stopped it before the service
    }
}
```

`MockMvc` asli HTTP server nahi chalata: `DispatcherServlet` ko mock request/response ke saath seedha call karta hai. Fast hai, aur filters, advice, validation, message converters sab real chalte hain.

### `MockMvcTester`: AssertJ style

Framework 6.2 ne `MockMvcTester` diya, jo AssertJ assertions ke saath aata hai aur checked `Exception` nahi phenkta. Boot ise auto-configure karta hai jab AssertJ classpath pe ho:

```java nocheck
@Autowired MockMvcTester mvc;

@Test
void returnsUserFluent() {
    when(users.find(7L)).thenReturn(new UserDto(7L, "Asha"));

    assertThat(mvc.get().uri("/users/7"))
            .hasStatusOk()
            .bodyJson().extractingPath("$.name").isEqualTo("Asha");
}
```

### `@MockitoBean`: `@MockBean` ki jagah

Spring Framework 6.2 ne bean overriding ka apna mechanism diya: `@MockitoBean` aur `@MockitoSpyBean` (package `org.springframework.test.context.bean.override.mockito`), plus `@TestBean` (ek static factory method se bean replace). Boot ka `@MockBean`/`@SpyBean` 3.4 mein deprecate hua aur **Boot 4 mein hata diya gaya**. Migration mostly naam badalna hai.

Ek important side effect: mock beans **context cache key ka hissa** hain. Test class A `@MockitoBean UserService` rakhe aur B `@MockitoBean OrderService`, toh dono ke liye alag contexts banenge. Neeche context caching mein iska ilaaj hai.

### `@DataJpaTest`

```java nocheck
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)  // keep the real (container) DB
@Import(TestcontainersConfiguration.class)
class OrderRepositoryTest {

    @Autowired OrderRepository orders;
    @Autowired TestEntityManager em;

    @Test
    void findsOpenOrdersWithItemsInOneQuery() {
        em.persist(new Order("o-1", OrderStatus.OPEN, List.of(new Item("sku-1", 2))));
        em.flush();
        em.clear();                                   // drop the 1st-level cache: force a real SELECT

        List<Order> open = orders.findOpenWithItems();

        assertThat(open).hasSize(1);
        assertThat(open.get(0).getItems()).hasSize(1);
    }
}
```

Defaults yaad rakho: har test ek transaction mein chalta hai jo end pe **rollback** hota hai (data clean), aur by default DataSource ko embedded DB se replace karne ki koshish hoti hai. Asli DB (Testcontainers) chahiye toh `replace = NONE` likho (kuch naye Boot versions service connections detect kar lete hain, par explicit likhna safe hai). `em.flush(); em.clear();` ka kaam transactions wale section mein samjhte hain.

### `@JsonTest`

```java nocheck
@JsonTest
class OrderDtoJsonTest {

    @Autowired JacksonTester<OrderDto> json;

    @Test
    void serializesMoneyAndDates() throws Exception {
        var dto = new OrderDto("o-1", new BigDecimal("1499.00"), LocalDate.of(2026, 1, 15));
        assertThat(json.write(dto)).extractingJsonPathStringValue("$.placedOn").isEqualTo("2026-01-15");
        assertThat(json.write(dto)).extractingJsonPathNumberValue("$.total").isEqualTo(1499.00);
    }
}
```

API contract (field names, date format, null handling) ka sasta guard. Jackson upgrade (jaise Boot 4 mein Jackson 3) ke waqt yahi tests batate hain ki JSON shape badla ya nahi.

### `@SpringBootTest` aur HTTP clients

```java nocheck
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class CheckoutFlowIT {

    @LocalServerPort int port;

    @Test
    void placesOrderEndToEnd() {
        RestTestClient client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();

        client.post().uri("/orders")
              .contentType(MediaType.APPLICATION_JSON)
              .body(new PlaceOrder("sku-1", 2))
              .exchange()
              .expectStatus().isCreated()
              .expectBody(OrderDto.class)
              .value(o -> assertThat(o.status()).isEqualTo("PLACED"));
    }
}
```

| `webEnvironment` | Matlab |
|---|---|
| `MOCK` (default) | Mock servlet environment, server nahi; `MockMvc` / `MockMvcTester` use karo |
| `RANDOM_PORT` | Asli embedded server random port pe; real HTTP |
| `DEFINED_PORT` | `server.port` pe (parallel builds mein port clash) |
| `NONE` | Web environment hi nahi (batch jobs, consumers) |

`RestTestClient` Framework 7 ka naya client hai: `WebTestClient` jaisa fluent assertion API, par `RestClient` ke upar, toh WebFlux dependency nahi chahiye. Ise controller, `MockMvc`, application context ya live server se bind kar sakte ho. Boot 4 ise auto-configure bhi karta hai (annotation ka exact naam apne version ke docs mein dekho). Purana `TestRestTemplate` ab bhi milta hai, par naye tests ke liye `RestTestClient` ya `MockMvcTester` prefer karo.

## Testcontainers + `@ServiceConnection`

H2 pe test karna aur PostgreSQL pe chalana ek jhooth hai: `ON CONFLICT`, JSONB, window functions, `SELECT ... FOR UPDATE SKIP LOCKED`, case sensitivity, sequence behaviour, isolation levels, sab alag hain. Testcontainers Docker mein **asli** PostgreSQL/Kafka/Redis chalata hai.

Boot 3.1+ ka `@ServiceConnection` container ka URL, port aur credentials khud Spring properties mein wire kar deta hai (pehle `@DynamicPropertySource` se haath se karna padta tha).

```java nocheck
@TestConfiguration(proxyBeanMethods = false)
class TestcontainersConfiguration {

    @Bean
    @ServiceConnection                                   // sets spring.datasource.url/username/password
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer("postgres:17-alpine");
    }

    @Bean
    @ServiceConnection                                   // sets spring.kafka.bootstrap-servers
    KafkaContainer kafka() {
        return new KafkaContainer("apache/kafka:4.1.0");
    }
}
```

::: note
Testcontainers 2.x mein modules ke artifacts aur packages reorganize hue hain (jaise PostgreSQL container ab apne module package mein hai, aur kuch classes ka generic self-type hata). 1.x mein yahi class `org.testcontainers.containers.PostgreSQLContainer<?>` thi. Imports apne version se lo; `@ServiceConnection` ka usage same hai.
:::

Container ko bean banane ka fayda: Spring uska lifecycle manage karta hai, aur **jo bhi test class ye configuration import kare, cached context ke saath container bhi share hota hai**. Alternative `@Testcontainers` + `@Container static` field hai, jo class ke liye container chalata hai.

```java nocheck
@SpringBootTest
@Testcontainers
class InventoryIT {
    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");   // static = one per class
}
```

Bonus: same configuration dev time pe bhi kaam aata hai. Test sources mein ek `TestApplication` likho: `SpringApplication.from(Application::main).with(TestcontainersConfiguration.class).run(args)`. Local pe app chalao aur DB/Kafka apne aap containers mein, koi docker-compose nahi.

Speed tips:

- Containers ko **share** karo (bean-style config ya ek base class/static singleton). Har test class pe naya PostgreSQL = har class pe ~2-5 s (approx).
- Image tag **pin** karo aur production ke major version se match karo. `latest` kabhi nahi.
- Data cleanup: test ke andar unique ids use karo, ya har test se pehle `TRUNCATE`, ya `@Transactional` rollback (uske traps neeche).
- Local dev pe Testcontainers ka reuse feature (`withReuse(true)` + config) containers ko runs ke beech zinda rakhta hai. CI pe use mat karo.

## Context caching: fast suite ka asli raaz

Spring TestContext framework har unique test configuration ke liye ek `ApplicationContext` banata hai aur use **static cache** mein rakhta hai. Agli test class ka config same hai toh wahi context reuse hota hai: startup ka 10 s sirf ek baar. Cache key mein ye sab aata hai:

| Cache key mein | Example jo naya context banata hai |
|---|---|
| Configuration classes / `@Import` | Ek class `@Import(A.class)`, doosri `@Import(B.class)` |
| Active profiles | `@ActiveProfiles("test")` vs `@ActiveProfiles("test", "kafka")` |
| Property sources | `@TestPropertySource(properties = "x=1")` vs `"x=2"`, alag `@SpringBootTest(properties=...)` |
| Bean overrides | `@MockitoBean UserService` vs `@MockitoBean OrderService` |
| Context customizers | `@DynamicPropertySource`, alag `webEnvironment` |
| Slice type | `@WebMvcTest(A.class)` vs `@WebMvcTest(B.class)` |

Aur `@DirtiesContext` cache se context ko **nikaal deta hai**; agla test phir se 10 s ka startup.

Ek suite jahan har integration test class thodi alag hai (alag mocks, alag properties) woh 40 contexts banata hai: 40 × 10 s = ~7 minute sirf startup mein, aur har context apna connection pool, Kafka consumers aur containers pakad ke rakhta hai. Default cache size 32 hai (`spring.test.context.cache.maxSize`); usse zyada pe LRU eviction, aur memory/connection exhaustion ke weird failures.

Fast suite ki recipe:

```java nocheck
@SpringBootTest
@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
abstract class IntegrationTestBase {
    // ALL shared mocks live here, so every subclass has the same cache key
    @MockitoBean protected PaymentGatewayClient paymentGateway;
    @MockitoBean protected SmsClient sms;
}

class CheckoutIT extends IntegrationTestBase { /* tests */ }
class RefundIT extends IntegrationTestBase { /* tests */ }      // reuses the same context
```

- Ek **base class** jo profiles, imports aur saare `@MockitoBean` ek jagah declare kare. Subclasses kuch extra override na karein.
- `@DirtiesContext` sirf aakhri raasta. Zyada tar "context ganda ho gaya" ka matlab hai test ne data saaf nahi kiya; data saaf karo, context nahi.
- Per-test properties ki jagah beans ko configurable banao, ya ek hi test profile rakho.
- Logging se dekho kitne contexts ban rahe hain: `logging.level.org.springframework.test.context.cache=DEBUG` cache hit/miss statistics chhapta hai.
- Slices ka bhi apna context hota hai: 30 `@WebMvcTest` classes, har ek alag controller = 30 contexts. Ye chhote hain, par phir bhi gino.

::: note
Spring Framework 7 mein cached contexts ko use na hone pe "pause" karne ka support aaya hai (unke lifecycle components, jaise schedulers ya listener containers, stop ho jaate hain aur zaroorat pe wapas start), taaki cache mein pade contexts background mein kaam na karte rahein. Details aur defaults release notes mein dekho.
:::

## Transactions ko test karna

### `@Transactional` test ka rollback: suvidha aur jaal

Test method pe (ya class pe) `@Transactional` lagao toh Spring test ke liye transaction kholta hai aur end pe **rollback** karta hai. Data automatically saaf. Par ye kai bugs chhupata hai:

| Chhupa hua bug | Kyun |
|---|---|
| Unique/FK constraint violation | Hibernate ne kabhi flush hi nahi kiya (rollback se pehle SQL gaya hi nahi). Fix: `em.flush()` |
| `LazyInitializationException` | Test ka transaction poore test tak khula hai, toh lazy loading kaam karta hai. Production mein service ka transaction khatam ho chuka hota hai |
| Production code ka `@Transactional` missing | Test ka transaction "cover" kar deta hai, sab ek transaction mein lagta hai |
| `REQUIRES_NEW` ka behaviour, commit hooks | Asli commit kabhi nahi hota, toh `@TransactionalEventListener(AFTER_COMMIT)` chalte hi nahi |
| Isolation/locking issues | Sab ek hi transaction aur ek hi connection mein |

Aur `RANDOM_PORT` ke saath `@Transactional` test kuch rollback nahi karta: HTTP request server ke **doosre thread** pe apne transaction mein chalti hai aur commit kar deti hai.

```java nocheck
@Test
@Transactional
void duplicateSkuRejected() {
    repo.save(new Product("sku-1"));
    repo.save(new Product("sku-1"));
    assertThrows(DataIntegrityViolationException.class, () -> em.flush());   // without flush: test passes wrongly
}
```

### Asli commit behaviour test karna

Jab test karna ho ki production code ka transaction sahi rollback/commit karta hai, toh test pe transaction mat lagao, data khud saaf karo:

```java nocheck
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class TransferServiceIT {

    @Autowired TransferService transfers;
    @Autowired AccountRepository accounts;
    @Autowired JdbcTemplate jdbc;

    @AfterEach
    void cleanUp() { jdbc.execute("TRUNCATE account, ledger_entry RESTART IDENTITY CASCADE"); }

    @Test
    void failedTransferRollsBackBothSides() {
        long a = accounts.save(new Account(1000)).getId();
        long b = accounts.save(new Account(0)).getId();

        assertThrows(LimitExceededException.class, () -> transfers.transfer(a, b, 5000));

        assertThat(accounts.findById(a).orElseThrow().getBalance()).isEqualTo(1000);   // nothing moved
        assertThat(jdbc.queryForObject("SELECT count(*) FROM ledger_entry", Integer.class)).isZero();
    }
}
```

`TestTransaction.flagForCommit()` / `TestTransaction.end()` aur `@Commit` / `@Rollback(false)` se test transaction ko beech mein commit bhi kar sakte ho, par saaf tareeka upar wala hai: production jaisa flow, aur explicit cleanup.

## Kafka, async aur time ko test karna

- **Async = Awaitility**, `Thread.sleep` kabhi nahi. `await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> ...)` poll karta hai aur jaise hi condition sach, aage badhta hai. Sleep ya toh flaky (kam) hai ya slow (zyada).
- **Kafka**: listener ka business logic plain unit test se; end-to-end flow `@EmbeddedKafka` ya Testcontainers Kafka se ([Kafka chapter](#/topic/spring-15)). Har test unique key/topic use kare taaki pichhle test ke records na aayein. Retry/DLT tests mein backoff ko property se milliseconds mein karo.
- **`@Async` methods**: unit test mein executor ko synchronous bana do (`SyncTaskExecutor`) ya method ka `CompletableFuture` `join()` karo. Integration mein Awaitility.
- **Time**: `Clock` inject karo (`Clock.fixed(...)` test mein). `LocalDate.now()` seedha code mein = midnight pe flaky tests, aur TTL/expiry logic test hi nahi ho sakta.
- **External HTTP APIs**: WireMock (ya `@RestClientTest` + `MockRestServiceServer`) se HTTP level pe stub, taaki timeouts, 5xx, malformed JSON jaise cases test ho sakein.

## Achha suite kaisa dikhta hai

| Smell | Problem | Fix |
|---|---|---|
| Har test `@SpringBootTest` | Slow suite, feedback 20 min | Unit + slices, kam integration |
| Har class alag `@MockitoBean` set | Context per class | Base class mein mocks |
| `@DirtiesContext` everywhere | Cache bekaar | Data cleanup |
| H2 for tests, PostgreSQL in prod | Dialect bugs production mein | Testcontainers |
| `Thread.sleep(5000)` | Flaky + slow | Awaitility |
| Har call ka `verify` | Brittle, refactor-unfriendly | Output/state check |
| Test order pe depend | Random failures | Har test independent setup |
| `@Transactional` test pe bharosa constraints ke liye | False green | `flush()`, ya no-tx test |
| Coverage % ka target | Assertion-less tests | Behaviour ke tests, mutation testing (PIT) jaisa tool |

::: interview
"Hamara test suite 30 minute leta hai, kya karoge?" Achha jawab structured hota hai: (1) measure: kitne Spring contexts ban rahe hain (cache DEBUG logs), sabse slow classes; (2) context caching theek karo: base class, mocks consolidate, `@DirtiesContext` hatao; (3) `@SpringBootTest` ko slices/unit tests mein todo; (4) containers share karo; (5) sleeps ko Awaitility se badlo; (6) build tool mein parallel forks, aur PR pe fast tests, nightly pe slow (`@Tag`).
:::

## Quick recap

- Pyramid: bahut unit tests (no Spring), slices for layers, kuch integration tests asli infra (Testcontainers) ke saath.
- JUnit har test ke liye nayi instance banata hai; order pe depend mat karo. `assertAll`, `assertThrows` (return value check karo), `@ParameterizedTest`, `@Nested`, `@Tag`.
- Mockito: stub (answers), mock (verify interactions), spy (asli + partial), fake (working simple impl). Matchers all-or-nothing, spies ke liye `doReturn`, `ArgumentCaptor` verify ke saath, strict stubs unused stubs pakadte hain.
- Slices: `@WebMvcTest` (controllers + MockMvc), `@DataJpaTest` (repos, rollback, DB replace), `@JsonTest`, `@RestClientTest`. Full wiring ke liye `@SpringBootTest`.
- `@MockitoBean`/`@MockitoSpyBean` (Framework 6.2) ne `@MockBean`/`@SpyBean` ki jagah li; Boot 4 mein purane hat gaye.
- `MockMvc` / `MockMvcTester` (AssertJ) server ke bina; `RestTestClient` (Framework 7) fluent HTTP testing.
- Testcontainers + `@ServiceConnection` = asli DB/Kafka, auto-wired properties; containers share karo, tags pin karo.
- Context cache key = config + profiles + properties + mock beans. Ek base class rakho, `@DirtiesContext` avoid karo.
- `@Transactional` test rollback constraints (no flush), lazy loading aur missing transactions chhupa sakta hai; `RANDOM_PORT` pe rollback nahi hota.
- Async/Kafka ke liye Awaitility, time ke liye injected `Clock`.

::: card
@q Spring app ka test pyramid kaisa hona chahiye?
@a Neeche bahut saare unit tests (Spring nahi, ms mein), beech mein slice tests (`@WebMvcTest`, `@DataJpaTest`, `@JsonTest`) jo ek layer real chalate hain, upar kuch integration tests (`@SpringBootTest` + Testcontainers) wiring, SQL aur transactions ke liye, aur gine-chune e2e. Sab kuch `@SpringBootTest` = slow suite; sirf unit tests = wiring/SQL bugs miss.
:::

::: card
@q Mock, stub, spy aur fake mein farak?
@a Stub fixed answers deta hai. Mock stub ke saath calls record karta hai taaki `verify` kar sako (interaction testing). Spy asli object hai jiske kuch methods override hain. Fake ek chalta hua simple implementation hai, jaise in-memory repository, jisse state check karte ho. Fakes realistic behaviour dete hain, mocks side effects verify karne ke liye.
:::

::: card
@q JUnit Jupiter mein test instance lifecycle kya hai?
@a Default `PER_METHOD`: har test method ke liye nayi instance, isliye fields ka state leak nahi hota. `@BeforeAll`/`@AfterAll` static hote hain. `@TestInstance(PER_CLASS)` se ek instance poori class ke liye, `@BeforeAll` non-static ho sakta hai, par state leak ka risk. Test order pe kabhi depend mat karo.
:::

::: card
@q `assertThrows` ko sahi tareeke se kaise use karte ho?
@a Iska return value exception hai: use pakad ke message ya fields assert karo. Sirf type check weak hai, kyunki galat jagah se aaya same type ka exception bhi pass karega. Lambda mein sirf wahi ek call rakho jo throw karni chahiye, setup bahar.
:::

::: card
@q Mockito matchers ka "all or nothing" rule kya hai?
@a Ek bhi argument pe matcher (`any()`, `eq()`, `argThat`) use kiya toh saare arguments pe matcher hona chahiye, warna `InvalidUseOfMatchersException`. Raw value ko `eq(value)` mein wrap karo.
:::

::: card
@q Spy ko stub karte waqt `when(spy.m())` kyun problem hai?
@a `when(spy.m())` likhte hi asli `m()` chal jaata hai (side effects, exception). Spies aur void methods ke liye `doReturn(x).when(spy).m()` / `doThrow(...).when(mock).m()` use karo, jo method call kiye bina stub karta hai.
:::

::: card
@q Mockito strict stubs kya pakadte hain?
@a `MockitoExtension` default `STRICT_STUBS` hai. Unused stub → `UnnecessaryStubbingException` (dead setup code). Stub alag arguments ke liye tha aur code ne doosre se call kiya → `PotentialStubbingProblem`, warna silently `null` milta. Genuinely optional stub ke liye `lenient()`.
:::

::: card
@q `ArgumentCaptor` kab use karte ho?
@a Jab mock ko pass hua object andar se check karna ho, jaise publish hue event ke totals. `verify(publisher).publish(captor.capture())`, phir `captor.getValue()` pe assertions. Captor verify ke saath use karo, stubbing ke liye matchers.
:::

::: card
@q `@WebMvcTest` kya load karta hai aur kya nahi?
@a Sirf web layer: diya hua controller, `@ControllerAdvice`, filters, converters, validation, Spring Security filter chain aur `MockMvc`. Services, repositories, DB nahi; unhe `@MockitoBean` se do. Status codes, JSON, validation aur auth rules test karne ke liye fast slice.
:::

::: card
@q `@DataJpaTest` ke defaults kya hain?
@a Sirf JPA layer (entities, repositories, `EntityManager`, DataSource, migrations). Har test transaction mein chalta hai aur rollback hota hai. By default DataSource ko embedded DB se replace karne ki koshish karta hai; Testcontainers/asli DB ke liye `@AutoConfigureTestDatabase(replace = NONE)`. Queries test karte waqt `flush()` + `clear()` karo taaki asli SQL chale.
:::

::: card
@q `@MockBean` aur `@MockitoBean` mein kya rishta hai?
@a `@MockitoBean`/`@MockitoSpyBean` Spring Framework 6.2 ka bean override mechanism hai (`org.springframework.test.context.bean.override.mockito`). Boot ka `@MockBean`/`@SpyBean` 3.4 mein deprecate hua aur Boot 4 mein hata diya gaya. Dono context mein bean replace karte hain, aur dono context cache key ka hissa hain.
:::

::: card
@q `MockMvc`, `MockMvcTester` aur `RestTestClient` mein farak?
@a `MockMvc` server ke bina `DispatcherServlet` ko mock request se call karta hai (Hamcrest-style matchers). `MockMvcTester` (Framework 6.2) wahi engine AssertJ fluent assertions ke saath, checked exceptions ke bina. `RestTestClient` (Framework 7) `RestClient` pe based fluent test client hai, jo controller, MockMvc ya live server (`RANDOM_PORT`) se bind ho sakta hai, WebFlux ke bina.
:::

::: card
@q H2 ki jagah Testcontainers kyun?
@a H2 production DB nahi hai: SQL dialect, `ON CONFLICT`, JSONB, locking (`FOR UPDATE SKIP LOCKED`), isolation, sequences, case sensitivity sab alag. H2 pe green aur PostgreSQL pe production fail. Testcontainers Docker mein asli version chalata hai, aur `@ServiceConnection` (Boot 3.1+) uski connection properties khud wire karta hai.
:::

::: card
@q `@ServiceConnection` kya karta hai?
@a Testcontainers container (PostgreSQL, Kafka, Redis...) se host, port, credentials padh ke Spring Boot ke connection details bana deta hai, jaise `spring.datasource.url` ya `spring.kafka.bootstrap-servers`. `@DynamicPropertySource` ka boilerplate khatam. Container ko `@TestConfiguration` mein `@Bean` banao toh cached context ke saath share bhi hota hai, aur dev time pe `SpringApplication.from(...).with(...)` se bhi chal jaata hai.
:::

::: card
@q Spring test context caching kaise kaam karti hai aur kya use todta hai?
@a Har unique test configuration ka ek context static cache mein rakha jaata hai aur same config wali classes reuse karti hain. Key mein config classes, profiles, properties, `@MockitoBean`/`@MockitoSpyBean` set, context customizers aate hain. Inme se kuch bhi alag = naya context. `@DirtiesContext` context ko cache se nikaal deta hai. Default max 32 contexts (LRU).
:::

::: card
@q Slow Spring test suite ko fast kaise karoge?
@a Pehle measure (context cache DEBUG logs). Phir: ek integration base class jisme saare mocks aur config, taaki ek context reuse ho; `@DirtiesContext` hatao aur data cleanup karo; `@SpringBootTest` ko slices/unit tests mein todo; containers share karo; `Thread.sleep` ki jagah Awaitility; parallel forks aur tags se fast/slow split.
:::

::: card
@q `@Transactional` test kaun se bugs chhupa sakta hai?
@a Rollback se pehle flush nahi hota, toh constraint violations pakde nahi jaate. Test ka transaction khula rehta hai, toh lazy loading kaam karta hai jo production mein `LazyInitializationException` deta. Production code ka missing `@Transactional` chhup jaata hai. Commit nahi hota toh AFTER_COMMIT listeners nahi chalte. Aur `RANDOM_PORT` pe server thread apna transaction commit karta hai, rollback hota hi nahi.
:::

::: card
@q Async code (Kafka listener, `@Async`) ko test kaise karte ho?
@a Business logic ko plain unit test se. Integration mein Awaitility: `await().atMost(...).untilAsserted(...)`, kabhi `Thread.sleep` nahi. `@Async` unit tests mein `SyncTaskExecutor` ya future `join()`. Time-based logic ke liye `Clock` inject karo. Har test unique keys/topics use kare.
:::

::: quiz
@q JUnit Jupiter mein do test methods ek hi class ke instance field `List<String> items` ko modify karte hain. Kya ek test ka data doosre mein dikhega (default settings)?
@options
- Haan, kyunki ek class ka ek hi instance banta hai
- Nahi, kyunki default lifecycle mein har test method ke liye nayi instance banti hai
- Sirf tab jab tests alphabetical order mein chalein
- Haan, agar field `final` ho
@answer 2
@explain Default `Lifecycle.PER_METHOD`: har test nayi instance pe chalta hai, toh instance fields fresh hote hain. Static fields share hote hain. `PER_CLASS` lifecycle mein ek instance hota hai.
:::

::: quiz
@q `when(repo.find(anyLong(), "active")).thenReturn(x)` chalane pe kya hoga?
@options
- Kaam karega, `"active"` exact match hoga
- `InvalidUseOfMatchersException`, kyunki ek argument pe matcher hai toh sab pe chahiye
- Compile error
- Stub silently ignore hoga
@answer 2
@explain Mockito matchers all-or-nothing hain. `"active"` ko `eq("active")` likhna padega.
:::

::: quiz
@q `MockitoExtension` wale test mein `@BeforeEach` mein ek stub lagaya jo is test mein kabhi call nahi hua. Default behaviour?
@options
- Kuch nahi hota
- Warning log hoti hai
- Test `UnnecessaryStubbingException` se fail hota hai
- Mockito stub ko automatically `lenient` bana deta hai
@answer 3
@explain Default strictness `STRICT_STUBS` hai, jo unused stubs pe test fail karti hai taaki dead setup code pakda jaaye. Genuinely optional stubs ke liye `lenient().when(...)`.
:::

::: quiz
@q Controller ka validation aur JSON response test karna hai, service ko mock karke. Sabse sahi choice?
@options
- `@SpringBootTest(webEnvironment = RANDOM_PORT)`
- `@WebMvcTest(MyController.class)` + `@MockitoBean MyService`
- `@DataJpaTest`
- Plain unit test, controller ko `new` karke
@answer 2
@explain `@WebMvcTest` sirf web layer load karta hai (controller, advice, validation, converters, filters) aur `MockMvc` deta hai; service ko `@MockitoBean` se replace karo. Plain `new` controller mein validation aur JSON mapping chalegi hi nahi.
:::

::: quiz
@q Teen integration test classes hain. A `@MockitoBean PaymentClient` rakhti hai, B `@MockitoBean SmsClient`, C koi mock nahi. Baaki config same hai. Kitne application contexts banenge?
@options
- 1
- 2
- 3
- 0, mocks context nahi banate
@answer 3
@explain Bean overrides context cache key ka hissa hain. Teeno ke override sets alag hain, toh teen contexts. Fix: saare mocks ek common base class mein declare karo taaki sab ka key same ho.
:::

::: quiz
@q `@DataJpaTest` mein do products same SKU (unique constraint) se save kiye, koi `flush()` nahi. Test expect karta hai ki exception aaye. Kya hoga?
@options
- `DataIntegrityViolationException` turant `save()` pe
- Exception nahi aayega, test (expectation ke hisaab se) fail; kyunki SQL flush hi nahi hua aur end pe rollback ho gaya
- Hibernate dusra save ignore kar dega
- Test DB lock pe hang ho jaayega
@answer 2
@explain `save()` entity ko persistence context mein rakhta hai; INSERT flush pe jaata hai. Test transaction end pe rollback hua, toh SQL gaya hi nahi aur constraint check hi nahi hua. `em.flush()` ke andar `assertThrows` lagao.
:::

::: quiz
@q `@SpringBootTest(webEnvironment = RANDOM_PORT)` test pe `@Transactional` lagaya, aur test HTTP se ek order create karta hai. Test ke baad order DB mein hoga?
@options
- Nahi, test transaction rollback kar dega
- Haan, kyunki request server ke doosre thread pe apne transaction mein chali aur commit ho gayi
- Sirf agar `@Commit` lagaya ho
- Test start hi nahi hoga
@answer 2
@explain Test ka transaction test thread se bound hai. Real HTTP request embedded server ke worker thread pe aati hai, jahan production code apna transaction kholta aur commit karta hai. Cleanup khud karna padega.
:::

::: quiz
@q H2 pe saare repository tests green hain, par production (PostgreSQL) mein `INSERT ... ON CONFLICT` wali query fail hoti hai. Sabse achha long-term fix?
@options
- H2 ko PostgreSQL compatibility mode mein chalao aur bharosa karo
- Repository tests Testcontainers PostgreSQL (same major version) pe chalao
- Native queries band kar do
- Us query ko mock karo
@answer 2
@explain Compatibility modes har feature cover nahi karte. Asli DB version pe test hi dialect, locking aur constraint behaviour pakadta hai. `@ServiceConnection` se setup simple hai.
:::

::: quiz
@q Kafka listener ka integration test record bhejne ke baad DB row check karta hai. Sabse reliable tareeka?
@options
- `Thread.sleep(5000)` phir assert
- Awaitility: `await().atMost(10s).untilAsserted(...)`
- Listener ko synchronous bana do production mein
- Test ko 3 baar retry karo CI mein
@answer 2
@explain Awaitility condition ko poll karta hai: sach hote hi aage badhta hai (fast) aur timeout tak wait karta hai (reliable). Fixed sleep ya toh flaky hai ya slow.
:::

::: quiz
@q Spring Boot 4 pe upgrade ke baad tests compile nahi ho rahe: `@MockBean` not found. Sahi fix?
@options
- Purani Boot test dependency alag se add karo
- `@MockitoBean` (aur `@SpyBean` ki jagah `@MockitoSpyBean`) use karo, jo Spring Framework ke test module mein hain
- Saare tests `@SpringBootTest` se hata do
- Mockito downgrade karo
@answer 2
@explain `@MockBean`/`@SpyBean` Boot 3.4 mein deprecate hue aur Boot 4 mein hat gaye. Replacement Framework 6.2+ ke `@MockitoBean`/`@MockitoSpyBean` hain; zyada tar migration bas annotation aur import badalna hai.
:::
