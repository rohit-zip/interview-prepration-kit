# Spring Cloud: gateway, discovery, config, Feign

Monolith ko 15 microservices mein tod diya, ab naye sawaal khade hain: client kis URL pe jaaye? `order-service` ko `inventory-service` ka IP kaise pata chale jab pods har deploy pe naye IP lete hain? 15 services ki config ek jagah kaise badlein? Ek service ko doosri ka HTTP client likhne mein kitna boilerplate? **Spring Cloud** in sab ke liye Spring-style answers ka collection hai. Par 2026 mein ek aur sawaal utna hi important hai: **Kubernetes pe inmein se kitna sach mein chahiye?** Is chapter mein gateway, discovery, client-side load balancing, config server aur declarative HTTP clients ko internals ke saath dekhenge, aur interview ke liye ye bhi ki kab Spring Cloud *mat* lagao. Resilience (circuit breaker, retry) aur tracing [agle chapter](#/topic/spring-14) mein hain.

## Microservice building blocks

Distributed system mein kuch problems har jagah aati hain. Har ek ke liye teen tarah ke solutions milte hain: library (app ke andar), platform (Kubernetes), ya service mesh (sidecar/proxy).

| Problem | Spring Cloud (library) | Kubernetes (platform) | Service mesh / infra |
|---|---|---|---|
| Ek entry point, routing, auth, rate limit | Spring Cloud Gateway | Ingress / Gateway API (NGINX, Envoy) | Envoy, Kong, AWS API Gateway |
| Service discovery | Eureka, Consul, Zookeeper clients | `Service` + CoreDNS | Mesh control plane |
| Load balancing | Spring Cloud LoadBalancer (client-side) | `kube-proxy` (L4, server-side) | Envoy sidecar (L7) |
| Central config | Spring Cloud Config Server + Bus | ConfigMaps, Secrets | Vault, AWS Parameter Store |
| Inter-service HTTP client | OpenFeign, HTTP interface clients | | |
| Resilience (retry, circuit breaker) | Spring Cloud Circuit Breaker + Resilience4j | | Istio/Linkerd retries, outlier detection |
| Tracing | Micrometer Tracing (Sleuth ki jagah) | | Mesh telemetry |
| Messaging | Spring Cloud Stream | | Kafka, RabbitMQ |

Release train: Spring Cloud ek BOM hai jismein ye sab projects compatible versions ke saath aate hain. Boot 4 ke liye **2025.1** release train hai (Boot 3.5 ke liye 2025.0). Versions kabhi haath se mix mat karo, `spring-cloud-dependencies` BOM import karo:

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.cloud</groupId>
      <artifactId>spring-cloud-dependencies</artifactId>
      <version>2025.1.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Thoda itihaas, kyunki interviewer aksar poochta hai: purana Netflix OSS stack (Zuul 1 gateway, Ribbon load balancer, Hystrix circuit breaker) maintenance mode mein gaya aur Spring Cloud 2020.0 mein hata diya gaya. Replacements: **Spring Cloud Gateway** (Zuul ki jagah), **Spring Cloud LoadBalancer** (Ribbon ki jagah), **Resilience4j** (Hystrix ki jagah). Netflix stack se sirf **Eureka** bacha hai.

## Spring Cloud Gateway

API gateway ka concept [HLD chapter](#/topic/hld-05) mein dekha: ek entry point jo routing, auth, rate limiting, CORS, request/response rewriting jaise cross-cutting kaam services se bahar nikal deta hai. Spring Cloud Gateway (SCG) iska Spring implementation hai.

### Do variants: Server WebFlux vs Server MVC

| | Gateway Server WebFlux | Gateway Server MVC |
|---|---|---|
| Stack | Spring WebFlux + Reactor Netty (non-blocking) | Spring MVC + servlet container (Tomcat/Jetty) |
| Kab aaya | Original (2017 se) | Spring Cloud 2023.0 se |
| Concurrency model | Event loop, kam threads, bahut saari open connections | Thread per request; Java 21+ virtual threads ke saath kaafi scale |
| Filters | `GatewayFilter` / `GlobalFilter` (reactive, `Mono<Void>`) | `HandlerFilterFunction`, `before`/`after` functions (blocking style) |
| Feature set | Sabse mature, sab filters | Most filters available, kuch gaps ho sakte hain |
| Kab chuno | High fan-in gateway, streaming, WebSockets, team reactive jaanti hai | Team servlet/MVC mein comfortable, blocking libraries use karni hain, virtual threads |

Naye releases mein artifacts ke naam bhi isi split ko dikhate hain: `spring-cloud-starter-gateway-server-webflux` aur `spring-cloud-starter-gateway-server-webmvc` (purana `spring-cloud-starter-gateway` naam deprecated hai), aur YAML properties `spring.cloud.gateway.server.webflux.*` / `spring.cloud.gateway.server.webmvc.*` prefix ke neeche chali gayi hain. Purane tutorials mein `spring.cloud.gateway.routes` milega: woh pre-2025 style hai.

::: warn
WebFlux gateway ke andar **kabhi block mat karo**: filter mein JDBC call, `RestTemplate`, `Thread.sleep`, ya `.block()` event loop thread ko rok deta hai, aur Netty ke paas sirf CPU cores jitne event loop threads hote hain. 8 threads block = poora gateway ruk gaya. Blocking kaam chahiye toh MVC variant lo, ya `Schedulers.boundedElastic()` pe shift karo.
:::

### Routes, predicates, filters

Gateway ka model teen shabdon mein:

- **Route**: `id` + destination `uri` + predicates + filters.
- **Predicate**: kab ye route match hoga (path, method, header, host, query, time, weight...).
- **Filter**: request bhejne se pehle / response aane ke baad kya badalna hai.

```mermaid
flowchart LR
    C["Client"] --> HM["Gateway handler mapping: which route matches?"]
    HM --> PRE["Filters: pre (auth, rate limit, rewrite)"]
    PRE --> P["Proxy to lb://order-service"]
    P --> POST["Filters: post (headers, metrics)"]
    POST --> C
```

YAML se (WebFlux variant, naye property prefix ke saath):

```yaml
spring:
  cloud:
    gateway:
      server:
        webflux:
          routes:
            - id: orders
              uri: lb://order-service              # lb:// = resolve via discovery + LoadBalancer
              predicates:
                - Path=/api/orders/**
                - Method=GET,POST
              filters:
                - StripPrefix=1                    # /api/orders/7 -> /orders/7
                - AddRequestHeader=X-Gateway, shop-gw
                - name: CircuitBreaker
                  args:
                    name: orders
                    fallbackUri: forward:/fallback/orders
            - id: catalog-canary
              uri: lb://catalog-service-v2
              predicates:
                - Path=/api/catalog/**
                - Weight=catalog, 10               # 10% of catalog traffic
            - id: catalog-stable
              uri: lb://catalog-service
              predicates:
                - Path=/api/catalog/**
                - Weight=catalog, 90
```

Ya Java DSL se (WebFlux):

```java nocheck
@Bean
RouteLocator routes(RouteLocatorBuilder builder) {
    return builder.routes()
        .route("orders", r -> r.path("/api/orders/**")
            .and().method(HttpMethod.GET, HttpMethod.POST)
            .filters(f -> f.stripPrefix(1)
                .requestRateLimiter(c -> c.setRateLimiter(redisRateLimiter()).setKeyResolver(userKeyResolver()))
                .circuitBreaker(c -> c.setName("orders").setFallbackUri("forward:/fallback/orders"))
                .retry(retry -> retry.setRetries(2).setMethods(HttpMethod.GET)))   // retry only idempotent GETs
            .uri("lb://order-service"))
        .build();
}
```

Kaam ke predicates aur filters:

| Predicates | Filters |
|---|---|
| `Path`, `Method`, `Host`, `Header`, `Query`, `Cookie` | `StripPrefix`, `PrefixPath`, `RewritePath`, `SetPath` |
| `After` / `Before` / `Between` (time-based launch) | `AddRequestHeader`, `RemoveRequestHeader`, `SetResponseHeader`, `DedupeResponseHeader` |
| `RemoteAddr` (IP ranges) | `RequestRateLimiter`, `CircuitBreaker`, `Retry` |
| `Weight` (canary, A/B) | `TokenRelay` (OAuth2 access token downstream bhejo, [spring-12](#/topic/spring-12)) |
| `XForwardedRemoteAddr` | `RequestSize`, `SetStatus`, `ModifyRequestBody` |

**Global filters** har route pe lagte hain: logging, correlation id, auth header check.

```java nocheck
@Component
class CorrelationIdFilter implements GlobalFilter, Ordered {
    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        String id = Optional.ofNullable(exchange.getRequest().getHeaders().getFirst("X-Request-Id"))
            .orElse(UUID.randomUUID().toString());
        ServerHttpRequest req = exchange.getRequest().mutate().header("X-Request-Id", id).build();
        return chain.filter(exchange.mutate().request(req).build())
            .then(Mono.fromRunnable(() -> exchange.getResponse().getHeaders().add("X-Request-Id", id)));  // post
    }

    @Override
    public int getOrder() { return Ordered.HIGHEST_PRECEDENCE; }
}
```

`chain.filter(...)` se pehle ka code **pre**, `.then(...)` ke andar ka **post** hai. Tracing ke liye ab manual correlation id ki zaroorat kam hai (Micrometer Tracing khud `traceparent` propagate karta hai, [spring-14](#/topic/spring-14)), par pattern samajhna zaroori hai.

### Rate limiting at the gateway

`RequestRateLimiter` filter ek `RateLimiter` aur ek `KeyResolver` leta hai. Built-in `RedisRateLimiter` **token bucket** algorithm ([HLD rate limiting](#/topic/hld-20)) ek Redis Lua script se atomically chalata hai, toh gateway ke saare instances ek shared limit maante hain.

```yaml
filters:
  - name: RequestRateLimiter
    args:
      redis-rate-limiter.replenishRate: 10       # tokens added per second (steady rate)
      redis-rate-limiter.burstCapacity: 20       # bucket size (max burst)
      redis-rate-limiter.requestedTokens: 1      # cost of one request
      key-resolver: "#{@userKeyResolver}"
```

```java nocheck
@Bean
KeyResolver userKeyResolver() {
    // limit per authenticated user; fall back to client IP for anonymous traffic
    return exchange -> exchange.getPrincipal()
        .map(Principal::getName)
        .switchIfEmpty(Mono.justOrEmpty(exchange.getRequest().getRemoteAddress())
            .map(addr -> addr.getAddress().getHostAddress()));
}
```

Limit cross hui toh **429 Too Many Requests** aur `X-RateLimit-*` headers. Default key resolver principal name use karta hai; key khaali ho toh request deny hoti hai (`deny-empty-key`). Load balancer ke peeche IP chahiye toh `X-Forwarded-For` ka dhyaan rakho, warna saare users ek hi LB IP ke naam pe limit honge.

## Service discovery: Eureka

Pods aate-jaate hain, IPs badalte hain. Hardcoded `http://10.0.1.12:8080` nahi chal sakta. **Service registry** ek phone book hai: services start pe khud ko register karti hain ("main `order-service` hoon, `10.0.1.12:8080` pe"), heartbeats bhejti rehti hain, aur callers naam se instances maangte hain.

Do models:

| | Client-side discovery | Server-side discovery |
|---|---|---|
| Kaise | Caller registry se instances ki list leta hai aur **khud** ek chunta hai | Caller ek stable address (LB / DNS name) pe bhejta hai, infra instance chunta hai |
| Example | Eureka + Spring Cloud LoadBalancer | Kubernetes `Service`, AWS ALB |
| Fayda | Smart LB (zone-aware, weighted), ek hop kam | Client simple, language-agnostic |
| Nuksan | Har language mein client library chahiye | Ek extra hop/proxy, LB layer ka control kam |

### Eureka kaise kaam karta hai

```java nocheck
// registry: a separate tiny Boot app with spring-cloud-starter-netflix-eureka-server
@SpringBootApplication
@EnableEurekaServer
class RegistryApplication { public static void main(String[] a) { SpringApplication.run(RegistryApplication.class, a); } }
```

```yaml
# every service: spring-cloud-starter-netflix-eureka-client on the classpath registers automatically
spring:
  application:
    name: order-service                       # the service id others use
eureka:
  client:
    service-url:
      defaultZone: http://eureka-1:8761/eureka/,http://eureka-2:8761/eureka/
  instance:
    prefer-ip-address: true
```

Default timings (interview mein poochhe jaate hain, aur production mein "dead instance pe traffic kyun ja raha hai" isi se samajh aata hai):

| Setting | Default | Matlab |
|---|---|---|
| Lease renewal (heartbeat) | 30 s | Har instance har 30 s server ko "zinda hoon" bolta hai |
| Lease expiration | 90 s | 90 s tak heartbeat nahi aaya toh server instance hata deta hai |
| Client registry fetch | 30 s | Clients apni local copy har 30 s refresh karte hain |
| LoadBalancer cache | ~35 s | Spring Cloud LoadBalancer ki apni cache |

Sab jod do toh ek crashed instance (jo graceful shutdown pe deregister nahi kar paaya) pe **kuch minutes tak** traffic ja sakta hai. Isliye client side pe retries (doosre instance pe) aur circuit breakers zaroori hain, aur graceful shutdown pe deregister hona bhi.

**Self-preservation mode**: agar Eureka server ko achanak expected heartbeats ka bada hissa (default threshold 85%) nahi milta, toh woh maanta hai ki network partition hai, services nahi mari, aur **instances expire karna band kar deta hai**. Dashboard pe laal warning dikhti hai. Ye design choice hai: galat instances ki list dena behtar hai list khaali kar dene se. Matlab Eureka **AP** system hai ([CAP chapter](#/topic/hld-14)): consistency se zyada availability. Eureka servers aapas mein peer-to-peer replicate karte hain, koi leader nahi.

Alternatives: **Consul** (health checks, KV store, DNS interface), **Zookeeper** (CP, ephemeral nodes), aur Kubernetes pe built-in discovery.

## Client-side load balancing: Spring Cloud LoadBalancer

`lb://order-service` ya `@LoadBalanced` client ke peeche **Spring Cloud LoadBalancer** hai. Kaam: `DiscoveryClient` (Eureka/Consul/Kubernetes) se instance list lo, cache karo, aur har request pe ek instance chuno.

```java nocheck
@Configuration
class HttpClientsConfig {
    @Bean
    @LoadBalanced                                  // host part is a service id, not a DNS name
    RestClient.Builder loadBalancedRestClientBuilder() {
        return RestClient.builder();
    }
}

@Service
class InventoryGateway {
    private final RestClient client;
    InventoryGateway(@LoadBalanced RestClient.Builder builder) {
        this.client = builder.baseUrl("http://inventory-service").build();   // resolved per request
    }
    Stock stock(String sku) {
        return client.get().uri("/api/stock/{sku}", sku).retrieve().body(Stock.class);
    }
}
```

Default algorithm **round robin** hai (`RoundRobinLoadBalancer`); `RandomLoadBalancer` bhi built-in hai, aur `ServiceInstanceListSupplier` ki chain se health-check filtering, zone preference, same-instance preference (sticky), aur weighted selection add hote hain. Custom config ek service ke liye `@LoadBalancerClient(name = "inventory-service", configuration = ...)` se.

Neeche andar ka mechanism plain Java mein: ek lease-based registry (Eureka jaisi) aur round-robin chooser. Dhyaan do ki dead instance lease expire hone tak list mein rehta hai, aur retry kaise bachata hai:

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

record Instance(String id, String host, int port) {
    String url() { return "http://" + host + ":" + port; }
}

// A toy Eureka-style registry: instances renew a lease with heartbeats; expired leases are dropped.
class Registry {
    private final Map<String, Map<String, Long>> leases = new ConcurrentHashMap<>();   // service -> instanceId -> lastHeartbeat
    private final Map<String, Instance> byId = new ConcurrentHashMap<>();
    private final long leaseSeconds;

    Registry(long leaseSeconds) { this.leaseSeconds = leaseSeconds; }

    void heartbeat(String service, Instance i, long now) {
        byId.put(i.id(), i);
        leases.computeIfAbsent(service, s -> new ConcurrentHashMap<>()).put(i.id(), now);
    }

    // Sorted by id so every client sees the same order (deterministic round robin).
    List<Instance> instances(String service, long now) {
        return leases.getOrDefault(service, Map.of()).entrySet().stream()
                .filter(e -> now - e.getValue() < leaseSeconds)
                .map(e -> byId.get(e.getKey()))
                .sorted(Comparator.comparing(Instance::id))
                .toList();
    }
}

// Client-side load balancer: like Spring Cloud LoadBalancer's RoundRobinLoadBalancer, it picks from a cached list.
class RoundRobinLoadBalancer {
    private final AtomicInteger position = new AtomicInteger(0);

    Optional<Instance> choose(List<Instance> instances) {
        if (instances.isEmpty()) return Optional.empty();
        int pos = position.getAndIncrement() & Integer.MAX_VALUE;   // stay non-negative after overflow
        return Optional.of(instances.get(pos % instances.size()));
    }
}

class Main {
    public static void main(String[] args) {
        Registry registry = new Registry(90);           // lease expires 90 s after the last heartbeat
        Instance a = new Instance("orders-1", "10.0.1.11", 8080);
        Instance b = new Instance("orders-2", "10.0.1.12", 8080);
        Instance c = new Instance("orders-3", "10.0.1.13", 8080);
        for (Instance i : List.of(a, b, c)) registry.heartbeat("order-service", i, 0);

        RoundRobinLoadBalancer lb = new RoundRobinLoadBalancer();
        long now = 10;
        List<Instance> cached = registry.instances("order-service", now);
        System.out.println("t=" + now + "s discovered: " + cached.stream().map(Instance::id).toList());
        for (int req = 1; req <= 4; req++)
            System.out.println("  request " + req + " -> " + lb.choose(cached).orElseThrow().url());

        // orders-2 crashes at t=15: it stops sending heartbeats. The others renew every 30 s.
        Set<String> down = Set.of("orders-2");
        for (long t = 30; t <= 120; t += 30) {
            registry.heartbeat("order-service", a, t);
            registry.heartbeat("order-service", c, t);
        }

        // t=60: the lease has not expired yet, so the dead instance is still in the list (stale window).
        now = 60;
        cached = registry.instances("order-service", now);
        System.out.println("t=" + now + "s discovered: " + cached.stream().map(Instance::id).toList());
        Instance first = lb.choose(cached).orElseThrow();
        System.out.print("  request 5 -> " + first.id());
        if (down.contains(first.id())) {
            Instance next = lb.choose(cached).orElseThrow();        // retry on the next instance
            System.out.print(" (connection refused) -> retry -> " + next.id());
        }
        System.out.println();
        now = 120;
        cached = registry.instances("order-service", now);
        System.out.println("t=" + now + "s discovered: " + cached.stream().map(Instance::id).toList());
        for (int req = 6; req <= 9; req++)
            System.out.println("  request " + req + " -> " + lb.choose(cached).orElseThrow().url());

        System.out.println("payment-service -> " + lb.choose(registry.instances("payment-service", now))
                .map(Instance::url).orElse("503: no instances available"));
    }
}
```

```output
t=10s discovered: [orders-1, orders-2, orders-3]
  request 1 -> http://10.0.1.11:8080
  request 2 -> http://10.0.1.12:8080
  request 3 -> http://10.0.1.13:8080
  request 4 -> http://10.0.1.11:8080
t=60s discovered: [orders-1, orders-2, orders-3]
  request 5 -> orders-2 (connection refused) -> retry -> orders-3
t=120s discovered: [orders-1, orders-3]
  request 6 -> http://10.0.1.11:8080
  request 7 -> http://10.0.1.13:8080
  request 8 -> http://10.0.1.11:8080
  request 9 -> http://10.0.1.13:8080
payment-service -> 503: no instances available
```

Teen sabak:

- **`AtomicInteger` counter + modulo**: lock-free, thread-safe. `& Integer.MAX_VALUE` isliye ki 2 billion requests ke baad counter negative ho jaayega aur `%` negative index dega. Spring ka `RoundRobinLoadBalancer` bhi yahi trick use karta hai.
- **Stale window** (t=60s): `orders-2` mar chuka hai par lease abhi valid hai, toh list mein hai. Request fail hui, retry doosre instance pe gayi. Retry sirf idempotent requests pe safe hai ([idempotency chapter](#/topic/hld-17)).
- **Empty list** pe 503: Spring Cloud LoadBalancer bhi instance na mile toh 503 Service Unavailable deta hai.

### Kubernetes pe discovery kaise hoti hai

Kubernetes mein discovery platform ka kaam hai:

1. Har `Service` ko ek stable **ClusterIP** aur DNS naam milta hai: `inventory-service.shop.svc.cluster.local` (same namespace mein sirf `inventory-service`).
2. Pods ki readiness ke hisaab se **EndpointSlices** update hote hain: jo pod ready nahi, woh hat jaata hai (readiness probe fail hote hi, Eureka ke 90 s se kaafi tez).
3. `kube-proxy` (iptables/IPVS) ya eBPF-based CNI ClusterIP pe aaye **connection** ko kisi ready pod pe bhej deta hai.

Toh app mein bas `http://inventory-service:8080` likho. Na Eureka, na `@LoadBalanced`.

Ek subtle gotcha jo SDE-2 interview mein strong signal deta hai: `kube-proxy` **L4, per-connection** balancing karta hai. HTTP/1.1 keep-alive ya gRPC/HTTP2 ki long-lived connections ek baar ek pod se jud gayi toh saari requests usi pe jaati hain: naye pods ko traffic nahi milta, load uneven. Fixes: gRPC ke liye headless service + client-side LB, connection max-age, ya service mesh (Envoy L7 per-request balancing).

## Spring Cloud Config

15 services × 4 environments ki config, aur ek property badalni hai bina har service rebuild kiye. **Config Server** ek Boot app hai jo config ko Git repo (ya Vault, JDBC, filesystem) se padh ke HTTP pe serve karta hai.

```java nocheck
@SpringBootApplication
@EnableConfigServer
class ConfigServerApplication { public static void main(String[] a) { SpringApplication.run(ConfigServerApplication.class, a); } }
```

```yaml
# config server
spring:
  cloud:
    config:
      server:
        git:
          uri: https://git.shop.com/platform/config-repo
          default-label: main
          search-paths: '{application}'
```

Git repo mein `order-service.yml`, `order-service-prod.yml`, `application.yml` (sab services ke liye shared). Server endpoint pattern `/{application}/{profile}/{label}`, jaise `GET /order-service/prod/main`. Fayde: Git history = config ka audit log, PR review, rollback.

Client side (Boot 2.4+ se `bootstrap.yml` ki zaroorat nahi, `spring.config.import` hai):

```yaml
spring:
  application:
    name: order-service
  config:
    import: "optional:configserver:http://config-server:8888"   # drop "optional:" to fail fast
  cloud:
    config:
      fail-fast: true
      retry:
        max-attempts: 6
```

Secrets Git mein plain mat rakho: Config Server `{cipher}...` values (symmetric/asymmetric key se) decrypt kar sakta hai, ya backend Vault rakho.

### Refresh aur Spring Cloud Bus

Git mein value badli, ab running apps ko kaise pata chale?

- **`@RefreshScope`** + `POST /actuator/refresh`: app config dobara fetch karta hai, `Environment` update hota hai, `@ConfigurationProperties` beans rebind hote hain, aur `@RefreshScope` beans ki cache clear hoti hai (agli call pe naye values ke saath dobara bante hain). Response mein badle hue keys ki list.
- Problem: 40 instances pe ek-ek karke refresh? **Spring Cloud Bus** ek message broker (Kafka/RabbitMQ) se ek `POST /actuator/busrefresh` ko saare instances tak broadcast karta hai. Git webhook → Config Server ka `/monitor` endpoint → bus → sab refresh.

::: warn
Refresh jaadu nahi hai. `@Value` wale normal singleton beans refresh nahi hote (sirf `@RefreshScope` ya `@ConfigurationProperties` waale). `DataSource` URL ya thread pool size jaise "startup pe ek baar bane" resources live badalna risky hai. Aur config badalna bhi deploy jitna dangerous ho sakta hai: bina review ke `busrefresh` ek saath 40 instances mein galat value daal deta hai. Bahut teams "config change = rolling restart" rule rakhti hain.
:::

### Kubernetes ConfigMaps aur Secrets

Kubernetes pe aksar Config Server ki zaroorat nahi:

```yaml
# Deployment snippet: mount a ConfigMap and a Secret as files
volumes:
  - name: app-config
    configMap:
      name: order-service-config
  - name: db-secret
    secret:
      secretName: order-db
containers:
  - name: app
    volumeMounts:
      - { name: app-config, mountPath: /config }
      - { name: db-secret, mountPath: /etc/secrets/db, readOnly: true }
    env:
      - name: SPRING_CONFIG_IMPORT
        value: "optional:file:/config/application.yml,optional:configtree:/etc/secrets/db/"
```

- ConfigMap mein `application.yml` mount karo, ya env vars (`SPRING_DATASOURCE_URL`, relaxed binding) do.
- Secrets ko `configtree:` se import karo: har file ka naam property key, content value.
- **Secrets sirf Base64 hain, encrypted nahi.** etcd encryption at rest on karo, RBAC tight rakho, aur asli secrets External Secrets Operator / Vault / cloud secret manager se sync karo.
- Change propagation: volume-mounted ConfigMap file thodi der (kubelet sync, lagbhag ek minute) mein update hoti hai, **env vars kabhi nahi** (pod restart chahiye). Zyadatar teams ConfigMap change pe rolling restart karti hain (Helm checksum annotation ya Reloader jaisa tool). Spring Cloud Kubernetes ka reload feature bhi hai, par restart simpler aur predictable hai.

| | Spring Cloud Config | Kubernetes ConfigMaps/Secrets |
|---|---|---|
| Source of truth | Git repo (Config Server ke through) | K8s objects (aksar Git se GitOps: Argo CD/Flux) |
| Extra infra | Config Server (HA chahiye) + Bus broker | Kuch nahi |
| Live refresh | `@RefreshScope`, Bus | Mounted files update; aam taur pe rolling restart |
| Non-K8s / multi-platform | ✓ | ✗ |
| Secrets | `{cipher}` ya Vault backend | Secrets + external secret manager |

## OpenFeign: declarative HTTP clients

Feign ka idea: HTTP client **interface** likho, implementation Spring runtime pe bana de (JDK dynamic proxy, wahi mechanism jo [AOP chapter](#/topic/spring-05) mein dekha).

```java nocheck
@SpringBootApplication
@EnableFeignClients
class OrderServiceApplication { }

@FeignClient(name = "inventory-service", path = "/api/stock", configuration = InventoryFeignConfig.class)
interface InventoryClient {
    @GetMapping("/{sku}")
    Stock stock(@PathVariable("sku") String sku);

    @PostMapping("/reservations")
    Reservation reserve(@RequestBody ReserveRequest request);
}
```

`name` ek service id hai, toh Feign Spring Cloud LoadBalancer se instance chunta hai (bina discovery ke `url = "${inventory.url}"` do). Spring MVC wale annotations (`@GetMapping`, `@PathVariable`) hi use hote hain, isliye seekhna aasaan.

### Timeouts

Feign ke defaults (connect 10 s, read 60 s) production ke liye bahut lambe hain: downstream slow hua toh tumhare saare request threads 60 s tak latke rahenge aur tumhari service bhi gir jaayegi (cascading failure, [resilience](#/topic/hld-21)).

```yaml
spring:
  cloud:
    openfeign:
      client:
        config:
          default:
            connect-timeout: 1000
            read-timeout: 2000
            logger-level: basic
          inventory-service:          # per-client override
            read-timeout: 800
      circuitbreaker:
        enabled: true                 # wrap calls with Spring Cloud CircuitBreaker (Resilience4j)
```

### Error decoders

Default mein har non-2xx response `FeignException` ban jaata hai. Business errors ko sahi exceptions mein badalne ke liye `ErrorDecoder`:

```java nocheck
class InventoryFeignConfig {
    @Bean
    ErrorDecoder inventoryErrorDecoder() {
        ErrorDecoder fallback = new ErrorDecoder.Default();
        return (methodKey, response) -> switch (response.status()) {
            case 404 -> new SkuNotFoundException(methodKey);
            case 409 -> new OutOfStockException(methodKey);
            case 503 -> new RetryableException(503, "inventory unavailable",
                    response.request().httpMethod(), (Long) null, response.request());
            default -> fallback.decode(methodKey, response);
        };
    }

    @Bean
    RequestInterceptor tenantHeader() {
        return template -> template.header("X-Tenant", TenantContext.current());
    }
}
```

Note: `InventoryFeignConfig` pe `@Configuration` **mat** lagao agar woh component scan ke andar hai: warna uske beans saare Feign clients pe global ho jaayenge. Spring Cloud OpenFeign ka default `Retryer` retry nahi karta (`NEVER_RETRY`); retries Resilience4j se karo, controlled tareeke se.

### OpenFeign ka status

Spring Cloud team ne OpenFeign ko **feature-complete / maintenance mode** declare kiya hai: bug fixes aate hain, naye features nahi, aur naye projects ke liye Spring Framework ke **HTTP interface clients** recommend kiye jaate hain. Existing Feign code chalta rahega, par naya code likh rahe ho toh neeche wala option dekho.

## RestClient aur HTTP interface clients

Spring Framework 6.1 ne **`RestClient`** diya: `WebClient` jaisa fluent API, par synchronous (`RestTemplate` ka modern replacement). Aur Framework 6.0 se **HTTP interfaces**: Feign jaisa declarative style, bina Spring Cloud ke.

```java nocheck
@HttpExchange("/api/stock")
interface InventoryClient {
    @GetExchange("/{sku}")
    Stock stock(@PathVariable String sku);

    @PostExchange("/reservations")
    Reservation reserve(@RequestBody ReserveRequest request);
}
```

Framework 6 / Boot 3 mein proxy khud banana padta tha:

```java nocheck
@Bean
InventoryClient inventoryClient(RestClient.Builder builder) {
    HttpClient jdk = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build();
    JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(jdk);
    factory.setReadTimeout(Duration.ofSeconds(2));

    RestClient restClient = builder
        .baseUrl("http://inventory-service:8080")
        .requestFactory(factory)
        .defaultStatusHandler(status -> status.value() == 404, (req, res) -> {
            throw new SkuNotFoundException(req.getURI().getPath());
        })
        .build();
    return HttpServiceProxyFactory.builderFor(RestClientAdapter.create(restClient))
        .build()
        .createClient(InventoryClient.class);
}
```

**Framework 7 / Boot 4** mein ye boilerplate chala gaya. `@ImportHttpServices` interfaces ko **groups** mein register karta hai, Boot har group ke liye `RestClient` (ya `WebClient`) configure karke proxies beans bana deta hai:

```java nocheck
@Configuration
@ImportHttpServices(group = "inventory", types = {InventoryClient.class, ReservationClient.class})
@ImportHttpServices(group = "payments", basePackages = "com.shop.clients.payments")
class HttpClientsConfig { }

@Service
class CheckoutService {
    private final InventoryClient inventory;           // just inject it
    CheckoutService(InventoryClient inventory) { this.inventory = inventory; }
}
```

```properties
# per-group settings (check the exact property names for your Boot version)
spring.http.serviceclient.inventory.base-url=http://inventory-service:8080
spring.http.serviceclient.inventory.read-timeout=2s
spring.http.serviceclient.payments.base-url=https://payments.internal
```

Group-level customization (interceptors, OAuth2 token, status handlers) ke liye ek configurer bean hai jo har group ke client builder ko tweak karta hai. Load-balanced chahiye toh group ka builder `@LoadBalanced` wale builder se banao, ya Kubernetes DNS naam do.

| | OpenFeign | HTTP interface clients |
|---|---|---|
| Kahan se | Spring Cloud | Spring Framework core (Boot 4 auto-config) |
| Annotations | Spring MVC (`@GetMapping`) | `@HttpExchange`, `@GetExchange`... |
| Underlying client | Feign's own (pluggable: Apache HC5, OkHttp) | `RestClient` / `WebClient` (sab interceptors, observability, status handlers) |
| Reactive | ✗ | ✓ (`WebClient` adapter, `Mono`/`Flux` return types) |
| Status | Maintenance mode | Recommended for new code |
| Discovery | Built-in via `name` | `@LoadBalanced` builder ya K8s DNS |

::: interview
"Microservice se doosri microservice kaise call karte ho?" → "Naye code mein `@HttpExchange` interface + `RestClient`, Boot 4 mein `@ImportHttpServices` se register. Har client pe explicit connect/read timeouts, ek status handler jo 4xx/5xx ko domain exceptions mein badle, Resilience4j circuit breaker + bounded retry sirf idempotent calls pe, aur tracing auto-propagate hoti hai. Purane code mein OpenFeign hai jo ab maintenance mode mein hai." Timeouts ka zikr zaroor karo: wahi asli production lesson hai.
:::

## Kubernetes pe Spring Cloud: kab mat lagao

Spring Cloud ka bada hissa us zamane ka hai jab apps VMs pe chalti thi aur platform discovery/config nahi deta tha. Kubernetes pe aksar overlap hai:

| Need | K8s-native answer | Spring Cloud kab phir bhi sense banata hai |
|---|---|---|
| Discovery + LB | `Service` + DNS + kube-proxy | Smart client-side LB (zone-aware, weighted), ya mixed K8s + VM fleet |
| Config | ConfigMaps/Secrets + GitOps | Non-K8s workloads bhi hain, ya live refresh business requirement hai |
| Gateway | Ingress / Gateway API controller (NGINX, Envoy, cloud LB) | Gateway mein Java business logic chahiye: custom auth, request aggregation, BFF with `TokenRelay` |
| Retries, timeouts, mTLS | Service mesh (Istio, Linkerd) | Mesh nahi hai, ya app-level fallbacks (cached response, default value) chahiye |
| Circuit breaker with fallback logic | Mesh outlier detection (fallback nahi deta) | Resilience4j: fallback business logic app ke andar hi ho sakti hai |

Practical rule: **Kubernetes pe Eureka aur Config Server mat lagao** jab tak koi khaas wajah na ho: do extra stateful components, extra failure modes, aur double discovery (Eureka + K8s) ka confusion. Spring Cloud Gateway tab rakho jab gateway mein Spring code likhna ho (BFF, custom filters). Resilience4j aur HTTP interface clients library hain, platform ka overlap nahi, toh woh lagbhag hamesha useful hain. Spring Cloud Kubernetes ek beech ka raasta hai: `DiscoveryClient` aur config K8s API se, Spring abstractions ke saath.

Ek bhi duplicate mat banao: mesh retries + Resilience4j retries + Feign retries + gateway retries = ek failure pe 3 × 3 × 3 × 3 = 81 calls. Retry ek hi layer pe, aur woh bhi budget ke saath.

## Quick recap

- Netflix stack ka replacement: Zuul → Spring Cloud Gateway, Ribbon → Spring Cloud LoadBalancer, Hystrix → Resilience4j. Eureka bacha hai. Versions ke liye release train BOM (Boot 4 ↔ 2025.1).
- Gateway = routes (id, uri) + predicates (Path, Method, Host, Weight...) + filters (StripPrefix, RewritePath, RequestRateLimiter, CircuitBreaker, Retry, TokenRelay) + global filters. WebFlux variant (Netty, non-blocking, kabhi block mat karo) vs MVC variant (servlet, virtual threads).
- `RedisRateLimiter` = distributed token bucket (replenishRate, burstCapacity) + `KeyResolver`; limit pe 429.
- Eureka: heartbeat 30 s, expiry 90 s, client fetch 30 s → dead instance pe minutes tak traffic possible; self-preservation = AP behaviour.
- Spring Cloud LoadBalancer: `lb://` aur `@LoadBalanced`, default round robin, list caching; stale instances ke liye retries + circuit breakers.
- Kubernetes: Service + DNS + EndpointSlices + kube-proxy = server-side discovery, per-connection L4 (HTTP/2 / gRPC uneven load ka gotcha).
- Config Server (Git/Vault backend, `spring.config.import=configserver:`), `@RefreshScope` + `/actuator/refresh`, Bus se broadcast. K8s pe ConfigMaps/Secrets + `configtree:`; Secrets sirf Base64.
- OpenFeign: declarative, LoadBalancer-aware, `ErrorDecoder`, timeouts zaroor set karo; ab maintenance mode.
- Naya code: `RestClient` + `@HttpExchange` interfaces; Boot 4 `@ImportHttpServices` groups + properties.
- K8s pe Eureka/Config Server aksar redundant; retries ek hi layer pe.

::: card
@q Netflix OSS ke components kis cheez se replace hue Spring Cloud mein?
@a Zuul 1 → Spring Cloud Gateway, Ribbon → Spring Cloud LoadBalancer, Hystrix → Resilience4j (Spring Cloud Circuit Breaker ke through). Ye Spring Cloud 2020.0 mein hata diye gaye. Netflix stack se sirf Eureka abhi bhi supported hai.
:::

::: card
@q Spring Cloud Gateway mein route, predicate aur filter kya hain?
@a Route = id + destination uri + predicates + filters. Predicate decide karta hai request is route se match hogi ya nahi (Path, Method, Host, Header, Weight...). Filter request bhejne se pehle ya response ke baad usse modify karta hai (StripPrefix, AddRequestHeader, RequestRateLimiter, CircuitBreaker, Retry, TokenRelay).
:::

::: card
@q Gateway Server WebFlux aur Server MVC mein kya farak hai?
@a WebFlux variant Reactor Netty pe non-blocking hai: kam threads, bahut saari connections, par filter mein blocking call event loop rok deti hai. MVC variant servlet stack pe thread-per-request hai, blocking libraries chal jaati hain aur virtual threads ke saath achha scale hota hai. Team ke stack aur blocking needs ke hisaab se chuno.
:::

::: card
@q WebFlux gateway ke filter mein JDBC call kyun nahi karni chahiye?
@a Netty ke event loop threads lagbhag CPU cores jitne hote hain aur sab requests unhi pe multiplex hoti hain. Blocking call ek event loop thread ko rok deti hai; kuch blocking calls se poora gateway ruk jaata hai. Blocking kaam `boundedElastic` scheduler pe bhejo ya MVC variant lo.
:::

::: card
@q Gateway pe distributed rate limiting kaise hota hai?
@a `RequestRateLimiter` filter + `RedisRateLimiter`: token bucket Redis Lua script se atomically chalta hai, toh saare gateway instances ek shared limit maante hain. `replenishRate` steady rate, `burstCapacity` bucket size, aur `KeyResolver` decide karta hai limit kis cheez pe (user, IP, API key). Limit pe 429.
:::

::: card
@q Client-side aur server-side discovery mein farak?
@a Client-side mein caller registry (Eureka) se instances ki list leke khud ek chunta hai (Spring Cloud LoadBalancer): ek hop kam, smart LB, par har language mein library chahiye. Server-side mein caller ek stable address (K8s Service, ALB) pe bhejta hai aur infra instance chunta hai: client simple, ek layer extra.
:::

::: card
@q Eureka ki default timings kya hain aur iska practical asar?
@a Heartbeat 30 s, lease expiry 90 s, client registry fetch 30 s, upar se LoadBalancer cache. Crash hua instance jo deregister nahi kar paaya, uspe kuch minutes tak traffic ja sakta hai. Isliye retries doosre instance pe aur circuit breakers zaroori hain.
:::

::: card
@q Eureka self-preservation mode kya hai?
@a Jab server ko expected heartbeats ka bada hissa (default 85% threshold se kam) milna band ho jaaye, toh woh network partition maan ke instances expire karna rok deta hai. Stale list dena khaali list se behtar maana gaya hai: Eureka AP system hai.
:::

::: card
@q Round-robin load balancer thread-safe aur overflow-safe kaise banate ho?
@a `AtomicInteger.getAndIncrement()` se lock-free counter, aur `& Integer.MAX_VALUE` se non-negative rakho, phir `% instances.size()`. Bina mask ke counter overflow ke baad negative index deta. Spring ka `RoundRobinLoadBalancer` bhi yahi karta hai.
:::

::: card
@q Kubernetes mein service discovery kaise hoti hai?
@a Har `Service` ko stable ClusterIP aur DNS naam milta hai, ready pods EndpointSlices mein track hote hain (readiness probe fail = turant bahar), aur kube-proxy ya eBPF CNI connection ko kisi ready pod pe bhejta hai. App bas `http://service-name:port` call karti hai.
:::

::: card
@q Kubernetes Service ke saath gRPC ya HTTP/2 mein load uneven kyun hota hai?
@a kube-proxy L4 pe per-connection balance karta hai. HTTP/2/gRPC ek long-lived connection pe saari requests multiplex karte hain, toh woh connection jis pod se juda, saari requests wahin. Fix: headless service + client-side LB, connection max-age, ya service mesh ka L7 per-request balancing.
:::

::: card
@q Spring Cloud Config Server kaise kaam karta hai?
@a Ek Boot app (`@EnableConfigServer`) jo Git/Vault/JDBC se config padh ke `/{application}/{profile}/{label}` pe serve karta hai. Clients `spring.config.import=configserver:...` se startup pe config lete hain. Git ki wajah se audit, review aur rollback free milta hai; secrets `{cipher}` ya Vault se.
:::

::: card
@q `@RefreshScope` aur `/actuator/refresh` kya karte hain, aur limitations?
@a Refresh config dobara laata hai, `Environment` update karta hai, `@ConfigurationProperties` rebind karta hai aur `@RefreshScope` beans ko agli call pe naye values ke saath dobara banata hai. Normal singleton ke `@Value` fields update nahi hote, aur startup resources (DataSource, pools) live badalna risky hai. Bus saare instances tak broadcast karta hai.
:::

::: card
@q Kubernetes Secrets kitne secure hain?
@a Default mein sirf Base64 encoded hain, encrypted nahi. etcd encryption at rest, tight RBAC, aur External Secrets Operator / Vault / cloud secret manager se sync karna chahiye. Env vars mein diye secrets pod restart ke bina update nahi hote; mounted files thodi der mein update hoti hain.
:::

::: card
@q OpenFeign mein timeouts aur error handling kaise karte ho?
@a `spring.cloud.openfeign.client.config.<name>.connect-timeout/read-timeout` set karo, kyunki defaults (10 s / 60 s) bahut lambe hain aur cascading failure laate hain. `ErrorDecoder` bean non-2xx responses ko domain exceptions (404 → NotFound, 503 → RetryableException) mein badalta hai. Retries Resilience4j se, controlled.
:::

::: card
@q Naye code mein OpenFeign ya HTTP interface clients?
@a HTTP interface clients (`@HttpExchange` + `RestClient`/`WebClient`). OpenFeign maintenance mode mein hai. HTTP interfaces Framework core mein hain, reactive support hai, `RestClient` ke interceptors, observability aur status handlers milte hain, aur Boot 4 mein `@ImportHttpServices` se groups mein auto-configure hote hain.
:::

::: card
@q Boot 4 mein `@ImportHttpServices` kya karta hai?
@a `@HttpExchange` interfaces ko named groups mein register karta hai. Boot har group ke liye ek configured `RestClient` (base URL, timeouts properties se) banata hai aur interfaces ke proxies beans bana deta hai, toh tum bas interface inject karte ho. Pehle `HttpServiceProxyFactory` ka boilerplate haath se likhna padta tha.
:::

::: card
@q Kubernetes pe Spring Cloud ke kaunse parts skip kar sakte ho?
@a Aksar Eureka (K8s Service + DNS), Config Server (ConfigMaps/Secrets + GitOps), aur kabhi gateway (Ingress / Gateway API). Rakhne layak: Resilience4j (app-level fallbacks), HTTP interface clients, aur Spring Cloud Gateway agar gateway mein Java logic (BFF, TokenRelay, custom filters) chahiye.
:::

::: card
@q Retries kitni layers pe lagane chahiye?
@a Ek hi layer pe, budget ke saath. Gateway, mesh, Feign aur Resilience4j sab 3-3 retry karein toh ek failure 81 calls ban jaata hai aur struggling service ko aur maarta hai. Retry sirf idempotent operations pe, exponential backoff + jitter ke saath.
:::

::: quiz
@q Netflix Ribbon ki jagah Spring Cloud mein kya aaya?
@options
- Spring Cloud Gateway
- Spring Cloud LoadBalancer
- Resilience4j
- Eureka
@answer 2
@explain Ribbon client-side load balancer tha; uski jagah Spring Cloud LoadBalancer aaya. Gateway ne Zuul ko, Resilience4j ne Hystrix ko replace kiya, aur Eureka khud abhi bhi supported hai.
:::

::: quiz
@q Spring Cloud Gateway (WebFlux) ke ek custom filter mein JDBC se user ka plan padha jaata hai. Load test mein kuch sau RPS pe gateway freeze ho jaata hai. Sabse likely wajah?
@options
- Redis rate limiter slow hai
- Blocking JDBC call Netty ke chhote event loop threads ko rok rahi hai
- Route predicates bahut zyada hain
- Eureka cache stale hai
@answer 2
@explain WebFlux gateway mein event loop threads kam hote hain aur sab requests unhi pe chalti hain. Blocking call unhe rok deti hai. Fix: reactive/non-blocking access, `boundedElastic` pe shift, ya MVC variant.
:::

::: quiz
@q `RedisRateLimiter` mein `replenishRate: 10`, `burstCapacity: 20`. Bucket poora bhara hai aur ek client ek hi second mein 30 requests bhejta hai. Kya hoga?
@options
- Saari 30 allow
- Lagbhag 20 allow, baaki 429
- Sirf 10 allow
- Saari reject, kyunki rate cross hua
@answer 2
@explain Token bucket mein burst capacity tak tokens jama ho sakte hain, toh bhara bucket 20 requests ek saath allow karta hai (us second mein refill se thode aur ho sakte hain). Baaki ko 429.
:::

::: quiz
@q Eureka default settings ke saath ek instance kill -9 se mara (deregister nahi kar paaya). Uspe traffic aana kab tak band hoga?
@options
- Turant
- Lagbhag 1 second mein
- Kuch minutes tak lag sakte hain (90 s lease expiry + client fetch + LB cache)
- Kabhi nahi, manually hatana padega
@answer 3
@explain Server 90 s tak heartbeat ka wait karta hai, clients 30 s pe registry refresh karte hain, aur LoadBalancer ki apni cache hai. Isliye retries doosre instance pe aur circuit breakers zaroori hain.
:::

::: quiz
@q Eureka server achanak bahut saare heartbeats miss karta hai aur instances expire karna band kar deta hai. Ye kya hai?
@options
- Bug, server crash hone wala hai
- Self-preservation mode: partition maan ke stale list rakhna, availability over consistency
- Leader election chal rahi hai
- Rate limiting
@answer 2
@explain Eureka AP system hai. Expected heartbeats ke threshold se neeche girne pe woh maanta hai ki network ki problem hai, services ki nahi, aur list khaali karne ki jagah stale list deta hai.
:::

::: quiz
@q Kubernetes pe gRPC service ke 5 pods hain, par saara load 1 pod pe ja raha hai. Sabse likely wajah?
@options
- Readiness probes fail ho rahe hain
- kube-proxy per-connection balance karta hai aur gRPC ek long-lived HTTP/2 connection pe saari requests bhejta hai
- DNS cache 24 ghante ka hai
- ConfigMap galat hai
@answer 2
@explain L4 balancing connection ke level pe hoti hai. HTTP/2 multiplexing se ek connection = saari requests ek pod pe. Headless service + client-side LB ya mesh ka L7 balancing chahiye.
:::

::: quiz
@q Git mein `order-service.yml` ki ek property badli aur `/actuator/refresh` call hua. Kaunsa bean naya value **nahi** dekhega?
@options
- `@ConfigurationProperties` bean
- `@RefreshScope` bean jismein `@Value` hai
- Normal singleton bean jismein `@Value` field hai
- `Environment` se `getProperty` karne wala code
@answer 3
@explain Normal singleton ka `@Value` startup pe ek baar inject hota hai aur refresh pe dobara nahi. `@ConfigurationProperties` rebind hote hain, `@RefreshScope` beans dobara bante hain, aur `Environment` khud update hota hai.
:::

::: quiz
@q Spring Cloud OpenFeign ka default read timeout bahut lamba (60 s) chhod diya aur downstream slow ho gaya. Kya hoga?
@options
- Kuch nahi, Feign khud retry kar lega
- Caller ke request threads lambe time tak block rahenge, pool exhaust hoga aur caller bhi gir sakta hai (cascading failure)
- Feign turant fallback dega
- Downstream ko 429 milega
@answer 2
@explain Lamba timeout = har slow call ek thread ko lambe time tak pakde rakhti hai. Threads khatam hote hi caller bhi requests serve nahi kar paata. Chhote, explicit timeouts + circuit breaker lagao.
:::

::: quiz
@q Spring Boot 4 mein naye inter-service HTTP client ke liye recommended approach?
@options
- `RestTemplate`
- OpenFeign, kyunki woh naye features le raha hai
- `@HttpExchange` interface, `@ImportHttpServices` se group mein register
- Har call ke liye `HttpURLConnection`
@answer 3
@explain HTTP interface clients Framework core mein hain aur Boot 4 unhe `@ImportHttpServices` groups se auto-configure karta hai. OpenFeign maintenance mode mein hai aur `RestTemplate` purana API hai.
:::

::: quiz
@q Ek team Kubernetes pe hai, GitOps (Argo CD) use karti hai, aur Istio mesh hai. Kaunsa Spring Cloud component sabse zyada redundant hai?
@options
- Resilience4j fallback logic
- HTTP interface clients
- Eureka server
- Micrometer Tracing
@answer 3
@explain K8s Service + DNS discovery already deta hai, aur Eureka ek extra stateful component aur double discovery laata hai. Fallback logic, HTTP clients aur tracing app-level cheezein hain jo platform replace nahi karta.
:::
