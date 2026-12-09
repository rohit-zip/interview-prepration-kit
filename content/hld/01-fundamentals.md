# Fundamentals: client-server, DNS, HTTP/HTTPS

System design ka safar yahan se shuru hota hai. Tumne saalon tak Spring Boot APIs banayi hain, toh HTTP request tumhare liye nayi cheez nahi hai. Lekin HLD interview mein interviewer chahta hai ki tum ek request ka **poora safar** samjho: browser se DNS tak, DNS se load balancer tak, aur wahan se tumhari service aur database tak. Is chapter mein wahi foundation pakki karenge. Aage ke saare chapters (load balancer, CDN, caching, sharding) isi neev pe khade hain.

## HLD interview hota kya hai?

High-Level Design (HLD) round mein tumhe ek open-ended problem milti hai: "Design a URL shortener", "Design WhatsApp", "Design BookMyShow". Time usually **45–60 minute**.

- **Koi ek "right answer" nahi hota.** Interviewer dekhta hai ki tum requirements clarify karte ho ya nahi, numbers se reasoning karte ho ya nahi, components sensibly choose karte ho ya nahi, aur sabse important: **trade-offs bolte ho ya nahi** ("Redis lagaya toh latency kam, par consistency ka issue aayega, usko aise handle karenge").
- Tum conversation drive karte ho, interviewer co-pilot hai. Whiteboard (ya Excalidraw) pe boxes aur arrows banate ho aur saath mein bolte rehte ho.
- **SDE-2 / L4** pe expectation: ek working end-to-end design, sensible components, aur 1–2 deep dives (jaise "cache invalidation kaise karoge?"). **L5** pe expectation: poora interview khud lead karna, failure modes aur scaling bottlenecks khud pakadna, aur deeper trade-offs.

::: interview
"Design X" sunte hi diagram banana shuru mat karo. Pehle 3–5 minute requirements clarify karo: users kaun hain, scale kitna hai, kaunse features in-scope hain, latency aur consistency ki kya expectation hai. Ye step skip karna sabse common rejection reasons mein se ek hai.
:::

**Ye track kaise bana hai:**

| Part | Chapters | Kya milega |
|---|---|---|
| Concepts | hld-01 se hld-25 | Building blocks: networking, scaling, load balancer, CDN, estimation, databases, caching, consistency, queues, rate limiting, resilience, special data structures |
| Framework | hld-26 | 45 minute ka interview step-by-step kaise chalana hai |
| Designs | 30 classic problems | Har ek: requirements → estimates → API → data model → high-level design → deep dives → trade-offs |

Concepts pehle isliye, kyunki design problems mein tum inhi blocks ko jodte ho. Bina blocks jaane design karna aisa hai jaise bina words jaane essay likhna.

## Client-server model

Restaurant socho. Tum (customer) order dete ho, kitchen khana banata hai, waiter order le jaata hai aur plate wapas laata hai. Networking mein:

- **Client** = jo request **initiate** karta hai (browser, mobile app, ya koi doosri service).
- **Server** = jo request ka **wait** karta hai (listen karta hai), process karta hai aur response deta hai.
- **Network** = waiter, jo dono ke beech messages le jaata hai.

Microservices mein ek hi service dono role nibhaati hai: Order service user ke liye server hai, par Payment service ke liye client hai.

### IP address

Har device ka network pe ek address hota hai, jaise ghar ka postal address.

- **IPv4**: 32-bit, `142.250.183.14` jaisa dikhta hai. Total sirf ~4.3 billion addresses, jo kab ke khatam ho chuke hain.
- **IPv6**: 128-bit, `2001:db8::1` jaisa. Practically unlimited addresses. India mein mobile networks pe IPv6 bahut common hai.
- **Public vs private**: public IP poore internet pe unique aur routable hota hai. Private ranges (RFC 1918) hain `10.0.0.0/8`, `172.16.0.0/12` aur `192.168.0.0/16`. Ye ghar, office ya cloud VPC ke andar use hote hain aur internet pe route nahi hote.

**NAT (Network Address Translation)** ek paragraph mein: tumhare ghar ke router ke paas ek public IP hai aur andar ke 10 devices private IPs pe hain. Jab laptop (`192.168.1.5:52344`) request bhejta hai, router source address ko apne `public-IP:61002` se replace kar deta hai aur ek table mein mapping yaad rakhta hai. Response aane par ulta translate karke laptop tak pahunchata hai. Isi trick se IPv4 ki kami sambhali gayi (ISPs bhi bade level pe CGNAT karte hain). Side effect: bahar se koi andar ke device pe seedha connection nahi bana sakta. Cloud mein bhi yahi pattern hai: servers private subnet mein, outbound internet NAT gateway se, aur inbound traffic sirf load balancer ke through.

### Ports

IP address building ka address hai, **port** flat number hai. Ek machine pe kai programs chal rahe hain, port batata hai ki packet kis program ko dena hai. Port 16-bit number hai (0–65535).

| Port | Kiska |
|---|---|
| 80 / 443 | HTTP / HTTPS (HTTP/3 UDP 443 use karta hai) |
| 22 | SSH |
| 53 | DNS |
| 5432 / 3306 | PostgreSQL / MySQL |
| 6379 | Redis |
| 9092 | Kafka |
| 8080 | Spring Boot ke embedded Tomcat ka default |

Client side pe OS ek temporary (**ephemeral**) port de deta hai. Ek TCP connection uniquely identify hota hai 4-tuple se: (client IP, client port, server IP, server port).

### "Server" asal mein kya hai?

Server koi magical machine nahi hai. **Server ek process hai jo kisi port pe listen kar raha hai.** Tumne `java -jar app.jar` chalaya, embedded Tomcat port 8080 pe listen karne laga, bas, tumhara laptop "server" ban gaya. Wahi process physical machine, VM (EC2), container (Docker / Kubernetes pod) ya serverless function, kahin bhi chal sakta hai.

::: tip
HLD diagram mein jab tum "App server" ka box banao, mentally socho: "ye ek stateless process hai jiski 10 identical copies load balancer ke peeche chal sakti hain". Horizontal scaling (hld-04) ki neev yahi soch hai.
:::

## DNS: internet ki phonebook

Humans naam yaad rakhte hain (`flipkart.com`), machines IPs se baat karti hain. **DNS (Domain Name System)** naam ko IP mein translate karta hai. Ek aur bada fayda: ye ek **indirection layer** hai. Server ka IP badal jaaye toh bhi naam same rehta hai, sirf DNS record update karo.

Poori duniya ke naam ek central server handle nahi kar sakta, isliye DNS **hierarchical aur distributed** hai. `www.example.com.` ko right se padho:

- **Root** (`.`): 13 named root server identities (`a.root-servers.net` se `m.root-servers.net`), jinhe 12 organisations chalati hain. Anycast ke through inke duniya bhar mein 1,000 se zyada physical instances hain.
- **TLD (Top-Level Domain)**: `.com`, `.in`, `.org` ke servers.
- **Authoritative nameserver**: tumhare domain ka "source of truth" (Route 53, Cloudflare DNS, GoDaddy etc.). Actual records yahin rehte hain.

Har level apne neeche wale level ko **delegate** karta hai (NS records ke through).

### Resolution flow

Players:

1. **Stub resolver**: tumhare OS ka chhota sa DNS client. Ye khud kuch dhundhta nahi, bas resolver se poochta hai "mujhe final answer do".
2. **Recursive resolver**: ISP ka, ya public wala (`8.8.8.8` Google, `1.1.1.1` Cloudflare). Asli mehnat yahi karta hai, ek ke baad ek servers se poochta hai.
3. **Root → TLD → Authoritative**: inme se root aur TLD answer nahi dete, sirf **referral** dete hain: "mujhe nahi pata, par `.com` walon se poocho, ye rahe unke addresses".

```mermaid
sequenceDiagram
    participant S as Stub resolver (OS)
    participant R as Recursive resolver
    participant Root as Root server
    participant TLD as .com TLD server
    participant A as Authoritative NS
    S->>R: www.example.com ka A record chahiye
    Note over R: Cache miss
    R->>Root: www.example.com?
    Root-->>R: Referral - .com TLD servers ye rahe
    R->>TLD: www.example.com?
    TLD-->>R: Referral - example.com ke NS ye rahe
    R->>A: www.example.com?
    A-->>R: A 203.0.113.10 with TTL 300
    Note over R: 300 seconds ke liye cache
    R-->>S: 203.0.113.10
```

DNS mostly **UDP port 53** pe chalta hai (chhoti queries, kam overhead). Bade responses aur zone transfers ke liye TCP 53 use hota hai.

### Caching har layer pe, aur TTL

Agar har request pe root tak jaana pade toh internet ruk jaaye. Isliye caching har layer pe hoti hai:

| Layer | Example |
|---|---|
| Browser | Chrome ka apna internal DNS cache |
| OS | macOS mDNSResponder, Linux systemd-resolved, Windows DNS Client |
| App runtime | JVM bhi resolved IPs cache karta hai (`networkaddress.cache.ttl`, OpenJDK mein default ~30 seconds) |
| Recursive resolver | Sabse bada cache, lakhon users share karte hain |
| Referrals | Resolver `.com` ke NS records bhi cache karta hai, isliye root tak rarely jaana padta hai |

Authoritative server har record ke saath **TTL (Time To Live, seconds mein)** bhejta hai: "is answer ko itni der tak cache kar sakte ho".

| | Low TTL (30–60 s) | High TTL (1 hour – 1 day) |
|---|---|---|
| IP change kitni jaldi dikhega | Jaldi (failover, migration ke liye achha) | Dheere, purana IP ghanton tak cached |
| DNS servers pe load | Zyada queries | Kam queries |
| User latency | Zyada cache miss, har miss pe extra lookup | Mostly cache hit |

Practical funda: normal records ke liye 300–3600 s. Migration plan hai toh ek din pehle TTL ghata do, migration karo, phir wapas badha do. **Negative caching** bhi hoti hai: "ye naam exist nahi karta" (NXDOMAIN) bhi kuch der cache hota hai.

### Record types

| Record | Kya map karta hai | Example | Kab use |
|---|---|---|---|
| A | name → IPv4 | `api.example.com → 203.0.113.10` | Basic mapping |
| AAAA | name → IPv6 | `api.example.com → 2001:db8::10` | IPv6 clients |
| CNAME | name → doosra name (alias) | `www.example.com → shop.cdn-provider.net` | CDN, SaaS custom domains |
| MX | domain → mail servers (priority ke saath) | `example.com MX 10 mail1.example.com` | Email routing |
| NS | zone → uske authoritative nameservers | `example.com NS ns1.dns-host.net` | Delegation |
| TXT | name → free text | `v=spf1 include:_spf.google.com ~all` | SPF/DKIM/DMARC, domain verification, ACME DNS-01 challenge |
| SRV | service → host + port (priority, weight) | `_sip._tcp.example.com SRV 10 60 5060 sip1.example.com` | Service discovery: SIP, XMPP, `mongodb+srv://`, Kubernetes |

Do kaam ki baatein:

- **CNAME** wale naam pe koi aur record nahi ho sakta, isliye zone apex (`example.com` khud) pe CNAME allowed nahi hai. Providers iske liye ALIAS/ANAME ya Route 53 ka "alias record" dete hain (provider-specific feature).
- Aur bhi records hain: **SOA** (zone ki metadata), **PTR** (reverse lookup: IP → naam), **CAA** (kaunsa CA tumhare domain ka certificate issue kar sakta hai), **HTTPS/SVCB** (RFC 9460; browser ko pehle se bata deta hai ki server HTTP/3 support karta hai).

### DNS se load balancing, GeoDNS aur failover

DNS sirf phonebook nahi, ek coarse routing tool bhi hai:

1. **Round-robin DNS**: ek naam ke multiple A records. Resolvers aur clients order rotate karte hain, toh load roughly baant jaata hai.
2. **GeoDNS / latency-based routing**: authoritative server dekhta hai query kahan se aayi aur nearest region ka IP deta hai. Mumbai ka user → `ap-south-1`, Virginia ka user → `us-east-1`.
3. **DNS failover**: provider health checks chalata hai. Primary region down → secondary region ka IP return karta hai.

```mermaid
flowchart LR
    U1[User in India] --> D{GeoDNS}
    U2[User in US] --> D
    D -->|Mumbai IP| M[Mumbai region LB]
    D -->|Virginia IP| V[Virginia region LB]
```

**Limits (interview mein ye bolna zaroori hai):**

- **Caching agility maar deti hai.** TTL 60 s rakha, phir bhi kuch resolvers, browsers aur JVMs apne hisaab se zyada der cache karte hain. DNS failover seconds mein nahi, minutes mein hota hai.
- **Load-blind aur health-blind.** DNS ko nahi pata kaunsa server 95% CPU pe hai. Round-robin even distribution guarantee nahi karta: ek bada ISP resolver lakhon users ko same IP de dega.
- **Resolver location ≠ user location.** GeoDNS resolver ka IP dekhta hai. User Delhi mein hai par kisi door ke public resolver ko use kar raha hai, toh galat region mil sakta hai. **EDNS Client Subnet (ECS)** isko partially fix karta hai (resolver user ke subnet ka hint bhejta hai).

Isliye: **DNS = region/datacenter chunne ke liye. Per-request balancing = load balancer** (hld-05). Ek alternative **anycast** hai: same IP address kai locations se BGP pe announce hota hai aur network khud user ko nearest location pe le jaata hai. CDNs, `1.1.1.1` aur root servers isi tarah kaam karte hain.

### DNS over HTTPS (DoH)

Classic DNS plain text UDP pe jaata hai. Beech wala (cafe ka Wi-Fi owner, ISP) dekh sakta hai tum kaunsi sites khol rahe ho, aur fake answer bhi de sakta hai. **DoH** (RFC 8484) DNS queries ko normal HTTPS (port 443) ke andar bhejta hai, toh query encrypted rehti hai aur baaki web traffic jaisi dikhti hai. **DoT** (DNS over TLS) yahi kaam port 853 pe karta hai. Chrome aur Firefox DoH support karte hain, aur Android ki "Private DNS" setting bhi encrypted DNS deti hai. Trade-off: companies ke liye DNS-level monitoring aur filtering mushkil ho jaati hai. **DNSSEC** alag cheez hai: wo answers ko digitally sign karta hai (authenticity), privacy nahi deta.

## HTTP: web ki language

HTTP ek application-layer **request/response** protocol hai. Client request bhejta hai, server response deta hai. Methods, status codes aur headers ka matlab (semantics) RFC 9110 mein define hai aur **HTTP/1.1, HTTP/2, HTTP/3 teeno mein same hai**. Badalta sirf wire format aur transport hai.

### Request aur response ki anatomy

```http
POST /api/v1/orders HTTP/1.1
Host: shop.example.com
Content-Type: application/json
Authorization: Bearer eyJhbGciOi...
Content-Length: 48

{"productId": 42, "quantity": 2, "coupon": null}
```

- **Request line**: method (`POST`), path (`/api/v1/orders`), version (`HTTP/1.1`).
- **Headers**: `Key: Value` lines, request ki metadata.
- **Blank line**, phir optional **body**.

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: /api/v1/orders/9876
Cache-Control: no-store

{"orderId": 9876, "status": "PLACED"}
```

- **Status line**: version, status code (`201`), reason phrase (`Created`).
- Phir headers, blank line, body.

HTTP/2 aur HTTP/3 mein yahi cheezein binary frames mein jaati hain, pseudo-headers (`:method`, `:path`, `:status`) ke saath. Par tumhare Spring controller ke liye sab same hai.

### Methods

| Method | Kaam | Safe | Idempotent | Example |
|---|---|---|---|---|
| GET | Resource padhna | Yes | Yes | `GET /users/7` |
| HEAD | GET jaisa, par sirf headers | Yes | Yes | File size check |
| OPTIONS | Kya allowed hai (CORS preflight) | Yes | Yes | `OPTIONS /users` |
| POST | Naya resource banana / koi action | No | No | `POST /orders` |
| PUT | Known URI pe poora resource replace ya create | No | Yes | `PUT /users/7` |
| PATCH | Partial update | No | Guaranteed nahi | `PATCH /users/7` |
| DELETE | Resource delete | No | Yes | `DELETE /users/7` |

- **Safe** = server ki state change nahi karta (read-only).
- **Idempotent** = same request 1 baar bhejo ya 10 baar, server ki **final state** same rahegi. Response alag ho sakta hai: doosri baar `DELETE` 404 de sakta hai, par resource deleted hi rahega.

Ye kyun matter karta hai? Network fail hota hai, timeout aata hai, client ya proxy **retry** karta hai. GET, PUT, DELETE ko retry karna safe hai. POST ko blindly retry kiya toh duplicate order ya double payment! Isliye payment APIs `Idempotency-Key` header leti hain (detail hld-17 mein).

### Status codes

| Class | Matlab |
|---|---|
| 1xx | Informational (jaise `101 Switching Protocols`, WebSocket upgrade mein) |
| 2xx | Success |
| 3xx | Redirection |
| 4xx | Client ki galti |
| 5xx | Server ki galti |

Ye 16 codes yaad rakho:

| Code | Naam | Kab |
|---|---|---|
| 200 | OK | Success, body ke saath |
| 201 | Created | POST se naya resource bana; `Location` header mein uska URL |
| 204 | No Content | Success, par body nahi (DELETE, kuch PUT) |
| 301 | Moved Permanently | Permanent redirect; browsers aur CDN isse cache karte hain |
| 302 | Found | Temporary redirect; har baar server tak aata hai |
| 304 | Not Modified | Conditional GET: tumhari cached copy abhi bhi valid hai, body nahi bheji |
| 400 | Bad Request | Invalid input, validation fail |
| 401 | Unauthorized | Asal mein "unauthenticated": token missing, invalid ya expired |
| 403 | Forbidden | Pehchaan liya, par permission nahi hai |
| 404 | Not Found | Resource exist nahi karta |
| 409 | Conflict | State conflict: duplicate username, seat already booked, optimistic-lock version mismatch |
| 429 | Too Many Requests | Rate limiter ne roka; saath mein `Retry-After` |
| 500 | Internal Server Error | Unhandled exception, bug |
| 502 | Bad Gateway | Proxy/LB ko upstream se invalid response mila (upstream crash, connection reset) |
| 503 | Service Unavailable | Overload ya maintenance, temporary; koi healthy backend nahi |
| 504 | Gateway Timeout | Proxy/LB upstream ka wait karte karte timeout ho gaya |

Bonus: `307` aur `308`, `302` aur `301` ke method-preserving versions hain (POST redirect ke baad bhi POST hi rahega). `202 Accepted` async jobs ke liye: "request le li, processing baad mein hogi".

::: interview
URL shortener mein classic question: 301 ya 302? 301 browser cache kar leta hai, toh tumhare servers pe load kam par click analytics miss. 302 har click pe tumhare server tak aata hai, toh analytics milte hain par load zyada. Trade-off bolo, phir requirement ke hisaab se choose karo.
:::

### Important headers

| Header | Direction | Kaam |
|---|---|---|
| `Host` | Request | Kaunsa domain chahiye. Ek IP pe kai sites host hoti hain (virtual hosting). HTTP/1.1 mein mandatory; HTTP/2/3 mein `:authority` |
| `Content-Type` | Dono | Body ka format: `application/json`, `text/html; charset=utf-8`, `multipart/form-data` |
| `Accept` | Request | Client kaunsa format chahta hai |
| `Authorization` | Request | Credentials, jaise `Bearer <token>` |
| `Set-Cookie` / `Cookie` | Response / Request | Server `Set-Cookie: SESSION=abc; HttpOnly; Secure; SameSite=Lax` bhejta hai, browser har request pe `Cookie: SESSION=abc` wapas bhejta hai |
| `Cache-Control` | Dono | `max-age=3600`, `no-cache` (use se pehle revalidate karo), `no-store` (cache hi mat karo), `public` / `private` (shared cache jaise CDN store kar sakta hai ya nahi) |
| `ETag` / `If-None-Match` | Response / Request | Resource ka version fingerprint, conditional requests ke liye |
| `Location` | Response | Redirect target ya naye resource ka URL |
| `Retry-After` | Response | 429/503 ke saath: kitni der baad try karo |
| `X-Forwarded-For` | Request | Proxy ke peeche original client IP |

**ETag ka flow:** pehli baar `GET /logo.png` → `200` + `ETag: "v7"`. Agli baar browser bhejta hai `If-None-Match: "v7"`. File nahi badli toh server sirf `304 Not Modified` bhejta hai, bina body ke. Bandwidth bachi, latency kam.

### Statelessness: HTTP kuch yaad nahi rakhta

HTTP **stateless** hai: har request apne aap mein complete honi chahiye, server ko pichli request yaad nahi rehti. Yahi sabse bada fayda hai: koi bhi server instance koi bhi request handle kar sakta hai, toh load balancer freely route kar sakta hai aur tum 2 se 20 servers aaram se kar sakte ho.

Par login jaisi cheezon ke liye state chahiye. Teen tareeke:

| Approach | State kahan rehti hai | Trade-off |
|---|---|---|
| Server-side session | Session data shared store (Redis) mein; client ke paas sirf session id cookie | Logout/revoke easy; par ek shared session store chahiye (Spring Session + Redis) |
| Token (JWT) | Signed token ke andar hi claims (user id, roles, expiry) | Har request pe lookup nahi, scaling easy; revoke mushkil, isliye short expiry + refresh token |
| Sticky sessions | LB ek user ko hamesha same server pe bhejta hai | Simple, par load uneven aur server mara toh sessions gaye. Avoid karo |

### Keep-alive aur connection reuse

Har request ke liye naya TCP + TLS connection banana mehenga hai: 2–3 round trips sirf setup mein. Isliye **HTTP/1.1 mein persistent connections default hain**: ek connection pe ek ke baad ek kai requests. Problem: HTTP/1.1 mein ek connection pe ek waqt mein ek hi request chal sakti hai (pipelining practically use nahi hoti), toh ek slow response peeche wali sabko rok deta hai (**head-of-line blocking**). Browsers workaround ke liye har origin ke ~6 parallel connections kholte hain.

Backend angle: service-to-service calls mein bhi **connection pooling** zaroori hai (Apache HttpClient, OkHttp, Reactor Netty pools). Har call pe naya connection = extra latency + ephemeral port exhaustion. Same funda jaise HikariCP DB connections ke liye.

### HTTP/1.1 vs HTTP/2 vs HTTP/3

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Aaya | 1997 | 2015 | 2022 (RFC 9114) |
| Transport | TCP | TCP | QUIC (UDP ke upar) |
| Format | Text | Binary frames | Binary frames |
| Multiplexing | Nahi, ek connection pe ek request at a time | Haan, ek connection pe kai streams | Haan, independent streams |
| Head-of-line blocking | HTTP level aur TCP level dono | TCP level bacha (ek packet loss sab streams rok deta hai) | Khatam, loss sirf us stream ko affect karta hai |
| Header compression | Nahi | HPACK | QPACK |
| TLS | Optional | Browsers sirf TLS ke saath support karte hain | Built-in (TLS 1.3 QUIC ke andar) |
| New connection setup | TCP 1 RTT + TLS 1 RTT | Same | Combined 1 RTT (resumption pe 0-RTT) |
| Network change (Wi-Fi → 4G) | Connection toot jaata hai | Toot jaata hai | Connection migration (connection IDs) |

Aaj saare major browsers aur CDNs HTTP/3 support karte hain, aur lossy mobile networks pe iska fayda sabse zyada dikhta hai. Deeper comparison Misc track ke Networking II chapter mein hai.

## HTTPS aur TLS

HTTPS = HTTP over **TLS**. TLS teen guarantees deta hai:

| Guarantee | Matlab | Iske bina kya hota |
|---|---|---|
| Confidentiality | Beech mein koi data padh nahi sakta | Cafe Wi-Fi pe password plain text mein |
| Integrity | Beech mein koi data badal nahi sakta (tampering detect hoti hai) | ISP page mein ads inject kar de |
| Authentication | Tum sach mein `bank.com` se hi baat kar rahe ho | Fake server beech mein baith jaaye (man-in-the-middle) |

### Symmetric vs asymmetric crypto, simple words mein

- **Symmetric**: ek hi key se lock bhi, unlock bhi (AES-GCM, ChaCha20-Poly1305). Bahut fast hai, CPUs mein AES ke special instructions hote hain. Problem: dono taraf same key chahiye. Internet pe ek anjaan server ke saath key safely share kaise karein?
- **Asymmetric**: key ka **pair**. Public key sabko de do, private key sirf tumhare paas. Private key se kiya gaya signature public key se verify hota hai. RSA, ECDSA, Ed25519 iske examples hain. Ye slow hai, bulk data ke liye nahi.

TLS dono ko combine karta hai. Asymmetric crypto se (1) server ki identity verify hoti hai (certificate + signature), aur (2) **key exchange** hota hai: ECDHE (Diffie-Hellman) se dono side bina key bheje same shared secret bana lete hain. Uske baad saara data fast symmetric encryption se jaata hai.

Diffie-Hellman ka analogy: dono ke paas ek common paint color hai. Dono usme apna secret color milate hain aur mixture ek doosre ko bhejte hain. Phir har koi received mixture mein apna secret color milata hai, aur dono ke paas same final color aa jaata hai. Beech wale ne sirf mixtures dekhe, final color wo nahi bana sakta.

Har connection ke liye fresh (ephemeral) keys banti hain, isse **forward secrecy** milti hai: kal server ki private key leak bhi ho jaaye, aaj ka recorded traffic decrypt nahi hoga. TLS 1.3 mein ye mandatory hai. Modern browsers aur bade CDNs ab hybrid post-quantum key exchange (X25519MLKEM768) bhi default use karte hain, taaki "abhi record karo, future ke quantum computer se decrypt karo" wala attack kaam na kare.

### Certificates aur CA chain

**Certificate (X.509)** server ka passport hai: domain names, server ki public key, validity dates, issuer ka naam, aur issuer (**CA, Certificate Authority**) ka digital signature.

```mermaid
flowchart LR
    R["Root CA (browser/OS trust store mein)"] -->|signs| I[Intermediate CA]
    I -->|signs| L["Leaf cert (example.com)"]
    L -->|server bhejta hai| B[Browser chain verify karta hai]
```

- Server apna leaf certificate + intermediates bhejta hai. Root CA browser/OS ke **trust store** mein pehle se hota hai.
- Browser check karta hai: signature chain trusted root tak valid hai, domain certificate ke naamon mein hai, expired nahi hai, revoked nahi hai.
- **Certificate Transparency** logs public, append-only logs hain jinme har issued certificate jaata hai, taaki galat issue hue certificates pakde ja sakein.
- **Let's Encrypt** free certificates deta hai, ACME protocol se automatically. CA/Browser Forum ke decision ke baad public certificates ki max validity March 2026 se 200 din hai aur 2029 tak 47 din ho jaayegi. Matlab manual renewal ka zamana gaya, **automation zaroori hai**.

### TLS 1.3 handshake (high level)

```mermaid
sequenceDiagram
    participant C as Client (browser)
    participant S as Server
    Note over C,S: TCP handshake ho chuka (QUIC mein ye sab ek saath hota hai)
    C->>S: ClientHello - versions, cipher suites, key share, SNI
    S->>C: ServerHello - chosen cipher, key share
    Note over C,S: Dono shared secret derive karte hain, aage sab encrypted
    S->>C: EncryptedExtensions, Certificate, CertificateVerify, Finished
    Note over C: Certificate chain verify, keys ready
    C->>S: Finished + pehli HTTP request (encrypted)
    S-->>C: HTTP response (encrypted)
```

1. **ClientHello**: client supported versions, cipher suites, apna key share (guess karke, jaise X25519) aur **SNI** (kaunsa domain chahiye, kyunki ek IP pe kai sites hoti hain) bhejta hai.
2. **ServerHello**: server cipher choose karta hai aur apna key share bhejta hai. Ab dono shared secret bana sakte hain, toh baaki handshake encrypted hai.
3. Server **Certificate** bhejta hai, **CertificateVerify** (private key se signature, proof ki certificate ka asli owner wahi hai) aur **Finished**.
4. Client chain verify karta hai, apna Finished bhejta hai aur turant HTTP request bhi.

Total **1 RTT** (TLS 1.2 mein 2 RTT lagte the). TCP handshake ka 1 RTT alag se, jab tak HTTP/3 na ho.

**0-RTT (session resumption)**: agar client pehle connect kar chuka hai, toh pre-shared key (PSK) se pehli hi flight mein request bhej sakta hai. **Caveat**: ye early data **replay** ho sakta hai (attacker same packet dobara bhej de) aur isme forward secrecy weak hoti hai. Isliye 0-RTT sirf idempotent requests (jaise GET) ke liye theek hai, `POST /pay` ke liye kabhi nahi. Kai servers 0-RTT disable ya restrict karte hain.

### TLS termination at the load balancer (preview)

Real systems mein TLS usually tumhare app server pe nahi, **load balancer pe terminate** hota hai:

```mermaid
flowchart LR
    U[Users] -->|HTTPS| LB[Load balancer - TLS terminates]
    LB -->|HTTP or re-encrypted HTTPS| S1[App server 1]
    LB -->|HTTP or re-encrypted HTTPS| S2[App server 2]
```

- Certificate aur private key sirf LB pe, ek jagah manage hote hain. CPU-heavy handshake LB karta hai.
- LB decrypted HTTP dekh sakta hai, toh path-based routing, header-based routing, WAF rules sab possible.
- Backend tak traffic ya toh plain HTTP (trusted private network), ya **re-encrypted** (TLS bridging), ya **mTLS** (dono side certificates, zero-trust / service mesh setups).
- Doosra option **TLS passthrough**: L4 LB sirf TCP aage badhata hai, backend TLS terminate karta hai, par tab LB HTTP level ki routing nahi kar sakta.

Detail hld-05 (Load balancers & API gateway) mein.

## URL type karke Enter dabaya: kya hota hai?

Classic question. Tum `https://www.example.com/products` type karke Enter dabate ho:

1. **URL parse**: browser scheme (`https`), host (`www.example.com`) aur path (`/products`) alag karta hai. Agar domain HSTS list mein hai toh `http` likhne par bhi seedha `https` use hota hai.
2. **Local cache check**: page ya resource browser ke HTTP cache mein fresh hai (Cache-Control ke hisaab se)? Hai toh network ki zaroorat hi nahi.
3. **DNS lookup**: browser cache → OS cache → recursive resolver → (miss par) root → TLD → authoritative. IP mil gaya. HTTPS record ho toh ye bhi pata chal sakta hai ki server HTTP/3 support karta hai.
4. **Connection**: server ke port 443 pe TCP 3-way handshake (SYN, SYN-ACK, ACK). HTTP/3 ho toh QUIC over UDP.
5. **TLS 1.3 handshake**: certificate verify, keys derive. QUIC mein step 4 aur 5 ek saath, 1 RTT mein.
6. **HTTP request**: `GET /products` with `Host`, cookies, `Accept-Encoding` etc.
7. **Server side ka safar**: pehle **CDN edge** (static content cached hai toh wahin se jawab), phir **load balancer** (TLS termination, healthy instance chunna), phir **API gateway** (auth, rate limit), phir **app server**.
8. **App server**: business logic, Redis cache check, DB query, doosri services ko calls.
9. **Response**: status `200` + headers (`Content-Type`, `Cache-Control`, `Set-Cookie`) + body, compressed (gzip/brotli).
10. **Rendering**: HTML parse → DOM, CSS → CSSOM, dono milke render tree → layout → paint → composite. JavaScript download aur execute.
11. **Sub-resources**: CSS, JS, images, fonts, API calls. HTTP/2/3 mein same connection pe multiplexed, mostly CDN se.
12. **Reuse**: connection kuch der open rehta hai (keep-alive), DNS aur resources cached, toh agla page tez khulta hai.

::: interview
Ye question har level pe poocha jaata hai, par SDE-2 pe expectation hai ki tum depth adjust kar sako. Pehle 30-second ka overview do (DNS → TCP/TLS → HTTP → server → render), phir poocho "kis part mein deep jaaun?". Interviewer DNS pe ruke toh caching aur TTL, TLS pe ruke toh handshake aur certificates, server side pe ruke toh LB → service → cache → DB.
:::

## Interview angle: ye basics HLD mein kahan aate hain

Ye chapter "theory" lagta hai, par har design problem mein ye cheezein chupke se aati hain:

- **Multi-region designs**: "Users ko nearest region pe kaise bhejoge, aur region down ho toh?" → GeoDNS / latency routing ya anycast, plus DNS failover ka TTL caveat.
- **API design step**: sahi methods aur status codes. `POST` → `201` + `Location`, double booking → `409`, rate limit → `429` + `Retry-After`, async job → `202`.
- **Retries aur idempotency**: "client ka POST timeout ho gaya, usne retry kiya, double charge toh nahi hoga?" → idempotency key.
- **Stateless app tier**: "App servers stateless rahenge, session Redis mein ya JWT mein" — scaling ki pehli line.
- **Caching headers + CDN**: static content pe `Cache-Control: public, max-age=...` aur CDN, dynamic pe ETag.
- **Security**: TLS LB pe terminate, internal mTLS.
- **Protocols**: gRPC HTTP/2 pe chalta hai (hld-02), mobile-heavy apps ke liye HTTP/3 ka fayda.

::: interview
Jab bhi koi component add karo, ek line mein network cost bhi socho: "Mumbai se Virginia ka round trip ~200 ms hai, toh har request cross-region nahi jaani chahiye." Numbers ke saath bola gaya trade-off interviewer ko senior signal deta hai. Numbers cheat sheet (System design numbers) mein hain.
:::

::: interview
Status codes ke peeche ki reasoning bolo, sirf code nahi. "Seat already booked hai toh 409 Conflict, kyunki request valid thi par resource ki current state se clash hua. 400 tab jab request khud galat ho."
:::

::: card
@q DNS resolution ka flow step by step batao.
@a Browser/OS cache check → miss par stub resolver recursive resolver (ISP ya 8.8.8.8) se poochta hai → resolver root se poochta hai, root `.com` TLD ka referral deta hai → TLD domain ke authoritative NS ka referral deta hai → authoritative server A/AAAA record + TTL deta hai → resolver TTL tak cache karta hai aur client ko IP de deta hai. Real life mein zyada tar answers kisi cache se aate hain.
:::

::: card
@q DNS TTL low rakhein ya high? Trade-off kya hai?
@a Low TTL (30–60 s): IP change ya failover jaldi propagate hota hai, par DNS queries zyada aur users ko zyada cache misses. High TTL (hours): kam load aur fast lookups, par change dheere dikhta hai. Normal 300–3600 s; migration se pehle TTL ghatao, baad mein badhao.
:::

::: card
@q A record aur CNAME mein kya fark hai? Apex pe CNAME kyun nahi laga sakte?
@a A record naam ko seedha IPv4 deta hai, CNAME naam ko doosre naam ka alias banata hai (jaise CDN hostname). CNAME wale naam pe koi aur record nahi ho sakta, aur apex (`example.com`) pe NS/SOA records zaroori hain, isliye wahan CNAME allowed nahi. Providers iske liye ALIAS/ANAME ya Route 53 alias records dete hain.
:::

::: card
@q DNS-based load balancing ke limits kya hain?
@a (1) Caching: resolvers, browsers, JVM TTL se zyada cache kar sakte hain, toh failover minutes leta hai. (2) Load-blind: DNS ko server ka CPU ya connections nahi pata. (3) Uneven: ek bada resolver lakhon users ko same IP deta hai. (4) GeoDNS resolver ki location dekhta hai, user ki nahi (ECS partially fix karta hai). Isliye DNS region chunne ke liye, per-request balancing LB se.
:::

::: card
@q GeoDNS aur anycast mein kya fark hai?
@a GeoDNS mein har region ka alag IP hota hai aur DNS server query ki location dekh ke nearest IP return karta hai. Anycast mein ek hi IP kai locations se BGP pe announce hota hai aur network routing khud nearest location chunti hai. Anycast DNS caching se affected nahi hota, isliye CDNs aur public resolvers (1.1.1.1) isko use karte hain.
:::

::: card
@q Public aur private IP kya hote hain, NAT kya karta hai?
@a Public IP internet pe unique aur routable hota hai. Private ranges (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) sirf local network/VPC ke andar. NAT router private IP:port ko apne public IP:port se replace karta hai aur mapping table rakhta hai, taaki kai devices ek public IP share kar sakein. Side effect: bahar se andar seedha connection nahi ban sakta.
:::

::: card
@q HTTP stateless hai, toh login session kaise maintain hota hai?
@a State request ke saath chalti hai. Option 1: server-side session, data Redis jaise shared store mein, client ke paas sirf session id cookie (revoke easy). Option 2: JWT, signed token mein claims, server lookup nahi karta (scale easy, revoke mushkil, isliye short expiry + refresh token). Sticky sessions avoid karo kyunki load uneven aur server mara toh session gaya.
:::

::: card
@q Safe aur idempotent methods mein kya fark hai? POST vs PUT?
@a Safe = server state change nahi karta (GET, HEAD, OPTIONS). Idempotent = kitni bhi baar bhejo, final state same (GET, PUT, DELETE). POST na safe hai na idempotent: retry pe duplicate resource ban sakta hai. PUT known URI pe poora resource set karta hai, toh retry safe hai. POST retries ke liye idempotency key use karo.
:::

::: card
@q 401 aur 403 mein kya fark hai?
@a 401 Unauthorized asal mein "unauthenticated" hai: tum kaun ho ye pata nahi (token missing, invalid, expired), dobara login karo. 403 Forbidden: tum kaun ho pata hai, par is resource ki permission nahi hai, dobara login se kuch nahi badlega.
:::

::: card
@q 502, 503 aur 504 mein kya fark hai?
@a Teeno server-side hain. 502 Bad Gateway: proxy/LB ko upstream se invalid response mila (crash, connection reset). 503 Service Unavailable: service overloaded ya maintenance mein, ya koi healthy backend nahi; temporary hai, `Retry-After` bhej sakte ho. 504 Gateway Timeout: proxy ne upstream ka wait kiya aur timeout ho gaya, matlab upstream slow hai.
:::

::: card
@q 301 vs 302 redirect, URL shortener mein kaunsa?
@a 301 permanent hai, browsers aur CDNs cache karte hain, toh repeat clicks tumhare server tak nahi aate: load kam par analytics miss. 302 temporary hai, har click server tak aata hai: analytics milte hain par load zyada. Analytics chahiye toh 302 (ya 307), warna 301.
:::

::: card
@q ETag aur 304 Not Modified kaise kaam karte hain?
@a Server response ke saath `ETag` (version fingerprint) bhejta hai. Agli baar client `If-None-Match: <etag>` bhejta hai. Resource nahi badla toh server 304 bhejta hai bina body ke, client apni cached copy use karta hai. Bandwidth bachti hai, par ek round trip phir bhi lagta hai (max-age wali freshness mein wo bhi nahi lagta).
:::

::: card
@q HTTP/2 ne kya solve kiya aur HTTP/3 ki zaroorat kyun padi?
@a HTTP/2 ne ek TCP connection pe multiplexing, binary framing aur HPACK header compression diya, toh HTTP level ka head-of-line blocking gaya. Par TCP level ka HOL bacha: ek packet loss saare streams rok deta hai. HTTP/3 QUIC (UDP) pe chalta hai: per-stream loss recovery, TLS 1.3 built-in (1 RTT setup, 0-RTT resumption) aur connection migration (Wi-Fi se 4G).
:::

::: card
@q HTTPS confidentiality, integrity aur authentication kaise deta hai?
@a Authentication: server CA-signed certificate dikhata hai aur CertificateVerify mein private key se sign karke prove karta hai ki wo asli owner hai. Confidentiality: ECDHE se shared secret banta hai, phir data symmetric cipher (AES-GCM / ChaCha20) se encrypt hota hai. Integrity: AEAD ciphers har record ke saath authentication tag lagate hain, tampering turant detect hoti hai.
:::

::: card
@q TLS 1.3 handshake summary do. 0-RTT ka risk kya hai?
@a ClientHello (cipher suites, key share, SNI) → ServerHello (key share) + encrypted Certificate, CertificateVerify, Finished → client Finished + request. Total 1 RTT (TLS 1.2 mein 2). 0-RTT resumption mein client pehli flight mein data bhej deta hai, par wo replay ho sakta hai, isliye sirf idempotent requests ke liye allow karo.
:::

::: card
@q Browser certificate kaise verify karta hai?
@a Server leaf + intermediate certificates bhejta hai. Browser check karta hai: chain ke signatures trusted root CA (trust store) tak valid hain, domain certificate ke names (SAN) mein hai, validity dates ke andar hai, revoked nahi hai. Certificate Transparency logs mein entry bhi expected hoti hai.
:::

::: card
@q TLS termination load balancer pe karne ke pros aur cons?
@a Pros: certificates ek jagah manage, handshake ka CPU cost backends se hat jaata hai, LB HTTP dekh ke path-based routing, WAF, header manipulation kar sakta hai. Cons: LB ke peeche traffic plain ho jaata hai jab tak re-encrypt ya mTLS na karo, aur LB ek sensitive component ban jaata hai. Alternative TLS passthrough (L4), par tab L7 routing nahi milegi.
:::

::: card
@q "URL type karke Enter dabaya" ka 30-second answer do.
@a URL parse aur HSTS check → browser cache → DNS (browser, OS, recursive resolver, root, TLD, authoritative) → TCP handshake (ya QUIC) → TLS 1.3 handshake → HTTP request → CDN / load balancer / API gateway → app server (cache, DB) → response with headers → browser DOM/CSSOM banata hai, layout, paint → sub-resources same connection pe → connection reuse ke liye open.
:::

::: card
@q Connection pooling backend services mein kyun zaroori hai?
@a Har call pe naya TCP + TLS connection 2–3 RTT ka overhead aur CPU cost laata hai, aur high QPS pe ephemeral ports exhaust ho sakte hain. Pool (OkHttp, Apache HttpClient, Reactor Netty) connections reuse karta hai, latency kam aur throughput zyada. Same reason se DB ke liye HikariCP.
:::

::: quiz
@q Kaunsa DNS record naam ko IPv6 address se map karta hai?
@options
- A
- AAAA
- CNAME
- SRV
@answer 2
@explain AAAA IPv6 ke liye hai, A IPv4 ke liye. CNAME alias hai aur SRV service ka host + port batata hai.
:::

::: quiz
@q Root DNS server `www.example.com` ki query pe kya return karta hai?
@options
- Final IP address
- `.com` TLD servers ka referral
- example.com ke authoritative server ka IP
- NXDOMAIN
@answer 2
@explain Root sirf ye batata hai ki `.com` ke TLD servers kaun hain. TLD phir authoritative NS ka referral deta hai, aur final answer authoritative server deta hai.
:::

::: quiz
@q Kaunsa HTTP method idempotent hai par safe nahi?
@options
- GET
- POST
- PUT
- HEAD
@answer 3
@explain PUT state change karta hai (safe nahi), par same PUT baar baar bhejne se final state same rehti hai (idempotent). GET/HEAD dono safe aur idempotent hain, POST dono nahi.
:::

::: quiz
@q Tumhara rate limiter ek client ko block kar raha hai. Kaunsa status code return karoge?
@options
- 403 Forbidden
- 503 Service Unavailable
- 429 Too Many Requests
- 400 Bad Request
@answer 3
@explain 429 specifically rate limiting ke liye hai, saath mein `Retry-After` header bhejo. 503 poori service ke overload ke liye hota hai, ek client ke liye nahi.
:::

::: quiz
@q Load balancer ne request backend ko bheji, backend 60 s tak jawab nahi de paaya aur LB ne timeout kar diya. Client ko kya milega?
@options
- 500 Internal Server Error
- 502 Bad Gateway
- 503 Service Unavailable
- 504 Gateway Timeout
@answer 4
@explain Proxy/LB jab upstream ka wait karte karte timeout ho jaata hai toh 504. 502 tab jab upstream ne invalid response diya ya connection reset hua.
:::

::: quiz
@q HTTP/3 kis transport pe chalta hai?
@options
- TCP
- QUIC over UDP
- SCTP
- WebSocket
@answer 2
@explain HTTP/3 QUIC pe chalta hai jo UDP ke upar bana hai. Isse TCP ka head-of-line blocking hat jaata hai aur TLS 1.3 handshake transport ke saath merge ho jaata hai.
:::

::: quiz
@q TLS 1.3 0-RTT data sirf idempotent requests ke liye kyun allow karna chahiye?
@options
- Kyunki 0-RTT mein encryption hoti hi nahi
- Kyunki attacker early data ko replay kar sakta hai
- Kyunki 0-RTT sirf GET support karta hai
- Kyunki certificate verify nahi hota
@answer 2
@explain Early data encrypted hota hai, par attacker usko capture karke dobara bhej sakta hai. GET do baar chale toh nuksaan nahi, par `POST /pay` do baar chala toh double payment.
:::

::: quiz
@q Tumne failover ke liye A record badla (TTL 3600 tha). 20 minute baad bhi kuch users purane IP pe ja rahe hain. Sabse likely reason?
@options
- DNS update fail ho gaya
- Resolvers aur clients ne purana answer TTL tak (ya usse zyada) cache kiya hua hai
- Load balancer purana IP use kar raha hai
- NAT table outdated hai
@answer 2
@explain Purana record caches mein TTL tak (kabhi usse bhi zyada) zinda rehta hai. Isliye failover plan karte waqt TTL pehle se low rakho, aur samjho ki DNS failover seconds mein nahi hota.
:::

::: quiz
@q TLS mein asymmetric crypto mainly kis kaam aata hai?
@options
- Saara HTTP data encrypt karne mein
- Server ki identity verify karne aur shared key establish karne mein
- Data compress karne mein
- TCP handshake mein
@answer 2
@explain Asymmetric crypto slow hai, isliye sirf authentication (certificate + signature) aur key exchange (ECDHE) mein use hota hai. Bulk data fast symmetric ciphers (AES-GCM, ChaCha20) se encrypt hota hai.
:::
