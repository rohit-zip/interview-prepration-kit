# The HLD interview framework

Pichle 25 chapters mein tumne building blocks seekhe: load balancers, caches, sharding, replication, queues, consistency, rate limiting, observability, geo aur search indexes. Ab sawaal ye hai ki **45 minute ke interview mein, ek khaali whiteboard ke saamne, "Design WhatsApp" sun ke in blocks ko kaise jodna hai**, aur aise jodna hai ki interviewer ko dikhe tum ek engineer ho jo ambiguity mein bhi system bana sakta hai.

Bahut se strong engineers HLD round isliye fail karte hain ki unke paas knowledge hai par **structure** nahi: 20 minute requirements mein kho gaye, ya seedha Kafka aur Cassandra ke boxes banane lage bina ye jaane ki kitne users hain, ya ek deep dive mein itna ghuse ki high-level design kabhi poora hi nahi hua. Ye chapter ek **repeatable framework** deta hai: kya kab karna hai, kitna time, kya bolna hai, aur L4 (SDE-2) vs L5 (senior) mein kya fark dikhna chahiye. End mein ek poora mini walkthrough (Pastebin), mocks ke baad ka self-review checklist, aur aage aane wale 30 design problems ([hld-d01](#/topic/hld-d01) se [hld-d30](#/topic/hld-d30)) ka map.

## Interviewer asal mein kya dekh raha hai

HLD round mein koi "sahi answer" nahi hota. WhatsApp ka asli architecture bata doge toh bhi fail ho sakte ho, aur ek simple design ke saath pass. Interviewer kuch **signals** collect kar raha hai. Companies ke rubrics alag shabdon mein hote hain, par roughly yahi:

| Signal | Matlab | Kaise dikhta hai |
|---|---|---|
| **Problem navigation** | Vague problem ko scope karna | Sahi clarifying questions, functional + non-functional requirements likhna, scope cut karna |
| **Solution design** | Kaam karne wala, sensible architecture | Simple design pehle, phir evolve; har box ka reason |
| **Technical depth** | Building blocks ki asli samajh | Deep dives mein internals: "cache-aside mein race kaise hoti hai", "Kafka partition ordering" |
| **Trade-offs** | Har choice ki keemat pata hona | "X chuna kyunki..., cost ye hai..., agar Y requirement hoti toh Z" |
| **Communication** | Interviewer ko saath le ke chalna | Soch ke bolna, checkpoints, diagram saaf, hints pakadna |
| **Operational maturity** | Production mein kya tootega | Failure modes, monitoring, deploys, data migration |

Sabse important insight: **interviewer tumhare saath ek collaborative design session simulate kar raha hai.** Woh dekh raha hai ki tumhare saath kaam karna kaisa hoga. Isliye monologue nahi, discussion.

## Framework: 7 steps

```mermaid
flowchart LR
    R["1. Requirements"] --> E["2. Estimates"]
    E --> A["3. API"]
    A --> D["4. Data model"]
    D --> H["5. High-level design"]
    H --> DD["6. Deep dives"]
    DD --> W["7. Wrap-up"]
```

### Time budget

| Step | 45 min round | 60 min round | Output on the board |
|---|---|---|---|
| Intro / problem statement | 1–2 min | 2–3 min | — |
| 1. Requirements | 4–5 min | 5–7 min | Functional list (3–5), non-functional list, out of scope |
| 2. Estimates | 2–4 min | 3–5 min | QPS (avg, peak), storage, bandwidth, 1–2 conclusions |
| 3. API | 3–4 min | 4–5 min | 3–5 endpoints with request/response |
| 4. Data model | 3–4 min | 4–5 min | Main entities, keys, DB choice |
| 5. High-level design | 8–10 min | 10–12 min | Boxes + arrows, ek request ka walkthrough |
| 6. Deep dives | 12–15 min | 15–20 min | 2–3 hardest parts, detail + trade-offs |
| 7. Wrap-up | 2–3 min | 3–5 min | Bottlenecks, failures, monitoring, next steps |

Ye budget rigid nahi hai; kuch interviewers estimates skip karwate hain, kuch API ko 1 minute mein nipta dete hain, kuch pehle 15 minute baad hi kisi deep dive pe le jaate hain. **Interviewer ki lead follow karo.** Par default plan ho toh time kabhi haath se nahi nikalta. Ek ghadi saamne rakho: 15 minute pe high-level design shuru ho jaana chahiye (45-min round mein).

::: tip
Order thoda flexible hai. Kai log data model ko high-level design ke baad rakhte hain, ya API aur data model ko ek saath. Important ye hai ki deep dives se pehle ek **poora end-to-end working design** board pe ho. Adhoora design + ek bahut deep cache discussion = weak signal.
:::

## Step 1: Requirements

Sabse zyada log yahin galti karte hain: ya toh skip (seedha design), ya 15 minute ki interrogation. Target: **4–5 minute, aur end mein board pe ek clear list.**

### Functional requirements

System **kya karega**. 3–5 core features, user ke verbs mein:

- "User text paste karke ek short link bana sake."
- "Link khol ke paste padh sake."
- "Paste optional expiry ke saath."

Phir explicitly **out of scope** bolo: "User accounts, edit, analytics abhi scope se bahar rakh raha hoon, time bacha toh baat karenge." Scope cut karna weakness nahi, senior signal hai.

### Non-functional requirements

System **kaisa** hoga. Yahi design ko drive karte hain:

| Dimension | Poochho / assume karo |
|---|---|
| Scale | DAU kitne? Writes/day? Read:write ratio? |
| Latency | User-facing path ka target (p99 < 200 ms?) |
| Availability | 99.9% ya 99.99%? Kaunsa path zyada critical (read ya write)? |
| Consistency | Strong chahiye (payments, booking) ya eventual chalega (feed, likes)? ([hld-14](#/topic/hld-14)) |
| Durability | Data kho sakta hai? (Messages: nahi. Typing indicator: haan.) |
| Geography | Ek region ya global users? |
| Security / abuse | Auth, rate limits, privacy (private pastes guessable na hon) |

### Clarifying-question checklist

Har problem pe ye mental checklist chalao (sab mat poochho, jo design badle wahi):

1. **Users kaun hain aur kitne?** (consumer app, internal tool, B2B API)
2. **Core use case kya hai?** Agar 3 features hi bana sakte, toh kaunse?
3. **Read-heavy ya write-heavy?** Ratio?
4. **Data ka size aur lifetime?** (Kitna bada object, kitne din rakhna?)
5. **Latency aur freshness?** (Real-time chahiye ya few seconds stale chalega?)
6. **Consistency kahan zaroori hai?** (Paise, inventory, seats.)
7. **Peak patterns?** (Flash sale, IPL final, New Year midnight.)
8. **Existing constraints?** (Cloud provider, existing DB, team skills; aksar interviewer bolega "jo chaho".)

Agar interviewer bole "tum hi assume karo", toh confident assumptions bolo aur likho: "Main 10 crore DAU assume kar raha hoon, read:write 100:1." Numbers galat hon toh interviewer correct kar dega; tumhara process dikhna chahiye.

## Step 2: Estimates

[hld-07](#/topic/hld-07) ka poora toolkit yahan lagta hai. Sirf woh numbers nikaalo jo **decision badalte hain**, aur har number ke baad "isliye..." bolo:

- **Write QPS aur peak**: "~12 writes/s, peak ~35. Ek Postgres primary aaram se. Sharding ki zaroorat writes ki wajah se nahi."
- **Read QPS**: "~350 peak. Cache + CDN se trivial."
- **Storage**: "5 saal mein ~18 TB content. Isliye content S3 mein, DB mein sirf metadata."
- **Bandwidth / memory**: jahan relevant ho (video, cache sizing).

Interviewer bole "skip estimates" toh ek line mein assumptions bolo aur aage badho. Kabhi kabhi estimate deep dive ke beech mein zyada natural hota hai ("is cache mein kitna data aayega?").

## Step 3: API

3–5 endpoints, **resource-oriented REST** default ([hld-02](#/topic/hld-02)). Real-time ho toh WebSocket / SSE ([hld-03](#/topic/hld-03)), internal service-to-service mein gRPC ka mention.

```text
POST /v1/pastes                 body: {content, expires_in, visibility}   -> 201 {key, url}
     header Idempotency-Key: <uuid>   (client retry won't create duplicates)
GET  /v1/pastes/{key}           -> 200 {content, created_at, expires_at} | 404 | 410 (expired)
DELETE /v1/pastes/{key}         (owner only; out of scope for v1)
```

Dikhane layak details (ek line each): **pagination** (cursor-based, offset nahi) list endpoints pe, **idempotency keys** write endpoints pe ([hld-17](#/topic/hld-17)), **auth** (token / API key), **rate limits** ([hld-20](#/topic/hld-20)), aur sahi status codes. Poora OpenAPI spec nahi likhna; signatures kaafi hain.

## Step 4: Data model

Main entities, unke keys, aur **access patterns** se DB choice ([hld-08](#/topic/hld-08)):

- Kaunse queries sabse frequent hain? (by key lookup, by user + time range, by location...)
- Relationships aur transactions chahiye? → SQL.
- Bahut high write throughput, simple key access, flexible schema? → KV / wide-column (DynamoDB, Cassandra).
- Bade blobs (images, videos, pastes) → **object storage (S3)**, DB mein sirf pointer.
- Search → inverted index ([hld-25](#/topic/hld-25)), geo → geo index ([hld-24](#/topic/hld-24)), counters/leaderboards → Redis.

**Partition key** abhi hi bol do agar scale bada hai: "pastes ka partition key `paste_key` hai, uniform distribution" ([hld-11](#/topic/hld-11)). Senior candidates data model ko hot partitions aur query patterns ke saath sochte hain.

## Step 5: High-level design

Ab boxes. Rules:

1. **Simplest working design pehle.** Client → LB → stateless service → DB. Phir requirements ke hisaab se add karo: cache, queue, CDN, object store. Har box ke saath ek reason.
2. **Ek request ka walkthrough** karo, dono main paths pe (write aur read): "User POST karta hai, LB se API service, key generator se key, content S3 mein, metadata DB mein, URL return." Ye prove karta hai ki design asal mein kaam karta hai.
3. **Data flow arrows** clear hon: kaun kisko call karta hai, sync ya async (queue).
4. Board saaf rakho: left se right ya top se bottom flow, boxes ke naam specific ("Paste API", "Key service"), generic "Server" nahi.

Is step ke end mein interviewer se **checkpoint**: "Ye end-to-end flow hai. Kya aap chahenge main kisi specific part pe deep jaaun, ya main apni taraf se key generation aur hot pastes pe jaaun?"

## Step 6: Deep dives

Yahi woh jagah hai jahan level decide hota hai. 2–3 topics chuno jo **is problem ke sabse mushkil hisse** hain, generic nahi. Har problem ka "crux" alag hai:

| Problem | Crux (deep dive ke candidates) |
|---|---|
| URL shortener / Pastebin | Unique key generation, read caching, expiry cleanup |
| Chat | Connection management, message ordering aur delivery guarantees, group fan-out, offline sync |
| News feed | Fan-out on write vs read, celebrity problem, ranking |
| Ticket booking | Seat holds aur double-booking prevention, concurrency, payment timeout |
| Uber | Location updates at scale, geo index, matching |
| Payments | Idempotency, ledger, exactly-once effects, reconciliation |

Deep dive ka structure: **problem → options (2–3) → trade-offs → choice → kaise tootega aur uska fix.** Example: "Key generation ke teen options: random + collision check, content hash, ya counter ranges. Counter ranges chunta hoon kyunki collision-free aur fast, cost: keys predictable, toh private pastes ke liye counter ko bijective shuffle karunga..."

Interviewer deep dive khud choose kare toh woh hi karo, chahe tumhara plan kuch aur tha. Aksar wahi unka evaluation point hai.

## Step 7: Wrap-up

Aakhri 2–3 minute, chahe interviewer na maange:

- **Bottlenecks aur single points of failure**: "Key service single point hai, isliye ranges pre-allocated aur multiple instances."
- **Failure scenarios**: region down, cache down, DB failover pe kya hoga.
- **Observability**: SLOs aur key metrics ([hld-22](#/topic/hld-22)).
- **Future work**: "Analytics, custom aliases, multi-region active-active."

Ye "operational maturity" signal hai jo L5 candidates naturally dete hain.

## Conversation ko drive kaise karein

- **Soch ko zor se bolo.** Interviewer tumhara dimaag nahi padh sakta. Chup chaap 2 minute sochna = dead air. "Main do options soch raha hoon: A aur B. A mein..." ye bolte hue socho.
- **Checkpoints lo** har step ke baad: "Requirements theek lag rahe hain? Main estimates pe jaun?" Isse interviewer ko steer karne ka mauka milta hai aur tum galat direction mein 10 minute nahi jaate.
- **Hints pakdo.** "Hmm, aur agar ek user ke 5 crore followers hon?" ye random sawaal nahi, hint hai ki celebrity problem pe jaao. "Interesting, kya aap single DB se khush hain?" = woh scale problem dekh rahe hain.
- **Atak gaye toh structure pe wapas aao.** "Main requirements dobara dekhta hoon... latency 200 ms chahiye, toh ye synchronous path chhota hona chahiye." Ya interviewer se seedha: "Main X aur Y mein confuse hoon, ye trade-off dikh raha hai; aap kis direction mein zyada interested hain?"
- **Galti maano aur fix karo.** "Actually, maine pehle cache ko write-through bola tha, par write volume zyada hai toh cache-aside better hai." Ye negative nahi, positive signal hai.
- **Buzzwords nahi, reasons.** "Kafka lagaunga" ke saath "kyunki notification sending ko request path se alag karna hai aur retries chahiye" zaroori hai.

## L4 vs L5: SDE-2 aur senior mein fark

Same problem, alag expectations. SDE-2 (L4) ke liye bar: ek **sahi, kaam karne wala design** jo scale requirements meet kare, building blocks ki achhi samajh, aur kuch deep dives. Senior (L5) ke liye: wahi, plus **khud drive karna, gehre trade-offs, aur production ki samajh**.

| Area | L4 / SDE-2 | L5 / Senior |
|---|---|---|
| Driving | Interviewer ke hints ke saath framework follow karta hai | Khud drive karta hai; interviewer zyada tar sunta hai |
| Requirements | Functional + basic non-functional | Non-functional ko design decisions se jodta hai; scope sharply cut karta hai |
| Design | Standard components sahi jagah | Simple se shuru, requirement-driven evolution; alternatives compare karta hai |
| Depth | 1–2 deep dives theek-thaak | 2–3 deep dives internals tak (race conditions, partitioning, consistency) |
| Trade-offs | Jab poochha jaaye tab | Har decision ke saath khud se, numbers ke saath |
| Failures | Basic (replicas, retries) | Failure modes, degraded modes, blast radius, idempotency, backpressure |
| Operations | Kabhi kabhi | Monitoring, SLOs, deploys, migrations, cost |

Tumhara target SDE-2 hai, par L5 ki chhoti cheezein (wrap-up mein failure modes, SLOs, cost) bonus points dete hain aur L5 offer ka chance banate hain. Senior expectations ka sabse simple summary: **"woh mujhe bata raha tha, main use nahi."**

## Common anti-patterns

| Anti-pattern | Kyun bura | Fix |
|---|---|---|
| Requirements skip, seedha boxes | Galat problem solve kar rahe ho | 4–5 min requirements, hamesha |
| Buzzword bingo: "Kafka + Cassandra + K8s + microservices" | Bina reason ke complexity | Har box ka "kyunki"; simple se shuru |
| Ek deep dive mein 25 minute | High-level design adhoora | Time check; pehle end-to-end |
| Estimates ka 10 minute ka math | Time waste, decision nahi badla | Round numbers, sirf decision-changing numbers |
| Monologue, koi checkpoint nahi | Interviewer ki direction miss | Har step ke baad 1 line checkpoint |
| "Ye toh scale ho jaayega" bina kaise | Hand-waving | Exact mechanism: sharding key, replicas, cache |
| Sirf happy path | Production mein sab tootta hai | Failure modes aur retries/idempotency |
| Over-engineering for 1,000 users | Judgement ki kami | Scale ke hisaab se design; "abhi ek Postgres kaafi hai" bolna theek hai |
| Interviewer ki suggestion se ladna | Collaboration signal kharab | Pehle consider karo, trade-off bolo, phir decide |
| Exact technology trivia pe atakna | Concepts matter karte hain | "Koi bhi Kafka-jaisa durable log" bhi chalega |

## "Agar traffic 10x ho jaaye toh?"

Ye follow-up almost har interview mein aata hai. Panic nahi, ek systematic playbook:

1. **Bottleneck dhoondho, guess mat karo.** "10x pe pehle kya tootega?" Estimates dobara: 350 → 3,500 read QPS; 12 → 120 write QPS. Har tier ko dekho: app servers, cache, DB reads, DB writes, storage, network.
2. **Stateless tier**: horizontal scale, autoscaling ([hld-04](#/topic/hld-04)). Sabse aasaan.
3. **Reads**: cache hit ratio badhao, CDN, read replicas ([hld-10](#/topic/hld-10), [hld-13](#/topic/hld-13)).
4. **Writes**: batching, queue se async (write buffer, [hld-18](#/topic/hld-18)), phir sharding ([hld-11](#/topic/hld-11)); LSM-based store agar write-heavy ([hld-09](#/topic/hld-09)).
5. **Hot spots**: hot keys / partitions (celebrity, viral paste): L1 cache, key splitting, request coalescing.
6. **Spiky traffic**: queues se smoothing, rate limiting, load shedding, graceful degradation ([hld-20](#/topic/hld-20), [hld-21](#/topic/hld-21)).
7. **Geography**: multi-region, data locality, read-local / write-home.

Ek baat zaroor bolo: **"10x ke liye abhi over-engineer nahi karunga, par design mein seams hain"**: stateless services, partition key pehle se chuna hua, async boundaries. Sahi answer aksar "ye 3 cheezein badlengi" hota hai, poora redesign nahi. Aur **100x** pe honestly bolo ki architecture ke kuch hisse dobara sochne padenge.

## Trade-off phrases: bolne ka tareeka

Trade-offs bolne ke liye kuch ready templates. Inhe ratna nahi hai, par in patterns mein sochna hai:

- "**Main X chun raha hoon kyunki** humara workload read-heavy hai (100:1); **cost ye hai ki** writes pe cache invalidation sochna padega."
- "**Ye depend karta hai** ki consistency kitni zaroori hai. Likes ke liye eventual chalega, toh Redis counter + async flush. Payments ke liye nahi, wahan DB transaction."
- "**Abhi ke scale pe** ek Postgres primary kaafi hai (~100 writes/s). **Agar** writes 10K/s ho jaayein, **tab** user_id se shard karenge."
- "**Do options hain**: fan-out on write (fast reads, mehenge writes, celebrity problem) aur fan-out on read (sasta write, slow read). **Hybrid**: normal users ke liye write, celebrities ke liye read."
- "**Main ye consciously accept kar raha hoon ki** search index 1–2 second purana ho sakta hai, kyunki product search ke liye ye theek hai."
- "**Failure mein** ye component gir jaaye toh users ko ye dikhega... **isliye** ..."
- "**Simplicity ke liye** abhi managed service (SQS / DynamoDB) lunga; operational cost kam."

Har trade-off ke teen hisse: **choice, reason (requirement se juda), cost**. Jab ye teeno ek sentence mein aate hain, interviewer ko senior engineer dikhta hai.

## Worked mini-walkthrough: Pastebin

Ab framework ko ek chhote problem pe chalate hain, jaise 45 minute ke round mein bolte. (Poora URL shortener design [hld-d01](#/topic/hld-d01) mein hai; Pastebin uska cousin hai.)

### 1. Requirements (~4 min)

**Functional**: (1) text paste karke unique short link banao; (2) link se paste padho; (3) optional expiry (1 hour / 1 day / never); (4) visibility: public ya unlisted (sirf link wala padh sake).
**Out of scope**: accounts, edit, syntax highlighting (client side), analytics.

**Non-functional**: 1M naye pastes/day, read:write 10:1, avg paste ~10 KB (max 1 MB), reads p99 < 200 ms, reads highly available (99.9%+), pastes durable (expiry tak kho nahi sakte), unlisted links guess nahi hone chahiye.

### 2. Estimates (~3 min)

Neeche ka chhota program wahi math karta hai jo whiteboard pe karte (aur key generation bhi dikhata hai):

```java run
// Pastebin numbers + short-key generation, the way you would sanity-check them after a mock.
class Main {
    private static final String ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

    // Base62 of a unique counter value (e.g. from a ticket server or a pre-allocated ID range).
    static String base62(long id, int width) {
        StringBuilder sb = new StringBuilder();
        while (id > 0) {
            sb.append(ALPHABET.charAt((int) (id % 62)));
            id /= 62;
        }
        while (sb.length() < width) sb.append('0');
        return sb.reverse().toString();
    }

    public static void main(String[] args) {
        long pastesPerDay = 1_000_000;
        int readsPerWrite = 10;
        long avgPasteBytes = 10_000;          // ~10 KB
        int years = 5;

        double writeQps = pastesPerDay / 86_400.0;
        double readQps = writeQps * readsPerWrite;
        double storageTb = pastesPerDay * 365.0 * years * avgPasteBytes / 1e12;
        long totalPastes = pastesPerDay * 365 * years;
        System.out.printf("write QPS ~%.0f (peak x3 ~%.0f)%n", writeQps, writeQps * 3);
        System.out.printf("read QPS  ~%.0f (peak x3 ~%.0f)%n", readQps, readQps * 3);
        System.out.printf("pastes in %d years: %d%n", years, totalPastes);
        System.out.printf("content storage: ~%.1f TB (before replication)%n", storageTb);
        System.out.printf("7-char base62 keys: %d%n", (long) Math.pow(62, 7));

        for (long id : new long[]{1, 61, 62, 125_000_000_000L}) {
            System.out.println("id " + id + " -> " + base62(id, 7));
        }
    }
}
```

```output
write QPS ~12 (peak x3 ~35)
read QPS  ~116 (peak x3 ~347)
pastes in 5 years: 1825000000
content storage: ~18.3 TB (before replication)
7-char base62 keys: 3521614606208
id 1 -> 0000001
id 61 -> 000000Z
id 62 -> 0000010
id 125000000000 -> 2crtgcg
```

Conclusions (yahi bolne hain, raw numbers nahi):

- **~12 writes/s, ~350 reads/s peak**: chhota load. Ek DB primary + cache kaafi. Sharding QPS ki wajah se nahi chahiye.
- **~18 TB content (5 saal), replication ke saath ~3x**: content **object storage (S3)** mein, DB mein sirf metadata (~1.8 billion rows × ~200 bytes ≈ ~365 GB; ek bada Postgres ya DynamoDB jaisa KV).
- **7-char base62 = ~3.5 trillion keys**, 1.8 billion ki zaroorat: kaafi headroom.

### 3. API (~3 min)

Upar Step 3 wala API: `POST /v1/pastes` (Idempotency-Key ke saath), `GET /v1/pastes/{key}` (404 ya 410 expired).

### 4. Data model (~3 min)

```text
pastes (metadata store; PK = paste_key)
  paste_key    CHAR(7)      -- base62
  object_key   TEXT         -- s3://pastes/<paste_key>
  size_bytes   INT
  visibility   ENUM(public, unlisted)
  created_at   TIMESTAMP
  expires_at   TIMESTAMP NULL
Content blob -> S3, one object per paste (immutable)
```

Access pattern sirf "key se lookup" hai, toh KV store (DynamoDB, built-in TTL ke saath) ya Postgres dono theek. Main DynamoDB bolunga: key-value access, TTL feature expiry ke liye, aur scale ke liye partition by `paste_key`.

### 5. High-level design (~8 min)

```mermaid
flowchart LR
    C["Client"] --> CDN["CDN (public pastes)"]
    CDN --> LB["Load balancer"]
    LB --> API["Paste API (stateless)"]
    API --> KS["Key service (ID ranges)"]
    API --> RC["Redis cache (hot pastes)"]
    API --> MD[("Metadata DB (KV, TTL)")]
    API --> S3[("S3: paste content")]
```

**Write path**: client → LB → Paste API. API ke paas key service se pehle se li hui ID range hai (jaise 1,000 IDs ek baar mein), toh ek ID memory se lo → base62 → content S3 mein put → metadata DB mein insert → URL return.
**Read path**: CDN (public pastes cache) → API → Redis (metadata + chhota content) → miss pe DB + S3 → cache fill → return. Expired paste pe 410.

### 6. Deep dives (~15 min)

**(a) Key generation.** Options:

| Option | Fayda | Nuksaan |
|---|---|---|
| Random 7–8 chars + collision check | Unguessable, simple | Har write pe check (conditional insert), collisions badhte hain jaise space bharta hai |
| Hash of content (MD5 → first 7 chars) | Same content = same key (dedup) | Collisions handle karne padte hain; unlisted ke liye privacy issue (content se key predict) |
| Counter ranges (key service / ticket DB) | Collision-free, fast, simple | Sequential keys guessable; key service availability |

Choice: **counter ranges** (har API instance ek baar mein 1,000 IDs le, key service pe load negligible, ek instance crash = max 1,000 IDs waste, koi problem nahi). Guessability ke liye: public pastes ke liye theek; **unlisted** ke liye counter ko ek **bijective shuffle** (jaise ek bade odd number se multiply mod 62^7, ya ek chhota format-preserving cipher) se guzaaro, ya unlisted ke liye random 10-char keys alag namespace mein. ID generation ki detail [hld-17](#/topic/hld-17) mein.

**(b) Expiry cleanup.** DynamoDB TTL metadata rows ko background mein delete karta hai (exact time pe guarantee nahi, isliye read pe bhi `expires_at` check karo: **lazy expiry**). S3 objects ke liye lifecycle rule ya cleanup job jo deleted metadata ke events (DynamoDB Streams) se S3 delete kare. Cache entries ka TTL ≤ paste ka remaining life.

**(c) Hot pastes.** Ek paste viral hua (Reddit pe link): public paste ko CDN pe `Cache-Control: public, max-age=...` ke saath cache, kyunki paste immutable hai (edit scope mein nahi!). Immutability caching ko trivially easy banati hai. Unlisted pastes CDN pe `private` ya short TTL.

**(d) Abuse.** Per-IP / per-API-key rate limit on POST ([hld-20](#/topic/hld-20)), size limit 1 MB API gateway pe, aur async malware / spam scanning queue se.

### 7. Wrap-up (~2 min)

- **SPOFs**: key service → ranges pre-fetched, multiple instances, backing counter durable (DB row ya ZooKeeper/etcd).
- **Failures**: Redis down → DB + S3 se slow par working; S3 regional outage → cross-region replication agar requirement ho.
- **Monitoring**: SLO 99.9% reads < 200 ms; RED metrics per endpoint; cache hit ratio; S3 error rate ([hld-22](#/topic/hld-22)).
- **Next**: analytics (views per paste via Kafka → aggregator), custom aliases, multi-region reads.

::: interview
Notice karo walkthrough mein kya nahi hua: koi Kafka bina wajah, koi microservices ka jungle, koi Cassandra "kyunki scale". 12 writes/s ke liye simple design hi sahi design hai. Senior signal yahi hai: **requirements aur numbers se justify kiya gaya simple design, aur deep dives wahan jahan problem asal mein mushkil hai** (keys, expiry, hot reads).
:::

## Mock ke baad self-review checklist

Har mock (ya practice session) ke baad 10 minute is checklist pe lagao. Jo "nahi" hai, woh agle mock ka focus.

**Structure**
- Kya maine 5 minute ke andar functional + non-functional requirements likhe aur scope cut kiya?
- Kya 15 minute (45-min round mein) tak high-level design shuru ho gaya tha?
- Kya deep dives se pehle ek poora end-to-end design board pe tha?
- Kya time bacha wrap-up ke liye?

**Content**
- Kya har estimate ke baad ek design decision aaya?
- Kya mera API aur data model access patterns se match karta tha?
- Kya maine write aur read dono paths ka walkthrough kiya?
- Kya deep dives problem ke asli crux pe the (generic caching nahi)?
- Kya har major choice ke saath trade-off (choice, reason, cost) bola?
- Kya failure modes aur monitoring cover hue?

**Communication**
- Kya maine soch ke zor se bola, ya lambe silences the?
- Kya maine checkpoints liye aur interviewer ke hints pakde?
- Kya diagram saaf aur readable tha?
- Kya maine kisi galti ko khud pakad ke fix kiya?

**Learning**
- Kaunsa building block mujhe kamzor laga? (Us chapter pe wapas jao.)
- Kaunsa follow-up sawaal mujhe surprise kar gaya? (Apni list mein likho.)

Mocks ka schedule: Phase 5 (roadmap) mein hafte mein kam se kam 1–2 full mocks, ek dost ke saath ya peer mock platforms pe; apne aap ko record karke bhi dekhna surprisingly useful hai. Site ka Mock Interview section system design mock ka checklist deta hai.

## Aage ke 30 design problems ka map

Har design problem ek ya zyada concepts ko "exercise" karta hai. Ye map dikhata hai kaunsa design kis chapter ki practice hai, taaki kisi design mein atko toh pata ho kahan wapas jaana hai.

| # | Design | Core concepts | Chapters |
|---|---|---|---|
| [d01](#/topic/hld-d01) | URL Shortener | ID generation, base62, read-heavy caching, redirects | hld-17, hld-13 |
| [d02](#/topic/hld-d02) | Rate Limiter | Token bucket / sliding window, Redis + Lua, distributed counters | hld-20 |
| [d03](#/topic/hld-d03) | Distributed Key-Value Store | Consistent hashing, replication, quorum, LSM storage, conflict resolution | hld-09, hld-12, hld-15 |
| [d04](#/topic/hld-d04) | Distributed Cache | Sharding, eviction, hot keys, invalidation | hld-12, hld-13 |
| [d05](#/topic/hld-d05) | Chat App (WhatsApp) | WebSockets, presence, ordering, delivery receipts, group fan-out | hld-03, hld-18 |
| [d06](#/topic/hld-d06) | News Feed | Fan-out on write vs read, celebrity problem, ranking, feed cache | hld-13, hld-18 |
| [d07](#/topic/hld-d07) | Notification System | Queues, multi-channel, retries, dedup, preferences | hld-18, hld-17, hld-21 |
| [d08](#/topic/hld-d08) | Video Streaming (YouTube / Netflix) | Upload + transcoding pipeline, adaptive bitrate, CDN | hld-06, hld-18 |
| [d09](#/topic/hld-d09) | Ride Hailing (Uber) | Location updates, geo index, matching, surge | hld-24, hld-03 |
| [d10](#/topic/hld-d10) | Ticket Booking (BookMyShow) | Seat holds with TTL, double-booking prevention, payment timeouts | hld-14, hld-16 |
| [d11](#/topic/hld-d11) | Collaborative Editor (Google Docs) | OT vs CRDT, real-time sync, versioning | hld-03, hld-14 |
| [d12](#/topic/hld-d12) | Search Autocomplete | Trie with top-K per prefix, data pipeline, caching | hld-25, hld-13 |
| [d13](#/topic/hld-d13) | Web Crawler | URL frontier, politeness, URL dedup (Bloom), DNS | hld-23, hld-18 |
| [d14](#/topic/hld-d14) | Payment System | Idempotency, double-entry ledger, reconciliation, sagas | hld-16, hld-17 |
| [d15](#/topic/hld-d15) | File Storage & Sync (Dropbox) | Chunking, dedup, metadata DB, sync and conflicts, presigned uploads | hld-08, hld-18 |
| [d16](#/topic/hld-d16) | Leaderboard | Redis sorted sets, rank queries, sharded scores | hld-13, hld-11 |
| [d17](#/topic/hld-d17) | Distributed Job Scheduler | Time-based triggering, leases, at-least-once + idempotent jobs | hld-15, hld-17 |
| [d18](#/topic/hld-d18) | Ad Click Aggregator | Stream processing, windows, dedup, exactly-once, sketches | hld-18, hld-23 |
| [d19](#/topic/hld-d19) | Photo Sharing (Instagram) | Media upload + CDN, feed, metadata sharding | hld-06, hld-11 |
| [d20](#/topic/hld-d20) | Twitter Search | Real-time indexing, inverted index sharding, ranking | hld-25 |
| [d21](#/topic/hld-d21) | Metrics & Monitoring System | Time-series storage, ingestion, downsampling, alerting | hld-22, hld-09 |
| [d22](#/topic/hld-d22) | Distributed Message Queue | Partitioned log, replication, offsets, delivery semantics | hld-18, hld-15 |
| [d23](#/topic/hld-d23) | E-commerce Checkout | Inventory reservation, saga, idempotent payments, cart | hld-16, hld-17 |
| [d24](#/topic/hld-d24) | Hotel Booking | Date-range availability, overbooking, optimistic locking | hld-14, hld-16 |
| [d25](#/topic/hld-d25) | Food Delivery (Swiggy / Zomato) | Geo search, order state machine, partner assignment, ETA | hld-24, hld-18 |
| [d26](#/topic/hld-d26) | Online Judge (LeetCode) | Sandboxed execution, submission queue, worker isolation, contest spikes | hld-18, hld-20 |
| [d27](#/topic/hld-d27) | Stock Exchange | Matching engine, sequencer, low latency, event sourcing | hld-19, hld-15 |
| [d28](#/topic/hld-d28) | Email Service | Mail storage, SMTP flow, search, spam filtering, attachments | hld-25, hld-08 |
| [d29](#/topic/hld-d29) | Proximity Service (Yelp) | Geohash / quadtree, read-heavy, caching | hld-24, hld-13 |
| [d30](#/topic/hld-d30) | LLM-backed App with RAG (optional) | Chunking, embeddings, vector + hybrid search, caching, cost | hld-25, hld-13 |

Suggested order agar time kam hai (SDE-2 interviews mein sabse zyada aane wale): d01, d02, d05, d06, d07, d10, d09, d12, d14, d03. Har design isi chapter ke 7 steps follow karta hai, taaki framework practice hota rahe.

## Quick recap

- HLD round collaborative design session hai; interviewer signals dekhta hai: problem navigation, solution design, technical depth, trade-offs, communication, operational maturity.
- **7 steps**: requirements → estimates → API → data model → high-level design → deep dives → wrap-up. 45 min mein roughly 5 / 3 / 3 / 3 / 9 / 14 / 3 minute; 15 minute tak high-level design shuru.
- **Requirements**: 3–5 functional, non-functional (scale, latency, availability, consistency, durability, geography), explicit out-of-scope. Clarifying checklist; interviewer bole "assume karo" toh confident assumptions.
- **Estimates** sirf decision-changing; har number ke baad "isliye". **API**: REST, idempotency keys, cursor pagination. **Data model**: access patterns → DB choice, blobs S3 mein, partition key.
- **High-level**: simplest working design pehle, read + write walkthrough, checkpoint. **Deep dives**: problem ka crux, options → trade-offs → choice → failure + fix. **Wrap-up**: SPOFs, failures, monitoring, next steps.
- Drive: think aloud, checkpoints, hints pakdo, galti maano, buzzwords ki jagah reasons.
- **L4 vs L5**: L4 = sahi working design + kuch depth; L5 = khud drive, gehre trade-offs numbers ke saath, failures aur operations.
- **10x playbook**: bottleneck dhoondho → stateless scale → reads (cache, CDN, replicas) → writes (batching, queues, sharding) → hot spots → spikes (rate limit, shedding) → multi-region.
- Trade-off formula: **choice + reason (requirement se) + cost**.
- Pastebin: chhota load (~12 w/s) → simple design: stateless API, counter-range keys (unlisted ke liye shuffle/random), metadata KV with TTL + content in S3, Redis + CDN for immutable pastes.

::: card
@q HLD interview mein interviewer kaunse signals dekhta hai?
@a Problem navigation (vague problem ko requirements aur scope mein badalna), solution design (simple, working, requirement-driven architecture), technical depth (deep dives mein internals), trade-offs (har choice ka reason aur cost), communication (think aloud, checkpoints, hints pakadna) aur operational maturity (failure modes, monitoring). Koi ek sahi answer nahi hota; process aur reasoning evaluate hoti hai.
:::

::: card
@q HLD round ke 7 steps aur 45 minute ka rough time budget batao.
@a Requirements (~5 min) → estimates (~3) → API (~3) → data model (~3) → high-level design (~8–10) → deep dives (~12–15) → wrap-up (~2–3). Rule of thumb: 15 minute tak high-level design shuru ho jaana chahiye, aur deep dives se pehle board pe ek poora end-to-end design ho. Interviewer ki lead mile toh budget adjust karo.
:::

::: card
@q Functional aur non-functional requirements mein fark? Examples do.
@a Functional = system kya karega: "user paste bana sake", "link se padh sake", "expiry set kar sake". Non-functional = system kaisa hoga: scale (1M writes/day, 10:1 reads), latency (p99 < 200 ms), availability (99.9%), consistency (strong vs eventual), durability, geography, security. Non-functional hi design ko drive karte hain, isliye unhe numbers mein likho, aur out-of-scope explicitly bolo.
:::

::: card
@q Requirements step mein kaunse clarifying questions sabse useful hain?
@a Users kaun aur kitne (DAU)? Core 3 features kaunse? Read-heavy ya write-heavy, ratio? Data size aur kitne din rakhna? Latency aur freshness target? Consistency kahan zaroori (paise, inventory)? Peak patterns (flash sale)? Existing constraints? Sirf woh poochho jo design badle; interviewer bole "assume karo" toh confident numbers bolo aur likho.
:::

::: card
@q Deep dive ke liye topics kaise chunoge?
@a Problem ka crux chuno, generic topics nahi: URL shortener mein key generation aur caching, chat mein connections aur ordering/delivery, feed mein fan-out aur celebrity problem, booking mein seat holds aur double-booking, payments mein idempotency aur ledger. Structure: problem → 2–3 options → trade-offs → choice → kaise tootega aur fix. Interviewer koi deep dive chune toh wahi karo.
:::

::: card
@q L4 (SDE-2) aur L5 (senior) HLD expectations mein kya fark hai?
@a L4: framework follow karke sahi, scale-meeting working design, building blocks ki achhi samajh, 1–2 decent deep dives, hints ke saath chalna. L5: khud drive karna, non-functional requirements ko decisions se jodna, 2–3 gehre deep dives (races, partitioning, consistency), har decision pe khud se trade-offs numbers ke saath, failure modes, degraded modes, monitoring, migrations aur cost. Summary: senior candidate interviewer ko batata hai.
:::

::: card
@q HLD interview ke common anti-patterns kaunse hain?
@a Requirements skip karke seedha boxes; buzzword bingo (Kafka, Cassandra, K8s bina reason); ek deep dive mein 25 minute aur high-level adhoora; estimates mein 10 minute ka math; monologue bina checkpoints; "scale ho jaayega" bina mechanism; sirf happy path; chhote scale pe over-engineering; interviewer ki suggestion se ladna.
:::

::: card
@q "Traffic 10x ho gaya toh?" ka systematic jawab kya hai?
@a Pehle bottleneck numbers se dhoondho (har tier ka naya QPS). Phir: stateless tier horizontally scale; reads ke liye cache hit ratio, CDN, read replicas; writes ke liye batching, queues, sharding (ya LSM store); hot keys ke liye L1 cache, key splitting, coalescing; spikes ke liye rate limiting, load shedding, degradation; zaroorat ho toh multi-region. Bolo ki design mein seams pehle se hain (stateless, partition key, async boundaries), toh 10x pe redesign nahi, kuch parts badalte hain.
:::

::: card
@q Trade-off ko interview mein kaise phrase karte hain?
@a Teen hisse ek sentence mein: choice, reason (requirement ya number se juda), cost. Jaise: "Cache-aside with TTL chun raha hoon kyunki workload 100:1 read-heavy hai aur 1–2 s staleness chalegi; cost ye hai ki writes pe invalidation aur rare stale reads." Aur conditions: "abhi ke scale pe X, agar writes 10K/s ho jaayein tab Y."
:::

::: card
@q High-level design step mein kya karna zaroori hai?
@a Simplest working design se shuru (client → LB → stateless service → DB), phir requirements ke hisaab se cache, queue, CDN, object store add karo, har box ka reason ke saath. Write aur read dono paths ka ek request walkthrough karo taaki design kaam karta dikhe. Arrows sync/async clear hon, boxes ke specific naam hon, aur end mein checkpoint lo ki interviewer kis part pe deep jaana chahta hai.
:::

::: card
@q Pastebin mein key generation ke options aur trade-offs?
@a Random keys + collision check: unguessable, par har write pe conditional insert aur space bharne pe collisions badhte hain. Content hash: same content = same key (dedup), par collisions aur privacy issues. Counter ranges (key service se 1,000 IDs ek baar mein, phir base62): collision-free aur fast, par sequential keys guessable; unlisted pastes ke liye counter ko bijective shuffle karo ya random keys alag namespace mein. 7-char base62 = ~3.5 trillion keys.
:::

::: card
@q Wrap-up mein kya bolna chahiye, chahe interviewer na maange?
@a Bottlenecks aur single points of failure (aur unka fix), failure scenarios (cache down, DB failover, region outage pe kya hoga), observability (SLOs, RED metrics, key alerts), aur future work (analytics, multi-region, features jo scope se bahar the). 2–3 minute ka ye section operational maturity dikhata hai, jo senior signal hai.
:::

::: card
@q Interview mein atak jaao toh kya karoge?
@a Structure pe wapas aao: requirements aur numbers dobara dekho, aksar wahi direction dete hain. Options zor se bolo ("A ya B, A ka cost ye..."), aur interviewer se collaboratively poochho ki woh kis trade-off mein zyada interested hain. Hints ko seriously lo. Pehle ki galti dikhe toh khud maan ke fix karo; ye negative nahi, positive signal hai.
:::

::: card
@q Mock ke baad self-review mein kya check karte ho?
@a Structure: 5 min mein requirements, 15 min tak high-level design, deep dives se pehle end-to-end design, wrap-up ka time. Content: har estimate se decision, API/data model access patterns se match, read + write walkthrough, deep dives crux pe, har choice ka trade-off, failures aur monitoring. Communication: think aloud, checkpoints, hints, saaf diagram. Learning: kaunsa building block kamzor tha aur kaunsa follow-up surprise tha, agle mock ka focus wahi.
:::

::: quiz
@q 45 minute ke HLD round mein high-level design roughly kab tak shuru ho jaana chahiye?
@options
- Pehle 5 minute mein
- ~15 minute tak
- 30 minute ke baad
- Aakhri 5 minute mein
@answer 2
@explain Requirements (~5), estimates (~3), API aur data model (~6) ke baad ~15 minute pe high-level design, taaki deep dives ke liye 12–15 minute bachein.
:::

::: quiz
@q Inme se kaunsa non-functional requirement hai?
@options
- User ek paste bana sake
- User paste ko link se padh sake
- Reads ka p99 latency 200 ms se kam ho
- Paste pe expiry set ho sake
@answer 3
@explain Functional = system kya karega; non-functional = kaisa karega (latency, scale, availability, consistency, durability).
:::

::: quiz
@q Estimates step ka sabse sahi approach kya hai?
@options
- Har number 3 decimal places tak exact nikaalo
- Round numbers, sirf woh estimates jo design decisions badlein, aur har number ke baad uska conclusion
- Estimates hamesha skip karo
- Sirf storage nikaalo, QPS nahi
@answer 2
@explain Estimation ka maqsad order of magnitude se design choices drive karna hai: "12 writes/s → ek primary kaafi", "18 TB → content S3 mein".
:::

::: quiz
@q Candidate ne 25 minute ek cache deep dive mein lagaye aur high-level design adhoora reh gaya. Ye kaunsa anti-pattern hai?
@options
- Buzzword bingo
- Deep dive se pehle end-to-end design poora na karna (time management)
- Over-communication
- Requirements over-clarification
@answer 2
@explain Pehle ek working end-to-end design board pe aana chahiye, phir 2–3 crux pe deep dives. Adhoora design + ek bahut deep topic weak signal hai.
:::

::: quiz
@q Interviewer poochhta hai "agar ek user ke 5 crore followers hon toh?" Iska sabse likely matlab?
@options
- Interviewer topic badal raha hai
- Hint hai ki celebrity / hot key problem (fan-out) pe deep dive karo
- Interviewer chahta hai ki tum design ko shuru se dobara banao
- Followers count ka koi design impact nahi
@answer 2
@explain Aise sawaal hints hote hain. Feed design mein ye fan-out on write vs read aur hybrid approach ki taraf ishaara hai.
:::

::: quiz
@q L5 (senior) candidate ka sabse distinguishing behaviour kya hai?
@options
- Sabse zyada technologies ke naam lena
- Khud drive karna, har decision pe numbers ke saath trade-offs bolna, aur failure modes / operations cover karna
- Requirements skip karke time bachana
- Interviewer ke har suggestion ko reject karna
@answer 2
@explain Senior candidate interviewer ko guide karta hai, choices ko requirements aur numbers se justify karta hai, aur production concerns (failures, monitoring, migrations) khud laata hai.
:::

::: quiz
@q "Traffic 10x ho gaya" follow-up pe pehla sahi step kya hai?
@options
- Turant Kafka aur Cassandra add karo
- Numbers se dekho ki naye load pe kaunsa tier pehle bottleneck banega
- Poora design dobara banao
- Bolo ki cloud autoscaling sab sambhal lega
@answer 2
@explain Pehle bottleneck identify karo (reads, writes, storage, hot keys), phir targeted fix: caches/replicas, sharding, queues, rate limiting. Generic "autoscaling" hand-waving hai.
:::

::: quiz
@q Pastebin mein counter-based base62 keys ka main nuksaan kya hai, aur fix?
@options
- Collisions bahut hote hain; fix: lambi keys
- Keys sequential aur guessable hain; unlisted pastes ke liye counter ko bijective shuffle karo ya random keys use karo
- Base62 URL-safe nahi hai; fix: base64
- Counter kabhi khatam ho jaayega; fix: UUID
@answer 2
@explain Counter ranges collision-free aur fast hain, par agla key predict ho sakta hai. Unlisted/private content ke liye unguessable keys chahiye.
:::
