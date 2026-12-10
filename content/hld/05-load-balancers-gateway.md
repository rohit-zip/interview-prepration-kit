# Load balancers & API gateway

[hld-04](#/topic/hld-04) mein humne server ko clone karna seekha: ek bade server ki jagah 10 identical, stateless servers. Par ab teen naye sawaal khade ho gaye. Client ko kaunsa address dein? Kaunsi request kaunsa server le? Aur ek server beech mein mar gaya toh users ko error kyun dikhe? In teeno ka jawab hai **load balancer (LB)**. Phir jab services 1 se 40 ho jaati hain, toh har service mein JWT check, rate limiting, CORS aur logging alag alag likhna pagalpan hai. Wahan aata hai **API gateway**. Ye dono boxes almost har HLD diagram mein dikhte hain, aur interviewer ka favourite follow-up bhi inhi pe hai: "Ye LB khud down ho gaya toh?"

## Load balancer kyun chahiye?

Airport ka check-in counter socho. Ek line manager khada hai jo agle passenger ko jo bhi counter free ho wahan bhej deta hai. Koi counter band ho gaya toh wahan kisi ko nahi bhejta. Passengers ko counters ke naam yaad nahi rakhne padte, unhe bas ek line dikhti hai. LB yahi karta hai:

1. **Load distribute karna**: requests ko kai servers mein baantna, taaki koi ek overload na ho.
2. **Ek address ke peeche sab chhupana**: client sirf LB ka address (ek **VIP**, virtual IP, ya DNS naam) jaanta hai. Peeche servers 3 se 30 ho jaayein ya IPs badal jaayein, client ko farak nahi padta.
3. **Health-based failover**: LB servers ki health check karta rehta hai. Bimaar server ko traffic band, theek hote hi wapas.
4. **Zero-downtime deploys**: ek ek server ko rotation se nikaalo, naya version daalo, wapas daalo. Users ko pata bhi nahi chalta.

Bonus mein: TLS termination ek jagah, servers private subnet mein (internet se direct reachable nahi), aur saare access logs aur metrics ek jagah.

```mermaid
flowchart LR
    C[Clients] --> LB[Load balancer - VIP]
    LB --> S1[App server 1]
    LB --> S2[App server 2]
    LB -.->|health check fail, no traffic| S3[App server 3]
```

### Reverse proxy vs forward proxy vs load balancer

Ye teen words interviews mein mix ho jaate hain. Farak samjho:

| | Forward proxy | Reverse proxy | Load balancer |
|---|---|---|---|
| Kiski taraf baithta hai | Clients ki taraf | Servers ki taraf | Servers ki taraf |
| Kisko chhupata hai | Client ko (server ko proxy ka IP dikhta hai) | Server ko (client ko sirf proxy dikhta hai) | Backend servers ko |
| Main kaam | Egress control, filtering, caching, anonymity | TLS termination, caching, compression, routing, security | Traffic ko **kai** backends mein baantna |
| Example | Office ka corporate proxy, Squid | NGINX, Envoy, HAProxy | AWS ALB/NLB, HAProxy, Envoy |

Ek line mein: **forward proxy client ko chhupata hai, reverse proxy server ko.** Load balancer reverse proxy ka wo use-case hai jahan peeche kai servers hain. Har L7 LB ek reverse proxy hai, lekin har reverse proxy LB nahi hai (ek hi backend ke aage baitha NGINX bhi reverse proxy hai). Aur kuch L4 LBs toh proxy bhi nahi hote: wo bas packets forward karte hain, khud connection terminate nahi karte (neeche DSR dekhenge).

## L4 vs L7 load balancing

Naam OSI model se aate hain. **Layer 4** = transport layer (TCP/UDP), jahan sirf IP address aur port dikhte hain. **Layer 7** = application layer (HTTP, gRPC), jahan method, path, headers, cookies, sab dikhta hai. LB jitna "upar" padhta hai, utne smart faisle le sakta hai, aur utna zyada kaam bhi karta hai.

### L4: connection ka traffic police

- Faisla **connection khulte waqt ek baar** hota hai: 5-tuple (src IP, src port, dst IP, dst port, protocol) dekh ke ek backend chuna, aur us connection ke saare bytes usi backend pe jaate hain.
- Payload padhta hi nahi. Traffic encrypted ho, HTTP ho, Postgres ho, MQTT ho, game ka UDP ho, sab chalega.
- Bahut fast aur sasta: millions of connections, microseconds ki latency, kam CPU.
- Do modes:
  - **Proxy / NAT mode**: LB client ka TCP connection leta hai aur backend se apna connection kholta hai (ya address rewrite karta hai). Simple, par backend ko client ka IP nahi, LB ka IP dikhta hai. Fix: **PROXY protocol** (v2), jisme LB connection ki shuruaat mein original client IP ka chhota header jod deta hai. AWS NLB jaisi services client IP seedha preserve bhi kar sakti hain.
  - **DSR (Direct Server Return)**: request LB se backend jaati hai, par response backend seedha client ko bhejta hai, LB bypass. Responses usually requests se kai guna bade hote hain, toh LB pe load bahut kam. Google ka Maglev aur Meta ka Katran (eBPF/XDP based) isi style ke L4 balancers hain.
- Kya **nahi** kar sakta: path ya header pe routing, ek failed HTTP request ko doosre server pe retry, headers jodna, HTTP status code dekh ke health judge karna.

### L7: request padh ke faisla

- TLS terminate karta hai (ya plain HTTP leta hai) aur **poori request parse** karta hai.
- Routing rules: `/api/orders/**` → order service, `Host: admin.example.com` → admin service, header `X-Canary: true` → canary version, cookie ke basis pe A/B.
- **Per-request balancing**: client ke ek HTTP/2 connection pe aayi 100 requests alag alag backends pe ja sakti hain. LB client se ek connection rakhta hai aur backends ke saath apna connection pool.
- Extra powers: idempotent requests ka retry, per-route timeouts, `X-Forwarded-For` / `X-Request-Id` headers, compression, HTTP → HTTPS redirect, WAF rules, kuch LBs pe OIDC login bhi (AWS ALB), gRPC-aware routing.
- Cost: TLS + parsing mein zyada CPU, har request pe thodi extra latency (usually sub-millisecond se kuch milliseconds), aur certificates manage karne padte hain.

| | L4 | L7 |
|---|---|---|
| Kya dikhta hai | IP, port, protocol | Method, path, host, headers, cookies, body |
| Balancing ki unit | Connection | Request |
| Routing | Sirf IP/port (aur TLS passthrough mein SNI) | Path, host, header, cookie, method |
| Protocols | Koi bhi TCP/UDP | HTTP/1.1, HTTP/2, gRPC, WebSocket (jo LB samjhe) |
| TLS | Usually passthrough (terminate bhi kar sakta hai) | Usually terminate |
| Retries / timeouts per request | Nahi | Haan |
| Performance | Bahut high, latency microseconds | Achhi, par CPU zyada |
| Client IP backend tak | Preserve ya PROXY protocol | `X-Forwarded-For` / `Forwarded` header |
| Examples | AWS NLB, Maglev, Katran, HAProxy (`mode tcp`) | AWS ALB, NGINX, Envoy, HAProxy (`mode http`) |

Real systems mein dono saath milte hain: bahar ek L4 tier (raw speed, static IPs, DDoS absorb karna), uske peeche L7 tier (smart routing).

### TLS: terminate, re-encrypt ya passthrough

[hld-01](#/topic/hld-01) mein preview dekha tha. Ab poore options:

| Option | Kya hota hai | Kab |
|---|---|---|
| Termination (edge) | LB decrypt karta hai, backend tak plain HTTP | Trusted private network, simplest setup |
| Re-encryption (TLS bridging) | LB decrypt karke inspect/route karta hai, phir backend tak naya TLS connection | Compliance (PCI-DSS jaisa "encryption in transit everywhere"), zero-trust networks |
| mTLS to backends | LB aur backend dono certificates dikhate hain | Service mesh, internal APIs jahan har caller ki identity verify karni hai |
| Passthrough (L4) | LB decrypt hi nahi karta, backend certificate rakhta hai | End-to-end encryption chahiye, ya LB pe keys nahi rakhni |

Passthrough mein bhi ek routing trick bachti hai: TLS ClientHello mein **SNI** (domain name) aam taur pe plaintext hota hai. L4 proxy usko padh ke backend chun sakta hai: `api.example.com` → API cluster, `admin.example.com` → admin cluster, bina decrypt kiye. HAProxy (`req.ssl_sni`) aur NGINX (`ssl_preread`) dono ye karte hain. Dhyan rahe: Encrypted Client Hello (ECH) jaise naye standards SNI ko bhi chhupa dete hain, toh public internet pe SNI routing ka scope dheere dheere kam hoga. Apne infra ke andar ye abhi bhi common pattern hai.

Ulti direction bhi hoti hai: LB **client** ka certificate verify kare (client mTLS). Partner APIs aur IoT devices mein common hai, aur ALB jaise managed LBs ye support karte hain.

### Long-lived connections: HTTP/2, gRPC aur L4 ka jhol

Ye ek classic production bug hai. Order service gRPC se Inventory service ko call karti hai. Inventory ke 3 pods hain, beech mein Kubernetes ka ClusterIP Service hai (jo L4 hai, neeche detail mein).

- gRPC HTTP/2 pe chalta hai aur **ek hi connection pe saari requests multiplex** karta hai.
- L4 balancer sirf connection open hone pe backend chunta hai. Order service ke har pod ne ek connection khola, aur wo kisi ek Inventory pod pe chipak gaya.
- Result: ek Inventory pod 90% CPU pe, baaki do aaram se. Load badhne pe 3 se 6 pods kiye, aur naye pods ko **zero traffic** mila, kyunki purane connections zinda hain aur naye connections ban hi nahi rahe.

```mermaid
flowchart LR
    O[Order service pod] -->|one HTTP/2 connection| K[L4 ClusterIP]
    K -->|all requests| P1[Inventory pod 1 - hot]
    K -.->|nothing| P2[Inventory pod 2 - idle]
    K -.->|nothing| P3[Inventory pod 3 - idle]
```

Fixes, achhe se bure tak:

1. **L7 proxy jo HTTP/2 samajhta hai**: Envoy, Linkerd, ALB (gRPC target groups). Ye har request alag pod pe bhejta hai.
2. **Client-side load balancing**: headless Service se saare pod IPs lo, aur gRPC client ki `round_robin` policy ya xDS se har call alag pod pe bhejo (neeche detail).
3. **Server pe max connection age**: grpc-java mein `maxConnectionAge(...)`. Server time time pe `GOAWAY` bhej ke connection band karta hai, client reconnect karta hai, aur connections dheere dheere redistribute ho jaate hain. Sasta fix, perfect nahi.

**WebSockets** ki story thodi alag hai. Ek WebSocket connection ghanton zinda rehta hai aur uske andar "requests" hoti hi nahi, toh koi bhi LB use sirf connection level pe hi balance kar sakta hai. Teen baatein dhyan rakho:

- **Idle timeout**: ALB ka default idle timeout 60 seconds hai, NGINX ka `proxy_read_timeout` bhi 60 s. Chup baitha connection LB kaat dega. Fix: heartbeat (ping/pong) timeout se kam interval pe, ya timeout badhao.
- **Scale-out pe imbalance**: naye servers ko sirf naye connections milenge. Algorithm least connections rakho.
- **Deploy pe draining**: ghanton purane connection drain hone ka wait nahi kar sakte. Server khud close frame bhejta hai, client jitter ke saath reconnect karta hai (detail [hld-03](#/topic/hld-03) mein).

```nginx
location /ws/ {
    proxy_pass http://chat_backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;     # forward the WebSocket upgrade
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;                   # default 60s drops quiet sockets
}
```

### Products ek nazar mein

| Product | Layer | Khaas baat |
|---|---|---|
| AWS NLB | L4 (TCP, UDP, TLS) | Har AZ mein static IP, client IP preserve, bahut high throughput, low latency |
| AWS ALB | L7 (HTTP/1.1, HTTP/2, gRPC, WebSocket) | Path/host/header routing, weighted target groups, OIDC auth, mTLS |
| AWS GWLB | L3 "bump in the wire" | Third-party virtual appliances (firewalls, IDS) ke fleet ke aage, GENEVE protocol |
| GCP / Azure | Dono | GCP: Application LB (L7) aur Network LB (proxy ya passthrough), global L7 LB ek anycast IP pe. Azure: Load Balancer (L4), Application Gateway (L7 regional), Front Door (global L7 + CDN) |
| NGINX | L7 (aur L4 `stream`) | Sabse common reverse proxy; open-source version mein active health checks nahi, wo NGINX Plus mein hain |
| HAProxy | L4 + L7 | Bahut fast, mature, active health checks open-source mein bhi |
| Envoy | L4 + L7 | Modern, gRPC-first, config API (xDS) se dynamically update hota hai; Istio aur Envoy Gateway ka data plane |

## Load balancing algorithms

LB ka core sawaal: "Agli request kisko?" Algorithm do cheezon pe depend karta hai: servers barabar hain ya nahi, aur requests barabar hain ya nahi.

1. **Round robin**: S1, S2, S3, S1, S2, S3... Simple aur stateless. Assume karta hai ki saare servers aur saari requests barabar hain. Ek request 5 ms ki aur doosri 5 seconds ki ho, toh kisi server pe lambi requests jama ho sakti hain.
2. **Weighted round robin**: bade server ko zyada hissa. 16-core machine ka weight 2, 8-core ka 1. Canary ko 5% bhejna bhi weights se hi hota hai.
3. **Least connections** (ya least outstanding requests): jiske paas abhi sabse kam active connections/requests hain, usko. Requests ka time bahut vary karta ho, ya connections long-lived hon (WebSockets), toh ye round robin se kaafi behtar hai. Weighted version bhi hota hai.
4. **Least response time / EWMA**: har backend ki latency ka moving average (EWMA = exponentially weighted moving average) track karo, fastest ko bhejo. Slow server ko apne aap kam traffic milta hai. NGINX Plus ka `least_time` aur Linkerd ka EWMA balancer isi family ke hain. Trap: jo server turant error de deta hai wo bhi "fast" dikhta hai aur zyada traffic kheench leta hai (black hole). Isliye isko outlier detection ke saath hi chalao.
5. **Random**: bina kisi state ke random pick. Bade scale pe surprisingly theek chalta hai, par kuch servers pe random spikes aate hain.
6. **Power of two random choices (P2C)**: random **do** servers uthao, unme se jiske kam active requests hain usko bhejo. Bas itna.
7. **Hash-based** (IP hash, ya user id / header / cookie ka hash): same key hamesha same server pe. Fayda **affinity**: us server ka local cache warm rehta hai. Problem: `hash % N` mein N badla (server add/remove) toh almost saari keys naye server pe chali jaati hain. Fix: **consistent hashing** (ring hash, Maglev hashing), detail [hld-12](#/topic/hld-12) mein. IP hash mein ek aur problem: ek corporate NAT ke peeche ke 5,000 users ek hi IP se aate hain, sab ek server pe.

### P2C itna famous kyun hai?

Pure least-connections ek LB node pe toh badhiya hai. Par production mein LB khud 10 nodes ka fleet hota hai, aur har node ke paas apni (thodi purani) jaankari hoti hai. Kisi pal sabko S7 "sabse khaali" dikha, toh saare 10 LB nodes ek saath S7 pe toot padte hain. Isko **herding** kehte hain. S7 overload, agle pal sab kisi aur pe. Load ping-pong karta rehta hai.

P2C mein har node sirf do random servers compare karta hai, toh alag alag nodes alag alag pairs dekhte hain aur ek hi server pe bheed nahi lagti. Phir bhi load bahut even rehta hai: theory kehti hai ki pure random ke comparison mein sabse loaded server ka extra load exponentially kam ho jaata hai (`log n / log log n` se `log log n`). Kam state, kam coordination, achha balance. Isliye Envoy ka least-request balancer by default P2C use karta hai, aur NGINX mein `random two least_conn` likh sakte ho.

| Algorithm | Kab use karo | Dikkat |
|---|---|---|
| Round robin | Same servers, chhoti aur similar requests | Lambi requests ka imbalance |
| Weighted RR | Alag capacity ke servers, canary | Weights manually tune karne padte hain |
| Least connections | Variable request time, WebSockets, long polling | Naya server flood ho sakta hai (slow start chahiye), herding |
| Least time / EWMA | Latency-sensitive, mixed hardware | Fast-failing server traffic kheenchta hai |
| Random | Bahut bade fleet, stateless LB | Short-term spikes |
| P2C | Distributed LB fleet, general default | Practically koi badi dikkat nahi |
| Hash / consistent hash | Cache affinity, per-user state | Hot keys, NAT skew, `% N` remapping |

```nginx
upstream order_service {
    least_conn;                                   # pick the server with fewest active connections
    server 10.0.1.11:8080 weight=2;               # bigger box gets twice the share
    server 10.0.1.12:8080;
    server 10.0.1.13:8080 max_fails=3 fail_timeout=30s;  # passive health check
}
```

### Slow start: naye server ko dheere se traffic do

Naya instance abhi abhi boot hua. Least connections dekhta hai "isme 0 connections hain, sabse khaali!" aur poora flood usi pe bhej deta hai. Par Java service abhi **cold** hai: JIT ne code compile nahi kiya, caches khaali, connection pools aadhe bane. Latency spike, timeouts, kabhi crash bhi.

**Slow start** mein naye backend ka weight ek window mein dheere dheere 0 se full tak badhta hai. AWS ALB mein slow start 30 se 900 seconds tak set hota hai, HAProxy mein `slowstart`, Envoy mein slow start config. Saath mein app khud bhi readiness tab hi "UP" kare jab warm-up ho jaaye (neeche health checks dekho).

## Health checks

LB ko kaise pata chale ki server bimaar hai? Do tareeke, aur production mein dono saath chalte hain.

### Active vs passive

- **Active health check**: LB khud har N seconds pe `GET /health` maarta hai. X consecutive failures → unhealthy, Y consecutive successes → healthy wapas. AWS ALB ke defaults: interval 30 s, timeout 5 s, 2 fails pe unhealthy, 5 passes pe healthy. Matlab ek mara hua server lagbhag **30 × 2 = ~60 seconds** tak traffic kha sakta hai. Critical services pe interval 5–10 s rakho.
- **Passive health check / outlier detection**: LB real traffic dekhta hai. Kisi backend ne lagaatar 5 baar 5xx diya ya connection fail hua, toh usko kuch der (jaise 30 s) ke liye rotation se nikaal do. Envoy ka outlier detection aur NGINX ka `max_fails` / `fail_timeout` yahi hai. Fayda: koi extra probe traffic nahi, failure turant pakda jaata hai, aur **gray failure** bhi pakdi jaati hai (health endpoint `200` de raha hai par asli requests fail ho rahi hain).

| | Active | Passive |
|---|---|---|
| Signal | Synthetic probe | Real requests ke errors/timeouts |
| Detection speed | Interval × threshold | Turant (kuch requests mein) |
| Idle server pe kaam karta hai? | Haan | Nahi, traffic chahiye |
| Gray failure pakadta hai? | Mushkil | Haan |
| Extra load | Thoda | Zero |

**Fail-open safety**: agar zyada tar backends unhealthy dikhne lagein, toh shayad galti health check mein hai, servers mein nahi. Isliye Envoy mein **panic threshold** hai (default 50%: healthy hosts usse kam hue toh health ignore karke sab pe bhejo), aur AWS ALB bhi saare targets unhealthy hone pe sab pe route karta hai. Outlier detection mein bhi "max ejection percent" rakho, taaki LB poora fleet bahar na kar de.

### Health endpoint kya check kare? Liveness vs readiness

Ye wo jagah hai jahan achhe-bhale systems khud ko down kar lete hain.

| | Liveness | Readiness |
|---|---|---|
| Sawaal | "Process zinda hai? Atka toh nahi (deadlock)?" | "Kya main **abhi** traffic le sakta hoon?" |
| Fail hone pe | Process/container restart | Sirf LB rotation se bahar, restart nahi |
| Kya check karo | Bas internal state: event loop chal raha hai, app context up | Warm-up ho gaya, shutdown nahi ho raha, overload nahi |
| Kya **mat** check karo | DB, Redis, doosri services | Har shared downstream dependency |

**Trap 1 (liveness mein DB)**: DB 2 minute ke liye slow hua → saare pods ka liveness fail → Kubernetes saare pods restart karta hai → restart pe JVM warm-up + DB pe connection storm → outage 2 minute se 20 minute ka ho gaya.

**Trap 2 (readiness mein har downstream)**: tumhari service ki readiness payment gateway ko bhi check karti hai. Payment gateway slow hua → **saare** pods unready → LB ke paas koi healthy backend nahi → har request pe `503`, wo bhi jinhe payment se koi lena dena nahi tha (product page, search). Ek dependency ki bimaari ne poori service gira di: **cascading failure**.

Rule: readiness mein sirf wo cheezein jo **is instance** ke baare mein hain (warm-up, draining, local overload), ya wo dependency jiske bina ye service bilkul bekaar hai. Shared dependency ki failure ko circuit breaker aur graceful degradation se handle karo ([hld-21](#/topic/hld-21)), health check se nahi.

Spring Boot Actuator ye split ready-made deta hai: `/actuator/health/liveness` aur `/actuator/health/readiness`. Kubernetes pe chalne pe ye probes apne aap enable ho jaate hain; baaki jagah property se:

```properties
management.endpoint.health.probes.enabled=true
management.endpoint.health.group.liveness.include=livenessState
# Add "db" here only if this service is useless without its own database
management.endpoint.health.group.readiness.include=readinessState
```

```yaml
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 8080 }
  periodSeconds: 5
  failureThreshold: 3
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 8080 }
  periodSeconds: 10
  failureThreshold: 3
```

## Deploys: draining, graceful shutdown, blue-green, canary

### Connection draining (deregistration delay)

Server ko rotation se nikaalte waqt LB do kaam karta hai: **naye** requests bhejna band, aur jo requests **chal rahi hain** unhe ek timeout tak poora hone deta hai. AWS mein isko deregistration delay kehte hain, default **300 seconds**. Chhoti API requests ke liye 30 s kaafi hai, warna har deploy bina wajah 5 minute lamba ho jaata hai. Long-lived connections (WebSocket, streaming) ke liye ye kaafi nahi; wahan server khud clients ko reconnect karne bolta hai.

### Graceful shutdown: race condition samjho

Kubernetes mein pod band karte waqt do cheezein **ek saath** hoti hain: pod ko `SIGTERM` jaata hai, aur pod endpoints list se hataya jaata hai. Endpoint hatne ki khabar kube-proxy, Ingress controllers aur LBs tak pahunchne mein thoda time lagta hai. Agar app ne `SIGTERM` milte hi port band kar diya, toh is beech aayi requests ko `502` / connection refused milega.

```mermaid
sequenceDiagram
    participant K as Orchestrator
    participant LB as Load balancer
    participant A as App instance
    K->>LB: Remove instance (deregister)
    K->>A: preStop hook - sleep 5-10 s
    Note over LB: LB stops sending new requests
    K->>A: SIGTERM
    Note over A: Stop accepting, finish in-flight requests
    A-->>K: Exit after in-flight work is done
```

Checklist:

1. `preStop` hook mein 5–10 seconds ka sleep, taaki routing update pehle propagate ho jaaye.
2. App mein graceful shutdown: naye requests mat lo, chal rahi requests poori karo. Spring Boot mein `server.shutdown=graceful` (Boot 3.4 se embedded servers ke liye ye default hai) aur `spring.lifecycle.timeout-per-shutdown-phase` (default 30 s).
3. Timeouts ka order sahi rakho: preStop sleep + app shutdown timeout < `terminationGracePeriodSeconds` (Kubernetes default 30 s). Warna Kubernetes `SIGKILL` maar dega.

### Rolling, blue-green, canary

| Strategy | Kaise | Fayda | Dikkat |
|---|---|---|---|
| Rolling | Ek ek (ya batch mein) instances replace | Extra capacity nahi chahiye | Kuch der dono versions saath; rollback dheema |
| Blue-green | Poora naya environment (green) khada karo, LB 100% traffic blue se green pe switch kare | Instant switch, instant rollback | Switch ke waqt double capacity; DB schema dono versions ke saath compatible hona chahiye |
| Canary | Naye version ko pehle 1% → 5% → 25% → 100% traffic, error rate aur latency dekh ke aage | Bug kam users tak pahunchta hai, real traffic pe test | Metrics aur automation chahiye (Argo Rollouts, Flagger) |

Teeno LB ke **weighted routing** pe chalte hain: ALB ke weighted target groups, Envoy ke weighted clusters, Gateway API ke `backendRefs` weights (neeche example). Canary mein ek subtle baat: random 5% requests bhejoge toh ek hi user kabhi naya UI dekhega kabhi purana. Behtar hai user id ke hash se decide karo, taaki wahi user consistently canary pe rahe.

## Sticky sessions (session affinity)

Sticky session = LB ek client ko hamesha usi backend pe bhejta hai.

- **Cookie-based**: LB pehle response mein apni cookie daalta hai (AWS ALB ki `AWSALB` cookie), ya app ki session cookie dekh ke route karta hai.
- **IP-based**: client IP ka hash. Mobile pe IP badalta rehta hai (Wi-Fi se 4G), aur NAT ke peeche hazaaron users ek IP share karte hain, toh ye aur bhi kharab hai.

**Avoid kyun karo:**

- Load uneven: ek server pe power users ya ek bada office chipak gaya.
- Server mara toh us pe chipke saare users ka session gaya (logout, cart khaali).
- Scale-out ka fayda late milta hai: naye servers ko sirf naye users milte hain, purane chipke rehte hain.
- Deploys aur autoscaling dono mushkil.

Sahi fix wahi hai jo [hld-04](#/topic/hld-04) mein dekha: app tier ko **stateless** banao, session Redis mein ya JWT mein.

**Kab theek hai:** legacy app jo in-memory session pe chalta hai (migration ke dauran), Socket.IO jaisa setup jisme HTTP long-polling fallback on hai (ek session ki saari requests usi process pe pahunchni chahiye), ya per-user local cache affinity (iske liye bhi consistent hashing behtar hai). Interview mein bolo: "Sticky sessions last resort hain, default stateless."

## LB ki apni high availability

"Tumne sab kuch redundant bana diya, par LB toh ek hi hai. Wo gira toh?" Ye follow-up pakka aayega. Jawab layer by layer:

### Self-managed: active-passive with floating IP

Do LB machines (HAProxy ya NGINX), dono pe **keepalived** chal raha hai jo **VRRP** protocol bolta hai. Ek **virtual IP (VIP)** active node ke paas hai, aur clients isi VIP ko jaante hain. Active node har second "main zinda hoon" advertisement bhejta hai. Advertisements band hue toh passive node VIP apne upar le leta hai aur **gratuitous ARP** bhej ke network ko bata deta hai ki ab ye IP is machine pe hai. Failover 1–3 seconds mein. Us waqt ke open TCP connections toot jaate hain (jab tak connection state sync na ho), toh clients ko retry karna padta hai.

```mermaid
flowchart LR
    C[Clients] --> V["VIP 10.0.0.100"]
    V --> A[LB-1 active]
    V -.->|takes over VIP on failure| B[LB-2 passive]
    A <-->|VRRP heartbeats| B
    A --> S[App servers]
    B -.-> S
```

**Active-active**: dono (ya das) LB nodes ek saath traffic lete hain. Tareeke: DNS mein saare LB IPs, ya routers **ECMP** (equal-cost multi-path) se flows ko kai LB nodes mein baant dein jo BGP pe same IP announce karte hain. Maglev aur Katran jaise L4 tiers aise hi scale hote hain, aur consistent hashing use karte hain taaki koi bhi LB node same flow ko same backend pe bheje.

### Managed cloud LBs

AWS ALB/NLB ek machine nahi, AWS ka chalaya hua **nodes ka fleet** hai jo kai Availability Zones mein faila hai. ALB banane ke liye kam se kam do AZs ke subnets dene padte hain. LB khud scale hota hai aur nodes ki health AWS dekhta hai. Tumhari zimmedari:

- Backends ko bhi kai AZs mein chalao (warna LB zinda, backend mara).
- **Cross-zone load balancing** samjho: ALB mein ye default on hai, NLB mein default off. Off ho aur ek AZ mein 2 instances, doosre mein 8, toh 2 wale AZ ke instances pe aadha traffic padega.
- Sudden 10x spike (sale launch, IPL final) ke liye LB ko pehle se capacity chahiye. Managed LBs dheere dheere scale hote hain; AWS mein iske liye pre-provisioned capacity (LCU reservation) maangi ja sakti hai.

### Global: multi-region

Poora region down ho jaaye toh? Ek layer aur upar: **GSLB (Global Server Load Balancing)**. User ko pehle sahi region tak pahunchao, phir regional LB apna kaam kare.

```mermaid
flowchart LR
    U[Users] --> G{"GeoDNS or anycast"}
    G -->|nearest healthy region| R1[Mumbai regional LB]
    G -->|failover| R2[Singapore regional LB]
    R1 --> S1[Mumbai services]
    R2 --> S2[Singapore services]
```

- **DNS-based** (Route 53 latency/geo routing + health checks): simple, par failover TTL aur resolver caching ki wajah se minutes leta hai ([hld-01](#/topic/hld-01) yaad karo).
- **Anycast** (Cloudflare, Google Cloud ka global L7 LB jo ek anycast IP pe chalta hai, AWS Global Accelerator): ek hi IP duniya bhar se announce hota hai, network khud nearest edge pe le jaata hai. Failover BGP ki speed pe, DNS cache ka jhanjhat nahi.

## Client-side LB, service discovery aur service mesh

Ab tak bahar se aane wala traffic (**north-south**) dekha. Microservices ke andar ka traffic (**east-west**) bhi balance karna hai: Order service ko Inventory ke 10 pods mein se ek chahiye. Pods aate jaate rehte hain, IPs badalte rehte hain. Teen approaches hain.

**1. Server-side LB**: beech mein internal LB (internal ALB, ya Kubernetes ClusterIP). Client ko ek naam pata hai, baaki LB jaane. Simple clients, par ek extra hop (proxy LB ke case mein) aur ek aur component chalana.

**2. Client-side LB + service discovery**: ek **service registry** (Eureka, Consul, ya Kubernetes endpoints) mein har service ke live instances ki list rehti hai. Instances heartbeat bhejte hain, mare hue khud hat jaate hain. Client list fetch karke khud instance chunta hai. Extra hop nahi, aur per-request smart decisions. Spring Cloud LoadBalancer, gRPC ki client-side policies (`round_robin`, xDS) isi tarah kaam karte hain.

```java nocheck
@Configuration
class HttpClients {
    @Bean
    @LoadBalanced                       // Spring Cloud LoadBalancer picks an instance per call
    RestClient.Builder restClientBuilder() {
        return RestClient.builder();
    }
}

// "inventory-service" is a logical name resolved through the registry (Eureka, Consul or Kubernetes)
String stock = restClientBuilder.build()
        .get().uri("http://inventory-service/api/stock/{sku}", sku)
        .retrieve()
        .body(String.class);
```

Dikkat: LB logic har client library mein. Java, Go, Node, Python, sabme same retries, timeouts, balancing alag alag implement aur upgrade karne padte hain.

**3. Service mesh**: har pod ke saath ek **sidecar proxy** (Envoy) chalta hai. App `localhost` pe call karti hai, sidecar client-side LB, mTLS, retries, timeouts aur metrics sab sambhalta hai. Ek **control plane** (Istio ka istiod) saare sidecars ko config push karta hai. App code ko kuch pata nahi, aur policy har language ke liye ek jaisi. Cost: har call pe do extra proxy hops, har pod pe sidecar ki CPU/memory, aur operate karne mein complexity. Isi cost ko kam karne ke liye Istio ka **ambient mode** (sidecar-less, Istio 1.24 mein GA) aaya: har node pe ek shared `ztunnel` L4 mTLS sambhalta hai, aur L7 features chahiye tabhi optional **waypoint proxy** lagta hai.

| | Server-side LB | Client-side LB | Service mesh |
|---|---|---|---|
| LB logic kahan | Central LB | Har client library mein | Sidecar / node proxy |
| Extra hop | Haan (proxy LB) | Nahi | Haan (local proxy), ambient mein kam |
| Language independence | Haan | Nahi, har language ki library | Haan |
| Per-request smartness | LB pe depend | High | High |
| mTLS, retries, telemetry | Alag se | Library mein | Built-in |
| Operational cost | Kam | Medium (registry + libraries) | High |

## Kubernetes angle (short)

- **Pod IPs badalte rehte hain**, isliye **Service** ek stable virtual IP aur DNS naam deta hai (`inventory.default.svc.cluster.local`).
- **ClusterIP**: cluster ke andar ka virtual IP. Har node pe kube-proxy iptables/IPVS/nftables rules likhta hai jo connection ko kisi pod pe bhej dete hain. Ye **L4, per-connection** hai, isiliye upar wala gRPC problem yahin hota hai.
- **NodePort**: har node pe ek port khul jaata hai. **LoadBalancer**: cloud provider ek external LB (jaise NLB) bana deta hai. **Headless Service** (`clusterIP: None`): DNS seedha saare pod IPs deta hai, client-side LB ke liye.
- **Ingress**: cluster mein HTTP (L7) routing rules ka object, jisko chalane ke liye ek Ingress controller chahiye. Ingress API ab feature-frozen hai: naye features nahi aate, aur advanced cheezein (weights, header match) controller-specific annotations se hoti thi.
- **Gateway API**: Ingress ka successor (v1.0 GA, October 2023). Role-oriented hai: infra provider `GatewayClass` deta hai, platform team `Gateway` (listeners, TLS) chalati hai, aur app teams apne `HTTPRoute` / `GRPCRoute` likhti hain. Weights, header matching, gRPC routing sab spec mein hi.

::: warn
Community ka **ingress-nginx** controller (`kubernetes/ingress-nginx` project) retire ho chuka hai. Kubernetes project ne November 2025 mein announce kiya tha, aur best-effort maintenance March 2026 mein khatam ho gaya. Ab koi naya release, bug fix ya security patch nahi aata. Purane installs chalte rahenge, par unpatched. Naye setups ke liye Gateway API implementation (Envoy Gateway, Istio, Cilium, NGINX Gateway Fabric, Kong, Traefik waghera) recommended path hai. Dhyan rahe: F5 ka "NGINX Ingress Controller" ek alag product hai, ye retirement uske baare mein nahi hai.
:::

Gateway API mein canary routing aisa dikhta hai:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: orders
spec:
  parentRefs:
    - name: public-gateway
  rules:
    - matches:
        - path: { type: PathPrefix, value: /api/orders }
      backendRefs:
        - name: orders-v1
          port: 8080
          weight: 95
        - name: orders-v2      # canary gets 5% of requests
          port: 8080
          weight: 5
```

## API gateway

Ab socho tumhare paas 30 microservices hain, aur clients teen tarah ke: web app, mobile app, aur partner companies. Bina gateway ke:

- Har service apna JWT validation, rate limiting, CORS, request logging, API key check likh rahi hai. 30 jagah duplicate code, aur har jagah thoda alag behaviour.
- Mobile app ko 30 hostnames pata hone chahiye, aur internal service split badla toh app update karni padegi.
- Ek security fix (jaise JWT library ka bug) 30 deploys maangta hai.

**API gateway** saare APIs ka ek **single entry point** hai, ek "front door". Cross-cutting kaam ek jagah, services sirf business logic karein.

```mermaid
flowchart LR
    W[Web app] --> GW[API gateway]
    M[Mobile app] --> GW
    P[Partner APIs] --> GW
    GW -->|/api/orders| OS[Order service]
    GW -->|/api/users| US[User service]
    GW -->|/api/search| SS[Search service]
```

### Gateway ke kaam

| Kaam | Matlab | Example |
|---|---|---|
| Routing | Path, host, version ke hisaab se service chunna | `/v2/orders/**` → order-service v2 |
| AuthN offload | JWT ka signature aur expiry check, API keys, OAuth token introspection | Valid token ho toh user id header mein daal ke aage bhejo; fine-grained authZ service mein hi |
| Rate limiting & quotas | Per user, API key ya IP limits; `429` + `Retry-After` | Free plan 1,000 calls/day (algorithms [hld-20](#/topic/hld-20) mein) |
| Transformation | Headers jodna/hatana, payload reshape, protocol translation | REST/JSON ko gRPC mein transcode karna |
| Aggregation | Ek client call → kai services → combined response | Order details page ke liye order + user + shipment |
| Caching | GET responses chhoti TTL ke saath | Product catalog 30 s |
| Security | CORS, WAF, IP allow/deny, request size limit, TLS | Bot traffic block |
| Observability | Request id, access logs, metrics, trace shuru karna | `traceparent` header inject |
| Traffic management | Canary, A/B by header, timeouts, retries | `X-Beta-User: true` → v2 |
| API products | API keys, usage plans, billing, developer portal | Partner ko 10 req/s plan |

### Gateway vs LB vs reverse proxy vs service mesh

| | Reverse proxy | Load balancer | API gateway | Service mesh |
|---|---|---|---|---|
| Main sawaal | "Servers ko chhupao, TLS, caching" | "Same service ke instances mein kaise baantein?" | "Bahar se aane wali API calls pe kaunsi policies?" | "Services aapas mein safely kaise baat karein?" |
| Traffic | Bahar → andar | Koi bhi | North-south (bahar → andar) | East-west (service ↔ service) |
| Kya samajhta hai | HTTP | Connections / requests | APIs, consumers, keys, plans | Service identities, routes |
| Example | NGINX | ALB, NLB, HAProxy | Kong, AWS API Gateway, Apigee | Istio, Linkerd |

Overlap bahut hai: Envoy akela chaaron ban sakta hai, aur ALB bhi thoda gateway-type kaam (auth, routing) kar leta hai. Interview mein product ke naam pe mat atko, **role** batao. Typical production setup: bahar L4/L7 LB, uske peeche gateway ki kai stateless instances (gateway khud bhi horizontally scale hota hai), aur gateway se service discovery ya internal LB ke through services tak.

### BFF: Backend for Frontend

Ek generic gateway sabki zaroorat poori karne lage toh usme "agar mobile hai toh ye fields, web hai toh wo" wala code bharne lagta hai. Mobile ko chhota payload aur kam round trips chahiye (slow network), web ko rich data, partners ko stable versioned contract.

**BFF pattern**: har client type ka apna chhota backend/gateway, jisko us frontend ki team own karti hai. Wo services ko call karke data aggregate aur shape karta hai.

```mermaid
flowchart LR
    M[Mobile app] --> MB[Mobile BFF]
    W[Web app] --> WB[Web BFF]
    MB --> OS[Order service]
    MB --> US[User service]
    WB --> OS
    WB --> US
    WB --> RS[Recommendation service]
```

Fayda: har client ke liye optimized API, frontend team bina gateway team ka wait kiye change kar sakti hai. Cost: BFFs ke beech thoda duplicate code, aur chalane ko zyada services. GraphQL bhi isi problem ka ek aur jawab hai: client khud bolta hai kaunse fields chahiye ([hld-02](#/topic/hld-02)).

### Gateway ke pitfalls

- **SPOF aur blast radius**: saara traffic isi se guzarta hai. Kai instances, kai AZs, LB ke peeche. Aur config change bhi staged rollout se, kyunki ek galat route rule poori company ki API gira sakta hai.
- **Extra hop**: har layer kuch milliseconds jodti hai. LB → gateway → BFF → mesh sidecar → service, har hop ka reason hona chahiye.
- **Business logic gateway mein**: "order total ka validation gateway mein daal dete hain" se shuru hota hai, aur gateway ek distributed monolith ban jaata hai jisme har team ka code hai. Principle: **smart endpoints, dumb pipes**. Gateway mein sirf cross-cutting concerns.
- **Central team bottleneck**: har route change ke liye ek team ko ticket. Self-service config do (Gateway API ka role split isi liye hai).
- **Aggregation ke timeouts**: 3 services ko fan-out kiya toh response sabse slow wale jitna slow. Har call pe timeout, aur partial response ka plan rakho.
- **Rate limiting ka state**: gateway ki 6 instances hain toh "100 req/min per user" ka counter shared chahiye (Redis), ya har instance pe approximate local limit (detail [hld-20](#/topic/hld-20)).

### Products

| Product | Type | Khaas baat |
|---|---|---|
| Kong | Open-source + enterprise | NGINX/OpenResty pe bana, plugins ka bada ecosystem |
| AWS API Gateway | Fully managed | REST, HTTP aur WebSocket APIs; Lambda integration; usage plans aur API keys |
| Apigee | Google Cloud, full API management | Developer portal, analytics, monetization; partner APIs ke liye popular |
| Envoy Gateway | Open-source, Kubernetes-native | Gateway API ko Envoy pe implement karta hai |
| Spring Cloud Gateway | Java library/app | Spring ecosystem; reactive (WebFlux) aur Servlet (WebMVC) dono flavours |
| Others | | Azure API Management, Tyk, Traefik |

Spring Cloud Gateway mein routes, rate limit aur 95/5 canary:

```yaml
spring:
  cloud:
    gateway:
      server:
        webflux:                      # Spring Cloud 2025.0+ prefix (older: spring.cloud.gateway.routes)
          routes:
            - id: orders-stable
              uri: lb://order-service           # lb:// = resolve through service discovery
              predicates:
                - Path=/api/orders/**
                - Weight=orders, 95
              filters:
                - StripPrefix=1                 # /api/orders/7 -> /orders/7
                - name: RequestRateLimiter      # Redis-backed; needs a KeyResolver bean (user or API key)
                  args:
                    redis-rate-limiter.replenishRate: 50
                    redis-rate-limiter.burstCapacity: 100
            - id: orders-canary
              uri: lb://order-service-v2
              predicates:
                - Path=/api/orders/**
                - Weight=orders, 5
              filters:
                - StripPrefix=1
```

## Poora request path: kaun kya karta hai

Ab saare pieces jodo. Ek bade consumer app (Flipkart / Swiggy scale) ka typical path:

```mermaid
flowchart LR
    C[Client] --> D["DNS - GeoDNS or anycast"]
    D --> E["CDN edge"]
    E --> G["Global LB"]
    G --> R["Regional L7 LB"]
    R --> AG[API gateway]
    AG --> S[Services via mesh or internal LB]
    S --> DB[(Cache and DB)]
```

| Layer | Ek line mein kaam | Example |
|---|---|---|
| DNS | Naam → IP, region ka coarse selection | Route 53, Cloudflare DNS |
| CDN edge | Static content aur cacheable responses user ke paas se, TLS jaldi terminate, DDoS absorb ([hld-06](#/topic/hld-06)) | CloudFront, Akamai, Cloudflare |
| Global LB | Healthy aur nearest region chunna, region failover | Anycast global LB, Global Accelerator |
| Regional L7 LB | TLS, path/host routing, health checks, AZs mein baantna | ALB, Envoy |
| API gateway | Auth, rate limits, quotas, transformations, canary | Kong, Spring Cloud Gateway |
| Service-to-service | Discovery, client-side LB, mTLS, retries | Istio, Spring Cloud LoadBalancer |

Har system mein saari layers nahi hoti. Ek startup ka poora stack "DNS → ALB → app" ho sakta hai, aur wo bilkul theek hai. Interview mein simple shuru karo aur har layer **reason ke saath** jodo.

## Interview angle

Jab bhi diagram mein LB ka box banao, ek line mein paanch cheezein bol do. Example: "Yahan L7 load balancer, kyunki path-based routing chahiye aur TLS yahin terminate karenge. Algorithm least-outstanding-requests (P2C). Active health checks 10 s pe plus passive outlier detection. LB managed hai aur multi-AZ, toh ye khud SPOF nahi hai."

Common follow-ups aur unke short jawab:

- **"LB down ho gaya toh?"** → Managed LB multi-AZ fleet hai; self-managed ho toh keepalived/VRRP pair ya active-active with ECMP; region level pe GeoDNS/anycast failover.
- **"Request ke beech server mar gaya?"** → Passive health check se turant eject; LB retry sirf idempotent requests pe; POST ke liye client retry with idempotency key ([hld-17](#/topic/hld-17)).
- **"Zero-downtime deploy kaise?"** → Readiness probe + connection draining + graceful shutdown + rolling ya canary with weighted routing.
- **"WebSockets ke saath LB?"** → L7 LB jo Upgrade support kare, idle timeout se chhote heartbeats, least connections, aur users alag servers pe hain toh messages ke liye pub/sub ([hld-03](#/topic/hld-03)).
- **"gRPC services mein ek pod hot kyun hai?"** → L4 per-connection balancing; L7 proxy, client-side LB ya max connection age.
- **"Rate limiting kahan karoge?"** → Edge/gateway pe per-user aur per-API-key, aur zaroori ho toh service ke andar bhi apne protection ke liye.

::: interview
"API gateway aur load balancer mein kya farak hai?" ka 20-second jawab: "LB ek service ke instances mein traffic baantta hai aur health dekhta hai. Gateway API-level policies lagata hai: auth, rate limits, quotas, routing across many services, transformations. Production mein dono hote hain: LB gateway instances ke aage, aur gateway ke peeche phir services ke apne LBs ya mesh."
:::

::: interview
Health check pe senior signal: khud bolo ki "readiness mein shared dependencies check nahi karunga, warna ek slow dependency saare pods ko unready karke poori service gira degi. Dependency failures circuit breaker aur fallback se handle honge." Ye line bahut kam candidates bolte hain.
:::

::: tip
L4 ya L7 confuse ho toh simple rule: HTTP-aware kuch bhi chahiye (path routing, retries, headers, per-request balancing) toh L7. Non-HTTP protocol, extreme throughput, static IP, ya TLS passthrough chahiye toh L4. Bade systems mein dono layers saath.
:::

::: card
@q Reverse proxy, forward proxy aur load balancer mein kya fark hai?
@a Forward proxy clients ki taraf baithta hai aur client ko chhupata hai (corporate proxy, egress filtering). Reverse proxy servers ki taraf baithta hai aur servers ko chhupata hai (TLS, caching, routing). Load balancer reverse proxy ka wo use-case hai jahan peeche kai servers hain aur traffic baantna hai. Har L7 LB reverse proxy hai, par har reverse proxy LB nahi.
:::

::: card
@q L4 aur L7 load balancer mein kya fark hai?
@a L4 sirf IP/port dekhta hai aur connection khulte waqt ek baar backend chunta hai; fast, sasta, koi bhi TCP/UDP protocol. L7 HTTP request parse karta hai: path, host, headers, cookies pe routing, per-request balancing, retries, header injection, TLS termination. L7 zyada CPU leta hai. Bade systems mein bahar L4, andar L7.
:::

::: card
@q TLS termination, re-encryption aur passthrough mein kab kya choose karoge?
@a Termination at LB: simplest, LB L7 features de sakta hai, backend tak plain HTTP trusted network mein. Re-encryption: LB decrypt karke inspect/route kare aur backend tak naya TLS; compliance ya zero-trust ke liye. Passthrough (L4): LB decrypt nahi karta, end-to-end encryption, par L7 routing nahi; phir bhi ClientHello ke SNI pe routing ho sakti hai.
:::

::: card
@q gRPC service ke 3 se 6 pods kiye, par naye pods ko traffic nahi mil raha. Kyun, aur fix?
@a gRPC HTTP/2 ke ek long-lived connection pe saari requests multiplex karta hai, aur L4 balancer (jaise Kubernetes ClusterIP) sirf connection open hone pe backend chunta hai. Purane connections purane pods pe chipke hain. Fix: L7 proxy jo per-request balance kare (Envoy, Linkerd, ALB), client-side LB (headless Service + gRPC round_robin), ya server pe max connection age taaki clients reconnect karein.
:::

::: card
@q Round robin aur least connections mein kab kaunsa?
@a Round robin tab jab servers same hon aur requests chhoti aur similar hon. Least connections tab jab request duration bahut vary kare ya connections long-lived hon (WebSockets, long polling), kyunki ye abhi ke actual load ko dekhta hai. Alag capacity ke servers ke liye weighted versions.
:::

::: card
@q Power of two random choices kya hai aur itna popular kyun?
@a Random do backends uthao, jiske kam active requests hain usko bhejo. Pure least-connections LB fleet mein herding karta hai: saare LB nodes ek hi "sabse khaali" server pe toot padte hain. P2C mein har node alag random pair dekhta hai toh herding nahi hoti, aur load pure random se exponentially zyada even rehta hai. Envoy ka least-request balancer default mein yahi use karta hai.
:::

::: card
@q IP hash ya modulo hashing se load balancing mein kya problem hai?
@a `hash % N` mein server add/remove hote hi almost saari keys naye servers pe remap ho jaati hain, toh caches cold aur affinity tooti. Fix consistent hashing (ring hash, Maglev), jisme sirf ~1/N keys move hoti hain. IP hash mein extra problem: NAT ke peeche hazaaron users ek IP, toh ek server overload, aur mobile pe IP badalta rehta hai.
:::

::: card
@q Slow start kyun chahiye, khaas kar Java services mein?
@a Naya instance least-connections ko "sabse khaali" dikhta hai aur us pe flood aa jaata hai. Par wo cold hai: JIT ne code compile nahi kiya, caches aur connection pools khaali. Result latency spike ya crash. Slow start mein naye backend ka weight ek window (jaise 30–900 s ALB mein) mein dheere dheere badhta hai, aur app readiness tab hi UP kare jab warm-up ho jaaye.
:::

::: card
@q Active aur passive health checks mein kya fark hai?
@a Active: LB khud periodic probe (`GET /health`) bhejta hai; detection time = interval × failure threshold (ALB defaults pe ~60 s). Passive / outlier detection: real traffic ke 5xx aur connection errors dekh ke backend ko kuch der eject karna; turant pakadta hai aur gray failure bhi. Best practice dono saath, plus max-ejection / panic threshold taaki poora fleet bahar na ho jaaye.
:::

::: card
@q Liveness aur readiness mein kya fark hai? Readiness mein DB ya payment gateway check karna risky kyun hai?
@a Liveness: process zinda hai ya atka hai; fail pe restart. Readiness: abhi traffic le sakta hoon ya nahi; fail pe sirf LB se bahar. Liveness mein DB check kiya toh DB slow hone pe saare pods restart loop mein. Readiness mein shared downstream check kiya toh wo slow hone pe saare pods unready, LB ke paas koi backend nahi, har request pe 503: cascading failure. Shared dependency failures circuit breaker se handle karo.
:::

::: card
@q Connection draining kya hai, aur Kubernetes mein graceful shutdown ka race condition kya hai?
@a Draining: instance hatate waqt LB naye requests band karta hai par in-flight requests ko timeout tak poora hone deta hai (AWS default 300 s). Kubernetes mein SIGTERM aur endpoint removal ek saath hote hain, aur routing update propagate hone mein time lagta hai; app turant band hui toh beech ki requests 502. Fix: preStop sleep 5–10 s, app mein graceful shutdown, aur total time terminationGracePeriodSeconds se kam.
:::

::: card
@q Blue-green aur canary deployment mein kya fark hai?
@a Blue-green: poora naya environment, LB 100% traffic ek jhatke mein switch karta hai; instant rollback, par switch ke waqt double capacity aur DB schema dono versions ke saath compatible. Canary: weighted routing se pehle 1–5% traffic naye version pe, metrics dekh ke dheere dheere 100%; bug kam users tak, par monitoring aur automation chahiye. Canary ke liye user id ka hash use karo taaki same user consistent rahe.
:::

::: card
@q Sticky sessions kyun avoid karte hain, aur kab theek hain?
@a Load uneven hota hai, server mara toh uske users ka session gaya, scale-out ka fayda sirf naye users ko, aur deploys/autoscaling mushkil. IP-based stickiness NAT aur mobile IP changes ki wajah se aur kharab. Default stateless app + Redis/JWT session. Theek tab jab legacy in-memory session ho (migration ke dauran), ya Socket.IO jaisa long-polling fallback jisme ek session ki requests same process pe chahiye.
:::

::: card
@q Load balancer khud SPOF hai. Kaise handle karoge?
@a Managed cloud LB (ALB/NLB) ek machine nahi, multi-AZ nodes ka fleet hai jo provider chalata hai. Self-managed mein do LBs keepalived/VRRP ke saath: active ke paas floating VIP, wo mara toh passive VIP le leta hai (1–3 s). Active-active ke liye DNS mein kai LBs ya ECMP + BGP. Region level pe GeoDNS ya anycast se doosre region ke LB pe failover.
:::

::: card
@q Client-side load balancing aur server-side load balancing mein trade-off kya hai?
@a Server-side: client simple, ek naam pata hai, LB sab sambhalta hai; par extra hop aur ek aur component. Client-side: client service registry (Eureka, Consul, Kubernetes) se instances ki list leke khud chunta hai; extra hop nahi, per-request smart choice; par logic har language ki library mein aur registry staleness ka risk. Spring Cloud LoadBalancer aur gRPC client policies client-side hain.
:::

::: card
@q Service mesh kya deta hai, aur ambient mode kyun aaya?
@a Har pod ke saath sidecar proxy (Envoy) jo client-side LB, mTLS, retries, timeouts aur telemetry transparently karta hai, aur control plane (istiod) config push karta hai. App code unaware, har language ke liye same policy. Cost: extra hops, har pod pe sidecar ki CPU/memory, complexity. Istio ambient mode sidecar hata deta hai: per-node ztunnel L4 mTLS ke liye, aur L7 chahiye tabhi waypoint proxy.
:::

::: card
@q API gateway kya kaam karta hai, aur load balancer se kaise alag hai?
@a Gateway saare APIs ka single entry point hai: routing across services, authN offload (JWT, API keys), rate limiting aur quotas, transformations aur protocol translation, aggregation, caching, CORS, observability, canary, aur API keys/usage plans. LB ek service ke instances mein traffic baantta hai aur health dekhta hai. Gateway north-south API policies ka layer hai; production mein LB gateway ke aage hota hai.
:::

::: card
@q BFF (Backend for Frontend) pattern kya hai?
@a Har client type (mobile, web, partner) ka apna chhota backend/gateway, jo us frontend ki team own karti hai. Wo services ko call karke data us client ke liye aggregate aur shape karta hai: mobile ko chhota payload aur kam round trips, web ko rich data. Generic gateway mein if-mobile-else-web logic nahi bharta. Cost: BFFs mein thoda duplication aur zyada services.
:::

::: card
@q API gateway design karte waqt kaunse pitfalls avoid karoge?
@a SPOF: kai instances, multi-AZ, LB ke peeche, aur config ka staged rollout. Business logic gateway mein mat daalo (smart endpoints, dumb pipes), warna distributed monolith. Har hop ki latency ka hisaab. Aggregation mein har call pe timeout aur partial response. Multiple instances ke beech rate-limit counters shared (Redis) ya approximate. Central team bottleneck se bachne ko self-service route config.
:::

::: card
@q Kubernetes mein Service, Ingress aur Gateway API mein kya fark hai?
@a Service pods ko stable virtual IP aur DNS naam deta hai; ClusterIP L4 per-connection balancing karta hai (kube-proxy rules), LoadBalancer type cloud LB banata hai, headless Service DNS se pod IPs deta hai. Ingress L7 HTTP routing ka object hai par feature-frozen, advanced cheezein annotations se. Gateway API uska successor hai: role-oriented (GatewayClass, Gateway, HTTPRoute/GRPCRoute), weights aur header matching spec mein. Community ingress-nginx March 2026 mein retire ho chuka hai.
:::

::: quiz
@q Tumhe `/api/orders/**` ko order service aur `/api/users/**` ko user service pe bhejna hai. Kaunsa load balancer chahiye?
@options
- L4 load balancer
- L7 load balancer
- DNS round robin
- Koi bhi, dono path dekh sakte hain
@answer 2
@explain Path HTTP request ke andar hota hai, jo sirf L7 LB parse karta hai. L4 sirf IP aur port dekhta hai.
:::

::: quiz
@q gRPC service Kubernetes ClusterIP ke peeche hai. Pods 3 se 6 kiye, par naye 3 pods ko lagbhag zero traffic mil raha hai. Sabse likely reason?
@options
- Naye pods ki readiness probe fail ho rahi hai
- ClusterIP L4 hai aur connection level pe balance karta hai, aur gRPC long-lived HTTP/2 connections reuse karta hai
- gRPC sirf ek pod se baat kar sakta hai
- Round robin algorithm naye pods ko skip karta hai
@answer 2
@explain Purane connections purane pods pe chipke hain aur naye connections ban hi nahi rahe. Fix: L7 proxy (per-request balancing), client-side LB, ya server pe max connection age.
:::

::: quiz
@q Chat servers pe WebSocket connections ghanton tak open rehte hain. Naye connections ke liye kaunsa algorithm sabse sensible hai?
@options
- Round robin
- Least connections
- IP hash
- Random
@answer 2
@explain Connections long-lived hain aur servers pe jama hote jaate hain, toh abhi kitne open connections hain ye dekhna sabse useful signal hai. Round robin purane imbalance ko ignore karta hai.
:::

::: quiz
@q Tumhare paas 12 LB nodes ka fleet hai aur sab least-connections use karte hain. Load ek server se doosre pe ping-pong karta dikh raha hai. Kaunsa change sabse zyada madad karega?
@options
- Round robin pe switch karna
- Power of two random choices
- IP hash
- Health check interval badhana
@answer 2
@explain Har node ka stale view sabko ek hi "sabse khaali" server pe bhejta hai (herding). P2C mein har node do random servers compare karta hai, toh bheed bikhar jaati hai aur load phir bhi even rehta hai.
:::

::: quiz
@q Product service ki readiness probe payment gateway ko bhi check karti hai. Payment gateway 5 minute ke liye slow ho gaya. Kya hoga?
@options
- Sirf payment wale endpoints fail honge
- Saare pods unready ho jaayenge aur LB product pages pe bhi 503 dega
- Pods restart ho jaayenge aur problem khud theek ho jaayegi
- Kuch nahi, readiness sirf startup pe check hoti hai
@answer 2
@explain Ek shared dependency ki slowness se saare instances rotation se bahar ho gaye, aur jo endpoints payment use nahi karte wo bhi gir gaye. Readiness mein sirf instance-specific cheezein rakho; dependency failure circuit breaker se handle karo.
:::

::: quiz
@q ALB health check: interval 30 s, unhealthy threshold 2. Ek instance achanak crash hua. Worst case mein lagbhag kitni der tak LB use traffic bhejta reh sakta hai (sirf active health check ke bharose)?
@options
- 5 seconds
- 30 seconds
- Lagbhag 60 seconds
- 300 seconds
@answer 3
@explain Do consecutive failed probes chahiye, har 30 s pe ek, toh ~60 s. Isliye critical services pe interval kam rakho aur passive outlier detection bhi lagao.
:::

::: quiz
@q Kubernetes pe har rolling deploy mein kuch seconds ke liye `502` errors aate hain, jab purane pods band ho rahe hote hain. Sabse sahi fix?
@options
- Replicas double kar do
- preStop hook mein chhota sleep aur app mein graceful shutdown, taaki routing update pehle ho jaaye
- Liveness probe hata do
- Sticky sessions on kar do
@answer 2
@explain SIGTERM aur endpoint removal ek saath hote hain; app turant band hui toh LB/kube-proxy abhi bhi purane pod pe bhej rahe hote hain. preStop sleep routing ko propagate hone ka time deta hai, aur graceful shutdown in-flight requests poori karta hai.
:::

::: quiz
@q L4 load balancer TLS passthrough mode mein hai (decrypt nahi karta). Phir bhi wo kis basis pe alag backends chun sakta hai?
@options
- URL path
- Cookie
- TLS ClientHello ka SNI (domain name)
- HTTP Host header
@answer 3
@explain Path, cookie aur Host header encrypted HTTP ke andar hain. SNI ClientHello mein aam taur pe plaintext hota hai, toh L4 proxy (HAProxy `req.ssl_sni`, NGINX `ssl_preread`) usko padh ke route kar sakta hai.
:::

::: quiz
@q Inme se kaunsa mainly east-west (service-to-service) traffic ka concern hai?
@options
- CDN
- API gateway
- Service mesh
- GeoDNS
@answer 3
@explain Service mesh services ke aapas ke calls pe mTLS, client-side LB, retries aur telemetry deta hai. API gateway, CDN aur GeoDNS bahar se aane wale (north-south) traffic ke liye hain.
:::
