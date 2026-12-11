# Design: Notification System

Order ship hua, OTP aaya, kisi ne tumhari photo like ki, "Big Billion Days kal se": ye sab ek hi system se nikalte hain, **notification service**. Har badi company mein ye ek shared platform hota hai: order service, payment service, social service, marketing team, sab isse bolte hain "is user ko ye message bhejo", aur ye decide karta hai **kaunse channel pe, kab, kis template mein, kitni baar, aur kaunse provider se**. Bahar se simple dikhta hai (ek API call, ek push), andar se ye queues, retries, dedup, rate limits, third-party providers ki failures aur user preferences ka jungle hai.

Interviewer ko is problem mein ye dekhna hota hai: kya tum **reliability** (message lose na ho), **duplicate prevention** (OTP do baar na aaye), **priority isolation** (marketing blast OTP ko slow na kare) aur **third-party failures** ko soch paate ho. Queues aur Kafka [hld-18](#/topic/hld-18) mein, idempotency [hld-17](#/topic/hld-17) mein, rate limiting [hld-20](#/topic/hld-20) mein aur retries/circuit breakers [hld-21](#/topic/hld-21) mein hain; yahan unhe jodenge.

## Problem and scope

Ek **centralized notification platform** banana hai jo internal services se requests le aur users tak **push (iOS / Android), SMS, email aur in-app** notifications pahunchaye. Platform templates, user preferences, quiet hours, rate limits, retries, dedup aur delivery tracking khud sambhalta hai, taaki calling services ko bas "event hua" batana pade.

Clarifying questions jo poochhne chahiye:

- **Kaun bhejta hai?** Internal services (API / events) ya marketing campaigns bhi (ek segment ke 5 crore users)? *Assume: dono. Transactional (OTP, order update) + bulk campaigns.*
- **Kaunse channels?** *Assume: push (APNs, FCM), SMS, email, in-app inbox.*
- **Scale?** *Assume: ~100 crore (1B) notifications/day, campaigns ke waqt bade spikes.*
- **Delivery guarantee?** *Assume: kuch bhi lose nahi hona chahiye (at-least-once internally), aur user ko duplicate nahi dikhna chahiye (dedup). Exactly-once phone tak possible nahi, ye bolna.*
- **Latency?** *Assume: OTP / security alerts kuch seconds mein; marketing minutes-hours mein bhi chalega.*
- **User control?** *Assume: per category per channel opt-out, quiet hours, timezone.*
- **Tracking?** *Assume: sent / delivered / opened / failed status aur analytics chahiye.*

::: tip
Is design mein sabse pehle **notification types ki priority** bolo: "OTP aur marketing ek queue mein nahi jaayenge." Ye ek line interviewer ko batati hai ki tumne real production problem dekhi hai.
:::

## Requirements

### Functional

1. Internal services **send API** se ek user ya users ki list ko notification bhej sakein (template id + params).
2. **Campaigns**: ek user segment (jaise "Bengaluru, last order 30 din pehle") ko bulk notification, scheduled time pe.
3. **Channels**: push, SMS, email, in-app. Request mein channel diya ho ya platform preference se chune.
4. **Templates** with versioning aur localization (Hindi, English, Tamil...).
5. **User preferences**: category × channel opt-in/out, quiet hours, timezone, unsubscribe link.
6. **Rate limits / frequency caps** per user (jaise max 3 promo push per day).
7. **Scheduling**: "kal subah 9 baje user ke local time pe bhejo".
8. **Delivery tracking**: har notification ka status, provider receipts, open/click events.
9. **In-app inbox**: list, unread count, mark as read.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Ingest availability | 99.99% | Calling services ko kabhi "notification service down" na mile; request accept ho jaani chahiye |
| Durability | Accepted request kabhi lose na ho | OTP ya payment alert lose = user ka nuksaan |
| Latency (P0 OTP / security) | End-to-end p99 < 5 s (provider time included) | OTP late = login fail |
| Latency (P2 marketing) | Minutes ok | Throughput zyada important |
| Duplicates | User ko same notification do baar nahi (best effort, dedup window) | Duplicate OTP / "order shipped" do baar = bura UX, SMS = paisa waste |
| Throughput | ~12K/s avg, campaign peaks ~100K+/s | Neeche estimates |
| Isolation | Ek channel ya provider ki failure doosre ko na roke | SMS gateway down ho toh push chalta rahe |

### Out of scope

- User segment banane ka logic (analytics / CDP team ka kaam); hum sirf segment id se user ids lete hain.
- Rich email builder UI, A/B testing framework ka andar ka design.
- Mobile app ka push display logic (OS ka kaam).
- WhatsApp / chat-app business messaging (ek aur channel ki tarah add ho sakta hai, design same).

## Back-of-the-envelope estimates

| Assumption | Value |
|---|---|
| Notifications per day | 1B = 10^9 |
| Channel mix | Push 70%, in-app 15%, email 10%, SMS 5% |
| Peak factor | 10× during campaigns / sale events |
| Notification log record | ~1 KB (ids, channel, status history, provider id) |
| Users with devices | 500M users, ~1.5 devices each |

Steps:

1. **Avg QPS**: 10^9 / 10^5 s = **~10K/s** (rounded, exact ~11.6K/s). **Peak**: ~**100K/s** jab ek campaign 5 crore users ko 10 minute mein bheje (5 × 10^7 / 600 s ≈ 83K/s).
2. **Per channel avg**: push ~7K/s, in-app ~1.5K/s, email ~1K/s, SMS ~500/s. SMS kam hai par **mehenga** (har SMS ka paisa lagta hai), isliye SMS pe strict caps.
3. **Notification log**: 10^9 × 1 KB = **1 TB/day**. 90 din hot retention ≈ 90 TB, 3× replication ≈ 270 TB. Write-heavy, time-ordered, key lookups: Cassandra jaisa wide-column store ([hld-08](#/topic/hld-08), [hld-09](#/topic/hld-09)). Purana data cheap storage (S3 + analytics) mein.
4. **Device tokens**: 500M × 1.5 × ~300 bytes ≈ **~225 GB**. Ek sharded DB + cache mein aaram se.
5. **Dedup keys**: 24 h window × 10^9 keys × ~50 bytes ≈ **50 GB** Redis. Manageable (ya Bloom filter + DB check, [hld-23](#/topic/hld-23)).
6. **Provider limits**: SMS gateways aur email providers ka apna throughput limit hota hai (per account, kuch hundred se kuch thousand per second, contract pe depend). Isliye multiple providers aur hamari taraf se throttling.

Conclusion: ingest ko sasta aur durable rakho (accept → Kafka → 202), saara heavy kaam async workers mein, channel aur priority ke hisaab se alag queues.

## API design

Internal API (service-to-service auth, mTLS ya service tokens). **Idempotency key required**, kyunki calling services retry karengi.

```http
POST /v1/notifications
Idempotency-Key: order-981273:shipped
Content-Type: application/json

{
  "recipients": [{ "userId": "u_42" }],
  "templateId": "order_shipped",
  "params": { "orderId": "981273", "eta": "13 Dec" },
  "category": "ORDER_UPDATES",
  "priority": "P1",
  "channels": ["PUSH", "IN_APP"],
  "scheduleAt": null
}
```

```json
202 Accepted
{ "notificationId": "ntf_01JF8Z7Q2K", "status": "ACCEPTED" }
```

`202 Accepted` kyunki hum sirf "le liya" bol rahe hain, deliver baad mein hoga. Same `Idempotency-Key` dobara aaya toh same `notificationId` wapas, naya send nahi.

**Campaign** (marketing tool se):

```http
POST /v1/campaigns
{ "segmentId": "seg_blr_dormant_30d", "templateId": "sale_teaser", "priority": "P2",
  "sendAt": "2026-12-12T09:00:00", "timezoneMode": "USER_LOCAL", "throttlePerSec": 20000 }
```

**Status**:

```http
GET /v1/notifications/ntf_01JF8Z7Q2K
-> { "id": "ntf_01JF8Z7Q2K", "deliveries": [
      { "channel": "PUSH", "status": "DELIVERED", "provider": "FCM", "updatedAt": "..." },
      { "channel": "IN_APP", "status": "READ", "updatedAt": "..." } ] }
```

**User-facing APIs** (mobile app se, user token ke saath):

```http
POST /v1/devices                       { "platform": "ANDROID", "token": "<fcm-token>", "appVersion": "9.4.1" }
GET  /v1/me/notification-preferences
PUT  /v1/me/notification-preferences   { "PROMOTIONS": { "PUSH": false, "EMAIL": true }, "quietHours": { "start": "22:00", "end": "07:00" }, "timezone": "Asia/Kolkata" }
GET  /v1/me/inbox?limit=20&cursor=...  -> { "items": [...], "unread": 3, "nextCursor": "..." }
POST /v1/me/inbox/{id}/read
```

**Provider webhooks** (delivery receipts, bounces): `POST /v1/webhooks/{provider}`; signature verify karo, aur events idempotent process karo (providers bhi retry karte hain).

## Data model

```text
templates                     (MySQL / Postgres: small, relational, versioned)
  template_id, version, channel, locale, category,
  subject, body (with {{placeholders}}), status (DRAFT/ACTIVE)
  PK (template_id, version, channel, locale)

user_preferences              (sharded by user_id, cached in Redis)
  user_id, category, channel, enabled
  quiet_start, quiet_end, timezone, unsubscribed_all

devices                       (sharded by user_id)
  user_id, device_id, platform (IOS/ANDROID/WEB), push_token,
  app_version, last_seen_at, active
  index on push_token (to deactivate when a provider says "invalid token")

notifications                 (Cassandra, partition: notification_id)
  notification_id, request_key, user_id, template_id, category, priority, created_at

deliveries                    (Cassandra, partition: notification_id, clustering: channel)
  notification_id, channel, status, provider, provider_msg_id,
  attempts, last_error, updated_at

user_notifications            (Cassandra, partition: user_id, clustering: created_at DESC)
  -> in-app inbox + "what did we send this user" (support, frequency caps)
  user_id, created_at, notification_id, title, body, read_at

dedup (Redis)                 SET dedup:{notificationId}:{channel} NX EX 86400
freq caps (Redis)             counter or sorted set per user+category+channel per day
```

Kyun aise:

- **Templates aur preferences** chhote, relational, kam badalte hain → SQL + cache. Preferences har notification pe padhe jaate hain (10K/s), isliye Redis / in-process cache mein, change pe invalidate ([hld-13](#/topic/hld-13)).
- **Deliveries aur inbox** huge aur write-heavy, time-ordered → Cassandra. `user_notifications` user_id pe partition taaki inbox ek partition read ho.
- **Dedup aur frequency caps** short-lived, high-QPS → Redis with TTL.

## High-level design

```mermaid
flowchart LR
    S["Internal services / campaign tool"] --> API["Notification API"]
    API --> K1[["Kafka: requests"]]
    K1 --> OR["Orchestrator: prefs, template, caps"]
    OR --> SCH["Scheduler (delayed / quiet hours)"]
    SCH --> K1
    OR --> KP[["push.p0 / push.p2"]]
    OR --> KS[["sms.p0 / sms.p2"]]
    OR --> KE[["email.p0 / email.p2"]]
    OR --> IA[("In-app inbox")]
    KP --> PW[Push workers] --> APN["APNs / FCM"]
    KS --> SW[SMS workers] --> SMS["SMS gateways"]
    KE --> EW[Email workers] --> ESP["Email providers"]
    APN -.receipts.-> TR[Tracking service]
    SMS -.receipts.-> TR
    ESP -.receipts.-> TR
    TR --> DB[("Deliveries store")]
```

**Send path**:

1. Service `POST /v1/notifications` karti hai. API idempotency key check karta hai (Redis / DB), basic validation (template exist karta hai?), request ko `requests` topic mein likhta hai (partition key = userId), aur `202` return. Yahan tak sirf kuch ms.
2. **Orchestrator** event uthata hai: user ki preferences + quiet hours + timezone laata hai, decide karta hai kaunse channels (requested ∩ allowed), har channel ke liye template render karta hai (locale ke hisaab se), frequency cap check karta hai.
3. Quiet hours ya `scheduleAt` future mein hai → **scheduler** ko (delay queue), sahi time pe wapas `requests` mein.
4. Har channel ka ek **delivery job** `{notificationId, channel, payload, priority}` us channel + priority ke topic mein. In-app directly inbox table mein likha jaata hai (aur agar user online hai toh realtime connection pe signal, [hld-03](#/topic/hld-03)).
5. **Channel workers** job uthate hain, device tokens / phone / email laate hain, dedup check karte hain, provider ko call karte hain, result record karte hain. Fail hua toh retry topic (backoff ke saath), baar baar fail → DLQ.
6. Providers ke **delivery receipts / bounces** webhook se tracking service tak, status update aur analytics stream.

**Campaign path**: campaign service segment ko user ids ke chunks (jaise 1,000 per chunk) mein todta hai aur unhe `requests` topic mein **throttled rate** pe daalta hai (`throttlePerSec`). Isse 5 crore ka campaign ek saath Kafka mein dump hokar OTP ke workers ko nahi dabata, aur providers ke limits bhi respect hote hain.

## Deep dives

### 1. Queue per channel aur priority, workers

Ek hi queue mein sab daal diya toh teen dikkatein:

- **Head-of-line blocking**: 5 crore marketing emails queue mein aage hain, OTP SMS peeche. OTP 40 minute late.
- **Failure coupling**: SMS gateway down hua, SMS jobs retry mein ghoom rahe hain, aur unke peeche push jobs atke hain.
- **Different throughput**: push providers bahut high throughput lete hain, SMS gateway kuch hundred/s, email beech mein. Ek worker pool sabke liye sahi size ka nahi ho sakta.

Isliye **channel × priority** se topics: `push.p0`, `push.p1`, `push.p2`, `sms.p0`, `sms.p2`, `email.p0`, `email.p2`... Har topic ka apna consumer group aur worker pool (**bulkhead**, [hld-21](#/topic/hld-21)).

| Priority | Examples | Treatment |
|---|---|---|
| P0 | OTP, login alert, fraud alert, payment failure | Alag topic + dedicated workers, kabhi throttle nahi, quiet hours bypass, frequency cap bypass |
| P1 | Order shipped, ride arriving, message received | Normal workers, quiet hours respect (configurable) |
| P2 | Marketing, recommendations, digests | Throttled, frequency capped, quiet hours respect, pehle drop hote hain overload mein |

Workers stateless hain, autoscale on **consumer lag** ([hld-22](#/topic/hld-22)). Partition key `userId` taaki ek user ke notifications order mein jaayein (jaise "order placed" ke baad "order shipped").

::: note
Kafka mein delayed delivery native nahi hai. Retry with backoff ke liye common trick: alag retry topics (`push.retry.1m`, `push.retry.10m`) jinke consumers message ka due time aane tak rukte hain, ya ek delay-queue (Redis sorted set by due time / SQS delay). Scheduler bhi isi type ka component hai.
:::

### 2. Templates aur user preferences

**Templates**: calling service sirf `templateId + params` bhejti hai, text nahi. Fayde: copy change bina code deploy ke, localization ek jagah, legal text (unsubscribe link) ek jagah, aur SMS ke liye pre-approved templates. Rendering orchestrator mein hota hai (Mustache / Handlebars jaisa simple engine, **logic-less** rakho; template mein code chalana security risk hai). Templates **versioned** hon: campaign version 3 pe start hua aur beech mein version 4 aaya toh bhi poora campaign version 3 se jaaye.

Channel ke hisaab se alag body: push title ~50 chars, SMS 160 chars (GSM-7) ya Unicode SMS 70 chars per segment (Hindi text = Unicode = zyada segments = zyada paisa), email HTML + plain text.

::: warn
India mein commercial SMS ke liye TRAI ke DLT framework mein sender id aur templates registered hone chahiye; unregistered template wala SMS operator level pe block ho jaata hai. Isliye SMS templates ka registration id bhi template table mein rakho. Email mein marketing ke liye unsubscribe link aur consent records, aur bahut se regions ke privacy laws (GDPR jaise) ke hisaab se opt-in. Exact rules legal team se confirm karo; design mein bas ye jagah banao.
:::

**Preference check ka order** (orchestrator mein, har notification pe):

1. User ne **sab kuch unsubscribe** kiya hai? (P0 security ko chhod ke) → stop.
2. Category × channel enabled? (`PROMOTIONS × PUSH = false` → push skip, email shayad chalega).
3. Channel possible hai? (koi active device token nahi → push skip; verified email nahi → email skip).
4. **Quiet hours** (user ke timezone mein) → P1/P2 defer to scheduler.
5. **Frequency cap** → P2 drop (ya digest mein jodo).

Preferences ko har baar DB se padhna 10K/s reads hain; Redis cache + short TTL, aur preference change pe invalidate. Galti se ek opted-out user ko promo chala gaya toh complaint; isliye preference change ke baad cache invalidation fast hona chahiye.

### 3. Rate limiting, quiet hours aur aggregation

Teen alag cheezein hain, mix mat karna:

- **User-level frequency caps** (user ki khushi ke liye): "max 3 promo push per day", "same category ka push 1 ghante mein max 2". Redis counter / sliding window per `user:category:channel` ([hld-20](#/topic/hld-20)).
- **Provider-level throttling** (provider ke limits aur cost): "SMS gateway A ko max 500/s". Worker pool pe token bucket.
- **Caller-level quotas** (platform ki safety): ek buggy service loop mein 1 crore requests na bhej de. API gateway pe per-client rate limit.

**Quiet hours**: user ke timezone mein 22:00–07:00 (configurable). P0 bypass, baaki defer. Campaigns ke liye "user local time 9 AM" = scheduler har timezone bucket ko alag time pe release karta hai.

**Aggregation / digest**: "Asha liked your photo", "Ravi liked your photo"... 50 alag push bura hai. Short window (jaise 5–15 min) mein same type ke events ko collapse karo: "Asha and 49 others liked your photo". Implementation: P2 social events ko `digest:{user}:{type}` buffer mein jodo, window khatam hone pe ek notification. Push providers mein bhi collapse ka support hai (APNs `apns-collapse-id`, FCM collapse key): naya notification purane ko device pe replace karta hai.

Neeche ek chhota demo jo orchestrator ke decision logic ko dikhata hai: idempotency-key dedup, opt-out, quiet hours (midnight wrap ke saath) aur per-user sliding-window cap, ek manual clock ke saath (real time nahi, taaki output deterministic rahe):

```java run
import java.util.*;

enum Channel { PUSH, SMS, EMAIL }
enum Priority { CRITICAL, NORMAL, PROMO }

record Notification(String idempotencyKey, String userId, Channel channel, Priority priority, String text) {}

record Prefs(Set<Channel> optedOut, int quietStartHour, int quietEndHour) {}

class Dispatcher {
    private final Map<String, Prefs> prefs;
    private final Set<String> seenKeys = new HashSet<>();               // in production: Redis SET NX with a TTL
    private final Map<String, Deque<Long>> sentTimes = new HashMap<>(); // per user+channel, for the rate limit
    private final int maxPerHour;
    private long nowMinutes;                                            // manual clock, minutes since midnight

    Dispatcher(Map<String, Prefs> prefs, int maxPerHour) {
        this.prefs = prefs;
        this.maxPerHour = maxPerHour;
    }

    void setClock(long minutes) { nowMinutes = minutes; }

    String handle(Notification n) {
        if (!seenKeys.add(n.idempotencyKey())) return "DROP duplicate";
        Prefs p = prefs.get(n.userId());
        if (p.optedOut().contains(n.channel()) && n.priority() != Priority.CRITICAL) return "DROP opted out";
        if (n.priority() != Priority.CRITICAL && inQuietHours(p)) {
            seenKeys.remove(n.idempotencyKey()); // the scheduler will resubmit it after quiet hours
            return "DEFER until " + p.quietEndHour() + ":00";
        }
        if (n.priority() != Priority.CRITICAL) {
            Deque<Long> times = sentTimes.computeIfAbsent(n.userId() + ":" + n.channel(), k -> new ArrayDeque<>());
            while (!times.isEmpty() && times.peekFirst() <= nowMinutes - 60) times.pollFirst();
            if (times.size() >= maxPerHour) return "DROP rate limited";
            times.addLast(nowMinutes);
        }
        return "SEND via " + n.channel();
    }

    private boolean inQuietHours(Prefs p) {
        long hour = (nowMinutes / 60) % 24;
        // window may wrap midnight, e.g. 22 -> 7
        return p.quietStartHour() <= p.quietEndHour()
                ? hour >= p.quietStartHour() && hour < p.quietEndHour()
                : hour >= p.quietStartHour() || hour < p.quietEndHour();
    }
}

class Main {
    public static void main(String[] args) {
        Map<String, Prefs> prefs = Map.of(
                "u1", new Prefs(Set.of(Channel.SMS), 22, 7),
                "u2", new Prefs(Set.of(), 23, 6));
        Dispatcher d = new Dispatcher(prefs, 2);

        Object[][] events = {
                {10 * 60L, new Notification("order-1:shipped", "u1", Channel.PUSH, Priority.NORMAL, "Shipped")},
                {10 * 60L + 1, new Notification("order-1:shipped", "u1", Channel.PUSH, Priority.NORMAL, "Shipped")},
                {10 * 60L + 2, new Notification("promo-77:u1", "u1", Channel.SMS, Priority.PROMO, "Sale")},
                {10 * 60L + 5, new Notification("like-5:u1", "u1", Channel.PUSH, Priority.NORMAL, "New like")},
                {10 * 60L + 9, new Notification("like-6:u1", "u1", Channel.PUSH, Priority.NORMAL, "New like")},
                {11 * 60L + 1, new Notification("like-7:u1", "u1", Channel.PUSH, Priority.NORMAL, "New like")},
                {23 * 60L + 30, new Notification("promo-78:u2", "u2", Channel.PUSH, Priority.PROMO, "Sale")},
                {23 * 60L + 31, new Notification("otp-9:u2", "u2", Channel.SMS, Priority.CRITICAL, "OTP 4821")},
        };
        for (Object[] e : events) {
            d.setClock((Long) e[0]);
            Notification n = (Notification) e[1];
            System.out.printf("t=%02d:%02d %-16s -> %s%n", (Long) e[0] / 60, (Long) e[0] % 60,
                    n.idempotencyKey(), d.handle(n));
        }
    }
}
```

```output
t=10:00 order-1:shipped  -> SEND via PUSH
t=10:01 order-1:shipped  -> DROP duplicate
t=10:02 promo-77:u1      -> DROP opted out
t=10:05 like-5:u1        -> SEND via PUSH
t=10:09 like-6:u1        -> DROP rate limited
t=11:01 like-7:u1        -> SEND via PUSH
t=23:30 promo-78:u2      -> DEFER until 6:00
t=23:31 otp-9:u2         -> SEND via SMS
```

Dhyan do: OTP (CRITICAL) raat 23:31 pe bhi gaya aur SMS opt-out hota tab bhi jaata, jabki promo defer hua. 11:01 wala like isliye gaya kyunki 10:00 wala send ab 60-minute window se bahar hai. Production mein `seenKeys` Redis `SET NX EX` hota hai aur `sentTimes` Redis sorted set, par logic yahi hai.

### 4. Retries, dedup aur idempotency

Distributed system mein har step pe retry hoga: calling service retry karegi, Kafka at-least-once deliver karega, worker provider call ke baad crash ho sakta hai. Toh **duplicates teen jagah se aate hain**, aur teen jagah rokne padte hain:

| Layer | Duplicate kaise aata hai | Rok kaise |
|---|---|---|
| API ingest | Caller ka timeout + retry | `Idempotency-Key` → same `notificationId` return ([hld-17](#/topic/hld-17)) |
| Orchestrator | Kafka redelivery | `notificationId` deterministic, delivery job id = `notificationId:channel`; processing idempotent |
| Channel worker | Provider call ho gayi, ack se pehle crash | `SET dedup:{id}:{channel} NX` before send; provider-side collapse ids |

```mermaid
sequenceDiagram
    participant W as Push worker
    participant R as Redis
    participant P as FCM / APNs
    participant D as Deliveries DB
    W->>R: SET dedup:ntf_9:PUSH NX EX 86400
    R-->>W: OK (first time)
    W->>P: send(token, payload, collapseId=ntf_9)
    P-->>W: 200 accepted
    W->>D: status = SENT, provider_msg_id
    Note over W,R: Redelivered job: SET NX fails -> skip send
```

Ek honest baat jo interviewer ko achhi lagti hai: **phone tak exactly-once guarantee nahi hai.** Worker ne provider ko bheja, response aane se pehle crash, toh hum nahi jaante gaya ya nahi. Dedup key pehle set kiya toh ye message shayad kabhi na jaaye (at-most-once); baad mein set kiya toh shayad do baar (at-least-once). Common choice: **P0 (OTP) at-least-once** (do OTP SMS behtar hai zero se), **P2 marketing at-most-once leaning** (duplicate promo spam lagta hai). Push ke liye collapse id duplicate ko device pe replace karwa deta hai.

**Retry policy**: error ko classify karo, sab pe retry mat karo.

| Error | Example | Action |
|---|---|---|
| Transient | 5xx, timeout, connection reset | Retry with exponential backoff + jitter (1 s, 4 s, 16 s...), max N |
| Throttled | 429 / quota exceeded | Backoff, worker rate kam karo, provider ka `Retry-After` respect |
| Invalid recipient | Push token unregistered / invalid, email hard bounce, invalid number | **No retry**, device token deactivate / email suppress list |
| Permanent payload error | Template render fail, payload too large | No retry, DLQ + alert |

Max retries ke baad **DLQ**, dashboard pe, replay tool ke saath. P0 ke liye retries chhote aur tez, saath mein **channel fallback** (push 30 s mein deliver/ack nahi hua → SMS).

### 5. Third-party providers aur failover

**Push**:

- **APNs** (Apple): HTTP/2 API, token-based auth (signing key se JWT) ya certificate. Response mein `410 Unregistered` aaye toh token hata do.
- **FCM** (Google, Android + web): HTTP v1 API with OAuth2 service-account tokens. Purane legacy FCM APIs deprecate karke band kar diye gaye hain, naya integration HTTP v1 pe hi karo.
- Push token app reinstall / update pe badal jaata hai, isliye app har launch pe token register kare aur `last_seen_at` update ho. Stale tokens (months se unused) clean karo.
- APNs aur FCM dono reliably "delivered to device" receipt nahi dete. Asli delivery tracking ke liye **app khud ack bheje** (notification receive / open pe ek analytics event).

**SMS**: SMS gateways / aggregators (global aur regional) operators tak message pahunchate hain. Ek provider pe depend mat karo:

- **Multiple providers**, routing table: country, cost, recent success rate, latency ke hisaab se.
- Har provider ke aage **circuit breaker** ([hld-21](#/topic/hld-21)): error rate threshold cross → open, traffic doosre provider pe.
- Delivery receipts (DLR) webhook se aate hain; DLR rate gira toh provider ko automatically demote.
- OTP ke liye provider failover fast hona chahiye; duplicate OTP ka risk accept (dono valid ho sakte hain ya naya OTP purane ko invalid kare).

**Email**: SES / SendGrid / Mailgun jaise providers. Deliverability ka khel: SPF, DKIM, DMARC records, dedicated IPs ka warm-up, bounces aur spam complaints pe suppression list (bar bar bounce wale address pe bhejna sender reputation girata hai). Transactional aur marketing email alag IPs / subdomains se, taaki promo ki complaints OTP email ko spam folder na bhejein.

```mermaid
flowchart LR
    W[SMS worker] --> RT{"Router: cost, health, country"}
    RT -->|primary| A["Gateway A (circuit closed)"]
    RT -->|"fallback if A open"| B["Gateway B"]
    A -.DLR webhook.-> T[Tracking]
    B -.DLR webhook.-> T
```

### 6. Delivery tracking aur analytics

Har delivery ka ek chhota state machine:

```text
ACCEPTED -> QUEUED -> SENT (provider accepted) -> DELIVERED (receipt / app ack) -> OPENED / CLICKED
                 \-> SUPPRESSED (opt-out, cap, invalid token)      \-> FAILED (after retries) -> DLQ
```

- Status updates **events** hain (Kafka `delivery-events`), deliveries table mein upsert (latest status) + analytics store (ClickHouse / data warehouse) mein append.
- Out-of-order events aate hain (DELIVERED se pehle OPENED ka event pahunch gaya). Status ko "max rank wins" se update karo, timestamp se overwrite mat karo.
- Open / click tracking: email mein tracking pixel aur redirect links, push mein app ka open event. Inse campaign dashboards: sent, delivered %, open %, CTR, unsubscribe rate.
- Support use case: "user bolta hai OTP nahi aaya": `user_notifications` se uske last 24 h ke sends, provider msg id, DLR status ek query mein.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Ingest | Synchronous send in the API call | Accept + queue (202) | **Queue**: caller fast, durable, retries and spikes absorbed |
| Queue layout | One shared queue | Topic per channel × priority | **Per channel × priority**: no head-of-line blocking, failure isolation, separate scaling |
| Delivery semantics | At-least-once | At-most-once | **Per priority**: P0 at-least-once (missing OTP is worse), P2 lean at-most-once + collapse ids |
| Dedup store | DB unique constraint | Redis SET NX with TTL | **Redis** for hot path (fast, TTL), DB unique key on (request_key) for ingest idempotency |
| Providers | Single provider per channel | Multiple with routing + circuit breakers | **Multiple** for SMS/email (outages, cost, country coverage); push has only APNs/FCM anyway |
| Templates | Callers send final text | Template id + params | **Templates**: localization, legal text, SMS registration, copy changes without deploys |
| Status store | Relational | Cassandra + analytics warehouse | **Cassandra** for ~1 TB/day writes, warehouse for dashboards |

## Failures, bottlenecks and scaling

**10× scale (10B/day, 1M/s peaks)**: Kafka partitions aur worker pools badhao (stateless, easy); provider limits asli bottleneck honge → more provider accounts / contracts, aur campaigns ko lambi window mein spread karo. Preferences cache hit ratio high rakho. Deliveries store ka retention chhota karo, purana data warehouse mein.

**Failure scenarios**:

| Failure | Impact | Recovery |
|---|---|---|
| SMS gateway down | SMS fail | Circuit breaker → fallback gateway; P0 jobs pehle |
| APNs / FCM slow | Push latency badhi | Retries with backoff, worker concurrency limit, alert; P0 ko SMS fallback |
| Campaign spike | Queues bhar gaye | Campaign throttled feed; P0 topics alag, unaffected; P2 delay ok |
| Redis (dedup) down | Duplicate risk | Fail-open for P0 (send anyway), fail-closed / pause for P2 |
| Orchestrator bug renders wrong text | Lakhon galat messages | Template versioning + canary send (pehle 1% users), kill switch per campaign |
| Webhook flood from provider | Tracking lag | Webhook endpoint sirf queue mein likhe, processing async |
| Bad device tokens pile up | Wasted calls | Invalid-token responses pe immediate deactivate, periodic cleanup |

**Kill switch**: har campaign aur har template pe ek "stop" button jo turant sending band kare. Galat marketing message 1 crore logon ko jaane se pehle rokna sabse important operational feature hai.

**Monitoring**:

- Per channel × priority: queue lag, send rate, success rate, p99 end-to-end latency (accept → SENT).
- P0 OTP ka end-to-end latency aur DLR success rate (alert on drop).
- Provider error rates, circuit breaker state, 429 count.
- Suppression reasons breakdown (opt-out, cap, invalid token) — sudden spike = bug.
- DLQ size.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify channels, transactional vs marketing, scale, latency for OTP, guarantees, user prefs |
| 5–9 | Estimates: ~10K/s avg, ~100K/s peaks, 1 TB/day log, SMS cost |
| 9–13 | APIs: send with idempotency key (202), campaign, prefs, device register, webhooks |
| 13–17 | Data model: templates, prefs, devices, deliveries, inbox, dedup in Redis |
| 17–25 | High-level: API → Kafka → orchestrator → channel × priority topics → workers → providers → tracking |
| 25–38 | Deep dives: priority isolation, retries + dedup (exactly-once to phone impossible), provider failover, prefs/quiet hours/caps |
| 38–43 | Failures, kill switch, monitoring |
| 43–45 | Recap |

**L4 answer must cover**: async queue-based design, separate channel workers, templates + preferences, retries with backoff and DLQ, idempotency key at ingest, third-party providers as external dependencies.

**L5 signals**: priority isolation with separate topics/pools, dedup at multiple layers with an honest at-least-once vs at-most-once choice per priority, error classification for retries, multi-provider routing with circuit breakers and DLR-based health, frequency caps vs provider throttling vs caller quotas, digest/collapse, campaign throttling and kill switch, delivery state machine with out-of-order events.

**Common follow-ups**:

- *"OTP push pe bheja, user offline hai?"* Push deliver/ack timeout (jaise 30 s) ke baad SMS fallback; OTP ke liye SMS hi primary bhi ho sakta hai.
- *"User ne 10 devices pe login kiya hai?"* Sab active tokens pe bhejo (ya last-active device pe, product decision); in-app read state sync karo taaki ek pe read = sab pe read.
- *"Ek service bug se loop mein 1 crore requests bhej rahi hai?"* Per-caller quota at API, per-user frequency cap, dedup; anomaly alert.
- *"Notification user ke timezone mein 9 AM pe?"* Scheduler timezone buckets mein release karta hai; user ka timezone preferences mein.
- *"Order matters?"* Partition by userId; aur "shipped" se pehle "delivered" na jaaye iske liye event version / sequence check.

## Quick recap

- Notification platform = **accept fast (202) → Kafka → orchestrator → channel × priority queues → workers → providers → tracking**.
- Priority isolation: P0 (OTP, security) ke alag topics aur workers; marketing throttled aur capped.
- Orchestrator: preferences (category × channel), quiet hours (user timezone), frequency caps, template render (versioned, localized).
- Duplicates teen jagah se: ingest (idempotency key), Kafka redelivery (deterministic ids), worker crash (Redis `SET NX` + collapse ids). Phone tak exactly-once possible nahi.
- Retries: classify errors; transient pe backoff + jitter, invalid token pe deactivate, permanent pe DLQ.
- Providers: APNs/FCM for push; multiple SMS/email providers with routing, circuit breakers, DLR-based health.
- Tracking: delivery state machine, events → status store + analytics; out-of-order safe updates.
- Ops: campaign throttling, canary, kill switch, P0 latency alerts.

::: card
@q Notification system ka high-level flow kya hai?
@a Caller send API ko templateId + params + idempotency key bhejta hai, API Kafka mein likh ke 202 deta hai. Orchestrator preferences, quiet hours, caps check karke template render karta hai aur har channel ke liye job channel × priority topic mein daalta hai. Channel workers provider (APNs/FCM, SMS gateway, email provider) ko call karte hain, receipts tracking service se status store aur analytics mein jaate hain.
:::

::: card
@q OTP aur marketing notifications ek hi queue mein kyun nahi?
@a Head-of-line blocking: 5 crore promo emails ke peeche OTP atak jaayega. Alag topics aur dedicated worker pools (bulkhead) se P0 hamesha fast chalta hai, P2 throttle aur delay ho sakta hai. Failure isolation bhi milta hai: SMS provider down ho toh push nahi rukta.
:::

::: card
@q Notification system mein duplicates kahan kahan se aate hain aur kaise rokte ho?
@a Teen jagah: caller retry (idempotency key se same notificationId), Kafka redelivery (deterministic job id notificationId:channel, idempotent processing), worker crash after provider call (Redis SET NX dedup key with TTL, plus APNs/FCM collapse id). Phone tak exactly-once possible nahi, toh priority ke hisaab se at-least-once ya at-most-once lean chuno.
:::

::: card
@q Retry policy kaisi honi chahiye?
@a Errors classify karo. Transient (5xx, timeout) pe exponential backoff + jitter, max attempts. 429 pe Retry-After respect aur rate kam. Invalid token / hard bounce pe retry nahi, token deactivate ya email suppress. Permanent payload errors aur max retries ke baad DLQ + alert + replay tool.
:::

::: card
@q Third-party SMS provider down ho jaaye toh?
@a Multiple providers rakho, router cost, country aur health ke hisaab se chune. Har provider ke aage circuit breaker; error rate badha toh open, traffic fallback provider pe. DLR (delivery receipt) rate se health track karo. OTP ke liye failover fast, chahe kabhi duplicate OTP chala jaaye.
:::

::: card
@q User preferences ka check kis order mein karte ho?
@a Global unsubscribe (P0 security exempt) → category × channel enabled → channel possible hai (active token, verified email) → quiet hours user ke timezone mein (P1/P2 defer) → frequency cap (P2 drop ya digest). Preferences Redis mein cached, change pe fast invalidate.
:::

::: card
@q Frequency cap, provider throttling aur caller quota mein fark?
@a Frequency cap user ke liye hai (max 3 promo push/day). Provider throttling provider ke limit aur cost ke liye hai (gateway A ko max 500/s). Caller quota platform ki safety ke liye (ek buggy service flood na kare). Teeno alag jagah lagte hain: orchestrator, channel worker, API gateway.
:::

::: card
@q Templates kyun use karte ho, callers seedha text kyun nahi bhejte?
@a Copy change bina deploy, localization ek jagah, legal text (unsubscribe) consistent, channel-wise formats (SMS 160 chars, push title), aur kuch regions mein SMS templates pre-registered hone chahiye (India mein DLT). Templates versioned hon taaki chalte campaign ka text beech mein na badle. Engine logic-less rakho.
:::

::: card
@q Push notification delivered hua ya nahi, kaise pata chalega?
@a APNs/FCM accept kar lete hain, par reliable per-device delivery receipt nahi dete. Isliye app khud receive/open pe ack event bhejta hai. SMS ke liye gateways DLR webhook dete hain, email ke liye bounce/complaint webhooks aur open pixel. Sab events tracking service mein state machine update karte hain.
:::

::: card
@q 5 crore users ka campaign OTP ko slow na kare, iske liye kya karoge?
@a Campaign service segment ko chunks mein todke throttled rate pe P2 topics mein daalta hai; P0 ke topics aur workers alag hain. Providers ke limits respect hote hain. Canary (pehle 1%) aur kill switch se galat campaign turant roka ja sake.
:::

::: card
@q Delivery status events out of order aayein toh?
@a Status ko rank wale state machine se update karo (ACCEPTED < QUEUED < SENT < DELIVERED < OPENED), "higher rank wins", sirf timestamp se overwrite nahi. Terminal FAILED/SUPPRESSED alag handle. Events idempotent process karo kyunki providers webhooks retry karte hain.
:::

::: quiz
@q Notification API ne request accept karke Kafka mein likha. Caller ko kya return karna sahi hai?
@options
- 200 OK with "DELIVERED"
- 202 Accepted with notificationId
- 201 Created with delivery receipt
- Kuch nahi, caller poll kare
@answer 2
@explain Delivery async hai. 202 Accepted batata hai ki request durable ho gayi aur baad mein process hogi; notificationId se status check kar sakte ho.
:::

::: quiz
@q Marketing blast ke dauran OTP late aa rahe hain. Sabse sahi fix kya hai?
@options
- Kafka partitions double karo
- OTP ko alag priority topic aur dedicated worker pool do
- Marketing messages delete karo
- OTP ko email se bhejo
@answer 2
@explain Problem head-of-line blocking hai. Priority isolation (alag topics + bulkhead worker pools) se P0 traffic campaign se independent ho jaata hai.
:::

::: quiz
@q Push worker ne FCM ko message bheja, response aane se pehle crash ho gaya. Kya guarantee de sakte ho?
@options
- Exactly-once delivery hamesha
- Ya toh at-least-once (duplicate possible) ya at-most-once (miss possible), choose per priority
- Message definitely lost hai
- Message definitely delivered hai
@answer 2
@explain External side effect ke saath exactly-once possible nahi. P0 ke liye at-least-once, P2 ke liye at-most-once lean karte hain; collapse ids duplicates ko device pe replace karwa dete hain.
:::

::: quiz
@q APNs ne kisi token ke liye "unregistered" (410) error diya. Kya karoge?
@options
- Exponential backoff se retry
- Turant SMS bhejo
- Retry nahi, device token deactivate karo
- Notification DLQ mein daal ke replay karo
@answer 3
@explain Ye permanent recipient error hai: app uninstall ho gaya ya token badal gaya. Retry bekaar hai; token deactivate karo taaki aage calls waste na hon.
:::

::: quiz
@q User ke liye "max 3 promotional push per day" kis cheez ka example hai?
@options
- Provider throttling
- Caller quota
- User-level frequency cap
- Circuit breaker
@answer 3
@explain Frequency cap user experience ke liye hai, per user per category per channel. Provider throttling aur caller quota alag concerns hain.
:::

::: quiz
@q Quiet hours (22:00–07:00) ke dauran ek login security alert aaya. Kya hona chahiye?
@options
- Subah 7 baje tak defer
- Drop kar do
- Turant bhejo, P0 quiet hours bypass karta hai
- Sirf email pe bhejo
@answer 3
@explain Security alerts aur OTP critical hain; quiet hours aur frequency caps P1/P2 ke liye hain. P0 ko defer karna user ki security ke khilaaf hai.
:::

::: quiz
@q SMS ke liye multiple gateways aur circuit breaker kyun?
@options
- SMS free ho jaata hai
- Ek gateway ka outage ya degradation saare SMS na roke, aur cost/country ke hisaab se routing ho sake
- APNs ko SMS chahiye
- Duplicate SMS rokne ke liye
@answer 2
@explain Third-party providers fail ya slow hote hain. Routing + circuit breaker unhealthy gateway se traffic hata deta hai, aur multiple contracts cost aur coverage dono improve karte hain.
:::
