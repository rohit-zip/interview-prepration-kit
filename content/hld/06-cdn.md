# CDN & edge caching

Tumhara server Mumbai region mein hai aur Flipkart jaisa app chala rahe ho. Delhi ka user khush hai, page 300 ms mein khulta hai. Phir US aur Singapore ke users aaye, aur unke liye wahi page 2–3 second leta hai. Code wahi, server wahi, problem **distance** hai. **CDN (Content Delivery Network)** isi ka jawab hai: content ki copies duniya bhar ke servers pe rakho, taaki har user ko uske paas wale server se jawab mile. [Chapter 1](#/topic/hld-01) mein humne DNS, anycast aur `Cache-Control` headers dekhe the, aur [hld-05](#/topic/hld-05) mein request path mein "CDN edge" ka box aaya tha. Is chapter mein us box ke andar jaayenge: CDN kaise kaam karta hai, cache kaise control hota hai, purani file kaise hatate hain, aur dynamic APIs, video aur private files ke saath CDN kaise use hota hai.

## CDN kyun? Distance ka hisaab

Light fiber mein roughly **2 lakh km/second** chalti hai (vacuum ki speed ka ~2/3). Mumbai se US East coast tak cable ka raasta 15,000 km se zyada hai. Sirf physics se ek taraf ~75 ms, aur routers, queues aur tedhe raaston ke baad practical **RTT (round trip) ~200 ms**.

Ab dekho ek naya HTTPS connection kitne round trips leta hai (chapter 1 ka TCP + TLS 1.3 flow):

| Step | Round trips | Mumbai user → US origin (RTT 200 ms) | Mumbai user → Mumbai edge (RTT 10 ms) |
|---|---|---|---|
| TCP handshake | 1 | 200 ms | 10 ms |
| TLS 1.3 handshake | 1 | 200 ms | 10 ms |
| HTTP request + response | 1 | 200 ms | 10 ms |
| **Pehla byte milne tak** | 3 | **~600 ms** | **~30 ms** |

Aur ek page pe 50–100 resources hote hain (JS, CSS, images, fonts). Code optimize karke 600 ms ko 30 ms nahi bana sakte, kyunki ye light ki speed ki limit hai. Sirf ek hi tareeka hai: **server ko user ke paas le jao.** CDN yahi karta hai.

CDN ke chaar fayde, interview mein ek line mein bolne laayak:

| Fayda | Matlab |
|---|---|
| **Latency** | Content user ke sheher ya paas ke PoP se aata hai, round trips chhote |
| **Origin offload** | 95–99% requests edge pe hi khatam, origin servers aur DB ko pata bhi nahi chalta |
| **Bandwidth cost** | Origin ka egress (cloud mein mehenga) kam; CDN ka per-GB rate bade volume pe aksar sasta padta hai |
| **Availability + security** | Origin thodi der down ho toh bhi cached content serve ho sakta hai; DDoS traffic edge pe hi absorb ho jaata hai |

::: interview
Interviewer poochhe "CDN kyun lagaya?", toh sirf "fast hota hai" mat bolo. Numbers ke saath bolo: "Images aur JS static hain, ye 80% bandwidth hain. CDN pe 95% hit ratio mila toh origin pe ye traffic 20 guna kam, aur international users ka first byte ~600 ms se ~30–50 ms." Yahi senior signal hai.
:::

## CDN ke andar: PoPs, edge servers aur user ka raasta

CDN provider (Akamai, Cloudflare, Amazon CloudFront, Fastly, Google Cloud CDN, Azure Front Door) duniya bhar mein **PoPs (Points of Presence)** chalata hai: bade sheheron ke data centers aur internet exchanges mein racks. Har PoP mein bahut saare **edge servers** hote hain jinke paas badi SSD/RAM cache hoti hai. Bade providers ke paas sau se zyada (kuch ke paas 300+) sheheron mein PoPs hain, India mein bhi Mumbai, Delhi, Chennai, Bengaluru, Hyderabad, Kolkata jaise sheheron mein.

**Origin** = tumhara asli server: S3 bucket, ALB ke peeche app servers, ya koi bhi HTTP server. Origin source of truth hai, edge sirf copy rakhta hai.

User nearest PoP tak kaise pahunchta hai? Do tareeke, jo chapter 1 mein dekhe the:

| | DNS-based steering | Anycast |
|---|---|---|
| Kaise | CDN ka authoritative DNS user ke resolver ki location (aur ECS hint) dekh ke nearest PoP ka IP deta hai | Saare PoPs same IP announce karte hain, BGP routing khud nearest PoP pe le jaati hai |
| Fayda | Fine-grained control: PoP overloaded hai toh DNS se traffic doosre PoP pe bhej do | DNS caching se independent, failover network level pe, DDoS traffic apne aap bahut PoPs pe bikhar jaata hai |
| Kamzori | DNS TTL aur resolver location ki galtiyan | Routing "network ke hisaab se nearest" hai, hamesha latency ke hisaab se nahi |
| Kaun (mostly) | Akamai, CloudFront | Cloudflare, Fastly |

Practically zyada tar bade CDNs dono ka mix use karte hain. Interview mein itna bolna kaafi hai: "User GeoDNS ya anycast se nearest edge pe aata hai."

```mermaid
flowchart LR
    U1[User in Delhi] --> E1["Edge PoP - Delhi"]
    U2[User in Singapore] --> E2["Edge PoP - Singapore"]
    U3[User in Virginia] --> E3["Edge PoP - Virginia"]
    E1 -->|cache miss only| O["Origin - Mumbai"]
    E2 -->|cache miss only| O
    E3 -->|cache miss only| O
```

## Pull vs push CDN

Content edge tak pahunchta kaise hai? Do models:

| | Pull (origin-pull) | Push |
|---|---|---|
| Kaise | Edge pe pehli request aayi, cache miss hua, edge ne origin se file kheechi aur TTL tak rakh li | Tum khud files CDN ki storage pe upload karte ho, pehle se |
| Setup | Bas origin ka URL do, baaki apne aap | Upload pipeline banana padta hai |
| Pehli request | Slow (miss), baaki fast | Pehli bhi fast |
| Storage | Sirf jo maanga gaya woh cache mein | Jo push kiya sab, maanga ho ya nahi |
| Kab | 95% cases: websites, APIs, images, video segments | Bahut badi files jinka launch pe spike aana hai (game patch, OS update), ya jab origin hi nahi rakhna |

Aaj default **pull** hai. "Push" ka modern roop aksar ye hota hai: files **object storage (S3)** mein daalo aur CDN us bucket ko origin banaye. Bade events se pehle (Big Billion Days ki images, naya game patch) **cache warming** karte hain: script popular URLs ko har region se ek baar request kar deti hai, taaki pehle real users ko miss na mile.

## Cache hit, miss aur cache key

```mermaid
sequenceDiagram
    participant U as User
    participant E as Edge PoP
    participant O as Origin
    U->>E: GET /img/p/42.webp
    alt Cache hit and fresh
        E-->>U: 200 from cache, Age 120
    else Cache miss or expired
        E->>O: GET /img/p/42.webp
        O-->>E: 200 + Cache-Control max-age 86400
        Note over E: Store copy for 1 day
        E-->>U: 200
    end
```

Response headers mein CDN batata hai kya hua: `X-Cache: Hit from cloudfront`, `CF-Cache-Status: HIT`, aur standard `Age: 120` header (ye copy kitne seconds purani hai). Debugging mein sabse pehle yahi dekho.

### Cache key: "same request" kaun decide karta hai

Edge har stored copy ko ek **cache key** se dhundhta hai. Default key roughly: **scheme + host + path + query string**. Do requests ki key same hai toh same copy milegi.

Yahi pe sabse zyada hit ratio barbaad hota hai:

- **Tracking params**: `/shoes?utm_source=insta` aur `/shoes?utm_source=whatsapp` alag keys ban gayi, jabki content same hai. Fix: cache key se `utm_*`, `fbclid`, `gclid` jaise params hatao.
- **Param order**: `?size=9&color=red` aur `?color=red&size=9` alag keys. Fix: CDN pe query params sort karke normalize karo.
- **Case aur trailing slash**: `/Shoes` vs `/shoes`. Fix: app ek canonical URL use kare, baaki redirect.

Ulti galti bhi hoti hai: key **zyada chhoti** kar di. Jaise `?page=2` ko key se hata diya, toh page 2 maangne wale ko page 1 mil gaya. Rule: key mein woh sab ho jo response ko badalta hai, aur kuch nahi.

### Vary header: cache key ka chupa hua hissa

Origin `Vary: Accept-Encoding` bhejta hai, matlab "is URL ki alag copies rakho, client ke `Accept-Encoding` header ke hisaab se" (gzip wali alag, brotli wali alag). Ye theek hai, CDNs isko normalize karke 2–3 variants tak rakhte hain.

Khatarnak hai `Vary: User-Agent`: hazaron alag User-Agent strings hain, toh har browser version ki alag copy, aur hit ratio zero ke paas. `Vary: Cookie` practically "cache mat karo" ke barabar hai. Device ke hisaab se alag content chahiye toh edge pe User-Agent se ek chhota sa normalized header banao (`X-Device: mobile | desktop`) aur sirf usko key mein daalo.

### Cookies cacheability todte hain

Agar har request ke saath analytics cookies jaati hain aur CDN cookies ko cache key mein daalta hai, toh har user ki alag copy: cache bekaar. Static assets ke liye cookies ko key se hata do (aur origin tak forward bhi mat karo). Badi sites static content alag cookie-less domain pe rakhti hain (`static.example.com`); Flipkart ki product images bhi main site se alag domain se aati hain.

### Hit ratio ka math

**Cache hit ratio** = edge se serve hui requests / total requests. Chhota sa farak bhi origin pe bahut bada farak hai:

| Total traffic | Hit ratio | Origin pe requests/sec |
|---|---|---|
| 1,00,000 req/s | 90% | 10,000 |
| 1,00,000 req/s | 95% | 5,000 |
| 1,00,000 req/s | 99% | 1,000 |
| 1,00,000 req/s | 99.9% | 100 |

90% se 99% sirf "9 points" lagta hai, par origin load **10 guna** kam ho gaya. Isliye CDN tuning mein miss ratio socho: 10% miss se 1% miss. Aur dhyan do: hit ratio requests mein bhi naapte hain aur **bytes** mein bhi. Video aur images mein byte hit ratio zyada matter karta hai, kyunki bill bytes ka aata hai.

Hit ratio kyun girta hai: chhoti TTL, cache key mein faltu cheezein, `Vary` ka galat use, **long tail** (bahut saare URLs jo kabhi kabhi maange jaate hain, jaise purane products ki images; edge unhe LRU se nikaal deta hai), aur bahut saare PoPs (har PoP ki apni cold cache). Aakhri do ka ilaaj neeche **tiered caching** hai.

## Caching ko control karna: headers

Origin headers se batata hai kya, kitni der aur kahan cache ho. Chapter 1 mein `max-age`, `no-cache`, `no-store`, `public` / `private` aur ETag dekhe the. CDN ke context mein zaroori directives:

| Directive | Kiske liye | Matlab |
|---|---|---|
| `public` | Saare caches | Shared cache (CDN) bhi store kar sakta hai |
| `private` | Sirf browser | CDN store **nahi** karega; user-specific data ke liye |
| `no-store` | Sab | Kahin bhi store mat karo (OTP, bank statement) |
| `max-age=N` | Browser + CDN | N seconds tak fresh |
| `s-maxage=N` | Sirf shared caches | CDN ke liye alag TTL; browser `max-age` hi dekhta hai |
| `stale-while-revalidate=N` | Dono | Expire hone ke baad N seconds tak purani copy turant do, background mein nayi lao |
| `stale-if-error=N` | Dono | Origin 5xx de ya down ho toh N seconds tak purani copy do |
| `immutable` | Browser | Ye file kabhi nahi badlegi, reload pe bhi revalidate mat karo |

Example: product listing JSON jo har user ke liye same hai:

```http
Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400
```

Matlab: browser har baar CDN se pooche (max-age 0), CDN 60 s tak fresh maane, 60 s ke baad bhi 5 minute tak purani copy turant de aur peeche se refresh kare, aur origin gir jaaye toh ek din tak purani listing dikha de. Ek line mein latency, freshness aur availability teeno.

### stale-while-revalidate: users ko wait mat karao

Normal expiry mein jo user expiry ke turant baad aata hai, wahi origin ka wait jhelta hai. `stale-while-revalidate` mein usko bhi purani copy turant milti hai aur CDN background mein refresh karta hai. User ko kabhi miss ki latency nahi dikhti, bas data ek-do refresh cycle purana ho sakta hai. Product pages, news feeds, config files ke liye perfect. Prices ya stock jahan har second matter karta hai, wahan soch ke use karo.

`stale-if-error` availability ka sasta insurance hai: origin ka deploy toot gaya ya DB down hai, phir bhi catalog pages chalte rahenge.

### CDN-Cache-Control aur Surrogate-Control

Kabhi chahiye ki CDN 1 ghanta cache kare par browser sirf 1 minute. `s-maxage` ye karta hai, par wo **saare** shared caches pe lagta hai (beech ke corporate proxies bhi). Isliye targeted headers bane:

- **`CDN-Cache-Control`** (RFC 9213, Targeted HTTP Cache Control): sirf CDNs padhte hain. `CDN-Cache-Control: max-age=3600` + `Cache-Control: max-age=60`.
- **`Surrogate-Control`**: purana, Fastly jaise CDNs ka header. CDN isko padh ke response se hata deta hai, browser tak nahi pahunchta.

Provider ke docs dekh ke inme se ek use karo. Concept same hai: **CDN ki TTL aur browser ki TTL alag control karo.** Wajah: CDN ki copy tum purge kar sakte ho, browser ki copy nahi.

### Edge pe revalidation

TTL khatam hone ka matlab ye nahi ki file phir se poori download hogi. Edge origin ko `If-None-Match: "v7"` (ETag) ke saath conditional request bhejta hai. File nahi badli toh origin sirf `304 Not Modified` bhejta hai, body nahi, aur edge apni copy ki TTL aage badha deta hai. Badi images aur videos ke liye ye bahut bandwidth bachata hai.

### Kis content ki kitni TTL?

| Content | Example | Cache-Control (typical) | Kyun |
|---|---|---|---|
| Fingerprinted static assets | `app.3f9a1c.js`, `logo.8e21.svg` | `public, max-age=31536000, immutable` | Content badla toh naam badlega, toh ek saal tak safe |
| Un-versioned images | `/img/p/42.webp` | `public, max-age=86400` + ETag | Kabhi kabhi badalti hain |
| HTML pages | `/`, `/product/42` | `public, max-age=0, s-maxage=60, stale-while-revalidate=300` | Naye asset links jaldi dikhne chahiye |
| Public API JSON | `/api/categories` | `public, s-maxage=30` | Sabke liye same, thoda stale chalega |
| User-specific API | `/api/me/orders` | `private, no-store` | Shared cache mein kabhi nahi |
| Live video manifest | `live.m3u8` | `max-age=1–2` | Har kuch second naye segments |
| Video segments | `seg_1043.ts` / `.m4s` | `public, max-age=86400` ya zyada | Ek baar bana segment kabhi nahi badalta |
| Errors | `404` | Chhota (10–60 s) negative caching | Bot har second same missing URL maare toh origin bache |

### Spring Boot angle

Controller se header bhejna:

```java nocheck
@GetMapping("/api/categories")
ResponseEntity<List<Category>> categories() {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.maxAge(Duration.ZERO)
            .cachePublic()
            .sMaxAge(Duration.ofSeconds(60))
            .staleWhileRevalidate(Duration.ofMinutes(5)))
        .eTag(catalogVersion())          // enables 304 revalidation at the edge
        .body(categoryService.all());
}
```

Static files ke liye Spring khud content-hash wale URLs bana sakta hai (`/js/app-3f9a1c....js`), aur Thymeleaf links apne aap update ho jaate hain:

```properties
spring.web.resources.chain.strategy.content.enabled=true
spring.web.resources.chain.strategy.content.paths=/**
spring.web.resources.cache.cachecontrol.max-age=365d
spring.web.resources.cache.cachecontrol.cache-public=true
```

React / Next.js jaise frontends ka build (Vite, webpack, Turbopack) by default hashed file names banata hai, toh wahan ye kaam free mein ho jaata hai.

## Invalidation: purge vs versioned URLs

"Computer science mein do hi mushkil kaam hain: cache invalidation aur naming things." CDN pe ye roz ka kaam hai. Galat price wali image ya purani JS file CDN pe padi hai, ab kya?

### Purge (invalidation)

CDN ko bolo "ye copy phenk do", agli request origin se nayi copy laayegi:

| Purge type | Example | Kab |
|---|---|---|
| URL / path | `/img/p/42.webp` | Ek file badli |
| Wildcard / prefix | `/img/p/*` | Poora folder badla |
| Tag (surrogate key) | Tag `product-42` | Ek product badla, aur us product ki 30 alag URLs (images, page, JSON) ek saath hatani hain |
| Everything | Poora cache | Emergency; uske baad origin pe bhaari load |

**Tag-based purge** sabse powerful hai: origin response ke saath header bhejta hai (Fastly mein `Surrogate-Key: product-42 category-7`, Cloudflare mein `Cache-Tag`), aur product update hone pe ek API call se us tag wali saari copies hat jaati hain. CloudFront mainly path aur wildcard se invalidate karta hai.

Purge ki limits samjho:

- **Propagation time**: kuch providers seconds se kam mein duniya bhar mein purge kar dete hain, kuch mein minutes lagte hain. "Turant" pe blind bharosa mat karo.
- **Browser cache purge nahi hota.** CDN se hata diya, par jinke browser mein `max-age=86400` wali copy hai, unhe ek din tak purani hi dikhegi. Isliye browser ki TTL chhoti, CDN ki lambi (upar `s-maxage` / `CDN-Cache-Control`).
- Bahut zyada purges = origin pe spike. Aur kuch providers purge requests pe rate limits ya per-path charges lagate hain.

### Cache busting: naam hi badal do

Better tareeka jahan possible ho: **file ka naam content se banao.** `app.js` ki jagah `app.3f9a1c.js`, jahan `3f9a1c` file ke content ka hash hai.

- Content badla → hash badla → naya URL → CDN aur browser dono ke liye ye nayi file hai. Purani copy apne aap bekaar, purge ki zaroorat hi nahi.
- Ab us URL ka content kabhi nahi badlega, toh `max-age=31536000, immutable` bindaas laga do. Hit ratio max.
- HTML (jo in files ko link karta hai) ki TTL chhoti rakho, taaki naye deploy ke baad naye links jaldi dikhein. HTML purge karna sasta hai kyunki wo chhota aur kam URLs mein hai.
- Deploy ka order: pehle naye assets upload karo, phir HTML switch karo. Purani files kuch din rehne do, taaki purane HTML wale users (khule tabs, mobile apps) ko 404 na mile.

User-uploaded content mein bhi yahi trick: profile picture update hui toh `/avatars/u42.jpg` overwrite mat karo, naya naam do (`/avatars/u42/v8.jpg`) aur user record mein URL update karo.

::: tip
Rule of thumb: **versioning default, purge emergency.** Jo cheez build ke time banti hai (JS, CSS, fonts), usko hash wala naam do. Jo runtime pe badalti hai (product page, price JSON), usko chhoti TTL + stale-while-revalidate + tag purge do.
:::

Cache invalidation ke general patterns (TTL vs event-based invalidation, write-through, cache stampede) [hld-13](#/topic/hld-13) mein aayenge. Yahan sirf CDN wala hissa hai.

## Tiered caching, origin shield aur request collapsing

Socho 300 PoPs hain aur ek naya product launch hua. Har PoP ki cache khaali hai, toh har PoP alag se origin ko maarega: ek file ke liye 300 origin requests, aur 1 lakh files ke liye 3 crore. Long-tail content ka bhi yahi haal: har PoP ke paas thoda thoda traffic, toh har PoP pe hit ratio kam.

**Tiered caching**: edge PoPs aur origin ke beech ek ya do **beech wali cache layers**. Edge pe miss hua toh wo pehle regional tier se maangta hai, aur sirf wahan bhi miss ho toh origin tak jaata hai. Ek special case **origin shield** hai: ek chuna hua PoP (origin ke paas wala region) jo origin ke saamne ek single gatekeeper ban jaata hai.

```mermaid
flowchart LR
    E1[Edge Delhi] --> R1["Regional tier - India"]
    E2[Edge Chennai] --> R1
    E3[Edge Singapore] --> R2["Regional tier - SE Asia"]
    R1 --> S["Origin shield"]
    R2 --> S
    S --> O[Origin]
```

Naam alag alag hain (CloudFront: regional edge caches + Origin Shield, Cloudflare: Tiered Cache, Fastly: shielding, Akamai: tiered distribution), concept ek: **zyada log ek hi cache share karein, toh hit ratio badhta hai aur origin tak kam requests jaati hain.** Trade-off: miss pe ek extra hop (thodi latency), aur shield ka extra charge.

### Request collapsing: hot miss pe thundering herd

IPL final ka naya highlight video segment ya sale ke time ka hero banner. TTL khatam hua aur ek hi second mein us PoP pe 10,000 requests aayi. Sab miss hain. Agar edge sabko origin bhej de, toh origin ke saamne 10,000 identical requests: **thundering herd** (ya cache stampede).

**Request collapsing (coalescing)**: edge pehli request ko origin bhejta hai aur baaki 9,999 ko **usi response ka wait** karwata hai. Response aaya, sabko wahi copy mili, origin ne sirf ek request dekhi. Fastly, CloudFront aur zyada tar CDNs ye cacheable content ke liye karte hain; NGINX mein `proxy_cache_lock on` yahi hai. Tiered caching ke saath milke ye effect aur badhta hai: 300 PoPs ki misses shield pe collapse hoke origin tak ek request.

Dhyan do: collapsing sirf cacheable responses pe kaam karta hai. Agar origin galti se `private` ya `no-store` bhej de, toh CDN collapse nahi kar sakta (har user ka alag response ho sakta hai) aur herd seedha origin pe girta hai.

## Dynamic content aur APIs ke liye CDN

"API responses toh har user ke alag hain, unke liye CDN kya karega?" Bahut kuch, bina cache kiye bhi. Isko **dynamic site acceleration** kehte hain:

1. **TLS user ke paas terminate**: handshake ke 2 round trips 10 ms wale edge tak, 200 ms wale origin tak nahi.
2. **Warm connections edge se origin tak**: edge ke paas origin ke saath pehle se khule, reused (keep-alive, HTTP/2) connections hain. User ka request naya connection banaye bina aage chala jaata hai.
3. **Better raasta**: CDN ka apna backbone ya optimized routes public internet ke random raaston se aksar tez aur kam lossy hote hain.
4. **Protocols**: user ke saath HTTP/3 (QUIC) edge pe, origin chahe HTTP/1.1 hi bole.
5. **Compression**: brotli/gzip edge pe.

Isliye bahut saari companies saara traffic, APIs samet, CDN ke through bhejti hain, aur sirf static content hi cache hota hai.

### Micro-caching

Kuch dynamic pages har user ke liye same hote hain par tezi se badalte hain: cricket ka live scorecard, "trending deals" page, flash sale ka stock counter. **1–5 second** ki TTL bhi kamaal karti hai: 10,000 req/s wala page, 1 s TTL pe har PoP se origin ko sirf ~1 req/s. User ko 1 second purana data dikhta hai, jo usually theek hai. Isko micro-caching kehte hain.

### Personalisation: sabse khatarnak galti

Shared cache mein ek user ka data cache ho gaya, toh **doosre users ko woh dikhega.** Ye hypothetical nahi hai: December 2015 mein Steam pe ek caching configuration change ke baad users ko doosre users ke account pages (naam, email, partial payment info) dikhne lage the. Aise incidents ki ek poori class hai.

Bachne ke rules:

- User-specific responses pe hamesha `Cache-Control: private, no-store`. Default "cache mat karo" rakho, aur cacheable endpoints ko explicitly opt-in karo.
- `Set-Cookie` wale response ko shared cache mein kabhi store mat hone do. Kai CDNs default mein aise responses cache nahi karte, par ye config pe depend karta hai, isliye origin headers se khud ensure karo.
- Login status ke hisaab se badalne wale pages (header mein "Hi Aman") ko cache karna hai toh personalised hissa alag API call se lao (page shell cache, user data client-side), ya edge pe cookie dekh ke logged-in users ka cache bypass karo.
- **Web cache deception** attack yaad rakho: attacker victim ko `/account/settings/x.css` jaisa link bhejta hai. CDN ka rule "`.css` cache karo" hai aur app us path pe bhi account page lauta deta hai. Victim ka page cache ho gaya, attacker usi URL se padh leta hai. Fix: caching ka decision extension se nahi, **origin ke Cache-Control** se ho, aur app unknown paths pe 404 de.

::: warn
Interview mein jab bhi "CDN pe cache karenge" bolo, saath mein bolo: "sirf public, non-personalised content; user-specific responses `private, no-store`." Ye ek line dikhati hai ki tum production incidents ke baare mein sochte ho.
:::

## Edge compute: code bhi user ke paas

Modern CDNs sirf files nahi rakhte, edge pe **tumhara code** bhi chalate hain:

| Platform | Runtime | Khaas baat |
|---|---|---|
| Cloudflare Workers | JavaScript / WebAssembly, V8 isolates | Har PoP pe, cold start bahut chhota; saath mein KV, Durable Objects, D1 jaise storage |
| CloudFront Functions | Halki JavaScript | Bahut sasta aur fast, sirf chhote request/response manipulation |
| Lambda@Edge | Node.js / Python | Zyada power (network calls, bada code), regional edge pe chalta hai, cold starts zyada |
| Fastly Compute | WebAssembly (Rust, Go, JS...) | Fast startup, Fastly ke edge pe |
| Akamai EdgeWorkers | JavaScript | Akamai ke edge pe |

**Edge pe kya achha chalta hai:**

- Redirects aur URL rewrites (`/old-sale` → `/bbd-2026`), trailing slash normalize karna.
- Cache key normalize karna, tracking params hatana, device type header banana.
- A/B testing: cookie dekh ke variant chunna, taaki dono variants cacheable rahein.
- Auth token (JWT) ka signature aur expiry check: invalid requests origin tak pahunchein hi nahi.
- Geo personalisation: country ke hisaab se currency ya language redirect.
- Security headers jodna, bot checks, simple rate limits.

**Kya edge pe nahi:**

- Heavy business logic aur DB transactions: DB toh ek region mein hai. Edge function har request pe 200 ms door DB ko call kare toh edge ka fayda khatam, ulta nuksaan.
- Strong consistency wale kaam (payment, inventory decrement).
- Lamba CPU kaam ya bade dependencies: edge runtimes mein CPU time, memory aur code size ki tight limits hoti hain.

Simple funda: edge pe woh kaam jo **request ke saath aaye data** se ho jaaye. Jisko central data chahiye, wo origin pe.

## Media: video, images aur badi files

### Video streaming

Netflix, YouTube, JioHotstar jaisi services ka zyada tar traffic video hai, aur wo CDN ke bina possible hi nahi. Modern streaming **HLS** ya **DASH** se hoti hai:

- Video ko chhote **segments** mein kaata jaata hai (typically 2–6 second ke), har segment kai qualities (240p se 4K) mein.
- Ek **manifest** file (`.m3u8` / `.mpd`) batati hai kaunse segments aur qualities hain. Player network speed dekh ke quality switch karta hai (adaptive bitrate).
- Har segment ek normal HTTP file hai, toh CDN usse kisi image ki tarah cache karta hai. VOD segments ki TTL lambi, live manifest ki 1–2 second.
- Live event (IPL final) pe crores log ek hi segment ek hi waqt maangte hain: yahan tiered caching aur request collapsing hi origin ko bachate hain.

Netflix ne apna CDN (Open Connect) banaya aur uske appliances ISPs ke network ke andar rakhe hain, taaki video ISP ke bahar jaaye hi nahi. Poora video design [YouTube / Netflix design](#/topic/hld-d08) mein hai.

### Image optimisation

Ek hi product image ko mobile pe 400px aur desktop pe 1200px chahiye, aur modern browsers AVIF/WebP samajhte hain. Har size aur format pehle se banana mushkil hai, isliye CDNs **edge pe resize aur format conversion** dete hain: `/img/p/42.jpg?w=400&fmt=auto`. Format client ke `Accept` header se chuna jaata hai, toh cache key mein normalized format zaroor ho (warna AVIF wali copy purane browser ko chali jaayegi).

### Badi files aur range requests

1 GB ka installer ya video file ek saath nahi aati. Client `Range: bytes=0-1048575` bhejta hai aur server `206 Partial Content` ke saath sirf woh hissa deta hai. Resume download aur video seeking isi se hote hain. CDNs badi files ko chunks mein cache karte hain, taaki ek chhote range ke liye poori 1 GB file origin se na kheenchni pade.

## Security at the edge

### DDoS aur WAF

CDN ka network bahut bada hai (bade providers ke paas sau Tbps se zyada capacity), aur anycast attack traffic ko sau PoPs pe baant deta hai. 2025 mein 20 Tbps se bade DDoS attacks bhi report hue, jo kisi ek company ke data center ko seconds mein gira dete. Isliye edge pe:

- **Volumetric DDoS** (L3/L4 floods) network level pe absorb.
- **WAF (Web Application Firewall)**: SQL injection, XSS jaise patterns aur known exploits ke rules.
- **Bot management** aur **rate limiting** per IP / per path ([hld-20](#/topic/hld-20)).
- **TLS** edge pe, latest versions aur certificates ka automatic management.

### Private content: signed URLs aur signed cookies

Paid course ke videos, user ke invoices, private photos: CDN pe cache bhi karna hai (fast + sasta), par sirf haqdaar user ko dena hai. Har request pe origin se pooch liya toh CDN ka fayda gaya. Solution: **signed URL**.

1. User ne app se maanga. App (origin) check karta hai ki user ne course khareeda hai.
2. App ek URL banata hai jisme **expiry time** aur ek **signature** hota hai: `path + expiry` ka HMAC, ek secret key se jo sirf app aur CDN ke paas hai.
3. CDN edge pe signature aur expiry verify karta hai, bina origin ko pooche. Sahi hai toh cached file de deta hai.
4. Link leak hua toh expiry ke baad bekaar. URL ka path badla toh signature match nahi karega.

Concept ka chhota Java version:

```java
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

// Signed URL: the edge can verify path + expiry without calling the origin
class SignedUrl {
    private final byte[] secret;

    SignedUrl(byte[] secret) {
        this.secret = secret.clone();
    }

    String sign(String path, long expiresEpochSec) {
        return path + "?exp=" + expiresEpochSec + "&sig=" + hmac(path + "|" + expiresEpochSec);
    }

    boolean verify(String path, long exp, String sig, long nowEpochSec) {
        if (nowEpochSec > exp) {
            return false;                                         // link expired
        }
        byte[] expected = hmac(path + "|" + exp).getBytes(StandardCharsets.US_ASCII);
        byte[] given = sig.getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(expected, given);            // constant-time compare
    }

    private String hmac(String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] raw = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new IllegalStateException(e);
        }
    }
}
```

Real CDNs ke apne formats hain: CloudFront signed URLs aur signed cookies (RSA key pair: private key tumhare paas, public key CloudFront pe), Akamai aur Cloudflare ke token authentication, ya edge function mein apna HMAC check. **Signed cookies** tab jab ek saath bahut saari files chahiye (ek video ke saikdon HLS segments): har segment ka URL sign karne ki jagah ek cookie jo poore `/course/42/*` path ke liye valid hai.

Do baatein dhyan rakho: signature mein **path** aur **expiry** zaroor ho (sirf expiry sign kiya toh wahi signature kisi bhi file pe chal jaayega), aur comparison constant-time ho (`MessageDigest.isEqual`), taaki timing se signature guess na ho.

Object storage ka **presigned URL** (S3 presigned URL) isi family ka hai, bas wahan verify S3 karta hai, CDN nahi.

### Origin protection

CDN lagaya, WAF lagaya, par origin ka public IP ya `origin.example.com` kisi ko pata chal gaya toh attacker CDN ko bypass karke seedha origin maarega. Origin ko sirf CDN se traffic lena chahiye:

| Tareeka | Kaise |
|---|---|
| IP allowlist | Origin ka firewall / security group sirf CDN ke published IP ranges allow kare (AWS mein CloudFront ki managed prefix list) |
| Secret header | CDN har origin request pe ek secret header jode, origin baaki reject kare; secret rotate karte raho |
| mTLS | CDN origin ko client certificate dikhaye (Cloudflare Authenticated Origin Pulls jaisa) |
| Private origin | Origin ka public IP hi na ho: outbound tunnel (Cloudflare Tunnel) ya private origin (CloudFront VPC origins) |
| Object storage | S3 bucket private, sirf CloudFront padh sake (Origin Access Control) |

### Hotlinking

Doosri website tumhari images apne pages pe `<img src="https://tumhara-cdn/...">` se dikhaye, aur bandwidth ka bill tum bharo. Fix: edge pe `Referer` check (kamzor, aasaani se fake ho jaata hai par casual hotlinking rokta hai), ya premium content ke liye signed URLs.

## Multi-CDN, cost aur kab CDN nahi

### Multi-CDN

Ek CDN ka outage ho sakta hai (aur bade CDNs ke global outages hue hain, jinse aadha internet ek saath down dikha). Bade streaming platforms aur e-commerce companies isliye **multi-CDN** chalate hain: DNS-based traffic steering real user measurements (RUM) dekh ke har region mein jo CDN us waqt tez aur healthy hai, usko traffic deta hai. Fayde: availability, har region mein best performance, aur price negotiation. Kharche: config dono jagah same rakhni padti hai (cache rules, headers, purge dono pe), signed URL formats alag, aur hit ratio do caches mein bat jaata hai.

### Cost model

| Item | Kya charge hota hai |
|---|---|
| Data transfer out (egress) | Per GB, region ke hisaab se alag (India, South America aksar US/Europe se mehenga), volume badhne pe sasta |
| Requests | Per 10,000 / per million HTTP requests |
| Extras | Origin shield, edge functions, WAF rules, purge requests, real-time logs |
| Origin → CDN | Kai clouds mein apne CDN tak transfer free ya sasta (jaise AWS origin se CloudFront) |

Pricing models bhi alag hain: kuch pay-per-GB, kuch flat plans jahan bandwidth alag se charge nahi hoti. Estimation interview mein bas itna socho: **bandwidth = requests × average object size**, aur hit ratio jitna zyada, origin egress utna kam. Numbers nikaalne ka tareeka [hld-07](#/topic/hld-07) mein.

### Kab CDN mat lagao (ya zaroori nahi)

- Saare users ek hi sheher / region mein, aur traffic chhota: internal tools, B2B app jiske 200 users ek office mein hain.
- Content har request pe unique aur latency-insensitive: bulk data exports, backend-to-backend calls.
- Strict data residency jahan content kisi specific country ke bahar cache nahi ho sakta (CDNs regional restrictions dete hain, par configure karna padta hai).
- Real-time bidirectional traffic jahan CDN WebSockets pass to karta hai par cache se kuch nahi milta (phir bhi DDoS aur TLS ke liye log CDN rakhte hain).

## Interview angle: CDN ka box kahan aur kaise

Almost har consumer design mein CDN aata hai. Teen jagah:

1. **Static assets**: JS, CSS, fonts, app icons. Hashed names + `immutable` + ek saal TTL. Ek line mein bolo aur aage badho.
2. **User-generated media**: images, videos, documents. Upload object storage (S3) mein, CDN us bucket ke aage. Private ho toh signed URLs ya signed cookies.
3. **API acceleration + edge security**: saara traffic CDN se, TLS edge pe, WAF + DDoS, aur public cacheable APIs pe chhoti TTL / micro-caching.

Common follow-ups aur short jawab:

- **"User ne profile picture badli, par purani dikh rahi hai?"** → File ko same naam se overwrite mat karo; naya versioned URL (`/avatars/u42/v8.jpg`) aur user record update. Purge sirf backup. Browser cache bhi purge nahi hota, isliye versioned URL hi sahi fix.
- **"Private files kaise serve karoge?"** → Bucket private, origin access sirf CDN ko, app authorization check karke short-expiry signed URL deta hai, CDN edge pe verify karta hai.
- **"Flash sale pe hot product page?"** → Page ka public hissa micro-cache (1–5 s) + stale-while-revalidate, request collapsing, user-specific hissa (cart, price for you) alag API se `private`.
- **"CDN down ho gaya toh?"** → Multi-CDN with DNS steering, ya fallback DNS record jo seedha origin/LB pe point kare (origin ki capacity ka plan zaroor ho).
- **"Live cricket stream crores users ko?"** → HLS segments, multi-tier CDN, request collapsing, multi-CDN, aur manifest ki chhoti TTL.

::: interview
CDN box banate hi teen numbers bolo: "Static aur media traffic ka ~90% bandwidth hai, target hit ratio 95%+, TTL: assets ek saal (hashed names), HTML 60 s with stale-while-revalidate, user data `private`." Phir agar interviewer invalidation pe poochhe toh "versioning default, tag purge emergency" bolo. Itna kaafi hai, CDN ke internals pe 10 minute mat lagao jab tak interviewer khud na le jaaye.
:::

## Quick recap

- CDN content ko users ke paas ke PoPs pe cache karta hai: latency kam (3 round trips 200 ms ke nahi, 10 ms ke), origin offload, egress cost kam, DDoS absorb.
- User nearest PoP tak DNS steering ya anycast se aata hai. Default model **pull**: miss pe edge origin se laata hai aur TTL tak rakhta hai.
- **Cache key** (host + path + query + Vary) hit ratio decide karti hai. Tracking params hatao, params sort karo, `Vary: User-Agent` / `Vary: Cookie` se bacho, static assets se cookies hatao.
- Hit ratio 90% → 99% = origin load 10 guna kam.
- Headers: `s-maxage` / `CDN-Cache-Control` se CDN aur browser ki TTL alag, `stale-while-revalidate` latency chhupata hai, `stale-if-error` origin down hone pe bachata hai, `private, no-store` user data ke liye.
- Invalidation: **hashed file names + `immutable`** default; purge (URL, wildcard, tag) emergency ke liye. Browser cache purge nahi hota.
- Tiered caching / origin shield + request collapsing = hot miss pe thundering herd nahi.
- Dynamic APIs bhi CDN se fayda lete hain (TLS edge pe, warm connections). Micro-caching hot pages ke liye. Personalised data kabhi shared cache mein nahi.
- Edge compute: redirects, auth checks, A/B, header rewrite; DB-heavy kaam nahi.
- Private content: signed URLs / cookies (path + expiry ka HMAC), origin sirf CDN se reachable.

::: card
@q CDN kya hai aur kyun use karte hain?
@a CDN duniya bhar ke PoPs (edge servers) ka network hai jo content ki copies users ke paas cache karta hai. Fayde: (1) latency, kyunki TCP + TLS + request ke round trips 200 ms door origin ki jagah 10 ms door edge tak hote hain; (2) origin offload, 95–99% requests edge pe khatam; (3) egress cost kam; (4) availability aur DDoS absorption. Static assets, media aur dynamic APIs ki acceleration, teeno ke liye.
:::

::: card
@q Pull CDN aur push CDN mein kya fark hai?
@a Pull: edge pe pehli request miss hoti hai, edge origin se file laake TTL tak cache karta hai; setup simple, sirf maangi gayi files store hoti hain, pehli request slow. Push: tum files pehle se CDN storage pe upload karte ho; pehli request bhi fast, par upload pipeline aur storage manage karna padta hai. Aaj default pull hai, aksar S3 ko origin bana ke. Bade launches se pehle cache warming karte hain.
:::

::: card
@q Cache key kya hai aur hit ratio kaise barbaad hota hai?
@a Cache key se edge decide karta hai ki do requests "same" hain: default scheme + host + path + query, plus `Vary` headers. Hit ratio girta hai jab key mein faltu cheezein hon: `utm_*` jaise tracking params, alag param order, cookies, `Vary: User-Agent`. Fix: params normalize aur sort karo, tracking params hatao, static assets se cookies hatao, device ke liye normalized header. Par jo cheez response badalti hai (`page=2`) wo key mein rehni chahiye.
:::

::: card
@q `Vary` header CDN caching ko kaise affect karta hai?
@a `Vary: X` matlab header X ki har value ke liye alag copy. `Vary: Accept-Encoding` theek hai (2–3 variants, CDNs normalize karte hain). `Vary: User-Agent` hazaron variants banata hai aur hit ratio maar deta hai; `Vary: Cookie` practically caching band. Device-specific content chahiye toh edge pe User-Agent se `mobile | desktop` jaisa normalized header banao aur sirf usko key mein lo.
:::

::: card
@q Hit ratio 90% se 99% karne ka kya matlab hai origin ke liye?
@a Origin ko sirf misses dikhte hain. 1 lakh req/s pe 90% hit = 10,000 req/s origin pe, 99% hit = 1,000 req/s, yaani 10 guna kam load. Isliye miss ratio socho (10% → 1%). Media mein byte hit ratio bhi dekho kyunki bill bytes ka aata hai.
:::

::: card
@q `max-age`, `s-maxage` aur `private` CDN ke context mein kya karte hain?
@a `max-age` browser aur CDN dono ke liye freshness. `s-maxage` sirf shared caches (CDN, proxies) ke liye aur unke liye `max-age` ko override karta hai, toh CDN 1 ghanta aur browser 1 minute rakh sakta hai. `private` matlab sirf browser store kare, CDN nahi; user-specific data ke liye, aur sensitive ho toh `no-store`. Sirf CDNs ke liye targeted header `CDN-Cache-Control` (RFC 9213) bhi hai.
:::

::: card
@q `stale-while-revalidate` aur `stale-if-error` kya karte hain?
@a `stale-while-revalidate=N`: TTL khatam hone ke baad N seconds tak purani copy turant serve karo aur background mein origin se nayi lao, toh kisi user ko miss ki latency nahi dikhti. `stale-if-error=N`: origin 5xx de ya down ho toh N seconds tak purani copy serve karo. Pehla latency chhupata hai, doosra availability deta hai. Product pages, feeds, catalogs ke liye badhiya; jahan har second ka fresh data zaroori ho wahan soch ke.
:::

::: card
@q CDN pe purani file kaise hataoge? Purge vs cache busting.
@a Purge: CDN ko URL, wildcard ya tag (surrogate key) se copy phenkne ko bolo; propagation mein seconds se minutes, browser cache pe asar nahi, aur bade purge se origin spike. Cache busting: file ka naam content hash se banao (`app.3f9a1c.js`); content badla toh URL badla, purani copy apne aap bekaar, aur `max-age=1 year, immutable` safe. HTML ki TTL chhoti rakho taaki naye links jaldi dikhein. Rule: versioning default, purge emergency.
:::

::: card
@q Tag-based purge (surrogate keys) kya hai?
@a Origin har response ke saath tags bhejta hai, jaise `Surrogate-Key: product-42 category-7` (Fastly) ya `Cache-Tag` (Cloudflare). Product 42 update hua toh ek API call se us tag wali saari cached URLs (images, page, JSON) ek saath purge ho jaati hain, bina URLs yaad rakhe. Dynamic content jo kai URLs pe dikhta hai, uske liye sabse saaf invalidation.
:::

::: card
@q Origin shield / tiered caching kya hai aur kyun?
@a Edge PoPs aur origin ke beech ek ya do cache layers (regional tier, aur origin ke saamne ek shield PoP). Edge miss pe pehle tier se maangta hai, wahan bhi miss ho tabhi origin. Fayda: sau PoPs ke misses ek jagah collapse hote hain, long-tail content ka hit ratio badhta hai, origin load bahut kam. Trade-off: miss pe ek extra hop aur extra charge.
:::

::: card
@q Request collapsing kya hai?
@a Hot object ki TTL khatam hui aur ek saath hazaron requests aayi (thundering herd). Edge sirf pehli request origin ko bhejta hai aur baaki ko usi response ka wait karwata hai; response aate hi sabko wahi copy. Origin ko ek request dikhti hai. Tiered caching ke saath milke sau PoPs ke misses bhi ek request ban jaate hain. Sirf cacheable responses pe kaam karta hai; `private` response collapse nahi ho sakta.
:::

::: card
@q Uncacheable dynamic APIs ke liye CDN kya fayda deta hai?
@a Dynamic site acceleration: TLS handshake user ke paas edge pe (round trips chhote), edge se origin tak pehle se khule warm keep-alive / HTTP/2 connections, CDN ka optimized backbone, user ke saath HTTP/3, compression, aur WAF + DDoS protection. Hot pages jo sabke liye same hain unpe micro-caching (1–5 s TTL) se origin load bahut gir jaata hai.
:::

::: card
@q Personalised content ko CDN pe cache karne ka risk kya hai? Kaise bachoge?
@a Shared cache mein ek user ka response cache hua toh doosron ko dikhega; Steam ka December 2015 incident isi class ka tha. Bachaav: user-specific responses pe `private, no-store`, `Set-Cookie` wale responses kabhi shared cache mein nahi, default no-cache aur cacheable endpoints explicitly opt-in, personalised hissa alag API se. Web cache deception se bachne ke liye caching decision file extension se nahi, origin ke Cache-Control se ho.
:::

::: card
@q Edge compute pe kya chalana chahiye aur kya nahi?
@a Achha: redirects, URL rewrites, cache key normalization, A/B variant selection, JWT signature/expiry check, geo-based redirects, security headers, bot checks. Bura: heavy business logic, DB transactions, strong consistency wale kaam (payment, inventory), lamba CPU, kyunki DB ek region mein hai aur har call 100–200 ms door hogi, aur edge runtimes ki CPU/memory limits tight hain. Funda: jo request ke apne data se ho jaaye, wo edge pe.
:::

::: card
@q Video streaming mein CDN ka role kya hai?
@a Video HLS/DASH mein 2–6 second ke segments mein kai qualities mein kaata jaata hai, aur manifest (`.m3u8` / `.mpd`) batata hai kya available hai. Har segment normal HTTP file hai, toh CDN cache karta hai: segments ki TTL lambi, live manifest ki 1–2 s. Player network ke hisaab se quality badalta hai. Live events pe crores users same segment maangte hain, isliye tiered caching, request collapsing aur multi-CDN zaroori.
:::

::: card
@q Private files (paid videos, invoices) CDN se kaise serve karoge?
@a Bucket private aur sirf CDN padh sake (Origin Access Control). App user ka authorization check karke short-expiry signed URL deta hai: `path + expiry` ka HMAC (ya CloudFront mein RSA signature). CDN edge pe signature aur expiry verify karke cached file deta hai, origin ko pooche bina. Bahut saari files (HLS segments) ke liye signed cookie jo poore path prefix pe valid ho. Signature mein path aur expiry dono, aur constant-time comparison.
:::

::: card
@q Origin ko CDN bypass se kaise bachaoge?
@a Origin sirf CDN ka traffic le: firewall mein sirf CDN ke IP ranges (AWS mein CloudFront managed prefix list), CDN ka secret header check, CDN se origin tak mTLS (authenticated origin pulls), ya origin ka public IP hi na ho (tunnel / private VPC origin). S3 bucket private, sirf CDN ko access. Warna attacker origin ka IP dhoond ke WAF aur DDoS protection bypass kar dega.
:::

::: card
@q Multi-CDN kab aur kyun? Kya dikkatein hain?
@a Jab ek CDN ka outage business ke liye bardasht nahi (bade streaming aur e-commerce platforms) ya alag regions mein alag CDN behtar hain. DNS-based steering real user measurements dekh ke traffic baantta hai. Fayde: availability, har region mein best performance, price negotiation. Dikkatein: cache rules, headers aur purges dono pe same rakhne padte hain, signed URL formats alag, hit ratio do caches mein bat jaata hai.
:::

::: card
@q User ne profile picture update ki, par purani dikh rahi hai. Kya karoge?
@a Root cause: same URL pe file overwrite hui aur purani copy CDN aur browser caches mein TTL tak zinda hai. Sahi fix: har upload ko naya versioned URL do (`/avatars/u42/v8.jpg`), user record mein URL update karo; purani file kuch din rehne do. CDN purge sirf emergency backup hai, aur browser cache purge hota hi nahi.
:::

::: quiz
@q Mumbai ka user US origin se (RTT ~200 ms) naya HTTPS connection bana ke ek file maangta hai (TCP + TLS 1.3 + request). Pehla byte milne mein roughly kitna time?
@options
- ~200 ms
- ~400 ms
- ~600 ms
- ~2 s
@answer 3
@explain TCP handshake 1 RTT, TLS 1.3 handshake 1 RTT, request-response 1 RTT: 3 × 200 ms ≈ 600 ms. Mumbai edge (RTT ~10 ms) se yahi ~30 ms. Isliye CDN latency ka sabse seedha ilaaj hai.
:::

::: quiz
@q CDN ka hit ratio 90% se 99% ho gaya. Origin pe requests pe kya asar?
@options
- 9% kam
- Roughly aadhe
- 10 guna kam
- Koi farak nahi
@answer 3
@explain Origin ko sirf misses dikhte hain: 10% se 1%, yaani 10 guna kam. Isliye hit ratio ke chhote sudhaar bhi origin pe bahut bada farak laate hain.
:::

::: quiz
@q Kaunsa header CDN ka hit ratio sabse zyada barbaad karega?
@options
- `Vary: Accept-Encoding`
- `Vary: User-Agent`
- `Cache-Control: public, max-age=3600`
- `ETag: "v7"`
@answer 2
@explain User-Agent ki hazaron alag values hain, har ek ki alag copy banegi. `Vary: Accept-Encoding` ke sirf 2–3 normalized variants hote hain. ETag revalidation mein madad karta hai, hit ratio nahi girata.
:::

::: quiz
@q Tum chahte ho ki CDN response ko 1 ghanta cache kare par browser sirf 60 seconds. Kaunsa header sahi hai?
@options
- `Cache-Control: max-age=3600`
- `Cache-Control: private, max-age=3600`
- `Cache-Control: max-age=60, s-maxage=3600`
- `Cache-Control: no-cache, max-age=3600`
@answer 3
@explain `s-maxage` sirf shared caches (CDN) pe lagta hai aur unke liye `max-age` ko override karta hai; browser `max-age=60` follow karega. `private` CDN caching hi band kar deta. Sirf CDNs ko target karne ke liye `CDN-Cache-Control` bhi use hota hai.
:::

::: quiz
@q Deploy ke baad users ko purani JS file mil rahi hai. Long-term sabse achha fix kya hai?
@options
- Har deploy pe poora CDN cache purge karna
- JS ki TTL 10 seconds kar dena
- File names mein content hash (`app.3f9a1c.js`) + lambi TTL + `immutable`, aur HTML ki chhoti TTL
- CDN hata dena
@answer 3
@explain Content badla toh naam badla, toh CDN aur browser dono ke liye nayi file hai, purge ki zaroorat nahi, aur purani files ke liye lambi TTL safe hai. Poora purge origin pe spike laata hai aur browser cache ko chhuta bhi nahi.
:::

::: quiz
@q IPL final ke dauraan ek naye video segment pe ek PoP mein ek second mein 10,000 requests aayi, sab cache miss. Kaunsa feature origin ko 10,000 identical requests se bachata hai?
@options
- Request collapsing (coalescing)
- Anycast routing
- `Vary` header
- Signed URLs
@answer 1
@explain Edge pehli request origin ko bhejta hai aur baaki ko usi response ka wait karwata hai. Tiered caching / origin shield ke saath sau PoPs ke misses bhi ek origin request mein collapse ho jaate hain.
:::

::: quiz
@q `/api/me/orders` (logged-in user ke orders) ke liye sahi Cache-Control kya hai?
@options
- `public, s-maxage=60`
- `public, max-age=31536000, immutable`
- `private, no-store`
- Koi header nahi, CDN khud samajh lega
@answer 3
@explain User-specific data shared cache mein kabhi nahi jaana chahiye, warna ek user ka data doosre ko dikh sakta hai. Default pe bharosa mat karo; explicitly `private, no-store` bhejo.
:::

::: quiz
@q Signed URL ke signature mein kya zaroor include hona chahiye?
@options
- Sirf expiry time
- Sirf user ka email
- File ka path aur expiry time
- CDN ka IP address
@answer 3
@explain Sirf expiry sign kiya toh wahi signature kisi bhi file ke saath chal jaayega. Path + expiry sign karne se link sirf us file ke liye aur sirf us time tak valid rehta hai. Verify constant-time comparison se karo.
:::

::: quiz
@q Edge function mein kaunsa kaam rakhna sabse kam sensible hai?
@options
- Purane URLs ka redirect
- JWT ka signature aur expiry check
- Order place karte waqt inventory decrement ka DB transaction
- Cache key se tracking params hatana
@answer 3
@explain DB ek region mein hai, toh edge se transaction har call pe door ka round trip aur consistency ki dikkat laata hai. Redirects, token checks aur key normalization request ke apne data se ho jaate hain, wo edge ke liye perfect hain.
:::

::: quiz
@q CDN aur WAF lagane ke baad bhi attacker seedha origin pe DDoS kar raha hai. Sabse likely wajah aur fix?
@options
- CDN ka hit ratio kam hai; TTL badhao
- Origin publicly reachable hai; origin ko sirf CDN se traffic lene do (IP allowlist, secret header, mTLS ya private origin)
- Anycast kaam nahi kar raha; GeoDNS lagao
- HTTP/3 band karo
@answer 2
@explain Origin ka IP ya hostname leak hua toh attacker CDN ko bypass kar deta hai. Origin protection se sirf CDN ka traffic allow karo, ya origin ka public IP hi hata do.
:::
