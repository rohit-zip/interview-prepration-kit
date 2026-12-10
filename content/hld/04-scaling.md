# Scaling basics: vertical vs horizontal, stateless services

Tumhari Spring Boot service ek EC2 instance pe chal rahi hai, 500 users hain, sab badhiya. Phir marketing ne campaign chalaya aur traffic 50 guna ho gaya. Ab kya karoge? Bada server loge, ya zyada servers? Aur zyada servers liye toh login session kahan jaayega, raat 2 baje wala cron job kitni baar chalega, aur user ki uploaded file kis machine pe padi hai? Is chapter mein yahi sab: scaling ki vocabulary, scale up vs scale out, stateless design, availability ka math, autoscaling, aur "1 user se crore users tak" wali evolution story. Har HLD interview mein ek moment aata hai jab interviewer bolta hai "ab isse 10x scale karo". Ye chapter usi moment ki taiyari hai.

## Pehle vocabulary pakki karo

Scaling pe baat karne se pehle words ka matlab clear hona chahiye. Interview mein "system fast hai" bolna kamzor hai; "p99 latency 200 ms ke andar hai, 5,000 RPS pe" bolna senior lagta hai.

### Scalability vs performance

- **Performance problem**: ek akele user ke liye bhi system slow hai. Query 3 second leti hai, chahe ek hi banda use kar raha ho.
- **Scalability problem**: ek user ke liye fast hai, par load badhte hi slow ho jaata hai ya gir jaata hai.

Dhaba socho. Ek cook achha khana 5 minute mein bana deta hai: performance theek hai. Shaadi ke 500 mehmaan aa gaye, toh tum 10 cook rakh loge. Par agar kitchen mein ek hi chulha hai, toh 10 cook bhi line mein khade rahenge. Wahi chulha **scalability bottleneck** hai.

**Scalable system** = load badhne pe resources add karo, aur performance roughly same rahe, cost roughly load ke saath linear badhe. Agar 2x servers se sirf 1.2x throughput milta hai, toh kahin na kahin chulha hai.

### Latency vs throughput

| Term | Matlab | Unit | Kaun feel karta hai |
|---|---|---|---|
| Latency | Ek request ko shuru se khatam hone mein kitna time | ms | User |
| Throughput | Ek second mein kitni requests complete hoti hain | RPS / QPS, MB/s | Business, capacity planning |

Highway ka analogy: latency = ek car ko Mumbai se Pune pahunchne mein kitna time. Throughput = ek ghante mein kitni cars pahunchti hain. Lanes badhao toh throughput badhta hai, par ek car ki travel time wahi rehti hai (speed limit same hai). Ulta bhi hota hai: **batching** throughput badhata hai par latency badhata hai. Kafka producer ka `linger.ms` isi trade-off ka knob hai: thoda ruk ke bade batch bhejo, toh per-message cost kam, par har message thoda late.

### Percentiles: average jhooth bolta hai

100 requests aayi. 98 ko 10 ms laga, 2 ko 5 second.

- **Average** = (98 × 10 + 2 × 5000) / 100 = **109.8 ms**. Ye number kisi bhi user ne experience hi nahi kiya!
- **p50 (median)** = 10 ms: aadhe users isse fast.
- **p99** = 5,000 ms: sabse slow 1% ka experience.

| Percentile | Kya batata hai | Kab use |
|---|---|---|
| p50 | Typical user | Dashboard ka "normal" number |
| p95 | Slowest 5% | Product SLOs |
| p99 | Slowest 1% | Backend SLOs: "p99 < 300 ms" |
| p99.9 | Slowest 0.1% | Bahut high-volume systems (payments, ads) |

p99 sirf "1% unlucky log" nahi hai. Ek page load 50 API calls karta hai, toh kam se kam ek call p99 wali hone ka chance = 1 − 0.99^50 ≈ **40%**. Aur sabse zyada requests tumhare sabse active (aur valuable) users karte hain, wahi tail latency sabse zyada jhelte hain.

::: tip
Percentiles ko average nahi kar sakte. 10 servers ke p99 ka average poore system ka p99 nahi hota. Sahi tareeka: har server se **histogram** (Prometheus histogram, HdrHistogram) bhejo aur merged histogram se percentile nikaalo. Spring Boot Actuator + Micrometer mein `percentiles-histogram` enable karna isi liye hota hai.
:::

### Tail latency aur fan-out

Search service ek query ko 100 shards pe bhejti hai (fan-out) aur sabka jawab aane ke baad hi result deti hai. Har shard ki 1% requests 1 second se slow hain. Ab user ki request slow hogi agar 100 mein se **koi bhi ek** shard slow ho:

P(kam se kam ek slow) = 1 − 0.99^100 ≈ **63%**

Matlab har shard pe "rare" 1% tail, poore system ke liye majority case ban gaya. Ye Google ke famous paper "The Tail at Scale" (Dean aur Barroso, 2013) ka point hai. Fixes ka preview: strict timeouts, **hedged requests** (p95 time ke baad same request doosre replica ko bhi bhejo, jo pehle aaye wo lo), aur partial results ("99 shards ka jawab dikha do"). Detail [hld-21](#/topic/hld-21) mein.

### Little's Law: kitni requests ek saath "andar" hain

Queueing theory ka sabse kaam ka formula, aur bilkul simple:

**L = λ × W**

- **L** = system mein average kitni requests ek saath hain (concurrency, "in flight")
- **λ** = arrival rate (throughput, requests/second)
- **W** = har request system mein average kitna time bitati hai (latency, seconds)

**Worked example: order service ko size karna.**

Peak traffic 3,000 RPS hai, average latency 200 ms (zyada time DB aur payment service ke wait mein jaata hai).

1. Concurrency = 3,000 × 0.2 = **600 requests in flight**.
2. Tomcat ka default `server.tomcat.threads.max` 200 hai. Load test se pata chala ek instance 120 concurrent requests pe comfortable hai (CPU ~60%).
3. Instances = 600 / 120 = **5**. Ek instance deploy ya crash mein bhi ho sakta hai, toh N+1 = **6**.

Same law DB ke liye: har request average 2 queries chalati hai, har query 15 ms. Toh DB pe busy connections = 3,000 × (2 × 0.015) = **90 connections average**. Ye number DB ki `max_connections` se compare karna padega (neeche bottlenecks section mein).

**Ulta use, jo interview mein bahut impress karta hai:** payment service slow ho gayi, latency 200 ms se 2 s ho gayi. Traffic wahi 3,000 RPS. Concurrency = 3,000 × 2 = **6,000**! Threads khatam, requests queue mein, timeouts, clients retry karte hain, load aur badhta hai. Ek slow dependency ne poori service gira di. Yahi **cascading failure** hai, aur isliye timeouts, bulkheads aur circuit breakers zaroori hain ([hld-21](#/topic/hld-21)).

::: note
Virtual threads (`spring.threads.virtual.enabled=true`, [mt-13](#/topic/mt-13)) thread limit ko hata dete hain, par Little's Law nahi hatta. 6,000 concurrent requests ab threads pe nahi atkengi, seedha DB connection pool ya downstream service pe atkengi. Bottleneck move hua, gaya nahi.
:::

### Utilization: 100% ke paas queue kyun phat jaati hai

Toll plaza socho. Booth 50% busy hai toh gaadi aate hi nikal jaati hai. 95% busy hai toh ek chhota sa burst aaya aur lambi line lag gayi, jo der tak khatam nahi hoti. Simple queueing model (M/M/1) ka approximate formula:

**Response time ≈ service time / (1 − utilization)**

| Utilization | Response time (service time 10 ms) |
|---|---|
| 50% | 20 ms |
| 80% | 50 ms |
| 90% | 100 ms |
| 95% | 200 ms |
| 99% | 1,000 ms |

Real systems exactly M/M/1 nahi hote, par curve ka shape yahi hai: 80% ke baad **hockey stick**. Isliye production servers ko 60–70% target utilization pe chalaate hain. Bacha hua headroom spikes, ek instance ke girne aur deploys ke liye hai. "CPU 40% pe hai, paisa waste ho raha hai" wali soch galat hai; wo 40% tumhara insurance hai.

## Vertical scaling (scale up)

Same machine ko bada karo: zyada CPU, zyada RAM, tez disk (NVMe), better network. Code mein koi change nahi.

**Aaj ye kitna door jaata hai?** Kaafi door. AWS ke general-purpose instances 192 vCPU aur 768 GiB RAM tak aate hain, aur high-memory U7i instances 896 vCPU aur 32 TiB RAM tak. Ek achhe bade box pe ek PostgreSQL ya MySQL primary hazaaron queries per second aaram se sambhal leta hai. Stack Overflow saalon tak gine-chune bade SQL Server machines pe chala. Isliye "database ko shard karo" pehla jawab nahi hona chahiye.

**Pros:**

- Zero code change, architecture same.
- Ek machine = koi distributed systems problem nahi. Transactions, joins, strong consistency sab free mein.
- Ops simple: ek cheez monitor karni hai, ek cheez backup karni hai.

**Cons:**

- **Hard ceiling**: sabse bada instance bhi ek limit hai. Uske baad kahin jaane ki jagah nahi.
- **Cost curve**: on-prem mein top-end hardware ki keemat non-linear badhti hai. Cloud mein ek instance family ke andar price roughly linear hai, par ceiling wahi rehti hai aur special high-memory boxes premium pe milte hain.
- **SPOF**: ek box gaya toh sab gaya.
- **Resize = downtime**: EC2 ka instance type badalne ke liye stop/start karna padta hai. Managed DB (RDS Multi-AZ) pe standby pehle resize hota hai phir failover, toh downtime chhota hota hai, par zero nahi.
- **Diminishing returns**: single-threaded code, lock contention aur bahut bade JVM heap ke GC pauses (ZGC ye kaafi had tak theek karta hai, [java-16](#/topic/java-16)) ki wajah se 2x hardware se 2x throughput nahi milta.

## Horizontal scaling (scale out)

Ek jaisi kai machines lagao aur load unme baanto. Iske liye do cheezein chahiye:

1. Ek **load balancer** jo requests baante aur mare hue instances ko rotation se nikaale ([hld-05](#/topic/hld-05)).
2. **Stateless** app, taaki koi bhi request koi bhi instance handle kar sake (next section).

```mermaid
flowchart LR
    subgraph V["Vertical: ek bada box"]
        U1[Users] --> B["App server, 64 vCPU"]
    end
    subgraph H["Horizontal: kai chhote boxes"]
        U2[Users] --> LB[Load balancer]
        LB --> A1[App 1]
        LB --> A2[App 2]
        LB --> A3[App 3]
    end
```

**Pros:** practically koi ceiling nahi, commodity hardware, fault tolerance (ek instance gaya, baaki chal rahe), incremental growth (3 se 4, poora box badalna nahi), autoscaling possible, rolling deploys bina downtime.

**Cons:** complexity. Load balancer, service discovery, state ko bahar nikaalna, network calls jo fail ho sakti hain, distributed data ke problems (consistency, distributed transactions), aur monitor karne ke liye 50 machines.

| | Vertical (scale up) | Horizontal (scale out) |
|---|---|---|
| Kaise | Bada machine | Zyada machines |
| Limit | Hardware ki ceiling | Practically nahi (stateless tier ke liye) |
| Code change | Nahi | State bahar nikaalna padta hai |
| Fault tolerance | Nahi, SPOF | Haan, redundancy built-in |
| Downtime for scaling | Usually haan (resize) | Nahi, instance add karo |
| Consistency | Easy, ek machine | Mushkil, data multiple jagah |
| Ops complexity | Kam | Zyada (LB, discovery, deploys) |
| Best for | Databases, early stage | Stateless app tier, web servers, workers |

**Realistic advice, jo real companies follow karti hain:**

- **Stateless app tier**: shuru se horizontal. Kam se kam 2 instances, 2 alag availability zones mein, chahe traffic kam ho. Ye scaling se zyada availability ke liye hai.
- **Database**: pehle vertical, phir read replicas aur caching, aur sharding sabse aakhir mein, kyunki uski complexity sabse zyada hai.
- Short mein: **stateless cheezein scale out by default, stateful cheezein scale up first, scale out when you must.**

## Stateless services: horizontal scaling ki shart

**Stateless service** = koi bhi request kisi bhi instance pe jaaye, result same aayega. Instance ki local memory ya disk mein aisa kuch nahi jo agli request ko chahiye. DevOps ki bhasha mein: servers **cattle hain, pets nahi**. Koi bhi instance kabhi bhi mare, naya aa jaaye, kuch lost nahi hona chahiye.

Dhyan rahe: stateless ka matlab "system mein state nahi" nahi hai. State hai, bas **app process ke bahar** hai, shared stores mein (DB, Redis, S3, Kafka). App tier stateless, data tier stateful. Scaling ka saara asli dard data tier mein hai.

### "State" asal mein kya kya hai

Ye list zyada lambi hai jitna log sochte hain. Har item ek chhupa hua landmine hai jo doosra instance add karte hi phatta hai:

| State | Multiple instances pe kya bigadta hai | Kahan shift karo |
|---|---|---|
| HTTP session (login, cart) | Request 1 instance A pe gayi, request 2 B pe, B bolta hai "login karo" | Redis (Spring Session) ya JWT ([hld-01](#/topic/hld-01)) |
| In-memory cache (Caffeine, static HashMap) | Har instance ki alag copy, update pe kuch instances stale data dete hain | Redis / Memcached, ya chhota local cache + short TTL ([hld-13](#/topic/hld-13)) |
| Local disk files (uploads, generated PDFs) | File A ki disk pe hai, download B se gaya: 404. Instance mara toh file gayi | Object storage (S3, GCS) + presigned URLs, upar CDN |
| In-process scheduled jobs (`@Scheduled`) | 10 instances = job 10 baar chali = customer ko 10 emails | Distributed lock (ShedLock), ya alag scheduler / worker |
| In-memory background work (`@Async`, ExecutorService queue) | Instance mara, queue mein pada kaam gaya | Durable queue (SQS, Kafka, RabbitMQ) + workers ([hld-18](#/topic/hld-18)) |
| WebSocket connections | User X instance A se juda hai, uska message B pe aaya | Connection registry + pub/sub ([hld-03](#/topic/hld-03)) |
| Local counters, rate limits | Limit 100/min thi, 10 instances pe har ek ka alag counter = 1,000/min | Redis counters (`INCR` + `EXPIRE`) ya gateway tier ([hld-20](#/topic/hld-20)) |
| Local config files | Instances mein config drift | Environment variables, config server |
| Logs on local disk | Instance mara toh logs gaye, 50 machines pe grep | stdout → central log pipeline ([hld-22](#/topic/hld-22)) |

::: warn
"Sticky sessions laga do, problem solve" ek trap hai. Load balancer ek user ko hamesha same instance pe bhejega, toh session local reh sakta hai. Par load uneven ho jaata hai, instance mara toh uske saare users ka session gaya, aur scale-in ya deploy pe users logout ho jaate hain. Sticky sessions sirf tab jab koi aur option na ho (legacy app), aur tab bhi temporary ([hld-05](#/topic/hld-05)).
:::

### Before aur after

**Before**: har instance apna session, apni files, apna cron rakhta hai. Doosra instance add karte hi bugs.

```mermaid
flowchart LR
    LB[Load balancer] --> S1["App 1 - sessions, files, cron"]
    LB --> S2["App 2 - sessions, files, cron"]
    S1 --> DB[(Database)]
    S2 --> DB
```

**After**: app instances identical aur disposable. State shared stores mein.

```mermaid
flowchart LR
    LB[Load balancer] --> A1[App 1]
    LB --> A2[App 2]
    LB --> A3[App 3]
    A1 & A2 & A3 --> R[("Redis - sessions, cache, counters")]
    A1 & A2 & A3 --> DB[(Database)]
    A1 & A2 & A3 --> S3[("S3 - files")]
    A1 & A2 & A3 --> Q[["Queue - background jobs"]]
    Q --> W[Workers]
```

Ab App 4 add karo ya App 2 maar do, kisi user ko farak nahi padta.

### Spring Boot angle

**1. Sessions Redis mein.** `spring-session-data-redis` dependency add karo aur Redis ka connection do. Spring Boot auto-configure kar deta hai, aur `HttpSession` transparently Redis mein store hone lagta hai. Controller code bilkul same rehta hai.

```yaml
spring:
  data:
    redis:
      host: redis.internal
      port: 6379
  session:
    timeout: 30m
```

**2. `@Scheduled` har instance pe chalta hai.** Ye sabse common production bug hai jo pehli baar scale-out karte hi aata hai. Fix: distributed lock, jaise **ShedLock**. Lock ek shared table (DB) ya Redis mein hota hai; jo instance lock le paata hai wahi job chalata hai.

```java nocheck
@Configuration
@EnableScheduling
@EnableSchedulerLock(defaultLockAtMostFor = "PT30M")
class SchedulingConfig { }

@Component
class InvoiceJob {

    private final InvoiceService invoiceService;

    InvoiceJob(InvoiceService invoiceService) {
        this.invoiceService = invoiceService;
    }

    // Without the lock, 10 instances would send 10 copies of every invoice at 2 AM.
    @Scheduled(cron = "0 0 2 * * *")
    @SchedulerLock(name = "dailyInvoiceJob", lockAtMostFor = "PT30M", lockAtLeastFor = "PT1M")
    public void sendDailyInvoices() {
        // Must still be idempotent: if the job outlives lockAtMostFor, another instance may start it.
        invoiceService.sendPendingInvoices();
    }
}
```

`lockAtMostFor` isliye hai ki lock lene wala instance beech mein mar jaaye toh lock hamesha ke liye na atke. Iska side effect: job agar us time se lambi chali toh doosra instance bhi shuru kar sakta hai. Isliye job ko **idempotent** banao ("pending" invoices hi bhejo, bheje hue ko mark karo). Bade systems mein scheduled kaam ek alag scheduler service ya queue pe jaata hai ([Distributed Job Scheduler design](#/topic/hld-d17)).

**3. Graceful shutdown.** Scale-in ya deploy pe instance ko maarna roz ka kaam hai. Bina graceful shutdown ke, jo requests beech mein thi wo 502 ban jaati hain.

```yaml
server:
  shutdown: graceful          # default since Spring Boot 3.4
spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s
```

Sahi flow:

1. Load balancer / Kubernetes instance ko rotation se nikaalta hai (naya traffic band).
2. Process ko **SIGTERM** milta hai.
3. App naye requests lena band karta hai, in-flight requests khatam karta hai (max 30 s), connections aur pools band karta hai.
4. Process exit.

Kubernetes mein ek baarik baat: endpoint removal aur SIGTERM lagbhag ek saath hote hain, toh kuch requests SIGTERM ke baad bhi aa sakti hain. Isliye log `preStop` hook mein 5–10 second ka sleep daalte hain, aur `terminationGracePeriodSeconds` (default 30 s) ko Spring ke shutdown timeout se bada rakhte hain.

### 12-factor checklist

[The Twelve-Factor App](https://12factor.net) cloud apps ke liye ek purani par aaj bhi sahi checklist hai. Scaling ke liye ye factors sabse zaroori hain:

| Factor | Matlab | Spring Boot mein |
|---|---|---|
| Config | Config environment mein, code ya image mein nahi | Env vars, `application-{profile}.yml`, config server |
| Backing services | DB, Redis, queue sab "attached resources", URL badlo aur swap ho jaaye | Connection strings config se |
| Processes | Stateless, share-nothing | Upar wali table |
| Concurrency | Scale = zyada processes | Zyada instances / pods |
| Disposability | Fast startup, graceful shutdown | Graceful shutdown, lazy init jahan theek ho |
| Logs | Logs = event stream, stdout pe | JSON logs stdout pe, collector uthaata hai |

### Idempotent handlers

Horizontal world mein **duplicate execution normal hai**, exception nahi. Load balancer timeout pe retry karta hai, client retry karta hai, queue at-least-once deliver karti hai, scheduler ka lock expire ho jaata hai. Har write handler se poochho: "Ye do baar chala toh kya hoga?"

Common tareeke: idempotency key + DB unique constraint, upsert (`INSERT ... ON CONFLICT DO NOTHING`), aur consumers ke liye "processed message IDs" table. Detail [hld-17](#/topic/hld-17) mein.

## Availability: scaling ka doosra chehra

Horizontal scaling sirf zyada load ke liye nahi, **zinda rehne** ke liye bhi hai. Ek machine kabhi na kabhi marti hi hai: hardware fail, kernel panic, OOM, bad deploy.

### SPOF aur redundancy

**SPOF (Single Point of Failure)** = wo component jiske girne se poora system gir jaaye. Classic examples: ek hi DB primary bina standby ke, ek hi load balancer, ek hi Redis, ek AZ mein ek hi NAT gateway, aur mazaak mein, "wo ek engineer jise deploy karna aata hai".

Fix hai **redundancy**, do style mein:

- **Active-active**: saare copies traffic lete hain (stateless app servers). Ek gaya toh baaki uska load le lete hain.
- **Active-passive**: ek primary kaam karta hai, standby wait karta hai, failover pe standby aage aata hai (DB primary + standby). Failover mein seconds se minute lagte hain.

### Nines ka table

| Availability | Downtime / year | Downtime / month (30 din) |
|---|---|---|
| 99% (two nines) | 3.65 din | 7.2 ghante |
| 99.9% (three nines) | 8.76 ghante | 43.2 min |
| 99.95% | 4.38 ghante | 21.6 min |
| 99.99% (four nines) | 52.6 min | 4.32 min |
| 99.999% (five nines) | 5.26 min | 25.9 sec |

Har extra nine roughly **10x mehenga** padta hai: zyada redundancy, zyada automation, multi-AZ se multi-region, aur bahut zyada discipline. 99.999% ka matlab saal mein 5 minute: itna time toh ek insaan ko pager uthake laptop kholne mein lag jaata hai. Five nines sirf automated failover se aata hai.

### Series vs parallel: availability ka math

**Series** (request ko saare components se guzarna hai): availabilities **multiply** hoti hain.

LB 99.99% → app tier 99.95% → DB 99.9%:

0.9999 × 0.9995 × 0.999 ≈ **99.84%**, yaani saal mein ~14 ghante downtime.

Lesson: chain ki availability uske sabse kamzor link se bhi **kam** hoti hai. Har naya synchronous dependency availability ghataata hai.

**Parallel** (redundant copies, koi ek bhi zinda ho toh kaam chalega): failure probabilities multiply hoti hain.

A = 1 − (1 − A₁) × (1 − A₂)

Do app instances, har ek sirf 99%: 1 − 0.01 × 0.01 = **99.99%**. Teen instances: 99.9999%. Sasti machines se mehengi availability!

**Worked example:** app tier = 3 instances, har ek 99.5%, parallel mein → 1 − 0.005³ ≈ 99.99999%. Ab isko series mein DB (99.95%) ke saath lagao → total ≈ **99.95%**. Redundant app tier ke baad poori kahani DB decide karta hai. Isliye senior engineers pehle stateful SPOFs dhoondhte hain.

::: warn
Parallel formula ek badi assumption pe khada hai: failures **independent** hain. Real life mein aksar nahi hote. Saare instances same AZ mein, same bad config push, same buggy deploy, same expired certificate, same shared DB: ek jhatke mein sab gire. Production outages ka sabse bada source deploys aur config changes hain, hardware nahi. Isliye canary releases aur staged rollouts ([hld-05](#/topic/hld-05)) bhi availability ka hissa hain.
:::

### Failure domains

Redundancy tabhi kaam karti hai jab copies **alag failure domains** mein hon:

| Failure domain | Kya girta hai | Bachav |
|---|---|---|
| Process / instance | Crash, OOM, bad host | Multiple instances, health checks |
| Rack / physical host | Power supply, top-of-rack switch | Spread placement (cloud mostly khud karta hai) |
| Availability Zone (AZ) | Ek data center group: power, cooling, network, flood | Multi-AZ: app instances 2–3 AZs mein, DB standby doosre AZ mein |
| Region | Poora region (rare par hota hai) | Multi-region: mehenga aur complex, sirf jab business maange |

AZs ek region ke andar kuch kilometers door alag buildings hain, alag power ke saath, aur unke beech latency single-digit milliseconds hoti hai. Isliye multi-AZ ab default hai. Region-level outages rare hain par hote hain: October 2025 mein AWS `us-east-1` ke DynamoDB endpoint ke DNS issue ne kai bade apps ko ghanton tak gira diya. Multi-region ka design aage ke chapters aur designs mein aayega.

### N+1, N+2 aur AZ capacity

- **N+1**: peak ke liye N instances chahiye, toh N+1 chalao, taaki ek ke girne (ya deploy mein hone) pe bhi peak handle ho.
- **N+2**: ek fail ho aur ek maintenance mein ho, tab bhi chalna chahiye. Critical systems ke liye.
- **AZ level**: 3 AZs mein deploy kiya. Ek AZ gaya toh baaki 2 ko poora peak uthaana hai, toh har AZ mein peak ka **50%** capacity chahiye. Total provisioned = 150% of peak.

AWS iske liye term use karta hai **static stability**: AZ girne pe system bina naye instances launch kiye chalta rahe. Kyun? Kyunki badi outage mein cloud ka control plane (naye instances dena) khud slow ya down ho sakta hai, aur sab customers ek saath capacity maang rahe hote hain. Jo capacity pehle se chal rahi hai, wahi asli capacity hai.

## Har tier alag tarah scale hota hai

| Tier | Scale karna kitna mushkil | Technique |
|---|---|---|
| Static content | Easy | CDN ([hld-06](#/topic/hld-06)) |
| Load balancer | Managed, mostly khud scale hota hai | [hld-05](#/topic/hld-05) |
| Stateless app servers | Easy | Zyada instances + autoscaling |
| Cache | Medium | Redis Cluster, key-based sharding ([hld-13](#/topic/hld-13)) |
| Queue | Medium | Partitions, consumer groups ([hld-18](#/topic/hld-18)) |
| Database | Sabse mushkil | Vertical, read replicas ([hld-10](#/topic/hld-10)), caching, sharding ([hld-11](#/topic/hld-11)), sahi DB choose karna ([hld-08](#/topic/hld-08)) |

Database sabse mushkil kyun? Kyunki data ko kahin rehna hai, writes usually ek primary pe jaate hain, aur jaise hi data do jagah hua, consistency ka sawaal aa jaata hai. App server ki copy banana free hai; data ki copy banana trade-offs ka pitara hai.

**Read-heavy vs write-heavy** pehle pehchaano, kyunki fix alag hai:

- **Read-heavy** (product catalog, news feed, profile pages; 100:1 read:write common hai): cache + read replicas + CDN.
- **Write-heavy** (metrics, logs, clicks, chat messages): batching, queue se smoothing, sharding, write-optimized storage jaise LSM-tree based stores ([hld-09](#/topic/hld-09)).

### Async processing: queue ek shock absorber hai

Synchronous path pe sirf wahi kaam karo jo user ke response ke liye zaroori hai. Baaki queue mein daal do.

```mermaid
flowchart LR
    U[User] -->|place order| API[Order API]
    API -->|save| DB[(Orders DB)]
    API -->|publish OrderPlaced| Q[[Queue]]
    API -->|201 Created| U
    Q --> E[Email worker]
    Q --> I[Invoice PDF worker]
    Q --> A[Analytics worker]
```

Order save hua, event publish hua, user ko turant jawab. Email, invoice PDF aur analytics apni speed se chalte hain. Spike aaya toh **queue ki length badhti hai**, servers nahi girte; workers dheere dheere backlog khatam karte hain. Trade-offs: eventual consistency (email 30 second late aa sakta hai), consumers idempotent hone chahiye (at-least-once delivery), aur queue lag monitor karna padta hai. Detail [hld-18](#/topic/hld-18) mein.

## Autoscaling

Manually instances add karna raat 2 baje kisi ko pager se uthana hai. **Autoscaling** metrics dekh ke instance count khud badhata ghataata hai.

| Type | Kaise kaam karta hai | Kab |
|---|---|---|
| Target tracking (reactive) | Ek metric ka target do (CPU 60%, ya 1,000 requests per instance), system khud instances adjust kare | Default choice |
| Step scaling | Thresholds: CPU > 70% toh +2, > 90% toh +5 | Jab fine control chahiye |
| Scheduled | Time pe: roz 9 AM pe min 10, raat 11 PM pe min 3 | Known patterns: office hours, 10 AM Tatkal, midnight sale |
| Predictive | Pichle hafton ke traffic se forecast karke pehle hi scale | Strong daily/weekly patterns |

### Sahi metric chunna

- **CPU-bound service** (JSON processing, image resize): CPU utilization theek hai.
- **I/O-bound JVM service** (zyada time DB/downstream ke wait mein): CPU 30% pe hai par saare threads busy hain aur latency badh rahi hai. Yahan CPU dhokha deta hai. Requests per instance, concurrency, ya latency pe scale karo.
- **Queue workers**: queue backlog per worker (messages / workers). Kubernetes mein KEDA iske liye popular hai.

### Gotchas jo production mein kaatte hain

- **Warm-up**: naya JVM instance pehle minute slow hota hai: class loading, JIT compilation, connection pools khaali, local caches cold. Agar LB usko turant poora traffic de de toh wo bhi overload. Fixes: readiness probe tabhi pass ho jab app warm ho, LB pe slow start ([hld-05](#/topic/hld-05)), aur faster startup ke tools: JDK 24+ ka AOT cache (Project Leyden), CRaC, ya GraalVM native image.
- **Provisioning time**: naya VM + app start = 2–5 minute. Existing node pe naya container seconds mein, par node khud chahiye toh phir minutes.
- **Cooldown / stabilization**: scale out ke turant baad metric girta hai, autoscaler scale in kar deta hai, phir metric badhta hai... ye **flapping** hai. Rule: scale out tez, scale in dheere.
- **Scale-in safety**: instance maarne se pehle graceful shutdown aur connection draining. Workers ko beech job mein mat maaro (lifecycle hooks, queue visibility timeout).
- **Min / max bounds**: min ≥ 2 (alag AZs mein). Max isliye zaroori hai ki autoscaler DB ko connections se na dubo de aur bill na phat jaaye. Max bound ek safety feature hai, limitation nahi.

### Kubernetes HPA, ek paragraph mein

**Horizontal Pod Autoscaler** default roughly har 15 second metrics dekhta hai aur formula lagata hai: desiredReplicas = ceil(currentReplicas × currentMetric / targetMetric). 4 pods, CPU 90%, target 60% → ceil(4 × 90 / 60) = **6 pods**. CPU utilization pod ke CPU **requests** ke relative hota hai, toh requests set karna zaroori hai. Scale-down ke liye default 5 minute ka stabilization window hota hai (flapping se bachne ke liye). Pods ko chalne ke liye nodes chahiye, wo Cluster Autoscaler ya Karpenter laate hain. Custom metrics (RPS, queue length) Prometheus adapter ya KEDA se aate hain.

### 10x spike: autoscaling tumhe nahi bachayega

Autoscaling **reactive** hai: metric badhe → autoscaler decide kare (1–2 min) → instance boot + warm-up (2–5 min). Par spike seconds mein aata hai: midnight sale shuru hui, 10 AM Tatkal window khuli, IPL final ka last over, ya tumne 5 crore users ko ek saath push notification bhej diya.

Tab tak kya hota hai: existing instances overload → latency explode (wo utilization curve yaad karo) → health checks timeout → LB "unhealthy" instances ko nikaal deta hai → bache hue instances pe aur zyada load → wo bhi girte hain. Ye **death spiral** hai.

Bachav:

1. **Pre-scale known events**: Flipkart Big Billion Days jaise sales ke liye hafton pehle capacity planning, load tests, aur event se pehle hi scheduled scaling. Cache warm, DB capacity pehle se badi.
2. **Load shedding**: overload pe kuch requests ko jaldi `503` / `429` de do taaki baaki successfully serve hon. Priority rakho: checkout aur payment pehle, recommendations baad mein.
3. **Graceful degradation**: feature flags se non-critical features band (recommendations, reviews, "people also bought").
4. **Virtual waiting room**: ticketing (BookMyShow, IRCTC) mein users ko queue mein rakho aur controlled rate se andar bhejo.
5. **Rate limiting** ([hld-20](#/topic/hld-20)) aur push notifications ko batches mein stagger karna.

::: interview
"Traffic 10x ho gaya toh?" ka jawab sirf "autoscaling" mat do. Bolo: "Stateless tier autoscale karega, par reactive scaling ko minutes lagte hain, isliye known events pe pre-scale karenge. Sudden spike ke liye load shedding aur graceful degradation rakhenge, aur DB ko protect karne ke liye autoscaling ka max bound aur connection pooling." Ye layered answer senior signal hai.
:::

## 1 user se crore users tak: evolution story

Ye story interview mein baar baar kaam aati hai, kyunki har step ek **bottleneck** ka jawab hai. Order yaad rakho, aur har step ka trigger bhi.

| Step | Kya kiya | Kis bottleneck ne majboor kiya |
|---|---|---|
| 1. Single server | App + DB ek hi machine pe | Shuruaat, simple |
| 2. Alag DB server | App aur DB alag machines, dono vertically scale | App aur DB CPU/RAM ke liye lad rahe the |
| 3. LB + multiple app servers | Stateless app, sessions Redis mein | Ek app server ka CPU full, aur wo SPOF tha |
| 4. Cache | Hot reads Redis se | DB pe repeated reads ka load |
| 5. CDN | Static assets, images, videos edge se | Bandwidth aur door ke users ki latency |
| 6. Read replicas | Reads replicas pe, writes primary pe | Cache ke baad bhi DB primary read-saturated |
| 7. Queue + workers | Slow side-work async | Emails, image processing ne request latency badhayi; spikes |
| 8. Sharding / functional split | Data multiple primaries mein baanta | Writes ya data size ek primary se bahar |
| 9. Multi-region | Users ke paas regions, DR | Global users ki latency, region-level outage risk |

End state roughly aisa dikhta hai:

```mermaid
flowchart LR
    U[Users] --> CDN[CDN]
    CDN --> LB[Load balancer]
    LB --> A[Stateless app servers]
    A --> C[(Redis cache)]
    A --> P[(DB primary)]
    A --> RR[(Read replicas)]
    P -. replication .-> RR
    A --> Q[[Queue]]
    Q --> W[Workers]
```

Sharding se pehle ek sasta step aksar hota hai: **functional partitioning**. Orders, users aur catalog ko alag databases (ya services) mein le jao. Har DB chhota, har ek apni speed se scale. Asli sharding (ek table ka data multiple machines pe) tab jab ek domain akela bhi ek machine se bada ho jaaye.

::: tip
Ye saare steps day one pe mat lagao. Har box complexity aur cost laata hai. Interview mein bhi pehle simple design, phir numbers dikhao ki kahan tootega, phir wahi step lagao. "Premature sharding" utna hi bura hai jitna premature optimization.
:::

## Bottleneck kaise dhoondhein

"Scale karo" se pehle "kya scale karna hai" pata hona chahiye. Galat tier scale kiya toh paisa gaya, problem wahi.

### USE aur RED methods

- **USE** (Brendan Gregg), **resources** ke liye: har resource ka **U**tilization (kitna busy), **S**aturation (kitna kaam wait kar raha hai, queue length), **E**rrors. Resources sirf CPU, memory, disk, network nahi; software resources bhi: thread pools, DB connection pools, file descriptors.
- **RED** (Tom Wilkie), **services** ke liye: **R**ate (requests/sec), **E**rrors (failed/sec), **D**uration (latency distribution).
- Google SRE ke **four golden signals**: latency, traffic, errors, saturation. RED + saturation.

Practical flow: RED se pata chalta hai **kaunsi service** dukhi hai, USE se pata chalta hai uske andar **kaunsa resource** saturate hai.

### Amdahl's law: serial hissa speedup ko capped rakhta hai

Agar kaam ka fraction p parallel ho sakta hai aur (1 − p) serial hai, toh n machines/cores se speedup:

**Speedup = 1 / ((1 − p) + p / n)**

Sirf 5% kaam serial hai (p = 0.95). 10 machines se speedup = 1 / (0.05 + 0.095) ≈ **6.9x**, 10x nahi. Infinite machines se bhi max **20x** (1 / 0.05). Wo 5% serial hissa chhat hai.

Distributed systems mein "serial hissa" kya hota hai? Ek **hot row** (flash sale mein iPhone ka inventory count), ek global counter, single-partition Kafka topic, ek `synchronized` block, ek single-leader DB jahan saare writes jaate hain. Inko dhoondho aur todo (counter shard karo, Redis atomic `DECR`, partition badhao), warna 100 servers bhi kaam nahi aayenge.

### Contention: connection pool ka math (sabse common real trap)

Scenario jo almost har company mein ek baar hota hai:

- HikariCP ka default `maximumPoolSize` = **10**.
- PostgreSQL ka default `max_connections` = **100** (MySQL ka 151).
- Normal din: 6 instances × 10 = 60 connections. Sab theek.
- Sale ka din: autoscaler ne 15 instances kar diye: 15 × 10 = **150 connections**. Naye instances start hote hi Postgres bolta hai `FATAL: sorry, too many clients already`. Naye instances unhealthy, purane overloaded. Autoscaling ne hi outage kar diya!

Aur limit ke andar bhi: Postgres mein har connection ek alag process hai jo memory leta hai, aur hazaaron active connections pe context switching se throughput **ghatta** hai. Zyada connections ≠ zyada speed.

Fixes:

1. **Math karo**: max_instances × pool_size + admin/migration headroom ≤ DB ki max_connections.
2. **Pool chhota rakho**: Little's Law se sizing karo (upar 90 busy connections wala example). HikariCP ki pool sizing guide ka starting point DB server ke liye `connections = (core_count × 2) + effective_spindle_count` hai: chhote pools aksar tez hote hain.
3. **Connection pooler** beech mein: PgBouncer (transaction mode) ya AWS RDS Proxy, jo hazaaron client connections ko DB ke chand connections pe multiplex karte hain.
4. Reads replicas aur cache pe, taaki primary pe connections kam lagein.
5. Autoscaling ka **max bound** DB capacity ke hisaab se.

**Lock contention** bhi isi family ka hai. Flash sale mein sab `SELECT ... FOR UPDATE` same inventory row pe kar rahe hain. App servers badhaoge toh contention **badhega**, ghatega nahi. Golden rule: **bottleneck ko scale karo, aasaan tier ko nahi.** DB bottleneck hai toh app servers badhana aag mein ghee daalna hai.

## Interview angle

Design round mein scaling ki baat karne ka ek pattern hai:

1. **Simple se shuru karo.** Pehle ek working design: LB, stateless app servers, ek DB. Day one pe sharding aur multi-region mat banao.
2. **Numbers se scale karo.** Estimation ([hld-07](#/topic/hld-07)) se QPS, storage, read:write ratio nikaalo. "Peak 20,000 read QPS aur 500 write QPS hai, toh ye read-heavy hai: cache aur replicas."
3. **Fix se pehle bottleneck ka naam lo.** "Is design mein pehle DB primary tootega kyunki..." phir fix. Ulta order (pehle Kafka, Redis, sharding bol dena, phir reason dhoondhna) junior signal hai.
4. **Stateless app tier explicitly bolo.** "App servers stateless hain: sessions Redis/JWT mein, files S3 mein, background kaam queue pe. Isliye LB ke peeche freely scale."
5. **SPOFs khud pakdo.** Apne diagram pe ungli rakh ke poochho "ye gira toh?": DB primary (standby + failover), Redis (replica), LB (managed, multi-AZ).
6. **Trade-offs bolo.** Har scaling step complexity, cost ya consistency mein kuch leta hai. Replicas = replication lag, cache = stale data, queue = eventual consistency, sharding = cross-shard queries mushkil.

::: interview
Little's Law ek line mein drop karo jab capacity ki baat ho: "3,000 RPS aur 200 ms latency matlab ~600 requests in flight. Agar downstream 2 second ka ho gaya toh 6,000 ho jaayengi, isliye timeouts aur circuit breaker chahiye." Interviewer ko turant dikhta hai ki tum formula se soch rahe ho, guess se nahi.
:::

::: interview
Availability poochi jaaye toh math dikhao: "Teen components series mein, 99.99, 99.95 aur 99.9: total ~99.84%. App tier redundant hai toh effectively DB decide karta hai, isliye DB ke liye Multi-AZ standby." Aur khud caveat do: "Ye independent failures maan ke hai; bad deploy saare instances ek saath gira sakta hai, isliye canary."
:::

::: interview
"Vertical ya horizontal?" ka balanced jawab: "App tier horizontal, kyunki stateless hai aur redundancy bhi chahiye. DB pehle vertical aur read replicas, kyunki ek bada primary kaafi door tak jaata hai aur sharding ki complexity tabhi justify hoti hai jab writes ya data size ek machine se bahar ho."
:::

::: card
@q Scalability aur performance mein kya fark hai?
@a Performance problem: ek akele user ke liye bhi system slow hai. Scalability problem: ek user ke liye fast hai par load badhne pe slow ya down ho jaata hai. Scalable system mein resources add karne pe performance roughly same rehti hai aur cost load ke saath roughly linear badhti hai.
:::

::: card
@q Latency aur throughput mein kya fark hai? Ek ko badhane se doosra kaise affect hota hai?
@a Latency = ek request ka time (ms), throughput = per second kitni requests complete (RPS). Highway analogy: lanes badhane se throughput badhta hai, ek car ki travel time nahi ghatti. Batching (Kafka `linger.ms`) throughput badhata hai par har request ki latency badhata hai.
:::

::: card
@q Latency ke liye average ki jagah percentiles kyun dekhte hain?
@a Average outliers mein chhup jaata hai ya aisa number deta hai jo kisi user ne experience hi nahi kiya (98 requests 10 ms, 2 requests 5 s → average 110 ms). p50 typical user, p99 slowest 1% batata hai. SLOs usually p99 pe hote hain. Aur percentiles ko servers ke across average nahi kar sakte; histograms merge karke nikaalo.
:::

::: card
@q Tail latency amplification kya hai?
@a Jab ek request kai backends pe fan-out hoti hai aur sabka jawab chahiye, toh kisi ek ke slow hone ka chance bahut badh jaata hai. 100 shards, har ek 1% slow: 1 − 0.99^100 ≈ 63% requests slow. Fixes: timeouts, hedged requests (p95 ke baad doosre replica ko bhi bhejo), partial results.
:::

::: card
@q Little's Law kya hai? Ek example do.
@a L = λ × W: system mein concurrent requests = throughput × average latency. 3,000 RPS × 0.2 s = 600 requests in flight; agar ek instance 120 concurrent sambhalta hai toh 5 instances + 1 buffer. Ulta: latency 2 s ho gayi toh same traffic pe 6,000 in flight, thread pools exhaust, cascading failure.
:::

::: card
@q Servers ko 95% utilization pe kyun nahi chalaate?
@a Queueing ki wajah se response time ≈ service time / (1 − utilization). 50% pe 2x, 90% pe 10x, 99% pe 100x. 80% ke baad curve hockey stick hai, chhota burst bhi lambi queue bana deta hai. Isliye 60–70% target; bacha headroom spikes, instance failure aur deploys ke liye.
:::

::: card
@q Vertical aur horizontal scaling ke pros aur cons batao.
@a Vertical: bada machine, zero code change, ek box pe transactions aur consistency easy; par hard ceiling, SPOF, resize pe downtime, top-end pe cost aur diminishing returns. Horizontal: zyada machines, practically no ceiling, redundancy aur rolling deploys; par LB, stateless design, distributed data ke problems aur ops complexity chahiye.
:::

::: card
@q Database ke liye pehle vertical scaling kyun suggest karte hain?
@a Ek bada primary (sau+ vCPU, sau GiB+ RAM) hazaaron QPS sambhal leta hai aur transactions, joins, strong consistency free mein deta hai. Sharding mein cross-shard queries, rebalancing, distributed transactions jaisi complexity aati hai. Isliye order: vertical → caching → read replicas → functional split → sharding (last resort).
:::

::: card
@q Stateless service ka kya matlab hai? Kaunsi "hidden state" log bhool jaate hain?
@a Koi bhi request kisi bhi instance pe jaaye, result same; instance ki memory/disk mein agli request ke liye kuch zaroori nahi. Hidden state: HTTP sessions, in-memory caches, local uploaded files, `@Scheduled` jobs, `@Async` in-memory queues, WebSocket connections, local rate-limit counters, local logs. Sab shared stores mein jaate hain: Redis, S3, queue, central logging.
:::

::: card
@q Horizontally scaled app mein login session kaise handle karoge?
@a Option 1: session Redis jaise shared store mein (Spring Session), client ke paas sirf session id cookie; logout/revoke easy. Option 2: JWT, state token ke andar, server lookup nahi karta; revoke mushkil, isliye short expiry + refresh token. Sticky sessions avoid karo: load uneven, instance mara toh session gaya, deploy pe logout.
:::

::: card
@q `@Scheduled` job 10 instances pe deploy karne se kya problem aati hai, aur fix kya hai?
@a Har instance job chalata hai, toh job 10 baar chalti hai (10 emails, 10 invoices). Fix: distributed lock jaise ShedLock (`@SchedulerLock`, lock DB ya Redis mein), ya scheduled kaam ek alag scheduler/worker service pe. Job phir bhi idempotent rakho, kyunki `lockAtMostFor` expire hone pe doosra instance bhi chala sakta hai.
:::

::: card
@q Graceful shutdown ka flow kya hai, aur Kubernetes mein kya dhyan rakhna padta hai?
@a Instance rotation se nikalta hai → SIGTERM → app naye requests band karta hai, in-flight khatam karta hai (Spring Boot 3.4+ mein `server.shutdown=graceful` default, `timeout-per-shutdown-phase` 30 s) → exit. Kubernetes mein endpoint removal aur SIGTERM ek saath hote hain, isliye `preStop` mein chhota sleep aur `terminationGracePeriodSeconds` Spring timeout se bada.
:::

::: card
@q 99.9%, 99.99% aur 99.999% availability ka downtime per year kitna hai?
@a 99.9% ≈ 8.76 ghante/saal (~43 min/month). 99.99% ≈ 52.6 min/saal (~4.3 min/month). 99.999% ≈ 5.26 min/saal. Har extra nine roughly 10x mehenga; five nines sirf automated failover se possible hai.
:::

::: card
@q Series aur parallel components ki availability kaise calculate karte hain? Caveat kya hai?
@a Series (sab chahiye): multiply karo; 99.99 × 99.95 × 99.9 ≈ 99.84%, chain sabse kamzor link se bhi kamzor. Parallel (koi ek chahiye): 1 − (1 − A₁)(1 − A₂); do 99% instances = 99.99%. Caveat: ye independent failures maanta hai; same AZ, same bad deploy ya shared dependency correlated failures laate hain.
:::

::: card
@q N+1 capacity aur static stability kya hai?
@a N+1: peak ke liye N chahiye toh N+1 chalao, taaki ek fail ya deploy mein ho tab bhi peak sambhle. 3 AZs mein har AZ ko peak ka 50% sambhalna chahiye taaki ek AZ girne pe baaki do kaafi hon (total 150%). Static stability: AZ girne pe bina naye instances launch kiye chalte raho, kyunki outage mein control plane khud slow ho sakta hai.
:::

::: card
@q Autoscaling ke liye CPU hamesha sahi metric kyun nahi hai?
@a I/O-bound JVM service (DB/downstream ka wait) mein CPU 30% pe reh sakta hai jabki saare threads busy hain aur latency badh rahi hai. Wahan requests per instance, concurrency ya latency pe scale karo. Queue workers ke liye backlog per worker (KEDA). CPU sirf CPU-bound kaam ke liye achha signal hai.
:::

::: card
@q Sudden 10x spike mein autoscaling kyun fail hota hai, aur kya karoge?
@a Autoscaling reactive hai: detect + decide + boot + JVM warm-up = kai minute, spike seconds mein. Beech mein overload → latency explode → health checks fail → LB instances hataata hai → death spiral. Bachav: known events pe pre-scale (Big Billion Days), load shedding (429/503, critical traffic priority), feature flags se graceful degradation, virtual waiting room, rate limiting.
:::

::: card
@q 1 user se crore users tak ka typical evolution batao.
@a Single server → alag DB → LB + stateless app servers (sessions Redis mein) → cache → CDN → read replicas → queue + async workers → functional split / sharding → multi-region. Har step ek bottleneck ka jawab hai; numbers dekh ke hi agla step lo, sab day one pe nahi.
:::

::: card
@q Amdahl's law kya kehta hai, aur distributed systems mein iska matlab kya hai?
@a Speedup = 1 / ((1 − p) + p/n). 5% serial kaam ho toh infinite machines se bhi max 20x. Distributed systems mein serial hissa = hot row, global counter, single-partition topic, single-leader writes, `synchronized` block. Inhe todo (counter shard karo, partitions badhao), warna servers add karna bekaar.
:::

::: card
@q Autoscaling ke saath DB connection pool ka kya trap hai?
@a Har instance ka apna pool (HikariCP default 10). 15 instances × 10 = 150 > Postgres default max_connections 100 → `too many clients` errors, autoscaling se hi outage. Fix: max_instances × pool_size ≤ DB limit, Little's Law se chhota pool, PgBouncer / RDS Proxy, reads replicas pe, aur autoscaling ka max bound.
:::

::: quiz
@q Ek service 2,000 RPS handle karti hai aur average latency 50 ms hai. Little's Law se average kitni requests ek saath in flight hain?
@options
- 40
- 100
- 400
- 1,000
@answer 2
@explain L = λ × W = 2,000 × 0.05 = 100. Isse thread pool, instance count aur downstream connection pool ka size nikaalte hain.
:::

::: quiz
@q 100 requests mein se 98 ko 10 ms aur 2 ko 5 s lage. Kaunsa statement sahi hai?
@options
- Average ~110 ms hai, aur ye typical user experience dikhata hai
- p50 = 10 ms aur p99 = 5 s; average misleading hai
- p99 = 110 ms
- p50 = 2.5 s
@answer 2
@explain Average 109.8 ms aata hai jo kisi user ne experience nahi kiya. Median 10 ms hai aur slowest 1% (p99) ko 5 s laga. Isliye SLOs percentiles pe hote hain.
:::

::: quiz
@q Ek request 100 shards pe fan-out hoti hai aur sabka jawab chahiye. Har shard 1% requests mein slow hai. Roughly kitni user requests slow hongi?
@options
- 1%
- 10%
- ~63%
- 100%
@answer 3
@explain 1 − 0.99^100 ≈ 0.63. Fan-out pe per-shard tail poore system ka common case ban jaata hai. Fix: timeouts, hedged requests, partial results.
:::

::: quiz
@q Service time 10 ms hai. Simple queueing model ke hisaab se 90% utilization pe response time roughly kitna hoga?
@options
- 11 ms
- 20 ms
- 100 ms
- 900 ms
@answer 3
@explain Response time ≈ service time / (1 − utilization) = 10 / 0.1 = 100 ms. 80% ke baad curve tezi se upar jaati hai, isliye 60–70% target rakhte hain.
:::

::: quiz
@q Request ko teen components se guzarna hai: LB (99.99%), app tier (99.95%), DB (99.9%). Total availability roughly?
@options
- 99.99%
- 99.95%
- 99.84%
- 99.9%
@answer 3
@explain Series mein multiply: 0.9999 × 0.9995 × 0.999 ≈ 0.9984. Total sabse kamzor link (99.9%) se bhi kam hai, yaani ~14 ghante downtime per saal.
:::

::: quiz
@q Do independent app instances hain, har ek 99% available. Dono LB ke peeche parallel mein. App tier ki availability?
@options
- 98%
- 99%
- 99.5%
- 99.99%
@answer 4
@explain Parallel: 1 − (0.01 × 0.01) = 0.9999. Shart ye hai ki failures independent hon; same AZ ya same bad deploy mein ye math toot jaata hai.
:::

::: quiz
@q Ek Spring Boot service ke 5 instances hain aur usme bina lock ke `@Scheduled(cron = "0 0 2 * * *")` job hai. Raat 2 baje kya hoga?
@options
- Job ek baar chalegi, Spring khud coordinate karta hai
- Job 5 baar chalegi, har instance pe ek baar
- Job kisi pe nahi chalegi
- Sirf load balancer wala instance chalayega
@answer 2
@explain `@Scheduled` in-process hai, har instance apna scheduler chalata hai. Fix: ShedLock jaisa distributed lock, ya alag scheduler service; aur job idempotent rakho.
:::

::: quiz
@q Har instance pe HikariCP pool 10 hai, PostgreSQL `max_connections` 100 hai. Sale ke din autoscaler 15 instances kar deta hai. Kya hone ka sabse zyada chance hai?
@options
- Throughput 1.5x ho jaayega
- Naye instances ko DB connections nahi milenge (`too many clients`), errors aayenge
- Postgres khud max_connections badha dega
- HikariCP pool size apne aap 6 kar dega
@answer 2
@explain 15 × 10 = 150 > 100. Autoscaling ne DB limit tod di. Fix: instances × pool ≤ limit, chhota pool, PgBouncer / RDS Proxy, aur autoscaling ka max bound.
:::

::: quiz
@q Ek job ka 10% hissa serial hai (ek global lock ke andar). Infinite machines lagao toh maximum speedup kitna?
@options
- 10x
- 90x
- 100x
- Unlimited
@answer 1
@explain Amdahl's law: max speedup = 1 / serial fraction = 1 / 0.1 = 10x. Serial hissa (hot row, global lock, single leader) chhat hai; use todna padega.
:::

::: quiz
@q Kubernetes HPA: 4 pods chal rahe hain, average CPU 90% hai, target 60%. HPA kitne replicas karega?
@options
- 4
- 5
- 6
- 8
@answer 3
@explain desiredReplicas = ceil(4 × 90 / 60) = ceil(6) = 6. CPU utilization pod ke CPU requests ke relative hota hai, isliye requests set karna zaroori hai.
:::
