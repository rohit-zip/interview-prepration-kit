# Real-time: WebSockets, SSE & long polling

[hld-01](#/topic/hld-01) mein humne dekha ki HTTP ek **request/response** protocol hai: client poochta hai, server jawab deta hai. Server kabhi khud se baat shuru nahi karta. Lekin aadhe interesting design problems mein yahi chahiye: WhatsApp pe naya message, Swiggy pe "order out for delivery", Uber pe driver ki gaadi map pe chalti hui, ChatGPT ka jawab word by word aata hua. Is chapter mein dekhenge ki server "push" kaise karta hai, chaar techniques (short polling, long polling, SSE, WebSockets) mein se kab kya chunna hai, aur sabse important: **lakhon persistent connections ko scale kaise karte hain**, kyunki interview mein asli marks wahin milte hain.

## Problem: server khud baat kaise shuru kare?

HTTP mein initiative hamesha client ke paas hai. Server ke paas user ke liye naya data aaya, par client ne poocha hi nahi, toh server bhejega kahan? Real-time features ka poora khel isi ek sawaal ka jawab hai.

| Use case | Data kis direction mein | Kitna fresh chahiye | Example |
|---|---|---|---|
| Chat | Dono taraf, bahut frequent | < 1 second | WhatsApp, Slack |
| Notifications | Server → client, kabhi kabhi | Kuch seconds chalega | "Your order is shipped" |
| Live scores / stock ticker | Server → client, lagatar | ~1 second | Cricbuzz, Zerodha Kite |
| Ride tracking | Driver → server → rider | 2–5 seconds | Uber, Ola, Swiggy delivery |
| Collaborative editing | Dono taraf, har keystroke | < 1 second | Google Docs, Figma |
| LLM token streaming | Server → client, ek response ke andar | Har token turant | ChatGPT, Claude |

Chaar main techniques hain, simple se complex ki taraf:

1. **Short polling**: client har few seconds poochta hai "kuch naya?"
2. **Long polling**: client poochta hai, server tab tak jawab rok ke rakhta hai jab tak kuch naya na aaye.
3. **SSE (Server-Sent Events)**: ek HTTP response jo khatam hi nahi hota, server usme events likhta rehta hai.
4. **WebSocket**: ek alag protocol, ek persistent full-duplex connection jisme dono taraf kabhi bhi message bhej sakte hain.

Inke alawa do cheezein side mein: **mobile push notifications** (jab app background mein ho) aur **WebTransport** (naya, HTTP/3 pe). Server-to-server push ke liye **webhooks** hote hain, unki detail [hld-02](#/topic/hld-02) mein hai.

## Short polling

Sabse seedha tareeka: client ek timer lagata hai aur har N seconds pe normal HTTP request bhejta hai.

```js
// Ask the server every 5 seconds whether anything changed.
setInterval(async () => {
  const res = await fetch(`/api/notifications?since=${lastSeenId}`);
  const items = await res.json();
  if (items.length) { render(items); lastSeenId = items[items.length - 1].id; }
}, 5000);
```

Simple hai, har server, proxy aur CDN ke saath chalta hai, aur server stateless rehta hai. Problem hai **cost aur latency**:

| Cheez | Calculation |
|---|---|
| Users online | 10 lakh (1M) |
| Poll interval | 5 seconds |
| Server pe QPS | 1,000,000 / 5 = **2,00,000 requests/second** |
| Naya data kitni baar | Maan lo har user ko ~1 message per minute |
| Useful responses | Sirf ~8% (5 s / 60 s), **~92% responses khaali** |
| Latency | Average 2.5 s, worst case 5 s (poll ke beech mein aaya message wait karega) |

Interval chhota karo toh latency kam par QPS aur badhega; bada karo toh QPS kam par latency badhegi. Har request pe headers, auth check, TLS record overhead, aur aksar ek DB/cache query bhi. Mobile pe har poll radio jagata hai, battery khaata hai.

**Kab theek hai**: updates rare hain aur thodi der chalegi (dashboard jo har 30–60 s refresh hota hai, "build status" page, admin panel), ya users kam hain. Simplicity ki value underrated hai.

## Long polling

Long polling short polling ka smart version hai: client request bhejta hai, aur **server turant khaali jawab nahi deta**. Wo request ko hold karke rakhta hai jab tak (a) naya data aa jaaye, ya (b) timeout ho jaaye (jaise 25–30 s). Response milte hi client turant agli request bhej deta hai.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: GET /messages?after=41
    Note over S: Kuch naya nahi, request hold karo
    Note over S: 12 s baad message 42 aaya
    S-->>C: 200 with message 42
    C->>S: GET /messages?after=42
    Note over S: 30 s tak kuch nahi aaya
    S-->>C: 204 No Content (timeout)
    C->>S: GET /messages?after=42
```

Fayda: message aate hi client tak pahunchta hai (near real-time), aur khaali responses bahut kam ho jaate hain. Sab kuch normal HTTP hai, toh har proxy aur firewall se nikal jaata hai. Purane zamane mein (2008–2012) Facebook chat aur Gmail jaise products isi pe chalte the, aur aaj bhi ye ek reliable **fallback** hai.

### Gaps aur duplicates: cursor zaroori hai

Ek response aane aur agli request pahunchne ke beech ek chhota sa window hota hai. Us waqt aaya message kahan jaayega? Aur agar response network mein kho gaya toh?

Isliye long polling hamesha **cursor** ke saath karo: client batata hai "mere paas id 42 tak sab hai" (`?after=42`). Server ek buffer ya durable store se usse aage ke saare messages deta hai. Isse:

- **Gap nahi hota**: beech mein aaye messages agli request mein mil jaate hain.
- **Duplicate handle hota hai**: response kho gaya aur client ne same cursor se dobara poocha, toh same messages dobara aayenge, aur client unhe message id se dedupe kar leta hai.

Cursor ke bina long polling "kabhi kabhi message gayab" wala bug deta hai jo production mein pakadna bahut mushkil hai.

### Timeouts aur proxies

Beech mein jitne bhi proxies hain (corporate proxy, load balancer, nginx), sabka apna idle/read timeout hota hai. nginx ka `proxy_read_timeout` default 60 s hai, AWS ALB ka idle timeout bhi default 60 s. Agar tumhara server request 90 s hold karega toh proxy beech mein hi connection kaat dega aur client ko 504 milega. Rule: **long-poll timeout saare proxies ke timeout se kam rakho** (typically 20–30 s).

### Server pe cost

Har waiting client ek open HTTP request hai. Classic thread-per-request server (Tomcat with platform threads) mein 10,000 waiting clients = 10,000 blocked threads, jo memory kha jaate hain. Solution: async request handling (Servlet async, Spring ka `DeferredResult`), reactive stack (WebFlux), ya Java 21+ ke **virtual threads**, jisme blocked thread sasta hai.

Aur ek catch: agar "kis client ke liye kaunse messages pending hain" wali state server ki memory mein hai, toh client ki agli request **usi server** pe aani chahiye (sticky routing). Better design: pending messages shared store (Redis, DB) mein rakho, taaki koi bhi server request handle kar sake.

## Server-Sent Events (SSE)

SSE ka idea: client ek normal HTTP GET bhejta hai, server `Content-Type: text/event-stream` ke saath response shuru karta hai, aur **response ko kabhi khatam nahi karta**. Jab bhi kuch naya ho, server usi open response mein ek "event" likh deta hai. Ek request, bahut saare events.

SSE HTML Living Standard ka hissa hai, saare modern browsers mein `EventSource` API built-in hai, aur ye plain HTTP hai, toh koi naya protocol nahi.

### Wire format

Text-based, line-by-line format. Har event ek **blank line** pe khatam hota hai:

```text
retry: 5000

id: 101
event: order_status
data: {"orderId": 9876, "status": "SHIPPED"}

id: 102
data: pehli line
data: doosri line

: keep-alive
```

| Field | Matlab |
|---|---|
| `data:` | Event ka payload. Kai `data:` lines hon toh newline se jud jaati hain |
| `event:` | Event ka naam (type). Na ho toh default type `message` |
| `id:` | Event id. Browser isse "last seen" ki tarah yaad rakhta hai |
| `retry:` | Reconnect se pehle kitne milliseconds ruke |
| `:` se shuru line | Comment, browser ignore karta hai. Heartbeat ke liye use hota hai |

### Browser client

```js
const es = new EventSource('/api/orders/9876/events', { withCredentials: true });

es.addEventListener('order_status', e => {
  const msg = JSON.parse(e.data);
  renderStatus(msg);
});

es.onmessage = e => console.log('default event', e.data);   // events without "event:"
es.onerror = () => console.log('connection lost, browser will retry by itself');
```

### Auto-reconnect aur resume: SSE ka superpower

Connection toota (Wi-Fi switch, server restart) toh **browser khud reconnect karta hai**, `retry:` jitna wait karke. Aur reconnect request mein browser `Last-Event-ID: 102` header bhejta hai. Server us id ke baad ke events replay kar deta hai, aur client ko gap pata bhi nahi chalta. Ye resume logic WebSocket mein tumhe khud likhna padta hai, SSE mein free milta hai. Bas server ko events id ke saath kuch der tak store karne padte hain.

### Limitations

- **One-way**: sirf server → client. Client ko kuch bhejna hai toh normal HTTP POST karo. Notifications, feeds, dashboards ke liye ye bilkul theek hai, kyunki wahan upstream traffic kam hota hai.
- **Sirf text (UTF-8)**: binary bhejna hai toh base64 karo (33% overhead). Zyada binary hai toh WebSocket.
- **`EventSource` sirf GET karta hai aur custom headers set nahi kar sakta**: `Authorization: Bearer ...` nahi bhej sakte. Cookies (`withCredentials`) chalti hain. Token chahiye toh `fetch()` + streaming body reader use karo (neeche LLM wala section).
- **HTTP/1.1 pe 6 connections ka limit**: browsers ek origin ke liye ~6 parallel HTTP/1.1 connections kholte hain. Har SSE stream ek connection permanently le leta hai, toh user ne 6 tabs khole aur saari connections SSE ne le li, baaki requests atak jaati hain. **HTTP/2 pe ye problem nahi**: saare streams ek hi connection pe multiplex hote hain (default ~100 concurrent streams). Isliye SSE ko HTTP/2 ke saath serve karo.

::: warn
Proxies aur SSE: kuch proxies response ko **buffer** karte hain (poora response aane ka wait), jisse events client tak der se ya ek saath pahunchte hain. nginx ke peeche SSE serve kar rahe ho toh `proxy_buffering off` (ya response header `X-Accel-Buffering: no`), `Cache-Control: no-cache`, aur response compression mein buffering band karo. Aur har 15–30 s ek comment line (`: ping`) bhejo, taaki idle timeout connection na kaate.
:::

### LLM token streaming: SSE ka sabse famous use

ChatGPT ya Claude ka jawab word by word aata hai. Model ek ek token generate karta hai, aur poora jawab banne mein 10–30 seconds lag sakte hain. Poore jawab ka wait karna bura UX hai, isliye tokens aate hi bhej diye jaate hain.

OpenAI aur Anthropic jaise LLM APIs `stream: true` dene pe response **SSE format** mein bhejte hain: har chunk ek `data:` event (Anthropic named events bhi use karta hai jaise `content_block_delta`, `message_stop`). SSE kyun, WebSocket kyun nahi?

- Ye ek **request ka streaming response** hai, conversation nahi. Prompt ek baar jaata hai (POST), tokens ek direction mein aate hain. One-way stream ke liye SSE perfect fit hai.
- Plain HTTP hai: existing load balancers, API gateways, auth, rate limiting, logging sab bina badlaav kaam karte hain.
- Stateless servers: har stream ek normal request hai, koi long-lived session registry nahi.
- User ne "Stop" dabaya? Client connection close kar deta hai, server generation rok deta hai.

Browser mein yahan `EventSource` use nahi hota (POST aur `Authorization` header chahiye). Client `fetch()` se POST karta hai aur `response.body.getReader()` se stream padhke `data:` lines parse karta hai. Format SSE ka, client fetch ka.

## WebSockets

WebSocket (RFC 6455) ek alag protocol hai jo **ek TCP connection pe full-duplex, low-overhead messaging** deta hai: dono taraf kabhi bhi, kitne bhi messages bhej sakte hain, bina request/response ke. Chat, multiplayer games, collaborative editing, trading terminals isi pe chalte hain.

### Handshake: HTTP se shuru, phir protocol switch

WebSocket ki shuruaat ek normal HTTP/1.1 request se hoti hai, taaki ye ports 80/443 aur existing infrastructure use kar sake:

```http
GET /chat HTTP/1.1
Host: chat.example.com
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
Sec-WebSocket-Protocol: v12.stomp
Origin: https://app.example.com
```

```http
HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
Sec-WebSocket-Protocol: v12.stomp
```

- **`101 Switching Protocols`**: iske baad is TCP connection pe HTTP khatam, WebSocket frames shuru.
- **`Sec-WebSocket-Key` / `Accept`**: client random key bhejta hai, server usme ek fixed GUID (`258EAFA5-E914-47DA-95CA-C5AB0DC85B11`) jodke SHA-1 leta hai aur base64 karke wapas bhejta hai. Ye security nahi hai, bas proof hai ki server sach mein WebSocket samajhta hai (koi confused HTTP server ya cache galti se "haan" na bol de).
- **`Sec-WebSocket-Protocol`**: subprotocol negotiation. WebSocket sirf "messages ki pipe" deta hai; message ka format kya hoga, ye subprotocol batata hai: STOMP (Spring mein common), MQTT over WebSocket (IoT), `graphql-transport-ws` (GraphQL subscriptions).
- URL scheme: `ws://` (plain, port 80) aur `wss://` (TLS ke andar, port 443). **Production mein hamesha `wss://`**: encryption toh hai hi, saath mein purane corporate proxies encrypted traffic ko chhedte nahi, toh connection zyada reliably banta hai.

### Frames

Handshake ke baad data **frames** mein jaata hai. Frame header sirf **2–14 bytes** ka hota hai, jabki ek HTTP request ke headers aaram se 500 bytes se 2 KB tak ke hote hain. Chhote, frequent messages (chat, game state, cursor position) ke liye ye bahut bada fark hai.

| Opcode | Frame | Kaam |
|---|---|---|
| `0x1` | Text | UTF-8 text message (JSON yahin) |
| `0x2` | Binary | Raw bytes (protobuf, audio, images) |
| `0x0` | Continuation | Bade message ke agle tukde (fragmentation) |
| `0x8` | Close | Connection band karne ka handshake, code + reason ke saath |
| `0x9` / `0xA` | Ping / Pong | Liveness check; ping ka jawab pong |

Do kaam ki baatein:

- **Client → server frames hamesha masked hote hain** (random 4-byte key se XOR). Reason security hai: malicious JavaScript aise bytes na bana sake jo beech ke kisi purane proxy ko HTTP request jaise lagein aur uska cache poison kar dein. Server → client frames masked nahi hote.
- **Compression**: `permessage-deflate` extension (RFC 7692) messages compress karta hai. Text-heavy traffic mein bandwidth bachata hai, par har connection pe compression context ki memory lagti hai, toh lakhon connections pe soch ke on karo.

### Close codes

| Code | Matlab |
|---|---|
| 1000 | Normal closure |
| 1001 | Going away: server shut down ho raha hai ya browser tab band hua |
| 1006 | Abnormal closure: **wire pe kabhi nahi bheja jaata**. Matlab connection bina close frame ke toot gaya (network gaya, process crash) |
| 1008 | Policy violation (jaise auth fail) |
| 1009 | Message too big |
| 1011 | Server pe unexpected error |
| 1012 | Service restart: thodi der mein reconnect karo |
| 1013 | Try again later: abhi overloaded hoon |
| 4000–4999 | Apps ke private codes |

Client side pe 1006 sabse common dikhega, aur uska matlab hai "kuch toh toota, kya toota pata nahi". Reconnect logic isi ke liye hai.

### Browser client

```js
const ws = new WebSocket('wss://chat.example.com/ws?ticket=7f3a9c');   // short-lived ticket

ws.onopen = () => ws.send(JSON.stringify({ type: 'resume', lastSeq: 1042 }));
ws.onmessage = e => handleMessage(JSON.parse(e.data));
ws.onclose = e => scheduleReconnect(e.code);   // 1006 = dropped without a close frame
```

Browser ki WebSocket API mein **ping bhejne ka koi method nahi** hai: browser server ke ping ka pong khud de deta hai, par app khud ping frame nahi bhej sakta. Isliye bahut saari apps apna application-level heartbeat message (`{"type":"ping"}`) bhejti hain.

### Auth aur Origin check

- Browser ka `new WebSocket()` custom headers set nahi karne deta, toh `Authorization: Bearer ...` nahi ja sakta. Options: (1) cookies (handshake ke saath apne aap jaati hain), (2) URL mein **short-lived, single-use ticket**: pehle normal authenticated HTTP call se 30-second wala ticket lo, phir usse connect karo. Long-lived JWT URL mein mat daalo, URLs logs mein chhap jaate hain. (3) Connect ke baad pehla message auth wala, aur tab tak kuch mat bhejo.
- **Origin check zaroori hai.** WebSocket handshake pe browser cookies bhejta hai aur CORS jaisa koi protection nahi lagta. Koi malicious site `evil.com` tumhare user ke browser se tumhare server pe socket khol sakti hai aur user ki cookies ke saath andar aa jaayegi. Isko **Cross-Site WebSocket Hijacking (CSWSH)** kehte hain. Fix: handshake mein `Origin` header ko allowlist se match karo.

::: note
**WebSocket over HTTP/2 aur HTTP/3**: RFC 8441 (HTTP/2) aur RFC 9220 (HTTP/3) "extended CONNECT" se WebSocket ko ek multiplexed connection ke ek stream pe chalane dete hain. Browsers mein support hai, par servers, proxies aur load balancers mein support uneven hai, isliye practice mein zyada tar deployments abhi bhi HTTP/1.1 Upgrade wala classic WebSocket hi chalate hain. Interview mein bas itna bolna kaafi hai ki "ye exist karta hai".
:::

::: note
**Socket.IO** plain WebSocket nahi hai: ye apna protocol hai jo pehle long polling se connect karta hai aur phir WebSocket pe upgrade karta hai, saath mein rooms, auto-reconnect aur acks deta hai. Plain WebSocket client Socket.IO server se baat nahi kar sakta. Spring ki duniya mein isi tarah ka fallback **SockJS** deta tha.
:::

## WebTransport, mobile push aur webhooks

### WebTransport (naya, HTTP/3 pe)

WebTransport HTTP/3 (QUIC) ke upar bana browser API hai. Ek connection pe **multiple independent streams** (ek stream ka packet loss doosre ko nahi rokta) aur **unreliable datagrams** (UDP jaisa: kho gaya toh kho gaya, resend nahi) deta hai. Use cases: multiplayer games, live video/audio, jahan purana data dobara bhejna bekaar hai.

Status ke baare mein seedhi baat: spec abhi bhi standardization ke raste mein hai, Chrome aur Firefox ship karte hain, par sabhi browsers aur infrastructure (load balancers, proxies) mein support WebSocket jaisa universal nahi hai. Production mein use karo toh WebSocket fallback rakho. Interview mein ise "future direction" ki tarah mention karo, default choice ki tarah nahi.

### Mobile push: jab app background mein ho

Upar ki saari techniques tabhi kaam karti hain jab app chal rahi ho. iOS background mein app ko suspend kar deta hai, Android Doze mode network restrict kar deta hai, toh tumhara WebSocket mar jaata hai. Battery bachane ke liye OS **ek hi shared persistent connection** rakhta hai Apple ya Google ke servers se:

- **APNs** (Apple Push Notification service) iOS ke liye, **FCM** (Firebase Cloud Messaging) Android ke liye. Browsers ke liye **Web Push** (service worker + VAPID keys).
- Flow: tumhara server → APNs/FCM ki HTTP/2 API (device token ke saath) → OS ka shared connection → device.
- Limits: payload chhota (~4 KB), delivery **best-effort** (delay, coalesce ya drop ho sakti hai), ordering ki koi guarantee nahi.

Isliye push ko **"jaago aur sync karo" signal** ki tarah use karo, data pipe ki tarah nahi. Push bolta hai "3 new messages", user app kholta hai, app socket se connect hokar ya API se actual data laati hai.

### Webhooks

Ye server-to-server push hai: Razorpay payment complete hone pe tumhare server ke ek URL pe POST karta hai. Browser/mobile real-time se alag cheez hai, detail [hld-02](#/topic/hld-02) mein.

## Comparison: ek table mein sab

| | Short polling | Long polling | SSE | WebSocket |
|---|---|---|---|---|
| Direction | Client pull | Client pull (server delay karta hai) | Server → client | Dono taraf (full-duplex) |
| Transport | Normal HTTP | Normal HTTP | Ek lambi HTTP response | HTTP Upgrade, phir apna framing |
| Latency | Poll interval jitna | Near real-time | Real-time | Real-time |
| Reconnect / resume | N/A (har baar nayi request) | Khud likho (cursor) | Built-in (`retry`, `Last-Event-ID`) | Khud likho |
| Per-message overhead | Poore HTTP headers | Poore HTTP headers | Chhota (text lines) | Bahut chhota (2–14 byte header) |
| Binary data | Haan | Haan | Nahi (base64) | Haan |
| Browser support | Universal | Universal | Saare modern browsers | Saare modern browsers |
| Proxies / firewalls | Sabse friendly | Friendly (timeouts dhyan se) | Friendly (buffering dhyan se) | `wss://` pe mostly theek; kuch purane proxies todte hain |
| Server state | Stateless | Waiting requests | Open streams | Open stateful connections |
| Best for | Rare updates, simplest | Fallback, rare-ish updates | Notifications, feeds, dashboards, LLM streaming | Chat, games, collaborative editing |

## Decision guide

```mermaid
flowchart TD
    Q1{"Client ko bhi frequently bhejna hai?"} -->|Haan| WS[WebSocket]
    Q1 -->|Nahi, sirf server se updates| Q2{"Updates kitne frequent?"}
    Q2 -->|Lagatar ya kuch seconds mein| SSE[SSE]
    Q2 -->|Kabhi kabhi, der chalegi| LP[Long or short polling]
    Q3{"App background mein bhi?"} -->|Haan| PUSH["APNs / FCM push"]
```

- **Chat, multiplayer, collaborative editing** → WebSocket. Upstream bhi utna hi frequent hai jitna downstream.
- **Notifications, live feed, dashboard, order tracking page, LLM streaming** → SSE. One-way, plain HTTP, free reconnect.
- **Rare updates ya sabse simple solution** → polling. Long polling as fallback jab WebSocket/SSE block ho.
- **App background mein** → APNs/FCM push, aur foreground mein aate hi socket se sync.

Real products mix karte hain: WhatsApp foreground mein persistent connection, background mein push. Swiggy order page pe SSE ya polling, aur phone pe push.

::: tip
"Hamesha WebSocket" ek common galti hai. WebSocket ke saath stateful connections, custom reconnect, custom auth, LB configuration, sab aata hai. Agar data sirf server se client ja raha hai, SSE wahi kaam aadhi complexity mein karta hai. Interview mein bolo: "Ye one-way hai, toh SSE; agar baad mein typing indicators jaise upstream features aaye toh WebSocket pe shift karenge."
:::

::: note
HTTP/2 mein ek "server push" feature tha. Wo app events ke liye nahi tha, wo browser ko CSS/JS jaise resources pehle se bhejne ke liye tha, aur Chrome ne 2022 mein usse remove kar diya. Real-time events ke liye uska koi role nahi hai.
:::

## Scaling persistent connections (HLD ka asli kaam)

Protocol choose karna aasaan part hai. Interviewer ka follow-up hamesha yahi hota hai: "5 crore users online hain, ab?" Yahan se senior signal milta hai.

### Connection stateful hai

Normal REST servers stateless hote hain: koi bhi request koi bhi server le sakta hai ([hld-04](#/topic/hld-04)). Persistent connection alag hai: **User B ka socket ek specific server (gateway-2) pe khula hai**, aur B tak kuch bhi pahunchana hai toh gateway-2 se hi pahunchega. User A gateway-1 pe hai. A ne B ko message bheja, toh gateway-1 ko pata kaise chalega ki B kahan hai, aur message wahan kaise jaayega?

Isliye real-time systems mein ek alag **gateway tier** (connection servers) hota hai: ye sirf connections hold karta hai, auth karta hai, heartbeats sambhalta hai aur messages forward karta hai. Business logic (message save karna, group membership) peeche normal stateless services mein rehta hai. Gateway ko "patla" rakhne ka fayda: deploy kam, crash kam, aur har deploy pe lakhon connections disturb nahi hote.

### Connection registry

Ek shared map: **userId → kaunse gateway pe connected hai**. Usually Redis:

- Connect hone pe: `SET conn:userB gw-2 EX 60`
- Har heartbeat pe TTL refresh.
- Disconnect pe delete.
- Gateway crash ho gaya toh entries TTL se apne aap expire, stale data nahi rehta.

Multi-device user (phone + laptop + tablet) ke liye ek user ke kai connections: `conn:userB → {phone: gw-2, web: gw-7}` jaisa hash. Registry mein entry hi nahi hai matlab user offline hai: message store karo aur push notification bhejo.

### Cross-server fan-out: pub/sub

```mermaid
flowchart LR
    A[User A] -->|WebSocket| G1[Gateway 1]
    B[User B] -->|WebSocket| G2[Gateway 2]
    G1 --> MS[Message service]
    MS -->|save first| DB[("Message store")]
    MS -->|"lookup user B"| REG[("Registry: Redis")]
    MS -->|"publish to gw-2"| PS[("Pub/Sub: Redis or Kafka")]
    PS --> G2
```

Do common tareeke:

1. **Registry lookup + targeted routing**: message service registry se dekhti hai B gateway-2 pe hai, aur gateway-2 ke channel pe publish karti hai (ya seedha internal RPC). 1:1 chat ke liye efficient.
2. **Topic per room / user**: har gateway un rooms ke channels subscribe karta hai jinke members uske paas connected hain (`room:42`). Message room channel pe publish hua, saare relevant gateways ko mil gaya, wo apne local members ko bhej dete hain. Group chat, live comments, sports scores ke liye natural.

Broker choice:

| | Redis Pub/Sub | Kafka (ya Redis Streams) |
|---|---|---|
| Latency | Bahut kam | Thoda zyada |
| Durability | **Nahi**: subscriber us waqt disconnected tha toh message gaya (at-most-once) | Haan: log mein store, consumer offset se resume |
| Fit | Real-time fast path | Durable pipeline, replay, analytics |

::: interview
Golden rule bolo: **"Socket fast path hai, source of truth database hai."** Message pehle durable store mein save hota hai, phir real-time channel pe push. Push fail ho gaya (user offline, Redis pub/sub ne drop kiya) toh koi baat nahi: client reconnect pe "mere paas sequence 1042 tak hai" bolta hai aur baaki store se sync ho jaata hai.
:::

### Ek server kitne connections sambhal sakta hai?

Classic **C10K problem** (1999) ka sawaal tha "ek server 10,000 connections kaise sambhale?" Aaj event-loop servers (Netty, Node.js, Go, Erlang/Elixir, nginx) ke saath ek tuned machine **lakhon** idle connections hold kar leti hai. WhatsApp ne 2012 mein Erlang + FreeBSD pe ek server pe ~20 lakh connections dikhaye the, heavy tuning ke saath. Limits kya hain:

- **File descriptors**: har socket ek fd hai. Linux pe default soft limit (`ulimit -n`) aksar sirf 1024 hota hai. Isse badhao (`nofile` limits, `fs.file-max`), warna 1025th connection pe "Too many open files".
- **Memory per connection**: kernel socket buffers + TLS state + app ka session object + outbound buffer. Rough planning number ~10–50 KB per connection. 1 lakh connections × 20 KB ≈ 2 GB. Compression aur bade buffers isse kaafi badha dete hain.
- **CPU**: idle connections sasti hain, par **TLS handshakes** mehenge hain (reconnect storm mein yahi CPU khaata hai), aur heartbeats + message fan-out bhi.
- **Ports ka myth**: server side pe ek listening port (443) pe lakhon connections ho sakte hain, kyunki connection 4-tuple se unique hai ([hld-01](#/topic/hld-01)). Ephemeral port exhaustion client side ya LB → backend side ki problem hai.

Capacity math, interview style: 5 crore concurrent users, ek gateway safely 1 lakh connections → 500 gateways. Plus ~30% headroom (ek gateway gira toh uske connections baakiyon pe jaayenge, deploy ke waqt kuch gateways drain honge) → ~650 gateways. Machine ko kabhi uski max capacity pe plan mat karo.

### Heartbeats aur dead connections

TCP ko pata hi nahi chalta jab doosri taraf **chupchaap gayab** ho jaaye: phone tunnel mein gaya, NAT entry expire hui, Wi-Fi router reboot hua. Koi FIN/RST packet nahi aaya, toh server ki taraf connection "open" dikhta rehta hai (**half-open connection**). Server us pe messages likhta rahega jo kabhi nahi pahunchenge, aur registry kehti rahegi user online hai.

TCP keepalive hai, par Linux pe default pehla probe **2 ghante** baad (`tcp_keepalive_time` = 7200 s), jo real-time ke liye bekaar hai. Isliye **application-level heartbeat**:

- Har 20–30 s ping (WebSocket ping frame, ya app message, ya SSE comment line).
- 2–3 heartbeats miss → connection dead maano, close karo, registry saaf karo.
- Bonus: heartbeat traffic beech ke NATs, firewalls aur load balancers ke **idle timeout** ko bhi reset karta rehta hai, warna wo silent connection ko kaat dete hain. Interval ko sabse chhote idle timeout (jaise ALB ka default 60 s) se kaafi kam rakho.

Mobile pe har heartbeat radio jagata hai, toh mobile apps interval thoda bada (aur adaptive) rakhti hain. Battery vs detection speed ka trade-off.

### Reconnect storms: backoff + jitter

Ek gateway pe 1 lakh connections the aur wo crash ho gaya. Saare 1 lakh clients **ek hi second mein** reconnect karte hain: 1 lakh TLS handshakes, 1 lakh registry writes, 1 lakh "missed messages do" queries. Baaki gateways aur DB pe load spike, kuch aur gateways gire, unke clients bhi reconnect karne lage: **cascading failure**. Ise thundering herd ya reconnect storm kehte hain.

Fix: client side **exponential backoff with jitter**. Har failed attempt pe wait ki ceiling double karo (cap ke saath), aur actual wait us ceiling ke andar random rakho, taaki clients time mein phail jaayein:

```java
import java.util.concurrent.ThreadLocalRandom;

class ReconnectBackoff {
    private static final long BASE_MS = 500;
    private static final long CAP_MS = 30_000;

    // "Full jitter": a random delay between 0 and the exponential ceiling.
    // attempt = 0, 1, 2, ... ceilings: 0.5 s, 1 s, 2 s, 4 s ... capped at 30 s.
    static long delayMs(int attempt) {
        long ceiling = Math.min(CAP_MS, BASE_MS * (1L << Math.min(attempt, 16)));
        return ThreadLocalRandom.current().nextLong(ceiling + 1);
    }
}
```

Server side bhi madad karta hai: SSE mein `retry:` field, WebSocket mein close code 1013 (try again later) ya 1012 (service restart) ke saath reason, gateway pe **new connections per second ka rate limit**, aur incident ke time pe pehle se extra capacity.

### Deploy pe graceful draining

Gateway ko deploy karna hai par uspe 1 lakh live users hain. Seedha kill kiya toh upar wala storm khud bana diya. Sahi tareeka:

1. Gateway ko load balancer se "draining" mark karo (readiness fail): naye connections ab doosre gateways pe jaayenge ([hld-05](#/topic/hld-05) mein connection draining).
2. Existing clients ko **batches mein** close frame bhejo (code 1001 ya 1012), kuch minutes mein phaila ke, taaki wo jitter ke saath doosre gateways pe reconnect karein.
3. Connections zero (ya timeout) hone pe process band karo. Kubernetes mein `terminationGracePeriodSeconds` utna bada rakho.
4. Rolling deploy: ek baar mein gateways ka chhota hissa.

### Load balancers aur long-lived connections

- LB ko WebSocket **Upgrade** support karna chahiye (ALB, nginx, HAProxy, Envoy sab karte hain; nginx mein `proxy_http_version 1.1` aur `Upgrade` / `Connection` headers forward karne padte hain).
- **Idle timeout**: ALB aur nginx dono ka default 60 s. Heartbeat isse kam rakho, ya timeout badhao.
- **Imbalance**: round-robin har naye connection ko barabar baant deta hai, par connections ghanton chalti hain. 10 se 15 gateways scale-out kiya toh naye 5 gateways khaali hi rahenge, kyunki purane connections apne aap move nahi hote. Least-connections algorithm use karo, aur zarurat ho toh kuch clients ko reconnect karwa ke rebalance karo.
- **Sticky sessions**: WebSocket connection khud hi ek server se chipka hota hai, uske liye stickiness nahi chahiye. Stickiness tab chahiye jab protocol kai HTTP requests mein phaila ho aur state server memory mein ho: long polling with in-memory queues, ya Socket.IO ka polling-se-upgrade wala handshake. Better: state shared store mein.

LB algorithms aur health checks ki detail [hld-05](#/topic/hld-05) mein.

### Backpressure aur slow consumers

Ek user 2G network pe hai aur uske group mein har second 50 messages aa rahe hain. Server bhejta ja raha hai, client utni speed se le nahi pa raha. TCP flow control ki wajah se data server ke outbound buffer mein jamta jaata hai, aur 1 lakh aise users memory uda denge. Options:

- **Per-connection buffer ki limit** lagao (bytes ya messages).
- **Conflation**: stock price ya driver location mein sirf latest value matter karti hai, purani drop karo, bas newest bhejo.
- **Drop + resync**: limit cross hui toh connection close karo; client reconnect karke cursor se sync karega.
- Spring mein `ConcurrentWebSocketSessionDecorator` exactly yahi deta hai: `sendTimeLimit` aur `bufferSizeLimit`.

Ek slow client ko poore gateway ko slow nahi karne dena chahiye. Per-connection isolation zaroori hai.

### Ordering aur delivery guarantees

Network pe "bhej diya" ka matlab "pahunch gaya" nahi hota. Socket pe likha, aur connection usi waqt toot gaya, toh message pahuncha ya nahi, pata nahi.

- **ACKs**: client har message (ya batch) ka ACK bhejta hai. Unacked messages server dobara bhejta hai. Ye **at-least-once** delivery hai, toh **duplicates aa sakte hain**.
- **Client dedupe**: har message ka unique id; client already-seen ids ignore karta hai. At-least-once + dedupe = "effectively once". Network pe true exactly-once delivery possible nahi hai.
- **Ordering**: client ke timestamps pe bharosa mat karo (clocks galat hote hain). Server har conversation mein **monotonically increasing sequence number** deta hai. Client seq se sort karta hai aur gap pakad leta hai: 41 ke baad 43 aaya toh 42 fetch karo.
- **Resume**: reconnect pe client "last seen seq = 1042" bhejta hai aur server durable store se aage ke messages replay karta hai. SSE mein yahi `Last-Event-ID` hai, WebSocket mein khud implement karo.

WhatsApp ke ticks isi ki kahani hain: ek tick = server ne save kar liya, do ticks = recipient device ne ACK kiya, blue = padh liya (read receipt, ek alag event).

### Presence: online aur last seen

"Online" dikhana simple lagta hai, par scale pe mehenga hai:

- Heartbeat pe Redis key `presence:userB` with TTL ~60 s refresh. Key hai toh online. Disconnect ya expiry pe `last_seen` timestamp likho.
- **Flapping**: train mein network baar baar aata jaata hai, user online/offline/online karta rahega. Offline tabhi maano jab grace period (30–60 s) tak wapas na aaye.
- **Fan-out cost**: user ke 500 contacts hain, har online/offline change 500 updates. Isliye presence sirf unko bhejo jo abhi wo chat khol ke baithe hain (lazy subscribe), bade groups mein presence dikhao hi mat, aur updates throttle karo.

Presence "best effort" data hai: thoda stale chalega. Isliye ise durable store ya strong consistency ki zaroorat nahi, Redis TTL kaafi hai.

## Java / Spring angle

**SSE, Spring MVC**: `SseEmitter` return karo. Spring response open rakhta hai aur tum kisi bhi thread se events bhej sakte ho.

```java nocheck
@RestController
class OrderEventsController {
    private final OrderEventBus bus;   // in-process or Redis-backed event source

    OrderEventsController(OrderEventBus bus) { this.bus = bus; }

    @GetMapping(path = "/orders/{id}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter stream(@PathVariable long id) {
        SseEmitter emitter = new SseEmitter(Duration.ofMinutes(30).toMillis()); // client auto-reconnects after this
        Subscription sub = bus.subscribe(id, evt -> {
            try {
                emitter.send(SseEmitter.event().id(evt.id()).name("order_status").data(evt));
            } catch (IOException e) {
                emitter.completeWithError(e);   // client went away
            }
        });
        emitter.onCompletion(sub::cancel);
        emitter.onTimeout(sub::cancel);
        return emitter;
    }
}
```

**SSE, WebFlux**: `Flux<ServerSentEvent<T>>` return karo. Reactive stack mein backpressure operators seedha mil jaate hain:

```java nocheck
@GetMapping(path = "/prices", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
Flux<ServerSentEvent<Price>> prices() {
    return priceService.updates()   // hot Flux<Price>
        .map(p -> ServerSentEvent.<Price>builder()
                .id(String.valueOf(p.seq()))
                .event("price")
                .data(p)
                .build())
        .onBackpressureLatest();    // slow client: keep only the newest price (conflation)
}
```

**WebSocket + STOMP**: Spring ka high-level model. Client `/topic/...` subscribe karta hai, server `SimpMessagingTemplate` se bhejta hai:

```java nocheck
@Configuration
@EnableWebSocketMessageBroker
class WsConfig implements WebSocketMessageBrokerConfigurer {

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws").setAllowedOrigins("https://app.example.com");   // Origin check (CSWSH)
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.setApplicationDestinationPrefixes("/app");
        // enableSimpleBroker("/topic") is in-memory: it works on ONE instance only.
        // With many instances, relay to a real broker (RabbitMQ / ActiveMQ) over STOMP:
        registry.enableStompBrokerRelay("/topic", "/queue").setRelayHost("rabbitmq");
    }
}

// From any service: messagingTemplate.convertAndSendToUser(userId, "/queue/messages", msg);
```

::: warn
Spring ka `enableSimpleBroker` in-memory hai. Ek instance pe sab kaam karta hai, teen instances pe user instance-1 pe connected hai aur message instance-2 se bheja gaya toh **kabhi nahi pahunchega**. Ye wahi "cross-server fan-out" problem hai: broker relay (RabbitMQ/ActiveMQ) ya Redis pub/sub chahiye.
:::

**Virtual threads**: Spring Boot 3.2+ mein `spring.threads.virtual.enabled=true`. Ab blocking code (`SseEmitter` ke saath ek thread per stream, long polling) sasta hai, kyunki virtual thread ka stack chhota hai aur heap pe grow karta hai, platform thread ki tarah ~1 MB reserve nahi karta. Lekin connection ka baaki kharcha (socket buffers, TLS state, session objects, file descriptors) waisa hi hai. Virtual threads "thread per connection" ko sasta banate hain, "connection" ko nahi.

## Interview angle

Ye chapter kai classic designs mein seedha use hota hai:

- **Design WhatsApp** ([hld-d05](#/topic/hld-d05)): WebSocket gateways + connection registry + message service + store-first. Offline user → inbox mein save + APNs/FCM push. Reconnect pe seq-based sync. Ticks = ACKs. Group messages ke liye room fan-out. Presence with TTL aur throttling.
- **Notification system** ([hld-d07](#/topic/hld-d07)): channels alag alag: in-app web pe SSE, mobile pe APNs/FCM, plus email/SMS. Durable notification store source of truth hai, real-time channel sirf delivery ka fast path.
- **Uber live location** ([hld-d09](#/topic/hld-d09)): driver app har ~4–5 s location bhejta hai (frequent upstream, toh WebSocket ya lightweight HTTP POST), rider ko driver ki position WebSocket/SSE se, conflation ke saath (sirf latest location). Nearby drivers dhundhna geo-indexing ka kaam hai ([hld-24](#/topic/hld-24)).
- **Google Docs** ([hld-d11](#/topic/hld-d11)): har keystroke dono taraf, toh WebSocket. Conflict resolution OT/CRDT se, wo design chapter mein.
- **Live scores / stock ticker**: one-way, high fan-out, sirf latest value: SSE ya WebSocket + conflation, topic per match/symbol.
- **LLM-backed app** ([hld-d30](#/topic/hld-d30)): tokens SSE pe stream, Stop button = connection close = generation cancel.

::: interview
Protocol ka naam lena kaafi nahi, justification do: "Chat bidirectional aur frequent hai, isliye WebSocket. WebSocket stateful hai, isliye ek alag gateway tier rakhunga, userId → gateway ka registry Redis mein TTL ke saath, aur cross-gateway delivery pub/sub se. Message pehle DB mein save hoga, socket sirf fast path hai, aur reconnect pe client last seq se sync karega." Ye ek paragraph SDE-2 aur L5 dono level pe strong signal hai.
:::

::: interview
Numbers ke saath bolo: "10 crore DAU, peak pe ~20% concurrent = 2 crore connections. Ek gateway ~1 lakh safely, toh ~200 gateways, plus 30% headroom failover aur deploys ke liye." Phir khud failure mode uthao: "Ek gateway gira toh 1 lakh clients reconnect karenge, isliye client pe exponential backoff with jitter aur server pe connection rate limit."
:::

::: interview
Interviewer poochhe "WebSocket ya SSE?", toh direction aur infrastructure dono pe bolo: "Data sirf server se aa raha hai aur mujhe free reconnect + Last-Event-ID resume chahiye, toh SSE. HTTP/2 pe serve karunga taaki 6-connection limit na lage. Agar client se bhi frequent data aana hai, tab WebSocket."
:::

::: card
@q Short polling aur long polling mein kya fark hai?
@a Short polling mein client har N seconds request bhejta hai aur server turant jawab deta hai, chahe khaali ho: simple, par zyada QPS (1M clients / 5 s = 2 lakh QPS) aur latency interval jitni. Long polling mein server request ko hold karta hai jab tak data na aaye ya timeout (20–30 s) na ho, phir client turant nayi request bhejta hai: near real-time aur kam khaali responses, par har waiting client ek open request hai aur proxy timeouts ka dhyan rakhna padta hai.
:::

::: card
@q Long polling mein messages miss ya duplicate kyun ho sakte hain, aur fix kya hai?
@a Response aane aur agli request ke beech window hota hai, aur response network mein kho bhi sakta hai. Fix: cursor. Client har request mein batata hai "id 42 tak mere paas hai" (`?after=42`), server durable buffer se aage ke saare messages deta hai. Gap nahi hota, aur duplicate aaye toh client message id se dedupe karta hai.
:::

::: card
@q SSE kya hai aur kaise kaam karta hai?
@a Server-Sent Events: client ek normal HTTP GET bhejta hai, server `Content-Type: text/event-stream` ke saath response kabhi band nahi karta aur usme events likhta rehta hai (`data:`, `event:`, `id:`, `retry:` lines, blank line pe event khatam). Browser ka `EventSource` API built-in hai, connection toote toh khud reconnect karta hai aur `Last-Event-ID` header bhejta hai taaki server miss hue events replay kar sake.
:::

::: card
@q SSE ki limitations kya hain?
@a (1) Sirf server → client; client ko bhejna hai toh alag HTTP POST. (2) Sirf UTF-8 text, binary ke liye base64. (3) `EventSource` sirf GET karta hai aur custom headers (Authorization) nahi bhej sakta, cookies chalti hain. (4) HTTP/1.1 pe browser ka ~6 connections per origin limit, har stream ek connection kha jaata hai; HTTP/2 multiplexing se ye solve hota hai. (5) Kuch proxies response buffer karte hain, buffering band karni padti hai.
:::

::: card
@q LLM APIs token streaming ke liye SSE kyun use karte hain, WebSocket kyun nahi?
@a Ye ek request ka one-way streaming response hai, conversation nahi: prompt ek baar POST hota hai, tokens ek direction mein aate hain. SSE plain HTTP hai, toh existing LBs, gateways, auth, rate limiting sab chal jaate hain aur servers stateless rehte hain. Stop dabaya toh connection close, generation cancel. Browser mein POST + Authorization ke liye `EventSource` ki jagah `fetch()` + stream reader se SSE parse karte hain.
:::

::: card
@q WebSocket handshake step by step batao.
@a Client normal HTTP/1.1 GET bhejta hai `Upgrade: websocket`, `Connection: Upgrade`, `Sec-WebSocket-Key`, `Sec-WebSocket-Version: 13` (aur optional subprotocol, Origin) ke saath. Server `101 Switching Protocols` aur `Sec-WebSocket-Accept` (key + fixed GUID ka SHA-1, base64) bhejta hai. Uske baad usi TCP connection pe HTTP khatam aur WebSocket frames shuru: text, binary, ping/pong, close. Production mein `wss://` (TLS, port 443).
:::

::: card
@q WebSocket mein client → server frames masked kyun hote hain?
@a Security ke liye, encryption ke liye nahi. Har client frame random 4-byte key se XOR hota hai, taaki malicious JavaScript aise predictable bytes na bhej sake jo beech ke purane proxies ko HTTP request jaise lagein aur unka cache poison kar dein. Server → client frames masked nahi hote.
:::

::: card
@q WebSocket ya SSE, kab kaunsa?
@a Data dono taraf frequent hai (chat, games, collaborative editing) → WebSocket. Sirf server se updates (notifications, feeds, dashboards, order tracking, LLM streaming) → SSE: plain HTTP, built-in reconnect aur Last-Event-ID resume, kam complexity. Binary heavy data → WebSocket. "Hamesha WebSocket" galti hai: stateful connections, custom reconnect, custom auth, LB config ka kharcha aata hai.
:::

::: card
@q WebSocket servers ko horizontally scale kaise karoge?
@a Connections stateful hain, user ka socket ek specific gateway pe hai. Alag gateway tier rakho (sirf connections, auth, heartbeats). Ek connection registry (Redis, userId → gateway, TTL ke saath) aur cross-gateway delivery ke liye pub/sub (Redis pub/sub fast path, ya Kafka/Streams durable). Message pehle DB mein save, phir push. LB pe least-connections, heartbeats, client pe backoff with jitter, deploy pe graceful draining.
:::

::: card
@q Connection registry mein stale entries kaise avoid karoge?
@a Entry TTL ke saath likho (jaise 60 s) aur har heartbeat pe refresh karo. Clean disconnect pe delete. Gateway crash hua toh uski entries apne aap expire ho jaati hain. Multi-device user ke liye per-device entries (hash). Entry nahi mili matlab offline: message store karo aur push notification bhejo.
:::

::: card
@q TCP hai, phir bhi application-level heartbeat kyun chahiye?
@a (1) Half-open connections: client chupchaap gayab (network gaya, NAT entry expire) toh server ko koi FIN/RST nahi milta, connection open dikhta rehta hai. (2) TCP keepalive ka default Linux pe 2 ghante hai, bahut slow. (3) Beech ke NAT, firewall, LB idle timeouts (ALB/nginx default 60 s) silent connection kaat dete hain. Har 20–30 s heartbeat, 2–3 miss → close + registry cleanup.
:::

::: card
@q Reconnect storm kya hai aur kaise bachoge?
@a Gateway crash ya deploy pe lakhon clients ek saath reconnect karte hain: TLS handshakes ka CPU spike, registry writes, "missed messages" queries, aur baaki servers bhi gir sakte hain (cascading failure). Bachav: client pe exponential backoff with full jitter (random delay, ceiling double hoti hai, cap ke saath), server pe new-connection rate limit, close code 1012/1013 ya SSE `retry:` se hint, extra headroom, aur deploy pe batches mein draining.
:::

::: card
@q 1 lakh live WebSocket connections wale gateway ko deploy kaise karoge?
@a LB pe draining mark karo (readiness fail) taaki naye connections doosre gateways pe jaayein. Existing clients ko batches mein close frame (1001 / 1012) bhejo, kuch minutes mein phaila ke, taaki wo jitter ke saath reconnect karein. Connections khatam hone (ya grace timeout) pe process band. Kubernetes mein `terminationGracePeriodSeconds` bada, aur rolling deploy ek chhote hisse ka.
:::

::: card
@q Slow consumer (backpressure) problem kya hai?
@a Client data utni speed se nahi le pa raha jitna server bhej raha hai, toh server ka per-connection outbound buffer badhta jaata hai aur lakhon aise clients memory uda dete hain. Fix: per-connection buffer limit, conflation (stock price / location mein sirf latest bhejo), limit cross hone pe disconnect + client cursor se resync. Spring mein `ConcurrentWebSocketSessionDecorator` (sendTimeLimit, bufferSizeLimit), WebFlux mein `onBackpressureLatest`.
:::

::: card
@q Real-time messaging mein delivery aur ordering guarantee kaise doge?
@a Delivery: client ACK bhejta hai, unacked messages retry → at-least-once, toh client unique message id se dedupe karta hai (effectively once; true exactly-once network pe possible nahi). Ordering: server har conversation mein monotonically increasing sequence number deta hai, client timestamps pe bharosa nahi. Client seq se sort karta hai, gap dikhe toh missing fetch karta hai, aur reconnect pe last seen seq se resume.
:::

::: card
@q Online / last seen (presence) kaise design karoge?
@a Heartbeat pe Redis key `presence:user` TTL ~60 s ke saath refresh; key hai toh online, expiry ya disconnect pe `last_seen` likho. Flapping se bachne ke liye grace period ke baad hi offline maano. Fan-out mehenga hai (500 contacts = 500 updates), toh presence sirf unko bhejo jo abhi chat dekh rahe hain, bade groups mein skip karo, updates throttle karo. Best-effort data hai, strong consistency nahi chahiye.
:::

::: card
@q App background mein hai, user ko naya message kaise pahunchaoge?
@a Background mein OS app ke sockets maar deta hai. Server APNs (iOS) ya FCM (Android) ko device token ke saath push bhejta hai, aur OS apne shared persistent connection se device tak pahunchata hai. Push best-effort hai, payload ~4 KB, ordering guarantee nahi, toh use "jaago aur sync karo" signal maano: app foreground mein aake socket/API se actual messages sync karti hai.
:::

::: card
@q Browser se WebSocket pe auth kaise karoge, aur CSWSH kya hai?
@a Browser `new WebSocket()` mein custom headers nahi bhej sakta. Options: cookies (handshake ke saath jaati hain), URL mein short-lived single-use ticket (pehle authenticated HTTP call se lo; long-lived JWT URL mein mat daalo, logs mein chhapta hai), ya connect ke baad pehla message auth. CSWSH (Cross-Site WebSocket Hijacking): handshake pe cookies jaati hain aur CORS nahi lagta, toh `evil.com` user ki cookies ke saath socket khol sakta hai. Fix: `Origin` header allowlist se check karo.
:::

::: card
@q Load balancer ke peeche WebSockets ke saath kya issues aate hain?
@a (1) LB ko HTTP Upgrade support karna chahiye (nginx mein Upgrade/Connection headers forward). (2) Idle timeout (ALB, nginx default 60 s) silent connections kaat deta hai, heartbeat usse kam rakho. (3) Connections long-lived hain, toh scale-out ke baad naye servers khaali rehte hain: least-connections use karo aur zaroorat pe clients ko reconnect karwa ke rebalance karo. (4) Socket khud ek server pe chipka hai, stickiness sirf multi-request protocols (long polling with in-memory state, Socket.IO handshake) ko chahiye.
:::

::: quiz
@q WebSocket handshake successful hone pe server kaunsa status code bhejta hai?
@options
- 200 OK
- 101 Switching Protocols
- 202 Accepted
- 204 No Content
@answer 2
@explain `101 Switching Protocols` ke baad usi TCP connection pe HTTP khatam aur WebSocket frames shuru ho jaate hain. Saath mein `Sec-WebSocket-Accept` header aata hai.
:::

::: quiz
@q SSE connection toota aur browser ne reconnect kiya. Server ko kaise pata chalta hai ki kahan se events dobara bhejne hain?
@options
- Browser `Last-Event-ID` header bhejta hai
- Browser query param mein timestamp jodta hai
- Server cookie se yaad rakhta hai
- Pata nahi chalta, events hamesha miss hote hain
@answer 1
@explain `EventSource` aakhri mile event ka `id:` yaad rakhta hai aur reconnect request mein `Last-Event-ID` header mein bhejta hai. Server us id ke baad ke events replay karta hai, bas events ko id ke saath kuch der store karna padta hai.
:::

::: quiz
@q 10 lakh clients har 5 seconds pe short polling kar rahe hain. Server pe roughly kitni QPS aayegi?
@options
- 5,000
- 50,000
- 2,00,000
- 50,00,000
@answer 3
@explain 1,000,000 / 5 = 2,00,000 requests per second, aur unme se zyada tar khaali responses. Isi cost ki wajah se large scale pe long polling, SSE ya WebSocket use hota hai.
:::

::: quiz
@q Ek chat-style LLM app mein browser ko tokens stream karne ka sabse common aur simple tareeka kya hai?
@options
- Short polling har 100 ms
- SSE format mein streaming HTTP response
- Har token ke liye mobile push notification
- WebSocket hi ek option hai
@answer 2
@explain One-way stream hai (prompt ek baar, tokens ek direction mein), toh SSE-format streaming response sabse natural hai: plain HTTP, existing infra ke saath chalta hai. WebSocket bhi chal sakta hai, par zaroori nahi.
:::

::: quiz
@q Client logs mein WebSocket close code 1006 dikh raha hai. Iska matlab kya hai?
@options
- Server ne normal closure bheja
- Server overloaded hai, baad mein try karo
- Connection bina close frame ke toot gaya (network drop ya crash)
- Message size limit cross ho gaya
@answer 3
@explain 1006 wire pe kabhi bheja nahi jaata; ye local signal hai ki connection abnormally toota. 1000 normal hai, 1013 try again later, 1009 message too big.
:::

::: quiz
@q Gateways ke beech fan-out ke liye Redis Pub/Sub use ho raha hai. Publish ke waqt gateway-2 ka subscription connection toota hua tha. Us message ka kya hoga?
@options
- Redis use queue karke reconnect pe de dega
- Message gateway-2 ke liye lost ho jaayega
- Redis automatically gateway-3 ko bhej dega
- Publish call fail ho jaayegi aur retry hoga
@answer 2
@explain Redis Pub/Sub fire-and-forget (at-most-once) hai, koi storage nahi. Isliye message pehle durable store mein save karo, aur client reconnect pe last seq se sync kare. Durable fan-out chahiye toh Kafka ya Redis Streams.
:::

::: quiz
@q WebSocket gateways 10 se 15 kiye. Ek ghante baad bhi naye 5 gateways pe bahut kam connections hain. Sabse likely reason?
@options
- Naye gateways ke health checks fail ho rahe hain
- Existing long-lived connections apne aap move nahi hote, LB sirf naye connections route karta hai
- Redis registry naye gateways ko block kar rahi hai
- DNS TTL ki wajah se
@answer 2
@explain Persistent connections ghanton chalti hain. LB sirf naye connections baant sakta hai. Least-connections algorithm aur controlled reconnects (kuch clients ko close frame bhej ke) se rebalance karte hain.
:::

::: quiz
@q AWS ALB ke peeche WebSocket server hai (default idle timeout). Heartbeat interval kya rakhna sensible hai?
@options
- Har 5 minute
- Har 2 ghante (TCP keepalive default)
- Har 20–30 seconds
- Heartbeat ki zaroorat nahi, TCP sambhal lega
@answer 3
@explain ALB ka default idle timeout 60 s hai; silent connection usse pehle kat jaayega. 20–30 s heartbeat idle timeout ko reset bhi karta hai aur half-open connections bhi jaldi pakadta hai. TCP keepalive ka 2 ghante wala default bahut slow hai.
:::

::: quiz
@q Spring Boot STOMP app 3 instances pe chal rahi hai with `enableSimpleBroker("/topic")`. Instance-2 se bheja message instance-1 pe connected user tak nahi pahunchta. Fix?
@options
- Instances badha do
- Sticky sessions on karo
- In-memory simple broker ki jagah external broker relay (RabbitMQ/ActiveMQ) ya pub/sub use karo
- WebSocket ki jagah SSE use karo
@answer 3
@explain Simple broker har instance ki memory mein alag hai, instances ek doosre ke subscribers ko nahi jaante. `enableStompBrokerRelay` ya Redis pub/sub se saare instances ek shared broker se jud jaate hain. Sticky sessions se ye cross-user problem solve nahi hoti.
:::

::: quiz
@q iOS app background mein hai aur user ko naya chat message aaya. Sabse reliable tareeka kya hai?
@options
- App ka WebSocket background mein khula rakho
- APNs push bhejo, app khulne pe server se sync kare
- Har minute background short polling
- SSE stream background mein chalao
@answer 2
@explain Background mein OS app ke sockets aur timers suspend kar deta hai. APNs/FCM OS ka shared connection use karte hain. Push best-effort hai, isliye use wake-up signal maano aur actual messages foreground mein sync karo.
:::
