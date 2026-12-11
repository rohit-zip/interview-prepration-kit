# Auto-configuration, starters & profiles

`pom.xml` mein `spring-boot-starter-data-jpa` joda aur app ke paas achanak `DataSource`, Hikari pool, `EntityManagerFactory`, transaction manager, sab aa gaye. Apna `DataSource` bean banaya toh Boot ka wala gayab ho gaya. `application-prod.yml` likha aur prod mein values badal gayi. Ye sab "convention over configuration" ka jaadu lagta hai, par andar sirf teen cheezein hain: **ek list of configuration classes**, **conditions** jo tay karti hain kaunsi lagegi, aur **property sources ka ek ordered stack**. Interview mein yahi poochha jaata hai: "Spring Boot auto-configuration kaise kaam karta hai?", "starter kya hota hai, apna kaise banaoge?", "`@ConditionalOnMissingBean` kaise back-off karta hai?", "command line arg aur `application.yml` mein same property ho toh kaun jeetega?", "`@Value` vs `@ConfigurationProperties`?". Is chapter mein ye sab andar se, plus Boot 4 ka modular auto-configuration, aur ek toy auto-config engine jo conditions evaluate karke report print karta hai.

## `@SpringBootApplication` ko kholo

```java nocheck
@SpringBootApplication
public class ShopApplication {
    public static void main(String[] args) {
        SpringApplication.run(ShopApplication.class, args);
    }
}
```

`@SpringBootApplication` ek composed annotation hai. Andar se:

```java nocheck
@SpringBootConfiguration          // = @Configuration (+ lets @SpringBootTest find this class)
@EnableAutoConfiguration          // = @AutoConfigurationPackage + @Import(AutoConfigurationImportSelector.class)
@ComponentScan(excludeFilters = {
        @Filter(type = FilterType.CUSTOM, classes = TypeExcludeFilter.class),
        @Filter(type = FilterType.CUSTOM, classes = AutoConfigurationExcludeFilter.class) })
public @interface SpringBootApplication { ... }
```

| Part | Kaam |
|---|---|
| `@SpringBootConfiguration` | Ye class ek `@Configuration` hai. Tests (`@SpringBootTest`, slices) isi annotation ko dhoondh ke app ki main config pehchaante hain, isliye app mein ek hi honi chahiye |
| `@ComponentScan` | Main class ke package aur sub-packages scan ([spring-01](#/topic/spring-01)). `AutoConfigurationExcludeFilter` ensure karta hai ki auto-config classes galti se scan na hon |
| `@EnableAutoConfiguration` | Auto-configuration on. Do kaam: `AutoConfigurationImportSelector` import karta hai, aur `@AutoConfigurationPackage` main class ka package "auto-configuration package" ke roop mein register karta hai |

Woh last wala detail interview mein impress karta hai: `@AutoConfigurationPackage` ki wajah se hi Spring Data JPA ko pata chalta hai ki `@Entity` classes aur repositories kahan dhoondhni hain. Entities main package ke bahar hain toh `@EntityScan` lagana padta hai.

### `SpringApplication.run` mein kya hota hai

1. App type decide: servlet web, reactive web ya non-web (classpath dekh ke).
2. **`Environment`** banta hai: command line args, env vars, system properties, `application.yml` sab property sources ban ke ek ordered list mein judte hain. Active profiles yahin tay hote hain.
3. Banner, phir **`ApplicationContext`** create (type step 1 ke hisaab se).
4. `ApplicationContextInitializer`s chalte hain, main class bean definition ke roop mein register hoti hai.
5. **`refresh()`**: yahin component scan, auto-configuration, bean creation, web server start ([spring-01](#/topic/spring-01), [spring-02](#/topic/spring-02)).
6. `ApplicationStartedEvent` → `ApplicationRunner`/`CommandLineRunner` → `ApplicationReadyEvent`.

## Auto-config classes milti kahan se hain?

`AutoConfigurationImportSelector` ek **`DeferredImportSelector`** hai. "Deferred" ka matlab: ye tab chalta hai jab tumhari saari `@Configuration` classes, component scan aur `@Bean` methods parse ho chuke hon. Ye ordering hi back-off ka raaz hai: jab auto-config ki baari aati hai, tab tak container ko pata hai ki tumne khud kaunse beans define kiye.

Phir ye har jar ke andar ye file padhta hai:

```text
META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

Ye ek plain text file hai, har line ek auto-configuration class ka fully qualified naam:

```text
com.acme.notify.autoconfigure.NotifyAutoConfiguration
com.acme.notify.autoconfigure.NotifyMetricsAutoConfiguration
```

History jo interview mein kaam aati hai: Boot 2.6 tak auto-configs `META-INF/spring.factories` mein `EnableAutoConfiguration` key ke neeche list hoti thi. Boot 2.7 ne `.imports` file introduce ki, aur **Boot 3.0 ne auto-config ke liye `spring.factories` support hata diya**. Purani library jo sirf `spring.factories` use karti hai, Boot 3+ mein chupchaap auto-configure nahi hogi.

```mermaid
flowchart TD
    A["@EnableAutoConfiguration"] --> B["AutoConfigurationImportSelector (deferred)"]
    B --> C["Read all AutoConfiguration.imports files"]
    C --> D["Remove exclusions (exclude, spring.autoconfigure.exclude)"]
    D --> E["Fast filter: OnClass / OnBean / OnWebApplication via precomputed metadata"]
    E --> F["Sort: before / after / @AutoConfigureOrder"]
    F --> G["Parse survivors like @Configuration classes"]
    G --> H["Evaluate remaining @Conditional* per class and per @Bean method"]
    H --> I["Bean definitions registered"]
```

Ek typical app ke classpath pe sau se zyada auto-config candidates hote hain, par unme se zyada tar ki classes kabhi load bhi nahi hoti. Wajah: Boot ka annotation processor build time pe ek metadata file (`META-INF/spring-autoconfigure-metadata.properties`) banata hai jisme har auto-config ki `@ConditionalOnClass` jaisi conditions likhi hoti hain. Selector pehle isi metadata se sasta filter lagata hai, class ko load kiye bina. Isliye "Hikari classpath pe nahi hai" wali auto-config kabhi parse tak nahi hoti.

## `@Conditional` family

Sab conditions ek hi interface pe tiki hain:

```java nocheck
@FunctionalInterface
public interface Condition {
    boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata);
}
```

`@Conditional(MyCondition.class)` kisi bhi `@Configuration` class ya `@Bean` method pe lagao: `false` aaya toh woh class/bean register hi nahi hoga. Boot ne iske upar ready-made annotations banaye:

| Annotation | Match kab hota hai | Typical use |
|---|---|---|
| `@ConditionalOnClass` / `@ConditionalOnMissingClass` | Class classpath pe hai / nahi | "Hikari jar hai toh Hikari pool configure karo" |
| `@ConditionalOnBean` / `@ConditionalOnMissingBean` | Matching bean pehle se registered hai / nahi | **Back-off**: user ka bean hai toh apna mat banao |
| `@ConditionalOnSingleCandidate` | Type ka ek hi bean hai (ya ek `@Primary`) | Ek `DataSource` ho tabhi `JdbcTemplate` banao |
| `@ConditionalOnProperty` | Property present hai / specific value hai | Feature flags (`app.audit.enabled=true`) |
| `@ConditionalOnResource` | Classpath resource exist karta hai | `logback.xml` hai ya nahi |
| `@ConditionalOnWebApplication` / `@ConditionalOnNotWebApplication` | Servlet/reactive web app hai / nahi | MVC infra sirf web apps mein |
| `@ConditionalOnExpression` | SpEL expression true | Complex logic (kam use karo, padhna mushkil) |
| `@ConditionalOnJava` | JVM version range | Version-specific features |
| `@ConditionalOnThreading` | Virtual threads enabled hain ya nahi | `spring.threads.virtual.enabled=true` pe alag executors |
| `@ConditionalOnCloudPlatform` | Kubernetes, Cloud Foundry, etc. detect hua | K8s pe probes auto-enable |

### `@ConditionalOnProperty` ke semantics

```java nocheck
@Bean
@ConditionalOnProperty(prefix = "app.audit", name = "enabled", havingValue = "true", matchIfMissing = false)
AuditPublisher auditPublisher() { ... }
```

- `havingValue` diya hai: property ki value exactly woh honi chahiye.
- `havingValue` nahi diya: property **present ho aur `false` na ho**.
- Property hi nahi hai: `matchIfMissing` decide karta hai (default `false`). Feature default-on rakhna ho toh `matchIfMissing = true`.

### Class literal wala trap

`@ConditionalOnClass(HikariDataSource.class)` likha hai, aur Hikari classpath pe nahi hai. Toh class literal compile/load fail kyun nahi karta? Kyunki **class level** pe Spring annotation metadata ko bytecode se padhta hai (ASM jaisa reader), class load kiye bina, toh missing class ka reference sirf ek string ki tarah padha jaata hai. Par yahi annotation agar **`@Bean` method** pe ho aur method ka return type ya signature missing class use kare, toh reflection se method dekhte hi `NoClassDefFoundError` aa sakta hai. Boot ki docs ka advice: method-level pe optional class chahiye toh `name = "com.zaxxer.hikari.HikariDataSource"` (string) use karo, ya optional-class wale beans ko ek alag nested `@Configuration` class mein daal ke us class pe condition lagao. Boot ki apni auto-configs isi wajah se nested static config classes se bhari hoti hain.

### Custom condition

```java nocheck
class OnKafkaBrokersConfigured extends SpringBootCondition {
    @Override
    public ConditionOutcome getMatchOutcome(ConditionContext ctx, AnnotatedTypeMetadata md) {
        String brokers = ctx.getEnvironment().getProperty("app.kafka.brokers", "");
        return brokers.isBlank()
                ? ConditionOutcome.noMatch("app.kafka.brokers is empty")      // shows up in the report
                : ConditionOutcome.match("brokers: " + brokers);
    }
}

@Configuration(proxyBeanMethods = false)
@Conditional(OnKafkaBrokersConfigured.class)
class EventPublishingConfig { ... }
```

`SpringBootCondition` extend karne ka fayda: tumhara reason conditions evaluation report mein dikhta hai (neeche dekhenge), debugging aasaan.

## Ordering aur `@ConditionalOnMissingBean` ka back-off

### Back-off kaise kaam karta hai

Boot ka asli contract: **"agar tumne khud bana diya, toh main peeche hat jaata hoon."** Simplified DataSource auto-config:

```java nocheck
@AutoConfiguration(before = SqlInitializationAutoConfiguration.class)
@ConditionalOnClass({ DataSource.class, EmbeddedDatabaseType.class })
@EnableConfigurationProperties(DataSourceProperties.class)
public class DataSourceAutoConfiguration {

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass(name = "com.zaxxer.hikari.HikariDataSource")
    @ConditionalOnMissingBean(DataSource.class)                         // back-off point
    @ConditionalOnProperty(name = "spring.datasource.type",
            havingValue = "com.zaxxer.hikari.HikariDataSource", matchIfMissing = true)
    static class Hikari {
        @Bean
        @ConfigurationProperties("spring.datasource.hikari")
        HikariDataSource dataSource(DataSourceProperties props) {
            return props.initializeDataSourceBuilder().type(HikariDataSource.class).build();
        }
    }
}
```

(Real class mein aur bhi branches hain; ye uska shape hai.) Tumne apni config mein `@Bean DataSource myDataSource()` likha → tumhari config pehle process hui (auto-config deferred hai) → `@ConditionalOnMissingBean(DataSource.class)` false → Boot ka Hikari pool bana hi nahi. Report mein ye "negative match" dikhega.

Back-off sirf poora bean replace karne ka tareeka nahi. Boot customization ke teen levels deta hai, halke se bhaari:

| Level | Kaise | Example |
|---|---|---|
| 1. Properties | `application.yml` | `spring.datasource.hikari.maximum-pool-size=20` |
| 2. Customizer beans | Boot ka bean rehta hai, tum uska builder tweak karte ho | `RestClientCustomizer`, `WebServerFactoryCustomizer`, Jackson builder customizers |
| 3. Apna bean | `@ConditionalOnMissingBean` back-off, poora control tumhara | Apna `DataSource`, apna `SecurityFilterChain` |

Level 3 pe jaate hi Boot ki saari defaults (aur us bean ke liye properties binding) tumhari zimmedari ban jaati hain. Pehle 1 aur 2 try karo.

### `@ConditionalOnBean` order-sensitive kyun hai

`@ConditionalOnBean`/`@ConditionalOnMissingBean` sirf un bean **definitions** ko dekhte hain jo **is pal tak** register ho chuki hain. Isliye:

- **User config mein** `@ConditionalOnMissingBean` lagana risky hai: tumhari do configs ka parse order tumhe pata nahi, aur auto-configs abhi aayi bhi nahi.
- **Auto-config mein** ye reliable hai, kyunki auto-configs user config ke baad aati hain, aur auto-configs ke aapas ka order tum declare karte ho:

```java nocheck
@AutoConfiguration(after = DataSourceAutoConfiguration.class)        // need the DataSource definition first
@ConditionalOnSingleCandidate(DataSource.class)
public class AuditJdbcAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean
    AuditStore auditStore(DataSource ds) { return new JdbcAuditStore(ds); }
}
```

Ordering tools: `@AutoConfiguration(before = ..., after = ...)` (ya purane `@AutoConfigureBefore`/`@AutoConfigureAfter`), aur absolute `@AutoConfigureOrder`. Ye sirf **definitions register hone ka order** tay karte hain; beans kis order mein bante hain woh phir bhi dependencies se tay hota hai.

::: warn
Auto-configuration classes ko kabhi component scan se load mat hone do (unhe app ke base package mein mat rakho). Scan hui toh woh normal config ki tarah **pehle** process hongi, deferred ordering tootegi aur `@ConditionalOnMissingBean` galat jawab dega. Isi liye `@SpringBootApplication` ka `AutoConfigurationExcludeFilter` hai.
:::

## Conditions evaluation report: kaunsi lagi, kaunsi nahi, kyun

Kabhi bean nahi bana ya galat wala bana? Report dekho. App ko `--debug` ke saath chalao (ya `debug=true` property):

```bash
java -jar shop.jar --debug
```

```text
============================
CONDITIONS EVALUATION REPORT
============================

Positive matches:
-----------------
   DataSourceAutoConfiguration matched:
      - @ConditionalOnClass found required classes 'javax.sql.DataSource', ... (OnClassCondition)

Negative matches:
-----------------
   DataSourceAutoConfiguration.Hikari:
      Did not match:
         - @ConditionalOnMissingBean (types: javax.sql.DataSource; SearchStrategy: all)
           found beans of type 'javax.sql.DataSource' myDataSource (OnBeanCondition)

   MongoAutoConfiguration:
      Did not match:
         - @ConditionalOnClass did not find required class 'com.mongodb.client.MongoClient' (OnClassCondition)

Exclusions:
-----------
    None

Unconditional classes:
----------------------
    ...
```

(Output ka shape aisa hota hai; exact class names version ke saath badalte hain.) Production app mein yahi info Actuator ke `/actuator/conditions` endpoint se milti hai ([Actuator chapter](#/topic/spring-04)), bas use publicly expose mat karna.

`--debug` sirf core loggers (aur ye report) ko debug karta hai, poori app ko nahi. Poori app ke liye `logging.level.root=debug`, jo bahut noisy hai.

### Auto-config band karna

```java nocheck
@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)
public class ShopApplication { ... }
```

```yaml
spring:
  autoconfigure:
    exclude:
      # Boot 4 package (module spring-boot-jdbc). In Boot 3 it was org.springframework.boot.autoconfigure.jdbc
      - org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration
```

Property wala tareeka profiles ke saath achha hai (sirf ek environment mein exclude). Dhyan do: Boot 4 mein auto-config classes naye modules mein gayi hain aur unke **package names badle** hain (agla-agla section). Exclude karte waqt class IDE se import karo, purana package copy-paste mat karo; class literal (`exclude = X.class`) likhoge toh galat naam compile pe hi pakda jaayega.

## Demo: toy conditional auto-config

Ye demo Boot ke engine ka chhota model hai: user config pehle load hoti hai, phir "starter" ki auto-configs, conditions ke saath. `@ConditionalOnClass` real `Class.forName` se check hota hai (`java.net.http.HttpClient` JDK mein hai, Hikari nahi), `@ConditionalOnMissingBean` existing beans dekhta hai, aur `@ConditionalOnProperty` ek environment map. Output ek mini conditions report hai.

```java run
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

// Toy versions of Boot's conditions
@Retention(RetentionPolicy.RUNTIME) @interface Bean {}
@Retention(RetentionPolicy.RUNTIME) @interface ConditionalOnClass { String value(); }
@Retention(RetentionPolicy.RUNTIME) @interface ConditionalOnMissingBean {}
@Retention(RetentionPolicy.RUNTIME) @interface ConditionalOnProperty {
    String name(); String havingValue(); boolean matchIfMissing() default false;
}

record JsonMapper(String owner) {}
record HttpClientWrapper(String owner) {}
record ConnectionPool(String owner) {}
record MetricsExporter(String owner) {}

// --- what the user writes ---
class UserConfig {
    @Bean JsonMapper jsonMapper() { return new JsonMapper("user"); }   // custom mapper
}

// --- what the "starter" ships (applied AFTER user config, like a DeferredImportSelector) ---
@ConditionalOnClass("java.net.http.HttpClient")
class HttpAutoConfiguration {
    @Bean @ConditionalOnMissingBean JsonMapper jsonMapper() { return new JsonMapper("auto"); }
    @Bean @ConditionalOnMissingBean HttpClientWrapper httpClient() { return new HttpClientWrapper("auto"); }
}

@ConditionalOnClass("com.zaxxer.hikari.HikariDataSource")             // not on our classpath
class DataSourceAutoConfiguration {
    @Bean @ConditionalOnMissingBean ConnectionPool pool() { return new ConnectionPool("auto"); }
}

class MetricsAutoConfiguration {
    @Bean @ConditionalOnProperty(name = "metrics.export.enabled", havingValue = "true", matchIfMissing = true)
    MetricsExporter exporter() { return new MetricsExporter("auto"); }
}

class ToyBoot {
    final Map<Class<?>, Object> beans = new LinkedHashMap<>();   // bean type -> instance
    final Map<String, String> env;
    final List<String> report = new ArrayList<>();

    ToyBoot(Map<String, String> env) { this.env = env; }

    void load(Class<?> config, boolean auto) throws Exception {
        String cfg = config.getSimpleName();
        ConditionalOnClass onClass = config.getAnnotation(ConditionalOnClass.class);
        if (onClass != null && !present(onClass.value())) {
            report.add("NEGATIVE " + cfg + ": @ConditionalOnClass did not find " + onClass.value());
            return;
        }
        Object instance = config.getDeclaredConstructor().newInstance();
        Method[] methods = config.getDeclaredMethods();
        Arrays.sort(methods, Comparator.comparing(Method::getName));   // reflection order is not guaranteed
        for (Method m : methods) {
            if (!m.isAnnotationPresent(Bean.class)) continue;
            String where = cfg + "#" + m.getName();
            Class<?> type = m.getReturnType();
            if (m.isAnnotationPresent(ConditionalOnMissingBean.class) && beans.containsKey(type)) {
                report.add("NEGATIVE " + where + ": found existing bean " + type.getSimpleName() + " (backed off)");
                continue;
            }
            ConditionalOnProperty p = m.getAnnotation(ConditionalOnProperty.class);
            if (p != null) {
                String v = env.get(p.name());
                boolean ok = v == null ? p.matchIfMissing() : v.equals(p.havingValue());
                if (!ok) { report.add("NEGATIVE " + where + ": " + p.name() + "=" + v); continue; }
            }
            beans.put(type, m.invoke(instance));
            if (auto) report.add("POSITIVE " + where);
        }
    }

    static boolean present(String className) {
        try { Class.forName(className); return true; } catch (ClassNotFoundException e) { return false; }
    }

    static ToyBoot run(Map<String, String> env, Class<?>... userConfigs) throws Exception {
        ToyBoot boot = new ToyBoot(env);
        for (Class<?> c : userConfigs) boot.load(c, false);            // 1. user configuration first
        for (Class<?> c : List.of(HttpAutoConfiguration.class,          // 2. then auto-configuration
                DataSourceAutoConfiguration.class, MetricsAutoConfiguration.class)) boot.load(c, true);
        return boot;
    }

    void print(String title) {
        System.out.println("== " + title);
        report.forEach(r -> System.out.println("  " + r));
        beans.values().forEach(b -> System.out.println("  bean: " + b));
    }
}

class Main {
    public static void main(String[] args) throws Exception {
        ToyBoot.run(Map.of()).print("no user beans, no properties");
        ToyBoot.run(Map.of("metrics.export.enabled", "false"), UserConfig.class)
               .print("user JsonMapper + metrics.export.enabled=false");
    }
}
```

```output
== no user beans, no properties
  POSITIVE HttpAutoConfiguration#httpClient
  POSITIVE HttpAutoConfiguration#jsonMapper
  NEGATIVE DataSourceAutoConfiguration: @ConditionalOnClass did not find com.zaxxer.hikari.HikariDataSource
  POSITIVE MetricsAutoConfiguration#exporter
  bean: HttpClientWrapper[owner=auto]
  bean: JsonMapper[owner=auto]
  bean: MetricsExporter[owner=auto]
== user JsonMapper + metrics.export.enabled=false
  POSITIVE HttpAutoConfiguration#httpClient
  NEGATIVE HttpAutoConfiguration#jsonMapper: found existing bean JsonMapper (backed off)
  NEGATIVE DataSourceAutoConfiguration: @ConditionalOnClass did not find com.zaxxer.hikari.HikariDataSource
  NEGATIVE MetricsAutoConfiguration#exporter: metrics.export.enabled=false
  bean: JsonMapper[owner=user]
  bean: HttpClientWrapper[owner=auto]
```

Mapping:

- Pehle run mein koi user bean nahi, toh auto-config ne `JsonMapper` aur `HttpClientWrapper` dono banaye. `MetricsExporter` bana kyunki property missing thi aur `matchIfMissing = true`.
- Doosre run mein `UserConfig` **pehle** load hua, isliye `@ConditionalOnMissingBean` ne back-off kiya aur `owner=user` wala mapper bacha. Agar auto-config pehle chalti toh user ka bean duplicate/override conflict deta: deferred ordering isi liye zaroori hai.
- DataSource auto-config class level pe hi gir gayi; uske `@Bean` methods dekhe tak nahi gaye. Real Boot mein toh ye class load bhi nahi hoti (metadata filter).

## Apna starter likhna

Maan lo tumhari company ke 40 microservices ek internal notification client use karti hain. Har service mein same `@Bean` config copy-paste karne ki jagah ek starter banao.

### Naming aur modules

| Module | Kya rakhta hai |
|---|---|
| `acme-notify-spring-boot-autoconfigure` | `@AutoConfiguration` classes, `@ConfigurationProperties`, `.imports` file |
| `acme-notify-spring-boot-starter` | Koi code nahi. Bas dependencies: autoconfigure module + notify client library + jo bhi zaroori ho |

Starter ek "dependency bundle" hai: ek dependency jodo, sahi jars aur unki auto-config aa jaaye. Naming rule: `spring-boot-starter-*` naam sirf official Spring Boot starters ke liye reserved hai; third-party starters `acme-spring-boot-starter` pattern follow karte hain. Chhote projects mein dono modules ek mein merge karna bhi chalta hai.

### Code

```java nocheck
@ConfigurationProperties(prefix = "acme.notify")
@Validated
public record NotifyProperties(
        @NotNull URI baseUrl,
        @DefaultValue("2s") Duration timeout,
        @DefaultValue("true") boolean enabled) { }
```

```java nocheck
@AutoConfiguration
@ConditionalOnClass(NotifyClient.class)                               // library jar must be present
@ConditionalOnProperty(prefix = "acme.notify", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(NotifyProperties.class)
public class NotifyAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean                                          // user's own NotifyClient wins
    NotifyClient notifyClient(NotifyProperties props, ObjectProvider<NotifyClientCustomizer> customizers) {
        NotifyClient.Builder builder = NotifyClient.builder()
                .baseUrl(props.baseUrl())
                .timeout(props.timeout());
        customizers.orderedStream().forEach(c -> c.customize(builder)); // level-2 customization hook
        return builder.build();
    }
}
```

```text
# src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
com.acme.notify.autoconfigure.NotifyAutoConfiguration
```

Aur `spring-boot-configuration-processor` ko annotation processor ki tarah add karo: ye `@ConfigurationProperties` se metadata JSON banata hai, jisse IntelliJ `application.yml` mein `acme.notify.*` ka autocomplete aur docs dikhata hai.

### Test: `ApplicationContextRunner`

Auto-config ko poori app chalaye bina test karne ka tareeka:

```java nocheck
class NotifyAutoConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(NotifyAutoConfiguration.class))
            .withPropertyValues("acme.notify.base-url=http://localhost:9000");

    @Test
    void createsClientByDefault() {
        runner.run(ctx -> assertThat(ctx).hasSingleBean(NotifyClient.class));
    }

    @Test
    void backsOffWhenUserDefinesClient() {
        runner.withBean("custom", NotifyClient.class, () -> NotifyClient.builder().build())
              .run(ctx -> assertThat(ctx).getBean(NotifyClient.class).isSameAs(ctx.getBean("custom")));
    }

    @Test
    void disabledByProperty() {
        runner.withPropertyValues("acme.notify.enabled=false")
              .run(ctx -> assertThat(ctx).doesNotHaveBean(NotifyClient.class));
    }

    @Test
    void backsOffWhenLibraryMissing() {
        runner.withClassLoader(new FilteredClassLoader(NotifyClient.class))
              .run(ctx -> assertThat(ctx).doesNotHaveBean(NotifyClient.class));
    }
}
```

Ye chaar tests har starter mein likho: default case, back-off, property se off, aur library missing.

## Boot 4: modular auto-configuration

Boot 3 tak saari auto-configurations (JDBC, JPA, MVC, Kafka, Mongo, Redis... sab) ek bade jar `spring-boot-autoconfigure` mein thi. Tum Mongo use na karo, phir bhi Mongo ki auto-config classes classpath pe thi aur unki conditions evaluate hoti thi.

**Spring Boot 4 ne ise tod diya**: har technology ki auto-configuration (aur uski support classes) ab apne chhote, focused module mein hai, aur har aise module ka apna starter hai. Iske nateeje:

- App ke classpath pe sirf un technologies ka auto-config code aata hai jo tum sach mein use karte ho. Chhota footprint, kam conditions evaluate, saaf dependency graph.
- Auto-config classes ke **package names badle** hain (technology-wise modules ke hisaab se), toh `exclude`, imports aur internal classes ke references update karne padte hain.
- Starters bhi zyada granular hain, aur test support bhi technology-wise starters mein bata hua hai. Kuch starters ke naam bhi badle (jaise web MVC ke liye naya, zyada specific naam), purane naam migration ke liye deprecated ho ke chalte hain.
- Upgrade aasaan karne ke liye Boot 4 "classic" starters bhi deta hai jo purane jaisa "sab kuch ek saath" classpath la dete hain, taaki pehle upgrade karo aur phir dheere-dheere granular starters pe aao.

Interview mein itna kaafi hai: "Boot 4 mein auto-configuration modular ho gaya: ek monolithic autoconfigure jar ki jagah per-technology modules aur starters, jisse classpath aur startup halka hota hai; migration ke liye classic starters hain, aur packages badalne ki wajah se excludes update karne padte hain." Exact module/starter names ke liye Boot 4 migration guide dekhna, wahi source of truth hai.

## Externalized configuration: kaun jeetega?

Spring ka `Environment` ek **ordered list of `PropertySource`s** hai. `env.getProperty("server.port")` list ko upar se neeche dekhta hai aur pehli value lauta deta hai. Toh "precedence" = list mein position.

Boot ka order, **sabse zyada priority upar** (common wale):

| # | Source | Example |
|---|---|---|
| 1 | Test annotations (`@TestPropertySource`, `@DynamicPropertySource`, `@SpringBootTest(properties=...)`) | Testcontainers port |
| 2 | **Command line arguments** | `--server.port=9090` |
| 3 | `SPRING_APPLICATION_JSON` | env var mein inline JSON |
| 4 | Servlet config/context init params | rarely used |
| 5 | **Java system properties** | `-Dserver.port=9090` |
| 6 | **OS environment variables** | `SERVER_PORT=9090` |
| 7 | `random.*` values | `${random.uuid}` |
| 8 | **Config data files** (`application*.yml/properties`, imports) | neeche detail |
| 9 | `@PropertySource` on `@Configuration` classes | legacy files |
| 10 | Default properties (`SpringApplication.setDefaultProperties`) | code mein defaults |

Config data files ke andar bhi order hai (**zyada priority upar**):

1. Profile-specific files **jar ke bahar** (`./config/application-prod.yml`)
2. Generic files **jar ke bahar** (`./application.yml`)
3. Profile-specific files **jar ke andar** (`classpath:application-prod.yml`)
4. Generic files **jar ke andar** (`classpath:application.yml`)

Rule of thumb: **specific beats generic, bahar beats andar, aur jo baad mein "deploy time" pe aata hai (env var, CLI) woh build time wali files ko beat karta hai.** Isi se 12-factor style kaam karta hai: jar ek hi, environment-specific values env vars se.

Kuch aur details:

- Default locations (kam se zyada priority): `classpath:/`, `classpath:/config/`, `./`, `./config/`, `./config/*/`.
- Same location pe `application.properties` aur `application.yml` dono hon toh `.properties` jeetta hai. Ek hi format rakho.
- `@PropertySource` list mein neeche hai aur context refresh ke time judta hai, toh `logging.*` aur `spring.main.*` jaise early properties ke liye bekaar hai.

### Relaxed binding aur env vars

Boot property names ko "relaxed" tareeke se match karta hai. Canonical form kebab-case hai (`acme.notify.base-url`), par ye sab bind ho jaate hain:

| Form | Example |
|---|---|
| kebab (recommended in files) | `acme.notify.base-url` |
| camelCase | `acme.notify.baseUrl` |
| underscore | `acme.notify.base_url` |
| **Env var** | `ACME_NOTIFY_BASEURL` |

Env var ka rule: `.` ko `_` se badlo, `-` hata do, sab uppercase. List index: `ACME_NOTIFY_HOSTS_0_NAME` → `acme.notify.hosts[0].name`. Kubernetes manifests mein properties env vars se dete waqt yahi rule chahiye.

::: interview
**"Ek property `application.yml`, `application-prod.yml`, env var aur `--` CLI arg chaaron mein hai, kaun jeetega?"** CLI arg. Phir system property, phir env var, phir profile-specific file, phir generic file. Logic: jo deploy time pe jitna baad mein aur jitna specific diya gaya, utna zyada priority.
:::

## `@ConfigurationProperties` vs `@Value`

```java nocheck
@ConfigurationProperties(prefix = "payments")
@Validated
public record PaymentProperties(
        @NotBlank String merchantId,
        @DefaultValue("3s") Duration timeout,          // "3s", "500ms", "PT3S" all work
        @DefaultValue("10MB") DataSize maxPayload,
        Retry retry,
        Map<String, URI> gateways) {                    // payments.gateways.razorpay=https://...

    public record Retry(@DefaultValue("3") int maxAttempts, @DefaultValue("200ms") Duration backoff) { }
}

@SpringBootApplication
@ConfigurationPropertiesScan                            // registers @ConfigurationProperties classes
public class ShopApplication { ... }
```

```yaml
payments:
  merchant-id: ACME-123
  timeout: 2s
  retry:
    max-attempts: 5
  gateways:
    razorpay: https://api.razorpay.example
    stripe: https://api.stripe.example
```

Records ke saath constructor binding automatic hai (single constructor), toh object **immutable** hai. `@Validated` + Jakarta constraints se galat config pe **app start hi nahi hoti**, prod mein `null` merchant id ke saath chalne se behtar.

```java nocheck
@Service
class LegacyService {
    @Value("${payments.timeout:3s}")                    // one value, default after the colon
    private Duration timeout;

    @Value("#{${payments.retry.max-attempts:3} * 2}")   // SpEL works only with @Value
    private int maxCalls;
}
```

| | `@ConfigurationProperties` | `@Value` |
|---|---|---|
| Kitni properties | Poora group, type-safe object | Ek value |
| Relaxed binding | ✓ full | Limited (canonical kebab form use karo) |
| Nested objects, lists, maps | ✓ | Mushkil |
| Validation (`@Validated`) | ✓ startup pe | ✗ |
| IDE metadata / autocomplete | ✓ (configuration processor) | ✗ |
| SpEL | ✗ | ✓ |
| Immutability (records) | ✓ | Field injection, mutable |
| Kab use karo | **Har feature ki config** | Ek-do one-off values, SpEL |

`@Value` ke traps: `static` fields pe kaam nahi karta, typo wali key default ke bina startup fail karti hai (achha hai), aur default ke saath typo chupchaap default use karta hai (bura).

## Profiles

Profile ek naam hai jo beans aur config ke ek set ko on/off karta hai: `dev`, `test`, `prod`, `eu`, `kafka`.

```yaml
# application.yml
spring:
  application:
    name: shop
  profiles:
    group:
      prod: "prod-db,prod-mq,observability"   # activating prod activates all three
server:
  port: 8080
---
spring:
  config:
    activate:
      on-profile: dev                        # this YAML document applies only with the dev profile
logging:
  level:
    com.acme: debug
```

Activation:

```bash
java -jar shop.jar --spring.profiles.active=prod
# or: SPRING_PROFILES_ACTIVE=prod (env var, typical in Kubernetes)
```

Beans pe:

```java nocheck
@Configuration(proxyBeanMethods = false)
@Profile("!prod")                         // everything except prod
class FakePaymentsConfig {
    @Bean PaymentGateway fakeGateway() { return new FakeGateway(); }
}

@Component
@Profile("prod & eu")                     // expressions: &, |, ! and parentheses
class GdprAuditPublisher { ... }
```

Rules aur gotchas:

- Koi profile active nahi toh `default` profile active hota hai (`spring.profiles.default` se badal sakte ho).
- Profile-specific files: `application-{profile}.yml`; multi-document YAML mein `---` aur `spring.config.activate.on-profile`. Kai profiles active hon toh **baad wala jeetta hai** (`--spring.profiles.active=prod,eu` mein `eu` ki values `prod` ko override karti hain).
- **Profile groups** (`spring.profiles.group.<name>`) ek logical profile ko kai chhote profiles mein todne dete hain. `spring.profiles.include` bhi hai, par `spring.profiles.active`/`include` ko profile-specific document ke andar set karna allowed nahi (startup error); groups saaf tareeka hai.
- Profiles ko "environment ka shape" (kaunse beans, kaunse integrations) ke liye use karo. Secrets profile files mein commit mat karo; env vars, `configtree` ya secret manager se lao.
- `@Profile` ko business logic mein bikherna (`if prod do X`) test aur reasoning dono mushkil karta hai. Feature flags ke liye `@ConditionalOnProperty` ya ek proper flag system behtar.

## Config data imports

`spring.config.import` se aur jagahon se config laate hain:

```yaml
spring:
  config:
    import:
      - "optional:file:./local-overrides.yml"     # optional: no error if the file is missing
      - "configtree:/etc/secrets/"                # Kubernetes secret volume: one file per property
      - "optional:configserver:http://config:8888" # Spring Cloud Config (needs its client on classpath)
```

- Import ki values us file ko override karti hain jisne import kiya.
- Prefix ke bina location missing ho toh startup fail; `optional:` se ignore.
- **`configtree:`** Kubernetes ke liye bana hai: secret volume mount karo (`/etc/secrets/db/password` file), toh woh `db.password` property ban jaati hai. Env vars mein secrets daalne se behtar (env vars process listing, crash dumps aur `/actuator/env` mein leak ho sakte hain).
- Spring Cloud Config, Vault, AWS Secrets Manager/Parameter Store jaise sources apne-apne Spring Cloud modules se isi `spring.config.import` mechanism mein plug hote hain ([Spring Cloud chapter](#/topic/spring-13)).
- `spring.config.location` default locations ko **replace** karta hai; `spring.config.additional-location` unke saath **jodta** hai. Galti se `location` use kiya toh jar ke andar wali `application.yml` load hi nahi hogi.

## Interview traps

1. **"Auto-config `spring.factories` se aati hai"**: Boot 3+ mein nahi. `META-INF/spring/...AutoConfiguration.imports`.
2. **Auto-config user config ke baad kyun?** `DeferredImportSelector`, taaki `@ConditionalOnMissingBean` user beans dekh sake.
3. **User config mein `@ConditionalOnMissingBean`**: order-dependent aur unreliable. Auto-config ke andar hi use karo.
4. **Auto-config class component scan mein aa gayi**: ordering tooti, back-off galat.
5. **Method-level `@ConditionalOnClass(X.class)`** jab method signature X use karta ho: `NoClassDefFoundError` risk. `name = "..."` ya nested config class.
6. **CLI vs env var vs file**: CLI > system property > env var > profile file > generic file; bahar > andar.
7. **`.properties` aur `.yml` dono**: same location pe `.properties` jeetta hai.
8. **`@Value` pe `static` field**: inject nahi hoga.
9. **`spring.profiles.active` profile-specific file ke andar**: allowed nahi; groups use karo.
10. **Boot 4 upgrade ke baad exclude kaam nahi kar raha**: auto-config ka package badal gaya; IDE se sahi class import karo.

## Quick recap

- `@SpringBootApplication` = `@SpringBootConfiguration` + `@EnableAutoConfiguration` + `@ComponentScan` (auto-config exclude filter ke saath). `@AutoConfigurationPackage` entities/repositories ka base package deta hai.
- `AutoConfigurationImportSelector` **deferred** hai: user config ke baad chalta hai. Candidates `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` se (Boot 3+ mein `spring.factories` nahi).
- Pehle exclusions, phir precomputed metadata se sasta OnClass/OnBean filter, phir ordering, phir har class/method pe conditions.
- `@Conditional*`: OnClass, OnBean/OnMissingBean, OnSingleCandidate, OnProperty (`havingValue`, `matchIfMissing`), OnWebApplication, OnResource, OnThreading, custom `Condition`.
- Back-off: `@ConditionalOnMissingBean`; customization ladder: properties → customizers → apna bean. OnBean conditions order-sensitive; auto-configs mein `after`/`before` se order.
- Debug: `--debug` conditions report (positive/negative matches, exclusions), ya `/actuator/conditions`. Exclude: `exclude=` ya `spring.autoconfigure.exclude`.
- Starter = dependency bundle + autoconfigure module; third-party naam `acme-spring-boot-starter`; `ApplicationContextRunner` se test.
- Boot 4: per-technology auto-config modules aur starters, packages badle, migration ke liye classic starters.
- Precedence: test props > CLI > `SPRING_APPLICATION_JSON` > system props > env vars > config files (profile bahar > generic bahar > profile andar > generic andar) > `@PropertySource` > defaults.
- `@ConfigurationProperties` (records, validated, relaxed, metadata) > `@Value` (single value, SpEL).
- Profiles: `default`, groups, `on-profile` documents, expressions (`prod & !eu`), last active wins. Secrets profile files mein nahi.
- `spring.config.import`: `optional:`, `file:`, `configtree:` (K8s secrets), config server/Vault/AWS via Spring Cloud.

::: card
@q Spring Boot auto-configuration kaise kaam karta hai, short mein?
@a `@EnableAutoConfiguration` `AutoConfigurationImportSelector` import karta hai, jo deferred hai (user config ke baad chalta hai). Woh saare jars ki `META-INF/spring/...AutoConfiguration.imports` files padhta hai, exclusions hatata hai, metadata se sasta filter lagata hai, order karta hai, aur phir har auto-config class aur `@Bean` method pe `@Conditional*` evaluate karke sirf matching beans register karta hai.
:::

::: card
@q `@SpringBootApplication` mein kya-kya hai?
@a `@SpringBootConfiguration` (ek `@Configuration`, tests isse main config dhoondhte hain), `@EnableAutoConfiguration` (auto-config selector + `@AutoConfigurationPackage`), aur `@ComponentScan` main class ke package se, filters ke saath jo auto-config classes ko scan se bahar rakhte hain.
:::

::: card
@q `@AutoConfigurationPackage` kis kaam aata hai?
@a Main class ka package "auto-configuration package" ke roop mein register karta hai. Spring Data JPA jaise modules isi se tay karte hain ki `@Entity` classes aur repositories kahan scan karni hain. Entities us package ke bahar hon toh `@EntityScan` chahiye.
:::

::: card
@q Auto-configuration classes kahan list hoti hain, aur `spring.factories` ka kya hua?
@a `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` mein, ek line ek class. Boot 2.7 ne ye file introduce ki aur Boot 3.0 ne auto-config ke liye `spring.factories` support hata diya, toh purani libraries jo sirf `spring.factories` use karti hain Boot 3+ mein auto-configure nahi hoti.
:::

::: card
@q Auto-configuration user configuration ke baad kyun process hota hai?
@a Taaki `@ConditionalOnMissingBean` dekh sake ki user ne khud bean define kiya hai ya nahi, aur back-off kar sake. `AutoConfigurationImportSelector` ek `DeferredImportSelector` hai, jo saari user `@Configuration` classes parse hone ke baad chalta hai.
:::

::: card
@q `@ConditionalOnMissingBean` back-off kya hai? Example do.
@a Auto-config ka bean tabhi banta hai jab us type ka bean pehle se na ho. Example: tum apna `DataSource` bean define karo toh Boot ka Hikari `DataSource` auto-config chupchaap peeche hat jaata hai. Report mein ye negative match dikhta hai: "found beans of type DataSource".
:::

::: card
@q `@ConditionalOnBean`/`@ConditionalOnMissingBean` user config mein kyun risky hai?
@a Ye sirf un bean definitions ko dekhte hain jo us pal tak register ho chuki hain. User configs ka parse order guaranteed nahi aur auto-configs abhi aayi bhi nahi, toh jawab order pe depend karta hai. Auto-configs mein reliable hai kyunki woh last aati hain aur unka order `after`/`before` se declare hota hai.
:::

::: card
@q `@ConditionalOnProperty` ke `havingValue` aur `matchIfMissing` kaise kaam karte hain?
@a `havingValue` diya ho toh property exactly us value ki honi chahiye; na diya ho toh property present aur `false` ke alawa kuch bhi. Property missing ho toh `matchIfMissing` decide karta hai (default false). Default-on feature ke liye `matchIfMissing = true`.
:::

::: card
@q Class level pe `@ConditionalOnClass(Missing.class)` crash kyun nahi karta, par method level pe kar sakta hai?
@a Class level pe Spring annotation metadata bytecode se padhta hai, class load kiye bina, toh missing class sirf naam hai. Method level pe reflection se method introspect hota hai aur signature mein missing class ho toh `NoClassDefFoundError` aa sakta hai. Fix: `name = "fqcn"` string, ya optional beans ko nested `@Configuration` class mein daal ke us class pe condition.
:::

::: card
@q Kaunsi auto-config lagi aur kaunsi nahi, kaise pata karoge?
@a App ko `--debug` (ya `debug=true`) se chalao: CONDITIONS EVALUATION REPORT mein positive matches, negative matches (reason ke saath), exclusions aur unconditional classes. Running app mein Actuator `/actuator/conditions` endpoint, jo protect karke rakhna chahiye.
:::

::: card
@q Apna Spring Boot starter kaise banaoge?
@a Do modules: autoconfigure (`@AutoConfiguration` class with `@ConditionalOnClass`, `@ConditionalOnMissingBean` beans, `@EnableConfigurationProperties`, aur `.imports` file) aur starter (sirf dependencies). Naam `acme-spring-boot-starter` (`spring-boot-starter-*` official ke liye reserved). Configuration processor se IDE metadata, `ApplicationContextRunner` se default, back-off, property-off aur missing-class tests.
:::

::: card
@q Boot 4 ka modular auto-configuration kya hai?
@a Boot 3 tak saari auto-configs ek bade `spring-boot-autoconfigure` jar mein thi. Boot 4 mein har technology ka apna module aur starter hai, toh classpath pe sirf use ki hui technologies ka code aata hai: chhota footprint, kam condition evaluation. Packages badle hain (excludes update karo), aur migration ke liye classic starters hain.
:::

::: card
@q Spring Boot mein property precedence ka order kya hai?
@a High se low: test properties → command line args → `SPRING_APPLICATION_JSON` → Java system properties → OS env vars → `random.*` → config files → `@PropertySource` → default properties. Config files mein: profile-specific bahar > generic bahar > profile-specific jar ke andar > generic jar ke andar.
:::

::: card
@q Property `spring.datasource.hikari.maximum-pool-size` ko env var se kaise set karoge?
@a Relaxed binding rule: dots ko underscore, dashes hata do, uppercase: `SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE=20`. List index ke liye `_0_` jaisa: `MY_HOSTS_0_NAME`.
:::

::: card
@q `@ConfigurationProperties` vs `@Value`?
@a `@ConfigurationProperties` ek poora prefix ek type-safe (record se immutable) object mein bind karta hai, relaxed binding, nested/list/map, `@Validated` se startup validation aur IDE metadata ke saath. `@Value` ek single value ke liye hai, SpEL support karta hai, par validation aur metadata nahi. Feature config ke liye hamesha `@ConfigurationProperties`.
:::

::: card
@q Profile groups kya hain aur kyun use karein?
@a `spring.profiles.group.prod=prod-db,prod-mq` se ek logical profile activate karne pe kai chhote profiles activate hote hain. Isse config modular rehti hai, aur profile-specific files ke andar `spring.profiles.active/include` set karne (jo allowed nahi) ki zaroorat nahi padti.
:::

::: card
@q Kai profiles active hon aur dono mein same property ho toh kaun jeetega?
@a Jo profile list mein baad mein hai. `--spring.profiles.active=prod,eu` mein `application-eu.yml` ki value `application-prod.yml` ko override karegi. Aur dono generic `application.yml` ko override karte hain.
:::

::: card
@q `spring.config.import` kis kaam aata hai? `configtree:` kya hai?
@a Extra config sources laane ke liye: `optional:file:...`, `classpath:...`, `configtree:/etc/secrets/`, aur Spring Cloud ke through config server, Vault, AWS. Imported values importing file ko override karti hain. `configtree:` Kubernetes secret volume ko properties mein badalta hai: har file ek property, path se naam. Secrets ke liye env vars se behtar.
:::

::: card
@q Auto-configuration ko kaise band karoge, aur Boot 4 mein kya dhyan rakhna hai?
@a `@SpringBootApplication(exclude = X.class)` ya `spring.autoconfigure.exclude` property (profile-wise exclude ke liye achha). Boot 4 mein auto-config classes naye modules aur packages mein gayi hain, toh purana fully-qualified naam string mein copy kiya toh exclude chupchaap fail ho sakta hai; class IDE se import karo.
:::

::: quiz
@q Boot 3+ app mein ek purani library sirf `META-INF/spring.factories` mein `EnableAutoConfiguration` key ke neeche apni auto-config list karti hai. Kya hoga?
@options
- Auto-config normal chalegi
- Auto-config load nahi hogi, kyunki Boot 3 `AutoConfiguration.imports` file padhta hai
- Startup error aayega
- Sirf `--debug` mode mein load hogi
@answer 2
@explain Boot 2.7 ne `.imports` file introduce ki aur 3.0 ne auto-config ke liye `spring.factories` support hata diya. Library ko update karna padega.
:::

::: quiz
@q Tumne apna `DataSource` bean define kiya. Boot ka Hikari auto-config apna `DataSource` kyun nahi banata?
@options
- Bean overriding se replace ho jaata hai
- `@ConditionalOnMissingBean(DataSource.class)` false hota hai kyunki user config pehle process hui
- `@Primary` ki wajah se
- Hikari classpath se hat jaata hai
@answer 2
@explain Auto-config deferred hai, toh user ka bean pehle register hota hai aur missing-bean condition fail hoke back-off karti hai.
:::

::: quiz
@q `app.audit.enabled` property set nahi hai. `@ConditionalOnProperty(name = "app.audit.enabled", havingValue = "true")` wala bean?
@options
- Banega, kyunki default true hai
- Nahi banega, kyunki `matchIfMissing` default false hai
- Startup error
- Sirf dev profile mein banega
@answer 2
@explain Missing property pe `matchIfMissing` decide karta hai, jo default false hai. Default-on chahiye toh `matchIfMissing = true`.
:::

::: quiz
@q `server.port` chaar jagah set hai: `application.yml` (8080), `application-prod.yml` (8081), env var `SERVER_PORT=8082`, aur `--server.port=8083`. Profile `prod` active hai. App kis port pe chalega?
@options
- 8080
- 8081
- 8082
- 8083
@answer 4
@explain Command line args env vars se upar hain, aur env vars config files se. Files mein profile-specific generic se upar.
:::

::: quiz
@q Auto-configuration class galti se app ke base package mein aa gayi aur component scan ho gayi. Sabse likely problem?
@options
- Class do baar compile hogi
- Woh user config ki tarah pehle process hogi, toh `@ConditionalOnMissingBean` user beans ko miss kar sakta hai aur ordering toot-ti hai
- Kuch nahi, Boot duplicates ignore karta hai
- Uske `@Bean` methods lite mode mein chalenge
@answer 2
@explain Auto-configs ko deferred hona chahiye. Isliye `@SpringBootApplication` ka `AutoConfigurationExcludeFilter` unhe scan se bahar rakhta hai.
:::

::: quiz
@q Config ke ek group (10 properties, nested retry object, validation chahiye) ke liye best choice?
@options
- Das `@Value` fields
- `@ConfigurationProperties` record + `@Validated`
- `Environment.getProperty` har jagah
- `@PropertySource`
@answer 2
@explain Type-safe, immutable, relaxed binding, nested objects, startup validation aur IDE metadata sab `@ConfigurationProperties` deta hai.
:::

::: quiz
@q `--spring.profiles.active=prod,eu` diya. `application-prod.yml` mein `region: ap-south-1` aur `application-eu.yml` mein `region: eu-west-1` hai. Value kya hogi?
@options
- `ap-south-1`
- `eu-west-1`
- Startup error, conflict
- Dono comma-separated
@answer 2
@explain Kai active profiles mein baad wala jeetta hai.
:::

::: quiz
@q Kubernetes secret volume `/etc/secrets/` pe mount hai jisme `db/password` file hai. Ise `db.password` property banane ka Boot-native tareeka?
@options
- `@PropertySource("file:/etc/secrets")`
- `spring.config.import=configtree:/etc/secrets/`
- `spring.profiles.include=secrets`
- `@Value("file:/etc/secrets/db/password")`
@answer 2
@explain `configtree:` import directory tree ko properties mein map karta hai: path segments naam bante hain, file content value.
:::

::: quiz
@q `spring.config.location=file:/opt/app/config/` set kiya. Jar ke andar wali `application.yml` ka kya hoga?
@options
- Load hogi, kam priority ke saath
- Load nahi hogi, kyunki `spring.config.location` default locations ko replace karta hai
- Load hogi, zyada priority ke saath
- Startup error
@answer 2
@explain Default locations ke saath jodne ke liye `spring.config.additional-location` use karo.
:::

::: quiz
@q Boot 4 ke modular auto-configuration ka main fayda kya hai?
@options
- `@Conditional` annotations ki zaroorat khatam
- Har technology ka auto-config alag module/starter mein, toh classpath pe sirf use hone wali technologies ka code aur kam conditions evaluate
- Auto-config ab component scan se hota hai
- Profiles ki zaroorat nahi
@answer 2
@explain Monolithic autoconfigure jar tod ke per-technology modules bane. Conditions aur back-off ka model wahi hai.
:::
