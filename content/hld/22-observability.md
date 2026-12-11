# Observability: logs, metrics, traces

Raat ke 2 baje PagerDuty bajta hai: "checkout p99 latency 4 second". Tumhare paas 40 microservices hain, 300 pods, teen databases, Kafka aur do third-party payment gateways. Problem kahan hai? Agar tumhare paas sirf "CPU 60%" wala dashboard hai, toh tum agle do ghante pods restart karte rahoge aur pray karoge. Agar tumhare system mein achhi **observability** hai, toh 5 minute mein dikh jaayega: "sirf UPI wale payments slow hain, sirf ek gateway ke saath, aur woh bhi jab se 1:40 pe naya version deploy hua."

Ye chapter usi "5 minute" wali capability ke baare mein hai: **logs, metrics aur traces** (teen pillars), kya measure karna hai (golden signals, RED, USE), percentiles kyun averages se behtar hain, SLI/SLO/SLA aur error budgets, alerting jo raat ko faltu na jagaaye, distributed tracing, aur OpenTelemetry / Prometheus / Grafana ka basic stack. HLD interview mein har design ke end mein "isko monitor kaise karoge?" aata hai, aur [hld-d21](#/topic/hld-d21) (Metrics & Monitoring System) poora isi pe hai. [hld-21](#/topic/hld-21) ke timeouts, retries aur circuit breakers bhi tabhi kaam ke hain jab tumhe dikhe ki woh trigger ho rahe hain.

## Monitoring vs observability

Dono shabd aksar ek hi matlab mein bole jaate hain, par fark samajhna interview mein achha signal hai.

**Monitoring** = pehle se pata sawaalon ke jawab. Tumne socha "CPU 90% ke upar gaya toh bura hai", "error rate 1% se upar gaya toh bura hai", aur uske dashboards aur alerts bana diye. Ye **known unknowns** hain: pata hai kya galat ho sakta hai, bas kab hoga woh nahi pata.

**Observability** = system ke bahar se nikle data (telemetry) se **naye sawaal** poochh paana, bina naya code deploy kiye. "Sirf Android app version 8.3.1 ke users, sirf Chennai region mein, sirf jinke cart mein 10+ items hain, unka checkout slow kyun hai?" Ye sawaal tumne pehle kabhi socha nahi tha. Ye **unknown unknowns** hain. Iske liye data mein bahut saare dimensions (user, region, app version, endpoint, gateway...) chahiye, aur aise tools jo un dimensions pe slice and dice kar sakein.

| | Monitoring | Observability |
|---|---|---|
| Sawaal | Pehle se tay ("CPU high hai?") | Naye, ad-hoc ("ye wale users slow kyun?") |
| Data | Pre-aggregated metrics, fixed dashboards | Rich, high-cardinality events, traces, logs |
| Batata hai | **Kuch** galat hai | **Kya** aur **kyun** galat hai |
| Example | "Error rate 5%" alert | "Errors sirf gateway B ke timeout se, deploy v142 ke baad" |

Ek line mein: monitoring observability ka subset hai. Monitoring alert bajata hai; observability debug karne deti hai. Dono chahiye.

### Teen pillars

| Signal | Kya hai | Kis sawaal ka jawab | Cost | Example tools |
|---|---|---|---|---|
| **Logs** | Discrete events, text ya JSON, timestamp ke saath | "Is request ke saath exactly kya hua?" | Bahut mehenga at scale (volume) | ELK / OpenSearch, Grafana Loki, Splunk, CloudWatch Logs |
| **Metrics** | Numbers over time (time series), aggregated | "Kitna? Kitni tezi se? Trend kya hai?" | Sasta (fixed size per series) | Prometheus, Grafana Mimir, Datadog, CloudWatch |
| **Traces** | Ek request ka poore system mein safar (spans ka tree) | "Request **kahan** slow hui, kis service mein?" | Medium (sampling se control) | Jaeger, Zipkin, Grafana Tempo, AWS X-Ray |

Debugging ka typical flow teeno ko jodta hai: **metric** alert bajata hai (p99 badha) → **trace** dikhata hai ki kaunsi service ya DB call slow hai → **logs** (usi trace id ke) batate hain exact error ya stack trace.

```mermaid
flowchart LR
    M["Metrics: p99 spiked at 01:42"] --> T["Traces: slow span = payment-gw call"]
    T --> L["Logs (same trace_id): 'gateway B timeout after 3000 ms'"]
    L --> F["Fix: shift traffic to gateway A, rollback v142"]
```

::: note
Ek modern soch hai "wide events" (Honeycomb jaise tools ka approach): har request ke liye ek hi bada structured event, jisme 50–200 fields hon (user id, endpoint, latency, DB time, cache hit, feature flags, version...). Usi se metrics bhi nikal lo, debugging bhi kar lo. Teen pillars galat nahi hain, bas yaad rakho ki pillars ka maqsad ek hi hai: production mein kya ho raha hai, ye samajhna.
:::

## Logs

Log sabse purana aur sabse natural signal hai: code mein `log.info(...)` likha aur ho gaya. Par 200 pods pe, 10,000 requests/second pe, logs jaldi hi sabse mehenga aur sabse kam useful cheez ban jaate hain, agar design soch ke na kiya ho.

### Structured logging: text nahi, JSON

Purana style:

```text
2026-12-11 01:42:13 INFO  Payment failed for order 98123 user 5521 after 3012ms
```

Insaan ke liye padhne mein theek, machine ke liye kachra. "Saare failed payments jinka latency > 2000 ms tha" dhoondhne ke liye regex likhna padega, aur message ka format kisi developer ne badla toh regex toot gaya.

Structured style (ek line, ek JSON object):

```json
{"ts":"2026-12-11T01:42:13.120Z","level":"INFO","service":"payment","version":"v142",
 "trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","span_id":"00f067aa0ba902b7",
 "event":"payment_failed","order_id":98123,"user_id":5521,"gateway":"B",
 "latency_ms":3012,"error":"GatewayTimeout"}
```

Ab query seedhi hai: `event = payment_failed AND gateway = B AND latency_ms > 2000`. Fields indexed hain, filter aur group-by fast hain.

Rules jo production mein kaam aate hain:

- **Ek event ek line.** Multi-line stack traces log shipper ke liye sar dard hain; JSON mein `stack_trace` field ke andar daalo.
- **Fixed field names.** Har service `user_id` bole, koi `userId`, koi `uid` nahi. Ek common schema (jaise Elastic Common Schema, ya OpenTelemetry ke semantic conventions) follow karo.
- **Message mein values mat ghusao.** `"event":"payment_failed"` + alag fields, na ki `"Payment failed for order 98123"`. Same event type ka count nikaalna aasaan.
- **Har log mein service, version, environment, host/pod, trace_id.** Bina inke log ek bina address ka khat hai.

Spring Boot 3.4 se structured logging built-in hai: `logging.structured.format.console=ecs` (ya `logstash`, `gelf`) set karo aur console output JSON ban jaata hai. Purane versions mein `logstash-logback-encoder` library yahi kaam karti thi.

### Log levels aur unka matlab

| Level | Kab | Production mein |
|---|---|---|
| `ERROR` | Kuch toota, request fail hui, kisi ko dekhna padega | On, har ek ko investigate karna chahiye |
| `WARN` | Kuch ajeeb, par system ne sambhal liya (retry succeeded, fallback use hua) | On |
| `INFO` | Business milestones: order placed, payment captured, job started/finished | On, par har request pe 10 INFO lines mat likho |
| `DEBUG` | Developer ke liye detail: intermediate values, branch decisions | Off by default; ek service ya ek user ke liye dynamically on |
| `TRACE` | Har chhoti cheez | Almost kabhi nahi |

Do practical baatein:

1. **ERROR ka inflation mat karo.** Agar user ne galat password daala aur tumne `ERROR` log kiya, toh asli errors us shor mein kho jaayenge. User ki galti (4xx) generally `INFO` / `WARN` hai, system ki galti (5xx) `ERROR`.
2. **Runtime pe level badalna aana chahiye.** Spring Boot Actuator ka `/actuator/loggers` endpoint bina restart ke ek package ka level `DEBUG` kar deta hai. Incident ke time kaam aata hai, phir wapas `INFO`.

### Correlation ID / trace ID

Ek user request API gateway → order-service → inventory-service → payment-service se guzri. Har service apne logs alag likhti hai, alag pods pe. Ek request ke saare logs kaise jodoge? **Har request ko ek unique ID do, aur woh har hop pe aage pass karo.** Gateway pe banao (ya client se aaye toh wahi lo), HTTP header mein bhejo, Kafka message ke headers mein bhejo, aur har log line mein daalo.

Pehle log `X-Request-ID` / `X-Correlation-ID` jaise custom headers use karte the. Aaj standard tareeka **W3C `traceparent` header** hai (tracing section mein detail), aur trace ID hi correlation ID ka kaam karta hai. Java mein iske liye SLF4J ka **MDC (Mapped Diagnostic Context)** hai: ek thread-local map jiske values har log line mein apne aap jud jaate hain.

```java nocheck
// Servlet filter: take the incoming id (or create one), put it in MDC, always clean up.
@Component
class CorrelationIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String id = Optional.ofNullable(req.getHeader("X-Request-ID")).orElse(UUID.randomUUID().toString());
        MDC.put("request_id", id);
        res.setHeader("X-Request-ID", id);           // client can quote it in a support ticket
        try {
            chain.doFilter(req, res);
        } finally {
            MDC.remove("request_id");                // thread pools reuse threads: never leak it
        }
    }
}
```

Teen traps:

- **`finally` mein clean karo.** Thread pool ka thread agli request mein purana ID le jaayega, aur logs galat request se jud jaayenge.
- **Async boundaries.** `@Async`, `CompletableFuture`, executor pe task bheja toh MDC (thread-local) naye thread mein nahi jaata. Task decorator ya context propagation library chahiye. Micrometer Tracing aur OpenTelemetry Java agent ye kaam khud karte hain, isliye haath se MDC ki jagah inhe use karna better hai.
- **Kafka / queues.** Producer ko ID message header mein daalna padega, consumer ko wahan se nikaal ke MDC mein. Warna async flows ka trace wahin toot jaata hai.

### Logs ka kharcha: numbers se socho

Logging free lagti hai kyunki likhna ek line hai. Bill aata hai baad mein. Rough math ([hld-07](#/topic/hld-07) style):

```text
10,000 requests/s × 5 log lines/request × ~1 KB/line = 50 MB/s
50 MB/s × 86,400 s/day ≈ 4.3 TB/day
30 days retention + indexing overhead + replicas  →  ~200+ TB stored
```

Managed log platforms aksar ingestion pe per-GB charge karte hain, aur kai companies ka logging bill unke compute bill ke barabar pahunch jaata hai. Control kaise karein:

- **Har request pe ek summary log** (wide event) better hai bajaye 10 chhoti INFO lines ke.
- **Success ko sample karo, failure ko poora rakho.** 1% successful requests log karo, 100% errors aur slow requests.
- **Retention tiers**: last 7 din hot storage (fast search), 30–90 din cheap object storage (S3), compliance ke liye archive.
- **DEBUG off** production mein, sirf zaroorat pe.
- **Metrics se jo pata chal sakta hai, uske liye log mat likho.** "Request served in 23 ms" har request pe likhna galat hai; woh ek histogram metric hai.

::: warn
Logs mein **secrets aur PII kabhi nahi**: passwords, OTP, full card number, Aadhaar, access tokens, full request bodies with personal data. Logs bahut logon tak pahunchte hain (developers, vendors, backup tapes) aur rarely encrypt hote hain. Masking filter lagao (card ke last 4 digits theek hain), aur `toString()` mein sensitive fields mat daalo. Ek leaked token log line ek security incident hai.
:::

### Log pipeline

```mermaid
flowchart LR
    A["App pods: JSON to stdout"] --> B["Node agent (Fluent Bit / Vector / OTel Collector)"]
    B --> K["Kafka (buffer, optional)"]
    K --> S["Store + index (OpenSearch / Loki)"]
    S --> G["Search UI (Kibana / Grafana)"]
```

App seedha log server ko call nahi karta (log server slow hua toh app slow). App bas **stdout** pe likhta hai (Kubernetes ka standard), node pe ek agent files tail karke aage bhejta hai. Bade setups mein beech mein Kafka buffer hota hai taaki storage cluster slow ho toh logs drop na hon. Elasticsearch / OpenSearch har field index karte hain (search fast, storage mehenga); Loki sirf labels index karta hai aur log text compressed chunks mein rakhta hai (storage sasta, full-text search slow). Ye wahi inverted index hai jo [hld-25](#/topic/hld-25) mein padhoge.

## Metrics

Metric = ek naam + kuch labels + time ke saath values. Example:

```text
http_server_requests_seconds_count{service="checkout", method="POST", uri="/orders", status="200"}  → 1,284,551
```

Har unique (naam + labels) combination ek **time series** hai. Metrics ka magic: chahe 1 request aaye ya 1 lakh, ek series ka size same rehta hai (har 15 second pe ek number). Isliye metrics logs se hazaron guna saste hain aur unpe alerts lagana aasaan hai. Cost: detail chali jaati hai. Metric batata hai "500 errors aaye", woh nahi batata "kis user ko, kyun".

### Metric types

| Type | Kya hai | Example | Kaise padhte hain |
|---|---|---|---|
| **Counter** | Sirf badhta hai (restart pe 0 se) | Total requests, total errors, bytes sent | Hamesha **rate** nikaalo: requests/second. Raw value ka koi matlab nahi |
| **Gauge** | Upar neeche jaata hai, "abhi kitna" | Queue length, active connections, heap used, temperature | Current value, min/max/avg over time |
| **Histogram** | Values ko fixed buckets mein ginta hai (+ sum + count) | Request latency, response size | Percentiles (approx) server side, kai instances ko **merge** kar sakte ho |
| **Summary** | Client khud percentiles nikaal ke bhejta hai | Latency p50/p90/p99 per instance | Exact-ish per instance, par **instances ke beech aggregate nahi ho sakta** |

Counter ke baare mein ek galti bahut common hai: "error counter 5,000 hai, toh alert karo." 5,000 errors pichle 3 mahine mein aaye ya pichle 1 minute mein? Counter ka **rate** dekho: `rate(errors_total[5m])`. Aur counter ko gauge mat banao (har minute reset karke) kyunki restart aur scrape miss hone pe data galat hoga; Prometheus ka `rate()` counter resets ko khud handle karta hai.

Histogram vs summary interview mein poochha jaata hai. Short answer: **histogram default chuno**, kyunki 50 pods ke histograms ko bucket-wise jod ke poori service ka p99 nikaal sakte ho. Summary har pod ka apna p99 deta hai, aur do p99s ka average p99 nahi hota (neeche demo mein dekho). Histogram ka nuksaan: percentile approx hai (bucket boundaries jitna accurate), isliye buckets apne SLO ke aas paas rakho (jaise SLO 300 ms hai toh 250, 300, 400 ms buckets zaroor). Naye Prometheus versions mein **native histograms** bhi hain jo automatically exponential buckets rakhte hain aur ye manual bucket tuning ka dard kam karte hain.

### Prometheus ka model: pull

Prometheus har 15–30 second pe har target ke `/metrics` endpoint ko HTTP se **scrape** (pull) karta hai. Targets Kubernetes service discovery se milte hain. Spring Boot mein Micrometer + Actuator `/actuator/prometheus` endpoint de deta hai.

```text
# HELP http_server_requests_seconds Duration of HTTP server requests
# TYPE http_server_requests_seconds histogram
http_server_requests_seconds_bucket{uri="/orders",status="200",le="0.1"}  9120
http_server_requests_seconds_bucket{uri="/orders",status="200",le="0.25"} 9870
http_server_requests_seconds_bucket{uri="/orders",status="200",le="+Inf"} 10000
http_server_requests_seconds_sum{uri="/orders",status="200"}   812.4
http_server_requests_seconds_count{uri="/orders",status="200"} 10000
```

Pull ke fayde: Prometheus khud decide karta hai kab aur kitna load lena hai, target down hai toh turant pata (`up == 0`), aur app ko collector ka address nahi pata hona chahiye. Nuksaan: short-lived jobs (batch, Lambda) scrape se pehle khatam ho jaate hain; unke liye Pushgateway ya push-based OTLP. Datadog, CloudWatch aur OpenTelemetry (OTLP) mostly **push** model hain. Dono chalte hain; fark operational hai.

Kuch PromQL jo har jagah dikhti hai:

```text
# Requests per second, per endpoint (counter -> rate)
sum by (uri) (rate(http_server_requests_seconds_count[5m]))

# Error ratio: 5xx / all
sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m]))
  / sum(rate(http_server_requests_seconds_count[5m]))

# p99 latency across ALL pods: merge buckets first, then compute the quantile
histogram_quantile(0.99, sum by (le) (rate(http_server_requests_seconds_bucket[5m])))
```

Teesri query pe dhyan do: `sum by (le)` pehle saare pods ke buckets jodta hai, phir quantile nikalta hai. Yahi "histograms merge ho sakte hain" ka matlab hai.

Single Prometheus server ek machine hai: retention aur scale limited. Bade setups mein long-term storage aur global view ke liye Thanos, Grafana Mimir, Cortex ya VictoriaMetrics, ya managed services. Ye poora system design karna [hld-d21](#/topic/hld-d21) hai.

### Spring Boot mein custom metrics

```java nocheck
@Service
class PaymentService {
    private final Counter failures;
    private final Timer gatewayTimer;

    PaymentService(MeterRegistry registry) {
        this.failures = Counter.builder("payments_failed_total")
                .tag("reason", "gateway_timeout")            // low-cardinality tag only
                .register(registry);
        this.gatewayTimer = Timer.builder("payment_gateway_latency")
                .publishPercentileHistogram()                // export buckets, not client-side quantiles
                .serviceLevelObjectives(Duration.ofMillis(300), Duration.ofSeconds(1))
                .register(registry);
    }

    PaymentResult charge(Order order) {
        return gatewayTimer.record(() -> gateway.charge(order));
    }
}
```

### Cardinality explosion

Ye metrics ka sabse bada production trap hai, aur interview mein naam lena achha lagta hai.

Har unique label combination = ek alag time series. Series count = har label ke unique values ka **product**:

```text
http_requests_total{service, endpoint, method, status}
  10 services × 50 endpoints × 4 methods × 10 status codes = 20,000 series   ← fine

Ab kisi ne label add kiya: user_id (1 crore users)
  20,000 × 1,00,00,000 = 2 × 10^11 series   ← Prometheus dies
```

Har series ke liye memory (index, recent samples) chahiye; Prometheus jaise TSDB ki memory roughly active series ke proportional hoti hai. Lakhs se karodon series pe memory phat jaati hai, queries slow, aur managed vendors per-series charge karte hain toh bill phat jaata hai.

**Rule: labels mein sirf bounded, chhote sets.** Theek: service, endpoint (template `/orders/{id}`, raw path `/orders/98123` nahi!), method, status class, region, version. Galat: user_id, order_id, email, raw URL, full error message, trace_id, timestamp.

Jo high-cardinality detail chahiye (kaunsa user?), woh **logs aur traces** mein jaati hai, metrics mein nahi. Metric aur trace ko jodne ke liye **exemplars** hain: histogram bucket ke saath ek sample trace id attach hota hai, toh Grafana mein latency spike pe click karke seedha ek slow trace khul jaata hai.

::: interview
"Har user ki latency track karni hai" sun ke `user_id` label mat lagao. Bolo: "Metrics mein user_id label cardinality explosion karega. Aggregate latency metrics endpoint + region level pe rakhunga; per-user debugging ke liye trace aur structured logs mein user_id field hogi, aur metric se trace pe exemplar se jaayenge."
:::

## Kya measure karein: golden signals, RED, USE

Metrics ka tool mil gaya, ab sawaal hai **kaunse** metrics. Teen famous checklists hain, aur teeno ek doosre ke complement hain.

### Four golden signals (Google SRE book)

| Signal | Matlab | Example |
|---|---|---|
| **Latency** | Request mein kitna time; success aur failure ka **alag** | p50 / p95 / p99 of `/checkout` |
| **Traffic** | Kitni demand | Requests/s, messages/s, concurrent sessions |
| **Errors** | Kitni requests fail hui | 5xx rate, plus "200 OK par galat content" jaise implicit failures |
| **Saturation** | System kitna "bhara" hai, limit se kitna door | CPU, memory, thread pool queue, DB connection pool usage, disk |

Ek subtle point: **failed requests ki latency alag track karo.** Ek service jo turant 500 return kar rahi hai uski latency 2 ms hai, aur woh average latency ko "behtar" dikha degi jab system asal mein toot raha hai.

### RED method (services ke liye)

Tom Wilkie ka method, har **request-driven service** ke liye: **R**ate (requests/s), **E**rrors (failed/s), **D**uration (latency distribution). Har microservice ke dashboard ki pehli row yahi teen graphs. Golden signals ka hi chhota version hai, saturation ke bina.

### USE method (resources ke liye)

Brendan Gregg ka method, har **resource** (CPU, memory, disk, network, connection pool, thread pool) ke liye: **U**tilization (kitna % busy), **S**aturation (kitna kaam wait kar raha hai: queue length, run queue), **E**rrors (device / resource errors).

| | RED | USE |
|---|---|---|
| Kiske liye | Services, endpoints (user ka nazariya) | Resources: CPU, disk, pools (machine ka nazariya) |
| Batata hai | User ko kya feel ho raha hai | **Kyun** ho raha hai (kaunsa resource bottleneck) |
| Example | `/checkout`: 800 rps, 0.4% errors, p99 900 ms | DB pool: 100% used, 40 threads waiting |

Practical combo: **RED pe alert karo** (user-facing symptoms), **USE se debug karo** (root cause). Saturation sabse underrated signal hai: utilization 70% dikhta hai par queue lambi ho rahi hai toh latency badhne wali hai. Queueing theory ka wahi lesson jo [hld-04](#/topic/hld-04) mein dekha: utilization 100% ke paas jaate hi latency exponentially badhti hai.

Business metrics bhi mat bhoolo: orders/minute, payment success rate, signups. Kai baar technical metrics normal dikhte hain aur orders/minute achanak 40% gir jaate hain (jaise ek JS bug ne "Pay" button tod diya). Ye sabse sachcha health signal hai.

## Percentiles: averages jhooth bolte hain

Latency ko **average** se mat naapo. Average sab users ko ek number mein ghol deta hai aur slow wale users chhup jaate hain.

**Percentile** p99 = woh value jisse 99% requests tez thi aur 1% slow. p50 = median (aadhe users isse tez). Ek ajeeb par sach baat: **tumhare sabse important users aksar p99 mein hote hain.** Jis user ke cart mein 50 items hain, jiska order history lamba hai, jo sabse zyada kharidta hai, uski requests sabse heavy hoti hain.

Neeche ka demo ek fixed (seeded) dataset pe chalta hai: server A pe 10,000 requests, jinme ~2% slow tail hai. Phir ek chhota sa "beemar" server B (1,000 requests, 30% slow). Aur ek Prometheus-style fixed-bucket histogram jo dono ko merge karke p50/p99 estimate karta hai.

```java run
import java.util.*;

// Fixed-bucket latency histogram, Prometheus style: cumulative "le" buckets.
class LatencyHistogram {
    private final double[] bounds;      // upper bounds in ms, ascending; +Inf is implicit
    private final long[] counts;        // counts[i] = observations in (bounds[i-1], bounds[i]]
    private long total;
    private double sum;

    LatencyHistogram(double... bounds) {
        this.bounds = bounds.clone();
        this.counts = new long[bounds.length + 1];   // last slot = +Inf bucket
    }

    void observe(double ms) {
        int i = 0;
        while (i < bounds.length && ms > bounds[i]) i++;
        counts[i]++;
        total++;
        sum += ms;
    }

    // Histograms from many servers merge by adding bucket counts. Percentiles do not.
    void mergeFrom(LatencyHistogram other) {
        for (int i = 0; i < counts.length; i++) counts[i] += other.counts[i];
        total += other.total;
        sum += other.sum;
    }

    // Same idea as PromQL histogram_quantile: find the bucket, interpolate linearly inside it.
    double quantile(double q) {
        double rank = q * total;
        long cumulative = 0;
        for (int i = 0; i < counts.length; i++) {
            long before = cumulative;
            cumulative += counts[i];
            if (cumulative >= rank) {
                if (i == bounds.length) return bounds[bounds.length - 1]; // +Inf bucket: best we can say
                double lower = (i == 0) ? 0 : bounds[i - 1];
                double upper = bounds[i];
                return lower + (upper - lower) * (rank - before) / counts[i];
            }
        }
        return Double.NaN;
    }

    void printCumulative() {
        long cumulative = 0;
        for (int i = 0; i < counts.length; i++) {
            cumulative += counts[i];
            String le = (i == bounds.length) ? "+Inf" : String.valueOf((int) bounds[i]);
            System.out.printf("  le=%-5s %5d%n", le, cumulative);
        }
    }
}

class Main {
    // Nearest-rank percentile on a sorted array: the value at position ceil(p/100 * n).
    static double percentile(double[] sorted, double p) {
        int rank = (int) Math.ceil(p / 100.0 * sorted.length);
        return sorted[Math.max(rank, 1) - 1];
    }

    static double average(double[] values) {
        double s = 0;
        for (double v : values) s += v;
        return s / values.length;
    }

    // Deterministic fake traffic: mostly fast requests plus a slow tail.
    static double[] traffic(int n, double slowShare, double fastBase, double slowBase, long seed) {
        Random rnd = new Random(seed);                 // fixed seed, same numbers on every run
        double[] out = new double[n];
        for (int i = 0; i < n; i++) {
            boolean slow = rnd.nextDouble() < slowShare;
            out[i] = slow ? slowBase + rnd.nextInt(800) : fastBase + rnd.nextInt(40);
        }
        return out;
    }

    public static void main(String[] args) {
        double[] a = traffic(10_000, 0.02, 20, 900, 7);   // server A: 2% slow tail
        double[] sortedA = a.clone();
        Arrays.sort(sortedA);
        System.out.println("Server A, 10000 requests");
        System.out.printf("  avg=%.1f ms  p50=%.0f  p90=%.0f  p99=%.0f  p99.9=%.0f  max=%.0f%n",
                average(a), percentile(sortedA, 50), percentile(sortedA, 90),
                percentile(sortedA, 99), percentile(sortedA, 99.9), sortedA[sortedA.length - 1]);

        double[] b = traffic(1_000, 0.30, 100, 1500, 11); // server B: small but sick
        double[] sortedB = b.clone();
        Arrays.sort(sortedB);
        double p99A = percentile(sortedA, 99), p99B = percentile(sortedB, 99);
        double[] all = new double[a.length + b.length];
        System.arraycopy(a, 0, all, 0, a.length);
        System.arraycopy(b, 0, all, a.length, b.length);
        Arrays.sort(all);
        System.out.println("Averaging p99s is wrong");
        System.out.printf("  p99(A)=%.0f  p99(B)=%.0f  avg of p99s=%.0f  true p99(A+B)=%.0f%n",
                p99A, p99B, (p99A + p99B) / 2, percentile(all, 99));

        double[] bounds = {25, 50, 100, 250, 500, 1000, 2500};
        LatencyHistogram hA = new LatencyHistogram(bounds);
        LatencyHistogram hB = new LatencyHistogram(bounds);
        for (double v : a) hA.observe(v);
        for (double v : b) hB.observe(v);
        hA.mergeFrom(hB);
        System.out.println("Merged histogram (cumulative buckets)");
        hA.printCumulative();
        System.out.printf("  estimated p50=%.1f  p99=%.1f  (exact p50=%.0f  p99=%.0f)%n",
                hA.quantile(0.50), hA.quantile(0.99), percentile(all, 50), percentile(all, 99));
    }
}
```

```output
Server A, 10000 requests
  avg=63.5 ms  p50=40  p90=56  p99=1240  p99.9=1674  max=1697
Averaging p99s is wrong
  p99(A)=1240  p99(B)=2274  avg of p99s=1757  true p99(A+B)=2046
Merged histogram (cumulative buckets)
  le=25     1478
  le=50     7641
  le=100    9819
  le=250   10498
  le=500   10498
  le=1000  10518
  le=2500  11000
  le=+Inf  11000
  estimated p50=41.3  p99=2157.7  (exact p50=42  p99=2046)
```

Output se teen lessons:

1. **Average 63.5 ms "healthy" lagta hai**, par p99 = 1,240 ms. Har 100 mein se 1 user 1.2 second se zyada wait kar raha hai. Average na fast users ko dikhata hai (40 ms), na slow ko (1.2 s); woh ek aisa number hai jo kisi bhi real user ka experience nahi.
2. **p99s ka average p99 nahi hai.** A ka 1,240 aur B ka 2,274, average 1,757. Asli combined p99 2,046 hai. Average-of-percentiles kabhi upar, kabhi neeche galat hota hai, kyunki percentile traffic volume ko ignore karta hai. Isliye Grafana pe "avg(p99 per pod)" wala panel jhooth bolta hai.
3. **Histograms merge ho jaate hain** (bucket counts jod do), aur merged histogram se p50 accurate aaya (41.3 vs 42). p99 ka estimate 2,158 vs exact 2,046: kyunki p99 ek bade bucket (1000–2500 ms) ke andar gira aur interpolation approx hai. Lesson: **SLO boundary ke paas buckets ghane rakho.**

### Tail latency fan-out mein aur badi hoti hai

Ek page load 100 backend calls karta hai (feed ke liye 100 shards se data). Har call ka p99 1 second hai, yaani har call 1% chance se slow. Page tab tak ready nahi jab tak sab 100 na aa jaayein:

```text
P(page fast) = 0.99^100 ≈ 0.366
P(at least one slow call) ≈ 63%
```

Matlab backend ka **p99 user ka p50 ban gaya.** Ye Google ke famous paper "The Tail at Scale" (Dean aur Barroso, 2013) ka point hai. Isliye fan-out wale systems (search, feed, microservice chains) mein p99 aur p99.9 pe nazar zaroori hai, aur fixes jaise hedged requests (thodi der baad doosri replica ko bhi same request bhejna) wahin se aaye.

::: tip
Latency measure karte waqt ek aur trap: **coordinated omission**. Load testing tool agar ek slow response ka wait karta hai aur us beech nayi requests nahi bhejta, toh slow period ki requests sample mein aati hi nahi, aur p99 asal se bahut achha dikhta hai. Achhe load tools (jaise wrk2, Gatling ka open model, k6 ke arrival-rate executors) fixed arrival rate pe requests bhejte hain chahe system slow ho.
:::

## SLI, SLO, SLA aur error budget

"Service reliable honi chahiye" vague hai. Kitni reliable? Kis cheez pe naapa? Google SRE ne ise teen shabdon mein tod diya:

| Term | Matlab | Example |
|---|---|---|
| **SLI** (Service Level Indicator) | Ek measurable ratio: achhe events / total events | "`/checkout` requests jo 5xx nahi thi aur 300 ms se kam mein aayi" / "saari `/checkout` requests" |
| **SLO** (Objective) | SLI ka internal target, ek time window pe | "99.9% of checkout requests good, rolling 30 days" |
| **SLA** (Agreement) | Customer se contract, tootne pe penalty (credits, paise) | "Monthly uptime 99.5% se kam toh 10% service credit" |

Rishta: **SLA ≤ SLO ≤ asal performance.** SLO hamesha SLA se strict rakho (99.9% SLO, 99.5% SLA) taaki SLA tootne se pehle hi tumhe warning mil jaaye. Har service ka SLA nahi hota (internal services ka nahi), par har important service ka SLO hona chahiye.

Achhe SLI ki properties: **user ke experience se juda ho** (CPU usage SLI nahi hai; "checkout succeed hua 300 ms mein" hai), ratio ho (good/total), aur aise point pe naapa jaaye jo user ke kareeb ho (load balancer ya client side, sirf server ke andar nahi).

### 100% kyun nahi?

1. **User ko farak nahi padta.** User ka WiFi, mobile network aur phone khud 99% ke aas paas reliable hain. 99.99% aur 99.999% ka fark user tak pahunchta hi nahi.
2. **Har extra nine bahut mehenga hai.** Multi-region, zyada replicas, slower releases, aur bahut zyada engineering.
3. **100% ka matlab: kabhi deploy mat karo.** Har change risk hai.

### Error budget

Agar SLO 99.9% hai, toh **0.1% failure allowed hai**. Ye 0.1% hi **error budget** hai: tumhara "kharch karne layak" unreliability.

| SLO | Error budget (30 din) | Per day approx |
|---|---|---|
| 99% | 7.2 ghante | ~14.4 min |
| 99.5% | 3.6 ghante | ~7.2 min |
| 99.9% | 43.2 min | ~1.4 min |
| 99.95% | 21.6 min | ~43 s |
| 99.99% | 4.32 min | ~8.6 s |

(Ye time-based hai. Request-based SLO mein: 1 crore requests/month aur 99.9% SLO = 10,000 failed requests ka budget.)

Error budget ka asli kamaal: **product aur reliability ke beech jhagda khatam karta hai.** Budget bacha hai → tez features ship karo, experiments karo. Budget khatam → feature freeze, sirf reliability kaam, jab tak budget wapas na aaye. Ye rule pehle se likha hota hai (**error budget policy**), toh incident ke beech koi bahas nahi.

::: interview
Interview mein SLO bolne ka tareeka: "Read API ka SLO: 99.9% requests 200 ms ke andar successful, 30-day window. Error budget 43 minute/month. Alerts budget burn rate pe honge, raw CPU pe nahi." Ek line, aur tumne dikhaya ki tum reliability ko numbers mein sochte ho, jo L5 ka signal hai.
:::

## Alerting: kab jagaana hai

Bura alerting do tarah se fail hota hai: **alert fatigue** (har raat 20 alerts, sab "theek ho gaya apne aap", toh log ignore karna seekh jaate hain aur asli alert miss) aur **silent failure** (users pareshan, koi alert nahi).

### Symptoms pe alert, causes pe nahi

- ✗ "CPU 85% pe hai" → kya user pe asar hai? Shayad nahi. Batch job chal raha hai.
- ✗ "Ek pod restart hua" → Kubernetes ne sambhal liya, user ko pata bhi nahi.
- ✓ "Checkout error rate SLO budget tezi se kha raha hai" → users pe asar ho raha hai.

**Page** (insaan ko raat ko jagaao) sirf tab jab user-facing impact ho aur **action** lena pade. Baaki sab **ticket** (kal subah dekho) ya sirf dashboard. Har page ke saath ek **runbook** link: kya check karna hai, kya karna hai.

### Burn rate alerts

Seedha "error rate > 0.1%" alert do problem deta hai: 2 minute ka chhota blip bhi page karta hai (noisy), aur lagataar 0.09% wala slow leak kabhi alert nahi karta, jabki woh mahine bhar mein budget kha jaayega.

**Burn rate** = budget kis speed se khatam ho raha hai, normal speed ke comparison mein. Burn rate 1 = theek 30 din mein budget khatam. Burn rate 10 = 3 din mein.

```text
burn rate = observed error ratio / allowed error ratio
SLO 99.9% → allowed 0.1%. Observed 1.44% errors → burn rate 14.4
At 14.4x, a 30-day budget is gone in 30 / 14.4 ≈ 2 days. One hour at 14.4x eats 14.4 / 720 = 2% of the budget.
```

Google SRE Workbook ka recommended setup **multi-window, multi-burn-rate** hai:

| Severity | Burn rate | Long window | Short window | Budget consumed |
|---|---|---|---|---|
| Page | 14.4x | 1 ghanta | 5 min | 2% |
| Page | 6x | 6 ghante | 30 min | 5% |
| Ticket | 1x | 3 din | 6 ghante | 10% |

Alert tabhi bajta hai jab **dono** windows condition cross karein. Long window ensure karti hai ki problem real aur significant hai (blip nahi); short window ensure karti hai ki problem **abhi bhi** chal rahi hai (fix hone ke ghante bhar baad tak alert na bajta rahe).

```mermaid
flowchart LR
    E["Error ratio (5m and 1h)"] --> C{"1h and 5m both burning above 14.4x?"}
    C -->|yes| P["Page on-call + runbook"]
    C -->|no| D{"6x on 6h and 30m?"}
    D -->|yes| P
    D -->|no| T["Slow burn: ticket, or nothing"]
```

## Distributed tracing

Monolith mein ek stack trace poori kahani bata deta tha. Microservices mein ek request 10 services, 2 queues aur 3 databases se guzarti hai. "Checkout 2 second le raha hai" toh **kis hop mein**? Logs mein har service ka time alag likha hai, alag clocks se. Tracing ye kahani jodta hai.

### Trace, span, parent

- **Trace**: ek request ka poora safar. Ek globally unique **trace ID** (128-bit).
- **Span**: ek kaam ka hissa: ek HTTP call, ek DB query, ek Kafka publish. Har span mein: span ID, parent span ID, naam, start time, duration, status, attributes (`http.route`, `db.system`, `user.tier`), aur events (jaise exception).
- Spans ka **tree** (parent-child) banta hai. UI mein ye ek **waterfall / Gantt chart** dikhta hai.

```text
trace 4bf92f35...                                  0 ms                    900 ms
└─ POST /checkout (api-gateway)                    [==================================]
   └─ createOrder (order-service)                    [================================]
      ├─ SELECT cart (postgres)                       [==]
      ├─ reserveStock (inventory-service)                [====]
      └─ charge (payment-service)                              [=====================]
         └─ POST /v1/pay (gateway B)                            [====================]  ← 640 ms
```

Ek nazar mein dikh gaya: 900 ms mein se 640 ms payment gateway B ka. Ye logs se nikaalna ghanton ka kaam tha.

### Context propagation aur W3C traceparent

Trace tabhi judta hai jab har service agli service ko **trace context** pass kare. Standard: **W3C Trace Context** (2020 mein W3C Recommendation bana). HTTP header:

```text
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             │  │                                │                └─ flags (01 = sampled)
             │  │                                └─ parent span id (16 hex = 64 bit)
             │  └─ trace id (32 hex = 128 bit)
             └─ version
tracestate: vendor1=opaque-value       (optional vendor-specific data)
```

Har service: incoming `traceparent` padho → apna naya span banao (same trace id, parent = incoming span id) → outgoing calls mein naya `traceparent` bhejo (apne span id ke saath). Kafka ke liye wahi context message headers mein jaata hai. Purane systems Zipkin ke `X-B3-TraceId` headers use karte the; OpenTelemetry dono samajhta hai, par naye systems mein W3C default hai. Ek alag W3C spec **Baggage** bhi hai: key-value pairs (jaise `tenant=acme`) jo saari downstream services tak travel karte hain.

```mermaid
sequenceDiagram
    participant G as api-gateway
    participant O as order-service
    participant K as Kafka
    participant N as notification-svc
    G->>O: POST /orders (traceparent: 00-T-span1-01)
    Note over O: new span2, parent span1
    O->>K: publish OrderPlaced (header traceparent: 00-T-span2-01)
    K->>N: consume
    Note over N: new span3, parent span2, same trace T
```

Ek kamzor kadi bhi poora trace tod deti hai: koi purani service header forward nahi karti, ya koi custom thread pool context kho deta hai. Isliye auto-instrumentation (OpenTelemetry Java agent) itna popular hai: woh common libraries (Spring MVC, WebClient, JDBC, Kafka client, gRPC) ko khud patch karta hai.

### Sampling: head vs tail

1 lakh requests/second × 20 spans × ~500 bytes = ~1 GB/s trace data. Sab rakhna mehenga aur bekaar hai (99% traces "sab theek tha" wale hain). Isliye **sampling**.

| | Head sampling | Tail sampling |
|---|---|---|
| Decision kab | Trace ke **shuru** mein (pehli service pe) | Trace **poora hone ke baad** (collector mein) |
| Kaise | "1% traces rakho" (trace id ke hash se, taaki saari services same decision lein), `sampled` flag `traceparent` mein aage jaata hai | Saare spans collector mein buffer, phir rule: "errors aur > 2 s wale 100%, baaki 1%" |
| Fayda | Simple, sasta, app ka overhead kam | **Interesting traces (errors, slow) kabhi miss nahi** |
| Nuksaan | Rare error wala trace 99% chance se gaya | Collector ko poore trace ke spans ek jagah chahiye (trace-id aware load balancing), memory, complexity |
| Kahan | SDK / agent mein (ParentBased + TraceIdRatio sampler) | OpenTelemetry Collector ka tail sampling processor |

Common production combo: app mein generous head sampling (ya 100%), aur collector mein tail sampling jo errors aur slow traces rakhta hai aur baaki ka chhota hissa.

::: tip
Logs mein `trace_id` field zaroor daalo (OpenTelemetry agent aur Micrometer Tracing MDC mein khud daal dete hain). Tab Grafana / Kibana mein ek trace se "is trace ke saare logs" pe ek click mein ja sakte ho. Teeno pillars ka asli fayda tabhi hai jab woh **ek doosre se jude** hon: metric → exemplar → trace → logs.
:::

## OpenTelemetry aur typical stack

**OpenTelemetry (OTel)** CNCF ka project hai jo 2019 mein OpenTracing aur OpenCensus ke merger se bana. Ye ek **vendor-neutral standard** hai telemetry banane, collect karne aur bhejne ka: APIs + SDKs (har language ke), auto-instrumentation agents, ek wire protocol **OTLP**, aur **semantic conventions** (attributes ke standard naam jaise `http.request.method`, `db.system`). Traces, metrics aur logs teeno cover karta hai.

Fayda: instrumentation ek baar karo, backend kabhi bhi badlo (Jaeger se Tempo, Datadog se Honeycomb), code chhuye bina.

```mermaid
flowchart LR
    A["Spring Boot app + OTel Java agent"] -->|OTLP| C["OTel Collector"]
    P["Prometheus scrape /actuator/prometheus"] --> G["Grafana"]
    A -.-> P
    C -->|traces| T["Tempo / Jaeger"]
    C -->|logs| L["Loki / OpenSearch"]
    C -->|metrics| M["Prometheus / Mimir"]
    T --> G
    L --> G
    M --> G
    M --> AM["Alertmanager to PagerDuty / Slack"]
```

**OTel Collector** ek alag process (sidecar, per-node agent, ya central gateway) hai jiska pipeline hai: **receivers** (OTLP, Prometheus, Jaeger, files) → **processors** (batching, attributes add/remove, PII scrub, tail sampling) → **exporters** (kisi bhi backend ko). Apps ko sirf collector ka address pata hota hai.

Java mein do raaste:

- **OTel Java agent**: `java -javaagent:opentelemetry-javaagent.jar -jar app.jar` aur env vars (`OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`). Zero code change, common libraries auto-instrument.
- **Spring Boot native**: Spring Boot 3 se Micrometer Observation + **Micrometer Tracing** (Spring Cloud Sleuth ki jagah), OpenTelemetry bridge ke saath OTLP export. Metrics Micrometer se Prometheus format mein. Spring Boot track mein detail hai.

**Grafana** visualization layer hai: Prometheus, Loki, Tempo, Elasticsearch, CloudWatch, sab ko data source bana ke ek jagah dashboards. **Alertmanager** Prometheus ke alerts ko group, dedupe, silence aur route karta hai (PagerDuty, Slack, email). Cloud mein AWS CloudWatch + X-Ray, Google Cloud Operations, ya Datadog / New Relic / Honeycomb jaise SaaS yahi kaam managed karte hain.

### Dashboard design: ek service ka dashboard

Har service ke dashboard ka ek standard layout rakho, taaki incident mein kisi bhi team ka dashboard padh sako:

1. **Top row (RED)**: request rate, error ratio, latency p50/p95/p99, SLO budget remaining.
2. **Dependencies**: har downstream (DB, Redis, payment gateway) ka latency aur error rate. Circuit breaker states ([hld-21](#/topic/hld-21)).
3. **Saturation (USE)**: CPU, memory, GC pauses, thread pool active/queued, DB connection pool used/pending, Kafka consumer lag.
4. **Deploy markers**: graph pe vertical lines jab deploy hua. Aadhe incidents "deploy ke baad shuru hua" se solve ho jaate hain.

## Interview angle

HLD round ke end mein (ya deep dive mein) observability ek 2-minute ka section hai. Template:

1. **SLOs**: "Read path 99.9% < 200 ms, write path 99.9% success. Error budget burn rate pe alerts."
2. **Metrics**: RED har service ke liye, USE har resource ke liye, plus business metrics (orders/min, payment success rate). Prometheus + Grafana, histograms for latency.
3. **Logs**: structured JSON, trace_id har line mein, PII masked, success sampled, errors full; hot 7 din, cold S3.
4. **Traces**: OpenTelemetry, W3C traceparent HTTP aur Kafka headers mein, tail sampling (errors + slow 100%).
5. **Alerts**: symptoms pe page, causes pe dashboard; runbooks; deploy markers.

Ek common follow-up: **"p99 achanak badh gaya, kaise debug karoge?"** Systematic jawab:

1. **Scope**: saare endpoints ya ek? Saare regions / pods ya kuch? (metrics ko labels se slice karo.)
2. **Timing**: kab shuru hua? Deploy, config change, traffic spike, ya dependency ka incident us waqt? (deploy markers.)
3. **Traces**: slow traces kholo (exemplar ya tail-sampled), dekho kaunsa span lamba hai: DB, cache miss, downstream service, ya app ke andar (GC, lock).
4. **Saturation**: us component ka USE: DB connection pool full? Thread pool queue? CPU throttling? GC pauses?
5. **Logs**: us trace id ke logs: timeouts, retries, exceptions.
6. **Mitigate pehle, root cause baad mein**: rollback, traffic shift, scale out, feature flag off. Phir blameless postmortem.

::: interview
Senior signal: "Mitigation pehle, debugging baad mein." Interviewer ko sunna hai ki incident mein tumhara pehla kadam users ko bachana hai (rollback / failover), na ki live production pe 40 minute root cause dhoondhna. Aur alerts ka design symptom-based (SLO burn rate) ho, cause-based (CPU) nahi.
:::

## Quick recap

- **Monitoring** = pehle se tay sawaal (known unknowns); **observability** = naye sawaal telemetry se (unknown unknowns). Teen pillars: logs (kya hua), metrics (kitna, trend), traces (kahan).
- **Logs**: structured JSON, fixed field names, trace_id har line mein (MDC; async aur Kafka pe propagate karna padta hai), sahi levels, PII/secrets kabhi nahi. Volume mehenga: success sample karo, retention tiers.
- **Metrics**: counter (rate nikaalo), gauge, histogram (mergeable, default), summary (per instance, aggregate nahi hota). Prometheus pull model, PromQL `rate`, `histogram_quantile(sum by (le))`.
- **Cardinality explosion**: series = label values ka product. user_id, order_id, raw URL labels mat lagao; woh logs/traces mein, exemplars se jodo.
- **Kya naapo**: golden signals (latency, traffic, errors, saturation), RED services ke liye, USE resources ke liye, plus business metrics.
- **Percentiles**: average slow users chhupata hai; p99s ka average p99 nahi hota; histograms merge karo. Fan-out mein backend p99 user ka p50 ban jaata hai (The Tail at Scale).
- **SLI** (good/total ratio), **SLO** (internal target), **SLA** (contract, SLO se dheela). Error budget = 1 − SLO (99.9% = 43.2 min/30 din); budget khatam = freeze.
- **Alerting**: symptoms pe page, runbook ke saath; multi-window multi-burn-rate (14.4x 1h+5m, 6x 6h+30m, 1x 3d+6h).
- **Tracing**: trace → spans tree; W3C `traceparent` (version-traceid-spanid-flags) HTTP aur Kafka headers mein; head sampling sasta, tail sampling errors/slow nahi chhodta.
- **OpenTelemetry**: vendor-neutral SDK + agent + OTLP + Collector (receivers → processors → exporters). Grafana + Prometheus + Loki + Tempo common open-source stack.

::: card
@q Monitoring aur observability mein kya fark hai?
@a Monitoring pehle se tay sawaalon ka jawab deti hai (known unknowns): "CPU high hai?", "error rate 1% se upar?", fixed dashboards aur alerts. Observability system ki telemetry se naye, ad-hoc sawaal poochhne ki capability hai (unknown unknowns): "sirf app v8.3 ke Chennai users slow kyun?", bina naya code deploy kiye. Monitoring batati hai kuch galat hai; observability batati hai kya aur kyun. Iske liye high-cardinality, rich data (structured events, traces) chahiye.
:::

::: card
@q Logs, metrics aur traces: har ek kis sawaal ka jawab deta hai?
@a Metrics: "kitna aur trend kya hai" (rate, error ratio, p99), sasta, alerts ke liye. Traces: "request kahan slow hui" (kaunsi service ya DB call), spans ka tree. Logs: "exactly kya hua" (error message, stack trace, business details). Debug flow: metric alert → trace se slow span → usi trace_id ke logs se exact cause.
:::

::: card
@q Structured logging kyun? Achhe log ke rules?
@a Text logs ko regex se parse karna padta hai jo format badalte hi toot jaata hai. JSON logs mein fields indexed hote hain: `event=payment_failed AND latency_ms>2000` seedha query. Rules: ek event ek line, fixed field names (common schema), values alag fields mein (message mein nahi), har line mein service, version, env, pod aur trace_id, aur PII/secrets kabhi nahi.
:::

::: card
@q Correlation ID ya trace ID kaise propagate karte ho, aur kya traps hain?
@a Gateway pe ID banao (ya incoming lo), har outgoing HTTP call ke header (W3C traceparent) aur har Kafka message ke headers mein bhejo, aur har log line mein daalo (SLF4J MDC). Traps: MDC thread-local hai, toh finally mein clean karo warna pooled thread agli request mein purana ID le jaayega; @Async / executors / CompletableFuture pe context apne aap nahi jaata (task decorator ya OTel agent); Kafka consumer ko header se ID nikaal ke MDC mein daalna padta hai.
:::

::: card
@q Counter, gauge, histogram aur summary mein fark?
@a Counter sirf badhta hai (requests, errors), uska rate dekhte hain. Gauge upar-neeche hota hai (queue length, active connections). Histogram values ko fixed buckets mein ginta hai plus sum aur count: server side approx percentiles, aur kai instances ke buckets jod ke merge ho sakte hain. Summary client side percentiles nikaal ke bhejta hai: per instance accurate, par instances ke beech aggregate nahi hota. Default histogram.
:::

::: card
@q Cardinality explosion kya hai? Kaise bachoge?
@a Har unique label combination ek time series hai, aur total series = har label ke values ka product. user_id (1 crore values) jaisa label series ko crores mein le jaata hai: TSDB memory, query speed aur vendor bill sab phat jaate hain. Labels mein sirf bounded values: service, endpoint template (`/orders/{id}`, raw path nahi), method, status, region, version. High-cardinality detail logs aur traces mein rakho, aur exemplars se metric ko trace se jodo.
:::

::: card
@q Four golden signals, RED aur USE kya hain?
@a Golden signals (Google SRE): latency (success aur failure alag), traffic, errors, saturation. RED (services ke liye): Rate, Errors, Duration. USE (resources ke liye: CPU, disk, pools): Utilization, Saturation, Errors. Practical: RED aur SLO pe alert karo (user-facing symptoms), USE se root cause dhoondo. Saath mein business metrics (orders/min, payment success rate).
:::

::: card
@q Latency ke liye average kyun galat hai, aur p99s ka average kyun nahi le sakte?
@a Average slow tail ko chhupa deta hai: avg 63 ms "healthy" dikh sakta hai jabki p99 1.2 s ho, yaani har 100 mein 1 user bura experience le raha hai, aur aksar woh heavy, valuable users hote hain. Percentiles traffic volume ko ignore karte hain, isliye do servers ke p99 ka average combined p99 nahi hota (upar ya neeche galat). Sahi tareeka: histograms ke bucket counts jodo, phir merged histogram se percentile nikaalo.
:::

::: card
@q "The Tail at Scale" ka main point kya hai?
@a Fan-out mein tail latency multiply hoti hai. Ek request 100 backends ko call kare aur har ek ka p99 1 s ho, toh 1 − 0.99^100 ≈ 63% requests mein kam se kam ek slow call hogi: backend ka p99 user ka p50 ban gaya. Isliye fan-out systems mein p99/p99.9 track karo aur hedged requests, timeouts, replicas jaise techniques se tail kaato.
:::

::: card
@q SLI, SLO aur SLA mein fark? Example do.
@a SLI ek measurable ratio hai: good events / total events, jaise "checkout requests jo successful aur 300 ms ke andar thi". SLO uska internal target hai ek window pe: "99.9% over 30 days". SLA customer se contract hai penalty ke saath: "99.5% se kam toh service credits". SLA hamesha SLO se dheela rakho taaki contract tootne se pehle warning mil jaaye.
:::

::: card
@q Error budget kya hai aur uska use kya hai?
@a Error budget = 1 − SLO. 99.9% SLO pe 30 din mein 43.2 minute (ya 1 crore requests mein 10,000 failures) allowed. Budget bacha hai toh tezi se features aur experiments ship karo; khatam ho gaya toh error budget policy ke hisaab se feature freeze aur sirf reliability kaam. Ye product velocity aur reliability ke beech ka jhagda data se suljhata hai.
:::

::: card
@q Burn rate alert kya hai? Seedha threshold alert se behtar kyun?
@a Burn rate = observed error ratio / allowed error ratio; 1x matlab budget theek window ke end pe khatam. Seedha "errors > 0.1%" chhote blips pe page karta hai aur slow leaks miss karta hai. Multi-window multi-burn-rate: 14.4x pe 1 ghante aur 5 minute dono windows mein (2% budget gaya) page, 6x pe 6 ghante aur 30 minute (5%) page, 1x pe 3 din aur 6 ghante (10%) ticket. Long window significance deti hai, short window confirm karti hai ki problem abhi bhi chal rahi hai.
:::

::: card
@q Alerting ke achhe principles kya hain?
@a Symptoms pe alert karo (SLO burn, user-facing errors/latency), causes pe nahi (CPU 85%, ek pod restart). Page sirf tab jab user impact ho aur insaan ko action lena pade; baaki ticket ya dashboard. Har page ke saath runbook. Alert fatigue se bacho: jo alert bina action ke "apne aap theek" ho jaata hai, use hatao ya ticket banao.
:::

::: card
@q Distributed tracing mein trace aur span kya hain?
@a Trace ek request ka poora safar hai, ek 128-bit trace ID ke saath. Span us safar ka ek kaam hai (HTTP call, DB query, Kafka publish): span ID, parent span ID, naam, start, duration, status, attributes aur events. Spans ka parent-child tree waterfall mein dikhta hai, jisse turant pata chalta hai ki 900 ms mein se 640 ms kis hop mein gaye.
:::

::: card
@q W3C traceparent header ka format kya hai?
@a `traceparent: 00-<trace-id 32 hex>-<parent span id 16 hex>-<flags 2 hex>`, jaise `00-4bf92f35...4736-00f067aa0ba902b7-01`. 00 version hai, flags 01 = sampled. Har service incoming header padhti hai, same trace id ke saath naya span banati hai, aur outgoing calls mein apna span id bhejti hai. Optional `tracestate` vendor data ke liye; Baggage alag spec hai key-values ke liye. Kafka mein ye message headers mein jaata hai.
:::

::: card
@q Head sampling aur tail sampling mein fark?
@a Head sampling trace ke shuru mein decide karta hai (jaise 1%, trace id hash se), decision traceparent flag se aage jaata hai: simple aur sasta, par rare errors wale traces 99% chance se kho jaate hain. Tail sampling trace poora hone ke baad collector mein decide karta hai: errors aur slow traces 100%, baaki thode; interesting traces nahi chhoot-te, par collector ko ek trace ke saare spans ek jagah buffer karne padte hain (memory, trace-aware routing).
:::

::: card
@q OpenTelemetry kya hai aur OTel Collector kya karta hai?
@a OpenTelemetry CNCF ka vendor-neutral standard hai (OpenTracing + OpenCensus merger): APIs, SDKs, auto-instrumentation agents (Java agent), OTLP protocol aur semantic conventions, traces/metrics/logs teeno ke liye. Collector ek alag process hai: receivers (OTLP, Prometheus...) → processors (batching, PII scrub, tail sampling) → exporters (Jaeger, Tempo, Prometheus, Datadog...). Instrumentation ek baar, backend kabhi bhi badlo.
:::

::: card
@q Prometheus pull model kaise kaam karta hai? Short-lived jobs ka kya?
@a Prometheus har 15–30 s pe targets (Kubernetes service discovery se) ka `/metrics` endpoint HTTP se scrape karta hai; Spring Boot mein Micrometer + Actuator `/actuator/prometheus` deta hai. Fayde: Prometheus load control karta hai, target down turant pata (`up == 0`). Short-lived batch jobs scrape se pehle khatam ho jaate hain, unke liye Pushgateway ya OTLP push. Long-term storage aur scale ke liye Thanos/Mimir/VictoriaMetrics.
:::

::: card
@q Production mein p99 achanak badh gaya. Step by step kaise debug karoge?
@a (1) Scope: saare endpoints/regions/pods ya kuch? Metrics ko labels se slice karo. (2) Timing: deploy, config change, traffic spike ya dependency incident se match? (3) Slow traces kholo (exemplars/tail sampling): kaunsa span lamba hai. (4) Us component ka USE: connection pool, thread pool queue, GC, CPU throttling. (5) Us trace_id ke logs: timeouts, retries, exceptions. Aur sabse pehle mitigation: rollback, traffic shift, scale out; root cause aur blameless postmortem baad mein.
:::

::: quiz
@q Ek service ka average latency 60 ms hai, p50 40 ms aur p99 1,200 ms. Sabse sahi conclusion?
@options
- Service healthy hai kyunki average 60 ms hai
- Ek slow tail hai: har 100 mein ~1 request 1.2 s se zyada le rahi hai, jo average mein chhup gaya
- p99 galat measure hua hoga kyunki average se 20x hai
- p50 aur average barabar hone chahiye, toh data corrupt hai
@answer 2
@explain Average distribution ko ek number mein ghol deta hai aur slow tail chhup jaati hai. p99 batata hai ki 1% users 1.2 s+ wait kar rahe hain, aur aksar yahi heavy, valuable users hote hain.
:::

::: quiz
@q 20 pods ka combined p99 latency kaise nikaaloge?
@options
- Har pod ke p99 ka average lo
- Har pod ke p99 ka maximum lo
- Har pod ke histogram buckets ko jodo, phir merged histogram se p99 nikaalo
- Har pod ke average latency ka p99 lo
@answer 3
@explain Percentiles traffic volume ignore karte hain, isliye unka average ya max combined percentile nahi hai. Histogram bucket counts add ho sakte hain: PromQL mein `histogram_quantile(0.99, sum by (le) (rate(..._bucket[5m])))`.
:::

::: quiz
@q Kisi developer ne `http_requests_total` metric pe `user_id` label jod diya (5 crore users). Kya hoga?
@options
- Kuch nahi, labels free hain
- Har user ke liye alag time series bani: cardinality explosion, TSDB memory aur bill phat jaayenge
- Prometheus label ko apne aap ignore kar dega
- Sirf dashboards thode slow honge
@answer 2
@explain Series count = label values ka product, toh user_id se series crores mein. Per-user detail logs/traces mein rakho, metrics mein sirf bounded labels.
:::

::: quiz
@q Counter metric `payment_errors_total` ki value 48,000 hai. Alert kis cheez pe lagana chahiye?
@options
- Value 10,000 se zyada ho toh
- `rate(payment_errors_total[5m])` ya error ratio pe, kyunki counter ka raw value sirf cumulative total hai
- Counter ko har minute reset karke uski value pe
- Counter pe alert lag hi nahi sakta
@answer 2
@explain Counter restart tak badhta hi rehta hai; 48,000 teen mahine ka total bhi ho sakta hai. Rate ya ratio dekho. Manual reset galat hai, `rate()` resets khud handle karta hai.
:::

::: quiz
@q SLO 99.9% over 30 days hai. Error budget kitna hai, time mein?
@options
- ~4.3 minute
- ~43.2 minute
- ~7.2 ghante
- ~43.2 ghante
@answer 2
@explain 30 din = 43,200 minute. 0.1% = 43.2 minute. 99.99% pe 4.32 minute aur 99% pe 7.2 ghante.
:::

::: quiz
@q SLO 99.9% hai aur pichle 1 ghante (aur last 5 minute) mein error ratio 1.44% hai. Burn rate aur sahi action?
@options
- Burn rate 1.44; ticket kal dekhna
- Burn rate 14.4; page karo, is speed pe 30-day budget ~2 din mein khatam
- Burn rate 0.144; kuch nahi
- Burn rate 144; system down hai
@answer 2
@explain Burn rate = 1.44% / 0.1% = 14.4. Ek ghante mein budget ka 2% gaya; dono windows above threshold hain, toh SRE Workbook ke hisaab se page.
:::

::: quiz
@q Kaunsa alert sabse achha "page" candidate hai?
@options
- Ek pod ka CPU 85% pe 10 minute se
- Ek pod restart hua
- Checkout ka SLO error budget fast burn rate se khatam ho raha hai
- Disk 60% bhar gayi
@answer 3
@explain Page sirf user-facing symptoms pe jahan action chahiye. CPU, ek restart ya 60% disk causes ya early signals hain: dashboard ya ticket.
:::

::: quiz
@q Head sampling (1%) ke saath ek rare bug (0.05% requests fail) ke traces kyun nahi mil rahe? Kya fix hai?
@options
- Trace IDs collide ho rahe hain; 256-bit IDs use karo
- Head sampling shuru mein decide karta hai, toh 99% error traces drop; collector mein tail sampling lagao jo errors aur slow traces 100% rakhe
- traceparent header galat hai; X-B3 headers use karo
- Sampling ko 0.1% kar do
@answer 2
@explain Head sampling ko pata hi nahi ki trace fail hoga. Tail sampling trace complete hone ke baad decide karta hai, toh errors aur slow traces hamesha rakhe ja sakte hain.
:::

::: quiz
@q `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01` mein `00f067aa0ba902b7` kya hai?
@options
- Trace ID
- Parent span ID (calling service ka span)
- Sampling flags
- Tenant ID
@answer 2
@explain Format: version-traceid(32 hex)-parentspanid(16 hex)-flags. 4bf92f... trace id hai, 00f067aa... parent span id, 01 = sampled.
:::

::: quiz
@q Histogram aur summary mein se latency ke liye generally histogram kyun chuna jaata hai?
@options
- Histogram exact percentiles deta hai
- Histogram ke buckets kai instances mein jode ja sakte hain, toh poori service ka percentile nikal sakta hai; summary ke per-instance quantiles aggregate nahi hote
- Summary Prometheus mein supported nahi hai
- Histogram kam memory leta hai hamesha
@answer 2
@explain Histogram approx hai (bucket boundaries jitna), par mergeable hai. Summary per instance accurate quantiles deta hai jinka average ya sum meaningful nahi.
:::
